/* Reading Room 3.0 — start-up. */
'use strict';
(function (RR) {
  const { $, toast, nat } = RR; const NAT = RR.NAT, Log = RR.Log, V = RR.Voices;
  try {
    V.load(); RR.assignHues(); RR.reparse(); RR.autoVoices();
    RR.Player.i = Math.max(0, Math.min(RR.U.length - 1, RR.S.story.pos || 0));
    RR.S.set.mode = RR.S.set.mode === 'queue' ? 'queue' : 'flow';
    RR.syncStoryBox(); RR.renderAll();
    if (NAT) {
      try { if (!NAT.hasAllFiles() && !RR.S.set.askedFiles) { RR.S.set.askedFiles = true; RR.save(); setTimeout(() => NAT.askAllFiles(), 1500); } else { NAT.ensureFolders(); } } catch (e) { Log.error('boot', e); }
    }
    RR.refreshMemChip(); setInterval(() => { if (!document.hidden) RR.refreshMemChip(); }, 6000);
    window.addEventListener('online', () => { V.refreshStatus(); }); window.addEventListener('offline', () => { V.refreshStatus(); });
    if (RR.S.story.text && RR.P.quotes.length && RR.S.story.cast.length) RR.go('read');
    Log.info('boot', 'Ready. Engines: ' + V.engines.map(e => e.id + '=' + V.byEngine[e.id].length).join(', '));
  } catch (e) { Log.error('boot', e); toast('Start-up problem: ' + (e && e.message || e)); }
  window.__rr = RR;
})(window.RR);
