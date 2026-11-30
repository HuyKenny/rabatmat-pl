import type { APIRoute } from 'astro';
import { storeEntries, urlset } from '../lib/server/sitemap';
import { site } from '../lib/server/site';

export const prerender = false;

export const GET: APIRoute = async () => new Response(urlset(await storeEntries(site())), { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=900' } });
