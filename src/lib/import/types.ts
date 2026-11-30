import type { Discount } from '../core/money';
import type { MarketVerdict } from '../core/market';
import type { Http } from './http';

export type OfferType = 'code' | 'deal' | 'printable' | 'bonus';
export type Approval = 'approved' | 'pending' | 'rejected' | 'not_joined' | 'unknown';

export interface CampaignDraft {
  externalId: string;
  name: string;
  webUrl: string | null;
  country: string | null;
  approval: Approval;
  couponAllowed: 'yes' | 'no' | 'unknown';
  restrictions: string | null;
  trackingUrl: string | null;
  deeplinkTemplate: string | null;
}

export interface OfferDraft {
  externalId: string;
  campaign: CampaignDraft;
  type: OfferType;
  title: string;
  description: string | null;
  conditions: string | null;
  code: string | null;
  discount: Discount | null;
  minOrderMinor: number | null;
  startsAt: number | null;
  endsAt: number | null;
  endsDateOnly: boolean;
  sourceTz: string;
  targetUrl: string | null;
  affiliateUrl: string | null;
  exclusive: boolean;
  market: MarketVerdict;
  raw: unknown;
}

export interface AdapterContext {
  http: Http;
  secrets: Record<string, string | undefined>;
  now: number;
}

export interface PageResult {
  offers: OfferDraft[];
  /** campaigns seen on this page (also those without offers) */
  campaigns?: CampaignDraft[];
  /** rows dropped by the adapter (not PL, malformed) with a reason, for the run report */
  skipped: Array<{ externalId: string; reason: string }>;
  nextCursor: string | null;
}

/** One shop of a network catalog (no coupon needed). */
export interface CatalogEntry {
  campaign: CampaignDraft;
  name: string;
  homepage: string;
  logoUrl: string | null;
  categories: string[];
  market: MarketVerdict;
}

export interface Adapter {
  id: string;
  network: string;
  /** hosts the adapter may call (SSRF allow-list) */
  hosts: string[];
  /** secret names the adapter needs; missing secret → the run fails with a clear message */
  requiredSecrets: string[];
  /**
   * true = a run that reaches nextCursor === null without errors listed EVERY current offer of the source,
   * so offers not seen can be retired. false = partial feeds: never retire by absence.
   */
  fullListing: boolean;
  fetchPage(ctx: AdapterContext, cursor: string | null): Promise<PageResult>;
  /** All PL shops of the network (approved or not); optional — networks without a campaign list return nothing. */
  fetchCatalog?(ctx: AdapterContext): Promise<{ entries: CatalogEntry[]; skipped: Array<{ externalId: string; reason: string }> }>;
}
