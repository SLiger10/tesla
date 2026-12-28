"""고른 곳마다 그림(jxs_<곳>)의 차로마다 다른 색 그림 (v253 · v256 · v298)

경로 차로가 둘 이상인 그림마다 왼쪽 무리·오른쪽 무리 두 색('_gpp' 처럼, 무리 나누기는 모든 자리)과, 경로 갈래 무리만 칠한 그림('_npp' — v285).
img/ai/picks.js 에서 고른 jxs_* 그림의 원본(tools/icon-src/ai/*.png)으로 만든다.
v437: 옛 방식 그림(1판 jx_* · 2판 모양별 공용 jx2_*)은 없앴다 — 곳마다 그림만.
사용:  py -X utf8 tools/jx_variants.py
"""
import itertools
import os
import re
import sys

from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import jx_scene2  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
picks = open(os.path.join(ROOT, 'img', 'ai', 'picks.js'), encoding='utf-8').read()
n = 0
for slot, f in re.findall(r'"(jxs_[a-z0-9]+_(?:day|night))": "([^"]+)"', picks):
    shape = slot.rsplit('_', 1)[0]
    ngo = jx_scene2.GO_N[shape]
    if ngo < 2:
        continue
    src = os.path.join(ROOT, 'tools', 'icon-src', 'ai', f[:-5] + '.png')
    im = Image.open(src).convert('RGB')
    im.thumbnail((640, 640), Image.LANCZOS)
    combos = set()
    if jx_scene2.SHAPES[shape].get('go') == (0,):
        continue   # v298: 곳마다 그림의 본선 그대로(1020k)는 하늘색 한 가지 (build_ai_icons 의 '_b')
    for k in range(1, ngo):
        for a, b in itertools.permutations('gpb', 2):
            combos.add(a * k + b * (ngo - k))
        # v285 (운전자 '내가 가고자 하는 방향만 색상을 칠해줘'): 갈 차로 무리가 다시 갈리면 경로 갈래 무리만 칠하고 다른 무리는 회색('n') — '_npp'(판교분기점 구리)·'_gnn'(일산)
        for c in 'gpb':
            combos.add(c * k + 'n' * (ngo - k)); combos.add('n' * k + c * (ngo - k))
    for cols in sorted(combos):
        out = os.path.join(ROOT, 'img', 'ai', f[:-5] + '_' + cols + '.webp')
        if os.path.exists(out) and '--all' not in sys.argv:
            continue   # v285: 이미 있는 그림은 그대로 (다시 만들면 바이트가 바뀌어 저장소만 커진다). 원본을 바꿨으면 --all
        jx_scene2.recolor_lanes(im, shape, list(cols)).save(out, 'WEBP', quality=86)
        n += 1
print('차로마다 다른 색 그림', n)
