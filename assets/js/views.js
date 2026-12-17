/* Reading Room 3.0 — navigation, Story, Library and Cast screens (with engine checkboxes and the voice picker). */
'use strict';
(function (RR) {
  const { $, $$, esc, nf, toast, askBox, sheet, closeSheet, IC, nat, jparse } = RR; const T = RR.Text, V = RR.Voices, NAT = RR.NAT, Log = RR.Log;
  const ST = () => RR.S.story, SET = () => RR.S.set;
  Object.assign(IC, {
    read: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4h10l4 4v12H5z"/><path d="M15 4v4h4M8 12h8M8 16h6"/></svg>',
    split: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="width:16px;height:16px"><path d="M4 12h6M14 6l6 6-6 6"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="6"/><path d="M16 16l4 4"/></svg>',
    lib: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4v16M9 4v16M14 6.5l4.5 13M3 20h18"/></svg>',
    cast: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3"/><path d="M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5"/><circle cx="17" cy="9" r="2.4"/><path d="M16.5 14.6c2.8.2 4.5 2 4.5 4.6"/></svg>',
    book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5c3-1 6-1 8 1 2-2 5-2 8-1v14c-3-1-6-1-8 1-2-2-5-2-8-1z"/><path d="M12 6v14"/></svg>',
    up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V4M8 8l4-4 4 4"/><path d="M5 14v6h14v-6"/></svg>'
  });
  const NAVIC = { library: IC.lib, import: IC.read, cast: IC.cast, read: IC.book, export: IC.up };
  $$('#nav button').forEach(b => $('.n', b).insertAdjacentHTML('afterbegin', NAVIC[b.dataset.v]));
  $('#gear').innerHTML = IC.gear; $('#play').innerHTML = IC.play;

  /* ---------- navigation ---------- */
  const V_ENTER = {};            // view name -> function called when it opens
  RR.onEnter = (v, fn) => { V_ENTER[v] = fn; };
  function go(v, arg) {
    $('#toast').classList.remove('show');
    const screens = ['settings', 'voices', 'models', 'files', 'memory', 'diag', 'about'];
    const isScreen = screens.indexOf(v) >= 0;
    $$('.view').forEach(x => x.classList.toggle('on', x.id === 'v-' + (isScreen ? 'screen' : v)));
    $$('#nav button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
    RR.view = v; $('#deck').hidden = isScreen; $('#main').scrollTop = 0;
    if (V_ENTER[v]) V_ENTER[v](arg);
    RR.hooksDock();
  }
  RR.go = go;
  $('#nav').addEventListener('click', e => { const b = e.target.closest('button[data-v]'); if (b) go(b.dataset.v); });
  $('#gear').onclick = () => go('settings');

  /* ---------- deck + chips ---------- */
  function renderDeck() {
    const c = RR.counts(), total = RR.P.quotes.length, need = c.guess + c.unknown + c.model;
    const resolved = total ? Math.round(100 * (total - c.guess - c.unknown) / total) : 0;
    $('#deck').innerHTML = '<div class="tile p"><b>' + nf(total) + '</b><span>Quotes</span></div><div class="tile s"><b>' + ST().cast.length + '</b><span>Characters</span></div><div class="tile t"><b>' + nf(need) + '</b><span>To review</span></div><div class="tile s"><b>' + resolved + '%</b><span>Tagged</span></div>';
    const rb = $('#readbadge'); let em = $('em', rb);
    if (!need) { if (em) em.remove(); } else { if (!em) { em = document.createElement('em'); rb.appendChild(em); } em.textContent = need > 99 ? '99+' : need; }
    $('#dot').className = 'dot' + (total && ST().cast.length ? '' : ' idle');
  }
  RR.renderDeck = renderDeck;

  /* ---------- Story tab ---------- */
  function renderImport() {
    const st = $('#stat'); const s = ST();
    st.textContent = !s.text.trim() ? 'No text yet' : nf(RR.P.words) + ' words · ' + nf(RR.P.paras.length) + ' paragraphs · ' + nf(RR.P.quotes.length) + ' quotes' + (T.hasTags(s.text) ? ' · tags found' : '');
    $('#autotag').textContent = T.hasTags(s.text) ? 'Import tagged text' : 'Tag the dialogue';
  }
  RR.renderImport = renderImport;
  function syncStoryBox() { $('#story').value = ST().text || ''; $('#title').value = ST().title || ''; }
  RR.syncStoryBox = syncStoryBox;
  let inT;
  $('#story').addEventListener('input', e => { ST().text = e.target.value; RR.save(); clearTimeout(inT); inT = setTimeout(() => { RR.reparse(); RR.Read.reset(); renderAll(); }, 450); });
  $('#title').addEventListener('input', e => { ST().title = e.target.value; RR.save(); });
  $('#openfile').onclick = () => $('#file').click();
  $('#lib-import').onclick = () => $('#file').click();
  $('#file').addEventListener('change', e => {
    const f = e.target.files[0]; if (!f) return; const rd = new FileReader();
    rd.onload = () => openText(String(rd.result || ''), f.name);
    rd.onerror = () => { Log.error('file', 'Could not read ' + f.name); toast('Could not read that file. Try a .txt or .md file.'); };
    rd.readAsText(f); e.target.value = '';
  });
  function openText(text, name) {
    const tagged = RR.openAsNewStory(text, name); RR.Read.reset(); syncStoryBox(); renderAll();
    if (tagged) importTaggedInPlace(); else { toast('Opened ' + (name || 'text') + ' as a new story.'); go('import'); }
  }
  RR.openText = openText;
  function importTaggedInPlace() {
    const r = RR.importTagged(); RR.Read.reset(); renderAll(); go('read');
    toast('Imported ' + r.hit + ' tagged quote' + (r.hit === 1 ? '' : 's') + ' and ' + r.cast + ' character' + (r.cast === 1 ? '' : 's') + (r.hit < r.total ? '. ' + (r.total - r.hit) + ' still open.' : '.'));
  }
  $('#clear').onclick = async () => {
    if (ST().text && !await askBox('Start a new story?', 'The current story stays in your Library (with All files access on). The new one starts with an empty cast.')) return;
    RR.newStory(); RR.Read.reset(); syncStoryBox(); renderAll(); toast('New story started. The last one is in your Library.');
  };
  const SAMPLE = ['Chapter One: The Ledger', '',
    'Captain Anselm Verrick leaned over the rail as the harbor swallowed the last of the light. Ilyana Qarawi stood beside him, her ledger open against the wind.', '',
    '“We sail at dawn,” Anselm said.', '', '“Then the barrels must be counted twice,” Ilyana replied. She did not look up.', '', '“Twice is enough for anyone.”', '', '“Not for this cargo.”', '',
    'He laughed, a short dry sound. “You trust no one, Ilyana.”', '', '“I trust the numbers.” She turned a page. “They have never lied to me.”', '',
    'Tomas Reyes climbed the ladder from the hold, wiping his hands on his shirt. “Forty barrels,” he said. “Forty-one, if you count the one that leaks.”', '',
    'Anselm frowned. “Which one leaks?”', '', '“The one nobody wants to open.” Tomas shrugged. “Ask the quartermaster.”', '', 'Ilyana closed the ledger. “I will.”', '',
    '“And Ilyana?” Anselm called after her. “Take a lantern.”', '',
    'She paused at the top of the stair. “My father used to say that light is a luxury,” she told them. “I never understood him until now.', '',
    '“Now I do. Tomas, bring the lamp down to the hold. Quietly.”', '', 'Tomas nodded. Anselm watched them go, and the harbor bells began to ring.'].join('\n');
  RR.SAMPLE = SAMPLE;
  $('#sample').onclick = () => { RR.openAsNewStory(SAMPLE, 'Sample story'); RR.Read.reset(); syncStoryBox(); renderAll(); toast('Sample loaded. Tap Tag the dialogue.'); };
  function runDetect() {
    const P = RR.P; if (!P.paras.length) { toast('Add some text first.'); return -1; }
    const found = T.detectCast(P);
    T.suggestNames(P, ST().text, ST().cast).forEach(x => { if (x.count >= 3 && x.gender !== '?' && !found.some(f => f.name === x.name)) found.push({ name: x.name, aliases: [], gender: x.gender }); });
    T.speakerNamesFromTags(P, ST().cast).forEach(x => { if (!found.some(f => f.name === x.name)) found.push(x); });
    if (!found.length) { toast('No names found next to speech verbs. Add your characters by hand.'); return 0; }
    return RR.mergeCast(found);
  }
  $('#autotag').onclick = () => {
    const s = ST(); if (!s.text.trim()) { toast('Paste or open a story first.'); return; }
    if (T.hasTags(s.text)) { importTaggedInPlace(); return; }
    if (!RR.P.quotes.length) { toast('No dialogue found. Quotes need double quotation marks.'); return; }
    if (!s.cast.length) { const n = runDetect(); if (n <= 0) { go('cast'); return; } }
    else { const n2 = RR.mergeCast(T.speakerNamesFromTags(RR.P, s.cast)); if (n2 > 0) toast('Added ' + n2 + ' name' + (n2 === 1 ? '' : 's') + ' from the speech tags.'); }
    RR.save(); RR.reattr(); RR.Read.reset(); renderAll(); go('read'); toast(nf(RR.P.quotes.length) + ' quotes tagged. Check the open ones.');
  };

  /* ---------- Library ---------- */
  const BL = { tagged: 'Tagged here', pretagged: 'Pre-tagged', partial: 'Partial', untagged: 'Untagged' };
  const BH = { tagged: '#44e2cd', pretagged: '#8ab4ff', partial: '#f2ca50', untagged: '#9fb3ad' };
  const badge = k => '<span class="bdg" style="--b:' + BH[k] + '">' + BL[k] + '</span>';
  const kindOf = m => m.status === 'partial' ? 'partial' : (m.origin === 'pretagged' && m.status !== 'untagged') ? 'pretagged' : m.status === 'tagged' ? 'tagged' : 'untagged';
  function renderLibrary() {
    const box = $('#lib-list'), st = $('#lib-stat');
    if (!NAT) { box.innerHTML = '<p class="help">The library works inside the app.</p>'; st.textContent = ''; return; }
    if (!NAT.hasAllFiles()) { box.innerHTML = '<p class="help">Allow all files access so the library can live in Scriptorium/readingroom/library.</p><div class="btns"><button class="btn gold grow" id="lib-perm">Allow all files access</button></div>'; st.textContent = ''; return; }
    RR.Lib.saveNow();
    const metas = RR.Lib.metas(); const f = $('#lib-filter').value;
    const tally = { tagged: 0, pretagged: 0, partial: 0, untagged: 0 }; metas.forEach(m => { tally[kindOf(m)]++; });
    st.textContent = metas.length + ' stor' + (metas.length === 1 ? 'y' : 'ies') + ' · ' + tally.tagged + ' tagged here · ' + tally.pretagged + ' pre-tagged · ' + tally.partial + ' partial · ' + tally.untagged + ' untagged';
    const list = metas.filter(m => f === 'all' || kindOf(m) === f);
    box.innerHTML = list.length ? list.map(m =>
      '<div class="lib-row"><div><b>' + esc(m.title || 'Untitled') + '</b>' + badge(kindOf(m)) + (m.id === ST().id ? '<span class="bdg" style="--b:#d8c9a3">Open now</span>' : '') + '</div>' +
      '<div class="help" style="margin:.15rem 0 .4rem">' + nf(m.words || 0) + ' words · ' + nf(m.quotes || 0) + ' quotes · ' + nf(m.tagged || 0) + ' tagged · ' + (m.cast || 0) + ' characters · ' + new Date(m.updated || 0).toLocaleDateString() + '</div>' +
      '<div class="btns"><button class="btn sm gold" data-open="' + esc(m.id) + '">Open</button><button class="btn sm danger" data-del="' + esc(m.id) + '">Delete</button></div></div>').join('') : '<p class="help">Nothing here yet. Import a file or start a story.</p>';
  }
  RR.onEnter('library', renderLibrary);
  $('#lib-new').onclick = () => { RR.newStory(); RR.Read.reset(); syncStoryBox(); renderAll(); go('import'); };
  $('#lib-browse').onclick = () => go('files', 'shared');
  $('#lib-filter').onchange = renderLibrary;
  $('#lib-list').addEventListener('click', async e => {
    if (e.target.closest('#lib-perm')) { NAT.askAllFiles(); return; }
    const o = e.target.closest('button[data-open]');
    if (o) {
      const id = o.dataset.open;
      if (id === ST().id) { go(ST().cast.length ? 'read' : 'import'); return; }
      RR.Lib.saveNow(); const obj = RR.Lib.read(id);
      if (!obj) { Log.error('library', 'Could not read story ' + id); toast('Could not read that story.'); return; }
      RR.loadStory(obj); RR.Read.reset(); syncStoryBox(); renderAll(); go(ST().cast.length ? 'read' : 'import'); return;
    }
    const d = e.target.closest('button[data-del]');
    if (d) {
      const id = d.dataset.del;
      if (!await askBox('Delete this story?', 'It leaves the library. Exported files stay where they are.')) return;
      RR.Lib.remove(id);
      if (id === ST().id) { RR.newStory(); RR.Read.reset(); syncStoryBox(); renderAll(); }
      renderLibrary(); toast('Deleted');
    }
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) RR.Lib.saveNow(); });

  /* ---------- Cast: engine checkboxes, grouped voice list ---------- */
  /* A holder is either one cast member or the narrator. */
  function holder(kind, i) {
    const s = ST();
    if (kind === 'n') return { name: 'the narrator', get engines() { return s.narrEngines; }, set engines(v) { s.narrEngines = v; }, get voice() { return s.narrVoice; }, set voice(v) { s.narrVoice = v; }, gender: '?', pitch: 1 };
    const c = s.cast[i];
    return { name: c.name, get engines() { return c.engines; }, set engines(v) { c.engines = v; }, get voice() { return c.voice; }, set voice(v) { c.voice = v; }, gender: c.gender, get pitch() { return RR.pitchOf(c); } };
  }
  function engBoxes(list) {
    return V.engines.map(e => {
      const on = list.indexOf(e.id) >= 0; const st = V.status[e.id] || {};
      return '<label class="eng' + (on ? ' on' : '') + '" title="' + esc(st.note || e.blurb) + '"><input type="checkbox" data-eng="' + e.id + '"' + (on ? ' checked' : '') + '><span>' + e.label + '</span><i class="st' + (st.ok ? '' : ' off') + '"></i></label>';
    }).join('');
  }
  const famRank = v => v.fam === 'en' ? 0 : 1;
  function voiceOptions(engines, sel) {
    let h = ''; let found = false;
    engines.forEach(e => {
      const list = (V.byEngine[e] || []).slice(); if (!list.length) return;
      if (e !== 'edge') list.sort((a, b) => famRank(a) - famRank(b));
      h += '<optgroup label="' + esc(V.ENGINE[e].label + ' · ' + list.length + ' voices') + '">';
      list.forEach(v => {
        const s = v.id === sel; if (s) found = true;
        h += '<option value="' + esc(v.id) + '"' + (s ? ' selected' : '') + (v.ready ? '' : ' disabled') + '>' + esc(v.name + ' · ' + v.sub + (v.gender === 'F' ? ' · F' : v.gender === 'M' ? ' · M' : '') + (v.ready ? '' : ' (not ready)')) + '</option>';
      });
      h += '</optgroup>';
    });
    if (!h) return '<option value="">No voices for the ticked engines</option>';
    if (sel && !found) h = '<option value="' + esc(sel) + '" selected>' + esc(V.labelFor(sel)) + '</option>' + h;
    return h;
  }
  function voiceNote(hold) {
    const v = V.get(hold.voice); const eng = V.parseId(hold.voice).engine; const st = V.status[eng] || {};
    if (v && !v.ready) return '<p class="vnote warn">' + esc(v.note) + '</p>';
    if (!st.ok && st.note) return '<p class="vnote warn">' + esc(st.note) + '</p>';
    if (v && v.online) return '<p class="vnote">Edge voices come over the internet.</p>';
    if (v && v.note) return '<p class="vnote">' + esc(v.note) + '</p>';
    return '';
  }
  function toneBlock(c) {
    const anyTone = (c.engines || []).some(e => V.ENGINE[e] && V.ENGINE[e].tone);
    if (!anyTone) return '<div><label class="f">Tone</label><p class="vnote">Tone applies to Google and Edge voices.</p></div>';
    return '<div><label class="f">Tone</label><div class="seg wide" role="group" aria-label="Tone">' + [['', 'Auto'], ['low', 'Low'], ['mid', 'Mid'], ['high', 'High']].map(a => '<button data-pt="' + a[0] + '" class="' + ((c.pitch || '') === a[0] ? 'on' : '') + '">' + a[1] + '</button>').join('') + '</div></div>';
  }
  function castRowHtml(c, i) {
    const h = holder('c', i);
    return '<div class="cast-row" style="--hue:' + c.hue + '" data-i="' + i + '">' +
      '<div class="cast-top"><input class="in" data-f="name" value="' + esc(c.name) + '" aria-label="Name" autocomplete="off">' +
      '<div class="seg" role="group" aria-label="Gender">' + ['F', 'M', '?'].map(g => '<button data-g="' + g + '" class="' + (c.gender === g ? 'on' : '') + '" aria-label="' + (g === 'F' ? 'Female' : g === 'M' ? 'Male' : 'Unknown') + '">' + g + '</button>').join('') + '</div></div>' +
      '<label class="f">Voice engines</label><div class="engs" data-engs>' + engBoxes(h.engines) + '</div>' +
      '<div class="cast-grid" style="grid-template-columns:1fr"><div><label class="f">Voice</label><div class="vrow"><select class="in" data-f="voice">' + voiceOptions(h.engines, h.voice) + '</select><button class="btn" data-browse="1" aria-label="Browse voices">' + IC.search + '</button></div><div data-vnote>' + voiceNote(h) + '</div></div></div>' +
      '<div class="cast-grid">' + toneBlock(c) + '<div><label class="f">Reading Room card</label><input class="in" data-f="card" list="cards" value="' + esc(c.card || '') + '" placeholder="ARIA" autocomplete="off"></div></div>' +
      '<div><label class="f">Also called</label><input class="in" data-f="aliases" value="' + esc((c.aliases || []).join(', ')) + '" placeholder="the Captain, Verrick" autocomplete="off"></div>' +
      '<div class="cast-foot"><span class="cnt">' + nf(RR.castCount(c)) + ' quotes</span><span class="btns"><button class="btn sm" data-prev="1">Preview voice</button><button class="btn sm danger" data-del="1">Remove</button></span></div></div>';
  }
  function narratorHtml() {
    const s = ST(), h = holder('n');
    return '<h3>Narrator</h3><p class="sub">Reads everything that is not in quotes.</p>' +
      '<label class="f">Voice engines</label><div class="engs" data-engs>' + engBoxes(h.engines) + '</div>' +
      '<div class="cast-grid" style="grid-template-columns:1fr"><div><label class="f">Voice</label><div class="vrow"><select class="in" data-f="voice">' + voiceOptions(h.engines, h.voice) + '</select><button class="btn" data-browse="1" aria-label="Browse voices">' + IC.search + '</button></div><div data-vnote>' + voiceNote(h) + '</div></div></div>' +
      '<div class="cast-grid"><div><label class="f">Reading Room card</label><input class="in" id="narrcard" list="cards" value="' + esc(s.narrCard || '') + '" placeholder="e.g. SONIA" autocomplete="off"></div><div></div></div>' +
      '<button class="btn sm" data-prev="1">Preview voice</button><datalist id="cards"><option value="ARIA"><option value="GUY"><option value="SONIA"><option value="RYAN"></datalist>';
  }
  function renderSug() {
    const box = $('#sug'); const list = RR.P.paras.length ? T.suggestNames(RR.P, ST().text, ST().cast) : [];
    if (!list.length) { box.hidden = true; box.innerHTML = ''; return; }
    box.hidden = false;
    box.innerHTML = '<h3>Also in your story</h3><p class="sub">Names that repeat but are not in your cast. Tap one to add it.</p><div class="pills">' + list.map(x => '<button class="pill" data-sug="' + esc(x.name) + '" data-g="' + x.gender + '">' + esc(x.name) + ' · ' + x.count + '</button>').join('') + '</div>';
  }
  function renderCast() {
    RR.assignHues(); RR.autoVoices(); renderSug();
    const box = $('#castlist');
    box.innerHTML = ST().cast.length ? ST().cast.map(castRowHtml).join('') : '<div class="empty"><b>No characters yet</b>Tap Find names in the story, or add them yourself.</div>';
    $('#narratorcard').innerHTML = narratorHtml();
    const all = $('#allengs'); all.innerHTML = V.engines.map(e => '<button class="pill" data-all="' + e.id + '" style="--hue:var(--secondary)">' + e.label + '</button>').join('');
  }
  RR.renderCast = renderCast;
  RR.onEnter('cast', renderCast);
  function updateCastCounts() { $$('#castlist .cast-row').forEach(row => { const c = ST().cast[+row.dataset.i]; if (c) $('.cnt', row).textContent = nf(RR.castCount(c)) + ' quotes'; }); }
  RR.updateCastCounts = updateCastCounts;

  /* Apply an engine selection to a holder and give it a matching voice. */
  function setEngines(hold, list) {
    if (!list.length) { toast('Keep at least one engine ticked.'); return false; }
    hold.engines = list;
    const cur = V.get(hold.voice);
    if (!cur || list.indexOf(cur.engine) < 0 || !cur.ready) {
      const used = ST().cast.map(c => c.voice).concat([ST().narrVoice]).filter(Boolean);
      const v = V.pick(hold.gender, list, used); hold.voice = v ? v.id : '';
    }
    return true;
  }
  function refreshHolder(rowEl, hold, redrawFull) {
    if (redrawFull) { renderCast(); return; }
    $('select[data-f="voice"]', rowEl).innerHTML = voiceOptions(hold.engines, hold.voice);
    $('[data-vnote]', rowEl).innerHTML = voiceNote(hold);
  }
  const holdFromRow = row => row.closest('#narratorcard') ? holder('n') : holder('c', +row.dataset.i);
  let castT;
  function onCastInput(e) {
    const row = e.target.closest('.cast-row') || e.target.closest('#narratorcard'); if (!row) return;
    const f = e.target.dataset.f; const isN = row.id === 'narratorcard';
    if (e.target.id === 'narrcard') { ST().narrCard = e.target.value.trim(); RR.save(); return; }
    if (!f) return;
    const s = ST();
    if (f === 'voice') { holdFromRow(row).voice = e.target.value; $('[data-vnote]', row).innerHTML = voiceNote(holdFromRow(row)); RR.save(); return; }
    if (isN) return;
    const c = s.cast[+row.dataset.i]; if (!c) return;
    if (f === 'name') { const old = c.name; c.name = e.target.value.trim() || old; if (c.name !== old) { Object.keys(s.over).forEach(k => { if (s.over[k] === old) s.over[k] = c.name; }); Object.keys(s.model).forEach(k => { if (s.model[k] === old) s.model[k] = c.name; }); } }
    if (f === 'aliases') c.aliases = e.target.value.split(',').map(x => x.trim()).filter(Boolean);
    if (f === 'card') c.card = e.target.value.trim();
    RR.save(); clearTimeout(castT); castT = setTimeout(() => { RR.reattr(); renderDeck(); updateCastCounts(); }, 500);
  }
  $('#castlist').addEventListener('input', onCastInput); $('#narratorcard').addEventListener('input', onCastInput);
  $('#castlist').addEventListener('change', onCastInput); $('#narratorcard').addEventListener('change', onCastInput);
  function onEngineTick(e) {
    const cb = e.target.closest('input[data-eng]'); if (!cb) return false;
    const row = cb.closest('.cast-row') || cb.closest('#narratorcard'); const hold = holdFromRow(row);
    const list = Array.from($$('input[data-eng]', row)).filter(x => x.checked).map(x => x.dataset.eng);
    if (!setEngines(hold, list)) { cb.checked = true; return true; }
    RR.save();
    const was = cb.dataset.eng; const st = V.status[was];
    if (cb.checked && st && !st.ok && st.note) toast(V.ENGINE[was].label + ': ' + st.note, 4200);
    renderCast(); return true;
  }
  async function onCastClick(e) {
    if (onEngineTick(e)) return;
    const s = ST();
    const row = e.target.closest('.cast-row') || e.target.closest('#narratorcard'); if (!row) return;
    const isN = row.id === 'narratorcard'; const hold = holdFromRow(row);
    if (e.target.closest('[data-browse]')) { openPicker(hold, () => { RR.save(); renderCast(); }); return; }
    if (e.target.closest('button[data-prev]')) { RR.previewVoice(hold.name, hold.voice, hold.pitch); return; }
    if (isN) return;
    const i = +row.dataset.i, c = s.cast[i];
    const g = e.target.closest('button[data-g]');
    if (g) { c.gender = g.dataset.g; if (!c.card && (c.gender === 'F' || c.gender === 'M')) c.card = c.gender === 'F' ? 'ARIA' : 'GUY'; RR.save(); RR.reattr(); renderAll(); renderCast(); return; }
    const pt = e.target.closest('button[data-pt]'); if (pt) { c.pitch = pt.dataset.pt; RR.save(); renderCast(); return; }
    if (e.target.closest('button[data-del]')) {
      if (!await askBox('Remove ' + c.name + '?', 'Their quotes go back to review.')) return;
      s.cast.splice(i, 1); Object.keys(s.over).forEach(k => { if (s.over[k] === c.name) delete s.over[k]; }); Object.keys(s.model).forEach(k => { if (s.model[k] === c.name) delete s.model[k]; });
      RR.save(); RR.reattr(); renderAll(); renderCast();
    }
  }
  $('#castlist').addEventListener('click', onCastClick); $('#narratorcard').addEventListener('click', onCastClick);
  $('#sug').addEventListener('click', e => {
    const b = e.target.closest('button[data-sug]'); if (!b) return; const g = b.dataset.g;
    ST().cast.push({ name: b.dataset.sug, aliases: [], gender: g, card: g === 'F' ? 'ARIA' : g === 'M' ? 'GUY' : '' });
    RR.assignHues(); RR.autoVoices(); RR.save(); RR.reattr(); renderAll(); renderCast();
  });
  $('#allengs').addEventListener('click', e => {
    const b = e.target.closest('button[data-all]'); if (!b) return; const eng = b.dataset.all; const s = ST();
    const st = V.status[eng]; if (st && !st.ok && st.note) toast(V.ENGINE[eng].label + ': ' + st.note, 4200);
    SET().engines = [eng]; s.narrEngines = [eng]; s.narrVoice = ''; s.cast.forEach(c => { c.engines = [eng]; c.voice = ''; });
    RR.autoVoices(); RR.save(); renderCast();
  });
  $('#detect').onclick = () => { const n = runDetect(); if (n < 0) return; RR.save(); RR.reattr(); renderAll(); renderCast(); if (n > 0) toast('Added ' + n + ' character' + (n === 1 ? '' : 's') + '. Check the genders.'); };
  $('#addchar').onclick = async () => {
    const nm = await askBox('New character', 'Type the name as it appears in the story.', true, 'Name'); if (!nm) return;
    if (ST().cast.some(c => c.name.toLowerCase() === nm.toLowerCase())) { toast(nm + ' is already in the cast.'); return; }
    ST().cast.push({ name: nm, aliases: [], gender: '?', card: '' }); RR.assignHues(); RR.autoVoices(); RR.save(); RR.reattr(); renderAll(); renderCast();
  };

  /* ---------- Voice picker sheet ---------- */
  function openPicker(hold, done) {
    const state = { q: '', lang: 'en', gender: '', eng: hold.engines.slice(), fav: false };
    const el = sheet('<h3 style="margin:0 0 .5rem">Choose a voice for ' + esc(hold.name) + '</h3>' +
      '<div class="engs" id="pk-engs"></div>' +
      '<div class="cast-grid"><input class="in" id="pk-q" placeholder="Search name, language, style" autocomplete="off"><select class="in" id="pk-lang"></select></div>' +
      '<div class="btns" style="margin-top:.5rem"><div class="seg wide" id="pk-g"><button data-g="" class="on">Any</button><button data-g="F">Female</button><button data-g="M">Male</button></div><button class="btn sm" id="pk-fav">Favorites</button></div>' +
      '<div class="vlist" id="pk-list"></div><div class="btns"><button class="btn grow" id="pk-close">Close</button></div>');
    function langs() {
      const set = new Map(); V.list(state.eng).forEach(v => { if (!set.has(v.fam)) set.set(v.fam, v.sub && v.lang ? v.lang : v.fam); });
      let dn = null; try { dn = new Intl.DisplayNames(['en'], { type: 'language' }); } catch (e) { }
      const arr = Array.from(set.keys()).sort((a, b) => (a === 'en' ? -1 : b === 'en' ? 1 : a.localeCompare(b)));
      return '<option value="">All languages</option>' + arr.map(f => '<option value="' + f + '"' + (f === state.lang ? ' selected' : '') + '>' + esc((dn && dn.of(f)) || f) + '</option>').join('');
    }
    function drawEngs() { $('#pk-engs', el).innerHTML = engBoxes(state.eng); }
    function draw() {
      $('#pk-lang', el).innerHTML = langs();
      let list = V.list(state.eng);
      if (state.lang) list = list.filter(v => v.fam === state.lang);
      if (state.gender) list = list.filter(v => v.gender === state.gender);
      if (state.fav) list = list.filter(v => V.isFav(v.id));
      const q = state.q.trim().toLowerCase();
      if (q) list = list.filter(v => (v.name + ' ' + v.sub + ' ' + v.key + ' ' + v.lang + ' ' + v.tags.join(' ')).toLowerCase().indexOf(q) >= 0);
      const total = list.length; const shown = list.slice(0, 160); let last = '';
      $('#pk-list', el).innerHTML = shown.map(v => {
        let h = ''; if (v.engine !== last) { last = v.engine; h = '<div class="vgrp">' + esc(V.ENGINE[v.engine].label.toUpperCase()) + '</div>'; }
        return h + '<div class="vitem' + (v.ready ? '' : ' dis') + '" data-id="' + esc(v.id) + '"><div class="nm"><b>' + esc(v.name) + (v.id === hold.voice ? ' · in use' : '') + '</b><span>' + esc(v.sub + (v.gender === 'F' ? ' · female' : v.gender === 'M' ? ' · male' : '') + (v.tags.length ? ' · ' + v.tags.join(', ') : '')) + '</span></div>' +
          '<button class="ib" data-pv="1" aria-label="Preview">' + IC.play + '</button><button class="ib fav" data-fav="1" aria-label="Favorite" style="' + (V.isFav(v.id) ? '' : 'opacity:.4') + '">' + IC.star + '</button><button class="btn sm gold" data-use="1"' + (v.ready ? '' : ' disabled') + '>Use</button></div>';
      }).join('') || '<p class="help">No voices match. Tick another engine or widen the filters.</p>';
      if (total > shown.length) $('#pk-list', el).insertAdjacentHTML('beforeend', '<p class="help">Showing ' + shown.length + ' of ' + total + '. Search to narrow the list.</p>');
    }
    drawEngs(); draw();
    el.addEventListener('input', e => { if (e.target.id === 'pk-q') { state.q = e.target.value; draw(); } });
    el.addEventListener('change', e => {
      if (e.target.id === 'pk-lang') { state.lang = e.target.value; draw(); }
      const cb = e.target.closest('input[data-eng]');
      if (cb) { const l = Array.from($$('input[data-eng]', el)).filter(x => x.checked).map(x => x.dataset.eng); if (!l.length) { cb.checked = true; return; } state.eng = l; drawEngs(); draw(); }
    });
    el.addEventListener('click', e => {
      if (e.target.closest('#pk-close')) { closeSheet(); return; }
      if (e.target.closest('#pk-fav')) { state.fav = !state.fav; e.target.closest('#pk-fav').classList.toggle('gold', state.fav); draw(); return; }
      const g = e.target.closest('#pk-g button'); if (g) { state.gender = g.dataset.g; $$('#pk-g button', el).forEach(b => b.classList.toggle('on', b === g)); draw(); return; }
      const it = e.target.closest('.vitem'); if (!it) return; const id = it.dataset.id;
      if (e.target.closest('[data-pv]')) { RR.previewVoice(V.get(id) ? V.get(id).name : hold.name, id, hold.pitch); return; }
      if (e.target.closest('[data-fav]')) { V.toggleFav(id); draw(); return; }
      if (e.target.closest('[data-use]')) {
        const v = V.get(id); if (!v) return;
        if (hold.engines.indexOf(v.engine) < 0) hold.engines = hold.engines.concat([v.engine]);
        hold.voice = id; closeSheet(); if (done) done();
      }
    });
  }
  RR.openPicker = openPicker;

  function renderAll() { renderDeck(); renderImport(); if (RR.view === 'cast') renderCast(); if (RR.Read) RR.Read.render(); }
  RR.renderAll = renderAll;
})(window.RR);
