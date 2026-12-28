'use client';

import { useState } from 'react';
import { KeyRound, Loader2, Save, Trash2 } from 'lucide-react';
import { Field, FormError, FormSuccess, inputClass } from '@/components/app/Field';
import { useAction } from '@/components/app/use-action';

export function ProfileForm({ name, orgName }: { name: string; orgName: string }) {
  const [yourName, setYourName] = useState(name);
  const [workspace, setWorkspace] = useState(orgName);
  const { run, pending, error, success, setSuccess } = useAction();

  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        await run(
          '/api/app/account',
          { method: 'PATCH', body: { name: yourName, orgName: workspace } },
          { onSuccess: () => setSuccess('Profile saved.') },
        );
      }}
      className="space-y-4 p-5"
    >
      <Field label="Your name" required>
        <input value={yourName} onChange={(e) => setYourName(e.target.value)} required maxLength={120} className={inputClass} />
      </Field>
      <Field label="Workspace name" required hint="Shown on white-label reports.">
        <input value={workspace} onChange={(e) => setWorkspace(e.target.value)} required maxLength={160} className={inputClass} />
      </Field>

      <FormError message={error} />
      <FormSuccess message={success} />

      <button type="submit" disabled={pending} className="btn btn-md btn-primary">
        {pending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Save className="h-4 w-4" aria-hidden="true" />}
        Save profile
      </button>
    </form>
  );
}

export function PasswordForm() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const { run, pending, error, success, setError, setSuccess } = useAction();

  const mismatch = confirm.length > 0 && next !== confirm;

  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (next !== confirm) {
          setError('The two new passwords do not match.');
          return;
        }
        const data = await run(
          '/api/app/account',
          { body: { currentPassword: current, newPassword: next } },
          { refresh: false, onSuccess: () => setSuccess('Password changed.') },
        );
        if (data) { setCurrent(''); setNext(''); setConfirm(''); }
      }}
      className="space-y-4 p-5"
    >
      <Field label="Current password" required>
        <input
          type="password" value={current} onChange={(e) => setCurrent(e.target.value)}
          required maxLength={200} autoComplete="current-password" className={inputClass}
        />
      </Field>
      <Field label="New password" required hint="At least 10 characters.">
        <input
          type="password" value={next} onChange={(e) => setNext(e.target.value)}
          required minLength={10} maxLength={200} autoComplete="new-password" className={inputClass}
        />
      </Field>
      <Field label="Confirm new password" required>
        <input
          type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)}
          required maxLength={200} autoComplete="new-password" className={inputClass}
          aria-invalid={mismatch}
        />
      </Field>

      {mismatch && (
        <p role="alert" className="text-[0.8rem] font-semibold text-bad">
          The two new passwords do not match.
        </p>
      )}

      <FormError message={error} />
      <FormSuccess message={success} />

      <button
        type="submit"
        disabled={pending || !current || next.length < 10 || mismatch}
        className="btn btn-md btn-primary"
      >
        {pending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <KeyRound className="h-4 w-4" aria-hidden="true" />}
        Change password
      </button>
    </form>
  );
}

/**
 * Permanent, immediate account deletion (ADR-020). Required in-app by Apple
 * 5.1.1(v) and Google Play's account deletion policy.
 */
export function DeleteAccountForm({ workspaceShared }: { workspaceShared: boolean }) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const { run, pending, error } = useAction();

  const confirmed = confirm === 'DELETE';

  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        const data = await run(
          '/api/app/account',
          { method: 'DELETE', body: { password, confirm } },
          { refresh: false },
        );
        // A full navigation, not a router push: the session is gone, and every
        // cached server component on this page belongs to a deleted account.
        if (data) window.location.assign('/account-deletion?deleted=1');
      }}
      className="space-y-4 p-5"
    >
      <div className="rounded-lg bg-bad/10 p-4 text-[0.85rem] leading-relaxed text-ink ring-1 ring-bad/25">
        <p className="font-semibold">This cannot be undone.</p>
        <p className="mt-1">
          {workspaceShared
            ? 'Your login and personal details are deleted. The shared workspace and its projects stay with the other members.'
            : 'Your login, your workspace and every project in it — keywords, rankings, prompts, checks, audits, content, leads, connections and API keys — are deleted immediately. Any active subscription is cancelled first.'}
        </p>
        <p className="mt-1">Export anything you want to keep before you continue.</p>
      </div>

      <Field label="Password" required>
        <input
          type="password" value={password} onChange={(e) => setPassword(e.target.value)}
          required maxLength={200} autoComplete="current-password" className={inputClass}
        />
      </Field>
      <Field label="Type DELETE to confirm" required>
        <input
          value={confirm} onChange={(e) => setConfirm(e.target.value)}
          required maxLength={10} autoComplete="off" spellCheck={false} className={inputClass}
        />
      </Field>

      <FormError message={error} />

      <button
        type="submit"
        disabled={pending || !password || !confirmed}
        className="btn btn-md bg-bad text-white hover:bg-bad/90 disabled:opacity-50"
      >
        {pending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Trash2 className="h-4 w-4" aria-hidden="true" />}
        Delete my account
      </button>
    </form>
  );
}
