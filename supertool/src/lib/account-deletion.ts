import { db } from './db';
import { normalizeRole } from './rbac';

/**
 * Self-service account deletion (ADR-020).
 *
 * Before this existed, the only way to delete an account was to email us, and
 * the privacy policy said so. That fails both app stores — Apple 5.1.1(v)
 * requires that an app supporting account creation also offers deletion within
 * the app, and Google Play requires the same plus a web route — and it is a
 * poor answer to a person who simply wants to leave.
 *
 * Deletion is permanent and immediate. There is no soft-delete flag, because a
 * row that still holds someone's email after they asked for it to be removed
 * has not been deleted.
 *
 * The order is fixed: stop billing, then delete. If the subscription cannot be
 * cancelled, nothing is deleted. The opposite order would leave a customer
 * being charged for a workspace they can no longer sign in to, and no way for
 * them to reach the billing portal to stop it.
 */

export type AccountDeletionErrorCode =
  | 'not-found'
  | 'sole-owner'
  | 'billing-unavailable'
  | 'billing-failed';

export class AccountDeletionError extends Error {
  constructor(
    readonly code: AccountDeletionErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'AccountDeletionError';
  }
}

/** Cancels a Stripe subscription immediately. Injected so tests never call Stripe. */
export type CancelSubscription = (subscriptionId: string) => Promise<void>;

/**
 * Subscription states that can still produce a charge. `canceled` and `none`
 * cannot, so there is nothing to stop.
 */
const CHARGEABLE = new Set(['trialing', 'active', 'past_due', 'incomplete', 'unpaid']);

export interface AccountDeletionResult {
  /** Workspaces removed because this user was their only member. */
  deletedOrganizations: number;
  /** Subscriptions cancelled before deletion. */
  cancelledSubscriptions: number;
}

export async function deleteAccount(
  userId: string,
  deps: { cancelSubscription: CancelSubscription | null },
): Promise<AccountDeletionResult> {
  const user = await db.user.findUnique({
    where: { id: userId },
    include: { memberships: { include: { org: { include: { members: true } } } } },
  });
  if (!user) throw new AccountDeletionError('not-found', 'Account not found.');

  // Decide every workspace's fate before touching anything, so a refusal for
  // one workspace cannot leave another half-deleted.
  const orgsToDelete: (typeof user.memberships)[number]['org'][] = [];
  for (const membership of user.memberships) {
    const others = membership.org.members.filter((m) => m.userId !== userId);

    if (others.length === 0) {
      orgsToDelete.push(membership.org);
      continue;
    }

    // A shared workspace survives the person leaving it — unless they are its
    // only owner, in which case it would be left with nobody able to manage
    // billing or the organisation. Ownership must move first.
    const isOwner = normalizeRole(membership.role) === 'owner';
    const anotherOwner = others.some((m) => normalizeRole(m.role) === 'owner');
    if (isOwner && !anotherOwner) {
      throw new AccountDeletionError(
        'sole-owner',
        `You are the only owner of “${membership.org.name}”, which has other members. Make another member an owner before deleting your account.`,
      );
    }
  }

  // Stop billing before anything is deleted.
  const toCancel = orgsToDelete.filter(
    (org) => org.stripeSubscriptionId && CHARGEABLE.has(org.subscriptionStatus),
  );
  if (toCancel.length > 0 && !deps.cancelSubscription) {
    throw new AccountDeletionError(
      'billing-unavailable',
      'Your subscription could not be cancelled right now, so nothing was deleted. Please try again later.',
    );
  }
  for (const org of toCancel) {
    try {
      await deps.cancelSubscription!(org.stripeSubscriptionId!);
    } catch {
      // The provider's message is deliberately not surfaced or stored
      // (constitution §3.10). The user needs to know only that nothing changed.
      throw new AccountDeletionError(
        'billing-failed',
        'Your subscription could not be cancelled, so nothing was deleted. Please try again, or cancel it from Billing first.',
      );
    }
  }

  const orgIds = orgsToDelete.map((o) => o.id);

  await db.$transaction(async (tx) => {
    if (orgIds.length > 0) {
      // These tables reference a workspace or project by id without a foreign
      // key, so the cascade from Organization does not reach them.
      const projects = await tx.project.findMany({
        where: { orgId: { in: orgIds } },
        select: { id: true },
      });
      const projectIds = projects.map((p) => p.id);

      await tx.apiKeyEvent.deleteMany({ where: { projectId: { in: projectIds } } });
      await tx.job.deleteMany({ where: { orgId: { in: orgIds } } });
      await tx.apiQuotaCounter.deleteMany({ where: { orgId: { in: orgIds } } });

      // Cascades to memberships, projects and everything under a project:
      // keywords, rankings, prompts, checks, measurement runs, observations,
      // audits, briefs, articles, backlinks, leads, site connections, API keys.
      await tx.organization.deleteMany({ where: { id: { in: orgIds } } });
    }

    // Cascades to remaining memberships, sessions and password reset tokens.
    await tx.user.delete({ where: { id: userId } });
  });

  return { deletedOrganizations: orgIds.length, cancelledSubscriptions: toCancel.length };
}
