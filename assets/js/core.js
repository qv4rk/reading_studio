/* Reading Room 3.0 — state, the current story, and the library. */
'use strict';
(function (RR) {
  const { $, nat, clone, jparse, toast, nf } = RR; const T = RR.Text; const NAT = RR.NAT;
  const KEY = 'feisttech_reading_room_v3';
  const DEF_SET = {
    rate: 1, mode: 'flow', modelName: 'ai-hub-models/Qwen3-4B-Instruct-2507', api: { url: 'http://127.0.0.1:11434/v1/chat/completions', model: '' },
    fav: [], last: '', askedFiles: false, opts: { cards: true, guess: true, quotes: false, narr: false }, engines: ['google'], edgeFallback: true
  };
  const newId = () => 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const blankStory = () => ({ id: newId(), title: '', text: '', cast: [], over: {}, model: {}, narrCard: '', narrVoice: '', narrEngines: null, pos: 0, origin: '' });

  const Store = {
    load() { try { const raw = NAT ? NAT.getState() : localStorage.getItem(KEY); return raw ? JSON.parse(raw) : null; } catch (e) { return null; } },
    save(o) { try { const t = JSON.stringify(o); if (NAT) NAT.setState(t); else localStorage.setItem(KEY, t); return true; } catch (e) { return false; } }
  };
  function migrate(o) {
    const S = { set: clone(DEF_SET), story: blankStory() };
    if (!o) return S;
    if (o.v === 3) { Object.assign(S.set, o.set || {}); S.set.opts = Object.assign({}, DEF_SET.opts, (o.set || {}).opts || {}); S.set.api = Object.assign({}, DEF_SET.api, (o.set || {}).api || {}); Object.assign(S.story, o.story || {}); return S; }
    ['rate', 'mode', 'modelName', 'api', 'askedFiles'].forEach(k => { if (o[k] != null) S.set[k] = o[k]; });
    S.set.opts = Object.assign({}, DEF_SET.opts, o.opts || {});
    ['title', 'text', 'cast', 'over', 'model', 'narrCard', 'narrVoice', 'pos', 'origin'].forEach(k => { if (o[k] != null) S.story[k] = o[k]; });
    if (o.storyId) S.story.id = o.storyId;
    return S;
  }
  RR.S = migrate(Store.load());
  RR.P = T.parse(''); RR.R = []; RR.U = []; RR.PU = []; RR.Heads = []; RR.ST = null;

  let saveT;
  function save() {
    const chip = $('#savechip'); if (chip) chip.textContent = 'Saving…';
    clearTimeout(saveT);
    saveT = setTimeout(() => { const ok = Store.save({ v: 3, set: RR.S.set, story: RR.S.story }); const c = $('#savechip'); if (c) c.textContent = ok ? 'Saved' : 'Not saved'; }, 350);
    Lib.touch();
  }
  RR.save = save;

  function stream() { if (!RR.ST) RR.ST = T.compileStream(RR.PU, RR.R); return RR.ST; }
  RR.stream = stream;
  function reattr() { RR.R = T.attribute(RR.P, RR.S.story.cast, RR.S.story.over, RR.S.story.model); RR.ST = null; }
  function reparse() { RR.P = T.parse(RR.S.story.text); const u = T.buildUnits(RR.P); RR.U = u.U; RR.PU = u.PU; RR.Heads = u.Heads; reattr(); }
  RR.reattr = reattr; RR.reparse = reparse;
  function counts() { const c = { sure: 0, likely: 0, guess: 0, unknown: 0, model: 0, you: 0 }; RR.R.forEach(r => { if (r) c[r.conf]++; }); return c; }
  RR.counts = counts;
  const needs = r => r && (r.conf === 'guess' || r.conf === 'unknown' || r.conf === 'model');
  RR.needs = needs;
  function castCount(c) { let n = 0; RR.R.forEach(r => { if (r && r.c === c) n++; }); return n; }
  RR.castCount = castCount;
  function assignHues() { RR.S.story.cast.forEach((c, i) => { if (!c.hue) c.hue = T.HUES[i % T.HUES.length]; }); }
  RR.assignHues = assignHues;
  RR.hueOf = c => c ? c.hue : T.NARR_HUE;

  /* Engines ticked on a card decide which voices its dropdown lists. */
  function castEngines(c) {
    if (c.engines && c.engines.length) return c.engines;
    return [c.voice ? RR.Voices.engineOf(c.voice) : ((RR.S.set.engines && RR.S.set.engines[0]) || 'google')];
  }
  RR.castEngines = castEngines;
  function autoVoices() {
    const V = RR.Voices; let ch = false; const used = []; const st = RR.S.story;
    function fix(holder, key, gender, engines) {
      if (holder[key] && !/:/.test(holder[key])) { holder[key] = 'google:' + holder[key]; ch = true; }   // 2.5 stored bare Android voice names
      const cur = V.get(holder[key]);
      if (!cur || !cur.ready || engines.indexOf(cur.engine) < 0) { const v = V.pick(gender, engines, used); if (v) { holder[key] = v.id; ch = true; } }
      if (holder[key]) used.push(holder[key]);
    }
    if (!st.narrEngines || !st.narrEngines.length) st.narrEngines = [(RR.S.set.engines && RR.S.set.engines[0]) || 'google'];
    fix(st, 'narrVoice', '?', st.narrEngines);
    st.cast.forEach(c => { if (!c.engines || !c.engines.length) c.engines = [c.voice ? V.engineOf(c.voice) : 'google']; fix(c, 'voice', c.gender, c.engines); });
    if (ch) save();
  }
  RR.autoVoices = autoVoices;

  const Lib = {
    t: null,
    touch() { clearTimeout(Lib.t); Lib.t = setTimeout(Lib.saveNow, 2500); },
    status() {
      const c = counts(), Q = RR.P.quotes.length;
      if (!Q) return { status: 'untagged', q: 0, t: 0 };
      const open = c.guess + c.unknown + c.model, done = Q - open;
      return { status: open === 0 ? 'tagged' : (done > 0 ? 'partial' : 'untagged'), q: Q, t: done };
    },
    firstLine(t) { const l = String(t || '').split('\n').find(x => x.trim()); return (l || 'Untitled').replace(/^#+\s*/, '').trim().slice(0, 40); },
    saveNow() {
      clearTimeout(Lib.t); const st = RR.S.story;
      if (!NAT || !st.text || !st.text.trim()) return;
      try {
        if (!NAT.hasAllFiles()) return;
        const s = Lib.status();
        const meta = { id: st.id, title: st.title || Lib.firstLine(st.text), words: RR.P.words, quotes: s.q, tagged: s.t, status: s.status, origin: st.origin || '', cast: st.cast.length, updated: Date.now() };
        NAT.libWrite(st.id + '.json', JSON.stringify(st)); NAT.libWrite(st.id + '.meta.json', JSON.stringify(meta));
      } catch (e) { }
    },
    metas() { return jparse(nat('libMetas'), []).sort((a, b) => (b.updated || 0) - (a.updated || 0)); },
    read(id) { const raw = String(nat('libRead', id + '.json') || ''); return raw ? jparse(raw, null) : null; },
    remove(id) { nat('libDelete', id); }
  };
  RR.Lib = Lib;

  function applyStory(o) {
    if (RR.Player && RR.Player.playing) RR.Player.stop();
    const st = Object.assign(blankStory(), o || {});
    if (o && o.storyId && !o.id) st.id = o.storyId;
    st.cast = (st.cast || []).map(c => Object.assign({ aliases: [], gender: '?', card: '', pitch: '' }, c));
    RR.S.story = st; if (RR.Player) RR.Player.i = st.pos || 0;
    reparse(); assignHues(); autoVoices();
  }
  RR.newStory = function () { Lib.saveNow(); applyStory(blankStory()); save(); };
  RR.loadStory = function (o) { Lib.saveNow(); applyStory(o); save(); };
  RR.openAsNewStory = function (text, fname) {
    Lib.saveNow(); applyStory(blankStory());
    const st = RR.S.story; st.title = String(fname || '').replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim(); st.text = String(text || '');
    reparse(); save();
    return T.hasTags(st.text);
  };
  RR.importTagged = function () {
    const st = RR.S.story; const r = T.parseTagged(st.text);
    if (RR.Player && RR.Player.playing) RR.Player.stop();
    const old = new Map(st.cast.map(c => [c.name.toLowerCase(), c]));
    st.text = r.text;
    st.cast = r.cast.map(c => { const ex = old.get(c.name.toLowerCase()); if (ex) { if (c.card && !ex.card) ex.card = c.card; return ex; } return { name: c.name, aliases: [], gender: '?', card: c.card }; });
    if (r.narrCard) st.narrCard = r.narrCard;
    st.over = {}; st.model = {}; st.origin = 'pretagged';
    reparse();
    const nar = T.narrationText(RR.P);
    st.cast.forEach(c => { if (c.gender === '?') { const g = T.genderOf(c.name, nar); if (g === 'F' || g === 'M') { c.gender = g; if (!c.card) c.card = g === 'F' ? 'ARIA' : 'GUY'; } } });
    mergeCast(T.speakerNamesFromTags(RR.P, st.cast));
    const sp = r.speakers; let j = 0, hit = 0;
    RR.P.quotes.forEach(q => {
      if (j >= sp.length) return; const k = T.normKey(q.s); let at = -1;
      for (let a = j; a < Math.min(sp.length, j + 4); a++) { if (sp[a].key === k) { at = a; break; } }
      if (at >= 0) { st.over[q.key] = sp[at].name; j = at + 1; hit++; }
    });
    assignHues(); autoVoices(); reattr(); save();
    return { hit: hit, total: RR.P.quotes.length, cast: st.cast.length };
  };
  function mergeCast(found) {
    const st = RR.S.story; let added = 0;
    found.forEach(f => {
      const ex = st.cast.find(c => c.name.toLowerCase() === f.name.toLowerCase());
      if (ex) { (f.aliases || []).forEach(a => { if (!(ex.aliases || []).includes(a) && a !== ex.name) ex.aliases = (ex.aliases || []).concat([a]); }); return; }
      st.cast.push({ name: f.name, aliases: f.aliases || [], gender: f.gender || '?', card: f.gender === 'F' ? 'ARIA' : f.gender === 'M' ? 'GUY' : '' }); added++;
    });
    assignHues(); autoVoices(); return added;
  }
  RR.mergeCast = mergeCast;
})(window.RR);
