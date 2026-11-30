/**
 * Outbound HTTP for importers: host allow-list (SSRF guard), timeout, bounded retries with backoff.
 * The transport is injectable so tests never contact real networks.
 */
export type Transport = (url: string, init: RequestInit) => Promise<Response>;

export interface HttpOptions {
  allowedHosts: string[];
  timeoutMs?: number;
  retries?: number;
  backoffMs?: number;
  sleep?: (ms: number) => Promise<void>;
  maxBytes?: number;
}

export class HttpError extends Error {
  constructor(message: string, readonly status: number, readonly retryable: boolean) {
    super(message);
  }
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export class Http {
  constructor(private transport: Transport, private opts: HttpOptions) {}

  assertAllowed(url: string): URL {
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      throw new HttpError('invalid URL', 0, false);
    }
    if (u.protocol !== 'https:') throw new HttpError(`blocked protocol ${u.protocol}`, 0, false);
    if (!this.opts.allowedHosts.includes(u.hostname)) throw new HttpError(`host not allowed: ${u.hostname}`, 0, false);
    return u;
  }

  async text(url: string, init: RequestInit = {}): Promise<string> {
    this.assertAllowed(url);
    const retries = this.opts.retries ?? 2;
    const sleep = this.opts.sleep ?? defaultSleep;
    let last: unknown;
    for (let attempt = 0; attempt <= retries; attempt++) {
      if (attempt > 0) await sleep((this.opts.backoffMs ?? 800) * 2 ** (attempt - 1));
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), this.opts.timeoutMs ?? 15_000);
      try {
        // Workers fetch supports 'follow' | 'manual' only; redirects are refused below (SSRF: no hop to another host).
        const res = await this.transport(url, { ...init, redirect: 'manual', signal: ctrl.signal });
        if (res.status >= 300 && res.status < 400) throw new HttpError(`redirect ${res.status} refused`, res.status, false);
        if (res.status === 429 || res.status >= 500) {
          last = new HttpError(`HTTP ${res.status}`, res.status, true);
          continue;
        }
        if (!res.ok) throw new HttpError(`HTTP ${res.status}`, res.status, false);
        const body = await res.text();
        if (body.length > (this.opts.maxBytes ?? 20_000_000)) throw new HttpError('response too large', res.status, false);
        return body;
      } catch (e) {
        if (e instanceof HttpError && !e.retryable) throw e;
        // never include the URL in the message: query strings can carry API keys
        last = e instanceof HttpError ? e : new HttpError(e instanceof Error && e.name === 'AbortError' ? 'timeout' : `network error (${e instanceof Error ? `${e.name}: ${e.message.replace(/https?:\/\/\S+/g, '<url>').slice(0, 120)}` : 'unknown'})`, 0, true);
      } finally {
        clearTimeout(timer);
      }
    }
    throw last instanceof Error ? last : new HttpError('request failed', 0, true);
  }

  async json<T>(url: string, init: RequestInit = {}): Promise<T> {
    const body = await this.text(url, { ...init, headers: { accept: 'application/json', ...(init.headers ?? {}) } });
    try {
      return JSON.parse(body) as T;
    } catch {
      throw new HttpError('invalid JSON', 200, false);
    }
  }
}
