import { handle } from '../lib/core.mjs';

export default async (req, context) => {
  const { getStore } = await import('@netlify/blobs');
  const store = getStore('growth-family');
  try {
    return await handle(req, store, context && context.ip);
  } catch (e) {
    return new Response(JSON.stringify({ error: String((e && e.message) || e) }), { status: 500, headers: { 'content-type': 'application/json' } });
  }
};
