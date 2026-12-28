import { NextResponse } from 'next/server';
import Stripe from 'stripe';
import { z } from 'zod';
import { AccountDeletionError, deleteAccount, type CancelSubscription } from '@/lib/account-deletion';
import { createSession, destroySession, hashPassword, revokeAllSessions, verifyPassword } from '@/lib/auth';
import { billingEnabled, stripe } from '@/lib/billing';
import { clientIp } from '@/lib/client-ip';
import { db } from '@/lib/db';
import { log } from '@/lib/observability';
import { rateLimitHeaders, sharedRateLimit } from '@/lib/rate-limit';
import { fail, withSession } from '@/lib/route-helpers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ProfileBody = z.object({
  name: z.string().min(1, 'Enter your name.').max(120).optional(),
  orgName: z.string().min(1, 'Enter a workspace name.').max(160).optional(),
});

export const PATCH = withSession(ProfileBody, async ({ session, body }) => {
  if (body.name) {
    await db.user.update({ where: { id: session.id }, data: { name: body.name.trim() } });
  }
  if (body.orgName) {
    await db.organization.update({ where: { id: session.orgId }, data: { name: body.orgName.trim() } });
  }

  // The session carries the display name, so reissue it after a rename.
  if (body.name) {
    await createSession({ ...session, name: body.name.trim() });
  }

  return NextResponse.json({ ok: true });
});

const PasswordBody = z.object({
  currentPassword: z.string().min(1, 'Enter your current password.').max(200),
  newPassword: z.string().min(10, 'Use at least 10 characters.').max(200),
});

export const POST = withSession(PasswordBody, async ({ session, body, req }) => {
  const user = await db.user.findUnique({ where: { id: session.id } });
  if (!user) return fail('Account not found.', 404);

  if (!(await verifyPassword(body.currentPassword, user.passwordHash))) {
    return fail('Your current password is not correct.', 403);
  }

  if (body.currentPassword === body.newPassword) {
    return fail('The new password must be different from the current one.');
  }

  await db.user.update({
    where: { id: user.id },
    data: { passwordHash: await hashPassword(body.newPassword) },
  });

  // Revoke everything, then reissue for this device only. Changing a password
  // is how someone evicts a session they no longer control, so leaving other
  // sessions alive would defeat the point.
  await revokeAllSessions(user.id, 'password-change');
  await createSession(session, {
    userAgent: req.headers.get('user-agent') ?? '',
    ip: clientIp(req),
  });

  return NextResponse.json({ ok: true });
});

const DeleteBody = z.object({
  password: z.string().min(1, 'Enter your password.').max(200),
  // Typed, not clicked. Deletion cannot be undone, so it takes a deliberate act.
  confirm: z.literal('DELETE', { errorMap: () => ({ message: 'Type DELETE to confirm.' }) }),
});

/** Immediate cancellation. A subscription Stripe no longer has is already stopped. */
const cancelWithStripe: CancelSubscription = async (subscriptionId) => {
  try {
    await stripe().subscriptions.cancel(subscriptionId);
  } catch (err) {
    if (err instanceof Stripe.errors.StripeError && err.code === 'resource_missing') return;
    throw err;
  }
};

const DELETION_STATUS: Record<AccountDeletionError['code'], number> = {
  'not-found': 404,
  'sole-owner': 409,
  'billing-unavailable': 503,
  'billing-failed': 502,
};

/**
 * Deletes the caller's own account (ADR-020). Any role may delete itself; what
 * happens to a shared workspace is decided in `lib/account-deletion.ts`.
 */
export const DELETE = withSession(DeleteBody, async ({ session, body }) => {
  // The password check is a guessing oracle like sign-in, so it is limited the
  // same way — per account, so a stolen session cannot brute-force its way to
  // destroying the account.
  const limit = await sharedRateLimit(`account-delete:${session.id}`, 5, 15 * 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { error: 'Too many attempts. Try again shortly.' },
      { status: 429, headers: rateLimitHeaders(limit) },
    );
  }

  const user = await db.user.findUnique({ where: { id: session.id } });
  if (!user) return fail('Account not found.', 404);

  if (!(await verifyPassword(body.password, user.passwordHash))) {
    return fail('Your password is not correct.', 403);
  }

  try {
    const result = await deleteAccount(user.id, {
      cancelSubscription: billingEnabled() ? cancelWithStripe : null,
    });
    // No email or name in the log: the point of the request is that we stop
    // holding them.
    log.info('account.deleted', {
      deletedOrganizations: result.deletedOrganizations,
      cancelledSubscriptions: result.cancelledSubscriptions,
    });
  } catch (err) {
    if (err instanceof AccountDeletionError) return fail(err.message, DELETION_STATUS[err.code]);
    throw err;
  }

  // The session rows went with the user; this clears the cookie.
  await destroySession();
  return NextResponse.json({ ok: true });
});
