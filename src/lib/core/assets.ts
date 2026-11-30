/**
 * Versioned URLs for the static brand files in /assets (served with a 30-day cache, so an unchanged URL keeps an old logo in
 * browsers). Bump ASSET_V whenever logo.svg, icons, the manifest or the social image change.
 */
export const ASSET_V = '20261130b';
export const asset = (path: string): string => `${path}?v=${ASSET_V}`;
/** The social image has its own file name: Facebook / X / Slack cache by URL and ignore query changes for a long time. */
export const OG_DEFAULT = '/assets/og-rabatmat.png';
