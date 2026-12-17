/* Reading Room 3.1 add-ons: per-book bookmarks, A-B Repeat, Markdown AI interaction log. */
'use strict';
(function (RR) {
  if (!RR || !RR.S) return;
  const { toast } = RR;
  const st = () => RR.S.story;
  st().bookmarks = st().bookmarks || [];
  RR.AB = { a: null, b: null, on: false };

  RR.addBookmark = function (label) {
    const s = st(); s.bookmarks = s.bookmarks || [];
    const idx = RR.Player ? RR.Player.i : 0;
    const snip = (RR.U && RR.U[idx]) ? RR.U[idx].text.slice(0, 60) : '';
    s.bookmarks.push({ id: 'bm' + Date.now().toString(36), label: label || ('Slot ' + (s.bookmarks.length + 1)), pos: idx, snippet: snip, ts: Date.now() });
    RR.save && RR.save();
    toast && toast('Bookmark saved at line ' + (idx + 1));
  };

  RR.logAiMarkdown = function (batchLabel, promptText, rawReply) {
    const name = ((st().title || 'story').replace(/[^\w-]+/g, '_').slice(0, 32) || 'story') + '_ai_log.md';
    const entry = '\n## ' + batchLabel + ' · ' + new Date().toISOString() + '\n\n' +
      '**Prompt:**\n```text\n' + String(promptText || '') + '\n```\n\n' +
      '**Raw Response:**\n```text\n' + String(rawReply || '') + '\n```\n';
    try {
      if (RR.NAT && RR.NAT.hasAllFiles && RR.NAT.hasAllFiles()) {
        const cur = String(RR.NAT.readTextFile('/storage/emulated/0/Scriptorium/readingroom/logs/' + name) || '');
        const base = cur.indexOf('ERR:') === 0 ? '# AI Interaction Log\n' : cur;
        RR.NAT.writeShared('readingroom/logs/' + name, base + entry);
      }
    } catch (e) {}
  };
})(window.RR);
