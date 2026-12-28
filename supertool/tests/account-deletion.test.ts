import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Self-service account deletion (ADR-020), against real PostgreSQL.
 *
 * Deletion is the one operation where "the cascade probably reaches it" is not
 * good enough: a row left behind still holds someone's data after they asked
 * for it to be removed. So every table that can hold workspace data is seeded
 * and then counted, and a second tenant is seeded alongside to prove nothing
 * crosses over.
 */

import { createTestDatabase, type TestDatabase } from './helpers/test-database';

let database: TestDatabase;

type DeletionMod = typeof import('@/lib/account-deletion');
type DbMod = typeof import('@/lib/db');

let deletion: DeletionMod;
let db: DbMod['db'];

beforeAll(async () => {
  database = await createTestDatabase('account_deletion');
  deletion = await import('@/lib/account-deletion');
  db = (await import('@/lib/db')).db;
});

afterAll(async () => {
  await db?.$disconnect();
  await database?.drop();
});

beforeEach(async () => {
  await db.apiKeyEvent.deleteMany({});
  await db.apiQuotaCounter.deleteMany({});
  await db.job.deleteMany({});
  await db.organization.deleteMany({});
  await db.user.deleteMany({});
});

interface Seeded {
  userId: string;
  orgId: string;
  projectId: string;
}

/** One user, one workspace, and a row in every table that holds its data. */
async function seedTenant(
  tag: string,
  org: { subscriptionStatus?: string; stripeSubscriptionId?: string | null } = {},
): Promise<Seeded> {
  const organization = await db.organization.create({
    data: {
      name: `Org ${tag}`,
      subscriptionStatus: org.subscriptionStatus ?? 'trialing',
      stripeSubscriptionId: org.stripeSubscriptionId ?? null,
      stripeCustomerId: org.stripeSubscriptionId ? `cus_${tag}` : null,
    },
  });
  const user = await db.user.create({
    data: { email: `${tag}@example.com`, name: tag, passwordHash: 'x', role: 'owner' },
  });
  await db.membership.create({ data: { userId: user.id, orgId: organization.id, role: 'owner' } });
  await db.session.create({
    data: { userId: user.id, orgId: organization.id, expiresAt: new Date(Date.now() + 86_400_000) },
  });
  await db.passwordResetToken.create({
    data: { userId: user.id, tokenHash: `hash-${tag}`, expiresAt: new Date(Date.now() + 3_600_000) },
  });

  const project = await db.project.create({
    data: { orgId: organization.id, name: `Project ${tag}`, domain: `${tag}.example.com` },
  });
  await db.keyword.create({ data: { projectId: project.id, phrase: `kw ${tag}` } });
  await db.lead.create({
    data: { projectId: project.id, email: `lead-${tag}@example.com`, name: 'Lead' },
  });
  await db.apiKeyEvent.create({
    data: { projectId: project.id, action: 'created', keyId: `key-${tag}`, actorRole: 'owner' },
  });
  await db.job.create({ data: { kind: 'measurement', orgId: organization.id, projectId: project.id } });
  await db.apiQuotaCounter.create({
    data: { orgId: organization.id, quotaGroupId: `qg-${tag}`, usageDay: '2026-12-01' },
  });

  return { userId: user.id, orgId: organization.id, projectId: project.id };
}

/** Rows that belong to one tenant, across every table seeded above. */
async function footprint(t: Seeded) {
  const [users, orgs, memberships, sessions, resetTokens, projects, keywords, leads, keyEvents, jobs, quota] =
    await Promise.all([
      db.user.count({ where: { id: t.userId } }),
      db.organization.count({ where: { id: t.orgId } }),
      db.membership.count({ where: { userId: t.userId } }),
      db.session.count({ where: { userId: t.userId } }),
      db.passwordResetToken.count({ where: { userId: t.userId } }),
      db.project.count({ where: { orgId: t.orgId } }),
      db.keyword.count({ where: { projectId: t.projectId } }),
      db.lead.count({ where: { projectId: t.projectId } }),
      db.apiKeyEvent.count({ where: { projectId: t.projectId } }),
      db.job.count({ where: { orgId: t.orgId } }),
      db.apiQuotaCounter.count({ where: { orgId: t.orgId } }),
    ]);
  return { users, orgs, memberships, sessions, resetTokens, projects, keywords, leads, keyEvents, jobs, quota };
}

const allZero = {
  users: 0, orgs: 0, memberships: 0, sessions: 0, resetTokens: 0, projects: 0,
  keywords: 0, leads: 0, keyEvents: 0, jobs: 0, quota: 0,
};
const allOne = {
  users: 1, orgs: 1, memberships: 1, sessions: 1, resetTokens: 1, projects: 1,
  keywords: 1, leads: 1, keyEvents: 1, jobs: 1, quota: 1,
};

describe('deleting a sole-member account', () => {
  it('removes the user, the workspace and every row beneath it', async () => {
    const me = await seedTenant('me');

    const result = await deletion.deleteAccount(me.userId, { cancelSubscription: null });

    expect(result).toEqual({ deletedOrganizations: 1, cancelledSubscriptions: 0 });
    expect(await footprint(me)).toEqual(allZero);
  });

  it('leaves another tenant completely untouched', async () => {
    const me = await seedTenant('me');
    const other = await seedTenant('other');

    await deletion.deleteAccount(me.userId, { cancelSubscription: null });

    expect(await footprint(other)).toEqual(allOne);
  });

  it('refuses an unknown user without deleting anything', async () => {
    const other = await seedTenant('other');

    await expect(
      deletion.deleteAccount('no-such-user', { cancelSubscription: null }),
    ).rejects.toMatchObject({ code: 'not-found' });
    expect(await footprint(other)).toEqual(allOne);
  });
});

describe('billing is stopped before anything is deleted', () => {
  it('cancels a live subscription, then deletes', async () => {
    const me = await seedTenant('me', { subscriptionStatus: 'active', stripeSubscriptionId: 'sub_me' });
    const order: string[] = [];
    const cancel = vi.fn(async (id: string) => {
      // At the moment of cancellation, the account must still exist.
      order.push(`cancel:${id}:${await db.user.count({ where: { id: me.userId } })}`);
    });

    const result = await deletion.deleteAccount(me.userId, { cancelSubscription: cancel });

    expect(cancel).toHaveBeenCalledWith('sub_me');
    expect(order).toEqual(['cancel:sub_me:1']);
    expect(result.cancelledSubscriptions).toBe(1);
    expect(await footprint(me)).toEqual(allZero);
  });

  it('deletes nothing when the cancellation fails, and hides the provider message', async () => {
    const me = await seedTenant('me', { subscriptionStatus: 'past_due', stripeSubscriptionId: 'sub_me' });
    const cancel = vi.fn(async () => {
      throw new Error('stripe: sk_live_secret leaked in message');
    });

    const err = await deletion
      .deleteAccount(me.userId, { cancelSubscription: cancel })
      .catch((e: unknown) => e);

    expect(err).toBeInstanceOf(deletion.AccountDeletionError);
    expect((err as InstanceType<DeletionMod['AccountDeletionError']>).code).toBe('billing-failed');
    expect((err as Error).message).not.toContain('sk_live');
    expect(await footprint(me)).toEqual(allOne);
  });

  it('deletes nothing when a live subscription exists but billing is not configured', async () => {
    const me = await seedTenant('me', { subscriptionStatus: 'trialing', stripeSubscriptionId: 'sub_me' });

    await expect(
      deletion.deleteAccount(me.userId, { cancelSubscription: null }),
    ).rejects.toMatchObject({ code: 'billing-unavailable' });
    expect(await footprint(me)).toEqual(allOne);
  });

  it('does not call the provider for a subscription that is already cancelled', async () => {
    const me = await seedTenant('me', { subscriptionStatus: 'canceled', stripeSubscriptionId: 'sub_me' });
    const cancel = vi.fn(async () => {});

    await deletion.deleteAccount(me.userId, { cancelSubscription: cancel });

    expect(cancel).not.toHaveBeenCalled();
    expect(await footprint(me)).toEqual(allZero);
  });
});

describe('shared workspaces', () => {
  async function addMember(orgId: string, tag: string, role: string) {
    const user = await db.user.create({
      data: { email: `${tag}@example.com`, name: tag, passwordHash: 'x', role },
    });
    await db.membership.create({ data: { userId: user.id, orgId, role } });
    return user.id;
  }

  it('refuses the only owner while other members remain, and deletes nothing', async () => {
    const me = await seedTenant('me');
    await addMember(me.orgId, 'colleague', 'member');

    await expect(
      deletion.deleteAccount(me.userId, { cancelSubscription: null }),
    ).rejects.toMatchObject({ code: 'sole-owner' });
    expect(await footprint(me)).toEqual(allOne);
  });

  it('removes only the leaving member and keeps the workspace for the others', async () => {
    const owner = await seedTenant('owner', { subscriptionStatus: 'active', stripeSubscriptionId: 'sub_o' });
    const memberId = await addMember(owner.orgId, 'member', 'member');
    const cancel = vi.fn(async () => {});

    const result = await deletion.deleteAccount(memberId, { cancelSubscription: cancel });

    expect(result).toEqual({ deletedOrganizations: 0, cancelledSubscriptions: 0 });
    // The workspace's subscription belongs to the people still using it.
    expect(cancel).not.toHaveBeenCalled();
    expect(await db.user.count({ where: { id: memberId } })).toBe(0);
    expect(await db.membership.count({ where: { userId: memberId } })).toBe(0);
    expect(await footprint(owner)).toEqual(allOne);
  });

  it('lets an owner leave when another owner remains', async () => {
    const me = await seedTenant('me');
    const coOwner = await addMember(me.orgId, 'coowner', 'owner');

    await deletion.deleteAccount(me.userId, { cancelSubscription: null });

    expect(await db.user.count({ where: { id: me.userId } })).toBe(0);
    expect(await db.organization.count({ where: { id: me.orgId } })).toBe(1);
    expect(await db.membership.count({ where: { userId: coOwner } })).toBe(1);
  });
});
