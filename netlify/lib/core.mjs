// 共享逻辑:合并 + 请求处理(store 由外部注入,便于测试)
const HEX64 = /^[a-f0-9]{64}$/;
const MAX_DOC = 5 * 1024 * 1024;
const MAX_REP = 4.5 * 1024 * 1024;

export function mergeDocs(a, b) {
  a = a || {}; b = b || {};
  const tomb = {};
  [a.tomb, b.tomb].forEach(t => Object.keys(t || {}).forEach(id => { tomb[id] = Math.max(tomb[id] || 0, t[id]); }));
  const out = { tomb };
  ['records', 'contests', 'scores', 'illness', 'meds', 'poop', 'extra'].forEach(coll => {
    const m = {};
    [a[coll], b[coll]].forEach(list => (list || []).forEach(it => {
      if (!it || !it.id) return;
      const cur = m[it.id];
      if (!cur || (it.u || 0) > (cur.u || 0)) m[it.id] = it;
    }));
    out[coll] = Object.keys(m).map(id => m[id]).filter(it => !(tomb[it.id] && tomb[it.id] >= (it.u || 0)));
  });
  // 同一天出现两条记录(两台设备分别新增)时合并成一条
  const byDate = {};
  const keep = [];
  // 同一天允许有多条:自己测/医院测、早晨/晚上各一条;只有日期、来源、早晚都相同才算重复
  out.records.forEach(r => { const g = r.date + '|' + (r.src || 'self') + '|' + (r.tod || ''); (byDate[g] = byDate[g] || []).push(r); });
  Object.keys(byDate).forEach(d => {
    const L = byDate[d].sort((x, y) => (y.u || 0) - (x.u || 0));
    if (L.length === 1) { keep.push(L[0]); return; }
    const base = Object.assign({}, L[0]);
    for (let i = 1; i < L.length; i++) {
      Object.keys(L[i]).forEach(k => { if (base[k] == null || base[k] === '') base[k] = L[i][k]; });
      tomb[L[i].id] = Math.max(tomb[L[i].id] || 0, Date.now());
    }
    keep.push(base);
  });
  out.records = keep;
  const ca = a.child, cb = b.child;
  out.child = !ca ? cb : !cb ? ca : ((cb.u || 0) > (ca.u || 0) ? cb : ca);
  const rep = {};
  [a.reports, b.reports].forEach(r => Object.keys(r || {}).forEach(id => { if (!rep[id]) rep[id] = r[id]; }));
  Object.keys(rep).forEach(id => { if (tomb[id]) delete rep[id]; });
  out.reports = rep;
  return out;
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
}

const MAX_FAIL = 2;
const LOCK_MS = 24 * 3600 * 1000;

async function sha(t) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t));
  return Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, '0')).join('');
}

function clientIp(req, ip) {
  if (ip) return ip;
  const h = req.headers;
  return h.get('x-nf-client-connection-ip') || (h.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';
}

export async function handle(req, store, ip) {
  const url = new URL(req.url);
  const key = req.headers.get('x-fk') || '';
  const a = url.searchParams.get('a');
  const fk = 'fail/' + (await sha('ip:' + clientIp(req, ip)));
  const now = Date.now();
  let rec = (await store.get(fk, { type: 'json' })) || { n: 0, t: now };
  if (rec.n >= MAX_FAIL && now - rec.t < LOCK_MS) {
    return json({ error: 'locked', until: rec.t + LOCK_MS }, 429);
  }
  if (rec.n >= MAX_FAIL) rec = { n: 0, t: now };
  const fail = async () => {
    rec.n += 1;
    rec.t = now;
    await store.setJSON(fk, rec);
    if (rec.n >= MAX_FAIL) return json({ error: 'locked', until: now + LOCK_MS }, 429);
    return json({ error: 'denied', left: MAX_FAIL - rec.n }, 403);
  };
  if (!HEX64.test(key)) return fail();
  const mode = req.headers.get('x-mode') || '';
  const exists = !!(await store.get(key + '/doc', { type: 'json' }));
  if (mode === 'create') {
    if (a !== 'doc' || req.method !== 'POST' || exists) return fail();
  } else if (!exists) {
    return fail();
  }
  if (a === 'doc' && req.method === 'POST') {
    const text = await req.text();
    if (text.length > MAX_DOC) return json({ error: 'too large' }, 413);
    let local;
    try { local = JSON.parse(text); } catch (e) { return json({ error: 'bad json' }, 400); }
    const dk = key + '/doc';
    const remote = await store.get(dk, { type: 'json' });
    const merged = mergeDocs(remote, local);
    await store.setJSON(dk, merged);
    const have = [];
    for (const id of Object.keys(merged.reports || {})) {
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) continue;
      const md = await store.getMetadata(key + '/rep/' + id);
      if (md) have.push(id);
    }
    merged.have = have;
    return json(merged);
  }
  if (a === 'doc' && req.method === 'GET') {
    const remote = await store.get(key + '/doc', { type: 'json' });
    return json(remote || {});
  }
  const id = url.searchParams.get('id') || '';
  if (a === 'rep' && /^[A-Za-z0-9_-]{1,64}$/.test(id)) {
    const rk = key + '/rep/' + id;
    if (req.method === 'PUT') {
      const buf = await req.arrayBuffer();
      if (buf.byteLength > MAX_REP) return json({ error: 'too large' }, 413);
      await store.set(rk, buf, { metadata: { type: req.headers.get('content-type') || 'application/octet-stream' } });
      return json({ ok: true });
    }
    if (req.method === 'GET') {
      const r = await store.getWithMetadata(rk, { type: 'arrayBuffer' });
      if (!r) return json({ error: 'not found' }, 404);
      return new Response(r.data, { status: 200, headers: { 'content-type': (r.metadata && r.metadata.type) || 'application/octet-stream', 'cache-control': 'no-store' } });
    }
  }
  return json({ error: 'bad request' }, 400);
}
