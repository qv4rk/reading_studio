/* Reading Room 3.0 — voice engines and the voice lists.
   A voice id is "engine:key", for example google:en-us-x-iol-local, edge:en-GB-MaisieNeural, piper:en_US-amy-medium#0, kokoro:af_heart. */
'use strict';
(function (RR) {
  const { esc, nat, jparse } = RR;
  const ENGINES = [
    { id: 'google', label: 'Google', tone: true, online: false, blurb: 'Voices of the Android speech service (Google engine). Voices you installed work without internet.' },
    { id: 'edge', label: 'Edge', tone: true, online: true, blurb: 'Microsoft Edge neural voices. These come over the internet.' },
    { id: 'piper', label: 'Piper', tone: false, online: false, blurb: 'Piper voices read from your Scriptorium/ai-models/piper folder. They run on this phone.' },
    { id: 'kokoro', label: 'Kokoro', tone: false, online: false, blurb: 'Kokoro voices run on this phone from your Scriptorium/ai-models/kokoro folder.' }
  ];
  const ENGINE = Object.fromEntries(ENGINES.map(e => [e.id, e]));
  const KOKORO_ORDER = ['af_alloy', 'af_aoede', 'af_bella', 'af_heart', 'af_jessica', 'af_kore', 'af_nicole', 'af_nova', 'af_river', 'af_sarah', 'af_sky', 'am_adam', 'am_echo', 'am_eric', 'am_fenrir', 'am_liam', 'am_michael', 'am_onyx', 'am_puck', 'am_santa', 'bf_alice', 'bf_emma', 'bf_isabella', 'bf_lily', 'bm_daniel', 'bm_fable', 'bm_george', 'bm_lewis', 'ef_dora', 'em_alex', 'ff_siwis', 'hf_alpha', 'hf_beta', 'hm_omega', 'hm_psi', 'if_sara', 'im_nicola', 'jf_alpha', 'jf_gongitsune', 'jf_nezumi', 'jf_tebukuro', 'jm_kumo', 'pf_dora', 'pm_alex', 'pm_santa', 'zf_xiaobei', 'zf_xiaoni', 'zf_xiaoxiao', 'zf_xiaoyi', 'zm_yunjian', 'zm_yunxi', 'zm_yunxia', 'zm_yunyang', 'em_santa'];
  const KOKORO_LANG = { a: ['American English', 'en-US'], b: ['British English', 'en-GB'], e: ['Spanish', 'es'], f: ['French', 'fr-FR'], h: ['Hindi', 'hi'], i: ['Italian', 'it'], j: ['Japanese', 'ja'], p: ['Portuguese (Brazil)', 'pt-BR'], z: ['Mandarin Chinese', 'zh-CN'] };

  let dn = null;
  try { dn = new Intl.DisplayNames(['en'], { type: 'language' }); } catch (e) { }
  function langName(tag) {
    tag = String(tag || '').replace('_', '-');
    try { if (dn) { const n = dn.of(tag); if (n && n !== tag) return n; } } catch (e) { }
    return tag;
  }
  const cap = s => String(s || '').replace(/[_-]+/g, ' ').replace(/\b[a-z]/g, c => c.toUpperCase()).trim();
  const family = lang => String(lang || '').split(/[-_]/)[0].toLowerCase();

  const V = {
    engines: ENGINES, ENGINE,
    byEngine: { google: [], edge: [], piper: [], kokoro: [] },
    status: { google: { ok: false, note: 'Starting…' }, edge: { ok: true, note: '' }, piper: { ok: false, note: '' }, kokoro: { ok: false, note: '' } },
    raw: { google: [], piper: [], speech: null, edgeLive: null },
    fav: new Set(),

    parseId(id) {
      id = String(id || '');
      if (!id) return { engine: 'google', key: '' };
      const i = id.indexOf(':');
      if (i < 0) return { engine: 'google', key: id };                    // 2.5 stories stored a bare Android voice name
      return { engine: id.slice(0, i), key: id.slice(i + 1) };
    },
    norm(id) { const p = V.parseId(id); return id ? p.engine + ':' + p.key : ''; },

    /* ----- loading ----- */
    load() {
      const sp = jparse(nat('speechStatus'), null); V.raw.speech = sp;
      V.raw.google = jparse(nat('googleVoices'), []);
      V.raw.piper = jparse(nat('piperVoices'), []);
      V.buildGoogle(); V.buildEdge(); V.buildPiper(); V.buildKokoro();
      V.refreshStatus();
      V.fav = new Set((RR.S && RR.S.set.fav) || []);
    },
    buildGoogle() {
      const vs = V.raw.google.slice().sort((a, b) => String(a.lang).localeCompare(String(b.lang)) || (a.net ? 1 : 0) - (b.net ? 1 : 0) || String(a.name).localeCompare(String(b.name)));
      const count = {}; const out = [];
      vs.forEach(v => {
        const lang = v.lang || ''; count[lang] = (count[lang] || 0) + 1;
        const m = /-x-([a-z0-9]+)(?:-(local|network))?/i.exec(v.name || '');
        const notInst = (v.features || []).indexOf('notInstalled') >= 0;
        const gen = !m;
        out.push({
          id: 'google:' + v.name, engine: 'google', key: v.name, num: count[lang],
          name: gen ? 'Default voice' : 'Voice ' + count[lang], sub: (v.langName || langName(lang)) + (m ? ' · ' + m[1] : ''), lang: lang, fam: family(lang), gender: '?',
          tags: [v.net ? 'online' : 'on this phone', v.qName ? v.qName + ' quality' : ''].concat(notInst ? ['not installed'] : []).filter(Boolean),
          code: m ? m[1] : '', online: !!v.net, quality: v.q || 0, ready: !notInst, note: notInst ? 'Voice data is not installed. Add it in Android settings > Text-to-speech.' : '', raw: v
        });
      });
      V.byEngine.google = out;
    },
    buildEdge() {
      let rows = [];
      const live = V.raw.edgeLive;
      if (live && live.length) {
        rows = live.map(v => {
          const tag = v.VoiceTag || {}; const cats = tag.ContentCategories || [], pers = tag.VoicePersonalities || [];
          return { short: v.ShortName, name: v.ShortName.replace(/^[a-z]{2,3}(?:-[A-Za-z0-9]+)*-/, '').replace(/Neural$/, ''), g: (v.Gender || '?')[0], loc: v.Locale, cats: cats, pers: pers, friendly: v.FriendlyName || '' };
        });
      } else {
        rows = (window.EDGE_CATALOG || []).map(r => ({ short: r[0], name: r[1], g: r[2], loc: r[3], accent: r[4], cats: [], pers: [] }));
      }
      const order = { en: 0, af: 1, zu: 1, sw: 1, zh: 2, es: 3, ar: 4, he: 5 };
      const out = rows.map(r => {
        const cartoon = r.cats.indexOf('Cartoon') >= 0; const pers = r.pers.filter(p => p !== 'Friendly' && p !== 'Positive');
        const nm = r.name.replace(/([a-z])([A-Z])/g, '$1 $2');
        return {
          id: 'edge:' + r.short, engine: 'edge', key: r.short, name: nm, sub: r.accent || langName(r.loc), lang: r.loc, fam: family(r.loc),
          gender: r.g === 'F' ? 'F' : r.g === 'M' ? 'M' : '?', tags: ['online'].concat(r.cats.slice(0, 2), r.pers.slice(0, 2)), online: true, ready: true, note: '',
          rank: (cartoon ? 0 : pers.length ? 1 : 2) * 100 + (order[family(r.loc)] != null ? order[family(r.loc)] : 9)
        };
      });
      out.sort((a, b) => a.rank - b.rank || a.lang.localeCompare(b.lang) || a.name.localeCompare(b.name));
      V.byEngine.edge = out;
    },
    buildPiper() {
      const out = [];
      V.raw.piper.forEach(p => {
        const parts = String(p.key).split('-'); const lang = (parts[0] || '').replace('_', '-');
        const nm = cap(parts.length > 2 ? parts.slice(1, -1).join(' ') : parts[1] || p.key); const q = parts.length > 2 ? parts[parts.length - 1] : '';
        const base = { engine: 'piper', lang: lang, fam: family(lang), gender: '?', online: false, ready: true, note: p.prepared ? '' : 'Prepared on first use (a few seconds).' };
        if ((p.speakers || 1) <= 1) {
          out.push(Object.assign({}, base, { id: 'piper:' + p.key + '#0', key: p.key + '#0', name: nm, sub: langName(lang) + (q ? ' · ' + q : ''), tags: ['on this phone', p.mb + ' MB'].concat(q ? [q] : []) }));
        } else {
          const names = p.speakerNames || []; const max = Math.min(p.speakers, 40);
          for (let i = 0; i < max; i++) {
            out.push(Object.assign({}, base, { id: 'piper:' + p.key + '#' + i, key: p.key + '#' + i, name: nm + ' · ' + (names[i] || 'speaker ' + (i + 1)), sub: langName(lang) + (q ? ' · ' + q : '') + ' · ' + p.speakers + ' speakers', tags: ['on this phone'] }));
          }
        }
      });
      V.byEngine.piper = out;
    },
    buildKokoro() {
      const found = !!(V.raw.speech && V.raw.speech.local && V.raw.speech.local.kokoroFound);
      V.byEngine.kokoro = KOKORO_ORDER.map(k => {
        const pre = k[0], g = k[1] === 'f' ? 'F' : 'M'; const L = KOKORO_LANG[pre] || ['Unknown', 'en-US'];
        const needsDict = pre === 'j' || pre === 'z';
        return {
          id: 'kokoro:' + k, engine: 'kokoro', key: k, name: cap(k.slice(3)), sub: L[0] + ' · ' + (g === 'F' ? 'female' : 'male'), lang: L[1], fam: family(L[1]), gender: g,
          tags: ['on this phone'], online: false, ready: found && !needsDict, note: !found ? 'Needs the Kokoro files in Scriptorium/ai-models/kokoro.' : needsDict ? 'This language needs extra dictionary files.' : ''
        };
      });
    },
    refreshStatus() {
      const sp = V.raw.speech || {}; const g = sp.google || {}; const loc = sp.local || {};
      const gv = V.byEngine.google.length;
      V.status.google = { ok: !!g.ready && gv > 0, count: gv, note: !g.ready ? ('The Google speech engine did not start. ' + (g.error || '')) : gv === 0 ? 'No voices reported. Install voice data in Android settings.' : '' };
      V.status.edge = { ok: true, count: V.byEngine.edge.length, note: navigator.onLine === false ? 'Offline right now. Edge voices need the internet.' : '' };
      const pc = V.byEngine.piper.length;
      V.status.piper = { ok: !!loc.built && pc > 0, count: pc, note: !loc.built ? 'This build has no on-device engine.' : pc === 0 ? 'No voices in ' + (loc.piperFolder || 'Scriptorium/ai-models/piper') + '.' : !loc.espeak ? 'Needs speech data. Open Settings > Voices > Get speech data.' : '' };
      const kc = V.byEngine.kokoro.filter(v => v.ready).length;
      V.status.kokoro = { ok: !!loc.built && kc > 0, count: V.byEngine.kokoro.length, note: !loc.built ? 'This build has no on-device engine.' : !loc.kokoroFound ? 'Put kokoro-v1.0.int8.onnx and voices-v1.0.bin in ' + (loc.kokoroFolder || 'Scriptorium/ai-models/kokoro') + '.' : !loc.espeak ? 'Needs speech data. Open Settings > Voices > Get speech data.' : '' };
    },

    /* ----- lookups ----- */
    get(id) {
      const p = V.parseId(id); const list = V.byEngine[p.engine] || [];
      return list.find(v => v.key === p.key) || null;
    },
    list(engines) {
      let out = [];
      (engines && engines.length ? engines : ['google']).forEach(e => { out = out.concat(V.byEngine[e] || []); });
      return out;
    },
    label(v) {
      if (!v) return 'No voice chosen';
      return v.name + ' · ' + v.sub + (v.online ? ' · online' : '');
    },
    labelFor(id) {
      const v = V.get(id);
      if (v) return V.label(v);
      const p = V.parseId(id); return p.key ? (ENGINE[p.engine] ? ENGINE[p.engine].label : p.engine) + ' · ' + p.key : 'No voice chosen';
    },
    /* The first usable voice for a character: matches the gender when the engine knows it, prefers English, skips ones already used. */
    pick(gender, engines, avoid) {
      const list = V.list(engines).filter(v => v.ready); if (!list.length) return null;
      avoid = avoid || [];
      const region = v => /^en[-_]US$/i.test(v.lang) ? 0 : /^en[-_]GB$/i.test(v.lang) ? 1 : v.fam === 'en' ? 2 : 0;
      const score = v => (v.fam === 'en' ? 0 : 10) + region(v) + (gender && gender !== '?' && v.gender === gender ? 0 : v.gender === '?' ? 3 : 6) + (avoid.indexOf(v.id) >= 0 ? 50 : 0) + (v.online ? 1 : 0);
      return list.slice().sort((a, b) => score(a) - score(b))[0];
    },
    engineOf(id) { return V.parseId(id).engine; },
    isFav(id) { return V.fav.has(id); },
    toggleFav(id) { if (V.fav.has(id)) V.fav.delete(id); else V.fav.add(id); RR.S.set.fav = Array.from(V.fav); RR.save(); },

    /* ----- text reports (Settings > Voices > Export) ----- */
    report(engine) {
      const L = []; const pad = (s, n) => String(s).padEnd(n);
      const sp = V.raw.speech || {};
      if (engine === 'google') {
        const g = (sp.google || {});
        L.push('GOOGLE / ANDROID VOICES');
        L.push('Engine in use: ' + (g.engine || 'unknown') + '   Ready: ' + !!g.ready + '   Voices: ' + V.raw.google.length);
        L.push('Installed speech engines: ' + ((g.engines || []).map(e => e.label + ' (' + e.pkg + ')' + (e.used ? ' *in use*' : '')).join('; ') || 'none reported'));
        L.push('');
        L.push(pad('#', 4) + pad('name', 30) + pad('language', 22) + pad('quality', 11) + pad('latency', 9) + pad('online', 8) + 'features');
        V.raw.google.slice().sort((a, b) => String(a.lang).localeCompare(String(b.lang)) || String(a.name).localeCompare(String(b.name))).forEach((v, i) => {
          L.push(pad(i + 1, 4) + pad(v.name, 30) + pad(v.lang + ' ' + (v.langName || ''), 22).slice(0, 22) + pad(v.qName || v.q, 11) + pad(v.latency || '', 9) + pad(v.net ? 'yes' : 'no', 8) + (v.features || []).join(', '));
        });
      } else if (engine === 'edge') {
        L.push('EDGE VOICES (' + V.byEngine.edge.length + ')   source: ' + (V.raw.edgeLive ? 'live list from the service' : 'list bundled with the app'));
        L.push('');
        L.push(pad('#', 4) + pad('ShortName', 36) + pad('Gender', 8) + pad('Locale', 9) + 'Tags');
        V.byEngine.edge.forEach((v, i) => L.push(pad(i + 1, 4) + pad(v.key, 36) + pad(v.gender === 'F' ? 'Female' : v.gender === 'M' ? 'Male' : '', 8) + pad(v.lang, 9) + v.tags.filter(t => t !== 'online').join(', ')));
      } else if (engine === 'piper') {
        L.push('PIPER VOICES (' + V.raw.piper.length + ' files)   folder: ' + ((sp.local && sp.local.piperFolder) || ''));
        L.push('');
        V.raw.piper.forEach((p, i) => L.push(pad(i + 1, 4) + pad(p.key, 46) + pad(p.mb + ' MB', 9) + pad((p.speakers || 1) + ' speaker(s)', 14) + (p.prepared ? 'prepared' : 'prepared on first use')));
      } else {
        L.push('KOKORO VOICES (' + V.byEngine.kokoro.length + ')   files found: ' + !!(sp.local && sp.local.kokoroFound));
        L.push('');
        V.byEngine.kokoro.forEach((v, i) => L.push(pad(i + 1, 4) + pad(v.key, 16) + pad(v.name, 14) + pad(v.sub, 34) + (v.ready ? 'ready' : v.note)));
      }
      return L.join('\n') + '\n';
    },
    reportAll() { return ENGINES.map(e => V.report(e.id)).join('\n\n'); }
  };
  RR.Voices = V;
})(window.RR);
