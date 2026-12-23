/* Supabase storage for the LC & FIC Shift System (GitHub Pages version).
   One table, docs(coll, id, data jsonb), keeps every record the app writes at "coll/id".
   It offers the same small API the app used inside claude.ai: doc(path).onSnapshot/set/delete and
   collection(c).where(field,'==',value).onSnapshot. Live updates come from Supabase Realtime.
   Only signed-in accounts can read or write (row level security, see setup.sql). */
window.SGSDB = (() => {
  let sb = null;
  const watchers = new Set(), pending = new Map();
  const split = path => { const i = path.indexOf('/'); return [path.slice(0, i), path.slice(i + 1)]; };
  async function fetchRows(w) {
    const out = [];
    for (let from = 0; ; from += 1000) {
      let q = sb.from('docs').select('id,data').eq('coll', w.coll);
      if (w.id != null) q = q.eq('id', w.id);
      if (w.f) q = q.eq('data->>' + w.f, String(w.v));
      const { data, error } = await q.range(from, from + 999);
      if (error) throw error;
      out.push(...data);
      if (data.length < 1000) break;
    }
    return out;
  }
  async function run(w) { if (w.dead) return; try { const r = await fetchRows(w); if (!w.dead) w.cb(r); } catch (e) { if (w.err) w.err(e); else console.warn(e); } }
  function watch(w) { watchers.add(w); run(w); return () => { w.dead = true; watchers.delete(w); }; }
  function changed(coll) { clearTimeout(pending.get(coll)); pending.set(coll, setTimeout(() => { pending.delete(coll); watchers.forEach(w => { if (w.coll === coll) run(w); }); }, 150)); }
  const db = {
    doc(path) {
      const [coll, id] = split(path);
      return {
        onSnapshot: (ok, err) => watch({ coll, id, err, cb: rows => ok({ exists: !!rows[0], data: () => rows[0] && rows[0].data }) }),
        set: async data => { const { error } = await sb.from('docs').upsert({ coll, id, data, updated_at: new Date().toISOString() }); if (error) throw error; changed(coll); },
        delete: async () => { const { error } = await sb.from('docs').delete().eq('coll', coll).eq('id', id); if (error) throw error; changed(coll); }
      };
    },
    collection(coll) {
      return { where: (f, op, v) => ({ onSnapshot: (ok, err) => watch({ coll, f, v, err, cb: rows => ok({ docs: rows.map(r => ({ id: r.id, data: () => r.data })) }) }) }) };
    },
    /* scanned document pages: private bucket "scans" (see setup.sql) */
    async scanUpload(blob) { const path = new Date().toISOString().slice(0, 7) + '/' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.jpg'; const { error } = await sb.storage.from('scans').upload(path, blob, { contentType: 'image/jpeg', upsert: false }); if (error) throw error; return { id: path }; },
    async scanUrl(path) { const { data, error } = await sb.storage.from('scans').createSignedUrl(path, 3600); if (error) throw error; return data.signedUrl; },
    async scanDel(path) { const { error } = await sb.storage.from('scans').remove([path]); if (error) throw error; },
    /* admin tools */
    async rows(coll, f, v) { return fetchRows({ coll, f, v }); },
    async olderThan(month) { const out = []; for (let from = 0; ; from += 1000) { const { data, error } = await sb.from('docs').select('coll,id,data').lt('data->>month', month).neq('coll', 'hist').range(from, from + 999); if (error) throw error; out.push(...data); if (data.length < 1000) break; } return out; },
    async bulkDel(list) { for (let i = 0; i < list.length; i += 200) { const part = list.slice(i, i + 200); for (const coll of [...new Set(part.map(x => x.coll))]) { const { error } = await sb.from('docs').delete().eq('coll', coll).in('id', part.filter(x => x.coll === coll).map(x => x.id)); if (error) throw error; } } },
    async bulkPut(list) { let part = [], size = 0; const flush = async () => { if (!part.length) return; const { error } = await sb.from('docs').upsert(part); if (error) throw error; part = []; size = 0; };
      for (const x of list) { const n = JSON.stringify(x.data).length; if (part.length && (size + n > 1500000 || part.length >= 300)) await flush(); part.push({ coll: x.coll, id: x.id, data: x.data, updated_at: new Date().toISOString() }); size += n; } await flush(); }
  };
  const auth = {
    async signIn(email, pw) { const { data, error } = await sb.auth.signInWithPassword({ email, password: pw }); if (error) throw new Error(/invalid/i.test(error.message) ? 'Wrong username or password' : error.message); return data.user; },
    async signOut() { try { await sb.auth.signOut(); } catch (e) {} },
    async me() { const { data } = await sb.auth.getSession(); return data && data.session ? data.session.user : null; },
    async changeOwn(pw) { const { error } = await sb.auth.updateUser({ password: pw }); if (error && !(error.code === 'same_password' || /different from the old/i.test(error.message || ''))) throw error; }, /* same password = already set by an earlier attempt whose record save failed: carry on and save the record */
    async setFor(email, pw) { const { error } = await sb.rpc('admin_set_password', { p_email: email, p_pw: pw }); if (error) throw new Error(error.message); },
    async askReset(rec) { const { error } = await sb.rpc('ask_password_reset', { p_user: rec.user, p_note: rec.note || '' }); if (error) throw new Error(error.message); }
  };
  return {
    async init(cfg) {
      // pinned copy kept on our own site (no code loaded from outside at run time)
      if (!window.supabase) await new Promise((ok, no) => { const t = document.createElement('script'); t.src = 'lib/supabase-2.121.0.min.js'; t.onload = ok; t.onerror = () => no(new Error('Could not load the database library')); document.head.appendChild(t); });
      const mod = window.supabase;
      sb = mod.createClient(cfg.url, cfg.key, { auth: { persistSession: true, storageKey: 'sgs-shift-auth' } });
      sb.channel('docs-all').on('postgres_changes', { event: '*', schema: 'public', table: 'docs' }, p => changed((p.new && p.new.coll) || (p.old && p.old.coll))).subscribe();
      return { db, auth };
    }
  };
})();
