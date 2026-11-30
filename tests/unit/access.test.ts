/** Scenarios 10 + 11: admin auth verifies the Access JWT (signature, iss, aud, exp) and the dev bypass is local-only. */
import { beforeAll, describe, expect, it } from 'vitest';
import { authenticateAdmin, verifyAccessJwt, type Jwk } from '../../src/lib/server/access';

const TEAM = 'team.cloudflareaccess.com';
const AUD = 'aud-123';
let priv: CryptoKey;
let jwk: Jwk;
let otherPriv: CryptoKey;

const b64url = (b: ArrayBuffer | Uint8Array) => Buffer.from(b instanceof Uint8Array ? b : new Uint8Array(b)).toString('base64url');
async function sign(payload: Record<string, unknown>, key = priv, kid = 'k1'): Promise<string> {
  const h = b64url(new TextEncoder().encode(JSON.stringify({ alg: 'RS256', kid, typ: 'JWT' })));
  const p = b64url(new TextEncoder().encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${h}.${p}`));
  return `${h}.${p}.${b64url(sig)}`;
}
const now = Math.floor(Date.now() / 1000);
const good = () => ({ iss: `https://${TEAM}`, aud: [AUD], exp: now + 600, iat: now, email: 'admin@example.test' });

beforeAll(async () => {
  const gen = () => crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']) as Promise<CryptoKeyPair>;
  const kp = await gen();
  priv = kp.privateKey;
  const pub = (await crypto.subtle.exportKey('jwk', kp.publicKey)) as { n: string; e: string };
  jwk = { kid: 'k1', kty: 'RSA', n: pub.n, e: pub.e };
  otherPriv = (await gen()).privateKey;
});

describe('Access JWT verification', () => {
  it('accepts a valid token', async () => {
    const r = await verifyAccessJwt(await sign(good()), { team: TEAM, aud: AUD, jwks: [jwk] });
    expect(r).toEqual({ ok: true, email: 'admin@example.test' });
  });
  it.each([
    ['wrong audience', { aud: ['other'] }],
    ['wrong issuer', { iss: 'https://evil.cloudflareaccess.com' }],
    ['expired', { exp: now - 3600 }],
    ['no identity', { email: undefined, sub: undefined }],
  ])('rejects %s', async (_n, patch) => {
    const r = await verifyAccessJwt(await sign({ ...good(), ...patch }), { team: TEAM, aud: AUD, jwks: [jwk] });
    expect(r.ok).toBe(false);
  });
  it('rejects a token signed by another key and garbage', async () => {
    expect((await verifyAccessJwt(await sign(good(), otherPriv), { team: TEAM, aud: AUD, jwks: [jwk] })).ok).toBe(false);
    expect((await verifyAccessJwt('a.b.c', { team: TEAM, aud: AUD, jwks: [jwk] })).ok).toBe(false);
    expect((await verifyAccessJwt(await sign(good(), priv, 'unknown'), { team: TEAM, aud: AUD, jwks: [jwk] })).ok).toBe(false);
  });
});

describe('authenticateAdmin (scenario 10)', () => {
  const req = (h: Record<string, string> = {}) => new Request('https://rabatmat.pl/api/admin/x', { headers: h });
  const fetchJwks = (async () => new Response(JSON.stringify({ keys: [jwk] }))) as unknown as typeof fetch;
  it('refuses requests without a token', async () => {
    const r = await authenticateAdmin(req(), { ENVIRONMENT: 'production', ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD } as never, fetchJwks);
    expect(r).toMatchObject({ ok: false, status: 401 });
  });
  it('a header with an e-mail alone is not enough', async () => {
    const r = await authenticateAdmin(req({ 'cf-access-authenticated-user-email': 'admin@example.test' }), { ENVIRONMENT: 'production', ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD } as never, fetchJwks);
    expect(r.ok).toBe(false);
  });
  it('accepts a valid Access token', async () => {
    const r = await authenticateAdmin(req({ 'cf-access-jwt-assertion': await sign(good()) }), { ENVIRONMENT: 'production', ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD } as never, fetchJwks);
    expect(r).toMatchObject({ ok: true, email: 'admin@example.test', via: 'access' });
  });
  it('closes (503) when Access is not configured', async () => {
    expect(await authenticateAdmin(req(), { ENVIRONMENT: 'staging' } as never)).toMatchObject({ ok: false, status: 503 });
  });
  it('dev bypass works only in local/test, never in staging or production', async () => {
    expect((await authenticateAdmin(req(), { ENVIRONMENT: 'local', ADMIN_DEV_BYPASS: '1' } as never)).ok).toBe(true);
    expect((await authenticateAdmin(req(), { ENVIRONMENT: 'production', ADMIN_DEV_BYPASS: '1', ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD } as never, fetchJwks)).ok).toBe(false);
    expect((await authenticateAdmin(req(), { ENVIRONMENT: 'staging', ADMIN_DEV_BYPASS: '1', ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD } as never, fetchJwks)).ok).toBe(false);
    expect((await authenticateAdmin(req(), { ADMIN_DEV_BYPASS: '1' } as never)).ok).toBe(false);
  });
});

describe('Access service tokens', () => {
  it('identifies a service token by its common_name', async () => {
    const r = await verifyAccessJwt(await sign({ iss: `https://${TEAM}`, aud: [AUD], exp: now + 600, common_name: 'abc.access', sub: '' }), { team: TEAM, aud: AUD, jwks: [jwk] });
    expect(r).toEqual({ ok: true, email: 'service:abc.access' });
  });
});
