/* Reading Room 3.0 — speech layer, player and karaoke timing.
   Every line is spoken by the engine named in the voice id. A voice that fails falls back to a Google voice so the reading continues. */
'use strict';
(function (RR) {
  const { $, nat, toast, jparse } = RR; const NAT = RR.NAT; const V = RR.Voices; const Log = RR.Log;
  const PITCH = { low: 0.85, mid: 1, high: 1.15 };
  const RATES = [0.75, 1, 1.25, 1.5, 1.75, 2];
  const hooks = { activate() { }, clearHi() { }, setWord() { }, dock() { }, scrollTop() { } };

  const Speech = {
    n: 0, active: null, cbs: {}, lastError: '',
    /* cb receives {ev:'start'|'range'|'done'|'error', a, b, dur, msg} */
    speak(text, voiceId, rate, pitch, cb) {
      const id = 'u' + (++Speech.n); Speech.cbs = {}; Speech.cbs[id] = cb; Speech.active = id;
      const p = V.parseId(voiceId);
      if (NAT) { try { NAT.speak(id, p.engine, p.key, text, rate || 1, pitch || 1); } catch (e) { Log.error('speech', e); setTimeout(() => cb({ ev: 'error', msg: String(e) }), 0); } return id; }
      if (!window.speechSynthesis) { setTimeout(() => cb({ ev: 'error' }), 0); return id; }
      const u = new SpeechSynthesisUtterance(text); u.rate = rate || 1; u.pitch = pitch || 1;
      const vv = speechSynthesis.getVoices().find(x => x.name === p.key); if (vv) u.voice = vv;
      u.onstart = () => cb({ ev: 'start' }); u.onboundary = e => cb({ ev: 'range', a: e.charIndex });
      u.onend = () => { if (Speech.active === id) cb({ ev: 'done' }); };
      u.onerror = e => { if (Speech.active === id && e.error !== 'interrupted' && e.error !== 'canceled') cb({ ev: 'error' }); };
      speechSynthesis.speak(u); return id;
    },
    prefetch(text, voiceId, rate, pitch) {
      const p = V.parseId(voiceId); if (!NAT || p.engine === 'google') return;
      try { NAT.prefetch(p.engine, p.key, text, rate || 1, pitch || 1); } catch (e) { }
    },
    stop() { Speech.active = null; Speech.cbs = {}; if (NAT) { try { NAT.stopSpeak(); } catch (e) { } } else if (window.speechSynthesis) speechSynthesis.cancel(); },
    /* Writes one line to Scriptorium/readingroom/<folder>/<fname> and resolves when the file exists. */
    synth(text, voiceId, rate, pitch, folder, fname) {
      return new Promise((res, rej) => {
        const id = 'x' + (++Speech.n); Speech.cbs = {}; Speech.cbs[id] = e => { if (e.ev === 'done') res(); else if (e.ev === 'error') rej(new Error(e.msg || 'The voice could not save this line.')); }; Speech.active = id;
        const p = V.parseId(voiceId);
        try { NAT.synthFile(id, p.engine, p.key, text, rate || 1, pitch || 1, folder, fname); } catch (e) { rej(e); }
      });
    },
    /* A Google voice to use when the chosen one cannot speak. */
    fallbackFor(gender) { const v = V.pick(gender, ['google']); return v ? v.id : ''; }
  };
  RR.Speech = Speech;

  function pitchOf(c) { if (c && c.pitch && PITCH[c.pitch]) return PITCH[c.pitch]; if (c && c.gender === 'F') return 1.08; if (c && c.gender === 'M') return 0.92; return 1; }
  /* The voice for a sentence unit: who speaks it, which voice id, how it should be labelled. */
  function voiceFor(u) {
    const st = RR.S.story; let c = null, name = 'Narrator';
    if (u && u.q >= 0) { const r = RR.R[u.q]; if (r && r.c) { c = r.c; name = c.name; } }
    const id = V.norm(c ? c.voice : st.narrVoice);
    const v = V.get(id);
    return { name: name, id: id, pitch: c ? pitchOf(c) : 1, gender: c ? c.gender : '?', label: v ? V.label(v) : 'Default voice' };
  }
  RR.voiceFor = voiceFor; RR.pitchOf = pitchOf;

  const Player = RR.Player = { playing: false, i: 0, tk: 0, t0: 0, gotRange: false, est: null, dog: null, estT: null, errs: 0, hooks: hooks, RATES: RATES, dur: 0 };
  const clamp = i => Math.max(0, Math.min(RR.U.length - 1, i));
  function stopTimers() { clearInterval(Player.est); clearTimeout(Player.dog); clearTimeout(Player.estT); Player.est = Player.dog = Player.estT = null; }
  function prefetchNext() {
    const n = RR.U[Player.i + 1]; if (!n) return; const v = voiceFor(n);
    Speech.prefetch(n.text, v.id, RR.S.set.rate || 1, v.pitch);
  }
  function speakCurrent(fallbackId) {
    const tk = Player.tk, u = RR.U[Player.i];
    if (!u) { Player.stop(); return; }
    hooks.activate(Player.i, true); hooks.dock();
    const v = voiceFor(u), rate = RR.S.set.rate || 1; const useId = fallbackId || v.id;
    Player.gotRange = false; Player.dur = 0; stopTimers();
    const cps = 14 * rate; const online = V.parseId(useId).engine !== 'google';
    Player.dog = setTimeout(() => { if (tk === Player.tk) { Log.warn('player', 'Line ' + (Player.i + 1) + ' took too long (' + useId + '). Moving on.'); advance(); } }, (u.text.length / cps) * 2000 + (online ? 25000 : 6000));
    prefetchNext();
    Speech.speak(u.text, useId, rate, v.pitch, e => {
      if (tk !== Player.tk) return;
      if (e.ev === 'start') {
        Player.t0 = Date.now(); Player.dur = e.dur || 0;
        Player.estT = setTimeout(() => {
          if (tk !== Player.tk || Player.gotRange) return;
          Player.est = setInterval(() => {
            if (tk !== Player.tk || Player.gotRange) { clearInterval(Player.est); return; }
            const el = Date.now() - Player.t0;
            hooks.setWord(Player.dur > 0 ? Math.floor(u.text.length * Math.min(0.98, el / Player.dur)) : Math.floor(el / 1000 * cps));
          }, 90);
        }, 450);
      } else if (e.ev === 'range') { Player.gotRange = true; hooks.setWord(e.a || 0); }
      else if (e.ev === 'done') { Player.errs = 0; advance(); }
      else if (e.ev === 'error') {
        const msg = e.msg || ('code ' + e.a); Speech.lastError = useId + ': ' + msg;
        Log.error('speech', 'Line ' + (Player.i + 1) + ' voice ' + useId + ' failed: ' + msg);
        const eng = V.parseId(useId).engine;
        if (eng !== 'google' && !fallbackId && RR.S.set.edgeFallback !== false) {
          const fb = Speech.fallbackFor(v.gender);
          if (fb) { toast('That voice did not answer. Using a Google voice for this line.'); Log.info('speech', 'Fallback to ' + fb); Player.tk++; speakCurrent(fb); return; }
        }
        Player.errs++; if (Player.errs >= 3) { toast('The voice engine did not respond. Check the voice in Cast.'); Player.stop(); } else advance();
      }
    });
  }
  function advance() {
    stopTimers();
    if (RR.AB && RR.AB.on && RR.AB.a != null && RR.AB.b != null && RR.AB.b >= RR.AB.a && Player.i >= RR.AB.b) {
      Player.i = RR.AB.a; RR.S.story.pos = Player.i; Player.tk++; speakCurrent(); return;
    }
    Player.i++; RR.S.story.pos = Player.i; RR.save();
    if (Player.i >= RR.U.length) { Player.i = 0; RR.S.story.pos = 0; Player.stop(true); return; }
    Player.tk++; speakCurrent();
  }
  Player.playFrom = function (i) {
    if (!RR.U.length) { toast('Add a story first.'); return; }
    Player.i = clamp(i); RR.S.story.pos = Player.i; Player.playing = true; Player.tk++; Speech.stop(); stopTimers(); hooks.dock(); RR.keepAlive(true); speakCurrent();
  };
  Player.stop = function (done) {
    Player.playing = false; Player.tk++; stopTimers(); Speech.stop(); RR.keepAlive(false);
    if (done) hooks.clearHi(); hooks.dock();
  };
  Player.pause = function () { Player.playing = false; Player.tk++; stopTimers(); Speech.stop(); RR.S.story.pos = Player.i; RR.save(); RR.keepAlive(false); hooks.dock(); };
  Player.toggle = function () { if (Player.playing) Player.pause(); else Player.playFrom(Player.i); };
  Player.step = function (d) {
    const i = clamp(Player.i + d);
    if (Player.playing) Player.playFrom(i); else { Player.i = i; RR.S.story.pos = i; hooks.activate(i, true); hooks.dock(); RR.save(); }
  };
  Player.seek = function (i) { i = clamp(i); if (Player.playing) Player.playFrom(i); else { Player.i = i; RR.S.story.pos = i; hooks.activate(i, true); hooks.dock(); RR.save(); } };
  Player.cycleRate = function () { const k = RATES.indexOf(RR.S.set.rate || 1); RR.S.set.rate = RATES[(k + 1) % RATES.length]; RR.save(); hooks.dock(); if (Player.playing) Player.playFrom(Player.i); };

  /* Voice preview on a cast card or the narrator. */
  RR.previewVoice = function (name, voiceId, pitch) {
    if (Player.playing) Player.pause();
    if (!voiceId) { toast('Choose a voice first.'); return; }
    const v = V.get(voiceId);
    if (v && !v.ready) { toast(v.note || 'That voice is not ready yet.'); return; }
    const eng = V.parseId(voiceId).engine;
    if (eng === 'piper' || eng === 'kokoro') toast('Preparing the voice. The first time takes a few seconds.');
    Speech.speak('This is how ' + name + ' sounds.', voiceId, RR.S.set.rate || 1, pitch || 1, e => {
      if (e.ev === 'error') { Log.error('preview', voiceId + ': ' + (e.msg || e.a)); toast('Could not play that voice. ' + (e.msg || '')); }
    });
  };

  /* Events from the Kotlin side. */
  const listeners = [];
  RR.onNative = fn => listeners.push(fn);
  window.__native = {
    emit(raw) {
      let m; try { m = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (e) { return; }
      if (m.type === 'tts') {
        if (m.ev === 'ready') { listeners.forEach(f => f(m)); return; }
        if (m.id && m.id === Speech.active) { const cb = Speech.cbs[m.id]; if (cb) cb({ ev: m.ev, a: m.a, b: m.b, dur: m.dur, msg: m.msg }); }
        return;
      }
      listeners.forEach(f => { try { f(m); } catch (e) { Log.error('event', e); } });
    }
  };
})(window.RR);
