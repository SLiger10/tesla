// fx911.js — 시험용 재미 요소: 속도에 따라 엔진·배기 소리
// (2026-12-09 운전자 '911 효과음 이런거 속도에 따라서 막 가끔 팝콘 터지게하고 이런거 재미요소', '라우터 따로 빼서 테스트환경 주소 만들고')
//   - 시험 주소(…/911/ → ?fx=911)에서만 app.js 가 이 파일을 싣는다. 평소 주소에서는 이 파일도 소리 파일도 받지 않는다
//   - 엔진 소리는 실제 녹음(운전자 '진짜 차소리'):
//       fx/eng_audi.wav — Pixabay 'Audi V8 Acceleration Sound'(freesound_community, Pixabay 콘텐츠 라이선스)의 0~3.36초(1단·2단 가속)를 모노 24kHz 로
//       fx/eng_v8.wav — Pixabay 'Lamborghini Urus Racing Sound Effect'(mizanstock, Pixabay 콘텐츠 라이선스)의
//     0.45~6.70초를 모노 24kHz 로 줄인 것. 회전수가 매끄럽게 올라갔다(밟는 소리) 내려오는(발 뗀 소리) 한 번의 가속 녹음이다.
//     처음에 만들어 낸 소리(톱니파 → 폭발 파동)는 '드릴 소리', '개별로' 여서 버렸다
//   - 트는 법: 녹음에서 엔진 한 주기가 시작하는 자리들(MK)을 미리 찾아 두고, 지금 회전수에 맞는 주기를 한 주기 간격으로 겹쳐 가며 잇달아 튼다.
//     밟는 중이면 올라가는 대목, 발을 떼면 내려오는 대목. 녹음에 없는 낮은 회전수는 가장 낮은 대목을 느리게 튼다
//   - 앱이 속도를 알려 주면(window.__fx911.speed) 가상 변속기(8단)로 회전수를 정한다. 같은 속도로 달릴 때의 회전수는 속도가 높을수록 높다
//     (운전자 '속도에 따라서 속도도 조금 달라져야' — 처음엔 시속 50 과 100 의 회전수가 거의 같았다)
//   - 음색은 밟는 세기에 따라: 살살 올릴 때는 높은 소리를 깎아 둥글고 낮게, 확 밟으면 중·고음을 열어 날카롭고 크게
//     (운전자 '스무스하게 속도 올라갈 때랑 갑자기 확 올라갈 때랑 그 앙칼진 저음 중음 고음')
//   - 팝콘 소리는 없앴다 (운전자 '막 뿅뿅 총소리 나는거 없애고싶어' — 만들어 낸 소리였다)
//
// 2026-12-10 고침 (운전자 '소리가 자꾸 끊기고 너무 베이스가 없어서.. 이상한소리로들리는데 뭔가 주행했을때 안에서 듣는 배기음에 그 맛이 아예없어',
//        '그 모드를 의견 오른쪽에 동그라미 버튼 하나 만들어서 … 우루스랑 아우디 … 스포츠모드 일반모드 … 카드 모달창 느낌으로다가 (물론 테스트 주소에서만)')
//   - 끊김: 예전에는 화면 쪽(50ms 마다)이 앞으로 0.25초 치 조각을 걸어 두었다. 지도 그리기로 화면이 0.15초만 멈춰도 조각이 모자라
//     처음부터 다시 걸면서 0.2초 넘게 소리가 비었다. 이제 조각 잇기를 소리 쪽(AudioWorklet)에서 한 표본씩 한다 — 화면이 멈춰도 소리는 이어지고,
//     회전수·밟는 세기만 화면 쪽이 알려 준다. 차 컴퓨터가 느려도 소리 버퍼가 비지 않게 latencyHint 'playback'
//     같은 대목을 3~7 주기만 읽고 건너뛰던 것을 8~19 주기까지 이어 읽고, 건너뛸 때 크기가 비슷한 주기로 — 조각조각 끊겨 들리지 않게
//     (소리 끈 헤드리스 크롬에서 화면 쪽을 150~800ms 멈춰 본 결과: 예전 코드는 멈출 때마다 0.08~0.71초 소리가 비었고, 이제는 빈 곳이 없다)
//   - 저음: 두 녹음 모두 120Hz 아래가 거의 없다(전체의 0.2% 아래 — 밖에서 녹음한 소리). 녹음은 차 안처럼 높은 소리를 더 깎고
//     (일반 1.3kHz 위, 확 밟으면 3.2kHz 까지 연다) 200Hz 아래를 올린다(일반 +5dB, 스포츠 +7dB) — 녹음에 있는 소리만 키운다.
//     처음엔 녹음 밑에 코드로 만든 낮은 배음(사인파)을 깔았는데, 운전자 '뭔가 이상한 기계음소리가 나서 아쉬운데... 너가 만든거임?' → '만든 층 빼 줘' 로 뺐다.
//     만들어 낸 소리는 이번까지 세 번 모두 퇴짜(드릴 소리 · 뿅뿅 · 기계음) — 소리는 녹음으로만
//   - 고르기: '의견' 오른쪽 동그라미 '엔진' 단추 → 카드 창에서 차(Urus · Audi), 모드(일반 · 스포츠), 소리 크기, 세워 두고 들어 보기.
//     위 가운데 알약은 없앴다(지금 단·회전수는 카드 창 위쪽에). 고른 것은 이 기기에 남는다.
//     '업데이트' 동그라미(새 버전이 있을 때만)는 '엔진' 오른쪽에 붙는다 — 늘 있는 '엔진'이 자리를 옮겨 다니지 않게
//       일반: 일찍 올려 변속(시속 100 ≈ 3,700rpm), 둥글고 낮은 소리
//       스포츠: 회전수를 1.25배 높게 끌고 늦게 올려·일찍 내려 변속, 녹음의 저음·중음(으르렁)을 더 올리고, 확 밟으면 더 날카롭게
// 2026-12-10 두 번째 (운전자 '소리가 갈갈갈 거리면서 좀 더 파동주기가 늦어야 해')
//   - 녹음에 없는 낮은 회전수(약 2,500rpm 아래)를 예전에는 녹음을 느리게 늘려 메꿨다 — 그래서 주기가 실제보다 빠르고(회전수의 제곱근으로 줄였다)
//     소리가 매끈하게 이어졌다. 이제 주기는 실제 회전수대로(한 주기 = 크랭크 두 바퀴, 1,500rpm 이면 1초에 12.5번) 두고, 조각은 덜 늘려(0.85배까지)
//     주기 간격대로 놓는다. 조각과 조각 사이가 벌어져 주기마다 '갈' 하는 맥동이 생기고, 회전수가 낮을수록 그 간격이 길다.
//     빠르게 올라오고 천천히 잦아드는 모양, 사이의 가장 낮은 곳은 꼭대기의 30~40% (소리가 끊기지는 않는다).
//     '만든 층 빼 줘' 때 맥동도 실제 엔진처럼 고르지 않게 했다: 주기 길이를 한 번마다 ±5%, 맥동 세기를 ±18%, 모양을 ±10% 흔든다
//     (꼭 같은 간격·세기로 뛰면 기계 소리) — 높은 회전수(매끈하게 이어지는 데)는 ±1.5% · ±5% 만
//     녹음 범위 안(높은 회전수)은 예전처럼 매끈하게 이어진다
//   - 같은 속도로 달릴 때 회전수를 낮췄다(일반 시속 50: 2,600 → 2,150) — 동네 길에서 맥동이 느리게 들리게
//   - 주소에 rev 를 붙이면(…/911/?rev) 화면을 처음 누를 때 '들어 보기'가 시작된다: 살살 가속 → 정속 → 확 가속 → 발 떼기 → 멈춤을 되풀이
//   - 안내 음성이 나올 때는 줄인다(duck). 오래(20초) 서 있으면 공회전 소리도 서서히 끈다
// 2026-12-12 다시 만듦 (운전자 '소리가 엄청 투박하고 일정한 느낌이 아니라서 다시 만들어봐야할듯',
//        v346 을 차에서 듣고 '달릴떄 뭔가 앙칼져야하지 않을때 소리가 앙칼지는 느낌 … 저음느낌 둥둥둥둥 하는 맛 그리고 악셀 살짝 밟을때
//        두두두두두둥~ 하면서 점점 rpm 상승하는 맛 … 저속이든 고속이든 뭔가 항상 rpm이 빠른느낌임')
//   - 투박했던 까닭: 녹음(Urus 6초 · Audi 3초)이 빠르게 훑는 가속뿐이라, 그보다 낮은 회전수(공회전 · 시내 정속)는 녹음을 한 주기씩 쪼개
//     무작위로 잇고 일부러 맥동 · 흔들림을 넣어 만들었다. 낮은 데는 늘 가속 중인 Urus 소리를 늘린 것이라 앙칼지고 회전수가 높게 들렸다
//   - 새 녹음(Pixabay Content License, 받기 전에 운전자 허락):
//       fx/eng_idle_lo.wav — 'Motor V8 dodge charger'(karlosdearma)의 1.3~10.0초, V8 공회전(가장 센 줄 48Hz → 약 720rpm)
//       fx/eng_idle_hi.wav — 'Motor V8 Plymouth Barracuda encendido acelerada marcha'(karlosdearma)의 12.6~29.6초, 시동 뒤 빠른 공회전(80Hz → 약 1,200rpm)
//       fx/eng_cabin.wav — 'RFX_Aceleration Inside the Car'(willybilly1984 / freesound_community)의 0.6~25.3초, 차 안에서 녹음한 주행(약 890~1,620rpm) · 공회전
//     모두 16kHz 모노. 회전수는 녹음의 줄로 쟀다 — V8 은 가장 센 줄 = 점화(회전수/15). Urus · Audi 녹음도 같은 잣대로 다시 재 보니
//     실제로는 약 1,500~3,200rpm(예전 주석의 '회전수/120' 은 두 배로 본 것) — 공회전 녹음과 음높이가 그대로 이어진다
//   - 트는 법: 한 주기씩 쪼개지 않는다. 녹음을 테이프처럼 1~3.5초씩 그대로 이어 읽고, 음높이는 읽는 빠르기(목표 회전수 ÷ 그 자리 녹음의 회전수)로만 맞춘다.
//     읽는 빠르기가 0.8~1.25배를 벗어나거나 대목 끝에 닿으면, 목표 회전수에 맞는 다른 자리(다른 녹음일 수도)로 0.12초 동안 겹쳐 넘어간다 —
//     넘어갈 자리는 한 주기 안에서 지금 소리와 가장 닮게 맞춘다. 맥동 · 흔들림은 넣지 않는다(녹음에 있는 그대로)
//   - 낮은 회전수 · 살살은 V8 공회전 녹음(둥둥 하는 맥동이 녹음에 있다), 확 밟을 때만 Urus/Audi 가속 녹음과 앙칼진 음색(2kHz · 높은 소리 열기)
//   - 회전수를 전체로 낮췄다: 시속 50 정속 ≈ 1,400 · 100 ≈ 1,800, 살살 밟으면 1,500~2,000 에서 올려 변속(공회전에서 천천히 올라가는 '두두두둥~')
//   - '차 안' 엔진을 더했다(차 안 녹음만 — 4기통이라 V8 맥동은 없다)
(() => {
  'use strict';
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC || window.__fx911) return;

  const KPH = [0, 9.0, 15.2, 21.6, 28.5, 36.4, 45.5, 56.0, 70.0];   // 단마다 1000rpm 에 시속 몇 km
  const IDLE = 750, RED = 4600, TOP = KPH.length - 1;   // 녹음이 닿는 가장 높은 회전수(약 3,200)의 1.4배까지 — 그 위는 녹음을 너무 빨리 틀게 된다
  const Q = new URLSearchParams(location.search);
  const VOLS = [0, 0.3, 0.6, 1], VOL_NAME = ['끔', '작게', '보통', '크게'];
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const smooth = (u) => { u = clamp(u, 0, 1); return u * u * (3 - 2 * u); };
  const ls = { get: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* 꽉 참 */ } } };

  // 모드 (운전자 '스포츠모드 일반모드 뭐 이런식으로')
  //   cruise: 같은 속도로 달릴 때 회전수 배율 · up0: 살살 밟을 때 올려 변속 회전수 · upMax: 꾹 밟을 때 · coast: 발 뗐을 때 내려 변속 회전수(최소, 정속 배율)
  //   kick: 이 회전수 아래에서 꾹 밟으면 내려 변속 · lp: 녹음의 높은 소리를 깎는 자리(살살, 확) · growl: 으르렁(420Hz) dB · snarl: 앙칼진(2kHz) dB — 둘 다 확 밟을 때만
  //   body: 녹음의 200Hz 아래를 올리는 dB(차 안처럼) · vol: 전체 크기
  const MODES = {
    normal: { key: 'normal', name: '일반', note: '일찍 변속 · 낮고 둥근 소리', cruise: 1, up0: 1500, upMax: 3600, coast: [950, 0.7], kick: 1800,
      lp: [700, 3000], growl: 0, snarl: 3, body: 6, vol: 1 },
    // 스포츠: 단마다 회전수를 높게 끌고 늦게 올려 변속(운전자 '스포츠면 1단 2단 3단 올라갈때 rpm 높아도 늦게 올라가는거') —
    //   살살 밟아도 약 3,000 · 중간 3,700 · 꾹 4,500 에서 올린다(일반은 1,600 · 2,200 · 3,600). upPow 가 작을수록 덜 밟아도 높게 끈다
    sport: { key: 'sport', name: '스포츠', note: '늦게 변속 · 높은 회전수까지 · 크고 굵은 소리', cruise: 1.1, up0: 2700, upMax: 4500, upPow: 1.2, coast: [1300, 0.85], kick: 2400,
      lp: [1000, 4800], growl: 3, snarl: 6, body: 8, vol: 1.2 },
  };
  let MD = MODES[Q.get('mode')] || MODES[ls.get('fx911mode')] || MODES.normal;

  const S = {
    vol: clamp(+(ls.get('fx911vol') || 1) | 0, 0, 3),
    tgt: 0, kmh: 0, acc: 0, lastKmh: 0, lastAt: 0,   // 앱이 준 속도 · 부드럽게 따라가는 속도 · 가속도(km/h/s)
    gear: 1, rpm: IDLE, thr: 0, load: 0, shiftAt: 0, cutUntil: 0, blipUntil: 0,
    stillSince: 0, duckUntil: 0, shifts: 0, tickAt: 0, grains: 0, jumps: 0, path: '', hard: 0,
    rev: Q.has('rev') ? 0 : null,   // 들어 보기: null = 아님, 0 = 누르기를 기다림, 그 밖 = 시작한 때
  };

  // Urus · Audi 녹음. mk = 녹음에서 되풀이 한 마디가 시작하는 자리들: [초, 그 둘레의 줄 간격 Hz, 그 대목의 크기] —
  //   앞 마디와 가장 닮은 자리를 이어 가며 찾은 것(저장소 밖에서 한 번 계산). 가장 센 줄이 줄 간격의 4배(= V8 점화, 회전수/15)라서 회전수 = 줄 간격 × 60
  //   urus: 0.13~3.01초 밟아서 올라감(약 1,500→3,200rpm), 3.31~5.7초 발을 떼고 내려옴.  audi: 0.12~1.02초 1단 가속, 1.5~3.22초 2단 가속(발을 뗀 대목은 없다)
  const MK = {
    urus: { name: 'Urus', file: 'fx/eng_v8.wav', on: [[0.13, 3.01]], off: [[3.31, 5.7]], mk: [[0.13,25.0,0.129],[0.17058,25.21,0.143],[0.21058,25.42,0.155],[0.24992,25.89,0.165],[0.28854,26.32,0.174],[0.32654,26.76,0.183],[0.36392,27.18,0.193],[0.40071,27.65,0.203],[0.43688,28.14,0.214],[0.47242,28.57,0.222],[0.50742,28.99,0.227],[0.54192,29.45,0.229],[0.57588,29.93,0.229],[0.60929,30.38,0.228],[0.64221,30.81,0.227],[0.67467,31.33,0.229],[0.70658,31.91,0.235],[0.73792,32.35,0.243],[0.76883,32.74,0.254],[0.79937,33.1,0.266],[0.82958,33.38,0.275],[0.85954,33.76,0.282],[0.88917,34.14,0.286],[0.91846,34.58,0.287],[0.94737,35.14,0.286],[0.97583,35.56,0.283],[1.00396,35.93,0.28],[1.03179,36.25,0.278],[1.05937,36.53,0.276],[1.08675,36.81,0.277],[1.11392,37.09,0.28],[1.14088,37.44,0.284],[1.16758,37.8,0.291],[1.19404,38.1,0.3],[1.22029,38.4,0.309],[1.24633,38.71,0.317],[1.27217,38.96,0.324],[1.29783,39.22,0.33],[1.32333,39.47,0.335],[1.34867,39.8,0.339],[1.37379,40.07,0.344],[1.39875,40.34,0.35],[1.42354,40.61,0.359],[1.44817,40.89,0.369],[1.47263,41.1,0.381],[1.49696,41.45,0.392],[1.52108,41.74,0.402],[1.54504,41.96,0.41],[1.56888,42.18,0.415],[1.59258,42.48,0.418],[1.61613,42.63,0.418],[1.63958,42.78,0.415],[1.66296,42.93,0.41],[1.68625,43.24,0.402],[1.70938,43.4,0.393],[1.73242,43.56,0.382],[1.75537,43.88,0.369],[1.77817,44.12,0.354],[1.80083,44.28,0.337],[1.82342,44.53,0.319],[1.84587,44.78,0.301],[1.86821,45.03,0.283],[1.89042,45.2,0.267],[1.91254,45.28,0.253],[1.93463,45.54,0.241],[1.95658,45.71,0.233],[1.97846,45.98,0.227],[2.00021,46.15,0.224],[2.02188,46.33,0.224],[2.04346,46.42,0.227],[2.065,46.69,0.233],[2.08642,46.88,0.241],[2.10775,47.06,0.251],[2.129,47.24,0.262],[2.15017,47.43,0.276],[2.17125,47.62,0.291],[2.19225,47.71,0.306],[2.21321,47.81,0.322],[2.23413,47.9,0.337],[2.255,48.19,0.352],[2.27575,48.39,0.365],[2.29642,48.48,0.379],[2.31704,48.68,0.391],[2.33758,48.78,0.403],[2.35808,48.98,0.413],[2.3785,49.18,0.42],[2.39883,49.28,0.426],[2.41913,49.48,0.429],[2.43933,49.69,0.431],[2.45946,49.9,0.431],[2.4795,50.0,0.43],[2.4995,50.1,0.428],[2.51946,50.31,0.422],[2.53933,50.42,0.416],[2.55917,50.53,0.41],[2.57896,50.74,0.403],[2.59867,50.74,0.395],[2.61837,50.85,0.389],[2.63804,51.06,0.382],[2.65762,51.17,0.376],[2.67717,51.39,0.37],[2.69663,51.39,0.365],[2.71608,51.61,0.36],[2.73546,51.72,0.355],[2.75479,51.84,0.351],[2.77408,52.06,0.347],[2.79329,52.4,0.342],[2.81237,52.4,0.337],[2.83146,52.4,0.33],[2.85054,52.63,0.324],[2.86954,52.63,0.317],[2.88854,52.75,0.308],[2.9075,52.75,0.299],[2.92646,52.75,0.291],[2.94542,52.75,0.283],[2.96437,52.75,0.276],[2.98329,52.75,0.271],[3.00229,52.86,0.268],[3.02125,52.86,0.266],[3.04017,52.98,0.264],[3.05904,53.22,0.264],[3.07783,53.33,0.264],[3.09658,53.33,0.266],[3.11529,53.33,0.267],[3.13404,53.1,0.269],[3.15287,52.86,0.272],[3.17179,52.52,0.275],[3.19083,52.06,0.279],[3.21004,51.61,0.283],[3.22942,51.06,0.287],[3.249,50.53,0.291],[3.26879,50.0,0.293],[3.28879,49.48,0.293],[3.309,48.98,0.289],[3.32942,48.48,0.282],[3.35004,47.9,0.27],[3.37092,47.34,0.256],[3.39204,46.69,0.239],[3.41346,46.15,0.223],[3.43513,45.45,0.209],[3.45713,45.03,0.198],[3.47933,44.53,0.191],[3.50179,43.96,0.19],[3.52454,43.48,0.192],[3.54754,42.93,0.196],[3.57083,42.33,0.199],[3.59446,41.88,0.2],[3.61833,41.45,0.197],[3.64246,40.89,0.19],[3.66692,40.34,0.18],[3.69171,39.74,0.169],[3.71687,39.15,0.158],[3.74242,38.59,0.147],[3.76833,38.1,0.138],[3.79458,37.68,0.13],[3.82112,37.21,0.124],[3.848,36.7,0.119],[3.87525,36.25,0.114],[3.90283,35.87,0.109],[3.93071,35.66,0.105],[3.95875,35.4,0.101],[3.987,35.19,0.098],[4.01542,35.19,0.096],[4.04396,35.19,0.095],[4.0725,35.29,0.095],[4.10083,35.5,0.096],[4.129,35.77,0.098],[4.15683,35.87,0.099],[4.18479,35.87,0.101],[4.21267,35.77,0.101],[4.2405,35.61,0.102],[4.26858,35.35,0.103],[4.29688,35.19,0.104],[4.32542,35.04,0.106],[4.354,35.04,0.108],[4.38242,35.14,0.109],[4.411,35.14,0.11],[4.43946,35.14,0.11],[4.46788,35.14,0.11],[4.49633,34.99,0.109],[4.525,34.88,0.109],[4.55358,34.58,0.109],[4.5825,34.58,0.111],[4.61142,34.33,0.115],[4.64054,34.29,0.118],[4.66971,34.19,0.121],[4.699,34.14,0.122],[4.72825,33.99,0.122],[4.75767,33.85,0.121],[4.78721,33.76,0.119],[4.81683,33.66,0.116],[4.84654,33.38,0.112],[4.8765,33.15,0.109],[4.90671,33.1,0.105],[4.93687,32.88,0.103],[4.96729,32.7,0.1],[4.99787,32.52,0.097],[5.02862,32.48,0.095],[5.05942,32.21,0.092],[5.09046,32.13,0.089],[5.12158,31.87,0.085],[5.15296,31.66,0.081],[5.18454,31.45,0.077],[5.21633,31.13,0.073],[5.24846,30.89,0.07],[5.28083,30.73,0.068],[5.31337,30.57,0.068],[5.34608,30.38,0.069],[5.379,30.19,0.069],[5.41212,29.85,0.07],[5.44562,29.38,0.07],[5.47967,29.13,0.068],[5.514,28.85,0.065],[5.54867,28.5,0.06],[5.58375,28.17,0.054],[5.61925,27.52,0.049],[5.65558,27.37,0.044],[5.69212,27.06,0.04],[5.72908,26.86,0.037],[5.76658,26.67,0.035],[5.80454,26.67,0.034]] },
    audi: { name: 'Audi', file: 'fx/eng_audi.wav', on: [[0.12, 1.02], [1.5, 3.22]], off: null, mk: [[0.1,26.03,0.2],[0.13996,26.39,0.209],[0.17838,26.76,0.212],[0.21575,27.49,0.213],[0.25212,27.97,0.217],[0.28787,28.78,0.224],[0.32262,29.48,0.226],[0.35654,30.19,0.223],[0.38967,30.93,0.216],[0.422,31.7,0.211],[0.45354,32.26,0.214],[0.48454,32.88,0.224],[0.51496,33.38,0.236],[0.54492,33.8,0.245],[0.5745,34.43,0.249],[0.60354,35.09,0.248],[0.63204,35.56,0.243],[0.66017,36.14,0.237],[0.68783,36.7,0.235],[0.71508,37.21,0.238],[0.74196,37.56,0.245],[0.76858,37.97,0.253],[0.79492,38.34,0.259],[0.821,38.83,0.264],[0.84675,39.28,0.265],[0.87221,39.74,0.264],[0.89738,40.27,0.263],[0.92221,40.82,0.259],[0.94671,40.96,0.255],[0.97108,40.96,0.251],[0.9955,40.96,0.246],[1.01983,40.4,0.242],[1.04458,40.2,0.239],[1.06983,39.6,0.234],[1.09471,38.96,0.23],[1.12037,37.91,0.228],[1.14675,36.7,0.228],[1.174,35.14,0.231],[1.20246,33.8,0.233],[1.23204,32.79,0.23],[1.26254,31.87,0.226],[1.29392,30.89,0.222],[1.32629,30.04,0.22],[1.35958,29.67,0.219],[1.39329,29.41,0.225],[1.42729,29.16,0.234],[1.46158,28.95,0.242],[1.49612,28.95,0.245],[1.53087,28.95,0.246],[1.56563,28.95,0.246],[1.60017,29.38,0.247],[1.63421,29.7,0.247],[1.66787,30.0,0.244],[1.70121,30.26,0.239],[1.73425,30.69,0.23],[1.76683,30.93,0.22],[1.79917,31.25,0.214],[1.83117,31.5,0.215],[1.86292,31.75,0.224],[1.89442,32.04,0.238],[1.92562,32.35,0.253],[1.95654,32.52,0.267],[1.98729,32.74,0.278],[2.01783,33.06,0.284],[2.04808,33.2,0.286],[2.07821,33.47,0.284],[2.10808,33.8,0.278],[2.13767,34.09,0.272],[2.167,34.29,0.265],[2.19617,34.53,0.259],[2.22512,34.78,0.255],[2.25387,34.93,0.252],[2.2825,35.19,0.251],[2.31092,35.4,0.25],[2.33917,35.61,0.252],[2.36725,35.87,0.252],[2.39513,35.98,0.249],[2.42292,36.25,0.245],[2.4505,36.64,0.243],[2.47779,36.87,0.243],[2.50492,36.92,0.242],[2.532,37.09,0.244],[2.55896,37.33,0.249],[2.58575,37.68,0.255],[2.61229,37.8,0.26],[2.63875,37.85,0.264],[2.66517,38.16,0.268],[2.69137,38.28,0.272],[2.7175,38.46,0.276],[2.7435,38.59,0.276],[2.76942,39.02,0.272],[2.79504,39.22,0.267],[2.82054,39.34,0.255],[2.84596,39.47,0.242],[2.87129,39.67,0.228],[2.8965,39.67,0.213],[2.92146,40.0,0.204],[2.94667,40.07,0.2],[2.97167,40.54,0.201],[2.99621,40.54,0.207],[3.02088,40.68,0.215],[3.04554,40.68,0.223],[3.07012,41.03,0.23],[3.0945,41.31,0.238],[3.11871,41.38,0.243],[3.14288,41.38,0.246],[3.16692,41.38,0.248],[3.19092,40.96,0.246],[3.21542,40.89,0.241],[3.23983,40.82,0.237],[3.2645,40.82,0.233]] },
  };
  // 차 안 녹음(fx/eng_cabin.wav)의 회전수 — 줄 간격(회전수/60)을 0.1초마다 따라가며 잰 것. 21.6초부터는 공회전(약 870rpm)
  const CABIN = [[0.02,886],[0.12,894],[0.22,900],[0.32,907],[0.42,915],[0.52,925],[0.62,930],[0.72,939],[0.82,946],[0.92,954],[1.02,960],[1.12,968],[1.22,975],[1.32,983],[1.42,993],[1.52,1002],[1.62,1011],[1.72,1016],[1.82,1022],[1.92,1026],[2.02,1031],[2.12,1037],[2.22,1037],[2.32,1038],[2.42,1041],[2.52,1041],[2.62,1036],[2.72,1036],[2.82,1031],[2.92,1027],[3.02,1022],[3.12,1021],[3.22,1020],[3.32,1016],[3.42,1015],[3.52,1012],[3.62,1009],[3.72,1008],[3.82,1010],[3.92,1008],[4.02,1009],[4.12,1008],[4.22,1009],[4.32,1012],[4.42,1013],[4.52,1016],[4.62,1016],[4.72,1018],[4.82,1019],[4.92,1019],[5.02,1020],[5.12,1023],[5.22,1027],[5.32,1028],[5.42,1029],[5.52,1036],[5.62,1038],[5.72,1043],[5.82,1049],[5.92,1051],[6.02,1056],[6.12,1062],[6.22,1068],[6.32,1076],[6.42,1080],[6.52,1086],[6.62,1094],[6.72,1102],[6.82,1112],[6.92,1121],[7.02,1130],[7.12,1145],[7.22,1157],[7.32,1170],[7.42,1179],[7.52,1193],[7.62,1205],[7.72,1217],[7.82,1228],[7.92,1239],[8.02,1249],[8.12,1260],[8.22,1269],[8.32,1277],[8.42,1283],[8.52,1290],[8.62,1290],[8.72,1288],[8.82,1283],[8.92,1277],[9.02,1272],[9.12,1263],[9.22,1258],[9.32,1254],[9.42,1253],[9.52,1250],[9.62,1248],[9.72,1248],[9.82,1245],[9.92,1245],[10.02,1248],[10.12,1248],[10.22,1248],[10.32,1248],[10.42,1249],[10.52,1250],[10.62,1253],[10.72,1259],[10.82,1260],[10.92,1262],[11.02,1267],[11.12,1272],[11.22,1278],[11.32,1288],[11.42,1296],[11.52,1306],[11.62,1317],[11.72,1326],[11.82,1331],[11.92,1337],[12.02,1344],[12.12,1352],[12.22,1361],[12.32,1369],[12.42,1375],[12.52,1382],[12.62,1389],[12.72,1391],[12.82,1397],[12.92,1404],[13.02,1408],[13.12,1414],[13.22,1421],[13.32,1428],[13.42,1438],[13.52,1448],[13.62,1460],[13.72,1470],[13.82,1483],[13.92,1496],[14.02,1507],[14.12,1516],[14.22,1527],[14.32,1536],[14.42,1547],[14.52,1559],[14.62,1571],[14.72,1584],[14.82,1600],[14.92,1611],[15.02,1619],[15.12,1622],[15.22,1614],[15.32,1605],[15.42,1595],[15.52,1586],[15.62,1578],[15.72,1565],[15.82,1554],[15.92,1543],[16.02,1531],[16.12,1519],[16.22,1510],[16.32,1496],[16.42,1486],[16.52,1478],[16.62,1477],[16.72,1477],[16.82,1477],[16.92,1475],[17.02,1475],[17.12,1475],[17.22,1477],[17.32,1480],[17.42,1480],[17.52,1484],[17.62,1483],[17.72,1484],[17.82,1486],[17.92,1486],[18.02,1487],[18.12,1490],[18.22,1489],[18.32,1492],[18.42,1490],[18.52,1490],[18.62,1493],[18.72,1493],[18.82,1491],[18.92,1493],[19.02,1493],[19.12,1494],[19.22,1494],[19.32,1493],[19.42,1493],[19.52,1494],[19.62,1496],[19.72,1497],[19.82,1497],[19.92,1497],[20.02,1500],[20.12,1500],[20.22,1502],[20.32,1502],[20.42,1500],[20.52,1457],[20.57,1418]];
  // 녹음 파일들. pts = [초, 그 자리의 실제 회전수] (사이는 곧게 이음)
  const SRCS = {
    urus: { file: MK.urus.file, pts: MK.urus.mk.map((m) => [m[0], m[1] * 60]) },
    audi: { file: MK.audi.file, pts: MK.audi.mk.map((m) => [m[0], m[1] * 60]) },
    lo: { file: 'fx/eng_idle_lo.wav', pts: [[0, 720]] },     // Dodge Charger V8 공회전
    hi: { file: 'fx/eng_idle_hi.wav', pts: [[0, 1200]] },    // Plymouth Barracuda V8 시동 뒤 빠른 공회전
    cabin: { file: 'fx/eng_cabin.wav', pts: CABIN.concat([[21.6, 870], [24.7, 870]]) },
  };
  // 엔진 = 녹음 대목들 [녹음, 처음 초, 끝 초, 쓰는 때(1 살살 · 2 확 밟을 때 · 3 둘 다), 덜 고르는 정도]
  //   낮은 회전수와 살살은 V8 공회전 녹음, 확 밟을 때만 가속 녹음(앙칼진 소리).
  //   살살 · 발 뗐을 때 Urus 발 뗀 대목 · Audi 대목은 덜 고른다(0.55): 공회전 녹음을 1.7배(약 2,000rpm)까지 빨리 트는 쪽이 먼저 —
  //   그보다 높을 때(확 밟은 뒤 발 뗌)만 그 대목으로. 정속 100 에서도(스포츠도) 둥둥 하는 공회전 소리
  const IDLES = [['lo', 0, 99, 3, 0], ['hi', 0, 99, 3, 0]];
  const ENGS = {
    urus: { name: 'Urus', note: '우루스 V8 · 낮은 rpm은 V8 공회전', zones: IDLES.concat([['urus', 3.31, 5.7, 1, 0.55], ['urus', 0.13, 3.01, 2, 0]]) },
    audi: { name: 'Audi', note: '아우디 V8 · 낮은 rpm은 V8 공회전',
      zones: IDLES.concat([['audi', 0.12, 1.02, 1, 0.55], ['audi', 1.5, 3.22, 1, 0.55], ['audi', 0.12, 1.02, 2, 0], ['audi', 1.5, 3.22, 2, 0]]) },
    // 차 안 녹음은 890~1,620rpm 뿐 — 가상 회전수를 눌러 담는다(750 → 870, 1,800 → 1,350, 4,300 → 2,080: 녹음을 1.3배 넘게 빨리 틀지 않게)
    cabin: { name: '차 안', note: '차 안에서 녹음한 주행 소리', zones: [['cabin', 0.05, 20.3, 3, 0], ['cabin', 22.2, 24.6, 3, 0]], map: (r) => 870 * Math.pow(r / IDLE, 0.5) },
  };
  const ENG_KEYS = Object.keys(ENGS);
  for (const k of Object.keys(SRCS)) Object.assign(SRCS[k], { key: k, buf: null, r: null, g: null, err: false, loading: false });
  for (const key of ENG_KEYS) { const e = ENGS[key]; e.key = key; e.srcs = [...new Set(e.zones.map((z) => z[0]))]; }
  const ready = (e) => e.srcs.every((k) => SRCS[k].r);
  const failed = (e) => e.srcs.some((k) => SRCS[k].err);
  // 지금 엔진: 주소의 eng(…/911/?eng=audi) → 지난번에 고른 것 → urus
  let EN = ENGS[Q.get('eng')] || ENGS[ls.get('fx911eng')] || ENGS.urus;
  // 회전수 · 밟는 세기 → 녹음에서 찾을 회전수(r), 크기(g). 확 밟을 때(hard)만 가속 대목으로 — 0.6 넘으면 들어가고 0.42 아래로 내려오면 나온다
  const hardOf = (was, load) => (was ? load > 0.42 : load > 0.6);
  const voice = (e, rpm, load) => ({ r: e.map ? e.map(rpm) : rpm, g: 0.5 + 0.5 * Math.pow(load, 1.1) });

  // 받은 녹음마다 한 번: 10ms 마다 그 자리의 회전수(r)와 크기 맞춤(g)
  const DT = 0.01;
  function prep(s) {
    const d = s.buf.getChannelData(0), sr = s.buf.sampleRate, n = Math.ceil(d.length / sr / DT) + 2, P = s.pts;
    const r = new Float32Array(n), g = new Float32Array(n);
    let k = 0;
    for (let i = 0; i < n; i++) {
      const t = i * DT;
      while (k < P.length - 2 && P[k + 1][0] <= t) k++;
      const a = P[k], b = P[k + 1] || a, u = b === a ? 0 : clamp((t - a[0]) / (b[0] - a[0]), 0, 1);
      r[i] = a[1] + u * (b[1] - a[1]);
    }
    // 크기 맞춤: 0.4초 창의 크기로 나눈다 — 맥동(한 번에 0.05~0.2초)은 그대로 두고, 녹음 안에서 커졌다 작아지는 큰 흐름만 고르게
    const c = new Float64Array(d.length + 1);
    for (let i = 0; i < d.length; i++) c[i + 1] = c[i] + d[i] * d[i];
    const hw = Math.round(0.2 * sr);
    for (let i = 0; i < n; i++) {
      const m = Math.round(i * DT * sr), a = clamp(m - hw, 0, d.length), b = clamp(m + hw, 0, d.length);
      g[i] = clamp(0.25 / Math.max(b > a ? Math.sqrt((c[b] - c[a]) / (b - a)) : 0, 1e-4), 0.2, 8);
    }
    s.r = r; s.g = g;
  }
  const engMsg = (e) => ({ type: 'eng',
    src: e.srcs.map((k) => { const s = SRCS[k]; return { d: s.buf.getChannelData(0), sr: s.buf.sampleRate, r: s.r, g: s.g }; }),
    zones: e.zones.map((z) => [e.srcs.indexOf(z[0]), z[1], z[2], z[3], z[4] || 0]) });

  // ---------- 녹음 잇기 (소리 쪽 AudioWorklet 에서 · 없으면 화면 쪽 ScriptProcessor 에서 같은 코드로) ----------
  //   한 번에 한 자리를 테이프처럼 이어 읽는다. 읽는 빠르기 = 목표 회전수 ÷ 그 자리 녹음의 회전수 (녹음 안의 음높이 변화를 상쇄)
  //   빠르기가 0.8~1.25배를 벗어나 더 맞는 자리가 있거나, 대목 끝이거나, 1.2~3.5초 지났거나, 살살 ↔ 확 이 바뀌면 다른 자리로 0.12초 동안 겹쳐 넘어간다.
  //   넘어갈 자리는 한 주기(크랭크 두 바퀴) 안에서 지금 소리와 가장 닮게(상관) 맞춘다 — 닮았으면 크기 합이 1, 덜 닮았으면 힘의 합이 1 이 되게 겹친다
  const CORE = `
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const DT = 0.01, QB = Math.log(1.25), RMIN = 0.6, RMAX = 1.9, XF = 0.12;
class Core {
  constructor(sr) { this.sr = sr; this.e = null; this.c = []; this.h = []; this.cool = 0; this.grains = 0; this.jumps = 0; }
  setEng(d) {
    for (const s of d.src) s.dur = s.d.length / s.sr;
    this.e = d; this.h = []; this.c = [];
    for (const [si, a0, b0, mask, pen] of d.zones) {
      const s = d.src[si], a = Math.max(0.02, a0), b = Math.min(s.dur - 0.05, b0);
      for (let t = a; t < b - 0.45; t += 0.02) this.c.push({ s: si, t, r: this.at(s.r, t), end: b, mask, pen });
    }
  }
  at(arr, t) { const x = t / DT, i = clamp(x | 0, 0, arr.length - 2), u = clamp(x - i, 0, 1); return arr[i] + u * (arr[i + 1] - arr[i]); }
  smp(d, p) { const j = p | 0; return j < 0 || j + 1 >= d.length ? 0 : d[j] + (d[j + 1] - d[j]) * (p - j); }
  inc(h, R) { const s = this.e.src[h.s]; return clamp(R / this.at(s.r, h.p / s.sr), RMIN, RMAX) * s.sr / this.sr; }
  // 자리의 값: 빠르기가 1 에서 먼 정도 + 그 대목을 덜 고르는 정도
  cost(x, R) { return Math.abs(Math.log(R / x.r)) + x.pen; }
  best(R, bit) { let b = 9; for (const x of this.c) if (x.mask & bit) b = Math.min(b, this.cost(x, R)); return b; }
  choose(R, bit, avoid) {
    const m = this.best(R, bit);
    let pool = [];
    for (let tol = 0.03; tol < 0.4; tol *= 1.6) {
      pool = this.c.filter((x) => (x.mask & bit) && this.cost(x, R) <= m + tol && !(avoid && x.s === avoid.s && Math.abs(x.t - avoid.t) < 0.25));
      if (pool.length >= 4) break;
    }
    if (!pool.length) pool = this.c.filter((x) => (x.mask & bit) && this.cost(x, R) <= m + 1e-6);
    return pool[(Math.random() * pool.length) | 0];
  }
  align(old, x, R) {
    const so = this.e.src[old.s], sn = this.e.src[x.s], io = this.inc(old, R), rn = clamp(R / x.r, RMIN, RMAX) * sn.sr / this.sr;
    const W = Math.min(2048, Math.round(0.03 * this.sr)), y = new Float32Array(W), go = this.at(so.g, old.p / so.sr);
    for (let k = 0; k < W; k++) y[k] = this.smp(so.d, old.p + k * io) * go;
    const p0 = x.t * sn.sr, Lc = Math.round(sn.sr * 120 / x.r), cs = Math.max(1, (Lc / 96) | 0);
    const corr = (o, st) => { let xy = 0, xx = 0, yy = 0; for (let k = 0; k < W; k += st) { const v = this.smp(sn.d, p0 + o + k * rn); xy += v * y[k]; xx += v * v; yy += y[k] * y[k]; } return xy / Math.sqrt(xx * yy + 1e-12); };
    let bo = 0, bc = -2;
    for (let o = 0; o < Lc; o += cs) { const v = corr(o, 4); if (v > bc) { bc = v; bo = o; } }
    const o0 = bo; bc = -2;
    for (let o = Math.max(0, o0 - cs); o <= o0 + cs; o++) { const v = corr(o, 1); if (v > bc) { bc = v; bo = o; } }
    return { p: p0 + bo, corr: bc };
  }
  start(R, bit, old) {
    const x = this.choose(R, bit, old ? { s: old.s, t: old.p / this.e.src[old.s].sr } : null);
    if (!x) return;
    let p = x.t * this.e.src[x.s].sr, ep = true;
    const F = Math.round((old ? XF : 0.04) * this.sr);
    if (old) {
      const a = this.align(old, x, R);
      p = a.p; ep = a.corr < 0.6;
      old.kind = 2; old.u = 0; old.du = 1 / F; old.ep = ep;
      this.jumps++;
    }
    this.h.push({ s: x.s, p, end: x.end, mask: x.mask, pen: x.pen, kind: 1, u: 0, du: 1 / F, ep, age: 0, life: (1.2 + Math.random() * 2.3) * this.sr });
    while (this.h.length > 4) this.h.shift();
    this.grains++;
  }
  run(out, R, g, hard) {
    const N = out.length; out.fill(0);
    if (!this.e || !this.c.length) return;
    const bit = hard ? 2 : 1;
    let lead = null;
    for (const h of this.h) if (h.kind !== 2) lead = h;
    if (!lead) this.start(R, bit, null);
    else if (lead.kind === 0) {
      const s = this.e.src[lead.s], t = lead.p / s.sr;
      let go = !(lead.mask & bit) || t + XF * RMAX + 0.05 >= lead.end || lead.age > lead.life;
      if (!go && this.cool <= 0) {
        const q = Math.abs(Math.log(R / this.at(s.r, t))) + lead.pen;
        if (q > QB) { if (this.best(R, bit) < q - 0.04) go = true; else this.cool = 0.25 * this.sr; }
      }
      if (go) this.start(R, bit, lead);
    }
    this.cool -= N;
    for (let i = this.h.length - 1; i >= 0; i--) {
      const h = this.h[i], s = this.e.src[h.s], d = s.d, inc = this.inc(h, R), ga = g * this.at(s.g, h.p / s.sr);
      for (let k = 0; k < N; k++) {
        let w = 1;
        if (h.kind) {
          h.u = Math.min(1, h.u + h.du);
          const x = h.kind === 1 ? h.u : 1 - h.u;
          w = h.ep ? Math.sin(x * 1.5707963) : 0.5 - 0.5 * Math.cos(x * 3.1415927);
        }
        const j = h.p | 0;
        if (j + 1 < d.length) out[k] += ga * w * (d[j] + (d[j + 1] - d[j]) * (h.p - j));
        h.p += inc;
      }
      h.age += N;
      if (h.kind === 1 && h.u >= 1) h.kind = 0;
      if ((h.kind === 2 && h.u >= 1) || h.p >= d.length - 2) this.h.splice(i, 1);
    }
  }
}`;
  const WORKLET = CORE + `
class Fx911Eng extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'r', defaultValue: 750, minValue: 300, maxValue: 9000, automationRate: 'k-rate' },
      { name: 'g', defaultValue: 0, minValue: 0, maxValue: 8, automationRate: 'k-rate' },
      { name: 'm', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
    ];
  }
  constructor(o) {
    super();
    this.c = new Core(sampleRate);
    this.port.onmessage = (ev) => {
      const d = ev.data;
      if (d.type === 'eng') this.c.setEng(d);
      else if (d.type === 'stat') this.port.postMessage({ type: 'stat', grains: this.c.grains, jumps: this.c.jumps });
    };
    if (o && o.processorOptions && o.processorOptions.eng) this.c.setEng(o.processorOptions.eng);
  }
  process(inputs, outputs, P) { this.c.run(outputs[0][0], P.r[0], P.g[0], P.m[0] > 0.5); return true; }
}
registerProcessor('fx911-eng', Fx911Eng);
`;
  let wURL = null;
  const workletURL = () => wURL || (wURL = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' })));
  const newNode = (c, eng) => new AudioWorkletNode(c, 'fx911-eng', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [1],
    processorOptions: eng && ready(eng) ? { eng: engMsg(eng) } : {} });

  // ---------- 음색 (차 안 소리) ----------
  //   녹음: 앙칼진(2kHz) → 높은 소리 깎기(두 번) → 으르렁(420Hz) → 200Hz 아래 올리기(차 안처럼) → 크기.
  //   살살 · 정속은 높은 소리를 많이 깎아 둥글고 낮게(일반 700Hz 위), 앙칼짐 · 으르렁은 확 밟을 때(0.55 넘게)만
  function chain(c, dest) {
    const rec = c.createGain(), sn = c.createBiquadFilter(), lp1 = c.createBiquadFilter(), lp2 = c.createBiquadFilter(), gr = c.createBiquadFilter(), rg = c.createGain();
    sn.type = 'peaking'; sn.frequency.value = 2000; sn.Q.value = 1; sn.gain.value = 0;
    lp1.type = 'lowpass'; lp2.type = 'lowpass'; lp1.Q.value = 0.5; lp2.Q.value = 0.7; lp1.frequency.value = MD.lp[0]; lp2.frequency.value = MD.lp[0] * 1.15;
    gr.type = 'peaking'; gr.frequency.value = 420; gr.Q.value = 0.9; gr.gain.value = 0;
    rg.gain.value = 0.75;
    const bd = c.createBiquadFilter();
    bd.type = 'lowshelf'; bd.frequency.value = 200; bd.gain.value = MD.body;
    rec.connect(sn); sn.connect(lp1); lp1.connect(lp2); lp2.connect(gr); gr.connect(bd); bd.connect(rg); rg.connect(dest);
    const set = (t, load, k, tc) => {
      const b = smooth((load - 0.55) / 0.35), fq = MD.lp[0] + (MD.lp[1] - MD.lp[0]) * b + 300 * k, x = tc || 0.06;
      lp1.frequency.setTargetAtTime(fq, t, x); lp2.frequency.setTargetAtTime(fq * 1.15, t, x);
      sn.gain.setTargetAtTime(MD.snarl * b, t, x);
      gr.gain.setTargetAtTime(MD.growl * b, t, x);
      rg.gain.setTargetAtTime(0.75 + 0.4 * b, t, x);
      bd.gain.setTargetAtTime(MD.body, t, x);
    };
    return { rec, set };
  }

  let ctx = null, G = null, W = null, FB = null;   // FB: AudioWorklet 이 없을 때 화면 쪽 ScriptProcessor { core, node, r, g, m }
  function sendEng() {
    if (!ready(EN)) return;
    const m = engMsg(EN);
    if (W) W.port.postMessage(m);
    if (FB) FB.core.setEng(m);
  }
  // 소리 파일 받기 (녹음마다 한 번)
  function loadSrc(s) {
    if (!ctx || s.r || s.err || s.loading) return;
    s.loading = true;
    fetch(s.file).then((r) => { if (!r.ok) throw new Error('http ' + r.status); return r.arrayBuffer(); })
      .then((ab) => ctx.decodeAudioData(ab)).then((b) => { s.buf = b; prep(s); s.loading = false; if (EN.srcs.includes(s.key) && ready(EN)) sendEng(); paint(); })
      .catch(() => { s.err = true; s.loading = false; paint(); });
  }
  const load = (e) => { for (const k of e.srcs) loadSrc(SRCS[k]); };
  function useEngine(key) {
    if (!ENGS[key]) return;
    EN = ENGS[key]; ls.set('fx911eng', key);
    load(EN); sendEng();
    paint(true);
  }
  function useMode(key) {
    if (!MODES[key]) return;
    MD = MODES[key]; ls.set('fx911mode', key); S.shiftAt = 0;
    paint(true);
  }
  function setVol(v) { S.vol = clamp(v | 0, 0, 3); ls.set('fx911vol', String(S.vol)); paint(true); }
  function build() {
    try { ctx = new AC({ latencyHint: 'playback' }); } catch (e) { ctx = new AC(); }   // 큰 소리 버퍼: 차 컴퓨터가 바빠도 비지 않게
    const master = ctx.createGain(); master.gain.value = 0;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.ratio.value = 5; comp.attack.value = 0.004; comp.release.value = 0.2;
    const out = ctx.createGain(); out.gain.value = 0.8;
    const an = ctx.createAnalyser(); an.fftSize = 8192;
    // 맨 끝: 부드럽게 눌러 주기 — 압축기가 못 잡은 순간 봉우리(스포츠 · 크게 · 확 가속)가 1 을 넘어 찢어지지 않게. 0.5 아래는 거의 그대로
    const pre = ctx.createGain(), sat = ctx.createWaveShaper(), cv = new Float32Array(1025);
    for (let i = 0; i < cv.length; i++) cv[i] = Math.tanh(4 * i / (cv.length - 1) - 2);
    pre.gain.value = 0.5; sat.curve = cv; sat.oversample = '2x';
    master.connect(comp); comp.connect(out); out.connect(pre); pre.connect(sat); sat.connect(an); an.connect(ctx.destination);
    const engBus = ctx.createGain(); engBus.gain.value = 1; engBus.connect(master);
    G = { master, an, engBus, ch: chain(ctx, engBus) };
    load(EN);
    const fallback = () => {
      W = null; S.path = 'script';
      try {
        const core = new (new Function(CORE + '\nreturn Core;')())(ctx.sampleRate), node = ctx.createScriptProcessor(4096, 1, 1);
        FB = { core, node, r: IDLE, g: 0, m: false };
        node.onaudioprocess = (ev) => FB.core.run(ev.outputBuffer.getChannelData(0), FB.r, FB.g, FB.m);
        node.connect(G.ch.rec);
        sendEng();
      } catch (e) { S.path = 'none'; }
    };
    if (ctx.audioWorklet && window.AudioWorkletNode) {
      S.path = 'worklet…';
      ctx.audioWorklet.addModule(workletURL()).then(() => {
        W = newNode(ctx, EN);
        W.connect(G.ch.rec);
        W.port.onmessage = (ev) => { if (ev.data && ev.data.type === 'stat') { S.grains = ev.data.grains; S.jumps = ev.data.jumps; } };
        S.path = 'worklet';
      }).catch(fallback);
    } else fallback();
  }

  const rpmIn = (gear, kmh) => kmh / KPH[gear] * 1000;
  const cruiseRpm = (v) => (800 + 1000 * Math.pow(v / 100, 0.8)) * MD.cruise;   // 일반: 시속 50 → 1,370 · 100 → 1,800 · 150 → 2,180 (스포츠는 1.1배)
  function shift(to, now, blip) {
    S.gear = to; S.shiftAt = now; S.shifts++;
    if (blip) S.blipUntil = now + 0.16;       // 밟으면서 내려 변속(킥다운): 잠깐 힘을 실어 준다
    else S.cutUntil = now + 0.09;             // 올려 변속: 아주 짧게 힘이 끊김
  }

  function tick() {
    const wall = Date.now() / 1000, dt = clamp(wall - (S.tickAt || wall), 0.005, 0.25);
    S.tickAt = wall;
    // 앱 속도는 1초에 한 번쯤 온다 — 그 사이를 부드럽게 잇는다
    S.kmh += (S.tgt - S.kmh) * Math.min(1, dt * 2.2);
    if (S.tgt < 1 && S.kmh < 1.5) S.kmh = 0;
    const moving = S.kmh >= 1;
    if (moving) S.stillSince = 0; else if (!S.stillSince) S.stillSince = wall;

    // 가속 페달 어림: 정속에 필요한 만큼 + 가속도(1초에 시속 4km 씩 살살 올리면 0.45쯤, 12km 넘게 확 올리면 1). 뚜렷이 줄고 있으면 발을 뗀 것(0)
    let thr = S.acc < -1.2 ? 0 : clamp(0.1 + S.kmh / 520 + S.acc / 13, 0, 1);
    if (!moving) thr = 0;
    S.thr = thr;
    const blip = wall < S.blipUntil;

    // 변속: 발을 떼고 줄어들면 내려 변속(엔진 브레이크). 발을 뗀 동안은 올려 변속하지 않는다
    let rpm = moving ? rpmIn(S.gear, S.kmh) : IDLE;
    if (moving && wall - S.shiftAt > 0.6) {
      // 같은 속도로 달릴 때의 회전수는 cruiseRpm(속도) 둘레(0.8~1.08배) — 속도가 오르면 소리도 높아진다. 정속에서 높은 단에 머물러 rpm 이 높게 들리지 않게 위쪽을 좁게
      //   살살(밟는 정도 0.3~0.5)은 up0(일반 1,500) 둘레에서 올려 변속 — 낮은 데서 천천히 올라가는 '두두두둥~'. 꾹 밟을수록 upMax 까지 끈다
      const cr = cruiseRpm(S.kmh);
      const up = thr === 0 ? RED + 1000 : Math.min(MD.upMax, Math.max(cr * 1.08, MD.up0 + Math.pow(clamp((thr - 0.3) / 0.7, 0, 1), MD.upPow || 2) * (MD.upMax - MD.up0)));
      const down = thr === 0 ? Math.max(MD.coast[0], cr * MD.coast[1]) : cr * 0.8;
      const lower = S.gear > 1 && (S.gear > 2 || S.kmh < 12) ? rpmIn(S.gear - 1, S.kmh) : 1e9;
      if (rpm > up && S.gear < TOP) shift(S.gear + 1, wall, false);
      else if (rpm < down && lower < 3400 + (MD.key === 'sport' ? 600 : 0)) shift(S.gear - 1, wall, false);   // 줄이며 내려 변속: 튀는 소리 없이 조용히
      else if (thr > 0.8 && rpm < MD.kick && lower < RED - 400) shift(S.gear - 1, wall, true);   // 킥다운
      rpm = rpmIn(S.gear, S.kmh);
    }
    if (S.gear === 1) rpm = Math.max(rpm, IDLE + thr * 1200);   // 출발: 클러치가 미끄러지는 동안
    rpm = clamp(rpm, IDLE, RED);
    S.rpm += (rpm - S.rpm) * Math.min(1, dt * (rpm > S.rpm ? 3 + 5 * thr : 5));   // 변속 때 음높이가 뚝 끊기지 않고 미끄러지듯 · 살살 밟으면 천천히 올라가게
    const want = wall < S.cutUntil ? 0 : blip ? Math.max(thr, 0.55) : thr;
    S.load += (want - S.load) * Math.min(1, dt * (want > S.load ? 9 : 5));

    if (!ctx || !G || ctx.state !== 'running') return paint();
    // 안내 음성이 나오는 동안은 줄인다
    if (window.speechSynthesis && speechSynthesis.speaking) S.duckUntil = Math.max(S.duckUntil, wall + 0.4);
    const duck = wall < S.duckUntil ? 0.28 : 1;
    // 오래 서 있으면(20초) 공회전 소리도 서서히 끈다
    const rest = !moving && S.stillSince && wall - S.stillSince > 20 ? 0 : 1;
    const t = ctx.currentTime;
    if (ready(EN)) {
      // 회전수를 일부러 흔들지 않는다 — 흔들림은 녹음에 있는 그대로
      const v = voice(EN, S.rpm, S.load);
      S.hard = hardOf(S.hard, S.load) ? 1 : 0;
      if (W) {
        const P = W.parameters;
        P.get('r').setTargetAtTime(v.r, t, 0.03); P.get('g').setTargetAtTime(v.g, t, 0.03); P.get('m').setValueAtTime(S.hard, t);
      } else if (FB) { FB.r = v.r; FB.g = v.g; FB.m = !!S.hard; }
      G.ch.set(t, S.load, S.rpm / RED);
    }
    G.master.gain.setTargetAtTime(VOLS[S.vol] * MD.vol * duck * rest, t, duck < 1 ? 0.08 : 0.3);
    paint();
  }

  // ---------- '의견' 오른쪽 동그라미 '엔진' 단추 + 카드 창 ----------
  const CSS = `
  .fx911btn { position: relative; flex: none; width: 50px; height: 50px; padding: 0; margin: 0; border: 0; border-radius: 25px; cursor: pointer; pointer-events: auto;
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; font: inherit; letter-spacing: 0; -webkit-tap-highlight-color: transparent;
    background-color: var(--nv-glass, rgba(34, 37, 42, .74)); -webkit-backdrop-filter: var(--nv-blur); backdrop-filter: var(--nv-blur); color: var(--nv-fg, #f1f3f5);
    box-shadow: inset 0 0 0 1.5px rgba(139, 147, 161, .6), var(--nv-shadow, 0 2px 10px rgba(0, 0, 0, .3)); }
  .fx911btn svg { width: 22px; height: 22px; flex: none; }
  .fx911btn .fx-t { font-size: 10px; font-weight: 800; line-height: 1; letter-spacing: -.02em; white-space: nowrap; }
  .fx911btn .fx-dot { position: absolute; top: 6px; right: 8px; width: 7px; height: 7px; border-radius: 50%; background: #8b93a1; }
  .fx911btn.on .fx-dot { background: #03c75a; }
  .fx911btn.sport { color: #ff5a36; box-shadow: inset 0 0 0 1.5px rgba(255, 90, 54, .75), var(--nv-shadow, 0 2px 10px rgba(0, 0, 0, .3)); }
  .fx911btn:active { transform: scale(.96); }
  #app.tesla.fb-covered .fbcorner .fx911btn { pointer-events: none; }
  /* 앱의 'body:has(#app.tesla) .sheet-card button'(테두리 없음, 회색 바탕)보다 앞서도록 #fx911Sheet 로 */
  #fx911Sheet .sheet-card { width: min(470px, 100%); padding: 20px 22px; }
  #fx911Sheet .fx-head { display: flex; align-items: center; gap: 8px; }
  #fx911Sheet .fx-head h2 { margin: 0; }
  #fx911Sheet .fx-tag { font-size: 12px; font-weight: 800; line-height: 1; padding: 4px 8px; border-radius: 999px; background: rgba(255, 90, 54, .15); color: #ff5a36; }
  #fx911Sheet .fx-stat { margin: 8px 0 0; min-height: 20px; font-size: 14px; color: var(--muted); font-variant-numeric: tabular-nums; }
  #fx911Sheet .lbl { margin: 14px 0 8px; }
  #fx911Sheet .fx-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  #fx911Sheet .fx-grid.c3 { grid-template-columns: repeat(3, 1fr); }
  #fx911Sheet .sheet-card .fx-grid button.fx-opt { display: flex; flex-direction: column; align-items: flex-start; justify-content: center; gap: 4px; min-height: 64px; padding: 10px 14px;
    text-align: left; border: 2px solid transparent; }
  #fx911Sheet button.fx-opt b { font-size: 18px; font-weight: 800; }
  #fx911Sheet button.fx-opt small { font-size: 12.5px; line-height: 1.3; color: var(--muted); }
  #fx911Sheet .sheet-card .fx-grid button.fx-opt.sel { border-color: var(--accent); background: rgba(3, 199, 90, .14); }
  #fx911Sheet .sheet-card .fx-grid button.fx-opt.sel.sport { border-color: #ff5a36; background: rgba(255, 90, 54, .14); }
  #fx911Sheet .fx-seg { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
  #fx911Sheet .sheet-card .fx-seg button { min-height: 46px; padding: 0; font-weight: 700; }
  #fx911Sheet .sheet-card .fx-seg button.sel { background: var(--accent); color: #fff; }
  #fx911Sheet .row { margin-top: 18px; }
  #fx911Sheet .sheet-card .row button#fxRev.on { background: #ff5a36; color: #fff; }
  `;
  const ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M4.2 17.5a8.6 8.6 0 1 1 15.6 0"/><path d="M12 13.4l4.2-4.4"/><circle cx="12" cy="13.4" r="1.5" fill="currentColor" stroke="none"/><path d="M7.2 9.4l1 .7M12 6.6v1.2M16.8 9.4l-1 .7"/></svg>';
  let btn = null, sheet = null, lastStat = '';
  const $q = (s) => sheet && sheet.querySelector(s);
  function place() {
    if (!btn) return;
    const fw = document.querySelector('.fbcorner .fbwrap');
    if (fw && fw.parentNode && btn.previousElementSibling !== fw) { btn.style.cssText = ''; fw.parentNode.insertBefore(btn, fw.nextSibling); }
    else if (!fw && !btn.isConnected) { btn.style.cssText = 'position:fixed;left:140px;bottom:24px;z-index:990'; document.body.appendChild(btn); }
  }
  function statText() {
    if (failed(EN)) return EN.name + ' 소리 파일을 못 받았어요';
    if (!ctx || ctx.state !== 'running') return '화면을 한 번 누르면 소리가 나요';
    if (!ready(EN)) return EN.name + ' 소리를 받는 중이에요';
    if (S.vol === 0) return '소리 끔';
    return EN.name + ' · ' + MD.name + ' · ' + S.gear + '단 · ' + (Math.round(S.rpm / 100) * 100).toLocaleString('en-US') + ' rpm' + (S.rev ? ' · 시속 ' + Math.round(S.kmh) : '');
  }
  function paint(force) {
    if (btn) {
      btn.classList.toggle('sport', MD.key === 'sport');
      btn.classList.toggle('on', !!ctx && ctx.state === 'running' && S.vol > 0 && ready(EN));
      if (!btn.isConnected || (btn.previousElementSibling && !btn.previousElementSibling.classList.contains('fbwrap'))) place();
    }
    if (!sheet || sheet.hidden) return;
    const txt = statText();
    if (txt !== lastStat || force) { $q('#fxStat').textContent = txt; lastStat = txt; }
    if (!force) return;
    for (const b of sheet.querySelectorAll('[data-eng]')) b.classList.toggle('sel', b.dataset.eng === EN.key);
    for (const b of sheet.querySelectorAll('[data-mode]')) { b.classList.toggle('sel', b.dataset.mode === MD.key); b.classList.toggle('sport', b.dataset.mode === 'sport'); }
    for (const b of sheet.querySelectorAll('[data-vol]')) b.classList.toggle('sel', +b.dataset.vol === S.vol);
    const rv = $q('#fxRev'); rv.classList.toggle('on', !!S.rev); rv.textContent = S.rev ? '들어 보기 멈추기' : '세워 두고 들어 보기';
  }
  function openSheet() { sheet.hidden = false; lastStat = ''; paint(true); }
  function closeSheet() { sheet.hidden = true; }
  function startRev(on) {
    if (on) { if (!S.vol) setVol(1); S.rev = Date.now() / 1000; }
    else { S.rev = null; S.tgt = S.app; S.acc = 0; }   // 멈추면 앱이 준 지금 속도로
    paint(true);
  }
  function mount() {
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    btn = document.createElement('button');
    btn.type = 'button'; btn.id = 'fx911Btn'; btn.className = 'fx911btn';
    btn.setAttribute('aria-label', '엔진 소리 설정 (시험)');
    btn.innerHTML = ICON + '<span class="fx-t">엔진</span><i class="fx-dot" aria-hidden="true"></i>';
    btn.onclick = (ev) => { ev.stopPropagation(); unlock(); openSheet(); };
    sheet = document.createElement('div');
    sheet.id = 'fx911Sheet'; sheet.className = 'sheet fx911sheet'; sheet.hidden = true;
    const opt = (k, v, b, s) => '<button type="button" class="fx-opt" data-' + k + '="' + v + '"><b>' + b + '</b><small>' + s + '</small></button>';
    sheet.innerHTML = '<div class="sheet-card" role="dialog" aria-label="엔진 소리 설정 (시험)">' +
      '<div class="fx-head"><h2>엔진 소리</h2><span class="fx-tag">시험</span></div><p class="fx-stat" id="fxStat"></p>' +
      '<span class="lbl">차</span><div class="fx-grid c3">' + ENG_KEYS.map((k) => opt('eng', k, ENGS[k].name, ENGS[k].note)).join('') + '</div>' +
      '<span class="lbl">모드</span><div class="fx-grid">' + Object.keys(MODES).map((k) => opt('mode', k, MODES[k].name, MODES[k].note)).join('') + '</div>' +
      '<span class="lbl">소리 크기</span><div class="fx-seg">' + VOL_NAME.map((n, i) => '<button type="button" data-vol="' + i + '">' + n + '</button>').join('') + '</div>' +
      '<div class="row end"><button type="button" id="fxRev">세워 두고 들어 보기</button><button type="button" id="fxClose" class="primary">닫기</button></div></div>';
    sheet.addEventListener('click', (ev) => {
      ev.stopPropagation(); unlock();
      if (ev.target === sheet) return closeSheet();
      const b = ev.target.closest('button');
      if (!b) return;
      if (b.dataset.eng) useEngine(b.dataset.eng);
      else if (b.dataset.mode) useMode(b.dataset.mode);
      else if (b.dataset.vol != null) setVol(+b.dataset.vol);
      else if (b.id === 'fxRev') startRev(!S.rev);
      else if (b.id === 'fxClose') closeSheet();
    });
    document.body.appendChild(sheet);
    place();
    // '의견' 단추판은 앱이 처음에 만든다 — 아직이면 생길 때까지 기다린다
    if (!btn.previousElementSibling || !btn.previousElementSibling.classList.contains('fbwrap')) {
      const mo = new MutationObserver(() => { if (document.querySelector('.fbcorner .fbwrap')) { place(); mo.disconnect(); } });
      mo.observe(document.body, { childList: true, subtree: true });
      setTimeout(() => mo.disconnect(), 15000);
    }
    paint(true);
  }

  function unlock() {
    try {
      if (!ctx) build();
      if (ctx.state === 'suspended') ctx.resume();
      if (S.rev === 0) startRev(true);   // …?rev: 처음 누를 때 들어 보기 시작
    } catch (e) { /* 다음 누름에 */ }
  }
  for (const t of ['pointerup', 'touchend', 'click', 'keydown']) document.addEventListener(t, unlock, { passive: true, capture: true });
  try { build(); } catch (e) { ctx = null; G = null; }   // 브라우저가 이미 소리를 허락했으면 누르지 않아도 난다

  S.app = 0;
  function feed(kmh) {
    const now = Date.now() / 1000, v = Math.max(0, +kmh || 0);
    if (S.lastAt && now - S.lastAt < 5 && now - S.lastAt > 0.2) {
      const a = (v - S.lastKmh) / (now - S.lastAt);
      S.acc += (clamp(a, -25, 25) - S.acc) * 0.6;
    } else if (!S.lastAt || now - S.lastAt >= 5) S.acc = 0;
    if (now - S.lastAt > 0.2 || !S.lastAt) { S.lastKmh = v; S.lastAt = now; }
    S.tgt = v;
  }
  // 들어 보기: 달리지 않고 정해 둔 속도 흐름을 되풀이 — 살살 50 까지 → 정속 → 살살 100 까지 → 정속 → 줄였다가 확 가속 → 발 떼고 멈춤. [초, 시속]
  const REV = [[0, 0], [2, 0], [14, 50], [19, 50], [31, 100], [36, 100], [40, 60], [43, 60], [47.5, 118], [50, 116], [58, 0], [61, 0]];
  setInterval(() => {
    if (!S.rev) return;
    const t = (Date.now() / 1000 - S.rev) % REV[REV.length - 1][0];
    let k = 1;
    while (k < REV.length - 1 && REV[k][0] < t) k++;
    const a = REV[k - 1], b = REV[k];
    feed(a[1] + (b[1] - a[1]) * (t - a[0]) / (b[0] - a[0]));
  }, 250);

  window.__fx911 = {
    // 앱이 위치를 받을 때마다: 시속(km/h). 들어 보기 중에는 받지 않는다
    speed(kmh) { S.app = Math.max(0, +kmh || 0); if (!S.rev) feed(kmh); },
    // 안내 음성이 ms 동안 나온다 → 그동안 줄인다
    duck(ms) { S.duckUntil = Math.max(S.duckUntil, Date.now() / 1000 + Math.max(0, +ms || 0) / 1000 + 0.3); },
    state: S,
    get ctx() { return ctx; },
    get analyser() { return G && G.an; },
    get path() { return S.path; },
    feed, useEngine, useMode, setVol, open: () => openSheet(), close: () => closeSheet(),
    get eng() { return EN.name; },
    get mode() { return MD.key; },
    get ready() { return ready(EN); },
    stat() {
      if (W) W.port.postMessage({ type: 'stat' });
      else if (FB) { S.grains = FB.core.grains; S.jumps = FB.core.jumps; }
      return { grains: S.grains, jumps: S.jumps, path: S.path };
    },
    // 시험용: 소리 없이 한 번에 그려 본다(차에서와 같은 소리 쪽 녹음 잇기 · 음색). keys = [[초, 회전수, 밟는 정도 0~1], …] → Float32Array (스피커로 나가지 않는다)
    //   opt.mode = 'normal' | 'sport' (없으면 지금 모드), opt.rate = 표본 수
    async render(keys, opt) {
      opt = typeof opt === 'number' ? { rate: opt } : (opt || {});
      const rate = opt.rate || 48000, md = MD;
      if (opt.mode && MODES[opt.mode]) MD = MODES[opt.mode];
      try {
        const dur = keys[keys.length - 1][0], c = new OfflineAudioContext(1, Math.ceil(dur * rate), rate);
        await c.audioWorklet.addModule(workletURL());
        const node = newNode(c, EN), ch = chain(c, c.destination), P = node.parameters;
        node.connect(ch.rec);
        const at = (t) => { let k = 1; while (k < keys.length - 1 && keys[k][0] < t) k++; const a = keys[k - 1], b = keys[k], u = clamp((t - a[0]) / (b[0] - a[0]), 0, 1); return { rpm: a[1] + u * (b[1] - a[1]), load: a[2] + u * (b[2] - a[2]) }; };
        let hard = false;
        for (let t = 0; t < dur; t += 0.02) {
          const p = at(t), v = voice(EN, p.rpm, p.load);
          hard = hardOf(hard, p.load);
          P.get('r').setValueAtTime(v.r, t); P.get('g').setValueAtTime(v.g, t); P.get('m').setValueAtTime(hard ? 1 : 0, t);
          ch.set(t, p.load, p.rpm / RED, 0.02);
        }
        return (await c.startRendering()).getChannelData(0);
      } finally { MD = md; }
    },
  };
  setInterval(tick, 50);
  if (document.body) mount(); else document.addEventListener('DOMContentLoaded', mount);
})();
