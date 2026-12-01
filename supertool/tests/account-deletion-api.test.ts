import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The DELETE /api/app/account contract (ADR-020): the real route handler
 * against real PostgreSQL. Only the session is faked; password hashing,
 * rate limiting and the deletion itself are the code that ships.
 */

import { createTestDatabase, type TestDatabase } from './helpers/test-database';

let database: TestDatabase;

const session = {
  current: null as null | { id: string; email: string; name: string; orgId: string; sid: string; role: string },
};
const destroySession = vi.fn(async () => {});

vi.mock('@/lib/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/auth')>();
  return {
    ...actual,
    getSession: async () => session.current,
    destroySession: () => destroySession(),
  };
});

type Route = typeof import('@/app/api/app/account/route');
type AuthMod = typeof import('@/lib/auth');
type DbMod = typeof import('@/lib/db');

let route: Route;
let auth: AuthMod;
let db: DbMod['db'];

const PASSWORD = 'correct horse battery staple';
let userId = '';
let orgId = '';

beforeAll(async () => {
  delete process.env.STRIPE_SECRET_KEY;
  database = await createTestDatabase('account_deletion_api');
  route = await import('@/app/api/app/account/route');
  auth = await import('@/lib/auth');
  db = (await import('@/lib/db')).db;
});

afterAll(async () => {
  await db?.$disconnect();
  await database?.drop();
});

beforeEach(async () => {
  destroySession.mockClear();
  await db.rateLimitCounter.deleteMany({});
  await db.organization.deleteMany({});
  await db.user.deleteMany({});

  const org = await db.organization.create({ data: { name: 'Org' } });
  const user = await db.user.create({
    data: {
      email: 'owner@example.com',
      name: 'Owner',
      passwordHash: await auth.hashPassword(PASSWORD),
      role: 'owner',
    },
  });
  await db.membership.create({ data: { userId: user.id, orgId: org.id, role: 'owner' } });

  userId = user.id;
  orgId = org.id;
  session.current = { id: user.id, email: user.email, name: user.name, orgId: org.id, sid: 's1', role: 'owner' };
});

function del(body: unknown): Request {
  return new Request('http://localhost/api/app/account', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const stillThere = async () => (await db.user.count({ where: { id: userId } })) === 1;

describe('DELETE /api/app/account', () => {
  it('deletes the account and its workspace, then clears the session cookie', async () => {
    const res = await route.DELETE(del({ password: PASSWORD, confirm: 'DELETE' }));

    expect(res.status).toBe(200);
    expect(await stillThere()).toBe(false);
    expect(await db.organization.count({ where: { id: orgId } })).toBe(0);
    expect(destroySession).toHaveBeenCalledTimes(1);
  });

  it('refuses a wrong password and deletes nothing', async () => {
    const res = await route.DELETE(del({ password: 'wrong password', confirm: 'DELETE' }));

    expect(res.status).toBe(403);
    expect(await stillThere()).toBe(true);
    expect(destroySession).not.toHaveBeenCalled();
  });

  it('requires DELETE to be typed exactly', async () => {
    for (const confirm of ['', 'delete', 'DELETE ', undefined]) {
      const res = await route.DELETE(del({ password: PASSWORD, confirm }));
      expect(res.status, String(confirm)).toBe(400);
    }
    expect(await stillThere()).toBe(true);
  });

  it('refuses a caller who is not signed in', async () => {
    session.current = null;
    const res = await route.DELETE(del({ password: PASSWORD, confirm: 'DELETE' }));

    expect(res.status).toBe(401);
    expect(await stillThere()).toBe(true);
  });

  it('lets any role delete its own account', async () => {
    await db.membership.updateMany({ where: { userId }, data: { role: 'viewer' } });
    session.current = { ...session.current!, role: 'viewer' };

    const res = await route.DELETE(del({ password: PASSWORD, confirm: 'DELETE' }));

    expect(res.status).toBe(200);
    expect(await stillThere()).toBe(false);
  });

  it('rate-limits password guesses per account', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) {
      statuses.push((await route.DELETE(del({ password: `guess ${i}`, confirm: 'DELETE' }))).status);
    }

    expect(statuses.slice(0, 5)).toEqual([403, 403, 403, 403, 403]);
    expect(statuses[5]).toBe(429);
    // Even the right password is refused once the limit is hit.
    expect((await route.DELETE(del({ password: PASSWORD, confirm: 'DELETE' }))).status).toBe(429);
    expect(await stillThere()).toBe(true);
  });

  it('keeps everything when a live subscription cannot be cancelled', async () => {
    await db.organization.update({
      where: { id: orgId },
      data: { subscriptionStatus: 'active', stripeSubscriptionId: 'sub_live', stripeCustomerId: 'cus_1' },
    });

    const res = await route.DELETE(del({ password: PASSWORD, confirm: 'DELETE' }));

    expect(res.status).toBe(503);
    expect(await stillThere()).toBe(true);
    expect(await db.organization.count({ where: { id: orgId } })).toBe(1);
    expect(destroySession).not.toHaveBeenCalled();
  });
});
