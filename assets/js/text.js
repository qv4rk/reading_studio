/* Reading Room 3.0 — text engine: parsing, cast detection, speaker attribution, tagged text.
   Pure functions (no page access) so they can be tested outside the app. Ported from the tested 2.5 rules. */
'use strict';
(function (root) {
  const RR = root.RR = root.RR || {};
  const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  function hash(s) { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); }

  const VERBS = 'said|says|asked|asks|replied|replies|answered|answers|whispered|whispers|shouted|shouts|muttered|mutters|called|calls|cried|cries|snapped|snaps|added|adds|continued|continues|murmured|murmurs|demanded|demands|offered|offers|insisted|insists|began|begins|laughed|laughs|sighed|sighs|growled|growls|hissed|hisses|barked|barks|exclaimed|remarked|remarks|stated|states|warned|warns|suggested|suggests|wondered|wonders|breathed|urged|agreed|agrees|admitted|admits|protested|interrupted|yelled|yells|screamed|screams|announced|announces|declared|declares|explained|explains|told|tells|noted|notes|observed|observes|responded|responds|retorted|stammered|whimpered|pleaded|begged|scoffed|sneered|groaned|mumbled|ordered|orders|instructed|queried|inquired|conceded|mused|quipped|ventured|finished|repeated|echoed|prompted|reminded|reasoned|gasped|chuckled|grumbled|bellowed|managed|spat|confessed|cautioned|pressed|persisted|countered|conceded';
  const TITLES = 'Captain|Capt|Doctor|Dr|Mr|Mrs|Ms|Miss|Sir|Lady|Lord|Father|General|Colonel|Professor|Prof|Sergeant|Commander|Lieutenant|Major|Admiral|King|Queen|Prince|Princess|Judge|Officer|Inspector|Detective|Madam|Madame|Uncle|Aunt';
  const STOP = new Set(('The A An He She They It We I You His Her Their Then And But So Now When As If Yes No Well Oh Mr Mrs Ms Dr Sir Lady Lord Miss This That These Those There Here What Why How Who Where Which Not Just Only Still Even Maybe Perhaps Please Sure Okay Hello Thanks Thank Monday Tuesday Wednesday Thursday Friday Saturday Sunday January February March April May June July August September October November December Captain Capt Doctor Professor Sergeant Commander Lieutenant Major Admiral Judge Officer Inspector Detective God Chapter').split(' '));
  const HUES = ['#f2ca50', '#44e2cd', '#ff9e8a', '#8ab4ff', '#c6a8ff', '#9be28a', '#ff8fb8', '#d8c9a3', '#7fd6ff', '#ffb86b'];
  const NARR_HUE = '#9fb3ad';
  const NAMETOK = "[A-Z][a-z]{1,}(?:['’-][A-Za-z]+)?";

  /* ---------- parsing ---------- */
  function splitSegs(t) {
    const segs = []; let buf = '', q = '', open = null;
    for (let k = 0; k < t.length; k++) {
      const ch = t[k];
      if (open === null) {
        if (ch === '“' || ch === '"' || ch === '«') { if (buf) { segs.push({ t: 'n', s: buf }); buf = ''; } open = (ch === '“') ? '”' : (ch === '«') ? '»' : '"'; q = ''; }
        else buf += ch;
      } else {
        if (ch === open || (open === '”' && ch === '"')) { segs.push({ t: 'q', s: q, closed: true }); q = ''; open = null; }
        else q += ch;
      }
    }
    if (open !== null) segs.push({ t: 'q', s: q, closed: false }); else if (buf) segs.push({ t: 'n', s: buf });
    return segs;
  }
  function parse(text) {
    const paras = [], quotes = []; let prevOpen = false;
    String(text || '').replace(/\r\n?/g, '\n').split('\n').forEach(line => {
      const t = line.trim(); if (!t) return;
      const heading = t.length < 90 && /^(#{1,6}\s|chapter\b|part\b|prologue\b|epilogue\b|book\b|act\b|scene\b)/i.test(t);
      const p = { i: paras.length, heading: heading, segs: heading ? [{ t: 'n', s: t.replace(/^#{1,6}\s*/, '') }] : splitSegs(t), qs: [] };
      paras.push(p);
      if (heading) { prevOpen = false; return; }
      const sg = p.segs;
      const startsQuote = /^[“"«]/.test(t);
      let n = 0;
      sg.forEach((s, si) => {
        if (s.t !== 'q') return;
        const pv = si > 0 && sg[si - 1].t === 'n' ? sg[si - 1].s : '';
        const nx = si < sg.length - 1 && sg[si + 1].t === 'n' ? sg[si + 1].s : '';
        const words = s.s.trim().split(/\s+/).filter(Boolean).length;
        if (words === 0 || (words <= 3 && s.closed && pv.trim() && !/[,:;.!?—–-]\s*$/.test(pv.trim()) && /^\s*[a-z]/.test(nx))) { s.inline = true; return; }
        const q = { id: quotes.length, p: p.i, si: si, s: s.s, closed: s.closed, cont: (n === 0 && si === 0 && startsQuote && prevOpen), n: n, key: p.i + ':' + n + ':' + hash(s.s.slice(0, 28)), pv: pv, nx: nx, alone: false };
        s.q = q; p.qs.push(q); quotes.push(q); n++;
      });
      const nonq = sg.filter(s => s.t === 'n').map(s => s.s).join('').trim();
      p.qs.forEach(q => q.alone = (nonq === ''));
      const last = sg[sg.length - 1];
      prevOpen = !!(last && last.t === 'q' && !last.closed);
    });
    const tt = String(text || '').trim();
    return { paras: paras, quotes: quotes, words: (tt ? tt.split(/\s+/).length : 0) };
  }

  /* ---------- cast ---------- */
  function narrationText(P) { const out = []; P.paras.forEach(p => { if (!p.heading) p.segs.forEach(s => { if (s.t === 'n') out.push(s.s); }); }); return out.join('\n'); }
  function genderOf(name, nar) {
    const nre = new RegExp('\\b' + reEsc(name) + '\\b');
    const sents = nar.match(/[^.!?\n]+[.!?]*/g) || []; let f = 0, m = 0;
    for (let i = 0; i < sents.length; i++) {
      const sn = sents[i], x = nre.exec(sn); if (!x) continue;
      const tail = sn.slice(x.index + name.length);
      if (/\b(she|hers|herself)\b/i.test(tail) || /\bher\s+(?!(?:to|in|on|at|and|but|for|with|from|about|as|that|was|is|had|were|a|the)\b)[a-z]+/i.test(tail)) f++;
      if (/\b(he|his|himself)\b/i.test(tail)) m++;
      const others = (sn.trim().split(/\s+/).slice(1).join(' ').match(/\b[A-Z][a-z]+/g) || []).filter(t => t !== name && !STOP.has(t));
      if (others.length <= 1 && i + 1 < sents.length) { const nx = /^\s*(he|she)\b/i.exec(sents[i + 1]); if (nx) { if (nx[1].toLowerCase() === 'she') f++; else m++; } }
    }
    return (f >= 1 && f >= 2 * m) ? 'F' : (m >= 1 && m >= 2 * f) ? 'M' : '?';
  }
  function detectCast(P) {
    const nar = narrationText(P); const found = new Map();
    function add(toks) {
      toks = toks.filter(Boolean);
      while (toks.length && STOP.has(toks[0])) toks.shift();
      while (toks.length && STOP.has(toks[toks.length - 1])) toks.pop();
      if (!toks.length) return;
      const nm = toks[0]; if (nm.length < 3 || STOP.has(nm)) return;
      let c = found.get(nm); if (!c) { c = { name: nm, aliases: new Set(), count: 0 }; found.set(nm, c); }
      c.count++; if (toks.length > 1) c.aliases.add(toks.join(' '));
    }
    const reA = new RegExp('\\b(?:(?:' + TITLES + ')\\.?\\s+)?(' + NAMETOK + ')(?:\\s+(' + NAMETOK + '))?\\s+(?:\\w+ly\\s+)?(?:' + VERBS + ')\\b', 'g');
    const reB = new RegExp('\\b(?:' + VERBS + ')\\s+(?:\\w+ly\\s+)?(?:(?:' + TITLES + ')\\.?\\s+)?(' + NAMETOK + ')(?:\\s+(' + NAMETOK + '))?', 'g');
    let m;
    while ((m = reA.exec(nar))) add([m[1], m[2]]);
    while ((m = reB.exec(nar))) add([m[1], m[2]]);
    const list = Array.from(found.values());
    list.forEach(c => {
      list.forEach(o => {
        if (o === c || !found.has(o.name) || !found.has(c.name)) return;
        o.aliases.forEach(a => { const parts = a.split(' '); if (parts[parts.length - 1] === c.name && o.name !== c.name) { o.count += c.count; o.aliases.add(c.name); found.delete(c.name); } });
      });
    });
    let res = Array.from(found.values());
    const minCount = res.length <= 6 ? 1 : 2;
    res = res.filter(c => c.count >= minCount).sort((a, b) => b.count - a.count).slice(0, 14);
    res.forEach(c => { c.gender = genderOf(c.name, nar); c.aliases = Array.from(c.aliases); });
    return res;
  }
  function suggestNames(P, text, cast) {
    const nar = narrationText(P); const cnt = new Map();
    (String(text).match(/\b[A-Z][a-z]{2,}\b/g) || []).forEach(t => cnt.set(t, (cnt.get(t) || 0) + 1));
    const lc = new Set((String(text).match(/\b[a-z]{3,}\b/g) || []));
    const have = new Set(); cast.forEach(c => [c.name].concat(c.aliases || []).forEach(a => String(a).split(/\s+/).forEach(t => have.add(t.toLowerCase()))));
    const min = P.words < 1500 ? 2 : 3; const out = [];
    cnt.forEach((n, t) => {
      if (n < min || STOP.has(t) || have.has(t.toLowerCase()) || lc.has(t.toLowerCase())) return;
      const g = genderOf(t, nar); const mid = (String(text).match(new RegExp('[a-z,;]\\s+' + t + '\\b', 'g')) || []).length;
      if (!mid && g === '?') return; out.push({ name: t, count: n, gender: g });
    });
    return out.sort((a, b) => b.count - a.count).slice(0, 10);
  }
  function speakerNamesFromTags(P, cast) {
    const nar = narrationText(P);
    const reA = new RegExp('\\b(?:(?:' + TITLES + ')\\.?\\s+)?(' + NAMETOK + ')(?:\\s+(' + NAMETOK + '))?\\s+(?:\\w+ly\\s+)?(?:' + VERBS + ')\\b', 'g');
    const reB = new RegExp('\\b(?:' + VERBS + ')\\s+(?:\\w+ly\\s+)?(?:(?:' + TITLES + ')\\.?\\s+)?(' + NAMETOK + ')(?:\\s+(' + NAMETOK + '))?', 'g');
    const found = new Map();
    function add(a, b) {
      if (!a || a.length < 3 || STOP.has(a)) return;
      const low = a.toLowerCase();
      if (cast.some(c => c.name.toLowerCase() === low || (c.aliases || []).some(x => x.toLowerCase() === low || x.toLowerCase().split(' ')[0] === low))) return;
      let f = found.get(a); if (!f) { f = { name: a, aliases: [], count: 0 }; found.set(a, f); }
      f.count++; if (b && !STOP.has(b)) { const full = a + ' ' + b; if (!f.aliases.includes(full)) f.aliases.push(full); }
    }
    let m;
    while ((m = reA.exec(nar))) add(m[1], m[2]);
    while ((m = reB.exec(nar))) add(m[1], m[2]);
    return Array.from(found.values()).map(f => ({ name: f.name, aliases: f.aliases, gender: genderOf(f.name, nar) }));
  }

  /* ---------- attribution ---------- */
  function gendered(want, recent) {
    let unk = null;
    for (let i = recent.length - 1; i >= 0 && i >= recent.length - 8; i--) { const g = recent[i].gender; if (g === want) return recent[i]; if (g === '?' && !unk) unk = recent[i]; }
    return unk;
  }
  function lastTag(re, tail) {
    re.lastIndex = 0; let best = null, m;
    while ((m = re.exec(tail))) { const rest = tail.slice(m.index + m[0].length); if (rest.length <= 60 && !/[.!?]/.test(rest)) best = m[1]; if (m.index === re.lastIndex) re.lastIndex++; }
    return best;
  }
  function attribute(P, cast, over, model) {
    over = over || {}; model = model || {};
    const entries = [];
    cast.forEach(c => { [c.name].concat(c.aliases || []).forEach(a => { a = (a || '').trim(); if (a && !entries.some(e => e.a === a)) entries.push({ a: a, c: c }); }); });
    entries.sort((x, y) => y.a.length - x.a.length);
    const map = new Map(); entries.forEach(e => { if (!map.has(e.a)) map.set(e.a, e.c); });
    const out = new Array(P.quotes.length);
    if (!entries.length) { P.quotes.forEach((q, i) => out[i] = { c: null, conf: 'unknown', why: '' }); return out; }
    const alt = entries.map(e => reEsc(e.a)).join('|');
    const T = '(?:(?:' + TITLES + ')\\.?\\s+)?', ADV = '(?:\\w+ly\\s+)?';
    const MT = {
      aNV: new RegExp('^[\\s,.;:—–-]*' + T + '(' + alt + ')\\s+' + ADV + '(?:' + VERBS + ')\\b'),
      aVN: new RegExp('^[\\s,.;:—–-]*(?:' + VERBS + ')\\s+' + ADV + T + '(' + alt + ')\\b'),
      bNV: new RegExp('(?:^|[^A-Za-z])' + T + '(' + alt + ')\\s+' + ADV + '(?:' + VERBS + ')\\b', 'g'),
      bVN: new RegExp('\\b(?:' + VERBS + ')\\s+' + ADV + T + '(' + alt + ')\\b', 'g'),
      aBeat: new RegExp('^[\\s,.;:—–-]*' + T + '(' + alt + ')\\b'),
      ment: new RegExp('(?:^|[^A-Za-z])' + T + '(' + alt + ')(?![A-Za-z])', 'g'),
      pa: new RegExp('^[\\s,.;:—–-]*(he|she)\\s+' + ADV + '(?:' + VERBS + ')\\b', 'i'),
      pa2: new RegExp('^[\\s,.;:—–-]*(?:' + VERBS + ')\\s+(he|she)\\b', 'i'),
      pAfter: /^[\s,.;:—–-]*(he|she)\b/i, pBefore: /^[\s,.;:—–-]*(he|she)\b/i,
      pb: new RegExp('\\b(he|she)\\s+' + ADV + '(?:' + VERBS + ')\\b', 'gi')
    };
    const recent = []; let run = []; let lastP = -9; let prev = null;
    function noteMentions(text) { MT.ment.lastIndex = 0; let m; while ((m = MT.ment.exec(text))) { const c = map.get(m[1]); if (c) recent.push(c); if (m.index === MT.ment.lastIndex) MT.ment.lastIndex++; } }
    P.paras.forEach(p => {
      if (p.heading) { run = []; prev = null; return; }
      if (p.qs.length && p.i - lastP > 1) run = [];
      p.segs.forEach((s, si) => {
        if (s.t === 'n') { noteMentions(s.s); return; }
        const q = s.q; if (!q) return;
        let r = null; const after = q.nx || '', before = q.pv || '';
        if (q.cont && prev && prev.c) r = { c: prev.c, conf: 'sure', why: 'continues the previous paragraph' };
        if (!r) { let m = MT.aNV.exec(after) || MT.aVN.exec(after); if (m) { const c = map.get(m[1]); if (c) r = { c: c, conf: 'sure', why: 'named in the speech tag' }; } }
        if (!r) { const tail = before.slice(-160); const nm = lastTag(MT.bNV, tail) || lastTag(MT.bVN, tail); if (nm) { const c = map.get(nm); if (c) r = { c: c, conf: 'sure', why: 'named in the speech tag' }; } }
        if (!r) {
          let m = MT.pa.exec(after) || MT.pa2.exec(after); let g = m ? m[1].toLowerCase() : null;
          if (!g) { const tail = before.slice(-120); MT.pb.lastIndex = 0; let mm, last = null; while ((mm = MT.pb.exec(tail))) { const rest = tail.slice(mm.index + mm[0].length); if (rest.length <= 60 && !/[.!?]/.test(rest)) last = mm[1].toLowerCase(); if (mm.index === MT.pb.lastIndex) MT.pb.lastIndex++; } g = last; }
          if (g) { const c = gendered(g === 'she' ? 'F' : 'M', recent); if (c) r = { c: c, conf: 'likely', why: '“' + g + '” in the speech tag' }; }
        }
        if (!r) { let m = MT.aBeat.exec(after); if (m) { const c = map.get(m[1]); if (c) r = { c: c, conf: 'likely', why: 'action beat after the quote' }; } }
        if (!r && before.trim()) { const ls = before.trim().split(/[.!?]+["”]?\s+/).pop(); const m = MT.aBeat.exec(ls); if (m) { const c = map.get(m[1]); if (c) r = { c: c, conf: 'likely', why: 'action beat before the quote' }; } }
        if (!r) {
          let m = MT.pAfter.exec(after); let g = m ? m[1].toLowerCase() : null;
          if (!g && before.trim()) { const ls = before.trim().split(/[.!?]+["”]?\s+/).pop(); const mm = MT.pBefore.exec(ls); if (mm) g = mm[1].toLowerCase(); }
          if (g) { const c = gendered(g === 'she' ? 'F' : 'M', recent); if (c) r = { c: c, conf: 'likely', why: '“' + g + '” in the action beat' }; }
        }
        if (!r && q.alone && prev && prev.c && lastP === p.i - 1) {
          for (let k = run.length - 1; k >= 0; k--) { if (run[k] && run[k] !== prev.c) { r = { c: run[k], conf: 'guess', why: 'takes turns with the previous speaker' }; break; } }
        }
        if (!r) r = { c: null, conf: 'unknown', why: 'no speaker named near this quote' };
        if ((r.conf === 'guess' || r.conf === 'unknown') && model[q.key]) { const c = cast.find(x => x.name === model[q.key]); if (c) r = { c: c, conf: 'model', why: 'suggested by the model' }; }
        const ov = over[q.key];
        if (ov !== undefined) {
          if (ov === '@narrator') r = { c: null, narr: true, conf: 'you', why: 'you marked this as narration' };
          else { const c = cast.find(x => x.name === ov); if (c) r = { c: c, conf: 'you', why: 'your choice' }; }
        }
        out[q.id] = r;
        if (r.c) recent.push(r.c);
        run.push(r.c || null); if (run.length > 12) run.shift();
        prev = r; lastP = p.i;
      });
    });
    return out;
  }

  /* ---------- speech units and the backend stream ---------- */
  const ABBR = /\b(?:Mr|Mrs|Ms|Dr|St|Capt|Col|Gen|Lt|Sgt|Prof|Sr|Jr|vs|No)\.$/;
  function splitSent(t) {
    t = t.replace(/\s+/g, ' ').trim(); if (!t) return [];
    const raw = t.split(/(?<=[.!?…]["”’)\]]*)\s+/), out = [];
    raw.forEach(x => { if (out.length && ABBR.test(out[out.length - 1])) out[out.length - 1] += ' ' + x; else out.push(x); });
    return out;
  }
  const hasWord = t => /[\p{L}\p{N}]/u.test(t);
  function buildUnits(P) {
    const U = [], PU = [], Heads = [];
    P.paras.forEach(p => {
      const blocks = [];
      if (p.heading) { Heads.push({ p: p.i, text: p.segs[0].s }); blocks.push({ h: true, text: p.segs[0].s }); PU.push(blocks); return; }
      let acc = '';
      const flush = () => { const t = acc.trim(); acc = ''; if (!t) return; const b = { t: 'n', text: t, sents: [] }; splitSent(t).forEach(x => { if (hasWord(x)) { b.sents.push({ u: U.length, text: x }); U.push({ p: p.i, b: blocks.length, q: -1, text: x }); } else b.sents.push({ u: -1, text: x }); }); blocks.push(b); };
      p.segs.forEach(s => {
        if (s.t === 'n') { acc += s.s; return; }
        if (!s.q) { acc += '“' + s.s + (s.closed ? '”' : ''); return; }
        flush();
        const b = { t: 'q', q: s.q.id, text: s.s.trim(), sents: [] };
        splitSent(s.s).forEach(x => { if (hasWord(x)) { b.sents.push({ u: U.length, text: x }); U.push({ p: p.i, b: blocks.length, q: s.q.id, text: x }); } else b.sents.push({ u: -1, text: x }); });
        blocks.push(b);
      });
      flush(); PU.push(blocks);
    });
    return { U: U, PU: PU, Heads: Heads };
  }
  function speakerOf(R, qid) { const r = R[qid]; if (r && r.c) return r.c.name; if (r && r.narr) return 'Narrator'; return null; }
  function compileStream(PU, R) {
    const lines = [], lineOf = {}; let open = 0;
    PU.forEach(blocks => blocks.forEach(b => {
      if (b.h) { lines.push({ kind: 'h', text: b.text }); return; }
      if (b.t === 'n') { if (b.text) lines.push({ kind: 'n', tag: 'Narrator', text: b.text }); return; }
      const r = R[b.q], nm = speakerOf(R, b.q);
      const pend = !nm || (r && (r.conf === 'guess' || r.conf === 'unknown')); if (pend) open++;
      lines.push({ kind: 'q', q: b.q, tag: nm || 'Narrator', pending: pend, text: '“' + b.text + '”' }); lineOf[b.q] = lines.length;
    }));
    return { lines: lines, lineOf: lineOf, open: open };
  }
  function streamText(st) { return st.lines.map(l => '[SPKR: ' + (l.kind === 'h' ? 'Narrator' : l.tag) + ']\n' + l.text).join('\n\n') + '\n'; }

  /* ---------- export ---------- */
  function exportText(P, R, o, narrCard) {
    const lines = [], seen = new Set(); let unk = 0;
    P.paras.forEach(p => {
      if (p.heading) { lines.push(p.segs[0].s); lines.push(''); return; }
      const rowl = [];
      function narr(t) { t = t.replace(/\s+/g, ' ').trim(); if (!t) return; if (!/[A-Za-z0-9]/.test(t) && t.length < 3) return; rowl.push((o.narr ? '[SPKR: Narrator' + (narrCard ? '|' + narrCard : '') + ']\n' : '') + t); }
      p.segs.forEach(s => {
        if (s.t === 'n') { narr(s.s); return; }
        if (!s.q) { narr('“' + s.s + '”'); return; }
        const r = R[s.q.id]; const txt = o.quotes ? ('“' + s.s.trim() + (s.closed ? '”' : '')) : s.s.trim();
        let c = r ? r.c : null;
        if (c && r.conf === 'guess' && !o.guess) c = null;
        if (r && r.narr) c = null;
        if (!c) { if (!(r && r.narr)) unk++; narr(txt); return; }
        const tag = '[SPKR: ' + c.name + ((o.cards && c.card && !seen.has(c.name)) ? '|' + c.card : '') + ']';
        seen.add(c.name); rowl.push(tag + '\n' + txt);
      });
      if (rowl.length) { lines.push(rowl.join('\n')); lines.push(''); }
    });
    return { text: lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n', unknown: unk };
  }

  /* ---------- tagged text ---------- */
  function hasTags(t) { return /\[SPKR:/i.test(String(t || '')); }
  function normKey(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9\u00C0-\u024F]+/g, ' ').trim().slice(0, 60); }
  function parseTagged(raw) {
    const lines = String(raw || '').replace(/\r\n?/g, '\n').split('\n');
    const tagRe = /^\s*\[SPKR:\s*([^\]|]*?)\s*(?:\|\s*([^\]]*?)\s*)?\]\s*(.*)$/i;
    const out = [], speakers = [], cast = [], seen = {}; let narrCard = '';
    let cur = null, buf = [];
    function addCast(name, card) { const k = name.toLowerCase(); if (!seen[k]) { seen[k] = { name: name, card: card || '' }; cast.push(seen[k]); } else if (card && !seen[k].card) seen[k].card = card; }
    function flush() {
      if (cur) {
        const txt = buf.join(' ').replace(/\s+/g, ' ').trim();
        if (txt) {
          if (cur.narr) { out.push(txt); }
          else {
            const segs = txt.match(/[“«"][^”»"]*[”»"]/g);
            if (/^[“«"]/.test(txt) && segs) { out.push(txt); segs.forEach(sg => speakers.push({ name: cur.name, key: normKey(sg.slice(1, -1)) })); }
            else { out.push('“' + txt + '”'); speakers.push({ name: cur.name, key: normKey(txt) }); }
          }
        }
      }
      cur = null; buf = [];
    }
    lines.forEach(ln => {
      const m = tagRe.exec(ln);
      if (m) {
        flush();
        const nm = (m[1] || '').trim() || 'Narrator'; const narr = /^narrator$/i.test(nm);
        cur = { name: nm, narr: narr };
        if (narr) { if (m[2] && !narrCard) narrCard = m[2].trim(); } else addCast(nm, m[2] ? m[2].trim() : '');
        if (m[3] && m[3].trim()) buf.push(m[3].trim());
      } else if (!ln.trim()) { flush(); }
      else if (cur) { buf.push(ln.trim()); }
      else { out.push(ln.trim()); }
    });
    flush();
    return { text: out.join('\n\n'), speakers: speakers, cast: cast, narrCard: narrCard };
  }
  function rawTagStatus(raw) {
    const lines = String(raw || '').replace(/\r\n?/g, '\n').split('\n');
    let T = 0, U = 0, inBlock = false, narr = false;
    lines.forEach(ln => {
      if (/^\s*\[SPKR:/i.test(ln)) { inBlock = true; narr = /^\s*\[SPKR:\s*narrator/i.test(ln); if (!narr) T++; }
      else if (!ln.trim()) { inBlock = false; }
      else if (!inBlock && /[“«"].+[”»"]/.test(ln)) { U++; }
    });
    if (!T) return 'untagged';
    return U > 0 ? 'partial' : 'pretagged';
  }

  RR.Text = { VERBS, TITLES, STOP, HUES, NARR_HUE, parse, splitSegs, narrationText, genderOf, detectCast, suggestNames, speakerNamesFromTags, attribute, splitSent, buildUnits, speakerOf, compileStream, streamText, exportText, hasTags, normKey, parseTagged, rawTagStatus };
  if (typeof module !== 'undefined') module.exports = RR.Text;
})(typeof window !== 'undefined' ? window : globalThis);
