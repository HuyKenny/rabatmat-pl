/**
 * Brands that asked not to be listed on Rabatmat at all: no store page, no offers (expired ones included), no mentions.
 * Every importer and store/offer script skips them (src/lib/import/engine.ts, scripts/add-*.ts, publish-stores.ts,
 * sync-ap-approvals.ts, apply-store-texts.ts). Their old store row stays `hidden` with a locked status, offers stay
 * `hidden` with a locked publish_status, and the old store and /go/ URLs 301-redirect to a competitor store page (D1 `redirects`
 * rows → `_redirects` in the static build; Kenny 22. 12. 2026: never 410/404 for these).
 *
 * `key` is the brand label of the shop domain (mixit.pl / mixit.cz → "mixit"); it matches as a whole word in a store or
 * campaign name, a host or a URL, so "MIXIT.PL", "Mixit" and "https://www.mixit.cz/" all match, "remixity" does not.
 */
import { normalize } from './text';

export const BLOCKED_BRANDS: ReadonlyArray<{ key: string; since: string; note: string }> = [
  { key: 'mixit', since: '2026-12-22', note: 'MIXIT asked by e-mail to be left out of Rabatmat, Kuponmat.cz and Kuponmat.sk' },
];

const RE = new RegExp(`(^|[^a-z0-9])(${BLOCKED_BRANDS.map((b) => b.key).join('|')})([^a-z0-9]|$)`);

/** True when any of the given names / hosts / URLs belongs to a blocked brand. */
export function isBlockedBrand(...parts: Array<string | null | undefined>): boolean {
  return parts.some((p) => !!p && RE.test(normalize(p)));
}
