/* 테슬라 지도 클러스터: 계기판 + 네이버 지도 + 단속카메라 경고 + 길안내 */
(() => {
  'use strict';

  const $ = (s) => document.querySelector(s);
  // app.js 가 있는 폴더 주소 (img/ 같은 그림 파일은 이 기준: 테스트 페이지는 /test/ 에서 ../app.js 를 불러온다)
  const APP_BASE = (() => { try { return new URL('.', document.currentScript.src).href; } catch (e) { return ''; } })();
  const NS = 'tnc.';
  // v219 (2026-11-24 운영 통계에 시험 주행이 섞임): 보낼 함(통과 기록·주행 경로·신고·실시간 확인)은 시험 페이지(/test/)에서 다른 이름으로 둔다.
  // 같은 주소(localhost:8765)의 다른 페이지(시험 S67 의 index.html?catalog 틀, 손으로 연 index.html)가 시험의 가짜 통과 기록(가짜 시계·바다 위 길·
  // 합성 카메라)을 그대로 읽어 실제 서버로 보냈다 — 그 페이지는 시험 페이지가 아니라서 막히지 않았다
  const IS_TEST_PAGE = /\/test\//.test(location.pathname);
  const SEND_KEYS = new Set(['passQ', 'routeCur', 'routeOut', 'outbox', 'checks', 'fbAudio']);
  const skey = (k) => NS + k + (IS_TEST_PAGE && SEND_KEYS.has(k) ? '@test' : '');
  const store = {
    get(k) { try { return localStorage.getItem(skey(k)); } catch (e) { return null; } },
    set(k, v) {
      try {
        if (v == null || v === '') localStorage.removeItem(skey(k));
        else localStorage.setItem(skey(k), String(v));
      } catch (e) { /* 저장 불가 환경: 이번 세션만 사용 */ }
    },
  };
  // 시험 페이지는 예전 시험이 보통 이름으로 남긴 보낼 함을 지운다 (이 주소에서 실제로 달린 기록은 없다 — 차는 Pages 주소)
  if (IS_TEST_PAGE) { try { SEND_KEYS.forEach((k) => localStorage.removeItem(NS + k)); } catch (e) { /* 저장소 막힘 */ } }

  const PROXY_DEFAULT = 'https://tesla-nav.cy6789.workers.dev';
  const DEFAULT_CENTER = { lat: 37.5658, lng: 126.9772 }; // 서울시청
  const LEAFLET_JS = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js';
  const LEAFLET_CSS = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css';
  const ICON_MOON = '<svg viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/></svg>';
  const ICON_SUN = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';

  const prefs = {
    voice: store.get('voice') !== '0',
    beep: store.get('beep') !== '0',
    cams: store.get('cams') !== '0',
    signalCams: store.get('sigcam') === '1', // 신호 전용 카메라 알림 (기본 끔)
    bumps: store.get('bumps') !== '0',       // 과속방지턱 알림 (기본 켬)
    parking: store.get('parking') !== '0',   // 주정차 단속 카메라: 천천히 갈 때만 표시, 소리 없음 (기본 켬)
    rest: store.get('rest') !== '0',         // 길안내 중 고속도로 휴게소 (기본 켬)
    signs: store.get('signs') !== '0',       // 주의 표지 알림: 미끄러운 도로·낙석·급경사 등 (기본 켬)
    tunnels: true,   // 길안내 중 터널 진입·출구 거리 (v172: 늘 켬, 설정에서 뺐다)
    junction: store.get('junction') !== '0', // 고속도로 진출입·갈림길 그림 (기본 켬)
    lanes: store.get('lanes') !== '0',       // 회전 차로 안내 (시험판: 정밀도로지도를 받은 곳만, 기본 켬)
    traffic: store.get('traffic') !== '0',
    weather: store.get('weather') !== '0',
    // v172 (2026-11-20 공개 전 보안 점검): '놓침'·'틀림'을 누르면 그 자리 근처 카메라 후보와 진행 방향을 서버로 보낸다 (설정에서 끌 수 있음, 기본 켬)
    share: store.get('share') !== '0',
    passStats: store.get('passStats') !== '0',   // v196: 단속 카메라를 지날 때 알림이 됐는지 익명 통계 (설정에서 끌 수 있음, 기본 켬)
    routeShare: store.get('routeShare') !== '0', // v198: 테스터 주행 경로 (주행마다 무작위 번호, 서버 30일 뒤 삭제, 기본 켬)
    car: ({ my: 'tesla_grey', red: 'tesla_red', white: 'tesla_white' })[store.get('car')] || store.get('car') || 'cute',             // 내 차 아이콘 (설정에서 고름)
    headingUp: store.get('hup') !== '0',
    // 멈추면 북쪽 위로: 진행 방향 위 화면은 지도 그림째 돌려서 가게 글자도 눕는다. 3초 넘게 서 있으면 북쪽 위로 돌려 글자를 바로 세운다
    stopNorth: store.get('stopNorth') !== '0',
    tilt: store.get('tilt') !== '0',
    // 벡터(GL) 지도: 지도를 돌려도 글자·아이콘은 똑바로, 밤에는 네이버 다크 지도. 끄면 예전 그림(래스터) 지도 (2026-11-14)
    gl: store.get('gl') !== '0',
    routeOpt: store.get('routeOpt') || 'traoptimal', // 기본은 '추천'(네이버 실시간 최적)
    // 테슬라 모드: 속도는 차 화면에 이미 나오므로 왼쪽 계기판을 없애고 지도를 넓게, 시계·날씨 등은 지도 위 글자로.
    // 테슬라 브라우저는 'X11; Linux x86_64' 로만 보이므로 그때 기본으로 켠다 (설정에서 바꾸면 그 값을 따른다)
    // v299 (운전자 의견 2026-11-29 '내비게이션 음량 조절을 했으면 좋겠습니다', '독바쪽 누르면 설정 가능하게끔'): 안내 음성·경고음 음량 0~200% (기본 100%)
    vol: (() => { const v = parseFloat(store.get('vol')); return isFinite(v) ? Math.max(0, Math.min(2, v)) : 1; })(),
    // v315 (테스터 쪽지 12/2 '보통 10%초과까지는 무시하고 달리는데 너무 정해진 속도에서 경보가 울려서', 운전자 12/3 '옵션에 단속카메라 속도 설정해서
    //   보통은 빨간불이 뜨게 하지만 설정하면 그 속도까지 알람이 안뜨게 … 1km/h 좌 우 화살표로 … 최대 15km/h'): 제한속도 + camKmh 까지는 경고음·빨간 표시 없음
    //   (0 = 예전처럼 제한속도를 넘으면). 주행 기록의 과속 기록은 그대로 제한속도 기준
    camKmh: (() => { const v = parseInt(store.get('camKmh'), 10); return isFinite(v) ? Math.max(0, Math.min(15, v)) : 0; })(),
    // v315 (같은 쪽지 '목적지 검색 후 안내시작을 누르지 않더라도 자동으로 길안내', 운전자 12/3 '목적지 설정만하고 경로 비교에서 시작을 안누르고 출발하면
    //   3초 후 추천경로로 안내'): 경로 카드가 떠 있는 채로 차가 움직이면 3초 뒤 저절로 안내 시작 (기본 켬)
    autoGo: store.get('autoGo') !== '0',
    tesla: true,   // 2026-11-14: 테슬라 모드가 유일한 화면 (예전 계기판 화면과 설정의 전환 스위치는 없앴다)
  };
  const proxyUrl = () => (store.get('proxy') || PROXY_DEFAULT).replace(/\/+$/, '');
  // v172: 운영자 토큰 — 운전자 차에만 개발자 메뉴에서 한 번 넣는다(이 기기 localStorage). 있으면 진단 기록 올리기, 놓침 궤적,
  // 자동 카메라 점검 기록, 모든 사용자에게 바로 가는 고침을 보낸다. 없으면(공개 사용자) 궤적·자동 기록 없이 누른 신고만 보낸다
  const adminToken = () => store.get('adminToken') || '';
  const isOp = () => adminToken().length >= 16;
  // v315 단속 경고를 시작하는 속도: 제한속도 + 1 (예전) 또는 제한속도 + camKmh (60 에 +10 → 70 넘으면)
  const overAt = (lim) => lim + Math.max(1, prefs.camKmh);
  const isOver = (lim) => lim > 0 && state.speedKmh > overAt(lim);
  const authHeaders = (h) => (isOp() ? Object.assign({ Authorization: 'Bearer ' + adminToken() }, h) : h);

  // ---------- 운영 모니터링: 접속·오류를 길안내 서버에 짧게 남긴다 (위치는 보내지 않음) ----------
  const APP_VERSION = '2026.11.16-412'; // 배포 때 index.html 의 app.js?v=·icons.js?v= 와 version.json 도 같이 올린다
  // ---------- 아이콘 고르기 (2026-11-14 요청: 아이콘을 목록으로 보고 바꾸고 관리 — 내부 관리 페이지 tools/icons.html) ----------
  // 칸(slot) → img/ai/ 의 그림 파일. 기본은 저장소의 img/ai/picks.js(window.TNC_PICKS), 이 브라우저에서 고른 것은 localStorage
  // 'tnc.iconPick' 이 덮는다('-' 는 앱에 그려 둔 기본 그림). 칸: 안내 아이콘 이름(s, l, inr, tunnel …), 주의 표지 sign_<종류>
  const ICON_PICKS = (() => {
    let o = {};
    try { o = JSON.parse(localStorage.getItem('tnc.iconPick') || '{}') || {}; } catch (e) { o = {}; }
    const out = Object.assign({}, window.TNC_PICKS || {}, o);
    Object.keys(out).forEach((k) => { if (!out[k] || out[k] === '-') delete out[k]; });
    return out;
  })();
  const tele = { sid: Math.random().toString(36).slice(2, 10), sent: 0, seen: new Set(), ctx: null };
  const testPage = IS_TEST_PAGE;
  // 브라우저에 저장된 예전 index.html 이 새 app.js 를 불러온 경우(화면 요소가 맞지 않아 버튼 연결에서 멈춘다):
  // index.html 이 부른 app.js?v= 와 이 파일의 버전이 다르면 새 버전 주소(?v=)로 한 번 다시 연다.
  // (2026-11-14 16:37: PC 크롬에 11-13 화면이 남아 있어 'Cannot set properties of null (setting onclick)' 으로 멈췄다)
  try {
    const tag = [...document.scripts].find((s) => /app\.js(\?|$)/.test(s.src || ''));
    const want = tag ? new URL(tag.src, location.href).searchParams.get('v') : null;
    if (!testPage && want && want !== APP_VERSION && sessionStorage.getItem('tnc.staleHtml') !== APP_VERSION) {
      sessionStorage.setItem('tnc.staleHtml', APP_VERSION);
      const q = new URLSearchParams(location.search);
      q.set('v', APP_VERSION);
      location.replace(location.pathname + '?' + q.toString() + location.hash);
      return;
    }
  } catch (e) { /* 저장소 막힘 등: 그대로 진행 */ }
  const botLike = /bot|crawler|spider|headless/i.test(navigator.userAgent) || navigator.webdriver === true;
  // v219: 이 컴퓨터에서 연 앱(localhost·127.0.0.1)은 개발용이다 — 실제 차는 Pages 주소. 시험이 가짜 보내기로 바꾼 때(inTest)가 아니면
  // 통과 기록·주행 경로·신고·고침·실시간 확인을 실제 서버로 보내지 않는다 (손으로 연 index.html 에서 흉내 낸 주행이 운영 통계에 섞이지 않게)
  const devHost = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  const sendOff = (inTest) => botLike || (testPage && !inTest) || (devHost && !(testPage && inTest));
  function eventBody(type, data) {
    let ctx = {};
    try { ctx = tele.ctx ? tele.ctx() : {}; } catch (e) { /* 초기화 전 오류 */ }
    // v230 (운전자 '이용자별 누적 데이터'): /fix·/check 와 같은 익명 무작위 기기 번호(devId)를 붙인다 — 이름·계정 없음.
    // devId 는 아래에서 만들어지므로 그 전(아주 이른 오류 보고)에는 저장된 값으로
    let dev = null;
    try { dev = devId; } catch (e) { dev = store.get('devId') || null; }
    return Object.assign({
      type, sid: tele.sid, dev, v: APP_VERSION, at: Date.now(), page: location.host + location.pathname + location.search.slice(0, 40),
      ua: navigator.userAgent.slice(0, 180),
    }, ctx, data || {});
  }
  // v163 (2026-11-20 점검 9): 운전자가 누른 '놓침'·'틀림'은 꼭 닿게 한다. 예전엔 한 번만 보내고 실패를 삼켰고, 결과와 상관없이 '✓ 보냄',
  // 한 페이지에서 40건이 넘으면 말없이 멈췄다. 이제 보낼 함(tnc.outbox, 최대 30건)에 넣고 서버가 받았다고(200) 할 때만 뺀다.
  // 못 보낸 것은 다음 신고·1분마다·연결이 돌아오면·다음에 앱을 열 때 다시 보낸다
  const OUTBOX_MAX = 30;
  const outbox = {
    busy: false,
    load() { try { return JSON.parse(store.get('outbox') || '[]'); } catch (e) { return []; } },
    save(a) { store.set('outbox', a.length ? JSON.stringify(a.slice(-OUTBOX_MAX)) : null); },
    post: (body) => fetch(proxyUrl() + '/event', { method: 'POST', body: JSON.stringify(body), headers: authHeaders({ 'Content-Type': 'application/json' }) }),
  };
  async function outboxFlush() {
    if (outbox.busy || sendOff(outbox.inTest)) return null;   // v219: 시험 페이지·이 컴퓨터(localhost)에서는 시험이 켤 때만
    if (!outbox.load().length) return null;
    outbox.busy = true;
    let last = null;
    try {
      for (const body of outbox.load()) {
        let ok = false;
        try { const r = await outbox.post(body); ok = !!(r && r.ok); } catch (e) { ok = false; }
        if (!ok) { last = false; break; }
        const k = body.oq || body.qid;
        outbox.save(outbox.load().filter((x) => (x.oq || x.qid) !== k));
        last = true;
      }
    } finally { outbox.busy = false; }
    return last;
  }
  // 돌려주는 값: true 보냄 · false 못 보내 함에 남김 · null (보내지 않는 환경)
  async function reportSure(type, data) {
    if (sendOff(outbox.inTest)) return null;
    const body = eventBody(type, data);
    // v278 (관리 화면: 녹음 올림 기록이 의견과 다른 qid 를 받아 짝이 안 맞았다): 보낼 함 번호(oq)는 따로 두고, 부른 쪽이 qid 를 주면
    //   (의견과 그 녹음 올림은 같은 qid) 그대로 둔다. 없으면 예전처럼 보낼 함 번호가 qid
    body.oq = tele.sid + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    if (!body.qid) body.qid = body.oq;
    const a = outbox.load(); a.push(body); outbox.save(a);
    const r = await outboxFlush();
    return outbox.load().some((x) => (x.oq || x.qid) === body.oq) ? false : r !== false;
  }
  window.addEventListener('online', () => { outboxFlush(); });
  function report(type, data) {
    if (testPage || botLike || devHost || tele.sent >= 40) return; // 검색엔진 로봇·자동화 접속·이 컴퓨터(localhost, v219)는 보고하지 않음
    // 같은 내용은 세션당 한 번만. v299: 번호(n)를 붙인 기록은 번호마다 (재탐색 지켜보기는 한 화면에 여러 번 — 첫 번만 남아 순서를 못 봤다)
    const key = type + '|' + (data && data.msg) + (data && data.n != null ? '|' + data.n : '');
    if (tele.seen.has(key)) return;
    tele.seen.add(key);
    tele.sent++;
    const body = eventBody(type, data);
    try {
      fetch(proxyUrl() + '/event', {
        method: 'POST', body: JSON.stringify(body), headers: authHeaders({ 'Content-Type': 'application/json' }), keepalive: true,
      }).catch(() => {});
    } catch (e) { /* 보고 실패는 무시 */ }
  }
  window.addEventListener('error', (e) => {
    report('error', {
      msg: String(e.message || 'error').slice(0, 300),
      src: String(e.filename || '').split('/').pop() + ':' + e.lineno + ':' + e.colno,
      stack: e.error && e.error.stack ? String(e.error.stack).slice(0, 900) : '',
    });
  });
  window.addEventListener('unhandledrejection', (e) => {
    const r = e.reason || {};
    // 길찾기 서버 요청의 시간 초과(api() 의 abort)는 통신이 느린 것뿐이라 오류로 올리지 않는다 (2026-11-15 23:34 PC 모의 주행)
    if (r && r.name === 'AbortError') { e.preventDefault(); return; }
    report('error', { msg: 'unhandled: ' + String(r.message || r).slice(0, 300), stack: r.stack ? String(r.stack).slice(0, 900) : '' });
  });

  const state = {
    fix: null,          // 마지막 위치 {lat,lng,acc,t}
    speedKmh: 0,
    heading: null,
    trip: 0,            // m (초기화 가능)
    driveMs: 0,
    odo: 0,             // m (구간단속 계산용, 초기화 안 함)
    following: true,
    peek: false,        // 주행 화면에서 지도를 끌어 앞길을 보는 중 (방향·기울기는 그대로, 따라가기만 멈춤)
    refollowTimer: 0,
    demoTimer: 0,
    night: store.get('night') === '1',
  };

  // v172: 네이버 지도 Client ID 칸을 설정에서 없앴다 — 예전에 넣어 둔 키는 지우고 길안내 서버 키(/config)만 쓴다.
  // 주소의 ?key=... 는 저장하지 않고 지우기만 한다
  const params = new URLSearchParams(location.search);
  if (store.get('key')) store.set('key', null);
  if (params.get('key')) {
    params.delete('key');
    const qs = params.toString();
    history.replaceState(null, '', location.pathname + (qs ? '?' + qs : '') + location.hash);
  }

  // v342 시험용 재미 요소 (운전자 '911 효과음 … 가끔 팝콘 터지게', '라우터 따로 빼서 테스트환경 주소 만들고'): 시험 주소(…/911/ → ?fx=911)로
  //   들어왔을 때만 fx911.js 를 싣는다. 평소 주소에서는 받지도 않는다. 속도는 위치를 받을 때, 안내 음성 길이는 말할 때 알려 준다 (window.__fx911)
  if (params.get('fx') === '911') { const sc = document.createElement('script'); sc.src = 'fx911.js?v=' + APP_VERSION; document.head.appendChild(sc); }

  // ---------- 계산 도우미 ----------
  const toRad = (d) => d * Math.PI / 180;
  const toDeg = (r) => r * 180 / Math.PI;
  function haversine(a, b) {
    const R = 6371000;
    const dLat = toRad(b.lat - a.lat), dLng = toRad(b.lng - a.lng);
    const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
  }
  function bearing(a, b) {
    const y = Math.sin(toRad(b.lng - a.lng)) * Math.cos(toRad(b.lat));
    const x = Math.cos(toRad(a.lat)) * Math.sin(toRad(b.lat)) -
              Math.sin(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.cos(toRad(b.lng - a.lng));
    return (toDeg(Math.atan2(y, x)) + 360) % 360;
  }
  const angleDiff = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);
  // 점 p 에서 방향 h(도)로 d 미터 간 점 (짧은 거리용 평면 근사)
  function aheadPt(p, h, d) {
    const kx = Math.cos(toRad(p.lat)) * 111320, ky = 110540;
    return { lat: p.lat + Math.cos(toRad(h)) * d / ky, lng: p.lng + Math.sin(toRad(h)) * d / kx };
  }
  const turn = (a) => (a % 360 + 540) % 360 - 180; // -180..180 로 정규화
  // 점 p 를 선분 a-b 에 투영 (짧은 거리용 평면 근사)
  function projectSeg(p, a, b) {
    const kx = Math.cos(toRad(a.lat)) * 111320, ky = 110540;
    const bx = (b.lng - a.lng) * kx, by = (b.lat - a.lat) * ky;
    const px = (p.lng - a.lng) * kx, py = (p.lat - a.lat) * ky;
    const l2 = bx * bx + by * by;
    let t = l2 > 0 ? (px * bx + py * by) / l2 : 0;
    t = Math.max(0, Math.min(1, t));
    const dx = px - t * bx, dy = py - t * by;
    return { t, dist: Math.sqrt(dx * dx + dy * dy) };
  }
  const DIRS = ['북', '북동', '동', '남동', '남', '남서', '서', '북서'];
  const dirName = (h) => DIRS[Math.round(h / 45) % 8];
  const pad = (n) => String(n).padStart(2, '0');
  const hhmm = (d) => pad(d.getHours()) + ':' + pad(d.getMinutes());
  // 995m 부터는 '1000m' 대신 '1.0km' (10m 단위로 반올림하면 1000이 되므로)
  const fmtDist = (m) => (m >= 995 ? (m / 1000).toFixed(m >= 9950 ? 0 : 1) + 'km' : Math.max(0, Math.round(m / 10) * 10) + 'm');
  const fmtMin = (ms) => {
    const m = Math.max(1, Math.round(ms / 60000));
    return m >= 60 ? Math.floor(m / 60) + '시간' + (m % 60 ? ' ' + (m % 60) + '분' : '') : m + '분';   // '1시간 0분' → '1시간'
  };
  const spokenDist = (m) => (m >= 1000 ? (Math.round(m / 100) / 10) + '킬로미터' : Math.max(10, Math.round(m / 10) * 10) + '미터');
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function fmtDur(ms) {
    const m = Math.floor(ms / 60000);
    return Math.floor(m / 60) + ':' + pad(m % 60);
  }
  // 350° → 10° 로 갈 때 한 바퀴 돌지 않게 누적 각도로 회전
  function makeRotator(el) {
    let cur = null;
    return (h) => {
      if (cur === null) cur = h;
      else cur += turn(h - cur);
      el.style.transform = 'rotate(' + cur + 'deg)';
    };
  }
  // 경로 소통 정보(sections) → 색칠할 구간 [a..b] 목록. 같은 색이 이어지면 합친다.
  // 바탕(교통 정보가 없는 길 = 대개 차가 거의 없는 한산한 길)은 파랑, 원활 초록, 서행 주황, 정체 빨강
  const ROUTE_BASE = '#2f7dff';
  // 2026-11-14 요청: 검은 테두리를 없애고, 네이버 지도처럼 선 안에 흰 점(점점점), 빛나는 레이저 같은 입체감. 색은 그대로.
  //   빛 번짐(같은 색, 넓고 옅게) → 본선(바탕 파랑 / 교통색) → 가운데 빛(흰색 옅게) → 흰 점
  //   [굵기 px, 불투명도, 겹침 순서]
  const ROUTE_STYLE = { glow: [13, 0.92, 47], base: [9, 1, 50], traffic: [9, 1, 51], shine: [3.4, 0.3, 52], dots: [3.4, 0.95, 53] };
  // v208 (2026-11-24 운전자 '여기도 네이버지도처럼 약간 두껍게 가능? 확대 축소에 따라 조금씩 조정되긴 해', '그리고 검정색 테두리로 통일하자'):
  // 경로선 굵기는 배율 따라(배율 사이는 고르게 이어서) — 17 에서 14px(예전 9px), 확대하면 더 굵게, 축소하면 가늘게.
  // 바깥 빛 번짐(glow, 색별 28%) 대신 검정 테두리(양쪽 2px). 회전 화살표도 같은 굵기의 흰 몸통 + 검정 테두리.
  // 흰 점은 굵기·간격을 그대로 둔다 (점이 땅에 붙어 있게 자르는 간격 DOT_PERIOD_PX 가 점 굵기에 묶여 있다)
  const ROUTE_CASING = '#141414';
  // v211 (2026-11-24 운전자 '확대한다고해서 저화살표가 계속 커지는게 아니고 어느정도 한계가 있다고봐야 해 크기가 너무 커져도 이상해져버리니까'):
  // 배율 18 에서 16px 이 끝 — 더 확대해도 경로선·회전 화살표·건물 화살표가 더 굵어지지 않는다 (예전엔 19 에서 20, 20 에서 23px)
  const ROUTE_W = [[12, 5], [14, 7], [15, 9], [16, 11], [17, 14], [18, 16]];
  function routeW(z) {
    const zz = Number.isFinite(z) ? z : 17;
    if (zz <= ROUTE_W[0][0]) return ROUTE_W[0][1];
    for (let k = 1; k < ROUTE_W.length; k++) {
      const [z1, w1] = ROUTE_W[k];
      if (zz <= z1) { const [z0, w0] = ROUTE_W[k - 1]; return w0 + (w1 - w0) * (zz - z0) / (z1 - z0); }
    }
    return ROUTE_W[ROUTE_W.length - 1][1];
  }
  function routeWeight(kind, z) {
    const W = routeW(z);
    if (kind === 'glow') return Math.round((W + 4) * 10) / 10;   // 검정 테두리
    if (kind === 'shine') return Math.round(Math.max(2, W * 0.36) * 10) / 10;
    if (kind === 'dots') return ROUTE_STYLE.dots[0];
    return Math.round(W * 10) / 10;
  }
  // 흰 점 무늬 한 칸(굵기 3.4px 의 'dot' = 5배). 차가 움직일 때 점이 차를 따라 흔들리지 않게 이 간격(미터)에 맞춰 자른다
  const DOT_PERIOD_PX = 17;
  // 2026-11-14 요청(네이버·다른 내비처럼 빨강을 여러 단계로): 네이버 길찾기 구간의 혼잡도에 그 구간 평균 속도를 더해 다섯 단계로.
  // 네이버 혼잡도 기준(고속도로 서행 40~70·혼잡 40 미만, 일반 도로 서행 15~30·혼잡 15 미만)의 느린 쪽 절반을 한 단계 더 짙게:
  //   원활 / 서행 / 지체(서행 중 느린 쪽) / 정체 / 심한 정체(거의 멈춤)
  // 2026-11-14 요청('GL 지도가 보여 주는 혼잡도 색을 참고'): 색은 네이버 GL 지도 스타일의 실시간 교통 선 색 그대로.
  //   낮(CTT/ctt_*): 원활 rgb(39,196,65) · 서행 #FF8D00 · 정체 #FF0000
  //   밤(CTT/다크/ctt_*): 원활 rgb(37,137,54) · 서행 #B75804 · 정체 rgb(167,22,22)
  //   지체는 서행과 정체의 가운데, 심한 정체는 정체를 더 어둡게. 지도를 낮/밤으로 바꾸면 경로선도 다시 칠한다
  const TRAFFIC_PAL = {
    day: { 1: '#27c441', 2: '#ff8d00', lag: '#ff4700', 3: '#ff0000', stop: '#b30000' },
    night: { 1: '#258936', 2: '#b75804', lag: '#af370d', 3: '#a71616', stop: '#6b0e0e' },
  };
  const trafficPal = () => TRAFFIC_PAL[state.night && !state.tnFilter ? 'night' : 'day'];   // v193: 낮 터널(지도 그림 뒤집기)은 낮 팔레트
  function trafficColor(s) {
    if (!s) return null;
    const P = trafficPal();
    const hw = /고속도로|고속화|도시고속|자동차전용/.test(s.name || '');
    const v = Number.isFinite(s.speed) && s.speed > 0 ? s.speed : null;
    if (s.cong === 2) return v !== null && v < (hw ? 55 : 22) ? P.lag : P[2];
    if (s.cong === 3) return v !== null && v < (hw ? 20 : 8) ? P.stop : P[3];
    return s.cong === 1 ? P[1] : null;
  }
  function trafficRuns(sections, len) {
    const runs = [];
    (sections || []).filter((s) => s && Number.isFinite(s.i) && Number.isFinite(s.n))
      .sort((x, y) => x.i - y.i)
      .forEach((s) => {
        const color = trafficColor(s);
        const a = Math.max(0, Math.floor(s.i));
        const b = Math.min(len - 1, a + Math.max(1, Math.floor(s.n) - 1));
        if (!color || b <= a) return;
        const last = runs[runs.length - 1];
        if (last && last.color === color && a <= last.b + 1) last.b = Math.max(last.b, b);
        else runs.push({ a, b, color });
      });
    // 바로 붙은 다른 색 구간 사이에 바탕색 틈이 생기지 않게 잇는다
    for (let k = 0; k + 1 < runs.length; k++) if (runs[k + 1].a === runs[k].b + 1) runs[k].b++;
    return runs;
  }
  // 경로선을 300점 단위 조각으로 나눠 그린다. 지나온 조각은 숨기고 차가 있는 조각만 고쳐 그려서,
  // 긴 경로(수천 점)에서도 1초마다 지나온 부분을 지우는 부담이 작다. 조각은 시작·끝 점을 이웃과 공유해 틈이 없다.
  const ROUTE_CHUNK = 300;
  function routePieces(n, sections) {
    const out = [];
    const split = (a, b, kind, color) => { for (let x = a; x < b; x += ROUTE_CHUNK) out.push({ a: x, b: Math.min(b, x + ROUTE_CHUNK), kind, color }); };
    // v242 (부모 세션 검토: 성남IC 고리 96m·13m 화면에서 경로선이 지도 교통 선(초록·주황)에 묻혀 흰 회전 화살표만 보였다): 지도 위 경로선은
    // 원활 구간을 교통 초록으로 칠하면 지도의 초록 교통 선과 같은 색이 된다. 네이버처럼 원활은 바탕 파랑 그대로, 서행·지체·정체만 색을 입힌다
    // (오른쪽 진행 막대·남은 길 띠는 네이버처럼 원활도 초록 그대로)
    const runs = trafficRuns(sections, n).filter((r) => r.color !== trafficPal()[1]);
    // v208: 맨 밑은 검정 테두리 한 줄 (예전 색별 빛 번짐)
    split(0, n - 1, 'glow', ROUTE_CASING);
    split(0, n - 1, 'base', ROUTE_BASE);
    runs.forEach((r) => split(r.a, r.b, 'traffic', r.color));
    split(0, n - 1, 'shine', '#ffffff');
    split(0, n - 1, 'dots', '#ffffff');
    return out;
  }
  // ---------- 경로선 모서리 (2026-11-14 요청: '모서리도 네이버 GL 지도 기반으로 도로에 맞게') ----------
  // 길찾기 경로는 교차로에서 꺾이는 점이 뾰족하고, GL 지도는 선 이음을 둥글게 그려 주지 않아(네이버 교통 선도 miter) 꺾이는 곳이
  // 네모나게 각져 도로 모양과 어긋난다. 그릴 때만 20° 넘게 꺾이는 점을 차가 실제로 도는 것처럼 반지름 약 8m 의 곡선으로 바꾼다
  // (앞뒤 구간 길이의 45% 까지). 안내·위치 계산은 원래 점 그대로. 회전 화살표도 같은 곡선을 따라간다.
  // 결과: pts(그릴 점), along(각 점의 경로 거리 m, 원래 경로 기준), first/last(원래 점 i 를 대신하는 그릴 점 번호 범위)
  const ROUTE_CORNER_M = 8;
  function roundRoute(pts) {
    const n = pts.length, cum = [0];
    for (let i = 1; i < n; i++) cum.push(cum[i - 1] + haversine(pts[i - 1], pts[i]));
    const out = [], along = [], first = new Int32Array(n), last = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      first[i] = out.length;
      let done = false;
      if (i > 0 && i < n - 1) {
        const V = pts[i], kx = Math.cos(toRad(V.lat)) * 111320, ky = 110540;
        const ax = (pts[i - 1].lng - V.lng) * kx, ay = (pts[i - 1].lat - V.lat) * ky;
        const bx = (pts[i + 1].lng - V.lng) * kx, by = (pts[i + 1].lat - V.lat) * ky;
        const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
        if (la > 0.5 && lb > 0.5) {
          const turn = Math.PI - Math.acos(Math.max(-1, Math.min(1, (ax * bx + ay * by) / (la * lb))));
          if (turn > toRad(20)) {
            const t = Math.min(ROUTE_CORNER_M * Math.tan(Math.min(turn, toRad(170)) / 2), la * 0.45, lb * 0.45);
            const p1 = { x: ax / la * t, y: ay / la * t }, p2 = { x: bx / lb * t, y: by / lb * t };
            const N = Math.max(3, Math.ceil(turn / toRad(12)));
            for (let k = 0; k <= N; k++) {
              const u = k / N, w0 = (1 - u) * (1 - u), w2 = u * u;   // 2차 베지어: p1 → (꺾이는 점) → p2
              out.push({ lat: V.lat + (w0 * p1.y + w2 * p2.y) / ky, lng: V.lng + (w0 * p1.x + w2 * p2.x) / kx });
              along.push(cum[i] - t + 2 * t * u);
            }
            done = true;
          }
        }
      }
      if (!done) { out.push(pts[i]); along.push(cum[i]); }
      last[i] = out.length - 1;
    }
    return { pts: out, along, first, last };
  }
  // 그릴 경로에서 거리 at 보다 뒤(along > at)인 첫 점 번호 / 거리 at 자리의 좌표
  function dispIndexAfter(disp, at) {
    let lo = 0, hi = disp.along.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (disp.along[m] <= at) lo = m + 1; else hi = m; }
    return lo;
  }
  function dispPointAt(disp, at) {
    const k = dispIndexAfter(disp, at), A = disp.along, P = disp.pts;
    if (k <= 0) return P[0];
    if (k >= P.length) return P[P.length - 1];
    const r = A[k] > A[k - 1] ? (at - A[k - 1]) / (A[k] - A[k - 1]) : 0;
    return { lat: P[k - 1].lat + (P[k].lat - P[k - 1].lat) * r, lng: P[k - 1].lng + (P[k].lng - P[k - 1].lng) * r };
  }
  // 조각마다: 차(경로 거리 at)보다 뒤면 숨기고, 차가 걸친 조각은 그 자리부터, 앞이면 원래대로 (점·거리는 그릴 경로 disp 기준)
  // ops: { hide(pc), show(pc), setPath(pc, pathArray), point(q) }
  // atDot: 흰 점 조각만 따로 자를 거리 (점 간격에 맞춘 자리: 점이 땅에 붙어 있게)
  function trimPieces(pieces, path, disp, at0, ops, atDot) {
    const pt = {};
    pieces.forEach((pc) => {
      const isDot = pc.kind === 'dots' && atDot != null, at = isDot ? atDot : at0, key = isDot ? 'd' : 'c';
      const k0 = disp.first[pc.a], k1 = disp.last[pc.b];
      if (disp.along[k1] <= at) { if (pc.st !== 'hidden') { ops.hide(pc); pc.st = 'hidden'; } return; }
      if (disp.along[k0] < at) {
        if (!pt[key]) pt[key] = ops.point(dispPointAt(disp, at));
        ops.setPath(pc, [pt[key]].concat(path.slice(dispIndexAfter(disp, at), k1 + 1)));
        if (pc.st === 'hidden') ops.show(pc);
        pc.st = 'part';
        return;
      }
      if (pc.st !== 'full') {
        ops.setPath(pc, path.slice(k0, k1 + 1));
        if (pc.st === 'hidden') ops.show(pc);
        pc.st = 'full';
      }
    });
  }
  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src; s.async = true;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error('load failed: ' + src));
      document.head.appendChild(s);
    });
  }
  function loadCss(href) {
    return new Promise((resolve) => {
      const l = document.createElement('link');
      l.rel = 'stylesheet'; l.href = href;
      l.onload = l.onerror = () => resolve();
      document.head.appendChild(l);
    });
  }

  // ---------- 알림 ----------
  let toastTimer = 0;
  function toast(msg, kind, ms) {
    const t = $('#toast');
    t.textContent = msg;
    t.className = 'toast ' + (kind || '');
    t.hidden = false;
    clearTimeout(toastTimer);
    if (ms !== 0) toastTimer = setTimeout(() => { t.hidden = true; }, ms || 4000);
  }
  $('#toast').addEventListener('click', () => { $('#toast').hidden = true; });

  // ---------- 소리 / 음성 ----------
  // 브라우저는 화면을 한 번 터치하기 전까지 소리(경고음·음성)를 막는다.
  // 화면 어디든 처음 터치할 때 조용히 소리를 켠다 (안내 문구는 띄우지 않음, 켜고 끄기는 설정에서)
  let actx = null, audioUnlocked = false;
  // v160 (2026-11-20 점검: 새로고침·'새 버전' 뒤에는 화면을 누를 때까지 음성·경고음이 모두 꺼져 있는데 표시가 없었다):
  // 주차 중에는 예전처럼 아무것도 안 띄우고(2026-11-13 '터치하면 소리가 켜집니다' 문구를 뺐다), 길안내 중이거나 달리기 시작했는데
  // 아직 소리가 잠겨 있으면 '소리 꺼짐 · 화면을 한 번 누르세요'를 띄운다. 누르면 바로 켜지고 사라진다
  let soundPill = null;
  function updateSoundPill() {
    const want = !audioUnlocked && (prefs.voice || prefs.beep) && (nav.active || (state.speedKmh || 0) >= 5) && !state.demoTimer;
    if (!want) { if (soundPill) soundPill.hidden = true; return; }
    if (!soundPill) {
      soundPill = document.createElement('button');
      soundPill.className = 'soundpill';
      soundPill.id = 'soundPill';
      soundPill.textContent = '소리 꺼짐 · 화면을 한 번 누르세요';
      soundPill.onclick = () => { unlockAudio(); beep(1, 660); };
      $('#map').appendChild(soundPill);
    }
    soundPill.hidden = false;
  }
  function unlockAudio(ev) {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!actx && C) { try { actx = new C(); } catch (e) { actx = null; } }
    if (actx && actx.state === 'suspended') { try { actx.resume(); } catch (e) { /* 다음 누름에 */ } }
    // 터치 화면에서는 pointerdown 이 아직 '사용자 동작'이 아닐 수 있다(손을 뗄 때 인정됨). 떼는 순간에도 다시 부른다
    const ua = navigator.userActivation;
    if (ev && ev.type === 'pointerdown' && ua && !ua.hasBeenActive) return;
    audioUnlocked = true; audioAuto = false;
    updateSoundPill();
  }
  // v200 (후진 뒤 새로 열린 페이지): 화면을 누르기 전까지 소리가 막힌다(v160). 브라우저가 이 사이트의 자동 재생을 이미 허락하면
  // (자주 소리를 낸 사이트는 크롬이 허락하기도 한다) 누르지 않아도 바로 켠다. 막혀 있으면 지금처럼 '소리 꺼짐 · 화면을 한 번 누르세요'.
  // 켰는데 음성이 'not-allowed' 로 막히면 다시 끄고 알약을 띄운다 (speak). 어느 쪽이었는지는 접속 기록(session open)에 남긴다
  let audioAuto = false, autoplayState = '';
  function probeAutoplay() {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return (autoplayState = 'none');
    if (audioUnlocked || testPage) return (autoplayState = 'skip');
    try { if (!actx) actx = new C(); } catch (e) { return (autoplayState = 'error'); }
    autoplayState = actx.state;
    if (actx.state === 'running') { audioUnlocked = true; audioAuto = true; updateSoundPill(); }
    return autoplayState;
  }
  for (const t of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) document.addEventListener(t, unlockAudio, { passive: true, capture: true });
  // 예전에 이 사이트에서 소리를 낸 적이 있으면 브라우저가 터치 없이도 경고음을 허락하기도 한다
  try { const C = window.AudioContext || window.webkitAudioContext; if (C) actx = new C(); } catch (e) { actx = null; }
  // v299 음량: 경고음·녹음 음성은 모두 이 마디(음량 → 소리 커져도 찢어지지 않게 누르는 압축기 → 스피커)를 지난다
  // v303 (운전자 '나레이션 볼륨도 안먹어서 이것도 줄이고 키울 수 있게'): 막대 값을 그대로 곱하면(50% = −6 dB, 200% = +6 dB 이 압축기에 눌려 +5 dB)
  //   귀로는 거의 그대로였다. 이제 100% 아래는 귀에 맞춘 크기(dB: 0% 끔 · 50% −15 dB · 80% −6 dB), 100% 위는 소리를 고르게 누른 뒤(압축기) 키워
  //   (125% ≈ +4 dB · 150% ≈ +6 dB · 200% ≈ +7 dB, 찢어지지 않게 마지막에 −2 dB 에서 막는다)
  const volLin = (v) => (v <= 0 ? 0 : v >= 1 ? 1 : Math.pow(10, (-30 * (1 - v)) / 20));
  const master = { ctx: null, g: null, c: null, mk: null };
  function volApply() {
    if (!master.g) return;
    const v = prefs.vol, bo = Math.max(0, Math.min(1, v - 1));
    master.g.gain.value = volLin(v);
    if (master.c) { master.c.threshold.value = -1 - 29 * bo; master.c.knee.value = 10 * bo; master.c.ratio.value = 1 + 5 * bo; }
    if (master.mk) master.mk.gain.value = Math.pow(10, (10 * bo) / 20);
  }
  function outNode() {
    if (!actx) return null;
    if (master.ctx !== actx) {
      try {
        const g = actx.createGain();
        master.c = null; master.mk = null;
        if (actx.createDynamicsCompressor) {
          // 음량 → 고르게 누르기(100% 위에서만) → 키우기 → 찢어지지 않게 막기 → 스피커
          const c = actx.createDynamicsCompressor(), mk = actx.createGain(), lim = actx.createDynamicsCompressor();
          c.attack.value = 0.004; c.release.value = 0.25;
          lim.threshold.value = -2; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.08;
          g.connect(c); c.connect(mk); mk.connect(lim); lim.connect(actx.destination);
          master.c = c; master.mk = mk;
        } else g.connect(actx.destination);
        master.ctx = actx; master.g = g;
      } catch (e) { return actx.destination; }
    }
    volApply();
    return master.g;
  }
  function beep(times, freq) {
    if (!prefs.beep || !actx) return;
    if (actx.state === 'suspended') { try { actx.resume(); } catch (e) { /* 잠김 */ } }
    const t0 = actx.currentTime + 0.02;
    for (let i = 0; i < (times || 1); i++) {
      const o = actx.createOscillator(), g = actx.createGain();
      const s = t0 + i * 0.22;
      o.type = 'sine'; o.frequency.value = freq || 880;
      g.gain.setValueAtTime(0.0001, s);
      g.gain.exponentialRampToValueAtTime(0.5, s + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, s + 0.16);
      o.connect(g); g.connect(outNode());
      o.start(s); o.stop(s + 0.18);
    }
  }
  // 단속 구간을 무사히 지나면 '띠링' 한 번 (높은 두 음을 짧게 이어서)
  function chime() {
    if (!prefs.beep || !actx) return;
    if (actx.state === 'suspended') { try { actx.resume(); } catch (e) { /* 잠김 */ } }
    const t0 = actx.currentTime + 0.02;
    [[1318.5, 0], [1760, 0.12]].forEach(([freq, dt]) => {
      const o = actx.createOscillator(), g = actx.createGain(), s = t0 + dt;
      o.type = 'sine'; o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, s);
      g.gain.exponentialRampToValueAtTime(0.35, s + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, s + 0.45);
      o.connect(g); g.connect(outNode());
      o.start(s); o.stop(s + 0.5);
    });
  }
  let koVoice = null;
  const hasTTS = 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
  function pickVoice() {
    if (!hasTTS) return;
    const vs = speechSynthesis.getVoices();
    // v300 (운전자 'PC에서 음량을 줄이는데 경고음만 줄고'): 크롬의 인터넷 음성('Google 한국의')은 음량 값을 무시한다 — 이 기기 음성(Microsoft 등)을 먼저
    const ko = vs.filter((v) => /^ko/i.test(v.lang));
    koVoice = ko.find((v) => v.localService) || ko[0] || null;
  }
  let voicesSettled = false; // 음성 목록이 늦게 오는 기기 대비: 2.5초 뒤에도 비어 있으면 음성 없음으로 본다
  // v183: 음성 목록이 늦게 오는지 기록한다 (리눅스 크롬은 첫 말하기 때 음성 엔진을 띄우고 그 뒤에야 목록을 채울 수 있다)
  const ttsSeen = { t0: Date.now(), vLoad: null, changes: 0, firstAt: null, firstN: 0 };
  if (hasTTS) {
    pickVoice();
    speechSynthesis.onvoiceschanged = () => {
      pickVoice();
      ttsSeen.changes++;
      const n = speechSynthesis.getVoices().length;
      if (n && ttsSeen.firstAt === null) { ttsSeen.firstAt = Math.round((Date.now() - ttsSeen.t0) / 100) / 10; ttsSeen.firstN = n; }
      if (koVoice && tts.broken) { tts.broken = false; tts.noticed = false; renderVoiceState(); }   // 늦게라도 한국어 음성이 오면 다시 말한다
    };
  }
  setTimeout(() => { voicesSettled = true; pickVoice(); if (hasTTS) ttsSeen.vLoad = speechSynthesis.getVoices().length; }, 2500);
  // v174 (2026-11-20 카페 시험자 '설정 값에서는 체크가 되어 있는데 안내 멘트가 나오지 않습니다'):
  // 예전엔 한국어 음성이 없으면 말없이 경고음만 냈고(이유는 설정의 소리 테스트에서만), 말하라고 했는데 소리가 안 나는 브라우저
  // (음성 목록은 있지만 시작이 안 됨)는 알아채지 못해 경고음도 없었다. 이제 4초 안에 말이 시작되지 않으면(말하는 중도 아니면) 그 안내는 경고음으로 대신하고,
  // 두 번 이어지면 이 화면에서는 경고음으로만 안내한다. 이유는 한 번 짧게 알리고 설정 '소리'에 남긴다(위치 없이 서버에도 한 번)
  // v183 (2026-11-20 점검: v176 뒤 테슬라 접속이 모두 '음성 안 나옴'으로 기록 — 예전(11-15)엔 운전자 차에서 음성이 나왔다):
  // 4초 안에 시작 알림이 없으면 말하던 것을 취소하고 두 번이면 음성을 껐는데, 음성 엔진을 띄우는 데 4초 넘게 걸리면 나올 말을 끊은 셈이다.
  // 이제 기다리는 중(pending)·말하는 중(speaking)이면 건드리지 않고, 말이 사라졌을 때(대기·말하기 모두 아님, 알림 없음)만 그 안내를 경고음으로.
  // 음성을 아예 끄는 것은 진짜 오류(onerror) 가 두 번 나고 한 번도 말한 적이 없을 때만이고, 늦게라도 한국어 음성이 오면 다시 켠다
  const tts = { started: 0, failed: 0, dropped: 0, errors: [], broken: false, noticed: false, probed: false };
  // v176 (2026-11-20 배포 뒤 점검: 테슬라 브라우저 접속은 모두 음성 목록이 비어 있었다 voices=0): 'noko' 는 음성은 있는데 한국어가 없을 때만
  // (외국어 음성으로 읽으면 못 알아듣는다). 목록이 아예 비어 있으면 기본 음성으로 말해 보고('novoice'), 시작이 안 되면 위 감시가 경고음으로
  function ttsStatus() {
    if (!hasTTS) return 'none';
    if (tts.broken) return 'broken';
    if (koVoice) return 'ok';
    if (speechSynthesis.getVoices().length) return 'noko';
    return tts.started ? 'ok' : voicesSettled ? 'novoice' : 'wait';
  }
  const TTS_WHY = {
    none: '이 브라우저에는 음성 기능이 없어 경고음으로 안내해요.',
    noko: '이 브라우저에는 한국어 음성이 없어 경고음으로 안내해요.',
    broken: '이 브라우저에서 음성이 나오지 않아 경고음으로 안내해요.',
  };
  function ttsNotice() {
    const st = ttsStatus();
    if (!TTS_WHY[st] || tts.noticed || !prefs.voice) return;
    tts.noticed = true;
    toast(TTS_WHY[st], '', 5000);
    let n = 0, langs = '';
    try { const vs = hasTTS ? speechSynthesis.getVoices() : []; n = vs.length; langs = [...new Set(vs.map((v) => v.lang))].slice(0, 8).join(','); } catch (e) { /* 없음 */ }
    report('info', { msg: 'tts unavailable: ' + st, voices: n, langs });
    renderVoiceState();
  }
  function renderVoiceState() {
    const el = document.getElementById('voiceState');
    if (!el) return;
    // v278: 음성이 안 되는 브라우저(테슬라)는 녹음해 둔 안내 음성으로 말한다 (장소·방면 이름은 화면에만)
    let clips = false;
    try { clips = vcUse(); } catch (e) { clips = false; }   // 초기화 전
    const why = clips ? '이 브라우저는 녹음해 둔 안내 음성으로 말해요 (장소·방면 이름은 화면에만).' : TTS_WHY[ttsStatus()];
    el.hidden = !why;
    el.textContent = why || '';
  }
  // v161 (2026-11-20 점검): 급한 회전 안내(urgent)가 말하던·기다리던 단속 카메라 안내를 끊고 다시 말하지 않았다.
  // 끊긴 카메라 안내는 급한 안내가 끝난 뒤 그 카메라가 아직 앞에 있으면 한 번 다시 말한다
  const camVoice = { text: '', i: null, at: 0, done: true, retried: false };
  function speak(text, urgent, onFail, onEnd, force) {
    if (!prefs.voice || !audioUnlocked) return false;
    if (vcUse()) return vcSpeak(text, urgent, onFail, onEnd);   // v278: 음성이 안 되는 브라우저(테슬라)는 녹음 조각
    // v300: 브라우저 음성이 이 음량을 못 내면(100% 넘게, 또는 음량을 무시하는 인터넷 음성) 녹음 조각으로 — 조각에 없는 문장만 브라우저 음성
    if (prefs.vol !== 1 && vcOn() && actx && (prefs.vol > 1 || (koVoice && koVoice.localService === false)) && vcSpeak(text, urgent, onFail, onEnd)) return true;
    text = unmark(text);
    if (!hasTTS || (tts.broken && !force)) { ttsNotice(); return false; }   // force: 소리 테스트는 늘 말해 본다
    // 한국어 음성이 없는 기기(다른 말 음성만 있음)에서 외국어 음성으로 읽으면 알아들을 수 없으므로 경고음으로 대신한다.
    // v176: 음성 목록이 비어 있으면(테슬라) 막지 않고 기본 음성으로 말해 본다
    if (!koVoice && speechSynthesis.getVoices().length) { ttsNotice(); return false; }
    try {
      let resay = false;
      if (urgent) {
        resay = !camVoice.done && !camVoice.retried && Date.now() - camVoice.at < 12000;
        speechSynthesis.cancel();
      }
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'ko-KR';
      if (koVoice) u.voice = koVoice;
      u.rate = 1.05;
      u.volume = volLin(prefs.vol);   // v299: 브라우저 음성은 100% 가 가장 크다. v303: 경고음과 같은 귀에 맞춘 크기
      if (onFail) u.onerror = (e) => { if (e.error !== 'interrupted' && e.error !== 'canceled') onFail(); };
      u.onend = () => {
        if (onEnd) onEnd();
        if (resay) {
          const tg = camState.target;
          if (tg && tg.i === camVoice.i && !tg.after) { camVoice.retried = true; speak(camVoice.text, false, null, () => { camVoice.done = true; }); }
        }
      };
      // v174: 말이 시작됐는지 본다. 앞 안내가 아직 말하는 중이면(차례 기다림) 세지 않는다
      const ev = [];   // v183: 이 말에서 일어난 일 (기록용)
      const ok1 = (kind) => {
        if (kind) ev.push(kind);
        if (u._st) return;
        u._st = true; tts.started++; tts.failed = 0;
        if (tts.broken) { tts.broken = false; tts.noticed = false; renderVoiceState(); }   // 말이 나왔으면 다시 켠다
        // v176: 음성 목록 없이도 말이 나왔는지 한 번 남긴다 (위치 없음)
        if (!koVoice && !tts.spokeNoList && !speechSynthesis.getVoices().length) { tts.spokeNoList = true; report('info', { msg: 'tts started without voice list' }); }
      };
      u.onstart = () => ok1('start');
      const end0 = u.onend;
      u.onend = (e) => { ok1('end'); if (end0) end0(e); };   // 시작 알림이 없는 브라우저도 끝남은 성공으로 본다
      u.onboundary = () => { if (!ev.includes('boundary')) ev.push('boundary'); };
      const err0 = u.onerror;
      u.onerror = (e) => {
        u._err = true;
        const name = String((e && e.error) || 'error');
        ev.push('error:' + name);
        if (err0) err0(e);
        // 진짜 오류(끊김·취소가 아닌 것)가 두 번이고 한 번도 말한 적이 없으면 이 화면에서는 경고음으로만
        if (name === 'not-allowed' && audioAuto) { audioUnlocked = false; audioAuto = false; updateSoundPill(); }   // v200: 자동 재생 허락은 음성엔 안 통함
        if (name !== 'interrupted' && name !== 'canceled' && !u._st) {
          tts.failed++; tts.errors.push(name); if (tts.errors.length > 5) tts.errors.shift();
          if (tts.failed >= 2 && !tts.started) { tts.broken = true; ttsNotice(); }
        }
      };
      try { if (speechSynthesis.paused) speechSynthesis.resume(); } catch (e) { /* 없음 */ }
      const vAt = speechSynthesis.getVoices().length;
      speechSynthesis.speak(u);
      // 기록: 0.3·1·2·4·8초에 대기·말하기 상태 (처음 한 번과 소리 테스트 때, 위치 없음)
      const probe = force || !tts.probed;
      if (probe && !force) tts.probed = true;
      const samples = [];
      const sample = () => { try { samples.push((speechSynthesis.pending ? 'p' : '-') + (speechSynthesis.speaking ? 's' : '-')); } catch (e) { samples.push('?'); } };
      if (probe) { for (const ms of [300, 1000, 2000]) setTimeout(sample, ms); }
      setTimeout(() => {
        if (probe) sample();
        if (u._st || u._err) return;
        // 아직 기다리는 중이거나 말하는 중이면 그대로 둔다 (음성 엔진을 띄우는 데 오래 걸릴 수 있다 — 끊지 않는다)
        if (speechSynthesis.pending || speechSynthesis.speaking) return;
        // 말이 사라졌다(대기도 말하기도 아니고 알림도 없음): 이 안내는 경고음으로
        tts.dropped++;
        if (onFail) onFail();
      }, 4000);
      if (probe) {
        setTimeout(() => {
          sample();
          report('info', { msg: force ? 'tts probe (test)' : 'tts probe', voicesLoad: ttsSeen.vLoad, voicesAtSpeak: vAt, voicesNow: speechSynthesis.getVoices().length,
            voicesChanged: ttsSeen.changes, firstVoicesAt: ttsSeen.firstAt, firstVoicesN: ttsSeen.firstN, ko: !!koVoice, events: ev.join(','),
            states: samples.join(' '), started: tts.started, dropped: tts.dropped, errors: tts.errors.join(','), broken: tts.broken, sinceLoad: Math.round((Date.now() - ttsSeen.t0) / 1000) });
        }, 8000);
      }
      return true;
    } catch (e) { return false; }
  }
  function sayCam(tg, text, beeps) {
    camVoice.text = text; camVoice.i = tg.i; camVoice.at = Date.now(); camVoice.done = false; camVoice.retried = false;
    const spoke = speak(text, false, () => beep(beeps || 1), () => { camVoice.done = true; });
    if (!spoke) camVoice.done = true;
    logAlert(spoke ? 'voice' : 'beep', unmark(text));
    if (!spoke) beep(beeps || 1);
  }
  // 최근 안내 기록 (진단·테스트용): 어떤 음성/경고음이 언제 나갔는지
  const alertLog = [];
  function logAlert(kind, text) {
    alertLog.push({ t: Date.now(), kind, text, kmh: Math.round(state.speedKmh) });
    if (alertLog.length > 300) alertLog.shift();
  }
  function say(text, beeps, urgent) {
    const spoke = speak(text, urgent, () => beep(beeps || 1));
    logAlert(spoke ? 'voice' : 'beep', unmark(text));
    if (!spoke) beep(beeps || 1);
  }

  // ---------- v278 음성 조각 (운전자 '걍 MeloTTS로 다 가자', 기능 깃발 — 기본 끔) ----------
  // 테슬라 브라우저에는 음성 엔진이 없다 (/events 7일: 리눅스 UA probe 97건 모두 목소리 0개 · speak() → synthesis-failed, 운전자 차도 14건 모두).
  // 그래서 말 문장은 지금 함수들이 만드는 그대로 두고, 그 문장을 미리 녹음한 조각(data/voice_clips.json → audio/voice/<id>.mp3,
  // MeloTTS 로 이 PC 에서 한 번 만든 소리)으로 나눠 경고음과 같은 AudioContext 로 잇달아 튼다. 이름(장소·방면·목적지·톨게이트 이름)은 NM() 으로
  // 표시해 두고 조각 말에서는 뺀다(운전자 선택 ①, 화면에는 그대로). 조각이 모자라거나 못 받으면 지금처럼 경고음.
  // 음성이 되는 브라우저(윈도·아이폰 — 한국어 목소리가 있음)는 그대로 speechSynthesis. 깃발: ?vc=1 (켬) · ?vc=0 (끔), localStorage tnc.voiceClips
  const NM_MARK = '⁣';
  const NM = (s) => (s ? NM_MARK + s + NM_MARK : '');
  const unmark = (s) => String(s || '').split(NM_MARK).join('');
  const vc = { list: null, keys: null, bufs: new Map(), loading: new Map(), sources: [], misses: [], decode: null, fetch: null,
    base: APP_BASE + 'audio/voice/', listP: null, preload: false, lastPlan: null, lastText: '', played: 0, endT: 0 };
  // 기본 켬 (음성이 안 되는 브라우저에서만 조각). ?vc=0 끔 · ?vc=1 기본으로 · ?vc=2 음성이 되는 컴퓨터에서도 조각 (만든 소리 미리 듣기)
  if (params.get('vc') === '0' || params.get('vc') === '2') store.set('voiceClips', params.get('vc'));
  else if (params.get('vc') === '1') store.set('voiceClips', null);
  // 시험 페이지는 시험이 켤 때만 ('1'·'2') — 다른 음성 시험(S117 가짜 음성 엔진 등)이 그대로 speechSynthesis 를 보게
  const vcOn = () => { const v = store.get('voiceClips'); return testPage ? v === '1' || v === '2' : v !== '0'; };
  // 말 문장 → 조각 열쇠 (빈칸은 무시, 쉼표·마침표는 쉼). 모자라면 null
  const vcNorm = (t) => String(t).replace(/[\s,.]+/g, '');
  function vcLoadList() {
    if (vc.list || vc.listP) return vc.listP;
    vc.listP = (vc.fetch || fetch)('data/voice_clips.json?v=' + APP_VERSION).then((r) => (r.ok ? r.json() : null)).then((j) => {
      if (!j || !Array.isArray(j.clips)) { vc.listP = null; return null; }
      vc.list = new Map(j.clips.map((c) => [c.id, c.text]));
      vc.ver = String(j.v || 1) + '-' + String(j.date || '').replace(/[^0-9]/g, '') + '-' + String(j.audio || '');   // 소리 묶음 판 (앱 판과 따로)
      // 같은 글이 둘이면 앞의 것 (예: '300미터 앞' 은 거리 조각 하나)
      const keys = new Map();
      for (const c of j.clips) { const k = vcNorm(c.text); if (k && !keys.has(k)) keys.set(k, c.id); }
      vc.keys = keys;
      vc.maxLen = Math.max(...[...keys.keys()].map((k) => k.length));
      return vc.list;
    }).catch(() => { vc.listP = null; return null; });
    return vc.listP;
  }
  // 한자어 수 조각: 12 → n_12, 110 → n_100 n_10, 1600 → n_1000 n_600, 23000 → n_2 n_man n_3000
  function vcNum(n) {
    if (!(n > 0) || n >= 1e8) return null;
    const out = [];
    const man = Math.floor(n / 10000); n %= 10000;
    if (man) { if (man > 1) { const m = vcNum(man); if (!m) return null; out.push(...m); } out.push('n_man'); }
    const th = Math.floor(n / 1000) * 1000; n %= 1000;
    if (th) out.push('n_' + th);
    const hu = Math.floor(n / 100) * 100; n %= 100;
    if (hu) out.push('n_' + hu);
    if (n) out.push('n_' + n);
    return out;
  }
  function vcPlan(text) {
    if (!vc.keys) return null;
    // 이름 빼기: 표시한 이름과 바로 뒤 '까지'·'에서'
    let t = String(text).replace(new RegExp(NM_MARK + '[^' + NM_MARK + ']*' + NM_MARK + '\\s*(?:까지|에서)?', 'g'), '');
    t = t.replace(/\s+/g, '');
    const plan = [];
    let i = 0;
    const pause = (ms) => { if (plan.length) plan[plan.length - 1].gap = Math.max(plan[plan.length - 1].gap || 0, ms); };
    while (i < t.length) {
      const ch = t[i];
      if (ch === ',') { pause(160); i++; continue; }
      if (ch === '.') { pause(280); i++; continue; }
      // 가장 긴 조각 (쉼표·마침표는 조각 글에서 빠져 있다 — 문장 안 쉼표를 건너뛰며 맞춘다)
      let best = null, bestEnd = i;
      let k = '', j = i;
      while (j < t.length && k.length < vc.maxLen) {
        if (t[j] === ',' || t[j] === '.') { j++; continue; }
        k += t[j]; j++;
        const id = vc.keys.get(k);
        if (id) { best = id; bestEnd = j; }
      }
      if (best) { plan.push({ id: best, gap: 0 }); i = bestEnd; continue; }
      // 숫자 (1,600 · 12.5)
      const m = /^\d[\d,]*(?:\.\d+)?/.exec(t.slice(i));
      if (m) {
        const [a, b] = m[0].replace(/,/g, '').split('.');
        const ids = vcNum(Number(a));
        if (!ids) return null;
        ids.forEach((id) => plan.push({ id, gap: 0 }));
        if (b) { plan.push({ id: 'n_dot', gap: 0 }); for (const d of b) { if (d === '0') return null; plan.push({ id: 'n_' + d, gap: 0 }); } }
        i += m[0].length;
        continue;
      }
      return null;
    }
    return plan.length && plan.every((p) => vc.list.has(p.id)) ? plan : null;
  }
  // 조각 소리: 한 번 받으면 Cache Storage(조각 묶음 판마다 'tnc-voice-<판>')에 두고 다음부터는 거기서 (터널·통신 끊김에도).
  //   풀어 둔 소리(AudioBuffer)는 최근 VC_KEEP 개만 메모리에 (전부 풀면 48kHz 에서 약 50MB)
  const VC_KEEP = 140;
  const vcUrl = (id) => vc.base + id + '.mp3?v=' + (vc.ver || APP_VERSION);
  function vcCache() {
    if (vc.noCache || (testPage && !vc.testCache) || !window.caches || !vc.ver) return Promise.resolve(null);
    if (!vc.cacheP) {
      // 시험 페이지는 따로 ('tnc-voice-test-…') — 같은 주소의 앱 저장소를 건드리지 않게
      const pre = testPage ? 'tnc-voice-test-' : 'tnc-voice-', name = pre + vc.ver;
      const mine = (k) => (testPage ? k.indexOf('tnc-voice-test-') === 0 : k.indexOf('tnc-voice-') === 0 && k.indexOf('tnc-voice-test-') !== 0);
      vc.cacheP = caches.keys().then((ks) => Promise.all(ks.filter((k) => mine(k) && k !== name).map((k) => caches.delete(k))))
        .then(() => caches.open(name)).catch(() => null);
    }
    return vc.cacheP;
  }
  function vcBytes(id) {
    const url = vcUrl(id);
    return vcCache().then((c) => (c ? c.match(url) : null)).then((hit) => {
      if (hit) return hit.arrayBuffer();
      return (vc.fetch || fetch)(url).then((r) => {
        if (!r.ok) return null;
        // 본문을 읽기 전에 복사해 둔다 (읽기 시작한 뒤 clone 하면 'body already used' 로 저장이 말없이 빠졌다)
        const copy = r.clone();
        vcCache().then((c) => { if (c) return c.put(url, copy); }).catch(() => {});
        return r.arrayBuffer();
      });
    }).catch(() => null);
  }
  function vcBuf(id) {
    if (vc.bufs.has(id)) { const b = vc.bufs.get(id); vc.bufs.delete(id); vc.bufs.set(id, b); return Promise.resolve(b); }   // 최근 쓴 것을 뒤로
    if (vc.loading.has(id)) return vc.loading.get(id);
    const p = vcBytes(id)
      .then((ab) => (ab ? (vc.decode ? vc.decode(ab, id) : new Promise((res, rej) => actx.decodeAudioData(ab, res, rej))) : null))
      .then((b) => {
        vc.loading.delete(id);
        if (b) { vc.bufs.set(id, b); while (vc.bufs.size > VC_KEEP) vc.bufs.delete(vc.bufs.keys().next().value); }
        return b || null;
      })
      .catch(() => { vc.loading.delete(id); return null; });
    vc.loading.set(id, p);
    return p;
  }
  // 처음 쓸 때 나머지 조각도 미리 받아 Cache Storage 에 둔다 (한 번에 4개씩, 풀지는 않음 — 카메라·제한·거리만 미리 풀어 둔다)
  function vcPreload() {
    if (vc.preload || !vc.list || !actx) return;
    vc.preload = true;
    const ids = [...vc.list.keys()];
    const hot = new Set(ids.filter((id) => /^(c_|lim_|limq_|d_|f_)/.test(id)));
    let k = 0;
    const next = () => { if (k >= ids.length) return; const id = ids[k++]; (hot.has(id) ? vcBuf(id) : vcBytes(id)).then(next, next); };
    for (let n = 0; n < 4; n++) next();
  }
  function vcStop() {
    for (const s of vc.sources) { try { s.stop(); } catch (e) { /* 이미 끝 */ } }
    vc.sources = [];
    clearTimeout(vc.endT);
  }
  // 음성 조각을 쓸 때인가: 깃발이 켜져 있고 이 브라우저의 음성이 안 될 때 (목소리 없음·고장·기다리는 중·외국어만)
  const vcUse = () => vcOn() && !!actx && (vc.force || store.get('voiceClips') === '2' || ttsStatus() !== 'ok');   // vc.force: 시험용 (음성이 되는 창에서도 조각 길로)
  // speak 와 같은 약속: 바로 true(말하러 감)/false(못 함), 나중에 못 틀면 onFail, 다 틀면 onEnd
  function vcSpeak(text, urgent, onFail, onEnd) {
    if (!vc.keys) { vcLoadList(); return false; }   // 목록을 받는 중: 이번 안내는 경고음
    const plan = vcPlan(text);
    vc.lastText = unmark(text);
    if (!plan) { vc.misses.push(unmark(text)); if (vc.misses.length > 20) vc.misses.shift(); return false; }
    vc.lastPlan = plan.map((p) => p.id);
    vcPreload();
    if (urgent) vcStop();
    Promise.all(plan.map((p) => vcBuf(p.id))).then((bufs) => {
      if (bufs.some((b) => !b) || !actx) { if (onFail) onFail(); return; }
      if (actx.state === 'suspended') { try { actx.resume(); } catch (e) { /* 잠김 */ } }
      let t = Math.max(actx.currentTime + 0.03, vc.busyUntil || 0);   // 앞 말이 아직 나오는 중이면 그 뒤에
      for (let k = 0; k < bufs.length; k++) {
        const s = actx.createBufferSource();
        s.buffer = bufs[k];
        s.connect(outNode());
        s.start(t);
        vc.sources.push(s);
        s.onended = () => { const at = vc.sources.indexOf(s); if (at >= 0) vc.sources.splice(at, 1); };
        t += bufs[k].duration + (plan[k].gap || 40) / 1000;
      }
      vc.busyUntil = t;
      vc.played++;
      const ms = Math.max(0, (t - actx.currentTime) * 1000);
      if (window.__fx911) window.__fx911.duck(ms);   // v342 시험 주소: 말하는 동안 엔진 소리를 줄인다
      if (onEnd) vc.endT = setTimeout(onEnd, ms);
    });
    return true;
  }
  if (vcOn()) vcLoadList();

  // ---------- 마커 요소 ----------
  // 내 차 아이콘 (2026-11-14 요청: 네이버 지도처럼 고를 수 있게, 우리 차 모양도). 모두 앞쪽이 위, viewBox 40×56
  // 테슬라 모델 Y 를 위에서 본 모양: 차체 색만 바꾼다. 같은 그림이 지도와 설정 미리보기에 같이 있어도 그라데이션이
  // 서로 엉키지 않게 id 뒤에 붙일 글자(sfx)를 받는다
  // AI 로 그린 실사 모델 Y (2026-11-14 요청 '테슬라 그 AI 돌려주라': Atlas GPT Image 2.5 Flare, 테슬라 앱 느낌).
  // 분홍 바탕을 빼고 가장자리 색을 되돌린 투명 PNG (tools/build_cars.py → img/car_*.png, 40×56 비율, 앞쪽이 위)
  const carImg = (id) => '<img class="me-arrow car-img car-' + id + '" src="' + APP_BASE + 'img/car_' + id + '.png?v=' + APP_VERSION + '" alt="" draggable="false">';
  const CAR_ICONS = [
    { id: 'cute', name: '초록 꼬마차', svg: () => '<svg class="me-arrow car-cute" viewBox="0 0 40 56">' +
      '<rect x="2.5" y="12" width="6" height="11" rx="3" fill="#232a35"/>' +
      '<rect x="31.5" y="12" width="6" height="11" rx="3" fill="#232a35"/>' +
      '<rect x="2.5" y="37" width="6" height="11" rx="3" fill="#232a35"/>' +
      '<rect x="31.5" y="37" width="6" height="11" rx="3" fill="#232a35"/>' +
      '<rect x="5.5" y="3" width="29" height="50" rx="14" fill="#03c75a" stroke="#fff" stroke-width="2.5"/>' +
      '<path d="M10.5 25 Q20 19.5 29.5 25 L28 31 Q20 28 12 31 Z" fill="#d9f4ff"/>' +
      '<rect x="11.5" y="32" width="17" height="10.5" rx="5" fill="#02b351"/>' +
      '<path d="M12.5 44.5 Q20 47.5 27.5 44.5 L26.5 48.5 Q20 50.5 13.5 48.5 Z" fill="#d9f4ff" opacity=".9"/>' +
      '<circle cx="13" cy="10.5" r="4" fill="#fff"/><circle cx="27" cy="10.5" r="4" fill="#fff"/>' +
      '<circle cx="13.5" cy="9.5" r="2.1" fill="#1b2330"/><circle cx="27.5" cy="9.5" r="2.1" fill="#1b2330"/>' +
      '<circle cx="14.3" cy="8.8" r=".75" fill="#fff"/><circle cx="28.3" cy="8.8" r=".75" fill="#fff"/>' +
      '<circle cx="9.3" cy="16.5" r="1.9" fill="#ff8fa3" opacity=".8"/><circle cx="30.7" cy="16.5" r="1.9" fill="#ff8fa3" opacity=".8"/>' +
      '<path d="M16.8 16.2 Q20 19 23.2 16.2" fill="none" stroke="#0b4a2b" stroke-width="1.7" stroke-linecap="round"/></svg>' },
    // 실사 모델 Y (AI): 사용자 차는 짙은 회색
    // 2026-11-14 '중복 정리, 최신 걸로': 예전에 그린 SVG 모델 Y(my·red·white)는 빼고 AI 실사만 남긴다 (저장된 옛 값은 같은 색 실사로)
    { id: 'tesla_grey', name: '모델 Y 그레이', svg: () => carImg('tesla_grey') },
    { id: 'tesla_red', name: '모델 Y 레드', svg: () => carImg('tesla_red') },
    { id: 'tesla_white', name: '모델 Y 화이트', svg: () => carImg('tesla_white') },
    // 네이버 지도 같은 내비 화살표
    { id: 'arrow', name: '파란 화살표', svg: () => '<svg class="me-arrow car-arrow" viewBox="0 0 40 56">' +
      '<circle cx="20" cy="28" r="15.5" fill="#fff" stroke="#d7dde5" stroke-width="1.2"/>' +
      '<path d="M20 15.5 28.6 38.4 20 33.6 11.4 38.4z" fill="#2f6fe4" stroke="#2f6fe4" stroke-width="1.2" stroke-linejoin="round"/></svg>' },
    { id: 'arrow3d', name: '입체 화살표', svg: () => '<svg class="me-arrow car-arrow3d" viewBox="0 0 40 56">' +
      '<path d="M20 8 31.5 45 20 37.6z" fill="#3d86ff"/><path d="M20 8 8.5 45 20 37.6z" fill="#1c55cf"/>' +
      '<path d="M20 8v29.6" stroke="#0f3c9c" stroke-width=".6" opacity=".6"/></svg>' },
  ];
  // 관리 페이지(tools/icons.html)에서 고른 AI 차 그림은 'ai:<img/ai 의 파일>' 로 저장된다
  const CAR_LEGACY = { my: 'tesla_grey', red: 'tesla_red', white: 'tesla_white' };   // 예전 SVG 모델 Y → 같은 색 실사
  const carIcon = (id0) => { const id = CAR_LEGACY[id0] || id0; return (/^ai:[\w.-]+\.webp$/.test(id || '') ? {
    id, name: 'AI 차', svg: () => '<img class="me-arrow car-img car-ai" src="' + APP_BASE + 'img/ai/' + id.slice(3) + '?v=' + APP_VERSION + '" alt="" draggable="false">',
  } : CAR_ICONS.find((c) => c.id === id) || CAR_ICONS[0]); };
  const meEl = document.createElement('div');
  meEl.className = 'me nohead';
  meEl.innerHTML = '<div class="me-halo"></div><div class="me-dot"></div>' + carIcon(prefs.car).svg('');
  let rotateMe = makeRotator(meEl.querySelector('.me-arrow'));
  // 아이콘을 바꾸면 그림만 갈아 끼우고 지금 방향으로 바로 돌려 둔다
  function setCarIcon(id) {
    prefs.car = carIcon(id).id;   // ai:… 도 그대로
    store.set('car', prefs.car === 'cute' ? null : prefs.car);
    const old = meEl.querySelector('.me-arrow');
    const tmp = document.createElement('div');
    tmp.innerHTML = carIcon(prefs.car).svg('');
    old.replaceWith(tmp.firstChild);
    rotateMe = makeRotator(meEl.querySelector('.me-arrow'));
    if (state.heading !== null) rotateMe(state.heading - (typeof glOn === 'function' && glOn() ? glView.rot : 0));
    renderCarIcons();
  }
  function renderCarIcons() {
    const box = $('#carIcons');
    if (!box) return;
    box.innerHTML = CAR_ICONS.map((c) => '<button type="button" class="ci' + (c.id === prefs.car ? ' on' : '') + '" data-k="' + c.id + '" aria-pressed="' +
      (c.id === prefs.car) + '">' + c.svg('-p').replace('class="me-arrow ', 'class="') + '<span>' + c.name + '</span></button>').join('');
    box.querySelectorAll('.ci').forEach((el) => { el.onclick = () => setCarIcon(el.dataset.k); });
  }
  const rotateCompass = makeRotator($('#compassArrow'));
  function camEl(c) {
    const el = document.createElement('div');
    el.className = 'cammk k' + c[3] + (c[6] ? ' z' + c[6] : '') + (c[3] === 8 || ((c[10] | 0) & 2) ? ' mob' : ''); // z2 어린이·z1 노인 보호구역은 노란 바탕
    // v114 (2026-11-15 요청 '이동식은 파란색으로, 빨간 테두리 말고'): 이동식·박스형(부스에 이동식 장비를 넣는 곳)은 파란 테두리
    el.innerHTML = '<b>' + (c[2] || '?') + '</b>';   // v192: 숫자 자리를 표지 그림에 맞춰 놓으려고 감싼다
    // v192: AI 아틀라스 표지 그림 (보호구역의 노란 바탕·구간단속은 그대로)
    const img = c[6] || c[4] || c[3] === 9 ? null : camSignImg(c);
    if (img) { el.classList.add('ai'); if (img.num) el.classList.add('ainum'); el.style.backgroundImage = img.url; }
    return el;
  }
  // 과속방지턱 주의 표지: 빨간 테두리 흰 삼각형 안에 검은 둔덕
  const SIGN_BUMP = '<svg viewBox="0 0 100 88" aria-hidden="true"><path d="M50 7 L94 82 L6 82 Z" fill="#fff" stroke="#e53935" stroke-width="10" stroke-linejoin="round"/>' +
    '<path d="M25 69 H75" stroke="#111" stroke-width="6" stroke-linecap="round"/><path d="M33 69 Q50 42 67 69 Z" fill="#111"/></svg>';
  // ---------- 지도 위 회전 화살표·목적지 핀 (2026-11-14 요청: 휴대폰 내비처럼) ----------
  // 다음 회전 지점의 경로를 따라 흰 화살표(어두운 테두리). 화살촉은 화면에서 같은 크기로 보이게 지금 배율로 계산한다
  // 2026-11-14 피드백('화살표가 너무 두껍고 투박'): 몸통 15→11px(흰 7px), 화살촉은 좁고 뾰족하게(길이 20·폭 24px),
  // 테두리는 어디서나 2px 로 고르게(안쪽 화살촉을 빗변에서 2px 안으로), 꺾이는 곳은 각지지 않게 둥글린다
  // 2026-11-14 피드백('지도를 축소하면 화살표가 지도에 비해 너무 커서 다른 표시를 덮는다'): 배율 17 아래로는 작게(최소 60%),
  // 14 아래(멀리 보기)는 그리지 않는다. 덮는 길이도 화면 기준: 회전 앞 48px·뒤 30px (최소 45m·30m, 최대 150m·100m)
  // 2026-11-14 두 번째 피드백: '위에 올린(스티커) 느낌보다 경로를 이어 가는 느낌, 조금 더 작게' → 검은 테두리를 없애고
  // 몸통은 경로선과 같은 굵기(9px)·같은 색에 가운데만 흰 줄(5px), 화살촉은 흰색에 그 자리 경로 색 테두리. 경로선이 흰 화살표로 이어진다
  const ARROW_PX = { shaft: 9, inner: 5, len: 16, half: 9.5, rim: 1.6 }, ARROW_STEP = 2.5, ARROW_MIN_ZOOM = 14;
  // v208: 화살표 크기는 그 배율의 경로선 굵기 W 로 — 흰 몸통 = W, 검정 테두리 = W + 4 (경로선 테두리와 같음), 화살촉도 W 에 맞춰.
  // 네이버처럼 굵은 흰 화살표에 어두운 테두리 (운전자 '검정색 테두리로 통일하자')
  function arrowPx(z) {
    const W = routeW(z);
    return { shaft: W + 4, inner: W, len: W * 1.3 + 6, half: W * 0.75 + 4, rim: 2 };
  }
  // v282 (운전자 사진 2026-11-28 — 확대하면 회전 화살표가 길게 커져 '이상해지는데 확대를 해도 이정도 느낌으로만'): 최소 35m·25m 는
  //   배율 17 까지만. 그보다 가까이 보면 배율 17 때의 화면 길이(앞 약 40px · 뒤 약 26px)를 그대로 둔다 — 미터는 배율만큼 줄어든다
  const ARROW_REF_Z = 17;
  function arrowSpan(lat, zoom) {
    const at = (z) => {
      const mpp = 156543.03392 * Math.cos(toRad(lat)) / Math.pow(2, z);
      return { before: Math.min(150, Math.max(35, 40 * mpp)), after: Math.min(100, Math.max(25, 26 * mpp)) };
    };
    if (!(zoom > ARROW_REF_Z)) return at(zoom);
    const s = at(ARROW_REF_Z), k = Math.pow(2, ARROW_REF_Z - zoom);
    return { before: s.before * k, after: s.after * k };
  }
  // v211: zPx — 화면 픽셀을 미터로 바꿀 때 쓰는 배율. 네이버 GL 지도는 같은 배율 숫자에서 그림(래스터) 지도의 두 배로 크게 그려서
  // (타일 512px) 화살촉·화살 끝을 래스터 식으로 미터로 바꾸면 화면에서 두 배가 됐다 — 몸통(선 굵기, 픽셀)은 그대로인데 화살촉만 커져
  // 확대할수록 '너무 커 보이는' 화살표 (2026-11-24 강동 더샵 센트럴시티). GL 에서는 배율 + 1 로 바꾼다. 덮는 길이(arrowSpan)는 그대로
  function arrowGeom(pts0, zoom, ti, zPx) {
    let pts = pts0;
    const sp = arrowSpan(pts0[ti != null ? ti : pts0.length - 1].lat, zoom || 17);
    if (pts0.some((q) => q.rel != null)) pts = pts0.filter((q) => q.rel == null || (q.rel >= -sp.before - 0.01 && q.rel <= sp.after + 0.01));
    else if (ti != null) pts = pts0.slice(Math.max(0, ti - Math.round(sp.before / ARROW_STEP)), Math.min(pts0.length, ti + Math.round(sp.after / ARROW_STEP) + 1));
    if (pts.length < 2) pts = pts0;
    const sc = 1;   // v208: 크기는 arrowPx(배율) 가 정한다 (예전 arrowScale)
    const E = pts[pts.length - 1], kx = Math.cos(toRad(E.lat)) * 111320, ky = 110540;
    const loc = (q) => ({ x: (q.lng - E.lng) * kx, y: (q.lat - E.lat) * ky });
    const back = (m) => ({ lat: E.lat + m.y / ky, lng: E.lng + m.x / kx });
    // 끝 방향: 끝에서 6m 넘게 떨어진 앞 점으로
    // v211: 단, 회전 지점(rel 0)을 넘어가지는 않는다 — 회전 6m 뒤에 경로가 끝나면 회전 전 방향이 섞여 화살촉이 엉뚱한 쪽을 가리켰다
    const tp = pts.findIndex((q) => q.rel != null && Math.abs(q.rel) < 0.05);
    const stop = tp >= 0 && tp < pts.length - 1 && haversine(pts[tp], E) >= 2 ? tp : 0;
    let j = pts.length - 2;
    while (j > stop && haversine(pts[j], E) < 6) j--;
    const A = loc(pts[j]);
    const n0 = Math.hypot(A.x, A.y) || 1, d = { x: -A.x / n0, y: -A.y / n0 }, nn = { x: -d.y, y: d.x };
    const mpp = 156543.03392 * Math.cos(toRad(E.lat)) / Math.pow(2, zPx != null ? zPx : (zoom || 17));
    const px = (v) => v * sc * mpp;
    const at = (o, along, side) => ({ x: o.x + d.x * along + nn.x * side, y: o.y + d.y * along + nn.y * side });
    const O = { x: 0, y: 0 }, H = arrowPx(zoom || 17);
    // 바깥(테두리) 화살촉: 끝점보다 4px 앞이 뾰족한 끝. 안쪽 흰 화살촉은 빗변에서 rim 만큼 안쪽
    const T = at(O, px(4), 0), Bo = at(T, -px(H.len), 0);
    const sinA = H.half / Math.hypot(H.half, H.len), tanA = H.half / H.len;
    const tipIn = H.rim / sinA, lenIn = H.len - H.rim - tipIn;
    const Ti = at(T, -px(tipIn), 0), Bi = at(Ti, -px(lenIn), 0);
    const tri = (tip, base, w) => [tip, at(base, 0, w), at(base, 0, -w)].map(back);
    // 몸통은 안쪽 화살촉 밑동 조금 안까지만 (둥근 끝이 화살촉 밖으로 삐져나오지 않게)
    const cut = px(H.len - H.rim - 4 - 2);
    // 꺾이는 곳은 경로선과 똑같이 (둥글리지 않는다): 2026-11-14 피드백 — 화살표만 둥글게 돌면 바깥의 경로선 모서리가
    // 화살표 곡선 밖으로 각지게 튀어나와 '이어지는' 느낌이 깨진다. 같은 점·같은 이음으로 그리면 흰 줄과 경로 테두리가 한 모서리를 공유한다
    const sh = pts.slice(0, -1).filter((q) => haversine(q, E) > cut).map(loc);
    sh.push(at(O, -cut, 0));
    return { shaft: sh.map(back), headOut: tri(T, Bo, px(H.half)), headIn: tri(Ti, Bi, px(lenIn * tanA)), sc, pts, span: sp, H };
  }
  // v211: 네이버 GL 지도는 도형(선·다각형)을 만든 바로 뒤 지우면 잠시 뒤 지도에 다시 붙이는 때가 있다 — 지운 화살표가 지도에 그대로 남아
  // (먼 배율에서 그린 것이라 화살촉이 아주 크다) 확대할수록 커 보였다 (2026-11-24 강동 더샵 센트럴시티).
  // 지울 때 먼저 숨기고 떼고, 잠시 뒤 다시 붙어 있으면 한 번 더 뗀다 — 다시 붙더라도 보이지 않는다
  function nvDrop(o) {
    if (!o) return;
    try { if (o.setVisible) o.setVisible(false); } catch (e) { /* 떼기만 */ }
    o.setMap(null);
    const again = () => { try { if (o.getMap && o.getMap()) o.setMap(null); } catch (e) { /* 이미 없음 */ } };
    setTimeout(again, 1500); setTimeout(again, 5000);
  }
  // 목적지 핀 (사용자가 그린 '도착' 핀이 있으면 그것)
  function destPinEl() {
    const el = document.createElement('div');
    el.className = 'destpin uprt';
    el.innerHTML = (window.TNC_ICONS && window.TNC_ICONS.goal) ? ico('goal') : PIN_ICON;
    return el;
  }
  // v209: 경로 끝 → 건물 화살표를 그릴지 (12m 넘게 떨어졌고, 주차장 입구로 가는 길이 아닐 때)
  function legOf(d, end) {
    if (!d || !end) return false;
    const pk = parkGoalOf(d);
    return !(pk && !pk.gate) && haversine(end, d) >= 12;
  }
  // v246 (2026-11-25 10:13 운전자, 더샵강동센트럴시티오피스텔: '누가 이걸 이렇게 이어!!! 이런 식으로 잇지 않을까' + 펜으로 그린 길 —
  //   천호대로161길 굽은 곳의 단지 진입로로 휘어 들어감): 경로 끝(네이버 '…오피스텔입구', 차가 들어가는 곳)에서 건물까지 115m 를 굵은
  //   화살표로 곧게 그어 아파트 동을 가로질렀다. 진입로 모양은 자료에 없으므로 화살표는 건물 쪽으로 20m 만 꺾어 들어가고(입구로 들어간다는 것),
  //   그 뒤 핀까지는 흐린 점선이다. 거리(nav.leg)는 그대로 건물까지
  const LEG_ARROW_M = 20;
  function legTip(end, d) {
    const dist = haversine(end, d);
    if (dist <= LEG_ARROW_M) return { lat: d.lat, lng: d.lng };
    const t = LEG_ARROW_M / dist;
    return { lat: end.lat + (d.lat - end.lat) * t, lng: end.lng + (d.lng - end.lng) * t };
  }
  // 경로 끝(차가 서는 곳)과 실제 목적지 사이 점선 점들 (12m 넘게 떨어졌을 때)
  function destDots(end, d) {
    if (!end || !d) return [];
    const dist = haversine(end, d);
    if (dist < 12) return [];
    const n = Math.min(12, Math.max(1, Math.floor(dist / 8)));
    const out = [];
    for (let i = 1; i <= n; i++) {
      const t = i / (n + 1);
      out.push({ lat: end.lat + (d.lat - end.lat) * t, lng: end.lng + (d.lng - end.lng) * t });
    }
    return out;
  }
  function dotEl() { const el = document.createElement('div'); el.className = 'destdot'; return el; }
  // v148 길게 눌러 고른 자리 핀: 도착 핀과 같은 모양, 파란색
  function pickPinEl() {
    const el = document.createElement('div');
    el.className = 'destpin pickpin';
    el.innerHTML = PIN_ICON.replace('#ef4444', '#2f7cf6');
    return el;
  }
  // v145 주차장 입구 표지 (지도·안내 칸 같은 그림): 흰 둥근 네모 + 파란 P
  const PARK_P_SVG = '<svg viewBox="0 0 48 48" aria-hidden="true"><rect x="3" y="3" width="42" height="42" rx="10" fill="#fff" stroke="#1d4fb8" stroke-width="2.5"/>' +
    '<path d="M18.5 36V12.5h8a7.3 7.3 0 0 1 0 14.6h-8" fill="none" stroke="#1d4fb8" stroke-width="5.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  function parkPinEl() { const el = document.createElement('div'); el.className = 'parkpin'; el.innerHTML = PARK_P_SVG; return el; }
  const parkGoalOf = (d) => (d && d.park && !d.parkOff ? d.park : null);
  // 휴게소 표지: 파란 네모 + 흰 포크·나이프 (고속도로 휴게소 안내 표지처럼)
  const REST_SVG = '<svg viewBox="0 0 40 40" aria-hidden="true"><rect x="1.5" y="1.5" width="37" height="37" rx="8" fill="#1d4fb8" stroke="#fff" stroke-width="2.5"/>' +
    '<path d="M13 9v9.5c0 1.6 1.2 2.8 2.6 3.1V31c0 1.1.8 1.9 1.7 1.9s1.7-.8 1.7-1.9v-9.4c1.4-.3 2.6-1.5 2.6-3.1V9M15.5 9v7.5M18.5 9v7.5" fill="none" stroke="#fff" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>' +
    '<path d="M27.6 9c-2.6 1.2-4.1 4.4-4.1 8.6 0 2 .9 3.3 2.4 3.8V31c0 1.1.8 1.9 1.7 1.9s1.7-.8 1.7-1.9V9z" fill="#fff"/></svg>';
  function restEl() {
    const el = document.createElement('div');
    el.className = 'restmk';
    el.innerHTML = REST_SVG;
    return el;
  }
  // 주정차 금지 표지: 파란 원 + 빨간 테두리 + 빨간 X
  const PARK_SVG = '<svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="42" fill="#1d4fb8" stroke="#e53935" stroke-width="12"/>' +
    '<path d="M24 24 L76 76 M76 24 L24 76" stroke="#e53935" stroke-width="10" stroke-linecap="round"/></svg>';
  function parkEl() {
    const el = document.createElement('div');
    el.className = 'parkmk';
    el.innerHTML = PARK_SVG;
    return el;
  }
  function bumpEl() {
    const el = document.createElement('div');
    el.className = 'bumpmk';
    el.innerHTML = pickImg('sign_bump') || SIGN_BUMP;
    return el;
  }
  // 보호구역 주의 표지 (빨간 테두리 노란 삼각형 + 그림): 어린이보호는 어른과 아이가 손잡고 걷는 모습, 노인보호는 지팡이 짚은 노인
  const SIGN_TRI = '<path d="M50 5 L95 83 L5 83 Z" fill="#e53935" stroke="#e53935" stroke-width="8" stroke-linejoin="round"/>' +
    '<path d="M50 20 L83 77 L17 77 Z" fill="#ffd200" stroke="#ffd200" stroke-width="4" stroke-linejoin="round"/>';
  const SIGN_KID = '<svg viewBox="0 0 100 88" aria-hidden="true">' + SIGN_TRI +
    '<g fill="#111"><circle cx="41" cy="40" r="4.6"/><circle cx="58.5" cy="50" r="3.8"/></g>' +
    '<g stroke="#111" stroke-linecap="round" stroke-linejoin="round" fill="none">' +
    '<path d="M41 47 L41 60" stroke-width="6.5"/><path d="M41 60 L36.5 72 M41 60 L45.5 72" stroke-width="4"/>' +
    '<path d="M41 50 L35 57" stroke-width="3.4"/><path d="M42 50 L54 57" stroke-width="3.2"/>' +
    '<path d="M58.5 55.5 L58.5 64" stroke-width="5.4"/><path d="M58.5 64 L55 72 M58.5 64 L62 72" stroke-width="3.4"/>' +
    '<path d="M59 57.5 L63.5 62" stroke-width="3"/></g></svg>';
  const SIGN_ELDER = '<svg viewBox="0 0 100 88" aria-hidden="true">' + SIGN_TRI +
    '<circle cx="47" cy="38" r="4.6" fill="#111"/>' +
    '<g stroke="#111" stroke-linecap="round" stroke-linejoin="round" fill="none">' +
    '<path d="M46 45 Q47 52 44 60" stroke-width="6.5"/><path d="M44 60 L39.5 72 M44 60 L49.5 72" stroke-width="4"/>' +
    '<path d="M47 48 L56 53" stroke-width="3.4"/><path d="M57 52 L60 72" stroke-width="3"/></g></svg>';

  // ---------- 지도 어댑터 (네이버 / 테스트용 OSM) ----------
  const ALT_LINE = { color: '#8d97a8', weight: 7, opacity: 0.85 }; // 고르지 않은 추천 경로
  // v195: 길안내 중 다른 경로 — 지금 경로(초록·교통 색) 옆에 연한 파란 선 (네이버 길안내처럼)
  const SIDE_ALT = { color: '#7fb0ff', weight: 7, opacity: 0.8 };
  const NaverAdapter = {
    setSideAlt(pts, bubble) {
      const N = naver.maps;
      if (this.sideLine) { nvDrop(this.sideLine); this.sideLine = null; }
      if (this.sideMk) { this.sideMk.setMap(null); this.sideMk = null; }
      if (!pts || pts.length < 2) return;
      this.sideLine = new N.Polyline({ map: this.map, path: pts.map((p) => new N.LatLng(p.lat, p.lng)), strokeColor: SIDE_ALT.color, strokeWeight: SIDE_ALT.weight,
        strokeOpacity: SIDE_ALT.opacity, strokeLineCap: 'round', strokeLineJoin: 'round', zIndex: 38, clickable: false });
      if (bubble) this.sideMk = new N.Marker({ position: new N.LatLng(bubble.pt.lat, bubble.pt.lng), map: this.map, clickable: true, zIndex: 900, icon: { content: bubble.el, anchor: new N.Point(0, 0) } });
    },
    drawAlts(list) {
      const N = naver.maps;
      (this.alts || []).forEach(nvDrop);
      this.alts = (list || []).map((pts) => new N.Polyline({
        map: this.map, path: pts.map((p) => new N.LatLng(p.lat, p.lng)),
        strokeColor: ALT_LINE.color, strokeWeight: ALT_LINE.weight, strokeOpacity: ALT_LINE.opacity,
        strokeLineCap: 'round', strokeLineJoin: 'round', zIndex: 40, clickable: false,
      }));
    },
    init(el, c) {
      const N = naver.maps;
      this.cams = new Map();
      this.route = null;
      this.gl = glWanted();
      this.darkReady = false; this.dark = false; this._tilt = 0;
      this.map = new N.Map(el, {
        center: new N.LatLng(c.lat, c.lng), zoom: 17, minZoom: 7, gl: this.gl,
        zoomControl: false, mapTypeControl: false, scaleControl: false,
        // 지도 출처 표시(© NAVER Corp. /국토교통부 /경찰청)는 지우지 않고(이용 약관), 왼쪽 아래 구석 로고 옆으로 (오른쪽 아래는 GPS·업데이트 버튼)
        mapDataControlOptions: { position: N.Position.BOTTOM_LEFT },
      });
      // gl:true 로 만들어도 WebGL 이 소프트웨어 렌더러뿐인 PC(예: 'Microsoft Basic Render Driver')에서는 네이버가 조용히 그림(래스터) 지도로
      // 그린다(getOptions('gl') === false, naver.maps.glEnabled 는 그대로 true). 그때 setRotation·setTilt 는 값만 바뀌고 화면은 북쪽 위 그대로라
      // 진행 방향 위가 안 됐다(2026-11-15 모의 주행). 실제로 GL 로 그리는지 보고, 아니면 그림 지도 방식(지도 칸을 CSS 로 돌림)으로
      if (this.gl) {
        let real = true;
        try { real = this.map.getOptions('gl') !== false; } catch (e) { /* 확인 못 하면 GL 로 본다 */ }
        if (!real) { this.gl = false; report('warn', { msg: 'naver gl fell back to raster' }); }
      }
      this.marker = new N.Marker({
        position: new N.LatLng(c.lat, c.lng), map: this.map, visible: false, clickable: false, zIndex: 1000,
        icon: { content: meEl, anchor: new N.Point(28, 28) },
      });
      N.Event.addListener(this.map, 'dragstart', onUserPan);
      // 배율이 바뀌면 회전 화살표의 화살촉 크기를 다시 맞춘다
      N.Event.addListener(this.map, 'zoom_changed', () => { clearTimeout(this._arrowT); this._arrowT = setTimeout(() => { this.routeZoom(); this.drawArrow(); this.drawLeg(); }, 120); });
      // v300 (운전자 '확대 축소에 따라서 생긴게 너무 달라져' — 화살촉이 몸통의 3~4배): 화살촉은 미터로, 몸통은 화면 픽셀로 그린다. 확대·축소
      //   애니메이션이 120ms 보다 길면 중간 배율로 그린 화살표가 그대로 남아 화살촉만 커지거나 작아졌다 — 지도가 멈출(idle) 때마다
      //   마지막으로 그린 뒤 배율이 바뀌었으면 그 배율로 다시 그린다
      N.Event.addListener(this.map, 'idle', () => { const z = this.map.getZoom(); if (this._idleZ !== z) { this._idleZ = z; this.routeZoom(); this.drawArrow(); this.drawLeg(); } });
      this.setTraffic(prefs.traffic);
      // v230: 밤에 GL 지도를 만들면 다크 스타일이 준비될 때까지 지도 그림을 숨긴다(낮 스타일이 먼저 번쩍이지 않게, 최대 12초)
      if (this.gl && state.night && !state.tnFilter) {
        this.dark = true;
        $('#map').classList.add('night-wait');
        clearTimeout(this._nwT); this._nwT = setTimeout(() => $('#map').classList.remove('night-wait'), 12000);
      }
      if (this.gl) { this.initDark(this.map); this.watchGl(el, this.map); }
    },
    // 차 브라우저에서 WebGL 이 끊기면(context lost) 지도가 하얗게 남는다: 바로 그림(래스터) 지도로 다시 만든다
    watchGl(el, map) {
      let n = 0;
      const hook = () => {
        if (this.map !== map) return;
        const cv = el.querySelector('canvas');
        if (!cv) { if (++n < 20) setTimeout(hook, 250); return; }
        cv.addEventListener('webglcontextlost', () => {
          if (this.map !== map) return;
          glBroken = true;
          report('warn', { msg: 'webgl context lost: raster map' });
          setTimeout(() => { if (mapA === this) useMap(NaverAdapter).then(() => { if (mapA && mapA.setDark) mapA.setDark(state.night, true); applyNight(); }); }, 0);   // v193: 그림 지도면 터널 뒤집기 대신 스타일
        }, { once: true });
      };
      hook();
    },
    // GL 지도 회전(진행 방향, 도)·기울기(도). 글자·아이콘은 똑바로 선 채 지도만 돈다
    setView(rot, tilt) {
      if (!this.gl || !this.map) return;
      this.map.setRotation(rot);
      if (Math.abs(tilt - this._tilt) > 0.05) { this.map.setTilt(tilt); this._tilt = tilt; }
    },
    // 밤: 네이버 GL 스타일 안에 들어 있는 다크 지도(dbasic: 어두운 바탕·글자·POI)를 지도 종류로 등록해 바꿔 끼운다.
    // 경로선·카메라·내 차 색은 그대로. 스타일을 못 받으면 지도 캔버스만 어둡게(색은 그대로) 한다
    async initDark(map) {
      try {
        let n = null, url = null;
        for (let k = 0; k < 40 && this.map === map; k++) { // 스타일은 지도를 만든 뒤 따로 받아 온다 (최대 10초)
          n = map.mapTypes && map.mapTypes.normal;
          url = performance.getEntriesByType('resource').map((x) => x.name).find((u) => /\/style\/deployed\/.+\.json/.test(u));
          if (n && n.mapTypeStyle && url) break;
          await new Promise((res) => setTimeout(res, 250));
        }
        if (this.map !== map || !n || !n.mapTypeStyle) throw new Error('no normal style');
        if (!url) url = 'https://map.pstatic.net/resource/api/v2/style/deployed/fd753228-778c-4242-8b6b-24ca6329458a/PCWeb_Real_conv.json';
        const full = await (await fetch(url)).json();
        // 일반 지도 스타일과 같은 방식: 다크 지도 종류의 모든 묶음을 넣고, 바탕·글자·POI·지하철만 켠다.
        // 나머지(실시간 교통 dctt 등)는 꺼 둔 채로 넣어야 교통 레이어 같은 것이 켤 수 있다
        const cats = (((full.metadata || {})['map-types'] || {}).dbasic || {}).categories || {};
        const on = new Set([].concat(cats.default || [], cats.overlay || [], cats.poi || [], cats.transit_subway || []));
        if (!on.size) throw new Error('no dbasic map type');
        const all = new Set([].concat(...Object.values(cats)).filter((g) => g[0] !== '!'));
        const keep = new Set(n.mapTypeStyle.layers.filter((l) => !(l.metadata || {}).group).map((l) => l.id));
        const layers = full.layers.filter((l) => all.has((l.metadata || {}).group) || keep.has(l.id)).map((l) => {
          const c = JSON.parse(JSON.stringify(l));
          if (on.has((l.metadata || {}).group)) c.layout = Object.assign({}, c.layout, { visibility: 'visible' });
          return c;
        });
        const style = Object.assign({}, n.mapTypeStyle, { name: 'dbasic', layers });
        const dark = new n.constructor(style, Object.assign({}, n._options, {
          uid: 'naver:dbasic-vt', name: '야간', darktheme: true, tileSize: n.tileSize, minZoom: n.minZoom, maxZoom: n.maxZoom,
        }));
        if (this.map !== map) return;
        map.mapTypes.set('tncdark', dark);
        this.darkReady = true;
      } catch (e) {
        report('warn', { msg: 'gl dark style: ' + String(e.message || e).slice(0, 120) });
      }
      if (this.map === map) this.setDark(state.night && !state.tnFilter, true);
      clearTimeout(this._nwT); $('#map').classList.remove('night-wait');   // v230: 다크 스타일로 바꿨거나(못 받으면 어둡게 누른 그림) 이제 보인다
    },
    setDark(on, force) {
      if (!this.gl || !this.map || (!force && on === this.dark)) return;
      this.dark = on;
      if (this.darkReady) { this.map.setMapTypeId(on ? 'tncdark' : 'normal'); this.reattachTraffic(); }
      $('#map').classList.toggle('gldim', on && !this.darkReady);
    },
    // 지도 종류(낮/밤)를 바꾸면 스타일이 통째로 바뀌어 실시간 교통 선이 빠진다: 다시 붙인다 (스타일이 다 바뀔 때까지 몇 번 확인)
    // 다크 지도 안의 실시간 교통 선은 네이버가 켜 주지 않아(직접 만든 지도 종류) 앱이 켜고 끈다
    darkTraffic(on) {
      try {
        const mb = this.map && this.map._mapbox;
        if (!mb) return;
        mb.getStyle().layers.forEach((l) => {
          if (/^CTT\/다크\//.test(l.id) && mb.getLayoutProperty(l.id, 'visibility') !== (on ? 'visible' : 'none')) mb.setLayoutProperty(l.id, 'visibility', on ? 'visible' : 'none');
        });
      } catch (e) { /* 스타일이 아직 바뀌는 중: 다음 확인 때 */ }
    },
    reattachTraffic() {
      clearTimeout(this._trafficT);
      let n = 0;
      const check = () => {
        if (!this.map || !this.traffic) return;
        if (this.dark && this.darkReady) this.darkTraffic(prefs.traffic); // 다크 지도: 다크용 교통 선(CTT/다크/*)을 직접 켠다
        else if (prefs.traffic) {
          const mb = this.map._mapbox, ids = this.traffic._layerIds || [];
          let missing = true;
          try { missing = !ids.length || ids.some((id) => !mb.getLayer(id)); } catch (e) { missing = true; }
          if (missing) { try { this.traffic.setMap(null); this.traffic.setMap(this.map); } catch (e) { /* 다음 확인 때 */ } }
        }
        if (++n < 8) this._trafficT = setTimeout(check, 750);
      };
      this._trafficT = setTimeout(check, 500);
    },
    // 네이버 실시간 교통 레이어: 도로를 막힘 정도에 따라 색칠 (5분마다 갱신)
    setTraffic(on) {
      if (!this.map || !naver.maps.TrafficLayer) return;
      if (!this.traffic) this.traffic = new naver.maps.TrafficLayer({ interval: 300000 });
      this.traffic.setMap(on ? this.map : null);
      if (this.gl && this.dark) this.darkTraffic(on);
    },
    setMe(lat, lng) {
      this.marker.setPosition(new naver.maps.LatLng(lat, lng));
      this.marker.setVisible(true);
    },
    center(lat, lng, jump) {
      const p = new naver.maps.LatLng(lat, lng);
      if (jump) this.map.setCenter(p); else this.map.panTo(p);
    },
    zoomBy(d) { this.map.setZoom(this.map.getZoom() + d, true); },
    getZoom() { return this.map.getZoom(); },
    setZoom(z) { this.map.setZoom(z, true); },
    // 주행 화면(돌리고 기울인 캔버스)에서는 지도 라이브러리의 손 조작을 끄고 앱이 직접 옮긴다
    // (라이브러리는 화면 좌표를 돌리지 않고 써서 끄는 방향과 지도가 따로 논다)
    setInteract(on) {
      if (this.gl) return; // GL 지도는 돌린 채로도 손 조작이 맞게 움직인다
      this.map.setOptions({ draggable: on, pinchZoom: on, scrollWheel: on, disableDoubleTapZoom: !on, disableDoubleClickZoom: !on });
    },
    // v148 확대·축소를 지도 라이브러리에 맡길지 (syncZoomGestures). 그림 지도 주행 화면은 setInteract 가 이미 다 끈다
    setLibZoom(on) {
      if (!this.map || (!this.gl && view.drive)) return;
      this.map.setOptions({ pinchZoom: on, scrollWheel: on, disableDoubleTapZoom: !on, disableDoubleClickZoom: !on });
    },
    setDrag(on) { if (this.map && !(!this.gl && view.drive)) this.map.setOptions({ draggable: on }); },
    // 지도 가운데를 캔버스 픽셀만큼 옮긴다 (애니메이션 없이)
    panPx(dx, dy) {
      const N = naver.maps, proj = this.map.getProjection && this.map.getProjection();
      if (proj && proj.fromCoordToOffset) {
        const o = proj.fromCoordToOffset(this.map.getCenter());
        this.map.setCenter(proj.fromOffsetToCoord(new N.Point(o.x + dx, o.y + dy)));
      } else this.map.panBy(new N.Point(dx, dy));
    },
    getCenter() { const c = this.map.getCenter(); return { lat: c.lat(), lng: c.lng() }; },
    coordAt(px, py) {
      const mb = this.gl && this.map._mapbox;
      if (mb && mb.unproject) { const ll = mb.unproject([px, py]); return { lat: ll.lat, lng: ll.lng }; }
      const N = naver.maps, proj = this.map.getProjection(), sz = this.map.getSize();
      const o = proj.fromCoordToOffset(this.map.getCenter());
      const c = proj.fromOffsetToCoord(new N.Point(o.x + px - sz.width / 2, o.y + py - sz.height / 2));
      return { lat: c.lat(), lng: c.lng() };
    },
    stop() { if (this.map.stop) this.map.stop(); }, // 진행 중인 이동·확대 애니메이션을 멈춘다
    // 캔버스 크기가 바뀐 뒤 지도 크기를 맞춘다 (중심 좌표는 유지)
    resize(w, h) {
      const c = this.map.getCenter();
      if (this.map.setSize) this.map.setSize(new naver.maps.Size(w, h));
      else if (this.map.autoResize) this.map.autoResize();
      this.map.setCenter(c);
    },
    drawRoute(pts, sections) {
      this.clearRoute();
      const N = naver.maps;
      const disp = roundRoute(pts);
      const path = disp.pts.map((p) => new N.LatLng(p.lat, p.lng));
      this.routePath = path; this.disp = disp;
      this.route = routePieces(pts.length, sections).map((pc) => {
        const st = ROUTE_STYLE[pc.kind];
        pc.w = routeWeight(pc.kind, this.map.getZoom());
        pc.line = new N.Polyline({
          map: this.map, path: path.slice(disp.first[pc.a], disp.last[pc.b] + 1), strokeColor: pc.color, strokeWeight: pc.w, strokeOpacity: st[1],
          strokeStyle: pc.kind === 'dots' ? 'dot' : 'solid', strokeLineCap: 'round', strokeLineJoin: 'round', zIndex: st[2], clickable: false,
        });
        pc.st = 'full';
        return pc;
      });
    },
    // 지나온 경로 지우기: 경로 거리 at 부터 앞만 남긴다 (흰 점은 atDot 부터)
    trimRoute(at, atDot) {
      if (!this.route || !this.routePath) return;
      const N = naver.maps, map = this.map;
      trimPieces(this.route, this.routePath, this.disp, at, {
        hide: (pc) => pc.line.setMap(null), show: (pc) => pc.line.setMap(map),
        setPath: (pc, p) => pc.line.setPath(p), point: (q) => new N.LatLng(q.lat, q.lng),
      }, atDot);
    },
    // 지금 배율에서 화면 1px 이 몇 미터인지 (지도 가운데 위도 기준)
    mpp() { return 156543.03392 * Math.cos(toRad(this.map.getCenter().lat())) / Math.pow(2, this.map.getZoom()); },
    clearRoute() {
      if (this.route) this.route.forEach((pc) => nvDrop(pc.line));   // v211: 숨긴 뒤 뗀다
      this.route = null; this.routePath = null; this.disp = null;
    },
    fit(pts) {
      const N = naver.maps;
      let s = 90, w = 180, n = -90, e = -180;
      pts.forEach((p) => { s = Math.min(s, p.lat); n = Math.max(n, p.lat); w = Math.min(w, p.lng); e = Math.max(e, p.lng); });
      this.map.fitBounds(new N.LatLngBounds(new N.LatLng(s, w), new N.LatLng(n, e)), { top: 110, right: 110, bottom: 210, left: 60 });
    },
    setCameras(list) {
      const N = naver.maps;
      const keep = new Set(list.map((x) => x.i));
      this.cams.forEach((m, i) => { if (!keep.has(i)) { m.setMap(null); this.cams.delete(i); } });
      list.forEach((x) => {
        if (this.cams.has(x.i)) return;
        this.cams.set(x.i, new N.Marker({
          // v138: 원본 좌표(교차로 한가운데인 것이 많다) 대신 카메라가 찍는 자리(접근로 정지선·차로 위 점)에 그린다
          position: new N.LatLng(camPt(x.c).lat, camPt(x.c).lng), map: this.map, clickable: false, zIndex: 100,
          icon: { content: camEl(x.c), anchor: new N.Point(18, 18) },   // v192: 표지가 36px (v191) — 가운데가 카메라 자리
        }));
      });
    },
    // 과속방지턱: 작은 빨간 테두리 삼각 표지 (카메라처럼 지도를 돌려도 똑바로 선다)
    setBumps(list) {
      const N = naver.maps;
      if (!this.bumps) this.bumps = new Map();
      const keep = new Set(list.map((x) => x.k));
      this.bumps.forEach((m, k) => { if (!keep.has(k)) { m.setMap(null); this.bumps.delete(k); } });
      list.forEach((x) => {
        if (this.bumps.has(x.k)) return;
        this.bumps.set(x.k, new N.Marker({
          position: new N.LatLng(x.lat, x.lng), map: this.map, clickable: false, zIndex: 90,
          icon: { content: bumpEl(), anchor: new N.Point(11, 10) },
        }));
      });
    },
    setRests(list) {
      const N = naver.maps;
      (this.restMk || []).forEach((m) => m.setMap(null));
      this.restMk = (list || []).map((x) => new N.Marker({ position: new N.LatLng(x.lat, x.lng), map: this.map, clickable: false, zIndex: 88,
        icon: { content: restEl(), anchor: new N.Point(12, 12) } }));
    },
    // v211: joined — 마지막 회전 화살표가 건물까지 이어 그려지면(한 화살표) 따로 그리던 건물 화살표는 숨긴다
    setTurnArrow(pts, ti, color, joined) { this._arrow = pts; this._arrowTi = ti; this._arrowColor = color; this._arrowJoined = !!(pts && joined); this.drawArrow(); this.drawLeg(); },
    drawLeg() {   // v209 경로 끝 → 건물 화살표
      (this._legObjs || []).forEach(nvDrop);
      this._legObjs = [];
      const z = this.map && this.map.getZoom();
      if (!this._leg || !this.map || z < ARROW_MIN_ZOOM) return;
      if (this._arrowJoined && (this._arrowObjs || []).length) return;
      const N = naver.maps, g = arrowGeom(this._leg, z, 1, this.pxZoom(z)), P = (q) => new N.LatLng(q.lat, q.lng), H = g.H;
      const line = (w, c, zi) => new N.Polyline({ map: this.map, path: g.shaft.map(P), strokeColor: c, strokeWeight: w, strokeOpacity: 1, strokeLineCap: 'round', strokeLineJoin: 'round', zIndex: zi, clickable: false });
      const head = (tri, c, zi) => new N.Polygon({ map: this.map, paths: [tri.map(P)], fillColor: c, fillOpacity: 1, strokeColor: c, strokeOpacity: 1, strokeWeight: 1, zIndex: zi, clickable: false });
      if (g.shaft.length >= 2) this._legObjs.push(line(H.shaft, ROUTE_CASING, 68));
      this._legObjs.push(head(g.headOut, ROUTE_CASING, 68));
      if (g.shaft.length >= 2) this._legObjs.push(line(H.inner, '#ffffff', 69));
      this._legObjs.push(head(g.headIn, '#ffffff', 69));
    },
    // v211: GL 지도는 같은 배율에서 옛 래스터 식의 두 배 크기로 그린다 (화살촉 크기 계산용). v300 (운전자 사진 — 화살촉이 몸통의 3~4배):
    //   지금은 네이버 그림(래스터) 지도도 같은 배율로 그린다 — 지도에서 잰 화살촉이 래스터에서만 두 배(배율 14: 18.5 → 37px)였다. 둘 다 배율 + 1
    pxZoom(z) { return z + 1; },
    // v208: 배율이 바뀌면 경로선 굵기를 맞춘다 (0.1px 넘게 달라진 조각만)
    routeZoom() {
      if (!this.route || !this.map) return;
      const z = this.map.getZoom();
      this.route.forEach((pc) => { const w = routeWeight(pc.kind, z); if (Math.abs((pc.w || 0) - w) > 0.1) { pc.w = w; pc.line.setOptions({ strokeWeight: w }); } });
    },
    drawArrow() {
      (this._arrowObjs || []).forEach(nvDrop);
      this._arrowObjs = []; this._arrowShown = null;
      const pts = this._arrow, z = this.map && this.map.getZoom();
      if (!pts || pts.length < 2 || !this.map || z < ARROW_MIN_ZOOM) return;
      const N = naver.maps, g = arrowGeom(pts, z, this._arrowTi, this.pxZoom(z)), P = (q) => new N.LatLng(q.lat, q.lng);
      this._arrowShown = g.pts; this._arrowSpan = g.span;
      const line = (w, c, z) => new N.Polyline({ map: this.map, path: g.shaft.map(P), strokeColor: c, strokeWeight: w, strokeOpacity: 1,
        strokeLineCap: 'round', strokeLineJoin: 'round', zIndex: z, clickable: false });
      const head = (tri, c, z) => new N.Polygon({ map: this.map, paths: [tri.map(P)], fillColor: c, fillOpacity: 1, strokeColor: c, strokeOpacity: 1,
        strokeWeight: 1, zIndex: z, clickable: false });
      const H = g.H, RIM = ROUTE_CASING;   // v208: 검정 테두리 (예전엔 그 자리 경로 색)
      this._arrowObjs.push(line(H.shaft, RIM, 70), head(g.headOut, RIM, 70), line(H.inner, '#ffffff', 71), head(g.headIn, '#ffffff', 71));
    },
    setDest(d, end) {
      const N = naver.maps;
      (this.destMk || []).forEach((m) => m.setMap(null));
      this.destMk = [];
      this._leg = null; this.drawLeg();
      if (!d || !this.map) return;
      // v209: 경로 끝에서 건물로 들어가는 굵은 흰 화살표(검정 테두리, 회전 화살표와 같은 모양). 주차장 입구로 가면 걸어가는 길이라 점선 그대로
      // v246: 화살표는 건물 쪽으로 20m 까지만, 나머지는 점선
      const legOn = legOf(d, end), tip = legOn ? legTip(end, d) : end;
      if (legOn) { this._leg = [end, tip]; this.drawLeg(); }
      destDots(tip, d).forEach((q) => this.destMk.push(new N.Marker({ position: new N.LatLng(q.lat, q.lng), map: this.map, clickable: false, zIndex: 94,
        icon: { content: dotEl(), anchor: new N.Point(4, 4) } })));
      // 도착 핀은 카메라·방지턱·휴게소·주정차 표지보다 늘 위 (2026-11-14: 명동역 '50' 카메라 표지가 핀을 덮었다)
      this.destMk.push(new N.Marker({ position: new N.LatLng(d.lat, d.lng), map: this.map, clickable: false, zIndex: 300,
        icon: { content: destPinEl(), anchor: new N.Point(17, 33) } }));
      // v145: 주차장 입구로 안내 중이면 경로 끝(차가 들어가는 곳)에 P 표지
      if (end && parkGoalOf(d) && !parkGoalOf(d).gate) this.destMk.push(new N.Marker({ position: new N.LatLng(end.lat, end.lng), map: this.map, clickable: false, zIndex: 299,
        icon: { content: parkPinEl(), anchor: new N.Point(13, 13) } }));
    },
    // v148 지도를 길게 눌러 고른 자리 핀 (null 이면 지운다)
    setPick(p) {
      if (this._pick) { this._pick.setMap(null); this._pick = null; }
      if (!p || !this.map) return;
      this._pick = new naver.maps.Marker({ position: new naver.maps.LatLng(p.lat, p.lng), map: this.map, clickable: false, zIndex: 310,
        icon: { content: pickPinEl(), anchor: new naver.maps.Point(17, 33) } });
    },
    // 차로 말풍선 (v139): tip = laneTipFor() 결과 또는 null. 같은 말풍선이면 그대로
    setLaneTip(tip) {
      const key = tip ? tip.key : '';
      if (key === this._tipKey && (!tip || this._tip)) return;
      this._tipKey = key;
      if (this._tip) { this._tip.setMap(null); this._tip = null; }
      if (!tip || !this.map) return;
      const N = naver.maps;
      this._tip = new N.Marker({ position: new N.LatLng(tip.lat, tip.lng), map: this.map, clickable: false, zIndex: 150,
        icon: { content: tip.html, size: new N.Size(tip.w, tip.h), anchor: new N.Point(tip.ax, tip.ay) } });
    },
    // 주정차 단속 카메라: 작은 주정차 금지 표지
    setParks(list) {
      const N = naver.maps;
      if (!this.parks) this.parks = new Map();
      const keep = new Set(list.map((x) => x.k));
      this.parks.forEach((m, k) => { if (!keep.has(k)) { m.setMap(null); this.parks.delete(k); } });
      list.forEach((x) => {
        if (this.parks.has(x.k)) return;
        this.parks.set(x.k, new N.Marker({
          position: new N.LatLng(x.lat, x.lng), map: this.map, clickable: false, zIndex: 85,
          icon: { content: parkEl(), anchor: new N.Point(9, 9) },
        }));
      });
    },
    destroy() {
      if (this.cams) this.cams.forEach((m) => m.setMap(null));
      if (this.bumps) this.bumps.forEach((m) => m.setMap(null));
      if (this.parks) this.parks.forEach((m) => m.setMap(null));
      this.parks = new Map();
      (this.destMk || []).forEach((m) => m.setMap(null)); this.destMk = [];
      (this.restMk || []).forEach((m) => m.setMap(null)); this.restMk = [];
      (this._arrowObjs || []).forEach(nvDrop); this._arrowObjs = []; this._arrow = null;
      (this._legObjs || []).forEach(nvDrop); this._legObjs = []; this._leg = null;   // v211
      if (this._tip) this._tip.setMap(null);
      this._tip = null; this._tipKey = '';
      if (this._pick) this._pick.setMap(null);
      this._pick = null;
      this.cams = new Map(); this.bumps = new Map();
      this.clearRoute();
      if (this.map) this.map.destroy();
      this.map = null; this.marker = null;
    },
  };

  const LeafletAdapter = {
    setSideAlt(pts, bubble) {
      if (this.sideLine) { this.sideLine.remove(); this.sideLine = null; }
      if (this.sideMk) { this.sideMk.remove(); this.sideMk = null; }
      if (!pts || pts.length < 2) return;
      this.sideLine = L.polyline(pts.map((p) => [p.lat, p.lng]), { color: SIDE_ALT.color, weight: SIDE_ALT.weight, opacity: SIDE_ALT.opacity, lineCap: 'round', lineJoin: 'round', interactive: false }).addTo(this.map);
      if (bubble) this.sideMk = L.marker([bubble.pt.lat, bubble.pt.lng], { icon: L.divIcon({ html: bubble.el, className: 'me-wrap', iconSize: null, iconAnchor: [0, 0] }), interactive: true, keyboard: false, zIndexOffset: 900 }).addTo(this.map);
    },
    drawAlts(list) {
      (this.alts || []).forEach((l) => l.remove());
      this.alts = (list || []).map((pts) => L.polyline(pts.map((p) => [p.lat, p.lng]), {
        color: ALT_LINE.color, weight: ALT_LINE.weight, opacity: ALT_LINE.opacity, lineCap: 'round', lineJoin: 'round', interactive: false,
      }).addTo(this.map));
    },
    async init(el, c) {
      await loadCss(LEAFLET_CSS);
      if (!window.L) await loadScript(LEAFLET_JS);
      this.cams = new Map();
      this.route = null;
      this.map = L.map(el, { zoomControl: false }).setView([c.lat, c.lng], 17);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19, attribution: '&copy; OpenStreetMap',
      }).addTo(this.map);
      this.marker = null;
      this.map.on('dragstart', onUserPan);
      this.map.on('zoomend', () => { this.routeZoom(); this.drawArrow(); this.drawLeg(); });
    },
    setMe(lat, lng) {
      if (this.marker) { this.marker.setLatLng([lat, lng]); return; }
      this.marker = L.marker([lat, lng], {
        icon: L.divIcon({ html: meEl, className: 'me-wrap', iconSize: [56, 56], iconAnchor: [28, 28] }),
        interactive: false, keyboard: false, zIndexOffset: 1000,
      }).addTo(this.map);
    },
    center(lat, lng, jump) {
      if (jump) this.map.setView([lat, lng], this.map.getZoom(), { animate: false });
      else this.map.panTo([lat, lng], { animate: true, duration: 0.9 });
    },
    zoomBy(d) { this.map.setZoom(this.map.getZoom() + d); },
    getZoom() { return this.map.getZoom(); },
    setZoom(z) { this.map.setZoom(z); },
    setInteract(on) {
      ['dragging', 'touchZoom', 'scrollWheelZoom', 'doubleClickZoom'].forEach((k) => { if (this.map[k]) this.map[k][on ? 'enable' : 'disable'](); });
    },
    setLibZoom(on) {
      if (!this.map || view.drive) return;
      ['touchZoom', 'scrollWheelZoom', 'doubleClickZoom'].forEach((k) => { if (this.map[k]) this.map[k][on ? 'enable' : 'disable'](); });
    },
    setDrag(on) { if (this.map && !view.drive && this.map.dragging) this.map.dragging[on ? 'enable' : 'disable'](); },
    panPx(dx, dy) { this.map.panBy([dx, dy], { animate: false }); },
    getCenter() { const c = this.map.getCenter(); return { lat: c.lat, lng: c.lng }; },
    coordAt(px, py) { const c = this.map.containerPointToLatLng([px, py]); return { lat: c.lat, lng: c.lng }; },
    stop() { this.map.stop(); },
    resize() {
      const c = this.map.getCenter();
      this.map.invalidateSize({ pan: false });
      this.map.setView(c, this.map.getZoom(), { animate: false });
    },
    drawRoute(pts, sections) {
      this.clearRoute();
      const disp = roundRoute(pts);
      const path = disp.pts.map((p) => [p.lat, p.lng]);
      this.routePath = path; this.disp = disp;
      // Leaflet 은 나중에 더한 선이 위에 그려지므로 빛 번짐 → 본선 → 교통색 → 가운데 빛 → 흰 점 순서(routePieces 순서)를 지킨다
      this.route = routePieces(pts.length, sections).map((pc) => {
        const st = ROUTE_STYLE[pc.kind];
        pc.w = routeWeight(pc.kind, this.map.getZoom());
        pc.line = L.polyline(path.slice(disp.first[pc.a], disp.last[pc.b] + 1), {
          color: pc.color, weight: pc.w, opacity: st[1], lineCap: 'round', lineJoin: 'round', interactive: false,
          dashArray: pc.kind === 'dots' ? '0 ' + DOT_PERIOD_PX : null,
        }).addTo(this.map);
        pc.st = 'full';
        return pc;
      });
    },
    trimRoute(at, atDot) {
      if (!this.route || !this.routePath) return;
      const map = this.map;
      trimPieces(this.route, this.routePath, this.disp, at, {
        hide: (pc) => pc.line.remove(),
        show: (pc) => { // 다시 보일 때 겹침 순서를 되돌린다 (차가 잠깐 뒤로 잡힌 경우)
          pc.line.addTo(map);
          if (pc.kind === 'glow') pc.line.bringToBack(); else if (pc.kind !== 'base') pc.line.bringToFront();
        },
        setPath: (pc, p) => pc.line.setLatLngs(p), point: (q) => [q.lat, q.lng],
      }, atDot);
    },
    mpp() { return 156543.03392 * Math.cos(toRad(this.map.getCenter().lat)) / Math.pow(2, this.map.getZoom()); },
    clearRoute() {
      if (this.route) this.route.forEach((pc) => pc.line.remove());
      this.route = null; this.routePath = null; this.disp = null;
    },
    fit(pts) {
      this.map.fitBounds(L.latLngBounds(pts.map((p) => [p.lat, p.lng])), {
        paddingTopLeft: [60, 110], paddingBottomRight: [110, 210],
      });
    },
    setCameras(list) {
      const keep = new Set(list.map((x) => x.i));
      this.cams.forEach((m, i) => { if (!keep.has(i)) { m.remove(); this.cams.delete(i); } });
      list.forEach((x) => {
        if (this.cams.has(x.i)) return;
        this.cams.set(x.i, L.marker([camPt(x.c).lat, camPt(x.c).lng], {
          icon: L.divIcon({ html: camEl(x.c), className: 'me-wrap', iconSize: [36, 36], iconAnchor: [18, 18] }),
          interactive: false, keyboard: false,
        }).addTo(this.map));
      });
    },
    setBumps(list) {
      if (!this.bumps) this.bumps = new Map();
      const keep = new Set(list.map((x) => x.k));
      this.bumps.forEach((m, k) => { if (!keep.has(k)) { m.remove(); this.bumps.delete(k); } });
      list.forEach((x) => {
        if (this.bumps.has(x.k)) return;
        this.bumps.set(x.k, L.marker([x.lat, x.lng], {
          icon: L.divIcon({ html: bumpEl(), className: 'me-wrap', iconSize: [22, 20], iconAnchor: [11, 10] }),
          interactive: false, keyboard: false,
        }).addTo(this.map));
      });
    },
    setRests(list) {
      (this.restMk || []).forEach((m) => m.remove());
      this.restMk = (list || []).map((x) => L.marker([x.lat, x.lng], {
        icon: L.divIcon({ html: '<div class="restmk">' + REST_SVG + '</div>', className: 'me-wrap', iconSize: [24, 24], iconAnchor: [12, 12] }),
        interactive: false, keyboard: false,
      }).addTo(this.map));
    },
    setTurnArrow(pts, ti, color, joined) { this._arrow = pts; this._arrowTi = ti; this._arrowColor = color; this._arrowJoined = !!(pts && joined); this.drawArrow(); this.drawLeg(); },   // v211
    drawLeg() {   // v209 경로 끝 → 건물 화살표
      (this._legObjs || []).forEach((o) => o.remove());
      this._legObjs = [];
      const z = this.map && this.map.getZoom();
      if (!this._leg || !this.map || z < ARROW_MIN_ZOOM) return;
      if (this._arrowJoined && (this._arrowObjs || []).length) return;   // v211
      const g = arrowGeom(this._leg, z, 1), P = (q) => [q.lat, q.lng], H = g.H;
      const line = (w, c) => L.polyline(g.shaft.map(P), { color: c, weight: w, opacity: 1, lineCap: 'round', lineJoin: 'round', interactive: false }).addTo(this.map);
      const head = (tri, c) => L.polygon(tri.map(P), { color: c, weight: 1, fillColor: c, fillOpacity: 1, interactive: false }).addTo(this.map);
      if (g.shaft.length >= 2) this._legObjs.push(line(H.shaft, ROUTE_CASING));
      this._legObjs.push(head(g.headOut, ROUTE_CASING));
      if (g.shaft.length >= 2) this._legObjs.push(line(H.inner, '#ffffff'));
      this._legObjs.push(head(g.headIn, '#ffffff'));
    },
    routeZoom() {   // v208
      if (!this.route || !this.map) return;
      const z = this.map.getZoom();
      this.route.forEach((pc) => { const w = routeWeight(pc.kind, z); if (Math.abs((pc.w || 0) - w) > 0.1) { pc.w = w; pc.line.setStyle({ weight: w }); } });
    },
    drawArrow() {
      (this._arrowObjs || []).forEach((o) => o.remove());
      this._arrowObjs = []; this._arrowShown = null;
      const pts = this._arrow, z = this.map && this.map.getZoom();
      if (!pts || pts.length < 2 || !this.map || z < ARROW_MIN_ZOOM) return;
      const g = arrowGeom(pts, z, this._arrowTi), P = (q) => [q.lat, q.lng];
      this._arrowShown = g.pts; this._arrowSpan = g.span;
      const line = (w, c) => L.polyline(g.shaft.map(P), { color: c, weight: w, opacity: 1, lineCap: 'round', lineJoin: 'round', interactive: false }).addTo(this.map);
      const head = (tri, c) => L.polygon(tri.map(P), { color: c, weight: 1, fillColor: c, fillOpacity: 1, interactive: false }).addTo(this.map);
      const H = g.H, RIM = ROUTE_CASING;   // v208: 검정 테두리
      this._arrowObjs.push(line(H.shaft, RIM), head(g.headOut, RIM), line(H.inner, '#ffffff'), head(g.headIn, '#ffffff'));
    },
    setDest(d, end) {
      (this.destMk || []).forEach((m) => m.remove());
      this.destMk = [];
      this._leg = null; this.drawLeg();
      if (!d || !this.map) return;
      const legOn = legOf(d, end), tip = legOn ? legTip(end, d) : end;   // v246: 화살표는 건물 쪽으로 20m 까지, 나머지는 점선
      if (legOn) { this._leg = [end, tip]; this.drawLeg(); }   // v209
      destDots(tip, d).forEach((q) => this.destMk.push(L.marker([q.lat, q.lng], {
        icon: L.divIcon({ html: '<div class="destdot"></div>', className: 'me-wrap', iconSize: [8, 8], iconAnchor: [4, 4] }), interactive: false, keyboard: false,
      }).addTo(this.map)));
      this.destMk.push(L.marker([d.lat, d.lng], {
        icon: L.divIcon({ html: destPinEl().outerHTML, className: 'me-wrap', iconSize: [34, 34], iconAnchor: [17, 33] }), interactive: false, keyboard: false, zIndexOffset: 2000,
      }).addTo(this.map));
      if (end && parkGoalOf(d) && !parkGoalOf(d).gate) this.destMk.push(L.marker([end.lat, end.lng], {
        icon: L.divIcon({ html: parkPinEl().outerHTML, className: 'me-wrap', iconSize: [26, 26], iconAnchor: [13, 13] }), interactive: false, keyboard: false, zIndexOffset: 1900,
      }).addTo(this.map));
    },
    setPick(p) {
      if (this._pick) { this._pick.remove(); this._pick = null; }
      if (!p || !this.map) return;
      this._pick = L.marker([p.lat, p.lng], {
        icon: L.divIcon({ html: pickPinEl().outerHTML, className: 'me-wrap', iconSize: [34, 34], iconAnchor: [17, 33] }), interactive: false, keyboard: false, zIndexOffset: 2100,
      }).addTo(this.map);
    },
    setLaneTip(tip) {
      const key = tip ? tip.key : '';
      if (key === this._tipKey && (!tip || this._tip)) return;
      this._tipKey = key;
      if (this._tip) { this._tip.remove(); this._tip = null; }
      if (!tip || !this.map) return;
      this._tip = L.marker([tip.lat, tip.lng], {
        icon: L.divIcon({ html: tip.html, className: 'me-wrap', iconSize: [tip.w, tip.h], iconAnchor: [tip.ax, tip.ay] }),
        interactive: false, keyboard: false, zIndexOffset: 1500,
      }).addTo(this.map);
    },
    setParks(list) {
      if (!this.parks) this.parks = new Map();
      const keep = new Set(list.map((x) => x.k));
      this.parks.forEach((m, k) => { if (!keep.has(k)) { m.remove(); this.parks.delete(k); } });
      list.forEach((x) => {
        if (this.parks.has(x.k)) return;
        this.parks.set(x.k, L.marker([x.lat, x.lng], {
          icon: L.divIcon({ html: PARK_SVG, className: 'me-wrap parkmk', iconSize: [18, 18], iconAnchor: [9, 9] }),
          interactive: false, keyboard: false,
        }).addTo(this.map));
      });
    },
    destroy() {
      this.clearRoute();
      if (this.map) this.map.remove();
      this.map = null; this.marker = null; this.cams = new Map(); this.bumps = new Map(); this.parks = new Map();
      this.destMk = []; this._arrowObjs = []; this._arrow = null; this.restMk = []; this._tip = null; this._tipKey = ''; this._pick = null;
    },
  };

  let mapA = null;
  async function useMap(adapter) {
    if (mapA) { try { mapA.destroy(); } catch (e) { /* 무시 */ } mapA = null; }
    const host = $('#map');
    host.querySelectorAll('.mapcanvas').forEach((n) => n.remove());
    const el = document.createElement('div');
    el.className = 'mapcanvas';
    host.prepend(el);
    await adapter.init(el, state.fix || DEFAULT_CENTER);
    mapA = adapter;
    if (state.fix) { const p = mePos(); mapA.setMe(p.lat, p.lng); }
    if (nav.pts) {
      mapA.drawRoute(nav.pts, nav.route && nav.route.sections);
      if (nav.onRoute) { nav.drawnAt = 0; drawRemaining(); }
      if (mapA.setDest && nav.dest) mapA.setDest(nav.dest, nav.pts[nav.pts.length - 1]);
      nav.arrowKey = null; restState.key = '';
    }
    if (state.pick && mapA.setPick) mapA.setPick(state.pick); // v148 길게 눌러 고른 자리 핀 (지도를 다시 만들면 다시 꽂는다)
    camState.markerAt = null;
    if (state.fix) refreshCamMarkers(state.fix);
    layoutView(true);
  }

  // ---------- 주행 화면 (진행 방향이 위, 차는 화면 아래쪽, 3D 기울기) ----------
  // 네이버 래스터 지도는 회전이 안 되므로 지도 캔버스를 차 위치(회전 중심)를 가운데로 하는
  // 큰 정사각형으로 키우고 CSS transform 으로 돌리고 기울인다. 크기는 어느 각도에서도 화면을 덮도록 계산.
  const VIEW_TILT = 22, VIEW_PERSP = 1400, VIEW_PIVOT = 0.7, VIEW_MARGIN = 32;
  const GL_TILT = 40; // GL 지도 기울기 (도)
  // GL 지도 회전·기울기를 매 프레임 조금씩 목표로 (1초에 한 번 오는 방향이 툭툭 끊기지 않게)
  const glView = { rot: 0, tilt: 0, tRot: 0, tTilt: 0, raf: 0, last: 0 };
  function glAim(rot, tilt) {
    glView.tRot = glView.rot + turn(rot - glView.rot);
    glView.tTilt = tilt;
    if (!glView.raf) { glView.last = performance.now(); glView.raf = requestAnimationFrame(glStep); }
  }
  function glStep(now) {
    const dt = Math.min(0.1, Math.max(0, (now - glView.last) / 1000));
    glView.last = now;
    const k = 1 - Math.exp(-dt / 0.3);
    glView.rot += (glView.tRot - glView.rot) * k;
    glView.tilt += (glView.tTilt - glView.tilt) * k;
    const done = Math.abs(glView.tRot - glView.rot) < 0.05 && Math.abs(glView.tTilt - glView.tilt) < 0.05;
    if (done) { glView.rot = glView.tRot; glView.tilt = glView.tTilt; }
    if (mapA && mapA.gl) {
      mapA.setView(turn(glView.rot), glView.tilt);
      if (state.heading !== null) rotateMe(state.heading - glView.rot); // 내 차 화살표는 지도가 돈 만큼 덜 돌린다
    }
    glView.raf = done ? 0 : requestAnimationFrame(glStep);
  }
  const glOn = () => !!(mapA && mapA.gl);
  const view = { drive: false, key: '', rot: 0, w: 0, h: 0, cs: 0, cx: 0, cy: 0, tilt: 0 };

  function wantDrive() {
    return !!((state.following || state.peek) && prefs.headingUp && state.heading !== null && !nav.preview && !state.stopNorth);
  }
  // 멈춤 판단: 시속 3km 아래로 3초 넘게 있으면 북쪽 위로, 다시 시속 8km 를 넘으면 진행 방향 위로 (서고 가는 사이 흔들리지 않게 차이를 둔다)
  function checkStopNorth(now) {
    let want = state.stopNorth;
    if (!prefs.stopNorth || !prefs.headingUp || glOn()) want = false; // GL 지도는 돌려도 글자가 똑바로라 멈춰도 그대로
    else if (state.speedKmh >= 8) { state.stillAt = 0; want = false; }
    else if (state.speedKmh < 3) {
      if (!state.stillAt) state.stillAt = now;
      if (now - state.stillAt >= 3000) want = true;
    }
    if (want !== state.stopNorth) { state.stopNorth = want; layoutView(); }
  }
  function measureView() {
    const host = $('#map');
    view.w = host.clientWidth; view.h = host.clientHeight;
  }
  function setViewRot() {
    view.rot += turn(-state.heading - view.rot); // 누적 각도: 350°→10° 에서 한 바퀴 돌지 않게
    if (glOn()) { glAim(-view.rot, view.tilt); return; } // GL: 지도 자체를 돌린다 (글자는 똑바로)
    const s = $('#map').style, r = Math.round(view.rot * 100) / 100;
    s.setProperty('--rot', r + 'deg');
    s.setProperty('--crot', -r + 'deg'); // 카메라 마커 숫자는 똑바로
  }
  // 반환값: 차 위치로 지도를 바로 옮겼으면 true
  function layoutView(force) {
    const host = $('#map'), canvas = host.querySelector('.mapcanvas');
    if (force || !view.w) measureView();
    const w = view.w, h = view.h, drive = wantDrive(), gl = glOn();
    // 길안내 중 주행 화면: 왼쪽에 안내 패널·서랍이 있어 차를 가운데보다 오른쪽(화면 폭 63%)에 둔다.
    // 가운데면 패널 끝에서 60px 남짓이라 좌회전·유턴 길이 패널 밑으로 사라졌다 (v110 디자인 검토 P1)
    const cx = drive && nav.active && $('#app').classList.contains('tesla') && w > 600 ? Math.round(w * 0.63) : w / 2;
    const dx = Math.abs(cx - w / 2);
    let cs = 0, cy = h / 2, tilt = 0;
    if (drive && gl) {
      // GL: 캔버스는 돌리지 않고 아래로 길게(가운데 = 화면 70% 높이, 차 위치) 두고 지도 자체를 돌리고 기울인다
      cy = Math.round(h * VIEW_PIVOT);
      tilt = prefs.tilt ? GL_TILT : 0;
    } else if (drive) {
      cy = Math.round(h * VIEW_PIVOT);
      tilt = prefs.tilt ? VIEW_TILT : 0;
      // 기울였을 때 화면 맨 위에 보이는 지점까지의 거리 yC 와 그 지점에서 필요한 반폭 xC
      let yC = cy, xC = w / 2;
      if (tilt) {
        const t = toRad(tilt), den = VIEW_PERSP * Math.cos(t) - cy * Math.sin(t);
        if (den > VIEW_PERSP * 0.25) {
          yC = cy * VIEW_PERSP / den;
          xC = (w / 2) * (VIEW_PERSP + yC * Math.sin(t)) / VIEW_PERSP;
        } else tilt = 0; // 화면이 너무 길면 기울이지 않는다
      }
      cs = 2 * Math.ceil(Math.hypot(Math.max(xC, w / 2) + dx, Math.max(yC, h - cy)) + VIEW_MARGIN);
    }
    const key = (drive ? [w, h, cs, cx, cy, tilt].join() : w + 'x' + h) + (gl ? ':gl' : '');
    const wasDrive = view.drive;
    if (!force && drive === wasDrive && key === view.key) {
      if (drive) setViewRot();
      return false;
    }
    // 주행 화면 안에서 크기만 바뀌면 애니메이션 없이 (들어올 때는 돌아가며 기울어지게 둔다)
    const snap = drive && wasDrive;
    if (snap) host.classList.add('snap');
    Object.assign(view, { drive, key, cs, cx, cy, tilt });
    if (drive && gl) {
      host.style.setProperty('--gh', 2 * cy + 'px');
      host.style.setProperty('--gw', Math.round(2 * Math.max(cx, w - cx)) + 'px');   // 캔버스 가운데 = 차 (cx)
      if (!wasDrive) view.rot = turn(-state.heading);
      setViewRot();
    } else if (drive) {
      const s = host.style;
      s.setProperty('--cl', Math.round(cx - cs / 2) + 'px');
      s.setProperty('--ct', Math.round(cy - cs / 2) + 'px');
      s.setProperty('--cs', cs + 'px');
      s.setProperty('--tilt', tilt + 'deg');
      s.setProperty('--persp', VIEW_PERSP + 'px');
      if (!wasDrive) view.rot = turn(-state.heading); // 들어올 때는 반 바퀴 이내로만 돈다
      setViewRot();
    }
    host.classList.toggle('drive', drive);
    host.classList.toggle('gl', gl);
    if (gl && !drive) glAim(0, 0); // 평면 지도: 북쪽 위, 기울기 없음
    if (mapA && mapA.setInteract) { try { mapA.setInteract(!drive); } catch (e) { /* 다음 배치 때 다시 */ } }
    syncZoomGestures();
    let jumped = false;
    if (mapA && mapA.resize && w && h) {
      // 지도 라이브러리가 캔버스에 직접 넣은 크기는 지우고 CSS 크기를 따르게 한다
      const clear = () => { if (canvas) { canvas.style.width = ''; canvas.style.height = ''; } };
      clear();
      try { mapA.resize(drive ? (gl ? Math.round(2 * Math.max(cx, w - cx)) : cs) : w, drive ? (gl ? 2 * cy : cs) : h); } catch (e) { /* 다음 배치 때 다시 */ }
      clear();
      if (state.fix && !state.peek && (drive || wasDrive || state.following)) { // 앞길을 보는 중이면 보던 자리 그대로
        const p = mePos();
        mapA.center(p.lat, p.lng, true);
        jumped = true;
      }
    }
    if (snap) { void host.offsetWidth; host.classList.remove('snap'); }
    placeCredit();   // v173: 주행 화면 ↔ 평면 지도
    return jumped;
  }
  let layoutQueued = 0;
  function queueLayout() {
    if (layoutQueued) return;
    layoutQueued = requestAnimationFrame(() => { layoutQueued = 0; measureView(); layoutView(); });
  }

  // 주행 화면에서는 지도가 화면보다 커서 지도 자체의 로고·저작권 표시가 화면 밖으로 나가므로 따로 띄운다
  const attrib = document.createElement('div');
  attrib.className = 'attrib';
  $('#map').appendChild(attrib);
  function setSource(text, warn) {
    const b = $('#source');
    b.textContent = text;
    b.classList.toggle('warn', !!warn);
    b.hidden = !warn; // 정상(네이버 지도)일 때는 숨기고, 테스트 지도·오류일 때만 보인다
    updateAttrib();
  }
  // 주행 화면(지도를 돌린 화면)에서는 네이버 출처 표시가 화면 밖으로 밀리므로 같은 문구를 따로 띄운다
  // v173 (2026-11-20 운전자 '출처 빼라니까 악용한다고'): 설정의 자료별 출처 문단은 뺐다. 다만 OpenStreetMap 자료(터널·도로 모양)는
  // ODbL 이라 공개 화면에 출처가 있어야 하고, 공공데이터(공공누리)도 출처를 적는 게 원칙이라 지도 출처 표시 옆에 이름만 짧게 붙인다
  // (어떤 기능에 쓰는지는 적지 않는다). 네이버 출처 표시(약관)는 건드리지 않는다
  const OWN_CREDIT = '/© OpenStreetMap /공공데이터포털';
  const credit = document.createElement('div');
  credit.className = 'attrib-own';
  credit.textContent = OWN_CREDIT;
  credit.hidden = true;
  $('#map').appendChild(credit);
  function updateAttrib() {
    attrib.textContent = mapA === NaverAdapter ? '© NAVER Corp. /국토교통부' + (prefs.traffic ? ' /경찰청(UTIC)' : '') + ' ' + OWN_CREDIT
      : (mapA ? '© OpenStreetMap contributors /공공데이터포털' : '');
    placeCredit();
  }
  // 평면 지도(주행 화면이 아닐 때)에는 네이버 지도가 왼쪽 아래에 그리는 출처 표시 바로 오른쪽에 같은 글꼴·크기·색으로 둔다.
  // 주행 화면에서는 네이버 표시가 화면 밖이라 위 attrib 한 줄에 함께 들어 있다
  function placeCredit() {
    const m = $('#map');
    const nat = m && !view.drive && mapA === NaverAdapter ? m.querySelector('.map_copyright') : null;
    if (!nat || !nat.offsetWidth) { credit.hidden = true; return; }
    const mr = m.getBoundingClientRect(), nr = nat.getBoundingClientRect();
    let right = 0;
    for (const c of nat.querySelectorAll('*')) { const r = c.getBoundingClientRect(); if (r.width > 0 && r.height > 0 && r.bottom > nr.top) right = Math.max(right, r.right); }
    if (!right) right = nr.right;
    const cs = getComputedStyle(nat);
    credit.style.left = Math.round(right - mr.left + 3) + 'px';
    credit.style.bottom = Math.round(mr.bottom - nr.bottom) + 'px';
    credit.style.height = cs.height; credit.style.lineHeight = cs.lineHeight;
    credit.style.fontSize = cs.fontSize; credit.style.fontFamily = cs.fontFamily; credit.style.color = cs.color;
    credit.hidden = false;
  }

  let fallbackStarted = false;
  async function fallbackMap(reason) {
    if (reason) toast(reason, 'bad', 10000);
    if (fallbackStarted) return; // 인증 실패 콜백과 로드 실패가 겹쳐도 한 번만 전환
    fallbackStarted = true;
    try {
      await useMap(LeafletAdapter);
      // v182 (2026-11-20): v172 에서 키 칸을 없앴는데 띠가 예전 그대로 '설정에서 네이버 키 입력'이었다. 이제 누르면 다시 불러온다(주행 중이 아닐 때)
      setSource('네이버 지도를 불러오지 못했어요 · 누르면 다시 시도', true);
    } catch (e) {
      setSource('지도를 불러오지 못했어요 · 누르면 다시 시도', true);
    }
  }
  // 띠를 누르면 다시 불러온다. 길안내 중이거나 달리는 중에는 하지 않는다(새로고침하면 안내가 끊긴다)
  const pageCtl = { reload: () => location.reload() };   // 시험에서 바꿔 끼운다
  $('#source').addEventListener('click', () => {
    if ($('#source').hidden || !$('#source').classList.contains('warn')) return;
    if (nav.active || (state.speedKmh || 0) >= 5) { toast('달리는 중에는 다시 불러오지 않아요. 멈춘 뒤 눌러 주세요.', '', 3500); return; }
    pageCtl.reload();
  });

  // 네이버 지도 스크립트가 인증 실패 시 호출하는 전역 함수
  let naverFailed = false;
  window.navermap_authFailure = function () {
    if (naverFailed) return;
    naverFailed = true;
    report('warn', { msg: 'naver map auth failure' });
    fallbackMap('네이버 지도 인증에 실패해 기본 지도로 보여요 (이 주소 ' + location.origin + ' 에서는 네이버 지도를 쓸 수 없어요).');
  };

  // 길안내 서버에서 지도 키를 받는다. 통신이 잠깐 끊겨도 네이버 지도가 테스트 지도로 떨어지지 않게
  // 몇 번 다시 시도하고, 그래도 안 되면 마지막으로 받았던 키를 쓴다.
  async function fetchMapKey() {
    for (let i = 0; i < 3; i++) {
      try {
        const ctrl = new AbortController();
        const to = setTimeout(() => ctrl.abort(), 6000);
        const r = await fetch(proxyUrl() + '/config', { cache: 'no-store', signal: ctrl.signal });
        clearTimeout(to);
        if (r.ok) {
          const k = String((await r.json()).mapKeyId || '').trim();
          if (k) { store.set('keyCache', k); return k; }
          return store.get('keyCache') || '';
        }
      } catch (e) { /* 잠시 뒤 다시 */ }
      await new Promise((res) => setTimeout(res, 1500 * (i + 1)));
    }
    report('warn', { msg: 'map key fetch failed' + (store.get('keyCache') ? ' (using cached key)' : '') });
    return store.get('keyCache') || '';
  }

  // WebGL 을 쓸 수 있는지 (벡터 지도)
  function webglOk() {
    try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (e) { return false; }
  }
  // 지금 지도를 GL 로 만들지: 설정이 켜져 있고, GL 서브모듈이 와 있고, WebGL 이 되면
  let glBroken = false; // 이번 실행 중 WebGL 이 끊긴 적이 있으면 그림(래스터) 지도로
  function glWanted() {
    const N = window.naver && naver.maps;
    if (!prefs.gl || glBroken || !N || !N.jsContentLoaded || !webglOk()) return false;
    try { return typeof N.glEnabled === 'function' ? !!N.glEnabled() : N.glEnabled !== false; } catch (e) { return false; }
  }
  try { performance.setResourceTimingBufferSize(2000); } catch (e) { /* 지원 안 함 */ } // GL 스타일 주소를 찾을 때 쓴다

  async function bootMap() {
    // 길안내 서버에서 받는다 (v172: 설정의 키 칸은 없앴다)
    const key = await fetchMapKey();
    if (!key) { await fallbackMap(null); return; }
    try {
      // GL(벡터) 서브모듈도 같이 받는다. 실제로 GL 로 그릴지는 지도를 만들 때 정한다 (설정·WebGL 지원)
      const wantGl = webglOk();
      await loadScript('https://oapi.map.naver.com/openapi/v3/maps.js?ncpKeyId=' + encodeURIComponent(key) + (wantGl ? '&submodules=gl' : ''));
      if (!(window.naver && naver.maps && naver.maps.Map)) throw new Error('naver.maps missing');
      // 서브모듈은 maps.js 뒤에 따로 내려온다. 8초 안에 안 오면 래스터 지도로
      if (wantGl && !naver.maps.jsContentLoaded) {
        await new Promise((res) => {
          const prev = naver.maps.onJSContentLoaded;
          naver.maps.onJSContentLoaded = () => { try { if (prev) prev(); } catch (e) { /* 무시 */ } res(); };
          setTimeout(res, 8000);
        });
      }
      if (naverFailed) return;
      await useMap(NaverAdapter);
      setSource('네이버 지도', false);
    } catch (e) {
      if (!naverFailed) await fallbackMap('네이버 지도를 불러오지 못해 기본 지도로 보여요. 통신을 확인하고 위 띠를 눌러 다시 시도해 주세요.');
    }
  }

  // ---------- 길안내 서버 ----------
  async function api(path, query, body, timeoutMs) {
    const u = new URL(proxyUrl() + path);
    Object.keys(query || {}).forEach((k) => u.searchParams.set(k, query[k]));
    const ctrl = new AbortController();
    const to = setTimeout(() => ctrl.abort(), timeoutMs || 12000);
    try {
      const r = await fetch(u.toString(), body ? {
        method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' }, signal: ctrl.signal,
      } : { signal: ctrl.signal });
      let j = {};
      try { j = await r.json(); } catch (e) { /* 빈 응답 */ }
      if (!r.ok) {
        const err = new Error(j.message || j.error || ('HTTP ' + r.status));
        err.detail = j; err.status = r.status;
        throw err;
      }
      return j;
    } finally { clearTimeout(to); }
  }

  // ---------- 단속 카메라 ----------
  const cams = { rows: null, grid: null, date: '', loaded: false };
  const CELL = 0.01;
  // ---------- 과속방지턱 (전국 과속방지턱 표준데이터, data/bumps.json) ----------
  // 길안내 중이면 경로 10m 안의 방지턱을, 아니면 진행 방향 바로 앞(120m, 좌우 8m)의 방지턱을 200m 앞부터 알린다.
  // 지도에는 길안내 중 앞쪽 1.5km 안, 아니면 앞쪽 300m 안의 방지턱을 작은 삼각 표지로
  const bumps = { loaded: false, n: 0, lat: null, lng: null, flag: null, road: null, names: [''], grid: new Map(), date: '' };
  const bumpState = { next: null, markerAt: null, markerKey: '' };
  const BUMP_ALERT = 200, BUMP_ROUTE_M = 10;
  async function loadBumps() {
    try {
      const r = await fetch('data/bumps.json?v=' + APP_VERSION);
      if (!r.ok) return;
      const j = await r.json(), n = j.count, sc = j.scale || 1e5, d = j.d, v2 = (j.v || 1) >= 2;
      // v2: 셋째 값 = 도로 이름 번호 x 2 + 연속형 (tools/build_bumps.py)
      const lat = new Float64Array(n), lng = new Float64Array(n), flag = new Uint8Array(n), road = new Int32Array(n);
      let a = 0, b = 0;
      for (let k = 0; k < n; k++) {
        a += d[3 * k]; b += d[3 * k + 1];
        lat[k] = a / sc; lng[k] = b / sc;
        const x = d[3 * k + 2];
        flag[k] = v2 ? x & 1 : x; road[k] = v2 ? x >> 1 : 0;
        const key = Math.floor(lat[k] * 100) + ':' + Math.floor(lng[k] * 100);
        let cell = bumps.grid.get(key);
        if (!cell) bumps.grid.set(key, cell = []);
        cell.push(k);
      }
      Object.assign(bumps, { n, lat, lng, flag, road, names: (v2 && j.names) || [''], date: j.date || '', loaded: true });
    } catch (e) { /* 방지턱 데이터가 없어도 나머지는 그대로 */ }
  }
  function bumpsNear(la, ln, r) {
    const out = [], cy = Math.floor(la * 100), cx = Math.floor(ln * 100);
    const sy = Math.ceil(r / 1100), sx = Math.ceil(r / 880);
    for (let y = cy - sy; y <= cy + sy; y++) for (let x = cx - sx; x <= cx + sx; x++) {
      const cell = bumps.grid.get(y + ':' + x);
      if (!cell) continue;
      for (const k of cell) {
        const d = haversine({ lat: la, lng: ln }, { lat: bumps.lat[k], lng: bumps.lng[k] });
        if (d <= r) out.push({ k, d });
      }
    }
    return out;
  }
  // 길안내 경로 위 방지턱 (경로 거리순). 카메라처럼 앞쪽 4km 까지만 찾아 두고 달리면서 늘린다
  // ---------- 일반도로 자료(과속방지턱·주의 표지)가 '내가 달리는 그 도로' 것인지 (2026-11-14 다시 설계) ----------
  // 거리만 보면 옆 골목·교차로의 가로 도로·고가(고속도로) 밑 도로의 자료가 섞인다. 사용자: '근처'가 아니라 '내 길'의 데이터인지를 봐야 한다.
  // 실제 경로 점검(하남·송파·판교 경로 40여 개): 경로선 10m 안의 방지턱 189개 중 도로 이름이 같은 것 43, 다른 것 146
  // (덕풍공원로 경로의 덕풍북로·덕풍북로71번길 골목, 수도권제1순환고속도로 밑 거마로7길·오금로57길은 경로선 0.1m 에도 있었다).
  //   1) 고속도로 구간(안내상 진입~출구, 또는 구간 이름이 고속도로)에서는 일반도로 자료를 쓰지 않는다 (지자체 자료라 고속도로 위에는 없다)
  //   2) 자료의 도로 이름이 그 지점 앞뒤의 경로 도로 이름(길찾기 구간 이름 + 앞뒤 40m 안 안내 문구의 도로 이름) 중 하나와 같으면 내 길,
  //      다 다르면 아님. 'OO로12번길'은 'OO로'와 다른 길
  //   3) 경로 쪽 이름을 모르면, 그 지점까지 다음 안내가 없을 때(지금 도로가 이어질 때) 지금 달리는 도로 이름(역지오코딩)과 비교
  //   4) 그래도 모르면 거리로 (곧은 길 10m, 모퉁이 근처 5m)
  const streetKey = (s) => String(s || '').replace(/\s+/g, '');
  function sameStreet(a, b) {
    const x = streetKey(a), y = streetKey(b);
    if (!x || !y) return false;
    if (x === y) return true;
    if (/\d+(번)?길$/.test(x) || /\d+(번)?길$/.test(y)) return false;
    return x.indexOf(y) >= 0 || y.indexOf(x) >= 0;
  }
  const STREET = /^[가-힣][가-힣0-9]*(?:대로|로|길)(?:\d+(?:번)?길)?$/;
  const NOT_STREET = /(교차로|사거리|삼거리|오거리|으로)$/;
  // 경로 at(m) 지점 앞뒤의 도로 이름들
  function routeNamesAt(at) {
    const names = [], last = nav.cum.length - 1;
    for (const s of (nav.route && nav.route.sections) || []) {
      const a = nav.cum[Math.min(s.i, last)], b = nav.cum[Math.min(s.i + Math.max(1, s.n) - 1, last)];
      if (s.name && b >= at - 30 && a <= at + 30) names.push(s.name);
    }
    for (const g of nav.guides || []) {
      if (Math.abs(nav.cum[Math.min(g.i, last)] - at) > 40) continue;
      // 안내 문구의 '…' 안 이름과 'X에서'의 X 중 도로 이름 꼴인 것 ("'덕풍공원로99번길' 방면으로 좌회전")
      const t = String(g.s || '');
      const parts = (t.match(/'[^']*'/g) || []).join(',').replace(/'/g, '').split(/[,\s]+/);
      const m = t.match(/^\s*(\S+?)에서/);
      if (m) parts.push(m[1]);
      for (const x of parts) if (STREET.test(x) && !NOT_STREET.test(x)) names.push(x);
    }
    return names;
  }
  const onHighwayRoute = (at) => onHighwayAt(at) || routeNamesAt(at).some((x) => /고속도로|고속국도/.test(x));
  // 'no' 내 길 아님 · 'yes' 이름까지 같은 내 길 · 'maybe' 이름으로는 모름
  function localOnRoute(at, pn) {
    if (onHighwayRoute(at)) return 'no';
    if (!specificRoad(pn)) return 'maybe';
    const rn = routeNamesAt(at).filter(specificRoad);
    if (!rn.length) return 'maybe';
    return rn.some((x) => sameStreet(x, pn)) ? 'yes' : 'no';
  }
  // 이름으로 모르는(maybe) 자료를 알릴 때: 그 지점 전에 다음 안내가 없으면 지금 달리는 도로 이름과 같아야 한다
  function liveRoadSays(at, pn) {
    if (!specificRoad(road.name) || !specificRoad(pn)) return true;
    const ng = nav.next && nav.cum ? nav.cum[Math.min(nav.next.i, nav.cum.length - 1)] : Infinity;
    if (ng < at) return true;
    return sameStreet(road.name, pn);
  }
  // 길안내 없이 달릴 때: 지금 도로 이름과 자료의 도로 이름이 둘 다 구체적인데 다르면 아님
  const freeRoadOk = (pn) => !(specificRoad(road.name) && specificRoad(pn) && !sameStreet(road.name, pn));
  const bumpRoad = (k) => (bumps.road ? bumps.names[bumps.road[k]] : '') || '';
  // 경로 위 s(m) 지점의 좌표, 그 지점 앞뒤 30m 사이 진행 방향이 몇 도 꺾이는지
  function routePointAt(s) {
    const P = nav.pts, C = nav.cum;
    let lo = 0, hi = C.length - 1;
    s = Math.max(0, Math.min(s, C[hi]));
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (C[m] <= s) lo = m; else hi = m; }
    const L = C[hi] - C[lo], k = L > 0 ? (s - C[lo]) / L : 0;
    return { lat: P[lo].lat + (P[hi].lat - P[lo].lat) * k, lng: P[lo].lng + (P[hi].lng - P[lo].lng) * k };
  }
  function routeTurnAt(s) {
    const a = routePointAt(s - 30), b = routePointAt(s), c = routePointAt(s + 30);
    if (haversine(a, b) < 5 || haversine(b, c) < 5) return 0;   // 경로 처음·끝
    return angleDiff(bearing(a, b), bearing(b, c));
  }
  function ensureRouteBumps() {
    if (!bumps.loaded || !nav.pts || nav.pts.length < 2) return false;
    if (!nav.routeBumps) { nav.routeBumps = []; nav.bumpSeen = new Set(); nav.bumpUpto = 0; }
    const pts = nav.pts, want = nav.along + 4000;
    let i = nav.bumpUpto, added = false;
    for (; i < pts.length - 1 && nav.cum[i] < want; i++) {
      const a = pts[i], b = pts[i + 1], half = (nav.cum[i + 1] - nav.cum[i]) / 2;
      for (const it of bumpsNear((a.lat + b.lat) / 2, (a.lng + b.lng) / 2, half + 15)) {
        if (nav.bumpSeen.has(it.k)) continue;
        const pr = projectSeg({ lat: bumps.lat[it.k], lng: bumps.lng[it.k] }, a, b);
        if (pr.dist > BUMP_ROUTE_M + 2) continue;
        const at = nav.cum[i] + pr.t * (nav.cum[i + 1] - nav.cum[i]);
        // 내 길의 방지턱인지 (위 '일반도로 자료'). 이름이 같은 내 길이면 12m 까지(넓은 길), 이름으로 모르면 10m 까지,
        // 그리고 경로가 꺾이는 곳(앞뒤 30m 사이 진행 방향이 30° 넘게 바뀜)에서는 5m 까지 (2026-11-14 하남 덕풍동: 모퉁이 옆 골목 8.8m)
        const st = localOnRoute(at, bumpRoad(it.k));
        if (st === 'no') continue;
        if (st === 'maybe' && (pr.dist > BUMP_ROUTE_M || (pr.dist > 5 && routeTurnAt(at) > 30))) continue;
        nav.bumpSeen.add(it.k);
        nav.routeBumps.push({ k: it.k, at, st });
        added = true;
      }
    }
    nav.bumpUpto = i;
    if (added) nav.routeBumps.sort((x, y) => x.at - y.at);
    return true;
  }
  function evalBumps(f) {
    let next = null, markers = [];
    if (bumps.loaded && prefs.bumps) {
      if (nav.active && nav.pts && ensureRouteBumps()) {
        const ahead = nav.routeBumps.filter((b) => b.at > nav.along - 8 && b.at < nav.along + 1500 && (b.st !== 'maybe' || liveRoadSays(b.at, bumpRoad(b.k))));
        const first = ahead[0];
        if (first && first.at - nav.along <= BUMP_ALERT) {
          // 첫 방지턱부터 100m 안에 더 있으면 연속
          const series = ahead.filter((b) => b.at - first.at <= 100).length;
          next = { k: first.k, d: Math.max(0, first.at - nav.along), cont: series > 1 || bumps.flag[first.k] === 1 };
        }
        markers = ahead;
      } else if (state.heading !== null && state.speedKmh >= 8) {
        for (const it of bumpsNear(f.lat, f.lng, 300)) {
          const p = { lat: bumps.lat[it.k], lng: bumps.lng[it.k] };
          const diff = angleDiff(bearing(f, p), state.heading);
          if (it.d < 6 || diff > 20 || it.d * Math.sin(toRad(diff)) > 8 || !freeRoadOk(bumpRoad(it.k))) continue;
          markers.push(it);
          if (it.d <= 120 && (!next || it.d < next.d)) next = { k: it.k, d: it.d, cont: bumps.flag[it.k] === 1 };
        }
      }
    }
    bumpState.next = next;
    renderBump();
    // 지도 표시는 50m 움직일 때마다 (또는 목록이 바뀔 때) 다시 고른다
    if (mapA && mapA.setBumps) {
      const key = markers.map((x) => x.k).join(',');
      const moved = !bumpState.markerAt || haversine(bumpState.markerAt, f) > 50;
      if (key !== bumpState.markerKey && (moved || !markers.length)) {
        bumpState.markerAt = { lat: f.lat, lng: f.lng };
        bumpState.markerKey = key;
        mapA.setBumps(markers.slice(0, 60).map((x) => ({ k: x.k, lat: bumps.lat[x.k], lng: bumps.lng[x.k] })));
      }
    }
  }
  function renderBump() {
    const el = $('#bumpCard'), b = bumpState.next;
    el.hidden = !b;
    if (!b) return;
    $('#bumpLabel').textContent = b.cont ? '연속 과속방지턱' : '과속방지턱';
    $('#bumpDist').textContent = fmtDist(b.d);
    el._d = b.d;
    orderAlerts();
  }
  // ---------- 고속도로 휴게소 (한국도로공사 휴게소 위치정보 202곳, data/rest.json · tools/build_rest.py, 2026-11-14 요청) ----------
  // 길안내 경로가 고속도로를 지날 때 그 옆 400m 안의 휴게소 중 내 진행 방향 쪽 것만 고른다: 우측 통행이라 경로 오른쪽
  // (이름에 방향이 없거나 '양방향'이면 양쪽에서 들를 수 있는 휴게소). 다음 휴게소가 30km 안이면 이름·거리와 그다음 휴게소를
  // 칸에 보여 주고, 지도에는 앞 20km 안의 휴게소를 작은 표지로
  const rest = { loaded: false, items: [] };
  const REST_NEAR = 400, REST_SHOW = 30000, REST_MAP = 20000;
  async function loadRest() {
    try {
      const r = await fetch('data/rest.json?v=' + APP_VERSION);
      if (!r.ok) return;
      setRestData(await r.json());
    } catch (e) { /* 데이터가 없어도 나머지는 그대로 */ }
  }
  function setRestData(j) {
    const ent = (j && j.entries) || [], blk = (j && j.blocks) || [];
    rest.items = ((j && j.items) || []).map((x, k) => ({ lat: x[0], lng: x[1], name: x[2], dir: x[3] || '', route: x[4] || '', ent: ent[k] || [], blk: blk[k] || [] }));
    rest.loaded = true;
    nav.routeRest = null;
  }
  function ensureRouteRest() {
    if (!rest.loaded || !nav.pts || nav.pts.length < 2) return [];
    if (nav.routeRest && nav.routeRestFor === nav.route) return nav.routeRest;
    const pts = nav.pts, cum = nav.cum;
    let s0 = 90, w0 = 180, n0 = -90, e0 = -180;
    for (const q of pts) { if (q.lat < s0) s0 = q.lat; if (q.lat > n0) n0 = q.lat; if (q.lng < w0) w0 = q.lng; if (q.lng > e0) e0 = q.lng; }
    const pad = 0.006, out = [];
    for (const r of rest.items) {
      if (r.lat < s0 - pad || r.lat > n0 + pad || r.lng < w0 - pad || r.lng > e0 + pad) continue;
      let best = null;
      for (let i = 0; i < pts.length - 1; i++) {
        const pr = projectSeg(r, pts[i], pts[i + 1]);
        if (!best || pr.dist < best.dist) best = { dist: pr.dist, i, t: pr.t };
      }
      if (!best || best.dist > REST_NEAR) continue;
      const both = !r.dir || /양방향/.test(r.dir);
      // 경로 왼쪽 = 반대 방향 휴게소. v349: 진입로 갈림점(OSM)을 알면 그것으로만 가른다 — 함안휴게소처럼 양쪽 방향이 한쪽 건물로
      //   들어가는 곳은 한쪽 방향에서는 늘 왼쪽이라 들어갈 수 있는데도 빠졌다 (전국 휴게소 둘레 길 맞춰 보기)
      const left = !both && sideOfSeg(r, pts[best.i], pts[best.i + 1], best.dist) < 0;
      if (left && !r.ent.length) continue;
      const mid = cum[best.i] + best.t * (cum[best.i + 1] - cum[best.i]);
      if (!(onHighwayAt(mid) || /고속도로|고속국도/.test(routeRoadAt(best.i)))) continue; // 옆 일반도로를 지날 때는 아님
      // v133 (2026-11-16 사용자: 네이버 3km 일 때 우리 3.1~3.2km, '200m 정도 차이'): 휴게소 좌표는 건물·주차장 가운데라
      // 경로에 내리면 진입로가 갈라지는 곳보다 수백 m 뒤다(죽전휴게소 245m). 네이버처럼 본선에서 진입로가 갈라지는 점(OSM, tools/osm_rest.py)
      // 까지 잰다: 경로 15m 안·본선 진행 방향 40° 안·휴게소 가운데보다 1.5km 안 앞의 갈림점. 없으면 예전처럼 가운데
      // v135 (2026-11-16 주행 중 '이거 딱 봐도 우리 쉼터 아니지 않아??' — 서울하이패스센터쉼터는 하행 본선에서만 들어간다):
      // 갈림점이 모두 반대 방향 본선(경로 옆 120m 안, 진행 방향이 140° 넘게 다름)에 있으면 우리 방향에서는 못 들어가는 휴게소로 뺀다.
      // 이름에 '양방향'이 있으면 믿고 두고, 갈림점을 모르면(OSM 에 없음) 예전처럼 둔다 (v349 부터는 아래처럼 갈림점을 지나야만 둔다)
      let at = mid, hit = false;
      for (const e of r.ent) {
        if (e[2] < 0 && left) continue;   // 방향 모르는 갈림점(OSM)은 반대 방향 본선에서도 맞아 버린다 — 휴게소가 왼쪽이면 쓰지 않는다 (고성공룡나라·오창·청주휴게소)
        const p = { lat: e[0], lng: e[1] };
        for (let i = 0; i < pts.length - 1; i++) {
          if (cum[i + 1] < mid - 2000 || cum[i] > mid + 2000) continue;   // 반대 방향 갈림점은 휴게소 가운데보다 우리 쪽에서 보면 뒤에 있다
          const pr = projectSeg(p, pts[i], pts[i + 1]);
          if (pr.dist > 25 || cum[i] > mid + 600) continue;
          if (e[2] >= 0 && angleDiff(e[2], bearing(pts[i], pts[i + 1])) > 40) continue;
          const ea = cum[i] + pr.t * (cum[i + 1] - cum[i]);
          // v349: 진입로가 휴게소 가운데보다 뒤(덕유산·마장·신풍휴게소는 50~450m)여도 같은 휴게소의 진입로다 — 그 갈림점까지 잰다
          if (ea <= mid + 600 && ea >= mid - 1500) { hit = true; at = ea; }
        }
        if (hit) break;
      }
      // v349: 진입로 갈림점을 알면 경로가 그 갈림점을 같은 방향으로 지나야(hit) 들어갈 수 있다. 예전에는 반대 방향 본선에서만
      //   빼고 나머지(unk: IC 둘레 일반도로·연결로 등)는 두어, 휴게소 옆 IC 로 나가는 경로에도 휴게소가 떴다
      if (r.ent.length && !hit) continue;
      // v349 (2026-12-13 운전자 '내가 가는 방향에서는 휴게소를 갈 수 없는 상황도 있는데 그게 헷갈리네, 자꾸 나오니까'):
      //   중부 → 하남분기점 → 서울외곽 판교 방향은 분기점 연결로가 서하남행복드림쉼터 진입로보다 뒤에서 합쳐져 못 들어가는데,
      //   경로가 갈림점 20m 옆을 같은 방향으로 지나 '다음 휴게소'로 떴다. 그런 연결로 위 점(blocks, tools/osm_rest_block.py)을
      //   경로가 같은 방향으로 지나 휴게소 옆에 닿으면 뺀다
      if (r.blk.length && restBlocked(r.blk, pts, cum, mid)) continue;
      out.push({ name: r.name, dir: r.dir, at, mid, lat: r.lat, lng: r.lng });
    }
    out.sort((x, y) => x.at - y.at);
    // 같은 자리에 두 이름으로 올라 있는 곳(예: '기흥복합휴게소'와 '기흥휴게소(부산)')은 하나로: 방향이 적힌 쪽을 남긴다
    const merged = [];
    for (const r of out) {
      const prev = merged[merged.length - 1];
      const real = (x) => !!x.dir && x.dir !== '한쪽'; // '한쪽'은 이름에 방향이 없어 짝으로 미루어 본 것
      if (prev && r.at - prev.at < 600) { if (!real(prev) && real(r)) merged[merged.length - 1] = r; continue; }
      merged.push(r);
    }
    nav.routeRest = merged; nav.routeRestFor = nav.route;
    return merged;
  }
  // 경로가 막힘 점(휴게소 진입로 뒤에서 본선에 합쳐지는 길이나 진입로 앞에서 갈라져 나가는 길 위, 본선에서 30m 넘게 떨어진 점)을
  //   같은 방향으로 지나는가 (휴게소 옆 mid 앞 3km ~ 뒤 1.5km)
  function restBlocked(blk, pts, cum, mid) {
    for (const b of blk) {
      const p = { lat: b[0], lng: b[1] };
      for (let i = 0; i < pts.length - 1; i++) {
        if (cum[i + 1] < mid - 3000 || cum[i] > mid + 1500) continue;   // 나가는 길(IC)의 막힘 점은 휴게소 옆을 지난 뒤일 수 있다
        const pr = projectSeg(p, pts[i], pts[i + 1]);
        if (pr.dist > 12) continue;
        if (angleDiff(b[2], bearing(pts[i], pts[i + 1])) > 35) continue;
        return true;
      }
    }
    return false;
  }
  const restState = { key: '', next: null };
  const CHIP_HOLD_MS = 10000;   // v269: 칩·휴게소 보이기를 바꾼 뒤 그대로 두는 시간 (깜빡임 막기)
  const REST_HW_LEAD = 2000;
  function restRoadNear() {
    if (highwaySpans().some(([a, b]) => nav.along >= a - REST_HW_LEAD && nav.along <= b)) return true;
    return /고속도로|고속국도/.test(routeRoadAt(nav.seg || 0));   // 진입 안내 없이 구간 이름만 고속도로인 경로
  }
  // v133 (2026-11-16 주행 중 사용자: '파란색 배경으로 밑에 있다가 키로미터에 따라서 이렇게 네이버처럼 위로 올려 줘야'):
  // 다음 휴게소가 이 안이면 맨 위 안내 줄을 휴게소로 (네이버 지도는 3km 에서 위 큰 칸이 휴게소, 그 밑 작은 칸이 휴게소 다음 안내)
  const REST_TOP = 3000;
  // 휴게소 표지 (v135, 2026-11-16 사용자 '휴게소 아이콘도 하나 만들어 줘'): 흰 둥근 타일 + 굵은 파란 포크·나이프 (파란 줄·파란 안내 칸에서 또렷하게,
  // 흰 바탕에서도 보이게 얇은 파란 테두리). 밑 파란 줄(index.html #restCard)과 같은 그림
  const REST_SIGN = '<svg viewBox="0 0 48 48" class="rest-sign" aria-hidden="true"><rect x="3" y="3" width="42" height="42" rx="10" fill="#fff" stroke="#1d4fb8" stroke-width="2"/><path d="M14.5 8.5v9c0 2 1.5 3.4 3.3 3.8v16.2c0 1.3.9 2.2 1.9 2.2s1.9-.9 1.9-2.2V21.3c1.8-.4 3.3-1.8 3.3-3.8v-9M17.8 8.5v7M21.4 8.5v7" fill="none" stroke="#1d4fb8" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M34 8.5c-3.4 1.6-5.3 5.8-5.3 11 0 2.6 1.1 4.2 3.1 4.8v13.2c0 1.3.9 2.2 1.9 2.2s1.9-.9 1.9-2.2V8.5z" fill="#1d4fb8" stroke="none"/></svg>';
  function renderRest() {
    const el = $('#restCard');
    const list = nav.active && prefs.rest ? ensureRouteRest() : [];
    const ahead = list.filter((r) => r.at > nav.along + 30);
    const next = ahead[0];
    // v140 (2026-11-16 잠실→기흥역, 석촌호수사거리에서 '서울하이패스센터쉼터 19km' 파란 줄 — 네이버는 시내에서는 휴게소를 띄우지 않는다):
    // 고속도로 위이거나 고속도로 진입이 REST_HW_LEAD 안으로 다가왔을 때만 보여 준다 (지도 표지는 그대로)
    let show = !!next && next.at - nav.along <= REST_SHOW && restRoadNear();
    // v269 (운전자 '오른쪽 휴게소가 되게 깜빡깜빡'): 고속도로 위인지(구간 이름·진입 안내 자리)가 GPS 흔들림에 잠깐 바뀌어도 같은 휴게소는 10초 더 보인다
    const nowT = state.fix ? state.fix.t : Date.now();
    if (show) { restState.shownName = next.name; restState.shownT = nowT; }
    else if (next && restState.shownName === next.name && nowT - (restState.shownT || 0) < CHIP_HOLD_MS && next.at - nav.along <= REST_SHOW) show = true;
    el.hidden = !show;
    restState.next = show ? { name: next.name.replace(/쉼터휴게소$/, '쉼터'), d: next.at - nav.along } : null;   // 가까우면 안내 줄로 (renderNavPanel)
    if (show) {
      $('#restName').textContent = next.name.replace(/쉼터휴게소$/, '쉼터');   // '서울하이패스센터쉼터휴게소' → '…쉼터'
      $('#restDist').textContent = fmtDist(next.at - nav.along);
      const n2 = ahead[1];
      const nx = $('#restNext');
      if (n2 && n2.at - nav.along <= 100000) {
        const nm = document.createElement('span'), d = document.createElement('b');
        nm.textContent = '다음 ' + n2.name.replace(/(쉼터)?휴게소$/, '$1'); d.textContent = fmtDist(n2.at - nav.along);
        nx.replaceChildren(nm, ' ', d);   // 이름이 길면 이름만 줄이고 거리는 늘 보이게
      } else nx.replaceChildren();
    }
    if (!nav.active) { evalFreeRest(state.fix); return; }   // v303: 목적지 없이 달릴 때는 아래 freeRest 가 지도 표지도 맡는다
    if (mapA && mapA.setRests) {
      const marks = ahead.filter((r) => r.at - nav.along <= REST_MAP);
      const key = marks.map((r) => r.name + r.at).join('|');
      if (key !== restState.key) { restState.key = key; mapA.setRests(marks); }
    }
  }
  // v303 (2026-11-30 운전자 '목적지를 찍지 않고 일반 주행하고 있을때 가는 곳이 고속도로면 휴게소 정도는 보여줘도 좋을 거 같고'):
  //   경로가 없으니 앞으로 갈 길은 OSM 고속도로 본선으로 본다 — data/rest_ahead.json (tools/osm_rest_ahead.py): 휴게소 진입로 갈림점에서
  //   본선 진행 방향을 거슬러 32km 까지 따라간 길을 줄(chain)로 나누고, 줄 끝에서 닿는 진입로와 그 거리를 적어 두었다.
  //   내 차가 어느 줄 위(20m 안, 진행 방향 35° 안, 시속 30km 넘게)면 '줄에서 남은 길이 + 줄 끝 → 진입로'가 휴게소까지 도로 거리
  //   (진행 방향 길만 담아 반대편 휴게소는 처음부터 없다). 30km 안이면 길안내 때와 같은 파란 줄(이름·거리·그다음 휴게소), 지도에는 20km 안의 것
  const freeRest = { p: null, chains: null, cur: null, shown: null, runOdo: null, miss: 0, ok: false };
  function loadRestAhead() {
    if (freeRest.p) return freeRest.p;
    freeRest.p = fetch('data/rest_ahead.json?v=' + APP_VERSION).then((r) => (r.ok ? r.json() : null)).then((j) => { setRestAhead(j); return freeRest.chains; })
      .catch(() => { freeRest.p = null; return null; });
    return freeRest.p;
  }
  function setRestAhead(j) {
    if (!j || !Array.isArray(j.chains)) { freeRest.chains = null; return; }
    freeRest.chains = j.chains.map(([enc, len, ents, m]) => {
      const pts = [], cum = [0];
      let la = 0, lo = 0, s0 = 90, n0 = -90, w0 = 180, e0 = -180;
      for (let k = 0; k + 1 < enc.length; k += 2) {
        la += enc[k]; lo += enc[k + 1];
        const p = { lat: la / 1e5, lng: lo / 1e5 };
        if (pts.length) cum.push(cum[cum.length - 1] + haversine(pts[pts.length - 1], p));
        pts.push(p);
        if (p.lat < s0) s0 = p.lat; if (p.lat > n0) n0 = p.lat; if (p.lng < w0) w0 = p.lng; if (p.lng > e0) e0 = p.lng;
      }
      return { pts, cum, len: cum[cum.length - 1], ents, m: m !== 0, box: [s0 - 0.0004, n0 + 0.0004, w0 - 0.0005, e0 + 0.0005] };
    });
  }
  function chainPointAt(c, s) {
    let i = 0;
    while (i < c.pts.length - 2 && c.cum[i + 1] < s) i++;
    const L = c.cum[i + 1] - c.cum[i], r = L > 0 ? Math.max(0, Math.min(1, (s - c.cum[i]) / L)) : 0;
    return { lat: c.pts[i].lat + (c.pts[i + 1].lat - c.pts[i].lat) * r, lng: c.pts[i].lng + (c.pts[i + 1].lng - c.pts[i].lng) * r };
  }
  // 내 차가 올라 있는 본선 줄과 그 줄에서의 위치 (없으면 null)
  function freeRestChain(p, hdg) {
    let best = null;
    for (const c of freeRest.chains || []) {
      const b = c.box;
      if (p.lat < b[0] || p.lat > b[1] || p.lng < b[2] || p.lng > b[3]) continue;
      for (let i = 0; i + 1 < c.pts.length; i++) {
        const pr = projectSeg(p, c.pts[i], c.pts[i + 1]);
        if (pr.dist > 20) continue;
        const ad = angleDiff(hdg, bearing(c.pts[i], c.pts[i + 1]));
        if (ad > 35) continue;
        const sc = pr.dist + ad * 0.3;
        if (!best || sc < best.sc) best = { sc, c, s: c.cum[i] + pr.t * (c.cum[i + 1] - c.cum[i]) };
      }
    }
    return best;
  }
  function evalFreeRest(f) {
    const el = $('#freeRest');
    if (!el) return;
    let list = [];
    const on = !nav.active && prefs.rest && !!f && rest.loaded;
    if (on && !freeRest.chains && (/고속도로|고속국도/.test(road.name || '') || state.speedKmh >= 60)) loadRestAhead();   // 시내에서는 받지 않는다 (118KB)
    const nowT = f ? f.t : Date.now();
    if (on && freeRest.chains && state.speedKmh >= 30 && state.heading != null) {
      const hit = freeRestChain(f, state.heading);
      // 본선 줄이 고속도로(motorway)가 아니면(한 방향 국도 등) 지금 도로 이름이 고속도로일 때만
      if (hit && (hit.c.m || /고속도로|고속국도/.test(road.name || ''))) {
        const left = hit.c.len - hit.s;
        freeRest.cur = { c: hit.c, s: hit.s, odo: state.odo, t: nowT };
        list = hit.c.ents.map(([k, d]) => ({ k, d: d + left }));
        // IC 연결로가 본선 옆을 잠깐 나란히 지나도 본선으로 보지 않게: 본선 줄 위를 400m 넘게 이어 달려야 보인다 (네 번 넘게 이어 놓치면 처음부터)
        if (freeRest.runOdo == null) freeRest.runOdo = state.odo;
        freeRest.miss = 0;
        if (state.odo - freeRest.runOdo >= 400) freeRest.ok = true;
      } else if (++freeRest.miss > 3) freeRest.runOdo = null;
    }
    // GPS 가 잠깐 줄에서 벗어나도(분기점·터널) 10초는, 막혀서 천천히(시속 30km 아래) 가는 동안은 그 줄 위(40m 안)에 있는 한
    //   지난 위치에서 달린 만큼 빼서 그대로
    if (!list.length && on && freeRest.cur) {
      const c = freeRest.cur, run = state.odo - c.odo, s = c.s + run;
      const slowOn = state.speedKmh < 30 && s <= c.c.len && haversine(f, chainPointAt(c.c, s)) <= 40;
      if (nowT - c.t < CHIP_HOLD_MS || slowOn) list = c.c.ents.map(([k, d]) => ({ k, d: d + (c.c.len - s) }));
      else { freeRest.cur = null; freeRest.ok = false; freeRest.runOdo = null; }
    }
    if (!on) { freeRest.cur = null; freeRest.ok = false; freeRest.runOdo = null; }
    if (!freeRest.ok) list = [];
    const items = [];
    for (const x of list.filter((x) => x.d > 30).sort((a, b) => a.d - b.d)) {
      const r = rest.items[x.k];
      if (!r) continue;
      const prev = items[items.length - 1];
      if (prev && (prev.name === r.name || x.d - prev.d < 600)) continue;   // 같은 휴게소(양쪽 진입로·두 이름)는 하나로
      items.push({ name: r.name.replace(/쉼터휴게소$/, '쉼터'), d: x.d, lat: r.lat, lng: r.lng, at: x.d });
    }
    const next = items[0], show = !!next && next.d <= REST_SHOW;
    el.hidden = !show;
    freeRest.shown = show ? next : null;
    if (show) {
      el.querySelector('.fr-name').textContent = next.name;
      el.querySelector('.fr-dist').textContent = fmtDist(next.d);
      const nx = el.querySelector('small'), n2 = items[1];
      if (n2) {
        const nm = document.createElement('span'), d = document.createElement('b');
        nm.textContent = '다음 ' + n2.name.replace(/(쉼터)?휴게소$/, '$1'); d.textContent = fmtDist(n2.d);
        nx.replaceChildren(nm, ' ', d);
      } else nx.replaceChildren();
    }
    if (mapA && mapA.setRests && !nav.active) {
      const marks = show ? items.filter((r) => r.d <= REST_MAP) : [];
      const key = 'free|' + marks.map((r) => r.name).join('|');
      if (key !== restState.key) { restState.key = key; mapA.setRests(marks); }
    }
  }
  // ---------- 주정차 단속 카메라 (단속구분 4, data/parking.json · tools/build_parking.py, 2026-11-14 요청) ----------
  // 도심에는 아주 많아서 지나갈 때는 알리지 않고, 내 진행 방향 앞쪽에 있는 것만 본다 (2026-11-14 두 번째 요청).
  //   앞쪽: 길안내 중 경로 위면 경로에서 20m 안이고 경로상 앞, 아니면 진행 방향 ±35° 안이고 옆으로 15m 안.
  //   천천히(시속 30km 아래) 갈 때 앞 100m 안이면 '주정차 단속' 칸을 띄운다 (차를 세우려는 곳이 단속 구역인지). 소리 없음.
  //   10m 넘게 지나치거나 시속 40km 를 넘으면 내린다. 지도에는 시속 45km 아래일 때 앞 300m 안의 것만 작은 주정차 금지 표지로
  const parking = { loaded: false, n: 0, lat: null, lng: null, grid: new Map(), date: '' };
  const parkState = { near: null, markerAt: null, markerKey: '', h: null };
  const PARK_SHOW = 100, PARK_KEEP = 120, PARK_SLOW = 30, PARK_FAST = 40, PARK_MAP_KMH = 45, PARK_MAP_AHEAD = 300;
  // 2026-11-14 요청: 주정차 단속은 차를 세울 목적지 근처에서 필요한 자세한 정보. 길안내 중에는 가는 길 내내 띄우지 않고
  // 목적지까지 700m 안에 들어와서야 보여 준다(카드는 그대로 천천히 갈 때 앞쪽 것, 지도에는 앞쪽 것 + 목적지 둘레 250m 안의 것)
  const PARK_DEST_NEAR = 700, PARK_DEST_R = 250;
  async function loadParking() {
    try {
      const r = await fetch('data/parking.json?v=' + APP_VERSION);
      if (!r.ok) return;
      setParkingData(await r.json());
    } catch (e) { /* 데이터가 없어도 나머지는 그대로 */ }
  }
  function setParkingData(j) {
    const n = j.count, sc = j.scale || 1e5, d = j.d;
    const lat = new Float64Array(n), lng = new Float64Array(n), grid = new Map();
    let a = 0, b = 0;
    for (let k = 0; k < n; k++) {
      a += d[2 * k]; b += d[2 * k + 1];
      lat[k] = a / sc; lng[k] = b / sc;
      const key = Math.floor(lat[k] * 100) + ':' + Math.floor(lng[k] * 100);
      let cell = grid.get(key);
      if (!cell) grid.set(key, cell = []);
      cell.push(k);
    }
    Object.assign(parking, { n, lat, lng, grid, date: j.date || '', loaded: true });
  }
  function parkingNear(la, ln, r) {
    const out = [], cy = Math.floor(la * 100), cx = Math.floor(ln * 100);
    const sy = Math.ceil(r / 1100), sx = Math.ceil(r / 880);
    for (let y = cy - sy; y <= cy + sy; y++) for (let x = cx - sx; x <= cx + sx; x++) {
      const cell = parking.grid.get(y + ':' + x);
      if (!cell) continue;
      for (const k of cell) {
        const d = haversine({ lat: la, lng: ln }, { lat: parking.lat[k], lng: parking.lng[k] });
        if (d <= r) out.push({ k, d });
      }
    }
    return out;
  }
  // 경로 위 위치(경로 거리)와 경로까지 거리: 지금 구간 근처 앞쪽만 본다
  function routeOffset(p, ahead) {
    if (!nav.pts || nav.pts.length < 2) return null;
    const pts = nav.pts, cum = nav.cum, to = nav.along + ahead;
    let best = null;
    for (let i = Math.max(0, nav.seg - 2); i < pts.length - 1 && cum[i] <= to; i++) {
      const pr = projectSeg(p, pts[i], pts[i + 1]);
      if (!best || pr.dist < best.dist) best = { dist: pr.dist, at: cum[i] + pr.t * (cum[i + 1] - cum[i]) };
    }
    return best;
  }
  // 내 앞쪽에 있는 주정차 카메라: [{ k, d(앞으로 남은 거리, m) }]
  function parkAhead(f, list, maxAhead, maxSide) {
    const out = [], h = state.heading !== null ? state.heading : parkState.h;
    const onRoute = !!(nav.active && nav.pts && nav.onRoute);
    for (const x of list) {
      const p = { lat: parking.lat[x.k], lng: parking.lng[x.k] };
      let along;
      if (onRoute) {
        const r = routeOffset(p, maxAhead + 20);
        if (!r || r.dist > 20) continue;
        along = r.at - nav.along;
      } else {
        if (h === null) continue;
        const diff = angleDiff(bearing(f, p), h);
        if (x.d > 12 && diff > 35) continue; // 아주 가까운 것은 옆에 있어도 방향 오차가 커서 거리로만 본다
        if (x.d * Math.sin(toRad(Math.min(diff, 90))) > maxSide) continue;
        along = x.d * Math.cos(toRad(diff));
      }
      if (along < -10 || along > maxAhead) continue;
      out.push({ k: x.k, d: Math.max(0, along) });
    }
    return out.sort((x, y) => x.d - y.d);
  }
  function evalParking(f) {
    let near = null, markers = [];
    if (state.heading !== null && state.speedKmh >= 5) parkState.h = state.heading; // 멈춰 있을 때는 마지막 방향
    const routing = !!(nav.active && nav.dest);
    const nearDest = routing && nav.remain <= PARK_DEST_NEAR;   // 길 따라 남은 거리 (강 건너 직선 거리로는 가까워도 아니다)
    if (parking.loaded && prefs.parking && (!routing || nearDest)) {
      const list = parkingNear(f.lat, f.lng, PARK_MAP_AHEAD + 20);
      const ahead = parkAhead(f, list, PARK_MAP_AHEAD, 30);
      const showing = !!parkState.near;
      const first = parkAhead(f, list, PARK_KEEP, 15)[0];
      if (first && ((state.speedKmh < PARK_SLOW && first.d <= PARK_SHOW) || (showing && state.speedKmh <= PARK_FAST))) near = first;
      if (state.speedKmh < PARK_MAP_KMH) markers = ahead.slice(0, 40);
      if (nearDest) {
        const have = new Set(markers.map((x) => x.k));
        parkingNear(nav.dest.lat, nav.dest.lng, PARK_DEST_R).sort((x, y) => x.d - y.d)
          .forEach((x) => { if (!have.has(x.k) && markers.length < 40) { have.add(x.k); markers.push(x); } });
      }
    }
    parkState.near = near;
    renderPark();
    if (mapA && mapA.setParks) {
      const key = markers.map((x) => x.k).join(',');
      const moved = !parkState.markerAt || haversine(parkState.markerAt, f) > 30;
      if (key !== parkState.markerKey && (moved || !markers.length)) {
        parkState.markerAt = { lat: f.lat, lng: f.lng };
        parkState.markerKey = key;
        mapA.setParks(markers.map((x) => ({ k: x.k, lat: parking.lat[x.k], lng: parking.lng[x.k] })));
      }
    }
  }
  function renderPark() {
    const el = $('#parkCard'), p = parkState.near;
    el.hidden = !p;
    if (p) { $('#parkDist').textContent = fmtDist(p.d); el._d = p.d; orderAlerts(); }
  }
  // ---------- 주의 표지 (전국도로안전표지표준데이터의 주의표지, data/signs.json · tools/build_signs.py) ----------
  // 다른 내비의 '미끄럼 주의'처럼 미끄러운 도로·낙석·급경사 같은 주의 표지를 300m 앞부터 표지 그림 + 거리로 알린다 (2026-11-14 요청).
  // 길안내 중이면 경로 25m 안의 표지를, 아니면 진행 방향 바로 앞(200m)의 표지를. 표지는 도로 오른쪽(우측 통행)에 서므로
  // 경로 왼쪽으로 5m 넘게 떨어진 표지는 반대 방향용으로 보고 뺀다. 오르막·내리막(dir)은 오른쪽에 있을 때만 (2026-11-14 실제 경로 확인:
  // 하남 덕풍공원로 내리막 표지가 남행 오른쪽 3.4m — 북행(오르막)에 '내리막'이 뜨면 안 된다). 지나친 뒤 150m 동안은 '주의'로 남긴다.
  // 이 자료는 표지를 등록한 지자체(전국 약 57곳)만 들어 있어 전국을 다 덮지 못한다
  const SIGN_TRI_PATH = '<path d="M50 5 L95 83 L5 83 Z" fill="#e53935" stroke="#e53935" stroke-width="8" stroke-linejoin="round"/>' +
    '<path d="M50 20 L83 77 L17 77 Z" fill="#ffd200" stroke="#ffd200" stroke-width="4" stroke-linejoin="round"/>';
  const signSvg = (g) => '<svg viewBox="0 0 100 88" aria-hidden="true">' + SIGN_TRI_PATH +
    '<g fill="#111" stroke="#111" stroke-linecap="round" stroke-linejoin="round">' + g + '</g></svg>';
  // 순서는 상관없다 (signs.json 의 types 이름으로 맞춘다). label 은 카드 글자
  const SIGN_TYPES = [
    { id: 'slip', label: '미끄러운 도로', g: '<rect x="40" y="37" width="20" height="11" rx="3" stroke="none"/><rect x="40" y="46" width="5" height="5" rx="1" stroke="none"/><rect x="55" y="46" width="5" height="5" rx="1" stroke="none"/>' +
      '<path d="M44 55 Q37 61 44 66 T44 76 M57 55 Q50 61 57 66 T57 76" fill="none" stroke-width="3.2"/>' },
    { id: 'rock', label: '낙석 주의', g: '<path d="M52 42 L60 42 L76 74 L62 74 L64 62 L56 54 Z" stroke-width="1"/>' +
      '<path d="M38 52 l5 -3 l4 3 l-1 5 l-6 1 z M31 66 l6 -3 l5 3 l-1 6 l-8 1 z" stroke-width="1"/><circle cx="47" cy="43" r="2.4" stroke="none"/>' },
    { id: 'up', label: '오르막 경사', dir: true, g: '<path d="M24 75 L70 75 L70 56 Z" stroke-width="2"/>' },
    { id: 'down', label: '내리막 경사', dir: true, g: '<path d="M30 56 L30 75 L76 75 Z" stroke-width="2"/>' },
    { id: 'rough', label: '노면 고르지 못함', g: '<path d="M24 74 L24 69 Q32 55 40 68 Q50 71 60 68 Q68 55 76 69 L76 74 Z" stroke-width="1.5"/>' },
    { id: 'wind', label: '횡풍 주의', g: '<path d="M38 45 V75" fill="none" stroke-width="3.5"/><path d="M40 47 L64 51 L64 58 L40 62 Z" fill="none" stroke-width="2.2"/>' +
      '<path d="M40 47 L48 48.3 L48 60.7 L40 62 Z M56 49.7 L64 51 L64 58 L56 59.3 Z" stroke-width="1"/>' },
    { id: 'animal', label: '야생동물 주의', g: '<ellipse cx="53" cy="62" rx="12" ry="5.5" transform="rotate(-12 53 62)" stroke="none"/>' +
      '<path d="M45 60 L39.5 51.5" fill="none" stroke-width="4.5"/><ellipse cx="38" cy="50" rx="4.6" ry="3" transform="rotate(-20 38 50)" stroke="none"/>' +
      '<path d="M39 48 L38 42.5 M38.5 45 L42.5 42.5 M45 64 L37 69 L33 68 M47 65 L42 73 M61 62 L69 69 L72 75 M59 64 L63 74 M64 57.5 L68 55" fill="none" stroke-width="2.6"/>' },
    { id: 'narrow', label: '도로 폭 좁아짐', g: '<path d="M34 75 V66 L44 54 V42 M66 75 V66 L56 54 V42" fill="none" stroke-width="5"/>' },
    { id: 'rail', label: '철길 건널목', g: '<rect x="30" y="54" width="33" height="12" rx="1.5" stroke="none"/><rect x="52" y="47" width="11" height="9" stroke="none"/>' +
      '<rect x="35" y="48" width="5" height="7" stroke="none"/><circle cx="36" cy="70.5" r="4" stroke="none"/><circle cx="47" cy="70.5" r="4" stroke="none"/><circle cx="58" cy="70.5" r="4" stroke="none"/>' },
    { id: 'danger', label: '위험 구간', g: '<path d="M50 38 V60" fill="none" stroke-width="8"/><circle cx="50" cy="69.5" r="4.6" stroke="none"/>' },
  ];
  const SIGN_INDEX = Object.fromEntries(SIGN_TYPES.map((x, i) => [x.id, i]));
  const signs = { loaded: false, n: 0, lat: null, lng: null, type: null, road: null, roads: [''], grid: new Map(), date: '' };
  const signRoad = (k) => (signs.road ? signs.roads[signs.road[k]] : '') || '';
  const signState = { next: null, shownKey: '' };
  const SIGN_AHEAD = 300, SIGN_AFTER = 150, SIGN_ROUTE_M = 25, SIGN_LEFT_M = 5;
  function setSignData(j) {
    signs.loaded = false; signs.grid = new Map();
    nav.routeSigns = null; signState.shownKey = '';
    if (!j || !Array.isArray(j.d)) return;
    const n = j.count, sc = j.scale || 1e5, d = j.d, names = j.types || [];
    const w = Array.isArray(j.names) ? 4 : 3;   // v2: [dLat, dLng, type, 도로 이름 번호]
    const lat = new Float64Array(n), lng = new Float64Array(n), type = new Int8Array(n), road = new Int32Array(n);
    let a = 0, b = 0;
    for (let k = 0; k < n; k++) {
      a += d[w * k]; b += d[w * k + 1];
      lat[k] = a / sc; lng[k] = b / sc;
      road[k] = w === 4 ? d[w * k + 3] : 0;
      const ti = SIGN_INDEX[names[d[w * k + 2]]];
      type[k] = ti === undefined ? -1 : ti;
      const key = Math.floor(lat[k] * 100) + ':' + Math.floor(lng[k] * 100);
      let cell = signs.grid.get(key);
      if (!cell) signs.grid.set(key, cell = []);
      cell.push(k);
    }
    Object.assign(signs, { n, lat, lng, type, road, roads: w === 4 ? j.names : [''], date: j.date || '', loaded: true });
  }
  async function loadSigns() {
    try {
      const r = await fetch('data/signs.json?v=' + APP_VERSION);
      if (r.ok) setSignData(await r.json());
    } catch (e) { /* 표지 데이터가 없어도 나머지는 그대로 */ }
  }
  function signsNear(la, ln, r) {
    const out = [], cy = Math.floor(la * 100), cx = Math.floor(ln * 100);
    const sy = Math.ceil(r / 1100), sx = Math.ceil(r / 880);
    for (let y = cy - sy; y <= cy + sy; y++) for (let x = cx - sx; x <= cx + sx; x++) {
      const cell = signs.grid.get(y + ':' + x);
      if (!cell) continue;
      for (const k of cell) {
        if (signs.type[k] < 0) continue;
        const d = haversine({ lat: la, lng: ln }, { lat: signs.lat[k], lng: signs.lng[k] });
        if (d <= r) out.push({ k, d });
      }
    }
    return out;
  }
  // a→b 방향에서 p 가 오른쪽으로 몇 m (왼쪽이면 음수)
  function rightOf(p, a, b) {
    const kx = Math.cos(toRad(a.lat)) * 111320, ky = 110540;
    const bx = (b.lng - a.lng) * kx, by = (b.lat - a.lat) * ky;
    const px = (p.lng - a.lng) * kx, py = (p.lat - a.lat) * ky;
    const len = Math.hypot(bx, by);
    return len > 0 ? (by * px - bx * py) / len : 0;
  }
  // 길안내 경로 위 주의 표지 (경로 거리순). 앞쪽 4km 까지만 찾아 두고 달리면서 늘린다
  function ensureRouteSigns() {
    if (!signs.loaded || !nav.pts || nav.pts.length < 2) return false;
    if (!nav.routeSigns) { nav.routeSigns = []; nav.signSeen = new Set(); nav.signUpto = 0; }
    const pts = nav.pts, want = nav.along + 4000;
    let i = nav.signUpto, added = false;
    for (; i < pts.length - 1 && nav.cum[i] < want; i++) {
      const a = pts[i], b = pts[i + 1], half = (nav.cum[i + 1] - nav.cum[i]) / 2;
      for (const it of signsNear((a.lat + b.lat) / 2, (a.lng + b.lng) / 2, half + SIGN_ROUTE_M + 5)) {
        if (nav.signSeen.has(it.k)) continue;
        const p = { lat: signs.lat[it.k], lng: signs.lng[it.k] };
        const pr = projectSeg(p, a, b);
        if (pr.dist > SIGN_ROUTE_M || rightOf(p, a, b) < (SIGN_TYPES[signs.type[it.k]].dir ? 0 : -SIGN_LEFT_M)) continue;
        const at = nav.cum[i] + pr.t * (nav.cum[i + 1] - nav.cum[i]);
        // 내 길의 표지인지 (위 '일반도로 자료'): 이름이 같으면 25m 까지, 이름으로 모르면 15m 까지(모퉁이 근처 8m)
        const st = localOnRoute(at, signRoad(it.k));
        if (st === 'no') continue;
        if (st === 'maybe' && (pr.dist > 15 || (pr.dist > 8 && routeTurnAt(at) > 30))) continue;
        nav.signSeen.add(it.k);
        nav.routeSigns.push({ k: it.k, at, st });
        added = true;
      }
    }
    nav.signUpto = i;
    if (added) nav.routeSigns.sort((x, y) => x.at - y.at);
    return true;
  }
  function evalSigns(f) {
    let next = null;
    if (signs.loaded && prefs.signs) {
      if (nav.active && nav.pts && ensureRouteSigns()) {
        const live = (s) => s.st !== 'maybe' || liveRoadSays(s.at, signRoad(s.k));
        const up = nav.routeSigns.find((s) => s.at >= nav.along && s.at - nav.along <= SIGN_AHEAD && live(s));
        let past = null;
        if (!up) for (const s of nav.routeSigns) { if (s.at >= nav.along) break; if (nav.along - s.at <= SIGN_AFTER && live(s)) past = s; }
        const s = up || past;
        if (s) next = { k: s.k, type: signs.type[s.k], d: Math.max(0, s.at - nav.along), passed: !up };
      } else if (state.heading !== null && state.speedKmh >= 8) {
        for (const it of signsNear(f.lat, f.lng, 220)) {
          const p = { lat: signs.lat[it.k], lng: signs.lng[it.k] };
          const diff = angleDiff(bearing(f, p), state.heading);
          if (it.d < 8 || diff > 30) continue;
          const side = it.d * Math.sin(toRad(diff)) * (((bearing(f, p) - state.heading + 540) % 360) - 180 >= 0 ? 1 : -1);
          if (side < (SIGN_TYPES[signs.type[it.k]].dir ? 0 : -SIGN_LEFT_M) || side > 20 || !freeRoadOk(signRoad(it.k))) continue;
          if (it.d <= 200 && (!next || it.d < next.d)) next = { k: it.k, type: signs.type[it.k], d: it.d, passed: false };
        }
      }
    }
    signState.next = next;
    renderSign();
  }
  function renderSign() {
    const el = $('#signCard'), s = signState.next;
    if (!el) return;
    el.hidden = !s;
    if (!s) { signState.shownKey = ''; return; }
    const t = SIGN_TYPES[s.type];
    if (signState.shownKey !== t.id) {
      signState.shownKey = t.id;
      $('#signIcon').innerHTML = pickImg('sign_' + t.id) || signSvg(t.g);
      $('#signLabel').textContent = t.label;
      el.dataset.type = t.id;
    }
    $('#signDist').textContent = s.passed ? '주의' : fmtDist(s.d);
    el._d = s.passed ? 0 : s.d;
    orderAlerts();
  }
  // ---------- 터널 (OpenStreetMap 의 터널 도로, data/tunnels.json · tools/build_tunnels.py) ----------
  // 네이버 길찾기 안내에는 터널이 없다 (지하차도는 있음). 길안내 경로가 지나는 터널을 찾아
  // 안내 패널에 '남한터널 진입 3.5km · 길이 1.2km', 터널 안에서는 '출구까지 799m'를 보여 준다 (2026-11-14 요청)
  const tunnels = { loaded: false, ways: [], grid: new Map(), date: '' };
  const TUNNEL_SHOW = 3000;   // 이만큼 앞부터 보여 준다
  const TUNNEL_NEAR = 9;      // 경로 점이 터널 도로에서 이 안이면 터널 안
  const TUNNEL_STEP = 10;     // 경로를 이 간격으로 훑는다
  const TUNNEL_ICON = '<svg viewBox="0 0 24 24" class="tunnel"><path class="tn-arch" d="M2.5 21V12.5a9.5 9.5 0 0 1 19 0V21z"/>' +
    '<path class="tn-hole" d="M6 21v-8a6 6 0 0 1 12 0v8z"/><path class="tn-road" d="M11.2 21l.4-7h.8l.4 7z"/></svg>';
  const UNDERPASS_GUIDES = new Set([56, 64, 65, 73, 74]); // 네이버가 따로 안내하는 지하차도 진입·옆길
  function setTunnelData(j) {
    tunnels.loaded = false; tunnels.ways = []; tunnels.grid = new Map();
    nav.routeTunnels = null;
    if (!j || !j.w) return;
    const sc = j.scale || 1e5, names = j.names || [];
    j.w.forEach((r, wi) => {
      let a = r[2], b = r[3];
      const pts = [{ lat: a / sc, lng: b / sc }];
      for (let k = 4; k + 1 < r.length; k += 2) { a += r[k]; b += r[k + 1]; pts.push({ lat: a / sc, lng: b / sc }); }
      tunnels.ways.push({ name: r[0] >= 0 ? names[r[0]] || '' : '', oneway: r[1] === 1, pts });
      // 선분마다 지나는 칸(0.01도)에 넣는다. 경계 근처 점도 찾게 20~30m 넉넉히
      for (let s = 0; s < pts.length - 1; s++) {
        const p = pts[s], q = pts[s + 1];
        const y0 = Math.floor((Math.min(p.lat, q.lat) - 0.0002) * 100), y1 = Math.floor((Math.max(p.lat, q.lat) + 0.0002) * 100);
        const x0 = Math.floor((Math.min(p.lng, q.lng) - 0.0003) * 100), x1 = Math.floor((Math.max(p.lng, q.lng) + 0.0003) * 100);
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
          const key = y + ':' + x;
          let cell = tunnels.grid.get(key);
          if (!cell) tunnels.grid.set(key, cell = []);
          cell.push(wi, s);
        }
      }
    });
    tunnels.date = j.date || '';
    tunnels.loaded = true;
  }
  async function loadTunnels() {
    try {
      const r = await fetch('data/tunnels.json?v=' + APP_VERSION);
      if (r.ok) setTunnelData(await r.json());
    } catch (e) { /* 터널 데이터가 없어도 나머지는 그대로 */ }
  }
  // 경로 위 점 p(진행 방향 hb)가 터널 도로 위인지: 9m 안 + 방향이 맞아야 (일방이면 같은 방향만)
  function tunnelWayAt(p, hb) {
    const cell = tunnels.grid.get(Math.floor(p.lat * 100) + ':' + Math.floor(p.lng * 100));
    if (!cell) return -1;
    let best = -1, bestD = TUNNEL_NEAR;
    for (let k = 0; k < cell.length; k += 2) {
      const w = tunnels.ways[cell[k]], s = cell[k + 1];
      const q1 = w.pts[s], q2 = w.pts[s + 1];
      const pr = projectSeg(p, q1, q2);
      if (pr.dist > bestD) continue;
      const d = angleDiff(hb, bearing(q1, q2));
      if (w.oneway ? d >= 40 : (d >= 40 && d <= 140)) continue;
      best = cell[k]; bestD = pr.dist;
    }
    return best;
  }
  // 터널 구간 하나를 마무리: 지하차도(네이버가 안내)·짧은 굴다리는 뺀다
  function closeTunnelRun(run) {
    let name = '', top = 0;
    run.names.forEach((n, k) => { if (n > top) { top = n; name = k; } });
    const len = run.s1 - run.s0;   // 터널 끝 9m 밖 점까지 잡히므로 훑는 간격을 더하지 않는다
    if (len < (/터널/.test(name) ? 60 : 150)) return;
    const last = nav.cum.length - 1;
    if (nav.guides.some((g) => UNDERPASS_GUIDES.has(g.t) && Math.abs(nav.cum[Math.min(g.i, last)] - run.s0) < 300)) return;
    nav.routeTunnels.push({ s0: run.s0, s1: run.s1, len, name });
  }
  // 길안내 경로 위 터널 구간 (경로 거리순). 카메라처럼 앞쪽만 찾아 두고 달리면서 늘린다 (긴 터널도 끝까지 알게 9km)
  function ensureRouteTunnels() {
    if (!tunnels.loaded || !nav.pts || nav.pts.length < 2) return false;
    if (!nav.routeTunnels) { nav.routeTunnels = []; nav.tnUpto = 0; nav.tnRun = null; }
    const pts = nav.pts, want = nav.along + TUNNEL_SHOW + 6000;
    let i = nav.tnUpto;
    for (; i < pts.length - 1 && nav.cum[i] < want; i++) {
      const a = pts[i], b = pts[i + 1], L = nav.cum[i + 1] - nav.cum[i];
      if (!(L > 0)) continue;
      const hb = bearing(a, b), n = Math.max(1, Math.ceil(L / TUNNEL_STEP));
      for (let k = 0; k < n; k++) {
        const f = k / n, s = nav.cum[i] + L * f;
        const wi = tunnelWayAt({ lat: a.lat + (b.lat - a.lat) * f, lng: a.lng + (b.lng - a.lng) * f }, hb);
        const run = nav.tnRun;
        if (wi >= 0) {
          const nm = tunnels.ways[wi].name;
          if (run && s - run.s1 <= 30) run.s1 = s;
          else { if (run) closeTunnelRun(run); nav.tnRun = { s0: s, s1: s, names: new Map() }; }
          nav.tnRun.names.set(nm, (nav.tnRun.names.get(nm) || 0) + (nm ? 2 : 1));
        } else if (run && s - run.s1 > 30) { closeTunnelRun(run); nav.tnRun = null; }
      }
    }
    nav.tnUpto = i;
    if (i >= pts.length - 1 && nav.tnRun) { closeTunnelRun(nav.tnRun); nav.tnRun = null; }
    return true;
  }
  // 터널 안에서 위치가 멈추면(신호 끊김) 마지막 속도로 출구까지 거리를 줄여 간다 (안내 패널 표시만)
  const tnDR = { along: -1, at: 0, v: 0 };
  function tunnelAhead() {
    if (!nav.active || !prefs.tunnels || !ensureRouteTunnels()) return null;
    const now = Date.now();
    if (Math.abs(nav.along - tnDR.along) > 1) { tnDR.along = nav.along; tnDR.at = now; tnDR.v = state.speedKmh / 3.6; }
    const list = nav.routeTunnels;
    let along = nav.along;
    const lag = (now - tnDR.at) / 1000;
    const near = list.find((t) => t.s1 > along && t.s0 - along < 150);
    if (near && lag > 1.5 && lag < 180 && tnDR.v > 3 && (now - lastFixWall > 3000 || state.speedKmh >= 10)) {
      along = Math.min(near.s1, tnDR.along + tnDR.v * lag);
    }
    for (const t of list) {
      if (t.s1 <= along) continue;
      if (t.s0 <= along) return { inside: true, t, d: t.s1 - along, p: (along - t.s0) / Math.max(1, t.s1 - t.s0) };
      return t.s0 - along <= TUNNEL_SHOW ? { inside: false, t, d: t.s0 - along } : null;
    }
    return null;
  }
  // v172 (2026-11-20 운전자: '터널 들어가면 다크모드로 되게끔 해 줘 나가면 풀리던가 (밤이면 그대로)'):
  // 터널 안이면 지도를 밤 지도로, 나오면 되돌린다. 야간 지도가 '자동'일 때만 ('항상 밝게'를 고른 사람은 그 뜻대로, '항상 어둡게'는 이미 어둡다).
  // 터널 안인지: 길안내 중이면 경로 위 터널 구간(v163 tunnels.json) 안, 아니면 진행 방향이 맞는 이름에 '터널'이 든 터널 도로 9m 안.
  // 시속 10km 넘게 달리다 위치가 3초 넘게 안 오면(터널에서 GPS 끊김) 마지막 위치가 터널 안이거나 입구 150m 앞이었을 때 터널 안으로 본다 (15분까지).
  // 깜빡이지 않게: 들어갈 때는 바로, 나올 때는 터널 밖이 4초 이어지고 어두워진 지 8초가 지나야 푼다
  const TN_DARK_OUT_MS = 4000, TN_DARK_MIN_MS = 8000, TN_DARK_SOON = 150;
  const tnDark = { on: false, at: 0, outAt: 0 };
  function namedTunnelAt(p, hb) {
    const wi = tunnelWayAt(p, hb);
    return wi >= 0 && /터널/.test(tunnels.ways[wi].name || '');
  }
  function inTunnelNow(nowWall) {
    if (!tunnels.loaded || !state.fix) return false;
    const lag = ((nowWall || Date.now()) - lastFixWall) / 1000;
    // 멈춰 있으면 브라우저가 위치를 드문드문 준다 — 마지막 속도가 시속 10km 넘을 때만 끊김으로 본다 (터널 입구 앞 신호 대기에서 어두워지지 않게)
    const lost = !state.demoTimer && lastFixWall > 0 && lag > 3 && lag < 900 && state.speedKmh >= 10;
    let here = false, soon = false;
    if (nav.active && nav.pts && nav.onRoute && ensureRouteTunnels()) {
      const t = nav.routeTunnels.find((x) => x.s1 > nav.along && x.s0 - nav.along < TUNNEL_SHOW);
      here = !!t && t.s0 <= nav.along;
      soon = !!t && t.s0 - nav.along <= TN_DARK_SOON;
    } else if (state.heading !== null && (state.speedKmh >= 5 || lost)) {
      here = namedTunnelAt(state.fix, state.heading);
      soon = here;
      for (let d = 25; !soon && d <= TN_DARK_SOON; d += 25) soon = namedTunnelAt(aheadPt(state.fix, state.heading, d), state.heading);
    }
    return here || (lost && soon);
  }
  // 1초마다(시계)와 위치가 올 때. 바뀌면 지도를 다시 칠한다
  function tunnelDarkTick(nowWall) {
    const now = nowWall || Date.now();
    const inside = nightMode() === 'auto' && inTunnelNow(now);
    if (inside) {
      tnDark.outAt = 0;
      if (!tnDark.on) { tnDark.on = true; tnDark.at = now; applyNight(); }
      return tnDark.on;
    }
    if (!tnDark.on) return false;
    if (!tnDark.outAt) tnDark.outAt = now;
    if (nightMode() !== 'auto' || (now - tnDark.outAt >= TN_DARK_OUT_MS && now - tnDark.at >= TN_DARK_MIN_MS)) {
      tnDark.on = false; tnDark.outAt = 0; applyNight();
    }
    return tnDark.on;
  }
  function renderTunnel() {
    const el = $('#tunnelRow'), a = tunnelAhead();
    el.hidden = !a;
    if (!a) return;
    const ic = $('#tunnelIcon');
    // AI 로 그린 터널 아이콘(icons.js 의 tunnel)이 있으면 그것, 없으면 앱에 그려 둔 아치
    if (!ic.firstChild) ic.innerHTML = pickImg('tunnel') || (window.TNC_ICONS && window.TNC_ICONS.tunnel ? icoBase('tunnel') : TUNNEL_ICON);
    el.classList.toggle('inside', a.inside);
    el._d = a.d;   // 줄 순서 (v158): 터널 안이면 출구, 밖이면 입구까지
    const name = a.t.name || '터널';
    $('#tunnelDist').textContent = fmtDist(a.d);
    $('#tunnelText').textContent = a.inside ? name + ' 출구까지' : name + ' 입구까지' + (a.t.len >= 1000 ? ' · 길이 ' + fmtDist(a.t.len) : '');
    $('#tunnelBar').style.width = a.inside ? Math.round(Math.max(0, Math.min(1, a.p)) * 100) + '%' : '0';
  }
  // v163 (2026-11-20 점검 10): 카메라 자료를 못 받으면 다시 받지 않았고, 박스형·이동식(mobile.json)을 못 받아도 아무 표시가 없었다.
  // 10초·30초·1분·2분·5분 뒤 다시 받는다. 카메라는 있고 박스형만 빠졌으면 경고 중·구간단속 중이 아닐 때 다시 받는다
  async function loadCameras() {
    clearTimeout(camLoad.timer);
    let ok = false, mobileOk = false;
    try {
      // 버전을 붙여 새 버전과 함께 바뀐 카메라 데이터를 바로 받는다 (브라우저 10분 캐시 우회)
      const [r, rm, rd] = await Promise.all([fetch('data/cameras.json?v=' + APP_VERSION), fetch('data/mobile.json?v=' + APP_VERSION).catch(() => null),
        fetch('data/driver_spots.json?v=' + APP_VERSION).catch(() => null)]);
      try { const d = rd && rd.ok ? await rd.json() : null; if (d && Array.isArray(d.rows)) driverSpots.rows = d.rows; } catch (e) { /* 없이 */ }
      if (!r.ok) throw new Error('cameras ' + r.status);
      const j = await r.json();
      const fixedN = j.rows.length;   // v215: 고정 카메라(cameras.json) 줄 수 — 그 뒤는 박스형·이동식, 그 뒤는 신고 지점
      // 박스형(단속 부스)·이동식 과속 단속 (v112, tools/build_mobile.py): 행 모양이 같아 그대로 붙인다. 도로 이름은 모름(-1)
      try {
        const m = rm && rm.ok ? await rm.json() : null;
        if (m && Array.isArray(m.rows)) {
          const base = j.rows.length, nb = (j.arrowNames || []).length;
          j.rows = j.rows.concat(m.rows);
          j.arrowNames = (j.arrowNames || []).concat(m.arrowNames || []);
          const ma = m.arrows || [];
          const add = [];
          for (let k = 0; k + 2 < ma.length; k += 3) add.push(ma[k] + base, ma[k + 1] + nb, ma[k + 2] + nb);
          j.arrows = (j.arrows || []).concat(add);
          const jd = j.dirs || [];
          jd.length = base;
          // v165: 박스형의 OSM 길 이름 번호는 mobile.json 의 osmNames 기준이다 — 합친 표의 번호로 옮긴다
          const no = (j.osmNames || []).length;
          j.osmNames = (j.osmNames || []).concat(m.osmNames || []);
          j.dirs = jd.concat((m.dirs || []).map((d) => (d && d[5] >= 0 ? d.slice(0, 5).concat([d[5] + no], d.slice(6)) : d)));
          cams.mobile = m.rows.length;
          mobileOk = true;
          try { camNoUnflag(m.unflag); } catch (e) { /* 다음에 */ }
        }
      } catch (e) { /* 박스형 목록 없이 */ }
      // 다시 받다가 박스형만 실패했으면 이미 가진 자료(박스형 포함)를 그대로 둔다
      if (!mobileOk && cams.loaded && cams.mobile) throw new Error('keep');
      // v123: 카메라가 찍는 진행 방향·층·그 차로 위 점 (tools/osm_cams.py)
      const dirs = j.dirs || [], onames = j.osmNames || [];
      j.rows.forEach((c, i) => {
        const d = dirs[i];
        c.eb = d ? d[0] : -1; c.e2 = d ? d[1] : 0; c.lv = d ? d[4] : 0;
        c.on = d && d[5] >= 0 ? onames[d[5]] || '' : '';   // v165: 카메라가 붙은 OSM 길 이름 (박스형은 경찰 자료에 도로 이름이 없다)
        c.sl = d ? c[0] + d[2] / 1e5 : c[0]; c.sg = d ? c[1] + d[3] / 1e5 : c[1];
      });
      const g = new Map();
      j.rows.forEach((c, i) => {
        if (((c[10] | 0) & CAM_OFF) === CAM_OFF) return;   // v220: 네이버에 없는 중복 줄 — 찾기·지도·경고에서 뺀다 (줄 번호는 그대로)
        const k = Math.floor(c[0] / CELL) + ':' + Math.floor(c[1] / CELL);
        let a = g.get(k);
        if (!a) { a = []; g.set(k, a); }
        a.push(i);
      });
      // 한 방향 카메라의 설치장소 방향 'A→B' (arrows = [행, A 번호, B 번호, ...], 지명은 arrowNames)
      const ar = new Map(), an = j.arrowNames || [], al = j.arrows || [];
      for (let k = 0; k + 2 < al.length; k += 3) if (j.rows[al[k]]) ar.set(j.rows[al[k]], [an[al[k + 1]], an[al[k + 2]]]);
      cams.rows = j.rows; cams.grid = g; cams.date = j.date; cams.roads = j.roads || []; cams.arrows = ar; cams.loaded = true; cams.fixed = fixedN;
      cams.userBase = null; applyUserSpots();   // v169: 신고한 단속 지점을 카메라 표 끝에 붙인다
      applyCamFixes();                           // v171: '놓침' 진단으로 고친 카메라
      applySchoolTimes(true);                    // v204: 시간제 스쿨존 (지금 시각의 제한)
      if (!testPage) loadSharedFixes();
      ok = true;
      nav.routeCams = null;   // 길안내 중이면 경로 위 카메라를 새 자료로 다시 찾는다
    } catch (e) {
      if (!cams.loaded && !camLoad.tries) toast('단속 카메라 자료를 받지 못했어요. 잠시 뒤 다시 받아요.', 'bad', 5000);
    }
    cams.failed = !ok && !cams.loaded;
    cams.mobileMissing = cams.loaded && !mobileOk && !cams.mobile;
    if (cams.loaded && cams.mobile) camLoad.tries = 0;   // 카메라·박스형 둘 다 있다 (이번에 받았거나 이미 가진 것)
    else if (camLoad.tries < 30) {
      camLoad.tries++;
      camLoad.timer = setTimeout(retryCameras, [10, 30, 60, 120, 300][Math.min(camLoad.tries - 1, 4)] * 1000);
    }
    renderCamStatus();
  }
  const camLoad = { tries: 0, timer: 0 };   // (loadCameras 는 부팅 끝에 불리므로 여기 선언해도 된다)
  function retryCameras() {
    if (testPage && !camLoad.allowInTest) return;
    // 카메라는 있고 박스형만 빠졌으면 경고 중·구간단속 중에는 자료를 바꾸지 않는다
    if (cams.loaded && (camState.target || camState.section)) { camLoad.timer = setTimeout(retryCameras, 30000); return; }
    loadCameras();
  }
  // ---- v169 (2026-11-20 운전자 '놓침 몇 개 눌렀는데 거긴 항상 업데이트가 안 되더라'): 신고한 단속 지점 ----
  // 박스형·이동식은 공공자료에 없어 '확인된 곳만 추가' 규칙으로는 놓침 자리가 영영 반영되지 않았다. 이제
  //  (1) '놓침'을 누르면 그 차에 바로 '내가 신고한 단속 지점'으로 저장하고(tnc.mySpots, 이 기기에만), 다음에 같은 방향으로 지날 때 미리 알린다.
  //      자리는 누른 곳이 아니라 궤적에서 약 2.5초 전 자리(지나친 뒤에 누르니까). 제한속도는 모름('?'), 과속 경고음 없음
  //  (2) 운전자가 같은 자리·방향에서 다른 날 두 번 넘게 누른 곳은 data/driver_spots.json 으로 모든 사용자에게 알린다(카메라 점만)
  //  (3) 설정 '내가 신고한 단속 지점'에서 상태(단속 자료에 있음 · 모든 사용자에게 반영됨 · 이 차에서만 알림)를 보고 지운다
  // 카메라 표 끝에 같은 모양의 행(flags 4)으로 붙여서 경고·지남·지도는 다른 카메라와 똑같이 처리한다
  const USER_FLAG = 4;
  // v220: 표시 8 — 네이버로 확인해 보니 그 자리·방향에 없는 줄(같은 기둥 중복 등). 줄을 지우면 번호가 밀려 버리므로 남겨 두고 안 쓴다 (tools/cam_overrides.json 'off')
  const CAM_OFF = 8;
  const isUserSpot = (c) => ((c[10] | 0) & USER_FLAG) === USER_FLAG;
  // v208 (2026-11-24 운전자 '운전자 신고 신호 과속 단속 이라고 파란 글씨로 나오는데 … 네이버 지도는 신호 과속 이라고만 표기 하는데'):
  // 네이버 길안내로 확인한 신고 지점(운전자 지점 표시 2, /check 로 찾은 지점)은 보통 카메라와 똑같이 보인다 — 이름·색·표지·음성.
  // 확인 전 지점(내가 신고한·사용자 제보·확인 전 운전자 지점)만 '…신고' 이름과 파란 표지로 따로 보인다
  const spotUnchecked = (c) => isUserSpot(c) && !c.nv;
  const driverSpots = { rows: [] };
  const mySpots = [];
  try {
    for (const x of JSON.parse(store.get('mySpots') || '[]')) {
      if (Array.isArray(x) && x.length >= 3) mySpots.push({ lat: x[0], lng: x[1], h: x[2], t: x[3] || 0, days: Array.isArray(x[4]) ? x[4] : [], kmh: x[5] || 0, lim: x[6] || 0, rn: x[7] || '' });
    }
  } catch (e) { /* 없음 */ }
  function saveMySpots() {
    store.set('mySpots', mySpots.length ? JSON.stringify(mySpots.slice(-100).map((x) => [x.lat, x.lng, x.h, x.t, x.days.slice(-5), x.kmh, x.lim || 0, x.rn || ''])) : null);
  }
  // v179: 신고 지점의 제한속도. 같은 길(이름을 알면 1.5km 안, 모르면 300m 안) 같은 방향(±60°) 과속 카메라 중 가까운 것의 값,
  // 없으면 고속도로 100. 그래도 모르면 0 — 저장은 하되 알리지 않는다(위 camWanted). 카메라 자료가 바뀌면 다시 찾는다(applyUserSpots)
  function spotLimit(p, rn) {
    if (!cams.loaded) return 0;
    const base = cams.userBase != null ? cams.userBase : cams.rows.length;
    const named = specificRoad(rn);
    let best = null;
    for (const it of camsNear(p.lat, p.lng, named ? 1500 : 300)) {
      const c = it.c;
      if (it.i >= base || !isSpeedCam(c) || !(c[2] > 0) || c[4]) continue;
      if (p.h != null && camHasDir(c) && angleDiff(c.eb, p.h) > 60) continue;
      if (named && !sameCamRoad(rn, c)) continue;
      if (!best || it.d < best.d) best = it;
    }
    if (best) return best.c[2];
    return named && isExpwyName(rn) ? 100 : 0;
  }
  // v194: 운전자 지점은 종류(1 과속 · 3 신호·과속)와 후면단속(flags 1)도 가질 수 있다 (네이버 길안내 확인, data/driver_spots.json 6·7째 값)
  // v208: flags 2 = 네이버 길안내로 확인(보통 카메라처럼 보임), 4 = 어린이보호구역
  function userSpotRow(lat, lng, h, kmh, who, lim, kind, flags) {
    const f = flags | 0;
    // v276: 표시 8 = 박스형 (네이버 '박스형', 카메라 줄의 박스형 표시 2) — 아암대로 북행 60 (keys 네이버 확인 2026-11-27)
    const r = [lat, lng, lim > 0 ? lim : 0, kind === 3 || kind === 8 ? kind : 1, 0, 0, f & 4 ? 2 : 0, -1, kmh >= 70 ? 1 : 4, 1, USER_FLAG | (f & 1) | (f & 8 ? 2 : 0)];   // v204: 8 이동식 (네이버 '이동식')
    r.eb = h == null ? -1 : h; r.e2 = 0; r.lv = 0; r.sl = lat; r.sg = lng; r.on = ''; r.who = who;
    if (f & 2) r.nv = true;
    return r;
  }
  const sameSpot = (a, b) => haversine(a, b) < 60 && (a.h == null || b.h == null || angleDiff(a.h, b.h) <= 45);
  // v188: 내 신고 지점 m 이 모든 사용자 지점 d(운전자 신고·여러 운전자 제보)와 같은 카메라인지. '놓침' 자리는 약 3초 전 궤적 점이라
  // 빠른 길에서는 같은 카메라라도 70~100m 뒤에 찍힌다(2026-11-23 경부 죽전·신갈JC 북쪽: 73m·79m 뒤, 제한 100 과 110 으로 두 번 뜰 뻔) —
  // 60m 안이거나, 120m 안에서 같은 방향이고 그 지점이 내 진행 방향 앞(30° 안)이면 같다
  // v191: 빠른 길(그때 시속 70 넘게, 또는 고속·간선 도로 이름)에서는 400m 까지 — 다른 내비가 앞에서 알릴 때 누르면 실제 자리보다
  // 수백 m 앞에 저장된다(경부 하행 신갈JC 이동식 110: 네이버 자리가 운전자 신고보다 257m 남쪽, 운전자 차의 신고 지점은 370m 뒤)
  const sameSpotAhead = (m, d) => {
    if (sameSpot(m, d)) return true;
    if (m.h == null || d.h == null || angleDiff(m.h, d.h) > 45) return false;
    const far = m.kmh >= 70 || isFastRoad(m.rn) ? 400 : 120;
    return haversine(m, d) < far && angleDiff(bearing(m, d), m.h) <= 30;
  };
  function applyUserSpots() {
    if (!cams.loaded) return;
    const keyOf = (c) => Math.floor(c[0] / CELL) + ':' + Math.floor(c[1] / CELL);
    if (cams.userBase != null) {
      for (let i = cams.rows.length - 1; i >= cams.userBase; i--) {
        const a = cams.grid.get(keyOf(cams.rows[i]));
        if (a) { const k = a.lastIndexOf(i); if (k >= 0) a.splice(k, 1); }
        camState.passed.delete(i);
        if (camState.target && camState.target.i === i) camState.target = null;
      }
      cams.rows.length = cams.userBase;
    }
    cams.userBase = cams.rows.length;
    const add = [];
    for (const d of driverSpots.rows) add.push({ lat: d[0], lng: d[1], h: d[2], kmh: d[3] || 0, who: 'driver', lim: d[4] || 0, kind: d[5] || 1, flags: d[6] || 0 });
    // v171 모든 사용자 신고 지점. v175: 운영자가 확인하기 전 자동 반영(src 'auto', 서로 다른 운전자 3명 넘게)은 '사용자 제보'로 따로 보인다
    for (const d of sharedSpots) if (!add.some((x) => sameSpot(x, d))) add.push({ lat: d.lat, lng: d.lng, h: d.h, kmh: 0, who: d.src === 'auto' ? 'crowd' : 'driver', lim: d.lim || 0, kind: d.ck === 3 || d.ck === 8 ? d.ck : 1, flags: (d.fl ? 1 : 0) | (d.ck ? 2 : 0) });   // v202: 네이버 확인 지점의 종류·후면 (v208: 확인됨)
    for (const m of mySpots) if (!add.some((x) => (x.who === 'mine' ? sameSpot(x, m) : sameSpotAhead(m, x)))) add.push({ lat: m.lat, lng: m.lng, h: m.h, kmh: m.kmh, who: 'mine', lim: m.lim || 0, rn: m.rn, m });
    let filled = false;
    for (const x of add) {
      if (!(x.lim > 0)) {
        x.lim = spotLimit(x, x.rn);
        if (x.m && x.lim > 0) { x.m.lim = x.lim; filled = true; }   // 나중에 채워졌으면 저장한다
      }
      const i = cams.rows.length, r = userSpotRow(x.lat, x.lng, x.h, x.kmh, x.who, x.lim, x.kind, x.flags);
      cams.rows.push(r);
      const k = keyOf(r);
      if (!cams.grid.has(k)) cams.grid.set(k, []);
      cams.grid.get(k).push(i);
    }
    nav.routeCams = null;
    if (filled) saveMySpots();
  }
  // '놓침'을 누른 자리: 궤적에서 약 2.5초 전(천천히 가면 누른 자리), 그 때 방향·속도
  function addMySpot(now) {
    const t = now || Date.now();
    let p = trace1.length ? trace1[trace1.length - 1] : null;
    if (!p && state.fix) p = [state.fix.t, state.fix.lat, state.fix.lng, Math.round(state.speedKmh || 0), state.heading];
    if (!p) return null;
    if (p[3] >= 10) { for (let k = trace1.length - 1; k >= 0; k--) { if (p[0] - trace1[k][0] >= 2500) { p = trace1[k]; break; } } }
    const spot = { lat: p[1], lng: p[2], h: p[4] == null ? null : Math.round(p[4]), t, days: [], kmh: p[3] || 0, rn: road.name || '' };
    spot.lim = spotLimit(spot, spot.rn);   // v179: 그 길의 제한속도 (모르면 0 = 알리지 않음)
    let m = mySpots.find((x) => sameSpot(x, spot));
    if (!m) { m = spot; mySpots.push(m); }
    else if (!(m.lim > 0) && spot.lim > 0) { m.lim = spot.lim; m.rn = m.rn || spot.rn; }
    m.t = t;
    const day = dayStr(t);
    if (!m.days.includes(day)) m.days.push(day);
    saveMySpots();
    applyUserSpots();
    return m;
  }
  function removeMySpot(m) {
    const k = mySpots.indexOf(m);
    if (k >= 0) mySpots.splice(k, 1);
    saveMySpots();
    applyUserSpots();
  }
  // ---- v171 (2026-11-20 운전자 '놓침을 누르면 하나 자료를 참고해서 바로 반영될 수 있었으면 좋겠어 … 안 맞는 구간 넣어준다거나') ----
  // '놓침'을 누르는 순간 차 안에서 원인을 찾는다: 최근 궤적(1.5km)과 앞쪽 600m 에서 우리 자료(신고 지점 제외)의 카메라 후보를 찾고,
  // 경고 칸에 오르지 않은 까닭을 붙여 그 차에 바로 고침을 적용한다(tnc.camFix, 이 기기에만. 카메라를 다시 받아도 다시 붙인다).
  //   flag   '틀림'으로 흐리게·숨김 → 표시를 푼다
  //   signal 신호 전용이라 알리지 않음(설정) → 이 카메라는 알린다
  //   dir    찍는 방향이 내 진행 방향과 달라 걸렀다 → 이 차에서는 양방향으로 본다 (같은 자리에 내 방향 카메라가 따로 있으면 고치지 않는다)
  //   route  길안내 경로 위로 보지 않았다(경로선 15~40m·이름 다름·고속도로·높이 거르기) → 이 차에서는 경로 위로 본다
  // 후보가 없거나 까닭을 모르면 '내가 신고한 단속 지점'을 만든다. 고침과 새 지점은 기기 번호와 함께 /fix 로 보낸다(아래 /fixes)
  const camFixes = new Map();   // key → Set(kind) (이 기기)
  const sharedFixes = new Map();   // key → Map(kind → src 'op'|'auto') (모든 사용자: /fixes. v175: auto = 확인 전 자동 반영)
  const sharedSpots = [];
  try { for (const [k, kind] of JSON.parse(store.get('camFix') || '[]')) { if (!camFixes.has(k)) camFixes.set(k, new Set()); camFixes.get(k).add(kind); } } catch (e) { /* 없음 */ }
  function saveCamFixes() {
    const list = [];
    camFixes.forEach((ks, k) => ks.forEach((kind) => list.push([k, kind])));
    store.set('camFix', list.length ? JSON.stringify(list.slice(-200)) : null);
  }
  const camKey = (c) => c[0] + ',' + c[1];
  function applyCamFixes() {
    if (!cams.loaded) return;
    const base = cams.userBase != null ? cams.userBase : cams.rows.length;
    for (let i = 0; i < base; i++) {
      const c = cams.rows[i], k = camKey(c), a = camFixes.get(k), b = sharedFixes.get(k);
      if (!a && !b && !c.fixed) continue;
      const has = (kind) => (a && a.has(kind)) || (b && b.has(kind));
      if (has('dir')) c.e2 = 1;
      else if (c.fixed && c.e2Orig != null) c.e2 = c.e2Orig;
      if (has('dir') && c.e2Orig == null) c.e2Orig = 0;
      c.fixRoute = has('route');
      c.forceWanted = has('signal');
      c.fixed = !!(a || b);
      // v175: 이 카메라를 바꾼 고침이 운영자 확인 전 자동 반영뿐이면(이 차에서 직접 고친 것 말고) 카드에 '사용자 제보'
      c.crowd = !!b && [...b.entries()].some(([kind, src]) => src === 'auto' && !(a && a.has(kind)));
    }
    nav.routeCams = null;
  }
  const devId = (() => {
    let d = store.get('devId');
    if (!d || !/^[a-z0-9]{8,24}$/.test(d)) { d = Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-6); store.set('devId', d); }
    return d;
  })();
  // 진단: 돌려주는 값 [{ i, c, why, d, ago }] (가장 그럴듯한 것부터)
  function diagnoseMiss() {
    const base = cams.userBase != null ? cams.userBase : (cams.rows || []).length;
    if (!cams.loaded || trace1.length < 2) return [];
    const now = Date.now(), seen = new Map();
    const look = (p, h, ago, ahead) => {
      for (const it of camsNear(p.lat, p.lng, 45)) {
        if (it.i >= base || seen.has(it.i)) continue;
        const c = it.c;
        if (c[3] === 4) continue;   // 주정차
        const d = Math.min(it.d, haversine(p, camPt(c)));
        if (d > 40) continue;
        seen.set(it.i, { i: it.i, c, h, d: Math.round(d), ago, ahead });
      }
    };
    // 지나온 길 (끝에서부터 1.5km)
    let dist = 0;
    for (let k = trace1.length - 1; k >= 0; k--) {
      const q = trace1[k], p = { lat: q[1], lng: q[2] };
      if (k < trace1.length - 1) dist += haversine(p, { lat: trace1[k + 1][1], lng: trace1[k + 1][2] });
      if (dist > 1500) break;
      look(p, q[4], Math.round((trace1[trace1.length - 1][0] - q[0]) / 1000), false);
    }
    // 앞쪽 600m (네이버가 먼저 알려 미리 누른 경우): 길안내 중이면 경로를 따라, 아니면 진행 방향으로
    const f = state.fix;
    if (f && state.heading !== null) {
      for (let s = 20; s <= 600; s += 20) {
        let p = null;
        if (nav.active && nav.pts && routeTrusted()) { const q = routePointAt(nav.along + s); if (q) p = q; }
        if (!p) p = aheadPt(f, state.heading, s);
        look(p, state.heading, -Math.round(s / Math.max(5, state.speedKmh / 3.6)), true);
      }
    }
    const res = [];
    for (const x of seen.values()) {
      const said = camState.saidById.get(x.i);
      if (said && now - said.t < 180000) continue;   // 이미 경고 칸에 올랐던 카메라
      const c = x.c, h = x.h;
      let why = 'other';
      // v187: 길안내 경로가 고속도로인 자리 옆의 일반도로 카메라는 알리지 않는 것이 맞다 — 고칠 것이 없다(숨김 풀기·양방향·경로 위 모두).
      // 경부 하행 신갈: '놓침'을 누르자 94초 전에 34m 옆으로 지난 신정로 어린이 30(상미사거리)에 '경로 위' 고침이 붙어 그 뒤 경부에서 떴다
      const sg = nav.active && nav.pts ? routeSegNear(camPt(c), 60) : null;
      if (sg && hwSideCam(c, sg.i, sg.at, sg.d)) why = 'other';   // v190: 빠른 길 옆 저속 카메라도
      else if (camFlag(c, h)) why = 'flag';
      else if (isSpeedCam(c) && !limitKnown(c)) why = 'nolimit';   // v179: 제한속도를 몰라 숨긴 카메라 — 고칠 것이 없다
      else if (!camWanted(c)) why = 'signal';
      else if (camHasDir(c) && h != null && angleDiff(c.eb, h) > CAM_DIR_TOL) {
        // 같은 자리(30m)에 내 방향 카메라가 따로 있으면 이 행은 반대쪽 것이다
        const twin = camsNear(c[0], c[1], 30).some((y) => y.i !== x.i && y.i < base && (!camHasDir(y.c) || angleDiff(y.c.eb, h) <= CAM_DIR_TOL));
        why = twin ? 'twin' : 'dir';
      } else if (nav.active && nav.routeCams && !nav.routeCams.has(c)) why = 'route';
      if (why === 'twin') continue;
      res.push(Object.assign(x, { why }));
    }
    const rank = { flag: 0, signal: 1, route: 2, dir: 3, other: 4, nolimit: 4 };
    return res.sort((a, b) => rank[a.why] - rank[b.why] || Math.abs(a.ago) - Math.abs(b.ago) || a.d - b.d);
  }
  const FIX_TEXT = {
    flag: '신고로 숨겨 둔 카메라였어요. 다시 알리게 했어요.',
    signal: '신호 전용이라 알리지 않던 카메라였어요. 이 카메라는 알릴게요.',
    dir: '카메라 방향이 반대로 돼 있었어요. 이 차에서는 양쪽 방향 모두 알릴게요.',
    route: '경로 밖으로 보던 카메라였어요. 이 차에서는 경로 위로 볼게요.',
  };
  // 진단 결과를 이 차에 적용하고, 보낼 고침 목록과 화면 글자를 돌려준다
  function fixFromMiss() {
    const diag = diagnoseMiss(), top = diag.find((x) => x.why !== 'other' && x.why !== 'nolimit');
    const out = { diag: diag.slice(0, 5).map((x) => ({ cam: x.i, why: x.why, d: x.d, ago: x.ago })), items: [], text: '' };
    if (top) {
      const c = top.c, k = camKey(c);
      if (top.why === 'flag') { camNoMap.delete(k); saveCamNo(); }
      else { if (!camFixes.has(k)) camFixes.set(k, new Set()); camFixes.get(k).add(top.why); saveCamFixes(); applyCamFixes(); }
      out.items.push({ kind: top.why, k, lat: c[0], lng: c[1], h: top.h });
      out.text = FIX_TEXT[top.why];
      out.fixed = { cam: top.i, why: top.why };
      return out;
    }
    const m = addMySpot();
    if (m) out.items.push({ kind: 'spot', lat: m.lat, lng: m.lng, h: m.h });
    out.text = !m ? '' : m.lim > 0 ? '새 단속 지점으로 저장했어요. 다음에 같은 방향으로 지나면 미리 알려 드릴게요.'
      : '새 단속 지점으로 저장했어요. 제한속도를 몰라 아직 알리지 않아요' + (isOp() ? '(설정 · 내 신고).' : '.');   // v341: '내 신고' 목록은 운영자 차에서만 보인다
    return out;
  }
  // 고침을 기기 번호와 함께 보낸다 (예전 길안내 서버는 405: 그냥 넘어간다)
  // v172: 운영자 토큰이 있으면 모든 사용자에게 바로, 없으면 서버에 후보로만 쌓인다. '신고 위치 보내기'를 끄면 보내지 않는다
  function sendFixes(items) {
    if (!items.length || sendOff(false) || !prefs.share) return;
    try { fetch(proxyUrl() + '/fix', { method: 'POST', body: JSON.stringify({ dev: devId, items }), headers: authHeaders({ 'Content-Type': 'application/json' }) }).catch(() => {}); } catch (e) { /* 없이 */ }
  }
  // 모든 사용자 고침 (길안내 서버 /fixes): 운영자 토큰으로 보냈거나 운영자가 확인한 것(op), 서로 다른 운전자 3명 넘게 보내 자동 반영된 것(auto, v175).
  // 앱을 열 때와 30분마다
  async function loadSharedFixes() {
    if (botLike) return false;
    try {
      const r = await fetch(proxyUrl() + '/fixes', { cache: 'no-store' });
      if (!r.ok) return false;
      const j = await r.json();
      if (!j || !Array.isArray(j.items)) return false;
      sharedFixes.clear(); sharedSpots.length = 0;
      for (const it of j.items) {
        const src = it.src === 'auto' ? 'auto' : 'op';   // 예전 서버는 src 가 없다 = 운영자 고침
        if (it.kind === 'spot') sharedSpots.push(Object.assign({}, it, { src }));
        else if (it.k && it.kind !== 'flag') {
          if (!sharedFixes.has(it.k)) sharedFixes.set(it.k, new Map());
          const m = sharedFixes.get(it.k);
          if (m.get(it.kind) !== 'op') m.set(it.kind, src);
        }
      }
      applyCamFixes(); applyUserSpots();
      return true;
    } catch (e) { return false; }
  }
  // 신고 지점의 상태: 같은 자리(60m)·방향에 진짜 단속 자료가 있으면 'data', 모든 사용자 목록에 있으면 'driver', 다른 날 두 번 넘게면 'twice', 아니면 'mine'
  function mySpotStatus(m) {
    if (cams.loaded) {
      const base = cams.userBase != null ? cams.userBase : cams.rows.length;
      for (const it of camsNear(m.lat, m.lng, 60)) {
        if (it.i >= base || !isSpeedCam(it.c)) continue;
        if (m.h == null || !camHasDir(it.c) || angleDiff(it.c.eb, m.h) <= 50) return 'data';
      }
    }
    if (!(m.lim > 0) && !(spotLimit(m, m.rn) > 0)) return 'nolimit';   // v179: 제한속도를 몰라 알리지 않는 지점
    if (driverSpots.rows.some((d) => sameSpotAhead(m, { lat: d[0], lng: d[1], h: d[2] }))) return 'driver';
    const sh = sharedSpots.find((d) => sameSpotAhead(m, d));
    if (sh) return sh.src === 'auto' ? 'crowd' : 'driver';
    return m.days.length >= 2 ? 'twice' : 'mine';
  }
  // 단속 자료가 없을 때 주행 중이면 작은 표시 (소리 꺼짐 표시와 같은 모양, 그 밑)
  let camStatusEl = null;
  function renderCamStatus() {
    const txt = !prefs.cams ? '' : cams.failed ? '단속 카메라 자료 없음 · 다시 받는 중' : cams.mobileMissing ? '박스형·이동식 단속 자료 빠짐 · 다시 받는 중' : '';
    const want = !!txt && (nav.active || (state.speedKmh || 0) >= 5);
    if (!want) { if (camStatusEl) camStatusEl.hidden = true; return; }
    if (!camStatusEl) {
      camStatusEl = document.createElement('div');
      camStatusEl.className = 'soundpill campill';
      camStatusEl.id = 'camStatus';
      $('#map').appendChild(camStatusEl);
    }
    camStatusEl.textContent = txt;
    camStatusEl.hidden = false;
  }
  function camsNear(lat, lng, radius) {
    const out = [];
    if (!cams.loaded) return out;
    const cy = Math.floor(lat / CELL), cx = Math.floor(lng / CELL);
    const ry = Math.ceil(radius / 1110), rx = Math.ceil(radius / 880);
    const me = { lat, lng };
    for (let dy = -ry; dy <= ry; dy++) {
      for (let dx = -rx; dx <= rx; dx++) {
        const a = cams.grid.get((cy + dy) + ':' + (cx + dx));
        if (!a) continue;
        for (const i of a) {
          const c = cams.rows[i];
          const d = haversine(me, { lat: c[0], lng: c[1] });
          if (d <= radius) out.push({ i, c, d });
        }
      }
    }
    return out;
  }

  const camState = { target: null, passed: new Map(), saidById: new Map(), section: null, markerAt: null, lastOverBeep: 0 };
  // 카메라를 지나간 뒤 경고를 유지하는 거리 (데이터 좌표와 실제 단속 지점이 15m 안팎 다르다)
  const CAM_HOLD = 30;
  // 후면 단속 카메라는 지나간 차의 뒤를 찍으므로 기둥을 지난 뒤가 단속 지점이다: 더 길게 경고를 유지한다
  // v264 (keys 2026-11-26 네이버 확인, 올림픽로·용구대로 '60 후면단속'): 네이버는 지난 뒤 '후면단속 중'을 약 80~120m 더 보인다 → 60 → 100m
  // v270 (keys 마북 남행 25m 마다 낮·밤 80장): 네이버는 기둥에서 +125m 까지 '후면단속 중', +150m 에는 다음 카메라 → 130m
  const REAR_HOLD = 130;
  // 11번째 값(flags): 1 후면 단속, 2 박스형 (둘 다 원본에 없어 직접 확인한 것만)
  const isRear = (c) => ((c[10] | 0) & 1) === 1;
  const isBox = (c) => ((c[10] | 0) & 2) === 2;
  // 신호(신호 전용·신호·과속) 카메라는 교차로 정지선 근처라 옆을 지나는 순간(2m 지나면) 바로 경고를 내린다.
  // v118 (요청 '신호 25m만 더 오차범위 줄이고')은 지나간 뒤 유지 거리만 30m → 5m 로 줄였는데, '지나갔다'는 판정이
  // '가장 가까웠던 거리보다 10m 더 멀어지고 카메라가 뒤에 있을 때'라 1초마다 오는 위치로는 시속 60km 에서
  // 여전히 카메라를 20~30m 지나서야 꺼졌다 (2026-11-15 요청 '오차 25 미터를 늘리지 말고 줄여 줘야 해').
  // v121: 경로 위 거리(길안내 중) 또는 진행 방향으로 잰 앞뒤 거리로 판정하고, 다음 위치가 오기 전에 지나갈 거리면 그 시각에 끈다
  const SIGNAL_PAST = 2;
  const isSignalCam = (c) => (c[3] === 2 || c[3] === 3) && !isRear(c);
  // v271 (운전자 '구간 단속 시작할 때 통과 말고 시작으로'): 구간단속 시작 카메라는 지난 뒤 '시작', 60m 동안 (네이버 수도권제1순환 판교 100 구간 시작:
  //   +55m 까지 시작 배지, +97m 에는 없음 — keys 판교JC_외곽북행_구간)
  const SEC_START_HOLD = 60;
  const isSecStart = (c) => c[4] === 1 && !spotUnchecked(c);
  const camHold = (c) => (isRear(c) ? REAR_HOLD : isSignalCam(c) ? 0 : isSecStart(c) ? SEC_START_HOLD : CAM_HOLD);
  // v289 (운전자 '과속 단속이 지나 갔는데도 계속 속도가 떠 있는 경우가 있어서 이건 확실하게 안뜨게 해줘야 해 지나가면 그냥 신호 과속 표시를 꺼 줘야'):
  //   보통 카메라의 '통과'는 30m 또는 2초 중 먼저 오는 때까지만. 지나는 순간 그 카메라에 묶인 빨간 과속 강조·속도 줄·과속 경고음은 끈다.
  //   후면단속(지난 뒤가 단속 자리, '후면단속 중' 130m)과 구간단속(구간 칸)은 그대로
  const CAM_HOLD_MS = 2000;
  const camLive = (tg) => !!tg && (!tg.after || isRear(tg.c));
  // 카메라 행: [lat, lng, limit, kind, sec, len, zone, road, rtype, dir(, flags)]
  // kind: 1 과속, 2 신호 전용, 3 과속+신호, 9 구간/기타 · rtype: 1 고속국도, 3 일반국도, 4 지방도, 5 시도, 6 기타
  // 8 이동식: 경찰청 공개 데이터는 고정식만 담고 있어 지금은 없다. 이동식 위치 데이터가 생기면 kind 8 로 넣으면 파란색으로 뜬다
  const KIND_NAME = { 1: '과속단속', 2: '신호단속', 3: '신호·과속단속', 8: '이동식단속', 9: '구간단속' };   // v111: '구간단속'처럼 붙여 씀
  // 속도를 재는 카메라인지 (신호 전용은 제외. 단, 어린이보호구역은 안전을 위해 속도 단속으로 본다)
  const isSpeedCam = (c) => c[3] !== 2 || c[6] === 2;
  // 경고할 카메라인지: 신호 전용은 설정에서 켰을 때만
  // v179 (2026-11-20 운전자 '물음표 나오는 과속단속은 안 나오게 해 주라. 차라리 그게 더 헷갈린다'): 제한속도를 모르는 과속 카메라
  // (이동식 제한 0, 제한을 못 채운 신고 지점)는 경고 카드·지도·다음 단속·음성 어디에도 내지 않는다. 구간단속 시작·끝은 자료에서 채우므로 그대로
  const limitKnown = (c) => c[2] > 0 || c[4] === 1 || c[4] === 2;
  const camWanted = (c) => (isSpeedCam(c) ? limitKnown(c) : prefs.signalCams || !!c.forceWanted);   // v171: '놓침' 진단으로 알리게 한 신호 전용
  // 음성으로 읽는 이름: '과속'이라는 말은 빼고 '단속 카메라'로 (v122, 2026-11-15 밤 '속도 초과라는 말 없애줘 놀란다 자꾸').
  // 화면 글자(camLabel)는 그대로
  // v251 구간단속 중간 합류 (2026-11-25 운전자 '시작점 뒤에서 들어오면 구간단속은 해당 안 됨'; keys 세션 네이버 확인: 신갈동 → 수원신갈IC 로
  //   경부 상행 신갈→죽전 110 구간 시작 뒤에 들어오면 구간 카드·평균 속도·남은 구간 없이 끝 카메라(#22040)를 보통 지점 카메라
  //   '110 과속단속'으로만 알린다 — 배지 94장에 '구간'이 한 번도 없음): 구간이 열려 있지 않은데 만난 구간 끝 카메라는 지점 과속 카메라다.
  //   이름·종류 띠·음성·표지 그림(빨간 원 110 + 노란 '과속단속')·제한속도·'다음 단속'이 모두 보통 과속 카메라와 같다
  const SEC_JOIN_RULE = true;
  const loneSecEnd = (c) => c[4] === 2 && !camState.section;
  function camSpoken(c) {
    if (spotUnchecked(c)) return '신고된 단속 지점';
    if (loneSecEnd(c)) return '단속 카메라';
    if (c[4] === 1) return '구간단속 시작';
    if (c[4] === 2) return '구간단속 끝';
    const zone = c[6] === 2 ? '어린이보호구역 ' : c[6] === 1 ? '노인보호구역 ' : '';
    // v264: 후면 카메라는 종류(신호·과속이어도)와 상관없이 '후면단속 카메라' (네이버 배지 '60 후면단속')
    if (isRear(c)) return zone + '후면단속 카메라';
    // v278 (부모 세션: 네이버는 '박스형'이라고 말한다): 박스형 부스는 '박스형 단속 카메라'
    const what = c[3] === 2 || c[3] === 3 ? '신호 단속 카메라' : c[3] === 8 ? '이동식 단속' : c[3] === 9 ? '구간단속' : isBox(c) ? '박스형 단속 카메라' : '단속 카메라';
    return zone + what;
  }
  function camLabel(c) {
    if (spotUnchecked(c)) {
      const who = c.who === 'mine' ? '내가 신고한' : c.who === 'crowd' ? '사용자 제보' : '운전자 신고';   // v169: 제한속도 모름 · v175 확인 전 자동 반영
      // v194: 네이버로 확인한 운전자 지점은 종류까지 ('운전자 신고 신호·과속단속', '운전자 신고 후면단속')
      if (isRear(c)) return who + ' ' + (c[3] === 3 ? '신호·과속 ' : '') + '후면단속';
      if (c[3] === 3) return who + ' 신호·과속단속';
      if (c[3] === 8) return who + ' 이동식 단속';   // v204
      return who + ' 단속 지점';
    }
    let s = loneSecEnd(c) ? '과속단속' : c[4] === 1 ? '구간단속 시작' : c[4] === 2 ? '구간단속 끝' : (KIND_NAME[c[3]] || '단속 카메라');
    if (c[6] === 2) s = '어린이보호구역 ' + (c[3] === 2 ? '단속' : s);
    else if (c[6] === 1) s = '노인보호구역 ' + s;
    if (isRear(c)) s = (c[6] === 2 ? '어린이보호구역 ' : c[6] === 1 ? '노인보호구역 ' : '') + '후면단속';   // v264: 네이버 배지처럼 '후면단속' (신호·과속이어도)
    if (isBox(c)) s = '박스형 ' + s;                        // 예: '박스형 과속단속' (2026-11-14 팔당 제보)
    return s;
  }
  // v191 (2026-11-23 운전자 '아이콘이나 UI … 네이버지도가 가장 정확해'): 경고 카드 종류 띠의 짧은 이름과 색 (네이버 길안내 배지처럼).
  // 노란 띠: 과속단속·신호과속·신호단속·구간단속·박스형. 흰 띠: 이동식·신고 지점. 보호구역은 따로 뜨는 주의 표지가 알린다
  function camShort(c) {
    if (spotUnchecked(c)) return c.who === 'mine' ? '내 신고 지점' : c.who === 'crowd' ? '제보 지점' : '신고 지점';
    if (loneSecEnd(c)) return '과속단속';
    if (c[4] === 1) return '구간단속 시작';
    if (c[4] === 2) return '구간단속 끝';
    if (isBox(c)) return '박스형';
    if (c[3] === 8) return '이동식';
    if (isRear(c)) return '후면단속';   // v264: 네이버 '60 후면단속' (검은 띠)
    if (c[3] === 3) return '신호과속';
    if (c[3] === 2) return '신호단속';
    return '과속단속';
  }
  const camBand = (c) => (spotUnchecked(c) || c[3] === 8 ? 'white' : isRear(c) ? 'black' : 'yellow');   // v264: 후면단속은 검은 띠 (네이버)
  // v192 (운전자 '이런거는 ai 아틀라스로 만들고'): 단속 표지 그림 칸 — 신호(·과속)는 신호등, 이동식·박스형·신고 지점은 파란 테, 나머지는 카메라
  function camSignSlot(c) {
    if (c[3] === 2 || c[3] === 3) return 'cam_signal';
    if (c[3] === 8 || isBox(c) || spotUnchecked(c)) return 'cam_mobile';
    return 'cam_speed';
  }
  // 고른 AI 표지 그림: 숫자까지 그린 칸(cam_speed_110 …, 운전자 'AI로 만들어봐 그리고 110을 저기 규격에 잘 맞춰주고')이 있으면 그것(num),
  // 없으면 숫자 없는 틀(cam_speed …)에 숫자를 얹는다. noNum: '?'·'신호' 처럼 숫자가 아닌 글을 얹을 때. 없으면 null
  function camSignImg(c, noNum) {
    const base = camSignSlot(c), fn = !noNum && c[2] > 0 ? ICON_PICKS[base + '_' + c[2]] : null, f = fn || ICON_PICKS[base];
    return f ? { url: 'url("' + APP_BASE + 'img/ai/' + f + '?v=' + APP_VERSION + '")', num: !!fn } : null;
  }
  const camRoad = (c) => (cams.roads && c[7] >= 0 ? cams.roads[c[7]] : '') || '';
  // v157: '서울외곽순환고속도로'(경찰청 카메라 자료의 옛 이름)는 '수도권제1순환고속도로'(2020년 바뀐 이름, 네이버 경로 구간)와 같은 길
  // v165 (2026-11-20 2차 점검 C): 표기 차이를 맞춘다 — 경찰 '분당-수서간고속화도로'·'분당-수서간도시고속화도로', 네이버 '분당수서간도시고속화도로',
  // 도로명 '분당수서로' / '동부간선도로' 대 '동부간선로' / '구리-포천고속도로' / '수도권제1순환' 대 '수도권1순환' / '고속국도'
  const roadKey = (s) => {
    let k = String(s || '').replace(/[\s\-·ㆍ.]/g, '').replace(/\([^)]*\)/g, '').replace('서울외곽순환', '수도권제1순환').replace(/제(?=\d)/g, '');
    k = k.replace(/고속국도/g, '고속도로').replace(/간(?=(도시)?고속)/, '');
    // v391 (전국 투어 2026-12-22, 남진례IC 앞 북행 100 과속 — 네이버 배지 722→…→10m): 네이버 '남해제3고속도로지선' 대 자료 '남해3지선고속도로'
    k = k.replace(/고속도로지선$/, '지선고속도로');
    if (/(도시고속화도로|고속화도로|도시고속도로)$/.test(k)) return k.replace(/(도시고속화도로|고속화도로|도시고속도로)$/, '고속화');
    if (/고속도로$/.test(k)) return k.replace(/고속도로$/, '고속');
    return k.replace(/도로$/, '로');
  };
  // 두 도로 이름이 같은 도로를 가리키는지 (한쪽이 다른 쪽을 포함하면 같다고 본다). 도시고속화도로는 그 도로명('분당수서로')과도 같다
  function sameRoad(a, b) {
    const x = roadKey(a), y = roadKey(b);
    if (!x || !y) return false;
    if (x.indexOf(y) >= 0 || y.indexOf(x) >= 0) return true;
    const x2 = x.replace(/고속화$/, '로'), y2 = y.replace(/고속화$/, '로');
    return x2 === y2;
  }
  // 카메라의 두 이름(경찰 자료 도로 이름·OSM 길 이름) 중 하나라도 같으면 같은 도로
  const camNames = (c) => [camRoad(c), c.on || ''].filter(Boolean);
  const sameCamRoad = (rn, c) => camNames(c).some((n) => sameRoad(rn, n));
  // 둘 다 구체적인 이름이 있는데 카메라의 어느 이름과도 다르면 다른 도로
  const camRoadDiffers = (rn, c) => specificRoad(rn) && camNames(c).some(specificRoad) && !sameCamRoad(rn, c);
  // 고속국도(도시고속도로·고속화도로 빼고)인지
  const isExpwyName = (n) => /고속도로|고속국도/.test(n || '') && !/도시고속|고속화/.test(n || '');
  // 빠른 길(고속도로·도시고속도로·고속화도로·자동차전용 순환·간선로): 고가·지하 구분 안내가 없는 곳
  // v306: '인천항고가도로'·'XX고가차도' 같은 고가 본선도 신호 없는 빠른 길이다
  const isFastRoad = (n) => /고속|순환로|간선|강변북로|올림픽대로|자동차전용|고가도로|고가차도/.test(n || '');
  // 이 카메라가 고속도로(경로가 달리는 그 고속도로 rn 포함) 위인지. 이름을 모르면 예전 규칙(고속국도이거나 제한 80 이상)
  function camOnExpwy(c, rn) {
    if (c[8] === 1) return true;
    const ns = camNames(c).filter(specificRoad);
    if (ns.length) return ns.some((n) => isExpwyName(n) || (rn && sameRoad(rn, n)));
    return c[2] > 70;
  }
  // '19번 국도', '국도1', '국지도70', '지방도333', '국도 제3호선', '고속도로' 처럼 노선 번호·종류만 있는 이름은
  // 실제 도로명(북한강로 등)과 비교할 수 없다 (같은 길이어도 이름이 달라 진짜 카메라를 숨기게 됨)
  const GENERIC_ROAD = /^(\d+번\s*)?(일반국도|국도|국가지원지방도|국지도|지방도|고속도로|고속국도|시도|군도|구도|기타)(\s*제?\s*\d+\s*(호선|번)?)?$|\d+\s*호선$/;
  const specificRoad = (s) => !!s && !GENERIC_ROAD.test(String(s).trim());
  // 둘 다 구체적인 도로명인데 서로 다르면 다른 도로 (하나라도 모르면 다르다고 단정하지 않는다)
  const roadsDiffer = (a, b) => specificRoad(a) && specificRoad(b) && !sameRoad(a, b);
  // 경로 위 지점(점 번호)에 해당하는 도로 이름 (길찾기 응답의 주요 도로 구간 정보)
  function routeRoadAt(idx) {
    const secs = nav.route && nav.route.sections;
    if (!secs) return '';
    for (const s of secs) if (idx >= s.i && idx <= s.i + Math.max(1, s.n) - 1) return s.name || '';
    return '';
  }
  // v264: 구간 이름이 빈 자리(지하도로·고가에서 네이버가 비움)인데 바로 앞 구간과 바로 뒤 구간 이름이 같고 그 사이가 2km 안이면 그 이름
  function routeRoadBetween(idx) {
    const secs = nav.route && nav.route.sections;
    if (!secs || !nav.cum) return '';
    let prev = null, next = null;
    for (const sc of secs) {
      const e = sc.i + Math.max(1, sc.n) - 1;
      if (e < idx && (!prev || e > prev.e)) prev = { name: sc.name || '', e };
      if (sc.i > idx && (!next || sc.i < next.i)) next = { name: sc.name || '', i: sc.i };
    }
    if (!prev || !next || !prev.name || prev.name !== next.name) return '';
    const last = nav.cum.length - 1;
    return nav.cum[Math.min(next.i, last)] - nav.cum[Math.min(prev.e, last)] <= 2000 ? prev.name : '';
  }
  // v365: 경로 거리 at (점 번호 idx) 에서 SEC_EDGE 안에 그 구간의 시작·끝이 있으면, 경계 건너편 자리의 구간 이름들 ('' = 이름 없는 자리). 없으면 null.
  //   네이버 경로의 구간 이름은 긴 주요 도로에만 붙고 경계가 수십 m 씩 어긋난다 (고가 진입 안내 지점부터 다음 길 이름, 출구를 나온 뒤에도 앞 길 이름)
  const SEC_EDGE = 80;
  function secEdgeNear(idx, at) {
    const secs = nav.route && nav.route.sections;
    if (!secs || !nav.cum) return null;
    const last = nav.cum.length - 1, endOf = (s) => s.i + Math.max(1, s.n) - 1;
    let cur = null;
    for (const s of secs) if (idx >= s.i && idx <= endOf(s)) { cur = s; break; }
    if (!cur) return null;
    const nameAt = (k) => { for (const s of secs) if (s !== cur && k >= s.i && k <= endOf(s)) return s.name || ''; return ''; };
    const out = [];
    if (cur.i > 0 && at - nav.cum[Math.min(cur.i, last)] <= SEC_EDGE) out.push(nameAt(cur.i - 1));
    if (endOf(cur) < last && nav.cum[Math.min(endOf(cur), last)] - at <= SEC_EDGE) out.push(nameAt(endOf(cur) + 1));
    return out.length ? out : null;
  }
  // v367: 점 번호 idx 가 든 구간 안에서, 경로 거리 at 앞의 마지막 도시고속도로 진입·출구 안내(59·68 진입, 60·69 출구)가 출구인가
  const CITY_IN = new Set([59, 68]), CITY_OUT = new Set([60, 69]);
  function pastCityExitInSec(idx, at) {
    const secs = nav.route && nav.route.sections;
    if (!secs || !nav.cum) return false;
    const last = nav.cum.length - 1;
    let cur = null;
    for (const s of secs) if (idx >= s.i && idx <= s.i + Math.max(1, s.n) - 1) { cur = s; break; }
    if (!cur) return false;
    const s0 = nav.cum[Math.min(cur.i, last)];
    let out = false;
    for (const g of nav.guides || []) {
      if (!CITY_IN.has(g.t) && !CITY_OUT.has(g.t)) continue;
      const m = nav.cum[Math.min(g.i, last)];
      if (m < s0 || m > at) continue;
      out = CITY_OUT.has(g.t);
    }
    return out;
  }
  // v372: 점 번호 idx 가 든 구간이 도시고속도로 진입 안내(30m 안)에서 시작하고, 경로 거리 at 이 그 시작 500m 안이며 그 사이에 다른 도시고속도로 진입·출구 안내가 없고,
  //   at 앞 150m 안에 갈림·고가 진입 같은 다음 안내가 있는가 — 이름은 벌써 빠른 길이지만 본선에 오르기 전 연결로 위
  function onEntryConnector(idx, at) {
    const secs = nav.route && nav.route.sections;
    if (!secs || !nav.cum) return false;
    const last = nav.cum.length - 1;
    let cur = null;
    for (const s of secs) if (idx >= s.i && idx <= s.i + Math.max(1, s.n) - 1) { cur = s; break; }
    if (!cur) return false;
    const s0 = nav.cum[Math.min(cur.i, last)];
    if (at - s0 > 500) return false;
    let entry = false, ahead = false;
    for (const g of nav.guides || []) {
      const m = nav.cum[Math.min(g.i, last)], city = CITY_IN.has(g.t) || CITY_OUT.has(g.t);
      if (city && Math.abs(m - s0) <= 30) { if (CITY_IN.has(g.t)) entry = true; else return false; }
      else if (city && m > s0 && m <= at) return false;
      else if (!city && g.t !== 87 && g.t !== 88 && m > at && m - at <= 150) ahead = true;
    }
    return entry && ahead;
  }
  // v365: 점 번호 idx 의 구간이 경로 거리 at 보다 SEC_EDGE 안쪽 뒤에서, 고가·지하차도 진입 안내 지점(15m 안)에서 시작하는가
  function secStartsAtSep(idx, at) {
    const secs = nav.route && nav.route.sections;
    if (!secs || !nav.cum) return false;
    const last = nav.cum.length - 1;
    let cur = null;
    for (const s of secs) if (idx >= s.i && idx <= s.i + Math.max(1, s.n) - 1) { cur = s; break; }
    if (!cur) return false;
    const s0 = nav.cum[Math.min(cur.i, last)];
    if (at < s0 || at - s0 > SEC_EDGE) return false;
    return (nav.guides || []).some((g) => GRADE_SEP.has(g.t) && Math.abs(nav.cum[Math.min(g.i, last)] - s0) <= 15);
  }
  // 경고를 시작하는 거리 (카메라가 서 있는 도로 기준):
  //   고속도로(고속국도) 3km · 고속화도로(제한 80 이상: 도시고속도로·자동차전용도로 등) 1km · 일반도로 400m
  // 첫 음성 안내는 고속도로만 2km 에서, 나머지는 경고 시작과 함께 한다
  function alertRange(c) { return isUserSpot(c) ? (c[8] === 1 ? 1000 : 500) : c[8] === 1 ? 3000 : c[2] >= 80 ? 1000 : 400; }
  function voiceRange(c) { return c[8] === 1 ? 2000 : alertRange(c); }
  const CAM_SCAN = 3000; // 가장 긴 경고 거리

  // 반대편 차로 카메라 거르기: 한국은 우측통행이라 내 방향을 찍는 카메라는 오른쪽 길가(또는 머리 위)에 선다.
  // 한 방향만 찍는 카메라(데이터의 도로노선방향 상행/하행)가 내 진행 방향 왼쪽으로 이만큼 넘게 떨어져 있으면
  // 반대편 차로용으로 본다.
  const OPP_SIDE = 8;
  const oneDir = (c) => c[9] === 1 || c[9] === 2;
  // ---- v123 단속 카메라 판정 (2026-11-15 밤 '하나하나 보지말고 전체적 개편이 필요해') ----
  // 카메라마다 찍는 진행 방향(c.eb, 0~359°, 모르면 -1. c.e2 = 1 이면 양방향)과 그 차로 위 점(c.sl, c.sg)을
  // tools/osm_cams.py 가 OSM 도로망에 붙여 정해 둔다 (우측통행이라 카메라는 자기가 찍는 차로의 오른쪽 길가에 선다.
  // 원본 설치장소 'A→B' 와 확인: 미키주유소앞(장애인복지관→서부경찰서) 남행, 장애인복지관 앞(서부경찰서→풍덕천) 북행 등).
  // 그래서 판정은 한 규칙:
  //   그 차로 위 점이 내 경로선(길안내) 또는 예측한 앞길(길안내 없음) 옆 CAM_TOL 안이고, 찍는 방향이 그 자리 내 진행 방향과
  //   CAM_DIR_TOL 안이면 내 카메라. 지하차도·고가로 교차로를 넘어가는 곳의 지상 카메라는 뺀다(camLevelOk).
  // 없앤 것: 한 방향 8m·양방향 10m 왼쪽 규칙, 넓은 길 40m·같은 이름 45m 허용, 11-14 '교차로는 양방향' 변환.
  // 허용 거리 40m → 15m (요청 '신호 25m만 더 오차범위 줄이고'. 경로선과 카메라 차로 위 점 사이 거리)
  const CAM_TOL = 15, CAM_DIR_TOL = 50, ROUTE_DIR_TOL = 35;   // v274: 길안내 경로 판정은 35°
  const camPt = (c) => ({ lat: c.sl != null ? c.sl : c[0], lng: c.sg != null ? c.sg : c[1] });
  const camHasDir = (c) => c.eb != null && c.eb >= 0 && !c.e2;
  // v237 (운전자 '그런 건 전국에 다 해당되는 건 알지?' — 교차로 카메라는 그 접근로를 달린 차에만): 양방향 카메라(e2)도 찍는 길의 축이 있다
  //   (eb 또는 eb+180). 예전엔 양방향이면 방향을 아예 안 봐서, 교차로에서 가로지르는 길의 양방향 카메라가 내 길에서 15m 안이면
  //   곧장 지나는 차에도 떴다. 찍는 방향들: 한 방향 [eb], 양방향 [eb, eb+180], 모름 null
  const camDirs = (c) => (c.eb != null && c.eb >= 0 ? (c.e2 ? [c.eb, (c.eb + 180) % 360] : [c.eb]) : null);
  const camDirOk = (c, brg) => { const ds = camDirs(c); return !ds || brg == null || ds.some((d) => angleDiff(d, brg) <= CAM_DIR_TOL); };
  // 층(c.lv): 1 지하차도 안, 2 고가 위, 4 지상 카메라 옆을 지하차도가 지나감, 8 고가가 지나감, 16 지하차도·고가 카메라 옆에 지상 길.
  // 경로가 그 자리에서 지하차도·고가로 들어가면(네이버 진입 안내) 지상 카메라(4·8)는 빼고, 지상으로 가면 지하·고가 카메라(16)는 뺀다
  // 경로 거리 s0 → s1 사이의 진행 방향
  function routeBearingAt(s0, s1) {
    const pa = routePointAt(Math.max(0, s0)), pb = routePointAt(Math.min(nav.total, s1));
    return pa && pb && haversine(pa, pb) > 3 ? bearing(pa, pb) : null;
  }
  function camLevelOk(c, at, rn, hw, rnGap, near, brg, hwReal) {
    const lv = c.lv | 0;
    if (!(lv & 28)) return true;
    const sep = gradeSepNear(at);
    // v365 (서울 투어 2026-12-17, 에뮬레이터 네이버 배지와 우리 경로 위 카메라를 코스마다 견줌 — 공공 자료에는 있는데 앱이 뺀 곳):
    //   (가) 진입 안내 지점보다 앞에 선 지상 카메라는 갈라지기 전에 지난다 — 남부순환로 북행 50 과속(외발산지하차도 진입 39m 앞, 네이버 71m 배지에
    //        '87m 지하차도 진입'), 봉천로 서행 50 과속(고가차도 진입 9m 앞), 화랑로 50 신호과속(고가차도 진입 258m 앞). 가까운 진입 안내가 모두
    //        카메라보다 5m 넘게 앞이면 남긴다. 안내 지점을 지난 카메라(지하차도 위 교차로 정지선 등)는 그대로 뺀다
    //   (나) 카메라 길 이름이 경로 구간 이름과 같고 그 이름이 지하도로·지하차도·터널·고가이면 그 길 안의 카메라다 — 서부간선지하도로 80 구간단속 시작
    //        (지하도로 진입 181m 뒤, 층 표시는 '지상 카메라 옆을 지하차도가 지남')
    if (lv & 12) {
      const cov = gradeSepCovers(at, lv);
      if ((sep || cov) && !(!cov && gradeSepOnlyAhead(at)) && !(rn && OWN_LEVEL_ROAD.test(rn) && sameCamRoad(rn, c))) return false;
    }
    // v165 (2026-11-20 전 카메라 가상 주행: 고가·지하 카메라 63대가 길안내 중에 모두 빠졌다 — 수도권1순환·평택시흥·내부순환로·강변북로 구간단속 등).
    // 네이버는 고속도로·도시고속도로 본선에서 고가·지하차도 안내를 주지 않는다. 경로 구간이 빠른 길이거나 카메라 길 이름이 구간과 같으면 남긴다
    // v365 (다): 구간 이름이 빈 자리 — 앞뒤 구간 이름(rnGap)이 있으면 그것으로, 그것도 없으면 카메라 차로 위 점이 경로선 6m 안이고 찍는 방향이
    //   경로와 20° 안일 때 남긴다 (여의동로 동행 50 신호과속: 다리 위 구간이라 층 16, 네이버 경로는 그 자리 구간 이름이 비어 있다. 네이버 배지 849→448→225→25m)
    if ((lv & 16) && !sep) return !!hw || (!!rn && (isFastRoad(rn) || sameCamRoad(rn, c))) ||
      (!rn && (rnGap ? (isFastRoad(rnGap) || sameCamRoad(rnGap, c)) : (near != null && near <= 6 && brg != null && camHasDir(c) && angleDiff(c.eb, brg) <= 20)));
    // v264 (keys 2026-11-26 네이버 확인, #22322 분당수서로 남행 60 신호·과속): 분당수서간도시고속화도로 남행으로 백현지하도로를 지나는데
    //   바로 위 일반도로(분당수서로) 신호 카메라가 20m 앞 경고로 떴다. 두 길이 10~20m 로 겹치고 방향도 같아 거리·방향으로는 못 가른다
    //   (경찰·OSM 이름 '분당수서로'도 고속화도로와 같은 길로 본다). 네이버는 고속화도로·지하도로 남행 앞뒤 700m 에 배지 없음.
    //   네이버는 빠른 길 본선에서 지하차도·고가 안내를 주지 않으므로(sep 없음), 경로가 신호 없는 빠른 길(고속도로·도시고속·고속화·간선·
    //   자동차전용)인데 그 자리를 지하차도·고가가 지나가는 지상 카메라(4·8)가 일반도로 카메라(신호·신호과속·저속·제한 70 미만, 이름도
    //   빠른 길이 아님)면 다른 층 길 카메라다
    //   네이버 경로는 지하도로·고가 구간에 구간 이름을 비우곤 한다(백현지하도로 1km) — 앞뒤 구간 이름이 같으면 그 이름(rnGap)으로 본다
    // v366 (서울 투어 2026-12-18): 구간 이름이 빈 자리에서 '빠른 길 위 카메라'(fastCam: 카메라 길 이름이 순환로 등이고 경로와 나란함)로 본 것은
    //   경로가 빠른 길이라는 뜻이 아니다. 네이버가 그 자리에서 '지하차도·고가차도 옆길' 안내(63·65·72·74)를 주면 경로는 지상 옆길로 간다 — 그때는
    //   지상 카메라를 빼지 않는다. 남부순환로 서행 50 과속(대치지하차도 오른쪽 옆길 안내 9m 뒤, 층 8, 구간 이름 빔, 네이버 배지 9번).
    //   옆길 안내가 없으면 그대로 뺀다 (남부순환로 동행 학여울역 50 신호과속 — 2026-12-16 탄천1교 우회전 뒤 네이버 배지 없음)
    const hwLv = hwReal === undefined ? hw : (hwReal || (hw && !sideGuideNear(at)));
    if ((lv & 12) && !sep && (hwLv || noSignalRoad(rn || rnGap)) && surfaceCam(c)) return false;
    return true;
  }
  const OWN_LEVEL_ROAD = /지하도로|지하차도|터널|고가/;
  const SIDE_GUIDES = new Set([63, 65, 72, 74]);   // 고가 옆길 · 지하차도 옆길
  function sideGuideNear(at) {
    const last = nav.cum.length - 1;
    return (nav.guides || []).some((g) => { if (!SIDE_GUIDES.has(g.t)) return false; const d = at - nav.cum[Math.min(g.i, last)]; return d >= -50 && d <= 150; });
  }
  const NO_SIGNAL_ROAD = /고속|간선|강변북로|올림픽대로|자동차전용/;
  const noSignalRoad = (rn) => !!rn && NO_SIGNAL_ROAD.test(rn);
  // v306: 신호 없는 빠른 길 구간(rn)에서 이름이 다른 일반도로 카메라 — 신호(2·3)·저속(50 이하)·보호구역만 (그런 길에는 신호·보호구역이 없고 제한도 60 이상).
  //   '순환로'는 내부순환로만 (청주 2순환로처럼 신호 있는 순환로의 교차로 카메라는 이름이 달라도 그대로 둔다)
  const NO_SIGNAL_FAST = /고속|간선|강변북로|올림픽대로|자동차전용|내부순환로|고가도로|고가차도/;
  // v352 (서울 투어 2026-12-16): 길 이름이 없는 신고·네이버 확인 지점도 — 일반도로에서(시속 70 아래로) 잡은 신호·저속 지점은 빠른 길 구간에서 아래층 길 것이다.
  //   화랑로 동행 40 후면단속(북부간선도로 고가 밑, 고가 경로선에서 7.6m) · 정릉로 50 신호과속(내부순환로 밑)을 넣으면서. 시속 70 넘게 잡은 지점(빠른 길 것)은 그대로
  const surfaceUserSpot = (c) => !!c.who && c[8] !== 1;
  const underFastRoad = (c, rn) => !!rn && NO_SIGNAL_FAST.test(rn) && (c[3] === 2 || c[3] === 3 || slowCam(c)) && (camNames(c).some(specificRoad) || surfaceUserSpot(c)) &&
    !sameCamRoad(rn, c) && !camNames(c).some(isFastRoad);
  const surfaceCam = (c) => (c[3] === 2 || c[3] === 3 || slowCam(c) || (c[2] > 0 && c[2] < 70)) && !camNames(c).some((n) => NO_SIGNAL_ROAD.test(n));
  // 굽은 길: 최근 주행 궤적이 휜 정도(곡률 k, 1m 당 라디안, + 는 오른쪽으로 굽음)로 앞길을 원호로 보고,
  // 거리 d 앞 지점이 놓일 방향(현 방향 + 원호의 현이 꺾인 각)을 구한다. 곧은 길이면 지금 방향 그대로
  const curv = { hist: [], k: 0 };
  function pathBearing(d) {
    if (state.heading === null) return null;
    const k = curv.k;
    if (!k || d > 800) return state.heading;
    const half = Math.asin(Math.min(1, d * Math.abs(k) / 2)); // 반지름 1/k 원에서 현 길이 d 의 꺾인 각
    return (state.heading + Math.sign(k) * toDeg(half) + 360) % 360;
  }
  // 앞길(원호) 기준 좌우 거리 (오른쪽 +, 왼쪽 -)
  function sideOf(f, c, d) {
    const pb = pathBearing(d);
    if (pb === null) return 0;
    const a = ((bearing(f, { lat: c[0], lng: c[1] }) - pb) % 360 + 540) % 360 - 180;
    return d * Math.sin(toRad(a));
  }
  // 지금 달리는 도로 이름(역지오코딩)과 카메라의 도로 이름이 같은지 (구체적인 도로명끼리만)
  const onSameRoadName = (c) => specificRoad(road.name) && sameRoad(road.name, camRoad(c));
  // 경로 선분 a→b 기준 p 의 좌우 거리 (오른쪽 +, 왼쪽 -)
  function sideOfSeg(p, a, b, dist) {
    const k = Math.cos(toRad(a.lat));
    const ax = (b.lng - a.lng) * k, ay = b.lat - a.lat, px = (p.lng - a.lng) * k, py = p.lat - a.lat;
    return (ax * py - ay * px) > 0 ? -dist : dist; // 외적이 + 면 왼쪽
  }

  // 길안내 경로를 카메라 판단에 믿고 써도 되는지: 경로 위이거나, 벗어난 지 2.5초가 안 됐을 때
  const ROUTE_OFF_MS = 2500, OFF_ROUTE_FREE_MS = 15000;
  function routeTrusted() {
    if (!(nav.active && nav.pts)) return false;
    if (nav.onRoute) return true;
    const t = state.fix ? state.fix.t : Date.now();
    return !!nav.offAt && t - nav.offAt < ROUTE_OFF_MS;
  }
  // 내가 달리는 도로의, 진행 방향 앞에 있는 카메라인지
  function isAhead(f, c, d, keep) { // keep: 이미 경고 중인 카메라를 계속 둘지 볼 때 (조금 느슨하게)
    if (!camWanted(c)) return false;
    // 길안내 중에는 안내하는 경로 위의 카메라만 (잠깐 경로를 벗어나도 다른 길 카메라는 알리지 않는다).
    // v161 (2026-11-20 점검): 경로를 2.5초 넘게 벗어나 있으면(다른 길로 듦·재탐색 실패·재탐색 대기) 경로 위치가 멈춰 있어
    // 실제로 달리는 길의 카메라를 하나도 못 알렸다 — 그때는 길안내가 없을 때처럼 진행 방향 앞에서 고른다
    if (nav.active && nav.pts && routeTrusted()) {
      if (camOnRouteAhead(c)) return !tooFastOnRoute(c);
      // v165 (2차 점검): 다시 찾은 경로는 차보다 최대 60m 앞에서 시작한다 — 그 사이 카메라는 새 경로에도 없으니 진행 방향으로 본다
      return !!nav.rerouted && nav.along < 80 && freeAhead(f, c, keep);
    }
    // v274 (운전자 '설정한 길안내가 있는데 한번씩 과속단속이 다른 일반길·밑길로 튀어'): 길안내 중 경로를 잠깐 못 믿는 때(출발해 경로에 오르기 전,
    //   재탐색·GPS 흔들림)는 직선 판정(freeAhead)으로 새 카메라를 잡지 않는다 — 보관함 주행 다시 돌리기에서 경로 290m 밖 신고 지점·130m 밖
    //   30 카메라가 이 틈에 떴다. 이미 경로로 잡은 카메라는 그대로 둔다. 경로 밖이 OFF_ROUTE_FREE_MS 넘게 이어지면 다른 길로 들어선 것으로 본다
    if (nav.active && nav.pts && !(nav.offAt && f.t - nav.offAt >= OFF_ROUTE_FREE_MS)) return !!keep && camOnRouteAhead(c);
    return freeAhead(f, c, keep);
  }
  // 길안내 없이: 진행 방향 앞(굽은 길이면 휘는 대로 예측한 앞길)의 내 도로 카메라
  function freeAhead(f, c, keep) {
    if (state.heading === null) return false;
    // v123: 카메라 차로 위 점이 예측한 앞길 옆 15m 안(멀수록 방향 오차만큼 조금 더)이고, 찍는 방향이 그 앞길 방향과 50° 안
    const p = camPt(c), dp = haversine(f, p), pb = pathBearing(dp);
    const dif = angleDiff(bearing(f, p), pb);
    if (dif > 60 && dp > 40) return false;
    // v165 (2차 점검 D): 옆 허용폭은 거리의 2%(유지 3%)만큼 넓히되 40m 까지 (3km 에서 75m 까지 넓어져 81m 옆 경부 '구간단속 끝'이 깜빡였다.
    // 15m 까지로 줄이면 굽은 고속도로에서 구간 시작을 638m 앞에서야 잡았다 — S27)
    const side = dp * Math.sin(toRad(Math.min(dif, 90)));
    if (side > CAM_TOL + Math.min(40, dp * (keep ? 0.03 : 0.02))) return false;
    // (지금 달리는 도로 이름으로 거르기는 하지 않는다: 고속도로 위에서도 역지오코딩이 옆 일반도로 이름을 주곤 해서, 굽은 고속도로의
    //  구간단속 시작을 638m 앞에서야 잡았다 — S27. 경찰 표기도 역지오코딩과 자주 다르다)
    // 고속도로 본선(시속 60 넘게)을 달리는 중이면 고속도로 카메라가 아닌 것(앞길에서 6m 넘게 비켜난 것)은 뺀다 (수도권1순환 위에서 밑 문정로 어린이 30)
    // v187 (2026-11-23 경부 하행 신갈 정체 50km/h): 제한 50 이하 카메라(어린이 30 등)는 느리게 가도 뺀다 — 고속도로에 그런 카메라는 없고,
    // 고속도로 카메라는 camOnExpwy 로 남는다. 나간 뒤 도로 이름이 늦게 바뀌는 15초 남짓은 앞길 6m 안 카메라만 남는다
    if (isExpwyName(road.name) && (state.speedKmh >= 60 || (c[2] > 0 && c[2] <= 50)) && side > 6 && !camOnExpwy(c, road.name)) return false;
    // v190: 이 속도로는 옆길 카메라 (도로 이름은 역지오코딩이 옆길 이름을 주곤 해서 쓰지 않는다)
    if (tooFastForCam(c, side, null)) return false;
    // v165 (2차 점검 G): 굽은 길은 그 자리의 진행 방향(현 방향 + 거리 × 곡률)으로도 본다 (100° 넘게 돈 고리 길 뒤의 카메라가 버려졌다)
    const tan = pathTangent(dp);
    if (!camDirOk(c, pb) && !camDirOk(c, tan)) return false;
    // v237 (교차로 카메라는 그 접근로를 달린 차에만, 전국): 교차로에서 꺾는 중에는 꺾어 들어가는 길의 정지선 카메라가 가까이(60m 안)
    //   같은 방향으로 보인다(60° 비스듬한 좌회전·중앙분리대 유턴). 카메라가 찍는 방향으로 재서 차보다 앞에 있어야 그 접근로를 달리는 것이다
    if (dp <= 60) {
      const ds = (camDirs(c) || []).filter((d) => [pb, tan].some((w) => w != null && angleDiff(d, w) <= CAM_DIR_TOL));
      if (ds.length && ds.every((d) => dp * Math.cos(toRad(angleDiff(bearing(f, p), d))) <= 0)) return false;
    }
    return true;
  }
  // v190: 길안내 경로 위로 잡힌 카메라인데 지금 속도로는 그 길일 수 없는지 (카메라 차로 위 점과 경로선 사이 거리로 본다)
  function tooFastOnRoute(c) {
    if (!(state.speedKmh > 0) || !(c[2] > 0) || state.speedKmh - c[2] < 45) return false;
    const at = camRouteAt(c);
    if (at === null) return false;
    const q = routePointAt(at);
    return !!q && tooFastForCam(c, haversine(camPt(c), q), routeRoadAt(routeSegAt(at)));
  }
  function pathTangent(d) {
    if (state.heading === null) return null;
    const k = curv.k;
    if (!k || d > 800) return state.heading;
    return (state.heading + Math.max(-180, Math.min(180, toDeg(k * d))) + 360) % 360;
  }
  // 경로 선분 i 위의 카메라인지 보고, 맞으면 경로 위 거리(m)를 돌려준다 (v123 규칙: 위 CAM_TOL·CAM_DIR_TOL·camLevelOk).
  // 설치장소에 'A→B'가 적힌 한 방향 카메라: 길안내 경로의 앞뒤 안내 문구로 방향을 가른다 (-1 반대 방향, 1 내 방향, 0 모름).
  // 좌표가 도로 한가운데라 좌우로 못 가르는 경우가 있다 (2026-11-14 하남 창우로 J2735 '(하남ic->팔당대교)' 60:
  // 팔당대교IC → 하남IC 로 가는데 떴다. 지나온 안내에 '팔당대교', 갈 안내에 '하남IC' → 반대 방향).
  // 안내 문구 'X에서 'Y, Z' 방면으로 …'의 X(그 안내 지점)는 지나온 안내면 뒤쪽, 갈 안내면 앞쪽이고, 'Y, Z'(방면)는 늘 앞쪽(가는 곳)이다
  // (2026-11-14 전국 점검: 전주→군산 새만금북로 '전주→군산' 카메라가 지나온 안내의 ''군산' 방면' 때문에 빠졌었다).
  // 뒤쪽에 B(카메라 방향의 끝)가 있거나 앞쪽에 A(시작)가 있으면 반대 방향. 앞뒤에 다 있으면 모름(그대로 알림)
  const ARROW_SPAN = 8000;
  function guideParts(g) {
    const t = String(g.s || '').replace(/\s+/g, '').toLowerCase();
    const q = t.match(/'[^']*'/g) || [];
    const m = t.match(/^(.*?)에서/);
    return { loc: m ? m[1] : (q.length ? '' : t), dirs: q.join('|') };
  }
  function arrowSays(c, at) {
    const ar = cams.arrows && cams.arrows.get(c);
    if (!ar || !nav.guides || !nav.guides.length) return 0;
    const last = nav.cum.length - 1;
    // 방면('Y, Z')은 가는 곳이지만, 지나온 안내 중에서는 바로 앞 것(지금 달리는 길을 정한 안내)의 방면만 쓴다.
    // (v120, 2026-11-15 보정동→성남: 3km 전 ''성남, 용인시청' 방면 좌회전'의 '용인시청' 때문에 분당수서로 '용인→분당경찰서' 80 카메라를
    //  반대 방향으로 보고 뺐다. 그 뒤 경기고속삼거리에서 ''수서, 금곡동' 방면'으로 이미 방향을 틀었다)
    let behind = '', ahead = '', lastDirs = '';
    for (const g of nav.guides) {
      const s = nav.cum[Math.min(g.i, last)];
      if (s < at - ARROW_SPAN || s > at + ARROW_SPAN) continue;
      const gp = guideParts(g);
      if (s < at - 30) { behind += '|' + gp.loc; lastDirs = gp.dirs; continue; }
      if (s > at + 30) ahead += '|' + gp.loc;
      ahead += '|' + gp.dirs;
    }
    ahead += '|' + lastDirs;
    const [a, b] = ar, has = (t, k) => t.indexOf(k) >= 0;
    const opp = (has(behind, b) && !has(ahead, b)) || (has(ahead, a) && !has(behind, a));
    const same = (has(behind, a) && !has(ahead, a)) || (has(ahead, b) && !has(behind, b));
    return opp && !same ? -1 : same && !opp ? 1 : 0;
  }
  // 길안내 경로에서 고속도로를 달리는 구간 [시작, 끝](경로 거리): 네이버 안내의 고속도로 진입(50·57·66)부터 출구(51·58·67)까지.
  // 경로 구간 이름(sections)은 긴 주요 도로에만 붙고 경로를 다시 받으면 빠지기도 해서, 이름이 없는 곳에서도 고속도로 위인지 안다
  // (2026-11-14 주행: 수도권제1순환고속도로 송파 거여동에서 바로 밑 문정로의 어린이보호구역 30 카메라가 떴다).
  // 경로 시작이 이미 고속도로 위면(진입 없이 출구가 먼저) 처음부터 그 출구까지
  const HW_IN = new Set([50, 57, 66]), HW_OUT = new Set([51, 58, 67]);
  function highwaySpans() {
    if (nav.hwSpansFor === nav.route && nav.hwSpans) return nav.hwSpans;
    const spans = [], last = nav.cum.length - 1;
    let start = null, seen = false;
    for (const g of nav.guides || []) {
      const s = nav.cum[Math.min(g.i, last)];
      if (HW_IN.has(g.t)) { if (start === null) start = s; seen = true; }
      else if (HW_OUT.has(g.t)) { if (start !== null || !seen) spans.push([start === null ? 0 : start, s]); start = null; seen = true; }
    }
    if (start !== null) {
      // v165 (2026-11-20 2차 점검 H): 진입 안내만 있고 출구 안내가 없으면(경부→한남대교, 서해안→서부간선처럼 이어지는 곳) 목적지까지 고속도로로 봐서
      // 그 뒤 일반도로 카메라가 모두 빠졌다. 경로 구간 이름이 고속도로가 아닌 구체적인 도로 이름으로 바뀌는 곳에서 끝낸다
      let end = nav.total;
      for (const sec of (nav.route && nav.route.sections) || []) {
        const s0 = nav.cum[Math.min(sec.i, last)];
        if (s0 <= start + 50) continue;
        if (specificRoad(sec.name) && !isExpwyName(sec.name)) { end = s0; break; }
      }
      spans.push([start, end]);
    }
    nav.hwSpans = spans; nav.hwSpansFor = nav.route;
    return spans;
  }
  const onHighwayAt = (at) => highwaySpans().some(([a, b]) => at >= a && at <= b);
  // 경로 거리 at 앞에서 마지막 고속도로 진입·출구 안내가 출구(OUT)인지. v157 (2026-11-17 14:01 송파IC 진출램프 끝 유턴):
  // 네이버 경로는 출구 연결로 끝(유턴 지점)까지 구간 이름을 '수도권제1순환고속도로'로 준다. 그래서 램프 끝 신호·과속 30 카메라
  // ('송파IC 진출램프')가 '고속도로 위 저속 카메라'로 빠지고, 유턴 뒤 위례중앙로 50 만 떴다. 출구 안내를 지났으면 이름만으로 고속도로라 하지 않는다
  function pastHwExit(at) {
    if (nav.hwEvFor !== nav.route || !nav.hwEv) {
      const ev = [], last = nav.cum.length - 1;
      for (const g of nav.guides || []) if (HW_IN.has(g.t) || HW_OUT.has(g.t)) ev.push([nav.cum[Math.min(g.i, last)], HW_OUT.has(g.t)]);
      nav.hwEv = ev; nav.hwEvFor = nav.route;
    }
    let out = false;
    for (const [s, o] of nav.hwEv) { if (s > at) break; out = o; }
    return out;
  }
  // v187: 경로의 이 자리(선분 i, 경로 거리 at)가 고속도로이고 카메라는 고속도로 카메라가 아닌지 (옆·아래 일반도로 카메라)
  function hwSideCam(c, i, at, side) {
    const rn = routeRoadAt(i);
    if (((isExpwyName(rn) && !pastHwExit(at)) || onHighwayAt(at)) && !camOnExpwy(c, rn)) return true;
    return side != null && fastSideCam(c, rn, side);
  }
  // v190 (2026-11-23 운전자 '정확히 우리 길이 아닌데 잡는 경우 확실하게 개선'): 빠른 길 옆의 저속 일반도로 카메라.
  // 고속도로만 거르던 것을 도시고속도로·고속화도로·자동차전용도로·간선로(올림픽대로·강변북로·분당수서 등)로 넓힌다.
  // 저속 카메라 = 제한 50 이하 또는 보호구역. 경로선에서 6m 넘게 비켜나 있고, 카메라 이름이 그 빠른 길과 같지도 빠른 길 이름도 아니면 옆길 카메라
  const slowCam = (c) => (c[2] > 0 && c[2] <= 50) || (c[6] | 0) > 0;
  function fastSideCam(c, rn, side) {
    if (!(side > 6) || !slowCam(c) || !isFastRoad(rn)) return false;
    return !sameCamRoad(rn, c) && !camNames(c).some(isFastRoad);
  }
  // v190: 지금 속도로는 그 카메라 길일 수 없는 경우 — 제한보다 시속 45 넘게 빨리 달리는데(어린이 30 옆을 75, 50 옆을 95)
  // 카메라가 내 길(경로선·예측 앞길)에서 6m 넘게 비켜나 있으면 옆길 카메라다. 역지오코딩이 고속도로 위에서 옆 일반도로 이름을 줄 때·
  // 길안내 경로 구간 이름이 비어 있을 때도 걸러진다. 고속도로 카메라와 내 길 이름과 같은 카메라는 그대로 둔다
  function tooFastForCam(c, side, rn) {
    if (!(side > 6) || !(c[2] > 0) || state.speedKmh - c[2] < 45) return false;
    if (c[8] === 1 || (rn && sameCamRoad(rn, c))) return false;
    return true;
  }
  // 경로에서 점 p 에 가장 가까운 선분 (m 미터 안이면 { i, d, at }, 없으면 null)
  function routeSegNear(p, m) {
    if (!(nav.pts && nav.pts.length > 1 && nav.cum)) return null;
    let best = null;
    for (let i = 0; i < nav.pts.length - 1; i++) {
      const pr = projectSeg(p, nav.pts[i], nav.pts[i + 1]);
      if (pr.dist <= m && (!best || pr.dist < best.d)) best = { i, d: pr.dist, at: nav.cum[i] + pr.t * (nav.cum[i + 1] - nav.cum[i]) };
    }
    return best;
  }
  function camAtSeg(c, i) {
    const p = camPt(c), a = nav.pts[i], b = nav.pts[i + 1];
    let pr = projectSeg(p, a, b);
    const rn = routeRoadAt(i);
    // 카메라 차로 위 점이 경로선 옆 15m 안. v165 (2026-11-20 2차 점검 B): 원래 좌표가 15m 안이거나(v138 에서 정지선으로 옮긴 신호 카메라:
    // 용구대로 60 #20115 원래 3.3m·차로 위 점 18.8m), 도로 이름이 같으면 20m 까지(송파대로 북행 가락시장역 50 #23719, 18.2m).
    // 25m 는 여전히 뺀다(2026-11-15 요청 '오차범위 줄이고', S14). 경로 위 자리는 그대로 차로 위 점(정지선)으로 잰다
    let near = pr.dist;
    if (pr.dist > CAM_TOL) {
      const raw = projectSeg({ lat: c[0], lng: c[1] }, a, b);
      if (raw.dist <= CAM_TOL) near = raw.dist;
      else if (!(pr.dist <= 20 && sameCamRoad(rn, c)) && !(c.fixRoute && Math.min(pr.dist, raw.dist) <= 40)) return null;   // v171: 고친 카메라는 40m
    }
    if (c.fixRoute) {   // v171: '놓침' 진단으로 경로 위로 보게 한 카메라 (이름·높이 거르기 없이)
      const at0 = nav.cum[i] + pr.t * (nav.cum[i + 1] - nav.cum[i]);
      // v187 (2026-11-23 경부 하행 신갈JC 남쪽 '틀림'): 고속도로 구간에서는 고친 카메라라도 옆 일반도로 카메라는 아니다.
      // 11-20 '놓침'을 눌렀을 때 진단이 94초 전에 34m 옆으로 지난 신정로 어린이 30(상미사거리)에 '경로 위' 고침을 붙여, 그 뒤 경부에서 떴다
      return hwSideCam(c, i, at0, Math.min(pr.dist, near)) ? null : at0;   // v190: 빠른 길 옆 저속 카메라도
    }
    // v365 (서울 투어 2026-12-17): 네이버 경로의 구간 이름은 경계가 거칠다.
    //   (라) 고가·지하차도 진입 안내 지점에서 다음 길 이름 구간이 시작한다 — 그 뒤 80m 안은 아직 앞 길 위다. 그 안에서는 찍는 방향이 경로와 20° 안인
    //        카메라를 이름이 다르다고 빼지 않는다 — 한남대로 북행 60 후면단속: '삼일대로' 구간이 한남제1고가 진입 안내에서 시작하는데 카메라는 그 62m 뒤,
    //        경로선 10.5m 옆 (네이버 배지 928→…→446m). 꺾는 안내에서 시작하는 구간은 해당 없음 (염곡IC 우회전 31m 뒤 헌릉로 50 신호과속 — 네이버 배지 없음)
    //   (마) 출구를 나온 뒤에도 앞 길 이름이 수백 m 이어진다. 빠른 길 구간이 80m 안에서 끝나고 그 다음 구간이 카메라 길이면, 차로 위 점이 경로선 6m 안인
    //        카메라는 '빠른 길 아래 일반도로 카메라'로 빼지 않는다 — 사가정로 동행 50 신호과속: 동부간선도로 출구를 나와 장안교를 건너는 660m 가 아직
    //        '동부간선도로' 구간이고, 정지선은 '사가정로' 구간 시작 27m 앞 (네이버 배지 582→…→96m)
    const at0 = nav.cum[i] + pr.t * (nav.cum[i + 1] - nav.cum[i]);
    if (near > 6 && camRoadDiffers(rn, c) && !(camHasDir(c) && angleDiff(c.eb, bearing(a, b)) <= 20 && secStartsAtSep(i, at0))) return null;
    const edge = near <= 6 && NO_SIGNAL_FAST.test(rn) ? secEdgeNear(i, at0) : null;
    // v306 (2026-11-30 테스터 주행 — 내부순환로 시속 65 에서 바로 아래 정릉로 50 신호·과속이 400m 앞 경고로 떴고(경로선 6m 안이라 이름 거르기를 지남),
    //   인천항고가도로 시속 85 에서 아래 서해대로 60 신호·과속이 떴다): 신호 없는 빠른 길(도시고속·순환로·간선·고가도로) 구간에서 그 길 이름이 아닌
    //   일반도로 카메라(신호·신호과속·제한 50 이하·보호구역, 이름도 빠른 길이 아님)는 경로선 바로 아래여도 다른 층 길이다
    // v369 (서울 투어 2026-12-20, 화랑로 서행 월곡 50 신호과속 — 네이버 배지 615→…→115m): 내부순환로 '정릉, 종암' 출구를 나와 372m 를 더 가도 구간 이름은
    //   아직 '내부순환로'이고 그 뒤 구간은 이름이 없다. v367 의 과속 카메라(성산로 60)와 같은 까닭으로, 같은 구간 안에서 도시고속도로 출구 안내를 지났고
    //   차로 위 점이 경로선 6m 안 · 찍는 방향 20° 안이고, 그 구간 끝 80m 안이며 다음 자리에 구간 이름이 없는 신호 카메라는 '빠른 길 아래 카메라'로 빼지 않는다
    //   (화랑로 카메라는 '내부순환로' 구간 끝 23m 앞. 출구 안내 앞 본선 위 · 구간 한가운데 · 다음 구간이 다른 길 이름인 곳에서는 그대로 뺀다 — v365 (마) 의 좁은 범위를 지킴)
    const exitPast = near <= 6 && NO_SIGNAL_FAST.test(rn) && camHasDir(c) && angleDiff(c.eb, bearing(a, b)) <= 20 && pastCityExitInSec(i, at0);
    // v372 (서울 투어 2026-12-20, 한남IC 강남대로 북행 40 신호과속 — 네이버 배지 378→263→168→62m, 앞서 지날 때도 159→65m, 제한 표지 40):
    //   '도시고속도로 진입' 안내에서 '올림픽대로' 구간이 시작하지만, 그 뒤 한남대교남단 '김포공항' 갈림(고가차도 진입)까지 237~449m 는 아직 신호가 있는 연결로다.
    //   구간이 진입 안내에서 시작하고 그 500m 안이며, 카메라 앞 150m 안에 다음 갈림 안내가 있고, 차로 위 점이 경로선 6m 안 · 찍는 방향 20° 안인
    //   신호 카메라는 '빠른 길 아래 카메라'로 빼지 않는다 (본선에 오른 뒤 · 진입 안내 없이 시작한 구간 · 경로선 6m 밖 · 다음 안내가 먼 곳은 그대로 뺀다)
    const entryConn = near <= 6 && NO_SIGNAL_FAST.test(rn) && (c[3] === 2 || c[3] === 3) && camHasDir(c) && angleDiff(c.eb, bearing(a, b)) <= 20 && onEntryConnector(i, at0);
    if (underFastRoad(c, rn) && !entryConn && !(exitPast && edge && edge.some((n) => n === '')) && !(edge && edge.some((n) => n && sameCamRoad(n, c)))) return null;
    const at = at0;
    // 고속도로 구간이면 옆·아래 일반도로 카메라는 뺀다. 구간 이름이 고속국도이거나, 이름이 없어도 안내상 고속도로 진입~출구 사이면 고속도로
    // ('분당수서고속화도로'·'갑천도시고속도로' 같은 고속화·도시고속도로는 고속도로가 아니다).
    // v165 (2차 점검 A·H): 예전엔 '제한 70 이하이고 고속국도 아님'으로 빼서, 도로 종류를 글자로 정한 고속도로 박스형 57곳(제한 0·50·60·70)과
    // 고속도로 연결로의 70 이 빠졌다. 이제 카메라 도로(경찰 이름·OSM 이름)가 고속도로이거나 경로 구간과 같은 길이면 남기고, 이름을 모를 때만 예전 규칙
    const hwHere = (isExpwyName(rn) && !pastHwExit(at)) || onHighwayAt(at);
    if (hwHere && !camOnExpwy(c, rn)) return null;
    if (fastSideCam(c, rn, near)) return null;   // v190: 도시고속·고속화·간선로 옆 저속 일반도로 카메라
    // v167 (v165 가상 주행: 경로 구간 이름이 비면 고가·지하 카메라 67대가 여전히 빠졌다 — 네이버 경로에 구간 이름이 빠지는 일이 있다, S52 거여동):
    // 구간 이름이 없으면 카메라가 빠른 길(이름이 고속·순환로·간선이거나 제한 80 이상) 위에 있고 경로와 나란하면(20° 안) 남긴다
    const fastCam = !specificRoad(rn) && camHasDir(c) && angleDiff(c.eb, bearing(a, b)) <= 20 && (camNames(c).some(isFastRoad) || c[2] >= 80);
    // v367 (서울 투어 2026-12-19, 성산대교북단 성산로 60 과속 — 네이버 배지 666→…→83m): 강변북로에서 '도시고속도로 출구' 안내로 나온 뒤 834m 를 더 가도
    //   구간 이름은 아직 '강변북로'다. 그래서 진출로 위 지상 카메라(위로 고가가 지남)가 '빠른 길 아래 카메라'로 빠졌다. 같은 구간 안에서 출구 안내를
    //   지났고, 차로 위 점이 경로선 6m 안이고 찍는 방향이 20° 안이면 구간 이름을 빠른 길로 보지 않는다 (v365 (마) 와 같은 까닭)
    const rnLv = exitPast || entryConn ? '' : rn;
    if (!camLevelOk(c, at, rnLv, hwHere || fastCam, rn ? '' : routeRoadBetween(i), near, bearing(a, b), hwHere)) return null;                // 지하차도·고가로 넘어가는 곳의 지상 카메라 등
    // 찍는 방향이 이 자리 경로 방향과 50° 안. 교차로에서 꺾는 곳이면 들어오는 쪽(30m 전)·나가는 쪽(30m 뒤) 방향도 본다
    // (가락시장역교차로에서 좌회전: 들어오는 송파대로 북행 카메라). 설치장소 'A→B' 가 안내 문구로 갈리면 그게 먼저:
    // 반대면 빼고, 내 방향이라고 나오면 기하 판단과 달라도 알린다 (2026-11-14 하남 창우로 J2735, 11-15 가천대역 '복정역→성남시청')
    let arrow = cams.arrows && cams.arrows.has(c) ? arrowSays(c, at) : 0;
    if (arrow < 0) return null;
    // v194 (2026-11-23 둔촌사거리 '틀림', 네이버 확인: 그 접근에는 카메라 없음): 25557 '방이동,올림픽공원북2문교차로→둔촌오륜역'(찍는 방향 119°)이
    // 안내 문구의 '둔촌오륜역'과 맞아 남남서(196°)로 곧게 지나는 경로에서 떴다. 글로 가르는 것은 같은 길의 앞·뒤(0°·180°)를 가를 때만 —
    // 카메라가 경로를 가로지르는 방향(60~120°)이면 다른 접근로이니 기하 판단을 따른다
    if (arrow > 0 && camHasDir(c)) { const cx = angleDiff(c.eb, bearing(a, b)); if (cx > 60 && cx < 120) arrow = 0; }
    // v274 (운전자 '내가 가던 길이 어떤 길인지는 방향이나 내비로 추측이 가능하지 않아'): 경로 판정은 찍는 방향이 경로 방향과 35° 안이어야 한다
    //   (예전 50°, 꺾는 곳 앞뒤 30m 방향도 35°). 설치장소 글 'A→B' 가 내 방향이라고 나와도, 같은 길의 이웃 카메라들(같은 글은 같은 방향,
    //   뒤집은 글 'B→A' 는 반대 방향)이 이 카메라의 찍는 방향을 받쳐 주면 자료가 맞는 것이니 글 판정을 쓰지 않는다 — 보관함 주행에서
    //   아암대로 #23244('정비단지입구3→송도3교4' 171°, 900m 남쪽 #23148 '송도3교4→정비단지입구3' 350°)·용구대로 #20962 를 반대 방향(179°)으로
    //   지나며 경고했다. 하남 창우로 J2735(#26002 '하남ic→팔당대교' 225°)는 이웃 #25860 같은 글 16°·#25873 뒤집은 글 203° 와 어긋나니
    //   찍는 방향 자료가 거꾸로이고, 글이 이긴다(2026-11-14 놓침, S47)
    if (arrow > 0 && camHasDir(c) && arrowDirBacked(c) > 0) arrow = 0;
    const dirOk = (brg) => { const ds = camDirs(c); return !ds || brg == null || ds.some((d) => angleDiff(d, brg) <= ROUTE_DIR_TOL); };
    //   차로 위 점이 경로 통로(15m) 밖인데 원래 좌표로 들어온 카메라는 꺾는 곳 앞뒤 방향을 보지 않는다 — 그 자리 경로 방향과 35° 안이어야 한다
    //   (보관함 다시 돌리기: 교차로 한가운데 원래 좌표 + 가로지르는 길 정지선의 차로 위 점(40m 밖) 카메라 #23586·#3564·#25184 가 꺾은 뒤 방향으로 떴다)
    const viaRaw = pr.dist > CAM_TOL;
    if (arrow <= 0 && !dirOk(bearing(a, b)) && (viaRaw || (!dirOk(routeBearingAt(at - 30, at)) && !dirOk(routeBearingAt(at, at + 30))))) return null;
    //   그리고 그 차로 위 점(정지선)이 경로에서 30m 안이고, 그 점 가까운 경로 방향과도 35° 안이어야 한다 (가로지르는 길 정지선이면 아니다)
    if (viaRaw) {
      const ln = routeSegNear(camPt(c), 2 * CAM_TOL);
      // v367 (서울 투어 2026-12-19, 광나루로 서행 구의사거리 50 신호과속 — 네이버 배지 664→…→68m, 경로는 거기서 우회전): 정지선 점이 경로가 꺾는
      //   모서리를 17m 지나 있으면 들어오는 선분과 나가는 선분까지 거리가 같다. 가장 가까운 선분이 나가는 쪽으로 잡혀 '가로지르는 길 정지선'으로 빠졌다 —
      //   지금 보는 선분(방향이 맞음)이 가장 가까운 선분과 1m 안으로 같은 거리면 들어오는 쪽 정지선이다
      if (!ln || (arrow <= 0 && !dirOk(bearing(nav.pts[ln.i], nav.pts[ln.i + 1])) && !(pr.dist <= ln.d + 1))) return null;
    }
    return at;
  }
  // v274: 'A→B' 글을 단 한 방향 카메라의 찍는 방향(eb)을 같은 길 이웃 카메라가 받쳐 주는지. 1.5km 안에서 같은 글('A→B')을 단 카메라는
  //   방향이 60° 안이면 +1·120° 넘게 다르면 −1, 뒤집은 글('B→A')은 그 반대. 합이 + 면 자료가 맞다(1), − 면 거꾸로 같다(−1), 이웃이 없으면 0
  const arrowDirMemo = new WeakMap();
  function arrowDirBacked(c) {
    if (arrowDirMemo.has(c)) return arrowDirMemo.get(c);
    const ar = cams.arrows && cams.arrows.get(c);
    let v = 0;
    if (ar && camHasDir(c)) {
      for (const n of camsNear(c[0], c[1], 1500)) {
        const o = n.c;
        if (o === c || !camHasDir(o)) continue;
        const oa = cams.arrows.get(o);
        if (!oa) continue;
        const same = oa[0] === ar[0] && oa[1] === ar[1], rev = oa[0] === ar[1] && oa[1] === ar[0];
        if (!same && !rev) continue;
        const dd = angleDiff(c.eb, o.eb);
        if (dd <= 60) v += same ? 1 : -1;
        else if (dd >= 120) v += same ? -1 : 1;
      }
    }
    v = Math.sign(v);
    arrowDirMemo.set(c, v);
    return v;
  }
  // 경로 위 카메라 목록: 카메라 행 → 경로 위 거리들, 그리고 거리순 목록.
  // 긴 경로를 한 번에 훑으면 그 순간 화면이 멈칫하므로, 차 앞 21km 까지만 찾아 두고 달리면서 조금씩 늘린다.
  const ROUTE_CAM_AHEAD = 21000;
  function ensureRouteCams() {
    if (!cams.loaded || !nav.pts || nav.pts.length < 2) return false;
    if (!nav.routeCams) { nav.routeCams = new Map(); nav.routeCamList = []; nav.routeCamsUpto = 0; }
    const pts = nav.pts, m = nav.routeCams, list = nav.routeCamList, want = nav.along + ROUTE_CAM_AHEAD;
    let i = nav.routeCamsUpto, added = false;
    for (; i < pts.length - 1 && nav.cum[i] < want; i++) {
      const a = pts[i], b = pts[i + 1], half = (nav.cum[i + 1] - nav.cum[i]) / 2;
      for (const it of camsNear((a.lat + b.lat) / 2, (a.lng + b.lng) / 2, half + CAM_TOL + 70)) {   // 차로 위 점은 원래 좌표에서 65m 안 (v138: 신호 카메라는 접근로 정지선으로 옮겨 최대 63m)
        const at = camAtSeg(it.c, i);
        if (at === null) continue;
        const arr = m.get(it.c);
        if (arr && arr.some((x) => Math.abs(x - at) < 100)) continue; // 이웃 선분에서 같은 카메라를 또 찾은 것
        if (arr) arr.push(at); else m.set(it.c, [at]);
        list.push({ i: it.i, c: it.c, at });
        added = true;
      }
    }
    nav.routeCamsUpto = i;
    if (added) { list.sort((x, y) => x.at - y.at); pruneTurnCams(); }
    return true;
  }
  // v157 (2026-11-17 14:01 운전자 '여기는 유턴 구간이기 때문에 30으로 봐야 해', 송파IC 진출램프 끝 유턴 → 위례중앙로):
  // 경로가 꺾는(유턴·좌회전·우회전) 교차로에 제한속도가 다른 카메라가 함께 걸리면, 들어가는 쪽(내 접근로)을 찍는 카메라만 남긴다.
  // 꺾어 들어간 길의 신호 카메라는 그 길로 곧장 오는 차를 그 정지선에서 찍는다 (네이버도 램프 30 만 보여 준다).
  // 꺾은 지점 60m 전 ~ 40m 뒤의 카메라 중, 찍는 방향이 들어오는 방향(꺾기 40m 전~3m 전)과 맞는 것이 있으면
  // 꺾은 뒤 방향만 맞는 신호 카메라(제한속도가 그것들과 다른 것)를 경로 위 목록에서 뺀다. 접근로 카메라가 없으면 그대로 둔다
  const TURN_CAM_KINDS = new Set(['u', 'l', 'r', 'sl', 'sr', 'sharp_l', 'sharp_r']);
  // 경로 거리 from 뒤 150m 안에서 이 카메라가 경로 옆에 있는 자리 (없으면 null). 선분 시작에 걸린 자리(카메라가 그 자리보다 뒤)는 아니다
  function camAtAfter(c, from) {
    const C = nav.cum, p = camPt(c);
    for (let i = routeSegAt(from); i < nav.pts.length - 1 && C[i] < from + 150; i++) {
      const at = camAtSeg(c, i);
      if (at === null || at <= from) continue;
      const q = routePointAt(at), b = bearing(nav.pts[i], nav.pts[i + 1]), d = haversine(q, p);
      if (d > 1 && d * Math.cos(toRad(angleDiff(bearing(q, p), b))) < -3) continue;
      return at;
    }
    return null;
  }
  function pruneTurnCams() {
    const list = nav.routeCamList, m = nav.routeCams, last = nav.cum.length - 1;
    let moved = false;
    const drop = (x) => {
      const k = list.indexOf(x);
      if (k < 0) return;
      list.splice(k, 1);
      const arr = (m.get(x.c) || []).filter((v) => v !== x.at);
      if (arr.length) m.set(x.c, arr); else m.delete(x.c);
      nav.turnCamDrops = (nav.turnCamDrops || 0) + 1;
    };
    for (const g of nav.guides || []) {
      if (!TURN_CAM_KINDS.has(turnKind0(g))) continue;
      const T = nav.cum[Math.min(g.i, last)];
      const inB = routeBearingAt(T - 40, T - 3), outB = routeBearingAt(T + 3, T + 40);
      if (inB === null || outB === null) continue;
      // v236 (운전자가 그린 강동세무서 사거리, 천호대로 × 양재대로: 양재대로로 올라와 좌회전 — 천호대로 동쪽에서 서쪽을 보는 카메라는
      //   '좌회전 하고 난 방향에서 전진 교차로 넘기 전 차량을 찍는 거면 안 보여줘도 됨', '교차로를 넘어가고 좌회전이랑 동일한 방향으로 가는 …
      //   그런 경우는 거의 없지만 그럼 보여주고'): 꺾어 들어가는 방향을 찍는 카메라가 회전점 앞이나 회전점(8m 안)에 있으면, 그 길로 곧장 와서
      //   교차로를 넘기 전 차를 찍는 카메라다 — 꺾어 들어온 차는 그 구간을 달리지 않았으므로 뺀다(카메라가 하나뿐이어도).
      //   회전점을 8m 넘게 지나 꺾어 들어간 길 위에 있으면 그 길을 달리므로 그대로 알린다. 내 접근 방향을 찍는 카메라는 그대로
      // v237: 전국 모든 교차로에 같은 규칙 (운전자 '그런 건 전국에 다 해당되는 건 알지?'). 회전점에서 나가는 방향(outB)으로 잰 카메라 자리 u 로 가른다:
      //   신호 카메라는 u 8m 까지(정지선·교차로 한가운데에 찍힌 원본 좌표), 과속·구간 카메라는 u -3m 까지(교차로 바로 앞)만 뺀다 —
      //   교차로를 막 지난 새 길의 과속 카메라(전국 1,017대, 어린이 30 등)는 꺾어 들어온 차도 그 앞을 지나므로 알린다.
      //   양방향 카메라는 두 방향 중 하나라도 내 접근 방향이면 남긴다. 남기는 카메라가 회전 전 자리로 잡혔으면(중앙분리대 길 유턴의
      //   건너편 차로) 회전 뒤 자리로 옮긴다
      const PT = routePointAt(T);
      // v248 (2026-11-25 08:41 운전자, 성남대로 남행 야탑역사거리 유턴 60m 앞에서 신호·과속 60 카드 — '이건 유턴이라서 지나가는 게 아니라
      //   안 나와도 돼, 네이버지도 봐봐'): 유턴은 그 자리에서 되돌아가므로, 내 접근 방향을 찍는 카메라가 유턴 지점이나 그 너머(진행 방향으로
      //   8m 앞보다 뒤가 아닌 곳)에 있으면 지나지 않는다 — 뺀다. 야탑역사거리 남행 60 은 정지선이 유턴 지점 11m 너머다.
      //   유턴 지점보다 8m 넘게 앞의 카메라(유턴 전에 지남)와 돌아가는 방향도 찍는 양방향 카메라는 그대로
      if (turnKind0(g) === 'u') {
        for (const x of list.filter((q) => q.at >= T - 60 && q.at <= T + 60)) {
          if (!camHasDir(x.c) || !camDirOk(x.c, inB) || camDirOk(x.c, outB)) continue;
          const p = camPt(x.c), d = haversine(PT, p), v = d < 1 ? 0 : d * Math.cos(toRad(angleDiff(bearing(PT, p), inB)));
          if (v > -8) drop(x);
        }
      }
      for (const x of list.filter((q) => q.at >= T - 60 && q.at <= T + 40)) {
        if (!camDirs(x.c) || camDirOk(x.c, inB) || !camDirOk(x.c, outB)) continue;
        const p = camPt(x.c), d = haversine(PT, p), u = d < 1 ? 0 : d * Math.cos(toRad(angleDiff(bearing(PT, p), outB)));
        if (u > (isSignalCam(x.c) ? 8 : -3)) {
          if (x.at >= T) continue;
          const later = camAtAfter(x.c, T);
          if (later !== null && !(m.get(x.c) || []).some((v) => v !== x.at && Math.abs(v - later) < 100)) {
            const arr = (m.get(x.c) || []).filter((v) => v !== x.at);
            arr.push(later); m.set(x.c, arr); x.at = later; moved = true;
          }
          continue;
        }
        drop(x);
      }
      const near = list.filter((x) => x.at >= T - 60 && x.at <= T + 40 && camWanted(x.c));
      if (near.length < 2) continue;
      // v165: 접근로 카메라는 경로선 6m 안이거나 접근로 구간과 같은 길이어야 한다 (2026-11-20 카메라 자료 세션: 위례중앙로 50 이 두 행으로
      // 갈리자 서행 쪽 행이 램프 30 의 '접근로 카메라'로 잡혀 꺾어 들어갈 길의 동행 50 이 남았다)
      const apprRoad = routeRoadAt(Math.max(0, routeSegAt(T - 25)));
      // 이름을 알면 이름으로(서행 위례중앙로 50 은 경로선에서 6m 였지만 접근로는 수도권제1순환 램프다), 모르면 경로선 6m 안
      const onAppr = (x) => (specificRoad(apprRoad) && camNames(x.c).some(specificRoad) ? sameCamRoad(apprRoad, x.c)
        : haversine(camPt(x.c), routePointAt(x.at)) <= 6);
      const appr = near.filter((x) => camHasDir(x.c) && x.at <= T + 5 && angleDiff(x.c.eb, inB) <= CAM_DIR_TOL && onAppr(x));
      if (!appr.length) continue;
      for (const x of near.slice()) {
        if (!isSignalCam(x.c) || !camHasDir(x.c) || x.c[6] || appr.includes(x)) continue;
        if (appr.some((a) => a.c[2] === x.c[2])) continue;          // 제한속도가 같으면 그대로 (헷갈릴 일이 없다)
        // v167: 같은 교차로의 다른 진입로 정지선 카메라 — 내 접근 방향과 같은 쪽을 찍지만 길 이름이 접근로와 다르면(램프로 들어가는데
        // 위례중앙로 서행 50) 뺀다. 차로 위 점으로 같이 지남을 재게 되자 램프 30 을 지난 뒤 이 50 이 마지막 13m 떴다 (네이버는 30 만)
        if (x.at >= T - 60 && x.at <= T + 5 && angleDiff(x.c.eb, inB) <= CAM_DIR_TOL && specificRoad(apprRoad) &&
            camNames(x.c).some(specificRoad) && !sameCamRoad(apprRoad, x.c)) { drop(x); continue; }
        // v165 (2차 점검 E): 예전엔 회전 15m 앞 ~ 40m 뒤의 꺾은 뒤 방향 신호 카메라를 모두 뺐다 — 우회전 뒤 35m 다음 교차로 정지선의
        // 어린이 30 까지 빠졌다. 이제 꺾는 교차로 안만 뺀다: 좌·우회전은 회전점 15m 앞 ~ 25m 뒤, 유턴은 교차로가 넓어 45m 뒤까지
        // (송파IC 램프 끝 유턴: 건너편 위례중앙로 동행 50 이 회전점 뒤 20~40m). 어린이·노인 보호구역 카메라는 빼지 않는다
        const after = turnKind0(g) === 'u' ? 45 : 25;
        if (x.at < T - 15 || x.at > T + after) continue;
        if (angleDiff(x.c.eb, inB) <= CAM_DIR_TOL || angleDiff(x.c.eb, outB) > CAM_DIR_TOL) continue;
        drop(x);
      }
    }
    if (moved) list.sort((x, y) => x.at - y.at);
  }
  // 길안내 중: 카메라가 남은 경로 위(경고 거리 안)에 있는지
  function camOnRouteAhead(c) {
    if (!ensureRouteCams()) return false;
    const arr = nav.routeCams.get(c);
    return !!arr && arr.some((at) => at > nav.along - 5 && at < nav.along + CAM_SCAN + 300);
  }

  // 카메라를 지나갔다: 같은 자리(60m 안)의 다른 행도 함께 지나간 것으로 처리한다.
  // v161 (2026-11-20 점검): 예전엔 60m 안의 행을 방향·제한속도와 상관없이 모두 지남으로 쳐서, 같은 방향으로 3~60m 뒤에 있는
  // 카메라(전국 1,067쌍)를 못 알렸다 — 북한강로 50 뒤 5m 어린이 30, 지점 카메라 바로 뒤 구간단속 시작(9곳)·구간 끝이 곧 다음 구간 시작(15곳).
  // 이제 진행 방향으로 이 카메라 자리(+3m)까지와 뒤쪽 행, 그리고 반대 방향 행(구간 시점·종점 쌍)만 지남으로 친다.
  // 길안내 경로가 나중에 돌아와 지나갈 반대 방향 행(유턴·고리)은 지남으로 치지 않는다
  function passCam(tg, f, now) {
    clearTimeout(camState.sigT); camState.sigT = null;
    const h = state.heading, cp = camPt(tg.c), same = [tg];
    let oppEnd = false;
    for (const x of camsNear(tg.c[0], tg.c[1], 60)) {
      if (x.i === tg.i) continue;
      const opp = camHasDir(x.c) && h !== null && angleDiff(x.c.eb, h) > 90;
      // v165 (2026-11-20 2차 점검: 반대 방향 짝 3,967개가 120초 동안 지남으로 처리돼 유턴해 돌아오면 놓쳤다): 반대 방향 행은 지남으로 치지 않는다
      // (방향을 아는 반대 방향 카메라는 어차피 방향으로 걸러진다)
      if (opp) { if (x.c[4] === 2) oppEnd = true; continue; }
      // v167 (2026-11-20 v165 가상 주행): 앞뒤·같은 자리는 차로 위 점(신호 카메라는 정지선)으로 잰다. 원래 좌표로 재면
      // 보개원삼로 50 은 정지선이 51m 앞인 신호 카메라와 '같은 기둥'(13m)으로 묶여 카드가 일찍 사라졌고,
      // 복합물류로 50·60 은 원래 좌표가 38m 떨어졌지만 차로 위 점이 같아 50 을 지나자 60 이 떴다
      const xp = camPt(x.c), ld = haversine(cp, xp);
      const along = h === null || ld < 1 ? 0 : ld * Math.cos(toRad(angleDiff(bearing(cp, xp), h)));
      // 이 카메라보다 앞(진행 방향)에 있으면 아직 안 지났다. 같은 자리(차로 위 점 12m 안, 같은 방향)의 행은 함께 지난다
      if (along > 3 && ld > 12) continue;
      camState.passed.set(x.i, now);
      same.push(x);
    }
    camState.passed.set(tg.i, now);
    // 구간: 끝을 지나면 닫고, 같은 자리에 내 방향 시작이 있으면(앞 구간 끝 = 다음 구간 시작) 이어서 연다.
    // 연 지 500m 안에 지나는 끝 카메라는 앞 구간의 끝이다(구리포천→세종포천: 다음 구간 시작이 앞 구간 끝보다 56m 먼저 온다)
    const start = same.find((x) => x.c[4] === 1 && (x === tg || camHasDir(x.c)));
    const sec = camState.section, secDone = sec ? state.odo - sec.d0 : 0;
    if (sec && secDone >= 500 && (same.some((x) => x.c[4] === 2) || (oppEnd && !start))) endSection(!!start);
    if (start) startSection(start.c, f);
    tg.after = true; tg.afterT = now; // 지나간 뒤 CAM_HOLD m·CAM_HOLD_MS (후면 단속은 REAR_HOLD m, 신호는 0) 까지 '통과'를 보인다
  }
  // 경로 거리 s 가 놓인 선분 번호
  function routeSegAt(s) {
    const C = nav.cum;
    if (!C || C.length < 2) return 0;
    let lo = 0, hi = C.length - 1;
    s = Math.max(0, Math.min(s, C[hi]));
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (C[m] <= s) lo = m; else hi = m; }
    return lo;
  }
  // 남은 길안내 경로에서 이 카메라의 가장 가까운 앞 위치(경로 거리, m). 경로를 못 믿거나 경로 위가 아니면 null
  function camRouteAt(c) {
    if (!(nav.active && nav.routeCams && routeTrusted())) return null;
    const arr = nav.routeCams.get(c);
    if (!arr) return null;
    let best = null;
    for (const x of arr) if (x >= nav.along - 5 && (best === null || x < best)) best = x;
    return best;
  }
  // v161: 카메라까지 거리는 한 가지로 잰다 — 길안내 경로 위면 경로를 따라 카메라 자리(차로 위 점의 경로 투영)까지, 아니면 차로 위 점까지 직선.
  // (예전엔 경고 중인 카메라는 차로 위 점, 새 후보는 원래 좌표로 재서 30m 넘게 다른 행 5,221개에서 순서가 엇갈렸다)
  // v137: 굽은 길은 경로 거리가 직선보다 길다(판교→성남TG 구간단속 끝: 경로 2.6km, 직선 2.2km). 직선의 1.6배 + 300m 안일 때만 경로 거리
  // (그보다 멀면 경로가 한참 돌아 나중에 지나가는 자리다: 유턴·고리 경로의 반대 차로 카메라)
  function camDist(f, c) {
    const d = haversine(f, camPt(c)), at = camRouteAt(c);
    if (at !== null) {
      const r = Math.max(0, at - nav.along);
      return r < d * 1.6 + 300 ? r : Infinity;
    }
    return d;
  }
  // v163 (2026-11-20 점검 8): 터널 안에서는 GPS 가 끊겨 카메라를 못 알렸다(터널 안 카메라 58대 중 12대가 경고 거리보다 깊다:
  // 녹사평대로 50 1.6km, 강남순환로 80 4.9km, 영동 100 3.2km). 길안내 경로에서 터널 안 카메라는 터널 입구 300m 앞부터 알리고,
  // 터널 안에서 위치가 안 오면 마지막 속도로 경로를 따라 나아간 자리로 거리·지남을 잰다
  // 경로 위 at 자리를 덮는 터널 구간 { s0, s1 } (60m 안으로 이어진 터널 토막은 하나로 합친다: 긴 터널은 OSM 길이 여러 토막이다)
  function routeTunnelAt(at) {
    if (typeof tunnels === 'undefined' || !(nav.active && nav.pts) || !ensureRouteTunnels()) return null;   // (점검 도구처럼 터널 자료가 없는 곳)
    const list = nav.routeTunnels.slice().sort((x, y) => x.s0 - y.s0);
    let cur = null;
    for (const t of list) {
      if (cur && t.s0 <= cur.s1 + 60) { cur.s1 = Math.max(cur.s1, t.s1); continue; }
      if (cur && at >= cur.s0 - 1 && at <= cur.s1 + 1) return cur;
      cur = { s0: t.s0, s1: t.s1, name: t.name };
    }
    return cur && at >= cur.s0 - 1 && at <= cur.s1 + 1 ? cur : null;
  }
  function camRange(c, r) {
    const base = alertRange(c);
    if (!Number.isFinite(r) || !routeTrusted()) return base;
    const at = nav.along + r, tn = routeTunnelAt(at);
    return tn && at - tn.s0 > base - 300 ? Math.max(base, at - tn.s0 + 300) : base;
  }
  // 경고 카드의 거리 (v123)
  function camShownDist(tg) { return tg.r != null && Number.isFinite(tg.r) ? tg.r : tg.d; }
  // 길안내 경로를 따라 이 카메라를 지난 거리(m, 앞이면 음수). 가장 가까운 경로 위 자리가 200m 안일 때만, 아니면 null
  function routePast(c) {
    if (!(nav.active && nav.routeCams && routeTrusted())) return null;
    const arr = nav.routeCams.get(c);
    if (!arr) return null;
    let at = null;
    for (const x of arr) if (at === null || Math.abs(x - nav.along) < Math.abs(at - nav.along)) at = x;
    return at !== null && Math.abs(at - nav.along) < 200 ? nav.along - at : null;
  }
  // 순위용 제한속도: 속도를 재는 카메라의 제한속도, 모르거나 신호 전용이면 999
  const camEffLimit = (c) => (isSpeedCam(c) && c[2] > 0 ? c[2] : 999);
  const CAM_LOWER_AHEAD = 300;
  // 후보 중 경고 칸에 올릴 카메라: 가장 가까운 것. 다만 그것이 속도 카메라이고 300m 안쪽 뒤에 제한속도가 더 낮은 속도 카메라가 있으면
  // 그중 가장 낮은 것(같으면 보호구역, 그다음 가까운 것)
  function pickCam(cand) {
    let near = null;
    for (const x of cand) if (Number.isFinite(x.r) && (!near || x.r < near.r)) near = x;
    if (!near || camEffLimit(near.c) === 999) return near;
    let best = near;
    for (const x of cand) {
      if (!Number.isFinite(x.r) || x.r > near.r + CAM_LOWER_AHEAD || camEffLimit(x.c) === 999) continue;
      const a = camEffLimit(x.c), b = camEffLimit(best.c);
      if (a < b || (a === b && (x.c[6] | 0) > (best.c[6] | 0) && Math.abs(x.r - best.r) < 30)) best = x;
    }
    return best;
  }
  // v123 (2026-11-15 밤 요청: 운전 중 사진 대신 한 번 눌러 신고): '틀림'·'놓침' 버튼
  const MISS_SENT_MS = 2500;
  // v161 (2026-11-20 점검 + 운전자 '틀림이 속도가 틀린걸수도 있음'): '틀림' 한 번에 카메라를 영원히 숨기지 않는다.
  //  - 한 번 누르면 14일 동안 '의심': 카드는 흐리게 남기고 제한속도는 '?', 음성·경고음은 끈다(카메라가 있다는 건 계속 보인다)
  //  - 서로 다른 날 두 번 넘게 누른 카메라만 숨긴다(설정에서 되돌릴 수 있음). 구간단속·어린이·노인 보호구역 카메라는 숨기지 않는다
  //  - 진행 방향 ±45° 안에서만 (방향을 모르고 누른 것은 모든 방향)
  // 저장: tnc.camNo2 = [[key, 방향|null, 처음 누른 시각, 마지막 시각, [날짜…], 제한속도, 이름], …]. 예전 tnc.camNo(영원히 숨김)는 오늘부터 14일 의심으로 옮긴다
  const CAM_DOUBT_MS = 14 * 86400e3;
  const camNoMap = new Map();   // '위도,경도' → [{ h, t0, t1, days: [...], lim, name }]
  const dayStr = (t) => { const d = new Date(t); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); };
  try {
    for (const [k, h, t0, t1, days, lim, name] of JSON.parse(store.get('camNo2') || '[]')) {
      if (!camNoMap.has(k)) camNoMap.set(k, []);
      camNoMap.get(k).push({ h: h == null ? null : h, t0: t0 || Date.now(), t1: t1 || t0 || Date.now(), days: Array.isArray(days) ? days : [], lim: lim || 0, name: name || '' });
    }
    const oldRaw = store.get('camNo');
    if (oldRaw !== null) {
      const old = JSON.parse(oldRaw || '[]'), now = Date.now();
      for (const [k, h] of old) {
        if (!camNoMap.has(k)) camNoMap.set(k, []);
        camNoMap.get(k).push({ h: h == null ? null : h, t0: now, t1: now, days: [dayStr(now)], lim: 0, name: '' });
      }
      store.set('camNo', null);
      if (old.length) saveCamNo();
    }
  } catch (e) { /* 없음 */ }
  // 이 카메라를 이 방향에서 어떻게 보는지: null(그대로) · 'doubt'(의심: 흐리게·소리 없음·제한속도 ?) · 'hide'(숨김)
  function camFlag(c, h, now) {
    const a = camNoMap.get(c[0] + ',' + c[1]);
    if (!a) return null;
    const t = now || Date.now();
    let st = null;
    for (const e of a) {
      if (e.h !== null && h !== null && h !== undefined && angleDiff(e.h, h) > 45) continue;
      if (e.days.length >= 2) st = 'hide';
      else if (t - e.t1 < CAM_DOUBT_MS && st !== 'hide') st = 'doubt';
    }
    if (st === 'hide' && (c[4] || c[6])) st = 'doubt';   // 구간단속·보호구역은 숨기지 않는다
    return st;
  }
  function camUserNo(c, h) { return camFlag(c, h) === 'hide'; }
  function camFlagAdd(c, h, now) {
    const k = c[0] + ',' + c[1], t = now || Date.now(), day = dayStr(t);
    if (!camNoMap.has(k)) camNoMap.set(k, []);
    const a = camNoMap.get(k);
    let e = a.find((x) => (x.h === null && h === null) || (x.h !== null && h !== null && angleDiff(x.h, h) <= 45));
    if (!e) { e = { h, t0: t, t1: t, days: [], lim: c[2] || 0, name: camLabel(c) }; a.push(e); }
    e.t1 = t;
    if (!e.days.includes(day)) e.days.push(day);
    saveCamNo();
    return camFlag(c, h, t);
  }
  function saveCamNo() {
    const list = [], now = Date.now();
    camNoMap.forEach((es, key) => {
      const keep = es.filter((e) => e.days.length >= 2 || now - e.t1 < CAM_DOUBT_MS);   // 14일 지난 의심은 지운다
      if (!keep.length) { camNoMap.delete(key); return; }
      camNoMap.set(key, keep);
      keep.forEach((e) => list.push([key, e.h, e.t0, e.t1, e.days.slice(-5), e.lim, e.name]));
    });
    store.set('camNo2', JSON.stringify(list.slice(-300)));
  }
  // v244 (2026-11-25 운전자: 경부 상행 서울TG 앞 구간단속 끝에서 '잘못된 정보 신고'를 눌렀더니 '?' 카드로 바뀌어 안 사라짐 →
  //   '근데 내가 잘못 신고 한거 같애 구간 단속이 맞는 거 같던데'): 잘못 누른 것으로 확인된 신고 표시는 새 버전이 열릴 때 지운다.
  //   카메라 키 → 이 시각까지 누른 표시만 지운다(그 뒤에 다시 누른 것은 남긴다). 서버 고침(/fixes)은 생기지 않았다
  const CAM_FLAG_CLEAR = {
    '37.3539,127.10339': '2026-11-25T10:00:00+09:00',   // 경부 상행 죽전 북쪽 구간단속 끝 #22040 (110) — 11-25 09:29 두 번
  };
  function clearConfirmedFlags() {
    let n = 0;
    for (const [k, until] of Object.entries(CAM_FLAG_CLEAR)) {
      const es = camNoMap.get(k), lim = Date.parse(until);
      if (!es) continue;
      const keep = es.filter((e) => e.t1 > lim);
      n += es.length - keep.length;
      if (keep.length) camNoMap.set(k, keep); else camNoMap.delete(k);
    }
    if (n) saveCamNo();
    return n;
  }
  try { clearConfirmedFlags(); } catch (e) { /* 다음에 */ }
  // v244 (운전자 '잘못 신고'): 오늘 내가 신고해 흐려진 카드가 떠 있으면 아래 버튼이 '↩ 신고 취소' — 누르면 그 방향 신고 표시를 지우고 카드가
  //   원래대로(제한속도·소리) 돌아온다. 다른 날 누른 것은 예전처럼 '잘못된 정보 신고'(또 누르면 숨김), 되돌리기는 설정 목록에서
  const flagMatch = (e, h) => e.h === null || h == null || angleDiff(e.h, h) <= 45;
  function camFlagToday(c, h) {
    const a = camNoMap.get(c[0] + ',' + c[1]), today = dayStr(Date.now());
    return !!a && a.some((e) => flagMatch(e, h) && e.days[e.days.length - 1] === today);
  }
  function camFlagUndo(c, h) {
    const k = c[0] + ',' + c[1], a = camNoMap.get(k);
    if (!a) return 0;
    const keep = a.filter((e) => !flagMatch(e, h));
    if (keep.length) camNoMap.set(k, keep); else camNoMap.delete(k);
    if (keep.length !== a.length) saveCamNo();
    return a.length - keep.length;
  }
  // v159: 자료를 고친 지점(mobile.json unflag: 제한속도·종류가 바뀐 자리)은 예전에 누른 '틀림'을 한 번 푼다.
  // 판교JC·송파IC 고속도로 부스가 옆 일반도로 값(60·50)이라 틀림을 눌렀고, 고친 뒤에도 숨어 있으면 그대로 놓친다 (2026-11-18 송파IC)
  function camNoUnflag(u) {
    if (!u || !u.id || !Array.isArray(u.keys) || store.get('camNoUnflag') === u.id) return 0;
    let n = 0;
    for (const k of u.keys) if (camNoMap.delete(k)) n++;
    if (n) saveCamNo();
    store.set('camNoUnflag', u.id);
    return n;
  }
  // v215: 카메라 줄이 어디서 왔는지 — 'cam' 고정 카메라(경찰청 자료), 'mobile' 박스형·이동식(경찰청 목록), 'spot' 앱이 붙인 신고 지점
  //   (2026-11-24: 울산 신고의 주변 목록에 내 '놓침' 지점(제한 0·방향 모름)이 섞여, 관리 화면에 진짜 카메라 '과속 제한 모름'으로 보였다)
  function camSrc(i, c) {
    if (isUserSpot(c)) return 'spot';
    return cams.fixed != null && i >= cams.fixed ? 'mobile' : 'cam';
  }
  function userReport(kind, extra) {
    if (!prefs.share) return null;   // v172: 설정에서 '신고 위치 보내기'를 껐다 (이 차 안의 고침·표시는 그대로)
    const f = state.fix, t0 = f ? f.t : Date.now(), tg = camState.target;
    // v215: src(cam·mobile·spot), 신고 지점이면 who(driver 운전자 지점·공유 지점, crowd 여러 운전자 자동 반영, mine 이 차 신고)와 nv(네이버 확인 1)
    const near = f ? camsNear(f.lat, f.lng, 400).sort((x, y) => x.d - y.d).slice(0, 12)
      .map((it) => {
        const o = { i: it.i, lat: it.c[0], lng: it.c[1], lim: it.c[2], kind: it.c[3], eb: it.c.eb, d: Math.round(it.d), src: camSrc(it.i, it.c) };
        if (o.src === 'spot') { o.who = it.c.who || ''; if (it.c.nv) o.nv = 1; }
        return o;
      }) : [];
    return reportSure('warn', Object.assign({
      msg: 'user ' + kind + (tg ? ' camera ' + tg.i : '') + ' @' + Math.round(t0 / 1000), user: kind,
      cam: tg ? tg.i : null, camEb: tg ? tg.c.eb : null, camLabel: tg ? camLabel(tg.c) : null, near, navOn: !!nav.active,
      heading: state.heading === null ? null : Math.round(state.heading),
      // v172: 궤적·속도는 운영자 차만 (공개 사용자는 카메라 후보 점과 진행 방향만 — 위치정보 최소 수집. 서버도 운영자 토큰 없는 궤적은 버린다)
      kmhNow: isOp() ? Math.round(state.speedKmh || 0) : undefined,
      trace: isOp() ? trace1.map((e) => [Math.round((e[0] - t0) / 1000)].concat(e.slice(1))) : undefined,
    }, extra || {}));
  }
  function passedChime() { chime(); logAlert('beep', '단속 통과 띠링'); }
  // 신호 카메라를 지난 거리(m, 아직 앞이면 음수). 길안내 중 경로 위면 경로를 따라 잰 거리, 아니면 진행 방향으로 잰 앞뒤 거리
  function camPast(f, tg, d) {
    if (nav.active && nav.onRoute && nav.routeCams) {
      const arr = nav.routeCams.get(tg.c);
      let at = null;
      if (arr) for (const x of arr) if (at === null || Math.abs(x - nav.along) < Math.abs(at - nav.along)) at = x;
      if (at !== null && Math.abs(at - nav.along) < 200) return nav.along - at;
    }
    if (state.heading === null) return null;
    return -d * Math.cos(toRad(angleDiff(bearing(f, camPt(tg.c)), state.heading)));
  }
  // 위치는 1초에 한 번 오므로(시속 60km 면 17m), 다음 위치가 오기 전에 신호 카메라를 2m 지날 거리면 그 시각에 경고를 내린다
  function sigPassSoon(tg, past) {
    clearTimeout(camState.sigT); camState.sigT = null;
    const v = state.speedKmh / 3.6;
    if (state.speedKmh < 20 || tg.c[4]) return;   // 천천히 다가가며 정지선에 설 수 있는 속도, 구간단속 카메라는 위치로만
    const ms = (SIGNAL_PAST - past) / v * 1000;
    if (!(ms > 0 && ms <= 1100)) return;
    camState.sigT = setTimeout(() => {
      camState.sigT = null;
      if (camState.target !== tg || tg.after || state.speedKmh < 20 || !prefs.cams) return;
      passCam(tg, state.fix, state.fix ? state.fix.t + ms : Date.now());
      camState.target = null;
      passedChime();
      renderCam();
    }, ms);
  }

  function evalCameras(f) {
    const now = f.t;
    camState.passed.forEach((t, i) => { if (now - t > 120000) camState.passed.delete(i); });
    camState.saidById.forEach((v, i) => { if (now - v.t > 180000) camState.saidById.delete(i); });
    if (!cams.loaded || !prefs.cams) { camState.target = null; camState.section = null; renderCam(); return; }
    const moving = state.speedKmh >= 8;
    let tg = camState.target;

    if (tg) {
      const cp = camPt(tg.c);
      const d = haversine(f, cp);
      tg.d = d;
      tg.r = camDist(f, tg.c);
      if (d < tg.minD) tg.minD = d;
      // 정지 중 GPS 흔들림을 '지나감'으로 오인하지 않도록, 움직이는 중이고 카메라가 뒤쪽에 있을 때만 인정
      const behind = state.heading === null || angleDiff(bearing(f, cp), state.heading) > 90;
      // v161: 길안내 경로 위면 경로를 따라 지난 거리로 판정한다(유턴·고리 경로에서 옆 차로 카메라 옆을 지나도 '지남'이 아니다)
      const rp = !tg.after ? routePast(tg.c) : null;
      const past = !tg.after && isSignalCam(tg.c) ? (rp !== null ? rp : camPast(f, tg, d)) : null;   // 신호 카메라를 지난 거리 (앞이면 음수)
      // v161: GPS 가 한 번 앞으로 튀어 신호 카메라를 '지난' 것으로 보이면(1초에 갈 수 있는 거리의 두 배 넘게 한꺼번에) 다음 위치로 한 번 더 확인
      const jump = past !== null && tg.lastPast != null && past - tg.lastPast > Math.max(40, state.speedKmh / 3.6 * 2);
      if (past !== null) tg.lastPast = past;
      // v289: 예전엔 셋 다 '가장 가까웠던 거리 80m 안'이어야 지남이었다 — 카메라 점이 경로에서 80m 넘게 떨어진 곳(점 오차·나란한 길)은
      //   지남으로 안 잡혀 150m 를 더 가서야(아래 '방향을 틀어 벗어남') 카드·속도가 내려갔다. 이제 경로를 따라 카메라 자리를 넘었거나,
      //   카메라가 뒤에 있고 진행 방향으로 3m 넘게 지났거나 가장 가까웠던 뒤 5m 넘게 멀어지면 지남이다
      const sigPass = past !== null && past >= SIGNAL_PAST && !jump;
      const routePass = rp !== null && !isSignalCam(tg.c) && rp >= 0;
      const geoPast = state.heading === null ? null : -d * Math.cos(toRad(angleDiff(bearing(f, cp), state.heading)));   // 진행 방향으로 지난 거리
      const geoPass = rp === null && behind && ((geoPast !== null && geoPast >= 3) || d > tg.minD + 5);
      if (!tg.after && moving && (sigPass || routePass || geoPass)) {   // 카메라를 지나감
        passCam(tg, f, now);
      }
      if (tg.after) {
        const gone = routePast(tg.c), hold = camHold(tg.c);
        if ((gone !== null ? gone : d) >= hold || (hold === CAM_HOLD && now - (tg.afterT || now) >= CAM_HOLD_MS)) { // 단속 지점을 다 지났다: 경고를 내리고 '띠링' 한 번
          camState.target = tg = null;
          passedChime();
        }
      } else if (Math.min(d, tg.r) > camRange(tg.c, tg.r) + 300) {
        camState.target = tg = null;
      } else if (moving && d > 150 && !isAhead(f, tg.c, d, true)) {
        // 방향을 틀어 벗어남. v161: 위치가 1초에 10번 오면 세 번이 0.3초라 카드가 깜빡였다 — 1.5초 넘게 벗어나 있으면 내린다
        if (!tg.missAt) tg.missAt = now;
        if (now - tg.missAt >= 1500) camState.target = tg = null;
      } else if (moving && d > 25 && d <= 150 && camHasDir(tg.c) && !nav.active && state.heading !== null &&
                 angleDiff(tg.c.eb, state.heading) > 120) {
        // 가까이 와서 보니 왼쪽(반대편 차로) 카메라였다: 길안내 없이 멀리서 방향만 보고 잡은 경우
        if (!tg.oppAt) tg.oppAt = now;
        if (now - tg.oppAt >= 800) camState.target = tg = null;
      } else {
        tg.missAt = 0; tg.oppAt = 0;
        if (past !== null && moving) sigPassSoon(tg, past);   // 다음 위치가 오기 전에 지나갈 거리면 그 시각에 끈다
      }
    }

    if (moving && (state.heading !== null || nav.active)) {
      // v161 (2026-11-20 점검): 경고 칸은 하나라 순서를 한 가지 거리(camDist)로 매긴다. 가장 가까운 카메라 뒤 300m 안에
      // 제한속도가 더 낮은 속도 카메라가 있으면 그것을 먼저 보여 준다(50 뒤 62m 의 30 이 29m 앞에서야 떴다 — #16985 → #16982).
      // 같은 자리 행이 여럿(대한로 80 과 어린이 30)이면 가장 낮은 제한속도. 지나간 뒤 남은 30m 동안에도 앞 카메라가 있으면 바로 넘긴다
      const cand = [];
      for (const it of camsNear(f.lat, f.lng, CAM_SCAN)) {
        if (camState.passed.has(it.i)) continue;
        if (tg && it.i === tg.i) { if (!tg.after) cand.push({ i: it.i, c: it.c, r: tg.r, d: tg.d }); continue; }
        if (camUserNo(it.c, state.heading)) continue;          // 사용자가 '틀림'으로 신고한 카메라 (이 방향)
        // 구간 끝 카메라는 구간 안에서만. v135 (2026-11-16 경부 상행 '구간단속 끝 110' 놓침: 수원신갈IC 로 구간 중간에 들어와 시작을 못 봄):
        // 찍는 방향을 아는 끝 카메라는 구간 밖이어도 그 지점 단속 카메라로 알린다 (끝 지점도 속도를 잰다. 반대 방향은 방향으로 걸러진다).
        // v161: 방향을 모르는 끝 카메라도 길안내 경로 위(15m 안)면 알린다
        if (it.c[4] === 2 && !camState.section && !camHasDir(it.c) && !routeTrusted()) continue;
        // 구간 안에서 시작 카메라: 방향을 모르면(반대 방향 시작일 수 있다) 무시, 내 방향이면 새 구간 (v161: 예전엔 모두 무시해 끝을 놓치면 옛 구간이 남았다)
        if (it.c[4] === 1 && camState.section && !camHasDir(it.c)) continue;
        // 연 지 500m 안의 구간 끝 카메라는 앞 구간의 끝이다: '구간단속 시작' 바로 뒤에 '구간단속 끝' 카드를 띄우지 않는다
        if (it.c[4] === 2 && camState.section && state.odo - camState.section.d0 < 500) continue;
        if (it.d > alertRange(it.c) + 400 && !(routeTrusted() && nav.routeCams && nav.routeCams.has(it.c))) continue;
        const r = camDist(f, it.c);
        if (r > camRange(it.c, r)) continue; // 도로 종류별 경고 거리 밖 (터널 안 카메라는 입구 300m 앞부터)
        if (!isAhead(f, it.c, it.d)) continue;
        cand.push({ i: it.i, c: it.c, r, d: haversine(f, camPt(it.c)) });
      }
      // 3km 보다 깊은 터널 안 카메라는 주변 찾기(3km)에 안 잡힌다: 경로 위 카메라 목록에서 더한다
      if (routeTrusted() && ensureRouteCams()) {
        for (const x of nav.routeCamList) {
          const r = x.at - nav.along;
          if (r < 0 || r > 6000) continue;
          if (r <= CAM_SCAN || cand.some((y) => y.i === x.i) || camState.passed.has(x.i) || (tg && x.i === tg.i)) continue;
          if (!camWanted(x.c) || camUserNo(x.c, state.heading) || !routeTunnelAt(x.at) || r > camRange(x.c, r)) continue;
          cand.push({ i: x.i, c: x.c, r, d: haversine(f, camPt(x.c)) });
        }
      }
      const want = pickCam(cand);
      const cur = tg && !tg.after ? cand.find((x) => x.i === tg.i) : null;
      let take = null;
      if (want && (!tg || tg.after)) take = want;
      else if (want && cur && want.i !== cur.i) {
        // 지금 것보다 30m 넘게 가깝거나, 제한속도가 더 낮으면 바꾼다 (둘 다 아니면 그대로: 비슷한 거리의 두 카메라 사이에서 오가지 않게)
        if (want.r < cur.r - 30 || camEffLimit(want.c) < camEffLimit(cur.c)) take = want;
      } else if (want && tg && !cur) take = want;
      if (take && (!tg || take.i !== tg.i)) {
        if (tg && tg.after) passedChime();   // 앞 카메라를 다 지나기 전에 다음 카메라로 넘긴다: '띠링'은 그대로
        // 굽은 길에서 잠깐 놓쳤다 다시 잡혀도 같은 안내를 반복하지 않게 이전 안내 기록을 이어 쓴다
        let rec = camState.saidById.get(take.i);
        if (!rec) { rec = { said: {}, t: now }; camState.saidById.set(take.i, rec); }
        rec.t = now;
        camState.target = tg = { i: take.i, c: take.c, d: take.d, r: take.r, minD: take.d, first: take.r, said: rec.said, at: now, flag: camFlag(take.c, state.heading, now) };
      }
    }

    const s = camState.section;
    if (s) {
      const done = state.odo - s.d0;
      // 끝 카메라를 못 지나간 것으로 보일 때의 안전장치. 길안내 경로에서 끝 카메라가 앞에 보이면 길이로 끝내지 않는다
      // (데이터의 구간 길이는 어림값이라 실제보다 짧을 수 있다)
      const rem = sectionRemainRoute(s), routeKnows = rem !== null;
      if (routeKnows) { s.endSeen = true; s.lastRem = rem; }
      // v290 (2026-11-28 19:07 의견 '구간 단속 시작 지점만 지나고 끝나는 지점 안 지났을 때 계속 나옵니다'): 시작을 지나고 구간 길을 벗어나면
      //   (끝 카메라 전에 나가는 출구·다른 길) 예전엔 '구간 길이 × 1.3 + 400m' 또는 45분까지 구간 칸·평균·제한이 남았다.
      //   길안내 경로를 믿을 수 있는데 끝 카메라가 더는 앞에 없으면(본 적이 있거나 1.5km 넘게 왔는데) 닫는다 — 끝 바로 앞(150m)이었으면 '끝났습니다'.
      //   길안내가 없거나 경로를 벗어났으면 800m 넘게 왔는데 시작 자리에서 곧은 거리가 그 반도 안 되면(돌아섬·빠져나감) 닫는다
      const trusted = nav.active && !!nav.pts && routeTrusted();
      // v380: 경로를 다시 받을 때마다 남은 경로가 끝 카메라를 지나는지 다시 본다 — 안 지나면 바로 조용히 닫는다 (1.5km 를 기다리지 않음)
      if (trusted && s.missKey !== nav.pts) { s.missKey = nav.pts; s.miss = secEndAhead(s) === false; }
      if (trusted && !routeKnows && s.miss) {
        report('info', { msg: 'section closed off route', early: true, done: Math.round(done) });
        endSection(true);
      } else if (trusted && !routeKnows && (s.endSeen || done > 1500)) {
        report('info', { msg: 'section closed off route', done: Math.round(done), seen: !!s.endSeen, last: s.lastRem == null ? null : Math.round(s.lastRem) });
        endSection(!(s.lastRem != null && s.lastRem < 150));
      } else if (!trusted && s.p0 && done > 800 && haversine(f, s.p0) < done * 0.45) {
        report('info', { msg: 'section closed off road', done: Math.round(done) });
        endSection(true);
      // v161: 길이를 끝내 모르면 40km 를 넘게 가면 닫는다 (예전엔 45분까지 옛 구간 평균·제한속도가 남았다)
      } else if ((!routeKnows && (s.len ? done > s.len * 1.3 + 400 : done > 40000)) || now - s.t0 > 45 * 60000) endSection();
    }
    if (tg) announceCam(tg, f);
    // 경고 거리 밖의 다음 카메라를 3초마다 미리 찾아 둔다 ('다음 단속 2.4km').
    // 길안내 중에는 경로 위 카메라 중 다음 것(경로 거리, 20km 까지), 아니면 앞쪽 4km 안
    if (!tg && moving && f.t - (camState.peekAt || 0) > 3000) {
      camState.peekAt = f.t;
      let nx = null;
      if (nav.active && nav.pts) {
        ensureRouteCams();
        for (const it of nav.routeCamList || []) {
          const ahead = it.at - nav.along;
          if (ahead <= 0) continue;
          if (ahead > 20000) break;
          if (!camWanted(it.c) || camState.passed.has(it.i) || (it.c[4] === 2 && camState.section)) continue;
          if (haversine(f, { lat: it.c[0], lng: it.c[1] }) <= alertRange(it.c)) continue;
          nx = { i: it.i, c: it.c, at: it.at };
          break;
        }
      } else {
        for (const it of camsNear(f.lat, f.lng, 4000)) {
          if (it.d <= alertRange(it.c) || camState.passed.has(it.i) || it.c[4] === 2) continue;
          if (!isAhead(f, it.c, it.d)) continue;
          if (!nx || it.d < nx.d) nx = it;
        }
      }
      camState.peek = nx;
    } else if (tg || !moving) {
      camState.peek = null;
    }
    renderCam();
  }

  // v252 (2026-11-25 운전자 '네, 빼 줘' — keys 세션 네이버 확인: 정상 구간 안에서는 '구간단속 끝' 배지가 따로 없고 '남은 구간'이 0 으로 줄 뿐):
  //   구간이 열려 있을 때 그 구간의 끝 카메라는 화면 카드·음성('2킬로미터 앞, 구간단속 끝')·250m 알림음 없이 속으로만 쫓는다
  //   (지나면 구간을 닫고 '구간단속이 끝났습니다'). 남은 거리·남은 시간·구간평균은 구간 칸(secCard)과 속도 줄이 보여 준다
  const quietSecEnd = (c) => c[4] === 2 && !!camState.section;
  // 카메라 경고 문장 (v278: 녹음 조각 시험이 같은 함수로 모든 경우를 만들어 본다)
  function camSpeech(c, d) {
    const limit = c[2];
    // v161: 100m 안쪽에서 잡힌 카메라를 '100미터 앞'이라 하지 않고 실제 거리(10m 단위)로
    const dd = d >= 950 ? Math.round(d / 1000) + '킬로미터' : d >= 100 ? Math.round(d / 100) * 100 + '미터' : Math.max(10, Math.round(d / 10) * 10) + '미터';
    return dd + ' 앞, ' + camSpoken(c) + (limit > 0 ? '. 제한속도 ' + limit + '입니다.' : '입니다.');
  }
  function announceCam(tg, f) {
    if (tg.flag === 'doubt') return;   // v161: '틀림'으로 의심 표시한 카메라는 화면에만 (음성·경고음·과속 기록 없음)
    if (quietSecEnd(tg.c)) return;
    const c = tg.c, limit = c[2], d = camShownDist(tg);   // v161: 화면과 같은 거리(길안내 중이면 경로 거리)로 말하고 울린다
    // 단속 카메라 600m 앞부터 지나갈 때까지 제한을 넘으면 주행 기록에 (카메라마다 한 번, 가장 빨랐던 속도로)
    if (isSpeedCam(c) && limit > 0 && d < 600 && state.speedKmh > limit + 1) {
      const kmh = Math.round(state.speedKmh);
      if (!tg.said.evt) tg.said.evt = tripEvent({ kind: 'cam', label: camLabel(c), limit, kmh, lat: c[0], lng: c[1] });
      else if (kmh > tg.said.evt.kmh) { tg.said.evt.kmh = kmh; }
    }
    if (tg.after && (!isRear(c) || !(isOver(limit) && isSpeedCam(c)))) return;   // v289: 지난 보통 카메라는 경고음 없음
    if (!isSpeedCam(c)) { // 신호 전용 카메라: 짧게 한 번만 알린다 (속도 경고 없음)
      if (!tg.said.far && d <= 300) { tg.said.far = true; say('300미터 앞, 신호 단속 카메라입니다.', 1); }
      return;
    }
    const far = voiceRange(c); // 고속도로 2km · 고속화도로 1km · 일반도로 400m
    if (!tg.said.far && d <= far + 30) {
      tg.said.far = true;
      sayCam(tg, camSpeech(c, d), 2);
    }
    const over = isOver(limit);
    if (!tg.said.near && d <= 250) {
      tg.said.near = true;
      // v118 (2026-11-15 주행 중 요청 '속도초과 라는 나레이션 없애줘'): 과속이면 말 대신 높은 경고음 세 번 (빨간 카드·반복 경고음은 그대로)
      if (over) { beep(3, 1040); logAlert('beep', '제한 넘음 경고음 (카메라 250m 전, 음성 없음)'); }
      else { beep(1, 660); logAlert('beep', '카메라 250m 전 알림음'); }
    } else if (over && (tg.said.near || tg.after) && d <= 300 && f.t - camState.lastOverBeep >= 900) {
      // 과속 중에는 1초에 한 번, 짧게 한 번만 울린다 (GPS 가 1초에 한 번 오므로 900ms 로 둬서 한 번씩 빠지지 않게)
      camState.lastOverBeep = f.t;
      beep(1, 1040);
      logAlert('beep', '제한 넘음 반복 경고음 (' + Math.round(d) + 'm)');
    }
  }

  // v161 (2026-11-20 점검): 원본의 구간 길이(m)가 0 인 시작 카메라 98개, 1,000배 큰 것 35개(#2626 은 15,834km).
  // 1,000배는 km 를 m 로 한 번 더 곱한 것으로 보고 되돌리고, 300m~100km 밖이면 모름(0)으로 본다
  function secLen(c) {
    let L = c[5] || 0;
    if (L > 100000) L /= 1000;
    return L >= 300 && L <= 100000 ? L : 0;
  }
  // 길이를 모르면 앞쪽(진행 방향 45° 안) 40km 안의 같은 제한속도 구간 끝 카메라 중 가장 가까운 것까지 직선 거리 × 1.15
  function guessSecLen(c, f) {
    const h = state.heading;
    if (h === null || !f) return 0;
    let best = 0;
    for (const x of camsNear(f.lat, f.lng, 40000)) {
      if (x.c[4] !== 2 || x.c[2] !== c[2] || x.d < 500) continue;
      if (camHasDir(x.c) && angleDiff(x.c.eb, h) > 60) continue;
      if (angleDiff(bearing(f, { lat: x.c[0], lng: x.c[1] }), h) > 45) continue;
      if (!best || x.d < best) best = x.d;
    }
    return best ? best * 1.15 : 0;
  }
  function startSection(c, f) {
    // 앞 구간이 열려 있으면(끝을 못 지난 것으로 보이면) 조용히 닫고 새 구간을 연다
    if (camState.section) endSection(true);
    const len = secLen(c) || guessSecLen(c, f);
    const s = { limit: c[2], len, t0: f ? f.t : Date.now(), d0: state.odo, p0: f ? { lat: f.lat, lng: f.lng } : null };
    // v380: 길안내 경로가 이 구간의 끝 카메라를 지나지 않으면(끝 전에 빠지는 길·구간 안 목적지) 구간을 열지 않는다 — 구간 칸·평균·'구간단속 시작' 말 없이
    const ahead = secEndAhead(s);
    if (ahead === false) { report('info', { msg: 'section skipped off route', limit: c[2], len: Math.round(len || 0) }); return; }
    if (ahead === true) s.missKey = nav.pts;
    camState.section = s;
    say('구간단속 시작. 제한속도 ' + c[2] + '.', 2);
  }
  function endSection(quiet) {
    const s = camState.section;
    if (!s) return;
    // 구간 평균이 제한을 넘었으면 주행 기록에 남긴다
    const st = sectionStats(s);
    if (st.over && st.avg !== null) {
      tripEvent({ kind: 'sec', label: '구간단속', limit: s.limit, kmh: Math.round(st.avg), km: Math.round(st.done / 100) / 10 });
    }
    camState.section = null;
    if (!quiet) say('구간단속이 끝났습니다.', 1);
  }

  function renderCam() {
    const tg = camState.target && !quietSecEnd(camState.target.c) ? camState.target : null, card = $('#camCard');   // v252: 구간 안 끝 카메라는 카드 없이
    const pk = camState.peek, nxEl = $('#camNext');
    $('#camMissBtn').hidden = !prefs.cams || !(nav.active || state.speedKmh >= 5);   // v161: 카드가 떠 있어도 (앞 카메라를 알리는 사이 다른 걸 놓쳤을 수 있다)
    nxEl.hidden = !(pk && prefs.cams && !tg);
    if (!nxEl.hidden) {
      // 길안내 중이면 경로를 따라간 거리, 아니면 직선 거리
      const d = pk.at != null && nav.active ? Math.max(0, pk.at - nav.along)
        : state.fix ? haversine(state.fix, { lat: pk.c[0], lng: pk.c[1] }) : pk.d;
      // 테슬라 모드에서는 '다음 단속' 글자 없이 제한속도 표지 + 거리만 (표지만 봐도 안다). 글자는 화면 읽기용으로 남긴다
      // v192: 다음 단속 작은 표지도 AI 아틀라스 그림(보호구역·구간단속은 예전 그림)
      const nxImg = pk.c[6] || pk.c[4] || pk.c[3] === 9 ? null : camSignImg(pk.c);
      nxEl.innerHTML = '<span class="mini-sign' + (pk.c[3] === 3 ? ' k3' : '') + (pk.c[3] === 8 || isBox(pk.c) ? ' mob' : '') + (nxImg ? ' ai' + (nxImg.num ? ' ainum' : '') : '') + '"' +
        (nxImg ? ' style=\'background-image:' + nxImg.url.replace(/"/g, '&quot;') + '\'' : '') + '><span class="msn">' + (pk.c[2] || '?') + '</span></span><span class="nx-label">다음 단속 </span><b>' + fmtDist(d) + '</b>';
      nxEl.setAttribute('aria-label', '다음 단속 ' + fmtDist(d));
      nxEl._d = d;
    }
    if (!tg || !prefs.cams) {
      // 테슬라 모드에서 서랍이 열려 있으면 위로 접히는 동안(0.36초)은 내용을 그대로 두었다가 숨긴다.
      // 서랍에 남는 것(구간단속·하이패스)이 있으면 접지 않고 카드만 뺀다
      if (!card.hidden && drawerAnimated() && !drawerKeeps('#camCard')) startDrawerClose();
      else if (!drawer.closing) card.hidden = true;
    } else {
      cancelDrawerClose();
      card.hidden = false;
      const speedCam = isSpeedCam(tg.c);
      const doubt = tg.flag === 'doubt';
      $('#camLimit').textContent = speedCam ? (doubt ? '?' : (tg.c[2] || '?')) : '신호';
      card.classList.toggle('doubt', doubt);
      card.classList.toggle('crowd', !!tg.c.crowd && !isUserSpot(tg.c));   // v175: 확인 전 자동 반영 고침이 바꾼 카메라
      // v161: 틀림 버튼은 화면에 그려진 카메라에 묶는다. 카드가 다른 카메라로 바뀐 뒤 1초 동안은 누름을 무시한다
      if (card._camI !== tg.i) { card._camI = tg.i; card._camAt = Date.now(); }
      // 지나간 뒤에도 CAM_HOLD(30m)까지는 카메라 바로 앞인 것처럼 그대로 보여 주고(오차 거리는 따로 알리지 않음), 그 뒤 사라진다
      $('#camType').textContent = camLabel(tg.c);
      $('#camKind').textContent = camShort(tg.c);   // v191: 종류 띠 (긴 이름은 #camType·화면 읽기용)
      card.dataset.band = camBand(tg.c);
      // v192: 카드는 원래 모양(운전자 '원래 우리 스타일대로 해 줘'), 표지만 AI 아틀라스 그림. 구간단속은 표지도 예전 그림('구간단속은 기존께 더 좋은거 같아')
      const secCam = !loneSecEnd(tg.c) && (tg.c[4] === 1 || tg.c[4] === 2 || tg.c[3] === 9);
      card.classList.toggle('seccam', secCam);
      const sgEl = card.querySelector('.cam-sign'), sgImg = secCam ? null : camSignImg(tg.c, doubt || !speedCam), sgUrl = sgImg ? sgImg.url : '';
      card.classList.toggle('aisign', !!sgImg);
      card.classList.toggle('ainum', !!(sgImg && sgImg.num));   // 숫자까지 그린 그림이면 얹은 숫자는 숨긴다 (글은 화면 읽기·시험용으로 남김)
      if (sgEl.dataset.img !== sgUrl) { sgEl.style.backgroundImage = sgUrl; sgEl.dataset.img = sgUrl; }
      // v112: 지나친 뒤 '0m' 대신 '통과'. v194: 후면단속은 지난 뒤가 단속 자리라 네이버처럼 '후면단속 중'
      $('#camDist').textContent = tg.after ? (isRear(tg.c) ? '후면단속 중' : isSecStart(tg.c) ? '시작' : '통과') : fmtDist(camShownDist(tg));
      // v270 (네이버 마북 '후면단속 중'): 지난 뒤에는 거리 띠 없이 표지 밑 검은 둥근 띠 '후면단속 중' 하나만 — 종류 줄이 그 띠가 되고 거리·막대는 숨긴다
      const rearAfter = !!tg.after && isRear(tg.c) && !spotUnchecked(tg.c);
      card.classList.toggle('rear-after', rearAfter);
      if (rearAfter) $('#camType').textContent = '후면단속 중';
      const sd = camShownDist(tg);
      card._d = tg.after ? 0 : Math.max(0, sd);   // 서랍 칸 순서 (v158)
      const span = Math.max(Number.isFinite(tg.first) ? tg.first : sd, 300);
      $('#camBar').style.width = tg.after ? '100%' : Math.max(0, Math.min(100, (1 - sd / span) * 100)) + '%';
      card.classList.toggle('over', speedCam && !doubt && camLive(tg) && isOver(tg.c[2]) && sd < 600);
      card.classList.toggle('signal', !speedCam);
      card.classList.toggle('mobile', tg.c[3] === 8 || isBox(tg.c) || spotUnchecked(tg.c)); // 이동식·박스형·확인 전 신고 지점은 파란색 (v114, v169, v208)
      card.classList.toggle('box', isBox(tg.c));
      // v264 (keys 네이버 확인): 후면단속은 검은 띠 흰 글씨 '후면단속', 지난 뒤 REAR_HOLD 동안 '후면단속 중' (과속 경고 색 유지)
      card.classList.toggle('rear', isRear(tg.c) && !spotUnchecked(tg.c));
      card.classList.toggle('sigspeed', tg.c[3] === 3); // 신호·과속: 표지 위에 작은 신호등
      // 어린이·노인 보호구역: 도로 주의 표지 모양 타일 (삼각 표지 + 빨간 띠에 남은 거리 + '어린이보호' 와 제한속도)
      const zone = tg.c[6] === 2 ? 'kid' : tg.c[6] === 1 ? 'elder' : '';
      card.classList.toggle('zonecam', !!zone);
      if (zone) {
        const sign = $('#ztSign');
        if (sign.dataset.zone !== zone) { sign.innerHTML = zone === 'kid' ? SIGN_KID : SIGN_ELDER; sign.dataset.zone = zone; }
        $('#ztDist').textContent = tg.after ? '통과' : fmtDist(camShownDist(tg));
        $('#ztLabel').textContent = zone === 'kid' ? '어린이보호' : '노인보호';
        $('#ztLimit').textContent = speedCam ? (doubt ? '?' : (tg.c[2] || '?')) : '신호';
      }
      // 테슬라 모드: 과속 정보 밑에 작은 주의 표지 (CSS 가 테슬라 모드에서만 보여 준다)
      const zb = $('#zoneBadge');
      zb.hidden = !zone;
      if (zone && zb.dataset.zone !== zone) {
        $('#zbSign').innerHTML = zone === 'kid' ? SIGN_KID : SIGN_ELDER;
        $('#zbLabel').textContent = zone === 'kid' ? '어린이 조심' : '노인 조심';   // 표지·카드의 '노인보호'와 같은 낱말
        zb.dataset.zone = zone;
      }
    }
    if (card.hidden) $('#zoneBadge').hidden = true;
    camMissLabel();   // v244: 오늘 내가 신고한 카드면 '↩ 신고 취소'
    renderSection();
    renderCamAvg();
    renderMySpeed();
    renderLimit();
    syncDrawer();
    fitColumn();   // v275: 단속 카드가 생기거나 없어지면 왼쪽 칸 높이를 다시 본다
  }
  // ---------- 단속 서랍 (테슬라 모드: 길안내 패널 밑에서 스르륵) ----------
  // 안의 것(단속 카드·내 속도·보호구역 표지·구간단속 카드·하이패스) 중 하나라도 보이면 열고, 다 숨으면 접는다
  const drawer = { t: 0, hideT: 0, closing: false };
  const DRAWER_ITEMS = ['#laneRow', '#juncCard', '#camCard', '#mySpeed', '#zoneBadge', '#secCard', '#tollCard', '#sideBadge'];   // v289: 배지도 서랍 안
  const drawerAnimated = () => !testPage && $('#app').classList.contains('tesla') && $('#camDrawer').classList.contains('open');
  // q 를 빼도 서랍에 남는 것이 있는지 (내 속도·보호구역 표지는 단속 카드에 딸려 함께 빠진다)
  const drawerKeeps = (q) => ['#laneRow', '#juncCard', '#secCard', '#tollCard'].some((x) => x !== q && !$(x).hidden) ||
    (q !== '#camCard' && !$('#camCard').hidden);
  function syncDrawer() {
    const dr = $('#camDrawer');
    orderAlerts();   // v158: 서랍 칸·작은 칸을 가까운 순서로
    if (drawer.closing) return;
    const any = DRAWER_ITEMS.some(drawerShows);   // v275: 접혀서 CSS 로 숨은 칸(분기 그림 때 단속 카드 등)은 빼고
    if (any === dr.classList.contains('open')) return;
    clearTimeout(drawer.t);
    // 처음 보일 때 접힌 상태에서 한 번 그린 뒤 열어야 내려오는 움직임이 보인다
    if (any) { if (testPage) dr.classList.add('open'); else drawer.t = setTimeout(() => dr.classList.add('open'), 30); }
    else dr.classList.remove('open');
  }
  function startDrawerClose() {
    if (drawer.closing) return;
    drawer.closing = true;
    $('#camDrawer').classList.remove('open');
    drawer.hideT = setTimeout(() => {
      drawer.closing = false;
      if (!camState.target) $('#camCard').hidden = true;
      if (!tollState.g) $('#tollCard').hidden = true;
      if (!juncState.g) $('#juncCard').hidden = true;
      if (!laneState.rowHit) $('#laneRow').hidden = true;
      syncDrawer();
    }, 360);
  }
  function cancelDrawerClose() {
    if (!drawer.closing) return;
    clearTimeout(drawer.hideT);
    drawer.closing = false;
  }
  // ---------- 가까운 것이 위로 (v158) ----------
  // 2026-11-17 20:04 이배재터널 안 운전자 '우리 가까운 순서가 위로 올라오기로 했는데 … 전체적으로 확인해볼래':
  // 안내 카드 밑 줄(그다음 안내·터널·휴게소·주차장 입구), 단속 서랍 칸(차로·분기점 그림·단속·구간단속·하이패스),
  // 서랍 밑 작은 칸(과속방지턱·주정차 단속·주의 표지·다음 단속)을 각 묶음 안에서 차에서부터 경로를 따라 잰 거리(_d)가 가까운 것이 위로.
  // 이웃한 두 칸은 아래 칸이 ROW_HYST 넘게 더 가까울 때만 자리를 바꾼다 (같은 교차로처럼 거리가 비슷하면 지금 순서 그대로 — 오르내리지 않게).
  // 숨은 칸은 보이는 칸 밑에 처음(HTML) 순서대로 모아 둔다 (새로 뜨는 칸은 맨 밑에서 시작해 더 가까우면 그 자리에서 바로 올라간다).
  // 바꿀 것이 없으면 DOM 을 건드리지 않는다. groups: [[기준 칸, 함께 다니는 칸…], …] (HTML 순서), 기준 칸이 보일 때만 센다
  const ROW_HYST = 25;
  const docBefore = (a, b) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
  function orderByDist(groups) {
    groups = groups.filter((g) => g[0]);
    if (groups.length < 2) return false;
    const shown = (g) => !g[0].hidden && Number.isFinite(g[0]._d);
    const cur = groups.slice().sort((a, b) => (docBefore(a[0], b[0]) ? -1 : 1));   // 지금 DOM 순서
    const want = cur.filter(shown);
    for (let pass = 0; pass < want.length; pass++) {
      let swapped = false;
      for (let k = 0; k + 1 < want.length; k++) {
        if (want[k + 1][0]._d < want[k][0]._d - ROW_HYST) { const t = want[k]; want[k] = want[k + 1]; want[k + 1] = t; swapped = true; }
      }
      if (!swapped) break;
    }
    for (const g of groups) if (!shown(g)) want.push(g);
    const flat = (list) => list.reduce((a, g) => a.concat(g.filter(Boolean)), []);
    const wantEls = flat(want), curEls = flat(cur).sort((a, b) => (docBefore(a, b) ? -1 : 1));
    if (wantEls.every((el, k) => el === curEls[k])) return false;
    const parent = curEls[0].parentNode;
    let at = curEls[0].previousSibling;
    for (const el of wantEls) {
      if (el.parentNode !== parent) continue;
      if (at) at.after(el); else parent.prepend(el);
      at = el;
    }
    return true;
  }
  // 서랍 칸과 서랍 밑 작은 칸 (서랍이 접히는 동안은 그대로). 내 속도 띠는 단속 카드에 딸려 다닌다(테슬라 모드에서는 CSS 로 서랍 맨 위)
  function orderAlerts() {
    if (drawer.closing) return;
    orderByDist([[$('#laneRow')], [$('#juncCard')], [$('#camCard'), $('#mySpeed'), $('#zoneBadge')], [$('#secCard')], [$('#tollCard')]]);
    orderByDist([[$('#bumpCard')], [$('#parkCard')], [$('#signCard')], [$('#camNext')]]);
  }
  // 구간단속 계산: 평균 속도, 남은 거리, 평균을 넘었을 때 남은 구간에서 지킬 속도(need)
  function sectionStats(s) {
    const now = state.fix ? state.fix.t : Date.now();
    const dt = (now - s.t0) / 1000, done = state.odo - s.d0;
    const avg = dt >= 8 ? done / dt * 3.6 : null;
    const remain = sectionRemain(s, done);
    const lt = prefs.camKmh ? overAt(s.limit) : s.limit;   // v315 경고 여유 km/h (기본은 제한속도 그대로)
    const over = avg !== null && avg > lt;
    let need = null;
    // 평균이 제한을 넘었으면, 끝까지 남은 거리를 이 속도 이하로 달리면 평균이 제한 안으로 들어온다
    if (over && remain !== null && remain > 150) {
      const leftS = (done + remain) / (lt / 3.6) - dt; // 제한속도로 달렸을 때 걸렸을 시간 - 이미 쓴 시간
      need = leftS > 0 ? remain / leftS * 3.6 : 0;
    }
    // v137: 남은 시간 = 구간 전체를 제한속도로 달린 시간 - 이미 쓴 시간 (이보다 빨리 끝 카메라에 닿으면 평균이 제한을 넘는다).
    // 2026-11-16 네이버 '구간평균 84 · 남은 구간 2.6km · 01:32'(2,794m 구간 앞 200m 를 84km/h)와 같은 계산
    const minLeft = remain !== null ? Math.max(0, (done + remain) / (s.limit / 3.6) - dt) : null;
    return { avg, done, remain, over, need, minLeft };
  }
  const mmss = (sec) => { const t = Math.round(sec); return String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0'); };
  function renderSection() {
    const s = camState.section, card = $('#secCard');
    if (!s) { card.hidden = true; return; }
    card.hidden = false;
    const st = sectionStats(s);
    card._d = st.remain !== null ? st.remain : 0;   // 서랍 칸 순서 (v158): 구간 끝까지
    $('#secLimit').textContent = s.limit;
    $('#secAvg').textContent = st.avg === null ? '-' : Math.round(st.avg);
    let line = st.remain !== null ? '남은 거리 ' + fmtDist(st.remain) + (st.minLeft !== null ? ' · ' + mmss(st.minLeft) : '') : fmtDist(st.done) + ' 주행';
    if (st.need !== null) {
      if (st.need >= 20) {
        line += ' · ' + Math.floor(st.need) + ' km/h 이하로';
        // v122 (2026-11-15 밤 '속도 초과라는 말 없애줘 놀란다 자꾸'): 말 없이 구간마다 한 번 알림음만 (카드의 '평균 초과'·남은 구간 속도는 그대로)
        if (!s.warned) { s.warned = true; beep(2, 880); logAlert('beep', '구간 평균 제한 넘음 알림음 (음성 없음)'); }
      } else {
        line += ' · 평균 초과';
      }
    }
    $('#secRemain').textContent = line;
    card.classList.toggle('over', st.over);
    // v286 (운전자 '몇 키로 구간 단속인지 안 나와 있어서 … 평균속도 밑으로 표기 해줘도 괜찮을까 그 빈 공간', 네이버 구간 칸): 테슬라 화면은
    //   빨간 원 제한 표지 · 남은 구간 · 남은 시간 (평균은 위 속도 칸에 노랑). 예전 '제한 100' 글자는 밝은 카드에서 흰 글씨라 안 보였다
    $('#secSignN').textContent = s.limit;
    $('#secRemD').textContent = st.remain !== null ? fmtDist(st.remain) : fmtDist(st.done) + ' 주행';
    $('#secRemT').textContent = st.minLeft !== null ? mmss(st.minLeft) : '';
    const need = st.need !== null ? (st.need >= 20 ? Math.floor(st.need) + ' km/h 이하로' : '평균 초과') : '';
    $('#secNeed').textContent = need; $('#secNeed').hidden = !need;
  }
  // 경고 카드(예: '구간단속 끝 1.4km') 오른쪽 끝에 구간 평균 속도를 붙인다
  // 테슬라 모드에서 단속 경고가 떠 있으면 바로 밑에 내 속도 (구간단속 중이거나 속도 카메라 앞). 제한을 넘으면 빨갛게
  function renderMySpeed() {
    const el = $('#mySpeed'), tg = camState.target, s = camState.section;
    const pl = pointLimit();
    const lim = !prefs.cams ? null : s ? (pl && pl < s.limit ? pl : s.limit) : camLive(tg) && tg.flag !== 'doubt' && isSpeedCam(tg.c) ? (tg.c[2] || null) : null;
    if (!lim) { el.hidden = true; return; }
    el.hidden = false;
    $('#mySpeedVal').textContent = Math.round(state.speedKmh);
    // v137 (2026-11-16 사용자: '제한 백인건 알고 있으니까 그 제한 쪽에다가 평균 속도를 넣어 주면'): 구간단속 중에는 '제한 100' 자리에 구간 평균.
    // 평균이 제한을 넘으면 빨갛게 (칸이 빨가면 노랗게). 제한은 위 빨간 표지에 그대로 보인다
    const em = $('#mySpeedLim');
    if (s && lim === s.limit) {
      const st = sectionStats(s);
      // v286 (운전자 '구간 평균 나와있는 숫자는 노란색으로 네이버지도랑 맞춰 주고'): 숫자는 네이버처럼 어두운 칸 위 노랑
      em.innerHTML = '<small>구간평균</small><span class="avgv">' + (st.avg === null ? '-' : Math.round(st.avg)) + '</span>';
      em.classList.toggle('avg-over', st.over);
    } else {
      // v290 (운전자 '저거 40표지판이랑 과속단속.. 그림도 빼줘'): 그림이 뜬 동안(단속 카드 대신)·단속 카드가 접혔을 때는 속도 칸 오른쪽 '제한 40' 밑에
      //   단속까지 남은 거리와 종류를 작게 ('370m · 과속단속'). 그림 밑 단속 줄(표지 원·거리 띠)은 없앴다
      const app = $('#app'), inBox = (app.classList.contains('jx-time') || app.classList.contains('fo-cam')) && camLive(tg) && !s;
      if (inBox) {
        const k = camShort(tg.c), d = tg.after ? (isRear(tg.c) ? '후면단속 중' : '통과') : fmtDist(camShownDist(tg));
        em.innerHTML = '<span class="limt">제한 ' + lim + '</span><small class="cdist">' + esc(d) + (k && !tg.after ? ' · ' + esc(k) : '') + '</small>';
      } else em.textContent = '제한 ' + lim;
      em.classList.toggle('withd', inBox);
      em.classList.remove('avg-over');
    }
    el.classList.toggle('over', isOver(lim));
  }
  function renderCamAvg() {
    const el = $('#camAvg'), hint = $('#camHint'), s = camState.section;
    // v252: 구간 안 끝 카메라는 카드가 없다 — 카드 밑 구간 줄도 없어야 구간 칸(#secCard)이 보인다 (CSS 가 카드 줄이 있으면 구간 칸을 숨긴다)
    if (!s || !camState.target || quietSecEnd(camState.target.c)) { el.hidden = true; hint.hidden = true; hint.classList.remove('sec', 'over'); return; }
    const st = sectionStats(s);
    // v137: 평균은 위 속도 칸('구간평균 80')으로 옮겼다. 거리 옆에 붙이면 '틀림' 버튼과 겹쳤다(2026-11-16 사진).
    // 게이지 밑 한 줄: 남은 시간(네이버처럼) + 평균을 넘었으면 남은 구간에서 지킬 속도
    el.hidden = true;
    const need = st.need !== null && st.need >= 20 ? Math.floor(st.need) + ' km/h 이하로' : st.over ? '평균 초과' : '';
    const line = [st.minLeft !== null ? '남은 시간 ' + mmss(st.minLeft) : '', need].filter(Boolean).join(' · ');
    hint.hidden = !line;
    hint.textContent = line;
    hint.classList.add('sec');
    hint.classList.toggle('over', st.over);
  }
  // 구간단속 남은 거리: 길안내 중이면 경로 위 구간 끝 카메라까지의 실제 거리(데이터의 구간 길이는 어림값이거나 비어 있음),
  // 아니면 데이터의 구간 길이 - 달린 거리. 모르면 null
  function sectionRemainRoute(s) {
    if (!(nav.active && nav.pts)) return null;
    ensureRouteCams();
    for (const x of nav.routeCamList || []) {
      if (x.c[4] !== 2 || x.c[2] !== s.limit) continue;
      const ahead = x.at - nav.along;
      if (ahead < -20) continue;
      if (ahead > Math.max(s.len || 0, 5000) * 1.5) break;
      return Math.max(0, ahead);
    }
    return null;
  }
  // v380 (운전자 녹음 2026-12-21 00:57 양재대로 60 구간 안에서 '난 구간단속 대상이 아니지 않나?' — 끝 카메라 전에 빠지면 구간단속은 필요 없다):
  //   v290 은 경로 위 카메라 목록(차로 위 점 15m · 찍는 방향 35°)에 끝 카메라가 없으면 1.5km 를 더 가서야 닫았다 (목록은 자료 자리·방향이
  //   조금만 어긋나도 끝 카메라를 못 찾으니 바로 닫지 못했다). 이제 자리로만 본다: 이 구간의 끝 카메라 후보(시작 자리에서 구간 길이 × 1.6 + 500m 안,
  //   같은 제한, 시작 자리에서 300m 넘게 앞, 찍는 방향이 시작→끝 방향과 75° 안)가 있고, 남은 길안내 경로가 그중 어느 것의 60m 안도 지나지 않으면 false.
  //   그날 주행은 '지하차도 오른쪽 옆길'로 갔다가 양재대로로 다시 합쳐 끝 카메라 23m 옆을 지났다 — 이런 길은 끝 카메라 60m 안을 지나니 그대로 연다.
  //   경로를 못 믿거나(길안내 없음·벗어남) 자료에 끝 카메라 후보가 없으면 null (예전 규칙 그대로)
  const SEC_END_NEAR = 60;
  function secEndAhead(s) {
    if (!(nav.active && nav.pts && nav.cum && nav.pts.length > 1 && s.p0 && routeTrusted())) return null;
    const reach = Math.max(s.len || 0, 2000) * 1.6 + 500;
    const ends = camsNear(s.p0.lat, s.p0.lng, reach).filter((x) => x.c[4] === 2 && x.c[2] === s.limit && x.d > 300 &&
      (!camHasDir(x.c) || angleDiff(x.c.eb, bearing(s.p0, { lat: x.c[0], lng: x.c[1] })) <= 75));
    if (!ends.length) return null;
    const P = nav.pts, C = nav.cum, from = nav.along - 50, to = nav.along + reach + 500;
    for (let i = 0; i < P.length - 1; i++) {
      if (C[i + 1] < from) continue;
      if (C[i] > to) break;
      for (const x of ends) {
        if (projectSeg({ lat: x.c[0], lng: x.c[1] }, P[i], P[i + 1]).dist <= SEC_END_NEAR || projectSeg(camPt(x.c), P[i], P[i + 1]).dist <= SEC_END_NEAR) return true;
      }
    }
    return false;
  }
  function sectionRemain(s, done) {
    const r = sectionRemainRoute(s);
    if (r !== null) return r;
    return s.len ? Math.max(0, s.len - done) : null;
  }
  // v161 (2026-11-20 점검): 구간단속 안에서도 앞의 지점 카메라(어린이보호구역 30 등)가 더 낮으면 그 값을 보여 준다
  function pointLimit() {
    const tg = camState.target;
    return tg && !tg.after && tg.flag !== 'doubt' && camShownDist(tg) < 1000 && isSpeedCam(tg.c) && tg.c[4] !== 1 && (tg.c[4] !== 2 || loneSecEnd(tg.c)) && tg.c[2] > 0 ? tg.c[2] : null;
  }
  function currentLimit() {
    const s = camState.section, p = pointLimit();
    if (s) return p && p < s.limit ? p : s.limit;
    const tg = camState.target;
    return camLive(tg) && tg.flag !== 'doubt' && camShownDist(tg) < 1000 && isSpeedCam(tg.c) ? (tg.c[2] || null) : null;
  }
  function renderLimit() {
    const lim = currentLimit();
    $('#limitSign').hidden = !lim;
    if (lim) $('#limitVal').textContent = lim;
    $('#speed').classList.toggle('over', !!lim && isOver(lim));
  }
  function refreshCamMarkers(f) {
    if (!mapA || !mapA.setCameras) return;
    if (!cams.loaded || !prefs.cams) { mapA.setCameras([]); camState.markerAt = null; return; }
    // 250m 넘게 움직였거나(길안내 없이는 방향이 30° 넘게 바뀌어도) 다시 고른다
    const turned = !nav.active && state.heading !== null && camState.markerHdg != null && angleDiff(state.heading, camState.markerHdg) > 30;
    if (camState.markerAt && haversine(camState.markerAt, f) < 250 && !turned) return;
    camState.markerAt = { lat: f.lat, lng: f.lng };
    camState.markerHdg = state.heading;
    if (nav.active && nav.pts) {
      // 길안내 중에는 경로 위 카메라만 지도에 (조금 전 지나온 것부터 앞쪽 5km 까지)
      ensureRouteCams();
      mapA.setCameras((nav.routeCamList || []).filter((x) => x.at > nav.along - 100 && x.at < nav.along + 5000 && camWanted(x.c))
        .map((x) => ({ i: x.i, c: x.c, d: x.at - nav.along })).slice(0, 80));
      return;
    }
    // 길안내 없이: 내가 달리는 길·방향 앞의 카메라만 지도에 (반대편 차로·옆 도로·지나온 카메라는 표시하지 않음).
    // 경고 대상을 새로 고를 때와 같은 엄격한 기준을 쓴다: 왼쪽(반대편 차로 쪽)으로 보이는 한 방향 카메라는
    // 300m 안에 들어와 판단될 때까지 지도에도 띄우지 않는다. 방향을 아직 모르면(출발 전) 가까운 카메라를 보여 준다
    const tg = camState.target;
    const list = camsNear(f.lat, f.lng, 2000).filter((x) => camWanted(x.c) &&
      (state.heading === null || (tg && x.i === tg.i) || isAhead(f, x.c, x.d, false)));
    mapA.setCameras(list.sort((a, b) => a.d - b.d).slice(0, 80));
  }

  // ---------- 길안내 ----------
  const nav = {
    active: false, preview: false, dest: null, route: null, pts: null, cum: null, total: 0,
    seg: 0, along: 0, remain: null, next: null, dg: null, gi: 0, guides: [], said: {},
    off: 0, lastReroute: 0, busy: false, lastTraffic: 0, rerouted: false, quickLeft: 0, routeMs: 0,
    onRoute: false, onCount: 0, gap: 12000, gen: 0, byDemo: false,
    routeCams: null, routeCamList: [], // 경로 위 카메라 (경로가 바뀌면 다시 계산)
    cand: null, candRejects: 0, heldN: 0, heldOk: 0, heldRej: 0,   // v280: 차가 올라타는지 지켜보는 새 경로 (holdRoute)
    offEp: false, onOdo: null,   // 이탈 한 번(음성은 한 번만): 다시 경로를 200m 따라가야 끝난다 (navUpdate)
  };

  function recents() { try { return JSON.parse(store.get('recent') || '[]'); } catch (e) { return []; } }
  function addRecent(p) {
    const list = recents().filter((x) => !(x.name === p.name && Math.abs(x.lat - p.lat) < 1e-5));
    list.unshift({ name: p.name, addr: p.addr || '', category: p.category || '', lat: p.lat, lng: p.lng });
    store.set('recent', JSON.stringify(list.slice(0, 8)));
  }

  // ---------- 즐겨찾기: 집 · 회사 · 별표 장소 (이 차 브라우저에 저장) ----------
  function favs() {
    try {
      const f = JSON.parse(store.get('favs') || '{}');
      return { home: f.home || null, work: f.work || null, list: Array.isArray(f.list) ? f.list : [] };
    } catch (e) { return { home: null, work: null, list: [] }; }
  }
  const samePlace = (a, b) => !!a && !!b && a.name === b.name && Math.abs(a.lat - b.lat) < 1e-4 && Math.abs(a.lng - b.lng) < 1e-4;
  const slimPlace = (p) => ({ name: p.name, addr: p.addr || '', category: p.category || '', lat: p.lat, lng: p.lng });
  function favKind(p) {
    const f = favs();
    if (samePlace(f.home, p)) return 'home';
    if (samePlace(f.work, p)) return 'work';
    return f.list.some((x) => samePlace(x, p)) ? 'fav' : '';
  }
  // kind: 'fav' 별표 · 'home' 집 · 'work' 회사 · 'remove' 빼기
  function setFav(p, kind) {
    const f = favs(), it = slimPlace(p);
    if (kind === 'home') f.home = it;
    else if (kind === 'work') f.work = it;
    else if (kind === 'fav') { if (!f.list.some((x) => samePlace(x, it))) f.list.unshift(it); f.list = f.list.slice(0, 20); }
    else {
      f.list = f.list.filter((x) => !samePlace(x, it));
      if (samePlace(f.home, it)) f.home = null;
      if (samePlace(f.work, it)) f.work = null;
    }
    store.set('favs', JSON.stringify(f));
  }
  const FAV_DONE = { fav: '즐겨찾기에 넣었어요', home: '집으로 저장했어요', work: '회사로 저장했어요', remove: '즐겨찾기에서 뺐어요' };

  let searchView = null; // 지금 보이는 목록 (별표를 바꾼 뒤 그대로 다시 그리기 위해)
  // 검색 용도: 'dest' 목적지, 'via' 길안내 중 경유지 고르기
  let searchFor = 'dest';
  const Q_PLACEHOLDER = $('#q').placeholder;
  function openSearch(mode) {
    searchFor = mode === 'via' ? 'via' : 'dest';
    $('#q').placeholder = searchFor === 'via' ? '경유지 검색 (장소 이름이나 주소)' : Q_PLACEHOLDER;
    $('#searchSheet').hidden = false;
    renderStart();
    setTimeout(() => $('#q').focus(), 50);
  }
  function closeSearch() { $('#searchSheet').hidden = true; }
  // 집·회사 그림 (네이버 지도 즐겨찾기처럼 한 색 그림, 창문·문은 뚫어서 바탕이 비친다). 관리 페이지에서 fav_home·fav_work 로 바꿀 수 있다
  const QUICK_ICON = {
    home: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 2.6 1.9 10.7c-.8.6-.3 1.9.7 1.9H4.6v7.9c0 .8.6 1.4 1.4 1.4h4.1v-5.6c0-.5.4-.9.9-.9h2c.5 0 .9.4.9.9v5.6h4.1c.8 0 1.4-.6 1.4-1.4v-7.9h2c1 0 1.5-1.3.7-1.9z"/></svg>',
    work: '<svg viewBox="0 0 24 24"><path fill="currentColor" fill-rule="evenodd" d="M4 21.4V4.4C4 3.6 4.6 3 5.4 3h9.2c.8 0 1.4.6 1.4 1.4V9h2.6c.8 0 1.4.6 1.4 1.4v11zM7 6v2.2h2.2V6zm4 0v2.2h2.2V6zM7 10v2.2h2.2V10zm4 0v2.2h2.2V10zM7 14v2.2h2.2V14zm4 0v2.2h2.2V14zm6-2v2h1.6v-2zm0 3.6v2h1.6v-2zM9 18.2v3.2h3v-3.2z"/></svg>',
  };
  const QUICK_CATS = ['수퍼차저', '전기차충전소', '주차장', '카페', '편의점', '화장실'];
  // 검색창을 열었을 때: 집·회사 바로가기, 자주 찾는 종류, 즐겨찾기, 최근 목적지
  function renderStart() {
    const f = favs();
    // 2026-11-14 요청: 집·회사 버튼 앞에 그림(집 / 회사 건물), 아직 안 정했을 때의 안내 글('검색 결과의 ☆ 로 지정')은 뺀다
    const chip = (key, label, it) => '<button class="qchip' + (it ? '' : ' unset') + '" data-q="' + key + '">' +
      '<i class="qic" aria-hidden="true">' + (pickImg('fav_' + key) || QUICK_ICON[key]) + '</i><span class="qt"><b>' + label + '</b>' +
      (it ? '<span>' + esc(it.name) + '</span>' : '') + '</span></button>';
    // v148 자주 찾는 종류는 한 번 눌러 근처(경유지 찾기면 경로 가까운 곳)를 바로 찾는다
    const cats = '<div class="qcats">' + QUICK_CATS.map((c) => '<button class="qcat" data-c="' + esc(c) + '">' + esc(c) + '</button>').join('') + '</div>';
    const head = '<div class="quick">' + chip('home', '집', f.home) + chip('work', '회사', f.work) + '</div>' + cats;
    const rec = recents().filter((r) => !f.list.some((x) => samePlace(x, r)));
    renderSections([{ title: '즐겨찾기', items: f.list }, { title: '최근 목적지', items: rec }],
      '즐겨찾기와 최근 목적지가 없습니다. 장소 이름이나 주소를 검색하세요.', head);
    $('#results').querySelectorAll('.qcat').forEach((b) => {
      b.onclick = () => { $('#q').value = b.dataset.c; clearTimeout(qTimer); doSearch(); };
    });
    $('#results').querySelectorAll('.qchip').forEach((b) => {
      b.onclick = () => {
        const it = favs()[b.dataset.q];
        if (it) pickDest(it);
        else toast('장소를 검색한 뒤 결과 옆 ☆ 를 눌러 "' + (b.dataset.q === 'home' ? '집' : '회사') + '으로"를 고르세요.', '', 4500);
      };
    });
  }
  function renderResults(items, title, emptyNote) {
    renderSections([{ title, items }], emptyNote);
  }
  // 목록 그리기: 장소마다 [장소 버튼][☆ 버튼], ☆ 를 누르면 그 밑에 즐겨찾기·집·회사·빼기 고르기
  function renderSections(sections, emptyNote, head) {
    const box = $('#results');
    searchView = { sections, emptyNote, head };
    const flat = [];
    let html = head || '';
    sections.forEach((s) => {
      if (!s.items || !s.items.length) return;
      html += (s.title ? '<div class="rtitle">' + esc(s.title) + '</div>' : '') + s.items.map((it) => {
        const k = flat.push(it) - 1;
        const dist = it._gap != null ? '경로 ' + fmtDist(it._gap) : (state.fix ? fmtDist(haversine(state.fix, it)) : '');
        const sub = [it.category, it.addr].filter(Boolean).join(' · ');
        const fk = favKind(it);
        const tag = fk === 'home' ? '<span class="ftag">집</span>' : fk === 'work' ? '<span class="ftag">회사</span>' : '';
        return '<div class="rrow"><button class="result" data-k="' + k + '"><div><div class="nm">' + tag + esc(it.name) + '</div>' +
          (sub ? '<div class="sub">' + esc(sub) + '</div>' : '') + '</div><div class="dist">' + dist + '</div></button>' +
          '<button class="star' + (fk ? ' on' : '') + '" data-k="' + k + '" aria-label="즐겨찾기">' + (fk ? '★' : '☆') + '</button></div>' +
          '<div class="favmenu" data-k="' + k + '" hidden>' +
          '<button data-a="fav">★ 즐겨찾기</button><button data-a="home">집으로</button><button data-a="work">회사로</button>' +
          (fk ? '<button data-a="remove">빼기</button>' : '') + '</div>';
      }).join('');
    });
    if (!flat.length) { box.innerHTML = (head || '') + '<div class="empty">' + esc(emptyNote || '결과가 없습니다.') + '</div>'; return; }
    box.innerHTML = html;
    box.querySelectorAll('.result').forEach((b) => { b.onclick = () => pickDest(flat[+b.dataset.k]); });
    box.querySelectorAll('.star').forEach((b) => {
      b.onclick = () => {
        const m = box.querySelector('.favmenu[data-k="' + b.dataset.k + '"]');
        box.querySelectorAll('.favmenu').forEach((x) => { if (x !== m) x.hidden = true; });
        m.hidden = !m.hidden;
      };
    });
    box.querySelectorAll('.favmenu button').forEach((b) => {
      b.onclick = () => {
        const it = flat[+b.parentNode.dataset.k], a = b.dataset.a;
        setFav(it, a);
        toast(FAV_DONE[a], '', 2000);
        // 검색창이 비어 있으면 첫 화면(집·회사·즐겨찾기)을, 아니면 지금 목록을 다시 그린다
        if (!$('#q').value.trim()) renderStart(); else renderSections(searchView.sections, searchView.emptyNote, searchView.head);
      };
    });
  }
  // ---------- 장소 검색 (v148) ----------
  // 2026-11-16 사용자: '목적지 검색할 때 너무 어렵고 잘 구현이 안 돼 있다 — 검색엔진을 잘 활용해서 더 나은 환경으로'.
  // 네이버 장소 검색(지역 검색 API)은 위치를 받지 않고 한 번에 5개까지라, 강동구청 앞에서 '스타벅스'를 치면 13km 떨어진 시청 앞 가게만,
  // '슈퍼차저'는 김해·대전 것이 나왔다. 그래서 같은 말을 [그대로] · [지금 있는 구 + 말] · [지금 있는 동 + 말] 로 한꺼번에 찾아 합치고
  // (강동구 스타벅스 → 0.8~1.7km 다섯 곳), 이름이 검색어와 맞는 정도와 거리를 같이 보고 줄 세운다. 주소처럼 보이면 주소 결과가 먼저.
  // 길안내 중 경유지 찾기는 내 위치가 아니라 앞으로 갈 경로에서 가까운 순서
  const REGION_WORD = /^(서울|부산|대구|인천|광주|대전|울산|세종|제주|경기|강원|충북|충남|전북|전남|경북|경남|하남|성남|분당|판교|수원|용인|고양|일산|김포|파주|남양주|구리|의정부|안양|부천|광명|시흥|안산|평택|화성|동탄|천안|청주|전주|춘천|강릉|여수|포항|경주|창원|김해|양평|가평|[가-힣]{1,5}(시|구|군|동|읍|면))$/;
  function regionOf(area) {
    const t = String(area || '').split(/\s+/).filter(Boolean);
    const gu = t.filter((x) => /(구|시|군)$/.test(x) && !/(특별시|광역시|특별자치시)$/.test(x)).pop() || '';
    const last = t[t.length - 1] || '';
    return { gu, dong: t.length >= 3 && /(동|읍|면|가|리)$/.test(last) ? last : '' };
  }
  // v155: 지역 이름은 낱말로 견준다 — '강동구청'은 '강동구'를 글자로 품고 있지만 지역을 적은 게 아니다 (글자로 견주면 '강동구 강동구청'을 안 찾았다)
  function queryVariants(q) {
    const out = [q], toks = q.split(/\s+/);
    if (toks.length > 1 && REGION_WORD.test(toks[0])) return out; // '하남 코스트코'처럼 지역을 이미 적었으면 그대로
    const r = regionOf(road.area);
    if (r.gu && !toks.includes(r.gu)) out.push(r.gu + ' ' + q);
    if (r.dong && !toks.includes(r.dong)) out.push(r.dong + ' ' + q);
    return out;
  }
  const looksAddr = (q) => /\d/.test(q) && /(로|길|동|가|리|읍|면)\s*\d/.test(q);
  // 이름이 검색어와 맞는 정도: 4 같음 · 3 앞이 같음 · 2 들어 있음 · 1 낱말이 이름·분류·주소에 다 있음 · 0 그 밖
  function nameTier(it, q) {
    const n = squash(it.name).toLowerCase(), s = squash(q).toLowerCase();
    if (!s) return 0;
    if (n === s) return 4;
    if (n.startsWith(s)) return 3;
    if (n.includes(s)) return 2;
    const hay = squash([it.name, it.category, it.addr].join(' ')).toLowerCase();
    return q.toLowerCase().split(/\s+/).filter(Boolean).every((t) => hay.includes(t)) ? 1 : 0;
  }
  const TIER_W = [6, 2.5, 1, 0.6, 0.35];
  // 경유지 찾기: 지금부터 앞으로 갈 경로(선분)에서 가장 가까운 거리 (그 자리 둘레를 평면으로 보고 m 로)
  function routeGap(it) {
    const P = nav.pts;
    if (!P || P.length < 2) return null;
    const kx = 111320 * Math.cos(it.lat * Math.PI / 180), ky = 110540;
    const xy = (q) => [(q.lng - it.lng) * kx, (q.lat - it.lat) * ky];
    let best = Infinity;
    for (let i = Math.max(0, nav.seg || 0); i < P.length - 1; i++) {
      const [ax, ay] = xy(P[i]), [bx, by] = xy(P[i + 1]);
      const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
      const u = L2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L2)) : 0;
      best = Math.min(best, Math.hypot(ax + u * dx, ay + u * dy));
    }
    return best;
  }
  function rankPlaces(items, q, via) {
    const base = via ? null : (state.fix || null);
    items.forEach((it) => {
      const d = via ? routeGap(it) : (base ? haversine(base, it) : null);
      it._gap = via ? d : null;
      it._key = (d == null ? 5000 : d + 300) * TIER_W[nameTier(it, q)];
    });
    return items.sort((a, b) => a._key - b._key);
  }
  let searchSeq = 0;
  async function doSearch(live) {
    const q = $('#q').value.trim();
    if (!q) return;
    const seq = ++searchSeq;
    // 입력 중 자동 검색은 이전 결과를 그대로 두고 조용히 바꾼다 (깜빡임 방지)
    if (!live || !$('#results .result')) $('#results').innerHTML = '<div class="empty">검색 중…</div>';
    const near = state.fix ? state.fix.lng.toFixed(6) + ',' + state.fix.lat.toFixed(6) : null;
    const variants = queryVariants(q);
    const [geo, ...pois] = await Promise.allSettled([
      api('/geocode', near ? { query: q, near } : { query: q }),
      ...variants.map((v) => api('/search', { query: v })),
    ]);
    if (seq !== searchSeq) return; // 더 최근 검색이 있으면 이 결과는 버린다
    const places = [], addrs = [], seen = new Set();
    const add = (list, it) => {
      if (!isFinite(it.lat) || !isFinite(it.lng) || !it.lat) return;
      // 같은 곳이 여러 검색에 겹쳐 나온다: 이름(띄어쓰기 무시) + 약 50m 칸으로 하나만
      const k = squash(it.name) + '|' + (Math.round(it.lat * 2000) / 2000) + ',' + (Math.round(it.lng * 2000) / 2000);
      if (seen.has(k)) return;
      seen.add(k);
      list.push(it);
    };
    pois.forEach((r) => { if (r.status === 'fulfilled') (r.value.items || []).forEach((it) => add(places, it)); });
    if (geo.status === 'fulfilled') (geo.value.items || []).forEach((it) => add(addrs, it));
    // 장소 이름 검색(네이버 검색 API)이 아직 설정되지 않았으면 주소만 찾힌다는 것을 알려 준다
    const poiOff = pois.length && pois[0].status === 'fulfilled' && pois[0].value.note === 'search api not configured';
    const hint = poiOff ? '지금은 주소만 찾을 수 있어요 (예: 진황도로 14). 가게·건물 이름 검색은 장소 검색 키를 연결하면 됩니다.' : '';
    if (!places.length && !addrs.length) {
      const err = geo.status === 'rejected' ? geo.reason : (pois.some((r) => r.status === 'rejected') ? pois.find((r) => r.status === 'rejected').reason : null);
      renderResults([], '', err
        ? '검색 서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.'
        : (hint || '결과가 없습니다. 다른 이름이나 정확한 주소로 검색해 보세요.'));
      return;
    }
    const via = searchFor === 'via' && nav.active && !!nav.pts;
    rankPlaces(places, q, via);
    rankPlaces(addrs, q, via);
    const secs = [{ title: via ? '경로 가까운 곳' : '장소', items: places.slice(0, 15) }, { title: '주소', items: addrs }];
    renderSections(looksAddr(q) ? secs.reverse() : secs, '결과가 없습니다.');
    if (hint) $('#results').insertAdjacentHTML('beforeend', '<div class="empty">' + esc(hint) + '</div>');
  }
  // 입력하는 동안 0.45초 멈추면 자동으로 찾는다 (2글자부터)
  let qTimer = 0;
  function onQueryInput() {
    clearTimeout(qTimer);
    const v = $('#q').value.trim();
    if (v.length < 2) {
      searchSeq++;
      renderStart();
      return;
    }
    qTimer = setTimeout(() => doSearch(true), 450);
  }
  // ---------- 목적지 주차장 입구 (2026-11-14 요청: 사람이 들어가는 정문이 아니라 차가 들어가는 주차장 입구로) ----------
  // 네이버 장소 검색에는 아파트·백화점 같은 곳의 '…주차장입구'가 '도로시설>방면정보'로 따로 올라 있다
  // (예: '잠실엘스아파트서문방면주차장입구', '기흥역롯데캐슬레이시티주차장입구'). 목적지 이름에서 '101동입구'·'정문' 같은 꼬리를 떼고
  // '<이름> 주차장입구'로 찾아, 이름이 맞고 600m 안에 있는 입구 중 목적지에 가장 가까운 곳으로 경로를 잡는다.
  // 목적지 이름·핀은 그대로 두고, 경로 카드에서 '정문으로'를 누르면 원래 자리로 다시 찾는다
  function placeBase(name) {
    let s = String(name || '').trim();
    for (let k = 0; k < 3; k++) {
      s = s.replace(/\s*(정문|후문|주출입구|출입구|입구|앞)$/, '').replace(/\s*([0-9]+|[A-Za-z])동$/, '').replace(/\s*[0-9]+단지$/, '').trim();
    }
    return s;
  }
  const squash = (x) => String(x || '').replace(/\s+/g, '');
  async function findParking(dest) {
    if (!dest || !dest.name || /주차/.test(dest.name + ' ' + (dest.category || ''))) return null;
    const base = placeBase(dest.name), b = squash(base);
    if (b.length < 3) return null;
    let res;
    try { res = await api('/search', { query: base + ' 주차장입구' }, null, 2500); } catch (e) { return null; }
    // v145 (2026-11-16 '기흥역엘리시아트윈101동입구'에서 블록을 한 바퀴 돌았다 — 운전자 '입구를 보고 입구로 안내해줘야 해',
    //  '가장 가까운 주차장으로 안내하거나 입구중에 주차장인곳을 알려줘야 해'): 네이버에 '…101동주차장입출구'로 올라 있어
    //  '입구'만 찾고 '출구'가 든 이름을 빼던 규칙에 걸려 못 찾았다. 입출구·출입구·진입로도 입구로 본다(나가기만 하는 '출구'만 뺀다).
    //  목적지 이름에 'N동'이 있으면 같은 동 입구를 먼저(102동 입구가 핀에서 10m 더 가깝지만 그쪽은 600m 를 돌아간다)
    const dong = (String(dest.name || '').match(/([0-9]+|[A-Za-z])동/) || [])[1] || '';
    const cands = ((res && res.items) || []).filter((it) => {
      const n = squash(it.name);
      if (!/주차/.test(n) || !/입구|입출구|출입구|진입/.test(n) || (/출구/.test(n) && !/입출구|출입구/.test(n)) || !isFinite(it.lat) || !isFinite(it.lng)) return false;
      if (!(n.includes(b) || (b.length >= 5 && n.includes(b.slice(0, b.length - 2))))) return false;
      return haversine(dest, it) <= 600;
    }).map((it) => ({ name: it.name, lat: it.lat, lng: it.lng, d: Math.round(haversine(dest, it)),
      same: !!dong && squash(it.name).includes(dong + '동') }));
    cands.sort((x, y) => (y.same - x.same) || (x.d - y.d));
    const c = cands[0];
    if (c) return { name: c.name, lat: c.lat, lng: c.lng, d: c.d };
    return findGate(dest, base, b, dong);
  }
  // v148 (2026-11-16 운전자 '목적지 주변 가장 가까운 주차장 찾기는 그 건물 입구에 해당하면 됨 (없는 경우)'): 주차장 입구가 없으면
  // 다른 주차장을 찾지 않고 그 건물의 입구로 — 차량 출입구 먼저, 그다음 같은 동, 정문·주출입구, 가까운 것. 목적지가 이미 입구(…입구·정문,
  // '도로시설>방면정보')면 그대로 둔다. 건물 입구는 주차장이 아니라 'P' 줄·지도 P 표지는 없고, 경로 카드에 '입구로 안내'
  const isGateName = (n) => /(입구|출입구|정문|후문|진입로)$/.test(squash(n));
  async function findGate(dest, base, b, dong) {
    if (isGateName(dest.name) || /방면정보/.test(dest.category || '')) return null;
    let res;
    try { res = await api('/search', { query: base + ' 입구' }, null, 2500); } catch (e) { return null; }
    const cands = ((res && res.items) || []).filter((it) => {
      const n = squash(it.name);
      if (/주차/.test(n) || !/입구|출입구|정문|진입/.test(n) || (/출구/.test(n) && !/출입구/.test(n)) || !isFinite(it.lat) || !isFinite(it.lng)) return false;
      if (!(n.includes(b) || (b.length >= 5 && n.includes(b.slice(0, b.length - 2))))) return false;
      return haversine(dest, it) <= 300;
    }).map((it) => { const n = squash(it.name); return { name: it.name, lat: it.lat, lng: it.lng, d: Math.round(haversine(dest, it)),
      car: /차량/.test(n), same: !!dong && n.includes(dong + '동'), main: /정문|주출입구/.test(n) }; });
    cands.sort((x, y) => (y.car - x.car) || (y.same - x.same) || (y.main - x.main) || (x.d - y.d));
    const c = cands[0];
    return c ? { name: c.name, lat: c.lat, lng: c.lng, d: c.d, gate: true } : null;
  }
  // v228 (2026-11-24 도착 사진: '기흥역엘리시아트원101동입구'로 안내했더니 도착 핀이 블록 서쪽 길 위(입구 검색 좌표)에 찍혔다 —
  //   운전자 '도착을 이 표시 엘리아 있는 거에다가 찍어 줘야 돼'): 고른 곳이 건물의 입구·주차장 입출구면 그 건물(같은 이름의 'N동',
  //   없으면 단지) 자리를 찾는다. 도착 핀·걸어가는 점선·도착 화살표(v209/v211)는 건물로, 경로는 그대로 입구(주차장 입구)로 간다
  const SUB_PLACE = /입구|출입구|입출구|정문|후문|주차|진입|출구|상가|관리사무소|경비|놀이터|어린이집|편의점|커뮤니티/;
  async function findBuilding(dest) {
    const nm = squash(dest && dest.name);
    if (!nm || !(/(입구|출입구|입출구|정문|후문|진입로)$/.test(nm) || /방면정보/.test(dest.category || ''))) return null;
    const base = placeBase(String(dest.name).replace(/\s*(지하)?주차장.*$/, '')), b = squash(base);
    if (b.length < 3) return null;
    const dong = (String(dest.name).match(/([0-9]+|[A-Za-z])동/) || [])[1] || '';
    const tries = (dong ? [[base + ' ' + dong + '동', [b + dong + '동']]] : []).concat([[base, [b, b + '아파트', b + '오피스텔']]]);
    // v230: 두 검색을 함께 보내고 4초까지 (차 LTE 에서 2.5초씩 차례로 기다리다 놓쳤다). 'N동' 답이 있으면 그것 먼저
    const answers = await Promise.all(tries.map(([query]) => api('/search', { query }, null, 4000).catch(() => null)));
    for (let ti = 0; ti < tries.length; ti++) {
      const names = tries[ti][1], res = answers[ti];
      if (!res) continue;
      const hit = ((res && res.items) || []).filter((it) => {
        const n = squash(it.name);
        return isFinite(it.lat) && isFinite(it.lng) && !SUB_PLACE.test(n) && names.includes(n) && haversine(dest, it) <= 400;
      }).sort((x, y) => haversine(dest, x) - haversine(dest, y))[0];
      if (hit) return { name: hit.name, lat: hit.lat, lng: hit.lng, d: Math.round(haversine(dest, hit)) };
    }
    return null;
  }
  // 경로의 도착점: 주차장 입구를 찾았으면 그곳 (정문으로 바꾸면 원래 자리)
  const goalOf = (d) => parkGoalOf(d) || d;
  // v145 도착 700m 안에서 안내 칸에 'P 101동 주차장 입출구 250m' 한 줄 (운전자 '입구중에 주차장인곳을 알려줘야 해')
  const PARK_GOAL_SHOW = 700;
  function parkLabel(pk, d) {
    let n = squash(pk.name);
    const b = squash(placeBase(d && d.name));
    if (b && n.startsWith(b)) n = n.slice(b.length);
    n = n.replace(/^([0-9]+|[A-Za-z])동/, '$1동 ').replace(/(지하)?주차장/, (m) => m + ' ').replace(/\s+/g, ' ').trim();
    return n && /주차/.test(n) ? n : '주차장 입구';
  }
  function renderParkGoal() {
    const el = $('#parkGoal');
    if (!el) return;
    const d = nav.active ? nav.dest : null, pk = parkGoalOf(d);
    const remain = nav.remain != null ? nav.remain : nav.total;
    const show = !!pk && !pk.gate && remain != null && remain <= PARK_GOAL_SHOW;   // 건물 입구(v148)는 주차장이 아니라 'P' 줄 없음
    el.hidden = !show;
    if (!show) return;
    $('#parkGoalName').textContent = parkLabel(pk, d);
    $('#parkGoalDist').textContent = fmtDist(Math.max(10, remain));
  }
  let pickSeq = 0;
  async function pickDest(it) {
    closeSearch();
    // 길안내 중 경유지 고르기: 목적지는 그대로, 고른 곳을 거쳐 가는 경로로 바로 다시 찾는다
    if (searchFor === 'via' && nav.active && nav.dest) {
      searchFor = 'dest';
      nav.via = [{ name: it.name, lat: it.lat, lng: it.lng }];
      toast(it.name + ' 경유 경로 찾는 중…', '', 3000);
      planRoute(nav.dest, 'via');
      return;
    }
    addRecent(it);
    nav.via = []; // 새 목적지는 경유지 없이
    const shortAddr = (x) => String(x || '').replace(/^(\S+(?:특별시|광역시|특별자치시|특별자치도|도)\s+)?(\S+(?:시|군)\s+)?(\S+구\s+)?/, '') || x;
    const seq = ++pickSeq, dest = { name: it.category ? it.name : shortAddr(it.name), addr: it.addr || it.name || '', lat: it.lat, lng: it.lng, category: it.category || '' };
    toast('경로를 찾는 중…', '', 3000);
    const [park, bld] = await Promise.all([findParking(dest), findBuilding(dest)]);
    if (seq !== pickSeq) return; // 그사이 다른 목적지를 골랐다
    if (park) dest.park = park;
    // v228: 입구를 골랐고 그 건물을 찾았으면 핀은 건물에. 주차장 입구가 없으면 고른 입구 그대로를 경로 끝으로 (v148 '입구로 안내')
    if (bld && bld.d >= 12) {
      dest.entry = { name: dest.name, lat: dest.lat, lng: dest.lng };
      if (!park) dest.park = { name: dest.name, lat: dest.lat, lng: dest.lng, d: bld.d, gate: true };
      dest.lat = bld.lat; dest.lng = bld.lng; dest.bld = bld.name;
    }
    planRoute(dest, false);
  }

  // ---------- 지도에서 고른 자리 (v148) ----------
  // 2026-11-16 사용자: '지도를 찍어서 선택하면 간단한 정보랑 위치 찍을 수 있게, 경유지나'. 한 번 톡은 화면 버튼을 보여 주는 데 쓰므로
  // 길게 누르면(PC 는 오른쪽 클릭) 그 자리에 파란 핀을 꽂고 아래 카드에 이름(장소·건물)·분류·주소·거리와
  // [여기로 안내](길안내 중이면 [목적지로]) · [경유지로](길안내 중) · [☆ 저장] 을 띄운다. 30초 동안 안 만지면 닫는다.
  // 이름·주소: 네이버 지도 JS 의 지오코더(역지오코딩: '서울특별시 강동구 성내로 25 강동구청'처럼 건물 이름까지)를 처음 쓸 때 받아 쓰고,
  // 건물 이름(없으면 도로명 주소)으로 장소 검색을 한 번 더 해 60m 안의 가게·기관 이름과 분류를 붙인다. 그림 지도(OSM)면 길안내 서버의 역지오코딩
  const PICK_MS = 30000;
  let pickSeq2 = 0, pickTimer = 0, geocoderP = null;
  const shortArea = (x) => String(x || '').replace(/\s+/g, ' ').replace(/^(\S+(?:특별시|광역시|특별자치시|특별자치도|도)\s+)/, '').trim();
  function naverGeocoder() {
    const N = window.naver && naver.maps;
    if (!N || mapA !== NaverAdapter) return Promise.resolve(null);
    if (N.Service && N.Service.reverseGeocode) return Promise.resolve(N.Service);
    if (!geocoderP) {
      geocoderP = loadScript('https://oapi.map.naver.com/openapi/v3/maps-geocoder.js')
        .then(() => (naver.maps.Service && naver.maps.Service.reverseGeocode ? naver.maps.Service : null))
        .catch(() => { geocoderP = null; return null; });
    }
    return geocoderP;
  }
  async function describeAt(p) {
    const S = await naverGeocoder();
    if (S) {
      const r = await new Promise((res) => {
        const t = setTimeout(() => res(null), 5000);
        try {
          S.reverseGeocode({ coords: new naver.maps.LatLng(p.lat, p.lng), orders: [S.OrderType.ROAD_ADDR, S.OrderType.ADDR].join(',') },
            (status, resp) => { clearTimeout(t); res(status === S.Status.OK ? resp : null); });
        } catch (e) { clearTimeout(t); res(null); }
      });
      const a = r && r.v2 && r.v2.address;
      if (a && (a.roadAddress || a.jibunAddress)) {
        const road = (r.v2.results || []).find((x) => x.name === 'roadaddr');
        const ad = road && road.land && road.land.addition0;
        const bld = ad && ad.type === 'building' ? String(ad.value || '').trim() : '';
        let addr = shortArea(a.roadAddress || a.jibunAddress);
        if (bld && addr.endsWith(' ' + bld)) addr = addr.slice(0, -bld.length - 1);
        return { bld, addr, jibun: shortArea(a.jibunAddress) };
      }
    }
    try {
      const j = await api('/reverse', { coords: p.lng.toFixed(6) + ',' + p.lat.toFixed(6) }, null, 6000);
      return { bld: '', addr: shortArea([j.area, j.road].filter(Boolean).join(' ')), jibun: '' };
    } catch (e) { return { bld: '', addr: '', jibun: '' }; }
  }
  // 건물 이름(또는 도로명 주소)으로 장소를 찾아 누른 자리 60m 안에서: 이름(주소)이 맞는 곳 먼저, 같으면 가까운 곳.
  // v154: 장소 검색은 위치를 안 받아서 '강동구청'만 치면 '○○ 강동구청점' 식당 다섯 곳만 나오고 구청은 안 나온다.
  // 그래서 '<구> 건물 이름'(강동구 강동구청 → 강동구청 · 공공,사회기관>구청)도 같이 찾아 합친다
  async function placeNear(p, query, area) {
    if (!query) return null;
    const qs = [query], gu = regionOf(area).gu;
    if (gu && !query.split(/\s+/).includes(gu)) qs.push(gu + ' ' + query);
    const lists = await Promise.all(qs.map((q) => api('/search', { query: q }, null, 4000).then((r) => (r && r.items) || [], () => [])));
    const c = [].concat(...lists).filter((it) => isFinite(it.lat) && isFinite(it.lng) && haversine(p, it) <= 60)
      .map((it) => ({ it, t: nameTier(it, query), d: haversine(p, it) }))
      .sort((a, b) => b.t - a.t || a.d - b.d);
    return c.length ? c[0].it : null;
  }
  // 카드에는 분류의 끝말만 ('공공,사회기관>구청' → '구청')
  const catTail = (c) => String(c || '').split('>').pop().trim();
  function closePick() {
    clearTimeout(pickTimer);
    pickSeq2++;
    state.pick = null;
    $('#pickCard').hidden = true;
    if (mapA && mapA.setPick) mapA.setPick(null);
  }
  function armPickClose() { clearTimeout(pickTimer); pickTimer = setTimeout(closePick, PICK_MS); }
  function renderPick() {
    const p = state.pick;
    if (!p) return;
    const navOn = nav.active && !!nav.dest;
    $('#pkName').textContent = p.name || (p.busy ? '이 위치' : (p.addr || '이 위치'));
    $('#pkSub').textContent = p.busy ? '주소 찾는 중…'
      : ([catTail(p.category), p.name && p.name !== p.addr ? p.addr : (p.jibun || '')].filter(Boolean).join(' · ') || (p.name || p.addr ? '' : '주소 정보 없음'));
    $('#pkDist').textContent = state.fix ? fmtDist(haversine(state.fix, p)) : '';
    $('#pkGo').textContent = navOn ? '목적지로' : '여기로 안내';
    $('#pkVia').hidden = !navOn;
    $('#pkVia').textContent = nav.via && nav.via.length ? '경유지 바꾸기' : '경유지로';
    $('#pkFav').textContent = !p.busy && favKind(pickTarget()) ? '★ 저장됨' : '☆ 저장';
  }
  async function pickAt(sx, sy) {
    const cp = canvasPoint(sx, sy);
    if (!cp || !mapA || !mapA.coordAt) return;
    let ll = null;
    try { ll = mapA.coordAt(cp.x, cp.y); } catch (e) { ll = null; }
    if (!ll || !Number.isFinite(ll.lat) || !Number.isFinite(ll.lng)) return;
    try { if (navigator.vibrate) navigator.vibrate(12); } catch (e) { /* 무시 */ }
    const seq = ++pickSeq2;
    state.pick = { lat: ll.lat, lng: ll.lng, name: '', addr: '', category: '', busy: true };
    if (mapA.setPick) mapA.setPick(state.pick);
    $('#pickCard').hidden = false;
    renderPick();
    armPickClose();
    const info = await describeAt(ll);
    if (seq !== pickSeq2) return;
    const poi = await placeNear(ll, info.bld || info.addr, info.addr || info.jibun);
    if (seq !== pickSeq2) return;
    const p = state.pick;
    p.busy = false;
    p.addr = info.addr || (poi && poi.addr ? shortArea(poi.addr) : '');
    p.jibun = info.jibun || '';
    if (poi && (!info.bld || nameTier(poi, info.bld) >= 1 || haversine(ll, poi) <= 25)) {
      p.name = poi.name; p.category = poi.category || ''; p.placeLat = poi.lat; p.placeLng = poi.lng;
    } else p.name = info.bld || '';
    renderPick();
  }
  // 고른 자리를 목적지·경유지로: 장소를 찾았으면 그 장소 좌표(주차장 입구 찾기가 이름으로 된다), 아니면 누른 자리
  function pickTarget() {
    const p = state.pick;
    if (!p) return null;
    const near = p.placeLat != null && haversine(p, { lat: p.placeLat, lng: p.placeLng }) <= 60;
    return { name: p.name || p.addr || '지도에서 고른 곳', addr: p.addr || '', category: p.category || '',
      lat: near ? p.placeLat : p.lat, lng: near ? p.placeLng : p.lng };
  }
  $('#pkClose').onclick = closePick;
  $('#pickCard').addEventListener('pointerdown', armPickClose);
  $('#pkGo').onclick = () => {
    const t = pickTarget();
    if (!t) return;
    closePick();
    searchFor = 'dest';
    pickDest(t);
  };
  $('#pkVia').onclick = () => {
    const t = pickTarget();
    if (!t || !nav.active || !nav.dest) return;
    closePick();
    nav.via = [{ name: t.name, lat: t.lat, lng: t.lng }];
    toast(t.name + ' 경유 경로 찾는 중…', '', 3000);
    planRoute(nav.dest, 'via');
  };
  $('#pkFav').onclick = () => {
    const t = pickTarget();
    if (!t) return;
    const on = !!favKind(t);
    setFav(t, on ? 'remove' : 'fav');
    toast(FAV_DONE[on ? 'remove' : 'fav'], '', 2000);
    renderPick();
  };

  // 길찾기 서버(Worker)는 한 가지 옵션 길찾기(재탐색·교통 갱신)를 주소마다 60초에 4번까지 받는다 (ROUTE_LIMIT).
  // 2026-11-15 12:18 차에서 재탐색이 '잠시 후 다시 시도합니다'(429)로 막혔다: 재탐색 + 시간 초과 재시도 + 바로 한 번 더 + 교통 갱신이 겹침.
  // 앱도 같이 세어 넘기지 않는다: 교통 갱신은 2번 넘게 남았을 때만, 재탐색은 남은 게 없으면 자리가 나는 때 조용히 다시
  const routeReqs = [];
  const routeNow = () => (state.fix ? state.fix.t : Date.now());
  function routeBudget() {
    const now = routeNow();
    while (routeReqs.length && (now - routeReqs[0] > 60000 || routeReqs[0] > now)) routeReqs.shift();
    return 4 - routeReqs.length;
  }
  const routeWaitMs = () => (routeReqs.length ? Math.max(500, 60000 - (routeNow() - routeReqs[0]) + 300) : 500);
  function retryRouteLater(dest, reroute, ms) {
    clearTimeout(nav.retryT);
    const g0 = nav.gen;
    nav.retryT = setTimeout(() => {
      nav.retryT = null;
      if (nav.active && nav.gen === g0 && !nav.onRoute && !nav.busy) planRoute(dest, reroute);
    }, Math.min(ms, 61000));
  }
  // v239 (2026-11-25 01:5x Worker /route 가 몇 분 동안 네이버 길찾기 530 으로 모든 경로에 실패했다 — 달리는 중에 걸리면 재탐색이 막힌다):
  //   경로 서버 쪽 일시 장애(5xx, 그리고 여러 옵션 묻기의 '경로 없음'인데 네이버 답 코드가 없는 것)는 1초·3초·8초 뒤 다시 묻는다.
  //   여러 옵션 묻기(options=)가 실패하면 먼저 한 가지 옵션 묻기(option=)로 바꿔 묻는다. 그동안 지금 경로·안내는 그대로 두고
  //   작은 상태 표시('경로 서버 응답 대기 · 지금 경로로 안내 중')만 띄운다(빨간 실패 안내 없이). 교통 갱신은 예전처럼 조용히 넘긴다.
  //   진단: 관리 화면이 보도록 /event 'route upstream failed|recovered' (첫 상태, 다시 물은 횟수, 한 가지 옵션으로 바꿨는지)
  const routeNet = { backoff: [1000, 3000, 8000], log: [], pillT: null };
  const routeUpstream = (e) => !!e && ((e.status >= 500 && e.status < 600) ||
    (e.status === 404 && !!e.detail && e.detail.error === 'no route' && e.detail.code == null));
  function routeNetNote(kind, o) {
    routeNet.log.push(Object.assign({ kind, t: Date.now() }, o));
    if (routeNet.log.length > 20) routeNet.log.shift();
    report(kind === 'recovered' ? 'info' : 'warn', Object.assign({ msg: 'route upstream ' + kind }, o));
  }
  function routeNetPill(on) {
    let el = document.getElementById('routeNetPill');
    clearTimeout(routeNet.pillT);
    if (!on) { if (el) el.hidden = true; return; }
    if (!el) {
      el = document.createElement('div');
      el.id = 'routeNetPill'; el.className = 'netpill'; el.setAttribute('role', 'status');
      el.textContent = '경로 서버 응답 대기 · 지금 경로로 안내 중';
      $('#map').appendChild(el);
    }
    el.hidden = false;
    routeNet.pillT = setTimeout(() => { el.hidden = true; }, 90000);   // 다시 벗어나 재탐색하면 또 뜬다
  }
  async function routeCall(q, waitMs, gen, reroute, refresh) {
    let waits = 0, fell = false, first = null;
    for (;;) {
      try {
        const res = await api('/route', q, null, waitMs);
        if (first !== null) routeNetNote('recovered', { status: first, waits, fallback: fell ? 1 : 0, reroute: String(reroute || '') });
        routeNetPill(false);
        return res;
      } catch (e) {
        if (!routeUpstream(e) || reroute === 'traffic' || gen !== nav.gen) throw e;
        if (first === null) {
          first = e.status;
          if (!reroute) toast('경로 서버 응답이 늦어 다시 묻는 중…', '', 4000);
        }
        if (nav.active) routeNetPill(true);
        if (q.options && !fell) {   // 여러 옵션 묻기만 막혔을 수 있다: 지금 고른 옵션 하나로 바로 다시
          fell = true; q.option = q.options.split(':')[0]; delete q.options;
        } else {
          if (waits >= routeNet.backoff.length) {
            routeNetNote('failed', { status: e.status, first, waits, fallback: fell ? 1 : 0, reroute: String(reroute || '') });
            e.upstream = true;
            throw e;
          }
          await new Promise((ok) => setTimeout(ok, routeNet.backoff[waits++]));
          if (gen !== nav.gen) throw e;
        }
        if (refresh) refresh();
        if (q.option) {   // 한 가지 옵션 길찾기는 60초에 4번 (routeReqs)
          if (routeBudget() <= 0) { routeNetNote('failed', { status: e.status, first, waits, fallback: fell ? 1 : 0, budget: 1, reroute: String(reroute || '') }); e.upstream = true; throw e; }
          routeReqs.push(routeNow());
        }
      }
    }
  }
  async function planRoute(dest, reroute) {
    if (!state.fix) { toast('현재 위치를 아직 모릅니다. GPS 신호를 기다려 주세요.', 'bad', 5000); return; }
    if (reroute && nav.busy) return;
    const gen = ++nav.gen; // 새 목적지를 고르거나 안내를 끝내면 늦게 온 이전 응답은 버린다
    nav.busy = true;
    if (!reroute) toast('경로를 찾는 중…', '', 3000);
    try {
      // 처음 길찾기는 추천 경로 여러 개(추천·빠른 길·무료 도로)를 받아 고르게 하고,
      // 교통 갱신은 지금 안내 중인 옵션으로, 경로 이탈 재탐색은 같은 목적지를 '추천' 경로로 다시 묻는다
      // 달리는 중 다시 찾을 때(경로 이탈·재추천)는 답을 기다리는 동안 갈 거리만큼 앞에서 출발하는 경로를 묻는다
      const ahead = reroute === true || reroute === 'manual';
      // v227 (2026-11-24 21:22 운전자, 성남대로 북행 신호 대기 중: 새 경로가 차 자리에서 바로 남쪽(뒤)으로 돌아 정충대로로 갔다 — 네이버는 175m 앞
      //   중원구청 사거리 유턴. '여기서 바로 유턴안돼', '내가 가는 진행방향 기준으로 길을 알려줘야지'). 네이버 길찾기에는 진행 방향 값이 없다.
      //   그래서 진행 방향을 아는 동안(달리는 중, 멈춘 지 3분 안)은 모든 길찾기(처음·재탐색·교통 갱신·비교·경유)를 차보다 앞에서 출발시킨다:
      //   길안내 경로 위면 그 길을 따라, 아니면 진행 방향으로 곧게 25m(재탐색은 답을 기다리는 동안 갈 거리가 더 길면 그만큼).
      //   받은 경로가 출발하자마자 뒤로 돌면(startsReversed) 더 앞(70m → 140m)에서 다시 묻는다 — 아래 묻기 고리
      const hd = routeHeading();
      let step = 0, sPt = state.fix;
      const startPt = () => {
        const base = ahead ? rerouteStart() : state.fix;
        if (hd === null) return base;
        const want = ROUTE_AHEAD[step];
        if (step === 0 && haversine(state.fix, base) >= want) return base;
        // 길안내 경로 위면 그 길을 따라 앞 — 단 그 길과 그 점이 진행 방향 쪽일 때만 (유턴해 돌아오는 경로는 멈춘 차를 돌아오는 쪽 차로에
        // 붙일 수 있다: S150 에서 '앞 25m'가 차 뒤 29m 였다)
        if (nav.active && nav.onRoute && nav.pts && nav.cum) {
          const p = routePointAt(nav.along + want), rb = routeBearingAt(nav.along, nav.along + want);
          if (p && rb != null && angleDiff(rb, hd) <= 60 && angleDiff(bearing(state.fix, p), hd) <= 60) return p;
        }
        return aheadPt(state.fix, hd, want);
      };
      const startOf = () => { sPt = startPt(); return sPt.lng.toFixed(6) + ',' + sPt.lat.toFixed(6); };
      const q = {
        start: startOf(),
        goal: goalOf(dest).lng.toFixed(6) + ',' + goalOf(dest).lat.toFixed(6),
      };
      // reroute: false 새 목적지(추천 경로 여럿) · 'traffic' 교통 갱신 · 'compare' 길안내 중 경로 비교(추천 경로 여럿, 안내는 계속)
      //          · 'manual' 재추천 버튼 · 'via' 경유지 추가/빼기 · 그 밖 경로 이탈 재탐색
      if (reroute === 'traffic') {
        // v195: 교통 갱신 때 다른 경로도 같은 요청 하나로 함께 받는다(지금 옵션을 맨 앞에). 지금 경로는 예전처럼 지금 옵션 경로로 바꾼다
        const o = nav.option || prefs.routeOpt;
        q.options = [o].concat(ALT_OPTIONS.split(':').filter((x) => x !== o)).join(':');
      }
      else if (reroute === 'compare' || !reroute) q.options = ALT_OPTIONS;
      else q.option = rerouteOption();
      // 경유지가 있으면 모든 길찾기(재탐색·교통 갱신·비교 포함)에 같이 보낸다
      if (nav.via && nav.via.length) q.waypoints = nav.via.map((v) => v.lng.toFixed(6) + ',' + v.lat.toFixed(6)).join('|');
      if (reroute === 'compare' || reroute === 'manual') toast(reroute === 'compare' ? '다른 경로를 찾는 중…' : '추천 경로를 다시 찾는 중…', '', 3000);
      // 차량 LTE 가 느릴 수 있어 20초까지 기다리고, 시간 초과면 한 번 더 시도한다.
      // 경로 이탈 재탐색은 늦게 온 답이 이미 쓸모없으므로(차가 그만큼 더 갔다) 9초에 끊고, 지금 자리에서 다시 묻는다
      const waitMs = reroute === true ? 9000 : 20000, t0 = Date.now();
      if (q.option || reroute === 'traffic') {   // 한 가지 옵션 길찾기(와 교통 갱신)는 60초에 4번 (위 routeReqs)
        const left = routeBudget();
        if (left <= 0 || (reroute === 'traffic' && left < 2)) {
          if (reroute && reroute !== 'traffic') retryRouteLater(dest, reroute, routeWaitMs());
          return;
        }
        routeReqs.push(routeNow());
      }
      let res;
      const okRoute = (x) => x && Array.isArray(x.path) && x.path.length >= 2;
      for (;;) {
        try { res = await routeCall(q, waitMs, gen, reroute, ahead ? () => { q.start = startOf(); } : null); } catch (e1) {
          if (e1.name !== 'AbortError' && !/abort/i.test(e1.message)) throw e1;
          if (gen !== nav.gen) return;
          if (ahead) q.start = startOf();
          if (q.option || reroute === 'traffic') { if (routeBudget() <= 0) throw e1; routeReqs.push(routeNow()); }
          res = await api('/route', q, null, waitMs);
        }
        nav.retry429 = false;   // v175: 서버가 받았으면 다음 429 때 다시 한 번 기다려 본다
        const took = Date.now() - t0; // 다음 재탐색 출발점을 얼마나 앞에 둘지 정하는 데 쓴다
        nav.routeMs = nav.routeMs ? Math.round(nav.routeMs * 0.6 + took * 0.4) : took;
        if (gen !== nav.gen || (reroute && !nav.active)) return;
        // 응답에 경로가 비어 있으면 지금 안내를 그대로 두고 실패로 처리한다
        if (!(okRoute(res) || (res && Array.isArray(res.alternatives) && res.alternatives.some(okRoute)))) {
          const err = new Error('empty route');
          err.detail = { message: '경로 응답이 비어 있습니다', keys: Object.keys(res || {}).join(',') };
          throw err;
        }
        if (res.alternatives) res.alternatives = res.alternatives.filter(okRoute);
        // v227: 출발하자마자 뒤로 도는(진행 방향을 거스르는) 경로는 쓰지 않는다
        if (hd === null) break;
        const list = res.alternatives && res.alternatives.length ? res.alternatives : [res];
        const fwd = list.filter((x) => !startsReversed(x.path, sPt, hd));
        if (fwd.length === list.length) break;
        if (reroute === 'traffic') {   // 교통 갱신: 지금 옵션 경로가 뒤로 돌면 버리고 지금 경로로 계속, 아니면 뒤로 도는 다른 경로만 뺀다
          const o = nav.option || prefs.routeOpt, mine = list.find((a) => (a.option || '') === o) || list[0];
          report('info', { msg: 'route reversed at start', step, reroute: 'traffic', kmh: Math.round(state.speedKmh) });
          if (fwd.indexOf(mine) < 0) return;
          if (res.alternatives) res.alternatives = fwd;
          break;
        }
        if (fwd.length && res.alternatives) { res.alternatives = fwd; break; }   // 여럿 중 뒤로 도는 것만 뺀다
        report('info', { msg: 'route reversed at start', n: reroute === true && (nav.rerouteN || 0) <= 10 ? (nav.rerouteN || 0) * 10 + step : null, rr: nav.rerouteN || 0, step, reroute: String(reroute || ''), kmh: Math.round(state.speedKmh) });
        if (step >= ROUTE_AHEAD.length - 1) break;   // 140m 앞에서도 뒤로 돌면(막다른 길 등) 그 답을 쓴다
        if (q.option) { if (routeBudget() <= 0) break; routeReqs.push(routeNow()); }
        step++;
        q.start = startOf();
      }
      if (reroute === 'compare') { // 길안내는 그대로 두고 경로 카드에 '지금 경로'와 다른 경로들을 띄운다
        nav.compareBase = { route: nav.route, option: nav.option };
        nav.alts = dedupAlts(res.alternatives || [res]);
        nav.altIdx = -1; // -1 = 지금 경로
        nav.comparing = true;
        $('#toast').hidden = true;
        drawAltLines();
        showRouteCard();
        return;
      }
      let r = res;
      let sideList = null;
      if (reroute === 'traffic' && res.alternatives) {   // v195: 지금 옵션 경로로 갱신하고, 나머지는 '다른 경로' 후보로
        const o = nav.option || prefs.routeOpt;
        r = res.alternatives.find((a) => (a.option || '') === o) || res.alternatives[0];
        sideList = res.alternatives.filter((a) => a !== r);
      }
      if (!reroute) {
        nav.alts = dedupAlts(res.alternatives || [res]);
        const want = nav.resumeOpt || prefs.routeOpt; // 이어서 안내할 때는 전에 고른 옵션
        const pref = nav.alts.findIndex((a) => a.options.indexOf(want) >= 0);
        nav.altIdx = pref >= 0 ? pref : 0;
        r = nav.alts[nav.altIdx];
      }
      const beforeMs = nav.active && nav.route ? nav.route.duration * ((nav.total - nav.along) / Math.max(1, nav.total)) : null;
      // v181 (2026-11-20 운전자 '네비 잘 설정해서 가고 있는데 벗어난 적도 없는데 한 번씩 계속 이탈된다'): 5분마다 교통 갱신으로 받은 경로를
      // 확인 없이 바꿔 끼웠다. 네이버가 출발점을 옆 길(나란한 길·고가 아래·반대편 차로)에 붙이면 새 경로가 다른 길에서 시작해
      // 1~2초 뒤 '경로를 벗어났습니다'가 났다. 지금 차 자리가 새 경로(앞쪽 2km) 위가 아니면 바꾸지 않고 지금 경로로 계속 간다
      if (reroute === 'traffic' && state.fix) {
        const fit = routeFit(r.path, state.fix);
        if (!fit.ok) {
          report('info', { msg: 'traffic route rejected', d: Math.round(fit.d), skew: Math.round(fit.skew), acc: Math.round(state.fix.acc || 0), kmh: Math.round(state.speedKmh) });
          return;
        }
      }
      if (reroute) {
        // v280 (2026-11-28 운전자 '고속화 도로 그 밑에 일반도로 … 엉뚱하게 없는 네비가 잡히다가 사라지거든'): /events 7일 재탐색 115번 가운데
        //   기록을 남긴 40번 모두 차가 직전 새 경로(재탐색·교통 갱신·처음)에 한 번도 올라타지 못했다(onCount 0). 63번은 경로를 받은 지 60초 안.
        //   네이버가 출발점을 옆 길·고가 위아래·진출로에 붙인 답을 바로 띄워 그 길의 안내가 떴다가, 차가 멀어지면 다시 이탈 → 재탐색이었다.
        //   이제 경로 이탈 재탐색과 교통 갱신의 답은 차가 이미 그 경로선 위에 있거나 출발점 뒤 같은 선 위(옆 15m 안)일 때만 바로 쓴다.
        //   아니면 띄우지 않고(지금 화면 그대로) 차가 그 경로에 올라타는지 몇 초 본다 — 올라타면 그때 안내, 아니면 버리고 지금 자리에서 다시 묻는다
        //   (교통 갱신은 버리고 지금 경로로 계속). 재탐색 답을 두 번 버렸으면 세 번째는 예전처럼 바로 쓴다
        // v288: 목적지 300m 안에서 다시 찾은 경로가 블록을 돌면(곧은 거리의 3배·+250m 넘게): 150m 안이면 그 경로를 띄우지 않고 끝내고,
        //   150~300m 면 띄우되 아래에 '목적지 근처예요 · 안내 종료' 버튼 (nearEndCheck)
        if (reroute === true && nav.active && state.fix && nearDrove()) {
          const L = r.path[r.path.length - 1], E = { lat: L[1], lng: L[0] };
          let len = +r.distance || 0;
          if (!len) for (let i = 1; i < r.path.length; i++) len += haversine({ lat: r.path[i - 1][1], lng: r.path[i - 1][0] }, { lat: r.path[i][1], lng: r.path[i][0] });
          const d = nearDist(state.fix, E);
          if (d < NEAR_ZONE_M && loopLen(len, d)) {
            nav.nearD = d;
            if (d < NEAR_ARRIVE_M) { arriveNear('loop', state.fix.t); return; }
            nav.nearLoop = true;
          }
        }
        if ((reroute === true || reroute === 'traffic') && nav.active && state.fix) {
          const fit = routeFitsCar(r.path, state.fix);
          if (!fit.ok && (reroute === 'traffic' || (nav.candRejects || 0) < 2)) {
            holdRoute({ r, dest, reroute, option: q.option, sideList, beforeMs, gen, fit });
            return;
          }
        }
        applyRoute(r, dest, reroute, q.option, sideList, beforeMs);
        return;
      }
      setRoute(r, dest, reroute);
      if (nav.autoStart) {
        // 새 버전으로 바꾸기 전에 안내하던 목적지: 경로 카드 없이 바로 이어서 안내 (v200 후진 뒤 이어 가기는 시작 말 없이)
        const quiet = !!nav.quietStart;
        nav.autoStart = false; nav.resumeOpt = null; nav.quietStart = false;
        $('#toast').hidden = true;
        startNav(quiet);
      } else {
        nav.preview = true; nav.active = false;
        $('#toast').hidden = true;
        drawAltLines();
        showRouteCard();
        setFollowing(false, true);
        if (mapA) mapA.fit([].concat(...nav.alts.map((a) => a.path.map((p) => ({ lat: p[1], lng: p[0] })))));
      }
    } catch (e) {
      if (gen !== nav.gen) return;
      const d = e.detail || {};
      // 서버가 '잠시 후 다시'(429)로 막으면: 교통 갱신은 그냥 넘기고, 재탐색은 알려 준 시간 뒤 조용히 다시 (실패 안내 없이)
      if (e.status === 429) {
        report('info', { msg: 'route rate limited', reroute: String(reroute || '') });
        if (reroute === 'traffic') return;
        if (reroute) {
          retryRouteLater(dest, reroute, Math.min(61, Math.max(1, Number(d.retryAfter) || 15)) * 1000 + 300);
          toast('잠시 후 경로를 다시 찾습니다…', '', 3000);
          return;
        }
        // v175: 처음 길찾기도 한 번은 알려 준 시간 뒤 조용히 다시 (같은 통신사 IP 를 여러 차가 쓰면 잠깐 몰릴 수 있다)
        if (!nav.retry429) {
          nav.retry429 = true;
          const g1 = nav.gen;
          toast('요청이 몰려 잠시 후 경로를 다시 찾습니다…', '', 4000);
          setTimeout(() => { if (nav.gen === g1 && !nav.active && !nav.busy) planRoute(dest, false); }, Math.min(20, Math.max(1, Number(d.retryAfter) || 5)) * 1000 + 300);
          return;
        }
      }
      nav.retry429 = false;
      report('warn', { msg: 'route failed: ' + String(d.message || d.error || e.message).slice(0, 200), reroute: String(reroute || ''), keys: d.keys || '' });
      if (reroute === 'traffic') return; // 교통 갱신 실패는 지금 경로로 계속 안내 (화면에 띄우지 않음)
      const slow = e.name === 'AbortError' || /abort/i.test(e.message || '');
      if (reroute) { // 재탐색 실패: 지금 경로를 유지하고, 계속 벗어나 있으면 잠시 뒤 다시 시도한다
        // v239: 빨간 실패 안내 대신 작은 상태 표시 (지금 경로·안내는 그대로). 비교·경유처럼 운전자가 누른 것은 짧게 알려 준다
        if (nav.active) routeNetPill(true);
        if (reroute === 'compare' || reroute === 'via' || reroute === 'manual') toast(slow ? '통신이 느려 경로를 찾지 못했어요. 지금 경로로 계속 안내합니다.' : '경로 서버가 응답하지 않아요. 지금 경로로 계속 안내합니다.', '', 4000);
        return;
      }
      if (slow) { toast('통신이 느려 경로를 찾지 못했어요. 다시 시도해 주세요.', 'bad', 6000); return; }
      const why = String(d.message || (d.detail && d.detail.error && d.detail.error.message) || '');
      toast(/[가-힣]/.test(why) ? '경로를 찾지 못했어요: ' + why : '경로 서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.', 'bad', 9000);
    } finally {
      if (gen === nav.gen) nav.busy = false;
    }
  }

  // v209 (2026-11-24 운전자 '도착 건물에만 나오면 될 거 같아 화살표로 들어가는 것까지 표기 해 주면 좋을 것 같다'): 더샵강동센트럴시티오피스텔은
  // 경로가 네이버 '…오피스텔입구'(건물 115m 동쪽 길가)에서 끝나고 핀까지는 흐린 점선뿐이었다. 그 입구로 가는 길은 네이버 앱과 같다
  // (천호대로161길 우회전 → 230m 좌회전). 건물로 바로 가게 하면 네이버가 건물 뒷길에 붙여 2.1km 를 돈다 → 길은 그대로, 마지막을 화살표로.
  // 경로 끝(차가 서는 길)에서 목적지 건물까지 — 12m 넘으면 그 거리를 도착 거리에 더하고(카드 거리는 건물까지), 지도에 굵은 화살표로 들어간다.
  // 주차장 입구로 가는 길은 걸어가는 거리라 더하지 않는다(점선 그대로). side: 경로 끝 진행 방향에서 본 건물 쪽 (l·r, 거의 앞이면 s)
  function finalLeg(dest) {
    nav.leg = 0; nav.goalSide = '';
    const P = nav.pts;
    if (!dest || !P || P.length < 2) return;
    const pk = parkGoalOf(dest);
    if (pk && !pk.gate) return;
    const E = P[P.length - 1], d = haversine(E, dest);
    // 마지막 회전 뒤의 길 방향으로 본다 (회전 지점을 넘어 뒤로 가지 않는다 — 회전 직후에 끝나면 회전 전 방향이 섞인다)
    const gs = (nav.route && nav.route.guide) || [];
    let lastTurn = 0;
    gs.forEach((g) => { if (g.t !== 88 && g.t !== 87 && g.i < P.length - 1) lastTurn = Math.max(lastTurn, g.i); });
    let k = P.length - 2;
    while (k > lastTurn && haversine(P[k], E) < 15) k--;
    if (d >= 12) nav.leg = Math.round(d);
    if (d < 6 || haversine(P[k], E) < 3) { nav.goalSide = 's'; return; }
    const diff = ((bearing(E, dest) - bearing(P[k], E) + 540) % 360) - 180;
    nav.goalSide = Math.abs(diff) < 25 ? 's' : diff < 0 ? 'l' : 'r';
  }
  // 목적지 아이콘: 곧은 초록 화살표 끝 옆에 빨간 핀 — 건물이 그쪽 (네이버 '목적지 오른쪽'처럼). s 면 원래 핀
  function goalSideIco(side) {
    if (side !== 'l' && side !== 'r') return null;
    const pin = '<g transform="translate(' + (side === 'r' ? 25 : 3) + ' 4)"><path d="M10 0a9.5 9.5 0 0 1 9.5 9.5C19.5 16.4 10 25 10 25S.5 16.4.5 9.5A9.5 9.5 0 0 1 10 0z" fill="#e5484d"/>' +
      '<circle cx="10" cy="9.4" r="3.6" fill="#fff"/></g>';
    const x = side === 'r' ? 17 : 31;
    return '<svg class="goal-side gs-' + side + '" viewBox="0 0 48 48" aria-hidden="true"><path d="M' + x + ' 45V17" style="fill:none;stroke:var(--nv-green,#03c75a);stroke-width:6.5;stroke-linecap:round"/>' +
      '<path d="M' + (x - 8.5) + ' 20 ' + x + ' 8 ' + (x + 8.5) + ' 20z" style="fill:var(--nv-green,#03c75a);stroke:none"/>' + pin + '</svg>';
  }
  const SIDE_WORD = { l: '왼쪽', r: '오른쪽' };
  function setRoute(r, dest, keepAlerts) {
    clearSideAlt();   // v195: 경로가 바뀌면 다른 경로 말풍선은 내린다 (교통 갱신이면 바로 다시 고른다)
    nav.route = r; nav.dest = dest;
    if (dest) nav.lastDest = dest;   // v192: 목적지가 비었을 때 다시 채울 마지막 목적지
    nav.pts = r.path.map((p) => ({ lat: p[1], lng: p[0] }));
    nav.cum = [0];
    for (let i = 1; i < nav.pts.length; i++) nav.cum.push(nav.cum[i - 1] + haversine(nav.pts[i - 1], nav.pts[i]));
    nav.total = nav.cum[nav.cum.length - 1];
    finalLeg(dest);   // v209: 경로 끝에서 건물까지 (거리·어느 쪽)
    nav.seg = 0; nav.along = 0; nav.off = 0; nav.gi = 0; nav.matchT = 0;
    nav.onRoute = false; nav.onCount = 0;
    // 달리는 중 다시 찾은 경로(재탐색·재추천·경유지·교통 갱신)는 출발 직후 유예(주차장 출발용 20초) 없이 바로 벗어남을 센다
    nav.rerouted = !!keepAlerts;
    nav.setAt = state.fix ? state.fix.t : Date.now(); nav.drawnSeg = 0; nav.drawnAlong = 0; nav.drawnAt = 0;
    nav.setKind = keepAlerts ? String(keepAlerts) : 'start';   // v181: 재탐색 기록용 (어떤 경로 뒤의 이탈인지)
    nav.routeCams = null; nav.routeCamList = []; nav.turnCamDrops = 0; camState.markerAt = null; // 경로 위 카메라·지도 표시를 새 경로로
    nav.routeBumps = null; bumpState.markerKey = '';
    nav.routeSigns = null; tollState.numsKey = '';
    nav.routeTunnels = null;
    nav.laneCache = null; nav.laneStraight = null; nav.forkList = null; nav.clList = null; laneState.key = '';
    nav.lastTraffic = state.fix ? state.fix.t : Date.now();
    if (!keepAlerts) { nav.said = {}; nav.gap = 10000; }
    nav.remain = nav.total; nav.next = null; nav.dg = null;
    nav.guides = (r.guide || []).filter((g) => g.i < nav.pts.length).sort((a, b) => a.i - b.i);
    // v315 (운전자 12/2 여수사거리 네이버 캡처 '176m 판교' · 다음 385m): 네이버 길찾기는 '여수사거리 … 오른쪽 방향'(5)과 29m 뒤 '판교, 성남IC 오른쪽
    //   고속도로 진입'(66)을 따로 주지만 네이버 앱은 뒤의 진입 하나로 보인다. 우리는 앞의 '오른쪽 방향'을 보이고 다음 칸에 '30m' 가 떴다.
    //   같은 쪽 '방향'(kl·kr) 바로 뒤 50m 안에 같은 쪽 진입·출구가 오면 앞의 '방향'을 뺀다
    nav.guides = nav.guides.filter((g, k, A) => {
      const b = A[k + 1], ka = KIND_BY_CODE[g.t], kb = b && KIND_BY_CODE[b.t];
      const side = ka === 'kr' ? 'r' : ka === 'kl' ? 'l' : '';
      return !(side && kb && (kb === 'in' + side || kb === 'out' + side) && nav.cum && nav.cum[b.i] - nav.cum[g.i] <= 50);
    });
    // v145 에서는 도착 20m 앞의 마지막 회전('우회전 → 8m 도착')을 빼고 도착으로 보였다. v209 (2026-11-24 운전자 '네이버 지도 보면은 도착지점 거의
    // 도착할 때 화살표로 알려 주잖아'): 네이버는 그 회전을 따로 보인다(더샵강동센트럴시티오피스텔 '↱ 645m' 밑 '↰ 229m') → 회전 그대로 둔다.
    // 그다음 칸이 그 회전 화살표·거리, 회전을 지나면 도착 (건물까지 굵은 화살표)
    if (mapA) mapA.drawRoute(nav.pts, r.sections);
    if (mapA && mapA.setDest) mapA.setDest(dest, nav.pts[nav.pts.length - 1]);
    nav.arrowKey = null;
    if (mapA && mapA.setTurnArrow) mapA.setTurnArrow(null);
    if (!keepAlerts) camState.target = null; // 재탐색 때는 진행 중인 카메라 안내를 유지
  }

  // ---------- 추천 경로 여러 개 ----------
  const ALT_OPTIONS = 'traoptimal:trafast:traavoidtoll'; // 추천을 맨 앞에 (같은 길이면 '추천 · 빠른 길'로 합쳐 보인다)
  // 경로를 벗어나 다시 찾을 때는 같은 목적지를 '추천'(실시간 최적) 경로로. 무료 도로를 골랐으면 그 조건은 지킨다
  const rerouteOption = () => (nav.option === 'traavoidtoll' ? 'traavoidtoll' : 'traoptimal');
  // 재탐색 출발점: 지금 위치에서 진행 방향으로 (속도 × 답이 오기까지 걸리는 시간) 앞, 최대 60m.
  // 지금 자리에서 물으면 답이 왔을 때 차는 이미 그 앞 교차로를 지나 있어 새 경로가 차 뒤에서 시작한다
  // (2026-11-14 신갈: 상갈교사거리를 지나 동쪽으로 가는데 새 경로가 뒤 교차로에서 북쪽으로 시작)
  // v181: 새 경로가 지금 차 자리에서 이어지는지 — 앞쪽 2km 에서 가장 가까운 구간까지 거리(허용: 정확도의 2배, 25~50m)와 방향(45° 안),
  // 또는 차가 출발점 뒤 150m 안에서 경로 방향으로 줄 서 있으면
  function routeFit(path, f) {
    const P = (path || []).map((x) => ({ lat: x[1], lng: x[0] }));
    let best = { d: Infinity, i: 0 }, run = 0;
    for (let i = 0; i < P.length - 1 && run < 2000; i++) {
      const pr = projectSeg(f, P[i], P[i + 1]);
      if (pr.dist < best.d) best = { d: pr.dist, i };
      run += haversine(P[i], P[i + 1]);
    }
    if (!(best.d < Infinity)) return { ok: false, d: Infinity, skew: 0 };
    const segB = bearing(P[best.i], P[best.i + 1]);
    const moving = state.heading !== null && state.speedKmh >= 10;
    const skew = moving ? angleDiff(segB, state.heading) : 0;
    const lim = Math.max(25, Math.min(50, (f.acc || 10) * 2));
    const behind = P.length >= 2 && carBehindStart(f, P[0], P[1]);
    return { ok: (best.d <= lim && skew <= 45) || behind, d: best.d, skew, behind };
  }
  // 차가 경로 출발점 뒤(아직 못 닿음) 150m 안에서 출발점을 향해 경로 방향으로 가고 있는지
  function carBehindStart(f, a, b) {
    const dStart = haversine(f, a);
    if (dStart > 150 || dStart < 1) return false;
    const segB = bearing(a, b);
    if (angleDiff(segB, bearing(f, a)) > 30) return false;
    return !(state.heading !== null && state.speedKmh > 5 && angleDiff(segB, state.heading) > 45);
  }
  // v280: 받은 경로를 바로 띄울 만큼 차가 그 경로 위에 있는지.
  //   on: 앞쪽 2km 의 가장 가까운 구간까지 옆 거리가 정확도의 2배(25~50m) 안, 방향 45° 안, 그리고 출발점을 지나 3m 넘게 (출발점 앞의 점은 아님)
  //   behind: 출발점 뒤 150m 안에서, 첫 구간을 뒤로 늘인 선에서 옆으로 15m 안 (같은 길에서 출발점을 향해 가는 중 — 재탐색 답은 늘 조금 앞에서 시작한다)
  //   slow: 시속 10km 아래면 방향을 몰라 따지지 않는다 (예전처럼 바로 쓴다)
  // v181 routeFit 의 '출발점 뒤'는 150m 안·출발점 쪽 30° 안이면 됐다 — 옆 40m 나란한 길의 100m 앞 출발점도 통과했다
  function routeFitsCar(path, f) {
    const P = (path || []).map((x) => ({ lat: x[1], lng: x[0] }));
    if (P.length < 2) return { ok: false, why: 'empty', d: Infinity, skew: 0 };
    const moving = state.heading !== null && state.speedKmh >= 10;
    let best = { d: Infinity, i: 0, t: 0, at: 0 }, run = 0;
    for (let i = 0; i < P.length - 1 && run < 2000; i++) {
      const L = haversine(P[i], P[i + 1]), pr = projectSeg(f, P[i], P[i + 1]);
      if (pr.dist < best.d) best = { d: pr.dist, i, t: pr.t, at: run + pr.t * L };
      run += L;
    }
    const skew = moving && best.d < Infinity ? angleDiff(bearing(P[best.i], P[best.i + 1]), state.heading) : 0;
    if (!moving) return { ok: true, why: 'slow', d: best.d, skew };
    const lim = Math.max(25, Math.min(50, (f.acc || 10) * 2));
    if (best.d <= lim && skew <= 45 && best.at > 3) return { ok: true, why: 'on', d: best.d, skew, at: best.at };
    let k = 1;
    while (k < P.length - 1 && haversine(P[0], P[k]) < 12) k++;
    const b0 = bearing(P[0], P[k]), dS = haversine(f, P[0]);
    if (dS <= 150 && angleDiff(b0, state.heading) <= 30) {
      const a = angleDiff(bearing(P[0], f), (b0 + 180) % 360);   // 차가 출발점 바로 뒤(늘인 선 쪽)에 있으면 0
      const xt = dS * Math.sin(toRad(Math.min(90, a)));
      if (a < 90 && xt <= 15) return { ok: true, why: 'behind', d: best.d, skew, xt };
    }
    return { ok: false, why: 'off', d: best.d, skew };
  }
  // v280: 바로 쓰지 않은 새 경로를 지켜본다. 차가 그 경로선 위(on)로 두 번(1초 넘게) 보이면 그때 안내를 바꾸고,
  //   출발점 뒤 줄 서 있는 동안은 기다리고, 그 밖에서 벗어남이 이어지거나(v299: 2초·15m, 아래 candFix) 30초가 지나면 버린다
  function holdRoute(c) {
    c.at = state.fix ? state.fix.t : Date.now(); c.ok = 0; c.okAt = 0; c.bad = 0; c.badAt = 0; c.badOdo = 0; c.near = 0;
    c.P = c.r.path.map((p) => ({ lat: p[1], lng: p[0] }));
    nav.cand = c; nav.heldN++;
    report('info', { msg: 'route held', n: nav.heldN <= 6 ? nav.heldN : null, rr: nav.rerouteN || 0, reroute: String(c.reroute), d: Math.round(c.fit.d), skew: Math.round(c.fit.skew || 0),
      acc: Math.round((state.fix && state.fix.acc) || 0), kmh: Math.round(state.speedKmh) });
  }
  // v299 (2026-11-30 운전자 '이탈이 너무 잦은데?', '내가 설정한 목적지대로 가지 않고 갈 때 … 2번 3번 계속 경로 이탈을 하는 거 같더라고 새 경로를 찾으면서'):
  //   11-29 테스터 주행 4번 중 둘(#7rol 14:14, #u0cs 23:42)과 지난 7일 /events 의 v280 뒤 이어진 재탐색 6쌍이 모두 같은 순서였다:
  //   이탈 → 새 경로 지켜보기(route held) → 2초 만에 버림(rejected: 옆 6~21m, 방향 59~86° — 차가 교차로에서 그 길로 돌아 들어가는 중) →
  //   바로 다시 물은 답도 지켜보다 버림 → 화면은 예전 경로 그대로 20초 → '경로를 벗어났습니다' 또 (offS 20).
  //   테슬라 GPS 는 1초에 10번이라 '3번 벗어남'이 0.3초였다. 이제 버리는 것은 차가 그 경로선에서 정말 멀어질 때만:
  //   - 경로선 옆 거리가 허용폭(25~50m) 안이고 거꾸로(110° 넘게)가 아니면 돌아 들어가는 중으로 보고 세지 않는다 (받아들이는 기준 'on'은 그대로)
  //   - 그 밖(벗어남)이 끊이지 않고 2초 넘게, 그리고 그동안 15m 넘게 달렸을 때 버린다 (서 있으면 30초 뒤처럼)
  function candFix(f) {
    const c = nav.cand;
    if (!c) return false;
    if (c.gen !== nav.gen || !nav.active) { nav.cand = null; return false; }
    const fit = routeFitsCar(c.r.path, f), age = f.t - c.at;
    const lim = Math.max(25, Math.min(50, (f.acc || 10) * 2));
    if (fit.why === 'on') { if (!c.ok) c.okAt = f.t; c.ok++; c.badAt = 0; }
    else if (fit.why === 'off' && !carBehindStart(f, c.P[0], c.P[1])) {
      if (fit.d <= lim && fit.skew <= 110) { c.near++; c.badAt = 0; }   // 그 길로 돌아 들어가는 중 (교차로·진입로)
      else { c.bad++; if (!c.badAt) { c.badAt = f.t; c.badOdo = state.odo; } }
    } else if (fit.why === 'off') c.badAt = 0;   // 출발점 뒤 같은 선 위
    const badLong = !!c.badAt && f.t - c.badAt >= 2000 && state.odo - c.badOdo >= 15;
    if (c.ok >= 2 && f.t - c.okAt >= 800) {
      nav.cand = null; nav.candRejects = 0; nav.heldOk++;
      report('info', { msg: 'route held ok', n: nav.heldOk <= 6 ? nav.heldOk : null, rr: nav.rerouteN || 0, reroute: String(c.reroute), s: Math.round(age / 1000), near: c.near });
      applyRoute(c.r, c.dest, c.reroute, c.option, c.sideList, c.beforeMs);
      return true;
    }
    if (badLong || age > 30000) {
      nav.cand = null; nav.heldRej++;
      report('info', { msg: 'route held rejected', n: nav.heldRej <= 6 ? nav.heldRej : null, rr: nav.rerouteN || 0, reroute: String(c.reroute), d: Math.round(fit.d),
        skew: Math.round(fit.skew || 0), ok: c.ok, bad: c.bad, near: c.near, s: Math.round(age / 1000), kmh: Math.round(state.speedKmh) });
      if (c.reroute === 'traffic') return false;   // 지금 경로로 계속 (다음 교통 갱신은 5분 뒤)
      nav.candRejects = (nav.candRejects || 0) + 1;
      // 다시 묻기는 예전 '한 번도 못 올라탄 경로' 규칙 그대로: 바로 한 번(quickLeft), 그다음은 재탐색 간격(nav.gap)을 지켜 아래 이탈 판정이 묻는다
      if (nav.quickLeft > 0 && !(nav.nearD < NEAR_ZONE_M)) {   // v288: 목적지 300m 안에서는 바로 다시 묻지 않는다 (20초 간격)
        nav.quickLeft = 0;
        nav.lastReroute = f.t; nav.off = 0;
        toast('지금 위치에 맞춰 경로를 다시 찾는 중…', '', 4000);
        planRoute(nav.dest, true);
      }
    }
    return false;
  }
  // 재탐색·교통 갱신·경유·재추천으로 받은 경로를 안내에 쓴다 (v280 에서 planRoute 밖으로: 지켜본 경로도 같은 길로)
  function applyRoute(r, dest, reroute, option, sideList, beforeMs) {
    setRoute(r, dest, reroute);
    if (nav.active) { liveRouteSave(); liveSave(true); }   // v200
    if (reroute === 'traffic') {
      if (sideList && sideList.length) offerSideAlt(sideList, r);
      // 교통 갱신은 조용히. 도착 예정이 3분 넘게 바뀔 때만 알려 준다
      const diff = beforeMs == null ? 0 : r.duration - beforeMs;
      if (Math.abs(diff) >= 180000) {
        say('교통 상황을 반영했습니다. 도착 예정이 ' + Math.round(Math.abs(diff) / 60000) + '분 ' + (diff > 0 ? '늦어졌습니다.' : '빨라졌습니다.'), 1);
      }
    } else {
      nav.option = option; // 이후 교통 갱신도 새로 잡은 추천 경로 기준으로
      const viaNow = reroute === 'via' && nav.via && nav.via[0];
      say(viaNow ? '경유지를 거쳐 가는 경로로 안내합니다.' : '새 경로로 안내합니다.', 1);
      toast((viaNow ? '경유지 ' + viaNow.name + ' 경유 · ' : '새 경로로 안내합니다 · ' + (ALT_LABEL[option] || '추천') + ' · ') +
        fmtDist(r.distance || nav.total) + ' · ' + fmtMin(r.duration), '', 4000);
    }
    if (state.fix) navUpdate(state.fix);
  }
  // v227: 길찾기 출발점을 차보다 얼마나 앞에 둘지 (처음, 경로가 뒤로 돌면 두 번째, 세 번째)
  const ROUTE_AHEAD = [25, 70, 140];
  // 길찾기에 쓸 진행 방향: 달리는 중이거나 멈춘 지 3분 안 (오래 세워 둔 차는 앞뒤로 움직여 나갈 수 있어 쓰지 않는다)
  function routeHeading() {
    if (state.heading === null || !state.fix) return null;
    if (state.speedKmh >= 3) return state.heading;
    return (state.fix.t || Date.now()) - (state.headAt || 0) <= 180000 ? state.heading : null;
  }
  // 경로(path: [경도, 위도]...)가 출발하자마자 진행 방향 h 를 거슬러 뒤로 가는지: 첫 12m 의 방향이 h 와 110° 넘게 다르면.
  // 경로가 우리가 준 출발점 s 에서 60m 넘게 떨어져 시작하면(다른 곳에서 시작한 답) 따지지 않는다
  function startsReversed(path, s, h) {
    if (!Array.isArray(path) || path.length < 2 || h == null) return false;
    const pt = (x) => ({ lat: x[1], lng: x[0] }), p0 = pt(path[0]);
    if (s && haversine(p0, s) > 60) return false;
    let k = 1;
    while (k < path.length - 1 && haversine(p0, pt(path[k])) < 12) k++;
    return angleDiff(bearing(p0, pt(path[k])), h) > 110;
  }
  function rerouteStart() {
    const f = state.fix;
    if (state.heading === null || state.speedKmh < 15) return f;
    const secs = Math.min(4, Math.max(1.5, (nav.routeMs || 2000) / 1000 + 0.5));
    return aheadPt(f, state.heading, Math.min(60, state.speedKmh / 3.6 * secs));
  }
  const ALT_LABEL = { trafast: '빠른 길', traoptimal: '추천', traavoidtoll: '무료 도로', tracomfort: '편한 길', traavoidcaronly: '전용도로 회피' };
  // ---- v195 (운전자 '가능하면 이런 기능도 있으면 좋을거 같긴 해' — 네이버 길안내: 지금 경로 옆 연한 파란 다른 경로와 갈라지는 곳 말풍선
  //      '● 3분 증가 · ● 874m 증가 · ● 통행료 없음' + 교통 색 막대) ----
  // 교통 갱신(5분마다)으로 받은 다른 경로 중 지금 경로에서 300m~20km 앞에서 갈라지는 것, 그중 시간이 가장 짧은 하나(10분 넘게 늦으면 안 보임).
  // 누르면 그 경로로 바꾼다(저절로 바꾸지 않음 — 운전 중 화면이 갑자기 바뀌지 않게). 갈라지는 곳을 지나거나 경로가 바뀌면 사라진다
  const sideAlt = { r: null, at: 0, info: null };
  function clearSideAlt() {
    if (!sideAlt.r && !sideAlt.info) return;
    sideAlt.r = null; sideAlt.at = 0; sideAlt.info = null;
    if (mapA && mapA.setSideAlt) mapA.setSideAlt(null);
  }
  // 다른 경로 a 가 지금 경로(nav.pts)에서 갈라지는 곳(다른 경로 점 번호 k·지금 경로 거리 at)과 다시 만나는 곳(점 번호 j)
  function sideBranch(a) {
    const A = (a.path || []).map((p) => ({ lat: p[1], lng: p[0] }));
    if (A.length < 3 || !nav.pts) return null;
    const P = nav.pts, last = P.length - 1;
    let i0 = 0;
    const near = (q) => {   // q 와 지금 경로의 가장 가까운 거리 (앞으로만 찾는다)
      let best = { d: Infinity, i: i0, t: 0 };
      for (let i = Math.max(0, i0 - 2); i < Math.min(last, i0 + 400); i++) {
        const pr = projectSeg(q, P[i], P[i + 1]);
        if (pr.dist < best.d) best = { d: pr.dist, i, t: pr.t };
      }
      return best;
    };
    let k = -1, at = 0;
    for (let n = 0; n < A.length; n++) {
      const b = near(A[n]);
      if (b.d > 35) { k = Math.max(0, n - 1); break; }
      i0 = b.i; at = nav.cum[b.i] + b.t * (nav.cum[Math.min(last, b.i + 1)] - nav.cum[b.i]);
    }
    if (k < 0) return null;   // 끝까지 같은 길
    let j = A.length - 1;
    for (let n = k + 2; n < A.length; n++) { const b = near(A[n]); if (b.d < 20) { j = n; break; } }   // 다시 만나는 곳
    return { k, j, at, pts: A };
  }
  function offerSideAlt(list, cur) {
    if (!nav.active || !nav.pts || prefs.altBubble === false) return;
    let best = null;
    for (const a of list) {
      if (!a || !Array.isArray(a.path)) continue;
      if (Math.abs(a.distance - cur.distance) < 50 && Math.abs(a.duration - cur.duration) < 45000) continue;   // 사실상 같은 길
      const br = sideBranch(a);
      if (!br) continue;
      const ahead = br.at - nav.along;
      if (ahead < 300 || ahead > 20000) continue;
      const dt = a.duration - cur.duration;
      if (dt > 10 * 60000) continue;
      if (!best || dt < best.dt) best = { a, br, dt };
    }
    if (!best) return;
    const { a, br } = best, A = br.pts;
    // 말풍선 자리: 다른 경로를 따라 갈라지는 곳에서 200m 뒤 (지금 경로와 떨어진 곳)
    let acc = 0, bp = A[Math.min(A.length - 1, br.k + 1)];
    for (let n = br.k; n < br.j; n++) { acc += haversine(A[n], A[n + 1]); bp = A[n + 1]; if (acc >= 200) break; }
    sideAlt.r = a; sideAlt.at = br.at;
    sideAlt.info = sideAltInfo(a, cur, br);
    const el = document.createElement('div');
    // uprt: 그림(래스터)·Leaflet 지도는 주행 화면에서 지도 칸째 돌리므로 말풍선은 거꾸로 돌려 똑바로 세운다 (도착 핀처럼).
    // 2026-11-24 keys 세션: 남쪽으로 갈 때 말풍선이 180° 뒤집혀 보였다. GL 지도는 지도 자체를 돌려 원래 똑바로
    el.className = 'altbub uprt';
    el.innerHTML = '<div class="ab-in" role="button" tabindex="0" aria-label="다른 경로로 바꾸기">' + sideAlt.info.rows.map((x) => '<div class="ab-row ' + x.cls + '"><i></i>' + x.html + '</div>').join('') +
      '<div class="ab-bar">' + sideAlt.info.bar.map((x) => '<i style="flex:' + x.w + ';background:' + x.c + '"></i>').join('') + '</div></div>';
    el.addEventListener('click', (e) => { e.stopPropagation(); takeSideAlt(); });
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
    if (mapA && mapA.setSideAlt) mapA.setSideAlt(A.slice(br.k, br.j + 1), { pt: bp, el });
    report('info', { msg: 'side route offered', dt: Math.round(best.dt / 1000), dd: Math.round(a.distance - cur.distance), ahead: Math.round(br.at - nav.along), opt: a.option || '' });
  }
  // 말풍선 글: 시간 차·거리 차·통행료, 그 밑 갈라진 뒤 다시 만날 때까지의 교통 색 막대
  function sideAltInfo(a, cur, br) {
    const dt = Math.round((a.duration - cur.duration) / 60000), dd = a.distance - cur.distance, ta = a.tollFare || 0, tc = cur.tollFare || 0;
    const rows = [];
    rows.push(Math.abs(dt) < 1 ? { cls: 'same', html: '시간 비슷' } : { cls: dt > 0 ? 'up' : 'down', html: '<b>' + Math.abs(dt) + '분</b> ' + (dt > 0 ? '증가' : '단축') });
    rows.push(Math.abs(dd) < 50 ? { cls: 'same', html: '거리 비슷' } : { cls: dd > 0 ? 'up' : 'down', html: '<b>' + fmtDist(Math.abs(dd)) + '</b> ' + (dd > 0 ? '증가' : '감소') });
    rows.push(ta === 0 ? { cls: tc > 0 ? 'down' : 'same', html: '통행료 없음' } : ta === tc ? { cls: 'same', html: '통행료 같음' }
      : { cls: ta > tc ? 'up' : 'down', html: '통행료 <b>' + Math.abs(ta - tc).toLocaleString('ko-KR') + '원</b> ' + (ta > tc ? '더' : '덜') });
    const bar = [];
    for (const sec of a.sections || []) {
      const s0 = Math.max(br.k, sec.i), s1 = Math.min(br.j, sec.i + Math.max(1, sec.n) - 1);
      if (s1 <= s0) continue;
      let len = 0;
      for (let n = s0; n < s1; n++) len += haversine(br.pts[n], br.pts[n + 1]);
      if (len > 0) bar.push({ w: Math.round(len), c: trafficColor(sec) || '#9aa3ad' });
    }
    if (!bar.length) bar.push({ w: 1, c: '#9aa3ad' });
    return { rows, bar, dt, dd };
  }
  function takeSideAlt() {
    const a = sideAlt.r;
    if (!a || !nav.active) return;
    clearSideAlt();
    setRoute(a, nav.dest, true);
    nav.option = a.option || nav.option;
    if (state.fix) navUpdate(state.fix);
    say('다른 경로로 안내합니다.', 1);
    toast('다른 경로로 바꿨어요.', '', 2500);
  }
  // 사실상 같은 경로(거리·시간이 거의 같음)는 하나로 합치고 이름을 이어 붙인다
  function dedupAlts(list) {
    const out = [];
    list.forEach((a) => {
      const opt = a.option || prefs.routeOpt;
      // 경로 모양(거리·점 개수)이 같으면 예상 시간이 조금 달라도 같은 길로 본다
      const same = out.find((b) => Math.abs(b.distance - a.distance) < 50 &&
        (Math.abs(b.path.length - a.path.length) <= 2 || Math.abs(b.duration - a.duration) < 45000));
      if (same) { same.label += ' · ' + (ALT_LABEL[opt] || opt); same.options.push(opt); return; }
      out.push(Object.assign({}, a, { option: opt, options: [opt], label: ALT_LABEL[opt] || opt }));
    });
    return out;
  }
  function drawAltLines() {
    if (!mapA || !mapA.drawAlts) return;
    const others = (nav.preview || !nav.active || nav.comparing) && nav.alts ? nav.alts.filter((_, k) => k !== nav.altIdx) : [];
    mapA.drawAlts(others.map((a) => a.path.map((p) => ({ lat: p[1], lng: p[0] }))));
  }
  function selectAlt(k) {
    if (nav.comparing) { // 길안내 중 비교: 고르는 즉시 그 경로로 안내 (k = -1 은 원래 경로로)
      if (k === nav.altIdx || (k >= 0 && (!nav.alts || !nav.alts[k]))) return;
      nav.altIdx = k;
      const r = k < 0 ? nav.compareBase.route : nav.alts[k];
      setRoute(r, nav.dest, true);
      nav.option = k < 0 ? nav.compareBase.option : (r.option || nav.option);
      if (state.fix) navUpdate(state.fix);
      drawAltLines();
      showRouteCard();
      return;
    }
    if (!nav.alts || !nav.alts[k] || k === nav.altIdx) return;
    nav.altIdx = k;
    setRoute(nav.alts[k], nav.dest);
    drawAltLines();
    showRouteCard();
  }
  // 비교 끝내기: keep 이면 지금 고른 경로로 계속, 아니면 원래 경로로 되돌린다
  function endCompare(keep) {
    if (!nav.comparing) return;
    const changed = nav.altIdx >= 0;
    if (!keep && changed) selectAlt(-1);
    nav.comparing = false; nav.compareBase = null; nav.alts = null; nav.altIdx = 0;
    drawAltLines();
    $('#routeCard').hidden = true;
    if (keep && changed) say('선택한 경로로 안내합니다.', 1);
  }
  function showRouteCard() {
    const r = nav.route, cmp = !!nav.comparing;
    $('#rcTitle').textContent = (cmp ? '경로 비교 · ' : '') + nav.dest.name;
    const alts = nav.alts && nav.alts.length ? nav.alts : [Object.assign({ label: ALT_LABEL[r.option] || '경로' }, r)];
    // 비교 중이면 맨 앞에 '지금 경로'(남은 거리·시간)
    const base = cmp && nav.compareBase ? nav.compareBase.route : null;
    const baseLeft = base ? { label: '지금 경로', distance: nav.altIdx < 0 ? nav.total - nav.along : base.distance,
      duration: nav.altIdx < 0 ? base.duration * ((nav.total - nav.along) / Math.max(1, nav.total)) : base.duration, tollFare: base.tollFare } : null;
    const rows = (baseLeft ? [[-1, baseLeft]] : []).concat(alts.map((a, k) => [k, a]));
    const fastest = Math.min(...rows.map(([, a]) => a.duration));
    const sel = cmp ? nav.altIdx : (nav.altIdx || 0);
    $('#rcAlts').innerHTML = rows.map(([k, a]) => {
      const diff = a.duration - fastest;
      return '<button class="alt' + (k === sel ? ' on' : '') + '" data-k="' + k + '">' +
        '<span class="alt-label">' + esc(a.label) + '</span>' +
        '<b>' + fmtMin(a.duration) + '</b>' +
        '<span class="alt-sub">' + fmtDist(a.distance) + ' · ' + (a.tollFare ? a.tollFare.toLocaleString('ko-KR') + '원' : '무료') +
        (diff >= 60000 ? ' · +' + Math.round(diff / 60000) + '분' : '') + '</span></button>';
    }).join('');
    $('#rcAlts').querySelectorAll('.alt').forEach((b) => { b.onclick = () => selectAlt(+b.dataset.k); });
    $('#rcMeta').textContent = cmp
      ? '고르면 바로 그 경로로 안내합니다 · 다른 경로는 지도에 회색으로'
      : hhmm(new Date(Date.now() + r.duration)) + ' 도착 예정' + (alts.length > 1 ? ' · 다른 경로는 지도에 회색으로 표시' : '') +
        (prefs.autoGo ? ' · 출발하면 3초 뒤 자동 안내' : '');
    // 주차장 입구로 안내하는 중이면 그 이름과 '정문으로' 버튼 (비교 중에는 숨김)
    const pk = !cmp && nav.dest && nav.dest.park;
    $('#rcPark').hidden = !pk;
    if (pk) {
      const gate = !!nav.dest.park.gate;   // v148: 주차장 입구가 없어 건물 입구로 안내하는 경우
      $('#rcParkName').textContent = nav.dest.parkOff ? (gate ? '건물 위치(목적지)로 안내' : '정문(목적지)으로 안내') : (gate ? '입구로 안내 · ' : '주차장 입구로 안내 · ') + nav.dest.park.name;
      $('#rcParkBtn').textContent = nav.dest.parkOff ? (gate ? '입구로' : '주차장 입구로') : (gate ? '건물 위치로' : '정문으로');
    }
    $('#rcStart').textContent = cmp ? '이 경로로 안내' : '안내 시작';
    $('#rcCancel').textContent = cmp ? '원래 경로로' : '취소';
    $('#routeCard').hidden = false;
    if (cmp) rcAutoStop(); else rcAutoGo();
  }
  // v315 (테스터 쪽지 12/2 '목적지 검색 후 안내시작을 누르지 않더라도 자동으로 길안내', 운전자 12/3 '목적지 설정만하고 경로 비교에서 시작을 안누르고
  //   출발하면 3초 후 추천경로로 안내'): 경로 카드가 떠 있는 동안 차가 움직이기 시작하면(5 km/h 넘게) '안내 시작 3 · 2 · 1' 뒤 저절로 시작 —
  //   고른 경로가 없으면 맨 앞 '추천' 경로. 서 있는 동안은 세지 않는다. 다른 경로를 고르면 다시 3초부터, 취소하면 멈춘다
  //   (설정 · 경로 '출발하면 3초 뒤 자동으로 안내 시작'으로 끌 수 있음)
  const RC_AUTO_S = 3, RC_AUTO_KMH = 5;
  const rcAuto = { timer: 0, left: 0, at: 0 };
  function rcAutoStop() {
    clearInterval(rcAuto.timer); rcAuto.timer = 0; rcAuto.at = 0;
    const b = $('#rcStart');
    if (b && b.classList.contains('auto')) { b.classList.remove('auto'); b.textContent = nav.comparing ? '이 경로로 안내' : '안내 시작'; }
  }
  function rcAutoGo() {
    rcAutoStop();
    if (!prefs.autoGo || !nav.preview || nav.active) return;
    const b = $('#rcStart');
    b.classList.add('auto');
    const tick = () => {
      if ($('#routeCard').hidden || !nav.preview || nav.active || nav.comparing) { rcAutoStop(); return; }
      if (!rcAuto.at) {
        if (!(state.speedKmh > RC_AUTO_KMH)) { b.textContent = '안내 시작'; return; }   // 서 있는 동안은 기다린다
        rcAuto.at = Date.now();
      }
      const left = RC_AUTO_S - Math.floor((Date.now() - rcAuto.at) / 1000);
      if (left > 0) { b.textContent = '안내 시작 ' + left; return; }
      rcAutoStop();
      startNav();
    };
    rcAuto.timer = setInterval(tick, 250);
    tick();
  }

  // ---------- 하단 위치 띠 → 버튼 (경로 비교 · 재추천 · 경유지) ----------
  // 위치 띠를 누르면 위로 버튼이 올라온다. 8초 동안 안 누르면 다시 내려간다
  const tray = { timer: 0 };
  function openTray() {
    const el = $('#navTray'), on = !!(nav.active && nav.dest);
    $('#ntCompare').hidden = !on; $('#ntReroute').hidden = !on; $('#ntVia').hidden = !on; $('#ntSearch').hidden = on;
    const v = nav.via && nav.via[0];
    $('#ntViaLabel').textContent = v ? '경유지 빼기' : '경유지 추가';
    $('#ntVia').classList.toggle('on', !!v);
    // 새 버전이 나와 있으면 '새 버전' 버튼 (누르면 바꾸고, 길안내 중이었으면 같은 목적지로 이어서 안내)
    $('#ntUpdate').hidden = !upd.newer;
    volShow(false);
    $('#ntVer').textContent = '버전 ' + APP_VERSION.slice(5) + (upd.newer ? ' · 새 버전 ' + upd.newer.slice(5) + ' 있음' : '');
    el.hidden = false;
    setTimeout(() => el.classList.add('open'), 16);
    clearTimeout(tray.timer);
    tray.timer = setTimeout(closeTray, 8000);
  }
  function closeTray() {
    const el = $('#navTray');
    clearTimeout(tray.timer);
    el.classList.remove('open');
    setTimeout(() => { if (!el.classList.contains('open')) el.hidden = true; }, 200);
  }
  const toggleTray = () => ($('#navTray').classList.contains('open') ? closeTray() : openTray());
  // v299 음량 (위치 띠를 눌러 올라온 버튼 줄의 '음량'). v300 (운전자 'UI가 구려가지고 스와이프나 터치 잡고 올렸다 내렸다 할 수 있게'):
  //   '음량'을 누르면 버튼 위에 세로 막대 — 잡고 올리고 내리거나 톡 눌러 그 높이로. 0~200% (5% 단위), 가운데 눈금 100%.
  //   움직이는 동안 0.35초마다, 손을 떼면 한 번 그 크기로 '띵'. 버튼 줄은 만지는 동안 내려가지 않는다
  const volPct = () => Math.round(prefs.vol * 100);
  const volUi = { drag: false, beepAt: 0 };
  function volShow(on) {
    const box = $('#ntVolBox');
    if (!box) return;
    if (on != null) { box.hidden = !on; $('#ntVol').classList.toggle('on', !!on); }
    const f = Math.min(1, prefs.vol / 2) * 100;
    $('#ntVolLabel').textContent = '음량 ' + volPct() + '%';
    $('#ntVolPct').textContent = volPct() + '%';
    $('#ntVolFill').style.height = f + '%';
    $('#ntVolKnob').style.bottom = f + '%';
    $('#ntVolBar').setAttribute('aria-valuenow', volPct());
  }
  function volBeep() {
    if (!actx || prefs.vol <= 0) return;
    if (actx.state === 'suspended') { try { actx.resume(); } catch (e) { /* 잠김 */ } }
    const o = actx.createOscillator(), g = actx.createGain(), t0 = actx.currentTime + 0.02;
    o.type = 'sine'; o.frequency.value = 880;
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.5, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.2);
    o.connect(g); g.connect(outNode()); o.start(t0); o.stop(t0 + 0.22);
  }
  // quiet: 끄는 중(움직이는 동안)은 0.35초에 한 번만 '띵'
  function volSet(v, quiet) {
    prefs.vol = Math.round(Math.max(0, Math.min(2, v)) * 20) / 20;
    store.set('vol', prefs.vol === 1 ? '' : String(prefs.vol));
    volApply();
    volShow();
    clearTimeout(tray.timer); tray.timer = setTimeout(closeTray, 8000);
    const now = Date.now();
    if (!quiet || now - volUi.beepAt > 350) { volUi.beepAt = now; volBeep(); }
  }
  const volFromY = (y) => { const r = $('#ntVolBar').getBoundingClientRect(); return 2 * Math.max(0, Math.min(1, (r.bottom - y) / Math.max(1, r.height))); };
  function startNav(quiet) {
    if (!nav.pts) return;
    // v192 (2026-11-23 09:57 테슬라 오류 'Cannot read properties of null (reading 'name')' — 경로 카드의 '안내 시작'을 눌렀는데 목적지가 비어 있었다):
    // 운전자 '굳이 다시 껐다 켜야 하나? 그냥 목적지 다시 찍고 GPS 해도 될 듯' — 목적지가 비었으면 마지막에 고른 목적지(없으면 경로 끝점)로 다시 채워
    // 그대로 안내한다. 어떻게 비었는지 알 수 있게 위치 없이 남긴다
    if (!nav.dest) {
      const end = nav.pts[nav.pts.length - 1];
      nav.dest = nav.lastDest || { name: '목적지', addr: '', lat: end.lat, lng: end.lng };
      report('info', { msg: 'startNav without dest', last: !!nav.lastDest, route: !!nav.route, preview: !!nav.preview, comparing: !!nav.comparing, busy: !!nav.busy });
    }
    if (!nav.route) { $('#routeCard').hidden = true; return; }
    $('#routeCard').hidden = true;
    nav.option = nav.route.option || prefs.routeOpt; // 재탐색·교통 갱신도 고른 옵션으로
    nav.preview = false; nav.active = true;
    updateSoundPill();
    nav.odo0 = state.odo; // 경로 막대의 출발점 (재탐색해도 유지)
    nav.startD = state.fix ? nearDist(state.fix) : 0;   // v288: 목적지 부근 도착 규칙은 300m 넘게 떨어진 곳에서 왔을 때만
    nav.slowAt = 0; nav.nearD = Infinity; nav.nearLoop = false;
    loadParkEntr();
    camState.markerAt = null; camState.peekAt = 0; // 지도 카메라 표시를 경로 위 카메라로 바로 바꾼다
    // 안내 시작 전에 잡혀 있던 카메라가 경로 위가 아니면 바로 내린다
    if (camState.target && !camState.target.after && !camOnRouteAhead(camState.target.c)) camState.target = null;
    if (mapA && mapA.drawAlts) mapA.drawAlts([]);
    $('#map').classList.add('navigating');
    setFollowing(true);
    if (mapA) { mapA.setZoom(speedZoom(state.speedKmh)); zoomCtl.manualUntil = 0; }
    if (state.fix) navUpdate(state.fix);
    if (!quiet) say(routeStartSpeech(nav.dest.name, nav.total, nav.route.duration), 1);
    liveRouteSave(); liveSave(true);   // v200: 새로 열려도 이어 가게
    renderNav();
  }
  function endNav() {
    nav.gen++; nav.busy = false; nav.byDemo = false;
    nav.cand = null; nav.candRejects = 0; nav.offEp = false; nav.onOdo = null;
    routeNetPill(false);
    if (live.on && !state.demoTimer && !live.pending) liveClear();   // v200: 끝냈거나 도착했으면 다시 열려도 이어 가지 않는다
    clearTimeout(nav.retryT); nav.retryT = null;
    nav.active = false; nav.preview = false;
    nav.route = null; nav.pts = null; nav.cum = null; nav.dest = null; nav.guides = [];
    clearSideAlt();
    nav.routeCams = null; nav.routeCamList = []; nav.turnCamDrops = 0; camState.markerAt = null; camState.peekAt = 0;
    nav.alts = null; nav.altIdx = 0; nav.via = []; nav.comparing = false; nav.compareBase = null;
    if (mapA) { mapA.clearRoute(); if (mapA.drawAlts) mapA.drawAlts([]); }
    if (mapA && mapA.setDest) mapA.setDest(null);
    if (mapA && mapA.setTurnArrow) mapA.setTurnArrow(null);
    nav.arrowKey = null;
    nav.routeRest = null; restState.key = '';
    $('#restCard').hidden = true;
    nav.clList = null; $('#colorRow').hidden = true;
    if (mapA && mapA.setRests) mapA.setRests([]);
    $('#routeCard').hidden = true;
    $('#map').classList.remove('navigating');
    camState.target = null;
    nav.nearLoop = false; nav.nearD = Infinity; nav.slowAt = 0; nearEndBtn(false);
    renderNav();
    setFollowing(true);
  }
  // v288 (2026-11-28 15:32 운전자 '어느순간 길안내를 계속 못찾아서 이거 확인좀 해주고 개선해 줘'): 목적지 오피스텔 블록에 핀 반대쪽 옆길로 들어와
  //   경로 끝(네이버 '…오피스텔입구') 3m 옆까지 갔는데, 경로는 서쪽 사거리로 1.2km 도는 그대로 남고 벗어날 때마다 다시 찾기 → 차 뒤에서 시작하는 답은
  //   지켜보다 버림 → 또 다시 찾기. 지하 주차장으로 내려갈 때까지 안내가 안 끝났다. 도착이 '경로 위 남은 거리 30m' 뿐이라 경로를 벗어나면
  //   남은 거리가 그 자리에 멈춰 있었다. 이제 네이버처럼 목적지 부근이면 끝낸다 ('목적지 부근입니다. 안내를 종료합니다'):
  //   - 목적지(핀)나 경로 끝(입구)까지 곧은 거리 150m 안이고, 경로를 벗어났거나 남은 경로가 곧은 거리의 3배(+250m)를 넘으면(블록 한 바퀴):
  //     시속 10km 아래 3초(경로 위면 100m 안만) 또는 경로 이탈 두 번. 경로 위로 곧장 다가가는 중이면 예전처럼 남은 30m 에서
  //   - 경로를 벗어나 경로 끝 40m 안을 시속 30km 아래로 지나면 (입구에 닿았다)
  //   - 위치가 8초 넘게 안 오는데(지하 주차장) 마지막 위치가 위 조건이고 시속 25km 아래였으면
  //   - 다시 찾은 경로가 150m 안에서 블록을 도는 경로면 띄우지 않고 끝낸다. 150~300m 면 띄우되 '목적지 근처예요 · 안내 종료' 버튼
  //   - 300m 안에서는 다시 찾기를 20초에 한 번만 (바로 다시 묻기 없음)
  //   출발이 목적지 300m 안이고 아직 300m 를 못 달렸으면(주차장에서 옆 건물로) 이 규칙은 쓰지 않는다
  const NEAR_ARRIVE_M = 150, NEAR_GOAL_M = 40, NEAR_ZONE_M = 300;
  function nearDist(p, end) {
    if (!nav.dest || !p) return Infinity;
    const E = end || (nav.pts && nav.pts[nav.pts.length - 1]);
    return Math.min(haversine(p, nav.dest), E ? haversine(p, E) : Infinity);
  }
  const nearDrove = () => (state.odo - (nav.odo0 || 0)) > 300 || (nav.startD || 0) > 300;
  const loopLen = (len, d) => len > Math.max(3 * d, d + 250);
  function nearArrivalWhy(f) {
    const d = nearDist(f);
    nav.nearD = d;
    if (state.speedKmh < 10) { if (!nav.slowAt) nav.slowAt = f.t; } else nav.slowAt = 0;
    const remain = Math.max(0, nav.total - nav.along);
    nav.nearLoopNow = !nav.onRoute || loopLen(remain, d);
    if (!nearDrove() || !nav.nearLoopNow) return null;   // 경로 위로 곧장 다가가는 중이면 예전처럼 (남은 30m)
    // OSM 주차장 입구(목적지·경로 끝 250m 안) 20m 안으로 시속 25km 아래로 들어가면
    if (d < 250 && state.speedKmh < 25 && parkEntrNear(f, 20, 250)) return 'parking';
    if (!(d < NEAR_ARRIVE_M)) return null;
    if (d < NEAR_GOAL_M && state.speedKmh < 30) return 'goal';   // 입구 40m 안 (경로를 벗어났거나, 블록을 도는 경로가 입구 옆을 지날 때)
    if (nav.slowAt && f.t - nav.slowAt >= 3000 && (!nav.onRoute || d < 100)) return 'slow';
    return null;
  }
  // v288: OSM 주차장 입구(amenity=parking_entrance, 전국 약 7천 곳) — tools/osm_park_entr.py 가 data/park_entr.json 으로.
  //   길안내를 시작할 때 한 번 받는다. 1km 칸으로 나눠 둔다. 목적지 건물 윤곽(OSM 건물 138만 개)은 너무 커서 싣지 않는다
  const parkEntr = { loaded: false, busy: false, cells: new Map() };
  function loadParkEntr() {
    if (parkEntr.loaded || parkEntr.busy) return;
    parkEntr.busy = true;
    fetch('data/park_entr.json', { cache: 'force-cache' }).then((r) => (r.ok ? r.json() : null)).then((j) => {
      parkEntr.busy = false;
      if (!j || !Array.isArray(j.p)) return;
      setParkEntr(j);
    }).catch(() => { parkEntr.busy = false; });
  }
  function setParkEntr(j) {
    parkEntr.cells = new Map();
    for (let i = 0; i + 1 < j.p.length; i += 2) {
      const lat = j.p[i] / 1e5, lng = j.p[i + 1] / 1e5, k = Math.floor(lat * 100) + ':' + Math.floor(lng * 100);
      if (!parkEntr.cells.has(k)) parkEntr.cells.set(k, []);
      parkEntr.cells.get(k).push({ lat, lng });
    }
    parkEntr.loaded = true;
  }
  function parkEntrNear(p, r, toDest) {
    if (!parkEntr.loaded || !p) return null;
    const a = Math.floor(p.lat * 100), b = Math.floor(p.lng * 100);
    for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) {
      for (const e of parkEntr.cells.get((a + i) + ':' + (b + k)) || []) {
        if (haversine(p, e) <= r && nearDist(e) <= toDest) return e;
      }
    }
    return null;
  }
  function arriveNear(why, t) {
    const name = nav.dest ? nav.dest.name : '목적지';
    report('info', { msg: 'arrived near', why, d: Math.round(nav.nearD), remain: Math.round(Math.max(0, (nav.total || 0) - (nav.along || 0))), onRoute: !!nav.onRoute,
      kmh: Math.round(state.speedKmh), rr: nav.rerouteN || 0 });
    routeArrived(t || Date.now());
    say('목적지 부근입니다. 안내를 종료합니다.', 2, true);
    endNav();
    toast(name + ' 부근입니다 · 안내를 마칩니다', '', 5000);
  }
  // 150~300m 에서 블록을 도는 경로를 받았을 때: 경로는 띄우고, 아래 가운데 작은 버튼으로 바로 끝낼 수 있게
  function nearEndBtn(on) {
    let el = document.getElementById('nearEnd');
    if (!on) { if (el) el.hidden = true; return; }
    if (!el) {
      el = document.createElement('button');
      el.id = 'nearEnd'; el.className = 'nearend'; el.type = 'button';
      el.innerHTML = '<span>목적지 근처예요</span><b>안내 종료</b>';
      el.addEventListener('click', (e) => { e.stopPropagation(); if (nav.active) arriveNear('button', state.fix && state.fix.t); });
      $('#map').appendChild(el);
    }
    el.hidden = false;
  }
  function nearEndCheck() {
    if (!nav.active || !nav.nearLoop) { nearEndBtn(false); return; }
    if (!(nav.nearD < NEAR_ZONE_M + 50) || (nav.onRoute && !nav.nearLoopNow)) { nav.nearLoop = false; nearEndBtn(false); return; }
    nearEndBtn(true);
  }

  // 네이버 길찾기 안내 종류(guide.type) → 아이콘. 2026-11-14 네이버 문서의 '분기점 안내 코드' 표 전체로 다시 맞췄다
  // (로터리 21~34·회전교차로 91~104 는 나가는 방향별, 고가·지하차도 진입/옆길은 꺾는 화살표가 아니라 그쪽 길,
  //  하이패스 전용·원톨링 톨게이트도 톨게이트, 휴게소 진입·페리·전방 고속도로 진입/진출도 각각). 코드가 없을 때만 글자로 본다
  //  v102: 옆길은 고가 옆길(63·72 → oside_)과 지하차도 옆길(65·74 → side_, 예: 염곡사거리에서 꺾을 때)을 따로 (그림을 따로 고를 수 있게)
  function rbKind(n) { // 0 직진, 1 유턴, 2~6 왼쪽 7~11시, 7 12시, 8~12 오른쪽 1~5시, 13 6시
    if (n === 0 || n === 7) return 'rb_s';
    if (n === 1 || n === 13) return 'rb_u';
    return n <= 6 ? 'rb_l' : 'rb_r';
  }
  const KIND_BY_CODE = {
    1: 's', 2: 'l', 3: 'r', 4: 'kl', 5: 'kr', 6: 'u', 8: 'l',
    11: 'sharp_l', 12: 'l', 13: 'sl', 14: 'sr', 15: 'r', 16: 'sharp_r',
    41: 'kl', 42: 'kr', 47: 'rest', 48: 'ferry', 49: 'ferry',
    50: 'ins', 51: 'outs', 52: 'ins', 53: 'outs', 55: 'over_s', 56: 'under_s',
    57: 'inl', 58: 'outl', 59: 'inl', 60: 'outl', 62: 'over_l', 63: 'oside_l', 64: 'under_l', 65: 'side_l',
    66: 'inr', 67: 'outr', 68: 'inr', 69: 'outr', 71: 'over_r', 72: 'oside_r', 73: 'under_r', 74: 'side_r',
    75: 'ins', 76: 'inl', 77: 'inr', 78: 'outs', 79: 'outl', 80: 'outr', 81: 'kl', 82: 'kr',
    87: 'via', 88: 'goal', 121: 'toll', 122: 'toll', 123: 'toll',
  };
  // v133 (2026-11-16 주행 중 사용자: 신갈분기점 '서울' 방면은 '구조상 서울 직진이고 오른쪽이 약간 오른쪽으로 헤어지는' 곳이라 직진 그림이 필요):
  //   갈림길 안내(왼쪽/오른쪽 방향·도로 주행·전방 분기)인데 경로가 고속도로·도시고속도로 본선을 그대로 가면 비켜 가기가 아니라 직진으로
  //   보여 준다(안내 화살표·문구 '신갈분기점에서 직진 · 서울 방면'·분기점 그림 = 본선 직진 + 옆으로 갈라지는 연결로).
  //   본선 = 길찾기 응답의 도로 구간(경부고속도로 등)이 안내 지점 앞 200m·뒤 300m 넘게 이어지고, 그 앞뒤 방향이 12° 안.
  //   실제 경로(오산IC → 경부 상행, 2026-11-16): 신갈분기점 '서울' 0° → 직진. 판교분기점 '일산, 구리'(구간이 수도권제1순환으로 바뀜) → 그대로
  //   음성은 네이버 문장 그대로('왼쪽 도로 주행': 오른쪽 차로가 연결로로 빠지니 차로를 지키라는 뜻이 있다)
  const MAIN_KEEP_T = new Set([4, 5, 41, 42, 54, 81, 82]);
  // v253: 이 안내 앞 2km 안에 출구(나가기) 안내가 있었나 — 고속도로를 이미 나왔다 (길찾기 구간 이름은 고속도로로 남아 있어도)
  function exitedBefore(g) {
    if (!g || !nav.route || !nav.cum || !nav.cum.length) return false;
    const last = nav.cum.length - 1, at = nav.cum[Math.min(g.i, last)];
    return (nav.route.guide || []).some((x) => x.i < g.i && /^out/.test(turnKind0(x)) && at - nav.cum[Math.min(x.i, last)] < 2000);
  }
  function mainKeep(g) {
    if (!g || !MAIN_KEEP_T.has(g.t) || !nav.route || !nav.cum || !nav.cum.length || g.i == null) return false;
    if (g._mkFor === nav.route) return g._mk;
    let ok = false;
    const last = nav.cum.length - 1, i = Math.min(g.i, last), at = nav.cum[i];
    // v253 (jx 비교표 2번, 운전자 불만 지점 서하남교차로: 네이버 '왼쪽 방향 · 강동', 우리 '직진'): 출구(나가기) 안내 뒤 2km 안의 갈림은
    //   고속도로 본선이 아니다 — 길찾기 구간 이름이 '수도권제1순환고속도로'로 남아 있어도 네이버 말 그대로 둔다
    if (exitedBefore(g)) {
      g._mk = false; g._mkFor = nav.route;
      return false;
    }
    const sec = (nav.route.sections || []).find((s) => i >= s.i && i <= s.i + Math.max(1, s.n) - 1);
    const fast = onHighwayRoute(at) || fastRoadSpans().some(([a, b]) => at >= a && at <= b);
    if (sec && sec.name && fast) {
      const a = nav.cum[Math.min(sec.i, last)], b = nav.cum[Math.min(sec.i + Math.max(1, sec.n) - 1, last)];
      if (at - a >= 200 && b - at >= 300) {
        const b1 = routeBearingAt(at - 200, at), b2 = routeBearingAt(at, at + 300);
        ok = b1 != null && b2 != null && angleDiff(b1, b2) <= 12;
      }
    }
    // v390 (전국 투어 2026-12-21h 마성IC '마성, 광주(경기도), 봉담' 오른쪽 방향: 네이버 ↱ + 확대 그림, 우리 '직진'): 길찾기 구간 이름
    //   (영동고속도로)이 이어지고 꺾임이 작아도, 경로가 방면 표지 달린 연결로로 갈라져 나가고 다른 갈래가 표지 없는 본선이면 본선 그대로가 아니다.
    //   '방향'(4·5)만 — '도로 주행'(41·42·81·82)은 v290 운전자 고름대로 둔다 (군자교 '중랑교, 장한평역', 공릉 '성수동, 동부간선도로' 는 직진 그대로)
    if (ok && (g.t === 4 || g.t === 5) && jdData.loaded && rampLeaveAt(at)) ok = false;
    g._mk = ok; g._mkFor = jdData.loaded ? nav.route : null;
    return ok;
  }
  // v390: 안내 지점 350m 앞 ~ 120m 뒤 갈림점(경로선 30m 안, 들어오는 방향 40° 안)에서 경로가 지나는 갈래(먼 자리가 경로선 20m 안)가
  //   하나뿐이고, 그 갈래에 방면 표지가 있고 다른 갈래 중 표지 없는 본선이 있으면 true
  function rampLeaveAt(at) {
    for (const r of jdNear(routePointAt(at))) {
      const on = routeSegNear(r, 30);
      if (!on || on.at < at - 350 || on.at > at + 120) continue;
      const rb = routeBearingAt(Math.max(0, on.at - 30), on.at);
      if (rb === null || angleDiff(rb, r.h) > 40) continue;
      const goes = r.br.filter((b) => {
        if (b.pts.length < 2) return false;
        const q = routeSegNear(b.pts[b.pts.length - 1], 20);
        return !!q && q.at > on.at + 20;
      });
      if (goes.length !== 1) continue;
      if (jdNames(goes[0].dest).length && r.br.some((b) => b !== goes[0] && !b.dest)) return true;
    }
    return false;
  }
  // v290 (운전자 '신갈쪽 들어올때나 보통 계속 직진할때 좌회전 같은 아이콘이 있어 … 직진해야하는 코스면 그냥 직진으로 알려줘도 될 거 같고
  //   왼쪽으로 빠져야하는 길이 있으면 그때 왼쪽으로'. 네이버 신갈JC '대전' 은 글이 '왼쪽 도로 주행'이어도 카드는 ↑ 323m):
  //   비켜 가기 안내가 실제로 곧게 가는 길이면 직진(↑ · '…방면 직진' · '직진입니다').
  //   네이버는 '…도로 주행'에 늘 비켜 가기 화살표(keys 2026-11-28: 신갈JC '대전', 판교JC 학의, 학의JC '판교', 영동 '오른쪽 주행', 보정교차로삼거리)를 쓰지만
  //   운전자가 '원래 저렇게 안보여줬잖아'(v133 은 ↑ 였다) · '직진해야하는 코스면 그냥 직진으로'라며 ↑ 를 골랐다 — 일부러 네이버와 다르다
  //   (1) 본선 그대로(mainKeep, v133)  (2) '도로 주행'(41·42·81·82)이고 출구 직후가 아니면: 갈림 자료(OSM 갈래 200m 꺾임)가 있으면 경로 갈래가
  //   15° 안이고 다른 갈래보다 곧을 때, 없으면 경로가 갈림점 뒤 150m 에 15° 안으로 갈 때.
  //   '방향'(4·5)은 네이버 글 그대로 — 연결로는 처음 150m 에 천천히 갈라져(신갈JC '원주' 4°, 판교JC '일산' -9°) 꺾임만으로는 출구와 못 가른다.
  //   서하남교차로(출구 직후 '왼쪽 방향')·하남JC(다른 갈래가 더 곧음)는 그대로
  const ROAD_KEEP_T = new Set([41, 42, 81, 82]);
  function forkStraight(g) {
    const k = turnKind0(g);
    if (k !== 'kl' && k !== 'kr') return false;
    if (mainKeep(g)) return true;
    if (!ROAD_KEEP_T.has(g.t) || !nav.route || !nav.cum || !nav.cum.length || g.i == null) return false;
    if (g._fsFor === nav.route) return g._fs;
    let ok = false;
    if (!exitedBefore(g)) {
      const sp = juncSplitAt(g);
      const geo = sp && sp.r && sp.r.br && sp.r.br.length >= 2 ? jxForkGeo({ left: false }, g) : null;
      if (geo && geo.forkAng) {
        const [a, o] = geo.forkAng;
        // v314 (운전자 '양갈래로 커브가 나 있는 길은 왼쪽 오른쪽 (직진 x)'): 두 갈래가 서로 반대로 휘는 Y 갈림(경로 갈래도 10° 넘게)은 직진으로 바꾸지 않는다
        const yFork = Math.abs(a) >= FORK_SIDE_A && a * o < 0 && Math.abs(a - o) >= FORK_SIDE_D;
        ok = Math.abs(a) <= 15 && Math.abs(a) < Math.abs(o) && !yFork;
      } else {
        const last = nav.cum.length - 1, at = nav.cum[Math.min(g.i, last)];
        const b1 = routeBearingAt(Math.max(0, at - 120), at - 10), b2 = routeBearingAt(at + 10, Math.min(nav.cum[last], at + 150));
        ok = b1 != null && b2 != null && at - 120 >= 0 && at + 150 <= nav.cum[last] && angleDiff(b1, b2) <= 15;
      }
    }
    g._fs = ok; g._fsFor = nav.route;
    return ok;
  }
  // v310 (운전자, 주행 #vhq9 12/1 판교분기점 '구리, 성남': '두 갈래라 애매 — 오른쪽 갈래면 오른쪽으로'): 네이버 길찾기가 '직진'(1)으로 주는
  //   안내인데 그 자리가 OSM 갈림점(두 갈래)이고 경로 갈래가 한쪽으로 뚜렷이 휘면 그쪽 '방향'(kl/kr)으로 안내한다.
  //   판교분기점 '구리, 성남'(연결로 안, 일산 갈래는 왼쪽): 경로 갈래 200m 자리 꺾임이 다른 갈래보다 오른쪽으로 25° 넘게, 그 자신도 10° 넘게.
  //   곧게 가는 '직진'(신갈분기점 '원주' 연결로 안 등, 꺾임이 작다)은 그대로 직진.
  //   네이버 앱은 여기 카드가 '↑ 성남'이다 (tesla-nav 에뮬레이터 jx_n222, 2026-12-02) — 운전자가 '오른쪽으로'를 골라 일부러 네이버와 다르다 (v290 과 같은 경우)
  //   v313 (운전자 '합치고 직진 ↑'): 네이버대로 '↑ 직진' — 판정은 남겨 두고 껐다 (FORK_SIDE_ON)
  //   v314 (운전자 12/2 '양갈래로 커브가 나 있는 길은 왼쪽 오른쪽 (직진 x) 확실하게 구분해 줘'): 다시 켠다 — 두 갈래로 휘는 갈림은 휘는 쪽 '방향'
  const FORK_SIDE_D = 25, FORK_SIDE_A = 10, FORK_SIDE_ON = true;
  function straightForkSide(g) {
    if (!FORK_SIDE_ON || !g || g.t !== 1 || g.i == null || !nav.route || !nav.cum || !nav.cum.length || !jdData.loaded) return null;
    if (g._sfFor === nav.route) return g._sf;
    let side = null;
    const sp = juncSplitAt(g);
    if (sp && sp.r && sp.r.br && sp.r.br.length === 2) {
      const geo = jxForkGeo({ left: false }, g);
      if (geo && geo.forkAng) {
        const [a, o] = geo.forkAng;
        if (a - o >= FORK_SIDE_D && a >= FORK_SIDE_A) side = 'r';
        else if (o - a >= FORK_SIDE_D && a <= -FORK_SIDE_A) side = 'l';
      }
    }
    g._sf = side; g._sfFor = nav.route;
    return side;
  }
  // 화면·음성에 쓰는 안내 문장: straightForkSide 면 네이버 문장 끝 '직진'을 '오른쪽 방향'/'왼쪽 방향'으로
  function guideSentence(g) {
    const s = String((g && g.s) || ''), side = straightForkSide(g);
    return side ? s.replace(/직진$/, side === 'r' ? '오른쪽 방향' : '왼쪽 방향') : s;
  }
  function turnKind(g) {
    const k = turnKind0(g);
    return (k === 'kl' || k === 'kr') && forkStraight(g) ? 's' : k;
  }
  // 안내 글을 '직진'으로 바꿔 쓰는 건 방향 있는 갈림길(비켜 가기 kl/kr)을 본선 그대로 갈 때만. v156 (2026-11-17 수도권1순환 북행
  // 서하남IC 2.4km 앞 '분기도로 진입'(54, 방향 없음): 네이버는 '분기 후 합류', 우리는 본선 위라 '직진'이 나왔다) — 방향 없는 전방 분기(jc)는
  // 본선이 섬을 끼고 두 갈래로 갈라졌다 다시 합쳐지는 곳이라 어느 갈래로 가도 되고, 글·그림 모두 '분기 후 합류'
  function mainStraight(g) {
    return forkStraight(g);   // v290: 본선 그대로 + 곧게 가는 '도로 주행'
  }
  // 안내 칸·그다음 칸에 그릴 그림 (v143, 2026-11-16 판교분기점 운전자 '네이버 지도에 있는 아이콘이 이런 식으로 나오는데 왜 우리는 이런 식으로 나와'):
  // 네이버는 '오른쪽 방향'(4·5, 방향 있는 전방 분기)은 굵은 화살표 하나가 그쪽으로 휘는 그림('4.1km 대전'),
  // '오른쪽 도로 주행'(41·42)과 본선을 그대로 가는 갈림길은 직진 화살표 밑동이 반대쪽에서 살짝 넘어오는 그림('1.6km')이다.
  // 예전엔 둘 다 구불구불한 S 자(kl/kr)였고 본선 그대로는 직진 화살표만이었다. 좌우는 turnKind0 그대로 (종류·차로·지도 화살표는 turnKind 그대로)
  // 그다음 칸 거리의 기준 글자 (v158): 위 안내 줄이 가리키는 곳. 하는 동작이면 '좌회전 후', 지나가는 곳이면 '톨게이트 지나'
  const AFTER_WORD = {
    l: '좌회전 후', sharp_l: '좌회전 후', rb_l: '좌회전 후', r: '우회전 후', sharp_r: '우회전 후', rb_r: '우회전 후',
    u: '유턴 후', rb_u: '유턴 후', s: '직진 후', rb_s: '직진 후',
    sl: '갈림길 지나', sr: '갈림길 지나', kl: '갈림길 지나', kr: '갈림길 지나', jc: '갈림길 지나',
    ins: '진입 후', inl: '진입 후', inr: '진입 후', outs: '진출 후', outl: '진출 후', outr: '진출 후',
    over_s: '고가차도 진입 후', over_l: '고가차도 진입 후', over_r: '고가차도 진입 후',
    under_s: '지하차도 진입 후', under_l: '지하차도 진입 후', under_r: '지하차도 진입 후',
    side_l: '옆길 진입 후', side_r: '옆길 진입 후', oside_l: '옆길 진입 후', oside_r: '옆길 진입 후',
    toll: '톨게이트 지나', rest: '휴게소 지나', via: '경유지 지나', ferry: '도선 후',
  };
  // v246 (운전자 '우회전하고 또 우회전 하는 상황, 성남으로 들어올 때 좀 많이 헷갈리게 돼 있더라. 미리 보여주는 거 조금 개선이 필요해'):
  //   그다음 안내가 이번 안내 지점에서 300m 안에 이어지면 '이어서' 줄 — 큰 화살표·굵은 거리·동작 이름, 그 뒤도 300m 안이면 한 칸 더 (› 화살표 거리).
  //   음성도 '… 이어서 30미터 앞 왼쪽 방향'. 예) 성남 여수사거리 동쪽: 오른쪽 방향 → 30m 왼쪽 방향 → 220m 오른쪽 방향(고리)
  const SOON_M = 300;
  const SOON_ACT = {
    l: '좌회전', sharp_l: '좌회전', rb_l: '좌회전', r: '우회전', sharp_r: '우회전', rb_r: '우회전', u: '유턴', rb_u: '유턴',
    kl: '왼쪽 방향', kr: '오른쪽 방향', sl: '왼쪽 방향', sr: '오른쪽 방향', jc: '분기',
    inl: '왼쪽 진입', inr: '오른쪽 진입', ins: '진입', outl: '왼쪽 출구', outr: '오른쪽 출구', outs: '출구',
    over_l: '고가차도 진입', over_r: '고가차도 진입', under_l: '지하차도 진입', under_r: '지하차도 진입',
    side_l: '왼쪽 옆길', side_r: '오른쪽 옆길', oside_l: '왼쪽 옆길', oside_r: '오른쪽 옆길',
  };
  // v310 (운전자, 주행 #vhq9 12/1: '커브·진입에서 차선을 아직 바꿀 수 있는 50m 정도에서 벌써 다음 안내로 넘어가 헷갈림'):
  //   갈림·나들목 진출입 안내 지점은 고어(두 길이 실제로 갈라지는 곳)보다 앞이라, 지점을 지나자마자 다음 안내로 넘기면 아직 차로를 고르는 중에
  //   다음 안내가 뜬다. 그런 안내는 지점을 PASS_HOLD_M 더 지날 때까지 그대로 둔다 (거리는 '10m'). 다음 안내가 SOON_M 안이면 붙잡지 않는다.
  //   네이버 앱은 판교분기점 '구리, 성남'에서 지점 16m 앞은 '24m', 23m 뒤는 이미 다음 안내 (jx_n222) — 0~23m 에 넘긴다. 우리는 그보다 조금만 늦게 30m
  //   (그때는 '이어서' 줄이 다음 안내를 이미 보여 준다)
  const PASS_HOLD_M = 30;
  const PASS_HOLD_K = new Set(['kl', 'kr', 'sl', 'sr', 'ml', 'mr', 'jc', 'inl', 'inr', 'ins', 'outl', 'outr', 'outs']);
  function passHold(g) {
    if (!g || g.i == null || !nav.cum || !nav.guides || !PASS_HOLD_K.has(turnKind0(g))) return false;
    const last = nav.cum.length - 1, at = nav.cum[Math.min(g.i, last)];
    if (nav.along - at >= PASS_HOLD_M) return false;
    const n = nav.guides[nav.guides.indexOf(g) + 1];
    return !n || nav.cum[Math.min(n.i, last)] - at > SOON_M;
  }
  // g 다음에 300m 안으로 이어지는 회전들 (최대 2개): [{ g, gap, act }]
  function soonChain(g) {
    const out = [];
    if (!g || !nav.guides || !nav.cum) return out;
    const last = nav.cum.length - 1;
    let k = nav.guides.indexOf(g), prev = g;
    while (k >= 0 && out.length < 2) {
      const n = nav.guides[k + 1];
      if (!n) break;
      const act = SOON_ACT[turnKind(n)];
      const gap = nav.cum[Math.min(n.i, last)] - nav.cum[Math.min(prev.i, last)];
      if (!act || gap > SOON_M) break;
      out.push({ g: n, gap, act });
      prev = n; k++;
    }
    return out;
  }
  function afterWord(g, under, over) {
    if (under) return '지하차도 진입 후';
    if (over) return '고가차도 진입 후';
    return AFTER_WORD[turnKind(g)] || '앞 안내 후';
  }
  function iconKind(g) {
    if (!g) return 'goal';
    const k0 = turnKind0(g);
    // v290: 곧게 가는 갈림길은 그냥 ↑ (네이버 신갈JC '대전' ↑ 323m). 예전 'ml/mr'(직진 화살표 밑동이 옆에서 넘어오는 그림)은 좌회전처럼 보였다
    if ((k0 === 'kl' || k0 === 'kr') && forkStraight(g)) return 's';
    if ((k0 === 'kl' || k0 === 'kr') && (g.t === 41 || g.t === 42)) return k0 === 'kl' ? 'ml' : 'mr';
    return turnKind(g);
  }
  // v141 좌우는 한 곳에서 (2026-11-16 송파IC '오른쪽 진입'인데 IN 그림이 왼쪽으로 빠지는 모양 — 운전자 '로직 잘 좀 봐줘'):
  // 안내 하나의 좌우 = 네이버 안내 코드 → 종류(KIND_BY_CODE). 같은 응답의 문장(동작 부분 '오른쪽 고속도로 진입')이 반대 쪽을 말하면 문장을 따른다
  // (저장된 실제 경로 316개 안내에서 코드와 문장이 어긋난 곳은 0곳 — 안전장치). 아이콘·그다음 칸·분기점 그림(juncInfo)이 모두 이 값을 쓰고,
  // 패널 글·음성은 문장 그대로, 지도 화살표는 경로 모양 그대로라 같은 쪽이 된다
  const SIDE_L = new Set(['l', 'sl', 'sharp_l', 'kl', 'ml', 'inl', 'outl', 'over_l', 'under_l', 'side_l', 'oside_l', 'rb_l']);
  const SIDE_R = new Set(['r', 'sr', 'sharp_r', 'kr', 'mr', 'inr', 'outr', 'over_r', 'under_r', 'side_r', 'oside_r', 'rb_r']);
  const kindSide = (k) => SIDE_L.has(k) ? 'l' : SIDE_R.has(k) ? 'r' : null;
  const mirrorKind = (k) => k === 'l' ? 'r' : k === 'r' ? 'l' : k.replace(/l$/, '\u0000').replace(/r$/, 'l').replace('\u0000', 'r');
  function textSide(s) {
    const m = String(s || '').match(/^(?:(.+?)에서\s+)?(?:'([^']+)'\s*방면으로\s+)?(.+)$/);
    const a = m ? m[3] : String(s || '');
    const h = a.match(/(\d{1,2})시\s*방향/);
    if (h && !/회전교차로|로터리/.test(a)) { const n = +h[1]; if (n >= 7 && n <= 11) return 'l'; if (n >= 1 && n <= 5) return 'r'; }
    const l = /왼쪽|좌회전|좌측/.test(a), r = /오른쪽|우회전|우측/.test(a);
    return l && !r ? 'l' : r && !l ? 'r' : null;
  }
  function turnKind0(g) {
    if (!g) return 's';
    const fs = g.t === 1 ? straightForkSide(g) : null;   // v310: '직진'인데 갈래가 한쪽으로 휘는 갈림점
    if (fs) return fs === 'r' ? 'kr' : 'kl';             // (경로마다 다르므로 아래 글자 캐시에 넣지 않는다)
    if (g._tkFor === g.s + '|' + g.t) return g._tk;
    let k = turnKind00(g);
    const ks = kindSide(k), ts = textSide(g.s);
    if (ks && ts && ks !== ts && !/^rb_/.test(k)) { k = mirrorKind(k); nav.sideFixes = (nav.sideFixes || 0) + 1; }
    g._tk = k; g._tkFor = g.s + '|' + g.t;
    return k;
  }
  function turnKind00(g) {
    const s = g.s || '', t = g.t;
    if (t >= 21 && t <= 34) return rbKind(t - 21);   // 로터리
    if (t >= 91 && t <= 104) return rbKind(t - 91);  // 회전교차로
    // 전방 분기 도로. 방향이 없으면 v137 (2026-11-16 사용자 '분기 도로합류지점 아이콘도 만들어 줘', 네이버 '분기 후 합류'): JC 그림
    if (t === 54) return /왼쪽/.test(s) ? 'kl' : /오른쪽/.test(s) ? 'kr' : 'jc';
    if (KIND_BY_CODE[t]) return KIND_BY_CODE[t];
    // 코드가 없거나 표에 없는 코드: 안내 글자로
    if (/유턴|U턴/i.test(s)) return 'u';
    if (/목적지|도착/.test(s)) return 'goal';
    if (/경유지/.test(s)) return 'via';
    const clock = s.match(/(\d{1,2})시\s*방향/);
    if (clock) {
      const h = +clock[1], rb = /회전교차로|로터리/.test(s);
      if (rb) return h === 12 ? 'rb_s' : h === 6 ? 'rb_u' : h >= 7 ? 'rb_l' : 'rb_r';
      if (h === 10 || h === 11) return 'sl';
      if (h === 1 || h === 2) return 'sr';
      if (h === 7 || h === 8) return 'sharp_l';
      if (h === 4 || h === 5) return 'sharp_r';
      if (h === 9) return 'l';
      if (h === 3) return 'r';
      if (h === 6) return 'u';
      return 's';
    }
    if (/좌회전|왼쪽/.test(s)) return 'l';
    if (/우회전|오른쪽/.test(s)) return 'r';
    return 's';
  }
  // 목적지·경유지 핀 (그다음 칸에서): 빨간 핀 안에 흰 점
  const PIN_ICON = '<svg viewBox="0 0 24 24" class="pin"><path d="M12 2.5a7 7 0 0 0-7 7c0 5.2 7 12 7 12s7-6.8 7-12a7 7 0 0 0-7-7z" fill="#ef4444" stroke="none"/>' +
    '<circle cx="12" cy="9.5" r="2.6" fill="#fff" stroke="none"/></svg>';
  // 고속도로 나가기(OUT)·들어가기(IN) 그림 (2026-11-14 요청: 다른 내비처럼). 톨게이트(TG) 그림과 같은 모양:
  // 어두운 본선 + 갈라져 나가는(또는 들어오는) 어두운 연결로 위에 흰 화살표, 오른쪽 위에 고속도로 방패 모양 OUT/IN 표지.
  // 오른쪽으로 그리고, 왼쪽은 도로·화살표만 좌우로 뒤집고 표지는 왼쪽 위로 옮긴다. 그다음 안내 칸(작은 크기)에서는 표지를 숨긴다
  function rampIcon(out, left) {
    const flip = left ? ' transform="matrix(-1 0 0 1 48 0)"' : '';
    // v141 (2026-11-16 송파IC '오른쪽 진입'에서 운전자 '나는 오른쪽으로 들어가야 되는데 왜 왼쪽으로 빠지라고 나와 있어?'):
    // 들어가기(IN)도 나가기(OUT)처럼 '지금 달리는 길에서 그쪽 연결로로 휘어 들어가는' 그림 하나 (네이버 IN 그림과 같은 짜임).
    // 예전 IN 은 오른쪽 연결로가 왼쪽 본선으로 합쳐지는 그림이라 화살표 끝이 왼쪽 길 위에 있어 왼쪽으로 가라는 것처럼 보였다
    const road = '<path class="rd-f" d="M4 47V3h15v44z" fill="#2b3440" stroke="none"/>' +
      '<path d="M11.5 44V5" stroke="#fff" stroke-width="1.6" stroke-dasharray="4 4" opacity=".55" fill="none"/>' +
      '<path class="rd-s" d="M14 47C14 35 22 27 37 21" stroke="#2b3440" stroke-width="12" fill="none"/>' +
      '<path d="M13 45C13 34.5 20 28.6 31 23.6" stroke="#fff" stroke-width="4.5" stroke-linecap="round" fill="none"/>' +
      '<path d="M38.5 20.2 33.3 28 29.2 19z" fill="#fff" stroke="none"/>';
    const shield = '<g class="shield"' + (left ? ' transform="translate(-24 0)"' : '') + '>' +
      '<path d="M26.5 2.5h19v8.2c0 4.6-4.2 7.4-9.5 9.3-5.3-1.9-9.5-4.7-9.5-9.3z" fill="#1d4fb8" stroke="#fff" stroke-width="1.2"/>' +
      '<path d="M27.1 3.1h17.8v3.6H27.1z" fill="#d93b3b" stroke="none"/>' +
      '<text x="36" y="14.6" text-anchor="middle" font-size="' + (out ? 7.5 : 8.5) + '" font-weight="800" fill="#fff" stroke="none" font-family="Pretendard, sans-serif">' +
      (out ? 'OUT' : 'IN') + '</text></g>';
    return '<svg viewBox="0 0 48 48" class="ramp ' + (out ? 'out' : 'in') + '"><g' + flip + '>' + road + '</g>' + shield + '</svg>';
  }
  const TURN_ICONS = {
    s: '<svg viewBox="0 0 48 48"><path d="M24 43V7M12 19 24 7l12 12"/></svg>',
    l: '<svg viewBox="0 0 48 48"><path d="M32 43V25a9 9 0 0 0-9-9H9M17 8l-8 8 8 8"/></svg>',
    r: '<svg viewBox="0 0 48 48"><path d="M16 43V25a9 9 0 0 1 9-9h14M31 8l8 8-8 8"/></svg>',
    u: '<svg viewBox="0 0 48 48"><path d="M34 43V18a9 9 0 0 0-18 0v20M9 31l7 8 7-8"/></svg>',
    goal: '<svg viewBox="0 0 48 48"><path d="M13 44V5M13 7h23l-6 8 6 8H13"/></svg>',
    // 비켜 가기: 아래에서 올라와 그쪽으로 한 번 비켜서 다시 위로 (갈림길·왼쪽/오른쪽 방향)
    kl: '<svg viewBox="0 0 48 48" class="keep kl"><path d="M31 44V31c0-7-12-9-12-17V7M12 14l7-7 7 7"/></svg>',
    kr: '<svg viewBox="0 0 48 48" class="keep kr"><path d="M17 44V31c0-7 12-9 12-17V7M22 14l7-7 7 7"/></svg>',
    // 나가기(OUT)·들어가기(IN): 아래 rampIcon (톨게이트 그림처럼 어두운 도로 + 흰 화살표 + 고속도로 방패 표지)
    outr: rampIcon(true, false), outl: rampIcon(true, true), inr: rampIcon(false, false), inl: rampIcon(false, true),
    // 톨게이트: 파란 'TG' 표지 + 앞으로 좁아지는 도로 + 흰 화살표 (네이버·다른 내비의 톨게이트 그림처럼)
    toll: '<svg viewBox="0 0 48 48" class="toll"><rect x="6" y="1" width="36" height="17" rx="3.5" fill="#2f6fe4" stroke="none"/>' +
      '<text x="24" y="14.6" text-anchor="middle" font-size="14" font-weight="800" fill="#fff" stroke="none" font-family="Pretendard, sans-serif">TG</text>' +
      '<path class="tg-road" d="M7 47 17 21h14l10 26z" fill="#2b3440" stroke="none"/>' +
      '<path d="M24 43V28M19.5 32.5 24 28l4.5 4.5" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  };

  // 사용자가 AI 로 그린 아이콘(icons.js, tools/build_icons.py 로 분홍 배경 없이 SVG 로 딴 것)이 있으면 그것으로 바꾼다
  Object.assign(TURN_ICONS, window.TNC_ICONS || {});
  // v137 (2026-11-16 사용자 '분기 도로합류지점 아이콘도 만들어 줘', 네이버 사진의 JC·OUT 그림): 톨게이트(TG) 그림과 같은 짜임 —
  // 어두운 길 + 흰 화살표. 나가기(OUT)·들어가기(IN, 합류)는 rampIcon(길 하나 + 갈라지는/합쳐지는 연결로 + 고속도로 방패 표지),
  // 분기 후 합류(JC)는 길이 마름모 섬을 끼고 갈라졌다 다시 합쳐지는 모양에 흰 화살표가 오른쪽 갈래로
  Object.assign(TURN_ICONS, { outr: rampIcon(true, false), outl: rampIcon(true, true), inr: rampIcon(false, false), inl: rampIcon(false, true),
    // v156 (2026-11-17 네이버 '분기 후 합류' 그림): 길이 마름모 섬을 끼고 두 갈래로 갈라졌다 위에서 다시 합쳐지고, 흰 화살표도 두 갈래로
    // 섬 양옆을 돌아 위쪽 합류 지점을 가리킨다 (어느 갈래로 가도 된다). 예전 그림은 화살표가 오른쪽 갈래 하나라 '오른쪽으로'처럼 보였다
    jc: '<svg viewBox="0 0 48 48" class="jc"><path class="jc-rd" d="M13 47V39.5L2.5 27v-5L13 9V1h22v8l10.5 13v5L35 39.5V47z" fill="#2b3440" stroke="none"/>' +
      '<path d="M13 47V39.5L2.5 27v-5L13 9V1M35 1v8l10.5 13v5L35 39.5V47" fill="none" stroke="#9aa3ad" stroke-width="1.6" stroke-linejoin="round"/>' +
      '<path class="jc-isl" d="M24 19 29.5 25.5 24 32 18.5 25.5z" fill="none" stroke="#9aa3ad" stroke-width="1.7" stroke-linejoin="round"/>' +
      '<path d="M24 47V38.5" fill="none" stroke="#fff" stroke-width="5.6"/>' +
      '<path d="M24 38.8 12.8 26 16.8 18.6M24 38.8 35.2 26 31.2 18.6" fill="none" stroke="#fff" stroke-width="4.4" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<path d="M19.95 12.8 20.23 20.46 13.37 16.74zM28.05 12.8 27.77 20.46 34.63 16.74z" fill="#fff" stroke="#fff" stroke-width=".8" stroke-linejoin="round"/></svg>' });
  // v143 차로 따라 비켜 가기(도로 주행·본선 그대로, iconKind): 네이버 '1.6km' 그림처럼 직진 화살표의 밑동이 반대쪽에서 살짝 넘어온다.
  // 'ti' 그림(색은 테슬라 모드에서 네이버 초록, 아니면 흰색 — 직진·좌우회전 그림과 같은 굵기)
  const keepIcon = (left) => '<svg viewBox="0 0 48 48" class="ti keep2 ' + (left ? 'ml' : 'mr') + '"><g' + (left ? ' transform="matrix(-1 0 0 1 48 0)"' : '') + '>' +
    '<path d="M18 44.5V36c0-2.3.9-3.8 2.6-5.4l6.8-6.3c1.7-1.6 2.6-3.1 2.6-5.4V15" fill="none" stroke="currentColor" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>' +
    '<path d="M30 3 41.5 17.5h-23z" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></g></svg>';
  Object.assign(TURN_ICONS, { ml: keepIcon(true), mr: keepIcon(false) });
  // 아직 그림이 없는 종류는 가장 가까운 그림으로 (꺾는 화살표로 잘못 보이지 않게): 순서대로 채운다
  const ICON_FALLBACK = {
    sl: 'l', sr: 'r', rb: 'r', via: 'goal', rb_l: 'rb', rb_s: 's', rb_r: 'r', rb_u: 'u', sharp_l: 'l', sharp_r: 'r',
    outs: 'outr', ins: 'inr', over_l: 'kl', under_l: 'kl', side_l: 'kl', oside_l: 'kl', over_r: 'kr', under_r: 'kr', side_r: 'kr', oside_r: 'kr',
    over_s: 's', under_s: 's', rest: 'kr', ferry: 's',
  };
  Object.keys(ICON_FALLBACK).forEach((k) => { if (!TURN_ICONS[k]) TURN_ICONS[k] = TURN_ICONS[ICON_FALLBACK[k]] || TURN_ICONS.s; });
  // 진출입로는 단순한 길 화살표로. v124 (2026-11-15 요청 '터널 고가 안내 같은건 아이콘 만들어서 적용해 줘'):
  // 지하차도·고가·옆길(under_*, over_*, side_*, oside_*)은 전용 그림(img/ai, 초록 경로선)을 쓴다 — 예전엔 여기서 직진·비켜 가기 화살표로 바꿔 그렸다
  const PLAIN_ROAD = {
    outs: 's', ins: 's',   // v137: 오른쪽·왼쪽 나가기/들어가기는 다시 OUT·IN 그림(rampIcon). 곧게 나가기/들어가기만 직진 화살표
    // v125 (2026-11-15 밤): 휴게소 진입은 흰 그림 대신 초록 비켜 가기(오른쪽), 방향 모를 회전교차로는 초록 회전교차로 그림('rb svg는 필요없지 않아?')
    rest: 'kr', rb: 'rb_r',
  };
  Object.keys(PLAIN_ROAD).forEach((k) => { TURN_ICONS[k] = TURN_ICONS[PLAIN_ROAD[k]]; });
  // 같은 아이콘을 두 곳에 넣어도 그라데이션 id 가 겹치지 않게 넣을 때마다 번호를 붙인다
  let icoN = 0;
  // 고른 AI 그림이 있으면 <img>, 없으면 null
  function pickImg(slot, cls) {
    const f = ICON_PICKS[slot];
    return f ? '<img class="' + (cls || '') + ' aiimg" src="' + APP_BASE + 'img/ai/' + f + '?v=' + APP_VERSION + '" alt="" draggable="false">' : null;
  }
  function ico(k) {
    return pickImg(PLAIN_ROAD[k] || k, 'ti') || icoBase(k);
  }
  function icoBase(k) {
    const svg = TURN_ICONS[k] || TURN_ICONS.s;
    if (svg.indexOf('id="') < 0) return svg;
    const n = ++icoN;
    return svg.replace(/(id="|url\(#)(tg-[\w-]+)/g, '$1$2-' + n);
  }
  const pinIco = (via) => (window.TNC_ICONS && window.TNC_ICONS[via ? 'via' : 'goal'] ? ico(via ? 'via' : 'goal') : PIN_ICON);

  // 다음 회전 지점 화살표: 회전·비켜 가기·나가기/들어가기·유턴·회전교차로이고 400m 안이면 그 지점 앞뒤 (가까이 보면 35m 앞~25m 뒤,
  // 멀리 볼수록 화면 기준으로 더 길게: 지도 쪽 drawArrow 가 배율에 맞춰 잘라 쓰도록 앞 150m·뒤 100m 를 넘긴다)
  const ARROW_KINDS = new Set(['l', 'r', 'u', 'sl', 'sr', 'sharp_l', 'sharp_r', 'kl', 'kr', 'outl', 'outr', 'outs', 'inl', 'inr', 'ins',
    'rb', 'rb_l', 'rb_s', 'rb_r', 'rb_u', 'over_l', 'over_r', 'over_s', 'under_l', 'under_r', 'under_s', 'side_l', 'side_r', 'oside_l', 'oside_r', 'rest']);
  function renderTurnArrow() {
    if (!mapA || !mapA.setTurnArrow) return;
    const g = nav.active ? nav.next : null;
    const want = !!(g && nav.dg != null && nav.dg <= 400 && ARROW_KINDS.has(turnKind(g)));
    const key = want ? g.i + ':' + g.t : '';
    if (key === nav.arrowKey) return;
    nav.arrowKey = key;
    if (!want) { mapA.setTurnArrow(null); return; }
    const c = nav.cum[Math.min(g.i, nav.cum.length - 1)], pts = [];
    // 2.5m 간격 점 + 그 사이 꼭짓점(회전 지점 포함) 그대로: 간격 점만 쓰면 모서리를 깎아(현) 경로선과 어긋난다.
    // 지도에 그린 경로(모서리를 도로처럼 둥글린 것)가 있으면 그 점들을 따라간다 — 흰 줄과 경로선이 한 곡선을 공유
    const disp = mapA.disp, A = disp ? disp.along : nav.cum;
    const lo = Math.max(0, c - 150), hi = Math.min(nav.total, c + 100), ats = [c];
    for (let at = lo; at <= hi + 0.01; at += ARROW_STEP) ats.push(Math.min(at, hi));
    for (let i = 0; i < A.length; i++) if (A[i] > lo && A[i] < hi) ats.push(A[i]);
    ats.sort((x, y) => x - y);
    let ti = 0, last = -Infinity;
    for (const at of ats) {
      if (at - last < 0.05) continue;
      const q = disp ? dispPointAt(disp, at) : routePointAt(at);
      if (!q) continue;
      last = at;
      if (Math.abs(at - c) < 0.05) ti = pts.length;
      pts.push({ lat: q.lat, lng: q.lng, rel: at - c });   // rel: 회전 지점에서 앞(+)/뒤(-) 거리 — 지도 쪽이 배율에 맞춰 자른다
    }
    // v211: 마지막 회전 뒤 25m 안에서 경로가 끝나고 건물 화살표(nav.leg)가 있으면 한 화살표로 — 회전 → 경로 끝 → 건물.
    // 두 화살표가 겹쳐 그려지면 회전 화살촉이 경로 끝에 걸리고 건물 화살표 몸통과 얽혀 이상한 모양이 됐다 (2026-11-24 강동 더샵 센트럴시티)
    // 건물 점은 rel 없이 넣는다: 지도 쪽이 배율에 맞춰 자르지 않는다
    const joined = !!(pts.length >= 2 && nav.leg > 0 && nav.dest && nav.total - c <= 25);
    if (joined) pts.push(legTip(nav.pts[nav.pts.length - 1], nav.dest));   // v246: 건물 쪽으로 20m 까지 (나머지는 점선)
    // 테두리는 회전 지점 경로 색(교통색 또는 바탕 파랑): 경로선이 흰 화살표로 이어지는 느낌
    const run = trafficRuns(nav.route && nav.route.sections, nav.pts.length).find((x) => x.a <= g.i && g.i <= x.b);
    mapA.setTurnArrow(pts.length >= 2 ? pts : null, ti, run && run.color !== trafficPal()[1] ? run.color : ROUTE_BASE, joined);   // v242: 원활은 경로선처럼 파랑
  }

  // 남은 경로만 다시 그린다: 지금 위치(경로 위로 붙인 점)부터 목적지까지, 교통 색 구간도 번호를 맞춰 옮긴다
  function drawRemaining() {
    if (!mapA || !nav.pts || !nav.route) return;
    // 다음 GPS 까지 차가 조금 더 나아가므로 0.4초 앞에서 자른다 (자른 끝은 차 아이콘에 가려진다)
    const at = Math.min(nav.total, nav.along + Math.max(0, state.speedKmh / 3.6) * 0.4);
    // 흰 점: 경로 처음부터 점 간격(미터)의 배수 자리에서 자르면 점이 땅에 붙어 있다. 색 선이 시작하는 곳 바로 앞 칸부터
    // (뒤 칸부터 자르면 색 선 없이 점만 차 뒤에 남는다)
    let atDot = null;
    const mpp = mapA.mpp ? mapA.mpp() : 0;
    if (mpp > 0) { const P = DOT_PERIOD_PX * mpp; atDot = Math.min(nav.total, Math.ceil(at / P) * P); }
    // 지도에 그려 둔 경로 조각 중 차가 걸친 조각만 고쳐 그린다 (setRoute 에서 nav.pts 전체를 그려 둠)
    if (mapA.trimRoute) mapA.trimRoute(at, atDot);
    nav.drawnSeg = nav.seg;
    nav.drawnAlong = nav.along;
    nav.drawnAt = state.fix ? state.fix.t : Date.now();
  }

  // 톨게이트 광장 구간(경로 거리): 톨게이트 안내(121~123) 지점 600m 앞 ~ 600m 뒤. 경로마다 한 번
  function tollZones() {
    if (nav.tollZonesFor === nav.route && nav.tollZones) return nav.tollZones;
    const last = nav.cum.length - 1;
    nav.tollZones = (nav.guides || []).filter((g) => g.t >= 121 && g.t <= 123).map((g) => { const s = nav.cum[Math.min(g.i, last)]; return [s - 600, s + 600]; });
    nav.tollZonesFor = nav.route;
    return nav.tollZones;
  }
  // v170 (2026-11-20 운전자 '회전교차로나 우회전 고속도로 나갈 때 이탈이 잘 되는 느낌 … 직진 차로로 갑자기 회전하기 전에 경로가 바뀌어버려'):
  // 네이버 경로선은 진출로·회전교차로·우회전에서 모서리를 질러 간다. 아직 본선 바깥 차로에 있는 차가 경로선에서 18m 넘게 떨어지고 방향이
  // 45°쯤 달라 보여 1~2초 만에 '경로 이탈' → 차 60m 앞(직진 쪽)에서 다시 찾아 회전 없는 직진 경로로 바뀌었다.
  // 회전·진출·갈림길 안내 300m 앞 ~ 120m 뒤(회전교차로는 250m 뒤까지)는 허용폭을 60m 로 넓히고, 거꾸로 가는 것(100° 넘게)만 바로 보고,
  // 회전교차로 안에서는 방향과 관계없이 원 둘레 어디든 경로 위로 본다. 이탈은 시간(2초·회전 구간 4초)과 거리(20m·회전 구간 50m) 둘 다 이어질 때만
  const TURN_ZONE_SKIP = new Set(['s', 'goal', 'via', 'toll', 'rest', 'ferry']);
  function turnZones() {
    if (nav.tzFor === nav.route && nav.tz) return nav.tz;
    const z = [], last = nav.cum.length - 1;
    for (const g of nav.guides || []) {
      const k = turnKind0(g);
      if (!k || TURN_ZONE_SKIP.has(k)) continue;
      const T = nav.cum[Math.min(g.i, last)], rb = /^rb_/.test(k);
      z.push([T - 300, T + (rb ? 250 : 120), rb]);
    }
    nav.tz = z; nav.tzFor = nav.route;
    return z;
  }
  const turnZoneAt = (at) => turnZones().find(([a, b]) => at >= a && at <= b) || null;
  function navUpdate(f) {
    if (!nav.active || !nav.pts || !f) return;
    if (nav.cand && candFix(f)) return;   // v280: 지켜보던 새 경로에 올라탔다 — 그 경로로 이 위치를 이미 처리했다
    // 경유지 근처(150m)를 지나면 목록에서 뺀다 (이후 재탐색이 경유지로 되돌아가지 않게)
    if (nav.via && nav.via.length && haversine(f, nav.via[0]) < 150) {
      const v = nav.via.shift();
      toast('경유지 ' + v.name + ' 통과', '', 3000);
    }
    const pts = nav.pts;
    let best = { dist: Infinity, seg: nav.seg, t: 0 };
    const zone = turnZoneAt(nav.along), inRb = !!(zone && zone[2]);
    // 달리는 방향과 반대인 구간(유턴 뒤 맞은편 차로 등)에는 붙지 않는다. v170: 회전교차로 안에서는 둘레 어느 쪽이든 붙는다
    const useHeading = state.heading !== null && state.speedKmh > 10 && !inRb;
    const scan = (from, to) => {
      for (let i = from; i <= to; i++) {
        if (useHeading && nav.cum[i + 1] - nav.cum[i] > 3 &&
            angleDiff(bearing(pts[i], pts[i + 1]), state.heading) > 90) continue;
        const pr = projectSeg(f, pts[i], pts[i + 1]);
        if (pr.dist < best.dist) best = { dist: pr.dist, seg: i, t: pr.t };
      }
    };
    // v304 (2026-11-30 09:51 운전자 사진 · '보통 이런경우도 있어서 커브길에서 잘 끊기더라구', 서하남IC 북행 출구 고리 연결로):
    //   고리 입구가 고리를 다 돈 뒤 달릴 서하남로(350m 앞)와 12m 안에서 겹친다. 앞 150개 구간에서 가장 가까운 곳만 고르면 차로 몇 m 옆을 달리는 차가
    //   서하남로에 붙고(경로 위 자리가 350m 건너뜀), 그 뒤로는 고리(뒤)를 다시 보지 않아 고리를 도는 동안 90m 까지 멀어져 '경로 이탈'이었다.
    //   그래서 차가 지난 자리에서 그동안 갈 수 있는 거리(60m + 속도×시간×1.5) 안의 구간을 먼저 보고, 그보다 앞 구간은 25m 넘게 더 가깝거나
    //   가까운 쪽이 45m 넘게 떨어졌을 때(GPS 가 끊겼다 이어짐 등)만 고른다
    const lo = Math.max(0, nav.seg - 3), hi = Math.min(pts.length - 2, nav.seg + 150);
    const dtS = nav.matchT ? Math.min(30, Math.max(0.1, (f.t - nav.matchT) / 1000)) : 30;
    const reach = nav.along + 60 + Math.max(0, state.speedKmh) / 3.6 * dtS * 1.5;
    let mid = lo;
    while (mid < hi && nav.cum[mid + 1] <= reach) mid++;
    scan(lo, mid);
    if (mid < hi) {
      const near = best;
      scan(mid + 1, hi);
      if (best !== near && !(best.dist < near.dist - 25 || near.dist > 45)) best = near;
    }
    nav.matchT = f.t;
    // 멀리 벗어났을 때만 전체를 다시 보되, 지나온 쪽으로 되돌아가지는 않는다
    if (best.dist > 80) scan(nav.seg, pts.length - 2);

    // 경로에서 이만큼 떨어지면 벗어난 것으로 본다. 테슬라 GPS 는 ±2~5m 로 정확해서
    // 옆으로 나란히 가는 다른 도로(보통 30m 이상)로 잘못 들어선 것도 잡을 수 있게 30m 를 기본으로 한다
    // v135 (2026-11-16 주행 중 서울톨게이트에서 '경로 이탈' 오판정): 톨게이트 광장은 차로가 20개 넘게 넓게 퍼져 경로선(한 줄)에서
    // 50m 넘게 떨어져 달리고, 차로를 고르느라 방향도 비스듬하다. 톨게이트 안내 지점 600m 앞 ~ 600m 뒤는 100m 까지 경로 위로 보고,
    // 방향은 100° 넘게 다를 때만(되돌아가는 길) 다른 길로 본다
    const inPlaza = tollZones().some(([a, b]) => nav.along >= a && nav.along <= b);
    const offLimit = inPlaza ? 100 : zone ? 60 : Math.min(50, Math.max(30, (f.acc || 10) * 2));
    // 가장 가까운 경로 구간과 달리는 방향이 50° 넘게 다르고 18m 넘게 떨어졌으면 다른 길로 들어선 것 (30m 를 기다리지 않는다)
    let skew = 0;
    if (useHeading && best.dist > 18 && best.dist < Infinity && nav.cum[best.seg + 1] - nav.cum[best.seg] > 3) {
      skew = angleDiff(bearing(pts[best.seg], pts[best.seg + 1]), state.heading);
    }
    const wrongWay = !inRb && skew > (inPlaza || zone ? 100 : 50);   // 회전교차로 안에서는 한 바퀴 더 돌면 방향이 거꾸로다: 거리로만
    // v181: 아직 경로를 한 걸음도 못 갔고(출발점 앞) 차가 출발점 뒤 150m 안에서 경로 방향으로 줄 서 있으면 경로 위로 본다
    // (재탐색 경로는 답을 기다리는 동안 갈 거리만큼 앞에서 시작한다 — 막혀서 늦게 가면 차가 출발점 뒤에 남아 '이탈'을 또 셌다)
    const behind = !(best.dist <= offLimit) && nav.along <= 1 && carBehindStart(f, pts[0], pts[1]);
    nav.onRoute = (best.dist <= offLimit && !wrongWay) || behind;
    nav.behindStart = behind;
    // v174 (2026-11-20 카페 시험자 '제가 가고 있는 길이 아닌 다른 길에 자동차 아이콘이 표시된 적이 있습니다'):
    // 화면의 내 차를 경로선에 붙이는 기준이 이탈 판정(보통 30~50m, 회전 구간 60m, 톨게이트 100m)과 같아서, 30m 안쪽의 나란한 길·
    // 진출로 옆 본선·고가 옆길을 달려도 아이콘이 경로 위에 그려졌다. 이탈 판정(재탐색)은 그대로 두고, 그리기만 가까울 때 붙인다:
    // 경로선 14m 안 + 방향 30° 안이면 붙이고, 붙어 있다가 22m 넘게 멀어지거나 방향이 40° 넘게 벌어지면(10m 넘게 떨어졌을 때) 실제 위치로
    {
      const segHdg = nav.cum[best.seg + 1] - nav.cum[best.seg] > 3 && best.dist < Infinity ? bearing(pts[best.seg], pts[best.seg + 1]) : null;
      const sk = segHdg !== null && state.heading !== null && state.speedKmh > 10 ? angleDiff(segHdg, state.heading) : 0;
      if (!nav.onRoute) nav.snap = false;
      else if (nav.snap) { if (best.dist > 22 || (inRb ? false : sk > 40 && best.dist > 10)) nav.snap = false; }
      else if (best.dist <= 14 && (inRb || sk <= 30)) nav.snap = true;
      nav.snapD = best.dist;
    }
    if (!nav.onRoute) { if (!nav.offAt) nav.offAt = f.t; } else nav.offAt = 0;   // v161: 경로 밖으로 나간 시각 (단속 카메라 고르기)
    // v299: 이탈 한 번은 경로를 다시 200m 따라가야 끝난다 — 그 사이 다시 묻는 것(새 경로에 못 올라탐·지켜보다 버림)은 '경로를 벗어났습니다'를 또 말하지 않는다
    if (nav.onRoute && !behind) { if (nav.onOdo == null) nav.onOdo = state.odo; else if (nav.offEp && state.odo - nav.onOdo >= 200) nav.offEp = false; }
    else if (!nav.onRoute) nav.onOdo = null;
    if (behind) {
      nav.off = 0; nav.offSince = 0;   // 출발점에 닿을 때까지 그대로 (경로 위 자리는 0)
    } else if (nav.onRoute) {
      nav.seg = best.seg;
      nav.along = nav.cum[best.seg] + best.t * (nav.cum[best.seg + 1] - nav.cum[best.seg]);
      nav.off = 0; nav.offSince = 0;
      if (++nav.onCount >= 5) { nav.gap = 10000; nav.quickLeft = 0; nav.candRejects = 0; } // 경로 위를 잘 따라가면 재탐색 간격 초기화
    } else if ((f.acc || 0) < 60 && state.speedKmh > 3 &&
               (nav.onCount > 0 || nav.rerouted || f.t - (nav.setAt || 0) > 20000)) {
      // 출발점이 도로에서 떨어진 곳(주차장 등)이면 경로에 한 번 올라탄 뒤부터 센다.
      // 다만 20초가 지나도 경로에 못 올라탔다면(엉뚱한 경로) 그때부터는 센다
      if (!nav.off) { nav.offSince = f.t; nav.offOdo = state.odo; }
      nav.off++;
    }
    // v288: 목적지 부근(150m 안에서 경로를 벗어났거나 블록을 도는 경로, 입구 옆, 주차장 입구)이면 다시 찾지 않고 끝낸다
    const nearWhy = nearArrivalWhy(f);
    if (nearWhy) { arriveNear(nearWhy, f.t); return; }
    // 확실히 다른 길(80m 넘게 벗어남·다른 방향)이면 2번, 아니면 3번 연속 확인되면 다시 찾는다.
    // v135: 테슬라 GPS 는 1초에 10번 와서 3번 연속이 0.3초였다 — 벗어난 채로 1초(확실히 다른 길)·2초가 지나야 한다 (1초에 한 번이면 예전과 같다)
    // v170: 시간과 거리 둘 다 — 확실히 다른 길이면 1초·10m(예전과 같이 빠르게), 보통 2초·20m, 회전 구간은 4초·50m
    // (회전 전 바깥 차로에서 서둘러 판정하지 않게. 회전 구간의 '확실히 다른 길'은 80m 넘게 벗어나거나 100° 넘게 거꾸로일 때만)
    const sure = best.dist > 80 || wrongWay;
    const need = sure ? 2 : 3;
    const offMs = sure ? 1000 : zone ? 4000 : 2000, offM = sure ? 10 : zone ? 50 : 20;
    const offLong = nav.off > 0 && f.t - (nav.offSince || f.t) >= offMs && state.odo - (nav.offOdo || state.odo) >= offM;
    // 다시 찾은 경로에 한 번도 못 올라탔으면(답이 오는 사이 차가 경로 시작점을 지나쳤으면) 간격을 기다리지 않고 한 번 바로 다시 찾는다
    // v288: 목적지 300m 안에서는 바로 다시 묻기 없이 20초에 한 번만 (블록을 도는 답을 잇달아 받지 않게)
    const nearZone = nav.nearD < NEAR_ZONE_M;
    const quick = !nearZone && nav.quickLeft > 0 && nav.rerouted && nav.onCount === 0 && f.t - (nav.setAt || 0) > 2500;
    // v280: 재탐색 답을 지켜보는 동안은 다시 묻지 않는다 (지켜보기가 버리면 그때 지금 자리에서 다시 묻는다)
    const heldReroute = !!(nav.cand && nav.cand.reroute === true);
    const gapNow = nearZone ? Math.max(nav.gap, 20000) : nav.gap;
    if (nav.off >= need && offLong && !nav.busy && !heldReroute && (quick || f.t - nav.lastReroute > gapNow)) {
      nav.lastReroute = f.t;
      const on0 = nav.onCount;   // v299: 기록에는 지우기 전 값을 (예전엔 늘 0이 남았다)
      // v299: 같은 이탈에서 다시 묻는 것은 조용히 (운전자 '2번 3번 계속 경로 이탈을 하는 거 같더라고') — 새 경로가 오면 '새 경로로 안내합니다'는 그대로
      //   (말한 지 60초가 지나면 다시 말한다 — 계속 다른 길로 가도 가끔은 알려 준다)
      const again = quick || (nav.offEp && f.t - (nav.offEpAt || 0) < 60000);
      nav.off = 0; nav.onCount = 0;
      if (quick) nav.quickLeft = 0;
      else { nav.quickLeft = 1; nav.gap = Math.min(nav.gap * 2, 40000); } // 계속 벗어나면 간격을 늘리되 40초를 넘기지 않는다
      // v181: 왜 이탈로 봤는지 위치 없이 남긴다 (한 화면에 10번까지) — 다음 점검에서 잘못된 이탈을 가려내려고
      nav.rerouteN = (nav.rerouteN || 0) + 1;
      if (nav.rerouteN <= 10) {
        report('info', { msg: 'reroute ' + nav.rerouteN, dist: Math.round(best.dist), lim: Math.round(offLimit), acc: Math.round(f.acc || 0), skew: Math.round(skew),
          sure, zone: !!zone, plaza: inPlaza, kmh: Math.round(state.speedKmh), offS: Math.round((f.t - (nav.offSince || f.t)) / 100) / 10,
          offM: Math.round(state.odo - (nav.offOdo || state.odo)), onCount: on0, sinceSet: Math.round((f.t - (nav.setAt || f.t)) / 1000),
          setKind: nav.setKind || '', along: Math.round(nav.along), quick, ep: again ? 0 : 1, held: nav.heldN, rej: nav.heldRej });
      }
      if (!again) { say('경로를 벗어났습니다. 다시 탐색합니다.', 1, true); nav.offEp = true; nav.offEpAt = f.t; }
      toast(again ? '지금 위치에 맞춰 경로를 다시 찾는 중…' : '경로를 벗어나 같은 목적지로 다시 찾는 중… (추천 경로)', '', 4000);
      planRoute(nav.dest, true);
    }
    // 지나온 경로는 지운다 (내 차 앞의 남은 경로만 그린다)
    // GPS 가 올 때마다(1초에 한 번 정도) 5m 이상 나아갔으면 다시 자른다. 선은 새로 만들지 않고 경로만 바꾼다
    if (nav.onRoute && mapA && Math.abs(nav.along - (nav.drawnAlong || 0)) > 5 &&
        f.t - (nav.drawnAt || 0) > 800) drawRemaining();

    // v195: 다른 경로가 갈라지는 곳을 지나면 말풍선과 선을 내린다
    if (sideAlt.r && nav.onRoute && nav.along > sideAlt.at + 30) clearSideAlt();
    // 5분마다 지금 위치에서 경로를 다시 받아 교통 상황(막히는 구간·도착 시간)을 갱신한다 (시간당 최대 12회)
    if (nav.onRoute && !nav.busy && !nav.cand && nav.total - nav.along > 1500 && f.t - nav.lastTraffic > 5 * 60000) {
      nav.lastTraffic = f.t;
      planRoute(nav.dest, 'traffic');
    }

    nav.remain = Math.max(0, nav.total - nav.along);
    if (nav.remain < 30 || (nav.remain < 300 && haversine(f, nav.dest) < 35)) {
      const name = nav.dest.name;
      routeArrived(f.t);   // v229: 주행 기록 — 도착 뒤 1분 서 있으면 끝
      say('목적지에 도착했습니다. 안내를 종료합니다.', 2, true);
      endNav();
      toast(name + '에 도착했습니다.', '', 5000);
      return;
    }

    while (nav.gi < nav.guides.length && nav.cum[nav.guides[nav.gi].i] <= nav.along + 3 && !passHold(nav.guides[nav.gi])) nav.gi++;
    nav.next = nav.guides[nav.gi] || null;
    nav.dg = nav.next ? Math.max(0, nav.cum[nav.next.i] - nav.along) : nav.remain;
    if (nav.next) announceTurn(nav.next, nav.dg);
    nearEndCheck();   // v288
    renderNav();
  }

  // 톨게이트 안내 문구: '남춘천톨게이트 (통행료 3,900원)' → 이름 · 통행료 · 하이패스 안내
  // (하이패스 차로가 몇 번째인지는 길찾기 데이터에 없어 '하이패스 차로 이용'까지만 알린다)
  // 방면 이름: 쉼표로 나누고 괄호를 빼고, 5자 이하 이름부터 2곳까지. 긴 이름은 자르지 않고 줄임말로 (문구 검토 2026-11-15)
  const ROAD_ABBR = [[/^수도권제1순환(고속도로|선)$/, '수도권1순환'], [/^서울외곽순환(고속도로|선)$/, '외곽순환'], [/고속도로$/, '고속']];
  function dirNames(list) {
    const n = String(list || '').replace(/\s*\([^)]*\)/g, '').split(',').map((x) => x.replace(/\s*\([^)]*$/, '').trim()).filter(Boolean);
    const short = n.filter((x) => x.length <= 5);
    return (short.length ? short : n.map((x) => ROAD_ABBR.reduce((s, [re, to]) => s.replace(re, to), x))).slice(0, 2);
  }
  // 패널 안내 문장: '복정교차로에서 '남한산성, 송파·복정·위례, 잠실역' 방면으로 오른쪽 도시고속도로 출구'
  //   → '복정교차로에서 오른쪽 출구 · 남한산성, 잠실역 방면' (잘려도 동작이 남게). 음성은 원문 그대로
  function guideText(s, straight) {
    const m = String(s || '').match(/^(?:(.+?)에서\s+)?(?:'([^']+)'\s*방면으로\s+)?(.+)$/);
    if (!m) return s;
    let place = m[1] || '', act = straight ? '직진' : m[3];   // v133: 본선 그대로(mainKeep)면 '왼쪽 방향' 대신 '직진'
    act = act.replace(/(왼쪽|오른쪽)\s+(?:도시)?고속도로\s+(출구|진입)$/, '$1 $2')
      .replace(/(왼쪽|오른쪽)\s+도로\s+주행$/, '$1 방향')
      .replace(/^지하차도\s+(왼쪽|오른쪽)\s+옆길$/, '$1 옆길')
      .replace(/^분기\s*도로\s*진입$/, '분기 후 합류');   // v137: 네이버 지도 앱이 같은 안내를 '분기 후 합류'로 보여 준다
    const k = place.match(/(지하차도|고가차도|터널)$/);
    const r = k && act.match(new RegExp('^(?:(왼쪽|오른쪽)\\s+)?' + k[1] + '\\s+진입$'));
    if (r) { act = (r[1] ? r[1] + ' ' : '') + place + ' 진입'; place = ''; }
    const d = dirNames(m[2]);
    return (place ? place + '에서 ' : '') + act + (d.length ? ' · ' + d.join(', ') + '\u00a0방면' : '');   // '방면' 한 낱말만 다음 줄로 떨어지지 않게
  }
  // 통행료 글: '통행료 800원' → '800원', 0원은 '무료'
  const fareText = (f) => { const x = String(f || '').replace(/^통행료\s*/, ''); return /^0\s*원$/.test(x) ? '무료' : x; };
  function tollParts(g) {
    // 요금은 맨 끝 괄호: '남산1호터널톨게이트(도심) (통행료 0원)' → 이름 '남산1호터널톨게이트(도심)', 요금 '통행료 0원'
    // (첫 괄호에서 자르면 요금 칸에 '도심) (통행료 0원'이 나왔다, 2026-11-14 남산1호터널 확인)
    const m = String(g.s || '').match(/^(.*)\((\s*[^()]*)\)\s*$/);
    // 이름 끝의 '(도심)' 같은 괄호는 화면·음성에서 뺀다 (v110 문구 검토). 하이패스 영업소 찾기(hipassKey)도 괄호를 떼고 찾는다
    const name = ((m ? m[1].trim() : g.s) || '').replace(/\s*\([^()]*\)\s*$/, '').trim();
    return { name: name || '톨게이트', fare: m ? m[2].trim() : '' };
  }
  // v278: 음성 문장의 이름(목적지·장소·방면·톨게이트 이름)은 NM() 으로 표시 — speechSynthesis 는 그대로 읽고, 녹음 조각 말은 뺀다
  const routeStartSpeech = (name, total, ms) => '경로 안내를 시작합니다. ' + NM(name) + '까지 ' + spokenDist(total) + ', 약 ' + fmtMin(ms) + ' 걸립니다.';
  function markGuide(s) {
    let t = String(s || '').replace(/'[^']*'\s*방면으로\s*/g, (m) => NM(m.trim()) + ' ');
    const m = /^(.+?)에서\s+/.exec(t);
    if (m && !/^(회전교차로|로터리)$/.test(m[1]) && m[1].indexOf(NM_MARK) < 0) t = NM(m[1]) + '에서 ' + t.slice(m[0].length);
    return t;
  }
  function turnSpeech(g) {
    // v290: 곧게 가는 갈림길은 '신갈분기점에서 대전 방면 직진입니다' (네이버 문장 '왼쪽 도로 주행' 대신 — 운전자 선택, 네이버와 다름)
    if (g.t !== 121 && forkStraight(g)) {
      const m = String(g.s || '').match(/^(?:(.+?)에서\s+)?(?:('[^']+')\s*방면으로\s+)?(.+)$/);
      return (m && m[1] ? NM(m[1]) + '에서 ' : '') + (m && m[2] ? NM(m[2].replace(/'/g, '') + ' 방면') + ' ' : '') + '직진입니다';
    }
    if (g.t !== 121) return markGuide(guideSentence(g));
    const p = tollParts(g), f = fareText(p.fare), tg = /톨게이트$/.test(p.name);
    return (tg ? NM(p.name.replace(/톨게이트$/, '')) + '톨게이트' : NM(p.name)) + (f ? ', ' + (f === '무료' ? '통행료 무료' : '통행료 ' + f) : '') + '. 하이패스 차로를 이용하세요';
  }
  function announceTurn(g, dg) {
    const said = nav.said[g.i] || (nav.said[g.i] = {});
    const fast = state.speedKmh > 60;
    const toll = g.t === 121;
    const text = turnSpeech(g);
    if (toll && dg <= 2050 && dg > 1500 && !said.k2) {
      said.k2 = true;
      say('2킬로미터 앞, ' + text, 1);
    } else if (fast && dg <= 1100 && dg > 700 && !said.k1) {
      said.k1 = true;
      say('1킬로미터 앞, ' + text, 1);
    } else if (dg <= 320 && dg > (fast ? 160 : 90) && !said.m300) {
      said.m300 = true;
      say(spokenDist(Math.round(dg / 100) * 100 || 100) + ' 앞, ' + text + soonSpeech(g), 1);
    } else if (dg <= (fast ? 160 : 90) && !said.now) {
      said.now = true; said.m300 = true;
      if (!toll) say(text + soonSpeech(g), 1, true); // 톨게이트는 바로 앞에서 다시 말하지 않는다
    }
  }
  // v246: 이번 안내 뒤 300m 안에 이어지는 회전을 음성에 붙인다 — ', 이어서 30미터 앞 왼쪽 방향' (10m 단위, 둘째까지)
  function soonSpeech(g) {
    const ch = g && g.t !== 121 ? soonChain(g) : [];
    return ch.map((x, k) => (k ? ', 다시 ' : ', 이어서 ') + spokenDist(Math.max(10, Math.round(x.gap / 10) * 10)) + ' 앞 ' + x.act).join('');
  }
  // 하이패스(톨게이트) 카드: 경로 위 다음 톨게이트가 2km 안이면 이름·남은 거리·통행료를 보여 준다
  // ---------- 분기점 그림 (2026-11-14 요청: 다른 내비의 IC·분기점 확대 그림처럼) ----------
  // 실제 교차로 그림은 공개 데이터가 없어서, 네이버 안내 종류(왼쪽/오른쪽 방향, 고속도로·자동차전용도로 진입·진출)로
  // 단순한 갈림길 그림을 그린다: 가야 할 쪽 도로를 파랗게 + 흰 화살표, 위에 방면 이름, 밑에 안내 지점 이름과 남은 거리.
  // 차로 수는 모르므로 그리지 않는다. 길안내 패널 밑 서랍 맨 위에, 안내 지점 800m 앞부터
  const JUNC_FORK = new Set([4, 5, 41, 42, 54]);                                  // 갈림길: 두 갈래
  const JUNC_RAMP = new Set([57, 58, 59, 60, 66, 67, 68, 69, 76, 77, 79, 80]);   // 진입·진출로: 본선 옆으로 빠짐
  const JUNC_ENTRY = new Set([57, 59, 66, 68, 76, 77]);               // 진입로: 본선으로 합류 (2026-11-15: 진출 그림이 나오던 것)
  // 고가·지하차도·옆길 (2026-11-15 '안내 표기가 어려우면 밑에처럼 이미지로')
  const JUNC_ROAD = { 62: 'over', 71: 'over', 64: 'under', 73: 'under', 63: 'oside', 72: 'oside', 65: 'side', 74: 'side' };   // v110: 55·56(직진)은 빼다
  // v248 (2026-11-25 운전자, 판교IC 네이버 712m 그림 없음 · 329m 그림 있음, 신갈JC 571m 있음 — '안내도 비중을 좀 맞춰줘, 너무 일찍 알려주면 헷갈리는
  //   경우도 있으니까'): 분기점 그림은 600m 앞부터 (예전 800m)
  const JUNC_SHOW = 600;
  const juncState = { g: null, key: '', fork: null, cl: null };   // v197 fork·cl: 장면에 그린 분기 단면·색깔 유도선 (차로 칸·유도선 줄은 그때 숨김)
  function juncInfo(g) {
    if (!g) return null;
    const s = String(g.s || '');
    if (!JUNC_FORK.has(g.t) && !JUNC_RAMP.has(g.t) && !JUNC_ROAD[g.t]) {
      // v311 (운전자 '탄천 IC 타는 곳 네이버지도 그림 적용' — 네이버 탄천IC '직진' 243m): 네이버가 직진 안내에도 그림을 띄우는 곳(JX_SPOT gp)은 본선 그대로 그림
      const r = jxSpotGuideRow(g);
      if (!r || !jxHas2(r.br[0].pic)) return null;
      const m0 = s.match(/^(.*?)에서\s/), q0 = s.match(/'([^']+)'/);
      return { kind: 'main', left: false, place: m0 ? m0[1] : '', label: dirNames(q0 ? q0[1] : '').join(' · '), names: dirNames(q0 ? q0[1] : ''), hwy: !!r.hwy, gp: true };
    }
    // v141: 좌우는 안내 아이콘과 같은 값 (turnKind0 → kindSide). 방향 없는 전방 분기(54 → 'jc')는 그림 없음
    const side = kindSide(turnKind0(g));
    if (!side) return null;
    const left = side === 'l';
    const m = s.match(/^(.*?)에서\s/);
    const q = s.match(/'([^']+)'/);
    const label = dirNames(q ? q[1] : '').join(' · ');   // 패널 문장과 같은 규칙 (dirNames)
    // 진입(57·59·66·68·76·77)도 '그쪽으로 비켜 나가는' 진출 그림: 안내 지점에서는 연결로로 갈라져 들어가므로 (v110, 합류 그림은 뺌)
    // v133: 본선을 그대로 가는 갈림길(mainKeep)은 '본선 직진 + 옆으로 갈라지는 연결로' 그림 (left = 본선이 연결로의 왼쪽)
    // v333 (운전자 '다음 10곳' — 청담대교북단 · 성산대교북단 · 홍은방면 고가차도 진입): 네이버 화면대로 그린 그림(JX_SPOT gp)이 있는 고가·지하차도 안내는
    //   옛 파란 고가 그림 대신 그 그림 (갈림 그림처럼 판 · 차로 글자까지)
    // v339: 이름 없는 일반도로 갈림('~ 방면으로 오른쪽 방향' — 지점 이름도 고속도로도 아님)도 네이버 화면대로 그린 그림(JX_SPOT gp)이 있으면 띄운다
    //   (행주대교 북단 '고양(일산), 행주산성' · 정릉 '내부순환도로' · 성산 '일산' 두 곳 — 줄은 있는데 juncWanted 가 일반 갈림이라고 껐다)
    const road = JUNC_ROAD[g.t], rr = jxSpotGuideRow(g), gpAny = !!(rr && jxHas2(rr.br[0].pic)), gp = !!road && gpAny;
    const kind = mainKeep(g) ? 'main' : gp ? 'fork' : road || (JUNC_RAMP.has(g.t) ? 'ramp' : 'fork');
    return { kind, left, place: m ? m[1] : '', label, names: dirNames(q ? q[1] : ''), gp: gpAny,
      hwy: /고속|분기점|IC\b|JC\b|IC에서|JC에서/i.test(s) || (g.t >= 57 && g.t <= 69 && !JUNC_ROAD[g.t]) };
  }
  // 앞을 내려다본 원근 그림 (2026-11-14 다시 그림: 다른 내비의 분기점 확대 그림처럼 하늘·지평선·멀어질수록 좁아지는 도로).
  // 땅 위 좌표(X 오른쪽 m, Z 앞쪽 m)로 길을 정하고 화면으로 투영한다. 왼쪽으로 갈 때는 X 만 뒤집는다(글자는 CSS 로 반대쪽에)
  const JV = { W: 320, H: 120, HZ: 30, Z0: 26, S: 15 };
  function jvP(X, Z) { const k = JV.Z0 / (Z + JV.Z0); return [JV.W / 2 + X * JV.S * k, JV.HZ + (JV.H - JV.HZ) * k]; }
  // 3차 베지어 중심선 (땅 좌표) → 점 목록
  function jvCurve(p, n) {
    const out = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n, u = 1 - t;
      out.push([u * u * u * p[0][0] + 3 * u * u * t * p[1][0] + 3 * u * t * t * p[2][0] + t * t * t * p[3][0],
        u * u * u * p[0][1] + 3 * u * u * t * p[1][1] + 3 * u * t * t * p[2][1] + t * t * t * p[3][1]]);
    }
    return out;
  }
  // 중심선의 길이 a..b(m) 부분만
  function jvSlice(c, a, b) {
    const s = [0];
    for (let i = 1; i < c.length; i++) s.push(s[i - 1] + Math.hypot(c[i][0] - c[i - 1][0], c[i][1] - c[i - 1][1]));
    const at = (t) => {
      let i = 0;
      while (i < c.length - 2 && s[i + 1] < t) i++;
      const r = Math.max(0, Math.min(1, (t - s[i]) / ((s[i + 1] - s[i]) || 1)));
      return [c[i][0] + (c[i + 1][0] - c[i][0]) * r, c[i][1] + (c[i + 1][1] - c[i][1]) * r];
    };
    const out = [at(a)];
    for (let i = 0; i < c.length; i++) if (s[i] > a && s[i] < b) out.push(c[i]);
    out.push(at(Math.min(b, s[s.length - 1])));
    return out;
  }
  // 중심선을 따라 폭 w (또는 w(i, n)) 인 띠, 중심에서 오른쪽으로 side 만큼 → 화면 다각형
  function jvRibbon(c, w, side) {
    const L = [], R = [], o = side || 0;
    for (let i = 0; i < c.length; i++) {
      const a = c[Math.max(0, i - 1)], b = c[Math.min(c.length - 1, i + 1)];
      let dx = b[0] - a[0], dz = b[1] - a[1];
      const n = Math.hypot(dx, dz) || 1;
      dx /= n; dz /= n;
      const hw = (typeof w === 'function' ? w(i, c.length) : w) / 2;
      L.push(jvP(c[i][0] + dz * (o - hw), c[i][1] - dx * (o - hw)));
      R.push(jvP(c[i][0] + dz * (o + hw), c[i][1] - dx * (o + hw)));
    }
    const f = (q) => q[0].toFixed(1) + ' ' + q[1].toFixed(1);
    return 'M' + L.map(f).join('L') + 'L' + R.reverse().map(f).join('L') + 'Z';
  }
  // 차선 점선: 중심선에서 오른쪽으로 off 만큼, 10m 마다 4m
  function jvDashes(c, off, from, to) {
    let d = '';
    for (let s = from; s < to; s += 10) d += jvRibbon(jvSlice(c, s, s + 4), 0.32, off);
    return d;
  }
  // 굵은 흰 화살표: 중심선을 따라 몸통 + 끝에 화살촉 (땅 위에 칠한 것처럼 원근)
  function jvArrow(c, end) {
    const head = end * 0.3; // 원근으로 먼 쪽이 작아지므로 화살촉을 길게
    return jvRibbon(jvSlice(c, 2, end - head + 1), 1.5) + jvRibbon(jvSlice(c, end - head, end), (i, n) => 4.6 * (1 - i / Math.max(1, n - 1)) + 0.05);
  }
  let jvN = 0;
  function juncSvg(j) {
    const sx = j.left ? -1 : 1;
    const mir = (c) => c.map((q) => [q[0] * sx, q[1]]);
    let roads, lanes, route, end;
    if (j.kind === 'fork') {
      // 갈림길: 12m 도로가 앞에서 두 갈래로. 가는 쪽을 파랗게
      const go = mir(jvCurve([[3, 0], [3, 40], [8, 80], [58, 250]], 48));
      const other = mir(jvCurve([[-3, 0], [-3, 40], [-8, 80], [-58, 250]], 48));
      roads = [[go, 6], [other, 6]];
      lanes = jvDashes(go, 0, 46, 240) + jvDashes(other, 0, 46, 240) + jvDashes(mir(jvCurve([[0, 0], [0, 14], [0, 28], [0, 42]], 8)), 0, 4, 40);
      route = go; end = 62;
    } else if (j.kind === 'main') {
      // v133 본선 직진: 본선은 곧게(파랗게 + 곧은 화살표), 연결로가 오른쪽(본선이 왼쪽이면 j.left)으로 갈라진다. 그림은 연결로가 오른쪽인 모양
      const flip = (c) => (j.left ? c : c.map((q) => [-q[0], q[1]]));
      const main = flip(jvCurve([[0, 0], [0, 200], [0, 450], [0, 700]], 70));
      const ramp = flip(jvCurve([[7.6, 0], [7.6, 38], [13, 70], [72, 210]], 48));
      roads = [[main, 11.4], [ramp, 4.6]];
      lanes = jvDashes(main, -1.9, 4, 700) + jvDashes(main, 1.9, 4, 700);
      route = main; end = 70;
    } else {
      // 진출로(·진입로): 본선은 곧게, 오른쪽 차로가 갈라져 나간다. 가는 길(연결로)을 파랗게
      const main = mir(jvCurve([[0, 0], [0, 200], [0, 450], [0, 700]], 70));
      const ramp = mir(jvCurve([[7.6, 0], [7.6, 38], [13, 70], [72, 210]], 48));
      roads = [[main, 11.4], [ramp, 4.6]];
      lanes = jvDashes(main, -1.9, 4, 700) + jvDashes(main, 1.9, 4, 700);
      route = ramp; end = 60;
    }
    const edge = roads.map(([c, w]) => '<path class="jc-edge" d="' + jvRibbon(c, w + 0.8) + '"/>').join('');
    const road = roads.map(([c, w]) => '<path class="jc-road" d="' + jvRibbon(c, w) + '"/>').join('');
    const band = '<path class="jc-hi" d="' + jvRibbon(jvSlice(route, 0, 400), 3.5) + '"/>';
    const arrow = '<path class="jc-arrow" d="' + jvArrow(route, end) + '"/>';
    const id = 'jc' + (++jvN); // 그림마다 그라데이션 id 를 따로 (숨은 그림의 id 를 잘못 가리키지 않게)
    return '<svg viewBox="0 0 ' + JV.W + ' ' + JV.H + '" class="jc jc-' + j.kind + '"><defs>' +
      '<linearGradient id="' + id + 's" x1="0" y1="0" x2="0" y2="1"><stop class="jc-s1" offset="0"/><stop class="jc-s2" offset="1"/></linearGradient>' +
      '<linearGradient id="' + id + 'g" x1="0" y1="0" x2="0" y2="1"><stop class="jc-g1" offset="0"/><stop class="jc-g2" offset="1"/></linearGradient></defs>' +
      '<rect width="' + JV.W + '" height="' + (JV.HZ + 1) + '" fill="url(#' + id + 's)"/>' +
      '<rect y="' + JV.HZ + '" width="' + JV.W + '" height="' + (JV.H - JV.HZ) + '" fill="url(#' + id + 'g)"/>' +
      edge + road + '<path class="jc-lane" d="' + lanes + '"/>' + band + arrow + '</svg>';
  }
  // ---------- 분기점 그림 위 방면 표지판 (v115, 2026-11-15 요청: 카카오·T맵처럼 '이런 식의 안내') ----------
  // (길 위에 방면 글씨를 원근으로 칠하는 것도 해 봤지만, 서랍 그림이 290×110px 이라 글씨가 8px 남짓으로 읽히지 않아 뺐다)
  // 표지판: 고속도로는 초록, 일반 도로는 파랑. 흰 테두리, 가는 방향 화살표(↗/↖), 고속도로 이름이면 노선 번호 방패.
  // 노선 번호는 확실한 것만 (모르면 방패 없이 이름만). '중부내륙'·'제2경인'은 '중부'·'경인'보다 먼저
  const EXPWAY_NO = [[/^중부내륙/, 45], [/^(중부|통영대전)/, 35], [/^제2경인/, 110], [/^경인/, 120], [/^경부/, 1], [/^남해/, 10],
    [/^서해안/, 15], [/^호남/, 25], [/^당진영덕/, 30], [/^평택제천/, 40], [/^영동/, 50], [/^중앙/, 55], [/^서울양양/, 60], [/^동해/, 65],
    [/^(수도권1순환|수도권제1순환|외곽순환|서울외곽)/, 100], [/^인천국제공항/, 130], [/^용인서울/, 171], [/^(수도권2순환|수도권제2순환)/, 400]];
  // v366: 반대쪽 표지에 쓰는 길 이름 — 구간 이름 끝의 괄호('세종포천고속도로(안성-구리)')와 '고속도로'를 뗀다. 괄호째 쓰면 글이 옆 표지판을 덮었다 (서하남분기점 '판교, 안성')
  const roadBoardName = (r) => String(r || '').replace(/\s*\([^)]*\)\s*$/, '').replace(/고속도로$/, '');
  function expwayNo(name) {
    const n = String(name || '').replace(/\s+/g, '');
    if (!/고속|순환/.test(n)) return 0;
    const hit = EXPWAY_NO.find(([re]) => re.test(n));
    return hit ? hit[1] : 0;
  }
  const shieldSvg = (no) => '<svg viewBox="0 0 26 28" aria-hidden="true"><path d="M2 2h22v14c0 5.6-5.4 8.6-11 10.4C7.4 24.6 2 21.6 2 16z" fill="#1f4fa8" stroke="#fff" stroke-width="1.8"/>' +
    '<path d="M3 3h20v5.4H3z" fill="#d93a2f"/><text x="13" y="20.6" text-anchor="middle" font-size="' + (no >= 100 ? 9.6 : 11.5) + '" font-weight="800" fill="#fff" font-family="system-ui, sans-serif">' + no + '</text></svg>';
  // 표지판 화살표: 곧게 올라가다 오른쪽 위로 꺾임 (왼쪽은 CSS 로 좌우 뒤집기)
  const SIGN_ARROW = '<svg viewBox="0 0 24 30" aria-hidden="true"><path d="M8 28V15.5L16.5 7" fill="none" stroke="#fff" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>' +
    '<path d="M11.2 3.6 21.6 2.4 20.4 12.8z" fill="#fff" stroke="#fff" stroke-width="1.2" stroke-linejoin="round"/></svg>';
  // v133 본선 직진 표지: 곧게 위로 ('↑ 서울')
  const SIGN_ARROW_S = '<svg viewBox="0 0 24 30" aria-hidden="true"><path d="M12 28V10" fill="none" stroke="#fff" stroke-width="3.6" stroke-linecap="round"/>' +
    '<path d="M12 2.5 19 12H5z" fill="#fff" stroke="#fff" stroke-width="1.2" stroke-linejoin="round"/></svg>';
  // v297 차로 지정 표지 '↓' (거리뷰 신갈JC '50 원주 ↓ · 50 인천 ↓')
  const SIGN_ARROW_D = '<svg viewBox="0 0 24 30" aria-hidden="true"><path d="M12 2V20" fill="none" stroke="#fff" stroke-width="3.6" stroke-linecap="round"/>' +
    '<path d="M12 27.5 19 18H5z" fill="#fff" stroke="#fff" stroke-width="1.2" stroke-linejoin="round"/></svg>';
  // v318 (운전자 12/3 수원신갈IC '오산(동탄) ↙ · 수원 신갈 ↘' — 네이버 표지 화살표가 아래 대각선): 'dr' ↘ (왼쪽 판은 뒤집혀 ↙)
  const SIGN_ARROW_DR = '<svg viewBox="0 0 24 30" aria-hidden="true"><path d="M4 6 15.5 19.5" fill="none" stroke="#fff" stroke-width="3.6" stroke-linecap="round"/>' +
    '<path d="M21 26 9.6 23.4 18.6 15.4z" fill="#fff" stroke="#fff" stroke-width="1.2" stroke-linejoin="round"/></svg>';
  // v325 (운전자가 네이버 7번 신갈분기점 '⑤⓪ 인천 원주 ↗'을 동그라미): 'ur' ↗ 곧은 대각선 (왼쪽 판은 뒤집혀 ↖ — 네이버 1번 판교분기점 '일산 평촌 ↖')
  const SIGN_ARROW_UR = '<svg viewBox="0 0 24 30" aria-hidden="true"><path d="M4 24 15.5 10.5" fill="none" stroke="#fff" stroke-width="3.6" stroke-linecap="round"/>' +
    '<path d="M21 4 9.6 6.6 18.6 14.6z" fill="#fff" stroke="#fff" stroke-width="1.2" stroke-linejoin="round"/></svg>';
  // v328 (네이버 동산삼거리 '서울(구파발) →' · 수서IC '← 수서역'): 'h' 가로 → (왼쪽 판은 뒤집혀 ←)
  const SIGN_ARROW_H = '<svg viewBox="0 0 24 30" aria-hidden="true"><path d="M2 15H15" fill="none" stroke="#fff" stroke-width="3.6" stroke-linecap="round"/>' +
    '<path d="M22.5 15 13 8V22z" fill="#fff" stroke="#fff" stroke-width="1.2" stroke-linejoin="round"/></svg>';
  function juncSignHtml(names, straight, no, down, leadOnly) {
    // v306 (운전자가 네이버 판교IC 표지를 동그라미 — '57 분당 · 23 판교 · 수지', '대전 ① · 신갈분기점'): 곳마다 그림 표지 글자에
    //   '[57]분당' = 이름 앞 노란 노선 번호 칸, '대전#1' = 이름 뒤 고속도로 방패 (네이버 표지처럼 그 줄 안에)
    const SG_MARK = /^(?:\[(\d{1,3})\])?(.*?)(?:#(\d{1,3}))?$/;
    const SG_EN = /^(.+?)\/([A-Za-z][A-Za-z .]*)$/;   // v318: '이천/Icheon' = 아래 작은 영문 (네이버 일반도로 표지)
    const bare = (n) => String(n).replace(SG_MARK, '$2').replace(SG_EN, '$1');
    const one = names.map(bare).join('').length <= 5;   // 짧으면 한 줄('서울 대전'), 길면 한 줄에 하나씩 쌓는다 (v227: 7자 '대전 신갈분기점'이 한 줄에서 잘렸다)
    // v298 leadOnly: 방패는 글자 줄 왼쪽에 하나만 (네이버 판교분기점 '⑩⓪ 수도권제1순환 / 고속도로' — 이름에서 찾은 방패를 줄 안에 넣으면 첫 줄이 넘쳤다)
    const rows = names.map((n) => {
      const m = String(n).match(SG_MARK), me = m[2].match(SG_EN), nm = me ? me[1] : m[2], en = me ? me[2] : '', no = leadOnly ? 0 : expwayNo(nm);
      return '<span class="sg-row">' + (no ? '<i class="sg-shield">' + shieldSvg(no) + '</i>' : '') + (m[1] ? '<i class="sg-ln">' + esc(m[1]) + '</i>' : '') + '<b>' + esc(nm) + (en ? '<small class="sg-en">' + esc(en) + '</small>' : '') + '</b>' +
        (m[3] ? '<i class="sg-shield sg-after">' + shieldSvg(+m[3]) + '</i>' : '') + '</span>';
    });
    // v197: 방면 글자에 노선 방패가 없으면 그 길(경로가 들어가는 도로)의 노선 번호 방패를 앞에 (네이버 '[50] 원주 인천')
    const lead = no && (leadOnly || !names.some((n) => expwayNo(n))) ? '<i class="sg-shield sg-lead">' + shieldSvg(no) + '</i>' : '';
    const nm = rows.length ? '<span class="sg-names' + (one ? ' one' : '') + '">' + rows.join('') + '</span>' : '';
    const arw = down === 'x' ? '' : down === 'dr' ? SIGN_ARROW_DR : down === 'ur' ? SIGN_ARROW_UR : down === 'h' ? SIGN_ARROW_H : down ? SIGN_ARROW_D : straight ? SIGN_ARROW_S : SIGN_ARROW;
    // v325 (운전자가 네이버 7번 신갈분기점 표지 둘을 동그라미 — '① 서울 ↓↓↓' · '⑤⓪ 인천 원주 ↗'): 곳마다 그림 표지(leadOnly)는 방패·이름을 한 묶음(.sg-top)으로 —
    //   판이 좁으면 jxFit 이 묶음을 위에, 화살표를 아래 구석에 놓는다 (.sg-stack). ↓ 표지는 네이버처럼 화살표 셋 (쌓을 때만 보인다)
    //   v355 'd2': 화살표 둘 (네이버 서부간선지하도로 — 두 차로 위에 ↓ 하나씩)
    const dn = down === true ? 3 : down === 'd2' ? 2 : 1;
    if (leadOnly) return '<span class="sg-top">' + lead + nm + '</span><span class="sg-arrow' + (dn > 1 ? ' sg-d3' : '') + '">' + arw.repeat(dn) + '</span>';
    return lead + nm + '<span class="sg-arrow">' + arw + '</span>';
  }
  // ---------- v197 네이버식 분기점 장면 (2026-11-24 운전자가 네이버 경부 하행 신갈JC '571m 대전' 확대 그림을 보내며
  // '이런거 참고해주고 적용해줘', '우리 방식 대로 AI이미지 활용을 해서') ----------
  // 고속도로·도시고속도로 갈림(fork·ramp·main)은 길을 직접 그린다: AI 풍경(하늘·먼 산·풀밭, img/ai junc_bg_day·junc_bg_night, 지평선 35%) 위에
  // 원근 도로(차로 수·차선·갈래)를 얹고, 갈 차로를 하늘색으로 칠하고 차로마다 흰 노면 화살표(갈 차로는 진하게), 위에 문형 표지 틀과
  // 표지판 둘(경로 갈래·다른 갈래, 고속도로는 초록). 차로 수는 정밀도로지도 분기 단면(forks.json → forkLane)이 있으면 그대로,
  // 없으면 본선 3 + 연결로 1 (갈림길은 2 + 2). 노면 색깔 유도선이 바로 이 갈림이면 갈 차로에 그 색 선을 겹쳐 그린다 (네이버처럼).
  // 차로마다 방면 글자는 쓰지 않는다: 서랍 그림이 290×109px 이라 7px 남짓 — 달리는 중 화면은 글자보다 그림·색·숫자
  // (운전자 '글씨로 보여주는것보다 그림이 훨씬 조흥ㅁ', '난 안전네비게이션을 만들어서 이용자들 다치지않게 하는게 중요해')
  const NV = { W: 640, H: 240, HZ: 84, Z0: 18, LW: 3.6, ZS: 46 };
  const NV_KINDS = new Set(['fork', 'ramp', 'main']);
  // 차로 모양: { n, sd: 차로마다 갈래(-1 왼쪽 갈래, 0 본선, 1 오른쪽 갈래), go: 칠할 차로, rs: 경로 갈래, fork: 두 갈래가 다 휘는 갈림길 }
  function nvModel(j, fl) {
    if (fl && fl.lanes && fl.lanes.length >= 2) {
      const L = fl.lanes.map((m) => String(m).replace(/B/g, ''));
      const sd = L.map((m) => (m.indexOf('S') >= 0 || !/[LR]/.test(m) ? 0 : m.indexOf('R') >= 0 ? 1 : -1));
      // 출구가 같이 쓰는 차로(SR·SL)뿐이면 그 바깥 차로를 출구 갈래로
      if (!sd.includes(1)) { let k = -1; L.forEach((m, i) => { if (m.indexOf('R') >= 0) k = i; }); if (k > 0) sd[k] = 1; }
      if (!sd.includes(-1)) { const k = L.findIndex((m) => m.indexOf('L') >= 0); if (k >= 0 && k < L.length - 1) sd[k] = -1; }
      const mono = sd.every((s, i) => !i || s >= sd[i - 1]);   // 왼쪽 갈래 · 본선 · 오른쪽 갈래 순서여야 그린다
      const rs = fl.M === 'R' ? 1 : fl.M === 'L' ? -1 : 0;
      if (mono && sd.some((s) => s) && sd.includes(rs)) return { n: L.length, sd, go: fl.ok.slice(), rs, fork: j.kind === 'fork' && !sd.includes(0), bus: fl.lanes.map(isBusLane), data: true };
    }
    if (j.kind === 'fork') {
      const rs = j.left ? -1 : 1;
      return { n: 4, sd: [-1, -1, 1, 1], go: rs > 0 ? [2, 3] : [0, 1], rs, fork: true, bus: [] };
    }
    // ramp: 오른쪽(왼쪽) 연결로로 나감. main: 본선 그대로 (j.left = 본선이 연결로의 왼쪽 → 연결로는 오른쪽)
    const e = j.kind === 'main' ? (j.left ? 1 : -1) : (j.left ? -1 : 1);
    const sd = e > 0 ? [0, 0, 0, 1] : [-1, 0, 0, 0];
    const go = j.kind === 'main' ? sd.map((s, i) => (s ? -1 : i)).filter((i) => i >= 0) : [e > 0 ? 3 : 0];
    return { n: 4, sd, go, rs: j.kind === 'main' ? 0 : e, fork: false, bus: [] };
  }
  // 갈래 가운데선 (땅 좌표): 갈림 앞(ZS)까지 곧게, 그다음 갈래 쪽으로
  function nvCenter(x0, s, fork, other) {
    const Z = NV.ZS, out = [];
    for (let z = 0; z < Z; z += 3) out.push([x0, z]);
    let c;
    if (s && fork) c = [[x0, Z], [x0, Z + 40], [x0 + s * 2.5, Z + 90], [x0 + s * 52, Z + 260]];
    else if (s) c = [[x0, Z], [x0, Z + 34], [x0 + s * 3.5, Z + 70], [x0 + s * 80, Z + 205]];
    else if (fork) c = [[x0, Z], [x0, Z + 40], [x0 - other * 1.5, Z + 95], [x0 - other * 30, Z + 330]];
    else c = [[x0, Z], [x0, Z + 150], [x0, Z + 400], [x0, Z + 700]];
    return out.concat(jvCurve(c, 56));
  }
  function nvScene(j, fl, clc) {
    const M = nvModel(j, fl), n = M.n, LW = NV.LW;
    const fz = Math.min(38, 560 / (n * LW + 1.4)), F = fz * NV.Z0;   // 가까운 쪽 도로가 그림 폭의 85% 남짓
    const P = (X, Z) => { const k = NV.Z0 / (Z + NV.Z0); return [NV.W / 2 + X * F / (Z + NV.Z0), NV.HZ + (NV.H - NV.HZ) * k]; };
    const f1 = (q) => q[0].toFixed(1) + ' ' + q[1].toFixed(1);
    const rib = (c, w, off) => {
      const A = [], B = [], o = off || 0;
      for (let i = 0; i < c.length; i++) {
        const a = c[Math.max(0, i - 1)], b = c[Math.min(c.length - 1, i + 1)];
        let dx = b[0] - a[0], dz = b[1] - a[1];
        const m = Math.hypot(dx, dz) || 1; dx /= m; dz /= m;
        A.push(P(c[i][0] + dz * (o - w / 2), c[i][1] - dx * (o - w / 2)));
        B.push(P(c[i][0] + dz * (o + w / 2), c[i][1] - dx * (o + w / 2)));
      }
      return 'M' + A.map(f1).join('L') + 'L' + B.reverse().map(f1).join('L') + 'Z';
    };
    const poly = (pts) => 'M' + pts.map((q) => f1(P(q[0], q[1]))).join('L') + 'Z';
    const dash = (c, off, a, b) => { let d = ''; for (let s = a; s < b; s += 12) d += rib(jvSlice(c, s, Math.min(b, s + 5)), 0.2, off); return d; };
    const X = (i) => (i - (n - 1) / 2) * LW;
    // 갈래: 이웃한 차로들
    const groups = [];
    M.sd.forEach((s, i) => { const g = groups[groups.length - 1]; if (g && g.s === s) g.idx.push(i); else groups.push({ s, idx: [i] }); });
    const others = groups.filter((g) => g.s).map((g) => g.s);
    groups.forEach((g) => {
      g.x0 = (X(g.idx[0]) + X(g.idx[g.idx.length - 1])) / 2; g.w = g.idx.length * LW;
      g.c = nvCenter(g.x0, g.s, M.fork || (!g.s && j.kind === 'fork'), others[0] || 1);
    });
    let asph = '', edge = '', lines = '', paint = '', arrows = '', bus = '';
    const go = new Set(M.go), ZL = NV.ZS - 22;   // 갈림 앞 22m 는 실선 (차로 바꾸지 않기)
    groups.forEach((g, k) => {
      asph += rib(g.c, g.w + 0.9);
      const left = k > 0, right = k < groups.length - 1;
      edge += rib(jvSlice(g.c, left ? ZL : 0, 9999), 0.3, -g.w / 2) + rib(jvSlice(g.c, right ? ZL : 0, 9999), 0.3, g.w / 2);
      if (left) lines += dash(g.c, -g.w / 2, 2, ZL);
      // 버스전용차로 옆 차선은 파랑 (네이버처럼)
      for (let q = 1; q < g.idx.length; q++) {
        if (M.bus[g.idx[q - 1]] || M.bus[g.idx[q]]) bus += rib(jvSlice(g.c, 0, 9999), 0.3, -g.w / 2 + q * LW);
        else lines += dash(g.c, -g.w / 2 + q * LW, 2, 420);
      }
      g.idx.forEach((i) => {
        if (!go.has(i)) return;
        // 경로 갈래의 차로는 끝까지, 다른 갈래로 이어지는 차로(같이 쓰는 차로)는 갈림 앞까지만 칠한다
        paint += rib(g.s === M.rs ? g.c : jvSlice(g.c, 0, NV.ZS), LW - 0.45, X(i) - g.x0);
      });
      // 노면 화살표: 네이버처럼 모든 차로에 곧은 흰 ↑ (버스 칸 빼고). 갈림 앞은 차로가 곧으니 갈래 차로도 곧게
      // (v197 운전자 '이거 그대로 쓰는건 아니지?' — 갈래 쪽으로 꺾은 화살표는 원근에 눌려 'ㄱ'자로 누워 보였다)
      g.idx.forEach((i) => { if (!M.bus[i]) arrows += nvArrow(poly, X(i)); });
    });
    // 이 갈림의 색깔 유도선을 알면 갈 차로를 그 색으로 칠한다 (네이버 판교분기점 '구리 성남' 분홍 차로.
    // 운전자 '파란색보다는 만약 유도선이라고 한다면 저렇게 표현해도 좋아')
    const clPaint = clc && CL_COLORS[clc] ? CL_COLORS[clc].paint : '';
    const id = 'nv' + (++jvN);
    const kind = j.kind === 'main' ? 'main' : j.kind === 'fork' ? 'fork' : 'ramp';
    return { M, groups, svg: '<svg viewBox="0 0 ' + NV.W + ' ' + NV.H + '" class="nv jc-' + kind + (M.data ? ' nv-data' : '') + '" data-lanes="' + n + '" data-go="' + M.go.map((i) => i + 1).join(',') + '" aria-hidden="true"><defs>' +
      '<linearGradient id="' + id + 's" x1="0" y1="0" x2="0" y2="1"><stop class="nv-s1" offset="0"/><stop class="nv-s2" offset="1"/></linearGradient>' +
      '<linearGradient id="' + id + 'g" x1="0" y1="0" x2="0" y2="1"><stop class="nv-g1" offset="0"/><stop class="nv-g2" offset="1"/></linearGradient>' +
      '<linearGradient id="' + id + 'a" gradientUnits="userSpaceOnUse" x1="0" y1="' + NV.HZ + '" x2="0" y2="' + NV.H + '"><stop class="nv-a1" offset="0"/><stop class="nv-a2" offset="1"/></linearGradient></defs>' +
      '<g class="nv-sky"><rect width="' + NV.W + '" height="' + (NV.HZ + 1) + '" fill="url(#' + id + 's)"/><rect y="' + NV.HZ + '" width="' + NV.W + '" height="' + (NV.H - NV.HZ) + '" fill="url(#' + id + 'g)"/></g>' +
      '<path class="nv-asph" fill="url(#' + id + 'a)" d="' + asph + '"/>' +
      '<path class="nv-go' + (clPaint ? ' nv-cl" style="fill:' + clPaint : '') + '" d="' + paint + '"/>' +
      '<path class="nv-ln" d="' + lines + edge + '"/>' + (bus ? '<path class="nv-bus" d="' + bus + '"/>' : '') + '<path class="nv-ar" d="' + arrows + '"/>' +
      '<g class="nv-gan"><path d="M18 4h7v' + (NV.HZ + 24) + 'h-7zM615 4h7v' + (NV.HZ + 24) + 'h-7z"/><rect class="nv-beam" x="14" y="5" width="612" height="8" rx="1.5"/></g></svg>' };
  }
  // 차로 가운데 x 의 곧은 노면 화살표 (땅 좌표 → poly 로 투영). 네이버처럼 가는 줄기 + 작은 촉
  function nvArrow(poly, x) {
    const z0 = 5, z1 = 13.5, hw = 0.18, hh = 0.58, hl = 4.2;
    return poly([[x - hw, z0], [x - hw, z1], [x - hh, z1], [x, z1 + hl], [x + hh, z1], [x + hw, z1], [x + hw, z0]]);
  }
  // ★ 고정 규칙 (v245, 운전자 2026-11-25 — 처음은 2026-11-15 v108·v109):
  //   '이거 너무 헷갈리게 되어 있고 이런 식으로 보여 주는 거 아니야. 내가 만든 AI 그림으로만 밑에다 보여 주는 거지. 저렇게 보여 주면 안 돼',
  //   '저기다 그림을 크게 보여 준 게 아니라 저번에도 말했던 거 같은데'.
  //   갈림·나들목·교차로 그림은 운전자가 고른 AI 그림(img/ai junc_<종류>_day·night)만, 아래 서랍 분기점 칸에. 그 종류 그림이 없으면 아무것도 없다.
  //   코드가 그린 그림은 쓰지 않는다: v197 원근 장면(nvScene), v227~v243 내려다본 그림(planScene), 예전 원근 그림(juncSvg),
  //   v207 안내 카드 맨 위 유도선 갈림 그림(splitPic). 네이버에 그림이 있다는 것만으로 다시 켜지 말 것 — 필요하면 운전자에게 AI 그림으로 묻는다
  const JUNC_DRAWN = false;
  // ---------- 네이버식 분기점 그림 jx (2026-11-25 운전자가 네이버 성남IC 확대 그림을 보내며 '이런거 말고 그냥 네이버지도처럼 만들어
  //   달라니까, 자바스크립트로 그리지 말고 AI로 ㅠㅠ 헷갈리고 사고 날 것 같아 저렇게 그리면 방향 잘못 틀어서') ----------
  // 그림은 AI 그림뿐(img/ai/jx_<모양>_day·night, tools/jx_scene.py 밑그림 → gen_icons_atlas.py --icons jx). 모양 4가지는 오른쪽으로
  // 가는 그림이고 왼쪽이면 좌우로 뒤집는다. 초록 차로 = 갈 길(빌드 때 초록이 경로 차로에만 있는지 검사해 틀린 그림은 고를 수 없다).
  // 앱은 그림 속 빈 표지판 두 장 자리에 글자 표지(경로 갈래 방면 · 다른 갈래)를, 차로 아래쪽에 방면 글자(네이버 '판교')를 얹는다
  const JX_BOARD = { l: [0.12, 0.10, 0.49, 0.34], r: [0.51, 0.10, 0.88, 0.34] };   // tools/jx_scene.py BOARD_L·BOARD_R
  const JX_TEXT = { exit: [[0.586, 0.939], [0.241, 0.939]], exit2: [[0.673, 0.939], [0.327, 0.939]],   // [경로 갈래, 다른 갈래] text_anchor()
    exit4: [[0.759, 0.939], [0.414, 0.939]], stay: [[0.241, 0.939], [0.586, 0.939]], fork: [[0.673, 0.939], [0.327, 0.939]],
    exit42: [[0.845, 0.939], [0.327, 0.939]] };
  // v249 차로마다 방면 글자 자리 (그림 비율 x, y, 경로 차로 1) — tools/jx_scene.py lane_anchors() (네이버 '일산 일산 일산 일산 | 성남')
  const JX_LANES = {
    exit: [[0.069, 0.939, 0], [0.241, 0.939, 0], [0.414, 0.939, 0], [0.586, 0.939, 1]],
    exit2: [[0.241, 0.939, 0], [0.414, 0.939, 0], [0.586, 0.939, 1], [0.759, 0.939, 1]],
    exit4: [[0.069, 0.939, 0], [0.241, 0.939, 0], [0.414, 0.939, 0], [0.586, 0.939, 0], [0.759, 0.939, 1]],
    stay: [[0.069, 0.939, 1], [0.241, 0.939, 1], [0.414, 0.939, 1], [0.586, 0.939, 0]],
    fork: [[0.241, 0.939, 0], [0.414, 0.939, 0], [0.586, 0.939, 1], [0.759, 0.939, 1]],
    // v255 4+2 (네이버 하남분기점·서하남IC·판교IC: 본선 4 + 출구 2). 그림은 운전자가 만들면 — 없으면 jxByLanes 가 가까운 모양으로
    exit42: [[0.069, 0.939, 0], [0.241, 0.939, 0], [0.414, 0.939, 0], [0.586, 0.939, 0], [0.759, 0.939, 1], [0.931, 0.939, 1]],
  };
  const JX_GO_R = { exit: true, exit2: true, exit4: true, exit42: true, fork: true, stay: false };   // 뒤집기 전 그림에서 경로 갈래가 오른쪽인가
  const jxHas = (s) => !!(ICON_PICKS['jx_' + s + '_day'] && ICON_PICKS['jx_' + s + '_night']);
  // ---------- v256 네이버식 분기점 그림 2판 jx2 (부모 세션 점검표 — 운전자가 네이버 성남IC 그림과 우리 그림을 보내며 '봐바 이거 안돼,
  //   그대로 쓰는 건 아니지만 비슷하게 좀 만들어 줘'): 키 큰 그림(정사각형 AI 그림의 아래 3/4 = 4:3, 안내 카드 폭에 꽉 차게), 실제 차로 수
  //   (곧게 가는 차로 + 나가는 차로, 정밀도로지도 단면 → OSM lanes), 차로마다 큰 방면 글자, 표지판 위 나들목 번호 띠 ----------
  // 모양(tools/jx_scene2.py): x31·x41·x22·x42·x43 = 본선 T + 출구 E (경로 = 출구), s31·s41 = 본선(경로) + 출구 1, f22 = 2 + 2 갈림길
  //   v258 (운전자 '오른쪽이 이런 식으로 나오는데 우린 왜 오른쪽으로 빠지도록 나와 있어'): 앞쪽은 모든 차로가 곧게, 고어는 지평선 가까이.
  //   x41s·x42s = 오른쪽에 이미 갈라진 다른 연결로가 보이는 그림 (v259: 이 갈림 앞 450m 안에 같은 쪽으로 먼저 갈라진 출구가 있을 때 — 네이버 성남IC 2A.
  //   연결로가 고어 뒤에서 다시 갈리는 곳은 330m 에서 보이지 않으므로 넣지 않는다)
  // 표: [x, 보이는 띠 y, 경로 차로, 차로 폭(그림 폭 비율), 기울기°] — tools/jx_scene2.py lane_anchors()
  const JX2_LANES = {
    x31: [[0.234, 0.879, 0, 0.177, -37.6], [0.411, 0.879, 0, 0.177, -14.4], [0.589, 0.879, 0, 0.177, 14.4], [0.766, 0.879, 1, 0.177, 37.6]],
    x41: [[0.146, 0.879, 0, 0.177, -45.8], [0.323, 0.879, 0, 0.177, -27.2], [0.5, 0.879, 0, 0.177, 0], [0.677, 0.879, 0, 0.177, 27.2], [0.854, 0.879, 1, 0.177, 45.8]],
    x41s: [[0.146, 0.879, 0, 0.177, -45.8], [0.323, 0.879, 0, 0.177, -27.2], [0.5, 0.879, 0, 0.177, 0], [0.677, 0.879, 0, 0.177, 27.2], [0.854, 0.879, 1, 0.177, 45.8]],
    x22: [[0.234, 0.879, 0, 0.177, -37.6], [0.411, 0.879, 0, 0.177, -14.4], [0.589, 0.879, 1, 0.177, 14.4], [0.766, 0.879, 1, 0.177, 37.6]],
    x42: [[0.088, 0.847, 0, 0.165, -52.1], [0.253, 0.847, 0, 0.165, -37.6], [0.418, 0.847, 0, 0.165, -14.4], [0.582, 0.847, 0, 0.165, 14.4],
      [0.747, 0.847, 1, 0.165, 37.6], [0.912, 0.847, 1, 0.165, 52.1]],
    x42s: [[0.088, 0.847, 0, 0.165, -52.1], [0.253, 0.847, 0, 0.165, -37.6], [0.418, 0.847, 0, 0.165, -14.4], [0.582, 0.847, 0, 0.165, 14.4],
      [0.747, 0.847, 1, 0.165, 37.6], [0.912, 0.847, 1, 0.165, 52.1]],
    x43: [[0.057, 0.803, 0, 0.148, -57.1], [0.205, 0.803, 0, 0.148, -45.8], [0.352, 0.803, 0, 0.148, -27.2], [0.5, 0.803, 0, 0.148, 0],
      [0.648, 0.803, 1, 0.148, 27.2], [0.795, 0.803, 1, 0.148, 45.8], [0.943, 0.803, 1, 0.148, 57.1]],
    s31: [[0.234, 0.879, 1, 0.177, -37.6], [0.411, 0.879, 1, 0.177, -14.4], [0.589, 0.879, 1, 0.177, 14.4], [0.766, 0.879, 0, 0.177, 37.6]],
    s41: [[0.146, 0.879, 1, 0.177, -45.8], [0.323, 0.879, 1, 0.177, -27.2], [0.5, 0.879, 1, 0.177, 0], [0.677, 0.879, 1, 0.177, 27.2], [0.854, 0.879, 0, 0.177, 45.8]],
    f22: [[0.234, 0.879, 0, 0.177, -37.6], [0.411, 0.879, 0, 0.177, -14.4], [0.589, 0.879, 1, 0.177, 14.4], [0.766, 0.879, 1, 0.177, 37.6]],
    f22k: [[0.234, 0.879, 1, 0.177, -37.6], [0.411, 0.879, 1, 0.177, -14.4], [0.589, 0.879, 0, 0.177, 14.4], [0.766, 0.879, 0, 0.177, 37.6]],
    x41c: [[0.146, 0.879, 0, 0.177, -45.8], [0.323, 0.879, 0, 0.177, -27.2], [0.5, 0.879, 0, 0.177, 0], [0.677, 0.879, 0, 0.177, 27.2], [0.854, 0.879, 1, 0.177, 45.8]],
    // v297 x42c (운전자 거리뷰 신갈JC 원주 '출구 두 차로로'): 본선 4 + 출구 2(원주 · 인천), 고어 뒤 다시 갈림 — tools/jx_scene2.py lane_anchors('x42c')
    x42c: [[0.088, 0.847, 0, 0.165, -52.1], [0.253, 0.847, 0, 0.165, -37.6], [0.418, 0.847, 0, 0.165, -14.4], [0.582, 0.847, 0, 0.165, 14.4],
      [0.747, 0.847, 1, 0.165, 37.6], [0.912, 0.847, 1, 0.165, 52.1]],
  };
  // v297 x42c 표지판 세 장 (본선 위 · 출구 차로마다) — tools/jx_scene2.py boards_vis('x42c')
  const JX2_BOARD3 = { l: [0.05, 0.113, 0.47, 0.353], r1: [0.505, 0.113, 0.725, 0.353], r2: [0.745, 0.113, 0.965, 0.353] };
  // v298 곳마다 그림 jxs_<junc_dest id> (tools/jx_scene2.py SPOTS · lane_anchors): 차로 자리는 같은 차로 수 모양 그림과 같다
  JX2_LANES.jxs_1020 = [[0.06, 0.86, 0, 0.13, -45], [0.19, 0.86, 0, 0.13, -35], [0.32, 0.86, 0, 0.13, -22], [0.455, 0.86, 0, 0.13, -5], [0.61, 0.89, 1, 0.13, 5], [0.745, 0.89, 1, 0.13, 10], [0.89, 0.89, 1, 0.13, 15]];   // v322 네이버 화면을 따라 칠한 밑그림 (tools/jx_trace.py — 네이버 글자 자리)
  // v315 (운전자 12/2 '카메라 구도를 오른쪽으로 당겨서 원주가 보이게'): 1060 은 카메라를 오른쪽으로 3m — 맨 왼쪽 서울 차로는 그림 밖 (차로 여섯)
  JX2_LANES.jxs_1060 = [[0.156, 0.804, 0, 0.161, -36], [0.328, 0.804, 0, 0.161, -18], [0.49, 0.804, 0, 0.161, 2], [0.661, 0.804, 1, 0.151, 4], [0.797, 0.804, 1, 0.141, 14], [0.938, 0.804, 1, 0.135, 24]];   // v320 네이버 화면을 그대로 따라 칠한 밑그림 (tools/jx_trace.py — 네이버 글자 자리)
  JX2_LANES.jxs_1020k = [[0.06, 0.86, 1, 0.13, -45], [0.19, 0.86, 1, 0.13, -35], [0.32, 0.86, 1, 0.13, -22], [0.455, 0.86, 1, 0.13, -5], [0.61, 0.89, 0, 0.13, 5], [0.745, 0.89, 0, 0.13, 10], [0.89, 0.89, 0, 0.13, 15]];   // v322 네이버 화면을 따라 칠한 밑그림 (tools/jx_trace.py — 네이버 글자 자리)
  JX2_LANES.jxs_303 = [[0.26, 0.87, 0, 0.11, -20], [0.375, 0.87, 0, 0.11, -8], [0.485, 0.87, 0, 0.11, 3], [0.585, 0.87, 0, 0.1, 12], [0.72, 0.89, 1, 0.13, 20], [0.865, 0.89, 1, 0.13, 30]];   // v322 네이버 화면을 따라 칠한 밑그림 (tools/jx_trace.py — 네이버 글자 자리)
  JX2_LANES.jxs_839 = [[0.083, 0.887, 0, 0.146, -35], [0.229, 0.887, 0, 0.146, -25], [0.37, 0.887, 0, 0.146, -12], [0.521, 0.887, 0, 0.146, 0], [0.724, 0.887, 1, 0.146, 15], [0.875, 0.887, 1, 0.146, 25]];   // v320 네이버 화면을 그대로 따라 칠한 밑그림 (tools/jx_trace.py — 네이버 글자 자리)
  // v306 판교IC 남행 1021 (왼쪽 3 분당·판교·수지 + 오른쪽 2 경로) — tools/jx_scene2.py lane_anchors('jxs_1021')
  JX2_LANES.jxs_1021 = [[0.18, 0.91, 0, 0.16, -25], [0.36, 0.91, 0, 0.16, -10], [0.525, 0.91, 0, 0.15, 5], [0.705, 0.92, 1, 0.15, 20], [0.875, 0.92, 1, 0.15, 30]];   // v322 네이버 화면을 따라 칠한 밑그림 (tools/jx_trace.py — 네이버 글자 자리)
  // v311 탄천IC (tools/jx_scene2.py lane_anchors('jxs_tc1' · 'jxs_tc2'))
  JX2_LANES.jxs_tc1 = [[0.125, 0.887, 0, 0.177, -30], [0.302, 0.887, 0, 0.177, -15], [0.578, 0.887, 1, 0.146, 8], [0.776, 0.887, 0, 0.167, 22]];   // v320 네이버 화면을 그대로 따라 칠한 밑그림 (tools/jx_trace.py — 네이버 글자 자리)
  JX2_LANES.jxs_tc2 = [[0.333, 0.897, 0, 0.156, -10], [0.5, 0.897, 0, 0.156, 0], [0.698, 0.897, 1, 0.188, 15]];   // v320 네이버 화면을 그대로 따라 칠한 밑그림 (tools/jx_trace.py — 네이버 글자 자리)
  // v315 여수사거리 (tools/jx_scene2.py lane_anchors('jxs_ys1'))
  JX2_LANES.jxs_ys1 = [[0.135, 0.92, 0, 0.31, -35], [0.43, 0.92, 0, 0.287, -14], [0.725, 0.92, 1, 0.29, 15]];   // v320 네이버 화면을 그대로 따라 칠한 밑그림 (tools/jx_trace.py — 네이버 글자 자리)
  // v312 출퇴근 길 (tools/jx_scene2.py lane_anchors)
  JX2_LANES.jxs_s151 = [[0.125, 0.959, 0, 0.188, -30], [0.333, 0.959, 0, 0.188, -12], [0.542, 0.959, 0, 0.177, 3], [0.708, 0.959, 1, 0.167, 18], [0.896, 0.959, 1, 0.167, 30]];   // v320 네이버 화면을 그대로 따라 칠한 밑그림 (tools/jx_trace.py — 네이버 글자 자리)
  JX2_LANES.jxs_s159 = [[0.175, 0.91, 0, 0.15, -25], [0.4, 0.91, 1, 0.17, -5], [0.63, 0.91, 1, 0.17, 10], [0.87, 0.91, 1, 0.17, 25], [1.05, 0.91, 1, 0.17, 35]];   // v322 네이버 화면을 따라 칠한 밑그림 (tools/jx_trace.py — 네이버 글자 자리)
  // v327 (운전자 '자주 가는 곳부터'): 예전 파란 그림이 뜨던 곳 — 네이버 −299 m 화면을 따라 칠한 밑그림 (tools/jx_trace.py lane_anchors)
  JX2_LANES.jxs_sh1 = [[0.145, 0.89, 1, 0.18, -30], [0.39, 0.89, 1, 0.16, -8], [0.7, 0.89, 0, 0.16, 10], [0.91, 0.89, 0, 0.16, 25]];
  JX2_LANES.jxs_sg1 = [[0.06, 0.89, 0, 0.12, -40], [0.25, 0.89, 1, 0.14, -25], [0.43, 0.89, 1, 0.14, -10], [0.61, 0.89, 1, 0.13, 3], [0.81, 0.89, 0, 0.13, 15]];
  JX2_LANES.jxs_sp1 = [[0.1, 0.9, 0, 0.16, -30], [0.265, 0.9, 0, 0.16, -18], [0.405, 0.9, 0, 0.14, -6], [0.555, 0.9, 0, 0.14, 6], [0.75, 0.88, 0, 0.1, 15], [0.89, 0.88, 1, 0.12, 28]];
  // v328 (운전자 '이어서' — 자주 가는 곳 다음 묶음): 네이버 화면을 따라 칠한 밑그림의 차로 글자 자리 (jx_trace.lane_anchors)
  JX2_LANES.jxs_ds1 = [[0.285, 0.88, 0, 0.13, -15], [0.475, 0.91, 0, 0.13, 0], [0.66, 0.91, 1, 0.13, 0], [0.86, 0.91, 1, 0.14, 5]];
  JX2_LANES.jxs_gd1 = [[0.27, 0.74, 1, 0.15, -12], [0.47, 0.74, 0, 0.15, 0], [0.76, 0.78, 0, 0.17, 20]];
  JX2_LANES.jxs_ss1 = [[0.16, 0.87, 0, 0.14, -15], [0.37, 0.87, 0, 0.14, -5], [0.57, 0.87, 0, 0.14, 5], [0.81, 0.89, 1, 0.14, 32]];
  JX2_LANES.jxs_ss2 = [[0.3, 0.88, 1, 0.26, 0], [0.69, 0.88, 0, 0.26, 0]];
  JX2_LANES.jxs_sj1 = [[0.095, 0.75, 0, 0.12, -25], [0.25, 0.77, 1, 0.12, -8], [0.41, 0.77, 1, 0.12, 0], [0.57, 0.81, 0, 0.12, 0], [0.73, 0.81, 0, 0.12, 5], [0.92, 0.78, 0, 0.12, 25]];
  JX2_LANES.jxs_ys2 = [[0.28, 0.89, 0, 0.24, -5], [0.66, 0.89, 1, 0.22, 10]];
  // v330 (운전자 '다음 10곳' — 한 번씩 지난 곳)
  JX2_LANES.jxs_sb1 = [[0.23, 0.85, 0, 0.16, -15], [0.48, 0.85, 0, 0.16, 0], [0.8, 0.88, 1, 0.17, 15]];
  JX2_LANES.jxs_md1 = [[0.11, 0.88, 0, 0.14, -10], [0.29, 0.88, 0, 0.14, -5], [0.48, 0.88, 0, 0.14, 0], [0.66, 0.88, 1, 0.12, 8], [0.86, 0.88, 0, 0.14, 10]];
  JX2_LANES.jxs_jm1 = [[0.33, 0.86, 0, 0.16, -15], [0.51, 0.88, 1, 0.16, 0], [0.74, 0.86, 0, 0.15, 5]];
  JX2_LANES.jxs_ci1 = [[0.38, 0.86, 0, 0.16, -12], [0.67, 0.84, 1, 0.18, 8]];
  JX2_LANES.jxs_bd1 = [[0.18, 0.87, 0, 0.13, -20], [0.33, 0.87, 0, 0.13, -10], [0.485, 0.87, 0, 0.12, 0], [0.63, 0.87, 1, 0.12, 5], [0.77, 0.87, 1, 0.13, 12]];
  JX2_LANES.jxs_wc3 = [[0.25, 0.86, 1, 0.16, -15], [0.5, 0.8, 0, 0.14, 0], [0.75, 0.83, 0, 0.16, 10]];
  // v331 (운전자 '다음 10곳')
  JX2_LANES.jxs_ssj1 = [[0.12, 0.92, 1, 0.14, -30], [0.3, 0.92, 1, 0.12, -20], [0.44, 0.92, 1, 0.12, -8], [0.585, 0.92, 0, 0.12, 0], [0.73, 0.9, 0, 0.12, 8], [0.875, 0.9, 0, 0.13, 15]];
  JX2_LANES.jxs_dso1 = [[0.25, 0.87, 0, 0.16, -15], [0.485, 0.87, 0, 0.16, 0], [0.75, 0.84, 1, 0.17, 10]];
  JX2_LANES.jxs_ss31 = [[0.12, 0.87, 0, 0.18, -25], [0.35, 0.87, 0, 0.17, -12], [0.61, 0.87, 0, 0.14, 0], [0.85, 0.82, 1, 0.15, 8]];
  JX2_LANES.jxs_bdg1 = [[0.24, 0.68, 0, 0.16, -18], [0.455, 0.68, 0, 0.15, -3], [0.66, 0.68, 1, 0.14, 10]];
  JX2_LANES.jxs_ys31 = [[0.175, 0.89, 0, 0.16, -25], [0.49, 0.89, 0, 0.15, -5], [0.8, 0.87, 1, 0.14, 15]];
  JX2_LANES.jxs_nas1 = [[0.26, 0.8, 0, 0.16, -20], [0.5, 0.8, 0, 0.15, -5], [0.76, 0.8, 1, 0.14, 12]];
  JX2_LANES.jxs_yij1 = [[0.11, 0.88, 0, 0.16, -25], [0.36, 0.88, 0, 0.15, -10], [0.61, 0.88, 0, 0.15, 0], [0.88, 0.88, 1, 0.13, 18]];
  JX2_LANES.jxs_yjb1 = [[0.31, 0.81, 0, 0.15, -15], [0.58, 0.81, 1, 0.15, 0]];
  JX2_LANES.jxs_hes1 = [[0.24, 0.85, 1, 0.15, -15], [0.44, 0.85, 1, 0.14, -5], [0.69, 0.87, 0, 0.14, 8]];
  JX2_LANES.jxs_cri1 = [[0.32, 0.83, 0, 0.17, -18], [0.75, 0.85, 1, 0.16, 10]];
  JX2_LANES.jxs_bdm1 = [[0.28, 0.92, 1, 0.16, -15], [0.77, 0.92, 0, 0.17, 10]];
  JX2_LANES.jxs_gyn1 = [[0.29, 0.88, 1, 0.17, -15], [0.73, 0.88, 0, 0.17, 10]];
  JX2_LANES.jxs_gyb1 = [[0.32, 0.89, 0, 0.16, -12], [0.67, 0.89, 1, 0.16, 5]];
  JX2_LANES.jxs_cdb1 = [[0.175, 0.895, 1, 0.14, -25], [0.365, 0.895, 1, 0.14, -15], [0.55, 0.895, 0, 0.14, 0], [0.725, 0.9, 0, 0.13, 8], [0.905, 0.9, 0, 0.13, 15]];
  JX2_LANES.jxs_sjr1 = [[0.17, 0.91, 0, 0.14, -20], [0.33, 0.91, 1, 0.14, -10], [0.51, 0.91, 0, 0.14, 0], [0.685, 0.91, 0, 0.14, 5], [0.88, 0.91, 0, 0.14, 12]];
  JX2_LANES.jxs_heo1 = [[0.14, 0.89, 0, 0.13, -25], [0.29, 0.88, 0, 0.13, -12], [0.415, 0.88, 0, 0.13, -5], [0.54, 0.88, 0, 0.13, 0], [0.665, 0.88, 0, 0.13, 5], [0.83, 0.88, 1, 0.14, 15]];
  JX2_LANES.jxs_hyh1 = [[0.22, 0.92, 1, 0.14, -12], [0.51, 0.92, 1, 0.14, 0], [0.805, 0.92, 0, 0.14, 10]];
  JX2_LANES.jxs_smk1 = [[0.13, 0.93, 1, 0.14, -20], [0.37, 0.93, 1, 0.14, -10], [0.62, 0.93, 0, 0.14, 3], [0.88, 0.93, 0, 0.14, 12]];
  JX2_LANES.jxs_sdi1 = [[0.13, 0.91, 0, 0.13, -20], [0.32, 0.91, 0, 0.13, -8], [0.505, 0.87, 1, 0.13, 2], [0.7, 0.87, 0, 0.13, 12]];
  JX2_LANES.jxs_bru1 = [[0.09, 0.92, 0, 0.13, -20], [0.245, 0.92, 0, 0.13, -12], [0.39, 0.92, 0, 0.13, -4], [0.545, 0.92, 0, 0.13, 4], [0.695, 0.92, 0, 0.13, 12], [0.87, 0.91, 1, 0.12, 30]];
  JX2_LANES.jxs_brc1 = [[0.14, 0.79, 0, 0.13, -25], [0.32, 0.79, 0, 0.13, -14], [0.51, 0.79, 0, 0.13, -2], [0.7, 0.79, 1, 0.13, 12], [0.89, 0.79, 1, 0.13, 22]];
  JX2_LANES.jxs_sdh1 = [[0.13, 0.91, 0, 0.13, -20], [0.32, 0.91, 0, 0.13, -8], [0.505, 0.87, 0, 0.13, 2], [0.7, 0.87, 1, 0.13, 12]];
  JX2_LANES.jxs_gks1 = [[0.11, 0.85, 0, 0.13, -25], [0.285, 0.85, 0, 0.13, -14], [0.5, 0.85, 0, 0.13, 0], [0.69, 0.85, 0, 0.13, 10], [0.9, 0.86, 1, 0.12, 28]];
  JX2_LANES.jxs_gyd1 = [[0.11, 0.89, 0, 0.12, -25], [0.24, 0.91, 0, 0.12, -14], [0.395, 0.91, 0, 0.12, -4], [0.55, 0.91, 0, 0.12, 6], [0.69, 0.89, 1, 0.12, 15], [0.825, 0.89, 0, 0.12, 22]];
  JX2_LANES.jxs_gbk1 = [[0.32, 0.81, 0, 0.12, -12], [0.455, 0.81, 0, 0.12, -4], [0.63, 0.81, 0, 0.12, 6], [0.79, 0.8, 1, 0.12, 18]];
  JX2_LANES.jxs_gle1 = [[0.13, 0.88, 0, 0.12, -14], [0.36, 0.88, 0, 0.12, -5], [0.62, 0.88, 0, 0.12, 6], [0.87, 0.88, 1, 0.12, 14]];
  JX2_LANES.jxs_ghi1 = [[0.26, 0.85, 0, 0.13, -14], [0.5, 0.85, 0, 0.13, 0], [0.73, 0.86, 1, 0.13, 14]];
  JX2_LANES.jxs_pgi1 = [[0.2, 0.93, 0, 0.11, -14], [0.34, 0.93, 0, 0.11, -6], [0.48, 0.93, 0, 0.11, 0], [0.61, 0.93, 0, 0.11, 6], [0.75, 0.93, 1, 0.11, 12], [0.89, 0.93, 0, 0.11, 18]];
  JX2_LANES.jxs_asb1 = [[0.14, 0.91, 0, 0.12, -14], [0.34, 0.91, 0, 0.12, -6], [0.52, 0.91, 0, 0.12, 2], [0.73, 0.91, 1, 0.12, 10]];   // v337
  JX2_LANES.jxs_ktx1 = [[0.15, 0.89, 0, 0.1, -16], [0.255, 0.89, 0, 0.1, -11], [0.375, 0.89, 0, 0.1, -5], [0.495, 0.89, 0, 0.1, 0], [0.61, 0.89, 0, 0.1, 5], [0.74, 0.89, 1, 0.1, 12], [0.86, 0.89, 1, 0.1, 17]];
  JX2_LANES.jxs_cjb1 = [[0.19, 0.92, 0, 0.12, -12], [0.415, 0.92, 0, 0.12, -3], [0.63, 0.92, 1, 0.12, 6], [0.845, 0.92, 1, 0.12, 14]];
  JX2_LANES.jxs_wga1 = [[0.03, 0.89, 0, 0.1, -22], [0.18, 0.89, 0, 0.11, -16], [0.395, 0.89, 0, 0.11, -6], [0.625, 0.855, 0, 0.11, 4], [0.815, 0.855, 1, 0.11, 12]];
  JX2_LANES.jxs_cjs1 = [[0.155, 0.92, 0, 0.11, -14], [0.305, 0.92, 0, 0.11, -9], [0.455, 0.92, 0, 0.11, -2], [0.6, 0.92, 0, 0.11, 4], [0.76, 0.92, 1, 0.11, 10], [0.905, 0.92, 1, 0.11, 16]];
  JX2_LANES.jxs_nmi1 = [[0.17, 0.78, 0, 0.11, -16], [0.355, 0.78, 0, 0.11, -8], [0.52, 0.78, 0, 0.11, 0], [0.71, 0.78, 1, 0.11, 8], [0.89, 0.78, 1, 0.11, 15]];
  JX2_LANES.jxs_brs1 = [[0.33, 0.87, 1, 0.13, -4], [0.72, 0.87, 0, 0.13, 6]];
  JX2_LANES.jxs_ssb1 = [[0.18, 0.85, 0, 0.12, -18], [0.34, 0.85, 0, 0.12, -8], [0.5, 0.85, 0, 0.12, 0], [0.71, 0.85, 1, 0.12, 6]];
  JX2_LANES.jxs_jyr1 = [[0.19, 0.865, 0, 0.12, -15], [0.34, 0.865, 0, 0.12, -6], [0.5, 0.865, 0, 0.12, 0], [0.65, 0.865, 0, 0.12, 6], [0.83, 0.865, 1, 0.12, 14]];
  JX2_LANES.jxs_osn1 = [[0.11, 0.91, 0, 0.12, -16], [0.27, 0.91, 1, 0.12, -8], [0.43, 0.91, 1, 0.12, -2], [0.62, 0.91, 0, 0.12, 6], [0.82, 0.91, 0, 0.12, 14]];
  JX2_LANES.jxs_hjk1 = [[0.13, 0.91, 0, 0.11, -18], [0.3, 0.91, 0, 0.11, -10], [0.49, 0.91, 0, 0.11, 0], [0.68, 0.88, 0, 0.11, 6], [0.86, 0.88, 1, 0.11, 16]];
  JX2_LANES.jxs_nbs1 = [[0.2, 0.915, 1, 0.16, -14], [0.47, 0.91, 0, 0.16, 0], [0.785, 0.91, 0, 0.16, 8]];
  JX2_LANES.jxs_ssi1 = [[0.265, 0.825, 1, 0.22, -6], [0.77, 0.86, 0, 0.22, 6]];
  JX2_LANES.jxs_ssw1 = [[0.255, 0.905, 1, 0.19, -5], [0.755, 0.905, 0, 0.19, 4]];
  JX2_LANES.jxs_mda1 = [[0.11, 0.865, 0, 0.12, -14], [0.285, 0.865, 0, 0.12, -8], [0.465, 0.865, 0, 0.12, 0], [0.645, 0.865, 0, 0.12, 4], [0.835, 0.865, 1, 0.12, 18]];
  JX2_LANES.jxs_swb1 = [[0.15, 0.9, 1, 0.13, -22], [0.285, 0.9, 1, 0.13, -12], [0.42, 0.9, 1, 0.13, -4], [0.555, 0.9, 1, 0.13, 2], [0.745, 0.855, 0, 0.105, 0], [0.875, 0.86, 0, 0.105, 4]];
  JX2_LANES.jxs_drw1 = [[0.1, 0.885, 0, 0.12, -14], [0.26, 0.885, 0, 0.12, -8], [0.415, 0.885, 0, 0.12, -2], [0.595, 0.885, 0, 0.12, 0], [0.76, 0.885, 0, 0.12, 6], [0.92, 0.885, 1, 0.12, 16]];
  JX2_LANES.jxs_jys1 = [[0.375, 0.885, 0, 0.22, -8], [0.78, 0.885, 1, 0.22, 4]];
  // v353 서울 투어 첫 회 (2026-12-16 에뮬레이터 네이버 앱 화면을 따라 그린 것)
  JX2_LANES.jxs_ssk1 = [[0.05, 0.86, 0, 0.11, -30], [0.155, 0.86, 0, 0.11, -22], [0.285, 0.86, 0, 0.11, -14], [0.41, 0.86, 0, 0.11, -6], [0.535, 0.86, 0, 0.11, 0], [0.66, 0.86, 0, 0.11, 10], [0.795, 0.86, 1, 0.11, 30]];
  JX2_LANES.jxs_gjc1 = [[0.3, 0.88, 1, 0.27, -8], [0.705, 0.885, 0, 0.27, 4]];
  JX2_LANES.jxs_gjj1 = [[0.345, 0.91, 1, 0.22, -6], [0.66, 0.91, 0, 0.24, 2]];
  JX2_LANES.jxs_gjg1 = [[0.23, 0.885, 1, 0.2, -8], [0.5, 0.88, 0, 0.2, 0], [0.775, 0.88, 0, 0.2, 8]];
  JX2_LANES.jxs_yug1 = [[0.135, 0.88, 1, 0.15, -14], [0.32, 0.88, 1, 0.14, -8], [0.51, 0.885, 0, 0.14, 0], [0.7, 0.885, 0, 0.14, 3], [0.89, 0.885, 0, 0.14, 12]];
  JX2_LANES.jxs_hgn1 = [[0.15, 0.91, 0, 0.22, -10], [0.415, 0.91, 0, 0.22, 0], [0.7, 0.91, 1, 0.22, 6]];
  JX2_LANES.jxs_gyk1 = [[0.285, 0.885, 0, 0.3, -4], [0.72, 0.885, 1, 0.28, 6]];
  JX2_LANES.jxs_gyh1 = [[0.3, 0.85, 1, 0.18, -10], [0.595, 0.885, 0, 0.19, 0], [0.845, 0.88, 0, 0.19, 14]];
  JX2_LANES.jxs_bsy1 = [[0.17, 0.86, 0, 0.13, -12], [0.33, 0.86, 0, 0.13, -4], [0.49, 0.895, 0, 0.13, 0], [0.66, 0.895, 0, 0.13, 6], [0.83, 0.86, 1, 0.12, 28]];
  JX2_LANES.jxs_yhm1 = [[0.12, 0.875, 0, 0.14, -22], [0.31, 0.875, 0, 0.14, -8], [0.48, 0.875, 0, 0.14, 0], [0.66, 0.875, 0, 0.14, 4], [0.84, 0.875, 1, 0.14, 10]];
  JX2_LANES.jxs_gbo1 = [[0.16, 0.885, 0, 0.11, -18], [0.295, 0.885, 0, 0.11, -10], [0.425, 0.885, 0, 0.11, 0], [0.61, 0.885, 0, 0.11, 0], [0.77, 0.885, 1, 0.11, 8], [0.93, 0.885, 1, 0.11, 16]];
  JX2_LANES.jxs_sai1 = [[0.08, 0.895, 0, 0.12, -24], [0.245, 0.875, 0, 0.12, -10], [0.39, 0.875, 0, 0.12, -4], [0.55, 0.875, 0, 0.12, 0], [0.705, 0.875, 0, 0.12, 8], [0.865, 0.87, 1, 0.12, 14]];
  JX2_LANES.jxs_wrt1 = [[0.195, 0.895, 0, 0.15, -10], [0.37, 0.895, 0, 0.15, -3], [0.54, 0.895, 0, 0.15, 0], [0.775, 0.89, 1, 0.15, 8]];
  JX2_LANES.jxs_skj1 = [[0.285, 0.88, 0, 0.3, -4], [0.66, 0.855, 1, 0.26, 8]];
  JX2_LANES.jxs_shw1 = [[0.25, 0.895, 0, 0.13, -14], [0.405, 0.895, 0, 0.13, -6], [0.555, 0.895, 1, 0.13, 0], [0.73, 0.895, 0, 0.14, 4]];
  JX2_LANES.jxs_yud1 = [[0.105, 0.92, 0, 0.14, -16], [0.3, 0.895, 0, 0.14, -6], [0.495, 0.92, 0, 0.14, 0], [0.695, 0.93, 1, 0.14, 6], [0.875, 0.895, 0, 0.14, 12]];
  JX2_LANES.jxs_yjg1 = [[0.13, 0.855, 0, 0.14, -16], [0.31, 0.855, 0, 0.14, -8], [0.48, 0.855, 0, 0.14, 0], [0.66, 0.88, 0, 0.14, 6], [0.835, 0.85, 1, 0.14, 12]];
  JX2_LANES.jxs_gak1 = [[0.245, 0.885, 0, 0.2, -10], [0.47, 0.885, 0, 0.19, -2], [0.765, 0.885, 1, 0.22, 8]];
  JX2_LANES.jxs_hnj1 = [[0.095, 0.89, 1, 0.12, -12], [0.225, 0.89, 1, 0.11, -8], [0.35, 0.89, 1, 0.11, -4], [0.475, 0.89, 0, 0.11, 0], [0.615, 0.89, 0, 0.1, 2], [0.735, 0.89, 0, 0.1, 4], [0.855, 0.89, 0, 0.12, 8]];
  JX2_LANES.jxs_gjr1 = [[0.345, 0.91, 0, 0.22, -6], [0.66, 0.91, 1, 0.24, 2]];
  JX2_LANES.jxs_chs1 = [[0.17, 0.81, 0, 0.14, -24], [0.385, 0.745, 1, 0.12, -6], [0.54, 0.745, 1, 0.12, 0], [0.74, 0.78, 0, 0.13, 14], [0.895, 0.78, 0, 0.13, 20]];
  JX2_LANES.jxs_cho1 = [[0.23, 0.78, 0, 0.13, -22], [0.4, 0.87, 0, 0.15, -8], [0.595, 0.87, 1, 0.15, 2]];
  JX2_LANES.jxs_yus1 = [[0.105, 0.92, 0, 0.14, -16], [0.3, 0.895, 0, 0.14, -6], [0.495, 0.92, 0, 0.14, 0], [0.695, 0.93, 0, 0.14, 6], [0.875, 0.895, 1, 0.14, 12]];
  JX2_LANES.jxs_hgs1 = [[0.26, 0.87, 0, 0.15, -8], [0.53, 0.87, 0, 0.15, 0], [0.84, 0.875, 1, 0.15, 6]];
  JX2_LANES.jxs_dsj1 = [[0.305, 0.825, 1, 0.13, -6], [0.51, 0.825, 0, 0.13, 0], [0.72, 0.865, 0, 0.13, 6]];
  JX2_LANES.jxs_ysy1 = [[0.24, 0.825, 0, 0.13, -10], [0.42, 0.825, 0, 0.13, 0], [0.595, 0.825, 0, 0.13, 0], [0.77, 0.83, 1, 0.13, 10]];
  JX2_LANES.jxs_chu1 = [[0.28, 0.93, 1, 0.15, -12], [0.515, 0.93, 0, 0.15, 0]];
  JX2_LANES.jxs_jbu1 = [[0.175, 0.93, 0, 0.13, -10], [0.41, 0.93, 0, 0.13, 0], [0.635, 0.93, 0, 0.13, 0], [0.855, 0.935, 1, 0.13, 8]];
  JX2_LANES.jxs_ysm1 = [[0.3, 0.875, 0, 0.14, -8], [0.72, 0.88, 1, 0.14, 4]];
  JX2_LANES.jxs_jaj1 = [[0.245, 0.85, 0, 0.13, -8], [0.45, 0.865, 1, 0.13, 0], [0.655, 0.865, 1, 0.13, 4], [0.85, 0.845, 1, 0.13, 8]];
  JX2_LANES.jxs_smb1 = [[0.28, 0.855, 0, 0.13, -8], [0.5, 0.89, 1, 0.13, 0], [0.72, 0.89, 1, 0.13, 4]];
  // v371: 서울 투어 2026-12-20 낮 화면 묶음 (남구리IC · 올림픽대교북단 · 반포대교북단 · 원효대교남단 · 동작대교분기점)
  JX2_LANES.jxs_ngr1 = [[0.115, 0.88, 0, 0.15, -14], [0.305, 0.88, 0, 0.15, -8], [0.49, 0.88, 0, 0.14, -3], [0.7, 0.885, 1, 0.13, 5], [0.875, 0.89, 1, 0.13, 10]];
  JX2_LANES.jxs_oln1 = [[0.185, 0.855, 0, 0.13, -14], [0.325, 0.855, 0, 0.13, -6], [0.465, 0.855, 0, 0.13, 0], [0.62, 0.855, 0, 0.13, 6], [0.83, 0.88, 1, 0.12, 22]];
  JX2_LANES.jxs_bpn1 = [[0.195, 0.935, 0, 0.15, -10], [0.48, 0.935, 0, 0.15, 0], [0.76, 0.935, 1, 0.15, 6]];
  JX2_LANES.jxs_whn1 = [[0.115, 0.91, 0, 0.15, -14], [0.335, 0.91, 0, 0.15, -5], [0.55, 0.91, 0, 0.15, 0], [0.825, 0.91, 1, 0.14, 8]];
  JX2_LANES.jxs_bpl1 = [[0.5, 0.92, 1, 0.15, 0]];
  JX2_LANES.jxs_ysr1 = [[0.21, 0.865, 1, 0.13, -16], [0.495, 0.895, 1, 0.13, -3], [0.805, 0.895, 0, 0.13, 8]];
  JX2_LANES.jxs_yjd1 = [[0.195, 0.915, 0, 0.13, -12], [0.5, 0.915, 0, 0.13, -2], [0.815, 0.915, 1, 0.13, 10]];
  JX2_LANES.jxs_yji1 = [[0.13, 0.855, 0, 0.12, -14], [0.325, 0.865, 0, 0.12, -6], [0.51, 0.855, 0, 0.12, 0], [0.695, 0.87, 1, 0.12, 6], [0.87, 0.855, 0, 0.12, 14]];
  JX2_LANES.jxs_yji2 = [[0.205, 0.86, 0, 0.13, -12], [0.39, 0.87, 0, 0.13, -4], [0.585, 0.86, 0, 0.13, 3], [0.81, 0.885, 1, 0.13, 12]];
  JX2_LANES.jxs_scj1 = [[0.205, 0.85, 0, 0.12, -14], [0.375, 0.85, 0, 0.12, -6], [0.515, 0.85, 0, 0.12, 0], [0.675, 0.865, 0, 0.12, 5], [0.835, 0.845, 1, 0.12, 16]];
  JX2_LANES.jxs_sdg1 = [[0.285, 0.905, 0, 0.12, -8], [0.46, 0.905, 0, 0.12, -2], [0.63, 0.905, 0, 0.12, 3], [0.805, 0.9, 1, 0.12, 10]];
  JX2_LANES.jxs_oru1 = [[0.25, 0.88, 0, 0.11, -14], [0.435, 0.88, 0, 0.11, -6], [0.59, 0.875, 0, 0.11, 0], [0.745, 0.875, 1, 0.11, 6]];
  JX2_LANES.jxs_chd1 = [[0.185, 0.855, 0, 0.11, -12], [0.325, 0.855, 0, 0.11, -5], [0.46, 0.855, 0, 0.11, 0], [0.62, 0.855, 0, 0.11, 5], [0.805, 0.875, 1, 0.11, 22]];
  JX2_LANES.jxs_olb1 = [[0.3, 0.91, 1, 0.16, -10], [0.765, 0.91, 0, 0.15, 4]];
  JX2_LANES.jxs_sye1 = [[0.235, 0.84, 1, 0.13, -14], [0.48, 0.865, 0, 0.13, -2], [0.765, 0.865, 0, 0.13, 6]];
  JX2_LANES.jxs_ycg1 = [[0.22, 0.875, 0, 0.12, -14], [0.385, 0.875, 0, 0.12, -6], [0.555, 0.875, 1, 0.12, 0], [0.715, 0.875, 0, 0.12, 5], [0.885, 0.875, 0, 0.12, 11]];
  JX2_LANES.jxs_hcw1 = [[0.34, 0.85, 1, 0.11, -6], [0.47, 0.85, 1, 0.11, -1], [0.605, 0.85, 1, 0.11, 4], [0.765, 0.755, 0, 0.11, 12]];
  JX2_LANES.jxs_nsp1 = [[0.21, 0.835, 0, 0.11, -14], [0.355, 0.835, 0, 0.11, -7], [0.5, 0.835, 0, 0.11, -1], [0.645, 0.835, 1, 0.11, 4], [0.81, 0.835, 0, 0.11, 12]];
  JX2_LANES.jxs_nyg1 = [[0.22, 0.88, 1, 0.12, -12], [0.425, 0.88, 1, 0.12, -3], [0.625, 0.9, 0, 0.12, 4], [0.83, 0.88, 0, 0.12, 11]];
  JX2_LANES.jxs_jrm1 = [[0.28, 0.85, 0, 0.12, -10], [0.46, 0.85, 1, 0.12, -4], [0.645, 0.85, 1, 0.12, 2], [0.825, 0.85, 0, 0.12, 8]];
  JX2_LANES.jxs_heg1 = [[0.2, 0.89, 0, 0.12, -10], [0.48, 0.9, 0, 0.12, -2], [0.75, 0.9, 1, 0.12, 8]];
  JX2_LANES.jxs_jsg1 = [[0.24, 0.88, 0, 0.12, -10], [0.47, 0.88, 0, 0.12, -3], [0.76, 0.9, 1, 0.12, 8]];
  JX2_LANES.jxs_gyq1 = [[0.29, 0.88, 1, 0.13, -8], [0.69, 0.88, 0, 0.13, 6]];
  JX2_LANES.jxs_gyq2 = [[0.35, 0.9, 1, 0.14, -2]];
  JX2_LANES.jxs_wgy1 = [[0.22, 0.85, 0, 0.12, -10], [0.48, 0.85, 0, 0.12, -2], [0.75, 0.84, 1, 0.12, 8]];
  JX2_LANES.jxs_yjc1 = [[0.17, 0.89, 0, 0.11, -12], [0.33, 0.89, 0, 0.11, -5], [0.51, 0.89, 0, 0.11, 0], [0.68, 0.89, 1, 0.11, 6], [0.88, 0.89, 1, 0.11, 12]];
  JX2_LANES.jxs_gyq3 = [[0.1, 0.88, 0, 0.11, -20], [0.29, 0.88, 0, 0.11, -12], [0.46, 0.88, 0, 0.11, -3], [0.66, 0.88, 1, 0.12, 2]];
  JX2_LANES.jxs_gnb1 = [[0.17, 0.92, 1, 0.12, -16], [0.39, 0.92, 1, 0.12, -6], [0.62, 0.92, 0, 0.12, 0], [0.84, 0.92, 0, 0.12, 8]];
  JX2_LANES.jxs_yhb1 = [[0.25, 0.84, 1, 0.12, -14], [0.41, 0.86, 0, 0.11, -4], [0.57, 0.86, 0, 0.11, 0], [0.71, 0.86, 0, 0.11, 4], [0.86, 0.86, 0, 0.11, 10]];
  JX2_LANES.jxs_cgj1 = [[0.25, 0.86, 0, 0.12, -10], [0.7, 0.86, 1, 0.12, 0]];
  JX2_LANES.jxs_jsb1 = [[0.15, 0.86, 0, 0.11, -20], [0.33, 0.86, 0, 0.11, -12], [0.51, 0.86, 0, 0.11, -4], [0.69, 0.86, 0, 0.11, 2], [0.88, 0.86, 1, 0.11, 14]];
  JX2_LANES.jxs_gyn2 = [[0.25, 0.9, 0, 0.13, -10], [0.74, 0.9, 1, 0.13, 6]];
  JX2_LANES.jxs_sci1 = [[0.24, 0.87, 0, 0.12, -14], [0.48, 0.87, 0, 0.12, -2], [0.77, 0.88, 1, 0.12, 10]];
  JX2_LANES.jxs_npg1 = [[0.32, 0.7, 0, 0.1, -8], [0.49, 0.7, 0, 0.1, -1], [0.655, 0.7, 1, 0.1, 5]];
  JX2_LANES.jxs_sgj1 = [[0.13, 0.92, 0, 0.11, -12], [0.31, 0.92, 0, 0.11, -5], [0.495, 0.92, 0, 0.11, 0], [0.675, 0.92, 0, 0.11, 5], [0.89, 0.9, 1, 0.11, 25]];
  JX2_LANES.jxs_jjb1 = [[0.26, 0.88, 0, 0.12, -6], [0.47, 0.88, 0, 0.12, -2], [0.75, 0.88, 1, 0.12, 4]];
  JX2_LANES.jxs_grb1 = [[0.24, 0.87, 0, 0.12, -8], [0.49, 0.87, 0, 0.12, -1], [0.74, 0.84, 1, 0.12, 6]];
  JX2_LANES.jxs_msi1 = [[0.09, 0.84, 0, 0.1, -12], [0.24, 0.84, 0, 0.1, -8], [0.42, 0.84, 0, 0.1, -3], [0.57, 0.84, 0, 0.1, 1], [0.71, 0.84, 0, 0.1, 5], [0.91, 0.87, 1, 0.1, 30]];
  JX2_LANES.jxs_bsa1 = [[0.19, 0.92, 0, 0.12, -10], [0.39, 0.92, 0, 0.12, -3], [0.6, 0.92, 0, 0.12, 3], [0.84, 0.92, 1, 0.12, 10]];
  JX2_LANES.jxs_bsa2 = [[0.33, 0.92, 0, 0.14, -6], [0.7, 0.92, 1, 0.14, 4]];
  JX2_LANES.jxs_gpk1 = [[0.31, 0.89, 0, 0.13, -4], [0.7, 0.89, 1, 0.13, 4]];
  JX2_LANES.jxs_jyr2 = [[0.27, 0.89, 1, 0.14, -5], [0.68, 0.89, 0, 0.14, 3]];
  JX2_LANES.jxs_mhb1 = [[0.31, 0.9, 1, 0.13, -6], [0.68, 0.88, 0, 0.13, 4]];
  JX2_LANES.jxs_dgy1 = [[0.27, 0.76, 1, 0.13, -6], [0.49, 0.76, 1, 0.13, -1], [0.71, 0.76, 0, 0.13, 5]];
  JX2_LANES.jxs_mhx1 = [[0.17, 0.88, 0, 0.12, -8], [0.33, 0.88, 0, 0.12, -4], [0.48, 0.88, 0, 0.12, 0], [0.68, 0.9, 1, 0.12, 4], [0.82, 0.88, 0, 0.12, 8]];
  JX2_LANES.jxs_gpx1 = [[0.1, 0.93, 0, 0.11, -12], [0.24, 0.93, 0, 0.11, -7], [0.4, 0.93, 0, 0.11, -2], [0.55, 0.93, 0, 0.11, 2], [0.71, 0.93, 0, 0.11, 7], [0.88, 0.93, 1, 0.11, 12]];
  JX2_LANES.jxs_ysb1 = [[0.2, 0.88, 1, 0.13, -7], [0.41, 0.88, 1, 0.13, -2], [0.61, 0.86, 0, 0.13, 3], [0.79, 0.86, 0, 0.13, 7]];
  JX2_LANES.jxs_ycn1 = [[0.19, 0.91, 0, 0.13, -6], [0.48, 0.91, 0, 0.13, -1], [0.78, 0.91, 1, 0.13, 6]];
  JX2_LANES.jxs_nps1 = [[0.22, 0.91, 0, 0.15, -5], [0.66, 0.91, 1, 0.15, 3]];
  JX2_LANES.jxs_ghj2 = [[0.43, 0.71, 0, 0.13, 0], [0.69, 0.71, 1, 0.13, 8]];
  JX2_LANES.jxs_shg1 = [[0.21, 0.89, 0, 0.14, -7], [0.46, 0.89, 0, 0.14, -1], [0.725, 0.89, 1, 0.14, 6]];
  JX2_LANES.jxs_djk1 = [[0.1, 0.95, 0, 0.12, -14], [0.28, 0.95, 0, 0.12, -7], [0.46, 0.95, 0, 0.12, -1], [0.64, 0.95, 0, 0.12, 4], [0.9, 0.95, 1, 0.12, 14]];
  JX2_LANES.jxs_yhr2 = [[0.19, 0.885, 0, 0.14, -8], [0.45, 0.885, 0, 0.14, 0], [0.715, 0.915, 1, 0.14, 5]];
  JX2_LANES.jxs_yhr3 = [[0.36, 0.76, 0, 0.13, -7], [0.525, 0.76, 0, 0.13, 0], [0.73, 0.76, 1, 0.13, 7]];
  JX2_LANES.jxs_kpg1 = [[0.14, 0.78, 0, 0.14, -9], [0.39, 0.78, 0, 0.14, 0], [0.77, 0.78, 1, 0.14, 12]];
  JX2_LANES.jxs_ssj3 = [[0.34, 0.695, 1, 0.13, -8], [0.5, 0.695, 0, 0.13, 1], [0.7, 0.755, 0, 0.13, 9], [0.9, 0.755, 0, 0.13, 13]];
  JX2_LANES.jxs_dyg1 = [[0.29, 0.87, 0, 0.2, -8], [0.675, 0.87, 1, 0.2, 5]];
  JX2_LANES.jxs_njg1 = [[0.18, 0.83, 1, 0.13, -14], [0.34, 0.83, 1, 0.13, -7], [0.5, 0.775, 0, 0.12, 0], [0.64, 0.775, 0, 0.12, 3], [0.805, 0.775, 0, 0.12, 3]];
  JX2_LANES.jxs_gil2 = [[0.1, 0.755, 1, 0.12, -16], [0.22, 0.755, 1, 0.12, -11], [0.365, 0.755, 0, 0.11, -5], [0.505, 0.755, 0, 0.11, 0], [0.653, 0.73, 0, 0.11, 6], [0.787, 0.73, 0, 0.11, 10]];
  JX2_LANES.jxs_ssb2 = [[0.31, 0.86, 0, 0.2, -6], [0.705, 0.86, 1, 0.2, 5]];
  JX2_LANES.jxs_yca1 = [[0.17, 0.87, 0, 0.13, -11], [0.333, 0.87, 0, 0.13, -4], [0.488, 0.87, 0, 0.13, 0], [0.645, 0.87, 0, 0.13, 4], [0.81, 0.87, 1, 0.13, 14]];
  JX2_LANES.jxs_kpg2 = [[0.14, 0.78, 0, 0.14, -9], [0.39, 0.78, 0, 0.14, 0], [0.785, 0.82, 1, 0.14, 14]];
  JX2_LANES.jxs_grn1 = [[0.23, 0.855, 0, 0.16, -9], [0.51, 0.855, 0, 0.16, 1], [0.82, 0.855, 1, 0.15, 10]];
  JX2_LANES.jxs_grn2 = [[0.31, 0.815, 0, 0.18, -7], [0.68, 0.86, 1, 0.18, 4]];
  JX2_LANES.jxs_ims1 = [[0.25, 0.85, 0, 0.14, -9], [0.475, 0.85, 0, 0.14, 1], [0.745, 0.89, 1, 0.14, 10]];
  JX2_LANES.jxs_hni1 = [[0.31, 0.845, 1, 0.18, -8], [0.715, 0.845, 0, 0.18, 6]];
  JX2_LANES.jxs_gju1 = [[0.31, 0.9, 1, 0.18, -8], [0.735, 0.9, 0, 0.18, 6]];
  JX2_LANES.jxs_gpo1 = [[0.295, 0.92, 1, 0.17, -8], [0.735, 0.92, 0, 0.17, 6]];
  JX2_LANES.jxs_sas1 = [[0.175, 0.84, 0, 0.13, -10], [0.395, 0.84, 0, 0.13, -3], [0.625, 0.87, 1, 0.13, 3], [0.845, 0.87, 1, 0.13, 10]];
  JX2_LANES.jxs_gsn1 = [[0.29, 0.915, 1, 0.18, -8], [0.705, 0.915, 0, 0.18, 5]];
  JX2_LANES.jxs_djb1 = [[0.095, 0.875, 0, 0.12, -16], [0.245, 0.875, 0, 0.12, -9], [0.4, 0.875, 0, 0.12, -3], [0.555, 0.875, 0, 0.12, 2], [0.725, 0.905, 1, 0.11, 14], [0.885, 0.905, 1, 0.11, 18]];
  JX2_LANES.jxs_tbg1 = [[0.09, 0.865, 0, 0.1, -40], [0.225, 0.835, 0, 0.1, -14], [0.34, 0.835, 0, 0.1, -8], [0.45, 0.835, 0, 0.1, -3], [0.555, 0.835, 1, 0.1, 0], [0.665, 0.835, 1, 0.1, 4], [0.79, 0.835, 0, 0.1, 10], [0.905, 0.835, 0, 0.1, 16]];
  JX2_LANES.jxs_ssd1 = [[0.105, 0.82, 0, 0.12, -22], [0.265, 0.82, 0, 0.12, -10], [0.415, 0.82, 0, 0.12, -2], [0.58, 0.84, 0, 0.12, 0], [0.745, 0.84, 0, 0.12, 8], [0.895, 0.82, 1, 0.11, 24]];
  JX2_LANES.jxs_ssu1 = [[0.24, 0.84, 0, 0.2, -12], [0.5, 0.84, 0, 0.2, 0], [0.745, 0.815, 1, 0.17, 8]];
  JX2_LANES.jxs_sjh1 = [[0.09, 0.86, 0, 0.13, -14], [0.25, 0.89, 0, 0.14, -8], [0.435, 0.89, 0, 0.14, -1], [0.635, 0.89, 1, 0.14, 6], [0.785, 0.86, 0, 0.14, 10]];
  JX2_LANES.jxs_ssl1 = [[0.315, 0.89, 1, 0.27, -4], [0.705, 0.89, 0, 0.27, 0]];
  JX2_LANES.jxs_ysu1 = [[0.27, 0.905, 0, 0.2, -8], [0.695, 0.905, 1, 0.22, 2]];
  JX2_LANES.jxs_yhy1 = [[0.12, 0.885, 0, 0.12, -22], [0.275, 0.885, 0, 0.12, -12], [0.425, 0.885, 0, 0.12, -5], [0.59, 0.885, 0, 0.12, 0], [0.8, 0.88, 1, 0.12, 10]];
  JX2_LANES.jxs_yhd1 = [[0.285, 0.91, 0, 0.22, -4], [0.7, 0.885, 1, 0.26, 0]];
  JX2_LANES.jxs_geu1 = [[0.16, 0.9, 1, 0.15, -12], [0.4, 0.87, 1, 0.16, 0], [0.61, 0.9, 0, 0.16, 0], [0.845, 0.9, 0, 0.16, 8]];
  JX2_LANES.jxs_wgs1 = [[0.235, 0.875, 0, 0.13, 0], [0.43, 0.875, 0, 0.15, 0], [0.65, 0.895, 1, 0.16, 3]];
  JX2_LANES.jxs_ghw1 = [[0.15, 0.8, 0, 0.12, -8], [0.365, 0.86, 0, 0.13, -4], [0.54, 0.8, 0, 0.11, 0], [0.695, 0.83, 1, 0.11, 8], [0.84, 0.83, 0, 0.12, 14]];
  JX2_LANES.jxs_dbj1 = [[0.1, 0.895, 0, 0.12, -24], [0.295, 0.895, 0, 0.13, -12], [0.485, 0.895, 0, 0.13, -4], [0.68, 0.895, 1, 0.13, 0]];
  JX2_LANES.jxs_gkp1 = [[0.275, 0.83, 0, 0.22, -8], [0.63, 0.83, 1, 0.22, 10]];
  JX2_LANES.jxs_ngy1 = [[0.175, 0.93, 0, 0.16, -18], [0.39, 0.93, 0, 0.16, -4], [0.61, 0.93, 1, 0.16, 0], [0.84, 0.93, 1, 0.16, 8]];
  JX2_LANES.jxs_yjs1 = [[0.13, 0.86, 1, 0.13, -30], [0.33, 0.88, 1, 0.13, -10], [0.515, 0.86, 1, 0.13, 0], [0.695, 0.88, 0, 0.13, 6], [0.87, 0.86, 0, 0.13, 14]];
  JX2_LANES.jxs_dbe1 = [[0.2, 0.86, 1, 0.22, -24], [0.5, 0.8, 0, 0.2, 0], [0.76, 0.8, 0, 0.2, 8]];
  JX2_LANES.jxs_ghj1 = [[0.155, 0.85, 0, 0.15, -28], [0.385, 0.88, 1, 0.15, -8], [0.63, 0.88, 0, 0.15, 2], [0.845, 0.85, 0, 0.15, 16]];
  JX2_LANES.jxs_wbt1 = [[0.22, 0.88, 0, 0.2, -16], [0.505, 0.85, 1, 0.19, 0], [0.79, 0.85, 1, 0.19, 10]];
  JX2_LANES.jxs_dbg1 = [[0.335, 0.76, 0, 0.15, -4], [0.525, 0.76, 0, 0.15, 0], [0.77, 0.76, 1, 0.15, 8]];
  JX2_LANES.jxs_hjs1 = [[0.18, 0.88, 0, 0.19, -22], [0.51, 0.88, 1, 0.19, 0], [0.83, 0.88, 1, 0.19, 14]];
  JX2_LANES.jxs_yhp1 = [[0.2, 0.895, 0, 0.19, -20], [0.49, 0.895, 0, 0.19, 0], [0.8, 0.89, 1, 0.17, 22]];
  JX2_LANES.jxs_sbu1 = [[0.17, 0.89, 1, 0.17, -26], [0.39, 0.89, 1, 0.17, -12], [0.64, 0.89, 0, 0.17, 0], [0.89, 0.89, 0, 0.17, 12]];
  JX2_LANES.jxs_csg1 = [[0.33, 0.88, 0, 0.22, -14], [0.665, 0.855, 1, 0.2, 0]];
  JX2_LANES.jxs_yhg1 = [[0.13, 0.89, 0, 0.17, -22], [0.34, 0.89, 0, 0.17, -10], [0.535, 0.86, 1, 0.16, 0], [0.755, 0.86, 0, 0.17, 6]];
  JX2_LANES.jxs_mwh1 = [[0.09, 0.91, 0, 0.13, -24], [0.285, 0.91, 0, 0.13, -12], [0.47, 0.91, 0, 0.13, -2], [0.66, 0.91, 0, 0.13, 4], [0.88, 0.91, 1, 0.13, 22]];
  JX2_LANES.jxs_yhk1 = [[0.3, 0.89, 1, 0.24, -10], [0.68, 0.91, 0, 0.24, 4]];
  JX2_LANES.jxs_kws1 = [[0.17, 0.88, 0, 0.2, -24], [0.53, 0.88, 1, 0.19, 0], [0.86, 0.88, 1, 0.19, 16]];
  JX2_LANES.jxs_wre1 = [[0.32, 0.85, 1, 0.24, -6], [0.7, 0.88, 0, 0.24, 6]];
  JX2_LANES.jxs_wg11 = [[0.29, 0.88, 1, 0.24, -8], [0.66, 0.85, 0, 0.22, 8]];
  JX2_LANES.jxs_wrr1 = [[0.3, 0.85, 0, 0.22, -12], [0.67, 0.81, 1, 0.2, 4]];
  JX2_LANES.jxs_jrg1 = [[0.445, 0.91, 0, 0.2, 0], [0.73, 0.88, 1, 0.18, 10]];
  JX2_LANES.jxs_sdo1 = [[0.27, 0.8, 0, 0.18, -20], [0.525, 0.8, 0, 0.18, 0], [0.8, 0.8, 1, 0.18, 10]];
  JX2_LANES.jxs_sdm1 = [[0.12, 0.885, 0, 0.17, -20], [0.375, 0.885, 0, 0.17, -4], [0.615, 0.885, 0, 0.17, 6], [0.86, 0.88, 1, 0.15, 24]];
  JX2_LANES.jxs_swd1 = [[0.175, 0.84, 0, 0.13, -18], [0.34, 0.84, 0, 0.13, -8], [0.495, 0.84, 0, 0.13, 0], [0.66, 0.87, 1, 0.13, 10], [0.82, 0.84, 0, 0.13, 16]];
  JX2_LANES.jxs_swl1 = [[0.32, 0.885, 1, 0.26, -6], [0.78, 0.885, 0, 0.26, 10]];
  JX2_LANES.jxs_snb1 = [[0.085, 0.9, 0, 0.13, -22], [0.245, 0.9, 0, 0.13, -10], [0.405, 0.9, 0, 0.13, -2], [0.56, 0.9, 0, 0.13, 2], [0.73, 0.9, 1, 0.13, 8], [0.9, 0.9, 1, 0.13, 14]];
  JX2_LANES.jxs_hwb1 = [[0.16, 0.865, 0, 0.16, -18], [0.39, 0.865, 0, 0.16, -2], [0.61, 0.865, 0, 0.16, 4], [0.86, 0.89, 1, 0.16, 18]];
  JX2_LANES.jxs_s339 = [[0.145, 0.9, 0, 0.14, -40], [0.285, 0.9, 0, 0.14, -28], [0.425, 0.9, 0, 0.14, -12], [0.57, 0.9, 0, 0.14, 3], [0.715, 0.9, 1, 0.14, 18], [0.875, 0.9, 1, 0.15, 30]];   // v322 네이버 화면을 따라 칠한 밑그림 (tools/jx_trace.py — 네이버 글자 자리)
  JX2_LANES.jxs_n222 = [[0.165, 0.9, 0, 0.18, -20], [0.375, 0.9, 0, 0.18, 0], [0.595, 0.9, 1, 0.18, 15], [0.815, 0.9, 1, 0.2, 30]];   // v322 네이버 화면을 따라 칠한 밑그림 (tools/jx_trace.py — 네이버 글자 자리)
  JX2_LANES.jxs_1060k = [[0.057, 0.803, 1, 0.148, -50.7], [0.205, 0.803, 1, 0.148, -39.2], [0.352, 0.803, 1, 0.148, -22.2], [0.5, 0.803, 1, 0.148, 0], [0.648, 0.803, 0, 0.148, 22.2], [0.795, 0.803, 0, 0.148, 39.2], [0.943, 0.803, 0, 0.148, 50.7]];
  JX2_LANES.jxs_s538 = [[0.177, 0.845, 0, 0.188, -25], [0.365, 0.845, 0, 0.188, -10], [0.552, 0.845, 0, 0.188, 7], [0.75, 0.845, 1, 0.188, 22]];   // v320 네이버 화면을 그대로 따라 칠한 밑그림 (tools/jx_trace.py — 네이버 글자 자리)
  JX2_LANES.jxs_s564 = [[0.521, 0.907, 1, 0.417, 0]];   // v320 네이버 화면을 그대로 따라 칠한 밑그림 (tools/jx_trace.py — 네이버 글자 자리)
  const JX2_NGO = { jxs_jbu1: 1, jxs_ysm1: 1, jxs_jaj1: 1, jxs_smb1: 1, jxs_ngr1: 2, jxs_oln1: 1, jxs_bpn1: 1, jxs_whn1: 1, jxs_djb1: 2, jxs_bpl1: 1, jxs_ysr1: 2, jxs_yjd1: 1, jxs_yji1: 1, jxs_yji2: 1, jxs_scj1: 1, jxs_sdg1: 1, jxs_oru1: 1, jxs_chd1: 1, jxs_olb1: 1, jxs_sye1: 1, jxs_ycg1: 1, jxs_hcw1: 3, jxs_nsp1: 1, jxs_nyg1: 2, jxs_jrm1: 2, jxs_heg1: 1, jxs_jsg1: 1, jxs_gyq1: 1, jxs_gyq2: 1, jxs_wgy1: 1, jxs_yjc1: 1, jxs_gyq3: 1, jxs_gnb1: 1, jxs_yhb1: 1, jxs_cgj1: 1, jxs_jsb1: 1, jxs_gyn2: 1, jxs_sci1: 1, jxs_npg1: 1, jxs_sgj1: 1, jxs_jjb1: 1, jxs_grb1: 1, jxs_msi1: 1, jxs_bsa1: 1, jxs_bsa2: 1, jxs_gpk1: 1, jxs_jyr2: 1, jxs_mhb1: 1, jxs_dgy1: 2, jxs_mhx1: 1, jxs_gpx1: 1, jxs_ysb1: 2, jxs_ycn1: 1, jxs_nps1: 1, jxs_ghj2: 1, jxs_shg1: 1, jxs_djk1: 1, jxs_yhr2: 1, jxs_yhr3: 1, jxs_kpg1: 1, jxs_ssj3: 1, jxs_dyg1: 1, jxs_njg1: 2, jxs_gil2: 2, jxs_ssb2: 1, jxs_yca1: 1, jxs_kpg2: 1, jxs_grn1: 1, jxs_grn2: 1, jxs_ims1: 1, jxs_hni1: 1, jxs_gju1: 1, jxs_gpo1: 1, jxs_sas1: 2, jxs_gsn1: 1, jxs_hgs1: 1, jxs_dsj1: 1, jxs_ysy1: 1, jxs_chu1: 1, jxs_yus1: 1, jxs_yud1: 1, jxs_yjg1: 1, jxs_gak1: 1, jxs_hnj1: 3, jxs_gjr1: 1, jxs_chs1: 2, jxs_cho1: 1, jxs_gjc1: 1, jxs_gjj1: 1, jxs_gjg1: 1, jxs_yug1: 2, jxs_hgn1: 1, jxs_gyk1: 1, jxs_gyh1: 1, jxs_bsy1: 1, jxs_yhm1: 1, jxs_gbo1: 3, jxs_sai1: 1, jxs_wrt1: 1, jxs_skj1: 1, jxs_shw1: 1, jxs_tbg1: 2, jxs_ssd1: 1, jxs_ssu1: 1, jxs_sjh1: 1, jxs_ssl1: 1, jxs_ysu1: 1, jxs_yhy1: 1, jxs_yhd1: 1, jxs_geu1: 2, jxs_wgs1: 1, jxs_ghw1: 1, jxs_dbj1: 1, jxs_ssk1: 1, jxs_gkp1: 1, jxs_ngy1: 2, jxs_yjs1: 3, jxs_dbe1: 1, jxs_ghj1: 1, jxs_wbt1: 2, jxs_dbg1: 1, jxs_hjs1: 2, jxs_yhp1: 1, jxs_sbu1: 2, jxs_csg1: 1, jxs_yhg1: 1, jxs_mwh1: 1, jxs_yhk1: 1, jxs_kws1: 2, jxs_wre1: 1, jxs_wg11: 1, jxs_wrr1: 1, jxs_jrg1: 1, jxs_sdo1: 1, jxs_sdm1: 1, jxs_swd1: 1, jxs_swl1: 1, jxs_snb1: 2, jxs_hwb1: 1, jxs_jys1: 1, jxs_swb1: 4, jxs_drw1: 1, jxs_mda1: 1, jxs_nbs1: 1, jxs_ssi1: 1, jxs_ssw1: 1, jxs_hjk1: 1, jxs_osn1: 2, jxs_brs1: 1, jxs_ssb1: 1, jxs_jyr1: 1, jxs_asb1: 1, jxs_ktx1: 2, jxs_cjb1: 2, jxs_wga1: 1, jxs_cjs1: 2, jxs_nmi1: 2, jxs_gyd1: 1, jxs_gbk1: 1, jxs_gle1: 1, jxs_ghi1: 1, jxs_pgi1: 1, jxs_sdh1: 1, jxs_gks1: 1, jxs_brc1: 2, jxs_sdi1: 1, jxs_bru1: 1, jxs_hyh1: 2, jxs_smk1: 2, jxs_cdb1: 2, jxs_sjr1: 1, jxs_heo1: 1, jxs_nas1: 1, jxs_yij1: 1, jxs_yjb1: 1, jxs_hes1: 2, jxs_cri1: 1, jxs_bdm1: 1, jxs_gyn1: 1, jxs_gyb1: 1, jxs_bdg1: 1, jxs_ys31: 1, jxs_ss31: 1, jxs_dso1: 1, jxs_ssj1: 3, jxs_sb1: 1, jxs_md1: 1, jxs_jm1: 1, jxs_ci1: 1, jxs_bd1: 2, jxs_wc3: 1, jxs_ds1: 2, jxs_gd1: 1, jxs_ss1: 1, jxs_ss2: 1, jxs_sj1: 2, jxs_ys2: 1, jxs_sh1: 2, jxs_sg1: 3, jxs_sp1: 1, jxs_s151: 2, jxs_s159: 4, jxs_s339: 2, jxs_n222: 2, jxs_1060k: 4, jxs_s538: 1, jxs_s564: 1, jxs_tc1: 1, jxs_tc2: 1, jxs_ys1: 1, jxs_1060: 3, jxs_1020: 3, jxs_1020k: 4, jxs_303: 2, jxs_839: 2, jxs_1021: 2, x31: 1, x41: 1, x41s: 1, x41c: 1, x42c: 2, x22: 2, x42: 2, x42s: 2, x43: 3, s31: 3, s41: 4, f22: 2, f22k: 2 };   // 경로 차로 수 (그림 밖으로 잘린 차로 포함)
  const JX2_BOARD = { l: [0.08, 0.113, 0.47, 0.353], r: [0.53, 0.113, 0.92, 0.353] };     // tools/jx_scene2.py boards_vis()
  const jx2Key = (s) => (/^jxs_/.test(s) ? s : 'jx2_' + s);   // v298: 곳마다 그림은 picks 이름 그대로 (jxs_1060_day)
  const jxHas2 = (s) => !!(ICON_PICKS[jx2Key(s) + '_day'] && ICON_PICKS[jx2Key(s) + '_night']);
  const jxSpotStay = (s) => /^jxs_/.test(s) && !!JX2_LANES[s] && JX2_LANES[s][0][2] === 1;   // 곳마다 그림 중 경로가 본선(1020k)
  const jxGoR = (s) => (JX2_LANES[s] ? !(s[0] === 's' || s === 'f22k' || jxSpotStay(s)) : JX_GO_R[s]);   // f22k: 경로가 왼쪽(곧게 가는) 두 차로
  // 1판 그림의 차로 글자 자리에 차로 폭·기울기 (tools/jx_scene.py: F 655, 눈높이 7.5m, 글자 줄 Z 8.9m)
  const jxV1Lane = (p) => { const X = (p[0] - 0.5) * 1536 * 8.9 / 655.36; return [0.173, Math.round(Math.atan(X / 7.5) * 1800 / Math.PI) / 10]; };
  // 이 갈림의 차로 구성: { T 곧게 가는 차로, E 나가는 차로, stay 경로가 본선, fork 비슷한 두 갈래, sub [왼쪽, 오른쪽] 출구 안 다시 갈림, bus 본선 버스 차로(왼쪽부터) }
  //   정밀도로지도 단면: 나가는 차로 = 출구 쪽 글자만 있는 차로 (같이 쓰는 'SR' 은 곧게 가는 차로 — 네이버 기흥IC '대전' 4 + '기흥' 2 = 'S|S|S|SR|R|R')
  function jxConfig(j, g) {
    if (!j) return null;
    g = g || nav.next;
    const ln = jxLaneAt(g);
    if (ln) {
      const L = ln.lanes.map((m) => String(m));
      if (ln.M === 'S') {
        const ex = L.filter((m) => !/S/.test(m)).length, T = L.length - ex;
        return { T, E: Math.max(1, ex), stay: true, bus: L.slice(0, T).map((m, i) => (isBusLane(m) ? i : -1)).filter((i) => i >= 0), src: 'hd' };
      }
      const ex = L.filter((m) => m.indexOf(ln.M) >= 0 && m.indexOf('S') < 0).length, E = Math.max(1, ex || ln.ok.length);
      return { T: L.length - E, E, stay: false, side: jxSideBefore(g), src: 'hd' };
    }
    if (j.kind === 'main') return { T: 3, E: 1, stay: true, src: '' };
    const ol = jxOsmLanes(g);
    if (ol) {
      const fork = j.kind === 'fork' && ol.other <= 2 && ol.go <= 2;
      // v292: 갈림길 그림(f22·f22k)은 2 + 2 = 네 차로 — 두 갈래를 더해 네 차로가 안 되면(1 + 1 등) 그리지 않는다
      return Object.assign({ T: ol.other, E: ol.go, stay: false, fork, few: fork && ol.other + ol.go < 4, sub: ol.sub, side: jxSideBefore(g), src: 'osm' }, fork ? jxForkGeo(j, g) : {});
    }
    // v292: 들어오는 길이 세 차로 이하(OSM lanes)면 2 + 2 갈림길 그림을 쓰지 않는다 (예전 갈림 그림 junc_fork — 차로 수를 그리지 않음)
    // v293 (부모 세션 — 쪽지 09:04 '2차선인데 4차선'): 차로 수를 모르는 일반도로 갈림·연결로 안 갈림도 2 + 2 를 그리지 않는다 (모르는 차로 수를 그리지
    //   않는다). 고속도로 본선 갈림(들어오는 길이 motorway: junc_dest m 이고 l 아님)과 네이버와 맞춘 곳(JX_FORK22)은 그대로
    if (j.kind === 'fork') {
      const n = jxInLanes(g), sp = juncSplitAt(g), ex = (sp && sp.r.ex) || {};
      const few = n ? n < 4 : !((ex.m && !ex.l) || jxFork22At(g));
      return Object.assign({ T: 2, E: 2, stay: false, fork: true, few, src: n ? 'osm-in' : ex.m && !ex.l ? 'main' : '' }, jxForkGeo(j, g));
    }
    // v292 (부모 세션 09:04 '2차선인데 4차선 팝업'): 갈래 하나만 차로 수를 알면 그 수를, 곧게 가는 갈래를 모르면 들어오는 길의 차로 수(OSM lanes)를
    //   넘지 않게 — 모를 때만 고속도로 4 · 아니면 3
    const pl = jxPartLanes(g), cap = jxInLanes(g);
    const T = pl.other || Math.min(j.hwy ? 4 : 3, cap || 9);
    return { T, E: pl.go || 1, stay: false, side: jxSideBefore(g), src: pl.other || pl.go ? 'osm-part' : cap ? 'osm-in' : '' };
  }
  // v293: 차로 수를 몰라도 네이버가 2 + 2 로 그리는 것을 같은 자리에서 본 갈림 (at: junc_dest 갈림점, h: 들어오는 방향)
  const JX_FORK22 = [
    { at: [37.514235, 127.15186], h: 5, why: "네이버 서하남교차로 '강동' — 왼쪽 두 차로 곧게, 오른쪽 두 차로 비킴 (v260 부모 세션)" },
  ];
  function jxFork22At(g) {
    const s = juncSplitAt(g);
    return !!(s && JX_FORK22.some((c) => angleDiff(c.h, s.r.h) <= 45 && haversine(s.r, { lat: c.at[0], lng: c.at[1] }) <= 60));
  }
  // v292: 이 갈림점의 들어오는 길 차로 수 (junc_dest 'i', 갈림 바로 앞 OSM lanes). 모르면 null
  function jxInLanes(g) {
    const s = juncSplitAt(g), n = s && s.r.ex ? Math.floor(+s.r.ex.i) : 0;
    return n > 0 ? n : null;
  }
  // v292: 갈래 차로 수를 하나만 알 때 — { go: 경로 갈래, other: 다른 갈래 합 } (모르면 0)
  function jxPartLanes(g) {
    const s = juncSplitAt(g), L = s && s.r.lanes;
    if (!L || L.length !== s.r.br.length) return { go: 0, other: 0 };
    const others = L.filter((n, i) => i !== s.go);
    return { go: L[s.go] > 0 ? L[s.go] : 0, other: others.every((n) => n > 0) ? others.reduce((a, n) => a + n, 0) : 0 };
  }
  const jxSideBefore = (g) => { const x = jxSideExit(g); return !!(x && x.before); };   // 옆 연결로 그림(x41s·x42s)은 이미 갈라진 출구만
  // v260 (부모 세션, 네이버 서하남교차로): 갈림길은 대칭 Y 가 아니다 — 한 무리는 곧게, 다른 무리가 멀리서 비킨다. OSM 갈래 끝이 들어오는
  //   방향에서 덜 꺾인 쪽이 곧게 가는 무리. 경로가 곧게 가는 쪽이면 f22k, 비키는 쪽이면 f22. 비키는 무리가 왼쪽이면 그림을 뒤집는다(forkMir).
  //   갈림점 자료가 없으면 경로가 안내 쪽으로 비키는 것으로 (예전 갈림길 그림과 같은 칠)
  function jxForkGeo(j, g) {
    const s = juncSplitAt(g);
    if (!s || s.r.br.length < 2) return { straight: false, forkMir: !!j.left };
    const rb = routeBearingAt(Math.max(0, s.at - 30), s.at);
    if (rb === null) return { straight: false, forkMir: !!j.left };
    // 갈래마다 200m 자리(없으면 끝)의 꺾임 — 바로 앞 80m 는 두 갈래가 붙어 있어 차이가 작다
    const ang = s.r.br.map((b) => { const p = b.pts[Math.min(1, b.pts.length - 1)]; return ((bearing(s.r, p) - rb + 540) % 360) - 180; });
    const oi = s.r.br.findIndex((b, i) => i !== s.go);
    const straight = Math.abs(ang[s.go]) < Math.abs(ang[oi]);
    return { straight, forkMir: straight ? ang[oi] < 0 : ang[s.go] < 0, forkAng: [Math.round(ang[s.go]), Math.round(ang[oi])] };
  }
  function jx2ShapeOf(c) {
    if (c.stay) return c.T >= 4 ? 's41' : 's31';
    if (c.fork) return c.few ? 'f11' : c.straight ? 'f22k' : 'f22';   // v292 f11: 차로가 넷이 안 되는 갈림 — 2판 그림 없음
    if (c.T <= 2 && c.E === 1) return 'x21';   // v292: 곧게 가는 차로 둘 이하 + 출구 1 — 2판 그림이 아직 없다 (예전 2차로 그림 junc_ramp 로)
    if (c.E >= 3) return 'x43';
    if (c.E === 2) return c.T >= 3 ? (c.side ? 'x42s' : 'x42') : 'x22';
    return c.T >= 4 ? (c.side ? 'x41s' : 'x41') : 'x31';
  }
  // 2판 그림이 있으면 그 모양 (차로 수가 가장 가까운 2판 그림까지), 없으면 null — renderJunction 은 1판(jxShape)으로
  const JX2_NEAR = { x43: ['x43', 'x42'], x42: ['x42', 'x43', 'x22'], x42s: ['x42s', 'x42'], x22: ['x22', 'x42'], x41: ['x41', 'x31'], x41s: ['x41s', 'x41'], x31: ['x31', 'x41'],
    s41: ['s41', 's31'], s31: ['s31', 's41'], f22: ['f22', 'x22'], f22k: ['f22k'], x21: ['x21'], f11: ['f11'], x41c: ['x41c', 'x41'], x42c: ['x42c'] };
  // v293 (운전자 '신갈JC원주는 왼쪽처럼 보여주는게 더 좋아보이는데', '바로 오른쪽 커브길인데 두개다 직진처럼 그려놓은'): 네이버가 출구를 고어 바로 뒤에서
  //   급하게 오른쪽으로 휘게 그리는 곳 — 네이버와 같은 자리에서 맞춘 곳만 (OSM 연결로는 200m 안에서 5° 밖에 안 꺾여 자료로는 가를 수 없다).
  //   at: 갈림점(junc_dest 줄), h: 들어오는 방향. 4 + 1 그림(x41)을 쓰는 곳에서 x41c 로
  //   v296 side (부모 세션 · keys 운전자 거리뷰 '연결로는 초록 원주 · 분홍 인천 두 차로로 나가 다시 갈린다'): 고어 뒤 회색 둘째 차로에 다른 갈래 이름.
  //   경로(원주)만 칠하고 그 차로는 회색 그대로, 글자만 — 자리는 고른 그림마다 (그림 비율 x, 보이는 띠 y). 그림을 바꾸면 그 그림 자리를 새로 잰다
  const JX_CURVE = [
    { at: [37.295386, 127.103562], h: 180, why: "네이버 경부 하행 신갈분기점 '원주, 인천' 338m (keys 2026-11-28, naver-fork-straight-2026-11-28/신갈JC_하행_원주_338_152.png)",
      side: { names: ['인천'], go: '원주', w: 0.09, sk: 38,
        at: { 'jx2_x41c_day__sunburst26e__1.webp': [0.775, 0.625], 'jx2_x41c_night__sunburst26e__1.webp': [0.78, 0.645] } },
      // v297 (운전자 거리뷰 '출구 두 차로로'): 출구 두 차로 그림(x42c)이 있으면 그것 — 왼쪽 원주(초록 유도선) · 오른쪽 인천(분홍). 경로 차로만 칠한다
      two: { shape: 'x42c', names: [['원주'], ['인천']], colors: ['g', 'p'] } },
  ];
  function jxCurveRow(g) {
    const s = juncSplitAt(g);
    return (s && JX_CURVE.find((c) => angleDiff(c.h, s.r.h) <= 45 && haversine(s.r, { lat: c.at[0], lng: c.at[1] }) <= 60)) || null;
  }
  const jxCurveAt = (g) => !!jxCurveRow(g);
  // v297: 안내 g 다음 안내(500m 안, 연결로 안 갈림)가 names 중 어느 쪽인가 — 0·1, 모르면 null
  function jxNextGroup(g, groups) {
    const gi = nav.guides ? nav.guides.indexOf(g) : -1, nx = gi >= 0 ? nav.guides[gi + 1] : null;
    if (!nx || !nav.cum || nav.cum[Math.min(nx.i, nav.cum.length - 1)] - nav.cum[Math.min(g.i, nav.cum.length - 1)] >= 500) return null;
    const k = groups.findIndex((nm) => nm.some((x) => (nx.s || '').indexOf("'" + x) >= 0));
    return k >= 0 ? k : null;
  }
  // v298 곳마다 그림 (부모 세션 '곳마다 그림 만들어' — 운전자가 실제로 지나는 분기점, keys 네이버 330m 낮 2026-11-29 jx-spots/README.md ·
  //   밑그림 승인 review2_spots5 · review2_1020_arrows): 그 갈림점(junc_dest 줄 at, 들어오는 방향 h)에서 경로가 가는 갈래(br: junc_dest 갈래 번호)마다
  //   네이버처럼 그린 그림 jxs_<id>. 낮·밤 그림이 다 있을 때만 모양 그림 대신.
  //   lanes: 차로마다 글자(왼쪽부터) — 갈래 색 키(g·p)마다 다르면 { g, p, def }.
  //   cols: 경로 갈래 안 차로 색('_ggn' 처럼, 그림 파일 이름). 이 갈림의 색깔 유도선 색(keys: 1060 · 1020 둘 다 네이버와 같음)으로 고르고,
  //     모르면 다음 안내(500m 안) 방면(next)으로, 그것도 모르면 경로 차로 모두 한 색 (예전 규칙).
  //   boards: 그림 표지판 자리 (l 본선 쪽 · r 출구 쪽, 보이는 띠 비율, null 이면 그 표지 없음).
  //   sign: 그 자리 표지 글자를 네이버대로 [이름들, 노선 번호, 화살표 'r' ↱ · 'ur' ↗ · 'dr' ↘ · 's' ↑ · 'd' ↓]
  const JXB = (x0, x1) => [x0, 0.113, x1, 0.353];
  const JXS_1020_P = [['서울'], ['서울'], ['서울'], ['서울'], ['일산', '안양'], ['구리', '성남'], ['구리', '성남']];
  const JX_SPOT = [
    { id: 1060, at: [37.28315, 127.10385], h: 360, why: "네이버 신갈분기점 북행 '인천, 원주' 355m(원주 길) · 313m(인천 길): 본선 서울 4 + 출구 인천·인천·원주, 표지 2",
      br: { 1: { pic: 'jxs_1060', lanes: [['서울'], ['서울'], ['서울'], ['인천'], ['인천'], ['원주']], cols: { p: 'nnp', g: 'ggn' },
        next: [['원주', 'p'], ['인천', 'g']], sign: { l: [['서울'], 1, 'd'], r: [['인천', '원주'], 50, 'ur'] },
        // v299 (운전자가 네이버 그림의 '원주'를 가리키며 '네이버처럼 저렇게 글씨가 나와줘야지'), v300 ('1번처럼만'): 원주 차로 글자는 네이버처럼 바닥에 칠한 글씨 (skewX 52°)
        rot: { 5: 52 }, at: { 5: [0.895, 0.80, 0.68] } },   // v315: 차로 여섯이 되어 원주는 다섯째(0부터)   // v320 원주 글자는 원주 차로 한가운데(겹선 오른쪽)에 조금 작게
        // v312 서울 유지 (네이버 652~129m: 서울 4 파랑 + 인천 인천 원주 회색, 표지 '1 서울 ↓↓↓' · '50 인천 원주 ↗') — 같은 모양 본선 그림 jxs_1060k (낮 sunburst 2 · 밤 flare 1)
        0: { pic: 'jxs_1060k', lanes: [['서울'], ['서울'], ['서울'], ['서울'], ['인천'], ['인천'], ['원주']], sign: { l: [['서울'], 1, 'd'], r: [['인천', '원주'], 50, 'ur'] },
          boards: { l: [0.128, 0.037, 0.532, 0.245], r: [0.58, 0.037, 0.86, 0.245] } } },
      boards: { l: [0.178, 0.211, 0.551, 0.379], r: [0.571, 0.216, 0.787, 0.375, 1] }, vy: 0.381, lrow: 0.804 },   // v324 판 다섯째 값 = 글자 묶음을 내리는 CSS px ('인천 원주' 한글이 줄 상자 위쪽에 붙어 위 틈이 좁던 것)   // v320 네이버 화면을 따라 칠한 밑그림의 판 · 지평선 · 글자 줄 (고른 낮·밤 그림에서 판 자리 0.5% 안)
    { id: 1020, at: [37.400568, 127.100206], h: 337, why: "네이버 판교분기점 서울TG 쪽 '일산, 구리' 342m(구리 길) · 308m(일산 길) · 서울 352m: 본선 서울 4 + 출구 3, 표지 1",
      br: {
        1: { pic: 'jxs_1020', lanes: { p: JXS_1020_P, def: JXS_1020_P, g: [['서울'], ['서울'], ['서울'], ['서울'], ['일산', '안양'], ['일산', '안양'], ['구리', '성남']] },
          cols: { p: 'npp', g: 'ggn' }, sign: { r: [['수도권제1순환', '고속도로'], 100, 'r'] } },
        0: { pic: 'jxs_1020k', lanes: JXS_1020_P, sign: { r: [['수도권제1순환', '고속도로'], 100, 'r'] }, boards: { l: null, r: [0.586, 0.233, 0.972, 0.439] }, vy: 0.38, lrow: 0.86 } },   // v322 네이버 따라 칠한 밑그림의 판
      boards: { l: null, r: [0.586, 0.233, 0.972, 0.439] }, vy: 0.38, lrow: 0.86 },   // v322 네이버 화면을 따라 칠한 밑그림의 판 · 지평선 · 글자 줄
    { id: 303, at: [37.266801, 127.103695], h: 181, why: "네이버 수원신갈IC 남행 '수원, 신갈' 334m: 본선 대전 4 + 출구 2 (방음벽), 표지 1 가운데",
      br: { 1: { pic: 'jxs_303', lanes: [['대전'], ['대전'], ['대전'], ['대전'], ['수원', '신갈'], ['수원', '신갈']] } },
      boards: { l: null, r: [0.354, 0.15, 0.715, 0.375] }, vy: 0.38, lrow: 0.87 },   // v322 네이버 화면을 따라 칠한 밑그림의 판 · 지평선 · 글자 줄
    { id: 839, at: [37.511727, 127.150406], h: 53, why: "네이버 서하남IC 북동행 '강동, 서하남' 322m: 본선 구리 대전 4 + 출구 2, 표지 2 (둘 다 오른쪽)",
      br: { 1: { pic: 'jxs_839', lanes: [['구리', '대전'], ['구리', '대전'], ['구리', '대전'], ['구리', '대전'], ['강동', '서하남'], ['강동', '서하남']] } },
      boards: { l: [0.449, 0.206, 0.685, 0.411], r: [0.694, 0.2, 0.955, 0.411] }, vy: 0.423, lrow: 0.887 },   // v320 네이버 화면을 따라 칠한 밑그림의 판 · 지평선 · 글자 줄 (고른 낮·밤 그림에서 판 자리 0.5% 안)
    // v306 (운전자 '이게 실제 도로랑 다르면 안돼서 네이버지도를 참고해달라고', 카카오 거리뷰 분홍·초록 유도선): 판교분기점에서 내려온 판교IC 남행 연결로
    { id: 1021, at: [37.3986, 127.099338], h: 184, why: "네이버 판교IC 남행 '대전, 신갈분기점' 654·345·90m: 왼쪽 3 분당·판교·수지 + 오른쪽 2 경로(분홍), 표지 2",
      br: { 0: { pic: 'jxs_1021', lanes: [['분당'], ['판교'], ['수지'], ['부산', '대전'], ['부산', '수원']],
        sign: { l: [['[57]분당', '[23]판교', '수지'], 0, 'r'], r: [['대전#1', '신갈분기점'], 0, 'r'] } } },
      // 표지 자리는 고른 AI 그림(낮 sunburst 1 · 밤 flare 2 — 판 높이가 같은 둘)에서 잰 초록 판: 보이는 띠 0.10~0.33.
      //   나들목 번호 띠 '47 판교'는 네이버처럼 왼쪽(판교IC 출구) 판 위
      boards: { l: [0.27, 0.12, 0.508, 0.408], r: [0.515, 0.174, 0.784, 0.408] }, tab: 'l', vy: 0.44, lrow: 0.91 },   // v322 네이버 화면을 따라 칠한 밑그림의 판 · 지평선 · 글자 줄
    // v311 탄천IC (운전자 '모란 옆길로 빠져서 분당수서간고속도로 들어가기전 탄천 IC 네이버지도 그림 적용' — 네이버 에뮬레이터 2026-12-02 jx_tancheon).
    //   junc_dest 갈림이 없는 일반도로 자리라 안내 지점으로 찾는다 (gp: at = 안내 경로 점, h = 그 앞 경로 방향)
    { id: 'tc1', gp: true, at: [37.432911, 127.123787], h: 265, why: "네이버 산성대로 서행 '탄천IC 직진' 243·96m (밤): 고가 밑 왼쪽 용인 2 · 고어 · 분당(경로 분홍 ↑) · 수서 ↱, 표지 1 '분당 ↑ | ↱ 수서'",
      br: { 0: { pic: 'jxs_tc1', lanes: [['용인'], ['용인'], ['분당'], ['수서']], cols: { b: 'p', p: 'p', g: 'p' }, sign: { l: [['분당'], 0, 's'], r: [['수서'], 0, 'r'] } } },   // v318 새 그림은 분당만 칠한 그림
      // v315 (운전자 12/2 '분당수서 그림이 이상하게 생겼는데'): 밑그림의 '수서' ↱ 를 곧게 세워 다시 그린 그림(낮 sunburst26z 2 · 밤 flare26z 1) —
      //   예전 그림은 AI 가 ↰ 로 그린 것을 좌우만 뒤집어 갈고리처럼 보였다. 표지도 네이버처럼 한 판을 둘로 '분당 ↑ | ↱ 수서'
      // v318 (운전자 12/3 '15번은 완전 네이버처럼 위에서 본 느낌으로'): 네이버 243m 를 처음부터 — 위에서 보고 고가는 앞쪽 멀리 (낮 sunburst26m 1)
      boards: { l: [0.30, 0.175, 0.463, 0.36], r: [0.463, 0.175, 0.625, 0.36] }, blue: true, vy: 0.412, lrow: 0.887 },   // v320 네이버 화면을 따라 칠한 밑그림의 판 · 지평선 · 글자 줄 (고른 낮·밤 그림에서 판 자리 0.5% 안)
    { id: 'tc2', gp: true, at: [37.432622, 127.12093], h: 263, why: "네이버 '탄천IC 오른쪽 도시고속도로 진입' 201·100m: 판교 2 ↑ + 용인(경로 파랑 ↱), 표지 2 '판교 분당내곡로 탄천종합운동장 ↑' · '용인 한국잡월드 분당구청 ↗'",
      // v318 (운전자 12/3 '16번도 위에서 본 느낌으로'): 네이버 201m 를 처음부터 — 넓은 교차로를 위에서 (낮 s55m 1), 표지 '판교 ↑' · '용인 ↘' (작은 판이라 큰 이름만)
      br: { 0: { pic: 'jxs_tc2', lanes: [['판교'], ['판교'], ['용인']], sign: { l: [['판교'], 0, 's'], r: [['용인'], 0, 'dr'] } } },
      boards: { l: [0.485, 0.138, 0.67, 0.301], r: [0.679, 0.138, 0.867, 0.301] }, blue: true, vy: 0.392, lrow: 0.897 },   // v320 네이버 화면을 따라 칠한 밑그림의 판 · 지평선 · 글자 줄 (고른 낮·밤 그림에서 판 자리 0.5% 안)
    // v315 여수사거리 남행 '판교, 성남IC' 오른쪽 고속도로 진입 (운전자 12/2 23:51 네이버 캡처 176m '여기도 이런식으로 좀 설명을 잘 해줬으면 좋겠어 저기 잘봐바').
    //   네이버: 표지 가운데 '③ 이천 광주 ↑' · 오른쪽 '판교 / 100 성남IC ↗', 5 차로 중 맨 오른쪽 연결로 분홍 '성남IC', 차로 ↑↑↑↑ + ↱.
    //   앞의 '여수사거리 … 오른쪽 방향'(29m 앞)은 setRoute 에서 빠지고 이 진입 안내가 그 자리를 맡는다. 바닥 글자는 네이버처럼 분홍 '성남IC' 하나 (곧게 가는 차로는 비움)
    { id: 'ys1', gp: true, at: [37.428991, 127.129273], h: 200, why: "네이버 여수사거리 '판교, 성남IC' 진입 176m (밤): 회색 4 이천·광주 ↑ · 분홍 1 성남IC ↱, 표지 2 '이천 광주 ↑' · '판교 성남IC ↗'",
      // v318 (운전자 12/3 '17번 다시 — 제대로 참고하라니까'): 네이버 176m 를 처음부터 — 표지 영문 병기, 성남IC 화살표 ↘
      br: { 0: { pic: 'jxs_ys1', lanes: [[], [], ['성남IC']], cols: { b: 'p', g: 'p', p: 'p' }, rot: { 2: 24 }, at: { 2: [0.68, 0.90, 0.6] }, sign: { l: [['이천/Icheon', '광주/Gwangju'], 0, 's'], r: [['판교/Pangyo', '성남IC/Seongnam IC'], 100, 'ur'] } } },   // v326 (운전자 '↗로 바꿔') 네이버 '판교 성남IC ↗'
      boards: { l: [0.426, 0.315, 0.645, 0.464], r: [0.724, 0.315, 0.943, 0.464] }, vy: 0.5, lrow: 0.92, loose: true, fsk: 0.85 },   // v320 네이버 화면을 따라 칠한 밑그림의 판 · 지평선 · 글자 줄 (고른 낮·밤 그림에서 판 자리 0.5% 안)
    // v312 운전 기록 출퇴근 길 (운전자 '우리 도로주행 했던 차량들 네이버지도 그림 있는지 없는지 검토 — 있으면 네이버지도꺼 참고해서', 네이버 에뮬레이터 2026-12-02 jx_*).
    //   모두 안내 지점으로 찾는다 (gp). 표지 자리는 고른 낮·밤 그림에서 잰 판
    { id: 's151', gp: true, at: [37.515801, 127.150516], h: 108, why: "네이버 서하남교차로 '수도권제1순환선' 오른쪽 진입 395~92m: 하남 하남 구리 + 판교 판교(파랑), 표지 '하남 ↑' · '100 수도권제1순환선 ↗'",
      br: { 0: { pic: 'jxs_s151', lanes: [['하남'], ['하남'], ['구리'], ['판교'], ['판교']], sign: { l: [['하남'], 0, 's'], r: [['수도권', '제1순환선'], 100, 'dr'] } } },   // v318 네이버 '수도권제1순환선 ↘'
      boards: { l: [0.344, 0.143, 0.538, 0.376], r: [0.542, 0.143, 0.787, 0.376] }, vy: 0.433, lrow: 0.945, fsk: 0.85 },   // v320 네이버 화면을 따라 칠한 밑그림의 판 · 지평선 · 글자 줄 (고른 낮·밤 그림에서 판 자리 0.5% 안)
    { id: 's159', gp: true, at: [37.513808, 127.151712], h: 173, why: "네이버 서하남IC '판교, 송파' 380~41m: 구리 상일 1 + 판교 송파 4(파랑), 표지 '100 구리 상일 ↑' · '100 판교 송파 ↗'",
      br: { 0: { pic: 'jxs_s159', lanes: [['구리', '상일'], ['판교', '송파'], ['판교', '송파'], ['판교', '송파'], ['판교', '송파']], sign: { l: [['구리', '상일'], 100, 's'], r: [['판교', '송파'], 100, 'r'] } } },
      boards: { l: [0.3, 0.135, 0.539, 0.419], r: [0.551, 0.135, 0.85, 0.419] }, vy: 0.45, lrow: 0.91 },   // v322 네이버 화면을 따라 칠한 밑그림의 판 · 지평선 · 글자 줄
    { id: 's339', gp: true, at: [37.407171, 127.098889], h: 257, why: "네이버 판교분기점 남행 '경부고속도로, 대전, 판교' 567~105m: 일산 안양 5 + 대전 판교 2(분홍), 표지 '100 일산 안양 ↑' · '경부고속도로 1 대전 판교 ↗'",
      br: { 0: { pic: 'jxs_s339', lanes: [['일산', '안양'], ['일산', '안양'], ['일산', '안양'], ['일산', '안양'], ['대전', '판교'], ['대전', '판교']], cols: { b: 'pp', p: 'pp', g: 'pp' },
        sign: { l: [['일산', '안양'], 100, 's'], r: [['대전', '판교'], 1, 'r'] } } },
      boards: { l: [0.359, 0.159, 0.597, 0.409], r: [0.601, 0.064, 0.839, 0.409] }, vy: 0.37, lrow: 0.9 },   // v322 네이버 화면을 따라 칠한 밑그림의 판 · 지평선 · 글자 줄
    { id: 'n222', gp: true, hwy: true, at: [37.405227, 127.096932], h: 2, why: "네이버 판교분기점 북행 '구리, 성남' 직진 493~24m (↑): 일산 안양 2 + 구리 성남 2(분홍), 표지 '48A 일산 평촌 ↙' · '48B 구리 성남 ↗'",
      br: { 0: { pic: 'jxs_n222', lanes: [['일산', '안양'], ['일산', '안양'], ['구리', '성남'], ['구리', '성남']], cols: { b: 'p', p: 'p', g: 'p' },
        sign: { l: [['일산', '평촌'], 100, 'ur'], r: [['구리', '성남'], 100, 'ur'] } } },
      boards: { l: [0.284, 0.082, 0.46, 0.366], r: [0.51, 0.082, 0.685, 0.366] }, vy: 0.45, lrow: 0.9 },   // v322 네이버 화면을 따라 칠한 밑그림의 판 · 지평선 · 글자 줄
    { id: 's538', gp: true, at: [37.267729, 127.102783], h: 355, why: "네이버 수원신갈IC 톨게이트 뒤 '오산, 신갈' 226~44m: 수원영통 · 수원흥덕 · 수지 + 신갈(분홍), 표지 '42 수원 수지 ↑' · '오산 신갈 ↗'",
      br: { 0: { pic: 'jxs_s538', lanes: [['수원', '영통'], ['수원', '흥덕'], ['수지'], ['신갈']], cols: { b: 'p', p: 'p', g: 'p' }, sign: { l: [['수원', '수지'], 42, 's'], r: [['오산', '신갈'], 0, 'r'] } } },
      boards: { l: [0.333, 0.124, 0.544, 0.469], r: [0.552, 0.124, 0.775, 0.469] }, vy: 0.423, lrow: 0.845 },   // v320 네이버 화면을 따라 칠한 밑그림의 판 · 지평선 · 글자 줄 (고른 낮·밤 그림에서 판 자리 0.5% 안)
    { id: 's564', gp: true, at: [37.26813, 127.103389], h: 193, why: "네이버 수원신갈IC '수원, 신갈' 260~107m: 연결로 1 + 1 — 오산(동탄) 왼쪽 · 신갈(분홍) 오른쪽, 표지 '오산(동탄) ↙' · '수원 신갈 ↘'",
      br: { 0: { pic: 'jxs_s564', lanes: [['신갈']], cols: { b: 'p', p: 'p', g: 'p' }, sign: { l: [['오산(동탄)'], 0, 'dr'], r: [['수원', '신갈'], 0, 'dr'] } } },   // v318 네이버처럼 ↙ · ↘
      boards: { l: [0.335, 0.173, 0.574, 0.4], r: [0.579, 0.173, 0.79, 0.4] }, vy: 0.412, lrow: 0.907 },   // v320 네이버 화면을 따라 칠한 밑그림의 판 · 지평선 · 글자 줄 (고른 낮·밤 그림에서 판 자리 0.5% 안)
    // v327 (운전자 12/4 '자주 가는 곳부터' — 운전 기록에서 예전 파란 그림이 가장 많이 뜬 곳, 네이버 에뮬레이터 −299 m): 네이버 화면을 따라 칠한 밑그림
    { id: 'sh1', gp: true, at: [37.51407, 127.151741], h: 3, why: "네이버 서하남교차로 '강동' 왼쪽 299m (운전 10회): 강동 2(파랑) 곧게 · 하남 2 오른쪽, 표지 '강동 ↓↓' · '하남 ↓↓'",
      br: { 0: { pic: 'jxs_sh1', lanes: [['강동'], ['강동'], ['하남'], ['하남']], cols: { b: 'bb', g: 'bb', p: 'bb' }, sign: { l: [['강동'], 0, 'd'], r: [['하남'], 0, 'd'] } } },
      boards: { l: [0.294, 0.195, 0.553, 0.383], r: [0.56, 0.195, 0.821, 0.383] }, vy: 0.37, lrow: 0.89 },
    { id: 'sg1', gp: true, at: [37.295056, 127.103514], h: 180, why: "네이버 신갈분기점 남행 '대전' 왼쪽 도로 주행 299m (운전 6회): 버스 1 + 대전 3(파랑) 곧게 · 원주 오른쪽, 표지 '1 대전 ↓↓↓↓' · '50 원주 인천 ↗'",
      br: { 0: { pic: 'jxs_sg1', lanes: [['대전'], ['대전'], ['대전'], ['대전'], ['원주']], cols: { b: 'bbb', g: 'bbb', p: 'bbb' }, sign: { l: [['대전'], 1, 'd'], r: [['원주', '인천'], 50, 'ur'] } } },
      boards: { l: [0.272, 0.122, 0.704, 0.318], r: [0.727, 0.122, 0.984, 0.318] }, tabR: true, vy: 0.32, lrow: 0.89 },
    { id: 'sp1', gp: true, at: [37.477901, 127.13304], h: 217, why: "네이버 송파IC '송파, 위례' 오른쪽 출구 299m (운전 6회): 일산판교 3 · 양재성남 · 위례 + 송파(분홍) 오른쪽, 표지 '3 양재 성남 ↑' · '3 송파 위례 ↗'",
      br: { 0: { pic: 'jxs_sp1', lanes: [['일산', '판교'], ['일산', '판교'], ['일산', '판교'], ['양재', '성남'], ['위례'], ['송파']], cols: { b: 'p', g: 'p', p: 'p' }, at: { 4: [0.755, 0.885, 0.75] },
        sign: { l: [['양재', '성남'], 0, 's'], r: [['송파', '위례'], 0, 'ur'] } } },
      boards: { l: [0.564, 0.259, 0.739, 0.454], r: [0.755, 0.259, 0.954, 0.454] }, vy: 0.3, lrow: 0.915, fsk: 1.4 },   // 좁은 '위례' 차로가 글자 크기를 정해 네이버의 반쯤이었다 — 키우고 '위례'만 따로 (at)
    // v328 (운전자 12/4 '이어서' — 다음 묶음, 네이버 에뮬레이터 같은 경로 −299 m): 네이버 화면을 따라 칠한 밑그림. 판이 하나인 곳은 그 판을 둘로 나눠 쓴다
    { id: 'ds1', gp: true, blue: true, at: [37.647108, 126.902833], h: 88, why: "네이버 동산삼거리 '서울(구파발)' 299m (운전 5회): 고양시청 · 테크노밸리 + 서울 은평 2(흰빛 칠) 곧게, 표지 '← 통일로IC · ↑ 한국지역난방공사 · 서울(구파발) →'",
      br: { 0: { pic: 'jxs_ds1', lanes: [['고양시청'], ['테크노밸리'], ['서울', '은평'], ['서울', '은평']], cols: { b: 'ww', g: 'ww', p: 'ww' }, sign: { l: [['통일로IC'], 0, 'h'], r: [['서울(구파발)'], 0, 'h'] } } },
      boards: { l: [0.31, 0.094, 0.627, 0.344], r: [0.627, 0.094, 0.944, 0.344] }, vy: 0.38, lrow: 0.91, fsk: 2 },   // 차로가 좁아 글자가 네이버보다 훨씬 작았다
    { id: 'gd1', gp: true, at: [37.564999, 127.151779], h: 106, why: "네이버 강동고덕IC '안성' 왼쪽 도로 주행 299m (운전 5회): 세종(초록) 왼쪽 · 포천 2 곧게, 표지 '29 안성 ↓' · '29 포천 ↓'",
      br: { 0: { pic: 'jxs_gd1', lanes: [['세종'], ['포천'], ['포천']], cols: { b: 'g', g: 'g', p: 'g' }, sign: { l: [['안성'], 29, 'd'], r: [['포천'], 29, 'd'] } } },
      boards: { l: [0.281, 0.073, 0.467, 0.281], r: [0.467, 0.073, 0.652, 0.281] }, vy: 0.37, lrow: 0.74 },
    { id: 'ss1', gp: true, at: [37.49315, 127.100131], h: 249, why: "네이버 수서IC '학여울역, 동부간선도로(청담대교)' 오른쪽 299m (운전 5회): 과천 3 곧게 · 서초IC 학여울역(하늘색) 오른쪽, 표지 '1 양재IC 삼성의료원 ↑' · '학여울역 동부간선도로 (청담대교) ↗'",
      br: { 0: { pic: 'jxs_ss1', lanes: [['과천'], ['과천'], ['과천'], ['서초IC', '학여울역']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['양재IC', '삼성의료원'], 1, 's'], r: [['학여울역', '동부간선도로', '(청담대교)'], 0, 'ur'] } } },
      boards: { l: [0.34, 0.185, 0.623, 0.439], r: [0.623, 0.185, 0.949, 0.439] }, vy: 0.45, lrow: 0.87, fsk: 1.4 },
    { id: 'ss2', gp: true, at: [37.493812, 127.097518], h: 306, why: "네이버 수서IC 지나 '수서역' 왼쪽 149m (운전 5회): 수서역(하늘색) 왼쪽 · 학여울역 곧게, 판 하나 '↑ 학여울역 동부간선도로 · ← 수서역'",
      br: { 0: { pic: 'jxs_ss2', lanes: [['수서역'], ['학여울역']], cols: { b: 'b', g: 'b', p: 'b' }, sign: { l: [['수서역'], 0, 'h'], r: [['학여울역', '동부간선도로'], 0, 's'] } } },
      boards: { l: [0.449, 0.2, 0.765, 0.314], r: [0.449, 0.069, 0.765, 0.2] }, vy: 0.4, lrow: 0.88 },   // 네이버 판 하나: 위 '학여울역 동부간선도로 ↑', 아래 '수서역 ←'
    { id: 'sj1', gp: true, blue: true, at: [37.280178, 127.105621], h: 180, why: "네이버 신갈중학교입구오거리 '신갈오거리' 299m (운전 5회): 수지구청 유턴 · 신갈오거리 2(하늘색) 곧게 · 민속촌 오산 수원 2 · 신갈외식타운, 표지 '↑ 신갈오거리' · '수원 신갈IC ↗'",
      br: { 0: { pic: 'jxs_sj1', lanes: [['수지구청'], ['신갈', '오거리'], ['신갈', '오거리'], ['민속촌', '오산'], ['민속촌', '오산'], ['신갈', '외식타운']], cols: { b: 'bb', g: 'bb', p: 'bb' },
        sign: { l: [['신갈오거리'], 0, 's'], r: [['수원', '신갈IC'], 0, 'ur'] } } },
      boards: { l: [0.3, 0.099, 0.59, 0.324], r: [0.59, 0.099, 0.88, 0.324] }, vy: 0.33, lrow: 0.78, fsk: 2 },
    { id: 'ys2', gp: true, blue: true, at: [37.426985, 127.128982], h: 187, why: "네이버 여수사거리 '이천, 광주' 오른쪽 149m (운전 5회): 분당 곧게 · 광주(하늘색) 오른쪽, 표지 '↑ 분당구청 성남시청' · '이천 광주 ↗'",
      br: { 0: { pic: 'jxs_ys2', lanes: [['분당'], ['광주']], cols: { b: 'b', g: 'b', p: 'b' }, sign: { l: [['분당구청', '성남시청'], 0, 's'], r: [['이천', '광주'], 0, 'ur'] } } },
      boards: { l: [0.359, 0.155, 0.643, 0.375], r: [0.645, 0.155, 0.84, 0.375] }, vy: 0.37, lrow: 0.89 },
    // v330 (운전자 '다음 10곳' — 운전 기록에서 한 번 지난 곳, 네이버 에뮬레이터 같은 경로): 네이버 화면을 따라 칠한 밑그림
    { id: 'sb1', gp: true, green: true, at: [37.561996, 126.898418], h: 251, why: "네이버 성산대교북단 '인천공항, 일산' 오른쪽 (운전 1회): 양화대교 2 곧게 · 자유로 일산(하늘색) 오른쪽, 표지 '70 강변북로 (양화대교) ↑' · '인천공항 일산 ↗'",
      br: { 0: { pic: 'jxs_sb1', lanes: [['양화대교'], ['양화대교'], ['자유로', '일산']], cols: { b: 'b', g: 'b', p: 'b' }, sign: { l: [['강변북로', '(양화대교)'], 70, 's'], r: [['인천공항', '일산'], 0, 'ur'] } } },
      boards: { l: [0.31, 0.099, 0.616, 0.344], r: [0.621, 0.099, 0.829, 0.344] }, vy: 0.34, lrow: 0.86, fsk: 2 },   // 네이버 차로 글자가 훨씬 크다
    { id: 'md1', gp: true, green: true, at: [37.530215, 126.890187], h: 107, why: "네이버 목동교 '서부간선도로, 성산대교' 오른쪽 (운전 1회): 양화대교 유턴 · 국회의사당 · 영등포구청 곧게 · 성산대교(하늘색) 오른쪽 · 안양, 표지 '국회의사당 영등포구청 ↑'(멀리) · '1 서부간선도로 안양 ↘'",
      br: { 0: { pic: 'jxs_md1', lanes: [['양화대교'], ['국회의사당'], ['영등포구청'], ['성산대교'], ['안양']], cols: { b: 'b', g: 'b', p: 'b' }, sign: { l: [['국회의사당', '영등포구청'], 0, 's'], r: [['서부간선도로', '안양'], 1, 'dr'] } } },
      boards: { l: [0.34, 0.284, 0.649, 0.365], r: [0.659, 0.31, 0.875, 0.46] }, vy: 0.36, lrow: 0.88, fsk: 1.7 },
    { id: 'jm1', gp: true, green: true, gside: 'r', at: [36.476841, 127.089762], h: 80, why: "네이버 질마교차로 '대전, 공주' 오른쪽 156m (운전 1회): 천안 세종 곧게 · 대전 공주(분홍) 오른쪽 · 상서2리 곧게, 표지 '36 천안 세종 공주IC ↑' · '대전 32 공주 ↗'",
      br: { 0: { pic: 'jxs_jm1', lanes: [['천안', '세종'], ['대전', '공주'], ['상서2리']], cols: { b: 'p', g: 'p', p: 'p' }, sign: { l: [['천안', '세종', '공주IC'], 36, 's'], r: [['대전', '공주'], 32, 'ur'] } } },
      boards: { l: [0.378, 0.091, 0.581, 0.311], r: [0.586, 0.091, 0.77, 0.311] }, vy: 0.32, lrow: 0.87, fsk: 1.9 },
    { id: 'ci1', gp: true, green: true, at: [37.532499, 127.164395], h: 216, why: "네이버 초이IC '구리, 서울' 오른쪽 도로 143m (운전 1회): 세종 판교 곧게 · 구리(분홍) 곧게, 판 하나 '← 29 안성 · 29 서울 ↱'",
      br: { 0: { pic: 'jxs_ci1', lanes: [['세종', '판교'], ['구리']], cols: { b: 'p', g: 'p', p: 'p' }, sign: { l: [['안성'], 29, 'h'], r: [['서울'], 29, 'ur'] } } },
      boards: { l: [0.564, 0.074, 0.712, 0.354], r: [0.712, 0.074, 0.859, 0.354] }, vy: 0.3, lrow: 0.85, fsk: 1.3 },   // 네이버 판 하나를 둘로 나눠 쓴다
    { id: 'bd1', gp: true, green: true, at: [37.225904, 126.954437], h: 30, why: "네이버 봉담IC '과천, 동탄' 오른쪽 157m (운전 1회): 수영리 유턴 · 수원 2 곧게 · 봉담IC 2(초록) 오른쪽으로 크게 휜다, 표지 '43 수원 ↑' · '309 과천 · 동탄 ↗'",
      br: { 0: { pic: 'jxs_bd1', lanes: [['수영리'], ['수원'], ['수원'], ['봉담IC'], ['봉담IC']], cols: { b: 'gg', g: 'gg', p: 'gg' }, sign: { l: [['수원'], 43, 's'], r: [['과천', '동탄'], 309, 'ur'] } } },
      boards: { l: [0.352, 0.223, 0.534, 0.414], r: [0.54, 0.223, 0.764, 0.414] }, vy: 0.4, lrow: 0.87, fsk: 1.4 },
    { id: 'wc3', gp: true, green: true, at: [37.550471, 126.882289], h: 201, why: "네이버 월드컵대교남단 '안양, 노들로' 왼쪽 143m (운전 1회, 방음 터널 안): 노들로 서부간선 안양(초록) 왼쪽 · 양화교 · 올림픽대로 곧게, 판 하나 Y '1 안양 노들로 ↖ · ↗ 88 올림픽대로 양화교'",
      br: { 0: { pic: 'jxs_wc3', lanes: [['노들로', '서부간선', '안양'], ['양화교'], ['올림픽', '대로']], cols: { b: 'g', g: 'g', p: 'g' }, sign: { l: [['안양', '노들로'], 1, 'ur'], r: [['올림픽대로', '양화교'], 88, 'ur'] } } },
      boards: { l: [0.314, 0.081, 0.4815, 0.331], r: [0.4815, 0.081, 0.649, 0.331] }, vy: 0.34, lrow: 0.85, fsk: 1.6 },   // Y 갈림: 왼쪽 판은 거울로 뒤집혀 ↖ (직진 아님)
    // v331 (운전자 '다음 10곳' — 한 번 지난 곳, 네이버 에뮬레이터 같은 경로)
    { id: 'ssj1', gp: true, green: true, at: [37.543464, 127.025637], h: 79, why: "네이버 성수대교분기점 '천호대교, 잠실대교, 청담대교' 왼쪽 도로 156m (운전 1회): 잠실대교 영동대교 3(하늘색) 왼쪽 · 압구정동 성수대교 · 의정부 · 상계동, 판 넷 '천호대교 잠실대교 · 청담대교 영동대교 · 구룡터널 언주로 성수대교 · 동부간선도로 내부순환로' (둘로 묶음)",
      br: { 0: { pic: 'jxs_ssj1', lanes: [['잠실대교', '영동대교'], ['잠실대교', '영동대교'], ['잠실대교', '영동대교'], ['압구정동', '성수대교'], ['의정부'], ['상계동']], cols: { b: 'bbb', g: 'bbb', p: 'bbb' },
        sign: { l: [['천호대교', '잠실대교', '청담대교'], 0, 's'], r: [['성수대교', '동부간선도로'], 0, 's'] } } },
      boards: { l: [0.045, 0.25, 0.477, 0.449], r: [0.479, 0.25, 0.976, 0.449] }, vy: 0.52, lrow: 0.92, fsk: 1.6 },
    { id: 'dso1', gp: true, green: true, at: [36.933324, 127.474811], h: 350, why: "네이버 대소분기점 '평택, 충주' 오른쪽 고속도로 출구 (운전 1회): 동서울 대소 2 · 서평택(초록) 오른쪽, 판 둘 '35 동서울 ↓↓ · 40 평택 충주 ↗' (33A 33B 대소분기점)",
      br: { 0: { pic: 'jxs_dso1', lanes: [['동서울', '대소'], ['동서울', '대소'], ['서평택']], cols: { b: 'g', g: 'g', p: 'g' },
        sign: { l: [['동서울'], 35, 'd'], r: [['평택', '충주'], 40, 'ur'] } } },
      boards: { l: [0.343, 0.147, 0.577, 0.37], r: [0.584, 0.147, 0.854, 0.37] }, vy: 0.4, lrow: 0.86, fsk: 1.5 },
    { id: 'ss31', gp: true, green: true, at: [37.489942, 127.098936], h: 336, why: "네이버 수서IC '가락시장' 오른쪽 300m (운전 1회, 수서역 유턴 뒤): 학여울역 동부간선도로 2 · 수서 경찰서 · 가락시장(하늘색) 오른쪽, 판 둘 '수서IC 1 양재IC ← · 가락시장 ↗'",
      br: { 0: { pic: 'jxs_ss31', lanes: [['학여울역', '동부간선도로'], ['학여울역', '동부간선도로'], ['수서', '경찰서'], ['가락시장']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['양재IC'], 1, 'h'], r: [['가락시장'], 0, 'ur'] } } },
      boards: { l: [0.524, 0.129, 0.685, 0.257], r: [0.725, 0.129, 0.88, 0.257] }, vy: 0.33, lrow: 0.87, fsk: 2 },
    { id: 'bdg1', gp: true, blue: true, at: [37.427872, 127.138068], h: 161, why: "네이버 '분당구청, 성남IC' 오른쪽 (운전 1회): 탄천종합운동장 2 · 성남IC 분당구청(분홍) 오른쪽, 판 둘 '분당테크노파크 탄천종합운동장 돌마로 ↙ · 분당구청 성남IC 경충대로 ↘', 아래 횡단보도",
      br: { 0: { pic: 'jxs_bdg1', lanes: [['탄천종합', '운동장'], ['탄천종합', '운동장'], ['성남IC', '분당구청']], cols: { b: 'p', g: 'p', p: 'p' },
        sign: { l: [['돌마로'], 0, 'dr'], r: [['경충대로'], 0, 'dr'] } } },
      boards: { l: [0.354, 0.079, 0.6, 0.284], r: [0.604, 0.079, 0.814, 0.284] }, vy: 0.3, lrow: 0.68, fsk: 2 },
    { id: 'ys31', gp: true, green: true, at: [37.427467, 127.129587], h: 88, why: "네이버 여수사거리 '서울, 가천대학교, 성남' 오른쪽 (운전 1회): 이천 광주 2 · 서울(하늘색) 오른쪽, 판 둘 '↑ 이천 3 광주' · '서울 3 가천대학교 성남 ↗'",
      br: { 0: { pic: 'jxs_ys31', lanes: [['이천', '광주'], ['이천', '광주'], ['서울']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['이천', '광주'], 3, 's'], r: [['서울', '가천대학교', '성남'], 3, 'ur'] } } },
      boards: { l: [0.354, 0.099, 0.564, 0.349], r: [0.574, 0.099, 0.845, 0.349] }, vy: 0.35, lrow: 0.89 },
    // v332 (운전자 '다음 10곳' — 한 번 지난 곳, 네이버 에뮬레이터 2026-12-08 같은 경로): 네이버 화면을 따라 칠한 밑그림
    { id: 'nas1', gp: true, green: true, at: [36.976045, 127.315556], h: 261, why: "네이버 남안성분기점 '서울, 세종' 오른쪽 142m (운전 1회): 평택 2 · 서울(분홍) 오른쪽, 판 둘 '40 평택 ↓↓ · 29 서울 ↗' (11A 11B 남안성분기점)",
      br: { 0: { pic: 'jxs_nas1', lanes: [['평택'], ['평택'], ['서울']], cols: { b: 'p', g: 'p', p: 'p' },
        sign: { l: [['평택'], 40, 'd'], r: [['서울'], 29, 'ur'] } } },
      boards: { l: [0.289, 0.139, 0.587, 0.332], r: [0.596, 0.139, 0.941, 0.332] }, vy: 0.34, lrow: 0.8, fsk: 1.5 },
    { id: 'yij1', gp: true, green: true, at: [37.248035, 127.250825], h: 357, why: "네이버 용인분기점 '인천, 원주' 오른쪽 160m (운전 1회): 서울 3 · 인천(분홍) 오른쪽, 판 하나 '50 인천 원주 ↗' (15A 15B 용인분기점)",
      br: { 0: { pic: 'jxs_yij1', lanes: [['서울'], ['서울'], ['서울'], ['인천']], cols: { b: 'p', g: 'p', p: 'p' },
        sign: { r: [['인천', '원주'], 50, 'ur'] } } },
      boards: { l: null, r: [0.668, 0.145, 0.965, 0.37] }, vy: 0.3, lrow: 0.88, fsk: 1.3 },
    { id: 'yjb1', gp: true, green: true, at: [37.249283, 127.257133], h: 135, why: "네이버 용인분기점 '인천' 오른쪽 도로 주행 150m (운전 1회): 원주 왼쪽 · 인천(분홍) 가운데, 판 둘 '50 원주 ↖ · 50 인천 ↗' (15A·15B 용인분기점)",
      br: { 0: { pic: 'jxs_yjb1', lanes: [['원주'], ['인천']], cols: { b: 'p', g: 'p', p: 'p' },
        sign: { l: [['원주'], 50, 'ur'], r: [['인천'], 50, 'ur'] } } },
      boards: { l: [0.295, 0.15, 0.5, 0.349], r: [0.51, 0.15, 0.715, 0.349] }, vy: 0.35, lrow: 0.81, fsk: 1.5 },
    { id: 'hes1', gp: true, green: true, at: [37.590659, 126.939709], h: 49, why: "네이버 홍은사거리 '녹번역, 홍제교' 왼쪽 도로 주행 146m (운전 1회): 녹번역 2(하늘색) 왼쪽 · 내부순환로 홍은IC, 내부순환로 고가 밑, 기둥 판 둘 '세검정로' · '세검정로 내부순환로 독립문 홍제역'",
      br: { 0: { pic: 'jxs_hes1', lanes: [['녹번역'], ['녹번역'], ['내부순환로', '홍은IC']], cols: { b: 'bb', g: 'bb', p: 'bb' },
        sign: { l: [['세검', '정로'], 0, 's'], r: [['내부순환로', '독립문', '홍제역'], 0, 's'] } } },
      boards: { l: [0.502, 0.18, 0.6, 0.335], r: [0.606, 0.073, 0.812, 0.4] }, vy: 0.29, lrow: 0.85, fsk: 2 },
    { id: 'cri1', gp: true, green: true, at: [37.566353, 126.663436], h: 175, why: "네이버 청라IC '청라국제도시, 검암·경서' 오른쪽 도로 주행 107m (운전 1회, 청라 요금소 지나서): 김포 강화 · 청라국제도시 검암·경서(분홍) 오른쪽, 판 둘 '김포 강화 ↖ · 청라국제도시 검암·경서 ↗'",
      br: { 0: { pic: 'jxs_cri1', lanes: [['김포', '강화'], ['청라국제도시', '검암·경서']], cols: { b: 'p', g: 'p', p: 'p' },
        sign: { l: [['김포', '강화'], 0, 'ur'], r: [['청라국제도시', '검암·경서'], 0, 'ur'] } } },
      boards: { l: [0.319, 0.104, 0.579, 0.34], r: [0.59, 0.104, 0.854, 0.34] }, vy: 0.38, lrow: 0.83, fsk: 2 },
    { id: 'bdm1', gp: true, green: true, at: [37.226745, 126.955543], h: 54, why: "네이버 봉담IC '과천' 왼쪽 도로 주행 101m (운전 1회): 과천(하늘색) 왼쪽 · 고속도로 오른쪽 두 갈래, 판 둘 '309 과천 ↖ · 400 동탄 ↗'",
      br: { 0: { pic: 'jxs_bdm1', lanes: [['과천'], ['고속도로']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['과천'], 0, 'ur'], r: [['동탄'], 400, 'ur'] } } },
      boards: { l: [0.3, 0.104, 0.557, 0.344], r: [0.563, 0.104, 0.805, 0.344] }, vy: 0.37, lrow: 0.92, fsk: 2 },
    { id: 'gyn1', gp: true, green: true, at: [37.566271, 126.856749], h: 141, why: "네이버 가양대교남단 '가양대교(북쪽)' 왼쪽 도로 주행 107m (운전 1회): 가양대교(초록) 왼쪽 · 강서구청 오른쪽 두 갈래, 판 둘 '70 가양대교 ↖ · 강서구청 ↗'",
      br: { 0: { pic: 'jxs_gyn1', lanes: [['가양대교'], ['강서구청']], cols: { b: 'g', g: 'g', p: 'g' },
        sign: { l: [['가양대교'], 70, 'ur'], r: [['강서구청'], 0, 'ur'] } } },
      boards: { l: [0.284, 0.164, 0.485, 0.335], r: [0.526, 0.164, 0.729, 0.335] }, vy: 0.45, lrow: 0.88, fsk: 2 },
    { id: 'gyb1', gp: true, green: true, at: [37.573978, 126.865356], h: 83, why: "네이버 가양대교북단 '강변북로(성산대교)' 오른쪽 도로 주행 104m (운전 1회): 일산 왼쪽 · 성산대교(분홍) 오른쪽, 판 둘 '일산 인천공항 130 ↖ · 강변북로 (성산대교) 70 ↗'",
      br: { 0: { pic: 'jxs_gyb1', lanes: [['일산'], ['성산대교']], cols: { b: 'p', g: 'p', p: 'p' },
        sign: { l: [['일산', '인천공항'], 130, 'ur'], r: [['강변북로', '성산대교'], 70, 'ur'] } } },
      boards: { l: [0.253, 0.224, 0.464, 0.419], r: [0.506, 0.224, 0.717, 0.419] }, vy: 0.45, lrow: 0.89, fsk: 2 },
    // v333 (운전자 '다음 10곳', 네이버 에뮬레이터 2026-12-08)
    { id: 'cdb1', gp: true, green: true, at: [37.532908, 127.060991], h: 111, why: "네이버 청담대교북단 '분당, 청담대교' 왼쪽 고가차도 진입 142m (운전 1회): 청담대교 2(분홍) 왼쪽으로 올라감 · 구리 · 잠실대교 2, 판 둘 '61 분당 ↖ 청담대교 · 46 70 구리 잠실대교 ↗' (20A 청담대교 북단)",
      br: { 0: { pic: 'jxs_cdb1', lanes: [['청담대교'], ['청담대교'], ['구리'], ['잠실대교'], ['잠실대교']], cols: { b: 'pp', g: 'pp', p: 'pp' },
        sign: { l: [['분당', '청담대교'], 0, 'ur'], r: [['구리', '잠실대교'], 0, 'ur'] } } },
      boards: { l: [0.305, 0.204, 0.585, 0.465], r: [0.592, 0.204, 0.862, 0.465] }, vy: 0.48, lrow: 0.895, fsk: 1.4 },
    { id: 'sjr1', gp: true, blue: true, at: [37.561138, 126.89866], h: 64, why: "네이버 성산대교북단 '정릉, 내부순환로' 왼쪽 고가차도 진입 148m (운전 1회): 내부순환로(분홍) 곧게 고가로 · 왼쪽 홍산로 수색 · 오른쪽 시청 연희IC 3, 파란 판 하나 '정릉 30 내부순환로 ↖ · 마포구청역 ↑ · 마포구청 농수산시장로 ←'",
      br: { 0: { pic: 'jxs_sjr1', lanes: [['홍산로', '수색'], ['내부순환로'], ['시청', '연희IC'], ['시청', '연희IC'], ['시청', '연희IC']], cols: { b: 'p', g: 'p', p: 'p' },
        sign: { l: [['정릉', '내부순환로'], 0, 'ur'], r: [['마포구청역'], 0, 's'] } } },
      boards: { l: [0.39, 0.139, 0.595, 0.395], r: [0.595, 0.139, 0.795, 0.395] }, vy: 0.41, lrow: 0.91, fsk: 2 },
    { id: 'heo1', gp: true, green: true, at: [37.562518, 126.886841], h: 126, why: "네이버 '내부순환로(홍은방면)' 오른쪽 고가차도 진입 143m (운전 1회, 성산대교 분기점): 내부순환로(하늘색) 오른쪽 끝 · 안양 성산대교 · 마포대교 4, 판 하나 '내부순환로 30 (홍은) ↗' (8A 성산대교 분기점)",
      br: { 0: { pic: 'jxs_heo1', lanes: [['안양', '성산대교'], ['마포대교'], ['마포대교'], ['마포대교'], ['마포대교'], ['내부순환로']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { r: [['내부순환로', '(홍은)'], 0, 'ur'] } } },
      boards: { l: null, r: [0.451, 0.189, 0.782, 0.414] }, vy: 0.43, lrow: 0.88, fsk: 1.4 },
    // v334 (운전자 '다음 10곳', 네이버 에뮬레이터 2026-12-08)
    { id: 'hyh1', gp: true, blue: true, at: [37.213854, 126.943913], h: 359, why: "네이버 효행지하차도 '수원, 봉담IC' 왼쪽 지하차도 진입 308~57m (운전 1회): 봉담IC 2(하늘색) 곧게 · 오른쪽 장안대, 파란 판 하나 '천천IC 상리중앙로 ↖ · 수원·봉담IC ↑ · 정남·수기리 최루백로 ↘'",
      br: { 0: { pic: 'jxs_hyh1', lanes: [['봉담IC'], ['봉담IC'], ['장안대']], cols: { b: 'bb', g: 'bb', p: 'bb' },
        sign: { r: [['수원', '봉담IC'], 0, 's'] } } },
      boards: { l: null, r: [0.3, 0.079, 0.734, 0.362] }, vy: 0.375, lrow: 0.92, fsk: 2 },
    { id: 'smk1', gp: true, blue: true, at: [37.427752, 126.915491], h: 38, why: "네이버 삼막지하차도 '신림동' 왼쪽 지하차도 진입 295~56m (운전 1회): 서울 2(하늘색) 왼쪽으로 휨 · 삼막IC · 경인교대, 판 둘 '신림동 ↖ · 인천공항 제2경인고속도로 삼막사 110 ↗' (위에 삼막애견공원 · 경인교대 ↗)",
      br: { 0: { pic: 'jxs_smk1', lanes: [['서울'], ['서울'], ['삼막IC'], ['경인교대']], cols: { b: 'bb', g: 'bb', p: 'bb' },
        sign: { l: [['신림동'], 0, 'ur'], r: [['인천공항', '제2경인고속도로'], 110, 'ur'] } } },
      boards: { l: [0.274, 0.217, 0.505, 0.43], r: [0.513, 0.074, 0.744, 0.43] }, vy: 0.445, lrow: 0.93, fsk: 1.7 },
    // v335 (운전자 '다음 10곳', 네이버 에뮬레이터 2026-12-08)
    { id: 'sdi1', gp: true, green: true, at: [37.557816, 126.894588], h: 25, why: "네이버 성산대교북단 '강변북로(일산)' 오른쪽 도시고속도로 진입 309~44m (운전 1회): 행주대교 1(초록) 곧게 · 왼쪽 내부순환로 · 월드컵경기장, 오른쪽 강변북로 램프, 판 '강변북로(일산) 70 ↗' · '강변북로(한남대교) 70 ↗' (+ 파란 그림 안내판)",
      br: { 0: { pic: 'jxs_sdi1', lanes: [['내부', '순환로'], ['월드컵', '경기장'], ['행주대교'], ['강변북로']], cols: { b: 'g', g: 'g', p: 'g' },
        sign: { l: [['강변북로', '(일산)'], 70, 'ur', 'nf'], r: [['강변북로', '(한남대교)'], 70, 'ur'] } } },
      boards: { l: [0.504, 0.143, 0.692, 0.275], r: [0.63, 0.301, 0.883, 0.479] }, vy: 0.495, lrow: 0.89, fsk: 1.6 },
    { id: 'bru1', gp: true, green: true, at: [37.592821, 126.835485], h: 320, why: "네이버 북로분기점 '운정신도시, 행신·원흥, 제2자유로' 오른쪽 452~56m (운전 1회): 고양시청 3 · 인천공항 2 곧게 · 행신 1(분홍) 오른쪽 램프, 판 '130 인천공항 청라 ↑' · '운정신도시 행신·원흥 제2자유로 ↗'",
      br: { 0: { pic: 'jxs_bru1', lanes: [['고양시청'], ['고양시청'], ['고양시청'], ['인천공항'], ['인천공항'], ['행신']], cols: { b: 'p', g: 'p', p: 'p' },
        sign: { l: [['인천공항', '청라'], 130, 's'], r: [['운정신도시', '행신·원흥', '제2자유로'], 0, 'ur'] } } },
      boards: { l: [0.35, 0.197, 0.636, 0.469], r: [0.636, 0.197, 0.939, 0.469] }, vy: 0.485, lrow: 0.92, fsk: 1.5 },
    { id: 'brc1', gp: true, green: true, at: [37.596870, 126.832285], h: 328, why: "네이버 북로분기점 '인천공항, 청라' 오른쪽 고속도로 진입 450~42m (운전 1회): 일산 고양시청 3 곧게 · 인천공항 청라 2(초록) 오른쪽, 판 '파주(금촌) 고양시청 ↑' · '인천공항 청라 130 ↗' (머리띠 '경인항(김포)' · '북로분기점')",
      br: { 0: { pic: 'jxs_brc1', lanes: [['일산', '고양시청'], ['일산', '고양시청'], ['일산', '고양시청'], ['인천공항', '청라'], ['인천공항', '청라']], cols: { b: 'gg', g: 'gg', p: 'gg' },
        sign: { l: [['파주(금촌)', '고양시청'], 0, 's'], r: [['인천공항', '청라'], 130, 'ur'] } } },
      boards: { l: [0.337, 0.202, 0.542, 0.379], r: [0.546, 0.202, 0.739, 0.379] }, vy: 0.395, lrow: 0.79, fsk: 1.5 },
    { id: 'sdh1', gp: true, green: true, at: [37.556671, 126.893914], h: 26, why: "네이버 성산대교북단 '강변북로(한남대교)' 오른쪽 도시고속도로 진입 307~41m (운전 1회): sdi1 과 같은 자리 — 강변북로 램프 1(분홍) 오른쪽 · 내부순환로 · 월드컵경기장 · 행주대교 곧게, 판 '강변북로(일산) 70 ↗' · '강변북로(한남대교) 70 ↗'",
      br: { 0: { pic: 'jxs_sdh1', lanes: [['내부', '순환로'], ['월드컵', '경기장'], ['행주대교'], ['강변북로']], cols: { b: 'p', g: 'p', p: 'p' },
        sign: { l: [['강변북로', '(일산)'], 70, 'ur', 'nf'], r: [['강변북로', '(한남대교)'], 70, 'ur'] } } },
      boards: { l: [0.504, 0.143, 0.692, 0.275], r: [0.63, 0.301, 0.883, 0.479] }, vy: 0.495, lrow: 0.89, fsk: 1.6 },
    { id: 'gks1', gp: true, blue: true, at: [37.298970, 127.063362], h: 260, why: "네이버 광교상현IC '서울, 광교·상현IC' 오른쪽 고속도로 진입 291~41m (운전 1회): 수원 동수원IC 3 · 한국지역난방공사 곧게 · 용인서울고속도로 1(분홍) 오른쪽 램프, 파란 판 '43 창룡대로 ↑' · '171 용인서울고속도로 ↗' (초록 머리띠 '수원, 동수원IC' · '서울, 광교·상현IC')",
      br: { 0: { pic: 'jxs_gks1', lanes: [['수원', '동수원IC'], ['수원', '동수원IC'], ['수원', '동수원IC'], ['한국지역', '난방공사'], ['용인서울', '고속도로']], cols: { b: 'p', g: 'p', p: 'p' },
        sign: { l: [['창룡대로'], 0, 's'], r: [['용인서울고속도로'], 171, 'ur'] } } },
      boards: { l: [0.346, 0.155, 0.636, 0.379], r: [0.639, 0.155, 0.927, 0.379] }, vy: 0.395, lrow: 0.85, fsk: 1.5 },
    // v336 (운전자 '다음 10곳', 네이버 에뮬레이터 2026-12-08)
    { id: 'gyd1', gp: true, green: true, at: [37.567282, 126.855712], h: 127, why: "네이버 가양대교남단 '강서구청, 가양대교' 오른쪽 도시고속도로 출구 452~45m (운전 1회): 종합운동장·성산대교 염창IC 4 곧게 · 램프 왼갈래 가양대교 1(초록) · 오른갈래 강서구청, 판 '강서구청 · 가양대교 ↗' (머리띠 '가양대교남단')",
      br: { 0: { pic: 'jxs_gyd1', lanes: [['종합운동장', '염창IC'], ['종합운동장', '염창IC'], ['성산대교', '염창IC'], ['성산대교', '염창IC'], ['가양대교'], ['강서구청']], cols: { b: 'g', g: 'g', p: 'g' },
        sign: { r: [['강서구청', '가양대교'], 0, 'ur'] } } },
      boards: { l: null, r: [0.47, 0.172, 0.896, 0.493] }, vy: 0.51, lrow: 0.9, fsk: 1.4 },
    { id: 'gbk1', gp: true, green: true, at: [37.573482, 126.864147], h: 30, why: "네이버 가양대교북단 '강변북로(일산·인천공항·성산대교)' 오른쪽 도시고속도로 진입 305~45m (운전 1회): 수색교 2 곧게 · 가운데 턱 · 일산 · 성산대교 1(분홍) 오른쪽, 판 '강변북로 ↗' + 작은 판 둘",
      br: { 0: { pic: 'jxs_gbk1', lanes: [['수색교'], ['수색교'], ['일산'], ['성산대교']], cols: { b: 'p', g: 'p', p: 'p' },
        sign: { r: [['강변북로'], 0, 'ur'] } } },
      boards: { l: null, r: [0.555, 0.103, 0.746, 0.245] }, vy: 0.325, lrow: 0.81, fsk: 1.4 },
    { id: 'gle1', gp: true, green: true, at: [37.604441, 127.026937], h: 48, why: "네이버 길음 '월곡역, 종암사거리' 오른쪽 도시고속도로 출구 297~48m (운전 1회): 강변북로 마장동 2 · 북부간선로 왼쪽으로 휨 · 화랑로 종암로 1(분홍) 오른쪽, 그림 표지 '강변북로 북부간선도로 ↑ · 월곡역 종암사거리 ↗' (머리띠 '6 길음') — 앱은 판 몸통을 반씩",
      br: { 0: { pic: 'jxs_gle1', lanes: [['강변북로', '마장동'], ['강변북로', '마장동'], ['북부', '간선로'], ['화랑로', '종암로']], cols: { b: 'p', g: 'p', p: 'p' },
        sign: { l: [['강변북로', '북부간선도로'], 0, 's'], r: [['월곡역', '종암사거리'], 0, 'ur'] } } },
      boards: { l: [0.385, 0.15, 0.59, 0.444], r: [0.59, 0.15, 0.795, 0.444] }, vy: 0.46, lrow: 0.88, fsk: 1.4 },
    { id: 'ghi1', gp: true, green: true, at: [37.595997, 126.798661], h: 154, why: "네이버 개화IC '고양, 김포공항' 오른쪽 도시고속도로 출구 453~45m (운전 1회): 강일IC 왼쪽 갈래 · 여의도 곧게 · 김포공항 고양시 1(분홍), 판 셋 '88 강일IC ↑ · 88 여의도 ↑ · 고양 김포공항 ↗' (머리띠 '개화IC')",
      br: { 0: { pic: 'jxs_ghi1', lanes: [['강일IC'], ['여의도'], ['김포공항', '고양시']], cols: { b: 'p', g: 'p', p: 'p' },
        sign: { l: [['여의도'], 88, 's'], r: [['고양', '김포공항'], 0, 'ur'] } } },
      boards: { l: [0.411, 0.215, 0.568, 0.389], r: [0.572, 0.215, 0.762, 0.389] }, vy: 0.405, lrow: 0.85, fsk: 1.4 },
    { id: 'pgi1', gp: true, green: true, at: [37.392766, 127.101677], h: 351, why: "네이버 판교IC '분당, 판교, 수지' 오른쪽 고속도로 출구 297~60m (운전 1회): 서울 4 곧게 (버스 전용 파란 점선) · 램프 왼갈래 판교 1(초록) · 오른갈래 분당, 판 '판교 ↓ · 분당 수지 ↓' — 앱은 판을 반씩",
      br: { 0: { pic: 'jxs_pgi1', lanes: [['서울'], ['서울'], ['서울'], ['서울'], ['판교'], ['분당']], cols: { b: 'g', g: 'g', p: 'g' },
        sign: { l: [['판교'], 0, 'd1'], r: [['분당', '수지'], 0, 'd1'] } } },
      boards: { l: [0.529, 0.168, 0.752, 0.439], r: [0.752, 0.168, 0.975, 0.439] }, vy: 0.455, lrow: 0.93, fsk: 1.3 },
    // v337 (운전자 '다음 10곳', 네이버 에뮬레이터 2026-12-08)
    { id: 'asb1', gp: true, green: true, at: [37.345269, 126.856694], h: 112, why: "네이버 안산분기점 '목포' 오른쪽 449~49m (운전 1회): 원주 2 · 서서울 1 곧게 · 목포 1(분홍) 오른쪽, 판 둘 '50 원주 · 15 서서울 ↓↓↓' · '15 목포 ↗' (머리띠 '안산분기점')",
      br: { 0: { pic: 'jxs_asb1', lanes: [['원주'], ['원주'], ['서서울'], ['목포']], cols: { b: 'p', g: 'p', p: 'p' },
        sign: { l: [['원주#50', '서서울#15'], 0, 'd'], r: [['목포'], 15, 'ur'] } } },
      boards: { l: [0.164, 0.199, 0.68, 0.385], r: [0.713, 0.199, 0.933, 0.385] }, vy: 0.4, lrow: 0.91, fsk: 1.4 },
    { id: 'ktx1', gp: true, green: true, at: [37.646919, 126.74284], h: 299, why: "네이버 킨텍스IC '일산서구청, 킨텍스, 한류월드' 오른쪽 446~56m (운전 1회): 파주 임진각 5 곧게 · 킨텍스 한류월드 2(분홍) 오른쪽, 판 둘 '임진각 · 77 파주 · 이산포IC·킨텍스 ↑' · '일산서구청 · 킨텍스 · 한류월드 ↗' (머리띠 '킨텍스IC')",
      br: { 0: { pic: 'jxs_ktx1', lanes: [['파주', '임진각'], ['파주', '임진각'], ['파주', '임진각'], ['파주', '임진각'], ['파주', '임진각'], ['킨텍스', '한류월드'], ['킨텍스', '한류월드']], cols: { b: 'pp', g: 'pp', p: 'pp' },
        sign: { l: [['임진각', '파주#77', '이산포IC·킨텍스'], 0, 's'], r: [['일산서구청', '킨텍스', '한류월드'], 0, 'ur'] } } },
      boards: { l: [0.348, 0.172, 0.6, 0.414], r: [0.604, 0.172, 0.84, 0.414] }, vy: 0.43, lrow: 0.89, fsk: 1.3 },
    { id: 'cjb1', gp: true, green: true, at: [36.564117, 127.434448], h: 281, why: "네이버 청주분기점 '경부고속도로, 서울, 남이분기점' 오른쪽 451~53m (운전 1회): 대전 2 곧게 · 서울 2(분홍) 오른쪽, 판 둘 '(경부고속도로) 대전 1 · 남청주 ↰' · '(경부고속도로) 서울 1 · 남이분기점 ↗' (머리띠 '17A 청주분기점' · '청주분기점 17B')",
      br: { 0: { pic: 'jxs_cjb1', lanes: [['대전'], ['대전'], ['서울'], ['서울']], cols: { b: 'pp', g: 'pp', p: 'pp' },
        sign: { l: [['대전', '남청주'], 1, 'h'], r: [['서울', '남이분기점'], 1, 'ur'] } } },
      boards: { l: [0.409, 0.159, 0.597, 0.365], r: [0.603, 0.159, 0.795, 0.365] }, vy: 0.38, lrow: 0.92, fsk: 1.4 },
    { id: 'wga1', gp: true, green: true, at: [37.385406, 126.7469], h: 58, why: "네이버 월곶분기점 '영동고속도로, 서창분기점, 부천·인천' 오른쪽 고속도로 진입 454~56m (운전 1회): 안양 연성 3 곧게 · 오른쪽 연결로 부천 1 · 수원 1(분홍), 판 넷 '330 안양 도리분기점' · '330 연성' · '서창분기점 50 부천,인천 ↗' · '수원 서안산 50 ↗' — 앱은 연결로 위 둘만",
      br: { 0: { pic: 'jxs_wga1', lanes: [['안양', '연성'], ['안양', '연성'], ['안양', '연성'], ['부천'], ['수원']], cols: { b: 'p', g: 'p', p: 'p' },
        sign: { l: [['서창분기점', '부천·인천'], 50, 'ur', 'nf'], r: [['수원', '서안산'], 50, 'ur'] } } },
      boards: { l: [0.64, 0.212, 0.795, 0.395], r: [0.812, 0.212, 0.968, 0.395] }, vy: 0.41, lrow: 0.87, fsk: 1.3, tabR: 1 },
    { id: 'cjs1', gp: true, green: true, at: [36.569655, 127.429014], h: 166, why: "네이버 청주분기점 '상주, 보은' 오른쪽 460~60m (운전 1회): 대전 4 곧게 (버스 전용 파란 점선) · 상주 2(분홍) 오른쪽, 판 둘 '1 대전 ↓↓↓↓' · '30 상주 보은 ↗' (머리띠 '34 청주분기점')",
      br: { 0: { pic: 'jxs_cjs1', lanes: [['대전'], ['대전'], ['대전'], ['대전'], ['상주'], ['상주']], cols: { b: 'pp', g: 'pp', p: 'pp' },
        sign: { l: [['대전'], 1, 'd'], r: [['상주', '보은'], 30, 'ur'] } } },
      boards: { l: [0.295, 0.159, 0.621, 0.348], r: [0.628, 0.159, 0.802, 0.348] }, vy: 0.365, lrow: 0.92, fsk: 1.4 },
    { id: 'nmi1', gp: true, green: true, at: [36.594036, 127.423796], h: 328, why: "네이버 남이분기점 '동서울' 오른쪽 449~56m (운전 1회): 서울 3 곧게 (버스 전용 파란 점선) · 중부선 2(분홍) 오른쪽, 판 둘 '1 서울 ↓↓↓' · '35 동서울 ↗' (머리띠 '35 남이분기점')",
      br: { 0: { pic: 'jxs_nmi1', lanes: [['서울'], ['서울'], ['서울'], ['중부선'], ['중부선']], cols: { b: 'pp', g: 'pp', p: 'pp' },
        sign: { l: [['서울'], 1, 'd'], r: [['동서울'], 35, 'ur'] } } },
      boards: { l: [0.289, 0.155, 0.579, 0.323], r: [0.585, 0.155, 0.768, 0.323] }, vy: 0.34, lrow: 0.78, fsk: 1.4 },
    // v338 (새 목록, 네이버 에뮬레이터 2026-12-09)
    { id: 'brs1', gp: true, green: true, at: [37.598956, 126.834437], h: 238, why: "네이버 북로분기점 '서울, 가양대교' 왼쪽 도로 주행 (운전 1회): 연결로 두 차로가 갈림 — 서울 1(초록) 왼쪽 · 파주 1 오른쪽, 판 둘 '77 서울 가양대교 ↖' · '77 파주(금촌) 고양시청 ↗'",
      br: { 0: { pic: 'jxs_brs1', lanes: [['서울'], ['파주']], cols: { b: 'g', g: 'g', p: 'g' },
        sign: { l: [['서울', '가양대교'], 77, 'ur'], r: [['파주(금촌)', '고양시청'], 77, 'ur'] } } },
      boards: { l: [0.295, 0.102, 0.524, 0.299], r: [0.529, 0.102, 0.76, 0.299] }, vy: 0.315, lrow: 0.87, fsk: 1.4 },
    { id: 'ssb1', gp: true, green: true, at: [37.548161, 126.88877], h: 206, why: "네이버 성산대교분기점 '양화대교, 올림픽대로, 공항로' 오른쪽 308~42m (운전 1회): 안양 목동교 3 곧게 · 김포공항 양평동 1(하늘) 오른쪽, 갈림 그림 판 한 장 '안양 목동교 ↑ · 6 양화대교 ← · 올림픽대로 6 공항로 →' — 앱은 그 자리에 경로 쪽 '올림픽대로 · 공항로 ↗'",
      br: { 0: { pic: 'jxs_ssb1', lanes: [['안양', '목동교'], ['안양', '목동교'], ['안양', '목동교'], ['김포공항', '양평동']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { r: [['올림픽대로', '공항로'], 88, 'ur'] } } },
      boards: { l: null, r: [0.446, 0.116, 0.864, 0.41] }, vy: 0.426, lrow: 0.85, fsk: 1.4 },
    { id: 'jyr1', gp: true, green: true, at: [37.615345, 126.796793], h: 35, why: "네이버 자유로분기점 '서울, 행주대교' 오른쪽 고속도로 출구 461~43m (운전 1회): 일산 3 · 파주 1 곧게 · 서울 1(분홍) 오른쪽, 판 둘 '77 파주 · 킨텍스 ↑' · '77 서울 · 행주대교 ↗' (머리띠 '19B 자유로' · '19A 자유로')",
      br: { 0: { pic: 'jxs_jyr1', lanes: [['일산'], ['일산'], ['일산'], ['파주'], ['서울']], cols: { b: 'p', g: 'p', p: 'p' },
        sign: { l: [['파주#77', '킨텍스'], 0, 's'], r: [['서울#77', '행주대교'], 0, 'ur'] } } },
      boards: { l: [0.465, 0.247, 0.626, 0.402], r: [0.649, 0.247, 0.809, 0.402] }, vy: 0.418, lrow: 0.865, fsk: 1.3 },
    // v339 (새 목록 이어서, 네이버 에뮬레이터 2026-12-09)
    { id: 'osn1', gp: true, green: true, at: [36.717954, 127.340223], h: 108, why: "네이버 옥산분기점 '대전' 왼쪽 도로 주행 448~56m (운전 1회): 대전 3 곧게 (첫 차로는 버스 전용 파란 점선 밖, 경로 2 하늘) · 오창 2 오른쪽, 판 둘 '1 대전 ↓↓↓' · '32 동서울 서오창 ↗' (머리띠 '36-2 옥산분기점')",
      br: { 0: { pic: 'jxs_osn1', lanes: [['대전'], ['대전'], ['대전'], ['오창'], ['오창']], cols: { b: 'bb', g: 'bb', p: 'bb' },
        sign: { l: [['대전'], 1, 'd'], r: [['동서울', '서오창'], 32, 'ur'] } } },
      boards: { l: [0.173, 0.224, 0.472, 0.408], r: [0.476, 0.224, 0.67, 0.408] }, vy: 0.424, lrow: 0.91, fsk: 1.4 },
    { id: 'hjk1', gp: true, blue: true, at: [37.603623, 126.815088], h: 36, why: "네이버 '킨텍스, 고양(일산), 행주산성' 오른쪽 방향 308~56m (행주대교 북단, 운전 1회): 고양시청 덕양구청 2 · 능곡역 가양대교 1 곧게 · 오른쪽 연결로 자유로 1 · 성산대교 1(분홍), 파란 갈림 그림 판 한 장 — 앱은 그 자리에 경로 쪽 '고양(일산) · 행주산성 ↗'",
      br: { 0: { pic: 'jxs_hjk1', lanes: [['고양시청', '덕양구청'], ['고양시청', '덕양구청'], ['능곡역', '가양대교'], ['자유로'], ['성산대교']], cols: { b: 'p', g: 'p', p: 'p' },
        sign: { r: [['고양(일산)', '행주산성'], 0, 'ur'] } } },
      boards: { l: null, r: [0.587, 0.092, 0.92, 0.332] }, vy: 0.348, lrow: 0.9, fsk: 1.3 },
    { id: 'nbs1', gp: true, green: true, at: [37.606128, 127.007438], h: 307, why: "네이버 '내부순환도로(홍은·성산)' 왼쪽 방향 293~46m (정릉 고가 밑, 운전 1회): 내부순환로 1(분홍) 왼쪽 연결로 · 북악터널 1 곧게 · 정릉로19길 1 오른쪽, 판 둘 '30 내부순환로 (홍은,성산) ↓' · '21 홍은사거리 ↑ 20 북악터널'",
      br: { 0: { pic: 'jxs_nbs1', lanes: [['내부순환로'], ['북악터널'], ['정릉로19길']], cols: { b: 'p', g: 'p', p: 'p' },
        sign: { l: [['내부순환로', '(홍은,성산)'], 0, 'd1'], r: [['홍은사거리', '북악터널'], 0, 's'] } } },
      boards: { l: [0.312, 0.116, 0.629, 0.392], r: [0.643, 0.116, 0.957, 0.392] }, vy: 0.408, lrow: 0.91, fsk: 1.4 },
    { id: 'ssi1', gp: true, green: true, at: [37.560339, 126.89388], h: 239, why: "네이버 성산대교북단 연결로 '일산' 왼쪽 방향 437~42m (운전 1회): 강변북로 일산 1(초록) 왼쪽 · 월드컵대교 안양 1 오른쪽, 갈림 그림 판 한 장 '일산 ← → 1 안양' — 앱은 그 자리에 경로 쪽 '일산 ↖'",
      br: { 0: { pic: 'jxs_ssi1', lanes: [['강변북로', '일산'], ['월드컵대교', '안양']], cols: { b: 'g', g: 'g', p: 'g' },
        sign: { l: [['일산'], 0, 'ur'] } } },
      boards: { l: [0.353, 0.099, 0.691, 0.362], r: null }, vy: 0.378, lrow: 0.84, fsk: 1.4 },
    { id: 'ssw1', gp: true, green: true, at: [37.561335, 126.890002], h: 313, why: "네이버 성산대교북단 연결로 다음 갈림 '일산' 왼쪽 방향 293~45m (운전 1회): 강변북로 1(초록) 왼쪽 · 월드컵경기장 1 오른쪽, 양쪽이 뾰족한 판 '일산 | 월드컵경기장 1' (화살표 없음 — 판 끝이 화살표)",
      br: { 0: { pic: 'jxs_ssw1', lanes: [['강변', '북로'], ['월드컵', '경기장']], cols: { b: 'g', g: 'g', p: 'g' },
        sign: { l: [['일산'], 0, 'x'], r: [['월드컵경기장'], 0, 'x'] } } },
      boards: { l: [0.345, 0.294, 0.487, 0.426], r: [0.491, 0.294, 0.704, 0.426] }, vy: 0.442, lrow: 0.895, fsk: 1.4 },
    // v340 (새 목록 이어서, 네이버 에뮬레이터 2026-12-09)
    { id: 'mda1', gp: true, green: true, at: [37.531280, 126.886381], h: 284, why: "네이버 '목동아파트, 목동운동장, 오목교' 오른쪽 방향 310~45m (서부간선 목동 구간, 운전 1회): 인천 2 · 신월IC 1 · 목동아파트 1 곧게 · 양천구청 1(하늘색) 오른쪽, 판 넷 '120 인천 ↑↑ · 92 신월IC ↑ · 목동아파트 ↑ · 목동운동장 오목교 ↘' — 앱은 경로 쪽 둘만",
      br: { 0: { pic: 'jxs_mda1', lanes: [['인천'], ['인천'], ['신월IC'], ['목동아파트'], ['양천구청']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['목동아파트'], 0, 's'], r: [['목동운동장', '오목교'], 0, 'dr'] } } },
      boards: { l: [0.51, 0.219, 0.728, 0.387], r: [0.733, 0.219, 0.93, 0.387] }, vy: 0.403, lrow: 0.865, fsk: 1.3 },
    { id: 'swb1', gp: true, green: true, at: [37.525980, 126.752035], h: 8, why: "네이버 서운분기점 '일산, 김포, 인천국제공항(노오지분기점)' 왼쪽 도로 주행 451~59m (운전 1회, 2026-12-09 다시 확인): 일산 계양 4(하늘색) 곧게 · 오른쪽 연결로 서울 1 · 인천 1, 판 둘 '↑ 100 일산 계양' · '경인고속도로 서울 120 인천 ↗' (머리띠 '23 서운분기점')",
      br: { 0: { pic: 'jxs_swb1', lanes: [['일산', '계양'], ['일산', '계양'], ['일산', '계양'], ['일산', '계양'], ['서울'], ['인천']], cols: { b: 'bbbb', g: 'bbbb', p: 'bbbb' },
        sign: { l: [['일산', '계양'], 100, 's'], r: [['서울', '인천'], 120, 'ur'] } } },
      boards: { l: [0.369, 0.185, 0.595, 0.424], r: [0.6, 0.185, 0.835, 0.424] }, vy: 0.44, lrow: 0.9, fsk: 1.4, tabR: 1 },
    { id: 'drw1', gp: true, blue: true, at: [37.627129, 126.858785], h: 38, why: "네이버 '덕양구청, 도래울마을' 오른쪽 방향 308~42m (고양 덕양로, 운전 1회): 원흥역 3 · 이케아 2 곧게 · 도래울 1(초록) 오른쪽 끝, 파란 갈림 그림 판 한 장 '원흥역 ↑ · ← 덕양구청 덕양로 · 도래울마을 덕양로 →' — 앱은 그 자리에 경로 쪽 '도래울마을 · 덕양로 →'",
      br: { 0: { pic: 'jxs_drw1', lanes: [['원흥역'], ['원흥역'], ['원흥역'], ['이케아'], ['이케아'], ['도래울']], cols: { b: 'g', g: 'g', p: 'g' },
        sign: { r: [['도래울마을', '덕양로'], 0, 'h'] } } },
      boards: { l: null, r: [0.324, 0.079, 0.795, 0.395] }, vy: 0.411, lrow: 0.885, fsk: 1.3 },
    { id: 'jys1', gp: true, green: true, at: [37.604625, 126.818632], h: 82, why: "네이버 '가양대교, 행주산성' 오른쪽 도로 주행 298~67m (행주대교 북단 연결로 — hjk1 다음 갈림, 운전 1회): 파주 일산 1 왼쪽 · 서울 성산대교 1(분홍) 곧게, 판 둘 '↖ 자유로(문산) · 77 파주(금촌) 킨텍스' · '자유로(서울) ↗ · 가양대교 77 행주산성' (77 은 국도 표지라 번호 없이)",
      br: { 0: { pic: 'jxs_jys1', lanes: [['파주', '일산'], ['서울', '성산대교']], cols: { b: 'p', g: 'p', p: 'p' },
        sign: { l: [['자유로(문산)', '파주(금촌)', '킨텍스'], 0, 'ur'], r: [['자유로(서울)', '가양대교', '행주산성'], 0, 'ur'] } } },
      boards: { l: [0.319, 0.125, 0.569, 0.378], r: [0.579, 0.125, 0.814, 0.378] }, vy: 0.394, lrow: 0.885, fsk: 1.4 },
    // v353 서울 투어 첫 회 (2026-12-16): 안 다닌 서울 길을 에뮬레이터 네이버 앱으로 달려, 네이버가 확대 그림을 띄우는데 우리는 옛 그림·그림 없음이던 곳
    { id: 'sdo1', gp: true, green: true, at: [37.546043, 126.887490], h: 11, why: "네이버 성산대교분기점 '올림픽대로(종합운동장·김포공항), 공항로' 오른쪽 방향 344~39m (서울 투어 2026-12-16, 성산대교 남단): 성산대교 2 곧게 · 김포공항 1(분홍) 오른쪽 끝이 오른쪽으로 굽어 나감, 판 한 장 '88 올림픽대로 (종합운동장, 김포공항) 동(E) 서(W) · 6 공항로 ↘'",
      br: { 0: { pic: 'jxs_sdo1', lanes: [['성산대교'], ['성산대교'], ['김포공항']], cols: { b: 'p', g: 'p', p: 'p' },
        sign: { r: [['올림픽대로', '(종합운동장·김포공항)', '공항로'], 0, 'dr'] } } },
      boards: { l: null, r: [0.425, 0.074, 0.8, 0.37] }, vy: 0.38, lrow: 0.8, fsk: 1.3 },
    { id: 'sdm1', gp: true, green: true, at: [37.545908, 126.887174], h: 300, why: "네이버 성산대교분기점 '안양, 목동교' 오른쪽 방향 297~99m (서울 투어 2026-12-16, 올림픽대로 연결로): 양화교 김포공항 3 곧게 · 안양 목동교 1(하늘색) 오른쪽으로 굽어 나감, 판 한 장 '안양 1 · 목동교 ↗' (1 은 국도 표지라 번호 없이)",
      br: { 0: { pic: 'jxs_sdm1', lanes: [['양화교', '김포공항'], ['양화교', '김포공항'], ['양화교', '김포공항'], ['안양', '목동교']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { r: [['안양', '목동교'], 0, 'ur'] } } },
      boards: { l: null, r: [0.56, 0.104, 0.935, 0.419] }, vy: 0.4, lrow: 0.885, fsk: 1.3 },
    { id: 'swd1', gp: true, green: true, at: [37.543313, 126.892160], h: 305, why: "네이버 성산대교분기점 '월드컵대교, 성산대교' 오른쪽 방향 329~44m (서울 투어 2026-12-16, 노들로 서행): 김포공항 양화교 3 곧게 · 월드컵경기장 성산대교 1(초록) · 한강시민공원 1 오른쪽, 판 둘 '✈ 김포공항 ↖' · '월드컵대교 성산대교 ↗'",
      br: { 0: { pic: 'jxs_swd1', lanes: [['김포공항', '양화교'], ['김포공항', '양화교'], ['김포공항', '양화교'], ['월드컵', '경기장', '성산대교'], ['한강', '시민공원']], cols: { b: 'g', g: 'g', p: 'g' },
        sign: { l: [['김포공항'], 0, 'ur'], r: [['월드컵대교', '성산대교'], 0, 'ur'] } } },
      boards: { l: [0.31, 0.115, 0.529, 0.289], r: [0.564, 0.115, 0.784, 0.289] }, vy: 0.3, lrow: 0.84, fsk: 1.6 },
    { id: 'swl1', gp: true, green: true, at: [37.544279, 126.890570], h: 306, why: "네이버 성산대교분기점 '월드컵대교' 왼쪽 방향 110~29m (서울 투어 2026-12-16, swd1 바로 다음 갈림): 월드컵경기장 1(초록) 왼쪽 · 성산대교 1 오른쪽, 판 둘 '월드컵대교 ↖' · '성산대교 ↗'",
      br: { 0: { pic: 'jxs_swl1', lanes: [['월드컵', '경기장'], ['성산', '대교']], cols: { b: 'g', g: 'g', p: 'g' },
        sign: { l: [['월드컵대교'], 0, 'ur'], r: [['성산대교'], 0, 'ur'] } } },
      boards: { l: [0.305, 0.09, 0.529, 0.31], r: [0.537, 0.09, 0.765, 0.31] }, vy: 0.34, lrow: 0.9, fsk: 0.8 },
    { id: 'swl1a', gp: true, green: true, at: [37.543656, 126.891669], h: 307, why: "성산대교분기점 '월드컵대교' 왼쪽 방향 — 길 자료에 같은 안내가 120m 앞에 한 번 더 있다 (swd1 58m 뒤). 네이버는 둘을 한 안내·한 그림으로 띄워 swl1 그림을 같이 씀 (서울 투어 2026-12-16)",
      br: { 0: { pic: 'jxs_swl1', lanes: [['월드컵', '경기장'], ['성산', '대교']], cols: { b: 'g', g: 'g', p: 'g' },
        sign: { l: [['월드컵대교'], 0, 'ur'], r: [['성산대교'], 0, 'ur'] } } },
      boards: { l: [0.305, 0.09, 0.529, 0.31], r: [0.537, 0.09, 0.765, 0.31] }, vy: 0.34, lrow: 0.9, fsk: 0.8 },
    { id: 'snb1', gp: true, green: true, at: [37.552410, 126.900713], h: 313, why: "네이버 성산대교북단 '내부순환로' 오른쪽 고가차도 진입 312~111m (서울 투어 2026-12-16, 강변북로 서행): 자유로 4 곧게 · 내부순환로 2(하늘색) 오른쪽으로 굽어 올라감, 판 한 장 '내부순환로 30 ↗' (30 은 서울 도시고속 번호라 번호 없이)",
      br: { 0: { pic: 'jxs_snb1', lanes: [['자유로'], ['자유로'], ['자유로'], ['자유로'], ['내부순환로'], ['내부순환로']], cols: { b: 'bb', g: 'bb', p: 'bb' },
        sign: { r: [['내부순환로'], 0, 'ur'] } } },
      boards: { l: null, r: [0.449, 0.099, 0.869, 0.395] }, vy: 0.4, lrow: 0.9, fsk: 1.8 },
    { id: 'hwb1', gp: true, green: true, at: [37.604659, 127.045384], h: 55, why: "네이버 하월곡IC '북부간선도로(구리·월릉IC)' 오른쪽 고가차도 진입 332~132m (서울 투어 2026-12-16, 화랑로 동행 고가 밑 교차로): 석계역 · 태릉 · 석관동 3 곧게 · 북부간선도로 1(분홍) 이 교차로를 지나 고가 진입로로, 판 한 장 갈림 그림 '태릉 돌곶이역 ↑ · 북부간선도로 (구리·월릉IC) ↗' — 앱은 그 자리에 경로 쪽만",
      br: { 0: { pic: 'jxs_hwb1', lanes: [['석계역'], ['태릉'], ['석관동'], ['북부간선', '도로']], cols: { b: 'p', g: 'p', p: 'p' },
        sign: { r: [['북부간선도로', '(구리·월릉IC)'], 0, 'ur'] } } },
      boards: { l: null, r: [0.399, 0.079, 0.739, 0.354] }, vy: 0.37, lrow: 0.865, fsk: 1.5 },
    // v354 서울 투어 첫 회 둘째 묶음: 동부간선도로 월릉교 둘레 세 곳 · 중랑교
    { id: 'wre1', gp: true, green: true, at: [37.611221, 127.070430], h: 183, why: "네이버 월릉교 '의정부, 태릉·강릉' 왼쪽 도로 주행 (서울 투어 2026-12-16, 북부간선도로에서 동부간선도로로): 의정부 1(하늘색) 왼쪽으로 굽어 내려감 · 강변북로 중랑교 1 곧게, 판 둘 '20 의정부 · 태릉·강릉 ↖' · '70 6 61 강변북로 중랑교 ↑'",
      br: { 0: { pic: 'jxs_wre1', lanes: [['의정부'], ['강변북로', '중랑교']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['의정부', '태릉·강릉'], 0, 'ur'], r: [['강변북로', '중랑교'], 0, 's'] } } },
      boards: { l: [0.305, 0.109, 0.564, 0.354], r: [0.574, 0.109, 0.854, 0.354] }, vy: 0.4, lrow: 0.865, fsk: 1.3 },
    { id: 'wg11', gp: true, green: true, at: [37.613975, 127.072524], h: 354, why: "네이버 '의정부, 월계1교' 왼쪽 도로 주행 (서울 투어 2026-12-16, wre1 다음 갈림): 의정부 월계1교 1(하늘색) 곧게 · 석계역 1 오른쪽으로, 판 한 장 갈림 그림 '의정부 월계1교 ↑ · → 태릉·강릉 석계역' — 앱은 그 자리에 경로 쪽만",
      br: { 0: { pic: 'jxs_wg11', lanes: [['의정부', '월계1교'], ['석계역']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['의정부', '월계1교'], 0, 's'] } } },
      boards: { l: [0.31, 0.094, 0.699, 0.424], r: null }, vy: 0.43, lrow: 0.9, fsk: 1.2 },
    { id: 'wrr1', gp: true, green: true, at: [37.619758, 127.071999], h: 1, why: "네이버 월릉교 '의정부, 월계1교' 오른쪽 도로 주행 (서울 투어 2026-12-16, 동부간선도로 북행): 중랑교 북부간선도로 1 왼쪽으로 굽어 나감 · 의정부 월계1교 1(하늘색) 곧게, 판 둘 '6 중랑교 북부간선도로 (하월곡) ↖' · '의정부 월계1교 61 ↑'",
      br: { 0: { pic: 'jxs_wrr1', lanes: [['중랑교', '북부', '간선도로'], ['의정부', '월계1교']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['중랑교', '북부간선도로', '(하월곡)'], 0, 'ur'], r: [['의정부', '월계1교'], 0, 's'] } } },
      boards: { l: [0.354, 0.09, 0.579, 0.289], r: [0.585, 0.09, 0.8, 0.289] }, vy: 0.3, lrow: 0.83, fsk: 1.3 },
    { id: 'jrg1', gp: true, green: true, at: [37.591359, 127.071624], h: 351, why: "네이버 중랑교 '구리' 오른쪽 도로 주행 (서울 투어 2026-12-16, 동부간선도로 옆길 북행): 의정부 청량리역 1 곧게 · 구리 1(하늘색) 오른쪽으로 굽어 나감, 작은 판 둘 '의정부 ↑ 청량리역' · '구리 ↗'",
      br: { 0: { pic: 'jxs_jrg1', lanes: [['의정부', '청량리역'], ['구리']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['의정부', '청량리역'], 0, 'x'], r: [['구리'], 0, 'ur'] } } },
      boards: { l: [0.364, 0.21, 0.484, 0.319], r: [0.534, 0.21, 0.649, 0.319] }, vy: 0.38, lrow: 0.895, fsk: 1.3 },
    // v354 셋째 묶음: 양화대교북단 · 망원동 출구 · 여의하류IC · 노들로 김포공항 갈림
    { id: 'yhg1', gp: true, green: true, at: [37.546933, 126.908603], h: 44, why: "네이버 양화대교북단 '강변북로(망원동·성산대교)' 오른쪽 도시고속도로 진입 (서울 투어 2026-12-16, 양화대교 북행): 시청 합정역 2 곧게 · 성산대교 1(초록) 이 오른쪽으로 빠졌다 다시 곧게 · 마포대교 1 오른쪽으로 굽어 나감, 작은 판 '강변북로 70 (망원동,성산대교) ↗' · 큰 판 '강변북로 70 (마포대교) ↗' — 작은 판은 폭이 좁아 '망원동 성산대교 ↗' 만",
      br: { 0: { pic: 'jxs_yhg1', lanes: [['시청', '합정역'], ['시청', '합정역'], ['성산대교'], ['마포대교']], cols: { b: 'g', g: 'g', p: 'g' },
        sign: { l: [['망원동', '성산대교'], 0, 'ur', 'nf'], r: [['강변북로', '(마포대교)'], 70, 'ur'] } } },
      boards: { l: [0.435, 0.125, 0.6, 0.254], r: [0.675, 0.074, 0.939, 0.284] }, vy: 0.28, lrow: 0.875, fsk: 1.3 },
    { id: 'mwh1', gp: true, green: true, at: [37.549761, 126.904323], h: 311, why: "네이버 '망원동, 한강공원' 오른쪽 도시고속도로 출구 (서울 투어 2026-12-16, 강변북로 서행): 자유로 3 · 내부순환로 1 곧게 · 망원동 1(하늘색) 오른쪽으로 굽어 내려감, 판 한 장 '망원동 · 한강공원 ↗'",
      br: { 0: { pic: 'jxs_mwh1', lanes: [['자유로'], ['자유로'], ['자유로'], ['내부순환로'], ['망원동']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { r: [['망원동', '한강공원'], 0, 'ur'] } } },
      boards: { l: null, r: [0.564, 0.134, 0.899, 0.414] }, vy: 0.46, lrow: 0.91, fsk: 1.7 },
    { id: 'yhk1', gp: true, green: true, at: [37.532748, 126.909396], h: 339, why: "네이버 여의하류IC '김포공항, 성산대교' 왼쪽 도로 주행 (서울 투어 2026-12-16, 여의도에서 노들로로): 김포공항 1(하늘색) 왼쪽으로 · 양평동 양화대교 1 오른쪽으로 굽어 나감, 판 한 장 갈림 그림 '김포공항 1 성산대교 ↑ · → 양평동로터리 6 양화대교(북쪽)' — 앱은 그 자리에 경로 쪽만",
      br: { 0: { pic: 'jxs_yhk1', lanes: [['김포공항'], ['양평동', '양화대교']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['김포공항', '성산대교'], 0, 's'] } } },
      boards: { l: [0.475, 0.094, 0.97, 0.469], r: null }, vy: 0.42, lrow: 0.9, fsk: 1.3 },
    { id: 'kws1', gp: true, green: true, at: [37.538774, 126.899224], h: 311, why: "네이버 '김포공항, 월드컵대교, 성산대교' 오른쪽 방향 (서울 투어 2026-12-16, 노들로 서행 고가 밑): 경인고속입구 양평동사거리 1 왼쪽으로 · 김포공항 성산대교 2(하늘색) 곧게, 판 한 장 갈림 그림 '✈ 김포공항 월드컵대교 성산대교 ↑ · ← 경인고속입구 양평동사거리' — 앱은 그 자리에 경로 쪽만",
      br: { 0: { pic: 'jxs_kws1', lanes: [['경인고속입구', '양평동사거리'], ['김포공항', '성산대교'], ['김포공항', '성산대교']], cols: { b: 'bb', g: 'bb', p: 'bb' },
        sign: { r: [['김포공항', '월드컵대교', '성산대교'], 0, 's'] } } },
      boards: { l: null, r: [0.305, 0.104, 0.725, 0.439] }, vy: 0.45, lrow: 0.89, fsk: 1.6 },
    // v355 넷째 묶음: 도봉구청 · 홍제교차로 · 여의하류IC 김포공항 · 서부간선지하도로 · 철산교
    { id: 'dbg1', gp: true, green: true, at: [37.653598, 127.053387], h: 1, why: "네이버 '도봉구청' 오른쪽 방향 (서울 투어 2026-12-16, 마들로 북행 고가 밑): 창동역 2 왼쪽으로 굽음 · 노란 빗금 섬 · 도봉구청 1(분홍) 곧게, 판 둘이 위아래로 '↖ 창동역' · '도봉구청 ↗'",
      br: { 0: { pic: 'jxs_dbg1', lanes: [['창동역'], ['창동역'], ['도봉구청']], cols: { b: 'p', g: 'p', p: 'p' },
        sign: { l: [['창동역'], 0, 'ur'], r: [['도봉구청'], 0, 'ur'] } } },
      boards: { l: [0.39, 0.085, 0.689, 0.24], r: [0.39, 0.245, 0.689, 0.4] }, vy: 0.4, lrow: 0.79, fsk: 1.3 },
    { id: 'hjs1', gp: true, blue: true, at: [37.589968, 126.938504], h: 234, why: "네이버 홍제교차로 '서대문구청, 구의회' 고가차도 오른쪽 옆길 (서울 투어 2026-12-16, 통일로 남행): 내부순환로 홍제IC 1 이 고가 진입로로 · 서대문구청 2(하늘색) 곧게, 파란 판 한 장 갈림 그림 '서대문구청·구의회 ↑ · ← 성산 내부순환로' — 앱은 그 자리에 경로 쪽만",
      br: { 0: { pic: 'jxs_hjs1', lanes: [['내부순환로', '홍제IC'], ['서대문', '구청'], ['서대문', '구청']], cols: { b: 'bb', g: 'bb', p: 'bb' },
        sign: { r: [['서대문구청', '구의회'], 0, 's'] } } },
      boards: { l: null, r: [0.345, 0.079, 0.645, 0.314] }, vy: 0.33, lrow: 0.89, fsk: 1.5 },
    { id: 'yhp1', gp: true, green: true, at: [37.532320, 126.910129], h: 75, why: "네이버 여의하류IC '김포공항' 오른쪽 도시고속도로 진입 (서울 투어 2026-12-16, 여의서로 동행): 국회의사당 1 · 마포대교 서울교 1 곧게 · 양평동 양화대교 1(하늘색) 오른쪽으로 크게 굽어 나감, 판 둘 '여의도(국회의사당) ↖' · '김포공항 ↗'",
      br: { 0: { pic: 'jxs_yhp1', lanes: [['국회', '의사당'], ['마포대교', '서울교'], ['양평동', '양화대교']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['여의도', '(국회의사당)'], 0, 'ur'], r: [['김포공항'], 0, 'ur'] } } },
      boards: { l: [0.3, 0.159, 0.614, 0.389], r: [0.625, 0.159, 0.829, 0.389] }, vy: 0.45, lrow: 0.9, fsk: 1.3 },
    { id: 'sbu1', gp: true, green: true, at: [37.540757, 126.888935], h: 157, why: "네이버 서부간선지하도로 '안양, 서해안고속도로' 왼쪽 지하차도 진입 (서울 투어 2026-12-16, 서부간선도로 남행): 서부간선 지하도로 2(분홍) 가 지하차도 입구로 · 오목교 목동교 2 곧게 오르막, 판 둘 '서부간선 지하도로(유료) (소형차 전용) · 안양 서해안고속도로 ↓↓' · '서해안고속도로 목동교 ↓↓'",
      br: { 0: { pic: 'jxs_sbu1', lanes: [['서부간선', '지하도로'], ['서부간선', '지하도로'], ['오목교', '목동교'], ['오목교', '목동교']], cols: { b: 'pp', g: 'pp', p: 'pp' },
        sign: { l: [['서부간선지하도로', '안양', '서해안고속도로'], 0, 'd2'], r: [['서해안고속도로', '목동교'], 0, 'd2'] } } },
      boards: { l: [0.305, 0.099, 0.569, 0.335], r: [0.579, 0.099, 0.845, 0.335] }, vy: 0.44, lrow: 0.9, fsk: 1.3 },
    { id: 'csg1', gp: true, blue: true, at: [37.452872, 126.892881], h: 337, why: "네이버 '철산교' 오른쪽 방향 (서울 투어 2026-12-16, 서부간선도로 옆 안양천로 북행): 서부간선도로 1 이 빗금 섬 왼쪽으로 · 광명 1(파랑) 이 섬 오른쪽으로 곧게, 파란 판 한 장 Y 갈림 그림 '성산대교 서부간선도로 ↖ · 철산교 안양천로 ↗' — 앱은 그 자리에 경로 쪽만",
      br: { 0: { pic: 'jxs_csg1', lanes: [['서부', '간선도로'], ['광명']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { r: [['철산교', '안양천로'], 0, 'ur'] } } },
      boards: { l: null, r: [0.399, 0.09, 0.795, 0.37] }, vy: 0.4, lrow: 0.88, fsk: 1.3 },
    // v356 다섯째 묶음: 국회의사당·김포공항 · 내곡IC 양재 · 양재IC 수서IC · 동부간선도로 진입 · 금하지하차도 · 월곡역 정릉
    { id: 'gkp1', gp: true, green: true, at: [37.531466, 126.908912], h: 340, why: "네이버 '국회의사당, 김포공항' 오른쪽 방향 (서울 투어 2026-12-16, 여의서로 북행): 양화대교 여의도 1 왼쪽으로 굽어 오름 · 김포공항 여의도 1(하늘색) 오른쪽으로 굽음, 판 한 장 갈림 그림 '1 성산대교 6 양화대교 ↑ · → 국회의사당 88 김포공항' — 앱은 그 자리에 경로 쪽만",
      br: { 0: { pic: 'jxs_gkp1', lanes: [['양화대교', '여의도'], ['김포공항', '여의도']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { r: [['국회의사당', '김포공항'], 0, 'h'] } } },
      boards: { l: null, r: [0.369, 0.104, 0.725, 0.43] }, vy: 0.47, lrow: 0.84, fsk: 1.5 },
    { id: 'ngy1', gp: true, green: true, at: [37.458751, 127.075230], h: 329, why: "네이버 내곡IC '양재역, 양재IC' 오른쪽 도시고속도로 출구 (서울 투어 2026-12-16, 분당내곡로 북행): 성수대교 1 · 구룡터널 1 곧게 · 양재동 양재IC 2(분홍) 오른쪽으로 굽어 나감, 판 둘 '88 47 성수대교 51 구룡터널 ↑' · '양재역 1 41 양재IC ↗'",
      br: { 0: { pic: 'jxs_ngy1', lanes: [['성수대교'], ['구룡터널'], ['양재동'], ['양재IC']], cols: { b: 'pp', g: 'pp', p: 'pp' },
        sign: { l: [['성수대교', '구룡터널'], 0, 's'], r: [['양재역', '양재IC'], 0, 'ur'] } } },
      boards: { l: [0.31, 0.109, 0.64, 0.405], r: [0.645, 0.109, 0.935, 0.405] }, vy: 0.41, lrow: 0.925, fsk: 1.7 },
    { id: 'yjs1', gp: true, green: true, at: [37.462415, 127.038678], h: 47, why: "네이버 양재IC '수서IC, 염곡사거리' 왼쪽 방향 (서울 투어 2026-12-16, 양재대로 동행): 양재역 · 수서IC · 성남 3(하늘색) 곧게 · 한남대교 1 · 부산 1 오른쪽으로 굽어 나감, 판 한 장 갈림 그림 '수서IC 염곡사거리 ↑ · ← 한남대교 · → 부산' — 앱은 그 자리에 경로 쪽만",
      br: { 0: { pic: 'jxs_yjs1', lanes: [['양재역'], ['수서', 'IC'], ['성남'], ['한남', '대교'], ['부산']], cols: { b: 'bbb', g: 'bbb', p: 'bbb' },
        sign: { l: [['수서IC', '염곡사거리'], 0, 's'] } } },
      boards: { l: [0.319, 0.085, 0.649, 0.344], r: null }, vy: 0.35, lrow: 0.87, fsk: 1.5 },
    { id: 'dbe1', gp: true, green: true, at: [37.659607, 127.050762], h: 123, why: "네이버 '동부간선도로' 왼쪽 도시고속도로 진입 (서울 투어 2026-12-16, 창동 쪽 진입로 — 네이버는 100 m 안에서야 그림): 동부간선도로 1(분홍) 이 오른쪽으로 크게 굽어 지하차도로 · 월계동 1 · 창동 1, 판 한 장 차로판 '전방50m 지하차도 진입 · 61 동부간선도로 1차로(지하차도) | 월계동 2차로 | 창동 3차로' — 앱은 그 자리에 경로 쪽만",
      br: { 0: { pic: 'jxs_dbe1', lanes: [['동부', '간선', '도로'], ['월계동'], ['창동']], cols: { b: 'p', g: 'p', p: 'p' },
        sign: { l: [['동부간선도로', '(지하차도)'], 0, 's'] } } },
      boards: { l: [0.364, 0.09, 0.685, 0.344], r: null }, vy: 0.37, lrow: 0.82, fsk: 1.2 },
    { id: 'ghj1', gp: true, blue: true, at: [37.457066, 126.890031], h: 169, why: "네이버 금하지하차도 '소하IC' 왼쪽 지하차도 진입 (서울 투어 2026-12-16, 서부간선도로 옆길 남행): 시청 1(좌회전) · 수원 수서 1(분홍) 이 교차로를 지나 지하차도로 · 시흥사거리 1 · 광명역 1, 파란 판 한 장 차로판 '수서,수원 1차로 | 시흥대교 2차로 | 시흥대교 3차로' — 앱은 그 자리에 경로 쪽만",
      br: { 0: { pic: 'jxs_ghj1', lanes: [['시청'], ['수원', '수서'], ['시흥', '사거리'], ['광명역']], cols: { b: 'p', g: 'p', p: 'p' },
        sign: { l: [['수서·수원', '1차로'], 0, 's'] } } },
      boards: { l: [0.345, 0.079, 0.77, 0.324], r: null }, vy: 0.33, lrow: 0.87, fsk: 1.7 },
    { id: 'wbt1', gp: true, green: true, at: [37.602332, 127.041373], h: 251, why: "네이버 월곡역 '북악터널, 내부순환로, 정릉IC' 오른쪽 도로 주행 (서울 투어 2026-12-16, 화랑로 서행): 월곡램프 청량리 1 곧게 · 정릉 2(하늘색) 오른쪽으로 굽어 고가 진입로로, 판 넷(위 '동덕여자대학교 →' · '월곡역', 아래 '30 내부순환로(마장) 진입금지' · '30 북악터널 ↗ 20 내부순환로') — 앱은 아래 두 장만, 진입금지 쪽은 화살표 없이",
      br: { 0: { pic: 'jxs_wbt1', lanes: [['월곡램프', '청량리'], ['정릉'], ['정릉']], cols: { b: 'bb', g: 'bb', p: 'bb' },
        sign: { l: [['내부순환로', '(마장)'], 30, 'x'], r: [['북악터널', '내부순환로'], 30, 'ur'] } } },
      boards: { l: [0.319, 0.085, 0.56, 0.349], r: [0.564, 0.085, 0.805, 0.349] }, vy: 0.36, lrow: 0.87, fsk: 1.7 },
    // v357: 성수대교북단 강변북로(천호대교)
    { id: 'ssk1', gp: true, green: true, at: [37.544263, 127.035095], h: 114, why: "네이버 성수대교북단 '강변북로(천호대교)' 오른쪽 도시고속도로 진입 (서울 투어 2026-12-16, 고산자로 남행): 넓은 교차로 앞 행당리 · 왕십리 2 · 자양동 2 · 성수대교 1 · 강변북로 1(초록) 이 풀 섬을 끼고 오른쪽으로 크게 굽어 나감, 판 셋(작은 '↑ 한강사업본부' · '47 영동대교 서울숲 ↑ → 51 성수대교' · '강변북로 70 (천호대교) ↗') — 앱은 큰 판 둘만",
      br: { 0: { pic: 'jxs_ssk1', lanes: [['행당리'], ['왕십리'], ['왕십리'], ['자양동'], ['자양동'], ['성수대교'], ['강변북로']], cols: { b: 'g', g: 'g', p: 'g' },
        sign: { l: [['영동대교', '서울숲'], 0, 's'], r: [['강변북로', '(천호대교)'], 0, 'ur'] } } },
      boards: { l: [0.409, 0.169, 0.734, 0.389], r: [0.744, 0.169, 0.96, 0.389] }, vy: 0.4, lrow: 0.86, fsk: 1.3 },
    // v360 (서울 투어 둘째 회 2026-12-16): 네이버 화면을 따라 그린 14곳
    { id: 'gjc1', gp: true, green: true, at: [37.55824, 127.068639], h: 221, why: "네이버 군자교 '중랑교, 천호대교' 왼쪽 도로 주행 (서울 투어 둘째 회 2026-12-16, 동부간선도로 남행 고가): 하늘색 1(중랑교 천호대교)이 왼쪽으로 굽어 내려감 · 강변북로 성수대교 1 곧게, 방호벽으로 갈라짐, 판 둘 '6 중랑교 50 천호대교 ↖' · '70 강변북로 51 성수대교 ↑'",
      br: { 0: { pic: 'jxs_gjc1', lanes: [['중랑교', '천호대교'], ['강변북로', '성수대교']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['중랑교', '천호대교'], 0, 'ur'], r: [['강변북로', '성수대교'], 0, 's'] } } },
      boards: { l: [0.3, 0.09, 0.547, 0.335], r: [0.55, 0.09, 0.793, 0.335] }, vy: 0.34, lrow: 0.885, fsk: 1.3 },
    { id: 'gjj1', gp: true, green: true, at: [37.558232, 127.071742], h: 39, why: "네이버 군자교 '중랑교, 장한평역' 왼쪽 도로 주행 (서울 투어 둘째 회 2026-12-16, 강변북로에서 올라온 연결로): 하늘색 1(상계동)이 왼쪽으로 · 천호대교 1 이 오른쪽 방음벽을 따라, 왼쪽 아래 중랑천과 다리, 판 둘 '50 중랑교 61 장한평역 ↑' · '천호대교 50 ↗'",
      br: { 0: { pic: 'jxs_gjj1', lanes: [['상계동'], ['천호대교']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['중랑교', '장한평역'], 0, 's'], r: [['천호대교'], 0, 'ur'] } } },
      boards: { l: [0.298, 0.145, 0.534, 0.349], r: [0.537, 0.145, 0.774, 0.349] }, vy: 0.35, lrow: 0.91, fsk: 1.3 },
    { id: 'gjg1', gp: true, green: true, at: [37.563012, 127.075232], h: 28, why: "네이버 군자교 '강변북로, 장한평역' 왼쪽 도로 주행 (서울 투어 둘째 회 2026-12-16, 동부간선도로 북행 연결로): 하늘색 1(강변북로 장한평역)이 왼쪽으로 굽어 내려감 · 상계동 중랑교 2 곧게, 오른쪽 방음벽, 판 한 장 '의정부 6 중랑교 ↑ · ← 70 강변북로 50 장한평역'",
      br: { 0: { pic: 'jxs_gjg1', lanes: [['강변북로', '장한평역'], ['상계동', '중랑교'], ['상계동', '중랑교']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['강변북로', '장한평역'], 0, 'ur'] } } },
      boards: { l: [0.322, 0.09, 0.678, 0.375], r: null }, vy: 0.4, lrow: 0.885, fsk: 1.3 },
    { id: 'yug1', gp: true, blue: true, at: [37.516949, 126.928524], h: 26, why: "네이버 여의교 '국회의사당' 왼쪽 방향 (서울 투어 둘째 회 2026-12-16, 여의대방로 북행 여의교 건너 교차로): 초록 2(국회의사당)가 노란 빗금 칸 옆에서 왼쪽으로 크게 굽음 · 원효대교 2 곧게 · 63빌딩 1 오른쪽, 파란 판 한 장 '국회의사당 의사당대로 · 원효대교 여의대방로 · 63빌딩 여의동로'",
      br: { 0: { pic: 'jxs_yug1', lanes: [['국회', '의사당'], ['국회', '의사당'], ['원효', '대교'], ['원효', '대교'], ['63', '빌딩']], cols: { b: 'gg', g: 'gg', p: 'gg' },
        sign: { l: [['국회의사당'], 0, 'ur'] } } },
      boards: { l: [0.354, 0.074, 0.814, 0.37], r: null }, vy: 0.41, lrow: 0.885, fsk: 1.3 },
    { id: 'hgn1', gp: true, green: true, at: [37.515327, 126.951038], h: 115, why: "네이버 '한강대교, 노량진역, 노들역' 오른쪽 방향 (서울 투어 둘째 회 2026-12-16, 노들로 동행): 국립현충원 2 가 왼쪽 고가로 오름 · 분홍 1(한강대교)이 빗금 섬 오른쪽으로 꿈틀 굽어 나감, 온통 풀밭, 판 한 장 '한강대교 21 노량진역 ↗'",
      br: { 0: { pic: 'jxs_hgn1', lanes: [['국립현충원'], ['국립현충원'], ['한강대교']], cols: { b: 'p', g: 'p', p: 'p' },
        sign: { r: [['한강대교', '노량진역'], 0, 'ur'] } } },
      boards: { l: null, r: [0.494, 0.085, 0.885, 0.389] }, vy: 0.35, lrow: 0.91, fsk: 1.3 },
    { id: 'gyk1', gp: true, green: true, at: [37.566271, 126.856749], h: 141, why: "네이버 가양대교남단 '강서구청' 오른쪽 도로 주행 (서울 투어 둘째 회 2026-12-16, 가양대교에서 내려온 연결로): 가양대교 1 이 왼쪽으로 굽어 고가 아래로 · 분홍 1(강서구청)이 오른쪽 방음벽을 따라, 판 둘 '70 가양대교 ↖' · '강서구청 6 ↗'",
      br: { 0: { pic: 'jxs_gyk1', lanes: [['가양대교'], ['강서구청']], cols: { b: 'p', g: 'p', p: 'p' },
        sign: { l: [['가양대교'], 0, 'ur'], r: [['강서구청'], 0, 'ur'] } } },
      boards: { l: [0.282, 0.159, 0.489, 0.336], r: [0.524, 0.159, 0.729, 0.336] }, vy: 0.45, lrow: 0.885, fsk: 1.3 },
    { id: 'gyh1', gp: true, green: true, at: [37.564302, 126.857991], h: 65, why: "네이버 가양대교남단 '행주대교, 인천공항' 왼쪽 고가차도 진입 (서울 투어 둘째 회 2026-12-16, 올림픽대로 쪽 연결로): 하늘색 1(김포공항 행주대교)이 왼쪽 풀밭을 따라 오름 · 종합운동장 시청 2 가 오른쪽으로 굽음, 긴 빗금 띠와 충격흡수대, 오른쪽 방음벽, 판 둘 '88 행주대교 인천공항 ↖' · '종합운동장 88 성산대교 ↗'",
      br: { 0: { pic: 'jxs_gyh1', lanes: [['김포공항', '행주대교'], ['종합', '운동장', '시청'], ['종합', '운동장', '시청']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['행주대교', '인천공항'], 0, 'ur'], r: [['종합운동장', '성산대교'], 0, 'ur'] } } },
      boards: { l: [0.227, 0.204, 0.449, 0.384], r: [0.497, 0.204, 0.72, 0.384] }, vy: 0.5, lrow: 0.875, fsk: 1.3 },
    { id: 'bsy1', gp: true, green: true, at: [37.572726, 126.846675], h: 306, why: "네이버 '발산역' 오른쪽 도시고속도로 출구 (서울 투어 둘째 회 2026-12-16, 올림픽대로 서행): 김포공항 2 · 행주대교 인천공항 2 곧게 · 분홍 1(발산역)이 긴 빗금 띠 오른쪽 강가로, 오른쪽 한강과 다리, 판 한 장 '6 발산역 ↗'",
      br: { 0: { pic: 'jxs_bsy1', lanes: [['김포공항'], ['김포공항'], ['행주대교', '인천공항'], ['행주대교', '인천공항'], ['발산역']], cols: { b: 'p', g: 'p', p: 'p' },
        sign: { r: [['발산역'], 0, 'ur'] } } },
      boards: { l: null, r: [0.435, 0.079, 0.75, 0.349] }, vy: 0.31, lrow: 0.875, fsk: 1.3 },
    { id: 'yhm1', gp: true, green: true, at: [37.547053, 126.877642], h: 84, why: "네이버 양화교교차로 '양천구청, 목동아파트, 월드컵경기장' 오른쪽 방향 (서울 투어 둘째 회 2026-12-16, 공항대로 동행): 공항대로 1 좌회전 · 양화대교 3 곧게 · 분홍 1(목동아파트)이 횡단보도를 지나 오른쪽으로 빠짐, 노란 중앙선과 파란 버스차로 선, 판 둘 '양화대교 성산대교 ↑' · '월드컵경기장 월드컵대교 ↗'",
      br: { 0: { pic: 'jxs_yhm1', lanes: [['공항', '대로'], ['양화', '대교'], ['양화', '대교'], ['양화', '대교'], ['목동', '아파트']], cols: { b: 'p', g: 'p', p: 'p' },
        sign: { l: [['양화대교', '성산대교'], 0, 's'], r: [['월드컵경기장', '월드컵대교'], 0, 'ur'] } } },
      boards: { l: [0.298, 0.128, 0.5, 0.323], r: [0.505, 0.128, 0.715, 0.323] }, vy: 0.38, lrow: 0.875, fsk: 1.3 },
    { id: 'gbo1', gp: true, green: true, at: [37.4602, 127.030958], h: 274, why: "네이버 '과천, 반포대교' 고가차도 오른쪽 옆길 (서울 투어 둘째 회 2026-12-16, 양재대로 서행 선암IC 앞): 성산대교 2 · 안양 과천 1 이 왼쪽 고가로 · 방호벽 · 성산대교 1 · 하늘색 3(과천 안양)이 오른쪽 옆길로, 작은 판 둘 '↑ 성산대교 사당IC' · '과천 반포대교 ↗'",
      br: { 0: { pic: 'jxs_gbo1', lanes: [['성산', '대교'], ['성산', '대교'], ['안양', '과천'], ['성산', '대교'], ['과천', '안양'], ['과천', '안양']], cols: { b: 'bbb', g: 'bbb', p: 'bbb' },
        sign: { l: [[], 0, 's'], r: [['과천'], 0, 'ur'] } } },   // 판이 아주 작다 (네이버도 넷 다 깨알) — 갈 쪽 첫 이름만, 다른 쪽은 화살표만
      boards: { l: [0.494, 0.331, 0.607, 0.438], r: [0.627, 0.331, 0.739, 0.438] }, vy: 0.43, lrow: 0.885, fsk: 1.3 },
    { id: 'sai1', gp: true, green: true, at: [37.460466, 127.020942], h: 269, why: "네이버 선암IC '반포대교, 양재시민의숲' 오른쪽 방향 (서울 투어 둘째 회 2026-12-16, 양재대로 서행): 서초지구 · 의왕 2 가 큰 빗금 섬 사이로 왼쪽으로 · 과천 2 곧게 · 하늘색 1(우면동)이 오른쪽으로 크게 굽어 나감, 판 넷 '의왕 서울대공원 ↓' · '47 안양 과천 ↓' · '반포대교 우면산터널 ↓' · '우면동 ↓' — 앱은 둘씩 묶어 둘",
      br: { 0: { pic: 'jxs_sai1', lanes: [['서초', '지구'], ['의왕'], ['의왕'], ['과천'], ['과천'], ['우면동']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['의왕', '안양 과천'], 0, 'd2'], r: [['반포대교', '우면동'], 0, 'd2'] } } },
      boards: { l: [0.215, 0.28, 0.564, 0.449], r: [0.569, 0.28, 0.923, 0.449] }, vy: 0.46, lrow: 0.875, fsk: 1.3 },
    { id: 'wrt1', gp: true, green: true, at: [37.611705, 127.072444], h: 358, why: "네이버 월릉교 '북부간선도로, 석계역, 태릉·강릉' 오른쪽 도시고속도로 출구 (서울 투어 둘째 회 2026-12-16, 동부간선도로 북행): 의정부 상계동 3 곧게 · 하늘색 1(정릉 태릉)이 긴 빗금 띠 오른쪽으로 갈라짐, 왼쪽 풀 둑과 고가 다리, 오른쪽 방음벽, 판 한 장 '석계역 20 · 태릉·강릉 ↗'",
      br: { 0: { pic: 'jxs_wrt1', lanes: [['의정부', '상계동'], ['의정부', '상계동'], ['의정부', '상계동'], ['정릉', '태릉']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { r: [['석계역', '태릉·강릉'], 0, 'ur'] } } },
      boards: { l: null, r: [0.414, 0.164, 0.75, 0.435] }, vy: 0.43, lrow: 0.895, fsk: 1.3 },
    { id: 'skj1', gp: true, green: true, at: [37.613975, 127.072524], h: 354, why: "네이버 '태릉·강릉, 석계역' 오른쪽 도로 주행 (서울 투어 둘째 회 2026-12-16, 월릉교 출구 연결로 — wg11 과 같은 갈림의 오른쪽 갈래): 의정부 월계1교 1 이 왼쪽으로 굽음 · 하늘색 1(석계역)이 오른쪽 벽을 따라 곧게, 판 한 장 '의정부 월계1교 ↑ · → 태릉·강릉 석계역' — 앱은 그 자리에 경로 쪽만",
      br: { 0: { pic: 'jxs_skj1', lanes: [['의정부', '월계1교'], ['석계역']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { r: [['태릉·강릉', '석계역'], 0, 'h'] } } },
      boards: { l: null, r: [0.314, 0.094, 0.694, 0.424] }, vy: 0.43, lrow: 0.87, fsk: 1.3 },
    { id: 'shw1', gp: true, green: true, at: [37.478981, 126.899083], h: 74, why: "네이버 시흥IC '원효대교, 디지털단지역' 오른쪽 방향 (서울 투어 둘째 회 2026-12-16, 시흥대로 북행): 사당역 신림사거리 2 곧게 · 하늘색 1(원효대교 디지털단지역)이 곧게 가다 멀리 오른쪽으로 꿈틀 · 안양 독산사거리 1 이 노란 빗금 섬 오른쪽으로 빠짐, 가까운 판 한 장은 네이버처럼 다른 갈래 '안양 21 독산사거리 ↗'",
      br: { 0: { pic: 'jxs_shw1', lanes: [['사당역', '신림', '사거리'], ['사당역', '신림', '사거리'], ['원효대교', '디지털', '단지역'], ['안양', '독산', '사거리']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { r: [['독산사거리'], 0, 'ur'] } } },   // 판이 작아 두 줄은 넘친다 — 아래 줄 이름만
      boards: { l: null, r: [0.654, 0.419, 0.835, 0.564] }, vy: 0.41, lrow: 0.895, fsk: 1.3 },
    // v361 (서울 투어 둘째 회 2026-12-16): 네이버 화면을 따라 그린 7곳
    { id: 'yud1', gp: true, green: true, gn: ['대방', '시흥'], at: [37.516949, 126.928524], h: 156, why: "네이버 여의교 '대방역' 오른쪽 방향 (서울 투어 둘째 회 2026-12-16, 여의대방로 남행 교차로): 하늘색 1(시흥IC 대방역)이 횡단보도를 지나 오른쪽으로 크게 굽어 나감 · 국회의사당 · 원효대교 2 왼쪽 · 서울교 1 오른쪽, 판 셋 '원효대교 ←' · '시흥IC 대방역 ↗' · '서울교 ↘' — 앱은 앞 둘만",
      br: { 0: { pic: 'jxs_yud1', lanes: [['국회', '의사당'], ['원효대교'], ['원효대교', '63빌딩'], ['시흥IC', '대방역'], ['서울교']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['원효대교'], 0, 'h'], r: [['시흥IC', '대방역'], 0, 'ur'] } } },
      boards: { l: [0.409, 0.234, 0.588, 0.379], r: [0.593, 0.234, 0.768, 0.379] }, vy: 0.4, lrow: 0.91, fsk: 1.3 },
    { id: 'yjg1', gp: true, green: true, at: [37.466241, 127.037132], h: 143, why: "네이버 양재IC '과천, 서울대공원' 오른쪽 고속도로 출구 (서울 투어 둘째 회 2026-12-16, 경부고속도로 남행): 부산 3 · 성남 개포IC 1 곧게 · 하늘색 1(과천)이 충격흡수대 오른쪽으로 굽어 나감, 오른쪽 방음벽, 큰 판 한 장 '과천 47 서울대공원 ↗'",
      br: { 0: { pic: 'jxs_yjg1', lanes: [['부산'], ['부산'], ['부산'], ['성남', '개포IC'], ['과천']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { r: [['과천', '서울대공원'], 47, 'ur'] } } },
      boards: { l: null, r: [0.673, 0.172, 0.975, 0.414] }, vy: 0.3, lrow: 0.86, fsk: 1.3 },
    { id: 'gak1', gp: true, green: true, at: [37.469578, 126.944779], h: 134, why: "네이버 관악IC '금천' 오른쪽 방향 (서울 투어 둘째 회 2026-12-16, 남부순환로 쪽 연결로 — 31 m 뒤 '강남순환도시고속도로' 지하차도 진입과 같은 그림): 관악구청 서울대 2 곧게 · 분홍 1(강남순환 고속도로)이 노란 빗금 섬 오른쪽으로, 양쪽 숲 언덕, 큰 판 한 장 '강남순환로(수서) 서울대 ↑ · 신림역 · 강남순환로 ↗'",
      br: { 0: { pic: 'jxs_gak1', lanes: [['관악구청', '서울대'], ['관악구청', '서울대'], ['강남순환', '고속도로']], cols: { b: 'p', g: 'p', p: 'p' },
        sign: { r: [['강남순환로'], 0, 'ur'] } } },
      boards: { l: null, r: [0.354, 0.145, 0.699, 0.419] }, vy: 0.43, lrow: 0.885, fsk: 1.3 },
    { id: 'hnj1', gp: true, green: true, at: [37.522735, 127.017077], h: 143, why: "네이버 한남IC '양재역, 신사역' 왼쪽 도로 주행 (서울 투어 둘째 회 2026-12-16, 한남대교 남단): 하늘색 3(신사역)이 왼쪽 갈래로 굽어 올라감 · 붉은 버스전용도로 1 · 부산 2 · 압구정역 1 이 오른쪽으로 굽음, 왼쪽 빌딩과 회색 벽, 큰 판 한 장 '압구정역 · 반포.잠원한강공원 ↗' (오른쪽 갈래 판 — 네이버 그대로)",
      br: { 0: { pic: 'jxs_hnj1', lanes: [['신사역'], ['신사역'], ['신사역'], ['버스', '전용도로'], ['부산'], ['부산'], ['압구정역']], cols: { b: 'bbb', g: 'bbb', p: 'bbb' },
        sign: { r: [['압구정역', '반포·잠원한강공원'], 0, 'ur'] } } },
      boards: { l: null, r: [0.52, 0.09, 0.954, 0.449] }, vy: 0.5, lrow: 0.89, fsk: 1.55 },
    { id: 'gjr1', gp: true, green: true, at: [37.558232, 127.071742], h: 39, why: "네이버 군자교 '천호대교' 오른쪽 도로 주행 (서울 투어 둘째 회 2026-12-16, 강변북로에서 올라온 연결로 — gjj1 과 같은 갈림의 오른쪽 갈래): 상계동 1 이 왼쪽으로 · 하늘색 1(천호대교)이 오른쪽 방음벽을 따라 곧게, 판 둘 '50 중랑교 61 장한평역 ↑' · '천호대교 50 ↗'",
      br: { 0: { pic: 'jxs_gjr1', lanes: [['상계동'], ['천호대교']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['중랑교', '장한평역'], 0, 's'], r: [['천호대교'], 0, 'ur'] } } },
      boards: { l: [0.298, 0.145, 0.534, 0.349], r: [0.537, 0.145, 0.774, 0.349] }, vy: 0.35, lrow: 0.91, fsk: 1.3 },
    { id: 'chs1', gp: true, blue: true, at: [37.544575, 127.106074], h: 110, why: "네이버 천호대교북단 '상일IC' 왼쪽 방향 (서울 투어 둘째 회 2026-12-16, 천호대로 동행 다리 앞): 전일제 중앙차로 1 · 하늘색 2(천호대교)가 곧게 다리로 · 강변북로 2 가 오른쪽으로 벌어져 나감, 왼쪽 맞은편 차로, 오른쪽 강, 파란 판 한 장 '상일IC 천호대로 ↑ · 구리 강변북로 ↗'",
      br: { 0: { pic: 'jxs_chs1', lanes: [['전일제', '중앙차로'], ['천호대교'], ['천호대교'], ['강변북로', '영동대교'], ['강변북로', '구리']], cols: { b: 'bb', g: 'bb', p: 'bb' },
        sign: { l: [['상일IC', '천호대로'], 0, 's'] } } },
      boards: { l: [0.46, 0.094, 0.845, 0.395], r: null }, vy: 0.4, lrow: 0.745, fsk: 1.8 },
    { id: 'cho1', gp: true, green: true, at: [37.541773, 127.115997], h: 109, why: "네이버 천호대교분기점 '올림픽대로(강일IC·김포공항)' 오른쪽 방향 (서울 투어 둘째 회 2026-12-16, 천호대교 남단): 중앙 버스 차로 1 · 상일IC 천호사거리 1 곧게 · 하늘색 1(올림픽대로)이 오른쪽으로 꿈틀 굽어 강가 연결로로, 가운데 노랑 검정 방호벽, 판 둘 '90 상일IC 43 천호사거리 ↑' · '올림픽대로 88 (강일IC, 김포공항) ↗'",
      br: { 0: { pic: 'jxs_cho1', lanes: [['중앙', '버스차로'], ['상일IC', '천호사거리'], ['올림픽', '대로']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['상일IC', '천호사거리'], 0, 's'], r: [['올림픽대로', '강일IC·김포공항'], 88, 'ur'] } } },
      boards: { l: [0.395, 0.094, 0.619, 0.305], r: [0.625, 0.094, 0.885, 0.305] }, vy: 0.32, lrow: 0.87, fsk: 1.8 },
    // v362 (서울 투어 둘째 회 2026-12-16): 네이버 화면을 따라 그린 1곳
    { id: 'yus1', gp: true, green: true, gn: ['서울교'], at: [37.516949, 126.928524], h: 156, why: "네이버 여의교 '서울교' 우회전 (서울 투어 둘째 회 2026-12-16, 여의대방로 남행 교차로 — yud1 과 같은 장면, 네이버가 다섯째 차로를 칠한 그림): 하늘색 1(서울교)이 오른쪽 붉은 보도 모퉁이를 끼고 오른쪽으로 · 국회의사당 · 원효대교 2 왼쪽 · 시흥IC 대방역 1, 판 셋 가운데 오른쪽 둘 '시흥IC 대방역 ↗' · '서울교 ↘'",
      br: { 0: { pic: 'jxs_yus1', lanes: [['국회', '의사당'], ['원효대교'], ['원효대교', '63빌딩'], ['시흥IC', '대방역'], ['서울교']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['시흥IC', '대방역'], 0, 'ur', 'nf'], r: [['서울교'], 0, 'dr'] } } },   // 왼쪽 판도 네이버 화살표 ↗ 그대로
      boards: { l: [0.593, 0.234, 0.768, 0.379], r: [0.771, 0.234, 0.947, 0.379] }, vy: 0.4, lrow: 0.91, fsk: 1.3 },
    // v363 (서울 투어 둘째 회 2026-12-16): 네이버 화면을 따라 그린 4곳
    { id: 'hgs1', gp: true, green: true, at: [37.513785, 126.95555], h: 114, why: "네이버 한강대교남단교차로 우회전 (서울 투어 둘째 회 2026-12-16, 노들로 동행 고가 밑 교차로 — 갈림 안내가 아닌 우회전에 네이버가 띄우는 그림): 하늘색 1(노량진 상도터널)이 오른쪽 모퉁이를 돌아 나감 · 서울역 용산역 좌회전 2, 표지판 없음",
      br: { 0: { pic: 'jxs_hgs1', lanes: [['서울역', '용산역'], ['서울역', '용산역'], ['노량진', '상도터널']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: {  } } },
      boards: { l: null, r: null }, vy: 0.45, lrow: 0.87, fsk: 1.9 },
    { id: 'dsj1', gp: true, blue: true, at: [37.531992, 126.90574], h: 125, why: "네이버 당산중교앞 '영등포로터리' 좌회전 (서울 투어 둘째 회 2026-12-16, 당산로 남동행 — 좌회전에 네이버가 띄우는 그림): 하늘색 1(당산중)이 교차로에서 왼쪽으로 굽어 나감 · 영등포 · 영등포 경찰서 우회전 2, 파란 갈림 그림 판(왼쪽 위 '영등포로터리 버드나루로')",
      br: { 0: { pic: 'jxs_dsj1', lanes: [['당산중'], ['영등포'], ['영등포', '경찰서']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['영등포로터리', '버드나루로'], 0, 'ur'] } } },
      boards: { l: [0.505, 0.125, 0.875, 0.365], r: null }, vy: 0.4, lrow: 0.83, fsk: 1.8 },
    { id: 'ysy1', gp: true, green: true, at: [37.522719, 126.91651], h: 149, why: "네이버 여의도(서울교) '영등포역' 우회전 (서울 투어 둘째 회 2026-12-16, 여의대로 남동행 — 우회전에 네이버가 띄우는 그림): 하늘색 1(영등포역)이 빗금 풀섬 오른쪽으로 굽어 나감 · 마포대교 좌회전 · 63빌딩 2 곧게. 네이버 판은 초록 셋 '← 마포대교 | ↑ 63빌딩 | 영등포역 →' + 파란 '여의대로' 띠 — 앱은 그 자리에 초록 둘",
      br: { 0: { pic: 'jxs_ysy1', lanes: [['마포대교'], ['63빌딩'], ['63빌딩'], ['영등포역']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['63빌딩'], 0, 's'], r: [['영등포역'], 0, 'h'] } } },
      boards: { l: [0.479, 0.134, 0.734, 0.34], r: [0.739, 0.134, 0.994, 0.34] }, vy: 0.36, lrow: 0.825, fsk: 1.6 },
    { id: 'chu1', gp: true, green: true, at: [37.5393, 127.115425], h: 226, why: "네이버 천호대교분기점 '천호사거리, 강일IC, 서울아산병원' 유턴 (서울 투어 둘째 회 2026-12-16, 올림픽대로 쪽에서 돌아 나오는 길 — 유턴에 네이버가 띄우는 그림): 하늘색 1(천호사거리)이 왼쪽으로 갈라져 돌아 나감 · 종합운동장 곧게, 초록 판 '천호사거리 강일IC' (네이버 화살표는 유턴 갈고리 — 앱에는 없어 ←)",
      br: { 0: { pic: 'jxs_chu1', lanes: [['천호사거리'], ['종합운동장']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['천호사거리', '강일IC'], 0, 'h'] } } },
      boards: { l: [0.324, 0.09, 0.52, 0.34], r: null }, vy: 0.38, lrow: 0.93, fsk: 1.8 },
    // v364 (서울 투어 둘째 회 2026-12-16): 네이버 화면을 따라 그린 4곳
    { id: 'jbu1', gp: true, blue: true, brown: true, at: [37.516778, 127.077022], h: 121, why: "네이버 종합운동장분기점 우회전 (서울 투어 둘째 회 2026-12-16, 올림픽대로에서 내려온 교차로 — 우회전에 네이버가 띄우는 그림): 하늘색 1(종합운동장)이 풀섬을 끼고 오른쪽으로 돌아 나감 · 잠실한강공원 좌회전 · 잠실아파트 2 곧게, 왼쪽 갈색 판 '← 잠실한강공원'",
      br: { 0: { pic: 'jxs_jbu1', lanes: [['잠실한강공원'], ['잠실아파트'], ['잠실아파트'], ['종합운동장']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['잠실한강공원'], 0, 'h'] } } },
      boards: { l: [0.045, 0.389, 0.319, 0.585], r: null }, vy: 0.45, lrow: 0.93, fsk: 2.0 },
    { id: 'ysm1', gp: true, green: true, gn: ['수산시장'], at: [37.517672, 126.936577], h: 80, why: "네이버 여의상류IC '올림픽대로, 수산시장' 우회전 (서울 투어 둘째 회 2026-12-16, 여의동로 동행 — 우회전에 네이버가 띄우는 그림): 하늘색 1(수산시장 올림픽대로)이 흰 빗금 옆으로 올라감 · 여의도 원효대교 곧게. 네이버 판은 초록 갈림 그림 판 하나(원효대교 여의도 ↑ · 올림픽대로 수산시장 →) — 앱은 그 자리에 초록 둘",
      br: { 0: { pic: 'jxs_ysm1', lanes: [['여의도', '원효대교'], ['수산시장', '올림픽대로']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['원효대교', '여의도'], 0, 's'], r: [['올림픽대로', '수산시장'], 0, 'h'] } } },
      boards: { l: [0.555, 0.094, 0.75, 0.424], r: [0.755, 0.094, 0.949, 0.424] }, vy: 0.4, lrow: 0.875, fsk: 2.3 },
    { id: 'jaj1', gp: true, green: true, at: [37.58019, 127.075831], h: 63, why: "네이버 장안지하차도 직진 (서울 투어 둘째 회 2026-12-16, 장안교 쪽으로 오르는 길 — 직진에 네이버가 띄우는 그림): 하늘색 3(용마산길 장안교 2 + 면목동 1)이 다리 위로 · 중랑교 좌회전 1. 네이버 판은 초록 셋 '← 중랑교 | ↑ 용마산길 장안교 | 군자교 →' + 위 작은 띠 둘 — 앱은 그 자리에 초록 둘",
      br: { 0: { pic: 'jxs_jaj1', lanes: [['중랑교'], ['용마산길', '장안교'], ['용마산길', '장안교'], ['면목동']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['중랑교'], 0, 'h'], r: [['용마산길', '장안교'], 0, 's'] } } },
      boards: { l: [0.289, 0.194, 0.564, 0.359], r: [0.574, 0.194, 0.85, 0.359] }, vy: 0.37, lrow: 0.865, fsk: 1.7 },
    { id: 'smb1', gp: true, blue: true, at: [37.517648, 126.935028], h: 143, why: "네이버 성모병원앞 직진 (서울 투어 둘째 회 2026-12-16, 63로 남동행 — 직진과 24 m 뒤 '올림픽대로' 좌회전에 네이버가 띄우는 그림): 붉은 포장 위 분홍 2(올림픽대로)가 앞으로 가다 왼쪽으로 굽음 · 63빌딩 좌회전 1, 파란 갈림 그림 판(여의동로 ↖ · 63빌딩 ← · 여의교 ↘ — 앱은 '올림픽대로 여의동로 ↑' 한 줄)",
      br: { 0: { pic: 'jxs_smb1', lanes: [['63빌딩'], ['올림픽', '대로'], ['올림픽', '대로']], cols: { b: 'p', g: 'p', p: 'p' },
        sign: { r: [['올림픽대로', '여의동로'], 0, 's'] } } },
      boards: { l: null, r: [0.619, 0.134, 0.979, 0.359] }, vy: 0.3, lrow: 0.89, fsk: 1.7 },
    // v359 (서울 투어 둘째 회 2026-12-16): 네이버 화면을 따라 그린 12곳
    { id: 'tbg1', gp: true, blue: true, at: [37.601588, 127.041272], h: 23, why: "네이버 '태릉, 북부간선도로' 오른쪽 방향 (서울 투어 둘째 회 2026-12-16, 종암로 북행 월곡역 앞 — 네이버는 130 m 안에서 이 그림): 월곡역 입구 1 · 정릉 3 좌회전 · 태릉 2(하늘색) 곧게 가다 오른쪽 고가 진입로로 · 태릉 2, 파란 판 한 장 8차로 차로판 '고려대 정릉 정릉 (종암·월곡동) 태릉 태릉 태릉 태릉 · 1~8차로' — 앱은 그 자리에 경로 차로 이름만",
      br: { 0: { pic: 'jxs_tbg1', lanes: [['월곡역', '입구'], ['정릉'], ['정릉'], ['정릉'], ['태릉'], ['태릉'], ['태릉'], ['태릉']], cols: { b: 'bb', g: 'bb', p: 'bb' },
        sign: { r: [['태릉', '5·6차로'], 0, 's'] } } },
      boards: { l: null, r: [0.305, 0.079, 0.779, 0.37] }, vy: 0.37, lrow: 0.835, fsk: 1.3 },
    { id: 'ssd1', gp: true, green: true, nxn: ['내부순환로'], at: [37.539449, 127.038845], h: 294, why: "네이버 성수대교분기점 '동부간선도로, 성수대교' 오른쪽 도시고속도로 출구 (서울 투어 둘째 회 2026-12-16, 강변북로 서행): 맞은편 차로 · 마포대교 한강대교 3 곧게 · 내부순환로 동부간선도로 2 와 분홍 1(구룡터널 성수대교)이 오른쪽으로 굽어 나감, 고가 아래 판 둘 '46·70 마포대교 한강대교 ↖' · '동부간선도로 61 성수대교 ↗'",
      br: { 0: { pic: 'jxs_ssd1', lanes: [['마포대교', '한강대교'], ['마포대교', '한강대교'], ['마포대교', '한강대교'], ['내부순환로', '동부', '간선도로'], ['내부순환로', '동부', '간선도로'], ['구룡터널', '성수대교']], cols: { b: 'p', g: 'p', p: 'p' },
        sign: { l: [['마포대교', '한강대교'], 0, 'ur'], r: [['동부간선도로', '성수대교'], 0, 'ur'] } } },
      boards: { l: [0.305, 0.164, 0.524, 0.359], r: [0.529, 0.164, 0.755, 0.359] }, vy: 0.38, lrow: 0.83, fsk: 1.3 },
    { id: 'ssu1', gp: true, green: true, at: [37.540499, 127.037287], h: 311, why: "네이버 성수대교분기점 '구룡터널, 언주로, 성수대교' 오른쪽 고가차도 진입 (서울 투어 둘째 회 2026-12-16, 강변북로에서 나온 연결로): 내부순환로 동부간선도로 2 곧게 · 분홍 1(구룡터널 성수대교)이 빗금 섬 오른쪽으로 갈라져 오름, 붉은 철골 다리 아래 판 둘 '61 동부간선도로 30 내부순환로 ↖' · '구룡터널 언주로 51 성수대교 ↗'",
      br: { 0: { pic: 'jxs_ssu1', lanes: [['내부순환로', '동부', '간선도로'], ['내부순환로', '동부', '간선도로'], ['구룡터널', '성수대교']], cols: { b: 'p', g: 'p', p: 'p' },
        sign: { l: [['동부간선도로', '내부순환로'], 0, 'ur'], r: [['구룡터널', '언주로 성수대교'], 0, 'ur'] } } },
      boards: { l: [0.284, 0.185, 0.524, 0.384], r: [0.562, 0.185, 0.8, 0.384] }, vy: 0.41, lrow: 0.84, fsk: 1.3, tab: 'none' },   // 네이버 둘째 갈림 그림엔 '18' 번호 띠가 없다 (없는 판 이름 → 띠 안 그림)
    { id: 'sjh1', gp: true, green: true, at: [37.535423, 127.034707], h: 184, why: "네이버 성수대교남단 '김포공항, 종합운동장' 오른쪽 도시고속도로 진입 (서울 투어 둘째 회 2026-12-16, 성수대교 남행 끝): 노란 중앙선 · 청담동 · 논현동 매봉터널 · 압구정동 서울세관 곧게 · 하늘색 1(종합운동장)과 김포공항 1 이 빗금 섬 오른쪽으로 굽어 고가로, 판 넷 중 큰 둘 '↑ 51 구룡터널 도산공원' · '김포공항 88 종합운동장 ↗' (멀리 작은 둘은 다음 갈림 것)",
      br: { 0: { pic: 'jxs_sjh1', lanes: [['청담동'], ['논현동', '매봉터널'], ['압구정동', '서울세관'], ['종합', '운동장'], ['김포공항']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['구룡터널', '도산공원'], 0, 's'], r: [['김포공항', '종합운동장'], 0, 'ur'] } } },
      boards: { l: [0.345, 0.169, 0.52, 0.329], r: [0.55, 0.169, 0.725, 0.329] }, vy: 0.34, lrow: 0.88, fsk: 1.3 },
    { id: 'ssl1', gp: true, green: true, at: [37.534424, 127.03329], h: 254, why: "네이버 성수대교남단 '종합운동장' 왼쪽 도로 주행 (서울 투어 둘째 회 2026-12-16, 올림픽대로 진입 고가): 하늘색 1(종합운동장)이 왼쪽으로 · 김포공항 1 이 오른쪽으로 갈라짐, 가운데 빗금 섬과 주황 봉, 판 둘 '88 종합운동장 ↖' · '김포공항 88 ↗'",
      br: { 0: { pic: 'jxs_ssl1', lanes: [['종합운동장'], ['김포공항']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['종합운동장'], 0, 'ur'], r: [['김포공항'], 0, 'ur'] } } },
      boards: { l: [0.27, 0.199, 0.52, 0.409], r: [0.574, 0.199, 0.824, 0.409] }, vy: 0.48, lrow: 0.89, fsk: 1.3 },
    { id: 'ysu1', gp: true, green: true, at: [37.517674, 126.938042], h: 86, why: "네이버 여의상류IC '올림픽대로(김포공항)' 오른쪽 방향 (서울 투어 둘째 회 2026-12-16, 여의도에서 나온 연결로): 노들길 수산시장 1 이 풀 둑 사이로 곧게 오름 · 하늘색 1(올림픽대로 공항방면)이 오른쪽으로 굽어 나감, 큰 판 한 장 '올림픽대로(종합운동장) 수산시장 ↑ · → 올림픽대로(김포공항)'",
      br: { 0: { pic: 'jxs_ysu1', lanes: [['노들길', '수산시장'], ['올림픽대로', '공항방면']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { r: [['올림픽대로', '(김포공항)'], 0, 'h'] } } },
      boards: { l: null, r: [0.505, 0.09, 0.96, 0.419] }, vy: 0.44, lrow: 0.905, fsk: 1.3 },
    { id: 'yhy1', gp: true, green: true, at: [37.529521, 126.910317], h: 345, why: "네이버 여의하류IC '양화대교, 여의도(국회의사당)' 오른쪽 도시고속도로 출구 (서울 투어 둘째 회 2026-12-16, 올림픽대로 서행): 김포공항 행주대교 4 곧게 · 분홍 1(국회의사당)이 오른쪽으로 갈라져 나감, 큰 판 한 장 '김포공항 성산대교 ↑ · ↗ 6 양화대교 여의도(국회의사당)'",
      br: { 0: { pic: 'jxs_yhy1', lanes: [['김포공항', '행주대교'], ['김포공항', '행주대교'], ['김포공항', '행주대교'], ['김포공항', '행주대교'], ['국회', '의사당']], cols: { b: 'p', g: 'p', p: 'p' },
        sign: { r: [['양화대교', '여의도(국회의사당)'], 0, 'ur'] } } },
      boards: { l: null, r: [0.545, 0.134, 0.965, 0.414] }, vy: 0.4, lrow: 0.885, fsk: 1.3 },
    { id: 'yhd1', gp: true, green: true, at: [37.530941, 126.910166], h: 355, why: "네이버 여의하류IC '여의도(국회의사당)' 오른쪽 도로 주행 (서울 투어 둘째 회 2026-12-16, 올림픽대로 출구 연결로): 양평동 양화대교 1 이 곧게 가다 왼쪽으로 · 분홍 1(국회의사당)이 오른쪽으로 굽어 나감, 큰 판 한 장 '양평동로터리 6 양화대교 ↑ · → 여의도(국회의사당)'",
      br: { 0: { pic: 'jxs_yhd1', lanes: [['양평동', '양화대교'], ['국회의사당']], cols: { b: 'p', g: 'p', p: 'p' },
        sign: { r: [['여의도', '(국회의사당)'], 0, 'h'] } } },
      boards: { l: null, r: [0.484, 0.085, 0.97, 0.419] }, vy: 0.36, lrow: 0.9, fsk: 1.3 },
    { id: 'geu1', gp: true, green: true, at: [37.60202, 127.020323], h: 110, why: "네이버 길음교 '미아사거리, 월곡역, 종암사거리' 왼쪽 방향 (서울 투어 둘째 회 2026-12-16, 정릉로 동행 내부순환로 고가 아래): 하늘색 2(미아사거리 · 종암동)가 잎 모양 빗금 섬을 끼고 갈라짐 · 미아리고개 2 곧게, 노란 점선, 판 한 장 '30 월곡역 51 종암사거리 ↑ · 51 미아사거리 ← · → 41 성신여대입구역'",
      br: { 0: { pic: 'jxs_geu1', lanes: [['미아', '사거리'], ['종암동'], ['미아리', '고개'], ['미아리', '고개']], cols: { b: 'bb', g: 'bb', p: 'bb' },
        sign: { r: [['월곡역', '종암사거리'], 0, 's'] } } },
      boards: { l: null, r: [0.329, 0.085, 0.72, 0.34] }, vy: 0.36, lrow: 0.9, fsk: 1.3 },
    { id: 'wgs1', gp: true, blue: true, at: [37.601715, 127.022647], h: 95, why: "네이버 '월곡역' 오른쪽 방향 (서울 투어 둘째 회 2026-12-16, 길음교 지나 고가 아래): 삼양로 1 좌회전 · 월곡동 1 · 하늘색 1(종암사거리) 곧게, 노란 빗금과 풀 섬, 파란 차로판 '삼양시장 1·2차로 · 동덕여대 3·4·5차로' — 앱은 그 자리에 경로 차로 이름만",
      br: { 0: { pic: 'jxs_wgs1', lanes: [['삼양로'], ['월곡동'], ['종암', '사거리']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { r: [['동덕여대', '3·4·5차로'], 0, 's'] } } },
      boards: { l: null, r: [0.324, 0.074, 0.67, 0.349] }, vy: 0.37, lrow: 0.88, fsk: 1.3 },
    { id: 'ghw1', gp: true, green: true, at: [37.60261, 127.02553], h: 46, why: "네이버 길음환승주차장 오른쪽 방향 (서울 투어 둘째 회 2026-12-16, 종암로 진입 전 넓은 교차로): 길음교 · 삼양동 길음뉴타운 좌회전 · 월곡역 · 연두 1(종암사거리) 곧게 · 정릉로48길 우회전, 긴 빗금 띠와 고가 기둥, 판 한 장 '30 월곡역 51 종암사거리 ↑ · 길음뉴타운 ← 41'",
      br: { 0: { pic: 'jxs_ghw1', lanes: [['길음교'], ['삼양동', '길음', '뉴타운'], ['월곡역'], ['종암', '사거리'], ['정릉로', '48길']], cols: { b: 'g', g: 'g', p: 'g' },
        sign: { r: [['월곡역', '종암사거리'], 0, 's'] } } },
      boards: { l: null, r: [0.319, 0.079, 0.67, 0.384] }, vy: 0.4, lrow: 0.83, fsk: 1.3 },
    { id: 'dbj1', gp: true, blue: true, at: [37.560682, 127.070238], h: 100, why: "네이버 '동부간선로' 오른쪽 도시고속도로 진입 (서울 투어 둘째 회 2026-12-16, 천호대로 동행 군자교 앞): 버스전용 · 천호대교 중곡동 · 천호대교 잠실대교 곧게 · 하늘색 1(동부간선로)이 오른쪽으로 꺾여 나감, 붉은 포장 칸, 파란 판 '군자교 · ↱ 61 동부간선로'",
      br: { 0: { pic: 'jxs_dbj1', lanes: [['24시간', '버스전용'], ['천호대교', '중곡동'], ['천호대교', '잠실대교'], ['동부', '간선로']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { r: [['동부간선로'], 0, 'h'] } } },
      boards: { l: null, r: [0.425, 0.134, 0.77, 0.37] }, vy: 0.37, lrow: 0.895, fsk: 1.3 },
    // v371: 서울 투어 2026-12-20 낮 화면 (에뮬레이터 네이버 앱) — 네이버 화면을 따라 그린 다섯 곳
    { id: 'ngr1', gp: true, green: true, at: [37.578718, 127.133879], h: 84, why: "네이버 남구리IC '서울, 강변북로' 오른쪽 고속도로 출구 (서울 투어 2026-12-20 새벽·낮, 세종포천고속도로 구리 방향): 안성 2 · 양평 1 곧게 왼쪽으로 굽음 · 분홍 2(서울)가 오른쪽으로 굽어 나감, 왼쪽 방호벽 초록 띠, 판 둘 '6 양평 100 토평IC ↖' · '1A 남구리 — 서울 70 강변북로 ↗'",
      br: { 0: { pic: 'jxs_ngr1', lanes: [['안성'], ['안성'], ['양평'], ['서울'], ['서울']], cols: { b: 'pp', g: 'pp', p: 'pp' },
        sign: { l: [['양평', '토평IC'], 0, 'ur'], r: [['서울', '강변북로'], 0, 'ur'] } } },
      boards: { l: [0.401, 0.172, 0.668, 0.439], r: [0.67, 0.172, 0.97, 0.439] }, vy: 0.32, lrow: 0.885, fsk: 1.5 },
    { id: 'oln1', gp: true, green: true, gn: ['올림픽대교'], at: [37.534066, 127.095782], h: 42, why: "네이버 올림픽대교북단 '올림픽대교, 동서울터미널' 오른쪽 도시고속도로 출구 (서울 투어 2026-12-20 낮, 강변북로 동행): 천호대교 4 곧게 · 하늘색 1(올림픽대교)이 오른쪽 돌담 옆으로 갈라져 나감, 빗금 띠, 판 둘 '46 천호대교 ↑' · '22 올림픽대교 북단 — 올림픽대교 60 동서울터미널 ↗'",
      br: { 0: { pic: 'jxs_oln1', lanes: [['천호대교'], ['천호대교'], ['천호대교'], ['천호대교'], ['올림픽', '대교']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['천호대교'], 0, 's'], r: [['올림픽대교', '동서울터미널'], 0, 'ur'] } } },
      boards: { l: [0.335, 0.159, 0.562, 0.37], r: [0.564, 0.159, 0.829, 0.37] }, vy: 0.37, lrow: 0.86, fsk: 1.35 },
    { id: 'bpn1', gp: true, green: true, at: [37.518482, 126.994585], h: 339, why: "네이버 반포대교북단 '강변북로' 오른쪽 도시고속도로 진입 (서울 투어 2026-12-20 낮, 반포대교 북행): 이태원 2 곧게 왼쪽으로 굽음 · 하늘색 1(강변북로)이 오른쪽으로 굽어 나감, 노란 중앙선과 난간, 판 한 장 '강변북로 70 (한강대교·영동대교) ↗'",
      br: { 0: { pic: 'jxs_bpn1', lanes: [['이태원'], ['이태원'], ['강변북로']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { r: [['강변북로', '(한강대교·영동대교)'], 0, 'ur'] } } },
      boards: { l: null, r: [0.571, 0.092, 0.965, 0.4] }, vy: 0.4, lrow: 0.935, fsk: 1.6 },
    { id: 'whn1', gp: true, green: true, at: [37.521466, 126.939675], h: 315, why: "네이버 원효대교남단 '원효대교' 오른쪽 방향 (서울 투어 2026-12-20 낮, 여의동로 북서행 시범아파트앞): 대방역 좌회전 1 · 마포대교 2 곧게 · 하늘색 1(원효대교)이 오른쪽 오르막으로 갈라짐, 노란 겹중앙선, 갈림 그림 판 한 장 '국회의사당 마포대교 ↑ · 대방역 ← · → 원효대교' (앱은 판 둘로 나눔)",
      br: { 0: { pic: 'jxs_whn1', lanes: [['대방역'], ['마포대교'], ['마포대교'], ['원효대교']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['마포대교', '국회의사당'], 0, 's'], r: [['원효대교'], 0, 'h'] } } },
      boards: { l: [0.441, 0.145, 0.635, 0.419], r: [0.637, 0.145, 0.829, 0.419] }, vy: 0.42, lrow: 0.91, fsk: 1.5 },
    { id: 'djb1', gp: true, green: true, at: [37.50659, 126.990581], h: 243, why: "네이버 동작대교분기점 '국립현충원, 동작대교' 오른쪽 도시고속도로 출구 (서울 투어 2026-12-20 낮, 올림픽대로 서행 — 두 번 지남): 김포공항 4 곧게 왼쪽으로 굽음 · 분홍 2(국립현충원 동작대교)가 오른쪽 풀밭 사이로 굽어 나감, 초록 울타리, 판 둘 '88 김포공항 여의상류IC ↑' · '중앙대(병원) 국립현충원 동작대교 ↗'",
      br: { 0: { pic: 'jxs_djb1', lanes: [['김포공항'], ['김포공항'], ['김포공항'], ['김포공항'], ['국립현충원', '동작대교'], ['국립현충원', '동작대교']], cols: { b: 'pp', g: 'pp', p: 'pp' },
        sign: { l: [['김포공항', '여의상류IC'], 0, 's'], r: [['중앙대(병원)', '국립현충원', '동작대교'], 0, 'ur'] } } },
      boards: { l: [0.295, 0.199, 0.637, 0.449], r: [0.64, 0.199, 0.979, 0.449] }, vy: 0.46, lrow: 0.89, fsk: 1.65 },
    // v377: 서울 투어 2026-12-20d 낮 화면 (에뮬레이터 네이버 앱) — 네이버 화면을 따라 그린 곳
    { id: 'bpl1', gp: true, green: true, at: [37.520112, 126.995972], h: 64, why: "네이버 반포대교북단 '마포대교' 왼쪽 고가차도 진입 (서울 투어 2026-12-20 낮, 반포대교 북행): 하늘색 1(일산 마포대교)이 흰 난간 사이 고가로 곧게 올라감 · 오른쪽 한 차로는 빗금 섬 옆으로 갈라져 내려감, 왼쪽 아래 강변북로, 판 둘 '70 마포대교 ↖' · '한남동 잠실대교 ↑'",
      br: { 0: { pic: 'jxs_bpl1', lanes: [['일산', '마포대교']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['마포대교'], 0, 'ur'], r: [['한남동', '잠실대교'], 0, 's'] } } },
      boards: { l: [0.295, 0.106, 0.568, 0.329], r: [0.576, 0.106, 0.852, 0.329] }, vy: 0.37, lrow: 0.92, fsk: 1.6 },
    { id: 'ysr1', gp: true, green: true, gside: 'r', at: [37.517628, 126.940471], h: 346, why: "네이버 여의상류IC '원효대교, 여의도(63빌딩)' 오른쪽 도로 주행 (서울 투어 2026-12-20 낮, 올림픽대로에서 나와 고가 밑): 하늘색 2(63빌딩 · 원효대교 마포대교) 곧게 · 오른쪽 1(김포공항 양화대교)은 오른쪽으로 굽음, 왼쪽 노란 빗금과 꼬깔, 양쪽 회색 기둥·벽, 판 둘 '원효대교 여의도(63빌딩) ↑ · 국회의사당 여의교 ←' · '인천공항 김포공항 ↗'",
      br: { 0: { pic: 'jxs_ysr1', lanes: [['63빌딩'], ['원효대교', '마포대교'], ['김포공항', '양화대교']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['원효대교', '여의도(63빌딩)'], 0, 's'], r: [['인천공항', '김포공항'], 0, 'ur'] } } },
      boards: { l: [0.358, 0.085, 0.59, 0.275], r: [0.66, 0.088, 0.895, 0.273] }, vy: 0.41, lrow: 0.895, fsk: 1.4 },
    { id: 'yjd1', gp: true, green: true, at: [37.460192, 127.026078], h: 100, why: "네이버 '양재대로, 양재IC' 고가차도 오른쪽 옆길 (서울 투어 2026-12-20 낮, 강남순환로 동행 양재 쪽): 수서IC 2 곧게 · 분홍 1(양재대로)이 빗금 섬 오른쪽으로 갈라짐, 양쪽 투명 방음벽, 노란 중앙선, 판 하나 '34 수서IC 매헌지하차도 ↑ · 양재대로 1 양재IC ↗' (앱은 판 둘로 나눔)",
      br: { 0: { pic: 'jxs_yjd1', lanes: [['수서IC'], ['수서IC'], ['양재대로']], cols: { b: 'p', g: 'p', p: 'p' },
        sign: { l: [['수서IC', '매헌지하차도'], 0, 's'], r: [['양재대로', '양재IC'], 0, 'ur'] } } },
      boards: { l: [0.356, 0.079, 0.555, 0.386], r: [0.557, 0.079, 0.739, 0.386] }, vy: 0.38, lrow: 0.915, fsk: 1.5 },
    { id: 'yji1', gp: true, green: true, at: [37.462415, 127.038678], h: 47, why: "네이버 양재IC '한남대교, 서초IC' 오른쪽 고속도로 진입 (서울 투어 2026-12-20 낮, 양재대로 북동행): 양재역 · 수서IC · 성남 곧게 · 분홍 1(한남대교)이 넷째 차로로 곧게 · 맨 오른쪽 부산은 오른쪽으로 굽어 나감, 갈림 그림 판 하나 '수서IC 염곡사거리 ↑ · 한남대교 ← · → 부산' (앱은 판 둘: 한남대교 ← · 수서IC 염곡사거리 ↑)",
      br: { 0: { pic: 'jxs_yji1', lanes: [['양재역'], ['수서IC'], ['성남'], ['한남', '대교'], ['부산']], cols: { b: 'p', g: 'p', p: 'p' },
        sign: { l: [['한남대교'], 0, 'h'], r: [['수서IC', '염곡사거리'], 0, 's'] } } },
      boards: { l: [0.315, 0.08, 0.481, 0.345], r: [0.483, 0.08, 0.65, 0.345] }, vy: 0.35, lrow: 0.86, fsk: 1.5 },
    { id: 'yji2', gp: true, green: true, at: [37.46348, 127.040341], h: 51, why: "네이버 양재IC '한남대교, 서초IC' 오른쪽 방향 (서울 투어 2026-12-20 낮, 앞 진입 안내 189 m 뒤 고가 밑): 양재역 · 수서IC 곧게, 빨강 흰 말뚝 분리선, 성남 곧게 · 분홍 1(한남대교)이 오른쪽으로 굽어 올라감, 노란 두 줄, 판 하나 '한남대교 88 · 서초IC 1 ↗'",
      br: { 0: { pic: 'jxs_yji2', lanes: [['양재역'], ['수서IC'], ['성남'], ['한남', '대교']], cols: { b: 'p', g: 'p', p: 'p' },
        sign: { r: [['한남대교', '서초IC'], 0, 'ur'] } } },
      boards: { l: null, r: [0.637, 0.139, 0.915, 0.392] }, vy: 0.32, lrow: 0.87, fsk: 1.5 },
    // v379: 서울 투어 2026-12-20d 낮 화면 둘째 묶음 (에뮬레이터 네이버 앱) — 네이버 화면을 따라 그린 곳
    { id: 'scj1', gp: true, green: true, at: [37.48402, 127.02591], h: 345, why: "네이버 서초IC '사당역, 예술의전당' 오른쪽 고속도로 출구 (서울 투어 2026-12-20 낮, 경부고속도로 북행): 한남 셋 · 고속터미널 곧게, 초록 1(사당역)이 흰 두 줄·빨강 말뚝 뒤에서 오른쪽으로 굽어 내려감, 왼쪽 방음벽, 판 하나 '사당역 예술의전당 ↗' (위 작은 판 '서초' 뺌)",
      br: { 0: { pic: 'jxs_scj1', lanes: [['한남'], ['한남'], ['한남'], ['고속', '터미널'], ['사당역']], cols: { b: 'g', g: 'g', p: 'g' },
        sign: { r: [['사당역', '예술의전당'], 0, 'ur'] } } },
      boards: { l: null, r: [0.67, 0.143, 0.985, 0.42] }, vy: 0.34, lrow: 0.85, fsk: 1.5 },
    { id: 'sdg1', gp: true, blue: true, at: [37.471822, 126.982922], h: 159, why: "네이버 사당IC '관악IC' 오른쪽 고가차도 진입 (서울 투어 2026-12-20 낮, 동작대로 남행 사당 쪽): 이수역(유턴) · 남태령 둘 곧게, 분홍 1(강남순환)이 교차로를 건너 오른쪽으로 살짝 휘어 고가로, 파란 갈림 그림 판 하나 '남태령 ↑ · 양재IC 강남순환로 ↶ · 관악IC 강남순환로 ↗' (앱은 판 둘: 남태령 ↑ · 관악IC 강남순환로 ↗)",
      br: { 0: { pic: 'jxs_sdg1', lanes: [['이수역'], ['남태령'], ['남태령'], ['강남', '순환']], cols: { b: 'p', g: 'p', p: 'p' },
        sign: { l: [['남태령'], 0, 's'], r: [['관악IC', '강남순환로'], 0, 'ur'] } } },
      boards: { l: [0.375, 0.13, 0.54, 0.35], r: [0.542, 0.13, 0.705, 0.35] }, vy: 0.34, lrow: 0.905, fsk: 1.5 },
    { id: 'oru1', gp: true, blue: true, at: [37.497763, 126.847278], h: 51, why: "네이버 오류IC '시흥IC' 오른쪽 방향 (서울 투어 2026-12-20 낮, 서부간선도로에서 남부순환로 쪽): 영등포역 고척교 둘 · 김포공항 곧게, 하늘색 1(시흥IC)이 흰 두 줄·빨강 빗금 뒤에서 오른쪽으로 굽어 나감, 파란 갈림 그림 판 하나 '고척스카이돔 ↑ · 김포공항 남부순환로 ← · 구로IC 남부순환로 →' (앱은 판 둘: 고척스카이돔 ↑ · 구로IC 남부순환로 →, 위 '오류IC' 작은 판 뺌)",
      br: { 0: { pic: 'jxs_oru1', lanes: [['영등포역', '고척교'], ['영등포역', '고척교'], ['김포공항'], ['시흥IC']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['고척', '스카이돔'], 0, 's'], r: [['구로IC', '남부순환로'], 0, 'h'] } } },
      boards: { l: [0.66, 0.315, 0.827, 0.555], r: [0.829, 0.315, 0.995, 0.555] }, vy: 0.37, lrow: 0.88, fsk: 1.5 },
    { id: 'chd1', gp: true, green: true, at: [37.535356, 127.097407], h: 43, why: "네이버 '천호대교, 올림픽대교' 오른쪽 방향 (서울 투어 2026-12-20 낮, 강변북로 동행 올림픽대교북단 앞): 천호대교 넷 곧게, 하늘색 1(올림픽대교)이 흰 빗금 뒤에서 오른쪽 끝으로 갈라져 내려감, 오른쪽 돌 옹벽, 판 둘 '천호대교 ↑' · '올림픽대교 동서울터미널 ↗' (위 '22 올림픽대교 북단' 뺌)",
      br: { 0: { pic: 'jxs_chd1', lanes: [['천호대교'], ['천호대교'], ['천호대교'], ['천호대교'], ['올림픽', '대교']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['천호대교'], 0, 's'], r: [['올림픽대교', '동서울터미널'], 0, 'ur'] } } },
      boards: { l: [0.34, 0.16, 0.56, 0.37], r: [0.57, 0.16, 0.825, 0.365] }, vy: 0.36, lrow: 0.855, fsk: 1.5 },
    { id: 'olb1', gp: true, green: true, at: [37.535919, 127.098075], h: 43, why: "네이버 올림픽대교북단 '올림픽대교' 왼쪽 도로 주행 (서울 투어 2026-12-20 낮, 앞 오른쪽 방향 안내 86 m 뒤): 하늘색 1(올림픽대교)이 왼쪽으로 굽어 올라감, 흰 빗금 섬 오른쪽 천호대교 곧게, 오른쪽 풀밭과 강, 판 둘 '올림픽대교 ↖' · '구리 천호대교 ↗'",
      br: { 0: { pic: 'jxs_olb1', lanes: [['올림픽대교'], ['천호대교']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['올림픽대교'], 0, 'ur'], r: [['구리', '천호대교'], 0, 'ur'] } } },
      boards: { l: [0.335, 0.105, 0.545, 0.33], r: [0.56, 0.105, 0.795, 0.33] }, vy: 0.33, lrow: 0.91, fsk: 1.5 },
    { id: 'sye1', gp: true, green: true, at: [37.530223, 126.951817], h: 57, why: "네이버 '서울역(서부)' 왼쪽 도로 주행 (서울 투어 2026-12-20 낮, 원효대교북단 앞 강변북로에서 나옴): 하늘색 1(서울역)이 노란 선 옆 왼쪽 끝으로 곧게, 가운데 용산 전자상가 곧게, 빗금 섬 오른쪽 강변북로 한남대교는 오른쪽으로 굽어 나감, 초록 갈림 그림 판 하나 '서울역(서부) ↑ · 전자상가 ↗ · 한남대교 ↗' (앱은 판 둘)",
      br: { 0: { pic: 'jxs_sye1', lanes: [['서울역'], ['용산', '전자상가'], ['강변북로', '한남대교']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['서울역(서부)'], 0, 's'], r: [['전자상가', '한남대교'], 0, 'ur'] } } },
      boards: { l: [0.46, 0.105, 0.63, 0.385], r: [0.632, 0.105, 0.805, 0.385] }, vy: 0.34, lrow: 0.86, fsk: 1.5 },
    // v382: 서울 투어 2026-12-20d 낮 화면 셋째 묶음 (에뮬레이터 네이버 앱) — 네이버 화면을 따라 그린 곳
    //   ycg1 · jrm1 은 칠한 차로가 가운데라 차로 평균으로는 갈래 쪽이 거꾸로 잡혀 gside 로 적음, hcw1 · nsp1 은 같은 교차로 같은 방향 유턴('국립현충원에서 유턴' · '녹사평역에서 유턴')에 좌회전·직진 차로 그림이 뜨지 않게 gn
    { id: 'ycg1', gp: true, green: true, gside: 'l', at: [37.573414, 126.80188], h: 155, why: "네이버 '양천길' 왼쪽 방향 (서울 투어 2026-12-20 낮, 방화대로 남행 김포공항 쪽 교차로): 김포 · 방화동 곧게, 하늘색 1(김포공항)이 교차로를 건너 풀 섬 오른쪽으로 굽음, 오른쪽 김포공항 둘, 초록 갈림 그림 판 하나 '양화대교 방화동 ↑ · 행주대교 강화,김포 ← · 시흥IC 김포공항 →' (앱은 판 둘)",
      br: { 0: { pic: 'jxs_ycg1', lanes: [['김포'], ['방화동'], ['김포공항'], ['김포공항'], ['김포공항']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['양화대교', '방화동'], 0, 's'], r: [['시흥IC', '김포공항'], 0, 'h'] } } },
      boards: { l: [0.38, 0.07, 0.565, 0.335], r: [0.567, 0.07, 0.755, 0.335] }, vy: 0.34, lrow: 0.875, fsk: 1.5 },
    { id: 'hcw1', gp: true, green: true, gn: ['사당역'], at: [37.503932, 126.975612], h: 235, why: "네이버 국립현충원 '사당역, 이수교차로' 좌회전 (서울 투어 2026-12-20 낮, 현충로 서행): 하늘색 3(사당역 이수교차로)이 교차로에서 왼쪽으로 크게 꺾임, 오른쪽 한강대교 곧게, 뒤 숲, 판 둘 '사당역 이수교차로 92 ←' · '6 21 양화대교 한강대교 ↑'",
      br: { 0: { pic: 'jxs_hcw1', lanes: [['사당역', '이수교차로'], ['사당역', '이수교차로'], ['사당역', '이수교차로'], ['한강대교']], cols: { b: 'bbb', g: 'bbb', p: 'bbb' },
        sign: { l: [['사당역', '이수교차로'], 0, 'h'], r: [['양화대교', '한강대교'], 0, 's'] } } },
      boards: { l: [0.29, 0.17, 0.565, 0.405], r: [0.575, 0.17, 0.85, 0.405] }, vy: 0.4, lrow: 0.85, fsk: 1.5 },
    { id: 'nsp1', gp: true, green: true, gn: ['남산'], at: [37.534101, 126.988154], h: 320, why: "네이버 녹사평역 '남산2·3호터널' 직진 (서울 투어 2026-12-20 낮, 녹사평대로 북행): 반포대교(유턴) · 삼각지 둘(좌회전), 하늘색 1(3호터널)이 곧게, 오른쪽 이태원역(우회전), 초록 줄 판 '← 삼각지역 · ↑ 남산2·3터널 · 이태원역 →' 과 그 밑 파란 '이태원로' (앱은 판 둘: 남산2·3터널 ↑ · 이태원역 →, 위 '녹사평역' 작은 판 뺌)",
      br: { 0: { pic: 'jxs_nsp1', lanes: [['반포대교'], ['삼각지'], ['삼각지'], ['3호터널'], ['이태원역']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['남산2·3터널'], 0, 's'], r: [['이태원역'], 0, 'h'] } } },
      boards: { l: [0.31, 0.285, 0.55, 0.42], r: [0.552, 0.285, 0.795, 0.42] }, vy: 0.42, lrow: 0.835, fsk: 1.5 },
    { id: 'nyg1', gp: true, green: true, at: [37.541716, 126.970812], h: 45, why: "네이버 남영역 '서울역(서부)' 좌회전 (서울 투어 2026-12-20 낮, 한강대로 북행): 초록 2(서울역)가 정지선 뒤에서 왼쪽으로 크게 꺾임, 오른쪽 남영 사거리 곧게 · 전자상가(우회전), 뒤 초록 철교 기둥, 초록 판 셋 '서울역(서부) ← · 21 남영삼거리 ↑ · 전자상가 →' (앱은 판 둘: 서울역(서부) ← · 남영삼거리 ↑, 위 '남영역' 작은 판 뺌)",
      br: { 0: { pic: 'jxs_nyg1', lanes: [['서울역'], ['서울역'], ['남영', '사거리'], ['전자상가']], cols: { b: 'gg', g: 'gg', p: 'gg' },
        sign: { l: [['서울역(서부)'], 0, 'h'], r: [['남영삼거리'], 0, 's'] } } },
      boards: { l: [0.415, 0.125, 0.705, 0.295], r: [0.707, 0.125, 0.985, 0.295] }, vy: 0.4, lrow: 0.88, fsk: 1.5 },
    { id: 'jrm1', gp: true, green: true, gside: 'r', at: [37.558756, 126.96928], h: 354, why: "네이버 중림동삼거리 '서대문역, 서울역, 문화역서울284' 우회전 (서울 투어 2026-12-20 낮, 서소문로 북행): 중림동(유턴), 초록 2(서대문)가 곧게 올라가 위에서 오른쪽으로 꺾임, 오른쪽 서울역(우회전), 왼쪽 노랑 검정 말뚝 줄, 초록 갈림 그림 판 하나 '60 서소문로 ← · 21 서대문역 서울역 문화역서울284 →' (앱은 판 둘)",
      br: { 0: { pic: 'jxs_jrm1', lanes: [['중림동'], ['서대문'], ['서대문'], ['서울역']], cols: { b: 'gg', g: 'gg', p: 'gg' },
        sign: { l: [['서소문로'], 0, 'h'], r: [['서대문역', '서울역'], 0, 'h'] } } },
      boards: { l: [0.455, 0.075, 0.635, 0.345], r: [0.637, 0.075, 0.815, 0.345] }, vy: 0.4, lrow: 0.85, fsk: 1.5 },
    // v384: 2026-12-21d 낮에 다시 달린 회 (에뮬레이터 네이버 앱) — 밤 화면이라 못 그렸던 곳을 낮 화면을 따라 그림
    { id: 'heg1', gp: true, green: true, at: [37.594495, 126.94825], h: 21, why: "네이버 홍은교차로 '내부순환로(북부간선도로·정릉)' 오른쪽 고가차도 진입 (2026-12-21 낮 다시 달림, 통일로 북행): 북악터널 둘 곧게, 분홍 1(내부순환로)이 오른쪽으로 갈라짐, 위 회색 고가도로, 초록 판 하나 '내부순환로 30 (북부간선도로,정릉) ↗' (위 '4 홍은' 작은 판 뺌)",
      br: { 0: { pic: 'jxs_heg1', lanes: [['북악터널'], ['북악터널'], ['내부순환로']], cols: { b: 'p', g: 'p', p: 'p' },
        sign: { r: [['내부순환로', '(북부간선도로,정릉)'], 0, 'ur'] } } },
      boards: { l: null, r: [0.455, 0.185, 0.81, 0.445] }, vy: 0.42, lrow: 0.9, fsk: 1.5 },
    { id: 'jsg1', gp: true, green: true, at: [37.524058, 126.993007], h: 151, why: "네이버 '잠수교' 고가차도 오른쪽 옆길 (2026-12-21 낮 다시 달림, 반포대교 북단 남행): 반포대교 둘이 왼쪽으로 굽음, 하늘색 1(잠수교 한남동)이 오른쪽으로 굽어 내려감, 왼쪽 높은 회색 옹벽, 초록 갈림 그림 판 하나 '예술의전당 반포대교 ↑ · 한남역 잠수교 ↗' (앱은 판 둘)",
      br: { 0: { pic: 'jxs_jsg1', lanes: [['반포대교'], ['반포대교'], ['잠수교', '한남동']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['예술의전당', '반포대교'], 0, 's'], r: [['한남역', '잠수교'], 0, 'ur'] } } },
      boards: { l: [0.49, 0.095, 0.685, 0.415], r: [0.687, 0.095, 0.885, 0.415] }, vy: 0.48, lrow: 0.88, fsk: 1.5 },
    { id: 'gyq1', gp: true, green: true, at: [37.574332, 126.867316], h: 313, why: "네이버 가양대교북단 '올림픽대로, 가양대교' 왼쪽 도로 주행 (2026-12-21 낮 다시 달림, 강변북로에서 가양대교로): 초록 1(가양대교)이 곧게 왼쪽 길로, 오른쪽 수색역이 오른쪽으로 굽음, 양쪽 숲, 초록 판 둘 '88 올림픽대로 가양대교 ↖' · '수색역 제2자유로 357 ↗'",
      br: { 0: { pic: 'jxs_gyq1', lanes: [['가양대교'], ['수색역']], cols: { b: 'g', g: 'g', p: 'g' },
        sign: { l: [['올림픽대로', '가양대교'], 0, 'ur'], r: [['수색역', '제2자유로'], 0, 'ur'] } } },
      boards: { l: [0.37, 0.09, 0.545, 0.345], r: [0.55, 0.09, 0.725, 0.345] }, vy: 0.36, lrow: 0.88, fsk: 1.3 },
    { id: 'gyq2', gp: true, green: true, at: [37.575023, 126.866092], h: 305, why: "네이버 가양대교북단 '가양대교(남쪽)' 왼쪽 도로 주행 (2026-12-21 낮 다시 달림): 하늘색 1(가양대교)이 곧게 판 밑으로, 오른쪽 일산 길이 콘크리트 난간 섬 오른쪽으로 갈라짐, 초록 판 둘 '88 가양대교 ↖' · '일산 ↗'",
      br: { 0: { pic: 'jxs_gyq2', lanes: [['가양대교']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['가양대교'], 0, 'ur'], r: [['일산'], 0, 'ur'] } } },
      boards: { l: [0.31, 0.095, 0.515, 0.365], r: [0.52, 0.095, 0.68, 0.365] }, vy: 0.37, lrow: 0.9, fsk: 1.3 },
    { id: 'wgy1', gp: true, green: true, at: [37.633386, 127.064174], h: 231, why: "네이버 월계1교 '동부간선도로(의정부)' 오른쪽 도시고속도로 진입 (2026-12-21 낮 다시 달림, 월계1교 남서행): 미아사거리 인덕대학 둘 곧게, 하늘색 1(동부간선도로)이 붉은 벽돌 담 모퉁이를 돌아 오른쪽으로, 초록 갈림 그림 판 하나 '미아사거리 인덕대학 ↑ · 동부간선도로(의정부) →' (앱은 판 둘)",
      br: { 0: { pic: 'jxs_wgy1', lanes: [['미아사거리', '인덕대학'], ['미아사거리', '인덕대학'], ['동부간선도로']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { r: [['동부간선도로', '(의정부)'], 0, 'h'] } } },
      boards: { l: null, r: [0.36, 0.075, 0.665, 0.305] }, vy: 0.31, lrow: 0.85, fsk: 1.5 },
    // v387: 2026-12-21d 낮에 다시 달린 회 (에뮬레이터 네이버 앱) — 밤 화면이라 못 그렸던 곳을 낮 화면을 따라 그림
    { id: 'yjc1', gp: true, green: true, at: [37.465051, 127.041912], h: 227, why: "네이버 양재IC '한남대교' 오른쪽 고속도로 진입 (2026-12-21 낮 다시 달림, 경부고속도로 북행): 성산대교 · 과천 안양 둘 곧게, 하늘색 2(한남대교)가 오른쪽으로 크게 굽어 나감, 초록 갈림 그림 판 하나 '과천 강남순환로 ↑ · 부산 ← · 한남대교 →' (앱은 경로 쪽 '한남대교 →' 만)",
      br: { 0: { pic: 'jxs_yjc1', lanes: [['성산대교'], ['과천', '안양'], ['과천', '안양'], ['한남대교'], ['한남대교']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { r: [['한남대교'], 0, 'h'] } } },
      boards: { l: null, r: [0.33, 0.085, 0.715, 0.345] }, vy: 0.36, lrow: 0.89, fsk: 1.8 },
    { id: 'gyq3', gp: true, green: true, at: [37.573352, 126.868556], h: 306, why: "네이버 가양대교북단 '제2자유로, 가양대교' 오른쪽 도시고속도로 출구 (2026-12-21 낮 다시 달림, 강변북로 서행): 행주대교 넷 곧게, 초록 1(가양대교)이 빗금 섬 오른쪽으로 곧게 올라감, 위 붉은 갈색 고가도로, 오른쪽 초록 판 하나 '357 제2자유로 88 가양대교 ↑ · 난지한강공원 →' (고가 밑 멀리 작은 판 둘은 뺌)",
      br: { 0: { pic: 'jxs_gyq3', lanes: [['행주대교'], ['행주대교'], ['행주대교'], ['가양대교']], cols: { b: 'g', g: 'g', p: 'g' },
        sign: { r: [['제2자유로', '가양대교'], 0, 's'] } } },
      boards: { l: null, r: [0.72, 0.48, 0.97, 0.695] }, vy: 0.36, lrow: 0.88, fsk: 1.8 },
    { id: 'gnb1', gp: true, green: true, at: [37.567483, 126.859561], h: 210, why: "네이버 가양대교남단 '남부순환로, 강서구청' 왼쪽 방향 (2026-12-21 낮 다시 달림, 가양대교 남행): 하늘색 2(남부순환로 강서구청)가 왼쪽에서 곧게, 오른쪽 종합운동장 여의도 · 김포공항 행주대교 둘이 회색 옹벽 오른쪽으로 갈라짐, 초록 판 하나 '올림픽대로 (종합운동장·김포공항) ↗' (다른 길 판 — 네이버대로)",
      br: { 0: { pic: 'jxs_gnb1', lanes: [['남부순환로', '강서구청'], ['남부순환로', '강서구청'], ['종합운동장', '여의도'], ['김포공항', '행주대교']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { r: [['올림픽대로', '(종합운동장·김포공항)'], 0, 'ur'] } } },
      boards: { l: null, r: [0.425, 0.095, 0.91, 0.42] }, vy: 0.42, lrow: 0.92, fsk: 2 },
    { id: 'yhb1', gp: true, green: true, at: [37.546351, 126.908148], h: 135, why: "네이버 양화대교북단 '합정역' 왼쪽 도시고속도로 출구 (2026-12-21 낮 다시 달림, 강변북로 동행): 분홍 1(합정역)이 흰 빗금 섬 왼쪽으로 크게 굽어 나감, 한남대교 마포대교 넷 곧게, 오른쪽 강, 초록 판 둘 '합정역 ↖' · '한남대교 서강대교 ↑'",
      br: { 0: { pic: 'jxs_yhb1', lanes: [['합정역'], ['한남대교', '마포대교'], ['한남대교', '마포대교'], ['한남대교', '마포대교'], ['한남대교', '마포대교']], cols: { b: 'p', g: 'p', p: 'p' },
        sign: { l: [['합정역'], 0, 'ur'], r: [['한남대교', '서강대교'], 0, 's'] } } },
      boards: { l: [0.26, 0.285, 0.435, 0.44], r: [0.44, 0.285, 0.655, 0.44] }, vy: 0.43, lrow: 0.86, fsk: 1.7 },
    // v393 그림 묶음 (네이버 화면을 따라 칠한 밑그림 → 낮 그림, 밤은 고른 낮 그림을 다시 밝힘)
    { id: 'cgj1', gp: true, green: true, at: [37.544524, 127.120024], h: 200, why: "네이버 천호대교분기점 '광장사거리, 광진교' 오른쪽 방향 (2026-12-21 낮, 올림픽대로 동행): 분홍 1(광진교)이 흰 두 줄 오른쪽으로 곧게 오르다 오른쪽으로 굽음, 왼쪽 천호사거리 1 곧게, 왼쪽 풀 둑, 초록 판 둘 '종합운동장 올림픽대교 천호사거리 ↑' · '광장사거리 광진교 ↗'",
      br: { 0: { pic: 'jxs_cgj1', lanes: [['천호사거리'], ['광진교']], cols: { b: 'p', g: 'p', p: 'p' },
        sign: { l: [['종합운동장', '올림픽대교', '천호사거리'], 0, 's'], r: [['광장사거리', '광진교'], 0, 'ur'] } } },
      boards: { l: [0.305, 0.1, 0.625, 0.34], r: [0.63, 0.1, 0.95, 0.34] }, vy: 0.36, lrow: 0.86, fsk: 1.8 },
    { id: 'jsb1', gp: true, green: true, at: [37.529982, 127.090817], h: 222, why: "네이버 잠실대교북단 '아차산역, 잠실대교' 오른쪽 도시고속도로 출구 (2026-12-21 낮, 강변북로 서행): 하늘색 1(아차산역 잠실대교)이 오른쪽 맨 끝 흰 두 줄 오른쪽으로 곧게 오르다 오른쪽으로 굽음, 왼쪽 한남대교 영동대교 넷, 위 왼쪽 큰 회색 고가 · 유리 건물, 오른쪽 방음벽, 초록 판 둘 '마포대교 영동대교 ↑' · '아차산역 잠실대교 ↗'",
      br: { 0: { pic: 'jxs_jsb1', lanes: [['한남대교', '영동대교'], ['한남대교', '영동대교'], ['한남대교', '영동대교'], ['한남대교', '영동대교'], ['아차산역', '잠실대교']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['마포대교', '영동대교'], 0, 's'], r: [['아차산역', '잠실대교'], 0, 'ur'] } } },
      boards: { l: [0.495, 0.165, 0.725, 0.375], r: [0.73, 0.165, 0.955, 0.375] }, vy: 0.39, lrow: 0.86, fsk: 1.7 },
    { id: 'gyn2', gp: true, green: true, at: [37.56688, 126.8579], h: 282, why: "네이버 가양대교남단 '김포공항, 행주대교' 오른쪽 도로 주행 (2026-12-21 낮, 가양대교 남행): 하늘색 1(김포공항 행주대교)이 가운데 오른쪽에서 곧게 오름, 왼쪽 여의도 종합운동장 1 이 흰 벽 따라 왼쪽으로 굽음, 오른쪽 벽 너머 강, 초록 판 둘 '종합운동장 ↖' · '김포공항 행주대교 ↗'",
      br: { 0: { pic: 'jxs_gyn2', lanes: [['여의도', '종합운동장'], ['김포공항', '행주대교']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['종합운동장'], 0, 'ur'], r: [['김포공항', '행주대교'], 0, 'ur'] } } },
      boards: { l: [0.26, 0.2, 0.45, 0.37], r: [0.48, 0.2, 0.67, 0.37] }, vy: 0.4, lrow: 0.9, fsk: 1.8 },
    { id: 'sci1', gp: true, green: true, at: [34.987404, 127.513494], h: 101, why: "네이버 순천IC '여수, 순천' 오른쪽 고속도로 출구 (2026-12-22 아침, 남해고속도로 동행): 하늘색 1(순천 여수)이 흰 두 줄 오른쪽으로 곧게 갈라져 오름, 왼쪽 진주 둘, 왼쪽 난간 너머 반대 차로, 초록 판 하나 '17 여수 순천 ↗'",
      br: { 0: { pic: 'jxs_sci1', lanes: [['진주'], ['진주'], ['순천', '여수']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { r: [['여수', '순천'], 0, 'ur'] } } },
      boards: { l: null, r: [0.39, 0.21, 0.755, 0.455] }, vy: 0.47, lrow: 0.87, fsk: 1.8 },
    { id: 'npg1', gp: true, green: true, at: [36.721037, 127.136496], h: 70, why: "네이버 남풍세IC '조치원, 아산' 오른쪽 고속도로 출구 (2026-12-22 아침, 천안논산고속도로 북행): 분홍 1(남풍세)이 오른쪽에서 곧게 오르다 오른쪽으로 굽어 나감, 왼쪽 천안 둘, 앞 회색 고가 밑, 초록 판 하나 '1 조치원 43 아산 ↗'",
      br: { 0: { pic: 'jxs_npg1', lanes: [['천안'], ['천안'], ['남풍세']], cols: { b: 'p', g: 'p', p: 'p' },
        sign: { r: [['조치원', '아산'], 0, 'ur'] } } },
      boards: { l: null, r: [0.43, 0.17, 0.725, 0.36] }, vy: 0.36, lrow: 0.7, fsk: 1.8 },
    // v395 그림 묶음 (2026-12-22c 낮에 다시 달린 고속도로 갈림 넷)
    { id: 'sgj1', gp: true, green: true, at: [37.290003, 127.10405], h: 85, why: "네이버 신갈분기점 '서울' 오른쪽 고속도로 출구 (2026-12-22c 낮 다시 달림, 영동고속도로 동행): 초록 1(서울)이 오른쪽 맨 끝에서 빗금 섬 오른쪽으로 오르다 오른쪽으로 굽어 나감, 왼쪽 용인 넷, 초록 판 하나 '13B 신갈분기점 / 1 서울 ↗'",
      br: { 0: { pic: 'jxs_sgj1', lanes: [['용인'], ['용인'], ['용인'], ['용인'], ['서울']], cols: { b: 'g', g: 'g', p: 'g' },
        sign: { r: [['서울'], 0, 'ur'] } } },
      boards: { l: null, r: [0.565, 0.115, 0.952, 0.43] }, vy: 0.35, lrow: 0.92, fsk: 1.7 },
    { id: 'jjb1', gp: true, green: true, at: [35.79562, 127.192103], h: 42, why: "네이버 전주분기점 '완주, 순천' 오른쪽 고속도로 출구 (2026-12-22c 낮 다시 달림): 초록 1(완주)이 오른쪽에서 빗금 섬 오른쪽으로 곧게 오름, 왼쪽 장수 둘, 초록 판 둘 '20 장수 ↑' · '27 완주 순천 ↗'",
      br: { 0: { pic: 'jxs_jjb1', lanes: [['장수'], ['장수'], ['완주']], cols: { b: 'g', g: 'g', p: 'g' },
        sign: { l: [['장수'], 0, 's'], r: [['완주', '순천'], 0, 'ur'] } } },
      boards: { l: [0.289, 0.075, 0.554, 0.347], r: [0.564, 0.075, 0.824, 0.347] }, vy: 0.36, lrow: 0.88, fsk: 1.5 },
    { id: 'grb1', gp: true, green: true, at: [35.755558, 128.373872], h: 334, why: "네이버 고령분기점 '광주대구고속도로, 광주, 함양' 오른쪽 고속도로 출구 (2026-12-22c 낮 다시 달림): 분홍 1(광주)이 오른쪽에서 곧게 오름, 왼쪽 김천 남성주 둘, 초록 판 하나 '9 고령분기점 / 12 광주·함양 / ↗ 동고령'",
      br: { 0: { pic: 'jxs_grb1', lanes: [['김천', '남성주'], ['김천', '남성주'], ['광주']], cols: { b: 'p', g: 'p', p: 'p' },
        sign: { r: [['광주·함양', '동고령'], 0, 'ur'] } } },
      boards: { l: null, r: [0.573, 0.075, 0.84, 0.443] }, vy: 0.45, lrow: 0.87, fsk: 1.6 },
    { id: 'msi1', gp: true, green: true, at: [37.266835, 127.189863], h: 306, why: "네이버 마성IC '마성, 광주(경기도), 봉담' 오른쪽 고속도로 출구 (2026-12-22c 낮 다시 달림, 영동고속도로 서행): 초록 1(광주 봉담)이 오른쪽 맨 끝에서 빗금 섬 오른쪽으로 오르다 오른쪽으로 굽어 나감, 왼쪽 인천 다섯, 초록 판 하나 '3A 3B 서용인분기점 · 14 마성 / 마성 광주(경기도) 봉담 ↗'",
      br: { 0: { pic: 'jxs_msi1', lanes: [['인천'], ['인천'], ['인천'], ['인천'], ['인천'], ['광주', '봉담']], cols: { b: 'g', g: 'g', p: 'g' },
        sign: { r: [['마성', '광주(경기도)', '봉담'], 0, 'ur'] } } },
      boards: { l: null, r: [0.42, 0.093, 0.773, 0.368] }, vy: 0.38, lrow: 0.84, fsk: 1.7 },
    // v397 그림 묶음 (2026-12-22d 낮 회 — 광주 문흥 · 김포 · 이천 백사)
    { id: 'bsa1', gp: true, green: true, at: [37.311983, 127.461281], h: 118, why: "네이버 백사교차로 '이천' 오른쪽 방향 (2026-12-22d 낮, 3번 국도 남행): 하늘색 1(이천)이 오른쪽 맨 끝에서 빗금 섬 오른쪽으로 곧게 오름, 왼쪽 충주 셋, 초록 판 하나 '이천 70 ↗'",
      br: { 0: { pic: 'jxs_bsa1', lanes: [['충주'], ['충주'], ['충주'], ['이천']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { r: [['이천'], 0, 'ur'] } } },
      boards: { l: null, r: [0.42, 0.1, 0.722, 0.385] }, vy: 0.4, lrow: 0.92, fsk: 1.5 },
    { id: 'bsa2', gp: true, green: true, at: [37.31154, 127.46873], h: 145, why: "네이버 백사교차로 '서울' 오른쪽 도로 주행 (2026-12-22d 낮): 하늘색 1(서울)이 오른쪽에서 곧게 오르다 오른쪽으로 굽어 나감, 왼쪽 충주 하나 왼쪽으로 굽음, 양끝 뾰족한 초록 판 하나 '◀ 3 충주 | 서울 3 ▶'",
      br: { 0: { pic: 'jxs_bsa2', lanes: [['충주'], ['서울']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['충주'], 0, 'h'], r: [['서울'], 0, 'h'] } } },
      boards: { l: [0.285, 0.137, 0.604, 0.327], r: [0.604, 0.137, 0.926, 0.327] }, vy: 0.35, lrow: 0.92, fsk: 1.7 },
    { id: 'gpk1', gp: true, green: true, at: [37.598741, 126.776862], h: 253, why: "네이버 김포IC '강화, 김포' 오른쪽 도로 주행 (2026-12-22d 낮, 김포IC 나간 뒤): 분홍 1(강화 김포)이 빗금 섬 오른쪽으로 오르다 오른쪽으로 굽음, 왼쪽 서울 김포공항 하나, 초록 판 둘 '48 서울 / 김포공항 ↖' · '강화 48 / 김포 ↗'",
      br: { 0: { pic: 'jxs_gpk1', lanes: [['서울', '김포공항'], ['강화', '김포']], cols: { b: 'p', g: 'p', p: 'p' },
        sign: { l: [['서울', '김포공항'], 0, 'ur'], r: [['강화', '김포'], 0, 'ur'] } } },
      boards: { l: [0.307, 0.12, 0.611, 0.365], r: [0.619, 0.12, 0.868, 0.365] }, vy: 0.39, lrow: 0.89, fsk: 2.2 },
    { id: 'jyr2', gp: true, green: true, at: [37.616946, 126.80188], h: 332, why: "네이버 자유로분기점 '판교·김포, 인천국제공항' 왼쪽 도로 주행 (2026-12-22d 낮, 진입 뒤 갈림): 하늘색 1(판교)이 왼쪽으로 비스듬히 곧게 오름, 오른쪽 빗금 섬 너머 일산 하나, 초록 판 둘 '100 판교·김포 / ↖ 인천공항' · '의정부 / 일산 ↗' (위 '경인항(김포)' 작은 판은 뺌)",
      br: { 0: { pic: 'jxs_jyr2', lanes: [['판교'], ['일산']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['판교·김포', '인천공항'], 0, 'ur'], r: [['의정부', '일산'], 0, 'ur'] } } },
      boards: { l: [0.324, 0.175, 0.611, 0.418], r: [0.621, 0.175, 0.87, 0.418] }, vy: 0.44, lrow: 0.89, fsk: 1.8 },
    { id: 'mhb1', gp: true, green: true, at: [35.192699, 126.929749], h: 104, why: "네이버 문흥분기점 '제2순환도로, 나주, 화순' 왼쪽 도로 주행 (2026-12-22d 낮): 초록 1(나주 화순)이 왼쪽에서 곧게 오르다 왼쪽으로 굽음, 오른쪽 동광주 하나, 초록 판 둘 '(제2순환도로) 77 나주 / 화순' · '29 동광주 ↗' (위 '남광주 · 무등산' 작은 판은 뺌)",
      br: { 0: { pic: 'jxs_mhb1', lanes: [['나주', '화순'], ['동광주']], cols: { b: 'g', g: 'g', p: 'g' },
        sign: { l: [['나주', '화순'], 0, 'x'], r: [['동광주'], 0, 'ur'] } } },
      boards: { l: [0.31, 0.205, 0.507, 0.42], r: [0.513, 0.205, 0.72, 0.42] }, vy: 0.43, lrow: 0.9, fsk: 2.2 },
    // v399 그림 묶음 (2026-12-22e · 22d 낮 화면 — 광양 · 광주 문흥 · 김포 · 인천 연수)
    { id: 'dgy1', gp: true, green: true, at: [34.959095, 127.656461], h: 271, why: "네이버 동광양IC '순천, 광양' 왼쪽 도로 주행 (2026-12-22e 낮, 남해고속도로 서행): 하늘색 2(순천 순천)가 왼쪽 두 차로로 곧게 오름, 오른쪽 진주 하나 오른쪽으로 굽어 나감, 초록 판 둘 '10 순천 / 광양 ↑' · '진주 / 옥곡 10 ↗'",
      br: { 0: { pic: 'jxs_dgy1', lanes: [['순천'], ['순천'], ['진주']], cols: { b: 'bb', g: 'bb', p: 'bb' },
        sign: { l: [['순천', '광양'], 0, 's'], r: [['진주', '옥곡'], 0, 'ur'] } } },
      boards: { l: [0.305, 0.055, 0.57, 0.325], r: [0.575, 0.055, 0.835, 0.325] }, vy: 0.34, lrow: 0.76, fsk: 1.7 },
    { id: 'mhx1', gp: true, green: true, at: [35.196773, 126.929093], h: 181, why: "네이버 문흥분기점 '제2순환도로, 화순, 동광주' 오른쪽 고속도로 출구 (2026-12-22d 낮, 호남고속도로 남행): 초록 1(나주 화순)이 빗금 섬 오른쪽에서 오르다 오른쪽으로 굽어 나감, 왼쪽 전주 · 서광주 · 용봉, 오른쪽 동광주, 초록 판 둘 '25 ↑ 전주 / 용봉' · '(제2순환도로) 화순 77 / 29 동광주 ↗' (위 '9-1 문흥' 판은 뺌)",
      br: { 0: { pic: 'jxs_mhx1', lanes: [['전주'], ['서광주'], ['용봉'], ['나주', '화순'], ['동광주']], cols: { b: 'g', g: 'g', p: 'g' },
        sign: { l: [['전주', '용봉'], 0, 's'], r: [['화순', '동광주'], 0, 'ur'] } } },
      boards: { l: [0.355, 0.2, 0.578, 0.44], r: [0.583, 0.2, 0.81, 0.44] }, vy: 0.45, lrow: 0.88, fsk: 1.9 },
    { id: 'gpx1', gp: true, green: true, at: [37.599238, 126.778706], h: 236, why: "네이버 김포IC '김포, 김포공항' 오른쪽 고속도로 출구 (2026-12-22d 낮, 수도권제1순환 남행): 분홍 1(김포)이 맨 오른쪽에서 오르다 오른쪽으로 크게 굽어 나감, 왼쪽 판교 넷 · 서울 하나, 초록 판 둘 '↑ 판교 100 / 인천국제공항' · '김포 48 / 김포공항 ↗' (위 '20 김포' 판은 뺌)",
      br: { 0: { pic: 'jxs_gpx1', lanes: [['판교'], ['판교'], ['판교'], ['판교'], ['서울'], ['김포']], cols: { b: 'p', g: 'p', p: 'p' },
        sign: { l: [['판교', '인천국제공항'], 0, 's'], r: [['김포', '김포공항'], 0, 'ur'] } } },
      boards: { l: [0.315, 0.17, 0.625, 0.42], r: [0.63, 0.17, 0.885, 0.42] }, vy: 0.41, lrow: 0.93, fsk: 1.5 },
    { id: 'ysb1', gp: true, green: true, at: [37.409007, 126.626054], h: 79, why: "네이버 연수분기점 '제3경인고속화도로, 소래포구, 남동공단' 왼쪽 도로 주행 (2026-12-22d 낮): 초록 2(남동공단 · 송도)가 왼쪽 두 차로로 비스듬히 곧게 오름, 오른쪽 빗금 섬 너머 안양 · 옥련, 초록 판 둘 '(제3경인) 소래포구 / ↑ 남동공단' · '(제2경인) 안양 / (경인) 인천항 / 옥련 ↗' (위 '4 연수분기점' 판은 뺌)",
      br: { 0: { pic: 'jxs_ysb1', lanes: [['남동', '공단'], ['송도'], ['안양'], ['옥련']], cols: { b: 'gg', g: 'gg', p: 'gg' },
        sign: { l: [['소래포구', '남동공단'], 0, 's'], r: [['안양', '인천항', '옥련'], 0, 'ur'] } } },
      boards: { l: [0.325, 0.155, 0.537, 0.37], r: [0.543, 0.155, 0.743, 0.37] }, vy: 0.41, lrow: 0.88, fsk: 1.5 },
    // v401 그림 묶음 (2026-12-21c · 22b · 20e 낮 화면 — 화성 양촌IC · 천안 남풍세IC교차로 · 서울 강변북로 가양)
    { id: 'ycn1', gp: true, green: true, at: [37.297948, 126.914528], h: 197, why: "네이버 양촌IC '수원' 오른쪽 방향 (2026-12-21c 낮): 분홍 1(수원)이 맨 오른쪽에서 곧게 오르다 빗금 섬 오른쪽으로 크게 굽어 나감, 왼쪽 발안 · 화성, 초록 판 하나 '42 수원 ↘'",
      br: { 0: { pic: 'jxs_ycn1', lanes: [['발안'], ['화성'], ['수원']], cols: { b: 'p', g: 'p', p: 'p' },
        sign: { r: [['수원'], 0, 'dr'] } } },
      boards: { l: null, r: [0.39, 0.17, 0.645, 0.385] }, vy: 0.4, lrow: 0.91, fsk: 1.7 },
    { id: 'nps1', gp: true, green: true, at: [36.719165, 127.140524], h: 197, why: "네이버 남풍세IC교차로 '안중, 아산' 오른쪽 도로 주행 (2026-12-22b 낮): 하늘색 1(아산)이 오른쪽 차로로 오르다 오른쪽으로 크게 굽음, 왼쪽 공주 하나, 초록 판 하나에 칸 둘 '1 43 공주 / 조치원 ↖' · '안중 / 아산 43 ↗'",
      br: { 0: { pic: 'jxs_nps1', lanes: [['공주'], ['아산']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['공주', '조치원'], 0, 'ur'], r: [['안중', '아산'], 0, 'ur'] } } },
      boards: { l: [0.35, 0.145, 0.625, 0.44], r: [0.635, 0.145, 0.91, 0.44] }, vy: 0.46, lrow: 0.91, fsk: 1.8 },
    { id: 'ghj2', gp: true, green: true, at: [37.549421, 126.878675], h: 329, why: "네이버 '김포공항, 행주대교' 오른쪽 방향 (2026-12-20e 낮, 강변북로 가양대교 북단 서행): 분홍 1(김포공항 행주대교)이 오른쪽 차로로 곧게 오르다 멀리 빗금 섬 오른쪽으로 갈라짐, 왼쪽 종합운동장 하나, 노란 겹중앙선 너머 반대 차로, 초록 화살 판 둘 위아래 '← 여의도' · '김포공항 / 행주대교 →'",
      br: { 0: { pic: 'jxs_ghj2', lanes: [['종합', '운동장'], ['김포공항', '행주대교']], cols: { b: 'p', g: 'p', p: 'p' },
        sign: { l: [['여의도'], 0, 'h'], r: [['김포공항', '행주대교'], 0, 'h'] } } },
      boards: { l: [0.385, 0.14, 0.525, 0.21], r: [0.41, 0.215, 0.55, 0.31] }, vy: 0.31, lrow: 0.71, fsk: 2.2 },
    // v408 그림 묶음 (2026-12-20e · 20f 낮 화면 — 서울 시흥IC · 동작대교분기점 · 여의하류IC 둘 · 노들로 국회의사당 · 성수대교분기점)
    { id: 'shg1', gp: true, green: true, at: [37.47939, 126.901255], h: 257, why: "네이버 시흥IC '원효대교, 구로디지털단지역' 오른쪽 방향 (2026-12-20e 낮): 하늘색 1(디지털단지)이 노란 점선 너머 맨 오른쪽에서 오르다 노란 빗금 섬 오른쪽으로 크게 굽어 나감, 왼쪽 김포공항 · 안양, 초록 판 둘 '안양 / 독산사거리 ↗' · '김포공항 ↑ → 원효대교 디지털단지역'",
      br: { 0: { pic: 'jxs_shg1', lanes: [['김포공항'], ['안양'], ['디지털단지']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['안양'], 0, 'ur', 'nf'], r: [['원효대교', '디지털단지역'], 0, 'h'] } } },
      boards: { l: [0.38, 0.113, 0.556, 0.24], r: [0.59, 0.173, 0.928, 0.413] }, vy: 0.24, lrow: 0.89, fsk: 2.2 },   // 작은 왼쪽 판에는 '독산사거리'가 안 들어가 '안양 ↗' 만
    { id: 'djk1', gp: true, green: true, at: [37.505122, 126.975307], h: 116, why: "네이버 동작대교분기점 '과천, 이수교차로' 오른쪽 도시고속도로 출구 (2026-12-20e 낮): 하늘색 1(양화대교)이 맨 오른쪽에서 오르다 오른쪽으로 크게 굽어 나감, 왼쪽 종합운동장 넷은 왼쪽으로 굽음, 초록 판 하나 '종합운동장 ↑ → 과천 / 이수교차로' (위 '동작대교분기점' 판은 뺌)",
      br: { 0: { pic: 'jxs_djk1', lanes: [['종합운동장'], ['종합운동장'], ['종합운동장'], ['종합운동장'], ['양화대교']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['종합', '운동장'], 0, 's'], r: [['과천', '이수교차로'], 0, 'ur'] } } },
      boards: { l: [0.544, 0.152, 0.745, 0.514], r: [0.745, 0.152, 0.976, 0.514] }, vy: 0.45, lrow: 0.95, fsk: 1.7 },
    { id: 'yhr2', gp: true, green: true, at: [37.535316, 126.905949], h: 124, why: "네이버 여의하류IC '양화대교, 양평동사거리' 오른쪽 도로 주행 (2026-12-20f 낮): 하늘색 1(양평동 양화대교)이 빗금 섬 앞에서 오른쪽으로 크게 꺾여 나감, 왼쪽 종합운동장 · 국회의사당, 초록 판 하나 '영등포로터리 여의도 ↑ ↘ 양화대교 / 양평동사거리'",
      br: { 0: { pic: 'jxs_yhr2', lanes: [['종합운동장'], ['국회의사당'], ['양평동', '양화대교']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['영등포', '로터리'], 0, 's'], r: [['양화대교', '양평동사거리'], 0, 'dr'] } } },
      boards: { l: [0.534, 0.072, 0.735, 0.42], r: [0.735, 0.072, 0.966, 0.42] }, vy: 0.43, lrow: 0.915, fsk: 2.1 },
    { id: 'yhr3', gp: true, green: true, at: [37.536672, 126.9022], h: 307, why: "네이버 여의하류IC '양화대교' 오른쪽 방향 (2026-12-20f 낮): 하늘색 1(양화대교 합정역)이 맨 오른쪽 차로로 오르다 빗금 섬 오른쪽으로 갈라짐, 왼쪽 김포공항 둘, 초록 판 둘 '↑ 김포공항 / 월드컵대교 / 성산대교' · '양화대교 6 ↗'",
      br: { 0: { pic: 'jxs_yhr3', lanes: [['김포공항', '양화교'], ['김포공항', '월드컵경기장'], ['양화대교', '합정역']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['김포공항', '성산대교'], 0, 's'], r: [['양화대교'], 0, 'ur'] } } },
      boards: { l: [0.41, 0.166, 0.597, 0.328], r: [0.599, 0.166, 0.783, 0.328] }, vy: 0.33, lrow: 0.76, fsk: 1.8 },   // 왼쪽 판에 세 이름이 안 들어가 '월드컵대교'는 뺌
    { id: 'kpg1', gp: true, gn: ['국회의사당'], green: true, at: [37.52893, 126.909517], h: 341, why: "네이버 '김포공항, 국회의사당, 여의도' 오른쪽 방향 (2026-12-20f 낮, 노들로): 하늘색 1(국회의사당)이 풀 섬 오른쪽으로 비스듬히 곧게 오름, 왼쪽 성산대교 · 양화대교, 초록 판 하나 '양화대교 ↑ 양화대교 ↑ 국회의사당 ↑'",
      br: { 0: { pic: 'jxs_kpg1', lanes: [['성산대교'], ['양화대교'], ['국회의사당']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['양화대교'], 0, 's'], r: [['국회의사당'], 0, 's'] } } },
      boards: { l: [0.3, 0.1, 0.55, 0.37], r: [0.55, 0.1, 0.8, 0.37] }, vy: 0.37, lrow: 0.78, fsk: 2.4 },   // gn: 29 m 옆 '종합운동장' 오른쪽 진입(t1220e_14)은 다른 차로라 이 그림을 쓰지 않는다
    { id: 'ssj3', gp: true, green: true, at: [37.541224, 127.034491], h: 290, why: "네이버 성수대교분기점 '마포대교, 한강대교' 왼쪽 도로 주행 (2026-12-20f 낮): 하늘색 1(일산)이 왼쪽 차로로 오름, 빗금 섬 너머 상계동, 겹실선 너머 내부순환로 동부간선도로 둘, 뒤 붉은 다리, 초록 판 둘 '마포대교 한강대교 ↓↓' · '61 동부간선도로 / 30 내부순환로 ↗'",
      br: { 0: { pic: 'jxs_ssj3', lanes: [['일산'], ['상계동'], ['내부순환로', '동부간선도로'], ['내부순환로', '동부간선도로']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['마포대교', '한강대교'], 0, 'd2'], r: [['동부간선도로', '내부순환로'], 0, 'ur'] } } },
      boards: { l: [0.289, 0.09, 0.557, 0.298], r: [0.627, 0.09, 0.944, 0.298] }, vy: 0.33, lrow: 0.755, fsk: 1.7, tab: 'none' },   // 오른쪽 판 위 나들목 번호 '18' 은 네이버 판에 없다
    // v410 그림 묶음 (2026-12-20e · 20f · 24b 낮 화면 — 담양IC · 내지교차로 · 강일IC · 성수대교북단 · 염창분기점 · 여의하류IC 종합운동장)
    { id: 'dyg1', gp: true, green: true, at: [35.282948, 126.978025], h: 181, why: "네이버 담양IC '광주, 고창, 담양분기점' 오른쪽 도로 주행 (2026-12-24b 낮): 하늘색 1(광주 고창)이 빗금 섬 오른쪽으로 크게 굽어 나감, 왼쪽 함양 순창, 초록 판 둘 '12 함양 순창 ↖' · '광주 고창 담양분기점 12 ↗'",
      br: { 0: { pic: 'jxs_dyg1', lanes: [['함양', '순창'], ['광주', '고창']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['함양', '순창'], 12, 'ur'], r: [['광주 고창', '담양분기점'], 12, 'ur'] } } },
      boards: { l: [0.348, 0.09, 0.598, 0.33], r: [0.6, 0.09, 0.849, 0.33] }, vy: 0.4, lrow: 0.89, fsk: 1.2 },
    { id: 'njg1', gp: true, green: true, at: [35.095061, 126.940648], h: 168, why: "네이버 내지교차로 '보성, 화순' 왼쪽 도로 주행 (2026-12-24b 낮): 하늘색 2(벌교 보성 화순)가 왼쪽 두 차로로 오름, 가운데 내지마을 둘, 빗금 섬 너머 남계마을, 초록 판 하나 '보성 화순 ↑ → 너릿재 내지마을 → 남계마을'",
      br: { 0: { pic: 'jxs_njg1', lanes: [['보성', '화순'], ['보성', '화순'], ['내지마을'], ['내지마을'], ['남계마을']], cols: { b: 'bb', g: 'bb', p: 'bb' },
        sign: { l: [['보성', '화순'], 0, 's'], r: [['내지마을', '남계마을'], 0, 'h'] } } },
      boards: { l: [0.352, 0.114, 0.539, 0.46], r: [0.539, 0.114, 0.726, 0.46] }, vy: 0.3, lrow: 0.82, fsk: 1.45 },
    { id: 'gil2', gp: true, green: true, at: [37.570923, 127.167319], h: 326, why: "네이버 강일IC '구리, 남양주' 왼쪽 도로 주행 (2026-12-20f 낮): 하늘색 2(구리 남양주)가 왼쪽 두 차로로 곧게, 토평 와부 둘, 흰 겹선 너머 잠실 둘은 오른쪽으로 굽어 나감, 초록 판 둘 '7A 강일 김포공항 종합운동장 ↗' · '강일 7B 춘천 팔당대교 ↗' (둘 다 오른쪽 출구)",
      br: { 0: { pic: 'jxs_gil2', lanes: [['구리', '남양주'], ['구리', '남양주'], ['토평', '와부'], ['토평', '와부'], ['잠실'], ['잠실']], cols: { b: 'bb', g: 'bb', p: 'bb' },
        sign: { l: [['김포공항', '종합운동장'], 0, 'ur', 'nf'], r: [['춘천', '팔당대교'], 0, 'ur'] } } },
      boards: { l: [0.55, 0.135, 0.733, 0.303], r: [0.751, 0.135, 0.931, 0.303] }, vy: 0.35, lrow: 0.77, fsk: 1.5 },
    { id: 'ssb2', gp: true, green: true, at: [37.540319, 127.038729], h: 290, why: "네이버 성수대교북단 '한남역, 용비교' 오른쪽 방향 (2026-12-20f 낮): 하늘색 1(한남역 용비교)이 빗금 섬 오른쪽으로 오르다 멀리 오른쪽으로 굽음, 왼쪽 강변북로 천호대교는 왼쪽으로 크게 굽음, 초록 판 둘 '강변북로(천호대교) 70 ←' · '51 한남역 용비교 ↑'",
      br: { 0: { pic: 'jxs_ssb2', lanes: [['강변북로', '천호대교'], ['한남역', '용비교']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['강변북로', '(천호대교)'], 0, 'h'], r: [['한남역', '용비교'], 0, 's'] } } },
      boards: { l: [0.353, 0.094, 0.623, 0.316], r: [0.625, 0.094, 0.892, 0.316] }, vy: 0.36, lrow: 0.87, fsk: 1.5 },
    { id: 'yca1', gp: true, green: true, at: [37.552042, 126.881376], h: 291, why: "네이버 염창분기점 '안양, 목동아파트' 오른쪽 도시고속도로 출구 (2026-12-20f 낮): 하늘색 1(목동아파트 양화교)이 빗금 섬 오른쪽으로 갈라짐, 왼쪽 행주대교 김포공항 넷, 오른쪽 난간 너머 한강, 초록 판 하나 '김포공항 가양대교 ↑ → 안양 / 목동아파트'",
      br: { 0: { pic: 'jxs_yca1', lanes: [['행주대교', '김포공항'], ['행주대교', '김포공항'], ['행주대교', '김포공항'], ['행주대교', '김포공항'], ['목동아파트', '양화교']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['김포공항', '가양대교'], 0, 's'], r: [['안양', '목동아파트'], 0, 'ur'] } } },
      boards: { l: [0.41, 0.089, 0.58, 0.368], r: [0.58, 0.089, 0.751, 0.368] }, vy: 0.26, lrow: 0.875, fsk: 1.7 },
    { id: 'kpg2', gp: true, gn: ['종합운동장'], green: true, at: [37.529195, 126.909498], h: 349, why: "네이버 여의하류IC '종합운동장' 오른쪽 도시고속도로 진입 (2026-12-20e 낮, kpg1 29 m 옆): 하늘색 1(종합운동장)이 빗금 섬 앞에서 오른쪽으로 크게 꺾여 나감, 왼쪽 성산대교 · 양화대교, 초록 판 하나 '양화대교 ↑ 양화대교 ↑ 국회의사당 ↑ 종합운동장 ⤵'",
      br: { 0: { pic: 'jxs_kpg2', lanes: [['성산대교'], ['양화대교'], ['종합', '운동장']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['양화대교', '국회의사당'], 0, 's'], r: [['종합운동장'], 0, 'dr'] } } },
      boards: { l: [0.3, 0.1, 0.55, 0.37], r: [0.55, 0.1, 0.8, 0.37] }, vy: 0.37, lrow: 0.82, fsk: 2.2 },
    // v412 그림 묶음 (2026-12-24c 낮 화면 — 강릉IC 둘 · 임실IC · 하남IC · 공주IC · 김포IC · 사상IC · 가산IC)
    { id: 'grn1', gp: true, green: true, at: [37.746747, 128.839457], h: 348, why: "네이버 강릉IC '강릉' 오른쪽 고속도로 출구 (2026-12-24c 낮): 분홍 1(강릉)이 빗금 섬 오른쪽으로 크게 굽어 나감, 왼쪽 양양 · 서울, 초록 판 하나 '강릉 35 ↗'",
      br: { 0: { pic: 'jxs_grn1', lanes: [['양양'], ['서울'], ['강릉']], cols: { b: 'p', g: 'p', p: 'p' },
        sign: { r: [['강릉'], 0, 'ur'] } } },
      boards: { l: null, r: [0.528, 0.12, 0.854, 0.367] }, vy: 0.34, lrow: 0.875, fsk: 1.35 },
    { id: 'grn2', gp: true, green: true, at: [37.739586, 128.852977], h: 146, why: "네이버 강릉IC '대관령, 성산' 오른쪽 도로 주행 (2026-12-24c 낮): 하늘색 1(대관령 성산)이 빗금 섬 오른쪽으로 크게 굽어 나감, 왼쪽 강릉 하나, 초록 판 둘 '35 ↑ 동해 강릉' · '대관령 성산 35 ↗'",
      br: { 0: { pic: 'jxs_grn2', lanes: [['강릉'], ['대관령', '성산']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['동해', '강릉'], 0, 's'], r: [['대관령', '성산'], 0, 'ur'] } } },
      boards: { l: [0.326, 0.087, 0.59, 0.359], r: [0.59, 0.087, 0.854, 0.359] }, vy: 0.36, lrow: 0.875, fsk: 1.6 },
    { id: 'ims1', gp: true, green: true, at: [35.629325, 127.29499], h: 115, why: "네이버 임실IC(임실교차로) '임실IC, 임실' 오른쪽 방향 (2026-12-24c 낮): 하늘색 1(고속도로 임실)이 흰 겹선 오른쪽에서 오른쪽으로 꺾여 나감, 왼쪽 남원 둘, 초록 도식 판 하나 '구례 남원 ↑ → 임실IC 임실'",
      br: { 0: { pic: 'jxs_ims1', lanes: [['남원'], ['남원'], ['고속도로', '임실']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['구례', '남원'], 0, 's'], r: [['임실IC', '임실'], 0, 'h'] } } },
      boards: { l: [0.392, 0.138, 0.556, 0.412], r: [0.556, 0.138, 0.72, 0.412] }, vy: 0.33, lrow: 0.9, fsk: 1.95 },
    { id: 'hni1', gp: true, green: true, at: [37.527675, 127.221199], h: 223, why: "네이버 하남IC '대전, 호법' 왼쪽 도로 주행 (2026-12-24c 낮): 하늘색 1(대전 호법)이 왼쪽으로 크게 굽음, 오른쪽 서울 판교 하나, 초록 판 둘 '35 대전 호법 ↖' · '서울 100 판교 ↗'",
      br: { 0: { pic: 'jxs_hni1', lanes: [['대전', '호법'], ['서울', '판교']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['대전', '호법'], 35, 'ur'], r: [['서울', '판교'], 100, 'ur'] } } },
      boards: { l: [0.298, 0.093, 0.541, 0.367], r: [0.541, 0.093, 0.789, 0.367] }, vy: 0.36, lrow: 0.865, fsk: 1.25 },
    { id: 'gju1', gp: true, green: true, at: [36.491035, 127.120777], h: 228, why: "네이버 공주IC '당진, 공주분기점' 왼쪽 도로 주행 (2026-12-24c 낮): 하늘색 1(당진)이 왼쪽 차로로 오름, 흰 점선 두 줄 너머 공주 하나는 오른쪽으로 굽음, 초록 판 둘 '당진 151 ↑ 30 공주분기점' · '32 공주 ↗' (위 '10B 공주')",
      br: { 0: { pic: 'jxs_gju1', lanes: [['당진'], ['공주']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { l: [['당진', '공주분기점'], 0, 's'], r: [['공주'], 0, 'ur'] } } },
      boards: { l: [0.29, 0.162, 0.565, 0.42], r: [0.565, 0.162, 0.828, 0.42] }, vy: 0.41, lrow: 0.915, fsk: 1.2 },
    { id: 'gpo1', gp: true, green: true, at: [37.597217, 126.778102], h: 356, why: "네이버 김포IC '판교, 인천공항' 왼쪽 도로 주행 (2026-12-24c 낮): 초록 1(판교)이 풀 언덕 뒤로 왼쪽으로 크게 굽음, 오른쪽 일산 하나, 초록 판 둘 '100 판교 / 130 인천공항 ↖' · '일산 77 / 자유로 100 ↗'",
      br: { 0: { pic: 'jxs_gpo1', lanes: [['판교'], ['일산']], cols: { b: 'g', g: 'g', p: 'g' },
        sign: { l: [['판교', '인천공항'], 100, 'ur'], r: [['일산', '자유로'], 100, 'ur'] } } },
      boards: { l: [0.3, 0.097, 0.592, 0.368], r: [0.592, 0.097, 0.865, 0.368] }, vy: 0.35, lrow: 0.935, fsk: 1.2 },
    { id: 'sas1', gp: true, green: true, at: [35.152451, 128.971811], h: 103, why: "네이버 사상IC '하단, 주례, 구포' 오른쪽 고속도로 출구 (2026-12-24c 낮): 하늘색 2(하단 주례 구포)가 빗금 섬 오른쪽으로 나감, 왼쪽 동서고가로 둘, 초록 판 하나 '30 하단 사상 ↗' (위 '5 사상')",
      br: { 0: { pic: 'jxs_sas1', lanes: [['동서', '고가로'], ['동서', '고가로'], ['하단', '주례', '구포'], ['하단', '주례', '구포']], cols: { b: 'bb', g: 'bb', p: 'bb' },
        sign: { r: [['하단', '사상'], 0, 'ur'] } } },
      boards: { l: null, r: [0.523, 0.138, 0.84, 0.327] }, vy: 0.26, lrow: 0.885, fsk: 1.3 },
    { id: 'gsn1', gp: true, green: true, at: [36.091186, 128.536048], h: 7, why: "네이버 가산IC 왼쪽 도로 주행 (2026-12-24c 낮): 하늘색 1(가산IC)이 톨게이트 쪽으로 곧게, 오른쪽 천평리 하나, 초록 판 하나 '천평리 / 가산면사무소 →'",
      br: { 0: { pic: 'jxs_gsn1', lanes: [['가산IC'], ['천평리']], cols: { b: 'b', g: 'b', p: 'b' },
        sign: { r: [['천평리', '가산면사무소'], 0, 'h'] } } },
      boards: { l: null, r: [0.45, 0.096, 0.822, 0.349] }, vy: 0.33, lrow: 0.92, fsk: 1.5 },
  ];
  // v311: 고속도로 갈림 자료(junc_dest)가 없는 일반도로·도시고속도로 자리(탄천IC)는 안내 지점(경로 점)과 그 앞 경로 방향으로 (JX_SPOT gp)
  function jxSpotGuideRow(g) {
    if (!g || !nav.pts || !nav.pts.length) return null;
    // v387: 목적지(88)·경유지(87) 안내는 갈림 그림 자리가 아니다 (투어 t1221e_45 의 목적지가 양재IC 'jxs_yjc1' 자리 35 m 안이라 그림이 떴다)
    if (g.t === 87 || g.t === 88) return null;
    const k = Math.min(g.i, nav.pts.length - 1), p = nav.pts[k], h = bearing(nav.pts[Math.max(0, k - 3)], p);
    // v314: 같은 안내 지점이라도 경로가 그림의 칠한 갈래 반대쪽으로 가면 그 그림이 아니다 (판교분기점 북행 일산 길 '일산, 평촌' 왼쪽 도로 주행에
    //   '구리, 성남' 갈래를 분홍으로 칠한 n222 가 떴다). 왼쪽·오른쪽이 없는 안내(직진)는 그대로
    const tk = g.t === 1 ? 's' : turnKind0(g), gs =   // 직진(1)은 straightForkSide → juncSplitAt → 여기로 다시 돌아오므로 보지 않는다
      /(^|_)(k?l|sl|sharp_l|inl|outl|over_l|oside_l|under_l|side_l)$/.test(tk) ? 'l' : /(^|_)(k?r|sr|sharp_r|inr|outr|over_r|oside_r|under_r|side_r)$/.test(tk) ? 'r' : '';
    const goSide = (c) => {
      if (c.gside) return c.gside;   // v330 칠한 갈래 쪽을 줄에 적는다 (질마교차로: 가운데 분홍 차로가 오른쪽 갈래인데 차로 평균으로는 왼쪽으로 잡혀 그림이 안 떴다)
      const L = JX2_LANES[c.br && c.br[0] && c.br[0].pic];
      if (!L || !gs) return '';
      const go = L.filter((q) => q[2]), ot = L.filter((q) => !q[2]);
      if (!go.length || !ot.length) return '';
      const m = (a) => a.reduce((s, q) => s + q[0], 0) / a.length;
      return m(go) > m(ot) ? 'r' : 'l';
    };
    // v361 gn: 같은 자리에서 같은 쪽으로 가는 안내가 둘인 곳(여의교 남행 — '대방역' 오른쪽 방향은 넷째 차로, '서울교' 우회전은 다섯째 차로. 네이버는 차로를 달리 칠한 그림 둘) —
    //   줄에 적은 방면 낱말이 안내에 있을 때만 그 그림 (없으면 그림 없이 카드만 — 다른 차로를 칠한 그림을 띄우지 않는다)
    const gs0 = String(g.s || '');
    // v368 nxn: 같은 출구 안내라도 그 뒤 갈림에서 어디로 가느냐에 따라 네이버가 다른 차로를 칠하는 곳 (성수대교분기점 '동부간선도로, 성수대교' 오른쪽 출구 —
    //   구룡터널·성수대교로 가면 맨 오른쪽 차로, 180 m 뒤 '동부간선도로, 내부순환로' 고가차도 왼쪽 옆길로 가면 그 왼쪽 두 차로. 서울 투어 t1220b_11):
    //   다음 안내(400 m 안)에 줄에 적은 낱말이 있으면 그 그림을 쓰지 않는다 — 다른 차로를 칠한 그림 대신 일반 그림
    const gi = nav.guides ? nav.guides.indexOf(g) : -1, ng = gi >= 0 ? nav.guides[gi + 1] : null, lastI = nav.cum ? nav.cum.length - 1 : -1;
    const ns0 = ng && lastI >= 0 && nav.cum[Math.min(ng.i, lastI)] - nav.cum[Math.min(g.i, lastI)] <= 400 ? String(ng.s || '') : '';
    return JX_SPOT.find((c) => c.gp && angleDiff(c.h, h) <= 45 && haversine(p, { lat: c.at[0], lng: c.at[1] }) <= 40 && (!gs || goSide(c) !== (gs === 'l' ? 'r' : 'l')) &&
      (!c.gn || c.gn.some((w) => gs0.indexOf(w) >= 0)) && (!c.nxn || !c.nxn.some((w) => ns0.indexOf(w) >= 0))) || null;
  }
  function jxSpotAt(g) {
    const gr = jxSpotGuideRow(g);
    if (gr) return { row: gr, b: gr.br[0] };
    const s = g ? juncSplitAt(g) : null;
    if (!s) return null;
    const row = JX_SPOT.find((c) => !c.gp && angleDiff(c.h, s.r.h) <= 45 && haversine(s.r, { lat: c.at[0], lng: c.at[1] }) <= 60);
    if (!row) return null;
    // 경로 갈래: 안내 방면이 그 갈래 방면에 있으면 그 갈래 (판교분기점 '서울' — OSM '일산;구리' 갈래가 점 하나뿐이라 juncSplitAt 이 출구로 본다), 아니면 juncSplitAt
    const j = juncInfo(g), names = (j && j.names) || [];
    const nb = s.r.br.findIndex((x) => jdNames(x.dest).some((n) => names.includes(n)));
    const b = row.br[nb >= 0 ? nb : s.go];
    return b ? { row, b } : null;
  }
  // 이 안내에서 쓸 곳마다 그림 (낮·밤 그림이 다 있을 때만) — 'jxs_<id>' 또는 null
  const jxSpotPic = (g) => { const sp = jxSpotAt(g); return sp && jxHas2(sp.b.pic) ? sp.b.pic : null; };
  // 그 그림의 차로 글자 · 차로 색 · 표지 (lc: 이 갈림 색깔 유도선 색 'g'·'p'·'b')
  function jxSpotCfg(g, lc) {
    const sp = jxSpotAt(g);
    if (!sp) return null;
    const b = sp.b;
    let key = b.cols && b.cols[lc] ? lc : null;
    if (!key && b.next) {
      const gi = nav.guides ? nav.guides.indexOf(g) : -1, nx = gi >= 0 ? nav.guides[gi + 1] : null;
      if (nx && nav.cum && nav.cum[Math.min(nx.i, nav.cum.length - 1)] - nav.cum[Math.min(g.i, nav.cum.length - 1)] < 500) {
        const hit = b.next.find((e) => (nx.s || '').indexOf("'" + e[0]) >= 0);
        if (hit) key = hit[1];
      }
    }
    const lanes = Array.isArray(b.lanes) ? b.lanes : (key && b.lanes[key]) || b.lanes.def;
    return { id: sp.row.id, pic: b.pic, key, lanes, cols: key && b.cols ? b.cols[key] : null, bd: b.boards || sp.row.boards, bdN: b.boardsN || sp.row.boardsN || null, blue: !!sp.row.blue, green: !!sp.row.green, brown: !!sp.row.brown, sign: b.sign || null, vy: b.vy || sp.row.vy || null, rot: b.rot || null, tab: sp.row.tab || null, tabR: !!sp.row.tabR, lrow: b.lrow || sp.row.lrow || null, at: b.at || null, fsk: sp.row.fsk || null, loose: !!sp.row.loose };   // v320 at · fsk · loose
  }
  function jxShape2(j, g) {
    if (!j || !NV_KINDS.has(j.kind)) return null;
    g = g || nav.next;
    const spot = jxSpotPic(g);   // v298 곳마다 그림이 먼저
    if (spot) return spot;
    const c = jxConfig(j, g);
    if (!c) return null;
    let sh = jx2ShapeOf(c);
    if (sh === 'x41' && jxCurveAt(g)) {
      const cv = jxCurveRow(g);
      sh = cv.two && jxHas2(cv.two.shape) ? cv.two.shape : 'x41c';   // v297: 출구 두 차로 그림이 있으면 그것
    }
    return JX2_NEAR[sh].find(jxHas2) || null;
  }
  // v253 (jx 비교표): 이 안내 지점의 정밀도로지도 차로 단면 — 안내 지점 150m 앞 ~ 450m 뒤 단면 중 갈 차로가 가장 많은 것(같으면 가까운 것).
  //   네이버 그림의 차로 수와 맞다: 신갈JC 하행 'SB|S|S|S|R' = 본선 4 + 출구 1, 기흥IC 'S|S|S|SR|R|R' = 출구 2, 판교IC 'SB|S|S|S|S|R|R' = 출구 2
  function jxLaneAt(g) {
    if (!g || !nav.cum || !nav.cum.length) return null;
    const sg = nav.cum[Math.min(g.i, nav.cum.length - 1)];
    let best = null;
    for (const x of ensureRouteForks()) {
      const d = x.at - sg;
      if (d < -150 || d > 450) continue;
      if (!best || x.ok.length > best.ok.length || (x.ok.length === best.ok.length && Math.abs(d) < Math.abs(best.at - sg))) best = x;
    }
    return best;
  }
  // v253 (jx 비교표 1번): 네이버가 확대 그림을 안 띄우는 곳 — 본선 그대로(판교JC 학의 쪽)와 이름 없는 일반 갈림('서울' 방면 왼쪽 방향, 팔당)에는
  //   그림 칸 없이 안내 카드·차로 줄만. 본선 그대로라도 차로 단면이 있는 분기점(신갈JC '대전')은 네이버처럼 그림을 띄운다
  // v298: 앞 그림을 그대로 둘 다음 안내인가 — 바로 다음 안내 · 앞 안내에서 250m 안 · 그 갈림점이 연결로 안(junc_dest ex.l)
  function jxHoldPrev(pg, g) {
    if (!nav.guides || !nav.cum) return false;
    const a = nav.guides.indexOf(pg), b = nav.guides.indexOf(g);
    if (a < 0 || b !== a + 1) return false;
    if (jxNoPicAt(g)) return false;   // v337: 네이버가 그 안내에서 그림 없이 카드만 띄운 곳 — 앞 갈림을 지나면 바로 카드만 (월곶분기점 '수원, 서안산' 156 m, 판교IC '판교' 왼쪽 도로)
    if (jxSpotPic(g)) return false;   // v359: 다음 안내에 네이버 화면을 따라 그린 제 그림이 있으면 바로 그 그림 (성수대교분기점 '구룡터널, 언주로' — 네이버가 181 m 뒤 갈림 그림을 103 m 앞에서 띄움, 서울 투어 t1216b_01)
    const last = nav.cum.length - 1;
    if (nav.cum[Math.min(g.i, last)] - nav.cum[Math.min(pg.i, last)] > 250) return false;
    const sp = juncSplitAt(g);
    return !!(sp && sp.r.ex && sp.r.ex.l);
  }
  function juncWanted(g, j) {
    if (!j) return false;
    if (jxNoPicAt(g)) return false;   // v293: 네이버가 같은 자리에서 그림을 안 띄운 곳
    if (j.kind === 'main') return !!jxLaneAt(g) || !!jxSpotPic(g);   // v298: 네이버가 본선 유지에도 그림을 띄우는 곳 (판교분기점 서울)
    if (j.kind === 'fork') return !!(j.place || j.hwy || j.gp);
    return true;
  }
  // v293 (부모 세션 '네이버가 그림을 안 띄우면 우리도 안 띄운다' — keys 2026-11-28 네이버 같은 자리 330·150m, naver-fork-straight-2026-11-28.md 5절):
  //   at: 안내 지점(경로 점), h: 그 앞 경로 방향
  const JX_NOPIC = [
    { at: [37.307116, 127.105801], h: 170, why: "네이버 보정교차로삼거리 '신갈' 오른쪽 도로 주행 337·174m — 카드만, 확대 그림 없음" },
    { at: [37.476577, 127.130979], h: 231, why: "네이버 송파IC 연결로 안 '송파' 오른쪽 도로 주행 131·104m — 확대 그림 없음" },
    // v327 (운전자 '자주 가는 곳부터' — 예전 파란 그림이 뜨던 곳, 네이버 에뮬레이터 2026-12-05 같은 경로 −299 m 부터): 네이버는 그림 없이 카드만
    { at: [37.427363, 127.125701], h: 264, why: "네이버 성남IC '일산, 판교' 왼쪽 도로 주행 (운전 6회) — 확대 그림 없음" },
    { at: [37.267589, 127.102244], h: 138, why: "네이버 수원신갈IC '서울, 신갈분기점' 왼쪽 도로 주행 (운전 5회) — 확대 그림 없음" },
    // v328 (다음 묶음, 네이버 에뮬레이터 2026-12-06): 그림 없이 카드만
    { at: [37.454984, 126.634024], h: 30, why: "네이버 '인천항, 서울' 지하차도 오른쪽 옆길 (운전 5회) — 확대 그림 없음" },
    { at: [35.144467, 128.123467], h: 224, why: "네이버 죽봉교차로 '죽봉마을' 오른쪽 (운전 5회) — 확대 그림 없음" },
    { at: [37.497338, 126.675785], h: 3, why: "네이버 석남진출로 '부평(산곡동), 서부여성회관역' 오른쪽 (운전 5회) — 확대 그림 없음" },
    { at: [35.158165, 128.142365], h: 154, why: "네이버 원촌교차로 '하동, 사천' 오른쪽 (운전 5회) — 확대 그림 없음" },
    { at: [35.155985, 128.140147], h: 37, why: "네이버 원촌교차로 '진주종합경기장, 진주혁신도시' 오른쪽 (운전 5회) — 확대 그림 없음" },
    { at: [37.645943, 126.908681], h: 300, why: "네이버 '고양시청' 고가차도 오른쪽 옆길 (운전 5회) — 확대 그림 없음" },
    { at: [37.443632, 126.632468], h: 350, why: "네이버 능해고가교 '숭의역' 왼쪽 고가차도 진입 459~43m (운전 3회, 2026-12-07 고가 끝까지 가는 경로로 다시 확인) — 카드만, 확대 그림 없음" },
    { at: [37.604518, 126.839292], h: 29, why: "네이버 강매교차로 '원흥, 행신' 왼쪽 도로 주행 (운전 1회, 2026-12-07 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    { at: [37.565070, 127.151871], h: 257, why: "네이버 강동고덕IC '춘천, 팔당대교' 오른쪽 도로 주행 442~42m (운전 1회, 2026-12-07 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    { at: [37.303150, 126.962700], h: 47, why: "네이버 월암IC '성균관대역, 의왕(월암)' 오른쪽 463~56m (운전 1회, 2026-12-07 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    { at: [37.542904, 126.887774], h: 158, why: "네이버 양평교 '목동' 오른쪽 309~42m (운전 1회, 2026-12-07 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    { at: [37.529925, 126.874745], h: 192, why: "네이버 SBS방송센터 '양천구청, 목동7·14단지' 오른쪽 방향 451~59m (운전 1회, 2026-12-07 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    { at: [36.372724, 128.144784], h: 78, why: "네이버 남상주IC '거창, 김천' 오른쪽 방향 142~56m (운전 1회, 2026-12-07 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    { at: [37.604920, 126.835945], h: 207, why: "네이버 강매IC '파주, 고양' 오른쪽 방향 291~48m (운전 1회, 2026-12-07 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    { at: [37.144362, 128.201309], h: 239, why: "네이버 용두교사거리 '제천세무서' 오른쪽 방향 454~44m (운전 1회, 2026-12-07 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    { at: [36.369675, 128.140925], h: 196, why: "네이버 남상주IC '청주, 화서' 오른쪽 도로 주행 293~42m (운전 1회, 2026-12-07 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    // v332 (다음 10곳, 네이버 에뮬레이터 2026-12-08)
    { at: [37.246988, 127.240683], h: 283, why: "네이버 용인휴게소(인천방향) 오른쪽 453~48m (운전 1회, 2026-12-08 에뮬레이터 확인) — 휴게소 카드만, 확대 그림 없음" },
    { at: [35.509544, 129.335018], h: 111, why: "네이버 명동삼거리 '용연공단, 석유화학공단' 오른쪽 443~42m (운전 1회, 2026-12-08 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    // v333 (다음 10곳, 네이버 에뮬레이터 2026-12-08)
    { at: [36.820634, 126.974363], h: 118, why: "네이버 아산IC '천안' 오른쪽 방향 154~3m (운전 1회, 2026-12-08 에뮬레이터 확인) — 톨게이트 지나 카드만, 확대 그림 없음" },
    { at: [35.142793, 128.104599], h: 280, why: "네이버 화개교차로 '사천, 사천IC, 진주' 오른쪽 방향 446~53m (운전 1회, 2026-12-08 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    { at: [37.506355, 126.673407], h: 92, why: "네이버 석남제1고가교 왼쪽 고가차도 진입 442~56m (운전 1회, 2026-12-08 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    { at: [35.517684, 129.306503], h: 91, why: "네이버 감나무진사거리 '석유화학공단' 왼쪽 고가차도 진입 453~42m (운전 1회, 2026-12-08 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    { at: [37.449191, 126.631332], h: 172, why: "네이버 능해고가교 '송도국제도시' 왼쪽 고가차도 진입 453~42m (운전 1회, 2026-12-08 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    { at: [37.526683, 126.849516], h: 338, why: "네이버 화곡고가사거리 '화곡역, 화곡터널' 왼쪽 고가차도 진입 443~58m (운전 1회, 2026-12-08 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    { at: [37.395961, 126.670410], h: 221, why: "네이버 송도국제교 '경제자유구역청' 왼쪽 고가차도 진입 157~42m (운전 1회, 2026-12-08 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    // v334 (다음 10곳, 네이버 에뮬레이터 2026-12-08)
    { at: [37.300892, 126.968918], h: 97, why: "네이버 밤밭지하차도 '화서역' 왼쪽 지하차도 진입 458~40m (운전 1회, 2026-12-08 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    { at: [37.496605, 127.111275], h: 251, why: "네이버 가락시장입구 '양재IC, 수서IC' 왼쪽 지하차도 진입 437~42m (운전 1회, 2026-12-08 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    { at: [37.495133, 127.106942], h: 68, why: "네이버 가락시장입구 '길동사거리, 방이역' 왼쪽 지하차도 진입 443~42m (운전 1회, 2026-12-08 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    { at: [37.434380, 126.634403], h: 170, why: "네이버 옹암지하차도 '경제자유구역, 송도' 왼쪽 지하차도 진입 440~43m (운전 1회, 2026-12-08 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    { at: [37.476619, 127.120581], h: 106, why: "네이버 위례중앙지하차도 왼쪽 지하차도 진입 56m (그 앞은 '왼쪽 주행' 카드) (운전 1회, 2026-12-08 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    { at: [37.214834, 126.999530], h: 138, why: "네이버 '용주사, 융릉·건릉' 오른쪽 지하차도 진입 455~42m (운전 1회, 2026-12-08 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    { at: [37.454984, 126.634024], h: 30, why: "네이버 '인천항, 서울' 지하차도 오른쪽 옆길 462~64m (운전 1회, 2026-12-08 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    { at: [37.508107, 126.678608], h: 182, why: "네이버 '청라국제도시, 부평구청' 지하차도 오른쪽 옆길 149~56m (운전 1회, 2026-12-08 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    // v335 (다음 10곳, 네이버 에뮬레이터 2026-12-08)
    { at: [37.199975, 126.988453], h: 265, why: "네이버 수기교차로 '정남, 고시길' 지하차도 오른쪽 옆길 456~42m (운전 1회, 2026-12-08 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    { at: [37.434133, 126.707592], h: 167, why: "네이버 '인천공항, 남동IC' 고가차도 오른쪽 옆길 459~56m (운전 1회, 2026-12-08 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    { at: [37.398257, 126.652770], h: 37, why: "네이버 '인천국제공항, 소래포구' 고가차도 오른쪽 옆길 444~56m (운전 1회, 2026-12-08 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    { at: [37.499221, 126.672746], h: 90, why: "네이버 석남사거리 유턴 뒤 '경인고속도로' 고가차도 오른쪽 옆길 79·18m (운전 1회, 2026-12-08 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    { at: [37.428244, 126.709287], h: 164, why: "네이버 남동IC '남동IC' 오른쪽 고속도로 진입 459~42m (운전 1회, 2026-12-08 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    // v336 (다음 10곳, 네이버 에뮬레이터 2026-12-08)
    { at: [37.385283, 127.069518], h: 16, why: "네이버 서판교IC '안양성남고속도로, 안양, 판교' 오른쪽 고속도로 출구 448~43m (운전 1회, 2026-12-08 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    { at: [36.826340, 126.969044], h: 163, why: "네이버 아산IC '아산IC, 경부고속도로' 오른쪽 고속도로 진입 445~56m (운전 1회, 2026-12-08 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    { at: [37.394792, 127.101503], h: 356, why: "네이버 판교IC 연결로 '판교' 왼쪽 도로 주행 149·53m (그 앞은 '분당, 판교, 수지' 출구 그림) (운전 1회, 2026-12-08 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    { at: [37.587725, 126.843611], h: 306, why: "네이버 육갑문 '성산대교, 한강공원(난지)' 오른쪽 443~59m (운전 1회, 2026-12-08 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    { at: [37.566824, 127.151806], h: 242, why: "네이버 강동고덕IC '안성, 포천' 왼쪽 고속도로 진입 156·42m (운전 1회, 2026-12-08 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    // v337 (다음 10곳, 네이버 에뮬레이터 2026-12-08)
    { at: [37.386229, 126.749269], h: 64, why: "네이버 월곶분기점 '영동고속도로, 수원, 서안산' 오른쪽 도로 주행 156·56m (그 앞 229m 는 '부천·인천' 진입 그림) (운전 1회, 2026-12-08 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    { at: [37.514298, 126.625922], h: 337, why: "네이버 남청라IC '서울, 남청라' 오른쪽 고속도로 출구 451~53m (운전 1회, 2026-12-08 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    { at: [36.873397, 126.921848], h: 177, why: "네이버 영인IC '아산, 인주' 오른쪽 고속도로 출구 445~56m (운전 1회, 2026-12-08 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    { at: [37.586939, 126.935563], h: 7, why: "네이버 홍제교차로 '홍은사거리' 오른쪽 도시고속도로 출구 458~43m (운전 1회, 2026-12-08 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    // v338 (새 목록, 2026-12-09 에뮬레이터 확인)
    { at: [37.509062, 126.875949], h: 214, why: "네이버 오금교 '구로구청, 구로역, 양천구청' 오른쪽 방향 (운전 1회, 2026-12-09 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    { at: [37.604711, 126.868574], h: 166, why: "네이버 화전사거리 '수색역' 왼쪽 방향 445~57m (운전 1회, 2026-12-09 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    { at: [35.510650, 129.344100], h: 141, why: "네이버 SK삼거리 '고래박물관' 왼쪽 방향 459~42m (운전 1회, 2026-12-09 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    { at: [37.505812, 126.752071], h: 270, why: "네이버 '판교, 김포, 중동IC' 지하차도 오른쪽 옆길 291~43m (운전 1회, 2026-12-09 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    { at: [37.605044, 126.839497], h: 214, why: "네이버 행주산성분기점 '서울, 파주' 오른쪽 도로 주행 447~42m (운전 1회, 2026-12-09 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    { at: [37.607401, 126.841514], h: 214, why: "네이버 강매교차로 '서울, 파주' 오른쪽 방향 450~51m (운전 1회, 2026-12-09 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    // v339 (새 목록 이어서, 2026-12-09 에뮬레이터 확인)
    { at: [35.149255, 128.128026], h: 39, why: "네이버 '창원, 문산' 오른쪽 방향 458~45m (진주휴게소 옆, 운전 1회, 2026-12-09 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    { at: [37.423496, 126.637023], h: 168, why: "네이버 '오른쪽 방향' 428~59m (송도, 운전 1회, 2026-12-09 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    { at: [37.419624, 126.637960], h: 168, why: "네이버 '인천항크루즈터미널' 오른쪽 방향 308~43m (운전 1회, 2026-12-09 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    { at: [37.501650, 126.676176], h: 3, why: "네이버 '오른쪽 도로 주행' 446~57m (인천 석남동, 운전 1회, 2026-12-09 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    { at: [37.603736, 126.824948], h: 108, why: "네이버 '행주산성' 오른쪽 방향 456~46m (행신동, 운전 1회, 2026-12-09 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    // v340 (새 목록 이어서, 2026-12-09 에뮬레이터 확인)
    { at: [37.585940, 126.876402], h: 177, why: "네이버 '월드컵경기장' 왼쪽 방향 465~48m (상암동, 운전 1회, 2026-12-09 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    { at: [37.509107, 126.676484], h: 3, why: "네이버 '서인천, 가정3동' 오른쪽 방향 459~43m (인천 가정동, 운전 1회, 2026-12-09 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    { at: [37.595863, 126.777585], h: 104, why: "네이버 '서울, 김포공항' 왼쪽 방향 448~48m (김포대교 남단, 운전 1회, 2026-12-09 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    { at: [37.590261, 126.804413], h: 258, why: "네이버 '오른쪽 방향' 443~44m (방화대교 남단, 운전 1회, 2026-12-09 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    { at: [37.477016, 127.119077], h: 142, why: "네이버 '왼쪽 도로 주행' 314~46m (장지동, 운전 1회, 2026-12-09 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    { at: [37.494954, 126.675326], h: 183, why: "네이버 '인천, 도화, 동암' 왼쪽 방향 460~58m (가좌동, 운전 1회, 2026-12-09 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    { at: [36.498449, 127.026733], h: 128, why: "네이버 '화월리, 호계리' 오른쪽 방향 452~45m (공주 화월리, 운전 1회, 2026-12-09 에뮬레이터 확인) — 카드만, 확대 그림 없음" },
    { at: [37.639656, 126.847994], h: 222, why: "네이버 '충장로350번길' 오른쪽 방향 154·42m (고양 성사동, 운전 1회, 2026-12-09 에뮬레이터 두 번 확인) — 카드만, 확대 그림 없음" },    // v352 (운전자 '안지나다닌 도로도 한번씩 지나다니면서 적용해줘 매일' — 서울 투어 첫 회 2026-12-16, 에뮬레이터 네이버 앱으로 서울 안 안 가 본 큰길 9코스 119km):
    //   우리가 예전 모양 그림을 띄우는데 네이버는 그 안내에서 카드만 띄우거나 안내 자체가 없는 곳
    { at: [37.606897, 127.049300], h: 237, why: "하월곡IC '종암로, 월곡역' 오른쪽 출구 — 네이버는 안내 자체가 없고 직진 1.3km 북악터널 카드만. 우리는 일반 진출 그림 + '오른쪽 출구' 안내 (안내 차이도 기록) (서울 투어 2026-12-16 에뮬레이터)" },
    { at: [37.594948, 126.948479], h: 258, why: "홍은교차로 '홍은사거리' 오른쪽 출구 — 네이버 카드만(314·216·34m). 우리는 일반 진출 그림 jx2_x31 (서울 투어 2026-12-16 에뮬레이터)" },
    { at: [37.543983, 126.892737], h: 305, why: "성산대교남단 '월드컵경기장, 성산대교, 양화한강공원' 오른쪽 출구 — 네이버 349·228·23m 카드만 (서울 투어 2026-12-16 에뮬레이터) · 점은 안내 지점에서 30m 물림(60m 옆 서부간선 쪽 성산대교분기점 '월드컵대교, 성산대교' 갈림은 네이버가 그림을 띄움)" },
    { at: [37.544886, 126.890530], h: 143, why: "성산대교분기점 '월드컵경기장, 내부순환로, 성산대교' 오른쪽 방향 — 네이버 카드만(81m '월드컵경기장') (서울 투어 2026-12-16 에뮬레이터)" },
    { at: [37.548601, 126.908259], h: 264, gn: ['일산'], why: "양화대교북단 '일산' 오른쪽 도로 주행 — 네이버 카드만(316·111·73m) (서울 투어 2026-12-16 에뮬레이터)" },
    { at: [37.531251, 126.877065], h: 10, why: "양천우체국 '국회의사당, 서부간선도로' 오른쪽 방향 — 네이버 카드만(60m) (서울 투어 2026-12-16 에뮬레이터)" },
    { at: [37.461980, 126.889203], h: 146, why: "금천IC '수원광명고속도로, 안양, 시흥대교' 오른쪽 방향 — 네이버 카드만(251·152·49m) (서울 투어 2026-12-16 에뮬레이터)" },
    { at: [37.455160, 126.891383], h: 154, why: "'시흥대교' 지하차도 오른쪽 옆길 — 네이버 카드만(269·90m) (서울 투어 2026-12-16 에뮬레이터)" },
    { at: [37.472891, 126.877199], h: 327, why: "지하차도 오른쪽 옆길 — 네이버 카드만(260·82m) (서울 투어 2026-12-16 에뮬레이터)" },
    { at: [37.467588, 126.884413], h: 146, why: "금천교 '광명(하안동)' 오른쪽 방향 — 네이버 카드만(273·175m) (서울 투어 2026-12-16 에뮬레이터)" },
    { at: [37.595121, 127.040431], h: 16, why: "월곡 '월곡역, 북부간선도로' 오른쪽 출구 — 네이버 카드만(94m 한 장) (서울 투어 2026-12-16 에뮬레이터)" },
    { at: [37.615268, 127.068815], h: 76, why: "월릉IC '태릉·강릉, 동부간선도로' 오른쪽 방향 — 네이버 카드만(333·231·9m) (서울 투어 2026-12-16 에뮬레이터)" },
    { at: [37.631430, 127.064857], h: 347, why: "월계1교 '하계역, 을지병원' 오른쪽 출구 — 네이버 카드만(362·157·36m) (서울 투어 2026-12-16 에뮬레이터)" },
    { at: [37.631197, 127.060625], h: 232, why: "월계지하차도 왼쪽 지하차도 진입 — 네이버 카드만(313·135·32m) (서울 투어 2026-12-16 에뮬레이터)" },
    { at: [37.629321, 127.057651], h: 52, why: "지하차도 오른쪽 옆길 — 네이버 카드만(113m) (서울 투어 2026-12-16 에뮬레이터)" },
    { at: [37.527997, 126.887712], h: 58, why: "목동교 '국회의사당, 영등포구청' 오른쪽 방향 — 네이버 카드만(329·151·48m) (서울 투어 2026-12-16 에뮬레이터)" },
    { at: [37.458672, 127.056526], h: 298, why: "염곡IC '양재대로, 서울추모공원' 오른쪽 방향 — 네이버 카드만(378·169·62m) (서울 투어 2026-12-16 에뮬레이터)" },
    { at: [37.468966, 127.047670], h: 46, why: "지하차도 오른쪽 옆길 — 네이버 카드만(324·212·7m) (서울 투어 2026-12-16 에뮬레이터)" },
    { at: [37.486669, 126.878702], h: 304, why: "구로IC '광명, 디지털단지' 오른쪽 방향 — 네이버는 이 안내가 없음(204m 뒤 우회전 카드만). 그림 끔, 안내 차이 기록 (서울 투어 2026-12-16 에뮬레이터)" },
    { at: [37.495926, 126.871320], h: 354, why: "고척교 '부천, 영등포역, 구로역' 지하차도 오른쪽 옆길 — 네이버 카드만(352·151·71m) (서울 투어 2026-12-16 에뮬레이터)" },
    { at: [37.493226, 126.862497], h: 278, why: "개봉역지하차도 '김포공항, 오류IC' 왼쪽 지하차도 진입 — 네이버 카드만(287·189·87m) (서울 투어 2026-12-16 에뮬레이터)" },
    { at: [37.505971, 126.844497], h: 339, why: "'부천, 양천구청' 지하차도 오른쪽 옆길 — 네이버 카드만(368·145·43m) (서울 투어 2026-12-16 에뮬레이터)" },
    { at: [37.540661, 127.068227], h: 113, why: "'오른쪽 도로 주행' (군자교 지나 동일로) — 네이버는 '오른쪽 주행' 카드만(413·169·71m) (서울 투어 2026-12-16 에뮬레이터)" },
    { at: [37.539106, 127.070204], h: 201, why: "건대입구역 우회전 뒤 '청담대교' 왼쪽 고가차도 진입 — 네이버는 우회전 카드와 다음 안내 작은 아이콘만(199·115·17m) (서울 투어 2026-12-16 에뮬레이터)" },
    { at: [37.476990, 127.060955], h: 57, why: "'지하차도 오른쪽 옆길' (양재대로 개포동) — 네이버 카드만(323·225·65m) (서울 투어 2026-12-16 에뮬레이터)" },
    // v358 (서울 투어 둘째 회 2026-12-16, 에뮬레이터 네이버 앱 — 서울 안 안 가 본 길 12코스): 네이버는 350·200·80m 앞 세 장면 모두 카드만, 확대 그림 없음. 우리는 일반 그림이 떴다
    { at: [37.539703, 127.043796], h: 181, why: "네이버 왼쪽 고가차도 진입 — 카드만, 확대 그림 없음 (t1216b_01_2)" },
    { at: [37.51741, 127.076103], h: 104, why: "네이버 종합운동장분기점에서 '종합운동장' 방면으로 오른쪽 도시고속도로 출구 — 카드만, 확대 그림 없음 (t1216b_01_10)" },
    { at: [37.531729, 126.954835], h: 250, why: "네이버 '원효대교' 방면으로 왼쪽 고가차도 진입 — 카드만, 확대 그림 없음 (t1216b_02_1)" },
    { at: [37.515299, 126.924182], h: 114, why: "네이버 '원효대교, 대방역' 방면으로 지하차도 오른쪽 옆길 — 카드만, 확대 그림 없음 (t1216b_04_2)" },
    { at: [37.518013, 126.88218], h: 173, why: "네이버 신정교에서 '보라매역, 구로디지털단지역, 목동아파트' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1216b_07_0)" },
    { at: [37.496113, 126.850338], h: 147, why: "네이버 오류IC에서 '부천, 오류동역' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1216b_07_16)" },
    { at: [37.566592, 126.921909], h: 279, why: "네이버 '수색역, 내부순환로' 방면으로 고가차도 오른쪽 옆길 — 카드만, 확대 그림 없음 (t1216b_08_10)" },
    { at: [37.563533, 127.049041], h: 339, why: "네이버 사근에서 '신답역, 마장역' 방면으로 오른쪽 도시고속도로 출구 — 카드만, 확대 그림 없음 (t1216b_10_0)" },
    { at: [37.490051, 126.881293], h: 201, why: "네이버 '가산디지털단지역' 방면으로 지하차도 오른쪽 옆길 — 카드만, 확대 그림 없음 (t1216b_11_1)" },
    { at: [37.48545, 126.881137], h: 161, why: "네이버 가산동에서 '디지털단지오거리' 방면으로 왼쪽 방향 — 카드만, 확대 그림 없음 (t1216b_11_3)" },
    { at: [37.478861, 126.898194], h: 260, why: "네이버 시흥IC에서 '안양, 독산사거리' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1216b_11_7)" },
    { at: [37.479736, 126.89841], h: 55, why: "네이버 '시흥대로, 석수IC' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1216b_11_8)" },
    { at: [37.478491, 126.8989], h: 188, why: "네이버 시흥IC에서 '사당역' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1216b_11_9)" },
    { at: [37.438229, 126.907288], h: 268, why: "네이버 금천IC에서 '금천구청, 안양' 방면으로 오른쪽 도시고속도로 출구 — 카드만, 확대 그림 없음 (t1216b_11_14)" },
    { at: [37.466795, 126.945896], h: 35, why: "네이버 관악IC에서 '관악IC(서울대)' 방면으로 오른쪽 도시고속도로 출구 — 카드만, 확대 그림 없음 (t1216b_11_23)" },
    { at: [37.537384, 127.004813], h: 159, why: "네이버 '경부고속도로, 한남대교' 방면으로 왼쪽 방향 — 카드만, 확대 그림 없음 (t1216b_12_1)" },
    { at: [37.477795, 127.056877], h: 141, why: "네이버 '양재IC, 수서IC' 방면으로 지하차도 오른쪽 옆길 — 카드만, 확대 그림 없음 (t1216b_12_10)" },
    // v365: 서울 투어 2026-12-17 (에뮬레이터 네이버 앱, 서울 안 안 가 본 길 10코스 134km, 밤 화면) — 네이버가 카드만 띄우고 확대 그림은 안 띄운 스무 곳.
    //   우리 앱은 그림을 띄우려던 자리다. 밤 화면이어도 그림이 뜨고 안 뜨고는 낮과 같다
    { at: [37.607815, 127.001436], h: 115, why: "네이버 정릉IC에서 '정릉' 방면으로 오른쪽 도시고속도로 출구 — 카드만, 확대 그림 없음 (t1217_01_12)" },
    { at: [37.51239, 126.958576], h: 291, why: "네이버 노량진북고가차도에서 '양화대교, 여의도' 방면으로 왼쪽 고가차도 진입 — 카드만, 확대 그림 없음 (t1217_02_0)" },
    { at: [37.516864, 126.945884], h: 272, why: "네이버 여의상류IC에서 '종합운동장' 방면으로 오른쪽 도시고속도로 진입 — 카드만, 확대 그림 없음 (t1217_02_2)" },
    { at: [37.506611, 126.99137], h: 67, why: "네이버 반포대교남단에서 '고속터미널, 반포대교' 방면으로 오른쪽 도시고속도로 출구 — 카드만, 확대 그림 없음 (t1217_02_5)" },
    { at: [37.508109, 126.999484], h: 159, why: "네이버 왼쪽 고가차도 진입 — 카드만, 확대 그림 없음 (t1217_02_6)" },
    { at: [37.50075, 127.000047], h: 62, why: "네이버 사평지하차도에서 '코엑스, 반포IC' 방면으로 왼쪽 지하차도 진입 — 카드만, 확대 그림 없음 (t1217_02_9)" },
    { at: [37.532496, 126.989469], h: 328, why: "네이버 '삼각지역, 이태원역' 방면으로 지하차도 오른쪽 옆길 — 카드만, 확대 그림 없음 (t1217_03_3)" },
    { at: [37.528593, 127.006814], h: 47, why: "네이버 한남역에서 '남산1호터널, 한남대교' 방면으로 왼쪽 방향 — 카드만, 확대 그림 없음 (t1217_03_8)" },
    { at: [37.537822, 127.00459], h: 338, why: "네이버 한남제1고가차도에서 '시청, 남산1호터널' 방면으로 왼쪽 고가차도 진입 — 카드만, 확대 그림 없음 (t1217_03_11)" },
    { at: [37.474701, 127.056195], h: 236, why: "네이버 지하차도 오른쪽 옆길 — 카드만, 확대 그림 없음 (t1217_05_3)" },
    { at: [37.467642, 127.040769], h: 137, why: "네이버 '개포IC, 과천, 양재IC' 방면으로 지하차도 오른쪽 옆길 — 카드만, 확대 그림 없음 (t1217_05_14)" },
    { at: [37.5649, 127.012173], h: 263, why: "네이버 한양공고앞에서 '동대문역사문화공원' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1217_07_7)" },
    { at: [37.560494, 126.896652], h: 238, why: "네이버 성산대교북단에서 '강변북로(한남대교·일산)' 방면으로 오른쪽 도시고속도로 진입 — 카드만, 확대 그림 없음 (t1217_08_0)" },
    { at: [37.546086, 126.821423], h: 345, why: "네이버 외발산지하차도에서 '행주대교, 김포공항' 방면으로 왼쪽 지하차도 진입 — 카드만, 확대 그림 없음 (t1217_08_13)" },
    { at: [37.548916, 126.912631], h: 75, why: "네이버 합정역에서 '서강대교' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1217_09_2)" },
    { at: [37.515325, 126.936683], h: 253, why: "네이버 여의상류IC에서 '종합운동장, 수산시장' 방면으로 오른쪽 도시고속도로 진입 — 카드만, 확대 그림 없음 (t1217_09_11)" },
    { at: [37.5786, 127.078702], h: 355, why: "네이버 '용마산로, 장안교' 방면으로 오른쪽 도시고속도로 출구 — 카드만, 확대 그림 없음 (t1217_10_3)" },
    { at: [37.575035, 127.089315], h: 291, why: "네이버 '신내IC, 망우사거리' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1217_10_12)" },
    { at: [37.585946, 127.094939], h: 23, why: "네이버 중화중교에서 '망우역' 방면으로 왼쪽 방향 — 카드만, 확대 그림 없음 (t1217_10_14)" },
    { at: [37.516384, 127.066318], h: 340, why: "네이버 '올림픽대로(김포공항)' 방면으로 오른쪽 도시고속도로 진입 — 카드만, 확대 그림 없음 (t1217_11_14)" },
    // v366: 서울 투어 2026-12-18 (에뮬레이터 네이버 앱, 10코스 125km) — 네이버는 안내 카드만 띄우는 열두 곳
    { at: [37.660336, 127.05275], h: 344, why: "네이버 상계교에서 '방학사거리, 상계7·9·10단지' 방면으로 지하차도 오른쪽 옆길 — 카드만, 확대 그림 없음 (t1218_01_7)" },
    { at: [37.530249, 127.086925], h: 155, gn: ['자양강변길'], why: "네이버 '자양강변길(뚝방길)' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1218_02_10)" },
    { at: [37.555964, 127.125632], h: 20, why: "네이버 '올림픽대로' 방면으로 왼쪽 도시고속도로 진입 — 카드만, 확대 그림 없음 (t1218_04_15)" },
    { at: [37.5246, 126.874637], h: 280, why: "네이버 오목지하차도에서 '오목지하도로' 방면으로 왼쪽 지하차도 진입 — 카드만, 확대 그림 없음 (t1218_05_2)" },
    { at: [37.525523, 126.834248], h: 257, why: "네이버 신월IC에서 '시흥IC, 오류IC' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1218_05_7)" },
    { at: [37.525231, 126.835062], h: 155, why: "네이버 신월IC에서 '신월여의지하도로(유료), 여의도, 서부간선도로' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1218_05_8)" },
    { at: [37.521474, 126.935487], h: 52, why: "네이버 '서울역(서부), 원효대교' 방면으로 왼쪽 고가차도 진입 — 카드만, 확대 그림 없음 (t1218_05_20)" },
    { at: [37.564404, 127.156408], h: 344, why: "네이버 강동고덕IC에서 '강동고덕' 방면으로 오른쪽 고속도로 출구 — 카드만, 확대 그림 없음 (t1218_09_0)" },
    { at: [37.474028, 127.145964], h: 274, why: "네이버 '서울위례별초등학교' 방면으로 지하차도 오른쪽 옆길 — 카드만, 확대 그림 없음 (t1218_09_21)" },
    { at: [37.500485, 127.077744], h: 104, why: "네이버 '수서IC, 남부순환로' 방면으로 오른쪽 도시고속도로 출구 — 카드만, 확대 그림 없음 (t1218_10_12)" },
    { at: [37.498314, 127.083831], h: 292, why: "네이버 지하차도 오른쪽 옆길 — 카드만, 확대 그림 없음 (t1218_10_14)" },
    { at: [37.565301, 126.891445], h: 28, why: "네이버 지하차도 오른쪽 옆길 — 카드만, 확대 그림 없음 (t1218_11_3)" },    // v367: 서울 투어 2026-12-19 밤 (에뮬레이터 네이버 앱, 10코스 121km) — 네이버는 안내 카드만 띄우는 열여덟 곳
    { at: [37.459305, 127.049788], h: 72, why: "네이버 염곡IC에서 '양재역' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1219_01_6)" },
    { at: [37.526405, 127.106026], h: 42, why: "네이버 올림픽대교분기점에서 '서하남IC, 올림픽공원, 올림픽대교' 방면으로 오른쪽 도시고속도로 출구 — 카드만, 확대 그림 없음 (t1219_03_4)" },
    { at: [37.524105, 126.939919], h: 237, gn: ['마포대교'], why: "네이버 원효대교남단에서 '마포대교, 한강공원' 방면으로 고가차도 오른쪽 옆길 — 카드만, 확대 그림 없음 (t1219_04_0)" },
    { at: [37.501664, 126.981421], h: 101, why: "네이버 '사당역, 고속터미널' 방면으로 고가차도 오른쪽 옆길 — 카드만, 확대 그림 없음 (t1219_04_5)" },
    { at: [37.482828, 126.874485], h: 342, why: "네이버 광명교에서 '광명시청, 광명경찰서, 구로구청' 방면으로 지하차도 오른쪽 옆길 — 카드만, 확대 그림 없음 (t1219_05_0)" },
    { at: [37.521109, 126.852485], h: 341, why: "네이버 신정네거리역에서 '남부순환로' 방면으로 왼쪽 방향 — 카드만, 확대 그림 없음 (t1219_05_10)" },
    { at: [37.465207, 127.09003], h: 219, why: "네이버 헌릉IC에서 '성남(복정동)' 방면으로 왼쪽 고속도로 출구 — 카드만, 확대 그림 없음 (t1219_08_0)" },
    { at: [37.483339, 127.110621], h: 330, why: "네이버 자곡IC에서 '동부간선도로, 수서IC' 방면으로 오른쪽 도시고속도로 진입 — 카드만, 확대 그림 없음 (t1219_08_4)" },
    { at: [37.490984, 127.104085], h: 318, why: "네이버 수서IC에서 '양재IC, 일원터널' 방면으로 오른쪽 도시고속도로 출구 — 카드만, 확대 그림 없음 (t1219_08_5)" },
    { at: [37.61769, 127.09233], h: 289, why: "네이버 묵동IC에서 '동부간선도로, 태릉·강릉, 화랑로' 방면으로 오른쪽 도시고속도로 출구 — 카드만, 확대 그림 없음 (t1219_09_5)" },
    { at: [37.693204, 127.054962], h: 353, why: "네이버 의정부IC에서 '의정부IC' 방면으로 오른쪽 고속도로 진입 — 카드만, 확대 그림 없음 (t1219_09_16)" },
    { at: [37.693191, 127.050451], h: 342, why: "네이버 의정부IC에서 '구리, 별내' 방면으로 오른쪽 도로 주행 — 카드만, 확대 그림 없음 (t1219_09_17)" },
    { at: [37.570266, 126.895972], h: 216, why: "네이버 '국도1호선' 방면으로 지하차도 오른쪽 옆길 — 카드만, 확대 그림 없음 (t1219_11_8)" },
    { at: [37.549765, 126.913121], h: 165, why: "네이버 합정역에서 '양화대교' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1219_11_10)" },
    { at: [37.547531, 126.88885], h: 128, why: "네이버 성산대교분기점에서 '월드컵경기장, 내부순환로, 성산대교' 방면으로 오른쪽 도시고속도로 출구 — 카드만, 확대 그림 없음 (t1219_11_21)" },
    { at: [37.498202, 126.990243], h: 272, why: "네이버 이수고가차도에서 '올림픽대로, 김포공항, 동작대교' 방면으로 왼쪽 고가차도 진입 — 카드만, 확대 그림 없음 (t1219_13_4)" },
    { at: [37.520042, 126.986549], h: 264, why: "네이버 '동작대교' 방면으로 오른쪽 고가차도 진입 — 카드만, 확대 그림 없음 (t1219_13_8)" },
    { at: [37.50645, 126.980564], h: 192, why: "네이버 동작대교남단에서 오른쪽 방향 — 카드만, 확대 그림 없음 (t1219_13_9)" },
    // v368: 서울 투어 2026-12-20 밤 (에뮬레이터 네이버 앱) — 네이버가 카드만 띄우고 확대 그림은 없는 열여섯 곳.
    //   중랑교 두 줄(2026-12-16 '네이버는 이 안내가 없음')은 뺐다 — 그날은 네이버 앱이 다른 길로 가서 안내가 없었고, 같은 길로 간 이번 회에는
    //   네이버가 네 안내 모두 그림을 띄웠다 ('삼육보건대학교' 오른쪽 출구 분홍, '구리' 왼쪽 · '의정부' 왼쪽 · '군자교' 오른쪽 하늘색). 낮 회에서 따라 그릴 때까지 일반 그림
    { at: [37.616404, 127.098862], h: 101, why: "네이버 신내IC에서 '망우사거리, 서울의료원' 방면으로 오른쪽 도시고속도로 출구 — 카드만, 확대 그림 없음 (t1220b_01_4)" },
    { at: [37.605467, 127.100856], h: 183, why: "네이버 능산지하차도에서 왼쪽 지하차도 진입 — 카드만, 확대 그림 없음 (t1220b_01_5)" },
    { at: [37.523713, 126.881102], h: 99, why: "네이버 오목교에서 '신정교' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1220b_02_2)" },
    { at: [37.571861, 126.921599], h: 224, why: "네이버 연희교차로에서 '수색역, 연희IC' 방면으로 오른쪽 도시고속도로 출구 — 카드만, 확대 그림 없음 (t1220b_03_0)" },
    { at: [37.569334, 126.917673], h: 227, why: "네이버 '연희IC, 수색역' 방면으로 지하차도 오른쪽 옆길 — 카드만, 확대 그림 없음 (t1220b_03_1)" },
    { at: [37.563947, 126.944816], h: 44, why: "네이버 봉원고가에서 '봉원고가도로' 방면으로 왼쪽 고가차도 진입 — 카드만, 확대 그림 없음 (t1220b_03_3)" },
    { at: [37.571204, 126.956078], h: 81, why: "네이버 '홍은사거리, 서대문역' 방면으로 고가차도 오른쪽 옆길 — 카드만, 확대 그림 없음 (t1220b_03_4)" },
    { at: [37.537683, 126.967449], h: 111, why: "네이버 삼각지고가도로에서 '용산구청' 방면으로 왼쪽 고가차도 진입 — 카드만, 확대 그림 없음 (t1220b_03_22)" },
    { at: [37.509057, 126.899714], h: 331, why: "네이버 고가차도 오른쪽 옆길 — 카드만, 확대 그림 없음 (t1220b_06_5)" },
    { at: [37.582399, 127.074937], h: 147, why: "네이버 '전농동, 장안동삼거리' 방면으로 오른쪽 도시고속도로 출구 — 카드만, 확대 그림 없음 (t1220b_08_19)" },
    { at: [37.515929, 126.94157], h: 80, why: "네이버 여의상류IC에서 '국립현충원, 영등포로터리' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1220b_09_5)" },
    { at: [37.513974, 126.956274], h: 208, why: "네이버 한강대교남단교차로에서 '양화대교, 노들로' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1220b_09_15)" },
    { at: [37.514645, 126.930559], h: 264, why: "네이버 '원효대교, 여의도' 방면으로 지하차도 오른쪽 옆길 — 카드만, 확대 그림 없음 (t1220b_09_16)" },
    { at: [37.522432, 126.923425], h: 322, why: "네이버 '영등포로터리, 마포대교' 방면으로 지하차도 오른쪽 옆길 — 카드만, 확대 그림 없음 (t1220b_09_20)" },
    { at: [37.558065, 126.971779], h: 343, why: "네이버 '서부역, 숭례문' 방면으로 지하차도 오른쪽 옆길 — 카드만, 확대 그림 없음 (t1220b_10_5)" },
    { at: [37.559479, 126.969475], h: 264, why: "네이버 중림동삼거리에서 '서소문로' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1220b_10_7)" },
    // 서울 투어 2026-12-20c (새벽, 10코스) — 네이버가 카드만 띄운 여덟 곳
    { at: [37.601573, 127.039638], h: 318, why: "네이버 월곡에서 '정릉, 종암' 방면으로 오른쪽 도시고속도로 출구 — 카드만, 확대 그림 없음 (t1220c_03_1)" },
    { at: [37.599628, 126.958714], h: 291, why: "네이버 세검정에서 '북악터널' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1220c_03_11)" },
    { at: [37.543033, 126.930587], h: 296, why: "네이버 서강대교북단에서 '신촌로터리' 방면으로 오른쪽 도시고속도로 출구 — 카드만, 확대 그림 없음 (t1220c_05_5)" },
    { at: [37.487738, 127.078452], h: 248, why: "네이버 일원지하차도에서 '양재IC' 방면으로 왼쪽 지하차도 진입 — 카드만, 확대 그림 없음 (t1220c_06_12)" },
    { at: [37.458597, 127.075176], h: 156, why: "네이버 내곡IC에서 '성남, 세곡동사거리, 헌릉IC' 방면으로 오른쪽 도시고속도로 출구 — 카드만, 확대 그림 없음 (t1220c_06_15). 반대쪽 '양재역, 양재IC' 출구(329°)는 네이버가 그림을 띄움" },
    { at: [37.462149, 127.086339], h: 68, why: "네이버 헌릉IC에서 '용인서울고속도로, 수원, 서판교' 방면으로 오른쪽 고속도로 진입 — 카드만, 확대 그림 없음 (t1220c_06_16)" },
    { at: [37.625217, 127.012387], h: 354, why: "네이버 인수봉로지하차도에서 왼쪽 지하차도 진입 — 카드만, 확대 그림 없음 (t1220c_07_2)" },
    { at: [37.548002, 127.110450], h: 189, why: "네이버 천호대교북단에서 '천호대교, 광장사거리' 방면으로 오른쪽 도시고속도로 출구 — 카드만, 확대 그림 없음 (t1220c_11_2)" },
    // 서울 투어 2026-12-20d (낮, 14코스) — 네이버가 카드만 띄운 열아홉 곳
    { at: [37.505415, 127.002401], h: 249, why: "네이버 반포사거리에서 '반포대교' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1220d_02_4)" },
    { at: [37.518370, 126.970524], h: 297, why: "네이버 한강대교북단에서 '한강대교, 신용산역' 방면으로 오른쪽 도시고속도로 출구 — 카드만, 확대 그림 없음 (t1220d_02_7)" },
    { at: [37.519105, 126.968894], h: 300, why: "네이버 한강대교북단에서 '신용산역, 한강대교' 방면으로 오른쪽 도로 주행 — 카드만, 확대 그림 없음 (t1220d_02_9)" },
    { at: [37.516366, 126.941484], h: 261, why: "네이버 노량진수산시장교차로에서 '인천공항, 김포공항, 여의도(63빌딩)' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1220d_02_15)" },
    { at: [37.563652, 126.806405], h: 165, why: "네이버 지하차도 오른쪽 옆길 (양천길) — 카드만, 확대 그림 없음 (t1220d_03_5)" },
    { at: [37.559924, 127.034124], h: 21, why: "네이버 '상왕십리역, 성동교' 방면으로 지하차도 오른쪽 옆길 — 카드만, 확대 그림 없음 (t1220d_05_2)" },
    { at: [37.484215, 127.031690], h: 80, gn: ['도곡역'], why: "네이버 양재지하차도에서 '잠실역, 도곡역' 방면으로 왼쪽 지하차도 진입 — 카드만, 확대 그림 없음 (t1220d_06_14). 같은 자리의 '강남역, 성남' 옆길 안내는 경유지 창에 가려 아직 판정 못 함" },
    { at: [37.536424, 126.970612], h: 191, why: "네이버 욱천고가차도에서 왼쪽 고가차도 진입 — 카드만, 확대 그림 없음 (t1220d_09_8)" },
    { at: [37.520658, 126.979950], h: 111, why: "네이버 '동작대교' 방면으로 오른쪽 고가차도 진입 — 카드만, 확대 그림 없음 (t1220d_09_13)" },
    { at: [37.518366, 126.983125], h: 173, why: "네이버 동작대교북단에서 '강변북로(한강대교), 이촌1동' 방면으로 오른쪽 도시고속도로 진입 — 카드만, 확대 그림 없음 (t1220d_09_14)" },
    { at: [37.547900, 127.045549], h: 292, why: "네이버 뚝섬역에서 '성동교' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1220d_10_1)" },
    { at: [37.502958, 127.002744], h: 326, why: "네이버 강남터미널고가에서 '시청, 반포대교' 방면으로 왼쪽 고가차도 진입 — 카드만, 확대 그림 없음 (t1220d_11_3)" },
    { at: [37.507593, 126.999862], h: 340, why: "네이버 '반포대교' 방면으로 지하차도 오른쪽 옆길 — 카드만, 확대 그림 없음 (t1220d_11_4)" },
    { at: [37.536064, 126.986874], h: 175, why: "네이버 '이태원역, 삼각지역' 방면으로 지하차도 오른쪽 옆길 — 카드만, 확대 그림 없음 (t1220d_11_9)" },
    { at: [37.535753, 126.986790], h: 185, why: "네이버 녹사평역에서 '삼각지역' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1220d_11_10)" },
    { at: [37.535966, 126.973087], h: 299, why: "네이버 삼각지고가도로에서 왼쪽 고가차도 진입 — 카드만, 확대 그림 없음 (t1220d_11_11)" },
    { at: [37.470900, 126.950898], h: 253, why: "네이버 관악IC에서 '관악IC, 서울대' 방면으로 오른쪽 도시고속도로 출구 — 카드만, 확대 그림 없음 (t1220d_12_14)" },
    { at: [37.601549, 127.076187], h: 268, why: "네이버 '중랑교, 태릉' 방면으로 고가차도 오른쪽 옆길 — 카드만, 확대 그림 없음 (t1220d_14_5)" },
    { at: [37.597131, 127.080332], h: 172, why: "네이버 '구리, 중랑교, 중랑캠핑숲' 방면으로 지하차도 오른쪽 옆길 — 카드만, 확대 그림 없음 (t1220d_14_9)" },
    // 서울 투어 2026-12-20e (낮, 7코스) — 네이버가 카드만 띄운 열 곳
    { at: [37.505406, 126.874102], h: 15, why: "네이버 오금교에서 '부천, 양천구청, 구로역' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1220e_01_0)" },
    { at: [37.514690, 126.869388], h: 340, why: "네이버 '오목교역' 방면으로 지하차도 오른쪽 옆길 — 카드만, 확대 그림 없음 (t1220e_01_2)" },
    { at: [37.547903, 126.879701], h: 321, why: "네이버 양화교교차로에서 '행주대교, 종합운동장' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1220e_01_7)" },
    { at: [37.504558, 126.881962], h: 227, why: "네이버 구로지하차도에서 '고척스카이돔' 방면으로 왼쪽 지하차도 진입 — 카드만, 확대 그림 없음 (t1220e_07_15)" },
    { at: [37.629766, 127.070970], h: 342, why: "네이버 하계지하차도에서 왼쪽 지하차도 진입 — 카드만, 확대 그림 없음 (t1220e_08_2)" },
    { at: [37.524103, 127.028358], h: 2, why: "네이버 고가차도 오른쪽 옆길 — 카드만, 확대 그림 없음 (t1220e_09_1)" },
    { at: [37.522701, 127.019536], h: 237, why: "네이버 한남IC에서 '종합운동장' 방면으로 오른쪽 도시고속도로 진입 — 카드만, 확대 그림 없음 (t1220e_09_4)" },
    { at: [37.523824, 127.017036], h: 38, gn: ['고가차도'], why: "네이버 한남대교남단에서 '김포공항' 방면으로 왼쪽 고가차도 진입 — 카드만, 확대 그림 없음 (t1220e_09_5)" },
    { at: [37.519576, 127.011818], h: 42, why: "네이버 한남IC에서 '부산, 강남대로, 한남대교' 방면으로 오른쪽 도시고속도로 출구 — 카드만, 확대 그림 없음 (t1220e_09_8)" },
    { at: [37.522059, 127.018303], h: 56, why: "네이버 한남IC에서 '한남대교, 올림픽대로' 방면으로 오른쪽 도시고속도로 진입 — 카드만, 확대 그림 없음 (t1220e_09_12)" },
    // 서울 투어 2026-12-20f (낮~저녁, 12코스) — 네이버가 카드만 띄운 열두 곳
    { at: [37.495483, 127.092514], h: 294, why: "네이버 '동부간선도로(청담대교)' 방면으로 오른쪽 고가차도 진입 — 카드만, 확대 그림 없음 (t1220f_02_8)" },
    { at: [37.474254, 127.060631], h: 322, why: "네이버 개포지하차도에서 '성수대교, 남부순환로' 방면으로 왼쪽 지하차도 진입 — 카드만, 확대 그림 없음 (t1220f_03_0)" },
    { at: [37.523451, 126.912485], h: 328, why: "네이버 '인천, 국회의사당' 방면으로 지하차도 오른쪽 옆길 — 카드만, 확대 그림 없음 (t1220f_04_6)" },
    { at: [37.525952, 126.911549], h: 239, why: "네이버 여의2교에서 '올림픽대로' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1220f_04_10)" },
    { at: [37.548219, 127.021967], h: 266, why: "네이버 금남시장에서 '금호역' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1220f_05_11)" },
    { at: [37.554205, 126.813368], h: 138, why: "네이버 '부천, 발산역' 방면으로 지하차도 오른쪽 옆길 — 카드만, 확대 그림 없음 (t1220f_06_15)" },
    { at: [37.529628, 127.025729], h: 143, why: "네이버 '압구정역' 방면으로 고가차도 오른쪽 옆길 — 카드만, 확대 그림 없음 (t1220f_08_2)" },
    { at: [37.516750, 126.987120], h: 261, why: "네이버 '이촌지하차도, 한강공원' 방면으로 오른쪽 도시고속도로 출구 — 카드만, 확대 그림 없음 (t1220f_08_9)" },
    { at: [37.542731, 127.002016], h: 185, why: "네이버 북한남삼거리에서 '이태원역' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1220f_09_0)" },
    { at: [37.566891, 126.914469], h: 68, why: "네이버 모래내지하차도에서 '홍제삼거리, 홍남교' 방면으로 왼쪽 지하차도 진입 — 카드만, 확대 그림 없음 (t1220f_10_5)" },
    { at: [37.571341, 127.045512], h: 119, why: "네이버 지하차도 오른쪽 옆길 — 카드만, 확대 그림 없음 (t1220f_13_4)" },
    { at: [37.584559, 127.070543], h: 74, why: "네이버 전동중교앞에서 '용마산로, 겸재교' 방면으로 왼쪽 고가차도 진입 — 카드만, 확대 그림 없음 (t1220f_13_16)" },
    // 서울 투어 2026-12-20g (저녁, 12코스) — 네이버가 카드만 띄운 여섯 곳
    { at: [37.507332, 126.871663], h: 15, why: "네이버 '목동역, 구로역' 방면으로 지하차도 오른쪽 옆길 — 카드만, 확대 그림 없음 (t1220g_02_0)" },
    { at: [37.639504, 127.109715], h: 50, why: "네이버 지하차도 오른쪽 옆길 — 카드만, 확대 그림 없음 (t1220g_04_8)" },
    { at: [37.475496, 126.987197], h: 288, why: "네이버 사당고가교에서 '시흥IC, 서울대입구역' 방면으로 왼쪽 고가차도 진입 — 카드만, 확대 그림 없음 (t1220g_05_10)" },
    { at: [37.609711, 127.030223], h: 183, why: "네이버 미아사거리에서 '길음역' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1220g_06_13)" },
    { at: [37.533162, 127.109677], h: 204, why: "네이버 올림픽대교분기점에서 '왕십리, 올림픽대교' 방면으로 오른쪽 도로 주행 — 카드만, 확대 그림 없음 (t1220g_08_15)" },
    { at: [37.533732, 126.966539], h: 81, why: "네이버 욱천고가차도에서 왼쪽 고가차도 진입 — 카드만, 확대 그림 없음 (t1220g_10_9)" },
    // 서울 투어 2026-12-20h (밤, 11코스) — 네이버가 카드만 띄운 일곱 곳
    { at: [37.485233, 127.108889], h: 148, why: "네이버 자곡IC에서 '동남권유통단지, 자곡사거리' 방면으로 오른쪽 도시고속도로 출구 — 카드만, 확대 그림 없음 (t1220h_01_0)" },
    { at: [37.541960, 127.020401], h: 237, why: "네이버 '옥수역' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1220h_03_4)" },
    { at: [37.527026, 127.004529], h: 231, why: "네이버 '반포대교, 이태원역, 서빙고로' 방면으로 고가차도 오른쪽 옆길 — 카드만, 확대 그림 없음 (t1220h_03_7)" },
    { at: [37.542460, 126.988291], h: 16, why: "네이버 남산3호터널교차로에서 '장충체육관, 남산2호터널' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1220h_03_11)" },
    { at: [37.565058, 127.047535], h: 158, why: "네이버 사근에서 고가차도 오른쪽 옆길 — 카드만, 확대 그림 없음 (t1220h_05_14)" },
    { at: [37.478408, 126.931447], h: 111, why: "네이버 신림1교에서 '서원역' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1220h_07_0)" },
    { at: [37.479134, 126.942392], h: 54, why: "네이버 '참숯길' 방면으로 왼쪽 방향 — 카드만, 확대 그림 없음 (t1220h_07_4)" },
    // 서울 투어 2026-12-21 (새벽, 9코스) — 네이버가 카드만 띄운 열세 곳
    { at: [37.531628, 126.875163], h: 188, why: "네이버 청소년수련관에서 '신월IC, 홍익병원' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1221_02_4)" },
    { at: [37.504006, 126.870544], h: 195, why: "네이버 '오류IC' 방면으로 지하차도 오른쪽 옆길 — 카드만, 확대 그림 없음 (t1221_03_9)" },
    { at: [37.565905, 126.927401], h: 112, why: "네이버 연희IC에서 '연희삼거리, 동교동삼거리' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1221_05_2)" },
    { at: [37.564608, 126.928575], h: 157, why: "네이버 연희IC에서 '동교동삼거리' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1221_05_3)" },
    { at: [37.538425, 126.944388], h: 228, why: "네이버 마포대교북단에서 '한남대교, 성산대교' 방면으로 오른쪽 도시고속도로 진입 — 카드만, 확대 그림 없음 (t1221_05_16)" },
    { at: [37.504091, 127.125047], h: 310, why: "네이버 오금사거리에서 '올림픽공원' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1221_08_3)" },
    { at: [37.595920, 127.061471], h: 120, why: "네이버 외대앞역지하차도에서 왼쪽 지하차도 진입 — 카드만, 확대 그림 없음 (t1221_09_3)" },
    { at: [37.576186, 127.123896], h: 227, why: "네이버 아천IC교차로에서 '토평IC, 남구리IC, 구리암사대교' 방면으로 왼쪽 방향 — 카드만, 확대 그림 없음 (t1221_09_10)" },
    { at: [37.574596, 127.125996], h: 132, why: "네이버 아천IC교차로에서 '토평IC, 강변북로' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1221_09_11)" },
    { at: [37.663852, 127.113898], h: 150, why: "네이버 별내IC에서 '별내, 서울(태릉)' 방면으로 오른쪽 고속도로 출구 — 카드만, 확대 그림 없음 (t1221_10_13)" },
    { at: [37.653618, 127.114056], h: 204, why: "네이버 '별내역, 불암사, 천보사' 방면으로 지하차도 오른쪽 옆길 — 카드만, 확대 그림 없음 (t1221_10_15)" },
    { at: [37.661369, 127.120225], h: 58, why: "네이버 '상계동, 수도권119특수구조대, 별가람마을1단지' 방면으로 지하차도 오른쪽 옆길 — 카드만, 확대 그림 없음 (t1221_10_17)" },
    { at: [37.660523, 127.118222], h: 238, why: "네이버 별내IC에서 '별내IC(일산방면)' 방면으로 오른쪽 고속도로 진입 — 카드만, 확대 그림 없음 (t1221_10_19)" },
    // 전국 투어 2026-12-21b (새벽, 8코스 — 전북·경기·충남·경북) — 네이버가 카드만 띄운 스물두 곳
    { at: [35.552311, 127.326655], h: 339, why: "네이버 오수IC교차로에서 '오수IC' 방면으로 오른쪽 고속도로 진입 — 카드만, 확대 그림 없음 (t1221b_01_0)" },
    { at: [35.756861, 127.117904], h: 263, why: "네이버 남전주IC에서 '전주, 순창' 방면으로 오른쪽 고속도로 출구 — 카드만, 확대 그림 없음 (t1221b_02_0)" },
    { at: [35.762381, 127.120951], h: 58, why: "네이버 남전주IC에서 '전주' 방면으로 왼쪽 도로 주행 — 카드만, 확대 그림 없음 (t1221b_02_2)" },
    { at: [35.752380, 127.115307], h: 223, why: "네이버 구이교차로에서 '논산, 군산' 방면으로 오른쪽 도로 주행 — 카드만, 확대 그림 없음 (t1221b_02_8)" },
    { at: [37.052038, 126.990755], h: 263, why: "네이버 어연IC교차로에서 '어연IC' 방면으로 오른쪽 고속도로 진입 — 카드만, 확대 그림 없음 (t1221b_03_1)" },
    { at: [37.192394, 127.011937], h: 23, why: "네이버 안녕IC에서 '봉담, 안녕' 방면으로 왼쪽 고속도로 출구 — 카드만, 확대 그림 없음 (t1221b_03_8)" },
    { at: [37.198217, 127.004282], h: 303, why: "네이버 만년제교차로에서 '정남, 남산공단, 병점역' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1221b_03_9)" },
    { at: [37.195201, 127.011152], h: 96, why: "네이버 안녕IC에서 '평택화성고속도로, 평택, 서오산분기점' 방면으로 오른쪽 고속도로 진입 — 카드만, 확대 그림 없음 (t1221b_03_12)" },
    { at: [37.302187, 127.047855], h: 109, why: "네이버 광교IC에서 '경기도청, 광교센트럴타운' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1221b_04_1)" },
    { at: [37.295477, 127.047426], h: 280, why: "네이버 동수원IC에서 '영동고속도로, 동수원IC' 방면으로 오른쪽 고속도로 진입 — 카드만, 확대 그림 없음 (t1221b_04_3)" },
    { at: [36.782932, 127.073630], h: 122, why: "네이버 북수교차로에서 '천안, 아산' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1221b_05_0)" },
    { at: [36.780202, 127.088432], h: 67, why: "네이버 세교지하차도에서 '천안, 천안아산역' 방면으로 왼쪽 지하차도 진입 — 카드만, 확대 그림 없음 (t1221b_05_2)" },
    { at: [36.782284, 127.148928], h: 98, why: "네이버 청룡지하차도에서 '천안대로' 방면으로 왼쪽 지하차도 진입 — 카드만, 확대 그림 없음 (t1221b_05_8)" },
    { at: [36.781300, 127.160290], h: 86, why: "네이버 '천안IC, 남천안IC' 방면으로 고가차도 오른쪽 옆길 — 카드만, 확대 그림 없음 (t1221b_05_9)" },
    { at: [36.817302, 127.165186], h: 357, why: "네이버 '종합터미널, 천안IC' 방면으로 지하차도 오른쪽 옆길 — 카드만, 확대 그림 없음 (t1221b_05_12)" },
    { at: [36.821143, 127.162949], h: 326, why: "네이버 천안로사거리에서 '천안IC' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1221b_05_13)" },
    { at: [36.589750, 128.591396], h: 15, why: "네이버 '영덕, 안동, 서안동IC' 방면으로 왼쪽 방향 — 카드만, 확대 그림 없음 (t1221b_06_0)" },
    { at: [36.583670, 128.661662], h: 103, why: "네이버 교리교차로에서 '영천, 대구' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1221b_06_2)" },
    { at: [36.542981, 128.739866], h: 96, why: "네이버 정상교차로에서 '도산서원, 시청' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1221b_06_4)" },
    { at: [37.357127, 127.322908], h: 301, why: "네이버 곤지암IC에서 '곤지암IC' 방면으로 오른쪽 고속도로 진입 — 카드만, 확대 그림 없음 (t1221b_07_5)" },
    { at: [37.354013, 127.322038], h: 194, why: "네이버 곤지암IC에서 '동서울, 광주' 방면으로 오른쪽 도로 주행 — 카드만, 확대 그림 없음 (t1221b_07_7)" },
    { at: [35.178598, 128.466159], h: 167, why: "네이버 대현교차로에서 '중촌마을, 대현마을, 정삼마을' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1221b_08_1)" },
    // 전국 투어 2026-12-21c (아침, 9코스 — 전남·경기·강원·경북·인천) — 네이버가 카드만 띄운 열여덟 곳
    { at: [35.015956, 126.387502], h: 8, why: "네이버 망운교차로에서 '압해, 운남' 방면으로 왼쪽 방향 — 카드만, 확대 그림 없음 (t1221c_03_5)" },
    { at: [37.325192, 126.920529], h: 66, why: "네이버 군포IC에서 '군포' 방면으로 오른쪽 고속도로 출구 — 카드만, 확대 그림 없음 (t1221c_04_0)" },
    { at: [37.320646, 126.918235], h: 244, why: "네이버 군포IC에서 '수원, 안산' 방면으로 왼쪽 방향 — 카드만, 확대 그림 없음 (t1221c_04_2)" },
    { at: [37.674306, 127.855325], h: 207, why: "네이버 홍천IC에서 '홍천IC(춘천·원주)' 방면으로 오른쪽 고속도로 진입 — 카드만, 확대 그림 없음 (t1221c_05_2)" },
    { at: [37.676191, 127.855405], h: 21, why: "네이버 홍천IC에서 '춘천' 방면으로 왼쪽 도로 주행 — 카드만, 확대 그림 없음 (t1221c_05_4)" },
    { at: [37.744215, 127.793300], h: 14, why: "네이버 춘천분기점에서 '서울양양고속도로, 서울, 양양' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1221c_05_6)" },
    { at: [37.753955, 127.787746], h: 6, why: "네이버 춘천분기점에서 '서울, 남춘천' 방면으로 왼쪽 도로 주행 — 카드만, 확대 그림 없음 (t1221c_05_7)" },
    { at: [37.754488, 127.730197], h: 247, why: "네이버 '속초, 인제, 중앙고속도로' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1221c_05_8)" },
    { at: [36.191505, 128.353725], h: 159, why: "네이버 항곡교차로에서 '고아, 해평, 도리사' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1221c_06_3)" },
    { at: [36.196574, 128.369408], h: 64, why: "네이버 길수교차로에서 '대구, 가산' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1221c_06_5)" },
    { at: [36.196324, 128.370312], h: 121, why: "네이버 길수교차로에서 '대구, 가산' 방면으로 왼쪽 방향 — 카드만, 확대 그림 없음 (t1221c_06_6)" },
    { at: [37.232254, 127.231771], h: 292, why: "네이버 마평교차로에서 '광주, 모현, 평택' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1221c_07_1)" },
    { at: [35.246674, 127.422223], h: 321, why: "네이버 구례화엄사IC에서 '구례' 방면으로 오른쪽 고속도로 출구 — 카드만, 확대 그림 없음 (t1221c_08_2)" },
    { at: [35.255152, 127.418722], h: 315, why: "네이버 왼쪽 방향 — 카드만, 확대 그림 없음 (t1221c_08_4)" },
    { at: [35.262236, 127.421070], h: 51, why: "네이버 용방교차로에서 '구례, 지리산국립공원, 화엄사' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1221c_08_5)" },
    { at: [35.255420, 127.429873], h: 141, why: "네이버 용방삼거리에서 '천은사, 광의, 지리산정원' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1221c_08_6)" },
    { at: [37.514402, 126.616987], h: 289, why: "네이버 남청라IC에서 '북항' 방면으로 왼쪽 도로 주행 — 카드만, 확대 그림 없음 (t1221c_09_13)" },
    { at: [37.516743, 126.616329], h: 271, why: "네이버 왼쪽 도로 주행 — 카드만, 확대 그림 없음 (t1221c_09_14)" },
    // 전국 투어 2026-12-21d (낮, 57코스 — 서울 다시 달림 + 고창) — 네이버가 카드만 띄운 세 곳
    { at: [37.633308, 127.069391], h: 161, why: "네이버 지하차도 오른쪽 옆길 — 카드만, 확대 그림 없음 (t1221d_16_2)" },
    { at: [37.525756, 126.867007], h: 101, why: "네이버 오목지하차도에서 '오목지하도로' 방면으로 왼쪽 지하차도 진입 — 카드만, 확대 그림 없음 (t1221d_37_3)" },
    { at: [35.435937, 126.673901], h: 61, why: "네이버 고창IC에서 '고창IC, 군청, 군의회' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1221d_57_6)" },
    // 전국 투어 2026-12-21e (낮, 49코스 — 서울 대기열 자리 다시 달림 + 충남 · 경북) — 네이버가 카드만 띄운 두 곳
    { at: [37.505455, 126.980295], h: 192, why: "네이버 동작대교남단에서 '양화대교, 한강대교' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1221e_04_1)" },
    { at: [37.561028, 126.889979], h: 306, gn: ['출구'], why: "네이버 '월드컵경기장' 방면으로 오른쪽 도시고속도로 출구 — 카드만, 확대 그림 없음 (t1221e_17_2). 34m 옆 '월드컵경기장, 일산' 오른쪽 방향(t1221d_34_4)은 그림이 있어 '출구' 안내에만" },
    // 전국 투어 2026-12-21f (밤, 9코스 — 경남 · 경기 · 충북 · 부산 · 전남 · 울산) — 네이버가 카드만 띄운 네 곳
    { at: [35.53932, 128.479581], h: 253, why: "네이버 창녕IC사거리에서 '창녕IC' 방면으로 오른쪽 고속도로 진입 — 카드만, 확대 그림 없음 (t1221f_02_4)" },
    { at: [35.541044, 128.478889], h: 353, why: "네이버 창녕IC에서 '김천, 대구, 현풍' 방면으로 오른쪽 도로 주행 — 톨게이트 카드만, 확대 그림 없음 (t1221f_02_6)" },
    { at: [37.422945, 127.090024], h: 20, why: "네이버 고등IC에서 '고등동, 청계산' 방면으로 오른쪽 고속도로 출구 — 카드만, 확대 그림 없음 (t1221f_03_8)" },
    { at: [35.145124, 127.45769], h: 335, why: "네이버 황전IC에서 '황전, 구례' 방면으로 오른쪽 고속도로 출구 — 카드만, 확대 그림 없음 (t1221f_07_0)" },
    // 전국 투어 2026-12-21g (밤, 12코스 — 충남 · 전북 · 전남 · 충북 · 경기 · 경북) — 네이버가 카드만 띄운 열세 곳
    { at: [34.586515, 126.539362], h: 91, why: "네이버 상등교차로에서 '상등리' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1221g_04_2)" },
    { at: [36.838175, 126.756047], h: 173, why: "네이버 중방교차로에서 '세류리, 순성' 방면으로 지하차도 오른쪽 옆길 — 카드만, 확대 그림 없음 (t1221g_06_4)" },
    { at: [37.29929, 127.051216], h: 299, why: "네이버 동수원IC에서 '동수원, 광교' 방면으로 오른쪽 고속도로 출구 — 나들목 목록 카드만, 확대 그림 없음 (t1221g_08_3)" },
    { at: [37.296638, 127.045051], h: 243, why: "네이버 동수원IC에서 '광주, 수지' 방면으로 왼쪽 방향 — 카드만, 확대 그림 없음 (t1221g_08_5)" },
    { at: [37.299605, 127.067166], h: 72, why: "네이버 '상현동, 성복동' 방면으로 지하차도 오른쪽 옆길 — 카드만, 확대 그림 없음 (t1221g_08_6)" },
    { at: [37.968972, 127.252188], h: 289, why: "네이버 '신철원, 운천' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1221g_09_1)" },
    { at: [37.987989, 127.242996], h: 351, why: "네이버 양문교차로에서 '전곡, 연천' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1221g_09_2)" },
    { at: [37.030577, 127.236932], h: 188, why: "네이버 모산교차로에서 '안성, 양성' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1221g_10_1)" },
    { at: [36.96333, 127.247497], h: 207, why: "네이버 양변교차로에서 '안성제4산업단지, 미양산업단지' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1221g_10_8)" },
    { at: [36.166482, 126.608691], h: 5, why: "네이버 춘장대교차로에서 '춘장대IC, 신구리' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1221g_11_0)" },
    { at: [36.098928, 126.68673], h: 96, why: "네이버 서천IC에서 '부여, 서천' 방면으로 오른쪽 고속도로 출구 — 나들목 목록 카드만, 확대 그림 없음 (t1221g_11_6)" },
    { at: [36.0946, 126.670169], h: 288, why: "네이버 화산교차로에서 '화산리' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1221g_11_10)" },
    { at: [35.667502, 128.436513], h: 94, why: "네이버 현풍IC에서 '현풍IC, 중부내륙고속도로' 방면으로 오른쪽 고속도로 진입 — 카드만, 확대 그림 없음 (t1221g_12_1)" },
    // 전국 투어 2026-12-21h (밤, 9코스 — 전남 · 경북 · 충북 · 충남 · 경기 · 전북) — 네이버가 카드만 띄운 열세 곳
    { at: [34.904444, 127.281285], h: 327, why: "네이버 외서교차로에서 '외서면사무소, 낙안읍성' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1221h_01_4)" },
    { at: [37.0254, 127.482801], h: 172, why: "네이버 삼성하이패스IC에서 오른쪽 고속도로 출구 — 나들목 목록 카드만, 확대 그림 없음 (t1221h_04_2)" },
    { at: [37.022017, 127.482441], h: 186, why: "네이버 삼성하이패스IC에서 '삼성IC' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1221h_04_3)" },
    { at: [37.02384, 127.485887], h: 142, why: "네이버 삼성IC(하남)에서 '삼성IC(하남방향)' 방면으로 오른쪽 고속도로 진입 — 카드만, 확대 그림 없음 (t1221h_04_6)" },
    { at: [36.636401, 128.415932], h: 80, why: "네이버 '예천농공단지, 군위, 지보' 방면으로 지하차도 오른쪽 옆길 — 카드만, 확대 그림 없음 (t1221h_05_2)" },
    { at: [37.258788, 127.210504], h: 194, why: "네이버 용인IC에서 '인천' 방면으로 오른쪽 도로 주행 — 나들목 목록 카드만, 확대 그림 없음 (t1221h_07_4)" },
    { at: [37.268847, 127.185077], h: 118, why: "네이버 서용인분기점에서 '광주(경기도)' 방면으로 오른쪽 도로 주행 — 나들목 목록 카드만, 확대 그림 없음 (t1221h_07_8)" },
    { at: [37.285607, 127.323347], h: 68, why: "네이버 도척IC에서 '도척' 방면으로 오른쪽 고속도로 출구 — 나들목 목록 카드만, 확대 그림 없음 (t1221h_07_11)" },
    { at: [37.287765, 127.32535], h: 150, why: "네이버 도척IC에서 '봉담' 방면으로 오른쪽 도로 주행 — 카드만, 확대 그림 없음 (t1221h_07_16)" },
    { at: [35.549804, 127.328073], h: 148, why: "네이버 남악교차로에서 '금산, 장수, 담양' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1221h_08_0)" },
    { at: [35.516595, 127.340794], h: 163, why: "네이버 대정교차로에서 '대정, 둔기리' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1221h_08_9)" },
    { at: [36.099256, 128.533841], h: 189, why: "네이버 가산IC에서 '구미, 가산' 방면으로 오른쪽 고속도로 출구 — 나들목 목록 카드만, 확대 그림 없음 (t1221h_09_7)" },
    { at: [36.091408, 128.535917], h: 185, why: "네이버 가산IC에서 '안동, 군위, 대구' 방면으로 왼쪽 방향 — 카드만, 확대 그림 없음 (t1221h_09_9)" },
    // 전국 투어 2026-12-22 (밤, 9코스 — 전남 · 충남 · 경남 · 세종 · 전남 영광 · 충북) — 네이버가 카드만 띄운 열아홉 곳
    { at: [35.18851, 126.74401], h: 347, why: "네이버 본량교차로에서 '삼도동, 하남산단' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1222_01_0)" },
    { at: [35.190474, 126.74377], h: 349, why: "네이버 본량교차로에서 '삼도동' 방면으로 왼쪽 방향 — 카드만, 확대 그림 없음 (t1222_01_1)" },
    { at: [35.190598, 126.743364], h: 52, why: "네이버 본량교차로에서 '장성, 동화' 방면으로 왼쪽 방향 — 카드만, 확대 그림 없음 (t1222_01_6)" },
    { at: [35.262768, 126.727698], h: 343, why: "네이버 황산마을에서 '동화' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1222_01_8)" },
    { at: [34.847286, 126.469238], h: 223, why: "네이버 죽림분기점에서 '서영암IC, 남악' 방면으로 오른쪽 고속도로 출구 — 카드만, 확대 그림 없음 (t1222_02_2)" },
    { at: [36.847105, 127.04207], h: 303, why: "네이버 송촌교차로에서 '수원, 둔포' 방면 — 카드만(↑ 둔포), 확대 그림 없음 (t1222_03_2)" },
    { at: [36.88927, 126.949733], h: 265, why: "네이버 와우교차로에서 '와우리, 백석포리' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1222_03_4)" },
    { at: [35.131706, 128.77897], h: 356, why: "네이버 소사교차로에서 '진해' 방면으로 왼쪽 도로 주행 — 카드만, 확대 그림 없음 (t1222_04_5)" },
    { at: [35.135646, 128.776865], h: 311, why: "네이버 진해IC에서 '진해IC, 김해' 방면으로 오른쪽 고속도로 진입 — 카드만, 확대 그림 없음 (t1222_04_6)" },
    { at: [36.427773, 127.288346], h: 131, why: "네이버 남세종IC에서 '남세종, 북유성' 방면으로 오른쪽 고속도로 출구 — 나들목 목록 카드만, 확대 그림 없음 (t1222_05_0)" },
    { at: [36.421233, 127.296362], h: 143, why: "네이버 남세종IC교차로에서 '조치원, 남세종' 방면으로 왼쪽 방향 — 카드만, 확대 그림 없음 (t1222_05_2)" },
    { at: [36.435707, 127.286168], h: 356, why: "네이버 두만교차로에서 '동학사' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1222_05_3)" },
    { at: [36.401255, 127.243203], h: 204, why: "네이버 반포교차로에서 '대전, 동학사' 방면으로 왼쪽 방향 — 카드만, 확대 그림 없음 (t1222_05_4)" },
    { at: [35.237096, 128.832711], h: 170, why: "네이버 주촌교차로에서 '진례, 김해시청' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1222_06_2)" },
    { at: [35.234882, 128.832792], h: 178, why: "네이버 주촌교차로에서 '주촌, 진례' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1222_06_3)" },
    { at: [35.350847, 126.459574], h: 326, why: "네이버 복용삼거리에서 '고창, 공음' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1222_07_1)" },
    { at: [35.357422, 126.458942], h: 5, why: "네이버 성재교차로에서 '법성포, 고창' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1222_07_2)" },
    { at: [36.84527, 127.49388], h: 98, why: "네이버 석탄교차로에서 '금왕' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1222_09_0)" },
    { at: [36.810067, 127.521388], h: 183, why: "네이버 화산교차로에서 '초평호' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1222_09_6)" },
    // 전국 투어 2026-12-22b (아침, 10코스 — 경기 여주 · 용인 · 수원, 경남 거제, 전남 순천, 충북 음성, 충남 천안) — 네이버가 카드만 띄운 열세 곳
    { at: [37.400094, 127.67152], h: 98, gn: ['양동'], why: "네이버 동여주하이패스IC에서 '양동, 북내' 방면으로 오른쪽 도로 주행 — 카드만(↱ 양동), 확대 그림 없음. 92m 앞 출구 그림은 그대로 (t1222b_03_3)" },
    { at: [37.269892, 127.1212], h: 299, why: "네이버 상갈교차로에서 '기흥구청, 기흥역' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1222b_05_0)" },
    { at: [37.268559, 127.129634], h: 282, why: "네이버 강남대지하차도 '한국민속촌, 수원·신갈IC, 기흥구청' 왼쪽 지하차도 진입 — 카드만, 확대 그림 없음 (t1222b_05_7)" },
    { at: [37.295589, 127.101586], h: 250, why: "네이버 '광교, 상현IC, 법원·검찰청' 방면으로 왼쪽 방향 — 카드만, 확대 그림 없음 (t1222b_05_12)" },
    { at: [37.293985, 127.083271], h: 246, why: "네이버 '수원북부순환로, 광교·상현IC' 방면 고가차도 진입 — 카드만, 확대 그림 없음 (t1222b_05_14)" },
    { at: [37.294986, 127.07301], h: 282, why: "네이버 신대지하차도 '광교, 상현IC' 왼쪽 지하차도 진입 — 카드만, 확대 그림 없음 (t1222b_05_15)" },
    { at: [37.320065, 127.054377], h: 17, why: "네이버 서수지IC에서 '신봉동, 성복동' 방면으로 오른쪽 고속도로 출구 — 나들목 목록 카드만, 확대 그림 없음 (t1222b_05_17)" },
    { at: [34.969314, 128.69717], h: 134, why: "네이버 대금교차로에서 '외포리, 대금리' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1222b_06_3)" },
    { at: [34.990354, 128.689092], h: 14, why: "네이버 관포교차로에서 '장목, 관포리' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1222b_06_6)" },
    { at: [34.999203, 127.483471], h: 134, why: "네이버 서순천IC에서 오른쪽 고속도로 진입 — 카드만, 확대 그림 없음 (t1222b_08_3)" },
    { at: [34.97947, 127.521302], h: 99, why: "네이버 순천IC에서 '여수, 율촌' 방면으로 왼쪽 방향 — 카드만, 확대 그림 없음 (t1222b_08_10)" },
    { at: [37.124591, 127.67], h: 288, why: "네이버 감곡IC에서 '장호원, 감곡' 방면으로 오른쪽 고속도로 출구 — 나들목 목록 카드만, 확대 그림 없음 (t1222b_09_1)" },
    { at: [36.730414, 127.134021], h: 327, why: "네이버 풍세교차로에서 '천안, 풍세' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1222b_10_4)" },
    // 전국 투어 2026-12-22c (낮, 다시 달린 42코스 + 경남 김해 · 충북 제천 · 충남 논산 · 경기 시흥 · 안산) — 네이버가 카드만 띄운 열세 곳
    { at: [36.899923, 127.03004], h: 159, why: "네이버 신항교차로에서 '신휴리, 신항리' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1222c_35_0)" },
    { at: [35.285908, 128.79374], h: 303, why: "네이버 병동교차로에서 '병동농공단지' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1222c_43_0)" },
    { at: [35.287866, 128.790999], h: 312, why: "네이버 병동교차로에서 '어병마을, 모갈마을' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1222c_43_1)" },
    { at: [35.321412, 128.748087], h: 268, why: "네이버 본산교차로에서 '진영, 가동리' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1222c_43_7)" },
    { at: [37.143035, 128.035774], h: 92, why: "네이버 박달재교차로에서 '박달재, 모정리' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1222c_44_1)" },
    { at: [36.214377, 127.116351], h: 107, why: "네이버 부적교차로에서 '연무, 논산' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1222c_45_4)" },
    { at: [37.398531, 126.794823], h: 315, why: "네이버 하중교차로에서 '부천, 시흥IC' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1222c_46_0)" },
    { at: [37.396378, 126.797323], h: 135, why: "네이버 연성IC에서 '연성IC' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1222c_46_2)" },
    { at: [37.393232, 126.797992], h: 199, why: "네이버 연성IC에서 '안양, 도리분기점' 방면으로 왼쪽 도로 주행 — 카드만, 확대 그림 없음 (t1222c_46_3)" },
    { at: [37.396263, 126.855128], h: 78, why: "네이버 동시흥분기점에서 '수원, 광명' 방면으로 오른쪽 고속도로 진입 — 네이버는 이 자리 안내 없이 1km 넘게 앞 '안산' 안내를 셈, 확대 그림 없음 (t1222c_46_6)" },
    { at: [37.3023, 126.93502], h: 149, why: "네이버 동안산·당수IC에서 '안산, 수원' 방면으로 오른쪽 고속도로 출구 — 나들목 목록 카드만, 확대 그림 없음 (t1222c_46_9)" },
    { at: [37.295439, 126.938717], h: 103, why: "네이버 '당수동' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1222c_46_11)" },
    { at: [37.29582, 126.937453], h: 283, why: "네이버 동안산·당수IC에서 '동안산, 당수IC, 광명' 방면으로 오른쪽 고속도로 진입 — 카드만, 확대 그림 없음 (t1222c_46_14)" },
    // 전국 투어 2026-12-22d (낮, 광주 · 김포 · 이천 · 김천 · 마산 · 부산 · 김해 · 인천 · 용인) — 네이버가 카드만 띄운 열 곳
    { at: [36.056744, 128.269176], h: 342, why: "네이버 남김천IC에서 '남김천, 북삼' 방면으로 오른쪽 고속도로 출구 — 카드만, 확대 그림 없음 (t1222d_05_0)" },
    { at: [36.070655, 128.266542], h: 311, why: "네이버 사모실교차로에서 '성주, 부상리' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1222d_05_3)" },
    { at: [35.195358, 128.630612], h: 173, why: "네이버 양곡IC에서 '고성, 통영, 마산항가포신항' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1222d_06_7)" },
    { at: [35.166226, 129.028458], h: 155, why: "네이버 '시청, 서면' 방면으로 고가차도 오른쪽 옆길 — 카드만, 확대 그림 없음 (t1222d_07_0)" },
    { at: [35.185895, 128.998867], h: 266, why: "네이버 '낙동로, 주례, 동래' 방면으로 고가차도 오른쪽 옆길 — 카드만, 확대 그림 없음 (t1222d_07_5)" },
    { at: [35.173553, 128.870087], h: 122, why: "네이버 가락IC에서 '김해, 부산항신항' 방면으로 오른쪽 고속도로 출구 — 카드만, 확대 그림 없음 (t1222d_08_1)" },
    { at: [35.16983, 128.895876], h: 56, why: "네이버 가락IC교차로에서 '부산항신항, 녹산산업단지' 방면으로 오른쪽 도로 주행 — 카드만, 확대 그림 없음 (t1222d_08_3)" },
    { at: [37.470565, 126.510616], h: 221, why: "네이버 영종IC교차로에서 '제2경인고속도로, 영종IC, 인천대교' 방면으로 오른쪽 진입 — 카드만, 확대 그림 없음 (t1222d_09_2)" },
    { at: [37.47276, 126.504935], h: 353, why: "네이버 영종IC에서 '송도, 인천대교' 방면으로 오른쪽 도로 주행 — 카드만, 확대 그림 없음 (t1222d_09_3)" },
    { at: [37.406678, 126.646392], h: 114, why: "네이버 송도IC에서 '송도국제도시, 경제자유구역청' 방면으로 오른쪽 고속도로 출구 — 카드만, 확대 그림 없음 (t1222d_09_6)" },
    // 전국 투어 2026-12-22e (낮 → 밤, 부산 · 감곡 · 동탄 · 충주 · 광양 · 아산 · 정관 · 전주 · 사천 · 진주) — 네이버가 카드만 띄운 열두 곳
    { at: [37.126073, 127.6653], h: 124, why: "네이버 감곡IC에서 '장호원, 감곡' 방면으로 오른쪽 고속도로 출구 — 카드만, 확대 그림 없음 (t1222e_02_0)" },
    { at: [37.156768, 127.121636], h: 188, why: "네이버 장지교차로에서 '용인, 송전, 수원' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1222e_03_2)" },
    { at: [37.143582, 127.145537], h: 132, why: "네이버 남사교삼거리에서 '평택, 용인' 방면으로 왼쪽 방향 — 카드만, 확대 그림 없음 (t1222e_03_4)" },
    { at: [37.041377, 127.928083], h: 177, why: "네이버 사암교차로에서 '문경, 수안보' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1222e_04_1)" },
    { at: [37.031195, 127.912827], h: 229, why: "네이버 문산교차로에서 '충주(시청), 충주댐, 마사마을' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1222e_04_2)" },
    { at: [34.9596, 127.663907], h: 287, why: "네이버 동광양IC에서 '동광양IC' 방면으로 오른쪽 고속도로 진입 — 카드만, 확대 그림 없음 (t1222e_06_0)" },
    { at: [36.757703, 127.032867], h: 216, why: "네이버 좌부교차로에서 '좌부동, 읍내동, 공주' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1222e_07_4)" },
    { at: [35.271583, 129.151562], h: 357, why: "네이버 '철마' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1222e_08_10)" },
    { at: [35.621998, 127.106076], h: 322, why: "네이버 새터교차로에서 '운암, 구이' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1222e_09_0)" },
    { at: [35.108981, 128.087663], h: 211, why: "네이버 '곤양' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1222e_11_3)" },
    { at: [35.155816, 128.119962], h: 300, why: "네이버 방아교차로에서 '시청, 진주IC, 진주역' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1222e_11_11)" },
    { at: [35.161819, 128.117459], h: 66, why: "네이버 '진주IC' 방면으로 오른쪽 고속도로 진입 — 카드만, 확대 그림 없음 (t1222e_11_14)" },
    // 전국 투어 2026-12-22f (밤, 충남 · 고성 · 봉화 · 경주 · 아산 · 보성 · 부천 · 대구 · 전주) — 네이버가 카드만 띄운 열세 곳
    { at: [37.059195, 129.002694], h: 185, why: "네이버 대현교차로에서 '봉화, 현동' 방면으로 왼쪽 방향 — 카드만, 확대 그림 없음 (t1222f_03_0)" },
    { at: [35.862287, 129.157574], h: 25, why: "네이버 상구교차로에서 '영천, 건천' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1222f_05_2)" },
    { at: [35.842065, 129.089043], h: 192, why: "네이버 천포삼거리에서 '청도, 운문, 건천IC' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1222f_05_3)" },
    { at: [35.839183, 129.084074], h: 238, why: "네이버 서경주IC삼거리에서 '서경주IC' 방면으로 오른쪽 고속도로 진입 — 카드만, 확대 그림 없음 (t1222f_05_4)" },
    { at: [36.797307, 127.036681], h: 357, why: "네이버 탕정교차로에서 '천안, 세종' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1222f_06_4)" },
    { at: [36.775675, 127.048983], h: 253, why: "네이버 남동교차로에서 '아산, 온양온천' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1222f_06_10)" },
    { at: [34.801125, 127.102375], h: 173, why: "네이버 덕림교차로에서 '겸백, 미력' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1222f_08_4)" },
    { at: [34.796975, 127.102061], h: 187, why: "네이버 덕림교차로에서 '보성읍' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1222f_08_5)" },
    { at: [34.772862, 127.109895], h: 82, why: "네이버 초당교차로에서 '광주, 문덕, 보성IC' 방면으로 왼쪽 방향 — 카드만, 확대 그림 없음 (t1222f_08_9)" },
    { at: [37.524042, 126.776837], h: 23, why: "네이버 부천IC에서 '인천' 방면으로 왼쪽 고속도로 진입 — 카드만, 확대 그림 없음 (t1222f_09_10)" },
    { at: [35.825874, 127.032972], h: 29, why: "네이버 서전주IC에서 '서전주, 동김제·이서' 방면으로 오른쪽 고속도로 출구 — 카드만, 확대 그림 없음 (t1222f_11_3)" },
    { at: [35.825233, 127.040362], h: 122, why: "네이버 서전주IC에서 '동김제, 이서' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1222f_11_5)" },
    { at: [35.78924, 127.071843], h: 201, why: "네이버 쑥고개교차로에서 '논산, 군산' 방면으로 오른쪽 도로 주행 — 카드만, 확대 그림 없음 (t1222f_11_10)" },
    // 전국 투어 2026-12-22g (밤, 고흥 · 여주 · 울산 · 춘천 · 음성) — 네이버가 카드만 띄운 여덟 곳
    { at: [34.730818, 127.333498], h: 162, why: "네이버 남양교차로에서 '남양, 중산리' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1222g_01_2)" },
    { at: [34.728797, 127.334665], h: 152, why: "네이버 남양교차로에서 '남양, 가족의섬우도, 우도레인보우교' 방면으로 왼쪽 방향 — 카드만, 확대 그림 없음 (t1222g_01_3)" },
    { at: [37.252163, 127.649965], h: 78, why: "네이버 여주IC에서 '여주, 장호원' 방면으로 오른쪽 고속도로 출구 — 카드만, 확대 그림 없음 (t1222g_03_3)" },
    { at: [37.254239, 127.651438], h: 88, why: "네이버 여주IC에서 '서울, 이천' 방면으로 오른쪽 도로 주행 — 카드만, 확대 그림 없음 (t1222g_03_10)" },
    { at: [35.556024, 129.254616], h: 180, why: "네이버 장검IC에서 '장검IC, 고속도로' 방면으로 오른쪽 고속도로 진입 — 카드만, 확대 그림 없음 (t1222g_04_1)" },
    { at: [37.841696, 127.76563], h: 233, why: "네이버 춘천IC에서 '춘천IC, 원주, 춘천분기점' 방면으로 오른쪽 고속도로 진입 — 카드만, 확대 그림 없음 (t1222g_05_2)" },
    { at: [37.814812, 127.768086], h: 217, why: "네이버 춘천휴게소에서 '춘천' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1222g_05_4)" },
    { at: [36.914337, 127.687979], h: 314, why: "네이버 음성교차로에서 '문경, 괴산' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1222g_08_3)" },
    // 전국 투어 2026-12-22h (밤, 구미) — 네이버가 카드만 띄운 한 곳
    { at: [36.199466, 128.368112], h: 148, why: "네이버 길수교차로에서 '구미, 고아' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1222h_03_2)" },
    // 전국 투어 2026-12-23g (밤, 음성 · 합천 · 해남 · 창원 · 순천) — 네이버가 카드만 띄운 열 곳
    { at: [36.951913, 127.444665], h: 161, why: "네이버 금곡교차로에서 '대소, 죽현리' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1223g_01_2)" },
    { at: [35.487751, 128.153539], h: 163, why: "네이버 아등교차로에서 '한국환경공단' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1223g_02_1)" },
    { at: [34.427393, 126.576942], h: 320, why: "네이버 황산교차로에서 '미황사, 황산리, 구산리' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1223g_03_1)" },
    { at: [35.184403, 128.721816], h: 292, why: "네이버 불모산교차로에서 '도청·시청, 창원대로' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1223g_08_1)" },
    { at: [35.193281, 128.71875], h: 296, why: "네이버 '진해구청, 도청(도립미술관), 한국전기연구원KERI' 방면으로 고가차도 오른쪽 옆길 — 카드만, 확대 그림 없음 (t1223g_08_3)" },
    { at: [35.068974, 127.269403], h: 145, why: "네이버 주암IC에서 '송광사, 주암' 방면으로 오른쪽 고속도로 출구 — 카드만, 확대 그림 없음 (t1223g_09_0)" },
    { at: [35.064183, 127.265191], h: 288, why: "네이버 주암IC에서 '주암IC' 방면으로 오른쪽 고속도로 진입 — 카드만, 확대 그림 없음 (t1223g_09_7)" },
    { at: [35.066044, 127.268242], h: 65, why: "네이버 주암IC에서 '순천, 승주' 방면으로 오른쪽 도로 주행 — 카드만, 확대 그림 없음 (t1223g_09_9)" },
    { at: [35.015206, 127.371371], h: 104, why: "네이버 승주IC에서 '낙안읍성, 선암사, 승주' 방면으로 오른쪽 고속도로 출구 — 카드만, 확대 그림 없음 (t1223g_09_11)" },
    { at: [35.015376, 127.375296], h: 193, why: "네이버 승주IC에서 '광주, 주암' 방면으로 오른쪽 도로 주행 — 카드만, 확대 그림 없음 (t1223g_09_19)" },
    { at: [35.368591, 128.1028], h: 9, why: "네이버 대의교차로에서 '창녕, 의령' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1224_05_3)" },
    { at: [35.88581, 128.702486], h: 173, why: "네이버 율암IC에서 '대구혁신도시' 방면으로 오른쪽 도로 주행 — 카드만, 확대 그림 없음 (t1224_06_4)" },
    { at: [35.885231, 128.704932], h: 320, why: "네이버 율암IC에서 '대구순환고속도로' 방면으로 오른쪽 고속도로 진입 — 카드만, 확대 그림 없음 (t1224_06_6)" },
    { at: [35.942035, 126.823397], h: 221, why: "네이버 대야교차로에서 '전주, 군산' 방면으로 왼쪽 방향 — 카드만, 확대 그림 없음 (t1224_07_3)" },
    { at: [35.922375, 126.824218], h: 139, why: "네이버 상리교차로에서 '대야, 회현' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1224_07_5)" },
    { at: [35.944858, 126.831912], h: 87, why: "네이버 동군산IC에서 '목포, 서김제' 방면으로 오른쪽 도로 주행 — 카드만, 확대 그림 없음 (t1224_07_12)" },
    { at: [35.142399, 128.869238], h: 97, why: "네이버 세산교차로에서 '가락IC, 김해공항, 부산신항' 방면으로 고가차도 오른쪽 옆길 — 카드만, 확대 그림 없음 (t1224_08_0)" },
    { at: [37.018885, 127.239721], h: 50, why: "네이버 모산고가차도에서 '장호원, 일죽IC, 안성시청' 방면으로 왼쪽 고가차도 진입 — 카드만, 확대 그림 없음 (t1224_09_1)" },
    { at: [37.014205, 127.293607], h: 155, why: "네이버 터미널교차로에서 '장호원, 일죽IC, 종합운동장' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1224_09_5)" },
    { at: [37.594899, 126.780126], h: 314, why: "네이버 김포IC에서 '판교, 인천공항' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1224_10_5)" },
    // 전국 투어 2026-12-24b (새벽 ~ 아침, 11코스 — 경기 광주 · 공주 유구 · 창원 · 성주 · 담양 · 화순 · 울산/경주) — 네이버가 카드만 띄운 열네 곳
    { at: [36.562926, 126.978495], h: 322, why: "네이버 유구IC에서 '아산, 유구' 방면으로 오른쪽 고속도로 출구 — 카드만, 확대 그림 없음 (t1224b_05_2)" },
    { at: [36.565775, 126.968863], h: 294, why: "네이버 유구IC교차로에서 '천안, 아산' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1224b_05_4)" },
    { at: [36.566044, 126.967131], h: 202, why: "네이버 유구IC교차로에서 '유구IC' 방면으로 오른쪽 고속도로 진입 — 카드만, 확대 그림 없음 (t1224b_05_9)" },
    { at: [35.138754, 128.503339], h: 225, why: "네이버 신대방삼거리에서 '진주, 통영, 고성' 방면으로 왼쪽 방향 — 카드만, 확대 그림 없음 (t1224b_06_7)" },
    { at: [35.124346, 128.471928], h: 251, why: "네이버 진북교차로에서 '학동마을, 진북면행정복지센터' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1224b_06_8)" },
    { at: [35.904451, 128.226576], h: 47, why: "네이버 대가교차로에서 '대가, 수륜' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1224b_07_2)" },
    { at: [35.916278, 128.295052], h: 49, why: "네이버 성주교차로에서 '구미, 왜관' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1224b_07_9)" },
    { at: [35.116208, 126.933258], h: 249, why: "네이버 지원교차로에서 '화순, 지원동' 방면으로 오른쪽 도시고속도로 출구 — 카드만, 확대 그림 없음 (t1224b_09_2)" },
    { at: [35.11484, 126.934705], h: 101, why: "네이버 지원교차로에서 '화순, 장흥' 방면으로 오른쪽 도로 주행 — 카드만, 확대 그림 없음 (t1224b_09_3)" },
    { at: [35.05821, 126.975366], h: 208, why: "네이버 '남평, 화순군청' 방면으로 고가차도 오른쪽 옆길 — 카드만, 확대 그림 없음 (t1224b_09_6)" },
    { at: [35.050223, 126.943169], h: 269, why: "네이버 도웅교차로에서 '도웅리' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1224b_09_9)" },
    { at: [35.651896, 129.341279], h: 269, why: "네이버 중산교차로에서 '중산동' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1224b_10_0)" },
    { at: [35.685388, 129.330953], h: 347, why: "네이버 외동교차로에서 '영천, 경주역, 경주IC' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1224b_10_4)" },
    { at: [35.709572, 129.298141], h: 319, why: "네이버 냉천교차로에서 '외동, 냉천리' 방면으로 오른쪽 방향 — 카드만, 확대 그림 없음 (t1224b_10_5)" },
    { at: [36.496285, 127.193138], h: 130, why: "네이버 서세종IC에서 '서세종, 동공주' 방면으로 오른쪽 고속도로 출구 (전국 투어 2026-12-24c 에뮬레이터) — 카드만, 확대 그림 없음" },
    { at: [36.489892, 127.187276], h: 190, why: "네이버 서세종IC교차로에서 '조치원, 정부세종청사' 방면으로 왼쪽 도로 주행 (전국 투어 2026-12-24c 에뮬레이터) — 카드만, 확대 그림 없음" },
    { at: [36.525352, 127.248307], h: 19, why: "네이버 은하수교차로에서 '정안IC, 은하수공원, 오송역' 방면으로 오른쪽 방향 (전국 투어 2026-12-24c 에뮬레이터) — 카드만, 확대 그림 없음" },
    { at: [35.462097, 128.513163], h: 181, why: "네이버 봉산교차로에서 '적포, 영산' 방면으로 오른쪽 방향 (전국 투어 2026-12-24c 에뮬레이터) — 카드만, 확대 그림 없음" },
    { at: [35.458582, 128.510038], h: 261, why: "네이버 '하남, 부곡' 방면으로 왼쪽 방향 (전국 투어 2026-12-24c 에뮬레이터) — 카드만, 확대 그림 없음" },
    { at: [35.455813, 128.511018], h: 154, why: "네이버 영산교차로에서 '영산IC' 방면으로 오른쪽 고속도로 진입 (전국 투어 2026-12-24c 에뮬레이터) — 카드만, 확대 그림 없음" },
    { at: [35.449087, 128.507601], h: 222, why: "네이버 영산IC에서 '김천' 방면으로 오른쪽 도로 주행 (전국 투어 2026-12-24c 에뮬레이터) — 카드만, 확대 그림 없음" },
    { at: [35.460032, 128.507225], h: 13, why: "네이버 창녕분기점에서 '울산' 방면으로 오른쪽 도로 주행 (전국 투어 2026-12-24c 에뮬레이터) — 카드만, 확대 그림 없음" },
    { at: [35.109264, 128.448285], h: 238, why: "네이버 진목교차로에서 '동해, 임곡리, 근곡리' 방면으로 오른쪽 방향 (전국 투어 2026-12-24c 에뮬레이터) — 카드만, 확대 그림 없음" },
    { at: [35.670437, 127.269691], h: 318, why: "네이버 오원삼거리에서 '관촌, 원불교만덕산성지' 방면으로 오른쪽 방향 (전국 투어 2026-12-24c 에뮬레이터) — 카드만, 확대 그림 없음" },
    { at: [35.629891, 127.313392], h: 85, why: "네이버 임실IC에서 '전주' 방면으로 왼쪽 도로 주행 (전국 투어 2026-12-24c 에뮬레이터) — 카드만, 확대 그림 없음" },
    { at: [35.498824, 128.158557], h: 67, why: "네이버 함지교차로에서 '도리, 함지리' 방면으로 오른쪽 방향 (전국 투어 2026-12-24c 에뮬레이터) — 카드만, 확대 그림 없음" },
    { at: [36.092587, 128.534388], h: 149, why: "네이버 가산IC에서 '가산IC' 방면으로 오른쪽 고속도로 진입 (전국 투어 2026-12-24c 에뮬레이터) — 카드만, 확대 그림 없음" },
    { at: [36.094500, 128.535985], h: 359, why: "네이버 가산IC에서 '대구' 방면으로 왼쪽 도로 주행 (전국 투어 2026-12-24c 에뮬레이터) — 카드만, 확대 그림 없음" },
    { at: [36.050143, 128.519140], h: 236, why: "네이버 다부IC에서 '왜관, 다부' 방면으로 오른쪽 고속도로 출구 (전국 투어 2026-12-24c 에뮬레이터) — 카드만, 확대 그림 없음" },
    { at: [36.048511, 128.521345], h: 63, why: "네이버 다부원교차로에서 '대구' 방면으로 오른쪽 방향 (전국 투어 2026-12-24c 에뮬레이터) — 카드만, 확대 그림 없음" },
  ];
  function jxNoPicAt(g) {
    if (!g || !nav.pts || !nav.pts.length) return false;
    const k = Math.min(g.i, nav.pts.length - 1), p = nav.pts[k], h = bearing(nav.pts[Math.max(0, k - 3)], p);
    // v366 gn: 같은 자리에 안내가 둘이고 네이버가 한쪽에만 그림을 띄우는 곳 (양화대교북단 — '일산' 오른쪽 도로 주행은 카드만, '한남대교' 왼쪽 도로 주행은 그림.
    //   잠실대교북단 — '영동대교, 올림픽대교' 오른쪽 방향은 그림, 21m 뒤 '자양강변길(뚝방길)' 오른쪽 방향은 카드만): 줄에 적은 방면 낱말이 안내에 있을 때만 끈다
    const gs0 = String(g.s || '');
    return JX_NOPIC.some((c) => haversine(p, { lat: c.at[0], lng: c.at[1] }) <= 60 && angleDiff(c.h, h) <= 45 && (!c.gn || c.gn.some((w) => gs0.indexOf(w) >= 0)));
  }
  // v255 (부모 세션 'OSM lanes 대체'): 갈 차로 수·다른 차로 수 → 그림 모양. 그 모양 그림이 아직 없으면 가까운 모양으로 —
  //   4+2 는 갈 차로 둘을 지키는 2+2 가 먼저(어느 차로로 가야 하는지가 더 중요), 그다음 4+1.
  //   kind 'fork'(분기점 '오른쪽 방향')는 차로 수가 2+2·1+1 처럼 갈래가 비슷하면 지금처럼 갈림길 그림
  function jxByLanes(go, other, kind) {
    const want = go >= 2 && other >= 4 ? ['exit42', 'exit2', 'exit4']
      : go >= 2 ? (kind === 'fork' ? ['fork', 'exit2'] : ['exit2'])
        : other >= 4 ? ['exit4'] : (kind === 'fork' && other <= 1 ? ['fork', 'exit'] : ['exit']);
    return want.find(jxHas) || null;
  }
  // v255: 정밀도로지도 단면(forks.json, 경부만)이 없는 곳은 OSM 갈래 차로 수 (data/junc_dest.json v3 — tools/osm_junc_dest.py: 갈림 바로 뒤
  //   길의 lanes 태그, 연결로에 없으면 LANES_FIX). 네이버와 같다: 하남분기점 중부 서행 본선 4 + '판교 서하남' 2, 서하남IC 북행 본선 4 + 출구 2.
  //   갈래 하나라도 차로 수를 모르면 null (성남IC: 연결로 lanes 없음 → 예전처럼 고속도로 4+1)
  function jxOsmLanes(g) {
    // v257: 이 안내의 갈림점(가장 가까운 한 곳)의 차로 수만 — 다른 갈림점(출구 안쪽 갈림)의 차로 수를 쓰지 않는다
    const s = juncSplitAt(g);
    const L = s && s.r.lanes;
    if (!L || L.length !== s.r.br.length || !L.every((n) => n > 0)) return null;
    const sub = s.r.ex && s.r.ex.s && s.r.ex.s[String(s.go)];
    return { go: L[s.go], other: L.reduce((a, n, i) => a + (i === s.go ? 0 : n), 0), sub: Array.isArray(sub) && sub.length === 2 ? sub.map(Number) : null };
  }
  function jxShape(j, g) {
    if (!j || !NV_KINDS.has(j.kind)) return null;
    g = g || nav.next;
    // v292 (09:04 '2차선인데 4차선 팝업'): 곧게 가는 차로가 둘 이하인 출구는 1판 그림(모두 3·4차로)을 쓰지 않는다 → 예전 2차로 그림(junc_ramp)
    const c0 = j.kind !== 'main' ? jxConfig(j, g) : null;
    if (c0 && ((c0.fork && c0.few) || (!c0.stay && !c0.fork && c0.T <= 2 && c0.E === 1))) return null;
    // v253: 차로 단면이 있으면 그 차로 수로 고른다 (안내 종류보다 먼저): 경로가 곧게 → 본선 그대로, 나가는 차로 둘 이상 → 2+2, 곧게 가는 차로 넷 이상 → 4+1
    //   v255: 나가는 차로 둘 + 곧게 가는 차로 넷 이상 → 4+2 (판교IC 'SB|S|S|S|S|R|R', 네이버도 버스 + 4 + 출구 2) — 그림이 없으면 2+2
    const ln = jxLaneAt(g);
    if (ln) {
      const go = ln.ok.length, other = ln.lanes.length - go;
      const sh = ln.M === 'S' ? (jxHas('stay') ? 'stay' : null) : jxByLanes(go, other, '');
      if (sh) return sh;
    }
    if (!ln && j.kind !== 'main') {
      const ol = jxOsmLanes(g);
      const sh = ol && jxByLanes(ol.go, ol.other, j.kind);
      if (sh) return sh;
    }
    if (j.kind === 'main') return jxHas('stay') ? 'stay' : null;
    if (j.kind === 'fork') return jxHas('fork') ? 'fork' : null;
    const fl = forkLane();   // 정밀도로지도 분기 단면: 나가는 차로가 둘 이상이면 2+2 그림, 곧게 가는 차로가 넷 이상이면 4+1 그림
    if (fl && fl.ok && fl.ok.length >= 2 && jxHas('exit2')) return 'exit2';
    if (fl && fl.lanes && fl.ok && fl.lanes.length - fl.ok.length >= 4 && jxHas('exit4')) return 'exit4';
    // 차로 수를 모르면 고속도로는 4+1 (운전자가 보낸 성남IC·판교분기점·신갈분기점 네이버 그림이 모두 본선 4차로 + 출구 1차로), 아니면 3+1
    if (j.hwy && jxHas('exit4') && !(fl && fl.lanes)) return 'exit4';
    return jxHas('exit') ? 'exit' : jxHas('exit4') ? 'exit4' : jxHas('exit2') ? 'exit2' : null;
  }
  function jxMirror(j, g, shape) {
    if (/^jxs_/.test(shape || '')) return false;   // v298: 곳마다 그림은 그 자리 그대로 (모두 오른쪽 출구)
    // v260: 2판 갈림길(f22·f22k)은 비키는 무리가 왼쪽일 때 뒤집는다 (jxForkGeo)
    if (shape === 'f22' || shape === 'f22k') { const c = jxConfig(j, g || nav.next); if (c && c.forkMir !== undefined) return c.forkMir; }
    // v253: 차로 단면이 있으면 그대로 — 나가는 쪽이 왼쪽(L)이면 뒤집는다. 본선 그대로면 경로 차로가 오른쪽 끝까지 가고 왼쪽 차로가 빠질 때 뒤집는다
    const ln = jxLaneAt(g || nav.next);
    if (ln) {
      if (ln.M === 'L') return true;
      if (ln.M === 'R') return false;
      return ln.ok[ln.ok.length - 1] === ln.lanes.length - 1 && ln.ok[0] > 0;
    }
    return j.kind === 'main' ? !j.left : !!j.left;
  }
  // v253 (jx 비교표 4번, 서울TG→판교분기점: 네이버 오른쪽 갈래 '일산 안양' 녹색 1 + '구리 성남' 분홍 2): 갈 차로가 둘인 그림(2+2)에서
  //   경로가 들어간 갈래가 900m 안에서 다시 둘로 갈리면(OSM) 왼쪽 갈 차로에 왼쪽 갈래, 오른쪽 갈 차로에 오른쪽 갈래의 방면과 색깔 유도선 색을 쓴다.
  //   반환: { names: [왼쪽 차로 이름들, 오른쪽 차로 이름들], colors: ['g'|'p'|'b', …] } (화면 왼쪽→오른쪽), 모르면 null
  function jxSplit2(g, want) {
    // 색깔 유도선 자료가 이 갈림에서 서로 다른 색 갈래 둘을 가질 때만 (판교분기점: 녹색 일산 · 분홍 구리). 갈래 끝을 안내 지점에서 본 좌우로 줄 세우고,
    // 그 끝에 가장 가까운 OSM 연결로의 방면을 이름으로 (판교IC 처럼 색 하나뿐인 곳은 차로 하나로 본다)
    const cla = colorLineAhead();
    if (!cla || !clSameTurn(cla) || !jdData.loaded || !nav.cum) return null;
    const row = clData.rows[cla.k];
    if (!row || row.br.length < 2 || new Set(row.br.map((b) => b.c)).size < 2) return null;
    const last = nav.cum.length - 1, T = nav.cum[Math.min(g.i, last)];
    const h = routeBearingAt(Math.max(0, T - 60), T);
    if (h === null) return null;
    const PT = routePointAt(T);
    const side = (p) => ((bearing(PT, p) - h + 540) % 360) - 180;
    const brs = row.br.slice().sort((a, b) => side(a) - side(b)).slice(0, 2);
    // 안내 방면('일산, 구리')과 겹치는 갈래를 먼저 (판교분기점 녹색 끝 옆에 '부산;대전;판교' 연결로가 더 가깝다)
    const wantSet = new Set((want || []).map((x) => String(x)));
    const nameOf = (end) => {
      let best = null;
      for (const r of jdNear(end)) for (const b of r.br) {
        const nm = jdNames(b.dest);
        if (!nm.length) continue;
        const d = Math.min(...b.pts.map((p) => haversine(p, end))) - (nm.some((x) => wantSet.has(x)) ? 1000 : 0);
        if (!best || d < best.d) best = { d, nm };
      }
      return best && best.d < 400 ? best.nm.slice(0, 2) : [];   // (겹치는 갈래는 -1000 이라 늘 통과)
    };
    // v285 (운전자 '우리가 가는 방향에서만 색상을 적용해야 되지 … 이건 모든 전국 도로가 그렇게 되어야 해', 네이버 판교분기점 강동 쪽: '구리 성남' 둘만 분홍,
    //   '일산 안양'은 회색): 경로가 실제로 가는 갈래 — 경로선이 그 갈래 끝점을 25m 안으로 지나는 하나(ensureRouteColorLines 의 bi). 모르면 null (예전처럼 둘 다 칠함)
    const ri = cla.bi != null && cla.bi >= 0 ? brs.indexOf(row.br[cla.bi]) : -1;
    return { names: brs.map(nameOf), colors: brs.map((b) => (b.c === 'p' ? 'p' : 'g')), route: ri >= 0 ? ri : null };
  }
  // v285: 갈 차로 무리가 다시 둘로 갈릴 때 경로 갈래 쪽 차로만 (차로 칸·그림 공통). ok = 갈 차로 번호(왼쪽부터), cnt = [왼쪽 무리 수, 오른쪽 무리 수]
  function jxRouteGroup(ok, two, cnt) {
    if (!two || two.route == null || !cnt || ok.length !== cnt[0] + cnt[1]) return ok;
    return two.route === 0 ? ok.slice(0, cnt[0]) : ok.slice(cnt[0]);
  }

  // 노면 글자: 네 글자까지(네이버 '판교'·'서울'). 길면 쓰지 않는다 (표지판에 다 있다)
  const jxRoadName = (n) => { const t = String(n || '').replace(/고속도로$/, '').replace(/\s+/g, ''); return t && t.length <= 4 ? t : ''; };
  // v259 (부모 세션 '차로를 비워 두지 말 것'): 네 글자가 넘는 길 이름은 짧은 이름으로 (없으면 차로에 노선 방패)
  const JX_SHORT = { '수도권제1순환': '제1순환', '수도권제2순환': '제2순환' };
  const jxRoadShort = (n) => { const t = String(n || '').replace(/고속도로$|고속국도$/, '').replace(/선$/, '').replace(/\s+/g, ''); return !t ? '' : t.length <= 4 ? t : JX_SHORT[t] || ''; };
  // v360 (운전자 2026-12-16 천호대로 → 천호대교분기점 '올림픽대로' 사진 '여기가 좀 헷갈리는데': 회색 네 차로는 모두 '천호대로' 인데 정작 갈 하늘색 차로만
  //   글자가 없었다 — '올림픽대로' 가 다섯 글자라 노면 글자에서 빠지고 노선 방패도 없는 길. 13:06 강일IC '구리, 토평' 사진은 거꾸로 곧게 가는 올림픽대로 네 차로가 빔):
  //   다섯·여섯 글자 길 이름은 곳마다 그림처럼 두 줄로 ('올림픽 / 대로' wc3 · '동부 / 간선로' dbj1 과 같은 나눔). 한글·숫자 이름만, 일곱 글자부터는 예전대로 표지판에만
  const jxRoadTwo = (n) => {
    const t = String(n || '').replace(/고속도로$|고속국도$/, '').replace(/\s+/g, '');
    if (!/^[가-힣0-9]{5,6}$/.test(t)) return [];
    const tail = /(대로|도로|대교)$/.test(t) ? 2 : 3;
    return [t.slice(0, t.length - tail), t.slice(t.length - tail)];
  };
  // v259 지시도시 확인 표 (부모 세션 ②): 그 갈림점에서 OSM 방면이 없는 본선 갈래에, 네이버 330m 그림(jx-compare 11곳)과 맞는 곳에서만
  //   본선의 지시도시를 쓴다. 노선(OSM ref) · 들어오는 방향(±45°) · 확인한 갈림점에서 5km 안. 표 밖은 길 이름 (틀린 도시보다 길 이름)
  const JX_CITY = [
    { ref: '100', h: 180, at: [[37.4305, 127.1234]], names: ['일산'], why: '네이버 성남IC(수도권제1순환 남행) 지나치는 차로 일산 ×4' },
    // v268 (부모 세션): 표지와 차로 글자가 다르면 lanes — 네이버 서하남IC 본선 표지는 '구리', 지나치는 차로 넷은 '구리 대전' 두 줄
    { ref: '100', h: 40, at: [[37.5117, 127.1504]], names: ['구리'], lanes: ['구리', '대전'], why: '네이버 서하남IC(수도권제1순환 북행) 본선 표지 구리, 차로 구리 대전' },
    { ref: '35', h: 270, at: [[37.5318, 127.2013]], names: ['구리', '상일'], why: '네이버 하남분기점(중부 서행) 지나치는 차로 구리 상일' },
    // 판교IC 갈림점은 이 점에서 659m — 다른 갈림점(같은 방향)에 '부산'이 붙지 않게 800m 안만
    { ref: '1', h: 180, at: [[37.3986, 127.0993]], names: ['대전'], lanes: ['대전', '부산'], near: 800, why: '네이버 경부 하행 판교IC 지나치는 차로 대전 부산 두 줄' },
    { ref: '1', h: 180, at: [[37.3986, 127.0993], [37.2954, 127.1036], [37.2268, 127.1042]], names: ['대전'],
      why: '네이버 경부 하행 판교IC(대전 부산)·신갈분기점(대전)·기흥IC(대전)' },
  ];
  const jxCityRow = (ref, p) => (!ref || !p ? null
    : JX_CITY.find((c) => c.ref === String(ref) && angleDiff(c.h, p.h) <= 45 && c.at.some((q) => haversine(p, { lat: q[0], lng: q[1] }) <= (c.near || 5000))) || null);
  function jxCity(ref, p) { const e = jxCityRow(ref, p); return e ? e.names.slice() : []; }
  function jxCityLanes(ref, p) { const e = jxCityRow(ref, p); return e ? (e.lanes || e.names).slice() : []; }
  function jxBoardStyle(b) {
    const m = 0.006;   // AI 그림의 표지판이 밑그림에서 조금 비켜도 덮이게
    return 'left:' + ((b[0] - m) * 100).toFixed(2) + '%;top:' + ((b[1] - m) * 100).toFixed(2) + '%;width:' + ((b[2] - b[0] + 2 * m) * 100).toFixed(2) +
      '%;height:' + ((b[3] - b[1] + 2 * m) * 100).toFixed(2) + '%' + (b[4] ? ';--ny:' + b[4] + 'px' : '');   // v324 b[4]: 글자 묶음을 내리는 px (재기에는 안 들어가는 transform)
  }
  // 표지판 글자가 판 안에 다 들어가게: 글자 줄이기 → 노선 방패 빼기 → 줄 바꾸기 → 더 줄이기. 이름은 자르지 않는다
  function jxFit(lab) {
    if (!lab || !lab.innerHTML) return true;
    if (!lab.getBoundingClientRect().width) return false;
    lab.classList.remove('sg-noshield', 'sg-wrap');
    lab.style.removeProperty('--sgk');
    const names = lab.querySelector('.sg-names');
    if (names && names.dataset.one) names.classList.add('one');
    // 줄(.sg-row)이 줄어들어 글자가 옆 이름에 겹치는 것까지 본다 (b 는 글줄 요소라 폭을 잴 수 없다)
    // v324: 판 글자는 가운데 맞춤이라 위로 넘친 것은 scrollHeight 에 안 잡힌다 — 곳마다 그림 표지는 이름 묶음 높이가 판 안쪽(위아래 3px 뺀) 높이에 드는지도 본다 (7번 '인천 원주'가 테두리에 닿던 것)
    // v325: 이름 묶음만이 아니라 판 안 모든 것(방패 · 이름 · 화살표)의 위아래 끝이 흰 테두리 선 안쪽에 드는지 — 화살표를 아래에 쌓는 판까지 (offsetTop 은 판 기준 · transform 없이)
    const keepH = () => {
      if (!lab.classList.contains('jx-keep')) return true;
      let t = 1e9, b = -1e9;
      for (const c of lab.children) { if (!c.offsetHeight) continue; t = Math.min(t, c.offsetTop); b = Math.max(b, c.offsetTop + c.offsetHeight); }
      return t >= 4 && b <= lab.clientHeight - 4;   // 흰 테두리 선(판 끝에서 1.5~3px) 안쪽으로 1px 더 (17번 '이천' · '판교'가 위 선에 닿던 것)
    };
    const fits = () => lab.scrollWidth <= lab.clientWidth + 1 && lab.scrollHeight <= lab.clientHeight + 1 && keepH() &&
      ![...lab.querySelectorAll('.sg-row, .sg-names, .sg-top')].some((x) => x.scrollWidth > x.clientWidth + 1);
    lab.classList.remove('sg-stack', 'sg-noen');
    if (lab.classList.contains('jx-keep') && lab.querySelector('.sg-d3')) return jxFitKeep(lab, fits);   // ↓↓↓ 표지는 늘 쌓는다
    if (fits()) return true;
    // 한 줄에 안 들어가면 표지판처럼 이름을 위아래로 쌓는다 ('일산 / 구리')
    if (names && names.classList.contains('one')) { names.dataset.one = '1'; names.classList.remove('one'); if (fits()) return true; }
    if (lab.classList.contains('jx-keep')) return jxFitKeep(lab, fits);
    for (const k of SIGN_K) { lab.style.setProperty('--sgk', k); if (fits()) return true; }
    // v298 (부모 세션: 네이버 판교분기점 표지는 ⑩⓪ 방패 + '수도권제1순환 고속도로'): 곳마다 그림의 네이버 글자 표지는 방패를 빼기 전에 더 줄여 본다
    // v324 (운전자 6번 판교분기점 '이거 글씨가 작아'): 방패를 지키려고 글자를 0.48 까지 줄인 뒤 방패마저 빼던 것을 — 방패 있이·없이 각각 가장 큰 글자를 재서
    // 방패와 함께 0.48 이상으로 들어가면 방패를 남긴다 (네이버 ⑩⓪ — 2·3·4번 '수도권제1순환 고속도로'), 방패와 함께 안 들어갈 때만 방패를 빼고 큰 글자부터. 둘 다 안 들어가면 예전처럼 0.54 (낱말 가운데서 줄을 바꾸지 않는다)
    lab.classList.add('sg-noshield');
    if (fits()) return true;
    lab.classList.add('sg-wrap');
    for (const k of [0.76, 0.68, 0.6]) { lab.style.setProperty('--sgk', k); if (fits()) return true; }
    return true;
  }
  // v325 곳마다 그림의 네이버 글자 표지(jx-keep): 방패·화살표가 글자와 함께 줄어든다(CSS --sgk). 나란히(방패 이름 화살표) · 쌓기(방패 이름 / 아래 구석 화살표) ×
  //   방패 있이·없이 넷을 각각 가장 큰 글자로 재서 — 방패 있는 것이 없는 것의 0.8배 이상이면 방패를 남긴다 (네이버 표지에는 방패가 있다: 7번 ⑤⓪ · 2·3·4번 ⑩⓪).
  //   같은 크기면 나란히 먼저. 아무것도 안 들어가면 영문 병기를 빼고 다시. ↓↓↓ 표지(sg-d3)는 쌓기만. 아무것도 안 들어가면 예전처럼 나란히·방패 없이 0.54
  function jxFitKeep(lab, fits) {
    const KS = [1, 0.92, 0.84, 0.76, 0.68, 0.62, 0.56, 0.52, 0.48];
    const set = (st, sh) => { lab.classList.toggle('sg-stack', st); lab.classList.toggle('sg-noshield', !sh); };
    const best = () => { for (const k of KS) { lab.style.setProperty('--sgk', k); if (fits()) return k; } return 0; };
    const hasSh = !!lab.querySelector('.sg-shield'), d3 = !!lab.querySelector('.sg-d3');
    const got = [];
    const scan = () => { for (const st of d3 ? [true] : [false, true]) for (const sh of hasSh ? [true, false] : [false]) { set(st, sh); const k = best(); if (k) got.push({ st, sh, k }); } };
    scan();
    // 영문 병기(17번 '판교/Pangyo')까지는 어떻게 해도 안 들어가면 영문을 빼고 한글을 키운다 (영문은 그 크기면 네이버에서도 읽히지 않는다)
    if (!got.length && lab.querySelector('.sg-en')) { lab.classList.add('sg-noen'); scan(); if (!got.length) lab.classList.remove('sg-noen'); }
    const top = (sh) => got.filter((c) => c.sh === sh).reduce((a, c) => (!a || c.k > a.k ? c : a), null);
    const s = top(true), n = top(false);
    const pick = s && (!n || s.k >= 0.8 * n.k - 1e-6) ? s : n;
    if (pick) { set(pick.st, pick.sh); lab.style.setProperty('--sgk', pick.k); } else { set(d3, false); lab.style.setProperty('--sgk', 0.54); }
    return true;
  }
  function renderJunction() {
    const el = $('#juncCard');
    const g = nav.active && prefs.junction ? nav.next : null;
    // v298 (부모 세션 · keys 네이버 신갈분기점 2435 '↑ 58m 원주' · 257 '85m 원주'): 그림을 띄운 분기점을 지나 250m 안에서 연결로가 다시 갈리면(다음 안내)
    //   네이버처럼 앞 그림을 그대로 둔다 (카드·차로 칸만 바뀐다). 그다음 안내부터는 예전대로
    if (g && juncState.g && juncState.g !== g && !el.hidden && jxHoldPrev(juncState.g, g)) { el._d = nav.dg; return; }
    let j = g && nav.dg != null && nav.dg <= JUNC_SHOW ? juncInfo(g) : null;
    // AI 그림(낮·밤)이 없는 종류는 그림 칸을 띄우지 않는다 (v245: 모든 종류 — 예전엔 고가·지하차도·옆길만)
    if (j && !juncWanted(g, j)) j = null;   // v253: 네이버가 그림을 안 띄우는 곳
    const jxs = jxShape2(j, g) || jxShape(j, g);   // v256: 2판 그림이 있으면 2판
    if (j && !jxs && (JUNC_DRAWN ? JUNC_ROAD[g.t] : true) && !(ICON_PICKS['junc_' + j.kind + '_day'] && ICON_PICKS['junc_' + j.kind + '_night'])) j = null;
    juncState.g = j ? g : null;
    if (!j) {
      juncState.fork = null; juncState.cl = null; juncState.key = '';
      // 서랍에 분기점 그림만 있으면 접히는 동안은 그대로 두었다가 숨긴다
      if (!el.hidden && drawerAnimated() && !drawerKeeps('#juncCard')) startDrawerClose();
      else if (!drawer.closing) el.hidden = true;
      syncDrawer();
      return;
    }
    cancelDrawerClose();
    el._d = nav.dg;   // 서랍 칸 순서 (v158): 안내 지점까지
    // v197: 고속도로·도시고속도로 갈림은 네이버식 장면 (분기 차로 단면·이 갈림의 색깔 유도선이 바뀌면 다시 그린다)
    const useNv = JUNC_DRAWN && NV_KINDS.has(j.kind) && nvSceneFits(g);
    const usePlan = JUNC_DRAWN && NV_KINDS.has(j.kind) && !useNv;   // v227: 일반도로에서 들어가거나 크게 휘는 갈림은 위에서 본 경로 그림 (v245: 끔)
    const fl = useNv ? forkLane() : null;
    const cla = useNv ? colorLineAhead() : null;
    const clHere = !!cla && clSameTurn(cla);   // renderColorLine 의 '같은 갈림'과 같은 기준
    const key = g.i + ':' + g.t + ':' + g.s + (jxs ? '|jx' + jxs + (jxMirror(j, g, jxs) ? 'm' : '') + (clData.loaded ? 'c' : '') : '') + (jdData.loaded ? '|jd' : '') + (usePlan ? '|plan' : '') + (useNv ? '|' + (fl ? fl.k + ':' + fl.ok.join(',') : '') + '|' + (clHere ? cla.k + cla.c : '') : '');
    if (juncState.key !== key) {
      juncState.key = key;
      juncState.fork = null; juncState.cl = null;
      const sg2 = $('#juncLabel2');
      // AI 분기점 장면(낮·밤, 오른쪽 그림. 왼쪽은 CSS 로 좌우 뒤집기)을 골라 두었으면 그것을, 아니면 그려 넣은 원근 그림 (2026-11-15 요청)
      const jd = ICON_PICKS['junc_' + j.kind + '_day'], jn = ICON_PICKS['junc_' + j.kind + '_night'];
      const jimg = (f, c) => '<img class="jv-img ' + c + ' jc-' + j.kind + '" src="' + APP_BASE + 'img/ai/' + f + '?v=' + APP_VERSION + '" alt="" draggable="false">';
      let goSide = '', goStraight = j.kind === 'main', goAl = false, goNo = 0, jxLabBl = null, jxGreen = false, jxSp = null;
      if (useNv) {
        const sc = nvScene(j, fl, clHere ? cla.c : '');
        const bd = ICON_PICKS.junc_bg_day, bn = ICON_PICKS.junc_bg_night;
        const bg = bd && bn ? jimg(bd, 'jv-day nv-bg') + jimg(bn, 'jv-night nv-bg') : '';
        $('#juncSvg').innerHTML = bg + sc.svg;
        $('#juncSvg').classList.toggle('nv-has-bg', !!bg);
        juncState.fork = sc.M.data ? fl.k : null;
        juncState.cl = clHere && sc.svg.indexOf('nv-cl') > 0 ? cla.k : null;
        // 표지판 둘: 경로 갈래(방면 + 들어가는 길의 노선 방패) · 다른 갈래(본선이 이어지면 지금 길의 방패나 이름, 모르면 안 띄움)
        const rs = sc.M.rs, og = sc.groups.find((q) => q.s !== rs);
        const last = nav.pts ? nav.pts.length - 1 : 0;
        const goRoad = routeRoadAt(Math.min(g.i + 2, last)), curRoad = routeRoadAt(Math.max(g.i - 2, 0));
        goNo = expwayNo(goRoad);
        goSide = og && og.s > rs ? 'l' : 'r';
        goStraight = rs === 0; goAl = rs < 0;
        let other = '';
        // v207 (운전자 '우리가 가지 않는 방향이라고 해도 그림에서 표지판에 표기를 해 주는 게 좋아'): 본선 직진뿐 아니라 갈림길·연결로도 —
        // 지금 길이 우리와 다른 길로 갈라지면 다른 갈래가 지금 길을 잇는다. 같은 길이면(모름) 띄우지 않는다
        if (og && curRoad && curRoad !== goRoad) {
          const no = expwayNo(curRoad), nm = [curRoad.replace(/고속도로$/, '')];   // 방패 + 짧은 이름 ('① 경부')
          other = juncSignHtml(nm, og.s === 0, no);
        }
        sg2.innerHTML = other;
        sg2.className = 'jc-label jc-other ' + (goSide === 'l' ? 'sr' : 'sl') + (og && og.s < 0 ? ' al' : '');
        sg2.setAttribute('aria-label', other ? (curRoad + (og && og.s === 0 ? ' 본선' : ' 방면')) : '');
      } else if (usePlan) {
        $('#juncSvg').innerHTML = planScene(g);
        $('#juncSvg').classList.remove('nv-has-bg');
        // v240: 표지판은 고속도로 장면처럼 문형 틀에 — 갈 쪽 위에 우리 표지, 지금 길이 다른 길로 곧게 이어지면 반대쪽에 그 길 표지
        const last = nav.pts ? nav.pts.length - 1 : 0;
        const goRoad = routeRoadAt(Math.min(g.i + 2, last)), curRoad = routeRoadAt(Math.max(g.i - 2, 0));
        goNo = jxGoNo(g, j, goRoad, curRoad);   // v294
        goSide = j.left ? 'l' : 'r'; goAl = j.left;
        let other = '';
        if (curRoad && curRoad !== goRoad) other = juncSignHtml([roadBoardName(curRoad)], true, expwayNo(curRoad));
        sg2.innerHTML = other;
        sg2.className = 'jc-label jc-other ' + (goSide === 'l' ? 'sr' : 'sl');
        sg2.setAttribute('aria-label', other ? curRoad + ' 직진' : '');
        goStraight = false;
      } else if (jxs) {
        // 네이버식 분기점 그림 (2026-11-25): 그림 + 표지판 두 장(경로 갈래 · 다른 갈래) + 차로 방면 글자
        // v256: 2판(jx2)은 키 큰 4:3 그림 · 실제 차로 수 · 차로마다 큰 글자 · 나들목 번호 띠 (부모 세션 점검표)
        const v2 = !!JX2_LANES[jxs], cfg = jxConfig(j, g) || {};
        const mir = jxMirror(j, g, jxs), goR = jxGoR(jxs) !== mir;
        const last = nav.pts ? nav.pts.length - 1 : 0;
        const goRoad = routeRoadAt(Math.min(g.i + 2, last)), curRoad = routeRoadAt(Math.max(g.i - 2, 0));
        goNo = jxGoNo(g, j, goRoad, curRoad);   // v253: 고속도로를 나온 뒤(서하남교차로)는 노선 방패 없이 · v256: 고속도로 출구 표지도 (네이버 '2B 성남 광주') · v294: 그 갈래 길일 때만
        const stay = v2 ? jxs[0] === 's' || jxSpotStay(jxs) : jxs === 'stay', forkPic = v2 ? (jxs === 'f22' || jxs === 'f22k') : jxs === 'fork';
        goStraight = stay || jxs === 'f22k';   // v260: 곧게 가는 무리가 경로면 ↑
        // v249 갈 차로 색: 이 갈림의 노면 색깔 유도선이 분홍이면 분홍, 초록이면 초록(AI 그림 그대로), 없으면 네이버처럼 하늘색.
        //   하늘색·분홍 그림은 build_ai_icons.py 가 AI 그림의 경로 차로 초록만 같은 밝기로 바꿔 만든 것 (<그림>_b.webp, _p.webp)
        const cla = colorLineAhead(), clc = cla && clSameTurn(cla) ? cla.c : '';
        const lc = clc === 'p' ? 'p' : clc === 'g' || clc === 'lg' ? 'g' : 'b';
        // v253: 갈 차로가 둘인 그림은 갈래가 다시 둘로 갈리면 차로마다 색·방면 (화면 왼쪽→오른쪽). 그림 파일은 뒤집기 전 차로 순서로 '_gp' 처럼
        const laneAt = v2 ? JX2_LANES[jxs] : JX_LANES[jxs].map((p) => p.concat(jxV1Lane(p)));
        const pk = v2 ? jx2Key(jxs) : 'jx_' + jxs;   // ICON_PICKS 이름 (낮·밤은 + '_day'·'_night')
        const nGo = v2 ? JX2_NGO[jxs] : laneAt.filter((p) => p[2]).length;
        // v298 곳마다 그림: 차로 글자·색·표지는 표(JX_SPOT)에서
        jxSp = /^jxs_/.test(jxs) ? jxSpotCfg(g, lc) : null;
        let two = !jxSp && nGo >= 2 && !stay && (v2 || jxs === 'exit2' || jxs === 'exit42' || jxs === 'fork') ? jxSplit2(g, j.names) : null;
        // v297 x42c: 출구 두 차로 이름·색은 네이버·거리뷰로 맞춘 표에서 (신갈분기점 원주 초록 · 인천 분홍). 경로가 가는 차로만 칠한다
        const cv2 = jxs === 'x42c' ? jxCurveRow(g) : null;
        if (cv2 && cv2.two) two = { names: cv2.two.names, colors: cv2.two.colors, route: jxNextGroup(g, cv2.two.names) };
        // 경로 차로마다 색 (그림 파일 = 뒤집기 전 왼쪽부터): 갈래가 다시 갈리면 왼쪽 무리·오른쪽 무리 색(판교분기점 '일산' 녹색 1 + '구리' 분홍 2),
        //   본선 그대로인데 왼쪽 차로가 버스전용차로면 그 차로는 칠하지 않는다('n', 네이버 신갈분기점 '대전')
        const cnt = two ? (cfg.sub && cfg.sub[0] + cfg.sub[1] === nGo ? cfg.sub : [Math.floor(nGo / 2), nGo - Math.floor(nGo / 2)]) : null;
        let cols = new Array(nGo).fill(lc);
        if (two && two.colors[0] !== two.colors[1]) {
          // v285: 경로가 가는 갈래를 알면(2판 그림) 그 무리만 그 색, 다른 무리는 칠하지 않는다('n' 회색 — 글자는 그대로). 모르면 예전처럼 두 색
          const only = v2 && two.route != null ? two.route : -1;
          const scr = cols.map((c, k) => { const gi = k < cnt[0] ? 0 : 1; return only < 0 || only === gi ? two.colors[gi] : 'n'; });
          cols = mir ? scr.reverse() : scr;
        }
        if (v2 && stay && cfg.bus && !jxSp) for (const i of cfg.bus) if (i < nGo) cols[mir ? nGo - 1 - i : i] = 'n';
        if (jxSp && jxSp.cols && jxSp.cols.length === nGo) cols = jxSp.cols.split('');   // v298: '_nnp' 원주 · '_ggn' 인천 (신갈분기점 북행)
        const uni = cols.every((c) => c === cols[0]), lc2 = uni ? '' : cols.join('');
        const lcU = cols[0] || lc;   // v312: 곳마다 그림이 경로 차로 한 색을 정하면(cols 'pp' — 네이버 판교분기점 분홍) 그 색
        const vf = (f) => (lc2 ? String(f).replace(/\.webp$/, '_' + lc2 + '.webp') : lcU === 'g' ? f : String(f).replace(/\.webp$/, '_' + lcU + '.webp'));
        const xi = (f, c) => '<img class="jv-img jx-img ' + c + '" src="' + APP_BASE + 'img/ai/' + vf(f) + '?v=' + APP_VERSION + '" alt="" draggable="false">';
        const otherRoad = curRoad && goRoad && curRoad !== goRoad ? curRoad : '';
        // 다른 갈래: OSM 연결로 방면(판교분기점 '일산 평촌', 신갈분기점 '인천 안산')이 있으면 그것, 없으면 곧게 이어지는 지금 길 이름·방패, 모르면 화살표만
        const ot = juncOther(g);
        // v253: 방면이 없는 본선 갈래(OSM 에 destination 없음)는 그 길 이름 ('경부') — 경로 자료의 지금 길 이름보다 OSM 갈래 이름을 먼저
        const otRoadNm = ot && !ot.names.length && ot.name ? jxRoadShort(ot.name) : '';
        // 지나치는 갈래: 이 갈림점에서 OSM 이 그 갈래에 적은 방면 → v259 지시도시 확인 표(네이버와 맞는 곳만) → 짧은 길 이름('제1순환')
        //   (v257: 앞쪽 방면·휴게소 방향은 쓰지 않는다)
        const otNames = ot && ot.names.length ? ot.names.slice(0, 2) : ot && ot.city.length ? ot.city : otRoadNm ? [otRoadNm]
          : otherRoad && !stay && jxRoadShort(otherRoad) ? [jxRoadShort(otherRoad)] : [];
        const otNo = ot && (ot.names.length || ot.city.length || otRoadNm || ot.name) ? (/^\d+$/.test(ot.ref) ? +ot.ref : expwayNo(ot.name)) : otherRoad && !stay ? expwayNo(otherRoad) : 0;
        // 차로마다 방면 (네이버처럼 두 줄까지): 경로 차로는 안내 방면, 다른 차로는 다른 갈래 방면 (네 글자 넘는 이름은 뺀다)
        // v256: 둘째 이름은 세 글자까지 (네이버 '일산 안양'·'강동 서하남' — '서울 한남대교'는 좁은 차로에서 옆 글자에 닿는다)
        const short = (arr) => { const a = arr.map(jxRoadName).filter(Boolean).slice(0, 2); return a.length === 2 && a[1].length > 3 ? a.slice(0, 1) : a; };
        let goLane = short(j.names), otLane = short(ot && !ot.names.length && ot.cityLanes && ot.cityLanes.length ? ot.cityLanes : otNames);
        // v360: 갈 차로에 쓸 이름도 노선 방패도 없으면 비워 두지 않고 방면(없으면 들어갈 길) 이름을 두 줄로. 지나치는 차로도 같은 규칙 (지금 길 이름)
        if (!goLane.length && !goNo) goLane = j.names.map(jxRoadTwo).find((a) => a.length) || (j.names.length ? [] : jxRoadTwo(goRoad));
        if (!otLane.length && !otNo && !otNames.length) otLane = jxRoadTwo(otherRoad && !stay ? otherRoad : ot && ot.name ? ot.name : '');
        // 갈 차로 이름: 갈래가 다시 갈리면 왼쪽 차로는 왼쪽 갈래, 오른쪽 차로는 오른쪽 갈래 (그림에서 갈 차로는 뒤집기 전 왼쪽부터 k 번째)
        // 경로 차로 차례 (뒤집기 전 왼쪽부터 몇 번째 경로 차로인가)
        const goOrd = []; let gk = 0;
        laneAt.forEach((p, k) => { goOrd[k] = p[2] ? gk++ : -1; });
        const goCount = gk;
        const goName = (k) => {
          if (!two) return goLane;
          const disp = mir ? goCount - 1 - goOrd[k] : goOrd[k];
          const nm = short(two.names[disp < cnt[0] ? 0 : 1]);
          return nm.length ? nm : goLane;
        };
        // v256 (점검표 3·4): 모든 차로에 방면 글자 하나씩, 굵은 흰 글씨 + 검은 테, 차로 폭의 1/3 높이(--lw), 차로 기울기대로 비스듬히(--sk)
        // v263 (운전자 신갈 사진 — 둘째 '신갈'이 차선에 붙음): 2판 그림은 그림마다 잰 실제 차로 가운데·폭·기울기(img/ai/jx2_lanes.json,
        //   tools/jx_lanefit.py)로. 낮·밤 그림이 달라 글자도 두 벌 (jv-day·jv-night, 지금 보이는 그림 것만 보인다)
        // v266 (부모 세션, 네이버 대조): 차로 글자를 28% 키운다(CSS). 1판 그림은 글자 덩어리 폭(글자 수 × 크기)이 쓸 수 있는 폭(차로 폭, 옆 글자
        //   가운데까지 거리, 그림 끝까지 거리의 두 배 중 가장 작은 것)의 86% 를 넘으면 그 글자만 줄인다 (--fk)
        const laneXs = (fit) => laneAt.map((p0, k) => (fit && fit[k] ? fit[k][0] : p0[0]));
        const laneFk = (p, k, xs, lines, nc) => {
          const x = p[0], aw = Math.min(p[3], k > 0 ? x - xs[k - 1] : 2 * x, k < xs.length - 1 ? xs[k + 1] - x : 2 * (1 - x));
          const base = lines > 1 ? 0.34 : 0.43;
          return Math.max(0.45, Math.min(1, 0.86 * aw / (base * p[3] * nc)));
        };
        // v267 (부모 세션, 네이버 대조 2차): 2판 그림은 네이버처럼 그림마다 글자 줄 하나·글자 크기 하나.
        //   줄: 차로가 가장 넓은 아래쪽 — 0.92 부터 올라오며 모든 차로가 (예전 줄에서 보이던 만큼, 많아야 80%) 그림 안에 보이는 가장 낮은 줄.
        //     차로 가운데·폭은 잰 자리에서 소실점(그림 가운데, 보이는 띠 42%)으로 이어 그 줄 높이로 옮긴다
        //   글자는 그 줄에서 차로가 그림 안에 보이는 부분의 가운데. 크기 = 차로 폭 가운데값 × 0.43, 다만 어느 차로든 글자 덩어리 폭이
        //     보이는 폭의 120%(네이버처럼 기운 글자가 차선에 조금 걸치는 정도)를 넘거나 옆 글자와 닿으면 그림 전체를 그만큼 줄인다.
        //   두 줄 글자('구리 성남')는 한 줄의 86% (네이버 85% 넘게). 6차로 그림(서하남IC·하남JC)은 나란한 두 출구 차로의 '서하남'(세 글자)이
        //   크기를 정한다 — 우리 AI 그림은 그 두 차로가 네이버보다 좁아 더 키우면 글자끼리 닿는다
        const JX2_SKEW = 56, JX2_FILL = 0.85;   // v310: 글자 기울기 한도(°) · 글자 폭 / 차로 폭
        const JX2_VY = (jxSp && jxSp.vy) || 0.42;   // v298c: 곳마다 그림은 그 그림의 지평선 (1060 은 0.32)
        const laneGeo = (p, y) => {
          // v314: 그림에서 잰 차선이면(jx_lanefit 다섯째 값) 폭은 잰 두 선 사이로 — 소실점 하나로 좁히면 갈림길(Y) 그림에서 차로 폭이 틀렸다
          const w = p[5] != null ? Math.max(0.02, p[3] + (y - p[1]) * p[5]) : p[3] * (y - JX2_VY) / (p[1] - JX2_VY), x = p[0] + (y - p[1]) * 0.75 * Math.tan(p[4] * Math.PI / 180);
          const a = Math.max(0.015, x - w / 2), b = Math.min(0.985, x + w / 2);
          return { x, w, c: (a + b) / 2, aw: Math.max(0, b - a), y };
        };
        // v296: 휘는 출구 그림(x41c) 고어 뒤 회색 둘째 차로에 다른 갈래 이름 (신갈분기점 '인천') — 다음 안내(연결로 안 갈림, 500m 안)가 그 표의 go 쪽일 때만.
        //   그때 초록 경로 차로 글자는 go 이름만('원주') — 네이버도 초록 차로에 '원주' 하나
        const cv = jxs === 'x41c' ? jxCurveRow(g) : null;
        const gi = cv && cv.side && nav.guides ? nav.guides.indexOf(g) : -1, nxg = gi >= 0 ? nav.guides[gi + 1] : null;
        const sideOk = !!(cv && cv.side && nxg && nav.cum && nav.cum[Math.min(nxg.i, nav.cum.length - 1)] - nav.cum[Math.min(g.i, nav.cum.length - 1)] < 500 &&
          (nxg.s || '').indexOf("'" + cv.side.go) >= 0);
        const laneNames = jxSp && jxSp.lanes && jxSp.lanes.length === laneAt.length ? jxSp.lanes.map((x) => x.slice())
          : laneAt.map((p0, k) => (p0[2] ? (sideOk ? goName(k).filter((x) => !cv.side.names.includes(x)) : goName(k)) : otLane));
        // 글자 덩어리 폭 (글자 크기 단위): 굵은 한 자 ≈ 1.08, 세 글자 넘는 줄('서하남')은 자간을 좁혀(-0.08em) 1.0. 두 줄은 86% 크기
        //   v315: 영문·숫자('성남IC' 의 IC)는 한글 한 자의 0.62 폭으로 센다
        const lineW = (x) => { const n = [...x].reduce((s, ch) => s + (/[ -~]/.test(ch) ? 0.62 : 1), 0); return Math.max(2, n) * (n >= 3 ? 1.0 : 1.08); };
        const laneUnit = laneNames.map((nm) => (nm.length ? Math.max(...nm.map(lineW)) * (nm.length > 1 ? 0.86 : 1) : 1.3));
        const labelSet = (fit) => {
          const P = laneAt.map((p0, k) => (fit && fit[k] ? [fit[k][0], p0[1], p0[2], fit[k][1], fit[k][2], fit[k][4]] : p0));
          const row0 = P[0][1], vis = (p, y) => { const g = laneGeo(p, y); return g.aw / g.w; };
          const v0 = P.map((p) => vis(p, row0));
          let row = row0;
          // v314 (운전자 '프레임에 살짝 벗어나도 ok'): 차로가 넓은 아래쪽 줄로 — 그림 끝 차로는 반 넘게만 보이면 된다 (예전 80%: 7차로 그림은 0.80 줄에서 글자가 작았다)
          for (let y = 0.92; y > row0 + 0.004; y -= 0.01) if (P.every((p, k) => vis(p, y) >= Math.min(0.55, v0[k] - 0.02))) { row = y; break; }
          // v315 여수사거리: 연결로가 그림 아래에서 오른쪽 밖으로 나가는 그림은 곳마다 글자 줄(lrow)을 연결로가 다 보이는 높이로
          if (jxSp && jxSp.lrow) row = jxSp.lrow;
          const fit2 = (y) => {
          const G = P.map((p) => laneGeo(p, y)), ws = G.map((g) => g.w).sort((a, b) => a - b), med = ws[ws.length >> 1];
          let F = 0.43 * med;
          G.forEach((g, k) => {
            // v268 (부모 세션: 네이버 서하남IC·하남JC 출구 글자는 차선에 걸쳐 거의 맞닿는다): 보이는 폭의 140% 까지, 옆 글자와는 2px(그림 폭 0.7%)까지
            // v298b 곳마다 그림: 그림 끝에 걸친 차로(1060 맨 오른쪽 '원주')의 보이는 폭으로 줄이면 그림 전체 글자가 반으로 작아졌다 — 차로 폭으로만 정하고 자리는 아래에서 푼다
            if (jxSp) { F = Math.min(F, 1.4 * g.w / laneUnit[k]); return; }
            F = Math.min(F, 1.4 * g.aw / laneUnit[k]);
            if (k) F = Math.min(F, 2 * (g.c - G[k - 1].c - 0.007) / (laneUnit[k] + laneUnit[k - 1]));
          });
          return { G, F: Math.max(0.55 * 0.43 * med, F) };
          };
          // v268: 글자를 네이버처럼 세로로 펴서(눌러 쓰지 않음) 두 줄 글자가 그림 아래로 나가지 않게 — 글자 덩어리 아래 끝이 0.985 안
          let r = fit2(row);
          const half = (F) => (laneNames.some((nm) => nm.length > 1) ? 1.72 : 1) * F / 0.75 / 2;
          if (row + half(r.F) > 1.0 && !(jxSp && jxSp.lrow)) { row = Math.max(0.72, 1.0 - half(r.F)); r = fit2(row); }
          // v310 (운전자 '오른쪽 하단 글씨를 다 보여주려고 도로 넘어서 밀어넣는데, 조금 잘려도 되니까 도로에 맞게'): 글자는 제 차로 한가운데(그림 밖으로
          //   걸친 차로도 그 차로 자리), 차로와 같은 기울기(JX2_SKEW), 글자 폭은 그 줄의 차로 폭 안(JX2_FILL) — 그림 끝 차로 글자는 그림 끝에서 잘린다.
          //   차로가 거의 다 그림 밖이면 글자가 반 넘게 보이는 데까지만 안으로 (예전엔 모두 그림 안으로 당기고 옆 글자를 밀어 갓길·방음벽 위로 갔다)
          // v316 (839 서하남IC 글자가 작았다): 잰 폭이 다른 차로의 60% 도 안 되는 차로(차선을 잘못 잰 것)는 글자 크기를 정하지 않는다
          const wMed = r.G.map((g) => g.w).sort((a, b) => a - b)[r.G.length >> 1], sizeK = r.G.map((g) => g.w >= 0.6 * wMed);
          r.F = Math.min(r.F, ...r.G.map((g, k) => (sizeK[k] ? JX2_FILL * g.w / laneUnit[k] : 1)));
          // v314 (운전자 음성 제보 12/2 판교분기점 '바닥 그림 구리 일산 글씨가 삐져나와'): 글자 덩어리 윗끝 줄의 차로 폭(멀수록 좁다) 안에 들게
          for (let it = 0; it < 3; it++) {
            const top = row - half(r.F);
            r.F = Math.min(r.F, ...r.G.map((g, k) => (sizeK[k] ? JX2_FILL * laneGeo(P[k], top).w / laneUnit[k] : 1)));
          }
          // v315 (운전자 12/2 신갈분기점 '원주' 가 그림 끝에서 'ㅇ' 만 · 여수사거리 '성남IC'): 경로 차로(칠한 차로) 글자는 그림 안에 다 — 다른 차로는 예전처럼 반쯤 잘려도 된다
          r.G.forEach((g, k) => { const hw = laneUnit[k] * r.F / 2, m = P[k][2] ? hw * 1.08 + 0.01 : 0.45 * hw; g.c = Math.max(m, Math.min(1 - m, g.x)); });
          //   안으로 당긴 글자가 옆 글자에 겹치면 겹치지 않는 데까지만 (서하남IC 맨 오른쪽 '강동 서하남' — S172)
          const hwOf = (k) => (laneNames[k].length ? laneUnit[k] * r.F / 2 : 0);
          for (let k = r.G.length - 1; k > 0; k--) { const g = r.G[k], q = r.G[k - 1]; if (hwOf(k) && hwOf(k - 1) && g.c < g.x) g.c = Math.max(g.c, Math.min(g.x, q.c + hwOf(k - 1) + hwOf(k) + 0.006)); }
          for (let k = 0; k < r.G.length - 1; k++) { const g = r.G[k], q = r.G[k + 1]; if (hwOf(k) && hwOf(k + 1) && g.c > g.x) g.c = Math.min(g.c, Math.max(g.x, q.c - hwOf(k + 1) - hwOf(k) - 0.006)); }
          return { P, G: r.G, F: r.F };
        };
        const lane = (p0, k, cls, fit, set) => {
          const f = fit && fit[k];
          const p = set ? set.P[k] : f ? [f[0], p0[1], p0[2], f[1], f[2]] : p0;
          const bus = goOrd[k] >= 0 && cols[goOrd[k]] === 'n';   // 버스전용차로(본선 그대로) · v285 경로가 안 가는 갈래 차로: 칠하지 않은 차로는 '갈 차로' 글자도 아님
          const nm = laneNames[k];
          const skc = set ? JX2_SKEW : 38, sk = Math.max(-skc, Math.min(skc, mir ? -p[4] : p[4]));   // v310: 2판 글자는 차로 기울기 그대로
          let pos;
          if (set) {
            const g = set.G[k];
            if (g.x < -0.02 || g.x > 1.02) return '';   // v312: 그 줄에서 차로가 그림 밖이면 글자 없이 (끝에 당겨 옆 글자와 겹치지 않게 — 네이버도 보이는 차로만)
            // v320 (운전자 12/3 신갈분기점 '원주'·'인천' 에 동그라미, 부모 세션 13번 글자가 화살표를 덮음): 곳마다 그림의 글자 크기(fsk)와 차로 하나 자리·크기(at: [x, y, 크기])
            const ov = jxSp && jxSp.at && jxSp.at[k], fsk = ((jxSp && jxSp.fsk) || 1) * (ov && ov[2] ? ov[2] : 1);
            const gc = ov ? ov[0] : g.c, gy = ov ? ov[1] : g.y;
            pos = 'left:' + ((mir ? 1 - gc : gc) * 100).toFixed(1) + '%;top:' + (gy * 100).toFixed(1) + '%;--lw:' + g.w.toFixed(3) + ';--sk:' + sk + 'deg;--fs:' + (set.F * fsk * 100).toFixed(2);
          } else {
            const xs = laneXs(fit), fk = laneFk(p, k, xs, Math.max(1, nm.length), nm.length ? Math.max(2, ...nm.map((x) => x.length)) : 1.2);
            pos = 'left:' + ((mir ? 1 - p[0] : p[0]) * 100).toFixed(1) + '%;top:' + (p[1] * 100).toFixed(1) + '%;--lw:' + p[3] + ';--sk:' + sk + 'deg;--fk:' + fk.toFixed(3);
          }
          const rt = jxSp && jxSp.rot && jxSp.rot[k];
          const fs = (set ? ' fs' : '') + (rt ? ' rot' : '');
          if (rt) pos += ';--rot:' + (mir ? -rt : rt) + 'deg;--rdx:' + (mir ? -4 : 4) + 'cqw';
          // v259: 이름이 없으면 비우지 않고 그 갈래의 노선 방패 (네 글자 넘는 길 이름에 짧은 이름도 없을 때)
          if (!nm.length) {
            const no = p[2] ? goNo : otNo;
            return no ? '<span class="jx-lane jx-lane-sh' + fs + (p[2] ? ' go' : '') + cls + '" style="' + pos + '"><i class="sg-shield">' + shieldSvg(no) + '</i></span>' : '';
          }
          return '<span class="jx-lane' + fs + (p[2] && !bus ? ' go' : '') + (nm.length > 1 ? ' two' : '') + cls + '" style="' + pos + ';--nc:' + Math.max(2, ...nm.map((x) => x.length)) + '">' +
            nm.map((x) => '<b' + (set && x.length >= 3 && !(jxSp && jxSp.loose) ? ' class="tt"' : '') + '>' + esc(x) + '</b>').join('') + '</span>'; };   // v320 loose: 자간을 좁히지 않는다 (여수사거리 '성남IC' 의 '남'·'I' 가 붙어 보였다)
        const fD = v2 ? jx2Fit[ICON_PICKS[pk + '_day']] : null, fN = v2 ? jx2Fit[ICON_PICKS[pk + '_night']] : null;
        const sD = v2 ? labelSet(fD) : null, sN = v2 ? labelSet(fN) : null;
        let lanesHtml = fD || fN ? laneAt.map((p, k) => lane(p, k, ' jv-day', fD, sD)).join('') + laneAt.map((p, k) => lane(p, k, ' jv-night', fN, sN)).join('')
          : laneAt.map((p, k) => lane(p, k, '', null, sD)).join('');
        if (sideOk) {   // v296: 회색 둘째 차로 글자 (위 laneNames 앞에서 정함)
          [[' jv-day', ICON_PICKS[pk + '_day'], sD], [' jv-night', ICON_PICKS[pk + '_night'], sN]].forEach(([cls, f, set]) => {
            const at = cv.side.at[f];
            if (!at) return;
            const fs = ((set ? set.F : 0.07) * 0.62 * 100).toFixed(2);
            lanesHtml += '<span class="jx-lane fs jx-side' + cls + '" style="left:' + (at[0] * 100).toFixed(1) + '%;top:' + (at[1] * 100).toFixed(1) + '%;--lw:' + cv.side.w +
              ';--sk:' + cv.side.sk + 'deg;--fs:' + fs + ';--nc:2">' + cv.side.names.map((x) => '<b>' + esc(x) + '</b>').join('') + '</span>';
          });
        }
        // 나들목 번호 띠 (점검표 6, 네이버 '2B 성남'): 나가는 쪽 표지판 위에 (본선 그대로면 다른 갈래 = 출구 표지 위)
        const BD = jxSp ? jxSp.bd : v2 ? JX2_BOARD : JX_BOARD;   // v298: 곳마다 그림은 그 그림의 표지 자리 (없는 표지는 null)
        // v259 (③): 같은 쪽으로 먼저 갈라진 출구가 있으면 네이버 성남IC 처럼 본선 표지 대신 출구 표지 두 장 — 경로 출구('2B 성남 광주')는 안쪽,
        //   먼저 갈라진 출구('2A 판교')는 바깥쪽. 지나치는 본선 방면은 차로 글자에만
        const sx = !stay && !forkPic && !jxSp ? jxSideExit(g) : null;
        const sxL = sx ? sx.otherLeft : false;
        jxGreen = !!(ot && ot.mw);   // v262: 고속도로·고속도로 연결로 위 갈림(OSM motorway·motorway_link)은 한국도로공사 초록 표지 (서하남교차로)   // 다른 출구 표지는 그 갈래가 가는 쪽 (성남IC 2A 오른쪽, 기흥IC 43B 동탄 왼쪽)
        // v306 곳마다 그림이 띠 자리를 정하면 그대로 (판교IC 남행 1021: 경로는 오른쪽 대전이지만 '47 판교' 출구는 왼쪽 판 위 — 네이버)
        const exitB = jxSp && jxSp.tab ? BD[jxSp.tab] : sx ? (sxL ? BD.r : BD.l) : stay ? (goR ? BD.l : BD.r) : (goR ? BD.r : BD.l);
        // v327 (신갈분기점 남행 sg1: 오른쪽 판 위 '45A 45B 신갈분기점' 이 그림 오른쪽 밖으로 잘렸다): tabR 곳은 네이버처럼 판 오른쪽 끝에 맞춘다
        const tabAt = (b, ref, nm) => '<span class="jx-tab" style="' + (jxSp && jxSp.tabR ? 'right:' + (100 - b[2] * 100 + 0.5).toFixed(1) + '%' : 'left:' + (b[0] * 100 + 1).toFixed(1) + '%') + ';top:' + (b[1] * 100).toFixed(1) + '%"><b>' + esc(ref) + '</b>' +
          (nm && nm.length <= 6 ? '<i>' + esc(nm) + '</i>' : '') + '</span>';
        const tab = (ot && ot.xref && !forkPic && exitB ? tabAt(exitB, ot.xref, ot.xname) : '') + (sx && sx.xref ? tabAt(sxL ? BD.l : BD.r, sx.xref, sx.xname) : '');
        $('#juncSvg').innerHTML = xi(ICON_PICKS[pk + '_day'], 'jv-day') + xi(ICON_PICKS[pk + '_night'], 'jv-night') + lanesHtml + tab;
        $('#juncSvg').classList.remove('nv-has-bg');
        el.dataset.lc = lc2 || lc;
        // 다른 갈래 표지: 나가기면 곧게 가는 쪽, 갈림길이면 반대 갈래, 본선 그대로면 나가는 연결로. 이름을 모르면 화살표만
        const otStraight = !stay && !forkPic;
        // 방면도 지금 길 이름도 모르지만 OSM 에 그 갈래의 노선 번호가 있으면 방패 + 화살표 (성남IC: '↑ [100]')
        const otShield = !otNames.length && ot && /^\d+$/.test(ot.ref) ? +ot.ref : 0;
        // v263 (부모 세션 '표지판을 비워 두지 말 것', 서하남교차로 왼쪽 판 '↑' 만): 표지에는 긴 길 이름도 쓴다 → 지금 길 이름 → '직진' 같은 방향 글
        const strip = (n) => String(n || '').replace(/고속도로$|고속국도$/, '').trim();
        //   운전자 (2026-11-26) '다른 방향 X — 어디로 가는 건지': 지어낸 말('다른 방향'·'직진')은 쓰지 않는다. 그 갈래의 방면·길 이름을 모르면 화살표만
        const boardNames = otNames.length ? otNames : ot && strip(ot.name) ? [strip(ot.name)] : strip(curRoad) && !stay ? [strip(curRoad)] : [];
        sg2.innerHTML = boardNames.length ? juncSignHtml(boardNames, otStraight, otNames.length ? otNo : otShield) : otShield ? juncSignHtml([], otStraight, otShield)
          : '<span class="sg-arrow">' + (otStraight ? SIGN_ARROW_S : SIGN_ARROW) + '</span>';
        sg2.className = 'jc-label jc-other jx-board' + (goR ? ' jx-bl' : '');
        sg2.style.cssText = (goR ? BD.l : BD.r) ? jxBoardStyle(goR ? BD.l : BD.r) : '';
        sg2.setAttribute('aria-label', otNames.length ? otNames.join(', ') + (otStraight ? ' 직진' : ' 방면') : '');
        goSide = goR ? 'r' : 'l';
        if (sx) {
          sg2.innerHTML = juncSignHtml(sx.names.slice(0, 2), false, 0);   // 출구 표지라 노선 방패 없이 (네이버 '2A 판교')
          sg2.className = 'jc-label jc-other jx-board' + (mir ? ' jx-bl' : '');
          sg2.style.cssText = jxBoardStyle(sxL ? BD.l : BD.r);
          sg2.setAttribute('aria-label', sx.names.join(', ') + ' 방면');
          goSide = sxL ? 'r' : 'l'; jxLabBl = mir;
        }
      } else {
        $('#juncSvg').innerHTML = jd && jn ? jimg(jd, 'jv-day') + jimg(jn, 'jv-night') : JUNC_DRAWN ? juncSvg(j.kind === 'entry' ? Object.assign({}, j, { kind: 'ramp' }) : j) : '';
        $('#juncSvg').classList.remove('nv-has-bg');
        // v245: AI 그림 위 방면 표지에도 들어가는 고속도로의 노선 방패 (예전엔 그린 장면에서만)
        const last = nav.pts ? nav.pts.length - 1 : 0;
        const goRoad = routeRoadAt(Math.min(g.i + 2, last)), curRoad = routeRoadAt(Math.max(g.i - 2, 0));
        if (NV_KINDS.has(j.kind)) goNo = jxGoNo(g, j, goRoad, curRoad);   // v294: 그 갈래 길일 때만
        // v246 (운전자 '내가 오늘 강동 하남에서 강동으로 갔다고 해서 하남을 안 보여주는 건 아니야'): 가지 않는 갈래도 표지판에 — 지금 길이
        //   우리와 다른 길로 이어지면 그 길의 방패·이름을 반대쪽에 흐리게(그린 장면 때와 같은 규칙). 그 밖의 갈래 이름은 지점별 표지 자료가 생기면
        sg2.innerHTML = ''; sg2.className = 'jc-label jc-other'; sg2.setAttribute('aria-label', '');
        // v249: 다른 갈래의 OSM 연결로 방면이 있으면 그것 (신갈분기점 '원주' 로 갈 때 '인천 안산 ↖'). 화살표는 그 갈래 쪽
        const ot = NV_KINDS.has(j.kind) ? juncOther(g) : null;
        if (ot && ot.names.length) {
          sg2.innerHTML = juncSignHtml(ot.names.slice(0, 2), false, /^\d+$/.test(ot.ref) ? +ot.ref : 0);
          sg2.className = 'jc-label jc-other' + (!j.left ? ' oth-l' : '');
          sg2.setAttribute('aria-label', ot.names.join(', ') + ' 방면');
        } else if (NV_KINDS.has(j.kind) && curRoad && goRoad && curRoad !== goRoad && j.kind !== 'main') {
          // 긴 이름('수도권제1순환')은 반대쪽 칸(그림 폭 44%)을 넘는다 — 노선 방패가 있으면 방패 + 화살표만
          const nm = roadBoardName(curRoad), no = expwayNo(curRoad);
          sg2.innerHTML = juncSignHtml(no && nm.length > 4 ? [] : [nm], true, no);
          sg2.setAttribute('aria-label', curRoad + ' 방면');
        }
      }
      // 방면 표지판 (v115). 방면이 없으면 비운다(빈 칸은 CSS 로 숨김). '오른쪽'을 지어 넣지 않는다
      $('#juncLabel').innerHTML = j.names.length || goNo ? juncSignHtml(j.names, goStraight, goNo) : jxs ? '<span class="sg-arrow">' + (goStraight ? SIGN_ARROW_S : SIGN_ARROW) + '</span>' : '';
      $('#juncLabel').className = 'jc-label' + (useNv || usePlan ? ' ' + (goSide === 'l' ? 'sl' : 'sr') + (goAl ? ' al' : '') : '') + (jxs ? ' jx-board' + ((jxLabBl !== null ? jxLabBl : goSide === 'l') ? ' jx-bl' : '') : '');
      const BDs = JX2_LANES[jxs] ? JX2_BOARD : JX_BOARD;
      $('#juncLabel').style.cssText = jxs ? jxBoardStyle(goSide === 'l' ? BDs.l : BDs.r) : '';
      // v297 x42c: 표지판 세 장 — 본선(다른 갈래) 위 · 출구 차로마다 하나(거리뷰 '50 원주 ↓' · '50 인천 ↓'). 경로 차로 표지가 경로 표지
      const lab3 = $('#juncLabel3');
      const cv3 = jxs === 'x42c' ? jxCurveRow(g) : null;
      if (cv3 && cv3.two && lab3) {
        const grp = jxNextGroup(g, cv3.two.names), rk = grp === null ? 0 : grp, ok = 1 - rk;
        $('#juncLabel').innerHTML = juncSignHtml(cv3.two.names[rk], false, goNo, true);
        $('#juncLabel').style.cssText = jxBoardStyle(rk === 0 ? JX2_BOARD3.r1 : JX2_BOARD3.r2);
        $('#juncLabel').className = 'jc-label jx-board';
        lab3.innerHTML = juncSignHtml(cv3.two.names[ok], false, goNo, true);
        lab3.className = 'jc-label jc-other jx-board' + (grp === null ? '' : ' jx-dim');
        lab3.style.cssText = jxBoardStyle(ok === 0 ? JX2_BOARD3.r1 : JX2_BOARD3.r2);
        lab3.hidden = false;
        $('#juncLabel2').style.cssText = jxBoardStyle(JX2_BOARD3.l);
      } else if (lab3) { lab3.hidden = true; lab3.innerHTML = ''; }
      if (jxSp) {
        // v298 곳마다 그림: 표지는 그 그림에 있는 자리에만 (판교분기점은 출구 위 한 장 '수도권제1순환 고속도로'), 글자는 네이버대로
        const onR = goSide === 'r', rb = onR ? jxSp.bd.r : jxSp.bd.l, ob = onR ? jxSp.bd.l : jxSp.bd.r;
        const rs = jxSp.sign && jxSp.sign[onR ? 'r' : 'l'], os = jxSp.sign && jxSp.sign[onR ? 'l' : 'r'];
        const signOf = (x) => juncSignHtml(x[0], x[2] === 's', x[1], x[2] === 'dr' || x[2] === 'ur' || x[2] === 'h' || x[2] === 'd1' || x[2] === 'd2' || x[2] === 'x' ? x[2] : x[2] === 'd', true);   // v336 'd1' · v339 'x': 화살표 없음 (네이버 성산대교북단 '일산 | 월드컵경기장' — 판 끝이 뾰족한 화살표): ↓ 하나 (네이버 판교IC '분당, 수지')
        // v311: 밤 그림의 표지판 자리가 낮 그림과 다르면(boardsN) 밤에만 그 자리로 (CSS .bdn)
        const rbN = jxSp.bdN && (onR ? jxSp.bdN.r : jxSp.bdN.l), obN = jxSp.bdN && (onR ? jxSp.bdN.l : jxSp.bdN.r);
        const bdnVars = (b) => (b ? ';--nl:' + (b[0] - 0.006) * 100 + '%;--nt:' + (b[1] - 0.006) * 100 + '%;--nw:' + (b[2] - b[0] + 0.012) * 100 + '%;--nh:' + (b[3] - b[1] + 0.012) * 100 + '%' : '');
        $('#juncLabel').classList.toggle('bdn', !!rbN); sg2.classList.toggle('bdn', !!obN);
        // v335 (네이버 성산대교북단 왼쪽 판 '강변북로(일산) 70 ↗'): 표지 넷째 값 'nf' — 왼쪽 판이어도 화살표를 뒤집지 않는다 (네이버 판 화살표가 ↗ 그대로)
        $('#juncLabel').classList.toggle('jx-nf', !!(rs && rs[3] === 'nf')); sg2.classList.toggle('jx-nf', !!(os && os[3] === 'nf'));
        if (rb) { $('#juncLabel').style.cssText = jxBoardStyle(rb) + bdnVars(rbN); if (rs) { $('#juncLabel').innerHTML = signOf(rs); $('#juncLabel').classList.add('jx-keep'); } } else $('#juncLabel').innerHTML = '';
        if (ob) { sg2.style.cssText = jxBoardStyle(ob) + bdnVars(obN); if (os) { sg2.innerHTML = signOf(os); sg2.classList.add('jx-keep'); } } else sg2.innerHTML = '';
      }
      if (!jxs) $('#juncLabel2').style.cssText = '';
      $('#juncLabel').dataset.names = j.label;
      $('#juncLabel').setAttribute('aria-label', j.label ? j.label + ' 방면' : '');
      $('#juncPlace').textContent = j.place;
      el.classList.toggle('nv', useNv);
      el.classList.toggle('plan', usePlan);
      el.classList.toggle('jx', !!jxs);
      el.classList.toggle('jx2', !!jxs && !!JX2_LANES[jxs]);
      el.classList.toggle('jx-m', !!jxs && jxMirror(j, g, jxs));
      el.dataset.fit = '';
      el.classList.toggle('left', !jxs && j.left);   // jx 는 좌우를 jx-m 으로만 (옛 그림의 뒤집기·표지 자리 규칙과 섞이지 않게)
      el.classList.toggle('main', !jxs && j.kind === 'main');
      el.classList.toggle('hwy', (j.hwy || jxGreen || !!(jxSp && jxSp.green)) && !(jxSp && jxSp.blue));   // v311: 일반도로 표지(탄천IC)는 네이버처럼 파랑 · v330 green: 도시고속도로(강변북로·서부간선)도 네이버는 초록 표지
      el.classList.toggle('brn', !!(jxSp && jxSp.brown));   // v364: 갈색 관광지 표지판 (네이버 종합운동장분기점 '← 잠실한강공원')
    }
    // 남은 거리는 위 길안내 패널에 크게 나오므로 그림에는 지점 이름만 (2026-11-14: 같은 거리를 또 보여 줄 필요 없음)
    el.hidden = false;
    syncDrawer();
    if (jxs) {
      // v298b (판교분기점 일산·구리 표지가 같은 글인데 한쪽만 ⑩⓪ 방패가 빠짐): 처음 잴 때 표지 칸 크기가 아직 다르면 맞춤이 굳었다 — 칸 크기도 열쇠에 넣는다
      const lb = $('#juncLabel'), fk = juncState.key + '|' + lb.clientWidth + 'x' + lb.clientHeight + '|' + el.clientWidth;
      if (el.dataset.fit !== fk && jxFit(lb) && jxFit($('#juncLabel2')) && ($('#juncLabel3').hidden || jxFit($('#juncLabel3')))) el.dataset.fit = fk;
    } else if (el.dataset.fit !== juncState.key && fitSigns(el, $('#juncLabel'), [$('#juncLabel2')])) {   // v227 표지 글자 다 보이게
      el.dataset.fit = juncState.key;
      if (el.classList.contains('plan')) planSignPlace(el);
    }
  }
  // ---------- v227 표지판 글자는 자르지 않는다 (2026-11-24 21:30 운전자 판교IC 그림 표지 '대.. 신갈분...' —
  //   '알아 보시게 나올 수 없다 내용이 길더라도 그거를 보여 주는 방법은 없으니까') ----------
  // 그림 안에 다 들어갈 때까지 차례로: ① 다른 갈래 표지(꾸밈)를 빼고 ② 우리 표지를 그림 폭까지 넓히고 ③ 글자를 줄이고(최소 약 11px)
  // ④ 노선 방패를 빼고 ⑤ 이름 안에서 줄을 바꾼다. 이름은 끝까지 다 보인다. 그림이 보이지 않으면(폭 0) 잴 수 없어 false (다음에 다시)
  const SIGN_K = [0.92, 0.84, 0.76];
  // v242 (부모 세션 검토: v240 의 위쪽 문형 띠 때문에 성남IC 고리가 그림 아래쪽에 작게 눌려 한눈에 안 읽혔다 — '글보다 그림'):
  // 비스듬한 갈림 그림은 그림 전체 높이를 길에 쓰고, 표지판은 네 모서리 중 길·칠·화살표가 없는 곳에 둔다. 우리 표지는 갈 쪽 위부터,
  // 다른 갈래 표지는 남은 모서리에서. 모서리마다 표지판 칸 안을 점으로 찍어 그림의 길(isPointInFill)에 닿는지 본다.
  // 다 닿으면 글자를 줄여 다시 보고, 그래도 닿으면 다른 갈래 표지는 빼고 우리 표지는 가장 덜 닿는 모서리에 둔다
  const PLAN_CORNERS = ['tl', 'tr', 'bl', 'br'];
  function planSignPlace(box) {
    const sv = box.querySelector('#juncSvg svg'), lab = $('#juncLabel'), oth = $('#juncLabel2');
    if (!sv || !lab || !lab.innerHTML) return true;
    if (!sv.getBoundingClientRect().height || !sv.getScreenCTM()) return false;
    const parts = [...sv.querySelectorAll('.plan-road,.plan-go,.plan-ar')], inv = sv.getScreenCTM().inverse();
    const hits = (el) => {
      const b = el.getBoundingClientRect();
      let n = 0;
      for (let i = 0; i <= 8; i++) for (let k = 0; k <= 4; k++) {
        const q = new DOMPoint(b.left - 3 + (b.width + 6) * i / 8, b.top - 3 + (b.height + 6) * k / 4).matrixTransform(inv);
        if (parts.some((p) => p.isPointInFill(q))) n++;
      }
      return n;
    };
    const put = (el, c) => { PLAN_CORNERS.forEach((x) => el.classList.remove('c-' + x)); el.classList.add('c-' + c); };
    const side = lab.classList.contains('sl') ? 'l' : 'r', other = side === 'l' ? 'r' : 'l';
    const order = ['t' + side, 't' + other, 'b' + side, 'b' + other];
    const place = (el, cands) => {
      let best = null;
      for (const c of cands) { put(el, c); const h = hits(el); if (!h) return c; if (!best || h < best.h) best = { c, h }; }
      return best ? -1 : null;
    };
    let mine = place(lab, order);
    for (const k of SIGN_K) { if (mine !== -1) break; lab.style.setProperty('--sgk', k); mine = place(lab, order); }
    if (mine === -1) {   // 어디든 조금은 닿는다: 가장 덜 닿는 모서리
      let best = null;
      for (const c of order) { put(lab, c); const h = hits(lab); if (!best || h < best.h) best = { c, h }; }
      put(lab, best.c); mine = best.c;
    }
    if (oth && oth.innerHTML) {
      const rest = order.filter((c) => c !== mine && c[1] !== mine[1]).concat(order.filter((c) => c !== mine && c[1] === mine[1]));
      const lb = lab.getBoundingClientRect();
      const clash = () => { const q = oth.getBoundingClientRect(); return !(q.right + 4 <= lb.left || lb.right + 4 <= q.left || q.bottom + 2 <= lb.top || lb.bottom + 2 <= q.top); };
      oth.classList.remove('sg-off');
      let ok = false;
      for (const c of rest) { put(oth, c); if (!clash() && hits(oth) <= 1) { ok = true; break; } }   // 다른 갈래 표지(꾸밈)는 가장자리 한 점까지
      if (!ok) oth.classList.add('sg-off');
    }
    return true;
  }
  function fitSigns(box, main, others) {
    const bw = box.getBoundingClientRect();
    if (!bw.width) return false;
    box.classList.remove('sg-wide');
    others.forEach((o) => o && o.classList.remove('sg-off'));
    if (!main || !main.innerHTML) return true;
    main.classList.remove('sg-noshield', 'sg-wrap');
    main.style.removeProperty('--sgk');
    const shown = (o) => !!o && !!o.innerHTML && !o.classList.contains('sg-off') && o.getClientRects().length > 0;
    const fits = () => {
      if (main.scrollWidth > main.clientWidth + 1) return false;
      if ([...main.querySelectorAll('b')].some((b) => b.scrollWidth > b.clientWidth + 1)) return false;
      const r = main.getBoundingClientRect();
      if (r.left < bw.left - 1 || r.right > bw.right + 1) return false;
      return !others.some((o) => {
        if (!shown(o)) return false;
        const q = o.getBoundingClientRect();
        return !(r.right + 4 <= q.left || q.right + 4 <= r.left || r.bottom <= q.top || q.bottom <= r.top);
      });
    };
    if (fits()) return true;
    others.forEach((o) => o && o.classList.add('sg-off'));
    if (fits()) return true;
    box.classList.add('sg-wide');
    if (fits()) return true;
    for (const k of SIGN_K) { main.style.setProperty('--sgk', k); if (fits()) return true; }
    main.classList.add('sg-noshield');
    if (fits()) return true;
    main.classList.add('sg-wrap');
    return true;
  }
  // ---------- v227 위에서 내려다본 갈림 그림 (2026-11-24 21:25 운전자 경충대로 북행 성남IC '왼쪽 진입' —
  //   '여기 도로가 이렇게 생겼는데 그림은 너무 이상하게 표기 해주는 거 같아': 2차로 일반도로가 고가 밑을 지나 고리 연결로로 들어가는 곳에
  //   하늘·4차로 고속도로·왼쪽으로 빠지는 파란 연결로 장면이 떴다) ----------
  // 원근 고속도로 장면(nvScene)은 고속도로·도시고속도로 위에서 부드럽게 갈라질 때만 쓴다(nvSceneFits). 일반도로에서 들어가거나
  // 길이 크게 휘면(고리 연결로 등) 경로 모양 그대로 위에서 내려다본 그림: 들어오는 길이 아래에서 위로, 우리 경로(파란 줄 + 화살촉)는
  // 실제 경로점대로(고리면 고리), 지금 길은 안내 지점에서 곧게 이어지는 회색 길. 차로 수는 모르니 그리지 않는다(지어내지 않는다)
  const PLAN = { W: 640, H: 240, PAD: 26, BACK: 90, AHEAD: 230 };
  function routeTurnSum(a, b) {   // 경로 a..b(m) 에서 방향이 바뀐 양의 합(°)
    let sum = 0, prev = null;
    for (let s = Math.max(0, a); s + 15 <= Math.min(nav.total, b); s += 15) {
      const br = routeBearingAt(s, s + 15);
      if (br == null) continue;
      if (prev != null) sum += angleDiff(prev, br);
      prev = br;
    }
    return sum;
  }
  function nvSceneFits(g) {
    if (!nav.cum || !nav.pts) return true;
    const last = nav.cum.length - 1, at = nav.cum[Math.min(g.i, last)];
    const curRoad = routeRoadAt(Math.max(g.i - 2, 0));
    const fast = onHighwayAt(Math.max(0, at - 30)) || isFastRoad(curRoad) || expwayNo(curRoad) > 0;
    return fast && routeTurnSum(at - 15, at + 250) <= 100;
  }
  // v238 (운전자 '네이버지도 좌회전 우회전 분기점 어떤 길로 빠지고 들어가는지 그림표기도 모두 참고해줘'): 위에서 곧장 내려다본 납작한
  //   선 그림을 네이버 3D 지도처럼 비스듬히(52°) 내려다본 그림으로 바꾼다. 길 모양은 지어내지 않고 경로점 그대로(고리면 고리), 들어오는
  //   방향이 위로. (눈높이 원근도 그려 봤지만, 옆으로 휘는 연결로가 얇은 띠로 눌려 읽히지 않았다)
  // v240 (부모 세션 검토: 고리 그림에서 '↖ 일산 판교' 표지판이 고리 위 화살표의 꺾임을 가렸다, '네이버처럼 차로·칠·문형 표지'):
  //   - 그림 위쪽 35% 는 문형 표지 틀(고속도로 장면 nvScene 과 같은 틀)과 표지판 자리, 길은 그 아래에만 그린다 — 표지판이 경로·화살표를
  //     덮지 않는다. 표지판은 고속도로 장면처럼 갈 쪽 위에, 지금 길이 다른 길로 이어지면 반대쪽에 그 길 표지
  //   - 고속도로 장면과 같은 그림 말: 풀밭 바탕, 아스팔트(먼 쪽이 옅게), 흰 가장자리선·점선 차선, 갈 길은 하늘색, 흰 화살표(검은 테두리)
  //   - 그 교차로 차로 자료(lanes.json, 정지선 접근로)가 있으면 차로 수대로 그리고 갈 차로를 회전점 55m 앞부터 하늘색으로 칠한다.
  //     없으면 차로 수를 지어내지 않고 가운데 점선 하나만 (길이라는 표시)
  const P3 = { PITCH: 52, PAD: 16, TOP: 74, BACK: 55, STRAIGHT: 100, ROAD: 54, LW: 13, RAMP: 38, PAINT: 26, ARW: 17, HEAD: 44 };
  function planScene(g) {
    const last = nav.cum.length - 1, at = nav.cum[Math.min(g.i, last)];
    const a0 = Math.max(0, at - P3.BACK);
    // 고리처럼 아직 휘는 중이면 휨이 끝날 때까지(최대 420m) 늘이고, 빠져나가는 방향이 보이게 곧은 끝 60m 를 더 그린다
    let a1 = at + PLAN.AHEAD;
    while (a1 < at + 420 && a1 < nav.total && routeTurnSum(a1 - 60, a1) > 25) a1 += 30;
    a1 = Math.min(nav.total, a1 + 60);
    const O = routePointAt(at);
    const inB = routeBearingAt(Math.max(0, at - 60), at) ?? routeBearingAt(a0, Math.min(nav.total, at + 5)) ?? 0;
    const kx = Math.cos(toRad(O.lat)) * 111320, ky = 110540, cs = Math.cos(toRad(inB)), sn = Math.sin(toRad(inB));
    // 땅 좌표 (안내 지점 기준): x 오른쪽, z 앞 (m)
    const gp = (p) => { const e = (p.lng - O.lng) * kx, n = (p.lat - O.lat) * ky; return [e * cs - n * sn, e * sn + n * cs]; };
    const R = [], S = [];
    for (let s = a0; s < a1; s += 4) { R.push(gp(routePointAt(s))); S.push(s); }
    R.push(gp(routePointAt(a1))); S.push(a1);
    const iO = Math.max(0, S.findIndex((s) => s >= at));
    // 지금 길: 안내 지점까지는 경로 그대로, 거기서 들어오던 방향으로 곧게 100m
    const bO = routeBearingAt(Math.max(0, at - 30), at);
    const dO = toRad(((bO == null ? inB : bO) - inB + 540) % 360 - 180);
    const approach = R.slice(0, iO + 1), road = approach.slice();
    for (let t = 8; t <= P3.STRAIGHT; t += 8) road.push([Math.sin(dO) * t, Math.cos(dO) * t]);
    // 갈라지는 곳: 지금 길에서 5m 넘게 비켜나는 첫 점. 칠하기는 그 16m 앞부터
    const offRoad = (q) => Math.abs(q[0] * Math.cos(dO) - q[1] * Math.sin(dO));
    let iS = R.findIndex((q, i) => i > iO && offRoad(q) > 5);
    if (iS < 0) iS = Math.min(R.length - 1, iO + 3);
    const iP = Math.max(0, iS - 4);
    // 흰 화살표: 안내 지점 40m 앞에서 갈림을 지나 갈 길로 (돈 만큼 길게, 안내 지점 90~220m 뒤까지)
    const turn = Math.round(routeTurnSum(at - 15, at + 250));
    const sEnd = Math.min(S[S.length - 1] - 4, at + Math.max(90, Math.min(220, 70 + turn * 0.6)));
    // 차로 자료 (있으면)
    const side = kindSide(turnKind0(g));
    const ln = side ? laneGuideM(g, side === 'r' ? 'R' : 'L') : null;
    const N = ln ? ln.lanes.length : 0;
    const roadPx = N ? Math.max(P3.ROAD, N * P3.LW + 4) : P3.ROAD;
    // 비스듬히 내려다보는 눈: 그림 가운데를 향해 PITCH° 아래로. 먼저 크기 1 로 투영해 문형 틀 아래 칸에 맞춘다
    const all = R.concat(road);
    const xs = all.map((q) => q[0]), zs = all.map((q) => q[1]);
    const Cx = (Math.min(...xs) + Math.max(...xs)) / 2, Cz = (Math.min(...zs) + Math.max(...zs)) / 2;
    const ext = Math.max(60, Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs));
    const th = toRad(P3.PITCH), B = ext * 1.15, h = B * Math.tan(th);
    const pr = (x, z) => { const D = (z - Cz + B) * Math.cos(th) + h * Math.sin(th); return [(x - Cx) / D, -((z - Cz + B) * Math.sin(th) - h * Math.cos(th)) / D]; };
    const pp = all.map((q) => pr(q[0], q[1]));
    const px0 = Math.min(...pp.map((q) => q[0])), px1 = Math.max(...pp.map((q) => q[0]));
    const py0 = Math.min(...pp.map((q) => q[1])), py1 = Math.max(...pp.map((q) => q[1]));
    const W = PLAN.W, H = PLAN.H, y0 = 10, y1 = H - 10;   // v242: 그림 전체 높이 (표지판은 길이 없는 모서리에 — planSignPlace)
    const k = Math.min((W - 2 * P3.PAD) / Math.max(1e-6, px1 - px0), (y1 - y0) / Math.max(1e-6, py1 - py0));
    const P = (x, z) => { const q = pr(x, z); return [W / 2 + (q[0] - (px0 + px1) / 2) * k, (y0 + y1) / 2 + (q[1] - (py0 + py1) / 2) * k]; };
    // 그림 px 폭 → 땅 m 폭 (안내 지점 자리에서 잰 1m 의 px). 먼 쪽은 원근으로 가늘어진다
    const ppm = Math.max(0.05, Math.hypot(P(1, 0)[0] - P(0, 0)[0], P(1, 0)[1] - P(0, 0)[1]));
    const m = (px) => px / ppm;
    const f1 = (q) => q[0].toFixed(1) + ' ' + q[1].toFixed(1);
    const rib = (c, w, off) => {
      if (c.length < 2) return '';
      const A = [], Bq = [], o = off || 0;
      for (let i = 0; i < c.length; i++) {
        const p = c[Math.max(0, i - 1)], q = c[Math.min(c.length - 1, i + 1)];
        let dx = q[0] - p[0], dz = q[1] - p[1];
        const n = Math.hypot(dx, dz) || 1; dx /= n; dz /= n;
        const hw = (typeof w === 'function' ? w(i, c.length) : w) / 2;
        A.push(P(c[i][0] + dz * (o - hw), c[i][1] - dx * (o - hw)));
        Bq.push(P(c[i][0] + dz * (o + hw), c[i][1] - dx * (o + hw)));
      }
      return 'M' + A.map(f1).join('L') + 'L' + Bq.reverse().map(f1).join('L') + 'Z';
    };
    const dashes = (c, off, wpx) => {   // 중심선에서 off(m) 옆 점선: 6m 칠하고 6m 비움
      let d = '', L = 0;
      const seg = [0];
      for (let i = 1; i < c.length; i++) seg.push(L += Math.hypot(c[i][0] - c[i - 1][0], c[i][1] - c[i - 1][1]));
      for (let s = 2; s < L - 2; s += 12) d += rib(jvSlice(c, s, Math.min(L, s + 6)), m(wpx), off);
      return d;
    };
    const ramp = R.slice(Math.max(0, iS - 2));
    const asph = rib(road, m(roadPx)) + rib(ramp, m(P3.RAMP));
    let lines = rib(road, m(1.6), -m(roadPx) / 2 + m(2)) + rib(road, m(1.6), m(roadPx) / 2 - m(2)) +
      rib(R.slice(iS), m(1.6), -m(P3.RAMP) / 2 + m(2)) + rib(R.slice(iS), m(1.6), m(P3.RAMP) / 2 - m(2));
    let fill = rib(R.slice(iP), m(P3.PAINT));
    if (N) {
      // 차로 자료: 접근로를 차로 수대로 나누고(점선), 갈 차로를 회전점 55m 앞부터 칠한다
      const lane = (i) => m((i - (N - 1) / 2) * P3.LW);
      for (let i = 1; i < N; i++) lines += dashes(approach, m((i - N / 2) * P3.LW), 1.4);
      const tail = approach.filter((q, i) => S[i] >= at - 55);
      for (const i of ln.ok) fill += rib(tail, m(P3.LW - 2.5), lane(i));
    } else {
      lines += dashes(approach, 0, 1.4);
    }
    const aC = R.filter((q, i) => S[i] >= at - 40 && S[i] <= sEnd);
    let arrow = '';
    if (aC.length >= 3) {
      let L = 0;
      for (let i = 1; i < aC.length; i++) L += Math.hypot(aC[i][0] - aC[i - 1][0], aC[i][1] - aC[i - 1][1]);
      const head = Math.min(m(P3.HEAD) * 0.95, L * 0.35);
      arrow = rib(jvSlice(aC, 0, L - head + 1), m(P3.ARW)) + rib(jvSlice(aC, L - head, L), (i, n) => m(P3.HEAD) * (1 - i / Math.max(1, n - 1)) + 0.05);
    }
    const id = 'p4' + (++jvN);
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" class="nv plan plan3" data-turn="' + turn + '" data-lanes="' + N + '" data-go="' +
      (ln ? ln.ok.map((i) => i + 1).join(',') : '') + '" aria-hidden="true"><defs>' +
      '<linearGradient id="' + id + 'g" x1="0" y1="0" x2="0" y2="1"><stop class="nv-g1" offset="0"/><stop class="nv-g2" offset="1"/></linearGradient>' +
      '<linearGradient id="' + id + 'a" gradientUnits="userSpaceOnUse" x1="0" y1="' + y0 + '" x2="0" y2="' + H + '"><stop class="nv-a1" offset="0"/><stop class="nv-a2" offset="1"/></linearGradient></defs>' +
      '<rect class="plan-bg" width="' + W + '" height="' + H + '" fill="url(#' + id + 'g)"/>' +
      '<path class="plan-road nv-asph" fill="url(#' + id + 'a)" d="' + asph + '"/>' +
      '<path class="plan-go nv-go" d="' + fill + '"/>' +
      '<path class="nv-ln" d="' + lines + '"/>' +
      '<path class="plan-ar" d="' + arrow + '"/></svg>';
  }
  const tollState = { g: null, numsKey: '', nums: [], code: '', items: 0 };
  // 하이패스 차로 번호 (2026-11-14 요청: '몇 번으로 가야 하이패스'). 한국도로공사 '영업소별 하이패스차로 운영현황'(data.go.kr 15043760,
  // 전국 영업소·방향별 1~25번 차로 종류)을 data/hipass.json 에 담아 둔다 (tools/build_hipass.py). 키·서버 없이 바로 찾는다.
  // (한국도로공사 실시간 API '영업소 하이패스 차로 개폐 현황'은 자율주행 시범 구간 3곳뿐이라 쓰지 않는다)
  const hipass = { loaded: false, o: {}, date: '' };
  const SEOUL = { lat: 37.5665, lng: 126.978 };
  function setHipassData(j) {
    hipass.o = (j && j.o) || {}; hipass.date = (j && j.date) || ''; hipass.loaded = !!(j && j.o);
    tollState.numsKey = '';
  }
  async function loadHipass() {
    try {
      const r = await fetch('data/hipass.json?v=' + APP_VERSION);
      if (r.ok) setHipassData(await r.json());
    } catch (e) { /* 차로 자료가 없으면 번호 없이 */ }
  }
  // 톨게이트 이름 → 영업소 이름: 공백, 끝의 괄호('하남톨게이트(서울방향)'·'(개방식)', v98 부터 tollParts 가 이름에 괄호를 남긴다), '톨게이트' 등을 뗀다
  const hipassKey = (s) => String(s || '').replace(/\s+/g, '').replace(/(\([^()]*\))+$/, '').replace(/(톨게이트|영업소|요금소|TG)$/i, '');
  // 톨게이트 안내 → [영업소 이름, 자료]. 본선 영업소는 자료 이름에 '(본)'이 붙기도 한다 (네이버 '남양주톨게이트' → '남양주(본)')
  // v142 (2026-11-16 운전자 '가는 방향이 있어 확실히 있는 거야?' — 확실할 때만): 같은 이름으로 폐쇄식(입구·출구)과 개방식(상행·하행)
  // 영업소가 따로 있는 곳(전국 자료에서 서영암·대동·가락 3곳)은 네이버 안내가 어느 쪽인지 알 수 없어 차로 자료가 없는 것으로 본다
  // (전에는 둘이 한 이름에 섞여 개방식 줄을 썼다). 카드·'하이패스 차로 이용'은 그대로, 차로 칸만 안 보인다
  const hipassMixed = (o) => !!o && !!(o.i || o.x) && !!(o.u || o.d);
  function hipassOffice(g) {
    const k = hipassKey(tollParts(g).name);
    const [name, o] = hipass.o[k] ? [k, hipass.o[k]] : hipass.o[k + '(본)'] ? [k + '(본)', hipass.o[k + '(본)']] : [k, null];
    return [name, hipassMixed(o) ? null : o];
  }
  // 톨게이트 앞뒤 400m 로 잰 진행 방향이 지점 to 쪽이면 'u', 반대면 'd', 애매하면 '' (진입로 굽이에 흔들리지 않게).
  // 실제 경로: 하남IC→중부 상행 6°, 하남IC 출구(하행) 140°, 판교IC→경부 상행 20°
  function tollHeading(g) {
    if (!nav.pts) return null;
    const last = nav.pts.length - 1, i = Math.min(g.i, last), s0 = nav.cum[i];
    let a = i, b = i;
    while (a > 0 && s0 - nav.cum[a] < 400) a--;
    while (b < last && nav.cum[b] - s0 < 400) b++;
    return a === b ? null : bearing(nav.pts[a], nav.pts[b]);
  }
  function towardDir(g, to) {
    const h = tollHeading(g);
    if (h === null) return '';
    const diff = angleDiff(h, bearing(nav.pts[Math.min(g.i, nav.pts.length - 1)], to));
    return diff <= 50 ? 'u' : diff >= 130 ? 'd' : '';
  }
  // 본선 영업소(고속도로 본선을 가로막는 큰 폐쇄식 톨게이트): 지나가는 방향만으로 입구·출구가 정해진다 — 이 도시 쪽으로 가면 폐쇄식
  // 구간을 나가는 출구, 반대면 들어가는 입구. 진입 안내·앞선 톨게이트로 고르는 규칙보다 먼저 (v134, 2026-11-16 서울TG 제보: 경부 북행인데
  // 하이패스 4개만 — 경로가 경부 위에서 시작하거나 바로 앞 IC 진입 안내 때문에 입구로 보거나 방향을 몰라 입구·출구 공통인 1~4번만 나왔고,
  // 출구 14~16번 하이패스가 빠졌다). 군자·장유·서대구는 어느 쪽이 출구인지 확실하지 않아 넣지 않았다 (모르면 양쪽 공통 차로만)
  const MAIN_TG = { 서울: SEOUL, 동서울: SEOUL, 서서울: SEOUL, '남양주(본)': SEOUL, 부산: { lat: 35.1796, lng: 129.0756 } };
  // 폐쇄식 영업소: 고속도로에 들어가는 톨게이트(앞 4km 안에 고속도로 진입 안내)면 입구 차로, 나오는 곳(앞 3km 안에 출구 안내)이면 출구 차로
  function tollSide(g) {
    const [name] = hipassOffice(g);
    if (MAIN_TG[name]) {
      const d = towardDir(g, MAIN_TG[name]);
      if (d) return d === 'u' ? '출구' : '입구';
    }
    const closed = (x) => { const o = hipassOffice(x)[1]; return !!o && !o.t; };
    const last = nav.cum.length - 1, sg = nav.cum[Math.min(g.i, last)];
    let side = '';
    for (const x of nav.guides || []) {
      const s = nav.cum[Math.min(x.i, last)];
      if (s >= sg) break;
      if (sg - s <= 4000 && HW_IN.has(x.t)) side = '입구';
      if (sg - s <= 3000 && HW_OUT.has(x.t)) side = '출구';
      // 진입 안내 뒤 다른 폐쇄식 톨게이트를 먼저 지나면 그곳이 들어간 입구 — 이번은 나가는 쪽 (수원신갈IC 로 들어와 서울TG 등)
      if (side === '입구' && x.t === 121 && closed(x)) side = '출구';
    }
    if (side) return side;
    // 안내로 모르면: 같은 경로에 앞서 지난 폐쇄식 톨게이트가 있으면 이번이 출구, 뒤에 또 있으면 이번이 입구
    let before = false, after = false;
    for (const x of nav.guides || []) {
      if (x === g || x.t !== 121 || !closed(x)) continue;
      if (x.i < g.i) before = true; else after = true;
    }
    return before ? '출구' : after ? '입구' : '';
  }
  // 수도권제1순환고속도로(옛 외곽순환) 위 개방식 영업소: 거리표가 판교에서 시계 방향으로 늘어나므로 반시계 방향(서울을 왼쪽에 두고
  // 도는 쪽)이 상행 (v135, 2026-11-16 제보 '성남 하이패스가 1·2·3차로만 있는 게 아니다': 판교→하남 쪽 성남TG 를 네이버는
  // 1 2 3 – 8 9 – 11 – 로 보여 주고, 이는 자료의 상행 줄과 같다). 그 전에는 방향 규칙이 없어 상행·하행 공통인 1~3번만 나왔다
  // 본선 영업소만 (토평은 IC 진입로 톨게이트라 진행 방향이 순환선 방향과 맞지 않아 뺀다)
  const RING_TG = new Set(['성남', '청계', '시흥', '김포', '구리남양주']);
  function ringDir(g) {
    const h = tollHeading(g);
    if (h === null) return '';
    const p = nav.pts[Math.min(g.i, nav.pts.length - 1)];
    // 서울에서 본 톨게이트 쪽 방향에서 90° 왼쪽으로 돌린 것이 반시계 방향 (예: 서울 동쪽이면 북쪽). 순환선은 원이 아니어서
    // 길 방향이 이 접선과 50° 넘게 벌어지기도 한다 (성남TG 북행 52°, 남행 128°). v142: 확실할 때만 — 65° 안이면 반시계, 115° 넘으면
    // 시계, 그 사이는 방향 모름(양쪽 공통 하이패스 차로만). 전에는 80°/100° 로 갈랐다
    const diff = angleDiff(h, (bearing(SEOUL, p) + 270) % 360);
    return diff <= 65 ? 'u' : diff >= 115 ? 'd' : '';
  }
  // 개방식 영업소(상행·하행)에서 우리 방향: 수도권 방사형 노선(s:1)이면 서울 쪽으로 가면 상행, 제1순환선이면 반시계가 상행. 애매하면 ''.
  const tollDir = (g, o, name) => (o.s ? towardDir(g, SEOUL) : RING_TG.has(name) ? ringDir(g) : '');
  // 차로 한 글자씩 (tools/build_hipass.py): H 하이패스 · M 다차로하이패스 · B 하이패스+유인 · h 화물차-하이패스 → 하이패스(파란 칸),
  // T 유인 · P 정산기 · b/t 화물차 유인 차로 → 회색 칸, x 미운영(토목차로)·- 빈 칸 → 흐린 칸.
  // v135: 화물차-하이패스(h)도 파랗게 — 네이버 지도가 하이패스로 보여 준다 (성남TG 상행 11번)
  const LANE_KIND = { H: 'hp', M: 'hp', B: 'hp', h: 'hp', T: 'op', P: 'op', b: 'op', t: 'op', x: 'off', '-': 'off' };
  const laneNums = (code) => [...String(code || '')].map((c, k) => (LANE_KIND[c] === 'hp' ? k + 1 : 0)).filter(Boolean);
  // 우리 방향의 차로 줄(code)을 고른다. 방향을 모르면: 두 방향 차로가 같으면 그 줄, 다르면 줄 없이 양쪽 다 하이패스인 번호만 (틀리지 않게)
  function hipassLayout(g) {
    const [name, o] = hipassOffice(g);
    if (!o) return { code: '', nums: [] };
    let a, b, mine = '';
    if (o.t) { const d = tollDir(g, o, name); mine = d ? o[d] : ''; a = o.u; b = o.d; } else {
      const side = tollSide(g);
      mine = side === '입구' ? o.i : side === '출구' ? o.x : '';
      a = o.i; b = o.x;
    }
    if (!mine && a && a === b) mine = a;
    if (mine) return { code: mine, nums: laneNums(mine) };
    const nb = laneNums(b);
    return { code: '', nums: laneNums(a).filter((n) => nb.indexOf(n) >= 0) };
  }
  const hipassNums = (g) => hipassLayout(g).nums;
  // 하이패스 칸 아래 차로 줄: 하이패스 차로는 번호를 단 파란 칸, 그 사이 하이패스가 아닌 차로(유인·정산기·화물차 유인·미운영)는
  // 몇 개든 '–' 회색 칸 하나로 (v135, 네이버 지도처럼: 성남TG 1 2 3 – 8 9 – 11 –, 서울TG 출구 1 2 3 4 – 14 15 16 –).
  // 그 전(2026-11-14~v134)에는 모든 차로를 번호 칸으로 늘어놓고 미운영 3개 넘게·긴 회색 무리만 '⋯'로 접어, 큰 영업소에서 칸이 좁고 많았다
  function laneStripHtml(code, max) {   // max: 예전 접기 기준 (쓰지 않음). 칸 배치는 fitTollLanes
    const out = [];
    let run = false;
    [...String(code || '')].forEach((c, k) => {
      if (LANE_KIND[c] === 'hp') { out.push('<b class="ln hp">' + (k + 1) + '</b>'); run = false; } else if (!run) { out.push('<b class="ln dash">–</b>'); run = true; }
    });
    return { html: out.join(''), count: out.length };
  }
  function renderTollLanes(g) {
    const el = $('#tollLanes');
    const beside = g === nav.next;   // 톨게이트가 다음 안내면 차로 줄이 배지 옆 한 줄 (좁다)
    const key = g.i + ':' + g.s + ':' + hipass.date + ':' + Math.round(nav.total || 0) + ':' + (nav.pts && nav.pts.length ? nav.pts[0].lat + ',' + nav.pts[0].lng : '') + ':' + beside;
    if (tollState.numsKey !== key) {
      tollState.numsKey = key;
      const lay = hipassLayout(g);
      tollState.nums = lay.nums; tollState.code = lay.code;
      el.dataset.hp = lay.nums.join(',');
      el.dataset.n = lay.code ? String(lay.code.length) : '0';
      if (lay.code) {
        const st = laneStripHtml(lay.code, beside ? 7 : 10);
        el.innerHTML = st.html;
        tollState.items = st.count;
        el.classList.remove('compact');
        el.setAttribute('aria-label', '하이패스 ' + lay.nums.join(', ') + '번 차로 (전체 ' + lay.code.length + '차로)');
      } else {
        el.innerHTML = lay.nums.map((n) => '<b class="ln hp">' + n + '</b>').join('');
        tollState.items = 0;
        el.classList.add('compact');
        el.setAttribute('aria-label', '하이패스 ' + lay.nums.join(', ') + '번 차로');
      }
    }
    const show = tollState.nums.length > 0;
    el.hidden = !show;
    $('#tollCard').classList.toggle('has-lanes', show);
    if (show) fitTollLanes(el, beside);
  }
  // v142 (2026-11-16 20:30 성남TG 1.6km 앞 남행: 배지 옆 한 줄 '1 2 3 – 6 7 – 9'에서 9가 카드 밖으로 반쯤 잘리고 뒤 '–'는 안 보임.
  // 운전자 '이게 많으면 그냥 가운데 밑에다가 보여줘 … 꼭 숫자를'): 칸이 배지 옆에 넉넉히(칸 26px) 안 들어가면 배지는 가운데 위,
  // 칸은 그 아래 줄 가운데로. 아래 줄에서 칸이 22px 밑으로 작아져야 하면 줄을 나눠(줄마다 거의 같은 수) 가운데로 — 글자를 줄이지 않는다.
  // 하이패스가 아닌 차로 '–' 칸은 그대로 둔다 (네이버와 같고, 몇 번 차로인지 세는 데 필요). 방향을 몰라 번호만 보일 때(시흥·김포 6개)도 같게
  const TOLL_FIT = { gap: 3, min: 22, side: 26, name: 90 };
  function fitTollLanes(el, beside) {
    const card = $('#tollCard'), cs = getComputedStyle(card);
    const W = card.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    if (!(W > 0)) return;   // 안 보이는 중 (다음 그리기에서)
    const cells = el.querySelectorAll('.ln'), n = cells.length, compact = el.classList.contains('compact');
    const cg = parseFloat(cs.columnGap) || 0, badge = card.querySelector('.toll-badge').getBoundingClientRect().width;
    const dist = $('#tollDist'), distW = dist.hidden ? 0 : dist.getBoundingClientRect().width + cg;
    // 차로 줄(code)은 톨게이트가 다음 안내일 때만 배지 옆, 아니면 원래 따로 한 줄. 번호만이면 이름 옆
    let under = !beside && !compact;
    if (!under) {
      const need = compact ? [...cells].reduce((s, c) => s + Math.max(26, 12 + 10 * c.textContent.length), 0) + 4 * (n - 1)
        : n * TOLL_FIT.side + TOLL_FIT.gap * (n - 1);
      under = need > W - badge - cg - (beside ? 2 : TOLL_FIT.name + cg + distW);
    }
    card.classList.toggle('lanes-under', under && (beside || compact));
    let per = n;
    if (under) {
      const cell = compact ? 34 : TOLL_FIT.min, g = compact ? 4 : TOLL_FIT.gap;
      const fit = Math.max(1, Math.floor((W + g) / (cell + g)));
      per = Math.ceil(n / Math.ceil(n / fit));
    }
    const rows = Math.ceil(n / per);
    if (el.dataset.per !== String(per) || el.querySelectorAll('.ln-br').length !== rows - 1) {
      el.querySelectorAll('.ln-br').forEach((b) => b.remove());
      for (let k = per; k < n; k += per) { const br = document.createElement('i'); br.className = 'ln-br'; cells[k].before(br); }
      el.dataset.per = String(per);
    }
    el.dataset.rows = String(rows);
  }
  function renderToll() {
    const el = $('#tollCard');
    let g = null, ahead = 0;
    if (nav.active && nav.guides && nav.cum) {
      for (const x of nav.guides) {
        if (x.t !== 121) continue;
        const a = nav.cum[Math.min(x.i, nav.cum.length - 1)] - nav.along;
        if (a < -30) continue;  // 이미 지나감
        if (a <= 2000) { g = x; ahead = Math.max(0, a); }
        break;
      }
    }
    tollState.g = g;
    if (!g) {
      // 서랍에 하이패스만 있으면 접히는 동안은 그대로 두었다가 숨긴다
      if (!el.hidden && drawerAnimated() && !drawerKeeps('#tollCard')) startDrawerClose();
      else if (!drawer.closing) el.hidden = true;
      syncDrawer();
      return;
    }
    cancelDrawerClose();
    el.hidden = false;
    const p = tollParts(g);
    $('#tollName').textContent = p.name;
    $('#tollDist').textContent = fmtDist(ahead);
    el._d = ahead;
    // 이 톨게이트가 길안내 패널의 다음 안내면 거리가 패널에 크게 나오므로 여기서는 뺀다 (2026-11-14: 같은 미터기는 안 보여도 됨).
    // 그다음 칸('TG 300m')에 나올 때도 뺀다 (2026-11-14 실제 앱 흉내 주행 화면에 사용자가 '700m'에 X 표시: 패널의 'TG 300m'와 겹쳐 헷갈림.
    // 거리를 빼면 이름 '하남톨게이트'도 잘리지 않는다)
    $('#tollDist').hidden = g === nav.next || (!!nav.next && nav.guides[nav.gi + 1] === g);
    // 패널에 이름·통행료가 이미 크게 나오면 여기서는 이름 줄도 빼고 차로 번호를 넓게
    el.classList.toggle('is-next', g === nav.next);
    renderTollLanes(g);
    $('#tollFare').textContent = fareText(p.fare); // '800원'만 (한 줄 카드라 짧게). 하이패스 안내 문구는 둘째 줄에 고정
    syncDrawer();
  }
  // ---------- 차로 안내 (시험판, 2026-11-15 요청 '좌회전·우회전은 몇 번 차로'): 국토지리정보원 정밀도로지도(차로 단위 지도)에서
  // 교차로 진입부마다 차로별 갈 수 있는 방향(정지선 앞 노면 화살표, 없으면 교차로 안 차로 연결선)을 뽑아 data/lanes.json 에 담는다
  // (tools/build_lanes.py). 정밀도로지도를 받은 곳만 (처음: 서울 강동구 도로 20구간 · 국도 6호선). 네이버 경로의 회전(좌·우·유턴) 지점
  // 바로 앞(정지선이 회전 지점 8m 뒤~70m 앞, 옆으로 22m 안, 방향 35° 안)의 진입부를 찾아, 회전 500m 앞부터 안내 줄 밑에 차로 칸을 그리고
  // 그 방향으로 갈 수 있는 차로를 파랗게. 그 방향 차로가 없는 진입부(따로 갈라지는 우회전 전용 차로 등)는 아무것도 안 보인다
  const lanesData = { loaded: false, n: 0, lat: null, lng: null, h: null, pat: null, pats: [], grid: new Map(), date: '', areas: [] };
  const laneState = { key: '', hit: null, rowHit: null };
  const LANE_SHOW = 500;
  const LANE_MOVE = { l: 'L', sharp_l: 'L', r: 'R', sharp_r: 'R', u: 'U' };
  function setLaneData(j) {
    lanesData.loaded = false; lanesData.grid = new Map(); laneState.key = ''; nav.laneCache = null; nav.laneStraight = null;
    if (!j || !Array.isArray(j.d) || !Array.isArray(j.pats)) return;
    const n = j.count, sc = j.scale || 1e5, d = j.d;
    const lat = new Float64Array(n), lng = new Float64Array(n), h = new Int16Array(n), pat = new Int32Array(n);
    let a = 0, b = 0;
    for (let k = 0; k < n; k++) {
      a += d[4 * k]; b += d[4 * k + 1];
      lat[k] = a / sc; lng[k] = b / sc; h[k] = d[4 * k + 2]; pat[k] = d[4 * k + 3];
      const key = Math.floor(lat[k] * 100) + ':' + Math.floor(lng[k] * 100);
      let cell = lanesData.grid.get(key);
      if (!cell) lanesData.grid.set(key, cell = []);
      cell.push(k);
    }
    Object.assign(lanesData, { n, lat, lng, h, pat, pats: j.pats.map((p) => String(p).split('|')), date: j.date || '', areas: j.areas || [], loaded: true });
  }
  async function loadLanes() {
    try {
      const r = await fetch('data/lanes.json?v=' + APP_VERSION);
      if (r.ok) setLaneData(await r.json());
    } catch (e) { /* 차로 자료가 없으면 차로 칸 없이 */ }
  }
  // ---------- 고속도로 분기점·나들목 앞 차로 (v153, 2026-11-16 사용자 '차선표기' — 경부 신갈분기점에서 네이버처럼
  // [버스][↑][↑][↑][↱][↱][↱]) ----------
  // data/forks.json (tools/build_forks.py, 국토지리정보원 정밀도로지도 고속국도): 분기 앞 차로 단면마다 차로 글자(S 본선·R/L 출구·
  // 끝 B 버스전용)와 차로마다 하류 2km 에서 닿는 갈래 끝점. 길안내 경로가 실제로 지나는 갈래(끝점이 경로 30m 안)로 가는 차로를
  // 파랗게 칠한다 — 출구가 둘 이상이어도 '오른쪽' 글자로 고르지 않는다. 버스전용차로는 갈 차로에서 뺀다(그 갈래가 버스 칸뿐이면 둔다).
  // 경로 위 다음 단면이 1km 안이면 서랍 차로 칸에 (지나가면 다음 단면으로 바뀐다). 자료가 있는 곳: 경부고속도로
  const forksData = { loaded: false, rows: [], ends: [], grid: new Map(), areas: [] };
  const FORK_SHOW = 1000, FORK_SIDE = 18, FORK_END = 30, FORK_AHEAD = 2600;
  function setForkData(j) {
    forksData.loaded = false; forksData.grid = new Map(); forksData.rows = []; nav.forkList = null; laneState.key = '';
    if (!j || !Array.isArray(j.rows) || !Array.isArray(j.ends)) return;
    forksData.rows = j.rows.map((r) => ({ lat: +r[0], lng: +r[1], h: +r[2], lanes: String(r[3]).split('|'), cl: r[4] || [] }));
    forksData.ends = j.ends;
    forksData.rows.forEach((r, k) => {
      const key = Math.floor(r.lat * 100) + ':' + Math.floor(r.lng * 100);
      let c = forksData.grid.get(key);
      if (!c) forksData.grid.set(key, c = []);
      c.push(k);
    });
    forksData.areas = j.areas || [];
    forksData.loaded = true;
  }

  // ---------- v204 시간제 스쿨존 (2026-11-24 운전자 '이것도 중요하긴 해' — 네이버는 '표지판 확인'(시간제) 뒤 밤에는 50 으로 띄운다) ----------
  // data/school_times.json rows: [위도, 경도, 접근 방향|null, 반경 m, [[시작 HHMM, 끝 HHMM, 제한], …], 그 밖 제한, 요일, 이름]
  //   예) [37.4704, 126.9197, null, 300, [[800, 2000, 30]], 50, '0-6', '○○초'] — 08~20시 30, 그 밖 50. 끝이 시작보다 작으면 밤을 넘는 시간대.
  //   요일 '0-6' 매일 · '1-5' 월~금(일 0) · '1,3,5'. 요일이 아니면 그 밖 제한. 공휴일은 모른다(평일로 봄 = 낮 30, 안전 쪽)
  // 반경 안의 어린이보호구역 카메라(방향이 있으면 ±45°)는 원래 제한(limBase)을 두고 c[2] 를 지금 시각의 제한으로 바꾼다 —
  // 경고 카드·속도 칸·음성·과속 판정이 모두 c[2] 를 보므로 같은 값을 쓴다. 1분마다 다시 본다. 자료가 없으면 아무것도 바꾸지 않는다
  const schoolTimes = { loaded: false, rows: [], min: -1, touched: [] };
  function setSchoolTimes(j) {
    const ok = (r) => Array.isArray(r) && r.length >= 6 && Number.isFinite(+r[0]) && Number.isFinite(+r[1]) && +r[3] > 0 && +r[3] <= 2000 && Array.isArray(r[4]) &&
      r[4].every((w) => Array.isArray(w) && w.length >= 3 && +w[0] >= 0 && +w[0] <= 2400 && +w[1] >= 0 && +w[1] <= 2400 && +w[2] >= 10 && +w[2] <= 130) && +r[5] >= 10 && +r[5] <= 130;
    schoolTimes.rows = j && Array.isArray(j.rows) ? j.rows.filter(ok).map((r) => ({ lat: +r[0], lng: +r[1], h: r[2] == null ? null : +r[2], rad: +r[3],
      win: r[4].map((w) => [+w[0], +w[1], +w[2]]), other: +r[5], days: String(r[6] == null ? '0-6' : r[6]), name: String(r[7] || '') })) : [];
    schoolTimes.loaded = true;
    applySchoolTimes(true);
  }
  async function loadSchoolTimes() {
    try {
      const r = await fetch('data/school_times.json?v=' + APP_VERSION);
      if (r.ok) setSchoolTimes(await r.json());
    } catch (e) { /* 자료가 없으면 지금처럼 */ }
  }
  function dayIn(spec, wd) {
    return String(spec).split(',').some((p) => {
      const m = p.trim().match(/^(\d)(?:-(\d))?$/);
      if (!m) return false;
      const a = +m[1], b = m[2] == null ? a : +m[2];
      return a <= b ? wd >= a && wd <= b : wd >= a || wd <= b;
    });
  }
  function schoolLimitAt(row, d) {
    if (!dayIn(row.days, d.getDay())) return row.other;
    const hm = d.getHours() * 100 + d.getMinutes();
    for (const [a, b, lim] of row.win) {
      if (a <= b ? hm >= a && hm < b : hm >= a || hm < b) return lim;
    }
    return row.other;
  }
  function applySchoolTimes(force, now) {
    const d = now ? new Date(now) : new Date();
    if (!force && d.getMinutes() === schoolTimes.min) return;
    schoolTimes.min = d.getMinutes();
    // 지난번에 바꾼 카메라는 먼저 원래 값으로
    for (const c of schoolTimes.touched) { if (c.limBase != null) c[2] = c.limBase; delete c.timed; }
    schoolTimes.touched = [];
    if (!cams.loaded || !schoolTimes.rows.length) return;
    const base = cams.userBase != null ? cams.userBase : cams.rows.length;
    let changed = false;
    for (const row of schoolTimes.rows) {
      const lim = schoolLimitAt(row, d);
      for (const it of camsNear(row.lat, row.lng, row.rad)) {
        const c = it.c;
        if (it.i >= base || c[6] !== 2 || c[4]) continue;   // 어린이보호구역 단속 카메라만 (구간단속·신고 지점은 그대로)
        if (row.h != null && camHasDir(c) && angleDiff(c.eb, row.h) > 45) continue;
        if (c.limBase == null) c.limBase = c[2];
        if (c[2] !== lim) changed = true;
        c[2] = lim; c.timed = row.name || true;
        schoolTimes.touched.push(c);
      }
    }
    if (changed) { camState.markerAt = null; if (camState.target && camState.target.c.timed) renderCam(); }   // 지도 표지 숫자도 다시
  }
  async function loadForks() {
    try {
      const r = await fetch('data/forks.json?v=' + APP_VERSION);
      if (r.ok) setForkData(await r.json());
    } catch (e) { /* 분기 차로 자료가 없으면 칸 없이 */ }
  }
  // 경로 위 분기 단면들 (경로가 바뀔 때 한 번): [{ at, k, lanes, ok, M }] at 순서
  function ensureRouteForks() {
    if (nav.forkList) return nav.forkList;
    const out = [];
    if (!forksData.loaded || !nav.pts || nav.pts.length < 2) return out;
    const pts = nav.pts, cum = nav.cum, last = pts.length - 1;
    const best = new Map();
    for (let i = 0; i < last; i++) {
      const a = pts[i], b = pts[i + 1], len = cum[i + 1] - cum[i];
      if (len <= 0) continue;
      const brg = bearing(a, b);
      const cells = new Set();
      const steps = Math.max(1, Math.ceil(len / 400));
      for (let q = 0; q <= steps; q++) {
        const la = a.lat + (b.lat - a.lat) * q / steps, ln = a.lng + (b.lng - a.lng) * q / steps;
        for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) cells.add((Math.floor(la * 100) + y) + ':' + (Math.floor(ln * 100) + x));
      }
      for (const c of cells) for (const k of forksData.grid.get(c) || []) {
        const r = forksData.rows[k];
        if (angleDiff(r.h, brg) > 30) continue;
        const pr = projectSeg(r, a, b);
        if (pr.dist > FORK_SIDE || (pr.t <= 0 && i > 0) || (pr.t >= 1 && i < last - 1)) continue;
        const at = cum[i] + pr.t * len;
        const o = best.get(k);
        if (!o || pr.dist < o.side) best.set(k, { at, side: pr.dist });
      }
    }
    // 끝점이 경로(그 단면 뒤 FORK_AHEAD m 안) 30m 안인가
    const onRoute = (e, from) => {
      const p = { lat: e[0], lng: e[1] };
      for (let i = 0; i < last; i++) {
        if (cum[i + 1] < from || cum[i] > from + FORK_AHEAD) continue;
        if (projectSeg(p, pts[i], pts[i + 1]).dist <= FORK_END) return true;
      }
      return false;
    };
    for (const [k, o] of best) {
      const r = forksData.rows[k];
      const used = [...new Set(r.cl.flat())];
      const hitEnds = new Set(used.filter((e) => forksData.ends[e] && onRoute(forksData.ends[e], o.at)));
      if (!hitEnds.size) continue;                                  // 경로가 어느 갈래로도 안 감 (자료 밖으로 감)
      const all = r.lanes.map((m, i) => ((r.cl[i] || []).some((e) => hitEnds.has(e)) ? i : -1)).filter((i) => i >= 0);
      const car = all.filter((i) => !isBusLane(r.lanes[i]));
      const ok = car.length ? car : all;
      if (!ok.length || ok.length === r.lanes.length) continue;       // 다 갈 수 있으면 알려 줄 것이 없음
      // 본선 끝점: 'S' 만 있는 차로가 닿는 끝점. 경로가 그쪽이면 S, 아니면 그 갈래 차로의 출구 쪽 글자
      const sIdx = r.lanes.findIndex((m) => m.replace('B', '') === 'S');
      const mainE = sIdx >= 0 ? (r.cl[sIdx] || [])[0] : null;
      let M = 'S';
      if (mainE == null || !hitEnds.has(mainE)) {
        const lane = r.lanes[ok[0]].replace('B', '');
        M = lane.indexOf('R') >= 0 ? 'R' : lane.indexOf('L') >= 0 ? 'L' : 'S';
      }
      out.push({ at: o.at, k, lanes: r.lanes, ok, M });
    }
    out.sort((u, v) => u.at - v.at);
    nav.forkList = out;
    return out;
  }
  // 다음 길안내(분기점·나들목·직진 안내) 1km 앞부터, 그 안내 지점보다 앞의 다음 단면 (안내 없이 지나는 나들목 앞에서는 안 띄운다).
  // 경로가 지나는 갈래 끝점이 자료에 없으면(연결로가 다른 노선 자료에 있는 분기점: 경부 북행 판교분기점) 그 단면은 건너뛴다 — 틀린 칸보다 없는 편
  function forkLane() {
    const g = nav.next;
    if (!g || nav.dg == null || nav.dg > FORK_SHOW) return null;
    const sg = nav.cum[Math.min(g.i, nav.cum.length - 1)];
    const list = ensureRouteForks();
    for (const x of list) {
      const d = x.at - nav.along;
      if (d < -5) continue;
      return d <= FORK_SHOW && x.at <= sg + 50 ? Object.assign({ d, fork: true }, x) : null;
    }
    return null;
  }
  // ---------- 노면 색깔 유도선 (v162, 2026-11-19 운전자 '고속도로나 우회전 좌회전 빠질때 보통 녹색 분홍색 안내선 있는거 알지?') ----------
  // data/colorlines.json (tools/build_colorlines.py): 한국도로공사 노면색깔유도선 현황(2026-08, 색)과 재도색 현황(2024-06, 선 위 방면 글자)을
  // OSM 갈래 모양으로 확인한 고속도로 분기점·나들목만 들어 있다 (글자 좌우가 실제 갈래 좌우와 반대인 줄은 빠짐: 경부 하행 신갈분기점).
  // 줄마다 색 선이 갈라지기 시작하는 본선 점·진행 방향과 갈래들(색, 끝점 — 다른 갈래에서 60m 넘게 떨어진 첫 점).
  // 길안내 경로가 그 점을 같은 방향(30°)으로 25m 안에 지나고, 갈래 끝점 하나만 25m 안에 지나면 그 갈래 색을 1km 앞부터
  // 안내 카드 밑 줄에 '분홍색 유도선 따라가기'로 (끝점을 지나면 사라짐). 경로가 어느 갈래에도 안 가면(본선 그대로) 안 보인다 — 틀린 색보다 없는 편
  const clData = { loaded: false, rows: [], grid: new Map() };
  const CL_SHOW = 1000, CL_SIDE = 25, CL_END = 25, CL_AHEAD = 3000;
  // paint: 분기점 그림에서 갈 차로를 칠하는 색 (v197, 네이버 분기점 그림의 차로 색처럼 조금 옅게)
  const CL_COLORS = { p: { name: '분홍색', css: '#ff4fa3', paint: '#f68cc0' }, g: { name: '녹색', css: '#16a34a', paint: '#44c46e' }, lg: { name: '연한 녹색', css: '#7ed957', paint: '#94dc6c' } };
  function setColorLines(j) {
    clData.loaded = false; clData.grid = new Map(); clData.rows = []; nav.clList = null;
    if (!j || !Array.isArray(j.rows)) return;
    clData.rows = j.rows.map((r) => ({ lat: +r[0], lng: +r[1], h: +r[2], name: String(r[4] || ''),
      br: (r[3] || []).map((b) => ({ c: String(b[0]), lat: +b[1], lng: +b[2] })) }))
      .filter((r) => r.br.length && r.br.every((b) => CL_COLORS[b.c]));
    clData.rows.forEach((r, k) => {
      const key = Math.floor(r.lat * 100) + ':' + Math.floor(r.lng * 100);
      let c = clData.grid.get(key);
      if (!c) clData.grid.set(key, c = []);
      c.push(k);
    });
    clData.loaded = true;
  }
  async function loadColorLines() {
    try {
      const r = await fetch('data/colorlines.json?v=' + APP_VERSION);
      if (r.ok) setColorLines(await r.json());
    } catch (e) { /* 유도선 자료가 없으면 줄 없이 */ }
  }
  // ---------- v249 갈림점 갈래별 방면 (2026-11-25 운전자: 네이버 판교분기점 그림 '일산 안양 | 판교' — '여기는 일산 안양 이렇게 알려주잖아,
  //   이런 식으로 알려줘야 해, 차선이랑 바닥에 있는 것도 저렇게 다르게 나오고') ----------
  // 우리 경로 자료에는 우리가 가는 갈래의 방면만 있다. 가지 않는 갈래의 방면은 OpenStreetMap 연결로의 destination 태그
  // (tools/osm_junc_dest.py → data/junc_dest.json: 갈림점, 들어오는 방향, 갈래마다 80m 간 자리·방면·노선·이름). 네이버 그림·글은 쓰지 않는다
  const jdData = { loaded: false, rows: [], grid: new Map() };
  function setJuncDest(j) {
    jdData.loaded = false; jdData.rows = []; jdData.grid = new Map();
    if (!j || !Array.isArray(j.rows)) return;
    j.rows.forEach((r) => {
      // 갈래: 80·200·350m 간 자리들 (v2: [80m 위도, 경도, 방면, 노선, 이름, 200m 위도, 경도, 350m 위도, 경도])
      const row = { lat: +r[0], lng: +r[1], h: +r[2], br: (r[3] || []).map((b) => {
        const pts = [{ lat: +b[0], lng: +b[1] }];
        for (let k = 5; k + 1 < b.length; k += 2) pts.push({ lat: +b[k], lng: +b[k + 1] });
        return { pts, dest: String(b[2] || ''), ref: String(b[3] || ''), name: String(b[4] || '') };
      }), lanes: Array.isArray(r[4]) ? r[4].map((n) => Math.max(0, Math.floor(+n) || 0)) : null,   // v3 (v255): 갈래마다 차로 수, 0 = 모름
      ex: r[5] && typeof r[5] === 'object' && !Array.isArray(r[5]) ? r[5] : {} };   // v4 (v256): x 나들목 번호 · xn 나들목 이름 · s 갈래 안 다시 갈림 (v257: 'a' 없음)
      if (row.br.length < 2) return;
      const key = Math.floor(row.lat * 100) + ':' + Math.floor(row.lng * 100);
      let c = jdData.grid.get(key);
      if (!c) jdData.grid.set(key, c = []);
      c.push(jdData.rows.length);
      jdData.rows.push(row);
    });
    jdData.loaded = true;
    juncState.key = '';   // 안내 중이면 분기점 칸을 다시 그린다
  }
  // v263: 고른 2판 그림마다 잰 차로 가운데 (tools/jx_lanefit.py → img/ai/jx2_lanes.json). 없으면 밑그림 자리
  const jx2Fit = {};
  async function loadJx2Fit() {
    try {
      const r = await fetch('img/ai/jx2_lanes.json?v=' + APP_VERSION);
      if (r.ok) { Object.assign(jx2Fit, await r.json()); juncState.key = ''; }
    } catch (e) { /* 밑그림 자리 그대로 */ }
  }
  async function loadJuncDest() {
    try {
      const r = await fetch('data/junc_dest.json?v=' + APP_VERSION);
      if (r.ok) setJuncDest(await r.json());
    } catch (e) { /* 자료가 없으면 예전처럼 지금 길 이름만 */ }
  }
  function jdNear(p) {
    const out = [], la = Math.floor(p.lat * 100), lo = Math.floor(p.lng * 100);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const k of jdData.grid.get((la + a) + ':' + (lo + b)) || []) out.push(jdData.rows[k]);
    return out;
  }
  // 방면 이름: '경부고속도로;서울;판교' → ['서울', '판교'] (길 이름은 노선 방패가 대신한다)
  const jdNames = (d) => String(d || '').split(';').map((x) => x.trim())
    .filter((x) => x && !/고속도로$|고속국도$/.test(x) && !/공사|본부|지사|,/.test(x) && x.length <= 8);   // v253: '한국도로공사 수도권본부' 같은 기관 이름은 뺀다
  // 이 안내(갈림)에서 우리가 가지 않는 갈래: 안내 지점 350m 앞 ~ 120m 뒤에서 경로가 지나는 갈림점(경로선 20m 안, 들어오는 방향 40° 안) 중
  // 갈래 자리(350·200·80m, 먼 것부터 — 판교분기점은 갈린 뒤 80m 에도 두 갈래가 9m 거리) 하나만 경로선 20m 안인 곳. 다른 갈래의 방면(없으면 노선·이름)
  // v253: 우리 갈래는 경로가 지나는지(먼 자리부터)로 가르되, 갈래 자리가 모자라면(연결로가 곧 다시 갈려 80m 자리 하나뿐 — 신갈분기점 하행 출구,
  //   서하남교차로 '하남') 갈림 모양으로 가른다: 본선 그대로면 가장 곧은 갈래, 왼쪽·오른쪽 갈림이면 그쪽 끝 갈래
  function juncSplitAt(g) {
    if (!jdData.loaded || !g || !nav.pts || !nav.cum) return null;
    const last = nav.cum.length - 1, T = nav.cum[Math.min(g.i, last)];
    const j = juncInfo(g);
    let best = null;
    for (const r of jdNear(routePointAt(T))) {
      // v256: 갈림점은 경로선 30m 안 (네이버 경로선이 OSM 선과 20m 넘게 비켜 가는 곳: 판교분기점 경부 북행 24m)
      const on = routeSegNear(r, 30);
      if (!on || on.at < T - 350 || on.at > T + 120) continue;
      const rb = routeBearingAt(Math.max(0, on.at - 30), on.at);
      if (rb === null || angleDiff(rb, r.h) > 40) continue;
      if (!r.br.some((b) => jdNames(b.dest).length)) continue;
      let go = -1;
      for (let lv = 2; lv >= 0 && go < 0; lv--) {
        if (!r.br.every((b) => b.pts[lv])) continue;
        const h = r.br.map((b) => { const q = routeSegNear(b.pts[lv], 20); return !!q && q.at > on.at + 20; });
        if (h.filter(Boolean).length === 1) go = h.indexOf(true);
      }
      if (go < 0 && j) {
        const ang = r.br.map((b) => { const p = b.pts[b.pts.length - 1]; return ((bearing(r, p) - rb + 540) % 360) - 180; });
        const order = ang.map((a, i) => i);
        if (j.kind === 'main') order.sort((a, b) => Math.abs(ang[a]) - Math.abs(ang[b]));
        else order.sort((a, b) => (j.left ? ang[a] - ang[b] : ang[b] - ang[a]));
        // 그 갈래로 경로가 실제로 지나는지(가까운 자리 하나라도) 한 번 더 본다
        const q = routeSegNear(r.br[order[0]].pts[0], 25);
        if (q && q.at > on.at) go = order[0];
      }
      if (go < 0) continue;
      const d = Math.abs(on.at - T);
      if (!best || d < best.d) best = { d, r, go, at: on.at };
    }
    return best;
  }
  // v257 (부모 세션, 운전자 '이런거 실수나오면 안 된다'): 도시 이름은 이 안내의 갈림점(가장 가까운 한 곳)에서 그 갈래에 OSM 이 적은 방면만.
  //   v256 의 앞쪽 본선 방면·휴게소 방향 이름('부산' — 끝 도시라 표지 방면이 아님)과 더 먼 갈림점 찾기는 뺐다 (신갈분기점 출구 안쪽 갈림의
  //   '인천'을 본선 차로에 쓸 수 있었다). 모르면 길 이름 — 길 이름은 괜찮지만 틀린 도시는 안 된다. 나들목 번호도 그 갈림점 것만
  // v294 (부모 세션 — v293 비교의 하남IC 연결로 안 '서울, 판교' 에 ㉟ 가 붙었는데 네이버는 ㉟ '대전 호법' · ⑩⓪ '서울 판교'): 경로 표지판의 노선 방패는
  //   그 갈래가 정말 그 길일 때만. 길안내 경로의 구간 이름은 연결로도 그 고속도로 이름으로 부르므로(하남IC 연결로 '중부', 수원신갈IC 출구 뒤 '경부')
  //   이름만으로 붙이면 틀린다. 붙이는 때:
  //   (1) 갈림점 OSM 자료가 있고 경로 갈래 길의 ref 가 숫자 — 그 번호 (신갈분기점 '대전' ①, 판교분기점 '구리, 성남' ⑩⓪)
  //   (2) 경로가 지금 고속도로에서 다른 고속도로로 옮겨 간다 — 그 고속도로 (하남분기점 → ⑩⓪, 신갈분기점 '원주' → ⑤⓪)
  //   (3) 고속도로가 아닌 길에서 고속도로로 들어간다 (하남IC '서울, 대전' 진입 → ㉟)
  //   (4) 본선 그대로(main)이고 같은 고속도로로 이어진다
  //   그 밖(고속도로를 나온 뒤·출구·연결로 안 갈림처럼 같은 이름이 이어지는 곳)은 방패 없이
  function jxGoNo(g, j, goRoad, curRoad) {
    if (!g || !j) return 0;
    if (exitedBefore(g) || /출구/.test(g.s || '')) return 0;
    const s = juncSplitAt(g), br = s && s.r.br[s.go];
    if (br && /^\d+$/.test(String(br.ref || ''))) return +br.ref;
    const go = expwayNo(goRoad), cur = expwayNo(curRoad);
    if (!go) return 0;
    if (curRoad && goRoad !== curRoad && cur) return go;
    if (!cur) return go;
    if (j.kind === 'main' && goRoad === curRoad) return go;
    return 0;
  }
  function juncOther(g) {
    const s = juncSplitAt(g);
    if (!s) return null;
    const oi = s.r.br.findIndex((b, i) => i !== s.go), o = s.r.br[oi], ex = s.r.ex || {};
    return { names: jdNames(o.dest), ref: o.ref, name: o.name, main: !o.dest, go: jdNames(s.r.br[s.go].dest),
      city: o.dest ? [] : jxCity(o.ref, s.r),   // v259: OSM 방면이 없는 본선 갈래만 — 확인 표
      cityLanes: o.dest ? [] : jxCityLanes(o.ref, s.r),   // v268: 차로 글자 (네이버 서하남IC '구리 대전', 판교IC '대전 부산')
      mw: !!ex.m,   // v262: 갈림점이 고속도로·고속도로 연결로 위 (OSM motorway·motorway_link)
      xref: ex.x ? String(ex.x).replace(/;/g, ' ') : '', xname: ex.x ? String(ex.xn || '') : '' };
  }
  // v259 (부모 세션 ③, 네이버 성남IC: 본선 표지 없이 '2B 성남 광주' · '2A 판교' 두 장): 이 안내 갈림점 앞 450m 안에서 같은 쪽으로 먼저 갈라진
  //   출구(경로는 본선으로 지나감)가 있으면 그 출구 — { names, ref, xref, xname }. 갈래 자리로 경로의 갈래를 알 수 있을 때만
  // v262 (부모 세션, 네이버 기흥IC '43B 기흥(동탄) | 동탄 ↗' 왼쪽 · '43A 기흥 | 기흥 ↗' 오른쪽, 본선 표지 없음): 안내 출구의 연결로가 고어 뒤에서
  //   다시 갈리는 곳의 출구 표지 두 장은 네이버에서 확인한 표로만. OSM 은 기흥IC 에서 경로가 지나는 연결로 갈래에 '동탄'을 붙여 두어
  //   (네이버는 그 길이 43A 기흥) 갈래 이름·좌우를 OSM 으로 정하면 틀린다. 안내 갈림점에서 300m 안·들어오는 방향 ±45°
  const JX_SIGNS = [
    { at: [37.2268, 127.1042], h: 212, other: { names: ['동탄'], xref: '43B', xname: '기흥', left: true },
      why: '네이버 기흥IC(경부 하행) 330m: 43B 기흥(동탄) 318 동탄 ↗ · 43A 기흥 317 기흥 ↗' },
  ];
  function jxSideExit(g) {
    // 반환 { names, ref, xref, xname, before, otherLeft } — otherLeft: 다른 출구 표지를 경로 출구 표지의 왼쪽에
    const s = juncSplitAt(g), j = juncInfo(g);
    if (!s || !j) return null;
    const t = JX_SIGNS.find((e) => angleDiff(e.h, s.r.h) <= 45 && haversine(s.r, { lat: e.at[0], lng: e.at[1] }) <= 300);
    if (t) return { at: s.at, names: t.other.names.slice(), ref: '', xref: t.other.xref, xname: t.other.xname, before: false, otherLeft: !!t.other.left };
    const gx = s.r.ex && s.r.ex.x ? String(s.r.ex.x) : '';
    let best = null;
    for (const r of jdNear(s.r)) {
      if (r === s.r) continue;
      const on = routeSegNear(r, 30);
      if (!on) continue;
      // 같은 쪽으로 먼저 갈라진 출구 (OSM — 성남IC 2A 는 네이버와 같다)
      const before = on.at < s.at - 20 && on.at >= s.at - 450;
      if (!before) continue;
      const rb = routeBearingAt(Math.max(0, on.at - 30), on.at);
      if (rb === null || angleDiff(rb, r.h) > 40) continue;
      let go = -1;
      for (let lv = 2; lv >= 0 && go < 0; lv--) {
        if (!r.br.every((b) => b.pts[lv])) continue;
        const h = r.br.map((b) => { const q = routeSegNear(b.pts[lv], 20); return !!q && q.at > on.at + 20; });
        if (h.filter(Boolean).length === 1) go = h.indexOf(true);
      }
      if (go < 0) continue;
      const oi = r.br.findIndex((b, i) => i !== go), o = r.br[oi], names = jdNames(o.dest);
      if (!names.length) continue;
      const angOf = (b) => { const p = b.pts[b.pts.length - 1]; return ((bearing(r, p) - rb + 540) % 360) - 180; };
      const ang = angOf(o), otherLeft = ang < angOf(r.br[go]);
      if (j.left ? ang > -5 : ang < 5) continue;   // 경로 출구와 같은 쪽
      const ex = r.ex || {};
      let xref = '', xname = '';
      if (ex.x && String(ex.x) !== gx) { xref = String(ex.x).replace(/;/g, ' '); xname = String(ex.xn || ''); }
      const c = { at: on.at, names, ref: o.ref, xref, xname, before: true, otherLeft };
      if (!best || on.at > best.at) best = c;
    }
    return best;
  }
  // 경로 위 유도선 자리들 (경로가 바뀔 때 한 번): [{ at, end, c, name, k }] at 순서
  function ensureRouteColorLines() {
    if (nav.clList) return nav.clList;
    const out = [];
    if (!clData.loaded || !nav.pts || nav.pts.length < 2) return out;
    const pts = nav.pts, cum = nav.cum, last = pts.length - 1;
    const best = new Map();
    for (let i = 0; i < last; i++) {
      const a = pts[i], b = pts[i + 1], len = cum[i + 1] - cum[i];
      if (len <= 0) continue;
      const brg = bearing(a, b);
      const cells = new Set();
      const steps = Math.max(1, Math.ceil(len / 400));
      for (let q = 0; q <= steps; q++) {
        const la = a.lat + (b.lat - a.lat) * q / steps, ln = a.lng + (b.lng - a.lng) * q / steps;
        for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) cells.add((Math.floor(la * 100) + y) + ':' + (Math.floor(ln * 100) + x));
      }
      for (const c of cells) for (const k of clData.grid.get(c) || []) {
        const r = clData.rows[k];
        if (angleDiff(r.h, brg) > 30) continue;
        const pr = projectSeg(r, a, b);
        if (pr.dist > CL_SIDE || (pr.t <= 0 && i > 0) || (pr.t >= 1 && i < last - 1)) continue;
        const o = best.get(k);
        if (!o || pr.dist < o.side) best.set(k, { at: cum[i] + pr.t * len, side: pr.dist });
      }
    }
    // 갈래 끝점이 경로(그 점 뒤 CL_AHEAD m 안) 25m 안이면 그곳의 경로 거리
    const passAt = (e, from) => {
      let hit = null;
      for (let i = 0; i < last; i++) {
        if (cum[i + 1] < from || cum[i] > from + CL_AHEAD) continue;
        const pr = projectSeg(e, pts[i], pts[i + 1]);
        if (pr.dist <= CL_END && (!hit || pr.dist < hit.dist)) hit = { dist: pr.dist, at: cum[i] + pr.t * (cum[i + 1] - cum[i]) };
      }
      return hit;
    };
    for (const [k, o] of best) {
      const r = clData.rows[k];
      const hits = r.br.map((b) => ({ b, h: passAt(b, o.at) })).filter((x) => x.h && x.h.at > o.at);
      if (hits.length !== 1) continue;                // 어느 갈래에도 안 감(본선 그대로) 또는 둘 다 닿음 → 모름
      // v197 그림 방향: 갈라지는 점의 진행 방향에서 본 갈래 끝점 쪽 (왼쪽 'l' / 오른쪽 'r')
      const turn = ((bearing(r, hits[0].b) - r.h + 540) % 360) - 180;
      out.push({ at: o.at, end: hits[0].h.at, c: hits[0].b.c, name: r.name, k, side: turn < 0 ? 'l' : 'r', bi: r.br.indexOf(hits[0].b) });   // v285 bi: 경로가 가는 갈래
    }
    out.sort((u, v) => u.at - v.at);
    nav.clList = out;
    return out;
  }
  function colorLineAhead() {
    if (!nav.active || !nav.pts) return null;
    for (const x of ensureRouteColorLines()) {
      if (x.end <= nav.along) continue;              // 갈래 끝을 지났음
      const d = x.at - nav.along;
      return d <= CL_SHOW ? Object.assign({ d }, x) : null;
    }
    return null;
  }
  // v197 유도선 그림 (2026-11-24 운전자 '그 분홍색 유도선 따라가기 <이거 말고 그림으로 보여주는게 나아', '그게 더 사고유발이야'):
  // 글자 대신 작은 도로 그림 — 본선 두 차로에서 갈래가 옆으로 빠지고, 바닥 색 선(--cl)이 아래에서 올라가 그 갈래로 휘어 나간다 + 거리 숫자만.
  // 오른쪽으로 빠지는 그림, 왼쪽은 CSS 로 뒤집기
  // v197 운전자 '이건 그냥 오른쪽 화살표로 해줘도 되고 분홍색 화살표로 해줘도 될 거 같아', '그림이 설명해준다면?':
  // 작은 도로 그림 대신 그 색의 굵은 화살표 하나 — 곧게 올라가다 갈래 쪽(오른쪽)으로 비켜 나감 (왼쪽은 CSS 로 뒤집기)
  const CL_ICON = '<svg viewBox="0 0 30 32" aria-hidden="true">' +
    '<path class="cli-cl" d="M9.5 30V20.2c0-3.2 1.3-5.6 4-7.8L19.6 7.6" fill="none" stroke-width="5.4" stroke-linecap="round" stroke-linejoin="round"/>' +
    '<path class="cli-hd" d="M14.2 3.9 27.6 2.2 25.6 15.4z" stroke-width="1.2" stroke-linejoin="round"/></svg>';
  // 이 유도선이 지금 안내(분기점·나들목)와 같은 갈림인가: 색 선 시작이 안내 지점 200m 앞~600m 뒤이거나,
  // v201: 색 선이 안내 지점을 덮을 때 (판교분기점 1차처럼 색 선이 갈림 300m 앞 본선에서 시작해 2차 갈림 뒤까지 이어지는 곳)
  function clSameTurn(a) {
    if (nav.dg == null) return false;
    return (a.d - nav.dg > -200 && a.d - nav.dg < 600) || (a.d <= nav.dg + 50 && a.end - nav.along >= nav.dg - 50);
  }
  // v207 (2026-11-24 운전자 '이럴 때는 분홍색을 첫 번째 있는 걸로 보여 주고 저 분홍색 선 좌회전 하는 거 보다 그림을 알려 주는 게 훨씬 더 좋아',
  // '굳이 그림이 표기돼 있으면은 분홍색 화살표로 안 바꿔도 돼', '그리고 우리가 가지 않는 방향이라고 해도 그림에서 표지판에 표기를 해 주는 게 좋아'):
  // 색깔 유도선은 화살표 대신 갈림 그림 — 길이 둘로 갈라지고, 갈 갈래에 그 색 선이 칠해져 있고, 갈래마다 표지판(우리 갈래는 진한 초록 + 색 띠,
  // 다른 갈래는 흐린 회색). 지금 안내와 같은 갈림이면 안내 카드 맨 위 (판교분기점 1차: 예전엔 '990m 오른쪽' 밑에 왼쪽으로 휜 분홍 화살표만 있었다 —
  // 색 선 끝점이 왼쪽 위라서). 같은 갈림이면 갈래 방향은 안내(오른쪽 방향 등)로 정한다. 표지 글자는 진짜 자료만: 우리 갈래는 네이버 안내의 방면,
  // 다른 갈래는 지금 달리는 길(경로 자료)이 그쪽으로 이어질 때 그 길의 방패·이름. 모르면 표지를 띄우지 않는다
  const SP = { W: 280, H: 64 };
  function splitPic(kind) {
    // 우리 갈래는 오른쪽 그림 (왼쪽은 CSS 로 좌우 뒤집기). kind: ramp = 우리가 옆으로 빠지고 다른 갈래가 곧게, main = 우리가 곧게,
    // fork = 두 갈래가 다 휜다
    const side = 'M160 44C167 31 190 18 238 9', straight = 'M146 44C146 31 146 18 146 2', forkL = 'M142 44C136 30 112 15 66 7', forkR = 'M158 44C164 30 188 15 234 7';
    const ours = kind === 'main' ? straight : kind === 'fork' ? forkR : side;
    const other = kind === 'main' ? side : kind === 'fork' ? forkL : straight;
    const band = kind === 'main' ? 'M147 64V2' : kind === 'fork' ? 'M155 64V44C163 30 188 15 233 7' : 'M155 64V46C162 33 188 19 236 9';
    const ow = kind === 'main' ? 16 : 20, uw = kind === 'main' ? 22 : 18;
    // 길 가장자리: 조금 더 굵은 어두운 선을 밑에 깔아 길처럼 보이게
    return '<svg class="sp-pic sp-' + kind + '" viewBox="0 0 ' + SP.W + ' ' + SP.H + '" aria-hidden="true">' +
      '<path class="sp-edge" d="M150 64V42" stroke-width="33"/><path class="sp-edge" d="' + other + '" stroke-width="' + (ow + 3) + '"/>' +
      '<path class="sp-edge" d="' + ours + '" stroke-width="' + (uw + 3) + '"/>' +
      '<path class="sp-road" d="M150 64V42" stroke-width="30"/>' +
      '<path class="sp-road sp-oth" d="' + other + '" stroke-width="' + ow + '"/>' +
      '<path class="sp-road" d="' + ours + '" stroke-width="' + uw + '"/>' +
      '<path class="sp-dash" d="M150 64V45"/>' +
      '<path class="sp-band" d="' + band + '"/></svg>';
  }
  function splitSign(names, no, cls) {
    if (!names.length && !no) return '';
    // v227: 이름이 길면 한 줄에 하나씩 쌓는다 (자르지 않는다 — fitSigns)
    const stack = names.length > 1 && names.join('').length > 5;
    return '<span class="sp-sign ' + cls + '">' + (no ? '<i class="sg-shield">' + shieldSvg(no) + '</i>' : '') +
      (names.length ? (stack ? '<span class="sp-names">' + names.map((n) => '<b>' + esc(n) + '</b>').join('') + '</span>' : '<b>' + esc(names.join(' · ')) + '</b>') : '') + '</span>';
  }
  // 그림에 넣을 것: 갈래 모양·방향·표지 (같은 갈림이면 안내에서, 아니면 색 선 자료에서)
  function splitInfo(a, same) {
    const g = same ? nav.next : null, j = g ? juncInfo(g) : null;
    let kind = 'ramp', left = a.side === 'l', ours = a.name ? [a.name] : [], goNo = 0, other = [], otherNo = 0;
    if (j) {
      kind = j.kind === 'main' ? 'main' : j.kind === 'fork' ? 'fork' : 'ramp';
      // main: j.left = 본선이 연결로의 왼쪽 → 다른 갈래(연결로)는 오른쪽, 우리 곧은 갈래 기준 그림은 '연결로가 오른쪽'
      left = kind === 'main' ? !j.left : j.left;
      ours = j.names.length ? j.names : (j.place ? [j.place] : ours);
      const last = nav.pts ? nav.pts.length - 1 : 0;
      const goRoad = routeRoadAt(Math.min(g.i + 2, last)), curRoad = routeRoadAt(Math.max(g.i - 2, 0));
      goNo = jxGoNo(g, j, goRoad, curRoad);   // v294
      // 다른 갈래 표지: 지금 길이 우리와 다른 길로 갈라지면 다른 갈래가 지금 길을 잇는다 — 본선이 곧게 가는 그림(ramp)으로,
      // 표지는 그 길의 방패 + 짧은 이름('경부'). 같은 길이면 다른 갈래는 모름(표지 없음)
      if (curRoad && goRoad && curRoad !== goRoad) {
        otherNo = expwayNo(curRoad);
        other = [curRoad.replace(/고속도로$/, '')];
        if (kind === 'fork') kind = 'ramp';
      }
    }
    return { kind, left, ours, goNo, other, otherNo };
  }
  function renderColorLine() {
    const el = $('#colorRow'), a = colorLineAhead();
    // v245 고정 규칙(renderJunction 위 JUNC_DRAWN): 안내 카드 맨 위에 그린 갈림 그림은 보여 주지 않는다. 색 선 자료(경로 위 자리)는 그대로 계산만
    if (!JUNC_DRAWN) { el.hidden = true; el._d = Infinity; el._first = false; return; }
    // v197: 분기점 장면이 이 유도선을 그림 안에 그렸으면 줄은 숨긴다 (네이버처럼 그림 안에서)
    const inScene = !!a && !!juncState.g && juncState.cl === a.k && !$('#juncCard').hidden;
    el.hidden = !a || inScene;
    if (!a || inScene) { el._d = Infinity; el._first = false; return; }
    const col = CL_COLORS[a.c];
    const same = clSameTurn(a);
    el._d = same ? nav.dg : Math.max(0, a.d);   // 줄 순서 (v158)
    el._first = same;                           // v207: 지금 안내와 같은 갈림이면 안내 카드 맨 위
    const sp = splitInfo(a, same);
    const key = a.k + a.c + '|' + sp.kind + sp.left + '|' + sp.ours.join(',') + sp.goNo + '|' + sp.other.join(',') + sp.otherNo;
    if (el.dataset.key !== key) {
      el.dataset.key = key; el.dataset.c = a.c; el.dataset.side = sp.left ? 'l' : 'r'; el.dataset.kind = sp.kind;
      el.style.setProperty('--cl', col.css);
      el.classList.add('split');
      el.classList.toggle('cl-left', sp.left);
      // 곧은 갈래 표지는 그 갈래 바로 옆(안쪽), 휘는 갈래 표지는 바깥 끝 — 우리 갈래가 진하다
      const oursPos = sp.kind === 'main' ? 'sp-mid' : 'sp-far', otherPos = sp.kind === 'fork' ? 'sp-far2' : sp.kind === 'main' ? 'sp-far' : 'sp-mid';
      el.querySelector('.cl-sw').innerHTML = splitPic(sp.kind) +
        splitSign(sp.ours, sp.goNo, 'sp-ours ' + oursPos) + splitSign(sp.other, sp.otherNo, 'sp-other ' + otherPos);
      $('#colorText').textContent = '';
    }
    if (!el.hidden && el.dataset.fit !== key) {   // v227 표지 글자 다 보이게 (그림이 보일 때 잰다)
      const sw = el.querySelector('.cl-sw');
      if (fitSigns(sw, sw.querySelector('.sp-ours'), [...sw.querySelectorAll('.sp-other')])) el.dataset.fit = key;
    }
    el.dataset.name = a.name;
    // 같은 갈림이면 거리는 바로 밑 안내 줄에 있다 (숫자 둘 — v201) → 그림에는 안 쓴다
    const ds = !same && a.d > 15 ? fmtDist(a.d) : '';
    $('#colorDist').textContent = ds;
    el.setAttribute('aria-label', '노면 색깔 유도선 · ' + col.name + ' 유도선 따라가기' + (sp.ours.length ? ' · ' + sp.ours.join(', ') + ' 방면' : '') +
      (sp.other.length || sp.otherNo ? ' · 다른 갈래 ' + (sp.other.join(', ') || sp.otherNo + '번') : '') + (a.name ? ' · ' + a.name : '') + (ds ? ' · ' + ds : ''));
  }
  // v207: 같은 갈림의 유도선 그림은 안내 카드 맨 위(회전 줄 위), 아니면 회전 줄 밑에서 거리 순서
  function placeColorRow() {
    const el = $('#colorRow'), turn = $('#navPanel .turn');
    if (!el || !turn) return false;
    const first = !el.hidden && el._first;
    if (first) { if (el.nextElementSibling !== turn) turn.before(el); return true; }
    if (docBefore(el, turn)) turn.after(el);
    return false;
  }
  // 버스전용차로 (v139, 2026-11-16 사용자 '우리도 이런거 있음 좋겠다' — 네이버처럼 버스 칸): 자료의 차로 글자 끝 'B'
  // (tools/build_lanes.py: 정밀도로지도 버스전용차선 504). 갈 차로에서 빼되, 그 방향이 버스전용차로에만 있으면(바깥 버스전용차로에서
  // 우회전 — 점선 구간에서 들어가 돈다) 그 차로를 갈 차로로 둔다
  const isBusLane = (l) => String(l).indexOf('B') >= 0;
  function laneOk(lanes, M) {
    const all = lanes.map((l, i) => (l.indexOf(M) >= 0 ? i : -1)).filter((i) => i >= 0);
    const car = all.filter((i) => !isBusLane(lanes[i]));
    return car.length ? car : all;
  }
  // 이 회전 안내에서 갈 차로: { lanes: ['LU','L','S','RS'], ok: [0, 1], k } 또는 null. 경로마다 안내별로 한 번만 찾는다
  function laneGuide(g) { return laneGuideM(g, g && LANE_MOVE[turnKind(g)]); }
  // v240: 회전 종류 대신 방향(L·R·U)을 받아 찾는다 — 일반도로에서 연결로로 들어가는 갈림 그림(planScene)도 그 접근로 차로 자료를 쓴다
  function laneGuideM(g, M) {
    if (!M || !lanesData.loaded || !nav.pts || nav.pts.length < 2) return null;
    if (!nav.laneCache) nav.laneCache = new Map();
    const ck = g.i + ':' + g.t + ':' + M;
    if (nav.laneCache.has(ck)) return nav.laneCache.get(ck);
    let res = null;
    const last = nav.cum.length - 1, s0 = nav.cum[Math.min(g.i, last)], p = nav.pts[Math.min(g.i, last)];
    const a = routePointAt(s0 - 30), b = routePointAt(s0 - 3);
    if (a && b && haversine(a, b) > 10) {
      const hin = bearing(a, b), ux = Math.sin(toRad(hin)), uy = Math.cos(toRad(hin));
      const kx = Math.cos(toRad(p.lat)) * 111320, ky = 110540;
      const cy = Math.floor(p.lat * 100), cx = Math.floor(p.lng * 100);
      const cands = [];
      for (let y = cy - 1; y <= cy + 1; y++) for (let x = cx - 1; x <= cx + 1; x++) {
        for (const k of lanesData.grid.get(y + ':' + x) || []) {
          if (angleDiff(lanesData.h[k], hin) > 35) continue;
          const vx = (p.lng - lanesData.lng[k]) * kx, vy = (p.lat - lanesData.lat[k]) * ky;
          const along = vx * ux + vy * uy, side = Math.abs(-vx * uy + vy * ux);   // 정지선 → 회전 지점: 진행 방향으로·옆으로
          if (along < -8 || along > 90 || side > 22) continue;   // 큰 교차로는 정지선 → 네이버 회전 지점이 70m 넘기도 (강일3·6단지 72m)
          const lanes = lanesData.pats[lanesData.pat[k]] || [];
          // 유턴은 노면 유턴 화살표가 있는 차로, 없으면 1차로 (유턴은 1차로에서)
          const ok = laneOk(lanes, M);
          const painted = ok.length > 0;   // 그 방향 화살표가 실제로 칠해진 차로가 있음
          if (M === 'U' && !ok.length) ok.push(Math.max(0, lanes.findIndex((l) => !isBusLane(l))));   // 1차로 (중앙 버스전용차로면 그다음)
          cands.push({ k, lanes, ok, painted, along, far: along > 45 ? 1 : 0 });
        }
      }
      // 그 방향 화살표가 칠해진 진입부 먼저(유턴의 '1차로' 대신 규칙보다), 다음은 회전 지점에 가까운(45m 안) 것, 다음은 거리
      cands.sort((u, v) => (v.painted - u.painted) || (v.ok.length > 0) - (u.ok.length > 0) || u.far - v.far || u.along - v.along);
      const c = cands[0];
      if (c && c.ok.length && c.ok.length < c.lanes.length) res = { lanes: c.lanes, ok: c.ok, k: c.k, M };
    }
    nav.laneCache.set(ck, res);
    return res;
  }
  // 차로 칸 하나의 화살표 (2026-11-15 사용자: '네이버 지도처럼', '좌+유턴 칸에서 우리가 가는 방향이 아닌 유턴은 회색, 유턴하면 유턴을 파랗게').
  // 그 차로에 칠해진 방향들(직진·좌·우·유턴)을 줄기 + 방향별 가지로 나눠 그려, 갈 차로면 줄기와 이번 회전 방향의 가지만 파랗게(.on),
  // 다른 가지와 갈 수 없는 차로는 회색. 모양은 Atlas(GPT Image 2.6)로 받아 본 네이버풍 화살표(가는 줄기, 작고 날카로운 삼각 촉,
  // 둥근 꺾임, 길쭉한 비율)를 본떴다 (AI 그림 한 장으로는 가지별로 칠할 수 없어 벡터로). viewBox 26×32, 줄기는 x=13, 맨 아래에서
  // 2026-11-16 사용자 '줄기를 조금만 더 두껍게': 줄기 3.2(CSS), 촉도 그만큼 넓게
  // 2026-11-16 사용자: '16:9 느낌보다 1:1 느낌으로', '너무 길쭉하고 얇아서 보기 안 좋다' → 28×28 정사각형 안에 굵게(줄기 3.8, CSS),
  // 촉도 넓게. '왼쪽 오른쪽은 라운드를 좀 크게 동글게' → 좌·우 꺾임은 반지름 6(직진과 함께면 5.5)의 1/4 원. 줄기는 x=14, 맨 아래 y=27
  const LANE_HEAD = {
    up: (x, y) => x + ',' + y + ' ' + (x - 5.8) + ',' + (y + 7.4) + ' ' + (x + 5.8) + ',' + (y + 7.4),
    left: (x, y) => x + ',' + y + ' ' + (x + 6.8) + ',' + (y - 5.8) + ' ' + (x + 6.8) + ',' + (y + 5.8),
    right: (x, y) => x + ',' + y + ' ' + (x - 6.8) + ',' + (y - 5.8) + ' ' + (x - 6.8) + ',' + (y + 5.8),
    down: (x, y) => x + ',' + y + ' ' + (x - 5.2) + ',' + (y - 7) + ' ' + (x + 5.2) + ',' + (y - 7),
  };
  // m 의 가지들: [[방향, 선, 촉], …]과 줄기 끝 높이
  function laneParts(m) {
    const S = m.indexOf('S') >= 0, L = m.indexOf('L') >= 0, R = m.indexOf('R') >= 0, U = m.indexOf('U') >= 0;
    const parts = [];
    if (!S && !L && !R && !U) return { parts, top: 12, sx: 14 };
    // 유턴이 다른 방향과 함께면(좌+유턴 등) 줄기를 오른쪽(x=19.5)으로 옮겨 왼쪽에 자리를 내고, 좌회전 꺾임은 위·유턴 고리는 아래로
    // 넉넉히 띄운다 (2026-11-16 사용자: 유턴할 때 좌+유턴 칸이 '뭔가 좀 아쉽다' — 작은 고리가 꺾임에 붙어 무슨 모양인지 안 보였다)
    const withU = U && (S || L || R);
    const sx = withU ? 19.5 : 14;
    const r = withU ? 5 : S ? 5.5 : 6, jy = withU ? 12 : S ? 21.5 : 15;   // 좌·우 꺾임 반지름과 시작 높이
    let top = 27;
    // 가지마다 [방향, 선, 촉, 줄기에서 갈라지는 높이] — 줄기는 이번 방향 가지가 갈라지는 높이까지만 파랗게 (아래 laneArrowSvg)
    if (S) { parts.push(['S', 'M' + sx + ' ' + jy + 'V8.8', LANE_HEAD.up(sx, 1.2), jy]); top = jy; }
    if (L || R) {
      const y = jy - r;
      if (L) parts.push(['L', 'M' + sx + ' ' + jy + 'A' + r + ' ' + r + ' 0 0 0 ' + (sx - r) + ' ' + y + 'H' + (sx - r - 0.2), LANE_HEAD.left(sx - r - 6.8, y), jy]);
      if (R) parts.push(['R', 'M' + sx + ' ' + jy + 'A' + r + ' ' + r + ' 0 0 1 ' + (sx + r) + ' ' + y + 'H' + (sx + r + 0.2), LANE_HEAD.right(sx + r + 6.8, y), jy]);
      top = jy;
    }
    if (U) {
      if (withU) {         // 줄기 아래쪽에서 높이 솟았다가 왼쪽으로 내려오는 아치(∩) — 유턴으로 읽히게, 위 꺾임 촉과는 2 넘게 띄움
        const ux = sx - 10.5;
        parts.push(['U', 'M' + sx + ' 24.5C' + sx + ' 13 ' + ux + ' 13 ' + ux + ' 19.5V21', LANE_HEAD.down(ux, 27.8), 24.5]);
      } else {             // 유턴만: 줄기 끝에서 왼쪽으로 돌아 내려온다
        parts.push(['U', 'M14 10A4.2 4.2 0 0 0 5.6 10V19.4', LANE_HEAD.down(5.6, 26.2), 10]);
        top = 10;
      }
    }
    return { parts, top, sx };
  }
  function laneArrowSvg(m, go, M) {
    const { parts, top, sx } = laneParts(m);
    // 갈 차로인데 이번 방향 가지가 없으면(유턴 화살표가 없는 1차로 등) 전부 파랗게
    const lit = (dir) => go && (dir === M || !parts.some((p) => p[0] === M));
    const g = (on, inner) => '<g class="pt' + (on ? ' on' : '') + '">' + inner + '</g>';
    const draw = (p) => g(lit(p[0]), '<path d="' + p[1] + '"/><polygon points="' + p[2] + '"/>');
    // 줄기: 갈 차로면 이번 방향 가지가 갈라지는 높이까지만 파랗고 그 위(다른 가지로만 이어지는 부분)는 회색
    // (2026-11-16 사용자: 좌+유턴 칸에서 유턴할 때 좌회전 쪽으로 이어진 줄기 윗부분까지 파랬다)
    const litTops = parts.filter((p) => lit(p[0])).map((p) => p[3]);
    const blueTop = go ? (litTops.length ? Math.min(...litTops) : top) : 27;
    const stem = (blueTop > top ? g(false, '<path d="M' + sx + ' ' + blueTop + 'V' + top + '"/>') : '') +
      (go ? g(true, '<path d="M' + sx + ' 27V' + blueTop + '"/>') : '');
    const stemGrey = go ? '' : g(false, '<path d="M' + sx + ' 27V' + top + '"/>');
    // 칸 가운데에 모양 전체(줄기·가지·촉)가 오게 옮긴다 (2026-11-16 사용자: 좌·우회전 칸이 줄기만 가운데라 한쪽으로 쏠려 보임).
    // 너비 = 촉 꼭짓점들과 줄기(굵기 3.8)의 왼쪽·오른쪽 끝
    let x0 = sx - 1.9, x1 = sx + 1.9;
    for (const p of parts) for (const xy of p[2].split(' ')) { const x = +xy.split(',')[0]; if (x < x0) x0 = x; if (x > x1) x1 = x; }
    const dx = Math.round((14 - (x0 + x1) / 2) * 10) / 10;
    // 회색 가지 먼저, 파란 줄기·가지를 위에 (겹친 곳이 파랗게)
    return '<svg viewBox="0 0 28 28" aria-hidden="true"><g' + (dx ? ' transform="translate(' + dx + ' 0)"' : '') + '>' +
      stemGrey + parts.filter((p) => !lit(p[0])).map(draw).join('') + stem + parts.filter((p) => lit(p[0])).map(draw).join('') + '</g></svg>';
  }
  // 버스 칸: 네이버처럼 앞모습 버스 (몸통에 앞유리·전조등 구멍, 바퀴 둘). 28×28, 칸 색(currentColor)으로 칠한다
  const BUS_LANE_SVG = '<svg viewBox="0 0 28 28" aria-hidden="true"><g class="pt bus"><path fill-rule="evenodd" d="M10.2 3H17.8A3.2 3.2 0 0 1 21 6.2V21H7V6.2A3.2 3.2 0 0 1 10.2 3Z' +
    'M9.3 6.2V12.8H18.7V6.2ZM9.2 17.2A1.4 1.4 0 1 0 12 17.2A1.4 1.4 0 1 0 9.2 17.2ZM16 17.2A1.4 1.4 0 1 0 18.8 17.2A1.4 1.4 0 1 0 16 17.2Z' +
    'M7.8 21H11.2V24A1 1 0 0 1 10.2 25H8.8A1 1 0 0 1 7.8 24ZM16.8 21H20.2V24A1 1 0 0 1 19.2 25H17.8A1 1 0 0 1 16.8 24Z"/></g></svg>';
  // 차로 칸 하나 (서랍 칸·지도 말풍선 같이): 버스전용차로는 버스 그림(회색). 버스전용차로가 갈 차로면(그 방향이 거기만 — 우회전)
  // 화살표를 파랗게 그리고 구석에 작은 버스
  function laneCell(m, go, M, cls) {
    const bus = isBusLane(m);
    return '<b class="' + cls + (go ? ' go' : '') + (bus ? ' bus' : '') + '">' +
      (bus && !go ? BUS_LANE_SVG : laneArrowSvg(m, go, M) + (bus ? '<i class="lbus">' + BUS_LANE_SVG + '</i>' : '')) + '</b>';
  }
  // ---------- 직진 차로 (2026-11-16 요청 '직진 차로도 안내') ----------
  // 경로가 곧게 지나가는(회전 안내가 없는) 교차로 진입부 중 일부 차로가 좌·우회전 전용인 곳: 직진할 수 있는 차로를 파랗게.
  // 경로 선에서 옆으로 15m 안, 방향 25° 안, 정지선 20m 뒤 경로가 35° 넘게 꺾이지 않고, 회전 안내(좌·우·유턴)에 쓰인 진입부가 아니고
  // 그 지점 10m 뒤~100m 앞도 아닌 진입부 (실제 경로: 강일3·6단지 좌회전 진입부가 정지선→회전 지점 72m 라 직진으로 먼저 나왔다).
  // 경로마다 한 번 찾아 경로 거리순으로 둔다
  const LANE_STRAIGHT_SHOW = 300;
  // 고속도로·도시고속도로(강변북로·올림픽대로·내부순환로 …) 진입~출구 안내 사이에는 신호 교차로가 없다: 거기서 잡히는 진입부는
  // 고가 아래·옆 일반도로의 것 (v131, 서울 전체 자료로 넓히며). 진입·출구 = 안내 종류 ins/inl/inr · outs/outl/outr
  const FAST_IN = new Set(Object.keys(KIND_BY_CODE).filter((c) => /^in[slr]$/.test(KIND_BY_CODE[c])).map(Number));
  const FAST_OUT = new Set(Object.keys(KIND_BY_CODE).filter((c) => /^out[slr]$/.test(KIND_BY_CODE[c])).map(Number));
  function fastRoadSpans() {
    const spans = [], last = nav.cum.length - 1;
    let start = null, seen = false;
    for (const g of nav.guides || []) {
      const s = nav.cum[Math.min(g.i, last)];
      if (FAST_IN.has(g.t)) { if (start === null) start = s; seen = true; }
      else if (FAST_OUT.has(g.t)) { if (start !== null || !seen) spans.push([start === null ? 0 : start, s]); start = null; seen = true; }
    }
    if (start !== null) spans.push([start, nav.total]);
    return spans;
  }
  // 차로 칸은 늘 서랍 안에 모두 (2026-11-16 사용자: 7차로를 아래 가운데에 띄웠더니 '운전자를 가리는 느낌이 강하다',
  // '차선을 ⋯으로 맞추는 건 안 돼', '보통 8차선, 많아 봐야 10차선'). 칸은 정사각형이고 차로가 많으면 칸·틈이 함께 작아진다
  function ensureRouteLanes() {
    if (nav.laneStraight) return nav.laneStraight;
    const out = [];
    if (!lanesData.loaded || !nav.pts || nav.pts.length < 2) return out;
    const pts = nav.pts, cum = nav.cum, last = cum.length - 1;
    const turnGuides = (nav.guides || []).filter((x) => LANE_MOVE[turnKind(x)]);
    const turns = turnGuides.map((x) => cum[Math.min(x.i, last)]);
    const turnK = new Set(turnGuides.map((x) => laneGuide(x)).filter(Boolean).map((h) => h.k));   // 회전 안내에 쓰인 진입부
    const fast = fastRoadSpans();
    const best = new Map();   // 진입부 → { at, side }
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1], len = cum[i + 1] - cum[i];
      if (len <= 0) continue;
      const kx = Math.cos(toRad(a.lat)) * 111320, ky = 110540;
      const bx = (b.lng - a.lng) * kx, by = (b.lat - a.lat) * ky, brg = bearing(a, b);
      const cells = new Set();
      const steps = Math.max(1, Math.ceil(len / 400));
      for (let s = 0; s <= steps; s++) {
        const la = a.lat + (b.lat - a.lat) * s / steps, ln = a.lng + (b.lng - a.lng) * s / steps;
        for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) cells.add((Math.floor(la * 100) + y) + ':' + (Math.floor(ln * 100) + x));
      }
      for (const c of cells) for (const k of lanesData.grid.get(c) || []) {
        if (angleDiff(lanesData.h[k], brg) > 25) continue;
        const px = (lanesData.lng[k] - a.lng) * kx, py = (lanesData.lat[k] - a.lat) * ky;
        const t = (px * bx + py * by) / (len * len);
        if (t < -0.02 || t > 1.02) continue;
        const side = Math.abs(bx * py - by * px) / len;
        if (side > 15) continue;
        const at = cum[i] + Math.max(0, Math.min(1, t)) * len;
        const o = best.get(k);
        if (!o || side < o.side) best.set(k, { at, side });
      }
    }
    for (const [k, o] of best) {
      if (turnK.has(k) || turns.some((s) => s - o.at >= -10 && s - o.at <= 100)) continue;   // 회전 안내의 진입부 (회전 쪽에서 보여 줌)
      if (o.at < 20 || o.at > nav.total - 30) continue;
      if (fast.some(([s, e]) => o.at >= s && o.at <= e)) continue;          // 고속·도시고속도로 위 (아래·옆 일반도로 교차로)
      if (routeTurnAt(o.at + 20) > 35) continue;                            // 경로가 그 교차로에서 꺾임
      const lanes = lanesData.pats[lanesData.pat[k]] || [];
      const ok = laneOk(lanes, 'S');
      if (!ok.length || ok.length === lanes.length) continue;               // 직진 차로가 없거나 다 직진이면 알려 줄 것이 없음 (버스 칸이 있으면 보임)
      out.push({ at: o.at, k, lanes, ok, M: 'S' });
    }
    out.sort((u, v) => u.at - v.at);
    nav.laneStraight = out;
    return out;
  }
  // 앞쪽 300m 안의 다음 직진 진입부 (다음 회전·갈림 안내 지점보다 앞인 것만. '직진' 안내는 넘어간다).
  // 회전 500m 앞이라도 그보다 가까운 직진 교차로가 있으면 그 교차로부터 (가까운 교차로부터 차례로)
  function nextStraightLane() {
    const list = ensureRouteLanes();
    if (!list.length) return null;
    let limit = Infinity;
    for (let j = nav.gi; j < (nav.guides || []).length; j++) {
      if (turnKind(nav.guides[j]) !== 's') { limit = nav.cum[Math.min(nav.guides[j].i, nav.cum.length - 1)]; break; }
    }
    for (const x of list) {
      const d = x.at - nav.along;
      if (d < -5) continue;
      return d <= LANE_STRAIGHT_SHOW && x.at < limit ? Object.assign({ d }, x) : null;
    }
    return null;
  }
  // 차로 칸은 단속 서랍 맨 위에 (2026-11-16 사용자: '그 섹션 안에서처럼 쭈욱 내려오는 느낌', '네모로 하나하나', '네이버 지도처럼').
  // 회전 500m 앞이면 그 회전의 차로, 아니면 300m 안의 직진 교차로 차로(남은 거리도 칸 오른쪽에)
  function renderLanes(g) {
    const el = $('#laneRow');
    if (!el) return;
    let hit = null;
    if (prefs.lanes && nav.active) {
      hit = forkLane();           // 고속도로 분기 앞 (v153)
      if (!hit) hit = nextStraightLane();   // 가까운 직진 교차로가 먼저
      if (!hit) hit = g && nav.dg != null && nav.dg <= LANE_SHOW ? laneGuide(g) : null;
    }
    // v197: 분기점 장면이 이 분기 단면의 차로를 이미 그렸으면 차로 칸은 숨긴다 (같은 것을 두 번 보이지 않게)
    if (hit && hit.fork && juncState.g && juncState.fork === hit.k) hit = null;
    // v285 (운전자 '내가 가고자 하는 방향만 색상을 칠해줘', 네이버 판교분기점 차로 줄: 오른쪽 셋 중 '구리' 둘만 분홍): 갈 차로 무리가 바로 다시 갈리면
    //   (색깔 유도선 두 갈래) 경로가 가는 갈래 쪽 차로만 갈 차로로. 무리 나누기는 그림과 같게 (왼쪽 ⌊n/2⌋ · 오른쪽 나머지)
    //   같은 갈림점의 차로 칸일 때만 (차로 칸 자리가 유도선 갈라지는 점 200m 안 — 판교분기점 안내 전에 지나는 판교IC 차로 칸에 판교분기점 갈래를 쓰지 않게)
    const claF = hit && hit.fork ? colorLineAhead() : null;
    const sameFork = !!(claF && clSameTurn(claF) && hit.at != null && Math.abs(hit.at - claF.at) <= 200);
    if (hit && sameFork && hit.ok.length >= 2 && g) {
      const two = jxSplit2(g, []), n = hit.ok.length;
      const ok2 = jxRouteGroup(hit.ok, two, [Math.floor(n / 2), n - Math.floor(n / 2)]);
      if (ok2 !== hit.ok) hit = Object.assign({}, hit, { ok: ok2, sub: two.route });
    }
    laneState.hit = hit;
    laneState.rowHit = hit;
    if (!hit) {
      laneState.key = '';
      if (!el.hidden && drawerAnimated() && !drawerKeeps('#laneRow')) startDrawerClose();
      else if (!drawer.closing) el.hidden = true;
      syncDrawer();
      return;
    }
    cancelDrawerClose();
    el.hidden = false;
    el._d = hit.d != null ? hit.d : nav.dg != null ? nav.dg : Infinity;   // 서랍 칸 순서 (v158): 갈림길·직진 교차로는 그곳, 회전 차로는 안내 지점까지
    const box = el;
    // v285: 갈림길 차로 칸의 갈 차로도 그 갈래 색깔 유도선 색(분홍·초록), 없으면 하늘색 그대로 (네이버 판교분기점 차로 줄 분홍 둘)
    const laneCl = sameFork ? (claF.c === 'p' ? 'p' : 'g') : '';
    const key = (hit.fork ? 'f:' : hit.M === 'S' ? 's:' : g.i + ':' + g.t + ':') + hit.k + (hit.sub != null ? ':s' + hit.sub : '') + ':' + laneCl;
    const head = hit.fork || hit.M === 'S';   // 칸 위 머리줄 (분기 차로·직진 교차로)
    if (laneState.key !== key) {
      laneState.key = key;
      // 직진 교차로: 칸 위 머리줄 (왼쪽 '다음 교차로 · 직진', 오른쪽 끝 남은 거리). 칸은 정사각형, 8차로 넘으면 틈을 좁힘
      box.innerHTML = (head ? '<div class="lh"><span>' + (hit.fork ? '갈림길 차로' : '다음 교차로 · 직진') + '</span><b class="ld"></b></div>' : '') +
        '<div class="lt' + (hit.lanes.length >= 8 ? ' many' : '') + '">' +
        hit.lanes.map((m, i) => laneCell(m, hit.ok.indexOf(i) >= 0, hit.M, 'lg')).join('') + '</div>';
      box.classList.toggle('straight', head);
      box.classList.toggle('fork', !!hit.fork);
      box.dataset.lanes = hit.lanes.join('|');
      box.dataset.go = hit.ok.map((i) => i + 1).join(',');
      box.dataset.move = hit.M;
      box.dataset.fork = hit.fork ? '1' : '';
      box.dataset.cl = laneCl;
      const busN = hit.lanes.map((m, i) => (isBusLane(m) ? i + 1 : 0)).filter(Boolean);
      box.dataset.bus = busN.join(',');
      box.setAttribute('aria-label', (hit.M === 'S' ? '직진 ' : '') + hit.lanes.length + '차로 중 ' + hit.ok.map((i) => i + 1).join('·') + '차로' +
        (busN.length ? ', 버스전용 ' + busN.join('·') + '차로' : ''));
    }
    if (head) box.querySelector('.ld').textContent = fmtDist(Math.max(0, hit.fork && nav.dg != null ? nav.dg : hit.d));   // 분기: 다음 안내(분기점)까지
    syncDrawer();
  }
  // ---------- 지도 위 차로 말풍선 (v139, 2026-11-16 사용자 '우리도 이런거 있음 좋겠다' — 네이버 길안내가 다음 회전 교차로에 붙이는
  // 흰 말풍선 [↰][↑][↑][버스]) ----------
  // 다음 회전(좌·우·유턴) 안내의 진입부 자료가 있으면 1km 앞부터 그 교차로 정지선에 말풍선: 갈 차로는 파란 화살표, 나머지 회색,
  // 버스전용차로는 버스 그림. 좌회전·유턴이면 정지선 오른쪽 위, 우회전이면 왼쪽 위 (회전해 나가는 길을 덮지 않게).
  // 자료가 없는 곳(정밀도로지도 밖)은 아무것도 안 그린다
  const LANE_TIP_SHOW = 1000;
  // v248 (운전자 '네이버지도 화살표 안내 쟤네는 정사각형인데 우린 약간 세로로 길잖아? 정사각형 쟤네처럼'): 한 말풍선(36px 높이)에 칸을 담던 것을
  // 네이버처럼 차로마다 따로 정사각형 칸(30×30, 틈 3px)으로. 꼬리는 첫(또는 마지막) 칸 밑
  const LANE_TIP = { cell: 30, gap: 3, pad: 0, tail: 7, nose: 15 };
  function laneTipFor(g) {
    if (!prefs.lanes || !nav.active || !g || nav.dg == null || nav.dg > LANE_TIP_SHOW || !LANE_MOVE[turnKind(g)]) return null;
    const hit = laneGuide(g);
    if (!hit) return null;
    const T = LANE_TIP, n = hit.lanes.length, w = n * T.cell + (n - 1) * T.gap + 2 * T.pad, h = T.cell + 2 * T.pad + T.tail;
    const left = hit.M === 'R';
    const html = '<div class="lanetip' + (left ? ' tip-l' : '') + '" style="width:' + w + 'px">' +
      hit.lanes.map((m, i) => laneCell(m, hit.ok.indexOf(i) >= 0, hit.M, 'tl')).join('') + '</div>';
    return { key: g.i + ':' + g.t + ':' + hit.k, lat: lanesData.lat[hit.k], lng: lanesData.lng[hit.k], html, w, h,
      ax: left ? w - T.nose : T.nose, ay: h };
  }
  function renderLaneTip(g) { if (mapA && mapA.setLaneTip) mapA.setLaneTip(laneTipFor(g)); }
  // 테슬라 모드에서 단속 경고 묶음을 길안내 패널(없으면 검색 버튼) 바로 밑에 붙이고,
  // 위쪽 버튼(야간·전체화면·설정)은 그 패널(또는 검색 버튼) 바로 오른쪽에 붙인다
  function placeAlerts() {
    const app = $('#app');
    if (!app.classList.contains('tesla')) return;
    const base = app.getBoundingClientRect();
    const setVar = (k, px) => { const v = Math.round(px) + 'px'; if (app.style.getPropertyValue(k) !== v) app.style.setProperty(k, v); };
    const np = $('#navPanel'), sb = $('#searchBtn');
    // 안내 패널(맨 밑 '안내 종료' 줄)과 그 밑 경고 사이를 조금 띄운다 (2026-11-14: 너무 붙어 보임)
    // 단속 서랍은 패널 바로 밑에 붙는다. 그 밑의 다음 단속 등은 서랍 아래 여백(14px)+간격(8px)만큼 떨어진다
    // v300 (운전자 '목적지 설정 안 하고 과속단속이나 안내가 나왔을 때 … 평소에는 위로 보이다가 터치하면서 목적지 검색이 나오면 슬라이드로 밑으로'):
    //   길안내가 아니면 경고 묶음은 맨 위(검색 버튼 자리)에 두고, 터치로 검색 버튼이 보이는 동안만 CSS 가 그 밑으로 미끄러뜨린다(al-free · chrome-on)
    setVar('--tl-top', !np.hidden ? np.getBoundingClientRect().bottom - base.top : 14);
    app.classList.toggle('al-free', np.hidden);
    const anchor = !np.hidden ? np : !sb.hidden ? sb : null;
    if (anchor) {
      const r = anchor.getBoundingClientRect();
      setVar('--tc-left', r.right - base.left + 8);
      setVar('--tc-top', r.top - base.top);
    }
    if (!np.hidden) {   // v263 칩: 카드 오른쪽 8px, 위쪽 버튼 줄(30px) 밑
      const r = np.getBoundingClientRect();
      setVar('--chip-left', r.right - base.left + 8);
      setVar('--chip-top', r.top - base.top);
      // 아래 띠(남은 거리·도착·안내 종료): 왼쪽 칸(안내 카드·서랍)과 오른쪽 아래 주행 기록 카드 사이 가운데 — 서랍이 길어도(분기점 그림 + 하이패스) 겹치지 않게
      const tr = $('.trip'), trl = tr && tr.offsetWidth ? tr.getBoundingClientRect().left - base.left : base.width;
      const L = r.right - base.left + 10, R = trl - 10;
      setVar('--nb-left', (L + R) / 2);
      setVar('--nb-max', Math.max(180, R - L));
    }
  }

  // 지도 왼쪽 세로 막대: 맨 아래 출발, 맨 위 도착으로 고정. 내 차 점이 올라가고, 지나온 만큼 막대가 줄어든다.
  // 색은 지도 경로선과 같다: 교통 정보 없음 파랑, 원활 초록, 서행 주황, 정체 빨강.
  // 재탐색해도 출발점은 그대로 (전체 = 지금까지 달린 거리 + 남은 거리).
  function renderStrip() {
    const el = $('#routeStrip');
    if (!nav.active || !nav.pts || !nav.route) { el.hidden = true; return; }
    el.hidden = false;
    const along = nav.along, total = nav.total, rem = Math.max(0, total - along);
    const done = Math.max(0, state.odo - (nav.odo0 != null ? nav.odo0 : state.odo));
    const whole = Math.max(1, done + rem);
    const p = Math.min(100, done / whole * 100); // 지나온 비율 (아래에서부터)
    const remMs = nav.route.duration * (rem / Math.max(1, total));
    $('#rsRemain').textContent = fmtDist(rem);
    $('#rsEta').textContent = hhmm(new Date(Date.now() + remMs)) + ' 도착';
    // 색 막대는 내 차(p%)부터 도착(100%)까지만 그린다. 그 안의 위치는 남은 거리 기준 비율
    const left = Math.max(1, rem);
    const at = (x) => (x - along) / left * 100;
    const last = nav.cum.length - 1;
    const runs = [];
    (nav.route.sections || []).forEach((s) => {
      const color = trafficColor(s);
      if (!color || !Number.isFinite(s.i) || !Number.isFinite(s.n)) return;
      const lo = Math.max(nav.cum[Math.min(s.i, last)], along);
      const hi = Math.min(nav.cum[Math.min(s.i + Math.max(1, s.n) - 1, last)], total);
      if (hi > lo) runs.push([at(lo), at(hi), color]);
    });
    runs.sort((a, b) => a[0] - b[0]);
    const base = ROUTE_BASE, stops = [];
    let pos = 0;
    runs.forEach(([p0, p1, c]) => {
      if (p0 > pos) stops.push(base + ' ' + pos.toFixed(1) + '%', base + ' ' + p0.toFixed(1) + '%');
      stops.push(c + ' ' + Math.max(p0, pos).toFixed(1) + '%', c + ' ' + p1.toFixed(1) + '%');
      pos = Math.max(pos, p1);
    });
    if (pos < 100) stops.push(base + ' ' + pos.toFixed(1) + '%', base + ' 100%');
    const bar = $('#rsBar');
    bar.style.background = 'linear-gradient(to top, ' + stops.join(', ') + ')';
    bar.style.bottom = p.toFixed(2) + '%';
    $('#rsMe').style.bottom = p.toFixed(2) + '%';
  }

  function renderNav() {
    renderToll();
    renderJunction();
    setJxTime();   // v275: 분기 그림이 뜬 동안은 네이버식 배치 (그다음 안내·휴게소를 칩으로 돌리기 전에 정한다)
    renderNavPanel();
    orderAlerts();
    placeAlerts(); // 안내 패널 높이가 바뀌면 그 밑의 단속 경고도 따라 움직인다
    checkTripCover();
    fitColumn();
  }
  // ---------- v275: 왼쪽 칸은 화면 밑으로 넘치지 않는다 + 분기 그림 때 네이버식 배치 ----------
  // 운전자 사진 (2026-11-27 수원신갈IC 160m, '이렇게 나와 버려 제일 좋은 방법 조금 변경해봐'): 테슬라 브라우저는 주소창·차 화면 때문에 638px 보다
  //   짧아서, 안내 카드 + 분기 그림 + 속도 띠 + 단속 카드 + 하이패스 칸이 화면 밑으로 넘쳐 하이패스 차로 번호가 출처 글자 밑에 잘렸다.
  // (1) 분기 그림이 뜬 동안(jx-time): 네이버처럼 안내 카드는 한 줄(목적지 줄 숨김), 그다음 안내·휴게소·하이패스는 카드 옆 칩,
  //     그림은 카드 바로 밑, 지금 속도·단속은 오른쪽 배지, '잘못된 정보 신고' 숨김
  // (2) 어느 때든 왼쪽 칸이 화면(innerHeight) 밑 출처 줄에 닿으면 차례로 접는다: 신고 버튼 → 하이패스 칸을 칩으로 → 단속 카드를 오른쪽 배지로
  //     → 속도 띠를 오른쪽 배지로 → 다음 단속·과속방지턱·주의 표지 줄 → 목적지 줄 → 구간단속 칸(속도 배지에 구간 제한). 넉넉해지면(16px) 거꾸로 편다
  // v286: '제보' 버튼은 왼쪽 칸에서 왼쪽 아래 모서리로 옮겨 접지 않는다 (부모 세션 '버튼을 숨기기 전에 카드를 먼저 접을 것') — 'fo-report' 뺌
  const FOLD_STEPS = ['fo-toll', 'fo-cam', 'fo-speed', 'fo-small', 'fo-dest', 'fo-sec'];
  const FOLD_SLACK = 16, COL_FLOOR = 24;   // 화면 맨 밑 출처 줄(지도 저작권 글자) 높이만큼 비운다
  const lay = { k: 0, busy: false, chipBase: [], tollNoLanes: '' };
  function setJxTime() {
    const app = $('#app');
    const on = app.classList.contains('tesla') && !!nav.active && !$('#juncCard').hidden;
    if (app.classList.contains('jx-time') !== on) app.classList.toggle('jx-time', on);
  }
  const jxTime = () => $('#app').classList.contains('jx-time');
  // 왼쪽 칸의 원래 바닥 (서랍이 내려오는 중이어도 다 내려온 높이로 잰다)
  function colBottom() {
    const al = $('.alerts'), np = $('#navPanel');
    let y = al.getBoundingClientRect().top, n = 0, pend = 0;
    for (const el of al.children) {
      let h = 0, mb = 0;
      if (el.id === 'camDrawer') { if (DRAWER_ITEMS.some(drawerShows)) { h = el.querySelector('.cd-in').offsetHeight; mb = 14; } }
      else if (el.getClientRects().length) h = el.offsetHeight;
      if (h > 0) { y += pend + (n ? 8 : 0) + h; pend = mb; n++; }
    }
    return Math.max(y, np.hidden ? 0 : np.getBoundingClientRect().bottom);
  }
  function applyFold(k) {
    const app = $('#app');
    FOLD_STEPS.forEach((c, i) => { if (app.classList.contains(c) !== i < k) app.classList.toggle(c, i < k); });
  }
  function fitColumn() {
    const app = $('#app');
    if (lay.busy) return;
    lay.busy = true;
    try {
      if (!app.classList.contains('tesla')) { applyFold(0); lay.k = 0; app.classList.remove('jx-time'); $('#sideBadge').hidden = true; return; }
      // 보이는 화면 바닥 (테슬라 브라우저의 innerHeight; 앱 칸이 더 짧으면 앱 칸) − 출처 줄
      // v282: 길안내 중에는 맨 밑에 붙은 아래 띠(--dock-h) 위에서 끝난다
      const nb = $('#navBar'), dock = app.classList.contains('docked') && nb && nb.offsetHeight ? nb.offsetHeight : 0;
      // v286: 왼쪽 아래 '제보'·'의견' 버튼 위 8px 에서 끝난다 (왼쪽 칸과 가로로 겹치는 자리)
      let cTop = Infinity;
      for (const q of ['#camMissBtn', '#fbBtn']) { const e = $(q); if (e && !e.hidden && e.getClientRects().length && getComputedStyle(e).display !== 'none') cTop = Math.min(cTop, e.getBoundingClientRect().top); }
      const limit = Math.min(Math.min(window.innerHeight, app.getBoundingClientRect().bottom) - COL_FLOOR - dock, cTop - 8);
      let k = Math.min(lay.k, FOLD_STEPS.length);
      // v289: 배지가 왼쪽 서랍 안 칸이 되어 접을 때마다 배지도 다시 그려 그 높이까지 잰다
      const fold = (n) => { applyFold(n); renderMySpeed(); renderSideBadge(); };   // v290: 단속 거리는 속도 칸 안 (그림·접힘에 따라)
      fold(k);
      if (colBottom() > limit) { while (k < FOLD_STEPS.length && colBottom() > limit) fold(++k); }
      else {
        while (k > 0) { fold(k - 1); if (colBottom() <= limit - FOLD_SLACK) k--; else { fold(k); break; } }
      }
      lay.k = k;
      syncDrawer();
      applyChips();
      renderSideBadge();
    } finally { lay.busy = false; }
  }
  window.addEventListener('resize', () => { if (nav.active || camState.target) setTimeout(() => fitColumn(), 0); });
  // 서랍 칸이 지금 보이는지 (접힘 칸은 CSS 가 숨긴다)
  function drawerShows(q) { const e = $(q); return !!e && !e.hidden && getComputedStyle(e).display !== 'none'; }
  // 칩: 그다음 안내·휴게소(renderNavPanel) + 접힌 하이패스 칸. 차에서 가까운 것이 위
  function applyChips() {
    const box = $('#navChips');
    if (!nav.active) { box.hidden = true; return; }
    const tc = tollChip();
    const list = lay.chipBase.concat(tc ? [tc] : []).map((c, i) => [c, i])
      .sort((a, b) => ((Number.isFinite(a[0].d) ? a[0].d : 1e9) - (Number.isFinite(b[0].d) ? b[0].d : 1e9)) || a[1] - b[1]).map((x) => x[0]);
    setChips(box, list);
    box.hidden = !list.length;
    // 하이패스 칩의 차로 번호는 들어갈 때만 (오른쪽 배지·경로 막대에 닿으면 번호 없이)
    const te = tc && box.querySelector('.nchip.toll');
    if (te && tc.lanes && te.getBoundingClientRect().right > chipRightEdge()) { lay.tollNoLanes = tc.lk; applyChips(); }
  }
  function chipRightEdge() {
    const rs = $('#routeStrip');   // v289: 배지는 왼쪽 서랍 안으로 옮겨 칩 오른쪽 끝은 경로 막대만 본다
    if (!rs.hidden && rs.getClientRects().length && getComputedStyle(rs).display !== 'none') return rs.getBoundingClientRect().left - 8;
    return window.innerWidth - 8;
  }
  function tollChip() {
    const app = $('#app'), g = tollState.g, card = $('#tollCard');
    if (!g || card.hidden || !(app.classList.contains('jx-time') || app.classList.contains('fo-toll'))) return null;
    const nums = tollState.nums || [], lk = g.i + ':' + nums.join(','), d = Number.isFinite(card._d) ? card._d : 0;
    const lanes = nums.length > 0 && lay.tollNoLanes !== lk;
    return { k: 't:' + g.i, cls: ' toll', d, lanes, lk,
      html: '<i class="tc-hp">hi-pass</i>' + esc(fmtDist(d)) + (lanes ? '<span class="tc-ln">' + nums.map((n) => '<b>' + esc(String(n)) + '</b>').join('') + '</span>' : '') };
  }
  // 도로 제한속도: 지금 단속·구간 제한, 없으면 같은 도로(경로 구간 이름)에서 마지막으로 본 제한을 3km 까지 (이름을 모르면 1km). 보호구역·의심 카메라는 빼고
  const roadLim = { lim: 0, road: '', odo: 0 };
  function roadLimit() {
    const cur = currentLimit(), tg = camState.target;
    const road = nav.active && nav.pts ? routeRoadAt(nav.seg || 0) : '';
    if (cur && !(tg && (tg.c[6] || tg.flag === 'doubt'))) Object.assign(roadLim, { lim: cur, road, odo: state.odo });
    if (cur) return cur;
    if (roadLim.lim && road === roadLim.road && state.odo - roadLim.odo <= (road ? 3000 : 1000)) return roadLim.lim;
    // 길안내 중이면 같은 경로 구간(도로 이름)에서 앞뒤 3km 안 가장 가까운 과속 카메라의 제한 (카메라는 그 도로의 제한을 지킨다)
    if (road && nav.routeCamList) {
      let best = null;
      for (const x of nav.routeCamList) {
        const gap = Math.abs(x.at - nav.along);
        if (gap > 3000 || (best && gap >= best.gap)) continue;
        const c = x.c;
        if (!isSpeedCam(c) || c[6] || !(c[2] > 0) || camFlag(c)) continue;
        let k = 0;
        while (k < nav.cum.length - 2 && nav.cum[k + 1] < x.at) k++;
        if (routeRoadAt(k) === road) best = { gap, lim: c[2] };
      }
      if (best) return best.lim;
    }
    return null;
  }
  // 단속 배지 (네이버 길안내 배지처럼): 단속 표지 원 + 빨간 거리 띠·종류 띠 + 지금 속도, 구간단속 중이면 구간평균·남은 구간·남은 시간.
  //   분기 그림이 뜬 동안(왼쪽 단속 카드·속도 줄 대신), 또는 접힘으로 단속 카드·속도 줄이 접혔을 때.
  // v289 (운전자 '신호 과속은 왼쪽에서 보여 주는 게 좋고 현재는 게이지 오른쪽에 … 너무 크게 나오는 거 같아서 좀 줄여가지고 왼쪽에 나오게 해 줘'):
  //   오른쪽 경로 막대 옆(v275)이 아니라 왼쪽 서랍 안, 분기 그림 바로 밑 한 줄(그림이 없으면 단속 카드 자리): 속도 · 표지 원 · 거리/종류. 표지 원 76 → 50px.
  //   네이버 가로 화면은 오른쪽 위에 두지만 운전자 말을 따른다. 단속이 없으면(지난 뒤 포함) 속도만 띄우지 않는다 ('지나가면 그냥 … 꺼 줘야')
  function renderSideBadge() {
    const app = $('#app'), el = $('#sideBadge');
    if (!el) return;
    const jx = app.classList.contains('jx-time'), card = $('#camCard'), tg = camState.target, live = camLive(tg);
    // v290 (운전자 '저거 40표지판이랑 과속단속.. 그림도 빼줘'): 단속은 속도 칸 안('제한 40' 밑 '370m · 과속단속')으로 — 이 칸에는 단속 표지·거리 띠·속도를
    //   그리지 않는다. 남은 일은 구간 칸이 접혔을 때(fo-sec) 그 구간평균 · 남은 구간 · 남은 시간 한 줄뿐
    const camOn = false;
    const sec = camState.section;
    const spdOn = false;
    if (!(sec && app.classList.contains('fo-sec'))) { if (!el.hidden) el.hidden = true; return; }
    if (!app.classList.contains('tesla')) { if (!el.hidden) el.hidden = true; return; }
    // 자리: 서랍 안 분기 그림 바로 밑 (그림이 없으면 단속 카드 바로 밑)
    const anchor = jx ? $('#juncCard') : card;
    if (anchor && el.previousElementSibling !== anchor) anchor.after(el);
    const lim = roadLimit();
    const sp = Math.round(state.speedKmh || 0);
    const sign = card.querySelector('.cam-sign');
    const cls = 'sidebadge' + (spdOn ? ' spd' : '') + (camOn ? ' cam' : lim ? ' lim' : '') + (spdOn && lim && isOver(lim) ? ' over' : '') +
      (camOn ? ['mobile', 'signal', 'sigspeed', 'aisign', 'ainum', 'doubt', 'rear', 'rear-after', 'seccam'].filter((c) => card.classList.contains(c)).map((c) => ' c-' + c).join('') : '') +
      (camOn && !live ? ' passed' : '');
    const img = camOn && sign.dataset.img ? sign.dataset.img : '';
    const num = camOn ? $('#camLimit').textContent : sec ? String(sec.limit) : lim ? String(lim) : '';
    const rearAfter = camOn && card.classList.contains('rear-after');
    // v286 (부모 세션 '그림 때 배지도 같은 칸'): 구간단속 중이면 구간평균(노랑) · 남은 구간 · 남은 시간
    let secHtml = '';
    if (sec && app.classList.contains('fo-sec')) {   // 구간 칸(#secCard)이 접혔을 때만 (안 접혔으면 같은 칸이 왼쪽에 그대로 있다)
      const st = sectionStats(sec);
      secHtml = '<div class="sbg-sec' + (st.over ? ' over' : '') + '"><small>구간평균</small><b>' + (st.avg === null ? '-' : Math.round(st.avg)) + '</b>' +
        '<small>남은 구간</small><span>' + esc(st.remain !== null ? fmtDist(st.remain) : fmtDist(st.done)) + '</span>' + (st.minLeft !== null ? '<span>' + mmss(st.minLeft) + '</span>' : '') + '</div>';
    }
    const txt = camOn ? '<div class="sbg-txt">' + (!rearAfter ? '<div class="sbg-dist">' + esc($('#camDist').textContent) + '</div>' : '') +
      '<div class="sbg-kind" data-band="' + esc(rearAfter ? 'black' : card.dataset.band || '') + '">' + esc(rearAfter ? '후면단속 중' : $('#camKind').textContent || $('#camType').textContent) + '</div></div>' : '';
    // v289 (운전자 '속도만 왼쪽으로 표기해주면 될듯'): 지금 속도 → 표지 원 → 거리/종류
    const html = (spdOn ? '<div class="sbg-speed"><b>' + sp + '</b><i>km/h</i></div>' : '') + (num && camOn ? '<div class="sbg-sign"' + (img ? ' style="background-image:' + img.replace(/"/g, '&quot;') + '"' : '') + '>' + (camOn && !img ? '<i class="sbg-ico" aria-hidden="true"></i>' : '') + '<b>' + esc(num) + '</b></div>' : '') +
      txt + secHtml;
    if (el.className !== cls) el.className = cls;
    if (el._h !== html) { el.innerHTML = html; el._h = html; }
    el.setAttribute('aria-label', (spdOn ? '지금 ' + sp + 'km/h' : '') + (num ? ' 제한 ' + num : '') + (camOn ? ' ' + $('#camType').textContent + ' ' + $('#camDist').textContent : ''));
    el.hidden = false;
    // v286: 구간 칸까지 붙은 배지가 왼쪽 아래 '제보'·'의견'이나 맨 밑 아래 띠에 닿으면 남은 구간·시간 줄부터, 그래도 닿으면 구간 칸을 뺀다 (8px 띄움)
    if (secHtml) {
      const base = app.getBoundingClientRect();
      const floors = [$('.fbcorner'), $('#navBar')].filter((e) => e && !e.hidden && e.getClientRects().length && getComputedStyle(e).display !== 'none').map((e) => e.getBoundingClientRect().top);
      const floor = Math.min(base.bottom, ...floors) - 8;
      el.classList.remove('sec-tight', 'sec-none');
      if (el.getBoundingClientRect().bottom > floor) el.classList.add('sec-tight');
      if (el.getBoundingClientRect().bottom > floor) { el.classList.remove('sec-tight'); el.classList.add('sec-none'); }
    }
  }
  // 테슬라 모드: 서랍(분기점 그림·단속·하이패스)이 길어져 왼쪽 아래 주행 기록·나침반에 닿으면 그동안 그 둘을 숨긴다 (글자가 겹치지 않게)
  // v212: 넓은 화면의 큰 속도는 카드 높이(--trip-h) + 18px 위에 둔다 — 카드가 높아져도 숫자가 붙지 않게
  function tripHeight() {
    const tr = $('.trip');
    const h = tr ? Math.round(tr.offsetHeight) : 0;
    if (h > 0 && h !== tripHeight.h) { tripHeight.h = h; $('#app').style.setProperty('--trip-h', h + 'px'); }
    const w = tr ? Math.round(tr.offsetWidth) : 0;   // v282: '의견' 버튼은 카드 왼쪽 10px
    if (w > 0 && w !== tripHeight.w) { tripHeight.w = w; $('#app').style.setProperty('--trip-w', w + 'px'); }
  }
  if (window.ResizeObserver && $('.trip')) new ResizeObserver(() => tripHeight()).observe($('.trip'));
  function checkTripCover() {
    const app = $('#app');
    tripHeight();
    if (!app.classList.contains('tesla')) { app.classList.remove('trip-covered', 'speed-covered'); return; }
    const dr = $('#camDrawer'), fc = $('.fbcorner'), fr = fc ? fc.getBoundingClientRect() : null;   // v263: '의견' 버튼 (v282: 오른쪽 아래, 주행 기록 카드 왼쪽)
    // 서랍 밑에 붙는 다음 단속·과속방지턱·주의 표지 칸도 본다 (2026-11-14: 하이패스 차로 줄로 서랍이 길어지자 '100 14km'가 나침반에 겹침)
    // v282: 가로로 겹치는 것만 (버튼이 오른쪽으로 옮겨 왼쪽 칸과는 보통 겹치지 않는다)
    const lowEls = [dr.classList.contains('open') ? dr : null, $('#camNext'), $('#bumpCard'), $('#signCard'), $('#parkCard'), $('#freeRest')]   // v286: '제보'는 '의견' 옆 같은 모서리
      .filter((e) => e && !e.hidden && e.offsetParent !== null).map((e) => e.getBoundingClientRect());
    const lows = lowEls.map((q) => q.bottom);
    const covered = !!(fr && fr.top > 0) && lowEls.some((q) => q.right > fr.left && q.left < fr.right && q.bottom > fr.top - 6);
    app.classList.toggle('trip-covered', false);   // v263: 주행 기록 카드는 오른쪽 아래라 서랍에 가리지 않는다
    app.classList.toggle('fb-covered', covered);
    // v212: 넓은 화면의 큰 속도(카드 위)까지 내려오면 숫자만 숨긴다
    const sb = $('.speedbox'), sbOn = !!(sb && getComputedStyle(sb).display !== 'none');
    app.classList.toggle('speed-covered', sbOn && lows.length > 0 && Math.max(...lows) > sb.getBoundingClientRect().top - 6);
  }
  const NEXT_ROW_NEAR = 1000, REST_ROW_NEAR = 5000;   // v263: 이보다 멀면 카드 안 줄 대신 오른쪽 칩
  // v269 (운전자 '오른쪽 휴게소가 되게 깜빡깜빡'): 칩 ↔ 카드 줄 바꿈에 문턱을 둔다 — 칩이 되는 것은 문턱 + 10%(1.1km · 5.5km) 넘을 때,
  //   줄로 돌아가는 것은 문턱 밑일 때. 한 번 바뀌면 10초는 그대로. 같은 안내(안내 차례)·같은 휴게소(이름) 안에서만 — 바뀌면 새로 정한다
  const chipHyst = {};
  function chipState(key, ctx, v, down, up) {
    const now = state.fix ? state.fix.t : Date.now();
    let st = chipHyst[key];
    if (!st || st.ctx !== ctx) { st = chipHyst[key] = { ctx, on: v > (down + up) / 2, t: now }; return st.on; }
    if (now - st.t < CHIP_HOLD_MS) return st.on;
    if (st.on && v < down) { st.on = false; st.t = now; } else if (!st.on && v > up) { st.on = true; st.t = now; }
    return st.on;
  }
  // v269: 칩은 한 번 만들면 그 자리에서 글자만 바꾼다 (예전엔 거리 글자가 바뀔 때마다 칩을 모두 새로 만들어 나타나는 움직임이 매번 다시 돌았다 —
  //   5~10km 휴게소는 100m 마다 '9.8km → 9.7km'). 나타나는 움직임(in)은 처음 만들 때 한 번만
  function setChips(box, list) {
    const have = new Map([...box.children].map((el) => [el.dataset.k, el]));
    list.forEach((c, i) => {
      let el = have.get(c.k);
      if (!el) {
        el = document.createElement('span');
        el.dataset.k = c.k;
        el.className = 'nchip in' + c.cls;
        el.addEventListener('animationend', () => el.classList.remove('in'), { once: true });
      } else {
        have.delete(c.k);
        const cls = 'nchip' + c.cls + (el.classList.contains('in') ? ' in' : '');
        if (el.className !== cls) el.className = cls;
      }
      if (el._h !== c.html) { el.innerHTML = c.html; el._h = c.html; }
      if (box.children[i] !== el) box.insertBefore(el, box.children[i] || null);
    });
    have.forEach((el) => el.remove());
  }
  function renderNavPanel() {
    const p = $('#navPanel');
    renderStrip();
    $('#nbMeta').hidden = !nav.active;
    $('#navBar').classList.toggle('on', !!nav.active);
    // v282 (운전자 '가운데 떠있는걸 독바처럼 좀 내리는게'): 길안내 중 아래 띠는 화면 맨 밑에 붙은 한 줄 — 출처·주행 기록·의견·왼쪽 칸 바닥이 그 위로
    if ($('#app').classList.contains('docked') !== !!nav.active) { $('#app').classList.toggle('docked', !!nav.active); placeBackMe(); }
    if (!nav.active) { p.hidden = true; $('#searchBtn').hidden = false; $('#navChips').hidden = true; renderLanes(null); renderLaneTip(null); return; }
    p.hidden = false;
    $('#searchBtn').hidden = true;
    // 맨 위 목적지 줄 (경유지가 있으면 오른쪽에 작게)
    // v263 (운전자 '기흥역엘리시아트윈… 경유 경기도 성남시 수정…' 둘 다 잘림): 경유지가 있으면 맨 위 줄 = 경유지(주황 '경유' 표), 밑에 작게 최종 목적지
    const via0 = nav.via && nav.via[0] ? nav.via[0].name : '';
    $('#navDestName').textContent = via0 || (nav.dest ? nav.dest.name : '');
    $('#navDestVia').textContent = via0 && nav.dest ? '도착 ' + nav.dest.name : '';
    $('#navDestTag').hidden = !via0;
    $('#navPanel .navdest').classList.toggle('has-via', !!via0);
    const g = nav.next;
    renderTurnArrow();
    renderRest();
    renderParkGoal();
    // v118 (2026-11-15 주행 중 요청 '터널을 위로 올려 주고, 직진 그다음 터널이면 그냥 터널까지 몇 km 남았는지'):
    //   지금 안내가 직진(직진·직진 지하차도·직진 고가)인데 터널 안이거나 그 전에 터널이 있으면, 안내 줄을 터널로
    //   ('터널 출구까지 680m' + 지나온 만큼 초록 막대 / '남한터널까지 1.2km'). 작은 터널 줄은 숨긴다. 회전·갈림길은 그대로.
    //   직진 지하차도 진입(56)만 있으면 터널 아이콘 + 'OO지하차도까지'
    const kind0 = g ? turnKind(g) : 'goal';
    const straight0 = kind0 === 's' || kind0 === 'under_s' || kind0 === 'over_s';
    const ta0 = straight0 ? tunnelAhead() : null;
    const tnMain0 = !!(ta0 && (ta0.inside || nav.dg == null || ta0.d < nav.dg));
    // v133 휴게소를 위로: 다음 휴게소가 3km 안이고 지금 안내 지점보다 가깝고, 그 안내가 1km 넘게 남았을 때만(회전이 급하면 회전이 위).
    // 터널 줄 올리기와 같은 규칙: 더 가까운 것이 위 (터널 안이거나 터널이 더 가까우면 터널)
    const rs = restState.next;
    const restMain = !!(rs && rs.d <= REST_TOP && nav.dg != null && rs.d < nav.dg && nav.dg > 1000 &&
      !(tnMain0 && (ta0.inside || ta0.d <= rs.d)));
    const tnMain = tnMain0 && !restMain;
    const tunnelStep = !tnMain && !restMain && !!g && g.t === 56;
    // v124: 직진 고가차도 진입(55)도 지하차도처럼 고가 그림 + 'OO고가차도까지' (네이버 지도 '고가도로로 진입')
    const overStep = !tnMain && !restMain && !!g && g.t === 55;
    const underName = (n) => /지하차도|지하도로|언더패스|지하도/.test(n || '');
    const turnRow = p.querySelector('.turn');
    turnRow.classList.toggle('tn-main', tnMain);
    turnRow.classList.toggle('rest-main', restMain);
    if (restMain) $('#restCard').hidden = true;   // 위 안내 줄이 휴게소면 밑 파란 줄은 숨김
    turnRow.style.setProperty('--tnp', tnMain && ta0.inside ? Math.round(Math.max(0, Math.min(1, ta0.p)) * 100) + '%' : '0%');
    // 산 터널은 터널 그림, 지하차도는 지하차도 입구 그림(초록 경로선), 고가는 고가 그림
    // v209: 다음 안내가 목적지면 거리는 건물까지(경로 끝 + 건물까지 남은 길), 아이콘은 건물 쪽 (곧은 화살표 옆 핀)
    const toGoal = !restMain && !tnMain && !tunnelStep && !overStep && (!g || (iconKind(g) === 'goal' && g.t !== 87 && !/경유지/.test(g.s || '')));
    const goalIco = toGoal ? goalSideIco(nav.goalSide) : null;
    $('#turnIcon').innerHTML = restMain ? REST_SIGN : tunnelStep || (tnMain && underName(ta0.t.name)) ? (pickImg('under_s', 'ti') || pickImg('tunnel', 'ti tn-ai') || TUNNEL_ICON)
      : tnMain ? (pickImg('tunnel', 'ti tn-ai') || TUNNEL_ICON) : overStep ? ico('over_s') : goalIco || ico(g ? iconKind(g) : kind0);
    $('#turnDist').textContent = fmtDist(Math.max(10, (restMain ? rs.d : tnMain ? ta0.d : nav.dg != null ? nav.dg : nav.total) + (toGoal ? nav.leg || 0 : 0)));   // '0m' 대신 최소 10m (음성과 같게)
    if (restMain) {
      $('#turnText').textContent = rs.name;
    } else if (tnMain) {
      $('#turnText').textContent = (ta0.t.name || '터널') + (ta0.inside ? ' 출구까지' : '까지');
    } else if (g && g.t === 121) {
      // 톨게이트: 다른 내비처럼 통행료를 굵게 앞에 ('800원 하남톨게이트'), 아이콘은 TG 표지 (2026-11-14 요청)
      const p = tollParts(g), fee = fareText(p.fare);
      $('#turnText').innerHTML = (fee ? '<b class="tt-fare">' + esc(fee) + '</b>' : '') + esc(p.name);
    } else if (tunnelStep || overStep) {
      // v140 (2026-11-16 '송파지하차도에서 '성남, 가락시장역' 방면으로 지하차도 진입': 네이버는 '1.6km 가락시장역', 우리는 '송파지하차도까지'):
      // 방면이 있으면 다른 안내 줄처럼 방면 이름을 보여 준다 (지하차도·고가 그림이 이미 무엇인지 알려 준다). 방면이 없으면 예전처럼 'OO지하차도까지'
      const m = /^(.*?)에서\s/.exec(String(g.s || ''));
      const dm = /'([^']+)'\s*방면/.exec(String(g.s || ''));
      const d = dm ? dirNames(dm[1]) : [];
      $('#turnText').textContent = d.length ? d.join(', ') + ' 방면' : (m ? m[1] : tunnelStep ? '지하차도' : '고가차도') + '까지';
    } else {
      $('#turnText').textContent = (g ? guideText(guideSentence(g), mainStraight(g)) : nav.dest.name) + (toGoal && SIDE_WORD[nav.goalSide] ? ' · ' + SIDE_WORD[nav.goalSide] : '');
    }
    // v248 '비보호' 표: 안내 줄 오른쪽 위 (운전자 '우리는 비보호를 여기다가 써줘도 좋을 거 같아'). 표가 있으면 글에서는 '비보호'를 뺀다 ('좌회전 · 양재대로 방면')
    const unprot = !!g && !restMain && !tnMain && /비보호/.test(String(g.s || ''));
    $('#turnBadge').hidden = !unprot;
    if (unprot) $('#turnText').textContent = $('#turnText').textContent.replace(/비보호\s*/g, '');
    renderLanes(tnMain ? null : g);   // 회전 500m 앞부터 차로 칸 (정밀도로지도가 있는 곳만)
    renderLaneTip(g);                 // 지도 위 다음 회전 교차로 말풍선 (1km 앞부터)
    // 그다음 칸: 이번 회전을 하고 나서 무엇이 얼마 뒤에 오는지 (거리는 이번 안내 지점 → 그다음 안내 지점).
    //   그다음이 회전이면 네이버 지도처럼 그 회전 아이콘 + 거리만 '↰ 1.2km' (2026-11-14: '직진 … 좌회전'처럼 풀어 쓰지 않음)
    //   그다음이 목적지면 연한 빨강 바탕에 빨간 핀 + '20m', 경유지면 주황 (2026-11-14: '도착' 글자는 빼고 핀·바탕색으로만 구분)
    // v133: 위 줄이 휴게소면 그다음 칸은 지금 안내 (거리 = 휴게소 진입로 → 그 안내 지점, 네이버 '휴게소 3km' 밑 'TG 3.9km' 처럼)
    // v158 (2026-11-17 20:04 이배재터널 안 '1.8km 좌회전' 밑에 '370m 터널 출구까지', 그 밑 '↗ 230m' — 운전자 '가까운 순서가 위로 올라오기로 했는데'):
    //   230m 는 좌회전 지점부터 잰 거리(차에서는 2.0km)라 순서는 맞았지만 기준이 달라 거꾸로 보였다. 거리는 네이버처럼 위 안내 지점부터 재고
    //   ('휴게소 3km' 밑 'TG 3.9km' 도 휴게소부터), 기준을 옆에 작게 쓴다: '230m 좌회전 후'. 위 줄이 터널이면 터널 출구부터 ('터널 지나')
    const g2 = restMain ? g : g ? nav.guides[nav.gi + 1] : null;
    const nn = $('#nextTurn');
    nn.hidden = !g2;
    // v263 (운전자 '3.4km 남았는데 이어서 230m 우회전은 필요 없다'): 지금 안내가 NEXT_ROW_NEAR 보다 멀면 그다음 안내는 카드 오른쪽 칩으로
    // v275: 분기 그림이 뜬 동안은 가까워도 칩 (안내 카드는 한 줄)
    const nextChip = !!g2 && !restMain && !tnMain && nav.dg != null && (chipState('next', String(nav.gi) + '|' + (nav.route && nav.route.distance), nav.dg, NEXT_ROW_NEAR, NEXT_ROW_NEAR * 1.1) || jxTime());
    const chips = [];
    if (g2) {
      const last = nav.cum.length - 1;
      const g2at = nav.cum[Math.min(g2.i, last)] - nav.along;   // 차에서 그다음 안내 지점까지 (줄 순서에 쓴다)
      const tnOut = tnMain ? (ta0.inside ? ta0.d : Math.max(ta0.d, ta0.t.s1 - nav.along)) : 0;
      const gap = restMain ? Math.max(0, nav.dg - rs.d) : tnMain ? Math.max(0, g2at - tnOut) : Math.max(0, nav.cum[Math.min(g2.i, last)] - nav.cum[Math.min(g.i, last)]);
      nn._d = restMain ? nav.dg : g2at;
      $('#nextAfter').textContent = restMain ? '휴게소 지나' : tnMain ? '터널 지나' : afterWord(g, tunnelStep, overStep);
      nn.setAttribute('aria-label', '그다음 안내 · ' + $('#nextAfter').textContent + ' ' + fmtDist(gap));
      const k2 = turnKind(g2);
      const isVia = g2.t === 87 || /경유지/.test(g2.s || '');
      const isGoal = !isVia && (k2 === 'goal' || k2 === 'via');
      nn.classList.toggle('goal', isGoal);
      nn.classList.toggle('via', isVia);
      if (isGoal || isVia) {
        // v209: 목적지면 건물 쪽 아이콘(곧은 화살표 옆 핀)과 건물까지 거리
        $('#nextIcon').innerHTML = (isGoal && goalSideIco(nav.goalSide)) || pinIco(isVia);
        $('#nextDist').textContent = fmtDist(gap + (isGoal ? nav.leg || 0 : 0));
      } else {
        $('#nextIcon').innerHTML = ico(iconKind(g2));
        $('#nextDist').textContent = fmtDist(gap);
      }
      // v246 '이어서' 줄: 이번 회전 뒤 300m 안에 또 회전 (휴게소·터널 줄이 위에 있을 때는 예전 그대로)
      const ch = !restMain && !tnMain && !isGoal && !isVia ? soonChain(g) : [];
      const soon = ch.length > 0 && ch[0].g === g2;
      nn.classList.toggle('soon', soon);
      $('#nextLead').hidden = !soon;
      const nc = $('#nextChain');
      if (soon) {
        const c2 = ch[1];
        $('#nextAfter').textContent = c2 ? '' : ch[0].act;   // 둘째 칸이 있으면 화살표·거리만 (글자가 잘린다)
        nc.hidden = !c2;
        nc.innerHTML = c2 ? '<i class="nc-sep" aria-hidden="true">›</i><span class="nexticon">' + ico(iconKind(c2.g)) + '</span><b>' + fmtDist(c2.gap) + '</b>' : '';
        nn.setAttribute('aria-label', '이어서 ' + fmtDist(ch[0].gap) + ' ' + ch[0].act + (c2 ? ', 다시 ' + fmtDist(c2.gap) + ' ' + c2.act : ''));
      } else { nc.hidden = true; nc.innerHTML = ''; }
      if (nextChip) {
        // 운전자 (2026-11-26): '50m 우회전 그다음 150m 좌회전이면 50 이 첫째, 150 이 둘째, 휴게소 21km 가 셋째' — 가까운 순서대로 위에서부터,
        //   하나가 지나가면 밑의 것이 올라온다
        nn.hidden = true;
        chips.push({ k: 'n:' + g2.i, cls: isGoal ? ' goal' : '', d: nn._d, html: '<span class="nexticon">' + $('#nextIcon').innerHTML + '</span>' + esc($('#nextDist').textContent) });
        const c2 = soon ? ch[1] : null;
        if (c2) chips.push({ k: 'n:' + c2.g.i, cls: '', d: nn._d + c2.gap, html: '<span class="nexticon">' + ico(iconKind(c2.g)) + '</span>' + esc(fmtDist(c2.gap)) });
      }
    }
    // 휴게소: REST_ROW_NEAR 안이면 카드 안 파란 줄, 더 멀면 칩 (위 큰 줄이 휴게소일 때는 그대로). v275: 분기 그림 때는 칩
    if (rs && !restMain && (chipState('rest', rs.name, rs.d, REST_ROW_NEAR, REST_ROW_NEAR * 1.1) || jxTime())) {
      $('#restCard').hidden = true;
      chips.push({ k: 'r:' + rs.name, cls: ' rest', d: rs.d, html: REST_SIGN + esc(fmtDist(rs.d)) });
    }
    lay.chipBase = chips;
    applyChips();   // v275: 접힌 하이패스 칩과 함께, 가까운 순서로
    const remain = nav.remain != null ? nav.remain : nav.total;
    const remMs = nav.route.duration * (remain / Math.max(1, nav.total));
    renderTunnel();
    if (tnMain) $('#tunnelRow').hidden = true;   // v118: 안내 줄이 터널을 보여 주면 작은 터널 줄은 숨김
    renderColorLine();                           // v162 노면 색깔 유도선
    // 가까운 것이 위로 (v109 터널 줄 → v158 모든 줄): 그다음 안내·터널·휴게소·주차장 입구 줄을 차에서부터 잰 거리 순서로
    $('#restCard')._d = rs ? rs.d : Infinity;
    $('#parkGoal')._d = remain;
    const clFirst = placeColorRow();   // v207: 같은 갈림이면 맨 위 (거리 순서에서 뺀다)
    orderByDist([[nn], [clFirst ? null : $('#colorRow')], [$('#tunnelRow')], [$('#restCard')], [$('#parkGoal')]]);
    $('#navRemain').textContent = fmtDist(remain + (nav.leg || 0));   // v209: 건물까지
    $('#navTime').textContent = fmtMin(remMs);
    $('#navEta').textContent = hhmm(new Date(Date.now() + remMs)) + ' 도착';   // 오른쪽 막대·경로 카드와 같은 순서
    // v263: 아래 가운데 띠에도 (테슬라 모드는 카드 안 줄을 숨기고 여기만)
    $('#nbRemain').textContent = $('#navRemain').textContent;
    $('#nbTime').textContent = $('#navTime').textContent;
    $('#nbEta').textContent = $('#navEta').textContent;
  }

  // 주행 중 배율: 17 이 기본, 시속 100km 넘으면 16.
  // 2026-11-14 요청('건물이 보일 만큼 가까이 보는 건 도착하는 건물에 가까워질 때, 가는 중 회전마다 할 필요는 없다'):
  // 예전에는 시속 60km 아래와 회전 300m 앞에서 18 로 당겼다. 이제 18 은 목적지까지 남은 길 300m 안에서만
  const zoomCtl = { last: 0, manualUntil: 0, stillSince: 0 };
  const ZOOM_ARRIVE_M = 300;
  const speedZoom = (v) => (v <= 100 ? 17 : 16);
  function autoZoom(f) {
    const v = state.speedKmh;
    if (v >= 5) zoomCtl.stillSince = 0;
    else if (!zoomCtl.stillSince) zoomCtl.stillSince = f.t;
    if (!state.following || !mapA || nav.preview || f.t < zoomCtl.manualUntil) return;
    if (f.t - zoomCtl.last < 4000) return;
    const cur = mapA.getZoom();
    let z;
    if (nav.active && nav.remain != null && nav.remain < ZOOM_ARRIVE_M) z = 18;
    else if (v >= 5) {
      z = speedZoom(v);
      // 경계 속도 근처에서는 줌이 오락가락하지 않게 지금 단계를 유지
      const edge = Math.min(z, cur) === 16 ? 100 : 60;
      if (cur >= 16 && cur <= 18 && Math.abs(z - cur) === 1 && Math.abs(v - edge) < 4) z = cur;
    } else if (f.t - zoomCtl.stillSince >= 10000) z = 17; // 10초 넘게 서 있으면
    else return;
    if (z !== cur) { zoomCtl.last = f.t; mapA.setZoom(z); }
  }
  // +/- 버튼·두 손가락·휠로 바꾼 배율은 2분 동안 자동 줌(속도·도착 300m)이 덮어쓰지 않는다.
  // v174 (2026-11-20 카페 시험자 '목적지 설정 후에는 인·아웃이 제대로 안 됩니다'): 예전엔 30초 뒤 자동 줌이 17 로 되돌렸다
  const MANUAL_ZOOM_MS = 120000;
  function manualZoom(d) {
    if (!mapA) return;
    mapA.zoomBy(d);
    zoomCtl.manualUntil = (state.fix ? state.fix.t : Date.now()) + MANUAL_ZOOM_MS;
  }

  // ---------- 현재 도로 이름 ----------
  // ---------- 날씨 (Open-Meteo, 키 없음). 위치는 약 10km 단위로 뭉개서 보낸다. 15분마다 갱신 ----------
  const weather = { at: null, t: 0, busy: false, last: null };
  const WMO = [[0, '맑음'], [2, '구름 조금'], [3, '흐림'], [48, '안개'], [57, '이슬비'], [67, '비'], [77, '눈'], [82, '소나기'], [86, '눈 소나기'], [99, '뇌우']];
  const wmoText = (code) => { for (const [max, t] of WMO) if (code <= max) return t; return ''; };
  // 날씨 아이콘 (애플 날씨처럼 단순한 색 아이콘): 해·달은 노랑, 구름은 흰색, 비·이슬비는 파랑, 눈은 흰 점, 번개는 노랑
  const WX_SUN = '<circle cx="12" cy="12" r="4.2" fill="#ffc83d"/><g stroke="#ffc83d" stroke-width="1.8" stroke-linecap="round"><path d="M12 2.6v2.2M12 19.2v2.2M2.6 12h2.2M19.2 12h2.2M5.4 5.4l1.5 1.5M17.1 17.1l1.5 1.5M5.4 18.6l1.5-1.5M17.1 6.9l1.5-1.5"/></g>';
  const WX_MOON = '<path d="M15.5 3.2a8.6 8.6 0 1 0 5.3 13.1A7 7 0 0 1 15.5 3.2z" fill="#f4e7a1"/>';
  const WX_CLOUD = (y, fill) => '<path transform="translate(0 ' + (y || 0) + ')" d="M7.2 19.2h10.1a4.2 4.2 0 0 0 .4-8.4 5.6 5.6 0 0 0-10.7 1.6A3.4 3.4 0 0 0 7.2 19.2z" fill="' + (fill || '#eef2f7') + '"/>';
  function wxIcon(code, night) {
    const sky = night ? WX_MOON : WX_SUN;
    const small = (s) => '<g transform="translate(-3.4 -3.6) scale(.72)">' + s + '</g>';
    const drops = (n, len) => '<g stroke="#5ab0ff" stroke-width="1.7" stroke-linecap="round">' +
      [8.6, 12.2, 15.8].slice(0, n).map((x) => '<path d="M' + x + ' 19.6l-.9 ' + len + '"/>').join('') + '</g>';
    let g;
    if (code === 0) g = sky;
    else if (code <= 2) g = small(sky) + WX_CLOUD(1.4);
    else if (code === 3) g = WX_CLOUD(-0.6, '#cfd6df');
    else if (code <= 48) g = WX_CLOUD(-3, '#cfd6df') + '<g stroke="#aeb7c2" stroke-width="1.6" stroke-linecap="round"><path d="M5 18h14M7 21h10"/></g>';
    else if (code <= 57) g = WX_CLOUD(-3) + '<g fill="#5ab0ff"><circle cx="8.6" cy="19.8" r="1"/><circle cx="12.4" cy="21.2" r="1"/><circle cx="16" cy="19.8" r="1"/></g>'; // 이슬비
    else if (code <= 67 || (code >= 80 && code <= 82)) g = WX_CLOUD(-3) + drops(3, 2.8);
    else if (code <= 77 || code === 85 || code === 86) g = WX_CLOUD(-3) + '<g fill="#ffffff"><circle cx="8.4" cy="20" r="1.2"/><circle cx="12.2" cy="21.6" r="1.2"/><circle cx="16" cy="20" r="1.2"/></g>';
    else g = WX_CLOUD(-3, '#cfd6df') + '<path d="M12.6 16.2l-2.6 4h2.4l-1.2 3.6 3.6-5h-2.5l1.4-2.6z" fill="#ffc83d"/>'; // 뇌우
    return '<svg class="wxicon" viewBox="0 0 24 24" aria-hidden="true">' + g + '</svg>';
  }
  // 우산 표지 (비 확률 앞): 지붕 + 손잡이 + 빗방울 두 개
  const RAIN_ICON = '<svg class="wxumb" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12a9 9 0 0 1 18 0z" fill="currentColor"/>' +
    '<path d="M12 12v6.5a2 2 0 0 1-4 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  function renderWeather() {
    const w = weather.last, el = $('#weather');
    if (!w) return;
    const p = weather.at || state.fix || DEFAULT_CENTER;
    const night = sunElevation(new Date(), p.lat, p.lng) < -2;
    // 기온 → 날씨 아이콘 → 날씨 글자(테슬라 모드에서는 글자 대신 아이콘만) · 비 확률
    const desc = wmoText(w.code);
    el.innerHTML = '<b>' + Math.round(w.temp) + '°</b><span class="wxi" title="' + esc(desc) + '" aria-label="' + esc(desc) + '">' + wxIcon(w.code, night) +
      '</span><span class="wxt">' + esc(desc) + '</span>' +
      // 비 확률: '비' 글자 대신 우산 표지 + 숫자, 흰 글자 (2026-11-14 요청: 파란 '비 93%' 보다 낫다)
      (w.pp != null ? '<span class="wxsep"> · </span><span class="wxpp' + (w.pp >= 50 ? ' rain' : '') + '" aria-label="비 ' + w.pp + '%">' + RAIN_ICON + w.pp + '%</span>' : '');
    el.hidden = !prefs.weather;
  }
  async function updateWeather(f) {
    if (!prefs.weather || weather.busy) return;
    if (weather.at && f.t - weather.t < 15 * 60000 && haversine(weather.at, f) < 10000) return;
    weather.busy = true;
    weather.at = { lat: f.lat, lng: f.lng };
    weather.t = f.t;
    try {
      // 길안내 서버를 거쳐 받는다 (서버가 위치를 약 10km 단위로 뭉개서 Open-Meteo 에 묻는다)
      const j = await api('/weather', { lat: (Math.round(f.lat * 10) / 10).toFixed(1), lng: (Math.round(f.lng * 10) / 10).toFixed(1) });
      const temp = j.temp, code = j.code, pp = Number.isFinite(j.rain) ? j.rain : null;
      if (!Number.isFinite(temp)) throw new Error('no data');
      weather.last = { temp, code: Number(code) || 0, pp };
      renderWeather();
    } catch (e) {
      weather.t = f.t - 10 * 60000; // 실패하면 5분 뒤 다시
    } finally {
      weather.busy = false;
    }
  }

  const road = { at: null, t: 0, fails: 0, busy: false, name: '' }; // name: 지금 달리는 도로 이름 (카메라 판단에도 씀)
  async function updateRoad(f) {
    if (road.busy) return;
    if (road.fails > 3 && f.t - road.t < 300000) return; // 연속 실패하면 5분 쉬었다 다시 시도
    if (road.at && (f.t - road.t < 15000 || (haversine(road.at, f) < 150 && f.t - road.t < 60000))) return;
    road.busy = true;
    road.at = { lat: f.lat, lng: f.lng };
    road.t = f.t;
    try {
      const j = await api('/reverse', { coords: f.lng.toFixed(6) + ',' + f.lat.toFixed(6) });
      road.fails = 0;
      road.name = j.road || '';
      road.area = j.area || '';
      renderRoadPill(j.road || '', j.area || '');
    } catch (e) {
      road.fails++;
    } finally {
      road.busy = false;
    }
  }

  // ---------- 위치 처리 ----------
  // 아래 가운데 지금 위치 띠 (2026-11-15 요청: 글자를 크게 안 보여 줘도 됨, 잘리면 '…' 대신 천천히 밀어서 보여 주기)
  function renderRoadPill(name, area) {
    const el = $('#roadName');
    const key = name + '|' + area;
    if (el.dataset.k === key) return;
    el.dataset.k = key;
    if (!name && !area) { el.innerHTML = ''; if (!$('#backMe').hidden) placeBackMe(); return; }
    el.innerHTML = '<span class="rn-clip"><span class="rn-in">' + esc(name) + (area ? '<small>' + esc(area) + '</small>' : '') + '</span></span>';
    const clip = el.firstChild, inner = clip.firstChild;
    const over = inner.offsetWidth - clip.clientWidth;
    el.classList.toggle('slide', over > 4);
    if (over > 4) {
      inner.style.setProperty('--rn-shift', -over + 'px');
      inner.style.animationDuration = Math.round(7 + over / 25) + 's';   // 넘친 만큼 느긋하게 (한 번에 25px/초 정도)
    }
    if (!$('#backMe').hidden) placeBackMe();   // 띠 폭이 바뀌면 그 왼쪽 '내 위치로'도 따라간다
  }
  function setGps(kind, text) {
    $('#gpsDot').className = 'dot ' + (kind || '');
    $('#gpsText').textContent = text;
  }

  // ---------- 부드러운 이동 ----------
  // GPS 는 보통 1초에 한 번 온다. 그 사이를 속도·방향으로 예측해 매 프레임 조금씩 움직여 툭툭 끊기지 않게 한다.
  const motion = { cur: null, fix: null, v: 0, hdg: null, raf: 0, last: 0 };
  function mePos() { return motion.cur || state.fix; }
  // 길안내 중 경로 위에 있으면 내 차를 경로(도로) 위에 붙이고, 예측도 직선이 아니라 도로를 따라 한다
  function routePointAt(s) {
    const pts = nav.pts, cum = nav.cum;
    if (!pts || pts.length < 2) return null;
    s = Math.max(0, Math.min(s, nav.total));
    let i = Math.max(0, Math.min(nav.seg, pts.length - 2));
    while (i > 0 && cum[i] > s) i--;
    while (i < pts.length - 2 && cum[i + 1] < s) i++;
    const len = cum[i + 1] - cum[i];
    const r = len > 0 ? (s - cum[i]) / len : 0;
    return { lat: pts[i].lat + (pts[i + 1].lat - pts[i].lat) * r, lng: pts[i].lng + (pts[i + 1].lng - pts[i].lng) * r };
  }
  function motionFix(f, jump) {
    motion.fix = { lat: f.lat, lng: f.lng, t: performance.now() };
    motion.v = state.speedKmh / 3.6;
    motion.hdg = state.heading;
    motion.snap = !!(nav.active && nav.pts && nav.onRoute && nav.snap);   // v174: 경로선 가까이일 때만
    motion.along = nav.along;
    const p = (motion.snap && routePointAt(nav.along)) || f;
    if (jump || !motion.cur || haversine(motion.cur, p) > 150) {
      motion.cur = { lat: p.lat, lng: p.lng };
      if (mapA) { mapA.setMe(p.lat, p.lng); if (state.following) mapA.center(p.lat, p.lng, true); }
    }
    if (!motion.raf) { motion.last = performance.now(); motion.raf = requestAnimationFrame(motionFrame); }
  }
  function motionTarget(now) {
    const fx = motion.fix;
    const dt = Math.min(Math.max(0, (now - fx.t) / 1000), 1.5); // 다음 위치가 늦어도 1.5초까지만 앞질러 예측
    if (motion.snap && nav.pts) {
      const p = routePointAt(motion.along + (motion.v >= 0.5 ? motion.v * dt : 0));
      if (p) return p;
    }
    if (motion.v < 0.5 || motion.hdg === null) return fx;
    const d = motion.v * dt, br = toRad(motion.hdg);
    return { lat: fx.lat + d * Math.cos(br) / 110540, lng: fx.lng + d * Math.sin(br) / (111320 * Math.cos(toRad(fx.lat))) };
  }
  function motionFrame(now) {
    motion.raf = requestAnimationFrame(motionFrame);
    if (now - motion.last < 30) return; // 약 30fps 면 충분히 부드럽고 차량 화면 부담도 적다
    const dt = Math.min((now - motion.last) / 1000, 0.2);
    motion.last = now;
    if (!motion.fix || !motion.cur || !mapA) return;
    const tg = motionTarget(now), cur = motion.cur;
    const dLat = tg.lat - cur.lat, dLng = tg.lng - cur.lng;
    if (Math.abs(dLat) < 1e-7 && Math.abs(dLng) < 1e-7) return; // 멈춰 있으면 지도를 건드리지 않는다
    const k = 1 - Math.exp(-dt / 0.18);
    cur.lat += dLat * k; cur.lng += dLng * k;
    mapA.setMe(cur.lat, cur.lng);
    if (state.following) mapA.center(cur.lat, cur.lng, true);
  }

  // 최근 40~150m 주행 궤적의 방향 변화로 곡률을 잰다 (굽은 길에서 앞쪽 카메라를 찾을 때 씀).
  // 반지름 60m 보다 급한 값은 GPS 흔들림으로 보고 자른다. 멈추면 초기화
  function updateCurvature() {
    if (state.speedKmh < 10 || state.heading === null) {
      if (state.speedKmh < 3) { curv.hist = []; curv.k = 0; }
      return;
    }
    const h = curv.hist;
    h.push({ s: state.odo, hd: state.heading });
    while (h.length > 2 && state.odo - h[0].s > 150) h.shift();
    const ds = state.odo - h[0].s;
    if (ds < 40) return;
    const dh = ((state.heading - h[0].hd) % 360 + 540) % 360 - 180;
    curv.k = Math.max(-1 / 60, Math.min(1 / 60, toRad(dh) / ds));
  }

  // ---------- 주행 기록: 주행마다 거리·시간·속도·과속 위치를 이 차 브라우저에 남긴다 ----------
  // 움직이기 시작하면 주행 시작, 5분 넘게 서 있으면 끝. 새로고침·새 버전으로 바뀌어도 10분 안이면 이어서 쓴다
  const TRIP_GAP = 5 * 60000;
  const tripLog = { cur: null, savedAt: 0 };
  function loadTrips() { try { const a = JSON.parse(store.get('trips') || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  const placeLabel = () => [road.area, road.name].filter(Boolean).join(' ') || '';
  function tripTick(f) {
    if (state.demoTimer) return; // 데모 주행은 기록하지 않는다
    const now = f.t, moving = state.speedKmh >= 8;
    let c = tripLog.cur;
    if (c && now - c.lastMove > TRIP_GAP) { finishTrip(); c = null; }
    if (!c && moving) {
      c = tripLog.cur = { id: now.toString(36), start: now, lastMove: now, odo0: state.odo, drive0: state.driveMs,
        dist: 0, drive: 0, max: 0, from: placeLabel(), to: '', dest: '', events: [] };
    }
    if (!c) return;
    if (moving) c.lastMove = now;
    c.dist = state.odo - c.odo0;
    c.drive = state.driveMs - c.drive0;
    if (state.speedKmh > c.max && state.speedKmh < 250) c.max = Math.round(state.speedKmh);
    const pl = placeLabel();
    if (!c.from && pl) c.from = pl;
    if (pl) c.to = pl;
    if (nav.active && nav.dest) c.dest = nav.dest.name;
    if (now - tripLog.savedAt > 30000) saveCurTrip();
  }
  function saveCurTrip() {
    tripLog.savedAt = state.fix ? state.fix.t : Date.now();
    if (tripLog.cur) store.set('tripCur', JSON.stringify(tripLog.cur));
  }
  function finishTrip() {
    const c = tripLog.cur;
    tripLog.cur = null;
    store.set('tripCur', null);
    if (!c || (c.dist || 0) < 300) return; // 주차장 안에서 조금 움직인 것은 빼고
    const list = loadTrips();
    list.unshift(c);
    store.set('trips', JSON.stringify(list.slice(0, 60)));
  }
  // 과속 같은 일을 지금 주행에 붙인다. 고쳐 쓸 수 있게 그 기록 객체를 돌려준다
  function tripEvent(e) {
    const ev = Object.assign({ t: state.fix ? state.fix.t : Date.now(), place: placeLabel(),
      lat: state.fix ? state.fix.lat : null, lng: state.fix ? state.fix.lng : null }, e);
    const c = tripLog.cur;
    if (c && c.events.length < 100) { c.events.push(ev); saveCurTrip(); }
    return ev;
  }
  // 페이지를 다시 열면: 10분 안에 끊긴 주행은 이어 쓰고(누적 거리 기준을 다시 맞춘다), 오래됐으면 끝난 주행으로 넣는다
  function resumeTrip() {
    let c = null;
    try { c = JSON.parse(store.get('tripCur') || 'null'); } catch (e) { c = null; }
    if (!c) return;
    if (Date.now() - c.lastMove < 10 * 60000) {
      c.odo0 = state.odo - (c.dist || 0);
      c.drive0 = state.driveMs - (c.drive || 0);
      tripLog.cur = c;
    } else {
      tripLog.cur = c;
      finishTrip();
    }
  }
  // 화면의 주행 거리·주행 시간·평균·최고 속도: 새 버전으로 바뀌어도 이어서 센다 (2026-11-14 요청: 업데이트하면 0 이 됐다).
  // 몇 초마다 저장해 두고, 새 버전으로 옮겨 온 것이면(하루 안) 그대로, 그냥 새로고침이면 30분 안일 때만 되살린다
  const TRIPNOW_KEY = 'tripNow';
  let tripNowAt = 0;
  function saveTripNow(force) {
    if (state.demoTimer) return; // 데모 주행 중에는 실제 기록이 따로 보관돼 있다
    const now = Date.now();
    if (!force && now - tripNowAt < 5000) return;
    tripNowAt = now;
    store.set(TRIPNOW_KEY, JSON.stringify({ trip: state.trip, driveMs: state.driveMs, maxKmh: state.maxKmh || 0, odo: state.odo, at: now }));
  }
  function restoreTripNow() {
    let s = null, viaUpdate = false;
    try { s = JSON.parse(store.get(TRIPNOW_KEY) || 'null'); } catch (e) { s = null; }
    try { viaUpdate = sessionStorage.getItem('tnc.updTried') === APP_VERSION; } catch (e) { /* 저장소 막힘 */ }
    if (!s || !(s.at > 0)) return false;
    const age = Date.now() - s.at;
    if (age < 0 || age > (viaUpdate ? 24 * 3600000 : 30 * 60000)) return false;
    state.trip = +s.trip || 0; state.driveMs = +s.driveMs || 0; state.maxKmh = +s.maxKmh || 0; state.odo = +s.odo || 0;
    return true;
  }
  if (!testPage) restoreTripNow();   // resumeTrip 이 누적 거리(odo)를 기준으로 이어 쓰므로 그보다 먼저
  resumeTrip();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { saveCurTrip(); saveTripNow(true); liveSave(true); } });
  window.addEventListener('pagehide', () => { saveCurTrip(); saveTripNow(true); liveSave(true); });

  let lastFixWall = 0;

  // ---------- 놓친 단속 카메라 스스로 알리기 (v117, 2026-11-15 보정동 가는 길 60km 단속 2번 놓침) ----------
  // 운영 서버 기록(/event)에는 원래 위치가 없어 어디서 놓쳤는지 알 수 없었다. 자료에 있는 속도 카메라 20m 안을
  // 경고 없이 지나치면, 그 카메라와 직전 40초 위치·방향 기록을 한 번 올린다 (누를 것 없음, 세션당 5번까지, 7일 보관).
  // 교차로를 가로질러 지난 옆 도로 카메라·반대편 차로용 한 방향 카메라는 빼고 (내 도로 이름과 다르거나 왼쪽 8m 밖)
  const fixLog = [];   // 최근 위치 [시각, 위도, 경도, 정확도, 기기 속도, 기기 방향, 쓴 방향]
  const camMiss = { near: new Map(), sent: 0 };
  const trace1 = [];   // v123: 1초 간격 최근 2분 30초 위치 [시각, 위도, 경도, 속도, 방향] (틀림·놓침 신고용)
  function logFix(f, devH) {
    if (!trace1.length || f.t - trace1[trace1.length - 1][0] >= 1000) {
      trace1.push([f.t, +f.lat.toFixed(6), +f.lng.toFixed(6), Math.round(state.speedKmh || 0), state.heading === null ? null : Math.round(state.heading)]);
      while (trace1.length > 150) trace1.shift();
    }
    fixLog.push([f.t, +f.lat.toFixed(6), +f.lng.toFixed(6), Math.round(f.acc || 0), f.speed == null ? null : +(+f.speed).toFixed(1),
      devH === null ? null : Math.round(devH), state.heading === null ? null : Math.round(state.heading)]);
    while (fixLog.length > 60) fixLog.shift();
  }
  // 최근 궤적이 가리키는 방향: 25m 넘게 떨어진 가장 가까운 과거 위치(12초 안)에서 지금 위치로.
  // 위치가 튄 곳(시속 250km 넘게 건너뜀: 터널 뒤·GPS 튐)을 만나면 거기서 끊고, 마지막 한 걸음의 방향과 30° 넘게 어긋나면 믿지 않는다
  function trackBearing(f) {
    let cur = { lat: f.lat, lng: f.lng, t: f.t }, last = null;
    for (let k = fixLog.length - 1; k >= 0; k--) {
      const e = fixLog[k];
      if (f.t - e[0] > 12000) return null;
      const p = { lat: e[1], lng: e[2] }, step = haversine(p, cur);
      if (step > 70 * Math.max(1, (cur.t - e[0]) / 1000) + 20) return null;
      if (last === null && step >= 4) last = bearing(p, f);
      if (haversine(p, f) >= 25) {
        const tb = bearing(p, f);
        return last !== null && angleDiff(last, tb) <= 30 ? tb : null;
      }
      cur = { lat: p.lat, lng: p.lng, t: e[0] };
    }
    return null;
  }
  // 경로 거리 at 앞뒤(300m 뒤 ~ 400m 앞)에 지하차도·고가차도 진입 안내가 있는지
  const GRADE_SEP = new Set([55, 56, 62, 64, 71, 73]);
  function gradeSepNear(at) {
    const last = nav.cum ? nav.cum.length - 1 : -1;
    if (last < 0) return false;
    return (nav.guides || []).some((g) => GRADE_SEP.has(g.t) && nav.cum[Math.min(g.i, last)] > at - 300 && nav.cum[Math.min(g.i, last)] < at + 400);
  }
  // v365: 가까운(300m 뒤 ~ 400m 앞) 지하차도·고가 진입 안내가 모두 경로 거리 at 보다 5m 넘게 앞에 있는지 — 그 자리는 아직 갈라지기 전이다
  function gradeSepOnlyAhead(at) {
    const last = nav.cum ? nav.cum.length - 1 : -1;
    if (last < 0) return false;
    let any = false;
    for (const g of nav.guides || []) {
      if (!GRADE_SEP.has(g.t)) continue;
      const s = nav.cum[Math.min(g.i, last)];
      if (s <= at - 300 || s >= at + 400) continue;
      if (s < at + 5) return false;
      any = true;
    }
    return any;
  }
  // v264 (keys 2026-11-26, #22322 백현지하차도): 긴 지하차도·고가는 진입 안내 뒤 1km 넘게 이어진다(백현지하차도 진입 1.24km 뒤에 위 일반도로
  //   신호 카메라). 경로 거리 at 바로 앞 안내가 지하차도 진입(56·64·73)이고 1.5km 안이면 카메라 옆을 지나는 지하차도(층 4) 안, 고가 진입
  //   (55·62·71)이면 고가(층 8) 위로 본다. 그 사이에 다른 안내(꺾기·옆길·직진)가 있거나 카메라 바로 뒤 150m 안에서 꺾으면 지상이다
  const UNDER_IN = new Set([56, 64, 73]), OVER_IN = new Set([55, 62, 71]), GRADE_SEP_SPAN = 1500;
  function gradeSepCovers(at, lv) {
    const gs = nav.guides, last = nav.cum ? nav.cum.length - 1 : -1;
    if (!gs || last < 0 || !(lv & 12)) return false;
    let prev = null, prevS = -1e9;
    for (const g of gs) { const s0 = nav.cum[Math.min(g.i, last)]; if (s0 <= at && s0 >= prevS) { prev = g; prevS = s0; } }
    if (!prev || at - prevS > GRADE_SEP_SPAN) return false;
    if (!((lv & 4) && UNDER_IN.has(prev.t)) && !((lv & 8) && OVER_IN.has(prev.t))) return false;
    return !gs.some((g) => { const s0 = nav.cum[Math.min(g.i, last)]; return s0 > at && s0 < at + 150 && !GRADE_SEP.has(g.t); });
  }
  function camMissCheck(f) {
    if (!cams.loaded || !prefs.cams) return;
    const tg = camState.target;
    if (state.speedKmh >= 20) {
      for (const it of camsNear(f.lat, f.lng, 40)) {
        if (!isSpeedCam(it.c) || !camWanted(it.c) || isUserSpot(it.c)) continue;
        let m = camMiss.near.get(it.i);
        if (!m) { m = { minD: 1e9, side: 0, alerted: false }; camMiss.near.set(it.i, m); }
        if (it.d < m.minD) { m.minD = it.d; m.side = sideOf(f, it.c, it.d); m.kmh = Math.round(state.speedKmh); m.hdg = state.heading; m.t = f.t; }
        if (tg && tg.i === it.i) m.alerted = true;
      }
    }
    camMiss.near.forEach((m, i) => {
      const c = cams.rows[i];
      if (!c) { camMiss.near.delete(i); return; }   // 자료가 바뀌었다(다시 받음·시험)
      if (haversine(f, { lat: c[0], lng: c[1] }) < 60) return;
      camMiss.near.delete(i);
      // v161: '틀림'으로 표시한(흐리게·숨김) 카메라를 지나가면 늘 기록한다 (세션당 20번) — 정말 없는지·제한속도가 다른지 다시 보려고
      const fl = camFlag(c, m.hdg);
      if (fl && m.minD <= 30 && (camMiss.flagSent || 0) < 20) {
        camMiss.flagSent = (camMiss.flagSent || 0) + 1;
        const t2 = f.t;
        if (isOp()) report('warn', {
          msg: 'passed flagged camera ' + i, flag: fl, cam: i, lim: c[2], kind: c[3], dir: c[9], flags: c[10] || 0, camRoad: camRoad(c), myRoad: road.name,
          minD: Math.round(m.minD), side: Math.round(m.side), kmhAt: m.kmh, navOn: !!nav.active,
          trace: fixLog.slice(-40).map((e) => [Math.round((e[0] - t2) / 100) / 10].concat(e.slice(1))),
        });
        return;
      }
      // v123: 알린 카메라가 찍는 방향이 지나갈 때 내 진행 방향과 120° 넘게 다르면(반대 방향 카메라를 알린 것) 궤적을 올린다
      if (m.alerted && camHasDir(c) && m.hdg != null && angleDiff(c.eb, m.hdg) > 120 && (camMiss.leftSent || 0) < 5) {
        camMiss.leftSent = (camMiss.leftSent || 0) + 1;
        const t1 = f.t;
        if (isOp()) report('warn', {
          msg: 'opposite camera alerted ' + i, cam: i, eb: c.eb, hdg: Math.round(m.hdg), lim: c[2], kind: c[3], dir: c[9], flags: c[10] || 0, camRoad: camRoad(c), myRoad: road.name,
          minD: Math.round(m.minD), side: Math.round(m.side), kmhAt: m.kmh, navOn: !!nav.active,
          trace: fixLog.slice(-40).map((e) => [Math.round((e[0] - t1) / 100) / 10].concat(e.slice(1))),
        });
        return;
      }
      if (m.alerted || camState.passed.has(i) || camState.saidById.has(i) || m.minD > 20) return;
      // v122: 길안내가 카메라 앞뒤에서 지하차도·고가차도로 들어가면(교차로를 아래·위로 지나감) 그 교차로 신호 카메라는 놓친 게 아니다
      // (2026-11-15 21:46 분당수서로 남행 정자지하차도 앞, 오른쪽 20m 의 60 신호·과속 21198: 지상 교차로로 가는 차로용)
      if (nav.active && isSignalCam(c) && gradeSepNear(nav.along - 60)) return;
      const cr = camRoad(c);
      if (specificRoad(cr) && specificRoad(road.name) && !sameRoad(cr, road.name)) return;   // 가로지른 옆 도로
      if (!camDirOk(c, m.hdg)) return;                                                          // 내 방향이 아니다
      if (m.t && passWhy(c, m)) return;   // v237: 그 카메라의 접근로를 달리지 않음 (꺾어 들어옴·옆 길)
      if (camMiss.sent >= 5) return;
      camMiss.sent++;
      const t0 = f.t;
      if (isOp()) report('warn', {   // v172: 자동 기록(궤적 포함)은 운영자 차만
        msg: 'missed camera ' + i, cam: i, lim: c[2], kind: c[3], dir: c[9], flags: c[10] || 0, camRoad: cr, myRoad: road.name,
        minD: Math.round(m.minD), side: Math.round(m.side), kmhAt: m.kmh, navOn: !!nav.active,
        trace: fixLog.slice(-40).map((e) => [Math.round((e[0] - t0) / 100) / 10].concat(e.slice(1))),
      });
    });
  }

  // ---------- v196 익명 통과 통계 (2026-11-24 운전자 '앞으로 우리 테슬라클러스터 네비 이용자들 지나간곳 모조리 체크해서 과속 단속 체크해줘
  // 신고를 하지 않았더라도 내역도 남겨놓고') ----------
  // 누르지 않아도, 우리 자료의 단속 카메라를 지날 때마다(같은 방향·같은 길·30m 안) 이 차 안에서 경고 카드를 띄웠는지 판정해 한 건으로 남긴다.
  // 경고 판정은 건드리지 않고 camState.target 을 읽기만 한다.
  // 보내는 것: 카메라 번호(카메라 자리 + 찍는 방향 8방위), 경고 카드를 띄운 거리(10m 단위, 0 = 안 띄움), 같은 자리 다른 행을 경고했는지,
  //   일부러 안 알린 카메라인지(제한 모름·'틀림' 표시), 지날 때 속도(5km/h 단위), 제한속도, 길안내 여부, 앱 버전, 한국 날짜.
  // 보내지 않는 것: 차 위치·지나온 길·시각(날짜만)·기기 번호·접속 번호(sid). 3~6분씩 모아 순서를 섞어 보낸다 (카메라를 이어 붙여 길을 되살리지 못하게).
  // 자료에 없는 단속 후보: 시속 60km 넘게 달리다 20km 넘게 갑자기 줄였다 다시 올린 곳(카메라 앞 감속처럼, 시속 40km 아래로는 안 내려감, 곧은 길)인데
  //   400m 안에 우리 카메라가 없고 150m 안에 과속방지턱도 없으면, 약 100m 격자(위도·경도 0.001°)·8방위·감속 폭(5km/h 단위)만 보낸다.
  // 운영자 차(토큰)는 통과마다 카메라 자리·시각·가장 가까웠던 거리·도로 이름도 함께, 경고 없이 지난 곳은 직전 40초 궤적까지 보낸다.
  // 설정 '단속 카메라 알림 통계 보내기'(기본 켬)를 끄면 기록도 전송도 하지 않는다.
  const PASS_R = 30, PASS_LEAVE = 60, PASS_QMAX = 300;
  const passStats = {
    near: new Map(), shown: new Map(), sp: [], q: [], cand: [], op: [], lastCandOdo: -1e9, nextAt: 0, busy: false, inTest: false, opTr: 0,
    post: (body) => {
      const s = JSON.stringify(body);
      return fetch(proxyUrl() + '/pass', { method: 'POST', body: s, headers: authHeaders({ 'Content-Type': 'application/json' }), keepalive: s.length < 60000 });
    },
  };
  const kstDayOf = (t) => new Date(t + 9 * 3600e3).toISOString().slice(0, 10);
  const passKey = (c) => c[0] + ',' + c[1] + '|' + (c.eb != null && c.eb >= 0 ? Math.round(c.eb / 45) % 8 : 'x');
  try {
    const s = JSON.parse(store.get('passQ') || 'null');
    if (s && typeof s === 'object') {
      if (Array.isArray(s.q)) passStats.q = s.q.slice(-PASS_QMAX);
      if (Array.isArray(s.cand)) passStats.cand = s.cand.slice(-30);
      if (Array.isArray(s.op)) passStats.op = s.op.slice(-80);
    }
  } catch (e) { /* 저장소 막힘·깨짐: 빈 함으로 */ }
  function passSave() {
    const n = passStats.q.length + passStats.cand.length + passStats.op.length;
    store.set('passQ', n ? JSON.stringify({ q: passStats.q, cand: passStats.cand, op: passStats.op }) : null);
  }
  function passClear() {
    passStats.q = []; passStats.cand = []; passStats.op = []; passStats.near.clear(); passStats.shown.clear(); passStats.sp.length = 0; passStats.nextAt = 0;
    passSave();
  }
  const passArm = () => { if (!passStats.nextAt) passStats.nextAt = Date.now() + 180000 + Math.random() * 180000; };
  function passTick(f) {
    if (!(prefs.passStats || prefs.routeShare) || !cams.loaded || !prefs.cams || state.demoTimer) { passStats.near.clear(); passStats.sp.length = 0; return; }
    const now = f.t, tg = camState.target;
    // 경고 카드를 띄운 거리 (카메라마다 가장 먼 것)
    if (tg && !tg.after && tg.c) {
      const s = passStats.shown.get(tg.i);
      passStats.shown.set(tg.i, { first: Math.max(tg.first || 0, s ? s.first : 0), t: now });
    }
    passStats.shown.forEach((s, i) => { if (now - s.t > 300000 || now < s.t) passStats.shown.delete(i); });
    if (state.speedKmh >= 8) {
      for (const it of camsNear(f.lat, f.lng, 45)) {
        const c = it.c;
        if (isUserSpot(c) || (!isSpeedCam(c) && !prefs.signalCams && !c.forceWanted)) continue;   // 신고 지점·켜지 않은 신호 전용은 세지 않는다
        const d = Math.min(it.d, haversine(f, camPt(c)));
        let m = passStats.near.get(it.i);
        if (!m) { m = { minD: 1e9, c, t: now }; passStats.near.set(it.i, m); }
        m.seen = now;
        if (d < m.minD) {
          m.minD = d; m.t = now; m.kmh = state.speedKmh; m.hdg = state.heading; m.road = road.name; m.nav = !!nav.active; m.side = sideOf(f, c, it.d);
          m.lvl = passOtherLevel(c);
        }
      }
    }
    passStats.near.forEach((m, i) => {
      const c = cams.rows[i];
      if (c !== m.c) { passStats.near.delete(i); return; }   // 자료가 바뀌었다(다시 받음·시험)
      const dl = Math.min(haversine(f, { lat: c[0], lng: c[1] }), haversine(f, camPt(c)));
      if (dl < PASS_LEAVE && now - m.seen < 300000 && now >= m.seen) return;   // 아직 옆이다 (신호 대기 포함, 5분 넘게 소식이 없으면 끝)
      passStats.near.delete(i);
      if (m.minD > PASS_R || !(m.kmh >= 10)) return;
      if (!camDirOk(c, m.hdg) || camRoadDiffers(m.road, c)) return;   // 반대 방향 카메라·가로지른 옆 도로
      passRecord(i, c, m, f, passWhy(c, m) || (m.lvl ? 2 : 0));
    });
    if (!prefs.passStats) return;
    passCandTick(f);
    passFlush(false);
  }
  // v236 (운전자 강동세무서 사거리 그림 — 좌회전해 들어온 길의 카메라, 경부 옆 신갈 신호·과속 30 을 80km/h 로): 카메라 30m 안을 같은 방향으로
  // 지났어도 그 카메라가 찍는 접근로를 달리지 않았으면 '경고 없음'으로 세지 않는다. 돌려주는 값: 0 접근로를 달림 · 1 꺾어 들어옴 · 2 나란한 다른 길
  //  - 2: 카메라 제한보다 45km/h 넘게 빠르게, 차로 위 점에서 6m 넘게 옆으로 지났고 카메라 길 이름과 같은 길이 아니면 (경고의 tooFastForCam 과 같은 기준)
  //  - 1 (v237 고침, 경고와 같은 규칙): 가장 가까웠던 때 전 1분, 카메라 130m 안 궤적에서 진행 방향이 찍는 방향과 50° 넘게 달랐던
  //    마지막 점(꺾은 곳) J 를 찾아, 카메라가 J 에서 찍는 방향으로 신호 카메라는 8m, 과속 카메라는 -3m 넘게 앞이 아니면(교차로 앞 정지선 쪽).
  //    J 가 없으면(줄곧 카메라 방향) 접근로를 달렸다. 교차로를 지난 새 길의 카메라는 꺾어 들어온 차도 지나가므로 보통 통과다
  //    (v236 은 거리로만 봐서, 좌회전해 들어간 길 60m 뒤 카메라도 지나온 남쪽 길 점이 많아 '꺾어 들어옴'으로 셌다).
  //    양방향 카메라는 지날 때 방향에 가까운 쪽을 찍는 방향으로 본다
  //  - 그 앞 궤적을 모르면(막 켬·점이 모자람) 0 (예전처럼)
  // v306 (2026-11-30 하루 '경고 없이 지남' 21%: 68대 중 14대, 그중 7대가 내부순환로·제2순환(인천-김포)·인천항고가 위에서 아래 일반도로 카메라를 지난 것):
  //   경고는 camAtSeg 가 다른 층·옆 길 카메라(고속·빠른 길 옆 저속·지하차도/고가·이름 다른 길)를 빼서 알리지 않는데, 통과 기록은 그 거르기를 몰라
  //   '경고 없음'으로 셌다. 길안내 경로를 믿을 수 있는 동안 가장 가까웠던 때, 경로 앞뒤 구간에서 카메라에 가장 가까운 구간을 찾아
  //   camAtSeg 가 '다른 길·다른 층'이라 빼는 경우(빠른 길 아래 일반도로 카메라, 6m 넘게 옆의 이름 다른 길, 고속도로·빠른 길 옆 저속 카메라)만
  //   나란한 다른 길(2)로 센다. 좌표가 경로선에서 멀어서(15m 넘게) 빠진 카메라는 진짜 '경고 없음'이니 그대로 둔다. 경로를 모르거나 벗어났으면 예전처럼
  function passOtherLevel(c) {
    if (!(nav.active && nav.pts && nav.cum && routeTrusted())) return false;
    const p = camPt(c), lo = Math.max(0, nav.seg - 30), hi = Math.min(nav.pts.length - 2, nav.seg + 60);
    let bi = -1, bd = 1e9;
    for (let i = lo; i <= hi; i++) { const d = projectSeg(p, nav.pts[i], nav.pts[i + 1]).dist; if (d < bd) { bd = d; bi = i; } }
    if (bi < 0 || bd > 60) return false;
    const pr = projectSeg(p, nav.pts[bi], nav.pts[bi + 1]), raw = projectSeg({ lat: c[0], lng: c[1] }, nav.pts[bi], nav.pts[bi + 1]);
    const rn = routeRoadAt(bi), near = Math.min(pr.dist, raw.dist), at = nav.cum[bi] + pr.t * (nav.cum[bi + 1] - nav.cum[bi]);
    if (c.fixRoute) return hwSideCam(c, bi, at, near);   // '놓침' 진단으로 경로 위로 보게 한 카메라는 camAtSeg 처럼 고속도로·빠른 길 옆만
    return underFastRoad(c, rn) || (near > 6 && camRoadDiffers(rn, c)) || hwSideCam(c, bi, at, near);
  }
  function passWhy(c, m) {
    const ds = camDirs(c);
    if (!ds) return 0;
    if (Math.abs(m.side || 0) > 6 && c[2] > 0 && m.kmh - c[2] >= 45 && c[8] !== 1 && !(m.road && sameCamRoad(m.road, c))) return 2;
    const eb = m.hdg == null ? ds[0] : ds.reduce((b, d) => (angleDiff(d, m.hdg) < angleDiff(b, m.hdg) ? d : b));
    const P = camPt(c);
    let near = 0, J = null;
    for (const e of trace1) {
      if (!(e[0] <= m.t && e[0] >= m.t - 60000) || e[4] == null) continue;
      const q = { lat: e[1], lng: e[2] };
      if (haversine(q, P) > 130) continue;
      near++;
      if (angleDiff(e[4], eb) > CAM_DIR_TOL) J = q;
    }
    if (near < 2 || !J) return 0;
    const d = haversine(J, P), u = d < 1 ? 0 : d * Math.cos(toRad(angleDiff(bearing(J, P), eb)));
    return u > (isSignalCam(c) ? 8 : -3) ? 0 : 1;
  }
  function passRecord(i, c, m, f, why) {
    const s = passStats.shown.get(i), fl = camFlag(c, m.hdg);
    const hid = !camWanted(c) ? 1 : fl === 'hide' ? 2 : fl === 'doubt' ? 3 : 0;
    const a = s ? Math.min(5000, Math.max(10, Math.round(s.first / 10) * 10)) : 0;
    const g = !s && (camState.passed.has(i) || camState.saidById.has(i)) ? 1 : 0;   // 같은 자리 다른 행을 알리고 함께 지남
    // v235 (운전자 '시간 언제인지 뭐 그런 거 있으면 좋겠다'): 지난 시각 t (분 단위로 뭉갬). 서버는 30일만 두고 지운다
    const rec = { k: passKey(c), d: kstDayOf(m.t), t: Math.round(m.t / 60000) * 60000, lim: c[2] | 0, kind: c[3], a, g, hid, kmh: Math.round(m.kmh / 5) * 5, nav: m.nav ? 1 : 0 };
    if (why) rec.o = why;      // v236: 1 꺾어 들어옴 · 2 나란한 다른 길 — 서버가 '경고 없음'에서 뺀다
    if (testPage) rec.x = 1;   // v219: 시험 페이지에서 만든 기록 (서버가 버린다)
    routeCam(rec, m);   // v198: 주행 경로에도 카메라마다 통과·경고·거리·속도·제한
    if (!prefs.passStats) return;
    passStats.q.push(rec);
    if (passStats.q.length > PASS_QMAX) passStats.q.splice(0, passStats.q.length - PASS_QMAX);
    if (isOp()) {
      const miss = !a && !g && !hid && !why, t1 = f.t;
      const op = Object.assign({}, rec, { t: m.t, lat: c[0], lng: c[1], eb: c.eb != null ? Math.round(c.eb) : null, sec: c[4] | 0, kmhAt: Math.round(m.kmh),
        hdg: m.hdg == null ? null : Math.round(m.hdg), minD: Math.round(m.minD), side: Math.round(m.side || 0), myRoad: m.road || '', camRoad: camRoad(c),
        label: camLabel(c), miss: miss ? 1 : 0, v: APP_VERSION });
      if (miss && passStats.opTr < 30) { passStats.opTr++; op.trace = fixLog.slice(-40).map((e) => [Math.round((e[0] - t1) / 100) / 10].concat(e.slice(1))); }
      passStats.op.push(op);
      if (passStats.op.length > 80) passStats.op.splice(0, passStats.op.length - 80);
    }
    passArm();
    passSave();
  }
  // 자료에 없는 단속 후보: 1초마다 [시각, 속도, 위도, 경도, 방향] 을 60초 남겨 두고, 지금 다시 올라가는 중이면 앞의 감속을 본다
  function passCandTick(f) {
    const sp = passStats.sp, now = f.t;
    if (sp.length && now - sp[sp.length - 1][0] < 900) return;
    sp.push([now, state.speedKmh, f.lat, f.lng, state.heading]);
    while (sp.length && now - sp[0][0] > 60000) sp.shift();
    if (sp.length < 12 || state.odo - passStats.lastCandOdo < 1500) return;
    let jm = -1;   // 최근 25초 안에서 가장 느렸던 점
    for (let j = sp.length - 1; j >= 0 && now - sp[j][0] <= 25000; j--) if (jm < 0 || sp[j][1] < sp[jm][1]) jm = j;
    if (jm < 0) return;
    const vmin = sp[jm][1], tm = sp[jm][0];
    if (vmin < 40 || now - tm < 2000) return;   // 서다시피 한 것(막힘·신호)은 빼고, 지금 다시 올라가는 중이어야
    let pre = -1, jp = -1;   // 줄이기 전: 가장 느린 점 3~15초 앞의 가장 빠른 속도
    for (let j = jm - 1; j >= 0 && tm - sp[j][0] <= 15000; j--) if (tm - sp[j][0] >= 3000 && sp[j][1] > pre) { pre = sp[j][1]; jp = j; }
    if (jp < 0 || pre < 60) return;
    const drop = pre - vmin;
    if (drop < 20 || drop > 70 || state.speedKmh - vmin < 15 || state.speedKmh < pre - 15) return;
    const h0 = sp[jp][4], h1 = sp[jm][4], h2 = state.heading;
    if (h0 == null || h1 == null || h2 == null || angleDiff(h0, h1) > 25 || angleDiff(h1, h2) > 25) return;   // 굽은 길·꺾는 곳은 빼고
    const p = { lat: sp[jm][2], lng: sp[jm][3] };
    if (camsNear(p.lat, p.lng, 400).length || bumpsNear(p.lat, p.lng, 150).length) return;
    passStats.lastCandOdo = state.odo;
    sp.length = 0;
    passStats.cand.push(Object.assign({ c: Math.round(p.lat * 1000) + ',' + Math.round(p.lng * 1000), o: Math.round(h1 / 45) % 8, dr: Math.min(120, Math.round(drop / 5) * 5), d: kstDayOf(tm) }, testPage ? { x: 1 } : {}));
    if (passStats.cand.length > 30) passStats.cand.splice(0, passStats.cand.length - 30);
    passArm();
    passSave();
  }
  function passShuffle(a) {
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const x = a[i]; a[i] = a[j]; a[j] = x; }
    return a;
  }
  // 돌려주는 값: true 보냄 · false 못 보냄(함에 남김) · null 보낼 때가 아님
  async function passFlush(force) {
    if (passStats.busy || sendOff(passStats.inTest) || !prefs.passStats) return null;
    if (!(passStats.q.length + passStats.cand.length + passStats.op.length)) { passStats.nextAt = 0; return null; }
    if (!force && Date.now() < passStats.nextAt) return null;
    // v219: 오늘(한국 날짜)보다 뒤 날짜 기록은 기기 시계가 틀렸거나 시험의 가짜 시계다 — 보내지 않고 버린다
    const today = kstDayOf(Date.now()), future = (x) => x && typeof x.d === 'string' && x.d > today;
    if (passStats.q.some(future) || passStats.cand.some(future) || passStats.op.some(future)) {
      passStats.q = passStats.q.filter((x) => !future(x)); passStats.cand = passStats.cand.filter((x) => !future(x)); passStats.op = passStats.op.filter((x) => !future(x));
      passSave();
      if (!(passStats.q.length + passStats.cand.length + passStats.op.length)) return null;
    }
    const take = { q: passStats.q.slice(0, 150), cand: passStats.cand.slice(0, 20), op: isOp() ? passStats.op.slice(0, 20) : [] };
    const body = { v: APP_VERSION, items: passShuffle(take.q.slice()), cand: passShuffle(take.cand.slice()) };
    if (take.op.length) body.op = take.op;
    passStats.busy = true;
    let ok = false, drop = false;
    try {
      const r = await passStats.post(body);
      ok = !!(r && r.ok);
      drop = ok || !!(r && (r.status === 400 || r.status === 413));   // 받았거나(저장 꺼짐·한도도) 다시 보내도 안 받을 것: 뺀다
    } catch (e) { ok = false; }
    finally { passStats.busy = false; }
    if (drop) {
      passStats.q = passStats.q.filter((x) => !take.q.includes(x));
      passStats.cand = passStats.cand.filter((x) => !take.cand.includes(x));
      passStats.op = take.op.length ? passStats.op.filter((x) => !take.op.includes(x)) : (isOp() ? passStats.op : []);
    }
    const left = passStats.q.length + passStats.cand.length + passStats.op.length;
    passStats.nextAt = left ? Date.now() + (ok ? 60000 : 600000) : 0;
    passSave();
    return ok;
  }
  setInterval(() => { passFlush(false); }, 60000);
  window.addEventListener('online', () => { passFlush(false); });
  window.addEventListener('pagehide', () => { passFlush(true); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') passFlush(true); });

  // ---------- v198 테스터 주행 경로 (2026-11-24 운전자 '어차피 다 테스터이고 익명이라서 누군지는 몰라 그래서 쓸 수 있음',
  // 테스터 전원 쪽지 동의 '다 쪽지로 허락받음 테스터로 참여하고싶다고', '출발지 도착지 모두 남는 방향으로 해 줘 원본은 30일 뒤에 자동으로
  // 지우는걸로 하고 대신에 저 경로 원본이 지워지더라도 참고했던 과속단속 정보는 남아있어야 해') ----------
  // 주행마다 무작위 번호(rid, 그 주행에만 씀)를 만들고, 달리는 동안 5초마다 또는 30m(2초 넘게)마다 [출발 뒤 초, 위도·경도(10만 배 정수), 속도, 방향] 을
  // 출발부터 도착까지 그대로 남긴다. 카메라를 지날 때마다 통과·경고 거리·지날 때 속도·제한·판정을 그 주행에 붙인다.
  // 넣지 않는 것: 기기 번호·sid·브라우저·차 정보, 시각(날짜와 출발 뒤 초만). 10분마다(점 120개 넘게 모이면)와 주행이 끝나면(5분 넘게 멈춤) 보낸다.
  // 서버는 원본을 30일 뒤 지운다. 카메라 통과 기록·합계·후보 격자는 이 차 안에서 판정해 /pass 로 따로 보내므로 원본이 지워져도 남는다.
  // 처음 한 번, 멈춰 있을 때(길안내·주행 중이 아닐 때) 안내 한 줄을 띄운 뒤부터 기록한다. 설정 '테스터 주행 경로 보내기'(기본 켬)로 끈다.
  const ROUTE_CHUNK_MS = 600000, ROUTE_CHUNK_PTS = 120, ROUTE_OUT_MAX = 4000;
  const routeRec = {
    cur: null, out: [], busy: false, inTest: false, savedAt: 0, retryAt: 0, keep: false,
    // keep: 화면을 닫는 중(pagehide) — 브라우저가 닫혀도 끝까지 가게 keepalive (64KB 아래만)
    post: (body) => { const s = JSON.stringify(body); return fetch(proxyUrl() + '/trip', { method: 'POST', body: s, keepalive: routeRec.keep && s.length < 60000, headers: authHeaders({ 'Content-Type': 'application/json' }) }); },
  };
  // v229 (2026-11-24 운전자 주행이 D1 에서 둘로 갈리고 — 강동→성남(끝남)·성남→기흥(21:46 도착·주차 뒤 21:52 에도 안 끝남)):
  //   예전엔 GPS 가 다시 올 때 5분 넘게 서 있었으면 끝(지하 주차장·차를 끄면 위치가 안 와서 안 끝났다), 페이지를 다시 열 때 5분 넘게 섰으면 끝
  //   (주행 기록 카드는 10분이라 신호·잠깐 멈춤 뒤 '새 버전'이 서버 주행만 갈랐다). 이제:
  //   - 끝으로 볼 멈춤: 도착했으면 1분, 길안내로 목적지에 가는 중이면 30분(한 주행이 둘로 갈리지 않게), 그 밖 5분 (tripEndGap)
  //   - 위치가 더 오지 않아도 30초마다 시계로 재어 끝낸다(routeIdleCheck) — 단 마지막 속도가 빨랐으면(긴 터널) 15분까지 기다린다
  //   - 도착한 뒤 화면을 닫으면(pagehide) 바로 끝내고 keepalive 로 보낸다. 달리는 중·길안내 중 새로고침·새 버전은 같은 번호로 이어 간다
  const ROUTE_NAV_GAP = 30 * 60000, ROUTE_ARRIVE_GAP = 60000;
  const tripEndGap = (c) => (c.arrivedAt ? ROUTE_ARRIVE_GAP : c.navTo ? ROUTE_NAV_GAP : TRIP_GAP);
  const routeRid = () => {
    const a = new Uint8Array(12);
    try { crypto.getRandomValues(a); } catch (e) { for (let i = 0; i < a.length; i++) a[i] = Math.floor(Math.random() * 256); }
    return Array.from(a, (x) => (x % 36).toString(36)).join('');
  };
  try {
    const c = JSON.parse(store.get('routeCur') || 'null');
    if (c && typeof c.rid === 'string' && Array.isArray(c.pts) && Array.isArray(c.cams)) routeRec.cur = c;
    const o = JSON.parse(store.get('routeOut') || '[]');
    if (Array.isArray(o)) routeRec.out = o.filter((x) => x && typeof x.rid === 'string' && Array.isArray(x.pts));
  } catch (e) { /* 저장소 막힘·깨짐: 새로 */ }
  function routeSave(now) {
    routeRec.savedAt = now || Date.now();
    store.set('routeCur', routeRec.cur ? JSON.stringify(routeRec.cur) : null);
    store.set('routeOut', routeRec.out.length ? JSON.stringify(routeRec.out) : null);
  }
  function routeClear() { routeRec.cur = null; routeRec.out = []; routeSave(); }
  const routeNoted = () => store.get('routeNote') === '1';
  // 처음 한 번 안내: 멈춰 있고 길안내 중이 아니며 1분 넘게 움직이지 않았을 때만 (운전 중에는 띄우지 않는다)
  function routeNote(f) {
    if (testPage && !routeRec.inTest) return;
    if (state.speedKmh >= 3 || nav.active || (tripLog.cur && f.t - tripLog.cur.lastMove < 60000)) return;
    store.set('routeNote', '1');
    toast('시험 기간 동안 단속 알림 점검을 위해 주행 경로를 익명으로 모아요 (30일 뒤 삭제) · 설정에서 끌 수 있어요', '', 9000);
  }
  function routeTick(f) {
    if (!prefs.routeShare || state.demoTimer) return;
    if (!routeNoted()) { routeNote(f); return; }
    const now = f.t, moving = state.speedKmh >= 8;
    let c = routeRec.cur;
    if (c && (now - c.lastMove > tripEndGap(c) || now < c.lastMove - 60000)) { routeEnd(now); c = null; }
    if (!c && moving) c = routeRec.cur = Object.assign({ rid: routeRid(), d: kstDayOf(now), t0: now, part: 0, pts: [], cams: [], lastMove: now, cutAt: now }, testPage ? { x: 1 } : {});
    if (!c) return;
    if (moving) c.lastMove = now;
    if (nav.active && nav.dest) { c.navTo = 1; c.arrivedAt = 0; }   // v229: 목적지로 가는 중 (새 안내를 시작하면 도착 표시는 지운다)
    else if (c.arrivedAt && moving && c.arrivePt && haversine(f, c.arrivePt) > 300) c.arrivedAt = 0;   // 도착한 뒤 300m 넘게 다시 달리면 보통 주행
    const s = Math.round((now - c.t0) / 1000), lp = c.pts[c.pts.length - 1];
    if (moving && (!lp || s - lp[0] >= 5 || (s - lp[0] >= 2 && haversine({ lat: lp[1] / 1e5, lng: lp[2] / 1e5 }, f) >= 30))) {
      c.pts.push([s, Math.round(f.lat * 1e5), Math.round(f.lng * 1e5), Math.round(state.speedKmh), state.heading == null ? -1 : Math.round(state.heading)]);
    }
    if (c.pts.length >= ROUTE_CHUNK_PTS && now - c.cutAt >= ROUTE_CHUNK_MS) routeCut(false, now);
    else if (now - routeRec.savedAt > 30000) routeSave(now);
  }
  // 카메라 통과 한 건을 지금 주행에 붙인다 (passRecord 에서)
  function routeCam(rec, m) {
    const c = routeRec.cur;
    if (!c || !prefs.routeShare) return;
    c.cams.push(Object.assign({ s: Math.max(0, Math.round((m.t - c.t0) / 1000)), k: rec.k, lim: rec.lim, kind: rec.kind, a: rec.a, g: rec.g, hid: rec.hid, kmh: rec.kmh, nav: rec.nav, minD: Math.round(m.minD) },
      rec.o ? { o: rec.o } : {}));
    if (c.cams.length > 400) c.cams.shift();
  }
  // 지금까지 모은 점을 한 조각으로 떼어 보낼 함에 넣는다 (end: 주행 끝)
  function routeCut(end, now) {
    const c = routeRec.cur;
    if (!c) return;
    const tiny = c.part === 0 && end && c.pts.length < 5;   // 주차장 안에서 조금 움직인 것은 버린다
    if (!tiny && (c.pts.length || c.cams.length)) {
      // ps: 통과 통계(/pass)를 켰는지 — 끈 차의 카메라 통과는 서버가 이 조각에서 바로 통과 기록으로 남긴다
      // v231 (운전자 '접속만 잇기 (A)'): 이 조각을 보낸 접속 번호(sid, 페이지를 열 때마다 새 무작위 값)와 조각 첫 점 시각(t0, 밀리초).
      // 관리 화면의 접속 창이 그 주행 경로·거리를 그린다. 기기 번호(dev)는 주행에 넣지 않는다
      const t0 = c.t0 + (c.pts.length ? c.pts[0][0] * 1000 : 0);
      routeRec.out.push(Object.assign({ rid: c.rid, part: c.part, d: c.d, end: end ? 1 : 0, ps: prefs.passStats ? 1 : 0, sid: tele.sid, t0, pts: c.pts, cams: c.cams }, c.x ? { x: 1 } : {}));
      c.part++;
    }
    c.pts = []; c.cams = []; c.cutAt = now || Date.now();
    let tot = routeRec.out.reduce((a, x) => a + x.pts.length, 0);
    while (tot > ROUTE_OUT_MAX && routeRec.out.length > 1) tot -= routeRec.out.shift().pts.length;
    routeSave(now);
    routeFlush(false);
  }
  function routeEnd(now) {
    if (!routeRec.cur) return;
    routeCut(true, now);
    routeRec.cur = null;
    routeSave(now);
  }
  // v229: 목적지에 도착 — 1분 서 있으면(또는 화면을 닫으면) 주행 끝
  function routeArrived(now) {
    const c = routeRec.cur;
    if (!c) return;
    c.arrivedAt = now; c.navTo = 0;
    if (state.fix) c.arrivePt = { lat: state.fix.lat, lng: state.fix.lng };
    routeSave(now);
  }
  // 위치가 더 오지 않아도(지하 주차장·차를 끄는 중) 멈춘 시간이 차면 끝낸다. 시각은 마지막 위치 시각 + 그 뒤 흐른 시계
  function routeIdleCheck(wallNow) {
    const c = routeRec.cur;
    if (!c || !state.fix) return false;
    const now = state.fix.t + Math.max(0, (wallNow || Date.now()) - lastFixWall);
    // 달리다 끊겼으면(긴 터널) 넉넉히 — 도착한 뒤면(지하 주차장으로 들어가며 끊김) 그대로 1분
    const gap = !c.arrivedAt && state.speedKmh >= 8 ? Math.max(tripEndGap(c), 15 * 60000) : tripEndGap(c);
    if (now - c.lastMove <= gap) return false;
    routeEnd(now);
    return true;
  }
  // 페이지를 다시 열 때: 같은 규칙으로 이어 쓰거나 끝낸다 (길안내 중 '새 버전'으로 바뀌어도 30분 안이면 같은 주행)
  function routeStartup(wallNow) {
    const c = routeRec.cur;
    if (c && (wallNow || Date.now()) - c.lastMove > tripEndGap(c)) routeEnd(c.lastMove + tripEndGap(c));
  }
  // 화면을 닫을 때: 도착한 뒤면 주행 끝을 바로 보낸다. 그 밖(달리는 중·신호 대기 중 새로고침)은 저장만.
  // 닫히는 화면에서는 await 뒤 보내기가 돌지 않으므로, 끝 조각을 만들 때 보통 보내기는 멈추고(hiding) 함의 조각을 지금 한꺼번에
  // keepalive 로 보내고(합 60KB 안) 함에서 뺀다 — 서버는 같은 조각을 두 번 받으면 두 줄로 남기므로 다시 보내지 않는다
  function routeHide() {
    if (routeRec.cur && routeRec.cur.arrivedAt) {
      routeRec.hiding = true;
      try { routeEnd(state.fix ? state.fix.t : Date.now()); } finally { routeRec.hiding = false; }
      routeBeacon();
    }
    routeSave();
  }
  function routeBeacon() {
    if (sendOff(routeRec.inTest) || !prefs.routeShare || !routeRec.out.length) return;
    let budget = 60000, i = routeRec.busy ? 1 : 0;   // 보내는 중인 첫 조각은 그쪽에 맡긴다
    routeRec.keep = true;
    try {
      while (i < routeRec.out.length) {
        const ch = Object.assign({ v: APP_VERSION }, routeRec.out[i]), n = JSON.stringify(ch).length;
        if (n > budget) break;
        budget -= n;
        try { routeRec.post(ch); } catch (e) { break; }
        routeRec.out.splice(i, 1);
      }
    } finally { routeRec.keep = false; }
    routeSave();
  }
  // 돌려주는 값: true 다 보냄 · false 못 보냄(함에 남김, 10분 뒤 다시) · null 보낼 때가 아님
  async function routeFlush(force) {
    if (routeRec.busy || routeRec.hiding || sendOff(routeRec.inTest) || !prefs.routeShare || !routeRec.out.length) return null;
    if (!force && Date.now() < routeRec.retryAt) return null;
    routeRec.busy = true;
    let ok = true;
    try {
      while (routeRec.out.length) {
        const ch = routeRec.out[0];
        let r = null;
        try { r = await routeRec.post(Object.assign({ v: APP_VERSION }, ch)); } catch (e) { r = null; }
        if (r && (r.ok || r.status === 400 || r.status === 413)) {   // 받음(서버 저장 꺼짐 포함) 또는 다시 보내도 안 받을 것: 뺀다
          if (routeRec.out[0] === ch) routeRec.out.shift();
          ok = ok && !!r.ok;
          continue;
        }
        ok = false;
        break;
      }
    } finally { routeRec.busy = false; }
    routeRec.retryAt = ok ? 0 : Date.now() + 600000;
    routeSave();
    return ok;
  }
  if (!testPage) {
    routeStartup();   // 지난번에 끝나지 않은 주행
    setTimeout(() => { routeFlush(true); }, 20000);
    setInterval(() => { routeIdleCheck(); }, 30000);
  }
  setInterval(() => { routeFlush(false); }, 60000);
  window.addEventListener('online', () => { routeFlush(true); });
  window.addEventListener('pagehide', () => { routeHide(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') routeHide(); });
  const hdgFix = { n: 0, bad: 0, sum: 0 };
  function onFix(f) {
    const t0 = performance.now();
    const prev = state.fix;
    if (prev && f.t <= prev.t) return; // 같은 시각이나 더 오래된(캐시된) 위치는 버린다
    lastFixWall = Date.now();
    $('#speed').classList.remove('stale');
    let v = Number.isFinite(f.speed) && f.speed >= 0 ? f.speed : null; // m/s
    let h = Number.isFinite(f.heading) ? f.heading : null;
    const devH = h;

    if (prev) {
      const dt = (f.t - prev.t) / 1000;
      const d = haversine(prev, f);
      if (dt > 0 && dt < 30) {
        // 브라우저가 속도를 안 주면 두 지점 거리로 계산 (정확도 이내 흔들림은 정지로 본다)
        if (v === null) v = d > Math.max(3, (f.acc || 10) * 0.4) ? d / dt : 0;
        if (v * 3.6 > 3 && d < 70 * dt) { state.trip += d; state.odo += d; state.driveMs += dt * 1000; }
        if (h === null && d > 4) h = bearing(prev, f);
      } else if (dt >= 30 && d < 50 * dt) {
        // 터널 등으로 신호가 오래 끊겼다 돌아오면 그 사이 거리도 더한다 (구간단속 평균속도가 낮게 나오지 않도록)
        state.trip += d; state.odo += d;
        if (d / dt > 1) state.driveMs += dt * 1000;
      }
    }

    const kmh = (v || 0) * 3.6;
    state.speedKmh = kmh < 2 ? 0 : kmh;
    if (window.__fx911) window.__fx911.speed(state.speedKmh);   // v342 시험 주소에서만 있음
    // v117: 차 GPS 의 방향 값이 실제 지나온 궤적(최근 25m 이상)과 45° 넘게 다르면 궤적을 믿는다.
    // 길안내 없이 달릴 때는 이 방향으로 앞의 카메라를 고르므로, 방향 값이 틀리면 단속 경고가 안 뜬다. 처음 20번째에 한 번 알린다
    const tb = devH !== null && kmh >= 15 ? trackBearing(f) : null;
    if (tb !== null) {
      hdgFix.n++;
      const dd = angleDiff(devH, tb);
      if (dd > 45) {
        h = tb; hdgFix.bad++; hdgFix.sum += dd;
        if (hdgFix.bad === 20) report('warn', { msg: 'gps heading disagrees with track', bad: hdgFix.bad, of: hdgFix.n, avgDiff: Math.round(hdgFix.sum / hdgFix.bad) });
      }
    }
    if (state.speedKmh > (state.maxKmh || 0) && state.speedKmh < 250) state.maxKmh = state.speedKmh; // 튀는 값 제외
    if (h !== null && state.speedKmh >= 3) { state.heading = h; state.headAt = f.t || Date.now(); } // 정지 중 GPS 방향은 믿지 않음 (v227: 마지막으로 달린 때)
    state.fix = f;
    logFix(f, devH);
    updateCurvature();
    checkStopNorth(f.t);
    if (!prev) applyNight(); // 첫 위치를 알게 되면 그 곳의 해 지는 시각으로 다시 본다

    const acc = Math.round(f.acc || 0);
    setGps(acc <= 25 ? 'ok' : 'warn', 'GPS ±' + acc + 'm');
    render();
    navUpdate(f);        // 경로 위 위치를 먼저 계산해야 내 차를 도로에 붙일 수 있다
    motionFix(f, !prev); // 지도·내 차는 매 프레임 부드럽게 따라간다
    tripTick(f);         // 주행 기록 (과속 기록은 바로 아래 카메라 판단에서 붙는다)
    saveTripNow();       // 화면의 주행 거리·시간·최고 속도 (새 버전으로 바뀌어도 이어서)
    evalCameras(f);
    camMissCheck(f);
    passTick(f);        // v196 익명 통과 통계 (경고 판정은 읽기만)
    routeTick(f);       // v198 테스터 주행 경로
    tunnelDarkTick();   // v172
    updateSoundPill();
    if (cams.failed || cams.mobileMissing) renderCamStatus();
    refreshCamMarkers(f);
    evalBumps(f);
    evalParking(f);
    evalSigns(f);
    if (!nav.active) evalFreeRest(f); else if (!$('#freeRest').hidden) $('#freeRest').hidden = true;
    autoZoom(f);
    updateRoad(f);
    updateWeather(f);
    diagAfterFix(f, t0);
  }

  function startGps() {
    if (!window.isSecureContext) {
      setGps('bad', 'HTTPS 필요');
      toast('위치는 HTTPS 주소에서만 쓸 수 있습니다.', 'bad', 0);
      return;
    }
    if (!('geolocation' in navigator)) { setGps('bad', '위치 미지원 브라우저'); return; }
    setGps('warn', 'GPS 신호 찾는 중');
    let lastGoodFix = 0, tsReported = false;
    if (gpsWatch != null) navigator.geolocation.clearWatch(gpsWatch);
    gpsWatch = navigator.geolocation.watchPosition((p) => {
      diagRaw(p);
      gpsNotice(false);
      if (state.demoTimer) return;
      const now = Date.now(), acc = p.coords.accuracy;
      // 테슬라 브라우저는 위치 시각(timestamp) 단위가 달라 주행 시간·재탐색 간격 계산이 틀어졌다.
      // 시각은 기기 시계(받은 순간)를 쓰고, 원래 값이 이상하면 한 번 운영 서버에 알린다.
      if (!tsReported && p.timestamp && Math.abs(p.timestamp - now) > 60000) {
        tsReported = true;
        report('warn', { msg: 'odd geolocation timestamp', raw: p.timestamp, now });
      }
      // 가끔 섞여 오는 아주 부정확한 위치(예: ±10km)는 최근 30초 안에 정확한 위치가 있었다면 버린다
      if (!(acc <= 150) && state.fix && now - lastGoodFix < 30000) return;
      if (acc <= 150) lastGoodFix = now;
      onFix({
        lat: p.coords.latitude, lng: p.coords.longitude, acc,
        speed: p.coords.speed, heading: p.coords.heading, t: now,
      });
    }, (err) => {
      if (state.demoTimer) return;
      if (err.code === 1) {
        if (!gpsDeniedReported) { gpsDeniedReported = true; report('warn', { msg: 'gps permission denied' }); }
        setGps('bad', '위치 권한 꺼짐');
        gpsNotice(true);
      } else {
        setGps('warn', err.code === 3 ? 'GPS 신호 약함' : 'GPS 오류');
      }
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
  }
  // 위치 권한이 꺼져 있을 때: 아래 작은 알림(예전 토스트) 대신 지도 가운데에 분명한 안내 카드
  // (2026-11-14 요청 '요거 알림은 띄우는 게 좋지 않을까'). 무엇이 안 되는지·켜는 순서·다시 시도.
  // '다시 시도'를 눌렀는데 여전히 꺼져 있으면 한 줄 더 알려 준다. '나중에'로 닫아도 오른쪽 아래 'GPS 위치 권한 꺼짐'을 누르면 다시 연다.
  // 브라우저 설정에서 허용으로 바뀌면(permissions change) 저절로 닫고 위치를 다시 받는다. 데모 중에는 띄우지 않는다
  let gpsWatch = null, gpsDeniedReported = false, gpsRetried = false, gpsDenied = false;
  function gpsNotice(show) {
    const el = $('#gpsNotice');
    if (!el) return;
    gpsDenied = !!show;
    $('.gps').classList.toggle('tap', gpsDenied);   // 꺼져 있는 동안만 오른쪽 아래 GPS 글자를 눌러 안내를 다시 연다
    if (show && state.demoTimer) return;
    if (show) el.classList.toggle('again', gpsRetried);
    el.hidden = !show;
    if (!show) gpsRetried = false;
  }
  $('#gpsRetry').addEventListener('click', () => { gpsRetried = true; $('#gpsNotice').hidden = true; startGps(); });
  $('#gpsLater').addEventListener('click', () => { gpsRetried = false; $('#gpsNotice').hidden = true; });
  $('.gps').addEventListener('click', () => { if (gpsDenied && !state.demoTimer) { gpsRetried = false; gpsNotice(true); } });
  try {
    if (navigator.permissions && navigator.permissions.query) {
      navigator.permissions.query({ name: 'geolocation' }).then((st) => {
        st.onchange = () => { if (st.state === 'granted' && gpsDenied) { gpsNotice(false); startGps(); } };
      }).catch(() => {});
    }
  } catch (e) { /* 권한 조회가 없는 브라우저 */ }

  // ---------- 화면 갱신 ----------
  function render() {
    $('#speed').textContent = Math.round(state.speedKmh);
    if (state.heading !== null) {
      $('#headingText').textContent = dirName(state.heading) + ' · ' + Math.round(state.heading) + '°';
      rotateCompass(state.heading);
      rotateMe(state.heading - (glOn() ? glView.rot : 0));
      meEl.classList.remove('nohead');
    } else {
      $('#headingText').textContent = '방향 -';
      meEl.classList.add('nohead');
    }
    $('#tripKm').textContent = (state.trip / 1000).toFixed(1);
    $('#tripTime').textContent = fmtDur(state.driveMs);
    $('#tripAvg').textContent = state.driveMs > 60000 ? Math.round(state.trip / (state.driveMs / 1000) * 3.6) : 0;
    $('#tripMax').textContent = Math.round(state.maxKmh || 0);
    layoutView();
  }
  // 안전장치: 지도 칸이 0 크기로 접히면(빈 지도) 스스로 다시 펴고 운영 서버에 알린다
  let mapCheckTick = 0;
  function mapWatchdog() {
    if (++mapCheckTick % 5 || !mapA) return;
    const host = $('#map'), canvas = host.querySelector('.mapcanvas');
    if (!canvas || host.clientHeight < 50) return;
    if (canvas.offsetHeight < 10 || canvas.offsetWidth < 10) {
      canvas.style.position = 'absolute';
      canvas.style.inset = '0';
      canvas.style.width = ''; canvas.style.height = '';
      try { if (mapA.resize) mapA.resize(host.clientWidth, host.clientHeight); } catch (e) { /* 다음 확인 때 다시 */ }
      layoutView(true);
      report('warn', { msg: 'map container collapsed; repaired' });
    }
  }

  // ---------- 새 버전 자동 반영 ----------
  // GitHub Pages 는 페이지를 10분 동안 브라우저에 저장해 두므로, 그냥 링크로 들어오면 예전 화면이 뜰 수 있다.
  // 페이지를 열 때(그리고 차가 잠들었다 깨어났을 때) version.json 을 캐시 없이 받아 보고,
  // 지금보다 새 버전이면 한 번만 새로고침한다. 운전에 방해되지 않게 길안내 중·주행 중·데모 중에는 절대 하지 않는다.
  const upd = { checking: false, hiddenAt: 0, lastTick: 0, touchAt: 0, movedAt: Date.now(), idleAt: 0 };
  document.addEventListener('pointerdown', () => { upd.touchAt = Date.now(); }, { passive: true, capture: true });
  // 주차 중 켜 둔 화면도 새 버전으로: 2분 넘게 서 있고, 2분 넘게 아무것도 안 만졌고, 길안내·검색·설정·경로 고르기가
  // 열려 있지 않으면 10분마다 새 버전을 확인한다. 돌려주는 값은 이유 (테스트용)
  // v160 (2026-11-20 점검): 길안내 없이 신호를 2분 넘게 기다리면 새로고침돼 소리가 꺼진 채 달리고 구간단속도 사라졌다.
  // 이 페이지에서 시속 10 넘게 달린 뒤로는 15분 넘게 서 있어야(주차) 바꾼다. 구간단속 안이면 바꾸지 않는다
  function idleUpdate(now, dry) {
    if (state.speedKmh >= 10) upd.droveAt = now;
    if (state.speedKmh >= 3) { upd.movedAt = now; return 'moving'; }
    if (now - upd.movedAt < 120000) return 'just-stopped';
    if (upd.droveAt && now - upd.droveAt < 15 * 60000) return 'drove-recently';
    if (camState.section) return 'section';
    if (now - upd.touchAt < 120000) return 'touched';
    if (nav.active || nav.preview || nav.busy) return 'nav';
    if (['#sheet', '#searchSheet', '#tripSheet', '#routeCard', '#navTray'].some((s) => { const e = $(s); return e && !e.hidden; })) return 'screen-open';
    if (now - upd.idleAt < 10 * 60000) return 'waiting';
    upd.idleAt = now;
    if (!dry) checkForUpdate('idle');
    return 'check';
  }
  const verNum = (v) => String(v || '').split(/[^0-9]+/).filter(Boolean).map(Number);
  function verNewer(a, b) { // a 가 b 보다 새 버전인지 ('2026.11.13-15' > '2026.11.13-9')
    const x = verNum(a), y = verNum(b);
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
      const d = (x[i] || 0) - (y[i] || 0);
      if (d) return d > 0;
    }
    return false;
  }
  const busyDriving = () => nav.active || nav.busy || state.speedKmh >= 3 || !!state.demoTimer;
  // 돌려주는 값: 'reload' 새로고침함 · 'latest' 이미 최신 · 'driving' 운전 중이라 미룸 · 'tried' 이번 창에서 이미 시도함 · 'skip' · 'error'
  // opt.dry: 새로고침 없이 판단만 (테스트용), opt.latest: version.json 대신 쓸 값 (테스트용)
  // 운전·길안내 중에는 바꾸지 않고, 2분마다 새 버전이 있는지 보기만 한다(version.json 몇십 바이트).
  // 있으면 오른쪽 위(날씨 밑)에 작은 '업데이트' 버튼이 늘 보이고, 하단 띠 버튼에도 '새 버전'이 생긴다
  function renderUpdBtn() { const b = $('#updBtn'); if (b) b.hidden = !upd.newer; }
  async function peekVersion() {
    try {
      const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' });
      if (!r.ok) return;
      const j = await r.json();
      if (j && verNewer(j.v, APP_VERSION)) { upd.newer = String(j.v); renderUpdBtn(); }
    } catch (e) { /* 오프라인 */ }
  }
  // '새 버전' 버튼: 길안내 중이면 목적지·경유지·옵션을 남겨 두고 새 버전으로. 새 버전이 뜨면 같은 목적지로 바로 이어서 안내한다
  function goUpdate() {
    const v = upd.newer;
    if (!v) return;
    try {
      if (nav.active && nav.dest) {
        const d = nav.dest;
        sessionStorage.setItem('tnc.resume', JSON.stringify({ dest: { name: d.name, addr: d.addr || '', lat: d.lat, lng: d.lng, park: d.park || null, parkOff: !!d.parkOff },
          via: nav.via || [], option: nav.option || null, t: Date.now() }));
      }
      sessionStorage.setItem('tnc.updTried', v);
    } catch (e) { /* 저장소 막힘 */ }
    report('info', { msg: 'manual update', from: APP_VERSION, to: v, nav: !!nav.active });
    saveTripNow(true); saveCurTrip();
    location.replace(updateUrl(v));
  }
  // 새 버전으로 바뀐 직후: 남겨 둔 목적지가 있으면(15분 안) 첫 위치를 받는 대로 경로 카드 없이 이어서 안내
  let resumePending = null;
  try {
    const r = JSON.parse(sessionStorage.getItem('tnc.resume') || 'null');
    sessionStorage.removeItem('tnc.resume');
    if (r && r.dest && Date.now() - r.t < 15 * 60000) resumePending = r;
  } catch (e) { /* 저장소 막힘 */ }
  function maybeResume() {
    if (live.pending && state.fix && !nav.active && !nav.busy && !nav.preview) { resumeLive(); return; }
    if (!resumePending || !state.fix || nav.active || nav.busy || nav.preview) return;
    const r = resumePending;
    resumePending = null;
    nav.via = r.via || [];
    nav.autoStart = true;
    nav.resumeOpt = r.option || null;
    toast('새 버전에서 ' + r.dest.name + ' 안내를 이어 갑니다…', '', 3000);
    planRoute(r.dest, false);
  }
  const resumeFrom = (r) => { resumePending = r; maybeResume(); }; // 테스트용
  // ---------- v200 후진(후방 카메라) 뒤 이어 가기 (2026-11-24 운전자 '직진했다가 후진할때 후방카메라가 켜지는데 브라우저가 꺼져도
  // 세션이 남게해서 유지할수는 없나') ----------
  // /events 를 보면 테슬라에서 서 있다가(속도 0) 페이지가 아예 새로 열린다: 'open' 기록이 80초 남짓 간격으로 새 sid 로 이어지고,
  // 새로 열린 페이지는 늘 길안내가 비어 있었다(새 버전 버튼으로 옮긴 때만 이어짐). 화면만 가려졌다 돌아오는 경우는 v174 resumeVisible 이 맡는다.
  // 그래서 길안내 중 상태를 이 기기 localStorage('tnc.live')에 남기고(5초마다·가려질 때·닫힐 때), 30분 안에 새로 열리면 첫 위치를 받는 대로
  // 경로 카드·안내 시작 말 없이 그대로 이어 간다. 경로는 바뀔 때만 'tnc.liveRoute' 에 남겨 다시 찾지 않는다(없으면 조용히 다시 찾음).
  // 구간단속(시작 시각·그동안 간 거리), 손으로 바꾼 지도 배율도 이어 간다. 안내를 끝내거나 도착하면 지운다. 서버로는 보내지 않는다
  const LIVE_MAX_MS = 30 * 60000;
  const live = { on: !testPage, at: 0, rk: '', pending: null };
  function liveClear() { store.set('live', null); store.set('liveRoute', null); live.rk = ''; }
  function liveRouteSave() {
    if (!live.on || state.demoTimer || !nav.active || !nav.route) return;
    live.rk = Math.random().toString(36).slice(2, 8);
    try { localStorage.setItem(NS + 'liveRoute', JSON.stringify({ k: live.rk, r: nav.route })); } catch (e) { live.rk = ''; store.set('liveRoute', null); }   // 저장소가 차면 경로 없이(다시 찾기)
  }
  function liveSave(force) {
    if (!live.on || state.demoTimer || live.pending) return;   // 이어 갈 상태가 남아 있으면(아직 위치 전) 덮어쓰지 않는다
    const now = Date.now();
    if (!force && now - live.at < 5000) return;
    live.at = now;
    if (!nav.active || !nav.dest) { if (store.get('live')) liveClear(); return; }
    const d = nav.dest, s = camState.section, f = state.fix;
    store.set('live', JSON.stringify({ t: now, v: APP_VERSION, rk: live.rk,
      dest: { name: d.name, addr: d.addr || '', lat: d.lat, lng: d.lng, park: d.park || null, parkOff: !!d.parkOff }, via: nav.via || [], option: nav.option || null,
      sec: s ? { limit: s.limit, len: s.len, t0: s.t0, done: Math.max(0, state.odo - s.d0) } : null,
      fix: f ? { lat: Math.round(f.lat * 1e6) / 1e6, lng: Math.round(f.lng * 1e6) / 1e6, t: f.t } : null,
      zoom: mapA && f && zoomCtl.manualUntil > f.t ? { z: mapA.getZoom(), left: zoomCtl.manualUntil - f.t } : null }));   // 자동 줌은 위치 시각과 견준다
  }
  function liveLoad() {
    if (!live.on) return null;
    try {
      const o = JSON.parse(store.get('live') || 'null'), age = o ? Date.now() - o.t : -1;
      if (!o || !o.dest || !(age >= 0 && age < LIVE_MAX_MS)) { if (o) liveClear(); return null; }
      const rr = JSON.parse(store.get('liveRoute') || 'null');
      o.route = rr && o.rk && rr.k === o.rk && rr.r && Array.isArray(rr.r.path) && rr.r.path.length >= 2 ? rr.r : null;
      return o;
    } catch (e) { liveClear(); return null; }
  }
  if (!resumePending) live.pending = liveLoad();
  function resumeLive() {
    const o = live.pending;
    live.pending = null;
    const f = state.fix;
    // 구간단속은 시작 시각과 그동안 간 거리로 다시 연다. 꺼져 있던 동안 간 거리(직선, 시속 200km 넘게 나오면 위치가 튄 것으로 보고 뺌)는
    // 누적 거리에 더해 구간에도 들어가게 한다 (평균이 실제보다 낮게 나오지 않게)
    if (o.sec && !camState.section) camState.section = { limit: o.sec.limit, len: o.sec.len, t0: o.sec.t0, d0: state.odo - (o.sec.done || 0), resumed: true };
    if (o.fix && f && f.t > o.fix.t) {
      const gap = haversine(o.fix, f), dt = (f.t - o.fix.t) / 1000;
      if (gap / dt < 56) state.odo += gap;
    }
    nav.via = o.via || [];
    report('info', { msg: 'live resume', age: Math.round((Date.now() - o.t) / 1000), route: !!o.route, sec: !!o.sec, zoom: !!o.zoom, sameVer: o.v === APP_VERSION });
    if (o.route) {
      setRoute(o.route, o.dest);
      startNav(true);
    } else {
      nav.autoStart = true; nav.resumeOpt = o.option || null; nav.quietStart = true;
      planRoute(o.dest, false);
    }
    if (o.zoom && mapA) { mapA.setZoom(o.zoom.z); zoomCtl.manualUntil = (f ? f.t : Date.now()) + Math.min(o.zoom.left, MANUAL_ZOOM_MS); }
    toast(o.dest.name + ' 안내를 이어 갑니다', '', 3000);
  }
  // 새 버전으로 옮겨 갈 주소: 지금 주소의 다른 값(debug 등)은 두고 v 만 새 버전으로
  function updateUrl(v, loc) {
    const l = loc || location;
    const qs = new URLSearchParams(l.search);
    qs.set('v', String(v));
    return l.pathname + '?' + qs.toString() + (l.hash || '');
  }
  async function checkForUpdate(why, opt) {
    const o = opt || {};
    if ((testPage && !o.dry) || upd.checking) return 'skip';
    if (busyDriving()) return 'driving';
    upd.checking = true;
    try {
      let v = o.latest;
      if (v === undefined) {
        const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' });
        if (!r.ok) return 'error';
        const j = await r.json();
        v = j && j.v;
      }
      if (!verNewer(v, APP_VERSION)) return 'latest';
      let tried = null;
      try { tried = sessionStorage.getItem('tnc.updTried'); } catch (e) { /* 저장소 막힘 */ }
      if (tried === String(v)) return 'tried'; // 새로고침했는데도 그대로면(캐시 서버가 늦는 등) 되풀이하지 않는다
      if (busyDriving()) return 'driving';    // 확인하는 사이 출발했으면 그만둔다
      if (o.dry) return 'reload';
      try { sessionStorage.setItem('tnc.updTried', String(v)); } catch (e) { /* 저장소 막힘 */ }
      report('info', { msg: 'auto update', from: APP_VERSION, to: String(v), why });
      saveTripNow(true); saveCurTrip();
      // 주소에 ?v=새 버전 을 붙여 이동한다. 그냥 새로고침하면 브라우저·CDN 에 저장된 예전 index.html(최대 10분)이
      // 다시 뜰 수 있다(2026-11-14 차에서 새로고침했는데 예전 버전). 주소가 바뀌면 저장된 것을 쓰지 않는다
      location.replace(updateUrl(v));
      return 'reload';
    } catch (e) {
      return 'error'; // 오프라인 등: 지금 버전으로 계속
    } finally {
      upd.checking = false;
    }
  }

  function tickClock() {
    const now = new Date();
    // 1초마다 도는 시계가 5분 넘게 멈췄다면 차가 잠들었다 깨어난 것: 새 버전을 확인한다
    if (upd.lastTick && now - upd.lastTick > 5 * 60000) checkForUpdate('wake');
    upd.lastTick = now.getTime();
    // 자동 야간: 1분마다 해의 높이를 다시 본다
    if (!upd.nightAt || now - upd.nightAt > 60000) { upd.nightAt = now.getTime(); applyNight(); }
    tunnelDarkTick(now.getTime());   // v172: 터널 안이면 어둡게
    // 서 있을 때는 GPS 가 드문드문 와도 북쪽 위 전환이 늦지 않게 시계로도 본다
    if (state.fix && !state.demoTimer) checkStopNorth(state.fix.t + (Date.now() - lastFixWall));
    if (!state.demoTimer && !testPage) idleUpdate(Date.now());
    if (!testPage && Date.now() - (outbox.tryAt || 0) > 60000) { outbox.tryAt = Date.now(); if (store.get('outbox')) outboxFlush(); if (fbA.load().length) fbAudioFlush(); }
    if (!testPage && Date.now() - (upd.peekAt || 0) > 2 * 60000) { upd.peekAt = Date.now(); peekVersion(); }
    maybeResume();
    if (nav.active) liveSave();   // v200: 5초마다 (후진 뒤 새로 열려도 이어 가게)
    if (!testPage) checkPoll();   // v202: 내 신고 확인 결과 (있을 때만, 1분마다)
    if (schoolTimes.rows.length) applySchoolTimes(false);   // v204: 시간제 스쿨존 (분이 바뀔 때)
    $('#clock').textContent = hhmm(now);
    $('#dateText').textContent = (now.getMonth() + 1) + '월 ' + now.getDate() + '일 (' + '일월화수목금토'[now.getDay()] + ')';
    mapWatchdog();
    if (now.getSeconds() % 2 === 0) placeCredit();   // v173: 네이버 출처 표시 길이가 바뀌면(교통·다크 지도) 따라간다
    // 달리는 중 5초 넘게 위치가 안 오면 (터널 등) 속도를 흐리게 하고 알린다.
    // 멈춰 있으면 브라우저가 위치를 잘 안 보내므로 1분까지 기다린다.
    const silentMs = Date.now() - lastFixWall;
    // 테슬라 브라우저는 위치를 조금 드문드문 줄 때가 있어 달리는 중에도 8초까지는 기다린다
    if (state.fix && !state.demoTimer && silentMs > (state.speedKmh >= 3 ? 8000 : 60000)) {
      $('#speed').classList.add('stale');
      setGps('warn', 'GPS 신호 없음');
    }
    // v288: 목적지 부근(150m 안, 경로를 벗어났거나 블록을 도는 경로)에서 시속 25km 아래로 가다 위치가 8초 넘게 끊기면(지하 주차장) 도착
    if (nav.active && state.fix && !state.demoTimer && silentMs > 8000 && nav.nearD < NEAR_ARRIVE_M && nav.nearLoopNow && state.speedKmh < 25 && nearDrove()) {
      arriveNear('gps', state.fix.t);
    }
    if (nav.active) renderNav(); else checkTripCover();
    if (camState.section) renderSection();
    tunnelCamTick();
    // v171: 모든 사용자 고침 목록을 30분마다 (주행 중에도 카메라 표 끝만 바뀐다)
    if (!testPage && cams.loaded && Date.now() - (upd.fixesAt || Date.now()) > 30 * 60000) { upd.fixesAt = Date.now(); if (!camState.target) loadSharedFixes(); }
    if (!upd.fixesAt) upd.fixesAt = Date.now();
  }
  // v163: 터널 안에서 1.5초 넘게 위치가 안 오면, 마지막 속도로 경로를 따라 나아간 자리(터널 출구 + 30m 까지)로 단속 카메라를 본다.
  // 다음 GPS 가 오면 그 위치로 돌아간다 (길안내 경로 위에서 달리던 때만, 10분까지)
  function tunnelCamTick(nowWall) {
    const now = nowWall || Date.now(), lag = (now - lastFixWall) / 1000;
    if (!nav.active || !nav.pts || !state.fix || !nav.onRoute || state.demoTimer || !prefs.cams) return false;
    if (lag < 1.5 || lag > 600 || state.speedKmh < 10) return false;   // 긴 터널(4.9km)을 시속 60 으로 지나면 5분 (터널 출구 + 30m 에서 멈춘다)
    const tn = routeTunnelAt(nav.along) || routeTunnelAt(nav.along + 50);
    if (!tn) return false;
    const keep = nav.along, along = Math.min(tn.s1 + 30, keep + state.speedKmh / 3.6 * lag);
    if (along <= keep + 1) return false;
    const p = routePointAt(along);
    const f = { lat: p.lat, lng: p.lng, t: state.fix.t + lag * 1000, acc: 50, dr: true };
    nav.along = along;
    try { evalCameras(f); } finally { nav.along = keep; }
    return true;
  }

  // ---------- 따라가기 ----------
  // peek: 주행 화면에서 지도를 끌었을 때. 방향·기울기는 그대로 두고 따라가기만 멈춘다
  const REFOLLOW_MS = 5000, REFOLLOW_PARKED_MS = 15000;
  function setFollowing(on, noAutoReturn, peek) {
    state.following = on;
    state.peek = !on && !!peek;
    $('#locate').classList.toggle('alert', !on);
    clearTimeout(state.refollowTimer);
    const jumped = layoutView(); // 주행 화면 ↔ 평면 지도 전환
    if (on && state.fix && mapA && !jumped) { const p = mePos(); mapA.center(p.lat, p.lng, false); }
    renderBackMe();
    syncZoomGestures();
    if (!on && !noAutoReturn) armRefollow();
  }
  // v148 (2026-11-16 사용자: '내비 찍고 갈 때 확대 축소하면 갑자기 내 방향이 풀린다 — 안 풀리고 내 방향에서 되게'):
  // 지도 라이브러리의 두 손가락 확대는 손가락 사이를 중심으로 확대하며 끌기(dragstart)도 내서 따라가기가 꺼졌다.
  // 멈춰서 북쪽 위가 된 지도에서 확대하면 출발해도 진행 방향으로 안 돌아오고 5~15초 그대로였다.
  // 그래서 내 위치를 따라가는 동안(과 주행 화면)은 두 손가락·휠·두 번 톡 확대를 앱이 한다: 내 차를 가운데 둔 채 한 단계씩, 따라가기 그대로
  const ownZoom = () => !!mapA && (view.drive || state.following);
  function syncZoomGestures() {
    if (!mapA || !mapA.setLibZoom) return;
    try { mapA.setLibZoom(!ownZoom()); } catch (e) { /* 다음 배치 때 다시 */ }
  }
  // 손을 떼고 기다리면 내 위치로 돌아간다: 주행 중·길안내 중 5초, 서서 지도를 둘러볼 때 15초.
  // '내 위치로' 아래 막대가 줄어드는 것으로 남은 시간을 보여 준다
  function armRefollow() {
    clearTimeout(state.refollowTimer);
    const b = $('#backMe');
    b.classList.remove('count');
    if (state.following || nav.preview) return;
    const ms = (state.peek || nav.active || state.speedKmh >= 8) ? REFOLLOW_MS : REFOLLOW_PARKED_MS;
    state.refollowTimer = setTimeout(() => setFollowing(true), ms);
    b.style.setProperty('--bm-ms', ms + 'ms');
    void b.offsetWidth;
    b.classList.add('count');
  }
  function holdRefollow() { clearTimeout(state.refollowTimer); $('#backMe').classList.remove('count'); }
  function renderBackMe() { $('#backMe').hidden = state.following || nav.preview || !state.fix; placeBackMe(); }
  // 테슬라 모드: '내 위치로'는 맨 아래 줄, 지금 위치 띠(도로 이름) 바로 왼쪽에 같은 높이로 (2026-11-16 사용자 표시: 가운데 위에 뜨면
  // 차 앞길을 가렸다). 왼쪽 아래 주행 기록과 겹치면 버튼이 떠 있는 동안(손 떼고 5초)만 주행 기록을 숨긴다
  function placeBackMe() {
    const b = $('#backMe'), app = $('#app'), road = $('#roadName');
    // v282: 길안내 중 아래 띠가 맨 밑에 붙으면(docked) 띠 위 가운데 (띠 안 지금 위치 왼쪽은 남은 거리 글자 자리)
    const side = !b.hidden && app.classList.contains('tesla') && !app.classList.contains('docked') && !!road && road.offsetWidth > 0;
    b.classList.toggle('side', side);
    if (!side) { app.classList.remove('bm-trip'); return; }
    const mr = $('#map').getBoundingClientRect(), rr = road.getBoundingClientRect();
    const left = Math.max(8, Math.round(rr.left - mr.left - 10 - b.offsetWidth));
    const bottom = Math.round(mr.bottom - (rr.top + rr.bottom) / 2 - b.offsetHeight / 2);
    b.style.setProperty('--bm-left', left + 'px');
    b.style.setProperty('--bm-bottom', bottom + 'px');
    const tr = $('.trip') ? $('.trip').getBoundingClientRect() : null;
    app.classList.toggle('bm-trip', !!tr && tr.width > 0 && mr.left + left < tr.right + 6 && mr.bottom - bottom - b.offsetHeight < tr.bottom);
  }
  // 지도 라이브러리가 직접 끌기 시작(북쪽 위 평면 지도): 손가락이 닿아 있는 동안은 기다렸다가 뗄 때부터 시간을 잰다
  // 두 손가락(확대) 중에 라이브러리가 내는 끌기는 따라가기를 끄지 않는다 (v148)
  function onUserPan() {
    if (gesture.pointers.size >= 2 || gesture.two) return;
    setFollowing(false, nav.preview || gesture.pointers.size > 0, !!(view.drive && glOn()));
  }
  // 지도 손 조작: 톡 치기는 화면 버튼만 보여 준다.
  // 진행 방향 위 주행 화면에서 10px 넘게 끌면 방향·기울기는 그대로 둔 채 지도만 손가락을 따라 옮긴다(앞길 보기).
  // 두 손가락·휠은 가운데(내 차)를 그대로 두고 한 단계씩 확대/축소. 북쪽 위 평면 지도는 지도 라이브러리가 직접 처리한다.
  // two·own·wasFollowing·prePan (v148): 두 손가락이었는지, 앱이 확대했는지, 시작할 때 따라가던 중이었는지, 둘째 손가락 전에 끈 거리
  // downAt·lastTap: 두 번 톡 확대 · lpT·lp: 길게 눌러 그 자리 정보(v148 pickAt)
  const gesture = { x: 0, y: 0, lx: 0, ly: 0, used: false, panning: false, pinch: 0, wheelAt: 0, pointers: new Map(),
    two: false, own: false, wasFollowing: false, prePan: 0, downAt: 0, lastTap: null, lpT: 0, lp: false };
  const LONG_PRESS_MS = 550;
  function cancelLongPress() { clearTimeout(gesture.lpT); gesture.lpT = 0; }
  const NOT_MAP = '.btn, .searchbtn, .navpanel, .routecard, .toast, #diagBox, .ctrls, .topctrls, .badge, .soundpill, .navtray, .updbtn, .backme';
  function userMapGesture() {
    gesture.used = true;
    // 손으로 바꾼 배율은 2분 동안 자동 줌이 덮어쓰지 않게 한다 (v174)
    zoomCtl.manualUntil = (state.fix ? state.fix.t : Date.now()) + MANUAL_ZOOM_MS;
  }
  // 화면 좌표 → 돌리고 기울인 지도 캔버스 안의 좌표. CSS 변환을 거꾸로 풀어 손가락 아래 지점이 손가락을 그대로 따라오게 한다
  function canvasPoint(sx, sy) {
    const canvas = $('#map .mapcanvas');
    if (!canvas) return null;
    const cs = getComputedStyle(canvas);
    const m = cs.transform && cs.transform !== 'none' ? new DOMMatrix(cs.transform) : new DOMMatrix();
    const o = cs.transformOrigin.split(' ').map(parseFloat);
    const host = $('#map').getBoundingClientRect();
    const ux = sx - host.left - canvas.offsetLeft - o[0], uy = sy - host.top - canvas.offsetTop - o[1];
    const a = m.m11 - ux * m.m14, b = m.m21 - ux * m.m24, c = m.m12 - uy * m.m14, d = m.m22 - uy * m.m24;
    const e = ux * m.m44 - m.m41, f = uy * m.m44 - m.m42, det = a * d - b * c;
    if (Math.abs(det) < 1e-9) return null;
    return { x: (e * d - b * f) / det + o[0], y: (a * f - e * c) / det + o[1] };
  }
  const pinchDist = () => { const [p, q] = [...gesture.pointers.values()]; return Math.hypot(p.x - q.x, p.y - q.y); };
  function onMapDown(e) {
    if (e.target.closest && e.target.closest(NOT_MAP)) return;
    gesture.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    holdRefollow(); // 손가락이 닿아 있는 동안은 돌아가지 않는다
    if (gesture.pointers.size === 1) {
      gesture.x = gesture.lx = e.clientX; gesture.y = gesture.ly = e.clientY;
      gesture.used = false; gesture.panning = false;
      gesture.two = false; gesture.own = false; gesture.wasFollowing = state.following; gesture.prePan = 0;
      gesture.downAt = Date.now(); gesture.lp = false;
      cancelLongPress();
      if (e.button === 0 || e.pointerType === 'touch') gesture.lpT = setTimeout(onLongPress, LONG_PRESS_MS);
    } else if (gesture.pointers.size === 2) {
      cancelLongPress();
      const first = [...gesture.pointers.values()][0];
      gesture.prePan = Math.hypot(first.x - gesture.x, first.y - gesture.y);
      gesture.two = true;
      // 따라가던 중이었으면(첫 손가락이 조금 먼저 움직여 따라가기가 꺼졌어도) 앱이 내 차 가운데로 확대한다.
      // 라이브러리가 이 두 손가락을 보기 전에(캡처 단계) 라이브러리 확대·끌기를 끈다
      gesture.own = ownZoom() || (gesture.wasFollowing && gesture.prePan < 60);
      if (gesture.own && mapA) {
        try { if (mapA.setLibZoom) mapA.setLibZoom(false); if (mapA.setDrag) mapA.setDrag(false); } catch (err) { /* 무시 */ }
      }
      gesture.pinch = pinchDist(); userMapGesture();
    }
  }
  // 길게 누르기: 그 자리 정보 카드 (손가락이 10px 넘게 움직이거나 두 손가락이면 취소)
  function onLongPress() {
    gesture.lpT = 0;
    if (gesture.pointers.size !== 1 || gesture.used) return;
    gesture.lp = true; gesture.used = true;
    pickAt(gesture.x, gesture.y);
  }
  function onMapMove(e) {
    const p = gesture.pointers.get(e.pointerId);
    if (!p) return;
    p.x = e.clientX; p.y = e.clientY;
    if (gesture.pointers.size >= 2) {
      // 앱이 확대할 때(주행 화면·따라가는 중): 두 손가락 간격이 1.22배 벌어지거나 줄면 내 차를 가운데 둔 채 한 단계씩
      // (v174: 1.35배는 테슬라 화면에서 손가락을 꽤 벌려야 해서 안 되는 것처럼 느껴졌다)
      if (gesture.own && gesture.pinch && mapA) {
        const d = pinchDist(), r = d / gesture.pinch;
        if (r > 1.22 || r < 0.82) { mapA.zoomBy(r > 1 ? 1 : -1); gesture.pinch = d; userMapGesture(); }
      }
      return;
    }
    if (!gesture.used && Math.hypot(e.clientX - gesture.x, e.clientY - gesture.y) > 10) {
      cancelLongPress();
      userMapGesture();
      if (view.drive && !glOn()) {
        gesture.panning = true;
        if (mapA && mapA.stop) mapA.stop(); // '내 위치로' 돌아가는 중이었으면 멈추고 손가락을 따른다
        if (!state.peek) setFollowing(false, true, true); // 주행 화면 그대로 앞길 보기 시작
      }
    }
    if (!gesture.panning || !view.drive || !mapA || !mapA.panPx) return;
    const a = canvasPoint(gesture.lx, gesture.ly), b = canvasPoint(e.clientX, e.clientY);
    if (a && b) mapA.panPx(a.x - b.x, a.y - b.y);
    gesture.lx = e.clientX; gesture.ly = e.clientY;
  }
  function onMapUp(e) {
    if (!gesture.pointers.delete(e.pointerId)) return;
    if (gesture.pointers.size < 2) gesture.pinch = 0;
    // 두 손가락 중 하나만 떼면 남은 손가락 자리부터 이어서 끈다
    if (gesture.pointers.size === 1) { const q = [...gesture.pointers.values()][0]; gesture.lx = q.x; gesture.ly = q.y; }
    if (gesture.pointers.size) return;
    cancelLongPress();
    if (gesture.two) {
      // 두 손가락을 다 떼면 라이브러리 끌기를 되돌리고, 따라가던 중이었으면 바로 내 위치·진행 방향으로 (5초 기다리지 않는다)
      if (gesture.own && mapA && mapA.setDrag) { try { mapA.setDrag(true); } catch (err) { /* 무시 */ } }
      syncZoomGestures();
      if (gesture.own && gesture.wasFollowing && !nav.preview) { if (!state.following) setFollowing(true); return; }
    } else if (!gesture.used && e.type === 'pointerup' && Date.now() - gesture.downAt < 300) {
      // 두 번 톡: 앱이 확대할 때(따라가는 중·주행 화면)는 내 차를 가운데 둔 채 한 단계 확대
      const now = Date.now(), lt = gesture.lastTap;
      if (ownZoom() && lt && now - lt.t < 350 && Math.hypot(e.clientX - lt.x, e.clientY - lt.y) < 40) {
        gesture.lastTap = null;
        manualZoom(1);
        return;
      }
      gesture.lastTap = { t: now, x: e.clientX, y: e.clientY };
    }
    if (!state.following) armRefollow();
  }
  function onMapWheel(e) {
    if (e.target.closest && e.target.closest(NOT_MAP)) return;
    userMapGesture();
    if (!ownZoom() || !e.deltaY) return;
    const now = Date.now();
    if (now - gesture.wheelAt > 250) { gesture.wheelAt = now; mapA.zoomBy(e.deltaY < 0 ? 1 : -1); }
  }
  // PC 오른쪽 클릭 = 길게 누르기. 길게 누를 때 브라우저 메뉴가 뜨지 않게
  function onMapMenu(e) {
    if (e.target.closest && e.target.closest(NOT_MAP)) return;
    e.preventDefault();
    if (gesture.lp) return; // 길게 누르기로 이미 열었다
    cancelLongPress();
    gesture.used = true;
    pickAt(e.clientX, e.clientY);
  }

  // ---------- 화면 버튼 자동 숨김: 화면을 한 번 터치하면 3초 동안 보인다 ----------
  const CHROME_MS = 3000;
  let chromeTimer = 0;
  function showChrome() {
    $('#map').classList.remove('chrome-hidden');
    $('#app').classList.add('chrome-on');   // v300: 경고 묶음이 검색 버튼 밑으로 비킨다
    clearTimeout(chromeTimer);
    chromeTimer = setTimeout(hideChrome, CHROME_MS);
  }
  function hideChrome() {
    // 지도를 손으로 보고 있거나(따라가기 꺼짐) 경로 미리보기·설정·검색 창이 열려 있으면 기다린다
    if (!state.following || nav.preview || !$('#sheet').hidden || !$('#searchSheet').hidden) {
      chromeTimer = setTimeout(hideChrome, CHROME_MS);
      return;
    }
    $('#map').classList.add('chrome-hidden');
    $('#app').classList.remove('chrome-on');
  }
  document.addEventListener('pointerdown', showChrome, { capture: true, passive: true });
  if (!$('#map').classList.contains('chrome-hidden')) $('#app').classList.add('chrome-on');   // v300: 처음엔 버튼이 보인다

  // 지도 방향: 진행 방향이 위(주행 화면) ↔ 북쪽 고정. 지도 오른쪽 버튼으로 바로 바꾼다.
  const ICON_HUP = '<svg viewBox="0 0 24 24"><path d="M12 3.5 18 19l-6-3.4L6 19z" fill="currentColor" stroke="none"/></svg>';
  const ICON_NUP = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M9.2 15.5v-7l5.6 7v-7"/></svg>';
  function renderHupBtn() {
    const b = $('#hupBtn');
    b.innerHTML = prefs.headingUp ? ICON_HUP : ICON_NUP;
    b.classList.toggle('on', prefs.headingUp);
    b.setAttribute('aria-label', prefs.headingUp ? '진행 방향 위로 (누르면 북쪽 고정)' : '북쪽 고정 (누르면 진행 방향 위로)');
    const opt = $('#optHup');
    if (opt) { opt.checked = prefs.headingUp; $('#optTilt').disabled = !prefs.headingUp; }
  }
  function setHeadingUp(on) {
    prefs.headingUp = on;
    store.set('hup', on ? null : '0');
    renderHupBtn();
    setFollowing(true);
    layoutView();
    toast(on ? '진행 방향 위로' : '북쪽 위로', '', 2000);
  }
  $('#hupBtn').onclick = () => setHeadingUp(!prefs.headingUp);
  $('#map').addEventListener('pointerdown', onMapDown, true);
  $('#map').addEventListener('pointermove', onMapMove, { capture: true, passive: true });
  window.addEventListener('pointerup', onMapUp, true);
  window.addEventListener('pointercancel', onMapUp, true);
  $('#map').addEventListener('wheel', onMapWheel, { capture: true, passive: true });
  $('#map').addEventListener('contextmenu', onMapMenu, true);
  window.addEventListener('resize', queueLayout);
  window.addEventListener('orientationchange', queueLayout);
  if (window.ResizeObserver) new ResizeObserver(queueLayout).observe($('#map'));

  // ---------- 진단 (실차 GPS / 화면 반응 측정) ----------
  const diag = { on: false, last: null, intervals: [], delays: [], accs: [], procs: [], paints: [], spdNull: 0, hdgNull: 0, n: 0, log: [] };
  // 첫 로딩 때 튀는 값에 흔들리지 않게 중앙값을 쓴다
  const avg = (a) => {
    if (!a.length) return NaN;
    const s = a.slice().sort((x, y) => x - y), m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };
  const push = (a, v, max) => { a.push(v); if (a.length > (max || 60)) a.shift(); };
  function diagRaw(p) {
    // 브라우저가 주는 원본 위치값 기준으로 측정 (데모 중에도 계속 잰다)
    const now = Date.now();
    diag.n++;
    if (diag.last) push(diag.intervals, p.timestamp - diag.last);
    diag.last = p.timestamp;
    push(diag.delays, now - p.timestamp);
    push(diag.accs, p.coords.accuracy);
    if (p.coords.speed == null || Number.isNaN(p.coords.speed)) diag.spdNull++;
    if (p.coords.heading == null || Number.isNaN(p.coords.heading)) diag.hdgNull++;
    if (diag.on) {
      diag.log.push([now, p.timestamp, +p.coords.latitude.toFixed(6), +p.coords.longitude.toFixed(6),
        Math.round(p.coords.accuracy), p.coords.speed == null ? null : +p.coords.speed.toFixed(2),
        p.coords.heading == null ? null : Math.round(p.coords.heading)]);
      if (diag.log.length > 20000) diag.log.shift();
    }
  }
  function diagAfterFix(f, t0) {
    const proc = performance.now() - t0;
    push(diag.procs, proc);
    // 위치를 받은 뒤 실제로 화면에 그려지기까지 (다음 프레임 2번) 걸린 시간
    requestAnimationFrame(() => requestAnimationFrame(() => {
      push(diag.paints, performance.now() - t0);
      if (diag.on) renderDiag();
    }));
    if (diag.on && diag.log.length && !state.demoTimer) { // 데모 값이 실제 GPS 기록에 섞이지 않게
      const last = diag.log[diag.log.length - 1];
      if (last.length === 7) last.push(Math.round(state.speedKmh), Math.round(proc), state.demoTimer ? 1 : 0);
    }
  }
  function renderDiag() {
    const box = $('#diagBox');
    if (!box) return;
    const iv = avg(diag.intervals), hz = iv > 0 ? 1000 / iv : NaN;
    const n = Math.max(1, diag.n);
    box.innerHTML =
      '<b>진단</b> GPS ' + (Number.isFinite(hz) ? hz.toFixed(2) + 'Hz' : '-') +
      ' (간격 ' + (Number.isFinite(iv) ? Math.round(iv) + 'ms' : '-') + ')' +
      ' · 위치 지연 ' + (diag.delays.length ? Math.round(avg(diag.delays)) + 'ms' : '-') +
      ' · 정확도 ±' + (diag.accs.length ? Math.round(avg(diag.accs)) + 'm' : '-') +
      '<br>속도값 ' + (diag.n ? (100 - Math.round(diag.spdNull / n * 100)) + '% 제공' : '-') +
      ' · 방향값 ' + (diag.n ? (100 - Math.round(diag.hdgNull / n * 100)) + '% 제공' : '-') +
      ' · 처리 ' + (diag.procs.length ? avg(diag.procs).toFixed(1) + 'ms' : '-') +
      ' · 화면 반영 ' + (diag.paints.length ? Math.round(avg(diag.paints)) + 'ms' : '-') +
      ' · 기록 ' + diag.log.length + '개';
  }
  function setDiag(on) {
    diag.on = on;
    store.set('diag', on ? '1' : null);
    let box = $('#diagBox');
    if (on && !box) {
      box = document.createElement('div');
      box.id = 'diagBox';
      box.className = 'diagbox';
      $('#map').appendChild(box);
    }
    if (box) box.hidden = !on;
    if (on) renderDiag();
    $('#diagToggle').textContent = on ? '진단 모드 끄기' : '진단 모드 켜기';
  }
  async function uploadDiag() {
    if (!diag.log.length) { toast('아직 기록이 없습니다. 진단 모드를 켜고 주행해 주세요.', 'bad', 5000); return; }
    if (!isOp()) { toast('운영자 토큰이 있어야 올릴 수 있어요 (개발자 메뉴).', 'bad', 5000); return; }
    toast('기록 올리는 중…', '', 0);
    try {
      // v172: 서버가 500KB 까지만 받는다 → 최근 기록부터 들어가는 만큼
      let rows = diag.log.slice(-5000);
      while (rows.length > 100 && JSON.stringify(rows).length > 470000) rows = rows.slice(Math.floor(rows.length / 4));
      const ctrl = new AbortController(), to = setTimeout(() => ctrl.abort(), 90000);
      const r = await fetch(proxyUrl() + '/log', {
        method: 'POST', signal: ctrl.signal, headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          ua: navigator.userAgent, screen: [screen.width, screen.height, devicePixelRatio],
          viewport: [innerWidth, innerHeight], map: mapA === NaverAdapter ? 'naver' : 'osm',
          fields: ['now', 'gpsTime', 'lat', 'lng', 'acc', 'speed', 'heading', 'shownKmh', 'procMs', 'demo'],
          rows,
        }),
      }).finally(() => clearTimeout(to));
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(r.status === 401 ? '운영자 토큰이 맞지 않아요' : (j.error || 'HTTP ' + r.status));
      toast('기록을 올렸습니다. 기록 번호: ' + j.id + ' (이 번호를 알려 주세요)', '', 0);
    } catch (e) {
      toast('기록을 올리지 못했습니다: ' + e.message, 'bad', 8000);
    }
  }

  // ---------- 데모 주행 (차 없이 화면 확인용) ----------
  const DEMO_ROUTE = [
    { lat: 37.5658, lng: 126.9772 }, // 서울시청
    { lat: 37.5712, lng: 126.9769 }, // 세종로 사거리
    { lat: 37.5757, lng: 126.9768 }, // 광화문 앞
    { lat: 37.5762, lng: 126.9806 }, // 동십자각
    { lat: 37.5765, lng: 126.9856 }, // 안국역
    { lat: 37.5706, lng: 126.9880 }, // 종로2가
    { lat: 37.5700, lng: 126.9830 }, // 종각
    { lat: 37.5693, lng: 126.9790 }, // 청계광장
  ];

  // 데모는 경유지를 직선으로 잇지 않고 네이버 길찾기의 실제 도로 경로를 따라 달린다. 한 번 받아 두고 다시 쓴다.
  const llStr = (p) => p.lng.toFixed(6) + ',' + p.lat.toFixed(6);
  let demoRoad = null;
  async function demoRoadPath() {
    if (demoRoad) return demoRoad;
    try {
      const cached = JSON.parse(store.get('demoRoad') || 'null');
      if (cached && cached.v === 1 && cached.pts && cached.pts.length > 10) { demoRoad = cached; return demoRoad; }
    } catch (e) { /* 캐시 없음 */ }
    const W = DEMO_ROUTE;
    const r = await api('/route', {
      start: llStr(W[0]), goal: llStr(W[7]), option: 'trafast',
      waypoints: [W[2], W[4], W[5]].map(llStr).join('|'),
    });
    demoRoad = { v: 1, pts: r.path.map((p) => ({ lat: p[1], lng: p[0] })), turns: (r.guide || []).map((g) => g.i) };
    store.set('demoRoad', JSON.stringify(demoRoad));
    return demoRoad;
  }

  let demoSaved = null, demoGen = 0;
  async function startDemo() {
    stopDemo(true);
    $('#gpsNotice').hidden = true;   // 위치 권한이 꺼져 있어도 데모는 볼 수 있게
    const gen = ++demoGen;
    if (nav.preview) { startNav(); nav.byDemo = true; } // 데모가 시작한 안내는 데모가 끝나면 함께 끝낸다
    const onRoute = !!(nav.active && nav.pts);
    let path, stops, turns;
    if (onRoute) {
      path = nav.pts.slice();
      stops = new Set();
      turns = new Set(nav.guides.map((g) => g.i)); // 회전 지점 감속
    } else {
      let road = null;
      try { toast('데모 경로(실제 도로)를 불러오는 중…', '', 3000); road = await demoRoadPath(); } catch (e) { road = null; }
      if (gen !== demoGen) return; // 불러오는 사이에 멈추거나 다시 시작함
      if (road) {
        path = road.pts;
        turns = new Set(road.turns);
        stops = new Set(road.turns.filter((_, k) => k % 3 === 1)); // 몇몇 교차로에서 신호 대기
      } else {
        path = DEMO_ROUTE.concat([DEMO_ROUTE[0]]); // 서버에 못 닿으면 예전 방식
        turns = new Set();
        stops = new Set([2, 4, 6]);
      }
    }
    const cruise = onRoute ? 17 : 15;                                   // m/s
    demoSaved = { trip: state.trip, driveMs: state.driveMs, odo: state.odo, maxKmh: state.maxKmh }; // 실제 주행 기록은 보관
    state.fix = null; state.trip = 0; state.driveMs = 0; state.heading = null; state.maxKmh = 0;
    let seg = 0, along = 0, v = 0, stopLeft = 0, last = Date.now();

    const lookahead = (set) => {
      if (!set.size) return Infinity;
      let dist = haversine(path[seg], path[seg + 1]) - along;
      for (let j = seg + 1; j < path.length && dist < 400; j++) {
        if (set.has(j)) return dist;
        if (j + 1 < path.length) dist += haversine(path[j], path[j + 1]);
      }
      return Infinity;
    };

    const tick = () => {
      const now = Date.now();
      const dt = Math.min(2, (now - last) / 1000);
      last = now;
      if (seg >= path.length - 1) {
        if (onRoute) { stopDemo(false); return; }
        seg = 0; along = 0;
      }
      if (stopLeft > 0) {
        stopLeft -= dt; v = 0;
      } else {
        const dStop = lookahead(stops), dTurn = lookahead(turns);
        let target = cruise;
        if (dStop < v * v / (2 * 2.5) + 14) target = 0;
        else if (dTurn < 50) target = 7;
        v = target > v ? Math.min(target, v + 2.0 * dt) : Math.max(target, v - 2.8 * dt);
        if (target === 0 && v < 1.2) v = 1.2; // 정지선까지 서행
        along += v * dt;
        while (seg < path.length - 1) {
          const len = haversine(path[seg], path[seg + 1]);
          if (along < len) break;
          along -= len; seg++;
          if (stops.has(seg)) { along = 0; v = 0; stopLeft = 5; break; }
        }
      }
      const a = path[Math.min(seg, path.length - 1)], b = path[Math.min(seg + 1, path.length - 1)];
      const len = haversine(a, b);
      const r = len > 0 ? Math.min(1, along / len) : 0;
      onFix({
        lat: a.lat + (b.lat - a.lat) * r, lng: a.lng + (b.lng - a.lng) * r,
        acc: 5, speed: v, heading: len > 0.5 ? bearing(a, b) : null, t: now,
      });
    };

    tick();
    state.demoTimer = setInterval(tick, 1000);
    $('#app').classList.add('demo');
    toast(onRoute ? '경로를 따라 데모 주행합니다.' : '데모 주행 중 · 설정에서 멈출 수 있어요', '', 3000);
  }

  function stopDemo(silent) {
    demoGen++; // 경로를 불러오는 중인 데모도 취소
    if (!state.demoTimer) return;
    clearInterval(state.demoTimer);
    state.demoTimer = 0;
    state.fix = null; state.speedKmh = 0; state.heading = null;
    camState.target = null; camState.section = null; camState.passed.clear(); camState.saidById.clear();
    if (demoSaved) {
      state.trip = demoSaved.trip; state.driveMs = demoSaved.driveMs; state.odo = demoSaved.odo; state.maxKmh = demoSaved.maxKmh;
      demoSaved = null;
    }
    if (nav.byDemo) endNav();
    render(); renderCam();
    $('#app').classList.remove('demo');
    if (gpsDenied) { setGps('bad', '위치 권한 꺼짐'); gpsNotice(true); } else setGps('warn', 'GPS 신호 찾는 중');
    if (!silent) toast('데모를 멈췄습니다.', '', 2500);
  }

  // ---------- 키보드 모의 주행 (PC 시험용: 주소에 ?sim 이 있을 때만. 차 주소에는 없으므로 차에는 나오지 않는다) ----------
  // 2026-11-15 요청 '내가 직접 wasd 키로 운전하면서 해 보고 싶다. w 누르면 속도가 점점 올라가고 s 누르면 브레이크, w 떼면 점점 줄어듦',
  // 이어서 '모의 주행할 때 도로 벗어나면 안 돼'. 그래서 차는 늘 '길(궤도)' 위로만 간다:
  //  - 길안내 중이면 안내 경로를 따라간다 (W/S 는 속도만)
  //  - 아니면 지금 방향으로 1.2km 앞까지 네이버 길찾기 경로를 받아 그 길을 따라가고, 거의 다 가면 다음 앞길을 또 받는다.
  //    A/D 를 누르면 그쪽(±80°, 250m)으로 가는 길을 받아 다음 갈림길에서 그쪽으로 꺾는다. 길을 받는 동안은 그 자리에 선다
  // W/↑ 가속(빠를수록 천천히 붙음) · S/↓ 브레이크 · 아무것도 안 누르면 서서히 줄어듦 · Space 급정거 · Esc 끝.
  // 키는 자판 위치(e.code)로 읽어 한글 입력 상태에서도 된다. 위치는 실제 GPS 처럼 1초에 한 번 onFix 로 넣는다(길안내·단속·재탐색이 그대로 반응).
  // 데모와 같은 표시(state.demoTimer)를 써서 실제 GPS 는 무시하고, 주행 기록은 보관했다가 끝나면 되돌린다
  const sim = { on: false, lat: 0, lng: 0, h: 0, v: 0, keys: new Set(), last: 0, loop: 0, timer: 0, track: null, s: 0, fetching: false, gen: 0, failAt: 0, note: '', turnFrom: null, straightAt: 0, leftRoute: null, dragging: false };
  const SIM_CAR = { name: 'RS7', grip: 8.6, P: 394000, m: 2075, k: 0.000291, c: 0.15, vmax: 84.75 };
  const SIM_KEYS = { KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', Space: 'stop' };
  function simTrack(pts, src) {
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + haversine(pts[i - 1], pts[i]));
    return { pts, cum, total: cum[cum.length - 1], src };
  }
  function simLocate(tr, p) {   // p 에 가장 가까운 궤도 위 거리
    let best = { d: Infinity, s: 0 };
    for (let i = 0; i < tr.pts.length - 1; i++) {
      const q = projectSeg(p, tr.pts[i], tr.pts[i + 1]);
      if (q.dist < best.d) best = { d: q.dist, s: tr.cum[i] + q.t * (tr.cum[i + 1] - tr.cum[i]) };
    }
    return best.s;
  }
  function simPointAt(tr, s) {
    s = Math.max(0, Math.min(tr.total, s));
    let i = 1;
    while (i < tr.cum.length - 1 && tr.cum[i] < s) i++;
    const a = tr.pts[i - 1], b = tr.pts[i], seg = tr.cum[i] - tr.cum[i - 1], t = seg > 0 ? (s - tr.cum[i - 1]) / seg : 0;
    return { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t };
  }
  // 궤도의 s0~s1 구간 점들
  function simSlice(tr, s0, s1) {
    const out = [simPointAt(tr, s0)];
    for (let i = 0; i < tr.pts.length; i++) if (tr.cum[i] > s0 && tr.cum[i] < s1) out.push(tr.pts[i]);
    out.push(simPointAt(tr, s1));
    return out;
  }
  // 앞길 받기: 지금 궤도에서 lead 미터 앞(지금 달리는 길 위)에서 출발해 방향 dir 로 dist 앞 지점까지 가는 네이버 길찾기 경로를 받아
  // 지금 자리~그 출발점 구간 뒤에 이어 붙인다. 지금 자리에서 바로 물으면 출발점이 옆 큰길에 붙어 차가 그쪽으로 튀었다
  // 받은 길이 처음 200m 안에서 거꾸로(135° 넘게) 도는지 (유턴)
  function simUturn(pts, dir) {
    let d = 0;
    for (let i = 1; i < pts.length && d < 200; i++) {
      const seg = haversine(pts[i - 1], pts[i]);
      if (seg > 3 && angleDiff(bearing(pts[i - 1], pts[i]), dir) > 135) return true;
      d += seg;
    }
    return false;
  }
  function simFetchRoad(dir, dist, why, lead, retry) {
    if (sim.fetching || !sim.on) return;
    sim.fetching = true; sim.note = why || '앞길을 받는 중…'; renderSimHud();
    const tr0 = sim.track && sim.track.src === 'road' ? sim.track : null;
    const startS = tr0 ? Math.min(tr0.total, sim.s + (lead || 0)) : 0;
    // 출발점은 가는 방향 오른쪽으로 6m: 우측 통행이라 중앙분리대 있는 길에서 반대편 차로에 붙지 않게
    const base = tr0 ? simPointAt(tr0, startS) : { lat: sim.lat, lng: sim.lng };
    const from = aheadPt(base, (dir + 90) % 360, 6), to = aheadPt(base, dir, dist);
    const gen = ++sim.gen;
    api('/route', { start: from.lng.toFixed(6) + ',' + from.lat.toFixed(6), goal: to.lng.toFixed(6) + ',' + to.lat.toFixed(6), options: 'traoptimal' }, null, 12000)
      .then((j) => {
        const r = (j.alternatives || [])[0];
        if (!r || gen !== sim.gen || !sim.on || (nav.active && nav.pts && nav.pts !== sim.leftRoute)) return;
        const got = r.path.map((q) => ({ lat: q[1], lng: q[0] }));
        if (got.length < 2) throw new Error('짧은 길');
        // 곧게 갈 앞길이 처음부터 유턴이면 더 먼 곳(3배)으로 한 번 더 묻는다 (짧은 골목 끝에서 돌아 나오는 길을 피하려고)
        if (!retry && simUturn(got, why ? sim.h : dir)) { sim.fetching = false; simFetchRoad(dir, dist * (why ? 2 : 3), why, lead, true); return; }
        if (tr0 && sim.track === tr0 && sim.s <= startS) {
          sim.track = simTrack(simSlice(tr0, sim.s, startS).concat(got), 'road'); sim.s = 0;   // 이어 붙이기 (차는 제자리에서 그대로)
        } else {
          sim.track = simTrack(got, 'road'); sim.s = simLocate(sim.track, { lat: sim.lat, lng: sim.lng });
        }
        sim.note = '';
      })
      .catch(() => { if (gen === sim.gen) { sim.failAt = Date.now(); sim.note = '길을 못 받았어요 · 잠시 뒤 다시'; } })
      .finally(() => { if (gen === sim.gen) sim.fetching = false; renderSimHud(); });
  }
  function simFix() {
    onFix({ lat: sim.lat, lng: sim.lng, acc: 5, speed: sim.v, heading: sim.h, t: Date.now() });
  }
  function simPhysics() {
    if (state.demoTimer !== sim.timer) { simStop(true); return; }   // 설정의 데모 버튼 등으로 멈춘 경우
    const now = performance.now(), dt = Math.min(1, (now - sim.last) / 1000);   // 창이 가려져 타이머가 느려져도 시간은 그대로 흐르게
    sim.last = now;
    if (sim.dragging) return;   // 차를 끄는 동안은 그 자리에
    const k = sim.keys;
    // 궤도 고르기: 길안내 중이면 안내 경로, 아니면 받은 앞길
    // 차를 끌어다 경로 밖에 놓았으면 그 경로는 따르지 않는다 (길을 따라 달리다 재탐색으로 새 경로가 오면 그 경로로)
    const navPts = nav.active && nav.pts && nav.pts.length > 1 && nav.pts !== sim.leftRoute ? nav.pts : null;
    if (navPts && (!sim.track || sim.track.pts !== navPts)) {
      sim.track = simTrack(navPts, 'nav'); sim.s = simLocate(sim.track, { lat: sim.lat, lng: sim.lng }); sim.note = '';
    } else if (!navPts && sim.track && sim.track.src === 'nav') sim.track = null;   // 안내가 끝나면 앞길을 새로 받는다
    const tr = sim.track;
    if (!navPts && !sim.fetching && Date.now() - sim.failAt > 3000 && (!tr || tr.total - sim.s < 150)) {
      const endDir = tr ? bearing(simPointAt(tr, tr.total - 15), simPointAt(tr, tr.total)) : sim.h;
      simFetchRoad(endDir, 1200, null, tr ? tr.total - sim.s : 0);
    }
    // 아우디 RS7 기준 (2026-11-15 요청): 처음엔 타이어 접지 한계(8.6m/s²), 그 뒤엔 바퀴 출력(630마력의 약 85%)으로, 공기 저항이
    // 출력과 맞먹는 305km/h 에서 멈춘다 → 0→100km/h 3.4초, 0→200km/h 약 11초, 최고 305km/h. 떼면 엔진 브레이크 + 공기 저항
    let a;
    if (k.has('stop')) a = -10;
    else if (k.has('down')) a = -8;
    else if (k.has('up')) a = Math.min(SIM_CAR.grip, SIM_CAR.P / (SIM_CAR.m * Math.max(sim.v, 1))) - SIM_CAR.k * sim.v * sim.v - SIM_CAR.c;
    else a = -(0.6 + SIM_CAR.k * sim.v * sim.v);
    sim.v = Math.max(0, Math.min(SIM_CAR.vmax, sim.v + a * dt));
    if (!tr || sim.s >= tr.total - 0.5) {
      sim.v = 0;    // 길이 없거나 길 끝: 그 자리에 선다 (길 밖으로 나가지 않게)
      if (tr && tr.src === 'nav') sim.note = '경로 끝';
    } else {
      sim.s = Math.min(tr.total, sim.s + sim.v * dt);
      const p = simPointAt(tr, sim.s), ahead = simPointAt(tr, sim.s + 8);
      sim.lat = p.lat; sim.lng = p.lng;
      if (haversine(p, ahead) > 1) sim.h = bearing(p, ahead);
      // A/D 로 꺾은 뒤: 다 꺾었으면(55° 넘게 돌았으면) 30m 더 가서 그 길로 곧게 앞길을 새로 받는다
      // (옆 250m 지점까지 가는 길을 끝까지 따르면 일방통행 많은 곳에서 블록을 빙 돌았다)
      if (sim.turnFrom != null && angleDiff(sim.h, sim.turnFrom) > 55) { sim.turnFrom = null; sim.straightAt = sim.s + 30; }
      if (sim.straightAt && sim.s >= sim.straightAt && !sim.fetching) { sim.straightAt = 0; simFetchRoad(sim.h, 1200, null, 20); }
    }
    renderSimHud();
  }
  function simTurn(side) {   // A/D: 다음 갈림길에서 그쪽으로 (길안내 중에는 경로를 따라가므로 쓰지 않는다)
    if (!sim.on) return;
    if (nav.active && nav.pts && nav.pts !== sim.leftRoute) { sim.note = '길안내 중에는 경로를 따라가요'; renderSimHud(); return; }
    sim.gen++; sim.fetching = false;   // 받고 있던 앞길은 버린다
    sim.turnFrom = sim.h; sim.straightAt = 0;
    simFetchRoad((sim.h + side * 70 + 360) % 360, 400, side < 0 ? '왼쪽 길을 찾는 중…' : '오른쪽 길을 찾는 중…', 15);
  }
  function simStart() {
    if (sim.on) return;
    if (state.demoTimer) stopDemo(true);
    const c = state.fix || (mapA && mapA.getCenter && mapA.getCenter()) || { lat: 37.5663, lng: 126.9779 };
    sim.lat = c.lat; sim.lng = c.lng; sim.h = state.heading != null ? state.heading : 0; sim.v = 0;
    sim.track = null; sim.s = 0; sim.fetching = false; sim.failAt = 0; sim.note = ''; sim.turnFrom = null; sim.straightAt = 0; sim.leftRoute = null;
    demoSaved = { trip: state.trip, driveMs: state.driveMs, odo: state.odo, maxKmh: state.maxKmh };
    state.trip = 0; state.driveMs = 0; state.maxKmh = 0;
    $('#gpsNotice').hidden = true;
    sim.on = true; sim.last = performance.now();
    sim.timer = state.demoTimer = setInterval(simFix, 1000);
    sim.loop = setInterval(simPhysics, 50);
    $('#app').classList.add('demo');
    simFix();
    setFollowing(true);
    renderSimHud();
  }
  function simStop(silent) {
    if (!sim.on) return;
    sim.on = false; sim.keys.clear(); sim.v = 0; sim.gen++; sim.track = null; sim.fetching = false;
    clearInterval(sim.loop);
    if (state.demoTimer === sim.timer) stopDemo(true);
    sim.timer = 0;
    renderSimHud();
    if (!silent) toast('모의 주행을 끝냈어요. 다시 W 를 누르면 지도 가운데에서 시작해요.', '', 3000);
  }
  function renderSimHud() {
    const el = $('#simHud');
    if (!el) return;
    const mode = !sim.on ? '' : sim.note ? sim.note : sim.track && sim.track.src === 'nav' ? '안내 경로를 따라감' : '도로를 따라감';
    const help = (nav.active ? 'W 가속 · S 브레이크 · Space 급정거' : 'W 가속 · S 브레이크 · A/D 다음 갈림길에서 꺾기 · Space 급정거') + ' · 차를 끌어 옮기기 · Esc 끝';
    el.innerHTML = sim.on
      ? '<b>모의 주행 · ' + SIM_CAR.name + '</b> <span class="sv">' + Math.round(sim.v * 3.6) + '</span> km/h · ' + dirName(sim.h) + ' ' + Math.round(sim.h) + '° · ' + esc(mode) +
        '<small>' + help + '</small>'
      : '<b>모의 주행</b> W 를 누르면 지도 가운데에서 가까운 도로로 출발<small>' + help + '</small>';
  }
  if (params.has('sim')) {
    const hud = document.createElement('div');
    hud.id = 'simHud'; hud.className = 'simhud';
    $('#app').appendChild(hud);
    renderSimHud();
    const typing = (e) => /^(INPUT|TEXTAREA|SELECT)$/.test((e.target && e.target.tagName) || '') || (e.target && e.target.isContentEditable);
    window.addEventListener('keydown', (e) => {
      if (typing(e)) return;
      if (e.code === 'Escape' && sim.on) { simStop(false); return; }
      const k = SIM_KEYS[e.code];
      if (!k) return;
      e.preventDefault();
      if (!sim.on && k === 'up') simStart();
      if (!sim.on) return;
      if ((k === 'left' || k === 'right') && !e.repeat) simTurn(k === 'left' ? -1 : 1);
      sim.keys.add(k);
    });
    window.addEventListener('keyup', (e) => { const k = SIM_KEYS[e.code]; if (k) sim.keys.delete(k); });
    window.addEventListener('blur', () => sim.keys.clear());   // 창을 벗어나면 누른 키가 남지 않게
    // 차 끌어 옮기기: 내 차 아이콘 위(반지름 36px)에서 누르면 지도를 끌지 않고 차를 끈다. 놓은 자리 = 새 GPS 위치(가까운 도로로 이어 달림).
    // 길안내 중 경로 밖에 놓으면 그 길을 따라 달리고, 앱이 경로 이탈로 재탐색한다
    let ghost = null;
    const onCar = (e) => { const r = meEl.getBoundingClientRect(); return r.width && Math.hypot(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2)) < 36; };
    window.addEventListener('pointerdown', (e) => {
      if (!sim.on || e.button !== 0 || !onCar(e)) return;
      e.stopImmediatePropagation(); e.preventDefault();
      sim.dragging = true;
      ghost = document.createElement('div'); ghost.className = 'simghost';
      ghost.style.left = e.clientX + 'px'; ghost.style.top = e.clientY + 'px';
      document.body.appendChild(ghost);
    }, true);
    window.addEventListener('mousedown', (e) => { if (sim.dragging) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
    window.addEventListener('pointermove', (e) => { if (sim.dragging) e.stopImmediatePropagation(); }, true);
    window.addEventListener('pointermove', (e) => { if (ghost) { ghost.style.left = e.clientX + 'px'; ghost.style.top = e.clientY + 'px'; } });
    window.addEventListener('pointerup', (e) => {
      if (!sim.dragging) return;
      sim.dragging = false;
      if (ghost) { ghost.remove(); ghost = null; }
      const cp = canvasPoint(e.clientX, e.clientY);
      if (!cp || !mapA || !mapA.coordAt) return;
      let p = null;
      try { p = mapA.coordAt(cp.x, cp.y); } catch (err) { p = null; }
      if (p && Number.isFinite(p.lat) && Number.isFinite(p.lng)) simTeleport(p);
    });
  }
  function simTeleport(p) {
    sim.lat = p.lat; sim.lng = p.lng; sim.v = 0;
    sim.gen++; sim.fetching = false; sim.track = null; sim.s = 0; sim.turnFrom = null; sim.straightAt = 0; sim.failAt = 0;
    if (nav.active && nav.pts) sim.leftRoute = nav.pts;   // 놓은 자리에서는 원래 경로를 따르지 않는다
    sim.note = '옮겼어요 · W 로 출발';
    simFix();
    setFollowing(true);
    renderSimHud();
  }

  // ---------- 버튼 ----------
  $('#zin').onclick = () => manualZoom(1);
  $('#zout').onclick = () => manualZoom(-1);
  // v177 (2026-11-20 운전자 '내 위치로 작동이 잘 안 먹는 거 같애서'): 예전엔 따라가기만 켜고 지도는 부드럽게 옮기기(panTo)에 맡겨서,
  // 서 있거나 화면 그리기가 늦으면 눌러도 지도가 그대로인 것처럼 보였고, 손으로 바꾼 배율(v174 2분 유지)도 그대로 남았다.
  // 이제 누르면 바로(애니메이션 없이) 내 차 자리로 옮기고, 손 배율을 풀어 자동 배율(속도·도착)로 돌아간다. 위치를 아직 모르면 그렇다고 알린다
  function goMe() {
    zoomCtl.manualUntil = 0;
    setFollowing(true);
    if (!state.fix || !mapA) { toast('아직 내 위치를 몰라요. GPS 신호를 기다리는 중이에요.', '', 3000); return; }
    const p = mePos();
    try { if (mapA.stop) mapA.stop(); } catch (e) { /* 멈출 애니메이션 없음 */ }
    mapA.center(p.lat, p.lng, true);
    const v = state.speedKmh;
    const z = nav.active && nav.remain != null && nav.remain < ZOOM_ARRIVE_M ? 18 : v >= 5 ? speedZoom(v) : 17;
    if (Math.round(mapA.getZoom()) !== z) { zoomCtl.last = state.fix.t; mapA.setZoom(z); }
  }
  $('#locate').onclick = goMe;
  $('#backMe').onclick = goMe;
  $('#searchBtn').onclick = () => openSearch('dest');
  $('#searchClose').onclick = closeSearch;
  $('#searchSheet').addEventListener('click', (e) => { if (e.target === $('#searchSheet')) closeSearch(); });
  $('#qBtn').onclick = doSearch;
  $('#q').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { clearTimeout(qTimer); doSearch(); } });
  $('#q').addEventListener('input', onQueryInput);
  $('#rcStart').onclick = () => { rcAutoStop(); return nav.comparing ? endCompare(true) : startNav(); };
  $('#rcCancel').onclick = () => { rcAutoStop(); return nav.comparing ? endCompare(false) : endNav(); };
  // 경로 카드: 주차장 입구 ↔ 정문(원래 목적지 자리) 바꿔서 다시 찾기
  $('#rcParkBtn').onclick = () => {
    if (!nav.dest || !nav.dest.park || nav.busy) return;
    nav.dest.parkOff = !nav.dest.parkOff;
    planRoute(nav.dest, false);
  };
  // 하단 위치 띠를 누르면 버튼이 올라온다
  $('#roadName').addEventListener('click', toggleTray);
  $('#ntCompare').onclick = () => { closeTray(); if (nav.active && nav.dest) planRoute(nav.dest, 'compare'); };
  $('#ntReroute').onclick = () => { closeTray(); if (nav.active && nav.dest) planRoute(nav.dest, 'manual'); };
  $('#ntVia').onclick = () => {
    closeTray();
    if (!nav.active || !nav.dest) return;
    if (nav.via && nav.via.length) { nav.via = []; planRoute(nav.dest, 'via'); toast('경유지를 뺐어요. 경로를 다시 찾습니다.', '', 3000); }
    else openSearch('via');
  };
  $('#ntSearch').onclick = () => { closeTray(); openSearch('dest'); };
  $('#ntVol').onclick = () => { volShow($('#ntVolBox').hidden); clearTimeout(tray.timer); tray.timer = setTimeout(closeTray, 8000); };
  (() => {
    const bar = $('#ntVolBar');
    const end = (e) => { if (!volUi.drag) return; volUi.drag = false; bar.classList.remove('drag'); volSet(volFromY(e.clientY)); };
    bar.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      try { bar.setPointerCapture(e.pointerId); } catch (err) { /* 시험 이벤트 */ }
      volUi.drag = true; bar.classList.add('drag'); volSet(volFromY(e.clientY), true);
    });
    bar.addEventListener('pointermove', (e) => { if (volUi.drag) volSet(volFromY(e.clientY), true); });
    bar.addEventListener('pointerup', end);
    bar.addEventListener('pointercancel', end);
  })();
  $('#ntUpdate').onclick = () => { closeTray(); goUpdate(); };
  $('#updBtn').onclick = goUpdate;
  $('#navEnd').onclick = () => { endNav(); say('안내를 종료합니다.', 1); };
  $('#nbEnd').onclick = (e) => { e.stopPropagation(); endNav(); say('안내를 종료합니다.', 1); };   // v263 아래 가운데 띠
  // v263: '의견' 버튼은 왼쪽 아래 모서리로, GPS 는 오른쪽 아래 주행 기록 카드 맨 위 줄로 (테슬라 모드만 쓴다)
  (() => {
    const trip = $('.trip'), fw = $('.fbwrap'), fp = $('#fbPanel'), gps = $('.gps'), hd = $('.trip > .heading');
    if (!trip || !fw) return;
    const corner = document.createElement('div');
    corner.className = 'fbcorner';
    trip.parentNode.insertBefore(corner, trip);
    // v286 (운전자 '제보랑 의견은 왼쪽 하단 안에다가 넣어 주는 게 좋아'): 왼쪽 아래 모서리에 동그란 '제보'·'의견' 두 개 나란히 (왼쪽 칸 흐름에서 빼낸다)
    const mb = $('#camMissBtn');
    if (mb) corner.appendChild(mb);
    corner.appendChild(fw);
    // v300 (운전자 '업데이트 버튼은 이제 의견 오른쪽에 나타나도록'): 새 버전이 있을 때만 '의견' 바로 오른쪽에 동그란 '업데이트'
    const ub = $('#updBtn');
    if (ub) corner.appendChild(ub);
    if (fp) corner.appendChild(fp);
  })();
  // ---------- v202 '잘못된 정보 신고' 하나로 (2026-11-24 운전자 '틀림 놓침에서 틀림 없애고 놓침을 잘못 된 정보 신고로 바꾸고') ----------
  // 버튼 하나. 누른 순간 단속 경고 카드가 1초 넘게 떠 있으면 그 카메라 신고(예전 '틀림': 14일 흐리게, 다른 날 또 누르면 숨김),
  // 카드가 없으면 놓친 단속 신고(예전 '놓침': 차 안 진단 v171 · 신고 지점 v169) + 네이버 확인 요청(/check). 서버 기록의 user 칸은 그대로 'wrong'·'missed'
  // v282 (운전자 '잘못된 정보 신고를 제보로 빨간색 넣어주고'): 버튼 글자는 '제보', 빨간 바탕 (읽어 주는 이름은 '잘못된 정보 제보')
  const REPORT_LABEL = '제보', REPORT_ARIA = '잘못된 정보 제보';
  // v286 (운전자 '의견 아이콘처럼 제보도 동그라미의 아이콘을 좀 만들어서 제보라고 써줬으면'): 동그란 버튼 안에 깃발 + '제보'. 글자만 바꿀 때 그림이
  //   지워지지 않게 늘 이 함수로 (보냄·저장·취소처럼 긴 글자면 CSS 가 알약으로 늘인다)
  const MISS_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 21V3.6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>' +
    '<path d="M6.9 4.2h11.2l-2.6 4.3 2.6 4.3H6.9z" fill="currentColor"/><path d="M11.6 6.1v3" stroke="#fff" stroke-width="1.7" stroke-linecap="round"/><circle cx="11.6" cy="10.9" r=".95" fill="#fff"/></svg>';
  function setMiss(b, text) { if (b) b.innerHTML = MISS_ICON + '<b class="cm-t">' + esc(text) + '</b>'; }
  const missText = (b) => { const t0 = b && b.querySelector('.cm-t'); return t0 ? t0.textContent : null; };
  setMiss($('#camMissBtn'), REPORT_LABEL);
  function reportWrongCard() {
    const tg = camState.target, card = $('#camCard');
    // v161: 화면에 그려진 카메라에만. 카드가 방금(1초 안) 다른 카메라로 바뀌었으면 누름을 무시한다(엉뚱한 카메라가 표시되지 않게)
    if (!tg || card._camI !== tg.i || Date.now() - (card._camAt || 0) < 1000) {
      toast('카드가 방금 바뀌었어요. 맞으면 한 번 더 눌러 주세요.', '', 2500);
      return false;
    }
    userReport('wrong');
    // v169: 내가 신고한 지점이 틀렸으면 그 지점을 지운다
    if (isUserSpot(tg.c) && tg.c.who === 'mine') {
      const m = mySpots.find((x) => sameSpot(x, { lat: tg.c[0], lng: tg.c[1], h: tg.c.eb >= 0 ? tg.c.eb : null }));
      camState.passed.set(tg.i, state.fix ? state.fix.t : Date.now());
      camState.target = null;
      if (m) removeMySpot(m);
      renderCam(); renderMySpots();
      toast('신고 접수 완료 · 내가 신고한 지점을 지웠어요', '', 3000);
      return true;
    }
    const h = state.heading === null ? null : Math.round(state.heading);
    const st = camFlagAdd(tg.c, h);
    tg.flag = st;
    if (st === 'hide') {
      camState.passed.set(tg.i, state.fix ? state.fix.t : Date.now());
      camState.target = null;
    }
    renderCam();
    renderCamFlags();
    toast(st === 'hide' ? '신고 접수 완료 · 이 방향에서는 숨길게요' + (isOp() ? ' (설정에서 되돌리기)' : '') : '신고 접수 완료 · 흐리게, 소리 없이 · 잘못 눌렀으면 ↩ 신고 취소', '', 3000);
    return true;
  }
  // v244: '↩ 신고 취소' — 떠 있는 카드의 내 신고 표시(이 방향)를 지우고 원래대로 알린다. 서버에도 취소를 남긴다(분석에서 그 신고를 뺀다)
  function undoWrongCard() {
    const tg = camState.target;
    if (!tg) return false;
    const h = state.heading === null ? null : Math.round(state.heading);
    camFlagUndo(tg.c, h);
    tg.flag = camFlag(tg.c, h);
    camState.passed.delete(tg.i);
    userReport('unwrong');
    renderCam();
    renderCamFlags();
    toast('신고 취소 · 원래대로 알려요', '', 2500);
    return true;
  }
  // 아래 신고 버튼 글자: 오늘 내가 신고해 흐려진 카드가 떠 있으면 '↩ 신고 취소', 아니면 '잘못된 정보 신고' (보냄·보내는 중 표시는 그대로 둔다)
  function camMissLabel() {
    const b = $('#camMissBtn'), tg = camState.target, card = $('#camCard');
    if (!b || b.classList.contains('sent') || b.classList.contains('sending')) return;
    const undo = !!(tg && tg.flag === 'doubt' && !card.hidden && card._camI === tg.i && camFlagToday(tg.c, state.heading === null ? null : Math.round(state.heading)));
    const want = undo ? '↩ 신고 취소' : REPORT_LABEL;
    b.classList.toggle('undo', undo);
    if (missText(b) !== want) { setMiss(b, want); b.setAttribute('aria-label', undo ? '신고 취소' : REPORT_ARIA); }
  }
  function reportMissed(b) {
    // v171: 누르는 순간 차 안에서 원인을 찾아 고친다. 우리 자료에 후보가 없으면 '내가 신고한 단속 지점'으로 저장 (v169)
    let fx = { items: [], text: '', diag: [] };
    try { fx = fixFromMiss(); } catch (e) { const m = addMySpot(); fx.text = m ? '새 단속 지점으로 저장했어요.' : ''; }
    renderMySpots();
    sendFixes(fx.items);
    sendCheck();   // v202: 네이버 확인 요청 (결과는 checkPoll 이 3초 토스트로)
    // v163: 서버가 받았을 때만 파란 '✓ 보냄'. 못 보냈으면 '저장함'(연결되면 보냄)
    Promise.resolve(userReport('missed', { diag: fx.diag, fix: fx.fixed || null })).then((ok) => {
      b.classList.remove('sending');
      // 차 안에서 고친 것(fx.text: '제한속도를 몰라…', '신고로 숨겨 둔 카메라였어요…')은 그대로 붙인다 — 바로 반영된 것을 알 수 있게
      const tail = fx.text ? ' · ' + fx.text : '', ms = fx.text ? 3500 : 3000;
      if (!prefs.share) { b.classList.add('sent'); setMiss(b, '✓ 저장'); toast('신고 접수 완료' + (tail || ' · 이 차에만 표시') + ' (서버로 보내지 않음)', '', ms); }
      else if (ok === false) { b.classList.add('sent', 'saved'); setMiss(b, '저장함'); toast('연결이 안 돼 저장해 두었어요. 연결되면 보낼게요.' + (fx.text ? ' ' + fx.text : ''), '', ms); }
      else { b.classList.add('sent'); setMiss(b, '✓ 보냄'); toast('신고 접수 완료' + tail, '', ms); }
      b._sentT = setTimeout(() => { b.classList.remove('sent', 'saved'); setMiss(b, REPORT_LABEL); }, MISS_SENT_MS);
    });
  }
  // 예전 '틀림' 버튼(숨김, 시험·예전 화면용)
  $('#camWrong').onclick = (ev) => { ev.stopPropagation(); reportWrongCard(); };
  // v147: 누른 것이 버튼에서 바로 보이게 — 2.5초 동안 파란 바탕 '✓ 보냄', 그사이 또 누르면 다시 보내지 않는다
  $('#camMissBtn').onclick = (ev) => {
    ev.stopPropagation();
    const b = $('#camMissBtn'), tg = camState.target, card = $('#camCard');
    if (b.classList.contains('sent') || b.classList.contains('sending')) return;
    clearTimeout(b._sentT);
    if (tg && !card.hidden && card._camI === tg.i && b.classList.contains('undo')) {   // v244: 오늘 내가 신고한 카드 → 신고 취소
      if (undoWrongCard()) { b.classList.remove('undo'); b.classList.add('sent'); setMiss(b, '✓ 취소함'); b._sentT = setTimeout(() => { b.classList.remove('sent'); camMissLabel(); }, MISS_SENT_MS); }
      return;
    }
    if (tg && !card.hidden && card._camI === tg.i) {   // 경고 카드가 떠 있음 → 그 카메라 신고
      if (reportWrongCard()) { b.classList.add('sent'); setMiss(b, '✓ 보냄'); b._sentT = setTimeout(() => { b.classList.remove('sent'); setMiss(b, REPORT_LABEL); camMissLabel(); }, MISS_SENT_MS); }
      return;
    }
    b.classList.add('sending'); setMiss(b, '보내는 중…');
    reportMissed(b);
  };
  // ---------- v202 실시간 신고 확인 (2026-11-24 운전자 '단속경보나 경고없을때 눌렀을때 에뮬레이터가 일을 하지 않는다면 찾아서 적용하고 그 사용자에게
  // 신고 반영 완료를 작게나마 알림 토스트로 가볍게 3초 띄어주고', '네이버에 없을때 확인완료로만 바꿔주면 돼 확인 대기 알려줄 필요없이 신고 접수 완료 로') ----------
  // 경고 없이 누른 신고를 Worker 대기열(/check)에 넣으면 운영자 쪽 에뮬레이터가 네이버 지도로 그 자리를 지나 보고 결과를 올린다.
  // 네이버에 있으면 Worker 가 모든 사용자 신고 지점으로 바로 넣는다(/fixes). 이 기기는 요청 번호만 남겨(tnc.checks, 2일) 1분마다 상태를 묻고
  // '신고 반영 완료 · 60 신호·과속단속 추가' 또는 '확인 완료'를 3초(소리 없이). 보내는 것: 신고 자리(약 2.5초 전)·방향·속도·기기 번호.
  // 지나온 길(궤적)은 운영자 차만 (v172 위치정보 최소 수집). '신고 위치 보내기'를 끄면 보내지 않는다
  const CHECK_KEEP_MS = 2 * 86400000, CHECK_POLL_MS = 60000;
  const checkSt = { at: 0, busy: false, inTest: false };   // inTest: 시험 페이지에서는 시험이 켤 때만 보낸다
  const checksLoad = () => { try { const a = JSON.parse(store.get('checks') || '[]'); return Array.isArray(a) ? a.filter((x) => x && x.id && Date.now() - x.at < CHECK_KEEP_MS) : []; } catch (e) { return []; } };
  const checksSave = (a) => store.set('checks', a.length ? JSON.stringify(a.slice(-10)) : null);
  function reportPoint() {
    let p = trace1.length ? trace1[trace1.length - 1] : null;
    if (!p && state.fix) p = [state.fix.t, state.fix.lat, state.fix.lng, Math.round(state.speedKmh || 0), state.heading];
    if (!p) return null;
    if (p[3] >= 10) { for (let k = trace1.length - 1; k >= 0; k--) { if (p[0] - trace1[k][0] >= 2500) { p = trace1[k]; break; } } }
    return p;
  }
  function sendCheck() {
    if (!prefs.share || sendOff(checkSt.inTest)) return null;
    const p = reportPoint();
    if (!p) return null;
    const id = Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-6);
    const body = { id, dev: devId, lat: Math.round(p[1] * 1e6) / 1e6, lng: Math.round(p[2] * 1e6) / 1e6, h: p[4] == null ? null : Math.round(p[4]), kmh: p[3] || 0, v: APP_VERSION };
    if (isOp()) {   // 운영자 차: 신고 전 약 800m 궤적 (오래된 것부터) — 에뮬레이터가 그만큼 뒤에서 출발한다
      const tr = [];
      let acc = 0;
      for (let k = trace1.length - 1; k >= 0 && acc < 800; k--) {
        const e = trace1[k];
        if (tr.length) acc += haversine({ lat: tr[0][0], lng: tr[0][1] }, { lat: e[1], lng: e[2] });
        tr.unshift([Math.round(e[1] * 1e6) / 1e6, Math.round(e[2] * 1e6) / 1e6]);
      }
      body.trail = tr;
    }
    // Worker 가 받았을 때만 요청 번호를 남긴다 (/check 가 없는 예전 Worker 면 아무것도 남기지 않음)
    try {
      fetch(proxyUrl() + '/check', { method: 'POST', body: JSON.stringify(body), headers: authHeaders({ 'Content-Type': 'application/json' }) })
        .then((r) => (r.ok ? r.json() : null)).then((j) => {
          if (!j || !j.ok) return;
          const a = checksLoad();
          if (!a.some((x) => x.id === id)) a.push({ id, at: Date.now() });
          checksSave(a);
          checkSt.at = Date.now() - CHECK_POLL_MS + 90000;   // 처음 묻는 것은 1분 반 뒤 (확인에 1.5~2분)
        }).catch(() => {});
    } catch (e) { /* 다음에 */ }
    return id;
  }
  const CHECK_KIND_TEXT = { '신호과속': '신호·과속단속', '과속단속': '과속단속', '박스형': '박스형 단속', '이동식': '이동식 단속', '후면단속': '후면단속' };
  async function checkPoll(force) {
    if (checkSt.busy || sendOff(checkSt.inTest)) return;
    const a = checksLoad();
    if (!a.length) return;
    if (!force && Date.now() - checkSt.at < CHECK_POLL_MS) return;
    checkSt.at = Date.now(); checkSt.busy = true;
    try {
      const r = await fetch(proxyUrl() + '/check/status?ids=' + a.map((x) => x.id).join(','), { cache: 'no-store' });
      if (!r.ok) return;
      const j = await r.json();
      const items = (j && j.items) || {};
      let found = null, none = false;
      const left = a.filter((x) => {
        const it = items[x.id];
        if (!it) return true;
        if (it.st === 'found') { found = found || it; return false; }
        if (it.st === 'none') { none = true; return false; }
        if (it.st === 'unchecked') return false;   // 확인하지 못함: 조용히 내린다
        if (it.st === 'unknown') return Date.now() - x.at < 10 * 60000;   // 서버가 아직 모르면 10분은 기다린다
        return true;   // queued · checking
      });
      checksSave(left);
      if (found) {
        loadSharedFixes();   // 모든 사용자 신고 지점으로 들어갔다 — 이 차에 바로
        const c = (found.cams || [])[0];
        toast('신고 반영 완료' + (c ? ' · ' + c.limit + ' ' + (CHECK_KIND_TEXT[c.kind] || '단속') + ' 추가' : ''), '', 3000);
      } else if (none) toast('확인 완료', '', 3000);
    } catch (e) { /* 다음 분에 */ } finally { checkSt.busy = false; }
  }


  // ---------- v203 음성 피드백 (2026-11-24 운전자 '그 나침반 위에 피드백 버튼 띄어서 클릭하면 음성으로 텍스트 형태로 전달 가능하게 해줘
  // 다시 음성을 누르거나 다른 곳을 누르면 취소되고 좀 운전할때 불편하지 않게', '녹음 초록색 느낌처럼 빙글 빙글 도는거? Ai 대화모드처럼') ----------
  // 나침반 위 둥근 버튼 하나. 누르면 듣기 시작 — 초록 고리가 돌고 말소리에 맞춰 살짝 커졌다 작아진다, 작은 '듣는 중…'.
  // 말이 끝나고 1.5초 조용하면 글자로 바꿔 바로 보낸다(확인 창·키보드 없음) → 짧게 돌고 '보냈어요'. 최대 20초.
  // 듣는 중에 버튼을 다시 누르거나 화면의 다른 곳을 누르면 취소. 길안내·단속 음성은 끊지 않는다: 안내 음성이 나오는 동안은 듣기를 멈췄다가 끝나면 잇는다.
  // 글자로 바꾸기는 브라우저 음성 인식(Web Speech API). 없으면 알려 주고, 기능 지원 여부만(위치 없이) 기록한다 → 테슬라에서 되는지 운전자가 써 본 뒤 기록으로 본다.
  // 보내는 것(/event type 'feedback'): 글자·시각·앱 버전·길안내 여부·그 순간 위치·방향·속도·떠 있던 카드 (테스터는 위치 기록에 동의)
  const speechRec = () => window.SpeechRecognition || window.webkitSpeechRecognition || null;   // 누를 때 찾는다 (시험이 가짜를 끼울 수 있게)
  const FB_SILENCE_MS = 1500, FB_MAX_MS = 20000;
  const fb = { on: false, rec: null, text: '', interim: '', t0: 0, lastAt: 0, heard: false, paused: false, tick: null, sendT: null, inTest: false, last: null,
    started: false, steps: [] };
  // v206 (운전자 '눌러도 반응이 없어'): 어디서 멈추는지 보이게 — 단계마다 /event info (위치 없이, 단계 이름·누른 뒤 ms·기능 지원 여부만).
  // 누름 → start() → onstart → onaudiostart → (오류 이름) → onend. 같은 단계는 접속마다 한 번만 (report 가 같은 글은 한 번만 보낸다)
  const FB_ERR_TEXT = {
    'not-allowed': '마이크 권한이 꺼져 있어요', 'service-not-allowed': '이 브라우저는 음성 인식을 막아 두었어요', 'audio-capture': '마이크를 찾지 못했어요',
    network: '음성 인식 서버에 연결하지 못했어요', 'language-not-supported': '한국어 음성 인식을 쓸 수 없어요', 'bad-grammar': '음성 인식을 쓸 수 없어요',
  };
  const FB_START_MS = 4000;   // start() 뒤 이만큼 onstart 가 없으면 음성 인식이 응답하지 않는 것
  function fbStep(name, extra) {
    const ms = fb.t0 ? Date.now() - fb.t0 : 0;
    fb.steps.push(name);
    if (fb.steps.length > 30) fb.steps.shift();
    if (fb.inTest) return;
    report('info', Object.assign({ msg: 'feedback step ' + name, ms, support: fbSupport() }, extra || {}));
  }
  function fbFail(name, text) {
    fbStep('fail ' + name);
    fbCancel(true);
    // v225: 다시 해도 같은 실패(서버·권한·응답 없음)면 그 자리에서 버튼판을 열고(까닭은 판 위 글로 — 아래 알림은 버튼을 덮는다),
    // 이 기기는 다음부터 바로 버튼판
    // v272 (2026-11-26 운전자 '네, 바로 녹음' — 01:37 음성 인식이 0.6초 만에 network 로 끝난 뒤 20초 말하고 '소리' 버튼을 눌러 말이 남지 않았다):
    //   버튼판을 열면서 녹음을 바로 시작한다 (음성 인식이 마이크를 놓을 틈 0.3초 뒤)
    if (FB_HARD.test(name)) { store.set('fbMode', 'panel'); fbPanelOpen(text || '음성 인식을 쓸 수 없어요', fbAutoRec()); return; }
    toast(text || '음성 인식을 쓸 수 없어요', 'warn', 3500);
  }
  const fbSupport = () => ({ sr: !!speechRec(), gum: !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia), mr: typeof window.MediaRecorder === 'function' });
  function fbUi(st) {
    const b = $('#fbBtn');
    if (!b) return;
    b.classList.toggle('listening', st === 'listen');
    b.classList.toggle('sending', st === 'send');
    b.classList.remove('talk');
    b.setAttribute('aria-pressed', st === 'listen' ? 'true' : 'false');
    $('#fbLabel').textContent = st === 'listen' ? '듣는 중…' : st === 'send' ? '보내는 중…' : '';
    $('#fbLabel').hidden = !st;
  }
  function fbNewRec() {
    const R = speechRec(), r = new R();
    r.lang = 'ko-KR'; r.continuous = true; r.interimResults = true; r.maxAlternatives = 1;
    r.onresult = (e) => {
      let fin = '', mid = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const x = e.results[i];
        if (x.isFinal) fin += x[0].transcript; else mid += x[0].transcript;
      }
      if (fin) fb.text = (fb.text + ' ' + fin).trim();
      fb.interim = mid.trim();
      fb.lastAt = Date.now(); fb.heard = true;
      const b = $('#fbBtn');
      if (b) { b.classList.add('talk'); clearTimeout(fb.talkT); fb.talkT = setTimeout(() => b.classList.remove('talk'), 260); }
    };
    r.onspeechstart = () => { fb.lastAt = Date.now(); const b = $('#fbBtn'); if (b) b.classList.add('talk'); };
    r.onstart = () => { if (fb.rec === r) { fb.started = true; fbStep('onstart'); } };
    r.onaudiostart = () => { if (fb.rec === r) fbStep('onaudiostart'); };
    r.onerror = (e) => {
      const name = String((e && e.error) || 'error');
      if (fb.rec !== r || !fb.on) return;
      fbStep('error ' + name);
      // no-speech: 조용해서 스스로 끝남 → tick 이 다시 건다. aborted: 안내 음성 동안 멈추느라 우리가 끊은 것
      if (name === 'no-speech' || name === 'aborted') return;
      fbFail(name, FB_ERR_TEXT[name]);   // 그 밖(권한·네트워크·언어 등)은 다시 걸어도 같다 → 바로 닫고 알린다
    };
    r.onend = () => {
      if (fb.rec !== r) return;
      fbStep('onend');
      if (fb.on && !fb.paused) fb.rec = null;   // 크롬은 조용하면 스스로 끝낸다 → tick 이 다시 걸거나 보낸다
    };
    return r;
  }
  function fbStart() {
    if (fb.on) return;
    fb.t0 = Date.now();
    fbStep('tap');
    if (store.get('fbMode') === 'panel') { fbPanelOpen('', fbAutoRec()); return; }   // v225: 음성 인식이 안 되는 기기 (v272: 바로 녹음 — v282: 운영자 차만)
    if (!speechRec()) {
      fbStep('fail unsupported');
      fbPanelOpen('이 브라우저는 음성 인식을 지원하지 않아요', fbAutoRec());
      return;
    }
    Object.assign(fb, { on: true, text: '', interim: '', t0: Date.now(), lastAt: Date.now(), heard: false, paused: false, started: false });
    fbUi('listen');
    fbListen();
    if (!fb.on) return;   // 시작부터 실패 (알림은 fbFail 이 띄움)
    clearInterval(fb.tick);
    fb.tick = setInterval(fbTick, 200);
  }
  function fbListen() {
    if (!fb.on || fb.rec) return;
    try {
      fb.rec = fbNewRec();
      fb.rec.start();
      if (!fb.started) fbStep('start');
    } catch (e) {
      fb.rec = null;
      fbFail('start ' + String((e && e.name) || 'error').slice(0, 30), '음성 인식을 시작하지 못했어요');
    }
  }
  // 안내 음성이 나오는 동안은 멈추고(안내를 끊지 않고, 안내 소리를 받아 적지 않게), 끝나면 잇는다. 1.5초 조용하면 보낸다
  function fbTick() {
    if (!fb.on) return;
    const now = Date.now();
    const talking = hasTTS && speechSynthesis.speaking;
    if (talking && !fb.paused) { fb.paused = true; try { if (fb.rec) fb.rec.abort(); } catch (e) { /* 없음 */ } fb.rec = null; }
    if (fb.paused) {
      if (talking) { fb.lastAt = now; return; }
      fb.paused = false; fb.lastAt = now;
    }
    const said = (fb.text + ' ' + fb.interim).trim();
    if (!fb.started && now - fb.t0 >= FB_START_MS) { fbFail('nostart', '음성 인식이 응답하지 않아요'); return; }
    if (now - fb.t0 >= FB_MAX_MS) { if (said) fbSend(); else fbCancel(false, '말씀이 없어 닫았어요'); return; }
    if (said && now - fb.lastAt >= FB_SILENCE_MS) { fbSend(); return; }
    if (!said && fb.heard === false && now - fb.t0 >= 8000) { fbStep('nospeech'); fbCancel(false, '말씀이 없어 닫았어요'); return; }
    if (!fb.rec) fbListen();   // 스스로 끝났으면 다시
  }
  function fbStop() {
    fb.on = false; fb.paused = false;
    clearInterval(fb.tick); fb.tick = null;
    try { if (fb.rec) fb.rec.abort(); } catch (e) { /* 없음 */ }
    fb.rec = null;
  }
  function fbCancel(quiet, why) {
    if (!fb.on) return;
    fbStop();
    fbUi('');
    if (!quiet) toast(why || '취소했어요', '', 1500);
  }
  function fbPayload(text) {
    const f = state.fix, tg = camState.target, g = nav.active ? nav.next : null;
    return {
      msg: 'feedback', text: String(text).slice(0, 500), at: Date.now(), navOn: !!nav.active, ms: Date.now() - fb.t0,
      lat: f ? Math.round(f.lat * 1e5) / 1e5 : null, lng: f ? Math.round(f.lng * 1e5) / 1e5 : null,
      heading: state.heading === null ? null : Math.round(state.heading), kmh: Math.round(state.speedKmh || 0),
      cards: {
        cam: tg ? { i: tg.i, label: camLabel(tg.c), limit: tg.c[2], d: Math.round(tg.d || 0), after: !!tg.after } : null,
        turn: g ? { t: g.t, s: String(g.s || '').slice(0, 80), d: nav.dg == null ? null : Math.round(nav.dg) } : null,
        junc: !$('#juncCard').hidden, sec: !!camState.section, toll: !$('#tollCard').hidden,
      },
      support: fbSupport(),
    };
  }
  function fbSend() {
    const text = (fb.text + ' ' + fb.interim).trim();
    fbStep('send');
    fbStop();
    if (!text) { fbUi(''); return; }
    fbUi('send');
    const body = fbPayload(text);
    fb.last = body;
    Promise.resolve(fb.inTest ? true : reportSure('feedback', body)).then(() => {
      clearTimeout(fb.sendT);
      fb.sendT = setTimeout(() => { fbUi(''); toast('보냈어요', '', 2000); }, 600);   // 짧게 돈 뒤
    });
  }
  // ---------- v225 의견 버튼판 (2026-11-24 21:05 운전자, 테슬라 길안내 중 '의견을 보내고 싶은데도 못 보내네' — '음성 인식 서버에 연결하지 못했어요') ----------
  // 테슬라 브라우저(크롬 148, X11)의 음성 인식은 마이크를 연 뒤 'network'(글자로 바꾸는 서버에 닿지 못함)나 'not-allowed' 로 끝난다
  // (v206 단계 기록 11-24 20:19 onaudiostart → error network, 21:06 → error not-allowed). 그래서 그런 실패면 그 자리에서 큰 그림 버튼판을 열고,
  // 그 기기는 다음부터 '의견'을 누르면 바로 버튼판(fbMode 'panel').
  // 버튼 하나 = 보내기 한 번 (카메라·길안내·화면·소리 이상, 좋아요). 보내는 카드·위치는 버튼을 누른 때가 아니라 '의견'을 누른 때의 것.
  // 자리: 주행 기록 카드 오른쪽 한 줄 — 위의 단속 카드·'의견' 버튼·가운데 내 차를 가리지 않는다 (804×638)
  // 녹음(마이크·MediaRecorder 가 있을 때): 누르면 녹음, 다시 누르거나 말이 끝나고 2.5초 조용하면 끝(최대 20초) → 이 기기에 넣어 두고(최대 4개)
  // 서버(/fb, 아직 없으면 운영자 차는 /log)가 받을 때까지 1분마다·연결이 돌아오면 다시 보낸다. 의견은 모두 보낼 함을 거쳐 연결이 없어도 사라지지 않는다.
  // 판 밖을 누르거나 '의견'을 다시 누르면 닫는다(녹음 중이면 버린다).
  const FB_HARD = /^(network|not-allowed|service-not-allowed|audio-capture|language-not-supported|nostart|start\b)/;
  // v282 (운전자 '사람들이 음성으로 하면 사생활 침해당했다 생각할 수 있으니 텍스트로 남길 수 있는? 알 만하게'): 버튼판을 열 때 바로 녹음(v272)은
  //   운영자 차(운전자 본인)만. 다른 사람은 '녹음'을 누를 때만 녹음하고, 판에 그 사실과 보관 기간(서버 /fb 30일)을 적고, '글로' 칸으로 글만 남길 수도 있다
  const fbAutoRec = () => isOp();
  const FB_NOTE = "녹음은 '녹음'을 누를 때만 해요 · 확인에만 쓰고 30일 뒤 지워요";
  // v291: 받아쓰기가 켜지면 '텍스트로 보내기'도 녹음한다 (말한 것을 글로 채우고 녹음도 함께 감) — 판 밑 글도 그렇게
  const FB_NOTE_STT = "녹음은 '녹음'·'텍스트로 보내기'를 누를 때만 해요 · 확인에만 쓰고 30일 뒤 지워요";
  function fbNoteSet() { const n = $('#fbPanel .fbp-note'); if (n) n.textContent = STT.ok ? FB_NOTE_STT : FB_NOTE; }
  const FB_ICON = {
    rec: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="2.8" width="6" height="11.4" rx="3" fill="currentColor"/><path d="M5.6 11a6.4 6.4 0 0 0 12.8 0M12 17.4V21M8.6 21h6.8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    cam: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l1.6-2.4h6.8L17 8h3a1.5 1.5 0 0 1 1.5 1.5v8A1.5 1.5 0 0 1 20 19H4a1.5 1.5 0 0 1-1.5-1.5v-8A1.5 1.5 0 0 1 4 8z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><circle cx="12" cy="13.3" r="3.3" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
    route: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 21v-7.5a4 4 0 0 1 4-4h7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><path d="M14.5 5.5l4 4-4 4" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    screen: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4.5" width="18" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M9 20.5h6M12 16.5v4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    sound: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    good: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7.5 10.5V20h-3v-9.5zM7.5 10.5L11 3.8a1.9 1.9 0 0 1 3.4 1.4L13.6 9h5a2 2 0 0 1 2 2.4l-1.4 6.8a2.2 2.2 0 0 1-2.2 1.8H7.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
    text: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="6" width="19" height="12" rx="2.2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M6 10h1.5M9.5 10H11M13 10h1.5M16.5 10H18M8 14h8" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',   // v282 글로
  };
  const FB_PRESETS = [['cam', '카메라 이상', '카메라'], ['route', '길안내 이상', '길안내'], ['screen', '화면 이상', '화면'], ['sound', '소리 이상', '소리'], ['good', '좋아요', '좋아요']];   // [열쇠, 보내는 글, 버튼 글]
  const FB_REC_MAX_MS = 20000, FB_REC_QUIET_MS = 2500, FB_AUDIO_MAX = 4, FB_AUTO_SILENT_MS = 8000;
  const fbP = { open: false, snap: null, rec: null };
  const fbA = {
    busy: false, mem: null,   // mem: 저장소가 막힌 기기에서도 이 세션 동안은 잃지 않게
    load() { if (this.mem) return this.mem.slice(); try { return JSON.parse(store.get('fbAudio') || '[]'); } catch (e) { return []; } },
    save(a) {
      let q = a.slice(-FB_AUDIO_MAX);
      for (;;) {
        const v = q.length ? JSON.stringify(q) : null;
        store.set('fbAudio', v);
        if (store.get('fbAudio') === v) { this.mem = null; return; }
        if (q.length <= 1) { this.mem = q; return; }
        q = q.slice(1);   // 저장소가 꽉 차면 가장 오래된 녹음부터
      }
    },
    // 녹음 하나 올리기 → 서버가 준 번호 (못 올리면 null). 시험은 가짜를 끼운다
    async post(item) {
      const body = JSON.stringify({ qid: item.qid, mime: item.mime, sec: item.sec, v: item.v, sid: item.sid, b64: item.b64, x: item.x });
      const send = (path) => fetch(proxyUrl() + path, { method: 'POST', body, headers: authHeaders({ 'Content-Type': 'application/json' }) });
      let r = await send('/fb'), via = 'fb';
      if ((r.status === 404 || r.status === 405) && isOp()) { r = await send('/log'); via = 'log'; }   // Worker 가 아직 /fb 를 모르면 운영자 차는 진단 기록 칸으로
      if (!r.ok) return null;
      const j = await r.json().catch(() => ({}));
      return j.id || j.dropped ? { id: String(j.id || ''), via } : null;
    },
  };
  function fbPanelRender() {
    const el = $('#fbPanel');
    if (!el || el.dataset.built) return;
    el.dataset.built = '1';
    const btn = (k, label, cls) => '<button type="button" class="fbp-btn' + (cls ? ' ' + cls : '') + '" data-k="' + k + '">' + FB_ICON[k] + '<span>' + label + '</span></button>';
    el.innerHTML = '<div class="fbp-cap">누르면 바로 보내요</div><div class="fbp-row">' + btn('rec', '녹음', 'rec') + btn('text', '텍스트로 보내기', 'text') + FB_PRESETS.map(([k, , b]) => btn(k, b)).join('') + '</div>' +
      '<div class="fbp-note">' + esc(FB_NOTE) + '</div>';
    el.addEventListener('click', (ev) => {
      const b = ev.target.closest && ev.target.closest('.fbp-btn');
      ev.stopPropagation();
      if (!b) return;
      if (b.dataset.k === 'rec') fbRecToggle(); else if (b.dataset.k === 'text') fbTextOpen(); else fbPreset(b.dataset.k);
    });
  }
  const fbRecOk = () => !fb.micDenied && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia) && typeof window.MediaRecorder === 'function';
  // 판 위 작은 글: 까닭이 있으면 '까닭 · 버튼으로 보내 주세요', 없으면 '누르면 바로 보내요'
  function fbCap(why) {
    const c = $('#fbPanel .fbp-cap');
    if (c) c.textContent = why ? why + ' · 버튼으로 보내 주세요' : '누르면 바로 보내요';
  }
  function fbPanelOpen(why, autoRec) {
    fbPanelRender();
    fbNoteSet(); sttAvailable().then(fbNoteSet, () => {});
    const el = $('#fbPanel');
    if (!el) return;
    fbCap(why);
    fbP.why = why || '';
    clearTimeout(toastTimer); $('#toast').hidden = true;   // 아래 가운데 알림이 버튼 줄을 덮지 않게
    fbP.snap = fbPayload('');   // '의견'을 누른 순간의 카드·위치
    fbP.open = true;
    const rb = el.querySelector('.fbp-btn.rec');
    if (rb) { rb.hidden = !fbRecOk(); rb.classList.remove('on'); rb.querySelector('span').textContent = '녹음'; }
    el.hidden = false;
    $('#fbBtn').classList.add('open');
    $('#app').classList.add('fb-open');   // 버튼판이 열린 동안은 지도 위 아래쪽 카드(고른 곳·경로 카드·알림)보다 위
    fbStep('panel');
    // v272: 바로 녹음 (마이크·녹음기가 있을 때). 음성 인식이 방금 실패했으면 마이크를 놓을 틈을 준다
    if (autoRec && fbRecOk()) {
      clearTimeout(fbP.autoT);
      fbP.autoT = setTimeout(() => { if (fbP.open && !fbP.rec && !fbP.starting) fbRecToggle(true); }, why ? 300 : 0);
    }
  }
  function fbPanelClose() {
    clearTimeout(fbP.autoT);
    if (fbP.rec) fbRecStop(false);
    fbP.open = false;
    const el = $('#fbPanel');
    if (el) el.hidden = true;
    $('#fbBtn').classList.remove('open');
    $('#app').classList.remove('fb-open');
  }
  // 보낸 뒤: 초록 고리가 짧게 돌고 '보냈어요', 연결이 없어 함에 남으면 '저장했어요 · 연결되면 보내요'
  function fbSent(p) {
    fbUi('send');
    Promise.resolve(p).then((r) => {
      clearTimeout(fb.sendT);
      fb.sendT = setTimeout(() => { fbUi(''); toast(r === false ? '저장했어요 · 연결되면 보내요' : '보냈어요', '', 2200); }, 600);
    });
  }
  function fbPreset(k) {
    const pr = FB_PRESETS.find((x) => x[0] === k);
    if (!pr) return;
    const body = Object.assign({}, fbP.snap || fbPayload(''), { text: '[' + pr[1] + ']', preset: k, how: 'button', ms: Date.now() - fb.t0 });
    // v272: 바로 녹음 중에 그림 버튼을 누르면 말소리가 들렸을 때만 그 녹음도 보낸다 (말한 것이 사라지지 않게, 빈 녹음은 보내지 않는다)
    if (fbP.rec) fbRecStop(!!fbP.rec.heard);
    fb.last = body;
    fbStep('preset ' + k);
    fbPanelClose();
    fbSent(fb.inTest ? true : reportSure('feedback', body));
  }
  // v282 글로 의견: 판을 닫고(녹음 중이면 버린다) 글 칸을 연다. 보내는 카드·위치는 '의견'을 누른 때의 것
  // v291 (운전자 '그냥 텍스트로 보내기 < 뭐 이런 단어면 좋겠어 / 그리고 음성으로 텍스트 채우는 느낌으로'): '텍스트로 보내기'를 누르면 글 칸이 열리고,
  //   받아쓰기가 되면(Worker /health stt — Workers AI 바인딩을 붙였을 때) 바로 녹음해 말한 것이 글 칸에 채워진다(4초마다, 말이 끝나면 한 번 더).
  //   고칠 수 있고(서 있을 때 자판), '보내기'를 눌러야 보낸다 — 글 의견(how 'stt') + 녹음은 지금처럼 함께(/fb, 같은 qid). '다시'는 지우고 다시 녹음,
  //   '취소'는 아무것도 안 보낸다. 받아쓰기가 안 되면(꺼짐·통신·서버 실패) 녹음 의견으로 보낸다. 받아쓰기가 없는 Worker 면 예전처럼 글 칸만
  const STT = { ok: null, at: 0 };
  const STT_EVERY_MS = 4000, STT_MAX_CALLS = 6;
  async function sttAvailable() {
    if (STT.ok !== null && Date.now() - STT.at < 10 * 60000) return STT.ok;
    let fail = false;
    try { const j = await api('/health', {}, null, 4000); STT.ok = !!(j && j.stt); } catch (e) { STT.ok = false; fail = true; }
    STT.at = Date.now() - (fail ? 9 * 60000 : 0);   // 통신 실패면 1분 뒤 다시 묻는다
    return STT.ok;
  }
  const dict = { rec: null, blob: null, sec: 0, said: '', failed: false, calls: 0, busy: false, gen: 0 };
  function fbTextUi() {
    const st = $('#fbTextStt'), redo = $('#fbTextRedo'), note = $('#fbTextSheet .fbt-note');
    const on = !!(dict.rec || dict.blob || dict.failed);
    if (redo) redo.hidden = !on;
    if (note) note.hidden = on;
    if (!st) return;
    st.hidden = !on;
    st.classList.toggle('live', !!dict.rec);
    st.textContent = dict.rec ? '듣는 중… 말하면 글로 채워져요 · 다 말했으면 잠깐 쉬세요' : dict.failed ? '글로 바꾸지 못했어요 · 보내기를 누르면 녹음으로 보내요'
      : dict.busy ? '글로 바꾸는 중…' : dict.blob ? '고칠 곳이 있으면 고치고 보내기를 누르세요 · 녹음도 함께 가요' : '';
  }
  async function fbTextOpen() {
    const snap = fbP.snap || fbPayload('');
    fbStep('text open');
    fbPanelClose();
    fbP.textSnap = snap;
    const sh = $('#fbTextSheet'), ta = $('#fbText');
    if (!sh || !ta) return;
    ta.value = ''; ta.dataset.user = '';
    Object.assign(dict, { rec: null, blob: null, sec: 0, said: '', failed: false, calls: 0, busy: false, gen: dict.gen + 1 });
    sh.hidden = false;
    fbTextUi();
    if (fbRecOk() && await sttAvailable() && !sh.hidden) dictStart();
    else setTimeout(() => { try { ta.focus(); } catch (e) { /* 없음 */ } }, 50);
  }
  function fbTextClose() { dictStop(false); const sh = $('#fbTextSheet'); if (sh) sh.hidden = true; fbP.textSnap = null; }
  async function dictStart() {
    const gen = ++dict.gen;
    Object.assign(dict, { blob: null, sec: 0, said: '', failed: false, calls: 0, busy: false });
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); } catch (e) {
      if (/NotAllowed|Security/.test(String(e && e.name))) fb.micDenied = true;
      fbStep('stt mic ' + String((e && e.name) || 'error').slice(0, 20));
      fbTextUi();
      return;
    }
    if (gen !== dict.gen || $('#fbTextSheet').hidden) { stream.getTracks().forEach((t) => t.stop()); return; }
    const types = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
    const mime = types.find((m) => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m)) || '';
    let mr;
    try { mr = new MediaRecorder(stream, Object.assign({ audioBitsPerSecond: 24000 }, mime ? { mimeType: mime } : {})); } catch (e) { stream.getTracks().forEach((t) => t.stop()); dict.failed = true; fbTextUi(); return; }
    const rec = { mr, stream, chunks: [], t0: Date.now(), heard: false, loudAt: Date.now(), ac: null, an: null, tick: null, gen, keep: true, lastStt: Date.now() };
    rec.done = new Promise((res) => { rec.resolve = res; });
    dict.rec = rec;
    mr.ondataavailable = (e) => { if (e.data && e.data.size) rec.chunks.push(e.data); };
    mr.onstop = () => {
      clearInterval(rec.tick);
      stream.getTracks().forEach((t) => t.stop());
      try { if (rec.ac) rec.ac.close(); } catch (e) { /* 이미 닫힘 */ }
      if (dict.rec === rec) dict.rec = null;
      if (!rec.keep || gen !== dict.gen || !rec.chunks.length) { fbTextUi(); rec.resolve(); return; }
      dict.blob = new Blob(rec.chunks, { type: mr.mimeType || mime || 'audio/webm' });
      dict.sec = Math.round((Date.now() - rec.t0) / 100) / 10;
      fbTextUi();
      rec.resolve();
      if (!rec.sending) dictTranscribe(dict.blob, gen, true);   // 보내기를 눌러 멈춘 것이면 칸에 보이는 글 그대로 보낸다
    };
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      rec.ac = new AC(); rec.an = rec.ac.createAnalyser(); rec.an.fftSize = 1024;
      rec.ac.createMediaStreamSource(stream).connect(rec.an);
      if (rec.ac.state === 'suspended') rec.ac.resume().catch(() => {});
    } catch (e) { rec.an = null; }
    const buf = new Float32Array(1024);
    rec.tick = setInterval(() => {
      const now = Date.now();
      if (!rec.an || !rec.ac || rec.ac.state !== 'running') {
        // 소리 크기를 못 재면(오디오가 잠김) 말하는 중으로 보고 4초마다 글로 바꾼다 — 멈춤은 20초 또는 '보내기'
        if (now - rec.t0 >= 1000) { rec.heard = true; rec.loudAt = now; }
      } else {
        rec.an.getFloatTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
        if (Math.sqrt(sum / buf.length) > 0.02) { rec.heard = true; rec.loudAt = now; }
      }
      // 말하는 동안 4초마다 지금까지 녹음을 글로 (말한 것이 칸에 차오르게)
      if (rec.heard && now - rec.lastStt >= STT_EVERY_MS && rec.chunks.length && !dict.busy) {
        rec.lastStt = now;
        dictTranscribe(new Blob(rec.chunks, { type: mr.mimeType || mime || 'audio/webm' }), gen, false);
      }
      if (now - rec.t0 >= FB_REC_MAX_MS || (rec.heard && now - rec.loudAt >= FB_REC_QUIET_MS) || (!rec.heard && now - rec.t0 >= FB_AUTO_SILENT_MS)) dictStop(rec.heard);
    }, 200);
    try { mr.start(1000); } catch (e) { dict.rec = null; clearInterval(rec.tick); stream.getTracks().forEach((t) => t.stop()); dict.failed = true; fbTextUi(); return; }
    fbStep('stt rec');
    fbTextUi();
  }
  function dictStop(keep, sending) {
    const rec = dict.rec;
    if (!rec) return Promise.resolve();
    rec.keep = !!keep; rec.sending = !!sending;
    dict.rec = null;
    clearInterval(rec.tick);
    try { if (rec.mr.state !== 'inactive') rec.mr.stop(); else rec.mr.onstop(); } catch (e) { rec.stream.getTracks().forEach((t) => t.stop()); rec.resolve(); }
    fbTextUi();
    return Promise.race([rec.done, new Promise((res) => setTimeout(res, 1500))]);
  }
  // 녹음(webm/opus) → 16kHz 한 줄 WAV (Whisper 가 확실히 받는 꼴, 20초에 약 640KB)
  async function toWav16k(blob) {
    const AC = window.AudioContext || window.webkitAudioContext;
    const ac = new AC();
    let audio;
    try { audio = await ac.decodeAudioData(await blob.arrayBuffer()); } finally { try { ac.close(); } catch (e) { /* 닫힘 */ } }
    const rate = 16000, n = Math.max(1, Math.ceil(audio.duration * rate));
    const off = new OfflineAudioContext(1, n, rate);
    const src = off.createBufferSource(); src.buffer = audio; src.connect(off.destination); src.start();
    const pcm = (await off.startRendering()).getChannelData(0);
    const dv = new DataView(new ArrayBuffer(44 + pcm.length * 2));
    const str = (o, t) => { for (let i = 0; i < t.length; i++) dv.setUint8(o + i, t.charCodeAt(i)); };
    str(0, 'RIFF'); dv.setUint32(4, 36 + pcm.length * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
    dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true); dv.setUint32(24, rate, true); dv.setUint32(28, rate * 2, true);
    dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); str(36, 'data'); dv.setUint32(40, pcm.length * 2, true);
    for (let i = 0; i < pcm.length; i++) { const x = Math.max(-1, Math.min(1, pcm[i])); dv.setInt16(44 + i * 2, x < 0 ? x * 0x8000 : x * 0x7fff, true); }
    return new Blob([dv], { type: 'audio/wav' });
  }
  async function dictTranscribe(blob, gen, final) {
    if (dict.calls >= STT_MAX_CALLS && !final) return;
    if (!navigator.onLine) { if (final) { dict.failed = true; fbTextUi(); } return; }
    dict.calls++; dict.busy = true; fbTextUi();
    let text = null;
    try {
      const wav = await toWav16k(blob);
      const b64 = await fbB64(wav);
      const j = await api('/stt', {}, { b64, mime: 'audio/wav', sec: dict.sec || null, x: IS_TEST_PAGE ? 1 : undefined }, 9000);
      text = String((j && j.text) || '').trim();
    } catch (e) { fbStep('stt fail ' + String((e && (e.status || e.message)) || '').slice(0, 30)); text = null; }
    if (gen !== dict.gen) return;
    dict.busy = false;
    const ta = $('#fbText');
    if (text) {
      dict.said = text;
      if (ta && ta.dataset.user !== '1') ta.value = text.slice(0, 500);
    } else if (final && !dict.said) dict.failed = true;
    fbTextUi();
  }
  async function fbTextSend() {
    if (dict.rec) await dictStop(true, true);   // 아직 듣는 중이면 거기까지 녹음 (칸에 보이는 글 그대로 보낸다)
    const ta = $('#fbText'), text = ta ? String(ta.value || '').trim() : '';
    const audioBlob = dict.blob;
    if (!text && !audioBlob) { toast('글을 써 주세요', '', 1800); return false; }
    const base = fbP.textSnap || fbPayload('');
    fbStep('text send');
    if (audioBlob) {
      // 받아쓰기 글(또는 고친 글) + 녹음 — 녹음은 지금 녹음 의견처럼 같은 qid 로 따로 올린다. 글이 없으면(받아쓰기 실패) 녹음 의견 그대로
      const qid = tele.sid + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
      const sec = dict.sec;
      const body = Object.assign({}, base, text ? { text: text.slice(0, 500), how: 'stt', said: dict.said ? dict.said.slice(0, 500) : '' } : { text: '(녹음 ' + sec + '초)', how: 'audio' },
        { sec, mime: audioBlob.type, qid, audio: qid, ms: Date.now() - fb.t0 });
      fb.last = body;
      $('#fbTextSheet').hidden = true; fbP.textSnap = null;
      fbUi('send');
      const sent = fbB64(audioBlob).then((b64) => {
        if (b64) {
          const item = { qid, at: Date.now(), v: APP_VERSION, sid: tele.sid, mime: audioBlob.type || 'audio/webm', sec, b64 };
          if (IS_TEST_PAGE) item.x = 1;
          const q = fbA.load(); q.push(item); fbA.save(q);
        }
        const ev = fb.inTest ? true : reportSure('feedback', body);
        return Promise.all([ev, fbAudioFlush()]).then(([e]) => (e === false || fbA.load().some((x) => x.qid === qid) ? false : true));
      });
      dict.blob = null;
      fbSent(sent);
      return true;
    }
    const body = Object.assign({}, base, { text: text.slice(0, 500), how: 'text', ms: Date.now() - fb.t0 });
    fb.last = body;
    fbTextClose();
    fbSent(fb.inTest ? true : reportSure('feedback', body));
    return true;
  }
  if ($('#fbTextSend')) {
    $('#fbTextSend').addEventListener('click', (ev) => { ev.stopPropagation(); fbTextSend(); });
    $('#fbTextCancel').addEventListener('click', (ev) => { ev.stopPropagation(); fbTextClose(); });
    $('#fbTextSheet').addEventListener('click', (ev) => { if (ev.target === $('#fbTextSheet')) fbTextClose(); });
    $('#fbText').addEventListener('input', () => { $('#fbText').dataset.user = '1'; });
    if ($('#fbTextRedo')) $('#fbTextRedo').addEventListener('click', (ev) => { ev.stopPropagation(); dictStop(false); const ta = $('#fbText'); ta.value = ''; ta.dataset.user = ''; dictStart(); });
  }
  async function fbRecToggle(auto) {
    if (fbP.rec) { fbRecStop(true); return; }   // 다시 누르면 끝내고 보낸다
    if (fbP.starting) return;
    auto = auto === true;
    fbStep(auto ? 'rec auto' : 'rec tap');
    fbP.starting = true;
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (e) {
      const n = String((e && e.name) || 'error').slice(0, 30);
      fbStep('rec fail ' + n);
      if (n === 'NotAllowedError' || n === 'SecurityError') fb.micDenied = true;
      const rb = $('#fbPanel .fbp-btn.rec');
      if (rb && fb.micDenied) rb.hidden = true;
      fbCap(fb.micDenied ? '마이크 권한이 꺼져 있어요' : '마이크를 쓸 수 없어요');
      return;
    } finally { fbP.starting = false; }
    if (!fbP.open) { stream.getTracks().forEach((t) => t.stop()); return; }   // 그새 닫았다
    const types = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
    const mime = types.find((m) => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m)) || '';
    let mr;
    try { mr = new MediaRecorder(stream, Object.assign({ audioBitsPerSecond: 24000 }, mime ? { mimeType: mime } : {})); } catch (e) {
      stream.getTracks().forEach((t) => t.stop());
      fbStep('rec fail recorder');
      fbCap('녹음을 시작하지 못했어요');
      return;
    }
    const rec = { mr, stream, chunks: [], t0: Date.now(), heard: false, loudAt: Date.now(), send: false, ac: null, an: null, tick: null, auto };
    fbP.rec = rec;
    mr.ondataavailable = (e) => { if (e.data && e.data.size) rec.chunks.push(e.data); };
    mr.onstop = () => {
      clearInterval(rec.tick);
      stream.getTracks().forEach((t) => t.stop());
      try { if (rec.ac) rec.ac.close(); } catch (e) { /* 이미 닫힘 */ }
      if (fbP.rec === rec) fbP.rec = null;
      const sec = Math.round((Date.now() - rec.t0) / 100) / 10;
      if (rec.send && rec.chunks.length) fbRecDone(new Blob(rec.chunks, { type: mr.mimeType || mime || 'audio/webm' }), sec);
    };
    // 말소리 크기: 말이 끝나고 조용하면 스스로 끝낸다 (재지 못하면 다시 누름·20초로만)
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      rec.ac = new AC();
      rec.an = rec.ac.createAnalyser(); rec.an.fftSize = 1024;
      rec.ac.createMediaStreamSource(stream).connect(rec.an);
    } catch (e) { rec.an = null; }
    const buf = new Float32Array(1024);
    rec.tick = setInterval(() => {
      const now = Date.now();
      if (rec.an) {
        rec.an.getFloatTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
        if (Math.sqrt(sum / buf.length) > 0.02) { rec.heard = true; rec.loudAt = now; }
      }
      const rs = $('#fbPanel .fbp-btn.rec span');
      if (rs) rs.textContent = '보내기 ' + Math.max(0, Math.ceil((FB_REC_MAX_MS - (now - rec.t0)) / 1000));
      // v272: 바로 녹음인데 8초 동안 말소리가 없으면 보내지 않고 멈춘다 (버튼판은 그대로 — 그림 버튼으로 보낼 수 있다)
      if (rec.auto && rec.an && !rec.heard && now - rec.t0 >= FB_AUTO_SILENT_MS) {
        fbRecStop(false);
        const rb2 = $('#fbPanel .fbp-btn.rec');
        if (rb2) { rb2.classList.remove('on'); rb2.querySelector('span').textContent = '녹음'; }
        fbCap('말소리가 없어 녹음을 멈췄어요');
        fbStep('rec auto quiet');
        return;
      }
      if (now - rec.t0 >= FB_REC_MAX_MS || (rec.heard && now - rec.loudAt >= FB_REC_QUIET_MS)) fbRecStop(true);
    }, 200);
    try { mr.start(1000); } catch (e) {
      fbP.rec = null; clearInterval(rec.tick); stream.getTracks().forEach((t) => t.stop());
      fbStep('rec fail start');
      fbCap('녹음을 시작하지 못했어요');
      return;
    }
    const rb = $('#fbPanel .fbp-btn.rec');
    if (rb) { rb.classList.add('on'); rb.querySelector('span').textContent = '보내기 ' + Math.round(FB_REC_MAX_MS / 1000); }
    if (auto) { const c = $('#fbPanel .fbp-cap'); if (c) c.textContent = (fbP.why ? fbP.why + ' · ' : '') + '말하면 녹음돼요'; }
    fbStep('rec start');
  }
  function fbRecStop(send) {
    const rec = fbP.rec;
    if (!rec) return;
    rec.send = !!send;
    fbP.rec = null;
    clearInterval(rec.tick);
    try { if (rec.mr.state !== 'inactive') rec.mr.stop(); else rec.mr.onstop(); } catch (e) { rec.stream.getTracks().forEach((t) => t.stop()); }
    if (send) fbPanelClose();
  }
  function fbB64(blob) {
    return new Promise((res) => {
      const fr = new FileReader();
      fr.onload = () => res(String(fr.result || '').replace(/^data:[^,]*,/, ''));
      fr.onerror = () => res('');
      fr.readAsDataURL(blob);
    });
  }
  async function fbRecDone(blob, sec) {
    fbStep('rec done');
    fbUi('send');
    const b64 = await fbB64(blob);
    if (!b64) { fbUi(''); toast('녹음을 저장하지 못했어요 · 버튼으로 보내 주세요', 'warn', 3500); return; }
    const qid = tele.sid + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    // 의견(언제·어디·카드, qid)은 바로 보낼 함으로 — 녹음이 아직 못 올라가도 운영자가 의견이 있다는 것을 안다. 녹음은 같은 qid 로 따로 올린다
    // v278: 녹음 번호(audio)도 의견에 — 서버는 녹음을 이 qid 로 둔다(/fb?id=qid)
    const payload = Object.assign({}, fbP.snap || fbPayload(''), { text: '(녹음 ' + sec + '초)', how: 'audio', sec, mime: blob.type, qid, audio: qid, ms: Date.now() - fb.t0 });
    const item = { qid, at: Date.now(), v: APP_VERSION, sid: tele.sid, mime: blob.type || 'audio/webm', sec, b64 };
    if (IS_TEST_PAGE) item.x = 1;
    const q = fbA.load();
    q.push(item);
    fbA.save(q);
    fb.last = payload;
    const sent = fb.inTest ? true : reportSure('feedback', payload);
    fbSent(Promise.all([sent, fbAudioFlush()]).then(([ev]) => (ev === false || fbA.load().some((x) => x.qid === qid) ? false : true)));
  }
  // 녹음 함 보내기: 녹음을 올리고(번호를 받고) → '녹음 올림'(qid·번호)을 보낼 함에 → 함에서 뺀다
  async function fbAudioFlush() {
    if (fbA.busy || sendOff(fb.inTest)) return null;
    if (!fbA.load().length) return null;
    fbA.busy = true;
    let last = null;
    try {
      for (const item of fbA.load()) {
        let got = null;
        try { got = await fbA.post(item); } catch (e) { got = null; }
        if (!got) { last = false; break; }
        const body = { msg: 'feedback audio', qid: item.qid, audio: got.id, audioVia: got.via, sec: item.sec, mime: item.mime };
        if (fb.inTest) fb.lastAudio = body; else reportSure('feedback', body);
        fbA.save(fbA.load().filter((x) => x.qid !== item.qid));
        last = true;
      }
    } finally { fbA.busy = false; }
    return last;
  }
  window.addEventListener('online', () => { fbAudioFlush(); });
  $('#fbBtn').addEventListener('click', (ev) => { ev.stopPropagation(); if (fb.on) fbCancel(); else if (fbP.open) fbPanelClose(); else fbStart(); });
  // 듣는 중에 화면의 다른 곳을 누르면 취소 (그 누름은 원래 하던 일도 그대로 한다). v225: 버튼판도 판 밖을 누르면 닫는다
  document.addEventListener('pointerdown', (ev) => {
    const at = (sel) => !!(ev.target && ev.target.closest && ev.target.closest(sel));
    if (fb.on && !at('#fbBtn')) fbCancel();
    if (fbP.open && !at('#fbBtn') && !at('#fbPanel')) fbPanelClose();
  }, true);

  function applyTesla() {
    $('#app').classList.add('tesla');   // 테슬라 모드만 쓴다 (2026-11-14)
    queueLayout(); // 지도 칸 너비가 바뀌므로 다시 배치
    placeAlerts();
  }
  // ---------- 야간 지도: 자동(해가 지면 어둡게) / 항상 밤 / 항상 낮 ----------
  // 해의 높이(고도)를 지금 위치와 시각으로 계산한다 (NOAA 간이식, 오차 1분 안팎). 해가 지평선 아래 2° 보다 내려가면 밤
  function sunElevation(date, lat, lng) {
    const rad = Math.PI / 180;
    const d = date.getTime() / 86400000 + 2440587.5 - 2451545.0; // 2000-01-01 12:00 UTC 부터 지난 날
    const g = (357.529 + 0.98560028 * d) * rad;
    const q = 280.459 + 0.98564736 * d;
    const L = (q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * rad;
    const e = (23.439 - 0.00000036 * d) * rad;
    const dec = Math.asin(Math.sin(e) * Math.sin(L));
    const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
    const gmst = ((18.697374558 + 24.06570982441908 * d) % 24 + 24) % 24;
    const ha = (gmst * 15 + lng) * rad - ra;
    return Math.asin(Math.sin(lat * rad) * Math.sin(dec) + Math.cos(lat * rad) * Math.cos(dec) * Math.cos(ha)) / rad;
  }
  const NIGHT_LABEL = { auto: '자동 (해 지면 어둡게)', on: '항상 어둡게', off: '항상 밝게' };
  function nightMode() { const m = store.get('nightMode'); return m === 'on' || m === 'off' ? m : 'auto'; }
  // v193: 지도 스타일을 밤으로 둘지 (낮 터널을 CSS 로 뒤집는 동안은 낮 스타일 그대로)
  const mapNight = () => !!state.night && !state.tnFilter;
  function isNightAt(date) {
    const m = nightMode();
    if (m !== 'auto') return m === 'on';
    const p = state.fix || sunPosStored() || DEFAULT_CENTER;   // v230: 첫 위치 전에는 지난번 대략 위치 (<head> 의 첫 판단과 같게)
    return sunElevation(date || new Date(), p.lat, p.lng) < -2;
  }
  // v230: 해 높이에 쓸 대략 위치(0.1°) — 다음에 열 때 <head> 가 CSS·앱보다 먼저 밤인지 정하는 데 쓴다
  function sunPosStored() {
    const p = String(store.get('sunPos') || '').split(','), lat = +p[0], lng = +p[1];
    return lat > -90 && lat < 90 && lng > -180 && lng <= 180 ? { lat, lng } : null;
  }
  function applyNight() {
    if (state.fix) { const sp = state.fix.lat.toFixed(1) + ',' + state.fix.lng.toFixed(1); if (store.get('sunPos') !== sp) store.set('sunPos', sp); }
    const base = isNightAt(new Date()), tunnel = !base && nightMode() === 'auto' && tnDark.on;   // v172: 터널 안이면 어둡게
    state.night = base || tunnel;
    // v193 (운전자 'GL 모드에서 터널에 들어가 다크 모드로 바뀔 때 너무 느리게 탁 탁 탁 하고 맵이 깔리는데 한번에 딱 바뀌었으면'):
    // 밤 지도 스타일은 바탕이 따로 받는 그림 타일(타일맵_다크모드)이라 바꿀 때마다 조각조각 다시 깔렸다. 낮 터널은 스타일을 그대로 두고
    // GL 지도 그림만 CSS 로 한 번에 뒤집어(밝기 반전 + 색상 180° = 색은 그대로) 어둡게 한다. 진짜 밤(해 진 뒤·늘 어둡게)만 밤 지도 스타일
    state.tnFilter = !!(tunnel && mapA && mapA.gl);
    const m = nightMode(), b = $('#nightBtn');
    $('#map').classList.toggle('night', state.night);
    $('#map').classList.toggle('tndark', state.tnFilter);
    document.documentElement.classList.toggle('boot-night', !!state.night);   // v230: 다음 새로고침 전까지 <html> 표시도 맞춘다
    document.documentElement.style.colorScheme = state.night ? 'dark' : '';
    if (!state.night) $('#map').classList.remove('night-wait');
    if (mapA && mapA.setDark) mapA.setDark(mapNight());
    // 교통 색이 낮/밤 팔레트로 바뀌었으면 경로선을 다시 칠한다 (지나온 부분은 다시 잘라 낸다). 뒤집은 터널 지도는 낮 팔레트 그대로
    if (applyNight.was !== mapNight()) {
      const changed = applyNight.was !== undefined;
      applyNight.was = mapNight();
      if (changed && mapA && nav.pts && nav.route) {
        mapA.drawRoute(nav.pts, nav.route.sections);
        nav.drawnAt = 0; drawRemaining();
        nav.arrowKey = null; renderTurnArrow();
      }
    }
    b.innerHTML = state.night ? ICON_MOON : ICON_SUN;
    b.classList.toggle('auto', m === 'auto');
    b.setAttribute('aria-label', '야간 지도: ' + NIGHT_LABEL[m]);
    const sel = $('#optNight');
    if (sel && sel.value !== m) sel.value = m;
    renderWeather(); // 해가 지면 날씨 아이콘도 해 → 달로
  }
  function setNightMode(m) {
    store.set('nightMode', m === 'auto' ? null : m);
    applyNight();
  }
  // 버튼: 자동 → 항상 어둡게 → 항상 밝게 → 자동
  $('#nightBtn').onclick = () => {
    const next = { auto: 'on', on: 'off', off: 'auto' }[nightMode()];
    setNightMode(next);
    toast('야간 지도: ' + NIGHT_LABEL[next], '', 2500);
  };

  const d = document;
  if (!(d.fullscreenEnabled || d.webkitFullscreenEnabled)) $('#fsBtn').hidden = true;
  $('#fsBtn').onclick = () => {
    if (d.fullscreenElement || d.webkitFullscreenElement) {
      (d.exitFullscreen || d.webkitExitFullscreen).call(d);
      return;
    }
    const el = d.documentElement;
    const req = el.requestFullscreen || el.webkitRequestFullscreen;
    if (!req) return;
    const p = req.call(el);
    // v315 (운전자 12/2 '주행 중 전체화면 방법'): 테슬라는 주행 중 전체화면을 막는다 — 주차(P)에서 극장 모드 → YouTube 로 연 주소만 전체화면
    if (p && p.catch) p.catch(() => toast(state.speedKmh >= 3 ? '주행 중에는 테슬라가 전체화면을 막아요 · 주차(P) 중에 극장 모드 → YouTube 로 열면 전체화면이 돼요' : '이 브라우저에서는 전체화면이 막혀 있어요 · 주차 중 극장 모드 → YouTube 로 열어 보세요', '', 6000));
  };

  // 설정
  const sheet = $('#sheet');
  function updateDemoBtn() { $('#demoBtn').textContent = state.demoTimer ? '데모 주행 멈추기' : '데모 주행 시작'; }
  async function checkProxy() {
    const st = $('#proxyStatus');
    st.textContent = '확인 중…';
    try {
      const j = await api('/health', {});
      st.textContent = '연결됨 · 지도 API 키 ' + (j.ncp ? '있음' : '없음') + ' · 장소 검색 키 ' + (j.search ? '있음' : '없음 (주소 검색만 가능)') +
        (j.logs === false ? ' · 기록 저장소 없음' : '');
    } catch (e) {
      st.textContent = '연결 실패: ' + e.message;
    }
  }
  $('#setBtn').onclick = () => {
    $('#optVoice').checked = prefs.voice;
    $('#optBeep').checked = prefs.beep;
    $('#optCams').checked = prefs.cams;
    $('#optSigCams').checked = prefs.signalCams;
    $('#optBumps').checked = prefs.bumps;
    $('#optParking').checked = prefs.parking;
    $('#optRest').checked = prefs.rest;
    $('#optSigns').checked = prefs.signs;
    $('#optJunction').checked = prefs.junction;
    $('#optLanes').checked = prefs.lanes;
    $('#optTraffic').checked = prefs.traffic;
    $('#optWeather').checked = prefs.weather;
    $('#optHup').checked = prefs.headingUp;
    $('#optStopNorth').checked = prefs.stopNorth;
    $('#optStopNorth').disabled = glOn();
    $('#optGl').checked = prefs.gl;
    renderCarIcons();
    $('#optNight').value = nightMode();
    $('#optTilt').checked = prefs.tilt;
    $('#optTilt').disabled = !prefs.headingUp;
    $('#optRoute').value = prefs.routeOpt;
    $('#optAutoGo').checked = prefs.autoGo;
    camKmhShow();
    $('#proxyInput').value = proxyUrl();
    $('#camCount').textContent = cams.loaded ? cams.rows.length.toLocaleString('ko-KR') : '-';
    $('#camDate').textContent = cams.date || '-';
    renderCamFlags();
    renderMySpots();
    $('#optShare').checked = prefs.share;
    $('#optPassStats').checked = prefs.passStats;
    $('#optRouteShare').checked = prefs.routeShare;
    renderVoiceState();
    $('#verText').textContent = APP_VERSION;
    renderDevMenu();
    updateDemoBtn();
    sheet.hidden = false;
    $('.settings').scrollTop = 0;
    if (devMenuOn()) checkProxy();
  };
  // v172: 개발자 메뉴 — '정보'의 버전 글자를 5번 톡 누르면 열린다(이 기기에 기억). 메뉴 맨 아래 '개발자 메뉴 숨기기'로 닫는다.
  // 서버 주소·진단·데모·아이콘 관리·소리 테스트·운영자 토큰. 공개 사용자는 토큰이 없으니 열어도 해가 없다
  const devTap = { n: 0, at: 0 };
  const devMenuOn = () => store.get('dev') === '1' || params.has('debug');
  function renderDevMenu() {
    $('#devMenu').hidden = !devMenuOn();
    $('#mineGroup').hidden = !isOp();   // v341: '내 신고' 목록은 운영자 차에서만 (일반 사용자 설정에서는 숨김)
    $('#adminState').textContent = isOp() ? '들어 있음 (이 기기)' : '없음';
    $('#devIdText').textContent = devId;
  }
  $('#verText').onclick = () => {
    const now = Date.now();
    devTap.n = now - devTap.at < 1500 ? devTap.n + 1 : 1;
    devTap.at = now;
    if (devTap.n < 5) return;
    devTap.n = 0;
    if (devMenuOn()) { $('#devMenu').scrollIntoView({ block: 'start' }); return; }
    store.set('dev', '1'); renderDevMenu(); checkProxy();
    toast('개발자 메뉴를 열었어요.', '', 2500);
    $('#devMenu').scrollIntoView({ block: 'start' });
  };
  $('#devHide').onclick = () => { store.set('dev', null); renderDevMenu(); toast('개발자 메뉴를 숨겼어요. 버전 글자를 5번 누르면 다시 열려요.', '', 3000); };
  $('#adminSave').onclick = () => {
    const v = $('#adminInput').value.trim();
    $('#adminInput').value = '';
    if (!v) { toast('토큰을 넣어 주세요.', 'bad', 2500); return; }
    if (v.length < 16) { toast('토큰이 너무 짧아요 (16자 넘게).', 'bad', 3000); return; }
    store.set('adminToken', v); renderDevMenu();
    toast('운영자 토큰을 이 기기에 넣었어요.', '', 2500);
  };
  $('#adminClear').onclick = () => { store.set('adminToken', null); renderDevMenu(); toast('운영자 토큰을 지웠어요.', '', 2500); };
  // 토큰 확인: 운영자만 읽을 수 있는 /events 를 1건만 읽어 본다 (401 = 토큰이 다름, 막힘 = 서버가 아직 예전 Worker)
  $('#adminCheck').onclick = async () => {
    const st = $('#adminState');
    if (!isOp()) { st.textContent = '없음'; return; }
    st.textContent = '확인 중…';
    try {
      const r = await fetch(proxyUrl() + '/events?limit=1', { headers: authHeaders({}), cache: 'no-store' });
      st.textContent = r.ok ? '들어 있음 · 서버와 맞음' : r.status === 401 ? '들어 있음 · 서버 ADMIN_TOKEN 과 다름' : '들어 있음 · 서버 응답 ' + r.status;
    } catch (e) {
      st.textContent = '들어 있음 · 서버가 받지 않음 (예전 Worker 이거나 연결 안 됨)';
    }
  };
  $('#optShare').onchange = (e) => { prefs.share = e.target.checked; store.set('share', prefs.share ? null : '0'); };
  $('#optPassStats').onchange = (e) => { prefs.passStats = e.target.checked; store.set('passStats', prefs.passStats ? null : '0'); if (!prefs.passStats) passClear(); };
  $('#optRouteShare').onchange = (e) => { prefs.routeShare = e.target.checked; store.set('routeShare', prefs.routeShare ? null : '0'); if (!prefs.routeShare) routeClear(); };
  $('#closeSheet').onclick = () => { sheet.hidden = true; };
  // v161: 설정 — '틀림'으로 표시한 카메라 목록 (하나씩·모두 되돌리기)
  function renderCamFlags() {
    const box = $('#camFlagBox'), ul = $('#camFlagList');
    if (!box || !ul) return;
    const now = Date.now(), items = [];
    camNoMap.forEach((es, key) => es.forEach((e) => {
      const st = e.days.length >= 2 ? 'hide' : now - e.t1 < CAM_DOUBT_MS ? 'doubt' : null;
      if (st) items.push({ key, e, st });
    }));
    items.sort((a, b) => b.e.t1 - a.e.t1);
    box.hidden = !items.length;
    ul.innerHTML = '';
    for (const it of items) {
      const li = document.createElement('li');
      const left = Math.max(1, Math.ceil((CAM_DOUBT_MS - (now - it.e.t1)) / 86400e3));
      const d = new Date(it.e.t1);
      const sp = document.createElement('span');
      sp.textContent = (it.e.name || '단속 카메라') + (it.e.lim ? ' ' + it.e.lim : '');
      const sm = document.createElement('small');
      sm.textContent = ' · ' + (d.getMonth() + 1) + '/' + d.getDate() + ' · ' + (it.st === 'hide' ? '숨김' : '흐리게 ' + left + '일 남음');
      sp.appendChild(sm);
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = '되돌리기';
      b.onclick = () => {
        const a = (camNoMap.get(it.key) || []).filter((x) => x !== it.e);
        if (a.length) camNoMap.set(it.key, a); else camNoMap.delete(it.key);
        saveCamNo(); renderCamFlags();
        const tg = camState.target;
        if (tg) { tg.flag = camFlag(tg.c, state.heading); renderCam(); }
      };
      li.appendChild(sp); li.appendChild(b);
      ul.appendChild(li);
    }
  }
  // v169: 설정 — 내가 신고한 단속 지점 (상태와 지우기)
  const SPOT_STATUS = { nolimit: '제한속도 모름이라 숨김', data: '단속 자료에 있음', driver: '모든 사용자에게 반영됨', crowd: '여러 운전자 신고로 반영됨(확인 전)', twice: '두 번 넘게 신고 · 다음 자료에 넣음', mine: '이 차에서만 알림' };
  const FIX_SHORT = { dir: '양방향으로 봄', route: '경로 위로 봄', signal: '신호 전용도 알림' };
  function renderMySpots() {
    const box = $('#mySpotBox'), ul = $('#mySpotList');
    if (!box || !ul) return;
    box.hidden = !mySpots.length && !camFixes.size;
    ul.innerHTML = '';
    // v171: '놓침' 진단으로 이 차에서 고친 카메라 (되돌리기)
    camFixes.forEach((kinds, k) => {
      const c = cams.loaded ? cams.rows.find((x) => camKey(x) === k) : null;
      const li = document.createElement('li');
      const sp = document.createElement('span');
      sp.textContent = '고친 카메라 · ' + (c ? camLabel(c) + (c[2] ? ' ' + c[2] : '') : k);
      const sm = document.createElement('small');
      sm.textContent = ' · ' + [...kinds].map((x) => FIX_SHORT[x] || x).join(', ');
      sp.appendChild(sm);
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = '되돌리기';
      b.onclick = () => { camFixes.delete(k); saveCamFixes(); applyCamFixes(); renderMySpots(); };
      li.appendChild(sp); li.appendChild(b);
      ul.appendChild(li);
    });
    for (const m of mySpots.slice().sort((a, b) => b.t - a.t)) {
      const li = document.createElement('li');
      const d = new Date(m.t || Date.now());
      const sp = document.createElement('span');
      const D8 = ['북', '북동', '동', '남동', '남', '남서', '서', '북서'];
      sp.textContent = (m.h == null ? '' : D8[Math.round(((m.h % 360) + 360) % 360 / 45) % 8] + '쪽으로 갈 때 ') + '신고한 단속 지점';
      const sm = document.createElement('small');
      sm.textContent = ' · ' + (d.getMonth() + 1) + '/' + d.getDate() + (m.days.length > 1 ? ' 외 ' + (m.days.length - 1) + '번' : '') + ' · ' + SPOT_STATUS[mySpotStatus(m)];
      sp.appendChild(sm);
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = '지우기';
      b.onclick = () => { removeMySpot(m); renderMySpots(); };
      li.appendChild(sp); li.appendChild(b);
      ul.appendChild(li);
    }
  }
  $('#mySpotClear').onclick = () => {
    mySpots.length = 0; saveMySpots(); applyUserSpots();
    camFixes.clear(); saveCamFixes(); applyCamFixes();
    renderMySpots(); toast('내가 신고한 단속 지점과 고친 카메라를 모두 되돌렸어요.', '', 2500);
  };
  $('#camFlagClear').onclick = () => {
    camNoMap.clear(); saveCamNo(); renderCamFlags();
    const tg = camState.target;
    if (tg) { tg.flag = null; renderCam(); }
    toast('신고 표시를 모두 되돌렸어요.', '', 2500);
  };

  // ---------- 주행 기록 화면 ----------
  const fmtDay = (t) => { const d = new Date(t); return (d.getMonth() + 1) + '월 ' + d.getDate() + '일 (' + '일월화수목금토'[d.getDay()] + ')'; };
  function renderTrips() {
    const live = tripLog.cur && tripLog.cur.dist >= 50 ? [tripLog.cur] : [];
    const all = live.concat(loadTrips());
    const box = $('#tripList');
    const totKm = all.reduce((a, c) => a + (c.dist || 0), 0) / 1000;
    const totOver = all.reduce((a, c) => a + (c.events || []).length, 0);
    $('#tripSum').textContent = all.length ? '최근 ' + all.length + '번 주행 · ' + totKm.toFixed(1) + 'km · 과속 ' + totOver + '번 (단속 카메라 앞에서 제한을 넘었거나 구간 평균을 넘은 경우)' : '';
    if (!all.length) { box.innerHTML = '<div class="empty">아직 주행 기록이 없어요. 달리기 시작하면 자동으로 남습니다.</div>'; return; }
    box.innerHTML = all.map((c, k) => {
      const avg = c.drive > 60000 ? Math.round(c.dist / (c.drive / 1000) * 3.6) : 0;
      const ev = c.events || [];
      const isLive = live.length && k === 0;
      const route = esc(c.from || '출발지') + ' → ' + esc(c.dest || c.to || '도착지');
      return '<div class="tripc' + (isLive ? ' live' : '') + '">' +
        '<button class="trip-head" data-k="' + k + '"><div class="tc-top"><b>' + fmtDay(c.start) + ' ' + hhmm(new Date(c.start)) +
        (isLive ? ' · 지금 주행 중' : '–' + hhmm(new Date(c.lastMove))) + '</b>' +
        (ev.length ? '<span class="ovb">과속 ' + ev.length + '</span>' : '<span class="okb">과속 없음</span>') + '</div>' +
        '<div class="tc-route">' + route + '</div>' +
        '<div class="tc-stats">' + ((c.dist || 0) / 1000).toFixed(1) + 'km · ' + fmtDur(c.drive || 0) + ' · 평균 ' + avg + ' · 최고 ' + Math.round(c.max || 0) + ' km/h</div></button>' +
        '<div class="tc-events" data-k="' + k + '" hidden>' + (ev.length ? ev.map((e, j) =>
          '<button class="tev" data-k="' + k + '" data-j="' + j + '"><span class="tev-t">' + hhmm(new Date(e.t)) + '</span>' +
          '<span class="tev-m"><b>' + e.kmh + '</b> / ' + e.limit + ' km/h</span>' +
          '<span class="tev-p">' + esc(e.label || '') + (e.km ? ' ' + e.km + 'km' : '') + (e.place ? ' · ' + esc(e.place) : '') + '</span></button>').join('')
          : '<div class="empty">이 주행에서는 과속이 없었어요.</div>') + '</div></div>';
    }).join('');
    box.querySelectorAll('.trip-head').forEach((b) => {
      b.onclick = () => { const el = box.querySelector('.tc-events[data-k="' + b.dataset.k + '"]'); el.hidden = !el.hidden; };
    });
    // 과속한 곳을 누르면 지도에서 그 자리를 보여 준다 (15초 뒤 다시 내 차를 따라간다)
    box.querySelectorAll('.tev').forEach((b) => {
      b.onclick = () => {
        const e = (all[+b.dataset.k].events || [])[+b.dataset.j];
        if (!e || !Number.isFinite(e.lat) || !mapA) return;
        $('#tripSheet').hidden = true;
        setFollowing(false);
        mapA.center(e.lat, e.lng, false);
        toast(hhmm(new Date(e.t)) + ' ' + (e.place || '') + ' · ' + e.label + ' · ' + e.kmh + '/' + e.limit + ' km/h', '', 5000);
      };
    });
  }
  $('#tripBtn').onclick = () => { saveCurTrip(); renderTrips(); $('#tripSheet').hidden = false; };
  $('#tripClose').onclick = () => { $('#tripSheet').hidden = true; };
  $('#tripSheet').addEventListener('click', (e) => { if (e.target === $('#tripSheet')) $('#tripSheet').hidden = true; });
  // 지우기는 두 번 눌러야 (잘못 눌러 기록을 날리지 않게)
  let tripClearArmed = 0;
  $('#tripClear').onclick = () => {
    if (Date.now() - tripClearArmed > 4000) { tripClearArmed = Date.now(); toast('한 번 더 누르면 주행 기록이 모두 지워집니다.', 'bad', 4000); return; }
    tripClearArmed = 0;
    store.set('trips', null);
    renderTrips();
    toast('주행 기록을 지웠어요.', '', 2500);
  };
  sheet.addEventListener('click', (e) => { if (e.target === sheet) sheet.hidden = true; });
  $('#optVoice').onchange = (e) => { prefs.voice = e.target.checked; store.set('voice', prefs.voice ? null : '0'); updateSoundPill(); };
  $('#optBeep').onchange = (e) => { prefs.beep = e.target.checked; store.set('beep', prefs.beep ? null : '0'); updateSoundPill(); };
  $('#optNight').onchange = (e) => setNightMode(e.target.value);
  $('#optJunction').onchange = (e) => {
    prefs.junction = e.target.checked; store.set('junction', prefs.junction ? null : '0');
    if (nav.active) renderNav();
  };
  $('#optRest').onchange = (e) => {
    prefs.rest = e.target.checked; store.set('rest', prefs.rest ? null : '0');
    restState.key = '';
    if (nav.active) renderNav(); else renderRest();
  };
  $('#optParking').onchange = (e) => {
    prefs.parking = e.target.checked; store.set('parking', prefs.parking ? null : '0');
    parkState.markerKey = '';
    if (state.fix) evalParking(state.fix);
  };
  $('#optBumps').onchange = (e) => {
    prefs.bumps = e.target.checked; store.set('bumps', prefs.bumps ? null : '0');
    bumpState.markerKey = '';
    if (state.fix) evalBumps(state.fix);
  };
  $('#optSigns').onchange = (e) => {
    prefs.signs = e.target.checked; store.set('signs', prefs.signs ? null : '0');
    if (state.fix) evalSigns(state.fix);
  };
  $('#optLanes').onchange = (e) => {
    prefs.lanes = e.target.checked; store.set('lanes', prefs.lanes ? null : '0');
    if (nav.active) renderNavPanel();
  };
  $('#optSigCams').onchange = (e) => {
    prefs.signalCams = e.target.checked; store.set('sigcam', prefs.signalCams ? '1' : null);
    camState.markerAt = null;
    if (state.fix) { evalCameras(state.fix); refreshCamMarkers(state.fix); }
  };
  $('#optCams').onchange = (e) => {
    prefs.cams = e.target.checked; store.set('cams', prefs.cams ? null : '0');
    camKmhShow();
    if (state.fix) { evalCameras(state.fix); refreshCamMarkers(state.fix); }
  };
  $('#optTraffic').onchange = (e) => {
    prefs.traffic = e.target.checked; store.set('traffic', prefs.traffic ? null : '0');
    if (mapA && mapA.setTraffic) mapA.setTraffic(prefs.traffic);
    updateAttrib();
  };
  $('#optWeather').onchange = (e) => {
    prefs.weather = e.target.checked; store.set('weather', prefs.weather ? null : '0');
    weather.at = null;
    if (prefs.weather && state.fix) updateWeather(state.fix); else $('#weather').hidden = true;
  };
  $('#optHup').onchange = (e) => {
    prefs.headingUp = e.target.checked; store.set('hup', prefs.headingUp ? null : '0');
    renderHupBtn();
    layoutView();
  };
  $('#optStopNorth').onchange = (e) => {
    prefs.stopNorth = e.target.checked; store.set('stopNorth', prefs.stopNorth ? null : '0');
    if (state.fix) checkStopNorth(state.fix.t);
  };
  $('#optGl').onchange = async (e) => {
    prefs.gl = e.target.checked; store.set('gl', prefs.gl ? null : '0');
    // 지도를 새로 만든다 (경로·카메라는 다시 그린다)
    if (mapA === NaverAdapter && window.naver && naver.maps && naver.maps.Map) {
      await useMap(NaverAdapter);
      if (mapA && mapA.setDark) mapA.setDark(state.night && !state.tnFilter, true);
      $('#optStopNorth').disabled = glOn();
      toast(glOn() ? '벡터 지도로 바꿨습니다 (글자가 똑바로)' : (prefs.gl ? '이 화면에서는 벡터 지도를 쓸 수 없어 그림 지도로 둡니다' : '그림 지도로 바꿨습니다'), '', 3000);
    }
  };
  $('#optTilt').onchange = (e) => { prefs.tilt = e.target.checked; store.set('tilt', prefs.tilt ? null : '0'); layoutView(); };
  $('#optRoute').onchange = (e) => { prefs.routeOpt = e.target.value; store.set('routeOpt', prefs.routeOpt); };
  $('#optAutoGo').onchange = (e) => { prefs.autoGo = e.target.checked; store.set('autoGo', prefs.autoGo ? null : '0'); if (!prefs.autoGo) rcAutoStop(); };
  // v315 과속 경고음 설정 (운전자 12/3 이름·짧은 설명·작은 버튼): ◀ ▶ 로 1 km/h 씩 0~15
  function camKmhShow() {
    const v = prefs.camKmh;
    $('#camKmhVal').textContent = v ? '+' + v + ' km/h' : '끔';
    $('#camKmhHint').textContent = v ? '제한속도 +' + v + ' km/h 넘으면 울려요' : '제한속도 넘으면 울려요';   // v315 운전자 '간단한 설명정도만'
    const on = prefs.cams;   // 단속 카메라 경고를 끄면 딸린 설정도 누를 수 없게 (CSS 가 흐리게)
    $('#camKmhDn').disabled = !on || v <= 0; $('#camKmhUp').disabled = !on || v >= 15;
  }
  const camKmhStep = (d) => {
    prefs.camKmh = Math.max(0, Math.min(15, prefs.camKmh + d)); store.set('camKmh', prefs.camKmh ? String(prefs.camKmh) : null);
    camKmhShow();
    if (state.fix) { evalCameras(state.fix); renderLimit(); }
  };
  $('#camKmhDn').onclick = () => camKmhStep(-1);
  $('#camKmhUp').onclick = () => camKmhStep(1);
  $('#proxyInput').onchange = (e) => {
    const v = e.target.value.trim();
    store.set('proxy', v && v !== PROXY_DEFAULT ? v : null);
    checkProxy();
  };
  $('#proxyTest').onclick = checkProxy;
  $('#soundTest').onclick = () => {
    unlockAudio();
    const failed = () => { beep(2); toast('음성이 나오지 않아 경고음으로 안내해요. (기록을 남겼어요)', '', 5000); };
    if (!speak('음성 안내 테스트입니다. 500미터 앞, 단속 카메라. 제한속도 60입니다.', true, failed, null, true)) {
      beep(2);
      toast(hasTTS ? '이 기기에는 한국어 음성이 없어 경고음으로 안내합니다.' : '이 브라우저는 음성 안내를 지원하지 않아 경고음으로 안내합니다.', '', 5000);
    }
  };
  $('#resetTrip').onclick = () => {
    state.trip = 0; state.driveMs = 0; state.maxKmh = 0; render();
    saveTripNow(true);
    sheet.hidden = true;
    toast('주행 기록을 초기화했습니다.', '', 2500);
  };
  $('#demoBtn').onclick = () => {
    if (state.demoTimer) stopDemo(false); else startDemo();
    updateDemoBtn();
    sheet.hidden = true;
  };
  $('#diagToggle').onclick = () => setDiag(!diag.on);
  $('#diagUpload').onclick = uploadDiag;

  // ---------- 아이콘 목록 (관리 페이지 tools/icons.html 이 iframe 으로 ?catalog 를 부를 때: 지도·GPS 는 켜지 않는다) ----------
  if (params.has('catalog')) {
    window.__tncCatalog = {
      version: APP_VERSION,
      guide: Object.keys(TURN_ICONS).map((k) => ({ k, html: icoBase(k), borrowed: !!ICON_FALLBACK[k] && !(window.TNC_ICONS || {})[k] ? ICON_FALLBACK[k] : '' })),
      signs: SIGN_TYPES.map((t) => ({ k: 'sign_' + t.id, label: t.label, html: signSvg(t.g) })).concat([{ k: 'sign_bump', label: '과속방지턱', html: SIGN_BUMP }]),
      tunnel: { k: 'tunnel', label: '터널', html: TUNNEL_ICON },
      // v192: 단속 표지 칸 (앱 그림 = CSS 로 그린 것과 같은 모양)
      cams: [{ k: 'cam_speed', label: '과속 단속 표지', html: '<svg viewBox="0 0 100 100" width="44" height="44"><circle cx="50" cy="50" r="43" fill="#fff" stroke="#e8202a" stroke-width="10"/><rect x="36" y="22" width="20" height="13" rx="3.5" fill="#111"/><path d="M55 28.5 L65 23 V34 Z" fill="#111"/><circle cx="41.5" cy="28.5" r="2.6" fill="#fff"/><circle cx="50" cy="28.5" r="2.6" fill="#fff"/><text x="50" y="70" text-anchor="middle" font-size="30" font-weight="900" font-family="system-ui,sans-serif" fill="#111">80</text></svg>' },
        { k: 'cam_signal', label: '신호·과속 단속 표지', html: '<svg viewBox="0 0 100 100" width="44" height="44"><circle cx="50" cy="50" r="43" fill="#fff" stroke="#e8202a" stroke-width="10"/><rect x="34" y="23" width="32" height="12" rx="6" fill="#222"/><circle cx="41" cy="29" r="3.6" fill="#ff3b30"/><circle cx="50" cy="29" r="3.6" fill="#ffcc00"/><circle cx="59" cy="29" r="3.6" fill="#34c759"/><text x="50" y="70" text-anchor="middle" font-size="30" font-weight="900" font-family="system-ui,sans-serif" fill="#111">80</text></svg>' },
        { k: 'cam_mobile', label: '이동식·박스형·신고 지점 표지', html: '<svg viewBox="0 0 100 100" width="44" height="44"><circle cx="50" cy="50" r="43" fill="#fff" stroke="#2979ff" stroke-width="10"/><rect x="36" y="22" width="20" height="13" rx="3.5" fill="#111"/><path d="M55 28.5 L65 23 V34 Z" fill="#111"/><circle cx="41.5" cy="28.5" r="2.6" fill="#fff"/><circle cx="50" cy="28.5" r="2.6" fill="#fff"/><text x="50" y="70" text-anchor="middle" font-size="30" font-weight="900" font-family="system-ui,sans-serif" fill="#111">80</text></svg>' }].concat(['speed', 'signal', 'mobile'].flatMap((k) => Array.from({ length: 12 }, (_, n) => {
        // v192: 숫자까지 그린 표지 (20~130) — 앱 그림은 틀 그림에 숫자를 얹은 것
        const lim = 20 + n * 10, lb = { speed: '과속', signal: '신호·과속', mobile: '이동식·신고' }[k];
        return { k: 'cam_' + k + '_' + lim, label: lb + ' ' + lim, html: '<svg viewBox="0 0 100 100" width="44" height="44"><circle cx="50" cy="50" r="43" fill="#fff" stroke="' + (k === 'mobile' ? '#2979ff' : '#e8202a') +
          '" stroke-width="10"/><text x="50" y="68" text-anchor="middle" font-size="' + (lim >= 100 ? 26 : 32) + '" font-weight="900" font-family="system-ui,sans-serif" fill="#111">' + lim + '</text></svg>' };
      }))),
      cars: CAR_ICONS.map((c, i) => ({ id: c.id, name: c.name, html: c.svg('-c' + i) })),
      repoPicks: window.TNC_PICKS || {},
    };
    return;
  }
  // 고른 방지턱 그림은 방지턱 카드에도
  { const b = pickImg('sign_bump'); if (b) { const el = document.querySelector('#bumpCard .bump-sign'); if (el) el.innerHTML = b; } }

  // ---------- 시작 ----------
  tele.ctx = () => ({
    map: mapA === NaverAdapter ? 'naver' : (mapA ? 'osm' : 'none'),
    kmh: Math.round(state.speedKmh), nav: nav.active, demo: !!state.demoTimer, drive: view.drive,
    gps: $('#gpsText').textContent, screen: [innerWidth, innerHeight, devicePixelRatio],
  });
  applyNight();
  applyTesla();
  probeAutoplay();   // v200
  updateSoundPill();
  renderHupBtn();
  showChrome(); // 처음 3초 동안 버튼을 보여 준 뒤 숨긴다
  setTimeout(() => report('session', { msg: 'open', tts: ttsStatus(), vc: (() => { try { return vcUse(); } catch (e) { return null; } })(), debug: params.has('debug'), autoplay: autoplayState, resumed: !!live.pending || nav.active, fbSupport: fbSupport(), scheme: (window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light', night: nightMode() }), 6000); // 지도·GPS 상태가 잡힌 뒤 접속 기록
  render();
  tickClock();
  setInterval(tickClock, 1000);
  bootMap();
  loadCameras();
  loadBumps();
  loadParking();
  loadRest();
  loadSigns();
  loadLanes();
  loadForks();
  loadColorLines();
  loadJuncDest();      // v249
  loadJx2Fit();        // v263
  loadSchoolTimes();   // v204
  loadHipass();
  loadTunnels();
  startGps();
  if (store.get('diag') === '1' || params.has('diag')) setDiag(true);
  if (params.has('demo')) startDemo();
  checkForUpdate('open');
  // 자동 업데이트로 새 버전이 뜬 직후 한 번 알린다 (바뀐 게 맞는지 운전자가 알 수 있게)
  try {
    if (sessionStorage.getItem('tnc.updTried') === APP_VERSION && sessionStorage.getItem('tnc.updShown') !== APP_VERSION) {
      sessionStorage.setItem('tnc.updShown', APP_VERSION);
      setTimeout(() => toast('새 버전(' + APP_VERSION.split('-').pop() + ')으로 바뀌었어요', '', 4000), 1500);
    }
  } catch (e) { /* 저장소 막힘 */ }
  $('#ntVer').textContent = '버전 ' + APP_VERSION.slice(5);
  document.addEventListener('visibilitychange', () => {
    // 화면이 오래(5분 넘게) 가려졌다가 다시 보이면 새 버전을 확인한다 (길안내 중·주행 중이면 하지 않음)
    if (document.visibilityState === 'hidden') upd.hiddenAt = Date.now();
    else {
      if (upd.hiddenAt && Date.now() - upd.hiddenAt > 5 * 60000) checkForUpdate('visible');
      resumeVisible();
    }
  });
  // v174 (2026-11-20 카페 시험자 '후진 이후 브라우저를 다시 눌러야 하는데'): 후진하면 테슬라가 후방 카메라를 띄우고, 다시 앞으로 가면
  // 테슬라 지도로 돌아간다(차 소프트웨어 동작이라 웹페이지가 바꿀 수 없음). 브라우저를 다시 눌렀을 때 바로 이어지게:
  // 멈춘 소리(오디오·음성 줄)를 풀고, 위치가 3초 넘게 안 왔으면 위치 받기를 다시 걸고, 지도 크기·배치를 다시 맞춘다. 길안내는 그대로
  function resumeVisible() {
    try { if (actx && actx.state === 'suspended') actx.resume(); } catch (e) { /* 다음 누름에 */ }
    try { if (hasTTS && speechSynthesis.paused) speechSynthesis.resume(); } catch (e) { /* 없음 */ }
    if (!state.demoTimer && !testPage && Date.now() - lastFixWall > 3000) { try { startGps(); } catch (e) { /* 다음 시계에 */ } }
    queueLayout();
    mapCheckTick = 4; mapWatchdog();
    if (nav.active) renderNav();
  }
  window.addEventListener('pageshow', (e) => { if (e.persisted) resumeVisible(); });
  // ?debug 일 때만 내부 상태를 콘솔에서 볼 수 있게 연다 (테스트용)
  if (params.has('debug')) {
    window.__tnc = {
      state, camState, nav, cams, prefs, onFix, setRoute, startNav, endNav, startDemo, stopDemo, renderNav, overAt, isOver, rcAuto, rcAutoStop, sectionStats, camKmhStep,
      planRoute, doSearch, setFollowing, canvasPoint, gesture, glView, glOn, evalCameras, navUpdate, loadCameras, getMap: () => mapA,
      view, layoutView, zoomCtl, autoZoom, motion, alertLog, checkForUpdate, version: APP_VERSION,
      sunElevation, isNightAt, setNightMode, mapNight, openSearch, favs, setFav, idleUpdate, upd, openTray, closeTray, endCompare, selectAlt, pickDest, updateUrl, resumeFrom, renderCam, renderUpdBtn, bumps, bumpState, bumpsNear, evalBumps, arrowSays,
      saveTripNow, restoreTripNow, trafficColor, highwaySpans, turnKind, tollState, hipass, setHipassData, loadHipass, hipassKey, hipassNums, hipassLayout, laneNums, laneStripHtml, tunnels, setTunnelData, loadTunnels, ensureRouteTunnels, tunnelAhead, renderTunnel, juncInfo, juncSvg, renderJunction, ico, icoBase, pickImg, iconPicks: ICON_PICKS, tollParts, arrowSpan, routeStyle: ROUTE_STYLE, routeW, routeWeight, arrowPx, ROUTE_CASING, trafficPal, roundRoute, setCarIcon, carIcons: CAR_ICONS, parking, parkState, setParkingData, loadParking, evalParking, rest, setRestData, loadRest, ensureRouteRest, renderRest, placeBase, findParking, renderTurnArrow,
      lanesData, laneState, setLaneData, loadLanes, laneGuide, laneArrowSvg, laneOk, laneTipFor, laneCell,
      forksData, setForkData, loadForks, ensureRouteForks, forkLane,
      clData, setColorLines, loadColorLines, ensureRouteColorLines, colorLineAhead,
      signs, signState, setSignData, loadSigns, evalSigns, SIGN_TYPES, road, localOnRoute, routeNamesAt, sameStreet, bumpRoad, signRoad,
      STT, dict, nearArrivalWhy, arriveNear, nearDist, setParkEntr, parkEntr, parkEntrNear, nearEndCheck, tickClock, tripLog, loadTrips, finishTrip, renderTrips, wxIcon, renderWeather, weather, guideText, dirNames, juncSignHtml, kindSide, textSide, turnKind0, iconKind, findParking, parkLabel, expwayNo, routeRoadAt, jxGoNo, camMiss, camMissCheck, store, goMe, pageCtl, speak, ttsSeen, routeFit, carBehindStart, spotLimit, limitKnown, camWanted, tts, ttsStatus, ttsNotice, renderVoiceState, resumeVisible, camLabel, finalLeg, goalSideIco, legOf, findGate, spotUnchecked, camSpoken, checkTripCover, tripHeight, camSrc, camsNear, fbStep, splitInfo, placeColorRow, schoolTimes, setSchoolTimes, loadSchoolTimes, schoolLimitAt, applySchoolTimes, fb, fbStart, fbCancel, fbSend, fbTick, fbPayload, fbSupport, fbP, fbA, fbPanelOpen, fbPanelClose, fbPreset, fbRecToggle, fbRecStop, fbAudioFlush, fbTextOpen, fbTextSend, fbTextClose, fbAutoRec, arrowSpan, checkSt, sendCheck, checkPoll, checksLoad, reportWrongCard, live, liveSave, liveLoad, liveClear, resumeLive, maybeResume, probeAutoplay, MANUAL_ZOOM_MS, routePointAt, tnDark, inTunnelNow, tunnelDarkTick, namedTunnelAt, isOp, adminToken, renderDevMenu, devMenuOn, authHeaders, placeCredit, updateAttrib, applyNight, nightMode, userReport, uploadDiag, diag, camFixes, sharedFixes, sharedSpots, applyCamFixes, diagnoseMiss, fixFromMiss, loadSharedFixes, devId, turnZones, turnZoneAt, mySpots, driverSpots, addMySpot, removeMySpot, mySpotStatus, applyUserSpots, renderMySpots, isUserSpot, sameRoad, camLevelOk, highwaySpans, onHighwayAt, pathTangent, camOnExpwy, hwSideCam, routeSegNear, fastSideCam, tooFastForCam, tooFastOnRoute, camShort, camBand, sameSpotAhead, camSignSlot, camSignImg, sideAlt, offerSideAlt, takeSideAlt, clearSideAlt, sideBranch, curv, passCam, tunnelCamTick, routeTunnelAt, camRange, outbox, outboxFlush, reportSure, camLoad, renderCamStatus, camNoMap, camFlag, camFlagAdd, renderCamFlags, soonChain, soonSpeech, SOON_M, exitedBefore, juncSplitAt, jxLaneAt, juncWanted, jxSplit2, mainKeep, jxOsmLanes, jxByLanes, jxShape2, jxConfig, jx2ShapeOf, JX2_LANES, JX2_BOARD, jxSideExit, jxCity, jxRoadShort, jxForkGeo, jxCurveAt, jxCurveRow, JX_CURVE, jxHoldPrev, JX_SPOT, jxSpotAt, jxSpotPic, jxSpotCfg, jxFork22At, jxNoPicAt, SEC_JOIN_RULE, loneSecEnd, quietSecEnd, jxShape, jxMirror, JX_BOARD, JX_TEXT, JX_LANES, juncOther, jdData, setJuncDest, loadJuncDest, camFlagUndo, camFlagToday, undoWrongCard, clearConfirmedFlags, CAM_FLAG_CLEAR, secLen, pickCam, camDist, routeTrusted, updateSoundPill, sound: { get unlocked() { return audioUnlocked; }, set unlocked(v) { audioUnlocked = v; } }, camNoUnflag, camUserNo, hdgFix, fixLog, ensureRouteCams, passWhy, pruneTurnCams, camDirOk, routeNet, routeUpstream, laneGuideM, planSignPlace, findBuilding, sunPosStored, eventBody, routeArrived, routeIdleCheck, routeStartup, routeHide, tripEndGap, routeHeading, startsReversed, ROUTE_AHEAD, fitSigns, nvSceneFits, planScene, routeTurnSum, renderJunction, juncState, fitColumn, colBottom, renderSideBadge, roadLimit, setJxTime, foldState: lay, FOLD_STEPS, applyChips, vc, vcPlan, vcLoadList, vcSpeak, vcUse, vcNum, NM, unmark, markGuide, turnSpeech, camSpeech, routeStartSpeech, soonSpeech, SOON_ACT, guideSentence, straightForkSide, passHold, PASS_HOLD_M,
      tripStore: { save: (l) => store.set('trips', l ? JSON.stringify(l) : null) },
      ownZoom, syncZoomGestures, manualZoom, pickAt, closePick, pickTarget, describeAt, placeNear, catTail, queryVariants, regionOf, nameTier, rankPlaces, looksAddr,
      orderByDist, orderAlerts, afterWord,
      passStats, passTick, passFlush, passClear, passKey,
      routeRec, routeTick, routeFlush, routeEnd, routeClear,
      volSet, volGain: () => (outNode() ? master.g.gain.value : null), volMk: () => (outNode() && master.mk ? master.mk.gain.value : null), freeRest, loadRestAhead, setRestAhead, evalFreeRest,
    };
  }
})();
