/* Reading Room 3.0 — Read tab (flow and review queue), the dock, Export, the on-device speaker model and Quick read. */
'use strict';
(function (RR) {
  const { $, $$, esc, nf, toast, askBox, sheet, closeSheet, IC, copyText, saveText, jparse } = RR; const T = RR.Text, V = RR.Voices, NAT = RR.NAT, Log = RR.Log, Pl = RR.Player, Sp = RR.Speech;
  const ST = () => RR.S.story, SET = () => RR.S.set;
  const Resolved = new Map(); let winFrom = 0, winTo = 40;
  let Hi = { u: -1, el: null, text: '', offs: [], ws: [], cur: -1 };
  const CONF = { sure: 96, likely: 82, guess: 58, model: 74, you: 100 };

  /* ----- karaoke ----- */
  function wordsHtml(t) { const re = /\S+/g; let out = '', last = 0, m; const offs = []; while ((m = re.exec(t))) { out += esc(t.slice(last, m.index)) + '<span class="w">' + esc(m[0]) + '</span>'; offs.push([m.index, m.index + m[0].length]); last = m.index + m[0].length; } out += esc(t.slice(last)); return { html: out, offs: offs }; }
  function clearHi() { if (Hi.el) { Hi.el.classList.remove('act'); Hi.el.textContent = Hi.text; } Hi = { u: -1, el: null, text: '', offs: [], ws: [], cur: -1 }; }
  function setWord(ci) {
    if (!Hi.ws.length) return; let k = -1;
    for (let i = 0; i < Hi.offs.length; i++) { if (Hi.offs[i][0] <= ci) k = i; else break; }
    if (k < 0 || k === Hi.cur) return;
    if (Hi.cur >= 0 && Hi.ws[Hi.cur]) Hi.ws[Hi.cur].classList.remove('on');
    Hi.ws[k].classList.add('on'); Hi.cur = k;
  }
  function ensureWindow(p) { let ch = false; if (p < winFrom) { winFrom = Math.max(0, p - 10); ch = true; } if (p >= winTo) { winTo = Math.min(RR.P.paras.length, p + 30); ch = true; } if (ch) renderFlow(); }
  function activate(u, scroll) {
    clearHi(); if (u < 0 || u >= RR.U.length) return;
    ensureWindow(RR.U[u].p);
    const el = $('#flow .s[data-u="' + u + '"]'); if (!el) return;
    el.classList.add('act'); Hi.u = u; Hi.el = el; Hi.text = el.textContent;
    const w = wordsHtml(Hi.text); el.innerHTML = w.html; Hi.offs = w.offs; Hi.ws = $$('.w', el); Hi.cur = -1;
    if (scroll && RR.followPlay !== false) {
      const r = el.getBoundingClientRect(), mr = $('#main').getBoundingClientRect(), dk = $('#dock').getBoundingClientRect();
      const bottom = dk.height ? dk.top : mr.bottom;
      if (r.top < mr.top + 70 || r.bottom > bottom - 30) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }
  function updateDock() {
    const dk = $('#dock'), on = RR.view === 'read' && RR.U.length > 0;
    dk.hidden = !on; if (!on) return;
    dk.classList.toggle('playing', Pl.playing);
    $('#play').innerHTML = Pl.playing ? IC.pause : IC.play; $('#play').setAttribute('aria-label', Pl.playing ? 'Pause' : 'Play');
    const u = RR.U[Math.min(Pl.i, RR.U.length - 1)]; let title = 'Chapter';
    if (u) { for (let k = RR.Heads.length - 1; k >= 0; k--) { if (RR.Heads[k].p <= u.p) { title = RR.Heads[k].text; break; } } if (!RR.Heads.length) title = 'Your story'; }
    $('#dock-title').textContent = title;
    const v = RR.voiceFor(u); $('#dock-voice').textContent = v.name + ' · ' + v.label;
    if (NAT && NAT.updateMediaState) { try { NAT.updateMediaState(title, v.name + ' · ' + v.label, !!Pl.playing); } catch (_) {} }
    $('#barfill').style.width = (RR.U.length ? Math.round(100 * Pl.i / RR.U.length) : 0) + '%';
    $('#spd').textContent = (SET().rate || 1).toFixed(2).replace(/0$/, '').replace(/\.$/, '.0') + '×';
  }
  RR.hooksDock = updateDock;
  Object.assign(Pl.hooks, { activate: activate, clearHi: clearHi, setWord: setWord, dock: updateDock });
  $('#play').onclick = () => Pl.toggle(); $('#prev').onclick = () => Pl.step(-1); $('#next').onclick = () => Pl.step(1); $('#spd').onclick = () => Pl.cycleRate();
  $('#bar').addEventListener('click', e => { const r = e.currentTarget.getBoundingClientRect(); Pl.seek(Math.floor(RR.U.length * (e.clientX - r.left) / r.width)); });

  /* ----- flow and queue ----- */
  function sentHtml(sents) { return sents.map(s => s.u >= 0 ? '<span class="s" data-u="' + s.u + '">' + esc(s.text) + '</span>' : esc(s.text)).join(' '); }
  function blockHtml(b) {
    if (b.t === 'n') return sentHtml(b.sents);
    const r = RR.R[b.q], c = r && r.c, amb = RR.needs(r);
    const init = amb ? '?' : (c ? c.name.charAt(0).toUpperCase() : (r && r.narr ? 'N' : '?'));
    return '<span class="qt' + (amb ? ' amb' : '') + '" data-q="' + b.q + '" style="--hue:' + RR.hueOf(c) + '"><span class="qp">' + esc(init) + '</span><span class="qm">“</span>' + sentHtml(b.sents) + '<span class="qm">”</span></span>';
  }
  function estMins() { return Math.max(1, Math.round(RR.P.words / (155 * (SET().rate || 1)))); }
  function chapHtml(p, text) {
    let title = text.replace(/^#+\s*/, ''), small = ''; const mm = title.match(/^(.{2,40}?)\s*[:—–]\s+(.+)$/); if (mm) { small = mm[1]; title = mm[2]; }
    const big = RR.Heads.length && RR.Heads[0].p === p; const voices = 1 + ST().cast.filter(c => c.voice).length;
    return '<div class="chap' + (big ? '' : ' sm') + '">' + (small ? '<small>' + esc(small) + '</small>' : '') + '<h2>' + esc(title) + '</h2>' + (big ? '<div class="est">Est. ' + estMins() + ' min listen · ' + voices + ' voices assigned</div>' : '') + '</div>';
  }
  function trimTxt(t, n, tail) { t = (t || '').replace(/\s+/g, ' ').trim(); if (t.length <= n) return t; return tail ? t.slice(0, n) + '…' : '…' + t.slice(-n); }
  function cardTitle(r) { if (r.conf === 'unknown') return 'Untagged dialogue beat'; if (/“(he|she)”/.test(r.why)) return 'Pronoun speaker'; if (r.conf === 'model') return 'Model suggestion'; if (r.conf === 'guess') return 'Turn-taking guess'; return 'Speaker check'; }
  function paraBlocks(p) { return (RR.PU[p] || []).length; }
  function cardHtml(q, n) {
    const r = RR.R[q.id], rs = Resolved.get(q.id), s = ST();
    if (rs && !RR.needs(r)) return '<div class="amb-card done" data-qid="' + q.id + '"><div class="resolved"><span>' + IC.check + ' Resolved: tagged as [SPKR: ' + esc(rs.name) + ']</span><button data-undo="' + q.id + '">Undo</button></div></div>';
    const conf = r.conf === 'unknown' ? '<span class="conf none">No speaker named near this quote</span>' : '<span class="conf">' + CONF[r.conf] + '% match</span>';
    const pv = trimTxt(q.pv, 110), nx = trimTxt(q.nx, 130, true);
    const src = '<div class="src">' + (pv ? esc(pv) : '') + '<mark>“' + esc(q.s) + (q.closed ? '”' : '') + '</mark>' + (nx ? esc(nx) : '') + '</div>';
    let chips = '';
    if (r.c) chips += '<button class="chipbtn rec" data-assign="' + esc(r.c.name) + '" data-q="' + q.id + '">' + IC.check + ' ' + esc(r.c.name) + ' (Recommended)</button>';
    s.cast.forEach(c => { if (r.c === c) return; chips += '<button class="chipbtn" style="--hue:' + c.hue + '" data-assign="' + esc(c.name) + '" data-q="' + q.id + '">' + esc(c.name) + '</button>'; });
    chips += '<button class="chipbtn" style="--hue:' + T.NARR_HUE + '" data-assign="@narrator" data-q="' + q.id + '">Narrator only</button><button class="chipbtn icon" data-addp="' + q.id + '" aria-label="Add a character">' + IC.addp + '</button>';
    return '<div class="amb-card' + (r.conf === 'unknown' || r.conf === 'guess' ? '' : ' low') + '" data-qid="' + q.id + '"><div class="glow"></div>' +
      '<div class="amb-top"><div class="t"><span class="amb-ic">' + IC.brain + '</span><div><small>AMBIGUITY ALERT #' + n + '</small><b>' + cardTitle(r) + '</b></div></div>' + conf + '</div>' +
      src + '<div class="rule"><span>' + IC.chip + ' Rule: ' + esc(r.why) + '</span><span>Line ' + (RR.stream().lineOf[q.id] || '—') + '</span></div>' +
      '<div class="assign">' + chips + '</div><div class="amb-foot"><span>Tags split cleanly into ' + paraBlocks(q.p) + ' audio blocks</span>' + IC.split + '</div></div>';
  }
  function pendIndex() { const m = {}; let n = 0; RR.P.quotes.forEach(q => { if (RR.needs(RR.R[q.id]) || Resolved.has(q.id)) m[q.id] = ++n; }); return m; }
  function paraHtml(p, pend) {
    const blocks = RR.PU[p] || [];
    if (blocks[0] && blocks[0].h) return chapHtml(p, blocks[0].text);
    let h = '<p class="para" data-p="' + p + '">' + blocks.map(blockHtml).join(' ') + '</p>';
    (RR.P.paras[p].qs || []).forEach(q => { if (RR.needs(RR.R[q.id]) || Resolved.has(q.id)) h += cardHtml(q, pend[q.id] || 0); });
    return h;
  }
  function renderFlow() {
    const keep = Hi.u; Hi = { u: -1, el: null, text: '', offs: [], ws: [], cur: -1 };
    const pend = pendIndex(), parts = [], P = RR.P;
    if (!P.paras.length) { $('#flow').innerHTML = '<div class="empty"><b>Nothing to read yet</b>Paste a story on the Story tab and tap Tag the dialogue.</div>'; return; }
    if (winFrom > 0) parts.push('<button class="btn more" data-more="up">Show earlier text</button>');
    if (!RR.Heads.length && winFrom === 0) parts.push('<div class="chap"><small>Reading Room</small><h2>' + esc(ST().title || 'Your story') + '</h2><div class="est">Est. ' + estMins() + ' min listen · ' + (1 + ST().cast.filter(c => c.voice).length) + ' voices assigned</div></div>');
    for (let p = winFrom; p < winTo && p < P.paras.length; p++) parts.push(paraHtml(p, pend));
    if (winTo < P.paras.length) parts.push('<button class="btn more" data-more="down">Show later text</button>');
    $('#flow').innerHTML = parts.join('');
    if (keep >= 0) activate(keep, false);
  }
  function renderQueue() {
    const pend = pendIndex(), items = RR.P.quotes.filter(q => pend[q.id]), box = $('#queue');
    box.innerHTML = items.length ? items.map(q => cardHtml(q, pend[q.id])).join('') : '<div class="empty"><b>All caught up</b>Every quote has a speaker. Switch to Literary flow to read, or open Export.</div>';
  }
  function renderStream() {
    const st = RR.stream(), box = $('#code'), shown = st.lines.slice(0, 60);
    box.innerHTML = shown.map((l, i) => {
      const tag = l.kind === 'h' ? 'Narrator' : l.tag;
      const hue = l.kind === 'q' ? (l.pending ? 'var(--error)' : RR.hueOf(ST().cast.find(c => c.name === l.tag))) : 'var(--secondary)';
      return '<div class="ln"><i>' + String(i + 1).padStart(2, '0') + '</i><div><b style="--hue:' + hue + '">[SPKR: ' + esc(tag) + ']' + (l.pending ? ' ?' : '') + '</b><p>' + esc(l.text) + '</p></div></div>';
    }).join('') + (st.lines.length > 60 ? '<p style="color:var(--outline)">Showing 60 of ' + nf(st.lines.length) + ' lines. Export has the full stream.</p>' : '');
    const v = $('#valid'); v.textContent = st.open ? ('Valid · ' + st.open + ' to review') : 'Valid syntax'; v.classList.toggle('bad', st.open > 0);
  }
  function renderRead() {
    RR.ST = null; const c = RR.counts(), total = RR.P.quotes.length, need = c.guess + c.unknown + c.model, S = SET();
    $('#pct').textContent = (total ? Math.round(100 * (total - c.guess - c.unknown) / total) : 0) + '% tagged'; $('#qcount').textContent = need;
    $('#mode-flow').classList.toggle('on', S.mode !== 'queue'); $('#mode-queue').classList.toggle('on', S.mode === 'queue');
    $('#flow').hidden = S.mode === 'queue'; $('#queue').hidden = S.mode !== 'queue';
    if (S.mode === 'queue') renderQueue(); else renderFlow();
    renderStream(); updateDock();
  }
  RR.Read = { render: renderRead, reset() { Resolved.clear(); winFrom = 0; winTo = 40; clearHi(); Pl.i = Math.min(ST().pos || 0, Math.max(0, RR.U.length - 1)); }, activate: activate };
  RR.onEnter('read', () => { renderRead(); if (RR.U.length) activate(Math.min(Pl.i, RR.U.length - 1), Pl.i > 0); });

  function afterChange() { RR.save(); RR.reattr(); RR.renderDeck(); RR.updateCastCounts(); const top = $('#main').scrollTop; renderRead(); $('#main').scrollTop = top; }
  function assign(qid, who) {
    const q = RR.P.quotes[qid]; if (!q) return; const prev = ST().over[q.key]; ST().over[q.key] = who;
    Resolved.set(qid, { prev: prev, name: who === '@narrator' ? 'Narrator' : who }); afterChange(); toast('Attributed to ' + (who === '@narrator' ? 'Narrator' : who) + ' · audio updated');
  }
  async function addPerson(qid) {
    const nm = await askBox('New character', 'Who speaks this quote?', true, 'Name'); if (!nm) return;
    if (!ST().cast.some(c => c.name.toLowerCase() === nm.toLowerCase())) { ST().cast.push({ name: nm, aliases: [], gender: '?', card: '' }); RR.assignHues(); RR.autoVoices(); }
    assign(qid, ST().cast.find(x => x.name.toLowerCase() === nm.toLowerCase()).name);
  }
  function undo(qid) { const q = RR.P.quotes[qid], rs = Resolved.get(qid); if (!q || !rs) return; if (rs.prev === undefined) delete ST().over[q.key]; else ST().over[q.key] = rs.prev; Resolved.delete(qid); afterChange(); }
  function openWho(qid) {
    const q = RR.P.quotes[qid]; if (!q) return; const r = RR.R[qid];
    const el = sheet('<h3>' + (r && r.c ? 'Spoken by ' + esc(r.c.name) + '. Change speaker?' : 'Who speaks this quote?') + '</h3><p class="sheet-q">“' + esc(trimTxt(q.s, 160, true)) + '”</p><div class="pills">' +
      ST().cast.map(c => '<button class="pill' + (r && r.c === c ? ' on' : '') + '" style="--hue:' + c.hue + '" data-who="' + esc(c.name) + '">' + esc(c.name) + '</button>').join('') +
      '<button class="pill' + (r && r.narr ? ' on' : '') + '" style="--hue:' + T.NARR_HUE + '" data-who="@narrator">Narrator</button></div><div class="btns" style="margin-top:1rem"><button class="btn teal grow" id="who-read">Read from here</button><button class="btn grow" id="who-close">Close</button></div>');
    el.onclick = e => {
      const p = e.target.closest('.pill'); if (p) { closeSheet(); assign(qid, p.dataset.who); return; }
      if (e.target.closest('#who-close')) closeSheet();
      if (e.target.closest('#who-read')) { closeSheet(); const u = RR.U.findIndex(x => x.q === qid); if (u >= 0) Pl.playFrom(u); }
    };
  }
  function onStoryClick(e) {
    const more = e.target.closest('button[data-more]');
    if (more) { const top = $('#main').scrollTop; if (more.dataset.more === 'up') winFrom = Math.max(0, winFrom - 30); else winTo = Math.min(RR.P.paras.length, winTo + 30); renderFlow(); $('#main').scrollTop = top; return; }
    const a = e.target.closest('button[data-assign]'); if (a) { assign(+a.dataset.q, a.dataset.assign); return; }
    const ap = e.target.closest('button[data-addp]'); if (ap) { addPerson(+ap.dataset.addp); return; }
    const ud = e.target.closest('button[data-undo]'); if (ud) { undo(+ud.dataset.undo); return; }
    const qt = e.target.closest('.qt'); if (qt) { openWho(+qt.dataset.q); return; }
    const s = e.target.closest('.s'); if (s) Pl.playFrom(+s.dataset.u);
  }
  $('#flow').addEventListener('click', onStoryClick); $('#queue').addEventListener('click', onStoryClick);
  function setMode(m) { SET().mode = m; Resolved.clear(); RR.save(); renderRead(); $('#main').scrollTop = 0; }
  $('#mode-flow').onclick = () => setMode('flow'); $('#mode-queue').onclick = () => setMode('queue');
  $('#streamtoggle').onclick = () => { const st = $('#stream'); st.classList.toggle('open'); $('#streamtoggle').setAttribute('aria-expanded', st.classList.contains('open')); };
  $('#voiceconf').onclick = () => RR.go('cast');
  $('#readfrom').onclick = () => { $('#main').scrollTop = 0; Pl.playFrom(0); };
  $('#acceptall').onclick = () => {
    let n = 0; const s = ST();
    RR.P.quotes.forEach(q => { const r = RR.R[q.id]; if (r && r.c && (r.conf === 'guess' || r.conf === 'model') && s.over[q.key] === undefined) { s.over[q.key] = r.c.name; n++; } });
    RR.save(); RR.reattr(); RR.renderDeck(); renderRead(); toast(n ? (n + ' best guesses accepted. Quotes with no clue stay open.') : 'No guesses waiting.');
  };

  /* ----- the on-device speaker model ----- */
  let busyModel = false, stopModel = false, abortCtl = null, cid = 0, llmWait = null; const Pending = {};
  RR.onNative(m => {
    if (m.type === 'chat') { const p = Pending[m.id]; if (p) { delete Pending[m.id]; m.ok ? p.res(m.text) : p.rej(new Error(m.error || 'The model failed.')); } }
    else if (m.type === 'llm') {
      const st = $('#modelstat');
      if (m.state === 'error') { Log.error('model', (m.kind ? '[' + m.kind + '] ' : '') + (m.msg || 'The model could not load.')); if (llmWait) { const e = new Error(m.msg || 'The model could not load.'); e.kind = m.kind; llmWait.rej(e); llmWait = null; } }
      else if (m.state === 'ready') { if (llmWait) { llmWait.res(); llmWait = null; } }
      else if (st) { st.hidden = false; st.textContent = m.msg || ('Model: ' + m.state); }
    }
  });
  function nativeChat(payload) { return new Promise((res, rej) => { const id = 'c' + (++cid); Pending[id] = { res: res, rej: rej }; NAT.chat(id, JSON.stringify(payload)); }); }
  async function transport(messages, maxTokens) {
    if (NAT) return nativeChat({ messages: messages, max_tokens: maxTokens });
    abortCtl = new AbortController(); const A = SET().api;
    const payload = { messages: messages, temperature: 0, max_tokens: maxTokens, stream: false }; if (A.model) payload.model = A.model;
    const res = await fetch(A.url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: abortCtl.signal });
    if (!res.ok) throw new Error('The model server answered ' + res.status + '.');
    const j = await res.json(); return j.choices && j.choices[0] && (j.choices[0].message ? j.choices[0].message.content : j.choices[0].text);
  }
  const SHRINK = [{ n: 3, b: 200, p: 450, a: 120 }, { n: 1, b: 200, p: 450, a: 120 }, { n: 1, b: 100, p: 300, a: 60 }, { n: 0, b: 0, p: 220, a: 0 }];
  async function askOne(q) {
    const P = RR.P, cast = ST().cast; const flat = p => p && !p.heading ? p.segs.map(s => s.t === 'n' ? s.s : '“' + s.s + '”').join('') : '';
    const para = P.paras[q.p], seg = para.segs[q.si];
    const txt = para.segs.map(s => s.t === 'n' ? s.s : (s === seg ? '<<<“' + s.s + '”>>>' : '“' + s.s + '”')).join('');
    const mn = SET().modelName || ''; const inst = /Instruct/i.test(mn) || /^manual:/.test(mn);
    for (let lv = 0; lv < SHRINK.length; lv++) {
      const L = SHRINK[lv];
      const list = cast.map((c, i) => (i + 1) + '. ' + c.name + (c.gender === 'F' ? ' (female)' : c.gender === 'M' ? ' (male)' : '') + ((L.n > 0 && (c.aliases || []).length) ? ' also called ' + c.aliases.slice(0, L.n).join(', ') : '')).join('\n');
      let body = 'Characters:\n' + list + '\n\nWho speaks the quote wrapped in <<< >>>? Reply with only the character number, or 0 if the text does not say.\n';
      if (L.b > 0) body += '\nBefore: ' + flat(P.paras[q.p - 1]).slice(-L.b);
      body += '\nParagraph: ' + txt.slice(0, L.p);
      if (L.a > 0) body += '\nAfter: ' + flat(P.paras[q.p + 1]).slice(0, L.a);
      if (!inst) body += '\n/no_think';
      const sys = 'You label who speaks a quoted line in a novel. Answer with a single number and nothing else.';
      let out;
      try { out = await transport([{ role: 'system', content: sys }, { role: 'user', content: body }], inst ? 6 : 14); if (RR.logAiMarkdown) RR.logAiMarkdown('Quote #' + (q.id + 1), body, out); }
      catch (err) { const msg = String(err && err.message || err); if (/too long/i.test(msg) && lv < SHRINK.length - 1) continue; if (/too long/i.test(msg)) return -1; throw err; }
      out = String(out || '').replace(/<think>[\s\S]*?<\/think>/g, ''); if (/<think>/.test(out)) return null;
      const m = out.match(/\d+/); if (!m) return null; const k = parseInt(m[0], 10);
      return (k >= 1 && k <= cast.length) ? cast[k - 1].name : null;
    }
    return -1;
  }
  function llmLoad(force) { return new Promise((res, rej) => { llmWait = { res: res, rej: rej }; NAT.llmStart(SET().modelName, !!force); }); }
  async function askModel() {
    const btn = $('#askmodel'), st = $('#modelstat');
    if (busyModel) { stopModel = true; st.hidden = false; st.textContent = 'Stopping after this batch…'; if (abortCtl) abortCtl.abort(); return; }
    const todo = RR.P.quotes.filter(q => { const r = RR.R[q.id]; return r && (r.conf === 'guess' || r.conf === 'unknown'); });
    if (!ST().cast.length) { toast('Add your cast first.'); return; }
    if (!todo.length) { toast('Nothing left for the model to resolve.'); return; }
    busyModel = true; stopModel = false; btn.textContent = 'Stop'; Resolved.clear(); st.hidden = false; let done = 0, ok = 0;
    try {
      if (NAT) {
        if (Pl.playing) Pl.pause();
        st.textContent = 'Checking memory…'; const fit = jparse(NAT.modelFit(SET().modelName), {});
        if (fit && fit.ok === false) {
          Log.warn('model', 'Memory check: needs ' + fit.needMb + ' MB, ' + fit.availMb + ' MB free.');
          const go = await askBox('Low on memory', 'This model needs about ' + RR.fmtMb(fit.needMb) + ' and the phone has ' + RR.fmtMb(fit.availMb) + ' free. Close other apps and try again, or try anyway.', false, '', 'Try anyway');
          if (!go) { st.textContent = 'Not started. Free some memory and try again.'; return; }
        }
        st.textContent = 'Preparing the model. The first run can take a minute.'; RR.keepAlive(true);
        try { await llmLoad(fit && fit.ok === false); }
        catch (err) {
          if (err.kind === 'memory' && await askBox('Not enough free memory', err.message + ' Try loading it anyway?', false, '', 'Try anyway')) await llmLoad(true); else throw err;
        }
        refreshMem();
      }
      let skipped = 0;
      for (let i = 0; i < todo.length; i++) {
        if (stopModel) break; const q = todo[i];
        st.textContent = 'Asking the model… ' + done + ' of ' + todo.length + (skipped ? ' (' + skipped + ' skipped, too long)' : '');
        const n = await askOne(q); if (n === -1) skipped++; else if (n) { ST().model[q.key] = n; ok++; }
        done++; if (done % 3 === 0 || done === todo.length) { RR.save(); RR.reattr(); RR.renderDeck(); RR.updateCastCounts(); }
      }
      RR.save(); RR.reattr(); RR.renderDeck(); RR.updateCastCounts();
      st.textContent = stopModel ? 'Stopped. ' + ok + ' suggestions kept.' : 'The model suggested a speaker for ' + ok + ' of ' + todo.length + ' quotes' + (skipped ? (' (' + skipped + ' skipped, too long for the model)') : '') + '. Confirm them with one tap.';
    } catch (err) {
      window.__lastModelErr = String(err && err.message || err); Log.error('model', err);
      st.textContent = (err && err.name === 'AbortError') ? 'Stopped.' : 'Could not finish. ' + (err && err.message || '') + (NAT ? ' Open Settings > Diagnostics and copy the log if this repeats.' : ' Check the model server address in Settings > Models.');
    } finally {
      busyModel = false; btn.textContent = 'Ask the on-device model';
      if (NAT) { try { NAT.llmRelease(); } catch (e) { } RR.keepAlive(Pl.playing); refreshMem(); }
      renderRead();
    }
  }
  $('#askmodel').onclick = askModel;
  $('#modelset').onclick = () => RR.go('models');
  function refreshMem() { if (RR.refreshMemChip) RR.refreshMemChip(); }

  /* ----- Export ----- */
  function exportNow() { return T.exportText(RR.P, RR.R, SET().opts, ST().narrCard); }
  function renderExport() {
    ['cards', 'guess', 'quotes', 'narr'].forEach(k => { $('#o-' + k).checked = !!SET().opts[k]; });
    if (!RR.P.quotes.length || !ST().cast.length) { $('#expsum').textContent = 'Tag some dialogue first.'; $('#preview').textContent = ''; return; }
    const e = exportNow();
    $('#expsum').textContent = nf(RR.P.quotes.length) + ' quotes, ' + ST().cast.length + ' characters.' + (e.unknown ? (' ' + nf(e.unknown) + ' quotes with no speaker will be read by the narrator.') : ' Every quote has a speaker.');
    const prev = e.text.length > 6000 ? e.text.slice(0, 6000) + '\n…' : e.text;
    $('#preview').innerHTML = esc(prev).replace(/(\[SPKR: [^\]]*\])/g, '<span class="tg">$1</span>');
  }
  RR.onEnter('export', renderExport);
  ['cards', 'guess', 'quotes', 'narr'].forEach(k => { $('#o-' + k).addEventListener('change', e => { SET().opts[k] = e.target.checked; RR.save(); renderExport(); }); });
  const needCast = () => { if (!RR.P.quotes.length || !ST().cast.length) { toast('Tag some dialogue first.'); return true; } return false; };
  const streamTxt = () => T.streamText(RR.stream());
  $('#copy').onclick = async () => { if (needCast()) return; toast(await copyText(exportNow().text) ? 'Copied. Paste it into the Reading Room.' : 'Copy failed. Use Save instead.'); };
  $('#download').onclick = () => { if (needCast()) return; saveText('tagged-story.txt', exportNow().text); };
  $('#copystream').onclick = async () => { if (needCast()) return; toast(await copyText(streamTxt()) ? 'Backend stream copied' : 'Copy failed'); };
  $('#savestream').onclick = () => { if (needCast()) return; saveText('backend-stream.txt', streamTxt()); };
  $('#castsave').onclick = () => {
    const s = ST(); if (!s.cast.length) { toast('No characters to save.'); return; }
    saveText('cast-sheet.json', JSON.stringify({ version: 3, narratorCard: s.narrCard || '', narratorVoice: s.narrVoice || '', narratorEngines: s.narrEngines || [], cast: s.cast.map(c => ({ name: c.name, aliases: c.aliases || [], gender: c.gender, card: c.card || '', voice: c.voice || '', engines: c.engines || [], pitch: c.pitch || '' })) }, null, 2));
  };
  $('#castload').onclick = () => $('#castfile').click();
  $('#castfile').addEventListener('change', e => {
    const f = e.target.files[0]; if (!f) return; const rd = new FileReader();
    rd.onload = () => {
      try {
        const j = JSON.parse(String(rd.result)); const list = Array.isArray(j) ? j : j.cast; if (!Array.isArray(list)) throw 0; const s = ST();
        s.cast = list.filter(c => c && c.name).map(c => ({ name: String(c.name), aliases: Array.isArray(c.aliases) ? c.aliases.map(String) : [], gender: ['F', 'M', '?'].includes(c.gender) ? c.gender : '?', card: String(c.card || ''), voice: c.voice ? V.norm(String(c.voice)) : '', engines: Array.isArray(c.engines) ? c.engines.map(String) : [], pitch: String(c.pitch || '') }));
        if (j.narratorCard) s.narrCard = String(j.narratorCard); if (j.narratorVoice) s.narrVoice = V.norm(String(j.narratorVoice)); if (Array.isArray(j.narratorEngines) && j.narratorEngines.length) s.narrEngines = j.narratorEngines.map(String);
        const names = new Set(s.cast.map(c => c.name));
        Object.keys(s.over).forEach(k => { if (s.over[k] !== '@narrator' && !names.has(s.over[k])) delete s.over[k]; });
        Object.keys(s.model).forEach(k => { if (s.model[k] && !names.has(s.model[k])) delete s.model[k]; });
        RR.assignHues(); RR.autoVoices(); RR.save(); RR.reattr(); RR.renderAll(); toast('Loaded ' + s.cast.length + ' characters');
      } catch (x) { Log.error('castsheet', 'Could not read the cast sheet: ' + x); toast('That file is not a cast sheet.'); }
    };
    rd.readAsText(f); e.target.value = '';
  });

  let audBusy = false, audStop = false;
  $('#audexp').onclick = async () => {
    const st = $('#audstat'); st.hidden = false;
    if (!NAT) { st.textContent = 'Audio export works inside the app.'; return; }
    if (audBusy) { audStop = true; st.textContent = 'Stopping…'; return; }
    if (!RR.U.length) { st.textContent = 'Load a story first.'; return; }
    if (!NAT.hasAllFiles()) { st.textContent = 'Allow all files access first (Settings > Files).'; return; }
    if (Pl.playing) Pl.pause();
    audBusy = true; audStop = false; $('#audexp').textContent = 'Stop export'; RR.keepAlive(true);
    const folder = ((ST().title || 'story').replace(/[^\w\- ]+/g, '').trim().slice(0, 40)) || 'story'; let ok = 0;
    try {
      for (let i = 0; i < RR.U.length; i++) {
        if (audStop) break; const u = RR.U[i], v = RR.voiceFor(u);
        st.textContent = 'Saving ' + (i + 1) + ' of ' + RR.U.length + ' (' + v.name + ')…';
        const fname = String(i + 1).padStart(4, '0') + '_' + (v.name || 'Narrator').replace(/[^A-Za-z0-9]+/g, '');
        try { await Sp.synth(u.text, v.id, SET().rate || 1, v.pitch, folder, fname); }
        catch (err) {
          Log.error('export', 'Line ' + (i + 1) + ' with ' + v.id + ': ' + err.message);
          const fb = V.parseId(v.id).engine !== 'google' && SET().edgeFallback !== false ? Sp.fallbackFor(v.gender) : '';
          if (!fb) throw new Error('the speech engine could not save line ' + (i + 1) + '. ' + err.message);
          await Sp.synth(u.text, fb, SET().rate || 1, v.pitch, folder, fname);
        }
        ok++;
      }
      st.textContent = (audStop ? 'Stopped. ' : 'Done. ') + ok + ' files saved in Scriptorium/readingroom/' + folder + '/';
    } catch (err) { Log.error('export', err); st.textContent = 'Export problem: ' + (err && err.message || err) + ' ' + ok + ' files saved.'; }
    finally { audBusy = false; $('#audexp').textContent = 'Export audio files'; RR.keepAlive(false); }
  };

  /* ----- Quick read: text arriving from another app ----- */
  const QR = { on: false, i: 0, sents: [], text: '' };
  function qDone() { QR.on = false; $('#q-read').textContent = 'Read aloud'; RR.keepAlive(false); }
  function qNext() {
    if (!QR.on || QR.i >= QR.sents.length) { qDone(); return; }
    const t = QR.sents[QR.i++]; Sp.speak(t, ST().narrVoice || '', SET().rate || 1, 1, e => { if (e.ev === 'done') qNext(); else if (e.ev === 'error') { Log.error('quickread', e.msg || e.a); qDone(); } });
  }
  function qStart() { if (Pl.playing) Pl.pause(); QR.sents = T.splitSent(QR.text); QR.i = 0; QR.on = true; $('#q-read').textContent = 'Stop'; RR.keepAlive(true); qNext(); }
  $('#q-read').onclick = () => { if (QR.on) { QR.on = false; Sp.stop(); qDone(); } else qStart(); };
  $('#q-close').onclick = () => { QR.on = false; Sp.stop(); qDone(); $('#qdlg').close(); };
  $('#q-use').onclick = () => { QR.on = false; Sp.stop(); qDone(); if (Pl.playing) Pl.stop(); $('#qdlg').close(); RR.openText(QR.text, 'Selected text'); RR.go('import'); };
  RR.onNative(m => {
    if (m.type !== 'incoming') return;
    QR.text = String(m.text || ''); QR.on = false; $('#q-txt').textContent = QR.text.length > 700 ? QR.text.slice(0, 700) + '…' : QR.text;
    if (!$('#qdlg').open) $('#qdlg').showModal(); if (m.mode === 'read') setTimeout(() => { if (!QR.on) qStart(); }, 900);
  });
})(window.RR);
