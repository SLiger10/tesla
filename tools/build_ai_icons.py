"""AI 로 그린 그림(tools/icon-src/ai/<칸>__<모델>__<번호>.png, 분홍 바탕) → 앱·관리 페이지가 쓰는 투명 그림(img/ai/*.webp)

- 분홍 빼기·가장자리 색 되돌리기는 build_cars.py 와 같다 (분홍 기가 남은 그림은 manifest 에 pink 로 표시해 고를 수 없게 한다).
- 아이콘은 192×192 가운데(그림이 176px 안에), 차는 200×280(차 길이 260), 분기점 그림(가로로 넓은 장면)은 분홍이 없으니 그대로 줄인다.
- img/ai/manifest.json: 칸별 후보 목록. 관리 페이지(tools/icons.html)가 읽는다.
- 사용:  py -X utf8 tools/build_ai_icons.py      (새로 생성한 뒤 다시 돌리면 된다)
"""
import json
import os
import re
import sys
from datetime import date

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_cars  # noqa: E402  (key, check_pink 같이 쓴다)
import jx_scene  # noqa: E402  (네이버식 분기점 그림 검사)
import jx_scene2  # noqa: E402  (2판, v256)

ROOT = build_cars.ROOT
AI = build_cars.AI
OUT = os.path.join(ROOT, 'img', 'ai')
NAME = re.compile(r'^(?P<slot>[a-z0-9_]+?)__(?P<model>[a-z0-9]+)__(?P<n>\d+)\.png$')
# 생성 칸 이름 → 앱 칸 이름 (나머지는 같은 이름)
SLOT_ALIAS = {'goal3d': 'goal', 'via3d': 'via'}


def pink_count(rgba):
    A = rgba[..., 3]
    R, G, B = rgba[..., 0], rgba[..., 1], rgba[..., 2]
    return int(((A > 40) & (np.minimum(R, B) - G > 60) & (R > 150) & (B > 150)).sum())


def fit_square(rgba, size=192, inner=176):
    A = rgba[..., 3]
    ys, xs = np.nonzero((A > 128).sum(1) > 4)[0], np.nonzero((A > 128).sum(0) > 4)[0]
    if not len(ys) or not len(xs):
        return None
    y0, y1 = max(0, ys.min() - 3), min(A.shape[0], ys.max() + 4)
    x0, x1 = max(0, xs.min() - 3), min(A.shape[1], xs.max() + 4)
    crop = Image.fromarray(rgba[y0:y1, x0:x1].astype(np.uint8), 'RGBA')
    k = inner / max(crop.width, crop.height)
    w, h = max(1, round(crop.width * k)), max(1, round(crop.height * k))
    small = crop.convert('RGBa').resize((w, h), Image.LANCZOS).convert('RGBA')
    can = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    can.alpha_composite(small, ((size - w) // 2, (size - h) // 2))
    return can


def main():
    os.makedirs(OUT, exist_ok=True)
    items = []
    # 이미 만든 그림(원본보다 새 webp)은 다시 만들지 않는다 (후보가 수백 장이라 매번 전부 만들면 5분 넘게 걸렸다)
    try:
        old = {x['file']: x for x in json.load(open(os.path.join(OUT, 'manifest.json'), encoding='utf-8'))['items']}
    except (OSError, ValueError, KeyError):
        old = {}
    # v298 (jxs 밤 후보 20장 중 14장이 낮 하늘 — 2026-11-29): 2판 밤 그림은 보이는 띠 위쪽(하늘·표지 높이)이 밝으면 고를 수 없게.
    #   쓰고 있는 밤 그림은 하늘 밝기 62~76, 낮처럼 나온 밤 후보는 108~142
    def night_bad(slot, path):
        if not (slot.startswith(('jx2_', 'jxs_')) and slot.endswith('_night')):
            return ''
        a = np.asarray(Image.open(path).convert('L').resize((256, 256)), float)
        sky = a[64:100, :].mean()
        return '밤이 아닌 그림 (하늘 밝기 %d)' % sky if sky > 90 else ''

    for fn in sorted(os.listdir(AI)):
        m = NAME.match(fn)
        if not m:
            continue
        slot = SLOT_ALIAS.get(m['slot'], m['slot'])
        src = os.path.join(AI, fn)
        out = fn[:-4] + '.webp'
        path = os.path.join(OUT, out)
        kind = 'car' if slot.startswith(('car_', 'cute_')) else 'scene' if slot.startswith(('junc_', 'jx_', 'jx2_', 'jxs_')) else 'sign' if slot.startswith('sign_') else 'icon'
        pink = 0
        if out in old and os.path.exists(path) and os.path.getmtime(path) >= os.path.getmtime(src):
            it = dict(old[out])
            nb = night_bad(slot, path)
            if nb and nb not in it.get('bad', ''):
                it['bad'] = (it['bad'] + ', ' if it.get('bad') else '') + nb
            items.append(it)
            continue
        if slot.startswith(('jx2_', 'jxs_')):   # v298: jxs_<id> 곳마다 그림도 2판
            # v256 2판: 정사각형 그림 → 640×640 (앱은 아래 3/4 = 4:3, 서랍 폭 약 315px 를 DPR 2 로). 하늘색·분홍 그림도. 구도 검사
            im = Image.open(src).convert('RGB')
            im.thumbnail((640, 640), Image.LANCZOS)
            im.save(path, 'WEBP', quality=86)
            shape = (slot[4:] if slot.startswith('jx2_') else slot).rsplit('_', 1)[0]
            for c in ('b', 'p') + (('w',) if shape in jx_scene2.WHITE_ROUTE else ()):   # v328 '_w' 흰빛 칠 (동산삼거리)
                jx_scene2.recolor(im, shape, c).save(path[:-5] + '_' + c + '.webp', 'WEBP', quality=86)
            ok, why, go, ot = jx_scene2.check(src, shape)
            nb = night_bad(slot, path)
            if nb:
                ok, why = False, (why + ', ' if why else '') + nb
            it = {'slot': slot, 'kind': kind, 'file': out, 'model': m['model'], 'n': int(m['n']), 'pink': 0, 'jx': [go, ot]}
            if not ok:
                it['bad'] = why
            items.append(it)
            print('%-6s %-14s %-34s %s  %d KB' % (kind, slot, out, ('✗ ' + why) if why else '구도 OK', os.path.getsize(path) // 1024))
            continue
        if slot.startswith('jx_'):
            # 네이버식 분기점 그림 (3:2): 서랍 폭 약 330px 를 DPR 2 로. 구도 검사 — 초록이 경로 차로에만, 표지판 두 장이 제자리
            im = Image.open(src).convert('RGB')
            im.thumbnail((720, 480), Image.LANCZOS)
            im.save(path, 'WEBP', quality=86)
            shape = slot[3:].rsplit('_', 1)[0]
            # v249 갈 차로 색 두 가지 더: 하늘색(유도선 없음, 네이버 기본) · 분홍(분홍 유도선). 초록(초록 유도선)은 AI 그림 그대로
            for c in ('b', 'p'):
                jx_scene.recolor(im, shape, c).save(path[:-5] + '_' + c + '.webp', 'WEBP', quality=86)
            ok, why, go, ot = jx_scene.check(src, shape)
            it = {'slot': slot, 'kind': kind, 'file': out, 'model': m['model'], 'n': int(m['n']), 'pink': 0, 'jx': [go, ot]}
            if not ok:
                it['bad'] = why
            items.append(it)
            print('%-6s %-14s %-34s %s  %d KB' % (kind, slot, out, ('✗ ' + why) if why else '구도 OK', os.path.getsize(path) // 1024))
            continue
        if kind == 'scene':
            im = Image.open(src).convert('RGB')
            im.thumbnail((960, 400), Image.LANCZOS)   # 분기점 장면(8:3)은 서랍 320px 를 DPR 2 로
            im.save(path, 'WEBP', quality=86)
        else:
            try:
                rgba = build_cars.key(src)
            except Exception as e:
                print('  ✗ 바탕을 못 뺌 %s: %s' % (fn, e))
                continue
            pink = pink_count(rgba)
            if kind == 'car':
                im, _ = build_cars.place(rgba)
            else:
                im = fit_square(rgba)
                if im is None:
                    print('  ✗ 빈 그림', fn)
                    continue
            im.save(path, 'WEBP', quality=90, method=6)
        items.append({'slot': slot, 'kind': kind, 'file': out, 'model': m['model'], 'n': int(m['n']), 'pink': pink})
        print('%-6s %-14s %-34s 분홍 %3d  %d KB' % (kind, slot, out, pink, os.path.getsize(path) // 1024))
    man = {'date': date.today().isoformat(), 'items': items}
    with open(os.path.join(OUT, 'manifest.json'), 'w', encoding='utf-8') as fh:
        json.dump(man, fh, ensure_ascii=False, indent=1)
    print('후보 %d개 → img/ai/manifest.json' % len(items))


if __name__ == '__main__':
    main()
