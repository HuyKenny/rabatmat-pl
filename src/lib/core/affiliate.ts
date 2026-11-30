/**
 * Affiliate link rules (port of kuponmat_affiliate_network + affiliate-registry.php, extended).
 * The network is decided by explicit integration data first (offer.network_id from the import);
 * host detection is only a fallback for manual offers and for auditing.
 */
import { hostOf } from './text';

export type NetworkId = 'ehub' | 'cj' | 'dognet' | 'affiliateport' | 'affial' | 'espoluprace' | 'awin' | 'tradedoubler' | 'admitad' | 'tradetracker' | 'affilmaster' | 'pap' | 'own';

/** Tracking hosts per network (substring match on the host). go.dognet.com is Dognet (regression from CZ, 9. 9. 2026). */
const HOSTS: Array<[NetworkId, RegExp]> = [
  ['ehub', /(^|\.)ehub\.(cz|sk)$/],
  ['cj', /(^|\.)(dpbolvw\.net|anrdoezrs\.net|kqzyfj\.com|jdoqocy\.com|tkqlhce\.com|emjcd\.com|ftjcfx\.com|afcyhf\.com|qksrv\.net)$/],
  ['dognet', /(^|\.)dognet\.(com|sk|cz)$/],
  ['affiliateport', /(^|\.)(affiliateport\.(eu|com)|scaletrk\.com)$/],
  ['affial', /(^|\.)affial\.com$/],
  ['espoluprace', /(^|\.)(espoluprace\.cz|go2cloud\.org)$/],
  ['awin', /(^|\.)(awin1\.com|zenaps\.com)$/],
  ['tradedoubler', /(^|\.)(tradedoubler\.com|clk\.tradedoubler\.com|pdt\.tradedoubler\.com)$/],
  ['admitad', /(^|\.)(admitad\.com|ad\.admitad\.com|lenkmio\.com)$/],
  ['tradetracker', /(^|\.)tradetracker\.net$/],
  ['affilmaster', /(^|\.)affilmaster\.(com|cz|sk)$/],
];

/** Network from a URL; PAP-style parameters (a_aid/a_bid) mark a self-hosted program. */
export function detectNetwork(url: string | null | undefined): NetworkId | null {
  if (!url) return null;
  const host = hostOf(url);
  if (!host) return null;
  for (const [id, re] of HOSTS) if (re.test(host)) return id;
  try {
    const u = new URL(url);
    if (u.searchParams.has('a_aid') || u.searchParams.has('a_bid') || u.searchParams.has('a_box')) return 'pap';
  } catch {
    return null;
  }
  return null;
}

export function isAffiliateUrl(url: string | null | undefined): boolean {
  return detectNetwork(url) !== null;
}

/** Only http(s) URLs to a real host; rejects javascript:, data:, credentials in URL, IP literals of private ranges. */
export function isSafeOutboundUrl(raw: string | null | undefined): boolean {
  if (!raw) return false;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
  if (u.username || u.password) return false;
  const h = u.hostname.toLowerCase();
  if (!h.includes('.') || h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return false;
  if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h) || h.startsWith('[')) return false;
  return true;
}

export interface OutboundInput {
  network_id: string | null;
  affiliate_url: string | null;
  target_url: string | null;
  link_status: string;
}

export interface OutboundTarget { url: string; network: string | null; affiliate: boolean }

/**
 * Where /go sends the visitor. Affiliate URL from the integration wins; a plain target URL is used only
 * when the editor marked the link as intentionally non-affiliate. Anything unsafe → null (404 at /go).
 * `subId` is appended only for networks with a documented sub-ID parameter (CJ: sid).
 */
export function resolveOutbound(o: OutboundInput, subId?: { param: string | null; value: string }): OutboundTarget | null {
  if (o.affiliate_url && isSafeOutboundUrl(o.affiliate_url)) {
    let url = o.affiliate_url;
    if (subId?.param && /^[a-z0-9_-]{1,64}$/i.test(subId.value)) {
      const u = new URL(url);
      if (!u.searchParams.has(subId.param)) u.searchParams.set(subId.param, subId.value);
      url = u.toString();
    }
    return { url, network: o.network_id ?? detectNetwork(o.affiliate_url), affiliate: true };
  }
  if (o.link_status === 'non_affiliate_intentional' && o.target_url && isSafeOutboundUrl(o.target_url)) {
    return { url: o.target_url, network: null, affiliate: false };
  }
  return null;
}

/**
 * Deeplink for a campaign template. Placeholders: {url} (encoded destination). Templates come from
 * our own DB (import/editor), never from the request.
 */
export function buildDeeplink(template: string, destination: string): string | null {
  if (!template.includes('{url}') || !isSafeOutboundUrl(destination)) return null;
  const out = template.replace('{url}', encodeURIComponent(destination));
  return isSafeOutboundUrl(out) ? out : null;
}
