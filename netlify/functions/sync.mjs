import { handle } from '../lib/core.mjs';

const ORIGIN = 'https://annycassie.github.io';
const CORS = {
  'access-control-allow-origin': ORIGIN,
  'access-control-allow-headers': 'x-fk, x-mode, content-type',
  'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'access-control-max-age': '86400',
  'vary': 'origin'
};

function withCors(res) {
  const h = new Headers(res.headers);
  for (const k in CORS) h.set(k, CORS[k]);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}

export default async (req, context) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  const { getStore } = await import('@netlify/blobs');
  const store = getStore('growth-family');
  try {
    return withCors(await handle(req, store, context && context.ip));
  } catch (e) {
    return withCors(new Response(JSON.stringify({ error: String((e && e.message) || e) }), { status: 500, headers: { 'content-type': 'application/json' } }));
  }
};
