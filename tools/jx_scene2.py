"""곳마다 갈림 그림(jxs_<곳>)의 밑그림 · 검사 · 색 바꾸기.
v437 고정 규칙 (운전자 2026-12-26 '초기 기존 파란색 길 이런것도 없애주고 … 기존 방식은 버려줘'): 앱은 그 자리의 네이버 화면을 따라 그린 곳마다 그림만 쓴다.
아래 설명의 모양별 공용 그림(jx2_x41 · s41 · f22 …)은 앱 · 그림 목록 · 밑그림 파일에서 모두 없앴다. 이 파일에는 곳마다 밑그림이 같이 쓰는
그리기 · 칠 찾기 함수 때문에 그 모양 정의가 남아 있을 뿐이고, main() 은 곳마다 밑그림(ref/jxs_<곳>.png)만 그린다. 새 곳은 tools/jx_trace.py (네이버 화면 따라 그리기).

(아래는 v256 때 설명) 네이버식 분기점 그림 2판 (jx2) 밑그림 · 검사 · 색 바꾸기 (v256, 2026-11-25 부모 세션 점검표 — 운전자가 네이버 성남IC 확대 그림과
우리 그림을 나란히 보내며 '봐바 이거 안돼, 그대로 쓰는 건 아니지만 비슷하게 좀 만들어 줘')

앱이 보여 주는 것은 AI 그림뿐이다(README v245 고정 규칙). 이 파일은 AI 에게 넘길 구도 밑그림만 그린다. 1판(jx_scene.py, 3:2 낮은 띠)과 다른 점:
- 그림 비율: 정사각형으로 그리게 하고(1024×1024) 앱은 위 1/4(하늘)을 잘라 4:3 으로, 안내 카드 폭에 꽉 차게 보여 준다 (네이버처럼 키 큰 그림)
- 차로 수를 실제 길에 맞춘다: 모양 = 곧게 가는 차로 수 + 나가는 차로 수 (정밀도로지도 단면 → OSM lanes 로 앱이 고른다)
    x31 본선 3 + 출구 1          x41 본선 4 + 출구 1 (성남IC·신갈분기점 '원주 인천')
    x22 본선 2 + 출구 2          x42 본선 4 + 출구 2 (하남분기점·서하남IC·판교IC·기흥IC)
    x43 본선 4 + 출구 3 (출구 안에서 나중에 다시 갈림 — 차로 색은 앱이 차로마다: 판교분기점 서울TG 쪽 '일산 안양' 1 + '구리 성남' 2)
    s31 본선 3(경로) + 출구 1     s41 본선 4(경로) + 출구 1 (신갈분기점 '대전')
    f22 갈림길 2 + 2 (v260: 왼쪽 둘은 곧게, 오른쪽 둘이 멀리서 오른쪽으로 비킴 — 경로가 비키는 쪽) · f22k (같은 그림, 경로가 곧게 가는 쪽)
  모두 오른쪽으로 나가는 그림이고 왼쪽이면 앱이 좌우로 뒤집는다
- v258 (운전자가 성남IC 미리보기에 '오른쪽이 이런 식으로 나오는데 우린 왜 오른쪽으로 빠지도록 나와 있어', 부모 세션): 네이버 330m 그림처럼
  앞쪽은 모든 차로가 곧게 나란히(출구 차로는 차선 하나로만 나뉜 감속 차로, 화살표도 곧게), 고어는 멀리(길 바닥 위쪽 1/4), 연결로는 고어
  뒤에서야 오른쪽으로 휜다. 연결로가 다시 갈리는 곳(성남IC 2B·2A)은 그 뒤에 두 번째 갈림:
    x41s·x42s  오른쪽 가드레일 너머에 이미 갈라진 다른 연결로가 그림 가운데쯤에서 오른쪽으로 휜다 (네이버 성남IC 오른쪽의 2A 판교 연결로).
               연결로가 고어 뒤에서 다시 갈리는 것(ZS2)은 330m 에서는 지평선에 묻혀 보이지 않는다 — 판교분기점 '일산' 1 + '구리' 2 는 차로 색으로
- 같은 방향 차로 사이는 흰 점선, 갈라지는 곳(고어)과 길 가장자리는 실선. 경로 차로는 고어 너머까지 초록
- 문형 표지 틀에 빈 표지판 두 장(왼쪽 = 본선 위, 오른쪽 = 출구 위). 앱이 글자 표지(방면·화살표·나들목 번호 띠)를 얹는다
- 차로마다 아래쪽에 방면 글자 자리(앱이 굵은 흰 글씨로, 차로 폭의 1/3 높이)
결과: tools/icon-src/ref/jx2_<모양>.png (1024×1024) — gen_icons_atlas.py --icons jx2 가 낮·밤으로 그리게 한다
검사(build_ai_icons.py): 초록이 경로 차로에만 있는지, 표지판 두 장이 제자리인지. 틀리면 bad 로 적어 고를 수 없다
사용:  py -X utf8 tools\\jx_scene2.py
"""
import math
import os

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REF = os.path.join(ROOT, 'tools', 'icon-src', 'ref')
W = H = 1024
CROP = 0.25            # 앱은 위 1/4 을 잘라 4:3 으로 보여 준다 (그 위는 하늘만)
Y0 = CROP * H          # 보이는 띠의 맨 위
HZ = Y0 + 0.42 * (H - Y0)   # 지평선 (보이는 띠 42%)
CAM_H = 7.0            # 눈높이 (m)
F = 403.0              # 초점 (px) — 라벨 줄(Z≈8m)에서 차로 여섯이 보이게
LW = 3.6               # 차로 폭 (m)
ZS = 29.0              # 고어 (갈라지는 곳, m) — v258: 앞쪽은 곧게, 고어는 길 바닥 높이의 22% (지평선에서). 네이버 330m 그림:
                       #   하남JC 26% · 서하남IC 30% · 판교JC 27% · 신갈JC 19% · 성남IC 5% (성남IC 만 지평선 가까이)
ZS2 = 72.0             # 연결로가 다시 갈리는 곳 (x42s·x43s)
Z0, Z1 = F * CAM_H / (H - HZ), 900.0
_BASE = (HZ, CAM_H, Z0)


def use(name=None):
    """v298c (운전자가 네이버 신갈JC 그림을 가리키며 '네이버 지도처럼 길을 만들어'): 곳마다 그림은 지평선을 더 높게(sh['vy'], 보이는 띠 비율) —
    네이버처럼 길 바닥이 그림을 더 차지해 고어 뒤 휘는 길이 크게 보인다. 글자 줄(lz)의 차로 자리·폭은 그대로 되게 눈높이를 같이 올린다.
    그림·차로 자리·색칠·검사 함수가 처음에 부른다 (앱 app.js 도 그 그림의 지평선 JX_SPOTS vy 를 쓴다)"""
    global HZ, CAM_H, Z0, TOP, XOFF, SKIP
    HZ, CAM_H, Z0 = _BASE
    XOFF = 0.0
    SKIP = (SHAPES[name].get('skip', ()) if name and name in SHAPES else ())
    sh = SHAPES.get(name) if name else None
    if sh and sh.get('vx'):
        XOFF = (sh['vx'] - 0.5) * W
    if sh and sh.get('vy'):
        lz = sh['lz']
        hz = Y0 + sh['vy'] * (H - Y0)
        yl = Y0 + sh['ly'] * (H - Y0) if sh.get('ly') else HZ + F * CAM_H / lz   # v318: 글자 줄 높이를 따로 (차로 폭은 lz 로)
        CAM_H = (yl - hz) * lz / F
        HZ = hz
        Z0 = F * CAM_H / (H - HZ)
    TOP = (HZ - 10) / H

# 표지판 두 장 (그림 비율 x0, y0, x1, y1 — 정사각형 기준). 앱(app.js JX2_BOARD)은 보이는 띠 기준으로 바꿔 쓴다
BOARD_L = (0.08, 0.335, 0.47, 0.515)
BOARD_R = (0.53, 0.335, 0.92, 0.515)
BEAM = (0.03, 0.300, 0.97, 0.330)

# 갈래마다 휘는 항 [(a, k, 시작 Z)]: 옆 이동 = Σ a·d + k·d² (d = Z - 시작). 본선(0)은 곧게.
#   1 = 연결로 (고어 ZS 뒤에서 오른쪽으로), 2 = 연결로가 ZS2 에서 다시 갈려 더 오른쪽으로,
#   3 = 이미 갈라져 오른쪽에 따로 가는 다른 연결로 (네이버 성남IC 오른쪽의 2A 판교 연결로) — 그림 가운데쯤에서 오른쪽으로 휜다
RAMP = (0.15, 0.012, ZS)   # 고어 뒤 연결로가 그림 위쪽 가운데쯤에서 오른쪽으로 휘어 오른쪽 끝으로
EXIT_BEND = {0: [], 1: [RAMP], 2: [RAMP, (0.40, 0.020, ZS2)], 3: [(0.9, 0.04, 20.0)]}
# v263 (운전자 '성남IC 는 네이버지도를 봐 — 네이버대로'): 네이버 성남IC 330m 는 우리 출구 차로(2B)가 지평선까지 곧게 가고, 그 오른쪽에서
#   먼저 갈라지는 다른 출구(2A 판교)가 빗금 고어를 지나 휘어 나간다. 옆 연결로 그림은 경로 출구가 휘지 않고(1s), 옆 연결로(3s)가
#   출구 차로 바로 오른쪽에 붙어 있다가 고어(Z 20m)에서 갈라져 휜다
SIDE_BEND = {0: [], 1: [], 3: [(0.08, 0.014, 19.0)]}
SIDE_Z = 14.0   # 옆 연결로가 출구 차로 오른쪽 가장자리에서 생기는 곳 (그 앞은 출구 차로 오른쪽이 길 가장자리 — 네이버처럼)


def _exit(T, E, go_exit=True, lz=8.0, split=None):
    """본선 T + 출구 E. 차로 묶음 가운데가 카메라(X=0) 가까이 오게.
    split: None | 'side' (오른쪽에 이미 갈라진 다른 연결로 하나 — 칠 안 함)
           | ('half', k, 'stop'|'all') (출구 차로가 ZS2 에서 왼쪽 k 차로 · 나머지로 다시 갈림. 'stop' 은 칠을 ZS2 까지만 — 어느 갈래가 경로인지 그림에 정하지 않는다)"""
    b = (T - E) * LW / 2.0
    lanes = [(b - (T - i) * LW, b - (T - i - 1) * LW, 0) for i in range(T)]
    sh = {'bend': EXIT_BEND, 'lz': lz, 'paint_to': Z1}
    if split and split[0] == 'half':
        k = split[1]
        lanes += [(b + i * LW, b + (i + 1) * LW, 1 if i < k else 2) for i in range(E)]
        sh['go'] = (1, 2) if go_exit else (0,)
        if split[2] == 'stop':
            sh['paint_to'] = ZS2
    else:
        lanes += [(b + i * LW, b + (i + 1) * LW, 1) for i in range(E)]
        sh['go'] = (1,) if go_exit else (0,)
        if split == 'side':
            x = b + E * LW   # 출구 차로 바로 오른쪽 (그림 가운데쯤에서 생겨 빗금 고어를 지나 오른쪽으로 휜다)
            lanes.append((x, x + LW, 3, SIDE_Z))   # 앞쪽 차로 수·글자에 넣지 않는다
            sh['side'] = (x, SIDE_Z)
            sh['bend'] = SIDE_BEND
    sh['lanes'] = lanes
    return sh


SHAPES = {
    'x31': _exit(3, 1),
    'x41': _exit(4, 1),
    'x41s': _exit(4, 1, split='side'),
    'x22': _exit(2, 2),
    'x42': _exit(4, 2, lz=8.6),
    'x42s': _exit(4, 2, lz=8.6, split='side'),
    'x43': _exit(4, 3, lz=9.6),
    's31': _exit(3, 1, go_exit=False),
    's41': _exit(4, 1, go_exit=False),
    # 일반도로 갈림길 2 + 2 (v260, 부모 세션 — 네이버 서하남교차로): 대칭 Y 가 아니다. 왼쪽 두 차로는 지평선까지 곧게, 오른쪽 두 차로는
    #   곧게 가다가 멀리서야 오른쪽으로 비킨다. 두 무리 사이는 점선. 경로가 비키는 쪽이면 f22, 곧게 가는 쪽이면 f22k (왼쪽으로 비키면 앱이 뒤집는다)
    'f22': {'lanes': [(-7.2, -3.6, 0), (-3.6, 0, 0), (0, 3.6, 1), (3.6, 7.2, 1)], 'go': (1,), 'bend': EXIT_BEND, 'lz': 8.0, 'paint_to': Z1, 'city': True},
    'f22k': {'lanes': [(-7.2, -3.6, 0), (-3.6, 0, 0), (0, 3.6, 1), (3.6, 7.2, 1)], 'go': (0,), 'bend': EXIT_BEND, 'lz': 8.0, 'paint_to': Z1, 'city': True},
}
# v293 (운전자 '신갈JC원주는 왼쪽처럼 보여주는게 더 좋아보이는데', '바로 오른쪽 커브길인데 두개다 직진처럼 그려놓은' — 네이버 신갈분기점
#   '원주, 인천' 330m): x41c = 본선 4 + 출구 1 인데 고어가 그림 가운데쯤 가깝고(ZS_C), 출구 연결로가 고어 바로 뒤에서 급하게 오른쪽으로
#   휘어 지평선 아래에서 그림 오른쪽 끝으로 나간다. 연결로는 고어부터 두 차로(경로 초록 + 오른쪽 회색 한 차로, 사이 점선 — 네이버의 바깥
#   회색 차로). 출구 차로 바닥 화살표는 오른쪽으로 꺾이는 ↱, 본선은 ↑. v258 의 '앞쪽 곧게, 고어는 지평선 가까이'(x41)는 그대로 두고
#   네이버와 맞춘 곳만(app.js JX_CURVE) 이 그림을 쓴다
# v293b (운전자 '네이버처럼 완만하게'): 초록 출구 차로는 그림 아래 40% 동안 본선 옆에 곧게 가다가(고어 21m), 큰 반지름으로 완만하게
#   오른쪽으로 휘어 지평선 바로 밑에서 오른쪽 끝까지 넓게 쓸고 나간다 (예전 18m · 0.32·d + 0.042·d² 는 너무 이르고 급했다)
ZS_C = 21.0
RAMP_C = (0.15, 0.0125, ZS_C)
# 네이버처럼 오른쪽 끝에 따로 휘는 다른 연결로 (칠 안 함, 글자·차로 수에 넣지 않음): 그림 오른쪽 아래에서 생겨 오른쪽으로
FAR_RAMP = {'x': 12.2, 'w': 5.6, 'z0': 9.0, 'bend': (0.22, 0.03)}
RAMP2_Z = (ZS_C + 6.0, ZS_C + 22.0)   # 연결로 오른쪽 회색 차로가 휘는 길을 따라 생겨 넓어지는 곳 (시작, 다 넓어진 곳)


def _curve():
    sh = _exit(4, 1)
    sh['bend'] = {0: [], 1: [RAMP_C]}
    sh['zs'] = ZS_C
    sh['ramp2'] = (sh['lanes'][-1][1], RAMP2_Z[1], RAMP2_Z[0])   # 출구 차로 오른쪽 가장자리 X, 다 넓어진 Z, 생기기 시작하는 Z
    sh['turn'] = {1: 1}
    sh['solid_split'] = True
    sh['far'] = FAR_RAMP
    return sh


SHAPES['x41c'] = _curve()
# v297 (운전자가 네이버 거리뷰로 직접 따라간 신갈JC 원주 사진 6장, '출구 두 차로로'): x42c = 본선 4 + 출구 2 (원주 왼쪽 · 인천 오른쪽).
#   맨 앞부터 실선으로 갈라진 두 차로가 고어(21m) 뒤 x41c 처럼 완만하게 휘고, ZS2C 에서 빗금 고어로 다시 갈린다(원주는 그대로 완만하게,
#   인천은 더 오른쪽으로). 표지판 세 장: 본선 위(대전) · 출구 차로마다 하나(원주 ↓ · 인천 ↓). 두 차로 모두 칠해 두고 앱이 경로 차로만 남긴다
#   (원주 길 'gn' · 인천 길 'np' — jx_variants)
ZS2C = 34.0
RAMP_C2 = (0.10, 0.006, ZS_C)   # x42c: 두 차로가 함께 완만하게 (다시 갈리는 곳이 그림 안에 보이게)
BOARDS3 = ((0.05, 0.335, 0.47, 0.515), (0.505, 0.335, 0.725, 0.515), (0.745, 0.335, 0.965, 0.515))


def _curve2():
    sh = _exit(4, 2, lz=8.6, split=('half', 1, 'all'))
    sh["bend"] = {0: [], 1: [RAMP_C2], 2: [RAMP_C2, (0.32, 0.05, ZS2C)]}   # 원주는 더 완만하게(다시 갈린 뒤 거의 곧게) · 인천은 오른쪽으로
    sh['zs'] = ZS_C
    sh['zs2'] = ZS2C
    sh['turn'] = {1: 1, 2: 1}
    sh['solid_split'] = True
    sh['far'] = FAR_RAMP
    sh['boards'] = BOARDS3
    sh['arrow45'] = True   # v298: 출구 ↱ 는 끝만 45° 오른쪽 위로 (부모 세션 — 303 · 1060 후보가 갈고리로 그렸다)
    return sh


SHAPES['x42c'] = _curve2()

# v298 곳마다 그림 (부모 세션 계획 '곳마다 그림 만들어' 3단계 — keys 네이버 330m 낮, 2026-11-29 jx-spots/README.md): 그 분기점(junc_dest 줄 번호)에서만
#   모양 그림 대신 쓰는 그림 jxs_<id>. 차로 수 · 고어 자리(네이버 그림에서 지평선부터 길 바닥 높이 비율 f → Z ≈ 6.33 / f) · 휘는 정도 ·
#   표지판 수와 자리를 네이버에 맞춘다. 모양 그림(x41·x42·x43 …)은 다른 곳에서 그대로 쓴다
#   gore_hatch: 본선 | 출구 사이 고어를 빗금으로 (벌어짐 6m 까지) · turn_lanes: ↱ 로 그리는 차로 번호(lanes 순서) · wall: 오른쪽 방음벽 높이(m)


def _spot(T, E, zs, bend, boards, k=None, go_exit=True, lz=None, turn_lanes=(), solid=True, hatch=True, wall=None, zs2=None, arrow45=False):
    sh = _exit(T, E, go_exit, lz=lz or {1: 8.0, 2: 8.6, 3: 9.6}[E], split=('half', k, 'all') if k else None)
    sh['bend'] = bend
    sh['zs'] = zs
    if zs2:
        sh['zs2'] = zs2
    sh['turn_lanes'] = set(turn_lanes)
    sh['solid_split'] = solid
    sh['gore_hatch'] = hatch
    sh['boards'] = boards
    if wall:
        sh['wall'] = wall
    if arrow45:
        sh['arrow45'] = True
    return sh


def _cam(sh, c):
    """v315 (운전자 12/2 신갈JC 1060 '이런 경우는 약간 카메라 구도를 오른쪽으로 당겨서 원주가 보이게'): 카메라를 오른쪽으로 c m 옮긴다
    (차로를 모두 왼쪽으로 c m) — 맨 오른쪽 차로가 그림 안에 다 들어오고 맨 왼쪽 차로가 대신 잘린다"""
    sh['lanes'] = [(ln[0] - c, ln[1] - c) + tuple(ln[2:]) for ln in sh['lanes']]
    sh['cam_x'] = c
    return sh


def _gap(sh, side, g):
    """v318 1060: 갈래 side 차로를 g m 오른쪽으로 (네이버 인천 | 원주 사이 겹실선 틈)"""
    sh['lanes'] = [(ln[0] + g, ln[1] + g) + tuple(ln[2:]) if ln[2] == side else ln for ln in sh['lanes']]
    return sh


def _lanes(sh, lanes, go):
    """v318: 차로를 직접 (s564 네이버처럼 가운데 분홍 한 차로 + 양옆 빗금 너머 회색 길 — za 가 있는 차로는 글자·칠에서 빠진다)"""
    sh['lanes'] = lanes
    sh['go'] = go
    return sh


def _widths(sh, xs):
    """v316: 차로 경계 X 를 직접 (네이버 s564 처럼 좁은 회색 + 넓은 분홍)"""
    sh['lanes'] = [(xs[i], xs[i + 1]) + tuple(ln[2:]) for i, ln in enumerate(sh['lanes'])]
    return sh


# 1060 출구 셋 (v298c, 운전자 '네이버는 인천 가는 길이 왼쪽으로 꺾게 돼 있는데 우린 오른쪽으로 꺾다가 직진'): 고어(16m) 뒤 오른쪽으로 크게 벌어졌다가
#   26m 부터 왼쪽으로 꺾여 45m 부터는 거의 곧게 (본선 바로 오른쪽, 오른쪽 표지판 뒤로 들어간다)
_B1060 = [(0.12, 0.04, 16.0), (0.0, -0.06, 26.0), (0.0, 0.02, 45.25)]
_BY = (0.335, 0.515)
ZG1060 = 17.0
TC1_OVER = 16.5
CAM1060 = 1.1
B1060_I = [(0.0, 0.05, 19.0)]   # v318 인천 둘: 고어 뒤 오른쪽으로 → 다시 위로 (S)
B1060_W = [(0.0, 0.09, 15.0)]                                        # v318 원주: 맨 앞부터 따로, 일찍 오른쪽으로 크게   # 표지판 높이는 모든 그림이 같다 (문형 틀 BEAM 아래)
SPOTS = {
    # 1060 신갈JC 북행 '인천 · 원주' (네이버 355m): 본선 서울 ×4 + 출구 3 '인천 인천 원주'. 고어 f 0.26 (Z 24) — 출구는 맨 앞부터 실선으로 갈라져
    #   고어 뒤 셋이 함께 오른쪽으로 휘고, 맨 오른쪽 원주 한 차로가 곧 더 오른쪽으로 갈라진다(f 0.18, Z 35). 인천 ↑ ↑ · 원주 ↱.
    #   표지판 2: 본선 위 '서울 ↓↓↓' · 출구 위 '인천 원주 ↗'
    #   인천 두 차로는 고어 뒤 휘었다가 곧게 (지평선에서 그림 오른쪽 1/4 쯤 — 휘는 항을 12m 뒤에 되돌려 곧은 길로), 원주는 곧 오른쪽 끝으로
    #   v298c (운전자가 네이버 그림을 가리키며 '네이버 지도처럼 저렇게 길을 만들어'): 지평선을 보이는 띠 32% 로 올려 길 바닥이 그림을 더 차지하고,
    #   고어를 16m 로 당겨 출구 셋이 고어 바로 뒤에서 크게 오른쪽으로 벌어졌다가 다시 왼쪽으로 꺾여 들어가고 (네이버 인천 두 차로),
    #   원주 한 차로는 14m 부터 따로 오른쪽 끝으로 크게 돈다 (네이버 분홍 차로)
    #   v315: 카메라를 오른쪽으로 3m (맨 오른쪽 '원주' 차로가 그림 끝에서 잘려 글자가 'ㅇ' 만 보였다 — 운전자 '카메라 구도를 오른쪽으로 당겨서')
    #   v318 (운전자 12/3 '7번 8번 다시' — 네이버 355m · 313m 와 나란히): 원주 한 차로는 맨 앞부터 실선으로 따로(인천 오른쪽, 가드레일 옆) 일찍 오른쪽으로
    #   크게 돌고, 인천 두 차로만 고어(노랑 충격흡수대 + 짧은 빗금, 뒤는 잔디) 뒤 부드럽게 S 자로 오른쪽. 1차로 왼쪽 노란 중앙선, 1·2차로 사이 파란 실선.
    #   카메라 조금 더 위 (지평선 36%)
    'jxs_1060': dict(_gap(_cam(_spot(4, 3, ZG1060, {0: [], 1: B1060_I, 2: B1060_W},
                                ((0.12, _BY[0], 0.53, _BY[1]), (0.57, _BY[0], 0.86, _BY[1])), k=2, turn_lanes=(6,), arrow45=True, lz=9.2), CAM1060), 2, 0.6),
                     vy=0.14, arrow_up=0.25, bus=1, bus_solid=True, yellow=True, apart=True, cushion=True, hatch_w=2.5,
                     recolor_dx=0.06, recolor_grow=0.14, skip=((0.113, 0.0, 0.532, 0.23), (0.563, 0.0, 0.868, 0.23))),
    # 1020 판교JC 서울TG 쪽 '일산·안양 | 구리·성남 ×2' (네이버 342m): 본선 서울 ×4 곧게 + 출구 3. 고어 f 0.375 (Z 17, 빗금) 바로 뒤에서 출구 셋이
    #   함께 크게 오른쪽으로 (그림 가운데 높이에서 오른쪽 끝으로). 표지판 1: 출구 위 '수도권제1순환 고속도로 ↗'.
    #   출구 세 차로 모두 곧은 ↑ (keys 네이버 일산 길 308m · 구리 길 342m 둘 다 — 처음 밑그림의 구리 ↱ 는 차로줄을 보고 잘못 넣었다).
    #   네이버는 갈 갈래를 두 칸으로 쓴다 (구리 길 '일산 · 구리 · 구리' 분홍 둘, 일산 길 '일산 · 일산 · 구리' 초록 둘) — 모양은 같아 그림 하나에
    #   차로 색('_npp' · '_ggn')과 앱의 차로 글자만 바꾼다
    #   v316 (운전자 12/3 '파란 버스전용차로도 · 1차로 폭이 너무 넓음 · 조금 더 위에서 내려다보는 구도'): 1·2차로 사이 파란 점선, 카메라 위로 (지평선 36%)
    'jxs_1020': dict(_spot(4, 3, 17.0, {0: [], 1: [(0.22, 0.030, 17.0)]}, ((0.58, _BY[0], 0.96, _BY[1]),)), vy=0.36, bus=1),
    # 1020k 같은 곳 서울(양재) 본선 유지 (네이버 352m): 같은 그림, 경로는 본선 4 차로
    'jxs_1020k': dict(_spot(4, 3, 17.0, {0: [], 1: [(0.22, 0.030, 17.0)]}, ((0.58, _BY[0], 0.96, _BY[1]),), go_exit=False), vy=0.36, bus=1),
    # 303 수원신갈IC 남행 '수원 신갈 ×2' (네이버 334m): 본선 대전 ×4 + 출구 2 — 맨 앞부터 실선, 고어는 멀리(f 0.125, Z 50) 방음벽을 따라
    #   지평선 가까이에서야 완만하게 오른쪽으로. 출구 ↱ ↱. 오른쪽 높은 투명 방음벽. 표지판 1: 본선 | 출구 경계 위 '42 수원 신갈 ↗'
    #   v298: 출구 ↱ 는 끝만 오른쪽 위로 45° 꺾인 화살표 (arrow_bend45 — 부모 세션: AI 가 갈고리로 그렸다)
    #   v316 (운전자 12/3 '버스차선, 화살표 포함 전체적으로 다시'): 네이버 555m — 위에서 내려다보고, 1·2차로 사이 파란 점선, 출구 둘도 곧은 ↑,
        'jxs_303': dict(_spot(4, 2, 44.0, {0: [], 1: [(0.06, 0.004, 44.0)]}, ((0.36, _BY[0], 0.72, _BY[1]),), hatch=False, wall=5.0), vy=0.36, bus=1),
    # 839 서하남IC 북동행 '강동 서하남 ×2' (네이버 322m): 본선 구리·대전 ×4 는 멀리서 조금 왼쪽으로 휘고, 출구 2 는 점선으로 붙어 가다
    #   고어(f 0.40, Z 16, 빗금) 뒤에서 크게 오른쪽으로. 출구 ↑ ↑. 표지판 2 (둘 다 오른쪽): '구리 / 하남분기점 ↑' · '강동 서하남 ↗'
    #   v316 (운전자 12/3 '네이버는 오른쪽으로 꺾이는 도그렉인데 우리는 왼쪽'): 네이버 339·242·141m — 본선 넷은 고어 뒤에서 뚜렷하게 왼쪽으로 크게 돌고,
    #   출구 둘(파랑)은 고어 바로 뒤에서 오른쪽으로 급히 꺾여 본선과 크게 벌어진다. 출구 오른쪽 바깥에 회색 다른 길 하나
    #   v318 (운전자 12/3 '12번 왼쪽 직진은 오른쪽으로 꺾이는 거임'): 네이버 316·176m — 본선 넷은 고어 뒤 멀리서 완만하게 오른쪽으로(표지판 아래로),
    #   출구 둘은 더 크게 오른쪽. 1차로 왼쪽은 넓은 회색 분리대와 맞은편 길. 조금 더 위에서 (지평선 26%)
    'jxs_839': dict(_cam(_spot(4, 2, 12.5, {0: [(0.0, 0.010, 18.0)], 1: [(0.20, 0.032, 12.5)]},
                          ((0.44, _BY[0], 0.68, _BY[1]), (0.70, _BY[0], 0.94, _BY[1])), solid=False), 1.0), far={'x': 10.6, 'w': 3.6, 'z0': 12.5, 'bend': (0.20, 0.032)},
                    vy=0.26, opp=3.0, skip=((0.43, 0.06, 0.95, 0.295),)),
    # 1021 판교IC 남행 '대전, 신갈분기점' (v306, 운전자 '이게 실제 도로랑 다르면 안돼서 네이버지도를 참고해달라고' — 네이버 에뮬레이터 654·345·90m):
    #   판교분기점에서 내려온 연결로 5 차로가 왼쪽 3 '분당 판교 수지' · 오른쪽 2 '부산 대전 · 부산 수원'(경로, 분홍 유도선)으로 갈린다.
    #   맨 앞부터 실선, 고어(빗금)는 그림 가운데 조금 아래. 왼쪽 셋은 고어 뒤 크게 왼쪽으로 휘어 그림 왼쪽 끝으로, 오른쪽 둘은 곧게 가다
    #   완만하게 왼쪽으로 휘어 지평선 가운데 조금 왼쪽으로. 모든 차로 ↑. 오른쪽 높은 방음벽. 표지판 2: 왼쪽 무리 위 '분당 판교 수지 ↖' · 오른쪽 무리 위 '대전 신갈분기점 ↗'
    'jxs_1021': dict(_spot(3, 2, 13.0, {0: [(-0.10, -0.022, 13.0)], 1: [(-0.03, -0.0030, 13.0)]},
                           ((0.28, _BY[0], 0.515, _BY[1]), (0.53, _BY[0], 0.80, _BY[1])), wall=5.0), vy=0.32),
    # v311 탄천IC (운전자 '모란 옆길로 빠져서 분당수서간고속도로 들어가기전 탄천 IC 네이버지도 그림 적용' — 네이버 에뮬레이터 2026-12-02 jx_tancheon):
    # tc1 산성대로 서행 '탄천IC 직진' (네이버 243·96m, 밤): 고가 밑 4 차로 — 왼쪽 2 '용인 용인'은 고어(빗금) 뒤 조금 왼쪽으로,
    #   오른쪽 2 는 '분당'(경로, 분홍 ↑) · '수서'(↱ 우회전). 표지판 1: 가운데 '분당 ↑ | ↱ 수서' (파란 일반도로 표지)
    #   v315: 왼쪽 '용인'은 네이버처럼 아주 조금만 왼쪽으로, '수서' ↱ 는 화면에서 곧게 세운 몸통 + 70° 오른쪽 (arrow_up)
    #   v318 (운전자 12/3 '15번은 완전 네이버처럼 위에서 본 느낌으로'): 네이버 243m 를 처음부터 — 높은 데서 내려다봄, 길 위를 가로지르는 고가(표지가 고가에 붙음)를
    #   멀리서. 용인 둘(왼쪽 노란 중앙선)은 조금 왼쪽으로, 용인 | 분당 사이 흰 빗금 섬(고가 기둥 앞 충격흡수대), 분당 분홍 곧게, 수서는 교차로에서 오른쪽
    'jxs_tc1': dict(_lanes(_spot(2, 2, 14.5, {0: [(-0.04, -0.004, 9.0)], 1: [], 2: [(0.0, 0.05, 16.0)]}, ((0.35, _BY[0], 0.57, _BY[1]),),
                                 turn_lanes=(3,), arrow45=True, lz=8.6, hatch=False),
                           [(-9.47, -5.87, 0), (-5.87, -2.27, 0), (-0.27, 3.33, 1), (3.33, 6.93, 2)], (1,)),
                    city=True, arrow_up=0.25, vy=0.17, ly=0.82, cushion=True, yellow=True, gantry=False, overpass=TC1_OVER, piers=(-12.0, -1.27, 9.5),
                    side_hatch=((-2.27, 0, -0.27, 1, 15.0),), arrow_z=(9.0, 11.0), skip=((0.34, 0.10, 0.58, 0.36),),
                    extra=({'kind': 'road', 'pts': [(6.9, 12.0), (6.9, 80.0), (60.0, 80.0), (60.0, 12.0)]},)),
    # tc2 '탄천IC 오른쪽 도시고속도로 진입' (네이버 201·100m): 왼쪽 노란 빗금 + '판교 판교' ↑ 곧게, 오른쪽 '용인'(경로, 파랑 ↱)이 고어 뒤
    #   오른쪽으로 크게 휘어 나간다. 표지판 2 (오른쪽): '판교 분당내곡로 탄천종합운동장 ↑' · '용인 한국잡월드 분당구청 ↗'
    #   v318 (운전자 12/3 '16번도 위에서 본 느낌으로'): 네이버 201m 를 처음부터 — 높은 데서 내려다봄, 앞에 넓은 교차로(가로지르는 길), 왼쪽 아래 노란 빗금 섬과
    #   주황 기둥, 판교 둘 곧게, 용인(파랑)은 맨 앞부터 실선으로 따로 가다 교차로 앞에서 오른쪽 연결로로 휜다(바깥 노란 빗금, 오른쪽 나무). 표지는 오른쪽 기둥에
    'jxs_tc2': dict(_cam(_spot(2, 1, 17.0, {0: [], 1: [(0.0, 0.09, 16.0)]}, ((0.48, _BY[0], 0.66, _BY[1]), (0.67, _BY[0], 0.86, _BY[1])),
                               turn_lanes=(2,), arrow45=True, lz=8.3, hatch=False), -0.2),
                    city=True, vy=0.30, ly=0.87, arrow_z=(9.0, 11.0), arrow_k=0.7, pole=(16.0, 21.0),
                    extra=({'kind': 'road', 'pts': [(-6.0, 7.0), (-40.0, 7.0), (-40.0, 200.0), (-6.0, 200.0)]},
                           {'kind': 'road', 'pts': [(-40.0, 26.0), (40.0, 26.0), (40.0, 36.0), (-40.0, 36.0)]},
                           {'kind': 'yhatch', 'pts': [(-6.0, 6.5), (-6.0, 15.0), (-10.0, 15.0), (-10.0, 6.5)]},
                           {'kind': 'yhatch', 'side': 1, 'pts': [(6.2, 13.0), (6.2, 26.0), (9.5, 26.0), (9.5, 13.0)]})),
    # v315 ys1 여수사거리 '판교, 성남IC' 오른쪽 고속도로 진입 (운전자 12/2 23:51 네이버 캡처 176m 밤 '여기도 이런식으로 좀 설명을 잘 해줬으면'):
    #   회색 4 곧게 (국도 3 '이천 광주') + 맨 오른쪽 1 (경로 분홍 '성남IC' ↱)이 고어(주황 충격흡수대) 뒤 곧 오른쪽으로 크게 휜다.
    #   표지 2: 가운데 '③ 이천 광주 ↑' · 오른쪽 '판교 / 100 성남IC ↗'
    #   v318 (운전자 12/3 '17번 다시 — 제대로 참고하라니까, 기존 거에서 바꾸기만 했냐'): 네이버 176m 를 처음부터 — 본선 넷은 앞에서 왼쪽으로 크게 휘고
    #   (노란 중앙선, 파란 버스차선 점선), 분홍 성남IC 는 맨 앞부터 실선으로 따로 곧게 올라가다 멀리(그림 가운데쯤) 낮은 턱·벽을 따라 오른쪽으로 돈다.
    #   갈라지는 코에 짧은 빗금 + 주황 시선유도봉, 가운데 표지 기둥, 멀리 고가. 분홍 화살표는 작은 ↱ 를 글자 위 멀리 (바로 꺾이는 것처럼 안 보이게)
    'jxs_ys1': dict(_cam(_spot(4, 1, 12.0, {0: [(-0.10, -0.022, 11.0)], 1: [(0.0, 0.30, 12.5)]}, ((0.43, _BY[0], 0.64, _BY[1]), (0.73, _BY[0], 0.95, _BY[1])),
                               turn_lanes=(4,), arrow45=True, lz=5.5), 6.07), city=True, vy=0.36, vx=0.62, ly=0.88, arrow_z=(7.0, 8.4), arrow_k=0.6, hatch_w=2.0, overpass=70.0,
                    pole=(1.2, 13.5), arrows_go_only=True, bus=2, yellow=True),
    # v312 운전 기록 출퇴근 길 (운전자 '도로주행 했던 차량들 네이버지도 그림 있는지 검토 — 있으면 네이버지도꺼 참고해서', 네이버 에뮬레이터 2026-12-02 jx_*):
    # s151 서하남교차로 남행 '수도권제1순환선' 오른쪽 진입 (네이버 395~92m): 회색 3 '하남 하남 구리' 곧게 + 파랑 2 '판교 판교' 고어 뒤 오른쪽. 표지 2
    #   v316 (운전자 12/3 '그림이 완전히 다르고 표지판도 문제'): 네이버 395~298m — 교차로에서 파랑 둘이 그림 아래 가까이부터 오른쪽으로 급히 돌아
    #   (우회전 연결로) 오른쪽 끝으로 나가고, 회색 셋은 곧게. 표지 둘은 가운데 문형에 붙어서
    #   v318 (운전자 12/3 '13번은 완전 네이버처럼 위에서 본 느낌으로'): 네이버 298m 를 처음부터 — 높은 데서 내려다봄(지평선 14%), 하남 2 · 구리 1 곧게,
    #   파랑 판교 둘은 맨 앞부터 실선으로 갈라져 곧 오른쪽으로 크게 돈다. 1차로 왼쪽 노란 빗금 섬(왼쪽으로 벌어지는 길), 구리 오른쪽 위 노란 빗금 섬과
    #   오른쪽 위로 올라가는 회색 연결로, 멀리 고가. 표지 '(180) 하남 ↑' · '(100) 수도권제1순환선 ↘'
    'jxs_s151': dict(_cam(_spot(3, 2, 6.0, {0: [], 1: [(0.15, 0.12, 6.0)]}, ((0.34, _BY[0], 0.53, _BY[1]), (0.54, _BY[0], 0.78, _BY[1])), hatch=False, lz=7.1), -0.54),
                     city=True, vy=0.14, ly=0.92, yellow=True, overpass=80.0, arrow_z=(7.6, 9.2), skip=((0.33, 0.10, 0.79, 0.36),),
                     extra=({'kind': 'road', 'pts': [(1.0, 5.5), (1.0, 40.0), (40.0, 40.0), (12.0, 5.5)]},
                            {'kind': 'yhatch', 'pts': [(-8.6, 8.0), (-8.6, 24.0), (-13.0, 24.0)]},
                            {'kind': 'yhatch', 'pts': [(2.5, 13.0), (2.5, 30.0), (7.5, 30.0)]},
                            {'kind': 'road', 'pts': [(2.5, 30.0), (8.5, 30.0), (20.0, 70.0), (13.0, 70.0)]})),
    # s159 서하남IC '판교, 송파' (네이버 380~41m): 회색 1 '구리 상일' 곧게 + 파랑 4 '판교 송파' 오른쪽으로 크게. 표지 2
    #   v316 (운전자 12/3 '아예 최신판으로'): 네이버 185m — 파랑 넷이 고어 뒤 더 크게 오른쪽으로 쓸고 나가고, 회색 '구리 상일'은 곧게 다리 밑으로.
    #   카메라 조금 더 위 (지평선 34%)
    'jxs_s159': dict(_spot(1, 4, 14.0, {0: [], 1: [(0.24, 0.034, 14.0)]}, ((0.28, _BY[0], 0.50, _BY[1]), (0.52, _BY[0], 0.80, _BY[1])), lz=10.5), vy=0.34),
    # s339 판교JC 남행 '경부고속도로, 대전, 판교' (네이버 567~105m): 회색 5 '일산 안양' 곧게 + 분홍 2 '대전 판교' 오른쪽 (방음벽). 표지 2
    #   v316 (운전자 12/3 '구도를 조금 더 위에서 봐도 좋을 듯'): 지평선 36%
    'jxs_s339': dict(_spot(5, 2, 18.0, {0: [], 1: [(0.20, 0.028, 18.0)]}, ((0.40, _BY[0], 0.59, _BY[1]), (0.61, _BY[0], 0.82, _BY[1])), wall=5.0, lz=9.0), vy=0.36),
    # n222 판교JC 북행 '구리, 성남' 직진 (네이버 493~24m, ↑): 왼쪽 2 '일산 안양' 왼쪽으로 · 오른쪽 2 분홍 '구리 성남' 오른쪽으로. 표지 2 (48A · 48B)
    #   v316 (운전자 12/3 '갈래 사이에 잔디나 턱이 있어야'): 네이버 383m — 고어는 더 멀리(Z 19), 두 갈래가 완만하게 벌어지고 사이는 빗금 대신
    #   턱 있는 잔디 섬 (앞 끝 노랑·검정 충격흡수대). 왼쪽 나무, 오른쪽 방음벽
    'jxs_n222': _spot(2, 2, 19.0, {0: [(-0.10, -0.012, 19.0)], 1: [(0.10, 0.014, 19.0)]}, ((0.20, _BY[0], 0.47, _BY[1]), (0.53, _BY[0], 0.80, _BY[1])), hatch=False, wall=4.0),
    # 1060k 신갈JC 북행 '서울' 유지 (네이버 652~129m): 1060 과 같은 곳 · 같은 모양, 경로 = 본선 4 (파랑), 출구 '인천 인천 원주' 회색
    'jxs_1060k': dict(_spot(4, 3, 16.0, {0: [], 1: _B1060, 2: _B1060 + [(0.25, 0.07, 14.0)]},
                            ((0.12, _BY[0], 0.53, _BY[1]), (0.57, _BY[0], 0.86, _BY[1])), k=2, go_exit=False, turn_lanes=(6,), zs2=14.0, arrow45=True), vy=0.32),
    # s538 수원신갈IC 톨게이트 뒤 '오산, 신갈' (네이버 226~44m): 회색 3 '수원영통 · 수원흥덕 · 수지' + 분홍 1 '신갈' 오른쪽. 표지 2
    #   v318 (운전자 12/3 '10번도 왼쪽 도로 다시 봐줘 버스쪽'): 네이버 199·149m — 회색 셋은 조금 왼쪽으로 휘고, 1차로 바로 왼쪽은 흰 실선 다음 높은
    #   콘크리트 벽(넓은 갓길·분리대·맞은편 길 없음), 멀리 고가가 가로지른다. 분홍은 짧은 빗금 고어 뒤 곧게, 오른쪽 높은 방음벽. 위에서 (지평선 20%), 차로 넓게
    'jxs_s538': dict(_cam(_spot(3, 1, 11.0, {0: [(-0.08, -0.016, 10.0)], 1: [(0.0, 0.002, 20.0)]}, ((0.30, _BY[0], 0.52, _BY[1]), (0.54, _BY[0], 0.78, _BY[1])),
                                lz=7.4, wall=5.0), 0.3), vy=-0.02, ly=0.86, wall_l=1.6, skip=((0.27, 0.0, 0.79, 0.24),)),
    # s564 수원신갈IC '수원, 신갈' (네이버 260~107m): 연결로 안 1 + 1 — 왼쪽 회색 '오산(동탄)' 왼쪽으로 · 분홍 '신갈' 오른쪽으로. 표지 2
    #   v316 (운전자 12/3 '양갈래 길이 아니라 한 길에서 둘로 갈라지는 혼합 길 — 완전히 네이버를 따라'): 네이버 260~107m 는 넓은 분홍 한 차로가
    #   곧게 가다 멀리서 완만히 오른쪽, 왼쪽 좁은 회색 '오산(동탄)'은 고어 없이 실선 밖으로 왼쪽으로 빠지고(가드레일), 분홍 오른쪽엔 흰 빗금 띠 너머
    #   다른 회색 연결로가 나란히 가다 오른쪽으로. 카메라는 더 위에서 (지평선 보이는 띠 30%)
    #   v318 (운전자 12/3 '11번도 길이 두 갈래인데 한 방향에서 갈래가 나눠지는 거임'): 네이버 149~0m — 가운데 넓은 분홍 한 차로('신갈' 글자 하나),
    #   양옆 빗금 띠 너머 회색 길(왼쪽 = 오산 쪽, 오른쪽 = 다른 연결로)과 가드레일. 앞쪽 빗금 고어에서 왼쪽 회색은 왼쪽으로, 분홍은 오른쪽으로 휜다.
    #   아주 높은 데서 내려다본 구도 (지평선이 그림 위)
    'jxs_s564': dict(_lanes(_spot(1, 1, 6.5, {0: [(-0.12, -0.07, 6.0)], 1: [(0.15, 0.12, 6.0)], 3: [(0.25, 0.16, 6.0)]},
                                  ((0.36, _BY[0], 0.56, _BY[1]), (0.58, _BY[0], 0.78, _BY[1])), lz=4.6, hatch=False),
                            [(-7.2, -3.6, 0, 0.1), (-2.2, 2.2, 1), (3.4, 7.0, 3, 0.1)], (1,)),
                     vy=-0.04, ly=0.86, arrow_z=(5.0, 6.6), skip=((0.34, 0.02, 0.79, 0.245),), side_hatch=((-3.6, 0, -2.2, 1, 8.2), (2.2, 1, 3.4, 3, 7.5))),
}
SHAPES.update(SPOTS)
GO_N = {k: sum(1 for ln in v['lanes'] if ln[2] in v['go'] and len(ln) < 4) for k, v in SHAPES.items()}


def lane_za(ln):
    return ln[3] if len(ln) > 3 else None


XOFF = 0.0   # v318 ys1: 소실점을 그림 가운데에서 옆으로 (네이버처럼 길 방향이 오른쪽으로 기운 구도, sh['vx'])


def proj(X, Z):
    return (W / 2 + XOFF + F * X / Z, HZ + F * CAM_H / Z)


def proj_h(X, Z, h):
    """땅에서 h m 높이의 점 (방음벽 윗선)"""
    return (W / 2 + XOFF + F * X / Z, HZ + F * (CAM_H - h) / Z)


def shift(Z, side, sh):
    out = 0.0
    for a, k, z0 in sh['bend'].get(side, ()):
        if Z > z0:
            d = Z - z0
            out += a * d + k * d * d
    return out


def zs():
    out, z = [], Z0
    while z < Z1:
        out.append(z)
        z *= 1.03
    return out + [Z1]


def strip(x0, x1, side, sh, za=None, zb=Z1):
    za = Z0 if za is None else za
    Zs = [za] + [z for z in zs() if za < z < zb] + [zb]
    L = [proj(x0 + shift(z, side, sh), z) for z in Zs]
    R = [proj(x1 + shift(z, side, sh), z) for z in Zs]
    return L + R[::-1]


def lane_line(x, side, sh, dashed, d, col, wid=0.15, za=None, zb=400):
    za = Z0 if za is None else za
    while za < zb:
        z2 = za + (3.0 if dashed else zb)
        d.polygon(strip(x - wid, x + wid, side, sh, za, min(z2, Z1)), fill=col)
        za += 9.0 if dashed else zb


def arrow_poly(cx, side, sh, z0, z1, turn):
    body, n = 0.28, 14
    zz = [z0 + (z1 - z0) * i / n for i in range(n + 1)]
    cxs = [cx + shift(z, side, sh) + (turn * 1.0 * ((z - z0) / (z1 - z0)) ** 2) for z in zz]
    zh = z0 + (z1 - z0) * 0.62
    Lb = [proj(c - body, z) for c, z in zip(cxs, zz) if z <= zh]
    Rb = [proj(c + body, z) for c, z in zip(cxs, zz) if z <= zh]
    ch = cx + shift(zh, side, sh) + turn * 1.0 * 0.62 ** 2
    head = [proj(ch - 0.9, zh), proj(cxs[-1], z1), proj(ch + 0.9, zh)]
    return Lb + head + Rb[::-1]


def arrow_turn(cx, z0, z1, turn):
    """v293 x41c: 오른쪽으로 꺾이는 ↱ — 몸통은 차로를 따라 곧게 올라가다 끝에서 오른쪽으로 휜다. 머리는 화면에서 끝 방향으로"""
    n, th = 16, 0.66
    pts = []
    for i in range(n + 1):
        t = th * i / n
        X = cx + turn * max(0.0, (t - 0.25) / 0.75) ** 2
        Z = z0 + (z1 - z0) * t
        pts.append((proj(X, Z), Z))
    L, R = [], []
    for i, ((x, y), Z) in enumerate(pts):
        (xa, ya), _ = pts[max(0, i - 1)]
        (xb, yb), _ = pts[min(n, i + 1)]
        dx, dy = xb - xa, yb - ya
        k = math.hypot(dx, dy) or 1.0
        nx, ny = -dy / k, dx / k
        w = F * 0.30 / Z
        L.append((x + nx * w, y + ny * w)); R.append((x - nx * w, y - ny * w))
    (bx, by), Zb = pts[-1]
    (ax, ay), _ = pts[-3]
    dx, dy = bx - ax, by - ay
    k = math.hypot(dx, dy) or 1.0
    ux, uy = dx / k, dy / k
    hw = F * 0.95 / Zb
    hl = F * 1.6 / Zb
    head = [(bx - uy * hw, by + ux * hw), (bx + ux * hl, by + uy * hl), (bx + uy * hw, by - ux * hw)]
    return L + [head[2], head[1], head[0]] + R[::-1]


def arrow_glyph(cx, z):
    """v293b x41c: 오른쪽으로 꺾이는 ↱ 를 화면에 곧게 세워 그린다 (차로 원근을 따라 기울이면 왼쪽으로 말린 갈고리처럼 보였다 — 부모 세션)"""
    x0, y0 = proj(cx, z)
    k = F / z / 30.0          # 크기: 둘레 화살표보다 조금 크게 (z 12m 에서 약 1.1)
    H, R, L, hl, hw, wd = 96 * k, 24 * k, 3 * k, 25 * k, 22 * k, 10 * k
    lean = -0.18              # 차로가 지평선 쪽으로 모이는 만큼 아주 조금만 기울인다
    ys = 0.06 * H
    path = [(0.0, -H / 2 + i * (H / 2 + ys) / 6) for i in range(7)]
    for i in range(1, 9):
        t = math.pi - (math.pi / 2) * i / 8
        path.append((R + R * math.cos(t), ys + R * math.sin(t)))
    path.append((R + L, ys + R))
    ou = -(R + L + hl) / 2 + 9 * k   # 몸통이 왼쪽 실선에 붙지 않게, 그림 가운데가 차로 가운데쯤
    pts = [(x0 + u + ou + lean * v, y0 - v) for u, v in path]
    Lp, Rp = [], []
    for i, (x, y) in enumerate(pts):
        xa, ya = pts[max(0, i - 1)]
        xb, yb = pts[min(len(pts) - 1, i + 1)]
        dx, dy = xb - xa, yb - ya
        n = math.hypot(dx, dy) or 1.0
        nx, ny = -dy / n, dx / n
        Lp.append((x + nx * wd, y + ny * wd)); Rp.append((x - nx * wd, y - ny * wd))
    ex, ey = pts[-1]
    head = [(ex, ey - hw), (ex + hl, ey), (ex, ey + hw)]
    return Lp + head + Rp[::-1]


def arrow_bend45(cx, z, side=1, sh=None):
    """v298 (부모 세션, 네이버 수원신갈IC 334m): 네이버 ↱ — 곧은 몸통 끝만 45° 오른쪽으로 꺾인다 (머리가 오른쪽을 가리키면 AI 가 갈고리·지팡이로 그렸다).
    v298b (운전자가 1060 그림 위에 빨간 화살표를 그려 보냄): 몸통은 옆 차로 화살표처럼 차로를 따라 원근대로 기울고, 끝은 그 몸통에서 45° 오른쪽 —
    오른쪽 차로에서는 머리가 화면에서 거의 위를 가리킨다"""
    xc = cx + (shift(z, side, sh) if sh else 0.0)
    x0, y0 = proj(xc, z)
    # 차로가 화면에서 올라가는 방향 (앞뒤 1.5m 를 투영) — s 는 위쪽, r 은 그 오른쪽 수직
    xa, ya = proj(cx + (shift(z - 1.5, side, sh) if sh else 0.0), z - 1.5)
    xb, yb = proj(cx + (shift(z + 1.5, side, sh) if sh else 0.0), z + 1.5)
    n0 = math.hypot(xb - xa, yb - ya) or 1.0
    sx, sy = (xb - xa) / n0, (yb - ya) / n0
    up = sh.get('arrow_up') if sh else None
    if up is not None:
        # v315 tc1 (운전자 12/2 '분당수서 그림이 이상하게 생겼는데'): 가장 오른쪽 차로는 원근으로 크게 기울어 45° 꺾어도 머리가 위를 가리켜
        #   AI 가 ↰ 로 그렸다 (후보 16장 모두). 몸통은 화면에서 거의 곧게(up = 차로 기울기 중 남길 몫), 끝은 70° 오른쪽 — 네이버 '수서' ↱
        sx, sy = sx * up, -1.0 + (sy + 1.0) * up
        n1 = math.hypot(sx, sy) or 1.0
        sx, sy = sx / n1, sy / n1
    rx, ry = -sy, sx
    k = F / z / 30.0 * (sh.get('arrow_k', 1.0) if sh else 1.0)   # v318 ys1: 네이버처럼 작은 ↱
    Hh, wd, hl, hw = 92 * k, 10 * k, 27 * k, 22 * k
    ys, L = 0.12 * Hh, 0.30 * Hh
    ca, sa = (math.cos(math.radians(70)), math.sin(math.radians(70))) if up is not None else (math.sqrt(0.5), math.sqrt(0.5))
    path = [(0.0, -Hh / 2 + i * (Hh / 2 + ys) / 6) for i in range(7)] + [(L * sa * i / 4, ys + L * ca * i / 4) for i in range(1, 5)]
    ou = -L * sa / 2
    pts = [(x0 + (u + ou) * rx + v * sx, y0 + (u + ou) * ry + v * sy) for u, v in path]
    Lp, Rp = [], []
    for i, (x, y) in enumerate(pts):
        xa, ya = pts[max(0, i - 1)]
        xb, yb = pts[min(len(pts) - 1, i + 1)]
        dx, dy = xb - xa, yb - ya
        n = math.hypot(dx, dy) or 1.0
        nx, ny = -dy / n, dx / n
        Lp.append((x + nx * wd, y + ny * wd)); Rp.append((x - nx * wd, y - ny * wd))
    (ax, ay), (ex, ey) = pts[-2], pts[-1]
    dx, dy = ex - ax, ey - ay
    n = math.hypot(dx, dy) or 1.0
    ux, uy = dx / n, dy / n
    head = [(ex - uy * hw, ey + ux * hw), (ex + ux * hl, ey + uy * hl), (ex + uy * hw, ey - ux * hw)]
    return Lp + [head[2], head[1], head[0]] + Rp[::-1]


def lane_groups(sh):
    """갈래별 (왼쪽 X, 오른쪽 X, 시작 Z)"""
    g = {}
    for ln in sh['lanes']:
        x0, x1, s = ln[:3]
        za = lane_za(ln) or Z0
        a, b, z = g.get(s, (x0, x1, za))
        g[s] = (min(a, x0), max(b, x1), min(z, za))
    return g


def draw_base(name):
    use(name)
    sh = SHAPES[name]
    im = Image.new('RGB', (W, H))
    d = ImageDraw.Draw(im)
    for y in range(int(HZ)):
        t = y / HZ
        d.line([(0, y), (W, y)], fill=(int(110 + 110 * t), int(165 + 70 * t), int(232 + 18 * t)))
    d.rectangle([0, HZ, W, H], fill=(128, 170, 96))
    for x, w, h in [(30, 110, 70), (160, 90, 45), (720, 130, 85), (870, 80, 55), (960, 60, 75)]:
        d.rectangle([x, HZ - h, x + w, HZ], fill=(205, 210, 218))
    groups = lane_groups(sh)
    asphalt, green, white = (74, 79, 87), (0, 178, 80), (250, 250, 250)
    zs0 = sh.get('zs', ZS)
    for ex in sh.get('extra', ()):
        if ex['kind'] in ('road', 'grass'):   # v318: 땅 다각형은 차로 밑에
            d.polygon([proj(X + shift(Z, ex.get('side', 0), sh), Z) for X, Z in ex['pts']], fill=asphalt if ex['kind'] == 'road' else (128, 170, 96))
    # 갈래마다 길 바닥 (어깨 0.8m) — 갈래가 시작하는 곳(ZS2 에서 생기는 갈래)부터
    for s, (x0, x1, za) in groups.items():
        d.polygon(strip(x0 - 0.8, x1 + 0.8, s, sh, za), fill=asphalt)
    fg = [g for g in groups.values() if g[2] <= Z0 + 0.01]
    allx0 = min(g[0] for g in fg); allx1 = max(g[1] for g in fg)
    if sh.get('apart'):
        allx1 = groups[1][1]   # v318 1060: 원주(2)는 맨 앞부터 따로 휜다 — 고어 앞 한 판은 인천 오른쪽 가장자리까지
    yel = sh.get('yellow')
    if yel or sh.get('opp'):
        # v318 (네이버 신갈분기점 355m): 1차로 왼쪽에 노란 중앙선, 그 너머 밝은 회색 분리대와 맞은편 길 (opp = 분리대 폭 m, 서하남IC 는 넓게)
        x0g = groups[0][0]
        bw = sh.get('opp') or 0.8
        d.polygon(strip(x0g - 14.0 - bw, x0g - 0.8 - bw, 0, sh), fill=(84, 88, 96))
        d.polygon(strip(x0g - 0.8 - bw, x0g - 0.8, 0, sh), fill=(168, 172, 176))
        for k in range(1, 4):
            lane_line(x0g - 0.8 - bw - 0.6 - k * LW, 0, sh, True, d, white, 0.12)
    d.polygon(strip(allx0 - 0.8, allx1 + 0.8, 0, sh, Z0, zs0), fill=asphalt)   # 고어 앞은 한 판 (모든 차로가 곧게 나란히)
    r2 = sh.get('ramp2')
    if r2:
        # v293 x41c: 고어부터 출구 연결로 오른쪽에 회색 한 차로 (앞머리는 비스듬히 넓어진다)
        xr, z2 = r2[:2]
        zt = r2[2] if len(r2) > 2 else z2 - 7.0
        wz = lambda z: LW * min(1.0, max(0.0, (z - zt) / (z2 - zt)))
        Zs = [z for z in zs() if z > zt]
        Lr = [proj(xr + shift(z, 1, sh), z) for z in Zs]
        Rr = [proj(xr + wz(z) + 0.8 + shift(z, 1, sh), z) for z in Zs]
        d.polygon(Lr + Rr[::-1], fill=asphalt)
        # 바깥 가장자리 실선: 회색 차로가 생기는 곳부터 넓어지는 모양을 따라
        Lo = [proj(xr + wz(z) - 0.16 + shift(z, 1, sh), z) for z in Zs]
        Ro = [proj(xr + wz(z) + 0.16 + shift(z, 1, sh), z) for z in Zs]
        d.polygon(Lo + Ro[::-1], fill=white)
    if sh.get('side'):
        # v263 (운전자: 네이버 성남IC 처럼 — 다른 출구가 우리 출구 차로 오른쪽에서 빗금 고어를 지나 갈라진다)
        #   고어 = 출구 차로 오른쪽 가장자리와 옆 연결로 왼쪽 가장자리 사이 삼각형 (벌어짐이 GORE_W 가 될 때까지만). 길 바닥 + 흰 빗금, 그 뒤는 풀밭
        xs, z0s = sh['side']
        GORE_W = 9.0
        zg = z0s
        while zg < 200 and shift(zg, 3, sh) < GORE_W:
            zg += 0.5
        Zs = [z for z in zs() if z0s < z < zg] + [zg]
        tri = [proj(xs, z) for z in [z0s] + Zs] + [proj(xs + shift(z, 3, sh), z) for z in Zs[::-1]]
        d.polygon(tri, fill=asphalt)
        z = z0s + 4.0
        while z < zg - 1.0:
            g = shift(z, 3, sh)
            if g > 0.7:
                a0, a1 = xs + 0.3, xs + g - 0.3
                d.polygon([proj(a0, z), proj(a1, z + 1.8), proj(a1, z + 2.6), proj(a0, z + 0.8)], fill=white)
            z += 2.4
        # 옆 연결로 앞머리: 출구 차로 어깨에서 비스듬히 넓어진다 (계단처럼 툭 생기지 않게)
        zt = z0s - 7.0
        d.polygon([proj(xs + 0.8, zt), proj(xs + LW + 0.8, z0s), proj(xs + 0.8, z0s)], fill=asphalt)
        d.polygon([proj(xs + 0.65, zt), proj(xs + 0.97, zt), proj(xs + LW + 0.16, z0s), proj(xs + LW - 0.16, z0s)], fill=white)
        lane_line(xs, 0, sh, False, d, white, 0.16, Z0, zg)   # 출구 차로 오른쪽 가장자리 (맨 앞부터 고어 끝까지)
        lane_line(xs, 3, sh, False, d, white, 0.16, z0s, ZS + 1)   # 고어 오른쪽 = 옆 연결로 왼쪽 가장자리
    go = sh['go']
    for ln in sh['lanes']:
        x0, x1, s = ln[:3]
        if s in go and not lane_za(ln):
            d.polygon(strip(x0 + 0.15, x1 - 0.15, s, sh, Z0, sh['paint_to']), fill=green)
    # 차선: 길 가장자리·갈래 경계(고어 뒤)는 실선, 같은 갈래 안은 점선, 고어 앞 갈래 경계(본선 | 출구)는 굵은 점선
    # v260: 두 갈래가 맞닿은 경계(본선 | 출구, 갈림길 두 무리 사이)는 고어 전까지 굵은 점선뿐 — 실선은 고어부터 (네이버 성남IC·서하남교차로)
    shared = set()
    for s1, (a0, a1, _za) in groups.items():
        for s2, (b0, b1, _zb) in groups.items():
            if sh.get('apart') and {s1, s2} == {1, 2}:
                continue   # v318: 인천 | 원주 는 맨 앞부터 실선 (각자 가장자리)
            if s1 != s2 and abs(a1 - b0) < 0.01:
                shared.add((s1, 'r')); shared.add((s2, 'l'))
    zs2 = sh.get('zs2')
    for s, (x0, x1, za) in groups.items():
        if zs2 and s == 2:
            lane_line(x0, s, sh, False, d, white, 0.16, zs2)   # v297 x42c: 다시 갈린 뒤부터 실선 (그 앞은 아래 점선)
        else:
            lane_line(x0, s, sh, False, d, white, 0.16, zs0 if (s, 'l') in shared else za)
        if zs2 and s == 1:
            lane_line(x1, s, sh, False, d, white, 0.16, zs2)
            continue
        if r2 and s == 1:
            # v293 x41c: 출구 차로 오른쪽은 고어까지 실선(길 가장자리), 그 뒤는 연결로 두 차로 사이 점선, 바깥 가장자리 실선
            zt2 = r2[2] if len(r2) > 2 else r2[1]
            lane_line(x1, s, sh, False, d, white, 0.16, za, zt2)
            lane_line(x1, s, sh, True, d, white, 0.13, zt2)
            continue
        lane_line(x1, s, sh, False, d, white, 0.16, zs0 if (s, 'r') in shared else za)
    for i, ln in enumerate(sh['lanes'][1:], 1):
        x0, x1, s = ln[:3]
        ps = sh['lanes'][i - 1][2]
        if lane_za(ln):
            continue
        if ps == s:
            # v316 (운전자 12/3 '파란 버스전용차로도 그려 주기' — 네이버는 1·2차로 사이 선이 파란 점선): bus = 그 경계 차례(1 = 1·2차로 사이)
            bus = sh.get('bus') == i
            lane_line(x0, s, sh, not (bus and sh.get('bus_solid')), d, (40, 110, 235) if bus else white, 0.16 if bus else 0.13)
        elif ps == 0 or s == 0:
            # v293 x41c (운전자가 네이버 신갈JC 원주 그림의 본선 | 출구 경계에 빨간 줄을 그어 보냄): 출구 차로는 맨 앞부터 실선으로 갈라져 그대로 휜다
            lane_line(x0, 0, sh, not sh.get('solid_split'), d, white, 0.2, Z0, zs0)
        elif not sh.get('apart'):
            lane_line(x0, 1, sh, True, d, white, 0.13, Z0, sh.get('zs2', ZS2))   # 출구 안 두 무리: 다시 갈리기 전까지는 같은 연결로
    # 노면 화살표: 앞쪽은 모두 곧게 (네이버 330m — 출구 차로도 아직 감속 차로). v293 x41c: 출구 차로는 오른쪽으로 꺾이는 ↱
    for li, ln in enumerate(sh['lanes']):
        if lane_za(ln) or (sh.get('arrows_go_only') and ln[2] not in sh['go']):
            continue
        x0, x1, s = ln[:3]
        tn = sh.get('turn', {}).get(s, 0) or (li in sh.get('turn_lanes', ()))
        glyph = (lambda c, z: arrow_bend45(c, z, s, sh)) if sh.get('arrow45') else arrow_glyph
        az = sh.get('arrow_z', (10.2, 14.5))   # v318 s564: 아주 가까운 글자 줄이면 화살표도 가깝게
        d.polygon(glyph((x0 + x1) / 2, (az[0] + az[1]) / 2) if tn else arrow_poly((x0 + x1) / 2, s, sh, az[0], az[1], 0), fill=white)
    if sh.get('gore_hatch'):
        # v298 곳마다 그림: 본선 | 출구 고어 — 두 갈래 사이 벌어진 자리를 길 바닥으로 채우고 흰 빗금 (벌어짐 6m 까지, 네이버 판교JC·서하남IC)
        xb = [ln for ln in sh['lanes'] if ln[2] != 0][0][0]
        zg = zs0
        while zg < zs0 + 120 and shift(zg, 1, sh) - shift(zg, 0, sh) < sh.get('hatch_w', 6.0):
            zg += 0.5
        Zs = [z for z in zs() if zs0 < z < zg] + [zg]
        d.polygon([proj(xb + shift(z, 0, sh), z) for z in [zs0] + Zs] + [proj(xb + shift(z, 1, sh), z) for z in Zs[::-1]], fill=asphalt)
        lane_line(xb, 0, sh, False, d, white, 0.16, zs0, zg + 40)
        lane_line(xb, 1, sh, False, d, white, 0.16, zs0, zg + 40)
        z = zs0 + 1.5
        while z < zg - 1.0:
            g = shift(z, 1, sh) - shift(z, 0, sh)
            if g > 0.6:
                a0, a1 = xb + shift(z, 0, sh) + 0.25, xb + shift(z, 1, sh) - 0.25
                d.polygon([proj(a0, z), proj(a1, z + 1.6), proj(a1, z + 2.3), proj(a0, z + 0.7)], fill=white)
            z += 2.2
    if yel:
        lane_line(groups[0][0], 0, sh, False, d, (238, 190, 40), 0.17)
    if sh.get('cushion'):
        # v318 (네이버 신갈분기점): 고어 앞 끝 충격흡수대 — 노랑·검정 줄무늬 상자, 뒤로 주황 통
        xb = [ln for ln in sh['lanes'] if ln[2] == 1][0][0] + shift(zs0, 0, sh)
        for j, zc in enumerate((zs0 + 0.3, zs0 + 1.8, zs0 + 3.3)):
            a, b = proj(xb - 0.45, zc), proj(xb + 0.45, zc)
            t = proj_h(xb, zc, 1.1 if j == 0 else 0.9)[1]
            d.rectangle([a[0], t, b[0], a[1]], fill=(240, 200, 20) if j == 0 else (235, 110, 30))
            if j == 0:
                hgt = a[1] - t
                for q in range(4):
                    y = t + hgt * (q + 0.5) / 4
                    d.line([(a[0], y + hgt * 0.1), (b[0], y - hgt * 0.1)], fill=(20, 20, 20), width=max(2, int(hgt / 10)))
    for ex in sh.get('extra', ()):
        # v318 (13·15·16번 네이버 위에서 본 구도): 땅 위 다각형 — 'road' 길 바닥 · 'yhatch' 노란 빗금 섬 · 'whatch' 흰 빗금 · 'grass' 풀밭.
        #   pts = [(X, Z), …] (갈래 side 의 휨을 따른다)
        sd = ex.get('side', 0)
        poly = [proj(X + shift(Z, sd, sh), Z) for X, Z in ex['pts']]
        kind = ex['kind']
        if kind in ('road', 'grass'):
            continue
        d.polygon(poly, fill=asphalt)
        if kind in ('yhatch', 'whatch'):
            col = (240, 196, 40) if kind == 'yhatch' else white
            m = Image.new('L', (W, H)); ImageDraw.Draw(m).polygon(poly, fill=255)
            lay = Image.new('RGB', (W, H), asphalt); dl = ImageDraw.Draw(lay)
            for k in range(-W, 2 * W, 26):
                dl.line([(k, 0), (k + H, H)], fill=col, width=9)
            im.paste(lay, (0, 0), m)
            d.line(poly + [poly[0]], fill=col, width=5)
        for X0, Z0_, X1, Z1_, dash in ex.get('lines', ()):
            pa, pb = proj(X0, Z0_), proj(X1, Z1_)
            d.line([pa, pb], fill=white, width=4)
    for xa, sa, xb, sb, zb in sh.get('side_hatch', ()):
        # v318 s564 (네이버 수원신갈IC): 분홍 차로 양옆 빗금 띠 (갈래 사이 칠한 섬) — 두 갈래가 벌어지면 고어처럼 넓어진다 (zb 까지)
        z = Z0
        while z < zb:
            a0, a1 = xa + shift(z, sa, sh) + 0.15, xb + shift(z, sb, sh) - 0.15
            d.polygon([proj(a0, z), proj(a1, z + 0.9), proj(a1, z + 1.3), proj(a0, z + 0.4)], fill=white)
            z += 0.9 if z < 8 else 1.4
    if sh.get('wall_l'):
        # v318 s538 (네이버 수원신갈IC 199m): 1차로 왼쪽 흰 실선 바로 너머 높은 콘크리트 벽 (길을 따라 휜다)
        hw = sh['wall_l']
        xl = groups[0][0] - 0.9
        Zs = [z for z in zs() if z < 300]
        top = [proj_h(xl + shift(z, 0, sh), z, hw) for z in Zs]
        bot = [proj(xl + shift(z, 0, sh), z) for z in Zs]
        d.polygon(bot + top[::-1], fill=(176, 178, 180))
        d.line(top, fill=(140, 142, 146), width=4)
    if sh.get('overpass'):
        # v318 s538: 멀리 길 위로 가로지르는 고가 (콘크리트 띠 + 왼쪽 기둥)
        zo = sh['overpass']
        piers = sh.get('piers', (groups[0][0] - 3.0 + shift(zo, 0, sh),))   # v318 tc1: 기둥 자리 (X, m)
        y0 = proj_h(0, zo, 9.0)[1]; y1 = proj_h(0, zo, 6.5)[1]
        d.rectangle([0, y0, W, y1], fill=(150, 154, 160))
        d.rectangle([0, y0 - 6, W, y0], fill=(120, 124, 130))
        for X in piers:
            px = proj(X, zo)[0]; pw = max(10, F * 1.0 / zo)
            d.rectangle([px - pw, y1, px + pw, proj(0, zo)[1]], fill=(160, 162, 166))
    if sh.get('wall'):
        # v298 곳마다 그림 (네이버 수원신갈IC): 출구 오른쪽 가장자리를 따라 높은 투명 방음벽 (기둥 4m 마다)
        hw = sh['wall']
        xr = max(ln[1] for ln in sh['lanes'] if not lane_za(ln)) + 1.2
        sr = sh['lanes'][-1][2]
        Zs = [z for z in zs() if z < 260]
        top = [proj_h(xr + shift(z, sr, sh), z, hw) for z in Zs]
        bot = [proj(xr + shift(z, sr, sh), z) for z in Zs]
        d.polygon(bot + top[::-1], fill=(196, 210, 214))
        z = Z0 + 1.0
        while z < 200:
            d.line([proj(xr + shift(z, sr, sh), z), proj_h(xr + shift(z, sr, sh), z, hw)], fill=(150, 160, 168), width=max(1, int(28 / z)))
            z += 4.0
        d.line(top, fill=(150, 160, 168), width=3)
    if zs2:
        # v297 x42c: 다시 갈리는 곳 빗금 고어 (두 갈래 사이 벌어진 자리, 벌어짐 6m 까지)
        xb = [ln for ln in sh['lanes'] if ln[2] == 2][0][0]
        z = zs2 + 2.0
        while z < zs2 + 60:
            g = shift(z, 2, sh) - shift(z, 1, sh)
            if g > 6.0:
                break
            if g > 0.6:
                a0 = xb + shift(z, 1, sh) + 0.25
                a1 = xb + shift(z, 2, sh) - 0.25
                d.polygon([proj(a0, z), proj(a1, z + 1.6), proj(a1, z + 2.3), proj(a0, z + 0.7)], fill=white)
            z += 2.2
    far = sh.get('far')
    if far:
        # v293b: 오른쪽 끝 다른 연결로 (풀밭을 사이에 두고) — 회색 길, 가장자리 실선
        fsh = {'bend': {9: [(far['bend'][0], far['bend'][1], far['z0'])]}}
        xa, xb = far['x'], far['x'] + far['w']
        d.polygon(strip(xa - 0.6, xb + 0.6, 9, fsh, far['z0'] - 6.0), fill=asphalt)
        lane_line(xa, 9, fsh, False, d, white, 0.16, far['z0'] - 6.0)
        lane_line(xb, 9, fsh, False, d, white, 0.16, far['z0'] - 6.0)
        lane_line((xa + xb) / 2, 9, fsh, True, d, white, 0.12, far['z0'])
    gray = (120, 128, 138)
    if sh.get('gantry') is False:
        pass   # v318 tc1: 표지는 고가에 붙어 있다 (문형 틀 없음)
    elif sh.get('pole'):
        # v318 ys1 (네이버 여수사거리): 문형 틀 대신 두 표지 사이 기둥 하나 (팔 둘에 표지가 매달림)
        px, pz = sh['pole']
        bx = proj(px, pz)[0]
        d.rectangle([bx - 9, BEAM[1] * H, bx + 9, proj(px, pz)[1]], fill=gray)
    else:
        d.rectangle([BEAM[0] * W, BEAM[1] * H, BEAM[2] * W, BEAM[3] * H], fill=gray)
        leg = max(HZ + 40, 0.56 * H)   # v318: 지평선이 그림 위로 올라간 구도(s538)에서도 기둥은 땅까지
        d.rectangle([0.035 * W, BEAM[1] * H, 0.055 * W, leg], fill=gray)
        d.rectangle([0.945 * W, BEAM[1] * H, 0.965 * W, leg], fill=gray)
    for bx in sh.get('boards', (BOARD_L, BOARD_R)):
        x0, y0, x1, y1 = bx[0] * W, bx[1] * H, bx[2] * W, bx[3] * H
        d.rounded_rectangle([x0, y0, x1, y1], radius=10, fill=(11, 122, 67))
        d.rounded_rectangle([x0 + 7, y0 + 7, x1 - 7, y1 - 7], radius=6, outline=(255, 255, 255), width=4)
    return im


def vis_y(y):
    """정사각형 y(px) → 보이는 4:3 띠의 비율"""
    return (y - Y0) / (H - Y0)


def lane_anchors(name):
    """차로마다 방면 글자 자리: [x 비율, 보이는 띠 y 비율, 경로 차로 1/0, 차로 폭(그림 폭 비율), 기울기(°, CSS skewX)] — 그림 안(2%~98%)만"""
    use(name)
    sh = SHAPES[name]
    z = sh['lz']
    out = []
    for ln in sh['lanes']:
        if lane_za(ln):
            continue
        x0, x1, s = ln[:3]
        cx = (x0 + x1) / 2 + shift(z, s, sh)
        p = proj(cx, z)
        fx = p[0] / W
        w = (proj(x1 + shift(z, s, sh), z)[0] - proj(x0 + shift(z, s, sh), z)[0]) / W
        ang = math.degrees(math.atan(cx / CAM_H))
        if 0.02 <= fx <= 0.98:
            out.append([round(fx, 3), round(vis_y(p[1]), 3), 1 if s in sh['go'] else 0, round(w, 3), round(ang, 1)])
    return out


def boards_vis(name=None):
    """표지판 (두 장, x42c 는 세 장) → 보이는 띠 비율 (x0, y0, x1, y1)"""
    bs = SHAPES[name].get('boards', (BOARD_L, BOARD_R)) if name else (BOARD_L, BOARD_R)
    return [[b[0], round(vis_y(b[1] * H), 3), b[2], round(vis_y(b[3] * H), 3)] for b in bs]


def masks(name):
    use(name)
    sh = SHAPES[name]
    mg = Image.new('L', (W, H)); mo = Image.new('L', (W, H))
    dg, do = ImageDraw.Draw(mg), ImageDraw.Draw(mo)
    for ln in sh['lanes']:
        if lane_za(ln):
            continue
        x0, x1, s = ln[:3]
        poly = strip(x0 + 0.7, x1 - 0.7, s, sh, Z0, 45.0)
        (dg if s in sh['go'] else do).polygon(poly, fill=255)
    a = np.array(mg) > 0; b = np.array(mo) > 0
    cut = int(HZ + 0.12 * (H - HZ))
    a[:cut] = False; b[:cut] = False
    return a, b


OUTER = 7.2   # v262→v263: 바깥쪽(옆에 다른 차로가 없는 쪽)은 차로 둘 폭만큼 더 (v263: 갈림길 낮 그림 f22 의 오른쪽 초록 띠) — AI 가 경로 차로를 밑그림보다 바깥으로 넓게 칠하는 일이 있다 (f22k 낮 왼쪽 초록 쐐기)


def _outer(sh, x0, x1):
    """이 차로 왼쪽·오른쪽에 다른 차로(앞쪽)가 있는가 → 바깥으로 넓힐 폭 (왼쪽, 오른쪽)"""
    fg = [ln for ln in sh['lanes'] if not lane_za(ln)]
    left = any(ln[1] <= x0 + 0.01 for ln in fg if ln[0] < x0 - 0.01)
    right = any(ln[0] >= x1 - 0.01 for ln in fg if ln[1] > x1 + 0.01)
    return (0.35 if left else OUTER), (0.35 if right else OUTER)


def _dx(m, sh):
    """v318 1060: AI 가 차로를 밑그림보다 오른쪽으로 그린 그림 — 색 바꿀 차로 자리를 그만큼 옆으로 (recolor_dx = 그림 폭 비율)"""
    dx = sh.get('recolor_dx', 0.0) * W
    if not dx:
        return m
    a = np.array(m)
    out = np.zeros_like(a)
    for y in range(a.shape[0]):
        k = int(round(dx * max(0.0, (y - HZ) / (H - HZ))))   # 그림 아래쪽만 옮기고 지평선 쪽은 그대로 (AI 차로는 앞쪽에서만 비켜 있다)
        out[y] = np.roll(a[y], k) if k else a[y]
        if k > 0:
            out[y, :k] = 0
    return Image.fromarray(out)


def route_region(name, size=(W, H)):
    use(name)
    sh = SHAPES[name]
    m = Image.new('L', (W, H))
    d = ImageDraw.Draw(m)
    for ln in sh['lanes']:
        x0, x1, s = ln[:3]
        if s in sh['go'] and not lane_za(ln):
            el, er = _outer(sh, x0, x1)
            d.polygon(strip(x0 - el, x1 + er, s, sh, Z0, sh['paint_to']), fill=255)
    m = _dx(m, sh)
    if size != (W, H):
        m = m.resize(size, Image.NEAREST)
    return np.array(m) > 0


LANE_HUE = {'b': 196, 'p': 329}
LANE_SV = {'b': (0.85, 1.32), 'p': (0.62, 1.3)}
TOP = (HZ - 10) / H    # 이 위(하늘·표지판)는 색을 바꾸지 않는다


_TRACED = ('jxs_ys1', 'jxs_1060', 'jxs_839', 'jxs_s538', 'jxs_s564', 'jxs_s151', 'jxs_tc1', 'jxs_tc2', 'jxs_1020k', 'jxs_1020', 'jxs_n222', 'jxs_1021', 'jxs_s339', 'jxs_303', 'jxs_s159', 'jxs_sh1', 'jxs_sg1', 'jxs_sp1', 'jxs_ds1', 'jxs_gd1', 'jxs_ss1', 'jxs_ss2', 'jxs_sj1', 'jxs_ys2', 'jxs_sb1', 'jxs_md1', 'jxs_jm1', 'jxs_ci1', 'jxs_bd1', 'jxs_wc3', 'jxs_ssj1', 'jxs_dso1', 'jxs_ss31', 'jxs_bdg1', 'jxs_ys31', 'jxs_nas1', 'jxs_yij1', 'jxs_yjb1', 'jxs_hes1', 'jxs_cri1', 'jxs_bdm1', 'jxs_gyn1', 'jxs_gyb1', 'jxs_cdb1', 'jxs_sjr1', 'jxs_heo1', 'jxs_hyh1', 'jxs_smk1', 'jxs_sdi1', 'jxs_bru1', 'jxs_brc1', 'jxs_sdh1', 'jxs_gks1', 'jxs_gyd1', 'jxs_gbk1', 'jxs_gle1', 'jxs_ghi1', 'jxs_pgi1', 'jxs_asb1', 'jxs_ktx1', 'jxs_cjb1', 'jxs_wga1', 'jxs_cjs1', 'jxs_nmi1', 'jxs_brs1', 'jxs_ssb1', 'jxs_jyr1', 'jxs_osn1', 'jxs_hjk1', 'jxs_nbs1', 'jxs_ssi1', 'jxs_ssw1', 'jxs_mda1', 'jxs_swb1', 'jxs_drw1', 'jxs_jys1', 'jxs_sdo1', 'jxs_sdm1', 'jxs_swd1', 'jxs_swl1', 'jxs_snb1', 'jxs_hwb1', 'jxs_wre1', 'jxs_wg11', 'jxs_wrr1', 'jxs_jrg1', 'jxs_yhg1', 'jxs_mwh1', 'jxs_yhk1', 'jxs_dbg1', 'jxs_kws1', 'jxs_hjs1', 'jxs_yhp1', 'jxs_sbu1', 'jxs_csg1', 'jxs_gkp1', 'jxs_ngy1', 'jxs_yjs1', 'jxs_dbe1', 'jxs_ghj1', 'jxs_wbt1', 'jxs_ssk1', 'jxs_tbg1', 'jxs_ssd1', 'jxs_ssu1', 'jxs_sjh1', 'jxs_ssl1', 'jxs_ysu1', 'jxs_yhy1', 'jxs_yhd1', 'jxs_geu1', 'jxs_wgs1', 'jxs_ghw1', 'jxs_dbj1', 'jxs_gjc1', 'jxs_gjj1', 'jxs_gjg1', 'jxs_yug1', 'jxs_yud1', 'jxs_hgn1', 'jxs_gyk1', 'jxs_gyh1', 'jxs_bsy1', 'jxs_yhm1', 'jxs_yjg1', 'jxs_gbo1', 'jxs_sai1', 'jxs_wrt1', 'jxs_skj1', 'jxs_shw1', 'jxs_gak1', 'jxs_hnj1', 'jxs_gjr1', 'jxs_chs1', 'jxs_cho1', 'jxs_yus1', 'jxs_hgs1', 'jxs_dsj1', 'jxs_ysy1', 'jxs_chu1', 'jxs_jbu1', 'jxs_ysm1', 'jxs_jaj1', 'jxs_smb1', 'jxs_ngr1', 'jxs_oln1', 'jxs_bpn1', 'jxs_whn1', 'jxs_djb1', 'jxs_bpl1', 'jxs_ysr1', 'jxs_yjd1', 'jxs_yji1', 'jxs_yji2', 'jxs_scj1', 'jxs_sdg1', 'jxs_oru1', 'jxs_chd1', 'jxs_olb1', 'jxs_sye1', 'jxs_ycg1', 'jxs_hcw1', 'jxs_nsp1', 'jxs_nyg1', 'jxs_jrm1', 'jxs_heg1', 'jxs_jsg1', 'jxs_gyq1', 'jxs_gyq2', 'jxs_wgy1', 'jxs_yjc1', 'jxs_gyq3', 'jxs_gnb1', 'jxs_yhb1', 'jxs_cgj1', 'jxs_jsb1', 'jxs_gyn2', 'jxs_sci1', 'jxs_npg1', 'jxs_sgj1', 'jxs_jjb1', 'jxs_grb1', 'jxs_msi1', 'jxs_bsa1', 'jxs_bsa2', 'jxs_gpk1', 'jxs_jyr2', 'jxs_mhb1', 'jxs_dgy1', 'jxs_mhx1', 'jxs_gpx1', 'jxs_ysb1', 'jxs_ycn1', 'jxs_nps1', 'jxs_ghj2', 'jxs_shg1', 'jxs_djk1', 'jxs_yhr2', 'jxs_yhr3', 'jxs_kpg1', 'jxs_ssj3', 'jxs_dyg1', 'jxs_njg1', 'jxs_gil2', 'jxs_ssb2', 'jxs_yca1', 'jxs_kpg2', 'jxs_grn1', 'jxs_grn2', 'jxs_ims1', 'jxs_hni1', 'jxs_gju1', 'jxs_gpo1', 'jxs_sas1', 'jxs_gsn1', 'jxs_bgy1', 'jxs_bgy2', 'jxs_bgy3', 'jxs_hci1', 'jxs_djn1', 'jxs_smj1', 'jxs_ssg1', 'jxs_gju2', 'jxs_sjj1', 'jxs_hni2', 'jxs_sgk1', 'jxs_dyy1', 'jxs_grk1', 'jxs_gcn1', 'jxs_gpo2', 'jxs_usj1', 'jxs_usj2', 'jxs_mjk1', 'jxs_dst1', 'jxs_yjj1', 'jxs_glj1', 'jxs_gli1', 'jxs_gli2', 'jxs_bgn1', 'jxs_bgn2', 'jxs_msa1', 'jxs_sjg1', 'jxs_sjg2', 'jxs_hwg1', 'jxs_hwg2', 'jxs_uns1', 'jxs_npo1', 'jxs_dgh1', 'jxs_sus1', 'jxs_sus2', 'jxs_pht1', 'jxs_jyu1', 'jxs_jyu2', 'jxs_hjd1', 'jxs_hjd2', 'jxs_mpg1', 'jxs_dhp1', 'jxs_hob1', 'jxs_hob2', 'jxs_dms1', 'jxs_dms2', 'jxs_sng1', 'jxs_grg1', 'jxs_scx1', 'jxs_sgx1', 'jxs_dsx1', 'jxs_snx1', 'jxs_asx1', 'jxs_gjx1', 'jxs_snx2', 'jxs_gjx2', 'jxs_pgl1', 'jxs_pgn1', 'jxs_pgb1', 'jxs_mr01', 'jxs_mr02', 'jxs_mr03', 'jxs_mr04', 'jxs_mr05', 'jxs_mr06', 'jxs_mr07', 'jxs_agc1', 'jxs_jhp1', 'jxs_njh1', 'jxs_mpc1', 'jxs_jad1', 'jxs_mda2', 'jxs_gyd2', 'jxs_chd2', 'jxs_hes2', 'jxs_mr08', 'jxs_mr09', 'jxs_mr10', 'jxs_mr11', 'jxs_mr12', 'jxs_mr13', 'jxs_mr14', 'jxs_mr15', 'jxs_mr16', 'jxs_mr17', 'jxs_mr18', 'jxs_mr19', 'jxs_mr20', 'jxs_mr21', 'jxs_mr22', 'jxs_mr23', 'jxs_mr24', 'jxs_mr25', 'jxs_mr26', 'jxs_mr27', 'jxs_mr28', 'jxs_mr29', 'jxs_mr30', 'jxs_mr31', 'jxs_mr32', 'jxs_mr33', 'jxs_mr34', 'jxs_mr35', 'jxs_mr36', 'jxs_mr37', 'jxs_mr38', 'jxs_mr39', 'jxs_mr40', 'jxs_mr41', 'jxs_mr42', 'jxs_mr43', 'jxs_mr44', 'jxs_mr45', 'jxs_mr46', 'jxs_mr47', 'jxs_mr48', 'jxs_mr49', 'jxs_mr50', 'jxs_mr51', 'jxs_mr52', 'jxs_mr53', 'jxs_mr54', 'jxs_mr55', 'jxs_mr56', 'jxs_mr57', 'jxs_mr58', 'jxs_mr59', 'jxs_mr60', 'jxs_mr61', 'jxs_mr62', 'jxs_mr63', 'jxs_mr64', 'jxs_mr65', 'jxs_mr66', 'jxs_mr67', 'jxs_mr68', 'jxs_mr69', 'jxs_mr70', 'jxs_mr71', 'jxs_mr72', 'jxs_mr73', 'jxs_mr74', 'jxs_mr75', 'jxs_mr76', 'jxs_mr77', 'jxs_mr78', 'jxs_mr79', 'jxs_mr80', 'jxs_mr81')   # v320 네이버를 따라 칠한 밑그림 (아래 jx_trace)
SKIP = ()   # v318: 색을 바꾸지 않는 칸 (보이는 띠 비율 x0, y0, x1, y1) — 지평선이 그림 위로 올라간 구도에서 표지판이 TOP 아래로 내려온다 (s564 밤 표지가 분홍)


def _skip(p):
    h, w = p.shape[:2]
    for x0, y0, x1, y1 in SKIP:
        ya, yb = int((CROP + y0 * (1 - CROP)) * h), int((CROP + y1 * (1 - CROP)) * h)
        p[max(0, ya):yb, max(0, int(x0 * w)):int(x1 * w)] = False
    return p


def _paint(a):
    r, g, b = a[..., 0].astype(int), a[..., 1].astype(int), a[..., 2].astype(int)
    p = (g > 110) & (g - r > 70) & (g - b > 35)
    p[: int(TOP * a.shape[0])] = False
    return _skip(p)


WHITE_ROUTE = ('jxs_ds1',)   # v328: 네이버가 경로 차로를 흰빛 회색으로 칠하는 곳 — 이 곳만 '_w' 그림도 만든다


def _apply(hsv, mask, c, rgb):
    if c == 'w':
        # v328 동산삼거리: 초록 칠 → 흰빛 회색 (네이버 약 225~245, 흰 선·화살표 255 보다 조금 어둡게)
        hsv[..., 1][mask] = 0   # 무채색 (채도를 조금 남기면 민트빛이 돌았다)
        v = hsv[..., 2].astype(float)
        v[mask] = np.minimum(244, 178 + v[mask] * 0.3)
        hsv[..., 2] = v.astype(np.uint8)
        return
    if c == 'n':
        # 경로가 아닌 차로(버스전용차로)로: 초록 칠을 아스팔트 회색으로 (밝기는 낮춘다)
        rgb[mask] = (np.array([78, 83, 91]) * (0.65 + 0.35 * hsv[..., 2][mask, None] / 255.0)).astype(np.uint8)
        return
    hsv[..., 0][mask] = int(LANE_HUE[c] / 360 * 255)
    ks, kv = LANE_SV[c]
    for ch, f in ((1, ks), (2, kv)):
        v = hsv[..., ch].astype(float)
        v[mask] = np.minimum(255, v[mask] * f)
        hsv[..., ch] = v.astype(np.uint8)


def recolor(im, name, c, ref=None):
    """ref: v316 낮 그림을 그대로 밤으로 바꾼 그림은 낮 그림(ref)에서 칠 자리를 찾는다 (밤 불빛에 초록이 누레져 안 잡혔다 — n222·1020k 밤 얼룩)"""
    use(name)
    a = np.asarray((ref if ref is not None else im).convert('RGB').resize(im.size))
    reg = Image.fromarray((route_region(name, im.size) * 255).astype(np.uint8), 'L')
    k = max(3, int(im.size[0] * 0.05) | 1)
    far = np.array(reg.filter(ImageFilter.MaxFilter(max(3, int(im.size[0] * 0.15) | 1)))) > 0
    reg = np.array(reg.filter(ImageFilter.MaxFilter(k))) > 0
    # v263: 지평선 가까이(고어 둘레)는 AI 가 연결로 휘는 자리를 밑그림과 다르게 그리기 쉬워 더 넓게 (갈림길 낮 그림 고어의 초록)
    hz = int(HZ / H * im.size[1])
    rows = np.zeros(reg.shape, bool)
    rows[max(0, hz - 8):hz + int(0.12 * im.size[1])] = True
    reg = reg | (far & rows)
    mask = reg & _paint(a)
    # v316 (n222 오른쪽 방음벽 옆 초록 얼룩): 칠한 차로에 붙은 진한 초록 칠은 경로 둘레 밖이라도 (지평선 아래, 칠 둘레 그림 폭 6% 안)
    near = np.array(Image.fromarray((mask * 255).astype(np.uint8), 'L').filter(ImageFilter.MaxFilter(max(3, int(im.size[0] * 0.06) | 1)))) > 0
    below = np.zeros(mask.shape, bool); below[hz:] = True
    mask = mask | (near & below & _paint(a))
    hsv = np.array(im.convert('RGB').convert('HSV'))
    _apply(hsv, mask, c, None)
    return Image.fromarray(hsv, 'HSV').convert('RGB')


def lane_region(name, k, size=(W, H)):
    use(name)
    sh = SHAPES[name]
    go = [ln for ln in sh['lanes'] if ln[2] in sh['go'] and not lane_za(ln)]
    x0, x1, s = go[k][:3]
    m = Image.new('L', (W, H))
    d = ImageDraw.Draw(m)
    el, er = _outer(sh, x0, x1)
    d.polygon(strip(x0 - (el if k == 0 else 0.0), x1 + (er if k == len(go) - 1 else 0.0), s, sh, Z0, sh['paint_to']), fill=255)
    m = _dx(m, sh)
    if size != (W, H):
        m = m.resize(size, Image.NEAREST)
    return m


def recolor_lanes(im, name, cols, ref=None):
    """경로 차로마다 색 (뒤집기 전 왼쪽부터 'g'|'p'|'b'|'n'): 판교분기점 '일산' 녹색 1 + '구리' 분홍 2 = 'gpp', 신갈분기점 '대전' 버스전용차로 'nbbb'.
    ref: v316 낮 그림을 그대로 밤으로 바꾼 그림은 칠 자리를 낮 그림(ref)에서 찾는다"""
    use(name)
    out = im.convert('RGB')
    a = np.asarray((ref if ref is not None else out).convert('RGB').resize(im.size))
    paint = _paint(a)
    hsv = np.array(out.convert('HSV'))
    hsvm = np.array(Image.fromarray(a).convert('HSV')) if ref is not None else hsv
    kk = max(3, int(im.size[0] * SHAPES[name].get('recolor_grow', 0.05)) | 1)   # v318 1060: AI 가 인천 S 를 밑그림과 조금 다르게 — 더 넓게
    rimg = Image.fromarray((route_region(name, im.size) * 255).astype(np.uint8), 'L')
    full = np.array(rimg.filter(ImageFilter.MaxFilter(kk))) > 0
    far = np.array(rimg.filter(ImageFilter.MaxFilter(max(3, int(im.size[0] * 0.15) | 1)))) > 0   # v263: 지평선 둘레는 더 넓게 (recolor 와 같게)
    hz = int(HZ / H * im.size[1])
    rows = np.zeros(full.shape, bool)
    rows[max(0, hz - 8):hz + int(0.12 * im.size[1])] = True
    full = full | (far & rows)
    # v298b (1060 · 839 밤 그림에 초록 얼룩): 그림자 진 어두운 칠(G 110 아래)도 — 경로 둘레 안에서, 칠과 같은 색조(초록 표지판은 더 푸르러 빠진다)
    rr, gg, bb = a[..., 0].astype(int), a[..., 1].astype(int), a[..., 2].astype(int)
    hh, ss_, vv = hsvm[..., 0].astype(int), hsvm[..., 1].astype(int), hsvm[..., 2].astype(int)
    # v298c (씨드림 1060: 칠이 청록빛 · 어둡다 — 색상 112 · G 76 까지): 색조를 116 까지, 채도 100 · 밝기 45 까지 (경로 둘레 안, 표지판은 TOP 위라 빠진다)
    paint = paint | (full & (hh >= 82) & (hh <= 116) & (ss_ >= 100) & (vv >= 45) & (gg - rr > 25) & (gg - bb > 0))
    regs = [np.array(lane_region(name, k, im.size)) > 0 for k in range(len(cols))]
    # v298c (운전자가 씨드림 1060 밤 그림의 원주 화살표 옆 초록 얼룩에 동그라미): 불빛에 화살표·차선 가장자리와 섞인 연한 초록(색조 74~87 · 채도 70~100)도 —
    #   차로 영역 안에서만 (바깥 풀밭은 그대로)
    paint = paint | (np.any(regs, axis=0) & (hh >= 60) & (hh <= 116) & (ss_ >= 40) & (gg - rr > 14) & (gg - bb > 14))
    paint[: int(TOP * a.shape[0])] = False
    paint = _skip(paint)
    xs = np.arange(im.size[0])[None, :].repeat(im.size[1], 0)
    # 차로 영역 밖 칠은 같은 줄에서 가운데가 가장 가까운 차로로 (예전엔 그림 전체 평균 가운데 — 원근으로 기운 차로에서 틀렸다)
    rowc = []
    for rg in regs:
        cnt = rg.sum(axis=1)
        c_ = np.where(cnt > 0, (rg * xs).sum(axis=1) / np.maximum(1, cnt), np.nan)
        ok = ~np.isnan(c_)
        if ok.any():
            c_ = np.interp(np.arange(len(c_)), np.flatnonzero(ok), c_[ok])
        else:
            c_ = np.zeros(len(c_))
        rowc.append(c_[:, None])
    dist = [np.abs(xs - c_) for c_ in rowc]
    dmin = np.min(dist, axis=0)
    grey = []
    for k, c in enumerate(cols):
        if c == 'g':
            continue
        own = regs[k] | (full & ~np.any(regs, axis=0) & (dist[k] <= dmin))
        mask = own & paint
        if name in _TRACED and c != 'n' and ((_T.TRACE[name].get('go') or [{}] * (k + 1))[k]).get('fill'):
            # v320 (부모 세션: 7번 '원주' 높이에서 분홍 가장자리가 울퉁불퉁): AI 가 그 차로 일부를 회색으로 그렸다 — 차로 칸 안 아스팔트도 칠해 흰 실선까지 매끈하게
            asp = (ss_ < 70) & (vv > 35) & (vv < 175) & (rr < 175)
            mask = mask | (regs[k] & asp)
        if c == 'n':
            grey.append(mask)
            continue
        _apply(hsv, mask, c, None)
    res = np.array(Image.fromarray(hsv, 'HSV').convert('RGB'))
    base = np.array([78, 83, 91])
    if name in _TRACED and grey:
        # v320 (부모 세션: 밤 그림의 회색으로 바꾼 차로가 본선보다 푸르스름): 그 그림 본선 아스팔트의 색으로 (밝기는 칠의 밝기를 따른다)
        ot = np.array(Image.fromarray((masks(name)[1] * 255).astype(np.uint8)).resize(im.size, Image.NEAREST)) > 0
        rgb0 = np.asarray(out)
        if ot.sum() > 200:
            base = np.median(rgb0[ot], axis=0) / 0.85
    for mask in grey:
        v = np.asarray(out.convert('HSV'))[..., 2][mask].astype(float)
        res[mask] = np.clip(base[None, :] * (0.7 + 0.3 * v[:, None] / 255.0), 0, 255).astype(np.uint8)
    return Image.fromarray(res)


def is_green(rgb):
    r, g, b = rgb[..., 0].astype(int), rgb[..., 1].astype(int), rgb[..., 2].astype(int)
    return (g > 60) & (g - r > 35) & (g - b > 12)


def check(path, name):
    """AI 그림이 구도를 지켰는지: (ok, 이유, 경로 초록 비율, 다른 차로 초록 비율)"""
    use(name)
    im = Image.open(path).convert('RGB').resize((W, H), Image.BILINEAR)
    a = np.asarray(im)
    gr = is_green(a)
    mg, mo = masks(name)
    go = gr[mg].mean() if mg.any() else 0
    ot = gr[mo].mean() if mo.any() else 0
    why = []
    if go < 0.45:
        why.append('경로 차로 초록 %.0f%%' % (go * 100))
    if ot > 0.12:
        why.append('다른 차로에 초록 %.0f%%' % (ot * 100))
    for nm, bx in zip(('왼쪽', '오른쪽', '오른쪽 끝'), SHAPES[name].get('boards', (BOARD_L, BOARD_R))):
        x0, y0, x1, y1 = int(bx[0] * W), int(bx[1] * H), int(bx[2] * W), int(bx[3] * H)
        inner = gr[y0 + 18:y1 - 18, x0 + 22:x1 - 22]
        if inner.mean() < 0.35:
            why.append('%s 표지판 자리 초록 %.0f%%' % (nm, inner.mean() * 100))
    return (not why, ', '.join(why), round(float(go), 2), round(float(ot), 2))


# v320 (운전자 12/3 3차 '길 휘어진 거랑 가는 방향 너무 달라'): 곳마다 그림 여덟 곳은 네이버 화면을 그대로 따라 그린 밑그림 (tools/jx_trace.py).
#   그 이름은 아래 함수들이 jx_trace 로 넘긴다 (원근 차로 모형 대신 네이버 칠에서 찾은 경로 차로 자리)
import jx_trace as _T  # noqa: E402


def _wrap(fn, alt):
    def f(name, *a, **k):
        if name in _T.TRACE:
            return alt(name, *a, **k)
        return fn(name, *a, **k)
    f.__doc__ = fn.__doc__
    return f


def _t_use(name=None):
    global HZ, CAM_H, Z0, TOP, XOFF, SKIP
    _use0(None)
    HZ = _T.hz_px(name)
    TOP = (HZ - 10) / H
    SKIP = tuple(tuple(b) for b in _T.boards_vis(name)) + tuple(tuple(v / 100 for v in b) for b in _T.TRACE[name].get('skip', ()))   # v425 벽의 초록 띠 같은 곳


def _t_masks(name):
    _t_use(name)
    go = np.any(_T.go_masks(name), axis=0)
    ot = _T.other_mask(name)
    cut = int(HZ + 0.12 * (H - HZ))
    go = go.copy(); go[:cut] = False
    ot = ot & ~go
    return go, ot


def _t_route(name, size=(W, H)):
    _t_use(name)
    r = _T.route_full(name)
    if any(g.get('vpoly') for g in _T.TRACE[name].get('go', ())):
        r = np.any(_T.go_masks(name), axis=0)   # 그림에서 읽은 차로 칸이 있으면 그 칸 안만 (1060 원주 옆 덤불이 분홍)
    m = Image.fromarray((r * 255).astype(np.uint8), 'L')
    if size != (W, H):
        m = m.resize(size, Image.NEAREST)
    return np.array(m) > 0


def _t_lane(name, k, size=(W, H)):
    _t_use(name)
    m = Image.fromarray((_T.go_masks(name)[k] * 255).astype(np.uint8), 'L')
    if size != (W, H):
        m = m.resize(size, Image.NEAREST)
    return m


def _t_check(path, name):
    _t_use(name)
    im = Image.open(path).convert('RGB').resize((W, H), Image.BILINEAR)
    gr = is_green(np.asarray(im))
    mg, mo = _t_masks(name)
    go = gr[mg].mean() if mg.any() else 0
    ot = gr[mo].mean() if mo.any() else 0
    why = []
    if go < 0.45:
        why.append('경로 차로 초록 %.0f%%' % (go * 100))
    if ot > 0.12:
        why.append('다른 차로에 초록 %.0f%%' % (ot * 100))
    return (not why, ', '.join(why), round(float(go), 2), round(float(ot), 2))


_use0 = use
use = _wrap(use, _t_use)
draw_base = _wrap(draw_base, lambda n: (_t_use(n), _T.render(n))[1])
lane_anchors = _wrap(lane_anchors, lambda n: _T.lane_anchors(n))
boards_vis = _wrap(boards_vis, lambda n: _T.boards_vis(n))
masks = _wrap(masks, _t_masks)
route_region = _wrap(route_region, _t_route)
lane_region = _wrap(lane_region, _t_lane)
_check0 = check
check = lambda path, name: (_t_check if name in _T.TRACE else _check0)(path, name)   # noqa: E731
for _n in ('jxs_sh1', 'jxs_sg1', 'jxs_sp1', 'jxs_ds1', 'jxs_gd1', 'jxs_ss1', 'jxs_ss2', 'jxs_sj1', 'jxs_ys2', 'jxs_sb1', 'jxs_md1', 'jxs_jm1', 'jxs_ci1', 'jxs_bd1', 'jxs_wc3', 'jxs_ssj1', 'jxs_dso1', 'jxs_ss31', 'jxs_bdg1', 'jxs_ys31', 'jxs_nas1', 'jxs_yij1', 'jxs_yjb1', 'jxs_hes1', 'jxs_cri1', 'jxs_bdm1', 'jxs_gyn1', 'jxs_gyb1', 'jxs_cdb1', 'jxs_sjr1', 'jxs_heo1', 'jxs_hyh1', 'jxs_smk1', 'jxs_sdi1', 'jxs_bru1', 'jxs_brc1', 'jxs_sdh1', 'jxs_gks1', 'jxs_gyd1', 'jxs_gbk1', 'jxs_gle1', 'jxs_ghi1', 'jxs_pgi1', 'jxs_asb1', 'jxs_ktx1', 'jxs_cjb1', 'jxs_wga1', 'jxs_cjs1', 'jxs_nmi1', 'jxs_brs1', 'jxs_ssb1', 'jxs_jyr1', 'jxs_osn1', 'jxs_hjk1', 'jxs_nbs1', 'jxs_ssi1', 'jxs_ssw1', 'jxs_mda1', 'jxs_swb1', 'jxs_drw1', 'jxs_jys1', 'jxs_sdo1', 'jxs_sdm1', 'jxs_swd1', 'jxs_swl1', 'jxs_snb1', 'jxs_hwb1', 'jxs_wre1', 'jxs_wg11', 'jxs_wrr1', 'jxs_jrg1', 'jxs_yhg1', 'jxs_mwh1', 'jxs_yhk1', 'jxs_dbg1', 'jxs_kws1', 'jxs_hjs1', 'jxs_yhp1', 'jxs_sbu1', 'jxs_csg1', 'jxs_gkp1', 'jxs_ngy1', 'jxs_yjs1', 'jxs_dbe1', 'jxs_ghj1', 'jxs_wbt1', 'jxs_ssk1', 'jxs_tbg1', 'jxs_ssd1', 'jxs_ssu1', 'jxs_sjh1', 'jxs_ssl1', 'jxs_ysu1', 'jxs_yhy1', 'jxs_yhd1', 'jxs_geu1', 'jxs_wgs1', 'jxs_ghw1', 'jxs_dbj1', 'jxs_gjc1', 'jxs_gjj1', 'jxs_gjg1', 'jxs_yug1', 'jxs_yud1', 'jxs_hgn1', 'jxs_gyk1', 'jxs_gyh1', 'jxs_bsy1', 'jxs_yhm1', 'jxs_yjg1', 'jxs_gbo1', 'jxs_sai1', 'jxs_wrt1', 'jxs_skj1', 'jxs_shw1', 'jxs_gak1', 'jxs_hnj1', 'jxs_gjr1', 'jxs_chs1', 'jxs_cho1', 'jxs_yus1', 'jxs_hgs1', 'jxs_dsj1', 'jxs_ysy1', 'jxs_chu1', 'jxs_jbu1', 'jxs_ysm1', 'jxs_jaj1', 'jxs_smb1', 'jxs_ngr1', 'jxs_oln1', 'jxs_bpn1', 'jxs_whn1', 'jxs_djb1', 'jxs_bpl1', 'jxs_ysr1', 'jxs_yjd1', 'jxs_yji1', 'jxs_yji2', 'jxs_scj1', 'jxs_sdg1', 'jxs_oru1', 'jxs_chd1', 'jxs_olb1', 'jxs_sye1', 'jxs_ycg1', 'jxs_hcw1', 'jxs_nsp1', 'jxs_nyg1', 'jxs_jrm1', 'jxs_heg1', 'jxs_jsg1', 'jxs_gyq1', 'jxs_gyq2', 'jxs_wgy1', 'jxs_yjc1', 'jxs_gyq3', 'jxs_gnb1', 'jxs_yhb1', 'jxs_cgj1', 'jxs_jsb1', 'jxs_gyn2', 'jxs_sci1', 'jxs_npg1', 'jxs_sgj1', 'jxs_jjb1', 'jxs_grb1', 'jxs_msi1', 'jxs_bsa1', 'jxs_bsa2', 'jxs_gpk1', 'jxs_jyr2', 'jxs_mhb1', 'jxs_dgy1', 'jxs_mhx1', 'jxs_gpx1', 'jxs_ysb1', 'jxs_ycn1', 'jxs_nps1', 'jxs_ghj2', 'jxs_shg1', 'jxs_djk1', 'jxs_yhr2', 'jxs_yhr3', 'jxs_kpg1', 'jxs_ssj3', 'jxs_dyg1', 'jxs_njg1', 'jxs_gil2', 'jxs_ssb2', 'jxs_yca1', 'jxs_kpg2', 'jxs_grn1', 'jxs_grn2', 'jxs_ims1', 'jxs_hni1', 'jxs_gju1', 'jxs_gpo1', 'jxs_sas1', 'jxs_gsn1', 'jxs_bgy1', 'jxs_bgy2', 'jxs_bgy3', 'jxs_hci1', 'jxs_djn1', 'jxs_smj1', 'jxs_ssg1', 'jxs_gju2', 'jxs_sjj1', 'jxs_hni2', 'jxs_sgk1', 'jxs_dyy1', 'jxs_grk1', 'jxs_gcn1', 'jxs_gpo2', 'jxs_usj1', 'jxs_usj2', 'jxs_mjk1', 'jxs_dst1', 'jxs_yjj1', 'jxs_glj1', 'jxs_gli1', 'jxs_gli2', 'jxs_bgn1', 'jxs_bgn2', 'jxs_msa1', 'jxs_sjg1', 'jxs_sjg2', 'jxs_hwg1', 'jxs_hwg2', 'jxs_uns1', 'jxs_npo1', 'jxs_dgh1', 'jxs_sus1', 'jxs_sus2', 'jxs_pht1', 'jxs_jyu1', 'jxs_jyu2', 'jxs_hjd1', 'jxs_hjd2', 'jxs_mpg1', 'jxs_dhp1', 'jxs_hob1', 'jxs_hob2', 'jxs_dms1', 'jxs_dms2', 'jxs_sng1', 'jxs_grg1', 'jxs_scx1', 'jxs_sgx1', 'jxs_dsx1', 'jxs_snx1', 'jxs_asx1', 'jxs_gjx1', 'jxs_snx2', 'jxs_gjx2', 'jxs_pgl1', 'jxs_pgn1', 'jxs_pgb1', 'jxs_mr01', 'jxs_mr02', 'jxs_mr03', 'jxs_mr04', 'jxs_mr05', 'jxs_mr06', 'jxs_mr07', 'jxs_agc1', 'jxs_jhp1', 'jxs_njh1', 'jxs_mpc1', 'jxs_jad1', 'jxs_mda2', 'jxs_gyd2', 'jxs_chd2', 'jxs_hes2', 'jxs_mr08', 'jxs_mr09', 'jxs_mr10', 'jxs_mr11', 'jxs_mr12', 'jxs_mr13', 'jxs_mr14', 'jxs_mr15', 'jxs_mr16', 'jxs_mr17', 'jxs_mr18', 'jxs_mr19', 'jxs_mr20', 'jxs_mr21', 'jxs_mr22', 'jxs_mr23', 'jxs_mr24', 'jxs_mr25', 'jxs_mr26', 'jxs_mr27', 'jxs_mr28', 'jxs_mr29', 'jxs_mr30', 'jxs_mr31', 'jxs_mr32', 'jxs_mr33', 'jxs_mr34', 'jxs_mr35', 'jxs_mr36', 'jxs_mr37', 'jxs_mr38', 'jxs_mr39', 'jxs_mr40', 'jxs_mr41', 'jxs_mr42', 'jxs_mr43', 'jxs_mr44', 'jxs_mr45', 'jxs_mr46', 'jxs_mr47', 'jxs_mr48', 'jxs_mr49', 'jxs_mr50', 'jxs_mr51', 'jxs_mr52', 'jxs_mr53', 'jxs_mr54', 'jxs_mr55', 'jxs_mr56', 'jxs_mr57', 'jxs_mr58', 'jxs_mr59', 'jxs_mr60', 'jxs_mr61', 'jxs_mr62', 'jxs_mr63', 'jxs_mr64', 'jxs_mr65', 'jxs_mr66', 'jxs_mr67', 'jxs_mr68', 'jxs_mr69', 'jxs_mr70', 'jxs_mr71', 'jxs_mr72', 'jxs_mr73', 'jxs_mr74', 'jxs_mr75', 'jxs_mr76', 'jxs_mr77', 'jxs_mr78', 'jxs_mr79', 'jxs_mr80', 'jxs_mr81'):   # v327 따라 칠하기만 하는 곳 (예전 원근 모형 없음)
    SHAPES.setdefault(_n, {})
for _n, _t in _T.TRACE.items():
    GO_N[_n] = len(_t.get('go') or [0])
    SHAPES[_n].update(recolor_grow=0.02, recolor_dx=0.0)   # 예전 밑그림에 맞춘 넓은 칠 찾기는 쓰지 않는다 (차로 자리가 네이버 칠 그대로)


def main():
    os.makedirs(REF, exist_ok=True)
    for name in SHAPES:
        if not name.startswith('jxs_'):
            continue   # v437: 모양별 공용 밑그림(jx2_<모양>.png)은 더 그리지 않는다
        p = os.path.join(REF, '%s.png' % name)
        draw_base(name).save(p)
        ok, why, go, ot = check(p, name)
        print('%-4s → %s  (밑그림 검사 %s %s, 경로 %.2f 다른 %.2f)' % (name, os.path.relpath(p, ROOT), 'OK' if ok else '✗', why, go, ot))
        print('      차로 글자', lane_anchors(name))
    print('표지판(보이는 띠)', boards_vis())


if __name__ == '__main__':
    main()
