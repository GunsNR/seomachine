import { brand } from '../../brand.config';

export interface PublicContact {
  /** Display form, e.g. "+1 (555) 010-0000". */
  phone: string;
  /** Dial form for a `tel:` link: digits and a leading plus only. */
  tel: string;
  address: (typeof brand)['address'];
}

/**
 * The phone number and postal address that may appear on a public page.
 *
 * Returns null while `brand.identityVerified` is false. Until an owner has
 * confirmed them, the values in brand.config are placeholders, and ADR-013
 * keeps placeholder contact details unpublished: a phone number on the page is
 * an assertion that a real business answers it. Public copy reads contact
 * details only through this function — `tests/marketing-truth.test.ts`
 * enforces that — so forgetting the check cannot publish a placeholder.
 *
 * The email address is not gated: it is the product's own domain, and it is
 * already emitted unconditionally in Organization markup.
 */
export function publicContact(verified: boolean = brand.identityVerified): PublicContact | null {
  if (!verified) return null;
  return {
    phone: brand.phone,
    tel: brand.phone.replace(/[^+\d]/g, ''),
    address: brand.address,
  };
}
