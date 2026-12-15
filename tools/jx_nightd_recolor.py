"""v316 (운전자 12/3 '같은 그림에서 낮과 밤만 바뀌게'): 낮 그림을 그대로 밤으로 바꾼 그림('_nightd__')의 차로 색 그림(_b · _p · _gpp …)을
낮 그림에서 찾은 칠 자리로 다시 만든다. 밤 불빛에 초록 칠이 누렇게 바뀌어 밤 그림만으로는 칠이 덜 잡혀 초록 얼룩이 남았다 (n222 · 1020k).
build_ai_icons.py · jx_variants.py 다음에 돌린다.  사용:  py -X utf8 tools/jx_nightd_recolor.py
"""
import glob
import os
import re
import sys

from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import jx_scene2  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
AI = os.path.join(ROOT, 'tools', 'icon-src', 'ai')
picks = open(os.path.join(ROOT, 'img', 'ai', 'picks.js'), encoding='utf-8').read()
n = 0
for slot, f in re.findall(r'"(jxs_[a-z0-9]+)_night": "([^"]+_nightd__[^"]+)\.webp"', picks):
    if len(sys.argv) > 1 and slot not in sys.argv[1:]:
        continue   # v327: 이름을 주면 그 곳만 (다른 곳 그림을 다시 써서 바이트만 바뀌지 않게)
    day = re.search(r'"%s_day": "([^"]+)\.webp"' % slot, picks).group(1)
    shape = slot
    night = Image.open(os.path.join(AI, f + '.png')).convert('RGB')
    night.thumbnail((640, 640), Image.LANCZOS)
    ref = Image.open(os.path.join(AI, day + '.png')).convert('RGB')
    ref.thumbnail((640, 640), Image.LANCZOS)
    for c in ('b', 'p') + (('w',) if shape in jx_scene2.WHITE_ROUTE else ()):   # v328 '_w' 흰빛 칠
        jx_scene2.recolor(night, shape, c, ref).save(os.path.join(ROOT, 'img', 'ai', f + '_' + c + '.webp'), 'WEBP', quality=86); n += 1
    for path in glob.glob(os.path.join(ROOT, 'img', 'ai', f + '_*.webp')):
        cols = path[len(os.path.join(ROOT, 'img', 'ai', f + '_')):-5]
        if len(cols) < 2 or not set(cols) <= set('gpbnw'):
            continue
        jx_scene2.recolor_lanes(night, shape, list(cols), ref).save(path, 'WEBP', quality=86); n += 1
    print(slot, f, '←', day)
print('밤 차로 색 그림', n)
