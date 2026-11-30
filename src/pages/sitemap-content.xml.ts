import type { APIRoute } from 'astro';
import { contentEntries, urlset } from '../lib/server/sitemap';
import { site } from '../lib/server/site';

export const prerender = false;

export const GET: APIRoute = async () => new Response(urlset(await contentEntries(site())), { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=900' } });
