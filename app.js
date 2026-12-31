{
/* ---------- helpers ---------- */
const $ = s => document.querySelector(s);
/* libraries ship with the app (lib/ next to app.js); the public CDN is only a fallback */
const LIB_BASE = (document.currentScript && document.currentScript.src) || location.href;
const loadLib = (file, cdn, glob, msg) => window[glob] ? Promise.resolve(window[glob]) : new Promise((res, rej) => {
  const add = (src, next) => { const s = document.createElement('script'); s.src = src; s.onload = () => window[glob] ? res(window[glob]) : next(); s.onerror = next; document.head.appendChild(s); };
  add(new URL('lib/' + file, LIB_BASE).href, () => add(cdn, () => rej(new Error(msg))));
});
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const addDays = (iso, n) => { const [y, m, d] = iso.split('-').map(Number); const x = new Date(y, m - 1, d + n); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; };
const hhmm = n => pad(Math.floor(n / 100)) + pad(n % 100);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const nowStamp = () => { const d = new Date(); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
let toastT; const toast = m => { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2600); };
const OFF = new Set(['R', 'V', 'TR', 'SL', 'RH', 'RR', 'RP', 'EX', 'HD', 'OFF', '']);
const ATT = ['NO SHOW', 'SICK LEAVE', 'SICK ON DUTY', 'EMR', 'LATE', 'EXCUSE IN', 'EXCUSE OUT', 'VAC', 'OTHER'];
const ABSENT = new Set(['NO SHOW', 'SICK LEAVE', 'EMR', 'VAC']);
const UNAV = new Set([...ABSENT, 'SICK ON DUTY', 'EXCUSE OUT']); // cannot take (more) flights; their flights need redistribution
const FUNCS = {
  LC: { name: 'FAL Load Control', duties: ['Flights', 'Supervisor', 'SITA & Email Ops', 'Umrah SITA Ops', 'XY A330', 'Apron 5', 'C7', 'Hajj terminal', 'OJT / training'] },
  FIC: { name: 'FIC OAL', duties: ['SITA', 'RADIO', 'FLYNAS', 'O.C.C', 'Reposition / towing', 'Other'] }
};
const FL = ['LC', 'FIC'];
// Never shown in operational rosters: department manager and admin staff (by PRN), plus manager / admin groups
const EXCL = new Set(); // filled from settings/private after sign-in
const exclGroup = g => /(^|_)DM(_C)?$|LC_DM|_SUP_O$/i.test(g || '');
const DEF_SET = { win: { A: [400, 1159], B: [1200, 1959], C: [2000, 359] }, to: { LC: '', FIC: '', ALL: '' } };

/* A staff member can hold more than one position in a shift (no show / reduced manpower): stored as one text "SITA + RADIO" */
function posList(v) { return String(v || '').split(' + ').map(x => x.trim()).filter(Boolean); }
/* ---------- state ---------- */
const S = { users: {}, usersLoaded: false, clog: [], issues: [], monthIss: [], kpiSet: null, prac: {}, lead: {},
  date: todayISO(), shift: 'A', func: 'LC', mode: 'connecting',
  roster: { LC: [], FIC: [], DM: [] }, rmeta: {}, adj: {}, dfs: null, alloc: {}, ot: [], att: [], audits: [], repos: [], stands: { list: [] }, fic: null, lcrep: null, dir: {}, set: DEF_SET, monthOT: null, monthAtt: null, trn: null, logs: {}, prevLogs: {}, delays: []
};
try { const p = JSON.parse(localStorage.getItem('sgs-shift-prefs') || '{}'); if (p.shift) S.shift = p.shift; if (p.func && FUNCS[p.func]) S.func = p.func; } catch (e) {}
{ const h = new Date().getHours(); if (!localStorage.getItem('sgs-shift-prefs')) S.shift = h >= 7 && h < 15 ? 'A' : h >= 15 && h < 23 ? 'B' : 'C'; }
const savePrefs = () => { try { localStorage.setItem('sgs-shift-prefs', JSON.stringify({ shift: S.shift, func: S.func })); } catch (e) {} };

/* ---------- store: db when available, else this device ---------- */
const Store = {
  db: null, subs: [],
  local() { try { return JSON.parse(localStorage.getItem('sgs-shift-local') || '{}'); } catch (e) { return {}; } },
  saveLocal(d) { try { localStorage.setItem('sgs-shift-local', JSON.stringify(d)); } catch (e) { toast('This device could not save'); } },
  cache: {},
  watchDoc(path, cb0) {
    const coll = path.split('/')[0], useH = HIST_COLLS.has(coll);
    const cb = d => { if (d || !useH) { this.cache[path] = d; cb0(d); return; } Hist.doc(path).then(h => { if (h) h._imp = true; cb0(h); }); };
    if (this.db) { const u = this.db.doc(path).onSnapshot(s => cb(s.exists ? s.data() : null), e => console.warn(e)); this.subs.push(u); return; }
    const run = () => cb(this.local()[path] || null); run(); this.subs.push({ run });
  },
  watchQuery(coll, field, val, cb0) {
    const cb1 = docs => { docs.forEach(d => { const { _id, ...r } = d; this.cache[coll + '/' + _id] = r; }); cb0(docs); };
    const cb = !HIST_COLLS.has(coll) ? cb1 : docs => { const hp = Hist.query(coll, field, val); cb1(docs); hp.then(h => { if (h.length) cb0(Hist.merge(docs, h)); }); };
    if (this.db) { const u = this.db.collection(coll).where(field, '==', val).onSnapshot(q => cb(q.docs.map(d => ({ ...d.data(), _id: d.id }))), e => console.warn(e)); this.subs.push(u); return; }
    const run = () => { const d = this.local(); cb(Object.keys(d).filter(k => k.startsWith(coll + '/') && k.split('/').length === 2 && d[k][field] === val).map(k => ({ ...d[k], _id: k.split('/')[1] }))); }; run(); this.subs.push({ run });
  },
  async set(path, data) { const before = this.cache[path] || null; await this.rawSet(path, data); this.cache[path] = data; logChange(before ? 'update' : 'create', path, before, data); },
  async del(path) { const before = this.cache[path] || null; await this.rawDel(path); delete this.cache[path]; logChange('delete', path, before, null); },
  getOnce(path) { return this.getOnce0(path).then(d => d || (HIST_COLLS.has(path.split('/')[0]) ? Hist.doc(path) : null)); },
  getOnce0(path) {
    if (!this.db) return Promise.resolve(this.local()[path] || null);
    return new Promise(res => { let u = null; const done = v => { res(v); if (u) try { u(); } catch (e) {} }; u = this.db.doc(path).onSnapshot(s => done(s.exists ? s.data() : null), () => done(null)); });
  },
  async rawSet(path, data) {
    if (this.db) return this.db.doc(path).set(data);
    const d = this.local(); d[path] = data; this.saveLocal(d); this.subs.forEach(s => s.run && s.run());
  },
  async rawDel(path) {
    if (this.db) return this.db.doc(path).delete();
    const d = this.local(); delete d[path]; this.saveLocal(d); this.subs.forEach(s => s.run && s.run());
  },
  clear() { this.subs.forEach(u => typeof u === 'function' && u()); this.subs = []; }
};

/* ---------- imported back data (read-only, from email reports) ----------
   hist/<YYYY-MM>.json holds {path: doc}. A day that has live data in a collection
   uses the live data only; editing an imported record saves it to the live db. */
// an empty month list (e.g. read before the sign-in finished) is not kept, so the next read tries again
const Hist = {
  idx: null, m: {}, p: {},
  async index() { if (this.idx) return this.idx; if (AUTH) { if (!SESSION) return new Set(); const d = await Store.getOnce0('hist/index'); const ix = new Set(Array.isArray(d) ? d : (d && d.months) || []); if (ix.size) this.idx = ix; return ix; } try { this.idx = new Set(await (await fetch('hist/index.json')).json()); } catch (e) { this.idx = new Set(); } return this.idx; },
  async month(m) {
    if (!m || !/^\d{4}-\d{2}$/.test(m)) return {};
    if (AUTH && !SESSION) return {};
    if (this.m[m]) return this.m[m]; if (this.p[m]) return this.p[m];
    return this.p[m] = (async () => { const ix = await this.index(); let d = null; if (ix.has(m)) { try { d = AUTH ? await Store.getOnce0('hist/' + m) : await (await fetch('hist/' + m + '.json')).json(); } catch (e) { d = null; } } if (d) this.m[m] = d; else delete this.p[m]; return d || {}; })();
  },
  reset() { this.idx = null; this.m = {}; this.p = {}; },
  monthOf(path) { const x = String(path).match(/(\d{4}-\d{2})-\d{2}/); return x ? x[1] : ''; },
  async doc(path) { const d = await this.month(this.monthOf(path)); return d[path] ? { ...d[path] } : null; },
  async query(coll, field, val) {
    const m = field === 'month' ? val : (field === 'date' ? String(val).slice(0, 7) : ''); if (!m) return [];
    const d = await this.month(m), out = [];
    for (const k in d) { if (k.startsWith(coll + '/') && d[k][field] === val) out.push({ ...d[k], _id: k.slice(coll.length + 1) }); }
    return out;
  },
  merge(live, hist) { const ids = new Set(live.map(d => d._id)), days = new Set(live.map(d => d.date).filter(Boolean)); return live.concat(hist.filter(h => !ids.has(h._id) && !days.has(h.date))); }
};
const HIST_COLLS = new Set(['alloc', 'shiftlog', 'delay', 'att', 'ot', 'lead']);


/* ---------- sign-in and change log ---------- */
const ADMINS = []; // filled from settings/private after sign-in
let AUTH = null; /* Supabase sign-in on the GitHub Pages version; null inside claude.ai */
let SESSION = null; try { SESSION = JSON.parse(sessionStorage.getItem('sgs-user') || 'null'); } catch (e) {}
const isAdmin = () => !!(SESSION && SESSION.role === 'admin');
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
async function pwHash(pw, salt) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 150000 }, key, 256);
  return b64(bits);
}
/* session proof: tied to the account's current password hash and role, so editing the browser's saved session does not give admin rights, and a password reset signs other sessions out */
const sessTok = async (u, uname) => b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode([u.hash || '', u.salt || '', uname, u.role || ''].join('|'))));
async function secCheck() {
  if (!SESSION || !S.usersLoaded) return;
  const u = S.users[SESSION.user];
  let bad = !u || u.active === false || u.role !== SESSION.role;
  if (!bad && !AUTH) bad = SESSION.tok !== await sessTok(u, SESSION.user);
  if (!bad) return;
  SESSION = null; try { sessionStorage.removeItem('sgs-user'); } catch (e) {} if (AUTH) try { AUTH.signOut(); } catch (e) {}
  toast('Signed out: please sign in again'); render();
}
/* wrong-password brake: 5 tries, then a growing wait */
const pwBrake = { get: () => { try { return JSON.parse(localStorage.getItem('sgs-pwfail') || '{"n":0,"t":0}'); } catch (e) { return { n: 0, t: 0 }; } }, put: v => { try { localStorage.setItem('sgs-pwfail', JSON.stringify(v)); } catch (e) {} } };
const newSalt = () => b64(crypto.getRandomValues(new Uint8Array(16)));
const authEmail = uname => uname === 'admin' ? ((window.SGS_CFG || {}).adminEmail || '') : emailOf(uname);
async function setPassword(uname, base, pw, must) {
  if (AUTH) { if (SESSION && uname === SESSION.user && !must) await AUTH.changeOwn(pw); else await AUTH.setFor(authEmail(uname), pw);
    const { salt: _s, hash: _h, ...b } = base; await Store.set('users/' + uname, { ...b, kind: 'user', user: uname, active: true, setBy: SESSION ? SESSION.name : 'first setup', at: nowStamp(), pwAt: Date.now(), mustChange: !!must }); return; }
  const salt = newSalt(); const hash = await pwHash(pw, salt);
  if (SESSION && SESSION.user === uname) { SESSION.tok = await sessTok({ salt, hash, role: base.role }, uname); try { sessionStorage.setItem('sgs-user', JSON.stringify(SESSION)); } catch (e) {} }
  await Store.set('users/' + uname, { ...base, kind: 'user', user: uname, salt, hash, active: true, setBy: SESSION ? SESSION.name : 'first setup', at: nowStamp(), pwAt: Date.now(), mustChange: !!must });
}
function signOut() { if (AUTH) AUTH.signOut(); SESSION = null; try { sessionStorage.removeItem('sgs-user'); } catch (e) {} render(); }
async function signIn(typed, pw, who) {
  let uname = userKey(typed), u = S.users[uname];
  if (AUTH) {
    const t = String(typed || '').trim().toLowerCase(); uname = t === 'admin' ? 'admin' : ((t.match(/^(\d{8})(@|$)/) || [])[1] || t);
    await AUTH.signIn(uname === 'admin' ? authEmail('admin') : (t.includes('@') ? t : uname + '@saudiags.com'), pw);
    u = await Store.getOnce0('users/' + uname);
    if (!u && uname === 'admin') { u = { kind: 'user', user: 'admin', role: 'admin', name: 'Admin', active: true, pwAt: Date.now(), at: nowStamp() }; await Store.rawSet('users/admin', u); }
    if (!u || u.active === false) { await AUTH.signOut(); throw new Error('Unknown or disabled user'); }
  } else {
    if (!u || u.active === false) throw new Error('Unknown or disabled user');
    const fb = pwBrake.get(), wait = fb.n >= 5 ? Math.min(900, 30 * 2 ** (fb.n - 5)) * 1000 - (Date.now() - fb.t) : 0;
    if (wait > 0) throw new Error(`Too many wrong passwords. Wait ${Math.ceil(wait / 1000)} seconds and try again`);
    if ((await pwHash(pw, u.salt)) !== u.hash) { pwBrake.put({ n: fb.n + 1, t: Date.now() }); throw new Error('Wrong password'); }
    pwBrake.put({ n: 0, t: 0 });
  }
  SESSION = { user: uname, role: u.role, func: u.func || '', name: u.role === 'admin' ? (String(who || '').trim() || 'Admin') : u.name, prn: u.role === 'admin' ? '' : uname };
  if (u.role === 'staff' && !(S.phase && S.phase.staff) && !(efOn() && EF().agents.includes(uname))) { SESSION = null; throw new Error('Staff access opens in phase 2. Your supervisor sends your allocation by email.'); }
  if (!AUTH) SESSION.tok = await sessTok(u, uname);
  if (u.role !== 'admin' && (u.mustChange || !u.pwAt || Date.now() - u.pwAt > PW_DAYS * 864e5)) SESSION.mustPw = u.mustChange ? 'new' : 'old';
  try { sessionStorage.setItem('sgs-user', JSON.stringify(SESSION)); } catch (e) {}
  if (SESSION.func && FUNCS[SESSION.func]) { S.func = SESSION.func; savePrefs(); }
  if (u.role !== 'staff') startHere();
  logChange('signin', 'session', null, null);
  if (u.role !== 'staff') setTimeout(() => { try { const q = dayQuote(); toast(q.lbl + ': “' + q.t + '”' + (q.a ? ' — ' + q.a : '')); } catch (e) {} }, 900);
  if (AUTH) subscribe();
  try { document.activeElement && document.activeElement.blur(); } catch (e) {} /* Enter in the password field: let the page rebuild */
  render();
}
/* after sign-in: open My shift on the shift being worked now (Saudi time). Own roster code wins where shifts overlap; C after midnight keeps the date it started */
function startHere() {
  const n = new Date(Date.now() + 3 * 36e5), m = n.getUTCHours() * 60 + n.getUTCMinutes(), today = n.toISOString().slice(0, 10), yday = addDays(today, -1);
  const cand = [];
  if (m >= 420 && m < 960) cand.push(['A', today]);
  if (m >= 900) cand.push(['B', today]);
  if (m >= 1380) cand.push(['C', today]); else if (m < 480) cand.push(['C', yday]);
  let pick = null; const prn = SESSION && SESSION.prn;
  if (prn && S.func && cand.length > 1) { const st = staffOf(S.func).find(x => x.id === prn); if (st) pick = cand.find(([sh, d]) => { try { return letter(codeFor(S.func, st, d)) === sh; } catch (e) { return false; } }); }
  if (!pick) pick = m >= 420 && m < 900 ? ['A', today] : m >= 900 && m < 1380 ? ['B', today] : m >= 1380 ? ['C', today] : ['C', yday];
  const dateChanged = S.date !== pick[1];
  S.shift = pick[0]; S.date = pick[1]; savePrefs(); view = 'shift';
  try { if (location.hash !== '#shift') history.replaceState(null, '', '#shift'); } catch (e) {}
  if (dateChanged && !AUTH) { S.alloc = {}; S.dfs = S.fic = S.lcrep = null; S.ot = S.att = S.audits = S.delays = S.repos = []; S.logs = {}; try { subscribe(); } catch (e) {} }
  else if (dateChanged) { S.alloc = {}; S.dfs = S.fic = S.lcrep = null; S.ot = S.att = S.audits = S.delays = S.repos = []; S.logs = {}; }
}
/* first page clock: date + UTC time, ticks every second without redrawing the page */
const clkTxt = () => { const n = new Date(), p = x => String(x).padStart(2, '0'); return { d: n.toLocaleDateString('en-GB', { weekday: 'long', day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }).toUpperCase(), t: `${p(n.getUTCHours())}:${p(n.getUTCMinutes())}:${p(n.getUTCSeconds())}` }; };
let clkT = null;
function loginClock() {
  if (!clkT) clkT = setInterval(() => { const a = document.getElementById('clkD'), b = document.getElementById('clkT'); if (!a || !b) { if (SESSION) { clearInterval(clkT); clkT = null; } return; } const c = clkTxt(); if (a.textContent !== c.d) a.textContent = c.d; b.textContent = c.t; }, 1000);
  const c = clkTxt();
  return `<div class="card" style="max-width:460px;margin:40px auto 0;text-align:center;padding:18px 16px"><div id="clkD" style="font-weight:600;letter-spacing:.04em;opacity:.8">${esc(c.d)}</div><div style="font:700 44px/1.15 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;letter-spacing:.04em;margin-top:6px" aria-live="off"><span id="clkT">${esc(c.t)}</span> <small style="font-size:18px;opacity:.7">UTC</small></div></div>`;
}
function vLogin() {
  if (!S.usersLoaded && !AUTH) return `<div class="card" style="max-width:460px;margin:40px auto"><p class="mut">Loading users…</p></div>`;
  if (!S.users.admin && !AUTH) return loginClock() + `<div class="card" style="max-width:520px;margin:16px auto 40px"><h2>First setup · create the admin password</h2>
    <p class="mut sm">The admin account is shared by ${esc(ADMINS.join(', '))}. It creates the supervisor accounts and is the only account that can open the change log. Choose a password of at least 8 characters.</p>
    <form id="admF" class="fg1"><div class="f"><label for="ap1">Admin password</label><input id="ap1" type="password" minlength="8" required autocomplete="new-password"></div><div class="f"><label for="ap2">Repeat password</label><input id="ap2" type="password" minlength="8" required autocomplete="new-password"></div><button class="p">Create admin account</button></form></div>`;
  const lt = window.sgsLoginTab === 'admin' ? 'admin' : 'sup';
  const tabs = `<div role="tablist" class="logtabs" style="display:flex;gap:0;margin:4px 0 14px;border-bottom:2px solid var(--line,#d5dbe3)">${[['sup', 'Supervisor'], ['admin', 'Admin']].map(([k, l]) => `<button type="button" role="tab" aria-selected="${lt === k}" data-act="stLoginTab" data-k="${k}" style="flex:1;min-height:40px;border:0;border-radius:8px 8px 0 0;margin-bottom:-2px;font-weight:600;${lt === k ? 'background:var(--navy,#1d3a5f);color:#fff' : 'background:none;color:inherit;opacity:.75'}">${l}</button>`).join('')}</div>`;
  const form = lt === 'admin'
    ? `<form id="logF" class="fg1"><input id="lu" type="hidden" value="admin">
    <div class="f"><label for="lw">Who is using the admin account</label>${ADMINS.length ? `<select id="lw">${ADMINS.map(n => `<option>${esc(n)}</option>`).join('')}</select>` : '<input id="lw" placeholder="Your name (optional)" autocomplete="name">'}</div>
    <div class="f"><label for="lp">Admin password</label><input id="lp" type="password" required autocomplete="current-password"></div><button class="p">Sign in as admin</button></form>`
    : `<form id="logF" class="fg1"><div class="f"><label for="lu">Username (your SGS email)</label><input id="lu" required autocomplete="username" placeholder="e.g. 15012345@saudiags.com" value="${esc(window.sgsLu || '')}" oninput="window.sgsLu=this.value"></div>
    <div class="f"><label for="lp">Password</label><input id="lp" type="password" required autocomplete="current-password"></div><button class="p">Sign in</button></form>
    <p class="mut sm">No account yet? Ask the admin. Passwords are given privately by the admin.</p><p class="sm"><button type="button" class="sm linkb" data-act="stForgot">Forgot your password?</button></p>`;
  return loginClock() + `<div class="card" style="max-width:460px;margin:16px auto 40px"><h2>Sign in</h2>${tabs}${form}</div>`;
}
const userKey = typed => { const t = String(typed || '').trim().toLowerCase(); if (t === 'admin') return 'admin'; const hit = Object.values(S.users).find(u => (u.email || '').toLowerCase() === t); if (hit) return hit.user; const m = t.match(/^(\d{8})(@|$)/); return m ? m[1] : t; };
const randPw = () => { const a = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'; const r = crypto.getRandomValues(new Uint32Array(10)); return Array.from(r, x => a[x % a.length]).join(''); };
/* change log: every write is recorded with who, when and what changed */
const fmtV = v => { if (v == null || v === '') return ''; if (typeof v !== 'object') return String(v); if (Array.isArray(v)) { if (!v.length) return '(none)'; const l = v[v.length - 1]; const d = l && typeof l === 'object' ? (l.t || l.item || l.name || l.id || '') + (l.status ? ' ' + l.status : '') + (l.by ? ' · ' + l.by : '') : String(l); return `${v.length} item${v.length > 1 ? 's' : ''}, last: ${d}`; } if (v.by) return [v.done === false ? 'undone' : '', v.by, v.at].filter(Boolean).join(' · '); return Object.entries(v).map(([k, x]) => k + ': ' + (typeof x === 'object' ? JSON.stringify(x) : x)).join(', '); };
const short = v => { const s = fmtV(v); return s.length > 160 ? s.slice(0, 157) + '…' : s; };
function diffOf(before, after) {
  const strip = o => { if (!o) return o; const { salt, hash, _id, ...r } = o; return r; };
  const a = strip(before) || {}, b = strip(after) || {}, out = [];
  new Set([...Object.keys(a), ...Object.keys(b)]).forEach(k => { if (k === 'at' || k === 'month') return; const x = JSON.stringify(a[k]), y = JSON.stringify(b[k]); if (x !== y) out.push({ k, from: short(a[k]), to: short(b[k]) }); });
  return out.slice(0, 25);
}
const LOGNAME = { alloc: 'Flight allocation', shiftlog: 'Shift record', delay: 'Delay', ot: 'Overtime', att: 'Attendance', audit: 'Shift audit', adj: 'Roster change', roster: 'Roster upload', dfs: 'DFS upload', dir: 'Staff email / short name', settings: 'Settings', users: 'User account', training: 'Training record', issue: 'Flight issue (KPI)', lead: 'Shift supervisor / DM change', prac: 'Practice loadsheet' };
async function logChange(action, path, before, after) {
  if (path.startsWith('changelog/')) return;
  const now = new Date(), id = now.toISOString().replace(/\D/g, '').slice(0, 17) + '-' + Math.random().toString(36).slice(2, 6);
  const col = path.split('/')[0];
  const rec = { kind: 'log', month: now.toISOString().slice(0, 7), at: nowStamp(), ts: now.toISOString(), user: SESSION ? SESSION.name : '(not signed in)', account: SESSION ? SESSION.user : '', action, path, what: LOGNAME[col] || col, date: (after || before || {}).date || '', changes: action === 'signin' ? [] : diffOf(before, after) };
  try { await Store.rawSet('changelog/' + id, rec); } catch (e) { console.warn('log failed', e); }
}
let clogQ = '';
function vLog() {
  if (!isAdmin()) return `<div class="empty">The change log is for the admin account only.</div>`;
  const rows = (S.clog || []).slice().sort((a, b) => b.ts.localeCompare(a.ts)).filter(r => !clogQ || JSON.stringify(r).toLowerCase().includes(clogQ.toLowerCase()));
  return `<div class="card"><h2>Change log <small>${esc(month())} · every entry, edit and deletion, newest first</small><span class="r"><button class="sm ghost" data-act="clogX">Download (.xlsx)</button></span></h2>
   <div class="row"><input id="clogQ" data-act="clogQ" placeholder="Search name, flight, PRN…" value="${esc(clogQ)}" style="max-width:320px"><span class="mut sm">${rows.length} records</span></div>
   <div class="scroll" style="max-height:70vh;margin-top:10px"><table class="stack"><thead><tr><th>When</th><th>Who</th><th>What</th><th>Change</th></tr></thead><tbody>${rows.slice(0, 400).map(r => `<tr><td class="sm">${esc(r.at)}</td><td><b>${esc(r.user)}</b>${r.account && r.account !== 'admin' ? `<div class="mut sm">${esc(r.account)}</div>` : r.account === 'admin' ? '<div class="mut sm">admin account</div>' : ''}</td><td>${r.action === 'signin' ? 'Signed in' : r.action === 'signout' ? 'Signed out' : `${esc(r.what)} <span class="tag ${r.action === 'delete' ? 'bad' : r.action === 'create' ? 'g' : 'am'}">${esc({ create: 'added', update: 'edited', delete: 'deleted' }[r.action] || r.action)}</span><div class="mut sm">${esc(r.path)}</div>`}</td><td class="sm">${(r.changes || []).map(c => `<div><b>${esc(c.k)}</b>: ${c.from ? `<s class="mut">${esc(c.from)}</s> → ` : ''}${esc(c.to || '(removed)')}</div>`).join('')}</td></tr>`).join('')}</tbody></table></div>
   ${rows.length > 400 ? '<p class="mut sm">Showing the latest 400. Download for the full month.</p>' : ''}</div>`;
}
function usersCard() {
  if (!isAdmin()) return '';
  const sups = []; FL.forEach(f => staffOf(f).filter(isSup).forEach(s => sups.push({ f, s })));
  const extra = Object.values(S.users).filter(u => u.role !== 'admin' && u.role !== 'staff' && !sups.some(x => x.s.id === u.user));
  return `<div class="card"><h2>User accounts <small>sign-in is by email and password · admin only</small></h2>
   <p class="mut sm" style="margin-top:0">Each supervisor gets their own password. Everything they enter is signed with their name and kept in the change log. Create account makes a random password and shows it once: pass it to the supervisor privately. Reset makes a new one and the old one stops working.</p>
   <div class="scroll"><table class="stack"><thead><tr><th>Supervisor</th><th>Function</th><th>Username (email)</th><th>Account</th><th></th></tr></thead><tbody>
   <tr><td><b>Admin</b><div class="mut sm">${esc(ADMINS.join(' · '))}</div></td><td>All</td><td class="sm">admin</td><td>${S.users.admin ? `<span class="tag g">Active</span> <span class="mut sm">set ${esc(S.users.admin.at || '')}</span>` : '-'}</td><td><button class="sm ghost" data-act="uPw" data-u="admin">Change password</button></td></tr>
   ${[...sups, ...extra.map(u => ({ f: u.func, s: { id: u.user, name: u.name } }))].map(({ f, s }) => { const u = S.users[s.id]; return `<tr><td>${esc(s.name)}</td><td>${esc(f)}</td><td class="sm">${esc(emailOf(s.id))}</td><td>${u ? (u.active === false ? '<span class="tag bad">Disabled</span>' : `<span class="tag g">Active</span> <span class="mut sm">set ${esc(u.at || '')}</span>`) : '<span class="mut">No account</span>'}</td><td><button class="sm ${u ? 'ghost' : 'p'}" data-act="uPw" data-u="${esc(s.id)}" data-f="${esc(f)}" data-n="${esc(s.name)}">${u ? 'Reset password' : 'Create account'}</button>${u ? ` <button class="sm ghost" data-act="uTog" data-u="${esc(s.id)}">${u.active === false ? 'Enable' : 'Disable'}</button>${u.active === false ? '' : ` <button class="sm ghost" data-act="stPwMail" data-u="${esc(s.id)}" title="Make a new random password and email it with the link">Reset &amp; email</button>`}` : ''}</td></tr>`; }).join('')}
   </tbody></table></div>
   <div class="row" style="margin-top:10px"><button class="sm ghost" data-act="uAdd">Add another supervisor</button></div></div>`;
}
function pwDlg(uname, base) {
  fDlg('Change admin password', [{ k: 'p1', label: 'New password (at least 8 characters)', type: 'password', req: 1 }, { k: 'p2', label: 'Repeat password', type: 'password', req: 1 }], async v => {
    if (v.p1.length < 8) throw new Error('Use at least 8 characters'); if (v.p1 !== v.p2) throw new Error('The two passwords differ');
    await setPassword('admin', { role: 'admin', name: 'Admin' }, v.p1); toast('Admin password changed');
  }, { ok: 'Save password' });
}
async function issuePw(uname, base) {
  const pw = randPw(); const cur = S.users[uname] || {};
  await setPassword(uname, { ...base, role: 'sup', email: emailOf(uname), active: cur.active === false ? false : true }, pw, true);
  openDlg(`<h3 style="margin:0">Password for ${esc(base.name)}</h3><p class="sm">Username: <b>${esc(emailOf(uname))}</b></p><p style="font:600 22px/1.2 ui-monospace,monospace;letter-spacing:.06em;background:#eef4f6;padding:10px 14px;border-radius:8px;user-select:all" id="pwShow">${esc(pw)}</p><p class="mut sm">This is shown once. Copy it and send it to ${esc(base.name)} privately. It is stored only as a scrambled hash.</p><div class="row"><button type="button" class="ghost" data-act="pwCopy">Copy</button><button class="p" value="ok">Done</button></div>`, async () => {});
}

/* ---------- roster logic ---------- */
const month = () => S.date.slice(0, 7);
const dayIdx = iso => +iso.slice(8) - 1;
/* INFORM duty-code list (reference): code, LT start-end, hours, OT hours, group E expat 9h / S Saudi 8h / O cancel day off (OT) */
const INFORM = [["A31","0500-1700",12,3,"E"],["B4","1200-0000",12,3,"E"],["C31","1700-0500",12,3,"E"],["A5","0600-1400",8,0,"S"],["B15","1400-2200",8,0,"S"],["C25","2200-0600",8,0,"S"],["G35","0500-1300",8,2,"O"],["P10","1300-2100",8,2,"O"],["Y20","2100-0500",8,2,"O"],["A4","0600-1800",12,3,"E"],["B31","1200-1800",6,null,"E"],["C4","1800-0600",12,3,"E"],["A10","0700-1500",8,0,"S"],["B20","1500-2300",8,0,"S"],["C30","2300-0700",8,0,"S"],["G5","0600-1400",8,8,"O"],["P15","1400-2200",8,8,"O"],["Y25","2200-0600",8,8,"O"],["A9","0700-1900",12,3,"E"],["B5","1200-2000",8,null,"E"],["C9","1900-0700",12,3,"E"],["A15","0800-1600",8,0,"S"],["B25","1600-0000",8,0,"S"],["C35","0000-0800",8,0,"S"],["G10","0700-1500",8,8,"O"],["P20","1500-2300",8,8,"O"],["A14","0800-2000",12,3,"E"],["B2","1200-2200",10,null,"E"],["C14","2000-0800",12,3,"E"],["A20","0900-1700",8,0,"S"],["B30","1700-0100",8,0,"S"],["C40","0100-0900",8,0,"S"],["G15","0800-1600",8,8,"O"],["P25","1600-0000",8,8,"O"],["Y35","0000-0800",8,8,"O"],["A19","0900-2100",12,3,"E"],["B8","1300-0000",11,null,"E"],["C19","2100-0900",12,3,"E"],["G20","0900-1700",8,8,"O"],["P30","1700-0100",8,8,"O"],["Y36","0100-0900",8,8,"O"],["A24","1000-2200",12,3,"E"],["B9","1300-0100",12,3,"E"],["C24","2200-1000",12,3,"E"],["A50","0800-1630",8.5,0,"S"],["B50","1600-0030",8.5,0,"S"],["C50","0000-0830",8.5,0,"S"],["G7","0700-1700",10,10,"O"],["P12","1400-0000",10,10,"O"],["Y22","2200-0800",10,10,"O"],["A29","1100-2300",12,3,"E"],["B10","1300-2100",8,null,"E"],["C29","2300-1100",12,3,"E"],["A37","0600-1430",8.5,0,"S"],["B37","1400-2230",8.5,0,"S"],["C37","2200-0630",8.5,0,"S"],["G12","0800-1800",10,10,"O"],["P17","1500-0100",10,10,"O"],["Y27","2300-0900",10,10,"O"],["A38","0300-1500",12,3,"E"],["B6","1300-2200",9,null,"E"],["C34","0000-1200",12,3,"E"],["A36","0700-1530",8.5,0,"S"],["B36","1500-2330",8.5,0,"S"],["C36","2300-0730",8.5,0,"S"],["G4","0600-1800",12,12,"O"],["P14","1400-0200",12,12,"O"],["Y4","1800-0600",12,12,"O"],["B7","1300-2300",10,null,"E"],["C33","0000-1100",11,2,"E"],["G9","0700-1900",12,12,"O"],["P19","1500-0300",12,12,"O"],["Y9","1900-0700",12,12,"O"],["A60","0500-1400",9,0,"E"],["B12","1400-0000",10,1,"E"],["C3","1800-0500",11,2,"E"],["G14","0800-2000",12,12,"O"],["P24","1600-0400",12,12,"O"],["Y14","2000-0800",12,12,"O"],["A1","0600-1500",9,0,"E"],["B13","1400-0100",11,null,"E"],["C8","1900-0600",11,2,"E"],["G19","0900-2100",12,12,"O"],["Y19","2100-0900",12,12,"O"],["A6","0700-1600",9,0,"E"],["B14","1400-0200",12,3,"E"],["C13","2000-0700",11,2,"E"],["G29","1100-2300",12,12,"O"],["Y29","2300-1100",12,12,"O"],["A11","0800-1700",9,0,"E"],["B11","1400-2300",9,null,"E"],["C18","2100-0800",11,2,"E"],["G31","0500-1700",12,12,"O"],["Y31","1700-0500",12,12,"O"],["A16","0900-1800",9,0,"E"],["B46","1430-2230",8.5,null,"E"],["C23","2200-0900",11,2,"E"],["A21","1000-1900",9,0,"E"],["B16","1500-0000",9,0,"E"],["C28","2300-1000",11,2,"E"],["B17","1500-0100",10,1,"E"],["C32","0000-1000",10,1,"E"],["A3","0600-1700",11,2,"E"],["B18","1500-0200",11,null,"E"],["C2","1800-0400",10,1,"E"],["A8","0700-1800",11,2,"E"],["B19","1500-0300",12,3,"E"],["C7","1900-0500",10,1,"E"],["A13","0800-1900",11,2,"E"],["B38","1530-0030",9,null,"E"],["C12","2000-0600",10,1,"E"],["A18","0900-2000",11,2,"E"],["B34","1530-2330",8,null,"E"],["C17","2100-0700",10,1,"E"],["B21","1600-0100",9,null,"E"],["C22","2200-0800",10,1,"E"],["A7","0700-1700",10,1,"E"],["B22","1600-0200",10,null,"E"],["C27","2300-0900",10,1,"E"],["A12","0800-1800",10,1,"E"],["B23","1600-0300",11,null,"E"],["C52","0000-0900",9,0,"E"],["B24","1600-0400",12,3,"E"],["C1","1800-0300",9,0,"E"],["B26","1700-0200",9,null,"E"],["C6","1900-0400",9,0,"E"],["A39","0400-1600",12,null,"E"],["B27","1700-0300",10,null,"E"],["C11","2000-0500",9,0,"E"],["A35","0500-1300",8,null,"E"],["B1","1200-0900",9,0,"E"],["C16","2100-0600",9,0,"E"],["A2","0600-1600",10,null,"E"],["C21","2200-0700",9,0,"E"],["C26","2300-0800",9,0,"E"],["A40","0730-1530",8,null,"E"],["C39","2330-0730",9,null,"E"],["A34","0900-1500",6,null,"E"],["C46","2230-0830",8.5,null,"E"],["A17","0900-1900",10,null,"E"],["C51","2330-0800",8.5,null,"E"],["A33","1000-1700",7,null,"E"],["C5","1800-0200",8,null,"E"],["A25","1000-1800",8,null,"E"],["C10","1900-0300",8,null,"E"],["C15","2000-0400",8,null,"E"],["A22","1000-2000",10,null,"E"],["C43","2030-0430",8,null,"E"],["A23","1000-2100",11,null,"E"],["C20","2100-0500",8,null,"E"],["A30","1100-1900",8,null,"E"],["C49","2130-0530",null,null,"E"],["A26","1100-2000",9,null,"E"],["A27","1100-2100",10,null,"E"],["A28","1100-2200",11,null,"E"]];
const INF = Object.fromEntries(INFORM.map(r => [r[0], r]));
const INF_G = { E: 'Expat 9h', S: 'Saudi 8h', O: 'Cancel day off (OT)' };
const infSpan = c => { const r = INF[(c || '').toUpperCase()]; if (!r) return null; const [a, b] = r[1].split('-').map(x => +x.slice(0, 2) * 60 + +x.slice(2)); return { a, b: b <= a ? b + 1440 : b }; };
const letter0 = code => { const sp = infSpan(code); if (!sp) return ''; const h = Math.floor(sp.a / 60) % 24; return h >= 3 && h < 11 ? 'A' : h >= 11 && h < 19 ? 'B' : 'C'; };
const letter = code => letter1(code) || letter0(code);
const letter1 = code => { const c = (code || '').toUpperCase(); if (OFF.has(c)) return ''; const m = c.match(/^([A-Z])(\d+)/); if (!m) return ''; const L = m[1]; if ('ABC'.includes(L)) return L; if ('GERP'.includes(L)) return L === 'P' ? 'B' : 'A'; if ('SH'.includes(L)) return L === 'S' ? 'B' : 'C'; if ('TYH'.includes(L)) return 'C'; return ''; };
const staffOf = f => S.roster[f] || [];
const codeFor = (f, st, iso) => { const a = ((S.adj[f] || {})[iso] || {})[st.id]; if (a) return a.code; return iso.slice(0, 7) === S.rmeta[f + 'm'] ? (st.codes[dayIdx(iso)] || '') : ''; };
const shortNames = {};
function buildShort() {
  for (const f in S.roster) {
    const cnt = {}; staffOf(f).forEach(s => { const k = first(s.name); cnt[k] = (cnt[k] || 0) + 1; });
    staffOf(f).forEach(s => { const d = S.dir[s.id]; const k = first(s.name); shortNames[s.id] = (d && d.short) || (cnt[k] > 1 ? k + ' ' + (s.name.split(/[ ,.]+/)[1] || '').slice(0, 1) + '.' : k); });
  }
}
function first(n) { const p = String(n).replace(/,/g, ' ').split(/\s+/).filter(Boolean); const w = /^(AL|A\.|MOHAMED|MOHAMMED|MUHAMMED|MUHAMAD|ABDUL)$/i.test(p[0]) && p[1] ? p[1] : p[0]; return (w || '').replace(/\./g, '').toUpperCase(); }
const exName = id => { const n = String(id).slice(2).replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, c => c.toUpperCase()); return n + ' (former staff)'; };
const isEx = id => typeof id === 'string' && id.startsWith('X-');
const sn = id => shortNames[id] || ((S.dir || {})[id] || {}).short || ((S.dir || {})[id] || {}).name || (isEx(id) ? exName(id) : id);
const attFor = (id, iso) => S.att.find(a => a.staffId === id && a.date === iso);
const SH_START = { A: 420, B: 900, C: 1380 }; // LT minutes
function onDuty(f, iso, sh) {
  const L = staffOf(f).map(st => ({ st, code: codeFor(f, st, iso) })).filter(x => letter(x.code) === sh);
  /* long duties (e.g. A14 0800-2000, B19 1500-0300) carry on into the next shift when they cover 3 h or more of it */
  const psh = sh === 'A' ? 'C' : sh === 'B' ? 'A' : 'B', piso = sh === 'A' ? addDays(iso, -1) : iso, nst = SH_START[sh] + (sh === 'A' ? 1440 : 0);
  staffOf(f).forEach(st => { if (L.some(x => x.st.id === st.id)) return; const c = codeFor(f, st, piso); if (letter(c) !== psh) return; const sp = infSpan(c); if (!sp) return; let a = sp.a, b = sp.b; if (psh === 'C' && a < 720) { a += 1440; b += 1440; } if (b - nst >= 180) L.push({ st, code: c, cont: psh }); });
  /* early starters: a next-shift code that starts 3 h or more before this shift ends (e.g. C9 19:00, C14 20:00 in B) */
  if (sh !== 'C') { const nsh = sh === 'A' ? 'B' : 'C', end = SH_START[nsh] + 60; staffOf(f).forEach(st => { if (L.some(x => x.st.id === st.id)) return; const c = codeFor(f, st, iso); if (letter(c) !== nsh) return; const sp = infSpan(c); if (!sp) return; if (end - sp.a >= 180) L.push({ st, code: c, early: nsh }); }); }
  L.sort((x, y) => (!!(x.cont || x.early)) - (!!(y.cont || y.early)));
  return L.map(x => ({ ...x, att: iso === S.date ? attFor(x.st.id, iso) : null }));
}
const isSup = st => /SUP|DM/.test(st.role || '') || /_SUP/.test(st.group || '');

/* ---------- LC training record (supervisor reference only, never in shared exports) ---------- */
const tKey = a => String(a || '').toUpperCase().split(/[ (]/)[0];
const trnOf = id => (S.trn && S.trn.staff && S.trn.staff[String(id)]) || null;
const isDate = v => /^\d{4}-\d{2}-\d{2}$/.test(v || '');
const fmtD = iso => { if (!isDate(iso)) return iso || ''; const [y, m, d] = iso.split('-'); return d + 'JANFEBMARAPRMAYJUNJULAUGSEPOCTNOVDEC'.substr((+m - 1) * 3, 3) + y.slice(2); };
const daysTo = iso => isDate(iso) ? Math.round((new Date(iso + 'T12:00') - new Date(S.date + 'T12:00')) / 864e5) : null;
const trnAir = () => { const t = S.trn; if (!t) return new Set(); return new Set([...(t.cols || []), ...(t.famCols || [])].map(tKey)); };
// status of one agent for one airline: lic (valid licence/user), exp (licence expired), fam (familiar), none (in record but no cover), null (not tracked)
function trnStatus(id, al) {
  const r = trnOf(id), A = tKey(al); if (!r || !trnAir().has(A)) return null;
  const v = (r.lic || {})[A];
  if (v) { if (isDate(v) && daysTo(v) < 0) return (r.fam || []).includes(A) ? 'fam' : 'exp'; return 'lic'; }
  return (r.fam || []).includes(A) ? 'fam' : 'none';
}
const TRN_TXT = { lic: 'Licensed', fam: 'Familiar', exp: 'Licence expired', none: 'No licence or familiarity on record' };
const TRN_MARK = { lic: '✓ ', fam: '~ ', exp: '! ', none: '✗ ' };
function trnLine(id) {
  const r = trnOf(id); if (!r) return S.trn ? '<div class="trn mut">No training record</div>' : '';
  const dg = r.dg ? (daysTo(r.dg) < 0 ? `<b class="x">DG exp ${fmtD(r.dg)}</b>` : daysTo(r.dg) <= 60 ? `<b class="w">DG ${fmtD(r.dg)}</b>` : `DG ${fmtD(r.dg)}`) : '<b class="x">No DG</b>';
  const lic = Object.entries(r.lic || {}).map(([a, v]) => isDate(v) && daysTo(v) < 0 ? `<s class="x" title="Expired ${fmtD(v)}">${esc(a)}</s>` : isDate(v) && daysTo(v) <= 60 ? `<b class="w" title="Expires ${fmtD(v)}">${esc(a)}</b>` : esc(a));
  const fam = (r.fam || []).filter(a => !(r.lic || {})[a]);
  const nExp = Object.values(r.lic || {}).filter(v => isDate(v) && daysTo(v) < 0).length, nSoon = Object.values(r.lic || {}).filter(v => isDate(v) && daysTo(v) >= 0 && daysTo(v) <= 60).length;
  const short = `${dg}${lic.length ? ` · Lic ${lic.length}` : ''}${nExp ? ` <b class="x">(${nExp} exp)</b>` : ''}${nSoon ? ` <b class="w">(${nSoon} due)</b>` : ''}${fam.length ? ` · <span class="mut">Fam ${fam.length}</span>` : ''}`;
  return `<details class="trn"><summary title="Show licences and familiarity">${short} <span class="mut">ⓘ</span></summary>${lic.length ? 'Lic ' + lic.join(' ') : 'No licences'}${fam.length ? ` · <span class="mut">Fam ${esc(fam.join(' '))}</span>` : ''}</details>`;
}

/* ---------- flights ---------- */
const fKey = f => f.task ? 'TASK' + f.task + '-0' : f.grp ? 'XYGRP-0' : `${f.al}${f.no}${f.arr ? 'A' : ''}-${f.std}${f.d ? '+' : ''}`;
const fName = f => f.task ? f.label : f.grp ? `XY flights (${f.n})` : `${f.al}${f.no}${f.arr ? ' ARR' : ''}${f.ext === 'TO' ? ' (T/O)' : f.ext === 'HO' ? ' (H/O)' : ''}${f.nf ? ' · not in latest DFS' : ''}`;
function inWindow(f, sh) {
  const [a, b] = S.set.win[sh];
  if (sh === 'C') return (!f.d && f.std >= a) || (f.d && f.std <= b);
  return !f.d && f.std >= a && f.std <= b;
}
const LC_TASKS = [{ task: 'SITA', label: 'SITA' }, { task: 'SITAH', label: 'SITA Hajj' }];
const fSort = (x, y) => (x.d || 0) - (y.d || 0) || x.std - y.std;
const etdOf = f => f.etd == null ? null : { ...f, std: f.etd, d: f.etdD != null ? (f.d || 0) + f.etdD : (f.d || 0) || (f.etd < f.std - 600 ? 1 : 0) };
/* Night shift C runs past midnight: its flights after 0000z are in the NEXT day's DFS (S.dfsN), added here as day +1.
   Each shift also lists flights it takes over (T/O) or hands over (H/O) inside its view window (VIEW below). */
const tMin = f => Math.floor(f.std / 100) * 60 + f.std % 100 + (f.d ? 1440 : 0);
const shSpan = sh => { const [a, b] = S.set.win[sh], m = v => Math.floor(v / 100) * 60 + v % 100; const s0 = m(a); let e = m(b); if (e < s0) e += 1440; return [s0, e]; };
const dayList = k => { const A = ((S.dfs && S.dfs[k]) || []), have = new Set(A.filter(f => f.d).map(f => (f.al || '') + (f.no || '') + '-' + f.std));
  const N = ((S.dfsN && S.dfsN[k]) || []).filter(f => !f.d && f.std <= 1200 && !have.has((f.al || '') + (f.no || '') + '-' + f.std)).map(f => ({ ...f, d: 1, nx: 1 }));
  return [...A, ...N]; };
/* flights each shift sees (LC supervisors' times, 23DEC): A 0400-1500z, B 1200-2200z, C 2000-0600z; editable in Setup */
const VIEW_DEF = { A: [400, 1500], B: [1200, 2200], C: [2000, 600] };
const VIEW = sh => ((S.set && S.set.view) || VIEW_DEF)[sh] || VIEW_DEF[sh];
const viewSpan = sh => { const [a, b] = VIEW(sh), m = v => Math.floor(v / 100) * 60 + v % 100, [s0] = shSpan(sh); let v0 = m(a), v1 = m(b); if (v0 > s0) v0 -= 1440; if (v1 < v0) v1 += 1440; return [v0, v1]; };
function extOf(f, sh) { const [s0, e] = shSpan(sh), [v0, v1] = viewSpan(sh), t = tMin(f); if (t >= s0 && t <= e) return ''; if (t >= v0 && t < s0) return 'TO'; if (t > e && t <= v1) return 'HO'; return null; }
const shiftDeps = sh => dayList('flights').map(f => { const x = extOf(f, sh); if (x === '') return f; const ef = etdOf(f); if (ef && extOf(ef, sh) === '') return { ...f, moved: SH_ORDER.find(z => extOf(f, z) === '') || '' }; return x ? { ...f, ext: x } : null; }).filter(Boolean).sort(fSort);
const shiftArrs = sh => dayList('arr').filter(f => extOf(f, sh) === '').sort(fSort);
/* LC task list: departures; XY departures grouped as one task unless the supervisor takes a flight out; arrivals only when the supervisor picks them */
const shiftFlights = sh => {
  const al = allocOf(sh, 'LC'), out = new Set(al.xyOut || []), pick = new Set(al.arrPick || []);
  const dep = shiftDeps(sh), xy = dep.filter(f => f.al === 'XY' && !f.ext && !out.has(fKey(f)));
  const L = dep.filter(f => !(f.al === 'XY' && !f.ext && !out.has(fKey(f))));
  if (xy.length) L.push({ al: 'XY', no: 'GRP', grp: true, n: xy.length, std: xy[0].std, d: xy[0].d || 0, last: xy[xy.length - 1], type: 'SKD', dest: `${hhmm(xy[0].std)}–${hhmm(xy[xy.length - 1].std)} UTC`, list: xy.map(fName) });
  shiftArrs(sh).forEach(f => { if (pick.has(fKey(f))) L.push(f); });
  L.sort(fSort);
  return [...LC_TASKS.map(t => ({ ...t, al: '', no: '', std: 0, d: 0, type: 'TASK' })), ...L];
};
const allocPath = (sh, f = S.func) => `alloc/${S.date}-${f}-${sh}`;
const allocOf = (sh, f = S.func) => S.alloc[f + sh] || { date: S.date, func: f, shift: sh, sup: '', assign: {}, duty: {}, note: {}, extra: [], events: '', briefing: '' };
let saveT = {};
const allocEdit = {};
function saveAlloc(a) { a.month = a.date.slice(0, 7); S.alloc[a.func + a.shift] = a; allocEdit[a.func + a.shift] = Date.now(); clearTimeout(saveT[a.shift]); saveT[a.shift] = setTimeout(() => { allocEdit[a.func + a.shift] = Date.now(); return Store.set(`alloc/${a.date}-${a.func}-${a.shift}`, a).then(() => toast('Allocation saved'), e => toast('Not saved: ' + (e.message || e))); }, 600); }

/* ---------- loading ---------- */
let loadedMonth = '';
function subscribe() {
  Store.clear();
  const m = month();
  Store.watchQuery('users', 'kind', 'user', d => { S.users = {}; d.forEach(u => S.users[u._id] = { ...u, user: u._id }); S.usersLoaded = true; render(); secCheck(); });
  Store.watchQuery('changelog', 'month', m, d => { S.clog = d; if (view === 'log') render(); });
  Store.watchDoc('settings/main', d => { S.set = { ...DEF_SET, ...(d || {}), win: { ...DEF_SET.win, ...((d || {}).win || {}) }, to: { ...DEF_SET.to, ...((d || {}).to || {}) } }; render(); });
  Store.watchQuery('roster', 'month', m, docs => {
    S.roster = { LC: [], FIC: [], DM: [] }; S.rmeta = {};
    docs.sort((a, b) => a.part - b.part).forEach(d => { if (d.func === 'TRC') return; (S.roster[d.func] = S.roster[d.func] || []).push(...d.staff.filter(x => !EXCL.has(String(x.id)) && (d.func === 'DM' || !exclGroup(x.group)))); S.rmeta[d.func] = d; S.rmeta[d.func + 'm'] = d.month; });
    buildShort(); render();
  });
  Store.watchQuery('adj', 'month', m, docs => { S.adj = {}; docs.forEach(d => { ((S.adj[d.func] = S.adj[d.func] || {}))[d.date] = d.changes || {}; }); render(); });
  Store.watchQuery('dir', 'kind', 'staff', docs => { S.dir = {}; docs.forEach(d => S.dir[d.id] = d); buildShort(); render(); });
  Store.watchDoc('dfs/' + S.date, d => { S.dfs = d; render(); });
  Store.watchDoc('dfs/' + addDays(S.date, 1), d => { S.dfsN = d; render(); }); // night shift C continues into the next day's DFS
  for (const f of FL) for (const sh of 'ABC') Store.watchDoc(`alloc/${S.date}-${f}-${sh}`, d => { if (Date.now() - (allocEdit[f + sh] || 0) < 3000) return; /* our own edit is still being saved: don't let an older copy overwrite it */ if (d) S.alloc[f + sh] = d; else delete S.alloc[f + sh]; render(); });
  Store.watchQuery('ot', 'date', S.date, d => { S.ot = d; render(); });
  Store.watchQuery('att', 'date', S.date, d => { S.att = d; render(); });
  Store.watchQuery('audit', 'date', S.date, d => { S.audits = d; render(); });
  Store.watchDoc('fic/' + S.date, d => { S.fic = d; render(); });
  Store.watchDoc('lcrep/' + S.date, d => { S.lcrep = d; render(); });
  Store.watchDoc('training/lc', d => { S.trn = d; render(); });
  Store.watchQuery('shiftlog', 'month', m, docs => { S.logs = {}; docs.forEach(d => { S.logs[d._id] = d; }); render(); });
  S.prevLogs = {}; const pd = addDays(S.date, -1); if (pd.slice(0, 7) !== m) for (const f of FL) for (const sh of SH_ORDER) Store.watchDoc(`shiftlog/${pd}-${sh}-${f}`, d => { if (d) S.prevLogs[`${pd}-${sh}-${f}`] = d; render(); });
  Store.watchQuery('delay', 'date', S.date, d => { S.delays = d; render(); });
  Store.watchQuery('repo', 'date', S.date, d => { S.repos = d; render(); });
  Store.watchDoc('settings/stands', d => { S.stands = d || { list: [] }; });
  Store.watchQuery('lead', 'date', S.date, d => { S.lead = {}; d.forEach(x => S.lead[x.shift] = x); render(); });
  Store.watchQuery('issue', 'date', S.date, d => { S.issues = d; render(); });
  Store.watchQuery('issue', 'month', m, d => { S.monthIss = d; if (view === 'kpi') render(); });
  Store.watchQuery('prac', 'kind', 'prac', d => { S.prac = {}; d.forEach(x => S.prac[x._id] = x); if (view === 'kpi') render(); });
  Store.watchDoc('settings/kpi', d => { S.kpiSet = d; if (view === 'kpi') render(); });
  RD = { key: '', data: null, loading: false };
  S.monthOT = S.monthAtt = null;
  Store.watchQuery('ot', 'month', m, d => { S.monthOT = d; });
  Store.watchQuery('att', 'month', m, d => { S.monthAtt = d; });
  loadedMonth = m;
}

/* ---------- shift leads: replace the rostered LC/FIC supervisor or TRC DM, add a second supervisor ---------- */
const leadOf = sh => (S.lead || {})[sh] || null;
const sup2Of = (sh, f) => { const L = leadOf(sh); if (L && L[f + '2']) return L[f + '2']; if (L && L[f]) return ''; const a = supOf(sh, f), o = onDuty(f, S.date, sh).filter(d => isSup(d.st) && d.st.name !== a); return o.length ? o[0].st.name : ''; };
const supTxt = (sh, f) => { const a = supOf(sh, f), b = sup2Of(sh, f); return b ? `${a || '-'} + ${b} (2nd${(leadOf(sh) || {})[f + '2r'] ? ', ' + leadOf(sh)[f + '2r'] : ''})` : a; };
function leadDlg() {
  const sh = S.shift, L = leadOf(sh) || {}, nm = f => staffOf(f).slice().sort((a, b) => isSup(b) - isSup(a) || a.name.localeCompare(b.name)).map(s => s.name);
  const dms = staffOf('DM').map(s => s.name);
  fDlg(`Shift leads · ${SHN[sh]} ${sh} · ${dLabel(S.date)}`, [
    { k: 'LC', label: `LC supervisor (rostered: ${(onDuty('LC', S.date, sh).find(d => isSup(d.st)) || { st: { name: '-' } }).st.name})`, val: L.LC || '', list: nm('LC'), ph: 'leave empty to keep the rostered name' },
    { k: 'FIC', label: `FIC supervisor (rostered: ${(onDuty('FIC', S.date, sh).find(d => isSup(d.st)) || { st: { name: '-' } }).st.name})`, val: L.FIC || '', list: nm('FIC'), ph: 'leave empty to keep the rostered name' },
    { k: 'DM', label: `TRC duty manager (rostered: ${(staffOf('DM').length ? onDuty('DM', S.date, sh) : []).map(d => d.st.name).join(' / ') || '-'})`, val: L.DM || '', list: dms, ph: 'leave empty to keep the rostered name' },
    { k: 'why', label: 'Reason for the change', type: 'select', val: L.why || '', opts: [['', 'No change / choose…'], 'Sick leave', 'Vacation', 'Training', 'Shift swap', 'Other'] },
    { k: 'LC2', label: 'Second LC supervisor (optional)', val: L.LC2 || '', list: nm('LC') },
    { k: 'LC2r', label: 'Second LC supervisor works on', type: 'select', val: L.LC2r || '', opts: [['', 'Supervision only'], ['Flight line', 'Flight line (can be allocated flights)'], ...FUNCS.LC.duties.filter(x => !/^(Flights|Supervisor)$/.test(x))] },
    { k: 'FIC2', label: 'Second FIC supervisor (optional)', val: L.FIC2 || '', list: nm('FIC') },
    { k: 'FIC2r', label: 'Second FIC supervisor location', type: 'select', val: L.FIC2r || '', opts: [['', 'Supervision only'], ...FUNCS.FIC.duties] },
    byField(L.by)], async v => {
    if ((v.LC || v.FIC || v.DM) && !v.why) throw new Error('Choose the reason for the change');
    setMe(v.by); const doc = { date: S.date, month: month(), shift: sh, ...v, at: nowStamp() };
    await Store.set(`lead/${S.date}-${sh}`, doc);
    // put a second supervisor on the team, with his line or location
    for (const f of FL) { const n = v[f + '2'], st = n && staffOf(f).find(s => s.name === n); if (!st) continue;
      const al = structuredClone(allocOf(sh, f)); if (!onDuty(f, S.date, sh).some(d => d.st.id === st.id)) al.extra = [...new Set([...(al.extra || []), st.id])];
      const r = v[f + '2r']; al.duty = al.duty || {}; if (r && r !== 'Flight line') al.duty[st.id] = r; else if (al.duty[st.id] === 'Supervisor') delete al.duty[st.id];
      S.alloc[f + sh] = al; await Store.set(`alloc/${S.date}-${f}-${sh}`, { ...al, month: month() }); }
    toast('Shift leads saved');
  }, { pre: '<p class="mut sm" style="margin:0">Use this when the rostered supervisor or TRC duty manager is off (sick leave, vacation, training). The names here replace the rostered ones on My shift and in every report.</p>', ok: 'Save' });
}

/* ---------- excuse (once a month) and one-day vacation need a justification ---------- */
const EXC = new Set(['EXCUSE IN', 'EXCUSE OUT']);
function attGate(id, status, remarks) {
  if (!EXC.has(status) && status !== 'VAC') return setAtt(id, status, remarks);
  const f = S.func, s = staffOf(f).find(x => x.id === id) || { name: id };
  if (EXC.has(status)) {
    const prev = (S.monthAtt || []).filter(a => a.staffId === id && EXC.has(a.status) && a.date !== S.date);
    if (prev.length && !isAdmin()) { toast(`${s.name} already had an excuse this month (${prev.map(p => fmtD(p.date) + ' ' + p.status).join(', ')}). Only one per month; ask an admin.`); render(); return; }
    fDlg(`${status} · ${s.name}`, [{ k: 'time', label: status === 'EXCUSE IN' ? 'Arrives at (LT)' : 'Leaves at (LT)', req: 1, ph: 'e.g. 0930' }, { k: 'just', label: 'Justification (mandatory)', type: 'textarea', req: 1, ph: 'Reason given by the staff member and any proof seen' }],
      async v => { await setAtt(id, status, `${status === 'EXCUSE IN' ? 'Arrives' : 'Leaves'} ${v.time} LT · ${v.just}`, { just: v.just, time: v.time, override: prev.length ? 'Admin allowed a 2nd excuse' : '' }); },
      { pre: `<p class="mut sm" style="margin:0">One excuse (in or out) per staff member per month.${prev.length ? ` <b class="x">Already used this month: ${esc(prev.map(p => fmtD(p.date)).join(', '))}. You are an admin, so you can still allow it.</b>` : ''}</p>`, ok: 'Save excuse' });
  } else {
    fDlg(`Vacation (1 day) · ${s.name}`, [{ k: 'noBan', label: 'I confirmed with administration that there is no vacation ban on this date', type: 'check' }, { k: 'conf', label: 'Confirmed with (name in administration)', req: 1 }, { k: 'just', label: 'Justification (mandatory)', type: 'textarea', req: 1 }],
      async v => { if (!v.noBan) throw new Error('Tick the confirmation that administration has no vacation ban'); await setAtt(id, 'VAC', `1 day ${fmtD(S.date)} · no ban confirmed with ${v.conf} · ${v.just}`, { just: v.just, noBan: true, confWith: v.conf }); },
      { pre: `<p class="mut sm" style="margin:0">Vacation is one day at a time: this covers <b>${esc(dLabel(S.date))}</b> only.</p>`, ok: 'Save vacation' });
  }
  setTimeout(() => { const c = $('#dCancel'); if (c) c.addEventListener('click', () => render()); }, 0);
}

/* ---------- transfers, shadows and flight-line moves (LC allocation) ---------- */
function availTeam(sh = S.shift) {
  const f = S.func, al = allocOf(sh); const extra = (al.extra || []).map(id => staffOf(f).find(s => s.id === id)).filter(Boolean).map(st => ({ st, code: 'EXT', att: attFor(st.id, S.date) }));
  return [...onDuty(f, S.date, sh), ...extra].filter(d => !(d.att && UNAV.has(d.att.status)));
}
const stdVal = (k, sh) => { const [, t = '0'] = String(k).split('-'); const n = +t.replace('+', '') || 0; return (t.includes('+') || (sh === 'C' && n < 2300) ? 2400 : 0) + n; };
const afterVal = (v, sh) => { const n = +String(v || '').replace(/\D/g, ''); if (!String(v || '').trim()) return -1; return (sh === 'C' && n < 2300 ? 2400 : 0) + n; };
const pplOpts = (excl, al) => [['', 'Choose…'], ...availTeam().filter(d => !excl.includes(d.st.id)).sort((a, b) => (al.sup === b.st.name) - (al.sup === a.st.name) || sn(a.st.id).localeCompare(sn(b.st.id))).map(d => [d.st.id, `${sn(d.st.id)}${isSup(d.st) || al.sup === d.st.name ? ' · SUP' : ''} · ${d.code}`])];
const logMove = (al, o) => { al.moves = [...(al.moves || []), { ...o, by: me(), at: nowStamp() }]; };
function chipDlg(k, i) {
  const al0 = allocOf(S.shift), a = (al0.assign[k] || [])[+i]; if (!a) return;
  const fl = shiftFlights(S.shift).find(x => fKey(x) === k), flt = fl ? fName(fl) : k.split('-')[0];
  fDlg(`${flt} · ${sn(a.id)}`, [
    { k: 'mode', label: 'What do you want to do?', type: 'select', val: 'transfer', opts: [['transfer', 'Transfer this flight to another agent'], ['shadow', 'Add a shadow (assist, or train a new agent)'], ['role', 'Change role only'], ['remove', 'Remove from this flight']] },
    { k: 'to', label: 'Agent (you can pick yourself, the supervisor)', type: 'select', opts: pplOpts((al0.assign[k] || []).map(x => x.id), al0) },
    { k: 'role', label: `Role of ${sn(a.id)}`, type: 'select', val: a.role || '', opts: [['', 'Normal'], 'H/O', 'T/O', 'PRE', 'OJT', 'Shadow'] },
    { k: 'why', label: 'Reason (optional)', ph: 'e.g. sick on duty, workload, training on ' + (fl ? fl.al : '') }],
    async v => {
      const al = structuredClone(allocOf(S.shift)), as = al.assign[k] = al.assign[k] || [], cur = as.findIndex(x => x.id === a.id); if (cur < 0) throw new Error('This flight changed meanwhile, try again');
      if ((v.mode === 'transfer' || v.mode === 'shadow') && !v.to) throw new Error('Choose the agent');
      if (v.mode === 'transfer') { if (as.some(x => x.id === v.to)) as.splice(cur, 1); else as[cur] = { id: v.to, role: v.role === 'Shadow' ? '' : v.role }; logMove(al, { type: 'transfer', k, flt, from: a.id, to: v.to, why: v.why }); }
      else if (v.mode === 'shadow') { as[cur].role = v.role; as.push({ id: v.to, role: 'Shadow' }); logMove(al, { type: 'shadow', k, flt, from: a.id, to: v.to, why: v.why }); }
      else if (v.mode === 'remove') { as.splice(cur, 1); logMove(al, { type: 'remove', k, flt, from: a.id, why: v.why }); }
      else as[cur].role = v.role;
      saveAlloc(al); render();
    }, { ok: 'Apply' });
}
function lineDlg(id, spread) {
  const sh = S.shift, al0 = allocOf(sh), mine = shiftFlights(sh).filter(x => (al0.assign[fKey(x)] || []).some(a => a.id === id && a.role !== 'Shadow'));
  const pre = `<p class="sm" style="margin:0"><b>${esc(sn(id))}</b> has ${mine.length} flight(s): ${esc(mine.map(x => hhmm(x.std) + ' ' + fName(x)).join(', '))}</p>`;
  const fields = [];
  if (!spread) fields.push({ k: 'mode', label: 'Move or swap', type: 'select', val: 'move', opts: [['move', 'Move these flights to another agent'], ['swap', 'Swap the full flight line with another agent']] }, { k: 'to', label: 'Other agent', type: 'select', req: 1, opts: pplOpts([id], al0) });
  fields.push({ k: 'after', label: 'Only flights with STD at or after (UTC), leave empty for all', ph: 'e.g. 1130', type: 'text' }, { k: 'why', label: 'Reason', ph: 'e.g. sick on duty at 1100 LT' });
  fDlg(spread ? `Spread ${sn(id)}'s flights` : `Move or swap ${sn(id)}'s flights`, fields, async v => {
    const al = structuredClone(allocOf(sh)), from = afterVal(v.after, sh); let n = 0;
    const inScope = k => stdVal(k, sh) >= from;
    Object.entries(al.assign).forEach(([k, as]) => {
      if (!inScope(k)) return;
      if (spread) { const j = as.findIndex(a => a.id === id && a.role !== 'Shadow'); if (j >= 0) { as.splice(j, 1); n++; } return; }
      if (v.mode === 'swap') { as.forEach(a => { if (a.id === id) { a.id = v.to; n++; } else if (a.id === v.to) { a.id = id; n++; } }); }
      else { const j = as.findIndex(a => a.id === id); if (j >= 0) { if (as.some(a => a.id === v.to)) as.splice(j, 1); else as[j].id = v.to; n++; } }
      al.assign[k] = as.filter((a, x, arr) => arr.findIndex(b => b.id === a.id) === x);
    });
    logMove(al, { type: spread ? 'spread' : v.mode === 'swap' ? 'swap line' : 'move line', from: id, to: v.to || '', after: v.after, why: v.why, n });
    saveAlloc(al);
    if (spread) { setTimeout(() => autoAllocate(), 50); toast(`${sn(id)} taken off ${n} flight(s); spreading them now`); } else { render(); toast(`${n} flight assignment(s) changed`); }
  }, { pre, ok: spread ? 'Take off and spread' : 'Apply' });
}

/* ---------- flight issues (supervisor entry) and staff KPI (admin only) ---------- */
const ISS = { sgsDelay: 'LS delay, SGS related', complaint: 'Airline complaint', fail: 'Staff error or failure (other)', docWarn: 'Trip file warning (documents)' };
const DEF_KPI = { w: {}, prac: [], pf: {}, pracPts: 10, pen: { sgsDelay: 5, complaint: 5, fail: 3, pracLate: 3 } };
const PF = { '': 'None', M: 'Monthly', Q: 'Quarterly' };
const pfOf = (K, al) => (K.pf || {})[al] || ((K.prac || []).includes(al) ? 'M' : '');
const lastDay = ym => { const [y, m] = ym.split('-').map(Number); return `${ym}-${pad(new Date(y, m, 0).getDate())}`; };
const periodOf = (m, f) => { const [y, mo] = m.split('-').map(Number); if (f === 'M') return { key: m, label: fmtD(m + '-01').slice(2), due: lastDay(m) }; const q = Math.ceil(mo / 3); return { key: `${y}-Q${q}`, label: `Q${q} ${y}`, due: lastDay(`${y}-${pad(q * 3)}`) }; };
const validLic = (id, al) => { const t = trnOf(id), v = t && (t.lic || {})[al]; return !!v && !(isDate(v) && daysTo(v) < 0); };
// practice loadsheets due in month m: one item per agent x practice airline (quarterly items show in all 3 months, penalty counts in the quarter-end month)
function pracItems(m = month()) {
  const K = kpiSet(), today = todayISO(), out = [];
  const airs = Object.keys({ ...(K.pf || {}), ...Object.fromEntries((K.prac || []).map(a => [a, 1])) }).filter(a => pfOf(K, a));
  staffOf('LC').forEach(st => airs.forEach(al => { if (!validLic(st.id, al)) return; const f = pfOf(K, al), P = periodOf(m, f), doc = S.prac[`${P.key}-${st.id}-${al}`] || null;
    const del = doc && doc.delivered, late = del ? Math.max(0, Math.round((new Date(del + 'T12:00') - new Date(P.due + 'T12:00')) / 864e5)) : null;
    const status = del ? (late ? 'late' : 'ok') : today > P.due ? 'missing' : 'pending';
    out.push({ id: st.id, name: st.name, al, f, P, doc, late, status, counts: P.due.slice(0, 7) === m }); }));
  return out.sort((a, b) => a.name.localeCompare(b.name) || a.al.localeCompare(b.al));
}
const PST = { ok: ['ok', 'Delivered on time'], late: ['am', 'Late'], missing: ['bad', 'Not delivered'], pending: ['', 'Pending'] };
const kpiSet = () => ({ ...DEF_KPI, ...(S.kpiSet || {}), pen: { ...DEF_KPI.pen, ...((S.kpiSet || {}).pen || {}) } });
const alOfKey = k => String(k).slice(0, 2);
const issFor = k => (S.issues || []).filter(x => x.date === S.date && x.shift === S.shift && x.k === k);
function issueDlg(k, id) {
  const ex = id ? (S.issues || []).find(x => x._id === id) : null;
  const al = allocOf(S.shift), fl = shiftFlights(S.shift).find(x => fKey(x) === k);
  const flt = ex ? ex.flt : fl ? fName(fl) : k.split('-')[0];
  let ids = (al.assign[k] || []).map(a => a.id); if (ex) ids = [...new Set([...ids, ...ex.staff])];
  if (!ids.length) ids = onDuty('LC', S.date, S.shift).map(d => d.st.id);
  const fields = [
    ...ids.map(i => ({ k: 's_' + i, label: `${sn(i)} · ${(staffOf('LC').find(s => s.id === i) || {}).name || i}`, type: 'check', val: ex ? ex.staff.includes(i) : (al.assign[k] || []).length === 1 })),
    { k: 'type', label: 'What happened', type: 'select', req: 1, val: ex ? ex.type : '', opts: [['', 'Choose…'], ...Object.entries(ISS)] },
    { k: 'mins', label: 'Delay minutes (if a delay)', type: 'number', val: ex ? ex.mins : '' },
    { k: 'comment', label: 'What happened (mandatory)', type: 'textarea', req: 1, val: ex ? ex.comment : '', ph: 'Facts: time, what went wrong, who was involved, impact on the flight' },
    { k: 'action', label: 'Supervisor action (mandatory)', type: 'textarea', req: 1, val: ex ? ex.action : '', ph: 'e.g. verbal warning, briefing given, retraining requested, reported to duty manager' },
    byField(ex ? ex.by : '')];
  const pre = `<p class="sm" style="margin:0"><b>${esc(flt)}</b> · ${esc(dLabel(S.date))} · shift ${esc(S.shift)}</p><p class="mut sm" style="margin:4px 0 0">Tick the agent(s) responsible. This counts against their monthly KPI. It is seen by supervisors on this shift and by admins, and is never in the shared allocation or the exports.</p>`;
  fDlg(ex ? 'Edit flight issue' : 'Report a flight issue', fields, async v => {
    const staff = ids.filter(i => v['s_' + i]); if (!staff.length) throw new Error('Tick at least one agent');
    if (!v.comment || !v.action) throw new Error('Comment and supervisor action are both required');
    setMe(v.by); const nid = ex ? ex._id : uid();
    await Store.set('issue/' + nid, { kind: 'issue', date: S.date, month: month(), shift: S.shift, func: 'LC', k, flt, al: fl ? fl.al : alOfKey(k), staff, type: v.type, mins: v.mins, comment: v.comment, action: v.action, by: v.by, at: ex ? ex.at : nowStamp(), edited: ex ? nowStamp() : '' });
    toast('Issue recorded');
  }, { pre, del: ex && (isAdmin() || ex.by === me()) ? async () => { await Store.del('issue/' + ex._id); toast('Issue removed'); } : null, ok: 'Save issue' });
  if (ex && $('#dDel')) $('#dDel').textContent = 'Delete issue';
}
const issTag = k => issFor(k).map(x => `<button class="tag bad" style="border:0;cursor:pointer" data-act="issE" data-id="${esc(x._id)}" title="${esc(ISS[x.type] + ': ' + x.comment + ' · Action: ' + x.action + ' · by ' + x.by)}">⚑ ${esc(ISS[x.type].split(',')[0])} · ${esc(x.staff.map(sn).join(', '))}</button>`).join(' ');

/* licence and DG reminders from the LC training record */
function trnDue(days = 60) {
  const t = S.trn, items = []; if (!t) return items;
  const ros = new Set(staffOf('LC').map(s => s.id));
  Object.entries(t.staff).forEach(([id, r]) => { if (EXCL.has(id)) return;
    const add = (item, v) => { const n = daysTo(v); if (n !== null && n <= days) items.push({ id, name: r.name, item, v, n, onRos: ros.has(id) }); };
    if (r.dg) add('DG', r.dg); Object.entries(r.lic || {}).forEach(([a, v]) => add(a, v)); });
  return items.sort((a, b) => a.n - b.n);
}

/* ---------- admin analytics: any period (month, quarter, half year, 12 months, custom) from all saved records ---------- */
const addMonths = (ym, n) => { const [y, m] = ym.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
let kpiP = { type: 'M', from: '', to: '' }, kpiFn = 'LC';
function periodMonths() {
  const m = month(), now = todayISO().slice(0, 7), [y, mo] = m.split('-').map(Number); let a, b;
  if (kpiP.type === 'Q') { const q = Math.ceil(mo / 3); a = `${y}-${pad(q * 3 - 2)}`; b = `${y}-${pad(q * 3)}`; }
  else if (kpiP.type === 'H') { a = mo <= 6 ? `${y}-01` : `${y}-07`; b = mo <= 6 ? `${y}-06` : `${y}-12`; }
  else if (kpiP.type === 'Y') { a = addMonths(m, -11); b = m; }
  else if (kpiP.type === 'C') { a = kpiP.from || m; b = kpiP.to || m; if (a > b) [a, b] = [b, a]; }
  else { a = b = m; }
  if (b > now) b = now < a ? a : now;
  const out = []; for (let x = a; x <= b && out.length < 36; x = addMonths(x, 1)) out.push(x); return out;
}
const perLabel = ms => ms.length === 1 ? fmtD(ms[0] + '-01').slice(2) : `${fmtD(ms[0] + '-01').slice(2)} – ${fmtD(ms[ms.length - 1] + '-01').slice(2)} (${ms.length} months)`;
Store.queryOnce = async function (coll, field, val) {
  const live = await this.queryOnce0(coll, field, val);
  return HIST_COLLS.has(coll) ? Hist.merge(live, await Hist.query(coll, field, val)) : live;
};
Store.queryOnce0 = function (coll, field, val) {
  if (!this.db) { const d = this.local(); return Promise.resolve(Object.keys(d).filter(k => k.startsWith(coll + '/') && k.split('/').length === 2 && d[k][field] === val).map(k => ({ ...d[k], _id: k.split('/')[1] }))); }
  return new Promise(res => { let u = null, done = false; const fin = v => { if (done) return; done = true; res(v); setTimeout(() => { try { u && u(); } catch (e) {} }, 0); };
    u = this.db.collection(coll).where(field, '==', val).onSnapshot(q => fin(q.docs.map(d => ({ ...d.data(), _id: d.id }))), () => fin([])); });
};
let RD = { key: '', data: null, loading: false };
async function loadRange(force) {
  if (force) Hist.reset(); const ms = periodMonths(), key = ms.join(','); if (RD.loading === key || (!force && RD.key === key && RD.data)) return;
  RD = { key, data: null, loading: key }; render();
  const C = ['alloc', 'att', 'ot', 'delay', 'issue', 'audit', 'shiftlog', 'lead', 'changelog', 'flog', 'occ', 'req', 'ack', 'efile', 'scan'], D = Object.fromEntries(C.map(c => [c, []]));
  await Promise.all(ms.flatMap(m => C.map(c => Store.queryOnce(c, 'month', m).then(r => D[c].push(...r)))));
  // allocations saved before 21DEC26 have no month field: read those days one by one
  const legacy = ms.filter(m => m <= '2026-12'), have = new Set(D.alloc.map(a => `${a.date}-${a.func}-${a.shift}`)), jobs = [];
  legacy.forEach(m => { const [y, mo] = m.split('-').map(Number), nd = new Date(y, mo, 0).getDate(); for (let d = 1; d <= nd; d++) { const iso = `${m}-${pad(d)}`; if (iso > todayISO()) break; for (const f of FL) for (const sh of SH_ORDER) if (!have.has(`${iso}-${f}-${sh}`)) jobs.push(Store.getOnce(`alloc/${iso}-${f}-${sh}`).then(a => a && D.alloc.push({ ...a, date: a.date || iso, func: a.func || f, shift: a.shift || sh }))); } });
  await Promise.all(jobs);
  if (RD.loading === key) { RD = { key, data: D, loading: false }; render(); }
}
const NAMES = () => { const n = {}; ['LC', 'FIC', 'DM'].forEach(f => staffOf(f).forEach(s => n[s.id] = s.name)); Object.entries((S.trn || {}).staff || {}).forEach(([id, r]) => { if (!n[id]) n[id] = r.name; }); Object.values(S.dir || {}).forEach(d => { if (d && d.id && d.name && !n[d.id]) n[d.id] = d.name; }); return new Proxy(n, { get: (t, k) => k in t ? t[k] : (isEx(k) ? exName(k) : undefined) }); };
const SUPN = () => new Set([...staffOf('LC'), ...staffOf('FIC')].filter(isSup).map(s => s.name));
/* Flights that change hands at a shift change: whoever has the flight when the loadsheet goes out gets the full flight;
   the other side gets K.hoClose (default 0.25). The loadsheet counts as issued when the handover is 15 min or less before STD (rule set 23DEC26). */
const keyMin = k => { const m = String(k).match(/-(\d{1,4})(\+?)$/); return m ? Math.floor(+m[1] / 100) * 60 + (+m[1] % 100) + (m[2] ? 1440 : 0) : null; };
const keyBase = k => String(k).replace(/\+$/, '');
function hoShare(a, k, D) {
  if (/GRP|^TASK/.test(k)) return 1; const t = keyMin(k), cl = +((kpiSet().hoClose ?? 0.25)); if (t == null || !S.set || !S.set.win) return 1;
  const [s0, e] = shSpan(a.shift);
  if (t < s0) return cl; /* taken over after STD or within 15 min of it: closure only */
  if (t > e) { /* handed over: full if the loadsheet was already out, or the next shift marked it completed by this shift */
    if (e >= t - 15) return 1;
    const nd = a.shift === 'C' ? addDays(a.date, 1) : a.date, ns = a.shift === 'A' ? 'B' : a.shift === 'B' ? 'C' : 'A', base = keyBase(k);
    const n = (D.alloc || []).find(x => x.func === a.func && x.date === nd && x.shift === ns);
    return n && Object.entries(n.fst || {}).some(([nk, v]) => v === 'DONE' && keyBase(nk) === base) ? 1 : cl; }
  if (t - s0 < 15) { /* core flight in the first 15 min: did the previous shift already issue the loadsheet? */
    const pd = a.shift === 'A' ? addDays(a.date, -1) : a.date, ps = a.shift === 'A' ? 'C' : a.shift === 'B' ? 'A' : 'B';
    const p = (D.alloc || []).find(x => x.func === a.func && x.date === pd && x.shift === ps), base = keyBase(k);
    if (p && Object.entries(p.assign || {}).some(([pk, as]) => keyBase(pk) === base && (as || []).some(y => y.role !== 'Shadow'))) return cl;
  }
  return 1;
}
function staffStats(D, f) {
  const K = kpiSet(), w = al => +(K.w[al] || 1), N = NAMES(), rows = {}, ms = periodMonths();
  const row = id => rows[id] = rows[id] || { id, name: N[id] || id, flights: 0, shadow: 0, pts: 0, byAl: {}, duty: {}, supShifts: 0, deleg: 0, shifts: new Set(), iss: { sgsDelay: 0, complaint: 0, fail: 0 }, issList: [], att: {}, otMin: 0, otN: 0, audits: 0, pLate: 0 };
  staffOf(f).forEach(st => row(st.id));
  const supName = new Set(staffOf(f).filter(isSup).map(s => s.name));
  D.alloc.filter(a => a.func === f).forEach(a => { const sk = a.date + a.shift;
    Object.entries(a.assign || {}).forEach(([k, as]) => { const fs = (a.fst || {})[k]; if (fs === 'CANX' || fs === 'XXLD' || fs === 'DIV' || fs === 'DONE' || k.startsWith('TASK')) return; const al = alOfKey(k); (as || []).forEach(x => { const r = row(x.id); r.shifts.add(sk); if (x.role === 'Shadow') { r.shadow++; return; } const fx = hoShare(a, k, D); r.flights++; r.pts += w(al) * fx; if (fx < 1) r.hoPart = (r.hoPart || 0) + 1; r.byAl[al] = (r.byAl[al] || 0) + 1; }); });
    Object.entries(a.duty || {}).forEach(([id, d0]) => posList(d0).forEach(d => { const r = row(id); r.shifts.add(sk); r.duty[d] = (r.duty[d] || 0) + 1; if (d === 'Supervisor' && !supName.has(r.name)) r.deleg++; }));
    if (a.sup) { const st = staffOf(f).find(s => s.name === a.sup); if (st) { const r = row(st.id); r.supShifts++; r.shifts.add(sk); if (!isSup(st)) r.deleg++; } } });
  D.issue.filter(i => (i.func || 'LC') === f).forEach(i => i.staff.forEach(id => { const r = row(id); r.iss[i.type] = (r.iss[i.type] || 0) + 1; r.issList.push(i); }));
  D.att.filter(a => a.func === f).forEach(a => { const r = row(a.staffId); r.att[a.status] = (r.att[a.status] || 0) + 1; });
  D.ot.filter(o => o.func === f).forEach(o => { const r = row(o.staffId); r.otMin += +o.mins || 0; r.otN++; });
  if (f === 'LC') D.audit.forEach(a => { row(a.staffId).audits++; });
  const PI = f === 'LC' ? ms.flatMap(m => pracItems(m)) : [];
  return Object.values(rows).map(r => {
    const t = trnOf(r.id), prac = f === 'LC' ? Object.keys({ ...(K.pf || {}), ...Object.fromEntries((K.prac || []).map(a => [a, 1])) }).filter(al => pfOf(K, al) && validLic(r.id, al)).map(al => al + (pfOf(K, al) === 'Q' ? ' (Q)' : '')) : [];
    const pracPts = Math.round(prac.reduce((s, a) => s + (/\(Q\)/.test(a) ? 1 / 3 : 1), 0) * (+K.pracPts || 0) * ms.length * 10) / 10;
    const pLate = PI.filter(x => x.id === r.id && x.counts && (x.status === 'late' || x.status === 'missing')).length;
    const penPts = Object.entries(r.iss).reduce((s, [ty, n]) => s + n * (+K.pen[ty] || 0), 0) + pLate * (+K.pen.pracLate || 0);
    const st = staffOf(f).find(s => s.id === r.id);
    return { ...r, shiftsN: r.shifts.size, sup: st ? isSup(st) : false, prac, pracPts, pLate, penPts, pts: Math.round(r.pts * 10) / 10, load: Math.round((r.pts + pracPts) * 10) / 10, score: Math.round((r.pts + pracPts - penPts) * 10) / 10, failed: r.issList.length > 0, t };
  }).filter(r => r.shiftsN || r.issList.length || Object.keys(r.att).length || r.otN || staffOf(f).some(s => s.id === r.id)).sort((a, b) => b.load - a.load || b.shiftsN - a.shiftsN || a.name.localeCompare(b.name));
}
function supStats(D) {
  const rows = {}, SN = SUPN(), row = n => rows[n] = rows[n] || { name: n, rostered: SN.has(n), led: { LC: 0, FIC: 0 }, replaced: 0, second: 0, takeover: 0, handover: 0, events: 0, delays: 0, issues: 0, audits: 0, ot: 0, att: 0, changes: 0, ownAtt: {} };
  D.alloc.forEach(a => { if (a.sup) row(a.sup).led[a.func] = (row(a.sup).led[a.func] || 0) + 1; });
  D.lead.forEach(l => { FL.forEach(f => { if (l[f]) row(l[f]).replaced++; if (l[f + '2']) row(l[f + '2']).second++; }); });
  D.shiftlog.forEach(L => { if (L.takeover && L.takeover.by) row(L.takeover.by).takeover++; if (L.handover && L.handover.done && L.handover.by) row(L.handover.by).handover++; (L.events || []).forEach(e => e.by && row(e.by).events++); });
  D.delay.forEach(d => ['lc', 'fic'].forEach(p => d[p] && d[p].by && row(d[p].by).delays++));
  D.issue.forEach(i => i.by && row(i.by).issues++);
  D.audit.forEach(a => a.sup && row(a.sup).audits++);
  D.ot.forEach(o => o.sup && row(o.sup).ot++);
  D.att.forEach(a => a.by && row(a.by).att++);
  D.changelog.forEach(c => { const u = c.user || ''; if (u && rows[u]) rows[u].changes++; });
  const N = NAMES(); D.att.forEach(a => { const n = N[a.staffId] || a.name; if (rows[n]) rows[n].ownAtt[a.status] = (rows[n].ownAtt[a.status] || 0) + 1; });
  return Object.values(rows).filter(r => r.name && r.name !== '-').sort((a, b) => (b.led.LC + b.led.FIC + b.replaced) - (a.led.LC + a.led.FIC + a.replaced) || a.name.localeCompare(b.name));
}
function delegations(D) {
  const SN = SUPN(), N = NAMES(), out = [];
  D.alloc.forEach(a => { Object.entries(a.duty || {}).forEach(([id, d]) => { if (d === 'Supervisor' && !SN.has(N[id])) out.push({ date: a.date, shift: a.shift, func: a.func, name: N[id] || id, what: 'Delegated as supervisor (duty)', why: '', by: '' }); }); if (a.sup && !SN.has(a.sup)) out.push({ date: a.date, shift: a.shift, func: a.func, name: a.sup, what: 'Acting shift supervisor', why: '', by: '' }); });
  D.lead.forEach(l => { [['LC', 'LC supervisor replaced by'], ['FIC', 'FIC supervisor replaced by'], ['DM', 'TRC duty manager replaced by']].forEach(([k, t]) => { if (l[k]) out.push({ date: l.date, shift: l.shift, func: k, name: l[k], what: t, why: l.why || '', by: l.by || '' }); });
    FL.forEach(f => { if (l[f + '2']) out.push({ date: l.date, shift: l.shift, func: f, name: l[f + '2'], what: `2nd ${f} supervisor${l[f + '2r'] ? ' · ' + l[f + '2r'] : ''}`, why: l.why || '', by: l.by || '' }); }); });
  return out.sort((a, b) => (b.date + b.shift).localeCompare(a.date + a.shift));
}
const otH = m => (Math.round(m / 6) / 10).toFixed(1);
const attTxt = o => Object.entries(o).map(([k, n]) => `${k} ${n}`).join(' · ');
let kpiTab = 'ov', supQ = '';
function vKpi() {
  if (!isAdmin()) return '<div class="empty">Admins only.</div>';
  loadRange();
  const K = kpiSet(), ms = periodMonths(), D = RD.key === ms.join(',') ? RD.data : null, due = trnDue(60), exp = due.filter(x => x.n < 0), soon = due.filter(x => x.n >= 0);
  const per = `<div class="row" style="gap:6px;flex-wrap:wrap;align-items:center"><div class="tabs" style="margin:0">${[['M', 'Month'], ['Q', 'Quarter'], ['H', 'Half year'], ['Y', '12 months'], ['C', 'Custom']].map(([k, t]) => `<button class="sm" data-act="kpiPer" data-k="${k}" aria-pressed="${kpiP.type === k}">${t}</button>`).join('')}</div>${kpiP.type === 'C' ? `<input type="month" id="kpiFrom" value="${esc(kpiP.from || month())}" style="max-width:170px;min-height:36px"> to <input type="month" id="kpiTo" value="${esc(kpiP.to || month())}" style="max-width:170px;min-height:36px">` : ''}<span class="mut sm">${esc(perLabel(ms))} · based on the date at the top</span></div>`;
  const tabs = `<div class="tabs" style="margin:12px 0">${[['ov', 'Overview'], ['mrep', 'Monthly report'], ['staff', 'Staff'], ['sups', 'Supervisors'], ['iss', 'Issues & actions'], ['deleg', 'Delegations & changes'], ['att', 'Attendance & OT'], ['prac', 'Practice loadsheets'], ...(P2() ? [['sent', 'Staff entries']] : []), ...(efOn() || (S.efSet && S.efSet.airlines) ? [['ef', 'E-filing pilot']] : []), ['due', `Licence reminders (${due.length})`], ['w', 'Airline weights']].map(([k, t]) => `<button class="sm" data-act="kpiTab" data-k="${k}" aria-pressed="${kpiTab === k}">${esc(t)}</button>`).join('')}</div>`;
  const head = `<div class="card"><h2>Admin analytics <small>admins only</small><span class="r"><button class="ghost sm" data-act="kpiR">Refresh</button> <button class="p sm" data-act="kpiX">Download Excel</button></span></h2>${per}<p class="mut sm" style="margin:8px 0 0">Built from every saved allocation (LC and FIC), shift record, delay, flight issue, audit, overtime, attendance, shift-lead change and the change log in the period. Cancelled and not-handled flights are skipped.</p></div>`;
  let body = '';
  const wait = '<div class="empty">Reading the records for this period…</div>';
  const fnT = `<div class="tabs" style="margin:0 0 10px">${FL.map(f => `<button class="sm" data-act="kpiFn" data-k="${f}" aria-pressed="${kpiFn === f}">${esc(FUNCS[f].name)}</button>`).join('')}</div>`;
  if (kpiTab === 'ov') {
    if (!D) body = wait; else { const lc = staffStats(D, 'LC'), fa = D.alloc, shifts = new Set(fa.map(a => a.date + a.shift + a.func)).size, flN = lc.reduce((s, r) => s + r.flights, 0), otm = D.ot.reduce((s, o) => s + (+o.mins || 0), 0), byT = t => D.issue.filter(i => i.type === t).length, A = s => D.att.filter(a => a.status === s).length;
      const tile = (n, t, c = '') => `<div class="kpi ${c}"><b>${n}</b><span>${esc(t)}</span></div>`;
      body = `<section class="kpis tk2" style="margin:0 0 14px">${tile(shifts, 'Shift allocations saved')}${tile(flN, 'LC flight assignments')}${tile(lc.reduce((s, r) => s + r.shadow, 0), 'Shadow assignments')}${tile(D.shiftlog.filter(l => l.handover && l.handover.done).length + ' / ' + D.shiftlog.length, 'Shifts handed over / recorded')}
        ${tile(D.issue.length, 'Flight issues', D.issue.length ? 'warn' : 'good')}${tile(byT('sgsDelay'), 'LS delays, SGS related', byT('sgsDelay') ? 'warn' : 'good')}${tile(byT('complaint'), 'Airline complaints', byT('complaint') ? 'warn' : 'good')}${tile(D.delay.length, 'Delays logged')}${tile(D.delay.filter(d => d.lc && (d.lc.code || d.lc.time)).length, 'Delays recorded by Load Control')}${tile(D.delay.filter(d => d.fic && d.fic.chg).length, 'Delays chargeable on SGS (FIC)', '')}${tile(D.delay.filter(d => d.imp).length + D.alloc.filter(a => a.imp).length, 'Imported past records in this period')}
        ${tile(otH(otm), 'Overtime hours (' + D.ot.length + ' entries)')}${tile(A('NO SHOW') + A('SICK LEAVE') + A('SICK ON DUTY'), 'No show + sick', (A('NO SHOW') + A('SICK LEAVE')) ? 'warn' : '')}${tile(A('EXCUSE IN') + A('EXCUSE OUT'), 'Excuses')}${tile(A('VAC'), '1-day vacations')}
        ${tile(D.audit.length, 'LC shift audits')}${tile(D.lead.length, 'Supervisor / DM changes')}${tile(delegations(D).filter(x => /Delegated|Acting/.test(x.what)).length, 'Staff delegated as supervisor')}${tile(exp.length, 'Licences / DG expired', exp.length ? 'warn' : 'good')}</section>
        <div class="grid g2" style="margin-top:0"><div class="card"><h2>Most issues <small>staff</small></h2>${(() => { const L = [...lc, ...staffStats(D, 'FIC')].filter(r => r.issList.length).sort((a, b) => b.issList.length - a.issList.length).slice(0, 8); return L.length ? L.map(r => `<div class="al"><span class="dot"></span><div><b>${esc(r.name)}</b> · ${r.issList.length} issue(s): ${esc(Object.entries(r.iss).filter(x => x[1]).map(([k, n]) => ISS[k].split(',')[0] + ' ' + n).join(', '))}</div></div>`).join('') : '<p class="mut">No issues recorded in this period.</p>'; })()}</div>
        <div class="card"><h2>Highest workload <small>LC</small></h2>${lc.slice(0, 8).map(r => `<div class="al"><span class="dot g"></span><div><b>${esc(r.name)}</b> · ${r.flights} flights · workload ${r.load}${r.shadow ? ' · ' + r.shadow + ' shadow' : ''}</div></div>`).join('') || '<p class="mut">No allocations in this period.</p>'}</div></div>`; }
  } else if (kpiTab === 'staff') {
    if (!D) body = wait; else { const R = staffStats(D, kpiFn), lc = kpiFn === 'LC';
      body = fnT + `<div class="card"><div class="scroll" style="max-height:66vh"><table class="stack"><thead><tr><th>Staff</th><th title="Shifts with an allocation, duty or position">Shifts</th>${lc ? '<th>Flights</th><th>Shadow</th><th title="Sum of airline weights">Flight pts</th><th>Practice lic.</th><th>Workload</th>' : ''}<th>${lc ? 'Duties' : 'Locations'}</th><th title="Shifts as supervisor / delegated as supervisor">As sup</th><th>Issues</th>${lc ? '<th>Late practice</th><th>Audits</th>' : ''}<th>Attendance</th><th>OT h</th>${lc ? '<th>KPI score</th><th>Top airlines</th>' : ''}</tr></thead><tbody>
      ${R.map(r => `<tr><td>${r.failed ? '<span class="tag bad">⚑</span> ' : ''}${esc(r.name)}${r.sup ? ' <span class="tag">SUP</span>' : ''}<div class="mut sm">${esc(r.id)}</div></td><td>${r.shiftsN}</td>${lc ? `<td><b>${r.flights}</b></td><td>${r.shadow || '<span class="mut">–</span>'}</td><td>${r.pts}</td><td class="sm">${r.prac.length ? esc(r.prac.join(' ')) + ` <span class="mut">+${r.pracPts}</span>` : '<span class="mut">–</span>'}</td><td><b>${r.load}</b></td>` : ''}<td class="sm">${esc(Object.entries(r.duty).filter(([d]) => d !== 'Supervisor').sort((a, b) => b[1] - a[1]).map(([d, n]) => d + ' ' + n).join(' · ')) || '<span class="mut">–</span>'}</td><td>${r.supShifts || r.deleg ? `${r.supShifts}${r.deleg ? ` <span class="tag am" title="Not a rostered supervisor">delegated ${r.deleg}</span>` : ''}` : '<span class="mut">–</span>'}</td><td>${r.issList.length ? `<button class="tag bad" style="border:0;cursor:pointer" data-act="kpiWho" data-id="${esc(r.id)}">${r.iss.sgsDelay} / ${r.iss.complaint} / ${r.iss.fail} · −${r.penPts - r.pLate * (+K.pen.pracLate || 0)}</button>` : '<span class="tag ok">None</span>'}</td>${lc ? `<td>${r.pLate ? `<span class="tag am">${r.pLate}</span>` : '<span class="mut">–</span>'}</td><td>${r.audits || '<span class="mut">–</span>'}</td>` : ''}<td class="sm">${esc(attTxt(r.att)) || '<span class="mut">–</span>'}</td><td>${r.otMin ? otH(r.otMin) : '<span class="mut">–</span>'}</td>${lc ? `<td><b>${r.score}</b></td><td class="sm">${esc(Object.entries(r.byAl).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([a, n]) => a + ' ' + n).join(' · '))}</td>` : ''}</tr>`).join('')}</tbody></table></div>
      <p class="mut sm">${lc ? `Workload = flight points (airline weight × flights) + ${esc(K.pracPts)} points a month per valid practice licence (a third for quarterly). KPI score = workload − ${esc(K.pen.sgsDelay)} per SGS LS delay, − ${esc(K.pen.complaint)} per airline complaint, − ${esc(K.pen.fail)} per other failure, − ${esc(K.pen.pracLate)} per late or missing practice loadsheet. Shadow flights earn no points.` : 'Locations are the FIC positions set on My shift for each shift.'} Issues: SGS LS delay / complaint / other.</p></div>`; }
  } else if (kpiTab === 'sups') {
    if (!D) body = wait; else { const R = supStats(D);
      body = `<div class="card"><h2>Supervisor activity <small>who led shifts and what they entered</small></h2><div class="scroll" style="max-height:66vh"><table class="stack"><thead><tr><th>Supervisor</th><th>Led LC</th><th>Led FIC</th><th title="Named as replacement supervisor / DM">Replacement</th><th>2nd sup</th><th>Took over</th><th>Handed over</th><th>Events</th><th>Delays</th><th>Issues reported</th><th>Audits</th><th>OT entries</th><th>Attendance entries</th><th>Changes made</th><th>Own attendance</th></tr></thead><tbody>
      ${R.map(r => `<tr><td>${esc(r.name)}${r.rostered ? '' : ' <span class="tag am" title="Not a rostered supervisor">delegated / other</span>'}</td><td>${r.led.LC || '–'}</td><td>${r.led.FIC || '–'}</td><td>${r.replaced || '–'}</td><td>${r.second || '–'}</td><td>${r.takeover || '–'}</td><td>${r.handover || '–'}</td><td>${r.events || '–'}</td><td>${r.delays || '–'}</td><td>${r.issues || '–'}</td><td>${r.audits || '–'}</td><td>${r.ot || '–'}</td><td>${r.att || '–'}</td><td>${r.changes || '–'}</td><td class="sm">${esc(attTxt(r.ownAtt)) || '–'}</td></tr>`).join('') || '<tr><td colspan="15" class="mut">No supervisor records in this period.</td></tr>'}</tbody></table></div>
      <p class="mut sm">Counts come from the name each entry was saved under. "Changes made" counts entries in the change log (admin and supervisor accounts).</p></div>`; }
  } else if (kpiTab === 'iss') {
    if (!D) body = wait; else { const L = D.issue.slice().sort((a, b) => (b.date + b.shift).localeCompare(a.date + a.shift)), N = NAMES();
      body = `<div class="card"><h2>Flight issues and supervisor actions <small>${L.length}</small></h2>${L.length ? `<div class="scroll" style="max-height:66vh"><table class="stack"><thead><tr><th>Date</th><th>Flight</th><th>Staff</th><th>Type</th><th>What happened</th><th>Supervisor action</th><th>By</th></tr></thead><tbody>${L.map(i => `<tr><td>${esc(fmtD(i.date))} ${esc(i.shift)}</td><td><b>${esc(i.flt)}</b></td><td>${esc(i.staff.map(id => N[id] || id).join(', '))}</td><td><span class="tag bad">${esc(ISS[i.type] || i.type)}</span>${i.mins ? ` <span class="mut sm">${esc(i.mins)} min</span>` : ''}</td><td class="sm">${esc(i.comment)}</td><td class="sm">${esc(i.action)}</td><td class="sm">${esc(i.by)}<div class="mut">${esc(i.at)}</div></td></tr>`).join('')}</tbody></table></div>` : '<p class="mut">No flight issues in this period.</p>'}</div>
      <div class="card" style="margin-top:16px"><h2>LC shift audits <small>${D.audit.length}</small></h2>${D.audit.length ? `<div class="scroll" style="max-height:40vh"><table class="stack"><thead><tr><th>Date</th><th>Staff</th><th>Flight</th><th>Findings</th><th>Action</th><th>By</th></tr></thead><tbody>${D.audit.slice().sort((a, b) => (b.date || '').localeCompare(a.date || '')).map(a => { const bad = Object.entries(a.items || {}).filter(([, v]) => v && (v.r === 'Finding' || v.n)).map(([k, v]) => k + (v.n ? ': ' + v.n : '')); return `<tr><td>${esc(fmtD(a.date))} ${esc(a.shift || '')}</td><td>${esc(a.name)}</td><td>${esc(a.flight)}</td><td class="sm">${esc(bad.join(' · ')) || '<span class="mut">none noted</span>'}</td><td class="sm">${esc(a.action || '')}</td><td class="sm">${esc(a.sup)}</td></tr>`; }).join('')}</tbody></table></div>` : '<p class="mut">No audits in this period.</p>'}</div>`; }
  } else if (kpiTab === 'deleg') {
    if (!D) body = wait; else { const L = delegations(D);
      body = `<div class="card"><h2>Delegations, replacements and second supervisors <small>${L.length}</small></h2>${L.length ? `<div class="scroll" style="max-height:66vh"><table class="stack"><thead><tr><th>Date</th><th>Function</th><th>What</th><th>Name</th><th>Reason</th><th>Changed by</th></tr></thead><tbody>${L.map(x => `<tr><td>${esc(fmtD(x.date))} ${esc(x.shift)}</td><td>${esc(x.func)}</td><td>${esc(x.what)}</td><td><b>${esc(x.name)}</b></td><td>${esc(x.why) || '<span class="mut">–</span>'}</td><td class="sm">${esc(x.by) || '<span class="mut">–</span>'}</td></tr>`).join('')}</tbody></table></div>` : '<p class="mut">None in this period.</p>'}</div>
      <div class="card" style="margin-top:16px"><h2>Flight transfers and line moves <small>from allocations</small></h2>${(() => { const N = NAMES(), M = D.alloc.flatMap(a => (a.moves || []).map(m => ({ ...m, date: a.date, shift: a.shift }))).sort((a, b) => (b.date + b.shift).localeCompare(a.date + a.shift)); return M.length ? `<div class="scroll" style="max-height:40vh"><table class="stack"><thead><tr><th>Date</th><th>Type</th><th>Flight</th><th>From</th><th>To</th><th>Reason</th><th>By</th></tr></thead><tbody>${M.map(m => `<tr><td>${esc(fmtD(m.date))} ${esc(m.shift)}</td><td>${esc(m.type)}</td><td>${esc(m.flt || (m.after ? 'from ' + m.after : 'all'))}</td><td>${esc(N[m.from] || m.from || '')}</td><td>${esc(N[m.to] || m.to || '')}</td><td class="sm">${esc(m.why || '')}</td><td class="sm">${esc(m.by || '')}</td></tr>`).join('')}</tbody></table></div>` : '<p class="mut">No transfers in this period.</p>'; })()}</div>`; }
  } else if (kpiTab === 'att') {
    if (!D) body = wait; else { const L = D.att.slice().sort((a, b) => (b.date || '').localeCompare(a.date || '')), O = D.ot.slice().sort((a, b) => (b.date || '').localeCompare(a.date || ''));
      body = `<div class="card"><h2>Attendance <small>${L.length}</small></h2>${L.length ? `<div class="scroll" style="max-height:50vh"><table class="stack"><thead><tr><th>Date</th><th>Function</th><th>Staff</th><th>Status</th><th>Justification / remarks</th><th>By</th></tr></thead><tbody>${L.map(a => `<tr><td>${esc(fmtD(a.date))} ${esc(a.shift || '')}</td><td>${esc(a.func)}</td><td>${esc(a.name)}</td><td><span class="tag ${UNAV.has(a.status) ? 'bad' : 'am'}">${esc(a.status)}</span>${a.noBan ? ' <span class="tag ok" title="Administration confirmed no vacation ban">no ban ✓</span>' : ''}${a.override ? ' <span class="tag bad">2nd excuse</span>' : ''}</td><td class="sm">${esc(a.remarks || '')}</td><td class="sm">${esc(a.by || '')}</td></tr>`).join('')}</tbody></table></div>` : '<p class="mut">No attendance records.</p>'}</div>
      <div class="card" style="margin-top:16px"><h2>Overtime <small>${otH(O.reduce((s, o) => s + (+o.mins || 0), 0))} h in ${O.length} entries</small></h2>${O.length ? `<div class="scroll" style="max-height:40vh"><table class="stack"><thead><tr><th>Date</th><th>Function</th><th>Staff</th><th>Hours</th><th>Reason</th><th>Flight</th><th>Status</th><th>By</th></tr></thead><tbody>${O.map(o => `<tr><td>${esc(fmtD(o.date))} ${esc(o.shift || '')}</td><td>${esc(o.func)}</td><td>${esc(o.name)}</td><td>${otH(+o.mins || 0)}</td><td class="sm">${esc(o.reason || '')}</td><td>${esc(o.flight || '')}</td><td>${esc(o.status || '')}</td><td class="sm">${esc(o.sup || '')}</td></tr>`).join('')}</tbody></table></div>` : '<p class="mut">No overtime.</p>'}</div>`; }
  } else if (kpiTab === 'mrep') { body = D ? mrepBody(D) : wait;
  } else if (kpiTab === 'sent') { body = D ? staffKpi(D) : wait;
  } else if (kpiTab === 'ef') { body = D ? efKpi(D) : wait;
  } else body = kpiOldBody(K, due, exp, soon);
  return head + tabs + body;
}
async function kpiExport() {
  const ms = periodMonths(), D = RD.key === ms.join(',') ? RD.data : null; if (!D) return toast('Still reading the records');
  const X = await loadXLSX(), wb = X.utils.book_new(), N = NAMES(), add = (n, rows) => X.utils.book_append_sheet(wb, niceSheet(X, rows), n);
  FL.forEach(f => { const R = staffStats(D, f); add(`${f} staff`, [['Staff', 'PRN', 'Supervisor', 'Shifts', 'Flights', 'Shadow', 'Flight points', 'Practice licences', 'Practice points', 'Workload', f === 'LC' ? 'Duties' : 'Locations', 'Shifts as supervisor', 'Delegated as supervisor', 'LS delay SGS', 'Airline complaints', 'Other failures', 'Late/missing practice LS', 'Audits', 'Attendance', 'OT hours', 'Penalty', 'KPI score', 'Flights by airline'], ...R.map(r => [r.name, r.id, r.sup ? 'Yes' : '', r.shiftsN, r.flights, r.shadow, r.pts, r.prac.join(' '), r.pracPts, r.load, Object.entries(r.duty).map(([d, n]) => d + ' ' + n).join(', '), r.supShifts, r.deleg, r.iss.sgsDelay, r.iss.complaint, r.iss.fail, r.pLate, r.audits, attTxt(r.att), +otH(r.otMin), r.penPts, f === 'LC' ? r.score : '', Object.entries(r.byAl).sort((a, b) => b[1] - a[1]).map(([a, n]) => a + ' ' + n).join(', ')])]); });
  add('Supervisors', [['Supervisor', 'Rostered supervisor', 'Led LC shifts', 'Led FIC shifts', 'Replacement', '2nd supervisor', 'Took over', 'Handed over', 'Events', 'Delays', 'Issues reported', 'Audits', 'OT entries', 'Attendance entries', 'Changes made', 'Own attendance'], ...supStats(D).map(r => [r.name, r.rostered ? 'Yes' : 'No', r.led.LC, r.led.FIC, r.replaced, r.second, r.takeover, r.handover, r.events, r.delays, r.issues, r.audits, r.ot, r.att, r.changes, attTxt(r.ownAtt)])]);
  add('Flight issues', [['Date', 'Shift', 'Flight', 'Staff', 'Type', 'Delay min', 'What happened', 'Supervisor action', 'Entered by', 'At'], ...D.issue.slice().sort((a, b) => (a.date + a.shift).localeCompare(b.date + b.shift)).map(i => [i.date, i.shift, i.flt, i.staff.map(id => N[id] || id).join(', '), ISS[i.type] || i.type, i.mins || '', i.comment, i.action, i.by, i.at])]);
  add('Delegations', [['Date', 'Shift', 'Function', 'What', 'Name', 'Reason', 'Changed by'], ...delegations(D).map(x => [x.date, x.shift, x.func, x.what, x.name, x.why, x.by])]);
  add('Transfers', [['Date', 'Shift', 'Type', 'Flight', 'From', 'To', 'Reason', 'By', 'At'], ...D.alloc.flatMap(a => (a.moves || []).map(m => [a.date, a.shift, m.type, m.flt || (m.after ? 'from ' + m.after : 'all'), N[m.from] || m.from || '', N[m.to] || m.to || '', m.why || '', m.by || '', m.at || '']))]);
  add('Attendance', [['Date', 'Shift', 'Function', 'Staff', 'PRN', 'Status', 'Remarks / justification', 'No vacation ban confirmed', 'By'], ...D.att.map(a => [a.date, a.shift || '', a.func, a.name, a.staffId, a.status, a.remarks || '', a.noBan ? 'Yes' : '', a.by || ''])]);
  add('Overtime', [['Date', 'Shift', 'Function', 'Staff', 'PRN', 'From', 'To', 'Hours', 'Reason', 'Flight', 'Status', 'By'], ...D.ot.map(o => [o.date, o.shift || '', o.func, o.name, o.staffId, o.from, o.to, +otH(+o.mins || 0), o.reason, o.flight, o.status, o.sup])]);
  add('Practice loadsheets', [['Staff', 'PRN', 'Airline', 'Frequency', 'Period', 'Due', 'Delivered', 'Status', 'Days late', 'Note'], ...ms.flatMap(m => pracItems(m).filter(x => x.counts)).map(x => [x.name, x.id, x.al, PF[x.f], x.P.label, x.P.due, (x.doc || {}).delivered || '', PST[x.status][1], x.late || '', (x.doc || {}).note || ''])]);
  if (S.efSet) add('E-filing', [['Date', 'Shift', 'Function', 'Flight', 'Document', 'Received UTC', 'Minutes after due', 'Source', 'Filed by', 'Filed at', 'Status', 'Reviewed by', 'Reviewed at', 'Note'], ...(D.efile || []).slice().sort((a, b) => String(a.ts).localeCompare(String(b.ts))).map(r => [r.date, r.shift, r.func, r.flt, r.type, r.rx, Math.max(0, efLateBy(r, r.std)), r.source, r.byName, r.at, r.status, r.revBy || '', r.revAt || '', r.note || ''])]);
  add('Licence reminders', [['Staff', 'PRN', 'Item', 'Expiry', 'Days'], ...trnDue(60).map(i => [i.name, i.id, i.item, i.v, i.n])]);
  await save(`SGS_LC_FIC_Admin_Analytics_${ms[0]}${ms.length > 1 ? '_to_' + ms[ms.length - 1] : ''}.xlsx`, X.write(wb, { type: 'array', bookType: 'xlsx' }));
}

function kpiOldBody(K, due, exp, soon) {
  let body = '';
  if (kpiTab === 'prac') {
    const L = pracItems(), c = s => L.filter(x => x.status === s).length;
    body = `<section class="kpis tk2" style="margin:0 0 14px"><div class="kpi"><b>${L.length}</b><span>Practice loadsheets in ${esc(month())}</span></div><div class="kpi good"><b>${c('ok')}</b><span>Delivered on time</span></div><div class="kpi ${c('late') ? 'warn' : ''}"><b>${c('late')}</b><span>Delivered late</span></div><div class="kpi ${c('missing') ? 'warn' : ''}"><b>${c('missing')}</b><span>Not delivered after due date</span></div></section>
    <div class="card"><h2>Practice loadsheets <small>enter the date each one was delivered</small></h2>${L.length ? `<div class="scroll" style="max-height:62vh"><table class="stack"><thead><tr><th>Staff</th><th>Airline</th><th>Period</th><th>Due</th><th>Delivered on</th><th>Status</th><th>Note</th></tr></thead><tbody>${L.map(x => { const key = `${x.P.key}-${x.id}-${x.al}`; return `<tr><td>${esc(x.name)} <span class="mut sm">${esc(x.id)}</span></td><td><b>${esc(x.al)}</b> <span class="mut sm">${esc(PF[x.f])}</span></td><td>${esc(x.P.label)}</td><td>${esc(fmtD(x.P.due))}</td><td><input type="date" id="pd-${esc(key)}" data-act="pracD" data-k="${esc(key)}" data-f="delivered" value="${esc((x.doc || {}).delivered || '')}" style="min-height:36px;max-width:160px"></td><td><span class="tag ${PST[x.status][0]}">${esc(PST[x.status][1])}${x.status === 'late' ? ' ' + x.late + ' d' : ''}</span>${x.counts ? '' : ' <span class="mut sm" title="Quarterly: the penalty counts in the quarter-end month">counts in ' + esc(fmtD(x.P.due).slice(2)) + '</span>'}</td><td><input id="pn-${esc(key)}" data-act="pracD" data-k="${esc(key)}" data-f="note" value="${esc((x.doc || {}).note || '')}" placeholder="optional" style="min-height:36px"></td></tr>`; }).join('')}</tbody></table></div>` : '<p class="mut">No practice loadsheets due. Choose Monthly or Quarterly per airline in Airline weights.</p>'}
    <p class="mut sm">Listed for every LC agent holding a valid licence on an airline set to Monthly or Quarterly practice. Delivered after the due date = late; nothing by the due date = not delivered. Each late or missing one costs ${esc(K.pen.pracLate)} KPI points.</p></div>`;
  } else if (kpiTab === 'due') {
    const tbl = (L, t) => `<div class="card"><h2>${esc(t)}</h2>${L.length ? `<div class="scroll" style="max-height:50vh"><table class="stack"><thead><tr><th>Staff</th><th>Item</th><th>Expiry</th><th></th></tr></thead><tbody>${L.map(i => `<tr><td>${esc(i.name)} <span class="mut sm">${esc(i.id)}</span>${i.onRos ? '' : ' <span class="tag">not on roster</span>'}</td><td>${esc(i.item)}</td><td>${esc(fmtD(i.v))}</td><td><span class="tag ${i.n < 0 ? 'bad' : i.n <= 30 ? 'am' : ''}">${i.n < 0 ? 'Expired ' + (-i.n) + ' d ago' : 'in ' + i.n + ' days'}</span></td></tr>`).join('')}</tbody></table></div>` : '<p class="mut">None.</p>'}</div>`;
    body = S.trn ? `<div class="grid g2" style="margin-top:0">${tbl(exp, 'Expired')}${tbl(soon, 'Due within 60 days')}</div><p class="mut sm">From the LC training record (updated ${esc(S.trn.at || '')}). Upload a new training log in LC training after renewals.</p>` : '<div class="empty">No LC training record loaded. Upload it in LC training.</div>';
  } else {
    const air = [...new Set([...((S.trn || {}).cols || []), ...((S.trn || {}).famCols || []), ...Object.keys(K.w), ...((S.dfs && S.dfs.flights) || []).map(f => f.al)].filter(Boolean))].sort();
    body = `<form class="card" id="kpiF"><h2>Airline weights <small>points per flight</small></h2><p class="mut sm" style="margin:0 0 10px">Suggested scale: 1 = only MVT and LDM · 2 = system loadsheet · 3 = manual loadsheet or many airline requirements. Airlines not set count as 1. Set "Practice loadsheet" to Monthly or Quarterly where a licence needs regular practice loadsheets.</p>
     <div class="scroll" style="max-height:52vh"><table class="stack"><thead><tr><th>Airline</th><th>Weight</th><th>Practice loadsheet</th><th>Licence type (training record)</th></tr></thead><tbody>${air.map(a => `<tr><td><b>${esc(a)}</b></td><td><input id="kw-${esc(a)}" data-al="${esc(a)}" class="kw" type="number" step="0.5" min="0" value="${esc(K.w[a] || '')}" placeholder="1" style="max-width:90px;min-height:36px"></td><td><select class="kp" data-al="${esc(a)}" aria-label="${esc(a)} practice loadsheet frequency" style="min-height:36px;max-width:140px">${Object.entries(PF).map(([v, t]) => `<option value="${v}" ${pfOf(K, a) === v ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></td><td class="sm mut">${esc(((S.trn || {}).types || {})[a] || '')}</td></tr>`).join('')}</tbody></table></div>
     <h2 style="margin-top:14px">Points</h2><div class="fg"><div class="f"><label for="kpP">Per practice licence, per month (quarterly = a third)</label><input id="kpP" type="number" step="0.5" value="${esc(K.pracPts)}"></div><div class="f"><label for="kpH">Shift-change flight: share for the side without the loadsheet (0–1)</label><input id="kpH" type="number" step="0.05" min="0" max="1" value="${esc(K.hoClose ?? 0.25)}"></div>${Object.entries(ISS).map(([k, t]) => `<div class="f"><label for="kpn-${k}">Penalty: ${esc(t)}</label><input id="kpn-${k}" type="number" step="0.5" value="${esc(K.pen[k])}"></div>`).join('')}<div class="f"><label for="kpn-pracLate">Penalty: practice loadsheet late or not delivered</label><input id="kpn-pracLate" type="number" step="0.5" value="${esc(K.pen.pracLate)}"></div></div>
     <button class="p">Save weights</button></form>`;
  }
  return body;
}
function kpiWhoDlg(id) {
  const L = ((RD.data || {}).issue || S.monthIss || []).filter(i => i.staff.includes(id));
  openDlg(`<h3 style="margin:0">${esc(sn(id))} · flight issues ${esc(perLabel(periodMonths()))}</h3>${L.map(i => `<div class="al" style="margin:8px 0"><span class="dot"></span><div class="sm"><b>${esc(fmtD(i.date))} ${esc(i.shift)} · ${esc(i.flt)}</b> · <span class="tag bad">${esc(ISS[i.type] || i.type)}</span><div>${esc(i.comment)}</div><div><b>Action:</b> ${esc(i.action)}</div><div class="mut">✎ ${esc(i.by)} · ${esc(i.at)}</div></div></div>`).join('')}<div class="row" style="justify-content:flex-end"><button type="button" class="ghost" id="dCancel">Close</button></div>`, async () => {});
}

/* ---------- rendering ---------- */
let view = 'shift', rT, ptrDown = false, ptrMissed = false;
const render = () => { cancelAnimationFrame(rT); rT = requestAnimationFrame(draw); };
const VIEWS = { shift: () => vShift(), flights: () => vFlights(), roster: () => vRoster(), training: () => vTraining(), audit: () => vAudit(), exports: () => vExports(), setup: () => vSetup(), log: () => vLog(), kpi: () => vKpi() };
const ALIAS = { today: 'shift', allocation: 'flights', people: 'shift', fic: 'flights' };
let focusId = null;
/* unsaved edits survive a redraw: values typed or picked in #main are kept until the form is saved or the page changes */
const dirtyV = new Map(); let dirtyView = '';
const fKeyOf = el => el.id || (el.dataset && el.dataset.al ? el.className + '|' + el.dataset.al : '');
document.addEventListener('input', ev => { const t = ev.target; if (!$('#main').contains(t) || !/INPUT|TEXTAREA|SELECT/.test(t.tagName) || /password|file/.test(t.type) || t.closest('dialog')) return; const k = fKeyOf(t); if (k) dirtyV.set(k, t.type === 'checkbox' || t.type === 'radio' ? t.checked : t.value); }, true);
document.addEventListener('change', ev => { const t = ev.target; if (!$('#main').contains(t) || !/INPUT|TEXTAREA|SELECT/.test(t.tagName) || /password|file/.test(t.type)) return; const k = fKeyOf(t); if (k) dirtyV.set(k, t.type === 'checkbox' || t.type === 'radio' ? t.checked : t.value); }, true);
document.addEventListener('submit', ev => { const f = ev.target; if (!f.closest || !f.closest('#main')) return; setTimeout(() => f.querySelectorAll('input,select,textarea').forEach(el => dirtyV.delete(fKeyOf(el))), 0); }, true);
function keepDirty() {
  const dv = [view, S.date, S.shift, S.func].join('|'); if (dirtyView !== dv) { dirtyV.clear(); dirtyView = dv; return; }
  if (!dirtyV.size) return;
  $('#main').querySelectorAll('input,select,textarea').forEach(el => { const k = fKeyOf(el); if (!k || !dirtyV.has(k)) return; const v = dirtyV.get(k); if (el.type === 'checkbox' || el.type === 'radio') el.checked = !!v; else el.value = v; });
}
function draw() {
  if (ptrDown) { ptrMissed = true; return; } // finish the click first
  const a = document.activeElement; if (a && a.id && $('#main').contains(a) && /INPUT|TEXTAREA|SELECT/.test(a.tagName)) return; // never rebuild under a focused field
  if (!SESSION && $('#logF') && ($('#lp') || {}).value) return; // keep a typed password: background reloads must not wipe the sign-in form
  document.querySelectorAll('#cShift button').forEach(b => b.setAttribute('aria-pressed', b.dataset.s === S.shift));
  $('#cFunc').value = S.func; $('#cDate').value = S.date; $('#navT').hidden = S.func !== 'LC'; if (view === 'training' && S.func !== 'LC') view = 'shift';
  document.querySelectorAll('#nav a').forEach(x => x.setAttribute('aria-current', x.getAttribute('href') === '#' + view || (view === 'audit' && x.getAttribute('href') === '#shift') ? 'page' : 'false'));
  const nl = $('#navL'); if (nl) nl.hidden = !isAdmin(); const nk = $('#navK'); if (nk) nk.hidden = !isAdmin(); const ub = $('#uBox'); if (ub) ub.innerHTML = SESSION ? `<span>${esc(SESSION.name)}${isAdmin() ? ' · admin' : ''}</span>${isAdmin() ? '' : '<button class="sm ghost" data-act="stMyPw">Password</button> '}<button class="sm ghost" data-act="signOut">Sign out</button>` : '';
  $('#nav').hidden = !SESSION;
  let html = '';
  if (S.mode === 'local') html += `<div class="banner">Not connected to the shared database in this view, so entries are saved on this device only. Open the page from claude.ai while signed in to share data with other supervisors.</div>`;
  if (S.mode === 'connecting') html += `<div class="banner">Connecting to the shared database…</div>`;
  if (!SESSION) ['#nav', '#cFunc', '#cShift', '#cDate'].forEach(q => { const e = $(q); if (e) e.style.display = 'none'; }); // first page: sign-in and the clock only
  if (!SESSION) { $('#main').innerHTML = html + (S.mode === 'connecting' ? '' : vLogin()); return; }
  if (SESSION.mustPw) { ['#nav', '#cFunc', '#cShift', '#cDate'].forEach(q => { const e = $(q); if (e) e.style.display = 'none'; }); $('#main').innerHTML = html + vMyPw(); return; }
  if ((view === 'log' || view === 'kpi') && !isAdmin()) view = 'shift';
  const stf = SESSION.role === 'staff'; ['#nav', '#cFunc', '#cShift', '#cDate'].forEach(q => { const e = $(q); if (e) e.style.display = stf ? 'none' : ''; }); if (stf) view = 'me'; else if (view === 'me') { const h = location.hash.slice(1); view = h && h !== 'me' && VIEWS[h] ? h : 'shift'; }
  if (!VIEWS[view]) view = 'shift';
  $('#main').innerHTML = html + VIEWS[view]();
  keepDirty();
  if (focusId) { const el = document.getElementById(focusId); if (el) el.focus(); focusId = null; }
}
const noRoster = f => `<div class="empty">No ${esc(FUNCS[f].name)} roster loaded for ${esc(month())}. <a href="#roster">Upload the monthly roster</a>.</div>`;
const SHN = { A: 'Morning', B: 'Afternoon', C: 'Night' };
const dLabel = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short' }); };

/* ---------- shift log (one record per shift per function; only handover + pending carry to the next shift) ---------- */
const SH_ORDER = ['A', 'B', 'C'];
const SHCODE = { A: 'A6', B: 'B16', C: 'C26' };
function prevOf(date, sh) { const i = SH_ORDER.indexOf(sh); return i ? [date, SH_ORDER[i - 1]] : [addDays(date, -1), 'C']; }
function nextOf(date, sh) { const i = SH_ORDER.indexOf(sh); return i < 2 ? [date, SH_ORDER[i + 1]] : [addDays(date, 1), 'A']; }
const logKey = (date, sh, f) => `${date}-${sh}-${f}`;
const logGet = (date, sh, f) => S.logs[logKey(date, sh, f)] || S.prevLogs[logKey(date, sh, f)] || null;
const logOf = (sh = S.shift, f = S.func) => logGet(S.date, sh, f) || { date: S.date, month: month(), shift: sh, func: f, events: [], notes: '', pending: '', equip: null, equipChk: null, handover: null, takeover: null };
async function saveLog(l) { const { _id, ...rest } = l; rest.month = rest.date.slice(0, 7); const k = logKey(rest.date, rest.shift, rest.func); S.logs[k] = rest; render(); try { await Store.set('shiftlog/' + k, rest); } catch (e) { toast('Not saved: ' + (e.message || e)); } }
function equipOf(sh = S.shift, f = S.func) {
  const l = logOf(sh, f); if (l.equip) return l.equip;
  const me = logKey(S.date, sh, f), all = { ...S.prevLogs, ...S.logs };
  const k = Object.keys(all).filter(x => x.endsWith('-' + f) && x < me && all[x].equip && all[x].equip.length).sort().pop();
  const L = k ? all[k].equip.map(e => ({ item: e.item, status: e.status, remarks: e.remarks || '', carried: true })) : [];
  (EQ_DEF[f] || []).forEach(it => { const sn = it.match(/S\/N (\S+)/)[1]; if (!L.some(e => e.item.includes(sn))) L.push({ item: it, status: 'OK', remarks: '', carried: true }); });
  return L;
}
/* device groups and usual location: a location set by a supervisor is kept with the item and carried forward;
   otherwise it comes from the name used in the past reports (e.g. "Car HZR-3790 (JS110) C7", "Radio 01 HAJJ OFFICE") */
const eqType = it => /radio|ruggear|\bRG\d/i.test(it) ? 'Radios' : /\bcar\b|vehicle|\bvan\b|\bbus\b|\(JS-?\d+\)|[A-Z]{3}[-=]\d{4}/i.test(it) ? 'Vehicles' : 'Other devices';
const eqLocOf = e => { if (e.loc) return e.loc; const it = String(e.item || '');
  let m = it.match(/\)\s*([A-Z0-9 ]{2,})$/i); if (m && eqType(it) === 'Vehicles') return m[1].trim().replace(/^HAJ$/i, 'HAJJ').replace(/^SUP$/i, 'SUPERVISOR');
  m = it.match(/^Radio\s+\d+\s+(.+)$/i); if (m) return m[1].trim();
  m = it.match(/^Radio\s+(.+?)\s+·/i); if (m) return m[1].trim();
  return ''; };
const EQ_LOCS = ['SUPV OFFICE', 'HAJJ OFFICE', 'C7 OFFICE', 'APRON 5 OFFICE', 'HAJJ', 'C7', 'SUPERVISOR', 'BUS', 'LC', 'TRC'];
/* radios issued per function (Forun RugGear, list of 22DEC26) */
const EQ_DEF = {
  FIC: ['Radio FIC SUP · RugGear RG190 · S/N 190SA26D22D00136 · SIM 60001835380', 'Radio FIC · RugGear RG190 · S/N 190SA26D22D00115 · SIM 60001835383', 'Radio FIC · RugGear RG190 · S/N 190SA26D22D00121 · SIM 60001835379', 'Radio FIC · RugGear RG190 · S/N 190SA26D22D00126 · SIM 60001835374'],
  LC: ['Radio LC SUP · RugGear RG360 · S/N 360SA26A20D00241 · SIM 60001835551', 'Radio LC staff · RugGear RG190 · S/N 190SA26D22D00176 · SIM 60001835381', 'Radio LC staff · RugGear RG190 · S/N 190SA26A16D00597 · SIM 60001837929', 'Radio LC staff · RugGear RG190 · S/N 190SA26A16D00960 · SIM 60001835399']
};
const me = () => (SESSION && SESSION.name) || localStorage.getItem('sgs-me') || '';
const setMe = n => { try { if (n) localStorage.setItem('sgs-me', n); } catch (e) {} };
const mobileOf = id => ((S.dir[id] || {}).mobile) || '';
const telLink = id => { const m = mobileOf(id); return m ? ` <a class="tel" href="tel:${esc(m.replace(/[^+\d]/g, ''))}" title="Call ${esc(m)}">☎ ${esc(m)}</a>` : ''; };
const emailOf = id => ((S.dir[id] || {}).email) || (/^1\d{7}$/.test(String(id)) ? String(id) + '@saudiags.com' : '');
const supOf = (sh, f) => (leadOf(sh) || {})[f] || allocOf(sh, f).sup || (((onDuty(f, S.date, sh).find(d => isSup(d.st)) || {}).st) || {}).name || '';
const dmOn = sh => { const o = (leadOf(sh) || {}).DM; if (o) return [{ st: { id: '', name: o }, code: '' }]; return staffOf('DM').length ? onDuty('DM', S.date, sh) : []; };
function supList() {
  const s = new Set(); FL.forEach(f => staffOf(f).filter(isSup).forEach(x => s.add(x.name))); staffOf('DM').forEach(x => s.add(x.name)); if (me()) s.add(me()); return [...s];
}
const stamp = (o) => o ? `${esc(o.by || '-')}${o.at ? ' · ' + esc(o.at) + (/\d:\d\d$/.test(o.at) ? ' LT' : '') : ''}` : '';
const byField = v => SESSION ? ({ k: 'by', type: 'hidden', val: me() }) : ({ k: 'by', label: 'Entered by (supervisor)', req: 1, val: v || me(), list: supList() });

/* delays: one record per flight, LC part + FIC part, each with who entered it */
const delaysFor = sh => S.delays.filter(d => !sh || !d.shift || d.shift === sh).sort((a, b) => SH_ORDER.indexOf(a.shift) - SH_ORDER.indexOf(b.shift) || String(a.flt).localeCompare(String(b.flt)));
const partOf = f => f === 'LC' ? 'lc' : 'fic';
/* delays carried over: a shift also sees the delays logged by the earlier shifts of the same day (A to B to C) */
const delaysCarried = sh => [...(sh === 'A' ? (S.delaysPrevC || []) : []), ...S.delays.filter(d => d.shift && SH_ORDER.indexOf(d.shift) < SH_ORDER.indexOf(sh)).sort((a, b) => SH_ORDER.indexOf(a.shift) - SH_ORDER.indexOf(b.shift) || String(a.flt).localeCompare(String(b.flt)))];
const stampKey = at => { const m = String(at || '').match(/(\d+)\/(\d+)\/(\d+) (\d+):(\d+)/); return m ? m[3] + m[2] + m[1] + m[4] + m[5] : String(at || ''); };
const dlyLast = d => { const ps = ['lc', 'fic'].map(p => d[p] && { p, ...d[p] }).filter(Boolean).sort((a, b) => stampKey(b.at).localeCompare(stampKey(a.at))); return ps[0] || null; };
const dlyLastLine = d => { const x = dlyLast(d); return x ? `<div class="dlu">Last update: <b>${esc(x.by || '-')}</b> (${x.p === 'lc' ? 'LC' : 'FIC'}${x.amd ? ', ' + (x.amd.fix ? 'corrected' : 'amended') : ''}) · ${esc(x.at || '-')}</div>` : ''; };
function partTxt(d, p) {
  const x = d[p]; if (!x) return '';
  return (p === 'lc' ? `${x.code || '-'} · ${x.time || '-'} · ${x.reason || ''}${x.given ? ' · given by ' + x.given : ''}${x.conf ? ' · confirmed by ' + x.conf : ''} · MVT ${x.mvt ? 'sent' : 'not sent'}`
    : `FIDS ${x.code || '-'} · ${x.time || '-'} · ${x.text || ''}${x.inf ? ' · given by ' + x.inf : ''} · ${x.chg ? 'chargeable on SGS' + ((x.chgC || []).length ? ' (code ' + x.chgC.join(', ') + ')' : '') : 'not chargeable on SGS'}${x.atd ? ' · ATD ' + x.atd + 'z' : ''}`) + (x.amd ? ' · ' + amdLine(x, p) : '');
}
function partCell(d, p) {
  const x = d[p]; if (!x) return `<span class="tag am">${p === 'lc' ? 'LC' : 'FIC'} part missing</span>`;
  const tick = p === 'lc' ? `<span class="tag ${x.mvt ? 'ok' : 'bad'}">MVT ${x.mvt ? '✓' : '✗'}</span>` : `<span class="tag ${x.chg ? 'bad' : 'ok'}">${x.chg ? 'Chargeable SGS' : 'Not SGS'}</span>`;
  return `<span title="${esc(String(x.code || '').split('//').map(iataTxt).filter(Boolean).join(' | '))}">${esc(p === 'lc' ? `${x.code} · ${x.time} · ${x.reason}` : `FIDS ${x.code} · ${x.time} · ${x.text}`)}</span> ${tick}${p === 'lc' && (x.given || x.conf) ? `<div class="sm">Given by ${esc(x.given || '-')} · confirmed by ${esc(x.conf || '-')}</div>` : ''}${x.amd ? `<div class="sm"><span class="tag am">${esc(x.amd.fix ? 'Corrected' : 'Amended' + (x.hist.length > 1 ? ' ×' + x.hist.length : ''))}</span> ${esc(amdLine(x, p).replace(/^(Amended|Corrected)( ×\d+)? · /, ''))}</div>` : ''}<div class="by">✎ ${stamp(x)}</div>`;
}
/* delay amendments: each part keeps its earlier versions in hist[]; amd = { inf (who informed us), note, fix (typing correction), chg (fields changed) } */
const dlyInfList = d => [...new Set([...(d && d.lc && d.lc.given ? [d.lc.given] : []), ...dmOn(d ? d.shift : S.shift).map(x => 'TRC DM ' + x.st.name), 'Airline station manager', 'Airline OCC', 'Apron control', 'Ramp supervisor', 'FIC', 'Load Control'])];
const amdShort = (x, p) => x ? `${x.code || '-'} · ${x.time || '-'} · ${(p === 'lc' ? x.reason : x.text) || ''}` : '';
const amdLine = (x, p) => { if (!x || !x.amd) return ''; const pr = (x.hist || [])[x.hist.length - 1]; return `${x.amd.fix ? 'Corrected' : 'Amended'}${x.hist.length > 1 ? ' ×' + x.hist.length : ''}${x.amd.inf ? ' · informed by ' + x.amd.inf : ''}${x.amd.note ? ' · ' + x.amd.note : ''}${pr ? ' · was ' + amdShort(pr, p) : ''}`; };
function amdHist(p) {
  const h = p.hist || []; if (!h.length) return '';
  const pp = p.text != null ? 'fic' : 'lc';
  return `<div class="sm" style="margin:6px 0"><b>Earlier versions</b>${h.map((x, i) => `<div class="mut">${i + 1}. ${esc(amdShort(x, pp))} · ✎ ${stamp(x)}${x.amd && x.amd.inf ? ' · informed by ' + esc(x.amd.inf) : ''}</div>`).join('')}</div>`;
}
function delayDlg(id) {
  const f = S.func, d = id ? (S.delays.find(x => x._id === id) || (S.delaysPrevC || []).find(x => x._id === id)) : null, mine = partOf(f), oth = partOf(f === 'LC' ? 'FIC' : 'LC'), p = (d && d[mine]) || {};
  const flts = ((S.dfs && S.dfs.flights) || []).map(fName);
  const fields = [];
  if (!d) fields.push({ k: 'flt', label: 'Flight', req: 1, list: flts, ph: 'e.g. QR1189' });
  if (f === 'LC') fields.push({ k: 'code', label: 'IATA delay code(s), several joined with //', req: 1, val: p.code, ph: '93//89', list: iataList() }, { k: 'time', label: 'Delay time', req: 1, val: p.time, ph: '0035//0010' }, { k: 'reason', label: 'Reason', req: 1, val: p.reason, ph: 'LATE ARR // ATC' },
    { k: 'given', label: 'Delay given by (airline)', req: 1, val: p.given, ph: 'e.g. QR station manager' }, { k: 'conf', label: 'Confirmed by (SGS)', req: 1, val: p.conf, list: dmOn(d ? d.shift : S.shift).map(x => 'TRC DM ' + x.st.name), ph: 'e.g. TRC DM Ahmed' }, { k: 'mvt', label: 'MVT sent with this delay', type: 'check', val: p.mvt });
  else fields.push({ k: 'code', label: 'Final IATA delay code in FIDS', req: 1, val: p.code, ph: '93', list: iataList() }, { k: 'time', label: 'Delay time', req: 1, val: p.time }, { k: 'text', label: 'FIDS text', req: 1, type: 'textarea', val: p.text }, { k: 'inf', label: 'Final code given by', req: 1, val: p.inf, list: ['LC supervisor', 'Airline station', 'TRC DM', 'Airport ops (AOCC)'], ph: 'e.g. LC supervisor, QR station' }, { k: 'chg', label: 'Chargeable on SGS', type: 'check', val: p.chg }, { k: 'chgC', label: 'If more than one code: which codes are SGS\'s (only when chargeable)', val: (p.chgC || []).join(', '), ph: 'e.g. 32' }, { k: 'atd', label: 'Actual departure (ATD), HHMM UTC (optional)', val: p.atd, ph: 'e.g. 1842' });
  const amend = !!(d && d[mine]);
  if (amend) fields.push({ k: 'amdBy', label: 'Change informed by (who told us)', val: '', list: dlyInfList(d), ph: 'e.g. QR station manager, TRC DM, apron control' }, { k: 'amdNote', label: 'Comment on the change', type: 'textarea', val: '', ph: 'e.g. ETD revised, new delay time 0045' }, { k: 'amdFix', label: 'Only correcting my own typing (no new information)', type: 'check', val: false });
  fields.push(byField(p.by));
  const pre0 = d ? `<p class="sm" style="margin:0"><b>${esc(d.flt)}</b> · shift ${esc(d.shift)}</p><div class="al" style="margin:6px 0"><span class="dot ${d[oth] ? 'g' : ''}"></span><div class="sm"><b>${oth === 'lc' ? 'LC' : 'FIC'} part:</b> ${d[oth] ? esc(partTxt(d, oth)) + `<div class="mut">✎ ${stamp(d[oth])}</div>` : 'not entered yet'}</div></div>` : `<p class="mut sm" style="margin:0">Enter the ${f} part. If ${f === 'LC' ? 'FIC' : 'LC'} already logged this flight, your part is added to the same record.</p>`;
  const pre = pre0 + (amend ? amdHist(p) + `<p class="sm" style="margin:6px 0 0">Change what is new below. The earlier version is kept in the record and in the report, with who informed you.</p>` : '');
  fDlg(`${amend ? 'Amend delay' : d ? 'Delay' : 'Add delay'} · ${f} part`, fields, async v => {
    { const er = dlyCheck(v.code, v.time); if (er) throw new Error(er); }
    v.code = v.code.split('//').map(c => iataNum(c) || c.trim()).join('//');
    if (f !== 'LC') { v.atd = (v.atd || '').replace(/\D/g, ''); if (v.atd && !/^([01]\d|2[0-3])[0-5]\d$/.test(v.atd)) throw new Error('ATD: write the time as HHMM UTC, e.g. 1842');
      const codes = v.code.split('//').map(c => c.trim()); v.chgC = !v.chg ? [] : String(v.chgC || '').split(/[\s,;\/]+/).filter(Boolean).map(c => iataNum(c) || c.trim());
      const bad = v.chgC.filter(c => !codes.includes(c)); if (bad.length) throw new Error('SGS codes must be among the delay codes (' + codes.join(', ') + '): ' + bad.join(', ')); }
    const { amdBy, amdNote, amdFix } = v; delete v.amdBy; delete v.amdNote; delete v.amdFix;
    let hist = null, amd = null;
    if (amend) {
      const keys = f === 'LC' ? ['code', 'time', 'reason', 'given', 'conf', 'mvt'] : ['code', 'time', 'text', 'inf', 'chg', 'chgC', 'atd'];
      const changed = keys.filter(k => String(p[k] == null ? '' : p[k]) !== String(v[k] == null ? '' : v[k]));
      if (!changed.length && !amdNote) throw new Error('nothing changed');
      if (!amdFix && !amdBy) throw new Error('enter who informed you of the change, or tick "Only correcting my own typing"');
      const { hist: h0, ...prev } = p; hist = [...(h0 || []), prev];
      amd = { inf: amdFix ? '' : amdBy, note: amdNote || '', fix: !!amdFix, chg: changed };
    }
    setMe(v.by); const part = { ...v, at: nowStamp() }; delete part.flt;
    if (amend) { part.hist = hist; part.amd = amd; }
    let doc = d; if (!doc) { const fl = v.flt.toUpperCase().replace(/\s+/g, ''); doc = S.delays.find(x => x.flt === fl) || { date: S.date, month: month(), shift: S.shift, flt: fl }; }
    const { _id, ...rest } = doc; const nid = _id || uid(); await Store.set('delay/' + nid, { ...rest, [mine]: part }); toast(amend ? 'Delay amended' : 'Delay saved');
  }, { pre, ok: amend ? 'Save amendment' : 'Save', del: d && d[mine] ? async () => { const { _id, ...rest } = d; delete rest[mine]; if (rest[oth]) await Store.set('delay/' + _id, rest); else await Store.del('delay/' + _id); } : null });
}

/* generic dialog: fields [{k,label,req,val,type,list,opts,ph}] */
function fDlg(title, fields, onSave, o = {}) {
  const inp = x => {
    const id = 'x-' + x.k, req = x.req ? 'required' : '', ph = x.ph ? `placeholder="${esc(x.ph)}"` : '';
    if (x.type === 'textarea') return `<textarea id="${id}" ${req} ${ph}>${esc(x.val || '')}</textarea>`;
    if (x.type === 'check') return `<label class="ck"><input type="checkbox" id="${id}" ${x.val ? 'checked' : ''}> ${esc(x.label)}</label>`;
    if (x.type === 'select') return `<select id="${id}" ${req}>${x.opts.map(op => { const [v, t] = Array.isArray(op) ? op : [op, op]; return `<option value="${esc(v)}" ${String(v) === String(x.val || '') ? 'selected' : ''}>${esc(t)}</option>`; }).join('')}</select>`;
    return `<input id="${id}" type="${x.type || 'text'}" ${req} ${ph} value="${esc(x.val || '')}" ${x.list ? `list="${id}-l"` : ''}>${x.list ? `<datalist id="${id}-l">${x.list.map(l => (Array.isArray(l) ? `<option value="${esc(l[0])}">${esc(l[1])}</option>` : `<option value="${esc(l)}">`)).join('')}</datalist>` : ''}`;
  };
  openDlg(`<h3 style="margin:0">${esc(title)}</h3>${o.pre || ''}<div class="fg1">${fields.map(x => x.type === 'hidden' ? `<input type="hidden" id="x-${x.k}" value="${esc(x.val || '')}">` : x.type === 'check' ? `<div class="f">${inp(x)}</div>` : `<div class="f"><label for="x-${x.k}">${esc(x.label)}</label>${inp(x)}</div>`).join('')}</div>
   <div class="row dlgact" style="justify-content:flex-end">${o.del ? `<button type="button" class="ghost" id="dDel" style="margin-inline-end:auto;color:var(--red)">${esc(o.delLbl || 'Remove my part')}</button>` : ''}<button type="button" class="ghost" id="dCancel">Cancel</button><button class="p">${esc(o.ok || 'Save')}</button></div>`,
    () => onSave(Object.fromEntries(fields.map(x => [x.k, x.type === 'check' ? $('#x-' + x.k).checked : $('#x-' + x.k).value.trim()]))));
  if (o.del) $('#dDel').onclick = async () => { await o.del(); $('#dlg').close(); };
}
/* Next-shift supervisor keeps (extends) a staff member of the previous shift: overtime request + justification, and the person joins this shift's team */
function keepPrevDlg() {
  const f = S.func, sh = S.shift, i = SH_ORDER.indexOf(sh), psh = SH_ORDER[(i + 2) % 3], pdate = sh === 'A' ? addDays(S.date, -1) : S.date;
  const prev = onDuty(f, pdate, psh).filter(d => !(d.att && ABSENT.has(d.att.status))).map(d => d.st);
  if (!prev.length) { toast(`Nobody found on shift ${psh} of ${dLabel(pdate)}`); return; }
  const ends = { A: '16:00', B: '00:00', C: '08:00' };
  fDlg(`Keep staff from previous shift · ${FUNCS[f].name}`, [{ k: 'sid', label: `Staff from shift ${psh} · ${dLabel(pdate)}`, req: 1, type: 'select', opts: [['', 'Choose…'], ...prev.map(s => [s.id, `${s.name} · ${codeFor(f, s, pdate) || '-'}`])] },
    { k: 'from', label: 'Extended from (end of their shift)', req: 1, type: 'time', val: ends[psh] }, { k: 'to', label: 'Until', req: 1, type: 'time' }, { k: 'flight', label: 'Flight(s) or task covered', ph: 'e.g. QR1189, SITA' },
    { k: 'reason', label: 'Reason', type: 'select', opts: ['Staff shortage (no show / sick)', 'Flight delay', 'Late loadsheet / changes', 'Peak / Umrah load', 'Irregular ops (diversion, airport hold)', 'Other'] },
    { k: 'just', label: 'Justification: why this person was kept', req: 1, type: 'textarea', ph: 'e.g. 2 no-shows on shift B, kept to cover TK and QR until 18:00' }, byField()], async v => {
    if (v.just.length < 10) throw new Error('Write a short justification (at least a few words)');
    const st = prev.find(x => x.id === v.sid); const [h1, m1] = v.from.split(':').map(Number), [h2, m2] = v.to.split(':').map(Number); let mins = (h2 * 60 + m2) - (h1 * 60 + m1); if (mins < 0) mins += 1440; setMe(v.by);
    await Store.set('ot/' + uid(), { date: S.date, month: month(), shift: sh, func: f, staffId: st.id, name: st.name, prn: st.id, duty: codeFor(f, st, pdate) || '-', from: v.from, to: v.to, mins, flight: v.flight.toUpperCase(), reason: v.reason + ' · kept from shift ' + psh + ': ' + v.just, just: v.just, kept: { shift: psh, date: pdate }, sup: v.by, status: 'Pending', at: nowStamp() });
    const al = structuredClone(allocOf(sh, f)); al.extra = [...new Set([...(al.extra || []), st.id])]; saveAlloc(al);
    toast(`${st.name} kept on shift ${sh}: overtime request saved (pending approval)`);
  }, { ok: 'Keep and request overtime' });
}
function otDlg() {
  const f = S.func, duty = onDuty(f, S.date, S.shift).map(d => d.st.id), st = staffOf(f).slice().sort((a, b) => duty.includes(b.id) - duty.includes(a.id) || a.name.localeCompare(b.name));
  fDlg(`Overtime · ${FUNCS[f].name} · shift ${S.shift}`, [{ k: 'sid', label: 'Staff', req: 1, type: 'select', opts: [['', 'Choose…'], ...st.map(s => [s.id, `${s.name} · ${codeFor(f, s, S.date) || '-'}`])] }, { k: 'from', label: 'From', req: 1, type: 'time' }, { k: 'to', label: 'To', req: 1, type: 'time' }, { k: 'flight', label: 'Flight (if any)', ph: 'e.g. QR1189' },
    { k: 'reason', label: 'Reason', type: 'select', opts: ['Flight delay', 'Late loadsheet / changes', 'Staff shortage (no show / sick)', 'Extension to cover next shift', 'Rest day cancelled', 'Irregular ops (diversion, airport hold)', 'Other'] }, byField()], async v => {
    const s = staffOf(f).find(x => x.id === v.sid); const [h1, m1] = v.from.split(':').map(Number), [h2, m2] = v.to.split(':').map(Number); let mins = (h2 * 60 + m2) - (h1 * 60 + m1); if (mins < 0) mins += 1440; setMe(v.by);
    await Store.set('ot/' + uid(), { date: S.date, month: month(), shift: S.shift, func: f, staffId: s.id, name: s.name, prn: s.id, duty: codeFor(f, s, S.date) || '-', from: v.from, to: v.to, mins, flight: v.flight.toUpperCase(), reason: v.reason, sup: v.by, status: 'Pending', at: nowStamp() }); toast('Overtime added');
  }, { ok: 'Add overtime' });
}
async function setAtt(id, status, remarks, xtra) {
  const f = S.func, s = staffOf(f).find(x => x.id === id), cur = S.att.find(a => a.staffId === id && a.date === S.date);
  if (!status) { if (cur) await Store.del('att/' + cur._id); return; }
  const by = me() || supOf(S.shift, f);
  await Store.set('att/' + (cur ? cur._id : uid()), { date: S.date, month: month(), shift: S.shift, func: f, staffId: s.id, name: s.name, prn: s.id, duty: codeFor(f, s, S.date) || '-', status, remarks: remarks != null ? remarks : (cur ? cur.remarks : ''), ...(xtra || {}), by, at: nowStamp() });
  toast('Attendance saved');
}
function attDlg() {
  const f = S.func;
  fDlg(`Attendance · ${FUNCS[f].name}`, [{ k: 'sid', label: 'Staff', req: 1, type: 'select', opts: [['', 'Choose…'], ...staffOf(f).map(s => [s.id, `${s.name} · ${codeFor(f, s, S.date) || '-'}`])] }, { k: 'status', label: 'Status', type: 'select', opts: ATT }, { k: 'remarks', label: 'Remarks', ph: 'e.g. called at 06:40, no answer' }, byField()],
    async v => { setMe(v.by); setTimeout(() => attGate(v.sid, v.status, v.remarks), 50); }, { ok: 'Add record' });
}
function meDlg() {
  fDlg('Who is using this device?', [{ k: 'n', label: 'Your name (supervisor)', req: 1, val: me(), list: supList() }], async v => { setMe(v.n); render(); }, { pre: '<p class="mut sm" style="margin:0">Your name is filled in on everything you enter, and you can change it on each entry.</p>' });
}

/* 1. My shift: the supervisor's guided page */
function vShift() {
  const f = S.func, sh = S.shift, L = logOf(sh, f), [pd, ps] = prevOf(S.date, sh), P = logGet(pd, ps, f);
  const duty = onDuty(f, S.date, sh), al = allocOf(sh, f), fl = shiftFlights(sh);
  const extra = (al.extra || []).map(id => staffOf(f).find(s => s.id === id)).filter(Boolean);
  const unalloc = fl.filter(x => !(al.assign[fKey(x)] || []).length);
  const dl = delaysFor(sh), need = dl.filter(d => !d[partOf(f)]);
  const ot = S.ot.filter(o => o.func === f && (o.shift || sh) === sh), aud = S.audits.filter(a => a.shift === sh), eq = equipOf(sh, f);
  const posSet = Object.keys(al.duty || {}).length;
  const steps = [
    ['take', 'Take over and staff briefing', !!(L.takeover && L.brief && hoAckOpen(P, L) === 0)],
    ['team', f === 'LC' ? 'Team and flight allocation' : 'Team and FIC positions', f === 'LC' ? fl.length > 0 && !unalloc.length : posSet > 0],
    ['dly', 'Delays', !need.length],
    ['ev', 'Shift events', (L.events || []).some(e => !/^all ops normal$/i.test(String(e.t || '').trim()))],
    ...(f === 'LC' ? [['aud', 'Shift audit', aud.length > 0]] : []),
    ['eq', 'Devices and vehicles', !!L.equipChk],
    ['ho', 'Hand over', !!(L.handover && L.handover.done)],
    ...(f === 'FIC' ? [['rep', 'Aircraft repositions', null, reposFor(sh).length]] : [])];
  steps.splice(steps.findIndex(s => s[0] === (f === 'LC' ? 'aud' : 'eq')), 0, ['ot', 'Overtime and attendance', !!(ot.length || S.att.some(a => a.func === f && (a.shift || sh) === sh) || L.otSkip)]);
  const req = steps.filter(s => s[2] !== null), done = req.filter(s => s[2]).length;
  const OPTH = { ev: 'Nothing added = all ops normal', ot: 'Everyone present, no overtime unless you add it', aud: 'One audit per shift', eq: 'All OK, carried over from the last shift. Change only what is faulty.', rep: 'Only when an aircraft is moved' };
  const card = (i, s, body, tools = '') => `<section class="step ${s[2] ? 'done' : ''} ${s[2] === null ? 'opt' : ''}" id="st-${s[0]}"><h2><span class="num">${s[2] ? '✓' : s[2] === null ? '+' : i + 1}</span>${esc(s[1])}${s[2] === null ? '<small>only when needed</small>' : ''}<span class="r">${tools}</span></h2>${body}</section>`;
  const who = [['LC supervisor', supTxt(sh, 'LC')], ['FIC supervisor', supTxt(sh, 'FIC')], ['TRC duty manager', dmOn(sh).map(d => d.st.name).join(' / ')]];
  const prevLbl = `${SHN[ps]} ${ps}${pd !== S.date ? ' (' + dLabel(pd) + ')' : ''}`;
  const B = {};
  B.take = `${P ? `<div class="hand"><div><b>Handover notes</b><p>${esc(P.notes || '-').replace(/\n/g, '<br>')}</p></div><div><b>Pending for this shift</b><p>${esc(P.pending || '-').replace(/\n/g, '<br>')}</p></div></div>
    <p class="mut sm">${P.handover && P.handover.done ? `Handed over by ${stamp(P.handover)}` : 'The previous shift has not ticked handover yet.'}${(P.equip || []).filter(e => !/^OK$/i.test(e.status)).length ? ' · Not OK: ' + esc(P.equip.filter(e => !/^OK$/i.test(e.status)).map(e => e.item + ' ' + e.status).join(', ')) : ''}</p>`
    : `<p class="mut">Nothing was handed over from ${esc(prevLbl)}.</p>`}
    ${hoAckHtml(P, L)}
    ${L.takeover ? `${(L.takeHist || []).map(t => `<p class="sm mut" style="margin:0">Earlier take-over: ${stamp(t)}</p>`).join('')}<p class="okline">✓ Taken over by ${stamp(L.takeover)} <button class="sm linkb" data-act="toUndo">undo</button> <button class="sm linkb" data-act="toAgain">Supervisor changed? Take over again</button></p>` : `<button class="p" data-act="takeover">I have taken over from ${esc(prevLbl)}</button>`}
    ${brShiftNote()}
    ${L.takeover ? (L.brief ? `<p class="okline">✓ Shift briefing given to staff · ${stamp(L.brief)} <button class="sm linkb" data-act="brief">undo</button></p>` : `<div class="row" style="margin-top:8px"><button class="p" data-act="brief">Shift briefing given to staff</button><span class="sm mut">Brief the team at the start: safety, today's flights and changes, special loads, staffing.</span></div>`) : ''}`;
  const lic = []; if (f === 'LC') fl.forEach(x => (al.assign[fKey(x)] || []).forEach(a => { const ts = trnStatus(a.id, x.al); if (ts === 'exp' || ts === 'none') lic.push(`${sn(a.id)} on ${fName(x)}`); }));
  B.team = staffOf(f).length ? `<div class="scroll"><table class="stack team"><thead><tr><th>Staff</th><th>Code</th><th>${f === 'LC' ? 'Flights' : 'Position'}</th><th>Attendance</th></tr></thead><tbody>${[...duty.map(d => ({ st: d.st, code: d.code })), ...extra.map(st => ({ st, code: 'EXT' }))].map(d => {
      const a = S.att.find(x => x.staffId === d.st.id && x.date === S.date), n = fl.filter(x => (al.assign[fKey(x)] || []).some(y => y.id === d.st.id)).length;
      return `<tr><td><b>${esc(sn(d.st.id))}</b> <span class="mut sm">${esc(d.st.name)}</span>${al.sup === d.st.name ? ' <span class="tag ok">Supervisor</span>' : ''}<span class="sm">${telLink(d.st.id)}</span>${f === 'LC' ? trnLine(d.st.id) : ''}</td><td><span class="tag">${esc(d.code)}</span></td>
       <td>${f === 'LC' ? `${n}${(al.duty || {})[d.st.id] ? ' · ' + esc(al.duty[d.st.id]) : ''}` : `<select id="po-${esc(d.st.id)}" data-act="duty" data-id="${esc(d.st.id)}" aria-label="Position for ${esc(d.st.name)}" style="min-height:36px;font-size:14px;padding:4px 8px"><option value="">-</option>${FUNCS.FIC.duties.map(x => `<option ${posList((al.duty || {})[d.st.id])[0] === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>${posMultiBtn(al, d.st)}`}</td>
       <td><select id="at-${esc(d.st.id)}" data-act="attSet" data-id="${esc(d.st.id)}" aria-label="Attendance for ${esc(d.st.name)}" class="${a ? (ABSENT.has(a.status) ? 'selbad' : 'selam') : ''}" style="min-height:36px;font-size:14px;padding:4px 8px"><option value="">Present</option>${ATT.map(x => `<option ${a && a.status === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></td></tr>`; }).join('') || '<tr><td colspan="4" class="mut">Nobody rostered on this shift.</td></tr>'}</tbody></table></div>
    <div class="row" style="margin-top:10px">${f === 'LC' ? `<a href="#flights"><button class="p">Allocate flights</button></a><span class="sm ${unalloc.length ? 'warnt' : 'mut'}">${fl.length ? (unalloc.length ? `${unalloc.length} of ${fl.length} flights not allocated` : `All ${fl.length} flights allocated`) : 'No DFS flights for this shift yet'}</span>` : `<span class="mut sm">Positions as on the FIC form: SITA, RADIO, FLYNAS and O.C.C.</span>`}
      <select id="supSel" data-act="sup" aria-label="Shift supervisor" style="width:auto;min-height:40px;margin-inline-start:auto"><option value="">Shift supervisor…</option>${[...duty.map(d => d.st), ...extra].map(st => `<option ${al.sup === st.name ? 'selected' : ''}>${esc(st.name)}</option>`).join('')}</select></div>
    ${lic.length ? `<div class="al"><span class="dot r"></span><div class="sm">Training record check: ${esc(lic.join(', '))}</div></div>` : ''}` : noRoster(f);
  const dCar = delaysCarried(sh);
  const dRow = (d, car) => `<tr class="${car ? 'carried' : !d[partOf(f)] ? 'needme' : ''}"><td><b>${esc(d.flt)}</b>${car ? `<div><span class="tag cshift">from ${esc(SHN[d.shift] || '')} ${esc(d.shift)}${d.date && d.date !== S.date ? ' · ' + esc(dLabel(d.date)) : ''}</span></div>` : ''}${dlyLastLine(d)}</td><td>${partCell(d, 'lc')}</td><td>${partCell(d, 'fic')}</td><td><button class="sm ${!car && !d[partOf(f)] ? 'p' : 'ghost'}" data-act="dly" data-id="${esc(d._id)}">${d[partOf(f)] ? 'Amend' : 'Add ' + f + ' part'}</button></td></tr>`;
  B.dly = `${dl.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Flight</th><th>LC part</th><th>FIC part</th><th></th></tr></thead><tbody>${dl.map(d => dRow(d, false)).join('')}</tbody></table></div>` : '<p class="mut">No delays logged for this shift.</p>'}
    ${dCar.length ? `<h3 class="carh">Carried over from earlier shifts${sh === 'A' ? ' (incl. last night C)' : ' today'} <small class="mut">${dCar.length}</small></h3><div class="scroll"><table class="stack"><thead><tr><th>Flight</th><th>LC part</th><th>FIC part</th><th></th></tr></thead><tbody>${dCar.map(d => dRow(d, true)).join('')}</tbody></table></div><p class="mut sm" style="margin:4px 0 0">Read them at take over. Press Amend if the delay changes during your shift: it stays under the shift that logged it, and your name and time show as the last update.</p>` : ''}
    <details class="mut sm" style="margin:6px 0 0"><summary>ⓘ How delays work</summary>LC enters who gave the delay, who confirmed it from SGS and whether the MVT was sent. FIC enters the final FIDS code and text and whether it is chargeable on SGS. Both parts sit on the same record. When the airline or anyone changes the delay, press Amend and enter who informed you: the earlier version stays in the record.</details>`;
  if (f === 'FIC') B.rep = repoBody(sh);
  B.ev = `${(L.events || []).length ? L.events.map((e, i) => `<div class="ev"><div>${esc(e.t).replace(/\n/g, '<br>')}<div class="by">✎ ${stamp(e)}${e.edBy ? ` · edited by ${esc(e.edBy)}${e.edAt ? ' · ' + esc(e.edAt) : ''}` : ''}</div></div><button class="sm ghost" data-act="evEdit" data-i="${i}" aria-label="Edit event" title="Edit">✎</button><button class="sm ghost" data-act="evDel" data-i="${i}" aria-label="Remove event">×</button></div>`).join('') : '<p class="mut">No events yet.</p>'}`;
  B.ot = `${L.otSkip && !ot.length ? `<p class="okline">✓ No overtime and everyone present · ${stamp(L.otSkip)} <button class="sm linkb" data-act="otSkip">undo</button></p>` : ''}<div class="grid g2" style="margin:0"><div><h3>Overtime <small class="mut">${ot.length}</small></h3>${ot.length ? ot.map(o => `<div class="ev"><div><b>${esc(o.name)}</b> ${esc(o.from)}–${esc(o.to)} (${(o.mins / 60).toFixed(1)} h)<div class="sm">${esc([o.flight, o.reason].filter(Boolean).join(' · '))}</div><div class="by">✎ ${esc(o.sup)} · ${esc(o.status)}</div></div><button class="sm ghost" data-act="otDel" data-id="${esc(o._id)}" aria-label="Remove">×</button></div>`).join('') : '<p class="mut">None.</p>'}</div>
    <div><h3>Attendance <small class="mut">${S.att.filter(a => a.func === f).length} today</small></h3>${S.att.filter(a => a.func === f).map(a => `<div class="ev"><div><b>${esc(a.name)}</b> <span class="tag ${ABSENT.has(a.status) ? 'bad' : 'am'}">${esc(a.status)}</span> <span class="mut sm">${esc(a.duty)}</span>${a.remarks ? `<div class="sm">${esc(a.remarks)}</div>` : ''}<div class="by">✎ ${stamp(a)}</div></div><button class="sm ghost" data-act="attDel" data-id="${esc(a._id)}" aria-label="Remove">×</button></div>`).join('') || '<p class="mut">All present.</p>'}</div></div>`;
  B.aud = aud.length ? aud.map(a => `<p class="okline">✓ ${esc(a.name)} on ${esc(a.flight)} · ${Object.values(a.items).filter(i => i.r === 'Finding').length} finding(s) · by ${esc(a.sup)}${a.edBy ? ` · edited by ${esc(a.edBy)}` : ''} <button class="sm linkb" data-act="auEdit" data-id="${esc(a._id)}">✎ Edit</button></p>`).join('') : `<p class="mut">One audit per shift: pick one agent and one of their flights.</p><a href="#audit"><button class="p">Start shift audit</button></a>`;
  B.eq = `${eq.length ? `<datalist id="eqLocL">${[...new Set([...EQ_LOCS, ...eq.map(eqLocOf).filter(Boolean)])].map(x => `<option value="${esc(x)}">`).join('')}</datalist>${['Radios', 'Vehicles', 'Other devices'].map(g => { const rows = eq.map((e, i) => ({ e, i })).filter(({ e }) => eqType(e.item) === g); return rows.length ? `<h3 class="eqg">${g === 'Radios' ? '📻' : g === 'Vehicles' ? '🚗' : '🔧'} ${esc(g)} <small class="mut">${rows.length}</small></h3><div class="scroll"><table class="stack eqt"><thead><tr><th>Item</th><th>Location</th><th>Status</th><th>Remarks</th><th></th></tr></thead><tbody>${rows.map(({ e, i }) => `<tr><td>${esc(e.item)}</td><td><input id="eql-${i}" data-act="eqLoc" data-i="${i}" list="eqLocL" value="${esc(eqLocOf(e))}" aria-label="Location of ${esc(e.item)}" placeholder="Location" style="min-height:36px;font-size:14px;padding:4px 8px;max-width:160px"></td><td><select id="eqs-${i}" data-act="eqStat" data-i="${i}" aria-label="Status of ${esc(e.item)}" class="${/^OK$/i.test(e.status) ? '' : 'selbad'}" style="min-height:36px;font-size:14px;padding:4px 8px">${['OK', 'U/S', 'Missing', 'Damaged', 'With maintenance'].map(x => `<option ${e.status === x ? 'selected' : ''}>${x}</option>`).join('')}${['OK', 'U/S', 'Missing', 'Damaged', 'With maintenance'].includes(e.status) ? '' : `<option selected>${esc(e.status)}</option>`}</select></td><td><input id="eqr-${i}" data-act="eqRem" data-i="${i}" value="${esc(e.remarks || '')}" placeholder="Remarks (optional)" aria-label="Remarks for ${esc(e.item)}" style="min-height:36px;font-size:14px;padding:4px 8px"></td><td><button class="sm ghost" data-act="eqDel" data-i="${i}" aria-label="Remove item">×</button></td></tr>`).join('')}</tbody></table></div>` : ''; }).join('')}` : '<p class="mut">No items yet. Add the cars, radios and devices this shift is responsible for.</p>'}
    ${eq.some(e => e.carried) ? '<p class="mut sm">Carried over from the last shift with the same status. Change only what is faulty, then confirm.</p>' : ''}
    <div class="row" style="margin-top:8px">${L.equipChk ? `<span class="okline">✓ Checked by ${stamp(L.equipChk)}</span>` : `<button class="p" data-act="eqChk" ${eq.length ? '' : 'disabled'}>Confirm devices and vehicles checked</button>`}</div>`;
  const [nd, ns] = nextOf(S.date, sh);
  B.ho = `<div class="grid g2" style="margin:0"><div class="f"><label for="hoN">Handover notes for ${esc(SHN[ns])} ${esc(ns)}</label><textarea id="hoN" data-act="logf" data-f="notes" placeholder="Aircraft on ground, diversions, open issues">${esc(L.notes || '')}</textarea></div>
    <div class="f"><label for="hoP">Pending items</label><textarea id="hoP" data-act="logf" data-f="pending" placeholder="What the next shift must follow up">${esc(L.pending || '')}</textarea></div></div>
    <div class="row" style="margin:0 0 8px"><button class="sm ghost" data-act="hoSuggest" title="Adds open delays, faulty devices and unallocated flights to the notes">+ Suggested lines</button><details class="mut sm"><summary>ⓘ</summary>Only these two boxes go to the next shift. Everything else stays in this shift's record.</details></div>
    ${L.handover && L.handover.done ? `<div class="row"><span class="okline">✓ Checked and handed over by ${stamp(L.handover)}</span><button class="sm ghost" data-act="hoUndo">Undo</button></div>` : `<button class="p" data-act="stHandover">Shift checked and handed over</button>`}`;
  const tools = { dly: '<button class="sm p" data-act="dly">Add delay</button>', rep: '<button class="sm p" data-act="repo">Add reposition</button>', ev: '<button class="sm p" data-act="addEv">Add event</button>', ot: (L.otSkip || ot.length ? '' : '<button class="sm ghost" data-act="otSkip" title="No overtime and everyone present this shift">None this shift</button>') + '<button class="sm ghost" data-act="addAtt">Attendance</button><button class="sm ghost" data-act="keepPrev">Keep staff from previous shift</button><button class="sm p" data-act="addOT">Add overtime</button>', eq: '<button class="sm ghost" data-act="eqAdd">Add item</button>' };
  const due = isAdmin() && S.trn ? trnDue(30) : [], dEx = due.filter(x => x.n < 0).length;
  const adminBar = due.length ? `<div class="banner" style="margin-bottom:12px">⏰ Admin reminder: ${dEx} licence/DG item${dEx === 1 ? '' : 's'} expired and ${due.length - dEx} due within 30 days. <a href="#kpi" data-act="kpiTab" data-k="due">Open admin analytics</a></div>` : '';
  return adminBar + `<section class="hero"><div><p>${esc(FUNCS[f].name)} · ${esc(dLabel(S.date))} · ${esc(SHCODE[sh])}</p><h1>${SHN[sh]} shift ${esc(sh)}</h1>
     ${quoteHtml()}<p>You: <b>${esc(me() || 'not set')}</b> ${SESSION ? '' : `<button class="sm linkb" data-act="meSet">${me() ? 'change' : 'set your name'}</button>`}</p>${L.takeover && !L.brief ? `<p class="sm" style="margin:4px 0 0"><span class="tag bad">Reminder</span> Give the shift briefing to staff</p>` : ''}${f === 'LC' && !aud.length && L.takeover ? `<p class="sm" style="margin:4px 0 0"><span class="tag bad">Reminder</span> LC shift audit not done yet · <a href="#audit" style="color:inherit">start it</a></p>` : ''}</div>
    <div class="with"><b>With you this shift <button class="sm ghost" data-act="lead" style="min-height:28px;padding:2px 8px;margin-inline-start:6px" title="Change the supervisor or TRC duty manager, or add a second supervisor">Change</button></b>${leadOf(sh) && leadOf(sh).why ? `<div class="sm" style="opacity:.85">Changed: ${esc(leadOf(sh).why)} · ${esc(leadOf(sh).by || '')}</div>` : ''}${who.map(w => `<div><span>${esc(w[0])}</span>${esc(w[1] || '-')}</div>`).join('')}</div></section>
   <nav class="jump" aria-label="Steps"><span class="jcount" role="progressbar" aria-valuemin="0" aria-valuemax="${req.length}" aria-valuenow="${done}">${done}/${req.length}</span>${steps.map((s, i) => `<a href="#shift" data-act="jump" data-k="${s[0]}" class="${s[2] ? 'd' : s[2] === false ? 'm' : ''}" title="${s[2] ? 'Done' : s[2] === false ? 'Still to do' : 'Only when needed'}">${s[2] ? '✓' : s[2] === null ? '+' : i + 1} ${esc(s[1])}</a>`).join('')}</nav>
   <div class="steps">${steps.map((s, i) => card(i, s, B[s[0]], tools[s[0]] || '')).join('')}</div>`;
}

/* 2. Flight allocation (LC) */
const dlyTag = (x, fs) => { if (x.task || x.grp) return ''; const nm = fName(x).replace(/ ARR$/, ''), dl = (S.delays || []).find(d => d.flt === nm), t = [];
  if (x.etd != null) t.push(x.moved ? `delayed from shift ${x.moved} · STD ${hhmm(x.std)}` : `DLY · ETD ${hhmm(x.etd)}${x.etdD > 0 ? ' · ' + fmtD(addDays(S.date, x.etdD)) : etdOf(x).d && !x.d ? ' +1' : ''}`);
  if (x.dlyFrom) t.push(`delayed from ${fmtD(x.dlyFrom.date)} · STD ${hhmm(x.dlyFrom.std)}`);
  else if (fs === 'DLY') t.push('DLY');
  if (dl) t.push('delay logged' + (dl.lc && dl.lc.time ? ' ' + dl.lc.time : dl.fic && dl.fic.time ? ' ' + dl.fic.time : ''));
  if (fs === 'DIV') t.push('DIVERTED');
  return t.length ? ` <span class="tag bad">${esc(t.join(' · '))}</span>` : ''; };
const pendRole = {};
const FST = { '': 'Operating', DLY: 'Delayed', DIV: 'Diverted', CANX: 'Cancelled', CGO: 'Cargo only', XXLD: 'Cancelled', DONE: 'Completed by previous shift' }, FSTS = { '': 'OPS', DLY: 'DLY', DIV: 'DIV', CANX: 'CANX', CGO: 'CGO', DONE: 'DONE by prev. shift' };
function vAlloc() {
  const f = S.func, sh = S.shift, al = allocOf(sh), fl = shiftFlights(sh), duty = onDuty(f, S.date, sh);
  if (!staffOf(f).length) return noRoster(f);
  const extra = (al.extra || []).map(id => staffOf(f).find(s => s.id === id)).filter(Boolean).map(st => ({ st, code: 'EXT', att: null }));
  const team = [...duty, ...extra];
  const avail = team.filter(d => !(d.att && UNAV.has(d.att.status)));
  const gone = team.filter(d => d.att && UNAV.has(d.att.status) && fl.some(x => (al.assign[fKey(x)] || []).some(a => a.id === d.st.id && a.role !== 'Shadow')));
  const load = {}; fl.forEach(x => (al.assign[fKey(x)] || []).forEach(a => { if (a.role !== 'Shadow') load[a.id] = (load[a.id] || 0) + 1; })); const mx = Math.max(3, ...Object.values(load));
  const sups = team.filter(d => isSup(d.st));
  const optsFor = x => avail.map(d => { const ts = f === 'LC' ? trnStatus(d.st.id, x.al) : null; return { d, ts, o: ts === 'lic' ? 0 : ts === 'fam' ? 1 : ts === null ? 2 : 3 }; }).sort((a, b) => a.o - b.o).map(({ d, ts }) => `<option value="${esc(d.st.id)}">${ts ? TRN_MARK[ts] : ''}${esc(sn(d.st.id))}${isSup(d.st) || al.sup === d.st.name ? ' · SUP' : ''} · ${esc(d.code)} (${load[d.st.id] || 0})${ts === 'exp' ? ' · expired' : ts === 'none' ? ' · no ' + esc(x.al) : ''}</option>`).join('');
  const offShift = staffOf(f).filter(st => !team.some(d => d.st.id === st.id));
  const flRows = fl.map(x => { const k = fKey(x), as = al.assign[k] || [], fs = (al.fst || {})[k] || ''; return `<tr class="${fs ? 'fst' : ''}"><td>${x.task ? '<span class="tag">Task</span>' : `<b>${hhmm(x.std)}</b>`}${x.d ? '<small class="mut"> +1</small>' : ''}</td><td>${esc(fName(x))} ${x.type === 'UMRAH' ? '<span class="tag um">Umrah</span>' : ''}${dlyTag(x, fs)}${brTag(x)}<div class="mut sm">${x.grp ? `${esc(x.dest)} · <span title="${esc(x.list.join(', '))}">${esc(x.list.slice(0, 6).join(', '))}${x.n > 6 ? '…' : ''}</span>` : esc([x.arr ? 'from ' + (x.org || '?') + ' · STA' : '', x.dest, x.reg, x.stand].filter(Boolean).join(' · '))}</div></td><td>${as.map((a, i) => { const ts = f === 'LC' ? trnStatus(a.id, x.al) : null; const bad = ts === 'exp' || ts === 'none', hit = issFor(k).some(z => z.staff.includes(a.id)), out = gone.some(g => g.st.id === a.id) && a.role !== 'Shadow'; return `<span class="chip ${bad ? 'warn' : ''} ${a.role === 'Shadow' ? 'shd' : ''}" ${hit || out ? 'style="outline:2px solid var(--red)"' : ''} title="${ts ? esc(TRN_TXT[ts] + ' for ' + x.al) : ''}"><button class="cn" data-act="chipM" data-k="${esc(k)}" data-i="${i}" title="Transfer, add a shadow or change role">${out ? '<s>' : ''}${bad ? '⚠ ' : ''}${esc(sn(a.id))}${a.role ? ' · ' + esc(a.role) : ''}${out ? '</s>' : ''}</button><button data-act="unassign" data-k="${esc(k)}" data-i="${i}" aria-label="Remove">×</button></span>`; }).join('')}${!as.length ? (fs ? `<span class="tag">${esc(FST[fs])}</span>` : '<span class="tag bad">Not allocated</span>') : ''}${f === 'LC' && issFor(k).length ? '<div style="margin-top:4px">' + issTag(k) + '</div>' : ''}</td><td><div class="row" style="flex-wrap:nowrap"><select id="as-${esc(k)}" data-act="assign" data-k="${esc(k)}" aria-label="Add staff to ${esc(fName(x))}" style="min-height:38px;font-size:14px;padding:4px 6px"><option value="">+ Staff</option>${optsFor(x)}</select><details class="rowm"><summary title="Role, flight status and issue report">${esc(FSTS[fs] || (fs === 'XXLD' ? 'CANX' : 'OPS'))}${fs ? '' : ''} ⋯</summary><div class="rowmp"><select data-act="role" data-k="${esc(k)}" aria-label="Role" title="Pick a role, then the staff (or add the staff first, then the role). Add as many staff as needed, e.g. H/O + T/O or trainer + OJT." style="min-height:38px;width:78px;flex:none;font-size:14px;padding:4px 6px"><option value="">Role</option>${['H/O', 'T/O', 'PRE', 'OJT', 'Shadow'].map(r => `<option ${pendRole[k] === r ? 'selected' : ''}>${r}</option>`).join('')}</select><select data-act="fst" data-k="${esc(k)}" aria-label="Flight status" title="Flight status: OPS operating, DLY delayed (asks for the new ETD), DIV diverted, CANX cancelled, CGO cargo only" style="min-height:38px;width:78px;flex:none;font-size:14px;padding:4px 6px">${Object.entries(FSTS).map(([v, t]) => `<option value="${v}" title="${esc(FST[v])}" ${fs === v || (fs === 'XXLD' && v === 'CANX') ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>${f === 'LC' && !x.task && !x.grp ? `<button type="button" class="ghost sm" data-act="brFl" data-k="${esc(k)}" title="Add a briefing for this flight" aria-label="Briefing for ${esc(fName(x))}" style="min-height:38px;flex:none;padding:4px 9px">📣</button>` : ''}${f === 'LC' && tcOn() && !x.task && !x.grp && !x.arr ? `<button type="button" class="ghost sm" data-act="tcFl" data-k="${esc(k)}" title="Trip file cover (Flight File Report): filled from the app, print and file" aria-label="Trip file cover for ${esc(fName(x))}" style="min-height:38px;flex:none;padding:4px 9px">🗂</button>` : ''}${f === 'LC' ? `<button type="button" class="ghost sm" data-act="iss" data-k="${esc(k)}" title="Report a flight issue: SGS-related LS delay, airline complaint or staff failure (counts in staff KPI)" aria-label="Report an issue on ${esc(fName(x))}" style="min-height:38px;flex:none;padding:4px 9px;color:var(--red)">⚑</button>` : ''}</div></details></div></td></tr>`; }).join('');
  return `<div class="card"><h2>${esc(FUNCS[f].name)} · ${SHN[sh]} ${esc(sh)} · ${esc(dLabel(S.date))}<span class="r">
      <select id="supSel" data-act="sup" aria-label="Shift supervisor" style="width:auto;max-width:230px;min-height:38px;font-size:14px;padding:4px 8px"><option value="">Supervisor…</option>${team.map(d => `<option ${al.sup === d.st.name ? 'selected' : ''}>${esc(d.st.name)}</option>`).join('')}${sups.length ? '' : ''}</select>
      ${f === 'LC' ? '<button class="ghost sm" data-act="copyY" title="Same shift yesterday: same flight numbers to the same people, if they are on duty today">Copy yesterday</button><button class="p sm" data-act="auto">Auto-allocate the rest</button><button class="ghost sm" data-act="clear">Clear</button>' : ''}</span></h2>
    <details class="mut sm" style="margin:0"><summary>ⓘ How this page works</summary>${f === 'LC' && S.trn ? '<span title="From the LC training record. Shown here for supervisors only, not in the shared allocation.">✓ licensed · ~ familiar · ! expired · ✗ no cover</span> · ' : ''}${fl.filter(x => !x.task).length} flights from the DFS (plus SITA and SITA Hajj tasks) with STD ${esc(hhmm(S.set.win[sh][0]))}–${esc(hhmm(S.set.win[sh][1]))} UTC · ${avail.length} staff available. Changes save automatically for everyone. Tap a name on a flight to transfer it or add a shadow; ⇄ on a staff card moves or swaps a whole flight line.</details>${gone.map(d => `<div class="banner" style="margin:10px 0 0;background:light-dark(#fbe0dd,#4a1d1a);color:var(--red)">⚠ <b>${esc(d.st.name)}</b> is ${esc(d.att.status)}${d.att.remarks ? ' (' + esc(d.att.remarks) + ')' : ''} and still has ${fl.filter(x => (al.assign[fKey(x)] || []).some(a => a.id === d.st.id && a.role !== 'Shadow')).length} flight(s) on this shift. <button class="sm p" data-act="lineM" data-id="${esc(d.st.id)}">Redistribute</button> <button class="sm ghost" data-act="spread" data-id="${esc(d.st.id)}" title="Take them off their flights from a time you choose, then auto-allocate those flights across available staff">Spread automatically</button></div>`).join('')}</div>
  <div class="grid g3">
    <div class="card"><h2>Flights${f === 'LC' ? `<span class="r"><button class="sm ghost" data-act="arrPick" title="Add arrivals of this shift as tasks">Arrivals (${(al.arrPick || []).filter(k => shiftArrs(sh).some(x => fKey(x) === k)).length}/${shiftArrs(sh).length})</button>${shiftDeps(sh).some(x => x.al === 'XY') ? ` <button class="sm ghost" data-act="xyPick" title="Take XY flights out of the XY group to allocate them one by one">XY group</button>` : ''}</span>` : ''}</h2>${fl.length ? `<div class="scroll"><table class="stack flt"><thead><tr><th>STD UTC</th><th>Flight</th><th>Allocated</th><th>Add</th></tr></thead><tbody>${flRows}</tbody></table></div>` : `<div class="empty">No DFS flights for this shift. ${S.dfs ? 'Check the shift windows in Setup.' : 'Upload the DFS in <a href="#fic">FIC log &amp; DFS</a>.'}</div>`}</div>
    <div><div class="card"><h2>Staff on shift <small>flight load</small></h2><div class="staff">${team.map(d => { const out = d.att && ABSENT.has(d.att.status); return `<div class="st ${out ? 'off' : ''}"><div class="row" style="justify-content:space-between"><span class="n" title="${esc(d.st.name)}">${(S.issues || []).some(z => z.shift === sh && z.staff.includes(d.st.id)) ? '<span class="tag bad" title="Flight issue recorded this shift">⚑</span> ' : ''}${esc(sn(d.st.id))}</span><span><span class="tag" title="${esc(INF[d.code] ? INF[d.code][1] + ' LT' : '')}">${esc(d.code)}${d.cont ? ' · cont.' : ''}</span> ${d.att ? `<span class="tag ${out || UNAV.has(d.att.status) ? 'bad' : 'am'}">${esc(d.att.status)}</span>` : ''} <b>${load[d.st.id] || 0}</b>${d.code === 'EXT' ? ` <button class="sm ghost" data-act="exRm" data-id="${esc(d.st.id)}" title="Remove from this shift (added from another shift by mistake). Frees any flights given to them." aria-label="Remove ${esc(d.st.name)} from this shift" style="color:var(--red)">×</button>` : ''}${load[d.st.id] ? ` <button class="sm ghost" data-act="lineM" data-id="${esc(d.st.id)}" title="Move or swap this agent's flights" aria-label="Move or swap flights of ${esc(d.st.name)}" style="min-height:30px;padding:2px 8px">⇄</button>` : ''}</span></div><div class="load"><u style="width:${(load[d.st.id] || 0) / mx * 100}%"></u></div>${f === 'LC' ? trnLine(d.st.id) : ''}
        <div class="two"><select id="du-${esc(d.st.id)}" data-act="duty" data-id="${esc(d.st.id)}" aria-label="Duty for ${esc(d.st.name)}"><option value="">Duty: flights</option>${FUNCS[f].duties.filter(x => x !== 'Flights').map(x => `<option ${(al.duty || {})[d.st.id] === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select><input id="no-${esc(d.st.id)}" data-act="note" data-id="${esc(d.st.id)}" aria-label="Note for ${esc(d.st.name)}" placeholder="Note on staff copy" title="Short note added to this person's line in the allocation sent to staff, e.g. break 0300-0330, OT till 1000, relieve at 0500" value="${esc((al.note || {})[d.st.id] || '')}"></div></div>`; }).join('') || '<div class="empty">Nobody rostered on this shift.</div>'}</div>
      <div class="f" style="margin-top:12px"><label for="addX">Add staff from another shift (extension or OT)</label><select id="addX" data-act="extra"><option value="">Choose…</option>${offShift.map(st => `<option value="${esc(st.id)}">${esc(st.name)} · ${esc(codeFor(f, st, S.date) || '-')}</option>`).join('')}</select></div></div>
    </div>
  </div>
  </div>`;
}
async function copyYesterday() {
  const f = S.func, sh = S.shift, pd = addDays(S.date, -1);
  const prev = await Store.getOnce(`alloc/${pd}-${f}-${sh}`);
  if (!prev || !Object.keys(prev.assign || {}).length) return toast('No allocation saved for this shift yesterday');
  const al = structuredClone(allocOf(sh)), team = [...onDuty(f, S.date, sh).filter(d => !(d.att && ABSENT.has(d.att.status))).map(d => d.st.id), ...(al.extra || [])];
  const byName = {}; Object.entries(prev.assign).forEach(([k, as]) => { byName[k.split('-')[0]] = as; });
  let n = 0, skipped = 0;
  for (const x of shiftFlights(sh)) { const k = fKey(x); if ((al.assign[k] || []).length || (al.fst || {})[k]) continue; const as = (byName[fName(x)] || []).filter(a => team.includes(a.id)); if (byName[fName(x)] && !as.length) skipped++; if (as.length) { al.assign[k] = as.map(a => ({ id: a.id, role: a.role || '' })); n++; } }
  Object.entries(prev.duty || {}).forEach(([id, du]) => { if (team.includes(id) && !(al.duty || {})[id]) { al.duty = al.duty || {}; al.duty[id] = du; } });
  saveAlloc(al); render(); toast(`${n} flight(s) copied from yesterday${skipped ? `, ${skipped} left open (staff not on duty today)` : ''}. Check, then auto-allocate the rest.`);
}
function autoAllocate() {
  const f = S.func, sh = S.shift, al = structuredClone(allocOf(sh)), fl = shiftFlights(sh);
  const extra = (al.extra || []).map(id => ({ st: staffOf(f).find(s => s.id === id), code: 'EXT' })).filter(x => x.st);
  const pool = [...onDuty(f, S.date, sh), ...extra].filter(d => !(d.att && UNAV.has(d.att.status)) && !isSup(d.st) && !(al.duty || {})[d.st.id]);
  if (!pool.length) return toast('No staff on flight duty');
  const load = {}, last = {}; const t = x => (x.d ? 2400 : 0) + Math.floor(x.std / 100) * 60 + x.std % 100;
  fl.forEach(x => (al.assign[fKey(x)] || []).forEach(a => { if (a.role === 'Shadow') return; load[a.id] = (load[a.id] || 0) + 1; last[a.id] = Math.max(last[a.id] || -999, t(x)); }));
  let n = 0;
  for (const x of fl) {
    const k = fKey(x); if (x.task || x.ext) continue; /* T/O and H/O flights are allocated by hand */ if ((al.assign[k] || []).some(a => a.role !== 'Shadow') || (al.fst || {})[k]) continue;
    const lic = d => { const ts = trnStatus(d.st.id, x.al); return ts === 'lic' ? 3 : ts === 'fam' ? 2 : ts === null ? 1 : 0; };
    const gap = d => t(x) - (last[d.st.id] ?? -999) >= 40;
    const cands = [...pool].sort((a, b) => (lic(b) - lic(a)) || (gap(b) - gap(a)) || ((load[a.st.id] || 0) - (load[b.st.id] || 0)) || ((last[a.st.id] ?? -999) - (last[b.st.id] ?? -999)));
    const p = cands[0]; al.assign[k] = [{ id: p.st.id, role: '' }, ...(al.assign[k] || [])]; load[p.st.id] = (load[p.st.id] || 0) + 1; last[p.st.id] = t(x); n++;
  }
  saveAlloc(al); render(); toast(n + ' flight(s) allocated, balanced by load and training record');
}

/* 3. Roster */
let rq = '', rg = '', rMode = 'F';
function vRoster() {
  const dm = rMode === 'DM', f = dm ? 'DM' : S.func, st = staffOf(f), m = month(), [y, mo] = m.split('-').map(Number), days = new Date(y, mo, 0).getDate();
  const groups = [...new Set(st.map(s => s.group || s.team || '').filter(Boolean))];
  const list = st.filter(s => (!rq || (s.name + ' ' + s.id).toLowerCase().includes(rq.toLowerCase())) && (!rg || (s.group || s.team) === rg));
  const meta = S.rmeta[f];
  const cls = c => { const L = letter(c); return L || (c === 'V' ? 'V' : 'X'); };
  const ds = Array.from({ length: days }, (_, i) => `${m}-${pad(i + 1)}`);
  const tot = {}; ds.forEach(iso => tot[iso] = { A: 0, B: 0, C: 0 }); st.forEach(s => ds.forEach(iso => { const L = letter(codeFor(f, s, iso)); if (L) tot[iso][L]++; }));
  const fname = dm ? 'Department duty managers (TCC DM)' : FUNCS[f].name;
  return `<div class="tabs" style="margin:0 0 10px"><button class="sm" data-act="rMode" data-m="F" aria-pressed="${!dm}">${esc(FUNCS[S.func].name)} roster</button><button class="sm" data-act="rMode" data-m="DM" aria-pressed="${dm}">Duty managers · reference</button></div>
  <div class="card"><h2>${esc(fname)} roster · ${esc(new Date(y, mo - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }))}<span class="r"><label class="sm" style="display:inline-flex"><input type="file" id="${dm ? 'dmFile' : 'rFile'}" accept=".xlsx,.xls,.csv" hidden><span class="p" style="background:var(--pet);color:#fff;border-radius:8px;padding:9px 14px;cursor:pointer">${dm ? 'Upload department roster (TCC view)' : 'Upload monthly roster'}</span></label>${dm ? '' : '<button class="ghost sm" data-act="rExport">Export .xlsx</button>'}</span></h2>
   <p class="mut sm" style="margin:0 0 10px">${meta ? `${st.length} staff · uploaded ${esc(meta.at || '')} ${meta.file ? '· ' + esc(meta.file) : ''}` : 'Nothing uploaded for this month.'} ${dm ? 'Read-only reference: TRC duty managers and their duty per day, taken from the TCC_DM rows of the department roster. The duty manager on shift is shown on the Shift board.' : 'Tap a cell to change duty for that day: the change is logged with a reason and shown with an amber outline.'}</p>
   <div class="row"><input id="rq" placeholder="Search name or PRN" value="${esc(rq)}" style="max-width:260px"><select id="rg" style="max-width:220px"><option value="">All groups / teams</option>${groups.map(g => `<option ${g === rg ? 'selected' : ''}>${esc(g)}</option>`).join('')}</select></div></div>
  ${st.length ? `<div class="card" style="margin-top:12px;padding:0"><div class="scroll" style="max-height:70vh"><table class="cal"><thead><tr><th class="n">Staff</th>${ds.map(iso => `<th class="${iso === S.date ? 'today' : ''}">${+iso.slice(8)}<br><span class="mut">${'SMTWTFS'[new Date(iso + 'T12:00').getDay()]}</span></th>`).join('')}</tr>
   <tr><th class="n mut">On A / B / C</th>${ds.map(iso => `<th class="mut" style="font-size:10.5px;line-height:1.2">${tot[iso].A}<br>${tot[iso].B}<br>${tot[iso].C}</th>`).join('')}</tr></thead>
   <tbody>${list.map(s => `<tr><td class="n" title="${esc(s.name)}">${esc(s.name)} <span class="mut">${esc(s.id)}</span></td>${ds.map(iso => { const c = codeFor(f, s, iso), a = ((S.adj[f] || {})[iso] || {})[s.id]; return `<td class="${cls(c)} ${a ? 'adj' : ''} ${iso === S.date ? 'today' : ''}"><button data-act="${dm ? 'nop' : 'cell'}" ${dm ? 'tabindex="-1" style="cursor:default"' : ''} data-id="${esc(s.id)}" data-d="${iso}" title="${esc(a ? 'Changed: ' + a.reason + ' by ' + a.by : '')}">${esc(c || '·')}</button></td>`; }).join('')}</tr>`).join('')}</tbody></table></div></div>` : noRoster(f)}`;
}
function cellDialog(id, iso) {
  const f = S.func, st = staffOf(f).find(s => s.id === id), cur = codeFor(f, st, iso), a = ((S.adj[f] || {})[iso] || {})[id];
  const codes = Object.keys(window.LEGEND || {}).concat(['A6', 'B16', 'C26', 'A11', 'A14', 'C14', 'A24', 'C24'], INFORM.map(r => r[0]), ['R', 'V', 'TR', 'SL', 'OFF']);
  openDlg(`<h3 style="margin:0">${esc(st.name)} · ${esc(dLabel(iso))}</h3><p class="mut sm" style="margin:0">Roster code: <b>${esc(st.codes[dayIdx(iso)] || '-')}</b>${a ? ` · changed to <b>${esc(a.code)}</b> (${esc(a.reason)}, ${esc(a.by)})` : ''}</p>
   <div class="fg"><div class="f"><label for="dc">New code</label><input id="dc" list="codes" value="${esc(cur)}" required><datalist id="codes">${[...new Set(codes)].map(c => `<option value="${esc(c)}">${INF[c] ? esc(INF[c][1] + ' · ' + INF[c][2] + 'h' + (INF[c][3] ? ' · OT ' + INF[c][3] + 'h' : '') + ' · ' + INF_G[INF[c][4]]) : ''}</option>`).join('')}</datalist><div class="mut sm" id="dcT"></div></div>
   <div class="f"><label for="dr">Reason</label><select id="dr">${['Duty swap', 'Shift change (ops need)', 'Overtime / extension', 'Rest day cancelled (OT)', 'Sick leave', 'Emergency leave', 'Training', 'Vacation', 'Correction'].map(x => `<option>${x}</option>`).join('')}</select></div></div>
   <div class="f"><label for="db">Changed by</label><input id="db" value="${esc(localStorage.getItem('sgs-me') || '')}" required placeholder="Your name"></div>
   <div class="row" style="justify-content:flex-end">${a ? '<button type="button" class="ghost" id="dUndo">Restore roster code</button>' : ''}<button type="button" class="ghost" value="x" id="dCancel">Cancel</button><button class="p">Save change</button></div>`,
    async () => { const by = $('#db').value.trim(); try { localStorage.setItem('sgs-me', by); } catch (e) {} await saveAdj(f, iso, id, { code: $('#dc').value.trim().toUpperCase(), reason: $('#dr').value, by, at: nowStamp() }); });
  const u = $('#dUndo'); if (u) u.onclick = async () => { await saveAdj(f, iso, id, null); $('#dlg').close(); };
}
async function saveAdj(f, iso, id, val) {
  const ch = { ...(((S.adj[f] || {})[iso]) || {}) }; if (val) ch[id] = val; else delete ch[id];
  ((S.adj[f] = S.adj[f] || {}))[iso] = ch;
  await Store.set(`adj/${iso}-${f}`, { date: iso, month: iso.slice(0, 7), func: f, changes: ch }); toast('Duty change saved'); render();
}

/* 3b. LC training record */
let tAir = '', tq = '';
function vTraining() {
  if (S.func !== 'LC') return `<div class="empty">The training record is for FAL Load Control. Switch the function to FAL Load Control at the top.</div>`;
  const t = S.trn, ros = new Set(staffOf('LC').map(s => s.id));
  const head = `<div class="card"><h2>LC training record <small>licences, DG and airline familiarity</small><span class="r"><label class="sm" style="display:inline-flex"><input type="file" id="trnFile" accept=".xlsx,.xls" hidden><span class="p" style="background:var(--pet);color:#fff;border-radius:8px;padding:9px 14px;cursor:pointer">Upload training log</span></label></span></h2>
   <p class="mut sm" style="margin:0">For LC supervisors' reference. It also shows under each agent's name in Flight allocation, and marks each name in the "+ Staff" list for that flight's airline. It is never added to the shared allocation or any exported file.${t ? ` · Updated ${esc(t.at || '')} ${t.file ? '· ' + esc(t.file) : ''}` : ''}</p></div>`;
  if (!t) return head + `<div class="empty">No training record loaded yet. Upload the ALL COMPLETE TRNG LOG file.</div>`;
  const ids = Object.keys(t.staff).filter(id => !EXCL.has(id)).sort((a, b) => (ros.has(b) - ros.has(a)) || t.staff[a].name.localeCompare(t.staff[b].name));
  const cnt = { exp: 0, soon: 0, dg: 0 }; const items = [];
  ids.forEach(id => { const r = t.staff[id]; if (r.dg && daysTo(r.dg) < 0) { cnt.dg++; items.push([daysTo(r.dg), r.name, 'DG', r.dg]); } else if (r.dg && daysTo(r.dg) <= 60) { cnt.soon++; items.push([daysTo(r.dg), r.name, 'DG', r.dg]); }
    Object.entries(r.lic || {}).forEach(([a, v]) => { const n = daysTo(v); if (n === null) return; if (n < 0) { cnt.exp++; items.push([n, r.name, a, v]); } else if (n <= 60) { cnt.soon++; items.push([n, r.name, a, v]); } }); });
  items.sort((a, b) => a[0] - b[0]);
  const air = [...new Set([...(t.cols || []), ...(t.famCols || [])])];
  const who = tAir ? ids.map(id => ({ id, st: trnStatus(id, tAir) })).filter(x => x.st === 'lic' || x.st === 'fam') : [];
  const q = tq.toLowerCase(); const list = ids.filter(id => !q || (t.staff[id].name + ' ' + id).toLowerCase().includes(q));
  const cell = (r, a) => { const v = (r.lic || {})[a]; if (!v) return '<td class="mut">·</td>'; const n = daysTo(v); return `<td class="${n !== null && n < 0 ? 'tx' : n !== null && n <= 60 ? 'tw' : 'tk'}" title="${esc(t.types[a] || '')}">${esc(isDate(v) ? fmtD(v) : v)}</td>`; };
  return head + `<section class="kpis tk2" style="margin:14px 0"><div class="kpi"><b>${ids.length}</b><span>Staff in record</span></div><div class="kpi ${cnt.exp ? 'warn' : 'good'}"><b>${cnt.exp}</b><span>Licences expired</span></div><div class="kpi ${cnt.dg ? 'warn' : 'good'}"><b>${cnt.dg}</b><span>DG expired</span></div><div class="kpi ${cnt.soon ? 'warn' : ''}"><b>${cnt.soon}</b><span>Expire within 60 days</span></div></section>
  <div class="grid g2" style="margin-top:0"><div class="card"><h2>Who can work an airline <small>tap an airline</small></h2><div class="row" style="gap:4px">${air.map(a => `<button class="sm ${tAir === a ? 'p' : 'ghost'}" data-act="tAir" data-k="${esc(a)}">${esc(a)}</button>`).join('')}</div>
    ${tAir ? `<p class="sm" style="margin:10px 0 0">${who.length ? who.map(x => `<span class="chip" style="padding-right:10px">${x.st === 'lic' ? '✓' : '~'} ${esc(sn(x.id) !== x.id ? sn(x.id) : t.staff[x.id].name)}${ros.has(x.id) ? '' : ' <span class="mut">(not on roster)</span>'}</span>`).join('') : 'Nobody on record for ' + esc(tAir) + '.'}</p><p class="mut sm">✓ licensed / system user · ~ familiar only</p>` : ''}</div>
   <div class="card"><h2>Expired and due <small>next 60 days</small></h2>${items.length ? `<div class="scroll" style="max-height:300px"><table class="stack"><thead><tr><th>Staff</th><th>Item</th><th>Expiry</th><th>Days</th></tr></thead><tbody>${items.map(i => `<tr><td>${esc(i[1])}</td><td>${esc(i[2])}</td><td>${esc(fmtD(i[3]))}</td><td><span class="tag ${i[0] < 0 ? 'bad' : 'am'}">${i[0] < 0 ? 'Expired' : i[0] + ' days'}</span></td></tr>`).join('')}</tbody></table></div>` : '<p class="mut">Nothing expired or due.</p>'}</div></div>
  <div class="card" style="margin-top:16px"><h2>Licence record <span class="r"><input id="tq" placeholder="Search name or PRN" value="${esc(tq)}" style="max-width:240px;min-height:38px"></span></h2>
   <div class="scroll" style="max-height:62vh"><table class="tmx"><thead><tr><th class="n">Staff</th><th>DG</th>${(t.cols || []).map(a => `<th title="${esc(t.types[a] || '')}">${esc(a)}</th>`).join('')}<th class="fam">Familiar with</th></tr></thead><tbody>
   ${list.map(id => { const r = t.staff[id]; const n = daysTo(r.dg); return `<tr><td class="n">${esc(r.name)} <span class="mut">${esc(id)}</span>${ros.has(id) ? '' : ' <span class="tag">not on roster</span>'}</td><td class="${!r.dg || n < 0 ? 'tx' : n <= 60 ? 'tw' : 'tk'}">${esc(r.dg ? fmtD(r.dg) : 'none')}</td>${(t.cols || []).map(a => cell(r, a)).join('')}<td class="fam sm">${esc((r.fam || []).join(' '))}</td></tr>`; }).join('')}</tbody></table></div>
   <p class="mut sm">Dates are expiry dates. LIMITLESS, User (system user) and licence numbers (JEDR…) count as valid. Red = expired, amber = within 60 days.</p></div>`;
}

/* 5. Shift audit */
const auditDraft = { items: {} };
/* keep typed audit fields in the draft as they are typed, so a background refresh (new data from another supervisor) never wipes them */
document.addEventListener('input', ev => { if (ev.target && ['auFl', 'auA', 'auSup'].includes(ev.target.id)) keepAuditFields(); });
function vAudit() {
  const f = 'LC', sh = S.shift, team = onDuty(f, S.date, sh).filter(d => !isSup(d.st)); if (auditDraft.editId && auditDraft.staffId && !team.some(d => d.st.id === auditDraft.staffId)) { const x = staffOf(f).find(s => s.id === auditDraft.staffId); if (x) team.push({ st: x, code: '' }); } const al = allocOf(sh, f), fl = shiftFlights(sh);
  const done = S.audits.filter(a => a.shift === sh);
  const sid = auditDraft.staffId || '';
  const myFl = fl.filter(x => (al.assign[fKey(x)] || []).some(a => a.id === sid));
  return `<div class="grid g3" style="margin-top:0">
  <form class="card audit" id="auF"><h2>LC shift audit · ${SHN[sh]} ${esc(sh)} <small>${auditDraft.editId ? 'editing a saved audit' : 'once per shift'}</small></h2>
   <div class="fg"><div class="f"><label for="auS">Staff name</label><select id="auS" required><option value="">Choose…</option>${team.map(d => `<option value="${esc(d.st.id)}" ${sid === d.st.id ? 'selected' : ''}>${esc(d.st.name)}</option>`).join('')}</select></div>
   <div class="f"><label for="auFl">Flight number</label><input id="auFl" list="auFlL" required value="${esc(auditDraft.flight || '')}"><datalist id="auFlL">${(myFl.length ? myFl : fl).map(x => `<option value="${esc(fName(x))}">`).join('')}</datalist></div></div>
   ${DOCS.AUDIT.map(s => `<h3 style="margin:14px 0 2px;color:var(--pet)">${esc(s.t)}</h3>${s.items.map((it, i) => { const k = s.k + i, r = auditDraft.items[k] || {}; return `<div class="q"><b>${String.fromCharCode(65 + i)}.</b><div>${esc(it)}<div class="seg2"><button type="button" data-act="au" data-k="${k}" data-r="OK" aria-pressed="${r.r === 'OK'}">OK</button><button type="button" class="fd" data-act="au" data-k="${k}" data-r="Finding" aria-pressed="${r.r === 'Finding'}">Finding</button><button type="button" data-act="au" data-k="${k}" data-r="N/A" aria-pressed="${r.r === 'N/A'}">N/A</button></div>${r.r === 'Finding' ? `<input id="aun-${k}" data-act="aun" data-k="${k}" placeholder="What was found" value="${esc(r.n || '')}" style="margin-top:6px">` : ''}</div></div>`; }).join('')}`).join('')}
   <div class="f" style="margin-top:10px"><label for="auA">Action taken / coaching</label><input id="auA" value="${esc(auditDraft.action || '')}" placeholder="e.g. briefed on GOM 7.10 MVT timing"></div>
   <div class="f"><label for="auSup">Audited by</label><input id="auSup" required value="${esc(auditDraft.sup || me())}" list="supL"><datalist id="supL">${supList().map(n => `<option value="${esc(n)}">`).join('')}</datalist></div>
   <button class="p" style="margin-top:8px">Save audit</button></form>
  <div class="card"><h2>Audits on ${esc(dLabel(S.date))}</h2>${['A', 'B', 'C'].map(s => { const x = S.audits.filter(a => a.shift === s); return `<div class="al"><span class="dot ${x.length ? 'g' : ''}"></span><div><b>Shift ${s}</b> · ${x.length ? x.map(a => `${esc(a.name)} on ${esc(a.flight)} by ${esc(a.sup)} (${Object.values(a.items).filter(i => i.r === 'Finding').length} finding)`).join('; ') : 'not done'}</div></div>`; }).join('')}
   ${done.length ? '' : '<p class="mut sm">Pick one staff member and one of their flights from this shift. Findings and actions go into the audit record export.</p>'}</div></div>`;
}

/* Flights: DFS + LC allocation */
function dfsCard() {
  const fl = ((S.dfs && S.dfs.flights) || []);
  return `<div class="card" style="margin-top:16px"><h2>Daily flight schedule (DFS) · ${esc(dLabel(S.date))}<span class="r"><label class="sm" style="display:inline-flex"><input type="file" id="dfsFile" accept=".xlsx,.xls,.csv" hidden><span style="background:var(--pet);color:#fff;border-radius:8px;padding:9px 14px;cursor:pointer">Upload DFS</span></label><button class="sm ghost" data-act="addFlt">Add flight</button></span></h2>
    <p class="mut sm" style="margin:0 0 8px">${S.dfs ? `${fl.length} departures · ${fl.filter(x => x.type === 'UMRAH').length} Umrah${(S.dfs.arr || []).length ? ` · ${S.dfs.arr.length} arrivals` : ''} · uploaded ${esc(S.dfs.at || '')} by ${esc(S.dfs.by || '-')} ${S.dfs.file ? '· ' + esc(S.dfs.file) : ''}` : 'Not uploaded yet. The FIC or LC supervisor uploads the daily DFS export (.xlsx or .csv with airline, flight number and STD).'} STD is UTC.</p>
    <p class="sm" style="margin:0 0 8px;background:#eef6f8;border-radius:6px;padding:6px 10px"><b>Accepted files:</b> airport DFS export <i>FLIGHT SCHEDULE (Operationwise)</i> .xlsx · FMR export <i>FS-FMR-DATES…</i> .csv or .xlsx · any sheet with airline, flight number and STD. One file can cover one day, a week or a full month: each flight goes to its own date, whatever date is selected. Uploading adds new flights and updates changed ones; nothing already loaded is removed.</p>
    <details ${S.dfs ? '' : 'open'} style="margin:0 0 10px"><summary><b>How to upload the DFS</b></summary><ol class="sm" style="margin:6px 0 0;padding-inline-start:20px;line-height:1.6">
      <li>The date at the top does not matter for files with dates: each flight is saved to its own day. Only a file without any dates goes to the date selected at the top.</li>
      <li>Export the day's schedule from the airport system: <b>FLIGHT SCHEDULE (Operationwise)</b>, station JED, Saudia/Foreign Airlines, the whole day.</li>
      <li>Save it as <b>Excel (.xlsx)</b>, for example <i>OAL SKD 22DEC.xlsx</i>. Don't edit or re-sort it. A file with your own columns also works if it has airline code, flight number and STD (HH:MM) on each row.</li>
      <li>Press <b>Upload DFS</b> and pick the file. It is saved at once, and a summary shows what was added and updated on each day, or what is wrong with the file.</li>
      <li>Both sides are read: <b>departures</b> (STD, destination) and <b>arrivals</b> (STA, origin), with registration and aircraft type. Flights with "UMR" in the remarks are marked Umrah. Rows with no flight number or no time are skipped. All times are UTC.</li>
      <li>L.C. allocation lists the departures. All XY departures of a shift are one task, "XY flights"; use <b>XY group</b> to take a flight out and give it to someone on its own. Arrivals are added only when the supervisor ticks them under <b>Arrivals</b>.</li>
      <li>Missing a flight? Use <b>Add flight</b>. Uploading again adds and updates flights; flights already loaded stay, with their allocations. Cancelled flights: set the status CANX.</li></ol></details>
    ${fl.length ? `<details><summary>Show all ${fl.length} departures</summary><div class="scroll" style="max-height:340px"><table class="stack"><thead><tr><th>STD UTC</th><th>Flight</th><th>Type</th><th>Dest</th><th>Shift</th><th></th></tr></thead><tbody>${fl.slice().sort((a, b) => (a.d || 0) - (b.d || 0) || a.std - b.std).map(x => `<tr><td>${hhmm(x.std)}${x.d ? ' +1' : ''}</td><td>${esc(fName(x))}</td><td>${x.type === 'UMRAH' ? '<span class="tag um">Umrah</span>' : '<span class="tag">SKD</span>'}</td><td>${esc(x.dest || '')}</td><td>${['A', 'B', 'C'].filter(s => inWindow(x, s)).join('') || '-'}</td><td><button class="sm ghost" data-act="delFlt" data-k="${esc(fKey(x))}">Remove</button></td></tr>`).join('')}</tbody></table></div></details>` : ''}
    ${(S.dfs && S.dfs.arr || []).length ? `<details><summary>Show all ${S.dfs.arr.length} arrivals</summary><div class="scroll" style="max-height:340px"><table class="stack"><thead><tr><th>STA UTC</th><th>Flight</th><th>Type</th><th>From</th><th>Reg</th><th>Shift</th></tr></thead><tbody>${S.dfs.arr.slice().sort(fSort).map(x => `<tr><td>${hhmm(x.std)}</td><td>${esc(x.al + x.no)}</td><td>${x.type === 'UMRAH' ? '<span class="tag um">Umrah</span>' : '<span class="tag">SKD</span>'}</td><td>${esc(x.org || '')}</td><td>${esc(x.reg || '')} ${esc(x.ac || '')}</td><td>${['A', 'B', 'C'].filter(s => inWindow(x, s)).join('') || '-'}</td></tr>`).join('')}</tbody></table></div></details>` : ''}</div>`;
}
function vFlights() { return S.func === 'LC' ? briefBoard() + vAlloc() + dfsCard() : `<div class="card"><h2>FIC OAL · flights</h2><p class="mut" style="margin:0">Flight allocation is done by Load Control. FIC uploads or corrects the DFS here; FIC positions are set on <a href="#shift">My shift</a>.</p></div>` + dfsCard(); }

/* Reports */
let exSel = 'shiftReport', exShift = null;
const EXP = [['shiftReport', 'Daily shift report · LC + FIC', 'One report for the day: team per shift, events, delays (both parts), devices and vehicles, handover'], ['lcAllocation', 'LC staff allocation', 'One shift, plus a personal email for each agent'], ['otForm', 'Overtime form', 'LC and FIC overtime, per shift, with who entered it'], ['attendance', 'Attendance duty report', 'LC and FIC attendance issues, per shift'], ['auditRecord', 'LC shift audit record', 'Audits done today with findings and actions']];
function lcRows(sh) {
  const al = allocOf(sh, 'LC'), fl = shiftFlights(sh), duty = onDuty('LC', S.date, sh); const extra = (al.extra || []).map(id => ({ st: staffOf('LC').find(s => s.id === id), code: 'EXT', att: null })).filter(x => x.st);
  return [...duty, ...extra].map(d => { const fs = fl.filter(x => (al.assign[fKey(x)] || []).some(a => a.id === d.st.id)).map(x => { const a = al.assign[fKey(x)].find(a => a.id === d.st.id); return fName(x) + (a.role ? '(' + a.role + ')' : ''); }); const parts = [];
    if (d.att && ABSENT.has(d.att.status)) parts.push(d.att.status); if ((al.duty || {})[d.st.id]) parts.push(al.duty[d.st.id].toUpperCase()); else if (al.sup === d.st.name) parts.push('SHIFT SUPERVISOR'); if (fs.length) parts.push(fs.join('//')); if ((al.note || {})[d.st.id]) parts.push(al.note[d.st.id]);
    return { name: sn(d.st.id), code: d.code, assign: parts.join(' // ') || '****' }; });
}
function ctxData() {
  const c = { date: S.date, logo: BRAND.logoColor, generated: nowStamp() };
  c.flightsTotal = ((S.dfs && S.dfs.flights) || []).length;
  const side = (sh, f) => { const l = logOf(sh, f); return { events: l.events || [], notes: l.notes || '', pending: l.pending || '', takeover: l.takeover, handover: l.handover, equip: equipOf(sh, f).filter(e => l.equip || l.equipChk), equipChk: l.equipChk }; };
  c.shifts = SH_ORDER.map(sh => {
    const alF = allocOf(sh, 'FIC'), pos = {}; Object.entries(alF.duty || {}).forEach(([id, du]) => { const l = posList(du); l.forEach(p => (pos[p] = pos[p] || []).push(sn(id) + (l.length > 1 ? ' (+' + (l.length - 1) + ')' : ''))); });
    const x = { sh, name: SHN[sh], code: SHCODE[sh], lcSup: supTxt(sh, 'LC'), ficSup: supTxt(sh, 'FIC'), dm: dmOn(sh).map(d => d.st.name), pos, lc: side(sh, 'LC'), fic: side(sh, 'FIC'), rows: lcRows(sh) };
    x.has = x.rows.length || x.lc.events.length || x.fic.events.length || x.lc.notes || x.fic.notes || Object.keys(pos).length || x.lc.takeover || x.fic.takeover;
    return x; });
  c.equipEnd = FL.map(f => { const sh = ['C', 'B', 'A'].find(x => { const l = logOf(x, f); return l.equip || l.equipChk; }); if (!sh) return null; const l = logOf(sh, f); return { func: f === 'LC' ? 'Load Control' : 'FIC', sh, chk: l.equipChk, items: equipOf(sh, f).map(({ carried, ...e }) => e) }; }).filter(Boolean);
  c.delays = delaysFor().map(d => ({ flt: d.flt, shift: d.shift, lc: d.lc || null, fic: d.fic || null }));
  c.repos = reposFor();
  const fo = { LC: 0, FIC: 1 };
  c.ot = S.ot.slice().sort((a, b) => (a.shift || '').localeCompare(b.shift || '') || fo[a.func] - fo[b.func] || a.from.localeCompare(b.from));
  c.att = S.att.slice().sort((a, b) => (a.shift || '').localeCompare(b.shift || '') || fo[a.func] - fo[b.func]);
  c.audits = S.audits.slice().sort((a, b) => a.shift.localeCompare(b.shift));
  c.sups = []; for (const sh of SH_ORDER) { for (const f of FL) { const n = supOf(sh, f); if (n) { const st = staffOf(f).find(s => s.name === n); c.sups.push({ shift: sh, func: f + ' supervisor', name: n, prn: st ? st.id : '' }); } const n2 = sup2Of(sh, f); if (n2) { const st2 = staffOf(f).find(s => s.name === n2); c.sups.push({ shift: sh, func: `2nd ${f} supervisor${(leadOf(sh) || {})[f + '2r'] ? ' (' + leadOf(sh)[f + '2r'] + ')' : ''}`, name: n2, prn: st2 ? st2.id : '' }); } } dmOn(sh).forEach(d => c.sups.push({ shift: sh, func: 'TRC duty manager', name: d.st.name, prn: d.st.id })); }
  const sh = exShift || S.shift, al = allocOf(sh, 'LC'), fl = shiftFlights(sh), f = 'LC';
  const team = [...onDuty(f, S.date, sh).filter(d => !(d.att && ABSENT.has(d.att.status))), ...(al.extra || []).map(id => ({ st: staffOf(f).find(s => s.id === id), code: 'EXT' })).filter(x => x.st)];
  c.alloc = { func: FUNCS[f].name, shift: sh, code: SHCODE[sh], sup: supTxt(sh, 'LC'), ficSup: supTxt(sh, 'FIC'), dm: dmOn(sh).map(d => d.st.name).join(' / '),
    flights: fl.map(x => ({ etd: x.etd != null ? hhmm(x.etd) : '', std: hhmm(x.std), lt: hhmm((Math.floor(x.std / 100) + 3) % 24 * 100 + x.std % 100), next: !!x.d, flt: fName(x), type: x.type, dest: x.dest, status: (al.fst || {})[fKey(x)] || '', staff: (al.assign[fKey(x)] || []).map(a => sn(a.id) + (a.role ? ' (' + a.role + ')' : '')).join(' / ') })),
    duties: Object.entries((al.duty || {})).reduce((acc, [id, du]) => { const r = acc.find(x => x.label === du); r ? r.staff += ' / ' + sn(id) : acc.push({ label: du, staff: sn(id) }); return acc; }, []),
    staff: team.map(d => { const fs = fl.filter(x => (al.assign[fKey(x)] || []).some(a => a.id === d.st.id)); return { id: d.st.id, name: sn(d.st.id), full: d.st.name, sup: isSup(d.st) || al.sup === d.st.name, code: d.code, flights: fs.map(fName), flightsDetail: fs.map(x => ({ etd: x.etd != null ? hhmm(x.etd) : '', std: hhmm(x.std), lt: hhmm((Math.floor(x.std / 100) + 3) % 24 * 100 + x.std % 100), type: x.type, status: (al.fst || {})[fKey(x)] || '', flt: fName(x), role: (al.assign[fKey(x)].find(a => a.id === d.st.id) || {}).role })), duty: [(al.duty || {})[d.st.id], (al.note || {})[d.st.id]].filter(Boolean).join(' · '), email: emailOf(d.st.id), mobile: mobileOf(d.st.id) }; }) };
  return c;
}
let lastDoc = null;
function vExports() {
  lastDoc = DOCS[exSel](ctxData());
  const lists = { shiftReport: [S.set.to.LC, S.set.to.FIC], lcAllocation: [S.set.to.LC], auditRecord: [S.set.to.LC], otForm: [S.set.to.ALL], attendance: [S.set.to.ALL] }[exSel] || [];
  const to = [...new Set(lists.join(',').split(/[,;\s]+/).filter(Boolean))].join(',');
  const mail = `mailto:${encodeURIComponent(to || '')}?subject=${encodeURIComponent(lastDoc.title + ' · SGS JED')}&body=${encodeURIComponent((lastDoc.text.length > 1700 ? lastDoc.text.slice(0, 1700) + '\n…(full report attached)' : lastDoc.text) + '\n\n(Attach the downloaded file before sending.)')}`;
  return `<div class="card"><h2>Reports <small>${esc(dLabel(S.date))} · built from what every supervisor entered</small><span class="r"><button class="sm ghost" data-act="mExport">Month OT and attendance (.xlsx)</button></span></h2><div class="docs">${EXP.map(x => `<button class="doccard" data-act="exSel" data-k="${x[0]}" aria-pressed="${exSel === x[0]}"><b>${esc(x[1])}</b><span class="mut sm">${esc(x[2])}</span></button>`).join('')}</div>
   ${exSel === 'lcAllocation' ? `<div class="row" style="margin-top:12px"><span class="mut sm">Shift:</span><div class="tabs" style="margin:0">${['A', 'B', 'C'].map(s => `<button class="sm" data-act="exShift" data-s="${s}" aria-pressed="${(exShift || S.shift) === s}">${s}</button>`).join('')}</div></div>` : ''}
   <div class="row" style="margin-top:12px"><button class="p" data-act="dlPdf">Download PDF</button><button class="ghost" data-act="dlHtml">Web page (.html)</button><button class="ghost" data-act="dlXlsx">Download Excel (.xlsx)</button>${exSel === 'lcAllocation' ? '<button class="g" data-act="shareImg">Share as picture</button>' : ''}<button class="ghost" data-act="copyTxt">${exSel === 'lcAllocation' ? 'Copy as WhatsApp text' : 'Copy email text'}</button><a class="btnl g" target="_blank" rel="noopener" href="${esc(owa(to, lastDoc.title + ' · SGS JED', (lastDoc.text.length > 1700 ? lastDoc.text.slice(0, 1700) + '\n…(full report attached)' : lastDoc.text) + '\n\n(Attach the downloaded file before sending.)'))}">Open in Outlook web</a><a class="btnl ghost" href="${esc(mail)}">Email app</a></div>
   <p class="mut sm" style="margin:8px 0 0">Email to: ${to ? esc(to) : 'no list set yet (add one in <a href="#setup">Setup</a>)'}. <b>Open in Outlook web</b> opens a new message in your browser mailbox with the list, subject and text filled in: download the file first, then drag it into the message. The PDF is ready to attach or print.</p></div>
   ${exSel === 'lcAllocation' && lastDoc.personal ? `<div class="card" style="margin-top:12px"><h2>Send each agent their own flights <small>email to PRN@saudiags.com or WhatsApp to their mobile</small></h2>${(() => { const all = [...new Set(lastDoc.personal.map(p => p.email).filter(Boolean))], sj = lastDoc.title + ' · SGS JED', bd = lastDoc.text; return all.length ? `<div class="row" style="margin:0 0 10px"><span class="sm"><b>Whole shift</b> (${all.length} staff, everyone\'s flights in one email):</span><a target="_blank" rel="noopener" href="${esc(owa(all.join(';'), sj, bd))}"><button class="sm p">Email all · Outlook web</button></a><a href="${esc(mto(all.join(','), sj, bd))}"><button class="sm ghost">Email all · mail app</button></a><button class="sm ghost" data-act="copyAllTo">Copy all addresses</button></div>` : ''; })()}<div class="scroll"><table class="stack"><thead><tr><th>Agent</th><th>Contact</th><th>Flights</th><th></th></tr></thead><tbody>${lastDoc.personal.map((p, i) => `<tr><td><b>${esc(p.name)}</b></td><td class="sm">${esc(p.email)}${p.mobile ? `<br>${esc(p.mobile)}` : ''}</td><td class="sm">${esc(p.flights)}</td><td><div class="row">${p.email ? `<a target="_blank" rel="noopener" href="${esc(owa(p.email, p.subject, p.body))}"><button class="sm">Email · Outlook web</button></a><a href="${esc(mto(p.email, p.subject, p.body))}"><button class="sm ghost">Email · mail app</button></a>` : '<span class="mut sm">no email</span>'}${p.mobile ? `<a target="_blank" rel="noopener" href="https://wa.me/${esc(p.mobile.replace(/\D/g, ''))}?text=${encodeURIComponent(p.body)}"><button class="sm g">WhatsApp</button></a>` : ''}<button class="sm ghost" data-act="copyP" data-i="${i}">Copy</button></div></td></tr>`).join('')}</tbody></table></div></div>` : ''}
   <style>${DOCS.CSS}</style><div class="paper"><div class="doc">${lastDoc.body}</div></div>`;
}

/* 8. Setup */
let dirF = 'LC';
/* time box in UTC with the Saudi time (UTC+3) shown beside it, updated as you type */
const ltOf = v => { const n = +String(v).replace(':', ''); if (!/^\d{1,4}$/.test(String(v).replace(':', '').trim()) || n % 100 > 59 || n > 2359) return ''; const m = (Math.floor(n / 100) * 60 + n % 100 + 180) % 1440; return pad(Math.floor(m / 60)) + pad(m % 60); };
const utcBox = (id, v) => `<div style="display:flex;align-items:center;gap:6px"><input id="${id}" inputmode="numeric" value="${esc(hhmm(v))}" style="max-width:90px" oninput="this.parentNode.querySelector('.ltv').textContent=(window.sgsLtOf(this.value)||'--')+' Saudi'"><b class="sm">UTC</b><span class="mut sm ltv">${esc(ltOf(hhmm(v)) || '--')} Saudi</span></div>`;
window.sgsLtOf = ltOf;
function vSetup() {
  const st = staffOf(dirF);
  return `${usersCard()}<div class="grid g2"><form class="card" id="setF"><h2>Shift windows for flight allocation <small>by flight STD in UTC · staff duty times are local</small></h2>
   <p class="mut sm" style="margin:0 0 8px">Main duty shifts (Saudi time): A 0700-1600 · B 1500-0000 · C 2300-0800. Enter the windows in UTC (Saudi time minus 3 hours); the Saudi time is shown beside each box.</p>
   ${['A', 'B', 'C'].map(s => `<div class="fg"><div class="f"><label for="w${s}0">${SHN[s]} ${s} from (UTC)</label>${utcBox('w' + s + '0', S.set.win[s][0])}</div><div class="f"><label for="w${s}1">to (UTC)</label>${utcBox('w' + s + '1', S.set.win[s][1])}</div></div>`).join('')}
   <h2 style="margin-top:14px">Flights each shift sees <small>takeover (T/O) before the window, handover (H/O) after it</small></h2>
   ${['A', 'B', 'C'].map(s => `<div class="fg"><div class="f"><label for="v${s}0">${SHN[s]} ${s} shows from (UTC)</label>${utcBox('v' + s + '0', VIEW(s)[0])}</div><div class="f"><label for="v${s}1">to (UTC)</label>${utcBox('v' + s + '1', VIEW(s)[1])}</div></div>`).join('')}
   <h2 style="margin-top:14px">Email lists</h2>
   <div class="f"><label for="toLC">Load Control reports to</label><input id="toLC" value="${esc(S.set.to.LC)}" placeholder="addresses separated by commas"></div>
   <div class="f"><label for="toFIC">FIC report to</label><input id="toFIC" value="${esc(S.set.to.FIC)}"></div>
   <div class="f"><label for="toALL">OT and attendance to</label><input id="toALL" value="${esc(S.set.to.ALL)}"></div>
   <button class="p">Save settings</button></form>
  <div class="card"><h2>How data flows</h2><div class="al"><span class="dot g"></span><div><b>Monthly:</b> duty manager uploads each function's roster in Roster &amp; duty (LC roster file; TCC view for FIC OAL and the duty manager reference).</div></div><div class="al"><span class="dot g"></span><div><b>Each shift:</b> every LC and FIC supervisor works through My shift: take over, team, delays (each function fills its own part), events, OT and attendance, devices and vehicles, hand over.</div></div><div class="al"><span class="dot g"></span><div><b>Each shift:</b> LC supervisor completes one shift audit and the shift log.</div></div><div class="al"><span class="dot g"></span><div><b>End of day:</b> exports are built from the same records, so nothing is typed twice.</div></div></div></div>
  <div class="card" style="margin-top:16px"><h2>Staff directory <small>email, licences, short name</small><span class="r"><div class="tabs" style="margin:0">${FL.map(f => `<button class="sm" data-act="dirF" data-f="${f}" aria-pressed="${dirF === f}">${f}</button>`).join('')}</div></span></h2>
  <p class="mut sm" style="margin:0 0 8px">Licence checks in allocation now come from the LC training record (LC training tab). The licences column here is only a free-text note.</p>
  ${st.length ? `<div class="scroll" style="max-height:60vh"><table class="stack"><thead><tr><th>Name</th><th>PRN</th><th>Short name</th><th>Email</th><th>Mobile</th><th>Licences</th></tr></thead><tbody>${st.map(s => { const d = S.dir[s.id] || {}; return `<tr><td>${esc(s.name)}<div class="mut sm">${esc(s.group || s.team || '')}</div></td><td>${esc(s.id)}</td><td><input id="ds-${esc(s.id)}" data-act="dir" data-id="${esc(s.id)}" data-f="short" value="${esc(d.short || '')}" placeholder="${esc(sn(s.id))}" style="min-height:36px"></td><td><input id="de-${esc(s.id)}" data-act="dir" data-id="${esc(s.id)}" data-f="email" type="email" value="${esc(d.email || '')}" placeholder="${esc(s.id)}@saudiags.com" style="min-height:36px"></td><td><input id="dm-${esc(s.id)}" data-act="dir" data-id="${esc(s.id)}" data-f="mobile" type="tel" value="${esc(d.mobile || '')}" placeholder="+9665…" style="min-height:36px;width:150px"></td><td><input id="dl-${esc(s.id)}" data-act="dir" data-id="${esc(s.id)}" data-f="lic" value="${esc(d.lic || '')}" style="min-height:36px"></td></tr>`; }).join('')}</tbody></table></div>` : noRoster(dirF)}</div>`;
}

/* readable Excel: column widths from content, filter on the header row */
function niceSheet(X, rows) {
  const ws = X.utils.aoa_to_sheet(rows); const n = Math.max(...rows.map(r => r.length));
  ws['!cols'] = Array.from({ length: n }, (_, i) => ({ wch: Math.min(60, Math.max(8, ...rows.map(r => String(r[i] == null ? '' : r[i]).split('\n').reduce((m, l) => Math.max(m, l.length), 0) + 2))) }));
  if (rows.length > 1) ws['!autofilter'] = { ref: X.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length - 1, c: n - 1 } }) };
  return ws;
}
/* web mail: Outlook on the web compose link (works in the browser, no Outlook app needed) */
const mto = (to, subject, body) => `mailto:${encodeURIComponent(to || '').replace(/%40/g, '@').replace(/%2C/gi, ',')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
const owa = (to, subject, body) => `https://outlook.office.com/mail/deeplink/compose?to=${encodeURIComponent(to || '')}&subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
/* ---------- dialogs ---------- */
function openDlg(inner, onSave) {
  const d = $('#dlg'); d.innerHTML = `<form method="dialog">${inner}</form>`;
  const fm = d.querySelector('form');
  fm.addEventListener('submit', async ev => { if (ev.submitter && ev.submitter.value === 'x') return; ev.preventDefault(); try { await onSave(); d.close(); } catch (e) { toast('Not saved: ' + (e.message || e)); } });
  const c = d.querySelector('#dCancel'); if (c) c.onclick = () => d.close();
  d.showModal();
}
function formDlg(title, fields, onSave) {
  openDlg(`<h3 style="margin:0">${esc(title)}</h3><div class="fg">${fields.map(f => `<div class="f"><label for="x-${f[0]}">${esc(f[1])}</label><input id="x-${f[0]}" ${f[2] ? 'required' : ''} value="${esc(f[3] || '')}"></div>`).join('')}</div><div class="row" style="justify-content:flex-end"><button type="button" class="ghost" id="dCancel">Cancel</button><button class="p">Add</button></div>`,
    () => onSave(Object.fromEntries(fields.map(f => [f[0], $('#x-' + f[0]).value.trim()]))));
}

/* ---------- xlsx ---------- */
let xlsxP;
const loadXLSX = () => xlsxP = xlsxP || loadLib('xlsx.full.min.js', 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js', 'XLSX', 'Could not load the Excel reader');
async function readSheetFile(file, csvText) { const X = await loadXLSX(); const wb = csvText && /\.csv$/i.test(file.name || '') ? X.read(await file.text(), { type: 'string', raw: true }) : X.read(await file.arrayBuffer(), { cellDates: true }); return { X, wb }; }
const cellDate = v => v instanceof Date ? `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}` : null;

function parseRoster(X, wb, func) {
  // Finds a header row with dates (or day numbers 1..31) and reads PRN, name and the daily codes. Works for the LC roster and the TCC view sheets.
  let best = null;
  for (const name of wb.SheetNames) {
    const rows = X.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: null });
    for (let i = 0; i < Math.min(rows.length, 40); i++) {
      const r = rows[i] || []; let first = -1, cnt = 0, mon = null;
      r.forEach((c, j) => { const d = cellDate(c); if (d) { if (first < 0) { first = j; mon = d.slice(0, 7); } cnt++; } });
      if (cnt < 20) { const nums = r.map((c, j) => c === 1 ? j : -1).filter(j => j >= 0); if (nums.length && r[nums[0] + 27] === 28) { first = nums[0]; cnt = 28; } }
      if (cnt >= 20) {
        const staff = [];
        for (const row of rows.slice(i + 1)) {
          if (!row) continue; const idj = row.findIndex((c, j) => j < first && /^1\d{7}$/.test(String(c || '').trim()));
          if (idj < 0) continue; const nm = row.slice(idj + 1, first).find(c => typeof c === 'string' && /[A-Za-z]{2}/.test(c) && !/^(DUTY|TCC_|FIC_)/.test(c));
          const rest = row.slice(idj + 2, first).filter(c => typeof c === 'string');
          const codes = Array.from({ length: 31 }, (_, k) => String(row[first + k] == null ? '' : row[first + k]).trim().toUpperCase());
          if (!codes.some(Boolean)) continue;
          const group = rest.find(c => /^(TCC|FIC)_/.test(c)) || '';
          if (func === 'FIC' && group && !/^FIC_OCC(_OAL)?(_SUP)?$/.test(group)) continue;
          if (func === 'DM' && !/^TCC_DM$/.test(group)) continue;
          if (EXCL.has(String(row[idj]).trim()) || (func !== 'DM' && exclGroup(group))) continue;
          const st = { id: String(row[idj]).trim(), name: String(nm || '').replace(/\s+/g, ' ').trim(), group, team: rest.find(c => /TEAM/i.test(c)) || '', loc: rest.find(c => /Terminal|Hajj|North/i.test(c)) || '', codes };
          st.role = func === 'DM' ? 'DM' : /SUP/.test(group) ? 'SUP' : /OJT/.test(group) ? 'OJT' : '';
          if (!staff.some(s => s.id === st.id)) staff.push(st);
        }
        const fits = func === 'DM' ? /OPS/i.test(name) && !/\(/.test(name) : func === 'FIC' ? /OPS/i.test(name) && !/\(/.test(name) : true;
        if (staff.length && (!best || (fits && !best.fits) || (fits === best.fits && staff.length > best.staff.length))) best = { staff, sheet: name, month: mon, fits };
        break;
      }
    }
  }
  return best;
}
function parseTraining(X, wb) {
  const out = { staff: {}, cols: [], famCols: [], types: {} };
  const val = v => { const d = cellDate(v); if (d) return d; const t = String(v == null ? '' : v).trim(); return !t || /^nil$/i.test(t) || /^not/i.test(t) ? '' : t; };
  for (const name of wb.SheetNames) {
    const lic = /LICEN/i.test(name), fam = /FAMILIAR/i.test(name); if (!lic && !fam) continue;
    const rows = X.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: null });
    const hi = rows.findIndex(r => r && r.some(c => /^PRN$/i.test(String(c || '').trim()))); if (hi < 0) continue;
    const H = rows[hi].map(c => String(c == null ? '' : c).trim()); const pj = H.findIndex(c => /^PRN$/i.test(c)), nj = H.findIndex(c => /^NAME$/i.test(c)), dj = H.findIndex(c => /^DG/i.test(c));
    const air = H.map((c, j) => j > Math.max(pj, nj, dj) && c ? j : -1).filter(j => j >= 0);
    if (lic) { out.cols = air.map(j => tKey(H[j])); const tr = rows[hi + 1] || []; air.forEach(j => { if (tr[j]) out.types[tKey(H[j])] = String(tr[j]).replace(/\s+/g, ' '); }); }
    else out.famCols = air.map(j => tKey(H[j]));
    for (const r of rows.slice(hi + 1)) {
      const id = String((r || [])[pj] || '').trim(); if (!/^1\d{7}$/.test(id)) continue;
      const o = out.staff[id] = out.staff[id] || { name: String(r[nj] || '').replace(/\s+/g, ' ').trim(), lic: {}, fam: [] };
      if (dj >= 0 && val(r[dj]) && (lic || !o.dg)) o.dg = val(r[dj]);
      air.forEach(j => { const v = val(r[j]), A = tKey(H[j]); if (!v) return; if (lic) o.lic[A] = v; else if (/^OK$/i.test(v) && !o.fam.includes(A)) o.fam.push(A); });
    }
  }
  return out;
}
/* Airport DFS export ("FLIGHT SCHEDULE (Operationwise)"): ARRIVAL block on the left, DEPARTURE block on the right, columns not under their headers. Reads departures only. */
function parseDfsOps(rows) {
  let arrC = -1, depC = -1;
  rows.slice(0, 40).forEach(r => (r || []).forEach((v, j) => { const t = String(v || '').replace(/\s+/g, '').toUpperCase(); if (t === 'ARRIVAL' && arrC < 0) arrC = j; if (t === 'DEPARTURE' && depC < 0) depC = j; }));
  if (arrC < 0 || depC < 0 || depC <= arrC) return null;
  const mid = (arrC + depC) / 2, out = [], arr = [], seen = new Set(), fdates = [];
  const isT = v => /^\d{1,2}:\d{2}$/.test(String(v == null ? '' : v).trim()) || (typeof v === 'number' && v > 0 && v < 1) || v instanceof Date;
  const toT = v => v instanceof Date ? v.getHours() * 100 + v.getMinutes() : typeof v === 'number' ? Math.floor(Math.round(v * 1440) / 60) * 100 + Math.round(v * 1440) % 60 : +String(v).trim().replace(':', '');
  const side = (r, j0, j1, isArr) => {
    for (let j = j0; j < Math.min(r.length, j1); j++) {
      const al = r[j]; if (!(typeof al === 'string' && /^[A-Z0-9]{2}$/.test(al.trim()))) continue;
      let k = j + 1, no = '';
      for (; k < Math.min(r.length, j + 6); k++) { const v = String(r[k] == null ? '' : r[k]).trim(); if (v) { if (/^\d{1,4}[A-Z]?$/.test(v)) { no = v; } break; } }
      if (!no) return null;
      let tk = -1; for (let m = k + 1; m < Math.min(r.length, k + 22); m++) if (isT(r[m])) { tk = m; break; }
      if (tk < 0) return null;
      let place = '', rest = r.slice(tk + 1, tk + 12).map(v => String(v == null ? '' : v).trim()).filter(Boolean);
      for (const v of rest) if (/^[A-Z]{3}$/.test(v) && v !== 'UMR') { place = v; break; }
      const um = rest.some(v => /^UMR/i.test(v));
      const mid2 = r.slice(k + 1, tk).map(v => String(v == null ? '' : v).trim()).filter(Boolean);
      const reg = mid2.find(v => /^[A-Z0-9-]{4,7}$/.test(v) && /[A-Z]{2}/.test(v) && !/^[A-Z]\d{2}[A-Z0-9]$/.test(v)) || '';
      const ac = mid2.find(v => /^[A-Z]\d{2}[A-Z0-9]$/.test(v)) || '';
      const dm = mid2.map(v => v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)).find(Boolean), dt = dm ? `${dm[3]}-${pad(+dm[1])}-${pad(+dm[2])}` : ''; if (dt) fdates.push(dt);
      const key = (isArr ? 'A' : 'D') + al.trim() + no + '@' + toT(r[tk]) + '#' + dt; if (seen.has(key)) return null; seen.add(key);
      const f = { al: al.trim(), no, std: toT(r[tk]), d: 0, type: um ? 'UMRAH' : 'SKD', reg, ac }; if (dt) f.dt = dt;
      if (isArr) { f.arr = 1; f.org = place; } else f.dest = place;
      return f;
    }
    return null;
  };
  rows.forEach(r => { if (!r) return; const dp = side(r, Math.ceil(mid), r.length, false); if (dp) out.push(dp); const ar = side(r, 0, Math.ceil(mid), true); if (ar) arr.push(ar); });
  if (!out.length && !arr.length) return null;
  const cnt = {}; fdates.forEach(d => cnt[d] = (cnt[d] || 0) + 1); const top = Object.keys(cnt).sort((x, y) => cnt[y] - cnt[x])[0];
  const res = out.slice(); res.fileDate = top || ''; res.arr = arr; res.dates = Object.keys(cnt).sort(); return res;
}
function parseDFS(X, wb) {
  let best = { flights: [] };
  for (const name of wb.SheetNames) {
    const out = [];
    const rows = X.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: null });
    const ops = parseDfsOps(rows); if (ops) { if (ops.length > best.flights.length) best = { flights: ops, arr: ops.arr, sheet: name, fmt: 'ops', fileDate: ops.fileDate, dates: ops.dates }; continue; }
    // block reader: any (airline, number, time) triples in a row, left block = SKD, right block = UMRAH
    const blocks = {};
    rows.forEach(r => { if (!r) return; for (let j = 0; j < r.length - 2; j++) { const al = r[j], no = r[j + 1], t = r[j + 2]; if (typeof al === 'string' && /^[A-Z0-9]{2}$/.test(al.trim()) && /^\d{1,4}[A-Z]?$/.test(String(no || '').trim()) && (typeof t === 'number' || /^\d{1,2}:?\d{2}$/.test(String(t || '').trim()))) { const tt = typeof t === 'number' ? (t < 1 ? Math.round(t * 1440 / 60) * 100 + Math.round(t * 1440) % 60 : t) : +String(t).replace(':', ''); (blocks[j] = blocks[j] || []).push({ al: al.trim(), no: String(no).trim(), std: tt }); j += 2; } } });
    const keys = Object.keys(blocks).map(Number).sort((a, b) => a - b);
    if (!keys.length) continue;
    keys.forEach((k, bi) => { let prev = -1, d = 0; blocks[k].forEach(f => { if (f.std < prev - 600) d = 1; prev = f.std; if (d && f.std >= 500) return; out.push({ ...f, d, type: bi === 0 ? 'SKD' : 'UMRAH' }); }); });
    if (out.length > best.flights.length) best = { flights: out, sheet: name };
  }
  return best;
}

/* ---------- events ---------- */
document.addEventListener('click', async ev => {
  const b = ev.target.closest('[data-act]'); if (!b || b.tagName === 'SELECT' || b.tagName === 'INPUT') return;
  const a = b.dataset.act, f = S.func;
  if (a.startsWith('uld') && await uldAct(a, b)) return;
  if (a === 'signOut') { logChange('signout', 'session', null, null); signOut(); return; }
  if (a === 'uPw') { const u = b.dataset.u; if (u === 'admin') pwDlg('admin'); else issuePw(u, { name: b.dataset.n || (S.users[u] || {}).name, func: b.dataset.f || (S.users[u] || {}).func }); return; }
  if (a === 'uTog') { const u = S.users[b.dataset.u]; const { _id, ...r } = u; await Store.set('users/' + b.dataset.u, { ...r, active: u.active === false }); toast(u.active === false ? 'Enabled' : 'Disabled'); return; }
  if (a === 'uAdd') { const all = []; FL.forEach(fn => staffOf(fn).forEach(s => all.push([fn + '|' + s.id + '|' + s.name, `${s.name} · ${fn} · ${s.id}`]))); fDlg('Add a supervisor account', [{ k: 'p', label: 'Staff member', type: 'select', req: 1, opts: [['', 'Choose…'], ...all] }], async v => { const [fn, id, n] = v.p.split('|'); await issuePw(id, { name: n, func: fn }); }, { ok: 'Create and show password' }); return; }
  if (a === 'pwCopy') { try { await navigator.clipboard.writeText($('#pwShow').textContent); toast('Copied'); } catch (e) { toast('Select the password and copy it'); } return; }
  if (a === 'clogX') { const X = await loadXLSX(); const wb = X.utils.book_new(); const rows = [['When', 'Who', 'Account', 'Action', 'What', 'Record', 'Field', 'Before', 'After']]; (S.clog || []).slice().sort((x, y) => x.ts.localeCompare(y.ts)).forEach(r => { const ch = r.changes && r.changes.length ? r.changes : [{}]; ch.forEach(c => rows.push([r.at, r.user, r.account, r.action, r.what, r.path, c.k || '', c.from || '', c.to || ''])); }); const ws = niceSheet(X, rows); ws['!cols'] = [16, 22, 12, 9, 22, 30, 14, 40, 40].map(w => ({ wch: w })); ws['!autofilter'] = { ref: 'A1:I' + rows.length }; X.utils.book_append_sheet(wb, ws, 'Change log'); save(`Change_log_${month()}.xlsx`, new Blob([X.write(wb, { bookType: 'xlsx', type: 'array' })])); return; }
  if (a === 'brAdd') { briefDlg(); return; }
  if (a === 'brEd') { briefDlg(b.dataset.id); return; }
  if (a === 'brFl') { const x = shiftFlights(S.shift).find(y => fKey(y) === b.dataset.k); briefDlg(null, { flt: x ? [brFlt(x)] : [] }); return; }
  if (a === 'exRm') { const id = b.dataset.id, al = structuredClone(allocOf(S.shift)); let n = 0; al.extra = (al.extra || []).filter(x => x !== id); Object.keys(al.assign || {}).forEach(k => { const l = al.assign[k].length; al.assign[k] = al.assign[k].filter(x => x.id !== id); n += l - al.assign[k].length; }); if (al.duty) delete al.duty[id]; if (al.note) delete al.note[id]; const st = staffOf(S.func).find(x => x.id === id); if (st && al.sup === st.name) al.sup = ''; saveAlloc(al); render(); toast(`${st ? sn(id) : id} removed from this shift${n ? ' · ' + n + ' flight(s) freed' : ''}`); return; }
  if (a === 'unassign') { const al = structuredClone(allocOf(S.shift)); al.assign[b.dataset.k].splice(+b.dataset.i, 1); saveAlloc(al); render(); }
  if (a === 'auto') autoAllocate();
  if (a === 'arrPick' || a === 'xyPick') {
    const sh = S.shift, arr = a === 'arrPick', L = arr ? shiftArrs(sh) : shiftDeps(sh).filter(x => x.al === 'XY'), al0 = allocOf(sh, 'LC'), cur = new Set(arr ? (al0.arrPick || []) : (al0.xyOut || []));
    if (!L.length) { toast(arr ? 'No arrivals in the DFS for this shift' : 'No XY departures this shift'); return; }
    openDlg(`<h3 style="margin:0">${arr ? 'Arrivals to allocate' : 'XY flights to allocate one by one'}</h3><p class="mut sm">${arr ? 'Ticked arrivals appear in the flight list as tasks (STA in UTC). Untick to remove; their allocation is cleared.' : 'All XY departures of this shift are one task, "XY flights". Tick a flight to take it out of the group and allocate it to someone on its own.'}</p>
      <div class="row" style="gap:6px;margin-bottom:6px"><button type="button" class="sm ghost" onclick="this.closest('form').querySelectorAll('input[name=pk]').forEach(c=>c.checked=true)">Tick all</button><button type="button" class="sm ghost" onclick="this.closest('form').querySelectorAll('input[name=pk]').forEach(c=>c.checked=false)">Untick all</button></div>
      <div class="scroll" style="max-height:50vh">${L.map(x => `<label style="display:flex;gap:10px;align-items:center;padding:5px 0;border-bottom:1px solid var(--line)"><input type="checkbox" name="pk" value="${esc(fKey(x))}" ${cur.has(fKey(x)) ? 'checked' : ''} style="width:auto;min-height:0"><b>${hhmm(x.std)}${x.d ? ' +1' : ''}</b> ${esc(x.al + x.no)} <span class="mut sm">${esc([arr ? 'from ' + (x.org || '?') : x.dest, x.reg, x.ac].filter(Boolean).join(' · '))}</span></label>`).join('')}</div>
      <div class="row" style="justify-content:flex-end;margin-top:10px"><button type="button" class="ghost" id="dCancel">Cancel</button><button class="p">Save</button></div>`,
      async () => { const ks = [...$('#dlg').querySelectorAll('input[name=pk]:checked')].map(c => c.value); const al = structuredClone(allocOf(sh, 'LC'));
        if (arr) { (al.arrPick || []).filter(k => !ks.includes(k)).forEach(k => { delete al.assign[k]; }); al.arrPick = ks; }
        else { const was = al.xyOut || []; al.xyOut = ks; was.filter(k => !ks.includes(k)).forEach(k => { delete al.assign[k]; }); }
        saveAlloc(al); render(); toast(arr ? `${ks.length} arrival(s) in the task list` : `${ks.length} XY flight(s) allocated on their own`); });
    return;
  }
  if (a === 'copyY') copyYesterday();
  if (a === 'iss') { issueDlg(b.dataset.k); return; }
  if (a === 'lead') { leadDlg(); return; }
  if (a === 'chipM') { chipDlg(b.dataset.k, b.dataset.i); return; }
  if (a === 'lineM') { lineDlg(b.dataset.id); return; }
  if (a === 'spread') { lineDlg(b.dataset.id, true); return; }
  if (a === 'issE') { const x = (S.issues || []).find(z => z._id === b.dataset.id); if (x) issueDlg(x.k, x._id); return; }
  if (a === 'kpiTab') { kpiTab = b.dataset.k; render(); return; }
  if (a === 'kpiR') { loadRange(true); return; }
  if (a === 'kpiPer') { kpiP.type = b.dataset.k; render(); return; }
  if (a === 'kpiFn') { kpiFn = b.dataset.k; render(); return; }
  if (a === 'kpiX') { kpiExport(); return; }
  if (a === 'kpiWho') { kpiWhoDlg(b.dataset.id); return; }
  if (a === 'clear') { const al = structuredClone(allocOf(S.shift)); al.assign = {}; saveAlloc(al); render(); }
  if (a === 'cell') cellDialog(b.dataset.id, b.dataset.d);
  if (a === 'otApprove') { const o = S.ot.find(x => x._id === b.dataset.id); const { _id, ...rest } = o; await Store.set('ot/' + _id, { ...rest, status: o.status === 'Approved' ? 'Pending' : 'Approved' }); }
  if (a === 'otDel') await Store.del('ot/' + b.dataset.id);
  if (a === 'jump') { ev.preventDefault(); const el = document.getElementById('st-' + b.dataset.k); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  if (a === 'meSet') meDlg();
  if (a === 'dly') delayDlg(b.dataset.id);
  if (a === 'repo') repoDlg(b.dataset.id);
  if (a === 'addOT') otDlg();
  if (a === 'keepPrev') keepPrevDlg();
  if (a === 'addAtt') attDlg();
  if (a === 'takeover') { const L = logOf(); L.takeover = { by: me() || supOf(S.shift, S.func) || '-', at: nowStamp() }; const al = allocOf(S.shift); if (!al.sup && me() && staffOf(f).some(s => s.name === me())) { const n = structuredClone(al); n.sup = me(); saveAlloc(n); L.takeover.setSup = 1; } if (!me()) meDlg(); await saveLog(L); toast('Take-over recorded'); }
  if (a === 'addEv') fDlg('Shift event · ' + FUNCS[f].name, [{ k: 't', label: 'What happened', req: 1, type: 'textarea', ph: 'e.g. JED APT HOLD 0702Z, affected flights …' }, byField()], async v => { setMe(v.by); const L = logOf(); L.events = [...(L.events || []), { t: v.t, by: v.by, at: nowStamp() }]; await saveLog(L); }, { ok: 'Add event' });
  if (a === 'brief') { const L = logOf(); if (L.brief) delete L.brief; else L.brief = { by: me() || '-', at: nowStamp() }; await saveLog(L); toast(L.brief ? 'Shift briefing recorded' : 'Briefing tick removed'); return; }
  if (a === 'otSkip') { const L = logOf(); if (L.otSkip) delete L.otSkip; else L.otSkip = { by: me() || '-', at: nowStamp() }; await saveLog(L); toast(L.otSkip ? 'Overtime step skipped' : 'Skip removed'); return; }
  if (a === 'opsNormal') { const L = logOf(); L.events = [...(L.events || []), { t: 'All ops normal', by: me() || '-', at: nowStamp() }]; await saveLog(L); }
  if (a === 'evEdit') { const i = +b.dataset.i, e = (logOf().events || [])[i]; if (!e) return;
    fDlg('Edit event', [{ k: 't', label: 'Event', type: 'textarea', req: 1, val: e.t }], async v => { if (!v.t) throw new Error('Write the event, or use × to remove it'); const L = logOf(), ev = [...(L.events || [])]; if (!ev[i]) throw new Error('This event was removed meanwhile'); if (ev[i].t === v.t) return; ev[i] = { ...ev[i], t: v.t, edBy: me() || (SESSION && SESSION.name) || '', edAt: nowStamp() }; L.events = ev; await saveLog(L); toast('Event updated'); }); return; }
  if (a === 'evDel') { const L = logOf(); L.events = (L.events || []).filter((_, i) => i !== +b.dataset.i); await saveLog(L); }
  if (a === 'eqAdd') fDlg('Device or vehicle', [{ k: 'item', label: 'Item', req: 1, ph: 'e.g. HZR-3790 supervisor car, radio C7 office' }, { k: 'status', label: 'Status', type: 'select', opts: ['OK', 'U/S', 'Missing', 'Damaged', 'With maintenance'] }, { k: 'remarks', label: 'Remarks' }], async v => { const L = logOf(); L.equip = [...equipOf().map(({ carried, ...e }) => e), v]; L.equipChk = null; await saveLog(L); }, { ok: 'Add item' });
  if (a === 'eqDel') { const L = logOf(); L.equip = equipOf().map(({ carried, ...e }) => e).filter((_, i) => i !== +b.dataset.i); await saveLog(L); }
  if (a === 'eqChk') { const L = logOf(); L.equip = equipOf().map(({ carried, ...e }) => e); L.equipChk = { by: me() || '-', at: nowStamp() }; await saveLog(L); toast('Devices and vehicles confirmed'); }
  if (a === 'handover') { const L = logOf(); const n = $('#hoN'), p = $('#hoP'); if (n) L.notes = n.value; if (p) L.pending = p.value; L.handover = { done: true, by: me() || '-', at: nowStamp() }; await saveLog(L); toast('Handed over'); }
  if (a === 'hoUndo') { const L = logOf(); L.handover = null; await saveLog(L); }
  if (a === 'attDel') await Store.del('att/' + b.dataset.id);
  if (a === 'au') { const k = b.dataset.k; auditDraft.items[k] = { ...(auditDraft.items[k] || {}), r: b.dataset.r }; keepAuditFields(); render(); }
  if (a === 'exSel') { exSel = b.dataset.k; render(); }
  if (a === 'rMode') { rMode = b.dataset.m; render(); }
  if (a === 'tAir') { tAir = b.dataset.k === tAir ? '' : b.dataset.k; render(); }
  if (a === 'exShift') { exShift = b.dataset.s; render(); }
  if (a === 'dirF') { dirF = b.dataset.f; render(); }
  if (a === 'shareImg') {
    toast('Making the picture…');
    try {
      const h2c = await loadLib('html2canvas.min.js', 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js', 'html2canvas', 'Could not load the picture maker');
      const src = document.querySelector('.paper .doc'), box = document.createElement('div'); /* fixed phone-friendly width so text stays big when opened in WhatsApp */
      box.className = 'paper'; box.style.cssText = 'position:fixed;left:-12000px;top:0;width:' + (exSel === 'lcAllocation' ? 620 : 794) + 'px;background:#fff;padding:0;margin:0;border:0;box-shadow:none;max-height:none;overflow:visible';
      if (typeof DOCS !== 'undefined' && DOCS.CSS) { const st = document.createElement('style'); st.textContent = DOCS.CSS; box.appendChild(st); }
      const el = src.cloneNode(true); el.style.maxWidth = 'none'; el.style.margin = '0'; if (exSel === 'lcAllocation') el.style.padding = '16px 14px'; box.appendChild(el); document.body.appendChild(box);
      let cv; try { if (document.fonts && document.fonts.ready) await document.fonts.ready; cv = await h2c(el, { scale: 2, backgroundColor: '#ffffff', useCORS: true, windowWidth: 620 }); } finally { box.remove(); }
      const blob = await new Promise(r => cv.toBlob(r, 'image/png')); const name = lastDoc.file + '.png';
      const file = new File([blob], name, { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file], title: lastDoc.title }); return; } catch (e) { if (e.name === 'AbortError') return; } }
      save(name, blob); toast('Picture saved: post it in the shift WhatsApp group or attach it to the email');
    } catch (e) { toast('Picture failed: ' + (e.message || e)); }
    return;
  }
  if (a === 'dlHtml') save(lastDoc.file + '.html', DOCS.wrap(lastDoc.title, lastDoc.body.replace(/^/, ''), BRAND.logoColor));
  if (a === 'dlPdf') { let el = document.querySelector('.paper .doc'); if (!el && lastDoc && lastDoc.body) { el = document.createElement('div'); el.className = 'doc'; el.innerHTML = lastDoc.body; } if (!el) return toast('Open the report preview first'); toast('Making the PDF…'); try { save(lastDoc.file + '.pdf', await docPdf(el, lastDoc.file, lastDoc.title)); toast('PDF saved'); } catch (e) { toast('PDF failed: ' + (e.message || e)); } return; }
  if (a === 'dlXlsx') { const X = await loadXLSX(); const wb = X.utils.book_new(); lastDoc.sheets.forEach(s => X.utils.book_append_sheet(wb, niceSheet(X, s.rows), s.name.slice(0, 31))); save(lastDoc.file + '.xlsx', new Blob([X.write(wb, { type: 'array', bookType: 'xlsx' })])); }
  if (a === 'copyTxt') copy(lastDoc.text);
  if (a === 'copyAllTo') { copy([...new Set(lastDoc.personal.map(p => p.email).filter(Boolean))].join('; ')); }
  if (a === 'copyP') { const p = lastDoc.personal[+b.dataset.i]; copy(`To: ${p.email}\nSubject: ${p.subject}\n\n${p.body}`); }
  if (a === 'rExport') { const X = await loadXLSX(), m = month(), days = new Date(+m.slice(0, 4), +m.slice(5), 0).getDate(); const rows = [['PRN', 'Name', 'Group', ...Array.from({ length: days }, (_, i) => i + 1)], ...staffOf(f).map(s => [s.id, s.name, s.group || s.team || '', ...Array.from({ length: days }, (_, i) => codeFor(f, s, `${m}-${pad(i + 1)}`))])]; const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, niceSheet(X, rows), f + ' ' + m); save(`${f}_Roster_${m}_with_changes.xlsx`, new Blob([X.write(wb, { type: 'array', bookType: 'xlsx' })])); }
  if (a === 'mExport') { const X = await loadXLSX(); const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, niceSheet(X, [['Date', 'Name', 'PRN', 'Function', 'Duty', 'Flight', 'Reason', 'From', 'To', 'Minutes', 'Supervisor', 'Status'], ...(S.monthOT || []).sort((x, y) => x.date.localeCompare(y.date)).map(o => [o.date, o.name, o.prn, o.func, o.duty, o.flight, o.reason, o.from, o.to, +o.mins, o.sup, o.status])]), 'Overtime'); X.utils.book_append_sheet(wb, niceSheet(X, [['Date', 'PRN', 'Name', 'Function', 'Shift', 'Status', 'Remarks', 'Reported by'], ...(S.monthAtt || []).sort((x, y) => x.date.localeCompare(y.date)).map(a => [a.date, a.prn, a.name, a.func, a.duty, a.status, a.remarks, a.by])]), 'Attendance'); save(`OT_Attendance_LC_FIC_${month()}.xlsx`, new Blob([X.write(wb, { type: 'array', bookType: 'xlsx' })])); }
  if (a === 'addFlt') formDlg('Add flight to DFS', [['al', 'Airline code', 1], ['no', 'Number', 1], ['std', 'STD (HHMM, UTC)', 1], ['type', 'Type (SKD / UMRAH)', 1, 'SKD'], ['dest', 'Destination']], async v => { const d = structuredClone(S.dfs || { date: S.date, flights: [] }); const nf = { al: v.al.toUpperCase(), no: v.no, std: +v.std.replace(':', ''), d: 0, type: /UM/i.test(v.type) ? 'UMRAH' : 'SKD', dest: v.dest.toUpperCase(), man: 1 }; d.flights.push(nf); d.removed = (d.removed || []).filter(x => x !== fKey(nf)); await Store.set('dfs/' + S.date, { ...d, at: nowStamp() }); });
  if (a === 'delFlt') { const d = structuredClone(S.dfs); d.flights = d.flights.filter(x => fKey(x) !== b.dataset.k); d.removed = [...new Set([...(d.removed || []), b.dataset.k])]; const { _id, ...dr } = d; await Store.set('dfs/' + S.date, dr); }
});
function keepAuditFields() { const g = id => ($('#' + id) || {}).value; if ($('#auS')) { auditDraft.staffId = g('auS'); auditDraft.flight = g('auFl'); auditDraft.action = g('auA'); auditDraft.sup = g('auSup'); } }
let textT;
document.addEventListener('change', async ev => {
  const t = ev.target, a = t.dataset.act;
  if (a === 'uldAl') { S.uldAl = t.value; t.blur(); render(); return; }
  if (a === 'hoAck') { const L = logOf(), k = t.dataset.k, ack = { ...(L.hoAck || {}) }; if (t.checked) ack[k] = { by: me() || supOf(S.shift, S.func) || '-', at: nowStamp() }; else delete ack[k]; L.hoAck = ack; await saveLog(L); return; }
  if (t.id === 'cDate') { if (!t.value) return; S.date = t.value; S.alloc = {}; S.dfs = S.fic = S.lcrep = null; S.ot = S.att = S.audits = S.delays = S.repos = S.delaysPrevC = []; S.logs = {}; t.blur(); subscribe(); render(); return; }
  if (t.id === 'kpiFrom' || t.id === 'kpiTo') { kpiP[t.id === 'kpiFrom' ? 'from' : 'to'] = t.value; t.blur(); render(); return; }
  if (t.id === 'cFunc') { S.func = t.value; savePrefs(); t.blur(); render(); return; }
  if (t.id === 'rg') { rg = t.value; t.blur(); render(); return; }
  if (t.id === 'auS') { keepAuditFields(); t.blur(); render(); return; }
  if (a === 'assign' && t.value) { const al = structuredClone(allocOf(S.shift)); const k = t.dataset.k; al.assign[k] = al.assign[k] || []; if (!al.assign[k].some(x => x.id === t.value)) al.assign[k].push({ id: t.value, role: pendRole[k] || '' }); delete pendRole[k]; t.blur(); saveAlloc(al); render(); }
  if (a === 'pracD') { const k = t.dataset.k, [, id, al] = k.match(/-(1\d{7})-([A-Z0-9]+)$/) || [], cur = S.prac[k] || { kind: 'prac', period: k.split('-' + id)[0], id, al }; const { _id, ...n } = { ...cur, [t.dataset.f]: t.value, by: me(), at: nowStamp() }; S.prac[k] = { ...n, _id: k }; await Store.set('prac/' + k, n); toast('Saved'); t.blur(); render(); return; }
  if (a === 'fst') { const k = t.dataset.k, v = t.value; t.blur();
    const setF = () => { const al = structuredClone(allocOf(S.shift)); al.fst = al.fst || {}; if (v) al.fst[k] = v; else delete al.fst[k]; saveAlloc(al); };
    const dfsSet = async etd => { if (!S.dfs) return; const d = structuredClone(S.dfs); const fl = d.flights.find(x => fKey(x) === k); if (!fl) return; if (etd == null) delete fl.etd; else fl.etd = etd; const { _id, ...r } = d; await Store.set('dfs/' + S.date, { ...r, at: nowStamp() }); };
    if (v === 'DLY') { const cur = ((S.dfs && S.dfs.flights) || []).find(x => fKey(x) === k);
      const offs = DLY_DAYS.map(n => [String(n), n === 0 ? `Same day as STD (${fmtD(S.date)})` : `${n === 1 ? 'Next day' : '+' + n + ' days'} (${fmtD(addDays(S.date, n))})`]);
      fDlg('Delayed flight · ' + (cur ? fName(cur) : k), [{ k: 'etd', label: 'New ETD (HHMM, UTC)', req: 1, ph: 'e.g. 1630', val: cur && cur.etd != null ? hhmm(cur.etd) : '' }, { k: 'off', label: 'ETD date (UTC)', type: 'select', val: String(cur && cur.etdD != null ? cur.etdD : 0), opts: offs }], async w => { const e = +String(w.etd).replace(':', ''); if (!/^\d{3,4}$/.test(String(w.etd).replace(':', '')) || e % 100 > 59 || e > 2359) throw new Error('Write the time as HHMM, e.g. 1630'); const off = +w.off || 0; if (cur && !off && e < cur.std) throw new Error('This ETD is before the STD: pick "Next day" if it departs after 2359 UTC'); setF(); const c = await dlySet(k, e, off); setTimeout(() => toast(c ? `Delay saved. The flight is added to ${fmtD(c.date)} for that day's allocation.` : 'Delay saved. If the new ETD falls in the next shift, the flight also shows there.'), 1200); render(); }, { ok: 'Save delay', pre: '<p class="mut sm" style="margin:0">Log the delay code and reason with "Add delay" on My shift as usual. If the flight now leaves after 2359 UTC, choose the date.</p>' });
      render(); return; }
    setF(); if (v !== 'DLY') { const cur = ((S.dfs && S.dfs.flights) || []).find(x => fKey(x) === k); if (cur && cur.etd != null && !v) await dlySet(k, null, 0); } render(); return; }
  if (a === 'role') { const k = t.dataset.k, al = structuredClone(allocOf(S.shift)); const as = al.assign[k] || []; const last = as[as.length - 1];
    if (last && !last.role) { last.role = t.value; delete pendRole[k]; saveAlloc(al); toast(`${sn(last.id)} set as ${t.value || 'normal'}`); } else { if (t.value) pendRole[k] = t.value; else delete pendRole[k]; toast(t.value ? `Now pick the staff for ${t.value}` : 'Role cleared'); } t.blur(); render(); }
  if (a === 'duty') { const al = structuredClone(allocOf(S.shift)); al.duty = al.duty || {}; const ex = S.func === 'FIC' ? posList(al.duty[t.dataset.id]).slice(1).filter(x => x !== t.value) : []; if (t.value) al.duty[t.dataset.id] = [t.value, ...ex].join(' + '); else delete al.duty[t.dataset.id]; if (!t.value || !ex.length) { if (al.multiWhy) delete al.multiWhy[t.dataset.id]; } if (t.value === 'Supervisor') al.sup = (staffOf(S.func).find(s => s.id === t.dataset.id) || {}).name || al.sup; t.blur(); saveAlloc(al); render(); }
  if (a === 'sup') { const al = structuredClone(allocOf(S.shift)); al.sup = t.value; t.blur(); saveAlloc(al); render(); }
  if (a === 'extra' && t.value) { const al = structuredClone(allocOf(S.shift)); al.extra = [...new Set([...(al.extra || []), t.value])]; t.blur(); saveAlloc(al); render(); toast('Added. Log the overtime in Overtime & attendance.'); }
  if (a === 'note' || a === 'text') { const al = structuredClone(allocOf(S.shift)); if (a === 'note') { al.note = al.note || {}; al.note[t.dataset.id] = t.value; } else al[t.dataset.f] = t.value; saveAlloc(al); }
  if (a === 'attSet') { t.blur(); await attGate(t.dataset.id, t.value); return; }
  if (a === 'eqStat' || a === 'eqRem' || a === 'eqLoc') { const L = logOf(); const eq = equipOf().map(({ carried, ...e }) => ({ ...e, loc: eqLocOf(e) })); eq[+t.dataset.i][a === 'eqStat' ? 'status' : a === 'eqLoc' ? 'loc' : 'remarks'] = a === 'eqLoc' ? t.value.trim().toUpperCase() : t.value; L.equip = eq; L.equipChk = null; t.blur(); await saveLog(L); return; }
  if (a === 'logf') { const L = logOf(); L[t.dataset.f] = t.value; await saveLog(L); toast('Saved'); return; }
  if (a === 'ficOld') { const d = structuredClone(S.fic || { shifts: {}, delays: [], repos: [] }); d.date = S.date; d.shifts[t.dataset.s] = { ...(d.shifts[t.dataset.s] || {}), [t.dataset.f]: t.value }; S.fic = d; await Store.set('fic/' + S.date, d); toast('FIC log saved'); }
  if (a === 'dir') { const cur = S.dir[t.dataset.id] || { id: t.dataset.id, kind: 'staff' }; const n = { ...cur, [t.dataset.f]: t.value.trim() }; S.dir[t.dataset.id] = n; await Store.set('dir/' + t.dataset.id, n); buildShort(); toast('Saved'); }
  if (a === 'aun') { auditDraft.items[t.dataset.k] = { ...(auditDraft.items[t.dataset.k] || {}), n: t.value }; }
  if (t.id === 'trnFile' && t.files[0]) {
    try { const { X, wb } = await readSheetFile(t.files[0]); const r = parseTraining(X, wb), trnName = t.files[0].name; const n = Object.keys(r.staff).length; if (!n) throw new Error('No LICENSE RECORD / STAFF FAMILIARITY rows with PRN found');
      openDlg(`<h3 style="margin:0">Replace the LC training record?</h3><p>${n} staff found: licences for ${esc(r.cols.join(', '))}; familiarity for ${r.famCols.length} airlines.</p><div class="row" style="justify-content:flex-end"><button type="button" class="ghost" id="dCancel">Cancel</button><button class="p">Load record</button></div>`,
        async () => { await Store.set('training/lc', { ...r, file: trnName, at: nowStamp() }); toast('Training record loaded'); });
    } catch (e) { toast(e.message); } t.value = '';
  }
  if ((t.id === 'rFile' || t.id === 'dmFile') && t.files[0]) {
    const RF = t.id === 'dmFile' ? 'DM' : S.func, RN = RF === 'DM' ? 'duty manager' : FUNCS[RF].name;
    try { const { X, wb } = await readSheetFile(t.files[0]); const r = parseRoster(X, wb, RF); if (!r) throw new Error('No staff rows with PRN and daily codes found');
      const m = r.month || month(), rfName = t.files[0].name;
      openDlg(`<h3 style="margin:0">Load ${esc(RN)} roster?</h3><p>${r.staff.length} staff found on sheet <b>${esc(r.sheet)}</b> for <b>${esc(m)}</b>. This replaces the current ${esc(RN)} roster for that month. Duty changes already logged stay on top of it.</p><p class="mut sm">First rows: ${r.staff.slice(0, 4).map(s => esc(s.name) + ' ' + esc(s.codes.slice(0, 5).join(' '))).join(' · ')}</p><div class="row" style="justify-content:flex-end"><button type="button" class="ghost" id="dCancel">Cancel</button><button class="p">Load roster</button></div>`,
        async () => { const old = Object.keys(S.rmeta).length; for (let p = 0, i = 0; i < r.staff.length || p === 0; i += 60, p++) await Store.set(`roster/${m}-${RF}-${p}`, { month: m, func: RF, part: p, staff: r.staff.slice(i, i + 60), file: rfName, at: nowStamp() }); for (let p = Math.ceil(r.staff.length / 60); p < 8; p++) await Store.del(`roster/${m}-${RF}-${p}`); toast('Roster loaded'); });
    } catch (e) { toast(e.message); } t.value = '';
  }
  if (t.id === 'dfsFile' && t.files[0]) { await dfsUpload(t.files[0]); t.value = ''; }
});
document.addEventListener('input', ev => { const t = ev.target; if (t.id === 'lu') { const w = $('#lwW'); if (w) w.hidden = t.value.trim().toLowerCase() !== 'admin'; return; } if (t.id === 'clogQ') { clogQ = t.value; clearTimeout(textT); textT = setTimeout(() => { const p = t.selectionStart; render(); requestAnimationFrame(() => { const q = $('#clogQ'); if (q) { q.focus(); q.setSelectionRange(p, p); } }); }, 350); return; } if (t.id === 'tq') { tq = t.value; clearTimeout(textT); textT = setTimeout(() => { focusId = 'tq'; t.blur(); render(); }, 350); } if (t.id === 'rq') { rq = t.value; clearTimeout(textT); textT = setTimeout(() => { focusId = 'rq'; t.blur(); render(); }, 350); } });
document.addEventListener('submit', async ev => {
  const fm = ev.target;
  if (fm.id === 'uldSetF') { ev.preventDefault(); const types = $('#uldTypes').value.split(',').map(x => x.trim().toUpperCase()).filter(Boolean), cats = {}; $('#uldCats').value.split('\n').forEach(l => { const m = l.match(/^\s*([*A-Z0-9]{1,3})\s*:\s*(.+)$/i); if (m) cats[m[1].toUpperCase()] = m[2].split(',').map(x => x.trim().toUpperCase()).filter(Boolean); }); await Store.set('settings/uld', { ...(S.uldSet || {}), types, cats }); toast('ULD settings saved'); return; }
  if (fm.id === 'admF') { ev.preventDefault(); const p1 = $('#ap1').value, p2 = $('#ap2').value; if (p1 !== p2) return toast('The two passwords differ'); if (S.users.admin) return toast('Admin already exists'); await setPassword('admin', { role: 'admin', name: 'Admin' }, p1); toast('Admin account created. Sign in now.'); return; }
  if (fm.id === 'myPwF') { ev.preventDefault(); try { await saveMyPw(); } catch (e) { toast(e.message || e); } return; }
  if (fm.id === 'logF') { ev.preventDefault(); try { await signIn($('#lu').value, $('#lp').value, $('#lw') ? $('#lw').value : ''); } catch (e) { toast(e.message); } return; }
  if (fm.id === 'kpiF') { ev.preventDefault(); const w = {}, prac = []; fm.querySelectorAll('.kw').forEach(i => { if (i.value !== '' && +i.value !== 1) w[i.dataset.al] = +i.value; }); const pf = {}; fm.querySelectorAll('.kp').forEach(i => { if (i.value) pf[i.dataset.al] = i.value; });
    try { await Store.set('settings/kpi', { w, prac: [], pf, pracPts: +$('#kpP').value || 0, hoClose: Math.min(1, Math.max(0, +($('#kpH') || {}).value || 0)), pen: Object.fromEntries([...Object.keys(ISS), 'pracLate'].map(k => [k, +$('#kpn-' + k).value || 0])) }); toast('Weights saved'); } catch (e) { toast('Not saved: ' + (e.message || e)); } return; }
  if (!['auF', 'setF'].includes(fm.id)) return; ev.preventDefault();
  const f = S.func, g = id => $('#' + id).value.trim();
  try {
    if (fm.id === 'auF') { keepAuditFields(); const st = staffOf('LC').find(s => s.id === auditDraft.staffId); localStorage.setItem('sgs-me', auditDraft.sup);
      const ed = auditDraft.editId ? S.audits.find(x => x._id === auditDraft.editId) : null; await Store.set('audit/' + (ed ? ed._id : uid()), { ...(ed ? { edBy: me() || auditDraft.sup, edAt: nowStamp() } : {}), date: ed ? ed.date : S.date, month: ed ? ed.month : month(), shift: ed ? ed.shift : S.shift, sup: auditDraft.sup, staffId: st.id, name: st.name, prn: st.id, flight: auditDraft.flight.toUpperCase(), items: auditDraft.items, action: auditDraft.action, at: ed ? ed.at : nowStamp() }); Object.assign(auditDraft, { items: {}, staffId: '', flight: '', action: '', editId: '' }); toast(ed ? 'Audit updated' : 'Audit saved'); location.hash = 'shift'; }
    if (fm.id === 'setF') { const n = v => +String(v).replace(':', '') || 0; await Store.set('settings/main', { win: Object.fromEntries(['A', 'B', 'C'].map(s => [s, [n(g('w' + s + '0')), n(g('w' + s + '1'))]])), view: Object.fromEntries(['A', 'B', 'C'].map(s => [s, [n(g('v' + s + '0')), n(g('v' + s + '1'))]])), to: { LC: g('toLC'), FIC: g('toFIC'), ALL: g('toALL') } }); toast('Settings saved'); }
    document.activeElement && document.activeElement.blur(); render();
  } catch (e) { toast('Not saved: ' + (e.message || e)); }
});
// never redraw while a mouse button or finger is down: a redraw between press and release swallowed the click on Save and the form fell back to the old values
document.addEventListener('pointerdown', () => { ptrDown = true; }, true);
const ptrUp = () => { if (!ptrDown) return; setTimeout(() => { ptrDown = false; if (ptrMissed) { ptrMissed = false; render(); } }, 0); };
document.addEventListener('pointerup', ptrUp, true); document.addEventListener('pointercancel', ptrUp, true);
document.addEventListener('focusout', ev => { const r = ev.relatedTarget; if (r && r.closest && r.closest('#main form')) return; setTimeout(() => { if (ptrDown) { ptrMissed = true; return; } if (!document.activeElement || !$('#main').contains(document.activeElement) || !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) render(); }, 50); });
$('#cShift').addEventListener('click', ev => { const b = ev.target.closest('button'); if (!b) return; S.shift = b.dataset.s; exShift = null; savePrefs(); render(); });

let dl = null;
async function save(filename, data) {
  if (!dl) { toast('Downloads are not available in this view'); return; }
  try { await dl.save({ filename, data }); toast('Saved ' + filename); } catch (e) { if (e && e.code !== 'declined') toast('Could not save: ' + (e.message || e.code)); }
}
async function copy(t) { try { await navigator.clipboard.writeText(t); toast('Copied, paste it into your email'); } catch (e) { toast('Copy was blocked here'); } }

/* ---------- Staff logins: my flights log, allocation receipt, requests, occurrence reports ----------
   Collections (all carry date + month):
   flog/{date}-{prn}-{flight key}  one per agent per flight: loadsheet time, edition, LMCs, MVT time, problem + note
   ack/{date}-{func}-{shift}-{prn} allocation received
   req/{id}                        OT / excuse / swap / 1-day vacation requests, approved or rejected by a supervisor
   occ/{id}                        occurrence report under a flight or task, reviewed by a supervisor */
const isStaff = () => !!(SESSION && SESSION.role === 'staff');
const P2 = () => !!(S.phase && S.phase.staff);
const PROB = { '': 'No problem', pax: 'Late or wrong pax / bag figures', fuel: 'Late or changed fuel figures', cargo: 'Late cargo / mail figures', lmc: 'Last-minute changes from the airline', sys: 'System down or slow', comm: 'Airline / station communication', crew: 'Crew request or change', other: 'Other' };
const OCC = { figures: 'Wrong or late figures from the airline', system: 'System or equipment problem', safety: 'Safety / near-miss', complaint: 'Complaint (airline, crew or staff)', delay: 'Delay risk', other: 'Other' };
const REQ = { OT: 'Overtime', 'EXCUSE IN': 'Excuse in (late arrival)', 'EXCUSE OUT': 'Excuse out (leave early)', SWAP: 'Shift swap', VAC: 'Vacation, 1 day' };
const RSTAT = { Pending: 'am', Approved: 'g', Rejected: 'bad' };
const safeK = s => String(s).replace(/[^A-Za-z0-9-]/g, '_');
S.flog = []; S.ack = []; S.occ = []; S.reqP = []; S.reqMine = []; S.reqMonth = [];

/* data */
const _subscribe0 = subscribe;
subscribe = function () {
  _subscribe0();
  const m = month();
  Store.watchQuery('flog', 'date', S.date, d => { S.flog = d; render(); });
  Store.watchQuery('ack', 'date', S.date, d => { S.ack = d; render(); });
  Store.watchQuery('occ', 'month', m, d => { S.occ = d; render(); });
  Store.watchQuery('req', 'status', 'Pending', d => { S.reqP = d; render(); });
  Store.watchQuery('req', 'month', m, d => { S.reqMonth = d; render(); });
  Store.watchQuery('pwreq', 'kind', 'pwreq', d => { S.pwreq = d; render(); });
  Store.watchDoc('settings/phase', d => { S.phase = d || {}; render(); });
  S._reqW = false;
};
function watchMine() { if (S._reqW || !isStaff()) return; S._reqW = true; Store.watchQuery('req', 'staffId', SESSION.prn, d => { S.reqMine = d; render(); }); }

/* what one agent has on a date: per shift, the flights and duty from the saved allocation */
function myDay(prn, func = 'LC') {
  const out = [];
  for (const sh of SH_ORDER) {
    const al = S.alloc[func + sh]; if (!al) continue;
    const dfs = shiftFlights(sh), fl = [];
    Object.entries(al.assign || {}).forEach(([k, as]) => {
      const a = (as || []).find(x => x.id === prn); if (!a) return;
      const x = dfs.find(f => fKey(f) === k), m = k.match(/^([A-Z0-9]{2})([A-Z0-9]+)-(\d+)/);
      fl.push({ k, flt: x ? fName(x) : (m ? m[1] + m[2] : k), std: x ? x.std : (m ? +m[3] : 0), d: x ? x.d : k.includes('+'), role: a.role || '', fst: (al.fst || {})[k] || '', x });
    });
    fl.sort((a, b) => (a.d || 0) - (b.d || 0) || a.std - b.std);
    const duty = (al.duty || {})[prn] || '';
    if (fl.length || duty || al.sup === (BYPRN(prn) || {}).name) out.push({ sh, al, fl, duty, sup: al.sup });
  }
  return out;
}
const BYPRN = prn => { for (const f of FL) { const s = staffOf(f).find(x => x.id === prn); if (s) return s; } return null; };
const flogOf = (prn, k) => S.flog.find(l => l.staffId === prn && l.fkey === k);
const ackOf = (prn, sh, f = 'LC') => S.ack.find(a => a.staffId === prn && a.shift === sh && a.func === f);
const mins = t => { const m = String(t || '').match(/^(\d{1,2}):?(\d{2})$/); return m ? +m[1] * 60 + +m[2] : null; };
const stdMin = std => Math.floor(std / 100) * 60 + std % 100;

/* staff page */
function vMe() {
  watchMine();
  const prn = SESSION.prn, func = SESSION.func || 'LC', st = BYPRN(prn), code = st ? codeFor(func, st, S.date) : '';
  const days = myDay(prn, func), p2 = P2();
  const blocks = days.map(({ sh, fl, duty, sup }) => {
    const ak = ackOf(prn, sh, func);
    const rows = fl.map(f => { const l = flogOf(prn, f.k), canx = f.fst === 'CANX' || f.fst === 'XXLD';
      return `<div class="ev" style="align-items:flex-start"><div style="flex:1"><b>${hhmm(f.std)}${f.d ? '<small class="mut"> +1</small>' : ''} · ${esc(f.flt)}</b>${f.role ? ` <span class="tag">${esc(f.role)}</span>` : ''}${f.fst ? ` <span class="tag bad">${esc(f.fst)}</span>` : ''}
        ${!p2 ? '' : l ? `<div class="sm okline">✓ LS ${esc(l.ls || '-')} · edition ${esc(l.ed || '-')} · LMC ${esc(l.lmc || '0')} · MVT ${esc(l.mvt || '-')}${l.prob ? ` · <b class="w">${esc(PROB[l.prob] || l.prob)}</b>` : ''}${l.note ? ` · ${esc(l.note)}` : ''}</div>` : canx ? '' : '<div class="sm mut">Not logged yet</div>'}
        ${efMine(f, func)}${tfMine(f, sh, func)}${occFor(prn, f.flt).map(o => `<div class="sm">⚑ ${esc(OCC[o.type] || o.type)} · <span class="tag ${o.status === 'Open' ? 'am' : 'g'}">${esc(o.status === 'Open' ? 'With supervisor' : 'Reviewed')}</span>${o.act ? ` · ${esc(o.act)}` : ''}</div>`).join('')}</div>
        <div class="row" style="gap:6px;flex-wrap:wrap">${canx ? '' : efBtn(f) + tfBtn(f, sh, func)}${canx || !p2 ? '' : `<button class="sm ${l ? 'ghost' : 'p'}" data-act="stLog" data-k="${esc(f.k)}" data-sh="${sh}" data-flt="${esc(f.flt)}" data-std="${f.std}">${l ? 'Edit' : 'Log flight'}</button>`}${p2 ? `<button class="sm ghost" data-act="stOcc" data-sh="${sh}" data-flt="${esc(f.flt)}" title="Report an occurrence on this flight">⚑ Report</button>` : ''}</div></div>`; }).join('');
    const dutyRow = duty ? `<div class="ev"><div style="flex:1"><b>Task: ${esc(duty)}</b>${occFor(prn, duty).map(o => `<div class="sm">⚑ ${esc(OCC[o.type] || o.type)} · <span class="tag ${o.status === 'Open' ? 'am' : 'g'}">${esc(o.status === 'Open' ? 'With supervisor' : 'Reviewed')}</span>${o.act ? ` · ${esc(o.act)}` : ''}</div>`).join('')}</div>${p2 ? `<button class="sm ghost" data-act="stOcc" data-sh="${sh}" data-flt="${esc(duty)}">⚑ Report</button>` : ''}</div>` : '';
    return `<div class="card"><h2>${SHN[sh]} shift ${esc(sh)} <small>${fl.length} flight${fl.length === 1 ? '' : 's'}${sup ? ' · supervisor ' + esc(sup) : ''}</small><span class="r">${ak ? `<span class="okline sm">✓ Received ${esc(ak.at)}</span>` : `<button class="sm p" data-act="stAck" data-sh="${sh}">I have received my allocation</button>`}</span></h2>
      ${rows || ''}${dutyRow}${!fl.length && !duty ? '<p class="mut">You are supervising this shift.</p>' : ''}
      <p class="mut sm" style="margin:8px 0 0">Times in UTC, like the flight STDs. Log each flight right after the loadsheet and MVT are out.</p></div>`;
  }).join('');
  const mine = (S.reqMine || []).slice().sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 12);
  const reqCard = `<div class="card"><h2>My requests<span class="r"><button class="sm p" data-act="stReq">New request</button></span></h2>
    ${mine.length ? mine.map(r => `<div class="ev"><div><b>${esc(REQ[r.type] || r.type)}</b> · ${esc(fmtD(r.date))}${r.from ? ` ${esc(r.from)}–${esc(r.to || '')}` : ''}${r.withName ? ` · with ${esc(r.withName)}` : ''} <span class="tag ${RSTAT[r.status] || ''}">${esc(r.status)}</span><div class="sm">${esc(r.reason)}</div>${r.decBy ? `<div class="by">${esc(r.status)} by ${esc(r.decBy)} · ${esc(r.decAt || '')}${r.decNote ? ' · ' + esc(r.decNote) : ''}</div>` : ''}</div></div>`).join('') : '<p class="mut">No requests yet. Overtime, excuse in/out, shift swap and 1-day vacation go here; your supervisor approves them.</p>'}</div>`;
  return `<section class="hero"><div><p>${esc(FUNCS[func].name)} · ${esc(dLabel(S.date))}${code ? ' · roster ' + esc(code) : ''}</p><h1>Hi ${esc(sn(prn) || SESSION.name)}</h1><p class="sm">Your flights and tasks for the day. Change the date at the top to see another day.</p></div></section>
    ${blocks || `<div class="empty">No allocation for you on ${esc(dLabel(S.date))} yet. When your supervisor saves the shift allocation it appears here.</div>`}
    ${p2 ? reqCard : ''}`;
}
const occFor = (prn, what) => S.occ.filter(o => o.staffId === prn && o.date === S.date && o.flt === what);

/* supervisor: entries from staff for this date / pending requests / open occurrences */
function staffEntriesCard() {
  if (isStaff() || !SESSION || !P2()) return '';
  const f = S.func, sh = S.shift, al = S.alloc[f + sh];
  if (al && al.imp) return '';
  const team = al ? [...new Set(Object.values(al.assign || {}).flat().map(a => a.id).concat(Object.keys(al.duty || {})))].filter(id => !isEx(id)) : [];
  const got = team.filter(id => ackOf(id, sh, f)), miss = team.filter(id => !ackOf(id, sh, f));
  const nFl = al ? Object.entries(al.assign || {}).filter(([k]) => !/CANX|XXLD/.test((al.fst || {})[k] || '')).reduce((s, [, as]) => s + as.filter(a => a.role !== 'Shadow').length, 0) : 0;
  const logged = S.flog.filter(l => l.shift === sh && l.func === f), probs = logged.filter(l => l.prob);
  const occ = S.occ.filter(o => o.status === 'Open' && o.func === f).sort((a, b) => String(a.at).localeCompare(String(b.at)));
  const req = (S.reqP || []).filter(r => r.func === f).sort((a, b) => String(a.date).localeCompare(String(b.date)));
  if (!team.length && !occ.length && !req.length && !logged.length) return '';
  return `<div class="card" id="stEntries"><h2>From your staff <small>${SHN[sh]} ${esc(sh)} · ${esc(dLabel(S.date))}</small></h2>
    <div class="grid g2" style="margin:0"><div>
      <p class="sm" style="margin:0 0 6px"><b>Allocation received:</b> ${got.length} of ${team.length}${miss.length ? ` · <span class="warnt">not yet: ${esc(miss.map(sn).join(', '))}</span>` : ''}</p>
      <p class="sm" style="margin:0 0 6px"><b>Flights logged by agents:</b> ${logged.length} of ${nFl}${probs.length ? ` · <span class="warnt">${probs.length} with a problem</span>` : ''}</p>
      ${probs.map(l => `<div class="sm">• ${esc(l.flt)} · ${esc(sn(l.staffId))}: ${esc(PROB[l.prob] || l.prob)}${l.note ? ' · ' + esc(l.note) : ''}</div>`).join('')}
    </div><div>
      <h3 style="margin:0 0 6px">Occurrences to review <small class="mut">${occ.length}</small></h3>
      ${occ.length ? occ.map(o => `<div class="ev"><div><b>${esc(o.flt)}</b> · ${esc(fmtD(o.date))} ${esc(o.shift)} · ${esc(o.name)} <span class="tag am">${esc(OCC[o.type] || o.type)}</span><div class="sm">${esc(o.text)}</div></div><button class="sm p" data-act="stOccRev" data-id="${esc(o._id)}">Review</button></div>`).join('') : '<p class="mut sm">None open.</p>'}
    </div></div>
    <h3 style="margin:12px 0 6px">Requests waiting <small class="mut">${req.length}</small></h3>
    ${req.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Staff</th><th>Request</th><th>Date / time</th><th>Reason</th><th></th></tr></thead><tbody>${req.map(r => `<tr><td><b>${esc(r.name)}</b></td><td>${esc(REQ[r.type] || r.type)}${r.withName ? ' with ' + esc(r.withName) : ''}${r.flight ? ' · ' + esc(r.flight) : ''}</td><td>${esc(fmtD(r.date))}${r.from ? ` ${esc(r.from)}–${esc(r.to || '')}` : ''}</td><td class="sm">${esc(r.reason)}</td><td><button class="sm p" data-act="stReqOk" data-id="${esc(r._id)}">Approve</button> <button class="sm ghost" data-act="stReqNo" data-id="${esc(r._id)}">Reject</button></td></tr>`).join('')}</tbody></table></div>` : '<p class="mut sm">None.</p>'}
  </div>`;
}

/* admin analytics: Staff entries tab */
function staffKpi(D) {
  const fl = D.flog || [], oc = D.occ || [], rq = D.req || [], ak = D.ack || [];
  const by = {}; const row = id => by[id] = by[id] || { id, name: '', logs: 0, lead: [], ed: 0, lmc: 0, prob: 0, occ: 0, req: 0, ack: 0 };
  fl.forEach(l => { const r = row(l.staffId); r.name = l.name; r.logs++; const ls = mins(l.ls); if (ls != null && l.std != null) { let d = stdMin(+l.std) - ls; if (d < -720) d += 1440; if (d > 720) d -= 1440; r.lead.push(d); } r.ed += +l.ed || 0; r.lmc += +l.lmc || 0; if (l.prob) r.prob++; });
  oc.forEach(o => { const r = row(o.staffId); r.name = r.name || o.name; r.occ++; });
  rq.forEach(o => { const r = row(o.staffId); r.name = r.name || o.name; r.req++; });
  ak.forEach(o => { const r = row(o.staffId); r.name = r.name || o.name; r.ack++; });
  const L = Object.values(by).sort((a, b) => b.logs - a.logs);
  const avg = a => a.length ? Math.round(a.reduce((s, x) => s + x, 0) / a.length) : '';
  const pc = {}; fl.filter(l => l.prob).forEach(l => pc[l.prob] = (pc[l.prob] || 0) + 1);
  const al = {}; fl.forEach(l => { const k = String(l.flt).slice(0, 2); const r = al[k] = al[k] || { n: 0, lead: [], lmc: 0, prob: 0 }; r.n++; const ls = mins(l.ls); if (ls != null) { let d = stdMin(+l.std) - ls; if (d < -720) d += 1440; if (d > 720) d -= 1440; r.lead.push(d); } r.lmc += +l.lmc || 0; if (l.prob) r.prob++; });
  if (!L.length) return '<div class="empty">No staff entries in this period yet. They start once staff have their own logins (Setup › Staff logins).</div>';
  return `<div class="card"><h2>Staff entries per person</h2><p class="mut sm">Loadsheet lead = minutes between the loadsheet time and STD (positive = before STD). Logged by the agents themselves.</p>
    <div class="scroll"><table class="stack"><thead><tr><th>Staff</th><th>Flights logged</th><th>Avg LS lead (min)</th><th>Late LS (after STD)</th><th>Editions</th><th>LMCs</th><th>With problem</th><th>Occurrences</th><th>Requests</th><th>Allocations received</th></tr></thead><tbody>
    ${L.map(r => `<tr><td><b>${esc(sn(r.id) || r.name)}</b> <span class="mut sm">${esc(r.name)}</span></td><td>${r.logs}</td><td>${avg(r.lead)}</td><td>${r.lead.filter(x => x < 0).length}</td><td>${r.ed}</td><td>${r.lmc}</td><td>${r.prob}</td><td>${r.occ}</td><td>${r.req}</td><td>${r.ack}</td></tr>`).join('')}</tbody></table></div></div>
    <div class="grid g2"><div class="card"><h2>Per airline</h2><div class="scroll"><table class="stack"><thead><tr><th>Airline</th><th>Flights</th><th>Avg LS lead</th><th>LMCs</th><th>With problem</th></tr></thead><tbody>${Object.entries(al).sort((a, b) => b[1].n - a[1].n).map(([k, r]) => `<tr><td><b>${esc(k)}</b></td><td>${r.n}</td><td>${avg(r.lead)}</td><td>${r.lmc}</td><td>${r.prob}</td></tr>`).join('')}</tbody></table></div></div>
    <div class="card"><h2>Problems reported</h2>${Object.keys(pc).length ? Object.entries(pc).sort((a, b) => b[1] - a[1]).map(([k, n]) => `<p class="sm" style="margin:4px 0"><b>${n}</b> · ${esc(PROB[k] || k)}</p>`).join('') : '<p class="mut">None.</p>'}
      <h3>Occurrences</h3>${oc.length ? Object.entries(oc.reduce((m, o) => (m[o.type] = (m[o.type] || 0) + 1, m), {})).map(([k, n]) => `<p class="sm" style="margin:4px 0"><b>${n}</b> · ${esc(OCC[k] || k)}</p>`).join('') : '<p class="mut">None.</p>'}</div></div>`;
}

/* staff logins in Setup */
function staffLoginsCard() {
  if (!isAdmin()) return '';
  if (!P2()) return `<div class="card"><h2>Phase 2 · LC staff access <small>off</small><span class="r"><button class="sm ghost" data-act="stPhase" data-on="1">Turn on phase 2</button></span></h2><p class="mut sm" style="margin:0">Planned for the next phase: LC agents get their own login to (1) confirm they received their allocation, (2) log loadsheet, edition, LMC and MVT times for each flight, (3) send OT, excuse, swap and 1-day vacation requests for supervisor approval, and (6) report occurrences under each flight or task. Until then, supervisors enter everything and each agent gets their allocation by email from Reports › LC allocation › Send each agent their own flights.</p></div>`;
  const st = staffOf('LC').filter(s => !isSup(s)), has = st.filter(s => S.users[s.id] && S.users[s.id].role === 'staff');
  return `<div class="card"><h2>Staff logins · phase 2 <small>LC agents · ${has.length} of ${st.length}</small><span class="r"><button class="sm ghost" data-act="stPhase" data-on="">Turn phase 2 off</button> <button class="sm p" data-act="stBulk" ${has.length === st.length ? 'disabled' : ''}>Create logins for all without one</button></span></h2>
    <p class="mut sm">Staff sign in with PRN@saudiags.com and see only their own flights, tasks and requests. Passwords are shown once for you to send privately.</p>
    <div class="scroll" style="max-height:40vh"><table class="stack"><thead><tr><th>Staff</th><th>Username</th><th>Status</th><th></th></tr></thead><tbody>
    ${st.map(s => { const u = S.users[s.id]; return `<tr><td>${esc(s.name)}</td><td class="sm">${esc(emailOf(s.id))}</td><td>${u ? (u.active === false ? '<span class="tag bad">Disabled</span>' : `<span class="tag g">Active</span>${u.role !== 'staff' ? ' <span class="tag">' + esc(u.role) + '</span>' : ''}`) : '<span class="mut">No login</span>'}</td><td><button class="sm ${u ? 'ghost' : 'p'}" data-act="stPw" data-u="${esc(s.id)}" data-n="${esc(s.name)}" ${u && u.role !== 'staff' ? 'disabled title="Has a supervisor account"' : ''}>${u ? 'Reset password' : 'Create login'}</button>${u ? ` <button class="sm ghost" data-act="uTog" data-u="${esc(s.id)}">${u.active === false ? 'Enable' : 'Disable'}</button>${u.active === false ? '' : ` <button class="sm ghost" data-act="stPwMail" data-u="${esc(s.id)}" title="Make a new random password and email it with the link">Reset &amp; email</button>`}` : ''}</td></tr>`; }).join('')}
    </tbody></table></div></div>`;
}
async function staffPw(id, name) {
  const pw = randPw(); await setPassword(id, { role: 'staff', name, func: 'LC', email: emailOf(id), active: true }, pw, true); return pw;
}
function pwListDlg(list) {
  const txt = list.map(x => `${x.name}\t${x.email}\t${x.pw}`).join('\n');
  openDlg(`<h3 style="margin:0">New staff logins (${list.length})</h3><p class="mut sm">Shown once. Copy and send each password privately. Stored only as a scrambled hash.</p>
    <div class="scroll" style="max-height:50vh"><table class="stack"><thead><tr><th>Name</th><th>Username</th><th>Password</th></tr></thead><tbody>${list.map(x => `<tr><td>${esc(x.name)}</td><td class="sm">${esc(x.email)}</td><td style="font:600 15px ui-monospace,monospace;user-select:all">${esc(x.pw)}</td></tr>`).join('')}</tbody></table></div>
    <textarea id="pwAll" readonly style="position:absolute;left:-9999px">${esc(txt)}</textarea>
    <div class="row" style="justify-content:flex-end"><button type="button" class="ghost" data-act="stPwCopy">Copy all</button><button type="button" class="p" data-act="stDlgClose">Done</button></div>`);
}


/* ---------- own password: change every PW_DAYS days, first login after a reset, forgot-password requests ---------- */
const PW_DAYS = 90;
function vMyPw() {
  const why = SESSION.mustPw === 'new' ? 'You signed in with a password given by the admin. Choose your own password to continue.' : SESSION.mustPw === 'old' ? `Your password is more than ${PW_DAYS} days old. Choose a new one to continue.` : 'Choose a new password.';
  return `<div class="card" style="max-width:480px;margin:40px auto"><h2>New password</h2><p class="mut sm">${esc(why)} At least 8 characters, with letters and numbers, and different from the old one.</p>
    <form id="myPwF" class="fg1"><div class="f"><label for="np1">New password</label><input id="np1" type="password" minlength="8" required autocomplete="new-password"></div><div class="f"><label for="np2">Repeat new password</label><input id="np2" type="password" minlength="8" required autocomplete="new-password"></div>
    <div class="row"><button class="p">Save password</button>${SESSION.mustPw ? '<button type="button" class="ghost" data-act="signOut">Sign out</button>' : '<button type="button" class="ghost" data-act="stPwCancel">Cancel</button>'}</div></form></div>`;
}
async function saveMyPw() {
  const p1 = $('#np1').value, p2 = $('#np2').value, u = S.users[SESSION.user];
  if (p1 !== p2) throw new Error('The two passwords differ');
  if (p1.length < 8 || !/[A-Za-z]/.test(p1) || !/\d/.test(p1)) throw new Error('Use at least 8 characters with letters and numbers');
  if (!u) throw new Error('Account not found');
  if ((await pwHash(p1, u.salt)) === u.hash) throw new Error('Choose a password different from the old one');
  const { _id, salt, hash, mustChange, ...base } = u; await setPassword(SESSION.user, base, p1, false);
  SESSION.mustPw = false; try { sessionStorage.setItem('sgs-user', JSON.stringify(SESSION)); } catch (e) {} pwView = false; toast('Password changed'); try { document.activeElement && document.activeElement.blur(); } catch (e) {} render();
}
let pwView = false;
function pwReqCard() {
  if (!isAdmin()) return '';
  const L = (S.pwreq || []).filter(r => r.status === 'Open');
  if (!L.length) return '';
  return `<div class="card"><h2>Password reset requests <small>${L.length}</small></h2><p class="mut sm">The new temporary password goes only to the person's own SGS Teams chat or SGS email, so only the real owner of that account receives it. They must choose their own password at the next sign-in.</p>
    ${L.map(r => `<div class="ev"><div><b>${esc(r.name || r.user)}</b> · ${esc(emailOf(r.user))}<div class="sm mut">asked ${esc(r.at)}${r.note ? ' · ' + esc(r.note) : ''}</div></div><div class="row" style="gap:6px"><button class="sm p" data-act="stPwSend" data-u="${esc(r.user)}" data-id="${esc(r._id)}">Reset and send</button><button class="sm ghost" data-act="stPwDrop" data-id="${esc(r._id)}">Dismiss</button></div></div>`).join('')}</div>`;
}
const SITE_URL = () => AUTH ? location.origin + '/' : 'https://claude.ai/artifact/8bAYtXrNMLVmQgovWLBxNG';
function mailPwDlg(name, email, pw) {
  const subj = 'LC & FIC Shift System - your sign-in';
  const body = `Dear ${name},\n\nYour account on the LC & FIC Shift System has a new password.\n\nLink: ${SITE_URL()}\nUsername: ${email}\nTemporary password: ${pw}\n\nSign in on the Supervisor tab. You will be asked to choose your own password straight away.\nPlease do not share this password.\n\nRegards`;
  const owa = 'https://outlook.office.com/mail/deeplink/compose?to=' + encodeURIComponent(email) + '&subject=' + encodeURIComponent(subj) + '&body=' + encodeURIComponent(body);
  const oapp = 'ms-outlook://compose?to=' + encodeURIComponent(email) + '&subject=' + encodeURIComponent(subj) + '&body=' + encodeURIComponent(body);
  const mto = 'mailto:' + encodeURIComponent(email) + '?subject=' + encodeURIComponent(subj) + '&body=' + encodeURIComponent(body);
  openDlg(`<h3 style="margin:0">New password for ${esc(name)}</h3><p class="sm">Username: <b>${esc(email)}</b></p><p style="font:600 22px/1.2 ui-monospace,monospace;letter-spacing:.06em;background:#eef4f6;padding:10px 14px;border-radius:8px;user-select:all">${esc(pw)}</p>
    <p class="mut sm">The old password no longer works. Choose how to send: the email is addressed to ${esc(email)} with the link, username and this password already written. Check it and press Send. If "Outlook app" does nothing, use Outlook in browser or Copy email text.</p>
    <div class="row" style="justify-content:flex-end;flex-wrap:wrap"><a href="${esc(owa)}" target="_blank" rel="noopener"><button type="button" class="p">Outlook in browser</button></a><a href="${esc(oapp)}"><button type="button" class="ghost">Outlook app</button></a><a href="${esc(mto)}"><button type="button" class="ghost">Default mail app</button></a><button type="button" class="ghost" id="pwMailCopy">Copy email text</button><button type="button" class="ghost" data-act="stDlgClose">Done</button></div>`);
  const cb = $('#pwMailCopy'); if (cb) cb.onclick = async () => { try { await navigator.clipboard.writeText('To: ' + email + '\nSubject: ' + subj + '\n\n' + body); toast('Email text copied: paste it into a new email in Outlook'); } catch (e) { toast('Copy blocked: select the password above and copy it'); } };
}
function sendPwDlg(name, email, pw) {
  const teams = 'https://teams.microsoft.com/l/chat/0/0?users=' + encodeURIComponent(email);
  const mail = 'https://outlook.office.com/mail/deeplink/compose?to=' + encodeURIComponent(email) + '&subject=' + encodeURIComponent('LC & FIC Shift System - temporary password');
  openDlg(`<h3 style="margin:0">Temporary password for ${esc(name)}</h3><p class="sm">Username: <b>${esc(email)}</b></p><p id="pwShow" style="font:600 22px/1.2 ui-monospace,monospace;letter-spacing:.06em;background:#eef4f6;padding:10px 14px;border-radius:8px;user-select:all">${esc(pw)}</p>
    <p class="mut sm">1. Copy the password. 2. Open the person's own SGS Teams chat (or SGS email) and paste it there. Never send it by WhatsApp or SMS. They must change it at the next sign-in.</p>
    <div class="row" style="justify-content:flex-end;flex-wrap:wrap"><button type="button" class="ghost" data-act="stPwCopy1">Copy password</button><a class="btn" href="${esc(teams)}" target="_blank" rel="noopener"><button type="button" class="ghost">Open Teams chat</button></a><a href="${esc(mail)}" target="_blank" rel="noopener"><button type="button" class="ghost">Open Outlook email</button></a><button type="button" class="p" data-act="stDlgClose">Done</button></div>`);
}

/* actions */
document.addEventListener('click', async ev => {
  const b = ev.target.closest('[data-act]'); if (!b || !/^st[A-Z]/.test(b.dataset.act || '')) return;
  const a = b.dataset.act;
  try {
    if (a === 'stPhase') { await Store.set('settings/phase', { staff: !!b.dataset.on, by: me(), at: nowStamp() }); toast(b.dataset.on ? 'Phase 2 on: staff logins enabled' : 'Phase 2 off: staff logins paused'); return; }
    if (a === 'stMyPw') { pwView = true; render(); return; }
    if (a === 'stPwCancel') { pwView = false; render(); return; }
    if (a === 'stPwCopy1') { const t = $('#pwShow').textContent; try { await navigator.clipboard.writeText(t); } catch (e) {} toast('Password copied'); return; }
    if (a === 'stLoginTab') { const lp0 = $('#lp'); if (lp0) lp0.value = ''; window.sgsLoginTab = b.dataset.k; render(); return; }
    if (a === 'stForgot') {
      fDlg('Forgot your password', [{ k: 'u', label: 'Your username (PRN@saudiags.com)', req: 1 }, { k: 'note', label: 'Anything the admin should know (optional)' }], async v => {
        const uname = userKey(v.u), u = S.users[uname];
        if (AUTH) { await AUTH.askReset({ user: uname, note: v.note }); toast('Sent. The admin will send a temporary password to your SGS Teams or email.'); return; }
        if (!u || u.role === 'admin') throw new Error('No account with that username. Check it, or ask your supervisor.');
        await Store.set('pwreq/' + uname, { kind: 'pwreq', user: uname, name: u.name, note: v.note, status: 'Open', at: nowStamp() });
        toast('Sent. The admin will send a temporary password to your SGS Teams or email.');
      }, { ok: 'Send request', pre: '<p class="mut sm" style="margin:0">The admin sends a temporary password only to your own SGS Teams chat or SGS email.</p>' }); return;
    }
    if (a === 'stPwMail') { const id = b.dataset.u, u = S.users[id]; if (!u) return; const email = emailOf(id);
      if (!confirm('Make a new password for ' + u.name + '? Their current password stops working.')) return;
      const pw = randPw(); const { _id, salt, hash, ...base } = u; await setPassword(id, base, pw, true); mailPwDlg(u.name, email, pw); return; }
    if (a === 'stPwSend') { const id = b.dataset.u, u = S.users[id]; if (!u) return; const pw = randPw(); const { _id, salt, hash, ...base } = u; await setPassword(id, base, pw, true); const r = (S.pwreq || []).find(x => x._id === b.dataset.id); if (r) { const { _id: rid, ...rr } = r; await Store.set('pwreq/' + rid, { ...rr, status: 'Done', doneBy: me(), doneAt: nowStamp() }); } sendPwDlg(u.name, emailOf(id), pw); return; }
    if (a === 'stPwDrop') { const r = (S.pwreq || []).find(x => x._id === b.dataset.id); if (r) { const { _id, ...rr } = r; await Store.set('pwreq/' + _id, { ...rr, status: 'Dismissed', doneBy: me(), doneAt: nowStamp() }); } return; }
    if (a === 'stDlgClose') { $('#dlg').close(); render(); return; }
    if (a === 'stPwCopy') { const t = $('#pwAll'); try { await navigator.clipboard.writeText(t.value); } catch (e) { t.select(); document.execCommand('copy'); } toast('Copied'); return; }
    if (a === 'stPw') { const id = b.dataset.u, n = b.dataset.n; const pw = await staffPw(id, n); pwListDlg([{ name: n, email: emailOf(id), pw }]); return; }
    if (a === 'stBulk') { const st = staffOf('LC').filter(s => !isSup(s) && !S.users[s.id]); if (!st.length) return; const out = []; for (const s of st) { out.push({ name: s.name, email: emailOf(s.id), pw: await staffPw(s.id, s.name) }); } pwListDlg(out); return; }
    if (a === 'stAck') { const prn = SESSION.prn, f = SESSION.func || 'LC', sh = b.dataset.sh; await Store.set(`ack/${S.date}-${f}-${sh}-${prn}`, { date: S.date, month: month(), shift: sh, func: f, staffId: prn, name: SESSION.name, at: nowStamp() }); toast('Thanks, your supervisor can see you have it'); return; }
    if (a === 'stLog') {
      const prn = SESSION.prn, f = SESSION.func || 'LC', k = b.dataset.k, cur = flogOf(prn, k) || {};
      fDlg(`${b.dataset.flt} · STD ${hhmm(+b.dataset.std)} UTC`, [
        { k: 'ls', label: 'Final loadsheet sent (UTC)', type: 'time', val: cur.ls || '' },
        { k: 'ed', label: 'Loadsheet edition number', type: 'number', val: cur.ed || '' },
        { k: 'lmc', label: 'Number of LMCs', type: 'number', val: cur.lmc || '0' },
        { k: 'mvt', label: 'MVT sent (UTC)', type: 'time', val: cur.mvt || '' },
        { k: 'prob', label: 'Any problem?', type: 'select', val: cur.prob || '', opts: Object.entries(PROB) },
        { k: 'note', label: 'Short note (what happened, who informed)', type: 'textarea', val: cur.note || '' }], async v => {
        if (v.prob && !v.note) throw new Error('Add a short note about the problem');
        await Store.set(`flog/${S.date}-${prn}-${safeK(k)}`, { kind: 'flog', date: S.date, month: month(), shift: b.dataset.sh, func: f, staffId: prn, name: SESSION.name, flt: b.dataset.flt, fkey: k, std: +b.dataset.std, ls: v.ls, ed: v.ed, lmc: v.lmc, mvt: v.mvt, prob: v.prob, note: v.note, at: nowStamp() });
        toast('Flight logged');
      }, { ok: 'Save' }); return;
    }
    if (a === 'stOcc') {
      const prn = SESSION.prn, f = SESSION.func || 'LC';
      fDlg(`Report an occurrence · ${b.dataset.flt}`, [{ k: 'type', label: 'What kind', type: 'select', opts: Object.entries(OCC) }, { k: 'text', label: 'What happened (time, who, what was done)', type: 'textarea', req: 1 }], async v => {
        await Store.set('occ/' + uid(), { date: S.date, month: month(), shift: b.dataset.sh, func: f, staffId: prn, name: SESSION.name, flt: b.dataset.flt, type: v.type, text: v.text, status: 'Open', act: '', at: nowStamp() });
        toast('Sent to your supervisor');
      }, { ok: 'Send to supervisor' }); return;
    }
    if (a === 'stReq') {
      const prn = SESSION.prn, f = SESSION.func || 'LC', mates = staffOf(f).filter(s => s.id !== prn);
      fDlg('New request', [{ k: 'type', label: 'Request', type: 'select', opts: Object.entries(REQ) }, { k: 'date', label: 'Date', type: 'date', req: 1, val: S.date }, { k: 'from', label: 'From (time, if it applies)', type: 'time' }, { k: 'to', label: 'To (time, if it applies)', type: 'time' },
        { k: 'flight', label: 'Flight (for overtime, if any)', ph: 'e.g. QR1189' }, { k: 'with', label: 'Swap with (for a shift swap)', type: 'select', opts: [['', '-'], ...mates.map(s => [s.id, s.name])] }, { k: 'reason', label: 'Reason / justification', type: 'textarea', req: 1 }], async v => {
        if (v.type === 'SWAP' && !v.with) throw new Error('Choose who you swap with');
        if ((v.type === 'OT' || v.type.startsWith('EXCUSE')) && !v.from) throw new Error('Add the time');
        const w = mates.find(s => s.id === v.with);
        await Store.set('req/' + uid(), { date: v.date, month: v.date.slice(0, 7), func: f, staffId: prn, name: SESSION.name, type: v.type, from: v.from, to: v.to, flight: v.flight.toUpperCase(), with: v.with || '', withName: w ? w.name : '', reason: v.reason, status: 'Pending', at: nowStamp() });
        toast('Request sent');
      }, { ok: 'Send request' }); return;
    }
    if (a === 'stOccRev') {
      const o = S.occ.find(x => x._id === b.dataset.id); if (!o) return;
      fDlg(`Review · ${o.flt} · ${o.name}`, [{ k: 'act', label: 'Action taken / outcome', type: 'textarea', req: 1 }, { k: 'log', label: 'Also add it to this shift\'s events', type: 'check', val: true }], async v => {
        const { _id, ...r } = o; await Store.set('occ/' + _id, { ...r, status: 'Reviewed', act: v.act, revBy: me(), revAt: nowStamp() });
        if (v.log && o.date === S.date) { const L = structuredClone(logOf(o.shift, o.func)); L.events = [...(L.events || []), { t: `${o.flt}: ${OCC[o.type] || o.type} (reported by ${o.name}). ${o.text} · Action: ${v.act}`, by: me(), at: nowStamp() }]; await saveLog(L); }
        toast('Reviewed');
      }, { ok: 'Save review' }); return;
    }
    if (a === 'stReqNo') {
      const r = S.reqP.find(x => x._id === b.dataset.id); if (!r) return;
      fDlg(`Reject · ${REQ[r.type] || r.type} · ${r.name}`, [{ k: 'note', label: 'Reason (shown to the staff member)', type: 'textarea', req: 1 }], async v => { const { _id, ...x } = r; await Store.set('req/' + _id, { ...x, status: 'Rejected', decBy: me(), decAt: nowStamp(), decNote: v.note }); toast('Rejected'); }, { ok: 'Reject' }); return;
    }
    if (a === 'stReqOk') {
      const r = S.reqP.find(x => x._id === b.dataset.id); if (!r) return;
      const ex = r.type.startsWith('EXCUSE') ? (S.reqMonth || []).filter(x => x.staffId === r.staffId && x.type.startsWith('EXCUSE') && x.status === 'Approved' && x.month === r.month).length : 0;
      const fields = [{ k: 'note', label: 'Note (optional)' }];
      if (r.type === 'VAC') fields.unshift({ k: 'ban', label: 'Administration confirmed there is no vacation ban', type: 'check', val: false }, { k: 'conf', label: 'Confirmed by (name)', req: 1 });
      fDlg(`Approve · ${REQ[r.type] || r.type} · ${r.name}`, fields, async v => {
        if (ex && !isAdmin()) throw new Error('Already one excuse approved this month. Only an admin can approve another.');
        if (r.type === 'VAC' && !v.ban) throw new Error('Tick the no-vacation-ban confirmation');
        const { _id, ...x } = r, by = me() || 'supervisor';
        await Store.set('req/' + _id, { ...x, status: 'Approved', decBy: by, decAt: nowStamp(), decNote: v.note || '' });
        const s = BYPRN(r.staffId) || { id: r.staffId, name: r.name }, f = r.func, base = { date: r.date, month: r.month, shift: '', func: f, staffId: s.id, name: s.name, prn: s.id, duty: codeFor(f, s, r.date) || '-' };
        if (r.type === 'OT') { const m1 = mins(r.from), m2 = mins(r.to); let mm = m1 != null && m2 != null ? m2 - m1 : 0; if (mm < 0) mm += 1440; await Store.set('ot/' + uid(), { ...base, from: r.from, to: r.to, mins: mm, flight: r.flight, reason: r.reason, sup: by, status: 'Approved', fromReq: _id, at: nowStamp() }); }
        if (r.type.startsWith('EXCUSE') || r.type === 'VAC') await Store.set('att/' + uid(), { ...base, status: r.type, remarks: r.reason, time: r.from + (r.to ? '–' + r.to : ''), justif: r.reason, ...(r.type === 'VAC' ? { noBan: true, banBy: v.conf } : {}), fromReq: _id, by, at: nowStamp() });
        toast(r.type === 'SWAP' ? 'Approved. Make the swap in the roster adjustments.' : 'Approved and recorded');
      }, { ok: 'Approve', pre: ex ? `<p class="warnt sm">${esc(r.name)} already has ${ex} excuse approved this month.${isAdmin() ? ' As admin you can still approve.' : ''}</p>` : '' }); return;
    }
  } catch (e) { toast('Not saved: ' + (e.message || e)); }
});

/* wire into the app */
VIEWS.me = () => vMe();
const _shiftV = VIEWS.shift; VIEWS.shift = () => staffEntriesCard() + _shiftV();
const _setupV = VIEWS.setup; VIEWS.setup = () => { const h = _setupV(); return isAdmin() ? pwReqCard() + h + staffLoginsCard() : h; };
for (const k of Object.keys(VIEWS)) { const f0 = VIEWS[k]; VIEWS[k] = () => pwView ? vMyPw() : f0(); }
const _shiftV2 = VIEWS.shift; VIEWS.shift = () => (isAdmin() && (S.pwreq || []).some(r => r.status === 'Open') ? `<div class="banner" style="margin-bottom:12px">🔑 ${(S.pwreq || []).filter(r => r.status === 'Open').length} password reset request(s) waiting. <a href="#setup">Open Setup</a></div>` : '') + _shiftV2();



/* ---------- E-filing pilot: agents file each flight's messages, supervisors review ----------
   efile/{id}     one filed document: { kind:'efile', date, month, shift, func, fkey, flt, al, std, type, rx (HHMM UTC), source, file, raw,
                  by (PRN or account), byName, byRole, at, ts, status: Waiting | Accepted | Returned, revBy, revAt, note }
   settings/efile { on, airlines:[..], agents:[PRN..], base:{LC:[types],FIC:[types]}, req:{AL:{LC:[..],FIC:[..]}}, due:{type: minutes after STD} }
   The record shape is fixed: a later mail feed (Power Automate / Microsoft Graph) writes the same record with source 'mail',
   and the agent only confirms it. Nothing else in the app has to change. */
const EF_T = { LS: 'Loadsheet', LMC: 'LMC', LDM: 'LDM', CPM: 'CPM', NOTOC: 'NOTOC', 'MVT-AD': 'MVT departure', 'MVT-AA': 'MVT arrival', UWS: 'UWS', DLY: 'Delay remarks', OTHER: 'Other' };
const EF_FN = { LS: 'LC', LMC: 'LC', LDM: 'LC', CPM: 'LC', NOTOC: 'LC', 'MVT-AD': 'FIC', 'MVT-AA': 'FIC', UWS: 'FIC', DLY: 'FIC', OTHER: '' };
const EF_DEF = { on: false, airlines: ['TK', 'QR', 'MS'], agents: [], req: {}, base: { LC: ['LS', 'LDM'], FIC: ['MVT-AD'] }, due: { LS: 0, LMC: 15, LDM: 30, CPM: 30, NOTOC: 0, 'MVT-AD': 30, 'MVT-AA': 30, UWS: -60, DLY: 60, OTHER: 60 } };
const EF_ST = { ok: ['ok', 'Accepted'], wait: ['am', 'Waiting for review'], ret: ['bad', 'Returned'], miss: ['bad', 'Missing, past due'], open: ['', 'Not filed yet'] };
S.efile = []; S.efSet = null;
const EF = () => { const d = S.efSet || {}; return { ...EF_DEF, ...d, base: { ...EF_DEF.base, ...(d.base || {}) }, due: { ...EF_DEF.due, ...(d.due || {}) }, req: d.req || {}, airlines: d.airlines || EF_DEF.airlines, agents: d.agents || [] }; };
const efOn = () => !!EF().on;
const efAir = al => EF().airlines.includes(al);
const efReq = (al, f) => { const E = EF(), r = (E.req[al] || {})[f]; return r || E.base[f] || []; };
const efNo = n => String(n || '').replace(/^0+(?=\d)/, '');
const efFnOf = t => EF_FN[t] || '';
const efUTCmin = () => { const d = new Date(); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
const efNowHHMM = () => { const m = efUTCmin(); return pad(Math.floor(m / 60)) + pad(m % 60); };
const efStdMs = x => Date.UTC(+S.date.slice(0, 4), +S.date.slice(5, 7) - 1, +S.date.slice(8, 10)) + (x.d ? 864e5 : 0) + (Math.floor(x.std / 100) * 60 + x.std % 100) * 6e4;
const efLateBy = (r, std) => { const a = mins(r.rx), s = Math.floor(std / 100) * 60 + std % 100; if (a == null) return 0; let d = a - s; if (d < -720) d += 1440; if (d >= 720) d -= 1440; return d - (+EF().due[r.type] || 0); };

/* message reader: standard IATA AHM texts (MVT, LDM, CPM, UWS), loadsheet, LMC and NOTOC */
function efParse(txt) {
  const T = String(txt || '').toUpperCase().replace(/\r/g, ''), L = T.split('\n').map(s => s.trim()).filter(Boolean), top = L.slice(0, 8);
  const has = re => top.some(l => re.test(l));
  let type = '';
  if (has(/^MVT\b/)) type = L.some(l => /^AA\d{4}/.test(l)) && !L.some(l => /^AD\d{4}/.test(l)) ? 'MVT-AA' : 'MVT-AD';
  else if (has(/^LDM\b/)) type = 'LDM';
  else if (has(/^CPM\b/)) type = 'CPM';
  else if (has(/^UWS\b/)) type = 'UWS';
  else if (/\bNOTOC\b|NOTIFICATION TO CAPTAIN|SPECIAL LOAD NOTIFICATION/.test(T)) type = 'NOTOC';
  else if (/LOAD\s?SHEET/.test(T)) type = 'LS';
  else if (has(/^LMC\b/) || /LAST MINUTE CHANGE/.test(T)) type = 'LMC';
  let al = '', no = '', day = '';
  for (const l of L) {
    if (/^(A[AD]|E[AT]|DL|SI|PX|NI)\d/.test(l) || /^(QU|QD|QK|QN|QX)\s/.test(l)) continue;
    const m = l.match(/(?:^|[\s.])([A-Z]{2}|[A-Z]\d|\d[A-Z])\s?(\d{1,4}[A-Z]?)\/(\d{2})(?:[A-Z]{3})?(?=$|[\s./])/) || l.match(/\b(?:FLIGHT|FLT)\W+([A-Z]{2}|[A-Z]\d|\d[A-Z])\s?(\d{1,4}[A-Z]?)\b/);
    if (m) { al = m[1]; no = efNo(m[2]); day = m[3] || ''; break; }
  }
  const ad = T.match(/(?:^|\n)\s*A[DA](\d{4})(?:\/(\d{4}))?/);
  const reg = (T.match(/\/\d{2}\.([A-Z0-9-]{4,7})\./) || [])[1] || '';
  return { type, al, no, day, time: ad ? ad[1] : '', reg, dly: type === 'MVT-AD' && /(?:^|\n)\s*DL\d{2}/.test(T) };
}
const efPilotFlights = () => ((S.dfs && S.dfs.flights) || []).filter(x => efAir(x.al)).sort((a, b) => (a.d || 0) - (b.d || 0) || a.std - b.std);
const efFind = (al, no) => efPilotFlights().find(x => x.al === al && efNo(x.no) === no) || ((S.dfs && S.dfs.flights) || []).find(x => x.al === al && efNo(x.no) === no);
const efShiftOf = k => SH_ORDER.find(sh => shiftFlights(sh).some(x => fKey(x) === k)) || S.shift;
const efLatest = (k, t) => S.efile.filter(r => r.fkey === k && r.type === t).sort((a, b) => String(b.ts).localeCompare(String(a.ts)))[0] || null;
function efDoc(x, t) {
  const r = efLatest(fKey(x), t), late = r ? efLateBy(r, x.std) > 0 : false;
  if (!r) return { st: Date.now() > efStdMs(x) + (+EF().due[t] || 0) * 6e4 ? 'miss' : 'open', r, late: false };
  return { st: r.status === 'Accepted' ? 'ok' : r.status === 'Returned' ? 'ret' : 'wait', r, late };
}
function efFlight(x, f) {
  const fs = (allocOf(efShiftOf(fKey(x)), f).fst || {})[fKey(x)] || '';
  if (/CANX|XXLD/.test(fs)) return { st: 'na', docs: [] };
  const req = efReq(x.al, f), extra = [...new Set(S.efile.filter(r => r.fkey === fKey(x) && r.func === f && !req.includes(r.type)).map(r => r.type))];
  const docs = [...req.map(t => ({ t, req: true, ...efDoc(x, t) })), ...extra.map(t => ({ t, req: false, ...efDoc(x, t) }))];
  const st = docs.some(d => d.st === 'miss' || d.st === 'ret') ? 'red' : docs.some(d => d.st === 'wait' || d.late) ? 'amber' : docs.filter(d => d.req).every(d => d.st === 'ok') && docs.some(d => d.req) ? 'green' : 'open';
  return { st, docs };
}
const EF_FST = { red: ['r', 'Action needed'], amber: ['', 'Waiting or late'], green: ['g', 'Complete'], open: ['x', 'Open'], na: ['x', 'Cancelled / not handled'] };
const efChip = d => `<span class="tag ${EF_ST[d.st][0]}" title="${esc(EF_T[d.t] + ': ' + EF_ST[d.st][1] + (d.late ? ', filed late' : '') + (d.r ? ' · ' + (d.r.byName || '') + ' ' + (d.r.rx || '') + 'Z' : ''))}">${d.st === 'ok' ? '✓ ' : d.st === 'wait' ? '… ' : d.st === 'open' ? '' : '✗ '}${esc(d.t)}${d.req ? '' : ' (extra)'}${d.late ? ' · late' : ''}</span>`;

/* filing dialog: paste or drop the message; the reader fills type, flight and time; the agent can correct them */
function efFileDlg(k0) {
  const fl = efPilotFlights(), mine = isStaff() ? SESSION.prn : '';
  const myKeys = mine ? new Set(SH_ORDER.flatMap(sh => Object.entries((S.alloc[(SESSION.func || 'LC') + sh] || {}).assign || {}).filter(([, as]) => as.some(a => a.id === mine)).map(([k]) => k))) : null;
  const opts = fl.map(x => `<option value="${esc(fKey(x))}" ${fKey(x) === k0 ? 'selected' : ''}>${hhmm(x.std)}${x.d ? ' +1' : ''} · ${esc(fName(x))}${myKeys && myKeys.has(fKey(x)) ? ' · mine' : ''}</option>`).join('');
  const types = Object.entries(EF_T).map(([v, t]) => `<option value="${v}">${esc(v === t ? t : v + ' · ' + t)}</option>`).join('');
  openDlg(`<h3 style="margin:0">File a flight document</h3><p class="mut sm" style="margin:4px 0 0">${esc(dLabel(S.date))} · pilot airlines ${esc(EF().airlines.join(', '))}. Paste the message text, or choose a text or email file. Leave out passenger names and personal details.</p>
    <div class="fg1"><div class="f"><label for="efRaw">Message text</label><textarea id="efRaw" data-noar rows="8" style="font:13px/1.35 ui-monospace,monospace" placeholder="MVT&#10;TK095/22.TCJJA.JED&#10;AD0742/0758 EA1100 IST"></textarea></div>
    <div class="f"><label for="efFile">Or a file (.txt, .eml)</label><input id="efFile" type="file" accept=".txt,.eml,.log,text/plain,message/rfc822"></div>
    <p id="efHint" class="sm mut" style="margin:0">The reader fills in the type, flight and time from the text.</p>
    <div class="fg" style="margin:0"><div class="f"><label for="efType">Document</label><select id="efType" required><option value="">Choose…</option>${types}</select></div>
    <div class="f"><label for="efFlt">Flight</label><select id="efFlt" required><option value="">Choose…</option>${opts}</select></div>
    <div class="f"><label for="efRx">Received / sent time (UTC, HHMM)</label><input id="efRx" inputmode="numeric" pattern="[0-2][0-9][0-5][0-9]" maxlength="4" value="${efNowHHMM()}" required></div></div></div>
    <div class="row" style="justify-content:flex-end"><button type="button" class="ghost" id="dCancel">Cancel</button><button class="p">File document</button></div>`, async () => {
    const raw = $('#efRaw').value.trim(), type = $('#efType').value, k = $('#efFlt').value, rx = $('#efRx').value.trim(), file = ($('#efFile').files[0] || {}).name || '';
    if (!raw) throw new Error('Paste the message text first');
    if (!type || !k) throw new Error('Choose the document type and the flight');
    if (!/^([01]\d|2[0-3])[0-5]\d$/.test(rx)) throw new Error('Time must be HHMM in UTC');
    if (raw.length > 20000) throw new Error('Too long. File the message text only, without attachments');
    const x = fl.find(y => fKey(y) === k), f = efFnOf(type) || SESSION.func || S.func, ts = new Date().toISOString();
    await Store.set('efile/' + uid(), { kind: 'efile', date: S.date, month: month(), shift: efShiftOf(k), func: f, fkey: k, flt: fName(x), al: x.al, std: x.std, type, rx, source: file ? 'file' : 'paste', file, raw,
      by: SESSION.prn || SESSION.user, byName: isStaff() ? SESSION.name : (me() || SESSION.name), byRole: SESSION.role, at: nowStamp(), ts, status: 'Waiting', revBy: '', revAt: '', note: '' });
    toast(`${type} filed for ${fName(x)}`);
  });
  const read = () => {
    const p = efParse($('#efRaw').value), h = $('#efHint'); if (!h) return;
    if (p.type) $('#efType').value = p.type;
    let x = null; if (p.al) { x = efFind(p.al, p.no); if (x && efAir(x.al)) $('#efFlt').value = fKey(x); }
    if (p.time) $('#efRx').value = p.time;
    const bits = [p.type ? EF_T[p.type] : 'type not recognised, choose it', p.al ? `${p.al}${p.no}${p.day ? '/' + p.day : ''}` + (x ? (efAir(x.al) ? '' : ' (not a pilot airline)') : ' (not on today\'s DFS)') : 'flight not found, choose it', p.time ? 'time ' + p.time + 'Z' : '', p.reg, p.dly ? 'delay code in the MVT' : ''].filter(Boolean);
    h.textContent = 'Reader found: ' + bits.join(' · '); h.className = 'sm ' + (p.type && x ? 'okline' : 'warnt');
  };
  $('#efRaw').addEventListener('input', read);
  $('#efFile').addEventListener('change', async ev => { const fi = ev.target.files[0]; if (!fi) return; if (fi.size > 200000) { toast('File too large. Paste the message text instead'); return; } let t = await fi.text(); const i = t.search(/\r?\n\r?\n/); if (/\.eml$/i.test(fi.name) && i > 0) t = t.slice(i).trim(); $('#efRaw').value = t.slice(0, 20000); read(); });
}

function efViewDlg(id) {
  const r = S.efile.find(x => x._id === id); if (!r) return;
  const canRev = !isStaff() && r.status === 'Waiting', canDel = isAdmin() || (r.status === 'Waiting' && r.by === (SESSION.prn || SESSION.user));
  openDlg(`<h3 style="margin:0">${esc(r.type)} · ${esc(r.flt)} <span class="tag ${r.status === 'Accepted' ? 'ok' : r.status === 'Returned' ? 'bad' : 'am'}">${esc(r.status)}</span></h3>
    <p class="sm" style="margin:4px 0">${esc(EF_T[r.type] || r.type)} · ${esc(fmtD(r.date))} · ${esc(r.rx)}Z · filed by ${esc(r.byName)} at ${esc(r.at)}${r.file ? ' · file ' + esc(r.file) : ''}${efLateBy(r, r.std) > 0 ? ` · <b class="w">${efLateBy(r, r.std)} min after due time</b>` : ''}</p>
    ${r.revBy ? `<p class="sm mut" style="margin:0 0 6px">${esc(r.status)} by ${esc(r.revBy)} · ${esc(r.revAt)}${r.note ? ' · ' + esc(r.note) : ''}</p>` : ''}
    <pre data-noar style="white-space:pre-wrap;max-height:46vh;overflow:auto;background:#f3f6f7;border-radius:8px;padding:10px;font:12.5px/1.4 ui-monospace,monospace;color:#123">${esc(r.raw)}</pre>
    <div class="row" style="justify-content:flex-end;flex-wrap:wrap">${canDel ? `<button type="button" class="ghost" data-act="efDel" data-id="${esc(id)}" style="margin-inline-end:auto;color:var(--red)">Delete</button>` : ''}<button type="button" class="ghost" id="dCancel">Close</button>${canRev ? `<button type="button" class="ghost" data-act="efRet" data-id="${esc(id)}">Return to agent</button><button type="button" class="p" data-act="efAcc" data-id="${esc(id)}">Accept</button>` : ''}</div>`, async () => {});
}

/* supervisor review queue */
function vEfile() {
  const E = EF();
  if (!E.on) return `<div class="card"><h2>E-filing pilot <small>off</small></h2><p class="mut">The e-filing pilot is switched off. ${isAdmin() ? 'Turn it on in Setup › E-filing pilot, and choose the pilot airlines and agents there.' : 'The admin switches it on in Setup.'}</p></div>`;
  const f = S.func, sh = S.shift, al = allocOf(sh, f), fl = shiftFlights(sh).filter(x => efAir(x.al));
  const rows = fl.map(x => ({ x, F: efFlight(x, f) }));
  const cnt = s => rows.filter(r => r.F.st === s).length;
  const wait = S.efile.filter(r => r.status === 'Waiting' && r.shift === sh && r.func === f).sort((a, b) => String(a.ts).localeCompare(String(b.ts)));
  const kp = `<section class="kpis tk2" style="margin:0 0 14px"><div class="kpi"><b>${rows.filter(r => r.F.st !== 'na').length}</b><span>Pilot flights on this shift</span></div><div class="kpi good"><b>${cnt('green')}</b><span>Complete and accepted</span></div><div class="kpi ${wait.length ? 'warn' : ''}"><b>${wait.length}</b><span>Documents waiting for review</span></div><div class="kpi ${cnt('red') ? 'warn' : ''}"><b>${cnt('red')}</b><span>Flights needing action</span></div></section>`;
  const tr = rows.map(({ x, F }) => { const k = fKey(x), as = (al.assign[k] || []).filter(a => a.role !== 'Shadow').map(a => sn(a.id)), w = F.docs.filter(d => d.st === 'wait');
    return `<tr><td><span class="dot ${EF_FST[F.st][0]}" title="${esc(EF_FST[F.st][1])}" style="display:inline-block;margin:0 6px 0 0;${F.st === 'open' || F.st === 'na' ? 'background:var(--line)' : ''}"></span><b>${hhmm(x.std)}</b>${x.d ? '<small class="mut"> +1</small>' : ''}</td><td><b>${esc(fName(x))}</b><div class="mut sm">${esc(as.join(', ') || 'not allocated')}</div></td><td>${F.st === 'na' ? '<span class="tag">Cancelled / not handled</span>' : F.docs.map(efChip).join(' ')}</td>
      <td><div class="row" style="gap:6px;flex-wrap:nowrap">${w.length ? `<button class="sm p" data-act="efRev" data-k="${esc(k)}">Review ${w.length}</button>` : ''}${F.docs.some(d => d.r) ? `<button class="sm ghost" data-act="efHist" data-k="${esc(k)}">Files</button>` : ''}<button class="sm ghost" data-act="efNew" data-k="${esc(k)}" title="File on behalf of the agent">File</button></div></td></tr>`; }).join('');
  return `<div class="card"><h2>E-filing review <small>${esc(FUNCS[f].name)} · ${esc(SHN[sh])} ${esc(sh)} · ${esc(dLabel(S.date))}</small><span class="r"><button class="sm ghost" data-act="efJson">Download day (JSON)</button> <button class="sm p" data-act="efNew">File a document</button></span></h2>
    <p class="mut sm" style="margin:0">Agents file each message for their flights. You check each document for quality and safety, then accept it or return it with a note. Pilot airlines: <b>${esc(E.airlines.join(', '))}</b>. Required for ${esc(f)}: set per airline in Setup. Times are UTC; due times count from STD.</p></div>
    ${kp}
    <div class="card"><h2>Flights</h2>${rows.length ? `<div class="scroll"><table class="stack"><thead><tr><th>STD</th><th>Flight</th><th>Documents</th><th></th></tr></thead><tbody>${tr}</tbody></table></div>` : `<div class="empty">No pilot-airline flights on this shift${(S.dfs && S.dfs.flights) ? '' : '. Load the DFS for this date in Flights & DFS'}.</div>`}
    <p class="mut sm" style="margin:8px 0 0"><span class="tag ok">✓ accepted</span> <span class="tag am">… waiting for review</span> <span class="tag bad">✗ missing past due or returned</span> <span class="tag">not filed yet</span></p></div>
    <div class="card"><h2>Waiting for review <small>${wait.length}</small></h2>${wait.length ? wait.map(r => `<div class="ev"><div style="flex:1"><b>${esc(r.flt)} · ${esc(r.type)}</b> · ${esc(r.rx)}Z · ${esc(r.byName)}${efLateBy(r, r.std) > 0 ? ' <span class="tag am">late</span>' : ''}<div class="sm mut" data-noar style="font-family:ui-monospace,monospace;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:60ch">${esc(r.raw.split('\n').slice(0, 3).join(' | '))}</div></div><div class="row" style="gap:6px"><button class="sm ghost" data-act="efOpen" data-id="${esc(r._id)}">Open</button><button class="sm ghost" data-act="efRet" data-id="${esc(r._id)}">Return</button><button class="sm p" data-act="efAcc" data-id="${esc(r._id)}">Accept</button></div></div>`).join('') : '<p class="mut">Nothing waiting.</p>'}</div>`;
}
function efListDlg(k, onlyWait) {
  const L = S.efile.filter(r => r.fkey === k && (!onlyWait || r.status === 'Waiting')).sort((a, b) => String(b.ts).localeCompare(String(a.ts)));
  const x = ((S.dfs && S.dfs.flights) || []).find(y => fKey(y) === k);
  openDlg(`<h3 style="margin:0">${esc(x ? fName(x) : k.split('-')[0])} · filed documents</h3>${L.map(r => `<div class="ev"><div style="flex:1"><b>${esc(r.type)}</b> <span class="tag ${r.status === 'Accepted' ? 'ok' : r.status === 'Returned' ? 'bad' : 'am'}">${esc(r.status)}</span> · ${esc(r.rx)}Z · ${esc(r.byName)}${r.note ? `<div class="sm">${esc(r.note)}</div>` : ''}</div><div class="row" style="gap:6px"><button type="button" class="sm ghost" data-act="efOpen" data-id="${esc(r._id)}">Open</button>${!isStaff() && r.status === 'Waiting' ? `<button type="button" class="sm ghost" data-act="efRet" data-id="${esc(r._id)}">Return</button><button type="button" class="sm p" data-act="efAcc" data-id="${esc(r._id)}">Accept</button>` : ''}</div></div>`).join('') || '<p class="mut">Nothing filed.</p>'}
    <div class="row" style="justify-content:flex-end"><button type="button" class="ghost" id="dCancel">Close</button></div>`, async () => {});
}

/* agent page: chips and a File button under each pilot flight */
function efMine(f, func) {
  if (!efOn() || !f.x || !efAir(f.x.al)) return '';
  const F = efFlight(f.x, func); if (F.st === 'na') return '';
  const ret = F.docs.filter(d => d.st === 'ret');
  return `<div class="sm" style="margin-top:4px">E-file: ${F.docs.map(efChip).join(' ')}</div>${ret.map(d => `<div class="sm warnt">↩ ${esc(d.t)} returned by ${esc(d.r.revBy)}: ${esc(d.r.note || '')}. Correct it and file again.</div>`).join('')}`;
}
const efBtn = f => efOn() && f.x && efAir(f.x.al) ? `<button class="sm p" data-act="efNew" data-k="${esc(f.k)}">File document</button><button class="sm ghost" data-act="efHist" data-k="${esc(f.k)}">My files</button>` : '';

/* admin setup */
function efSetupCard() {
  if (!isAdmin()) return '';
  const E = EF(), types = Object.keys(EF_T).filter(t => t !== 'OTHER');
  const pool = FL.flatMap(fn => staffOf(fn).filter(s => !isSup(s) && !isEx(s.id)).map(s => ({ ...s, fn }))).sort((a, b) => a.fn.localeCompare(b.fn) || a.name.localeCompare(b.name));
  const chosen = pool.filter(s => E.agents.includes(s.id));
  const reqRow = al => FL.map(fn => `<td>${types.filter(t => EF_FN[t] === fn).map(t => `<label class="ck sm" style="display:inline-flex;margin-inline-end:8px"><input type="checkbox" class="efq" data-al="${esc(al)}" data-f="${fn}" data-t="${t}" ${efReq(al, fn).includes(t) ? 'checked' : ''}> ${esc(t)}</label>`).join('')}</td>`).join('');
  return `<form class="card" id="efSetF"><h2>Part 3 · E-filing pilot <small>${E.on ? 'on' : 'off'}${E.start ? ' · started ' + esc(fmtD(E.start)) : ''}</small><span class="r"><button type="button" class="sm ${E.on ? 'ghost' : 'p'}" data-act="efOnOff">${E.on ? 'Turn the pilot off' : 'Turn the pilot on'}</button></span></h2>
    <p class="mut sm" style="margin:0 0 10px">Planned after phase 2 (staff access). Pilot agents file each message for their flights (paste or drop); supervisors review them in E-filing. Only the agents ticked below can sign in while staff logins (phase 2) stay off. File message text only, never passenger lists.</p>
    <div class="fg"><div class="f"><label for="efAir">Pilot airlines (codes, comma separated)</label><input id="efAir" value="${esc(E.airlines.join(', '))}"></div></div>
    <h2 style="margin-top:12px;font-size:16px">Required documents per airline <small>ticked = required on every flight; others can still be filed</small></h2>
    <div class="scroll"><table class="stack"><thead><tr><th>Airline</th><th>LC</th><th>FIC</th></tr></thead><tbody>${E.airlines.map(al => `<tr><td><b>${esc(al)}</b></td>${reqRow(al)}</tr>`).join('')}</tbody></table></div>
    <h2 style="margin-top:12px;font-size:16px">Due times <small>minutes after STD (negative = before STD)</small></h2>
    <div class="fg">${types.map(t => `<div class="f"><label for="efd-${t}">${esc(t)} · ${esc(EF_T[t])}</label><input id="efd-${t}" class="efd" data-t="${t}" type="number" step="5" value="${esc(E.due[t])}"></div>`).join('')}</div>
    <h2 style="margin-top:12px;font-size:16px">Pilot agents <small>${chosen.length} chosen</small></h2>
    <div class="scroll" style="max-height:36vh"><table class="stack"><thead><tr><th>Pilot</th><th>Staff</th><th>Function</th><th>Login</th><th></th></tr></thead><tbody>${pool.map(s => { const u = S.users[s.id], on = E.agents.includes(s.id); return `<tr><td><input type="checkbox" class="efa" data-id="${esc(s.id)}" ${on ? 'checked' : ''} aria-label="Pilot agent ${esc(s.name)}"></td><td>${esc(s.name)} <span class="mut sm">${esc(s.id)}</span></td><td>${esc(s.fn)}</td><td>${u ? (u.active === false ? '<span class="tag bad">Disabled</span>' : `<span class="tag g">Active</span>${u.role !== 'staff' ? ' <span class="tag">' + esc(u.role) + '</span>' : ''}`) : '<span class="mut">No login</span>'}</td><td>${on && (!u || u.role === 'staff') ? `<button type="button" class="sm ${u ? 'ghost' : 'p'}" data-act="efPw" data-u="${esc(s.id)}" data-n="${esc(s.name)}" data-f="${esc(s.fn)}">${u ? 'Reset password' : 'Create login'}</button>` : ''}</td></tr>`; }).join('')}</tbody></table></div>
    <div class="row" style="margin-top:10px"><button class="p">Save pilot settings</button></div></form>`;
}
async function efSaveSet(extra) {
  const E = EF(), cur = S.efSet || {};
  const doc = { on: E.on, airlines: E.airlines, agents: E.agents, base: E.base, req: E.req, due: E.due, ...cur, ...extra, by: me(), at: nowStamp() };
  delete doc._id; S.efSet = doc; await Store.set('settings/efile', doc);
}

/* admin analytics: pilot measures over the chosen period */
function efStats(D) {
  const E = EF(), recs = D.efile || [], N = NAMES();
  const last = {}; recs.forEach(r => { const k = `${r.date}|${r.fkey}|${r.type}`; if (!last[k] || String(r.ts) > String(last[k].ts)) last[k] = r; });
  const fn = {}; FL.forEach(f => fn[f] = { flights: 0, complete: 0, filedAll: 0, reviewed: 0, docs: 0 });
  const start = E.start || '9999', seen = {}; /* flights handled since the pilot started: keys of the saved allocations (FIC counts the same flights) */
  D.alloc.forEach(a => { if (a.imp || !a.date || a.date < start) return; Object.keys(a.assign || {}).forEach(k => { if (!E.airlines.includes(k.slice(0, 2))) return; const id = a.date + '|' + k; if (/CANX|XXLD/.test((a.fst || {})[k] || '')) seen[id] = 'x'; else if (!seen[id]) seen[id] = 1; }); });
  Object.entries(seen).forEach(([id, v]) => { if (v === 'x') return; const [date, k] = id.split('|'), al = k.slice(0, 2);
    FL.forEach(f => { const req = efReq(al, f); if (!req.length) return; const ds = req.map(t => last[`${date}|${k}|${t}`]); const R = fn[f]; R.flights++; if (ds.every(Boolean)) R.filedAll++; if (ds.every(d => d && d.status === 'Accepted')) R.complete++; if (ds.every(d => d && d.status !== 'Waiting')) R.reviewed++; }); });
  const L = Object.values(last); let onTime = 0; L.forEach(r => { if (efLateBy(r, r.std) <= 0) onTime++; if (fn[r.func]) fn[r.func].docs++; });
  const ag = {}; recs.forEach(r => { const a = ag[r.by] = ag[r.by] || { name: N[r.by] || r.byName || r.by, id: r.by, filed: 0, late: 0, ret: 0, acc: 0 }; a.filed++; if (efLateBy(r, r.std) > 0) a.late++; if (r.status === 'Returned') a.ret++; if (r.status === 'Accepted') a.acc++; });
  return { fn, docs: L.length, onTime, returned: recs.filter(r => r.status === 'Returned').length, all: recs.length, agents: Object.values(ag).sort((a, b) => b.filed - a.filed) };
}
function efKpi(D) {
  const s = efStats(D), pc = (a, b) => b ? Math.round(a * 100 / b) + '%' : '-', tot = k => FL.reduce((n, f) => n + s.fn[f][k], 0);
  return `<section class="kpis tk2" style="margin:0 0 14px"><div class="kpi ${tot('flights') && tot('filedAll') / tot('flights') >= .95 ? 'good' : 'warn'}"><b>${pc(tot('filedAll'), tot('flights'))}</b><span>Flights with every required document (target 95%)</span></div><div class="kpi ${s.docs && s.onTime / s.docs >= .9 ? 'good' : 'warn'}"><b>${pc(s.onTime, s.docs)}</b><span>Documents filed by their due time (target 90%)</span></div><div class="kpi ${tot('flights') && tot('reviewed') / tot('flights') >= .95 ? 'good' : 'warn'}"><b>${pc(tot('reviewed'), tot('flights'))}</b><span>Flights fully reviewed (target 95%)</span></div><div class="kpi"><b>${s.returned}</b><span>Documents returned for correction</span></div></section>
    <div class="grid g2" style="margin-top:0"><div class="card"><h2>By function</h2><table class="stack"><thead><tr><th>Function</th><th>Pilot flights</th><th>All filed</th><th>Complete (accepted)</th><th>Reviewed</th></tr></thead><tbody>${FL.map(f => { const R = s.fn[f]; return `<tr><td><b>${esc(f)}</b></td><td>${R.flights}</td><td>${R.filedAll} · ${pc(R.filedAll, R.flights)}</td><td>${R.complete} · ${pc(R.complete, R.flights)}</td><td>${pc(R.reviewed, R.flights)}</td></tr>`; }).join('')}</tbody></table><p class="mut sm">Pilot flights = allocated flights of the pilot airlines from the pilot start (${esc(EF().start ? fmtD(EF().start) : 'not started')}), without cancelled or not-handled ones. Airlines: ${esc(EF().airlines.join(', '))}.</p></div>
    <div class="card"><h2>By agent <small>${s.agents.length}</small></h2>${s.agents.length ? `<div class="scroll" style="max-height:44vh"><table class="stack"><thead><tr><th>Filed by</th><th>Documents</th><th>Late</th><th>Returned</th><th>Accepted</th></tr></thead><tbody>${s.agents.map(a => `<tr><td>${esc(a.name)}</td><td>${a.filed}</td><td>${a.late}</td><td>${a.ret}</td><td>${a.acc}</td></tr>`).join('')}</tbody></table></div>` : '<p class="mut">Nothing filed in this period yet.</p>'}</div></div>`;
}

/* data */
const _subscribeEf = subscribe;
subscribe = function () { _subscribeEf(); Store.watchQuery('efile', 'date', S.date, d => { S.efile = d; render(); }); Store.watchDoc('settings/efile', d => { S.efSet = d || null; render(); }); };

/* actions */
document.addEventListener('click', async ev => {
  const b = ev.target.closest('[data-act]'); if (!b || !/^ef[A-Z]/.test(b.dataset.act || '')) return;
  const a = b.dataset.act, id = b.dataset.id, d = $('#dlg');
  try {
    if (a === 'efNew') { efFileDlg(b.dataset.k || ''); return; }
    if (a === 'efOpen') { efViewDlg(id); return; }
    if (a === 'efRev') { efListDlg(b.dataset.k, true); return; }
    if (a === 'efHist') { efListDlg(b.dataset.k, false); return; }
    if (a === 'efAcc') { const r = S.efile.find(x => x._id === id); if (!r) return; const { _id, ...n } = r; await Store.set('efile/' + id, { ...n, status: 'Accepted', revBy: me() || SESSION.name, revAt: nowStamp(), note: '' }); toast(`${r.type} ${r.flt} accepted`); if (d.open) d.close(); return; }
    if (a === 'efRet') { const r = S.efile.find(x => x._id === id); if (!r) return; if (d.open) d.close();
      fDlg(`Return ${r.type} · ${r.flt} to ${r.byName}`, [{ k: 'note', label: 'What must be corrected', type: 'textarea', req: 1, ph: 'e.g. wrong off-block time, MVT shows 0742 but actual was 0752' }], async v => { const { _id, ...n } = r; await Store.set('efile/' + id, { ...n, status: 'Returned', revBy: me() || SESSION.name, revAt: nowStamp(), note: v.note }); toast('Returned to the agent'); }, { ok: 'Return' }); return; }
    if (a === 'efDel') { await Store.del('efile/' + id); toast('Deleted'); if (d.open) d.close(); return; }
    if (a === 'efJson') { await save(`SGS_efile_${S.date}.json`, JSON.stringify({ date: S.date, airlines: EF().airlines, records: S.efile.map(({ _id, ...r }) => ({ id: _id, ...r })) }, null, 1)); return; }
    if (a === 'efOnOff') { await efSaveSet({ on: !efOn(), ...(!efOn() && !EF().start ? { start: S.date > todayISO() ? S.date : todayISO() } : {}) }); toast(efOn() ? 'E-filing pilot on' : 'E-filing pilot off'); render(); return; }
    if (a === 'efPw') { const pw = randPw(), em = emailOf(b.dataset.u); await setPassword(b.dataset.u, { role: 'staff', name: b.dataset.n, func: b.dataset.f, email: em, active: true }, pw, true); sendPwDlg(b.dataset.n, em, pw); return; }
  } catch (e) { toast('Not saved: ' + (e.message || e)); }
});
document.addEventListener('submit', async ev => {
  if (!ev.target || ev.target.id !== 'efSetF') return; ev.preventDefault();
  try {
    const airlines = [...new Set($('#efAir').value.toUpperCase().split(/[\s,;]+/).filter(x => /^[A-Z0-9]{2}$/.test(x)))];
    const req = {}; airlines.forEach(al => { req[al] = { LC: [], FIC: [] }; });
    document.querySelectorAll('.efq').forEach(c => { if (c.checked && req[c.dataset.al]) req[c.dataset.al][c.dataset.f].push(c.dataset.t); });
    airlines.forEach(al => { if (!document.querySelector(`.efq[data-al="${al}"]`)) req[al] = { ...EF().base }; });
    const due = {}; document.querySelectorAll('.efd').forEach(i => { due[i.dataset.t] = +i.value || 0; });
    const agents = [...document.querySelectorAll('.efa')].filter(c => c.checked).map(c => c.dataset.id);
    await efSaveSet({ airlines, req, due, agents }); toast('Pilot settings saved'); render();
  } catch (e) { toast('Not saved: ' + (e.message || e)); }
});

/* wire in */
VIEWS.efile = () => vEfile();
const _setupEf = VIEWS.setup; VIEWS.setup = () => { const h = _setupEf(); return isAdmin() ? h + efSetupCard() : h; };
const _shiftEf = VIEWS.shift; VIEWS.shift = () => { const n = efOn() ? S.efile.filter(r => r.status === 'Waiting' && r.shift === S.shift && r.func === S.func).length : 0; return (n && !isStaff() ? `<div class="banner" style="margin-bottom:12px">🗂 ${n} e-filed document(s) waiting for your review on this shift. <a href="#efile">Open E-filing</a></div>` : '') + _shiftEf(); };
for (const k of Object.keys(VIEWS)) { const f0 = VIEWS[k]; VIEWS[k] = () => { const ne = $('#navE'); if (ne) ne.hidden = !(efOn() || isAdmin()); return f0(); }; }

/* ---------- data storage (GitHub Pages version): keep the current month + 3 in Supabase, archive older months to a file ---------- */
const KEEP_MONTHS = 3;
function storageCard() {
  if (!isAdmin() || !AUTH) return '';
  const cut = addMonths(todayISO().slice(0, 7), -KEEP_MONTHS);
  const na = Object.values(S.users).filter(u => u.noAccount && u.active !== false);
  return `${na.length ? `<div class="card"><h2>Accounts to create <small>${na.length}</small><span class="r"><button class="p sm" data-act="dsAcc">Create with random passwords</button> <button class="sm ghost" data-act="dsAccOne">Use one temporary password for all</button></span></h2><p class="mut sm" style="margin:0">${esc(na.map(u => u.name).join(', '))}. Each gets a temporary password, shown once, to send privately on Teams. They choose their own at the first sign-in.</p></div>` : ''}<div class="card"><h2>Data storage <small>Supabase</small></h2><p class="mut sm" style="margin:0 0 10px">The database keeps the current month and the ${KEEP_MONTHS} months before it (from ${esc(fmtD(cut + '-01').slice(2))}). Archive saves every older record to one file on your PC or OneDrive, then removes it from the database. Import loads a data file back, for example an archive you want to look at again in Admin analytics.</p>
    <div class="row"><button class="p" data-act="dsArch">Archive months before ${esc(fmtD(cut + '-01').slice(2))}</button><label class="sm" style="display:inline-flex"><input type="file" id="dsImp" accept=".json" hidden><span class="ghost" style="border:1px solid var(--line);border-radius:8px;padding:9px 14px;cursor:pointer">Import a data file</span></label></div></div>`;
}
document.addEventListener('click', async ev => {
  const b = ev.target.closest('[data-act="dsAcc"]'); if (!b || !isAdmin() || !AUTH) return; b.disabled = true;
  const out = []; try { for (const u of Object.values(S.users).filter(x => x.noAccount && x.active !== false)) { const pw = randPw(); const { _id, noAccount, ...base } = u; await setPassword(u.user, base, pw, true); out.push({ name: u.name, email: authEmail(u.user), pw }); } } catch (e) { toast('Stopped: ' + (e.message || e)); }
  b.disabled = false; if (out.length) pwListDlg(out);
});
document.addEventListener('click', async ev => {
  const b = ev.target.closest('[data-act="dsAccOne"]'); if (!b || !isAdmin() || !AUTH) return;
  const na = Object.values(S.users).filter(x => x.noAccount && x.active !== false); if (!na.length) return;
  openDlg(`<h3 style="margin:0">One temporary password for ${na.length} supervisors</h3><p class="mut sm">Type the password you will send them. Everyone must choose their own at the first sign-in. Until then anyone who knows it can sign in as a colleague, so send it privately and ask them to sign in soon.</p>
   <div class="f"><label for="op1">Temporary password (at least 8 characters)</label><input id="op1" type="password" minlength="8" required autocomplete="new-password"></div>
   <div class="f"><label for="op2">Repeat it</label><input id="op2" type="password" minlength="8" required autocomplete="new-password"></div>
   <div class="row"><button type="button" class="ghost" id="dCancel">Cancel</button><button class="p" value="ok">Create ${na.length} logins</button></div>`, async () => {
    const p1 = $('#op1').value, p2 = $('#op2').value;
    if (p1.length < 8) throw new Error('use at least 8 characters'); if (p1 !== p2) throw new Error('the two passwords are different');
    let n = 0; try { for (const u of na) { const { _id, noAccount, ...base } = u; await setPassword(u.user, base, p1, true); n++; } } catch (e) { toast(`Stopped after ${n}: ` + (e.message || e)); return; }
    toast(`${n} logins created. Each must change the password at first sign-in.`);
  });
});
document.addEventListener('click', async ev => {
  const b = ev.target.closest('[data-act="dsArch"]'); if (!b || !isAdmin() || !AUTH) return;
  try {
    const cut = addMonths(todayISO().slice(0, 7), -KEEP_MONTHS); b.disabled = true; toast('Reading old records…');
    const rows = await Store.db.olderThan(cut); b.disabled = false;
    if (!rows.length) return toast('Nothing older than ' + cut + ' to archive');
    const months = [...new Set(rows.map(r => r.data.month))].sort(), name = `SGS_shift_archive_${months[0]}_to_${months[months.length - 1]}.json`;
    await dl.save({ filename: name, data: JSON.stringify({ app: 'sgs-shift', kind: 'archive', made: nowStamp(), months, records: rows }) });
    openDlg(`<h3 style="margin:0">Remove ${rows.length} archived records?</h3><p class="sm">The file <b>${esc(name)}</b> was saved to your Downloads (${esc(months.join(', '))}). Check it is there and keep it on your PC or OneDrive. Then remove these records from the database. You can import the file again at any time.</p><div class="row" style="justify-content:flex-end"><button type="button" class="ghost" id="dCancel">Keep them for now</button><button class="p">Remove from database</button></div>`, async () => { await Store.db.bulkDel(rows); toast(rows.length + ' records archived'); });
  } catch (e) { b.disabled = false; toast('Archive failed: ' + (e.message || e)); }
});
document.addEventListener('change', async ev => {
  if (!ev.target || !['dsImp', 'bkImp'].includes(ev.target.id) || !isAdmin()) return;
  const fi = ev.target.files[0]; if (!fi) return;
  try { const j = JSON.parse(await fi.text()), rows = (j.records || []).filter(r => r && r.coll && r.id && r.data && !(r.coll === 'users' && (r.data.hash || r.data.role === 'admin')));
    if (!rows.length) return toast('No records in this file');
    openDlg(`<h3 style="margin:0">Import ${rows.length} records?</h3><p class="sm">From ${esc(fi.name)}${j.months ? ' · ' + esc(j.months.join(', ')) : ''}. Records with the same key are replaced. Passwords are never imported.</p><div class="row" style="justify-content:flex-end"><button type="button" class="ghost" id="dCancel">Cancel</button><button class="p">Import</button></div>`, async () => { toast('Importing…'); if (AUTH) await Store.db.bulkPut(rows); else for (const r of rows) await Store.rawSet(r.coll + '/' + r.id, r.data); Hist.idx = null; Hist.m = {}; Hist.p = {}; toast(rows.length + ' records imported'); subscribe(); });
  } catch (e) { toast('Not a data file: ' + (e.message || e)); } finally { ev.target.value = ''; }
});
{ const _setupDs = VIEWS.setup; VIEWS.setup = () => { const h = _setupDs(); return isAdmin() ? h + storageCard() : h; }; }

/* GitHub Pages version: the excluded-staff list and admin names live in the database (settings/private), not in the public code */
if (window.SGS_CFG && SGS_CFG.url) { const _subPriv = subscribe; subscribe = function () { _subPriv(); if (AUTH && SESSION) Store.watchDoc('settings/private', d => { if (d) { (d.excl || []).forEach(x => EXCL.add(String(x))); if (d.admins) ADMINS.splice(0, ADMINS.length, ...d.admins); } render(); }); }; }

/* ---------- INFORM duty codes reference (Rosters page) ---------- */
function informCard() {
  const g = k => INFORM.filter(r => r[4] === k);
  const tbl = L => `<table class="stack"><thead><tr><th>Code</th><th>Time (LT)</th><th>Hours</th><th>OT h</th><th>Shift</th></tr></thead><tbody>${L.map(r => `<tr><td><b>${esc(r[0])}</b></td><td>${esc(r[1].slice(0, 2) + ':' + r[1].slice(2, 4) + '–' + r[1].slice(5, 7) + ':' + r[1].slice(7, 9))}</td><td>${esc(r[2])}</td><td>${esc(r[3] || 0)}</td><td>${esc(letter(r[0]) || '-')}</td></tr>`).join('')}</tbody></table>`;
  return `<details class="card" style="margin-top:12px"><summary><b>Duty codes reference (INFORM)</b> <span class="mut sm">${INFORM.length} codes · used to place every code on shift A, B or C</span></summary>
  <p class="mut sm">A, B and C follow the code letter; other codes go by start time (03:00–10:59 A, 11:00–18:59 B, else C). Long duties that cover 3 hours or more of the next shift also show there, marked "cont.". Off codes: R, RR, V, TR, SL, OFF.</p>
  <div class="grid g3">${['E', 'S', 'O'].map(k => `<div><h3 style="margin:6px 0">${esc(INF_G[k])} <small class="mut">${g(k).length}</small></h3><div class="scroll" style="max-height:420px">${tbl(g(k))}</div></div>`).join('')}</div></details>`;
}
{ const _rosInf = VIEWS.roster; VIEWS.roster = () => _rosInf() + (rMode === 'DM' ? '' : informCard()); }

/* ---------- Live user tracker (admin only) ---------- */
const PR = { list: [], t: null, since: null };
const prKey = () => SESSION ? String(SESSION.role === 'admin' ? 'admin-' + SESSION.name : SESSION.user).replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 60) : '';
const prDev = () => { const u = navigator.userAgent || ''; return /iPad|Tablet/i.test(u) ? 'Tablet' : /Mobi|Android|iPhone/i.test(u) ? 'Phone' : 'Computer'; };
async function prBeat(leaving) {
  if (!SESSION) return; const k = prKey(); if (!k) return;
  if (!PR.since) PR.since = Date.now();
  const d = { kind: 'p', user: SESSION.user, name: SESSION.name || SESSION.user, role: SESSION.role, func: SESSION.func || '', view: leaving ? '' : view, away: !!document.hidden, dev: prDev(), since: PR.since, at: Date.now(), out: !!leaving, date: todayISO() };
  try { await Store.rawSet('presence/' + k, d); } catch (e) {}
}
function prStart() { clearInterval(PR.t); PR.since = null; PR.k = prKey(); prBeat(); PR.t = setInterval(() => prBeat(), 60000); }
setInterval(() => { const k = SESSION ? prKey() : ''; if (k !== (PR.k || '')) { if (k) prStart(); else { clearInterval(PR.t); PR.k = ''; } } }, 3000);
document.addEventListener('visibilitychange', () => prBeat());
window.addEventListener('hashchange', () => setTimeout(() => prBeat(), 50));
window.addEventListener('pagehide', () => prBeat(true));
const _subscribePr = subscribe;
subscribe = function () { _subscribePr(); Store.watchQuery('presence', 'kind', 'p', d => { PR.list = d; if (isAdmin() && view === 'kpi') render(); }); };
const _signOutPr = signOut;
signOut = function () { clearInterval(PR.t); PR.k = ''; const p = SESSION ? prBeat(true) : null; Promise.resolve(p).finally(() => _signOutPr()); };
const PR_VIEW = { shift: 'My shift', flights: 'Flights & DFS', roster: 'Rosters', training: 'LC training', audit: 'Audit', exports: 'Reports & email', setup: 'Setup', log: 'Change log', kpi: 'Admin analytics', me: 'My page', efile: 'E-filing' };
const prAgo = ms => { const m = Math.round((Date.now() - ms) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.floor(m / 60) + ' h ' + (m % 60) + ' min ago' : Math.floor(m / 1440) + ' d ago'; };
function prCard() {
  if (!isAdmin()) return '';
  const now = Date.now(), L = PR.list.filter(p => p.at).sort((a, b) => b.at - a.at);
  const on = L.filter(p => !p.out && now - p.at < 150000), on1 = new Set(on.map(p => p._id));
  const td = L.filter(p => !on1.has(p._id) && p.date === todayISO()), old = L.filter(p => !on1.has(p._id) && p.date !== todayISO() && now - p.at < 7 * 864e5);
  const who = p => `<b>${esc(p.name)}</b> <span class="mut sm">${p.role === 'admin' ? 'admin' : esc((p.func ? p.func + ' ' : '') + (p.role === 'staff' ? 'staff' : 'supervisor'))}</span>`;
  const rows = (A, live) => A.length ? `<div class="scroll"><table><thead><tr><th>Who</th><th>${live ? 'Now on' : 'Last page'}</th><th>Device</th><th>${live ? 'Signed in' : 'Last seen'}</th></tr></thead><tbody>${A.map(p => `<tr><td>${live ? `<span title="${p.away ? 'App open in the background' : 'Active'}" style="display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:6px;background:${p.away ? '#e0a100' : '#1a9e4b'}"></span>` : ''}${who(p)}</td><td>${esc(PR_VIEW[p.view] || p.view || '-')}${live && p.away ? ' <span class="mut sm">(in background)</span>' : ''}</td><td>${esc(p.dev || '')}</td><td>${live ? (p.since ? prAgo(p.since) : '') : prAgo(p.at)}</td></tr>`).join('')}</tbody></table></div>` : '';
  return `<div class="card"><h2>Who is using the system <small>live · admins only</small></h2>
  <p style="margin:4px 0 8px"><b>${on.length}</b> online now${on.length ? '' : ' <span class="mut sm">(no one else is signed in)</span>'}</p>${rows(on, 1)}
  ${td.length ? `<h3 style="margin:14px 0 6px">Earlier today (${td.length})</h3>${rows(td)}` : ''}
  ${old.length ? `<details style="margin-top:10px"><summary>Last 7 days (${old.length})</summary>${rows(old)}</details>` : ''}
  <p class="mut sm" style="margin:8px 0 0">Green = using the app now. Amber = app open in the background. A person drops off about 2 minutes after closing the app.</p></div>`;
}
{ const _kpiPr = VIEWS.kpi; VIEWS.kpi = () => isAdmin() ? prCard() + _kpiPr() : _kpiPr(); }
setInterval(() => { if (isAdmin() && view === 'kpi' && SESSION) render(); }, 60000);

/* ---------- Arabic interface (UI only; reports, names and data stay as entered) ---------- */
const LANG = (() => { try { return localStorage.getItem('sgs-lang') || 'en'; } catch (e) { return 'en'; } })();
const AR = {"Take over and staff briefing": "الاستلام وإحاطة الموظفين", "Shift briefing given to staff": "تمت إحاطة الموظفين بالمناوبة", "Brief the team at the start: safety, today's flights and changes, special loads, staffing.": "أحط الفريق في البداية: السلامة، رحلات اليوم والتغييرات، الحمولات الخاصة، الموظفون.", "Reminder": "تذكير", "Give the shift briefing to staff": "قدّم إحاطة المناوبة للموظفين", "LC shift audit not done yet": "لم يتم تدقيق مناوبة LC بعد", "start it": "ابدأه", "+ Suggested lines": "+ أسطر مقترحة", "Nothing open to suggest": "لا توجد مسائل مفتوحة للاقتراح", "Confirm devices and vehicles checked": "تأكيد فحص الأجهزة والمركبات", "Everyone present, no overtime unless you add it": "الجميع حاضر ولا عمل إضافي ما لم تضفه", "Only when an aircraft is moved": "فقط عند تحريك طائرة", "How delays work": "كيف تعمل التأخيرات", "Shift briefing recorded": "تم تسجيل الإحاطة", "Briefing tick removed": "تم إلغاء تسجيل الإحاطة", "Shift briefing to staff not ticked": "لم يتم تسجيل إحاطة الموظفين", "ULD plans": "خطط الحاويات", "ULD / basement baggage plans": "خطط حاويات الأمتعة / القبو", "Plan": "الخطة", "Final": "النهائي", "no plan": "لا توجد خطة", "waiting": "بانتظار", "Download all · Excel": "تحميل الكل · Excel", "Download all · PDF": "تحميل الكل · PDF", "All airlines": "كل شركات الطيران", "+ Add line": "+ إضافة سطر", "ULD plan saved": "تم حفظ خطة الحاويات", "Basement final saved": "تم حفظ النهائي من القبو", "Note added": "تمت إضافة الملاحظة", "LC plan": "خطة مراقبة الحمولة", "Basement final": "النهائي من القبو", "Plan vs final": "الخطة مقابل النهائي", "Skip · none this shift": "تخطي · لا يوجد في هذه النوبة", "Overtime step skipped": "تم تخطي خطوة العمل الإضافي", "Skip removed": "تم إلغاء التخطي", "undo": "تراجع", "No overtime and everyone present this shift": "لا عمل إضافي والجميع حاضر في هذه النوبة", "Aircraft repositions": "إعادة تمركز الطائرات","Add reposition": "إضافة إعادة تمركز","Add aircraft reposition": "إضافة إعادة تمركز طائرة","Edit reposition": "تعديل إعادة التمركز","Old parking": "الموقف القديم","New parking": "الموقف الجديد","Tow or taxi": "سحب أو تحرك ذاتي","Tow": "سحب","Taxi": "تحرك ذاتي","Information received from": "المعلومة واردة من","Info received from": "المعلومة من","Aircraft registration (optional)": "تسجيل الطائرة (اختياري)","Time (UTC)": "الوقت (UTC)","Remarks": "ملاحظات","Remove reposition": "حذف إعادة التمركز","Reposition saved": "تم حفظ إعادة التمركز","Reposition updated": "تم تحديث إعادة التمركز","Reposition removed": "تم حذف إعادة التمركز","No repositions this shift.": "لا توجد إعادة تمركز في هذه النوبة.","Flight / aircraft": "الرحلة / الطائرة","Amend": "تعديل","Amend delay": "تعديل التأخير","Save amendment": "حفظ التعديل","Delay amended": "تم تعديل التأخير","Change informed by (who told us)": "التعديل أُبلغ من (من أبلغنا)","Comment on the change": "تعليق على التعديل","Only correcting my own typing (no new information)": "تصحيح كتابتي فقط (لا معلومة جديدة)","Earlier versions": "النسخ السابقة","Amended": "معدّل","Corrected": "مصحّح", "Download PDF": "تحميل PDF", "Web page (.html)": "صفحة ويب (.html)", "Making the PDF…": "جارٍ إنشاء ملف PDF…", "PDF saved": "تم حفظ ملف PDF", "ETD date (UTC)": "تاريخ المغادرة المتوقع (UTC)", "Next day": "اليوم التالي", "Note on staff copy": "ملاحظة تظهر للموظف", "Completed by previous shift": "اكتملت من المناوبة السابقة", "DONE by prev. shift": "اكتملت (المناوبة السابقة)", "Edit event": "تعديل الحدث", "Event updated": "تم تعديل الحدث", "Event": "الحدث", "Edit": "تعديل", "Write the event, or use × to remove it": "اكتب الحدث، أو استخدم × لحذفه", "Outlook in browser": "Outlook في المتصفح", "Outlook app": "تطبيق Outlook", "Default mail app": "تطبيق البريد الافتراضي", "Reset & email": "إعادة تعيين وإرسال", "Admin password": "كلمة مرور المسؤول", "Sign in as admin": "الدخول كمسؤول", "Username (your SGS email)": "اسم المستخدم (بريد SGS الخاص بك)", "(imported from email)": "(مستورد من البريد)", "+ Staff": "+ موظف", ": (removed)": ": (محذوف)", "A · Morning": "A · الصباحية", "B · Afternoon": "B · المسائية", "C · Night": "C · الليلية", "Account": "الحساب", "Acting shift supervisor": "مشرف المناوبة بالإنابة", "Action taken / coaching": "الإجراء المتخذ / التوجيه", "Active": "نشط", "Add LC part": "إضافة جزء LC", "Add another supervisor": "إضافة مشرف آخر", "Add delay": "إضافة تأخير", "Add delay · FIC part": "إضافة تأخير · جزء FIC", "Add delay · LC part": "إضافة تأخير · جزء LC", "Add event": "إضافة حدث", "Add flight": "إضافة رحلة", "Add item": "إضافة عنصر", "Add overtime": "إضافة عمل إضافي", "Add record": "إضافة سجل", "Add staff from another shift (extension or OT)": "إضافة موظف من مناوبة أخرى (تمديد أو عمل إضافي)", "Admin": "المسؤول", "Admin analytics": "تحليلات الإدارة", "Admin · admin": "المسؤول · admin", "Agent": "الموظف", "Aircraft on ground, diversions, open issues": "طائرات متوقفة، تحويلات، مسائل مفتوحة", "Airline": "شركة الطيران", "Airline complaints": "شكاوى شركات الطيران", "Airline weights": "أوزان شركات الطيران", "Airline-specific procedure (AHM / airline manual)": "إجراء خاص بشركة الطيران (AHM / دليل الشركة)", "All groups / teams": "كل المجموعات / الفرق", "All ops normal": "كل العمليات طبيعية", "All present.": "الجميع حاضرون.", "Allocate flights": "توزيع الرحلات", "Allocated": "موزّع", "Anything the admin should know (optional)": "أي شيء يجب أن يعرفه المسؤول (اختياري)", "Apron {0}": "الساحة {0}", "As sup": "كمشرف", "Attendance": "الحضور", "Attendance & OT": "الحضور والعمل الإضافي", "Attendance duty report": "تقرير حضور المناوبة", "Attendance entries": "قيود الحضور", "Attendance · {0}": "الحضور · {0}", "Audited by": "تم التدقيق بواسطة", "Audits": "التدقيقات", "Audits done today with findings and actions": "تدقيقات اليوم مع الملاحظات والإجراءات", "Audits on {0}": "التدقيقات في {0}", "Auto-allocate the rest": "توزيع الباقي تلقائياً", "Built from every saved allocation (LC and FIC), shift record, delay, flight issue, audit, overtime, attendance, shift-lead change and the change log in the period. Cancelled and not-handled flights are skipped.": "مبني من كل توزيع محفوظ (LC وFIC) وسجل مناوبة وتأخير وملاحظة رحلة وتدقيق وعمل إضافي وحضور وتغيير قيادة المناوبة وسجل التغييرات في الفترة. الرحلات الملغاة وغير المخدومة مستثناة.", "Cancel": "إلغاء", "Cancelled": "ملغاة", "Cargo only": "شحن فقط", "Certificate": "الشهادة", "Change": "تغيير", "Change log": "سجل التغييرات", "Change password": "تغيير كلمة المرور", "Change the supervisor or TRC duty manager, or add a second supervisor": "تغيير المشرف أو مدير المناوبة TRC، أو إضافة مشرف ثانٍ", "Changed by": "غيّره", "Changes made": "التغييرات المُجراة", "Chargeable SGS": "على حساب SGS", "Chargeable on SGS": "على حساب SGS", "Choose…": "اختر…", "Clear": "مسح", "Code": "الرمز", "Confirm all items checked": "تأكيد فحص كل العناصر", "Confirmed by (SGS)": "أكّده (SGS)", "Contact": "التواصل", "Copy": "نسخ", "Copy as WhatsApp text": "نسخ كنص واتساب", "Copy email text": "نسخ نص البريد", "Copy yesterday": "نسخ الأمس", "Counts come from the name each entry was saved under. \"Changes made\" counts entries in the change log (admin and supervisor accounts).": "الأعداد مأخوذة من الاسم الذي حُفظ به كل قيد. \"التغييرات المُجراة\" تعدّ قيود سجل التغييرات (حسابات المسؤول والمشرفين).", "Create account": "إنشاء حساب", "Custom": "مخصص", "DG exp {0}": "DG ينتهي {0}", "DG expired": "DG منتهية", "Daily flight schedule (DFS) · {0}": "جدول الرحلات اليومي (DFS) · {0}", "Daily shift report · LC + FIC": "تقرير المناوبة اليومي · LC + FIC", "Damaged": "تالف", "Date": "التاريخ", "Dates are expiry dates. LIMITLESS, User (system user) and licence numbers (JEDR…) count as valid. Red = expired, amber = within {0} days.": "التواريخ هي تواريخ الانتهاء. LIMITLESS وUser (مستخدم النظام) وأرقام الرخص (JEDR…) تُعد سارية. الأحمر = منتهية، الكهرماني = خلال {0} يوماً.", "Days": "الأيام", "Delay code(s)": "رمز (رموز) التأخير", "Delay given by (airline)": "التأخير من (شركة الطيران)", "Delay time": "مدة التأخير", "Delays": "التأخيرات", "Delays logged": "التأخيرات المسجلة", "Delegated as supervisor (duty)": "مكلّف كمشرف (مهمة)", "Delegations & changes": "التكليفات والتغييرات", "Delegations, replacements and second supervisors": "التكليفات والبدلاء والمشرفون الثانيون", "Delivered late": "سُلّم متأخراً", "Delivered on time": "سُلّم في الوقت", "Dest": "الوجهة", "Device or vehicle": "جهاز أو مركبة", "Devices and vehicles": "الأجهزة والمركبات", "Devices and vehicles not confirmed yet": "لم يتم تأكيد الأجهزة والمركبات بعد", "Documents complete (loadsheet, LIR, NOTOC, FLIR)": "اكتمال المستندات (loadsheet، LIR، NOTOC، FLIR)", "Download (.xlsx)": "تنزيل (.xlsx)", "Download Excel": "تنزيل Excel", "Download Excel (.xlsx)": "تنزيل Excel (.xlsx)", "Download print-ready (.html → PDF)": "تنزيل نسخة للطباعة (.html ← PDF)", "Due within {0} days": "مستحقة خلال {0} يوماً", "Duties": "المهام", "Duty managers · reference": "مدراء المناوبة · للاطلاع", "Duty: flights": "المهمة: رحلات", "Each shift:": "كل مناوبة:", "Each supervisor gets their own password. Everything they enter is signed with their name and kept in the change log. Create account makes a random password and shows it once: pass it to the supervisor privately. Reset makes a new one and the old one stops working.": "لكل مشرف كلمة مرور خاصة. كل ما يدخله يُوقّع باسمه ويُحفظ في سجل التغييرات. \"إنشاء حساب\" يولّد كلمة مرور عشوائية ويعرضها مرة واحدة: سلّمها للمشرف بشكل خاص. \"إعادة تعيين\" تنشئ كلمة جديدة وتوقف القديمة.", "Edit": "تعديل", "Email": "البريد", "Email app": "تطبيق البريد", "Email lists": "قوائم البريد", "Email to: no list set yet (add one in": "البريد إلى: لا توجد قائمة بعد (أضفها في", "End of day:": "نهاية اليوم:", "Enter the FIC part. If LC already logged this flight, your part is added to the same record.": "أدخل جزء FIC. إذا سجّل LC هذه الرحلة، يُضاف جزؤك إلى نفس السجل.", "Enter the LC part. If FIC already logged this flight, your part is added to the same record.": "أدخل جزء LC. إذا سجّل FIC هذه الرحلة، يُضاف جزؤك إلى نفس السجل.", "Events": "الأحداث", "Excuses": "الاستئذانات", "Expire within {0} days": "تنتهي خلال {0} يوماً", "Expired": "منتهية", "Expired and due": "المنتهية والمستحقة", "Expired {0}": "انتهت {0}", "Expired {0} d ago": "انتهت منذ {0} يوم", "Expiry": "الانتهاء", "Export .xlsx": "تصدير .xlsx", "Extension to cover next shift": "تمديد لتغطية المناوبة التالية", "FAL Load Control": "مراقبة التحميل FAL", "FIC OAL": "FIC OAL", "{0} roster": "جدول {0}", "{0} roster · {1}": "جدول {0} · {1}", "{0} · {1} · {2}": "{0} · {1} · {2}", "{0} · flights": "{0} · الرحلات", "FIC part": "جزء FIC", "FIC report to": "تقرير FIC إلى", "FIC supervisor": "مشرف FIC", "Familiar with": "على دراية بـ", "Filed and archived as per GOM": "مُصنّف ومؤرشف حسب GOM", "Final delay code in FIDS": "رمز التأخير النهائي في FIDS", "Finding": "الملاحظة", "Flight": "الرحلة", "Flight (if any)": "الرحلة (إن وجدت)", "Flight allocation is done by Load Control. FIC uploads or corrects the DFS here; FIC positions are set on": "توزيع الرحلات تقوم به مراقبة التحميل. يرفع FIC جدول DFS أو يصححه هنا؛ ومواقع FIC تُحدد في", "Flight delay": "تأخير رحلة", "Flight issues": "ملاحظات الرحلات", "Flight issues and supervisor actions": "ملاحظات الرحلات وإجراءات المشرف", "Flight line (can be allocated flights)": "خط رحلات (يمكن توزيع رحلات له)", "Flight number": "رقم الرحلة", "Flight pts": "نقاط الرحلات", "Flight status": "حالة الرحلة", "Flight status: OPS operating, CANX cancelled, CGO cargo only, XXLD not handled": "حالة الرحلة: OPS تشغيل، CANX ملغاة، CGO شحن فقط، XXLD غير مخدومة", "Flight transfers and line moves": "نقل الرحلات وخطوط العمل", "Flights": "الرحلات", "Flights & DFS": "الرحلات وDFS", "Forgot your password": "نسيت كلمة المرور", "Forgot your password?": "نسيت كلمة المرور؟", "From": "من", "From the LC training record. Shown here for supervisors only, not in the shared allocation.": "من سجل تدريب LC. يظهر هنا للمشرفين فقط، وليس في التوزيع المشترك.", "From the LC training record (updated {0} {1}). Upload a new training log in LC training after renewals.": "من سجل تدريب LC (تحديث {0} {1}). ارفع سجل تدريب جديداً في تدريب LC بعد التجديدات.", "Function": "الوظيفة", "GOM Load Control chapter and latest revision": "فصل مراقبة التحميل في GOM وآخر مراجعة", "Hajj terminal": "صالة الحجاج", "Hajj terminal {0}": "صالة الحجاج {0}", "Half year": "نصف سنة", "Hand over": "التسليم", "Handed over": "تم التسليم", "Handover notes for {0}": "ملاحظات التسليم إلى {0}", "Highest workload": "أعلى عبء عمل", "How data flows": "كيف تنتقل البيانات", "I have taken over from {0}": "استلمت من {0}", "Irregular ops (diversion, airport hold)": "عمليات غير اعتيادية (تحويل، توقف المطار)", "Issues": "الملاحظات", "Issues & actions": "الملاحظات والإجراءات", "Issues reported": "الملاحظات المبلّغ عنها", "Item": "العنصر", "KPI score": "درجة KPI", "LC & FIC Shift System · JED": "نظام مناوبات LC وFIC · جدة", "LC and FIC attendance issues, per shift": "ملاحظات حضور LC وFIC لكل مناوبة", "LC and FIC overtime, per shift, with who entered it": "العمل الإضافي لـ LC وFIC لكل مناوبة، مع من أدخله", "LC enters who gave the delay, who confirmed it from SGS and whether the MVT was sent. FIC enters the final FIDS code and text and whether it is chargeable on SGS. Both parts sit on the same record.": "يدخل LC من أعطى التأخير ومن أكّده من SGS وهل أُرسلت رسالة MVT. ويدخل FIC رمز FIDS النهائي ونصه وهل هو على حساب SGS. الجزءان في نفس السجل.", "LC flight assignments": "تكليفات رحلات LC", "LC part": "جزء LC", "LC part missing": "جزء LC ناقص", "LC shift audit record": "سجل تدقيق مناوبة LC", "LC shift audit · {0}": "تدقيق مناوبة LC · {0}", "LC shift audits": "تدقيقات مناوبات LC", "LC staff allocation": "توزيع موظفي LC", "LC supervisor": "مشرف LC", "LC supervisor completes one shift audit and the shift log.": "يكمل مشرف LC تدقيقاً واحداً للمناوبة وسجل المناوبة.", "LC training": "تدريب LC", "LC training record": "سجل تدريب LC", "LS delays, SGS related": "تأخيرات LS متعلقة بـ SGS", "Late loadsheet / changes": "تأخر loadsheet / تغييرات", "Late practice": "تدريب متأخر", "Licence checks in allocation now come from the LC training record (LC training tab). The licences column here is only a free-text note.": "فحوص الرخص في التوزيع تأتي الآن من سجل تدريب LC (تبويب تدريب LC). عمود الرخص هنا ملاحظة نصية فقط.", "Licence record": "سجل الرخص", "Licence reminders ({0})": "تذكيرات الرخص ({0})", "Licence type (training record)": "نوع الرخصة (سجل التدريب)", "Licences": "الرخص", "Licences / DG expired": "رخص / DG منتهية", "Licences expired": "رخص منتهية", "List carried over from the last shift. Check each item, then confirm.": "القائمة منقولة من المناوبة السابقة. افحص كل عنصر ثم أكّد.", "Listed for every LC agent holding a valid licence on an airline set to Monthly or Quarterly practice. Delivered after the due date = late; nothing by the due date = not delivered. Each late or missing one costs {0} KPI points.": "يُدرج لكل موظف LC يحمل رخصة سارية على شركة طيران محددة بتدريب شهري أو ربع سنوي. التسليم بعد الموعد = متأخر؛ عدم التسليم حتى الموعد = لم يُسلّم. كل متأخر أو ناقص يخصم {0} نقاط KPI.", "Load Control reports to": "تقارير مراقبة التحميل إلى", "Loadsheet / LIR figures match actual load (bags, cargo, mail)": "أرقام loadsheet / LIR تطابق الحمولة الفعلية (أمتعة، شحن، بريد)", "MVT sent with this delay": "أُرسلت MVT مع هذا التأخير", "Messages on time (LDM, CPM, MVT) and to the right addresses": "الرسائل في وقتها (LDM، CPM، MVT) وإلى العناوين الصحيحة", "Missing": "ناقص", "Mobile": "الجوال", "{0} · built from what every supervisor entered": "{0} · مبني مما أدخله كل مشرف", "Month": "الشهر", "Month OT and attendance (.xlsx)": "العمل الإضافي والحضور للشهر (.xlsx)", "Monthly": "شهري", "Monthly:": "شهرياً:", "{0} from": "{0} من", "Most issues": "أكثر الملاحظات", "My shift": "مناوبتي", "Name": "الاسم", "Named as replacement supervisor / DM": "معيّن كمشرف بديل / مدير مناوبة", "Night shift C": "المناوبة الليلية C", "No DFS flights for this shift yet": "لا توجد رحلات DFS لهذه المناوبة بعد", "No account": "لا يوجد حساب", "No account yet? Ask the admin. Passwords are given privately by the admin.": "ليس لديك حساب؟ اطلبه من المسؤول. كلمات المرور يسلّمها المسؤول بشكل خاص.", "No attendance records.": "لا توجد سجلات حضور.", "No audits in this period.": "لا توجد تدقيقات في هذه الفترة.", "No change / choose…": "بدون تغيير / اختر…", "No delays logged for this shift.": "لا توجد تأخيرات مسجلة لهذه المناوبة.", "No events yet.": "لا توجد أحداث بعد.", "No flight issues in this period.": "لا توجد ملاحظات رحلات في هذه الفترة.", "No issues recorded in this period.": "لا توجد ملاحظات مسجلة في هذه الفترة.", "No items yet. Add the cars, radios and devices this shift is responsible for.": "لا توجد عناصر بعد. أضف السيارات واللاسلكي والأجهزة التي تتحمل المناوبة مسؤوليتها.", "No overtime.": "لا يوجد عمل إضافي.", "No practice loadsheets due. Choose Monthly or Quarterly per airline in Airline weights.": "لا توجد loadsheets تدريبية مستحقة. اختر شهري أو ربع سنوي لكل شركة في أوزان شركات الطيران.", "No show + sick": "غياب + مرضي", "No transfers in this period.": "لا توجد عمليات نقل في هذه الفترة.", "None": "لا شيء", "None.": "لا شيء.", "Not a rostered supervisor": "ليس مشرفاً في الجدول", "Not allocated": "غير موزّع", "Not connected to the shared database in this view, so entries are saved on this device only. Open the page from claude.ai while signed in to share data with other supervisors.": "غير متصل بقاعدة البيانات المشتركة في هذا العرض، لذا تُحفظ القيود على هذا الجهاز فقط. افتح الصفحة من claude.ai وأنت مسجّل الدخول لمشاركة البيانات مع المشرفين.", "Not delivered after due date": "لم يُسلّم بعد الموعد", "Not handled": "غير مخدومة", "Note": "ملاحظة", "Nothing was handed over from {0}.": "لم يُسلّم شيء من {0}.", "OJT / training": "تدريب على رأس العمل", "OJT / training {0}": "تدريب على رأس العمل {0}", "OT and attendance to": "العمل الإضافي والحضور إلى", "OT entries": "قيود العمل الإضافي", "One audit per shift: pick one agent and one of their flights.": "تدقيق واحد لكل مناوبة: اختر موظفاً وإحدى رحلاته.", "One report for the day: team per shift, events, delays (both parts), devices and vehicles, handover": "تقرير واحد لليوم: الفريق لكل مناوبة، الأحداث، التأخيرات (الجزءان)، الأجهزة والمركبات، التسليم", "One shift, plus a personal email for each agent": "مناوبة واحدة، مع بريد شخصي لكل موظف", "Only these two boxes go to the next shift. Everything else stays in this shift's record.": "هذان الحقلان فقط ينتقلان للمناوبة التالية. كل شيء آخر يبقى في سجل هذه المناوبة.", "Open admin analytics": "فتح تحليلات الإدارة", "Open in Outlook web": "فتح في Outlook web", "Operating": "تشغيل", "Operation date": "تاريخ التشغيل", "Other": "أخرى", "Overtime": "العمل الإضافي", "Overtime and attendance": "العمل الإضافي والحضور", "Overtime form": "نموذج العمل الإضافي", "Overtime hours ({0} entries)": "ساعات العمل الإضافي ({0} قيود)", "Overtime · {0} · shift C": "العمل الإضافي · {0} · المناوبة C", "Overview": "نظرة عامة", "Own attendance": "الحضور الشخصي", "Password": "كلمة المرور", "Penalty: Airline complaint": "خصم: شكوى شركة طيران", "Penalty: LS delay, SGS related": "خصم: تأخير LS متعلق بـ SGS", "Penalty: Staff error or failure (other)": "خصم: خطأ أو تقصير موظف (أخرى)", "Penalty: practice loadsheet late or not delivered": "خصم: loadsheet تدريبي متأخر أو لم يُسلّم", "Pending items": "المتابعات المعلقة", "Per practice licence, per month (quarterly = a third)": "لكل رخصة تدريب، شهرياً (الربع سنوي = الثلث)", "Phase {0} · LC staff access": "المرحلة {0} · دخول موظفي LC", "Physical License": "رخصة ورقية", "Physical License Pending": "الرخصة الورقية قيد الانتظار", "Pick one staff member and one of their flights from this shift. Findings and actions go into the audit record export.": "اختر موظفاً وإحدى رحلاته من هذه المناوبة. الملاحظات والإجراءات تُصدّر في سجل التدقيق.", "Points": "النقاط", "Position": "الموقع", "Positions as on the FIC form: SITA, RADIO, FLYNAS and O.C.C.": "المواقع كما في نموذج FIC: SITA وRADIO وFLYNAS وO.C.C.", "Practice lic.": "رخص التدريب", "Practice loadsheet": "Loadsheet تدريبي", "Practice loadsheets": "Loadsheets التدريبية", "Practice loadsheets in {0}": "Loadsheets التدريبية في {0}", "Present": "حاضر", "Quarter": "ربع سنة", "Quarterly": "ربع سنوي", "Reason": "السبب", "Reason for the change": "سبب التغيير", "Refresh": "تحديث", "Remarks": "ملاحظات", "Remove": "إزالة", "Remove event": "حذف الحدث", "Remove item": "حذف العنصر", "Replace DFS": "استبدال DFS", "Replacement": "بديل", "Report a flight issue: SGS-related LS delay, airline complaint or staff failure (counts in staff KPI)": "الإبلاغ عن ملاحظة رحلة: تأخير LS متعلق بـ SGS أو شكوى شركة أو تقصير موظف (تُحتسب في KPI)", "Reports": "التقارير", "Reports & email": "التقارير والبريد", "Reposition / towing": "إعادة تموضع / سحب", "Rest day cancelled": "إلغاء يوم الراحة", "Role": "الدور", "Rosters": "الجداول", "SITA & Email Ops": "عمليات SITA والبريد", "SITA & Email Ops {0}": "عمليات SITA والبريد {0}", "Same shift yesterday: same flight numbers to the same people, if they are on duty today": "نفس مناوبة الأمس: نفس أرقام الرحلات لنفس الأشخاص إن كانوا على رأس العمل اليوم", "Save": "حفظ", "Save audit": "حفظ التدقيق", "Save settings": "حفظ الإعدادات", "Save weights": "حفظ الأوزان", "Search name or PRN": "ابحث بالاسم أو PRN", "Search name, flight, PRN…": "ابحث بالاسم أو الرحلة أو PRN…", "Second FIC supervisor (optional)": "مشرف FIC ثانٍ (اختياري)", "Second FIC supervisor location": "موقع مشرف FIC الثاني", "Second LC supervisor (optional)": "مشرف LC ثانٍ (اختياري)", "Second LC supervisor works on": "مشرف LC الثاني يعمل على", "Send each agent their own flights": "أرسل لكل موظف رحلاته", "Send request": "إرسال الطلب", "Setup": "الإعدادات", "Shadow": "مرافقة", "Shadow assignments": "تكليفات المرافقة", "Share as picture": "مشاركة كصورة", "Shift": "المناوبة", "Shift A": "المناوبة A", "Shift B": "المناوبة B", "Shift C": "المناوبة C", "Shift allocations saved": "تم حفظ توزيعات المناوبة", "Shift audit": "تدقيق المناوبة", "Shift checked and handed over": "تم فحص المناوبة وتسليمها", "Shift event · {0}": "حدث مناوبة · {0}", "Shift events": "أحداث المناوبة", "Shift leads · {0} · {1}": "قيادة المناوبة · {0} · {1}", "Shift record": "سجل المناوبة", "Shift supervisor": "مشرف المناوبة", "Shift supervisor…": "مشرف المناوبة…", "Shift swap": "تبديل مناوبة", "Shift windows for flight allocation": "نوافذ المناوبات لتوزيع الرحلات", "Shift:": "المناوبة:", "Shifts": "المناوبات", "Shifts as supervisor / delegated as supervisor": "مناوبات كمشرف / مكلّف كمشرف", "Shifts handed over / recorded": "مناوبات مسلّمة / مسجلة", "Shifts with an allocation, duty or position": "مناوبات بتوزيع أو مهمة أو موقع", "Short name": "الاسم المختصر", "Show all {0} flights": "عرض كل الرحلات ({0})", "Sick leave": "إجازة مرضية", "Sign in": "تسجيل الدخول", "Sign out": "تسجيل الخروج", "Signatures, times and last-minute changes recorded": "تسجيل التواقيع والأوقات وتغييرات اللحظة الأخيرة", "Staff": "الموظفون", "Staff delegated as supervisor": "موظفون مكلفون كمشرفين", "Staff directory": "دليل الموظفين", "Staff in record": "الموظفون في السجل", "Staff name": "اسم الموظف", "Staff on shift": "الموظفون في المناوبة", "Staff shortage (no show / sick)": "نقص موظفين (غياب / مرضي)", "Start shift audit": "بدء تدقيق المناوبة", "Status": "الحالة", "Steps": "الخطوات", "Suggested scale: {0} = only MVT and LDM · {1} = system loadsheet · {2} = manual loadsheet or many airline requirements. Airlines not set count as {3} Set \"Practice loadsheet\" to Monthly or Quarterly where a licence needs regular practice loadsheets.": "المقياس المقترح: {0} = MVT وLDM فقط · {1} = loadsheet من النظام · {2} = loadsheet يدوي أو متطلبات كثيرة. الشركات غير المحددة تُحتسب {3}. اضبط \"Loadsheet تدريبي\" على شهري أو ربع سنوي حيث تحتاج الرخصة تدريباً منتظماً.", "Sum of airline weights": "مجموع أوزان الشركات", "Supervision only": "إشراف فقط", "Supervisor": "المشرف", "Supervisor / DM changes": "تغييرات المشرف / مدير المناوبة", "Supervisor activity": "نشاط المشرفين", "Supervisors": "المشرفون", "Supervisor…": "المشرف…", "System User": "مستخدم النظام", "TRC duty manager": "مدير مناوبة TRC", "Take over": "الاستلام", "Team and FIC positions": "الفريق ومواقع FIC", "Team and flight allocation": "الفريق وتوزيع الرحلات", "The admin sends a temporary password only to your own SGS Teams chat or SGS email.": "يرسل المسؤول كلمة مرور مؤقتة فقط إلى محادثة Teams أو بريد SGS الخاص بك.", "Took over": "استلم", "Top airlines": "أعلى الشركات", "Training": "تدريب", "Turn on phase {0}": "تشغيل المرحلة {0}", "Type": "النوع", "Umrah": "عمرة", "Umrah SITA Ops": "عمليات SITA للعمرة", "Upload monthly roster": "رفع الجدول الشهري", "Upload training log": "رفع سجل التدريب", "Use this when the rostered supervisor or TRC duty manager is off (sick leave, vacation, training). The names here replace the rostered ones on My shift and in every report.": "استخدم هذا عندما يكون المشرف أو مدير مناوبة TRC المجدول غائباً (مرضية، إجازة، تدريب). الأسماء هنا تحل محل أسماء الجدول في مناوبتي وفي كل تقرير.", "User": "المستخدم", "User accounts": "حسابات المستخدمين", "Username (email)": "اسم المستخدم (البريد)", "Username (your email, or admin)": "اسم المستخدم (بريدك، أو admin)", "Vacation": "إجازة", "Weight": "الوزن", "What": "ماذا", "What happened": "ماذا حدث", "What the next shift must follow up": "ما يجب أن تتابعه المناوبة التالية", "WhatsApp": "واتساب", "When": "متى", "Who can work an airline": "من يستطيع العمل على شركة", "Who is using the admin account": "من يستخدم حساب المسؤول", "With maintenance": "لدى الصيانة", "With you this shift": "معك في هذه المناوبة", "Workload": "عبء العمل", "Workload = flight points (airline weight × flights) + {0} points a month per valid practice licence (a third for quarterly). KPI score = workload − {1} per SGS LS delay, − {2} per airline complaint, − {3} per other failure, − {4} per late or missing practice loadsheet. Shadow flights earn no points. Issues: SGS LS delay / complaint / other.": "عبء العمل = نقاط الرحلات (وزن الشركة × الرحلات) + {0} نقاط شهرياً لكل رخصة تدريب سارية (الثلث للربع سنوي). درجة KPI = عبء العمل − {1} لكل تأخير LS من SGS، − {2} لكل شكوى، − {3} لكل تقصير آخر، − {4} لكل loadsheet تدريبي متأخر أو ناقص. رحلات المرافقة بلا نقاط.", "added": "أُضيف", "addresses separated by commas": "عناوين مفصولة بفواصل", "admin account": "حساب المسؤول", "admins only": "للمسؤولين فقط", "as needed": "عند الحاجة", "by flight STD in UTC · staff duty times are local": "حسب STD الرحلة بتوقيت UTC · أوقات دوام الموظفين بالتوقيت المحلي", "date": "التاريخ", "delegated / other": "مكلّف / أخرى", "delegated {0}": "مكلّف {0}", "duty manager uploads each function's roster in Roster & duty (LC roster file; TCC view for {0} and the duty manager reference).": "مدير المناوبة يرفع جدول كل وظيفة في الجداول (ملف جدول LC؛ عرض TCC لـ {0} ومرجع مدراء المناوبة).", "e.g. HZR-{0} supervisor car, radio {1} office": "مثال: سيارة المشرف HZR-{0}، لاسلكي المكتب {1}", "e.g. called at {0}, no answer": "مثال: اتصلت الساعة {0}، لا رد", "e.g. briefed on GOM {0} MVT timing": "مثال: تم توجيهه حسب GOM {0} بشأن توقيت MVT", "edited": "عُدّل", "email, licences, short name": "البريد، الرخص، الاسم المختصر", "enter the date each one was delivered": "أدخل تاريخ تسليم كل واحد", "every LC and FIC supervisor works through My shift: take over, team, delays (each function fills its own part), events, OT and attendance, devices and vehicles, hand over.": "كل مشرف LC وFIC يعمل عبر مناوبتي: الاستلام، الفريق، التأخيرات (كل وظيفة تعبئ جزءها)، الأحداث، العمل الإضافي والحضور، الأجهزة والمركبات، التسليم.", "exports are built from the same records, so nothing is typed twice.": "التقارير تُبنى من نفس السجلات، فلا يُكتب شيء مرتين.", "flight load": "عبء الرحلات", "from allocations": "من التوزيعات", "in {0} days": "خلال {0} يوماً", "leave empty to keep the rostered name": "اتركه فارغاً لإبقاء اسم الجدول", "licences, DG and airline familiarity": "الرخص وDG والدراية بالشركات", "next {0} days": "الأيام الـ {0} القادمة", "not on roster": "ليس في الجدول", "notes": "ملاحظات", "off": "متوقف", "once per shift": "مرة لكل مناوبة", "opens a new message in your browser mailbox with the list, subject and text filled in: download the file first, then drag it into the message. Open the .html file and print to PDF for a signed copy.": "يفتح رسالة جديدة في بريدك على المتصفح مع القائمة والموضوع والنص: نزّل الملف أولاً ثم اسحبه إلى الرسالة. افتح ملف .html واطبعه PDF للحصول على نسخة موقعة.", "pending": "معلق", "points per flight": "نقاط لكل رحلة", "set": "محدد", "sign-in is by email and password · admin only": "الدخول بالبريد وكلمة المرور · للمسؤول فقط", "tap an airline": "اضغط على شركة", "who led shifts and what they entered": "من قاد المناوبات وماذا أدخل", "{0} Check staff flight": "{0} فحص رحلة الموظف", "{0} Check staff trip file": "{0} فحص ملف رحلة الموظف", "{0} Delays": "{0} التأخيرات", "{0} Devices and vehicles": "{0} الأجهزة والمركبات", "{0} Hand over": "{0} التسليم", "{0} LC supervisor": "{0} مشرف LC", "{0} Overtime and attendance": "{0} العمل الإضافي والحضور", "{0} Shift audit": "{0} تدقيق المناوبة", "{0} Shift events": "{0} أحداث المناوبة", "{0} Staff knowledge (GOM, manual, SOP, procedures)": "{0} معرفة الموظف (GOM، الدليل، SOP، الإجراءات)", "{0} Take over": "{0} الاستلام", "{0} Team and FIC positions": "{0} الفريق ومواقع FIC", "{0} Team and flight allocation": "{0} الفريق وتوزيع الرحلات", "{0} days": "{0} يوم", "{0} h in {1} entries": "{0} ساعة في {1} قيود", "{0} months": "{0} أشهر", "{0} of {1} flights not allocated": "{0} من {1} رحلة غير موزعة", "{0} of {1} steps done": "أُنجزت {0} من {1} خطوات", "{0} records": "{0} سجلات", "{0} sup": "{0} مشرف", "{0} today": "{0} اليوم", "{0} vacations": "{0} إجازات", "{0} · based on the date at the top": "{0} · حسب التاريخ في الأعلى", "{0} · every entry, edit and deletion, newest first": "{0} · كل قيد وتعديل وحذف، الأحدث أولاً", "· not done": "· لم يُنجز", "· {0} flights · workload {1}": "· {0} رحلات · عبء العمل {1}", "· {0} flights · workload {1} · {2} shadow": "· {0} رحلات · عبء العمل {1} · {2} مرافقة", "⏰ Admin reminder: {0} licence/DG items expired and {1} due within {2} days.": "⏰ تذكير للمسؤول: {0} رخص/DG منتهية و{1} مستحقة خلال {2} يوماً.", "✓ Delays": "✓ التأخيرات", "✓ Shift events": "✓ أحداث المناوبة", "✓ licensed · ~ familiar · ! expired · ✗ no cover": "✓ مرخّص · ~ على دراية · ! منتهية · ✗ لا تغطية", "· {0} flights from the DFS with STD {1}–{2} UTC · {3} staff available. Changes save automatically for everyone. Tap a name on a flight to transfer it or add a shadow; ⇄ on a staff card moves or swaps a whole flight line.": "· {0} رحلة من DFS بموعد STD {1}–{2} UTC · {3} موظفين متاحين. التغييرات تُحفظ تلقائياً للجميع. اضغط على اسم في رحلة لنقلها أو إضافة مرافق؛ ⇄ في بطاقة الموظف ينقل أو يبدّل خط رحلات كاملاً.", "Phase 2 · LC staff access": "المرحلة 2 · دخول موظفي LC", "Turn on phase 2": "تشغيل المرحلة 2", "Turn phase 2 off": "إيقاف المرحلة 2", "Staff logins · phase {0}": "دخول الموظفين · المرحلة {0}", "New password": "كلمة مرور جديدة", "Save password": "حفظ كلمة المرور", "Password reset requests": "طلبات إعادة تعيين كلمة المرور", "Reset and send": "إعادة التعيين والإرسال", "Reset": "إعادة تعيين", "Copy password": "نسخ كلمة المرور", "Open Teams chat": "فتح محادثة Teams", "Open Outlook email": "فتح بريد Outlook", "Dismiss": "تجاهل", "Confirm new password": "تأكيد كلمة المرور الجديدة", "Current password": "كلمة المرور الحالية", "Sick on duty": "مريض أثناء الدوام", "Absent": "غائب", "Late": "متأخر", "Redistribute": "إعادة التوزيع", "Spread automatically": "توزيع تلقائي", "Transfer": "نقل", "Move or swap": "نقل أو تبديل", "Change role only": "تغيير الدور فقط", "Choose the agent": "اختر الموظف", "Upload DFS": "رفع DFS", "Upload": "رفع", "Close": "إغلاق", "Delete": "حذف", "Yes": "نعم", "No": "لا", "OK": "سليم", "Total": "الإجمالي", "Hours": "الساعات", "Start": "البداية", "End": "النهاية", "Time": "الوقت", "Minutes": "الدقائق", "Duty": "المهمة", "Duty change saved": "تم حفظ تغيير المهمة", "Audit saved": "تم حفظ التدقيق", "Saved": "تم الحفظ", "You:": "أنت:", "e.g. JED APT HOLD {0}, affected flights …": "مثال: JED APT HOLD {0}، الرحلات المتأثرة …", "e.g. QR station manager": "مثال: مدير محطة QR", "e.g. TRC DM Ahmed": "مثال: مدير مناوبة TRC", "Planned for the next phase: LC agents get their own login to ({0}) confirm they received their allocation, ({1}) log loadsheet, edition, LMC and MVT times for each flight, ({2}) send OT, excuse, swap and {3} vacation requests for supervisor approval, and ({4}) report occurrences under each flight or task. Until then, supervisors enter everything and each agent gets their allocation by email from Reports › LC allocation › Send each agent their own flights.": "مخطط للمرحلة القادمة: يحصل موظفو LC على دخول خاص بهم لـ ({0}) تأكيد استلام التوزيع، ({1}) تسجيل أوقات loadsheet والإصدار وLMC وMVT لكل رحلة، ({2}) إرسال طلبات العمل الإضافي والاستئذان والتبديل وإجازة {3} لموافقة المشرف، و({4}) الإبلاغ عن الوقائع تحت كل رحلة أو مهمة. حتى ذلك الحين يدخل المشرفون كل شيء ويصل لكل موظف توزيعه بالبريد من التقارير › توزيع LC › أرسل لكل موظف رحلاته.", "For LC supervisors' reference. It also shows under each agent's name in Flight allocation, and marks each name in the \"+ Staff\" list for that flight's airline. It is never added to the shared allocation or any exported file.": "مرجع لمشرفي LC. يظهر أيضاً تحت اسم كل موظف في توزيع الرحلات، ويميّز كل اسم في قائمة \"+ موظف\" لشركة الرحلة. لا يُضاف أبداً إلى التوزيع المشترك أو أي ملف مُصدّر.", "XY {0} {1}": "XY {0} {1}", "Add": "إضافة", "Day": "اليوم", "Log": "السجل", "Off": "إيقاف", "On": "تشغيل", "By": "بواسطة", "At": "في", "To": "إلى", "Of": "من", "E-filing": "الأرشفة الإلكترونية", "E-filing review": "مراجعة الأرشفة الإلكترونية", "E-filing pilot": "تجربة الأرشفة الإلكترونية", "File a document": "أرشفة مستند", "File document": "أرشفة مستند", "File a flight document": "أرشفة مستند رحلة", "My files": "ملفاتي", "Files": "الملفات", "File": "أرشفة", "Review": "مراجعة", "Accept": "قبول", "Return": "إرجاع", "Return to agent": "إرجاع للموظف", "Open": "فتح", "Accepted": "مقبول", "Returned": "مُرجع", "Waiting for review": "بانتظار المراجعة", "Nothing waiting.": "لا يوجد شيء بانتظار المراجعة.", "Documents": "المستندات", "Document": "المستند", "Message text": "نص الرسالة", "Or a file (.txt, .eml)": "أو ملف (.txt, .eml)", "Received / sent time (UTC, HHMM)": "وقت الاستلام / الإرسال (UTC, HHMM)", "Download day (JSON)": "تنزيل اليوم (JSON)", "Pilot flights on this shift": "رحلات التجربة في هذه المناوبة", "Complete and accepted": "مكتملة ومقبولة", "Documents waiting for review": "مستندات بانتظار المراجعة", "Flights needing action": "رحلات تحتاج إجراء", "Save pilot settings": "حفظ إعدادات التجربة", "Turn the pilot on": "تشغيل التجربة", "Turn the pilot off": "إيقاف التجربة", "Pilot agents": "موظفو التجربة", "Due times": "المواعيد النهائية", "Required documents per airline": "المستندات المطلوبة لكل شركة طيران", "Pilot airlines (codes, comma separated)": "شركات التجربة (رموز مفصولة بفاصلة)", "Create login": "إنشاء دخول", "Reset password": "إعادة تعيين كلمة المرور", "What must be corrected": "ما الذي يجب تصحيحه", "By function": "حسب الوظيفة", "By agent": "حسب الموظف", "Documents returned for correction": "مستندات أُرجعت للتصحيح", "E-file:": "الأرشفة:", "STD": "STD"};
const AR_RX = [["^Attendance for (.+)$", "حضور $1"], ["^Duty for (.+)$", "مهمة $1"], ["^Note for (.+)$", "ملاحظة لـ $1"], ["^Position for (.+)$", "موقع $1"], ["^Add staff to (.+)$", "إضافة موظف إلى $1"], ["^Report an issue on (.+)$", "الإبلاغ عن ملاحظة على $1"], ["^Call (.+)$", "اتصال $1"], ["^Remarks for (.+)$", "ملاحظات $1"], ["^Status of (.+)$", "حالة $1"], ["^(.+) practice loadsheet frequency$", "تكرار loadsheet التدريبي لـ $1"], ["^FIC supervisor \\(rostered: (.+)\\)$", "مشرف FIC (في الجدول: $1)"], ["^LC supervisor \\(rostered: (.+)\\)$", "مشرف LC (في الجدول: $1)"], ["^TRC duty manager \\(rostered: (.+)\\)$", "مدير مناوبة TRC (في الجدول: $1)"], ["^You: (.+)$", "أنت: $1"], ["^Taken over by (.+)$", "استلمها $1"], ["^✓ Taken over by (.+)$", "✓ استلمها $1"], ["^Handed over by (.+)$", "سلّمها $1"]].map(([r, s]) => [new RegExp(r), s]);
const AR_TOK = new RegExp(["\\b(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) \\d{1,2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\\b", "\\b(?:January|February|March|April|May|June|July|August|September|October|November|December) \\d{4}\\b", "\\b(?:Morning A|Afternoon B|Night C)\\b", "\\bFAL Load Control\\b|\\bFIC OAL\\b", "[A-Za-z0-9]*\\d[A-Za-z0-9.:/+\\-]*"].map(t => '(' + t + ')').join('|'), 'g');
const AR_DAY = { Mon: 'الاثنين', Tue: 'الثلاثاء', Wed: 'الأربعاء', Thu: 'الخميس', Fri: 'الجمعة', Sat: 'السبت', Sun: 'الأحد' };
const AR_MON = { Jan: 'يناير', Feb: 'فبراير', Mar: 'مارس', Apr: 'أبريل', May: 'مايو', Jun: 'يونيو', Jul: 'يوليو', Aug: 'أغسطس', Sep: 'سبتمبر', Oct: 'أكتوبر', Nov: 'نوفمبر', Dec: 'ديسمبر' };
const AR_SH = { 'Morning A': 'الصباحية A', 'Afternoon B': 'المسائية B', 'Night C': 'الليلية C', 'FAL Load Control': 'مراقبة التحميل FAL', 'FIC OAL': 'FIC OAL' };
function arTok(m) {
  if (AR_SH[m]) return AR_SH[m];
  let r = m.match(/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) (\d{1,2}) (\w{3})$/); if (r) return AR_DAY[r[1]] + ' ' + r[2] + ' ' + (AR_MON[r[3]] || r[3]);
  r = m.match(/^([A-Z][a-z]+) (\d{4})$/); if (r) return (AR_MON[r[1].slice(0, 3)] || r[1]) + ' ' + r[2];
  return m;
}
function trAr(s) {
  const t = s.trim(); if (!t || !/[A-Za-z]/.test(t)) return s;
  let r = AR[t];
  if (r == null) { const toks = []; const n = t.replace(AR_TOK, m => '{' + (toks.push(m) - 1) + '}'); const x = toks.length ? AR[n] : null; if (x != null) r = x.replace(/\{(\d+)\}/g, (_, i) => arTok(toks[+i])); }
  if (r == null) for (const [rx, rep] of AR_RX) if (rx.test(t)) { r = t.replace(rx, rep); break; }
  if (r == null && AR_SH[t]) r = AR_SH[t];
  if (r == null && t.includes(' · ')) { const ps = t.split(' · '), q = ps.map(x => trAr(x)); if (q.some((x, i) => x !== ps[i])) r = q.join(' · '); }
  if (r == null) return s;
  return s.slice(0, s.indexOf(t[0])) + r + s.slice(s.lastIndexOf(t[t.length - 1]) + 1);
}
const AR_SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'CODE']);
function arNode(root) {
  if (!root) return;
  if (root.nodeType === 3) { const p = root.parentElement; if (!p || AR_SKIP.has(p.tagName) || p.closest('.paper,[data-noar]')) return; const v = trAr(root.nodeValue); if (v !== root.nodeValue) root.nodeValue = v; return; }
  if (root.nodeType !== 1 || AR_SKIP.has(root.tagName) || root.closest('.paper,[data-noar]')) return;
  for (const a of ['placeholder', 'title', 'aria-label']) { const v = root.getAttribute(a); if (v) { const w = trAr(v); if (w !== v) root.setAttribute(a, w); } }
  root.querySelectorAll('[placeholder],[title],[aria-label]').forEach(e => { if (e.closest('.paper,[data-noar]')) return; for (const a of ['placeholder', 'title', 'aria-label']) { const v = e.getAttribute(a); if (v) { const w = trAr(v); if (w !== v) e.setAttribute(a, w); } } });
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); const list = []; let n; while ((n = w.nextNode())) list.push(n); list.forEach(arNode);
}
function setupLang() {
  const b = document.getElementById('langBtn');
  if (b) { b.textContent = LANG === 'ar' ? 'English' : 'عربي'; b.onclick = () => { try { localStorage.setItem('sgs-lang', LANG === 'ar' ? 'en' : 'ar'); } catch (e) {} location.reload(); }; }
  if (LANG !== 'ar') return;
  document.documentElement.lang = 'ar'; document.documentElement.dir = 'rtl'; document.body.classList.add('ar');
  arNode(document.body);
  new MutationObserver(ms => { for (const m of ms) { if (m.type === 'characterData') arNode(m.target); else m.addedNodes.forEach(arNode); } }).observe(document.body, { childList: true, subtree: true, characterData: true });
}
setupLang();

/* ---------- IATA standard delay codes (AHM 730): drop-down list and check on every delay entry ---------- */
const IATA_DLY = [
  ['06', 'OA', 'No gate/stand available due to own airline activity'], ['09', 'SG', 'Scheduled ground time less than declared minimum'],
  ['11', 'PD', 'Late check-in, acceptance after deadline'], ['12', 'PL', 'Late check-in, congestion in check-in area'], ['13', 'PE', 'Check-in error, passenger and baggage'], ['14', 'PO', 'Oversales, booking errors'], ['15', 'PH', 'Boarding: discrepancies and paging, missing checked-in passenger'], ['16', 'PS', 'Commercial publicity / passenger convenience, VIP, press'], ['17', 'PC', 'Catering order: late or incorrect order to supplier'], ['18', 'PB', 'Baggage processing, sorting'], ['19', 'PW', 'Reduced mobility, boarding / deboarding of PRM'],
  ['21', 'CD', 'Cargo documentation, errors'], ['22', 'CP', 'Cargo late positioning'], ['23', 'CC', 'Cargo late acceptance'], ['24', 'CI', 'Cargo inadequate packing'], ['25', 'CO', 'Cargo oversales, booking errors'], ['26', 'CU', 'Cargo late preparation in warehouse'], ['27', 'CE', 'Mail documentation, packing'], ['28', 'EL', 'Mail late positioning'], ['29', 'GU', 'Mail late acceptance'],
  ['31', 'GD', 'Aircraft documentation late/inaccurate: weight and balance (loadsheet), general declaration, passenger manifest'], ['32', 'GL', 'Loading/unloading: bulky, special load, lack of loading staff'], ['33', 'GE', 'Loading equipment: lack of or breakdown, lack of operating staff'], ['34', 'GS', 'Servicing equipment: lack of or breakdown, lack of staff'], ['35', 'GC', 'Aircraft cleaning'], ['36', 'GF', 'Fuelling / defuelling, fuel supplier'], ['37', 'GB', 'Catering: late delivery or loading'], ['38', 'GU', 'ULD: lack of or serviceability'], ['39', 'GT', 'Technical equipment: lack of or breakdown, lack of staff (pushback)'],
  ['41', 'TD', 'Aircraft defects'], ['42', 'TM', 'Scheduled maintenance, late release'], ['43', 'TN', 'Non-scheduled maintenance, special checks'], ['44', 'TS', 'Spares and maintenance equipment'], ['45', 'TA', 'AOG spares to be carried to another station'], ['46', 'TC', 'Aircraft change for technical reasons'], ['47', 'TL', 'Standby aircraft: lack of planned standby aircraft'], ['48', 'TV', 'Scheduled cabin configuration / version adjustments'],
  ['51', 'DF', 'Damage during flight operations'], ['52', 'DG', 'Damage during ground operations'], ['55', 'ED', 'Departure control system failure'], ['56', 'EC', 'Cargo preparation / documentation system failure'], ['57', 'EF', 'Flight plans system failure'], ['58', 'EO', 'Other automated system failure'],
  ['61', 'FP', 'Flight plan: late completion or change'], ['62', 'FF', 'Operational requirements: fuel, load alteration'], ['63', 'FT', 'Late crew boarding or departure procedures'], ['64', 'FS', 'Flight deck crew shortage'], ['65', 'FR', 'Flight deck crew special request'], ['66', 'FL', 'Late cabin crew boarding or departure procedures'], ['67', 'FC', 'Cabin crew shortage'], ['68', 'FA', 'Cabin crew error or special request'], ['69', 'FB', 'Captain request for security check'],
  ['71', 'WO', 'Weather: departure station'], ['72', 'WT', 'Weather: destination station'], ['73', 'WR', 'Weather: en route or alternate'], ['75', 'WI', 'De-icing of aircraft'], ['76', 'WS', 'Removal of snow, ice, water or sand from airport'], ['77', 'WG', 'Ground handling impaired by adverse weather'],
  ['81', 'AT', 'ATFM: ATC en-route demand / capacity'], ['82', 'AX', 'ATFM: ATC staff / equipment en route'], ['83', 'AE', 'ATFM: restriction at destination airport'], ['84', 'AW', 'ATFM: weather at destination'], ['85', 'AS', 'Mandatory security'], ['86', 'AG', 'Immigration, customs, health'], ['87', 'AF', 'Airport facilities: parking stands, ramp congestion, lighting, buildings'], ['88', 'AD', 'Restrictions at airport of destination'], ['89', 'AM', 'Restrictions at airport of departure, incl. ATS, start-up and pushback'],
  ['91', 'RL', 'Load connection: awaiting load from another flight'], ['92', 'RT', 'Through check-in error'], ['93', 'RA', 'Aircraft rotation: late arrival of aircraft from another flight'], ['94', 'RS', 'Cabin crew rotation: awaiting cabin crew from another flight'], ['95', 'RC', 'Crew rotation: awaiting flight deck or entire crew from another flight'], ['96', 'RO', 'Operations control: re-routing, diversion, consolidation, aircraft change (not technical)'],
  ['97', 'MI', 'Industrial action within own airline'], ['98', 'MO', 'Industrial action outside own airline'], ['99', 'MX', 'Other reason, not matching any code above']];
const IATA_GRP = { '0': 'Airline internal', '1': 'Passenger and baggage', '2': 'Cargo and mail', '3': 'Aircraft and ramp handling', '4': 'Technical and aircraft equipment', '5': 'Damage and automated systems', '6': 'Flight operations and crewing', '7': 'Weather', '8': 'ATFM, airport and governmental', '9': 'Reactionary and miscellaneous' };
const IATA_BY = {}; IATA_DLY.forEach(([n, a, t]) => { IATA_BY[n] = { n, a, t }; if (!IATA_BY[a]) IATA_BY[a] = { n, a, t }; });
/* "93", "93A", "RA" or "93 RA" → the numeric code, or null if it is not an IATA code. Airline internal codes 00-05 are accepted. */
function iataNum(c) {
  const s = String(c || '').trim().toUpperCase(); if (!s) return null;
  const m = s.match(/^(\d{2})[A-Z]?(\s+[A-Z]{2})?$/); if (m) return IATA_BY[m[1]] || /^0[0-5]$/.test(m[1]) ? m[1] : null;
  return /^[A-Z]{2}$/.test(s) && IATA_BY[s] ? IATA_BY[s].n : null;
}
const iataTxt = c => { const n = iataNum(c), r = n && IATA_BY[n]; return r ? `${r.n} ${r.a} · ${r.t}` : (n ? n + ' · airline internal code' : ''); };
const iataList = () => IATA_DLY.map(([n, a, t]) => [n, `${n} ${a} · ${t}`]);
/* minutes from "0035", "00:35", "35" or "1h05"; several values joined with // */
function dlyMins(t) { return String(t || '').split('//').map(x => x.trim()).filter(Boolean).map(x => { let m; if ((m = x.match(/^(\d{1,2})[:h.](\d{2})$/i))) return +m[1] * 60 + +m[2]; if ((m = x.match(/^(\d{2})(\d{2})$/))) return +m[1] * 60 + +m[2]; if ((m = x.match(/^\d{1,3}$/))) return +x; return 0; }); }
/* check codes and times of one delay part; returns an error text or '' */
function dlyCheck(code, time) {
  const cs = String(code || '').split('//').map(x => x.trim()).filter(Boolean), ts = String(time || '').split('//').map(x => x.trim()).filter(Boolean);
  if (!cs.length) return 'Enter the delay code';
  const bad = cs.filter(c => !iataNum(c)); if (bad.length) return `"${bad.join(', ')}" is not an IATA delay code. Pick one from the list (e.g. 93 or 93//89)`;
  if (ts.length && ts.length !== cs.length) return `${cs.length} code(s) but ${ts.length} time(s): give one time per code, e.g. 0035//0010`;
  if (ts.some(t => !dlyMins(t)[0])) return 'Write each delay time as HHMM, e.g. 0035';
  return '';
}
/* ---------- hand-over data-quality check: the shift is not closed while key entries are missing ---------- */
function hoProblems(sh = S.shift, f = S.func) {
  const L = logOf(sh, f), mine = partOf(f), block = [], warn = [];
  if (!L.takeover) block.push(['take', 'Take over was not confirmed at the start of the shift']);
  delaysFor(sh).forEach(d => {
    const p = d[mine];
    if (!p) { block.push(['dly', `${d.flt}: ${f} part of the delay is missing`]); return; }
    const er = dlyCheck(p.code, p.time); if (er) block.push(['dly', `${d.flt}: ${er}`]);
    if (f === 'LC') { if (!String(p.given || '').trim()) block.push(['dly', `${d.flt}: "Delay given by (airline)" is blank`]); if (!String(p.conf || '').trim()) block.push(['dly', `${d.flt}: "Confirmed by (SGS)" is blank`]); if (!String(p.reason || '').trim()) block.push(['dly', `${d.flt}: delay reason is blank`]); }
    else if (!String(p.text || '').trim()) block.push(['dly', `${d.flt}: FIDS text is blank`]);
  });
  if (!(L.events || []).some(e => !/^all ops normal$/i.test(String(e.t || '').trim()))) block.push(['ev', 'No shift event written. Add at least one event of this shift ("All ops normal" alone is not enough)']);
  if (!L.brief) warn.push(['take', 'Shift briefing to staff not ticked']);
  if (!L.equipChk) block.push(['eq', 'Devices and vehicles not confirmed']);
  if (f === 'LC') {
    const al = allocOf(sh, f), un = shiftFlights(sh).filter(x => !x.ext && !String(fKey(x)).startsWith('TASK') && !(al.assign[fKey(x)] || []).length && !/CANX|XXLD|DIV|DONE/.test((al.fst || {})[fKey(x)] || ''));
    if (un.length) warn.push(['team', `${un.length} flight(s) not allocated: ${un.slice(0, 6).map(fName).join(', ')}${un.length > 6 ? '…' : ''}`]);
    if (!S.audits.some(a => a.shift === sh)) block.push(['aud', 'LC shift audit not done (one staff audit per shift)']);
  } else if (!Object.keys(allocOf(sh, f).duty || {}).length) warn.push(['team', 'FIC positions not set']);
  const n = $('#hoN'), pe = $('#hoP'), notes = n ? n.value : L.notes, pend = pe ? pe.value : L.pending;
  if (!String(notes || '').trim() && !String(pend || '').trim()) warn.push(['ho', 'Handover notes and pending items are both empty (write "Nil" if there is nothing)']);
  return { block, warn };
}
async function doHandover(override) {
  const L = logOf(), n = $('#hoN'), p = $('#hoP'); if (n) L.notes = n.value; if (p) L.pending = p.value;
  L.handover = { done: true, by: me() || '-', at: nowStamp(), ...(override ? { override } : {}) }; await saveLog(L); toast('Handed over');
}
document.addEventListener('click', async ev => {
  const b = ev.target.closest('[data-act="stHandover"]'); if (!b) return;
  const { block, warn } = hoProblems();
  if (!block.length && !warn.length) return doHandover();
  const li = (x, c) => `<div class="al"><span class="dot ${c}"></span><div class="sm">${esc(x[1])} <a href="#st-${esc(x[0])}" data-act="stHoGo" data-k="${esc(x[0])}">go to step</a></div></div>`;
  openDlg(`<h3 style="margin:0">${block.length ? 'Not ready to hand over' : 'Check before handing over'}</h3>
    ${block.length ? `<p class="sm" style="margin:6px 0">Complete these first:</p>${block.map(x => li(x, 'r')).join('')}` : ''}
    ${warn.length ? `<p class="sm" style="margin:10px 0 6px">Please check:</p>${warn.map(x => li(x, '')).join('')}` : ''}
    ${block.length && isAdmin() ? `<div class="f" style="margin-top:10px"><label for="hoWhy">Admin: hand over anyway, reason</label><input id="hoWhy" placeholder="e.g. system was down, entered on paper"></div>` : ''}
    <div class="row" style="justify-content:flex-end;margin-top:10px"><button type="button" class="ghost" id="dCancel">Back to the shift</button>${!block.length ? '<button class="p">Hand over anyway</button>' : isAdmin() ? '<button class="p">Hand over (admin)</button>' : ''}</div>`,
    async () => { if (block.length) { const w = ($('#hoWhy') || {}).value || ''; if (!isAdmin()) throw new Error('Complete the red items first'); if (w.trim().length < 5) throw new Error('Write the reason'); return doHandover('admin: ' + w.trim() + ' · open: ' + block.map(x => x[1]).join('; ')); } return doHandover(warn.length ? 'checked: ' + warn.map(x => x[1]).join('; ') : ''); });
});
document.addEventListener('click', ev => {
  const a = ev.target.closest('[data-act="stHoGo"]'); if (!a) return; ev.preventDefault(); const d = $('#dlg'); if (d.open) d.close();
  const el = document.getElementById('st-' + a.dataset.k); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
});

/* suggested hand-over lines: open items the next shift should know about */
function hoSuggest(sh = S.shift, f = S.func) {
  const out = [], eq = equipOf(sh, f).filter(e => !/^OK$/i.test(e.status)), al = allocOf(sh, f);
  eq.forEach(e => out.push(`${e.item}: ${e.status}${e.remarks ? ' (' + e.remarks + ')' : ''}`));
  shiftFlights(sh).forEach(x => { const fs = (al.fst || {})[fKey(x)] || ''; if (x.etd != null && fs !== 'CANX') out.push(`${fName(x)} delayed, ETD ${hhmm(x.etd)}`); else if (fs === 'DIV') out.push(`${fName(x)} diverted`); });
  if (f === 'LC') { const un = shiftFlights(sh).filter(x => !x.ext && !String(fKey(x)).startsWith('TASK') && !(al.assign[fKey(x)] || []).length && !/CANX|XXLD|DIV|DONE/.test((al.fst || {})[fKey(x)] || '')); if (un.length) out.push(`Not allocated: ${un.map(fName).join(', ')}`); }
  return out;
}
document.addEventListener('click', ev => {
  const b = ev.target.closest('[data-act="hoSuggest"]'); if (!b) return; ev.preventDefault();
  const t = $('#hoN'); if (!t) return; const have = t.value, add = hoSuggest().filter(l => !have.includes(l));
  if (!add.length) return toast('Nothing open to suggest');
  t.value = (have.trim() ? have.trim() + '\n' : '') + add.join('\n'); t.dispatchEvent(new Event('input', { bubbles: true })); t.dispatchEvent(new Event('change', { bubbles: true })); t.focus();
});
/* ---------- full backup (admin, any version) and change-log archive ---------- */
const BK_COLLS = ['settings', 'dir', 'users', 'roster', 'training', 'adj', 'dfs', 'alloc', 'shiftlog', 'delay', 'repo', 'brief', 'uld', 'ot', 'att', 'audit', 'issue', 'lead', 'prac', 'pwreq', 'req', 'flog', 'occ', 'ack', 'efile', 'fic', 'lcrep', 'scan', 'tripfile', 'fsurvey', 'changelog'];
const LOG_KEEP = 3; // months of change log kept in the database
async function allDocs(coll) {
  if (!Store.db) { const d = Store.local(); return Object.keys(d).filter(k => k.startsWith(coll + '/') && k.split('/').length === 2).map(k => ({ id: k.split('/')[1], data: d[k] })); }
  if (AUTH) return (await Store.db.rows(coll)).map(r => ({ id: r.id, data: r.data }));
  return new Promise(res => { let u = null, done = false; const fin = v => { if (done) return; done = true; res(v); setTimeout(() => { try { u && u(); } catch (e) {} }, 0); };
    u = Store.db.collection(coll).onSnapshot(q => fin(q.docs.map(d => ({ id: d.id, data: d.data() }))), () => fin([])); setTimeout(() => fin([]), 20000); });
}
async function fullBackup(btn) {
  if (!dl) return toast('Downloads are not available in this view');
  if (btn) btn.disabled = true; toast('Reading every record…');
  try {
    const recs = [];
    for (const c of BK_COLLS) (await allDocs(c)).forEach(r => { let data = r.data; if (c === 'users') { if (r.id === 'admin' || (data || {}).role === 'admin') return; data = { ...data }; delete data.salt; delete data.hash; data.mustChange = true; } recs.push({ coll: c, id: r.id, data }); });
    const name = `SGS_shift_backup_${todayISO()}.json`;
    await dl.save({ filename: name, data: JSON.stringify({ app: 'sgs-shift', kind: 'backup', made: nowStamp(), records: recs }) });
    await Store.rawSet('settings/backup', { last: new Date().toISOString(), at: nowStamp(), by: me() || (SESSION && SESSION.name) || '-', n: recs.length });
    S.backup = { last: new Date().toISOString(), n: recs.length }; toast(`Backup saved: ${recs.length} records in ${name}`); render();
  } catch (e) { toast('Backup failed: ' + (e.message || e)); } finally { if (btn) btn.disabled = false; }
}
const bkAgeH = () => S.backup && S.backup.last ? (Date.now() - Date.parse(S.backup.last)) / 3600e3 : Infinity;
function backupCard() {
  if (!isAdmin()) return '';
  const h = bkAgeH(), cut = addMonths(todayISO().slice(0, 7), -LOG_KEEP);
  return `<div class="card"><h2>Backup and restore <small>admins only</small></h2>
    <p class="sm" style="margin:0 0 8px">${h === Infinity ? '<span class="warnt">No backup has been made from the app yet.</span>' : `Last backup ${esc(S.backup.at || '')} (${h < 48 ? Math.round(h) + ' h' : Math.round(h / 24) + ' days'} ago, ${esc(S.backup.n || '')} records).`} One file holds every record (passwords are never included). Keep it on your PC or OneDrive. A copy is also taken automatically every night.</p>
    <div class="row"><button class="p" data-act="stBackup">Download full backup now</button><label class="sm" style="display:inline-flex"><input type="file" id="bkImp" accept=".json" hidden><span class="ghost" style="border:1px solid var(--line);border-radius:8px;padding:9px 14px;cursor:pointer">Restore / import a data file</span></label></div>
    <h2 style="margin-top:16px">Change log archive</h2><p class="mut sm" style="margin:0 0 8px">The change log grows with every save. Entries older than ${LOG_KEEP} months (before ${esc(fmtD(cut + '-01').slice(2))}) can be saved to a file and removed from the database to keep the app fast.</p>
    <button class="ghost" data-act="stLogArch">Archive change log before ${esc(fmtD(cut + '-01').slice(2))}</button></div>`;
}
document.addEventListener('click', async ev => {
  const b = ev.target.closest('[data-act="stBackup"],[data-act="stLogArch"]'); if (!b || !isAdmin()) return;
  if (b.dataset.act === 'stBackup') return fullBackup(b);
  if (!dl) return toast('Downloads are not available in this view');
  const cut = addMonths(todayISO().slice(0, 7), -LOG_KEEP); b.disabled = true; toast('Reading the change log…');
  try {
    const old = (await allDocs('changelog')).filter(r => (r.data.month || String(r.data.ts || '').slice(0, 7)) < cut); b.disabled = false;
    if (!old.length) return toast('No change-log entries before ' + cut);
    const name = `SGS_changelog_before_${cut}.json`;
    await dl.save({ filename: name, data: JSON.stringify({ app: 'sgs-shift', kind: 'archive', made: nowStamp(), records: old.map(r => ({ coll: 'changelog', id: r.id, data: r.data })) }) });
    openDlg(`<h3 style="margin:0">Remove ${old.length} old change-log entries?</h3><p class="sm">They were saved to <b>${esc(name)}</b>. Check the file is in your Downloads, then remove them from the database. You can import the file again at any time.</p><div class="row" style="justify-content:flex-end"><button type="button" class="ghost" id="dCancel">Keep them for now</button><button class="p">Remove from database</button></div>`,
      async () => { if (AUTH) await Store.db.bulkDel(old.map(r => ({ coll: 'changelog', id: r.id }))); else for (const r of old) await Store.rawDel('changelog/' + r.id); toast(old.length + ' entries archived'); });
  } catch (e) { b.disabled = false; toast('Archive failed: ' + (e.message || e)); }
});
{ const _setupBk = VIEWS.setup; VIEWS.setup = () => { const h = _setupBk(); return isAdmin() ? backupCard() + h : h; }; }
{ const _shiftBk = VIEWS.shift; VIEWS.shift = () => { const h = _shiftBk(); return isAdmin() && S.backup !== undefined && bkAgeH() > 36 ? `<div class="banner" style="margin-bottom:12px">💾 No backup in the last ${bkAgeH() === Infinity ? 'days' : Math.round(bkAgeH()) + ' hours'}. <button class="sm p" data-act="stBackup">Download full backup now</button></div>` + h : h; }; }
{ const _subBk = subscribe; subscribe = function () { _subBk(); Store.watchDoc('settings/backup', d => { S.backup = d || null; if (view === 'setup' || view === 'shift') render(); }); }; }
/* ---------- Monthly management report (admin analytics tab): one page + Excel for the selected period ---------- */
function mrepData(D) {
  const N = NAMES(), ms = periodMonths();
  const dl = D.delay.map(d => {
    const lcC = String((d.lc || {}).code || '').split('//').map(x => x.trim()).filter(Boolean), lcT = dlyMins((d.lc || {}).time);
    const ficC = String((d.fic || {}).code || '').split('//').map(x => x.trim()).filter(Boolean), ficT = dlyMins((d.fic || {}).time);
    const pairs = (ficC.length ? ficC.map((c, i) => [c, ficT[i] || 0]) : lcC.map((c, i) => [c, lcT[i] || 0])).map(([c, m]) => [iataNum(c) || c.toUpperCase(), m]);
    const mins = pairs.reduce((s, p) => s + p[1], 0);
    return { date: d.date, shift: d.shift, flt: d.flt, al: String(d.flt || '').slice(0, 2).toUpperCase(), pairs, mins, chg: !!(d.fic && d.fic.chg), lcMiss: !d.lc, ficMiss: !d.fic, mvt: !!(d.lc && d.lc.mvt), given: !!(d.lc && d.lc.given), conf: !!(d.lc && d.lc.conf), std: pairs.every(p => IATA_BY[p[0]] || /^0[0-5]$/.test(p[0])) };
  });
  const byCode = {}, byGrp = {}, byAl = {};
  dl.forEach(x => {
    x.pairs.forEach(([c, m]) => { const r = byCode[c] = byCode[c] || { c, n: 0, m: 0 }; r.n++; r.m += m; const g = IATA_BY[c] ? IATA_GRP[c[0]] : 'Not an IATA code'; const q = byGrp[g] = byGrp[g] || { g, n: 0, m: 0 }; q.n++; q.m += m; });
    const a = byAl[x.al] = byAl[x.al] || { al: x.al, n: 0, m: 0, chg: 0, chgM: 0 }; a.n++; a.m += x.mins; if (x.chg) { a.chg++; a.chgM += x.mins; }
  });
  const otBy = {}; D.ot.forEach(o => { const k = o.func + '|' + String(o.reason || '').split(' · ')[0]; const r = otBy[k] = otBy[k] || { func: o.func, reason: String(o.reason || '').split(' · ')[0] || '-', n: 0, m: 0 }; r.n++; r.m += +o.mins || 0; });
  const attBy = {}; D.att.forEach(a => { const k = a.func + '|' + a.status; const r = attBy[k] = attBy[k] || { func: a.func, status: a.status, n: 0 }; r.n++; });
  const perMonth = ms.map(m => { const dm = dl.filter(x => String(x.date || '').startsWith(m)); return { m, delays: dm.length, mins: dm.reduce((s, x) => s + x.mins, 0), chg: dm.filter(x => x.chg).length, chgM: dm.filter(x => x.chg).reduce((s, x) => s + x.mins, 0), otH: +otH(D.ot.filter(o => String(o.date || '').startsWith(m)).reduce((s, o) => s + (+o.mins || 0), 0)), absent: D.att.filter(a => String(a.date || '').startsWith(m) && ['NO SHOW', 'SICK LEAVE', 'SICK ON DUTY'].includes(a.status)).length, issues: D.issue.filter(i => String(i.date || '').startsWith(m)).length }; });
  const logs = D.shiftlog, ho = logs.filter(l => l.handover && l.handover.done).length;
  const q = { lcMiss: dl.filter(x => x.lcMiss).length, ficMiss: dl.filter(x => x.ficMiss).length, given: dl.filter(x => !x.lcMiss && !x.given).length, conf: dl.filter(x => !x.lcMiss && !x.conf).length, mvt: dl.filter(x => !x.lcMiss && !x.mvt).length, nonStd: dl.filter(x => !x.std).length, noHo: logs.length - ho, scanMiss: (D.scan || []).filter(x => x.chk && x.chk.missing.length).length, scans: (D.scan || []).length };
  const lc = staffStats(D, 'LC');
  const chgCode = {}; dl.filter(x => x.chg).forEach(x => x.pairs.forEach(([c, m]) => { const r = chgCode[c] = chgCode[c] || { c, n: 0, m: 0 }; r.n++; r.m += m; }));
  q.ficInf = D.delay.filter(d => d.fic && !d.fic.inf).length;
  return { ms, N, dl, chgCode: Object.values(chgCode).sort((a, b) => b.m - a.m || b.n - a.n), byCode: Object.values(byCode).sort((a, b) => b.m - a.m || b.n - a.n), byGrp: Object.values(byGrp).sort((a, b) => b.m - a.m), byAl: Object.values(byAl).sort((a, b) => b.m - a.m), ot: Object.values(otBy).sort((a, b) => b.m - a.m), att: Object.values(attBy).sort((a, b) => a.func.localeCompare(b.func) || b.n - a.n), perMonth, logs: logs.length, ho, q, lc,
    flights: lc.reduce((s, r) => s + r.flights, 0), otMin: D.ot.reduce((s, o) => s + (+o.mins || 0), 0), chg: dl.filter(x => x.chg), mins: dl.reduce((s, x) => s + x.mins, 0) };
}
const hm = m => `${Math.floor(m / 60)}:${pad(Math.round(m % 60))}`;
function mrepDoc(D) {
  const R = mrepData(D), per = perLabel(R.ms), chgM = R.chg.reduce((s, x) => s + x.mins, 0);
  const T = (head, rows) => `<table><thead><tr>${head.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.length ? rows.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${head.length}">None in this period</td></tr>`}</tbody></table>`;
  const tile = (n, t) => `<div class="mk"><b>${esc(n)}</b><span>${esc(t)}</span></div>`;
  const body = `<style>.mr h2{font-size:15px;margin:18px 0 6px;border-bottom:2px solid #0b6e4f;padding-bottom:3px}.mr table{width:100%;border-collapse:collapse;font-size:12px}.mr th,.mr td{border:1px solid #cfd8dc;padding:4px 6px;text-align:left}.mr th{background:#eef3f2}.mk{display:inline-block;width:23%;margin:0 1% 8px 0;border:1px solid #cfd8dc;border-radius:6px;padding:6px 8px;vertical-align:top}.mk b{display:block;font-size:20px}.mk span{font-size:11px;color:#546e7a}.mr .n{color:#546e7a;font-size:11px}</style>
  <div class="mr"><div style="display:flex;align-items:center;gap:12px"><img src="${BRAND.logoColor}" alt="SGS" style="height:38px"><div><h1 style="margin:0;font-size:19px">LC &amp; FIC monthly management report</h1><div class="n">${esc(per)} · generated ${esc(nowStamp())} · built from the shift system records</div></div></div>
  <h2>1. At a glance</h2>
  ${tile(R.ho + ' / ' + R.logs, 'Shifts handed over / recorded')}${tile(R.flights, 'LC flight assignments')}${tile(R.dl.length, 'Delays logged')}${tile(hm(R.mins), 'Total delay time (h:mm)')}
  ${tile(R.chg.length, 'Delays chargeable on SGS')}${tile(hm(chgM), 'SGS chargeable delay (h:mm)')}${tile(otH(R.otMin), 'Overtime hours')}${tile(D.issue.length, 'Flight issues (LS delay, complaint, error)')}
  ${R.ms.length > 1 ? `<h2>2. Month by month</h2>${T(['Month', 'Delays', 'Delay h:mm', 'SGS chargeable', 'SGS h:mm', 'OT hours', 'No show + sick', 'Flight issues'], R.perMonth.map(p => [fmtD(p.m + '-01').slice(2), p.delays, hm(p.mins), p.chg, hm(p.chgM), p.otH, p.absent, p.issues]))}` : ''}
  <h2>${R.ms.length > 1 ? 3 : 2}. Delays by IATA group</h2>${T(['Group', 'Codes logged', 'Delay h:mm'], R.byGrp.map(g => [g.g, g.n, hm(g.m)]))}
  <h2>${R.ms.length > 1 ? 4 : 3}. Top delay codes</h2>${T(['Code', 'Meaning', 'Times', 'Delay h:mm'], R.byCode.slice(0, 12).map(c => [c.c, IATA_BY[c.c] ? IATA_BY[c.c].a + ' · ' + IATA_BY[c.c].t : 'not an IATA code', c.n, hm(c.m)]))}
  <p class="n">Final FIDS code and time are used when FIC entered them; otherwise the LC code and time.</p>
  <h2>${R.ms.length > 1 ? 5 : 4}. Delays by airline</h2>${T(['Airline', 'Delays', 'Delay h:mm', 'SGS chargeable', 'SGS h:mm'], R.byAl.map(a => [a.al, a.n, hm(a.m), a.chg, hm(a.chgM)]))}
  <h2>${R.ms.length > 1 ? 6 : 5}. SGS chargeable delays</h2><h3 style="font-size:13px;margin:6px 0">Minutes by delay code</h3>${T(['Code', 'Meaning', 'Times', 'SGS h:mm', 'Minutes'], R.chgCode.map(c => [c.c, IATA_BY[c.c] ? IATA_BY[c.c].a + ' · ' + IATA_BY[c.c].t : 'not an IATA code', c.n, hm(c.m), c.m]))}<h3 style="font-size:13px;margin:10px 0 6px">Each delay</h3>${T(['Date', 'Shift', 'Flight', 'Codes', 'h:mm'], R.chg.sort((a, b) => String(a.date).localeCompare(String(b.date))).map(x => [fmtD(x.date), x.shift || '', x.flt, x.pairs.map(p => p[0]).join('//'), hm(x.mins)]))}
  <h2>${R.ms.length > 1 ? 7 : 6}. Overtime by reason</h2>${T(['Function', 'Reason', 'Entries', 'Hours'], R.ot.map(o => [o.func, o.reason, o.n, otH(o.m)]))}
  <h2>${R.ms.length > 1 ? 8 : 7}. Attendance</h2>${T(['Function', 'Status', 'Count'], R.att.map(a => [a.func, a.status, a.n]))}
  <h2>${R.ms.length > 1 ? 9 : 8}. LC workload and issues</h2>${T(['Staff', 'Flights', 'Workload', 'Issues', 'KPI score'], R.lc.filter(r => r.flights || r.issList.length).slice(0, 15).map(r => [r.name, r.flights, r.load, r.issList.length, r.score]))}
  <h2>${R.ms.length > 1 ? 10 : 9}. Data quality</h2>${T(['Check', 'Count'], [['Delays without LC part', R.q.lcMiss], ['Delays without FIC part', R.q.ficMiss], ['LC part: "delay given by" blank', R.q.given], ['FIC part: "final code given by" blank', R.q.ficInf], ['LC part: "confirmed by (SGS)" blank', R.q.conf], ['LC part: MVT not sent with the delay', R.q.mvt], ['Delay codes not in the IATA list', R.q.nonStd], ['Shift records not handed over', R.q.noHo], ['Scanned documents', R.q.scans], ['Scanned documents with missing mandatory fields', R.q.scanMiss]])}
  </div>`;
  const text = `LC & FIC monthly management report · ${per}\n\nShifts handed over: ${R.ho} of ${R.logs}\nLC flight assignments: ${R.flights}\nDelays logged: ${R.dl.length} (${hm(R.mins)} h)\nSGS chargeable: ${R.chg.length} (${hm(chgM)} h)\nOvertime: ${otH(R.otMin)} h\nFlight issues: ${D.issue.length}\n\nTop delay codes:\n${R.byCode.slice(0, 5).map(c => `  ${c.c} ${IATA_BY[c.c] ? IATA_BY[c.c].t : ''}: ${c.n} times, ${hm(c.m)} h`).join('\n') || '  none'}\n\nTop airlines by delay time:\n${R.byAl.slice(0, 5).map(a => `  ${a.al}: ${a.n} delays, ${hm(a.m)} h, SGS chargeable ${a.chg}`).join('\n') || '  none'}\n\nFull report attached.`;
  const sheets = [
    { name: 'Summary', rows: [['Item', 'Value'], ['Period', per], ['Shifts handed over', R.ho], ['Shift records', R.logs], ['LC flight assignments', R.flights], ['Delays logged', R.dl.length], ['Delay minutes', R.mins], ['SGS chargeable delays', R.chg.length], ['SGS chargeable minutes', chgM], ['Overtime hours', +otH(R.otMin)], ['Flight issues', D.issue.length]] },
    { name: 'By month', rows: [['Month', 'Delays', 'Delay min', 'SGS chargeable', 'SGS min', 'OT hours', 'No show + sick', 'Flight issues'], ...R.perMonth.map(p => [p.m, p.delays, p.mins, p.chg, p.chgM, p.otH, p.absent, p.issues])] },
    { name: 'Delay codes', rows: [['Code', 'Alpha', 'Meaning', 'Group', 'Times', 'Minutes'], ...R.byCode.map(c => [c.c, (IATA_BY[c.c] || {}).a || '', (IATA_BY[c.c] || {}).t || 'not an IATA code', IATA_BY[c.c] ? IATA_GRP[c.c[0]] : '', c.n, c.m])] },
    { name: 'SGS chargeable by code', rows: [['Code', 'Alpha', 'Meaning', 'Times', 'SGS minutes'], ...R.chgCode.map(c => [c.c, (IATA_BY[c.c] || {}).a || '', (IATA_BY[c.c] || {}).t || 'not an IATA code', c.n, c.m])] },
    { name: 'Delays by airline', rows: [['Airline', 'Delays', 'Minutes', 'SGS chargeable', 'SGS minutes'], ...R.byAl.map(a => [a.al, a.n, a.m, a.chg, a.chgM])] },
    { name: 'All delays', rows: [['Date', 'Shift', 'Flight', 'Codes', 'Minutes', 'SGS chargeable', 'LC part', 'FIC part', 'MVT sent'], ...R.dl.map(x => [x.date, x.shift || '', x.flt, x.pairs.map(p => p[0]).join('//'), x.mins, x.chg ? 'Yes' : '', x.lcMiss ? 'missing' : 'yes', x.ficMiss ? 'missing' : 'yes', x.mvt ? 'Yes' : ''])] },
    { name: 'Overtime', rows: [['Function', 'Reason', 'Entries', 'Hours'], ...R.ot.map(o => [o.func, o.reason, o.n, +otH(o.m)])] },
    { name: 'Attendance', rows: [['Function', 'Status', 'Count'], ...R.att.map(a => [a.func, a.status, a.n])] },
    { name: 'Data quality', rows: [['Check', 'Count'], ['Delays without LC part', R.q.lcMiss], ['Delays without FIC part', R.q.ficMiss], ['Delay given by blank', R.q.given], ['Confirmed by blank', R.q.conf], ['MVT not sent', R.q.mvt], ['Non-IATA codes', R.q.nonStd], ['Not handed over', R.q.noHo]] }];
  return { title: 'LC & FIC monthly management report · ' + per, file: `SGS_LC_FIC_Monthly_Report_${R.ms[0]}${R.ms.length > 1 ? '_to_' + R.ms[R.ms.length - 1] : ''}`, body, text, sheets };
}
function mrepBody(D) {
  lastDoc = mrepDoc(D);
  const mail = `mailto:?subject=${encodeURIComponent(lastDoc.title + ' · SGS JED')}&body=${encodeURIComponent(lastDoc.text + '\n\n(Attach the downloaded file before sending.)')}`;
  return `<div class="card"><h2>Monthly management report <small>pick Month, Quarter or Custom above</small></h2><div class="row"><button class="p" data-act="dlPdf">Download PDF</button><button class="ghost" data-act="dlHtml">Web page (.html)</button><button class="ghost" data-act="dlXlsx">Download Excel (.xlsx)</button><button class="ghost" data-act="copyTxt">Copy email text</button><a class="btnl g" href="${esc(mail)}">Open in mail</a></div></div>
    <div class="paper" data-noar><div class="doc" style="padding:18px">${lastDoc.body}</div></div>`;
}
/* ---------- Document scanner (CamScanner-style): camera photo → page-edge detection → corner adjust → straighten → clean, small JPEG pages ----------
   Pages are stored as files (Claude link: assets; GitHub version: Supabase storage bucket "scans"), records in scan/{id}.
   Limits against misuse: supervisors/admins only, every image re-drawn (no hidden content, no location data), page and daily caps, size cap per page. */
const SCAN_CAT = ['FLIR / Loading instruction', 'Loadsheet', 'LDM / CPM / UWS', 'NOTOC', 'MVT', 'Delay evidence', 'Audit evidence', 'Handover / log', 'ULD final sheet', 'Other'];
/* mandatory fields per document type (admins edit them in Setup › Scanned documents) */
const SCAN_CHK = {
  'FLIR / Loading instruction': ['Flight number, date and registration', 'Loading officer name', 'Loading officer signature', 'Every position filled: ULD number or bulk', 'Weight for each position', 'Special loads marked (DG, AVI, HEA, PER)', 'Deviations from the instruction noted', 'Load controller name / signature', 'Time completed'],
  'Loadsheet': ['Flight number, date and registration', 'Edition number', 'ZFW, TOW and LAW with limits', 'Passenger and crew figures', 'Load controller name and signature', 'Last-minute changes entered and initialled', 'Captain acceptance signature'],
  'LDM / CPM / UWS': ['Flight number, date and registration', 'ULD numbers with positions', 'Weights per position / compartment', 'Special load codes', 'Prepared by'],
  'NOTOC': ['Flight number, date and registration', 'Each DG item: UN number, class, quantity, position', 'Special loads (AVI, PER, HUM…) listed', 'Loading supervisor signature', 'Captain signature'],
  'MVT': ['Flight number, date and registration', 'Off-block and airborne times', 'Delay codes with times', 'Passenger total']
};
const scanChk = cat => ((S.scanSet && S.scanSet.chk) || SCAN_CHK)[cat] || [];
/* AUTOMATIC CHECK, for SGS IT to connect later (OCR or AI service of their choice). Leave undefined to use the supervisor's ticks only.
   window.SGS_SCAN_AUTOCHECK = async ({ category, fields, pages }) => ({ present: [field…], missing: [field…], note: '' })
   pages are JPEG Blobs. Whatever it returns only pre-ticks the boxes: the supervisor still confirms each one. */
const SCAN_LIM = { pages: 10, maxKB: 450, longSide: 2000, minSide: 600, dayPages: 60, gapMs: 4000, inMB: 25 };
let scanJob = null, scanLastSave = 0;
const scanSet = () => ({ dayPages: SCAN_LIM.dayPages, keepDays: 365, ...(S.scanSet || {}) });
const canScan = () => !!SESSION; // staff can sign in only in phase 2 or as e-filing pilot agents; they scan their own flights only
const isSupv = () => !!(SESSION && SESSION.role !== 'staff');
/* storage */
async function scanStore() {
  if (AUTH && Store.db && Store.db.scanUpload) return { up: b => Store.db.scanUpload(b), url: id => Store.db.scanUrl(id), del: id => Store.db.scanDel(id) };
  const a = window.claude && claude.use ? await claude.use('assets') : null;
  if (!a) return null;
  return { up: async b => { const r = await a.upload(b); return { id: r.id, url: r.url }; }, url: async id => '/_blob/' + id, del: id => a.delete(id) };
}
/* ---- image helpers ---- */
const cnv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
async function loadImg(file) {
  if (!/^image\//.test(file.type || '')) throw new Error('Only photos can be scanned');
  if (file.size > SCAN_LIM.inMB * 1048576) throw new Error(`Photo is larger than ${SCAN_LIM.inMB} MB`);
  let bm = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => null);
  if (!bm) { const u = URL.createObjectURL(file); try { const im = new Image(); im.src = u; await im.decode(); bm = im; bm.width = im.naturalWidth; bm.height = im.naturalHeight; } catch (e) { throw new Error('This photo format could not be read. Take the photo from the Scan button, or save it as JPEG'); } finally { setTimeout(() => URL.revokeObjectURL(u), 5000); } }
  if (Math.min(bm.width, bm.height) < SCAN_LIM.minSide) throw new Error('Photo is too small to read. Take it closer, in good light');
  const k = Math.min(1, 3200 / Math.max(bm.width, bm.height)), c = cnv(Math.round(bm.width * k), Math.round(bm.height * k));
  c.getContext('2d').drawImage(bm, 0, 0, c.width, c.height); bm.close && bm.close(); return c; // re-drawn: drops metadata and anything that is not pixels
}
function rot90(c) { const o = cnv(c.height, c.width), g = o.getContext('2d'); g.translate(o.width, 0); g.rotate(Math.PI / 2); g.drawImage(c, 0, 0); return o; }
/* page-edge detection: brightest large region (paper) → its 4 extreme corners */
function detectQuad(src) {
  const k = 360 / Math.max(src.width, src.height), w = Math.max(8, Math.round(src.width * k)), h = Math.max(8, Math.round(src.height * k)), c = cnv(w, h), g = c.getContext('2d');
  g.filter = 'blur(2px)'; g.drawImage(src, 0, 0, w, h); const d = g.getImageData(0, 0, w, h).data, gr = new Uint8Array(w * h), hist = new Array(256).fill(0);
  for (let i = 0; i < w * h; i++) { const v = (d[i * 4] * 299 + d[i * 4 + 1] * 587 + d[i * 4 + 2] * 114) / 1000 | 0; gr[i] = v; hist[v]++; }
  let sum = 0, sumB = 0, wB = 0, best = 0, th = 128; for (let i = 0; i < 256; i++) sum += i * hist[i];
  for (let t = 0; t < 256; t++) { wB += hist[t]; if (!wB) continue; const wF = w * h - wB; if (!wF) break; sumB += t * hist[t]; const mB = sumB / wB, mF = (sum - sumB) / wF, v = wB * wF * (mB - mF) ** 2; if (v > best) { best = v; th = t; } }
  const lab = new Int32Array(w * h).fill(-1); let bestC = null;
  for (let s = 0; s < w * h; s++) { if (lab[s] !== -1 || gr[s] <= th) continue; const q = [s], pts = []; lab[s] = s;
    while (q.length) { const p = q.pop(); pts.push(p); const x = p % w, y = (p / w) | 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue; const n = ny * w + nx; if (lab[n] === -1 && gr[n] > th) { lab[n] = s; q.push(n); } } }
    if (!bestC || pts.length > bestC.length) bestC = pts; }
  const inset = () => [[.05, .05], [.95, .05], [.95, .95], [.05, .95]].map(([x, y]) => [x * src.width, y * src.height]);
  if (!bestC || bestC.length < w * h * .12 || bestC.length > w * h * .97) return inset();
  let tl, tr, br, bl, a = Infinity, b = -Infinity, cc = -Infinity, e = Infinity;
  for (const p of bestC) { const x = p % w, y = (p / w) | 0; if (x + y < a) { a = x + y; tl = [x, y]; } if (x + y > b) { b = x + y; br = [x, y]; } if (x - y > cc) { cc = x - y; tr = [x, y]; } if (x - y < e) { e = x - y; bl = [x, y]; } }
  const Q = [tl, tr, br, bl].map(([x, y]) => [x / k, y / k]);
  const area = Math.abs(Q.reduce((s, p, i) => { const n = Q[(i + 1) % 4]; return s + p[0] * n[1] - n[0] * p[1]; }, 0)) / 2;
  const cross = i => { const a = Q[i], b = Q[(i + 1) % 4], c = Q[(i + 2) % 4]; return (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]); };
  const convex = [0, 1, 2, 3].map(cross).every((v, _, A) => Math.sign(v) === Math.sign(A[0]) && v !== 0);
  return area > src.width * src.height * .12 && convex ? Q : inset();
}
/* homography: unit square → quad, then sample */
function homog(q) {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q, dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2, sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3, den = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / den, h = (dx1 * sy - sx * dy1) / den;
  return [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h];
}
function warp(src, q0, mode) {
  const cx = q0.reduce((s, p) => s + p[0], 0) / 4, cy = q0.reduce((s, p) => s + p[1], 0) / 4, srt = q0.slice().sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx)), st = srt.reduce((bi, p, i) => p[0] + p[1] < srt[bi][0] + srt[bi][1] ? i : bi, 0), q = [0, 1, 2, 3].map(i => srt[(st + i) % 4]);
  const L = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]); let W = Math.max(L(q[0], q[1]), L(q[3], q[2])), H = Math.max(L(q[0], q[3]), L(q[1], q[2]));
  const k = SCAN_LIM.longSide / Math.max(W, H); W = Math.round(W * k); H = Math.round(H * k);
  const sd = src.getContext('2d').getImageData(0, 0, src.width, src.height).data, sw = src.width, sh = src.height, o = cnv(W, H), og = o.getContext('2d'), od = og.createImageData(W, H), D = od.data, [a, b, c, d, e, f, g, h] = homog(q);
  for (let y = 0; y < H; y++) { const v = (y + .5) / H; for (let x = 0; x < W; x++) { const u = (x + .5) / W, z = g * u + h * v + 1, X = Math.min(sw - 1.001, Math.max(0, (a * u + b * v + c) / z)), Y = Math.min(sh - 1.001, Math.max(0, (d * u + e * v + f) / z)), xi = X | 0, yi = Y | 0, fx = X - xi, fy = Y - yi, i0 = (yi * sw + xi) * 4, i1 = i0 + sw * 4, o4 = (y * W + x) * 4;
    for (let ch = 0; ch < 3; ch++) D[o4 + ch] = (sd[i0 + ch] * (1 - fx) + sd[i0 + 4 + ch] * fx) * (1 - fy) + (sd[i1 + ch] * (1 - fx) + sd[i1 + 4 + ch] * fx) * fy; D[o4 + 3] = 255; } }
  og.putImageData(od, 0, 0); return enhance(o, mode);
}
/* "Document": flatten shadows (divide by a blurred background), boost contrast, grey; "Grey"; "Colour": light auto-level */
function enhance(c, mode) {
  if (mode === 'colour') { const g = c.getContext('2d'); g.filter = 'contrast(1.12) saturate(1.05)'; g.drawImage(c, 0, 0); g.filter = 'none'; return c; }
  const W = c.width, H = c.height, g = c.getContext('2d'), id = g.getImageData(0, 0, W, H), d = id.data;
  const bw = Math.max(8, W / 24 | 0), bh = Math.max(8, H / 24 | 0), bc = cnv(bw, bh), bg = bc.getContext('2d'); bg.filter = 'blur(2px)'; bg.drawImage(c, 0, 0, bw, bh);
  const big = cnv(W, H), bgg = big.getContext('2d'); bgg.imageSmoothingQuality = 'high'; bgg.drawImage(bc, 0, 0, W, H); const B = bgg.getImageData(0, 0, W, H).data;
  for (let i = 0; i < d.length; i += 4) { const lum = d[i] * .299 + d[i + 1] * .587 + d[i + 2] * .114, bl = Math.max(40, B[i] * .299 + B[i + 1] * .587 + B[i + 2] * .114);
    let v = Math.min(255, lum / bl * 245); if (mode === 'doc') v = v > 200 ? 255 : Math.max(0, (v - 40) * 255 / 160); d[i] = d[i + 1] = d[i + 2] = v; }
  g.putImageData(id, 0, 0); return c;
}
async function toJpeg(c) {
  let cur = c;
  for (const [q, s] of [[.78, 1], [.68, 1], [.6, 1], [.6, .85], [.55, .75]]) {
    if (s !== 1) { cur = cnv(Math.round(c.width * s), Math.round(c.height * s)); cur.getContext('2d').drawImage(c, 0, 0, cur.width, cur.height); }
    const b = await new Promise(r => cur.toBlob(r, 'image/jpeg', q)); if (b.size <= SCAN_LIM.maxKB * 1024) return { blob: b, w: cur.width, h: cur.height };
  }
  throw new Error('Page is too detailed to store; retake it closer to the page');
}
/* ---- scanner dialog ---- */
function scanOpen(pre = {}) {
  if (!canScan()) return toast('Only supervisors and admins can scan documents');
  scanJob = { pages: [], meta: { cat: pre.cat || SCAN_CAT[0], flt: pre.flt || '', note: '', fkey: pre.fkey || '', sh: pre.sh || S.shift, func: pre.func || S.func, replaces: pre.replaces || '' } }; scanPick();
}
function scanPick() {
  const n = scanJob.pages.length;
  openDlg(`<h3 style="margin:0">📷 Scan document · page ${n + 1}</h3><p class="mut sm" style="margin:6px 0">Lay the page flat on a darker surface, fill the screen, good light, no flash glare.</p>
    ${n ? `<div class="row" style="gap:6px;flex-wrap:wrap">${scanJob.pages.map((p, i) => `<img src="${p.prev}" alt="Page ${i + 1}" style="height:70px;border:1px solid var(--line);border-radius:4px">`).join('')}</div>` : ''}
    <div class="row" style="margin-top:10px;flex-wrap:wrap"><label class="btnl p" style="cursor:pointer"><input type="file" id="scCam" accept="image/*" capture="environment" hidden>Take photo</label><label class="btnl ghost" style="cursor:pointer;border:1px solid var(--line)"><input type="file" id="scGal" accept="image/*" hidden>Choose from gallery</label></div>
    <div class="row" style="justify-content:flex-end;margin-top:12px"><button type="button" class="ghost" id="dCancel">Cancel</button>${n ? '<button class="p">Finish and save</button>' : ''}</div>`, async () => { if (!scanJob.pages.length) throw new Error('Add at least one page'); setTimeout(scanMeta, 50); });
}
async function scanFile(file) {
  try { toast('Finding the page edges…'); const img = await loadImg(file); scanJob.cur = { img, q: detectQuad(img), mode: 'doc' }; scanCrop(); } catch (e) { toast(e.message || String(e)); }
}
function scanCrop() {
  const d = $('#dlg'); if (d.open) d.close();
  openDlg(`<h3 style="margin:0">Adjust the corners</h3><p class="mut sm" style="margin:4px 0">Drag the 4 dots onto the page corners.</p>
    <div id="scWrap" style="position:relative;touch-action:none;max-width:100%;margin:auto"><canvas id="scC" style="max-width:100%;max-height:58vh;display:block;margin:auto"></canvas></div>
    <div class="row" style="flex-wrap:wrap;gap:6px;margin-top:8px"><button type="button" class="sm ghost" data-sc="auto">Auto-detect</button><button type="button" class="sm ghost" data-sc="full">Whole photo</button><button type="button" class="sm ghost" data-sc="rot">Rotate ↻</button>
      <select id="scMode" style="width:auto;min-height:36px"><option value="doc">Document (black and white, sharp)</option><option value="grey">Grey (stamps, signatures)</option><option value="colour">Colour</option></select></div>
    <div class="row" style="justify-content:flex-end;margin-top:10px"><button type="button" class="ghost" id="dCancel">Cancel</button><button type="button" class="ghost" data-sc="retake">Retake</button><button class="p">Straighten and add page</button></div>`,
    async () => { const J = scanJob.cur; J.mode = $('#scMode').value; toast('Straightening…'); await new Promise(r => setTimeout(r, 30));
      const out = warp(J.img, J.q, J.mode), j = await toJpeg(out), pv = cnv(140, Math.round(140 * j.h / j.w)); pv.getContext('2d').drawImage(out, 0, 0, pv.width, pv.height);
      scanJob.pages.push({ ...j, prev: pv.toDataURL('image/jpeg', .6) }); scanJob.cur = null; toast(`Page ${scanJob.pages.length} added (${Math.round(j.blob.size / 1024)} KB)`); setTimeout(scanPick, 50); });
  const c = $('#scC'), J = scanJob.cur; $('#scMode').value = J.mode;
  const draw = () => { const k = Math.min(1, 900 / Math.max(J.img.width, J.img.height)); c.width = Math.round(J.img.width * k); c.height = Math.round(J.img.height * k); const g = c.getContext('2d'); g.drawImage(J.img, 0, 0, c.width, c.height);
    const P = J.q.map(([x, y]) => [x * k, y * k]); g.fillStyle = 'rgba(11,110,79,.18)'; g.strokeStyle = '#19c37d'; g.lineWidth = 3; g.beginPath(); P.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); g.fill(); g.stroke();
    P.forEach(([x, y]) => { g.beginPath(); g.arc(x, y, 14 * c.width / (c.clientWidth || c.width), 0, 7); g.fillStyle = '#fff'; g.fill(); g.lineWidth = 4; g.stroke(); }); c._k = k; };
  draw(); let drag = -1;
  const pos = ev => { const r = c.getBoundingClientRect(); return [(ev.clientX - r.left) * c.width / r.width / c._k, (ev.clientY - r.top) * c.height / r.height / c._k]; };
  c.onpointerdown = ev => { const [x, y] = pos(ev), tol = 40 * J.img.width / (c.clientWidth || 1) * c._k / c._k; let bi = -1, bd = Infinity; J.q.forEach(([qx, qy], i) => { const dd = Math.hypot(qx - x, qy - y); if (dd < bd) { bd = dd; bi = i; } }); if (bd < Math.max(tol, J.img.width * .08)) { drag = bi; c.setPointerCapture(ev.pointerId); } };
  c.onpointermove = ev => { if (drag < 0) return; const [x, y] = pos(ev); J.q[drag] = [Math.max(0, Math.min(J.img.width, x)), Math.max(0, Math.min(J.img.height, y))]; draw(); };
  c.onpointerup = () => { drag = -1; };
  $('#dlg').querySelectorAll('[data-sc]').forEach(b => b.onclick = () => { const a = b.dataset.sc;
    if (a === 'auto') J.q = detectQuad(J.img); if (a === 'full') J.q = [[0, 0], [J.img.width, 0], [J.img.width, J.img.height], [0, J.img.height]];
    if (a === 'rot') { J.img = rot90(J.img); J.q = detectQuad(J.img); } if (a === 'retake') { scanJob.cur = null; $('#dlg').close(); setTimeout(scanPick, 50); return; } draw(); });
}
function scanMeta() {
  const fl = shiftFlights(S.shift).filter(x => !String(fKey(x)).startsWith('TASK')).map(fName), m = scanJob.meta;
  openDlg(`<h3 style="margin:0">Save scanned document · ${scanJob.pages.length} page(s)</h3>
    <div class="fg1"><div class="f"><label for="scCat">Document type</label><select id="scCat">${SCAN_CAT.map(c => `<option ${c === m.cat ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
    <div class="f"><label for="scFlt">Flight (if any)</label><input id="scFlt" list="scFltL" value="${esc(m.flt)}" placeholder="e.g. QR1189" ${m.fkey ? 'readonly' : ''}><datalist id="scFltL">${fl.map(x => `<option value="${esc(x)}">`).join('')}</datalist></div>
    <div id="scChk"></div>
    <div class="f"><label for="scNote">Note / action on missing items</label><input id="scNote" placeholder="e.g. loading officer called back to sign"></div></div>
    <div class="row" style="justify-content:flex-end"><button type="button" class="ghost" id="dCancel">Cancel</button><button class="p">Save document</button></div>`, async () => {
    const cat = $('#scCat').value, flt = $('#scFlt').value.trim().toUpperCase().replace(/\s+/g, ''), note = $('#scNote').value.trim(), fields = scanChk(cat);
    const ok = fields.filter((f, i) => ($('#scK' + i) || {}).checked), missing = fields.filter(f => !ok.includes(f));
    if (flt && !/^[A-Z0-9]{2}\d{1,4}[A-Z]?$/.test(flt)) throw new Error('Flight should look like QR1189');
    if (missing.length && note.length < 5) throw new Error(`${missing.length} mandatory field(s) not ticked: write the action taken in the note`);
    if (Date.now() - scanLastSave < SCAN_LIM.gapMs) throw new Error('Please wait a few seconds between saves');
    const mine = (S.scans || []).filter(x => x.user === (SESSION && SESSION.user)).reduce((n, x) => n + (x.pages || []).length, 0);
    if (!isAdmin() && mine + scanJob.pages.length > scanSet().dayPages) throw new Error(`Daily limit of ${scanSet().dayPages} pages reached. Ask an admin`);
    const st = await scanStore(); if (!st) throw new Error('Scanning needs Editor access on the shared link');
    scanLastSave = Date.now(); toast('Uploading…'); const pages = [];
    for (const p of scanJob.pages) { const r = await st.up(p.blob); pages.push({ id: r.id, w: p.w, h: p.h, kb: Math.round(p.blob.size / 1024) }); }
    await Store.set('scan/' + uid(), { date: S.date, month: month(), shift: m.sh, func: m.func, cat, flt, fkey: m.fkey, note, pages, chk: fields.length ? { fields, ok, missing, auto: !!scanJob.auto } : null, user: SESSION.user, by: isStaff() ? SESSION.name : (me() || SESSION.name), role: SESSION.role, at: nowStamp() });
    if (m.replaces) { const o = (S.scans || []).find(x => x._id === m.replaces); if (o) { const { _id, ...r } = o; await Store.set('scan/' + _id, { ...r, req: { ...(r.req || {}), done: nowStamp() } }); } }
    if (m.fkey) await tfTouch(m.fkey, m.sh, m.func, flt, 'scan', `${cat} scanned (${pages.length} page(s))${missing.length ? ', ' + missing.length + ' field(s) missing' : ''}`);
    scanJob = null; toast(missing.length ? `Saved · ${missing.length} field(s) flagged missing` : 'Document saved');
  });
  const draw = async () => { const cat = $('#scCat').value, F = scanChk(cat), box = $('#scChk'); if (!F.length) { box.innerHTML = ''; return; }
    box.innerHTML = `<div class="f"><label>Mandatory fields: tick what is filled in</label>${F.map((f, i) => `<label class="ck" style="display:flex;gap:8px;align-items:center;margin:4px 0"><input type="checkbox" id="scK${i}"> ${esc(f)} <span class="mut sm" id="scA${i}"></span></label>`).join('')}</div>`;
    if (typeof window.SGS_SCAN_AUTOCHECK === 'function') { try { const r = await window.SGS_SCAN_AUTOCHECK({ category: cat, fields: F, pages: scanJob.pages.map(p => p.blob) }) || {}; F.forEach((f, i) => { if ((r.present || []).includes(f)) { $('#scK' + i).checked = true; $('#scA' + i).textContent = '(auto)'; } if ((r.missing || []).includes(f)) $('#scA' + i).textContent = '(auto: missing)'; }); scanJob.auto = true; } catch (e) { console.warn('auto-check', e); } } };
  $('#scCat').onchange = draw; draw();
}
/* viewer + PDF */
async function scanView(id) {
  const s = (S.scans || []).find(x => x._id === id); if (!s) return; const st = await scanStore(); if (!st) return toast('Files are not available in this view');
  const urls = await Promise.all(s.pages.map(p => st.url(p.id)));
  const tf = s.fkey ? tfOf(s.fkey) : null, locked = tf && ['delivered', 'completed'].includes(tf.status), canDel = !locked && (isAdmin() || (SESSION && s.user === SESSION.user && s.date === S.date));
  openDlg(`<h3 style="margin:0">${esc(s.cat)}${s.flt ? ' · ' + esc(s.flt) : ''}</h3><p class="mut sm" style="margin:4px 0">${esc(fmtD(s.date))} ${esc(s.shift)} · ${s.pages.length} page(s) · by ${esc(s.by)} · ${esc(s.at)}${s.note ? ' · ' + esc(s.note) : ''}</p>
    ${s.req && !s.req.done ? `<div class="sm warnt">↻ Rescan requested by ${esc(s.req.by)}: ${esc(s.req.note)}</div>` : ''}${s.chk ? `<div class="sm" style="margin:4px 0">${s.chk.missing.length ? `<span class="tag bad">${s.chk.missing.length} missing</span> ${esc(s.chk.missing.join(' · '))}` : '<span class="tag ok">All mandatory fields ticked</span>'}${s.chk.auto ? ' <span class="mut">(auto-check used)</span>' : ''}</div>` : ''}<div style="max-height:62vh;overflow:auto">${urls.map((u, i) => `<img src="${esc(u)}" alt="Page ${i + 1}" style="width:100%;border:1px solid var(--line);margin-bottom:8px">`).join('')}</div>
    <div class="row" style="justify-content:flex-end;margin-top:8px">${canDel ? '<button type="button" class="ghost" id="scDel" style="margin-inline-end:auto;color:var(--red)">Delete</button>' : ''}${isSupv() && s.fkey && s.user !== SESSION.user && !locked ? '<button type="button" class="ghost" id="scReq">Request rescan</button>' : ''}<button type="button" class="ghost" id="scPdf">Download PDF</button><button type="button" class="p" id="dCancel">Close</button></div>`, async () => {});
  $('#scPdf').onclick = () => scanPdf(s, urls);
  if ($('#scReq')) $('#scReq').onclick = () => { $('#dlg').close(); setTimeout(() => fDlg('Request a rescan · ' + s.cat, [{ k: 'note', label: 'What must be corrected', req: 1, type: 'textarea', ph: 'e.g. page 2 blurred, LO signature missing' }], async v => { const { _id, ...r } = s; await Store.set('scan/' + _id, { ...r, req: { note: v.note, by: tfBy(), at: nowStamp() } }); await tfTouch(s.fkey, s.shift, s.func, s.flt, 'rescan', `Rescan requested for ${s.cat}: ${v.note}`); toast('Rescan requested'); }, { ok: 'Send to agent' }), 50); };
  if (canDel) $('#scDel').onclick = async () => { if (!confirm('Delete this scanned document for everyone?')) return; for (const p of s.pages) { try { await st.del(p.id); } catch (e) {} } await Store.del('scan/' + s._id); $('#dlg').close(); toast('Deleted'); };
}
async function scanPdf(s, urls) {
  try { toast('Making the PDF…');
    const J = await loadLib('jspdf.umd.min.js', 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js', 'jspdf', 'Could not load the PDF maker');
    const pdf = new J.jsPDF({ unit: 'mm', format: 'a4' });
    for (let i = 0; i < urls.length; i++) { const b = await (await fetch(urls[i])).blob(), du = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); }), p = s.pages[i];
      if (i) pdf.addPage(); const k = Math.min(200 / p.w, 287 / p.h); pdf.addImage(du, 'JPEG', (210 - p.w * k) / 2, 5, p.w * k, p.h * k); }
    await save(`SGS_${s.cat.replace(/\W+/g, '_')}_${s.flt || 'doc'}_${s.date}.pdf`, pdf.output('blob'));
  } catch (e) { toast('PDF failed: ' + (e.message || e)); }
}
/* My shift card + events */
function scanCard() {
  if (!canScan()) return '';
  const L = (S.scans || []).filter(s => s.shift === S.shift && s.func === S.func).sort((a, b) => String(b.at).localeCompare(String(a.at)));
  return `<section class="step" id="st-scan"><h2><span class="num">📷</span>Scanned documents<small>as needed</small><span class="r"><button class="sm p" data-act="stScan">Scan document</button></span></h2>
    ${L.length ? L.map(s => `<div class="ev"><div><b>${esc(s.cat)}</b>${s.flt ? ' · ' + esc(s.flt) : ''} <span class="mut sm">${s.pages.length} page(s), ${s.pages.reduce((n, p) => n + (p.kb || 0), 0)} KB</span>${s.chk ? (s.chk.missing.length ? ` <span class="tag bad">${s.chk.missing.length} missing</span>` : ' <span class="tag ok">checked</span>') : ''}${s.note ? `<div class="sm">${esc(s.note)}</div>` : ''}<div class="by">✎ ${esc(s.by)} · ${esc(s.at)}</div></div><button class="sm ghost" data-act="stScanV" data-id="${esc(s._id)}">Open</button></div>`).join('') : '<p class="mut">No documents scanned this shift. Use your phone: the camera opens, the page is found, straightened and cleaned automatically.</p>'}
    <p class="mut sm" style="margin:6px 0 0">Supervisors and admins only. Not included in emailed reports.</p></section>`;
}
document.addEventListener('click', ev => {
  const b = ev.target.closest('[data-act="stScan"],[data-act="stScanV"]'); if (!b) return;
  if (b.dataset.act === 'stScan') scanOpen(); else scanView(b.dataset.id);
});
document.addEventListener('change', ev => { const t = ev.target; if (t && (t.id === 'scCam' || t.id === 'scGal') && t.files[0]) { const f = t.files[0]; t.value = ''; scanFile(f); } });
{ const _shiftSc = VIEWS.shift; VIEWS.shift = () => { const h = _shiftSc(); return canScan() ? h + scanCard() : h; }; }
{ const _subSc = subscribe; subscribe = function () { _subSc(); Store.watchQuery('scan', 'date', S.date, d => { S.scans = d; render(); }); Store.watchDoc('settings/scan', d => { S.scanSet = d; }); }; }
/* Setup (admin): checklists, daily cap, retention clean-up, storage used */
function scanSetupCard() {
  const set = scanSet(), chk = (S.scanSet && S.scanSet.chk) || SCAN_CHK;
  return `<form class="card" id="scSetF"><h2>Scanned documents <small>admins only</small></h2>
    <div class="fg"><div class="f"><label for="scDay">Pages per supervisor per day</label><input id="scDay" type="number" min="5" max="500" value="${esc(set.dayPages)}"></div><div class="f"><label for="scKeep">Keep scans for (days)</label><input id="scKeep" type="number" min="30" max="3650" value="${esc(set.keepDays)}"></div></div>
    <p class="mut sm" style="margin:6px 0">Mandatory fields per document type, one per line. Supervisors tick them after each scan; unticked ones are flagged.</p>
    ${SCAN_CAT.filter(c => !/evidence|Handover|Other/.test(c)).map((c, i) => `<div class="f"><label for="scL${i}">${esc(c)}</label><textarea id="scL${i}" data-cat="${esc(c)}" rows="4">${esc((chk[c] || []).join('\n'))}</textarea></div>`).join('')}
    <div class="row"><button class="p">Save scanner settings</button><button type="button" class="ghost" data-act="stScanPurge">Delete scans older than ${esc(set.keepDays)} days</button><span class="mut sm" id="scUse"></span></div></form>`;
}
document.addEventListener('submit', async ev => {
  if (!ev.target || ev.target.id !== 'scSetF' || !isAdmin()) return; ev.preventDefault();
  const chk = {}; ev.target.querySelectorAll('textarea[data-cat]').forEach(t => chk[t.dataset.cat] = t.value.split('\n').map(x => x.trim()).filter(Boolean).slice(0, 25));
  await Store.set('settings/scan', { dayPages: Math.max(5, Math.min(500, +$('#scDay').value || 60)), keepDays: Math.max(30, Math.min(3650, +$('#scKeep').value || 365)), chk }); toast('Scanner settings saved');
});
document.addEventListener('click', async ev => {
  const b = ev.target.closest('[data-act="stScanPurge"]'); if (!b || !isAdmin()) return;
  const cut = addDays(todayISO(), -scanSet().keepDays), old = (await allDocs('scan')).filter(r => (r.data.date || '') < cut);
  if (!old.length) return toast('No scans older than ' + scanSet().keepDays + ' days');
  if (!confirm(`Delete ${old.length} scanned document(s) from before ${fmtD(cut)} for good? Download any you need first.`)) return;
  const st = await scanStore(); for (const r of old) { for (const p of r.data.pages || []) { try { st && await st.del(p.id); } catch (e) {} } await Store.del('scan/' + r.id); } toast(old.length + ' old scans deleted');
});
{ const _setupSc = VIEWS.setup; VIEWS.setup = () => { const h = _setupSc(); if (!isAdmin()) return h;
  setTimeout(async () => { const el = $('#scUse'); if (!el || AUTH) return; try { const a = window.claude && claude.use ? await claude.use('assets') : null; if (!a) return; const r = await a.list(); const u = r.usage || {}; const mb = (u.bytes || u.usedBytes || (r.assets || []).reduce((n, x) => n + (x.sizeBytes || 0), 0)) / 1048576; el.textContent = `Files stored: ${(r.assets || []).length}, ${mb.toFixed(1)} MB`; } catch (e) {} }, 300);
  return h + scanSetupCard(); }; }
/* ---------- Trip file per flight: the agent owns it while the flight is live (scans, rescans), delivers it, the supervisor reviews ----------
   tripfile/{date}-{fkey}: status open → delivered → returned (back to the agent, with comment or warning) → delivered … → completed */
const tfBy = () => isStaff() ? SESSION.name : isAdmin() ? 'Admin' : (me() || SESSION.name); // staff never see the admins' names
const TF_NOTE = ['Document not received / not provided', 'Could not scan (occurrence on the flight)', 'Document late from airline or crew', 'Document wrong or incomplete at source', 'System or device problem', 'Other'];
const TF_ST = { open: ['am', 'With agent'], delivered: ['b', 'Waiting for supervisor review'], returned: ['bad', 'Returned to agent'], completed: ['ok', 'Checked and completed'] };
const tfId = k => `${S.date}-${String(k).replace(/[^A-Za-z0-9+_-]/g, '')}`;
const tfOf = k => (S.trips || []).find(t => t.fkey === k) || null;
const tfScans = k => (S.scans || []).filter(s => s.fkey === k).sort((a, b) => String(a.at).localeCompare(String(b.at)));
const tfOwner = (k, sh, func) => { const a = ((S.alloc[func + sh] || {}).assign || {})[k] || []; const o = a.find(x => x.role !== 'Shadow') || a[0]; return o ? o.id : ''; };
async function tfTouch(k, sh, func, flt, act, note, patch = {}, extra = {}) {
  const cur = tfOf(k), { _id, ...r } = cur || {}, owner = r.owner || tfOwner(k, sh, func) || (isStaff() ? SESSION.prn : '');
  const rec = { ...r, date: r.date || S.date, month: r.month || month(), shift: sh, func, fkey: k, flt, owner, ownerName: r.ownerName || (owner ? (sn(owner) || owner) : ''), status: r.status || 'open', log: [...(r.log || []), { at: nowStamp(), by: tfBy(), role: SESSION.role, act, note, ...extra }], ...patch };
  if (rec.status === 'returned' && act === 'scan') rec.status = 'open';
  await Store.set('tripfile/' + (_id || tfId(k)), rec); return rec;
}
const tfChip = t => t ? `<span class="tag ${TF_ST[t.status][0]}">${esc(TF_ST[t.status][1])}</span>` : '<span class="tag">Not started</span>';
/* agent page */
function tfMine(f, sh, func) {
  if (!isStaff()) return '';
  const t = tfOf(f.k), sc = tfScans(f.k), req = sc.filter(s => s.req && !s.req.done), last = t && (t.log || []).slice().reverse().find(l => l.act === 'return' || l.act === 'warn' || l.act === 'comment');
  if (!t && !sc.length) return '';
  return `<div class="sm" style="margin-top:4px">Trip file: ${tfChip(t)} · ${sc.length} document(s)${sc.some(s => s.chk && s.chk.missing.length) ? ' · <span class="warnt">fields missing</span>' : ''}</div>
    ${req.map(s => `<div class="sm warnt">↻ Rescan ${esc(s.cat)}: ${esc(s.req.note)} (${esc(s.req.by)}) <button class="sm linkb" data-act="stTfRescan" data-id="${esc(s._id)}" data-k="${esc(f.k)}" data-sh="${sh}" data-flt="${esc(f.flt)}">Rescan</button></div>`).join('')}
    ${t ? (t.log || []).filter(l => l.act === 'note').slice(-2).map(l => `<div class="sm mut">✎ You noted: ${esc(l.cat)}${l.doc ? ' · ' + esc(l.doc) : ''}: ${esc(l.note)}</div>`).join('') : ''}
    ${last && t.status !== 'completed' ? `<div class="sm ${last.act === 'warn' ? 'warnt' : ''}">${last.act === 'warn' ? '⚠ Warning' : '💬'} from ${esc(last.by)}: ${esc(last.note)}</div>` : ''}`;
}
function tfBtn(f, sh, func) {
  if (!isStaff() || !f.x && !f.k) return '';
  const t = tfOf(f.k), open = !t || t.status === 'open' || t.status === 'returned', n = tfScans(f.k).length;
  const note = `<button class="sm ghost" data-act="stTfNote" data-k="${esc(f.k)}" data-sh="${sh}" data-flt="${esc(f.flt)}" title="Tell your supervisor in writing: a document not provided, an occurrence, anything else">✎ Note to supervisor</button>`;
  return (open ? `<button class="sm ghost" data-act="stTfScan" data-k="${esc(f.k)}" data-sh="${sh}" data-flt="${esc(f.flt)}">📷 Scan</button>${n ? `<button class="sm p" data-act="stTfDeliver" data-k="${esc(f.k)}" data-sh="${sh}" data-flt="${esc(f.flt)}">Deliver trip file</button>` : ''}`
    : `<button class="sm ghost" data-act="stTfOpen" data-k="${esc(f.k)}">Trip file</button>`) + note;
}
/* trip file dialog (agent and supervisor) */
function tfDlg(k) {
  const t = tfOf(k), sc = tfScans(k), sup = isSupv(), flt = t ? t.flt : (sc[0] || {}).flt || k;
  const acts = !t ? '' : sup && t.status === 'delivered' ? `<button type="button" class="ghost" data-tf="return">Return with comment</button><button type="button" class="ghost" data-tf="warn" style="color:var(--red)">Return with warning</button><button type="button" class="p" data-tf="done">Check and complete</button>`
    : sup && (t.status === 'open' || t.status === 'returned') ? '<button type="button" class="ghost" data-tf="comment">Comment to agent</button>'
    : sup && t.status === 'completed' && isAdmin() ? '<button type="button" class="ghost" data-tf="reopen">Reopen</button>' : '';
  openDlg(`<h3 style="margin:0">Trip file · ${esc(flt)}</h3><p class="sm" style="margin:4px 0">${tfChip(t)}${t && t.ownerName ? ' · agent ' + esc(t.ownerName) : ''}</p>
    ${sc.length ? sc.map(s => `<div class="ev"><div style="flex:1"><b>${esc(s.cat)}</b> <span class="mut sm">${s.pages.length} page(s) · ${esc(s.by)} · ${esc(s.at)}</span>${s.chk && s.chk.missing.length ? ` <span class="tag bad">${s.chk.missing.length} missing</span>` : s.chk ? ' <span class="tag ok">fields ticked</span>' : ''}${s.req && !s.req.done ? ` <span class="tag am">rescan requested</span>` : ''}</div><button type="button" class="sm ghost" data-tfv="${esc(s._id)}">Open</button></div>`).join('') : '<p class="mut">No documents yet.</p>'}
    ${t && (t.log || []).some(l => l.act === 'note') ? `<h4 style="margin:10px 0 4px">Agent notes</h4>${t.log.filter(l => l.act === 'note').map(l => `<div class="ev"><div class="sm"><b>${esc(l.cat)}</b>${l.doc ? ' · ' + esc(l.doc) : ''}<br>${esc(l.note)}<div class="by">${esc(l.by)} · ${esc(l.at)}</div></div></div>`).join('')}` : ''}
    ${t && (t.log || []).length ? `<details style="margin-top:8px"><summary class="sm">History (${t.log.length})</summary>${t.log.map(l => `<div class="sm">${esc(l.at)} · ${esc(l.by)} · ${esc(l.note || l.act)}</div>`).join('')}</details>` : ''}
    <div class="row" style="justify-content:flex-end;flex-wrap:wrap;margin-top:10px"><button type="button" class="ghost" id="dCancel">Close</button>${acts}</div>`, async () => {});
  const d = $('#dlg');
  d.querySelectorAll('[data-tfv]').forEach(b => b.onclick = () => { d.close(); setTimeout(() => scanView(b.dataset.tfv), 50); });
  d.querySelectorAll('[data-tf]').forEach(b => b.onclick = () => { const a = b.dataset.tf; d.close();
    if (a === 'done') return tfTouch(k, t.shift, t.func, t.flt, 'done', 'Checked and completed', { status: 'completed', revBy: tfBy(), revAt: nowStamp() }).then(() => toast('Trip file completed'));
    if (a === 'reopen') return tfTouch(k, t.shift, t.func, t.flt, 'reopen', 'Reopened by admin', { status: 'delivered' });
    setTimeout(() => fDlg({ return: 'Return to agent', warn: 'Return with warning', comment: 'Comment to agent' }[a] + ' · ' + t.flt, [{ k: 'note', label: a === 'warn' ? 'Warning: what was wrong' : 'Comment', req: 1, type: 'textarea', ph: 'e.g. NOTOC captain signature missing, rescan page 2' }], async v => {
      if (v.note.length < 5) throw new Error('Write a short comment');
      await tfTouch(k, t.shift, t.func, t.flt, a, v.note, a === 'comment' ? {} : { status: 'returned' });
      if (a === 'warn' && t.owner) await Store.set('issue/' + uid(), { date: t.date, month: t.month, shift: t.shift, func: t.func, k, flt: t.flt, staff: [t.owner], type: 'docWarn', mins: '', comment: v.note, action: 'Trip file returned with warning', by: me() || SESSION.name, at: nowStamp() });
      toast(a === 'comment' ? 'Comment sent' : 'Returned to the agent');
    }, { ok: 'Send' }), 50); });
}
document.addEventListener('click', async ev => {
  const b = ev.target.closest('[data-act^="stTf"]'); if (!b) return; const a = b.dataset.act, k = b.dataset.k, sh = b.dataset.sh || S.shift, func = SESSION.func || S.func;
  if (a === 'stTfScan') return scanOpen({ fkey: k, flt: b.dataset.flt, sh, func });
  if (a === 'stTfRescan') { const s = (S.scans || []).find(x => x._id === b.dataset.id); return scanOpen({ fkey: k, flt: b.dataset.flt, sh, func, cat: s && s.cat, replaces: b.dataset.id }); }
  if (a === 'stTfOpen') return tfDlg(k);
  if (a === 'stTfNote') return fDlg('Note to supervisor · ' + b.dataset.flt, [{ k: 'cat', label: 'Reason', type: 'select', opts: TF_NOTE }, { k: 'doc', label: 'Document concerned', type: 'select', opts: [['', '(none / general)'], ...SCAN_CAT] }, { k: 'note', label: 'What happened', req: 1, type: 'textarea', ph: 'e.g. NOTOC not given by ramp, captain left without signing; informed duty supervisor 14:20' }], async v => {
    if (v.note.length < 10) throw new Error('Write what happened (at least 10 characters)');
    const t0 = tfOf(k); await tfTouch(k, sh, func, b.dataset.flt, 'note', v.note, { notes: ((t0 && t0.notes) || 0) + 1 }, { cat: v.cat, doc: v.doc || '' });
    toast('Note sent to your supervisor');
  }, { ok: 'Send' });
  if (a === 'stTfDeliver') { const sc = tfScans(k), miss = sc.filter(s => s.chk && s.chk.missing.length).length, req = sc.filter(s => s.req && !s.req.done).length;
    if (req) return toast(`${req} rescan request(s) still open: rescan first`);
    openDlg(`<h3 style="margin:0">Deliver trip file · ${esc(b.dataset.flt)}?</h3><p class="sm">${sc.length} document(s)${miss ? `, <b class="warnt">${miss} with missing fields</b>` : ''}. After delivering you can't add or delete documents unless your supervisor returns the file.</p><div class="row" style="justify-content:flex-end"><button type="button" class="ghost" id="dCancel">Not yet</button><button class="p">Deliver to supervisor</button></div>`,
      async () => { await tfTouch(k, sh, func, b.dataset.flt, 'deliver', 'Delivered for review', { status: 'delivered', delAt: nowStamp() }); toast('Delivered to your supervisor'); }); }
  if (a === 'stTfSup') return tfDlg(k);
});
/* supervisor: trip files of this shift on My shift (inside the scanned documents card) */
function tfSupBlock() {
  if (!isSupv()) return '';
  const T = (S.trips || []).filter(t => t.shift === S.shift && t.func === S.func).sort((a, b) => ['delivered', 'returned', 'open', 'completed'].indexOf(a.status) - ['delivered', 'returned', 'open', 'completed'].indexOf(b.status) || String(a.flt).localeCompare(String(b.flt)));
  if (!T.length) return '';
  const w = T.filter(t => t.status === 'delivered').length;
  return `<h3 style="margin:8px 0 4px">Agents' trip files <small class="mut">${T.length}${w ? ` · <b class="warnt">${w} to review</b>` : ''}</small></h3>${T.map(t => `<div class="ev"><div style="flex:1"><b>${esc(t.flt)}</b> · ${esc(t.ownerName || '-')} ${tfChip(t)} <span class="mut sm">${tfScans(t.fkey).length} document(s)</span>${t.notes ? ` <span class="tag am">✎ ${t.notes} agent note${t.notes > 1 ? 's' : ''}</span>` : ''}</div><button class="sm ${t.status === 'delivered' ? 'p' : 'ghost'}" data-act="stTfSup" data-k="${esc(t.fkey)}">${t.status === 'delivered' ? 'Review' : 'Open'}</button></div>`).join('')}`;
}
{ const _sc = scanCard; scanCard = function () { const h = _sc(); const tb = tfSupBlock(); return tb ? h.replace('<p class="mut sm" style="margin:6px 0 0">Supervisors and admins only.', tb + '<p class="mut sm" style="margin:6px 0 0">Supervisors and admins only.') : h; }; }
{ const _subTf = subscribe; subscribe = function () { _subTf(); Store.watchQuery('tripfile', 'date', S.date, d => { S.trips = d; if (view === 'shift' || view === 'me') render(); }); }; }

/* ---------- Agent-to-agent handover of a live flight (trip file) ----------
   t.next / t.nextName: who the supervisor planned to take over.  t.ho[]: handover messages
   { id, from, fromName, to, toName, at, done, pend, given[], givenTxt, left[], leftTxt, st: pending|accepted|queried, ans, ansAt } */
const tfStaffList = (func, not) => staffOf(func).map(s => s.id).filter((v, i, a) => v && v !== not && a.indexOf(v) === i && !String(v).startsWith('X-')).map(id => [id, sn(id) || id]).sort((a, b) => String(a[1]).localeCompare(String(b[1])));
const tfHoOpen = t => t && (t.ho || []).find(h => h.st === 'pending');
const tfMineOwn = t => !t || !t.owner || t.owner === SESSION.prn;
function tfHoHtml(h) {
  const L = (a, txt) => [...(a || []), ...(txt ? [txt] : [])];
  return `<div class="ev" style="display:block"><b>${esc(h.fromName)} → ${esc(h.toName)}</b> <span class="tag ${h.st === 'accepted' ? 'ok' : h.st === 'queried' ? 'bad' : 'am'}">${h.st === 'accepted' ? 'Taken over' : h.st === 'queried' ? 'Queried' : 'Waiting for confirmation'}</span> <span class="mut sm">${esc(h.at)}</span>
    <div class="sm"><b>Completed:</b> ${esc(h.done || '-')}</div><div class="sm"><b>Pending:</b> ${esc(h.pend || '-')}</div>
    <div class="sm"><b>Documents handed over:</b> ${esc(L(h.given, h.givenTxt).join(' · ') || '-')}</div><div class="sm"><b>Remaining documents:</b> ${esc(L(h.left, h.leftTxt).join(' · ') || '-')}</div>
    ${h.ans ? `<div class="sm ${h.st === 'queried' ? 'warnt' : 'okline'}"><b>${esc(h.toName)}:</b> ${esc(h.ans)} <span class="mut">${esc(h.ansAt || '')}</span></div>` : ''}</div>`;
}
async function tfSave(t, patch, act, note) { const { _id, ...r } = t; const rec = { ...r, ...patch, log: [...(r.log || []), { at: nowStamp(), by: tfBy(), role: SESSION.role, act, note }] }; await Store.set('tripfile/' + _id, rec); return rec; }
/* agent: hand over */
function tfHoDlg(k, sh, func, flt) {
  const t = tfOf(k), sc = tfScans(k), have = [...new Set(sc.map(s => s.cat))], left = SCAN_CAT.filter(c => !have.includes(c) && !['Audit evidence', 'Handover / log', 'Other', 'Delay evidence'].includes(c));
  const ppl = tfStaffList(func, SESSION.prn), def = t && t.next;
  openDlg(`<h3 style="margin:0">Hand over ${esc(flt)}</h3><p class="sm mut" style="margin:4px 0">The other agent confirms before the flight becomes theirs. Your supervisor sees this message.</p>
    <div class="fg1"><div class="f"><label for="hoTo">Taken over by</label><select id="hoTo" required><option value="">Choose the agent</option>${ppl.map(([id, n]) => `<option value="${esc(id)}" ${id === def ? 'selected' : ''}>${esc(n)}${id === def ? ' (planned by supervisor)' : ''}</option>`).join('')}</select></div>
    <div class="f"><label for="hoDone">Completed tasks</label><textarea id="hoDone" required placeholder="e.g. LDM/CPM sent, final loadsheet signed by captain, MVT AD sent"></textarea></div>
    <div class="f"><label for="hoPend">Pending tasks</label><textarea id="hoPend" required placeholder="e.g. LMC for 2 late pax, send MVT after doors closed"></textarea></div>
    <div class="f"><label>Documents handed over</label>${have.map((c, i) => `<label class="ck"><input type="checkbox" id="hoG${i}" value="${esc(c)}" checked> ${esc(c)}</label>`).join('') || '<p class="sm mut">No documents scanned yet.</p>'}<input id="hoGt" placeholder="Others handed over by hand (optional)"></div>
    <div class="f"><label>Remaining documents</label>${left.map((c, i) => `<label class="ck"><input type="checkbox" id="hoL${i}" value="${esc(c)}"> ${esc(c)}</label>`).join('')}<input id="hoLt" placeholder="Other documents still to come (optional)"></div></div>
    <div class="row" style="justify-content:flex-end"><button type="button" class="ghost" id="dCancel">Cancel</button><button class="p">Send handover</button></div>`, async () => {
    const to = $('#hoTo').value, done = $('#hoDone').value.trim(), pend = $('#hoPend').value.trim();
    if (!to) throw new Error('Choose who takes over'); if (done.length < 3 || pend.length < 2) throw new Error('Fill in completed and pending tasks (write "none" if nothing is pending)');
    const pick = p => [...document.querySelectorAll(`#dlg input[id^="${p}"][type=checkbox]`)].filter(x => x.checked).map(x => x.value);
    const h = { id: uid(), from: SESSION.prn, fromName: SESSION.name, to, toName: sn(to) || to, at: nowStamp(), done, pend, given: pick('hoG'), givenTxt: $('#hoGt').value.trim(), left: pick('hoL'), leftTxt: $('#hoLt').value.trim(), st: 'pending' };
    const cur = t || await tfTouch(k, sh, func, flt, 'open', 'Trip file opened'), t2 = tfOf(k) || { ...cur, _id: tfId(k) };
    await tfSave(t2, { ho: [...(t2.ho || []), h] }, 'handover', `Handover to ${h.toName}`); toast('Handover sent to ' + h.toName);
  });
}
/* receiving agent: confirm or query */
function tfHoAnsDlg(k) {
  const t = tfOf(k), h = tfHoOpen(t); if (!h) return;
  openDlg(`<h3 style="margin:0">Handover · ${esc(t.flt)}</h3>${tfHoHtml(h)}
    <div class="fg1"><div class="f"><label for="hoAns">Your confirmation of what is pending (or what is unclear)</label><textarea id="hoAns" placeholder="e.g. Received FLIR and loadsheet; will send LMC and MVT"></textarea></div></div>
    <div class="row" style="justify-content:flex-end;flex-wrap:wrap"><button type="button" class="ghost" id="dCancel">Later</button><button type="button" class="ghost" id="hoQ" style="color:var(--red)">Query, don't take over yet</button><button class="p">Confirm and take over</button></div>`, async () => {
    const ans = $('#hoAns').value.trim(); if (ans.length < 3) throw new Error('Confirm the pending items in a few words');
    await tfSave(t, { ho: t.ho.map(x => x.id === h.id ? { ...x, st: 'accepted', ans, ansAt: nowStamp() } : x), owner: h.to, ownerName: h.toName, next: '', nextName: '' }, 'takeover', `${h.toName} took over: ${ans}`); toast('The flight is now yours');
  });
  $('#hoQ').onclick = async () => { const ans = $('#hoAns').value.trim(); if (ans.length < 5) return toast('Write what is unclear first');
    await tfSave(t, { ho: t.ho.map(x => x.id === h.id ? { ...x, st: 'queried', ans, ansAt: nowStamp() } : x) }, 'hoquery', `${h.toName} queried the handover: ${ans}`); $('#dlg').close(); toast('Query sent back'); };
}
/* hooks into the agent page */
{ const _tm = tfMine; tfMine = function (f, sh, func) {
  if (!isStaff()) return ''; const t = tfOf(f.k); let x = _tm(f, sh, func);
  if (t && t.owner && t.owner !== SESSION.prn) return `<div class="sm mut" style="margin-top:4px">Trip file: handed over to ${esc(t.ownerName)}</div>`;
  const h = tfHoOpen(t), q = t && (t.ho || []).slice().reverse().find(z => z.st === 'queried' && z.from === SESSION.prn);
  if (h) x += `<div class="sm am" style="margin-top:2px">⇄ Handover to ${esc(h.toName)} waiting for confirmation</div>`;
  else if (q && !(t.ho || []).some(z => z.st === 'accepted' && z.at > q.at)) x += `<div class="sm warnt">⇄ ${esc(q.toName)} queried your handover: ${esc(q.ans)}</div>`;
  if (t && t.next && !h) x += `<div class="sm">Supervisor plan: ${esc(t.nextName)} takes over this flight</div>`;
  return x; }; }
{ const _tb = tfBtn; tfBtn = function (f, sh, func) {
  if (!isStaff()) return ''; const t = tfOf(f.k);
  if (t && t.owner && t.owner !== SESSION.prn) return `<button class="sm ghost" data-act="stTfOpen" data-k="${esc(f.k)}">Trip file</button>`;
  const live = !t || t.status === 'open' || t.status === 'returned';
  return _tb(f, sh, func) + (live && !tfHoOpen(t) ? `<button class="sm ghost" data-act="stTfHo" data-k="${esc(f.k)}" data-sh="${sh}" data-flt="${esc(f.flt)}">⇄ Hand over</button>` : ''); }; }
/* flights handed over to me that are not in my allocation */
function tfToMe() {
  if (!isStaff()) return '';
  const mine = (S.trips || []).filter(t => tfHoOpen(t) && tfHoOpen(t).to === SESSION.prn || t.owner === SESSION.prn && !myDay(SESSION.prn, t.func).some(d => d.fl.some(f => f.k === t.fkey)));
  if (!mine.length) return '';
  return `<div class="card"><h2>Flights handed over to you <small>${mine.length}</small></h2>${mine.map(t => { const h = tfHoOpen(t), f = { k: t.fkey, flt: t.flt };
    return `<div class="ev" style="align-items:flex-start"><div style="flex:1"><b>${esc(t.flt)}</b> ${tfChip(t)}${h && h.to === SESSION.prn ? `<div class="sm am">⇄ From ${esc(h.fromName)} · waiting for you to confirm</div>` : tfMine(f, t.shift, t.func)}</div>
      <div class="row" style="gap:6px;flex-wrap:wrap">${h && h.to === SESSION.prn ? `<button class="sm p" data-act="stTfHoAns" data-k="${esc(t.fkey)}">Read and confirm</button>` : tfBtn(f, t.shift, t.func)}</div></div>`; }).join('')}</div>`;
}
{ const _vm = vMe; vMe = function () { const h = _vm(), c = tfToMe(); return c ? h.replace('<div class="card"><h2>My requests', c + '<div class="card"><h2>My requests') : h; }; }
document.addEventListener('click', ev => {
  const b = ev.target.closest('[data-act="stTfHo"],[data-act="stTfHoAns"],[data-act="stTfNext"]'); if (!b) return; const k = b.dataset.k;
  if (b.dataset.act === 'stTfHo') return tfHoDlg(k, b.dataset.sh || S.shift, SESSION.func || S.func, b.dataset.flt);
  if (b.dataset.act === 'stTfHoAns') return tfHoAnsDlg(k);
  if (b.dataset.act === 'stTfNext') { const t = tfOf(k); $('#dlg').close(); setTimeout(() => fDlg('Who takes over ' + t.flt + '?', [{ k: 'to', label: 'Agent to take over', type: 'select', opts: [['', '(nobody planned)'], ...tfStaffList(t.func, t.owner)], val: t.next }], async v => {
    await tfSave(t, { next: v.to, nextName: v.to ? (sn(v.to) || v.to) : '' }, 'plan', v.to ? `Takeover planned: ${sn(v.to) || v.to}` : 'Takeover plan cleared'); toast(v.to ? 'Takeover planned' : 'Cleared'); }, { ok: 'Save' }), 50); }
});
/* supervisor: handovers inside the trip file + plan takeover + list tags */
{ const _td = tfDlg; tfDlg = function (k) {
  _td(k); const t = tfOf(k); if (!t) return; const d = $('#dlg'), row = d.querySelector('.row:last-child');
  if ((t.ho || []).length) row.insertAdjacentHTML('beforebegin', `<h4 style="margin:10px 0 4px">Handovers between agents</h4>${t.ho.map(tfHoHtml).join('')}`);
  if (t.next) row.insertAdjacentHTML('beforebegin', `<p class="sm">Planned takeover: <b>${esc(t.nextName)}</b></p>`);
  if (isSupv() && t.status !== 'completed') { row.insertAdjacentHTML('afterbegin', `<button type="button" class="ghost" data-act="stTfNext" data-k="${esc(k)}">${t.next ? 'Change takeover' : 'Plan takeover'}</button>`); }
}; }
{ const _sb = tfSupBlock; tfSupBlock = function () { let h = _sb(); (S.trips || []).forEach(t => { const p = tfHoOpen(t), q = (t.ho || []).slice(-1)[0];
  const tag = p ? `<span class="tag am">⇄ to ${esc(p.toName)}, not confirmed</span>` : q && q.st === 'queried' ? `<span class="tag bad">⇄ handover queried</span>` : t.next ? `<span class="tag">→ ${esc(t.nextName)} planned</span>` : '';
  if (tag) h = h.replace(`data-act="stTfSup" data-k="${esc(t.fkey)}"`, `data-act="stTfSup" data-k="${esc(t.fkey)}" data-x="1"`).replace(new RegExp(`(<b>${esc(t.flt).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}</b> · [^<]*)`), `$1 ${tag}`); }); return h; }; }
/* ---------- Ramp and Basement: hidden admin-only tabs while they are being built ----------
   Questionnaire answers recorded by the admin: fsurvey/{id} { fn: 'RAMP'|'BSMT', name, prn, shift, date, a: { q1..q17, ticks[] }, by, at } */
const FN_DRAFT = {
  RAMP: { name: 'Ramp', area: 'areas, gates or stands', unit: 'flight or stand', ticks: ['Staff attendance, absence, late, sick on duty', 'Overtime and who stayed from the previous shift', 'Team and staff allocation per flight or per stand', 'Flight times: on-block, off-block, first/last bag, door close', 'Delays caused by Ramp, with codes and minutes', 'GSE / equipment issued, unserviceable, damaged', 'Vehicles and keys handed over', 'Radios and devices handed over', 'Aircraft or GSE damage, incidents, near misses', 'Safety checks (FOD walk, chocks and cones, briefing)', 'Airline complaints or remarks', 'Loading problems (wrong position, offload, hold mismatch with LC)', 'Handover notes and pending items'] },
  BSMT: { name: 'Basement', area: 'make-up areas, belts, chutes or carousels', unit: 'belt or flight', ticks: ['Staff attendance, absence, late, sick on duty', 'Overtime and who stayed from the previous shift', 'Staff allocation per belt, chute or flight', 'Make-up open and close times per flight', 'Bag counts per flight (loaded, rush, offloaded, short-shipped)', 'Mishandled or left-behind bags, with tag numbers', 'Transfer bags and connections missed', 'ULDs and carts used, damaged or missing', 'Belt or BHS faults and downtime, with the call to maintenance', 'Security or screening holds, unattended bags', 'Delays caused by baggage, with codes and minutes', 'Airline complaints or remarks', 'Handover notes and pending items'] }
};
const FN_Q = fn => { const d = FN_DRAFT[fn]; return [
  ['Your shift today', [`Which ${d.area} do you cover in one shift?`, 'How many staff, teams and leads report to you (normal / peak)?', 'Who do you take over from and hand over to (role)?']],
  ['What you record each shift now', ['Where do you record it (paper, Excel, WhatsApp, email, other system)? Other items?', 'Which of these take you the most time?', 'Which are asked for later (by whom, how often) and hard to find?', 'Forms or sheets collected (names)']],
  ['Handover', ['What must the next supervisor know at handover?', `Do staff hand a ${d.unit} over mid-task? What goes wrong?`, 'Should staff confirm their allocation and log their own tasks (phase 2), or only the supervisor?']],
  ['Reports and review', ['Which reports do you send (shift/day/month) and to whom?', 'What do you want on one screen at the start of your shift?', 'What figures do you want to review weekly or monthly?', 'Which items need a manager\'s approval today?']],
  ['What you want from the system', ['The three things that would save the most time', 'Anything NOT wanted in the system, or that must stay private?', 'Work PC, phone or both on shift? SGS network on them?', 'Other comments']]]; };
const FN_DOC = 'https://claude.ai/artifact/MmAGrtthpfSEmiQCiJgk3S';
let fnSurvey = null;
function vFnDraft(fn) {
  if (!isAdmin()) return `<div class="card"><p class="mut">This page is not available yet.</p></div>`;
  if (!fnSurvey) { fnSurvey = []; Store.watchQuery('fsurvey', 'kind', 'fsurvey', d => { fnSurvey = d; if (view === 'ramp' || view === 'basement') render(); }); }
  const d = FN_DRAFT[fn], rows = (fnSurvey || []).filter(r => r.fn === fn).sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const cnt = {}; rows.forEach(r => (r.a.ticks || []).forEach(t => cnt[t] = (cnt[t] || 0) + 1));
  return `<section class="hero"><div><p>FAL Ramp department · draft</p><h1>${esc(d.name)}</h1><p class="sm">Hidden: only admins see this tab until it is built and switched on for the ${esc(d.name)} supervisors.</p></div></section>
  <div class="card"><h2>1 · Questionnaire<span class="r"><a class="sm" href="${FN_DOC}" target="_blank" rel="noopener">Open the printable questionnaire</a></span></h2>
    <p class="sm">Each ${esc(d.name)} supervisor answers Part ${fn === 'RAMP' ? 'A' : 'B'}. Record their answers here so they are kept with the system and counted below.</p>
    <button class="sm p" data-act="fnAns" data-fn="${fn}">Record a supervisor's answers</button></div>
  <div class="card"><h2>2 · What they record today <small>${rows.length} answer${rows.length === 1 ? '' : 's'}</small></h2>
    ${rows.length ? d.ticks.map(t => `<div class="ev"><div style="flex:1">${esc(t)}</div><b>${cnt[t] || 0} / ${rows.length}</b></div>`).join('') : '<p class="mut">No answers recorded yet.</p>'}</div>
  <div class="card"><h2>3 · Answers</h2>${rows.map(r => `<details class="ev" style="display:block"><summary><b>${esc(r.name)}</b> ${esc(r.prn || '')} · shift ${esc(r.shift || '-')} · ${esc(fmtD(r.date))}</summary>
    ${FN_Q(fn).map(([h, qs], gi) => `<h4 style="margin:8px 0 2px">${esc(h)}</h4>${qs.map((q, qi) => (r.a['q' + gi + '_' + qi] ? `<div class="sm"><b>${esc(q)}</b><br>${esc(r.a['q' + gi + '_' + qi])}</div>` : '')).join('')}${gi === 1 && (r.a.ticks || []).length ? `<div class="sm">Records: ${esc(r.a.ticks.join(' · '))}</div>` : ''}`).join('')}
    <div class="by">Recorded by ${esc(r.by)} · ${esc(r.at)}</div><button class="sm ghost" data-act="fnAns" data-fn="${fn}" data-id="${esc(r._id)}">Edit</button></details>`).join('') || '<p class="mut">Nothing yet.</p>'}</div>
  <div class="card"><h2>4 · To build after the review</h2><p class="sm mut">Entries, checklists, handover and reports for ${esc(d.name)} will be designed from these answers, the same way as LC and FIC (shift record, team, events, attendance and OT, handover, reports). Nothing here is shown to other supervisors yet.</p></div>`;
}
VIEWS.ramp = () => vFnDraft('RAMP'); VIEWS.basement = () => vFnDraft('BSMT');
function fnAnsDlg(fn, id) {
  const d = FN_DRAFT[fn], r = id ? (fnSurvey || []).find(x => x._id === id) : null, a = (r && r.a) || {};
  openDlg(`<h3 style="margin:0">${esc(d.name)} questionnaire · answers</h3><div class="fg1">
    <div class="f"><label for="fnN">Supervisor name</label><input id="fnN" required value="${esc(r ? r.name : '')}"></div>
    <div class="f"><label for="fnP">PRN</label><input id="fnP" value="${esc(r ? r.prn : '')}" placeholder="8 digits"></div>
    <div class="f"><label for="fnS">Usual shift</label><select id="fnS">${['', 'A', 'B', 'C'].map(s => `<option ${r && r.shift === s ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
    ${FN_Q(fn).map(([h, qs], gi) => `<h4 style="margin:10px 0 0">${esc(h)}</h4>${gi === 1 ? `<div class="f"><label>Tick what they record today</label>${d.ticks.map((t, i) => `<label class="ck"><input type="checkbox" class="fnT" value="${esc(t)}" ${(a.ticks || []).includes(t) ? 'checked' : ''}> ${esc(t)}</label>`).join('')}</div>` : ''}${qs.map((q, qi) => `<div class="f"><label for="fnq${gi}_${qi}">${esc(q)}</label><textarea id="fnq${gi}_${qi}" rows="2">${esc(a['q' + gi + '_' + qi] || '')}</textarea></div>`).join('')}`).join('')}
  </div><div class="row" style="justify-content:flex-end"><button type="button" class="ghost" id="dCancel">Cancel</button><button class="p">Save answers</button></div>`, async () => {
    const name = $('#fnN').value.trim(); if (!name) throw new Error('Write the supervisor name');
    const prn = $('#fnP').value.trim(); if (prn && !/^\d{8}$/.test(prn)) throw new Error('PRN is 8 digits');
    const A = { ticks: [...document.querySelectorAll('#dlg .fnT')].filter(x => x.checked).map(x => x.value) };
    document.querySelectorAll('#dlg textarea[id^="fnq"]').forEach(t => { if (t.value.trim()) A[t.id.slice(2)] = t.value.trim(); });
    await Store.set('fsurvey/' + (id || uid()), { kind: 'fsurvey', fn, name, prn, shift: $('#fnS').value, date: r ? r.date : S.date, a: A, by: me() || SESSION.name, at: nowStamp() });
    toast('Answers saved');
  });
}
document.addEventListener('click', ev => { const b = ev.target.closest('[data-act="fnAns"]'); if (b && isAdmin()) fnAnsDlg(b.dataset.fn, b.dataset.id); });
/* nav links: admins only */
(() => { const nav = $('#nav'); if (!nav || $('#navRamp')) return; nav.insertAdjacentHTML('beforeend', '<a href="#ramp" id="navRamp" hidden title="Being built: admins only">Ramp · draft</a><a href="#basement" id="navBsmt" hidden title="Being built: admins only">Basement · draft</a>'); })();
for (const k of Object.keys(VIEWS)) { const f0 = VIEWS[k]; VIEWS[k] = () => { ['#navRamp', '#navBsmt'].forEach(q => { const e = $(q); if (e) e.hidden = !isAdmin(); }); return f0(); }; }
/* ---------- DFS re-upload never erases supervisor work ----------
   A new DFS file is merged into the one already loaded for that date:
   - a flight the supervisor added by hand stays;
   - a flight that is allocated (or has a status) but is missing from the new file stays, marked "not in latest DFS";
   - an allocated flight whose STD changed keeps its STD (so its allocation, logs and trip file stay linked) and gets the new time as ETD;
   - ETDs entered by supervisors stay; flights the supervisor removed stay removed. */
async function dfsLinked(date) {
  const L = new Set(), add = (a, plusOnly) => { if (!a) return; for (const k of [...Object.keys(a.assign || {}).filter(k => (a.assign[k] || []).length), ...Object.keys(a.fst || {})]) { if (plusOnly) { if (k.endsWith('+')) L.add(k.slice(0, -1)); } else L.add(k); } };
  const pd = addDays(date, -1), jobs = [];
  for (const f of FL) { for (const sh of SH_ORDER) jobs.push(Store.getOnce(`alloc/${date}-${f}-${sh}`).then(a => add(a, false))); jobs.push(Store.getOnce(`alloc/${pd}-${f}-C`).then(a => add(a, true))); }
  await Promise.all(jobs); return L;
}
async function dfsMerge(date, old, nw) {
  const sum = { manual: 0, kept: 0, retimed: 0, etd: 0 };
  if (!old) return { flights: nw.flights, arr: nw.arr || [], removed: [], sum };
  const linked = await dfsLinked(date), removed = new Set(old.removed || []);
  const id = f => `${f.al}${f.no}${f.arr ? 'A' : ''}${f.d ? '+' : ''}`;
  const one = (O = [], N = []) => {
    const oBy = {}; O.forEach(o => { (oBy[id(o)] = oBy[id(o)] || []).push(o); });
    const used = new Set(), out = [];
    N.forEach(f => { const c = (oBy[id(f)] || []).filter(o => !used.has(o)), o = c.find(x => x.std === f.std) || c[0];
      if (!o) { out.push(f); return; } used.add(o);
      if (o.std !== f.std && linked.has(fKey(o))) { out.push({ ...f, std: o.std, d: o.d || 0, etd: f.std, rt: 1 }); sum.retimed++; return; }
      if (o.std === f.std && o.etd != null) { out.push({ ...f, etd: o.etd }); sum.etd++; return; }
      out.push(f); });
    O.forEach(o => { if (used.has(o)) return; if (o.man) { out.push(o); sum.manual++; } else if (linked.has(fKey(o))) { out.push({ ...o, nf: 1 }); sum.kept++; } });
    return out.filter(f => !removed.has(fKey(f))).sort(fSort);
  };
  return { flights: one(old.flights, nw.flights), arr: one(old.arr || [], nw.arr || []), removed: [...removed], sum };
}
const dfsSumTxt = s => { const p = []; if (s.manual) p.push(`${s.manual} flight(s) added by a supervisor`); if (s.kept) p.push(`${s.kept} allocated flight(s) not in the new file (marked "not in latest DFS")`); if (s.retimed) p.push(`${s.retimed} allocated flight(s) with a new STD (kept with the new time as ETD)`); if (s.etd) p.push(`${s.etd} ETD(s) entered by supervisors`); return p.length ? `<p class="okline sm"><b>Kept from the loaded DFS:</b> ${p.join(' · ')}.</p>` : ''; };

/* LC supervisor alert: allocated flights that the latest DFS dropped or retimed */
function dfsAlert() {
  if (!SESSION || isStaff() || S.func !== 'LC') return '';
  const sh = S.shift, al = allocOf(sh, 'LC'), fst = al.fst || {};
  const L = shiftFlights(sh).filter(f => (f.nf || f.rt) && !f.task && !/CANX|XXLD|DIV|DONE/.test(fst[fKey(f)] || '') && (al.assign[fKey(f)] || []).length && !(al.dfsAck || {})[fKey(f) + (f.nf ? 'nf' : 'rt')]);
  if (!L.length) return '';
  return `<div class="banner" style="border-left:4px solid var(--red)"><b>Update the allocation: ${L.length} allocated flight${L.length > 1 ? 's' : ''} changed in the latest DFS.</b>${L.map(f => { const k = fKey(f), who = (al.assign[k] || []).map(a => sn(a.id)).join(', ');
    return `<div class="row" style="gap:6px;margin-top:6px;align-items:center;flex-wrap:wrap"><span style="flex:1"><b>${esc(f.al + f.no)}</b> ${hhmm(f.std)} · ${f.nf ? 'not in the latest DFS (deleted or cancelled?)' : `new time ${hhmm(f.etd)}${f.moved ? ' · now outside this shift' : ''}`} · allocated to ${esc(who)}</span>${f.nf ? `<button class="sm p" data-act="dfsCanx" data-k="${esc(k)}">Set CANX and free the staff</button>` : ''}<button class="sm ghost" data-act="dfsAck" data-k="${esc(k)}" data-t="${f.nf ? 'nf' : 'rt'}">Checked, keep as is</button></div>`; }).join('')}</div>`;
}
document.addEventListener('click', ev => { const b = ev.target.closest('[data-act="dfsCanx"],[data-act="dfsAck"]'); if (!b) return; const al = structuredClone(allocOf(S.shift, 'LC')), k = b.dataset.k;
  if (b.dataset.act === 'dfsCanx') { al.fst = { ...(al.fst || {}), [k]: 'CANX' }; toast('Set to CANX: the staff are free for other flights'); }
  else { al.dfsAck = { ...(al.dfsAck || {}), [k + b.dataset.t]: me() || SESSION.name }; }
  saveAlloc(al); render(); });
for (const v of ['shift', 'flights']) { const f0 = VIEWS[v]; VIEWS[v] = () => { const h = f0(), a = dfsAlert(); return a ? a + h : h; }; }
/* ---------- delay to the next day or later (23DEC) ----------
   ETD within the night shift of the STD date: the flight just moves (etdD = days after STD).
   Later than that: a copy goes into that day's DFS (man:1, dlyFrom) so that day's supervisors can allocate it;
   the original stays on its own day marked DLY with the new date. Clearing the delay removes the copy. */
const DLY_DAYS = [0, 1, 2, 3];
const etdMin = e => Math.floor(e / 100) * 60 + e % 100;
async function dlyCopyDel(c) {
  if (!c || !c.date) return; const d = await Store.getOnce0('dfs/' + c.date); if (!d) return;
  const { _id, ...r } = d; await Store.set('dfs/' + c.date, { ...r, flights: (r.flights || []).filter(x => fKey(x) !== c.key), at: nowStamp() });
}
async function dlySet(k, etd, off) {
  if (!S.dfs) throw new Error('No DFS for this day'); const d = structuredClone(S.dfs), fl = d.flights.find(x => fKey(x) === k); if (!fl) throw new Error('Flight not found in this day\'s DFS');
  const old = fl.etdCopy; delete fl.etdCopy;
  if (etd == null) { delete fl.etd; delete fl.etdD; }
  else {
    fl.etd = etd; fl.etdD = off;
    const t = off * 1440 + etdMin(etd);
    if (off > 0 && t > shSpan('C')[1]) {
      const date = addDays(S.date, off), { etd: _e, etdD: _d, ...base } = fl, cp = { ...base, std: etd, d: 0, man: 1, dlyFrom: { date: S.date, std: fl.std, key: k } };
      const ex = await Store.getOnce0('dfs/' + date), { _id, ...r } = ex || { date, flights: [], arr: [] };
      await Store.set('dfs/' + date, { ...r, date, flights: [...(r.flights || []).filter(x => fKey(x) !== fKey(cp) && !(x.dlyFrom && x.dlyFrom.key === k && x.dlyFrom.date === S.date)), cp], at: nowStamp() });
      fl.etdCopy = { date, key: fKey(cp) };
    }
  }
  if (old && !(fl.etdCopy && fl.etdCopy.date === old.date && fl.etdCopy.key === old.key)) await dlyCopyDel(old);
  const { _id, ...r } = d; await Store.set('dfs/' + S.date, { ...r, at: nowStamp() });
  return fl.etdCopy;
}
/* ---------- report as a real PDF (23DEC): A4 pages, breaks between rows and before headings ---------- */
async function docPdf(srcEl, file, title) {
  const [h2c, J] = await Promise.all([
    loadLib('html2canvas.min.js', 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js', 'html2canvas', 'Could not load the PDF maker'),
    loadLib('jspdf.umd.min.js', 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js', 'jspdf', 'Could not load the PDF maker')]);
  const W = 794, box = document.createElement('div');
  box.className = 'paper'; box.style.cssText = `position:fixed;left:-12000px;top:0;width:${W}px;background:#fff;padding:0;margin:0;box-shadow:none;border:0;max-height:none;overflow:visible`;
  if (typeof DOCS !== 'undefined' && DOCS.CSS) { const st = document.createElement('style'); st.textContent = DOCS.CSS; box.appendChild(st); }
  const el = srcEl.cloneNode(true); el.style.maxWidth = 'none'; el.style.margin = '0'; box.appendChild(el); document.body.appendChild(box);
  try {
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    const top0 = el.getBoundingClientRect().top, H = el.scrollHeight;
    const cuts = new Set([H]);
    el.querySelectorAll('tr, p, .meta, .box, .al, li, img, table, div').forEach(n => { const r = n.getBoundingClientRect(); if (r.height) cuts.add(Math.round(r.bottom - top0)); });
    el.querySelectorAll('h1, h2, h3, h4, thead').forEach(n => { const r = n.getBoundingClientRect(); cuts.add(Math.round(r.top - top0) - 1); });
    const forced = [...el.querySelectorAll('.pbreak')].map(n => Math.round(n.getBoundingClientRect().top - top0)).filter(v => v > 5 && v < H - 5).sort((a, b) => a - b);
    const safe = [...cuts].filter(y => y > 0 && y <= H).sort((a, b) => a - b);
    const mm = 10, pw = 210 - 2 * mm, ph = 297 - 2 * mm, pageH = Math.floor(W * ph / pw), sc = 2;
    const cv = await h2c(el, { scale: sc, backgroundColor: '#ffffff', useCORS: true, windowWidth: W, width: W, height: H });
    const pdf = new J.jsPDF({ unit: 'mm', format: 'a4', compress: true }); pdf.setProperties({ title: title || file });
    let y = 0, n = 0;
    while (y < H - 2) {
      let end = Math.min(H, y + pageH);
      { const fb = forced.find(v => v > y + 5 && v <= end); if (fb) end = fb; }
      if (end < H && !forced.includes(end)) { const c = safe.filter(v => v > y + pageH * 0.45 && v <= y + pageH); if (c.length) end = c[c.length - 1]; }
      const sl = document.createElement('canvas'); sl.width = cv.width; sl.height = Math.ceil((end - y) * sc);
      const g = sl.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, sl.width, sl.height); g.drawImage(cv, 0, Math.floor(y * sc), cv.width, sl.height, 0, 0, sl.width, sl.height);
      if (n++) pdf.addPage();
      pdf.addImage(sl.toDataURL('image/jpeg', 0.92), 'JPEG', mm, mm, pw, (end - y) * pw / W);
      pdf.setFontSize(8); pdf.setTextColor(120); pdf.text(`${title || ''}  ·  page ${n}`, 105, 292, { align: 'center' });
      y = end;
    }
    return pdf.output('blob');
  } finally { box.remove(); }
}
/* FIC aircraft repositions: repo/{id} = { date, month, shift, flt, reg, from, to, how, time, inf (information received from), note, by, at }.
   Parking stands: settings/stands.list (grows when a new stand is typed) */
const utcNow = () => { const d = new Date(); return String(d.getUTCHours()).padStart(2, '0') + String(d.getUTCMinutes()).padStart(2, '0'); };
const REPO_HOW = ['Tow', 'Taxi'];
const REPO_INF = ['Apron control', 'Airline station manager', 'Airline OCC', 'TRC duty manager', 'Ramp supervisor', 'Maintenance / engineering', 'Airport operations'];
const reposFor = sh => (S.repos || []).filter(r => !sh || r.shift === sh).sort((a, b) => SH_ORDER.indexOf(a.shift) - SH_ORDER.indexOf(b.shift) || String(a.time || '').localeCompare(String(b.time || '')));
const standList = () => [...new Set([...((S.stands && S.stands.list) || []), ...(S.repos || []).flatMap(r => [r.from, r.to])].filter(Boolean).map(x => String(x).toUpperCase()))].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
const repoFlights = () => [...new Set([...((S.dfs && S.dfs.flights) || []), ...((S.dfs && S.dfs.arr) || []).map(x => ({ ...x, arr: 1 })), ...((S.dfsN && S.dfsN.flights) || [])].map(x => fName(x).replace(/ ARR$/, '')))].sort();
function repoBody(sh) {
  const rs = reposFor(sh);
  return `${rs.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Time</th><th>Flight / aircraft</th><th>Old parking</th><th>New parking</th><th>Info received from</th><th></th></tr></thead><tbody>${rs.map(r => `<tr><td>${esc(r.time || '-')}</td><td><b>${r.flt ? esc(r.flt) : '<span class="tag">A/C only</span>'}</b>${r.reg ? ` <span class="mut sm">${esc(r.reg)}</span>` : ''} <span class="tag">${esc(r.how || '')}</span></td><td>${esc(r.from)}</td><td><b>${esc(r.to)}</b></td><td>${esc(r.inf || '-')}${r.note ? `<div class="sm">${esc(r.note)}</div>` : ''}<div class="by">✎ ${stamp(r)}${r.edBy ? ` · edited by ${esc(r.edBy)}${r.edAt ? ' · ' + esc(r.edAt) : ''}` : ''}</div></td><td><button class="sm ghost" data-act="repo" data-id="${esc(r._id)}">Edit</button></td></tr>`).join('')}</tbody></table></div>` : '<p class="mut">No repositions this shift.</p>'}
    <p class="mut sm" style="margin:6px 0 0">Pick the flight (or type the registration), the old and new parking, and who gave you the information. Parking stands you type are added to the list.</p>`;
}
function repoDlg(id) {
  const r = id ? (S.repos || []).find(x => x._id === id) : null, st = standList();
  const fields = [
    { k: 'kind', label: 'What is moved', type: 'select', val: (r && r.acOnly) || (r && !r.flt && r.reg) ? 'ac' : 'fl', opts: [['fl', 'A flight (with flight number)'], ['ac', 'Aircraft only (registration, no flight)']] },
    { k: 'flt', label: 'Flight', val: r && r.flt, list: repoFlights(), ph: 'e.g. QR1189' },
    { k: 'reg', label: 'Aircraft registration (optional)', val: r && r.reg, list: [...new Set((S.repos || []).map(x => x.reg).filter(Boolean))], ph: 'e.g. A7-BAB' },
    { k: 'from', label: 'Old parking', req: 1, val: r && r.from, list: st, ph: 'e.g. 52' },
    { k: 'to', label: 'New parking', req: 1, val: r && r.to, list: st, ph: 'e.g. 47' },
    { k: 'how', label: 'Tow or taxi', type: 'select', opts: REPO_HOW, val: (r && r.how) || 'Tow' },
    { k: 'time', label: 'Time (UTC)', val: (r && r.time) || utcNow(), ph: 'hhmm' },
    { k: 'inf', label: 'Information received from', req: 1, val: r && r.inf, list: [...dmOn(S.shift).map(x => 'TRC DM ' + x.st.name), ...REPO_INF], ph: 'name / unit' },
    { k: 'note', label: 'Remarks', type: 'textarea', val: r && r.note },
    byField(r && r.by)];
  fDlg(r ? 'Edit reposition' : 'Add aircraft reposition', fields, async v => {
    const ac = v.kind === 'ac'; delete v.kind; v.acOnly = ac ? 1 : 0; if (ac) v.flt = '';
    if (ac && !v.reg.trim()) throw new Error('enter the aircraft registration');
    v.flt = v.flt.toUpperCase().replace(/\s+/g, ''); v.reg = v.reg.toUpperCase(); v.from = v.from.toUpperCase(); v.to = v.to.toUpperCase(); v.time = v.time.replace(':', '');
    if (!v.flt && !v.reg) throw new Error('enter the flight or the aircraft registration');
    if (v.from === v.to) throw new Error('old and new parking are the same');
    if (v.time && !/^([01]\d|2[0-3])[0-5]\d$/.test(v.time)) throw new Error('time must be hhmm, e.g. 0935');
    setMe(v.by);
    const doc = r ? { ...r, ...v, by: r.by, at: r.at, edBy: v.by, edAt: nowStamp() } : { date: S.date, month: month(), shift: S.shift, func: 'FIC', ...v, at: nowStamp() };
    delete doc._id; await Store.set('repo/' + (r ? r._id : uid()), doc);
    const known = (S.stands && S.stands.list) || [], add = [v.from, v.to].filter(x => x && !known.includes(x));
    if (add.length) await Store.set('settings/stands', { list: [...known, ...add] });
    toast(r ? 'Reposition updated' : 'Reposition saved');
  }, { del: r ? async () => { await Store.del('repo/' + r._id); toast('Reposition removed'); } : null, delLbl: 'Remove reposition' });
  const k = $('#x-kind'), fw = $('#x-flt') && $('#x-flt').closest('.f'), rl = $('label[for=x-reg]');
  const sync = () => { const ac = k.value === 'ac'; if (fw) fw.style.display = ac ? 'none' : ''; if (rl) rl.textContent = ac ? 'Aircraft registration' : 'Aircraft registration (optional)'; };
  if (k) { k.addEventListener('change', sync); sync(); }
}
/* ---------- LC ULD / basement baggage plan per flight (23DEC) ----------
   uld/{date}-{fkey} = { kind:'uld', date, month, fkey, flt, al, std, dest, ac,
     plan: { lines:[{n,type,cat,note}], booked, note, by, at, edBy?, edAt? },      LC plan (from the onward-connection summary)
     fin:  { park, belt, first, last, ulds:[{rel,type,no,bags,zam,pcs,cat}], note, staff, by, at, edBy?, edAt? },  basement final
     com:  [{ t, by, at }] }
   settings/uld = { cats: { '*': [...], QR: [...] }, types: [...] }. Basement sign-in comes later (switch in Setup, off). */
const ULD_DEF = { types: ['QKE', 'AKE', 'AKH', 'PMC', 'PLA', 'PLT', 'TRY', 'T (trolley)', 'BULK'],
  cats: { '*': ['BY', 'BF', 'BMC', 'BTL', 'BTQ', 'BTP', 'ZAM', 'MIX', 'RUSH', 'CREW'], QR: ['BY', 'BF', 'BMC', 'BTL', 'BTQ', 'BTP', 'ZAM', 'MIX', 'RUSH', 'CREW'] } };
const uldSet = () => { const s = S.uldSet || {}; return { types: (s.types && s.types.length) ? s.types : ULD_DEF.types, cats: { ...ULD_DEF.cats, ...(s.cats || {}) }, basement: !!s.basement }; };
const uldCats = al => { const c = uldSet().cats; return c[al] || c['*'] || []; };
const uldKey = fk => S.date + '-' + fk;
const uldOf = fk => (S.ulds || []).find(u => u._id === uldKey(fk));
const uldFlights = () => ((S.dfs && S.dfs.flights) || []).filter(x => !x.task && !x.grp && !x.arr).slice().sort((a, b) => (a.d || 0) - (b.d || 0) || a.std - b.std);
const uldWho = () => SESSION ? (isAdmin() ? 'Admin' : SESSION.name) : (me() || '-');
const uldPlanN = u => ((u && u.plan && u.plan.lines) || []).reduce((n, l) => n + (+l.n || 0), 0);
const uldFinN = u => ((u && u.fin && u.fin.ulds) || []).length;
function uldCheck(u) { /* plan vs final per category: [{cat, plan, fin}] where they differ */
  if (!u || !u.plan || !u.fin) return null;
  const m = {}; (u.plan.lines || []).forEach(l => { const k = (l.cat || '-').toUpperCase(); (m[k] = m[k] || { cat: k, plan: 0, fin: 0 }).plan += (+l.n || 0); });
  (u.fin.ulds || []).forEach(x => { const k = (x.cat || '-').toUpperCase(); (m[k] = m[k] || { cat: k, plan: 0, fin: 0 }).fin += 1; });
  return Object.values(m).filter(r => r.plan !== r.fin);
}
const uldPcs = u => ((u && u.fin && u.fin.ulds) || []).reduce((a, x) => ({ bags: a.bags + (+x.bags || 0), zam: a.zam + (+x.zam || 0), pcs: a.pcs + (+x.pcs || 0) }), { bags: 0, zam: 0, pcs: 0 });
function vUld() {
  if (isStaff()) return '<div class="card"><p class="mut">Not available.</p></div>';
  const fl = uldFlights(), al = S.uldAl || '', als = [...new Set(fl.map(x => x.al))].sort();
  const rows = fl.filter(x => !al || x.al === al);
  const tr = rows.map(x => { const k = fKey(x), u = uldOf(k), ck = uldCheck(u), pn = uldPlanN(u), fn = uldFinN(u), nc = ((u && u.com) || []).length, sc = (S.scans || []).filter(s => s.fkey === k && s.cat === 'ULD final sheet').length;
    return `<tr><td>${hhmm(x.std)}${x.d ? ' +1' : ''}</td><td><b>${esc(fName(x))}</b> <span class="mut sm">${esc(x.dest || '')}</span></td>
      <td>${u && u.plan ? `<span class="tag ok">${pn} ULD</span> <span class="mut sm">${esc(u.plan.by || '')}</span>` : '<span class="tag am">no plan</span>'}</td>
      <td>${u && u.fin ? `<span class="tag ok">${fn} ULD · ${uldPcs(u).pcs} pcs</span>` : '<span class="mut sm">waiting</span>'}${sc ? ` <span class="tag">📷 ${sc}</span>` : ''}</td>
      <td>${ck == null ? '<span class="mut sm">-</span>' : ck.length ? `<span class="tag bad" title="${esc(ck.map(r => `${r.cat}: plan ${r.plan} / final ${r.fin}`).join(' · '))}">✗ ${esc(ck.map(r => `${r.cat} ${r.plan}→${r.fin}`).join(', '))}</span>` : '<span class="tag ok">✓ matches</span>'}</td>
      <td style="white-space:nowrap"><button class="sm ${u && u.plan ? 'ghost' : 'p'}" data-act="uldPlan" data-k="${esc(k)}">Plan</button> <button class="sm ghost" data-act="uldFin" data-k="${esc(k)}">Final</button> <button class="sm ghost" data-act="uldCom" data-k="${esc(k)}" title="Notes or issues">💬${nc ? ' ' + nc : ''}</button> <button class="sm ghost" data-act="uldPdf" data-k="${esc(k)}" ${u ? '' : 'disabled'} title="Download this flight as PDF">PDF</button></td></tr>`; }).join('');
  const done = rows.filter(x => { const u = uldOf(fKey(x)); return u && u.plan; }).length;
  return `<section class="hero"><div><p>Load Control · ${esc(dLabel(S.date))}</p><h1>ULD / basement baggage plans</h1><p class="sm">LC enters the ULD plan per flight. The basement final (ULD numbers, pieces, Zamzam, times) is entered from the final sheet, with a photo of the signed sheet if you want. ${uldSet().basement ? 'Basement access is on.' : 'Basement sign-in comes later; for now supervisors and admins enter the final.'}</p></div></section>
  <div class="card"><h2>Flights <small>${done} of ${rows.length} with a plan</small><span class="r"><select data-act="uldAl" aria-label="Airline" style="width:auto;min-height:36px"><option value="">All airlines</option>${als.map(a => `<option ${a === al ? 'selected' : ''}>${esc(a)}</option>`).join('')}</select> <button class="sm ghost" data-act="uldXlsx">Download all · Excel</button> <button class="sm p" data-act="uldAllPdf">Download all · PDF</button></span></h2>
    ${rows.length ? `<div class="scroll"><table class="stack"><thead><tr><th>STD</th><th>Flight</th><th>LC plan</th><th>Basement final</th><th>Plan vs final</th><th></th></tr></thead><tbody>${tr}</tbody></table></div>` : '<p class="mut">No departures in the DFS for this date yet.</p>'}
    <p class="mut sm" style="margin:8px 0 0">"Download all" takes every flight with a plan or final for this date${al ? ' and airline ' + esc(al) : ''}. Categories and ULD types are set per airline in Setup › ULD plans.</p></div>`;
}
/* dialog with repeating lines */
function uldRowsDlg(title, pre, head, cols, rows, onSave) {
  const row = (r = {}) => `<tr>${cols.map(c => `<td><input data-c="${c.k}" value="${esc(r[c.k] == null ? '' : r[c.k])}" ${c.list ? `list="ul-${c.k}"` : ''} ${c.ph ? `placeholder="${esc(c.ph)}"` : ''} inputmode="${c.num ? 'numeric' : 'text'}" style="min-height:36px;padding:4px 6px;font-size:14px;width:${c.w || 80}px" aria-label="${esc(c.label)}"></td>`).join('')}<td><button type="button" class="sm ghost" data-rm aria-label="Remove line">×</button></td></tr>`;
  openDlg(`<h3 style="margin:0">${esc(title)}</h3>${pre || ''}${head.length ? `<div class="grid g2" style="margin:6px 0">${head.map(h => `<div class="f"><label for="uh-${h.k}">${esc(h.label)}</label><input id="uh-${h.k}" value="${esc(h.val || '')}" ${h.ph ? `placeholder="${esc(h.ph)}"` : ''}></div>`).join('')}</div>` : ''}
    ${cols.filter(c => c.list).map(c => `<datalist id="ul-${c.k}">${c.list.map(v => `<option value="${esc(v)}">`).join('')}</datalist>`).join('')}
    <div class="scroll" style="max-height:46vh"><table class="stack"><thead><tr>${cols.map(c => `<th>${esc(c.label)}</th>`).join('')}<th></th></tr></thead><tbody id="ulRows">${(rows.length ? rows : [{}]).map(row).join('')}</tbody></table></div>
    <button type="button" class="sm ghost" id="ulAdd" style="margin-top:6px">+ Add line</button>
    <div class="f" style="margin-top:8px"><label for="uh-note">Remarks</label><textarea id="uh-note" style="min-height:50px">${esc((head.note) || '')}</textarea></div>
    <div class="row" style="justify-content:flex-end"><button type="button" class="ghost" id="dCancel">Cancel</button><button class="p">Save</button></div>`,
    () => { const out = [...document.querySelectorAll('#ulRows tr')].map(tr => Object.fromEntries(cols.map(c => { let v = tr.querySelector(`[data-c="${c.k}"]`).value.trim(); if (c.up) v = v.toUpperCase(); return [c.k, v]; }))).filter(r => cols.some(c => r[c.k] !== ''));
      return onSave(out, Object.fromEntries([...head.map(h => [h.k, $('#uh-' + h.k).value.trim()]), ['note', $('#uh-note').value.trim()]])); });
  $('#uh-note').value = head.noteVal || '';
  $('#ulAdd').onclick = () => { $('#ulRows').insertAdjacentHTML('beforeend', row()); const ins = $('#ulRows').lastElementChild.querySelector('input'); if (ins) ins.focus(); };
  $('#ulRows').onclick = ev => { const b = ev.target.closest('[data-rm]'); if (b) { const tr = b.closest('tr'); if ($('#ulRows').children.length > 1) tr.remove(); else tr.querySelectorAll('input').forEach(i => i.value = ''); } };
}
async function uldSave(fk, patch) {
  const x = uldFlights().find(f => fKey(f) === fk) || {}, u = uldOf(fk) || { kind: 'uld', date: S.date, month: month(), fkey: fk, flt: fName(x), al: x.al || '', std: x.std, dest: x.dest || '', ac: '' };
  const { _id, ...rest } = u; await Store.set('uld/' + uldKey(fk), { ...rest, ...patch });
}
function uldPlanDlg(fk) {
  const x = uldFlights().find(f => fKey(f) === fk) || {}, u = uldOf(fk), p = (u && u.plan) || {};
  const head = [{ k: 'booked', label: 'Booked / connections (optional)', val: p.booked, ph: 'e.g. 08/159 · conx 01/41' }, { k: 'ac', label: 'Aircraft type', val: (u && u.ac) || '', ph: 'e.g. B787' }];
  head.noteVal = p.note || '';
  uldRowsDlg(`LC ULD plan · ${fName(x)} · STD ${hhmm(x.std || 0)}`, `<p class="mut sm" style="margin:4px 0">One line per group, e.g. 3 × QKE → BY, or 1 × QKE → BMC with note "PEW QR600".</p>`, head,
    [{ k: 'n', label: 'No.', w: 50, num: 1, ph: '1' }, { k: 'type', label: 'ULD type', w: 90, list: uldSet().types, up: 1, ph: 'QKE' }, { k: 'cat', label: 'Category / destination', w: 110, list: uldCats(x.al), up: 1, ph: 'BY' }, { k: 'note', label: 'Note', w: 160, ph: 'MIX / PEW-QR600' }],
    p.lines || [], async (lines, h) => {
      lines.forEach(l => { if (l.n === '') l.n = '1'; if (!/^\d{1,2}$/.test(l.n)) throw new Error('No. must be a number'); if (!l.type || !l.cat) throw new Error('each line needs a ULD type and a category'); });
      if (!lines.length) throw new Error('add at least one line');
      const by = uldWho(), plan = { lines, booked: h.booked, note: h.note, by: p.by || by, at: p.at || nowStamp(), ...(p.by ? { edBy: by, edAt: nowStamp() } : {}) };
      await uldSave(fk, { plan, ac: h.ac || (u && u.ac) || '' }); toast('ULD plan saved');
    });
}
function uldFinDlg(fk) {
  const x = uldFlights().find(f => fKey(f) === fk) || {}, u = uldOf(fk), p = (u && u.fin) || {};
  const pre = u && u.plan ? `<div class="sm" style="margin:4px 0"><b>LC plan:</b> ${esc((u.plan.lines || []).map(l => `${l.n} ${l.type} ${l.cat}${l.note ? ' (' + l.note + ')' : ''}`).join(' · '))}</div>` : '<p class="sm warnt" style="margin:4px 0">No LC plan yet for this flight.</p>';
  const head = [{ k: 'park', label: 'Parking', val: p.park, ph: 'C5' }, { k: 'belt', label: 'Baggage belt', val: p.belt, ph: '34' }, { k: 'first', label: 'First pcs received', val: p.first, ph: '1020' }, { k: 'last', label: 'Last pcs received', val: p.last, ph: '1335' }, { k: 'staff', label: 'Basement staff / group leader', val: p.staff, ph: 'names or PRNs' }];
  head.noteVal = p.note || '';
  uldRowsDlg(`Basement final · ${fName(x)}`, pre, head,
    [{ k: 'rel', label: 'Released', w: 70, ph: '1325' }, { k: 'type', label: 'Type', w: 80, list: uldSet().types, up: 1, ph: 'QKE' }, { k: 'no', label: 'ULD no.', w: 90, up: 1, ph: '60732' }, { k: 'bags', label: 'Baggage', w: 64, num: 1 }, { k: 'zam', label: 'Zamzam', w: 64, num: 1 }, { k: 'pcs', label: 'Total pcs', w: 64, num: 1 }, { k: 'cat', label: 'Category', w: 90, list: uldCats(x.al), up: 1, ph: 'BY' }],
    p.ulds || [], async (ulds, h) => {
      ulds.forEach(r => { ['bags', 'zam', 'pcs'].forEach(k => { if (r[k] && !/^\d{1,4}$/.test(r[k])) throw new Error('pieces must be numbers'); }); if (!r.cat) throw new Error('each ULD needs a category'); if (!r.pcs && (r.bags || r.zam)) r.pcs = String((+r.bags || 0) + (+r.zam || 0)); });
      const by = uldWho(), fin = { ...h, ulds, by: p.by || by, at: p.at || nowStamp(), ...(p.by ? { edBy: by, edAt: nowStamp() } : {}) };
      await uldSave(fk, { fin }); toast('Basement final saved');
      const ck = uldCheck({ ...(u || {}), fin }); if (ck && ck.length) setTimeout(() => toast('Plan and final differ: ' + ck.map(r => `${r.cat} ${r.plan}→${r.fin}`).join(', ')), 1300);
    });
  if (typeof scanOpen === 'function' && canScan()) { const b = document.createElement('button'); b.type = 'button'; b.className = 'sm ghost'; b.textContent = '📷 Photo of the signed final sheet'; b.style.marginInlineStart = '6px'; b.onclick = () => { $('#dlg').close(); setTimeout(() => scanOpen({ cat: 'ULD final sheet', flt: fName(x), fkey: fk, func: 'LC' }), 50); }; $('#ulAdd').after(b); }
}
function uldComDlg(fk) {
  const x = uldFlights().find(f => fKey(f) === fk) || {}, u = uldOf(fk), com = (u && u.com) || [];
  fDlg(`Notes and issues · ${fName(x)}`, [{ k: 't', label: 'New note or issue', req: 1, type: 'textarea', ph: 'e.g. 1 QKE short-shipped, BMC moved to bulk' }], async v => {
    await uldSave(fk, { com: [...com, { t: v.t, by: uldWho(), at: nowStamp() }] }); toast('Note added'); },
  { pre: com.length ? `<div class="sm" style="margin:6px 0">${com.map(c => `<div class="ev"><div>${esc(c.t).replace(/\n/g, '<br>')}<div class="by">✎ ${esc(c.by)} · ${esc(c.at)}</div></div></div>`).join('')}</div>` : '<p class="mut sm">No notes yet.</p>', ok: 'Add note' });
}
const uldCtx = list => ({ date: S.date, logo: BRAND.logoColor, generated: nowStamp(), plans: list.map(u => ({ ...u, check: uldCheck(u), tot: uldPcs(u), scans: (S.scans || []).filter(s => s.fkey === u.fkey && s.cat === 'ULD final sheet').length })) });
const uldList = () => { const al = S.uldAl || '', ks = uldFlights().filter(x => !al || x.al === al).map(fKey); return (S.ulds || []).filter(u => ks.includes(u.fkey) && (u.plan || u.fin)).sort((a, b) => ks.indexOf(a.fkey) - ks.indexOf(b.fkey)); };
async function uldPdf(list, file) {
  if (!list.length) return toast('No plans for this date yet');
  const d = DOCS.uldReport(uldCtx(list)), el = document.createElement('div'); el.className = 'doc'; el.innerHTML = d.body;
  toast('Making the PDF…'); try { save((file || d.file) + '.pdf', await docPdf(el, d.file, d.title)); toast('PDF saved'); } catch (e) { toast('PDF failed: ' + (e.message || e)); }
}
function uldSetupCard() {
  const s = uldSet(), cats = s.cats;
  return `<form class="card" id="uldSetF"><h2>ULD plans <small>categories and ULD types</small></h2>
    <div class="f"><label for="uldTypes">ULD types (comma separated)</label><input id="uldTypes" value="${esc(s.types.join(', '))}"></div>
    <div class="f"><label for="uldCats">Categories per airline: one line each, "AIRLINE: CAT, CAT". "*" = any other airline</label><textarea id="uldCats" style="min-height:90px">${esc(Object.entries(cats).map(([a, l]) => `${a}: ${l.join(', ')}`).join('\n'))}</textarea></div>
    <p class="mut sm">Later: WCHR, AVI, batteries and other basement-to-aircraft items can be added as categories here. Basement sign-in stays off until it is built.</p>
    <div class="row"><button class="p">Save ULD settings</button></div></form>`;
}
const ULD_ON = false; // ULD plans tab hidden for now (set true to bring it back)
VIEWS.uld = () => vUld();
{ const _setUld = VIEWS.setup; VIEWS.setup = () => { const h = _setUld(); return isAdmin() && ULD_ON ? h + uldSetupCard() : h; }; }
{ const _subUld = subscribe; subscribe = function () { _subUld(); Store.watchQuery('uld', 'date', S.date, d => { S.ulds = d; if (view === 'uld') render(); }); Store.watchDoc('settings/uld', d => { S.uldSet = d || {}; }); }; }
{ const _dUld = draw; draw = function () { const n = $('#nav'); if (n && !$('#navU')) { const a = document.createElement('a'); a.href = '#uld'; a.id = 'navU'; a.textContent = 'ULD plans'; const t = $('#navT'); t ? t.after(a) : n.appendChild(a); } const u = $('#navU'); if (u) u.hidden = !ULD_ON || isStaff() || (S.func !== 'LC' && !isAdmin()); if (!ULD_ON && view === 'uld') view = 'shift'; return _dUld.apply(this, arguments); }; }
async function uldAct(a, b, t) {
  if (a === 'uldPlan') { uldPlanDlg(b.dataset.k); return true; }
  if (a === 'uldFin') { uldFinDlg(b.dataset.k); return true; }
  if (a === 'uldCom') { uldComDlg(b.dataset.k); return true; }
  if (a === 'uldPdf') { const u = uldOf(b.dataset.k); if (u) await uldPdf([u], `ULD_Plan_${u.flt}_${DOCS.dmy(S.date)}`); return true; }
  if (a === 'uldAllPdf') { await uldPdf(uldList()); return true; }
  if (a === 'uldXlsx') { const L = uldList(); if (!L.length) { toast('No plans for this date yet'); return true; } const d = DOCS.uldReport(uldCtx(L)), X = await loadXLSX(), wb = X.utils.book_new(); d.sheets.forEach(s => X.utils.book_append_sheet(wb, niceSheet(X, s.rows), s.name.slice(0, 31))); save(d.file + '.xlsx', new Blob([X.write(wb, { bookType: 'xlsx', type: 'array' })], { type: 'application/octet-stream' })); return true; }
  return false;
}
/* ---------- password boxes: show/hide eye + Caps Lock warning (every password field, sign-in included) ---------- */
AR['Show password'] = 'إظهار كلمة المرور'; AR['Hide password'] = 'إخفاء كلمة المرور'; AR['Caps Lock is on'] = 'زر الأحرف الكبيرة (Caps Lock) مفعّل';
function pwDecorate(root) {
  (root || document).querySelectorAll('input[type="password"]:not([data-pwx]), input[data-pwshown]:not([data-pwx])').forEach(inp => {
    inp.dataset.pwx = '1';
    const wrap = document.createElement('span'); wrap.className = 'pwwrap'; wrap.style.cssText = 'position:relative;display:block';
    inp.parentNode.insertBefore(wrap, inp); wrap.appendChild(inp); inp.style.paddingInlineEnd = '44px';
    const b = document.createElement('button'); b.type = 'button'; b.className = 'pweye'; b.setAttribute('aria-label', 'Show password'); b.title = 'Show password'; b.textContent = '👁';
    b.style.cssText = 'position:absolute;inset-inline-end:4px;top:50%;transform:translateY(-50%);min-height:36px;min-width:36px;border:0;background:none;font-size:18px;line-height:1;cursor:pointer;opacity:.7;padding:0';
    b.addEventListener('click', ev => { ev.preventDefault(); const show = inp.type === 'password'; inp.type = show ? 'text' : 'password'; if (show) inp.dataset.pwshown = '1'; else delete inp.dataset.pwshown; b.textContent = show ? '🙈' : '👁'; const l = show ? 'Hide password' : 'Show password'; b.setAttribute('aria-label', l); b.title = l; inp.focus(); });
    wrap.appendChild(b);
    const w = document.createElement('div'); w.className = 'capsw sm'; w.setAttribute('role', 'status'); w.hidden = true; w.textContent = '⇪ Caps Lock is on';
    w.style.cssText = 'color:#a15c00;font-weight:600;margin-top:4px';
    wrap.after(w);
    const chk = ev => { if (ev.getModifierState) w.hidden = !ev.getModifierState('CapsLock'); };
    inp.addEventListener('keydown', chk); inp.addEventListener('keyup', chk); inp.addEventListener('blur', () => { w.hidden = true; });
  });
}
new MutationObserver(() => pwDecorate()).observe(document.body, { childList: true, subtree: true });
pwDecorate();
/* daily supervisor quote (100 English, 100 Arabic), same quote for everyone on a given day; language = the one chosen at sign-in */
const QUOTES = { en: [["Safety is no accident.", ""], ["Take care of your people and they will take care of the operation.", ""], ["A good briefing is half the shift done.", ""], ["Lead by example: your team watches what you do more than what you say.", ""], ["Check twice, load once.", ""], ["Clear words prevent costly mistakes.", ""], ["Small details make big differences in aviation.", ""], ["The standard you walk past is the standard you accept.", "David Morrison"], ["Plans are nothing; planning is everything.", "Dwight D. Eisenhower"], ["Leadership is not about being in charge. It is about taking care of those in your charge.", "Simon Sinek"], ["Before you are a leader, success is all about growing yourself. When you become a leader, success is all about growing others.", "Jack Welch"], ["Management is doing things right; leadership is doing the right things.", "Peter Drucker"], ["What gets measured gets managed.", ""], ["If you fail to prepare, you are preparing to fail.", ""], ["Quality is never an accident; it is always the result of intelligent effort.", "John Ruskin"], ["Coming together is a beginning, staying together is progress, and working together is success.", "Henry Ford"], ["Alone we can do so little; together we can do so much.", "Helen Keller"], ["The secret of getting ahead is getting started.", ""], ["It always seems impossible until it is done.", "Nelson Mandela"], ["Well done is better than well said.", "Benjamin Franklin"], ["An ounce of prevention is worth a pound of cure.", "Benjamin Franklin"], ["Do what you can, with what you have, where you are.", "Theodore Roosevelt"], ["People do not care how much you know until they know how much you care.", ""], ["Listen first, then decide.", ""], ["A calm supervisor makes a calm shift.", ""], ["Respect is earned by fairness, not by rank.", ""], ["Praise in public, correct in private.", ""], ["Communication works for those who work at it.", "John Powell"], ["The single biggest problem in communication is the illusion that it has taken place.", ""], ["Time is the scarcest resource, and unless it is managed nothing else can be managed.", "Peter Drucker"], ["Efficiency is doing things right; effectiveness is doing the right things.", "Peter Drucker"], ["Excellence is not an act but a habit.", ""], ["Discipline is the bridge between goals and accomplishment.", "Jim Rohn"], ["Do the right thing even when no one is watching.", ""], ["Never let a small problem grow into a big one; fix it on your shift.", ""], ["Hand over the shift the way you wish to receive it.", ""], ["Every on-time departure is a team achievement.", ""], ["Trust your procedures; they were written from experience.", ""], ["When in doubt, stop and ask.", ""], ["A question asked on the ground is better than a problem found in the air.", ""], ["Good leaders make people feel strong and capable.", ""], ["The strength of the team is each member; the strength of each member is the team.", "Phil Jackson"], ["Talent wins games, but teamwork and intelligence win championships.", "Michael Jordan"], ["Leadership is the capacity to translate vision into reality.", "Warren Bennis"], ["Leaders are made, not born.", ""], ["Feedback is a gift; give it often and kindly.", ""], ["Be firm on standards and kind to people.", ""], ["Recognise good work the moment you see it.", ""], ["Focus on the problem, not on the person.", ""], ["A mistake reported is a lesson learned; a mistake hidden is an accident waiting.", ""], ["The way to get started is to quit talking and begin doing.", "Walt Disney"], ["Whatever you are, be a good one.", ""], ["Do not find fault, find a remedy.", "Henry Ford"], ["If everyone is moving forward together, then success takes care of itself.", "Henry Ford"], ["The price of greatness is responsibility.", "Winston Churchill"], ["Continuous effort, not strength or intelligence, is the key to unlocking our potential.", ""], ["Success is the sum of small efforts, repeated day in and day out.", "Robert Collier"], ["Patience and attention to detail keep aircraft and people safe.", ""], ["Make every handover clear, complete and written.", ""], ["A team that knows the plan can handle the unexpected.", ""], ["Keep calm and follow the checklist.", ""], ["Your attitude sets the temperature of the shift.", ""], ["Lead with clarity: who, what, by when.", ""], ["Delegate the task, keep the responsibility.", ""], ["Ask your team: what can I do to help you do your job better?", ""], ["The best leaders are the best listeners.", ""], ["Problems are opportunities to improve the process.", ""], ["Standards are the minimum, not the target.", ""], ["Punctuality is respect for the passenger, the airline and the team.", ""], ["Train hard, work easy.", ""], ["Knowledge shared is knowledge multiplied.", ""], ["Teach one new thing every shift.", ""], ["Good judgement comes from experience, and experience comes from learning.", ""], ["Be the supervisor you would like to work for.", ""], ["Fairness in allocation builds trust in the team.", ""], ["Encourage questions; silence is not always agreement.", ""], ["One clear instruction beats three rushed ones.", ""], ["Close every loop: confirm, record, follow up.", ""], ["Courtesy costs nothing and earns everything.", ""], ["Smooth operations are built before the first flight of the shift.", ""], ["Know your team's strengths and use them well.", ""], ["Integrity is the foundation of every report you sign.", ""], ["Accuracy first, then speed.", ""], ["A rested team is a safe team.", ""], ["Thank your team at the end of every shift.", ""], ["The quality of a shift is decided in its first ten minutes.", ""], ["Good communication is the best safety equipment.", ""], ["Lead the shift, do not let the shift lead you.", ""], ["Every loadsheet carries lives; treat it that way.", ""], ["Correct the process, coach the person.", ""], ["Stay curious, stay humble, keep learning.", ""], ["A supervisor's word must be reliable.", ""], ["Prepare for the peak before the peak arrives.", ""], ["Write it down: if it is not recorded, it did not happen.", ""], ["Celebrate the team, not only the result.", ""], ["Problems shared early are problems solved early.", ""], ["Your example today is your team's standard tomorrow.", ""], ["Pressure is a privilege; it means the work matters.", ""], ["Simplicity is the ultimate sophistication.", ""], ["Great things in business are never done by one person; they are done by a team.", "Steve Jobs"]],
  ar: [["السلامة أولاً، ثم الالتزام بالوقت.", ""], ["ابدأ مناوبتك بإحاطة واضحة لفريقك.", ""], ["الإحاطة الجيدة نصف نجاح المناوبة.", ""], ["كن قدوة لفريقك، فهم يتعلمون من أفعالك قبل كلامك.", ""], ["راجع الأرقام مرتين قبل اعتماد أي ورقة وزن وتوازن.", ""], ["التعليمات الواضحة تمنع الأخطاء.", ""], ["التفاصيل الصغيرة تصنع الفرق في عمل الطيران.", ""], ["لا تترك مشكلة صغيرة تكبر، عالجها في مناوبتك.", ""], ["سلّم المناوبة كما تحب أن تستلمها.", ""], ["كل رحلة تقلع في وقتها إنجاز للفريق كله.", ""], ["اتبع الإجراءات، فقد كُتبت من خبرة.", ""], ["إذا شككت في أمر فتوقف واسأل.", ""], ["سؤال قبل الإقلاع خير من مشكلة بعده.", ""], ["اشكر الموظف على العمل الجيد في وقته.", ""], ["امدح أمام الفريق، ووجّه على انفراد.", ""], ["ركّز على حل المشكلة لا على لوم الشخص.", ""], ["الخطأ الذي يُبلّغ عنه درس للجميع.", ""], ["اجعل كل تسليم واضحاً وكاملاً ومكتوباً.", ""], ["ما لم يُسجَّل في التقرير كأنه لم يحدث.", ""], ["وزّع المهام بعدل، فالعدل يبني الثقة.", ""], ["اعرف نقاط قوة كل موظف ووزّع المهام عليها.", ""], ["فوّض المهمة واحتفظ بالمسؤولية.", ""], ["استمع لفريقك قبل أن تتخذ القرار.", ""], ["المشرف الهادئ يصنع مناوبة هادئة.", ""], ["استعد لوقت الذروة قبل أن يبدأ.", ""], ["راجع توزيع الرحلات قبل بداية العمل.", ""], ["تأكد أن كل موظف يعرف رحلاته ومهامه.", ""], ["تابع الرحلات المتأخرة حتى إغلاقها.", ""], ["الرسائل الصحيحة في وقتها تحمي سمعة الشركة.", ""], ["الدقة أولاً ثم السرعة.", ""], ["الوقت في المطار لا يعود، فأحسن استغلاله.", ""], ["احترام الوقت احترام للمسافر وللناقل.", ""], ["الموظف المرتاح يعمل بأمان أكثر.", ""], ["تابع الحضور مبكراً لتسد النقص قبل وقوعه.", ""], ["لا تؤجل عمل المناوبة إلى المناوبة التالية.", ""], ["أغلق كل موضوع: تأكيد ثم تسجيل ثم متابعة.", ""], ["شجّع الأسئلة، فالصمت ليس دائماً فهماً.", ""], ["تعليمة واحدة واضحة خير من ثلاث متعجلة.", ""], ["علّم فريقك شيئاً جديداً في كل مناوبة.", ""], ["المعرفة تزيد عندما تشاركها مع فريقك.", ""], ["كن المشرف الذي تتمنى أن تعمل معه.", ""], ["كلمة المشرف يجب أن تكون موثوقة.", ""], ["الثقة تُكسب بالعدل لا بالمنصب.", ""], ["الالتزام بالمعايير هو الحد الأدنى لا الهدف.", ""], ["كل ورقة وزن وتوازن مسؤولية عن أرواح، فتعامل معها بجدية.", ""], ["صحّح الإجراء ووجّه الموظف.", ""], ["الفريق الذي يعرف الخطة يتعامل مع المفاجآت بثقة.", ""], ["حافظ على هدوئك واتبع قائمة التحقق.", ""], ["أسلوبك في الكلام يحدد أجواء المناوبة.", ""], ["قُد بوضوح: من يعمل، وماذا يعمل، ومتى.", ""], ["اسأل فريقك: كيف أساعدك لتؤدي عملك أفضل؟", ""], ["أفضل المشرفين أفضلهم استماعاً.", ""], ["كل مشكلة فرصة لتحسين طريقة العمل.", ""], ["التواصل الجيد من أهم أدوات السلامة.", ""], ["قُد المناوبة ولا تدعها تقودك.", ""], ["المشكلة التي تُطرح مبكراً تُحل مبكراً.", ""], ["ما تفعله اليوم يصبح معيار فريقك غداً.", ""], ["افعل الصواب حتى لو لم يرك أحد.", ""], ["الأمانة أساس كل تقرير توقّعه.", ""], ["اشكر فريقك في نهاية كل مناوبة.", ""], ["أول عشر دقائق تحدد مسار المناوبة.", ""], ["تحقق من الأجهزة والمركبات في بداية المناوبة.", ""], ["جهاز معطل لم يُبلّغ عنه قد يوقف رحلة.", ""], ["اكتب ملاحظات التسليم وكأن قارئها لا يعرف شيئاً.", ""], ["تأكد أن المناوبة التالية تعرف الرحلات المعلقة.", ""], ["لا تفترض، تأكّد.", ""], ["تابع كل تأخير حتى يُسجَّل سببه بدقة.", ""], ["التأخير المسجل بدقة يحمي الفريق والشركة.", ""], ["تعامل مع الضغط بخطة لا بانفعال.", ""], ["وزّع الضغط على الفريق ولا تحمّله لشخص واحد.", ""], ["لاحظ الموظف المرهق وأعطه فرصة للراحة.", ""], ["الموظف الجديد يحتاج متابعة لا انتقاداً.", ""], ["التدريب المستمر يقلل الأخطاء.", ""], ["اعرف تراخيص فريقك قبل أن توزع الرحلات.", ""], ["لا تكلف موظفاً برحلة لا يحمل رخصتها.", ""], ["احرص على تسليم المستندات كاملة لكل رحلة.", ""], ["راجع الأولويات كلما تغير الوضع.", ""], ["اتخذ القرار في وقته، فالتأخير قرار أيضاً.", ""], ["احترم كل زميل في المطار، فالعمل سلسلة واحدة.", ""], ["تعاون الأقسام يصنع رحلة ناجحة.", ""], ["بلّغ عن الملاحظة فوراً ولا تنتظر نهاية المناوبة.", ""], ["السلامة مسؤولية الجميع، لا مسؤولية قسم واحد.", ""], ["النظام في المكتب نظام في العمل.", ""], ["قلل الكلام في الذروة وزد الوضوح.", ""], ["كرر التعليمة المهمة وتأكد أنها فُهمت.", ""], ["تابع النتيجة، فالتعليمة وحدها لا تكفي.", ""], ["ابدأ بالأهم ثم المهم.", ""], ["لا تنتقد أمام الجميع، وجّه بهدوء.", ""], ["التقدير الصادق يرفع أداء الفريق.", ""], ["كن حازماً في المعايير ولطيفاً مع الناس.", ""], ["الانضباط في الوقت يبدأ من المشرف.", ""], ["راجع عملك قبل أن تسلّمه.", ""], ["الاستعداد الجيد يقلل المفاجآت.", ""], ["اجعل فريقك يعرف أنك موجود لدعمه.", ""], ["اعترف بالخطأ وصححه، فهذه قوة لا ضعف.", ""], ["تعلّم من كل مناوبة شيئاً تحسّن به التالية.", ""], ["تأكد أن كل موظف يعرف من يتواصل معه عند المشكلة.", ""], ["اختم مناوبتك بتسليم مرتب ونظيف.", ""], ["العمل الجماعي يصنع الإنجاز.", ""], ["مناوبة آمنة ومنضبطة هي أفضل نتيجة.", ""]] };
function dayQuote() {
  const ar = (() => { try { return localStorage.getItem('sgs-lang') === 'ar'; } catch (e) { return false; } })(), L = QUOTES[ar ? 'ar' : 'en'];
  const d = new Date(Date.now() + 3 * 36e5).toISOString().slice(0, 10), n = [...d].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  const [t, a] = L[n % L.length]; return { t, a, ar, lbl: ar ? 'حكمة اليوم' : 'Quote of the day' };
}
const quoteHtml = () => { const q = dayQuote(); return `<p class="dq" dir="${q.ar ? 'rtl' : 'ltr'}" lang="${q.ar ? 'ar' : 'en'}" data-noar="1"><b class="dql">${esc(q.lbl)}</b> “${esc(q.t)}”${q.a ? ` <span>— ${esc(q.a)}</span>` : ''}</p>`; };
/* UI polish (23DEC26 review): compact header chip on phones, grouped navigation (Admin menu on desktop,
   bottom bar + More on phones), one notice line instead of stacked banners, date shown as "Wed 23 Dec" */
const NAV_ADMIN = ['navE', 'navK', 'navL', 'navRamp', 'navBsmt'];
const NAV_MORE = ['#roster', '#training', '#setup', '#uld'];
let noticesOpen = false;
const shortDate = d => { try { return new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', timeZone: 'UTC' }); } catch (e) { return d; } };
function uiNav() {
  const nav = $('#nav'); if (!nav) return;
  if (!$('#navAdm')) nav.insertAdjacentHTML('beforeend', '<details id="navAdm" class="navmenu"><summary>Admin ▾</summary><div class="menu"></div></details><details id="navMore" class="navmenu"><summary>More ▾</summary><div class="menu"></div></details>');
  const adm = $('#navAdm'), am = adm.querySelector('.menu');
  NAV_ADMIN.forEach(id => { const a = document.getElementById(id); if (a && a.parentElement !== am) am.appendChild(a); });
  const admShown = [...am.children].filter(a => !a.hidden);
  adm.hidden = !admShown.length;
  adm.classList.toggle('cur', admShown.some(a => a.getAttribute('aria-current') === 'page'));
  const top = [...nav.querySelectorAll(':scope > a')];
  top.forEach(a => a.classList.toggle('p2', NAV_MORE.includes(a.getAttribute('href'))));
  const more = [...top.filter(a => a.classList.contains('p2') && !a.hidden), ...admShown];
  const mm = $('#navMore .menu');
  mm.innerHTML = more.map(a => `<a href="${esc(a.getAttribute('href'))}" aria-current="${esc(a.getAttribute('aria-current') || 'false')}">${esc(a.textContent)}</a>`).join('');
  $('#navMore').classList.toggle('cur', more.some(a => a.getAttribute('aria-current') === 'page'));
}
const setTopH = () => { const t = $('header .top'); if (t) document.documentElement.style.setProperty('--toph', t.offsetHeight + 'px'); };
addEventListener('resize', () => setTopH());
function uiHeader() {
  const top = $('header .top'), inp = $('#cDate'); if (!top || !inp) return;
  if (!$('#cDateL')) {
    const w = document.createElement('label'); w.className = 'dwrap'; w.id = 'cDateW'; inp.before(w);
    w.innerHTML = '<span id="cDateL" aria-hidden="true"></span>'; w.appendChild(inp);
    w.addEventListener('click', ev => { ev.preventDefault(); try { inp.showPicker(); } catch (e) { inp.focus(); } });
    const chip = document.createElement('button'); chip.type = 'button'; chip.id = 'ctxChip'; chip.setAttribute('aria-expanded', 'false');
    chip.addEventListener('click', () => { const h = $('header'), o = !h.classList.contains('ctxopen'); h.classList.toggle('ctxopen', o); chip.setAttribute('aria-expanded', String(o)); setTopH(); });
    top.querySelector('.nm').after(chip);
  }
  $('#cDateL').textContent = shortDate(S.date);
  $('#cDateW').style.display = inp.style.display;
  const chip = $('#ctxChip'); chip.hidden = !SESSION || SESSION.mustPw || SESSION.role === 'staff';
  setTopH();
  chip.textContent = `${S.func} · ${SHN[S.shift]} ${S.shift} · ${shortDate(S.date)} ▾`;
}
function uiNotices() {
  const main = $('#main'); if (!main) return;
  const bs = [...main.children].filter(e => e.classList && e.classList.contains('banner'));
  if (bs.length < 2) return;
  const d = document.createElement('details'); d.className = 'notices'; d.open = noticesOpen;
  d.innerHTML = `<summary>⚠ ${bs.length} notices <span class="mut">· ${esc(bs[0].textContent.trim().slice(0, 70))}…</span></summary>`;
  d.addEventListener('toggle', () => { noticesOpen = d.open; });
  bs[0].before(d); bs.forEach(b => d.appendChild(b));
}
{ const _dUi = draw; draw = function () { _dUi(); try { uiHeader(); uiNav(); uiNotices(); } catch (e) { console.warn('ui', e); } }; }
document.addEventListener('click', ev => {
  const a = ev.target.closest('.navmenu a'); if (a) { const d = a.closest('details'); if (d) d.open = false; const h = $('header'); if (h) h.classList.remove('ctxopen'); return; }
  document.querySelectorAll('.navmenu[open]').forEach(d => { if (!d.contains(ev.target)) d.open = false; });
  if (ev.target.closest && (ev.target.closest('#cShift button') || ev.target.closest('#main'))) { const h = $('header'); if (h && h.classList.contains('ctxopen') && ev.target.closest('#main')) { h.classList.remove('ctxopen'); const c = $('#ctxChip'); if (c) c.setAttribute('aria-expanded', 'false'); } }
});
Object.assign(AR, { 'Carried over from earlier shifts today': 'منقولة من المناوبات السابقة اليوم', 'Last update:': 'آخر تحديث:', 'Read them at take over. Press Amend if the delay changes during your shift: it stays under the shift that logged it, and your name and time show as the last update.': 'اطّلع عليها عند الاستلام. اضغط تعديل إذا تغيّر التأخير أثناء مناوبتك: يبقى تحت المناوبة التي سجّلته، ويظهر اسمك ووقتك كآخر تحديث.' });
Object.assign(AR, { 'Remove from this shift (added from another shift by mistake). Frees any flights given to them.': 'إزالة من هذه المناوبة (أُضيف من مناوبة أخرى بالخطأ). تُحرَّر أي رحلات أُعطيت له.' });
/* flights row menu: open the role / status / ⚑ panel as a floating box so a narrow column or a scroll box can't cut it off */
function placeRowm(d) {
  const p = d.querySelector('.rowmp'), r = d.querySelector('summary').getBoundingClientRect(); if (!p) return;
  p.style.left = '0px'; p.style.top = '0px';
  const w = p.offsetWidth, h = p.offsetHeight, vw = innerWidth, vh = innerHeight;
  const left = Math.max(8, Math.min(r.right - w, vw - w - 8)), top = r.bottom + 6 + h > vh - 8 ? Math.max(8, r.top - h - 6) : r.bottom + 6;
  p.style.left = left + 'px'; p.style.top = top + 'px';
}
let rowmKey = '';
const rowmK = d => { const x = d.querySelector('[data-k]'); return x ? x.dataset.k : ''; };
{ const _dR = draw; draw = function () { _dR(); if (rowmKey) { const sel = [...document.querySelectorAll('.rowm')].find(d => rowmK(d) === rowmKey); if (sel && !sel.open) sel.open = true; } }; }
document.addEventListener('toggle', ev => { const d = ev.target; if (!d.classList || !d.classList.contains('rowm')) return; if (!d.open) { if (d.isConnected && rowmK(d) === rowmKey) rowmKey = ''; return; } rowmKey = rowmK(d); document.querySelectorAll('.rowm[open]').forEach(x => { if (x !== d) x.open = false; }); placeRowm(d); }, true);
document.addEventListener('click', ev => { if (ev.target.closest && ev.target.closest('.rowm')) return; rowmKey = ''; document.querySelectorAll('.rowm[open]').forEach(d => { d.open = false; }); });
addEventListener('scroll', () => document.querySelectorAll('.rowm[open]').forEach(placeRowm), true);
addEventListener('resize', () => document.querySelectorAll('.rowm[open]').forEach(placeRowm));
/* ---------- Briefings (24DEC26): flight, supervisor and management briefings ----------
   brief/{id}: { func:'LC', kind:'flight'|'sup'|'mgmt', aud:'staff'|'sup'|'both', msg, flt:[flight numbers], al:[airline codes], locs:[locations],
                 from, to (dates), shifts:['A','B','C'], by, at, edBy, edAt, ended:{by,at} }
   Matching for staff: flt/al set -> staff assigned to those flights see it under the flight; staff at the given locations
   (or, with no location given, where the assigned staff work) see it as "In your area". No flight, airline or location = whole shift. */
const BR_KIND = { flight: 'Flight briefing', sup: 'Supervisor briefing', mgmt: 'Management briefing' };
const BR_AUD = { staff: 'Staff', sup: 'Supervisors', both: 'Staff and supervisors' };
S.briefs = [];
{ const _sB = subscribe; subscribe = function () { _sB.apply(this, arguments); Store.watchQuery('brief', 'func', 'LC', d => { S.briefs = d; render(); }); }; }
const brList = v => String(v || '').toUpperCase().split(/[,;/]+/).map(x => x.trim()).filter(Boolean);
const brLocs = v => String(v || '').split(/[,;]+/).map(x => x.trim()).filter(Boolean);
const brFlt = x => `${x.al}${x.no}`.toUpperCase();
const brActive = (b, date = S.date, sh = S.shift) => !b.ended && b.from <= date && date <= b.to && (b.shifts || SH_ORDER).includes(sh);
const BR_RANK = { mgmt: 0, sup: 1, flight: 2 };
const brFor = (sh = S.shift, date = S.date) => (S.briefs || []).filter(b => brActive(b, date, sh)).sort((a, b) => (BR_RANK[a.kind] ?? 3) - (BR_RANK[b.kind] ?? 3));
const brLocked = b => b && b.kind === 'mgmt' && !isAdmin();
const brBy = b => b.kind === 'mgmt' && !isAdmin() ? 'Admin' : (b.by || '-');
const brToStaff = b => b.aud !== 'sup';
const brToSup = b => b.aud !== 'staff';
const brHitsFlight = (b, x) => !!(x && !x.task && !x.grp && ((b.flt || []).includes(brFlt(x)) || (b.al || []).includes(String(x.al || '').toUpperCase())));
const brWhole = b => !(b.flt || []).length && !(b.al || []).length && !(b.locs || []).length;
const brLbl = b => [...(b.flt || []), ...(b.al || []).map(a => 'all ' + a), ...(b.locs || []).map(l => '@ ' + l)].join(' · ') || 'whole shift';
const brDur = b => b.from === b.to ? dLabel(b.from) : `${dLabel(b.from)} – ${b.to >= '2099' ? 'until removed' : dLabel(b.to)}`;
/* what one staff member gets in their allocation: under each of their flights, in their area, whole shift */
function brForStaff(id, sh = S.shift) {
  const al = allocOf(sh, 'LC'), fl = shiftFlights(sh), mine = fl.filter(x => (al.assign[fKey(x)] || []).some(a => a.id === id)), myLoc = (al.duty || {})[id] || '';
  const act = brFor(sh).filter(brToStaff), out = { flights: {}, area: [], shift: [] };
  act.forEach(b => {
    if (brWhole(b)) { out.shift.push(b); return; }
    let under = false;
    mine.forEach(x => { if (brHitsFlight(b, x)) { (out.flights[fName(x)] = out.flights[fName(x)] || []).push(b); under = true; } });
    if (under) return;
    const hit = fl.filter(x => brHitsFlight(b, x));
    const locs = (b.locs || []).length ? b.locs : [...new Set(hit.flatMap(x => (al.assign[fKey(x)] || []).map(a => (al.duty || {})[a.id]).filter(Boolean)))];
    if (myLoc && locs.includes(myLoc) && ((b.flt || []).length || (b.al || []).length ? hit.length : true)) out.area.push(b);
  });
  return out;
}
const brTxt = b => { const t = [...(b.flt || []), ...(b.al || []).map(a => a + ' flights')].join(', '); return (t ? t + ': ' : '') + b.msg; };
function briefDlg(id, pre = {}) {
  const b = id ? S.briefs.find(x => x._id === id) : null, v0 = b || pre, adm = isAdmin();
  if (brLocked(b)) { toast('Management briefings can only be changed by the admin'); return; }
  const flts = [...new Set(shiftFlights(S.shift).filter(x => !x.task && !x.grp).map(brFlt))], als = [...new Set(shiftFlights(S.shift).filter(x => x.al).map(x => x.al))];
  const kinds = [['flight', 'Flight briefing'], ['sup', 'Supervisor briefing'], ...(adm || (b && b.kind === 'mgmt') ? [['mgmt', 'Management briefing']] : [])];
  const dur0 = b ? (b.to >= '2099' ? 'open' : 'date') : 'shift';
  fDlg(b ? 'Edit briefing' : 'Add briefing', [
    { k: 'kind', label: 'Type', type: 'select', val: v0.kind || 'flight', opts: kinds },
    { k: 'aud', label: 'Who sees it', type: 'select', val: v0.aud || 'staff', opts: Object.entries(BR_AUD) },
    { k: 'msg', label: 'Briefing message', req: 1, type: 'textarea', val: v0.msg, ph: 'e.g. Check DG/NOTOC carefully, new AHM update; send LDM to the new address' },
    { k: 'flt', label: 'Flight number(s), optional', val: (v0.flt || []).join(', '), list: flts, ph: 'e.g. TK93, QR1189' },
    { k: 'al', label: 'Airline(s), optional', val: (v0.al || []).join(', '), list: als, ph: 'e.g. QR (all QR flights)' },
    { k: 'locs', label: 'Location(s), optional', val: (v0.locs || []).join(', '), list: FUNCS.LC.duties.filter(x => !/^(Flights|Supervisor)$/.test(x)), ph: 'e.g. Apron 5 · empty = where the assigned staff work' },
    { k: 'dur', label: 'Show for', type: 'select', val: dur0, opts: [['shift', 'This shift only'], ['day', 'Today, all shifts'], ['3', '3 days'], ['7', '7 days'], ['30', '30 days'], ['date', 'Until the date below'], ['open', 'Until removed']] },
    { k: 'to', label: 'Until (only for "Until the date below")', type: 'date', val: b && b.to < '2099' ? b.to : '' },
    { k: 'shifts', label: 'Shifts (for more than one day)', type: 'select', val: b ? ((b.shifts || []).length === 3 ? 'all' : 'same') : 'all', opts: [['all', 'All shifts A, B and C'], ['same', `Only shift ${S.shift} each day`]] },
    byField(b && b.by)], async v => {
    if (v.kind === 'mgmt' && !adm && !(b && b.kind === 'mgmt')) throw new Error('Only the admin can write a management briefing');
    if (v.msg.length < 5) throw new Error('Write the briefing message');
    let from = b ? b.from : S.date, to = S.date, shifts = v.shifts === 'same' ? [S.shift] : [...SH_ORDER];
    if (v.dur === 'shift') { from = S.date; to = S.date; shifts = [S.shift]; }
    else if (v.dur === 'day') { from = b ? b.from : S.date; to = S.date; shifts = [...SH_ORDER]; }
    else if (/^\d+$/.test(v.dur)) to = addDays(S.date, +v.dur - 1);
    else if (v.dur === 'date') { if (!v.to) throw new Error('Pick the "Until" date'); if (v.to < from) throw new Error('"Until" is before the start date'); to = v.to; }
    else to = '2099-12-31';
    setMe(v.by);
    const doc = { func: 'LC', kind: v.kind, aud: v.aud, msg: v.msg, flt: brList(v.flt), al: brList(v.al), locs: brLocs(v.locs), from, to, shifts };
    if (b) { const { _id, ...old } = b; await Store.set('brief/' + b._id, { ...old, ...doc, edBy: v.by, edAt: nowStamp() }); toast('Briefing updated'); }
    else { await Store.set('brief/' + uid(), { ...doc, by: v.by, at: nowStamp() }); toast('Briefing added'); }
  }, { pre: '<p class="mut sm" style="margin:0">Staff assigned to the flight or airline see it under that flight in their allocation. Staff at the location(s) see it as "In your area". With no flight, airline or location it goes to the whole shift. Supervisor briefings show on My shift.</p>', ok: b ? 'Save' : 'Add briefing', del: b && !b.ended ? async () => { const { _id, ...old } = b; await Store.set('brief/' + b._id, { ...old, ended: { by: me(), at: nowStamp() } }); toast('Briefing ended'); } : null, delLbl: 'End briefing now' });
}
const brTag = x => { if (x.task || x.grp) return ''; const bs = brFor().filter(b => brHitsFlight(b, x)); return bs.length ? `<span class="tag brf" title="${esc(bs.map(b => BR_KIND[b.kind] + ': ' + b.msg).join('\n'))}">📣 ${bs.length > 1 ? bs.length + ' briefings' : 'Briefing'}</span>` : ''; };
const brItem = (b, edit = true) => `<div class="ev brv ${b.kind}"><div><span class="tag brk">${b.kind === 'mgmt' ? '🔒 ' : ''}${esc(BR_KIND[b.kind] || 'Briefing')}</span> <span class="tag">${esc(BR_AUD[b.aud] || '')}</span> <b>${esc(brLbl(b))}</b><div style="margin-top:3px">${esc(b.msg).replace(/\n/g, '<br>')}</div><div class="by">✎ ${esc(brBy(b))}${b.at ? ' · ' + esc(b.at) : ''}${b.edBy ? ` · edited by ${esc(b.kind === 'mgmt' && !isAdmin() ? 'Admin' : b.edBy)}${b.edAt ? ' · ' + esc(b.edAt) : ''}` : ''} · ${esc(brDur(b))}${(b.shifts || []).length < 3 ? ' · shift ' + esc((b.shifts || []).join('/')) : ''}</div></div>${edit && !brLocked(b) ? `<button class="sm ghost" data-act="brEd" data-id="${esc(b._id)}" aria-label="Edit briefing" title="Edit, extend or end">✎</button>` : ''}</div>`;
function briefBoard() {
  const now = brFor(), later = (S.briefs || []).filter(b => !b.ended && b.from > S.date).sort((a, b) => a.from.localeCompare(b.from));
  return `<div class="card brboard"><h2>📣 Briefings <small>${SHN[S.shift]} ${S.shift} · ${esc(dLabel(S.date))}</small><span class="r"><button class="sm p" data-act="brAdd">Add briefing</button></span></h2>
    ${now.length ? now.map(b => brItem(b)).join('') : '<p class="mut sm" style="margin:0">No briefing running this shift. Add one here, or from OPS ⋯ on a flight.</p>'}
    ${later.length ? `<details class="sm" style="margin-top:6px"><summary>Starting later (${later.length})</summary>${later.map(b => brItem(b)).join('')}</details>` : ''}</div>`;
}
/* My shift: supervisor and management briefings running this shift, plus a count of staff briefings */
function brShiftNote() {
  const act = brFor(); if (!act.length) return '';
  const sup = act.filter(brToSup), st = act.filter(b => b.aud === 'staff');
  return `<div class="brnote">${sup.map(b => brItem(b, S.func === 'LC')).join('')}${st.length ? `<p class="sm mut" style="margin:4px 0 0">📣 ${st.length} staff briefing(s) go out with this shift's allocation · <a href="#flights">see them</a></p>` : ''}</div>`;
}
/* allocation copy for staff: add briefings to the export data */
{ const _cD = ctxData; ctxData = function () {
  const c = _cD.apply(this, arguments); if (!c || !c.alloc) return c;
  const sh = c.alloc.shift;
  c.alloc.brief = brFor(sh).filter(b => brToStaff(b) && brWhole(b)).map(b => ({ kind: BR_KIND[b.kind], msg: b.msg }));
  c.alloc.staff.forEach(s => { const r = brForStaff(s.id, sh); s.flightsDetail.forEach(x => { x.brief = (r.flights[x.flt] || []).map(b => b.msg); }); s.area = r.area.map(b => ({ loc: ((b.locs || []).length ? b.locs : [(allocOf(sh, 'LC').duty || {})[s.id]]).join(', '), msg: brTxt(b) })); });
  return c; }; }
Object.assign(AR, { 'Briefings': 'الإحاطات', 'Add briefing': 'إضافة إحاطة', 'Edit briefing': 'تعديل الإحاطة', 'Flight briefing': 'إحاطة رحلة', 'Supervisor briefing': 'إحاطة المشرف', 'Management briefing': 'إحاطة الإدارة', 'Who sees it': 'من يراها', 'Staff': 'الموظفون', 'Supervisors': 'المشرفون', 'Staff and supervisors': 'الموظفون والمشرفون', 'Briefing message': 'نص الإحاطة', 'Show for': 'مدة العرض', 'This shift only': 'هذه المناوبة فقط', 'Today, all shifts': 'اليوم، كل المناوبات', 'Until removed': 'حتى الإزالة', 'End briefing now': 'إنهاء الإحاطة الآن', 'Briefing added': 'تمت إضافة الإحاطة', 'Briefing updated': 'تم تحديث الإحاطة', 'Briefing ended': 'تم إنهاء الإحاطة', 'Briefing': 'إحاطة', 'In your area': 'في منطقتك' });
/* ---------- review fixes 24DEC: Claude link read-only, night C delays into next morning A, hand-over items confirmed one by one ---------- */
/* 1. On the Claude link (no Supabase sign-in, not a local test) only the admin can save; supervisors use the live site */
const RO_ON = true; /* switch on once every supervisor uses the live site */
const RO_LINK = () => RO_ON && !AUTH && !/^(localhost|127\.|\[::1\])/.test(location.hostname) && SESSION && !isAdmin();
const RO_FREE = new Set(['presence', 'changelog', 'users', 'pwreq']);
const roMsg = 'This link is now read-only. Please use the live site: https://sgs-jed-shift.netlify.app';
{ const _set = Store.set, _del = Store.del;
  Store.set = async function (path, data) { if (RO_LINK() && !RO_FREE.has(String(path).split('/')[0])) { toast(roMsg); throw new Error('read-only link'); } return _set.call(this, path, data); };
  Store.del = async function (path) { if (RO_LINK() && !RO_FREE.has(String(path).split('/')[0])) { toast(roMsg); throw new Error('read-only link'); } return _del.call(this, path); }; }
{ const _dr = draw; draw = function () { _dr.apply(this, arguments); const m = $('#main'); if (m && RO_LINK() && !m.querySelector('.rolink')) m.insertAdjacentHTML('afterbegin', `<div class="banner bad rolink"><b>Read-only link.</b> Data entry has moved to the live site. <a href="https://sgs-jed-shift.netlify.app" target="_blank" rel="noopener">Open sgs-jed-shift.netlify.app</a></div>`); }; }

/* 4. Night C delays of the day before show in the next morning's A as carried over */
S.delaysPrevC = [];
{ const _sD = subscribe; subscribe = function () { _sD.apply(this, arguments); const pd = addDays(S.date, -1); Store.watchQuery('delay', 'date', pd, d => { S.delaysPrevC = d.filter(x => x.shift === 'C'); render(); }); }; }

/* 7. The incoming supervisor confirms each hand-over item; the take-over step stays open until all are confirmed */
const hoItems = P => {
  if (!P) return [];
  const out = String(P.pending || '').split(/\n+/).map(x => x.replace(/^[\s•\-*\d.)]+/, '').trim()).filter(x => x && x !== '-').map(t => ({ k: 'p:' + t.slice(0, 60), t }));
  (P.equip || []).filter(e => e.status && !/^OK$/i.test(e.status)).forEach(e => out.push({ k: 'e:' + e.item, t: `${e.item}: ${e.status}${e.remarks ? ' · ' + e.remarks : ''}` }));
  return out;
};
const hoAckOpen = (P, L) => hoItems(P).filter(i => !((L.hoAck || {})[i.k])).length;
function hoAckHtml(P, L) {
  const it = hoItems(P); if (!it.length) return '';
  const ack = L.hoAck || {}, open = it.filter(i => !ack[i.k]).length;
  return `<div class="hoack"><h3>Confirm each hand-over item <small class="${open ? 'badt' : 'mut'}">${open ? open + ' to confirm' : 'all confirmed'}</small></h3>${it.map(i => { const a = ack[i.k]; return `<label class="hoi ${a ? 'ok' : 'open'}"><input type="checkbox" data-act="hoAck" data-k="${esc(i.k)}" ${a ? 'checked' : ''}><span>${esc(i.t)}${a ? `<span class="by">✓ ${stamp(a)}</span>` : ''}</span></label>`; }).join('')}</div>`;
}

/* 12. Time zone labels: flight-time column headers say UTC, entry times say LT */
const TZ_TH = { STD: 'STD (UTC)', ETD: 'ETD (UTC)', STA: 'STA (UTC)', 'STD / ETD': 'STD / ETD (UTC)', Time: null };
{ const _dz = draw; draw = function () { _dz.apply(this, arguments); document.querySelectorAll('#main th').forEach(th => { const t = th.textContent.trim(), n = TZ_TH[t]; if (n) th.textContent = n; }); }; }

/* 11. Arabic for the newest and missed screens */
Object.assign(AR, {
  '{0} Take over and staff briefing': '{0} الاستلام وإحاطة الموظفين', 'Afternoon shift B': 'مناوبة العصر B', 'Morning shift A': 'مناوبة الصباح A', 'Night shift C': 'مناوبة الليل C',
  'Confirm each hand-over item': 'أكّد كل بند من بنود التسليم', '{0} to confirm': '{0} بانتظار التأكيد', 'all confirmed': 'تم تأكيد الكل',
  'Read-only link.': 'رابط للقراءة فقط.', 'Data entry has moved to the live site.': 'انتقل إدخال البيانات إلى الموقع المباشر.', 'This link is now read-only. Please use the live site: https://sgs-jed-shift.netlify.app': 'هذا الرابط للقراءة فقط الآن. استخدم الموقع المباشر: https://sgs-jed-shift.netlify.app',
  'Carried over from earlier shifts': 'منقولة من المناوبات السابقة', ' (incl. last night C)': ' (تشمل مناوبة الليل C أمس)', 'Final code given by': 'الكود النهائي أبلغ به', 'e.g. LC supervisor, QR station': 'مثال: مشرف التحميل، محطة QR',
  'Management briefings can only be changed by the admin': 'إحاطات الإدارة يعدّلها المسؤول فقط',
  'Carried over from the last shift with the same status. Change only what is faulty, then confirm.': 'منقولة من المناوبة السابقة بنفس الحالة. غيّر المعطّل فقط ثم أكّد.',
  'Keep staff from previous shift': 'إبقاء موظف من المناوبة السابقة', 'Download full backup now': 'تنزيل نسخة احتياطية كاملة الآن', '💾 No backup in the last days.': '💾 لا توجد نسخة احتياطية في الأيام الأخيرة.',
  'Scan document': 'مسح مستند', 'Scanned documents': 'المستندات الممسوحة', 'No documents scanned this shift. Use your phone: the camera opens, the page is found, straightened and cleaned automatically.': 'لم يُمسح أي مستند في هذه المناوبة. استخدم هاتفك: تفتح الكاميرا ويُحدَّد المستند ويُعدَّل وينظَّف تلقائيًا.',
  'None this shift': 'لا شيء في هذه المناوبة', 'Supervisors and admins only. Not included in emailed reports.': 'للمشرفين والمسؤولين فقط. لا يُضاف إلى التقارير المرسلة.',
  'ⓘ How delays work': 'ⓘ كيف تعمل التأخيرات', 'ⓘ How this page works': 'ⓘ كيف تعمل هذه الصفحة',
  'LC enters who gave the delay, who confirmed it from SGS and whether the MVT was sent. FIC enters the final FIDS code and text and whether it is chargeable on SGS. Both parts sit on the same record. When the airline or anyone changes the delay, press Amend and enter who informed you: the earlier version stays in the record.': 'يُدخل مراقب التحميل من أبلغ بالتأخير ومن أكّده من SGS وهل أُرسلت رسالة MVT. ويُدخل FIC كود FIDS النهائي ونصه وهل يُحمَّل على SGS. الجزءان في سجل واحد. عند تغيير التأخير اضغط تعديل وأدخل من أبلغك، وتبقى النسخة السابقة في السجل.',
  'No briefing running this shift. Add one here, or from OPS ⋯ on a flight.': 'لا توجد إحاطة في هذه المناوبة. أضف واحدة هنا أو من OPS ⋯ على الرحلة.',
  'Show licences and familiarity': 'عرض التراخيص والإلمام', 'Adds open delays, faulty devices and unallocated flights to the notes': 'يضيف التأخيرات المفتوحة والأجهزة المعطلة والرحلات غير الموزعة إلى الملاحظات',
  'Add arrivals of this shift as tasks': 'إضافة رحلات الوصول في هذه المناوبة كمهام', 'Role, flight status and issue report': 'الدور وحالة الرحلة وبلاغ المشكلة',
  'Flight status: OPS operating, DLY delayed (asks for the new ETD), DIV diverted, CANX cancelled, CGO cargo only': 'حالة الرحلة: OPS تعمل، DLY متأخرة (يطلب ETD الجديد)، DIV محوّلة، CANX ملغاة، CGO شحن فقط',
  "Short note added to this person's line in the allocation sent to staff, e.g. break 0300-0330, OT till 1000, relieve at 0500": 'ملاحظة قصيرة تضاف إلى سطر هذا الموظف في التوزيع المرسل للموظفين، مثل: استراحة 0300-0330، عمل إضافي حتى 1000',
  'Pick a role, then the staff (or add the staff first, then the role). Add as many staff as needed, e.g. H/O + T/O or trainer + OJT.': 'اختر الدور ثم الموظف (أو الموظف ثم الدور). أضف العدد اللازم، مثل H/O + T/O أو مدرب + متدرب.',
  'How to upload the DFS': 'طريقة رفع جدول الرحلات DFS', 'Missing a flight? Use': 'رحلة ناقصة؟ استخدم', 'Flights each shift sees': 'الرحلات التي تراها كل مناوبة',
  'Who is using the system': 'من يستخدم النظام الآن', 'online now': 'متصل الآن', 'just now': 'الآن',
  'Green = using the app now. Amber = app open in the background. A person drops off about 2 minutes after closing the app.': 'أخضر = يستخدم التطبيق الآن. أصفر = التطبيق مفتوح في الخلفية. يختفي الاسم بعد دقيقتين تقريبًا من الإغلاق.',
  'Monthly report': 'التقرير الشهري', 'Backup and restore': 'النسخ الاحتياطي والاستعادة', 'Restore / import a data file': 'استعادة / استيراد ملف بيانات', 'No backup has been made from the app yet.': 'لم تُعمل أي نسخة احتياطية من التطبيق بعد.',
  'One file holds every record (passwords are never included). Keep it on your PC or OneDrive. A copy is also taken automatically every night.': 'ملف واحد يضم كل السجلات (دون كلمات المرور). احفظه على جهازك أو OneDrive. تُؤخذ نسخة تلقائيًا كل ليلة.',
  'Change log archive': 'أرشيف سجل التغييرات', 'Archive change log before {0}': 'أرشفة سجل التغييرات قبل {0}', 'Keep scans for (days)': 'مدة الاحتفاظ بالمسح (أيام)', 'Pages per supervisor per day': 'عدد الصفحات لكل مشرف يوميًا', 'Save scanner settings': 'حفظ إعدادات الماسح', 'Delete scans older than {0} days': 'حذف المسح الأقدم من {0} يومًا',
  'Mandatory fields per document type, one per line. Supervisors tick them after each scan; unticked ones are flagged.': 'الحقول الإلزامية لكل نوع مستند، حقل في كل سطر. يؤشر المشرف عليها بعد كل مسح، ويُنبَّه على غير المؤشَّر.',
  'Delays recorded by Load Control': 'التأخيرات المسجلة من مراقبة التحميل', 'Delays chargeable on SGS (FIC)': 'التأخيرات المحمّلة على SGS (FIC)', 'Imported past records in this period': 'السجلات السابقة المستوردة في هذه الفترة',
  '{0} Morning A from (UTC)': '{0} من (UTC)', 'Morning A from (UTC)': 'الصباح A من (UTC)', 'Afternoon B from (UTC)': 'العصر B من (UTC)', 'Night C from (UTC)': 'الليل C من (UTC)', 'Morning A shows from (UTC)': 'الصباح A تظهر من (UTC)', 'Afternoon B shows from (UTC)': 'العصر B تظهر من (UTC)', 'Night C shows from (UTC)': 'الليل C تظهر من (UTC)',
  '{0} from (UTC)': '{0} من (UTC)', '{0} shows from (UTC)': '{0} تظهر من (UTC)',
  'minutes after STD (negative = before STD)': 'دقائق بعد STD (سالب = قبل STD)', 'takeover (T/O) before the window, handover (H/O) after it': 'الاستلام (T/O) قبل النافذة والتسليم (H/O) بعدها', 'ticked = required on every flight; others can still be filed': 'المؤشَّر = مطلوب في كل رحلة، ويمكن رفع غيره',
  'STD (UTC)': 'STD (UTC)', 'ETD (UTC)': 'ETD (UTC)', 'ULD final sheet': 'ورقة ULD النهائية'
});

/* 25DEC: staff allocation shows who to contact this shift. LC supervisor: own mobile. FIC: supervisor name + FIC office landline. Duty manager: name(s) + the duty mobile. Office numbers in settings/contacts (admin edits in Setup). */
S.ctc = {};
{ const _sC = subscribe; subscribe = function () { _sC.apply(this, arguments); Store.watchDoc('settings/contacts', d => { S.ctc = d || {}; render(); }); }; }
const idByName = n => { const s = [...staffOf('LC'), ...staffOf('FIC')].find(x => x.name === n); return s ? s.id : ''; };
{ const _cC = ctxData; ctxData = function () {
  const c = _cC.apply(this, arguments);
  if (c && c.alloc) { const sh = c.alloc.shift, out = [], K = S.ctc || {};
    const lc = [supOf(sh, 'LC'), sup2Of(sh, 'LC')].filter(Boolean);
    lc.forEach((n, i) => out.push({ role: i ? 'LC 2nd supervisor' : 'LC supervisor', name: n, mob: mobileOf(idByName(n)) }));
    const fic = [supOf(sh, 'FIC'), sup2Of(sh, 'FIC')].filter(Boolean);
    if (fic.length || K.fic) out.push({ role: 'FIC supervisor', name: fic.join(' + ') || '-', mob: K.fic || '', lbl: 'FIC office' });
    const dm = dmOn(sh).map(d => d.st.name);
    if (dm.length || K.dm) out.push({ role: 'Duty manager', name: dm.join(' / ') || '-', mob: K.dm || '', lbl: 'duty mobile' });
    c.alloc.contacts = out; }
  return c; }; }
function ctcCard() {
  const K = S.ctc || {};
  return `<div class="card ctccard"><h2>Contact numbers on the staff allocation <span class="r"><button class="sm p" data-act="ctcEdit">Edit</button></span></h2><p class="sm" style="margin:0">FIC office landline: <b>${esc(K.fic || 'not set')}</b> · Duty manager duty mobile: <b>${esc(K.dm || 'not set')}</b></p><p class="mut sm" style="margin:6px 0 0">The LC supervisor's own mobile comes from the staff list. These numbers show under "Your contacts this shift" on every allocation, WhatsApp text and personal email.</p></div>`;
}
{ const _dC = draw; draw = function () { _dC.apply(this, arguments); const m = $('#main'); if (m && /^#setup/.test(location.hash) && isAdmin() && !m.querySelector('.ctccard')) m.insertAdjacentHTML('afterbegin', ctcCard()); }; }
document.addEventListener('click', ev => { const b = ev.target.closest('[data-act=ctcEdit]'); if (!b) return; const K = S.ctc || {};
  fDlg('Contact numbers on the staff allocation', [{ k: 'fic', label: 'FIC office landline', val: K.fic || '', ph: 'e.g. 012 685 0000 ext 123' }, { k: 'dm', label: 'Duty manager duty mobile', val: K.dm || '', ph: 'e.g. +9665xxxxxxxx' }],
    async v => { await Store.set('settings/contacts', { fic: v.fic.trim(), dm: v.dm.trim(), by: me() || 'Admin', at: nowStamp() }); toast('Saved'); }, { ok: 'Save' }); });
/* ---------- 25DEC: support staff on an LC or FIC shift (from TRC, SV FIC, SV LC, OAL LC or other): PRN with name lookup or typed by hand, department, title, from-to (Saudi time), position ---------- */
const SUP_KIND = ['Support', 'New OJT'], SUP_DEPT = ['TRC', 'SV FIC', 'SV LC', 'OAL LC', 'OAL FIC', 'Other'];
const supTag = s => (s.kind || 'Support') === 'New OJT' ? 'New OJT' : 'Support · ' + (s.dept || '-');
const supId = s => s.prn || ('S-' + s.name.toUpperCase().replace(/[^A-Z0-9]+/g, '-').slice(0, 30));
const supStaffOf = (sh = S.shift, f = S.func) => (allocOf(sh, f).support || []);
const prnName = prn => { const d = S.dir[prn]; if (d && d.name) return d.name; const s = [...staffOf('LC'), ...staffOf('FIC'), ...staffOf('DM')].find(x => x.id === prn && !x.supp); return s ? s.name : ''; };
const prnList = () => { const m = new Map(); Object.values(S.dir || {}).forEach(d => d.id && d.name && m.set(d.id, d.name)); ['LC', 'FIC', 'DM'].forEach(f => staffOf(f).forEach(x => !x.supp && /^\d+$/.test(x.id) && !m.has(x.id) && m.set(x.id, x.name))); return [...m]; };
const supLine = s => `${s.name}${s.prn ? ' (' + s.prn + ')' : ''} · ${supTag(s)}${s.title ? ' ' + s.title : ''} · ${s.from}–${s.to} LT${s.pos ? ' · ' + s.pos : ''}`;
function supBlock() {
  const L = supStaffOf();
  return `<div class="supst"><h3 style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">Added staff this shift <small class="mut">(${L.length})</small><button class="sm p" data-act="supAdd" style="margin-inline-start:auto">+ Add staff</button></h3>${L.length ? L.map((s, i) => `<div class="ev"><div><b>${esc(s.name)}</b>${s.prn ? ` <span class="mut sm">${esc(s.prn)}</span>` : ''} <span class="tag">${esc(supTag(s))}</span>${s.title ? ` <span class="sm">${esc(s.title)}</span>` : ''}<div class="sm">${esc(s.from)}–${esc(s.to)} LT${s.pos ? ' · ' + esc(s.pos) : ''}${s.note ? ' · ' + esc(s.note) : ''}</div><div class="by">✎ ${stamp(s)}</div></div><button class="sm ghost" data-act="supEd" data-i="${i}" aria-label="Edit">✎</button><button class="sm ghost" data-act="supRm" data-i="${i}" aria-label="Remove">×</button></div>`).join('') : '<p class="mut sm" style="margin:0">Support from TRC, SV FIC, SV LC or another team, or a new OJT not in the records yet? Add them here with their times. They join the team list so you can give them work.</p>'}</div>`;
}
/* support people join this function's staff list (so they can be given flights / positions) and the shift's extra team */
function supInject() { let add = 0; for (const f of ['LC', 'FIC']) { const R = S.roster[f]; if (!R) continue; for (const sh of SH_ORDER) for (const x of (allocOf(sh, f).support || [])) { const id = supId(x); if (!R.some(r => r.id === id)) { R.push({ id, name: x.name, group: 'SUPPORT', codes: [], supp: x.dept }); add++; } } } if (add) buildShort(); for (const f of ['LC', 'FIC']) (S.roster[f] || []).forEach(r => { if (r.supp) shortNames[r.id] = r.name.split(/[ ,.]+/)[0].toUpperCase(); }); }
function supPlace() { if (view !== 'shift' || !['LC', 'FIC'].includes(S.func)) return; const st = $('#st-team'); if (st && !st.querySelector('.supst')) st.insertAdjacentHTML('beforeend', supBlock()); supNotes(); }
{ const _dS = draw; draw = function () { try { supInject(); } catch (e) {} try { return _dS.apply(this, arguments); } finally { try { supPlace(); } catch (e) { console.error('add staff', e); } } }; }
/* safety net: if any later redraw rebuilds the team step without going through draw, put the block back */
new MutationObserver(() => { const st = document.getElementById('st-team'); if (st && !st.querySelector('.supst')) { try { supPlace(); } catch (e) {} } }).observe(document.documentElement, { childList: true, subtree: true });
function supNotes() { const L = supStaffOf(); if (!L.length) return;
  [...document.querySelectorAll('#main table.team tbody tr')].forEach(tr => { const td = tr.querySelector('td'); if (!td || td.querySelector('.supn')) return; const x = L.find(s => td.textContent.includes(s.name)); if (x) td.insertAdjacentHTML('beforeend', `<div class="supn sm mut">${esc(supTag(x))} · ${esc(x.from)}–${esc(x.to)} LT</div>`); });
  [...document.querySelectorAll('#main .staff .st .n')].forEach(n => { if (n.parentNode.querySelector('.supn')) return; const x = L.find(s => (n.title || n.textContent) === s.name); if (x) n.insertAdjacentHTML('afterend', `<span class="supn tag">${esc((x.kind || 'Support') === 'New OJT' ? 'OJT' : 'SUP')}</span>`); }); }
function supDlg(i) {
  const L = supStaffOf(), s0 = i != null ? L[i] : {}, ends = { A: ['07:00', '16:00'], B: ['15:00', '00:00'], C: ['23:00', '08:00'] }[S.shift] || ['', ''];
  fDlg(i != null ? 'Edit added staff' : `Add staff · ${S.func}`, [
    { k: 'kind', label: 'Type', type: 'select', val: s0.kind || 'Support', opts: SUP_KIND },
    { k: 'prn', label: 'PRN (start typing, pick from the list)', val: s0.prn, list: prnList(), ph: 'e.g. 15012345 · leave empty if unknown' },
    { k: 'name', label: 'Name (filled from the PRN, or type it)', req: 1, val: s0.name, ph: 'Full name' },
    { k: 'dept', label: 'Support from (team)', type: 'select', val: s0.dept || 'TRC', opts: SUP_DEPT },
    { k: 'title', label: 'Title / role', val: s0.title, list: ['Agent', 'Senior agent', 'Supervisor', 'Duty manager', 'Load controller', 'Trainee'], ph: 'e.g. Agent, Supervisor' },
    { k: 'from', label: 'From (Saudi time)', req: 1, type: 'time', val: s0.from || ends[0] }, { k: 'to', label: 'Until (Saudi time)', req: 1, type: 'time', val: s0.to || ends[1] },
    { k: 'pos', label: 'Position / task', val: s0.pos, list: FUNCS[S.func].duties, ph: 'e.g. SITA, RADIO' },
    { k: 'note', label: 'Note (optional)', val: s0.note, ph: 'e.g. covering a no-show' }, byField(s0.by)], async v => {
    v.prn = v.prn.replace(/\s.*$/, '').trim(); if (v.prn && !/^\d{5,9}$/.test(v.prn)) throw new Error('PRN should be digits only');
    setMe(v.by); const al = structuredClone(allocOf(S.shift, S.func)), list = [...(al.support || [])];
    const nid = supId(v); if (list.some((x, j) => j !== i && supId(x) === nid)) throw new Error('This person is already added on this shift');
    if (onDuty(S.func, S.date, S.shift).some(d => d.st.id === nid)) throw new Error('This person is already on this shift by the roster');
    const rec = { ...v, at: nowStamp() }; if (i != null) { rec.at = s0.at; rec.edBy = v.by; rec.edAt = nowStamp(); list[i] = rec; } else list.push(rec);
    const ex = new Set(al.extra || []); if (i != null && supId(s0) !== nid) ex.delete(supId(s0)); ex.add(nid); al.extra = [...ex];
    al.support = list; supInject(); await saveAlloc(al); toast(i != null ? 'Updated' : v.name + ' added to shift ' + S.shift);
  }, { ok: i != null ? 'Save' : 'Add' });
  const p = $('#x-prn'), n = $('#x-name'); let auto = !s0.name;
  if (p && n) { p.addEventListener('input', () => { const id = p.value.replace(/\s.*$/, '').trim(), nm = prnName(id); if (nm && (auto || !n.value)) { n.value = nm; auto = true; } }); n.addEventListener('input', () => { auto = false; }); }
}
document.addEventListener('click', async ev => { const b = ev.target.closest('[data-act^=sup]'); if (!b || !['supAdd', 'supEd', 'supRm'].includes(b.dataset.act)) return;
  if (b.dataset.act === 'supAdd') return supDlg(null);
  if (b.dataset.act === 'supEd') return supDlg(+b.dataset.i);
  const al = structuredClone(allocOf(S.shift, S.func)), s = (al.support || [])[+b.dataset.i]; if (!s) return; al.support = al.support.filter((_, j) => j !== +b.dataset.i); al.extra = (al.extra || []).filter(x => x !== supId(s)); await saveAlloc(al); toast(s.name + ' removed'); });
/* in the daily report: support staff under each FIC shift */
{ const _cS = ctxData; ctxData = function () { const c = _cS.apply(this, arguments); if (c && c.shifts) c.shifts.forEach(x => { x.support = (allocOf(x.sh, 'FIC').support || []).map(supLine); x.supportLC = (allocOf(x.sh, 'LC').support || []).map(supLine); }); return c; }; }
Object.assign(AR, { 'Added staff this shift': 'موظفون مضافون في هذه المناوبة', '+ Add staff': '+ إضافة موظف', 'Add staff · {i}': 'إضافة موظف · {i}', 'Edit added staff': 'تعديل الموظف المضاف', 'Type': 'النوع', 'Support': 'دعم', 'New OJT': 'متدرب جديد (OJT)', 'Support from (team)': 'الدعم من (القسم)', 'Support from TRC, SV FIC, SV LC or another team, or a new OJT not in the records yet? Add them here with their times. They join the team list so you can give them work.': 'دعم من TRC أو SV FIC أو SV LC أو قسم آخر، أو متدرب جديد غير مسجل بعد؟ أضفه هنا مع الأوقات، وسيظهر في قائمة الفريق لتوزيع العمل عليه.', 'Add support staff · {i}': 'إضافة موظف دعم · {i}', 'This person is already added on this shift': 'هذا الشخص مضاف مسبقاً في هذه المناوبة', 'This person is already on this shift by the roster': 'هذا الشخص موجود في الجدول لهذه المناوبة', 'Edit support staff': 'تعديل موظف الدعم', 'Support from': 'الدعم من', 'Title / role': 'المسمى / الدور', 'From (Saudi time)': 'من (توقيت السعودية)', 'Until (Saudi time)': 'إلى (توقيت السعودية)', 'Position / task': 'الموقع / المهمة', 'PRN (start typing, pick from the list)': 'الرقم الوظيفي (ابدأ الكتابة واختر من القائمة)', 'Name (filled from the PRN, or type it)': 'الاسم (يُعبأ من الرقم الوظيفي أو اكتبه)', 'Help from TRC, SV FIC, SV LC or another team, or a new colleague not in the records yet? Add them here with their times. They then join the team list below so you can give them work.': 'هل جاءكم دعم من TRC أو SV FIC أو SV LC أو OAL LC؟ أضفهم هنا مع أوقاتهم.' });
/* ---------- 26DEC: supervisor feedback: edit a shift audit, undo a take-over by the wrong account, take over again when the supervisor changes mid-shift ---------- */
document.addEventListener('click', async ev => {
  const b = ev.target.closest('[data-act]'); if (!b || !['auEdit', 'toUndo', 'toAgain'].includes(b.dataset.act)) return;
  if (b.dataset.act === 'auEdit') { const a = S.audits.find(x => x._id === b.dataset.id); if (!a) return; Object.assign(auditDraft, { editId: a._id, staffId: a.staffId, flight: a.flight, action: a.action || '', sup: a.sup, items: structuredClone(a.items || {}) }); location.hash = 'audit'; toast('Editing the audit of ' + a.name + '. Press Save when done.'); return; }
  const L = structuredClone(logOf()), T = L.takeover; if (!T) return;
  if (b.dataset.act === 'toUndo') {
    fDlg('Undo take-over', [{ k: 'why', label: `Take-over by ${T.by} at ${T.at} will be removed. Reason`, type: 'select', opts: ['Wrong account (previous supervisor still signed in)', 'Pressed by mistake', 'Other'] }], async v => {
      const al = allocOf(S.shift); if (T.setSup && al.sup === T.by) { const n = structuredClone(al); n.sup = ''; await saveAlloc(n); }
      const H = [...(L.takeHist || [])]; L.takeover = H.length ? H.pop() : null; L.takeHist = H; L.toUndo = [...(L.toUndo || []), { by: me() || '-', at: nowStamp(), was: T, why: v.why }];
      await saveLog(L); toast('Take-over undone. The right supervisor can now take over.'); }, { ok: 'Undo take-over' });
    return; }
  fDlg('Take over again (supervisor changed)', [{ k: 'note', label: `Current: ${T.by} since ${T.at}. Note (optional)`, ph: 'e.g. Supervisor left at 19:00, I took over' }], async v => {
    if ((me() || '') === T.by) throw new Error('You already hold this shift. Sign in with the new supervisor\'s account first.');
    const H = [...(L.takeHist || []), T]; L.takeHist = H; L.takeover = { by: me() || '-', at: nowStamp(), ...(v.note ? { note: v.note } : {}) };
    const al = allocOf(S.shift); if (me() && staffOf(S.func).some(s => s.name === me())) { const n = structuredClone(al); n.sup = me(); await saveAlloc(n); L.takeover.setSup = 1; }
    await saveLog(L); toast('Take-over recorded: ' + (me() || '-')); }, { ok: 'Take over' });
});
Object.assign(AR, { 'Undo take-over': 'إلغاء الاستلام', 'Take over again (supervisor changed)': 'استلام مرة أخرى (تغيير المشرف)', 'Supervisor changed? Take over again': 'تغير المشرف؟ استلم مرة أخرى', 'Take over': 'استلام', 'Earlier take-over: {i}': 'استلام سابق: {i}', 'Wrong account (previous supervisor still signed in)': 'حساب خاطئ (المشرف السابق ما زال مسجلاً)', 'Pressed by mistake': 'ضغطت بالخطأ', '✎ Edit': '✎ تعديل', 'Audit updated': 'تم تحديث التدقيق' });
/* ---------- 26DEC: standing hand-over items (e.g. technical aircraft O/G for weeks). repo/{id} kind:'standing' = { func, what, reg, loc, until ('' = until removed, else 'YYYY-MM-DDTHH:MM' Saudi time), by, at, checks: { 'date-shift': {by, at, note} }, hist: [], closed: {by, at, why} }
   Every shift's supervisor confirms each open item before handing over, until a supervisor removes it or its end time passes. ---------- */
S.standing = [];
{ const _sS = subscribe; subscribe = function () { _sS.apply(this, arguments); Store.watchQuery('repo', 'kind', 'standing', d => { S.standing = d || []; render(); }); }; }
const stKey = () => S.date + '-' + S.shift;
const ltNow = () => { const d = new Date(Date.now() + 3 * 3600e3); return d.toISOString().slice(0, 16); };
const stOpen = (f = S.func) => (S.standing || []).filter(x => x.func === f && !x.closed && (!x.until || x.until > ltNow()) && (x.startKey || '') <= stKey());
const stUntil = x => x.until ? 'until ' + x.until.replace('T', ' ') + ' LT' : 'until removed';
function stBlock() {
  const L = stOpen(), k = stKey();
  return `<div class="stand"><h3 style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">📌 Standing items <small class="mut">(${L.length})</small><button class="sm p" data-act="stAdd" style="margin-inline-start:auto">+ Add standing item</button></h3>
  ${L.length ? L.map(x => { const c = (x.checks || {})[k], last = Object.entries(x.checks || {}).filter(([q]) => q !== k).sort().pop(); return `<div class="ev"><div><label class="hoi ${c ? 'ok' : 'open'}" style="display:flex;gap:8px;align-items:flex-start"><input type="checkbox" data-act="stChk" data-id="${esc(x._id)}" ${c ? 'checked' : ''}> <span><b>${esc(x.what)}</b>${x.reg ? ` <span class="tag">${esc(x.reg)}</span>` : ''}${x.loc ? ` · 📍 ${esc(x.loc)}` : ''}<br><span class="sm">Still the same status this shift${c ? ` · ✓ ${stamp(c)}` : ''}</span></span></label>
    <div class="by">Since ${stamp(x)} · ${esc(stUntil(x))}${last ? ` · last checked ${stamp(last[1])}` : ''}${(x.hist || []).length ? ` · ${x.hist.length} update(s)` : ''}</div></div>
    <button class="sm ghost" data-act="stUpd" data-id="${esc(x._id)}" title="Status changed">✎</button><button class="sm ghost" data-act="stRm" data-id="${esc(x._id)}" title="Remove (resolved)">×</button></div>`; }).join('')
  : '<p class="mut sm" style="margin:0">Something that stays for days, like a technical aircraft on ground? Add it once. Every next supervisor confirms it at hand-over until someone removes it.</p>'}</div>`;
}
{ const _dT = draw; draw = function () { try { return _dT.apply(this, arguments); } finally { try { if (view === 'shift') { const h = $('#st-ho'); if (h && !h.querySelector('.stand')) h.insertAdjacentHTML('afterbegin', stBlock()); } } catch (e) { console.error('standing', e); } } }; }
new MutationObserver(() => { const h = document.getElementById('st-ho'); if (h && view === 'shift' && !h.querySelector('.stand')) { try { h.insertAdjacentHTML('afterbegin', stBlock()); } catch (e) {} } }).observe(document.documentElement, { childList: true, subtree: true });
{ const _hP = hoProblems; hoProblems = function (sh = S.shift, f = S.func) { const r = _hP.apply(this, arguments); if (sh === S.shift) { const k = S.date + '-' + sh; stOpen(f).filter(x => !(x.checks || {})[k]).forEach(x => r.block.push(['ho', `Standing item not confirmed: ${x.what}${x.reg ? ' (' + x.reg + ')' : ''}`])); } return r; }; }
const stSave = async (x, ch) => { const { _id, ...rest } = x; await Store.set('repo/' + _id, { ...rest, ...ch }); };
document.addEventListener('change', async ev => { const t = ev.target; if (!t.matches || !t.matches('[data-act=stChk]')) return; const x = S.standing.find(y => y._id === t.dataset.id); if (!x) return; const ch = { ...(x.checks || {}) }; if (t.checked) ch[stKey()] = { by: me() || supOf(S.shift, S.func) || '-', at: nowStamp() }; else delete ch[stKey()]; await stSave(x, { checks: ch }); });
document.addEventListener('click', async ev => {
  const b = ev.target.closest('[data-act]'); if (!b || !['stAdd', 'stUpd', 'stRm'].includes(b.dataset.act)) return;
  const x = b.dataset.id ? S.standing.find(y => y._id === b.dataset.id) : null;
  if (b.dataset.act === 'stAdd') return fDlg(`Add standing item · ${S.func}`, [
    { k: 'what', label: 'What (status)', req: 1, ph: 'e.g. Technical aircraft O/G, awaiting engine part' },
    { k: 'reg', label: 'Aircraft registration (optional)', ph: 'e.g. A6-EET' }, { k: 'loc', label: 'Location / parking (optional)', list: typeof standList === 'function' ? standList() : [], ph: 'e.g. 52' },
    { k: 'stay', label: 'Stays', type: 'select', opts: [['', 'Until a supervisor removes it'], ['d', 'Until a date and time']] }, { k: 'until', label: 'Until (Saudi time, only if a date is chosen)', type: 'datetime-local' }, byField()],
    async v => { if (v.stay === 'd' && !v.until) throw new Error('Pick the date and time, or choose "until removed"'); setMe(v.by);
      await Store.set('repo/st' + uid(), { kind: 'standing', func: S.func, what: v.what, reg: v.reg.toUpperCase(), loc: v.loc.toUpperCase(), until: v.stay === 'd' ? v.until : '', startKey: stKey(), by: v.by, at: nowStamp(), checks: { [stKey()]: { by: v.by, at: nowStamp() } }, hist: [] }); toast('Standing item added. Next shifts will confirm it at hand-over.'); }, { ok: 'Add' });
  if (!x) return;
  if (b.dataset.act === 'stUpd') return fDlg('Update standing item', [{ k: 'what', label: 'Status now', req: 1, val: x.what }, { k: 'loc', label: 'Location / parking', val: x.loc }, { k: 'stay', label: 'Stays', type: 'select', val: x.until ? 'd' : '', opts: [['', 'Until a supervisor removes it'], ['d', 'Until a date and time']] }, { k: 'until', label: 'Until (Saudi time)', type: 'datetime-local', val: x.until }],
    async v => { if (v.stay === 'd' && !v.until) throw new Error('Pick the date and time'); await stSave(x, { what: v.what, loc: v.loc.toUpperCase(), until: v.stay === 'd' ? v.until : '', hist: [...(x.hist || []), { what: x.what, loc: x.loc, by: me() || '-', at: nowStamp() }], checks: { ...(x.checks || {}), [stKey()]: { by: me() || '-', at: nowStamp(), note: 'updated' } } }); toast('Standing item updated'); });
  fDlg('Remove standing item', [{ k: 'why', label: `"${x.what}" will stop showing at hand-over. Reason`, req: 1, list: ['Aircraft serviceable / departed', 'Moved out of JED', 'Entered by mistake'], ph: 'e.g. Aircraft serviceable, departed as EK804' }],
    async v => { await stSave(x, { closed: { by: me() || '-', at: nowStamp(), why: v.why } }); toast('Standing item removed'); }, { ok: 'Remove' });
});
/* daily report: open standing items */
{ const _cT = ctxData; ctxData = function () { const c = _cT.apply(this, arguments); try { if (c) c.standing = ['LC', 'FIC'].flatMap(f => stOpen(f).map(x => `${f}: ${x.what}${x.reg ? ' (' + x.reg + ')' : ''}${x.loc ? ' @ ' + x.loc : ''} · since ${x.at} · ${stUntil(x)}`)); } catch (e) {} return c; }; }
Object.assign(AR, { 'Standing items': 'بنود مستمرة', '+ Add standing item': '+ إضافة بند مستمر', 'Add standing item · {i}': 'إضافة بند مستمر · {i}', 'What (status)': 'الوصف (الحالة)', 'Location / parking (optional)': 'الموقع / الموقف (اختياري)', 'Stays': 'يستمر', 'Until a supervisor removes it': 'حتى يحذفه أحد المشرفين', 'Until a date and time': 'حتى تاريخ ووقت محدد', 'Until (Saudi time, only if a date is chosen)': 'حتى (توقيت السعودية، عند اختيار تاريخ)', 'Update standing item': 'تحديث البند المستمر', 'Remove standing item': 'حذف البند المستمر', 'Status now': 'الحالة الآن', 'What is moved': 'ما الذي يتم نقله', 'A flight (with flight number)': 'رحلة (برقم رحلة)', 'Aircraft only (registration, no flight)': 'طائرة فقط (التسجيل بدون رحلة)', 'Aircraft registration': 'تسجيل الطائرة' });
/* ---------- Trip file cover ("Flight File Report", LC): filled from app data, staff check and complete, then print / PDF ----------
   Stored in tripfile/{date}-{fkey}.cover. Text read from scanned pages can be merged in through tcMerge(k, fields). */
/* hidden until Part 3 (trip file / e-filing testing) is switched on in Setup */
const tcOn = () => { try { return efOn(); } catch (e) { return false; } };
const TC_CK = [['ezfw', 'EZFW Dispatch'], ['ofp', 'Flight Plan (OFP) Received'], ['bbp', 'Baggage Build Up Plan Sent to BMA'], ['cgo', 'Cargo Information Received'], ['lir', 'LIR Released / NOTOC'], ['amvt', 'Arrival MVT Sent (within 5 min from AA)'], ['fuel', 'Fuel Figures Updated'], ['closed', 'Flight Closed/Finalized'], ['cross', 'Final Loading /LIR Cross Check'], ['ls', 'Load Sheet Released'], ['pd', 'Flight PD'], ['dmvt', 'Departure MVT Sent (within 5 min from Airborne)']];
const TC_DOC = [['msg', 'Operational Messages'], ['fueld', 'Fuel Docket'], ['lsd', 'Load Sheet (All Editions)'], ['lird', 'LIR (All Editions)'], ['gd', 'GD'], ['cgom', 'CGO Manifest'], ['lcck', 'LC Checklist (If Applicable)'], ['trcck', 'TRC Checklist (If Applicable)'], ['oth', 'Others']];
const TC_PAX = ['F', 'J', 'Y', 'INF'];
const tcFind = k => { for (const sh of ['A', 'B', 'C']) { const x = shiftFlights(sh).find(y => fKey(y) === k); if (x) return { x, sh }; } return { x: null, sh: S.shift }; };
const tcArr = x => { const A = ((S.dfs && S.dfs.arr) || []).filter(a => a.al === x.al && (!x.d || true));
  const m = A.filter(a => (x.reg && a.reg && a.reg === x.reg) || Math.abs(+a.no - +x.no) === 1).filter(a => a.std <= x.std || x.d).sort((a, b) => b.std - a.std);
  return m[0] || null; };
const tcNm = id => ((S.dir || {})[id] || {}).name || sn(id) || id;
const tcDay = iso => ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'][new Date(iso + 'T12:00:00Z').getUTCDay()];
function tcPrefill(k) {
  const { x, sh } = tcFind(k); if (!x) return null;
  const a = tcArr(x), iso = x.d ? addDays(S.date, 1) : S.date, dep = `${x.al}${x.no}`;
  const as = ((allocOf(sh, 'LC').assign || {})[k] || []).filter(z => z.role !== 'Shadow');
  const fl = (S.flog || []).filter(z => z.fkey === k).sort((p, q) => String(q.at).localeCompare(String(p.at)))[0] || {};
  const dl = (S.delays || []).filter(d => d.flt === dep).map(d => { const p = d.fic && (d.fic.code || d.fic.time) ? d.fic : d.lc || {}; return { code: p.code || '', amt: p.time || '', reason: p.reason || p.text || '' }; });
  const tot = dl.reduce((s, d) => s + (+d.amt || 0), 0);
  return { day: tcDay(iso), date: iso.split('-').reverse().join('/'), flt: a ? `${x.al}${a.no}/${x.no}` : dep, ac: x.ac || '', reg: x.reg || (a && a.reg) || '', route: [a && a.org, 'JED', x.dest].filter(Boolean).join('-'), park: x.stand || '', bag: '',
    sta: a ? hhmm(a.std) : '', ata: '', std: hhmm(x.std), atd: '', pin: {}, pout: {}, ck: { ls: fl.ls || '', dmvt: fl.mvt || '' }, docs: {}, dl: [0, 1, 2].map(i => dl[i] || { code: '', amt: '', reason: '' }), tot: tot ? String(tot) : '', rem: '',
    staff: as.map(z => tcNm(z.id)).join(', '), sup: supOf(sh, 'LC') || '', _sh: sh, _flt: dep };
}
/* merge text read from scans: only fills blanks, never overwrites what staff typed */
function tcMergeInto(c, f) { if (!f) return c; const put = (o, key, v) => { if (v != null && v !== '' && (o[key] == null || o[key] === '')) o[key] = String(v); };
  ['ac', 'reg', 'route', 'sta', 'ata', 'std', 'atd', 'park'].forEach(key => put(c, key, f[key]));
  ['pin', 'pout'].forEach(g => { c[g] = c[g] || {}; TC_PAX.forEach(p => put(c[g], p, (f[g] || {})[p])); });
  c.ck = c.ck || {}; Object.keys(f.ck || {}).forEach(key => put(c.ck, key, f.ck[key])); return c; }
const tcIn = (id, v, w, ph) => `<input data-tc="${id}" value="${esc(v == null ? '' : v)}" ${ph ? `placeholder="${esc(ph)}"` : ''} style="width:${w || '100%'};min-height:34px;font-size:15px;padding:3px 6px">`;
function tcDlg(k) {
  const t = tfOf(k), base = tcPrefill(k); if (!base) return toast('Flight not found in this day\'s schedule');
  const c = t && t.cover ? tcMergeInto({ ...base, ...t.cover }, null) : base; if (t && t.coverRead) tcMergeInto(c, t.coverRead);
  const g = (o, key) => (c[o] || {})[key] || '';
  openDlg(`<h3 style="margin:0">🗂 Trip file cover · ${esc(c._flt)}</h3><p class="sm mut" style="margin:2px 0 8px">Filled from the schedule, allocation, delays and the agent's flight log. Check it, complete the blanks, then print and file it. Times in UTC (Z).</p>
    <div class="fg" style="grid-template-columns:repeat(auto-fit,minmax(130px,1fr))">${[['day', 'Day'], ['date', 'Date'], ['flt', 'Flight number'], ['ac', 'A/C type'], ['reg', 'A/C registration'], ['route', 'Route'], ['park', 'Parking'], ['bag', 'Baggage rep']].map(([key, l]) => `<div class="f"><label>${l}</label>${tcIn(key, c[key])}</div>`).join('')}</div>
    <div class="fg" style="grid-template-columns:repeat(4,1fr);margin-top:6px">${[['sta', 'STA'], ['ata', 'ATA'], ['std', 'STD'], ['atd', 'ATD']].map(([key, l]) => `<div class="f"><label>${l} (Z)</label>${tcIn(key, c[key], '', 'HHMM')}</div>`).join('')}</div>
    <div class="scroll"><table class="stack" style="margin-top:6px"><thead><tr><th></th>${TC_PAX.map(p => `<th>${p}</th>`).join('')}</tr></thead><tbody>${[['pin', 'Pax in'], ['pout', 'Pax out']].map(([o, l]) => `<tr><td><b>${l}</b></td>${TC_PAX.map(p => `<td>${tcIn(o + '.' + p, g(o, p), '62px')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
    <details open style="margin-top:6px"><summary><b>Checklist times</b></summary><div class="fg" style="grid-template-columns:repeat(auto-fit,minmax(210px,1fr))">${TC_CK.map(([key, l]) => `<div class="f"><label>${esc(l)}</label>${tcIn('ck.' + key, g('ck', key), '', 'HHMM / ACARS')}</div>`).join('')}</div></details>
    <details style="margin-top:6px"><summary><b>Documents in / out</b></summary><table class="stack"><thead><tr><th>Document</th><th>In</th><th>Out</th></tr></thead><tbody>${TC_DOC.map(([key, l]) => `<tr><td>${esc(l)}</td>${['in', 'out'].map(io => `<td><select data-tc="docs.${key}.${io}" style="min-height:34px">${['', '✓', 'N/A'].map(o => `<option ${((c.docs || {})[key] || {})[io] === o ? 'selected' : ''}>${o}</option>`).join('')}</select></td>`).join('')}</tr>`).join('')}</tbody></table></details>
    <h4 style="margin:10px 0 4px">Delay</h4>${[0, 1, 2].map(i => `<div class="row" style="gap:6px;margin-bottom:4px"><span class="sm">DL${i + 1}</span>${tcIn(`dl.${i}.code`, c.dl[i].code, '70px', 'code')}${tcIn(`dl.${i}.amt`, c.dl[i].amt, '70px', 'min')}${tcIn(`dl.${i}.reason`, c.dl[i].reason, '', 'reason')}</div>`).join('')}
    <div class="fg"><div class="f"><label>Total delay (min)</label>${tcIn('tot', c.tot)}</div><div class="f"><label>Remarks</label>${tcIn('rem', c.rem)}</div><div class="f"><label>LC staff</label>${tcIn('staff', c.staff)}</div><div class="f"><label>Supervisor</label>${tcIn('sup', c.sup)}</div></div>
    <div class="row" style="justify-content:flex-end;flex-wrap:wrap;margin-top:10px"><button type="button" class="ghost" id="dCancel">Close</button><button type="button" class="ghost" data-tcp="1">🖨 Print / PDF</button><button class="p">Save</button></div>`, async () => { await tcSave(k, tcRead()); toast('Trip file cover saved'); });
  const d = $('#dlg'), b = d.querySelector('[data-tcp]');
  if (b) b.onclick = async () => { const v = tcRead(); try { await tcSave(k, v); } catch (e) {} tcPrint(v); };
  function tcRead() { const v = JSON.parse(JSON.stringify(c)); d.querySelectorAll('[data-tc]').forEach(el => { const p = el.dataset.tc.split('.'); let o = v; for (let i = 0; i < p.length - 1; i++) { o[p[i]] = o[p[i]] || (/^\d+$/.test(p[i + 1]) ? [] : {}); o = o[p[i]]; } o[p[p.length - 1]] = el.value.trim(); }); return v; }
}
async function tcSave(k, v) { const { _sh, _flt, ...cover } = v; cover.by = tfBy(); cover.at = nowStamp(); await tfTouch(k, _sh, 'LC', _flt, 'cover', 'Trip file cover saved', { cover }); }
function tcHtml(c) {
  const td = (v, a = '') => `<td ${a}>${esc(v == null ? '' : v)}</td>`, g = (o, key) => (c[o] || {})[key] || '', dc = (key, io) => ((c.docs || {})[key] || {})[io] || '';
  const ck = TC_CK.map(([key, l], i) => [l, g('ck', key), TC_DOC[i]]);
  return `<div class="tcv"><div class="tch">${typeof BRAND !== 'undefined' && BRAND.logoColor ? `<img src="${BRAND.logoColor}" alt="SGS">` : '<b>SGS</b>'}<span>Load Control Department</span></div>
  <table class="tct"><tr><th colspan="8" class="tcti">Flight File Report</th></tr>
  <tr><td colspan="4"><i>DAY:</i> ${esc(c.day)}</td><td colspan="4"><i>DATE:</i> ${esc(c.date)}</td></tr>
  <tr><td colspan="3"><i>Flight Number:</i><br><b>${esc(c.flt)}</b></td><td colspan="2"><i>A/C Type:</i><br><b>${esc(c.ac)}</b></td><td colspan="3"><i>A/C Registration:</i><br><b>${esc(c.reg)}</b></td></tr>
  <tr><td colspan="3"><i>Route:</i><br><b>${esc(c.route)}</b></td><td colspan="2"><i>Parking:</i><br><b>${esc(c.park)}</b></td><td colspan="3"><i>Baggage Rep:</i><br><b>${esc(c.bag)}</b></td></tr>
  <tr><th colspan="4">ARRIVAL</th><th colspan="4">DEPARTURE</th></tr>
  <tr><th colspan="2">STA</th><th colspan="2">ATA</th><th colspan="2">STD</th><th colspan="2">ATD</th></tr>
  <tr class="big">${['sta', 'ata', 'std', 'atd'].map(key => `<td colspan="2">${esc(c[key] || '')}${c[key] ? ' Z' : ''}</td>`).join('')}</tr>
  <tr><th colspan="4">PAX IN</th><th colspan="4">PAX OUT</th></tr>
  <tr>${['F/CLS', 'J/CLS', 'Y/CLS', 'INF', 'F/CLS', 'J/CLS', 'Y/CLS', 'INF'].map(h => `<th class="sm">${h}</th>`).join('')}</tr>
  <tr class="big">${TC_PAX.map(p => td(g('pin', p))).join('')}${TC_PAX.map(p => td(g('pout', p))).join('')}</tr>
  <tr><th colspan="4">Checklist</th><th colspan="4">Documents</th></tr>
  <tr><th colspan="3">Activity</th><th>Time</th><th colspan="2">&nbsp;</th><th>In</th><th>Out</th></tr>
  ${ck.map(([l, v, dd]) => `<tr><td colspan="3">${esc(l)}</td>${td(v)}${dd ? `<td colspan="2">${esc(dd[1])}</td>${td(dc(dd[0], 'in'))}${td(dc(dd[0], 'out'))}` : '<td colspan="4" class="blank"></td>'}</tr>`).join('')}
  <tr><th colspan="2">Delay (Code/Amount)</th>${(c.dl || []).slice(0, 3).map((d, i) => `<td colspan="2">DL${i + 1} ${esc([d.code, d.amt].filter(Boolean).join(' / '))}</td>`).join('')}</tr>
  <tr><th colspan="2">Delay Reason</th>${(c.dl || []).slice(0, 3).map((d, i) => `<td colspan="2">DL${i + 1} ${esc(d.reason || '')}</td>`).join('')}</tr>
  <tr><th colspan="2">Total Delay</th>${td(c.tot, 'colspan="2"')}<td colspan="4"><i>Remarks:</i> ${esc(c.rem || '')}</td></tr>
  <tr><th colspan="4">NAME &amp; SIGN OF LC STAFF</th><th colspan="4">NAME &amp; SIGN OF SUPERVISOR</th></tr>
  <tr class="sig"><td colspan="4">${esc(c.staff || '')}</td><td colspan="4">${esc(c.sup || '')}</td></tr></table>
  <p class="tcf">Prepared in the LC &amp; FIC Shift System${c.by ? ' by ' + esc(c.by) : ''}${c.at ? ' · ' + esc(c.at) : ''}. Check against the documents before signing.</p></div>`;
}
const TC_CSS = `.tcv{font:12px Arial,sans-serif;color:#000;padding:18px 26px}.tch{display:flex;align-items:center;gap:40px;margin-bottom:6px}.tch img{height:30px}.tch span{font-size:16px;font-weight:700}
.tct{width:100%;border-collapse:collapse;table-layout:fixed}.tct td,.tct th{border:1px solid #000;padding:6px 5px;vertical-align:top;font-size:11.5px}.tct th{background:#d9d9d9;text-align:center;color:#000!important;font-weight:700}.tcti{font-size:15px;background:#fff!important}
.tct tr.big td{font-size:16px;text-align:center;height:26px}.tct tr.sig td{height:46px;font-size:14px}.tct .blank{background:#f2f2f2}.tct .sm{font-size:10px}.tct i{font-style:normal;font-weight:700;font-size:10.5px}.tcf{font-size:9px;color:#555;margin-top:6px}`;
async function tcPrint(c) {
  const box = document.createElement('div'); box.innerHTML = `<style>${TC_CSS}</style>${tcHtml(c)}`;
  const fn = `Trip_file_cover_${String(c.flt).replace(/[^A-Za-z0-9]/g, '_')}_${(c.date || '').replace(/\//g, '')}`;
  toast('Making the PDF…'); try { save(fn + '.pdf', await docPdf(box, fn, 'Flight File Report · ' + c.flt)); }
  catch (e) { toast('PDF not made: ' + (e.message || e)); }
}
document.addEventListener('click', ev => { const b = ev.target.closest('[data-act="tcFl"]'); if (!b || !tcOn()) return; ev.preventDefault(); const dd = b.closest('details'); if (dd) dd.open = false; tcDlg(b.dataset.k); });
/* trip file dialog: cover button for agent and supervisor */
{ const _td2 = tfDlg; tfDlg = function (k) { _td2(k); const row = $('#dlg').querySelector('.row:last-child'); if (row && tcOn() && tcFind(k).x) row.insertAdjacentHTML('afterbegin', `<button type="button" class="ghost" data-act="tcFl" data-k="${esc(k)}">🗂 Cover</button>`); }; }
/* agent page: cover button beside Scan */
{ const _tb = tfBtn; tfBtn = function (f, sh, func) { const h = _tb(f, sh, func); return h && tcOn() && func === 'LC' && !f.task && !f.grp ? h + `<button class="sm ghost" data-act="tcFl" data-k="${esc(f.k)}">🗂 Trip file cover</button>` : h; }; }
Object.assign(AR, { 'Trip file cover': 'غلاف ملف الرحلة', '🗂 Trip file cover': '🗂 غلاف ملف الرحلة', '🗂 Cover': '🗂 الغلاف', '🖨 Print / PDF': '🖨 طباعة / PDF', 'Trip file cover saved': 'تم حفظ غلاف ملف الرحلة', 'Checklist times': 'أوقات قائمة التحقق', 'Documents in / out': 'المستندات الواردة / الصادرة', 'Pax in': 'الركاب القادمون', 'Pax out': 'الركاب المغادرون' });
/* ---------- free text reading of scanned pages (Tesseract, bundled in lib/ocr, runs on the device: no AI, no credits) ----------
   Reads typed telex pages: LDM (pax by class + infants, reg), MVT (AA on-block = ATA, AD off-block = ATD), loadsheet (pax out, reg).
   Results only fill blank boxes on the cover; staff check every value before printing. */
function tcParse(txt) {
  const T = String(txt || '').toUpperCase().replace(/[|~_]/g, ' '), out = { pin: {}, pout: {}, ck: {} }, num = s => String(s).replace(/O/g, '0').replace(/[IL]/g, '1').replace(/S/g, '5').replace(/B/g, '8');
  const cls = (cfg, arr) => { const L = (cfg || '').match(/[FJY]/g) || (arr.length >= 3 ? ['F', 'J', 'Y'] : arr.length === 2 ? ['J', 'Y'] : ['Y']); const o = {}; arr.forEach((v, i) => { if (L[i]) o[L[i]] = String(+v); }); return o; };
  // LDM: -STN.M/F/C/I.0.T...<newline>.PAX/a/b/c   (STN = JED -> inbound, else outbound)
  const ldm = /-([A-Z]{3})\.(\d{1,3})\/(\d{1,3})\/(\d{1,3})\/(\d{1,3})\.[\s\S]{0,160}?\.?PAX\/(\d{1,3})(?:\s*\/\s*(\d{1,3}))?(?:\s*\/\s*(\d{1,3}))?/g; let m;
  while ((m = ldm.exec(T))) { const head = T.slice(Math.max(0, m.index - 160), m.index), cfg = (head.match(/(\d{1,3}F\/?)?\d{1,3}J\/?\d{1,3}Y/g) || []).pop() || '';
    const g = m[1] === 'JED' ? 'pin' : 'pout', p = cls(cfg, [m[6], m[7], m[8]].filter(v => v != null)); p.INF = String(+m[5]);
    Object.keys(p).forEach(c => { if (out[g][c] == null) out[g][c] = p[c]; });
    const rg = head.match(/\/\d{1,2}\.([A-Z0-9]{1,2}-?[A-Z0-9]{3,4})\./); if (rg && /\d/.test(rg[1]) && !out.reg) out.reg = rg[1]; }
  // loadsheet: "PAX 3/ 44/ 382" (outbound) when no outbound LDM was read
  const ls = T.match(/LOADSHE[EI]?T[\s\S]{0,900}?\bPAX\s+(\d{1,3})\/\s*(\d{1,3})(?:\/\s*(\d{1,3}))?/);
  if (ls && !Object.keys(out.pout).length) out.pout = cls('', [ls[1], ls[2], ls[3]].filter(v => v != null));
  // MVT: header "... <STN> MOVEMENT MESSAGE" names the flight's origin. AD (off-block/airborne) counts only from JED, AA (touchdown/on-block) only from another station.
  const hm = s => { const v = num(s).slice(2, 6); return +v.slice(0, 2) < 24 && +v.slice(2) < 60 ? v : ''; };
  const hd = [...T.matchAll(/([A-Z0-9]{3})\s+MOV[A-Z]*\s+ME[A-Z]*/g)];
  hd.forEach((h, i) => { const seg = T.slice(h.index + h[0].length, i + 1 < hd.length ? hd[i + 1].index : T.length), jed = /^JE/.test(h[1]) || /FD[^\n]{0,30}\.\s*JED\b/.test(seg.slice(0, 260));
    const ad = seg.match(/\bAD\s*[^A-Z0-9\n]{0,3}([0-9OISLB]{6})(?:\s*\/\s*([0-9OISLB]{6}))?/), aa = seg.match(/\bAA\s*[^A-Z0-9\n]{0,3}([0-9OISLB]{6})(?:\s*\/\s*([0-9OISLB]{6}))?/);
    if (jed && ad && !out.atd) out.atd = hm(ad[1]); if (!jed && aa && aa[2] && !out.ata) out.ata = hm(aa[2]); /* on-block only; touchdown alone is not ATA */ });
  return out;
}
const tcMergeRead = (a, b) => { const o = JSON.parse(JSON.stringify(a || { pin: {}, pout: {}, ck: {} })); ['reg', 'ata', 'atd'].forEach(k => { if (!o[k] && b[k]) o[k] = b[k]; }); ['pin', 'pout'].forEach(g => { o[g] = o[g] || {}; Object.keys(b[g] || {}).forEach(c => { if (o[g][c] == null) o[g][c] = b[g][c]; }); }); return o; };
/* clean a photo for reading: grey, upscale small pages, local threshold (dot-matrix print on lined paper) */
async function tcPrep(url) {
  const im = await new Promise((ok, no) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = () => no(new Error('page image did not load')); i.src = url; });
  const sc = im.naturalWidth < 1700 ? 2 : 1, W = im.naturalWidth * sc, H = im.naturalHeight * sc, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d'); g.drawImage(im, 0, 0, W, H); const d = g.getImageData(0, 0, W, H), px = d.data, n = W * H, gr = new Uint8Array(n);
  for (let i = 0; i < n; i++) gr[i] = (px[4 * i] * 77 + px[4 * i + 1] * 150 + px[4 * i + 2] * 29) >> 8;
  const I = new Uint32Array((W + 1) * (H + 1)); for (let y = 0; y < H; y++) { let s = 0; for (let x = 0; x < W; x++) { s += gr[y * W + x]; I[(y + 1) * (W + 1) + x + 1] = I[y * (W + 1) + x + 1] + s; } }
  const r = 20; for (let y = 0; y < H; y++) { const y0 = Math.max(0, y - r), y1 = Math.min(H, y + r + 1); for (let x = 0; x < W; x++) { const x0 = Math.max(0, x - r), x1 = Math.min(W, x + r + 1);
    const m = (I[y1 * (W + 1) + x1] - I[y0 * (W + 1) + x1] - I[y1 * (W + 1) + x0] + I[y0 * (W + 1) + x0]) / ((y1 - y0) * (x1 - x0)), v = gr[y * W + x] < m - 12 ? 0 : 255, j = 4 * (y * W + x); px[j] = px[j + 1] = px[j + 2] = v; } }
  g.putImageData(d, 0, 0); return cv;
}
let tcWorker = null;
async function tcOcr() {
  if (tcWorker) return tcWorker;
  const base = new URL('lib/ocr/', location.href).href;
  if (typeof Tesseract === 'undefined') await new Promise((ok, no) => { const s = document.createElement('script'); s.src = base + 'tesseract.min.js'; s.onload = ok; s.onerror = () => no(new Error('text reader did not load')); document.head.appendChild(s); });
  tcWorker = await Tesseract.createWorker('eng', 1, { workerPath: base + 'worker.min.js', corePath: base, langPath: base, gzip: true });
  return tcWorker;
}
async function tcReadScans(k, onStep) {
  const sc = tfScans(k), st = await scanStore(); if (!st) throw new Error('Scanned files are not available in this view');
  const pages = []; sc.forEach(s => s.pages.forEach(p => pages.push(p))); if (!pages.length) throw new Error('No scanned documents on this flight yet');
  const w = await tcOcr(); let res = { pin: {}, pout: {}, ck: {} }, i = 0;
  for (const p of pages) { onStep && onStep(++i, pages.length); try { const cv = await tcPrep(await st.url(p.id)); const r = await w.recognize(cv); res = tcMergeRead(res, tcParse(r.data.text)); } catch (e) {} }
  return res;
}
/* cover dialog: "Read from scans" */
{ const _tc = tcDlg; tcDlg = function (k) { _tc(k); const row = $('#dlg').querySelector('.row:last-child'); if (!row || !tcOn()) return;
  row.insertAdjacentHTML('afterbegin', `<button type="button" class="ghost" id="tcRead" title="Reads the typed telex pages (MVT, LDM, loadsheet) on this device. Free, no AI. Fills blank boxes only.">🔍 Read from scans</button>`);
  $('#tcRead').onclick = async () => { const b = $('#tcRead'); b.disabled = true;
    try { const r = await tcReadScans(k, (i, n) => { b.textContent = `Reading page ${i} of ${n}…`; });
      const d = $('#dlg'); let n = 0; const put = (sel, v) => { const el = d.querySelector(`[data-tc="${sel}"]`); if (el && !el.value && v) { el.value = v; el.style.background = 'var(--warnbg,#fff6d6)'; n++; } };
      ['reg', 'ata', 'atd'].forEach(f => put(f, r[f])); ['pin', 'pout'].forEach(g => TC_PAX.forEach(c => put(`${g}.${c}`, (r[g] || {})[c])));
      const t = tfOf(k); if (t) await tfSave(t, { coverRead: r }, 'coverRead', 'Text read from scans');
      toast(n ? `${n} box(es) filled from the scans (yellow). Check them against the documents.` : 'Nothing new could be read. Fill the boxes by hand.');
    } catch (e) { toast('Could not read: ' + (e.message || e)); }
    b.disabled = false; b.textContent = '🔍 Read from scans'; };
}; }
Object.assign(AR, { '🔍 Read from scans': '🔍 قراءة من المستندات الممسوحة', 'Nothing new could be read. Fill the boxes by hand.': 'لم تتم قراءة بيانات جديدة. أكمل الخانات يدوياً.' });
/* ---------- language switch must never lose work (supervisor report 27DEC) ----------
   The switch reloads the page. Before it does: refuse while a form is open, send any allocation change still waiting to save,
   and remember the date, shift, function, page and every typed-but-unsaved field. After the reload they are put back. */
const LANG_KEEP = 'sgs-langkeep';
{ try { const k = JSON.parse(sessionStorage.getItem(LANG_KEEP) || 'null');
  if (k && Date.now() - k.t < 5 * 60e3) { if (k.date) S.date = k.date; if (k.shift) S.shift = k.shift; if (k.func && FUNCS[k.func]) S.func = k.func; window.__langKeep = k; }
  else sessionStorage.removeItem(LANG_KEEP); } catch (e) {} }
async function langSwitch() {
  const d = $('#dlg'); if (d && d.open) return toast(LANG === 'ar' ? 'احفظ النموذج المفتوح أو أغلقه أولاً، ثم غيّر اللغة' : 'Save or close the open form first, then change the language');
  const a = document.activeElement; if (a && a.blur) a.blur();
  await new Promise(r => setTimeout(r, 80)); /* let a field's change/blur handler run */
  try { /* send allocation saves that are still waiting on their 600 ms timer */
    const pend = Object.keys(saveT).filter(k => saveT[k]); for (const sh of pend) { clearTimeout(saveT[sh]); saveT[sh] = null; const al = S.alloc[S.func + sh] || Object.values(S.alloc).find(x => x && x.shift === sh); if (al) await Store.set(`alloc/${al.date}-${al.func}-${al.shift}`, al); }
  } catch (e) { return toast('Not saved yet, so the language was not changed: ' + (e.message || e)); }
  const typed = []; $('#main').querySelectorAll('input,select,textarea').forEach(el => { const k = fKeyOf(el); if (!k || /password|file/.test(el.type)) return; if (dirtyV.has(k)) typed.push([k, dirtyV.get(k)]); });
  const open = [...$('#main').querySelectorAll('details[open]')].map(x => x.id || '').filter(Boolean);
  try { sessionStorage.setItem(LANG_KEEP, JSON.stringify({ t: Date.now(), date: S.date, shift: S.shift, func: S.func, view, hash: location.hash, typed, open, y: window.scrollY })); localStorage.setItem('sgs-lang', LANG === 'ar' ? 'en' : 'ar'); } catch (e) {}
  location.reload();
}
{ const b = document.getElementById('langBtn'); if (b) b.onclick = langSwitch; } /* setupLang() already ran in part 26 */
/* after the reload: put typed values back once the page has its data, then forget them */
{ const _d = draw; let done = false; draw = function () { _d.apply(this, arguments); const k = window.__langKeep; if (done || !k || !SESSION || S.mode === 'connecting') return;
  done = true; window.__langKeep = null; try { sessionStorage.removeItem(LANG_KEEP); } catch (e) {}
  if (k.view && k.view !== view && VIEWS[k.view]) { view = k.view; try { history.replaceState(null, '', k.hash || '#' + k.view); } catch (e) {} }
  setTimeout(() => { (k.typed || []).forEach(([key, v]) => dirtyV.set(key, v)); dirtyView = [view, S.date, S.shift, S.func].join('|'); keepDirty();
    (k.open || []).forEach(id => { const x = document.getElementById(id); if (x) x.open = true; }); if (k.y) window.scrollTo(0, k.y); }, 400); }; }
/* ---------- Ramp shift reports (draft, admin-only tab #ramp) ----------
   Built from the Ramp Supervisor and Ramp Coordinator email reports (26DEC). Two levels: coordinators (one per location) report to the
   shift supervisor; the supervisor's report pulls in the coordinators, reviews each one (reviewed / returned with a note) and can correct it.
   fsurvey/{id} { kind:'ramprep', type:'sup'|'co', date, month, shift, loc, name, prn, f:{...}, by, at, edBy, edAt, rev:{st,by,at,note}, hist[] } */
const RR_LOC = [['NEW', 'New airport', 'المطار الجديد'], ['OLD', 'Old airport', 'المطار القديم'], ['XY', 'flynas', 'طيران ناس'], ['TK', 'Turkish Airlines', 'الخطوط التركية']];
const RR_YN = [['', '-'], ['yes', 'Yes / نعم'], ['no', 'No / لا'], ['na', 'N/A']];
/* [key, English, Arabic, type, extra] ; type: t text, a textarea, n number, h time HHMM, yn yes/no, s section heading */
const RR_SUP = [
  ['_1', 'Coordinators', 'المنسقين', 's'],
  ['coNEW', 'New airport coordinator', 'منسق المطار الجديد', 't'], ['coOLD', 'Old airport coordinator', 'منسق المطار القديم', 't'], ['coXY', 'flynas coordinator', 'منسق طيران ناس', 't'], ['coTK', 'Turkish Airlines coordinator', 'منسق الخطوط التركية', 't'],
  ['_2', 'Shift numbers', 'أعداد النوبة', 's'],
  ['nShift', 'Shift staff', 'أعداد النوبة', 'n'], ['nBag', 'Baggage representatives', 'أعداد ممثلي الأمتعة', 'n'], ['nOps', 'Equipment operators', 'أعداد مشغلي المعدات', 'n'], ['nLab', 'Labour', 'أعداد العمالة', 't', 'e.g. 34-77'],
  ['absent', 'Absence (PRNs, notes)', 'الغياب', 'a', 'e.g. 15043780 15047441 … 07 GW'],
  ['_3', 'Notes', 'الملاحظات', 's'],
  ['opsNote', 'Operational notes', 'الملاحظات التشغيلية', 'a'], ['dlyFlt', 'Delayed flights', 'الرحلات المتأخرة', 'a'], ['safety', 'Safety notes', 'ملاحظات السلامة', 'a'], ['general', 'General notes', 'ملاحظات عامة', 'a'],
  ['opsReq', 'Operational requirements', 'المتطلبات التشغيلية', 'a'], ['incident', 'Incidents or reports, and action taken', 'الحوادث أو البلاغات والإجراءات المتبعة', 'a'],
  ['_4', 'Checks', 'التحقق', 's'],
  ['qSafety', 'Safety tools complete for all flights?', 'هل قمت بالتأكد من اكتمال أدوات السلامة لجميع الرحلات؟', 'yn'],
  ['qLir', 'All operators assigned to wide-body aircraft have a copy of the LIR?', 'هل جميع المشغلين المعينين على الطائرات ذات البدن العريض لديهم نسخة من LIR؟', 'yn'],
  ['qNet', 'flynas XY643 and XY555 baggage hold net secured?', 'هل قمت بالتأكد من تأمين شبك مستودع الأمتعة لرحلة فلاي ناس XY643 و XY555؟', 'yn'],
  ['_5', 'Shift handover', 'تسليم النوبة', 's'],
  ['car', 'Vehicle number', 'رقم السيارة', 't', 'e.g. 148'], ['carIn', 'Vehicle received (LT)', 'وقت استلام السيارة', 'h'], ['carOut', 'Vehicle handed over (LT)', 'وقت تسليم السيارة', 'h'],
  ['hoTo', 'Shift handed over to supervisor', 'تم تسليم النوبة للمشرف', 't'],
  ['next', 'Recommendations for the next shift', 'التوصيات للنوبة التالية', 'a']];
const RR_CO = [
  ['_1', 'Baggage delays', 'تأخير الأمتعة', 's'],
  ['dlyFlt', 'Delayed flights (tunnel report)', 'الرحلات المتأخرة حسب تقرير النفق', 'a'], ['dlyWhy', 'Reasons for baggage delay', 'أسباب تأخير الأمتعة', 'a'],
  ['_2', 'Non-powered equipment handed over', 'المعدات غير المقودة', 's'],
  ['dollies', 'Container dollies handed over', 'حاملات الحاويات التي تم تسليمها', 'n'], ['carts', 'Baggage carts handed over', 'العربيات التي تم تسليمها', 'n'],
  ['_3', 'Checks and notes', 'الملاحظات والمتطلبات التشغيلية', 's'],
  ['qSafety', 'Safety tools complete and safety procedures followed by all staff?', 'هل قمت بالتأكد من اكتمال أدوات السلامة واتباع إجراءات السلامة لجميع الموظفين؟', 'yn'],
  ['qEmpty', 'Empty containers and carts removed from the aircraft stand?', 'هل تم سحب الحاويات الفارغة والعربيات من موقف الطائرة؟', 'yn'],
  ['qSecure', 'Dollies and carts secured?', 'هل تم تأمين حاملات الحاويات والعربيات؟', 'yn'],
  ['general', 'General notes', 'ملاحظات عامة', 'a'], ['safety', 'Safety notes', 'ملاحظات السلامة', 'a'], ['opsReq', 'Operational requirements', 'المتطلبات التشغيلية', 'a'],
  ['_4', 'Shift handover', 'تسليم النوبة', 's'],
  ['car', 'Vehicle number', 'رقم السيارة', 't', 'e.g. 071'], ['carIn', 'Vehicle received (LT)', 'وقت استلام السيارة', 'h'], ['carOut', 'Vehicle handed over (LT)', 'وقت تسليم السيارة', 'h'],
  ['hoTo', 'Shift handed over to coordinator', 'تم تسليم النوبة للمنسق', 't'],
  ['next', 'Recommendations for the next shift', 'التوصيات للنوبة التالية', 'a']];
let rrList = null;
const rrAll = () => (rrList || []).filter(r => r.kind === 'ramprep');
const rrOf = (type, date = S.date, shift = S.shift) => rrAll().filter(r => r.type === type && r.date === date && r.shift === shift);
const rrLocName = k => { const l = RR_LOC.find(x => x[0] === k); return l ? l[1] : (k === 'ALL' ? 'All' : k || ''); };
const rrLbl = x => `${x[1]} · ${x[2]}`;
const rrVal = (x, v) => x[3] === 'yn' ? ({ yes: 'Yes · نعم', no: 'No · لا', na: 'N/A' }[v] || '') : (v || '');
function rrWatch() { if (rrList) return; rrList = []; Store.watchQuery('fsurvey', 'kind', 'ramprep', d => { rrList = d; if (view === 'ramp') render(); }); }
function rrForm(type, r, loc) {
  const F = type === 'sup' ? RR_SUP : RR_CO, f = (r && r.f) || {};
  if (type === 'sup' && !r) rrOf('co').forEach(c => { if (!f['co' + c.loc]) f['co' + c.loc] = c.name; }); /* coordinators who already reported this shift */
  const inp = x => { const id = 'rr-' + x[0], v = f[x[0]] == null ? '' : f[x[0]], ph = x[4] ? `placeholder="${esc(x[4])}"` : '';
    if (x[3] === 'a') return `<textarea id="${id}" rows="2" ${ph}>${esc(v)}</textarea>`;
    if (x[3] === 'yn') return `<select id="${id}">${RR_YN.map(([k, t]) => `<option value="${k}" ${v === k ? 'selected' : ''}>${t}</option>`).join('')}</select>`;
    return `<input id="${id}" ${x[3] === 'n' ? 'inputmode="numeric"' : ''} ${x[3] === 'h' ? 'inputmode="numeric" maxlength="4" placeholder="HHMM"' : ph} value="${esc(v)}">`; };
  const locSel = type === 'co' ? `<div class="f"><label for="rr-loc">Location · الموقع التشغيلي</label><select id="rr-loc" required>${RR_LOC.map(([k, en, ar]) => `<option value="${k}" ${(r ? r.loc : loc) === k ? 'selected' : ''}>${en} · ${ar}</option>`).join('')}</select></div>`
    : `<div class="f"><label for="rr-loc">Location · الموقع التشغيلي</label><input id="rr-loc" value="${esc(r ? r.loc : 'ALL')}"></div>`;
  openDlg(`<h3 style="margin:0">${type === 'sup' ? 'Ramp supervisor shift report · تقرير مشرف النوبة' : 'Ramp coordinator report · تقرير المنسق'}</h3>
    <p class="sm mut" style="margin:2px 0 8px">${esc(fmtD(S.date))} · shift ${esc(S.shift)}${r ? ` · saved by ${esc(r.by)} ${esc(r.at)}` : ''}</p>
    <div class="fg">${locSel}<div class="f"><label for="rr-name">${type === 'sup' ? 'Supervisor name · اسم المشرف' : 'Coordinator name · الاسم'}</label><input id="rr-name" required value="${esc(r ? r.name : '')}"></div>
    <div class="f"><label for="rr-prn">PRN · الرقم الوظيفي</label><input id="rr-prn" inputmode="numeric" value="${esc(r ? r.prn : '')}"></div></div>
    ${F.map(x => x[3] === 's' ? `<h4 style="margin:12px 0 4px">${esc(rrLbl(x))}</h4>` : `<div class="f"><label for="rr-${x[0]}">${esc(rrLbl(x))}</label>${inp(x)}</div>`).join('')}
    <div class="row dlgact" style="justify-content:flex-end"><button type="button" class="ghost" id="dCancel">Cancel</button><button class="p">Save report</button></div>`, async () => {
    const name = $('#rr-name').value.trim(); if (!name) throw new Error('Write the name');
    const v = {}; F.filter(x => x[3] !== 's').forEach(x => { v[x[0]] = $('#rr-' + x[0]).value.trim(); if (x[3] === 'h' && v[x[0]] && !/^\d{3,4}$/.test(v[x[0]])) throw new Error(x[1] + ': write the time as HHMM'); });
    const lc = $('#rr-loc').value.trim() || 'ALL', by = me() || SESSION.name;
    if (type === 'co' && !r && rrOf('co').some(c => c.loc === lc)) throw new Error(rrLocName(lc) + ' already has a coordinator report this shift: open it and edit');
    const base = r ? (({ _id, ...x }) => x)(r) : { kind: 'ramprep', type, date: S.date, month: S.date.slice(0, 7), shift: S.shift, by, at: nowStamp() };
    const rec = { ...base, loc: lc, name, prn: $('#rr-prn').value.trim(), f: v };
    if (r) { rec.hist = [...(r.hist || []), { f: r.f, name: r.name, by: r.edBy || r.by, at: r.edAt || r.at }]; rec.edBy = by; rec.edAt = nowStamp(); if (r.rev && r.rev.st === 'ret') rec.rev = { ...r.rev, st: 'fixed' }; }
    await Store.set('fsurvey/' + (r ? r._id : `rr-${type}-${S.date}-${S.shift}-${type === 'co' ? lc : 'SUP'}`), rec); toast('Report saved');
  });
}
function rrPaper(r) {
  const F = r.type === 'sup' ? RR_SUP : RR_CO, f = r.f || {};
  const rows = F.map(x => x[3] === 's' ? `<tr><th colspan="2" style="background:#e8eef5">${esc(rrLbl(x))}</th></tr>` : f[x[0]] ? `<tr><td style="width:45%">${esc(x[1])}<br><span dir="rtl" style="color:#555">${esc(x[2])}</span></td><td>${esc(rrVal(x, f[x[0]])).replace(/\n/g, '<br>')}</td></tr>` : '').join('');
  return `<div class="doc"><h2 style="margin:0 0 4px">${r.type === 'sup' ? 'Shift supervisor report · تقرير مشرف النوبة' : 'Shift coordinator report · تقرير المنسق'}</h2>
    <p class="meta">Date ${esc(r.date)} · Shift ${esc(r.shift)} · ${esc(rrLocName(r.loc))} · ${esc(r.name)} ${esc(r.prn || '')}</p><table class="tbl">${rows}</table>
    ${r.rev ? `<p class="sm">Supervisor review: ${esc({ ok: 'Reviewed', ret: 'Returned', fixed: 'Corrected after return' }[r.rev.st] || '')} by ${esc(r.rev.by)} · ${esc(r.rev.at)}${r.rev.note ? ' · ' + esc(r.rev.note) : ''}</p>` : ''}
    <p class="sm" style="color:#666">Entered by ${esc(r.by)} · ${esc(r.at)}${r.edBy ? ` · edited by ${esc(r.edBy)} ${esc(r.edAt)}` : ''}</p></div>`;
}
function rrText(r) { const F = r.type === 'sup' ? RR_SUP : RR_CO, f = r.f || {};
  return [`${r.type === 'sup' ? 'SHIFT SUPERVISOR REPORT' : 'SHIFT COORDINATOR REPORT'} · Date ${r.date} · Shift ${r.shift} · ${rrLocName(r.loc)} · ${r.name} ${r.prn || ''}`, ...F.map(x => x[3] === 's' ? `\n== ${x[1]} / ${x[2]}` : f[x[0]] ? `${x[1]} / ${x[2]}: ${rrVal(x, f[x[0]])}` : '').filter(Boolean)].join('\n'); }
function rrShow(id) { const r = rrAll().find(x => x._id === id); if (!r) return;
  openDlg(`<div class="paper" style="max-height:60vh;overflow:auto">${rrPaper(r)}</div><div class="row dlgact" style="justify-content:flex-end"><button type="button" class="ghost" id="dCancel">Close</button><button type="button" class="ghost" id="rrCopy">Copy text</button><button type="button" class="ghost" id="rrPdf">Download PDF</button><button type="button" class="p" id="rrEd">Edit</button></div>`, async () => {});
  $('#rrCopy').onclick = () => copy(rrText(r));
  $('#rrPdf').onclick = async () => { const el = document.createElement('div'); el.innerHTML = rrPaper(r); const fn = `Ramp_${r.type === 'sup' ? 'supervisor' : 'coordinator_' + r.loc}_${r.date}_${r.shift}`; toast('Making the PDF…'); try { save(fn + '.pdf', await docPdf(el.firstChild, fn, fn.replace(/_/g, ' '))); } catch (e) { toast('PDF failed: ' + (e.message || e)); } };
  $('#rrEd').onclick = () => { $('#dlg').close(); setTimeout(() => rrForm(r.type, r), 50); }; }
function rrCard() {
  rrWatch(); const sup = rrOf('sup')[0], co = rrOf('co'), miss = RR_LOC.filter(l => !co.some(c => c.loc === l[0]));
  const st = c => !c.rev ? '<span class="tag am">Waiting for supervisor review</span>' : c.rev.st === 'ok' ? '<span class="tag ok">Reviewed</span>' : c.rev.st === 'ret' ? '<span class="tag bad">Returned to coordinator</span>' : '<span class="tag am">Corrected, review again</span>';
  return `<div class="card"><h2>0 · Shift reports <small>draft · ${esc(fmtD(S.date))} · shift ${esc(S.shift)}</small></h2>
    <p class="sm">Coordinators send one report per location. The shift supervisor's report pulls in the coordinators, reviews each report, and can correct one or send it back. Pick the date and shift at the top. Hidden: only admins see this page for now.</p>
    <h4 style="margin:10px 0 4px">Coordinator reports (${co.length} of ${RR_LOC.length})</h4>
    ${co.map(c => `<div class="ev"><div style="flex:1"><b>${esc(rrLocName(c.loc))}</b> · ${esc(c.name)} ${st(c)}<div class="sm mut">${c.f.dlyFlt ? 'Delays: ' + esc(String(c.f.dlyFlt).slice(0, 80)) + ' · ' : ''}dollies ${esc(c.f.dollies || '-')} · carts ${esc(c.f.carts || '-')}${c.rev && c.rev.note ? ' · supervisor: ' + esc(c.rev.note) : ''}</div><div class="by">${esc(c.by)} · ${esc(c.at)}${c.edBy ? ' · edited by ' + esc(c.edBy) : ''}</div></div>
      <div class="row" style="flex-wrap:wrap;justify-content:flex-end"><button class="sm ghost" data-act="rrShow" data-id="${esc(c._id)}">View</button><button class="sm ghost" data-act="rrRev" data-id="${esc(c._id)}" data-st="ret">Return</button><button class="sm p" data-act="rrRev" data-id="${esc(c._id)}" data-st="ok">✓ Reviewed</button></div></div>`).join('') || '<p class="mut sm">No coordinator report for this shift yet.</p>'}
    ${miss.length && co.length ? `<p class="sm warnt">Not reported yet: ${miss.map(l => esc(l[1])).join(', ')}</p>` : ''}
    <div class="row" style="flex-wrap:wrap;margin-top:6px">${RR_LOC.map(([k, en]) => co.some(c => c.loc === k) ? '' : `<button class="sm ghost" data-act="rrNew" data-t="co" data-loc="${k}">+ ${esc(en)} coordinator</button>`).join('')}</div>
    <h4 style="margin:14px 0 4px">Supervisor report</h4>
    ${sup ? `<div class="ev"><div style="flex:1"><b>${esc(sup.name)}</b> ${esc(sup.prn || '')} · ${esc(rrLocName(sup.loc))}<div class="sm mut">staff ${esc(sup.f.nShift || '-')} · baggage reps ${esc(sup.f.nBag || '-')} · operators ${esc(sup.f.nOps || '-')} · labour ${esc(sup.f.nLab || '-')}${sup.f.hoTo ? ' · handed over to ' + esc(sup.f.hoTo) : ''}</div><div class="by">${esc(sup.by)} · ${esc(sup.at)}${sup.edBy ? ' · edited by ' + esc(sup.edBy) : ''}</div></div><button class="sm p" data-act="rrShow" data-id="${esc(sup._id)}">View / edit</button></div>`
      : `<button class="sm p" data-act="rrNew" data-t="sup">Write the supervisor report</button>${co.some(c => !c.rev) ? ' <span class="sm mut">(review the coordinator reports too)</span>' : ''}`}
  </div>`;
}
{ const _rv = VIEWS.ramp; VIEWS.ramp = () => { const h = _rv(); if (!isAdmin()) return h; const i = h.indexOf('<div class="card">'); return i < 0 ? h + rrCard() : h.slice(0, i) + rrCard() + h.slice(i); }; }
document.addEventListener('click', ev => { const b = ev.target.closest('[data-act^="rr"]'); if (!b || !isAdmin()) return; const a = b.dataset.act;
  if (a === 'rrNew') return rrForm(b.dataset.t, null, b.dataset.loc);
  if (a === 'rrShow') return rrShow(b.dataset.id);
  if (a === 'rrRev') { const r = rrAll().find(x => x._id === b.dataset.id); if (!r) return; const by = me() || SESSION.name;
    if (b.dataset.st === 'ok') return Store.set('fsurvey/' + r._id, { ...(({ _id, ...x }) => x)(r), rev: { st: 'ok', by, at: nowStamp() } }).then(() => toast('Marked reviewed'));
    return fDlg('Return to coordinator · ' + rrLocName(r.loc), [{ k: 'note', label: 'What must be corrected', req: 1, type: 'textarea', ph: 'e.g. carts count missing, write the delayed flights' }], async v => {
      if (v.note.length < 5) throw new Error('Write a short note'); await Store.set('fsurvey/' + r._id, { ...(({ _id, ...x }) => x)(r), rev: { st: 'ret', by, at: nowStamp(), note: v.note } }); toast('Returned to the coordinator'); }, { ok: 'Return' }); }
});
/* ---------- FIC: "Prepare email" for aircraft repositions (Aircraft Parking Reposition Request) ----------
   Builds the request table from this shift's repositions, copies it formatted (HTML) and opens Outlook on the web or the Outlook app.
   Addresses are kept in settings/repomail {to, cc, subject} (typed once by an FIC supervisor). Each repo record gets mail {by, at} when sent. */
const RM_NOTE = 'Dear Maintenance Team Please Inform us ASAP : [ When Your Team is Ready For Reposition & Aircraft is Fully Parked On The New Position ]';
let rmSet; const rmS = () => rmSet || {};
function rmWatch() { if (rmSet !== undefined) return; rmSet = null; Store.watchDoc('settings/repomail', d => { rmSet = d; }); }
function rmHtml(o) {
  const c = 'border:1px solid #999;padding:6px 8px;text-align:center;font:15px Calibri,Arial,sans-serif', th = c + ';background:#3b4a3a;color:#fff;font-weight:bold';
  return `<table style="border-collapse:collapse;min-width:520px;background:#111;color:#fff">
<tr><td colspan="4" style="${c};background:#9b0000;color:#fff;font-size:22px;font-weight:bold">Aircraft Parking Reposition Request</td></tr>
<tr><td colspan="4" style="${c};text-align:left;font-weight:bold">Reposition Request Time : [ <span style="color:#ff5a4a">${esc(o.time)} z</span> ]</td></tr>
<tr><td style="${th}">Registration</td><td style="${th}">From Parking</td><td style="${th}">To Parking</td><td style="${th}">Parking Time Availability</td></tr>
${o.rows.map(r => `<tr><td style="${c}">${esc(r.reg)}</td><td style="${c}">${esc(r.from)}</td><td style="${c}">${esc(r.to)}</td><td style="${c};font-weight:bold">[ <span style="color:${/ASAP/i.test(r.av) ? '#ff5a4a' : '#fff'}">${esc(r.av)}</span> ]</td></tr>`).join('')}
<tr><td colspan="4" style="${c};text-align:left"><b>Note :</b><br>${esc(o.note).replace(/\[([^\]]*)\]/g, '[ <span style="color:#ff5a4a">$1</span> ]')}</td></tr>
${o.rem.length ? `<tr><td colspan="4" style="${c};text-align:left;background:#4a4530">(Remarks) :<ul style="margin:4px 0">${o.rem.map(x => `<li>${esc(x)}</li>`).join('')}</ul></td></tr>` : ''}
<tr><td colspan="4" style="${c};background:#4a4530;text-align:right">Thanks for understanding &amp; Your Kind Usual Support</td></tr></table>`;
}
function rmText(o) {
  return ['AIRCRAFT PARKING REPOSITION REQUEST', `Reposition request time: ${o.time}z`, '', 'REGISTRATION | FROM PARKING | TO PARKING | PARKING TIME AVAILABILITY',
    ...o.rows.map(r => `${r.reg} | ${r.from} | ${r.to} | ${r.av}`), '', 'Note: ' + o.note, ...(o.rem.length ? ['', 'Remarks:', ...o.rem.map(x => '- ' + x)] : []), '', 'Thanks for understanding & your kind usual support'].join('\n');
}
async function rmCopy(html, text) {
  try { if (navigator.clipboard && window.ClipboardItem) { await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([text], { type: 'text/plain' }) })]); return true; } } catch (e) {}
  try { await navigator.clipboard.writeText(text); } catch (e) {} return false;
}
function rmOpen(url) { const a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove(); }
function rmDlg() {
  rmWatch(); const rs = reposFor(S.shift); if (!rs.length) return toast('Add the reposition first, then prepare the email');
  const st = rmS(), pick = rs.filter(r => !r.mail);
  openDlg(`<h3 style="margin:0">✉ Reposition request email</h3><p class="sm mut" style="margin:2px 0 8px">Tick the aircraft to include. The formatted table is copied, then Outlook opens with the addresses and subject. In the message body press Ctrl+A then Ctrl+V (on a phone: long-press, Paste) to put the table in.</p>
    <div class="scroll"><table class="stack"><thead><tr><th></th><th>Registration</th><th>From</th><th>To</th><th>Parking time availability</th></tr></thead><tbody>${rs.map((r, i) => `<tr><td><input type="checkbox" class="rmK" data-i="${i}" ${pick.includes(r) || !pick.length ? 'checked' : ''} aria-label="Include ${esc(r.reg || r.flt)}"></td>
      <td><input class="rmR" data-i="${i}" value="${esc((r.reg || r.flt || '').toUpperCase())}" style="width:110px"></td><td>${esc(r.from)}</td><td><b>${esc(r.to)}</b></td>
      <td><input class="rmA" data-i="${i}" value="${esc(r.avail || (i && rs[i - 1] && rs[i - 1].from === r.to ? 'AFTER ' + String(rs[i - 1].reg || rs[i - 1].flt || '').toUpperCase() : 'ASAP'))}" list="rmAL" style="width:150px"></td></tr>${r.mail ? `<tr><td></td><td colspan="4" class="sm mut">✉ already sent by ${esc(r.mail.by)} · ${esc(r.mail.at)}</td></tr>` : ''}`).join('')}</tbody></table></div>
    <datalist id="rmAL"><option value="ASAP"><option value="NOW"><option value="AFTER ">${rs.map(r => `<option value="AFTER ${esc(String(r.reg || r.flt || '').toUpperCase())}">`).join('')}</datalist>
    <div class="fg1"><div class="f"><label for="rmT">Request time (UTC)</label><input id="rmT" value="${utcNow()}" maxlength="4" inputmode="numeric"></div>
    <div class="f"><label for="rmN">Note</label><textarea id="rmN" rows="2">${esc(st.note || RM_NOTE)}</textarea></div>
    <div class="f"><label for="rmM">Remarks (one per line)</label><textarea id="rmM" rows="2" placeholder="e.g. S59 TO OPT XY425">${esc(rs.filter(r => r.note).map(r => r.note).join('\n'))}</textarea></div>
    <div class="f"><label for="rmTo">To (separate addresses with ;)</label><textarea id="rmTo" rows="2" placeholder="Duty, maintenance, technical services…">${esc(st.to || '')}</textarea></div>
    <div class="f"><label for="rmCc">Cc</label><input id="rmCc" value="${esc(st.cc || '')}"></div>
    <div class="f"><label for="rmSj">Subject</label><input id="rmSj" value="${esc(st.subject || 'REPOSITION RQST')}"></div>
    <div class="f"><label class="ck"><input type="checkbox" id="rmKeep" checked> Remember the addresses, subject and note for next time</label></div></div>
    <details><summary class="sm">Preview</summary><div id="rmPv" style="overflow:auto;margin-top:6px"></div></details>
    <div class="row dlgact" style="justify-content:flex-end;flex-wrap:wrap"><button type="button" class="ghost" id="dCancel">Close</button><button type="button" class="ghost" data-rm="copy">Copy only</button><button type="button" class="ghost" data-rm="app">Outlook app</button><button type="button" class="p" data-rm="web">Outlook website</button></div>`, async () => {});
  const d = $('#dlg');
  const read = () => { const rows = []; d.querySelectorAll('.rmK').forEach(k => { if (!k.checked) return; const i = +k.dataset.i, r = rs[i]; rows.push({ r, reg: d.querySelector(`.rmR[data-i="${i}"]`).value.trim().toUpperCase(), from: r.from, to: r.to, av: d.querySelector(`.rmA[data-i="${i}"]`).value.trim().toUpperCase() || 'ASAP' }); });
    return { time: $('#rmT').value.replace(/\D/g, '').slice(0, 4), note: $('#rmN').value.trim(), rem: $('#rmM').value.split('\n').map(x => x.trim()).filter(Boolean), rows }; };
  const pv = () => { $('#rmPv').innerHTML = rmHtml(read()); }; pv(); d.addEventListener('input', pv); d.addEventListener('change', pv);
  d.querySelectorAll('[data-rm]').forEach(b => b.onclick = async () => {
    const o = read(); if (!o.rows.length) return toast('Tick at least one aircraft'); if (o.rows.some(x => !x.reg)) return toast('Write the registration for every ticked aircraft');
    const to = $('#rmTo').value.replace(/[\n,]+/g, ';').replace(/\s*;\s*/g, ';').replace(/^;|;$/g, ''), cc = $('#rmCc').value.replace(/[\n,]+/g, ';').replace(/\s*;\s*/g, ';').replace(/^;|;$/g, ''), sj = $('#rmSj').value.trim() || 'REPOSITION RQST';
    const html = rmHtml(o), text = rmText(o), rich = await rmCopy(html, text), how = b.dataset.rm;
    if ($('#rmKeep').checked) { try { await Store.set('settings/repomail', { to, cc, subject: sj, note: o.note, by: me() || SESSION.name, at: nowStamp() }); } catch (e) {} }
    if (how === 'web') rmOpen(`https://outlook.office.com/mail/deeplink/compose?to=${encodeURIComponent(to)}&cc=${encodeURIComponent(cc)}&subject=${encodeURIComponent(sj)}&body=${encodeURIComponent(text)}`);
    if (how === 'app') rmOpen(`mailto:${encodeURIComponent(to).replace(/%3B/gi, ';').replace(/%40/g, '@')}?${cc ? 'cc=' + encodeURIComponent(cc) + '&' : ''}subject=${encodeURIComponent(sj)}&body=${encodeURIComponent(text)}`);
    if (how !== 'copy') { const by = me() || SESSION.name, at = nowStamp(); for (const x of o.rows) { const { _id, ...r } = x.r; try { await Store.set('repo/' + _id, { ...r, avail: x.av, mail: { by, at, time: o.time } }); } catch (e) {} } }
    toast(rich ? (how === 'copy' ? 'Formatted table copied' : 'Table copied. In Outlook: Ctrl+A in the body, then Ctrl+V') : 'Text copied (this browser could not copy the formatted table)');
  });
}
{ const _rb = repoBody; repoBody = function (sh) { const h = _rb(sh); return reposFor(sh).length ? h + `<div class="row" style="margin-top:8px"><button class="sm p" data-act="rmMail">✉ Prepare email</button></div>` : h; }; }
document.addEventListener('click', ev => { const b = ev.target.closest('[data-act="rmMail"]'); if (b) rmDlg(); });
Object.assign(AR, { '✉ Prepare email': '✉ تجهيز البريد', 'Outlook website': 'موقع Outlook', 'Outlook app': 'تطبيق Outlook', 'Copy only': 'نسخ فقط' });
/* ---------- Basement supervisor shift reports (draft, admin-only tab #basement) ----------
   Built from the Microsoft Forms "Supervisor Shift Report" export (26DEC). One report per supervisor, location (e.g. T4, A12) and shift.
   fsurvey/{id} { kind:'bsmtrep', date, month, shift, loc, name, prn, f:{...}, by, at, edBy, edAt, hist[], src:'forms', formId } */
const BS_LOC = ['T4', 'A12'];
/* [key, English, Arabic, type, placeholder] ; type: t text, a textarea, n number, h time, yn yes/no, s heading */
const BS_F = [
  ['_1', 'Staff and equipment on duty', 'الموظفون والمعدات', 's'],
  ['nCo', 'Coordinators on duty', 'عدد المنسقين', 'n'], ['nFore', 'Foremen on duty', 'عدد رؤساء العمال', 'n'], ['nDrv', 'Drivers on duty', 'عدد السائقين', 'n'],
  ['nPort', 'Porters on duty', 'عدد العمال', 'n'], ['nTrac', 'Baggage tractors in service', 'عدد جرارات الأمتعة في الخدمة', 'n'],
  ['noShow', 'No-show staff (PRNs)', 'الغياب (الأرقام الوظيفية)', 'a', 'e.g. 15043780 15047441, or Nil'],
  ['_2', 'Notes', 'الملاحظات', 's'],
  ['dlyFlt', 'Delayed flights', 'الرحلات المتأخرة', 'a'], ['safety', 'Safety remarks', 'ملاحظات السلامة', 'a'], ['general', 'General remarks', 'ملاحظات عامة', 'a'],
  ['opsReq', 'Operational requirements', 'المتطلبات التشغيلية', 'a'], ['incident', 'Incident report and action taken', 'الحوادث والإجراء المتخذ', 'a'],
  ['_3', 'Checks', 'التحقق', 's'],
  ['qSafety', 'Safety procedures checked and told to all employees?', 'هل تم التحقق من إجراءات السلامة وإبلاغ جميع الموظفين؟', 'yn'],
  ['qAirline', 'Airline representative contacted for any issue?', 'هل تم التواصل مع ممثل شركة الطيران لأي مشكلة؟', 'yn'],
  ['photos', 'Attachments (photo links)', 'المرفقات (روابط الصور)', 'a', 'Paste links, one per line'],
  ['_4', 'Shift handover', 'تسليم النوبة', 's'],
  ['car', 'Vehicle number', 'رقم السيارة', 't', 'e.g. 067'], ['carOut', 'Vehicle handover time (LT)', 'وقت تسليم السيارة', 't', 'e.g. 15:00'],
  ['hoTo', 'Shift handed over to supervisor', 'تم تسليم النوبة للمشرف', 't'], ['remarks', 'Remarks', 'ملاحظات', 'a']];
let bsList = null;
const bsAll = () => (bsList || []).filter(r => r.kind === 'bsmtrep');
const bsOf = (date = S.date, shift = S.shift) => bsAll().filter(r => r.date === date && r.shift === shift);
const bsNum = ['nCo', 'nFore', 'nDrv', 'nPort', 'nTrac'];
function bsWatch() { if (bsList) return; bsList = []; Store.watchQuery('fsurvey', 'kind', 'bsmtrep', d => { bsList = d; if (view === 'basement') render(); }); }
const bsId = (date, shift, loc, prn) => `bs-${date}-${shift}-${String(loc || 'X').replace(/[^\w]/g, '')}-${String(prn || 'X').replace(/\D/g, '') || 'X'}`;
function bsForm(r) {
  const f = (r && r.f) || {};
  const inp = x => { const id = 'bs-' + x[0], v = f[x[0]] == null ? '' : f[x[0]], ph = x[4] ? `placeholder="${esc(x[4])}"` : '';
    if (x[3] === 'a') return `<textarea id="${id}" rows="2" ${ph}>${esc(v)}</textarea>`;
    if (x[3] === 'yn') return `<select id="${id}">${RR_YN.map(([k, t]) => `<option value="${k}" ${v === k ? 'selected' : ''}>${t}</option>`).join('')}</select>`;
    return `<input id="${id}" ${x[3] === 'n' ? 'inputmode="numeric"' : ''} ${ph} value="${esc(v)}">`; };
  const locs = [...new Set([...BS_LOC, ...bsAll().map(x => x.loc).filter(Boolean)])];
  openDlg(`<h3 style="margin:0">Basement supervisor shift report · تقرير مشرف النوبة</h3>
    <p class="sm mut" style="margin:2px 0 8px">${esc(fmtD(r ? r.date : S.date))} · shift ${esc(r ? r.shift : S.shift)}${r ? ` · saved by ${esc(r.by)} ${esc(r.at)}` : ''}</p>
    <div class="fg"><div class="f"><label for="bs-loc">Location · الموقع</label><input id="bs-loc" list="bsLocL" required value="${esc(r ? r.loc : '')}" placeholder="e.g. T4"><datalist id="bsLocL">${locs.map(l => `<option value="${esc(l)}">`).join('')}</datalist></div>
    <div class="f"><label for="bs-name">Supervisor name · اسم المشرف</label><input id="bs-name" required value="${esc(r ? r.name : '')}"></div>
    <div class="f"><label for="bs-prn">PRN · الرقم الوظيفي</label><input id="bs-prn" inputmode="numeric" value="${esc(r ? r.prn : '')}"></div></div>
    ${BS_F.map(x => x[3] === 's' ? `<h4 style="margin:12px 0 4px">${esc(rrLbl(x))}</h4>` : `<div class="f"><label for="bs-${x[0]}">${esc(rrLbl(x))}</label>${inp(x)}</div>`).join('')}
    <div class="row dlgact" style="justify-content:flex-end"><button type="button" class="ghost" id="dCancel">Cancel</button><button class="p">Save report</button></div>`, async () => {
    const name = $('#bs-name').value.trim(), loc = $('#bs-loc').value.trim().toUpperCase(), prn = $('#bs-prn').value.trim();
    if (!loc) throw new Error('Write the location'); if (!name) throw new Error('Write the name');
    const v = {}; BS_F.filter(x => x[3] !== 's').forEach(x => { v[x[0]] = $('#bs-' + x[0]).value.trim(); });
    for (const k of bsNum) if (v[k] && !/^\d+$/.test(v[k])) throw new Error('Numbers only: ' + BS_F.find(x => x[0] === k)[1]);
    const by = me() || SESSION.name, date = r ? r.date : S.date, shift = r ? r.shift : S.shift, id = r ? r._id : bsId(date, shift, loc, prn);
    if (!r && bsAll().some(x => x._id === id)) throw new Error('This supervisor already has a report for ' + loc + ' this shift: open it and edit');
    const base = r ? (({ _id, ...x }) => x)(r) : { kind: 'bsmtrep', date, month: date.slice(0, 7), shift, by, at: nowStamp() };
    const rec = { ...base, loc, name, prn, f: v };
    if (r) { rec.hist = [...(r.hist || []), { f: r.f, name: r.name, loc: r.loc, by: r.edBy || r.by, at: r.edAt || r.at }]; rec.edBy = by; rec.edAt = nowStamp(); }
    await Store.set('fsurvey/' + id, rec); toast('Report saved');
  });
}
const bsLinks = s => String(s || '').split(/[\s;]+/).filter(u => /^https:\/\//i.test(u));
function bsPaper(r) {
  const f = r.f || {};
  const rows = BS_F.map(x => x[3] === 's' ? `<tr><th colspan="2" style="background:#e8eef5">${esc(rrLbl(x))}</th></tr>` : !f[x[0]] ? '' :
    `<tr><td style="width:45%">${esc(x[1])}<br><span dir="rtl" style="color:#555">${esc(x[2])}</span></td><td>${x[0] === 'photos' ? bsLinks(f.photos).map((u, i) => `<a href="${esc(u)}" target="_blank" rel="noopener">Photo ${i + 1}</a>`).join(' · ') : esc(rrVal(x, f[x[0]])).replace(/\n/g, '<br>')}</td></tr>`).join('');
  return `<div class="doc"><h2 style="margin:0 0 4px">Basement supervisor shift report · تقرير مشرف النوبة</h2>
    <p class="meta">Date ${esc(r.date)} · Shift ${esc(r.shift)} · ${esc(r.loc)} · ${esc(r.name)} ${esc(r.prn || '')}</p><table class="tbl">${rows}</table>
    <p class="sm" style="color:#666">${r.src === 'forms' ? 'Imported from Microsoft Forms' + (r.formId ? ' (no. ' + esc(r.formId) + ')' : '') + ' · ' : ''}Entered by ${esc(r.by)} · ${esc(r.at)}${r.edBy ? ` · edited by ${esc(r.edBy)} ${esc(r.edAt)}` : ''}</p></div>`;
}
function bsText(r) { const f = r.f || {};
  return [`BASEMENT SUPERVISOR SHIFT REPORT · Date ${r.date} · Shift ${r.shift} · ${r.loc} · ${r.name} ${r.prn || ''}`, ...BS_F.map(x => x[3] === 's' ? `\n== ${x[1]} / ${x[2]}` : f[x[0]] ? `${x[1]} / ${x[2]}: ${rrVal(x, f[x[0]])}` : '').filter(Boolean)].join('\n'); }
function bsShow(id) { const r = bsAll().find(x => x._id === id); if (!r) return;
  openDlg(`<div class="paper" style="max-height:60vh;overflow:auto">${bsPaper(r)}</div><div class="row dlgact" style="justify-content:flex-end;flex-wrap:wrap"><button type="button" class="ghost" id="dCancel">Close</button><button type="button" class="ghost" id="bsCopy">Copy text</button><button type="button" class="ghost" id="bsPdf">Download PDF</button><button type="button" class="p" id="bsEd">Edit</button></div>`, async () => {});
  $('#bsCopy').onclick = () => copy(bsText(r));
  $('#bsPdf').onclick = async () => { const el = document.createElement('div'); el.innerHTML = bsPaper(r); const fn = `Basement_${r.loc}_${r.date}_${r.shift}`; toast('Making the PDF…'); try { save(fn + '.pdf', await docPdf(el.firstChild, fn, fn.replace(/_/g, ' '))); } catch (e) { toast('PDF failed: ' + (e.message || e)); } };
  $('#bsEd').onclick = () => { $('#dlg').close(); setTimeout(() => bsForm(r), 50); }; }
/* Microsoft Forms export: header text -> field key */
const BS_MAP = [[/^date$/i, 'date'], [/^shift$/i, 'shift'], [/^location/i, 'loc'], [/^name:/i, 'name'], [/^prn/i, 'prn'], [/^id$/i, 'formId'], [/^email$/i, 'email'],
  [/coordinator on duty/i, 'nCo'], [/foreman on duty/i, 'nFore'], [/driver on duty/i, 'nDrv'], [/porter on duty/i, 'nPort'], [/tractor in service/i, 'nTrac'], [/no-?show/i, 'noShow'],
  [/delay flight/i, 'dlyFlt'], [/safety information/i, 'safety'], [/general remarks/i, 'general'], [/operation requirement/i, 'opsReq'], [/incident/i, 'incident'],
  [/car number/i, 'car'], [/safety procedure checked/i, 'qSafety'], [/airline representative/i, 'qAirline'], [/attachments/i, 'photos'], [/handover shift to/i, 'hoTo'], [/car handover time/i, 'carOut'], [/^remarks/i, 'remarks']];
const bsD = v => { if (v instanceof Date) return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
  const s = String(v || '').trim(), m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/); if (m) return `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`; return isDate(s.slice(0, 10)) ? s.slice(0, 10) : ''; };
async function bsImport(file) {
  await loadXLSX(); const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true }), ws = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' }); if (rows.length < 2) throw new Error('No rows in the file');
  const col = {}; rows[0].forEach((h, i) => { const m = BS_MAP.find(([rx]) => rx.test(String(h).trim())); if (m && col[m[1]] == null) col[m[1]] = i; });
  if (col.date == null || col.shift == null || col.loc == null) throw new Error('This does not look like the Forms Supervisor Shift Report export (Date, Shift, Location columns missing)');
  const by = me() || SESSION.name; let n = 0, skip = 0;
  for (const row of rows.slice(1)) {
    const g = k => col[k] == null ? '' : row[col[k]], date = bsD(g('date')), shift = String(g('shift')).trim().toUpperCase().slice(0, 1), loc = String(g('loc')).trim().toUpperCase();
    if (!date || !'ABC'.includes(shift) || !shift || !loc) { skip++; continue; }
    const prn = String(g('prn') || String(g('email')).split('@')[0]).replace(/\D/g, ''), f = {};
    BS_F.filter(x => x[3] !== 's').forEach(x => { let v = g(x[0]); v = v instanceof Date ? `${String(v.getHours()).padStart(2, '0')}:${String(v.getMinutes()).padStart(2, '0')}` : String(v == null ? '' : v).trim();
      if (x[3] === 'yn') v = /^(yes|نعم)/i.test(v) ? 'yes' : /^(no|لا)/i.test(v) ? 'no' : v ? 'na' : ''; f[x[0]] = v; });
    const id = bsId(date, shift, loc, prn), old = bsAll().find(x => x._id === id);
    if (old && old.src !== 'forms') { skip++; continue; } /* never overwrite a report typed in the app */
    await Store.set('fsurvey/' + id, { kind: 'bsmtrep', date, month: date.slice(0, 7), shift, loc, name: String(g('name')).trim(), prn, f, src: 'forms', formId: String(g('formId') || ''), by, at: nowStamp() }); n++;
  }
  toast(`Imported ${n} report${n === 1 ? '' : 's'}${skip ? ` · ${skip} skipped` : ''}`);
}
function bsCard() {
  bsWatch(); const rs = bsOf(), day = bsAll().filter(r => r.date === S.date), sum = k => day.reduce((a, r) => a + (+(r.f || {})[k] || 0), 0);
  const yn = v => v === 'yes' ? '<span class="tag ok">yes</span>' : v === 'no' ? '<span class="tag am">no</span>' : '';
  return `<div class="card"><h2>0 · Supervisor shift reports <small>draft · ${esc(fmtD(S.date))} · shift ${esc(S.shift)}</small></h2>
    <p class="sm">One report per supervisor and location (e.g. T4, A12) each shift, same questions as the Microsoft Forms report. Pick the date and shift at the top. Hidden: only admins see this page for now.</p>
    ${rs.map(r => `<div class="ev"><div style="flex:1"><b>${esc(r.loc)}</b> · ${esc(r.name)} ${esc(r.prn || '')}${r.src === 'forms' ? ' <span class="tag">from Forms</span>' : ''}
      <div class="sm mut">coordinators ${esc(r.f.nCo || '-')} · foremen ${esc(r.f.nFore || '-')} · drivers ${esc(r.f.nDrv || '-')} · porters ${esc(r.f.nPort || '-')} · tractors ${esc(r.f.nTrac || '-')} · safety told ${yn(r.f.qSafety)} · airline contacted ${yn(r.f.qAirline)}</div>
      ${r.f.incident && !/^(nil|no|none|لايوجد|لا يوجد|-)/i.test(r.f.incident) ? `<div class="sm warnt">Incident: ${esc(String(r.f.incident).slice(0, 120))}</div>` : ''}
      <div class="by">${esc(r.by)} · ${esc(r.at)}${r.edBy ? ' · edited by ' + esc(r.edBy) : ''}</div></div><button class="sm p" data-act="bsShow" data-id="${esc(r._id)}">View / edit</button></div>`).join('') || '<p class="mut sm">No report for this shift yet.</p>'}
    <div class="row" style="flex-wrap:wrap;margin-top:6px"><button class="sm p" data-act="bsNew">+ Write a report</button>
      <button class="sm ghost" data-act="bsImp">⬆ Import Forms Excel</button><input type="file" id="bsFile" accept=".xlsx,.xls,.csv" hidden></div>
    ${day.length ? `<h4 style="margin:14px 0 4px">Whole day ${esc(fmtD(S.date))} (${day.length} report${day.length === 1 ? '' : 's'})</h4>
    <div class="scroll"><table class="stack"><thead><tr><th>Shift</th><th>Location</th><th>Supervisor</th><th>Coord.</th><th>Foremen</th><th>Drivers</th><th>Porters</th><th>Tractors</th><th>Car</th></tr></thead><tbody>
    ${day.sort((a, b) => (a.shift + a.loc).localeCompare(b.shift + b.loc)).map(r => `<tr><td>${esc(r.shift)}</td><td>${esc(r.loc)}</td><td>${esc(r.name)}</td>${bsNum.map(k => `<td>${esc(r.f[k] || '')}</td>`).join('')}<td>${esc(r.f.car || '')}</td></tr>`).join('')}
    <tr><td colspan="3"><b>Total</b></td>${bsNum.map(k => `<td><b>${sum(k)}</b></td>`).join('')}<td></td></tr></tbody></table></div>` : ''}
  </div>`;
}
{ const _bv = VIEWS.basement; VIEWS.basement = () => { const h = _bv(); if (!isAdmin()) return h; const i = h.indexOf('<div class="card">'); return i < 0 ? h + bsCard() : h.slice(0, i) + bsCard() + h.slice(i); }; }
document.addEventListener('click', ev => { const b = ev.target.closest('[data-act^="bs"]'); if (!b || !isAdmin()) return;
  if (b.dataset.act === 'bsNew') return bsForm(null);
  if (b.dataset.act === 'bsImp') { const i = $('#bsFile'); if (i) i.click(); return; }
  if (b.dataset.act === 'bsShow') return bsShow(b.dataset.id); });
document.addEventListener('change', ev => { if (ev.target.id !== 'bsFile' || !isAdmin()) return; const fl = ev.target.files[0]; ev.target.value = ''; if (fl) bsImport(fl).catch(e => toast('Import failed: ' + (e.message || e))); });
/* ---------- Phones: language button always visible in the top bar (the date/shift pickers fold away on phones) ---------- */
(() => {
  const top = document.querySelector('header .top'), b0 = $('#langBtn'); if (!top || !b0 || $('#langTop')) return;
  const b = document.createElement('button'); b.type = 'button'; b.id = 'langTop'; b.className = 'langb';
  b.textContent = LANG === 'ar' ? 'English' : 'عربي'; b.setAttribute('aria-label', 'Language / اللغة');
  b.title = 'Language / اللغة'; b.onclick = () => langSwitch();
  const st = document.createElement('style');
  st.textContent = '#langTop{display:none}@media(max-width:760px){#langTop{display:inline-flex;align-items:center;gap:4px;margin-inline-start:auto;min-height:44px;font-weight:600;background:#ffffff26}#langTop+#ctxChip,#langTop~#ctxChip{margin-inline-start:6px}header .ctx #langBtn{display:none}}';
  document.head.appendChild(st);
  const nm = top.querySelector('.nm'); (nm || top.firstChild).after(b);
})();
/* ---------- Ramp and Basement: guided shift page like LC My shift (draft, admin only) ----------
   Steps (LC steps 1-4 and 6-8): take over + briefing, team and location supervisors, delays, shift events, shift audit, devices and vehicles, hand over.
   Rosters and device lists are added by each unit later (monthly). Overtime/attendance is not part of this page.
   fsurvey/ul-{unit}-{date}-{shift} { kind:'unitlog', unit:'RAMP'|'BSMT', date, month, shift, takeover, brief, sups[{loc,name,prn,mob}], events[{t,by,at,edBy,edAt}],
     dly[{flt,mins,reason,by,at}], audits[{name,prn,where,items{k:{r,n}},note,by,at}], equip[{item,loc,status,note}], equipChk, notes, pending, handover{done,by,at}, hoAck{by,at} } */
const UL_NAME = { RAMP: 'Ramp', BSMT: 'Basement' }, UL_VIEW = { RAMP: 'ramp', BSMT: 'basement' };
const UL_LOCS = { RAMP: () => RR_LOC.map(l => l[1]), BSMT: () => BS_LOC };
const UL_EQ = ['OK', 'Faulty', 'Missing', 'Not in use'];
const UL_AUD = {
  RAMP: ['PPE worn (vest, shoes, ear protection)', 'Chocks and cones placed before work starts', 'GSE checked before use, safe driving and speed on the apron', 'FOD check of the stand done', 'Loading as per LIR / ULD positions', 'Holds secured (nets, locks) and bags restrained', 'Team briefed on the flight and special loads', 'LIR signed and handed over on time'],
  BSMT: ['PPE worn (vest, shoes, gloves)', 'Belts and conveyors operated safely', 'Bags sorted to the correct flight / belt', 'Containers and carts tagged and secured', 'Walkways and emergency exits clear', 'Tractors and dollies checked before use', 'Bag counts and missing bags followed up', 'Team briefed on safe lifting and the flights']};
const ulDocs = {};
const ulId = (u, d, s) => `ul-${u}-${d}-${s}`;
function ulGet(u, d, s) { const id = ulId(u, d, s); if (!(id in ulDocs)) { ulDocs[id] = null; Store.watchDoc('fsurvey/' + id, x => { ulDocs[id] = x || {}; if (view === 'ramp' || view === 'basement') render(); }); } return ulDocs[id] || {}; }
const ulBase = (u, d = S.date, s = S.shift) => ({ kind: 'unitlog', unit: u, date: d, month: d.slice(0, 7), shift: s });
async function ulSave(u, patch) { const cur = ulGet(u, S.date, S.shift), { _id, ...rest } = cur; await Store.set('fsurvey/' + ulId(u, S.date, S.shift), { ...ulBase(u), ...rest, ...patch }); }
const ulWho = () => ({ by: me() || SESSION.name, at: nowStamp() });
const ulPrev = u => { const [pd, ps] = prevOf(S.date, S.shift); return { L: ulGet(u, pd, ps), pd, ps }; };
function ulEquip(u, L, P) { if (L.equip) return L.equip; return (P.equip || []).map(e => ({ ...e, carried: 1 })); }
function ulPage(u) {
  const sh = S.shift, L = ulGet(u, S.date, sh), { L: P, pd, ps } = ulPrev(u), oth = u === 'RAMP' ? 'BSMT' : 'RAMP', O = ulGet(oth, S.date, sh);
  const eq = ulEquip(u, L, P), sups = L.sups || [], dl = delaysFor(sh), udl = L.dly || [];
  const steps = [
    ['take', 'Take over and staff briefing', !!(L.takeover && L.brief && (!P.handover || L.hoAck))],
    ['team', 'Team and location supervisors', sups.length > 0],
    ['dly', 'Delays', true],
    ['ev', 'Shift events', (L.events || []).length > 0],
    ['aud', 'Shift audit', (L.audits || []).length > 0],
    ['eq', 'Devices and vehicles', !!L.equipChk],
    ['ho', 'Hand over', !!(L.handover && L.handover.done)]];
  const req = steps.filter(s => s[2] !== null), done = req.filter(s => s[2]).length, prevLbl = `${SHN[ps]} ${ps}${pd !== S.date ? ' (' + dLabel(pd) + ')' : ''}`;
  const B = {};
  B.take = `${P.handover ? `<div class="hand"><div><b>Handover notes</b><p>${esc(P.notes || '-').replace(/\n/g, '<br>')}</p></div><div><b>Pending for this shift</b><p>${esc(P.pending || '-').replace(/\n/g, '<br>')}</p></div></div>
      <p class="mut sm">Handed over by ${stamp(P.handover)}${(P.equip || []).filter(e => e.status && e.status !== 'OK').length ? ' · Not OK: ' + esc(P.equip.filter(e => e.status && e.status !== 'OK').map(e => e.item + ' ' + e.status).join(', ')) : ''}</p>
      ${L.hoAck ? `<p class="okline">✓ Handover notes read · ${stamp(L.hoAck)}</p>` : `<button class="sm ghost" data-act="ulDo" data-u="${u}" data-k="hoAck">I have read the handover notes</button>`}`
    : `<p class="mut">Nothing was handed over from ${esc(prevLbl)}.</p>`}
    <div class="row" style="margin-top:8px;flex-wrap:wrap">${L.takeover ? `<span class="okline">✓ Taken over by ${stamp(L.takeover)}</span> <button class="sm linkb" data-act="ulUndo" data-u="${u}" data-k="takeover">undo</button>` : `<button class="p" data-act="ulDo" data-u="${u}" data-k="takeover">I have taken over the shift</button>`}
    ${L.takeover ? (L.brief ? `<span class="okline">✓ Shift briefing given · ${stamp(L.brief)}</span> <button class="sm linkb" data-act="ulUndo" data-u="${u}" data-k="brief">undo</button>` : `<button class="p" data-act="ulDo" data-u="${u}" data-k="brief">Shift briefing given to staff</button><span class="sm mut">Safety, today's flights and changes, staffing.</span>`) : ''}</div>`;
  B.team = `${sups.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Location</th><th>Supervisor</th><th>PRN</th><th>Mobile</th><th></th></tr></thead><tbody>${sups.map((s, i) => `<tr><td><b>${esc(s.loc)}</b>${s.why ? `<div class="sm mut">${esc(s.why)}</div>` : ''}</td><td>${esc(s.name)}</td><td>${esc(s.prn || '')}</td><td>${s.mob ? `<a class="tel" href="tel:${esc(s.mob.replace(/[^+\d]/g, ''))}">☎ ${esc(s.mob)}</a>` : ''}</td><td><button class="sm ghost" data-act="ulSup" data-u="${u}" data-i="${i}" aria-label="Edit">✎</button><button class="sm ghost" data-act="ulSupDel" data-u="${u}" data-i="${i}" aria-label="Remove">×</button></td></tr>`).join('')}</tbody></table></div>` : '<p class="mut">Add the supervisor of each location on this shift. One supervisor can cover more than one location (no show / reduced manpower).</p>'}
    <div class="row" style="margin-top:8px;flex-wrap:wrap"><button class="sm p" data-act="ulSup" data-u="${u}">+ Location supervisor</button>${!sups.length && (P.sups || []).length ? `<button class="sm ghost" data-act="ulSupCopy" data-u="${u}">Copy from ${esc(prevLbl)}</button>` : ''}<span class="sm mut">The ${esc(UL_NAME[u])} roster will be added here monthly by the unit.</span></div>`;
  B.dly = `${dl.length ? `<h3 class="eqg">Delays logged by LC and FIC this shift</h3><div class="scroll"><table class="stack"><thead><tr><th>Flight</th><th>LC part</th><th>FIC part</th></tr></thead><tbody>${dl.map(d => `<tr><td><b>${esc(d.flt)}</b></td><td class="sm">${d.lc ? esc(partTxt(d, 'lc')) : '-'}</td><td class="sm">${d.fic ? esc(partTxt(d, 'fic')) : '-'}</td></tr>`).join('')}</tbody></table></div>` : '<p class="mut sm">No delays logged by LC or FIC for this shift.</p>'}
    <h3 class="eqg">${esc(UL_NAME[u])} delays and reasons <small class="mut">${udl.length}</small></h3>
    ${udl.map((d, i) => `<div class="ev"><div><b>${esc(d.flt)}</b>${d.mins ? ' · ' + esc(d.mins) + ' min' : ''} · ${esc(d.reason)}<div class="by">✎ ${stamp(d)}</div></div><button class="sm ghost" data-act="ulDlyDel" data-u="${u}" data-i="${i}" aria-label="Delete">×</button></div>`).join('') || '<p class="mut sm">None. Add one only when the delay was on the ' + esc(UL_NAME[u].toLowerCase()) + ' side or you have more information.</p>'}`;
  B.ev = (L.events || []).map((e, i) => `<div class="ev"><div>${esc(e.t).replace(/\n/g, '<br>')}<div class="by">✎ ${stamp(e)}${e.edBy ? ' · edited by ' + esc(e.edBy) : ''}</div></div><button class="sm ghost" data-act="ulEv" data-u="${u}" data-i="${i}" aria-label="Edit">✎</button><button class="sm ghost" data-act="ulEvDel" data-u="${u}" data-i="${i}" aria-label="Delete">×</button></div>`).join('') || '<p class="mut">No events yet. Add what happened on the shift (equipment, staffing, airline, safety). Add "All ops normal" if nothing happened.</p>';
  B.eq = `${eq.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Item</th><th>Location</th><th>Status</th><th>Note</th><th></th></tr></thead><tbody>${eq.map((e, i) => `<tr><td><b>${esc(e.item)}</b></td><td>${esc(e.loc || '')}</td>
      <td><select data-act="ulEqSt" data-u="${u}" data-i="${i}" aria-label="Status of ${esc(e.item)}" class="${e.status && e.status !== 'OK' ? 'selbad' : ''}" style="min-height:36px">${UL_EQ.map(x => `<option ${(e.status || 'OK') === x ? 'selected' : ''}>${x}</option>`).join('')}</select></td><td class="sm">${esc(e.note || '')}</td>
      <td><button class="sm ghost" data-act="ulEqEd" data-u="${u}" data-i="${i}" aria-label="Edit">✎</button><button class="sm ghost" data-act="ulEqDel" data-u="${u}" data-i="${i}" aria-label="Remove">×</button></td></tr>`).join('')}</tbody></table></div>
      ${eq.some(e => e.carried) ? '<p class="mut sm">Carried over from the last shift with the same status. Change only what is faulty, then confirm.</p>' : ''}` : '<p class="mut">No devices or vehicles yet. The unit adds its list once (radios, cars, tractors…); it then carries from shift to shift.</p>'}
    <div class="row" style="margin-top:8px;flex-wrap:wrap"><button class="sm ghost" data-act="ulEqEd" data-u="${u}">+ Add item</button>${L.equipChk ? `<span class="okline">✓ Checked by ${stamp(L.equipChk)}</span>` : `<button class="p" data-act="ulDo" data-u="${u}" data-k="equipChk" ${eq.length ? '' : 'disabled'}>Confirm devices and vehicles checked</button>`}</div>`;
  const [nd, ns] = nextOf(S.date, sh);
  B.ho = `<div class="grid g2" style="margin:0"><div class="f"><label for="ulN">Handover notes for ${esc(SHN[ns])} ${esc(ns)}</label><textarea id="ulN" data-act="ulTxt" data-u="${u}" data-f="notes" placeholder="Equipment faults, staffing, open issues">${esc(L.notes || '')}</textarea></div>
    <div class="f"><label for="ulP">Pending items</label><textarea id="ulP" data-act="ulTxt" data-u="${u}" data-f="pending" placeholder="What the next shift must follow up">${esc(L.pending || '')}</textarea></div></div>
    ${L.handover && L.handover.done ? `<div class="row"><span class="okline">✓ Handed over by ${stamp(L.handover)}</span><button class="sm ghost" data-act="ulUndo" data-u="${u}" data-k="handover">Undo</button></div>` : `<button class="p" data-act="ulHo" data-u="${u}">Shift checked and handed over</button>`}`;
  B.aud = (L.audits || []).map((a, i) => `<p class="okline">✓ ${esc(a.name)} ${esc(a.prn || '')} at ${esc(a.where)} · ${Object.values(a.items || {}).filter(x => x.r === 'Finding').length} finding(s) · by ${esc(a.by)} <button class="sm linkb" data-act="ulAud" data-u="${u}" data-i="${i}">✎ Edit</button></p>`).join('') || `<p class="mut">One audit per shift: pick one staff member and watch one flight or location against the checklist.</p>`;
  const tools = { aud: `<button class="sm p" data-act="ulAud" data-u="${u}">Start audit</button>`, dly: `<button class="sm p" data-act="ulDly" data-u="${u}">Add delay</button>`, ev: `<button class="sm p" data-act="ulEv" data-u="${u}">Add event</button>` };
  const supL = x => (x.sups || []).map(s => `${s.name} (${s.loc})`).join(' / ');
  const who = [['LC supervisor', supTxt(sh, 'LC')], ['FIC supervisor', supTxt(sh, 'FIC')], ['TRC duty manager', dmOn(sh).map(d => d.st.name).join(' / ')], [UL_NAME[u] + ' supervisors', supL(L)], [UL_NAME[oth] + ' supervisors', supL(O)]];
  const card = (i, s, body, t = '') => `<section class="step ${s[2] ? 'done' : ''} ${s[2] === null ? 'opt' : ''}" id="st-${s[0]}"><h2><span class="num">${s[2] ? '✓' : s[2] === null ? '+' : i + 1}</span>${esc(s[1])}${s[2] === null ? '<small>only when needed</small>' : ''}<span class="r">${t}</span></h2>${body}</section>`;
  return `<section class="hero"><div><p>FAL Ramp department · ${esc(UL_NAME[u])} · ${esc(dLabel(S.date))} · ${esc(SHCODE[sh])} · draft, admins only</p><h1>${SHN[sh]} shift ${esc(sh)}</h1><p>You: <b>${esc(me() || SESSION.name || '')}</b> · ${done}/${req.length} steps done</p></div>
    <div class="with"><b>With you this shift</b>${who.map(([k, v]) => `<div class="sm"><span style="opacity:.8">${esc(k)}:</span> <b>${esc(v || '-')}</b></div>`).join('')}</div></section>
    <div class="steps">${steps.map((s, i) => card(i, s, B[s[0]], tools[s[0]] || '')).join('')}</div>`;
}
for (const u of ['RAMP', 'BSMT']) { const k = UL_VIEW[u], f0 = VIEWS[k]; VIEWS[k] = () => { const h = f0(); if (!isAdmin()) return h; return ulPage(u) + h.replace(/^\s*<section class="hero">[\s\S]*?<\/section>/, ''); }; }
function ulArr(u, k) { return structuredClone(ulGet(u, S.date, S.shift)[k] || []); }
document.addEventListener('click', async ev => {
  const b = ev.target.closest('[data-act^="ul"]'); if (!b || !isAdmin() || b.tagName === 'SELECT' || b.tagName === 'TEXTAREA') return;
  const u = b.dataset.u, a = b.dataset.act, i = b.dataset.i == null ? -1 : +b.dataset.i, L = ulGet(u, S.date, S.shift), P = ulPrev(u).L;
  try {
    if (a === 'ulDo') { const p = { [b.dataset.k]: ulWho() }; if (b.dataset.k === 'equipChk') p.equip = ulEquip(u, L, P).map(({ carried, ...e }) => e); return await ulSave(u, p); }
    if (a === 'ulUndo') return await ulSave(u, { [b.dataset.k]: null });
    if (a === 'ulHo') { if (!L.takeover) return toast('Take over the shift first (step 1)'); if (!(L.events || []).length) return toast('Add at least one shift event (or "All ops normal")'); if (!(L.audits || []).length) return toast('Do the shift audit first'); if (!L.equipChk) return toast('Confirm the devices and vehicles first');
      const n = $('#ulN'), p = $('#ulP'); return await ulSave(u, { notes: n ? n.value : L.notes || '', pending: p ? p.value : L.pending || '', handover: { done: true, ...ulWho() } }); }
    if (a === 'ulSupCopy') return await ulSave(u, { sups: structuredClone(P.sups || []) });
    if (a === 'ulSupDel') { const s = ulArr(u, 'sups'); s.splice(i, 1); return await ulSave(u, { sups: s }); }
    if (a === 'ulSup') { const s = ulArr(u, 'sups'), c = i >= 0 ? s[i] : {}, rep = u === 'BSMT' ? bsOf().map(r => r.name) : rrAll().filter(r => r.date === S.date && r.shift === S.shift).map(r => r.name);
      const cl = posList(c.loc), oth = UL_LOCS[u]().filter(l => l !== cl[0]);
      return fDlg(`${UL_NAME[u]} location supervisor`, [{ k: 'loc', label: 'Location', req: 1, val: cl[0] || '', list: UL_LOCS[u]() }, ...oth.map((l, j) => ({ k: 'al' + j, type: 'check', label: 'Also covering ' + l, val: cl.slice(1).includes(l) })), { k: 'why', label: 'Reason for covering more than one location', type: 'select', val: c.why || '', opts: [['', '-'], ...MP_WHY] }, { k: 'name', label: 'Supervisor name', req: 1, val: c.name || '', list: [...new Set(rep)] }, { k: 'prn', label: 'PRN', val: c.prn || '', ph: '8 digits' }, { k: 'mob', label: 'Mobile (optional)', val: c.mob || '' }], async v => {
        if (v.prn && !/^\d{8}$/.test(v.prn)) throw new Error('PRN is 8 digits'); const l0 = v.loc.trim().toUpperCase(), locs = [l0, ...oth.filter((l, j) => v['al' + j] && l !== l0)]; if (locs.length > 1 && !v.why) throw new Error('Choose the reason for covering more than one location'); const r = { loc: locs.join(' + '), locs, name: v.name.trim(), prn: v.prn.trim(), mob: v.mob.trim() }; if (locs.length > 1) r.why = v.why; if (i >= 0) s[i] = r; else s.push(r); await ulSave(u, { sups: s }); }); }
    if (a === 'ulDly') { const s = ulArr(u, 'dly');
      return fDlg(`${UL_NAME[u]} delay`, [{ k: 'flt', label: 'Flight', req: 1, ph: 'e.g. SM455', list: delaysFor(S.shift).map(d => d.flt) }, { k: 'mins', label: 'Minutes (if known)', ph: 'e.g. 20' }, { k: 'reason', label: 'Reason and action taken', req: 1, type: 'textarea', ph: 'e.g. arrival belt stopped 20 min, bags moved to belt 5' }], async v => {
        if (v.mins && !/^\d+$/.test(v.mins.trim())) throw new Error('Minutes: numbers only'); s.push({ flt: v.flt.toUpperCase().replace(/\s+/g, ''), mins: v.mins.trim(), reason: v.reason.trim(), ...ulWho() }); await ulSave(u, { dly: s }); }); }
    if (a === 'ulDlyDel') { const s = ulArr(u, 'dly'); s.splice(i, 1); return await ulSave(u, { dly: s }); }
    if (a === 'ulEv') { const s = ulArr(u, 'events'), c = i >= 0 ? s[i] : null;
      return fDlg(c ? 'Edit event' : 'Add event', [{ k: 't', label: 'What happened', req: 1, type: 'textarea', val: c ? c.t : '', ph: 'e.g. 6 extra workers requested by the duty manager, not available' }], async v => {
        if (c) s[i] = { ...c, t: v.t.trim(), edBy: ulWho().by, edAt: nowStamp() }; else s.push({ t: v.t.trim(), ...ulWho() }); await ulSave(u, { events: s }); }); }
    if (a === 'ulAud') { const s = ulArr(u, 'audits'), c = i >= 0 ? s[i] : { items: {} }, it = UL_AUD[u];
      openDlg(`<h3 style="margin:0">${esc(UL_NAME[u])} shift audit</h3><div class="fg"><div class="f"><label for="ua-n">Staff name</label><input id="ua-n" required value="${esc(c.name || '')}"></div><div class="f"><label for="ua-p">PRN</label><input id="ua-p" inputmode="numeric" value="${esc(c.prn || '')}"></div><div class="f"><label for="ua-w">Flight or location</label><input id="ua-w" required value="${esc(c.where || '')}" placeholder="e.g. QR1189 / T4 belt 3"></div></div>
        ${it.map((q, k) => { const r = (c.items || {})['i' + k] || {}; return `<div class="q"><b>${String.fromCharCode(65 + k)}.</b> ${esc(q)}<div class="row" style="flex-wrap:wrap">${['OK', 'Finding', 'N/A'].map(o => `<label class="ck"><input type="radio" name="ua${k}" value="${o}" ${(r.r || 'OK') === o ? 'checked' : ''}> ${o}</label>`).join('')}<input id="ua-c${k}" placeholder="Comment / action (needed for a finding)" value="${esc(r.n || '')}" style="flex:1;min-width:180px"></div></div>`; }).join('')}
        <div class="f"><label for="ua-x">Overall note</label><textarea id="ua-x" rows="2">${esc(c.note || '')}</textarea></div>
        <div class="row dlgact" style="justify-content:flex-end"><button type="button" class="ghost" id="dCancel">Cancel</button>${i >= 0 ? '<button type="button" class="ghost" id="uaDel">Delete</button>' : ''}<button class="p">Save audit</button></div>`, async () => {
        const name = $('#ua-n').value.trim(), where = $('#ua-w').value.trim(), prn = $('#ua-p').value.trim(); if (!name || !where) throw new Error('Write the staff name and the flight or location'); if (prn && !/^\d{8}$/.test(prn)) throw new Error('PRN is 8 digits');
        const items = {}; it.forEach((q, k) => { const r = (document.querySelector(`#dlg input[name="ua${k}"]:checked`) || {}).value || 'OK', n = $('#ua-c' + k).value.trim(); if (r === 'Finding' && n.length < 3) throw new Error(`Write the action for finding ${String.fromCharCode(65 + k)}`); items['i' + k] = { r, n }; });
        const rec = { name, prn, where: where.toUpperCase(), items, note: $('#ua-x').value.trim(), ...(i >= 0 ? { by: c.by, at: c.at, edBy: ulWho().by, edAt: nowStamp() } : ulWho()) };
        if (i >= 0) s[i] = rec; else s.push(rec); await ulSave(u, { audits: s }); toast('Audit saved'); });
      const del = $('#uaDel'); if (del) del.onclick = async () => { s.splice(i, 1); await ulSave(u, { audits: s }); $('#dlg').close(); };
      return; }
    if (a === 'ulEvDel') { const s = ulArr(u, 'events'); s.splice(i, 1); return await ulSave(u, { events: s }); }
    if (a === 'ulEqDel' || a === 'ulEqEd') { const s = ulEquip(u, L, P).map(({ carried, ...e }) => e), c = i >= 0 ? s[i] : {};
      if (a === 'ulEqDel') { s.splice(i, 1); return await ulSave(u, { equip: s, equipChk: null }); }
      return fDlg(i >= 0 ? 'Edit item' : 'Add device or vehicle', [{ k: 'item', label: 'Item', req: 1, val: c.item || '', ph: 'e.g. Radio 05, Car 067, Tractor 12' }, { k: 'loc', label: 'Location', val: c.loc || '', list: UL_LOCS[u]() }, { k: 'status', label: 'Status', type: 'select', opts: UL_EQ, val: c.status || 'OK' }, { k: 'note', label: 'Note', val: c.note || '' }], async v => {
        const r = { item: v.item.trim(), loc: v.loc.trim().toUpperCase(), status: v.status, note: v.note.trim() }; if (i >= 0) s[i] = r; else s.push(r); await ulSave(u, { equip: s, equipChk: null }); }); }
  } catch (e) { toast(e.message || String(e)); }
});
document.addEventListener('change', async ev => { const t = ev.target; if (!t.dataset || !isAdmin()) return;
  if (t.dataset.act === 'ulEqSt') { const u = t.dataset.u, L = ulGet(u, S.date, S.shift), s = ulEquip(u, L, ulPrev(u).L).map(({ carried, ...e }) => e); s[+t.dataset.i].status = t.value; await ulSave(u, { equip: s, equipChk: null }); }
  if (t.dataset.act === 'ulTxt') await ulSave(t.dataset.u, { [t.dataset.f]: t.value }); });
Object.assign(AR, { 'Team and location supervisors': 'الفريق ومشرفو المواقع', '+ Location supervisor': '+ مشرف موقع', 'Start audit': 'بدء التدقيق' });
/* ---------- Daily report layout A (27DEC): data for the FIC part (whole FIC team per shift with position and attendance) ---------- */
{ const _cP = ctxData; ctxData = function () { const c = _cP.apply(this, arguments); try { if (c && c.shifts) c.shifts.forEach(x => {
  const al = allocOf(x.sh, 'FIC'), duty = onDuty('FIC', S.date, x.sh), extra = (al.extra || []).map(id => ({ st: staffOf('FIC').find(s => s.id === id), code: 'EXT' })).filter(d => d.st);
  x.ficRows = [...duty, ...extra].map(d => { const a = S.att.find(z => z.staffId === d.st.id && z.date === S.date); return { name: sn(d.st.id), code: d.code, pos: (al.duty || {})[d.st.id] || (al.sup === d.st.name ? 'SHIFT SUPERVISOR' : ''), att: a ? a.status : '' }; });
  if (x.ficRows.length) x.has = true; }); } catch (e) {} return c; }; }
/* ---------- More than one position under one person (FIC staff, Ramp / Basement location supervisors) ----------
   Used when there is a no show or reduced manpower. FIC: alloc.duty[id] = "SITA + RADIO", alloc.multiWhy[id] = reason.
   Ramp / Basement: sups[i].loc = "NEW + OLD", sups[i].locs = [...], sups[i].why. */
const MP_WHY = ['No show', 'Reduced manpower', 'Sick / left early', 'Other'];
Object.assign(AR, { 'Positions for': 'المواقع لـ', 'More than one position': 'أكثر من موقع', 'Reason for covering more than one position': 'سبب تغطية أكثر من موقع', 'Also covering': 'يغطي أيضاً' });
function posMultiBtn(al, st) {
  const l = posList((al.duty || {})[st.id]), why = (al.multiWhy || {})[st.id];
  return `<button type="button" class="sm ghost" data-act="posMulti" data-id="${esc(st.id)}" title="More than one position (no show / reduced manpower)" aria-label="More positions for ${esc(st.name)}" style="margin-inline-start:4px">＋</button>${l.length > 1 ? `<div class="sm" style="margin-top:3px"><b>${l.map(esc).join(' + ')}</b>${why ? ` <span class="mut">· ${esc(why)}</span>` : ''}</div>` : ''}`;
}
document.addEventListener('click', ev => {
  const b = ev.target.closest('[data-act="posMulti"]'); if (!b) return; ev.preventDefault(); ev.stopPropagation();
  const id = b.dataset.id, al0 = allocOf(S.shift), cur = posList((al0.duty || {})[id]), st = staffOf(S.func).find(s => s.id === id), nm = st ? st.name : sn(id);
  const opts = FUNCS.FIC.duties;
  fDlg(`Positions for ${nm}`, [...opts.map((p, i) => ({ k: 'p' + i, type: 'check', label: p, val: cur.includes(p) })),
    { k: 'why', label: 'Reason for covering more than one position', type: 'select', val: (al0.multiWhy || {})[id] || '', opts: [['', '-'], ...MP_WHY] }], async v => {
    const pick = opts.filter((p, i) => v['p' + i]), order = [...cur.filter(p => pick.includes(p)), ...pick.filter(p => !cur.includes(p))];
    if (order.length > 1 && !v.why) throw new Error('Choose the reason (no show / reduced manpower)');
    const al = structuredClone(allocOf(S.shift)); al.duty = al.duty || {}; al.multiWhy = al.multiWhy || {};
    if (order.length) al.duty[id] = order.join(' + '); else delete al.duty[id];
    if (order.length > 1) al.multiWhy[id] = v.why; else delete al.multiWhy[id];
    saveAlloc(al); render(); toast(order.length > 1 ? `${nm}: ${order.join(' + ')}` : 'Position saved');
  }, { pre: '<p class="sm mut" style="margin:4px 0">Tick every position this person covers. Use it when there is a no show or reduced manpower.</p>' });
}, true);
/* ---------- Briefings: active list inside "Add briefing" + briefing log (29DEC26) ----------
   Add briefing shows the briefings still running (today or later), the ones for the flight / airline typed first, each with Edit and End.
   The Briefings board has a "Briefing log": ended and expired briefings, newest first, with search and "Use again". */
const brEndDate = b => b.ended ? String(b.ended.at || '').slice(0, 10) : b.to;
const brStillOn = b => !b.ended && b.to >= S.date;
const brMatch = (b, flt, al) => { const F = brList(flt), A = brList(al); if (!F.length && !A.length) return false; const bf = b.flt || [], ba = b.al || [];
  return F.some(f => bf.includes(f) || ba.includes(f.replace(/\d.*$/, ''))) || A.some(a => ba.includes(a) || bf.some(f => f.startsWith(a))); };
function brActHtml(flt, al) {
  const act = (S.briefs || []).filter(brStillOn);
  if (!act.length) return '<p class="sm mut" style="margin:4px 0">No other briefing is running now.</p>';
  const hit = act.filter(b => brMatch(b, flt, al)), rest = act.filter(b => !hit.includes(b)).sort((a, b) => a.from.localeCompare(b.from));
  const row = b => `<div class="bract">${brItem(b, false)}${brLocked(b) ? '' : `<div class="row" style="gap:6px;margin:-2px 0 6px;justify-content:flex-end"><button type="button" class="sm ghost" data-act="brDlgEd" data-id="${esc(b._id)}">✎ Edit</button><button type="button" class="sm ghost" data-act="brDlgEnd" data-id="${esc(b._id)}" style="color:var(--red)">End</button></div>`}</div>`;
  return `${hit.length ? `<div class="sm" style="margin:4px 0"><b>Already running for this flight / airline (${hit.length})</b></div>${hit.map(row).join('')}` : ''}
    ${rest.length ? `<details class="sm" ${hit.length ? '' : 'open'}><summary>${hit.length ? 'Other' : 'All'} running briefings (${rest.length})</summary>${rest.map(row).join('')}</details>` : ''}`;
}
{ const _bD = briefDlg; briefDlg = function (id, pre = {}) {
  _bD.apply(this, arguments); if (id) return;
  const fg = $('#dlg .fg1'); if (!fg) return;
  const box = document.createElement('div'); box.id = 'brActBox'; box.style.cssText = 'border:1px solid var(--line,#ccc);border-radius:8px;padding:6px 8px;margin:6px 0;max-height:260px;overflow:auto';
  fg.after(box);
  const upd = () => { const f = $('#x-flt'), a = $('#x-al'); box.innerHTML = '<div class="sm"><b>📣 Briefings still running</b> · edit or end them here</div>' + brActHtml(f ? f.value : '', a ? a.value : ''); };
  upd(); ['#x-flt', '#x-al'].forEach(s => { const el = $(s); if (el) el.addEventListener('input', upd); });
}; }
document.addEventListener('click', async ev => {
  const b = ev.target.closest('#dlg [data-act="brDlgEd"], #dlg [data-act="brDlgEnd"], #dlg [data-act="brEd"]'); if (!b) return;
  ev.preventDefault(); ev.stopPropagation();
  const x = (S.briefs || []).find(z => z._id === b.dataset.id); if (!x) return;
  if (brLocked(x)) return toast('Management briefings can only be changed by the admin');
  if (b.dataset.act === 'brDlgEnd') {
    const { _id, ...old } = x; const ended = { by: me(), at: nowStamp() };
    await Store.set('brief/' + _id, { ...old, ended }); x.ended = ended; toast('Briefing ended · kept in the briefing log');
    const box = $('#brActBox'); if (box) { const f = $('#x-flt'), a = $('#x-al'); box.innerHTML = '<div class="sm"><b>📣 Briefings still running</b> · edit or end them here</div>' + brActHtml(f ? f.value : '', a ? a.value : ''); }
    return;
  }
  $('#dlg').close(); briefDlg(x._id);
}, true);
/* Briefing log on the board */
let brLogQ = '';
function brLogHtml() {
  const q = brLogQ.trim().toUpperCase();
  const old = (S.briefs || []).filter(b => !brStillOn(b)).filter(b => !q || [b.msg, ...(b.flt || []), ...(b.al || []), ...(b.locs || []), b.by, BR_KIND[b.kind]].join(' ').toUpperCase().includes(q))
    .sort((a, b) => brEndDate(b).localeCompare(brEndDate(a)));
  return old.length ? old.slice(0, 200).map(b => `<div>${brItem(b, false)}<div class="sm mut" style="margin:-4px 0 8px;display:flex;gap:8px;align-items:center;justify-content:flex-end">${b.ended ? `Ended by ${esc(b.kind === 'mgmt' && !isAdmin() ? 'Admin' : (b.ended.by || '-'))} · ${esc(b.ended.at || '')}` : `Expired after ${esc(dLabel(b.to))}`}<button type="button" class="sm ghost" data-act="brReuse" data-id="${esc(b._id)}">Use again</button></div></div>`).join('')
    : `<p class="sm mut" style="margin:4px 0">${q ? 'No old briefing matches.' : 'No ended or expired briefings yet.'}</p>`;
}
{ const _bB = briefBoard; briefBoard = function () {
  const h = _bB.apply(this, arguments), n = (S.briefs || []).filter(b => !brStillOn(b)).length;
  const log = `<details class="sm brlog" style="margin-top:6px" ${brLogQ ? 'open' : ''}><summary>🗂 Briefing log · ended and expired (${n})</summary>
    <input id="brLogQ" placeholder="Search flight, airline, text or name" value="${esc(brLogQ)}" style="margin:6px 0;width:100%;max-width:340px"><div id="brLogL">${brLogHtml()}</div></details>`;
  return h.replace(/<\/div>\s*$/, log + '</div>');
}; }
document.addEventListener('input', ev => { if (ev.target.id !== 'brLogQ') return; brLogQ = ev.target.value; const l = $('#brLogL'); if (l) l.innerHTML = brLogHtml(); });
document.addEventListener('click', ev => {
  const b = ev.target.closest('[data-act="brReuse"]'); if (!b) return; ev.stopPropagation();
  const x = (S.briefs || []).find(z => z._id === b.dataset.id); if (!x) return;
  briefDlg(null, { kind: x.kind === 'mgmt' && !isAdmin() ? 'sup' : x.kind, aud: x.aud, msg: x.msg, flt: x.flt, al: x.al, locs: x.locs });
});
Object.assign(AR, { 'Briefings still running': 'إحاطات سارية', 'Already running for this flight / airline': 'سارية لهذه الرحلة / الشركة', 'Briefing log · ended and expired': 'سجل الإحاطات · المنتهية', 'Use again': 'استخدام مرة أخرى', 'End': 'إنهاء', 'Briefing ended · kept in the briefing log': 'تم إنهاء الإحاطة · محفوظة في السجل', 'No ended or expired briefings yet.': 'لا توجد إحاطات منتهية بعد.' });
Object.assign(AR, { 'Email · Outlook web': 'بريد · أوتلوك ويب', 'Email · mail app': 'بريد · تطبيق البريد', 'Email all · Outlook web': 'بريد للجميع · أوتلوك ويب', 'Email all · mail app': 'بريد للجميع · تطبيق البريد', 'Copy all addresses': 'نسخ كل العناوين', 'Whole shift': 'المناوبة كاملة', 'no email': 'لا يوجد بريد' });
/* Tells open pages when a newer version is on the site, so nobody keeps working on an old copy. */
{
  const vNow = ((document.querySelector('script[src*="app.js?v="]') || {}).src || '').match(/app\.js\?v=(\w+)/);
  let vShown = false;
  const vBar = () => {
    if (vShown) return; vShown = true;
    const d = document.createElement('div'); d.id = 'newVer';
    d.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);top:8px;z-index:9999;background:#0b5;color:#fff;padding:10px 14px;border-radius:10px;box-shadow:0 4px 16px rgba(0,0,0,.25);display:flex;gap:10px;align-items:center;font-weight:600;max-width:94vw';
    const s = document.createElement('span'); s.textContent = AR && document.documentElement.lang === 'ar' ? 'يوجد إصدار أحدث من النظام. احفظ عملك ثم حدّث الصفحة.' : 'A newer version of the system is ready. Save your work, then reload.';
    const b = document.createElement('button'); b.type = 'button'; b.className = 'sm'; b.textContent = document.documentElement.lang === 'ar' ? 'تحديث' : 'Reload now';
    b.onclick = () => location.reload();
    d.append(s, b); document.body.appendChild(d);
  };
  const vCheck = async () => {
    if (!vNow || vShown) return;
    try { const t = await fetch('index.html?_=' + Date.now(), { cache: 'no-store' }).then(r => r.ok ? r.text() : ''); const m = t.match(/app\.js\?v=(\w+)/); if (m && m[1] !== vNow[1]) vBar(); } catch (e) {}
  };
  if (vNow) { setInterval(vCheck, 120000); document.addEventListener('visibilitychange', () => { if (!document.hidden) vCheck(); }); }
}
/* FMR export (FS-FMR-DATES...csv / xlsx): one row per rotation with AirlineCode, Arrival/DepartureFlightNumber, STA/STD (UTC) and SDA (date).
   Each flight goes to its own date: arrival = SDA, departure = SDA, or the next day when STD is earlier than STA (crosses 0000z).
   Rows with no date (1/1/0001) are departures of the first day in the file. Cancelled (CXD) legs are left out. */
function parseFmr(rows) {
  const hi = rows.slice(0, 15).findIndex(r => r && r.some(c => String(c || '').trim() === 'AirlineCode') && r.some(c => /^DepartureFlightNumber$/.test(String(c || '').trim())));
  if (hi < 0) return null;
  const H = rows[hi].map(c => String(c || '').trim()), c = n => H.indexOf(n);
  const C = { al: c('AirlineCode'), an: c('ArrivalFlightNumber'), dn: c('DepartureFlightNumber'), reg: c('DAircraftRegistration'), ac: c('AircraftType'), org: c('Origin1'), sta: c('STA'), dest: c('Destination1'), std: c('STD'), sda: c('SDA'), typ: c('OperationType1'), ast: c('ArrivalStatus'), dst: c('DepartureStatus') };
  if (C.al < 0 || C.std < 0 || C.sda < 0) return null;
  const s = v => v == null ? '' : String(v).trim();
  const toT = v => { if (v == null || v === '') return null; if (v instanceof Date) return v.getHours() * 100 + v.getMinutes(); if (typeof v === 'number') { const m = Math.round((v % 1) * 1440); return Math.floor(m / 60) * 100 + m % 60; } const m = s(v).match(/^(\d{1,2}):(\d{2})/); return m ? +m[1] * 100 + +m[2] : null; };
  const toD = v => { if (v instanceof Date) return v.getFullYear() > 1900 ? `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}` : ''; if (typeof v === 'number' && v > 30000) { const d = new Date(Math.round((v - 25569) * 864e5)); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; } const m = s(v).match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})\b/); if (!m) return ''; const y = m[3].length === 2 ? 2000 + +m[3] : +m[3]; return y > 1900 ? `${y}-${pad(+m[1])}-${pad(+m[2])}` : ''; };
  const next = d => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + 1); return x.toISOString().slice(0, 10); };
  const body = rows.slice(hi + 1).filter(r => r && /^[A-Z0-9]{2}$/.test(s(r[C.al])));
  const dates = [...new Set(body.map(r => toD(r[C.sda])).filter(Boolean))].sort(); if (!dates.length) return null;
  const out = [], arr = [], seen = new Set();
  body.forEach(r => {
    const al = s(r[C.al]), day = toD(r[C.sda]) || dates[0], um = /^UMR/i.test(s(r[C.typ])), reg = s(r[C.reg]).replace(/-/g, ''), ac = s(r[C.ac]);
    const sta = toT(r[C.sta]), std = toT(r[C.std]), an = s(r[C.an]), dn = s(r[C.dn]);
    if (an && sta != null && !/CXD/i.test(s(r[C.ast])) && toD(r[C.sda])) { const k = 'A' + al + an + '@' + sta + '#' + day; if (!seen.has(k)) { seen.add(k); arr.push({ al, no: an, std: sta, d: 0, type: um ? 'UMRAH' : 'SKD', reg, ac, arr: 1, org: s(r[C.org]), dt: day }); } }
    if (dn && std != null && !/CXD|---/.test(s(r[C.dst]))) { const dd = toD(r[C.sda]) && sta != null && an && std < sta ? next(day) : day, k = 'D' + al + dn + '@' + std + '#' + dd; if (!seen.has(k)) { seen.add(k); out.push({ al, no: dn, std, d: 0, type: um ? 'UMRAH' : 'SKD', reg, ac, dest: s(r[C.dest]), dt: dd }); } }
  });
  const all = [...new Set([...out, ...arr].map(f => f.dt))].sort();
  const res = out; res.arr = arr; res.dates = all; res.fileDate = dates[0]; return res;
}
{ const _p = parseDFS; parseDFS = function (X, wb) {
  for (const name of wb.SheetNames) { const rows = X.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: false, defval: null }); const f = parseFmr(rows); if (f && (f.length || f.arr.length)) return { flights: f, arr: f.arr, sheet: name, fmt: 'fmr', fileDate: f.fileDate, dates: f.dates }; }
  return _p(X, wb);
}; }
/* add-and-update merge: flights in the file are added or updated; flights already loaded that the file does not list stay */
async function dfsUnion(date, old, nw) {
  const id = f => `${f.al}${f.no}${f.arr ? 'A' : ''}${f.d ? '+' : ''}`, cnt = { added: 0, updated: 0, same: 0, kept: 0, addedA: 0, updatedA: 0 };
  const diff = (o, f) => o.std !== f.std || (f.dest && o.dest !== f.dest) || (f.org && o.org !== f.org) || (f.reg && o.reg !== f.reg) || (f.ac && o.ac !== f.ac) || o.type !== f.type;
  const tally = (O = [], N = [], A) => { const by = {}; O.forEach(o => (by[id(o)] = by[id(o)] || []).push(o)); const seen = new Set(N.map(id));
    N.forEach(f => { const o = (by[id(f)] || [])[0]; if (!o) cnt[A ? 'addedA' : 'added']++; else if (diff(o, f)) cnt[A ? 'updatedA' : 'updated']++; else if (!A) cnt.same++; });
    if (!A) cnt.kept = O.filter(o => !seen.has(id(o))).length; };
  tally((old && old.flights) || [], nw.flights, 0); tally((old && old.arr) || [], nw.arr || [], 1);
  if (old && (old.removed || []).length) { const inFile = new Set([...nw.flights, ...(nw.arr || [])].map(fKey)), was = old.removed.length; old = { ...old, removed: old.removed.filter(k => !inFile.has(k)) }; cnt.restored = was - old.removed.length; } /* a flight that is in the new file comes back even if it was deleted by hand before */
  const M = await dfsMerge(date, old, nw); if (!old) return { ...M, cnt };
  const rm = new Set(M.removed || []), strip = f => f.nf ? (({ nf, ...y }) => y)(f) : f;
  const add = (cur, O = []) => { const have = new Set(cur.map(id)), x = cur.map(strip); O.forEach(o => { if (!have.has(id(o)) && !rm.has(fKey(o))) x.push(strip(o)); }); return x.sort(fSort); };
  return { ...M, flights: add(M.flights, old.flights), arr: add(M.arr, old.arr || []), cnt };
}
const DFS_FORMATS = 'Accepted files: the airport DFS export "FLIGHT SCHEDULE (Operationwise)" saved as .xlsx; the FMR export "FS-FMR-DATES…" as .csv or .xlsx; or any sheet with airline code, flight number and STD (HH:MM) on each row.';
/* one button: read, save each day, then report */
async function dfsUpload(file) {
  const fname = file.name, by = (typeof me === 'function' && me()) || (SESSION && SESSION.name) || localStorage.getItem('sgs-me') || '';
  const fail = (what, todo) => openDlg(`<h3 style="margin:0">DFS not loaded</h3><p><b>${esc(fname)}</b>: ${esc(what)}</p>${todo ? `<p>${esc(todo)}</p>` : ''}<p class="mut sm">${esc(DFS_FORMATS)}</p><div class="row" style="justify-content:flex-end"><button class="p">OK</button></div>`, () => {});
  toast('Reading ' + fname + ' …');
  let r;
  try { const { X, wb } = await readSheetFile(file, true); r = parseDFS(X, wb); }
  catch (e) { return fail('the file could not be opened (' + (e.message || e) + ').', 'Save it again from the airport system as .xlsx or .csv and upload that file. Password-protected or damaged files cannot be read.'); }
  if (!r || (!r.flights.length && !(r.arr || []).length)) return fail('no flights were found in it.', 'Check that it is the flight schedule export and that the rows have the airline code, flight number and time. Do not upload a PDF, a picture or an edited summary.');
  const days = {}, noDate = !(r.dates || []).length && !r.fileDate;
  const put = (f, k) => { const dt = f.dt || r.fileDate || S.date; (days[dt] = days[dt] || { flights: [], arr: [] })[k].push(f); };
  r.flights.forEach(f => put(f, 'flights')); (r.arr || []).forEach(f => put(f, 'arr'));
  const D = Object.keys(days).sort(), res = [], bad = [];
  for (const d of D) {
    try { const old = await Store.getOnce('dfs/' + d), U = await dfsUnion(d, old, days[d]);
      await Store.set('dfs/' + d, { date: d, flights: U.flights, arr: U.arr, removed: U.removed || [], file: fname, by, at: nowStamp() }); res.push({ d, c: U.cnt, n: U.flights.length, na: U.arr.length, inFile: days[d].flights.length, inFileA: days[d].arr.length, isNew: !old }); }
    catch (e) { bad.push(dLabel(d) + ': ' + (e.message || e)); }
  }
  const row = x => `<tr><td><b>${esc(dLabel(x.d))}</b>${x.isNew ? ' <span class="tag ok">new day</span>' : ''}</td><td>${x.inFile}${x.inFileA ? ' / ' + x.inFileA : ''}</td><td>${x.c.added}${x.c.addedA ? ' / ' + x.c.addedA : ''}</td><td>${x.c.updated}${x.c.updatedA ? ' / ' + x.c.updatedA : ''}${x.c.restored ? `<br><span class="sm mut">${x.c.restored} deleted earlier, back from this file</span>` : ''}</td><td>${x.c.kept}</td><td>${x.n}${x.na ? ' / ' + x.na : ''}</td></tr>`;
  openDlg(`<h3 style="margin:0">${bad.length ? (res.length ? 'DFS partly loaded' : 'DFS not loaded') : 'DFS loaded'} · ${res.length} day(s)</h3><p class="sm mut" style="margin:4px 0 8px">${esc(fname)}${r.fmt === 'fmr' ? ' · read as FMR export' : r.fmt === 'ops' ? ' · read as airport DFS export' : ''}. Departures / arrivals.</p>
    ${res.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Day</th><th>In file</th><th>Added</th><th>Updated</th><th>Kept (not in file)</th><th>Now loaded</th></tr></thead><tbody>${res.map(row).join('')}</tbody></table></div>` : ''}
    ${noDate ? `<p class="warnt">This file has no dates, so all flights were saved to <b>${esc(dLabel(S.date))}</b>, the date selected at the top. If that is wrong, tell the admin.</p>` : ''}
    ${bad.length ? `<p class="warnt"><b>Not saved:</b> ${bad.map(esc).join('<br>')}<br>Check the connection and upload the same file again; days already saved are not doubled.</p>` : ''}
    <p class="mut sm">Flights already loaded stay, with their allocations. Times are UTC. A cancelled flight stays in the list: set its status to CANX.</p><div class="row" style="justify-content:flex-end"><button class="p">OK</button></div>`, () => {});
  toast(bad.length ? 'DFS: some days not saved' : 'DFS loaded for ' + res.length + ' day(s)');
}
Object.assign(AR, { 'DFS loaded': 'تم تحميل جدول الرحلات', 'DFS not loaded': 'لم يتم تحميل جدول الرحلات', 'DFS partly loaded': 'تم تحميل جدول الرحلات جزئياً', 'Day': 'اليوم', 'In file': 'في الملف', 'Added': 'أُضيفت', 'Updated': 'حُدّثت', 'Kept (not in file)': 'أُبقيت (غير موجودة في الملف)', 'Now loaded': 'المحمّلة الآن', 'Upload DFS': 'رفع جدول الرحلات', 'new day': 'يوم جديد' });
/* ---------- routing & boot ---------- */
const route = () => { let h = location.hash.slice(1); h = ALIAS[h] || h; view = VIEWS[h] ? h : 'shift'; render(); };
window.addEventListener('hashchange', route);
$('#logo').src = BRAND.logoWhite;
route();
(async () => {
  let db = null;
  if (window.SGS_CFG && SGS_CFG.url && window.SGSDB) {
    try { const r = await SGSDB.init(SGS_CFG); db = r.db; AUTH = r.auth; dl = { save: async ({ filename, data }) => { const u = URL.createObjectURL(new Blob([data])); const a = document.createElement('a'); a.href = u; a.download = filename; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000); } };
      if (SESSION && !(await AUTH.me())) { SESSION = null; try { sessionStorage.removeItem('sgs-user'); } catch (e) {} } } catch (e) { console.warn(e); db = null; }
  } else try { if (window.claude && claude.use) { db = await Promise.race([claude.use('db'), new Promise(r => setTimeout(() => r(null), 15000))]); dl = await Promise.race([claude.use('downloads'), new Promise(r => setTimeout(() => r(null), 5000))]); } } catch (e) { db = null; }
  Store.db = db; S.mode = db ? 'db' : 'local'; subscribe(); render();
})();
}
/* highlight former staff (imported back data) wherever their name appears */
(() => {
  const mark = root => {
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: n => n.nodeValue.includes('(former staff)') && !(n.parentNode && n.parentNode.classList && n.parentNode.classList.contains('ex-st')) && !(n.parentNode && /^(OPTION|TEXTAREA|SCRIPT|STYLE)$/.test(n.parentNode.nodeName)) ? 1 : 3 });
    const list = []; while (w.nextNode()) list.push(w.currentNode);
    list.forEach(n => { const sp = document.createElement('span'); sp.className = 'ex-st'; sp.title = 'Former staff, from imported back data'; n.parentNode.replaceChild(sp, n); sp.appendChild(n); });
  };
  const st = document.createElement('style'); st.textContent = '.ex-st{background:#fff1c2;color:#7a4b00;border-radius:4px;padding:0 3px;font-style:italic}:root[data-theme=dark] .ex-st{background:#5a4300;color:#ffe08a}'; document.head.appendChild(st);
  let t = null; new MutationObserver(() => { clearTimeout(t); t = setTimeout(() => mark(document.body), 30); }).observe(document.body, { childList: true, subtree: true });
})();
