import { handle, type VotesEnv } from './handler';

export default {
  async fetch(request: Request, env: VotesEnv): Promise<Response> {
    try {
      return await handle(request, env, (caches as unknown as { default: Cache }).default);
    } catch {
      return new Response(JSON.stringify({ ok: false }), { status: 500, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
    }
  },
};
