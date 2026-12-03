"""v320 곳마다 그림 밑그림을 네이버 화면에서 그대로 따라 그린다 (운전자 12/3 3차: '길 휘어진 거랑 가는 방향 너무 달라 제대로 좀 봐줘').

예전 밑그림(jx_scene2 의 원근 차로 모형)은 휨·갈림 높이를 숫자로 맞추느라 네이버와 자꾸 어긋났다. 여기서는 네이버 화면(tools/icon-src/naver/<src>.png,
저장소에 올리지 않는다)을 색으로 나눠(아스팔트·흰 선·노란 선·파란 선·경로 칠·풀·나무·콘크리트·하늘) 단색으로 다시 칠한다.
그래서 차로 가장자리·휘는 자리·갈라지는 높이가 네이버와 같은 틀에 그대로 겹친다. 글자·화면 단추·표지판 글씨는 지우고, 표지판은 빈 판으로 칠한다.

좌표는 모두 네이버 화면(가로 900 px 로 키운 사진)의 % (왼쪽 위 0, 0).
  crop   : 그림으로 쓸 네이버 화면 칸 (테두리·둥근 모서리 밖은 뺀다) — 이 칸이 우리 그림의 보이는 4:3 띠(1024 × 768)가 된다
  sky    : 이 줄 위는 하늘 (화면 위 안내 띠도 여기서 지워진다)
  hz     : 지평선 (색 바꾸기는 이 아래만 — jx_scene2 TOP)
  boards : 앱이 글자를 쓰는 표지판 칸 (빈 판으로 칠한다)
  erase  : 지울 칸 [(x0, y0, x1, y1), 방법] — 'txt' 칸 안 흰 글자만 옆 색으로 · 'auto' 칸 전체를 칸 밖 가장 가까운 색으로 · 다른 이름은 그 갈래 색으로
  route  : 경로 칠을 찾는 네이버 색 [(src, 'pink' | 'cyan' | 'mint')]
  go     : 경로 차로마다 대강의 칸 (왼쪽부터, 다각형) — 경로 칠 ∩ 이 칸 = 그 차로 (차로마다 다른 색 그림)
  lanes  : 차로마다 앱 글자 자리 [x, y, 경로 1/0, 차로 폭, 기울기°] (네이버 글자 자리에서 읽는다)
"""
import colorsys
import os

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NAVER = os.path.join(ROOT, 'tools', 'icon-src', 'naver')
W = H = 1024
Y0 = 256
VW, VH = 1024, 768

# 갈래 (단색)
SKY, ASP, WHT, YEL, BLU, RTE, GRS, TRE, CON, ORG, DRK, BRD, BLD = range(13)
COL = {
    ASP: (74, 79, 87), WHT: (250, 250, 250), YEL: (238, 190, 40), BLU: (40, 110, 235), RTE: (0, 178, 80),
    GRS: (128, 170, 96), TRE: (62, 112, 58), CON: (176, 178, 180), ORG: (235, 110, 30), DRK: (120, 124, 130),
    BLD: (205, 210, 218),
}
NAMES = {'asp': ASP, 'wht': WHT, 'yel': YEL, 'grs': GRS, 'tre': TRE, 'con': CON, 'drk': DRK, 'rte': RTE, 'blu': BLU, 'bld': BLD, 'sky': SKY}

TRACE = {}


def _hsv(a):
    f = a.astype(np.float32) / 255.0
    r, g, b = f[..., 0], f[..., 1], f[..., 2]
    mx = f.max(-1); mn = f.min(-1); d = mx - mn
    h = np.zeros_like(mx)
    m = d > 1e-6
    rr = m & (mx == r); gg = m & (mx == g) & ~rr; bb = m & ~rr & ~gg
    h[rr] = ((g - b)[rr] / d[rr]) % 6
    h[gg] = (b - r)[gg] / d[gg] + 2
    h[bb] = (r - g)[bb] / d[bb] + 4
    h = h * 60.0
    s = np.where(mx > 1e-6, d / np.maximum(mx, 1e-6), 0)
    return h, s, mx


def route_mask(a, kind):
    h, s, v = _hsv(a)
    if kind == 'pink':
        return (((h >= 295) | (h <= 8)) & (s > 0.18) & (v > 0.45))
    if kind == 'cyan':
        return (h >= 182) & (h <= 206) & (s > 0.45) & (v > 0.55)
    if kind == 'mint':
        return (h >= 128) & (h <= 165) & (s > 0.55) & (v > 0.45)
    raise ValueError(kind)


def classify(a, hz_px):
    """네이버 화면(RGB 배열) → 갈래 지도"""
    h, s, v = _hsv(a)
    c = np.full(v.shape, ASP, np.uint8)
    c[(v >= 0.42) & (s < 0.2)] = CON
    c[(v >= 0.70) & (s < 0.16)] = WHT
    c[(v < 0.42) & (s < 0.3)] = ASP
    veg = (h >= 55) & (h <= 150) & (s >= 0.2) & (v >= 0.12)
    c[veg & (v >= 0.42)] = GRS
    c[veg & (v < 0.42)] = TRE
    c[(h >= 33) & (h <= 62) & (s > 0.42) & (v > 0.45)] = YEL
    c[((h < 30) | (h > 350)) & (s > 0.5) & (v > 0.45)] = ORG
    c[(h >= 195) & (h <= 235) & (s > 0.4) & (v > 0.42)] = BLU
    rows = np.arange(v.shape[0])[:, None] + np.zeros(v.shape, int)
    skyish = ((h >= 195) & (h <= 260) & (s > 0.25)) | ((v > 0.75) & (s < 0.25) & (h >= 180) & (h <= 260))
    c[(rows < hz_px) & skyish] = SKY
    # 흰 선 둘레 번짐(아스팔트와 흰 선 사이 회색)이 콘크리트로 잡힌다 — 얇은 콘크리트는 밝기로 흰 선 / 아스팔트에 나눈다
    con = Image.fromarray(((c == CON) * 255).astype(np.uint8))
    fat = np.array(con.filter(ImageFilter.MinFilter(7)).filter(ImageFilter.MaxFilter(7))) > 0
    thin = (c == CON) & ~fat
    c[thin & (v >= 0.6)] = WHT
    c[thin & (v < 0.6)] = ASP
    return c


def mode_filter(c, r=2, keep=()):
    k = 2 * r + 1
    best = None; arg = c.copy()
    for cl in np.unique(c):
        if cl in keep:
            continue
        m = Image.fromarray(((c == cl) * 255).astype(np.uint8)).filter(ImageFilter.BoxBlur(r))
        m = np.array(m).astype(np.int32)
        if best is None:
            best = m; arg[:] = cl
        else:
            up = m > best
            arg[up] = cl; best = np.maximum(best, m)
    for cl in keep:
        arg[c == cl] = cl
    return arg


def nearest_fill(c, unknown, allowed=None):
    """unknown 칸을 가장 가까운 아는 칸의 갈래로 (한 칸씩 번져 간다)"""
    c = c.copy(); unk = unknown.copy()
    if allowed is not None:
        unk = unk | (~np.isin(c, allowed) & unknown)
    for _ in range(400):
        if not unk.any():
            break
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            src = np.roll(np.roll(c, dy, 0), dx, 1); su = np.roll(np.roll(unk, dy, 0), dx, 1)
            take = unk & ~su
            c[take] = src[take]
            unk = unk & ~take
    return c


def _box(t, b):
    """네이버 % 칸 → 보이는 띠 px"""
    x0, y0, x1, y1 = t['crop']
    return (int((b[0] - x0) / (x1 - x0) * VW), int((b[1] - y0) / (y1 - y0) * VH),
            int((b[2] - x0) / (x1 - x0) * VW), int((b[3] - y0) / (y1 - y0) * VH))


def _pt(t, p):
    x0, y0, x1, y1 = t['crop']
    return ((p[0] - x0) / (x1 - x0) * VW, (p[1] - y0) / (y1 - y0) * VH)


def _vy(t, y):
    x0, y0, x1, y1 = t['crop']
    return (y - y0) / (y1 - y0)


def _load(t, src):
    im = Image.open(os.path.join(NAVER, src + '.png')).convert('RGB')
    x0, y0, x1, y1 = t['crop']
    w, h = im.size
    im = im.crop((int(x0 / 100 * w), int(y0 / 100 * h), int(x1 / 100 * w), int(y1 / 100 * h)))
    return np.array(im.resize((VW, VH), Image.BICUBIC))


_CACHE = {}


def build(name):
    """→ (갈래 지도 VH×VW, 경로 칠 VH×VW bool)"""
    if name in _CACHE:
        return _CACHE[name]
    t = TRACE[name]
    a = _load(t, t['src'])
    hz = int(_vy(t, t['hz']) * VH)
    c = classify(a, hz)
    rt = np.zeros(c.shape, bool)
    for src, kind in t['route']:
        rt |= route_mask(_load(t, src), kind)
    rt = np.array(Image.fromarray((rt * 255).astype(np.uint8)).filter(ImageFilter.MedianFilter(5))) > 0
    rt[:hz] = False   # 하늘(839 맑은 하늘이 하늘색 칠로 잡혔다)
    # 경로 칠 위 흰 글씨·화살표는 그대로 흰색, 칠은 경로 (네이버 분홍 갈매기 무늬도 칠)
    c[rt & (c != WHT)] = RTE
    for p in t.get('force', ()):   # [(다각형, 갈래)] — 네이버에서 잘못 잡히는 자리를 손으로
        m = Image.new('L', (VW, VH)); ImageDraw.Draw(m).polygon([_pt(t, q) for q in p[0]], fill=255)
        c[np.array(m) > 0] = NAMES[p[1]]
    brd = np.zeros(c.shape, bool)
    for b in t['boards']:
        X0, Y0_, X1, Y1 = _box(t, b)
        brd[max(0, Y0_):Y1, max(0, X0):X1] = True
    for b, how in t.get('erase', ()):
        X0, Y0_, X1, Y1 = _box(t, b)
        reg = np.zeros(c.shape, bool); reg[max(0, Y0_):Y1, max(0, X0):X1] = True
        if how == 'txt':
            # 흰 글자 + 글자 둘레 그림자(어두운 테두리) — 칸 안에서 가장 많은 다른 갈래(차로 바닥)로 채운다
            wt = reg & (c == WHT)
            near = np.array(Image.fromarray((wt * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(7))) > 0
            vals, cnt = np.unique(c[reg & ~wt], return_counts=True)
            dom = vals[np.argmax(cnt)] if len(vals) else ASP
            unk = reg & (wt | (c != dom))   # 칸은 한 차로 안 — 바닥색이 아닌 것은 모두 (글자 그림자가 두껍다)
            c = nearest_fill(c, unk)
        elif how == 'auto':
            c = np.where(reg, nearest_fill(c, reg | brd), c)   # 표지판(네이버 초록·파랑 판) 색은 옮기지 않는다
        else:
            c[reg] = NAMES[how]
    c = mode_filter(c, 1)
    c[:max(0, int(_vy(t, t['sky']) * VH))] = SKY
    rt = rt & (c == RTE) | (c == RTE)
    _CACHE[name] = (c, rt)
    return c, rt


def render(name):
    t = TRACE[name]
    c, rt = build(name)
    out = np.zeros((VH, VW, 3), np.uint8)
    for cl, col in COL.items():
        out[c == cl] = col
    sky = c == SKY
    yy = (np.arange(VH)[:, None] + Y0) / (Y0 + VH * 0.6)
    g = np.stack([110 + 110 * yy, 165 + 70 * yy, 232 + 18 * yy], -1).clip(0, 255).astype(np.uint8)
    out[sky] = np.broadcast_to(g, out.shape)[sky]
    im = Image.new('RGB', (W, H))
    d = ImageDraw.Draw(im)
    for y in range(Y0):
        tt = y / (Y0 + VH * 0.6)
        d.line([(0, y), (W, y)], fill=(int(110 + 110 * tt), int(165 + 70 * tt), int(232 + 18 * tt)))
    im.paste(Image.fromarray(out), (0, Y0))
    bc = t.get('board_col', (11, 122, 67))
    for b in t['boards']:
        X0, Y0_, X1, Y1 = _box(t, b)
        d.rounded_rectangle([X0, Y0_ + Y0, X1, Y1 + Y0], radius=8, fill=bc)
        d.rounded_rectangle([X0 + 6, Y0_ + Y0 + 6, X1 - 6, Y1 + Y0 - 6], radius=5, outline=(255, 255, 255), width=4)
    return im


def boards_vis(name):
    t = TRACE[name]
    out = []
    for b in t['boards']:
        X0, Y0_, X1, Y1 = _box(t, b)
        out.append([round(X0 / VW, 3), round(Y0_ / VH, 3), round(X1 / VW, 3), round(Y1 / VH, 3)])
    return out


def hz_px(name):
    """지평선 (정사각형 px)"""
    t = TRACE[name]
    return Y0 + _vy(t, t['hz']) * VH


def _full(m):
    """보이는 띠 mask → 정사각형 mask"""
    o = np.zeros((H, W), bool); o[Y0:] = m
    return o


def route_full(name):
    c, rt = build(name)
    return _full(rt)


def go_masks(name):
    """경로 차로마다 (정사각형 bool) — 그 차로의 네이버 칠(r) ∩ 그 차로 칸(poly). 둘 다 없으면 경로 칠 전체"""
    if ('go', name) in _CACHE:
        return _CACHE[('go', name)]
    t = TRACE[name]
    c, rt = build(name)
    out = []
    for g in t.get('go') or [{}]:
        m = rt.copy()
        if g.get('r'):
            m &= np.array(Image.fromarray((route_mask(_load(t, g['r'][0]), g['r'][1]) * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(5))) > 0
        if g.get('poly'):
            pm = Image.new('L', (VW, VH)); ImageDraw.Draw(pm).polygon([_pt(t, q) for q in g['poly']], fill=255)
            m &= np.array(pm) > 0
        if g.get('vpoly'):
            # v320 (부모 세션 대조: 7번 원주 분홍이 아래에서 덜 칠해짐): 고른 AI 그림에서 읽은 차선으로 나눈 칸 (보이는 띠 %) — 경로 칠을 넓혀 그 칸과 겹친 곳
            pm = Image.new('L', (VW, VH)); ImageDraw.Draw(pm).polygon([(x / 100 * VW, y / 100 * VH) for x, y in g['vpoly']], fill=255)
            big = np.array(Image.fromarray((rt * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(61))) > 0
            m = (np.array(pm) > 0) if g.get('fill') else big & (np.array(pm) > 0)   # 칸 전체를 칠하는 차로는 칸 그대로
        out.append(_full(m))
    _CACHE[('go', name)] = out
    return out


def other_mask(name):
    """경로가 아닌 차로 (검사용): 아스팔트, 지평선 아래 12%~"""
    t = TRACE[name]
    c, rt = build(name)
    m = (c == ASP)
    cut = int(_vy(t, t['hz']) * VH + 0.12 * (VH - _vy(t, t['hz']) * VH))
    m[:cut] = False
    return _full(m)


def lane_anchors(name):
    t = TRACE[name]
    out = []
    for x, y, go, w, ang in t['lanes']:
        px, py = _pt(t, (x, y))
        out.append([round(px / VW, 3), round(py / VH, 3), go, round(w / (t['crop'][2] - t['crop'][0]), 3), ang])
    return out


# ---- 곳마다 (네이버 화면 %, 2026-12-03 3차 검토 사진 jx/r3 위쪽) ----
_C = (2, 0, 98, 97)   # 네이버 화면 테두리 안
TRACE.update({
    # 17 여수사거리 → 성남IC (네이버 176 m, 밤): 본선 곧게(차선이 왼쪽 아래에서 소실점으로), 분홍은 본선 맨 오른쪽에 굵은 흰 점선으로 붙어 가다 기둥 밑 모퉁이에서 오른쪽
    'jxs_ys1': dict(src='ys1', crop=(0, 0, 100, 100), sky=27, hz=50, route=[('ys1', 'pink')],
                    boards=[(42.6, 31.6, 64.5, 46.4), (72.4, 31.6, 94.4, 46.4)],
                    erase=[((0, 18, 34, 35), 'sky'), ((42, 26.5, 58, 31.6), 'sky'), ((61, 86, 90, 100), 'txt'), ((89.5, 86.5, 98.5, 98.5), 'auto')],
                    lanes=[[13.5, 92, 0, 31, -35], [43, 92, 0, 28.7, -14], [72.5, 92, 1, 29, 15]]),
    # 7·8 신갈분기점 북행 (네이버 355 m 원주 분홍 · 313 m 인천 초록 — 같은 화면): 서울 4 곧게, 인천 둘 S, 원주는 오른쪽 아래에서 따로
    'jxs_1060': dict(src='1060', crop=_C, sky=12, hz=37, route=[('1060', 'pink'), ('1060i', 'mint')],
                     boards=[(19.1, 20.5, 54.9, 36.8), (56.9, 21.0, 77.6, 36.5)],
                     erase=[((63.5, 14, 78.5, 20), 'sky'), ((2, 73, 9, 83), 'txt'), ((10.5, 73, 24.5, 83), 'txt'), ((27, 73, 40.5, 83), 'txt'),
                            ((42, 73, 56, 83), 'txt'), ((59, 73, 71.5, 83), 'txt'), ((73, 73, 84.5, 83), 'txt'), ((86.5, 72, 98, 84), 'txt')],
                     # 차로 나눔은 고른 낮 그림(sunburst26t 1)에서 읽은 인천 사이 점선(A)·인천 | 원주 겹선의 실선 오른쪽 끝(B, 줄마다 잰 값 — 분홍 가장자리가 매끈하게)
                     go=[dict(vpoly=[(40, 100), (80.4, 100), (75.5, 87.7), (71.6, 78.1), (67.4, 68.6), (66.7, 62.5), (69, 57.3), (74.2, 52.1), (81.4, 46), (82.7, 43.4), (100, 36), (100, 25), (40, 25)]),
                         dict(vpoly=[(80.4, 100), (75.5, 87.7), (71.6, 78.1), (67.4, 68.6), (66.7, 62.5), (69, 57.3), (74.2, 52.1), (81.4, 46), (82.7, 43.4), (100, 36), (100, 46.5), (94.7, 47.0), (91.0, 50.0), (87.3, 51.5), (84.3, 53.0), (82.8, 54.5), (81.4, 56.0), (80.6, 57.5), (79.8, 59.0), (79.2, 60.5), (78.9, 62.0), (78.8, 63.5), (79.0, 65.0), (79.3, 66.5), (80.0, 68.0), (80.7, 69.5), (81.6, 71.0), (82.5, 72.5), (83.6, 74.0), (84.5, 75.5), (85.6, 77.0), (86.6, 78.5), (87.7, 80.0), (88.8, 81.5), (89.7, 83.0), (90.7, 84.5), (91.9, 86.0), (93.1, 87.5), (94.0, 89.0), (95.2, 90.5), (96.2, 92.0), (97.1, 93.5), (97.9, 95.0), (98.8, 96.5), (99.7, 98.0), (100, 100)]),
                         dict(vpoly=[(94.7, 47.0), (91.0, 50.0), (87.3, 51.5), (84.3, 53.0), (82.8, 54.5), (81.4, 56.0), (80.6, 57.5), (79.8, 59.0), (79.2, 60.5), (78.9, 62.0), (78.8, 63.5), (79.0, 65.0), (79.3, 66.5), (80.0, 68.0), (80.7, 69.5), (81.6, 71.0), (82.5, 72.5), (83.6, 74.0), (84.5, 75.5), (85.6, 77.0), (86.6, 78.5), (87.7, 80.0), (88.8, 81.5), (89.7, 83.0), (90.7, 84.5), (91.9, 86.0), (93.1, 87.5), (94.0, 89.0), (95.2, 90.5), (96.2, 92.0), (97.1, 93.5), (97.9, 95.0), (98.8, 96.5), (99.7, 98.0), (100, 100), (100, 77), (96, 73), (92, 69), (89, 65), (88, 60), (89, 56), (91, 54), (95, 52), (100, 51), (100, 46.5)], fill=True)],
                     lanes=[[17, 78, 0, 15.5, -36], [33.5, 78, 0, 15.5, -18], [49, 78, 0, 15.5, 2], [65.5, 78, 1, 14.5, 4], [78.5, 78, 1, 13.5, 14], [92, 78, 1, 13, 24]]),
    # 12 서하남IC 북동행 (네이버 316 m): 구리·대전 4 오른쪽으로 휘어 표지판 밑으로, 파랑 둘은 고어 뒤 크게 오른쪽 (바깥 회색 차로 없음)
    'jxs_839': dict(src='839', crop=_C, sky=16, hz=41, route=[('839', 'cyan')],
                    boards=[(45.2, 20.0, 67.8, 40.0), (68.7, 20.0, 89.8, 40.0)],
                    erase=[((67.5, 10.5, 90.5, 17), 'sky'), ((67.5, 17, 90.5, 19.8), 'tre'), ((68.5, 40.2, 90, 48), 'grs'),
                           ((3.5, 79, 16, 94), 'txt'), ((17.5, 79, 30, 94), 'txt'), ((31.5, 79, 44, 94), 'txt'), ((45.5, 79, 58.5, 94), 'txt'),
                           ((63.5, 79, 78, 94), 'txt'), ((79, 79, 94, 94), 'txt')],
                    go=[dict(poly=[(55, 100), (79, 100), (76, 75), (75, 68), (86, 58), (100, 54), (100, 40), (55, 40)]),
                        dict(poly=[(79, 100), (100, 100), (100, 54), (86, 58), (75, 68), (76, 75)])],
                    lanes=[[10, 86, 0, 14, -35], [24, 86, 0, 14, -25], [37.5, 86, 0, 14, -12], [52, 86, 0, 14, 0], [71.5, 86, 1, 14, 15], [86, 86, 1, 14, 25]]),
    # 10 수원신갈IC 톨게이트 뒤 (네이버 199 m): 본선 3 은 위에서 왼쪽으로 휘어 고가 밑, 분홍은 53% 높이에서 오른쪽으로 꺾여 방음벽 뒤로
    'jxs_s538': dict(src='s538', crop=_C, sky=11, hz=41, route=[('s538', 'pink')],
                     boards=[(34.0, 12.0, 54.3, 45.5), (55.0, 12.0, 76.5, 45.5)],
                     erase=[((12.5, 75, 25.5, 84), 'txt'), ((30.5, 75, 43.5, 84), 'txt'), ((48.5, 75, 61.5, 84), 'txt'), ((67, 75, 81, 84.5), 'txt'),
                            ((6.5, 85, 21.5, 94), 'txt'), ((27.5, 85, 42.5, 94), 'txt')],
                     lanes=[[19, 82, 0, 18, -25], [37, 82, 0, 18, -10], [55, 82, 0, 18, 7], [74, 82, 1, 18, 22]]),
    # 11 수원신갈IC 오산(동탄) / 수원·신갈 (네이버 149 m): 아래 2/3 는 한 길, 표지판 바로 밑에서 둘로
    'jxs_s564': dict(src='s564', crop=_C, sky=15, hz=40, route=[('s564', 'pink')],
                     boards=[(38.0, 16.8, 56.7, 38.8), (57.6, 16.8, 76.4, 38.8)],
                     erase=[((38, 82, 67, 96), 'txt')],
                     lanes=[[52, 88, 1, 40, 0]]),
    # 13 서하남교차로 (네이버 298 m): 하남 하남 구리 곧게, 파랑 둘은 구리 옆에 붙어 올라가다 72% 높이부터 오른쪽
    'jxs_s151': dict(src='s151', crop=_C, sky=13, hz=42, route=[('s151', 'cyan')],
                     boards=[(35.0, 14.0, 53.7, 36.6), (54.1, 14.0, 77.6, 36.6)],
                     erase=[((34.5, 37, 54, 40), 'drk'), ((34.5, 40, 54, 43.5), 'asp'), ((7.5, 88.5, 20.5, 97), 'txt'), ((27.5, 88.5, 40.5, 97), 'txt'), ((47.5, 88.5, 60, 97), 'txt'),
                            ((64, 88.5, 77, 97), 'txt'), ((82, 88.5, 95, 97), 'txt')],
                     go=[dict(poly=[(60, 100), (80, 100), (76, 80), (77, 70), (85, 62), (100, 58), (100, 45), (60, 45)]),
                         dict(poly=[(80, 100), (100, 100), (100, 58), (85, 62), (77, 70), (76, 80)])],
                     lanes=[[14, 93, 0, 18, -30], [34, 93, 0, 18, -12], [54, 93, 0, 17, 3], [70, 93, 1, 16, 18], [88, 93, 1, 16, 30]]),
    # 15 탄천IC 직진 (네이버 243 m): 고가가 멀리 가로질러, 용인 | 분당 사이 물방울 섬 (가운데 높이), 수서 오른쪽은 열린 아스팔트
    'jxs_tc1': dict(src='tc1', crop=_C, sky=9, hz=40, route=[('tc1', 'pink')], board_col=(22, 84, 190),
                    boards=[(36.1, 18.4, 57.0, 33.5)],
                    erase=[((40.5, 45, 50.5, 50), 'asp'), ((53.5, 39.5, 58.5, 43.5), 'asp'), ((44.5, 50, 47.5, 53.5), 'drk'),
                           ((7.5, 81, 20.5, 91), 'txt'), ((24.5, 81, 37.5, 91), 'txt'), ((51, 81, 64.5, 91), 'txt'), ((70.5, 81, 84, 91), 'txt')],
                    lanes=[[14, 86, 0, 17, -30], [31, 86, 0, 17, -15], [57.5, 86, 1, 14, 8], [76.5, 86, 0, 16, 22]]),
    # 16 탄천IC 용인 진입 (네이버 201 m): 판교 둘 곧게 정지선까지, 파랑은 판교 옆 실선을 따라 올라가다 교차로 모퉁이에서 오른쪽
    'jxs_tc2': dict(src='tc2', crop=_C, sky=10, hz=38, route=[('tc2', 'cyan')], board_col=(22, 84, 190),
                    boards=[(48.6, 13.5, 66.4, 29.2), (67.2, 13.5, 85.3, 29.2)],
                    erase=[((41.5, 29.5, 52.5, 34.5), 'auto'), ((65.5, 44.5, 68.5, 48.5), 'auto'),
                           ((27.5, 82.5, 40.5, 91.5), 'txt'), ((43.5, 82.5, 56.5, 91.5), 'txt'), ((61.5, 82.5, 76.5, 91.5), 'txt')],
                    lanes=[[34, 87, 0, 15, -10], [50, 87, 0, 15, 0], [69, 87, 1, 18, 15]]),
})
