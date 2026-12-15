"""고른 2판 분기점 그림(jx2)마다 실제 차로 가운데·폭 (v263, 2026-11-26 운전자 신갈 사진: 둘째 '신갈' 글자가 차로 한쪽 선에 붙어 있다 —
부모 세션 '차로 글자는 그림의 실제 차로 모양으로 가운데에')

AI 그림은 밑그림의 차로 자리를 대체로 지키지만 몇 % 씩 비켜 그린다. 밑그림 자리(app.js JX2_LANES)에 글자를 두면 선 위에 놓이는 차로가 생긴다.
그래서 그림에서 흰 차선을 찾는다:
  - 차로마다 하나씩 있는 흰 노면 화살표는 그림에서도 차로 가운데에 있다. 화살표 띠(보이는 띠 58~82%)의 흰 점을 소실점에서 글자 줄로
    투영하고, 폭이 넓은 덩어리(화살표 — 차선은 좁다)의 무게중심을 그 차로의 가운데로 쓴다. 밑그림 자리에서 차로 폭 절반 안의 것만
  - 차로마다(밑그림 글자 자리 순서) 그 자리 바로 왼쪽·오른쪽 차선 사이의 가운데와 폭. 둘 다 찾지 못하거나 폭이 밑그림의 0.6~1.5 배가 아니면 밑그림 자리
결과: img/ai/jx2_lanes.json {그림 파일: [[가운데 x, 폭, 기울기°, 맞춤 0 밑그림·1 찾음·2 눈금자], …] (JX2_LANES 차례, 그림 폭 비율)}
  — 색 바꾼 그림(_b, _gpp …)도 같은 자리. 앱은 낮·밤 그림마다 따로 글자를 얹는다
사용:  py -X utf8 tools\\jx_lanefit.py            (img/ai/picks.js 의 jx2_* 그림)
       py -X utf8 tools\\jx_lanefit.py --sheet <png>   (검사용 모아 보기: 찾은 차선·글자 자리)
"""
import json
import math
import os
import re
import sys

import numpy as np
from PIL import Image, ImageDraw

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import jx_scene2 as S  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
N = 1024


def white_points(a):
    r, g, b = a[..., 0].astype(int), a[..., 1].astype(int), a[..., 2].astype(int)
    mn = np.minimum(np.minimum(r, g), b)
    mx = np.maximum(np.maximum(r, g), b)
    m = (mn > 170) & (mx - mn < 50)
    y0 = int(S.Y0 + 0.80 * (N - S.Y0))
    m[:y0] = False
    m[N - 3:] = False
    ys, xs = np.nonzero(m)
    return xs.astype(float), ys.astype(float)


def hough_lines(xs, ys, yl, wa):
    """글자 줄(yl) 둘레 띠의 흰 점으로 직선 찾기: x = x0 + (y - yl)·tan φ, (φ, x0) 투표 → 봉우리. 반환 [(x0, 표)] — x0 는 글자 줄에서의 x"""
    if len(xs) > 40000:
        k = np.random.RandomState(1).choice(len(xs), 40000, replace=False)
        xs, ys = xs[k], ys[k]
    phis = np.radians(np.arange(-72, 72.1, 0.75))
    tb = 3.0
    nb = int(N / tb) + 1
    acc = np.zeros((len(phis), nb))
    dy = ys - yl
    for i, ph in enumerate(phis):
        x0 = xs - dy * math.tan(ph)
        idx = np.round(x0 / tb).astype(int)
        ok = (idx >= 0) & (idx < nb)
        acc[i] += np.bincount(idx[ok], minlength=nb)
    # 각도로 접어 x0 마다 가장 센 표, 이웃 x0 는 하나로
    best = acc.max(axis=0)
    sm = np.convolve(best, [1, 2, 1], mode='same') / 4.0
    thr = max(12.0, sm.max() * 0.18)
    out = []
    minsep = max(4, int(0.35 * wa / tb))
    for j in range(1, nb - 1):
        if sm[j] >= thr and sm[j] == sm[max(0, j - minsep):j + minsep + 1].max():
            out.append((j * tb, float(sm[j])))
    return out


def arrow_centres(a, yl, wa):
    """노면 화살표(차로 가운데의 흰 덩어리)의 가운데를 글자 줄(yl)로 내린 x 들 (소실점 쪽으로 투영).
    화살표 띠(보이는 띠 58~82%)의 흰 점을 소실점(밑그림)에서 글자 줄로 투영한 x 의 분포에서, 폭이 넓은 덩어리(화살표)만 — 차선은 좁다"""
    r, g, b = a[..., 0].astype(int), a[..., 1].astype(int), a[..., 2].astype(int)
    mn = np.minimum(np.minimum(r, g), b)
    mx = np.maximum(np.maximum(r, g), b)
    m = (mn > 175) & (mx - mn < 50)
    y0, y1 = int(S.Y0 + 0.58 * (N - S.Y0)), int(S.Y0 + 0.82 * (N - S.Y0))
    m[:y0] = False
    m[y1:] = False
    ys, xs = np.nonzero(m)
    if len(xs) < 50:
        return []
    vx, vy = N / 2.0, S.HZ
    xr = vx + (xs - vx) * (yl - vy) / (ys - vy)
    bw = 2.0
    h, e = np.histogram(xr, bins=np.arange(-N * 0.3, N * 1.3, bw))
    hs = np.convolve(h, np.ones(5) / 5.0, mode='same')
    on = hs > max(1.5, hs.max() * 0.04)
    out = []
    i = 0
    while i < len(on):
        if not on[i]:
            i += 1
            continue
        j = i
        while j < len(on) and on[j]:
            j += 1
        width = (j - i) * bw
        mass = h[i:j].sum()
        if width >= 0.3 * wa and mass >= 80:
            c = ((e[i:j] + bw / 2) * h[i:j]).sum() / max(1, mass)
            out.append((float(c), width, int(mass)))
        i = j
    return out


def fit(path, shape):
    S.use(shape)   # v298c: 그림마다 지평선 (곳마다 그림 vy)
    im = Image.open(path).convert('RGB').resize((N, N), Image.BILINEAR)
    a = np.asarray(im)
    anchors = S.lane_anchors(shape)
    yl = S.Y0 + anchors[0][1] * (N - S.Y0)
    wa0 = anchors[0][3] * N
    ac = arrow_centres(a, yl, wa0)
    xs_ = sorted(c for c, _, _ in ac)
    # 그림 안(2~98%)에 보이는 화살표가 차로 수와 같으면 왼쪽부터 차례로 짝짓는다 (AI 가 카메라를 더 가까이 둔 그림: 갈림길·2+2 —
    #   밑그림 자리와 차로 하나 가까이 차이 나도). 아니면 밑그림 자리에서 차로 폭 0.8 안의 가장 가까운 화살표
    vis = [c for c in xs_ if 0.02 * N <= c <= 0.98 * N]
    res = []
    if len(vis) == len(anchors):
        gaps = [vis[k + 1] - vis[k] for k in range(len(vis) - 1)]
        for k, (fx, fy, go, w, ang) in enumerate(anchors):
            g = [gaps[k - 1]] if k > 0 else []
            g += [gaps[k]] if k < len(gaps) else []
            wm = sum(g) / len(g) / N if g else w
            res.append([round(vis[k] / N, 3), round(min(max(wm, 0.6 * w), 1.6 * w), 3), 1])
        return res, (yl, xs_)
    for fx, fy, go, w, ang in anchors:
        xa, wa = fx * N, w * N
        near = [c for c in xs_ if abs(c - xa) <= 0.8 * wa]
        if near:
            c = min(near, key=lambda q: abs(q - xa))
            res.append([round(c / N, 3), w, 1])
        else:
            res.append([fx, w, 0])
    return res, (yl, xs_)


# 화살표가 그림 가장자리에 있거나 AI 가 카메라를 바짝 붙여 그린 그림(갈림길·2+2)은 차로 찾기가 틀린다 — 글자 줄에 눈금자를 대고 읽은
# 차로 가운데(차선 사이, 그림 폭 %, 밑그림 차례)로 정한다 (2026-11-26)
MANUAL = {
    'jxs_1020k_dash__s55t__1': [6.0, 19.0, 32.0, 45.5, 61.0, 74.5, 89.0],   # v322 네이버 글자 자리
    'jxs_1020_dash__sunburst26t__1': [6.0, 19.0, 32.0, 45.5, 64.0, 74.5, 89.0],   # v322 네이버 글자 자리
    'jxs_n222_day__flare26v__1': [16.5, 37.5, 59.5, 81.5],   # v322 네이버 글자 자리
    'jxs_1021_day__sunburst26t__1': [18.0, 36.0, 52.5, 70.5, 87.5],   # v322 네이버 글자 자리
    'jxs_s339_day__sunburst26v__2': [14.5, 28.5, 42.5, 57.0, 71.5, 87.5],   # v322 네이버 글자 자리
    'jxs_303_dayfix__flare26w__2': [26.0, 37.5, 48.5, 58.5, 72.0, 86.5],   # v322 네이버 글자 자리
    'jxs_s159_dayfix__s55t__1': [17.5, 40.0, 63.0, 87.0, 105.0],   # v322 네이버 글자 자리
    'jxs_1020k_day__sunburst26v__2': [6.0, 19.0, 32.0, 45.5, 61.0, 74.5, 89.0],   # v322 네이버 따라 칠한 밑그림 (네이버 글자 자리)
    # v320 네이버 화면을 따라 칠한 밑그림에서 그린 그림: 차로 자리 = 네이버 글자 자리 (밑그림이 네이버와 같은 틀이고 고른 그림은 네이버 차선에 겹친다)
    'jxs_ys1_dayfix__sunburst26t__2': [13.5, 43.0, 72.5],   # v321 분리대 지운 그림
    'jxs_1060_day__sunburst26t__1': [17.5, 33.5, 49.0, 65.5, 78.5, 93.5],   # 원주는 안쪽으로 (글자가 오른쪽 끝에서 잘리지 않게)
    'jxs_839_dayfix__flare26t__1': [8.3, 22.9, 37.0, 52.1, 72.4, 87.5],
    'jxs_s538_day__sunburst26t__1': [17.7, 36.5, 55.2, 75.0],
    'jxs_s564_day__flare26t__1': [52.1],
    'jxs_s151_day__sunburst26t__1': [12.5, 33.3, 54.2, 70.8, 89.6],
    'jxs_tc1_dayfix__flare26t__2': [12.5, 30.2, 57.8, 77.6],
    'jxs_tc2_day__sunburst26t__1': [33.3, 50.0, 69.8],
    'jx2_x31_day__sunburst26e__2': [24.0, 44.0, 61.5, 83.0],
    'jx2_x22_day__sunburst26e__1': [20.5, 40.5, 60.0, 81.5],
    'jx2_x22_night__sunburst26e__1': [-3.0, 32.0, 65.0, 95.0],
    'jx2_f22_day__flare26e__2': [15.0, 38.0, 62.0, 87.0],
    'jx2_f22_night__sunburst26e__2': [12.0, 37.0, 61.5, 85.0],
    'jx2_f22k_day__flare26e__1': [5.0, 35.0, 65.0, 95.0],
    'jx2_f22k_night__sunburst26e__1': [16.0, 39.0, 60.0, 82.0],
    'jx2_s41_night__sunburst26e__2': [12.0, 30.5, 50.5, 70.5, 91.0],
    # v298 판교분기점 서울 유지 낮: AI 가 차로를 밑그림보다 넓게 그려 글자 줄에서 본선 첫 차로·출구 셋째 차로가 그림 밖 — 찾기가 두 쌍을 같은 자리로 잡았다
    'jxs_1020k_day__sunburst26e__2': [-5.0, 14.0, 32.5, 51.0, 69.0, 87.5, 105.0],
    # v298b 휘는 출구 밤 그림 둘 (x42c · 303): 찾기가 출구 두 차로를 같은 자리(87%)로 잡아 글자가 겹치고 작아졌다 — 실선 67% · 출구 사이 81.5% · 오른쪽 끝 98.5%
    'jx2_x42c_night__flare26n__2': [8.8, 25.4, 41.7, 58.2, 74.0, 89.5],
    'jxs_303_night__flare26n__2': [8.7, 25.3, 41.8, 58.2, 75.0, 91.5],   # v310 다시 잼: 실선 66.4% · 출구 사이 83.5% · 오른쪽 끝 99.4%
    # v298b 서하남IC 낮: 출구 두 차로를 73.5 · 83.4% 로 잡아 '강동 서하남' 둘이 맞붙었다 — 실선 72% · 출구 사이 90% · 오른쪽 끝은 그림 밖
    'jxs_839_day__flare26e__1': [0.5, 22.0, 42.5, 62.5, 81.0, 98.0],
    # v311·v312 탄천IC · 출퇴근 길 그림 (2026-12-02): AI 가 차로를 밑그림보다 넓게 그려 찾기가 차선 둘을 한 자리로 잡거나 선 위를 잡았다 — 글자 줄 눈금자
    'jxs_tc1_day__flare26n__2': [20.0, 40.0, 60.5, 82.0],
    # v316 다시 그린 그림 (차선이 덜 잡혀 글자가 작거나 엇나갔다 — 글자 줄에 눈금자를 대고 읽은 차로 가운데, 그림 밖은 100 넘게·0 아래)
    'jxs_839_day__flare26y__1': [2.0, 21.0, 40.5, 60.0, 78.5, 95.5],
    'jxs_1020k_day__flare26y__1': [-9.0, 14.0, 35.0, 53.5, 73.0, 93.0, 113.0],
    'jxs_s151_day__flare26y__2': [11.0, 34.0, 56.5, 78.0, 97.0],
    'jxs_1060_day__flare26y__1': [1.0, 19.0, 36.5, 53.0, 72.5, 94.0],
    'jxs_1060_day__flare26m__1': [8.7, 29.0, 46.8, 64.3, 80.5, 88.0],   # v318 눈금자 (서울 1차로는 그림 밖, 원주는 오른쪽 끝)
    'jxs_839_day__flare26m__2': [4.0, 17.0, 36.0, 54.5, 73.5, 92.5],   # v318 눈금자 (맨 왼쪽 차로는 거의 그림 밖 — 글자는 안쪽 끝에)
    'jxs_s538_day__flare26m__1': [10.0, 36.5, 60.5, 87.0],
    'jxs_s564_day__flare26m__1': [50.5],   # v318 눈금자 (가운데 분홍 한 차로)
    'jxs_s151_day__flare26m__2': [11.0, 33.0, 53.0, 75.0, 95.0],   # v318 눈금자 (위에서 본 서하남교차로)
    'jxs_tc1_day__sunburst26m__1': [13.5, 30.5, 57.5, 74.5],   # v318 눈금자 (위에서 본 탄천IC 고가)
    'jxs_tc2_day__s55m__1': [32.5, 50.5, 68.0],   # v318 눈금자 (위에서 본 탄천IC 교차로)
    'jxs_ys1_day__flare26m__2': [19.5, 44.5, 72.5],   # v318 눈금자 (네이버처럼 새로 — 본선 둘 · 성남IC)   # v318 눈금자 (AI 가 차로를 밑그림보다 넓게)
    'jxs_n222_day__flare26y__1': [-6.0, 31.0, 69.0, 106.0],
    'jxs_s339_day__flare26y__1': [-5.0, 17.0, 33.0, 49.5, 67.5, 85.5, 102.0],
    # v315 여수사거리: 글자 줄은 점선 사이라 차선이 안 잡힌다 — 화살표 줄에서 소실점으로 늘려 읽은 차로 가운데 (연결로는 실선 81% ~ 그림 끝)
    'jxs_ys1_day__flare26e__1': [5.0, 33.0, 50.0, 68.5, 92.0],
    'jxs_ys1_night__flare26e__1': [10.0, 31.5, 50.0, 70.0, 92.0],
    'jxs_tc1_night__flare26n__2': [18.5, 39.0, 60.5, 81.0],
    'jxs_tc2_day__sunburst26e__1': [20.0, 49.0, 77.0],
    'jxs_tc2_night__flare26e__1': [14.0, 46.0, 78.0],
    'jxs_s151_day__flare26e__2': [5.0, 30.5, 51.5, 70.5, 91.0],
    'jxs_s151_night__sunburst26e__1': [6.0, 31.5, 53.0, 73.5, 94.0],
    'jxs_s159_day__sunburst26e__1': [22.5, 36.5, 50.5, 65.0, 80.0],   # v314: 첫 차로는 흰 실선(15%) 오른쪽 — 예전 13% 는 그 왼쪽 갈래 위였다
    'jxs_s159_night__sunburst26e__2': [23.0, 36.5, 50.0, 63.5, 77.0],
    'jxs_n222_day__flare26e__2': [10.0, 38.0, 61.0, 84.0],
    'jxs_n222_night__flare26e__2': [12.0, 38.5, 60.0, 81.0],
    'jxs_1060k_day__sunburst26e__2': [-7.0, 14.0, 34.5, 52.5, 71.5, 92.0, 112.0],
    'jxs_1060k_night__flare26e__1': [-2.0, 18.0, 36.0, 51.0, 67.0, 85.0, 103.0],
    'jxs_1060_nightd__flare26e__2': [4.5, 19.6, 35.3, 50.4, 68.3, 84.9, 100.7],   # 낮 flare26p 2 를 밤으로 바꾼 그림: 낮 맞춤 그대로 (밤 자동 맞춤 0/7)
}


# v314 (운전자 음성 제보 2026-12-02 판교분기점 '바닥 그림 구리 일산 글씨가 삐져나와'): 차로 글자를 그림의 실제 차선에 맞추려고 글자 줄 둘레
#   (보이는 띠 62~100%)의 흰 차선을 직선으로 찾는다. 노면 화살표는 길쭉하지 않은 덩어리라 뺀다(차선·점선 조각은 길쭉하다).
#   차로 둘레 두 선을 다 찾고 서로 엇갈리지 않으면 그 차로의 가운데·폭·기울기·폭 늘어남을 잰 값으로 (맞춤 3)
def _components(m):
    parent = []

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a
    runs, prev = [], []
    for y in range(m.shape[0]):
        row = m[y]
        cur = []
        if row.any():
            d = np.diff(np.concatenate([[0], row.astype(np.int8), [0]]))
            j = 0
            for s0, e0 in zip(np.nonzero(d == 1)[0], np.nonzero(d == -1)[0]):
                lab = None
                while j < len(prev) and prev[j][1] < s0 - 1:
                    j += 1
                k = j
                while k < len(prev) and prev[k][0] <= e0:
                    pl = find(prev[k][2])
                    if lab is None:
                        lab = pl
                    elif pl != lab:
                        parent[pl] = lab
                    k += 1
                if lab is None:
                    lab = len(parent)
                    parent.append(lab)
                cur.append((s0, e0, lab))
                runs.append((y, s0, e0, lab))
        prev = cur
    groups = {}
    for y, s0, e0, lab in runs:
        groups.setdefault(find(lab), []).append((y, s0, e0))
    return list(groups.values())


def _line_points(a, night, ya, yb):
    r, g, b = a[..., 0].astype(int), a[..., 1].astype(int), a[..., 2].astype(int)
    mn = np.minimum(np.minimum(r, g), b)
    mx = np.maximum(np.maximum(r, g), b)
    m = (mn > (150 if night else 175)) & (mx - mn < 55)
    m[:int(ya)] = False
    m[int(yb):] = False
    xs, ys = [], []
    for runs in _components(m):
        if sum(e - s for _, s, e in runs) < 25:
            continue
        yy = np.concatenate([np.full(e - s, y) for y, s, e in runs]).astype(float)
        xx = np.concatenate([np.arange(s, e) for y, s, e in runs]).astype(float)
        ev = np.sort(np.linalg.eigvalsh(np.cov(np.vstack([xx, yy]))))
        el = math.sqrt(ev[1] / max(ev[0], 1e-6))
        if el >= 5.5 or (el >= 2.6 and max(e - s for _, s, e in runs) <= 0.05 * N):   # 짧은 점선 조각도 (화살표 머리는 넓다)
            xs.append(xx)
            ys.append(yy)
    if not xs:
        return np.zeros(0), np.zeros(0)
    return np.concatenate(xs), np.concatenate(ys)


def measure_lines(path, shape, lanes):
    """lanes: finish() 결과 [[가운데, 폭, 기울기°, 맞춤], …] → 차로 경계선 n+1 개 [(표, 글자 줄 x px, tan)] (못 찾으면 None)"""
    S.use(shape)
    a = np.asarray(Image.open(path).convert('RGB').resize((N, N), Image.BILINEAR))
    yl = S.Y0 + S.lane_anchors(shape)[0][1] * (N - S.Y0)
    xs, ys = _line_points(a, '_night' in os.path.basename(path), S.Y0 + 0.62 * (N - S.Y0), S.Y0 + 0.995 * (N - S.Y0))
    cs = [v[0] * N for v in lanes]
    ws = [v[1] * N for v in lanes]
    bnd = [cs[0] - ws[0] / 2] + [(cs[k] + cs[k + 1]) / 2 for k in range(len(cs) - 1)] + [cs[-1] + ws[-1] / 2]
    out = []
    for k, b in enumerate(bnd):
        lw = ws[min(len(ws) - 1, max(0, k - 1))]
        best = None
        for ph in np.radians(np.arange(-75, 75.1, 1.0)):
            if abs(b + (S.HZ - yl) * math.tan(ph) - N / 2) > 0.3 * N:   # 지평선에서 그림 가운데 쪽으로 모이는 선만
                continue
            x0s = xs - (ys - yl) * math.tan(ph)
            sel = np.abs(x0s - b) <= 0.4 * lw
            if not sel.any():
                continue
            h, e = np.histogram(x0s[sel], bins=np.arange(b - 0.4 * lw, b + 0.4 * lw + 3, 3.0))
            hs = np.convolve(h, [1, 1, 1], 'same')
            j = int(hs.argmax())
            if best is None or hs[j] > best[0]:
                best = (int(hs[j]), float(e[j] + 1.5), math.tan(ph))
        out.append(best if best and best[0] >= 250 else None)
    return out, yl


def refine(path, shape, lanes):
    """잰 경계선으로 차로마다 [가운데, 폭, 기울기°, 맞춤, 폭 늘어남(보이는 띠 높이 1 당 그림 폭 비율)].
    못 잰 경계선은 그 그림에서 잰 선들의 기울기(글자 줄 x 에 따라 곧게 — 그림마다 소실점)로, 잰 선이 둘이 안 되면 그림 소실점으로 잇는다.
    맞춤은 두 선 다 잼 3, 하나만 4, 둘 다 어림 그대로"""
    try:
        L, yl = measure_lines(path, shape, lanes)
    except Exception as e:   # noqa: BLE001
        print('  선 찾기 실패', e)
        return lanes, 0
    ya, yb = S.Y0 + 0.62 * (N - S.Y0) - yl, N - yl
    cs = [v[0] * N for v in lanes]
    ws = [v[1] * N for v in lanes]
    bnd = [cs[0] - ws[0] / 2] + [(cs[k] + cs[k + 1]) / 2 for k in range(len(cs) - 1)] + [cs[-1] + ws[-1] / 2]
    # 잰 선이 옆 선과 엇갈리면(띠 위·아래 어디서든 차로 폭 45% 보다 가까우면) 버린다
    for k in range(len(L)):
        if L[k] is None:
            continue
        lw = ws[min(len(ws) - 1, max(0, k - 1))]
        if abs(L[k][1] - bnd[k]) > 0.4 * lw:
            L[k] = None
    for k in range(len(L) - 1):
        a, b = L[k], L[k + 1]
        if a and b and any(b[1] + dy * b[2] - (a[1] + dy * a[2]) < 0.45 * ws[k] * (yl + dy - S.HZ) / (yl - S.HZ) for dy in (ya, 0, yb)):   # 멀수록 차로가 좁다
            L[k if a[0] < b[0] else k + 1] = None
    got = [(l[1], l[2]) for l in L if l]
    if len(got) >= 2:
        xs_ = np.array([g[0] for g in got])
        ts_ = np.array([g[1] for g in got])
        beta, alpha = np.polyfit(xs_, ts_, 1)
        tan_at = lambda x: alpha + beta * x   # noqa: E731
    else:
        tan_at = lambda x: (x - N / 2) / (yl - S.HZ)   # noqa: E731
    B = [(l[1], l[2], True) if l else (bnd[k], tan_at(bnd[k]), False) for k, l in enumerate(L)]
    # 옆 차로 하나는 좁고 하나는 넓으면 둘 사이 선을 잘못 잡은 것 (밤 x42: 첫 차로 화살표 끝을 선으로) — 그 선은 어림으로
    wd = [B[k + 1][0] - B[k][0] for k in range(len(lanes))]
    med = sorted(wd)[len(wd) // 2]
    for k in range(1, len(lanes)):
        a, b = wd[k - 1] / med, wd[k] / med
        if B[k][2] and ((a < 0.8 and b > 1.2) or (a > 1.2 and b < 0.8)):
            B[k] = (bnd[k], tan_at(bnd[k]), False)
    out, n = [], 0
    for k, v in enumerate(lanes):
        l, r = B[k], B[k + 1]
        nm = int(l[2]) + int(r[2])
        c, w = (l[0] + r[0]) / 2 / N, (r[0] - l[0]) / N
        if nm == 0 or not (abs(c - v[0]) <= 0.3 * v[1] and 0.6 * v[1] <= w <= 1.6 * v[1]):
            # 어림 가운데·폭 그대로, 기울기·폭 늘어남만 이 그림의 선 기울기로 (예전 밑그림 기울기는 AI 그림과 크게 달랐다)
            x0, x1 = (v[0] - v[1] / 2) * N, (v[0] + v[1] / 2) * N
            t0, t1 = tan_at(x0), tan_at(x1)
            out.append([v[0], v[1], round(math.degrees(math.atan((t0 + t1) / 2)), 1), v[3], round((t1 - t0) * (N - S.Y0) / N, 3)])
            continue
        n += nm == 2
        tc = (l[1] + r[1]) / 2
        out.append([round(c, 3), round(w, 3), round(math.degrees(math.atan(tc)), 1), 3 if nm == 2 else 4, round((r[1] - l[1]) * (N - S.Y0) / N, 3)])
    return out, n

def finish(res, shape):
    """[가운데, 폭, 맞춤] → [가운데, 폭, 기울기°, 맞춤]. 폭은 이웃 가운데와의 거리, 기울기는 가운데에서 다시 셈"""
    S.use(shape)
    sh = S.SHAPES[shape]
    xs = [r[0] for r in res]
    out = []
    for k, (x, w, ok) in enumerate(res):
        g = []
        if k > 0:
            g.append(xs[k] - xs[k - 1])
        if k < len(xs) - 1:
            g.append(xs[k + 1] - xs[k])
        wm = sum(g) / len(g) if g else w
        X = (x - 0.5) * N * sh['lz'] / S.F
        ang = round(math.degrees(math.atan(X / S.CAM_H)), 1)
        # v267: 가운데는 그림 밖이어도 그대로 (앱이 글자 줄 높이에서 차로가 보이는 부분의 가운데에 글자를 둔다 — 예전엔 9~91% 로 당겨 옆 글자와 붙었다)
        out.append([round(x, 3), round(max(0.1, min(0.3, wm)), 3), ang, ok])
    return out


# v318: 밑그림을 새로 그렸지만 아직 옛 그림을 쓰는 곳 (새 그림을 고르면 빼기)
KEEP_OLD = set(os.environ.get('JX_KEEP_OLD', '').split(',')) - {''}


def main():
    picks = open(os.path.join(ROOT, 'img', 'ai', 'picks.js'), encoding='utf-8').read()
    out, sheet = {}, []
    jp = os.path.join(ROOT, 'img', 'ai', 'jx2_lanes.json')
    old = json.load(open(jp, encoding='utf-8')) if os.path.exists(jp) else {}
    for slot, f in re.findall(r'"((?:jx2|jxs)_[a-z0-9]+_(?:day|night))": "([^"]+)"', picks):   # v298: 곳마다 그림 jxs_<id> 도
        shape = (slot[4:] if slot.startswith('jx2_') else slot).rsplit('_', 1)[0]
        src = os.path.join(ROOT, 'tools', 'icon-src', 'ai', f[:-5] + '.png')
        if ((f[:-5] in MANUAL and len(MANUAL[f[:-5]]) != len(S.lane_anchors(shape))) or shape in KEEP_OLD) and f in old:
            # v318: 밑그림을 새로 그렸는데 아직 옛 그림을 쓰는 곳 — 옛 맞춤 그대로 (새 그림을 고르면 그때 다시)
            out[f] = old[f]
            print('%-16s 밑그림이 바뀌어 옛 맞춤 그대로' % slot)
            continue
        res, geo = fit(src, shape)
        if f[:-5] in MANUAL:
            m = MANUAL[f[:-5]]
            assert len(m) == len(S.lane_anchors(shape)), f
            res = [[v / 100.0, a[3], 2] for v, a in zip(m, S.lane_anchors(shape))]
            geo = geo or (S.Y0 + S.lane_anchors(shape)[0][1] * (N - S.Y0), [])
        if res is None:
            print('%-16s 흰 점이 모자라 밑그림 자리' % slot)
            continue
        out[f], nm = refine(src, shape, finish(res, shape))
        moved = [round(abs(r[0] - a[0]) * 100, 1) for r, a in zip(res, S.lane_anchors(shape))]
        print('%-16s 맞춘 차로 %d/%d  옮긴 정도(그림 폭 %%) %s  잰 차선 %d/%d' % (slot, sum(r[2] for r in res), len(res), moved, nm, len(res)))
        sheet.append((slot, src, shape, res, geo))
    # v316: 낮 그림을 그대로 밤으로 바꾼 그림('_nightd__')은 어두워 차선이 잘 안 잡힌다 — 구도가 같으니 그 낮 그림의 맞춤을 그대로
    for slot, f in re.findall(r'"(jxs_[a-z0-9]+)_night": "([^"]+_nightd__[^"]+)"', picks):
        m = re.search(r'"%s_day": "([^"]+)"' % slot, picks)
        if m and m.group(1) in out:
            out[f] = out[m.group(1)]
            print('%-16s 낮 그림 맞춤 그대로 (%s)' % (slot + '_night', m.group(1)[:-5]))
    json.dump(out, open(os.path.join(ROOT, 'img', 'ai', 'jx2_lanes.json'), 'w', encoding='utf-8'), separators=(',', ':'))
    if '--sheet' in sys.argv:
        tiles = []
        for slot, src, shape, res, (yl, xl) in sheet:
            im = Image.open(src).convert('RGB').resize((N, N))
            d = ImageDraw.Draw(im)
            for x in xl:
                d.line([(x, yl - 30), (x, yl + 30)], fill=(255, 0, 0), width=3)   # 화살표에서 내린 가운데
            for (x, w, ok), a in zip([r[:3] for r in res], S.lane_anchors(shape)):
                yl = S.Y0 + a[1] * (N - S.Y0)
                d.ellipse([a[0] * N - 7, yl - 7, a[0] * N + 7, yl + 7], outline=(255, 255, 0), width=3)
                d.ellipse([x * N - 9, yl - 9, x * N + 9, yl + 9], fill=(0, 255, 255) if ok else (255, 0, 255))
            d.text((10, 270), slot, fill=(255, 255, 0))
            tiles.append(im.crop((0, 256, N, N)).resize((480, 360)))
        cols = 4
        rows = (len(tiles) + cols - 1) // cols
        sh = Image.new('RGB', (cols * 484, rows * 364), 'white')
        for i, t in enumerate(tiles):
            sh.paste(t, ((i % cols) * 484, (i // cols) * 364))
        sh.save(sys.argv[sys.argv.index('--sheet') + 1])
    print('jx2_lanes.json', len(out))


if __name__ == '__main__':
    main()
