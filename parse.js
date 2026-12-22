// BBC 페이지에서 통째로 복사한 글을 대본과 단어로 나눈다.
function parseScript(raw) {
  const L = raw.replace(/\r/g, '').replace(/[\u00a0\u200b]/g, ' ').split('\n').map(s => s.trim()).filter(Boolean);
  const isHead = (s, w) => new RegExp('^(' + w + ')\\s*:?$', 'i').test(s);
  const END = /^(next|downloads?|latest .*|more|related.*|share( this)?.*|end of section.*|session .*|learn more.*|follow us.*|try (our|a|the) .*|6 minute english|back to top|help|terms of use|about the bbc|© ?.*|copyright.*)$/i;
  const cut = (from, stop) => {
    const out = [];
    for (const s of L.slice(from)) { if (END.test(s) || isHead(s, stop)) break; out.push(s); }
    return out;
  };
  const find = w => L.findLastIndex ? L.findLastIndex(s => isHead(s, w)) : L.map(s => isHead(s, w)).lastIndexOf(true);
  const t = find('transcript'), v = find('vocabulary');
  let body = t >= 0 ? cut(t + 1, 'vocabulary') : v >= 0 ? L.slice(0, v) : L;
  body = body.filter(s => !/not a word[- ]for[- ]word transcript/i.test(s));

  const name = s => s.length < 60 && /^[A-Z]/.test(s) && !/[.?!…"'”’:;,]$/.test(s) && s.split(' ').length < 9;
  const turns = [];
  body.forEach((s, i) => {
    const m = s.match(/^([A-Z][\w.'’ -]{0,40}):\s+(.+)$/);
    if (m) turns.push({ who: m[1], text: m[2] });
    else if (name(s) && i + 1 < body.length && !name(body[i + 1])) turns.push({ who: s, text: '' });
    else if (turns.length) turns[turns.length - 1].text += ' ' + s;
    else turns.push({ who: '', text: s });
  });
  const out = turns.map(x => ({ who: x.who, s: sentences(x.text.trim()) })).filter(x => x.s.length);

  const words = [];
  if (v >= 0) {
    const w = cut(v + 1, 'transcript');
    for (let i = 0; i + 1 < w.length; i += 2) words.push([w[i], w[i + 1]]);
  }
  return { turns: out, words };
}
function sentences(t) {
  return t.replace(/\b(Dr|Mr|Mrs|Ms|Prof|St|vs)\. /g, '$1.\u0001')
    .split(/(?<=[.?!…]["'”’)]?)\s+(?=["'“‘(]?[A-Z0-9])/).map(s => s.replace(/\u0001/g, ' ').trim()).filter(Boolean);
}
// 문장 길이로 시작 시각을 추정하고, 사용자가 맞춘 지점(marks)이 있으면 그 사이를 다시 배분한다.
function timings(sents, dur, marks) {
  const pos = [0];
  sents.forEach(s => pos.push(pos[pos.length - 1] + s.length + 8));
  const pts = Object.entries(marks || {}).map(([i, t]) => [pos[i], t]).filter(p => p[0] !== undefined).sort((a, b) => a[0] - b[0]);
  if (!pts.length || pts[0][0] > 0) pts.unshift([0, 0]);
  pts.push([pos[sents.length], Math.max(dur, pts[pts.length - 1][1])]);
  return sents.map((_, i) => {
    let k = 0;
    while (k < pts.length - 2 && pts[k + 1][0] <= pos[i]) k++;
    const [a, ta] = pts[k], [b, tb] = pts[k + 1];
    return ta + (tb - ta) * (b === a ? 0 : (pos[i] - a) / (b - a));
  });
}
if (typeof module !== 'undefined') module.exports = { parseScript, timings };
