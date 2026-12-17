/* Reading Room 3.0 — shared helpers. Plain scripts, one global: RR. */
'use strict';
window.RR = window.RR || {};
(function (RR) {
  RR.NAT = window.Native || null;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.prototype.slice.call((r || document).querySelectorAll(s));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const nf = n => Number(n || 0).toLocaleString('en-US');
  const clone = o => JSON.parse(JSON.stringify(o));
  function hash(s) { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); }
  let toastT;
  function toast(m, ms) { const t = $('#toast'); if (!t) return; t.textContent = m; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), ms || 2800); }
  function fmtBytes(b) { b = Number(b || 0); if (b >= 1073741824) return (b / 1073741824).toFixed(1) + ' GB'; if (b >= 1048576) return Math.round(b / 1048576) + ' MB'; if (b >= 1024) return Math.round(b / 1024) + ' KB'; return b + ' B'; }
  function fmtMb(mb) { mb = Number(mb || 0); return mb >= 1024 ? (mb / 1024).toFixed(1) + ' GB' : Math.round(mb) + ' MB'; }
  function jparse(s, d) { try { const v = JSON.parse(s); return v == null ? d : v; } catch (e) { return d; } }
  function nat(fn, ...a) { try { return RR.NAT ? RR.NAT[fn](...a) : null; } catch (e) { return null; } }
  function copyText(t) {
    if (RR.NAT) { try { RR.NAT.copy(t); return Promise.resolve(true); } catch (e) { return Promise.resolve(false); } }
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(t).then(() => true, () => fallbackCopy(t));
    return Promise.resolve(fallbackCopy(t));
  }
  function fallbackCopy(t) { const ta = document.createElement('textarea'); ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); let ok = false; try { ok = document.execCommand('copy'); } catch (e) { } ta.remove(); return ok; }
  function saveText(name, text, sub) {
    if (RR.NAT) {
      const r = String(RR.NAT.saveFile(name, text)); let extra = '';
      try {
        if (RR.NAT.hasAllFiles()) {
          const tt = (RR.S && RR.S.story.title || 'story').replace(/[^\w\- ]+/g, '').trim().slice(0, 40) || 'story';
          const w = String(RR.NAT.writeShared((sub || 'readingroom/exports') + '/' + tt + '__' + name, text));
          if (w.indexOf('ok') === 0) extra = ' and Scriptorium/' + (sub || 'readingroom/exports');
        }
      } catch (e) { }
      if (r.indexOf('ok') === 0) toast('Saved to Downloads' + extra); else toast('Could not save. ' + r.replace(/^error:\s*/, ''));
      return;
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' })); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); toast('Saved');
  }
  function keepAlive(on) { nat('keepAlive', !!on); }
  /* A small modal with a text input or a yes/no question. */
  function askBox(title, msg, withInput, ph, okLabel) {
    return new Promise(res => {
      const d = $('#ask'), inp = $('#ask-in'); $('#ask-t').textContent = title; $('#ask-m').textContent = msg || '';
      inp.hidden = !withInput; inp.value = ''; inp.placeholder = ph || ''; $('#ask-ok').textContent = okLabel || 'OK';
      const done = v => { d.close(); $('#ask-ok').onclick = $('#ask-no').onclick = null; res(v); };
      $('#ask-ok').onclick = () => done(withInput ? inp.value.trim() : true);
      $('#ask-no').onclick = () => done(withInput ? null : false);
      d.showModal(); if (withInput) inp.focus();
    });
  }
  /* A bottom sheet that shows HTML and returns its element. */
  function sheet(html, cls) {
    const d = $('#sheet'); $('#sheet-body').innerHTML = html; d.className = 'sheet ' + (cls || ''); if (!d.open) d.showModal(); return $('#sheet-body');
  }
  function closeSheet() { const d = $('#sheet'); if (d.open) d.close(); }
  const IC = {
    play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5 9-10"/></svg>',
    brain: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 6 1V5a2 2 0 0 0-3-1zM15 4a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-6 1"/></svg>',
    chip: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="7" width="10" height="10" rx="2"/><path d="M10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4"/></svg>',
    addp: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="10" cy="8" r="3.5"/><path d="M3 20c0-3.5 3-6 7-6M18 8v6M15 11h6"/></svg>',
    gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6 6 6"/></svg>',
    folder: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
    file: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h8l5 5v13H6z"/><path d="M14 3v5h5"/></svg>',
    star: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/></svg>',
    dots: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/></svg>'
  };
  Object.assign(RR, { $, $$, esc, reEsc, nf, clone, hash, toast, fmtBytes, fmtMb, jparse, nat, copyText, saveText, keepAlive, askBox, sheet, closeSheet, IC });
})(window.RR);
