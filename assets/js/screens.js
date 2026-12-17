/* Reading Room 3.0 — Settings screens: Voices, Models, Files, Memory, Diagnostics, About. */
'use strict';
(function (RR) {
  const { $, $$, esc, nf, toast, askBox, sheet, closeSheet, IC, copyText, saveText, jparse, fmtBytes, fmtMb, nat } = RR; const V = RR.Voices, NAT = RR.NAT, Log = RR.Log;
  const SET = () => RR.S.set; const box = () => $('#v-screen');
  const back = (to, label) => '<button class="back" data-go="' + (to || 'settings') + '">' + IC.back + ' ' + (label || 'Settings') + '</button>';
  const SCREENS = {};
  function screen(name, fn) { SCREENS[name] = fn; RR.onEnter(name, arg => { fn(arg); }); }
  box().addEventListener('click', e => { const b = e.target.closest('[data-go]'); if (b) { const g = b.dataset.go; RR.go(g, b.dataset.arg); } });
  const asked = {};
  function ensureAccess() { if (NAT && !NAT.hasAllFiles()) { toast('Allow All files access first.'); try { NAT.askAllFiles(); } catch (e) { } return false; } return true; }
  let jobSeq = 0; const jobs = {};
  /* Progress events from file jobs and voice preparation. */
  RR.onNative(m => {
    if (m.type === 'fs') { const j = jobs[m.id]; if (j) { j.onEvent(m); if (m.state !== 'progress') delete jobs[m.id]; } else if (m.state === 'error') Log.error('files', m.msg); }
    else if (m.type === 'prep') { const j = jobs[m.id]; if (j) { j.onEvent(m); if (m.state !== 'progress') delete jobs[m.id]; } }
    else if (m.type === 'mem') { toast(m.msg, 5000); Log.warn('memory', m.msg); RR.refreshMemChip(); }
    else if (m.type === 'tts' && m.ev === 'ready') { Log.info('tts', 'Google speech engine ready: ' + m.ok); V.load(); if (RR.autoVoices) RR.autoVoices(); if (RR.view === 'cast') RR.renderCast(); }
  });
  function newJob(prefix, onEvent) { const id = prefix + (++jobSeq); jobs[id] = { onEvent: onEvent }; return id; }

  /* ================= Settings hub ================= */
  screen('settings', () => {
    const S = SET();
    box().innerHTML = '<div class="card"><h2>Settings</h2><p class="sub">Voices, models, files and the memory the app is using.</p>' +
      '<div class="switch"><span>Fall back to a Google voice<small>If an Edge, Piper or Kokoro voice fails, the line is read by a Google voice so reading continues</small></span><input type="checkbox" id="st-fb"' + (S.edgeFallback !== false ? ' checked' : '') + '></div></div>' +
      '<button class="menu" data-go="voices"><b>Voices</b><span>Google, Edge, Piper and Kokoro: status, full voice lists, speech data</span></button>' +
      '<button class="menu" data-go="models"><b>Models</b><span>The speaker model, one shared copy for every Scriptorium app</span></button>' +
      '<button class="menu" data-go="files"><b>Files</b><span>Browse this app\'s private storage and Scriptorium. Copy, move, paste, rename, trash</span></button>' +
      '<button class="menu" data-go="memory"><b>Memory</b><span>What the phone has free and what the app is holding</span></button>' +
      '<button class="menu" data-go="diag"><b>Diagnostics and log</b><span>Copy the log, save it, test each voice engine</span></button>' +
      '<button class="menu" data-go="about"><b>About</b><span>Version, folders and why it is built this way</span></button>';
    $('#st-fb').onchange = e => { SET().edgeFallback = e.target.checked; RR.save(); };
  });

  /* ================= Voices ================= */
  function engineCard(e) {
    const st = V.status[e.id] || {}; const sp = V.raw.speech || {}; const loc = sp.local || {};
    let extra = '';
    if (e.id === 'google') {
      const g = sp.google || {}; extra += '<p class="help">Engine in use: ' + esc(g.engine || 'not reported') + '. ' + ((g.engines || []).length ? 'Installed engines: ' + esc((g.engines || []).map(x => x.label).join(', ')) + '.' : '') + '</p>';
    } else if (e.id === 'edge') {
      const ed = sp.edge || {}; extra += '<p class="help">' + (V.raw.edgeLive ? 'Using the live list from the service.' : 'Using the list bundled with the app (' + V.byEngine.edge.length + ' voices).') + (ed.last ? ' Last connection: ' + esc(ed.last) + '.' : '') + '</p><div class="btns" style="margin-bottom:.5rem"><button class="btn sm teal" data-edgeupd="1">Update list from the service</button></div>';
    } else if (e.id === 'piper') {
      extra += '<p class="help">Folder: ' + esc(loc.piperFolder || 'Scriptorium/ai-models/piper') + '</p>' + (st.count ? '' : '<p class="help">Move your Piper files here from Termux with:<br><code>mkdir -p ~/storage/shared/Scriptorium/ai-models/piper &amp;&amp; mv ~/voices/piper/* ~/storage/shared/Scriptorium/ai-models/piper/</code></p>');
    } else {
      extra += '<p class="help">Folder: ' + esc(loc.kokoroFolder || 'Scriptorium/ai-models/kokoro') + '</p>' + (loc.kokoroFound ? '<p class="help">Found ' + esc((loc.kokoroFile || '').split('/').pop()) + (loc.kokoroPrepared ? ' (prepared).' : ' (prepared on first use).') + '</p>' : '<p class="help">Move your Kokoro files here from Termux with:<br><code>mkdir -p ~/storage/shared/Scriptorium/ai-models/kokoro &amp;&amp; mv ~/voices/kokoro/* ~/storage/shared/Scriptorium/ai-models/kokoro/</code><br>Needed: kokoro-v1.0.int8.onnx and voices-v1.0.bin.</p>');
    }
    if ((e.id === 'piper' || e.id === 'kokoro') && loc.built && !loc.espeak) extra += '<div class="btns" style="margin-bottom:.5rem"><button class="btn sm gold" data-speechdata="1">Get speech data (about 15 MB, once)</button></div>';
    return '<div class="card" data-eng="' + e.id + '"><h3>' + e.label + ' <span class="chip ' + (st.ok ? '' : 'warn') + '">' + (st.ok ? (st.count + ' voices ready') : 'Needs attention') + '</span></h3><p class="sub">' + esc(e.blurb) + '</p>' +
      (st.note ? '<p class="vnote warn">' + esc(st.note) + '</p>' : '') + extra +
      '<div class="btns"><button class="btn sm" data-view="' + e.id + '">View full list</button><button class="btn sm" data-export="' + e.id + '">Save list as text</button><button class="btn sm" data-test="' + e.id + '">Test a voice</button></div></div>';
  }
  screen('voices', () => {
    V.load();
    box().innerHTML = back() + '<div class="card"><h2>Voices</h2><p class="sub">Each character picks its engines on the Cast tab. Full lists are saved into Scriptorium/readingroom/voices.</p><div class="btns"><button class="btn gold grow" data-exportall="1">Save all voice lists</button><button class="btn grow" data-copyall="1">Copy all lists</button></div><p class="help" id="vo-stat"></p></div>' +
      V.engines.map(engineCard).join('') + '<div class="card"><h3>Audio cache</h3><p class="sub" id="vo-cache"></p><button class="btn sm" data-clearcache="1">Clear audio cache</button></div>';
    const c = jparse(nat('speechStatus'), {}).cacheMb; $('#vo-cache').textContent = 'Edge, Piper and Kokoro lines are kept for replay: ' + (c == null ? '…' : c + ' MB') + '. They are made again when needed.';
  });
  function saveList(name, text) {
    const rel = 'readingroom/voices/' + name;
    if (!NAT) { saveText(name, text); return; }
    if (!NAT.hasAllFiles()) { saveText(name, text); return; }
    const r = String(NAT.writeShared(rel, text));
    if (r.indexOf('ok') === 0) toast('Saved Scriptorium/' + rel); else { Log.error('voices', r); toast('Could not save. ' + r); }
  }
  async function viewList(eng) {
    const el = sheet('<h3 style="margin:0 0 .5rem">' + esc(V.ENGINE[eng].label) + ' voices</h3><pre class="out" style="max-height:60dvh">' + esc(V.report(eng)) + '</pre><div class="btns" style="margin-top:.75rem"><button class="btn gold grow" id="vl-copy">Copy</button><button class="btn grow" id="vl-save">Save</button><button class="btn grow" id="vl-close">Close</button></div>');
    el.onclick = async e => {
      if (e.target.closest('#vl-close')) closeSheet();
      if (e.target.closest('#vl-copy')) toast(await copyText(V.report(eng)) ? 'Copied' : 'Copy failed');
      if (e.target.closest('#vl-save')) saveList(eng + '-voices.txt', V.report(eng));
    };
  }
  function testVoice(eng) {
    const v = V.pick('?', [eng]);
    if (!v) { toast(V.status[eng].note || 'No voice is ready for this engine.'); Log.warn('voices', 'Test ' + eng + ': no ready voice. ' + (V.status[eng].note || '')); return; }
    toast('Playing ' + v.name + '…'); Log.info('voices', 'Test ' + eng + ' with ' + v.id);
    RR.Speech.speak('Reading Room voice test. This is ' + v.name + '.', v.id, 1, 1, e => { if (e.ev === 'error') { Log.error('voices', 'Test ' + v.id + ' failed: ' + (e.msg || e.a)); toast('That voice did not play. ' + (e.msg || '')); } else if (e.ev === 'done') Log.info('voices', 'Test ' + v.id + ' finished.'); });
  }
  box().addEventListener('click', async e => {
    const t = e.target;
    let b;
    if ((b = t.closest('[data-view]'))) return viewList(b.dataset.view);
    if ((b = t.closest('[data-export]'))) return saveList(b.dataset.export + '-voices.txt', V.report(b.dataset.export));
    if (t.closest('[data-exportall]')) { V.engines.forEach(en => saveList(en.id + '-voices.txt', V.report(en.id))); saveList('all-voices.txt', V.reportAll()); $('#vo-stat').textContent = 'Saved four lists and all-voices.txt in Scriptorium/readingroom/voices.'; return; }
    if (t.closest('[data-copyall]')) { toast(await copyText(V.reportAll()) ? 'All voice lists copied' : 'Copy failed'); return; }
    if ((b = t.closest('[data-test]'))) return testVoice(b.dataset.test);
    if (t.closest('[data-clearcache]')) { const n = nat('clearAudioCache'); toast('Cache cleared' + (n ? ' (' + fmtBytes(n) + ')' : '')); RR.go('voices'); return; }
    if (t.closest('[data-edgeupd]')) {
      const btn = t.closest('[data-edgeupd]'); btn.disabled = true; btn.textContent = 'Asking the service…';
      const id = newJob('p', m => {
        if (m.state === 'progress') return; btn.disabled = false; btn.textContent = 'Update list from the service';
        if (m.state === 'done') { const arr = jparse(m.json, null); if (arr && arr.length) { V.raw.edgeLive = arr; V.buildEdge(); V.refreshStatus(); toast('Edge list updated: ' + arr.length + ' voices'); Log.info('edge', 'Live list: ' + arr.length + ' voices.'); RR.go('voices'); } else toast('The service answered with an empty list.'); }
        else { Log.error('edge', m.msg); toast('Could not reach the Edge service. ' + (m.msg || '')); }
      });
      NAT ? NAT.edgeVoiceList(id) : toast('This works inside the app.'); return;
    }
    if (t.closest('[data-speechdata]')) {
      const btn = t.closest('[data-speechdata]'); btn.disabled = true;
      const id = newJob('p', m => { btn.textContent = m.msg || ''; if (m.state !== 'progress') { btn.disabled = false; if (m.state === 'error') { Log.error('speechdata', m.msg); toast('Problem: ' + m.msg); } else { toast('Speech data is ready'); V.load(); RR.go('voices'); } } });
      NAT ? NAT.getSpeechData(id) : toast('This works inside the app.');
    }
  });

  /* ================= Memory ================= */
  let memT = null;
  function memInfo() { return jparse(nat('memInfo'), null); }
  RR.refreshMemChip = function () {
    const c = $('#memchip'); const m = memInfo(); if (!m) { c.textContent = 'RAM'; return; }
    c.textContent = 'RAM ' + (m.availMb >= 1024 ? (m.availMb / 1024).toFixed(1) + ' GB' : m.availMb + ' MB') + ' free';
    c.className = 'chip' + (m.low ? ' bad' : m.availMb < 1500 ? ' warn' : '');
  };
  $('#memchip').onclick = () => RR.go('memory');
  function modelFitRows() {
    const kn = jparse(nat('modelPaths'), []); let rows = '';
    kn.forEach(k => { const f = jparse(nat('modelFit', k.name), null); if (!f) return; rows += '<dt>' + esc(k.label) + '</dt><dd>needs about ' + fmtMb(f.needMb) + ' · ' + (f.ok ? 'fits now' : 'free more memory first') + '</dd>'; });
    return rows;
  }
  function drawMem() {
    const m = memInfo(); if (!m) { box().innerHTML = back() + '<div class="card"><h2>Memory</h2><p class="sub">Memory readings come from the app on the phone.</p></div>'; return; }
    const used = m.totalMb - m.availMb; const pct = Math.round(100 * used / m.totalMb);
    box().innerHTML = back() + '<div class="card"><h2>Memory</h2><p class="sub">Reading Room checks free memory before it loads a model, loads one voice engine at a time, and lets go of loaded models when Android asks apps to trim.</p>' +
      '<div class="meter' + (m.low ? ' bad' : '') + '"><i style="width:' + pct + '%"></i></div>' +
      '<dl class="kv"><dt>Phone total</dt><dd>' + fmtMb(m.totalMb) + '</dd><dt>Free now</dt><dd>' + fmtMb(m.availMb) + (m.low ? ' · Android reports low memory' : '') + '</dd><dt>Android keeps in reserve</dt><dd>' + fmtMb(m.thresholdMb) + '</dd>' +
      '<dt>Reading Room uses</dt><dd>' + fmtMb(m.appPssMb) + ' (native ' + fmtMb(m.appNativeMb) + ', Java ' + fmtMb(m.appJavaMb) + ' of ' + fmtMb(m.javaMaxMb) + ')</dd>' +
      '<dt>Speaker model loaded</dt><dd>' + esc(m.llmLoaded || 'none') + '</dd><dt>Local voices loaded</dt><dd>' + fmtMb(m.voicesLoadedMb || 0) + '</dd><dt>App memory class</dt><dd>' + m.memoryClass + ' MB (large ' + m.largeMemoryClass + ' MB)</dd>' + modelFitRows() + '</dl>' +
      '<div class="btns" style="margin-top:.75rem"><button class="btn gold grow" data-release="1">Release model and voices</button><button class="btn grow" data-go="models">Models</button></div></div>';
  }
  screen('memory', () => { drawMem(); clearInterval(memT); memT = setInterval(() => { if (RR.view !== 'memory') { clearInterval(memT); return; } drawMem(); }, 2500); });
  box().addEventListener('click', e => { if (e.target.closest('[data-release]')) { nat('llmRelease'); nat('unloadVoices'); toast('Released'); Log.info('memory', 'Released the model and the loaded voices.'); drawMem(); RR.refreshMemChip(); } });

  /* ================= Models ================= */
  const HUB = [['ai-hub-models/Qwen3-4B-Instruct-2507', 'Qwen3 4B Instruct', 'best accuracy, needs about 4 GB free'], ['ai-hub-models/Qwen3-1.7B', 'Qwen3 1.7B', 'lighter'], ['ai-hub-models/Qwen3-0.6B', 'Qwen3 0.6B', 'fastest, least accurate']];
  const LINKS = [['Qualcomm AI Hub models', 'https://aihub.qualcomm.com/models'], ['Qualcomm on Hugging Face', 'https://huggingface.co/qualcomm'], ['Search Hugging Face', 'https://huggingface.co/models?search=qwen3']];
  let modelState = {};
  function sharedLlm() { return (nat('scriptoriumPath') || '/storage/emulated/0/Scriptorium') + '/ai-models/llm'; }
  function isShared(p) { return String(p || '').indexOf((nat('scriptoriumPath') || '\u0000') + '/') === 0; }
  function drawModels() {
    const cur = SET().modelName || ''; const kn = jparse(nat('modelPaths'), []); const sharedList = jparse(nat('listModels'), []);
    let h = back() + '<div class="card"><h2>Models</h2><p class="sub">One copy of each model lives in <b>' + esc(NAT ? sharedLlm().replace(/^.*\/Scriptorium/, 'Scriptorium') : 'Scriptorium/ai-models/llm') + '</b>, so every Scriptorium app reads the same file.</p>' +
      '<p class="help">Active model: <b>' + esc(cur.replace(/^manual:/, '(shared) ') || 'none') + '</b></p>';
    if (NAT && !NAT.hasAllFiles()) h += '<div class="btns"><button class="btn gold grow" data-perm="1">Allow all files access</button></div>';
    h += '</div>';
    /* Models the SDK downloaded itself */
    h += '<div class="card"><h3>Downloaded by the model engine</h3><p class="sub">The first run of a built-in model downloads it into this app\'s private storage. Copy it to the shared folder once, test it, then remove the private copy.</p>';
    if (!NAT) h += '<p class="help">Available inside the app.</p>';
    kn.forEach((k, ix) => {
      const priv = k.exists && !isShared(k.path);
      h += '<div class="lib-row"><b>' + esc(k.label) + '</b><div class="help" style="margin:.15rem 0 .4rem">' + (k.exists ? (priv ? 'In private storage · ' : 'In shared storage · ') + fmtMb(k.mb) + '<br>' + esc(k.path) : 'Not downloaded on this phone') + '</div><div class="btns">' +
        '<button class="btn sm' + (cur === k.name ? ' gold' : '') + '" data-use="' + esc(k.name) + '">' + (cur === k.name ? 'In use' : 'Use this') + '</button>' +
        (priv ? '<button class="btn sm teal" data-mcopy="' + ix + '">1. Copy to shared</button>' : '') + (priv && modelState[k.name] && modelState[k.name].copied ? '<button class="btn sm" data-mtest="' + ix + '">2. Test the shared copy</button>' : '') +
        (priv && modelState[k.name] && modelState[k.name].tested ? '<button class="btn sm danger" data-mdel="' + ix + '">3. Remove private copy</button>' : '') + '</div>' +
        (modelState[k.name] && modelState[k.name].msg ? '<p class="help">' + esc(modelState[k.name].msg) + '</p>' : '') + '</div>';
    });
    h += '</div>';
    /* Built-in choices when not downloaded yet */
    h += '<div class="card"><h3>Choose a built-in model</h3>' + HUB.map(m => '<div class="switch"><span>' + m[1] + '<small>' + m[2] + '</small></span><button class="btn sm' + (cur === m[0] ? ' gold' : '') + '" data-use="' + m[0] + '">' + (cur === m[0] ? 'In use' : 'Use') + '</button></div>').join('') + '<p class="help">A built-in model downloads the first time you ask it to tag.</p></div>';
    /* Shared folder */
    h += '<div class="card"><h3>In the shared models folder</h3>';
    h += sharedList.length ? sharedList.map((f, i) => '<div class="switch"><span>' + esc(f.name) + (f.dir ? '/' : '') + '<small>' + fmtMb(f.mb) + (cur === 'manual:' + f.path ? ' · in use' : '') + '</small></span><button class="btn sm' + (cur === 'manual:' + f.path ? ' gold' : '') + '" data-usepath="' + i + '">' + (cur === 'manual:' + f.path ? 'In use' : 'Use') + '</button></div>').join('') : '<p class="help">Nothing here yet.</p>';
    h += '<div class="btns" style="margin-top:.5rem"><button class="btn sm grow" data-go="files" data-arg="models">Open in Files</button></div></div>';
    /* Load by hand */
    h += '<div class="card"><h3>Add a model</h3><label class="f">1. Get a model file in your browser</label><div class="btns">' + LINKS.map((l, i) => '<button class="btn sm grow" data-lk="' + i + '">' + esc(l[0]) + '</button>').join('') + '</div>' +
      '<label class="f" style="margin-top:.75rem">2a. Choose the file you downloaded</label><div class="btns"><button class="btn grow" data-pick="1">Choose a file…</button></div>' +
      '<label class="f" style="margin-top:.75rem">2b. Or paste a direct download link</label><input class="in" id="md-url" autocomplete="off" inputmode="url" placeholder="https://…"><div class="btns" style="margin-top:.4rem"><button class="btn grow" data-dl="1">Download into the folder</button></div>' +
      '<p class="help" id="md-stat">Nothing started.</p></div>';
    if (!NAT) h += '<div class="card"><h3>Model server</h3><label class="f">Server address</label><input class="in" id="md-api" value="' + esc(SET().api.url) + '"><label class="f" style="margin-top:.5rem">Model name (optional)</label><input class="in" id="md-apim" value="' + esc(SET().api.model) + '"><div class="btns" style="margin-top:.5rem"><button class="btn gold" data-saveapi="1">Save</button></div></div>';
    h += '<div class="btns"><button class="btn grow" data-rel="1">Release model</button><button class="btn grow" data-go="memory">Memory</button></div>';
    box().innerHTML = h;
  }
  screen('models', () => { modelState = modelState || {}; drawModels(); });
  RR.onNative(m => {
    if (m.type !== 'model') return;
    const st = $('#md-stat');
    if (m.state === 'progress') { if (st) st.textContent = m.msg; return; }
    if (m.state === 'done') { SET().modelName = 'manual:' + m.path; RR.save(); Log.info('models', 'Added ' + m.path); toast('Model is in the shared folder and selected'); if (RR.view === 'models') drawModels(); return; }
    Log.error('models', 'Model copy: ' + (m.msg || 'unknown')); window.__lastModelErr = 'model copy: ' + (m.msg || ''); if (st) st.textContent = 'Problem: ' + (m.msg || 'unknown');
  });
  function runFs(label, fn, onDone) {
    const j = $('#fs-job') || $('#md-stat');
    const id = newJob('f', m => {
      if (m.state === 'progress') { if (j) j.textContent = m.msg; return; }
      if (m.state === 'done') { Log.info('files', label + ' finished.'); onDone && onDone(m); } else { Log.error('files', label + ': ' + m.msg); toast(m.msg || 'Stopped.'); if (j) j.textContent = 'Problem: ' + (m.msg || ''); }
    });
    RR.lastJob = id; fn(id); return id;
  }
  box().addEventListener('click', async e => {
    if (RR.view !== 'models') return; const t = e.target; let b;
    if (t.closest('[data-perm]')) { NAT.askAllFiles(); return; }
    if ((b = t.closest('[data-use]'))) { SET().modelName = b.dataset.use; RR.save(); drawModels(); toast('Using ' + b.dataset.use.replace(/^.*\//, '')); return; }
    if ((b = t.closest('[data-usepath]'))) { const f = jparse(nat('listModels'), [])[+b.dataset.usepath]; if (f) { SET().modelName = 'manual:' + f.path; RR.save(); drawModels(); toast('Using ' + f.name); } return; }
    if ((b = t.closest('[data-lk]'))) { NAT && NAT.openUrl(LINKS[+b.dataset.lk][1]); return; }
    if (t.closest('[data-pick]')) { if (!ensureAccess()) return; $('#md-stat').textContent = 'Opening the file picker…'; NAT.pickFile(''); return; }
    if (t.closest('[data-dl]')) { const u = $('#md-url').value.trim(); if (!u || !NAT) { toast('Paste a link first.'); return; } if (!ensureAccess()) return; $('#md-stat').textContent = 'Starting the download…'; NAT.download(u, '', ''); return; }
    if (t.closest('[data-rel]')) { nat('llmRelease'); toast('Model released'); RR.refreshMemChip(); return; }
    if (t.closest('[data-saveapi]')) { SET().api.url = $('#md-api').value.trim() || SET().api.url; SET().api.model = $('#md-apim').value.trim(); RR.save(); toast('Saved'); return; }
    const kn = jparse(nat('modelPaths'), []);
    if ((b = t.closest('[data-mcopy]'))) {
      if (!ensureAccess()) return; const k = kn[+b.dataset.mcopy]; const ms = modelState[k.name] = modelState[k.name] || {};
      ms.msg = 'Copying ' + fmtMb(k.mb) + '… keep the app open.'; drawModels();
      runFs('Copy model', id => NAT.fsCopy(id, JSON.stringify([k.folder]), sharedLlm()), m => {
        const newFolder = (m.paths && m.paths[0]) || ''; const rel = k.path.indexOf(k.folder) === 0 ? k.path.slice(k.folder.length) : '/' + k.path.split('/').pop();
        ms.copied = true; ms.newPath = newFolder + (k.path === k.folder ? '' : rel); ms.msg = 'Copied to ' + newFolder + '. Next, test it.'; drawModels();
      }); return;
    }
    if ((b = t.closest('[data-mtest]'))) {
      const k = kn[+b.dataset.mtest]; const ms = modelState[k.name]; const prev = SET().modelName;
      SET().modelName = 'manual:' + ms.newPath; RR.save(); ms.msg = 'Loading the shared copy…'; drawModels();
      try { await new Promise((res, rej) => { window.__llmTest = { res: res, rej: rej }; NAT.llmStart('manual:' + ms.newPath, false); }); ms.tested = true; ms.msg = 'The shared copy loads. You can remove the private copy now.'; Log.info('models', 'Shared copy loaded: ' + ms.newPath); }
      catch (err) { ms.msg = 'The shared copy did not load: ' + (err && err.message || err); SET().modelName = prev; RR.save(); Log.error('models', ms.msg); }
      nat('llmRelease'); RR.refreshMemChip(); drawModels(); return;
    }
    if ((b = t.closest('[data-mdel]'))) {
      const k = kn[+b.dataset.mdel]; const ms = modelState[k.name];
      if (!await askBox('Remove the private copy?', 'The shared copy in Scriptorium stays and is the one in use. This frees ' + fmtMb(k.mb) + ' inside the app.', false, '', 'Remove')) return;
      runFs('Delete private model', id => NAT.fsDelete(id, JSON.stringify([k.folder])), () => { ms.msg = 'Private copy removed.'; ms.tested = false; ms.copied = false; toast('Private copy removed'); drawModels(); });
    }
  });
  RR.onNative(m => {
    if (m.type === 'llm' && window.__llmTest) { if (m.state === 'ready') { window.__llmTest.res(); window.__llmTest = null; } else if (m.state === 'error') { window.__llmTest.rej(new Error(m.msg || 'load failed')); window.__llmTest = null; } }
  });

  /* ================= Files ================= */
  const FS = { root: '', path: '', parent: '', items: [], sel: new Set(), clip: null, roots: [], trash: false };
  const isText = n => /\.(txt|md|text)$/i.test(n);
  function fsRoots() { FS.roots = jparse(nat('fsRoots'), []); return FS.roots; }
  function drawFilesHome() {
    fsRoots();
    box().innerHTML = back() + '<div class="card"><h2>Files</h2><p class="sub">Browse any folder the app can reach, including its own private storage, the way Termux shows its home folder. Select items to copy, move, rename or trash.</p>' +
      (NAT && !NAT.hasAllFiles() ? '<div class="btns"><button class="btn gold grow" data-perm="1">Allow all files access</button></div><p class="help">Private storage opens without it. Shared folders need it.</p>' : '') + '</div>' +
      FS.roots.map(r => '<button class="menu" data-root="' + esc(r.path) + '"' + (r.exists ? '' : ' style="opacity:.6"') + '><b>' + IC.folder.replace('<svg', '<svg style="width:18px;height:18px;vertical-align:-3px;margin-right:6px"') + esc(r.label) + '</b><span>' + esc(r.hint) + '<br>' + esc(r.path) + (r.total ? '<br>' + fmtBytes(r.free) + ' free of ' + fmtBytes(r.total) : '') + '</span></button>').join('') +
      '<button class="menu" data-trash="1"><b>Trash</b><span>Items moved to Trash come back with Restore</span></button>' +
      (FS.clip ? '<div class="clip"><span><b>' + (FS.clip.mode === 'move' ? 'Move' : 'Copy') + '</b> ' + FS.clip.paths.length + ' item' + (FS.clip.paths.length === 1 ? '' : 's') + ' ready. Open a folder and tap Paste.</span></div>' : '');
  }
  function openDir(p) {
    const r = jparse(nat('fsList', p), null);
    if (!r || r.error) { Log.error('files', 'List ' + p + ': ' + (r && r.error)); toast((r && r.error) || 'Could not read this folder.'); if (!r) return; }
    FS.path = r.path; FS.parent = r.parent; FS.items = r.items || []; FS.sel.clear(); FS.trash = false; drawFiles(r.error);
  }
  function crumbRoot() { const rs = FS.roots; let best = null; rs.forEach(r => { if (FS.path.indexOf(r.path) === 0 && (!best || r.path.length > best.path.length)) best = r; }); return best; }
  function drawFiles(err) {
    const sel = FS.sel.size; const root = crumbRoot();
    const rows = FS.items.map((it, i) => {
      const kb = it.dir ? (it.kids + ' item' + (it.kids === 1 ? '' : 's')) : fmtBytes(it.size);
      return '<div class="fs-row" data-i="' + i + '"><input type="checkbox" class="sel" data-sel="' + i + '"' + (FS.sel.has(it.path) ? ' checked' : '') + ' aria-label="Select ' + esc(it.name) + '"><span class="ico' + (it.dir ? '' : ' f') + '">' + (it.dir ? IC.folder : IC.file) + '</span><button class="nm" data-open="' + i + '"><b>' + esc(it.name) + (it.dir ? '/' : '') + '</b><span>' + kb + ' · ' + new Date(it.mtime).toLocaleDateString() + '</span></button><button class="ib" data-more="' + i + '" aria-label="Actions">' + IC.dots + '</button></div>';
    }).join('');
    box().innerHTML = back('files', 'Files') +
      '<div class="card"><h3>' + esc(root ? root.label : 'Folder') + '</h3><div class="fs-path">' + esc(FS.path) + '</div>' + (err ? '<p class="vnote warn">' + esc(err) + '</p>' : '') +
      '<div class="fs-bar"><button class="btn sm" data-up="1"' + (FS.parent ? '' : ' disabled') + '>Up</button><button class="btn sm" data-mkdir="1">New folder</button><button class="btn sm" data-all="1">' + (sel === FS.items.length && sel ? 'Select none' : 'Select all') + '</button><button class="btn sm" data-refresh="1">Refresh</button></div>' +
      '<div class="fs-bar"><button class="btn sm teal" data-copy="1"' + (sel ? '' : ' disabled') + '>Copy</button><button class="btn sm teal" data-move="1"' + (sel ? '' : ' disabled') + '>Move</button><button class="btn sm gold" data-paste="1"' + (FS.clip ? '' : ' disabled') + '>Paste' + (FS.clip ? ' (' + FS.clip.paths.length + ')' : '') + '</button><button class="btn sm danger" data-trashsel="1"' + (sel ? '' : ' disabled') + '>Trash</button></div>' +
      (FS.clip ? '<div class="clip"><span><b>' + (FS.clip.mode === 'move' ? 'Move' : 'Copy') + '</b> ' + FS.clip.paths.length + ' ready</span><button class="btn sm" data-clipclear="1">Clear</button></div>' : '') +
      '<div class="job" id="fs-job" hidden></div>' +
      '<div>' + (rows || '<p class="help">This folder is empty.</p>') + '</div></div>';
  }
  function drawTrash() {
    const list = jparse(nat('fsTrashList'), []); FS.trash = true; FS.trashList = list;
    box().innerHTML = back('files', 'Files') + '<div class="card"><h2>Trash</h2><p class="sub">Restore puts an item back where it was.</p><div class="job" id="fs-job" hidden></div>' +
      (list.length ? list.map((it, i) => '<div class="fs-row"><span class="ico">' + (it.dir ? IC.folder : IC.file) + '</span><div class="nm"><b>' + esc(it.name) + '</b><span>' + fmtBytes(it.size) + ' · from ' + esc(it.orig || 'unknown') + '</span></div><button class="btn sm" data-restore="' + i + '">Restore</button><button class="btn sm danger" data-purge="' + i + '">Delete</button></div>').join('') : '<p class="help">Trash is empty.</p>') +
      (list.length ? '<div class="btns" style="margin-top:.5rem"><button class="btn danger grow" data-empty="1">Empty trash</button></div>' : '') + '</div>';
  }
  screen('files', arg => {
    fsRoots();
    if (arg === 'private') { const r = FS.roots.find(x => x.id === 'private'); if (r) { openDir(r.path); return; } }
    if (arg === 'shared') { const r = FS.roots.find(x => x.id === 'shared'); if (r) { openDir(r.path); return; } }
    if (arg === 'models') { const r = FS.roots.find(x => x.id === 'shared'); if (r) { openDir(r.path + '/ai-models/llm'); return; } }
    if (arg === 'home' || !FS.path) { drawFilesHome(); return; }
    drawFilesHome();
  });
  function jobUI(on, msg) { const j = $('#fs-job'); if (!j) return; j.hidden = !on; j.innerHTML = esc(msg || '') + (on ? ' <button class="btn sm" data-cancel="1">Cancel</button>' : ''); }
  function startJob(label, fn, then) {
    jobUI(true, label + '…');
    const id = newJob('f', m => {
      if (m.state === 'progress') { jobUI(true, m.msg); return; }
      jobUI(false);
      if (m.state === 'done') { Log.info('files', label + ' finished.'); then && then(m); } else { Log.error('files', label + ': ' + m.msg); toast(m.msg || 'Stopped.'); }
    });
    RR.lastJob = id; fn(id);
  }
  function selPaths() { return FS.items.filter(x => FS.sel.has(x.path)).map(x => x.path); }
  function itemMenu(i) {
    const it = FS.items[i]; if (!it) return;
    const el = sheet('<h3 style="margin:0 0 .5rem;overflow-wrap:anywhere">' + esc(it.name) + '</h3><p class="help">' + esc(it.path) + '</p><div class="btns" style="flex-direction:column;align-items:stretch">' +
      (isText(it.name) ? '<button class="btn gold" data-a="story">Open as a story</button>' : '') + (it.dir ? '<button class="btn" data-a="open">Open folder</button><button class="btn" data-a="size">Measure size</button>' : '') +
      '<button class="btn" data-a="copy">Copy</button><button class="btn" data-a="move">Move</button><button class="btn" data-a="rename">Rename</button><button class="btn danger" data-a="trash">Move to Trash</button><button class="btn danger" data-a="delete">Delete for good</button><button class="btn" data-a="close">Close</button></div>');
    el.onclick = async e => {
      const a = (e.target.closest('[data-a]') || {}).dataset; if (!a) return; closeSheet();
      switch (a.a) {
        case 'story': { const t = String(NAT.readTextFile(it.path)); if (t.indexOf('ERR:') === 0) { toast('Could not read that file. ' + t.slice(4)); return; } RR.openText(t, it.name); break; }
        case 'open': openDir(it.path); break;
        case 'size': jobUI(true, 'Measuring…'); startJob('Measuring', id => NAT.fsSize(id, it.path), m => toast(it.name + ' is ' + fmtBytes(m.bytes))); break;
        case 'copy': FS.clip = { mode: 'copy', paths: [it.path] }; drawFiles(); toast('Copied. Open a folder and Paste.'); break;
        case 'move': FS.clip = { mode: 'move', paths: [it.path] }; drawFiles(); toast('Ready to move. Open a folder and Paste.'); break;
        case 'rename': { const nn = await askBox('Rename', 'New name for ' + it.name, true, it.name, 'Rename'); if (!nn) return; const r = String(NAT.fsRename(it.path, nn)); if (r.indexOf('ok') === 0) openDir(FS.path); else { Log.error('files', r); toast(r.replace(/^error:\s*/, '')); } break; }
        case 'trash': startJob('Moving to Trash', id => NAT.fsTrash(id, JSON.stringify([it.path])), () => openDir(FS.path)); break;
        case 'delete': if (await askBox('Delete ' + it.name + '?', 'This cannot be undone.', false, '', 'Delete')) startJob('Deleting', id => NAT.fsDelete(id, JSON.stringify([it.path])), () => openDir(FS.path)); break;
      }
    };
  }
  box().addEventListener('click', async e => {
    if (RR.view !== 'files') return; const t = e.target; let b;
    if (t.closest('[data-perm]')) { NAT.askAllFiles(); return; }
    if ((b = t.closest('[data-root]'))) { openDir(b.dataset.root); return; }
    if (t.closest('[data-trash]')) { drawTrash(); return; }
    if (t.closest('[data-go="files"]')) { FS.path = ''; drawFilesHome(); return; }
    if (t.closest('[data-up]')) { if (FS.parent) openDir(FS.parent); return; }
    if (t.closest('[data-refresh]')) { openDir(FS.path); return; }
    if ((b = t.closest('[data-open]'))) { const it = FS.items[+b.dataset.open]; if (it.dir) openDir(it.path); else itemMenu(+b.dataset.open); return; }
    if ((b = t.closest('[data-more]'))) { itemMenu(+b.dataset.more); return; }
    if ((b = t.closest('[data-sel]'))) { const it = FS.items[+b.dataset.sel]; if (b.checked) FS.sel.add(it.path); else FS.sel.delete(it.path); drawFiles(); return; }
    if (t.closest('[data-all]')) { if (FS.sel.size === FS.items.length) FS.sel.clear(); else FS.items.forEach(x => FS.sel.add(x.path)); drawFiles(); return; }
    if (t.closest('[data-copy]')) { FS.clip = { mode: 'copy', paths: selPaths() }; FS.sel.clear(); drawFiles(); toast('Copied ' + FS.clip.paths.length + '. Open a folder and Paste.'); return; }
    if (t.closest('[data-move]')) { FS.clip = { mode: 'move', paths: selPaths() }; FS.sel.clear(); drawFiles(); toast('Ready to move ' + FS.clip.paths.length + '. Open a folder and Paste.'); return; }
    if (t.closest('[data-clipclear]')) { FS.clip = null; drawFiles(); return; }
    if (t.closest('[data-paste]')) {
      if (!FS.clip) return; const c = FS.clip; const dst = FS.path;
      startJob(c.mode === 'move' ? 'Moving' : 'Copying', id => (c.mode === 'move' ? NAT.fsMove : NAT.fsCopy).call(NAT, id, JSON.stringify(c.paths), dst), () => { if (c.mode === 'move') FS.clip = null; toast((c.mode === 'move' ? 'Moved' : 'Copied') + ' into this folder'); openDir(dst); });
      return;
    }
    if (t.closest('[data-trashsel]')) { const ps = selPaths(); if (!await askBox('Move ' + ps.length + ' item(s) to Trash?', 'You can restore them from Trash.', false, '', 'Move to Trash')) return; startJob('Moving to Trash', id => NAT.fsTrash(id, JSON.stringify(ps)), () => openDir(FS.path)); return; }
    if (t.closest('[data-mkdir]')) { const nm = await askBox('New folder', 'Name the new folder in ' + FS.path.split('/').pop() + '.', true, 'Folder name', 'Create'); if (!nm) return; const r = String(NAT.fsMkdir(FS.path, nm)); if (r.indexOf('ok') === 0) openDir(FS.path); else { Log.error('files', r); toast(r.replace(/^error:\s*/, '')); } return; }
    if (t.closest('[data-cancel]')) { if (RR.lastJob) NAT.fsCancel(RR.lastJob); return; }
    if ((b = t.closest('[data-restore]'))) { const it = FS.trashList[+b.dataset.restore]; startJob('Restoring', id => NAT.fsRestore(id, it.path), () => { toast('Restored'); drawTrash(); }); return; }
    if ((b = t.closest('[data-purge]'))) { const it = FS.trashList[+b.dataset.purge]; if (await askBox('Delete ' + it.name + ' for good?', 'This cannot be undone.', false, '', 'Delete')) startJob('Deleting', id => NAT.fsDelete(id, JSON.stringify([it.path])), drawTrash); return; }
    if (t.closest('[data-empty]')) { if (await askBox('Empty the trash?', 'Everything in Trash is deleted for good.', false, '', 'Empty')) startJob('Deleting', id => NAT.fsDelete(id, JSON.stringify(FS.trashList.map(x => x.path))), drawTrash); }
  });

  /* ================= Diagnostics and log ================= */
  function diagText() {
    const a = jparse(nat('appInfo'), {}); const sp = V.raw.speech || {};
    let t = 'Reading Room ' + (a.version || '3.0.0') + ' diagnostics\n' + (a.device || '') + ' | ' + (a.soc || '') + ' | Android ' + (a.android || '') + ' (SDK ' + (a.sdk || '') + ')\n' +
      'story: ' + (RR.S.story.title || '(untitled)') + ' | ' + RR.P.words + ' words | ' + RR.P.quotes.length + ' quotes | ' + RR.S.story.cast.length + ' characters\n' +
      'engines: ' + V.engines.map(e => e.id + '=' + (V.status[e.id].ok ? V.status[e.id].count + ' ready' : 'needs attention: ' + V.status[e.id].note)).join(' | ') + '\n' +
      'last voice error: ' + (RR.Speech.lastError || 'none') + '\n' + 'model selected: ' + (SET().modelName || 'none') + ' | last model message: ' + (window.__lastModelErr || 'none') + '\n';
    if (NAT) t += '\n' + String(NAT.diag());
    t += '\n--- log ---\n' + Log.text();
    return t;
  }
  function drawDiag() {
    const lines = Log.text().split('\n').slice(-300);
    box().innerHTML = back() + '<div class="card"><h2>Diagnostics and log</h2><p class="sub">Every error in the app lands in this log. A copy is saved to Scriptorium/readingroom/logs/' + esc(Log.file) + ' and to Downloads when you tap Save.</p>' +
      '<div class="btns"><button class="btn gold grow" data-copylog="1">Copy log</button><button class="btn grow" data-copydiag="1">Copy log + diagnostics</button></div><div class="btns" style="margin-top:.5rem"><button class="btn grow" data-savelog="1">Save log file</button><button class="btn grow" data-clearlog="1">Clear</button></div></div>' +
      '<div class="card"><h3>Test the voice engines</h3><div class="btns">' + V.engines.map(e => '<button class="btn sm grow" data-test="' + e.id + '">' + e.label + '</button>').join('') + '</div></div>' +
      '<div class="card"><h3>Recent entries (' + Log.count() + ')</h3><div class="logbox">' + lines.map(l => '<div class="' + (/ ERROR /.test(l) ? 'e' : / WARN /.test(l) ? 'w' : '') + '">' + esc(l) + '</div>').join('') + '</div></div>';
  }
  screen('diag', drawDiag);
  box().addEventListener('click', async e => {
    if (RR.view !== 'diag') return; const t = e.target;
    if (t.closest('[data-copylog]')) { toast(await copyText(Log.text()) ? 'Log copied' : 'Copy failed'); return; }
    if (t.closest('[data-copydiag]')) { toast(await copyText(diagText()) ? 'Log and diagnostics copied' : 'Copy failed'); return; }
    if (t.closest('[data-savelog]')) { Log.flush(); saveText(Log.file, diagText(), 'readingroom/logs'); return; }
    if (t.closest('[data-clearlog]')) { Log.clear(); drawDiag(); return; }
    const b = t.closest('[data-test]'); if (b) { testVoice(b.dataset.test); setTimeout(drawDiag, 1500); }
  });

  /* ================= About ================= */
  screen('about', () => {
    const a = jparse(nat('appInfo'), {});
    box().innerHTML = back() + '<div class="card"><h2>Reading Room 3.0</h2><p class="sub">FeistTech · Scriptorium suite</p><dl class="kv"><dt>Version</dt><dd>' + esc(a.version || '3.0.0') + '</dd><dt>Package</dt><dd>' + esc(a.package || 'com.feisttech.readingroom') + '</dd><dt>Device</dt><dd>' + esc((a.device || '') + ' · Android ' + (a.android || '')) + '</dd><dt>Shared folder</dt><dd>' + esc(a.shared || '') + '</dd><dt>Private storage</dt><dd>' + esc(a.dataDir || '') + '</dd><dt>Local voice engine</dt><dd>' + (a.localEngineBuilt ? 'included' : 'not included in this build') + '</dd></dl>' +
      '<div class="btns" style="margin-top:.75rem"><button class="btn grow" data-go="files" data-arg="private">Open private storage</button><button class="btn grow" data-go="files" data-arg="shared">Open Scriptorium</button></div></div>' +
      '<div class="card"><h3>Where things live</h3><p class="help">Stories: Scriptorium/readingroom/library<br>Exports and audio: Scriptorium/readingroom<br>Voice lists: Scriptorium/readingroom/voices<br>Logs: Scriptorium/readingroom/logs<br>Models: Scriptorium/ai-models/{llm, piper, kokoro, espeak-ng-data}</p></div>';
  });
})(window.RR);
