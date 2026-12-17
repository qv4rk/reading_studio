/* Reading Room 3.0 — one log for the whole app. Every error lands here, the Copy log button reads it, and a copy is saved
   to Scriptorium/readingroom/logs/ when the phone allows file access. */
'use strict';
window.RR = window.RR || {};
(function (RR) {
  const lines = []; const MAX = 3000; const started = new Date();
  const stamp = d => d.toISOString().replace('T', ' ').replace(/\..*/, '');
  const fname = 'readingroom-' + started.toISOString().slice(0, 10) + '.log';
  let flushT = null;
  function flush() {
    flushT = null;
    try {
      if (RR.NAT && RR.NAT.hasAllFiles && RR.NAT.hasAllFiles()) RR.NAT.writeShared('readingroom/logs/' + fname, lines.join('\n') + '\n');
    } catch (e) { }
  }
  function add(level, tag, msg) {
    const line = stamp(new Date()) + ' ' + level + ' [' + tag + '] ' + String(msg == null ? '' : msg).replace(/\s+$/, '');
    lines.push(line); if (lines.length > MAX) lines.splice(0, lines.length - MAX);
    try { (level === 'ERROR' ? console.error : console.log)(line); } catch (e) { }
    if (!flushT) flushT = setTimeout(flush, 4000);
    return line;
  }
  RR.Log = {
    info: (t, m) => add('INFO', t, m), warn: (t, m) => add('WARN', t, m),
    error: (t, m) => { const e = m && m.stack ? m.stack : (m && m.message) || m; return add('ERROR', t, e); },
    text() { return lines.join('\n') + '\n'; }, count: () => lines.length, file: fname, flush: flush,
    clear() { lines.length = 0; add('INFO', 'log', 'Log cleared.'); }
  };
  window.addEventListener('error', e => RR.Log.error('js', (e.message || 'error') + ' at ' + (e.filename || '').split('/').pop() + ':' + (e.lineno || 0)));
  window.addEventListener('unhandledrejection', e => RR.Log.error('promise', e.reason && (e.reason.stack || e.reason.message) || e.reason));
  add('INFO', 'app', 'Reading Room 3.0.0 started.');
})(window.RR);
