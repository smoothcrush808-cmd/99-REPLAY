// 99 리플레이 — BTC 심리차트(2022-01 ~ 지금) · 탭 둘: 「차트」(1초 리플레이) · 「관점방」(글 읽기 + 나인구 매매 리플레이) (빌드 없음)
// 시세: 어제까지는 고정 월 파일(tools/build_klines.py), 오늘은 바이낸스에서 바로 받아 붙인다 (2026-12-05)
// 원본: smoothcrush808-cmd/BTC 의 app.js — 그리기·북마크·와이드는 그대로, 시세는 data/klines/ 월 파일로 바꿨다
(() => {
'use strict';

const LWC = window.LightweightCharts;

// ───────────────────────── 와이드 (화면 90° 회전)
// iPhone 사파리는 화면 방향 고정 API가 없어서 CSS로 돌린다. 돌린 화면에선 터치 좌표가 어긋나므로
// 와이드일 때만 clientX/Y·pageX/Y·getBoundingClientRect를 '돌린 화면 기준'으로 바꿔 돌려준다.
// 화면 (sx, sy) ↔ 돌린 화면 (ux, uy):  ux = sy,  uy = W − sx   (W = 실제 화면 폭)
const wide = (() => {
  const html = document.documentElement;
  const root = document.getElementById('root');
  let on = false;
  const W = () => window.innerWidth;
  const active = () => on;

  for (const proto of [window.MouseEvent && MouseEvent.prototype, window.Touch && Touch.prototype]) {
    if (!proto) continue;
    const d = name => {
      for (let o = proto; o; o = Object.getPrototypeOf(o)) {
        const desc = Object.getOwnPropertyDescriptor(o, name);
        if (desc && desc.get) return desc.get;
      }
      return null;
    };
    const g = { cx: d('clientX'), cy: d('clientY'), px: d('pageX'), py: d('pageY') };
    if (!g.cx || !g.cy || !g.px || !g.py) continue;
    Object.defineProperties(proto, {
      clientX: { configurable: true, get() { return active() ? g.cy.call(this) : g.cx.call(this); } },
      clientY: { configurable: true, get() { return active() ? W() - g.cx.call(this) : g.cy.call(this); } },
      pageX: { configurable: true, get() { return active() ? g.py.call(this) : g.px.call(this); } },
      pageY: { configurable: true, get() { return active() ? W() - g.px.call(this) : g.py.call(this); } },
    });
  }
  const origRect = Element.prototype.getBoundingClientRect;
  Element.prototype.getBoundingClientRect = function () {
    const r = origRect.call(this);
    if (!active() || !root || !root.contains(this)) return r;
    return new DOMRect(r.top, W() - r.right, r.height, r.width);
  };
  // 사파리는 캔버스 해상도를 getClientRects로 정한다 → 돌린 화면에선 폭·높이가 뒤바뀌어 축 글씨가 뭉개짐
  const origRects = Element.prototype.getClientRects;
  Element.prototype.getClientRects = function () {
    const list = origRects.call(this);
    if (!active() || !root || !root.contains(this)) return list;
    return Array.from(list, r => new DOMRect(r.top, W() - r.right, r.height, r.width));
  };

  // 홈 화면 앱(검은 반투명 상태바)에서 iOS가 창 높이를 상태바만큼 짧게 알려 주면 아래가 빈다 → 세로일 땐 화면 높이를 쓴다
  const fullH = () => {
    const ih = window.innerHeight;
    let sa = navigator.standalone === true;
    try { sa = sa || matchMedia('(display-mode: standalone)').matches; } catch {}
    return sa && window.innerWidth < ih && screen.height > ih ? screen.height : ih;
  };
  function apply(want) {
    // 폰을 실제로 가로로 돌렸으면 이중 회전이 되므로 끈다 (옛 index.html이면 #root가 없어 못 켬)
    on = !!want && !!root && window.innerWidth < window.innerHeight && window.innerWidth <= 720;
    html.style.setProperty('--vw', window.innerWidth + 'px');
    html.style.setProperty('--vh', fullH() + 'px');
    html.classList.toggle('wide', on);
    const b = document.getElementById('wideBtn');
    if (b) b.classList.toggle('on', !!want);
  }
  return { apply, isOn: () => on };
})();
const SYMBOL = 'BTCUSDT';
const KST = 9 * 3600;            // 차트 시각은 KST로 밀어서 넣는다 (눈금이 KST 자정에 맞도록)
const EDGE = 150;                // 가장자리에서 이 정도 봉 남으면 옆 달 파일을 붙인다
// 원본(BTC 심리차트)과 같은 github.io 주소라 localStorage를 같이 쓴다 → 키 이름을 달리해 서로 덮어쓰지 않게
const STORE_KEY = 'nine9Replay.drawings.v1';
const PREF_KEY = 'nine9Replay.prefs.v1';
const BM_KEY = 'nine9Replay.bookmarks.v1';
const ANS_KEY = 'nine9Replay.answers.v1';   // 리플레이 답 (02_차트_작업지시 §1-6)
const KEY_KEY = 'nine9Replay.key.v1';       // 「이 기기에서 기억」을 고른 경우의 복호화 키
const LOCAL_KEY = 'nine9Replay.vault.v1';   // B안: 가져오기로 넣은 posts·trades

const IVS = { '1m': 60, '5m': 300, '15m': 900, '1h': 3600 };
const IV_LABEL = { '1m': '1분', '5m': '5분', '15m': '15분', '1h': '1시간' };
const WIN = { '1m': 3, '5m': 12, '15m': 40, '1h': 40 }; // 메모리에 둘 달 수 (1분봉은 보이는 달 ±1)
const KDIR = 'data/klines/';
// 바이낸스 공개 시세 (다른 주소에서 받는 것을 허용 — Access-Control-Allow-Origin: *)
const BAPI = 'https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT';
// 리플레이 비교 화면의 「그 쪽 비중 단서」: 이 낱말이 든 글(진입 20분 전 ~ 종료)을 원문 그대로 보여준다 (04 작업지시 §3)
// 띄어쓰기는 무시하고 찾는다 ('쎄게 때' = '쎄게때')
const BIG_WORDS = ['풀배팅', '풀매수', '풀시드', '전재산', '최대로', '쎄게 때', '세게 때', '강하게 때', '과감', '크게 들어', '승부수', '몰빵', '올인'];
const SIZE3 = [['probe', '시험'], ['normal', '보통'], ['big', '크게']];

const C = {
  bg: '#0a0e14', grid: 'rgba(36,52,71,0.45)', border: '#243447', text: '#8a9ab0',
  up: '#26e0a5', down: '#ff5572', btc: '#f7931a',
  hline: '#f7931a', ray: '#33d4ff', dot: '#ffcc33',
  box: '#7a93ad', boxFill: 'rgba(122,147,173,0.14)',
  erase: '#ff5572', jump: 'rgba(247,147,26,0.7)',
  stop: '#ff8a3d', risk0: '#33d4ff', reduce: '#ffcc33', exit: '#e6edf3', mine: '#c77dff', now: '#f7931a',
};

const $ = id => document.getElementById(id);
// 폰: 손가락 화면이고 짧은 변이 520px 이하 (와이드로 돌려도 같은 값) — 기호·글씨를 키우고 패널을 서랍으로
const isPhone = () => { try { return matchMedia('(pointer: coarse)').matches && Math.min(innerWidth, innerHeight) <= 520; } catch { return false; } };

// ───────────────────────── 저장소 (localStorage는 실패할 수 있음)
const store = {
  get(key, fallback) {
    try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; }
    catch { return fallback; }
  },
  set(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); return true; }
    catch { return false; }
  },
  del(key) { try { localStorage.removeItem(key); } catch {} },
};

// ───────────────────────── 시각 표시 (차트 시각은 이미 +9h 되어 있어 UTC 게터로 읽는다)
const pad = n => String(n).padStart(2, '0');
const WD = ['일', '월', '화', '수', '목', '금', '토'];
function fmtChartTime(t, withWeekday = true) {
  const d = new Date(t * 1000);
  const s = `${String(d.getUTCFullYear()).slice(2)}.${pad(d.getUTCMonth() + 1)}.${pad(d.getUTCDate())}`;
  return `${s}${withWeekday ? `(${WD[d.getUTCDay()]})` : ''} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}
function tickFmt(t, type) {
  const d = new Date(t * 1000);
  switch (type) {
    case 0: return String(d.getUTCFullYear());
    case 1: return `${d.getUTCFullYear()}.${pad(d.getUTCMonth() + 1)}`;
    case 2: return `${pad(d.getUTCMonth() + 1)}.${pad(d.getUTCDate())}`;
    default: return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  }
}
const fmtPrice = p => p.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// 가격축은 소수점 없이 (축 폭을 줄인다)
const fmtAxis = p => Math.round(p).toLocaleString('en-US');
const msToChart = ms => Math.floor(ms / 1000) + KST;
const chartToMs = t => (t - KST) * 1000;
const fmtUtc = (t, wd = true) => fmtChartTime(t + KST, wd);   // 데이터 파일의 UTC 초 → KST 표시
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function fmtDur(sec) {
  if (!Number.isFinite(sec)) return '—';
  const m = Math.round(sec / 60), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60;
  return (d ? `${d}일 ` : '') + (d || h ? `${h}시간 ` : '') + `${mm}분`;
}
const fmtPct = (v, sign = true) => (Number.isFinite(v) ? `${sign && v > 0 ? '+' : ''}${v.toFixed(2)}%` : '—');

async function fetchJson(url, timeoutMs = 12000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (e) {
    throw new Error(e.name === 'AbortError' ? `timeout(${timeoutMs / 1000}s)` : e.message);
  } finally {
    clearTimeout(timer);
  }
}

// ───────────────────────── 시세 — 고정 월 파일 (tools/build_klines.py가 만든 data/klines/)
// 봉마다 int32 LE 5개(20바이트): t(분 단위 UTC epoch) · o·h·l·c(×price_scale). 파일은 KST 달 단위.
const klines = (() => {
  let index = null;
  const memo = new Map(); // 'iv/YYYY-MM' → Promise<bars> (간격별로 최근 WIN+1 달만)
  const stat = {};        // 간격별 정적 파일이 있는 달
  let liveFrom = 0, liveTo = 0; // 정적 파일 뒤 ~ 페이지를 연 시각 (UTC 초) — 바이낸스에서 바로 받는 구간
  const kym = t => { const d = new Date((t + KST) * 1000); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`; };

  async function init() {
    index = await fetchJson(KDIR + 'index.json');
    if (!index || !index.intervals) throw new Error('index.json 형식이 다릅니다');
    liveFrom = index.end; liveTo = Math.floor(Date.now() / 1000);
    for (const iv of Object.keys(index.intervals)) {
      const ms = index.intervals[iv].months;
      stat[iv] = new Set(ms);
      if (liveTo - liveFrom < 60) continue;
      // 정적 끝 ~ 지금 사이의 KST 달을 목록 끝에 붙인다
      for (let t = liveFrom; ; t += 86400 * 27) {
        const ym = kym(Math.min(t, liveTo));
        if (!ms.includes(ym)) ms.push(ym);
        if (t >= liveTo) break;
      }
    }
    return index;
  }
  // 바이낸스에서 [a, b) 봉을 바로 (UTC 초)
  async function live(iv, a, b) {
    const out = [];
    for (let s = a; s < b;) {
      const rows = await fetchJson(`${BAPI}&interval=${iv}&startTime=${s * 1000}&endTime=${b * 1000 - 1}&limit=1000`, 15000);
      if (!rows.length) break;
      for (const r of rows) out.push({ time: r[0] / 1000 + KST, open: +r[1], high: +r[2], low: +r[3], close: +r[4] });
      s = rows[rows.length - 1][0] / 1000 + IVS[iv];
    }
    return out;
  }
  const months = iv => (index && index.intervals[iv] && index.intervals[iv].months) || [];

  function parse(buf) {
    const dv = new DataView(buf), n = Math.floor(buf.byteLength / 20);
    const sc = (index.format && index.format.price_scale) || 100;
    const out = new Array(n);
    for (let i = 0, o = 0; i < n; i++, o += 20) {
      out[i] = {
        time: dv.getInt32(o, true) * 60 + KST,
        open: dv.getInt32(o + 4, true) / sc, high: dv.getInt32(o + 8, true) / sc,
        low: dv.getInt32(o + 12, true) / sc, close: dv.getInt32(o + 16, true) / sc,
      };
    }
    return out;
  }

  function load(iv, ym) {
    const k = `${iv}/${ym}`;
    if (memo.has(k)) { const p = memo.get(k); memo.delete(k); memo.set(k, p); return p; }
    const p = (async () => {
      let bars = [];
      if (stat[iv] && stat[iv].has(ym)) {
        const r = await fetch(`${KDIR}${iv}/${ym}.bin?b=${encodeURIComponent(index.built || '')}`);
        if (!r.ok) throw new Error(`${iv}/${ym}.bin HTTP ${r.status}`);
        bars = parse(await r.arrayBuffer());
      }
      // 그 달 중 정적 파일 뒤(오늘)는 바이낸스에서
      const m0 = monthStart(ym) - KST, m1 = monthStart(nextYm(ym)) - KST;
      const a = Math.max(liveFrom, m0), b = Math.min(liveTo, m1);
      if (b > a) bars = bars.concat(await live(iv, a, b));
      return bars;
    })();
    memo.set(k, p);
    p.catch(() => memo.delete(k));
    const same = [...memo.keys()].filter(x => x.startsWith(iv + '/'));
    while (same.length > WIN[iv] + 1) memo.delete(same.shift());
    return p;
  }

  return {
    init, months, load,
    ready: () => !!index,
    startMs: () => (index ? index.start * 1000 : Date.UTC(2021, 11, 31, 15)),
    endMs: () => (index ? Math.max(index.end, liveTo) * 1000 - 60000 : Date.now()),
  };
})();
const ymOf = chartT => { const d = new Date(chartT * 1000); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`; };
const monthStart = ym => Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7) - 1, 1) / 1000; // 차트 시각(KST로 민 값)
const nextYm = ym => { const y = +ym.slice(0, 4), m = +ym.slice(5, 7); return m === 12 ? `${y + 1}-01` : `${y}-${pad(m + 1)}`; };
const clampMs = ms => Math.min(klines.endMs(), Math.max(klines.startMs(), ms));
async function loadMonths(iv, list) {
  const arrs = await Promise.all(list.map(m => klines.load(iv, m)));
  return [].concat(...arrs);
}

// ───────────────────────── 화면 요소
const ui = {
  legend: $('legend'), hint: $('hint'), hintText: $('hintText'), toast: $('toast'),
};

let toastTimer = 0;
function toast(msg, { error = false, detail = '', retry = null, ms = 3500 } = {}) {
  clearTimeout(toastTimer);
  const el = ui.toast;
  el.className = 'toast show' + (error ? ' err' : '');
  el.innerHTML = '';
  const m = document.createElement('div'); m.textContent = msg; el.appendChild(m);
  if (detail) { const d = document.createElement('div'); d.className = 'detail'; d.textContent = detail; el.appendChild(d); }
  if (retry) {
    const b = document.createElement('button'); b.className = 'btn'; b.textContent = '다시 시도';
    b.onclick = () => { el.className = 'toast'; retry(); };
    el.appendChild(b);
  }
  if (!retry) toastTimer = setTimeout(() => { el.className = 'toast'; }, ms);
}

// ───────────────────────── 차트
const chart = LWC.createChart($('chart'), {
  autoSize: true,
  layout: {
    background: { type: 'solid', color: C.bg }, textColor: C.text,
    fontFamily: "'IBM Plex Mono', Menlo, Consolas, monospace", fontSize: 11,
    attributionLogo: false,
  },
  grid: { vertLines: { color: C.grid }, horzLines: { color: C.grid } },
  rightPriceScale: { borderColor: C.border, scaleMargins: { top: 0.08, bottom: 0.08 } },
  timeScale: {
    borderColor: C.border, timeVisible: true, secondsVisible: false,
    rightOffset: 8, barSpacing: window.innerWidth < 720 ? 4.5 : 7, tickMarkFormatter: tickFmt,
    // 실시간이 없으니 봉이 늘어날 때 화면을 오른쪽 끝으로 끌고 가지 않는다 (블라인드를 풀거나 다음 달을 붙일 때)
    shiftVisibleRangeOnNewBar: false,
  },
  localization: { locale: 'ko-KR', timeFormatter: t => fmtChartTime(t), priceFormatter: fmtAxis },
  crosshair: {
    mode: LWC.CrosshairMode.Normal,
    vertLine: { color: 'rgba(138,154,176,0.5)', labelBackgroundColor: '#243447' },
    horzLine: { color: 'rgba(138,154,176,0.5)', labelBackgroundColor: '#243447' },
  },
});

const series = chart.addSeries(LWC.CandlestickSeries, {
  upColor: C.up, downColor: C.down, borderUpColor: C.up, borderDownColor: C.down,
  wickUpColor: C.up, wickDownColor: C.down,
  priceFormat: { type: 'price', precision: 2, minMove: 0.01 },
  priceLineColor: 'rgba(247,147,26,0.8)',
});
const ts = chart.timeScale();

// ───────────────────────── 봉 데이터 상태 (봉 간격별로 메모리에 둔다)
// bars: 이어 붙인 달 파일들(ms = 그 달 목록, 연속). atLatest: 마지막 달(2024-12)까지 붙었나
const cache = {};
const S = {
  iv: '5m', bars: [], ms: [], atLatest: false, noMoreLeft: false,
  loadingLeft: false, loadingRight: false, gen: 0, jumpT: null,
};
const sec = () => IVS[S.iv];

// 리플레이 상태 (블라인드면 now까지 닫힌 봉만 그린다) — 아래 리플레이 절에서 쓴다
const R = { trade: null, now: 0, step: 0, shownT: -Infinity, blind: true, timer: 0, draft: null, pick: false };
const blindOn = () => !!(R.trade && R.blind);
// 화면 탭: 'my' = 차트(1초 리플레이) · 'nine' = 관점방(글·장부·나인구 매매 리플레이)
let MODE = 'my';
// 1초 리플레이 상태 — 고른 봉부터 바이낸스 1초봉으로 봉을 다시 쌓는다 (아래 1초 리플레이 절)
// base = 1초봉 첫 초(고른 봉의 시 정각, UTC) · p = 지금까지 쌓은 초 수 · n = 받아 둔 초 수 · O~B = 초마다 시고저종·거래량·시장가 매수
const Q = { on: false, picking: false, vpick: null, vt: null, vtrades: [], gen: 0, t0: 0, base: 0, p: 0, n: 0, end: false, play: false, speed: 15, acc: 0, guesses: [],
  O: [], H: [], L: [], C: [], V: [], B: [] };

// 실제로 그리는 봉 수: 블라인드면 now 전에 닫힌 봉까지
let shownLen = 0, shownSrc = null;
function cutLen() {
  if (!blindOn()) return S.bars.length;
  return indexAtOrBefore(R.now + KST - sec()) + 1;
}
// 화면 범위 정하기: setData로 봉 수가 바뀐 직후엔 차트가 바로 준 범위를 버리고 오른쪽 끝에 붙는다
// (lightweight-charts 5.1) → 다음 프레임에 한 번 더 넣고, 그 사이엔 옆 달 읽기를 멈춘다(끝에 붙은 순간을 보고 읽지 않게)
let rangeTok = 0, settling = false, pendingRange = null;
// 지금 범위 (프레임을 기다리는 범위가 있으면 그것)
const curRange = () => (settling && pendingRange ? { ...pendingRange } : ts.getVisibleLogicalRange());
function setRange(r) {
  const tok = ++rangeTok;
  settling = true; pendingRange = r;
  ts.setVisibleLogicalRange(r);
  requestAnimationFrame(() => {
    if (tok !== rangeTok) return;
    ts.setVisibleLogicalRange(r);
    requestAnimationFrame(() => { if (tok === rangeTok) { settling = false; pendingRange = null; checkEdges(); } });
  });
}

// 몇 봉만 늘어난 경우는 update로 (리플레이 넘기기가 가볍도록)
// keep: 같은 봉 묶음을 자르는 선만 바뀔 때(블라인드 켜기/끄기·리플레이 시작/끝) 보던 자리를 그대로 둔다.
// 새 달을 읽어 바꿀 때는 부르는 쪽이 자리를 정하므로 keep을 쓰지 않는다 (옛 자리가 이동을 덮어씀)
function pushSeries(force = false, keep = false) {
  const n = cutLen();
  if (!force && shownSrc === S.bars && shownLen > 0 && n >= shownLen && n - shownLen <= 60) {
    for (let i = shownLen; i < n; i++) series.update(S.bars[i]);
  } else {
    const r = keep ? curRange() : null;
    series.setData(n === S.bars.length ? S.bars : S.bars.slice(0, n));
    if (r) setRange(r);
  }
  shownLen = n; shownSrc = S.bars;
}

function setEdges() {
  const all = klines.months(S.iv);
  S.noMoreLeft = !S.ms.length || S.ms[0] === all[0];
  S.atLatest = !S.ms.length || S.ms[S.ms.length - 1] === all[all.length - 1];
  if (Q.on) S.atLatest = true; // 1초 리플레이 중엔 오른쪽 달을 붙이지 않는다
}

// 데이터를 바꾸되 보던 자리를 유지한다 (shift = 왼쪽에 새로 붙은 봉 수)
function applyBars(newBars, shift = 0) {
  const r = curRange();
  S.bars = newBars;
  setEdges();
  pushSeries(true);
  if (r && S.bars.length) setRange({ from: r.from + shift, to: r.to + shift });
  saveCache();
  refreshAll();
  updateLegend();
}

function saveCache() {
  if (Q.on) return; // 1초 리플레이 중 봉은 캐시에 넣지 않는다 (앞날이 빠진 봉)
  cache[S.iv] = { bars: S.bars, ms: S.ms };
}

function setBusy(on) {
  S.busy = on;
  updateLegend();
}

function noData() {
  toast('시세 파일이 없습니다 — tools/build_klines.py 로 data/klines/ 를 만들어 주세요', { error: true, ms: 8000 });
}

async function loadLatest() {
  const all = klines.months(S.iv);
  if (!all.length) { noData(); return; }
  const gen = ++S.gen;
  setBusy(true);
  try {
    const want = all.slice(-Math.min(2, all.length)); // 12월은 6일뿐이라 앞 달까지
    const bars = await loadMonths(S.iv, want);
    if (gen !== S.gen) return;
    S.ms = want; S.bars = bars;
    setEdges();
    pushSeries(true);
    ts.scrollToRealTime();
    saveCache();
    refreshAll();
    updateLegend();
    setTimeout(checkEdges, 0);
  } catch (e) {
    if (gen !== S.gen) return;
    toast('시세 파일을 읽지 못했습니다', { error: true, detail: e.message, retry: loadLatest });
  } finally {
    if (gen === S.gen) setBusy(false);
  }
}

async function loadLeft() {
  if (S.loadingLeft || S.noMoreLeft || !S.bars.length) return;
  const all = klines.months(S.iv), i = all.indexOf(S.ms[0]);
  if (i <= 0) { S.noMoreLeft = true; return; }
  S.loadingLeft = true; setBusy(true);
  const gen = S.gen, iv = S.iv, ym = all[i - 1];
  try {
    const got = await klines.load(iv, ym);
    if (gen !== S.gen || iv !== S.iv) return;
    let ms = [ym, ...S.ms], bars = got.concat(S.bars);
    // 너무 많으면 오른쪽 달을 덜어 낸다 (왼쪽 번호는 그대로) — 1초 리플레이 중엔 덜지 않는다(오른쪽 끝이 지금 쌓는 봉)
    while (!Q.on && ms.length > WIN[iv]) {
      const cut = monthStart(ms.pop());
      bars = bars.slice(0, lowerBound(bars, cut));
    }
    S.ms = ms;
    applyBars(bars, got.length);
  } catch (e) {
    toast('이전 달 시세를 읽지 못했습니다', { error: true, detail: e.message, ms: 5000 });
  } finally {
    S.loadingLeft = false; setBusy(S.loadingRight);
    setTimeout(checkEdges, 300);
  }
}

async function loadRight() {
  if (S.loadingRight || S.atLatest || !S.bars.length) return;
  const all = klines.months(S.iv), i = all.indexOf(S.ms[S.ms.length - 1]);
  if (i < 0 || i >= all.length - 1) { S.atLatest = true; return; }
  S.loadingRight = true; setBusy(true);
  const gen = S.gen, iv = S.iv, ym = all[i + 1];
  try {
    const got = await klines.load(iv, ym);
    if (gen !== S.gen || iv !== S.iv) return;
    let ms = [...S.ms, ym], bars = S.bars.concat(got), dropped = 0;
    // 너무 많으면 왼쪽 달을 덜어 낸다 (그만큼 번호가 당겨짐)
    while (ms.length > WIN[iv]) {
      ms.shift();
      const n = lowerBound(bars, monthStart(ms[0]));
      bars = bars.slice(n); dropped += n;
    }
    S.ms = ms;
    applyBars(bars, -dropped);
  } catch (e) {
    toast('다음 달 시세를 읽지 못했습니다', { error: true, detail: e.message, ms: 5000 });
  } finally {
    S.loadingRight = false; setBusy(S.loadingLeft);
    setTimeout(checkEdges, 300);
  }
}

function checkEdges() {
  if (settling) return; // 범위를 다시 넣는 중 — 끝난 뒤 setRange가 부른다
  const r = ts.getVisibleLogicalRange();
  if (!r || !S.bars.length) return;
  if (r.from < EDGE) loadLeft();
  if (!S.atLatest && r.to > S.bars.length - 1 - EDGE) loadRight();
}
ts.subscribeVisibleLogicalRangeChange(() => {
  checkEdges();
  refreshAll();
  panel.follow();
  if (hoverT == null) updateLegend();
});

// 특정 시각(실제 ms)으로 이동. pos = 그 봉을 화면 폭의 어디에 둘지 (0.5 = 가운데)
async function jumpTo(ms, { mark = true, width: w = null, pos = 0.5 } = {}) {
  if (Q.on) { toast('1초 리플레이 중에는 다른 시각으로 갈 수 없습니다 — ✕로 끝내고 이동하세요', { ms: 3000 }); return; }
  if (!klines.months(S.iv).length) { noData(); return; }
  ms = clampMs(ms);
  const s = sec();
  const t = Math.floor(msToChart(ms) / s) * s; // 봉 시작 시각으로 내림 (KST로 민 값 기준이라 1h도 정각)
  if (mark) S.jumpT = t;
  const width = w || (() => { const r = curRange(); return r ? Math.max(40, r.to - r.from) : 160; })();

  const inRange = S.bars.length && t >= S.bars[0].time && t <= S.bars[S.bars.length - 1].time;
  if (!inRange) {
    const gen = ++S.gen;
    S.loadingLeft = S.loadingRight = false;
    setBusy(true);
    try {
      const all = klines.months(S.iv);
      let i = all.indexOf(ymOf(t));
      if (i < 0) { i = all.findIndex(m => m > ymOf(t)); if (i < 0) i = all.length - 1; }
      const want = [all[i]];
      const bars = await loadMonths(S.iv, want);
      if (gen !== S.gen) return;
      if (!bars.length) { toast('그 시각의 봉이 없습니다', { error: true }); return; }
      S.ms = want; S.bars = bars;
      setEdges();
      pushSeries(true);
      saveCache();
    } catch (e) {
      if (gen !== S.gen) return;
      toast('그 시각의 시세를 읽지 못했습니다', { error: true, detail: e.message, retry: () => jumpTo(ms, { mark, width: w, pos }) });
      return;
    } finally {
      if (gen === S.gen) setBusy(false);
    }
  }
  const idx = indexAtOrBefore(t);
  setRange({ from: idx - width * pos, to: idx + width * (1 - pos) });
  refreshAll();
  updateLegend();
  setTimeout(checkEdges, 0);
}

// 이분 탐색: time <= t 인 마지막 봉 번호 (없으면 -1)
function indexAtOrBefore(t) {
  const b = S.bars;
  let lo = 0, hi = b.length - 1, ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (b[mid].time <= t) { ans = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return ans;
}
// time >= t 인 첫 봉 번호
function lowerBound(b, t) {
  let lo = 0, hi = b.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (b[mid].time < t) lo = mid + 1; else hi = mid; }
  return lo;
}

// 차트 시각(초, KST로 민 값) → 논리 봉 번호 (소수 가능, 받은 구간 밖은 봉 간격으로 연장)
function timeToLogical(t) {
  const b = S.bars, s = sec();
  if (!b.length) return null;
  if (t < b[0].time) return (t - b[0].time) / s;
  const i = indexAtOrBefore(t);
  if (i === b.length - 1) return i + (t - b[i].time) / s;
  const span = b[i + 1].time - b[i].time;
  return i + Math.min(1, (t - b[i].time) / span);
}
function logicalToTime(l) {
  const b = S.bars, s = sec();
  const i = Math.round(l);
  if (i < 0) return b[0].time + i * s;
  if (i >= b.length) return b[b.length - 1].time + (i - b.length + 1) * s;
  return b[i].time;
}
// logicalToCoordinate는 정수 번호만 제대로 받는다 → 이웃 두 봉 사이를 직접 보간
function timeToX(t) {
  const l = timeToLogical(t);
  if (l == null) return null;
  const f = Math.floor(l);
  const a = ts.logicalToCoordinate(f);
  if (a == null || l === f) return a;
  const b = ts.logicalToCoordinate(f + 1);
  return b == null ? a : a + (l - f) * (b - a);
}
// 데이터의 UTC 초 → 그 시각을 담은 봉의 x
const barX = utc => timeToX(Math.floor((utc + KST) / sec()) * sec());

// 간격을 바꿔도 같은 시각을 보도록
// centerMs를 주면 그 시각으로 (북마크), 아니면 지금 보던 시각을 유지
function switchInterval(iv, { centerMs = null, width = null } = {}) {
  if (iv === S.iv || !IVS[iv]) return;
  if (Q.on) { // 1초 리플레이 중: 같은 자리에서 간격만 바꾼다 (북마크 이동은 막음)
    if (centerMs != null) toast('1초 리플레이 중에는 다른 시각으로 갈 수 없습니다 — ✕로 끝내고 이동하세요', { ms: 3000 });
    else q.setIv(iv);
    return;
  }
  const r = curRange();
  const wasLatest = S.atLatest && r && r.to >= shownLen - 3;
  const centerT = r && S.bars.length ? logicalToTime((r.from + r.to) / 2) : null;

  saveCache();
  S.gen++;
  S.loadingLeft = S.loadingRight = false;
  S.iv = iv;
  store.set(PREF_KEY, { ...store.get(PREF_KEY, {}), iv });
  document.querySelectorAll('#ivSeg button').forEach(b => b.classList.toggle('on', b.dataset.iv === iv));

  const c = cache[iv];
  S.bars = c ? c.bars : [];
  S.ms = c ? c.ms : [];
  setEdges();
  pushSeries(true);

  if (centerMs != null) {
    jumpTo(centerMs, { mark: false, width });
  } else if (blindOn()) {
    jumpTo(R.now * 1000, { mark: false, pos: 0.75 });
  } else if (wasLatest || centerT == null) {
    if (c && S.atLatest) { ts.scrollToRealTime(); refreshAll(); updateLegend(); }
    else loadLatest();
  } else {
    jumpTo(chartToMs(centerT), { mark: false });
  }
}

// ───────────────────────── 범례 (마우스·탭 위치의 봉 OHLC)
let hoverT = null;
function updateLegend() {
  const b = S.bars;
  let bar = null;
  if (hoverT != null) { const i = indexAtOrBefore(hoverT); if (i >= 0 && i < shownLen && b[i].time === hoverT) bar = b[i]; }
  if (!bar) {
    // 마우스가 없으면 화면 오른쪽 끝에 보이는 봉 (실시간이 없으니 「마지막 봉」은 의미가 없다)
    const r = ts.getVisibleLogicalRange();
    bar = b[Math.max(0, Math.min(shownLen - 1, r ? Math.floor(r.to) : shownLen - 1))];
  }
  if (!bar) { ui.legend.innerHTML = S.busy ? '<span class="busy">불러오는 중…</span>' : ''; return; }
  const chg = (bar.close - bar.open) / bar.open * 100;
  const cls = bar.close >= bar.open ? 'u' : 'd';
  // 1초 리플레이로 쌓은 봉: 거래량(BTC) · 그 봉의 시장가 매수 비율
  const vol = bar.v == null ? '' : `<span>V <b>${bar.v.toFixed(1)}</b></span><span>매수 <b class="${bar.v > 0 && bar.b / bar.v >= 0.5 ? 'u' : 'd'}">${bar.v > 0 ? Math.round(bar.b / bar.v * 100) + '%' : '—'}</b></span>`;
  if (isPhone()) { // 폰: 한 줄 (시각 · 종가 · 변화율) — 1초 리플레이 봉이면 거래량·매수 %는 둘째 줄
    ui.legend.innerHTML = `<span class="t">${fmtChartTime(bar.time)}</span><b class="${cls}">${fmtPrice(bar.close)}</b>` +
      `<span class="${cls}">${chg >= 0 ? '+' : ''}${chg.toFixed(2)}%</span>` + (S.busy ? '<span class="busy">…</span>' : '') +
      (vol ? `<span class="vrow">${vol}</span>` : '');
    return;
  }
  ui.legend.innerHTML =
    `<span class="t">${fmtChartTime(bar.time)}</span>` +
    `<span>O <b class="${cls}">${fmtPrice(bar.open)}</b></span>` +
    `<span>H <b class="${cls}">${fmtPrice(bar.high)}</b></span>` +
    `<span>L <b class="${cls}">${fmtPrice(bar.low)}</b></span>` +
    `<span>C <b class="${cls}">${fmtPrice(bar.close)}</b></span>` +
    `<span class="${cls}">${chg >= 0 ? '+' : ''}${chg.toFixed(2)}%</span>` + vol +
    (S.busy ? '<span class="busy">불러오는 중…</span>' : '');
}

// ───────────────────────── 관점방 데이터 (posts·trades — 공통설계 §4, 읽기만)
const vault = {
  posts: [], trades: [], post: new Map(), trade: new Map(),
  source: null,  // 'enc'(A안 암호 풀림) | 'file'(B안 가져오기) | 'sample'(가짜 샘플)
  enc: null,     // A안 암호 봉투 {posts, trades} — 아직 안 풀렸으면 잠김
};
const EV_ACT = { entry: 'enter', add: 'add', reduce: 'reduce', stop: 'stop', tp: 'tp', exit: 'exit' };
const EV_LABEL = { entry: '진입', add: '추가(불타기)', reduce: '분할 정리', stop: '스탑', tp: '익절 예약', exit: '종료' };
const SIDE_LABEL = { long: '롱', short: '숏' };
const KIND_LABEL = { signal: '신호', risk: '리스크', view: '관점', routine: '루틴', chat: '기타' };

function setVault(posts, trades, source) {
  const num = v => typeof v === 'number' && isFinite(v);
  const ps = (Array.isArray(posts) ? posts : [])
    .filter(p => p && typeof p.id === 'string' && num(p.t))
    .map((p, i) => ({ ...p, text: typeof p.text === 'string' ? p.text : '', _i: i }))
    .sort((a, b) => a.t - b.t || a._i - b._i);
  const trs = (Array.isArray(trades) ? trades : [])
    .filter(tr => tr && typeof tr.id === 'string' && Array.isArray(tr.events))
    .map(tr => ({
      ...tr,
      events: tr.events.filter(e => e && num(e.t) && EV_LABEL[e.type])
        .map((e, i) => ({ ...e, _i: i })).sort((a, b) => a.t - b.t || a._i - b._i),
      flags: Array.isArray(tr.flags) ? tr.flags : [],
    }))
    .filter(tr => tr.events.length)
    .sort((a, b) => a.events[0].t - b.events[0].t);
  vault.posts = ps; vault.trades = trs; vault.source = source;
  vault.post = new Map(ps.map(p => [p.id, p]));
  vault.trade = new Map(trs.map(tr => [tr.id, tr]));
  panel.build();
  refreshAll();
}

// 매매 요약 (가격이 있는 사건만으로 — 비율 가중 같은 가정은 넣지 않는다)
// 매매 데이터는 setVault 뒤로 바뀌지 않으니 매매마다 한 번만 계산 (그릴 때마다 부른다)
const basicsMemo = new WeakMap();
function tradeBasics(tr) {
  if (!basicsMemo.has(tr)) basicsMemo.set(tr, calcBasics(tr));
  return basicsMemo.get(tr);
}
function calcBasics(tr) {
  const entry = tr.events.find(e => e.type === 'entry');
  const exits = tr.events.filter(e => e.type === 'exit');
  const exit = exits[exits.length - 1] || null;
  const dir = tr.side === 'short' ? -1 : 1;
  const ep = entry && Number.isFinite(entry.price) ? entry.price : null;
  const firstStop = tr.events.find(e => e.type === 'stop' && Number.isFinite(e.stop) && (!entry || e.t >= entry.t));
  const pos = positionPath(tr);
  return {
    entry, exit, dir, ep, pos,
    result: ep && exit && Number.isFinite(exit.price) ? dir * (exit.price - ep) / ep * 100 : null,
    // 비중 반영 결과가 계산되면 그것을 대표값으로 (없으면 첫 진입가 → 종료가)
    wresult: pos && pos.ok && pos.result != null ? pos.result : null,
    firstStop,
    stopDist: ep && firstStop ? Math.abs(firstStop.stop - ep) : null,
    hold: entry && exit ? exit.t - entry.t : null,
  };
}
const mainResult = B => (B.wresult != null ? B.wresult : B.result);

// 비중 반영: 그가 적은 「누적 N%」(cum)로 포지션 크기를 따라가며 평단과 청산분의 가격 변화를 계산한다.
// 크기를 바꾸는 사건(진입·추가·정리)에 cum·price가 모두 있어야 계산한다 — 하나라도 없으면 이유만 돌려준다(추정하지 않음).
// 정리 사건의 cum은 정리 뒤 남은 누적, 종료는 0. 정정된 사건(corrected_by)은 뒤 사건이 덮어쓰므로 건너뛴다.
// result = Σ(청산 크기 × 가격 변화 %) / Σ 청산 크기 — 레버리지는 넣지 않는다(계좌 수익 아님, 01 작업지시)
function positionPath(tr) {
  const evs = tr.events.filter(e => !e.corrected_by);
  if (!evs.some(e => Number.isFinite(e.cum))) return null;
  const dir = tr.side === 'short' ? -1 : 1;
  let qty = 0, avg = null, pnl = 0, closed = 0, maxQty = 0;
  // 시드 기준(보조): 늘리는 사건마다 그 글의 배율(lev)로 코인 수를 쌓고, 줄일 땐 비례로 덜어 손익을 시드 %p로 센다.
  // 진입·추가 중 하나라도 lev가 없으면 계산하지 않는다(앞 배율을 이어 쓰지 않음)
  let coins = 0, cost = 0, seed = 0, levWhy = null;
  const path = [];
  for (const e of evs) {
    if (!['entry', 'add', 'reduce', 'exit'].includes(e.type)) continue;
    const to = e.type === 'exit' ? 0 : e.cum;
    const at = `${fmtUtc(e.t, false)} ${EV_LABEL[e.type]}`;
    if (!Number.isFinite(to)) return { ok: false, why: `${at}에 누적 % 없음` };
    if (!Number.isFinite(e.price)) return { ok: false, why: `${at}에 가격 없음` };
    const d = to - qty;
    if (d > 0) {
      avg = qty > 0 ? (avg * qty + e.price * d) / to : e.price;
      if (!Number.isFinite(e.lev)) levWhy = levWhy || `${at}에 배율 없음`;
      else { coins += d * e.lev / e.price; cost += d * e.lev; }
    } else if (d < 0) {
      if (avg == null) return { ok: false, why: `${at}: 진입 전 정리` };
      pnl += -d * dir * (e.price - avg) / avg * 100;
      closed += -d;
      if (!levWhy && coins > 0) {
        const f = -d / qty, c = coins * f, k = cost * f;
        seed += dir * (c * e.price - k); // = 닫은 코인 × (청산가 − 그 코인 평단), 단위: 시드 %p
        coins -= c; cost -= k;
      }
    }
    qty = to; maxQty = Math.max(maxQty, qty);
    path.push({ t: e.t, qty, avg });
  }
  return {
    ok: true, result: closed ? pnl / closed : null, closed, open: qty, maxQty, path, avg,
    seed: levWhy ? null : (closed ? seed : null), seedWhy: levWhy,
  };
}
// t 시각의 평단 기준: 그가 적은 평단(avg) → 누적으로 계산한 평단 → 첫 진입가
function basisAt(tr, t, B) {
  let b = null;
  for (const e of tr.events) { if (e.t > t) break; if (Number.isFinite(e.avg) && !e.corrected_by) b = e.avg; }
  if (b == null && B.pos && B.pos.ok) for (const s of B.pos.path) { if (s.t > t) break; if (s.avg != null) b = s.avg; }
  return b ?? B.ep;
}
// 「리스크 0%」 칸: 메모에 적혀 있거나, 스탑이 평단 기준(위 basisAt)을 넘어 수익 쪽으로 간 경우
function isRisk0(tr, e, basis) {
  if (/리스크\s*0/.test(e.note || '')) return true;
  if (basis == null) return false;
  return tr.side === 'short' ? e.stop <= basis : e.stop >= basis;
}
// BTC가 아닌 매매(PEPE 등, price 없음)는 BTC 차트에 그리지 않는다
const onChart = tr => !tr.asset || /^BTC/i.test(tr.asset);
// 스탑이 진입가(또는 캔들)에서 이만큼 넘게 떨어지면 장부 이상값 후보로 본다 — 판정이 아니라 확인 표시
const STOP_FAR = 0.15;
const farStops = (tr, ep) => (ep == null ? [] : tr.events.filter(e => e.type === 'stop' && Number.isFinite(e.stop) && Math.abs(e.stop - ep) / ep > STOP_FAR));
// 보이는 사건인가 (블라인드 중인 매매는 연 사건까지만, 다른 매매는 now 전 사건만)
function evShown(tr, e) {
  if (!blindOn()) return true;
  if (tr === R.trade) return tr.events.indexOf(e) < R.step;
  return e.t < R.now;
}
function nextTradeOpen(tr) {
  const n = vault.trades.find(x => x !== tr && onChart(x) && x.events[0].t > tr.events[0].t);
  return n ? n.events[0].t : null;
}
// 스탑 계단: 설정·이동 시각부터 다음 이동(또는 종료)까지
function stopSegs(tr) {
  const evs = tr.events.filter(e => evShown(tr, e));
  const stops = evs.filter(e => e.type === 'stop' && Number.isFinite(e.stop));
  if (!stops.length) return [];
  const B = tradeBasics(tr), { exit } = B;
  const closed = exit && evShown(tr, exit);
  const last = tr.events[tr.events.length - 1].t;
  let end = closed ? exit.t : (tr.status === 'closed' && exit ? exit.t : (nextTradeOpen(tr) ?? last + 4 * 3600));
  if (blindOn()) end = Math.min(end, R.now);
  // 칸마다 따로 판정 — 리스크 0% 뒤에 스탑을 다시 불리한 쪽으로 넓히면 그 칸은 주황으로 돌아간다(흔들림이 보이게)
  return stops.map((e, i) => {
    const t1 = i + 1 < stops.length ? stops[i + 1].t : end;
    return { t0: e.t, t1: Math.max(e.t, t1), stop: e.stop, risk0: isRisk0(tr, e, basisAt(tr, e.t, B)), tail: i + 1 === stops.length && !closed };
  });
}

// ───────────────────────── 매매 마커 · 스탑 계단 · 「여기까지」 선 (그림보다 아래 층)
const marks = (() => {
  let on = store.get(PREF_KEY, {}).marks !== false;
  let hits = [];
  let hl = null; // 강조할 사건 {tr, e}
  let postHits = [], lastH = 0, lastW = 9999;
  const KCOL = { signal: '#f7931a', risk: '#ffcc33', view: '#33d4ff', routine: '#5a7088', chat: '#7a93ad', notice: '#ff8ad8' };

  // 매매 구간 색칠: 진입~종료를 옅게 (숏 붉게 · 롱 푸르게) + 위쪽 띠 — 축소해도 「여기서 매매했다」가 보이게
  function drawBand(ctx, tr, w, h) {
    const entry = tr.events.find(e => e.type === 'entry') || tr.events[0];
    if (!evShown(tr, entry)) return;
    const { exit } = tradeBasics(tr);
    // 블라인드 중엔 어느 매매든 「여기까지」를 넘어 칠하지 않는다 (끝나는 시각도 앞날)
    const end = exit && evShown(tr, exit) ? exit.t : blindOn() ? R.now : tr.events[tr.events.length - 1].t;
    const x0 = barX(entry.t), x1 = barX(end);
    if (x0 == null || x1 == null || x1 < 0 || x0 > w) return;
    const long = tr.side !== 'short';
    const l = Math.max(-1, x0), r = Math.min(w + 1, Math.max(x1, x0 + 3));
    ctx.save();
    ctx.fillStyle = long ? 'rgba(38,224,165,0.07)' : 'rgba(255,85,114,0.07)';
    ctx.fillRect(l, 0, r - l, h);
    ctx.fillStyle = long ? 'rgba(38,224,165,0.55)' : 'rgba(255,85,114,0.55)';
    ctx.fillRect(l, 0, r - l, 3);
    ctx.restore();
  }

  // 글 표시 점: 시간축 바로 위에 관점방 글 시각마다 (패널의 필터·검색·블라인드와 같은 글만, 색은 종류별)
  function drawDots(ctx, w, h) {
    postHits = [];
    const list = panel.dots();
    if (!list.length) return;
    const r = ts.getVisibleLogicalRange(); if (!r) return;
    const lo = logicalToTime(Math.floor(r.from)) - KST - 3600, hi = logicalToTime(Math.ceil(r.to)) - KST + 3600;
    let i = 0, j = list.length;
    while (i < j) { const m = (i + j) >> 1; if (list[m].t < lo) i = m + 1; else j = m; }
    const y = h - Math.round(6 * k), selT = panel.selT();
    ctx.save();
    for (; i < list.length && list[i].t <= hi; i++) {
      const p = list[i], x = barX(p.t);
      if (x == null || x < -3 || x > w + 3) continue;
      ctx.fillStyle = KCOL[p.kind] || KCOL.chat;
      ctx.beginPath(); ctx.arc(x, y, 2.6 * k, 0, Math.PI * 2); ctx.fill();
      if (selT === p.t && panel.selId() === p.id) {
        ctx.strokeStyle = C.btc; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(x, y, 5.5 * k, 0, Math.PI * 2); ctx.stroke();
      }
      postHits.push({ x, p });
    }
    ctx.restore();
  }
  let requestUpdate = () => {};
  // 폰에서는 기호·글씨·점을 1.3배 (손가락·작은 화면) — 그릴 때마다 k를 정한다
  let k = 1, FONT = '';
  let kf = 1; // 글씨 배율 — RE 화면에선 기호보다 조금 작게 (흐름을 덜 가리게)
  const setScale = () => {
    k = isPhone() ? 1.3 : 1; kf = isPhone() ? (R.mode === 'watch' ? 1.1 : 1.3) : 1;
    FONT = `600 ${(10.5 * kf).toFixed(1)}px 'IBM Plex Mono', Menlo, monospace`;
  };
  setScale();

  function vline(ctx, x, h, color, dash) {
    ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = 1.2; if (dash) ctx.setLineDash(dash);
    ctx.beginPath(); ctx.moveTo(Math.round(x) + 0.5, 0); ctx.lineTo(Math.round(x) + 0.5, h); ctx.stroke(); ctx.restore();
  }
  // 글씨 상자: 이번 그리기에서 먼저 놓인 상자·기호와 겹치면 아래·위로 한 줄씩 비켜 놓는다.
  // 마커 글씨(anchor 있음)는 오른쪽 자리가 다 차면 왼쪽에서도 찾고, 비켜 놓으면 기호까지 가는 가는 선을 긋는다.
  // 그래도 자리가 없으면 그리지 않는다(카드에는 그대로 나온다)
  let placed = [];
  let labels = []; // 기호를 다 그린 뒤 놓을 글씨
  const SHIFTS = [0, 1, -1, 2, -2, 3, -3]; // 줄 단위 (줄 높이 LH)
  const LH = () => Math.round(16 * kf);
  const reserve = (x, y, r) => placed.push({ x: Math.round(x - r), y: Math.round(y - r), w: Math.round(r * 2), h: Math.round(r * 2) });
  function tag(ctx, x, y, text, bg, fg, anchor = null) {
    ctx.font = FONT; const w = ctx.measureText(text).width + 8;
    const lh = LH(), bh = lh - 1;
    const busy = (xx, yy) => (anchor && (xx < 0 || xx + w > lastW - 2)) || placed.some(r => xx < r.x + r.w + 2 && r.x < xx + w + 2 && yy < r.y + (r.h ?? bh) + 1 && r.y < yy + lh);
    const xs = !anchor ? [Math.round(x)] : anchor.left ? [Math.round(anchor.x - 8 * k - w), Math.round(x)] : [Math.round(x), Math.round(anchor.x - 8 - w)];
    let px = null, py = null;
    for (const xx of xs) {
      const off = SHIFTS.find(d => !busy(xx, y + d * lh));
      if (off != null) { px = xx; py = Math.round(y + off * lh); break; }
    }
    if (px == null) {
      if (anchor) return 0;             // 마커 글씨: 자리가 없으면 생략
      px = xs[0]; py = Math.round(y);   // 스탑·리플레이 글씨는 그대로 그린다
    }
    py = Math.max(1, py); // 차트 위 끝에서 잘리지 않게
    placed.push({ x: px, y: py, w });
    if (anchor && (py !== Math.round(y) || px !== xs[0])) {
      ctx.save(); ctx.strokeStyle = fg; ctx.globalAlpha = 0.55; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(anchor.x, anchor.y); ctx.lineTo(px < anchor.x ? px + w : px, py + bh / 2); ctx.stroke(); ctx.restore();
    }
    ctx.fillStyle = bg; ctx.fillRect(px, py, w, bh);
    ctx.fillStyle = fg; ctx.textBaseline = 'middle'; ctx.fillText(text, px + 4, py + bh / 2 + 0.5);
    return w;
  }
  function flushLabels(ctx) {
    for (const L of labels) tag(ctx, L.x, L.y, L.text, L.bg, L.fg, L.anchor);
    labels = [];
  }

  function drawTrade(ctx, tr, w) {
    const sideC = tr.side === 'short' ? C.down : C.up;
    // 스탑 계단
    let prevY = null;
    for (const s of stopSegs(tr)) {
      const x0 = barX(s.t0), x1 = barX(s.t1), y = series.priceToCoordinate(s.stop);
      if (x0 == null || x1 == null || y == null) { prevY = null; continue; }
      const col = s.risk0 ? C.risk0 : C.stop;
      ctx.save();
      ctx.strokeStyle = col; ctx.lineWidth = 1.6;
      if (s.tail) ctx.setLineDash([5, 4]);
      ctx.beginPath(); ctx.moveTo(x0, Math.round(y) + 0.5); ctx.lineTo(Math.max(x0 + 2, x1), Math.round(y) + 0.5); ctx.stroke();
      if (prevY != null) {
        ctx.setLineDash([2, 3]); ctx.lineWidth = 1; ctx.globalAlpha = 0.7;
        ctx.beginPath(); ctx.moveTo(Math.round(x0) + 0.5, prevY); ctx.lineTo(Math.round(x0) + 0.5, y); ctx.stroke();
      }
      ctx.restore();
      if (x1 - x0 > 70 && x1 > 0 && x0 < w) labels.push({ x: Math.max(x0, 0) + 2, y: y - LH() - 1, text: (s.risk0 ? '리스크0 ' : 'S ') + fmtAxis(s.stop), bg: 'rgba(10,14,20,0.75)', fg: col });
      prevY = y;
    }
    if (!on && !(R.mode === 'watch' && tr === R.trade)) return; // 보기 리플레이 중인 매매는 「매매」 끔과 상관없이 늘 그린다
    const coarse = sec() >= 3600; // 1시간봉 이상은 진입·청산만
    for (const e of tr.events) {
      if (!evShown(tr, e) || e.type === 'stop') continue;
      if (coarse && e.type !== 'entry' && e.type !== 'exit') continue;
      const price = Number.isFinite(e.price) ? e.price : Number.isFinite(e.quoted) ? e.quoted : null;
      if (price == null) continue;
      const x = barX(e.t), y = series.priceToCoordinate(price);
      if (x == null || y == null || x < -20 || x > w + 20) continue;
      ctx.save();
      ctx.lineJoin = 'round';
      const rich = R.mode === 'watch' && tr === R.trade; // 보기 리플레이: 사건마다 가격·누적을 글씨로
      const cumTxt = Number.isFinite(e.cum) ? ` → ${e.cum}%` : '';
      if (e.type === 'entry') {
        const d = tr.side === 'short' ? 1 : -1; // 숏 ▼ / 롱 ▲
        if (rich) { // 들어간 봉을 옅은 세로 띠로
          const bw = Math.max(4, (ts.options().barSpacing || 6) * 0.9);
          ctx.fillStyle = tr.side === 'short' ? 'rgba(255,85,114,0.16)' : 'rgba(38,224,165,0.16)';
          ctx.fillRect(x - bw / 2, 0, bw, lastH);
          labels.push({ x: x + 9 * k, y: y - LH() / 2, text: `진입 ${fmtAxis(price)}${Number.isFinite(e.cum) ? ` · ${e.cum}%` : ''}`, bg: 'rgba(10,14,20,0.88)', fg: sideC, anchor: { x, y, left: true } });
        }
        ctx.fillStyle = sideC; ctx.strokeStyle = C.bg; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(x, y + d * 6 * k); ctx.lineTo(x - 7 * k, y - d * 6 * k); ctx.lineTo(x + 7 * k, y - d * 6 * k); ctx.closePath();
        ctx.fill(); ctx.stroke();
        // 리플레이 중 다른 매매(지난 매매)의 진입엔 매매 id를 붙여 연습 중인 매매와 헷갈리지 않게
        if (R.trade && tr !== R.trade) labels.push({ x: x + 9 * k, y: y - LH() / 2, text: `${tr.id} (지난 매매)`, bg: 'rgba(10,14,20,0.85)', fg: C.text, anchor: { x, y } });
      } else if (e.type === 'add') {
        ctx.strokeStyle = C.bg; ctx.lineWidth = 5;
        ctx.beginPath(); ctx.moveTo(x - 6 * k, y); ctx.lineTo(x + 6 * k, y); ctx.moveTo(x, y - 6 * k); ctx.lineTo(x, y + 6 * k); ctx.stroke();
        ctx.strokeStyle = sideC; ctx.lineWidth = 2.5; ctx.stroke();
        if (rich) labels.push({ x: x + 9 * k, y: y - LH() / 2, text: `추가 ${fmtAxis(price)}${cumTxt}`, bg: 'rgba(10,14,20,0.88)', fg: sideC, anchor: { x, y, left: true } });
        else if (Number.isFinite(e.cum)) labels.push({ x: x + 9 * k, y: y - LH() / 2, text: `→누적 ${e.cum}%`, bg: 'rgba(10,14,20,0.85)', fg: sideC, anchor: { x, y } });
      } else if (e.type === 'reduce' || e.type === 'tp') {
        if (e.corrected_by) ctx.globalAlpha = 0.45;
        ctx.fillStyle = C.reduce; ctx.strokeStyle = C.bg; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(x, y, 4.5 * k, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        const lab = e.type === 'tp' ? 'TP'
          : `${e.pct != null ? `${e.pct}%` : Number.isFinite(e.cum) ? `→누적 ${e.cum}%` : '?'}${e.corrected_by ? ' 정정됨' : ''}`;
        // 정정된 사건: 점은 흐리게, 글씨는 진한 바탕 위 흐린 글자로 (캔들 위에서도 읽히게)
        ctx.globalAlpha = 1;
        const lab2 = rich && e.type === 'reduce' ? `정리 ${fmtAxis(price)}${cumTxt || (e.pct != null ? ` ${e.pct}%` : '')}${e.corrected_by ? ' 정정됨' : ''}` : lab;
        labels.push({ x: x + 8 * k, y: y - LH() / 2, text: lab2, bg: e.corrected_by ? 'rgba(10,14,20,0.9)' : 'rgba(10,14,20,0.85)', fg: e.corrected_by ? 'rgba(255,204,51,0.6)' : C.reduce, anchor: { x, y, left: rich } });
      } else if (e.type === 'exit') {
        ctx.strokeStyle = C.bg; ctx.lineWidth = 5;
        const q = 5 * k; ctx.beginPath(); ctx.moveTo(x - q, y - q); ctx.lineTo(x + q, y + q); ctx.moveTo(x + q, y - q); ctx.lineTo(x - q, y + q); ctx.stroke();
        ctx.strokeStyle = C.exit; ctx.lineWidth = 2.5; ctx.stroke();
        if (rich) labels.push({ x: x + 9 * k, y: y - LH() / 2, text: `종료 ${fmtAxis(price)}`, bg: 'rgba(10,14,20,0.88)', fg: C.exit, anchor: { x, y, left: true } });
      }
      if (hl && hl.e === e) {
        ctx.globalAlpha = 1; ctx.strokeStyle = C.btc; ctx.lineWidth = 2; ctx.setLineDash([]);
        ctx.beginPath(); ctx.arc(x, y, 11 * k, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.restore();
      reserve(x, y, 7 * k); // 기호 자리 — 글씨가 덮지 않게
      hits.push({ x, y, tr, e });
    }
  }

  // 보기 리플레이: 평단 계단 — 진입·추가·정리(·그가 적은 평단) 때마다 바뀐 평단을 그때부터 다음 변화까지, 끝에 「평단 N」
  function drawAvg(ctx, tr, w) {
    const pts = [];
    for (const e of tr.events) {
      if (!evShown(tr, e) || e.corrected_by) continue;
      if (e.type === 'exit') { pts.push({ t: e.t, end: true }); break; }
      if (e.type === 'entry' || e.type === 'add' || e.type === 'reduce' || Number.isFinite(e.avg)) {
        const P = posAt(tr, e.t);
        if (P.avg != null && (!pts.length || pts[pts.length - 1].a !== P.avg)) pts.push({ t: e.t, a: P.avg, said: P.said });
      }
    }
    const segs = pts.filter(p => !p.end);
    if (!segs.length) return;
    const stopT = pts[pts.length - 1].end ? pts[pts.length - 1].t : R.now;
    ctx.save();
    ctx.strokeStyle = 'rgba(230,237,243,0.75)'; ctx.lineWidth = 1.3;
    let prevY = null;
    segs.forEach((p, i) => {
      const t1 = i + 1 < segs.length ? segs[i + 1].t : stopT;
      const x0 = barX(p.t), x1 = barX(t1), y = series.priceToCoordinate(p.a);
      if (x0 == null || x1 == null || y == null) { prevY = null; return; }
      ctx.setLineDash([6, 4]);
      ctx.beginPath(); ctx.moveTo(x0, Math.round(y) + 0.5); ctx.lineTo(Math.max(x0 + 2, x1), Math.round(y) + 0.5); ctx.stroke();
      if (prevY != null) { ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(Math.round(x0) + 0.5, prevY); ctx.lineTo(Math.round(x0) + 0.5, y); ctx.stroke(); }
      prevY = y;
    });
    ctx.restore();
  }

  // 내 스탑(리플레이 답): 적은 시각부터 다음 답까지 보라 점선
  function drawMine(ctx, w) {
    if (!R.trade) return;
    const steps = answers.steps(R.trade.id);
    const list = Object.keys(steps).map(Number).sort((a, b) => a - b).map(i => steps[i]).filter(a => Number.isFinite(a.now));
    if (R.draft && Number.isFinite(R.draft.stop)) list.push({ ...R.draft, now: R.now });
    let cur = null;
    const flush = until => {
      if (!cur) return;
      const x0 = barX(cur.now), x1 = until == null ? w : barX(until), y = series.priceToCoordinate(cur.stop);
      if (x0 == null || y == null) return;
      ctx.save(); ctx.strokeStyle = C.mine; ctx.lineWidth = 1.5; ctx.setLineDash([6, 4]);
      ctx.beginPath(); ctx.moveTo(x0, Math.round(y) + 0.5); ctx.lineTo(x1 ?? w, Math.round(y) + 0.5); ctx.stroke(); ctx.restore();
      tag(ctx, Math.max(0, x0) + 2, y + 3, '내 스탑 ' + fmtAxis(cur.stop), 'rgba(10,14,20,0.75)', C.mine);
    };
    for (const a of list) {
      if (!Number.isFinite(a.stop)) continue;
      flush(a.now); cur = a;
    }
    flush(null);
    // 내 판단 자리: 진입은 보라 ▲/▼ 테두리(「여기서 들어간다」면 그 시각, 아니면 그의 진입 시각), 나머지 행동은 작은 ◆
    // 가격은 그 시각 직전에 닫힌 봉의 종가 = 적을 때 보던 마지막 값
    const priceAt = t => { const i = indexAtOrBefore(t + KST - 1); return i >= 0 && i < shownLen ? S.bars[i].close : null; };
    const L = Object.fromEntries(SIZE3);
    Object.keys(steps).map(Number).sort((a, b) => a - b).forEach(i => {
      const a = steps[i];
      if (!a || a.act === 'hold' || a.act === 'skip' || (a.act !== 'enter' && a.act !== 'add' && a.act !== 'reduce' && a.act !== 'exit' && a.act !== 'tp')) return;
      const t = a.act === 'enter' ? (Number.isFinite(a.at_t) ? a.at_t : R.trade.events[0].t) : a.now;
      const px = priceAt(t); if (px == null) return;
      const x = barX(t), y = series.priceToCoordinate(px);
      if (x == null || y == null || x < -20 || x > w + 20) return;
      ctx.save(); ctx.strokeStyle = C.mine; ctx.fillStyle = 'rgba(199,125,255,0.25)'; ctx.lineWidth = 2; ctx.lineJoin = 'round';
      ctx.beginPath();
      if (a.act === 'enter') {
        const d = a.side === 'short' ? 1 : -1, q = 8 * k; // 숏 ▼ / 롱 ▲ — 그의 마커보다 조금 크게, 속은 비움
        ctx.moveTo(x, y + d * q); ctx.lineTo(x - q, y - d * q); ctx.lineTo(x + q, y - d * q); ctx.closePath();
      } else { const q = 5.5 * k; ctx.moveTo(x, y - q); ctx.lineTo(x + q, y); ctx.lineTo(x, y + q); ctx.lineTo(x - q, y); ctx.closePath(); }
      ctx.fill(); ctx.stroke(); ctx.restore();
      reserve(x, y, 8 * k);
      const txt = a.act === 'enter' ? `나 진입${a.size ? ` · ${L[a.size]}` : ''}` : `나 ${ACT_LABEL[a.act]}${a.size ? ` · ${L[a.size]}` : ''}`;
      tag(ctx, x + 10 * k, y - LH() / 2, txt, 'rgba(10,14,20,0.85)', C.mine, { x, y });
    });
  }

  // 차트 탭: 1초 리플레이 시작선 · 내 판정 (관점방 표시는 그리지 않는다)
  function drawQ(ctx, w, h) {
    if (!Q.t0) return;
    const x = timeToX(Math.floor((Q.t0 + KST) / sec()) * sec());
    if (x != null && x >= -2 && x <= w + 2) {
      vline(ctx, x, h, Q.on ? C.now : 'rgba(247,147,26,0.45)', [6, 4]);
      const lg = ui.legend, ty = lg.offsetHeight ? lg.offsetTop + lg.offsetHeight + 4 : 6; // 시세 표시 아래 (겹치지 않게)
      tag(ctx, Math.min(x + 3, w - 80 * k), ty, '1초 시작', C.now, C.bg);
    }
    for (const g of Q.guesses) {
      const gx = timeToX(Math.floor((g.t + KST) / sec()) * sec()), gy = series.priceToCoordinate(g.price);
      if (gx == null || gy == null || gx < -20 || gx > w + 20) continue;
      const col = g.k === '돌파' ? C.risk0 : C.down;
      ctx.save(); ctx.fillStyle = col; ctx.strokeStyle = C.bg; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(gx, gy, 5 * k, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); ctx.restore();
      tag(ctx, gx + 8 * k, gy - LH() / 2, g.k, 'rgba(10,14,20,0.85)', col);
    }
    // 가상 매매: 진입 ▲▼ · 청산 ■ + R
    for (const v of Q.vt ? [...Q.vtrades, Q.vt] : Q.vtrades) {
      // 롱 ▲ 초록 · 숏 ▼ 빨강 · 청산 ✕ 흰색 (12-08 브루스) — 글씨는 청산의 R만
      const pts = [[v.t, v.ep, '', v.dir > 0 ? C.up : C.down, v.dir > 0 ? 'up' : 'dn']];
      if (v.xt) pts.push([v.xt, v.xp, v.R == null ? '' : (v.R >= 0 ? '+' : '') + v.R.toFixed(2) + 'R', C.exit, 'x']);
      for (const [t, p, lab, col, shape] of pts) {
        const px = timeToX(Math.floor((t + KST) / sec()) * sec()), py = series.priceToCoordinate(p);
        if (px == null || py == null || px < -20 || px > w + 20) continue;
        // 작게: 진행 중인 봉을 가리지 않게 — 꼭짓점이 그 가격을 가리킨다
        ctx.save(); ctx.fillStyle = col; ctx.strokeStyle = col; ctx.lineJoin = 'round';
        if (shape === 'x') {
          ctx.lineWidth = 3.5; ctx.strokeStyle = C.bg;
          ctx.beginPath(); ctx.moveTo(px - 4, py - 4); ctx.lineTo(px + 4, py + 4); ctx.moveTo(px + 4, py - 4); ctx.lineTo(px - 4, py + 4); ctx.stroke();
          ctx.lineWidth = 1.8; ctx.strokeStyle = col; ctx.stroke();
        } else {
          const d = shape === 'up' ? 1 : -1; // ▲는 가격 아래에서 위를, ▼는 위에서 아래를 가리킨다
          ctx.beginPath(); ctx.moveTo(px, py + d * 1); ctx.lineTo(px - 6, py + d * 11); ctx.lineTo(px + 6, py + d * 11); ctx.closePath();
          ctx.lineWidth = 2; ctx.strokeStyle = C.bg; ctx.stroke(); ctx.fill(); // 어두운 테두리 — 같은 색 캔들 위에서도 보이게
        }
        if (lab) {
          ctx.font = "600 10px 'IBM Plex Mono', Menlo, monospace"; ctx.textBaseline = 'middle';
          ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(10,14,20,0.9)'; ctx.strokeText(lab, px + 7, py + 9);
          ctx.fillStyle = col; ctx.fillText(lab, px + 7, py + 9);
        }
        ctx.restore();
      }
    }
  }

  function draw(ctx, w, h) {
    setScale();
    hits = [];
    placed = []; labels = [];
    // 왼쪽 위 시세 표시(범례) 자리도 글씨가 피한다
    const lg = ui.legend; if (lg.offsetWidth) placed.push({ x: lg.offsetLeft - 2, y: lg.offsetTop - 2, w: lg.offsetWidth + 4, h: lg.offsetHeight + 4 });
    lastH = h; lastW = w;
    if (MODE === 'my') { postHits = []; drawQ(ctx, w, h); return; }
    // 고른 글의 시각
    if (panel.selT() != null) { const x = barX(panel.selT()); if (x != null && x >= 0 && x <= w) vline(ctx, x, h, 'rgba(51,212,255,0.55)', [3, 4]); }
    const r = ts.getVisibleLogicalRange();
    if (vault.trades.length && r && S.bars.length) {
      const lo = logicalToTime(Math.floor(r.from)) - KST - 86400, hi = logicalToTime(Math.ceil(r.to)) - KST + 86400;
      const vis = vault.trades.filter(tr => {
        if (!onChart(tr)) return false;
        const a = tr.events[0].t, b = Math.max(tr.events[tr.events.length - 1].t, nextTradeOpen(tr) ?? 0);
        if (b < lo || a > hi) return false;
        return !(blindOn() && a >= R.now && tr !== R.trade);
      });
      for (const tr of vis) if (on || (R.mode === 'watch' && tr === R.trade)) drawBand(ctx, tr, w, h); // 구간 색칠은 맨 아래
      for (const tr of vis) drawTrade(ctx, tr, w);
      if (R.mode === 'watch' && R.trade) drawAvg(ctx, R.trade, w);
      // 마커 글씨를 먼저(기호 바로 옆 자리 우선), 스탑 글씨는 그다음
      labels.sort((a, b) => (a.anchor ? 0 : 1) - (b.anchor ? 0 : 1));
      flushLabels(ctx);
    }
    drawMine(ctx, w);
    if (on) drawDots(ctx, w, h); else postHits = [];
    // 리플레이 「여기까지」
    if (R.trade) {
      const x = timeToX(R.now + KST - (R.now + KST) % sec());
      if (x != null && x >= -2 && x <= w + 2) {
        vline(ctx, x, h, R.blind ? C.now : 'rgba(247,147,26,0.45)', R.blind ? null : [6, 4]);
        tag(ctx, Math.min(x + 3, w - 80 * k), 6, R.mode === 'watch' ? '지금' : R.blind ? '여기까지' : '리플레이 위치', C.now, C.bg);
      }
    }
  }

  // 보기 리플레이: 가격축에 평단(흰) · 지금 걸린 스탑(주황) 숫자표
  const axisVal = kind => {
    if (R.mode !== 'watch' || !R.trade) return null;
    const P = posAt(R.trade, R.now);
    if (!P.opened || P.closed) return null;
    if (kind === 'avg') return P.avg || null;
    const seg = stopSegs(R.trade).filter(s => s.t0 <= R.now).pop();
    return seg ? seg.stop : null;
  };
  const axisTags = [['avg', '#e6edf3', C.bg], ['stop', C.stop, C.bg]].map(([kind, bg, fg]) => ({
    coordinate: () => { const v = axisVal(kind); return v == null ? -100 : (series.priceToCoordinate(v) ?? -100); },
    text: () => { const v = axisVal(kind); return v == null ? '' : fmtAxis(v); },
    textColor: () => fg, backColor: () => bg,
  }));
  const views = [{ zOrder: () => 'top', renderer: () => ({ draw: tg => tg.useMediaCoordinateSpace(({ context, mediaSize }) => draw(context, mediaSize.width, mediaSize.height)) }) }];
  series.attachPrimitive({
    attached: p => { requestUpdate = p.requestUpdate; },
    detached: () => { requestUpdate = () => {}; },
    updateAllViews: () => {},
    paneViews: () => views,
    priceAxisViews: () => axisTags,
    // 보이는 구간의 스탑 계단이 화면 밖으로 나가지 않게 가격축 범위에 넣는다
    // 단, 캔들 범위에서 15% 넘게 떨어진 스탑(장부 이상값일 가능성)은 넣지 않는다 — 캔들이 화면 밖으로 밀려나지 않게
    autoscaleInfo: (from, to) => {
      if (MODE === 'my' || !vault.trades.length || !S.bars.length || !shownLen) return null;
      const lo = logicalToTime(Math.floor(from)) - KST, hi = logicalToTime(Math.ceil(to)) - KST;
      let cmin = Infinity, cmax = -Infinity;
      for (let i = Math.max(0, Math.floor(from)), e = Math.min(shownLen - 1, Math.ceil(to)); i <= e; i++) {
        const b = S.bars[i]; if (b.low < cmin) cmin = b.low; if (b.high > cmax) cmax = b.high;
      }
      if (!Number.isFinite(cmin)) return null;
      const okLo = cmin * (1 - STOP_FAR), okHi = cmax * (1 + STOP_FAR);
      let mn = Infinity, mx = -Infinity;
      for (const tr of vault.trades) {
        if (!onChart(tr) || tr.events[0].t > hi) continue;
        if (blindOn() && tr !== R.trade && tr.events[0].t >= R.now) continue;
        for (const s of stopSegs(tr)) {
          if (s.t1 < lo || s.t0 > hi || s.stop < okLo || s.stop > okHi) continue;
          mn = Math.min(mn, s.stop); mx = Math.max(mx, s.stop);
        }
      }
      return Number.isFinite(mn) ? { priceRange: { minValue: mn, maxValue: mx } } : null;
    },
  });

  return {
    refresh: () => requestUpdate(),
    isOn: () => on,
    toggle() {
      on = !on;
      store.set(PREF_KEY, { ...store.get(PREF_KEY, {}), marks: on });
      $('markBtn').classList.toggle('on', on);
      requestUpdate();
    },
    // 글 점 탭: 맨 아래 줄 근처에서 가장 가까운 점
    hitPost(px, py) {
      if (py < lastH - 18 * k - 6) return null;
      let best = null, bd = 9 * k;
      for (const hh of postHits) { const d = Math.abs(px - hh.x); if (d < bd) { bd = d; best = hh.p; } }
      return best;
    },
    hitTest(px, py, tol = 14 * k) {
      let best = null, bd = tol;
      for (const hh of hits) { const d = Math.hypot(px - hh.x, py - hh.y); if (d < bd) { bd = d; best = hh; } }
      return best;
    },
    highlight(tr, e) { hl = tr && e ? { tr, e } : null; requestUpdate(); },
  };
})();

// ───────────────────────── 색 (트레이딩뷰 기본 10색에서 남보라를 빼고 흰색을 넣음)
const PALETTE = ['#ffffff', '#f23645', '#ff9800', '#ffeb3b', '#4caf50', '#089981', '#00bcd4', '#2962ff', '#9c27b0', '#e91e63'];
const DEFAULT_COLOR = { hline: C.hline, vline: C.hline, ray: C.ray, dot: C.dot, box: C.box, text: '#ffffff' };
const isHex = v => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
const colorOf = d => (isHex(d.c) ? d.c : DEFAULT_COLOR[d.type]);
// 밝은 바탕(흰·노랑 등)엔 어두운 글씨
function labelTextColor(hex) {
  const n = parseInt(hex.slice(1), 16);
  const lum = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.6 ? C.bg : '#ffffff';
}
// 도구별 마지막에 쓴 색
const toolColors = { ...DEFAULT_COLOR };
for (const [k, v] of Object.entries(store.get(PREF_KEY, {}).colors || {})) if (k in toolColors && isHex(v)) toolColors[k] = v;
function saveToolColors() { store.set(PREF_KEY, { ...store.get(PREF_KEY, {}), colors: toolColors }); }
// 굵기 3단계 (그림의 w: 1 얇게 · 2 중간 = 예전 굵기 · 3 두껍게) — 도구별 마지막에 쓴 굵기를 기억
const LINE_W = { 1: 1, 2: 1.5, 3: 3 }, DOT_R = { 1: 3, 2: 4.5, 3: 7 }, RAY_R = { 1: 2.5, 2: 3, 3: 4.5 };
const SIZE_TYPES = ['hline', 'vline', 'ray', 'dot', 'box'];
const toolSizes = { hline: 2, vline: 2, ray: 2, dot: 2, box: 2, ...(store.get(PREF_KEY, {}).sizes || {}) };
const sizeOf = d => ([1, 2, 3].includes(d.w) ? d.w : 2);
function saveToolSizes() { store.set(PREF_KEY, { ...store.get(PREF_KEY, {}), sizes: toolSizes }); }

// ───────────────────────── 그림 (시각·가격으로 저장 → 확대·스크롤·간격 변경에도 따라온다)
// 저장 형식: { id, type: 'hline'|'vline'|'ray'|'dot'|'box'|'text', p?, t?, p2?, t2?, c?, text? }  (t = 실제 UTC ms, c = 색 #rrggbb)
const TEXT_FONT = "600 13px 'Pretendard Variable', -apple-system, sans-serif";
const TEXT_MAX = 60;
const drawings = (() => {
  let list = (store.get(STORE_KEY, { drawings: [] }).drawings || []).filter(valid);
  let pending = null;   // 박스 첫 꼭짓점 {t, p}
  let preview = null;   // 박스 미리보기 둘째 꼭짓점 {t, p}
  let hot = null;       // 지우기 후보 id
  let sel = null;       // 수정 중인 그림 id
  let requestUpdate = () => {};
  // 되돌리기: 바꾸기 직전 목록을 쌓아 둔다 (최대 50단계, 새로고침하면 비워짐)
  let history = [];
  let onHistory = () => {};
  function snapshot() {
    history.push(JSON.stringify(list));
    if (history.length > 50) history.shift();
    onHistory(history.length);
  }
  const measure = document.createElement('canvas').getContext('2d');
  function textWidth(t) { measure.font = TEXT_FONT; return measure.measureText(t).width; }
  let axisViews = [];

  function valid(d) {
    if (!d || typeof d !== 'object' || typeof d.id !== 'string') return false;
    const num = v => typeof v === 'number' && isFinite(v);
    switch (d.type) {
      case 'hline': return num(d.p);
      case 'vline': return num(d.t);
      case 'ray': case 'dot': return num(d.p) && num(d.t);
      case 'box': return num(d.p) && num(d.t) && num(d.p2) && num(d.t2);
      case 'text': return num(d.p) && num(d.t) && typeof d.text === 'string' && d.text.trim().length > 0 && d.text.length <= 200;
      default: return false;
    }
  }
  function persist() {
    if (!store.set(STORE_KEY, { version: 1, drawings: list })) {
      toast('이 브라우저에 저장하지 못했습니다 (개인정보 보호 모드?) — 내보내기로 백업하세요', { error: true, ms: 6000 });
    }
    rebuildAxis();
    requestUpdate();
    $('drawCount').textContent = list.length;
  }

  // 가격축 라벨: 수평선·레이 / 시간축 라벨: 수직선
  let timeViews = [];
  function rebuildAxis() {
    timeViews = list.filter(d => d.type === 'vline').map(d => ({
      coordinate: () => cx(d) ?? -100,
      text: () => fmtChartTime(msToChart(d.t)),
      textColor: () => (hot === d.id ? '#ffffff' : labelTextColor(colorOf(d))),
      backColor: () => (hot === d.id ? C.erase : colorOf(d)),
    }));
    axisViews = list.filter(d => d.type === 'hline' || d.type === 'ray').map(d => {
      return {
        coordinate: () => series.priceToCoordinate(d.p) ?? -100,
        text: () => fmtAxis(d.p),
        textColor: () => (hot === d.id ? '#ffffff' : labelTextColor(colorOf(d))),
        backColor: () => (hot === d.id ? C.erase : colorOf(d)),
      };
    });
  }

  const cx = d => timeToX(msToChart(d.t));
  const cy = p => series.priceToCoordinate(p);

  function draw(ctx, w, h) {
    // 날짜 이동 표시
    if (S.jumpT != null) {
      const x = timeToX(S.jumpT);
      if (x != null && x >= 0 && x <= w) {
        ctx.save(); ctx.strokeStyle = C.jump; ctx.setLineDash([4, 4]); ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(Math.round(x) + 0.5, 0); ctx.lineTo(Math.round(x) + 0.5, h); ctx.stroke();
        ctx.restore();
      }
    }
    for (const d of list) drawOne(ctx, d, w, h, hot === d.id);
    const sd = sel && list.find(d => d.id === sel);
    if (sd) drawHandles(ctx, sd, w, h);
    if (pending) {
      const c = toolColors.box;
      const a = { type: 'dot', t: pending.t, p: pending.p, c };
      if (preview) drawOne(ctx, { type: 'box', t: pending.t, p: pending.p, t2: preview.t, p2: preview.p, c }, w, h, false, true);
      drawOne(ctx, a, w, h, false);
    }
  }

  function drawOne(ctx, d, w, h, isHot, ghost = false) {
    if (d.type === 'vline') {
      const x = cx(d); if (x == null) return;
      ctx.save();
      ctx.lineWidth = LINE_W[sizeOf(d)] + (isHot ? 1 : 0);
      ctx.strokeStyle = isHot ? C.erase : colorOf(d);
      ctx.beginPath(); ctx.moveTo(Math.round(x) + 0.5, 0); ctx.lineTo(Math.round(x) + 0.5, h); ctx.stroke();
      ctx.restore();
      return;
    }
    const y = cy(d.p);
    if (y == null) return;
    ctx.save();
    ctx.lineWidth = LINE_W[sizeOf(d)] + (isHot ? 1 : 0);
    const color = colorOf(d);
    switch (d.type) {
      case 'hline': {
        ctx.strokeStyle = isHot ? C.erase : color;
        ctx.beginPath(); ctx.moveTo(0, Math.round(y) + 0.5); ctx.lineTo(w, Math.round(y) + 0.5); ctx.stroke();
        break;
      }
      case 'ray': {
        const x = cx(d); if (x == null) break;
        const col = isHot ? C.erase : color;
        ctx.strokeStyle = col; ctx.fillStyle = col;
        const yy = Math.round(y) + 0.5;
        ctx.beginPath(); ctx.moveTo(Math.max(x, -10), yy); ctx.lineTo(w, yy); ctx.stroke();
        ctx.beginPath(); ctx.arc(x, y, RAY_R[sizeOf(d)], 0, Math.PI * 2); ctx.fill();
        break;
      }
      case 'dot': {
        const x = cx(d); if (x == null) break;
        ctx.fillStyle = isHot ? C.erase : color;
        ctx.strokeStyle = C.bg; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(x, y, DOT_R[sizeOf(d)] + (isHot ? 1.5 : 0), 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        break;
      }
      case 'box': {
        const x1 = cx(d), x2 = timeToX(msToChart(d.t2)), y2 = cy(d.p2);
        if (x1 == null || x2 == null || y2 == null) break;
        const l = Math.min(x1, x2), r = Math.max(x1, x2), t = Math.min(y, y2), b = Math.max(y, y2);
        ctx.strokeStyle = isHot ? C.erase : color;
        if (ghost) ctx.setLineDash([4, 3]);
        ctx.strokeRect(Math.round(l) + 0.5, Math.round(t) + 0.5, Math.round(r - l), Math.round(b - t));
        break;
      }
      case 'text': {
        const x = cx(d); if (x == null) break;
        ctx.font = TEXT_FONT; ctx.textBaseline = 'middle';
        // 캔들 위에서도 읽히게 옅은 어두운 바탕
        const tw = textWidth(d.text);
        ctx.fillStyle = 'rgba(10,14,20,0.6)';
        ctx.fillRect(x + 1, y - 10, tw + 6, 20);
        ctx.fillStyle = isHot ? C.erase : color;
        ctx.fillText(d.text, x + 4, y);
        break;
      }
    }
    ctx.restore();
  }

  // 수정 손잡이: 박스는 네 꼭짓점, 레이·점·글은 시작점, 수평선·수직선은 화면 가운데 한 점
  function handlesOf(d, w, h) {
    if (d.type === 'vline') { const x = cx(d); return x == null ? [] : [{ x, y: h / 2, tk: 't', pk: null }]; }
    const y = cy(d.p); if (y == null) return [];
    if (d.type === 'hline') return [{ x: w / 2, y, tk: null, pk: 'p' }];
    const x = cx(d); if (x == null) return [];
    if (d.type !== 'box') return [{ x, y, tk: 't', pk: 'p' }];
    const x2 = timeToX(msToChart(d.t2)), y2 = cy(d.p2);
    if (x2 == null || y2 == null) return [];
    return [
      { x, y, tk: 't', pk: 'p' }, { x: x2, y, tk: 't2', pk: 'p' },
      { x, y: y2, tk: 't', pk: 'p2' }, { x: x2, y: y2, tk: 't2', pk: 'p2' },
    ];
  }
  function drawHandles(ctx, d, w, h) {
    ctx.save();
    ctx.fillStyle = C.bg; ctx.strokeStyle = C.btc; ctx.lineWidth = 2;
    for (const hd of handlesOf(d, w, h)) {
      ctx.beginPath(); ctx.arc(hd.x, hd.y, 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
  }

  // 지우기용: 탭 위치에서 가장 가까운 그림 (px 거리)
  function hitTest(px, py, tol = 16, only = null) {
    let best = null, bestD = tol;
    for (const d of only ? list.filter(x => x.id === only) : list) {
      if (d.type === 'vline') {
        const x = cx(d);
        if (x != null && Math.abs(px - x) < bestD) { bestD = Math.abs(px - x); best = d; }
        continue;
      }
      const y = cy(d.p); if (y == null) continue;
      let dist = Infinity;
      if (d.type === 'hline') dist = Math.abs(py - y);
      else if (d.type === 'dot') { const x = cx(d); if (x != null) dist = Math.hypot(px - x, py - y); }
      else if (d.type === 'ray') {
        const x = cx(d); if (x == null) continue;
        dist = px >= x ? Math.abs(py - y) : Math.hypot(px - x, py - y);
      } else if (d.type === 'text') {
        const x = cx(d); if (x == null) continue;
        const l = x, r = x + 4 + textWidth(d.text), t = y - 9, b = y + 9;
        dist = Math.hypot(Math.max(l - px, 0, px - r), Math.max(t - py, 0, py - b));
      } else if (d.type === 'box') {
        const x1 = cx(d), x2 = timeToX(msToChart(d.t2)), y2 = cy(d.p2);
        if (x1 == null || x2 == null || y2 == null) continue;
        const l = Math.min(x1, x2), r = Math.max(x1, x2), t = Math.min(y, y2), b = Math.max(y, y2);
        const inside = px >= l && px <= r && py >= t && py <= b;
        const edge = Math.min(
          px >= l - tol && px <= r + tol ? Math.min(Math.abs(py - t), Math.abs(py - b)) : Infinity,
          py >= t - tol && py <= b + tol ? Math.min(Math.abs(px - l), Math.abs(px - r)) : Infinity,
        );
        dist = inside ? Math.min(edge, tol - 1) : edge; // 안쪽 탭도 지울 수 있게, 선은 우선
      }
      if (dist < bestD) { bestD = dist; best = d; }
    }
    return best;
  }

  const paneView = {
    zOrder: () => 'top',
    renderer: () => ({
      draw: target => target.useMediaCoordinateSpace(({ context, mediaSize }) => draw(context, mediaSize.width, mediaSize.height)),
    }),
  };
  const paneViews = [paneView];
  const primitive = {
    attached: p => { requestUpdate = p.requestUpdate; },
    detached: () => { requestUpdate = () => {}; },
    updateAllViews: () => {},
    paneViews: () => paneViews,
    priceAxisViews: () => axisViews,
    timeAxisViews: () => timeViews,
  };
  series.attachPrimitive(primitive);
  rebuildAxis();
  $('drawCount').textContent = list.length;

  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  return {
    refresh: () => requestUpdate(),
    all: () => list.slice(),
    count: () => list.length,
    // 1초 리플레이 중에 그린 그림은 그 문제(시작 시각 q)에 묶인다 → 다른 문제를 시작하면 지운다
    add(d) {
      snapshot();
      const w = SIZE_TYPES.includes(d.type) && d.w == null ? { w: toolSizes[d.type] || 2 } : {};
      list.push({ id: newId(), ...d, ...w, ...(Q.on && Q.t0 ? { q: Q.t0 } : {}) }); persist();
    },
    dropOtherQ(t0) {
      const n = list.filter(d => d.q && d.q !== t0).length;
      if (!n) return 0;
      snapshot(); list = list.filter(d => !(d.q && d.q !== t0)); hot = null; sel = null; persist();
      return n;
    },
    remove(id) { snapshot(); list = list.filter(d => d.id !== id); hot = null; if (sel === id) sel = null; persist(); },
    snapshot,
    undo() {
      if (!history.length) return false;
      list = JSON.parse(history.pop()).filter(valid);
      hot = null;
      persist();
      onHistory(history.length);
      return true;
    },
    onHistory(cb) { onHistory = cb; cb(history.length); },
    get: id => list.find(d => d.id === id) || null,
    // 끄는 동안은 그리기만 다시 하고, 손을 뗄 때 save()로 저장
    patch(id, fields) { const d = list.find(x => x.id === id); if (d) { Object.assign(d, fields); requestUpdate(); } },
    save: () => persist(),
    setSel(id) { sel = id; requestUpdate(); },
    getSel: () => sel,
    handleAt(px, py, w, h, tol) {
      const d = sel && list.find(x => x.id === sel); if (!d) return null;
      let best = null, bestD = tol;
      for (const hd of handlesOf(d, w, h)) { const dist = Math.hypot(px - hd.x, py - hd.y); if (dist < bestD) { bestD = dist; best = hd; } }
      return best;
    },
    clear() { snapshot(); list = []; sel = null; persist(); },
    importMany(arr) {
      snapshot();
      const have = new Set(list.map(d => d.id));
      let added = 0, bad = 0;
      for (const d of arr) {
        if (!valid(d)) { bad++; continue; }
        if (have.has(d.id)) continue;
        const clean = { id: d.id, type: d.type };
        if (d.p != null) clean.p = d.p;
        if (d.t != null) clean.t = d.t;
        if (d.type === 'box') { clean.p2 = d.p2; clean.t2 = d.t2; }
        if (isHex(d.c)) clean.c = d.c;
        if (d.type === 'text') clean.text = d.text;
        list.push(clean); have.add(d.id); added++;
      }
      if (!added) { history.pop(); onHistory(history.length); }
      persist();
      return { added, bad };
    },
    hitTest,
    setPending(p) { pending = p; preview = null; requestUpdate(); },
    getPending: () => pending,
    setPreview(p) { preview = p; requestUpdate(); },
    setHot(id) { if (hot !== id) { hot = id; rebuildAxis(); requestUpdate(); } },
  };
})();

// ───────────────────────── 도구 (버튼 → 탭 1번 / 박스는 2번 → 다시 커서로)
let tool = null;
const HINTS = {
  hline: '수평선 — 가격 위치를 탭하세요',
  vline: '수직선 — 시각(봉) 위치를 탭하세요',
  dot: '점 — 찍을 위치를 탭하세요',
  ray: '레이 — 시작점을 탭하세요 (오른쪽으로 뻗음)',
  box: '박스 — 첫 꼭짓점을 탭하세요',
  box2: '박스 — 반대쪽 꼭짓점을 탭하세요',
  erase: '지우기 — 지울 그림을 탭하세요',
  text: '텍스트 — 넣을 위치를 탭하세요',
  edit: '끌어서 이동 · ○로 크기 조절',
  editText: '끌어서 이동',
};

function setTool(t) {
  if (t) select(null);
  tool = t;
  drawings.setPending(null);
  drawings.setHot(null);
  document.querySelectorAll('#tools .tool[data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === t));
  showHint(t ? HINTS[t] : null);
}
function showHint(text) {
  ui.hint.classList.toggle('show', !!text);
  ui.hint.classList.toggle('erase', tool === 'erase');
  ui.hintText.textContent = text || '';
  $('hintDelete').hidden = !drawings.getSel();
  const sd0 = drawings.getSel() && drawings.get(drawings.getSel());
  $('hintEditText').hidden = !(sd0 && sd0.type === 'text');
  $('hintCancel').textContent = drawings.getSel() ? '완료' : '취소';
  renderSwatches();
}

// 색 고르기: 도구를 고른 상태면 새로 그릴 색, 그림을 선택한 상태면 그 그림의 색
function renderSwatches() {
  const box = $('swatches');
  const sd = drawings.getSel() && drawings.get(drawings.getSel());
  const type = sd ? sd.type : (tool && tool !== 'erase' ? tool : null);
  box.hidden = !type;
  if (!type) return;
  const cur = sd ? colorOf(sd) : toolColors[type];
  box.innerHTML = '';
  for (const c of PALETTE) {
    const b = document.createElement('button');
    b.className = 'sw' + (c.toLowerCase() === cur.toLowerCase() ? ' on' : '');
    b.style.background = c;
    b.title = c;
    b.addEventListener('click', () => {
      toolColors[type] = c; saveToolColors();
      const id = drawings.getSel();
      if (id) { drawings.snapshot(); drawings.patch(id, { c }); drawings.save(); }
      drawings.refresh();
      renderSwatches();
    });
    box.appendChild(b);
  }
  if (!SIZE_TYPES.includes(type)) return;
  const curW = sd ? sizeOf(sd) : toolSizes[type];
  const sep = document.createElement('span'); sep.className = 'sz-sep'; box.appendChild(sep);
  for (const s of [1, 2, 3]) {
    const b = document.createElement('button');
    b.className = 'szb' + (s === curW ? ' on' : '');
    b.title = ['', '얇게', '중간', '두껍게'][s];
    const i = document.createElement('i');
    if (type === 'dot') { const r = DOT_R[s] * 2; i.style.cssText = `width:${r}px;height:${r}px;border-radius:50%`; }
    else i.style.cssText = `width:16px;height:${LINE_W[s]}px`;
    b.appendChild(i);
    b.addEventListener('click', () => {
      toolSizes[type] = s; saveToolSizes();
      const id = drawings.getSel();
      if (id) { drawings.snapshot(); drawings.patch(id, { w: s }); drawings.save(); }
      drawings.refresh();
      renderSwatches();
    });
    box.appendChild(b);
  }
}

// 그림 선택(수정 모드): 선택 중엔 차트 끌기·확대를 잠가서 손가락이 그림만 움직이게 한다
function select(id) {
  if (id === drawings.getSel()) return;
  drawings.setSel(id);
  chart.applyOptions({ handleScroll: !id, handleScale: !id });
  if (id) { tool = null; document.querySelectorAll('#tools .tool').forEach(b => b.classList.remove('on')); }
  showHint(id ? editHint() : null);
}
function editHint() {
  const d = drawings.getSel() && drawings.get(drawings.getSel());
  return d && d.type === 'box' ? HINTS.edit : HINTS.editText; // 크기 조절은 박스만
}

document.querySelectorAll('#tools .tool[data-tool]').forEach(b => {
  b.addEventListener('click', () => setTool(tool === b.dataset.tool ? null : b.dataset.tool));
});

// 되돌리기
function undo() {
  const sid = drawings.getSel();
  if (!drawings.undo()) { toast('되돌릴 것이 없습니다', { ms: 1500 }); return; }
  if (sid && !drawings.get(sid)) select(null);
  else if (sid) showHint(editHint());
}
$('undoBtn').addEventListener('click', undo);
drawings.onHistory(n => { $('undoBtn').disabled = !n; });

// 텍스트 입력창 (새로 넣기 / 고치기)
let textCtx = null; // { mode: 'new', pt, c } | { mode: 'edit', id }
function openTextModal(ctx, value) {
  textCtx = ctx;
  $('textInput').value = value || '';
  openModal('textModal');
  setTimeout(() => $('textInput').focus(), 0);
}
function commitText() {
  const v = $('textInput').value.trim().slice(0, TEXT_MAX);
  closeModal($('textModal'));
  const ctx = textCtx; textCtx = null;
  if (!ctx || !v) return;
  if (ctx.mode === 'new') drawings.add({ type: 'text', t: ctx.pt.t, p: ctx.pt.p, c: ctx.c, text: v });
  else if (drawings.get(ctx.id) && drawings.get(ctx.id).text !== v) {
    drawings.snapshot(); drawings.patch(ctx.id, { text: v }); drawings.save();
  }
}
$('textOk').addEventListener('click', commitText);
$('textInput').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); commitText(); } });
$('hintEditText').addEventListener('click', () => {
  const d = drawings.get(drawings.getSel());
  if (d && d.type === 'text') openTextModal({ mode: 'edit', id: d.id }, d.text);
});
$('hintCancel').addEventListener('click', () => { R.pick = false; Q.picking = false; Q.vpick = null; select(null); setTool(null); });
$('hintDelete').addEventListener('click', () => { const id = drawings.getSel(); select(null); if (id) drawings.remove(id); });

function pointAt(x, y) {
  if (!S.bars.length) return null;
  const p = series.coordinateToPrice(y);
  const l = ts.coordinateToLogical(x);
  if (p == null || l == null) return null;
  return { t: chartToMs(logicalToTime(l)), p: Math.round(p * 100) / 100 };
}

// 탭 처리는 직접 한다: 차트 자체 click은 0.5초 안의 두 번째 클릭을 더블클릭 대기로 삼켜서
// 박스 두 꼭짓점을 빨리 찍으면 빠진다.
const chartEl = $('chart');
const taps = new Map(); // pointerId → {x, y, t}
let multiTouch = false;
let drag = null; // {id, pointerId, handle|null, start:{l,p}, orig}
function localXY(e) {
  const r = chartEl.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top, w: r.width - chart.priceScale('right').width(), h: r.height - ts.height() };
}
chartEl.addEventListener('pointerdown', e => {
  taps.set(e.pointerId, { x: e.clientX, y: e.clientY, t: performance.now() });
  if (taps.size > 1) { multiTouch = true; drag = null; return; }
  const sid = drawings.getSel();
  if (!sid || tool) return;
  const { x, y, w, h } = localXY(e);
  const tol = e.pointerType === 'mouse' ? 10 : 22;
  const handle = drawings.handleAt(x, y, w, h, tol);
  if (!handle && !drawings.hitTest(x, y, tol, sid)) return;
  const l = ts.coordinateToLogical(x), p = series.coordinateToPrice(y);
  if (l == null || p == null) return;
  drag = { id: sid, pointerId: e.pointerId, handle, start: { l, p }, orig: { ...drawings.get(sid) }, moved: false };
  try { chartEl.setPointerCapture(e.pointerId); } catch {}
}, true);
chartEl.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.pointerId) return;
  const { x, y } = localXY(e);
  const l = ts.coordinateToLogical(x), p = series.coordinateToPrice(y);
  if (l == null || p == null) return;
  if (!drag.moved) drawings.snapshot(); // 끌기 한 번 = 되돌리기 한 단계
  drag.moved = true;
  const o = drag.orig, round = v => Math.round(v * 100) / 100;
  if (drag.handle) {
    // 손잡이: 그 꼭짓점만 손가락 위치로
    const f = drag.handle.pk ? { [drag.handle.pk]: round(p) } : {};
    if (drag.handle.tk) f[drag.handle.tk] = chartToMs(logicalToTime(l));
    drawings.patch(drag.id, f);
  } else {
    // 몸통: 가격·봉 개수만큼 통째로 이동
    const dp = p - drag.start.p, dl = Math.round(l - drag.start.l);
    const shiftT = t => chartToMs(logicalToTime(timeToLogical(msToChart(t)) + dl));
    const f = o.p != null ? { p: round(o.p + dp) } : {};
    if (o.t != null) f.t = shiftT(o.t);
    if (o.type === 'box') { f.p2 = round(o.p2 + dp); f.t2 = shiftT(o.t2); }
    drawings.patch(drag.id, f);
  }
}, true);
const endTap = e => {
  if (drag && e.pointerId === drag.pointerId) {
    const moved = drag.moved;
    drag = null;
    if (moved) { drawings.save(); taps.delete(e.pointerId); return; }
  }
  const d = taps.get(e.pointerId);
  taps.delete(e.pointerId);
  if (!d) return;
  const wasMulti = multiTouch;
  if (!taps.size) multiTouch = false;
  if (e.type !== 'pointerup' || wasMulti || (e.pointerType === 'mouse' && e.button !== 0)) return;
  if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8 || performance.now() - d.t > 600) return; // 끌기·길게 누르기는 탭 아님
  const r = chartEl.getBoundingClientRect();
  const x = e.clientX - r.left, y = e.clientY - r.top;
  const paneW = r.width - chart.priceScale('right').width(), paneH = r.height - ts.height();
  if (x < 0 || y < 0 || x > paneW || y > paneH) return; // 축 위 탭은 무시
  onTap(x, y);
};
chartEl.addEventListener('pointerup', endTap, true);
chartEl.addEventListener('pointercancel', endTap, true);

function onTap(x, y) {
  if (Q.picking) { const pt = pointAt(x, y); if (pt) q.start(pt.t / 1000); return; } // 1초 리플레이: 시작할 봉
  if (Q.vpick) { const pt = pointAt(x, y); q.vtPicked(pt ? pt.p : null); return; } // 가상 주문: 스탑·타겟 자리
  if (R.pick) { replay.pickAt(y); return; } // 리플레이: 내 스탑 자리 찍기
  if (!tool) {
    // 도구 없이 탭: 그림을 고르면 수정 모드, 매매 마커면 원문 카드, 빈 곳이면 해제
    const sid = drawings.getSel();
    if (sid && drawings.hitTest(x, y, 22, sid)) return;
    const hit = drawings.hitTest(x, y, 18);
    if (!hit && !sid) {
      const pp = marks.hitPost(x, y); if (pp) { panel.select(pp.id); return; }
      const m = marks.hitTest(x, y); if (m) { openCard(m.tr, m.e); return; }
    }
    select(hit ? hit.id : null);
    return;
  }
  if (tool === 'erase') {
    const hit = drawings.hitTest(x, y);
    if (hit) { drawings.remove(hit.id); setTool(null); }
    else toast('여기엔 지울 그림이 없습니다', { ms: 1500 });
    return;
  }
  const pt = pointAt(x, y);
  if (!pt) return;
  const c = toolColors[tool];
  if (tool === 'hline') drawings.add({ type: 'hline', p: pt.p, c });
  else if (tool === 'vline') drawings.add({ type: 'vline', t: pt.t, c });
  else if (tool === 'dot') drawings.add({ type: 'dot', t: pt.t, p: pt.p, c });
  else if (tool === 'ray') drawings.add({ type: 'ray', t: pt.t, p: pt.p, c });
  else if (tool === 'text') { setTool(null); openTextModal({ mode: 'new', pt, c }, ''); return; }
  else if (tool === 'box') {
    const first = drawings.getPending();
    if (!first) { drawings.setPending(pt); showHint(HINTS.box2); return; }
    if (first.t === pt.t && first.p === pt.p) return;
    drawings.add({ type: 'box', t: first.t, p: first.p, t2: pt.t, p2: pt.p, c });
  }
  setTool(null);
}

function refreshAll() { drawings.refresh(); marks.refresh(); }

// ───────────────────────── A안: 암호화된 글·장부 풀기 (PBKDF2-SHA256 → AES-GCM, tools/encrypt_data.py와 짝)
// 봉투: { v:1, alg:'AES-256-GCM', kdf:'PBKDF2-SHA256', iter, salt, iv, ct }  (base64, ct는 암호문+태그)
const b64d = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const b64e = u8 => { let s = ''; for (const b of u8) s += String.fromCharCode(b); return btoa(s); };

async function loadEnvelopes() {
  const get = async name => {
    const r = await fetch(`data/${name}.enc`, { cache: 'no-cache' });
    if (!r.ok) return null;
    try { return await r.json(); } catch { return null; }
  };
  const [posts, trades] = await Promise.all([get('posts'), get('trades')]);
  const ok = e => e && e.v === 1 && e.salt && e.iv && e.ct && Number.isFinite(e.iter);
  return ok(posts) && ok(trades) ? { posts, trades } : null;
}
async function deriveKey(pw, env) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: b64d(env.salt), iterations: env.iter },
    base, { name: 'AES-GCM', length: 256 }, true, ['decrypt']);
}
async function openEnvelope(key, env) {
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64d(env.iv) }, key, b64d(env.ct));
  return JSON.parse(new TextDecoder().decode(pt));
}
const sameKdf = E => E.posts.salt === E.trades.salt && E.posts.iter === E.trades.iter;

async function unlockWithPassword(pw, remember) {
  const E = vault.enc;
  if (!window.crypto || !crypto.subtle) throw new Error('이 주소에서는 브라우저 암호 기능을 쓸 수 없습니다 (https 또는 localhost 필요)');
  const k1 = await deriveKey(pw, E.posts);
  const k2 = sameKdf(E) ? k1 : await deriveKey(pw, E.trades);
  const posts = await openEnvelope(k1, E.posts);
  const trades = await openEnvelope(k2, E.trades);
  if (remember && k1 === k2) {
    const raw = new Uint8Array(await crypto.subtle.exportKey('raw', k1));
    store.set(KEY_KEY, { salt: E.posts.salt, key: b64e(raw) });
  }
  setVault(posts, trades, 'enc');
}
async function unlockWithSaved() {
  const E = vault.enc, saved = store.get(KEY_KEY, null);
  if (!saved || saved.salt !== E.posts.salt || !sameKdf(E) || !window.crypto || !crypto.subtle) return false;
  try {
    const key = await crypto.subtle.importKey('raw', b64d(saved.key), { name: 'AES-GCM' }, false, ['decrypt']);
    setVault(await openEnvelope(key, E.posts), await openEnvelope(key, E.trades), 'enc');
    return true;
  } catch {
    store.del(KEY_KEY); // 파일이 새 비번으로 바뀌었으면 기억한 키는 버린다
    return false;
  }
}

async function initVault() {
  if (new URLSearchParams(location.search).has('sample')) {
    try {
      const [p, t] = await Promise.all([fetchJson('docs/sample_posts.json'), fetchJson('docs/sample_trades.json')]);
      setVault(p, t, 'sample');
    } catch (e) { toast('샘플을 읽지 못했습니다', { error: true, detail: e.message }); }
    return;
  }
  let env = null;
  try { env = await loadEnvelopes(); } catch { env = null; }
  if (env) {
    vault.enc = env;
    if (!(await unlockWithSaved())) panel.build();
    return;
  }
  const local = store.get(LOCAL_KEY, null);
  if (local && Array.isArray(local.posts)) { setVault(local.posts, local.trades, 'file'); return; }
  panel.build();
}

// B안: 파일 가져오기 (posts.json · trades.json, 한 번에 둘 다 골라도 됨)
$('vaultFile').addEventListener('change', async e => {
  const files = [...e.target.files]; e.target.value = '';
  if (!files.length) return;
  let posts = vault.source === 'file' ? vault.posts : null, trades = vault.source === 'file' ? vault.trades : null;
  try {
    for (const f of files) {
      const d = JSON.parse(await f.text());
      if (d && !Array.isArray(d) && (d.posts || d.trades)) { posts = d.posts || posts; trades = d.trades || trades; continue; }
      if (!Array.isArray(d)) throw new Error(`${f.name}: 배열이 아닙니다`);
      if (d.length && Array.isArray(d[0].events)) trades = d; else posts = d;
    }
  } catch (err) { toast('파일을 읽지 못했습니다', { error: true, detail: err.message }); return; }
  setVault(posts || [], trades || [], 'file');
  const saved = store.set(LOCAL_KEY, { posts: posts || [], trades: trades || [] });
  toast(`글 ${vault.posts.length}개 · 매매 ${vault.trades.length}개를 가져왔습니다${saved ? '' : ' (이 기기에 저장은 못 함 — 새로 열면 다시 가져오기)'}`, { ms: 5000 });
});

function openLock() {
  $('lockPw').value = '';
  openModal('lockModal');
  setTimeout(() => $('lockPw').focus(), 0);
}
async function doUnlock() {
  const pw = $('lockPw').value;
  if (!pw) return;
  $('lockOk').disabled = true; $('lockOk').textContent = '여는 중…';
  try {
    await unlockWithPassword(pw, $('lockRemember').checked);
    closeModal($('lockModal'));
    toast(`글 ${vault.posts.length}개 · 매매 ${vault.trades.length}개를 열었습니다`);
  } catch (e) {
    toast(e.name === 'OperationError' ? '비밀번호가 맞지 않습니다' : '열지 못했습니다', { error: true, detail: e.name === 'OperationError' ? '' : e.message });
  } finally {
    $('lockOk').disabled = false; $('lockOk').textContent = '열기';
    $('lockPw').value = '';
  }
}
$('lockOk').addEventListener('click', doUnlock);
$('lockPw').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); doUnlock(); } });

// ───────────────────────── 관점 패널 (posts 타임라인 — 원문 그대로, 줄바꿈 유지)
const panel = (() => {
  const body = $('postList'), empty = $('sideEmpty');
  const prefs0 = store.get(PREF_KEY, {});
  let filter = ['all', 'view', 'signal'].includes(prefs0.filter) ? prefs0.filter : 'all';
  let q = '';
  let items = [];      // {p, el} — 시간순
  let sel = null;      // 고른 글 id
  let near = null;
  let follow = prefs0.follow !== false;
  let holdUntil = 0;   // 손으로 목록을 움직인 직후엔 따라가기를 잠깐 멈춘다
  let followQueued = false;

  $('followChk').checked = follow;
  document.querySelectorAll('#kindChips button').forEach(b => b.classList.toggle('on', b.dataset.f === filter));

  // 적용 중인 공지 (posts의 `notice`: main | change) — 그 시각 이전의 마지막 main + 그 뒤의 change 전부
  const nbox = $('noticeBox');
  let notices = [], nbKey = '', nbOpen = prefs0.noticeOpen !== false;
  function activeNotices(T) {
    let i0 = -1;
    for (let i = 0; i < notices.length && notices[i].t <= T; i++) if (notices[i].notice === 'main') i0 = i;
    if (i0 < 0) return notices.filter(p => p.t <= T); // main 이전의 change만 있는 경우
    return notices.slice(i0).filter(p => p.t <= T);
  }
  function refT() {
    if (blindOn()) { // 블라인드 — 보이는 글까지만 (shown 조건과 같다)
      let T = -Infinity;
      for (const p of notices) if (p.t < R.now || p.t <= R.shownT) T = p.t;
      return T;
    }
    if (!S.bars.length) return -Infinity;
    const r = ts.getVisibleLogicalRange(); if (!r) return -Infinity;
    return logicalToTime((r.from + r.to) / 2) - KST;
  }
  function renderNotice() {
    if (!notices.length) { nbox.hidden = true; nbKey = ''; return; }
    const list = activeNotices(refT());
    const key = list.map(p => p.id).join(',');
    if (key === nbKey) return;
    nbKey = key;
    nbox.hidden = !list.length;
    if (!list.length) { nbox.innerHTML = ''; return; }
    const d = document.createElement('details');
    d.className = 'notice-box-in';
    d.open = nbOpen;
    d.innerHTML = `<summary>📌 적용 중인 공지 ${list.length} <span class="nb-arrow">${nbOpen ? '▾' : '▸'}</span></summary>`;
    for (const p of list) {
      const it = document.createElement('div');
      it.className = 'nb-item' + (p.notice === 'change' ? ' chg' : '');
      it.dataset.id = p.id;
      it.innerHTML = `<div class="nb-h">${fmtUtc(p.t)} · ${p.notice === 'main' ? '운용 공지' : '변경·보탬'}</div>`;
      const tx = document.createElement('div');
      tx.className = 'nb-tx';
      tx.textContent = p.text; // 원문 그대로
      it.appendChild(tx);
      d.appendChild(it);
    }
    d.addEventListener('toggle', () => {
      nbOpen = d.open;
      d.querySelector('.nb-arrow').textContent = nbOpen ? '▾' : '▸';
      store.set(PREF_KEY, { ...store.get(PREF_KEY, {}), noticeOpen: nbOpen });
    });
    nbox.innerHTML = '';
    nbox.appendChild(d);
  }
  nbox.addEventListener('click', e => {
    const it = e.target.closest('.nb-item'); if (!it) return;
    if (!blindOn()) select(it.dataset.id);
  });

  const matchKind = p => filter === 'all' || (filter === 'view' ? p.kind === 'view' : p.kind === 'signal' || p.kind === 'risk');
  const shown = p => !blindOn() || p.t < R.now || p.t <= R.shownT;

  function emptyState() {
    empty.innerHTML = '';
    let html;
    if (vault.enc && !vault.posts.length) {
      html = `<b>🔒 글·장부가 잠겨 있습니다.</b><br>비밀번호를 넣으면 이 브라우저 안에서만 풀립니다. 차트는 비밀번호 없이도 그대로 볼 수 있습니다.
        <div class="row"><button class="btn accent" data-act="lock">비밀번호 입력</button></div>`;
    } else if (!vault.posts.length) {
      html = `<b>관점방 글·장부 파일이 아직 없습니다.</b><br>
        장부 세션이 암호화 파일(<code>data/posts.enc</code>·<code>data/trades.enc</code>)을 올리면 비밀번호로 열립니다.
        지금은 기기에 있는 <code>posts.json</code>·<code>trades.json</code>을 직접 넣거나(B안), 가짜 샘플로 화면을 볼 수 있습니다.
        <div class="row"><button class="btn accent" data-act="file">파일 가져오기</button><button class="btn" data-act="sample">샘플로 보기</button></div>`;
    } else return false;
    empty.innerHTML = html;
    empty.querySelector('[data-act=lock]')?.addEventListener('click', openLock);
    empty.querySelector('[data-act=file]')?.addEventListener('click', () => $('vaultFile').click());
    empty.querySelector('[data-act=sample]')?.addEventListener('click', () => { location.search = '?sample=1'; });
    return true;
  }

  function el(p) {
    const d = document.createElement('div');
    const kind = KIND_LABEL[p.kind] ? p.kind : 'chat';
    d.className = `post k-${kind}`;
    d.style.setProperty('--k', `var(--k-${kind})`);
    d.dataset.id = p.id;
    const tr = p.trade && vault.trade.get(p.trade);
    d.innerHTML = `<div class="ph"><span>${fmtUtc(p.t)}</span><span class="kd">${KIND_LABEL[kind]}</span>${tr ? `<button class="tr" title="이 매매 보기">${esc(tr.id)}</button>` : ''}</div>`;
    const tx = document.createElement('div');
    tx.className = 'tx' + (p.photo ? ' photo' : '');
    tx.textContent = p.photo ? '📷 사진(내보내기에 없음)' : p.text; // 원문 그대로 — 고치거나 줄이지 않는다
    d.appendChild(tx);
    return d;
  }

  function build() {
    const has = vault.posts.length > 0;
    body.hidden = !has;
    empty.hidden = !emptyState();
    $('sampleBadge').innerHTML = vault.source === 'sample' ? ' <span class="badge-sample">샘플</span>' : '';
    body.innerHTML = '';
    items = [];
    notices = vault.posts.filter(p => p.notice === 'main' || p.notice === 'change');
    nbKey = '';
    if (!has) { $('sideCount').textContent = ''; dotList = []; renderNotice(); return; }
    const ql = q.trim().toLowerCase();
    const frag = document.createDocumentFragment();
    for (const p of vault.posts) {
      if (!matchKind(p)) continue;
      if (ql && !p.text.toLowerCase().includes(ql)) continue;
      const e = el(p);
      if (p.id === sel) e.classList.add('sel');
      items.push({ p, el: e });
      frag.appendChild(e);
    }
    body.appendChild(frag);
    applyBlind();
  }

  let dotList = []; // 차트 아래 글 점 — 지금 목록에 보이는 글(필터·검색·블라인드 반영), 시간순
  function applyBlind() {
    let n = 0;
    for (const it of items) { const s = shown(it.p); it.el.hidden = !s; if (s) n++; }
    dotList = items.filter(it => !it.el.hidden).map(it => it.p);
    marks.refresh();
    $('sideCount').textContent = items.length ? `${n}${n !== vault.posts.length ? ` / ${vault.posts.length}` : ''}` : '';
    near = null;
    renderNotice();
    doFollow(true);
  }

  // 목록 안에서만 스크롤 (페이지·폰 화면이 같이 움직이지 않게)
  function scrollToEl(e, force) {
    const top = e.offsetTop - body.offsetTop, bot = top + e.offsetHeight;
    if (!force && top >= body.scrollTop && bot <= body.scrollTop + body.clientHeight) return;
    body.scrollTop = top - body.clientHeight / 2 + e.offsetHeight / 2;
  }

  // 차트 가운데 시각에 가장 가까운(그 시각 이전의 마지막) 글로 따라간다
  function doFollow(force = false) {
    if (!items.length || !S.bars.length) return;
    if (!force && (!follow || performance.now() < holdUntil)) return;
    if (force && !follow) return;
    const r = ts.getVisibleLogicalRange(); if (!r) return;
    const center = logicalToTime((r.from + r.to) / 2) - KST;
    let best = null;
    for (const it of items) { if (it.el.hidden) continue; if (it.p.t <= center) best = it; else { if (!best) best = it; break; } }
    if (!best || best === near) return;
    near?.el.classList.remove('near');
    near = best; near.el.classList.add('near');
    scrollToEl(near.el, false);
  }
  function followSoon() {
    if (followQueued) return;
    followQueued = true;
    requestAnimationFrame(() => { followQueued = false; if (!blindOn()) renderNotice(); doFollow(); });
  }

  function select(id, { jump = true, scroll = true } = {}) {
    sel = id;
    for (const it of items) it.el.classList.toggle('sel', it.p.id === id);
    const p = vault.post.get(id);
    marks.refresh();
    if (!p) return;
    const it = items.find(x => x.p.id === id);
    if (it && scroll) scrollToEl(it.el, true);
    if (jump) {
      holdUntil = performance.now() + 1500;
      jumpTo(p.t * 1000, { mark: false, pos: overlayOpen() ? 0.25 : 0.5 }); // 서랍이 덮지 않는 왼쪽에
    }
  }

  body.addEventListener('click', e => {
    const d = e.target.closest('.post'); if (!d) return;
    const p = vault.post.get(d.dataset.id); if (!p) return;
    if (e.target.closest('.tr')) { const tr = vault.trade.get(p.trade); if (tr) openCard(tr, tr.events.find(x => x.post === p.id)); return; }
    select(p.id);
  });
  for (const ev of ['wheel', 'touchstart', 'pointerdown']) body.addEventListener(ev, () => { holdUntil = performance.now() + 2500; }, { passive: true });

  document.querySelectorAll('#kindChips button').forEach(b => b.addEventListener('click', () => {
    filter = b.dataset.f;
    document.querySelectorAll('#kindChips button').forEach(x => x.classList.toggle('on', x === b));
    store.set(PREF_KEY, { ...store.get(PREF_KEY, {}), filter });
    build();
  }));
  let qTimer = 0;
  $('postSearch').addEventListener('input', e => { clearTimeout(qTimer); qTimer = setTimeout(() => { q = e.target.value; build(); }, 200); });
  $('followChk').addEventListener('change', e => {
    follow = e.target.checked;
    store.set(PREF_KEY, { ...store.get(PREF_KEY, {}), follow });
    if (follow) { holdUntil = 0; doFollow(); }
  });

  return {
    build, applyBlind, select,
    follow: followSoon,
    refollow() { near?.el.classList.remove('near'); near = null; doFollow(true); }, // 숨어 있던 서랍을 열 때
    selT: () => (sel && vault.post.get(sel) ? vault.post.get(sel).t : null),
    selId: () => sel,
    dots: () => dotList,
  };
})();

// 패널 켜기/끄기 (PC) · 서랍 열기/닫기 (폰 세로)
const appEl = document.querySelector('.app');
function setSide(on) {
  appEl.classList.toggle('noside', !on);
  $('sideBtn').classList.toggle('on', on);
  store.set(PREF_KEY, { ...store.get(PREF_KEY, {}), side: on });
}
// 폰 가로(와이드·실제 가로): 관점 패널은 차트 위로 나오는 서랍 — 기본은 닫힘, 닫으면 차트가 폭을 다 쓴다
const phoneH = () => isPhone() && (wide.isOn() || innerWidth > innerHeight);
const overlayOpen = () => document.documentElement.classList.contains('phone-h') && $('side').classList.contains('ov-open');
function setOverlay(open) {
  $('side').classList.toggle('ov-open', open);
  $('sideBtn').classList.toggle('on', open);
  $('gripArrow').textContent = open ? '✕' : '▴';
}
function applyPhone() {
  const html = document.documentElement, ph = isPhone(), h = phoneH();
  const was = html.classList.contains('phone-h');
  html.classList.toggle('phone', ph);
  html.classList.toggle('phone-h', h);
  html.style.setProperty('--top-h', document.querySelector('.top').offsetHeight + 'px');
  if (h !== was) $('side').classList.remove('ov-open');
  $('sideBtn').classList.toggle('on', h ? overlayOpen() : !appEl.classList.contains('noside'));
  chart.applyOptions({ layout: { fontSize: ph ? 10 : 11 } }); // 폰: 축 글씨를 줄여 차트 칸을 넓힌다 (12-08, 예전 12)
  updateLegend(); refreshAll();
}
$('sideBtn').addEventListener('click', () => {
  if (phoneH()) setOverlay(!overlayOpen());
  else setSide(appEl.classList.contains('noside'));
});
$('drawerGrip').addEventListener('click', () => {
  if (phoneH()) { setOverlay(false); return; } // 서랍 머리 탭 = 닫기
  const open = $('side').classList.toggle('open');
  $('gripArrow').textContent = open ? '▾' : '▴';
  if (open) panel.refollow();
});
$('markBtn').addEventListener('click', () => marks.toggle());

// ───────────────────────── 매매 카드 (마커·매매 칩 탭 → 원문 + 요약)
// MFE/MAE: 진입~종료 사이 1분봉 고가·저가 (첫 진입가 대비)
async function excursion(tr) {
  const { entry, exit, dir, ep } = tradeBasics(tr);
  if (!onChart(tr) || !entry || !exit || ep == null) return null;
  const a = entry.t, b = exit.t;
  const months = new Set([ymOf(a + KST), ymOf(b + KST)]);
  const all = klines.months('1m');
  const bars = await loadMonths('1m', [...months].filter(m => all.includes(m)));
  let hi = -Infinity, lo = Infinity;
  for (const x of bars) {
    const u = x.time - KST;
    if (u < a || u >= b + 60) continue; // 종료 분의 봉까지
    if (x.high > hi) hi = x.high; if (x.low < lo) lo = x.low;
  }
  if (!Number.isFinite(hi)) return null;
  const up = (hi - ep) / ep * 100, down = (lo - ep) / ep * 100;
  return dir > 0 ? { mfe: up, mae: down } : { mfe: -down, mae: -up };
}

function evDetail(e) {
  const bits = [];
  if (Number.isFinite(e.price)) bits.push(`@ ${fmtPrice(e.price)}`);
  if (e.type === 'reduce' && e.pct != null) bits.push(`${e.pct}%`);
  if (e.type === 'stop' && Number.isFinite(e.stop)) bits.push(`→ ${fmtPrice(e.stop)}`);
  if (Number.isFinite(e.cum)) bits.push(`누적 ${e.cum}%`);
  if (Number.isFinite(e.quoted)) bits.push(`(글의 숫자 ${e.quoted})`);
  if (Number.isFinite(e.avg)) bits.push(`(글의 평단 ${e.avg})`);
  return bits.join(' ');
}
function postText(id) {
  const p = id && vault.post.get(id);
  if (!p) return '';
  return p.photo ? '📷 사진(내보내기에 없음)' : p.text;
}

// 결과 줄: 누적(cum)이 다 있으면 비중 반영 값이 대표, 첫 진입가 → 종료가는 참고로
const resCls = v => (v == null ? 'n' : v >= 0 ? 'u' : 'd');
const subNote = t => `<span style="color:var(--text-sub);font-size:11px">${t}</span>`;
// 「사건 빠짐」: 복기 글(reviews)에 나온 추가·정리가 장부 사건에 없다 → 결과 %가 그만큼 불완전 (공통설계 §4-2, 11-02)
const missingEv = tr => tr.flags.includes('사건 빠짐');
function resultRows(tr, B) {
  const rows = resultRowsBase(tr, B);
  return missingEv(tr)
    ? `<dt class="note">⚠ 사건 빠짐</dt><dd class="note">복기 글에 나온 추가·정리가 장부에 없음 — 아래 결과 %는 그 사건 없이 계산한 값</dd>${rows}`
    : rows;
}
function resultRowsBase(tr, B) {
  if (!onChart(tr)) return `<dt>종목</dt><dd>${esc(tr.asset)} ${subNote('BTC 차트에 그리지 않음 · 가격 없음')}</dd>`;
  const simple = `<dd><span class="res ${resCls(B.result)}">${fmtPct(B.result)}</span> ${subNote('첫 진입가 → 종료가')}</dd>`;
  const P = B.pos;
  if (!P) return `<dt>결과</dt>${simple}`;
  if (!P.ok) return `<dt>결과</dt>${simple}<dt>비중 반영</dt><dd>— ${subNote(esc(P.why))}</dd>`;
  const left = P.open > 0 ? ` · 남은 누적 ${P.open}% 종료 기록 없음` : '';
  return `<dt>결과 (비중 반영)</dt><dd><span class="res ${resCls(P.result)}">${fmtPct(P.result)}</span> ${subNote(`청산분 누적 크기로 가중 · 레버 미반영`)}</dd>
    <dt>누적</dt><dd>최대 ${P.maxQty}% · 평단 ${P.avg != null ? fmtPrice(P.avg) : '—'}${left}</dd>
    <dt>시드 기준</dt><dd>${P.seed != null
      ? `<span class="res ${resCls(P.seed)}">${P.seed > 0 ? '+' : ''}${P.seed.toFixed(2)}%p</span> ${subNote('누적 × 배율 × 가격 변화 · 수수료·펀딩 제외, 계좌 수익률 아님')}`
      : `— ${subNote(esc(P.seedWhy || '청산 없음'))}`}</dd>
    <dt>참고</dt>${simple}`;
}

let cardTrade = null;
async function openCard(tr, hitEv = null) {
  cardTrade = tr;
  marks.highlight(tr, hitEv);
  const live = blindOn() && tr === R.trade && R.step < tr.events.length; // 리플레이 중이면 앞날은 숨김
  const evs = tr.events.filter(e => evShown(tr, e));
  const B = tradeBasics(tr);
  // 블라인드 리플레이 중 그의 진입 전: 방향·시각·꼬리표를 숨긴다 (진입 시각도 답의 일부)
  const masked = live && !entryOpened(tr);
  const head = masked ? `<h3>${esc(tr.id)} <span class="flag">리플레이 중 — 그의 진입 전</span></h3>`
    : `<h3><span class="side-chip ${tr.side}">${SIDE_LABEL[tr.side] || tr.side}</span> ${esc(tr.id)} · ${fmtUtc(B.entry ? B.entry.t : tr.events[0].t)}</h3>
    <div class="row" style="margin-top:4px">${live ? '' : tr.flags.map(f => `<span class="flag">${esc(f)}</span>`).join('')}
    ${!live && tr.confidence === 'low' ? '<span class="flag low">확인 필요(confidence: low)</span>' : ''}
    ${!live && tr.status && tr.status !== 'closed' ? `<span class="flag">${esc(tr.status)}</span>` : ''}</div>`;
  const kv = live ? '<p class="sub" style="margin-top:10px">리플레이 중 — 요약은 끝나면 보입니다.</p>' : `<dl class="kv">
    <dt>진입가</dt><dd>${B.ep != null ? fmtPrice(B.ep) : '—'}</dd>
    ${farStops(tr, B.ep).map(e => `<dt class="note">⚠ 스탑 확인</dt><dd class="note">${fmtUtc(e.t, false)} 스탑 ${fmtPrice(e.stop)} — 진입가에서 ${((e.stop - B.ep) / B.ep * 100).toFixed(1)}% (장부 확인 필요할 수 있음)</dd>`).join('')}
    <dt>첫 스탑 거리</dt><dd>${B.stopDist != null ? `${fmtPrice(B.stopDist)} (${(B.stopDist / B.ep * 100).toFixed(2)}%)` : '—'}</dd>
    <dt>보유 시간</dt><dd>${B.hold != null ? fmtDur(B.hold) : '종료 기록 없음'}</dd>
    <dt>MFE / MAE</dt><dd id="cardExc">${B.exit ? '계산 중…' : '—'}</dd>
    ${resultRows(tr, B)}
  </dl>`;
  const list = evs.map(e => `<li class="${e === hitEv ? 'hit' : ''} ${e.corrected_by ? 'corr' : ''}">
      <div class="eh"><span>${fmtUtc(e.t)}</span><b>${EV_LABEL[e.type]}</b><span>${esc(evDetail(e))}</span>
      ${e.corrected_by ? `<span class="note">정정됨 → ${esc(e.corrected_by)}</span>` : ''}</div>
      ${e.note ? `<div class="note">${esc(e.note)}</div>` : ''}
      ${e.post ? `<div class="tx">${esc(postText(e.post))}</div>` : ''}</li>`).join('');
  // 계획·레버리지 변경 메시지 (사건 아님 — 시각순)
  const arr = v => (Array.isArray(v) ? v : []);
  const side = [...arr(tr.plans).map(x => ({ ...x, k: '계획' })), ...arr(tr.size).map(x => ({ ...x, k: '레버·규모' })), ...arr(tr.reviews).map(x => ({ ...x, k: '복기' }))]
    .filter(x => Number.isFinite(x.t) && (!blindOn() || x.t < R.now || x.t <= R.shownT)).sort((a, b) => a.t - b.t);
  const plans = side.map(pl => `<li><div class="eh"><span>${fmtUtc(pl.t)}</span><b>${pl.k}</b><span>(사건 아님)</span>${pl.note ? `<span class="note">${esc(pl.note)}</span>` : ''}</div>${pl.post ? `<div class="tx">${esc(postText(pl.post))}</div>` : ''}</li>`).join('');
  $('cardBody').innerHTML = `${head}${kv}<div class="label">사건 ${evs.length}${live ? ` / ${tr.events.length}` : ''}</div><ul class="evs">${list}</ul>
    ${plans ? `<div class="label">계획 · 레버리지 · 복기 메시지</div><ul class="evs">${plans}</ul>` : ''}
    <div class="row end">
      ${R.trade || !onChart(tr) ? '' : '<button class="btn" id="cardGo">차트에서 보기</button><button class="btn accent" id="cardReplay">이 매매 리플레이</button>'}
      <button class="btn" data-close>닫기</button>
    </div>`;
  $('cardGo')?.addEventListener('click', () => { closeModal($('cardModal')); showTrade(tr); });
  $('cardReplay')?.addEventListener('click', () => { closeModal($('cardModal')); replay.start(tr); });
  openModal('cardModal');
  if (!live && B.exit) {
    try {
      const x = await excursion(tr);
      if (cardTrade === tr && $('cardExc')) $('cardExc').textContent = x ? `${fmtPct(x.mfe)} / ${fmtPct(x.mae)}` : '— (그 달 1분봉 없음)';
    } catch (e) { if ($('cardExc')) $('cardExc').textContent = '— (1분봉을 읽지 못함)'; }
  }
}
// 매매 전체가 보이게 이동
function showTrade(tr) {
  const a = tr.events[0].t, b = tr.events[tr.events.length - 1].t;
  const span = Math.max(60, (b - a) / sec());
  jumpTo((a + (b - a) / 2) * 1000, { mark: false, width: Math.max(80, span * 1.6) });
}

// ───────────────────────── 리플레이 답 (브라우저 저장 — 내보내기에 포함)
// { [매매 id]: { trade, side, open, updatedAt, revealed?, steps: { [사건 번호]: { act, side?, stop?, size?, at_t?, if_right?, if_wrong?, memo?, now, iv, at } } } }
// 사건 번호 i = 그의 i번째 사건(0 = 진입)을 열기 직전에 적은 내 판단. 새 칸(size·at_t·if_right·if_wrong·revealed)은 없어도 읽힌다
// revealed = 끝까지 봤거나 블라인드를 끄거나 「답 보기」를 해서 목록 블라인드에서도 방향·결과를 보여도 되는 매매
const answers = (() => {
  const okStep = a => a && typeof a.act === 'string';
  let all = store.get(ANS_KEY, {}) || {};
  if (typeof all !== 'object' || Array.isArray(all)) all = {};
  const persist = () => { if (!store.set(ANS_KEY, all)) toast('이 브라우저에 저장하지 못했습니다 — 내보내기로 백업하세요', { error: true, ms: 6000 }); };
  return {
    all: () => JSON.parse(JSON.stringify(all)),
    count: () => Object.keys(all).filter(k => Object.keys(all[k].steps || {}).length).length,
    steps: id => (all[id] && all[id].steps) || {},
    isRevealed: id => !!(all[id] && all[id].revealed),
    reveal(tr) {
      const rec = all[tr.id] || (all[tr.id] = { trade: tr.id, side: tr.side, open: tr.events[0].t, steps: {} });
      if (rec.revealed) return;
      rec.revealed = true; persist();
    },
    set(tr, i, a) {
      const rec = all[tr.id] || (all[tr.id] = { trade: tr.id, side: tr.side, open: tr.events[0].t, steps: {} });
      rec.steps[i] = { ...a, at: new Date().toISOString() };
      rec.updatedAt = rec.steps[i].at;
      persist();
    },
    clear(id) { delete all[id]; persist(); },
    // 합치기: 없는 답은 더하고, 같은 자리는 나중에 적은 것(at)을 남긴다
    importMany(obj) {
      if (!obj || typeof obj !== 'object') return 0;
      let n = 0;
      for (const [id, rec] of Object.entries(obj)) {
        if (!rec || typeof rec !== 'object') continue;
        const steps = rec.steps && typeof rec.steps === 'object' ? rec.steps : {};
        if (!Object.keys(steps).length && !rec.revealed) continue;
        const mine = all[id] || (all[id] = { trade: id, side: rec.side, open: rec.open, steps: {} });
        if (rec.revealed) mine.revealed = true;
        for (const [i, a] of Object.entries(steps)) {
          if (!okStep(a)) continue;
          const cur = mine.steps[i];
          if (!cur || String(a.at || '') > String(cur.at || '')) { mine.steps[i] = a; n++; }
        }
        mine.updatedAt = Object.values(mine.steps).map(a => a.at || '').sort().pop() || mine.updatedAt;
      }
      persist();
      return n;
    },
  };
})();

// 목록 블라인드 · 시작점 (04 작업지시 §1·§2) — PREF_KEY에 기억
const listPrefs = (() => {
  const p = store.get(PREF_KEY, {});
  return {
    blind: p.listBlind !== false, start: ['30m', '2h', 'prev'].includes(p.replayStart) ? p.replayStart : '2h',
    mode: p.replayMode === 'practice' ? 'practice' : 'watch', // 보기(그대로 재생) | 연습(블라인드·나라면?)
  };
})();
const saveListPrefs = () => store.set(PREF_KEY, { ...store.get(PREF_KEY, {}), listBlind: listPrefs.blind, replayStart: listPrefs.start, replayMode: listPrefs.mode });
// 이 매매의 방향·결과·꼬리표를 숨기나
const hideAnswer = tr => listPrefs.blind && !answers.isRevealed(tr.id);
// 블라인드 리플레이 중인 이 매매의 진입 사건이 이미 열렸나 (그 전엔 방향·꼬리표를 어디에도 띄우지 않는다)
const entryOpened = tr => { const ei = tr.events.findIndex(e => e.type === 'entry'); return R.step > Math.max(0, ei); };
const tradeEnd = tr => { const ex = tr.events.filter(e => e.type === 'exit').pop(); return (ex || tr.events[tr.events.length - 1]).t; };
// 리플레이 시작 시각: 30분 전 · 2시간 전 · 직전 매매 종료부터(2시간보다 멀면 2시간 전, 겹치면 진입 시각)
function replayStartT(tr) {
  const entry = tr.events[0].t, two = entry - 7200;
  let t = listPrefs.start === '30m' ? entry - 1800 : two;
  if (listPrefs.start === 'prev') {
    const prev = vault.trades.filter(x => x !== tr && onChart(x) && x.events[0].t < entry).pop();
    if (prev) t = Math.min(entry, Math.max(two, tradeEnd(prev)));
  }
  return Math.max(Math.floor(klines.startMs() / 1000), Math.floor(t / 60) * 60);
}
// 그 시각까지 열린 사건으로 본 포지션: 누적(그가 적은 cum) · 평단(그가 적은 avg → 누적으로 계산 → 첫 진입가) · 배율(lev · size 글)
function posAt(tr, T) {
  const B = tradeBasics(tr);
  let opened = false, closed = false, qty = null, avg = null, said = false, lev = null;
  for (const e of tr.events) {
    if (e.t > T) break;
    if (e.corrected_by) continue;
    if (e.type === 'entry') opened = true;
    if (e.type === 'exit') { closed = true; if (qty != null) qty = 0; }
    else if (Number.isFinite(e.cum) && (e.type === 'entry' || e.type === 'add' || e.type === 'reduce')) qty = e.cum;
    if (Number.isFinite(e.lev)) lev = e.lev;
    if (Number.isFinite(e.avg)) { avg = e.avg; said = true; }
  }
  for (const z of Array.isArray(tr.size) ? tr.size : []) {
    if (!(z.t <= T)) continue;
    const m = /(\d+(?:\.\d+)?)\s*배/.exec(z.note || ''); if (m) lev = +m[1];
  }
  if (avg == null && B.pos && B.pos.ok) for (const p of B.pos.path) { if (p.t > T) break; if (p.avg != null) avg = p.avg; }
  if (avg == null) avg = B.ep;
  return { opened, closed, qty, avg, said, lev };
}
// 누적 % 계단 (보기 리플레이 비중 상자): [{t, q}] — cum이 적힌 사건과 종료(0)만
function cumSteps(tr) {
  const out = [];
  for (const e of tr.events) {
    if (e.corrected_by) continue;
    if (e.type === 'exit') { if (out.length) out.push({ t: e.t, q: 0 }); }
    else if (Number.isFinite(e.cum) && (e.type === 'entry' || e.type === 'add' || e.type === 'reduce')) out.push({ t: e.t, q: e.cum });
  }
  return out;
}

const fmtMins = m => (m >= 60 ? `${Math.floor(m / 60)}시간${m % 60 ? ` ${m % 60}분` : ''}` : `${m}분`);
const hhmm = t => fmtUtc(t, false).slice(-5);

const ACTS0 = [['enter', '들어간다'], ['skip', '안 들어간다']];
const ACTS = [['hold', '유지'], ['stop', '스탑 이동'], ['reduce', '일부 정리'], ['add', '추가(불타기)'], ['tp', '익절 예약'], ['exit', '종료']];
const ACT_LABEL = Object.fromEntries([...ACTS0, ...ACTS]);

// ───────────────────────── 리플레이 (블라인드 → 나라면? → 다음 사건 → … → 나란히 보기)
const replay = (() => {
  const bar = $('rbar'), wrap = document.querySelector('.chart-wrap');
  const evs = () => R.trade.events;

  function start(tr, mode = listPrefs.mode) {
    stopPlay();
    closeModal($('tradeModal'));
    R.trade = tr; R.step = 0; R.shownT = -Infinity; R.blind = true; R.draft = null;
    R.mode = mode; R.hold = 0;
    bar.classList.toggle('watch', mode === 'watch');
    if (mode === 'watch') return startWatch(tr);
    $('sizeBox').hidden = true;
    R.now = replayStartT(tr); // 고른 시작점부터 (그의 진입보다 앞)
    R.asked0 = false;
    marks.highlight(null);
    bar.hidden = false; wrap.classList.add('replaying');
    pushSeries(true);
    panel.applyBlind();
    update();
    jumpTo(R.now * 1000, { mark: false, pos: 0.75, width: 160 });
    if (R.now >= tr.events[0].t) { R.asked0 = true; setTimeout(openMine, 350); }
    else toast('블라인드 시작 — 들어갈 자리라고 보이면 언제든 「✍ 여기서 들어간다」', { ms: 3500 });
  }

  // ───── 보기 리플레이 (RE 전용 화면): 진입 30분 전 ~ 종료 30분 뒤, 1분봉 고정, 묻지 않음
  const html = document.documentElement;
  function startWatch(tr) {
    answers.reveal(tr); // 보는 매매는 연습 목록에서도 공개
    if (S.iv !== '1m') { if (!R.prevIv) R.prevIv = S.iv; switchInterval('1m'); }
    const first = tr.events[0].t;
    R.startT = Math.max(Math.floor(klines.startMs() / 1000), Math.floor((first - 1800) / 60) * 60);
    R.endT = Math.floor((tradeEnd(tr) + 1800) / 60) * 60;
    R.now = R.startT;
    syncStep(false);
    marks.highlight(null);
    bar.hidden = true; wrap.classList.add('replaying');
    html.classList.add('re-view');
    const sk = $('reSeek'); sk.min = R.startT; sk.max = R.endT; sk.value = R.now;
    $('reTicks').innerHTML = tr.events.map(e => `<i style="left:${((e.t - R.startT) / (R.endT - R.startT) * 100).toFixed(2)}%;background:${
      e.type === 'entry' || e.type === 'add' ? (tr.side === 'short' ? C.down : C.up) : e.type === 'exit' ? C.exit : e.type === 'stop' ? C.stop : C.reduce}"></i>`).join('');
    pushSeries(true);
    panel.applyBlind();
    update();
    const paneW = Math.max(200, $('chart').clientWidth - 60);
    jumpTo(R.now * 1000, { mark: false, pos: 0.5, width: Math.max(45, Math.min(180, Math.round(paneW / 6))) });
  }
  // 이전·다음 매매 (차트에 올릴 수 있는 매매, 시각순)
  function siblingTrade(dir) {
    if (!R.trade) return;
    const list = vault.trades.filter(onChart), i = list.indexOf(R.trade), nx = list[i + dir];
    if (!nx) { toast(dir > 0 ? '마지막 매매입니다' : '첫 매매입니다', { ms: 2000 }); return; }
    stopPlay(); start(nx, 'watch');
  }
  // 봉 단위 이동 (−1봉 포함) — 뒤로 가면 그 뒤 사건은 다시 닫힌다
  async function seekTo(t) {
    if (!R.trade) return;
    R.now = Math.max(R.startT, Math.min(R.endT, Math.floor(t / 60) * 60));
    R.hold = 0;
    syncStep();
    await moved();
  }
  // 보기: R.now까지 지난 사건을 연다 (시각 기준 — 뒤로 가기도 된다). 새로 열린 게 있으면 true
  function syncStep(fx = true) {
    const list = evs();
    let n = 0;
    while (n < list.length && list[n].t <= R.now) n++;
    const grew = n > R.step;
    R.step = n; R.shownT = n ? list[n - 1].t : -Infinity;
    if (fx && grew) {
      const e = list[n - 1];
      if (e.post) panel.select(e.post, { jump: false, scroll: true });
      marks.highlight(R.trade, e);
      const ev = $('reMsg'); ev.classList.remove('flash'); void ev.offsetWidth; ev.classList.add('flash');
    }
    return grew;
  }
  async function stepWatch(auto = false) {
    const s = 60;
    let t = Math.floor(R.now / s) * s + s;
    // 포지션 없을 땐 빨리: 진입 전·종료 뒤엔 5봉씩 (다음 사건은 넘지 않음)
    if (auto && $('reFastFlat').checked) {
      const P = posAt(R.trade, R.now);
      if (!P.opened || P.closed) {
        const nx = R.step < evs().length ? evs()[R.step].t : Infinity;
        t = Math.min(t + 4 * s, Math.max(t, nx));
      }
    }
    if (t > R.endT || t * 1000 > klines.endMs() + 60000) {
      stopPlay();
      const B = tradeBasics(R.trade), r = mainResult(B);
      toast(`끝 — ${R.trade.id} ${SIDE_LABEL[R.trade.side] || ''} ${r == null ? '' : fmtPct(r)}${B.wresult != null ? '(비중 반영)' : ''}`, { ms: 3500 });
      return false;
    }
    R.now = t;
    const grew = syncStep();
    await moved();
    if (grew && auto) {
      if ($('reStopEv').checked) { stopPlay(); return false; } // 사건마다 멈춤 — 읽고 ▶로 이어 보기
      R.hold = performance.now() + 1200;
    }
    return true;
  }
  async function jumpEvent(dir) {
    if (!R.trade) return;
    const list = evs();
    if (dir > 0) {
      if (R.step >= list.length) { toast('마지막 사건까지 봤습니다', { ms: 1800 }); return; }
      R.now = Math.max(R.now, list[R.step].t);
    } else {
      // 마지막으로 열린 사건 직전으로 (누를수록 더 뒤로)
      const back = R.step > 0 ? list[R.step - 1].t - sec() : R.startT;
      R.now = Math.max(R.startT, Math.floor(back / 60) * 60);
    }
    R.hold = 0;
    syncStep();
    await moved();
  }

  function end() {
    stopPlay();
    R.trade = null; R.draft = null; R.pick = false; R.mode = null;
    bar.classList.remove('watch'); $('sizeBox').hidden = true;
    bar.hidden = true; wrap.classList.remove('replaying');
    html.classList.remove('re-view');
    fitMargin(false);
    if (R.prevIv) { const iv = R.prevIv; R.prevIv = null; switchInterval(iv); }
    pushSeries(true, true);
    panel.applyBlind();
    refreshAll(); updateLegend();
  }

  // 지금 칸이 화면 오른쪽 안에 보이도록
  function keepInView() {
    const r = ts.getVisibleLogicalRange(); if (!r) return;
    const idx = shownLen - 1, width = r.to - r.from;
    if (idx > r.to - 6 || idx < r.from) ts.setVisibleLogicalRange({ from: idx - width * 0.75, to: idx + width * 0.25 });
  }
  async function ensureBars() {
    for (let k = 0; k < 3; k++) {
      const last = S.bars[S.bars.length - 1];
      if (!last || last.time - KST + sec() >= R.now || S.atLatest) return;
      await loadRight();
    }
  }
  async function moved() {
    await ensureBars();
    pushSeries();
    keepInView();
    panel.applyBlind();
    update();
    refreshAll(); updateLegend();
  }

  // ▶ 1봉 — 다음 사건 시각에서 멈춘다 (그 전에 「나라면?」을 적을 수 있게)
  async function step() {
    if (!R.trade) return false;
    if (R.mode === 'watch') return stepWatch();
    const s = sec(), nx = R.step < evs().length ? evs()[R.step].t : Infinity;
    let t = Math.floor(R.now / s) * s + s;
    if (t > nx) {
      if (R.now < nx) t = nx;
      else { stopPlay(); toast('그의 다음 사건 시각입니다 — 「나라면?」을 적고 「다음 사건」을 여세요', { ms: 3000 }); return false; }
    }
    if (t * 1000 > klines.endMs() + 60000) { stopPlay(); toast('데이터 끝입니다 (2024-12-06)'); return false; }
    R.now = t;
    await moved();
    // 그의 진입 시각에 닿았는데 진입 답이 없으면 멈추고 묻는다 (한 번)
    if (t === nx && R.step === 0 && !answers.steps(R.trade.id)[0] && !R.asked0) {
      R.asked0 = true; stopPlay(); openMine(); return false;
    }
    return true;
  }

  // ▶▶ 다음 사건 — 그의 실제 행동 하나를 원문과 함께 연다
  async function next() {
    if (!R.trade) return;
    if (R.mode === 'watch') return jumpEvent(1);
    stopPlay();
    if (R.step >= evs().length) { finish(); return; }
    const e = evs()[R.step];
    R.now = Math.max(R.now, e.t);
    R.step++; R.shownT = e.t; R.draft = null;
    await moved();
    if (e.post) panel.select(e.post, { jump: false });
    marks.highlight(R.trade, e);
    if (R.step >= evs().length) toast(R.trade.status === 'closed' ? '마지막 사건입니다 — 「끝 · 나란히 보기」' : '기록된 사건은 여기까지입니다 (종료 기록 없음)', { ms: 3500 });
  }

  function play() {
    if (R.timer) { stopPlay(); return; }
    const sp = +(R.mode === 'watch' ? $('reSpeed').value : $('rbSpeed').value) || 1;
    let busy = false;
    R.timer = setInterval(async () => {
      if (busy || (R.hold && performance.now() < R.hold)) return;
      busy = true;
      try { if (!(await (R.mode === 'watch' ? stepWatch(true) : step()))) stopPlay(); } finally { busy = false; }
    }, 1000 / sp);
    playBtn(true);
  }
  function stopPlay() {
    clearInterval(R.timer); R.timer = 0;
    playBtn(false);
  }
  // 재생 중엔 ⏸ (누르면 멈춤), 멈춰 있으면 ⏵
  function playBtn(on) {
    const b = $('rbPlay'); b.classList.toggle('on', on);
    b.innerHTML = on ? '⏸<span class="lbl2">&nbsp;멈춤</span>' : `⏵<span class="lbl2">&nbsp;${R.mode === 'watch' ? '재생' : '자동'}</span>`;
    const p = $('rePlay'); p.textContent = on ? '⏸ 멈춤' : '▶ 재생'; p.classList.toggle('on', on);
  }

  function toggleBlind() {
    R.blind = !R.blind;
    if (!R.blind) answers.reveal(R.trade);
    pushSeries(true, true);
    panel.applyBlind();
    update(); refreshAll(); updateLegend();
  }

  function update() {
    if (!R.trade) return;
    fitMargin(true);
    if (R.mode === 'watch') return updateWatch();
    const tr = R.trade, n = evs().length;
    // 블라인드 리플레이 중엔 방향을 그의 진입 사건이 열릴 때 붙인다 (목록 공개 여부와 상관없이 — 다시 보는 매매도 같음)
    const sideOn = !R.blind || entryOpened(tr);
    $('rbTitle').textContent = sideOn ? `${tr.id} ${SIDE_LABEL[tr.side] || ''}` : tr.id;
    const pre = R.step === 0 && R.now < tr.events[0].t;
    $('rbMine').innerHTML = pre ? '✍<span class="lbl2">&nbsp;여기서 들어간다</span>' : '✍<span class="lbl2">&nbsp;나라면?</span>';
    const mine = answers.steps(tr.id)[R.step];
    $('rbInfo').textContent = `${fmtUtc(R.now)} · 사건 ${R.step}/${n}${R.blind ? '' : ' · 전체 보기'}${mine ? ' · ✍ 적음' : ''}`;
    const last = R.step > 0 ? evs()[R.step - 1] : null;
    $('rbEvent').innerHTML = last
      ? `<span class="who">${fmtUtc(last.t, false)} ${EV_LABEL[last.type]} ${esc(evDetail(last))}</span>${esc(postText(last.post))}`
      : '';
    $('rbNext').innerHTML = R.step >= n ? '끝<span class="lbl2">&nbsp;· 나란히 보기</span>' : '▶▶<span class="lbl2">&nbsp;다음 사건</span>';
    $('rbBlind').classList.toggle('on', R.blind);
    $('rbBlind').textContent = R.blind ? '블라인드' : '전체 보기';
  }

  // 리플레이 막대가 차트 아랫부분을 덮으니, 그만큼 가격축 아래 여백을 둬서 봉·마커가 막대 위에 보이게
  let marginKey = '';
  function fitMargin(on) {
    const ch = $('chart').clientHeight || 1, bh = on ? bar.offsetHeight + 14 : 0;
    const bottom = on ? Math.min(0.5, Math.max(0.08, bh / ch)) : 0.08;
    const key = bottom.toFixed(3);
    if (key === marginKey) return;
    marginKey = key;
    series.priceScale().applyOptions({ scaleMargins: { top: 0.08, bottom } });
  }

  function updateWatch() {
    const tr = R.trade, n = evs().length, P = posAt(tr, R.now), B = tradeBasics(tr);
    const bar0 = S.bars[shownLen - 1], cur = bar0 ? bar0.close : null, dir = tr.side === 'short' ? -1 : 1;
    const first = tr.events[0].t, end = tradeEnd(tr);
    $('reId').textContent = tr.id;
    const sc = $('reSide'); sc.className = `side-chip ${tr.side}`; sc.textContent = SIDE_LABEL[tr.side] || '';
    $('reSpan').textContent = `${fmtUtc(first, false).slice(3)} → ${hhmm(end)}`;
    const ymd = fmtUtc(R.now); // 24.10.16(수) 15:31
    $('rcTime').textContent = hhmm(R.now);
    $('rcDate').textContent = ymd.split(' ')[0];
    $('rcPrice').textContent = cur != null ? fmtPrice(cur) : '—';
    const steps = cumSteps(tr), max = steps.length ? Math.max(...steps.map(x => x.q)) : null;
    const pv = $('rcPos'), side = SIDE_LABEL[tr.side] || '';
    pv.className = 'v ' + (P.opened && !P.closed ? tr.side : '');
    pv.textContent = !P.opened ? '진입 전' : P.closed ? '종료' : P.qty != null ? `${side} ${P.qty}%` : side;
    $('rcPosS').textContent = max == null ? '비중 기록 없음' : [P.lev ? `${P.lev}배` : '', `최대 ${max}%`].filter(Boolean).join(' · ');
    const open = P.opened && !P.closed;
    $('rcAvg').textContent = P.opened && P.avg ? fmtPrice(P.avg) : '—';
    $('rcAvgS').textContent = !P.opened ? '' : P.said ? '그가 적은 값' : B.pos && B.pos.ok ? '누적으로 계산' : '첫 진입가';
    const pn = $('rcPnl'), mv = open && cur != null && P.avg ? dir * (cur - P.avg) / P.avg * 100 : null;
    if (open) {
      pn.className = 'v ' + (mv >= 0 ? 'u' : 'd'); pn.textContent = fmtPct(mv);
      $('rcPnlS').textContent = P.lev && P.qty ? `시드 ${mv * P.qty / 100 * P.lev >= 0 ? '+' : ''}${(mv * P.qty / 100 * P.lev).toFixed(2)}%p` : '평단 대비 가격';
    } else if (P.closed) {
      const r = mainResult(B); pn.className = 'v ' + (r == null ? '' : r >= 0 ? 'u' : 'd'); pn.textContent = r == null ? '—' : fmtPct(r);
      $('rcPnlS').textContent = B.wresult != null ? '결과 (비중 반영)' : '결과 (첫 진입가→종료)';
    } else { pn.className = 'v'; pn.textContent = '—'; $('rcPnlS').textContent = ''; }
    $('rcHold').textContent = P.opened ? fmtDur(Math.min(R.now, P.closed ? end : R.now) - first) : '—';
    $('rcHoldS').textContent = `사건 ${R.step} / ${n}`;
    // 글 한 줄: 마지막으로 열린 사건(원문), 없으면 지금까지의 마지막 글
    const last = R.step > 0 ? evs()[R.step - 1] : null;
    if (last) $('reMsg').innerHTML = `<span class="t">${hhmm(last.t)} ${EV_LABEL[last.type]} ${esc(evDetail(last))}</span>${esc(postText(last.post))}`;
    else {
      const ps = vault.posts; let k = ps.length - 1; while (k >= 0 && ps[k].t > R.now) k--;
      $('reMsg').innerHTML = k >= 0 ? `<span class="t">${hhmm(ps[k].t)}</span>${esc(ps[k].photo ? '📷 사진(내보내기에 없음)' : ps[k].text)}` : '';
    }
    $('reSeek').value = R.now;
    drawStrip();
  }

  // 포지션 띠: 차트와 같은 x로 누적 %를 막대로 (지금 시각까지). 숏은 빨강, 롱은 초록
  function drawStrip() {
    if (!R.trade || R.mode !== 'watch') return;
    const tr = R.trade, cv = $('reStrip'), steps = cumSteps(tr);
    const dpr = window.devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight;
    if (!w || !h) return;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    const c = cv.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, h);
    let paneW = w; try { paneW = $('chart').clientWidth - chart.priceScale('right').width(); } catch {}
    const off = $('chart').getBoundingClientRect().left - cv.getBoundingClientRect().left; // 차트와 x 맞추기
    const X = t => { const x = barX(t); return x == null ? null : x + off; };
    c.strokeStyle = 'rgba(138,154,176,0.3)'; c.lineWidth = 1;
    c.beginPath(); c.moveTo(off, 0.5); c.lineTo(off + paneW, 0.5); c.stroke();
    c.font = "600 10.5px 'IBM Plex Mono', monospace"; c.textBaseline = 'top';
    if (!steps.length) {
      c.fillStyle = '#5a7088'; c.fillText('비중 기록 없음 (10-14 이전 매매)', Math.max(off, 0) + 6, 12);
    } else {
      const max = Math.max(...steps.map(x => x.q), 1), col = tr.side === 'short' ? '255,85,114' : '38,224,165';
      const pts = steps.filter(p => p.t <= R.now);
      pts.forEach((p, i) => {
        const te = i + 1 < pts.length ? pts[i + 1].t : R.now;
        if (!p.q) return;
        let x0 = X(p.t), x1 = X(te); if (x0 == null || x1 == null) return;
        x0 = Math.max(off, x0); x1 = Math.min(off + paneW, Math.max(x0 + 2, x1));
        if (x1 <= off) return;
        const bh = p.q / max * (h - 16);
        c.fillStyle = `rgba(${col},0.5)`; c.fillRect(x0, 1, x1 - x0, bh);
        c.fillStyle = `rgb(${col})`; c.fillRect(x0, 1 + bh - 1.5, x1 - x0, 1.5);
        const lx = Math.max(x0, 0) + 3; // 막대가 화면 왼쪽 밖에서 시작해도 숫자는 안에
        if (x1 - lx > 22) c.fillText(`${p.q}%`, lx, Math.min(h - 12, bh + 3));
      });
      c.fillStyle = '#8a9ab0'; c.textAlign = 'right';
      c.fillText(`최대 ${max}%`, off + paneW + Math.min(48, w - off - paneW) - 2, 3); c.textAlign = 'left';
    }
    const nx = X(R.now);
    if (nx != null && nx >= off && nx <= off + paneW) { c.fillStyle = 'rgba(247,147,26,0.85)'; c.fillRect(Math.round(nx), 0, 1.5, h); }
  }
  ts.subscribeVisibleLogicalRangeChange(() => { if (R.mode === 'watch') requestAnimationFrame(drawStrip); });
  window.addEventListener('resize', () => { if (R.mode === 'watch') requestAnimationFrame(drawStrip); });

  // RE 화면 조작
  $('reClose').addEventListener('click', () => end());
  $('rePlay').addEventListener('click', () => play());
  $('reFwd').addEventListener('click', () => { stopPlay(); stepWatch(false); });
  $('reBack').addEventListener('click', () => { stopPlay(); seekTo(R.now - 60); });
  $('reFirst').addEventListener('click', () => { stopPlay(); seekTo(R.startT); });
  $('reNextEv').addEventListener('click', () => { stopPlay(); jumpEvent(1); });
  $('rePrevTr').addEventListener('click', () => siblingTrade(-1));
  $('reNextTr').addEventListener('click', () => siblingTrade(1));
  let seekQueued = false;
  $('reSeek').addEventListener('input', e => {
    stopPlay();
    if (seekQueued) return; seekQueued = true;
    requestAnimationFrame(async () => { seekQueued = false; await seekTo(+e.target.value); });
  });
  const rePrefs = store.get(PREF_KEY, {});
  $('reSpeed').value = String([1, 2, 3, 5, 10].includes(rePrefs.reSpeed) ? rePrefs.reSpeed : 1);
  if (rePrefs.reStopEv === false) $('reStopEv').checked = false;
  if (rePrefs.reFastFlat === false) $('reFastFlat').checked = false;
  const saveRe = () => store.set(PREF_KEY, { ...store.get(PREF_KEY, {}), reSpeed: +$('reSpeed').value, reStopEv: $('reStopEv').checked, reFastFlat: $('reFastFlat').checked });
  $('reSpeed').addEventListener('change', () => { saveRe(); if (R.timer) { stopPlay(); play(); } });
  $('reStopEv').addEventListener('change', saveRe);
  $('reFastFlat').addEventListener('change', saveRe);

  // 비중 상자: 누적 % 계단을 지금 시각까지만 (진입 ~ 종료 폭 안에서)
  const sb = $('sizeBox');
  const sbMini = () => !!store.get(PREF_KEY, {}).sizeMini;
  sb.classList.toggle('mini', sbMini());
  sb.addEventListener('click', () => {
    const v = !sbMini(); store.set(PREF_KEY, { ...store.get(PREF_KEY, {}), sizeMini: v });
    sb.classList.toggle('mini', v); if (R.trade) drawSizeBox(posAt(R.trade, R.now));
  });
  function drawSizeBox(P) {
    const tr = R.trade, steps = cumSteps(tr);
    try { sb.style.right = (chart.priceScale('right').width() + 6) + 'px'; } catch {}
    const max = steps.length ? Math.max(...steps.map(x => x.q)) : null;
    $('sbNow').textContent = !P.opened ? '—' : P.closed ? '0%' : P.qty != null ? `${P.qty}%` : '?';
    $('sbMax').textContent = max != null ? `최대 ${max}%` : '';
    $('sbNote').textContent = steps.length ? '' : '누적 기록 없음 (10-14 이전 매매)';
    const cv = $('sbCanvas');
    if (sb.classList.contains('mini') || !steps.length) { cv.style.display = steps.length && !sb.classList.contains('mini') ? '' : 'none'; return; }
    cv.style.display = '';
    const dpr = window.devicePixelRatio || 1, w = cv.clientWidth || 130, h = cv.clientHeight || 38;
    if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    const c = cv.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, h);
    const a = tr.events[0].t, b = Math.max(a + 60, tradeEnd(tr));
    const X = t => 1 + (Math.min(b, Math.max(a, t)) - a) / (b - a) * (w - 2);
    const top = Math.max(max, 1), Y = q => h - 1 - q / top * (h - 4);
    const col = tr.side === 'short' ? '255,85,114' : '38,224,165';
    // 바닥 줄
    c.strokeStyle = 'rgba(138,154,176,0.25)'; c.lineWidth = 1; c.beginPath(); c.moveTo(0, h - 0.5); c.lineTo(w, h - 0.5); c.stroke();
    // 계단 (지금까지)
    const pts = steps.filter(p => p.t <= R.now);
    if (pts.length) {
      const nowX = X(R.now);
      c.beginPath(); c.moveTo(X(pts[0].t), Y(0));
      pts.forEach((p, i) => { c.lineTo(X(p.t), i ? Y(pts[i - 1].q) : Y(0)); c.lineTo(X(p.t), Y(p.q)); });
      c.lineTo(nowX, Y(pts[pts.length - 1].q)); c.lineTo(nowX, Y(0)); c.closePath();
      c.fillStyle = `rgba(${col},0.28)`; c.fill();
      c.beginPath(); c.moveTo(X(pts[0].t), Y(pts[0].q));
      pts.forEach((p, i) => { if (i) { c.lineTo(X(p.t), Y(pts[i - 1].q)); c.lineTo(X(p.t), Y(p.q)); } });
      c.lineTo(nowX, Y(pts[pts.length - 1].q));
      c.strokeStyle = `rgba(${col},0.95)`; c.lineWidth = 1.5; c.stroke();
    }
    // 지금 시각
    const nx = X(R.now);
    c.strokeStyle = 'rgba(247,147,26,0.8)'; c.lineWidth = 1; c.beginPath(); c.moveTo(nx + 0.5, 0); c.lineTo(nx + 0.5, h); c.stroke();
  }

  // 나라면? — 지금 칸(R.step)에 대한 내 판단
  function openMine() {
    if (!R.trade) return;
    const first = R.step === 0;
    const cur = R.draft || { ...(answers.steps(R.trade.id)[R.step] || {}) };
    const pre = first && R.now < R.trade.events[0].t;
    if (pre && !cur.act) cur.act = 'enter'; // 진입 전 구간: 「여기서 들어간다」
    R.draft = cur;
    $('mineTitle').textContent = pre ? `여기서 들어간다? — ${fmtUtc(R.now)}` : first ? '나라면? — 진입 전' : `나라면? — 사건 ${R.step + 1}/${evs().length} 전`;
    const acts = first ? ACTS0 : ACTS;
    const box = $('mineActs'); box.innerHTML = '';
    for (const [k, label] of acts) {
      const b = document.createElement('button'); b.className = 'btn' + (cur.act === k ? ' on' : ''); b.textContent = label;
      b.addEventListener('click', () => { cur.act = k; [...box.children].forEach(x => x.classList.toggle('on', x === b)); syncMine(); });
      box.appendChild(b);
    }
    $('mineMemo').value = cur.memo || '';
    $('mineRight').value = cur.if_right || '';
    $('mineWrong').value = cur.if_wrong || '';
    syncMine();
    openModal('mineModal');
  }
  function syncMine() {
    const cur = R.draft || {};
    const first = R.step === 0;
    const enter0 = first && cur.act === 'enter';
    $('mineSideRow').hidden = !enter0;
    $('mineSizeRow').hidden = !(enter0 || cur.act === 'add');
    $('mineScenRow').hidden = !enter0;
    $('mineMemoRow').hidden = enter0 && !cur.memo; // 진입은 두 칸 — 옛 한 줄 메모가 있으면 그대로 보인다
    document.querySelectorAll('#mineSides button').forEach(b => b.classList.toggle('on', b.dataset.side === cur.side));
    document.querySelectorAll('#mineSizes button').forEach(b => b.classList.toggle('on', b.dataset.size === cur.size));
    $('mineStop').textContent = Number.isFinite(cur.stop) ? fmtPrice(cur.stop) : '—';
    marks.refresh();
  }
  document.querySelectorAll('#mineSides button').forEach(b => b.addEventListener('click', () => { if (R.draft) { R.draft.side = b.dataset.side; syncMine(); } }));
  document.querySelectorAll('#mineSizes button').forEach(b => b.addEventListener('click', () => {
    if (R.draft) { R.draft.size = R.draft.size === b.dataset.size ? undefined : b.dataset.size; syncMine(); }
  }));
  const keepText = d => { d.memo = $('mineMemo').value; d.if_right = $('mineRight').value; d.if_wrong = $('mineWrong').value; };
  $('minePick').addEventListener('click', () => {
    if (!R.draft) return;
    keepText(R.draft);
    closeModal($('mineModal'));
    setTool(null); select(null);
    R.pick = true;
    showHint('스탑 자리 — 차트에서 가격을 탭하세요');
  });
  $('mineStopClear').addEventListener('click', () => { if (R.draft) { delete R.draft.stop; syncMine(); } });
  $('mineSave').addEventListener('click', () => {
    const d = R.draft; if (!d || !R.trade) return;
    keepText(d);
    if (!d.act) { toast('행동을 하나 고르세요', { error: true, ms: 2000 }); return; }
    const enter0 = R.step === 0 && d.act === 'enter';
    if (enter0 && !d.side) { toast('방향(롱/숏)을 고르세요', { error: true, ms: 2000 }); return; }
    const a = { act: d.act, now: R.now, iv: S.iv };
    if (enter0) {
      a.side = d.side;
      if (R.now < R.trade.events[0].t) a.at_t = R.now; // 그의 진입보다 앞에서 「여기서 들어간다」
      if (d.if_right.trim()) a.if_right = d.if_right.trim();
      if (d.if_wrong.trim()) a.if_wrong = d.if_wrong.trim();
    }
    if ((enter0 || d.act === 'add') && d.size) a.size = d.size;
    if (Number.isFinite(d.stop)) a.stop = d.stop;
    if (d.memo.trim()) a.memo = d.memo.trim();
    answers.set(R.trade, R.step, a);
    R.draft = null;
    closeModal($('mineModal'));
    update(); marks.refresh();
    toast(a.at_t ? `적었습니다 — ${hhmm(a.at_t)} 진입. ▶로 계속 보세요` : '적었습니다 — 「다음 사건」으로 그의 행동을 여세요', { ms: 2400 });
  });
  // 차트 탭으로 스탑 찍기 (onTap에서 부른다)
  function pickAt(y) {
    const p = series.coordinateToPrice(y);
    R.pick = false; showHint(null);
    if (p == null || !R.draft) return;
    R.draft.stop = Math.round(p * 100) / 100;
    openModal('mineModal');
    syncMine();
  }
  $('mineModal').addEventListener('click', e => {
    // 닫기·바깥 탭으로 닫으면 적던 것은 버린다 (저장한 답은 그대로)
    if (e.target === $('mineModal') || e.target.hasAttribute('data-close')) { R.draft = null; marks.refresh(); }
  });

  // 끝: 그의 전 과정과 내 판단을 나란히 (같은 행동인가만 — 잘잘못 판정 없음)
  function finish() {
    const tr = R.trade; if (!tr) return;
    answers.reveal(tr); // 끝까지 봤으니 목록 블라인드에서도 공개
    const steps = answers.steps(tr.id);
    let same = 0, diff = 0, none = 0;
    const rows = tr.events.map((e, i) => {
      const a = steps[i];
      let m = 'none';
      if (a) {
        const ok = e.type === 'entry' ? a.act === 'enter' && a.side === tr.side : a.act === EV_ACT[e.type];
        m = ok ? 'same' : 'diff';
      }
      if (m === 'same') same++; else if (m === 'diff') diff++; else none++;
      const mine = a ? mineCell(a, e) : '—';
      return `<tr><td class="t">${fmtUtc(e.t, false)}</td>
        <td><b>${EV_LABEL[e.type]}</b> ${esc(evDetail(e))}${e.corrected_by ? ' <span class="note">정정됨</span>' : ''}${e.post ? `<div class="src">${esc(postText(e.post))}</div>` : ''}</td>
        <td>${mine}</td>
        <td class="${m}">${{ same: '같음', diff: '다름', none: '—' }[m]}</td></tr>`;
    }).join('');
    const extra = Object.keys(steps).filter(i => +i >= tr.events.length).length;
    $('cmpBody').innerHTML = `<h3>나란히 보기 — ${esc(tr.id)} ${SIDE_LABEL[tr.side] || ''}</h3>
      <p class="sub">왼쪽은 그의 실제 사건(원문), 오른쪽은 그 사건을 열기 직전에 내가 적은 판단입니다. 「같음」은 <b>같은 행동인가</b>만 뜻합니다 — 잘잘못 판정이 아닙니다.
      같음 ${same} · 다름 ${diff} · 안 적음 ${none}${extra ? ` · 마지막 사건 뒤에 적은 답 ${extra}개(표에 없음)` : ''}</p>
      <div style="overflow:auto"><table class="cmp"><thead><tr><th>시각</th><th>그</th><th>나</th><th>같은 행동?</th></tr></thead><tbody>${rows}</tbody></table></div>
      ${sizeBlock(tr, steps)}
      <div class="row end">
        <button class="btn danger" id="cmpClear">이 매매 답 지우기</button>
        <button class="btn" id="cmpAll">전체 보기로</button>
        <button class="btn" id="cmpEnd">리플레이 끝내기</button>
        <button class="btn accent" data-close>닫기</button>
      </div>`;
    $('cmpClear').addEventListener('click', () => {
      if (!confirm(`${tr.id}에 적은 답을 모두 지울까요?`)) return;
      answers.clear(tr.id); closeModal($('cmpModal')); update(); marks.refresh();
    });
    $('cmpAll').addEventListener('click', () => { closeModal($('cmpModal')); if (R.blind) toggleBlind(); showTrade(tr); });
    $('cmpEnd').addEventListener('click', () => { closeModal($('cmpModal')); end(); });
    openModal('cmpModal');
  }

  // 비교 표의 「나」 칸: 행동 · 방향 · 비중 · 스탑 + 진입이면 시각 차와 시나리오 두 칸
  function mineCell(a, e) {
    const sz = a.size ? ` · 비중 ${Object.fromEntries(SIZE3)[a.size] || a.size}` : '';
    let h = `${ACT_LABEL[a.act] || a.act}${a.side ? ` ${SIDE_LABEL[a.side]}` : ''}${sz}${Number.isFinite(a.stop) ? ` · 스탑 ${fmtPrice(a.stop)}` : ''}`;
    if (e.type === 'entry' && a.act === 'enter') {
      if (Number.isFinite(a.at_t)) {
        const m = Math.round((e.t - a.at_t) / 60);
        h += `<div class="tdiff">나: ${hhmm(a.at_t)} 진입 / 그: ${hhmm(e.t)} 진입 → ${m > 0 ? `${fmtMins(m)} 먼저` : m < 0 ? `${fmtMins(-m)} 늦게` : '같은 시각'}</div>`;
      } else h += '<div class="tdiff">그의 진입 시각에 적음</div>';
      if (a.if_right) h += `<div class="scn"><b>맞다면</b> ${esc(a.if_right)}</div>`;
      if (a.if_wrong) h += `<div class="scn"><b>틀렸다면</b> ${esc(a.if_wrong)}</div>`;
    }
    if (a.memo) h += `<div class="src">메모: ${esc(a.memo)}</div>`;
    return h;
  }

  // 비중 — 나 vs 그 쪽 단서 (판정 아님 · 원문 인용). 「같은 행동?」에는 넣지 않는다
  function sizeBlock(tr, steps) {
    const L = Object.fromEntries(SIZE3);
    const mine = [];
    tr.events.forEach((e, i) => { const a = steps[i]; if (a && a.size) mine.push(`${e.type === 'entry' ? '진입' : `${hhmm(e.t)} 추가 전`} ${L[a.size] || a.size}`); });
    const words = BIG_WORDS.map(w => w.replace(/\s+/g, ''));
    const a0 = tr.events[0].t - 20 * 60, a1 = tradeEnd(tr);
    const hits = vault.posts.filter(p => p.t >= a0 && p.t <= a1 && !p.photo && words.some(w => p.text.replace(/\s+/g, '').includes(w)));
    const flagBig = tr.flags.includes('승부수');
    const cums = tr.events.map(e => e.cum).filter(Number.isFinite);
    const clues = hits.length || flagBig
      ? `${flagBig ? '<div class="row" style="margin:0 0 4px"><span class="flag">꼬리표: 승부수</span></div>' : ''}
         ${hits.length ? `<ul class="clues">${hits.map(p => `<li><div class="eh">${fmtUtc(p.t)}</div><div class="tx">${esc(p.text)}</div></li>`).join('')}</ul>` : ''}`
      : '<div>큰 비중 선언 없음</div>';
    return `<div class="label">비중 — 나란히 보기 (판정 아님)</div>
      <dl class="kv" style="margin-top:4px">
        <dt>나</dt><dd>${mine.length ? mine.join(' · ') : '적지 않음'}</dd>
        <dt>그 쪽 단서</dt><dd style="font-family:var(--body)">${clues}
          ${cums.length ? `<div style="margin-top:6px">누적 최대 ${Math.max(...cums)}% <span class="note">— 누적은 그날 배정 시드 안의 비중. 10월 중순부터 100%가 흔하다. 계좌 전체 비중이 아님</span></div>` : ''}</dd>
      </dl>
      <p class="sub" style="margin:0">단서 = 진입 20분 전 ~ 종료 사이 그의 글 중 큰 비중 낱말(${BIG_WORDS.join(' · ')})이 든 것, 원문 그대로.</p>`;
  }

  $('rbMine').addEventListener('click', openMine);
  $('rbPrev').addEventListener('click', () => jumpEvent(-1));
  // 다음 매매: 시각순으로 그다음(차트에 올릴 수 있는) 매매를 같은 보기 모드로
  function nextTrade() {
    if (!R.trade) return;
    const t0 = R.trade.events[0].t;
    const nx = vault.trades.find(x => onChart(x) && x !== R.trade && x.events[0].t > t0);
    if (!nx) { toast('마지막 매매입니다', { ms: 2000 }); return; }
    start(nx, 'watch');
  }
  $('rbNextTrade').addEventListener('click', nextTrade);
  $('rbStep').addEventListener('click', () => { stopPlay(); step(); });
  $('rbNext').addEventListener('click', next);
  $('rbPlay').addEventListener('click', play);
  $('rbSpeed').addEventListener('change', () => { if (R.timer) { stopPlay(); play(); } });
  $('rbBlind').addEventListener('click', toggleBlind);
  $('rbEnd').addEventListener('click', end);

  return { start, end, step, next, play, stopPlay, openMine, pickAt, finish, prev: () => jumpEvent(-1),
    fwd: () => stepWatch(false), back: () => seekTo(R.now - 60), seekTo };
})();

// 매매 목록
function renderTradeList() {
  const ul = $('tradeList'); ul.innerHTML = '';
  $('tradeCount').textContent = vault.trades.length;
  if (!vault.trades.length) {
    const li = document.createElement('li');
    li.innerHTML = `<div class="side-empty" style="padding:6px 2px">${vault.enc && !vault.posts.length ? '🔒 글·장부가 잠겨 있습니다 — 관점 패널에서 비밀번호를 넣으세요.' : '매매 데이터가 없습니다.'}</div>`;
    ul.appendChild(li); return;
  }
  $('listBlindChk').checked = listPrefs.blind;
  document.querySelectorAll('#startChips button').forEach(b => b.classList.toggle('on', b.dataset.s === listPrefs.start));
  const watch = listPrefs.mode === 'watch';
  $('tradeModal').classList.toggle('m-watch', watch); $('tradeModal').classList.toggle('m-practice', !watch);
  document.querySelectorAll('#modeChips button').forEach(b => b.classList.toggle('on', b.dataset.m === listPrefs.mode));
  for (const tr of vault.trades) {
    const B = tradeBasics(tr);
    const n = Object.keys(answers.steps(tr.id)).length;
    const li = document.createElement('li');
    const go = document.createElement('button'); go.className = 'trow';
    const hide = !watch && hideAnswer(tr); // 보기 모드는 그대로 보는 것이라 숨기지 않는다
    if (hide) { // 목록 블라인드: 날짜 · 시각 · id · ✍만
      go.classList.add('blind');
      go.innerHTML = `<span class="d">${fmtUtc(tr.events[0].t)}</span><span class="d id">${esc(tr.id)}</span>
        ${onChart(tr) ? '' : `<span class="flag">${esc(tr.asset)}</span>`}${n ? `<span class="flag mine">✍ ${n}</span>` : ''}`;
    } else go.innerHTML = `<span class="d">${fmtUtc(tr.events[0].t)}</span><span class="side-chip ${tr.side}">${SIDE_LABEL[tr.side] || esc(tr.side)}</span>
      <span class="res ${resCls(mainResult(B))}" title="${B.wresult != null ? '비중 반영(누적 %)' : '첫 진입가 → 종료가'}${missingEv(tr) ? ' · 사건 빠짐: 복기에 나온 추가·정리가 장부에 없음' : ''}">${mainResult(B) == null ? (tr.status === 'closed' ? '—' : '종료 없음') : fmtPct(mainResult(B)) + (B.wresult != null ? '<sup>w</sup>' : '')}${missingEv(tr) ? ' ⚠' : ''}</span>
      ${onChart(tr) ? '' : `<span class="flag">${esc(tr.asset)}</span>`}
      <span class="d">${esc(tr.id)}</span>
      ${tr.flags.map(f => `<span class="flag">${esc(f)}</span>`).join('')}
      ${tr.confidence === 'low' ? '<span class="flag low">확인 필요</span>' : ''}
      ${n ? `<span class="flag mine">✍ ${n}</span>` : ''}`;
    go.title = watch ? '보기 리플레이 (그대로 재생)' : '블라인드 리플레이 시작';
    go.addEventListener('click', () => {
      if (!onChart(tr)) { closeModal($('tradeModal')); openCard(tr); toast(`${tr.asset} 매매는 BTC 차트로 리플레이할 수 없습니다 — 원문만 봅니다`, { ms: 3500 }); return; }
      replay.start(tr);
    });
    const see = document.createElement('button'); see.className = 'tbtn';
    see.textContent = hide ? '답 보기' : '요약'; see.title = '원문·요약 카드';
    see.addEventListener('click', () => {
      if (hide && !confirm(`${tr.id} — 결과가 보입니다. 볼까요?`)) return;
      if (hide) answers.reveal(tr);
      closeModal($('tradeModal')); showTrade(tr); openCard(tr);
    });
    li.append(go, see);
    ul.appendChild(li);
  }
}
document.querySelectorAll('#modeChips button').forEach(b => b.addEventListener('click', () => {
  listPrefs.mode = b.dataset.m; saveListPrefs(); renderTradeList();
}));
$('listBlindChk').addEventListener('change', e => { listPrefs.blind = e.target.checked; saveListPrefs(); renderTradeList(); });
document.querySelectorAll('#startChips button').forEach(b => b.addEventListener('click', () => {
  listPrefs.start = b.dataset.s; saveListPrefs();
  document.querySelectorAll('#startChips button').forEach(x => x.classList.toggle('on', x === b));
}));
// 무작위로 하나: 차트에 올릴 수 있는 매매 중 — 연습은 아직 답을 안 적은 것, 보기는 아직 안 본 것 우선
$('randomBtn').addEventListener('click', () => {
  const ok = vault.trades.filter(onChart);
  if (!ok.length) { toast('리플레이할 매매가 없습니다', { error: true }); return; }
  const fresh = ok.filter(tr => (listPrefs.mode === 'watch' ? !answers.isRevealed(tr.id) : !Object.keys(answers.steps(tr.id)).length));
  const pool = fresh.length ? fresh : ok;
  replay.start(pool[Math.floor(Math.random() * pool.length)]);
});
$('replayBtn').addEventListener('click', () => {
  if (R.trade && R.mode === 'watch') { replay.end(); renderTradeList(); openModal('tradeModal'); return; } // 보기 중엔 다른 매매 고르기
  if (R.trade) {
    if (R.blind && R.step < R.trade.events.length && !confirm('아직 끝나지 않았습니다 — 나란히 보기를 열면 남은 사건이 다 보입니다. 열까요?')) return;
    replay.finish(); return;
  }
  renderTradeList(); openModal('tradeModal');
});

// ───────────────────────── 시점 북마크 (보던 시각·봉 간격·확대 정도를 저장 → 누르면 그대로 돌아감)
// 저장 형식: { id, name, t (화면 가운데 실제 ms), iv, w (보이는 봉 수) }
const bookmarks = (() => {
  const ok = b => b && typeof b.id === 'string' && typeof b.name === 'string'
    && Number.isFinite(b.t) && IVS[b.iv] && Number.isFinite(b.w);
  let list = (store.get(BM_KEY, []) || []).filter(ok);
  const persist = () => {
    if (!store.set(BM_KEY, list)) toast('이 브라우저에 저장하지 못했습니다', { error: true });
    render();
  };

  function render() {
    const ul = $('bmList');
    ul.innerHTML = '';
    if (!list.length) {
      const li = document.createElement('li'); li.className = 'bm-empty';
      li.textContent = '아직 없음 — 공부하던 자리에서 저장해 두면 여기서 바로 돌아갑니다';
      ul.appendChild(li);
    }
    for (const b of list) {
      const li = document.createElement('li');
      const go = document.createElement('button'); go.className = 'bm-go';
      const nm = document.createElement('span'); nm.className = 'bm-name'; nm.textContent = b.name;
      const sub = document.createElement('span'); sub.className = 'bm-sub';
      sub.textContent = `${fmtChartTime(msToChart(b.t))} · ${IV_LABEL[b.iv]}`;
      go.append(nm, sub);
      go.addEventListener('click', () => { closeModal($('gotoModal')); goTo(b); });
      const del = document.createElement('button'); del.className = 'bm-del'; del.textContent = '✕'; del.title = '삭제';
      del.addEventListener('click', () => {
        if (!confirm(`'${b.name}' 북마크를 지울까요?`)) return;
        list = list.filter(x => x.id !== b.id); persist();
      });
      li.append(go, del);
      ul.appendChild(li);
    }
    $('bmCount').textContent = list.length;
  }

  function goTo(b) {
    if (b.iv !== S.iv) switchInterval(b.iv, { centerMs: b.t, width: b.w });
    else jumpTo(b.t, { mark: false, width: b.w });
  }

  function saveCurrent(name) {
    const r = ts.getVisibleLogicalRange();
    if (!r || !S.bars.length) { toast('차트가 아직 안 떴습니다', { error: true }); return; }
    const t = chartToMs(logicalToTime((r.from + r.to) / 2));
    const b = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
      name: (name || '').trim() || fmtChartTime(msToChart(t)),
      t, iv: S.iv, w: Math.round(r.to - r.from),
    };
    list.unshift(b); persist();
    toast(`📌 '${b.name}' 저장했습니다`);
  }

  function importMany(arr) {
    if (!Array.isArray(arr)) return 0;
    const have = new Set(list.map(b => b.id));
    let added = 0;
    for (const b of arr) {
      if (!ok(b) || have.has(b.id)) continue;
      list.push({ id: b.id, name: b.name, t: b.t, iv: b.iv, w: b.w }); have.add(b.id); added++;
    }
    list.sort((a, b) => b.id.localeCompare(a.id)); // 최근 저장한 것이 위로 (id가 저장 시각 기반)
    persist();
    return added;
  }

  render();
  return { all: () => list.slice(), count: () => list.length, saveCurrent, importMany, goTo };
})();

$('bmSave').addEventListener('click', () => { bookmarks.saveCurrent($('bmName').value); $('bmName').value = ''; });
$('bmName').addEventListener('keydown', e => { if (e.key === 'Enter') $('bmSave').click(); });

// ───────────────────────── 팝업
function openModal(id) { $(id).classList.add('show'); }
function closeModal(el) {
  el.classList.remove('show');
  if (el.contains(document.activeElement)) document.activeElement.blur(); // 숨은 입력칸이 단축키를 막지 않게
}
document.querySelectorAll('.backdrop').forEach(bd => {
  bd.addEventListener('click', e => { if (e.target === bd || e.target.hasAttribute('data-close')) closeModal(bd); });
});

// 날짜 이동 (입력은 KST)
function kstInputValue(ms) {
  const d = new Date(ms + KST * 1000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}
function parseKstInput(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(v || '');
  if (!m) return null;
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) - KST * 1000;
}
$('gotoBtn').addEventListener('click', () => {
  const inp = $('gotoInput');
  inp.min = kstInputValue(klines.startMs());
  inp.max = kstInputValue(klines.endMs());
  if (!inp.value) {
    const r = ts.getVisibleLogicalRange();
    inp.value = kstInputValue(r && S.bars.length ? chartToMs(logicalToTime((r.from + r.to) / 2)) : klines.endMs());
  }
  openModal('gotoModal');
});
function doGoto(ms) {
  if (ms == null || isNaN(ms)) { toast('날짜·시각을 입력하세요', { error: true }); return; }
  ms = clampMs(ms);
  if (blindOn() && ms > R.now * 1000) { ms = R.now * 1000; toast('블라인드 중이라 「여기까지」보다 뒤로는 못 갑니다', { ms: 2500 }); }
  closeModal($('gotoModal'));
  jumpTo(ms);
}
$('gotoGo').addEventListener('click', () => doGoto(parseKstInput($('gotoInput').value)));
$('gotoInput').addEventListener('keydown', e => { if (e.key === 'Enter') doGoto(parseKstInput(e.target.value)); });
document.querySelectorAll('#gotoModal [data-date]').forEach(b => b.addEventListener('click', () => {
  $('gotoInput').value = b.dataset.date;
  doGoto(parseKstInput(b.dataset.date));
}));

// 최신으로 = 2024-12-06 마지막 봉 (리플레이 중이면 「여기까지」)
$('latestBtn').addEventListener('click', () => {
  S.jumpT = null;
  if (blindOn() || Q.on) { ts.scrollToRealTime(); refreshAll(); }
  else if (S.atLatest) { ts.scrollToRealTime(); refreshAll(); }
  else loadLatest();
});

// 내보내기 / 가져오기 (그림 · 북마크 · 리플레이 답을 한 JSON으로 — 형식은 README)
function exportPayload() {
  return JSON.stringify({
    app: '99-replay', version: 1, symbol: SYMBOL,
    exportedAt: new Date().toISOString(), drawings: drawings.all(), bookmarks: bookmarks.all(),
    replay: { key: ANS_KEY, answers: answers.all() },
  }, null, 1);
}
function countsText() { return `그림 ${drawings.count()}개 · 북마크 ${bookmarks.count()}개 · 리플레이 답 ${answers.count()}매매`; }
$('dataBtn').addEventListener('click', () => {
  // 화면 높이 확인용 (폰 아래 빈칸 문제를 볼 때 이 줄을 캡쳐)
  const pr = document.createElement('div');
  pr.style.cssText = 'position:fixed;padding:env(safe-area-inset-top) 0 env(safe-area-inset-bottom);visibility:hidden';
  document.body.appendChild(pr);
  const cs = getComputedStyle(pr), app = document.querySelector('.app').getBoundingClientRect();
  $('dbgLine').textContent = `화면 ${screen.width}×${screen.height} · 창 ${innerWidth}×${innerHeight} · 보이는 ${window.visualViewport ? Math.round(visualViewport.height) : '-'} · 문서 ${document.documentElement.clientHeight} · 앱 ${Math.round(app.top)}~${Math.round(app.bottom)} · 위 ${parseFloat(cs.paddingTop)} 아래 ${parseFloat(cs.paddingBottom)} · ${navigator.standalone ? '홈 화면 앱' : '브라우저'} · v=27`;
  pr.remove();
  $('drawCount').textContent = drawings.count();
  $('bmCount2').textContent = bookmarks.count();
  $('ansCount').textContent = answers.count();
  openModal('dataModal');
});
$('exportFile').addEventListener('click', () => {
  const blob = new Blob([exportPayload()], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `99-replay-${kstInputValue(Date.now()).replace(/[-:]/g, '').replace('T', '-')}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
});
$('exportCopy').addEventListener('click', async () => {
  const text = exportPayload();
  try { await navigator.clipboard.writeText(text); toast(`${countsText()}를 복사했습니다`); }
  catch { $('importText').value = text; $('importText').select(); toast('자동 복사가 막혀 있어요 — 아래 칸의 텍스트를 직접 복사하세요', { ms: 5000 }); }
});
function importText(text) {
  let data;
  try { data = JSON.parse(text); } catch { toast('JSON 형식이 아닙니다', { error: true }); return; }
  const arr = Array.isArray(data) ? data : data && data.drawings;
  const ans = data && data.replay && data.replay.answers;
  if (!Array.isArray(arr) && !ans) { toast('그림·리플레이 답을 찾지 못했습니다', { error: true }); return; }
  const { added, bad } = Array.isArray(arr) ? drawings.importMany(arr) : { added: 0, bad: 0 };
  const bmAdded = bookmarks.importMany(data && data.bookmarks);
  const ansAdded = answers.importMany(ans);
  $('drawCount').textContent = drawings.count();
  $('bmCount2').textContent = bookmarks.count();
  $('ansCount').textContent = answers.count();
  marks.refresh();
  toast(`그림 ${added}개${bmAdded ? ` · 북마크 ${bmAdded}개` : ''}${ansAdded ? ` · 리플레이 답 ${ansAdded}칸` : ''} 가져왔습니다${bad ? ` (잘못된 항목 ${bad}개 건너뜀)` : ''}`);
}
$('importFileBtn').addEventListener('click', () => $('importFile').click());
$('importFile').addEventListener('change', async e => {
  const f = e.target.files[0]; if (!f) return;
  importText(await f.text());
  e.target.value = '';
});
$('importPaste').addEventListener('click', () => {
  const v = $('importText').value.trim();
  if (!v) { toast('붙여넣은 내용이 없습니다', { error: true }); return; }
  importText(v);
  $('importText').value = '';
});
$('clearAll').addEventListener('click', () => {
  if (!drawings.count()) return;
  if (!confirm(`그림 ${drawings.count()}개를 모두 지울까요? (먼저 내보내기로 백업 권장)`)) return;
  drawings.clear();
  $('drawCount').textContent = 0;
});

// 봉 간격 버튼
document.querySelectorAll('#ivSeg button').forEach(b => b.addEventListener('click', () => switchInterval(b.dataset.iv)));

// 단축키 (PC)
document.addEventListener('keydown', e => {
  const inField = e.target.matches('input, textarea, select');
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !inField) {
    e.preventDefault(); undo(); return;
  }
  if (inField || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'Escape') {
    const open = document.querySelector('.backdrop.show');
    if (open) closeModal(open);
    else { R.pick = false; Q.picking = false; select(null); setTool(null); }
    return;
  }
  if ((e.key === 'Delete' || e.key === 'Backspace') && drawings.getSel()) { $('hintDelete').click(); return; }
  if (document.querySelector('.backdrop.show')) return;
  // 1초 리플레이: Space 재생/멈춤 · → 지금 봉 마감까지
  if (Q.on) {
    if (e.key === ' ') { e.preventDefault(); q.toggle(); return; }
    if (e.key === 'ArrowRight') { e.preventDefault(); q.nextBar(); return; }
    if (e.key === '[' || e.key === ']') { e.preventDefault(); q.speedStep(e.key === ']' ? 1 : -1); return; }
  }
  // 리플레이: → 1봉 · Shift+→ 다음 사건 · Space 자동재생
  if (R.trade) {
    if (R.mode === 'watch' && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { // →/← 1봉, Shift면 사건 단위
      e.preventDefault(); replay.stopPlay();
      if (e.key === 'ArrowRight') { if (e.shiftKey) replay.next(); else replay.fwd(); } else if (e.shiftKey) replay.prev(); else replay.back();
      return;
    }
    if (e.key === 'ArrowRight') { e.preventDefault(); if (e.shiftKey) replay.next(); else { replay.stopPlay(); replay.step(); } return; }
    if (e.key === ' ') { e.preventDefault(); replay.play(); return; }
  }
  const map = { h: 'hline', v: 'vline', b: 'box', d: 'dot', r: 'ray', t: 'text', e: 'erase' };
  const k = e.key.toLowerCase();
  if (map[k]) setTool(tool === map[k] ? null : map[k]);
  else if (k === 'g') $('gotoBtn').click();
  else if (k === 'l') $('latestBtn').click();
  else if (k === 'p' && MODE === 'nine') $('replayBtn').click();
  else if (k === 'o' && MODE === 'nine') $('sideBtn').click();
  else if (k === 'm' && MODE === 'nine') marks.toggle();
  else if (k === 's' && MODE === 'my') $('secBtn').click();
  else if (k === 'n' && R.trade) replay.next();
  else if (k === '1') switchInterval('1m');
  else if (k === '2') switchInterval('5m');
  else if (k === '3') switchInterval('15m');
  else if (k === '4') switchInterval('1h');
});

// 와이드 버튼
let wantWide = false;
$('wideBtn')?.addEventListener('click', () => {
  wantWide = !wantWide;
  store.set(PREF_KEY, { ...store.get(PREF_KEY, {}), wide: wantWide });
  wide.apply(wantWide);
  applyPhone();
});
window.addEventListener('resize', () => { wide.apply(wantWide); applyPhone(); });

// ───────────────────────── 1초 리플레이 (차트 탭) — 고른 봉부터 바이낸스 1초봉으로 봉을 다시 쌓는다
// 1초봉은 저장소에 두지 않고 그때그때 받는다(3시간씩, 다 써 가면 다음 3시간). 정적 시세는 고른 봉 앞까지만 두고
// 그 뒤 봉은 1초봉으로 새로 만든다 → 앞날이 보이지 않는다. ✕로 끝내면 정적 시세로 돌아가 그 뒤 실제 흐름이 보인다.
const q = (() => {
  const CHUNK = 3 * 3600;
  const wrap = document.querySelector('.chart-wrap');
  let raf = 0, lastTs = 0, loading = null;

  // [a, b) UTC 초의 1초봉 — 1000개씩 4개 동시에
  async function fetchRange(a, b) {
    const parts = [];
    for (let s = a; s < b; s += 1000) parts.push([s, Math.min(b, s + 1000)]);
    const out = [];
    for (let i = 0; i < parts.length; i += 4) {
      const got = await Promise.all(parts.slice(i, i + 4).map(([s, e]) =>
        fetchJson(`${BAPI}&interval=1s&startTime=${s * 1000}&endTime=${e * 1000 - 1}&limit=1000`, 15000)));
      for (const rows of got) for (const r of rows) out.push(r);
    }
    return out;
  }
  // 다음 묶음을 받아 이어 붙인다 (빈 초는 앞 종가 · 거래량 0으로 채움)
  function more() {
    if (loading || Q.end) return loading;
    const a = Q.base + Q.n, now = Math.floor(Date.now() / 1000) - 2, b = Math.min(a + CHUNK, now), gen = Q.gen;
    if (b <= a) { Q.end = true; return null; }
    loading = fetchRange(a, b).then(rows => {
      if (gen !== Q.gen) return;
      const by = new Map(rows.map(r => [Math.floor(r[0] / 1000), r]));
      let pc = Q.n ? Q.C[Q.n - 1] : rows.length ? +rows[0][1] : 0;
      for (let t = a; t < b; t++) {
        const r = by.get(t);
        if (r) { Q.O.push(+r[1]); Q.H.push(+r[2]); Q.L.push(+r[3]); Q.C.push(+r[4]); Q.V.push(+r[5]); Q.B.push(+r[9]); pc = +r[4]; }
        else { Q.O.push(pc); Q.H.push(pc); Q.L.push(pc); Q.C.push(pc); Q.V.push(0); Q.B.push(0); }
      }
      Q.n += b - a;
      if (b >= now) Q.end = true;
    }).finally(() => { loading = null; });
    return loading;
  }
  // i번째 초를 지금 간격의 봉에 더한다
  function addSec(i) {
    const s = sec(), bt = Math.floor((Q.base + i + KST) / s) * s, b = S.bars[S.bars.length - 1];
    if (b && b.time === bt) { if (Q.H[i] > b.high) b.high = Q.H[i]; if (Q.L[i] < b.low) b.low = Q.L[i]; b.close = Q.C[i]; b.v += Q.V[i]; b.b += Q.B[i]; }
    else S.bars.push({ time: bt, open: Q.O[i], high: Q.H[i], low: Q.L[i], close: Q.C[i], v: Q.V[i], b: Q.B[i] });
  }
  const plain = b => ({ time: b.time, open: b.open, high: b.high, low: b.low, close: b.close });
  // 고른 봉 앞까지의 정적 봉 (그 달 + 앞 달)
  async function staticUpTo(iv) {
    const s = IVS[iv], cut = Math.floor((Q.t0 + KST) / s) * s, all = klines.months(iv);
    let i = all.indexOf(ymOf(cut)); if (i < 0) i = all.length - 1;
    const want = all.slice(Math.max(0, i - 1), i + 1);
    const bars = await loadMonths(iv, want);
    return { ms: want, bars: bars.slice(0, lowerBound(bars, cut)), cut };
  }
  function rebuild(st) {
    S.bars = st.bars; S.ms = st.ms;
    for (let i = st.cut - KST - Q.base; i < Q.p; i++) addSec(i);
    setEdges(); pushSeries(true);
    const r = curRange(), w = r ? Math.max(60, r.to - r.from) : 120, n = S.bars.length;
    setRange({ from: n - w * 0.7, to: n + w * 0.3 });
    refreshAll(); updateLegend(); info();
  }
  function fmtSec(t) {
    const d = new Date((t + KST) * 1000);
    return `${pad(d.getUTCMonth() + 1)}.${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
  }
  function info() {
    const fs = fmtSec(Q.base + Q.p);
    $('qClock').innerHTML = `<span class="d">${fs.slice(0, 6)}</span>${fs.slice(6)}`;
    $('qInfo').textContent = `${fmtSec(Q.t0).slice(0, 11)}부터`;
  }

  function pick() {
    if (MODE !== 'my') return;
    if (Q.on) { toast('1초 리플레이 중입니다 — ✕로 끝내고 새로 고르세요', { ms: 2500 }); return; }
    setTool(null); select(null);
    Q.picking = true;
    showHint('1초 리플레이 — 시작할 봉을 누르세요 (그 봉부터 가려지고 1초씩 다시 쌓입니다)');
  }
  async function start(tSec) {
    Q.picking = false; showHint(null);
    if (MODE !== 'my') return;
    const now = Math.floor(Date.now() / 1000);
    const t0 = Math.floor(Math.max(klines.startMs() / 1000, tSec) / 60) * 60;
    if (t0 > now - 600) { toast('너무 최근입니다 — 10분 넘게 지난 봉을 고르세요', { error: true }); return; }
    setPlay(false);
    Object.assign(Q, { gen: Q.gen + 1, t0, base: Math.floor(t0 / 3600) * 3600, n: 0, end: false, acc: 0, guesses: [], vt: null, vtrades: [], O: [], H: [], L: [], C: [], V: [], B: [] });
    vtCloseForm(); vtDrawLines(); vtUi();
    const gone = drawings.dropOtherQ(t0);
    Q.p = t0 - Q.base;
    const gen = Q.gen;
    setBusy(true); toast('1초봉 받는 중…', { ms: 30000 });
    try {
      await more();
      if (gen !== Q.gen) return;
      if (Q.n <= Q.p) throw new Error('그 시각의 1초봉이 없습니다');
      const st = await staticUpTo(S.iv);
      if (gen !== Q.gen) return;
      Q.on = true; S.gen++; S.loadingLeft = S.loadingRight = false;
      $('qbar').hidden = false; wrap.classList.add('replaying');
      fitBar();
      rebuild(st);
      toast(`${fmtSec(t0).slice(0, 11)}부터 1초씩 — ▶ 재생${gone ? ` · 지난 문제 그림 ${gone}개 지움` : ''}`, { ms: 2500 });
    } catch (e) {
      if (gen === Q.gen) { Q.t0 = 0; refreshAll(); toast('1초봉을 받지 못했습니다', { error: true, detail: e.message, retry: () => start(tSec) }); }
    } finally { setBusy(false); }
  }
  // n초 쌓기 — 오른쪽 끝을 보고 있으면 화면도 따라간다
  function step(n) {
    if (!Q.on) return;
    n = Math.min(n, Q.n - Q.p);
    if (n <= 0) {
      if (Q.end) { setPlay(false); toast('지금 시각까지 다 봤습니다 — ✕로 끝내면 전체가 보입니다', { ms: 4000 }); }
      else more();
      return;
    }
    const r = ts.getVisibleLogicalRange(), len0 = S.bars.length, follow = r && r.to >= len0 - 2;
    let hit = false;
    for (let j = 0; j < n && !hit; j++) { addSec(Q.p); hit = vtTick(Q.p++); }
    if (hit) setPlay(false);
    for (let i = Math.max(0, len0 - 1); i < S.bars.length; i++) series.update(plain(S.bars[i]));
    shownLen = S.bars.length; shownSrc = S.bars;
    const added = S.bars.length - len0;
    if (follow && added > 0) ts.setVisibleLogicalRange({ from: r.from + added, to: r.to + added });
    if (Q.n - Q.p < 1800) more();
    updateLegend(); info(); vtUi();
    if (added) refreshAll();
  }
  function nextBar() {
    if (!Q.on) return;
    setPlay(false);
    const t = Q.base + Q.p, s = sec();
    step(Math.floor((t + KST) / s) * s + s - KST - t);
  }
  function loop(now) {
    raf = 0;
    if (!Q.play) return;
    const dt = Math.min((now - lastTs) / 1000, 1); lastTs = now;
    Q.acc += dt * Q.speed;
    const n = Math.floor(Q.acc);
    if (n > 0) { Q.acc -= n; step(n); }
    if (Q.play) raf = requestAnimationFrame(loop);
  }
  function setPlay(v) {
    Q.play = !!v && Q.on; Q.acc = 0;
    const b = $('qPlay'); b.innerHTML = Q.play ? '⏸<span class="lbl"> 멈춤</span>' : '▶<span class="lbl"> 재생</span>'; b.classList.toggle('on', Q.play);
    if (Q.play && !raf) { lastTs = performance.now(); raf = requestAnimationFrame(loop); }
  }
  async function setIv(iv) {
    const was = Q.play; setPlay(false);
    S.iv = iv;
    store.set(PREF_KEY, { ...store.get(PREF_KEY, {}), iv });
    document.querySelectorAll('#ivSeg button').forEach(b => b.classList.toggle('on', b.dataset.iv === iv));
    const gen = ++S.gen;
    setBusy(true);
    try {
      const st = await staticUpTo(iv);
      if (gen !== S.gen || !Q.on || S.iv !== iv) return;
      rebuild(st); setPlay(was);
    } catch (e) { toast('시세를 읽지 못했습니다', { error: true, detail: e.message }); }
    finally { setBusy(false); }
  }
  // 끝내기: 정적 시세로 돌아가 그 뒤 실제 흐름을 본다 (시작선 · 판정은 다음 1초 리플레이 전까지 남는다)
  function end() {
    Q.picking = false;
    if (!Q.on) { showHint(null); return; }
    setPlay(false);
    if (Q.vt) vtExit(nowP(), '끝냄');
    vtCloseForm();
    const at = (Q.base + Q.p) * 1000;
    Q.on = false; Q.gen++;
    $('qbar').hidden = true; wrap.classList.remove('replaying');
    fitBar();
    S.bars = []; S.ms = []; shownLen = 0; delete cache[S.iv];
    jumpTo(at, { mark: false, pos: 0.5 });
    if (Q.vtrades.length) toast(`가상 매매 ${Q.vtrades.length}건 — 그 뒤 실제 흐름과 비교해 보세요`, { ms: 3000 });
  }


  // ───── 가상 주문: 지금 가격에 진입 · 스탑/타겟은 1초봉 고가·저가로 체결 (같은 초에 둘 다 닿으면 스탑 먼저)
  const VT_KEY = 'nine9Replay.vtrades.v1', VT_PREF = 'nine9Replay.vtPref.v1';
  let vtLines = [], vtForm = null; // vtForm: { mode: 'new'|'edit', dir }
  const nowP = () => (Q.p ? Q.C[Q.p - 1] : null), nowT = () => Q.base + Q.p - 1;
  const fmtT = t => fmtSec(t).slice(6);
  const num = id => { const v = parseFloat($(id).value); return Number.isFinite(v) && v > 0 ? v : null; };
  function rOf(v, px) { const risk = v.dir * (v.ep - v.sl0); return risk > 0 ? v.dir * (px - v.ep) / risk : null; }
  function accOf(v, px) { return v.dir * (px - v.ep) / v.ep * v.lev * v.size; } // 계좌 % (수수료 빼지 않음)
  function vtDrawLines() {
    for (const l of vtLines) series.removePriceLine(l);
    vtLines = [];
    const v = Q.vt; if (!v) return;
    const add = (price, color, title, style) => vtLines.push(series.createPriceLine({ price, color, lineWidth: 1, lineStyle: style, axisLabelVisible: true, title }));
    add(v.ep, C.exit, v.dir > 0 ? '롱' : '숏', 2);
    if (v.sl) add(v.sl, C.down, '스탑', 0);
    if (v.tp) add(v.tp, C.up, '타겟', 0);
  }
  function vtCheck(price, dir, sl, tp) {
    if (sl && (dir > 0 ? sl >= price : sl <= price)) return `스탑은 ${dir > 0 ? '진입가 아래' : '진입가 위'}여야 합니다`;
    if (tp && (dir > 0 ? tp <= price : tp >= price)) return `타겟은 ${dir > 0 ? '진입가 위' : '진입가 아래'}여야 합니다`;
    return '';
  }
  function vtCalc() {
    if (!vtForm) return;
    const ep = vtForm.mode === 'edit' ? Q.vt.ep : nowP(), dir = vtForm.dir, sl = num('vtSL'), tp = num('vtTP');
    const lev = num('vtLev') || 1, size = (num('vtSize') || 100) / 100;
    const bits = [];
    if (sl) bits.push(`스탑 ${fmtPct(-Math.abs(ep - sl) / ep * 100)} → 계좌 ${fmtPct(-Math.abs(ep - sl) / ep * lev * size * 100)}`);
    if (sl && tp) bits.push(`손익비 ${(Math.abs(tp - ep) / Math.abs(ep - sl)).toFixed(2)}`);
    const bad = vtCheck(vtForm.mode === 'edit' ? nowP() : ep, dir, sl, tp);
    $('vtCalc').textContent = bad || bits.join(' · ');
  }
  function vtOpenForm(mode, dir) {
    if (!Q.on || !Q.p) return;
    if (mode === 'new' && Q.vt) { toast('이미 포지션이 있습니다 — 청산 뒤 새로 들어가세요', { ms: 2500 }); return; }
    setPlay(false);
    vtForm = { mode, dir };
    const pref = store.get(VT_PREF, { lev: 10, size: 50 });
    $('vtDir').textContent = mode === 'edit' ? `${dir > 0 ? '롱' : '숏'} 수정` : `${dir > 0 ? '롱' : '숏'} ${fmtPrice(nowP())}`;
    $('vtDir').style.color = dir > 0 ? C.up : C.down;
    $('vtLev').value = mode === 'edit' ? Q.vt.lev : pref.lev; $('vtSize').value = mode === 'edit' ? Q.vt.size * 100 : pref.size;
    $('vtLev').disabled = $('vtSize').disabled = mode === 'edit';
    $('vtSL').value = mode === 'edit' && Q.vt.sl ? Q.vt.sl : ''; $('vtTP').value = mode === 'edit' && Q.vt.tp ? Q.vt.tp : '';
    $('vtGo').textContent = mode === 'edit' ? '수정' : '진입';
    $('vtForm').hidden = false; $('qbar').classList.add('forming'); vtCalc();
  }
  function vtCloseForm() { vtForm = null; Q.vpick = null; $('vtForm').hidden = true; $('qbar').classList.remove('forming'); showHint(null); }
  function vtGo() {
    if (!vtForm) return;
    const sl = num('vtSL'), tp = num('vtTP');
    if (vtForm.mode === 'new') {
      const ep = nowP(), dir = vtForm.dir, lev = num('vtLev') || 1, size = (num('vtSize') || 100) / 100;
      const bad = vtCheck(ep, dir, sl, tp); if (bad) { toast(bad, { error: true }); return; }
      store.set(VT_PREF, { lev, size: size * 100 });
      Q.vt = { q: Q.t0, dir, t: nowT(), ep, lev, size, sl, tp, sl0: sl, tp0: tp, ev: [] };
      toast(`가상 ${dir > 0 ? '롱' : '숏'} ${fmtPrice(ep)} — ▶로 이어 가세요`, { ms: 2000 });
    } else {
      const v = Q.vt, bad = vtCheck(nowP(), v.dir, sl, tp); if (bad) { toast(bad, { error: true }); return; }
      if (sl !== v.sl) v.ev.push({ t: nowT(), k: '스탑', from: v.sl, to: sl });
      if (tp !== v.tp) v.ev.push({ t: nowT(), k: '타겟', from: v.tp, to: tp });
      v.sl = sl; v.tp = tp;
      if (!v.sl0 && sl) v.sl0 = sl; // 처음 스탑이 없었으면 첫 스탑을 R 기준으로
    }
    vtCloseForm(); vtDrawLines(); vtUi(); refreshAll();
  }
  function vtExit(px, why, t = nowT()) {
    const v = Q.vt; if (!v) return;
    Object.assign(v, { xt: t, xp: px, why, R: rOf(v, px), acc: accOf(v, px) });
    Q.vtrades.push(v); Q.vt = null;
    const all = store.get(VT_KEY, []); all.push(v); store.set(VT_KEY, all.slice(-500));
    vtDrawLines(); vtUi(); refreshAll();
    toast(`${why} ${fmtPrice(px)} · ${v.R == null ? '' : (v.R >= 0 ? '+' : '') + v.R.toFixed(2) + 'R · '}계좌 ${fmtPct(v.acc * 100)}`, { ms: 4000 });
  }
  // i번째 초가 쌓일 때 — 스탑/타겟 체결이면 true (재생을 멈춘다)
  function vtTick(i) {
    const v = Q.vt; if (!v) return false;
    const t = Q.base + i, H = Q.H[i], L = Q.L[i];
    if (v.sl && (v.dir > 0 ? L <= v.sl : H >= v.sl)) { vtExit(v.sl, '스탑', t); return true; }
    if (v.tp && (v.dir > 0 ? H >= v.tp : L <= v.tp)) { vtExit(v.tp, '타겟', t); return true; }
    return false;
  }
  function vtUi() {
    const v = Q.vt, px = nowP();
    $('vtLong').hidden = $('vtShort').hidden = !!v;
    $('vtPos').hidden = $('vtEdit').hidden = $('vtClose').hidden = !v;
    if (v && px != null) {
      const r = rOf(v, px), a = accOf(v, px), cls = a >= 0 ? 'up' : 'dn';
      $('vtPos').innerHTML = `${v.dir > 0 ? '롱' : '숏'} ${fmtAxis(v.ep)} <span class="${cls}">${r == null ? '' : (r >= 0 ? '+' : '') + r.toFixed(2) + 'R'}<span class="pct"> ${fmtPct(a * 100)}</span></span>`;
    }
    const n = Q.vtrades.length;
    $('vtSum').textContent = n ? `${n}건 ${(() => { const s = Q.vtrades.reduce((x, v) => x + (v.R || 0), 0); return (s >= 0 ? '+' : '') + s.toFixed(2) + 'R'; })()}` : '';
  }
  function vtText() {
    const L = [`가상 매매 · ${fmtSec(Q.t0).slice(0, 11)} 시작 문제`];
    const one = (v, i) => {
      const s = [`${i + 1}. ${v.dir > 0 ? '롱' : '숏'} ${fmtT(v.t)} ${fmtPrice(v.ep)} · ${v.lev}배 ${Math.round(v.size * 100)}%`,
        `   스탑 ${v.sl0 ? fmtPrice(v.sl0) : '없음'} · 타겟 ${v.tp0 ? fmtPrice(v.tp0) : '없음'}`];
      for (const e of v.ev) s.push(`   ${fmtT(e.t)} ${e.k} ${e.from ? fmtPrice(e.from) : '없음'} → ${e.to ? fmtPrice(e.to) : '없음'}`);
      if (v.xt) s.push(`   ${v.why} ${fmtT(v.xt)} ${fmtPrice(v.xp)} → ${v.R == null ? '' : (v.R >= 0 ? '+' : '') + v.R.toFixed(2) + 'R · '}계좌 ${fmtPct(v.acc * 100)}`);
      else s.push(`   보유 중 (${fmtT(nowT())} ${fmtPrice(nowP())})`);
      return s.join('\n');
    };
    const list = Q.vt ? [...Q.vtrades, Q.vt] : Q.vtrades;
    if (!list.length) L.push('(매매 없음)'); else list.forEach((v, i) => L.push(one(v, i)));
    return L.join('\n');
  }
  async function vtCopy() {
    const t = vtText();
    try { await navigator.clipboard.writeText(t); toast('가상 매매 기록을 복사했습니다', { ms: 2000 }); }
    catch { if (navigator.share) navigator.share({ text: t }).catch(() => {}); else toast(t, { ms: 8000 }); }
  }
  function vtPick(k) {
    if (!vtForm) return;
    Q.vpick = k;
    showHint(`${k === 'sl' ? '스탑' : '타겟'} 자리를 차트에서 누르세요`);
  }
  function vtPicked(p) {
    const k = Q.vpick; Q.vpick = null; showHint(null);
    if (!k || p == null) return;
    $(k === 'sl' ? 'vtSL' : 'vtTP').value = Math.round(p * 100) / 100; vtCalc();
  }
  // 캡쳐: 차트 그림(그린 선 포함) + 위에 시각·포지션 한 줄 → 폰은 공유 시트, PC·태블릿은 클립보드(안 되면 파일로)
  function shot() {
    let cv;
    // takeScreenshot(true): 위 층(그림·1초 시작선·가상 매매 표시)까지 담는다
    try { cv = chart.takeScreenshot(true); } catch (e) { toast('캡쳐하지 못했습니다', { error: true, detail: e.message }); return; }
    const s = cv.width / Math.max(1, $('chart').clientWidth), head = Math.round(44 * s);
    const out = document.createElement('canvas'); out.width = cv.width; out.height = cv.height + head;
    const c = out.getContext('2d');
    c.fillStyle = C.bg; c.fillRect(0, 0, out.width, head); c.drawImage(cv, 0, head);
    c.font = `600 ${Math.round(14 * s)}px ui-monospace, Menlo, monospace`; c.fillStyle = '#e6edf3'; c.textBaseline = 'middle';
    const px = Q.on ? nowP() : null;
    const head1 = Q.on ? `BTCUSDT ${S.iv} · ${fmtSec(Q.base + Q.p)} · ${px != null ? fmtPrice(px) : ''}`
      : `BTCUSDT ${S.iv}${Q.t0 ? ` · ${fmtSec(Q.t0).slice(0, 11)} 시작 문제 · 끝남` : ''}`;
    c.fillText(head1, 10 * s, 14 * s);
    c.font = `${Math.round(12 * s)}px ui-monospace, Menlo, monospace`; c.fillStyle = C.text;
    const done = Q.vtrades.map(v => `${v.dir > 0 ? '롱' : '숏'} ${fmtAxis(v.ep)}→${fmtAxis(v.xp)} ${v.R == null ? '' : (v.R >= 0 ? '+' : '') + v.R.toFixed(2) + 'R'}`);
    const live = Q.vt && Q.on ? `보유 ${Q.vt.dir > 0 ? '롱' : '숏'} ${fmtAxis(Q.vt.ep)} ${(() => { const r = rOf(Q.vt, nowP()); return r == null ? '' : (r >= 0 ? '+' : '') + r.toFixed(2) + 'R'; })()}` : '';
    c.fillText([live, ...done].filter(Boolean).join(' · ') || '포지션 없음', 10 * s, 32 * s);
    const name = `replay_${fmtSec(Q.on ? Q.base + Q.p : Math.floor(Date.now() / 1000)).replace(/[^0-9]/g, '')}.png`;
    const url = out.toDataURL('image/png');
    const bin = atob(url.split(',')[1]), u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    const file = new File([u8], name, { type: 'image/png' });
    if (isPhone() && navigator.canShare && navigator.canShare({ files: [file] })) { navigator.share({ files: [file] }).catch(() => {}); return; }
    const save = () => {
      const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
      toast('복사가 안 돼서 파일로 저장했습니다', { ms: 2500 });
    };
    if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') { save(); return; }
    navigator.clipboard.write([new ClipboardItem({ 'image/png': new Blob([u8], { type: 'image/png' }) })])
      .then(() => toast('캡쳐를 복사했습니다 — 붙여넣기 하세요', { ms: 2000 }), save);
  }

  $('secBtn').addEventListener('click', pick);
  $('vtLong').addEventListener('click', () => vtOpenForm('new', 1));
  $('vtShort').addEventListener('click', () => vtOpenForm('new', -1));
  $('vtEdit').addEventListener('click', () => Q.vt && vtOpenForm('edit', Q.vt.dir));
  $('vtClose').addEventListener('click', () => { if (Q.vt && nowP() != null) vtExit(nowP(), '청산'); });
  $('vtGo').addEventListener('click', vtGo);
  $('vtCancel').addEventListener('click', vtCloseForm);
  $('vtSLpick').addEventListener('click', () => vtPick('sl'));
  $('vtTPpick').addEventListener('click', () => vtPick('tp'));
  ['vtSL', 'vtTP', 'vtLev', 'vtSize'].forEach(id => $(id).addEventListener('input', vtCalc));
  $('vtLog').addEventListener('click', vtCopy);
  $('qShot').addEventListener('click', shot);
  // 막대가 시간축(날짜)·아래 봉을 가리지 않게: 1초 리플레이 중엔 차트 아래 끝을 막대 위로 올린다
  // (offsetTop 기준 — 와이드는 CSS로 돌려 놓아 화면 좌표가 아니라 배치 좌표로 잰다)
  function fitBar() {
    const qb = $('qbar'), el = $('chart');
    const h = Q.on && !qb.hidden && qb.offsetParent === wrap ? Math.max(0, wrap.clientHeight - qb.offsetTop + 2) : 0;
    const v = h ? `${h}px` : '';
    if (el.style.bottom !== v) el.style.bottom = v;
    try { wrap.style.setProperty('--pw', `${chart.priceScale('right').width() + 6}px`); } catch {}
  }
  // 가격축 폭이 바뀌면(자릿수) 캡쳐 버튼 자리도 따라간다
  ts.subscribeVisibleLogicalRangeChange(() => requestAnimationFrame(fitBar));
  if (window.ResizeObserver) { const ro = new ResizeObserver(fitBar); ro.observe($('qbar')); ro.observe(wrap); }
  $('qPlay').addEventListener('click', () => setPlay(!Q.play));
  $('qBar').addEventListener('click', nextBar);
  $('qEnd').addEventListener('click', end);
  $('qSpeed').addEventListener('change', e => { Q.speed = +e.target.value || 15; store.set(PREF_KEY, { ...store.get(PREF_KEY, {}), qSpeed: Q.speed }); });
  const SPEEDS = [...$('qSpeed').options].map(o => +o.value);
  function speedStep(d) {
    const i = Math.max(0, Math.min(SPEEDS.length - 1, SPEEDS.indexOf(Q.speed) + d));
    Q.speed = SPEEDS[i]; $('qSpeed').value = String(Q.speed);
    store.set(PREF_KEY, { ...store.get(PREF_KEY, {}), qSpeed: Q.speed });
    toast(`속도 ${Q.speed}×`, { ms: 900 });
  }
  return { pick, start, end, setIv, nextBar, toggle: () => setPlay(!Q.play), vtPicked, speedStep, SPEEDS };
})();

// ───────────────────────── 탭: 차트(1초 리플레이) · 관점방(글·장부·나인구 매매 리플레이)
function setMode(m) {
  m = m === 'nine' ? 'nine' : 'my';
  if (m === 'nine') q.end();
  if (m === 'my' && R.trade) replay.end();
  MODE = m;
  const html = document.documentElement;
  html.classList.toggle('m-my', m === 'my');
  html.classList.toggle('m-nine', m === 'nine');
  document.querySelectorAll('#modeSeg button').forEach(b => b.classList.toggle('on', b.dataset.mode === m));
  appEl.classList.toggle('noside', m === 'my' || store.get(PREF_KEY, {}).side === false);
  document.title = m === 'my' ? '99 리플레이' : '관점방 리플레이';
  store.set(PREF_KEY, { ...store.get(PREF_KEY, {}), mode: m });
  applyPhone(); refreshAll(); updateLegend();
}
document.querySelectorAll('#modeSeg button').forEach(b => b.addEventListener('click', () => setMode(b.dataset.mode)));

// ───────────────────────── 시작
const prefs = store.get(PREF_KEY, {});
wantWide = !!prefs.wide;
wide.apply(wantWide);
S.iv = IVS[prefs.iv] ? prefs.iv : '5m';
document.querySelectorAll('#ivSeg button').forEach(b => b.classList.toggle('on', b.dataset.iv === S.iv));
if (prefs.side === false) setSide(false);
$('markBtn').classList.toggle('on', marks.isOn());
Q.speed = q.SPEEDS.includes(prefs.qSpeed) ? prefs.qSpeed : 15;
$('qSpeed').value = String(Q.speed);
// 연습 문제 링크: ?q=YYYYMMDDHHmm(KST) — 그 분에서 멈춘 1초 리플레이로 바로 연다 (미래 봉을 먼저 보지 않게)
const qParam = (() => {
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(new URLSearchParams(location.search).get('q') || '');
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) / 1000 - KST : null;
})();
if (qParam) {
  S.iv = '1m';
  document.querySelectorAll('#ivSeg button').forEach(b => b.classList.toggle('on', b.dataset.iv === S.iv));
}
setMode(qParam ? 'my' : prefs.mode);
updateLegend();
klines.init()
  .then(() => qParam ? q.start(qParam) : loadLatest())
  .catch(e => toast('시세 목록(data/klines/index.json)을 읽지 못했습니다 — tools/build_klines.py 로 만들어 주세요', { error: true, detail: e.message, ms: 10000 }));
initVault();

// 디버그·테스트용
window.__replay = { S, R, Q, q, vault, stopSegs, tradeBasics, chart, series, drawings, bookmarks, answers, replay, panel, jumpTo, switchInterval, wide, klines, setMode };
})();
