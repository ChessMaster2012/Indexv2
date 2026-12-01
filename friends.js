/* Friends: send / accept / decline / cancel / remove / block, by username only (no real names, emails or codes are ever exposed).
   Stored in data/friends.json and mirrored to one index_library row (id 'friends:all') so it survives redeploys. */
'use strict';
const fs = require('fs'), path = require('path');
const MAX_FRIENDS = 100, MAX_OUT = 40, MAX_BLOCK = 100;
function init({ app, dataDir, table, supabase, findByUsername, byId, isBanned, nameOf, badgeOf }) {
  const FILE = path.join(dataDir, 'friends.json'), TABLE = table || 'index_accounts', ROW = 'sys:friends', zlib = require('zlib');
  let loaded = false;
  const pack = o => zlib.gzipSync(Buffer.from(JSON.stringify(o))).toString('base64'), unpack = s => JSON.parse(zlib.gunzipSync(Buffer.from(s, 'base64')).toString('utf8'));
  let db = {}; // uid -> { f:[], i:[], o:[], b:[] }
  const seen = new Map(), rate = new Map(), codes = new Map(); let timer = null;
  const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', crypto = require('crypto');
  const normCode = c => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  function newCode(uid) {
    const r = rec(uid); if (r.c) codes.delete(r.c);
    for (let t = 0; t < 20; t++) { const b = crypto.randomBytes(8); let c = ''; for (let i = 0; i < 8; i++) c += ALPHA[b[i] % ALPHA.length]; if (!codes.has(c)) { r.c = c; codes.set(c, uid); return c; } }
    throw new Error('code');
  }
  const codeOf = uid => { const r = rec(uid); if (!r.c || codes.get(r.c) !== uid) { if (r.c && !codes.has(r.c)) codes.set(r.c, uid); else newCode(uid); mark(); } return r.c; };
  const rec = id => db[id] || (db[id] = { f: [], i: [], o: [], b: [] });
  const reindex = () => Object.keys(db).forEach(k => { const c = db[k] && db[k].c; if (c && !codes.has(c)) codes.set(c, k); else if (c) delete db[k].c; });
  const has = (a, x) => a.indexOf(x) !== -1, del = (a, x) => { const i = a.indexOf(x); if (i !== -1) a.splice(i, 1); };
  function saveFile() { try { if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(FILE + '.tmp', JSON.stringify(db)); fs.renameSync(FILE + '.tmp', FILE); } catch (e) { console.error('friends: save failed:', e.message); } }
  async function flush() {
    timer = null; saveFile(); if (!supabase || !supabase.enabled) return;
    if (!loaded) { timer = setTimeout(flush, 5000); return; } // never overwrite the saved copy before it has been read
    try { await supabase.request(`${TABLE}?on_conflict=id`, { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify([{ id: ROW, method: 'system', account_data_blob: pack(db), updated_at: new Date().toISOString() }]) }); }
    catch (e) { console.error('friends: supabase mirror failed:', e.message); timer = setTimeout(flush, 30000); }
  }
  const mark = () => { if (!timer) timer = setTimeout(flush, 3000); };
  async function load() {
    try { if (fs.existsSync(FILE)) { const j = JSON.parse(fs.readFileSync(FILE, 'utf8')); if (j && typeof j === 'object') { db = j; reindex(); } } } catch (e) { console.error('friends: load failed:', e.message); }
    if (supabase && supabase.enabled) {
      try { const rows = await supabase.request(`${TABLE}?select=id,account_data_blob&id=eq.${encodeURIComponent(ROW)}&limit=1`); const d = rows && rows[0] && rows[0].account_data_blob ? unpack(rows[0].account_data_blob) : null; if (d && typeof d === 'object') { Object.keys(d).forEach(k => { db[k] = d[k]; }); reindex(); loaded = true; } else loaded = true; }
      catch (e) { console.error('friends: supabase load failed, will retry:', e.message); setTimeout(load, 15000); return; }
    }
    loaded = true;
  }
  load();
  const person = async id => { const u = await byId(id); if (!u || (isBanned && isBanned(id))) return null; return { id, name: nameOf(u), badge: badgeOf ? badgeOf(u) : '' }; };
  const list = async ids => (await Promise.all(ids.map(person))).filter(Boolean);
  function limited(uid, n) { const now = Date.now(), r = (rate.get(uid) || []).filter(t => now - t < 60000); if (r.length >= n) { rate.set(uid, r); return true; } r.push(now); rate.set(uid, r); return false; }
  const auth = (req, res) => { if (!req.user) { res.status(401).json({ error: 'Sign in to use friends.' }); return null; } seen.set(req.user.id, Date.now()); return req.user; };
  async function state(uid) {
    const r = rec(uid), now = Date.now(), L = await Promise.all([list(r.f), list(r.i), list(r.o), list(r.b)]);
    return { ok: true, friends: L[0].map(p => Object.assign(p, { online: now - (seen.get(p.id) || 0) < 120000 })).sort((a, b) => (b.online - a.online) || a.name.localeCompare(b.name)),
      incoming: L[1], outgoing: L[2], blocked: L[3], limits: { friends: MAX_FRIENDS }, code: codeOf(uid) };
  }
  const link = (a, b) => { const x = rec(a), y = rec(b); [[x, b], [y, a]].forEach(p => { del(p[0].i, p[1]); del(p[0].o, p[1]); if (!has(p[0].f, p[1])) p[0].f.push(p[1]); }); };
  app.get('/api/friends', async (req, res) => { const u = auth(req, res); if (!u) return; res.json(await state(u.id)); });
  app.get('/api/friends/count', async (req, res) => { const u = auth(req, res); if (!u) return; res.json({ ok: true, incoming: (await list(rec(u.id).i)).length }); });
  const act = {
    async request(u, body) {
      let t;
      if (body.code != null) { const cid = codes.get(normCode(body.code)); t = cid ? await byId(cid) : null; if (!t || (isBanned && isBanned(t.id))) return [404, 'That friend code or link is not valid anymore.']; }
      else { const name = String(body.username || '').trim().replace(/^@/, ''); if (!name || name.length > 60) return [400, 'Enter a username.'];
        t = await findByUsername(name); if (!t || (isBanned && isBanned(t.id))) return [404, 'No student with that username.']; }
      if (t.id === u.id) return [400, "That's you!"];
      const me = rec(u.id), them = rec(t.id);
      if (has(me.f, t.id)) return [400, 'You are already friends.'];
      if (has(them.b, u.id)) return [404, 'No student with that username.']; // blocked users get the same answer as "not found"
      if (has(me.b, t.id)) return [400, 'You blocked this student. Unblock them first.'];
      if (has(me.i, t.id)) { link(u.id, t.id); return [200, 'You are now friends with ' + nameOf(t) + '!']; }
      if (has(me.o, t.id)) return [400, 'Request already sent.'];
      if (me.o.length >= MAX_OUT) return [400, 'Too many pending requests. Wait for some to be answered or cancel a few.'];
      if (me.f.length >= MAX_FRIENDS) return [400, 'Your friends list is full.'];
      me.o.push(t.id); them.i.push(u.id); return [200, 'Request sent to ' + nameOf(t) + '.'];
    },
    async newcode(u) { newCode(u.id); return [200, 'New code made. Your old code and link no longer work.']; },
    accept(u, b) { const id = String(b.id || ''), me = rec(u.id); if (!has(me.i, id)) return [404, 'That request is gone.']; if (me.f.length >= MAX_FRIENDS) return [400, 'Your friends list is full.']; link(u.id, id); return [200, 'Friend added.']; },
    decline(u, b) { const id = String(b.id || ''); del(rec(u.id).i, id); del(rec(id).o, u.id); return [200, 'Request declined.']; },
    cancel(u, b) { const id = String(b.id || ''); del(rec(u.id).o, id); del(rec(id).i, u.id); return [200, 'Request cancelled.']; },
    remove(u, b) { const id = String(b.id || ''); del(rec(u.id).f, id); del(rec(id).f, u.id); return [200, 'Friend removed.']; },
    async block(u, b) {
      const id = String(b.id || ''); if (id === u.id || !(await byId(id))) return [400, 'Cannot block that student.']; const me = rec(u.id);
      if (!has(me.b, id)) { if (me.b.length >= MAX_BLOCK) return [400, 'Block list is full.']; me.b.push(id); }
      del(me.f, id); del(rec(id).f, u.id); del(me.i, id); del(me.o, id); del(rec(id).i, u.id); del(rec(id).o, u.id); return [200, 'Blocked.'];
    },
    unblock(u, b) { del(rec(u.id).b, String(b.id || '')); return [200, 'Unblocked.']; }
  };
  Object.keys(act).forEach(k => app.post('/api/friends/' + k, async (req, res) => {
    const u = auth(req, res); if (!u) return;
    if (limited(u.id, 30)) return res.status(429).json({ error: 'Slow down a little.' });
    const r = await act[k](u, req.body && typeof req.body === 'object' ? req.body : {});
    if (r[0] === 200) { mark(); return res.json(Object.assign(await state(u.id), { message: r[1] })); }
    res.status(r[0]).json({ error: r[1] });
  }));
  return { areFriends: (a, b) => has(rec(a).f, b) };
}
module.exports = { init };
