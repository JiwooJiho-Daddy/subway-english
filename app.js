const FEED = 'https://podcasts.files.bbci.co.uk/p02pc9tn.rss';
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
const mmss = t => Math.floor((t || 0) / 60) + ':' + String(Math.floor((t || 0) % 60)).padStart(2, '0');

let eps = load('eps', []), prog = load('prog', {}), set = load('set', { rate: 1, last: null, big: false });
let ep = null, view = 'list', tab = 'script', data = null, sents = [], times = [], active = -1;
let q = '', loopAt = -1, syncing = false, follow = true, feedErr = '', wake = null;
const au = $('#audio');

function parseFeed(xml) {
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  return [...doc.querySelectorAll('item')].map(it => {
    const g = n => it.getElementsByTagName(n)[0]?.textContent || '';
    const link = g('description').match(/https?:\/\/www\.bbc\.co\.uk\/learningenglish\/[^"<\s]*\/ep-\d+/);
    return {
      id: g('guid').split(':').pop(), title: g('title'), date: Date.parse(g('pubDate')), dur: +g('itunes:duration') || 0,
      sub: g('itunes:subtitle'), page: link ? link[0].replace('http:', 'https:') : '',
      url: (it.querySelector('enclosure')?.getAttribute('url') || '').replace('http:', 'https:').replace('/proto/http/', '/proto/https/')
    };
  }).filter(e => e.id && e.url);
}
async function refresh() {
  try {
    const r = await fetch(FEED);
    if (!r.ok) throw 0;
    const n = parseFeed(await r.text());
    if (!n.length) throw 0;
    const ids = new Set(n.map(e => e.id));
    eps = n.concat(eps.filter(e => !ids.has(e.id)));
    save('eps', eps); feedErr = '';
  } catch { feedErr = eps.length ? '새 목록을 못 받아 저장된 목록을 보여드립니다.' : '목록을 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.'; }
  if (view === 'list') drawList();
}
const day = d => new Date(d).toLocaleDateString('ko-KR', { year: 'numeric', month: 'short', day: 'numeric' });
const hasScript = id => !!load('s:' + id, null)?.turns?.length;

function go(v, id) { const h = v === 'ep' ? '#' + id : v === 'words' ? '#words' : '#'; if (location.hash === h || (h === '#' && !location.hash)) route(); else location.hash = h; }
function route() {
  const h = location.hash.slice(1), e = eps.find(x => x.id === h);
  scrollTo(0, 0);
  if (e) { open(e); } else if (h === 'words') { view = 'words'; drawWords(); } else { view = 'list'; drawHome(); }
}
function head(html) { $('#top').innerHTML = html; document.documentElement.style.setProperty('--h', $('#top').offsetHeight + 'px'); }

function drawHome() {
  head(`<div class="row top"><h1>지하철 영어</h1><button id="toWords">단어장</button></div>`);
  $('#toWords').onclick = () => go('words');
  const last = eps.find(e => e.id === set.last);
  $('#main').innerHTML = `${last ? `<p><button class="main" id="cont" style="width:100%">이어 듣기: ${esc(last.title)}</button></p>` : ''}
    <input type="search" id="q" placeholder="에피소드 검색 (영어)" aria-label="에피소드 검색" value="${esc(q)}"><p id="err" class="dim" role="status"></p><ul class="eps" id="eps"></ul>`;
  if (last) $('#cont').onclick = () => go('ep', last.id);
  $('#q').oninput = e => { q = e.target.value; drawList(); };
  drawList();
}
function drawList() {
  if (!$('#eps')) return;
  $('#err').textContent = feedErr || (eps.length ? '' : '목록을 불러오는 중입니다…');
  const list = eps.filter(e => (e.title + ' ' + e.sub).toLowerCase().includes(q.trim().toLowerCase()));
  $('#eps').innerHTML = list.map(e => {
    const p = prog[e.id] || {};
    return `<li class="${p.done ? 'done' : ''}"><button data-id="${esc(e.id)}"><b>${esc(e.title)}</b><small>${day(e.date)} · ${Math.round(e.dur / 60)}분${p.done ? ' · 완료' : p.t > 5 ? ' · ' + mmss(p.t) + '까지' : ''}${hasScript(e.id) ? ' · <span class="has">스크립트 있음</span>' : ''}</small></button></li>`;
  }).join('') || (eps.length ? '<p>검색 결과가 없습니다.</p>' : '');
  $('#eps').onclick = e => { const b = e.target.closest('[data-id]'); if (b) go('ep', b.dataset.id); };
}

function open(e) {
  view = 'ep'; tab = 'script'; syncing = false; follow = true;
  if (ep?.id !== e.id) {
    ep = e; loopAt = -1; setLoop();
    au.src = e.url;
    const t = prog[e.id]?.done ? 0 : prog[e.id]?.t || 0;
    au.onloadedmetadata = () => { if (t) au.currentTime = t; au.playbackRate = set.rate; retime(); tick(); };
    set.last = e.id; save('set', set);
    if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: e.title, artist: '6 Minute English', artwork: [{ src: 'icon.png', sizes: '512x512', type: 'image/png' }] });
    $('#msg').textContent = '';
  }
  data = load('s:' + e.id, null);
  $('#player').hidden = false; $('#now').textContent = e.title;
  drawEp();
}
// BBC 음원은 앞뒤에 광고가 붙어 목록에 적힌 길이보다 길다. 앞 광고 길이를 구한다.
const total = () => isFinite(au.duration) && au.duration || ep?.dur || 0;
const extra = () => ep?.dur ? Math.max(0, total() - ep.dur) : 0;
const fixed = () => set.ad && Math.abs(set.ad.extra - extra()) < 3;
const pre = () => fixed() ? set.ad.pre : extra() < 5 ? 0 : extra() * .59; // 맞춘 적이 없으면 실측 비율로 추정
function retime() {
  sents = data ? data.turns.flatMap(t => t.s) : [];
  const p = pre();
  times = timings(sents, ep?.dur || 360, data?.marks).map(t => t + p); // marks는 방송 시작 기준 초
  active = -1;
}
function drawEp() {
  retime();
  head(`<div class="row"><button id="home">‹ 목록</button></div><h1 class="ep">${esc(ep.title)}</h1>`);
  $('#home').onclick = () => go('list');
  const T = [['script', '스크립트'], ['words', '단어'], ['video', '영상']];
  $('#main').innerHTML = `${data?.yt ? `<iframe class="video" id="yt" src="https://www.youtube.com/embed/${esc(data.yt)}?playsinline=1" allow="encrypted-media; fullscreen; picture-in-picture" allowfullscreen referrerpolicy="strict-origin-when-cross-origin" title="영상"></iframe>` : ''}
    <div class="tabs">${T.map(([k, n]) => `<button data-t="${k}">${n}</button>`).join('')}</div><div id="pane"></div>`;
  document.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { tab = b.dataset.t; pane(); });
  pane();
}
function pane() {
  document.querySelectorAll('[data-t]').forEach(b => b.setAttribute('aria-pressed', b.dataset.t === tab));
  ({ script: paneScript, words: paneWords, video: paneVideo })[tab]();
}
const bbc = () => ep.page || 'https://www.bbc.co.uk/learningenglish/english/features/6-minute-english';

function paneScript(edit) {
  const P = $('#pane');
  if (!data?.turns.length || edit === true) {
    P.innerHTML = `<p class="tip">처음 한 번만 붙여넣으면 이 기기에 저장됩니다. 음원은 계속 재생되니 듣기부터 하셔도 됩니다.</p>
      <ol class="steps"><li><a class="btn main" href="${esc(bbc())}" target="_blank" rel="noopener">BBC 페이지 열기</a>${ep.page ? '' : `<br><small>직접 링크가 없는 편입니다. BBC 페이지에서 “${esc(ep.title)}”을 찾아주세요.</small>`}</li>
      <li>본문을 길게 눌러 <b>전체 선택 → 복사</b>합니다. 메뉴 글자가 섞여도 앱이 대본과 단어만 골라냅니다.</li>
      <li>돌아와서 아래에 붙여넣습니다.<textarea id="raw" aria-label="스크립트 붙여넣기" placeholder="여기에 붙여넣기"></textarea>
      <div class="row"><button id="clip">클립보드에서 가져오기</button><button class="main" id="ok">저장</button>${data?.turns.length ? '<button id="no">취소</button>' : ''}</div><p id="perr" role="alert"></p></li></ol>`;
    if (!navigator.clipboard?.readText) $('#clip').hidden = true;
    $('#clip').onclick = async () => { try { $('#raw').value = await navigator.clipboard.readText(); } catch { $('#perr').textContent = '자동으로 가져오지 못했습니다. 입력칸을 길게 눌러 붙여넣어 주세요.'; } };
    $('#ok').onclick = () => {
      const r = parseScript($('#raw').value);
      if (r.turns.flatMap(t => t.s).length < 5) { $('#perr').textContent = '대본을 찾지 못했습니다. TRANSCRIPT 부분까지 복사됐는지 확인해 주세요.'; return; }
      const next = { ...r, marks: {}, yt: data?.yt };
      if (!save('s:' + ep.id, next)) { $('#perr').textContent = '이 기기에 저장하지 못했습니다. 비공개 모드이거나 저장 공간이 부족합니다.'; return; }
      data = next; retime(); paneScript();
    };
    if ($('#no')) $('#no').onclick = () => paneScript();
    return;
  }
  let i = 0;
  P.innerHTML = `<div class="row" style="margin-bottom:12px"><button id="sync" class="${syncing ? 'on' : ''}">싱크 맞추기</button><button id="fol" class="${follow ? 'on' : ''}">자동 스크롤</button><button id="big">글자 크기</button><button id="edit">다시 붙여넣기</button></div>
    ${syncing ? '<p class="tip" role="status">재생하면서 <b>지금 들리는 문장</b>을 누르세요. 두세 군데만 맞춰도 나머지가 따라옵니다.<br>앞 광고 때문에 전체가 밀렸다면, 진행자가 말을 시작할 때 이 버튼을 누르세요.<br><button id="st" class="main">지금 방송 시작</button> <button id="clr">맞춘 지점 지우기</button></p>' : Object.keys(data.marks).length ? '' : '<p class="tip">문장을 누르면 그 부분으로 이동합니다. 문장 시각은 추정값이라, 어긋나면 ‘싱크 맞추기’를 써주세요.</p>'}
    <div class="${set.big ? 'big' : ''}" id="txt" lang="en">${data.turns.map(t => `<div class="turn">${t.who ? `<h2>${esc(t.who)}</h2>` : ''}${t.s.map(s => `<span class="s" data-i="${i++}">${esc(s)}</span>`).join(' ')}</div>`).join('')}</div>`;
  $('#sync').onclick = () => { syncing = !syncing; paneScript(); };
  $('#fol').onclick = () => { follow = !follow; paneScript(); };
  $('#big').onclick = () => { set.big = !set.big; save('set', set); paneScript(); };
  $('#edit').onclick = () => paneScript(true);
  if ($('#st')) $('#st').onclick = () => {
    const old = pre(), now = au.currentTime;
    if (now > extra() + 15) { $('#msg').textContent = '방송 시작 부분에서 눌러주세요'; return; }
    set.ad = { extra: extra(), pre: now }; save('set', set);
    for (const k in data.marks) data.marks[k] = Math.max(0, data.marks[k] + old - now);
    save('s:' + ep.id, data); retime(); paneScript(); $('#msg').textContent = '방송 시작점을 맞췄습니다';
  };
  if ($('#clr')) $('#clr').onclick = () => { data.marks = {}; save('s:' + ep.id, data); retime(); paneScript(); };
  $('#txt').onclick = e => {
    const s = e.target.closest('.s');
    if (!s || String(getSelection())) return;
    const n = +s.dataset.i;
    if (syncing) {
      const t = Math.max(0, au.currentTime - pre());
      // 순서가 뒤집히는 이전 지점은 버린다
      for (const k in data.marks) if ((+k < n && data.marks[k] >= t) || (+k > n && data.marks[k] <= t)) delete data.marks[k];
      data.marks[n] = t; save('s:' + ep.id, data); retime(); tick();
    } else { au.currentTime = times[n]; if (loopAt >= 0) loopAt = n; follow = true; $('#fol').classList.add('on'); if (au.paused) play(); tick(); }
  };
  active = -1; tick();
}
const dl = w => `<dl>${w.map(([a, b]) => `<dt lang="en">${esc(a)}</dt><dd lang="en"><span>${esc(b)}</span></dd>`).join('')}</dl>`;
function quiz(root) {
  root.querySelector('.q').onclick = e => { e.target.classList.toggle('on'); root.querySelector('.list').classList.toggle('hide'); };
  root.querySelector('.list').onclick = e => { const s = e.target.closest('dd span'); if (s && root.querySelector('.hide')) s.style.cssText = 'color:inherit;background:none'; };
}
function paneWords() {
  const P = $('#pane');
  if (!data?.words.length) { P.innerHTML = '<p>스크립트를 붙여넣을 때 VOCABULARY 부분도 함께 복사하면 여기에 단어가 정리됩니다.</p>'; return; }
  P.innerHTML = `<button class="q">뜻 가리기</button><div class="list">${dl(data.words)}</div>`; quiz(P);
}
function drawWords() {
  head(`<div class="row"><button id="home">‹ 목록</button></div><h1>단어장</h1>`);
  $('#home').onclick = () => go('list');
  const g = eps.map(e => [e, hasScript(e.id) ? load('s:' + e.id, null)?.words || [] : []]).filter(x => x[1].length);
  $('#main').innerHTML = g.length ? `<button class="q">뜻 가리기</button><div class="list">${g.map(([e, w]) => `<h2>${esc(e.title)}</h2>${dl(w)}`).join('')}</div>` : '<p>아직 단어가 없습니다. 에피소드에 스크립트를 붙여넣으면 단어가 여기에 모입니다.</p>';
  if (g.length) quiz($('#main'));
}
function paneVideo() {
  const P = $('#pane');
  P.innerHTML = `<p class="tip">영상을 연결하면 위쪽에 고정되고, 아래에서 스크립트를 볼 수 있습니다. 화면을 끄면 영상은 멈추니 그때는 음원으로 들으세요.</p>
    <p><a class="btn" target="_blank" rel="noopener" href="https://www.youtube.com/results?search_query=${encodeURIComponent('BBC 6 Minute English ' + ep.title)}">유튜브에서 이 편 찾기</a></p>
    <input type="url" id="y" placeholder="유튜브 영상 링크" aria-label="유튜브 영상 링크"><p class="row"><button class="main" id="yo">영상 연결</button>${data?.yt ? '<button id="yx">영상 빼기</button>' : ''}</p><p id="yerr" role="alert"></p>`;
  const put = v => { data = { turns: [], words: [], marks: {}, ...data, yt: v }; save('s:' + ep.id, data); drawEp(); };
  $('#yo').onclick = () => { const m = $('#y').value.match(/(?:youtu\.be\/|[?&]v=|\/embed\/|\/shorts\/|\/live\/)([\w-]{11})/); if (m) { au.pause(); put(m[1]); } else $('#yerr').textContent = '유튜브 영상 링크가 아닌 것 같습니다.'; };
  if ($('#yx')) $('#yx').onclick = () => put(undefined);
}

function play() { au.play().catch(e => { if (e.name !== 'AbortError') $('#msg').textContent = '재생하지 못했습니다'; }); }
function skip(d) { au.currentTime = Math.max(0, Math.min(total() - .1, au.currentTime + d)); tick(); }
function at(t) { let i = -1; while (i + 1 < times.length && times[i + 1] <= t + .05) i++; return i; }
function setLoop() { $('#loop').setAttribute('aria-pressed', loopAt >= 0); $('#loop').classList.toggle('on', loopAt >= 0); }
function tick() {
  const t = au.currentTime, d = total();
  if (loopAt >= 0 && times.length && !au.paused) { const end = times[loopAt + 1] ?? pre() + ep.dur; if (t >= end - .03) { au.currentTime = times[loopAt]; return; } }
  $('#seek').max = d; $('#seek').value = t; $('#cur').textContent = mmss(t); $('#dur').textContent = mmss(d);
  const n = at(t);
  if (view === 'ep' && tab === 'script' && n !== active) {
    document.querySelector('.s.now')?.classList.remove('now');
    const el = document.querySelector(`.s[data-i="${n}"]`);
    active = n;
    if (el) { el.classList.add('now'); if (follow && !syncing && !au.paused) { const y = el.getBoundingClientRect().top + scrollY - innerHeight * .38; scrollTo({ top: y, behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' }); } }
  }
}
let savedAt = 0;
function keep(f) { if (!ep || (!f && Date.now() - savedAt < 4000)) return; savedAt = Date.now(); prog[ep.id] = { ...prog[ep.id], t: au.currentTime }; if (isFinite(au.duration) && au.currentTime > pre() + ep.dur - 15) prog[ep.id].done = true; save('prog', prog); }
async function lock() { try { if (!au.paused && document.visibilityState === 'visible') wake = await navigator.wakeLock?.request('screen'); } catch {} }

au.ontimeupdate = () => { tick(); keep(); };
au.onseeked = tick;
au.onplay = () => { $('#play').className = 'playing'; $('#play').setAttribute('aria-label', '일시정지'); $('#msg').textContent = ''; lock(); };
au.onpause = () => { $('#play').className = ''; $('#play').setAttribute('aria-label', '재생'); keep(true); wake?.release?.(); wake = null; };
au.onwaiting = () => $('#msg').textContent = '불러오는 중';
au.onplaying = () => $('#msg').textContent = '';
au.onerror = () => { if (ep) $('#msg').textContent = '음원을 불러오지 못했습니다'; };
$('#play').onclick = () => { if (au.paused) { if (au.error) au.load(); play(); } else au.pause(); };
$('#back').onclick = () => skip(-5); $('#fwd').onclick = () => skip(5);
$('#seek').oninput = e => { au.currentTime = +e.target.value; loopAt = -1; setLoop(); };
$('#now').onclick = () => ep && go('ep', ep.id);
const R = [1, 1.2, 1.5, .7, .85];
const showRate = () => { au.defaultPlaybackRate = au.playbackRate = set.rate; $('#rate').textContent = set.rate + '×'; };
$('#rate').onclick = () => { set.rate = R[(R.indexOf(set.rate) + 1) % R.length]; save('set', set); showRate(); };
$('#loop').onclick = () => { if (loopAt >= 0) loopAt = -1; else if (!times.length) { $('#msg').textContent = '스크립트를 먼저 넣어주세요'; return; } else loopAt = Math.max(0, at(au.currentTime)); setLoop(); };
// 손으로 스크롤하면 자동 스크롤을 멈춘다
addEventListener('touchmove', e => { if (view === 'ep' && follow && !au.paused && !e.target.closest('#player')) { follow = false; $('#fol')?.classList.remove('on'); } }, { passive: true });
document.addEventListener('visibilitychange', () => { keep(true); lock(); });
addEventListener('pagehide', () => keep(true));
if ('mediaSession' in navigator) for (const [k, f] of [['play', play], ['pause', () => au.pause()], ['seekbackward', () => skip(-5)], ['seekforward', () => skip(5)], ['seekto', d => { au.currentTime = d.seekTime; }]]) try { navigator.mediaSession.setActionHandler(k, f); } catch {}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
addEventListener('hashchange', route);
showRate(); route();
refresh().then(() => { if (view === 'list' && location.hash.length > 1) route(); });
