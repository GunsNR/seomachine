import { LegalPage } from '@/components/marketing/LegalPage';
import { ACCOUNT_DELETION, ACCOUNT_DELETION_UPDATED } from '@/content/legal';
import { pageMetadata } from '@/lib/metadata';
import { brand } from '../../../../brand.config';

export const metadata = pageMetadata({
  title: 'Account deletion',
  description: `How to delete your ${brand.name} account, what is deleted, what is kept and why — including how to ask for deletion if you cannot sign in.`,
  path: '/account-deletion',
});

/**
 * Public by design (ADR-020): Google Play requires a deletion route that works
 * without the app or a session. It is also where the in-app deletion lands.
 */
export default async function AccountDeletionPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { deleted } = await searchParams;

  return (
    <>
      {deleted === '1' && (
        <div className="container-x pt-8">
          <p
            role="status"
            className="mx-auto max-w-3xl rounded-xl bg-ok/10 p-5 text-[0.9rem] font-semibold text-ink ring-1 ring-ok/25"
          >
            Your account has been deleted. You have been signed out.
          </p>
        </div>
      )}
      <LegalPage
        title="Account deletion"
        updated={ACCOUNT_DELETION_UPDATED}
        intro={`You can delete your ${brand.shortName} account at any time, from inside the app, without contacting us. This page explains how, what is removed, and the little we are required to keep.`}
        sections={ACCOUNT_DELETION}
      />
    </>
  );
}
