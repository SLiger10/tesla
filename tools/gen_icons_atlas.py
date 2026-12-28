"""길안내 아이콘·분기점 그림을 Atlas Cloud 이미지 모델로 그리기 (사용자가 직접 실행)

- API 키는 이 파일·채팅에 적지 않는다. 실행하는 사람이 자기 터미널에서 환경 변수로 넣는다:
    PowerShell:  $env:ATLAS_API_KEY = "<새로 발급받은 키>"
    그다음:      py -X utf8 tools\gen_icons_atlas.py
- 참고 그림(스타일·구도): tools/icon-src/ 의 사용자 그림과 ref/ 의 지금 앱 그림. GitHub Pages 주소로 넘기고 안 되면 base64.
- 결과: tools/icon-src/ai/<그림>__<모델>__<번호>.png 와 한눈에 보는 contact.png
- 비용(2026-11-14 Atlas 가격, 장당): GPT Image 2.5 Flare edit $0.005, GPT Image 2.5 Sunburst edit $0.005 (developer 판은 $0.03 으로 더 비쌈),
  GPT Image 2 developer $0.005, GPT Image 1.5 $0.005, GPT Image 2 $0.006, Seedream 5.5 $0.016, Seedream 5.0 Pro $0.036, Nano Banana 2 $0.08.
  기본: GPT Image 2.5 Flare·Sunburst × 그림 19가지 × 1장 = 38장 ≈ $0.19
- 내 차 아이콘만:  py -X utf8 tools\gen_icons_atlas.py --icons car_my,car_red,car_white --per 2   (12장 ≈ $0.06)
- 차 아이콘 전부(테슬라 7색 + 귀여운 차 4색): --icons cars --per 2
- 안내 아이콘 전부(나가기/들어가기·급회전·고가/지하차도·회전교차로·유턴·터널·톨게이트·하이패스·분기점·도착/경유 핀·분기점 그림): --icons guide --per 2
- 주의 표지 11가지(미끄러운 도로·낙석·오르막·내리막·노면 고르지 못함·횡풍·야생동물·도로 폭 좁아짐·철길 건널목·위험·과속방지턱): --icons signs --per 2
- 전부: --icons cars,guide,signs --per 2
  테슬라 앱 차 사진을 tools\icon-src
ef
ef_car_app.png 로 저장해 두면 그 느낌을 따라 그린다 (저장소에는 안 올라감)
- 애매한 칸만 다시(회전교차로·오른쪽 들어가기·직진 나가기/들어가기·지하차도 직진·옆길): --icons fix --per 3  (60장 약 $0.42, 끝나면 img/ai 까지 자동)
- 2026-11-14 다시 그리기(나가기/들어가기·고가·지하차도·옆길 16가지 + 회전교차로 4가지, 디자이너 느낌): --icons redo --per 2
  그림 없이 글로만 그린다(GPT Image 2.6 Flare·Sunburst $0.007, Ideogram v4 $0.025): 120장 약 $1.56
  도로만: --icons roads   회전교차로만: --icons rb   구도 밑그림 다시 그리기: py -I tools\ref_roads.py
- 갈림 그림: v437 고정 규칙 (운전자 2026-12-26 '초기 기존 파란색 길 이런것도 없애주고 … 기존 방식은 버려줘') — 그 자리의 네이버 화면을 따라 그린 곳마다 그림(jxs_<곳>)만 그린다:
    py -X utf8 tools\gen_icons_atlas.py --icons jxs_<곳>_day --models flare26t,sunburst26t --per 2
  옛 방식 그림(옛 파란 종류별 junc_* · 풍경 jbg · 1판 공용 jx_* · 2판 모양별 공용 jx2_*)은 더 만들지 않는다 — 시키면 멈춘다 (OLD_SLOTS · OLD_GROUPS).
- 옵션: --models flare,sunburst,gpt15   --per 2   --icons over_r,under_r   --dry (요청 없이 계획과 예상 비용만)
"""
import argparse
import base64
import json
import os
import sys
import time
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'tools', 'icon-src')
OUT = os.path.join(SRC, 'ai')
PAGES = 'https://bravecheeze.github.io/tesla-naver-cluster/tools/icon-src/'
API = 'https://api.atlascloud.ai/api/v1/model'
UA = 'tesla-naver-cluster-icons/1.0'

BG = ' Keep a solid flat magenta background (#FF00FF) everywhere outside the icon. Square 1:1, centered, nothing cut off.'
CORP = ' Clean, professional style like the Naver Map or Google Maps navigation app, not cartoonish.'
ROAD = ('Flat vector navigation icon in exactly the style of the reference image: thick dark charcoal asphalt road (#313B42) '
        'with thin white edge lines and a white dashed lane line, one bold white arrow with a large triangular arrowhead showing '
        'the path to take. Smooth even curves, crisp edges, consistent line widths, no shadows, no texture, no extra text.'
        + CORP + BG + ' ')
ARROW = ('Flat vector navigation turn icon in exactly the style of the reference image: one bold solid white arrow with rounded '
         'ends and a sharp triangular arrowhead, clean geometric shapes, no road, no shadows, no gradients, no extra text.'
         + CORP + BG + ' ')
CARS = ('Top-down view, seen from directly above, of a Tesla Model Y in exactly the style of the official Tesla phone app car '
        'render: realistic 3D render, smooth satin paint with soft studio reflections along the hood and front fenders, one huge '
        'dark tinted glass roof running from the windshield to the rear window with the seats faintly visible through the glass, '
        'thin roof seams, small side mirrors angled back, rounded short nose, wide rear haunches, nose pointing straight up, '
        'perfectly symmetric, centered, filling 85% of the image height. Remove any text, labels, padlock icon and charging cable. '
        'No logos, no ground shadow, no other objects.' + BG + ' ')
# 귀여운 차 (설정의 '초록 꼬마차' 같은 결): 위에서 본 모델 Y 를 동글동글한 스티커 그림으로
CUTE = ('Cute chibi cartoon version of a Tesla Model Y seen from directly above, for a navigation map car icon: rounded '
        'chubby proportions, big friendly headlight eyes on the front, small smile, glossy dark glass roof, soft simple shading, '
        'clean flat vector sticker style with a thick white outline, nose pointing straight up, symmetric, centered, filling 85% '
        'of the image height, no text, no logos, no ground shadow.' + BG + ' ')
# 차 참고 그림: 사용자가 테슬라 앱 화면을 ref/ref_car_app.png 로 저장해 두면 그걸 쓴다 (저장소에는 올리지 않는다: .gitignore)
CAR_APP = os.path.join(SRC, 'ref', 'ref_car_app.png')


def car_ref(c):
    return 'ref/ref_car_app.png' if os.path.exists(CAR_APP) else 'ref/ref_car_%s.png' % c


# 주의 표지 (2026-11-14 요청 '이런 것도 다 잘 만들어 줘, 야생동물은 좀… 전체적으로 퀄리티를 올려 줘'):
# 참고 그림은 빈 삼각형(ref/ref_sign.png: 앱의 빨간 테·노란 바탕). 그림 문자는 문장으로 그리게 한다 → 결과는 세 색으로 따서 SVG 로
SIGN = ('Korean road caution sign (주의표지) as a clean flat vector icon. Keep exactly the triangle of the reference image: an '
        'equilateral triangle with softly rounded corners, a thick red border (#E53935) and a bright yellow inside (#FFD200). '
        'Inside the yellow area draw ONE bold black (#111111) pictogram in the official Korean traffic sign style: ')
SIGN_END = ('. Bold, simple, well-balanced shapes with an even stroke weight that stay readable at 24 px, centered in the yellow '
            'area with comfortable margins. Exactly three flat colors (red, yellow, black). No text, no letters, no numbers, '
            'no extra symbols, no gradients, no shadows, no 3D.' + BG + ' ')
SHIELD = ' Small interstate-style shield (red top band, blue body, white border, bold white letters) in an empty corner'
# 2026-11-14 '자바스크립트로 만든 느낌이 너무 강하다, AI 로 디자이너가 만든 것처럼, 잘 나올 때까지':
# 도로 모양 안내 아이콘·회전교차로는 tools/ref_roads.py 가 그린 구도 밑그림(ref/road_<칸>.png, 갈라지는·합류하는 곳이
# 그림 높이 가운데)을 첫 그림으로, 사용자 원본(outr.webp: 가는 선·작은 방패, 사용자가 고른 느낌)을 둘째 그림으로 보낸다
DESIGN = ('Redraw image 1 as a finished, professional turn-by-turn navigation icon, as if made by a senior icon designer for a '
          'premium car navigation app (Naver Map / Tmap quality). Image 1 is only a rough layout sketch: keep its layout exactly '
          '(the same roads, the same place where the roads split or join in the vertical middle of the icon, the same arrow route, '
          'the same shield corner) but redraw every shape cleanly and beautifully. If a second image is given, match its drawing '
          'style (thin crisp lines, small neat shield). Style: flat vector, crisp and refined. Dark charcoal asphalt roads '
          '(#313B42) with thin crisp white edge lines and fine white dashed lane lines; one slim solid white arrow, narrower than '
          'a lane, following the route, with a neat sharp triangular arrowhead; smooth flowing curves with constant road width, '
          'natural merge and diverge tapers, precise alignment, balanced spacing. No outline around the whole icon, no drop '
          'shadow, no gradients, no texture, no 3D, no extra text or symbols.' + BG + ' ')
RB = ('Redraw image 1 as a finished, professional roundabout turn icon, as if made by a senior icon designer for a premium car '
      'navigation app (Naver Map quality). Keep the layout of the sketch exactly (enter from the bottom, travel counter-clockwise, '
      'same exit), but draw it cleanly: a perfectly round light mint-green ring (#C9ECD6) with four short light mint road stubs '
      '(top, bottom, left, right) and a small light mint center island, and ONE slim solid green arrow (#03C75A) of even width '
      'with a crisp, sharp triangular arrowhead. Flat vector, elegant and precise, no outlines, no shadows, no gradients, '
      'no text.' + BG + ' ')
OUT_SH = ' A small interstate-style shield (red top band, blue body, thin white border, white bold letters "%s") in the %s corner.'
ROAD_STYLE_REF = 'outr.webp'   # 사용자 원본: 그림 느낌

# 2026-11-14 두 번째: 편집(edit) 모델에 밑그림을 넣었더니 밑그림을 조금 다듬은 '거의 그대로'가 나왔다(사용자: '이미지 수정본으로
# 들어가버려서 원하는 게 안 나온다, 참고 안 하고 만들 수 있나'). → 이 20가지는 그림 없이 글로만(text-to-image) 그린다.
# 모양새(색·굵기·비율)를 글로 자세히 정해 칸마다 같은 느낌이 나게 하고, 구도는 칸마다 글로 설명한다
T2I_ROAD = ('Professional flat vector icon for the turn-by-turn panel of a premium car navigation app, designed by a senior icon '
            'designer (Naver Map / Apple Maps / Tmap quality). Top-down map view of roads. Clean geometric vector shapes, smooth '
            'bezier curves, perfectly consistent line weights, crisp edges, balanced composition, generous breathing room. '
            'Visual system: road asphalt dark charcoal #313B42; thin white road edge lines (about 1/45 of the icon width); short '
            'white dashed lane lines; exactly ONE slim solid white route arrow (about 1/16 of the icon width) with a clean, sharp '
            'triangular arrowhead. A three-lane road is about 1/4 of the icon width, a one-lane ramp about 1/7. Roads keep a '
            'constant width and split or merge with smooth, natural tapers like real highway ramps. The drawing fills about 85% '
            'of the canvas, centered. Strictly top-down flat map view: every road keeps exactly the same width from one end to the '
            'other, nothing narrows toward the top, no vanishing point, no sense of height. No perspective, no 3D, no shadows '
            'unless described, no gradients, no texture, no outline '
            'around the whole icon, no text except the letters described.' + BG + ' Layout: ')
T2I_RB = ('Professional flat vector roundabout turn icon for the turn-by-turn panel of a premium car navigation app, designed '
          'by a senior icon designer, in the same visual system as a top-down road-map icon set. Top-down view of a '
          'roundabout: a circular ring road with four straight roads (top, bottom, left, right) joining it through smooth flared '
          'corners, all dark charcoal asphalt (#313B42) with thin white edge lines and short white dashed lane lines (a dashed '
          'circle around the ring, dashed center lines on the four roads). In the middle, a round island of fresh green grass '
          '(#7CC24A) with a thin light grey curb, about one third of the ring width. Exactly ONE slim solid white route arrow '
          '(about 1/16 of the icon width) with a clean, sharp triangular arrowhead, drawn on the asphalt. Right-hand traffic: '
          'the arrow comes up the bottom road, enters the ring turning RIGHT, travels counter-clockwise (seen from above) around '
          'the green island and leaves on the exit road; the arrowhead sits on the exit road just outside the ring and never '
          'touches the canvas edge. The roads fill about 85% of the canvas, centered. Flat, no 3D, no shadows, no gradients, '
          'no text, no extra arrows.' + BG + ' Exit: ')
# 그림 이름 → (참고 그림: tools/icon-src 기준 경로, 스타일 문장, 내용)
JOBS = {
    # 고속도로 들어가기·나가기 (지금 앱 그림과 같은 구도: 두툼한 도로, 합류·진출 지점이 가운데)
    'inr': ('ref/ref_inr.png', ROAD, 'Keep exactly the composition of the reference: the ramp comes from the bottom right and merges '
            'into the right lane of the highway in the middle of the image; the arrow follows the ramp and then points straight up.'
            + SHIELD + ' with "IN".'),
    'inl': ('ref/ref_inl.png', ROAD, 'Keep exactly the composition of the reference: the ramp comes from the bottom left and merges '
            'into the left lane of the highway in the middle; the arrow follows the ramp and then points straight up.' + SHIELD + ' with "IN".'),
    'outr': ('ref/ref_outr.png', ROAD, 'Keep exactly the composition of the reference: the right lane splits off in the middle and '
             'curves to the top right; the arrow follows the exit ramp, arrowhead pointing up-right.' + SHIELD + ' with "OUT".'),
    'outl': ('ref/ref_outl.png', ROAD, 'Keep exactly the composition of the reference: the left lane splits off in the middle and '
             'curves to the top left; the arrow follows the exit ramp, arrowhead pointing up-left.' + SHIELD + ' with "OUT".'),
    'ins': ('ref/ref_inr.png', ROAD, 'Highway entrance straight ahead: a straight vertical road widening into a highway, '
            'the arrow points straight up the middle.' + SHIELD + ' with "IN".'),
    'outs': ('ref/ref_outr.png', ROAD, 'Highway exit straight ahead: the road continues straight up off the highway onto an exit '
             'road; the arrow points straight up.' + SHIELD + ' with "OUT".'),
    # 그림이 아직 없던 것
    'sharp_r': ('r.webp', ARROW, "A SHARP right turn: the arrow comes up from the bottom and turns back down to the lower right "
                "(about the 4 o'clock direction), arrowhead pointing down-right."),
    'over_r': ('ref/ref_outr.png', ROAD, 'Overpass entry: the right lane rises onto an elevated overpass bridge curving up-right, '
               'while the main road continues straight underneath; the arrow follows the rising overpass ramp. No shield.'),
    'under_r': ('ref/ref_outr.png', ROAD, 'Underpass entry: the middle lanes go down into an underpass tunnel mouth (a dark '
                'rectangular opening) straight ahead while side roads stay on the surface; the arrow goes into the underpass. No shield.'),
    'side_r': ('ref/ref_outr.png', ROAD, 'Side road next to an underpass: the middle road goes down into an underpass, and the '
               'arrow stays on the right-hand surface side road that runs alongside and continues up. No shield.'),
    'rest': ('ref/ref_outr.png', ROAD, 'Highway rest area entry: the right lane exits toward a rest area; a small blue square sign '
             'with a white fork and knife in the empty corner; the arrow follows the exit lane. No shield.'),
    'ferry': ('s.webp', ARROW, 'Ferry route: a simple white ferry boat silhouette on two white wave lines, with a white arrow '
              'pointing up above it.'),
    # 회전교차로 (앱에는 네이버 지도 같은 한 색 글리프를 그려 넣었다. 비교용)
    'rb_r': ('rb.webp', ARROW, 'Roundabout, exit to the RIGHT: a pale thin ring with four short pale road stubs (bottom, top, '
             'left, right); one bold white arrow enters from the bottom, goes counter-clockwise around the ring a quarter turn '
             'and exits to the right with a large arrowhead. Single color, like Naver Map turn icons.'),
    'rb_l': ('rb.webp', ARROW, 'Roundabout, exit to the LEFT: a pale thin ring with four short pale road stubs; one bold white '
             'arrow enters from the bottom, goes counter-clockwise three quarters around and exits to the left with a large '
             'arrowhead. Single color, like Naver Map turn icons.'),
    # 내 차 아이콘: 위에서 본 테슬라 모델 Y (사용자 차). 참고 그림은 앱에 그려 넣은 것 (설정 → 자동차 아이콘)
    'car_my': (car_ref('my'), CARS, 'Paint: dark slate grey metallic with a faint blue tint (Stealth Grey), like the reference.'),
    'car_red': (car_ref('red'), CARS, 'Same car, but paint: deep glossy Ultra Red.'),
    'car_white': (car_ref('white'), CARS, 'Same car, but paint: Pearl White with soft grey shading.'),
    # 2026-11-14 '아이콘 좀 많이': 테슬라 색 더 + 귀여운 차 여러 색 (설정 → 자동차 아이콘 후보)
    'car_blue': (car_ref('my'), CARS, 'Same car, but paint: Deep Blue Metallic.'),
    'car_silver': (car_ref('my'), CARS, 'Same car, but paint: Quicksilver, a bright liquid-metal silver.'),
    'car_black': (car_ref('my'), CARS, 'Same car, but paint: glossy Solid Black with crisp reflections so the shape still reads.'),
    'car_cherry': (car_ref('red'), CARS, 'Same car, but paint: Midnight Cherry Red, a deep wine red metallic.'),
    'cute_green': ('ref/ref_car_my.png', CUTE, 'Body color: fresh green (#03C75A).'),
    'cute_pink': ('ref/ref_car_my.png', CUTE, 'Body color: soft pink (#FF8FB1).'),
    'cute_sky': ('ref/ref_car_my.png', CUTE, 'Body color: sky blue (#5AB4FF).'),
    'cute_yellow': ('ref/ref_car_my.png', CUTE, 'Body color: warm yellow (#FFC83D).'),
    # 분기점 확대 그림 (가로로 넓게, 길안내 패널 밑 서랍에 들어간다: 글자는 넣지 않는다 - 앱이 위에 올린다)
    'junc_fork_r': ('ref/ref_outr.png', 'Navigation junction close-up illustration for a car display, clean flat vector style '
                    'like a premium car navigation, no text, no signs: first-person view of a highway splitting into two '
                    'branches ahead under a light blue sky, grass shoulders, dark asphalt with white lane markings in perspective; '
                    'the right branch is highlighted with a blue lane and a big white arrow curving to the right. '
                    'Wide 3:2 landscape. Do not use magenta.', ''),
    'junc_exit_r': ('ref/ref_outr.png', 'Navigation junction close-up illustration for a car display, clean flat vector style '
                    'like a premium car navigation, no text, no signs: first-person view of a highway going straight ahead '
                    'with an exit ramp leaving on the right under a light blue sky, grass shoulders, white lane markings in '
                    'perspective; the exit ramp lane is highlighted blue with a big white arrow curving to the right. '
                    'Wide 3:2 landscape. Do not use magenta.', ''),
    # 2026-11-14 '안내 아이콘도 여러 개': 왼쪽 짝·회전교차로 직진/유턴·유턴·터널·톨게이트·하이패스·분기점·도착/경유 핀
    'sharp_l': ('l.webp', ARROW, "A SHARP left turn: the arrow comes up from the bottom and turns back down to the lower left "
                "(about the 8 o'clock direction), arrowhead pointing down-left."),
    'over_l': ('ref/ref_outl.png', ROAD, 'Overpass entry: the left lane rises onto an elevated overpass bridge curving up-left, '
               'while the main road continues straight underneath; the arrow follows the rising overpass ramp. No shield.'),
    'under_s': ('ref/ref_outr.png', ROAD, 'Underpass straight ahead: the middle lanes go down into an underpass tunnel mouth '
                '(a dark rectangular opening) straight ahead; the arrow goes straight up into the underpass. No shield.'),
    'side_l': ('ref/ref_outl.png', ROAD, 'Side road next to an underpass: the middle road goes down into an underpass, and the '
               'arrow stays on the left-hand surface side road that runs alongside and continues up. No shield.'),
    'rb_s': ('rb.webp', ARROW, 'Roundabout, go STRAIGHT through: a pale thin ring with four short pale road stubs; one bold white '
             'arrow enters from the bottom, goes counter-clockwise half way around and exits at the top with a large arrowhead. '
             'Single color, like Naver Map turn icons.'),
    'rb_u': ('rb.webp', ARROW, 'Roundabout U-turn: a pale thin ring with four short pale road stubs; one bold white arrow enters '
             'from the bottom, goes counter-clockwise all the way around and exits back down at the bottom next to where it '
             'entered, with a large arrowhead pointing down. Single color, like Naver Map turn icons.'),
    'u': ('u.webp', ARROW, 'U-turn: one bold white arrow goes straight up, makes a tight rounded turn to the left at the top '
          'and comes back down, arrowhead pointing down. Clean and symmetric, like Naver Map.'),
    'tunnel': ('s.webp', 'Flat vector navigation icon of a road TUNNEL entrance, front view, in the clean style of Naver Map '
               'navigation icons: a rounded concrete tunnel portal (light grey arch with a subtle darker inner rim) set into a '
               'simple green hillside silhouette, a dark tunnel opening with a few small warm yellow lights inside, and a dark '
               'charcoal road with white edge lines and a white dashed center line running straight into the opening, drawn in '
               'gentle perspective. Bold simple shapes that read well at 26 px, crisp edges, no text, no letters, no arrow, '
               'no cars, no shadows on the background.' + CORP + BG + ' ', ''),
    'toll': ('toll.webp', ROAD, 'Toll gate: a straight road leading up to a row of toll booths under a flat canopy roof; '
             'the arrow passes through the middle booth. Keep the style of the reference.'),
    'hipass': ('toll.webp', ROAD, 'Hi-pass (electronic toll) lane: a straight road leading up to toll booths under a canopy; the '
               'middle lane is marked blue with a small white car-and-signal symbol and the arrow passes through it.'),
    'jc_r': ('ref/ref_outr.png', ROAD, 'Highway junction (JC): the highway splits into two equally wide highways, one continuing '
             'up and one curving to the upper right; the arrow follows the right branch.' + SHIELD + ' with "JC".'),
    'jc_l': ('ref/ref_outl.png', ROAD, 'Highway junction (JC): the highway splits into two equally wide highways, one continuing '
             'up and one curving to the upper left; the arrow follows the left branch.' + SHIELD + ' with "JC".'),
    'goal3d': ('goal.webp', 'Navigation destination pin icon in the style of the reference, but more three-dimensional: '
               'glossy red map pin with soft highlight and shading, white round center with a small checkered flag, '
               'a soft oval shadow under the tip. Clean, premium, no text.' + BG + ' ', ''),
    'via3d': ('via.webp', 'Navigation waypoint pin icon in the style of the reference, but more three-dimensional: glossy '
              'blue map pin with soft highlight and shading, white round center, a soft oval shadow under the tip. '
              'Clean, premium, no text.' + BG + ' ', ''),
    'sign_slip': ('ref/ref_sign.png', SIGN, 'slippery road: a car seen from behind, with two wavy skid tracks curving below it' + SIGN_END),
    'sign_rock': ('ref/ref_sign.png', SIGN, 'falling rocks: a steep cliff face on the right with three angular rocks tumbling down toward the lower left' + SIGN_END),
    'sign_up': ('ref/ref_sign.png', SIGN, 'steep ascent: a solid black right-angled wedge whose slope rises from the lower left to the right' + SIGN_END),
    'sign_down': ('ref/ref_sign.png', SIGN, 'steep descent: a solid black right-angled wedge whose slope falls from the upper left to the lower right' + SIGN_END),
    'sign_rough': ('ref/ref_sign.png', SIGN, 'uneven road: a thick road surface line along the bottom with two rounded bumps rising from it' + SIGN_END),
    'sign_wind': ('ref/ref_sign.png', SIGN, 'crosswind: a windsock on a vertical pole, the sock blowing out horizontally to the right' + SIGN_END),
    'sign_animal': ('ref/ref_sign.png', SIGN, 'wild animal crossing: a leaping deer silhouette in side view, facing right, elegant and anatomically correct, slim legs stretched mid-jump, small head with short antlers' + SIGN_END),
    'sign_narrow': ('ref/ref_sign.png', SIGN, 'road narrows: two bold vertical road edge lines that come in symmetrically from wide at the bottom to narrow at the top' + SIGN_END),
    'sign_rail': ('ref/ref_sign.png', SIGN, 'railway level crossing: a simple steam locomotive silhouette in side view facing left, with a chimney and two big wheels' + SIGN_END),
    'sign_danger': ('ref/ref_sign.png', SIGN, 'general danger: one bold black exclamation mark' + SIGN_END),
    'sign_bump': ('ref/ref_sign.png', SIGN, 'speed bump: a thick road line along the bottom with one rounded hump in the middle' + SIGN_END),
}
# 2026-11-14 다시 (위 DESIGN·RB): 같은 이름의 예전 항목을 덮어쓴다. 참고 그림은 (구도 밑그림, 원본 그림 느낌)


def _mirror(t):
    for a, b in (('RIGHT', 'LEFT'), ('right', 'left')):
        t = t.replace(a, '@@').replace(b, a).replace('@@', b)
    return t


_ROADS = {
    'outr': 'Highway EXIT to the RIGHT: a straight three-lane highway runs vertically; in the vertical middle of the icon a single-lane '
            'exit ramp splits off its right side and leaves through the right edge, rising gently. The arrow comes up the middle '
            'lane and curves onto the exit ramp, arrowhead pointing up-right.' + OUT_SH % ('OUT', 'top-left'),
    'inr': 'Highway ENTRANCE from the RIGHT: a vertical three-lane highway runs straight up the left-center of the icon. A '
           'single-lane on-ramp enters from the lower part of the RIGHT edge, runs diagonally up-left and merges into the right '
           'side of the highway in the vertical middle of the icon. The arrow STARTS ON THE ON-RAMP at the lower right (not on '
           'the highway), follows the ramp diagonally up-left, merges into the highway and then turns straight up, arrowhead '
           'pointing up near the top. No arrow on the highway below the merge.' + OUT_SH % ('IN', 'top-right'),
    'outs': 'Highway EXIT STRAIGHT AHEAD, seen flat from directly above: a three-lane highway comes up from the bottom edge; in '
            'the vertical middle of the icon the highway itself bends away to the LEFT and leaves through the left edge (still '
            'three lanes wide), while a one-lane exit road, about as wide as one highway lane, continues perfectly straight up '
            'to the top edge with the same width all the way. A small triangular gore area separates the exit road from the '
            'bending highway. The arrow runs straight up the exit road, arrowhead near the top.' + OUT_SH % ('OUT', 'top-right'),
    'ins': 'Highway ENTRANCE STRAIGHT AHEAD, seen flat from directly above: a one-lane road, about as wide as one highway lane, '
           'comes straight up from the bottom edge; in the vertical middle of the icon a three-lane highway enters from the LEFT '
           'edge, bends upward and runs alongside it, and together they continue straight up to the top edge as one wide road '
           'of constant width (four lanes). The arrow starts on the one-lane road at the bottom and runs straight up, arrowhead '
           'near the top.' + OUT_SH % ('IN', 'top-right'),
    'over_s': 'OVERPASS STRAIGHT AHEAD: a vertical road crosses OVER a horizontal road on a bridge in the middle of the icon. Make '
              'the bridge obvious: short white bridge parapets with flared ends on both sides of the vertical road where it '
              'passes over, and a soft shadow on the road below. The arrow goes straight up over the bridge. No shield.',
    'over_r': 'OVERPASS to the RIGHT: a vertical three-lane road continues straight up; in the vertical middle of the icon a '
              'single-lane ramp branches off to the right and climbs onto a bridge that passes over a horizontal road in the upper '
              'right (white bridge parapets with flared ends, soft shadow below). The arrow follows the ramp over the bridge, '
              'arrowhead pointing up. No shield.',
    'under_s': 'UNDERPASS STRAIGHT AHEAD, seen flat from directly above: a three-lane road of constant width runs straight up '
               'from the bottom edge and ends near the top in an underpass opening, drawn as a small light grey rounded concrete '
               'portal with a dark opening exactly as wide as the road (like a tunnel-mouth symbol at the end of the road). The '
               'arrow runs straight up the middle lane into the opening. No shield.',
    'under_r': 'UNDERPASS to the RIGHT: a vertical three-lane road continues straight up; in the vertical middle of the icon a '
               'single-lane road branches off to the right and goes up into an underpass opening (light grey rounded concrete '
               'portal with a dark opening) in the upper right. The arrow follows it into the opening. No shield.',
    'side_r': 'SIDE ROAD beside an UNDERPASS, keep RIGHT, seen flat from directly above: a three-lane road of constant width '
              'comes up from the bottom edge and continues straight up into an underpass opening near the top (a small light grey '
              'rounded concrete portal with a dark opening as wide as the road). In the vertical middle of the icon a one-lane '
              'side road of constant width branches off to the RIGHT and runs straight up to the top edge beside the portal, at '
              'street level. The arrow starts in the right lane at the bottom, moves onto the side road and runs up it, '
              'arrowhead near the top; it never goes into the opening. No shield.',
    'oside_r': 'SIDE ROAD beside an OVERPASS, keep RIGHT: the middle road climbs onto a bridge (white bridge parapets with flared '
               'ends, soft shadow below) that passes over a horizontal road near the top; in the vertical middle of the icon a '
               'single-lane side road branches off to the right and stays at street level beside it, crossing the horizontal road. '
               'The arrow takes the right side road. No shield.',
}
for _k in [k for k in _ROADS if k.endswith('_r')]:
    _ROADS[_k[:-1] + 'l'] = _mirror(_ROADS[_k])
_ROADS['outl'] = _mirror(_ROADS['outr'])     # 방패도 반대쪽 위 모서리로 (top-left ↔ top-right)
_ROADS['inl'] = _mirror(_ROADS['inr'])
for _k, _t in _ROADS.items():
    JOBS[_k] = ((), T2I_ROAD, _t)   # 글로만 (밑그림 ref/road_<칸>.png 는 사람이 구도를 보는 용도)
_RB = {
    'rb_r': 'The arrow enters from the bottom, goes a quarter turn counter-clockwise around the ring and exits to the RIGHT.',
    'rb_s': 'The arrow enters from the bottom, goes half way around the ring counter-clockwise (along the right side) and exits at the TOP (straight ahead).',
    'rb_l': 'The arrow enters from the bottom, goes three quarters around the ring counter-clockwise (along the right side, over the top) and exits to the LEFT.',
    'rb_u': 'U-turn: the arrow enters from the bottom slightly right of center, goes all the way around the ring counter-clockwise '
            '(right side, top, left side) and exits back DOWN the bottom road slightly left of center, arrowhead pointing down; '
            'keep the incoming and outgoing lines clearly apart.',
}
for _k, _t in _RB.items():
    JOBS[_k] = ((), T2I_RB, _t)
ROADS, RBS = list(_ROADS), list(_RB)
T2I_ROAD2 = ('Professional navigation turn icon for the turn-by-turn panel of a premium car navigation app, designed by a senior '
             'icon designer (Naver Map / Tmap quality). Top-down bird\'s-eye view with no perspective: every road keeps the same '
             'width end to end and nothing narrows toward the top. Depth comes only from shading and layering: soft shadows under '
             'raised roads, slightly lighter bridge decks, light concrete retaining walls and darker asphalt where a road goes down. '
             'Roads: dark charcoal asphalt (#313B42) with thin crisp white edge lines and short white dashed lane lines; a '
             'three-lane road is about 1/3 of the icon width, a one-lane ramp about 1/6. The ROUTE ARROW is the most important '
             'element: ONE bold solid white arrow, about 1/9 of the icon width, with a large sharp triangular arrowhead and a thin '
             'dark outline so it pops, clearly bigger and brighter than any lane marking. Branch roads stay attached to the main '
             'road and split off gradually along a smooth diagonal, with no gaps and no broken edges. The drawing fills the square '
             'canvas (about 90%), centered, using the full width. Flat vector, crisp, no text except the letters described.' + BG +
             ' Layout: ')
_ROADS3 = {
    'outs': 'Highway EXIT STRAIGHT AHEAD: a three-lane highway comes up from the bottom edge; in the middle of the icon the highway '
            'bends away to the LEFT and leaves through the left edge, while a one-lane exit road continues straight up to the top '
            'edge, splitting off gradually with a small triangular gore. The bold arrow runs straight up the exit road from the '
            'bottom to near the top.' + OUT_SH % ('OUT', 'top-right'),
    'ins': 'Highway ENTRANCE STRAIGHT AHEAD: a one-lane road comes straight up from the bottom edge; in the middle of the icon a '
           'three-lane highway arrives from the LEFT edge, bends upward and joins it into one continuous wide road (one smooth paved '
           'surface, no seams, no gaps) that continues straight up to the top edge. The bold arrow runs straight up from the bottom '
           'to near the top.' + OUT_SH % ('IN', 'top-right'),
    'over_r': 'OVERPASS to the RIGHT: a vertical three-lane road runs straight up the left part of the icon. Its right lane splits '
              'off gradually along a smooth diagonal (attached, no gap) as a one-lane ramp that rises and crosses OVER a horizontal '
              'road in the upper right on a bridge: the bridge deck is slightly lighter, has white parapets and casts a soft shadow '
              'on the road below, so it is clearly raised above it. The bold arrow follows the ramp up onto the bridge, arrowhead '
              'pointing up. No shield.',
    'under_s': 'UNDERPASS STRAIGHT AHEAD: a three-lane road runs straight up from the bottom edge and goes DOWN into an underpass: '
               'light concrete retaining walls along both sides grow wider toward the top, the asphalt gets darker, and at the top a '
               'LARGE underpass portal (concrete frame with a dark opening, about half the icon width) swallows the road. The bold '
               'arrow runs straight up into the dark opening. No shield.',
    'under_r': 'UNDERPASS to the RIGHT: a vertical three-lane road runs straight up the left part of the icon. Its right lane splits '
               'off gradually along a smooth diagonal (attached, no gap) as a one-lane ramp that goes DOWN between light concrete '
               'retaining walls into a LARGE underpass portal (concrete frame, dark opening, about 40% of the icon width) in the '
               'upper right. The bold arrow follows the ramp into the opening. No shield.',
    'side_r': 'SIDE ROAD beside an UNDERPASS, keep RIGHT: a wide road comes up from the bottom edge. Its middle lanes go DOWN between '
              'light concrete retaining walls into a LARGE underpass portal (concrete frame, dark opening) at the top, left of '
              'center. Its right lane splits off gradually along a smooth diagonal (attached, no gap) as a one-lane side road that '
              'stays at street level beside the underpass and continues up to the top edge on the right. The bold arrow starts in '
              'the right lane at the bottom, follows the diagonal side road and points up; it never enters the underpass. No shield.',
    'oside_r': 'SIDE ROAD beside an OVERPASS, keep RIGHT: a wide road comes up from the bottom edge. Its middle lanes rise onto an '
               'overpass bridge (slightly lighter deck, white parapets, soft shadow on the ground) that crosses OVER a horizontal '
               'road near the top. Its right lane splits off gradually along a smooth diagonal (attached, no gap) as a one-lane side '
               'road that stays at ground level beside the bridge, meets the horizontal road at a normal intersection and continues '
               'up to the top edge on the right. The bold arrow starts in the right lane at the bottom, follows the diagonal side '
               'road and points up; it never goes onto the bridge. No shield.',
}
for _k, _t in _ROADS3.items():
    JOBS[_k] = ((), T2I_ROAD2, _t)
EDIT_KEEP = ('Edit this navigation icon. Keep exactly its drawing style, colors, line weights, flat top-down view, proportions, '
             'canvas size and the solid magenta background. ')
RB_EDIT = (EDIT_KEEP + 'Keep the same roundabout: the same ring road, the same four roads and the same green grass island. Remove '
           'the existing route arrow and remove the white dashed lane lines on the ring (keep the thin white edge lines and '
           'the dashed center lines on the four roads). Then draw ONE bold solid white route arrow, about 1/10 of the icon '
           'width, with a large sharp triangular arrowhead, clearly the most visible element of the icon. Right-hand traffic: '
           'it comes up the right half of the bottom road, enters the ring turning RIGHT, follows the ring counter-clockwise '
           'around the green island (never crossing it) and leaves on the exit road; the arrowhead sits on the exit road just '
           'outside the ring. Exit: ')
for _k, _t in _RB.items():
    JOBS[_k] = (('ref/base_rb.png',), RB_EDIT, _t)
# 오른쪽 출구: 2라운드 6장 모두 화살표가 왼쪽·위로 크게 돌아 오른쪽으로 나갔다(시계 방향, 틀림) → 첫 출구·짧은 1/4 바퀴라고 못 박는다
JOBS['rb_r'] = (('ref/base_rb.png',), EDIT_KEEP + 'Keep the same roundabout: the same ring road, the same four roads and the same '
                'green grass island. Remove the existing route arrow and the white dashed lane lines on the ring (keep the thin '
                'white edge lines and the dashed center lines on the four roads). Then draw ONE bold solid white route arrow, about '
                '1/10 of the icon width, with a large sharp triangular arrowhead. FIRST EXIT, a short quarter turn: the arrow comes '
                'up the right half of the bottom road, curves to the right through ONLY the lower-right quarter of the ring and '
                'leaves on the RIGHT road, arrowhead pointing right. It must NOT go around the left side or over the top of the '
                'ring: the left half and the top of the ring stay plain asphalt with no arrow and no white line. One continuous '
                'arrow with exactly one arrowhead.', '')
JOBS['under_s'] = (('ref/base_side_r.png',), EDIT_KEEP,
                   'Change it to UNDERPASS STRAIGHT AHEAD: remove the side road on the right and its arrow completely. Keep the '
                   'main three-lane road, now centered horizontally, running straight up from the bottom edge into the same '
                   'light grey concrete portal with the dark opening at the top, with the same constant width all the way (no '
                   'perspective). Draw one slim solid white arrow straight up the middle lane into the dark opening. No shield.')
# 회전교차로 잔디: 고른 4장(ref/base_rb_<출구>.png)에서 가운데 섬만 진짜 잔디처럼
RB_GRASS = (EDIT_KEEP + 'Change ONLY the round center island: make it look like a real grass lawn seen from above, fresh green turf '
            'with fine grass texture, a few darker green tufts and soft natural shading, surrounded by a thin light grey concrete '
            'curb. Keep the route arrow, the roads, the ring and everything else exactly as they are.')
GRASS = {k: (('ref/base_%s.png' % k,), RB_GRASS, '') for k in RBS}   # --icons grass
JV = ('Junction close-up illustration for the guidance panel of a premium car navigation display (like the Naver Map or Tmap '
      'junction view), polished modern flat-vector illustration with soft gradients and crisp edges, very wide 8:3 panorama. '
      'First-person driver view looking straight ahead along a highway in gentle perspective, horizon at about one quarter from '
      'the top. ')
JV_DAY = ' Daytime: soft light-blue sky gradient, faint distant hills, fresh green grass shoulders, mid-grey asphalt with crisp white lane markings and white edge lines.'
JV_NIGHT = (' Night: deep navy sky gradient with a faint warm glow on the horizon, dark green-grey shoulders, dark asphalt with bright '
            'white lane markings and edge lines, tiny reflective road studs.')
JV_END = (' No text, no letters, no road signs, no route numbers, no cars, no people, no logos, no buildings in the foreground. Keep '
          'the lower-left corner and the upper-right corner calm and simple, because the app places small labels there.')
JV_FORK = ('The road splits ahead into two equally wide branches, one curving gently to the left and one curving gently to the '
           'right. The RIGHT branch is the route: its lane is highlighted in vivid blue (#2F7DFF) with one large clean white arrow '
           'on it that curves into the right branch. The left branch is plain asphalt.')
JV_RAMP = ('A straight multi-lane highway continues ahead to the horizon; on the right, an exit ramp separates from the rightmost '
           'lane and curves away to the right. The exit ramp is the route: highlighted in vivid blue (#2F7DFF) with one large clean '
           'white arrow curving onto it. The main highway lanes are plain asphalt.')
PANO = {'junc_fork_day', 'junc_fork_night', 'junc_ramp_day', 'junc_ramp_night'}
JOBS['junc_fork_day'] = ((), JV, JV_FORK + JV_DAY + JV_END)
JOBS['junc_fork_night'] = ((), JV, JV_FORK + JV_NIGHT + JV_END)
JOBS['junc_ramp_day'] = ((), JV, JV_RAMP + JV_DAY + JV_END)
JOBS['junc_ramp_night'] = ((), JV, JV_RAMP + JV_NIGHT + JV_END)
GREEN_EDIT = ('Edit this navigation icon. Keep exactly the same road layout, the same composition, the same flat top-down bird\'s-eye '
              'view (no perspective, roads keep their width), the same style and the solid magenta background. Make the ROUTE stand out: '
              'recolor the route arrow to vivid green (#03C75A) with a thin dark-green outline, make it about twice as thick with a '
              'bigger, sharper arrowhead, and tint the lane or road the route follows with a soft translucent green. Everything that is '
              'not the route stays grey and white. ')
GREEN_ROAD = {
    'ramp': 'Give the ramp more depth: subtle shading along its edges and a soft shadow where it separates from or joins the '
            'main road, so it reads as a real highway ramp; the green arrow should feel like it is moving along it.',
    'over': 'Make the overpass clearly raised: the bridge deck is slightly lighter, has visible concrete side walls and slim pillars, '
            'and casts a strong soft shadow on the road below; the route visibly climbs up onto the bridge and over the other road.',
    'under': 'Make the underpass clearly go down: the road dips between light concrete retaining walls that grow taller toward the '
             'dark tunnel opening, the asphalt gets darker as it goes under, with depth shading inside the opening; the green route '
             'visibly descends into it.',
    'side': 'Make the structure in the middle read clearly in 3D (concrete walls and shading, a dark tunnel opening or a raised '
            'bridge deck with shadow), while the green route stays on the street-level side road beside it.',
    'rb': 'Keep the green grass island, the ring and the four roads exactly. Only the route arrow changes as described.',
}
GREEN_KIND = {'outr': 'ramp', 'inr': 'ramp', 'outs': 'ramp', 'ins': 'ramp', 'over_s': 'over', 'over_r': 'over', 'under_s': 'under',
              'under_r': 'under', 'side_r': 'side', 'oside_r': 'side', 'rb_l': 'rb', 'rb_s': 'rb', 'rb_r': 'rb', 'rb_u': 'rb'}
GREEN = {k: (('ref/base2_%s.png' % k,), GREEN_EDIT, GREEN_ROAD[v]) for k, v in GREEN_KIND.items()}   # --icons green
# 2026-11-15 사용자: 분기점 그림 '너무 좋은데, 파란 길 경계선이 심해서 은은하게 파란 빛 새어 나오는 느낌으로', 진입로인데 진출 그림이 나옴,
# '안내 표기가 어려우면 밑에처럼 이미지로'(고가·지하차도·옆길도 그림으로). 새 장면은 처음부터 경계를 은은하게
JV_SOFT = (' Keep every white lane marking and dashed lane line exactly as normal. The blue route highlight glows softly: a gentle '
           'translucent blue light spills a little beyond its edges onto the neighboring dark asphalt, filling the dark strip '
           'between the blue lane and the white lane line beside it and the triangular area where the lanes split, fading '
           'smoothly, so there is no harsh dark gap next to the blue lane.')
_JV2 = {
    'entry': 'A straight multi-lane highway runs ahead to the horizon; from the lower right an on-ramp comes in and merges smoothly '
             'into the rightmost lane. The on-ramp and the lane it merges into are the route: highlighted in vivid blue (#2F7DFF) '
             'with one large clean white arrow curving from the on-ramp up into the highway lane. The other lanes are plain asphalt.',
    'over': 'The road ahead splits: the right lanes rise onto an elevated overpass (a flyover bridge with concrete side barriers and '
            'slim pillars, clearly higher than the ground) that climbs ahead over a crossing road, while the left lanes stay at '
            'ground level beside it. The lanes climbing onto the overpass are the route: highlighted in vivid blue (#2F7DFF) with one '
            'large clean white arrow going up onto the bridge.',
    'under': 'The road ahead splits: the right lanes dip down between concrete retaining walls into an underpass, a dark tunnel '
             'opening under a crossing road, while the left lanes stay at ground level beside it. The lanes going down into the '
             'underpass are the route: highlighted in vivid blue (#2F7DFF) with one large clean white arrow going down into the opening.',
    'side': 'The middle lanes ahead dip down between concrete retaining walls into an underpass (a dark tunnel opening under a crossing '
            'road); on the right a side road stays at street level beside it and continues ahead. The street-level side road on the '
            'right is the route: highlighted in vivid blue (#2F7DFF) with one large clean white arrow on it; the underpass lanes are plain.',
    'oside': 'The middle lanes ahead rise onto an elevated overpass (a flyover bridge with concrete barriers and slim pillars); on the '
             'right a side road stays at ground level beside the overpass and continues ahead. The ground-level side road on the right '
             'is the route: highlighted in vivid blue (#2F7DFF) with one large clean white arrow on it; the overpass lanes are plain.',
}
for _k, _t in _JV2.items():
    JOBS['junc_%s_day' % _k] = ((), JV, _t + JV_DAY + JV_SOFT + JV_END)
    JOBS['junc_%s_night' % _k] = ((), JV, _t + JV_NIGHT + JV_SOFT + JV_END)
    PANO |= {'junc_%s_day' % _k, 'junc_%s_night' % _k}
JV2 = ['junc_%s_%s' % (k, t) for k in _JV2 for t in ('day', 'night')]
# 마음에 든 장면 4장은 그대로 두고 파란 길 가장자리만 은은하게 (편집)
SOFT_EDIT = ('Edit this navigation junction illustration. Keep everything exactly the same: composition, roads, every white lane '
             'marking and dashed lane line, sky, colors, the blue route and the white arrow. Only fill the dark asphalt right next '
             'to the blue route (the dark strip between the blue lane and the white lane line beside it, and the triangular area '
             'where the lanes split) with a soft translucent blue glow that fades gently, like blue light spilling over from the '
             'route. The white lines stay clearly visible on top of the glow. No text.')
SOFT = {k: (('ref/base3_%s.png' % k,), SOFT_EDIT, '') for k in ('junc_fork_day', 'junc_fork_night', 'junc_ramp_day', 'junc_ramp_night')}
# 회전교차로: 거리감 ('이미지에 거리감이 좀 부족') — 고른 그림을 뒤에서 내려다본 3D 원근으로
RB_DEPTH = ('Edit this navigation icon. Keep the same roundabout, the same green grass island, the same bold green route arrow and its '
            'exit direction, and the solid magenta background. Change only the view to a 3D perspective like a car navigation 3D map: '
            'the camera is behind and above, looking forward and down at about 50 degrees, so the near (bottom) part of the roundabout '
            'and roads is larger and the far (top) part recedes and gets smaller, with a clear sense of distance. Keep the whole '
            'roundabout and the arrow inside the square, centered. Soft shading, crisp clean vector style, no text.')
RBDEPTH = {k: (('ref/base3_%s.png' % k,), RB_DEPTH, '') for k in ('rb_l', 'rb_s', 'rb_r', 'rb_u')}
# 2026-11-15 사용자: 원래 ramp_day 그림에 동그라미 '이런 식으로 깔끔한 걸 원해', 다른 그림엔 화살표 꼬리를 맨 아래까지 그어 보임
CLEAN_EDIT = ('Edit this navigation junction illustration. Keep the composition, roads, sky, colors, every white lane marking and the '
              'blue route exactly. Make two changes only: (1) extend the white route arrow so its tail starts at the very bottom edge '
              'of the image and it runs as one continuous bold stroke up along the blue lane to the same arrowhead, like a long road '
              'arrow; (2) make the blue lane fill cleanly right up to the white lane line beside it, with no dark gap and no glow, a '
              'clean flat look. No text.')
CLEAN = {k: (('ref/base3_%s.png' % k,), CLEAN_EDIT, '') for k in ('junc_fork_day', 'junc_fork_night', 'junc_ramp_night')}
# 2026-11-15 디자인 검토 3곳 공통: 비켜 가기(kl/kr) 아이콘만 선이 얇다(약 4px, 직진·회전은 약 8px). 고속도로 안내 대부분이 이 아이콘이라
# 직진 화살표(s.webp)와 같은 굵기의 초록 화살표로 다시. 오른쪽(kr)은 앱에서 좌우로 뒤집어 짝을 맞춘다
KL_EDIT = ('Redraw image 1, an S-shaped "keep left" navigation arrow, as a bold solid green (#03C75A) arrow with exactly the same '
           'stroke thickness, rounded tail and big sharp arrowhead as the straight arrow in image 2. Keep image 1 shape and direction: '
           'the stem rises from the bottom, shifts smoothly about one arrow-width to the LEFT with a gentle S-curve in the middle, then '
           'continues straight up into the arrowhead. Clean flat vector, centered, filling about 80% of the height. No outline, no '
           'shadow, no road, no text.' + BG + ' ')
KLBOLD = {'kl': (('kl.webp', 's.webp'), KL_EDIT, '')}
# 급회전(네이버 11·16, '4시 방향'): 지금은 보통 우회전 그림을 빌려 써서 구분이 안 됐다 (디자인 검토 P2). 오른쪽만 그리고 왼쪽은 뒤집는다
SHARP_EDIT = ('Draw a bold solid green (#03C75A) navigation arrow for a SHARP RIGHT turn, with exactly the same stroke thickness, rounded '
              'tail and big sharp arrowhead as the arrow in the reference image. The stem rises straight up from the bottom center, then '
              'bends sharply to the right and comes back DOWN toward the lower right at about the 4 o clock position (a tight hairpin-like turn of '
              'about 135 degrees), ending in the arrowhead pointing down-right. Clean flat vector, centered, no outline, no shadow, no '
              'road, no text.' + BG + ' ')
SHARPBOLD = {'sharp_r': (('s.webp',), SHARP_EDIT, '')}
# 살짝 왼쪽('11시·10시 방향'): 마지막 남은 가는 화살표 (최종 검토 P2). 오른쪽은 뒤집는다
SL_EDIT = ('Draw a bold solid green (#03C75A) navigation arrow for a SLIGHT LEFT turn (bear left at about 11 o clock), with exactly the '
           'same stroke thickness, rounded tail and big sharp arrowhead as the arrow in the reference image. The stem rises straight '
           'up from the bottom center, then bends gently to the upper left by about 40 degrees, ending in the arrowhead pointing '
           'up-left. Clean flat vector, centered, no outline, no shadow, no road, no text.' + BG + ' ')
SLBOLD = {'sl': (('s.webp',), SL_EDIT, '')}
JV_LONG = (' The route arrow is ONE big bold white arrow painted flat on the blue lane like a road marking: its tail starts low '
           'in the image close to the viewer, it sweeps smoothly along the blue lane following its curve without any gap, and '
           'ends in a large clear arrowhead pointing where the route goes. Highly readable at a glance. Show the road details '
           'fully: all lanes, lane markings, edge lines, barriers and the ramp or bridge structure.')
_JV3 = dict(_JV2, fork=JV_FORK, ramp=JV_RAMP)
JUNC3 = {}
for _k, _t in _JV3.items():
    JUNC3['junc_%s_day' % _k] = ((), JV, _t + JV_DAY + JV_SOFT + JV_LONG + JV_END)
    JUNC3['junc_%s_night' % _k] = ((), JV, _t + JV_NIGHT + JV_SOFT + JV_LONG + JV_END)
    PANO |= {'junc_%s_day' % _k, 'junc_%s_night' % _k}
WIDE = {'junc_fork_r', 'junc_exit_r'}

# 2026-11-15 사용자 표시(분기점 그림 표에 빨간 X·동그라미): 고른 그림을 고치기만 한다 (편집, --icons fix4)
FIX4_KEEP = ('Edit this navigation junction illustration. Keep everything else exactly the same: the composition, camera, sky, '
             'colors, roads, every other lane marking, the blue route lane and the big white route arrow. No text. ')
FIX4 = {
    # 밤 갈림길: 파란 길 왼쪽 가장자리에 빨간 줄 → 낮 그림처럼 흰 실선 가장자리
    'junc_fork_night': (('ref/base4_junc_fork_night.png',), FIX4_KEEP,
                        'Add one crisp solid white edge line along the entire left edge of the blue route lane, from the bottom edge '
                        'of the image up to the point where the two branches split, so the blue lane is cleanly bordered by a white '
                        'line on its left exactly like the white edge lines of the other branch.'),
    # 낮 나가기: 본선 점선이 연결로 흰 선 바로 옆에 붙어 X → 점선은 연결로에서 떨어지게, 사이는 흰 실선 하나
    'junc_ramp_day': (('ref/base4_junc_ramp_day.png',), FIX4_KEEP,
                      'Clean up where the exit ramp separates from the highway near the bottom right: remove the dashed lane line '
                      'segments of the main highway that run right next to the exit ramp\'s white edge line, so no dashed line '
                      'squeezes against or touches the ramp. Between the main highway and the blue exit lane there is only ONE '
                      'clean solid white line from the bottom edge up to where they split, and the small triangle where they split '
                      'is neatly filled with white diagonal chevron stripes.'),
    # 밤 나가기: 맨 아래 점선이 파란 길로 파고듦(보라 낙서) → 점선이 파란 길에 닿지 않게
    'junc_ramp_night': (('ref/base4_junc_ramp_night.png',), FIX4_KEEP,
                        'At the bottom of the image, the white dashed lane line of the main highway runs into the blue exit lane: '
                        'remove the dashed line segments that touch or cross the blue lane. The left side of the blue exit lane is '
                        'bounded by one clean continuous solid white line from the bottom edge of the image up to the white chevron '
                        'area where the ramp splits off.'),
    # 낮 고가: 낮 그림 전체 X, 밤 그림 동그라미(좋음) → 밤 그림을 그대로 낮으로
    'junc_over_day': (('ref/base4_junc_over_day.png',), FIX4_KEEP,
                      'Turn this night scene into the very same scene in clear daytime: soft light-blue sky gradient, faint distant '
                      'blue hills with green trees, fresh green grass beside the road, mid-grey asphalt with crisp white lane '
                      'markings, light grey concrete barriers, bridge deck and pillars with soft daylight shading. The blue route '
                      'lane stays the same vivid blue (#2F7DFF) with the same big white arrow climbing onto the overpass.'),
    # 지하차도 진입 낮·밤: 터널 입구 왼쪽의 비스듬한 벽 조각에 X → 깔끔한 낮은 벽 하나
    'junc_under_day': (('ref/base4_junc_under_day.png',), FIX4_KEEP,
                       'Remove the odd angled concrete wall fragment just left of the tunnel opening (the wedge-shaped barrier '
                       'piece between the ground-level lanes and the blue lane). Instead, the left side of the blue lane is a clean, '
                       'simple low concrete wall that runs straight and parallel along the blue lane from the middle of the image '
                       'into the tunnel opening, plus a solid white edge line. The tunnel opening, its frame and the right wall stay '
                       'the same.'),
    'junc_under_night': (('ref/base4_junc_under_night.png',), FIX4_KEEP,
                         'Remove the odd angled concrete wall fragment just left of the tunnel opening (the wedge-shaped barrier '
                         'piece between the ground-level lanes and the blue lane). Instead, the left side of the blue lane is a clean, '
                         'simple low concrete wall that runs straight and parallel along the blue lane from the middle of the image '
                         'into the tunnel opening, plus a solid white edge line. The tunnel opening, its frame and the right wall stay '
                         'the same.'),
}
PANO |= set(FIX4)
# 낮 나가기 2차: 표시한 곳은 맨 아래 '본선 점선과 파란 연결로 사이에 끼어 뾰족해진 어두운 차로'. 그 칸을 파란 길로 채운다 (--icons fix5)
FIX5 = {'junc_ramp_day': (('ref/base4_junc_ramp_day.png',), FIX4_KEEP,
                          'At the bottom of the image, between the long white dashed lane line just right of the center and the '
                          'white edge line on the left of the blue exit lane, there is a thin dark asphalt wedge: the rightmost '
                          'highway lane squeezed to a point. Fix it: paint that whole wedge in the same vivid blue as the route, so '
                          'at the bottom the blue route is the full rightmost lane, bounded on its left by that white dashed lane '
                          'line, and then curves off into the exit ramp. Remove the white edge line that separated the wedge from '
                          'the blue lane near the bottom. Keep the dashed lane line, the arrow and everything else.')}
PANO |= set(FIX5)
# 지하차도 진입 3차 (2026-11-15 사용자: 후보 7장 중 파란 길 왼쪽의 벽·벽 조각마다 X) → 벽을 아예 없애고 흰 실선 하나로 (--icons fix6)
FIX6_UNDER = ('Remove every wall, barrier, curb, divider and concrete piece on the LEFT side of the blue lane, from the bottom of '
              'the image all the way to the tunnel opening: nothing stands between the blue lane and the other lanes. They are '
              'separated only by one clean solid white line painted flat on the asphalt, and the asphalt continues smoothly at '
              'the same level right up to the tunnel opening. The tunnel opening, its concrete frame, the right-side retaining '
              'wall, the blue lane and the big white arrow stay exactly the same.')
FIX6 = {'junc_under_day': (('ref/base4_junc_under_day.png',), FIX4_KEEP, FIX6_UNDER),
        'junc_under_night': (('ref/base4_junc_under_night.png',), FIX4_KEEP, FIX6_UNDER)}
PANO |= set(FIX6)
# v133 (2026-11-16 주행 중 사용자: 신갈분기점 서울 방향은 '구조상 직진이고 오른쪽이 약간 오른쪽으로 헤어지는' 곳이라 직진 그림이 필요):
# 본선을 그대로 가고 옆으로 연결로가 갈라지는 분기점 = 지금 고른 나가기 그림에서 파란 길만 본선 직진으로 옮긴다 (--icons mainline)
MAINLINE_EDIT = ('Change ONLY which road is the route. The exit ramp on the right is NOT the route any more: repaint the whole exit '
                 'ramp as plain asphalt exactly like the other roads, with its normal white edge lines and no blue and no arrow. '
                 'The route now continues STRAIGHT AHEAD on the main highway: highlight the main highway lanes left of the ramp in '
                 'the same vivid blue (#2F7DFF) with the same soft glow, from the bottom edge of the image straight up toward the '
                 'horizon, and paint one big bold white arrow on them pointing straight ahead (tail low near the viewer, large '
                 'arrowhead pointing up the road). Keep the camera, sky, grass, every white lane marking and the ramp geometry exactly.')
MAINLINE = {'junc_main_day': (('ref/base5_junc_ramp_day.png',), FIX4_KEEP.replace(', the blue route lane and the big white route arrow', ''), MAINLINE_EDIT),
            'junc_main_night': (('ref/base5_junc_ramp_night.png',), FIX4_KEEP.replace(', the blue route lane and the big white route arrow', ''), MAINLINE_EDIT)}
PANO |= set(MAINLINE)
# 지하차도 진입 새 구도 (2026-11-15 사용자: '내가 준 레퍼런스 보면 많이 참고될 듯', '그런 구도로 가도 됨' — 카카오·T맵·네이버 분기점 화면처럼
# 높은 곳에서 내려다보는 3D 구도. 벽은 땅 높이에서 시작해 길이 내려가는 만큼 서서히 높아지는 긴 옹벽 하나) --icons under3d
JV3D = ('Junction close-up illustration for the guidance screen of a premium Korean car navigation app, in the style of the 3D '
        'junction views of Kakao Navi, Tmap or Naver Map: a polished, clean 3D-rendered illustration with soft lighting, crisp '
        'edges and simple shapes, very wide 8:3 panorama. Camera: elevated chase view about 12 meters above and behind the car, '
        'looking forward and down at about 30 degrees, so the road surface and every lane are clearly visible and recede in '
        'perspective; the skyline sits near the very top of the image. ')
JV3D_UNDER = ('Scene: a straight six-lane urban expressway. Ahead, the two right lanes slope gently down into an underpass that '
              'passes beneath a crossing road bridge, while the other lanes stay level and continue beside it. Along the left '
              'side of the two descending lanes there is ONE long, continuous concrete retaining wall: it starts flush with the '
              'road surface near the viewer and rises smoothly and gradually as the lanes go down, its top edge a single clean '
              'straight line, until it meets the bridge. No other walls, blocks or barrier pieces between the lanes. The two '
              'descending lanes are the route: highlighted as one vivid blue (#2F7DFF) ribbon that starts at the bottom edge of '
              'the image and runs down into the tunnel opening, with one big bold white arrow painted on it pointing into the '
              'underpass. All other lanes are plain dark-grey asphalt with crisp white lane markings.')
JV3D_DAY = ' Daytime: clear light-blue sky, a few modern buildings and green trees in the distance, light grey concrete.'
JV3D_NIGHT = (' Night: deep navy sky, soft distant city lights, dark asphalt with bright white lane markings, the blue route '
              'glowing softly, warm lights inside the underpass.')
JV3D_END = (' No text, no letters, no road signs, no route numbers, no cars, no people, no logos. Keep the upper-right corner '
            'calm and simple, because the app places a direction sign there.')
UNDER3D = {'junc_under_day': ((), JV3D, JV3D_UNDER + JV3D_DAY + JV3D_END),
           'junc_under_night': ((), JV3D, JV3D_UNDER + JV3D_NIGHT + JV3D_END)}


# 2026-11-15 밤 요청 '터널 고가 안내 같은건 아이콘 만들어서 적용해 줘' (네이버 지도처럼 정면에서 본 입체 그림):
# 안내 줄의 '고가차도 진입'·'지하차도 진입' 직진 아이콘. 위에서 본 십자 모양(over_s)·좁은 입구(under_s)는 작은 칸에서 잘 안 읽혔다
_G3 = (' Bold simple shapes that read well at 26 px, crisp edges, no text, no letters, no numbers, no cars, no people, '
       'no shadows on the background.' + CORP + BG + ' ')
GRADE3 = {
    'over3_s': ('s.webp', 'Flat vector navigation icon for ENTERING AN OVERPASS (an elevated road), front view in gentle perspective, '
                'in the clean style of Naver Map turn-by-turn icons: a dark charcoal road with thin white edge lines starts wide at the '
                'bottom of the icon and runs straight ahead, climbing a short ramp up onto a raised bridge deck that has light grey '
                'concrete side barriers and two slim grey pillars underneath; below the bridge a lower dark road crosses from left to '
                'right. One bold vivid green (#1FC24A) arrow runs up the middle of the road and onto the bridge deck, with a large '
                'arrowhead pointing up. The bridge clearly sits higher than the crossing road.' + _G3, ''),
    'under3_s': ('s.webp', 'Flat vector navigation icon for ENTERING AN UNDERPASS, front view in gentle perspective, in the clean style '
                 'of Naver Map turn-by-turn icons: a dark charcoal road with thin white edge lines starts wide at the bottom of the '
                 'icon and runs straight ahead, dipping down between two light grey concrete retaining walls into a WIDE rectangular '
                 'dark opening under a crossing road; across the top of the opening is a light grey concrete deck that spans almost '
                 'the full width of the icon. One bold vivid green (#1FC24A) arrow runs up the middle of the road into the opening, '
                 'with a large arrowhead pointing up.' + _G3, ''),
}

# 2026-11-15 밤 '너가 보고 거리감이 없으면 다시 만들어, 깨진것도 포함': 위 정면 그림(over3_s·under3_s)은 납작했고,
# 왼쪽·오른쪽·옆길 그림(위에서 본 복잡한 그림)은 56px 칸에서 뭉개져 깨진 것처럼 보였다. 운전석 시점의 강한 원근으로 다시
_G4 = ('Flat vector maneuver icon for the turn-by-turn panel of a premium car navigation app, in the bold, simple style of Naver Map '
       'maneuver icons. Seen from the driver seat, with STRONG PERSPECTIVE and a clear vanishing point in the upper third: a dark charcoal road '
       '(#313B42) with thin white edge lines starts wide across the bottom edge and narrows strongly into the distance, so the icon '
       'has an obvious sense of depth and distance. Exactly one bold vivid green (#1FC24A) route arrow with a large triangular '
       'arrowhead follows the route described. Concrete structures are light grey with simple flat two-tone shading. Only a few '
       'large shapes that still read clearly at 48 px: no small details, no texture, no lane dashes except at most one dashed '
       'center line, no text, no letters, no numbers, no cars, no people, no trees, no sky details.' + CORP + BG + ' Scene: ')
GRADE4 = {
    'under4_s': ((), _G4, 'the road runs straight ahead and dips down into a wide dark rectangular underpass opening in the middle distance, '
                 'under a light grey concrete deck that crosses from left to right above the opening; the green arrow runs up the middle '
                 'of the road and into the dark opening.'),
    'over4_s': ((), _G4, 'the road runs straight ahead up a ramp onto an elevated bridge deck with light grey concrete side barriers that '
                'continues far into the distance; far below the bridge, a lower road crosses from left to right; the green arrow runs up the '
                'middle of the road and onto the raised bridge.'),
    'under4_r': ((), _G4, 'the road ahead splits in two: the RIGHT branch curves slightly right and dips down between light grey concrete walls '
                 'into a dark underpass opening in the distance; the LEFT branch continues straight at ground level; the green arrow follows '
                 'the right branch down into the opening.'),
    'over4_r': ((), _G4, 'the road ahead splits in two: the RIGHT branch rises up a ramp onto an elevated bridge with light grey concrete side '
                'barriers that curves slightly right into the distance; the LEFT branch continues straight at ground level; the green arrow '
                'follows the right branch up onto the bridge.'),
    'side4_r': ((), _G4, 'the middle lanes ahead dip down into a dark underpass opening under a light grey concrete deck in the distance, '
                'while a RIGHT side road stays at ground level and runs beside the underpass on the right; the green arrow follows the right '
                'side road at ground level past the underpass, not into it.'),
    'oside4_r': ((), _G4, 'the middle lanes ahead rise up onto an elevated bridge with light grey concrete side barriers, while a RIGHT side '
                 'road stays at ground level and runs beside and below the bridge on the right; the green arrow follows the right side road '
                 'at ground level, not up onto the bridge.'),
}

# v156 (2026-11-17 운전자 '네이버 지도처럼 아이콘 계산 좀 해줘. 아틀라스 1번 만들어 줘'): 분기 후 합류(네이버 '분기 후 합류', 안내 코드 54
# 방향 없음). 밑그림 ref/road_jc.png (tools/ref_roads.py jc = 앱의 jc 그림)을 네이버 안내 아이콘처럼 다시 그린다 (--icons jc)
JC_EDIT = ('Redraw the reference image as a polished flat vector navigation maneuver icon meaning "the road splits, then merges again", '
           'in the clean bold style of Naver Map maneuver icons. Keep exactly the composition of the reference: one dark charcoal '
           '(#2B3440) road shaped like a tall hexagon: a straight road comes in from the bottom edge, splits into two equal branches '
           'that go around a diamond-shaped island in the middle, and the two branches join again into one straight road that leaves '
           'through the top edge. A thin light grey (#9AA3AD) edge line runs along both outer sides of the road, and the diamond island '
           'is outlined with the same light grey line and filled with the dark road color. ONE bold solid white Y-shaped arrow: a thick '
           'stem rises from the bottom edge, splits below the island into two equal branches that run up along both sides of the island, '
           'and each branch ends in a large sharp triangular arrowhead pointing up and inward toward where the two branches merge again '
           'above the island. Perfectly left-right symmetric, smooth even line widths, crisp edges, no lane dashes, no shadows, no '
           'gradients, no text.' + CORP + BG + ' ')
JCNAVER = {'jc': (('ref/road_jc.png',), JC_EDIT, '')}


# v192 (2026-11-23 운전자 '이런거는 ai 아틀라스로 만들고'): 단속 경고 표지 — 흰 원·두꺼운 테 안 위쪽 작은 그림, 가운데는 비워 둔다
# (제한속도 숫자는 앱이 얹는다). 밑그림 ref/ref_cam_<칸>.png (구도만). --icons cams  (3칸 × 2모델 × 2장 = 12장 약 $0.06)
CAM_EDIT = ('Redraw the reference image as a polished flat vector speed-enforcement warning badge for a car navigation app, in the clean, '
            'bold style of Naver Map guidance badges. Keep exactly the composition of the reference: a perfect circle with a pure white '
            'inside and one thick colored ring of even thickness (about 11% of the diameter), and ONE small bold pictogram centered '
            'horizontally in the upper part of the white area. Leave the middle and lower part of the white circle completely EMPTY and '
            'plain white, because a large number will be placed there later. Perfectly round crisp edges, no text, no letters, no '
            'numbers, no gradients or texture inside the white area, no shadow inside the circle. ')
CAM_RED = 'The ring is a vivid signal red (#E8202A). '
CAM_BLUE = 'The ring is a vivid blue (#2979FF). '
CAM_CAMERA = ('The pictogram is a small solid black (#111111) video camera: a rounded rectangle body with two small round white lenses '
              'side by side and a short trapezoid lens hood on its right side, simple and readable at 16 px.')
CAM_LIGHT = ('The pictogram is a small horizontal traffic light: a dark charcoal (#222222) rounded capsule holding three round lamps, '
             'red, yellow and green from left to right, simple and readable at 16 px.')
CAMS = {
    'cam_speed': (('ref/ref_cam_speed.png',), CAM_EDIT, CAM_RED + CAM_CAMERA + CORP + BG),
    'cam_signal': (('ref/ref_cam_signal.png',), CAM_EDIT, CAM_RED + CAM_LIGHT + CORP + BG),
    'cam_mobile': (('ref/ref_cam_mobile.png',), CAM_EDIT, CAM_BLUE + CAM_CAMERA + CORP + BG),
}
JOBS.update(CAMS)
# 숫자까지 그린 표지 (운전자 'AI로 만들어봐 그리고 110을 저기 규격에 잘 맞춰주고'): 밑그림 ref/ref_cam_<종류>_<제한>.png (tools/ref_cams.py) —
# 네이버 길안내 배지 비율(그림 가운데 27%, 숫자 대문자 높이 29%·가운데 57%). --icons camnum  (36칸 × flare·sunburst = 72장 약 $0.36)
CAM_NUM = ('Redraw the reference image as a polished flat vector speed-enforcement warning badge for a car navigation app, in the clean, '
           'bold style of Naver Map guidance badges. Keep EXACTLY the composition, sizes and positions of the reference: a perfect circle '
           'with a pure white inside and one thick colored ring of even thickness, ONE small bold pictogram centered near the top of the '
           'white area, and the speed limit number centered below it. The number must be exactly "%s" (the same digits, nothing else), in '
           'very bold black (#111111) Korean road-sign style numerals (heavy, slightly condensed, like the speed limit numbers on Korean '
           'regulatory road signs), with the same height, the same width and the same vertical position as in the reference, perfectly '
           'centered left to right, digits evenly spaced. Perfectly round crisp edges, no other text, no gradients or texture inside the '
           'white area, no shadow inside the circle. ')
CAMNUM = {}
# 20~130 세 종류 모두 (운전자 '혹시모르니 130까지는 만들어 놔')
for _k, _ring, _pict, _lims in (('speed', CAM_RED, CAM_CAMERA, tuple(range(20, 140, 10))),
                                ('signal', CAM_RED, CAM_LIGHT, tuple(range(20, 140, 10))),
                                ('mobile', CAM_BLUE, CAM_CAMERA, tuple(range(20, 140, 10)))):
    for _l in _lims:
        CAMNUM['cam_%s_%d' % (_k, _l)] = (('ref/ref_cam_%s_%d.png' % (_k, _l),), CAM_NUM % _l, _ring + _pict + CORP + BG)
JOBS.update(CAMNUM)
# v197 네이버식 분기점 장면의 풍경 (2026-11-24 운전자 '우리 방식 대로 AI이미지 활용을 해서'): 길은 앱이 차로 수대로 그리므로
# 하늘·먼 산·나무·풀밭만. 지평선은 그림 위에서 35% (app.js NV.HZ 84/240), 아래 가운데는 길이 덮는다 (--icons jbg)
JBG_BASE = ('Wide 8:3 panorama background scenery for the junction view of a premium Korean car navigation app (like the Naver Map '
            'junction close-up), polished modern illustration with soft gradients and crisp edges. First-person view from a car on '
            'a highway looking straight ahead. The horizon line is perfectly straight and level at exactly 35 percent of the image '
            'height from the top. Above it: sky. Along the horizon: a low line of distant hills and small rounded trees, kept low '
            '(no taller than 6 percent of the image height). Below it: a flat open grass field that recedes in perspective, '
            'smooth and calm with very subtle texture. ')
JBG_END = (' Absolutely NO road, no asphalt, no lanes, no lines, no arrows, no signs, no poles, no fences, no buildings, no cars, '
           'no people, no text, no letters, no logos. The whole lower part is open grass. Even, calm composition, symmetric.')
JBG = {'junc_bg_day': ((), JBG_BASE, 'Daytime: clear light-blue sky gradient that gets paler toward the horizon, a few soft white '
                       'clouds high up, hazy blue-green distant hills, fresh green grass with slightly darker green near the viewer.' + JBG_END),
       'junc_bg_night': ((), JBG_BASE, 'Night: deep navy sky gradient, a faint warm orange glow right on the horizon, a few tiny '
                         'stars, dark blue-grey silhouettes of distant hills and trees, very dark green-grey grass field.' + JBG_END)}
PANO |= set(JBG)
# 2026-11-25 운전자 (네이버 성남IC 확대 그림을 보내며) '이런거 말고 그냥 네이버지도처럼 만들어 달라니까, 자바스크립트로 그리지 말고
# AI 로 — 헷갈리고 방향 잘못 틀어서 사고 날 것 같아': 네이버식 분기점 그림(jx). tools/jx_scene.py 가 그린 구도 밑그림(차로 수·갈래·
# 초록 경로 차로·문형 표지판 두 장 자리)을 편집 모델이 입체 그림으로 다시 그린다. 표지판은 비워 두고 앱이 글자 표지를 얹는다.
# 끝나면 build_ai_icons.py 가 초록이 경로 차로에만 있는지·표지판이 제자리인지 검사해 틀린 그림은 고를 수 없게 한다
JX_EDIT = ('Redraw image 1 as a finished junction view for the guidance panel of a premium Korean car navigation app, in the polished '
           '3D computer-graphics style of the Naver Map expressway junction view: a clean, realistic CG render seen from just above '
           'the driver, not a photo and not flat vector art. Image 1 is a layout sketch. Keep its layout EXACTLY: the same camera '
           'view and horizon height, the same number of lanes, the same place where the road splits, the same direction of every '
           'branch, the overhead sign gantry, and the exact position and size of the two sign boards. '
           'Route highlight: the lanes that are bright green in the sketch are the route. Keep exactly those lanes filled with solid '
           'bright green (#00C853) all the way along their branch, with crisp white lane arrows on them. No other lane may be green: '
           'every other lane stays dark grey asphalt with white arrows. '
           'Sign boards: two plain dark-green Korean expressway direction boards (#0B7A43) with a thin white inner border, hanging '
           'from the gantry exactly where the sketch has them, completely BLANK: no text, letters, numbers, arrows or symbols on '
           'them (the app writes the text). '
           'Add realism: fine asphalt texture, crisp white lane markings, white chevron hatching in the gore between the branches, '
           'a concrete median barrier and metal guard rails, grassy embankments with a few trees, distant apartment blocks and '
           'low hills on the horizon. Keep the bottom strip of the image (below the lane arrows) plain asphalt or plain green with '
           'no painted words, because the app places the destination names there. No cars, no people, no text anywhere, no logos, '
           'no route shields, no watermark. ')
JX_DAY = 'Daytime: clear blue sky with a few soft clouds, bright even sunlight, vivid but natural colors.'
JX_NIGHT = ('Night: deep navy sky, the road lit by warm street lights, apartment windows glowing, the white markings and the green '
            'route lanes still bright and easy to read; the scene is dark but clear, not murky.')
JX = {}
for _k in ('exit', 'exit4', 'exit2', 'exit42', 'stay', 'fork'):
    JX['jx_%s_day' % _k] = (('ref/jx_%s.png' % _k,), JX_EDIT, JX_DAY)
    JX['jx_%s_night' % _k] = (('ref/jx_%s.png' % _k,), JX_EDIT, JX_NIGHT)
WIDE_JX = set(JX)
# v256 2판 (부모 세션 점검표 — 운전자 '봐바 이거 안돼, 그대로 쓰는 건 아니지만 비슷하게 좀 만들어 줘', 네이버 성남IC 그림과 나란히):
# 정사각형(1024×1024)으로 그리고 앱이 위 1/4(하늘)을 잘라 4:3 으로 쓴다. 차로 수를 모양마다 글로도 못박는다 (밑그림의 차로 수가 실제 길)
JX2_EDIT = ('Redraw image 1 as a finished junction view for the guidance panel of a premium Korean car navigation app, in the polished '
            '3D computer-graphics style of a Korean expressway junction view: a clean, realistic CG render seen from the driver\'s eye '
            'just above the road, looking straight down the lanes, not a photo and not flat vector art. Image 1 is a layout sketch. '
            'Keep its layout EXACTLY: the same square framing, the same camera view and horizon height, the same place where the road '
            'splits, the same direction and curve of every branch, the overhead sign gantry, and the exact position and size of the two '
            'sign boards. The top quarter of the image is cropped away by the app, so keep it plain sky. '
            'LANE COUNT IS CRITICAL: %s Count the lanes in the sketch and draw exactly that many, each lane the same width. '
            'GEOMETRY IS CRITICAL (like a real junction seen about 300 m before the exit): in the whole foreground and middle of the '
            'image every lane runs straight ahead and parallel toward the same vanishing point; the exit lanes are a straight deceleration '
            'lane beside the through lanes, separated from them only by a lane line, and every lane arrow points straight ahead. Nothing '
            'curves in the foreground. The road splits (the gore with chevron hatching) only far ahead, close to the horizon, exactly where '
            'the sketch has it, and the exit ramp bends to the right only beyond that gore. '
            'Lane markings exactly like a real Korean expressway: dashed white lines between lanes that go the same way, solid white lines '
            'at both road edges, a solid white line where the branches separate, white chevron hatching inside the gore between the branches. '
            'Route highlight: the lanes that are bright green in the sketch are the route. Keep exactly those lanes filled with solid bright '
            'green (#00C853) from the bottom of the image, past the gore and all the way along their branch, with crisp white lane arrows on '
            'them. No other lane may be green: every other lane stays dark grey asphalt with white arrows. '
            'Sign boards: two plain dark-green Korean expressway direction boards (#0B7A43) with a thin white inner border, hanging from the '
            'gantry exactly where the sketch has them, completely BLANK: no text, letters, numbers, arrows or symbols on them (the app writes '
            'the text). Keep the bottom fifth of the image (below the lane arrows) plain lane surface or plain green paint with no painted '
            'words, because the app writes a destination name on every lane there. '
            'Add realism: fine asphalt texture, a concrete median barrier and metal guard rails or sound walls, grassy embankments with a few '
            'trees, distant apartment blocks and low hills on the horizon. No cars, no people, no text anywhere, no logos, no route shields, '
            'no watermark. ')
JX2_GEO_OLD = ('GEOMETRY IS CRITICAL (like a real junction seen about 300 m before the exit): in the whole foreground and middle of the '
               'image every lane runs straight ahead and parallel toward the same vanishing point; the exit lanes are a straight deceleration '
               'lane beside the through lanes, separated from them only by a lane line, and every lane arrow points straight ahead. Nothing '
               'curves in the foreground. The road splits (the gore with chevron hatching) only far ahead, close to the horizon, exactly where '
               'the sketch has it, and the exit ramp bends to the right only beyond that gore. ')
assert JX2_GEO_OLD in JX2_EDIT
# v263 (운전자 '성남IC 는 네이버지도대로'): 경로 출구 차로는 지평선까지 곧게, 그 오른쪽 다른 출구가 빗금 고어에서 갈라져 휜다
_SIDE = (' IMPORTANT for this view: the green exit lane does NOT bend; it runs perfectly straight all the way to the horizon, parallel to the '
         'through lanes. In the foreground the green lane is the rightmost lane, with a solid white edge line on its right. Only in the middle of '
         'the picture does one more grey lane (a different exit) widen out next to the right edge of the green lane; it splits off at a white '
         'chevron-hatched gore and curves away to the right, exactly as in the sketch. That grey ramp stays grey.')
JX2_LANES_TXT = {
    'x31': 'the road has exactly 4 lanes: 3 lanes go straight on the left and 1 lane (the green route) exits to the right far ahead.',
    'x41': 'the road has exactly 5 lanes: 4 lanes go straight on the left and 1 lane (the green route) exits to the right far ahead.',
    'x41s': 'the road has exactly 5 lanes in the foreground: 4 grey lanes go straight on the left and 1 green lane (the route) on their right.' + _SIDE,
    'x22': 'the road has exactly 4 lanes: 2 lanes go straight on the left and 2 lanes (the green route) exit to the right far ahead.',
    'x42': 'the road has exactly 6 lanes: 4 lanes go straight on the left and 2 lanes (the green route) exit to the right far ahead; the outermost lanes may be cut by the image edge.',
    'x42s': ('the road has exactly 6 lanes in the foreground: 4 grey lanes go straight on the left and 2 green lanes (the route) on their right; '
             'the outermost lanes may be cut by the image edge.' + _SIDE),
    'x43': 'the road has exactly 7 lanes: 4 lanes go straight on the left and 3 lanes (the green route) exit to the right far ahead; the outermost lanes may be cut by the image edge.',
    's31': 'the road has exactly 4 lanes: 3 lanes (the green route) go straight on the left and 1 grey lane exits to the right far ahead.',
    's41': 'the road has exactly 5 lanes: 4 lanes (the green route) go straight on the left and 1 grey lane exits to the right far ahead.',
    # v260 (부모 세션, 네이버 서하남교차로): 대칭 Y 가 아니다 — 왼쪽 둘은 지평선까지 곧게, 오른쪽 둘은 곧게 가다 멀리서 오른쪽으로
    'f22': ('this is a city arterial road, not an expressway. It has exactly 4 lanes, divided in the middle by a dotted white line: the '
            'left 2 grey lanes run straight all the way to the horizon, and the right 2 green lanes (the route) run straight beside them '
            'and only veer off to the right in the distance, beyond the gore.'),
    'f22k': ('this is a city arterial road, not an expressway. It has exactly 4 lanes, divided in the middle by a dotted white line: the '
             'left 2 green lanes (the route) run straight all the way to the horizon, and the right 2 grey lanes run straight beside them '
             'and only veer off to the right in the distance, beyond the gore.'),
}
# v293 (운전자 '신갈JC원주는 왼쪽처럼 보여주는게 더 좋아보이는데', '바로 오른쪽 커브길인데 두개다 직진처럼 그려놓은' — 네이버 신갈분기점 '원주'):
#   x41c 는 고어가 그림 가운데쯤 가깝고 출구가 고어 바로 뒤에서 급하게 오른쪽으로 휜다. 다른 2판 그림의 '앞쪽 곧게, 고어는 지평선 가까이'(v258)
#   문단만 바꾼다
# v298 (부모 세션: 'goes up and then bends to the right' 은 303 · 1060 후보 대부분이 갈고리·유턴 모양 — 네이버 ↱ 는 곧은 몸통 끝만 45° 오른쪽 위로)
_ARROW45 = ('one white road arrow shaped like ↱, painted flat on the lane in perspective: a straight shaft that lies along its lane and leans '
            'exactly like the straight-ahead arrows in the neighbouring lanes, and only its tip turns about 45 degrees to the right of the shaft, '
            'so on the picture the arrowhead points almost straight up. The arrowhead never points right, down or back (no hook, no cane, no U-turn shape). ')
JX2_GEO_CURVE = ('GEOMETRY IS CRITICAL (like the junction view of a navigation app about 300 m before this exit): in the foreground all lanes run '
                 'straight and parallel; the green exit lane is the rightmost lane beside the grey through lanes, separated from them by a SOLID '
                 'white line from the very bottom of the image (not dashed), and that solid line curves away to the right with the ramp. The road splits (the gore with white chevron hatching) close ahead, in the middle of the picture, exactly where the '
                 'sketch has it. After the gore the green exit ramp bends GENTLY to the right with a large radius (v293b, driver: like Naver) and sweeps '
                 'in a wide curve to the right edge of the picture just below the horizon, while the grey through lanes continue straight to the horizon. From the gore on, the ramp has two lanes: '
                 'the green route lane on the left and one grey lane on its right, separated by a dashed white line, with a solid white edge on the '
                 'outside. The grey through lanes have straight-ahead arrows. Each green exit lane has ' + _ARROW45)
JX2_LANES_TXT['x41c'] = ('the road has exactly 5 lanes in the foreground: 4 grey lanes go straight on the left and 1 green lane (the route) on '
                         'their right, which runs straight beside them in the lower part of the picture, then leaves at the gore and bends gently to the right.')
# v297 x42c (운전자 거리뷰 신갈JC 원주 '출구 두 차로로'): 출구 두 차로가 함께 완만하게 휘다가 빗금 고어에서 다시 갈린다. 표지판 세 장
JX2_LANES_TXT['x42c'] = ('the road has exactly 6 lanes in the foreground: 4 grey lanes go straight on the left and 2 green lanes (two exit lanes, '
                         'side by side, separated by a dashed white line) on their right. The two green exit lanes leave together at the gore and bend '
                         'gently to the right; a little later they split again at a second white chevron-hatched gore: the left green lane continues '
                         'gently, the right green lane veers further to the right, exactly as in the sketch. Both exit lanes stay green.')
JX2_CURVE = {'x41c', 'x42c'}
JX2_THREE_BOARDS = {'x42c'}   # 표지판 세 장 (본선 위 하나 · 출구 차로마다 하나)
JX2 = {}
for _k, _t in JX2_LANES_TXT.items():
    _e = JX2_EDIT.replace(JX2_GEO_OLD, JX2_GEO_CURVE) if _k in JX2_CURVE else JX2_EDIT
    if _k in JX2_THREE_BOARDS:
        _e = (_e.replace('the exact position and size of the two sign boards', 'the exact position and size of the three sign boards')
              .replace('Sign boards: two plain dark-green', 'Sign boards: three plain dark-green')
              .replace('the green exit lane is the rightmost lane beside the grey through lanes', 'the two green exit lanes are the rightmost lanes beside the grey through lanes'))
    JX2['jx2_%s_day' % _k] = (('ref/jx2_%s.png' % _k,), _e % _t, JX_DAY)
    JX2['jx2_%s_night' % _k] = (('ref/jx2_%s.png' % _k,), _e % _t, JX_NIGHT)

# v298 곳마다 그림 (부모 세션 '곳마다 그림 만들어' — keys 네이버 330m 낮 2026-11-29, 밑그림 tools/jx_scene2.py SPOTS · 부모 세션 승인 review2_spots5):
#   그 분기점에서만 쓰는 그림 jxs_<junc_dest id>. 차로 수 · 고어 자리 · 휘는 모양 · 화살표 · 표지판 수를 곳마다 글로도 못박는다
_GEO_HEAD = 'GEOMETRY IS CRITICAL (like the junction view of a navigation app about 300 m before this junction, matching the sketch exactly): '
_BOARD1 = ('Sign board: ONLY ONE plain dark-green Korean expressway direction board (#0B7A43) with a thin white inner border, hanging from the '
           'gantry exactly where the sketch has it, with no other board anywhere on the gantry, completely BLANK')
_BOARDS_R = ('Sign boards: two plain dark-green Korean expressway direction boards (#0B7A43) with a thin white inner border, hanging side by side '
             'from the RIGHT half of the gantry exactly where the sketch has them (nothing hangs over the left lanes), completely BLANK')
JXS_SPOT = {
    # 1060 신갈JC 북행 '인천 인천 원주'
    # v318 (운전자 12/3 '7번 8번 다시' — 네이버 355m): 원주는 맨 앞부터 따로, 인천 둘만 고어 뒤 S 로 오른쪽, 위에서 내려다본 구도
    '1060': ('the road has exactly 7 lanes in the foreground: 4 grey lanes go straight on the left and 3 green lanes on their right (two '
             'green lanes side by side separated by a dashed white line, then a narrow gap with a double solid white line, then one more '
             'green lane along the right guard rail); the leftmost grey lane is cut by the left image edge.',
             _GEO_HEAD + 'seen from HIGH above like a navigation app junction view, looking down the road, so the whole split is visible '
             'below the sign boards. On the far left a yellow centre line, a light concrete median and part of the opposite carriageway; '
             'the line between the first and the second grey lane is a SOLID BLUE line (bus-only lane). The four grey through lanes run '
             'straight up under the left sign board. The two left green lanes are separated from the grey lanes by a SOLID white line from '
             'the very bottom; they run straight to the gore just beyond the road arrows, where a yellow-and-black striped crash cushion '
             'with a few orange barrels stands on the gore nose with a SHORT patch of white chevron hatching, and a grassy island with a '
             'small tree behind it; beyond the gore these two green lanes bend smoothly to the right in a gentle S-curve and disappear under '
             'the right sign board. The rightmost green lane is its own ramp from the very bottom, separated from the two green lanes by a '
             'double solid white line, and it sweeps in a wide curve to the right edge of the image along a metal guard rail with green '
             'shrubs behind. The grey through lanes and the two left green lanes have straight-ahead arrows; the rightmost green lane has '
             + _ARROW45, 2),
    # 1020 판교JC 서울TG 쪽 '일산·안양 | 구리·성남 ×2' (1020k 는 같은 그림, 경로 = 본선)
    '1020': ('the road has exactly 7 lanes in the foreground: 4 grey lanes go straight on the left and 3 green lanes (the route, side by side, '
             'separated by dashed white lines) exit on their right; the outermost lanes may be cut by the image edge.'
             ' Seen from slightly above like a navigation app junction view (v316): left of the yellow centre line a concrete median wall with a fence and the opposite carriageway beyond it; a wide toll-plaza canopy with a row of arched roofs crosses the far background.', None, 1),
    '1020k': ('the road has exactly 7 lanes in the foreground: 4 green lanes (the route) go straight on the left and 3 grey lanes (side by '
              'side, separated by dashed white lines) exit on their right; the outermost lanes may be cut by the image edge.'
             ' Seen from slightly above like a navigation app junction view (v316): left of the yellow centre line a concrete median wall with a fence and the opposite carriageway beyond it; a wide toll-plaza canopy with a row of arched roofs crosses the far background.', None, 1),
    # 303 수원신갈IC 남행 '수원 신갈 ×2'
    '303': ('the road has exactly 6 lanes in the foreground: 4 grey lanes go straight on the left and 2 green lanes (the route, separated by '
            'a dashed white line) exit on their right; the outermost lanes may be cut by the image edge.',
            _GEO_HEAD + 'in the whole foreground and middle of the image every lane runs straight ahead and parallel toward the same vanishing '
            'point; the two green exit lanes run straight beside the four grey through lanes, separated from them by a SOLID white line from '
            'the very bottom of the image. The road splits only far ahead, close to the horizon, exactly where the sketch has it, and the exit '
            'lanes bend gently to the right only there. A tall transparent sound wall (glass panels between steel posts) runs along the right '
            'edge of the exit lanes, exactly as in the sketch. Seen from slightly above (v316, like the navigation app): a grassy mountain slope '
            'on the far left beyond a concrete median barrier with the opposite carriageway. Every lane, including the two green exit lanes, has '
            'a plain straight-ahead arrow pointing along its lane (no turn arrows). ', 1),
    # 839 서하남IC 북동행 '강동 서하남 ×2'
    '839': ('the road has exactly 6 lanes in the foreground: 4 grey lanes go straight on the left and 2 green lanes (the route, separated by '
            'a dashed white line) exit on their right; the outermost lanes may be cut by the image edge.',
            _GEO_HEAD + 'in the foreground all lanes run straight and parallel; the two green exit lanes are the rightmost lanes, separated from '
            'the four grey through lanes by a dashed white line. The road splits close ahead, a little below the middle of the picture, exactly '
            'where the sketch has it, at a gore with white chevron hatching; after the gore the two green exit lanes bend strongly to the right '
            'and leave the picture at the right edge, while the four grey through lanes run straight a little longer and then bend gently to the RIGHT '
            'in the distance and disappear under the sign boards (the through road is a gentle RIGHT-hand dog-leg too; it never bends left). '
            'Seen from higher above like a navigation app junction view; left of the first grey lane a wide light-grey concrete median and the '
            'opposite carriageway beyond it. Right of the '
            'exit lanes runs one more grey ramp lane that curves right alongside them. Every lane, including the two exit lanes, has a '
            'straight-ahead arrow that points along its lane, nearly upright like the arrows of a navigation app junction view. ', 'r'),
    # 1021 판교IC 남행 '대전, 신갈분기점' (v306, 네이버 에뮬레이터 345m: 왼쪽 3 분당·판교·수지 · 오른쪽 2 경로, 표지 2)
    '1021': ('the road has exactly 5 lanes in the foreground: 3 grey lanes on the left and 2 green lanes (the route, separated by a dashed '
             'white line) on their right; the outermost lanes may be cut by the image edge.',
             _GEO_HEAD + 'in the foreground all five lanes run straight and parallel; the two green lanes are separated from the three grey lanes '
             'by a SOLID white line from the very bottom of the image. The road splits close ahead, a little below the middle of the picture, '
             'exactly where the sketch has it, at a gore with white chevron hatching. After the gore the three grey lanes curve strongly to the '
             'LEFT in one wide bend and leave the picture at the left edge, with a metal guardrail along their left side; the two green lanes '
             'keep going ahead and bend only gently to the LEFT on their way to the horizon, a little left of the centre. A tall sound wall '
             '(grey panels between steel posts) runs along the right edge of the green lanes, exactly as in the sketch. Every lane has a '
             'straight-ahead arrow that points along its lane. ', 2),
    # v311 탄천IC 산성대로 서행 '직진' (네이버 243m): 고가 밑 일반도로 4 차로 — 왼쪽 2 회색 · 오른쪽 2 초록(경로 분당 + 우회전 수서)
    # v318 (운전자 12/3 '15번은 완전 네이버처럼 위에서 본 느낌으로'): 네이버 243m 를 처음부터
    'tc1': ('this is a city arterial road in Seongnam, not an expressway, seen from HIGH above (about 30 degrees down) like a navigation '
            'app junction view. It has exactly 4 lanes in the foreground: 2 grey lanes on the left, then a raised island, then 1 green lane '
            '(the route) and 1 grey lane on its right.',
            _GEO_HEAD + 'a thick grey concrete overpass crosses the WHOLE picture some distance ahead, exactly where the sketch has it, '
            'carried by square concrete piers; the ONE sign board is fixed to the front face of that overpass (no gantry). The camera is well '
            'before the overpass, so the road under it and beyond it is visible. A yellow centre line runs along the left edge of the two '
            'left grey lanes, which bend slightly to the LEFT under the overpass; guard rail, grass and a street light on the far left. Between '
            'those grey lanes and the green lane a long narrow white-outlined island with white chevron hatching starts low in the picture and '
            'widens toward one overpass pier, with a yellow-and-black crash cushion and red-white posts at its nose by the pier. The green '
            'lane goes STRAIGHT ahead under the overpass. The rightmost grey lane turns RIGHT just past the overpass into a city '
            'intersection with yellow kerb lines and road markings on the right. The left grey lanes and the green lane have straight-ahead '
            'arrows; the rightmost grey lane has ' + _ARROW45, 1),
    # v315 여수사거리 '판교, 성남IC' 오른쪽 고속도로 진입 (네이버 176m, 밤): 일반도로 회색 4 곧게 + 초록 1 (경로)이 고어 뒤 오른쪽으로 크게
    # v318 (운전자 12/3 '17번 다시 — 제대로 참고하라니까'): 네이버 176m 를 처음부터
    'ys1': ('this is a wide city arterial road (Seongnam-daero) at a big intersection in Seongnam, not an expressway, seen from slightly above. '
            'In the foreground there are 4 grey lanes on the left (no arrows on them, only lane lines) and 1 green lane (the route, the entrance '
            'ramp to the expressway) on their right; the leftmost grey lane is cut by the image edge.',
            _GEO_HEAD + 'the four grey lanes sweep to the LEFT in a wide curve ahead; a yellow centre line runs along their left edge with a '
            'grassy median beyond it, and the line between the second and the third grey lane is a BLUE dashed bus-lane line (all other grey '
            'lane lines white dashed). The green lane is separated from the grey lanes by a SOLID white line from the very bottom; it runs '
            'STRAIGHT ahead for a long way and only in the middle of the picture, exactly where the sketch has it, turns smoothly to the RIGHT '
            'along a raised kerb with a yellow edge line and a light-grey concrete sidewalk and low wall on its outside, leaving the picture at '
            'the right edge. Where the grey lanes and the green lane part there is a small gore with a short patch of white hatching, an '
            'orange-and-black striped barrier and a few orange delineator posts, right at the foot of ONE grey sign pole that stands between '
            'the two sign boards (the boards hang from short arms on that single pole; there is NO gantry across the road). A concrete '
            'overpass crosses far away on the horizon behind the boards. On the green lane: two faint white chevron stripes and ONE SMALL '
            'white arrow like ↱ (short straight shaft, tip turning right) placed in the middle of the lane well above the bottom fifth, so the '
            'lane clearly goes straight first. City buildings and street lights. ', 2),
    # v311 탄천IC '오른쪽 도시고속도로 진입' (네이버 201m): 회색 2 곧게 + 초록 1 (경로 용인)이 고어 뒤 오른쪽으로 크게
    # v318 (운전자 12/3 '16번도 위에서 본 느낌으로'): 네이버 201m 를 처음부터
    'tc2': ('this is a city road at a wide intersection in Seongnam leading onto an urban expressway entrance, not an expressway, seen from '
            'HIGH above (about 30 degrees down) like a navigation app junction view. In the foreground there are exactly 3 lanes: 2 grey lanes '
            'in the middle and 1 green lane (the route) on their right; left of them a wide multi-lane city road area.',
            _GEO_HEAD + 'ahead lies a WIDE city intersection: a big cross road runs left to right across the middle of the picture and many '
            'lanes with white dashed lines and yellow centre lines spread out on the left. In the lower left corner a YELLOW chevron-hatched '
            'traffic island with orange-and-white delineator posts. The two grey lanes, bounded by solid white lines, run STRAIGHT ahead '
            'through the intersection. The green lane is separated from them by a SOLID white line from the very bottom; just before the '
            'intersection, exactly where the sketch has it, it curves to the RIGHT into an entrance slip road that leaves the picture at the '
            'right edge, with a YELLOW chevron-hatched area on its outside, a kerb, a grass verge and tall trees on the right. The two sign '
            'boards hang side by side from ONE tall pole with an arm on the right side of the road (no gantry across the road). The grey lanes '
            'have straight-ahead arrows; the green lane has ' + _ARROW45, 2),
    # v312 운전 기록 출퇴근 길 (네이버 에뮬레이터 2026-12-02 jx_*)
    # v318 (운전자 12/3 '13번은 완전 네이버처럼 위에서 본 느낌으로'): 네이버 298m 를 처음부터
    's151': ('this is a wide city intersection approach just before an expressway entrance, seen from HIGH above (about 35 degrees down) '
             'like a navigation app junction view, not an expressway. In the foreground there are exactly 5 lanes: 3 grey lanes on the left '
             'and 2 green lanes (the route, separated by a dashed white line) on their right; a yellow centre line runs along the left edge of '
             'the grey lanes with the opposite carriageway beyond it.',
             _GEO_HEAD + 'the three grey lanes run straight ahead toward the overpass on the horizon. The two green lanes are separated from '
             'the grey lanes by a SOLID white line from the very bottom and almost at once sweep to the RIGHT in a wide curve (a right-turn '
             'slip road) with a raised kerb and a strip of sidewalk on their outside, leaving the picture at the right edge in the lower half. '
             'Between the green lanes and the grey lanes the intersection asphalt opens up. YELLOW chevron-hatched islands exactly where the '
             'sketch has them: one on the left of the grey lanes (where a left road branches off up-left) and one right of the third grey lane '
             'in the distance, next to a grey ramp road that climbs up to the right toward the overpass. A long concrete overpass crosses the '
             'far background behind the sign boards. Every lane has one straight-ahead arrow just above the bottom fifth. ', 2),
    's159': ('the road has exactly 5 lanes in the foreground: 1 grey lane on the far left and 4 green lanes (the route, side by side, separated by '
             'dashed white lines) on its right; the outermost lanes may be cut by the image edge.',
             _GEO_HEAD + 'in the foreground all lanes run straight and parallel; the four green lanes are separated from the grey lane by a SOLID '
             'white line from the very bottom of the image. A little below the middle of the picture, exactly where the sketch has it, the four '
             'green lanes leave together at a gore with white chevron hatching and sweep to the RIGHT in one wide curve to the right edge; the grey '
             'lane continues straight ahead and passes under a concrete overpass bridge with Y-shaped piers that crosses the background on the '
             'left. Far left, beyond a black-and-yellow striped concrete barrier, the lanes of another road. A high-voltage pylon stands on the '
             'grass on the right. The camera is slightly higher than a car, looking down the road. Every lane has a straight-ahead arrow that '
             'points along its lane. ', 2),
    's339': ('the road has exactly 7 lanes in the foreground: 5 grey lanes go straight on the left and 2 green lanes (the route, separated by a '
             'dashed white line) on their right; the outermost lanes may be cut by the image edge.',
             _GEO_HEAD + 'in the foreground all lanes run straight and parallel; the two green lanes are separated from the five grey through lanes '
             'by a SOLID white line from the very bottom of the image. A little below the middle of the picture, exactly where the sketch has it, '
             'the two green lanes leave at a gore with white chevron hatching and bend to the RIGHT in a wide curve, with a tall sound wall (grey '
             'panels between steel posts) along their right side exactly as in the sketch; the five grey lanes continue straight to the horizon. '
             'Every lane has a straight-ahead arrow that points along its lane. ', 2),
    'n222': ('the road has exactly 4 lanes in the foreground: 2 grey lanes on the left and 2 green lanes (the route, separated by a dashed white '
             'line) on their right; the outermost lanes may be cut by the image edge.',
             _GEO_HEAD + 'this is a fork on an expressway connector: in the foreground all four lanes run straight and parallel, the two groups '
             'separated by a double SOLID white line from the very bottom of the image. Around the middle of the picture, exactly where the sketch '
             'has it, the road splits: at the nose of the split stands a yellow-and-black striped crash cushion, and behind it a RAISED GRASS '
             'ISLAND with concrete kerbs separates the two branches (grass, not paint). The two grey lanes curve gently to the LEFT, the two green '
             'lanes curve gently to the RIGHT. Leafy trees and a guardrail on the far left, a tall sound wall and street lights on the right, an '
             'overpass crossing the background. Every lane has a straight-ahead arrow that points along its lane. ', 2),
    '1060k': ('the road has exactly 7 lanes in the foreground: 4 green lanes (the route, separated by dashed white lines) go straight on the left '
              'and 3 grey lanes (the exit, side by side, separated by dashed white lines) on their right; the outermost lanes may be cut by the image edge.',
              _GEO_HEAD + 'in the foreground all lanes run straight and parallel; the three grey exit lanes are separated from the four green through '
              'lanes by a SOLID white line from the very bottom of the image. The horizon sits high, so the road fills most of the picture. The road '
              'splits close ahead, just beyond the road arrows, exactly where the sketch has it, with white chevron hatching in the gore and grass '
              'behind it. Right after the gore the three grey exit lanes swing widely to the right together; then the left two of them curve back to '
              'the LEFT in a smooth S-bend and run on toward the horizon just right of the green through lanes; the rightmost grey lane separates even '
              'earlier at a second white chevron-hatched gore and sweeps in a wide curve to the right edge. The four green through lanes continue '
              'straight to the horizon. The through lanes and the left two exit lanes have straight-ahead arrows; the rightmost exit lane has ' + _ARROW45, 2),
    's538': ('this is a wide expressway interchange road just after a toll gate. It has exactly 4 lanes in the foreground: 3 grey lanes on the left '
             'and 1 green lane (the route) on their right; the outermost lanes may be cut by the image edge.',
             _GEO_HEAD + 'in the foreground all lanes run straight and parallel; the green lane is separated from the grey lanes by a SOLID white '
             'line from the very bottom of the image. A little below the middle of the picture, exactly where the sketch has it, the grey lanes '
             'bend gently to the LEFT and the green lane keeps going straight, so a narrow gore with white chevron hatching opens between them. '
             'A tall transparent sound wall runs right beside the green lane on the right. Seen from HIGH above like a navigation app junction view '
             '(v318). The three grey lanes are normal-width lanes; directly left of the first grey lane there is only a solid white edge line, a '
             'narrow shoulder and a TALL CONCRETE WALL that follows the curve (no wide empty lane, no median, no opposite carriageway, no blue bus '
             'lane). Far ahead a concrete overpass crosses the road behind the sign boards. The grey lanes have straight-ahead arrows; the green '
             'lane has a straight-ahead arrow that points along its lane. ', 2),
    # v316 s564 수원신갈IC '수원, 신갈' (운전자 12/3 '양갈래가 아니라 한 길에서 둘로 갈라지는 혼합 길, 완전히 네이버를 따라'): 네이버 260~107m
    # v318 (운전자 12/3 '11번도 길이 두 갈래인데 한 방향에서 갈래가 나눠지는 거임'): 네이버 149~0m
    's564': ('this is an expressway interchange ramp seen from HIGH above like a navigation app junction view. In the foreground there is ONE '
             'WIDE green lane (the route) in the middle of the picture, with exactly one straight-ahead arrow on it. Left of it, beyond a strip '
             'of white diagonal hatching, runs one grey ramp lane; right of it, beyond another strip of white diagonal hatching, runs another '
             'grey ramp lane; metal guard rails and grass slopes on both outer sides.',
             _GEO_HEAD + 'this is ONE road that splits into two branches ahead, exactly where the sketch has it: the left grey lane and its '
             'hatching swing away to the LEFT (towards the left edge, behind a guard rail) and the wide green lane sweeps to the RIGHT in a wide '
             'curve towards the upper right, while the right grey ramp lane curves away further right. A white chevron-hatched gore opens '
             'between the left grey branch and the green lane where they part. No other lane is green. An elevated expressway viaduct crosses '
             'far away in the background on the right. The green lane has a straight-ahead arrow that points along its lane. ', 2),
}
_GEO_1020 = (_GEO_HEAD + 'in the foreground all lanes run straight and parallel; the three exit lanes are separated from the four through lanes by '
             'a SOLID white line from the very bottom of the image. The road splits close ahead, a little below the middle of the picture, '
             'exactly where the sketch has it, at a gore with white chevron hatching; right after the gore the three exit lanes bend strongly to '
             'the right together in one wide curve and leave the picture at the right edge, while the through lanes continue straight to the '
             'horizon. Every lane, including the three exit lanes, has a straight-ahead arrow. ')
_BOARDS2 = ('Sign boards: two plain dark-green Korean expressway direction boards (#0B7A43) with a thin white inner border, hanging from the '
            'gantry exactly where the sketch has them, completely BLANK')
assert JX2_EDIT.count(_BOARDS2) == 1
# v298: 첫 판 밤 후보 20장 중 14장이 낮 하늘로 나왔다 (밑그림이 낮 색이고 밤 글이 맨 끝) — 밤을 맨 앞에 못박는다
_NIGHT_HEAD = ('IT IS NIGHT (most important): draw this junction view at night, after dark. A deep navy night sky with no daylight, no blue day sky, '
               'no sun and no white clouds; the street lights along the road are switched on and glow warm, the apartment windows on the horizon are lit, '
               'and the road is lit only by the street lights. The bright green route lanes, the white lane markings and the blank green sign boards '
               'stay clearly visible. Only the time of day changes: everything else follows the instructions below exactly. ')
JXS = {}
# v316 (운전자 12/3 '파란 버스전용차로도 그려 주기'): 밑그림(jx_scene2 bus)의 1·2차로 사이 파란 점선을 그대로
JXS_BUS = {'1020', '1020k', '303'}   # v318 1060 은 네이버처럼 파란 실선 (글에 따로)
_BUS = ('BUS LANE: the line between the first (leftmost) and the second lane is a BLUE dashed line (the Korean expressway bus-only lane '
        'marking), exactly where the sketch has it; every other lane line stays white. ')
for _id, (_t, _g, _b) in JXS_SPOT.items():
    _e = JX2_EDIT.replace(JX2_GEO_OLD, _g or _GEO_1020)
    if _b == 1:
        _e = _e.replace(_BOARDS2, _BOARD1).replace('the exact position and size of the two sign boards', 'the exact position and size of the one sign board')
    elif _b == 'r':
        _e = _e.replace(_BOARDS2, _BOARDS_R)
    if _id in JXS_BUS:
        _e = _e + _BUS
    if _id == 'tc1':
        _e = _e.replace('the overhead sign gantry', 'the overpass with the sign board fixed to it (no gantry)').replace('hanging from the gantry', 'fixed to the front of the overpass')
    if _id == 'tc2':
        _e = _e.replace('the overhead sign gantry', 'the single sign pole with an arm on the right (no gantry)').replace('hanging from the gantry', 'hanging from the arm of one pole on the right')
    if _id == 'ys1':
        _e = _e.replace('the overhead sign gantry', 'the single sign pole between the two boards (no gantry)')
    if _id == '1060':
        _e = _e.replace("seen from the driver's eye just above the road, looking straight down the lanes", 'seen from high above the road like a navigation junction view, looking down the lanes')
    JXS['jxs_%s_day' % _id] = (('ref/jxs_%s.png' % _id,), _e % _t, JX_DAY)
    JXS['jxs_%s_night' % _id] = (('ref/jxs_%s.png' % _id,), _NIGHT_HEAD + _e % _t, JX_NIGHT)
# v320 (운전자 12/3 3차 '길 휘어진 거랑 가는 방향 너무 달라 제대로 좀 봐줘'): 여덟 곳은 네이버 화면을 그대로 따라 칠한 밑그림(tools/jx_trace.py)을
#   '그대로 베껴' 그리게 한다 — 길 가장자리·휘는 자리·갈라지는 높이를 옮기지 말 것
JXT_EDIT = ('Redraw image 1 as a finished junction view for the guidance panel of a premium Korean car navigation app, in the polished 3D '
            'computer-graphics style of a Korean navigation junction view: a clean, realistic CG render seen from high above the road, not a photo '
            'and not flat vector art. Image 1 is an exact flat-colour TRACING of the real junction view. TRACE IT EXACTLY: keep the same square '
            'framing and the same high camera; every road edge, lane line, curve, island, kerb and the exact place where each road bends or splits must '
            'stay exactly where image 1 has it. Do not straighten, bend, widen, narrow, move or add any road, lane, island, gore or hatching, and do not '
            'remove any. %s'
            'Colours in image 1: dark grey = asphalt; white = lane lines, road arrows and hatching; yellow = yellow lines and yellow hatching; blue line = '
            'bus lane line; light grey = concrete barrier, kerb, sidewalk, wall or overpass; light green = grass; dark green = trees; bright green = the '
            'route lanes. Route highlight: keep exactly the bright green lanes filled with solid bright green (#00C853), with the same white arrows on '
            'them; no other road surface may be green. Keep every white road arrow exactly as drawn (same kind, same direction). Sign boards: keep them '
            'exactly where and as big as image 1 has them, as plain %s boards with a thin white inner border, completely BLANK: no text, letters, '
            'numbers, arrows or symbols on them (the app writes the text). The top quarter of the image is cropped away by the app: keep it plain sky. '
            'Keep the bottom part of every lane (where the app writes the lane names) plain lane surface with no painted words. Add realism only in '
            'textures and scenery: fine asphalt texture, metal guard rails, kerbs, grass and trees, distant apartment blocks and low hills. No cars, '
            'no people, no text anywhere, no logos, no route shields, no watermark. ')
_GREEN_B, _BLUE_B = 'dark-green Korean expressway direction (#0B7A43)', 'blue Korean city road direction (#1654BE)'
JXT_SPOT = {
    'ys1': ('A wide city arterial road at an intersection. The grey through lanes run STRAIGHT (no curve) from the bottom left towards the vanishing '
            'point a little right of the centre, with a yellow centre line on the far left and a blue dashed bus lane line. The rightmost lane, the '
            'green route, runs straight up right beside them, separated only by a thick white dashed line (no hatched gore, no island between them), '
            'and at about two thirds of the way down it turns RIGHT around a rounded kerb corner just below the sign pole and leaves at the right '
            'edge. Right of the green lane a wide grey sidewalk kerb with a yellow edge line. One sign pole between the two boards. ', _GREEN_B),
    '1060': ('An expressway junction seen from high above. Four grey lanes on the left run straight up to the far end under the sign boards. Right '
             'of them, behind a solid white line, two green lanes make a smooth S: up and slightly left past a small hatched gore with a yellow-black '
             'crash cushion and a grass island, then sweeping to the right towards the right edge. The third green lane on the far right starts at '
             'the bottom right corner and runs right next to the second green lane, separated only by a double dashed line, and leaves at the right '
             'edge at mid height; its arrow is a straight arrow along its lane. ', _GREEN_B),
    '839': ('An expressway seen from slightly above. Four grey lanes curve gently to the right towards the sign boards. The two green lanes on the '
            'right split off at a white-hatched gore and sweep strongly to the right, leaving the picture at the right edge at mid height. Outside '
            'the green lanes there is only a narrow shoulder and a guard rail: no other lane. ', _GREEN_B),
    's538': ('An expressway behind a toll gate, seen from high above. The three grey lanes go up and then curve to the LEFT under a distant '
             'overpass. The green lane on the right goes up beside a tall sound wall and, at the middle of the picture, turns RIGHT behind the '
             'wall; a short white-hatched gore lies between the grey lanes and the green lane where they part. A tall concrete wall on the far left. ',
             _GREEN_B),
    's564': ('ONE wide ramp seen from high above: in the lower two thirds the wide green lane is in the middle with white ladder hatching strips '
             'and dark grey shoulders on both sides, all side by side as one road. Just below the sign boards this road splits in two: the green '
             'lane curves away to the RIGHT and the grey part on the left curves away to the LEFT. Guard rails and grass on both sides. ', _GREEN_B),
    's151': ('A city arterial road seen from high above. Three grey lanes go straight towards a distant overpass, with a yellow centre line and a '
             'yellow-hatched island on the left. The two green lanes on the right run up right beside the third grey lane (only a short thick '
             'dashed line between them) and then turn RIGHT in a wide curve, leaving at the right edge; a yellow-hatched triangle island lies above '
             'them and a rounded kerb with a yellow line at the bottom right. ', _GREEN_B),
    'tc1': ('A city road seen from high above, with a wide overpass crossing the whole picture far ahead and the blue sign board fixed to the front '
            'of the overpass. Two grey lanes on the left with a yellow centre line; then a white-bordered teardrop-shaped hatched island in the '
            'middle that starts as a point in the lower part and widens up to a crash cushion at the overpass pier; the green lane right of the '
            'island goes straight up under the overpass; one more grey lane on the right; right of it open asphalt with yellow road markings, '
            'not grass. ', _BLUE_B),
    'tc2': ('A city road at a wide intersection seen from high above. Two grey lanes go straight up between solid white lines to a stop line. The '
            'green lane on their right runs straight up along that solid white line and then turns RIGHT around the intersection corner, leaving '
            'at the right edge. Right of the green lane yellow ladder hatching on the asphalt, then a kerb, grass and trees. One sign pole on the '
            'right with a long arm holding both blue boards. ', _BLUE_B),
    # v322 (운전자 '실선 점선 쪽도 구분 잘 해 주면 좋겠고, 2번째처럼 저런 지형도 같이 — 톨게이트인 줄'): 판교분기점 서울 유지
    '1020k': ('An expressway seen from high above. The four green route lanes on the left run straight ahead towards a wide grey concrete '
              'overpass that crosses the whole picture far ahead; on top of the overpass is a row of arch-shaped roof frames (a covered '
              'bridge, NOT a toll gate: no toll booths, no wide empty plaza). EVERY green lane is painted separately: between two green '
              'lanes there is a dark asphalt band with a crisp white DASHED line, and the right edge of the fourth green lane is a SOLID white '
              'line all the way to the gore. Left of the first green lane: a blue dashed bus-lane line and a yellow solid line, then a '
              'concrete barrier and the opposite carriageway. On the right, beyond a white-hatched gore, three grey exit lanes curve to the '
              'right; between the main road and the exit road there is a green GRASS slope. One sign board stands on a single round concrete '
              'pillar on the grass on the right (no gantry over the road). ', _GREEN_B),
    # v322 (운전자 '예전 그림 다 다시 그려 줘'): 네이버 장면을 따라 칠한 밑그림 — 색은 차로마다, 차선 자리는 그대로
    '1020': ('An expressway seen from high above, the same place as the picture with the covered bridge: a wide grey concrete overpass with a row '
             'of arch-shaped roof frames crosses the whole picture far ahead (a covered bridge, NOT a toll gate). The four grey through lanes on '
             'the left run straight under it, separated by white dashed lines, with a blue dashed bus-lane line and a yellow line on the far left. '
             'On the right, beyond a white-hatched gore, the three green exit lanes curve to the right; EVERY green lane is painted separately '
             'with a dark asphalt band and a white dashed line between them. A green grass slope lies between the main road and the exit road. One '
             'sign board stands on a single round concrete pillar on the grass on the right (no gantry over the road). ', _GREEN_B),
    'n222': ('An expressway seen from slightly above where the road splits into a Y: two grey lanes curve gently to the LEFT and the two green '
             'lanes curve to the RIGHT, separated by a white-hatched gore with a yellow-black crash cushion at its tip. Each green lane is painted '
             'separately with a dark band and a white dashed line between them. Two sign boards on one pole between them, a street lamp on the '
             'right, big trees on both sides and a sound wall on the right. ', _GREEN_B),
    '1021': ('An expressway ramp seen from high above: three grey lanes on the left curve gently to the left, and the two green lanes on the right '
             'go up and bend to the left in the distance, separated from the grey lanes by a solid white line and a white-hatched gore. Each green '
             'lane is painted separately with a dark band and a white dashed line between them. A tall sound wall on the right, a long overpass '
             'far away, two sign boards over the middle with a small number strip on top of the left one. ', _GREEN_B),
    's339': ('An expressway junction seen from slightly above: five grey lanes curve gently to the LEFT, and the two green lanes on the right curve '
             'to the RIGHT beyond a white-hatched gore. Each green lane is painted separately with a dark band and a white dashed line between '
             'them. A huge curved elevated expressway passes overhead at the top right, a tall sound wall on the right, a concrete barrier and '
             'another road on the far left. Two sign boards hang from the elevated road, the right one with a small number strip on top. ', _GREEN_B),
    '303': ('An expressway seen from slightly above: four grey lanes run straight ahead, separated by white dashed lines with a blue dashed bus-lane '
            'line on the left, and the two green lanes on the right run along a tall transparent sound wall and curve gently to the right. Each '
            'green lane is painted separately with a dark band and a white dashed line between them. A wooded mountain on the left, one sign board '
            'in the middle above the road. ', _GREEN_B),
    's159': ('An expressway junction seen from slightly above: one grey lane on the left goes straight towards a distant bridge, with black-and-'
             'yellow chevron markings on the far left; the three green lanes on the right sweep to the right in a wide curve. Each green lane is '
             'painted separately with a dark band and a white dashed line between them. Two sign boards on short legs over the middle, a power '
             'pylon on the right. ', _GREEN_B),
    # v327 (운전자 '자주 가는 곳부터'): 예전 파란 그림이 뜨던 곳 — 네이버 −299 m 화면을 따라 칠한 밑그림
    'sh1': ('A wide road seen from high above. The two green lanes left of the middle run straight up and lean slightly to the left in the '
            'distance, separated by a white dashed line, and pass under the sign boards. Right of them, behind a solid white line and a narrow '
            'white-hatched gore, the two grey lanes on the right curve to the RIGHT around a grass slope with a guard rail. Left of the green '
            'lanes, beyond a white edge line, a low concrete barrier painted with black-and-yellow chevron stripes (the yellow band in image 1), '
            'and beyond it a separate grey ramp road that climbs away to the upper left between white edge lines. Two sign boards side by side '
            'on one gantry over the green lanes. ', _GREEN_B),
    'sg1': ('An expressway seen from high above. On the far left, beyond a yellow line, a concrete median with a green stripe and the opposite '
            'carriageway with many lanes, and a tall curved street-lamp pole. Then one grey bus lane with a white diagonal arrow, bounded on its '
            'right by a blue dashed bus-lane line; then the three green lanes running STRAIGHT ahead, separated by white dashed lines, under a '
            'long concrete overpass far ahead. Right of them a solid white line, a small white-hatched gore with a yellow-black crash cushion, '
            'and a grey exit road with dashed lane lines that curves to the RIGHT, then a grass slope. Two sign boards above the overpass, the '
            'left one much wider. ', _GREEN_B),
    'sp1': ('A wide urban expressway seen from slightly above. Four grey lanes go straight ahead, separated by white dashed lines; on the far '
            'left a concrete barrier, the opposite carriageway and a long sound wall. On the right a long white-hatched gore with a '
            'yellow-black crash cushion at its tip and a row of small orange-and-white posts, then one grey lane, then the single green lane on '
            'the far right that curves to the RIGHT along a guard rail and trees, under a huge curved sound wall on the upper right. Two sign '
            'boards side by side over the gore and the exit lanes. ', _GREEN_B),
    # v328 (운전자 '이어서'): 다음 묶음 — 네이버 −299 m 화면을 따라 칠한 밑그림
    'ds1': ('A wide city intersection seen from slightly above. On the right, two green lanes run STRAIGHT ahead side by side, separated by a '
            'dark band with a white dashed line, between a solid white line on the left and a yellow line on the right, past a grey sidewalk '
            'with small grass strips and a dark building. Left of them, behind a small yellow-hatched island, grey lanes with white arrows bend '
            'to the LEFT into a wide grey junction with dashed turn guide lines and yellow centre lines; a long low kerb on the far left. Pale '
            'office buildings in the background. One wide sign board on a single pole above the middle. ', _BLUE_B),
    'gd1': ('An expressway exit seen from slightly above. On the left a tall grey stone retaining wall. The single green lane on the left curves '
            'gently to the LEFT along the wall, between white edge lines. Right of it two grey lanes go straight ahead past yellow-black '
            'delineator posts under a gantry, then a concrete barrier and a wooded green hill on the right. One wide sign board on a gantry '
            'above the lanes. ', _GREEN_B),
    'ss1': ('An urban expressway seen from slightly above. Three grey lanes with white dashed lines go straight and bend gently to the LEFT, '
            'with a yellow centre line and a grass verge on the left, and a long elevated concrete highway in the background on the left. On '
            'the right, past a white-hatched gore, the single green lane curves sharply to the RIGHT around a low kerb and guard rail. Two sign '
            'boards side by side above the road. ', _GREEN_B),
    'ss2': ('A two-lane expressway ramp seen from slightly above, lined with green trees. The green lane on the left curves to the LEFT along a '
            'guard rail; the grey lane on the right goes straight up and bends gently right, separated by a white dashed line, with a few '
            'orange-and-white posts and a small yellow-black crash cushion at the split. City buildings behind the trees. One sign board on a '
            'tall pole above the split. ', _GREEN_B),
    'sj1': ('A wide city intersection seen from slightly above. Two green lanes left of the middle run STRAIGHT ahead with a gentle S-bend, '
            'separated by a dark band with a white dashed line, under the sign board. Left of them a grey U-turn lane and a large concrete '
            'overpass pillar on the far left; right of them a yellow-hatched triangular island, then three grey lanes going straight and '
            'right. A wide black-and-white checkered crosswalk across the road. One wide sign board above the green lanes. ', _BLUE_B),
    'ys2': ('A wide suburban road seen from slightly above, open grass and low wooded hills around. On the left one grey lane goes straight '
            'ahead with a wide white-hatched safety strip on its left, a blue line and the opposite carriageway beyond. On the right, past a '
            'long white-hatched gore, the single green lane curves to the RIGHT, followed on its right by a double yellow line, a grey kerb '
            'and a reddish-brown bike path, then grass. Two sign boards side by side above the split. ', _BLUE_B),
    # v330 (운전자 '다음 10곳'): 한 번씩 지난 곳
    'sb1': ('An urban expressway along a river seen from slightly above. Two grey lanes go straight ahead with a white dashed line between them; '
            'on the left, beyond a concrete barrier, a separate grey road with dashed lanes curves away to the left under a long low concrete '
            'overpass. On the right, past a narrow white-hatched gore, the single green lane runs up and curves gently to the RIGHT between '
            'low concrete barriers, with flat grass fields and low distant hills on the right. Two sign boards side by side above the road. ', _GREEN_B),
    'md1': ('A wide urban expressway seen from slightly above, tall white apartment towers on the left. Three grey lanes with white dashed lines '
            'go straight ahead; on the far left a guard rail and the opposite carriageway. Right of them the single narrow green lane runs up '
            'beside a solid white line and bends slightly left in the distance; right of it, past a low concrete kerb, a grey ramp lane curves '
            'away to the RIGHT around a concrete retaining wall. A row of small sign boards far ahead over the road and one larger board on '
            'the right. ', _GREEN_B),
    'jm1': ('A divided expressway through wooded hills seen from slightly above. On the far left, beyond a metal guard rail on a concrete '
            'median, the opposite carriageway with several lanes curves away to the left. On our side a solid yellow line on the left, then one '
            'grey lane going straight ahead, a white dashed line, then the single green lane in the middle that runs up and bends gently to the '
            'RIGHT in the distance; right of it a long white-hatched gore, then one grey lane going straight ahead and a curving white edge line. '
            'A grey multi-storey building at the far right edge and forested hills behind. Two sign boards side by side above the road. ', _GREEN_B),
    'ci1': ('A two-lane motorway ramp seen from slightly above, leafy trees on both sides. On the left a tall concrete barrier, beyond it a '
            'separate road with a toll-gate canopy on pillars in the distance. Our ramp: one grey lane on the left going straight ahead, a white '
            'dashed line, then on the right the single green lane going straight ahead and curving gently to the left in the distance, with a short '
            'white-hatched gore at its far end, a solid white edge line on its right, a narrow grey shoulder with a row of small orange delineator '
            'posts and a low concrete barrier. An orange L-shaped sign pole in the distance. One sign board on the upper right. ', _GREEN_B),
    'bd1': ('A wide suburban highway junction seen from slightly above, flat grass fields, a row of distant apartment blocks on the far left '
            'horizon and low hills. On the far left a double yellow centre line and the opposite carriageway with a guard rail. Our side: three '
            'grey lanes going straight ahead under a white stop line, the leftmost with a U-turn arrow; then, past a short white-hatched gore, '
            'TWO green lanes side by side, separated by a white dashed line, that sweep in a wide curve to the RIGHT along a metal guard rail, '
            'with a grass field inside the curve. Two sign boards side by side above the straight lanes. ', _GREEN_B),
    'wc3': ('An urban expressway bridge ramp INSIDE a long enclosed noise-barrier tunnel, seen from slightly above: tall transparent noise-barrier '
            'walls with grey steel posts on both sides and an arched roof of grey steel frames and panels overhead, the whole scene enclosed '
            '(the light grey areas of the reference are these walls and roof, not sky). On the far left a solid yellow line, then the single '
            'green lane that runs up and curves to the LEFT along the left wall; right of it, past a short white-hatched gore, two grey lanes with '
            'a white dashed line between them go straight ahead, and a solid white edge line on the right. One wide sign board hangs from the '
            'tunnel roof above the road. ', _GREEN_B),
    # v331 (운전자 '다음 10곳')
    'ssj1': ('A wide elevated urban expressway junction seen from slightly above, curving gently to the RIGHT. On the far left, beyond a tall '
            'beige concrete barrier, another elevated road. Our road: on the left THREE green lanes side by side, separated by white dashed '
            'lines on narrow dark asphalt strips, running up and curving to the right; then a solid white line, a wide white-hatched gore with a '
            'row of yellow-and-black chevron markers at its far end, and on the right three grey lanes with white dashed lines curving to the '
            'right, a beige concrete barrier and a little grass on the far right. Two wide sign boards side by side on a gantry high above. ', _GREEN_B),
    'dso1': ('A motorway junction in green countryside seen from slightly above, wooded hills on the horizon and a low concrete overpass '
            'far away on the left. On the far left, beyond a concrete median barrier, the opposite carriageway. Our side: two grey lanes with a '
            'white dashed line going straight ahead; then a white dotted lane line, and on the right the single green exit lane that runs up and '
            'curves away to the RIGHT along a metal guard rail, with a second grey ramp lane right of it and grass fields beyond. Two sign boards '
            'side by side on a gantry above the straight lanes. ', _GREEN_B),
    'ss31': ('A wide city arterial road at an interchange seen from slightly above, a long low concrete overpass crossing the road ahead and '
            'trees and a few distant tall grey towers on the horizon. On the far left, beyond a double yellow centre line with small orange '
            'delineator posts and a narrow tree-planted median, the oncoming lanes. Our side: three grey lanes with white dashed lines going '
            'straight ahead under the overpass, each with a white straight arrow; then a solid white line, a short white-hatched gore with a '
            'small blue round sign post and a yellow-and-black chevron marker, and on the right the single green ramp lane with a white '
            'straight-then-right arrow that runs up and curves away to the RIGHT along a kerb, a grey road with a yellow edge line curving '
            'beside it and trees on the far right. Two sign boards side by side on a single pole above the right side of the road. ', _GREEN_B),
    'bdg1': ('A wide city road junction seen from slightly above, grassy embankments and wooded hills around and a low grey concrete '
            'overpass far ahead. On the far left, beyond a metal guard rail, a separate grey road with dashed lanes curves away to the LEFT. '
            'Our side: a solid yellow line, then two grey lanes with a white dashed line going straight ahead, each with a white straight '
            'arrow; then a solid white line and on the right the single green lane with a white straight-then-right arrow that runs up and '
            'curves away to the RIGHT; right of it a yellow edge line, a grey kerb, a wide reddish-brown brick sidewalk and a grass slope. A '
            'wide black-and-white zebra crosswalk across the whole road at the bottom. Two sign boards side by side on a gantry above. ', _BLUE_B),
    'ys31': ('An elevated expressway ramp seen from slightly above, wooded hills and a grey multi-storey building on the far left horizon. '
            'On the far left, beyond a concrete barrier with a white railing, a separate elevated road curves away to the LEFT. Our side: a '
            'solid yellow line, then two grey lanes with a white dashed line going straight ahead, each with a white straight arrow; then a '
            'white dashed lane line, a narrow white chevron-hatched gore far ahead, and on the right the single green lane with a white '
            'straight-then-right arrow that runs up and curves gently to the RIGHT; right of it a solid white edge line, a narrow grey '
            'shoulder, a white metal railing along the edge and a grass slope beyond. Two sign boards side by side on a gantry above. ', _GREEN_B),
    # v332 (운전자 '다음 10곳')
    'nas1': ('A motorway junction seen from slightly above, low wooded hills on the horizon, a long elevated road crossing far ahead and a '
            'green noise-barrier wall on the far left. On the far left, beyond a concrete barrier, another road with dashed lanes. Our side: a '
            'solid white edge line, two grey lanes with a white dashed line going straight ahead, each with a white straight arrow; then a '
            'white dotted lane line and a short white-hatched gore, and on the right the single green exit lane with a white straight arrow '
            'that runs up and curves away to the RIGHT; right of it a solid white edge line, a grey shoulder and a concrete barrier with a '
            'tall transparent noise-barrier wall. Two wide sign boards side by side on a gantry above. ', _GREEN_B),
    'yij1': ('A wide motorway seen from slightly above, running straight ahead into a valley between forested hills. On the far left, beyond '
            'a concrete median barrier with a low noise-barrier wall, the opposite carriageway. Our side: THREE grey lanes with white dashed '
            'lines going straight ahead, each with a white straight arrow; then a white dotted lane line and a narrow white-hatched gore, and '
            'on the far right the single green exit lane with a white straight arrow that runs up and curves away to the RIGHT along a tall '
            'concrete wall with grey noise-barrier panels on top. One sign board on the upper right above the green lane. ', _GREEN_B),
    'yjb1': ('A motorway junction ramp in forested hills seen from slightly above, a small grey building far on the right. Our ramp: on the '
            'left one grey lane with a white straight arrow that runs up and curves away to the LEFT, with a metal guard rail and grass on '
            'its left; then a white dashed line, and in the middle the single green lane with a white straight arrow that runs up and bends '
            'slightly to the RIGHT in the distance; right of it, past a white dotted line and a white-hatched gore with an orange crash '
            'cushion and a yellow-and-black striped barrier, one grey lane curves away to the RIGHT with a concrete kerb and grass. Two sign '
            'boards side by side on a gantry above. ', _GREEN_B),
    'hes1': ('A city road running UNDER a large elevated expressway, seen from slightly above: the dark concrete deck of the elevated road '
            'overhead on the right half, resting on round grey concrete pillars with yellow-and-black striped bases, each standing in a '
            'white-hatched island; tall white apartment blocks and city buildings on the left. On the far left, beyond a row of yellow-and-'
            'black posts on a low median, a separate road with white dashed lanes. Our side: a solid yellow line, then TWO green lanes side '
            'by side, separated by a white dashed line, running straight ahead, each with a white arrow that bends to the left; then a white '
            'dashed line and one grey lane with a white straight arrow under the elevated road, with a yellow line curving away to the right. '
            'A small sign board and a tall sign board on poles beside the pillars. ', _GREEN_B),
    'cri1': ('A motorway ramp seen from slightly above. On the far left a tall concrete retaining wall with grass and a metal railing on top. '
            'Our side: a solid white edge line, then one grey lane with a white straight arrow going straight ahead and bending gently left in '
            'the distance; then a solid white line, a white-hatched gore, and on the right the single green lane with a white straight arrow '
            'that runs up and curves away to the RIGHT; right of it a solid white edge line, a grey shoulder, a concrete kerb with a metal '
            'guard rail and a grass slope beyond. Two sign boards side by side on a gantry above. ', _GREEN_B),
    'bdm1': ('A motorway junction seen from slightly above, where the road splits in two curving branches, low apartment blocks far on the '
            'right and dark hills on the horizon. On the LEFT the single green lane with a white straight arrow runs up and curves away to '
            'the LEFT, with a grey lane edge, a metal guard rail and a grass slope on its left; in the middle a white dashed line on a dark '
            'strip, a white-hatched gore; on the RIGHT one wide grey lane with a white straight arrow that curves away to the RIGHT, with a '
            'metal guard rail and a grass slope on its right. Two sign boards side by side on a gantry above. ', _GREEN_B),
    'gyn1': ('An urban expressway ramp near a river bridge seen from slightly above, a large brown concrete spiral ramp at the upper left, '
            'leafy trees and a low guard rail on the left, and a tall grey noise-barrier wall on the right. The road splits in two: on the '
            'LEFT the single green lane with a white arrow that bends left runs up and curves away to the LEFT; in the middle a white dashed '
            'line and a short white-hatched gore with a yellow-and-black crash cushion and a small brown sign; on the RIGHT one grey lane '
            'with a white arrow that bends right curves away to the RIGHT. Two sign boards side by side on a single pole above the split. ', _GREEN_B),
    'gyb1': ('An elevated urban expressway ramp beside a wide river seen from slightly above, trees along the river bank and distant tall '
            'buildings across the water, a tall street lamp on the right. On the LEFT one grey lane with a white arrow that bends left curves '
            'away to the LEFT along a concrete barrier with a row of small yellow-and-black chevron markers; in the middle a solid white line, '
            'a narrow white-hatched gore with a small blue round sign and a yellow-and-black marker; on the RIGHT the single green lane with a '
            'white straight arrow that runs STRAIGHT up along a solid white edge line and a concrete barrier. Two sign boards side by side '
            'on a single pole above the split. ', _GREEN_B),
    # v333
    'cdb1': ('A riverside urban expressway junction seen from slightly above, tall white apartment blocks and a grey noise-barrier wall on '
             'the far left, a grey textured concrete wall and a ramp curving off on the far right. On the LEFT, beyond a grass strip and a '
             'metal guard rail, a separate grey road with white dashed lines curves away to the left. Then TWO green lanes side by side, '
             'separated by a white dashed line on a narrow dark strip, each with a white straight arrow, run up and curve away to the LEFT '
             'onto a rising ramp; right of them a white-hatched gore; on the RIGHT three grey lanes with white straight arrows, separated '
             'by white dashed lines, run straight ahead. Two sign boards side by side on a gantry above. ', _GREEN_B),
    'sjr1': ('A wide city road leading up to an elevated road, seen from slightly above, rows of leafy green trees and low city buildings '
             'in the distance, a white metal fence, trees and apartment blocks on the right. On the far LEFT a grey road with a solid '
             'yellow centre line and a metal guard rail curves away to the left; then one grey lane with a white arrow that bends left. '
             'In the middle the single green lane with a white straight arrow runs STRAIGHT up onto the elevated road ahead, between a '
             'white-hatched gore with a small yellow-and-black crash cushion on its left and a narrow white-hatched strip on its right; '
             'on the RIGHT three grey lanes with white straight arrows, separated by white dashed lines, with a yellow dashed line near '
             'the right edge. Two sign boards side by side on a gantry above. ', _BLUE_B),
    'heo1': ('A wide multi-lane urban expressway seen from slightly above, crossing under a long grey elevated road on round concrete '
             'pillars in the distance, a tall concrete retaining wall on the left with another road beyond it, green grass on the right. '
             'On the left five grey lanes with white straight arrows, separated by white dashed lines, run straight ahead; then a solid '
             'double white line and a narrow white-hatched gore; on the far RIGHT the single green lane with a white straight arrow runs '
             'up and curves away to the RIGHT onto a ramp, beside a separate grey road with white dashed lines on the right. One wide '
             'sign board on a gantry above. ', _GREEN_B),
    # v334
    'hyh1': ('A wide suburban crossroads approach seen from slightly above, a long grey concrete overpass with a green hedge and a metal '
             'railing crossing in the distance on the left, a grey concrete pedestrian stairway and tall white apartment blocks on the '
             'right, green grass beyond. On the far LEFT a yellow-hatched painted area with a short metal guard rail; then TWO green lanes '
             'side by side, separated by a white dashed line on a narrow dark strip, each with a white straight arrow, run STRAIGHT up '
             'ahead; on the RIGHT one grey lane with a white straight-and-right arrow, beyond it a white zebra crossing and a raised grey '
             'kerb island with yellow edge lines, and a road curving away to the right. One wide sign board on a gantry above. ', _BLUE_B),
    'smk1': ('A curving urban expressway seen from slightly above, a wide grey concrete elevated road with green plants on top crossing high '
             'in the distance on the left, a steep green grassy slope with a green wire fence on the right. On the far LEFT a separate grey '
             'road curves away to the left behind a metal guard rail and a solid yellow line, with a row of yellow-and-black crash cushion '
             'blocks at its gore. Then TWO green lanes side by side, separated by a white dashed line on a narrow dark strip, each with a '
             'white straight arrow, run up and curve away to the LEFT; right of them a white-hatched gore; on the RIGHT two grey lanes with '
             'white straight arrows, separated by a white dashed line, curve gently to the right, with a solid yellow edge line and a '
             'reddish-brown paved sidewalk beyond it. Two sign boards side by side on a gantry above, the right one taller. ', _BLUE_B),
    # v335
    'sdi1': ('A wide city expressway approach under a big interchange, seen from slightly above: two long grey concrete elevated roads on '
             'round grey pillars cross high above in the distance, green trees on both sides, tall street lights. On the far LEFT a wide '
             'grey road with white dashed lines and a DOUBLE solid yellow centre line; then two grey lanes with white straight arrows go '
             'STRAIGHT ahead; then ONE green lane with a white straight arrow runs straight up ahead and bends slightly to the right at the '
             'far end; right of it a solid white line, a white-hatched gore with one small yellow-and-black crash cushion, and on the RIGHT '
             'one grey ramp lane with a white straight-and-right arrow that curves away to the right with a grey kerb and a pale paved '
             'sidewalk and a metal railing beyond. Up above: a blank BLUE board with a small blank green name plate on top of it at the '
             'upper left, a blank green board next to it on the same gantry, and a second blank green board lower down on its own grey pole '
             'on the right. ', _GREEN_B),
    'bru1': ('A wide expressway curving gently to the left, seen from slightly above: a long low grey concrete bridge crosses in the '
             'distance, a green wooded hill on the far left, a pale concrete side barrier with a metal guard rail on the left, a tall pale '
             'green noise wall and a grassy slope with a metal guard rail on the right. FIVE grey lanes with white straight arrows, separated '
             'by white dashed lines, with a thin yellow edge line on the left, go ahead and curve slightly left; on the RIGHT a white-hatched '
             'gore and then ONE green exit lane with a white right-turn arrow that peels off and curves away to the right. One wide gantry '
             'sign above the road made of two blank boards side by side. ', _GREEN_B),
    'brc1': ('A wide expressway seen from slightly above: a long reddish-brown concrete elevated road on one big grey square pillar '
             'crosses high above in the distance, a dark wooded hill on the left, a lower parallel road behind a pale concrete barrier on '
             'the far left, green grass fields on the right. FOUR grey lanes with white straight arrows (the left ones slant slightly to '
             'the left), separated by white dashed lines, with a thin yellow edge line on the left, go straight ahead; then a solid white '
             'double line; on the RIGHT TWO green lanes side by side, separated by a narrow dark strip with a white dashed line, each with '
             'a white straight arrow, curve away to the right beside a metal guard rail. One wide gantry sign above the road: two blank '
             'boards side by side, each with a thin blank header strip on top. ', _GREEN_B),
    'sdh1': ('A wide city expressway approach under a big interchange, seen from slightly above: two long grey concrete elevated roads on '
             'round grey pillars cross high above in the distance, green trees on both sides, tall street lights. On the far LEFT a wide '
             'grey road with white dashed lines and a DOUBLE solid yellow centre line; then three grey lanes with white straight arrows go '
             'STRAIGHT ahead; right of them a solid white line, a white-hatched gore with one small yellow-and-black crash cushion, and on '
             'the RIGHT ONE green ramp lane with a white straight-and-right arrow that curves away to the right, with a grey kerb, a pale '
             'paved sidewalk and a metal railing beyond. Up above: a blank BLUE board with a small blank green name plate on top of it at '
             'the upper left, a blank green board next to it on the same gantry, and a second blank green board lower down on its own grey '
             'pole on the right. ', _GREEN_B),
    'gks1': ('A wide expressway seen from slightly above: on the far LEFT a separate parallel road behind a metal guard rail and a long '
             'grey concrete wall with a tall grey building and a dark tunnel-like opening, green grass slopes, a reddish paved strip. FIVE '
             'grey lanes with white dashed lines and a solid yellow edge line on the left: three with white straight arrows go straight '
             'ahead, the fourth has a white straight-and-right arrow; then a long white-hatched gore; on the RIGHT ONE green ramp lane with '
             'a white straight arrow that curves away to the right with a solid yellow edge line, a grey kerb and green grass beyond. One '
             'wide gantry sign above the road: two blank blue boards side by side, each with a thin blank green header strip on top. ', _BLUE_B),
    # v336
    'gyd1': ('A wide riverside city expressway seen from slightly above: a long low grey concrete elevated road crosses in the distance, '
             'a parallel road behind a metal guard rail on the far left, green grass on the right, a tall grey building far right. FOUR '
             'grey lanes with white straight arrows (the left ones slant to the left), white dashed lines and a solid yellow line on the '
             'left, go straight ahead; then a white-hatched gore; on the RIGHT an exit ramp that curves away to the right and splits in '
             'two: its LEFT lane is ONE green lane with a white straight arrow, its right lane is grey with a white straight arrow, a grey '
             'kerb and grass beyond. One sign board on the right above: a wide blank board with a smaller blank name plate on top of its '
             'right end. ', _GREEN_B),
    'gbk1': ('A wide city expressway on a bridge approach, seen from slightly above: wooded hills in the distance, '
             'a wide grey road on the far left behind a concrete barrier with white-hatched gores. TWO grey lanes with white straight '
             'arrows and a solid yellow edge line on the left go straight; then a narrow raised concrete median with a white-and-red '
             'hatched gore, a small yellow-and-black crash cushion and a small round blue sign on a post; then ONE grey lane with a white '
             'left-turn-ahead arrow; on the RIGHT ONE green lane with a white straight-and-right arrow that runs up the right side beside '
             'a metal railing and a red brick sidewalk. A blank sign board on a tall grey pole above the middle, and two small blank boards '
             'further right. ', _GREEN_B),
    'gle1': ('An elevated city expressway curving gently to the LEFT between tall grey apartment towers, seen from slightly above: a '
             'grey concrete barrier on the left with yellow-and-black striped panels, a tall pale concrete wall on the right. THREE grey '
             'lanes with white straight arrows and white dashed lines follow the left curve, a white solid double line between the second '
             'and third; then a white-hatched gore; on the RIGHT ONE green exit lane with a white straight arrow that peels off to the '
             'right and curves away. One wide blank sign board above the road with a small blank plate on top of its right end. ', _GREEN_B),
    'ghi1': ('A wide expressway seen from slightly above, green hills and grey apartment blocks in the distance, a pale concrete overpass '
             'on the right, green grass fields. On the far LEFT a separate road curves away to the left behind a pale concrete barrier; '
             'then ONE grey lane with a white straight arrow and ONE grey lane with a white straight arrow go straight ahead; on the '
             'RIGHT ONE green lane with a white straight arrow runs straight up into the distance beside a white dashed line and a grey '
             'shoulder with a metal guard rail. One gantry above the road with three blank boards side by side and a small blank plate '
             'on top of the right one. ', _GREEN_B),
    'pgi1': ('A wide expressway seen from slightly above: a tall grey noise wall and a parallel road behind a concrete barrier on the far '
             'left, a pedestrian overpass crossing in the distance, green grass on the right. FOUR grey lanes with white straight '
             'arrows go straight ahead, separated by white dashed lines, the line between the first and second lane is BLUE dashed (bus '
             'lane); then a white-hatched gore; on the RIGHT an exit ramp that curves away to the right with two lanes: its LEFT lane is '
             'ONE green lane with a white straight arrow, its right lane is grey with a white straight arrow, and a metal guard rail on '
             'the grass. One wide blank sign board above the right side of the road. ', _GREEN_B),
    # v337
    'asb1': ('A wide motorway seen from slightly above, dark green wooded hills behind. On the far LEFT the opposite carriageway with '
             'white dashed lines behind a low grey concrete barrier, a solid yellow centre line along it. THREE grey lanes curve gently to '
             'the left with white dashed lines: the left two with white straight-and-slightly-left arrows, the third with a white straight '
             'arrow; then a white-hatched gore with a yellow-and-black crash cushion and a few small orange delineator posts; on the RIGHT '
             'ONE green ramp lane with a white straight-and-right arrow that sweeps away to the right, a wide white-hatched area and a '
             'guard rail beyond it. One wide gantry across the road: a long blank board over the three lanes and a smaller blank board '
             'over the ramp, with a small blank name plate on top of the right board. ', _GREEN_B),
    'ktx1': ('A very wide motorway on flat land seen from slightly above, green grass fields, a long grey concrete overpass and low '
             'wooded hills far away. On the far LEFT a separate road curves away to the left behind a grey concrete barrier, with more '
             'lanes beyond it. FIVE grey lanes with white straight arrows (the left ones slant slightly left) and white dashed lines go '
             'straight ahead; then a narrow white-hatched gore with grass in the far point; on the RIGHT TWO green lanes side by side, '
             'separated by a white dashed line, each with a white straight arrow, sweeping away to the right, a grey kerb, a metal '
             'guard rail and green grass beyond. One sign gantry above: two blank boards side by side over the middle of the road, the '
             'right one with a long blank name plate on top. ', _GREEN_B),
    'cjb1': ('A motorway among green wooded hills seen from slightly above. On the far LEFT the opposite carriageway and a white-hatched '
             'merge area behind a wide pale grey concrete median. TWO grey lanes with white dashed lines go straight ahead: the left one '
             'beside a white-hatched gore with a white diagonal merge arrow, the right one with a white straight arrow; then a white '
             'dashed double edge line; on the RIGHT TWO green lanes side by side, separated by a thin dark strip with a white dashed '
             'line, the left with a white straight arrow, the right with a white straight-and-right arrow, curving away to the right, a '
             'grey kerb, a metal guard rail and trees beyond. One sign gantry above the middle: two blank boards side by side, each with '
             'a blank name plate on top. ', _GREEN_B),
    'wga1': ('A wide motorway seen from slightly above, a long grey concrete overpass with a metal railing crosses the whole view behind '
             'the signs, green trees, street lights on tall poles. On the far LEFT the opposite carriageway behind a pale grey concrete '
             'median with a solid yellow line. FOUR grey lanes with white dashed lines: the left three with white straight-and-slightly-left '
             'or straight arrows go straight; then a narrow white-hatched gore with a yellow-and-black crash cushion and a row of small '
             'orange delineator posts; on the RIGHT a two-lane ramp that curves away to the right: its LEFT lane grey with a white straight '
             'arrow, its RIGHT lane ONE green lane with a white straight arrow, a metal guard rail and trees beyond. Four blank green boards '
             'hang on the overpass: two over the left lanes and two over the ramp, the two ramp boards each with a small blank name plate '
             'on top. ', _GREEN_B),
    'cjs1': ('A wide motorway among green wooded hills seen from slightly above. On the far LEFT the opposite carriageway behind a pale '
             'grey concrete median. FOUR grey lanes go straight ahead with white straight arrows (the left two slant slightly left), white '
             'dashed lines, and a BLUE dashed line between the first and second lane (bus lane); then a white-hatched gore; on the RIGHT '
             'TWO green lanes side by side, separated by a thin dark strip with a white dashed line, each with a white straight arrow, '
             'sweeping away to the right, a grey kerb and grass beyond. One sign gantry above: a wide blank board over the straight lanes '
             'and a smaller blank board over the ramp with a blank name plate on top. ', _GREEN_B),
    'nmi1': ('A motorway between green grassy and wooded hills seen from slightly above. On the far LEFT the opposite carriageway '
             'behind a metal noise barrier and a grey concrete median. THREE grey lanes go straight ahead, curving slightly left, with '
             'white straight arrows (the leftmost slants slightly left), white dashed lines and a BLUE dashed line between the first and '
             'second lane (bus lane); then a narrow white-hatched gore with a dashed white edge; on the RIGHT TWO green lanes side by side, '
             'separated by a thin dark strip with a white dashed line, each with a white straight arrow, sweeping away to the right, a '
             'grey kerb, a white fence and grass beyond. One sign gantry above: a wide blank board over the straight lanes and a smaller '
             'blank board over the ramp with a blank name plate on top. ', _GREEN_B),
    # v338
    'brs1': ('A two-lane elevated ramp seen from slightly above, splitting in two. On the LEFT a GREEN lane with a white straight arrow '
             'goes straight ahead between a white edge line and a metal guard rail, with green grass below and a wooded hill with a road '
             'crossing in the distance. On the RIGHT a grey lane with a white arrow slanting right, white dashed line between, curves '
             'away to the right with a white-hatched gore at the split, a metal guard rail and grass beyond, low city buildings on the '
             'horizon. One sign gantry above the split with two blank boards side by side. ', _GREEN_B),
    'ssb1': ('A wide city expressway interchange seen from slightly above, grass beyond and white apartment blocks on the left horizon. '
             'On the far LEFT a ramp merges in with a white-hatched gore, and a solid double YELLOW centre line runs diagonally across the '
             'left. THREE grey lanes go straight ahead with white straight arrows (the left two slant slightly left) and white dashed lines; '
             'then two solid white lines; on the RIGHT ONE green lane with a white right-turn arrow curves away to the right, with a grey '
             'kerb, and beyond it a grey concrete curved ramp deck with a white edge line on the far right. One large blank sign board '
             'above the right half of the road. ', _GREEN_B),
    'jyr1': ('A wide elevated riverside motorway seen from slightly above. On the far LEFT a parallel motorway behind a concrete '
             'barrier, a long low grey concrete elevated road crossing in the distance, trees and low city buildings on the horizon. FOUR '
             'grey lanes with white straight arrows (the left two slant slightly left) and white dashed lines go straight ahead; then a '
             'white-hatched gore with a small yellow-black chevron marker; on the RIGHT ONE green lane with a white straight arrow curves '
             'away to the right onto a ramp that rises over a curved concrete flyover with pillars, a grey concrete barrier, a tall street '
             'lamp on the right. One sign gantry above the straight lanes: two blank boards side by side, each with a blank name plate on '
             'top. ', _GREEN_B),
    # v339
    'osn1': ('A wide motorway between dark green wooded hills seen from slightly above. On the far LEFT the opposite carriageway '
             'behind a grey concrete median. THREE lanes go straight ahead: the leftmost grey with a white arrow slanting left, then a '
             'BLUE dashed line (bus lane), then TWO green lanes side by side, separated by a thin dark strip with a white dashed line, '
             'each with a white straight arrow; then a white-hatched gore with double white lines; on the RIGHT TWO grey lanes with white '
             'arrows slanting right sweep away to the right, a tall grey metal noise barrier wall along the right side. One sign gantry '
             'above: a wide blank board over the straight lanes and a smaller blank board over the right lanes with a blank name plate '
             'on top. ', _GREEN_B),
    'hjk1': ('A wide city road seen from slightly above, trees on both sides and a grey concrete overpass crossing in the distance. On the '
             'far LEFT the opposite carriageway behind a grey concrete median with a double-arm street lamp, and a solid YELLOW line along '
             'the left edge. THREE grey lanes go straight ahead with white straight arrows (the left two slant slightly left) and white '
             'dashed lines; then a long white-hatched gore with a small round blue sign at its tip and a strip of bushes; on the RIGHT a '
             'ramp of two lanes winds away up to the right: its left lane grey with a white arrow, its RIGHT lane ONE green lane with a '
             'white straight arrow. Beyond the ramp on the far right a small traffic island with bushes and a round blue sign, and a side '
             'road. One large blank sign board above the ramp on the right, held by a grey post at the right edge. ', _BLUE_B),
    'nbs1': ('A city road passing under a wide grey concrete elevated expressway, seen from slightly above, with city buildings behind. '
             'Thick grey concrete pillars stand on the road, each with yellow-and-black diagonal hazard stripes around its base. THREE '
             'lanes: on the LEFT ONE green lane with a white arrow that bends to the left and climbs a ramp up toward the elevated road, '
             'with a yellow-hatched zone and a metal guard rail along its left side; in the MIDDLE one grey lane with a white straight '
             'arrow going straight ahead between the pillars; on the RIGHT one grey lane with a white right-turn arrow curving away to '
             'the right, a solid yellow line along its right edge and a grey pavement beyond. White-hatched gores in front of the '
             'pillars; at the tip of the middle gore one yellow-and-black striped plastic crash barrel (no plants, no flowers). Two '
             'blank sign boards side by side hang under the elevated road above the lanes. ', _GREEN_B),
    'ssi1': ('A two-lane curving elevated ramp seen from slightly above, splitting in two. On the LEFT ONE green lane with a white '
             'straight arrow curves away to the left, with a white edge line and a metal guard rail on its left and grass below; a '
             'white-hatched gore at the split; on the RIGHT one grey lane with a white arrow curves away to the right along a green '
             'grassy slope with a grey kerb. Grey concrete elevated ramps on pillars cross in the distance on both sides. One large blank '
             'sign board above the split. ', _GREEN_B),
    'ssw1': ('A two-lane ramp passing under a long grey concrete elevated road with a railing that crosses the whole scene, a thick '
             'concrete pillar on the far right, seen from slightly above. On the LEFT ONE green lane with a white straight arrow curves '
             'away to the left beside a grey concrete barrier; a long white-hatched gore in the middle; on the RIGHT one grey lane with '
             'a white straight arrow curves away to the right beside green grass. Over the gore one wide low double-ended direction sign: '
             'two blank panels side by side with a white pointed arrow-shaped end on each side. ', _GREEN_B),
    # v340
    'mda1': ('A wide city expressway seen from slightly above, tall white apartment towers on the right and two office buildings on '
             'the left behind the signs. On the far LEFT the opposite carriageway with white dashed lines, separated by a painted median '
             'of yellow chevron hatching between two solid YELLOW lines. FOUR grey lanes go straight ahead with white dashed lines and '
             'white straight arrows (the outer ones slanting slightly). On the RIGHT ONE green lane with a white arrow that bends to the '
             'right runs along the right edge and leaves to the right; beside it a grey paved verge with a low metal guard rail, a hedge '
             'and grass, and a side road with a short zebra marking joining from the right around a rounded grey paved corner with a '
             'white kerb line. One sign gantry above all lanes carrying FOUR blank boards side by side in one row. ', _GREEN_B),
    'swb1': ('A wide motorway junction in open green countryside seen from slightly above, low hills on the horizon. On the far LEFT '
             'the opposite carriageway behind a long grey concrete barrier wall, and a grey concrete overpass bridge crossing in the '
             'distance on the left. In the MIDDLE FOUR green lanes side by side go straight ahead, curving very slightly, each with a '
             'white straight arrow, separated from each other by thin dark asphalt strips with white dashed lines. Then a long '
             'white-hatched gore with a grey concrete barrier nose at its tip and green grass behind it; on the RIGHT TWO grey lanes '
             'with white straight arrows sweep away to the right, with a white dashed line between them and a grey kerb and grass '
             'beyond. Two blank sign boards side by side above the road, the right one with a small blank name plate on top. ', _GREEN_B),
    'drw1': ('A wide suburban road seen from slightly above, a dark green wooded hill on the left and a green grassy slope on the right. '
             'On the far LEFT the opposite carriageway behind a metal guard rail and a grey concrete wall, with a solid YELLOW line. '
             'THREE grey lanes on the left go straight ahead with white dashed lines and white arrows (the left two slanting slightly '
             'left); then a narrow grey concrete median strip between two YELLOW lines that starts in the middle distance, with a '
             'white-hatched gore in front of it; then TWO grey lanes going straight ahead with white dashed lines and white straight '
             'arrows; and on the far RIGHT ONE green lane with a white right-turn arrow running along the right edge, a solid YELLOW '
             'line along its right side, and a grey footpath with a white kerb beyond it. One large blank sign board above the '
             'middle of the road. ', _BLUE_B),
    'jys1': ('A two-lane ramp splitting in two in green grassy countryside, seen from slightly above. On the LEFT one grey lane with '
             'a white arrow curves away to the left toward a low grey concrete overpass bridge in the distance on the left, with a white '
             'edge line and a metal guard rail along the grass on its left side. On the RIGHT ONE green lane with a white straight '
             'arrow goes straight ahead and slightly up, with a white edge line, a narrow grey shoulder and a metal guard rail on its '
             'right side and grass beyond. A white dashed line between the two lanes and a small white-hatched gore where they part. '
             'Two blank sign boards side by side above the split. ', _GREEN_B),
    # v353 서울 투어 첫 회 (2026-12-16)
    'sdo1': ('An urban expressway on a river bridge approach, seen from slightly above. On the LEFT the opposite carriageway with several '
             'lanes and white dashed lines, behind a low grey concrete median barrier with a metal rail; an ORANGE solid centre line runs '
             'along the left edge of our carriageway. TWO grey lanes go straight ahead with white dashed lines and white straight arrows '
             '(the left one slanting slightly). On the RIGHT, behind a double white solid line, ONE green lane with a white arrow whose '
             'head bends right runs up and then curves away to the RIGHT around a small white-hatched gore with a yellow-black striped '
             'marker, passing under a grey concrete overpass whose deck and pier fill the top right corner; right of the green lane a '
             'second dark lane with a white edge line and a grey concrete bridge parapet with a metal railing. In the distance low dark '
             'hills, a river and white apartment blocks. One large blank sign board above the road. ', _GREEN_B),
    'sdm1': ('A city expressway seen from slightly above. Along the LEFT edge a tall grey concrete noise wall made of panels, with a '
             'solid YELLOW line at its foot; a grey concrete overpass crosses in the far distance. THREE grey lanes go straight ahead '
             'with white dashed lines and white straight arrows (the left one slanting slightly). Right of them a solid YELLOW edge '
             'line, a narrow grey concrete barrier strip in the middle distance and a white-hatched triangular gore. On the RIGHT ONE '
             'green lane with a white arrow whose head bends right leaves the road and sweeps away in a wide curve to the RIGHT edge, '
             'with white edge lines; inside the curve a second dark ramp lane with a metal guard rail, and green grassy slopes on the '
             'right. One large blank sign board on a single pole on the right. ', _GREEN_B),
    'swd1': ('A wide city expressway lined with dense green trees on both sides, seen from slightly above. A metal guard rail and a '
             'solid YELLOW line along the left edge. THREE grey lanes go straight ahead with white dotted lines and white straight '
             'arrows. Right of them ONE green lane with a white straight arrow runs straight up, squeezes slightly left past a '
             'white-hatched gore with a yellow-black striped marker and continues up the middle to the sign boards. On the far RIGHT '
             'ONE grey lane with a white arrow whose head bends right leaves to the right around a second, larger white-hatched '
             'triangular gore with a yellow-black striped marker and red-brown paving, curving away to the right edge with a white '
             'edge line; a small brown blank arrow-shaped sign on a pole stands beside it. Two blank sign boards side by side above '
             'the road on one pole. ', _GREEN_B),
    'swl1': ('An expressway ramp splitting in two, seen from slightly above. On the LEFT ONE wide green lane with a white straight '
             'arrow runs up and bends slightly to the left, with a thick white edge line on its left side; left of it a grass strip, '
             'a metal guard rail and the lanes of another carriageway lower down with white dashed lines. In the middle a long '
             'white-hatched triangular gore between the two roads, with a grey concrete barrier behind it. On the RIGHT ONE grey lane '
             'with a white straight arrow slanting left goes straight ahead, with a white solid edge line on its right, a grey '
             'shoulder and a metal guard rail; a white dashed line between the two lanes near the bottom. Dark green trees and a grey '
             'concrete overpass in the distance. Two blank sign boards side by side above the split. ', _GREEN_B),
    'snb1': ('A wide riverside expressway seen from slightly above. On the far LEFT the opposite carriageway with many lanes and '
             'white dashed lines, a river with a red-brown arched bridge in the distance, and a green grass median strip with a metal '
             'guard rail. FOUR grey lanes go straight ahead with white dashed lines and white straight arrows (the left ones '
             'slanting). Right of them a long narrow white-hatched gore. On the RIGHT TWO green lanes side by side, each with a white '
             'straight arrow, separated by a white dashed line on a narrow dark strip, climb and curve away to the RIGHT in an S '
             'shape; along their right side a tall grey noise barrier wall of panels and tall white apartment towers at the right '
             'edge. One large blank sign board above the road. ', _GREEN_B),
    'hwb1': ('A city intersection underneath an elevated expressway, seen from slightly above. Across the top left the dark grey '
             'concrete underside of the elevated deck, held up by square concrete piers with yellow-black chevron markers at their '
             'feet; city buildings and a glass office building on the right. At the bottom a white stop line across THREE grey lanes '
             'with white straight arrows (the left one slanting), separated by white solid lines. Left of them yellow-hatched '
             'no-stopping areas and yellow kerb markings around the pier. Beyond the stop line the road continues straight ahead as '
             'three lanes with white dashed lines, between yellow hatching on the left and a small white-hatched gore on the right. '
             'On the RIGHT ONE green lane with a white straight arrow slanting left starts at the bottom right, crosses the '
             'intersection and narrows up the middle to an on-ramp beside the gore; right of it a grey sidewalk corner with a yellow '
             'kerb line and a zebra crossing at the right edge. One large blank sign board above the road. ', _GREEN_B),
    'wre1': ('An elevated expressway ramp splitting in two, seen from slightly above. On the LEFT ONE green lane with a white arrow whose '
             'head bends left curves away to the LEFT and up, with a thick white edge line and a grey concrete parapet wall on its left '
             'side; beyond that wall, lower down on the far left, another carriageway with white dashed lines. In the middle a '
             'white-hatched gore where the two lanes part. On the RIGHT ONE grey lane with a white straight arrow slanting left goes '
             'ahead and bends to the right, with a white edge line and a long grey noise barrier wall of panels on its right side. A '
             'white dashed line between the two lanes near the bottom. Dark green hills and a river on the left, grass and white '
             'apartment blocks on the right. Two blank sign boards side by side above the split. ', _GREEN_B),
    'wg11': ('A riverside expressway splitting in two, seen from slightly above. On the far LEFT the opposite carriageway with white '
             'dashed lines, a river with a grey bridge and apartment blocks in the distance, then a green grass strip with a metal '
             'guard rail. ONE green lane on the left with a white straight arrow goes straight ahead, with a thick white edge line on '
             'its left. Right of it a long narrow white-hatched gore. On the RIGHT ONE grey lane with a white arrow whose head bends '
             'right curves away to the right, with a white edge line and a tall grey noise barrier wall of panels on its right side. '
             'A white dashed line between the two lanes near the bottom. One large blank sign board above the road. ', _GREEN_B),
    'wrr1': ('An urban expressway splitting in two beside a stream, seen from slightly above. On the LEFT ONE grey lane with a white '
             'arrow whose head bends left curves away to the LEFT and downhill, with white edge lines and a grey concrete kerb; left '
             'of it a green grass bank, a blue stream and grey apartment blocks under dark hills in the distance. On the RIGHT ONE '
             'green lane with a white straight arrow goes straight ahead to the sign boards, with white edge lines; a small '
             'white-hatched gore where the two part and a white dashed line between them below it. Along the right side a tall grey '
             'noise barrier wall of panels with a traffic camera pole and tall apartment towers. Two blank sign boards side by '
             'side above the road. ', _GREEN_B),
    'jrg1': ('A city road at a river bridge approach, seen from slightly above. On the LEFT green trees and bushes, a river and a low '
             'grey bridge in the distance. ONE grey lane with a white straight arrow goes straight ahead between white solid lines. '
             'Right of it a long white-hatched gore with a yellow-black striped crash cushion at its far end and a small round blue '
             'road sign on a pole behind it. On the RIGHT ONE green lane with a white arrow whose head bends right runs up beside the '
             'gore and bears slightly right, with white edge lines; right of it a grey paved sidewalk, street lamps, trees and city '
             'buildings. Two small blank sign boards side by side on a pole in the distance above the road. ', _GREEN_B),
    'yhg1': ('A wide city road at a river bridge approach, seen from slightly above. On the LEFT the opposite carriageway with many '
             'lanes and white dashed lines behind a grey railing, and tall dark glass towers and trees in the distance; a solid '
             'YELLOW centre line. TWO grey lanes go straight ahead with white dashed lines and white straight arrows (slanting). The '
             'third lane is the green lane with a white straight arrow: it runs straight up, shifts one lane to the right in a soft S '
             'and continues straight ahead into the distance. Right of the green lane a long white-hatched gore with a yellow-black '
             'striped crash cushion at its far end and a small blue road sign on a pole. On the far RIGHT ONE grey lane with a white '
             'arrow whose head bends right curves away to the right, with white edge lines, a grey kerb and a metal railing. Two blank '
             'sign boards: a small one in the distance above the middle of the road and a larger one on the right. ', _GREEN_B),
    'mwh1': ('A wide urban expressway seen from slightly above. Along the LEFT side a long low grey concrete wall of panels with '
             'another carriageway beyond it, and trees on a low rise in the distance. FOUR grey lanes go straight ahead with white '
             'dashed lines and white straight arrows (the left ones slanting). Right of them a white-hatched gore that begins a grey '
             'concrete barrier. On the RIGHT ONE green lane with a white arrow whose head bends right leaves the road and climbs '
             'away in a curve to the right and then up the middle, with white edge lines; right of it a grey concrete parapet with a '
             'metal railing and a brick building at the right edge. One large blank sign board above the right side. ', _GREEN_B),
    'yhk1': ('A two-lane expressway ramp splitting in two in open grassy country, seen from slightly above. On the LEFT a tall green '
             'grassy embankment with a metal guard rail at its foot and a grey guard rail on top. ONE green lane on the left with a '
             'white straight arrow slanting right runs up and curves gently to the LEFT, with a thick white edge line on its left '
             'side. In the middle a white-hatched gore where the two lanes part. On the RIGHT ONE grey lane with a white arrow whose '
             'head bends right swings away in a wide curve to the RIGHT, with a white edge line, a round grass island with a metal '
             'guard rail inside the curve, and more roads beyond. A white dashed line between the two lanes near the bottom. One '
             'large blank sign board above the right half. ', _GREEN_B),
    'dbg1': ('A city intersection under an elevated railway viaduct, seen from slightly above. A long grey concrete viaduct deck '
             'crosses the whole picture high up, on round grey piers with yellow-black striped bands at their feet; low grey '
             'buildings on the left, a stream and grass on the right. On the LEFT the opposite lanes with white dashed lines, then a '
             'DOUBLE YELLOW centre line that curves. TWO grey lanes with white left-turn arrows (the head bends left) and a white '
             'dashed line between them lead to a white stop line. Right of them a long narrow island: yellow hatching in front, then '
             'a small grass island with a kerb and a striped pier. On the RIGHT ONE green lane with a white straight arrow goes '
             'straight ahead, narrowing into the distance right of the island; along its right side yellow edge lines, a grey '
             'shoulder and a metal guard rail. Two blank sign boards stacked one above the other in the middle. ', _GREEN_B),
    'kws1': ('A city expressway under a wide grey concrete overpass deck that crosses the top of the picture, seen from slightly '
             'above. On the LEFT green grass with round trees and low buildings. ONE grey lane on the left with a white straight '
             'arrow slanting right bears away to the left behind a small kerbed gore with white lines. TWO green lanes side by side, '
             'each with a white straight arrow, separated by a white dashed line on a narrow dark strip, go straight ahead and bend '
             'slightly left into the distance. Along the right side a solid YELLOW edge line, a grey concrete kerb and a tall brown-'
             'grey retaining wall with bushes on top. One large blank sign board above the road. ', _GREEN_B),
    'hjs1': ('A city road beside an elevated expressway, seen from slightly above. In the top left the grey concrete deck and piers '
             'of the elevated road, with yellow-hatched areas and a yellow centre line on the road below it. ONE grey lane on the '
             'left with a white straight arrow slanting right runs up onto a grey concrete on-ramp that climbs to the elevated '
             'road. Right of it a long white-hatched gore with a short yellow kerb line. On the RIGHT TWO green lanes side by '
             'side, each with a white straight arrow, separated by a white dashed line on a narrow dark strip, go straight ahead '
             'and bend slightly left into the distance, with a white dashed line along their right side; beyond them a grey '
             'sidewalk, a zebra crossing and tall apartment blocks under wooded hills. One large blank sign board above the '
             'road. ', _BLUE_B),
    'yhp1': ('An expressway interchange in flat grassy parkland, seen from slightly above. On the LEFT the opposite lanes behind '
             'grey kerbs and grass strips, a small yellow-hatched area and a solid YELLOW centre line. TWO grey lanes go straight '
             'ahead with a white dashed line between them and white straight arrows (the left one slanting). Right of them a '
             'white-hatched triangular gore. On the RIGHT ONE green lane with a white arrow whose head bends right leaves the '
             'road and sweeps away in a wide curve to the RIGHT edge, with white edge lines, a second dark lane inside the curve '
             'and a metal guard rail around a round grass island. A long grass bank across the distance and a large pale stone '
             'building with columns and a green dome at the top right. Two blank sign boards side by side above the road. ', _GREEN_B),
    'sbu1': ('A city expressway at the entrance of an underpass tunnel, seen from slightly above. On the LEFT, lower down, another '
             'carriageway with white dashed lines behind metal guard rails, with apartment towers and trees beyond. TWO green lanes '
             'side by side on the left, each with a white straight arrow slanting right, separated by a white dashed line on a '
             'narrow dark strip, run up the middle and go down into a dark rectangular tunnel portal in a grey concrete wall. Right '
             'of them a long narrow white-hatched gore that begins a grey concrete barrier. On the RIGHT TWO grey lanes with a '
             'white dashed line and white straight arrows go straight ahead and uphill past the portal, with a white edge line and '
             'a large plain grey concrete retaining wall along the right side under a green wooded hill. Two blank sign boards '
             'side by side above the road. ', _GREEN_B),
    'csg1': ('A wide riverside city road splitting in two around a large painted island, seen from slightly above. On the LEFT a '
             'long green noise barrier fence with apartment blocks behind it, the opposite lanes with white dashed lines, a metal '
             'guard rail and solid YELLOW lines that wind in an S. ONE grey lane on the left with a white straight arrow slanting '
             'right bears away to the left of the island. In the middle a large diamond-shaped white cross-hatched island with a '
             'grey concrete barrier beyond it. ONE green lane with a white straight arrow runs up the right side of the island and '
             'straight ahead into the distance. Right of the green lane another grey lane behind a thick white dashed line, then a '
             'solid YELLOW edge line with yellow hatching, a grey kerb, grass and a stream. One large blank sign board above the '
             'road. ', _BLUE_B),
    # v356 서울 투어 첫 회 다섯째 묶음
    'gkp1': ('An expressway slip road in grassy embankments, seen from slightly above. On the LEFT ONE wide grey lane with a '
             'white straight arrow curves away to the LEFT and uphill between grass banks, with thick white edge lines and metal '
             'guard rails; further left another road with white dashed lines. In the middle a small white-hatched gore. On the '
             'RIGHT ONE green lane with a white arrow whose head bends right leaves the road and curves away to the RIGHT, with '
             'thick white edge lines, a second dark lane on its outer side and a metal guard rail over grass. Across the middle '
             'distance a cross road with a yellow-hatched area and a short yellow kerb line, and a grey concrete wall with a dark '
             'opening at the top right. One large blank sign board above the road. ', _GREEN_B),
    'ngy1': ('A city expressway exit in open flat grassland, seen from slightly above. On the LEFT, behind a grey concrete '
             'barrier, the opposite carriageway with white dashed lines. A solid YELLOW line, then TWO grey lanes going straight '
             'ahead with a white dashed line between them and white straight arrows slanting right. Right of them a small '
             'white-hatched gore beside a grey concrete kerb. On the RIGHT TWO green lanes side by side, each with a white '
             'straight arrow, separated by a white dashed line on a narrow dark strip, leave the road and bend away to the RIGHT '
             'behind a low grey concrete wall, with a white edge line and a dark shoulder on the outside. Wide flat green lawns on '
             'both sides. Two blank sign boards side by side above the road. ', _GREEN_B),
    'yjs1': ('A wide city expressway at a large interchange, seen from slightly above. On the LEFT, lower down, a broad motorway '
             'with many lanes and white dashed lines running alongside, with a concrete overbridge and distant apartment blocks. '
             'THREE green lanes side by side, each with a white straight arrow, separated by white dashed lines on narrow dark '
             'strips, run straight ahead up the middle to the horizon. Right of them ONE grey lane with a white arrow bending '
             'right behind a white dashed line, then a solid white line and ONE more grey lane with a white arrow slanting left; '
             'these two curve away to the RIGHT past a white stop line, a zebra crossing and a solid YELLOW kerb line around a '
             'grey paved island. Grass and trees on the right, a tall office tower in the distance. One large blank sign board '
             'above the road. ', _GREEN_B),
    'dbe1': ('A city road curving to the right toward an underpass, seen from slightly above. On the LEFT the opposite lanes with '
             'white dashed lines behind a metal guard rail on a yellow-hatched strip with a solid YELLOW line. ONE green lane on '
             'the left with a white straight arrow slanting right sweeps in a long curve to the RIGHT and runs far into the '
             'distance, narrowing. Right of it a long thin white-hatched gore, then TWO grey lanes with a white dashed line '
             'between them and white straight arrows that curve the same way. On the right a solid YELLOW edge line, a grey '
             'paved verge and a tall grey noise barrier wall. Distant apartment blocks, a low building and a wooded hill at the '
             'top left. One large blank sign board above the road. ', _GREEN_B),
    'ghj1': ('A very wide city road crossing a large junction, seen from slightly above. On the LEFT many opposite lanes with '
             'white dashed lines, a grey elevated road deck on piers and a grass field. Across the road in the foreground a row of '
             'white chequered blocks and a thin white box outline of the junction. ONE grey lane on the far left with a white '
             'arrow curving left, then ONE green lane with a white straight arrow that runs straight across the junction and on '
             'into the distance, bending slightly right as it narrows. Right of it TWO grey lanes with white straight arrows and '
             'white dashed lines. On the right short YELLOW dashes, a curved yellow kerb line, a grey sidewalk with a reddish '
             'paved strip, trees and apartment towers. One large blank sign board above the road. ', _BLUE_B),
    'wbt1': ('A city street junction below an elevated road, seen from slightly above. On the LEFT a side street with a zebra '
             'crossing, white-hatched islands and grey city buildings with steps. A thin white stop line crosses the road. ONE '
             'grey lane on the left with a white straight arrow slanting right goes straight ahead. On the RIGHT TWO green lanes '
             'side by side, each with a white straight arrow, separated by a white line on a narrow dark strip, bend away to the '
             'RIGHT and climb toward the elevated road, with a solid YELLOW line on their outer side, a black-and-yellow striped '
             'barrier end and a grey sidewalk. Buildings and the grey deck of the elevated road across the top. Two blank sign '
             'boards side by side above the road. ', _GREEN_B),
    # v357
    'ssk1': ('A very wide city road arriving at a large flat junction, seen from slightly above. SIX grey lanes side by side '
             'in the foreground, separated by white dashed lines, each with a white arrow: the three on the left with arrows '
             'bending left, then two with straight arrows, then one with an arrow bending right. Beyond them the junction with '
             'thin white box outlines, dashed guide lines and a short yellow mark; on the far side the road continues straight '
             'to the horizon between grass banks with double YELLOW centre lines. On the RIGHT a white-hatched gore, then ONE '
             'green lane with a white arrow bending right that leaves the road and sweeps away in a wide curve to the RIGHT edge '
             'around a round grass island, with a solid YELLOW line and a dark lane along its inner side and a grey kerb. Grass on '
             'both sides, two tall glass towers at the top left. Two blank sign boards side by side above the road. ', _GREEN_B),
    # v358
    'tbg1': ('A very wide city road arriving at a large junction in a built-up district, seen from slightly above. On the far '
             'LEFT a reddish-brown paved lane beside a yellow kerb line curving left. Then THREE grey lanes with white arrows '
             'bending left that curve away to the LEFT across the junction, separated by white dashed lines. In the middle a '
             'white-hatched gore. Right of it TWO green lanes side by side, each with a white straight arrow, separated by a '
             'white dashed line on a narrow dark strip, go straight ahead and then bend to the RIGHT, climbing a ramp into the '
             'distance at the top right. Right of them TWO more grey lanes with white straight arrows slanting left, a double '
             'white line, short yellow dashes, a grey sidewalk and the covered stair entrance of a pedestrian underpass. Zebra '
             'crossings, a small grass island and grey city buildings across the junction, an elevated road deck at the top '
             'left. One large blank sign board above the road. ', _BLUE_B),
    'ssd1': ('A wide city expressway junction beside a wooded hill, seen from slightly above. On the far LEFT, behind a grass '
             'strip and guard rails, the opposite carriageway, and an elevated road deck crossing in the distance. THREE grey '
             'lanes go straight ahead with white dashed lines between them and white straight arrows slanting right. In the '
             'middle a long white-hatched gore. Right of it TWO grey lanes with white straight arrows bend gently to the right. '
             'On the far RIGHT ONE green lane with a white straight arrow leaves along the right edge and climbs away in an '
             'S-shaped curve to the right, with white edge lines, a dark lane beside it and a metal guard rail. A dense green '
             'forest slope on the right, distant hills and pale apartment blocks at the top left. Two blank sign boards side by '
             'side above the road. ', _GREEN_B),
    'ssu1': ('A two-lane city expressway under a large RED-ORANGE steel truss bridge that crosses the whole width of the picture '
             'in the background, seen from slightly above. TWO grey lanes go straight ahead with a white dashed line between '
             'them and white straight arrows. Right of them a narrow white-hatched gore with small yellow-black marker boards '
             'and a round blue sign. On the RIGHT ONE green lane with a white straight arrow splits off and runs straight ahead '
             'to the right of the gore, with white edge lines. Further right, lower down, a separate two-lane road curves away '
             'behind a grey guard rail and a tall grey lamp post. Green lawns, a big leafy tree on the left, round trees on the '
             'right. Two blank sign boards side by side above the road. ', _GREEN_B),
    'sjh1': ('A wide city road at the end of a bridge, seen from slightly above. On the far LEFT the opposite carriageway '
             'behind a grey median and a solid YELLOW line. THREE grey lanes go straight ahead with white dashed lines between '
             'them and white straight arrows. In the middle a white-hatched gore with a yellow-black marker board. Right of it '
             'ONE green lane with a white straight arrow bends to the right and climbs a ramp into the distance at the top '
             'right. Right of the green lane ONE more grey lane with a white arrow bending right curves away to the right edge '
             'beside a grey guard rail, with a short zebra-striped bar across it. On the right an elevated ramp on grey pillars, '
             'grass and dark water below. Low office buildings and trees along the horizon on the left. Two blank sign boards '
             'side by side above the road. ', _GREEN_B),
    'ssl1': ('A two-lane ramp that splits at a gore, seen from slightly above. The LEFT lane is green with a white straight '
             'arrow and bends to the LEFT; the RIGHT lane is grey with a white straight arrow and bends to the RIGHT; between '
             'them a white dashed line that ends in a white-hatched gore with red-white posts and a yellow-black marker board. '
             'Solid white edge lines, a dark shoulder and low grey concrete walls on both sides. Dense green trees behind the '
             'walls, pale apartment blocks at the top left, a wide river with a long bridge and blue hills at the top right. '
             'Two blank sign boards side by side above the road. ', _GREEN_B),
    'ysu1': ('A two-lane road in open grassland that splits, seen from slightly above. The LEFT lane is grey with a white '
             'straight arrow and climbs straight ahead up a ramp between green grass embankments with grey concrete retaining '
             'walls. A white dashed line between the lanes ends in a white-hatched gore. The RIGHT lane is green, wide, with a '
             'white straight arrow; it bends to the RIGHT and runs off level to the right edge. A small grey side road with a '
             'guard rail joins from the lower right. Smooth green grass everywhere, clear sky. One large blank sign board at '
             'the top right above the road. ', _GREEN_B),
    # v359
    'yhy1': ('A wide expressway interchange in flat green parkland, seen from slightly above. On the far LEFT, behind guard '
             'rails and grass strips, the opposite carriageways curving away. FOUR grey lanes go ahead with white dashed lines '
             'between them and white straight arrows, bending gently to the left in the distance; a double white line runs '
             'between the third and the fourth lane. Right of them a narrow white-hatched gore. On the RIGHT ONE green lane with '
             'a white arrow leaves the road and curves away up to the right, with white edge lines, a dark lane beside it and a '
             'metal guard rail. A wide smooth lawn on the right. Three tall pale apartment towers on the left horizon. One large '
             'blank sign board at the top right above the road. ', _GREEN_B),
    'yhd1': ('A two-lane ramp in open green grassland that splits, seen from slightly above. The LEFT lane is grey with a white '
             'straight arrow; it goes straight ahead and then bends away to the left beside a grass bank with a metal guard '
             'rail. A white dashed line between the lanes ends in a white-hatched gore. The RIGHT lane is green, wide, with a '
             'white straight arrow; it bends to the RIGHT and runs off level to the right edge, with a white edge line, a dark '
             'lane and a guard rail around a grass mound on the right. Smooth green grass everywhere, clear sky. One large blank '
             'sign board at the top right above the road. ', _GREEN_B),
    'geu1': ('A city street passing under a wide elevated road, seen from slightly above. The dark underside of the elevated '
             'deck covers the top left, carried by thick round grey pillars with yellow-and-black striped bases. On the LEFT '
             'half TWO green lanes, each with a white straight arrow, separate around a long leaf-shaped white-hatched island: '
             'the left green lane swings to the left, the right green lane runs up the middle past a pillar. Left of them '
             'white-hatched and yellow-hatched areas. On the RIGHT half TWO grey lanes go straight ahead with a white dashed '
             'line between them and white straight arrows, a solid white line on their left, a YELLOW dashed line, a grey '
             'sidewalk and brick and grey shop buildings on the right. One large blank sign board above the road. ', _GREEN_B),
    'wgs1': ('A city street under an elevated road, seen from slightly above. Massive round grey concrete pillars stand at '
             'the left edge and right of centre, the grey deck overhead across the top. THREE lanes in the foreground: the left '
             'lane grey with a white arrow bending left, beside a YELLOW-hatched zone and a curving yellow kerb line; the middle '
             'lane grey with a white straight arrow; the RIGHT lane green with a white straight arrow, running straight ahead '
             'through a junction with a white dashed stop line. White dashed lines between the lanes. On the right a yellow '
             'kerb line, a raised green grass island and a pale office building with dark windows. One large blank sign board '
             'above the road. ', _BLUE_B),
    'ghw1': ('A wide city junction beside an elevated road, seen from slightly above. On the LEFT the dark underside of an '
             'elevated deck with grey pillars that have yellow-and-black striped bases, and a low fence. FIVE lanes in the '
             'foreground with white arrows and white dashed lines: a grey lane with a left-bending arrow, a long narrow '
             'white-hatched strip, a grey lane with a left-bending arrow, a grey lane with a straight arrow, then ONE green lane '
             'with a white straight arrow that runs straight ahead, slanting towards the upper middle of the picture, and on '
             'the right a grey lane with an arrow bending right. On the right a side street with YELLOW lines, a small '
             'yellow-and-white striped barrier, a grey sidewalk, a beige building and a tall glass office block. One large '
             'blank sign board above the road. ', _GREEN_B),
    'dbj1': ('A very wide city avenue, seen from slightly above. On the LEFT the opposite lanes behind a double YELLOW centre '
             'line, with white dashed lines. TWO grey lanes go straight ahead with white dashed lines and white straight '
             'arrows slanting right. On the RIGHT ONE green lane with a white arrow that turns right; the green lane wiggles '
             'to the right and leaves along the kerb, running off to the right in the distance. At the lower right a '
             'reddish-brown paved bay outlined in white and yellow lines with a small yellow-hatched patch and short yellow '
             'dashes. Grey concrete office buildings on the left, a glass building at the right edge, trees and low blue hills '
             'in the distance. One large blank sign board above the road. ', _BLUE_B),
    # v360
    'gjc1': ('A two-lane elevated ramp that splits, seen from slightly above. The LEFT lane is green with a white straight '
             'arrow; it bends to the left past a white-hatched gore and drops away to the left. The RIGHT lane is grey with a '
             'white straight arrow and goes straight ahead. A white dashed line between them, solid white edge lines, grey '
             'concrete parapets with metal rails on both sides. Far below on the left a wide multi-lane road with grass banks '
             'and trees. Pale apartment blocks on the horizon, a low grey building at the right edge. Two blank sign boards '
             'side by side above the road. ', _GREEN_B),
    'gjj1': ('A two-lane elevated ramp that splits, seen from slightly above. The LEFT lane is green with a white straight '
             'arrow; it runs straight up and then leans to the left beside a long narrow white-hatched gore. The RIGHT lane is '
             'grey with a white arrow bending right and goes straight ahead and to the right. A white dashed line between them. '
             'On the left, lower down, a very wide multi-lane expressway with white dashed lines, a white-hatched strip and a '
             'river beyond it with a low bridge. On the right a tall grey noise barrier with posts and a brown and grey '
             'building behind it. Two blank sign boards side by side above the road. ', _GREEN_B),
    'gjg1': ('A three-lane elevated road that splits, seen from slightly above. The LEFT lane is green with a white straight '
             'arrow; it curves away to the left and downhill between white edge lines. TWO grey lanes go straight ahead with '
             'white dashed lines between them and white straight arrows. A small white-hatched gore between the green lane and '
             'the grey lanes. On the left, lower down, a riverside road, grass and a grey guard rail; on the right a long grey '
             'noise barrier. A row of pale apartment towers on the left horizon, a round grass island with trees in the '
             'distance. One large blank sign board above the road. ', _GREEN_B),
    'yug1': ('A very wide flat city junction, seen from slightly above. In the foreground FIVE lanes side by side behind a '
             'white stop line: the TWO LEFT lanes are green, each with a white arrow bending left, and they sweep together in a '
             'big curve to the LEFT across the junction and leave at the left edge, with a white dashed line between them; then '
             'TWO grey lanes with white straight arrows; then ONE grey lane with a white arrow bending right. White dashed '
             'guide lines curve across the dark junction. At the lower left a YELLOW-hatched box. In the middle right a yellow '
             'Y-shaped line. On the right a curved white edge line around a grey kerb. Across the junction a zebra crossing, '
             'pale grey office and apartment buildings, a small glass shelter and a patch of lawn on the right. One large '
             'blank sign board above the road. ', _BLUE_B),
    'yud1': ('A very wide flat city junction, seen from slightly above. In the foreground FIVE lanes side by side behind a '
             'white stop line: three grey lanes with white arrows bending left, then ONE green lane with a white arrow bending '
             'right, then one grey lane with a white arrow bending right. The green lane crosses the checkered pedestrian '
             'crossing and sweeps in a big curve to the RIGHT across the junction, leaving at the right edge. At the left a '
             'YELLOW-hatched box and a short white-barred strip. Small white dots and dashed guide lines on the dark junction. '
             'On the right a reddish paved sidewalk with a low green hedge, a yellow kerb line and a grey pole. Across the '
             'junction green trees, a low grey building and tall grey apartment towers. EXACTLY two blank green sign boards '
             'side by side above the road; to the right of them there are only apartment towers and leafy green trees - no '
             'third board, no grey panel, no billboard. ', _GREEN_B),
    'hgn1': ('A road in open flat grassland that splits three ways, seen from slightly above. On the LEFT the opposite '
             'lanes behind a YELLOW centre line. TWO grey lanes with white straight arrows go ahead and climb onto an overpass '
             'ramp that rises to the upper left. A white-hatched gore. Right of it ONE green lane with a white straight arrow '
             'wiggles to the right and then runs away to the upper left across the grass behind the gore. On the far right '
             'another grey lane curves in around a white-hatched island with a yellow line. Smooth green lawn everywhere, a low '
             'pale-green rail bridge on the horizon, small towers far left. One large blank sign board at the top right above '
             'the road. ', _GREEN_B),
    'gyk1': ('A two-lane ramp that splits, seen from slightly above. The LEFT lane is grey with a white arrow bending left and '
             'curves away to the left; the RIGHT lane is green with a white arrow bending right and curves away to the right. '
             'A white dashed line between them ends at a white-hatched gore with a small yellow-and-black striped crash '
             'cushion. Solid white edge lines. On the left a grass bank with a metal guard rail and a dense row of green trees; '
             'at the top left the brown underside of a curved concrete ramp. On the right a tall pale grey noise barrier wall. '
             'Two blank sign boards side by side on a grey pole above the road. ', _GREEN_B),
    'gyh1': ('A road beside a park that splits, seen from slightly above. On the LEFT ONE green lane with a white straight '
             'arrow runs up along the left edge and then curves away to the right in the distance, climbing. A long narrow '
             'white-hatched gore with a small yellow-and-black striped crash cushion and a small round blue sign separates it '
             'from TWO grey lanes on the right, which have white arrows bending right and curve to the right with white dashed '
             'lines. On the left a lawn with leafy green trees and a metal guard rail; on the right a tall pale grey noise '
             'barrier wall with curved posts. Two blank sign boards side by side on a grey pole above the road. ', _GREEN_B),
    'bsy1': ('A wide riverside expressway, seen from slightly above. FOUR grey lanes go straight ahead with white dashed lines '
             'between them and white straight arrows, bending gently left in the distance. On the RIGHT ONE green lane with a '
             'white arrow leaves beyond a long narrow white-hatched strip and follows the river bank, with white edge lines and '
             'a grey guard rail. On the right a wide calm blue river with a long low concrete bridge and hills beyond. On the '
             'left a green grass median, the opposite lanes, a grey noise barrier and a wooded hill. One large blank sign '
             'board above the road. ', _GREEN_B),
    'yhm1': ('A very wide city junction among wooded hills, seen from slightly above. In the foreground FIVE lanes side by '
             'side: one grey lane with a white arrow bending left, THREE grey lanes with white straight arrows, and on the '
             'RIGHT ONE green lane with a white straight arrow. The green lane crosses a checkered pedestrian crossing, swings '
             'out to the right and runs away to the upper right beside a yellow kerb line. The grey lanes continue straight '
             'ahead with white dashed lines, a YELLOW double centre line and thin blue bus-lane lines on the left. On the right '
             'a pale dotted sidewalk and a reddish paved slope; in the distance a grey elevated ramp, a small grass island and '
             'green forest. Two blank sign boards side by side above the road. ', _GREEN_B),
    # v361 서울 투어 둘째 회 다섯째 묶음
    'yjg1': ('A wide expressway through wooded hills, seen from slightly above. FOUR grey lanes go straight ahead with white '
             'dashed lines between them and white straight arrows. On the RIGHT ONE green lane with a white arrow bending '
             'right leaves at a pointed gore with a small yellow-and-black striped crash cushion and curves away to the right '
             'behind a tall grey noise barrier wall. On the left a low concrete barrier, the opposite lanes with a YELLOW '
             'centre line and a forested hillside; forest also behind the gore. EXACTLY ONE large blank sign board, on the '
             'right above the exit; above the straight lanes there is only forest and sky - no second board, no gantry. ', _GREEN_B),
    'gbo1': ('A very wide city road that splits in front of a flyover, seen from slightly above. On the left THREE grey lanes '
             'with white straight arrows climb straight ahead onto a flyover; a thick white double line and a low concrete '
             'barrier separate them from the side road on the right. On the side road ONE grey lane and then THREE green lanes '
             'side by side with white straight arrows run straight ahead and fan out slightly to the right, with white dashed '
             'lines between them. On the far left the opposite lanes with a YELLOW centre line; on the right a reddish paved '
             'sidewalk; in the distance white apartment towers and low grey buildings. Two small blank sign boards side by '
             'side on poles above the middle of the road. ', _GREEN_B),
    'sai1': ('A very wide open road junction that fans out, seen from slightly above. On the left one lane and then TWO grey '
             'lanes with white arrows bending left curve away to the LEFT around large white-hatched islands. A solid white '
             'double line separates them from TWO grey lanes in the middle with white straight arrows, which also curve '
             'gently left. On the RIGHT ONE green lane with a white straight arrow swings in a wide curve away to the right. '
             'Beside it a curved reddish paved sidewalk with a YELLOW dashed line and a lawn. In the distance a low hill, a '
             'pale city skyline and a grey elevated road. One long wide blank sign-board gantry of two boards side by side '
             'above the road. ', _GREEN_B),
    'wrt1': ('An urban expressway on an embankment, seen from slightly above. THREE grey lanes go straight ahead with white '
             'dashed lines between them and white straight arrows. On the RIGHT ONE green lane with a white arrow bending '
             'right leaves beyond a long narrow white-hatched strip and runs straight up beside a tall pale grey noise barrier '
             'wall. On the left a green grass slope with a thin reddish cycle path and a metal guard rail, and beyond it a grey '
             'concrete elevated bridge on pillars. One large blank sign board above the road. ', _GREEN_B),
    'skj1': ('A two-lane ramp that splits, seen from slightly above. On the LEFT ONE wide grey lane with a white straight '
             'arrow curves away to the left. On the RIGHT ONE wide green lane with a white straight arrow runs straight up '
             'along a tall pale grey stone retaining wall topped with a noise barrier. A narrow white-lined strip separates '
             'the two lanes. On the left, lower down, a wide road with a metal guard rail, a grass verge and a blue river with '
             'a long bridge; in the distance white apartment towers and a glass office tower. One large blank sign board '
             'above the road. ', _GREEN_B),
    'shw1': ('A very wide tree-lined city avenue, seen from slightly above. On the left the opposite lanes with white dashed '
             'lines and a YELLOW centre line. Then TWO grey lanes with white straight arrows, ONE green lane with a white '
             'straight arrow, and on the right ONE grey lane with a white arrow bending right. The green lane runs straight '
             'up the middle and far ahead wiggles slightly to the right. The right grey lane leaves to the right beside a '
             'small yellow-hatched island and a low grey fence. Rows of leafy green trees on both sides and grey city '
             'buildings in the distance. One blank sign board on a pole at the right of the road. ', _GREEN_B),
    # v362 서울 투어 둘째 회 여섯째 묶음
    'gak1': ('A three-lane road between wooded hills that splits, seen from slightly above. TWO grey lanes go straight ahead '
             'with a white dashed line between them and white straight arrows. On the RIGHT ONE green lane with a white '
             'straight arrow leaves to the right of a narrow yellow-hatched gore and runs straight on beside a grey concrete '
             'barrier. On the left a long pale grey wall with a strip of grass and a metal guard rail. On the right a grass '
             'bank, a row of short black posts and a side road with short yellow lines. Round hills covered with dense '
             'green trees on both sides. EXACTLY ONE large blank sign board above the road, no second board. ', _GREEN_B),
    'hnj1': ('A very wide curving city expressway junction, seen from slightly above. On the LEFT THREE green lanes side by '
             'side, each with a white straight arrow, separated by dark stripes with white dashes; they sweep up and curve away '
             'to the RIGHT in the distance along a pale grey wall. Next to them '
             'ONE reddish-brown bus lane with a white straight arrow that curves away to the right. On the right FOUR grey '
             'lanes with white dashed lines and white arrows curve to the right around a grass island with a metal guard '
             'rail. A thin yellow line along the far left. Tall grey and blue glass office buildings on the left behind a '
             'long pale grey wall, grass on the right. EXACTLY ONE very large blank sign board at the upper right. ', _GREEN_B),
    'gjr1': ('A two-lane elevated ramp that splits, seen from slightly above. The LEFT lane is grey with a white straight '
             'arrow; it runs straight up and then leans to the left beside a long narrow white-hatched gore. The RIGHT lane is '
             'green with a white arrow bending right and goes straight ahead along the right wall. A white dashed line between '
             'them. On the left, lower down, a very wide multi-lane expressway with white dashed lines, a white-hatched strip '
             'and a river beyond it with a low bridge. On the right a tall grey noise barrier with posts and a brown and grey '
             'building behind it. Two blank sign boards side by side above the road. ', _GREEN_B),
    'chs1': ('A very wide city avenue leading onto a bridge, seen from slightly above. In the middle TWO green lanes side by '
             'side with white straight arrows and a dark stripe with white dashes between them run straight ahead to the '
             'horizon. Left of them ONE grey bus lane with a white arrow slanting right, edged by a BLUE line, then a YELLOW '
             'centre line with small grey posts and the opposite lanes with white dashed lines. On the right TWO grey lanes '
             'with white arrows slanting left widen out and turn away to the right around a white-hatched corner, with a '
             'yellow kerb line and reddish-brown paving. Behind them a long dark-blue river wall. A grass bank on the left, '
             'pale apartment towers along the horizon. EXACTLY ONE large blank sign board above the road. ', _BLUE_B),
    'cho1': ('A wide bridge road, seen from slightly above. In the middle a long yellow-and-black chevron barrier between '
             'two YELLOW lines, with BLUE bus-lane lines on both sides of it. Right of it ONE grey lane with a white straight '
             'arrow and a white dashed line. On the RIGHT ONE green lane with a white arrow bending right: the green lane '
             'wiggles to the right and leaves down a narrow ramp to the right between white railings. On the left the '
             'opposite lanes with white dashed lines and a white railing. White stone railings on both sides, dense green '
             'trees, grey buildings in the distance. Two blank sign boards side by side above the road. ', _GREEN_B),
    'yus1': ('A very wide flat city junction, seen from slightly above. In the foreground FIVE lanes side by side behind a '
             'white stop line: three grey lanes with white arrows bending left, then one grey lane with a white arrow bending '
             'right, then on the far right ONE green lane with a white arrow bending right. The green lane hugs the kerb of a '
             'reddish paved corner with a low green hedge and a yellow kerb line, turning tightly to the RIGHT and leaving at '
             'the right edge. At the left a YELLOW-hatched box and a short white-barred strip. A checkered pedestrian '
             'crossing, small white dots and dashed guide lines on the dark junction. A grey pole at the right. Across the '
             'junction green trees, a low grey building and tall grey apartment towers. EXACTLY two blank green sign boards '
             'side by side at the upper right; to the left of them there are only leafy green trees and a low grey building '
             '- no third board, no grey panel, no billboard. ', _GREEN_B),
    'hgs1': ('A wide city junction beside a big elevated road, seen from slightly above. At the upper left the pale-green '
             'underside of an elevated road resting on light-grey concrete beams and thick round light-grey pillars; the '
             'pillars carry yellow-and-black diagonal stripes and a row of low yellow-and-black chevron barriers stands '
             'between them. Far ahead in the middle a grey road climbs a ramp with a yellow centre line and a light-grey '
             'retaining wall on its right; on the right a low white two-storey building with dark windows, a reddish brick '
             'building behind it and green trees. In the foreground, behind a white stop line and a white-barred pedestrian '
             'crossing: two grey lanes with white left-turn arrows, and at the right ONE green lane with a white right-turn '
             'arrow. The green lane swings to the RIGHT around a pale kerb with a yellow kerb line and leaves at the right '
             'edge. A yellow-outlined box in the junction, small white dashes on the dark asphalt. At the lower left a '
             'reddish paved sidewalk, a pale kerb and a yellow edge line. There are NO sign boards anywhere in this view. ', _GREEN_B),
    'dsj1': ('A city street junction seen from slightly above. In the foreground THREE lanes: on the left ONE green lane '
             'with a white left-turn arrow, then two grey lanes with white right-turn arrows. The green lane runs forward '
             'and then bends to the LEFT across the junction, leaving at the left edge. Left of the green lane a double '
             'yellow centre line with a row of short black-and-yellow bollards, and beyond it the opposite carriageway with '
             'white dashes. On the right a yellow kerb line and a pale blue-grey sidewalk with leafy street trees; more '
             'leafy trees and beige office buildings across the junction. A dashed white crossing line across the road. '
             'EXACTLY ONE wide blank sign board at the upper right, no other board, no small name plate above it. ', _BLUE_B),
    'ysy1': ('A wide city avenue junction seen from slightly above. In the foreground FOUR lanes side by side: one grey '
             'lane with a white left-turn arrow, two grey lanes with white straight arrows, then, right of a white-hatched '
             'pointed island planted with low green shrubs, ONE green lane with a white right-turn arrow that curves away '
             'to the RIGHT and leaves at the right edge. Right of the green lane a double yellow line, a reddish-orange '
             'bike lane and a pale grey paved sidewalk. Left of the lanes a double yellow centre line and the opposite '
             'carriageway with white dashes. A dashed white crossing line across the road; ahead the road continues with a '
             'yellow centre line between dense green trees; a glass office tower at the far left. EXACTLY two blank sign '
             'boards side by side at the upper right, no other board, no blue panel, no small name plate. ', _GREEN_B),
    'chu1': ('A riverside expressway junction in open green grassland, seen from slightly above. In the foreground THREE '
             'lanes: on the left ONE green lane with a white left-turn arrow, then two grey lanes with white arrows (one '
             'straight, one bending left). The green lane peels off to the LEFT past a white-hatched gore and curves away '
             'to the left behind a grey guard rail. The two grey lanes run ahead and split at a white-hatched pointed '
             'island with a small yellow-and-black striped barrier: one road goes on straight toward the river, the other '
             'bends right with a yellow edge line and a grey guard rail. At the upper right a dark-blue river with a white '
             'cable-stayed bridge and a distant city skyline; at the far left a grassy embankment with a grey concrete '
             'underpass portal with a bare grass mound beside it - no trees or bushes on the grass. EXACTLY ONE blank sign board '
             'above the road left of centre, no other board; the board has NO pole, post, arm, pipe or gantry - only sky and '
             'grass around it. ', _GREEN_B),
    'jbu1': ('A wide city junction seen from slightly above. In the foreground FOUR lanes: one grey lane with a white '
             'left-turn arrow, two grey lanes with white straight arrows, then at the far right ONE green lane with a white '
             'right-turn arrow. The green lane swings to the RIGHT around a kerbed grass island at the lower right corner '
             'and leaves at the right edge. Two yellow-hatched gore markings ahead of the lanes, narrow grass verges at the '
             'left and right, and a broad empty asphalt junction with small white dashes beyond. Across the junction a long '
             'light-grey noise wall; behind it a long four-storey salmon-pink school building with rows of windows, and '
             'pale apartment towers under a blue sky. EXACTLY ONE blank sign board at the middle left, no other board; the '
             'board has NO pole, post or gantry. ', 'dark-brown Korean tourist-site direction (#683A24)'),
    'ysm1': ('An expressway interchange ramp seen from slightly above. In the foreground, behind a white stop line: one '
             'wide grey lane with a white straight arrow, and at the right ONE green lane with a white right-turn arrow. '
             'The green lane runs up and slightly right beside white chevron hatching and climbs a ramp along a grey guard '
             'rail and a grassy slope on the right. The grey road goes straight ahead to the horizon with white dashes and '
             'a yellow centre line; on the left a double yellow line, a zig-zag yellow line and a pale grey paved area. At '
             'the far left a tall glass office tower, low distant buildings and trees on the horizon under a blue sky. '
             'EXACTLY two blank sign boards side by side at the upper right, no other board; NO pole, post or gantry. ', _GREEN_B),
    'jaj1': ('A city road rising onto a river bridge, seen from slightly above. In the foreground FOUR lanes: one grey '
             'lane with a white left-turn arrow, then THREE green lanes with white straight arrows. The three green lanes '
             'run forward together and curve gently to the LEFT up onto the bridge, between grey guard rails, toward the '
             'sign boards. Left of them a double yellow centre line and the opposite carriageway with white dashes and a '
             'grey guard rail; pale apartment blocks and green trees at the upper left. On the right a side road with a '
             'white-barred pedestrian crossing, a kerbed dark-green traffic island with a yellow edge line at the lower '
             'right, and beyond it a grey-blue river with a curved grey railing, green trees and apartment towers. '
             'EXACTLY two blank sign boards side by side above the road, no third board, no small name plates above them; '
             'NO pole, post or gantry. ', _GREEN_B),
    'smb1': ('A tree-lined city junction seen from slightly above. The foreground lanes are paved in dark red-brown: one '
             'red-brown lane with a white left-turn arrow, then TWO green lanes with white straight arrows. The two green '
             'lanes run forward side by side across a band of orange checker squares, then bend to the LEFT and leave at '
             'the left between dense leafy green trees. Left of the lanes a double orange line; right of them curved '
             'orange and white lines around a pale grey-green kerbed island. Dark asphalt with white dashes in the '
             'junction, yellow box lines at the right, a small pale concrete block and a grey-green '
             'kerbed island at the left. Behind the junction a continuous wall of dense leafy green trees under a blue sky - no tall buildings. '
             'EXACTLY ONE wide blank sign board at the upper right, no other board, no small name plate above it. ', _BLUE_B),
    # 서울 투어 2026-12-20 낮 화면 묶음 (v371)
    'ngr1': ('An expressway exit seen from above. In the foreground FIVE lanes: three grey lanes on the left with white straight arrows and, right of a solid white line, TWO green lanes with white straight arrows. The two green lanes run up side by side, separated by a dark dashed line, past white chevron hatching and sweep to the RIGHT between the hatching and a grass island with a grey guard rail, leaving at the right edge. The three grey lanes bend gently to the LEFT in the distance. Left of them a pale concrete barrier with a green stripe, then the opposite carriageway curving away around a grassy mound, and a dark green wooded hill on the horizon under a blue sky. EXACTLY two blank sign boards side by side at the upper right, no other board, no small name plate above them; NO pole, post or gantry. ', _GREEN_B),
    'oln1': ('A wide urban expressway seen from above, running straight to the horizon. In the foreground FIVE lanes: four grey lanes with white straight arrows and at the right ONE green lane with a white arrow. The green lane starts narrow at the far end below the right sign board and widens towards the bottom right corner, split from the grey lanes by a long white chevron-hatched gore. Right of the green lane a tall dark grey stone retaining wall with a guard rail along its top and green bushes behind it. On the left a grey guard rail, green bushes, the opposite carriageway with many lanes and pale apartment towers under a blue sky. EXACTLY two blank sign boards side by side at the top centre, no other board, no small name plate above them; NO pole, post or gantry. ', _GREEN_B),
    'bpn1': ('A bridge approach road seen from slightly above. In the foreground THREE lanes: two grey lanes with white straight arrows and at the right ONE green lane with a white right-bearing arrow. The green lane runs up beside a solid white line, then curves strongly to the RIGHT behind white chevron hatching and leaves at the right edge between light grey bridge railings; right of it a strip of dark asphalt and a railing. The two grey lanes continue ahead and bend to the left in the distance. On the left a yellow centre line, a grey guard rail and the opposite carriageway behind a light railing. Dense green trees and distant pale apartment blocks on the horizon under a blue sky. EXACTLY ONE wide blank sign board at the upper right, no other board; NO pole, post or gantry. ', _GREEN_B),
    'whn1': ('A city road at the end of a river bridge, seen from slightly above. In the foreground FOUR lanes: three grey lanes (the leftmost with a white left-turn arrow, the other two with straight arrows) and at the right ONE green lane with a white right-turn arrow. The green lane runs straight up to the far end, separated from the grey lanes by a narrow white-outlined island with a low grey divider. Right of the green lane a yellow edge line, then a pale grey concrete ramp curving away to the right and blue river water beyond it. On the far left a double yellow centre line, the opposite lanes, a pale sidewalk with a railing, a tall brick and glass building and two distant towers under a blue sky. EXACTLY two blank sign boards side by side at the upper centre-right, no other board, no small name plate above them; NO pole, post or gantry. ', _GREEN_B),
    'djb1': ('An expressway exit seen from above. In the foreground SIX lanes: four grey lanes with white straight arrows and, right of a solid white line, TWO green lanes with white straight arrows. The two green lanes run up side by side, separated by a dark dashed line, then swing to the RIGHT and climb between grass banks behind white chevron hatching and a short grey wall. The four grey lanes bend gently to the LEFT in the distance. Left of them a grass strip with a grey guard rail and the opposite carriageway, with a wooded green hill behind. On the right green trees and a green mesh fence. Blue sky. EXACTLY two wide blank sign boards side by side across the upper right, no other board; NO pole, post or gantry. ', _GREEN_B),
    # 서울 투어 2026-12-20d 낮 화면 묶음 (v377)
    'bpl1': ('A bridge-end ramp seen from slightly above. In the foreground ONE wide green lane with a white straight arrow runs straight up the middle onto an elevated ramp, between two low white concrete edge walls with white railings, and narrows towards the far end below the sign boards. Left of the ramp, lower down, a wide grey urban expressway with many lanes and white dashes curves away to the left, with green trees beyond. Right of the ramp ONE grey lane bends away to the RIGHT past white chevron hatching and drops down beside a grass bank with a white railing; far right an elevated grey road and a strip of blue river. Pale distant buildings on the horizon under a blue sky. EXACTLY two blank sign boards side by side at the top centre, no other board; NO pole, post or gantry. ', _GREEN_B),
    'ysr1': ('A city road under an elevated expressway, seen from slightly above. In the foreground THREE lanes: at the left TWO green lanes with white straight arrows, separated by a dark dashed line, run straight up and bend gently to the right in the distance; at the right ONE grey lane with a white right-bearing arrow curves away to the RIGHT. Left of the green lanes yellow hatched road paint and a row of small orange-and-white traffic cones on a low kerb with a grass island. A massive pale grey concrete pillar fills the far left edge and a pale grey concrete wall the far right edge. In the middle distance a tall grey sign pole with cross arms between the two boards, green bushes and trees, and a glass office building behind. EXACTLY two blank sign boards: one at the upper centre-left and one at the upper right, no other board, no small plate below them. ', _GREEN_B),
    'yjd1': ('A raised urban expressway seen from slightly above, with tall transparent glass noise barriers on both sides. In the foreground THREE lanes: two grey lanes with white straight arrows and, right of white chevron hatching, ONE green lane with a white straight arrow that bends gently to the RIGHT and runs up along the right barrier. A yellow centre line on the far left. Through the glass on the left the opposite carriageway is visible, on the right pale low buildings; grey office towers and green hills on the horizon under a blue sky. EXACTLY two blank sign boards side by side at the top centre, no other board; NO pole, post or gantry. ', _GREEN_B),
    'yji1': ('A wide expressway interchange approach seen from above, running straight to the horizon. In the foreground FIVE lanes: three grey lanes with white straight arrows, then ONE green lane with a white straight-and-right arrow running straight up to the far end, and at the right ONE grey lane with a white right-bearing arrow that curves away to the RIGHT beside a yellow edge line, past a white stop line and a zebra crossing, around a pale concrete kerb island and a green lawn. On the left a grey concrete wall and, beyond it, a raised opposite carriageway with many lanes. Pale apartment towers, a tall grey office tower and green hills on the horizon under a blue sky. EXACTLY two blank sign boards side by side at the top centre, no other board; NO pole, post or gantry. ', _GREEN_B),
    'yji2': ('A multi-lane road under a wide pale grey concrete overpass, seen from slightly above. In the foreground FOUR lanes: three grey lanes with white straight arrows, the second and third separated by a solid white line with a row of thin red-and-white delineator posts, and at the right ONE green lane with a white right-bearing arrow that curves up to the RIGHT beside a double yellow line and climbs past a pale concrete kerb. On the far left a grey overpass pillar, a yellow-marked strip with small orange traffic cones and the opposite carriageway behind a guard rail; orange chevron hatching at the bottom right. Green trees and pale office buildings beyond the overpass under a blue sky. EXACTLY ONE blank sign board at the upper right, no other board; NO pole, post or gantry. ', _GREEN_B),
    # 서울 투어 2026-12-20d 낮 화면 묶음 둘 (v379)
    'scj1': ('A wide urban expressway seen from slightly above, running straight to the horizon. In the foreground FIVE lanes: four grey lanes with white straight arrows (a pale blue double dashed line between the first and second), and at the right, beyond a white double edge line and a row of thin red-and-white delineator posts, ONE green exit lane with a white straight arrow that curves away and down to the RIGHT. Right of the green lane one more grey lane with a white edge line curves the same way beside a pale metal guard rail. On the left a tall pale grey noise wall, and beyond it, lower down, the opposite carriageway with many lanes. In the far middle a dark green tunnel-like noise enclosure over the road, pale apartment blocks and green trees behind under a blue sky. EXACTLY ONE blank sign board at the upper right, no other board, no small plate above it; NO pole, post or gantry. ', _GREEN_B),
    'sdg1': ('A wide city intersection seen from slightly above. In the foreground FOUR lanes behind a white stop line: at the left ONE grey lane with a white U-turn arrow, then TWO grey lanes with white straight arrows, and at the right ONE green lane with a white straight arrow that crosses the intersection and bends gently to the RIGHT and up onto a ramp. White zebra crossings and a dashed white crossing line across the intersection; on the left the opposite carriageway with blue dashed bus-lane lines, a yellow centre line and a yellow road marking. Grey office and apartment buildings line both sides, a green hill far right under a blue sky. EXACTLY ONE blank sign board at the upper centre, no other board, no small plate above it; NO pole, post or gantry. ', _BLUE_B),
    'oru1': ('A wide city expressway seen from slightly above, running straight ahead. In the foreground FOUR lanes: three grey lanes with white straight or slightly left-bearing arrows, separated by white dashed lines, and at the right, beyond a white double edge line and red-and-white hatching, ONE green lane with a white straight-and-right arrow that curves away to the RIGHT. On the left a double yellow centre line and the opposite carriageway with white dashes, tall street lamps and a row of green roadside trees; in the distance a grey concrete overpass and pale apartment towers. Green trees on the right, blue sky. EXACTLY ONE blank sign board at the right, no other board, no small plate above it; NO pole, post or gantry. ', _BLUE_B),
    'chd1': ('A wide riverside urban expressway seen from slightly above, running straight to the horizon. In the foreground FIVE lanes: four grey lanes with white straight arrows separated by white dashed lines, and at the right, beyond white chevron hatching, ONE narrow green lane with a white straight-and-right arrow that splits off and runs down to the RIGHT along a tall grey stone retaining wall topped with green grass. On the left a strip of green bushes and a guard rail, beyond it the opposite carriageway with many lanes and pale apartment towers. Blue sky. EXACTLY two blank sign boards side by side at the upper centre, no other board, no plate above them; NO pole, post or gantry. ', _GREEN_B),
    'olb1': ('A bridge-end junction seen from slightly above. In the foreground TWO roads: on the left ONE wide green lane with a white straight arrow that bends up and to the LEFT towards the bridge, and right of white chevron hatching ONE grey lane with a white straight arrow running straight ahead between white edge lines. Far left, behind a pale concrete barrier, a wide grey riverside expressway with many lanes. On the right a green grass bank, a grey concrete bridge pillar and a dark blue river; a white office tower and pale buildings on the horizon under a blue sky. EXACTLY two blank sign boards side by side at the top centre, no other board; NO pole, post or gantry. ', _GREEN_B),
    'sye1': ('A raised riverside road junction seen from slightly above. In the foreground THREE roads: at the left ONE green lane with a white straight arrow runs straight up beside a yellow edge line and a white railing; in the middle ONE grey lane with a white straight arrow runs straight ahead; right of white chevron hatching ONE grey lane with a white straight-and-right arrow curves away to the RIGHT and down a ramp with white railings. Far left, behind the railing, a lower riverside expressway; on the right a green lawn and a curving ramp with white railings and reddish paving. Green hills, a tall pale grey tower and city buildings on the horizon under a blue sky. EXACTLY ONE blank sign board at the upper centre-right, no other board; NO pole, post or gantry. ', _GREEN_B),
    # 서울 투어 2026-12-20d 낮 화면 묶음 셋 (v382)
    'ycg1': ('A wide city intersection seen from slightly above. In the foreground FIVE lanes behind a white stop line: at the left TWO grey lanes with white left-bearing arrows, then ONE green lane with a white straight-and-right arrow that runs straight up across the intersection and then curves to the RIGHT around a green grass island, and at the right TWO grey lanes with white straight-and-right arrows separated by white dashed lines; a yellow chevron hatching between the green lane and the right lanes. On the far left a row of short grey concrete bollards beside the opposite carriageway, white dashed crossing lines and a double yellow centre line across the intersection. Low glass office buildings, green trees and a green hill behind under a blue sky. EXACTLY ONE blank sign board at the upper centre, no other board; NO pole, post or gantry. ', _GREEN_B),
    'hcw1': ('A wide city intersection seen from slightly above. In the foreground FOUR lanes: THREE adjacent green lanes with white left-turn arrows, separated by white lines, that run up to the stop line and then turn sharply to the LEFT across the intersection and out of the left edge; at the right ONE grey lane with a white straight-and-right arrow, and beyond it a yellow chevron hatching and a small green grass island. On the far left grey lanes with white dashes and a white-striped stop line; double yellow centre lines on the right. Behind the intersection a long low grey wall and a dense dark green wooded hill filling the background. EXACTLY two blank sign boards side by side at the upper centre, no other board; NO pole, post or gantry. ', _GREEN_B),
    'nsp1': ('A wide city intersection seen from slightly above. In the foreground FIVE lanes behind a white checkered stop line: at the left ONE grey lane with a white U-turn arrow, then TWO grey lanes with white left-turn arrows, then ONE green lane with a white straight arrow that runs straight up across the intersection and bends slightly LEFT beyond it, and at the right ONE grey lane with a white right-turn arrow beside a yellow edge line and a grey pavement with a tall street lamp. On the left a green grass island with yellow hatching and a curved grey kerb; across the intersection white dashed lines and lanes. Green trees on both sides, a red-brick building far right, blue sky. EXACTLY ONE long, low blank sign board across the upper centre, no other board, no small plate above it; NO pole, post or gantry. ', _GREEN_B),
    'nyg1': ('A city intersection seen from slightly above. In the foreground FOUR lanes: at the left TWO green lanes with white left-turn arrows, separated by a narrow grey strip with a white dashed line, that cross the stop line and turn sharply to the LEFT out of the left edge beside a double yellow centre line; at the right TWO grey lanes behind a white stop line, one with a white straight arrow and one with a white right-turn arrow, beside a yellow edge line and a grey pavement. White zebra crossing blocks across the road. Behind the intersection a green-painted steel railway bridge pier with a black fence, big leafy green trees and pale glass office towers under a blue sky. EXACTLY ONE long blank sign board at the upper right, no other board, no small plate above it; NO pole, post or gantry. ', _GREEN_B),
    'jrm1': ('A city junction seen from slightly above. In the foreground FOUR lanes: at the left ONE grey lane with a white U-turn arrow beside a yellow hatched island lined with yellow-and-black bollards, then TWO adjacent green lanes with white right-turn arrows, separated by a white dashed line, that run straight up and turn to the RIGHT at the top, and at the right ONE grey lane with a white right-turn arrow beside a yellow edge line and a white metal railing. On the left a curving grey road with white dashes and a small grass island; white dashed crossing lines across the junction. Directly behind the junction a big dark-blue glass office building with white horizontal bands and a low green hedge in front of it, a tall pale glass tower far left, green trees on the right, blue sky; NO overpass, bridge, viaduct or elevated road anywhere. EXACTLY ONE blank sign board at the upper centre-right, no other board; NO pole, post or gantry. ', _GREEN_B),
    'heg1': ('A wide city road under an elevated expressway, seen from slightly above. In the foreground THREE lanes: at the left TWO grey lanes with white straight arrows, separated by white dashed lines, running straight ahead; at the right ONE green lane with a white straight arrow that splits off to the RIGHT beside a white zebra crossing and a yellow edge line and curves up to the right. On the left a yellow hatched island with a yellow outline; far away more grey lanes with white dashes and a double yellow centre line. Above the road a long grey concrete elevated expressway crosses from left to right; a low grey-brown building on the left, a green hill and a blue sky behind. EXACTLY ONE blank sign board at the upper centre-right, no other board, no small plate above it; NO pole, post or gantry. ', _GREEN_B),
    'jsg1': ('A curving city expressway ramp seen from slightly above. In the foreground THREE lanes: at the left TWO grey lanes with white straight arrows that curve gently to the LEFT along a double yellow centre line; at the right ONE green lane with a white straight arrow that bends to the RIGHT and down, separated from the grey lanes by white hatching; beyond the green lane a double yellow line and a reddish-brown lane, and a white metal railing. On the left a tall plain light-grey concrete retaining wall with a metal railing on top; distant lanes with white dashes beyond it; a blue sky. EXACTLY ONE blank sign board at the upper right, no other board; NO pole, post or gantry. ', _GREEN_B),
    'gyq1': ('An expressway ramp split seen from slightly above. In the foreground TWO lanes: at the left ONE wide green lane with a white straight arrow that runs straight up to the left road between a white edge line and a grey metal guard rail; at the right ONE grey lane with a white right-curving arrow that bends to the RIGHT and up between white lines. Between them a narrow white-striped gore with a small yellow-and-black marker post and a small round blue sign. Dense leafy green trees on both sides, a tall street lamp on the right, a blue sky. EXACTLY two blank sign boards side by side at the upper centre, touching each other, no other board; NO pole, post or gantry. ', _GREEN_B),
    'gyq2': ('A city expressway junction seen from slightly above. In the foreground ONE green lane with a white straight arrow running straight up between two white edge lines and low grey concrete barriers; at the right a grey road with a white edge line that splits off to the RIGHT around a white concrete barrier island and curves away; a curved grey concrete bridge parapet and a green grass slope at the lower right. On the left beyond a grey barrier a wide grey road with white dashes and a long grey elevated road far away; a large pale grey office building at the upper right; blue sky. EXACTLY two blank sign boards side by side at the upper centre, touching each other, no other board; NO pole, post or gantry. ', _GREEN_B),
    'wgy1': ('A wide straight city road on a bridge approach seen from slightly above. In the foreground FOUR lanes: at the left ONE grey lane beside a double yellow centre line, then TWO grey lanes with white straight arrows separated by white dashed lines, and at the far right ONE green lane with a white right-curving arrow that curves to the RIGHT around the corner of a low red-brick wall with a grey pavement and a yellow edge line. On the left the opposite lanes with white dashes and a river with low apartment blocks across it; a tall white apartment tower at the right; blue sky. EXACTLY ONE blank sign board at the upper centre, no other board; NO pole, post or gantry. ', _GREEN_B),
    'yjc1': ('An expressway interchange seen from slightly above. In the foreground FIVE lanes: at the left THREE grey lanes with white straight arrows, separated by white dashed lines, running straight ahead between a white edge line and a grey metal guard rail; at the right TWO adjacent green lanes with white curved arrows, separated by a black strip with a white line, that split off beside a white-striped gore and curve widely to the RIGHT and away; beyond them a yellow edge line, a grey concrete kerb and a dark grey metal railing, a green grass slope and a low grey concrete wall at the far right. On the far left a wide grey road with white dashes beyond a guard rail; a low grey overpass far away; a dense green wooded hill behind under a blue sky. EXACTLY ONE wide blank sign board at the upper centre, no other board; NO pole, post or gantry. ', _GREEN_B),
    'gyq3': ('A wide city expressway seen from slightly above. In the foreground FIVE lanes: at the left FOUR grey lanes with white straight and slightly left-bearing arrows, separated by white dashed lines; at the far right ONE green lane with a white straight arrow that runs straight up beside a narrow white-striped gore island with a small round blue sign and small yellow-and-black marker posts, and bends slightly at the top; to its right a grey road with a white edge line curving away to the right and a curved grey metal railing. Across the whole road far ahead a long reddish-brown elevated road; leafy green trees and tall street lamps on both sides, a blue sky. EXACTLY ONE blank sign board at the right side, at mid height, no other board; NO pole, post or gantry. ', _GREEN_B),
    'gnb1': ('A wide city road junction seen from slightly above. In the foreground FOUR lanes: at the left TWO adjacent green lanes with white straight arrows, separated by a black dashed line, running straight ahead beside a yellow centre line; at the right beyond a black strip TWO grey lanes with white straight arrows that split off to the RIGHT past a low grey concrete wall, with a yellow hatched stripe across them and a white-striped area. On the far left the opposite carriageway with white dashes beyond a grey concrete barrier; white apartment towers far away on both sides; a green grass bank; a blue sky. EXACTLY ONE wide blank sign board at the upper right, no other board; NO pole, post or gantry. ', _GREEN_B),
    'yhb1': ('A city expressway split at a riverside seen from slightly above. At the left ONE green lane with a white curved arrow that bends widely to the LEFT and out of the left edge, between white edge lines and a curving grey metal guard rail with green grass beyond it; a white-striped V-shaped gore between it and the main road. At the right FOUR grey lanes with white straight arrows, separated by white dashed lines and a yellow line, running straight ahead; to the right a white edge line, a grey barrier and a wide blue river with a long grey bridge far away; a low city skyline and a blue sky. EXACTLY two blank sign boards side by side at the upper centre, touching each other, no other board; NO pole, post or gantry. ', _GREEN_B),
    # v393 묶음
    'cgj1': ('A city expressway junction seen from slightly above. In the foreground: at the left TWO grey lanes with white straight arrows, separated by a white dashed line, then a pair of solid white lines; at the right ONE wide green lane with a white right-bending arrow that runs straight up and slightly right beside a white-striped gore with a short white concrete barrier end, toward the sign boards; beyond it two grey lanes with white edge lines curving away to the right past a curved grey metal guard rail and leafy green trees. On the left a smooth green grass slope above a low grey concrete wall; a pale grey bridge railing far away; a blue sky. EXACTLY two blank sign boards side by side at the upper right half, touching each other, no other board; NO pole, post or gantry. ', _GREEN_B),
    'jsb1': ('A riverside city expressway seen from slightly above. In the foreground FIVE lanes: at the left FOUR grey lanes with white straight and slightly left-bearing arrows, separated by white dashed lines, curving gently to the left; at the far right ONE green lane with a white straight arrow, separated from them by a pair of solid white lines, running straight up and then bending to the RIGHT. On the left a long grey concrete retaining wall with green grass, above it a huge grey concrete elevated road with square pillars and a glass building behind; on the right a tall grey concrete noise wall; a blue sky. NO trees, bushes or shrubs anywhere in the picture: only flat grass strips. EXACTLY two blank sign boards side by side at the upper right, touching each other, no other board; NO pole, post or gantry. ', _GREEN_B),
    'gyn2': ('A bridge-end expressway split seen from slightly above. In the foreground: at the left ONE grey lane with a white straight arrow that curves to the LEFT along a white concrete barrier wall; at the right ONE wide green lane with a white straight arrow running straight ahead, separated from the grey lane by a white dashed line, with a grey lane and white edge line beyond it and a low grey concrete wall. A small yellow-and-black striped crash cushion at the split point far ahead. On the left white apartment towers and a brown embankment; on the right beyond the wall a wide blue river and green hills; a tall grey street lamp at the right; a blue sky. EXACTLY two blank sign boards side by side at the upper centre, with a small gap between them, no other board; NO pole, post or gantry. ', _GREEN_B),
    'sci1': ('A straight expressway exit seen from slightly above. In the foreground: at the left TWO grey lanes with white straight and slightly right-bearing arrows, separated by a white dashed line, with a solid yellow centre line at the far left; at the right ONE green lane with a white right-curving arrow, separated by a pair of white lines, running straight up and slightly right beside a narrow white-striped gore; beyond it a white edge line, a grey metal guard rail and wide green grass. On the left a grey guard rail and the opposite carriageway; a low grey concrete overpass far away and dense green wooded hills under a blue sky. EXACTLY ONE blank sign board at the upper centre, no other board; NO pole, post or gantry. ', _GREEN_B),
    'npg1': ('An expressway exit under an overpass seen from slightly above. In the foreground: at the left TWO grey lanes with white straight and slightly right-bearing arrows, separated by a white dashed line, curving gently to the left; at the right ONE green lane with a white right-bending arrow, separated by a white dashed line, that runs straight up and then bends to the RIGHT and away; beyond it a grey shoulder and a grey metal guard rail. On the far left the opposite carriageway behind a grey guard rail. The whole view is framed by a dark grey concrete overpass: a thick beam across the top and grey concrete walls at both sides; beyond it green grass hills, a low grey bridge far away and a blue sky. EXACTLY ONE blank sign board at the upper centre, hanging under the overpass beam, no other board; NO pole, post or gantry. ', _GREEN_B),
    'sgj1': ('A wide expressway junction seen from slightly above. In the foreground FIVE lanes: at the left FOUR grey lanes with white straight and slightly left-bearing arrows, separated by white dashed lines, running straight ahead; at the far right ONE green lane with a white right-bending arrow, separated from them by a white-striped gore, running straight up and then bending to the RIGHT and away; beyond it a grey lane, a white edge line, a grey metal guard rail and green grass. On the far left a grey concrete barrier with a pale blue stripe and the opposite carriageway curving to the left; far away low white apartment towers, a long grey noise wall and green grass under a blue sky. NO trees, bushes or shrubs. EXACTLY ONE blank sign board at the upper right, no other board; NO pole, post or gantry. ', _GREEN_B),
    'jjb1': ('An expressway junction on a viaduct seen from slightly above. In the foreground: at the left TWO grey lanes with white straight arrows, separated by a white dashed line, curving gently to the left; at the right ONE green lane with a white straight arrow, separated from them by a white-striped gore with a short white concrete barrier end, running straight up and slightly to the RIGHT; beyond it a white edge line and a grey lane. On the far left a grey road and a low grey concrete wall; on the right a tall smooth grey concrete wall and dense green trees; wooded green hills far away under a blue sky. NO buildings, apartment towers, houses or towns anywhere in the picture: only hills, trees and grass. EXACTLY two blank sign boards side by side at the upper centre, touching each other, no other board; NO pole, post or gantry. ', _GREEN_B),
    'grb1': ('A straight expressway exit in open country seen from slightly above. In the foreground: at the left TWO grey lanes with white straight arrows, separated by a white dashed line; at the right ONE green lane with a white straight arrow, separated from them by a pair of white lines, running straight up and far ahead bending slightly to the RIGHT; beyond it a white edge line, a grey metal guard rail, green grass and a curved grey connecting road. On the far left a LOW FLAT light-brown concrete median strip (NOT a tall wall, flush with the road) and the opposite carriageway; rolling green wooded mountains far away under a blue sky. NO buildings, apartment towers, houses or towns anywhere in the picture: only hills, trees and grass. EXACTLY ONE blank sign board at the upper right, no other board; NO pole, post or gantry. ', _GREEN_B),
    'msi1': ('A wide expressway exit seen from slightly above. In the foreground SIX lanes: at the left FIVE grey lanes with white straight arrows, separated by white dashed lines and one white ladder-striped line, running straight ahead; at the far right ONE green lane with a white straight arrow, separated from them by a white-striped gore, running straight up and then bending to the RIGHT and away. On the far left a grey concrete barrier with a pale blue stripe and the opposite carriageway; on the right a curved elevated ramp on round white concrete pillars over green grass; a big dark green forested mountain behind under a blue sky. NO trees in front of the mountain. NO buildings, apartment towers, houses or towns anywhere in the picture: only hills, trees and grass. EXACTLY ONE blank sign board at the upper centre, no other board; NO pole, post or gantry. ', _GREEN_B),
    # v397 묶음 (2026-12-22d 낮)
    'bsa1': ('A straight national-road exit in open country seen from slightly above. In the foreground FOUR lanes: at the left THREE grey lanes with white straight arrows, separated by white dashed lines, running straight ahead; at the far right ONE green lane with a white straight arrow, separated from them by a white chevron-striped gore, running straight up and slightly to the right. On the far left a grey concrete median barrier and the opposite carriageway with white dashes; on the right a grey metal guard rail and a wide green grass field; low green wooded mountains far away under a blue sky. NO buildings, apartment towers, houses or towns anywhere in the picture: only hills, trees and grass. EXACTLY ONE blank sign board at the upper centre, no other board; NO pole, post or gantry. ', _GREEN_B),
    'bsa2': ('A national-road fork seen from slightly above. In the foreground TWO lanes divided by a solid white line: at the left ONE grey lane with a white straight arrow curving gently to the LEFT into a wide grey road; at the right ONE green lane with a white straight arrow running straight up and then bending to the RIGHT and away. Beyond the green lane a white edge line, a narrow grey shoulder, a grey metal guard rail and a green grass slope; far behind dark green trees with ONE long low white building on the left and a small low building on the far right. EXACTLY ONE long blank sign board across the upper centre, no other board; NO pole, post or gantry. ', _GREEN_B),
    'gpk1': ('An expressway interchange fork seen from slightly above. In the foreground TWO lanes divided by a white dashed line: at the left ONE grey lane with a white straight arrow curving to the LEFT; at the right ONE green lane with a white right-turn arrow, separated from the left road far ahead by a white chevron-striped gore, running up and then bending to the RIGHT. On both sides grey metal guard rails and green grass of the interchange, on the far left a curved grey ramp and a low elevated road; far behind on both sides rows of low white office buildings under a blue sky. EXACTLY two blank sign boards side by side at the upper centre, no third board; NO pole, post or gantry. ', _GREEN_B),
    'jyr2': ('An expressway fork seen from slightly above. In the foreground TWO lanes: at the LEFT ONE green lane with a white straight arrow running straight ahead and slightly to the LEFT; at the right, beyond a white chevron-striped gore, ONE grey lane with a white right-turn arrow bending to the RIGHT. On the left a grey metal guard rail, green grass and the opposite expressway with guard rails; on the right a grey guard rail and green grass; far away on the left low white office buildings under a blue sky. EXACTLY two blank sign boards side by side at the upper centre, no third board; NO pole, post or gantry. ', _GREEN_B),
    'dgy1': ('An expressway interchange seen from slightly above. In the foreground THREE lanes: at the LEFT TWO green lanes side by side, divided by a white dashed line, each with a white straight arrow, running straight up and bending slightly to the LEFT far ahead; at the right, beyond a white double dotted line, ONE grey lane with a white right-turn arrow bending to the RIGHT. On the far left a LOW FLAT grey median strip with a thin teal stripe (NOT a tall wall) and the opposite expressway lanes; on the right a grey metal guard rail and bright green grass; far behind dark green forested hills under a blue sky. NO buildings, apartment towers, houses or towns anywhere in the picture: only hills, trees and grass. EXACTLY two blank sign boards side by side at the upper centre, no third board; NO pole, post or gantry. ', _GREEN_B),
    'mhx1': ('An expressway exit seen from slightly above. In the foreground FIVE lanes: at the left THREE grey lanes with white straight arrows running straight ahead (white dashed lines); then a white chevron-striped gore; right of it ONE green lane with a white straight arrow running up and then bending to the RIGHT onto an exit ramp; at the far right ONE grey lane with a white straight arrow. On the far left a LOW FLAT grey median strip (NOT a tall wall) and the opposite expressway; on the right a low grey concrete wall and a dark metal fence; behind bright green grass slopes and a dark green forested hill under a blue sky. NO buildings, apartment towers, houses or towns anywhere in the picture: only hills, trees and grass. EXACTLY two blank sign boards side by side at the upper centre, no third board; NO pole, post or gantry. ', _GREEN_B),
    'gpx1': ('A wide expressway exit seen from slightly above. In the foreground SIX lanes: FIVE grey lanes with white straight arrows running straight ahead (white dashed lines); at the FAR RIGHT ONE green lane with a white straight arrow running up and then bending widely to the RIGHT onto an exit ramp, beyond a white chevron-striped gore. On the far left a LOW FLAT beige median strip with a teal stripe (NOT a tall wall) and the opposite expressway; on the right grey metal guard rails and bright green grass; far behind low hills and a few small white buildings under a blue sky. EXACTLY two blank sign boards side by side at the upper centre, no third board; NO pole, post or gantry. ', _GREEN_B),
    'ysb1': ('An expressway fork seen from slightly above. In the foreground FOUR lanes: at the LEFT TWO green lanes divided by a white dashed line, each with a white straight arrow, running diagonally straight up; at the right, beyond a white chevron-striped gore, TWO grey lanes with white straight arrows running straight ahead. On the far left a clear glass noise barrier and an elevated road beyond it, and ONE tall cream-white apartment tower in the left foreground; on the right bright green grass and far behind a few white apartment towers and green hills under a blue sky. EXACTLY two blank sign boards side by side at the upper centre, no third board; NO pole, post or gantry. ', _GREEN_B),
    'ycn1': ('An expressway exit seen from slightly above. In the foreground THREE lanes: at the left TWO grey lanes with white straight arrows running straight ahead (white dashed line between them); at the RIGHT, beyond a white dashed line, ONE green lane with a white right-turn arrow running straight up and then bending widely to the RIGHT onto an exit ramp, right of a white chevron-striped gore far ahead. On the far left a solid YELLOW line, a grey metal guard rail and beyond it the opposite road and a curved ramp; on the right a solid white edge line, a grey metal guard rail and bright green grass; far behind dark green forested hills under a light blue sky with a few white clouds. NO buildings, apartment towers, houses or towns anywhere in the picture: only hills, trees and grass. EXACTLY ONE blank sign board at the upper centre, no second board; NO pole, post or gantry. ', _GREEN_B),
    'nps1': ('A road fork seen from slightly above. In the foreground TWO lanes: at the LEFT ONE grey lane with a white straight arrow running up and bending slightly to the LEFT; at the RIGHT, beyond a white dashed line and a narrow white chevron-striped gore, ONE green lane with a white straight arrow running straight up and then bending widely to the RIGHT. On the far left there is NO wall and NO raised concrete barrier at all: left of the grey lane a solid white edge line, then a wide FLAT light-grey paved strip lying at road level with a thin green painted stripe along it, then a low thin metal guard rail and the opposite road beyond; on the right a solid white edge line, a low grey concrete wall and bright green grass; behind on the left a dark green forested hill under a light blue sky. NO buildings, apartment towers, houses or towns anywhere in the picture: only hills, trees and grass. EXACTLY one wide blank sign board split into two panels side by side at the upper centre; NO pole, post or gantry. ', _GREEN_B),
    'ghj2': ('A riverside urban expressway seen from slightly above. In the foreground on our side TWO lanes: at the left ONE grey lane with a white straight arrow running straight ahead; at the RIGHT, beyond a white dashed line, ONE green lane with a white straight arrow running straight up and far ahead splitting off to the right of a small white chevron-striped gore. Left of our lanes a YELLOW double centre line that wiggles slightly, and beyond it THREE grey lanes of the opposite direction with white dashed lines; far left behind them tall grey-white apartment towers and a noise barrier; on the right a grey concrete guard rail and beyond it a wide blue river, a long concrete bridge on pillars and green hills under a light blue sky. TWO small blank sign boards stacked one above the other at the upper centre, no third board; NO pole, post or gantry. ', _GREEN_B),
    'shg1': ('A city arterial road seen from slightly above. In the foreground on our side THREE lanes: at the left TWO grey lanes with white straight arrows running straight ahead (white dashed line between them); at the RIGHT, beyond a YELLOW dashed line, ONE green lane with a white right-turn arrow running up and then bending widely to the RIGHT, right of a yellow-striped gore. On the left a YELLOW double centre line and beyond it FOUR grey lanes of the opposite direction with white dashed lines; right of the green lane a solid yellow edge line and a grey paved sidewalk; both sides dense green trees, far behind a row of cream-white apartment buildings under a light blue sky. EXACTLY two blank sign boards at the upper centre, a small one at the left and a large one at the right, no third board; NO pole, post or gantry. ', _GREEN_B),
    'djk1': ('A riverside expressway exit seen from slightly above. In the foreground FIVE lanes: at the left FOUR grey lanes with white straight arrows that all curve together to the LEFT behind a green grass slope; at the RIGHT, beyond one solid white line and right beside it a second white line that is SOLID far ahead but DASHED (short separate white dashes) in the lower half of the picture, ONE green lane with clean edges (no white line touching the green paint) and a white right-turn arrow running up to the left and then bending widely to the RIGHT. On the far left and on the far right low grey metal guard rails with bright green grass behind them; at the back a strip of green bushes, a pale river and ONE long low grey concrete bridge on two pillars across the whole width under a clear light blue sky. NO buildings and no towers. EXACTLY ONE large blank sign board at the upper right, no second board; NO pole, post or gantry. ', _GREEN_B),
    'yhr2': ('An expressway interchange road seen from slightly above. In the foreground THREE lanes: at the left TWO grey lanes with white straight arrows running straight ahead (white dashed line between them); at the RIGHT, beyond a white dashed line, ONE green lane with a white hooked right-turn arrow that bends sharply to the RIGHT below a white chevron-striped gore. On the far left a solid white edge line, a low grey metal double guard rail with a thin grass strip and beyond it the opposite road; on the right behind the gore a flat bright green grass field; on the lower right edge a low grey guard rail; at the horizon only a thin line of low green trees under a wide clear light blue sky. NO buildings, towers, houses, hills or walls anywhere. EXACTLY ONE large blank sign board at the upper right, no second board; NO pole, post or gantry. ', _GREEN_B),
    'yhr3': ('An expressway ramp road seen from slightly above. In the foreground THREE lanes: at the left TWO grey lanes with white straight arrows running straight ahead (white dashed line between them); at the RIGHT, beyond a white dashed line and a small white chevron-striped gore far ahead, ONE green lane with a white right-turn arrow running straight up and splitting off to the right. On the left a solid YELLOW edge line, a triangle of bright green grass, a grey metal guard rail and beyond it a wide grey expressway with white dashed lines; on the right a solid YELLOW edge line, a low grey concrete wall and a wide smooth bright green grass slope; far behind dark green forested hills under a light blue sky. NO buildings, apartment towers or houses anywhere. EXACTLY two blank sign boards side by side at the upper centre, no third board; NO pole, post or gantry. ', _GREEN_B),
    'kpg1': ('A riverside urban expressway seen from slightly above. In the foreground THREE lanes: at the left TWO grey lanes with white straight arrows running straight ahead (white dashed line between them), passing left of a small pointed grass island with a white striped tip; at the RIGHT, beyond a white dashed line, ONE narrow green lane with a white straight arrow running diagonally up to the LEFT and passing right of that grass island. On the far left a solid YELLOW line with yellow diagonal hatching on the road, a grey metal guard rail and beyond it the opposite road, bright green grass and a light-grey noise barrier; on the right a white chevron-striped gore, a curved grey ramp with a yellow edge line, grey guard rails and bright green grass; far right behind the trees ONE blue-grey glass office building under a light blue sky; NO apartment towers, NO other buildings and NO hills anywhere else, only a line of trees; the dark asphalt is clean, without specks or marks beside the yellow line. EXACTLY ONE wide blank sign board at the upper centre, no second board; NO pole, post or gantry. ', _GREEN_B),
    'ssj3': ('An urban expressway fork seen from slightly above. In the foreground FOUR lanes: at the LEFT ONE green lane with a white arrow running up to the right and far ahead under a bridge; right of it, beyond a white dashed line and a white striped gore, ONE grey lane with a white arrow leaning right; further right, beyond a double solid white line, TWO grey lanes with white arrows leaning left (white dashed line between them). On the left of the green lane a wide band of FLAT white chevron road markings painted on the asphalt and beyond it the opposite road; both sides low pale-green metal guard rails and dense green trees; far behind ONE dull-red steel girder bridge across the road and dark green hills under a light blue sky. EXACTLY two blank sign boards at the upper centre, no third board; NO pole, post or gantry. ', _GREEN_B),
    'dyg1': ('A countryside expressway junction ramp seen from slightly above. In the foreground TWO lanes: at the left ONE grey lane with a white straight arrow running straight ahead under a low concrete overpass; at the RIGHT, beyond a white dashed line, ONE wide green lane with a white right-turn arrow that bends widely to the RIGHT, right of a white striped gore, and disappears behind a curved grey concrete wall. On the far left a low grey concrete median wall and beyond it the opposite road with white dashed lines; bright green grass slopes on both sides, dark green forested hills behind under a light blue sky. NO buildings, apartment towers or houses anywhere. EXACTLY two blank sign boards side by side at the upper centre, no third board; NO pole, post or gantry. ', _GREEN_B),
    'njg1': ('A city-edge arterial road seen from slightly above. In the foreground FIVE lanes: at the left TWO green lanes with white straight arrows running diagonally up to the right (a dark strip with white dashes between them); in the middle, beyond a white dashed line, TWO grey lanes with white straight arrows (white dashed line between them); at the right, beyond a white striped gore, ONE grey lane with a white right-turn arrow bending to the right. On the left a thin YELLOW edge line, a grey metal guard rail and beyond it a curved elevated grey road; on the right a white and yellow edge line, a grey fence and green bushes; right of the sign board TWO TALL beige-and-orange apartment towers with many small windows stand close to the road and fill the right side of the sky down to the road level, and in front of them at the far right ONE small three-storey grey building with one dull-red wall panel (NOT a big warehouse, NOT a blank wall); at the back left low green hills under a light blue sky. EXACTLY ONE large blank sign board at the upper centre, no second board; NO pole, post or gantry. ', _GREEN_B),
    'gil2': ('A wide urban expressway fork seen from slightly above. In the foreground SIX lanes: at the LEFT TWO green lanes with white straight arrows running diagonally up to the right and straight on far ahead (a dark strip with white dashes between them); right of them, beyond a white dashed line, TWO grey lanes with white straight arrows (white dashed line between them); further right, beyond a pair of parallel white lines (the LEFT one of the pair is DASHED with clear gaps, the RIGHT one is SOLID; never two solid lines) and a white striped gore far ahead, TWO grey lanes with white arrows that curve away to the RIGHT. On the far left a white edge line, a low grey concrete median wall and beyond it a wide opposite road with white dashed lines; on the right a grey metal guard rail, bright green grass and a round green tree; at the horizon a line of dark green trees under a wide clear light blue sky. NO buildings, towers or houses. EXACTLY two blank sign boards side by side at the upper right, no third board and no small far-away boards; NO pole, post, lamp or gantry. ', _GREEN_B),
    'ssb2': ('A city ramp fork on a green hillside seen from slightly above. In the foreground TWO lanes: at the LEFT ONE wide grey lane with a white left-turn arrow that curves widely to the LEFT behind a grass verge; at the RIGHT, beyond a white dashed line and right of a white striped gore, ONE wide green lane with a white straight arrow running diagonally up to the LEFT and then bending gently to the right far ahead. Solid white edge lines and light-grey concrete kerbs on both sides; bright green grass and leafy green bushes on both sides; at the back left ONE long low grey bridge with a dull orange side girder on two pillars, behind it only hazy blue hills under a light blue sky. NO river, NO water, NO buildings, towers or houses, NO road cones and NO small signs. EXACTLY two blank sign boards side by side at the upper centre, no third board; NO pole, post, lamp or gantry. ', _GREEN_B),
    'yca1': ('A riverside expressway exit seen from slightly above. In the foreground FIVE lanes: at the left FOUR grey lanes with white straight arrows running straight ahead (white dashed lines between them); at the RIGHT, beyond a white dashed line and right of a small white striped gore far ahead, ONE green lane with a white right-turn arrow running diagonally up to the LEFT and then bending slightly to the right. On the left a solid YELLOW edge line, a narrow grass island with a light kerb and thin posts, and beyond it the opposite road with white dashed lines and a wide green grass slope; on the right a solid white edge line, a light-grey metal guard rail and beyond it a wide calm dark-blue river; far behind on the left a row of cream-white apartment buildings, far right a low dark green hill line under a light blue sky. EXACTLY ONE large blank sign board at the upper centre, no second board; NO pole, post or gantry. ', _GREEN_B),
    'kpg2': ('A riverside urban expressway seen from slightly above. In the foreground THREE lanes: at the left TWO grey lanes with white straight arrows running straight ahead (white dashed line between them), passing left of a small pointed grass island with a white striped tip; at the RIGHT, beyond a white dashed line, ONE green lane with a white right-turn arrow running up to the left and then bending sharply to the RIGHT below a white chevron-striped gore. On the far left a solid YELLOW line with yellow diagonal hatching on the road, a grey metal guard rail and beyond it the opposite road, bright green grass and a light-grey noise barrier; on the right of the green lane a curved YELLOW edge line, a grey guard rail and bright green grass; far right behind the trees ONE blue-grey glass office building under a light blue sky; NO apartment towers, NO other buildings and NO hills anywhere else, only a line of trees; the dark asphalt is clean, without specks or marks beside the yellow line. EXACTLY ONE wide blank sign board at the upper centre, no second board; NO pole, post or gantry. ', _GREEN_B),
    'grn1': ('A countryside expressway exit seen from slightly above. In the foreground THREE lanes: at the left TWO grey lanes with white straight arrows running straight ahead (white dashed line between them); at the RIGHT, beyond a white dashed line beside a solid white line and right of a white chevron-striped gore, ONE green lane with a white right-turn arrow running diagonally up to the LEFT and then bending widely to the RIGHT onto an exit ramp. On the far left a solid white edge line, a low light-grey concrete median wall with ONE thin teal-blue stripe along it and beyond it the opposite road with white dashed lines and bright green grass; on the right a solid white edge line, a light-grey kerb and a curved translucent grey-green noise fence with bright green grass; far behind dark green forested hills under a light blue sky. NO buildings, apartment towers or houses anywhere. EXACTLY ONE large blank sign board at the upper centre, no second board; NO pole, post or gantry. ', _GREEN_B),
    'grn2': ('A countryside interchange road fork seen from slightly above. In the foreground TWO lanes: at the left ONE grey lane with a white straight arrow running straight ahead; at the RIGHT, beyond a thick white dashed line and right of a large white-striped gore, ONE wide green lane with a white right-turn arrow running straight up and then bending widely to the RIGHT onto a ramp. On the left a solid white edge line, a LOW FLAT beige-grey concrete median strip (NOT a tall wall) and beyond it the opposite road with white dashed lines, a low grey wall with ONE thin green stripe and green bushes; on the right a solid white edge line and a curved grey metal guard rail with bright green grass; far behind low dark green forested hills under a light blue sky. NO buildings, apartment towers or houses anywhere. EXACTLY two blank sign boards side by side at the upper centre, no third board; NO pole, post or gantry. ', _GREEN_B),
    'ims1': ('A countryside dual carriageway exit seen from slightly above. In the foreground THREE lanes: at the left TWO grey lanes with white straight arrows running straight ahead (white dashed line between them); at the RIGHT, beyond a pair of parallel white lines (the LEFT one of the pair is DASHED with clear gaps, the RIGHT one is SOLID; never two solid lines), ONE green lane with a white right-turn arrow running diagonally up to the LEFT and then turning sharply to the RIGHT behind a grey guard rail. On the left a solid YELLOW edge line, a light-grey metal guard fence and beyond it the opposite road with white dashed lines; on the right a solid white edge line, a grey metal guard rail and bright green grass fields; far behind dark green forested hills under a light blue sky. NO buildings, apartment towers or houses anywhere. EXACTLY ONE large blank sign board at the upper centre, no second board; NO pole, post or gantry. ', _GREEN_B),
    'hni1': ('An expressway ramp fork seen from slightly above. In the foreground TWO lanes: at the LEFT ONE wide green lane with a white left-turn arrow running straight up and then bending widely to the LEFT behind a grey guard rail; at the RIGHT, beyond a white dashed line and a small white striped gore, ONE wide grey lane with a white right-turn arrow that curves away to the RIGHT. Solid white edge lines and grey metal guard rails with bright green grass on both sides, one more grey guard rail across the back; behind it a wide dark green forested hill under a light blue sky. NO buildings, apartment towers or houses anywhere. EXACTLY two blank sign boards side by side at the upper centre, no third board; NO pole, post or gantry. ', _GREEN_B),
    'gju1': ('An expressway ramp fork seen from slightly above. In the foreground TWO lanes: at the LEFT ONE green lane with a white straight arrow running up to the right, narrowing far ahead and merging onto the expressway behind; at the RIGHT, beyond TWO parallel white dashed lines that end at a small white striped gore, ONE wide grey lane with a white right-turn arrow that curves away to the RIGHT. On the left a solid white edge line, a LOW concrete barrier painted with wide alternating BLACK and TAN stripes and beyond it a wide grey expressway with white dashed lines; on the right a solid white edge line, a curved grey metal guard rail and bright green grass; at the back left a big dark green forested hill, at the right low forested hills under a light blue sky. NO buildings, apartment towers or houses anywhere. EXACTLY two blank sign boards side by side at the upper centre, no third board; NO pole, post or gantry. ', _GREEN_B),
    'gpo1': ('An expressway ramp fork seen from slightly above. In the foreground TWO lanes: at the LEFT ONE wide green lane with a white left-turn arrow running straight up and then bending widely to the LEFT behind a steep bright green grass slope; at the RIGHT, beyond a white dashed line and a pointed white striped gore, ONE wide grey lane with a white right-turn arrow that curves away to the RIGHT. Solid white edge lines and grey metal guard rails with bright green grass on both sides, low grey guard rails in a V shape behind the gore; far behind flat green fields and a low line of blue-green hills under a light blue sky. NO buildings, apartment towers or houses anywhere. EXACTLY two blank sign boards side by side at the upper centre, no third board; NO pole, post or gantry. ', _GREEN_B),
    'sas1': ('An expressway exit seen from slightly above. In the foreground FOUR lanes: at the left TWO grey lanes with white straight arrows running straight ahead (white dashed line between them); at the RIGHT, beyond a white dashed line and right of a pointed white chevron-striped gore, TWO green lanes with white right-turn arrows running up side by side and leaving onto an exit ramp (a dark strip with white dashes between them). On the left a solid white edge line, a long light-grey metal guard rail and beyond it the wide opposite road with white dashed lines and green bushes; on the right a solid white edge line, a low light-grey concrete wall and tall leafy green trees; far behind low dark green forested hills under a light blue sky. NO buildings, apartment towers or houses anywhere. EXACTLY ONE large blank sign board at the upper centre, no second board; NO pole, post or gantry. ', _GREEN_B),
    'gsn1': ('A road leading to an expressway toll gate seen from slightly above. In the foreground TWO lanes: at the LEFT ONE green lane with a white straight arrow running straight ahead; at the RIGHT, beyond a white dashed line, ONE wide grey lane with a white right-turn arrow, opening on the right into a side road with thin white dashed lines that turns away to the RIGHT. On the left a solid white edge line, a light-grey metal guard rail and beyond it the opposite road with white dashed lines and, far away, THREE short thin light-grey concrete pillars; on the right a thick curved light-grey metal guard rail on a concrete base and bright green grass; far behind bright green meadows, a thin strip of pale blue lake and dark green forested hills under a light blue sky. The distant road ahead is empty: NO vehicles, NO barrels, NO toll roof. NO buildings, apartment towers or houses anywhere. EXACTLY ONE large blank sign board at the upper centre, no second board; NO pole, post or gantry. ', _GREEN_B),
    'bgy1': ('A countryside expressway exit seen from slightly above. In the foreground THREE lanes: at the left TWO grey lanes with white straight arrows running straight ahead (white dashed line between them); at the RIGHT, beyond a white dashed line beside a solid white line and right of a white chevron-striped gore, ONE green lane with a white right-turn arrow running diagonally up to the LEFT and then bending widely to the RIGHT onto an exit ramp. On the far left a solid white edge line, a low light-grey concrete median wall with ONE teal-blue stripe along it and beyond it the opposite road with white dashed lines and bright green grass; on the right a solid white edge line, a light-grey kerb and a curved translucent grey-green noise fence with bright green grass; far behind dark green forested hills under a light blue sky. NO buildings, apartment towers or houses anywhere. EXACTLY ONE large blank sign board at the upper centre, no second board; NO pole, post or gantry. ', _GREEN_B),
    'bgy2': ('A countryside interchange road fork seen from slightly above. In the foreground TWO lanes: at the left ONE wide grey lane with a white straight arrow running up and sweeping gently to the RIGHT far ahead; at the RIGHT, beyond a white dashed line and right of a pointed white-striped gore, ONE wide green lane with a white straight arrow running straight up and then bending widely to the RIGHT onto a ramp. On the left a solid white edge line, a grey metal guard rail and beyond it a wide opposite road with white dashed lines and a low beige-grey wall; on the right a solid white edge line, a low light-grey kerb and smooth bright green grass (no guard rail there); far behind dark blue-green forested mountains under a light blue sky. NO buildings, apartment towers or houses anywhere. EXACTLY two blank sign boards side by side at the upper centre, no third board; NO pole, post or gantry. ', _GREEN_B),
    'bgy3': ('An expressway ramp fork seen from slightly above. In the foreground TWO lanes: at the LEFT ONE green lane with a white straight arrow running up to the right, straight into the distance and narrowing far ahead; at the RIGHT, beyond a thick white dashed line and a white striped gore, ONE wide grey lane with a white right-turn arrow that curves away to the RIGHT. On the left a solid white edge line, a LOW FLAT grey concrete median strip and beyond it the opposite road with white dashed lines; at the back left a plain light-grey concrete road bridge with a dark green beam crossing behind a bright green grass slope; on the right a solid white edge line and a thick curved plain grey concrete wall with bright green grass behind it; far behind dark green forested hills under a pale blue sky. NO buildings, apartment towers or houses anywhere. EXACTLY two blank sign boards side by side at the upper centre, no third board; NO pole, post or gantry. ', _GREEN_B),
    'hci1': ('A countryside expressway exit seen from slightly above. In the foreground THREE lanes: at the left TWO grey lanes with white straight arrows running ahead and sweeping gently to the RIGHT far away (white dashed line between them); at the RIGHT, beyond a pair of parallel white lines (the LEFT one of the pair is a row of SHORT DASHES with clear gaps, the RIGHT one is SOLID; never two solid lines), ONE green lane with a white right-turn arrow running diagonally up to the LEFT and then bending to the RIGHT onto an exit ramp. On the far left a solid white edge line, a low light-grey concrete median wall with ONE thin teal stripe along it and beyond it the wide opposite road with white dashed lines; on the right a solid white edge line, a grey metal guard rail and smooth bright green grass; far behind dark green forest and low dark hills under a light blue sky. NO buildings, apartment towers or houses anywhere. EXACTLY ONE large blank sign board at the upper centre, no second board; NO pole, post or gantry. ', _GREEN_B),
    'djn1': ('An expressway exit between forested hills seen from slightly above. In the foreground FOUR lanes: at the left THREE grey lanes with white straight arrows running straight ahead (white dashed lines between them); at the RIGHT, beyond a row of THICK white dashes and right of a narrow gore with clean evenly spaced straight white cross stripes, ONE green lane with a white straight arrow running diagonally up to the LEFT onto an exit ramp and going over a small crest out of sight between two grey guard rails (no rubble, no end wall). On the left a solid white edge line, a LOW FLAT plain grey concrete median and beyond it the opposite road with white lines and a grey guard rail; on the right a solid white edge line and a long light-grey metal guard rail; on both sides dense dark green forested hillsides right behind the guard rails, a far blue hill at the left under a light blue sky. NO buildings, apartment towers or houses anywhere. EXACTLY two blank sign boards side by side at the upper centre, no third board; NO pole, post or gantry. ', _GREEN_B),
    'smj1': ('An expressway junction fork seen from slightly above. In the foreground THREE lanes: at the LEFT TWO wide green lanes side by side (the left one with a white straight arrow, the right one with a white left-turn arrow, a dark strip with white dashes between them) running up and then bending widely together to the LEFT; at the RIGHT, beyond a white dashed line and a white striped gore, ONE grey lane with a white straight arrow running up to the LEFT between white edge lines that carry a row of short white comb-like ticks. On the left a solid white edge line, a curved grey metal guard rail and smooth bright green grass; on the right a solid white edge line, a long grey metal guard rail, dark green forest and at the far right a plain grey concrete retaining wall topped by a tall translucent grey-teal noise barrier panel; far behind dark green forested hills under a light blue sky. NO buildings, apartment towers or houses anywhere. EXACTLY two blank sign boards side by side at the upper centre, no third board; NO pole, post or gantry. ', _GREEN_B),
    'ssg1': ('An expressway junction exit seen from slightly above. In the foreground FOUR lanes: at the left THREE grey lanes with white straight arrows running straight ahead (white dashed lines between them); at the RIGHT, beyond a white dashed line beside a solid white line and right of a long narrow white ladder-striped gore, ONE green lane with a white straight arrow running diagonally up to the LEFT onto an exit ramp beside a grass slope. On the left a solid white edge line, a grey metal guard rail that ends at a low beige concrete median wall, and beyond it the opposite road with white dashed lines; on the right a solid white edge line, a light-grey kerb with a thin grey tube railing and a big smooth bright green grass slope; far behind at the left dark green forested hills under a light blue sky. NO buildings, apartment towers or houses anywhere. EXACTLY two blank sign boards side by side at the upper centre, no third board; NO pole, post or gantry. ', _GREEN_B),
    'gju2': ('An expressway ramp fork passing under a road bridge seen from slightly above. In the foreground TWO lanes: at the left ONE grey lane with a white straight arrow running straight ahead into the distance; at the RIGHT, beyond a white dashed line beside a solid white line and right of a white striped gore, ONE wide green lane with a white right-turn arrow running straight up and then bending widely to the RIGHT onto a ramp. Across the whole TOP of the picture the flat plain grey underside of a concrete bridge, with one grey concrete bridge pillar at the far RIGHT edge. On the left a solid white edge line, a low grey concrete kerb, a strip of green grass and beyond it another road with white lines and guard rails; on the right a solid white edge line and a curved grey metal guard rail with bright green grass; far behind dark green forest under a light blue sky. NO buildings, apartment towers or houses anywhere. EXACTLY two blank sign boards side by side at the upper centre, no third board; NO pole, post or gantry. ', _GREEN_B),
    'sjj1': ('A city road beside an elevated road seen from slightly above. In the foreground THREE lanes: at the left TWO grey lanes with white straight arrows running straight ahead (white dashed line between them); at the RIGHT, beyond a white dashed line, ONE green lane with a white right-turn arrow running up and then bending widely to the RIGHT between solid YELLOW edge lines. At the upper left the grey concrete side wall and piers of an elevated road with ONE blue steel girder under its deck; below it on the left a yellow-hatched strip with small grey bollards and a solid yellow edge line; on the right a solid YELLOW edge line, a pale grey tiled sidewalk and smooth bright green grass; far behind a grey railing, a plain brown brick low building and a tan road bridge under a light blue sky. NO apartment towers or houses anywhere. EXACTLY ONE large blank sign board at the upper centre, no second board; NO pole, post or gantry. ', _BLUE_B),
    'hni2': ('A wide city expressway entrance seen from slightly above. In the foreground FIVE lanes: at the left THREE grey lanes with white straight arrows running straight ahead (white dashed lines between them); at the RIGHT, beyond a white dashed line beside a solid white line and right of a narrow white-striped gore, TWO green lanes side by side with white right-turn arrows (a dark strip with white dashes between them) running up to the LEFT onto a ramp. On the left thin yellow centre lines, a low grey guard rail and beyond it a wide opposite road with white dashed lines and a grey concrete wall; on the right a solid white edge line, a grey concrete base and a very tall light-grey ribbed noise barrier wall along the ramp; far behind dark green forested hills under a light blue sky. NO apartment towers or houses anywhere. EXACTLY ONE large blank sign board at the upper centre, no second board; NO pole, post or gantry. ', _BLUE_B),
    'sgk1': ('An expressway junction fork seen from slightly above. In the foreground FOUR lanes: at the LEFT TWO green lanes side by side with white straight arrows (a dark strip with white dashes between them) running up to the right and then curving gently together to the LEFT far ahead; at the RIGHT, beyond solid white lines and a long narrow white ladder-striped gore, TWO grey lanes with white straight arrows running up to the LEFT (white dashed line between them). On the left a solid white edge line, a low light-grey concrete median and beyond it a wide opposite road with white dashed lines; on the right a solid white edge line and long light-grey metal guard rails; on both sides dark green forested hills, far blue mountains under a light blue sky. NO buildings. EXACTLY two blank sign boards side by side at the upper centre, no third board; NO pole, post or gantry. ', _GREEN_B),
    'dyy1': ('A straight rural highway seen from slightly above. In the foreground THREE lanes: at the LEFT ONE green lane with a white straight arrow running up to the right, straight into the distance and narrowing to a point far ahead; in the middle ONE grey lane with a white straight arrow running straight ahead (white dashed line between them); at the RIGHT, beyond a white dashed line beside a solid white line and a white striped gore, ONE grey lane with a white right-turn arrow that curves away to the RIGHT. On the left a solid YELLOW edge line, a flat plain light-grey median strip and beyond it the opposite road with white dashed lines and a yellow edge line, then a guard rail and a row of green roadside trees with one tall street lamp; on the right a light-grey kerb, bright green grass and green trees; ONE small black-and-yellow chevron marker at the tip of the gore; far blue mountains under a light blue sky. NO buildings. EXACTLY ONE large blank sign board at the upper RIGHT, no second board; NO pole, post or gantry. ', _GREEN_B),
    'grk1': ('A suburban highway seen from slightly above. In the foreground FOUR lanes: at the left THREE grey lanes with white straight arrows running straight ahead (white dashed lines between them); at the RIGHT, beyond a solid white line and right of a white-striped gore, ONE green lane with a white straight arrow running diagonally up to the LEFT and then bending widely to the RIGHT onto a ramp. On the left a solid white edge line, a grey metal guard rail with a low grey mesh fence and beyond it the opposite road with white dashed lines; on the right a solid white edge line, a curved light-grey metal guard rail, bright green grass and a few round green bushes; far behind flat green fields and low blue-green hills under a light blue sky. NO buildings. EXACTLY ONE large blank sign board at the upper centre, no second board; NO pole, post or gantry. ', _BLUE_B),
    'gcn1': ('A city expressway exit seen from slightly above. In the foreground THREE lanes: at the left TWO grey lanes with white straight arrows running straight ahead (white dashed line between them); at the RIGHT, beyond a white dashed line beside a solid white line and right of a white-striped gore, ONE wide green lane with a white right-turn arrow running up and then bending widely to the RIGHT onto a ramp. On the left a solid YELLOW edge line, a grey metal guard rail and beyond it a curved ramp road with a white-striped gore; at the back left a plain light-grey concrete road bridge crossing over green grass slopes; on the right a solid white edge line and a curved light-grey metal guard rail with bright green grass. Behind the bridge ONLY a low line of dark green trees and then completely EMPTY light blue sky: no city, no skyline, no white towers, no apartment blocks, no houses. EXACTLY ONE large blank sign board at the upper RIGHT, no second board; NO pole, post or gantry. ', _GREEN_B),
    'gpo2': ('A wide suburban highway seen from slightly above. In the foreground FIVE lanes: at the left FOUR grey lanes with white straight arrows running straight ahead (white dashed lines between them); at the RIGHT, beyond a solid white line with a row of small red-and-white marker posts, ONE green lane with a white straight arrow running up in a gentle S-bend and then turning sharply to the RIGHT onto a ramp far ahead. On the left a thin solid YELLOW edge line, a grey metal guard rail and beyond it a wide opposite road with white dashed lines; on the right a second row of small red-and-white marker posts, a solid white edge line, a light-grey metal guard rail and smooth olive-green grass; far behind a long low pale-green railway viaduct wall across the horizon and low blue hills under a light blue sky. NO apartment towers or houses anywhere. EXACTLY ONE large blank sign board at the upper centre, no second board; NO pole, post or gantry. ', _GREEN_B),
    'usj1': ('An expressway junction exit seen from slightly above. In the foreground THREE lanes: at the left TWO grey lanes with white straight arrows running straight ahead (white dashed line between them); at the RIGHT, beyond a row of white dashes beside a solid white line and right of a white-striped gore, ONE wide green lane with a white straight arrow running up to the LEFT and then bending widely to the RIGHT onto a ramp. On the left a solid white edge line, a low grey guard rail on a plain muted blue-grey concrete base, and beyond it the opposite road with white dashed lines; on the right a solid white edge line, a curved light-grey metal guard rail and a tall noise barrier of large plain pale-blue glass panels on thin grey posts; behind smooth bright green grass mounds and low dark green-grey hills under a light blue sky. NO buildings, NO towers, NO houses anywhere. EXACTLY two blank sign boards side by side at the upper centre, no third board; NO pole, post or gantry. ', _GREEN_B),
    'usj2': ('An expressway junction ramp fork seen from slightly above. In the foreground THREE lanes: at the left TWO grey lanes with white straight arrows running straight ahead, separated by ONE continuous SOLID white line; at the RIGHT, beyond a DOUBLE row of white dashes and right of a white-striped gore, ONE wide green lane with a white straight arrow running up to the LEFT and then bending widely to the RIGHT onto a ramp. On the left a solid white edge line and a long low plain light-beige concrete wall with ONE thin horizontal dark-green painted stripe, beyond it a narrow road and a smooth green grass slope; on the right a solid white edge line, a grey metal guard rail and a plain light-beige concrete wall with green grass behind; far behind dark green forested hills under a light blue sky. NO buildings, NO towers, NO houses anywhere. EXACTLY two blank sign boards side by side at the upper centre, no third board; NO pole, post or gantry. ', _GREEN_B),
    'mjk1': ('A rural expressway interchange seen from slightly above. In the foreground THREE lanes: at the LEFT ONE grey lane with a white straight arrow running straight ahead; in the MIDDLE, right of a white dashed line, ONE wide green lane with a white straight arrow running up and then, far ahead past the tip of the striped gore, bending off to the RIGHT onto a small loop ramp; at the RIGHT, beyond a row of white dashes beside a solid white line and right of a white-striped gore, ONE grey lane with a white right-turn arrow that curves away to the RIGHT. On the left a solid white edge line and a long grey metal guard rail on posts, beyond it the opposite road with white dashed lines and a small curved ramp; on the right a solid white edge line, a light-grey kerb and bright green grass; on both sides dark green forested hills under a light blue sky. NO buildings, NO towers, NO houses anywhere. EXACTLY ONE large blank sign board at the upper centre, no second board; NO pole, post or gantry. ', _GREEN_B),
    'dst1': ('An expressway junction fork seen from slightly above. In the foreground THREE lanes: at the left TWO grey lanes with white straight arrows (white dashed line between them) running ahead and then curving together to the LEFT far ahead; at the RIGHT, beyond a row of small white dashes beside a solid white line, ONE green lane with a white straight arrow running up to the LEFT and then turning sharply to the RIGHT onto a ramp far ahead. On the left a solid white edge line and a low plain light-grey concrete barrier with ONE thin horizontal blue painted stripe, beyond it a wide curving opposite road with white dashed lines; on the right a solid white edge line and a plain light-grey concrete barrier with bright green grass behind; far behind a long low pale-green bridge wall across the horizon, dark green trees and low hills under a light blue sky. NO buildings, NO towers, NO houses anywhere. EXACTLY ONE large blank sign board at the upper centre right, no second board; NO pole, post or gantry. ', _GREEN_B),
    'yjj1': ('A highway junction exit seen from slightly above. In the foreground THREE lanes: at the left TWO grey lanes with white straight arrows running ahead (white dashed line between them) and curving gently to the left far ahead; right of them a row of white dashes beside a solid white line, then an EMPTY plain dark asphalt strip with no arrow; at the RIGHT, right of a white dashed line and of a white-striped triangular gore, ONE wide green lane with a white right-turn arrow running up and then bending widely to the RIGHT onto a ramp. On the left a solid YELLOW edge line, a grey metal guard rail with a low mesh fence and beyond it a wide opposite road with white dashed lines; on the right a solid white edge line, a curved light-grey metal guard rail and smooth bright green grass; behind a plain dark-green steel girder road bridge crossing the whole scene, a big smooth green grass slope at the right and low hills under a light blue sky. NO buildings, NO towers, NO houses anywhere. EXACTLY two blank sign boards side by side at the upper centre, no third board; NO pole, post or gantry. ', _GREEN_B),
    'glj1': ('A mountain expressway junction seen from slightly above. In the foreground THREE lanes: at the LEFT ONE grey lane with a white straight arrow running straight ahead; right of it a white dashed line that far ahead opens into a long narrow white ladder-striped gore; then TWO wide green lanes side by side, each with ONE white straight arrow, running up and gently to the right together, separated by a dark asphalt strip that carries ONE long SOLID white line (short white dashes only far ahead). On the left a solid white edge line and a plain light-grey concrete barrier with dense green bushes and forest rising behind; on the right a solid white edge line, a plain light-grey concrete barrier with a grey metal guard rail, and beyond it a separate grey ramp road coming in with a plain grey wall and a low mesh fence; far behind dark green forest and low blue hills under a light blue sky. NO buildings, NO towers, NO houses anywhere. EXACTLY two blank sign boards side by side at the upper centre, no third board; NO pole, post or gantry. ', _GREEN_B),
    'gli1': ('An expressway exit seen from slightly above. In the foreground THREE lanes: at the left TWO grey lanes with white straight arrows running straight ahead (white dashed line between them); at the RIGHT, beyond a row of white dashes beside a solid white line and right of a white-striped triangular gore, ONE wide green lane with a white straight arrow running up to the LEFT and then bending widely to the RIGHT onto a ramp. On the left a solid white edge line and a long low plain light-grey concrete wall with ONE thin horizontal blue painted stripe, beyond it the opposite road with white dashed lines, a grey guard rail and a smooth green field; on the right a solid white edge line, a dark asphalt shoulder, a curved light-grey metal guard rail and smooth bright green grass; far behind dark green forested hills and a low blue mountain under a light blue sky. NO buildings, NO towers, NO houses anywhere. EXACTLY ONE large blank sign board at the upper centre right, no second board; NO pole, post or gantry. ', _GREEN_B),
    'gli2': ('An expressway ramp fork seen from slightly above. In the foreground TWO lanes: at the LEFT ONE wide grey lane with a white straight arrow running straight ahead; between the lanes ONE row of THICK short white blocks leading to a wide white-striped triangular gore; at the RIGHT of it ONE wide green lane with a white right-turn arrow running up and then bending widely to the RIGHT onto a ramp. On the left a solid white edge line and a flat low plain beige-grey concrete median, beyond it a wide opposite road with white dashed lines and a low plain grey concrete wall with ONE thin horizontal green painted stripe and dark green trees; on the right a solid white edge line, a dark asphalt shoulder, a curved light-grey metal guard rail and smooth bright green grass; behind a smooth green grass field, dark green trees and low blue-grey hills under a light blue sky. NO buildings, NO towers, NO houses anywhere. EXACTLY two blank sign boards side by side at the upper centre, no third board; NO pole, post or gantry. ', _GREEN_B),
    'bgn1': ('An expressway exit seen from slightly above. In the foreground THREE lanes: at the left TWO grey lanes with white straight arrows running straight ahead towards the upper right (white dashed line between them); at the RIGHT, beyond a row of white dashes beside ONE solid white line, ONE green lane with a white right-turn arrow running up and then curving to the RIGHT onto a ramp far ahead past a small white-striped gore. On the left a solid white edge line and a long low plain light-grey concrete wall with ONE thin horizontal dark-green painted stripe, beyond it a wide opposite road with white dashed lines and a curved ramp joining it; on the right a solid white edge line, a dark asphalt shoulder, a long plain light-grey concrete kerb wall and a smooth bright green grass slope; behind a smooth green grass bank, dark green trees at the left and low blue hills under a light blue sky. NO buildings, NO towers, NO houses anywhere. EXACTLY ONE large blank sign board at the upper right of the centre, no second board; NO pole, post or gantry. ', _GREEN_B),
    'bgn2': ('An expressway ramp fork seen from slightly above. In the foreground TWO lanes: at the LEFT ONE wide grey lane with a white straight arrow running straight ahead; between the lanes ONE row of THICK short white blocks leading to a wide white-striped triangular gore; at the RIGHT of it ONE wide green lane with a white right-turn arrow running up and then bending widely to the RIGHT onto a ramp. On the left a solid white edge line and a flat low plain beige-grey concrete median, beyond it a wide opposite road with white dashed lines and a low plain grey concrete wall with ONE thin horizontal green painted stripe and dark green trees; on the right a solid white edge line, a dark asphalt shoulder, a curved light-grey metal guard rail and smooth bright green grass; behind a smooth green grass field, dark green trees and low blue-grey hills under a light blue sky. NO buildings, NO towers, NO houses anywhere. EXACTLY two blank sign boards side by side at the upper centre, no third board; NO pole, post or gantry. ', _GREEN_B),
    'msa1': ('An expressway exit seen from slightly above. In the foreground THREE lanes: at the left TWO grey lanes with white straight arrows running straight ahead and curving gently to the right far away (white dashed line between them); at the RIGHT, beyond a row of white dashes beside ONE solid white line, ONE wide green lane with a white straight arrow running up to the LEFT and then bending widely to the RIGHT onto a ramp. On the left a solid white edge line and a long low plain light-grey concrete wall with ONE thin horizontal blue painted stripe, beyond it a wide opposite road with white dashed lines, a grey guard rail and a smooth green field; on the right a solid white edge line, a dark asphalt shoulder, a curved light-grey metal guard rail and smooth bright green grass; behind dark green trees and low blue-grey hills under a light blue sky. NO buildings, NO towers, NO houses anywhere. EXACTLY ONE large blank sign board at the upper centre right, no second board; NO pole, post or gantry. ', _GREEN_B),
    'sjg1': ('A road interchange exit seen from slightly above. In the foreground THREE lanes: at the left TWO grey lanes with white straight arrows running straight ahead, separated by ONE long SOLID white line; at the RIGHT, beyond a short solid white line and right of a white-striped triangular gore, ONE wide green lane with a white straight arrow running up to the LEFT and then bending widely to the RIGHT onto a ramp. On the left ONE solid YELLOW edge line and a light-grey metal guard rail on a plain concrete kerb, beyond it the opposite road with white lines and green bushes; on the right a solid white edge line, a narrow dark shoulder with a few white zigzag stripes, a plain light-grey concrete kerb with a grey metal rail and a dark green tree; behind a low plain light-grey concrete wall with green bushes and blue-grey hills under a light blue sky. NO buildings, NO towers, NO houses anywhere. EXACTLY two blank sign boards side by side at the upper centre, no third board; NO pole, post or gantry. ', _GREEN_B),
    'sjg2': ('A road ramp fork seen from slightly above. In the foreground TWO lanes: at the RIGHT ONE very wide green lane with a white right-turn arrow running straight ahead to the horizon; at the LEFT ONE grey lane with a white straight arrow that curves widely to the LEFT onto a bridge ramp; between them a solid white line beside ONE row of short white dashes, leading to a small white-striped gore. On both sides a solid white edge line, a plain light-grey concrete kerb, a grey metal guard rail on posts and smooth bright green grass; behind on the left a low bridge road with a grey rail and dark green hills, on the right far away a few plain white apartment blocks, under a light blue sky. EXACTLY ONE large blank sign board at the upper centre, no second board; NO pole, post or gantry. ', _GREEN_B),
    'hwg1': ('An expressway exit seen from slightly above. In the foreground FOUR lanes: at the left THREE grey lanes with white straight arrows running straight ahead (white dashed lines between them); at the RIGHT, beyond a solid white line and right of a white-striped triangular gore, ONE wide green lane with a white right-turn arrow running up to the LEFT and then bending widely to the RIGHT onto a ramp. On the left a solid white edge line and a low plain light-grey concrete median, beyond it a wide opposite road with white dashed lines; on the right a solid white edge line, a dark asphalt shoulder, a light-grey kerb and a smooth bright green grass slope; behind smooth green grass banks, a plain grey concrete overpass bridge crossing at the left, and low blue hills at the right under a light blue sky. Every road line is white, NO yellow or orange line anywhere; the gore has only plain even white stripes. NO buildings, NO towers, NO houses anywhere. EXACTLY ONE large blank sign board at the upper centre right, no second board; NO pole, post or gantry. ', _GREEN_B),
    'hwg2': ('An expressway ramp fork seen from slightly above. In the foreground TWO lanes: at the LEFT ONE wide green lane with a white straight arrow running up and curving to the RIGHT into the distance; between the lanes a row of white dashes beside a solid white line leading to a narrow white ladder-striped gore; at the RIGHT ONE wide grey lane with a white right-turn arrow that bends to the RIGHT. On the left a solid white edge line and a flat plain beige-grey concrete median with ONE long green painted stripe, beyond it a grey guard rail and green grass; on the right a solid white edge line, a dark shoulder, a plain light-grey concrete wall with a low mesh fence and green grass behind it; the green lane, its median and its green stripe continue without a break past the fork point and vanish far away to the right; behind dark green forested hills (NO box and NO gate at the fork point) under a light blue sky. NO buildings, NO towers, NO houses anywhere. EXACTLY two blank sign boards side by side at the upper centre, no third board; NO pole, post or gantry. ', _GREEN_B),
    'uns1': ('A road interchange exit seen from slightly above. In the foreground THREE lanes: at the left TWO grey lanes with white straight arrows running straight ahead (white dashed line between them); at the RIGHT, beyond a row of white dashes beside a solid white line and right of a white-striped triangular gore, ONE wide green lane with a white straight arrow running up to the LEFT and then bending widely to the RIGHT onto a ramp. On the left a solid white edge line, a light-grey kerb and a strip of smooth bright green grass, beyond it a wide opposite road with white dashed lines; on the right a solid white edge line, a dark asphalt shoulder, a light-grey kerb and a smooth bright green grass slope rising to the right; behind dark green forest under a light blue sky. NO buildings, NO towers, NO houses anywhere. EXACTLY two blank sign boards side by side at the upper centre, no third board; NO pole, post or gantry. ', _GREEN_B),
    'npo1': ('An expressway exit seen from slightly above. In the foreground THREE lanes: at the left TWO grey lanes with white straight arrows running straight ahead (white dashed line between them); at the RIGHT, beyond a solid white line and right of a white-striped triangular gore, ONE wide green lane with a white straight arrow running up to the LEFT and then bending widely to the RIGHT onto a ramp. On the left a solid white edge line and a long low plain light-grey concrete wall with ONE thin horizontal blue painted stripe, beyond it a wide opposite road with white dashed lines, a grey guard rail and a smooth green field; on the right a solid white edge line, a dark asphalt shoulder, a curved light-grey metal guard rail and smooth bright green grass; behind dark green forest and low blue-grey hills under a light blue sky. NO buildings, NO towers, NO houses anywhere. EXACTLY ONE large blank sign board at the upper centre right, no second board; NO pole, post or gantry. ', _GREEN_B),
    'dgh1': ('An expressway exit seen from slightly above. In the foreground FOUR lanes: at the left THREE grey lanes with white straight arrows running straight ahead (white dashed lines between them); at the RIGHT, beyond a solid white line and right of a white-striped triangular gore, ONE wide green lane with a white straight arrow running up to the LEFT and then bending widely to the RIGHT onto a ramp. On the left a solid white edge line and a low concrete median painted with even black and beige diagonal hazard stripes with a grey metal guard rail behind it, beyond it a wide opposite road with white dashed lines and a green field; on the right a solid white edge line, a dark asphalt shoulder, a curved light-grey metal guard rail and smooth bright green grass; behind a dark green forest under a light blue sky. NO buildings, NO towers, NO houses anywhere. EXACTLY ONE large blank sign board at the upper right, no second board; NO pole, post or gantry. ', _GREEN_B),
    'sus1': ('An expressway exit seen from slightly above. In the foreground FOUR lanes: at the left THREE grey lanes with white straight arrows running straight ahead (white dashed lines between them); at the RIGHT, beyond a solid white line and right of a white-striped triangular gore, ONE wide green lane with a white straight arrow running up to the LEFT and then bending widely to the RIGHT onto a ramp. On the left a solid white edge line and a flat plain beige-grey concrete median, beyond it the opposite road with white dashed lines and a long grey slatted noise fence; on the right a solid white edge line, a dark asphalt shoulder, a curved light-grey metal guard rail and smooth bright green grass; behind the fork a grey guard rail and dark green forest under a light blue sky. NO buildings, NO towers, NO houses anywhere. EXACTLY ONE large blank sign board at the upper centre, no second board; NO pole, post or gantry. ', _GREEN_B),
    'sus2': ('An expressway ramp fork seen from slightly above. In the foreground TWO lanes that BOTH bend to the LEFT: at the LEFT ONE wide green lane with a white straight arrow, bending to the LEFT; at the RIGHT ONE wide grey lane with a white straight arrow, bending gently to the LEFT into the distance; between them a few long white dashes and then ONE solid white line leading to a small white-striped gore. On the left ONE solid YELLOW edge line, a dark shoulder and a curved light-grey metal guard rail; on the right a solid white edge line, a wide dark shoulder, a light-grey kerb, a grey metal guard rail and smooth bright green grass; behind a smooth green grass bank and dark green forested hills under a light blue sky. NO buildings, NO towers, NO houses anywhere. EXACTLY ONE large blank sign board at the upper centre, no second board; NO pole, post or gantry. ', _GREEN_B),
    'pht1': ('An expressway exit seen from slightly above. In the foreground FOUR lanes: at the left THREE grey lanes with white straight arrows running straight ahead (white dashed lines between them); at the RIGHT, beyond a solid white line and right of a white-striped triangular gore, ONE wide green lane with a white straight arrow running up to the LEFT and then on nearly straight beside the main road into the distance. On the left a solid white edge line and a long low plain light-grey concrete wall with ONE long green painted stripe, beyond it a wide opposite road with white dashed lines and a high plain grey noise wall; on the right a solid white edge line, a wide dark asphalt shoulder, a light-grey metal guard rail and a smooth bright green field; far behind low blue-grey hills under a light blue sky. NO buildings, NO towers, NO houses anywhere. EXACTLY two blank sign boards side by side at the upper centre, no third board; NO pole, post or gantry. ', _GREEN_B),
    'jyu1': ('An expressway exit seen from slightly above. In the foreground FIVE lanes: at the left THREE grey lanes with white straight arrows running straight ahead (white dashed lines between them); right of a solid white line and a long narrow white-striped triangular gore ONE grey lane with a white straight arrow and, at the far RIGHT beyond a white dashed line, ONE wide green lane with a white straight arrow, both running up and bending gently to the RIGHT. Every road line is white. On the left a solid white edge line and a long high plain grey slatted noise fence; on the right a solid white edge line, a dark asphalt shoulder, a low light-grey concrete parapet with a thin metal railing, beyond it a small blue river, green grass, dark green trees and a few pale high-rise apartment blocks; behind dark green forested hills under a light blue sky. EXACTLY ONE large blank sign board at the upper centre, no second board; NO pole, post or gantry. ', _GREEN_B),
    'jyu2': ('An expressway ramp fork seen from slightly above. In the foreground TWO lanes: at the RIGHT ONE wide green lane with a white straight arrow, running up and gently to the LEFT into the distance; at the LEFT ONE wide grey lane with a white straight arrow, bending widely to the LEFT; between them ONE long thick white dash and then a small white-striped triangular gore. Every road line is white. On the left a solid white edge line, a curved light-grey concrete kerb with a grey metal guard rail, green grass, green trees and a few pale high-rise apartment blocks; on the right a solid white edge line, a wide dark asphalt shoulder, a low kerb painted with yellow and black diagonal hazard stripes and a high plain grey slatted noise fence with a few pale apartment roofs behind it, under a light blue sky. EXACTLY two blank sign boards side by side at the upper centre, no third board; NO pole, post or gantry. ', _GREEN_B),
    'hjd1': ('An expressway exit seen from slightly above. In the foreground THREE lanes: at the left TWO grey lanes with white straight arrows running straight ahead (white dashed line between them); at the RIGHT, beyond a solid white line and right of a white-striped triangular gore, ONE wide green lane with a white straight arrow running up to the LEFT and then bending widely to the RIGHT onto a ramp. On the left a solid white edge line and a long low plain light-grey concrete wall with ONE thin horizontal blue painted stripe, beyond it a wide opposite road with white dashed lines, a grey guard rail and a smooth green field; on the right a solid white edge line, a dark asphalt shoulder, a curved light-grey metal guard rail and smooth bright green grass; behind dark green forest and low blue-grey hills under a light blue sky. NO buildings, NO towers, NO houses anywhere. EXACTLY ONE large blank sign board at the upper centre right, no second board; NO pole, post or gantry. ', _GREEN_B),
    'hjd2': ('An expressway ramp fork seen from slightly above. In the foreground TWO lanes: at the LEFT ONE wide green lane with a white straight arrow, running straight ahead to the horizon; at the RIGHT ONE wide grey lane with a white straight arrow, bending widely to the RIGHT; between them ONE row of thick short white dashes leading to a white-striped triangular gore. Every road line is white. On the left a solid white edge line and a flat plain beige-grey concrete median, beyond it a wide opposite road with white dashed lines and a long low plain grey wall with ONE thin green painted stripe; on the right a solid white edge line, a wide dark asphalt shoulder, a curved light-grey metal guard rail and smooth bright green grass; behind a smooth green field, dark green forest and low blue-grey hills under a light blue sky. NO buildings, NO towers, NO houses anywhere. EXACTLY two blank sign boards side by side at the upper centre, no third board; NO pole, post or gantry. ', _GREEN_B),
    'mpg1': ('An expressway exit seen from slightly above. In the foreground THREE lanes: at the left TWO grey lanes with white straight arrows running straight ahead (white dashed line between them); at the RIGHT, beyond a solid white line and right of a white-striped triangular gore, ONE wide green lane with a white straight arrow running up to the LEFT and then bending widely to the RIGHT onto a ramp. On the left a solid white edge line and a long low plain light-grey concrete wall with ONE thin horizontal blue painted stripe, beyond it a wide opposite road with white dashed lines, a grey guard rail and a smooth green field; on the right a solid white edge line, a dark asphalt shoulder, a curved light-grey metal guard rail and smooth bright green grass; behind dark green forest and low blue-grey hills under a light blue sky. NO buildings, NO towers, NO houses anywhere. EXACTLY ONE large blank sign board at the upper centre right, no second board; NO pole, post or gantry. ', _GREEN_B),
    'dhp1': ('An expressway ramp fork seen from slightly above. In the foreground TWO lanes: at the LEFT ONE wide green lane with a white straight arrow, running straight ahead to the horizon; at the RIGHT ONE wide grey lane with a white straight arrow, bending widely to the RIGHT; between them ONE row of thick short white dashes leading to a white-striped triangular gore. Every road line is white. On the left a solid white edge line and a flat plain beige-grey concrete median, beyond it a wide opposite road with white dashed lines and a long low plain grey wall with ONE thin green painted stripe; on the right a solid white edge line, a wide dark asphalt shoulder, a curved light-grey metal guard rail and smooth bright green grass; behind a smooth green field, dark green forest and low blue-grey hills under a light blue sky. NO buildings, NO towers, NO houses anywhere. EXACTLY two blank sign boards side by side at the upper centre, no third board; NO pole, post or gantry. ', _GREEN_B),
    'hob1': ('An expressway junction seen from slightly above. In the foreground THREE lanes: at the left TWO grey lanes with white straight arrows running straight ahead (white dashed line between them); at the RIGHT, beyond a row of thick white dashes and a solid white line and right of a narrow white-striped gore with a small yellow-and-black crash cushion at its far tip, ONE wide green lane with a white right-turn arrow running up and then bending widely to the RIGHT onto a ramp. On the left a solid white edge line and a wide low plain blue-grey concrete median wall, beyond it a wide opposite road with white dashed lines, a grey guard rail and green trees; on the right a solid white edge line, a wide dark asphalt shoulder, a curved light-grey metal guard rail and dense green trees; behind low blue hills under a light blue sky. NO buildings, NO towers, NO houses anywhere. EXACTLY two blank sign boards side by side at the upper centre, no third board; NO pole, post or gantry. ', _GREEN_B),
    'hob2': ('An expressway ramp fork seen from slightly above. In the foreground TWO lanes: at the LEFT ONE wide green lane with a white straight arrow, running up and then bending gently to the RIGHT into the distance; at the RIGHT ONE wide grey lane with a white straight arrow, bending widely to the RIGHT; between them ONE row of thick white dashes leading to a white-striped triangular gore. Every road line is white. On both sides a solid white edge line, a dark asphalt shoulder, a curved light-grey metal guard rail and smooth green grass; far on the left a separate grey road with white dashed lines; behind low dark blue-green hills under a light blue sky. NO buildings, NO towers, NO houses anywhere. EXACTLY two blank sign boards side by side at the upper centre, no third board; NO pole, post or gantry. ', _GREEN_B),
    'dms1': ('A city intersection approach seen from slightly above. In the foreground THREE lanes: at the left TWO green lanes side by side with white left-turn arrows (a dark strip with white dashes between them), both running up and then bending widely to the LEFT across the intersection into a side road at the left edge; at the RIGHT, beyond a white dash and a white-striped gore, ONE grey lane with a white straight arrow running up to the LEFT. Left of the green lanes double solid YELLOW lines with a small yellow-hatched strip, a green grass island with a pale kerb and a grey opposite lane; on the right a yellow and white edge line, a green grass island with a pale kerb and a wide grey cross road; behind on the left pale high-rise apartment blocks and dense green trees, on the right a low pale concrete wall and a big red-brown brick building with white floor bands, under a light blue sky. EXACTLY two blank sign boards side by side at the upper centre, no third board; NO pole, post or gantry. ', _BLUE_B),
    'dms2': ('An expressway ramp fork seen from slightly above. In the foreground TWO lanes: at the LEFT ONE wide green lane with a white straight arrow, running up and then bending gently to the RIGHT into the distance; at the RIGHT ONE wide grey lane with a white straight arrow, bending widely to the RIGHT; between them ONE row of thick white dashes leading to a white-striped triangular gore. Every road line is white. On the left a solid white edge line, a dark asphalt shoulder and a grey metal guard rail, beyond it a wide opposite road with white dashed lines and a plain beige concrete strip; on the right a solid white edge line, a dark asphalt shoulder with a pale kerb and smooth bright green grass; behind dark green forested hills under a light blue sky. NO buildings, NO towers, NO houses anywhere. EXACTLY two blank sign boards side by side at the upper centre, no third board; NO pole, post or gantry. ', _GREEN_B),
    'sng1': ('An expressway exit seen from slightly above. In the foreground THREE lanes: at the left TWO grey lanes with white straight arrows running straight ahead and curving slightly to the LEFT in the distance (white dashed line between them); at the far RIGHT, beyond a solid white line and right of a small white-striped gore with a plain grey concrete wall nose at its tip, ONE wide green lane with a white straight arrow running up to the LEFT and then slightly to the RIGHT. Every road line is white. On the left a solid white edge line and a low wide plain grey concrete median wall, beyond it a wide opposite road with white dashed lines; on the right a solid white edge line, a dark asphalt shoulder and a low wide plain light-grey concrete wall, beyond it bright green grass; behind dark green bushes and large blue-green mountains under a light blue sky. NO buildings, NO towers, NO houses anywhere. EXACTLY ONE large blank sign board at the upper centre, no second board; NO pole, post or gantry. ', _GREEN_B),
    'grg1': ('An expressway junction seen from slightly above. In the foreground THREE lanes: at the left TWO grey lanes with white straight arrows running straight ahead and curving slightly to the LEFT in the distance (white dashed line between them); at the RIGHT, beyond a solid white line and right of a WIDE white-striped triangular gore, ONE wide green lane with a white right-turn arrow running up and then bending widely to the RIGHT onto a ramp to the right edge. Every road line is white. On the left a solid white edge line, a dark asphalt shoulder and ONE single low grey concrete median wall whose road-side face is covered over its WHOLE near length with narrow yellow-and-black hazard stripes (only one wall, no second wall in front of it), beyond it a wide opposite road with white dashed lines and smooth green grass; on the right a solid white edge line, a wide dark asphalt shoulder and a curved light-grey metal guard rail; behind the ramp a low grey concrete kerb wall, a smooth bright green field, dark green trees and a round dark green wooded hill under a light blue sky. NO buildings, NO towers, NO houses anywhere. EXACTLY two blank sign boards side by side at the upper centre, no third board; NO pole, post or gantry. ', _GREEN_B),
    'mhb1': ('An expressway fork on a cutting seen from slightly above. In the foreground TWO lanes: at the LEFT ONE green lane with a white straight arrow running straight up and then bending to the LEFT; at the right, beyond a solid white line and a white chevron-striped gore, ONE grey lane with a white straight arrow running straight ahead. Both sides low grey concrete barriers, on the right a tall grey metal fence; behind a dark green forested hill and bright green grass slopes under a blue sky. NO buildings, apartment towers, houses or towns anywhere in the picture: only hills, trees and grass. EXACTLY two blank sign boards side by side at the upper centre, no third board; NO pole, post or gantry. ', _GREEN_B),
    # v436 앞 출구가 남은 동안의 그림 여섯 곳 (네이버 낮 화면을 곳마다 따라 그림)
    'scx1': ('A wide urban expressway seen from slightly above, running straight to the horizon a little left of the centre. At the far left the opposite road behind a grey concrete median with a low railing and a yellow edge line. Then THREE grey through lanes with white straight arrows (the line at the left of them is a pale BLUE dashed bus lane line), then ONE green lane with a white straight arrow that runs straight up PAST the first exit and only further away bends to the right under a small sign. At the far right ONE grey exit lane with a white right-turn arrow curves away to the right behind white chevron hatching and a small yellow-and-black crash cushion. The grey exit at the right is an EARLIER exit that is NOT taken: it must stay plain dark-grey asphalt, never green. Dense green trees at the right, apartment blocks and low hills at the far left. Two separate sign boards: a small one above the road centre and a large one at the right. ', _GREEN_B),
    'sgx1': ('A very wide expressway junction seen from above, running straight to the horizon a little left of the centre. At the far left the opposite road behind a wide light-grey concrete median with a yellow edge line. Then FOUR grey through lanes with white straight arrows, then ONE green lane with a white right-turn arrow that runs straight up PAST the first exit, then bends right and makes a round loop (a flat green ring around trees) in the distance. Right of it a white-hatched gore with a yellow-and-black crash cushion and a grey sign pole, then TWO grey exit lanes with white right-turn arrows, separated by a white dashed line, that curve away to the right. The grey exit at the right is an EARLIER exit that is NOT taken: it must stay plain dark-grey asphalt, never green. A tall grey noise wall with green glass panels on top at the right edge, a strip of grass below it, one white street-lamp arm in front of it. Trees and beige apartment blocks behind. One sign board above the green lane. ', _GREEN_B),
    'dsx1': ('An expressway junction in the countryside seen from slightly above. At the far left the opposite road bends left behind a high light-grey concrete wall that runs from the bottom left corner up to the sign board. Then ONE grey lane with a white straight arrow and, right of a white dashed line, ONE green lane with a white straight arrow; both run up together and bend gently to the LEFT under the sign board. Right of the green lane a white dashed line and a white solid line, then ONE grey exit lane with a white straight arrow that splits off to the RIGHT and curves away behind a light-grey concrete wall. The grey exit at the right is an EARLIER exit that is NOT taken: it must stay plain dark-grey asphalt, never green. Green meadows and low wooded hills, no buildings at all. One wide sign board split into two blank panels. ', _GREEN_B),
    'snx1': ('A national road seen from slightly above, running straight to the horizon in the centre, passing UNDER a light-grey concrete overpass bridge that crosses the whole picture behind the sign board, with a pillar at the left edge and a pillar at the right. At the left the opposite road behind a metal guard rail with posts and a yellow edge line. Then TWO grey lanes with white straight arrows, then ONE green lane with a white straight arrow that runs perfectly straight to the far end, PAST the exit. Right of it a white dashed line and a white solid line, then ONE grey exit lane with a white arrow that bends away to the right behind a small hatched gore. The grey exit at the right is an EARLIER exit that is NOT taken: it must stay plain dark-grey asphalt, never green. At the right a low light-grey concrete wall and a steep green grass slope. Trees under the bridge, no buildings at all. One large sign board. ', _GREEN_B),
    'asx1': ('An expressway junction seen from above. At the far left the opposite road behind a tall light-grey concrete median with a see-through railing and a yellow edge line; the road curves gently to the left in the distance. TWO grey through lanes with white straight arrows, then ONE green lane with a white straight arrow that runs up PAST the first exit, makes a small S-bend and then a wide flat green loop around bushes in the distance. Right of the green lane a hatched gore with orange-and-white posts and a yellow-and-black crash cushion on a concrete block, then ONE grey exit lane with a white right-turn arrow that curves away to the right, and right of it a large area of white diagonal hatching on dark asphalt. The grey exit at the right is an EARLIER exit that is NOT taken: it must stay plain dark-grey asphalt, never green. Green bushes behind, pale blue hills on the horizon, no buildings at all. A light-grey gantry carries two separate blank sign boards: a wide one and a smaller one at the right. ', _GREEN_B),
    'gjx1': ('An expressway junction seen from slightly above, running straight to the far end in the centre. At the far left the opposite road behind a light-grey concrete median with one thin muted dark-green painted stripe along it. Then TWO grey lanes with white straight arrows, then ONE green lane with a white straight arrow that runs up PAST the exit and bends slightly right at the far end. Right of it a long narrow white-hatched gore, then ONE grey exit lane with a white arrow that curves away to the right. The grey exit at the right is an EARLIER exit that is NOT taken: it must stay plain dark-grey asphalt, never green. At the right a tall light-grey noise barrier with thin posts, a strip of grass and a dark-green hill behind it; at the far left a noise barrier and white apartment blocks. One wide sign board split into two blank panels. ', _GREEN_B),
    'snx2': ('A national road seen from slightly above, running straight to the horizon left of the centre. At the far left the opposite road behind a metal guard rail with posts. Then THREE grey through lanes with white straight arrows, then a solid white line with a dashed line beside it, then ONE EMPTY plain grey lane without any arrow (only two short white dashes on it), and at the far right ONE green lane with a white arrow that runs up and then curves widely away to the RIGHT behind a silver metal guard rail. Between the empty lane and the green ramp a small white-hatched gore, a low beige concrete end wall behind it. Flat green grass fields at both sides, low dark hills on the horizon, no buildings at all and no trees near the road. One sign board above the road. ', _GREEN_B),
    'gjx2': ('An expressway exit seen from slightly above, running straight to the far end in the centre. At the far left the opposite road behind a light-beige concrete median with one thin muted dark-green painted stripe along it, a low light-grey noise barrier, dark-green trees and two or three distant white apartment blocks; a flat road bridge crosses far away. Then THREE grey through lanes with white straight arrows, then a narrow white-hatched gore, then ONE green lane with a white arrow that curves widely away to the RIGHT behind a low light-grey concrete wall. At the right a big smooth green grass slope with a few trees on its top. One large sign board above the grass slope right of the road. ', _GREEN_B),
    # v438 자주 다니시는 판교 두 곳 (네이버 낮 화면을 곳마다 따라 그림)
    'pgl1': ('An expressway junction ramp seen from slightly above where the road splits into a Y. In the foreground FOUR lanes: at the LEFT the TWO green lanes with white straight arrows run up and curve away to the LEFT (each green lane is painted separately, with a dark band and a white dashed line between them); at the RIGHT, beyond a solid white line, TWO grey lanes with white straight arrows (white dashed line between them) curve away to the RIGHT. Between the two branches a white-hatched gore with a small yellow-and-black crash cushion at its tip. The grey lanes at the right must stay plain dark-grey asphalt, never green. At the left a grey metal guard rail, a grass slope and ONE big leafy tree; at the right a grass slope, a grey see-through noise barrier, ONE tall street lamp on a slim pole and trees; far behind a flat grey road bridge and a glass office building at the right. Two sign boards side by side with one grey post between them. ', _GREEN_B),
    'pgn1': ('An expressway on-ramp seen from slightly above, running beside a wide expressway. In the foreground FOUR lanes: at the LEFT the TWO green lanes with white straight arrows run up, lean slightly to the right and then bend gently to the LEFT at the far end (each green lane is painted separately, with a dark band and a white dashed line between them); at the RIGHT, beyond ONE row of thick white dashes, TWO grey lanes with white straight arrows (white dashed line between them) run up towards the centre and pass on the RIGHT of a long narrow white chevron-hatched gore that begins far away. The grey lanes at the right must stay plain dark-grey asphalt, never green. At the far left, behind a white edge line, a hatched strip and a grey metal guard rail with posts, the wide main expressway with many lanes and white dashed lines runs in the same direction. At the right a solid white edge line, a metal guard rail and a big smooth green grass slope. Far behind at the left a flat grey road bridge with a thin pale arch above it and a dark-green hedge under it; at the far top right a beige office building. Two sign boards side by side above the road. ', _GREEN_B),
    'pgb1': ('A very wide expressway TOLL PLAZA seen from slightly above. Across the middle of the picture ONE straight row of about thirteen small toll booths stands on narrow islands (each island has a yellow-and-black striped nose towards the viewer) under ONE long low flat grey canopy roof on slim grey posts; a thin grey arched beam rises above the left half of the canopy. NINE lanes fan out from the booths towards the viewer. The FOUR lanes at the LEFT are the green ones: each is a separate green stripe with a white straight arrow, with dark asphalt bands and dashed lane lines between the stripes (two of the bands carry short BLUE double dashes); the four green stripes lean to the right, pass between the booths and continue as four thin green stripes straight on over the far road behind the plaza. Right of ONE row of thick white square dots there are FIVE grey lanes with white straight arrows, separated by white dashed lines and by short blue double dashes; these five lanes must stay plain dark-grey asphalt, never green. At the far left, behind a yellow line and a grey metal guard rail, more dark lanes with more booths. At the right a solid white edge line, a metal guard rail and a green grass slope with another road behind it. On the left end of the canopy hangs ONE plain blue oval plate with nothing written on it. Far behind at the left TWO tall pale-grey apartment towers; at the right a tall dark-blue glass tower and a white office building; clear sky. FOUR sign boards side by side in one row on one gantry above the far road. ', _GREEN_B),
}
# v439 자주 다니시는 길 (운전자 2026-12-26 '35곳부터 그려 줘') mr01
JXT_SPOT.update({
    'mr01': ('A very wide straight urban expressway seen from slightly above, running to the horizon a little left of the centre. At the far left the opposite road behind a light-grey concrete median with one thin muted dark-green painted stripe, and beyond it a noise barrier of light panels, a few green and white, with some distant pale apartment blocks. Then ONE bus lane with blue dashed lines beside it (no arrow), then FOUR grey through lanes with white straight arrows, then a double solid white line that opens into a long narrow white ladder-hatched gore, then ONE grey lane with a white straight arrow, then at the far right ONE green lane with a white straight arrow, running straight along the right edge up to the horizon. The grey lane just left of the green one must stay plain dark-grey asphalt. At the right a grey guard rail and a tall noise barrier of light grey-white panels between thin grey posts with one blue stripe; only its FAR (left) end section is teal, the near right part up to the picture edge stays white-grey. Green field and a low line of trees behind. EXACTLY ONE large blank sign board above the road.  The sky is clear blue with a few small clouds. NO pole, post or gantry near the boards, no extra boards. ', _GREEN_B),
    'mr02': ('A quiet expressway ramp fork seen from slightly above. In the foreground TWO lanes: at the LEFT ONE grey lane with a white straight arrow that runs straight ahead into a short dark concrete underpass portal with light-grey wing walls in the centre distance; at the RIGHT ONE green lane with a white arrow that splits off beside a white-striped gore and curves widely to the RIGHT and away to the right edge of the picture. White dashes and then a solid white line between them. Green grass slopes at both sides with low metal guard rails, a low railing on top of the left slope, a band of dark-green trees and pale hills far behind, no buildings at all. Two sign boards side by side.  The sky is clear blue with a few small clouds. NO pole, post or gantry near the boards, no extra boards. ', _GREEN_B),
    'mr03': ('An expressway junction in green hills seen from slightly above. In the foreground TWO lanes: at the LEFT ONE green lane with a white straight arrow that curves to the LEFT and away; at the RIGHT ONE wide grey lane with a white straight arrow that curves to the RIGHT and away. White dashes between them, then a white-striped gore with a metal guard rail behind it. At the left a grey kerb and a silver metal guard rail with posts beside green grass, at the far right in the distance a low concrete wall with a light-grey noise barrier. Behind, a dark-green wooded hill at the left and a blue-grey hill far right, no buildings at all. Two sign boards side by side.  The sky is clear blue with a few small clouds. NO pole, post or gantry near the boards, no extra boards. ', _GREEN_B),
    'mr04': ('An expressway junction in green hills seen from slightly above. In the foreground TWO lanes: at the LEFT ONE green lane with a white straight arrow that runs up and bends gently to the LEFT; at the RIGHT ONE wide grey lane with a white straight arrow that curves to the RIGHT and away under a grey concrete road bridge at the right side. A solid white line between them, then a small white-striped gore with a low concrete wall behind it. Low light-grey concrete walls at both sides, smooth green grass slopes behind them, a row of trees on the slope at the upper right, a blue-grey hill far left, no buildings at all. Two sign boards side by side.  The sky is clear blue with a few small clouds. NO pole, post or gantry near the boards, no extra boards. ', _GREEN_B),
    'mr05': ('An expressway exit ramp fork seen from slightly above. In the foreground TWO lanes: at the LEFT ONE wide grey lane with a white straight arrow that curves to the LEFT and away behind a low beige-grey concrete wall; at the RIGHT ONE green lane with a white straight arrow that runs up beside a double white line and a white-striped gore and leans slightly to the left at its far end. At the right a low light-grey concrete wall and a green grass field, a dense dark-green wooded hill at the upper right. At the far left another grey road curve behind the beige wall, a long flat bridge far away. Dark green mountains behind, no buildings at all. Two sign boards side by side.  The sky is clear blue with a few small clouds. NO pole, post or gantry near the boards, no extra boards. ', _GREEN_B),
    'mr06': ('An expressway exit seen from slightly above. At the far left the opposite road behind a solid brownish-grey concrete median wall that curves gently to the left in the distance. Then FOUR grey through lanes with white straight arrows that run up and bend gently, then a white-striped gore with a small grass island, then ONE green lane with a white arrow that curves widely away to the RIGHT, and right of it only a plain dark-grey shoulder without any arrow. At the right a low light-grey concrete wall and a smooth green grass slope. A low dark-green mountain range on the horizon, no buildings at all. EXACTLY ONE large blank sign board at the upper right.  The sky is clear blue with a few small clouds. NO pole, post or gantry near the boards, no extra boards. ', _GREEN_B),
})
# --- mr01 끝
# v439 자주 다니시는 길 (운전자 2026-12-26 '35곳부터 그려 줘') mr07
JXT_SPOT.update({
    'mr07': ('A wide straight expressway seen from slightly above, running to the horizon a little left of the centre. At the far left the opposite road with many white dashes behind a plain light-grey concrete median, below a steep dark-green wooded mountain slope. Then ONE bus lane bordered by blue dashed lines (no arrow), then FOUR grey through lanes with white straight arrows, then a double solid white line, then TWO adjacent green lanes with white curved right-turn arrows, separated by a black strip with white dashes, that split off and curve widely to the RIGHT and away around a big smooth green lawn. A thin grey guard rail with posts along the lawn. A dark-green hedge of trees behind, no buildings at all. Two separate sign boards side by side with a small gap between them. The sky is clear blue with a few small clouds. NO pole, post or gantry near the boards, no extra boards. ', _GREEN_B),
})
# --- mr07 끝
# v441 네이버와 다른 그림이 뜨던 아홉 곳 (운전자 2026-12-26 '모든 분기점이나 알려주는 그림이 맞는지도 대조해줘야 해') — 그 자리의 그 안내에 네이버가 띄우는 화면을 따라 그림
JXT_SPOT.update({
    'agc1': ('A very wide city road that splits in front of a flyover, seen from slightly above. On the left TWO grey lanes with white straight arrows run ahead and climb onto a flyover that rises at the left. To their right the single GREEN lane with a white straight arrow runs straight ahead at ground level, narrowing and leaning slightly to the right, and passes on the RIGHT of a narrow white-hatched gore where the flyover begins. Immediately right of the green lane a long low grey concrete barrier strip with a solid white line on each side runs all the way up the picture. Right of the barrier THREE grey lanes with white straight arrows (white dashed lines between them, two long solid white lines beside the first one) run straight ahead and fan out slightly to the right; these lanes and the two left lanes must stay plain dark-grey asphalt, never green. On the far left the opposite lanes behind a grey concrete median with a YELLOW line; on the right a yellow edge line and a reddish paved sidewalk with low buildings; in the distance white apartment towers and low grey buildings. FOUR small blank sign boards on two thin poles above the middle of the road: two side by side further away at the left, and two side by side nearer and slightly lower at the right. ', _GREEN_B),
    'jhp1': ('A city expressway with an exit to the right, seen from slightly above. THREE grey lanes with white straight arrows and white dashed lines between them run straight ahead to the far end. At the RIGHT the single green lane with a white arrow that bends to the right runs up beside them, separated first by a white dashed line and further on by a long white chevron-hatched gore, and then curves away to the RIGHT around a big smooth green grass slope. Right of the green lane a white edge line, a dark shoulder strip and a grey kerb. The three straight lanes must stay plain dark-grey asphalt, never green. On the left a solid white edge line and a grey metal guard rail with posts, then a green grass bank falling to a dark-blue river with a narrow reddish-brown path along it. In the distance a long low grey-green elevated road with railings crosses the whole picture on grey concrete piers; at the far right a round pale concrete tower. ONE wide blank sign board above the road, no small name plate; NO pole, post or gantry. ', _GREEN_B),
    'njh1': ('A city expressway ramp area seen from slightly above. In the foreground THREE lanes: at the left ONE grey lane with a white straight arrow, bounded on its left by a row of white zig-zag chevron markings and on its right by a double white line; in the middle ONE grey lane with a white arrow that bends to the left and two small white arrows painted further up the lane; these two lanes run ahead and lean to the left toward a dark tunnel mouth under an elevated road. At the RIGHT the single green lane with a white straight arrow runs up, narrowing, and passes on the RIGHT of a long white ladder-hatched gore, leaning slightly to the right at the far end. Right of the green lane a dark shoulder, a white edge line, a side road joining from the right, a grey metal guard rail and a big green grass area with dark-green bushes. The two left lanes must stay plain dark-grey asphalt, never green. On the far left, lower down behind a pale concrete retaining wall, a wide road with many lanes and white dashes. In the distance a long grey elevated road crosses the whole picture, resting on two grey concrete pillars that stand right of the green lane; city buildings behind. EXACTLY two blank sign boards side by side above the road, no small name plates; NO gantry. ', _GREEN_B),
    'mpc1': ('A wide city road leading up to an elevated road, seen from slightly above, rows of leafy green trees and low city buildings in the distance, a white metal fence, trees and apartment blocks on the right. On the far LEFT the single green lane with a white arrow that bends to the left runs up along the left side and then curves away to the LEFT, following a grey road with a solid yellow centre line and a metal guard rail that also curves away to the left. Right of the green lane a white-hatched gore with a small yellow-and-black crash cushion; then FOUR grey lanes with white straight arrows run STRAIGHT ahead, separated by white dashed lines (a narrow white-hatched strip between the first and the second), with a yellow dashed line near the right edge; these four lanes must stay plain dark-grey asphalt, never green. ONE wide blank sign board on a gantry above the road, no small name plate above it. ', _BLUE_B),
    'jad1': ('A big city intersection in front of a river bridge, seen from slightly above. In the foreground FOUR lanes behind a white stop line: one grey lane with a white left-turn arrow, TWO grey lanes with white straight arrows, and at the RIGHT the single green lane with a white arrow that bends to the right. The green lane runs forward and then curves to the RIGHT around the corner of a kerbed dark-green traffic island with a yellow edge line (lower right), ending at a side road with a white-barred pedestrian crossing. The three grey lanes must stay plain dark-grey asphalt, never green; beyond the stop line white dotted guide lines cross the intersection and the road continues ahead, curving gently to the left up onto the bridge between grey guard rails, toward the sign boards. Left of the lanes a double yellow centre line and the opposite carriageway with white dashes and a grey guard rail; pale apartment blocks and green trees at the upper left. On the right beyond the side road a grey-blue river with a curved grey railing, green trees and apartment towers. EXACTLY three blank sign boards side by side in one row above the road, no small name plates above them; NO pole, post or gantry. ', _GREEN_B),
    'mda2': ('A wide city expressway seen from slightly above, tall white apartment towers on the right and two office buildings on the left behind the signs. On the far LEFT the opposite carriageway with white dashed lines, separated by a painted median of yellow chevron hatching between two solid YELLOW lines. Then FIVE lanes: THREE grey lanes go straight ahead with white dashed lines and white straight arrows (the outer ones slanting slightly); the FOURTH lane is the single green lane with a white straight arrow, running straight ahead to the far end of the road and narrowing with distance; the FIFTH lane at the RIGHT is grey with a white arrow and leaves to the right. The four grey lanes must stay plain dark-grey asphalt, never green. Beside the right lane a grey paved verge with a low metal guard rail, a hedge and grass, and a side road with a short zebra marking joining from the right around a rounded grey paved corner with a white kerb line. One sign gantry above all lanes carrying FOUR blank boards side by side in one row. ', _GREEN_B),
    'gyd2': ('A wide riverside city expressway seen from slightly above: a long low grey concrete elevated road crosses in the distance, a parallel road behind a metal guard rail on the far left, green grass on the right, a tall grey building far right. FOUR grey lanes with white straight arrows (the left ones slant to the left), white dashed lines and a solid yellow line on the left, go straight ahead; then a white-hatched gore; on the RIGHT an exit ramp that splits in two: its LEFT lane is grey with a white straight arrow and curves away to the right in the middle distance behind a metal guard rail; its RIGHT lane is the single GREEN lane with a white straight arrow, which bends sharply to the RIGHT close to the viewer and leaves at the right edge of the picture, with a white edge line, a grey kerb and green grass beyond it. Every lane except that one must stay plain dark-grey asphalt, never green. One sign board on the right above: a wide blank board with a smaller blank name plate on top of its right end. ', _GREEN_B),
    'chd2': ('A two-lane city road beside a river, seen from slightly above. In the foreground TWO lanes: at the left ONE wide grey lane with a white U-turn arrow bending to the left; at the RIGHT the single green lane with a white straight arrow. The green lane runs straight ahead, narrowing, to the far end below the sign board, passing right of a yellow criss-cross box marking that lies across the left lane in the middle distance. Between the two lanes short white dashes. Right of the green lane a dark asphalt shoulder strip, a solid white edge line and a grey kerb strip, then green grass and a wide dark-blue river with a white bridge on piers in the distance. The left lane must stay plain dark-grey asphalt, never green. At the left a solid white edge line and big pale-grey concrete walls of a ramp structure with a metal guard rail; behind them tall pale apartment towers. ONE wide blank sign board above the road, no small name plate; NO pole, post or gantry. ', _GREEN_B),
    'hes2': ('A city road running UNDER a large elevated expressway, seen from slightly above: the dark concrete deck of the elevated road overhead on the right half, resting on round grey concrete pillars with yellow-and-black striped bases, each standing in a white-hatched island; tall white apartment blocks and city buildings on the left. On the far left, beyond a row of yellow-and-black posts on a low median, a separate road with white dashed lanes. Our side: a solid yellow line, then THREE lanes: at the left ONE grey lane with a white arrow that bends to the left; in the MIDDLE the single green lane with a white straight arrow, running straight ahead and narrowing toward the pillars, with a white dashed line on each side; at the right ONE grey lane with a white arrow that bends to the right, passing right of the pillar islands, with a yellow line curving away to the right. The two outer lanes must stay plain dark-grey asphalt, never green. A small sign board and a tall sign board on poles beside the pillars. ', _GREEN_B),
})
# --- 아홉 곳 끝
# v439 자주 다니시는 길 (운전자 2026-12-26 '35곳부터 그려 줘') mr08
JXT_SPOT.update({
    'mr08': ('A wide straight motorway seen from slightly above, running to the horizon near the centre. At the far left a very tall grey noise-barrier wall whose top steps down towards the horizon, in front of it the opposite road with white dashes, then a low light-grey concrete median with a metal rail. FOUR grey through lanes with white straight arrows and dashed lines, then ONE green lane with a white straight arrow directly beside them that runs straight away and only at its far end bends to the RIGHT. To the right of the green lane a double white line, a small hatched island with a grass tip, and a separate empty dark exit road that branches off and curves to the right in front of a big smooth green lawn, with a low dark-green line of trees behind. No buildings. Two sign boards directly side by side. NO pole, post or gantry near the boards, no extra boards. ', _GREEN_B),
    'mr09': ('A three-lane motorway exit ramp seen from slightly above, running between two very tall beige-grey noise-barrier walls with vertical steel posts on the left and on the right. On the left ONE dark lane with a white arrow runs straight on and away. In the middle ONE green lane with a white straight arrow, that curves smoothly to the RIGHT at the far end; between the left lane and the green lane a long thin hatched triangle of white stripes. On the right ONE dark lane with a white arrow beside the green lane, curving to the right the same way. Narrow strips of grass with guard rails at the foot of the walls, a small lawn far ahead in the middle. No buildings. Two sign boards directly side by side. NO pole, post or gantry near the boards, no extra boards. ', _GREEN_B),
})
# --- mr08 끝
# v439 자주 다니시는 길 (운전자 2026-12-26 '35곳부터 그려 줘') mr10
JXT_SPOT.update({
    'mr10': ('A wide straight expressway seen from slightly above, running to the horizon at the centre-left, passing under a grey concrete bridge with a railing that crosses the whole picture far ahead. Far left a few tall grey apartment towers behind the bridge, then the opposite road with white dashes, then a low pale concrete median with one thin dark-green stripe. Then ONE bus lane bordered by blue dashed lines, THREE dark through lanes with white straight arrows and dashed lines, a double white line. In the middle a narrow strip of dense green bushes between grey kerbs, ending in a small yellow-and-black striped warning board and a hatched triangle of white stripes. To the right of it TWO adjacent green lanes with white arrows, separated by a dark strip with white dashes, that swing in an S-shape: first to the right, then back to the left and away under the sign. At the far right another dark road curving away, a grass slope and one thick plain grey round post. A slim pale curved arch of the bridge at both upper corners. Only ONE sign board. No extra boards. ', _GREEN_B),
})
# --- mr10 끝
# v439 자주 다니시는 길 (운전자 2026-12-26 '35곳부터 그려 줘') mr11
JXT_SPOT.update({
    'mr11': ('A road junction seen from slightly above in front of dark-green wooded mountains, with a dense belt of green trees and one low flat brown brick building behind. On the left the opposite lanes curving away to the left, separated by a long slanted band of yellow diagonal hatching between yellow lines. In the middle ONE dark lane with a white straight arrow that runs ahead and bends to the left at the far end. Then a triangle filled with clean straight parallel horizontal white stripes, with four small orange traffic cones, a yellow-and-black striped warning board and two tall plain grey posts. On the right ONE green lane with a white curved right-turn arrow that swings to the RIGHT and runs away behind a grey metal railing. Along its outer side a pale walkway between two grey railings, a little lawn, a slim street lamp. One slim street lamp post at the left edge. Only ONE sign board, high up on the left of the centre. No other signs. No apartment towers, no city, nothing on the mountains. ', _GREEN_B),
})
# --- mr11 끝
# v439 자주 다니시는 길 (운전자 2026-12-26 '35곳부터 그려 줘') mr12
JXT_SPOT.update({
    'mr12': ('A small fork of a ramp seen from slightly above. On the left ONE dark lane with a white left-turn arrow, that curves away to the LEFT. On the right ONE green lane with a white curved right-turn arrow, that swings to the RIGHT and runs away to the right edge. Between them a dashed white line, then a small triangle of white stripes where they split. To the right of the green lane an empty dark strip with a white edge line. Bright green lawns on both sides behind light-grey steel guard rails, a light-grey guard rail running across the far side, a dense belt of dark-green forest and low wooded mountains behind it. No buildings. Two sign boards directly side by side. NO pole, post or gantry near the boards, no extra boards. ', _GREEN_B),
    'mr13': ('A wide straight motorway seen from slightly above, running to the horizon near the centre. On the left the opposite carriageway with thin white dashes curving away to the left, a low grey concrete median, a pale wall, some trees and rows of pale apartment blocks. THREE dark through lanes with white straight arrows and dashed lines, then a narrow white ladder-shaped marking, then TWO green lanes with white straight arrows separated by a dark strip with white dashes, that split off to the RIGHT of the ladder marking and run away beside the road. On the right a white edge line, a low concrete barrier, a flat green lawn, a plain dark-grey noise wall, and tall pale high-rise buildings behind. Two sign boards directly side by side. NO pole, post or gantry near the boards, no extra boards. ', _GREEN_B),
    'mr14': ('A wide straight motorway seen from slightly above. On the left the opposite carriageway with white dashes, a light-grey concrete median and a solid yellow line, and one slim curved light-grey gantry post near the left edge. FOUR dark through lanes with white straight arrows; between the first and the second lane ONE thin solid blue line, the others separated by white dashes. A low flat light-grey road bridge crosses the whole picture in the distance, in front of green trees and a low hazy skyline. On the right ONE green lane with a white curved right-turn arrow, that runs up, bends to the RIGHT around a small grass island with a small yellow-and-black striped board and a small triangle of white stripes, and disappears under the right end of the bridge. To the right of the green lane an empty dark lane with white dashes and a white edge line, then a lawn with a kerb. Two sign boards directly side by side. NO pole, post or gantry near the boards, no extra boards. ', _GREEN_B),
    'mr15': ('A wide straight motorway seen from slightly above between two tall grey noise barriers with thin steel posts and horizontal slats. FOUR dark through lanes with white straight arrows and dashed lines running straight away. Then a narrow white ladder-shaped marking, and TWO green lanes with white straight arrows separated by a dark strip with white dashes, that split off and curve to the RIGHT behind the right noise barrier. Behind the split a short grey wall end and green trees. On the left behind the barrier a belt of trees and a wooded mountain, on the right behind the barrier a few pale apartment towers. Two sign boards directly side by side. NO pole, post or gantry near the boards, no extra boards. ', _GREEN_B),
    'mr16': ('A city road beside a big concrete elevated motorway, seen from the driver seat. On the left ONE huge square concrete bridge pillar very close, its lower part painted with diagonal yellow and black warning stripes, and behind it the dark space under the elevated motorway with more grey pillars. ONE wide green lane with a small white straight arrow starts at the bottom of the picture, runs ahead, drifts to the right and then bends back to the LEFT into a narrow ramp going up beside the elevated motorway. Left of it a row of white dashes and a flat area with thin yellow stripes under the bridge; yellow kerb lines at the lower left and lower right. On the right a wide empty dark side road, a raised pavement island of reddish-grey paving with a light kerb, and behind it ONE plain smooth green grass slope rising to the right edge, with only empty blue sky above the slope. No apartment towers, no buildings, no trees and no hills on the skyline. Only ONE sign board, high up in the middle. No other signs, no pole or gantry. ', _BLUE_B),
})
# --- mr12 끝
# v439 자주 다니시는 길 (운전자 2026-12-26 '35곳부터 그려 줘') mr17
JXT_SPOT.update({
    'mr17': ('A wide road seen from slightly above, running to the horizon a little right of the centre. On the left the opposite carriageway, a grey wire-mesh fence with a light-grey steel guard rail and a solid yellow line, a meadow and leafy green trees, one slim street lamp. THREE dark through lanes with white arrows (the middle one points ahead and to the right) and dashed lines. Then a small triangle filled with straight parallel white stripes with a few orange traffic cones and a yellow-and-black striped warning board in front of a green lawn, and on the right ONE green lane with a white straight arrow, that runs up and swings to the RIGHT along the lawn to the right edge. On its outer side a white edge line, a lawn and a long low kerb wall painted with yellow and black blocks. Leafy trees on the right. No buildings. THREE sign boards: two small boards side by side far away near the horizon, and one bigger board on the right, below them, on two grey posts. No other signs. ', _GREEN_B),
})
# --- mr17 끝
# v439 자주 다니시는 길 (운전자 2026-12-26 '35곳부터 그려 줘') mr18
JXT_SPOT.update({
    'mr18': ('A motorway fork seen from slightly above, the whole road curving away to the LEFT. At the far left a green lawn inside the curve with a light-grey steel guard rail. Then ONE green lane with a white straight arrow that curves strongly to the LEFT, and right beside it TWO dark lanes with white straight arrows and white dashes curving the same way. To the right of them a long triangle of white stripes with a guard rail tip, then TWO dark lanes with white straight arrows that curve away on their own a little further to the right. A smooth green grass strip beside the right edge, then a very tall plain grey noise-barrier wall with horizontal slats and thin posts all along the right side. Far left a low light-grey steel truss barrier across the picture with low wooded hills behind it. No buildings. Two sign boards directly side by side. NO pole, post or gantry near the boards, no extra boards. ', _GREEN_B),
    'mr19': ('A motorway fork seen from slightly above, the whole road curving away to the LEFT. At the far left a green lawn inside the curve with a light-grey steel guard rail. Then ONE dark lane with a white straight arrow curving strongly to the LEFT, and right beside it TWO green lanes with white straight arrows, separated by a dark strip with white dashes, curving the same way. To the right of them a long triangle of white stripes with a guard rail tip, then TWO dark lanes with white straight arrows that curve away on their own a little further to the right. A smooth green grass strip beside the right edge, then a very tall plain grey noise-barrier wall with horizontal slats and thin posts all along the right side. Far left a low light-grey steel truss barrier across the picture with low wooded hills behind it. No buildings. Two sign boards directly side by side. NO pole, post or gantry near the boards, no extra boards. ', _GREEN_B),
    'mr20': ('A city bridge road seen from slightly above. On the left the opposite carriageway with white dashes behind a wide low light-grey concrete median, a light railing at the far left and a few tall pale-blue glass office towers behind it. A solid yellow line, then THREE dark through lanes with white straight arrows and white dashes running straight away to the horizon. A small triangle of white stripes with a grey concrete barrier end, and to the right of it ONE wide green lane with a white curved right-turn arrow that swings strongly to the RIGHT and disappears at the right behind a white bridge railing. Along the outside of the curve a white edge line and a white bridge railing with a grey-brown pavement behind it. Pale low buildings on the skyline. Two sign boards directly side by side. NO pole, post or gantry near the boards, no extra boards. ', _GREEN_B),
    'mr21': ('A wide riverside city motorway seen from slightly above, running to the horizon right of the centre. All along the left a tall retaining wall made of alternating brown and grey vertical panels with a green bushy slope above it, a thin metal guard rail and a solid yellow line at its foot. FOUR dark through lanes with white straight arrows and white dashes. Then a very narrow pointed triangle of white lines with a few small orange traffic cones and one small yellow-and-black striped board, and to the right of it ONE green lane with a white curved right-turn arrow, that runs up and bends to the RIGHT around green bushes. On the right a white edge line, a grey kerb, green trees and a small piece of dark blue river. Far behind a pale-grey low skyline. Three sign boards directly side by side in one row. NO pole, post or gantry near the boards, no extra boards. ', _GREEN_B),
    'mr22': ('A very wide city motorway seen from slightly above, running to the horizon left of the centre, wide open clear blue sky. On the left the opposite carriageway behind a long light-grey guard rail with a strip of grass. THREE dark through lanes with white straight arrows and white dashes, a solid white double line, then TWO more dark lanes with white straight arrows that bend away to the right in the distance. Then a triangle of white stripes with ONE small yellow-and-black striped board at its tip, and to the right of it ONE green lane with a white curved right-turn arrow, and beside it ONE dark lane with a white curved right-turn arrow; both swing strongly to the RIGHT side by side. Dense green trees behind the fork and at the right edge, a low guard rail along the outside of the curve, low hazy hills on the horizon, one flat road bridge very far away. No buildings. Two sign boards near each other. NO pole, post or gantry near the boards, no extra boards. ', _GREEN_B),
    'mr23': ('A very wide city motorway seen from slightly above, running to the horizon left of the centre, wide open clear blue sky. On the left the opposite carriageway behind a long light-grey guard rail with a strip of grass. THREE dark through lanes with white straight arrows and white dashes, a solid white double line, then TWO more dark lanes with white straight arrows that bend away to the right in the distance. Then a triangle of white stripes with ONE small yellow-and-black striped board at its tip, and to the right of it ONE dark lane with a white curved right-turn arrow, and beside it at the outside ONE green lane with a white curved right-turn arrow; both swing strongly to the RIGHT side by side. Dense green trees behind the fork and at the right edge, a low guard rail along the outside of the curve, low hazy hills on the horizon, one flat road bridge very far away. No buildings. Two sign boards near each other. NO pole, post or gantry near the boards, no extra boards. ', _GREEN_B),
    'mr24': ('A wide city motorway seen from slightly above between two big smooth green lawns. On the left a large dark area filled with thin parallel white stripes, then ONE wide green lane with a white straight arrow that starts at the bottom left corner, runs up towards the centre and at its far end bends to the LEFT. A solid white line, then FOUR dark through lanes with white straight arrows and white dashes running straight away. On the right a long narrow triangle of white stripes, an empty dark side road and five small yellow road barrels along its edge. Behind the left lawn a dark-green hedge and rows of tall pale apartment blocks at the top left corner only. Three sign boards directly side by side in one row. NO pole, post or gantry near the boards, no extra boards. ', _GREEN_B),
    'mr25': ('A riverside city motorway seen from slightly above. FOUR dark through lanes with white straight arrows and white dashes that bend away to the LEFT, along a light-grey guard rail with a green lawn on the left. A white ladder-shaped marking, and to the right of it ONE green lane with a white arrow that starts at the bottom right, narrows and runs up to the LEFT beside the through lanes. To the right of it a dark empty exit road with a white arrow that bends away to the RIGHT around a lawn with green bushes and a guard rail; at the point between them one small yellow-and-black striped board. A flat light-grey elevated railway bridge on two grey pillars crosses the whole picture in the distance, below it a pale skyline and a wide low white building with a small dome; one tall pale stepped tower above the bridge right of the centre. Only ONE sign board. NO pole, post or gantry near the board, no extra boards. ', _GREEN_B),
    'mr26': ('A big city road junction seen from the driver seat. ONE very wide green lane with a small white straight arrow starts at the bottom left, runs up and curves gently to the RIGHT to join a wide dark road that crosses in the distance. Left of it a white ladder-shaped marking and the wide dark road with many white dashes. Right of it, behind thick white dashes, ONE wide dark lane with a white curved right-turn arrow that bends to the RIGHT around a raised traffic island of light-grey paving stones with a kerb and a small curved metal railing. Behind the crossing road a flat bright green lawn, a line of low green bushes and a row of pale low apartment blocks far away. Only ONE sign board. NO pole, post or gantry near the board, no extra boards. ', _GREEN_B),
    'mr27': ('A wide city road seen from slightly above. FOUR dark lanes with white straight arrows and white dashes that run up and bend away to the LEFT. A solid white double line, then ONE green lane with a white straight arrow that runs up and bends to the LEFT together with them, another solid white double line, and at the right edge ONE dark lane with a white straight arrow. On the left a flat green lawn with a kerb, on it one monument of three tall slim golden square columns on a golden base, a low grey wall behind it, and in the lower left corner a few yellow stripes on the asphalt. On the right a low light-grey metal fence and a dense dark-green wooded hill. No buildings. Three sign boards directly side by side in one row. NO pole, post or gantry near the boards, no extra boards. ', _GREEN_B),
    'mr28': ('A city road seen from the driver seat. ONE wide green lane with a white straight arrow starts at the bottom left, runs straight ahead and climbs onto a narrow ramp between two low light-grey concrete walls. Left of it a white ladder-shaped marking, and further left a wide dark road with white dashes curving away behind a lawn. Right of the green lane white dashes, a solid white line and a small patch of white stripes, then ONE wide dark lane with a white straight arrow running straight ahead beside the ramp. On the right a kerb, a row of short black posts with yellow tops, and a smooth green grass slope. In the distance at the left a flat grey-and-teal elevated bridge with low wooded hills, at the right behind the boards one tall pale building with a dark-brown roof. Two sign boards directly side by side. NO pole, post or gantry near the boards, no extra boards. ', _GREEN_B),
})
# --- mr18 끝
# v439 자주 다니시는 길 (운전자 2026-12-26 '35곳부터 그려 줘') mr29
JXT_SPOT.update({
    'mr29': ('A road fork seen from the driver seat. On the left ONE dark lane with a white straight arrow that runs ahead and bends a little to the LEFT; at its left a white ladder-shaped marking and a high rounded retaining wall of light-grey rough stone blocks. In the middle a pointed island painted with solid YELLOW lines and yellow diagonal stripes. To the right of it ONE very wide green lane with a white straight arrow that swings strongly to the RIGHT. Along the outside of that curve a dark strip, a solid yellow line, a light-grey kerb and a smooth green lawn. Behind the fork a smooth green grassy hill with a row of low bushes, and a few tall white apartment blocks behind the board. Only ONE sign board. NO pole, post or gantry near the board, no extra boards. ', _BLUE_B),
    'mr30': ('A city motorway exit seen from the driver seat, three branches. In the middle ONE green lane with a white straight arrow that runs dead straight ahead to the horizon and gets narrower. Left of it ONE dark lane with a white curved left-turn arrow that runs up beside a plain light-grey concrete wall with a thin metal railing on top. Right of it a triangle of white stripes with a grey concrete barrier end behind it, and ONE dark lane with a white curved right-turn arrow that bends strongly to the RIGHT beside a rounded light-grey concrete wall. At the top left corner the underside of a big curved blue-grey elevated bridge girder passes overhead. Far right a strip of green grass, a hedge and a few tall white apartment blocks. Only ONE sign board. NO pole, post or gantry near the board, no extra boards. ', _GREEN_B),
    'mr31': ('A city crossroads seen from the driver seat, NO sign boards at all. ONE wide green lane with a white curved left-turn arrow runs from the bottom centre over a zebra crossing and then swings strongly to the LEFT and leaves the picture at the left edge in the middle. Left of it ONE dark lane with a white curved left-turn arrow, then a solid yellow double line and the dark opposite lanes with white dashes. Right of it ONE dark lane with a white straight arrow, a solid yellow line, a grey kerb and a reddish-brown brick pavement. White zebra crossing blocks across the road. Behind the crossing a dark road goes down into an underpass between two green metal railings, with a dense group of dark-green trees behind it. At the left a big red-brown brick church building with tall narrow blue windows, at the right a tall white apartment block with many windows and a low light-grey wall. ', _GREEN_B),
    'mr32': ('A road leading to a flat roundabout seen from the driver seat. On the left ONE wide dark lane with a white straight arrow. A thin pointed triangle of white stripes, and to the right of it ONE very wide green lane with a white straight arrow that runs straight ahead and at its far end bends sharply to the RIGHT along the roundabout. Behind it the dark roundabout with a flat yellow-orange painted centre disc, yellow lines and white dashes. On the left a high plain brown-grey concrete retaining wall with a green grass slope behind it, a grass strip and a kerb; on the right a kerb and a big smooth green lawn. Behind the board at the right edge two tall grey modern office buildings. Only ONE white sign board. NO pole, post or gantry near the board, no extra boards. ', 'pure white (#FFFFFF)'),
    'mr33': ('A motorway ramp fork seen from the driver seat. On the left ONE wide dark lane with a white curved left-turn arrow that bends to the LEFT. A small triangle of white stripes with a grass island and a low guard rail behind it. On the right ONE wide green lane with a white curved right-turn arrow that swings strongly to the RIGHT. On both sides a white edge line, a light-grey steel guard rail and a big smooth green grass slope. Low hazy hills on the horizon. No buildings. Two sign boards directly side by side. NO pole, post or gantry near the boards, no extra boards. ', _GREEN_B),
    'mr34': ('A wide motorway seen from slightly above. FOUR dark through lanes with white straight arrows and white dashes that run up and curve strongly away to the LEFT, along a light-grey concrete median with one green stripe; left of the median the opposite carriageway with many white dashes. Right of the through lanes a white ladder-shaped line, and then TWO green lanes with white straight arrows, separated by a dark strip with white dashes, that start at the bottom right corner and run straight up to the LEFT, getting narrow. Right of them a dark shoulder, a kerb and a green grass strip with a thin wire fence, behind it a low brown noise-barrier wall on a light-grey base and one pale plain building. A dense dark-green hedge behind the exit and dark wooded hills on the horizon. Two sign boards directly side by side. NO pole, post or gantry near the boards, no extra boards. ', _GREEN_B),
    'mr35': ('A motorway ramp fork seen from slightly above. On the far left a wide dark empty road with a big area of white diagonal stripes behind a white line. Then ONE wide dark lane with a white straight arrow running up. Right of it, after white dashes and a small patch of white stripes, ONE wide green lane with a white straight arrow that runs up in a soft S-curve and gets narrow, going onto a small ramp between low light-grey walls. On the right a white edge line, a dark shoulder, a kerb with a light-grey steel guard rail and a big smooth bright green grass hill. Far left a long low grey wall and low wooded hills on the horizon. No buildings. Two sign boards directly side by side. NO pole, post or gantry near the boards, no extra boards. ', _GREEN_B),
    'mr36': ('A wide motorway seen from slightly above. On the left the opposite carriageway behind a light-grey concrete median. THREE dark through lanes with white straight arrows and white dashes running straight away to the horizon left of the centre. A long narrow triangle of white stripes, and to the right of it a three-lane exit that curves strongly to the RIGHT: TWO dark lanes with white straight arrows and white dashes, and at the right edge ONE green lane with a white straight arrow. Along the outside of the curve a white line, a light-grey guard rail and a green lawn. Behind the fork a big smooth green lawn with a thin guard rail, a long flat grey-and-teal road bridge crossing far behind it, and blue-green hills on the horizon. No buildings. Two sign boards directly side by side. NO pole, post or gantry near the boards, no extra boards. ', _GREEN_B),
    'mr37': ('A motorway ramp fork seen from the driver seat. On the left TWO dark lanes with white straight arrows and white dashes that run up and bend to the LEFT. A small triangle of white stripes with one small yellow-and-black striped board and a few tiny orange cones at its tip. Right of it ONE wide green lane with a white straight arrow that runs up, gets narrow and bends to the RIGHT. On both sides a white edge line, a light-grey steel guard rail and dense round green trees on grass. In the distance a flat grey-and-teal road bridge and low blue hills. No buildings. Two sign boards with a small gap of clear sky between them. NO pole, post or gantry near the boards, no street lamp, no extra boards. ', _GREEN_B),
    'mr38': ('A road fork seen from the driver seat. On the left ONE dark lane with a white straight arrow that runs up and bends gently to the RIGHT in the distance. A thin pointed triangle of white stripes with one small yellow-and-black striped board at its tip. Right of it TWO green lanes with white curved right-turn arrows, separated by a dark strip with white dashes, that run up and bend to the RIGHT behind a wall. On the left a low guard rail, a green lawn and several big leafy green trees. All along the right side a dark-grey pavement and a very tall plain light-grey concrete noise-barrier wall with vertical posts, that curves into the picture. No buildings. Two sign boards with a small gap of clear sky between them. NO pole, post or gantry near the boards, no street lamp, no extra boards. ', _GREEN_B),
    'mr39': ('A wide motorway seen from slightly above. On the left the opposite carriageway with white dashes behind a light-grey concrete median. FOUR dark through lanes with white straight arrows and white dashes running straight away to the horizon left of the centre. A big long triangle filled with white cross stripes that ends at a rounded light-grey concrete wall. To the right of it a two-lane exit that curves strongly to the RIGHT: ONE dark lane with a white straight arrow, and beside it at the outside ONE green lane with a white straight arrow. Behind the wall a big flat bright green lawn. A long low light-grey road bridge crosses far behind on the horizon, with low hazy hills. No buildings. Two sign boards directly side by side. NO pole, post or gantry near the boards, no extra boards. ', _GREEN_B),
    'mr40': ('A motorway fork on a bridge seen from slightly above. On the left the opposite carriageway behind a wide plain light-grey concrete median wall. TWO dark lanes with white straight arrows and white dashes that run straight up. Then white dashes, a small patch of white stripes, and to the right of it TWO green lanes with white curved right-turn arrows, separated by a dark strip with white dashes, that swing strongly to the RIGHT side by side. Along the outside of the curve a white line and a rounded light-grey concrete wall with a small green lawn behind it. Far behind on both sides a long row of pale-grey apartment blocks on the skyline. Two sign boards directly side by side. NO pole, post or gantry near the boards, no extra boards. ', _GREEN_B),
})
# --- mr29 끝
# v439 자주 다니시는 길 (운전자 2026-12-26 '35곳부터 그려 줘') mr41
JXT_SPOT.update({
    'mr41': ('A sunken motorway between two high noise-barrier walls, seen from slightly above. On the left the opposite carriageway behind a wide light-grey concrete median. THREE dark through lanes with white straight arrows and white dashes running straight away to the horizon in the centre. A solid white double line, and to the right of it TWO green lanes with white straight arrows, separated by a dark strip with white dashes, that run straight up beside the through lanes and get narrow; at the right edge ONE more dark lane with a white straight arrow. A kerb with a thin strip of grass, and a very tall plain grey-brown noise-barrier wall made of flat panels with thin vertical posts along the whole right side, a similar lower wall along the far left with a few tree tops behind it. No buildings. Two sign boards directly side by side. NO pole, post or gantry near the boards, no extra boards. ', _GREEN_B),
    'mr42': ('A city road going down into an underpass, seen from the driver seat. TWO wide green lanes with white straight arrows, separated by a narrow dark strip with white dashes, run straight ahead and get narrow, down into a dark tunnel mouth below the board. A solid yellow line along the left edge and a low light-grey concrete wall; behind that wall the dark opposite carriageway coming out of two black tunnel openings in a plain light-grey concrete portal. Right of the green lanes a white ladder-shaped marking and a solid white line, then ONE dark lane with a white curved right-turn arrow that runs up beside the tunnel. All along the right side a high plain light-grey concrete retaining wall. Above the portal at the top left a teal-green glass noise barrier and a few pale apartment blocks. Only ONE sign board. NO pole, post or gantry near the board, no extra boards. ', _BLUE_B),
    'mr43': ('A wide city road junction seen from slightly above. THREE dark lanes with white straight arrows and white dashes running straight away to the horizon in the centre; left of them a solid YELLOW double line with a long narrow yellow hatched island, and the dark opposite lanes with white dashes. On the right a pointed island painted with yellow lines and yellow stripes, and to the right of it ONE wide green lane with a white straight arrow that swings strongly to the RIGHT and leaves the picture at the right edge. Along the outside of the curve a solid yellow line, a dark strip, a light-grey kerb and a green lawn. Behind the island a smooth green lawn with one narrow grey footpath and dense dark-green trees. At the left a row of plain low grey city buildings. Low hills on the horizon. Two sign boards directly side by side. NO pole, post or gantry near the boards, no extra boards. ', _GREEN_B),
    'mr44': ('A motorway ramp fork between concrete walls, seen from slightly above. On the left ONE dark lane with a white straight arrow that runs up and curves to the LEFT beside a wide light-grey concrete wall; behind that wall another dark curved road. A solid white line and a small patch of white stripes, and to the right of it ONE wide green lane with a white straight arrow that runs up in a soft S-curve, first a little to the left and then to the RIGHT, and gets narrow. Right of the green lane white dashes, ONE dark empty lane without any arrow, a white edge line and a light-grey concrete wall. Behind it a long flat light-grey elevated road with a grey noise barrier crosses the whole picture, with green bushes below it, a few pale apartment blocks at the far right and one blue-grey mountain at the left. Two sign boards directly side by side. NO pole, post or gantry near the boards, no extra boards. ', _GREEN_B),
    'mr45': ('A wide city road seen from slightly above. THREE dark lanes with white straight arrows and white lines running straight away to the horizon in the centre; left of them a solid YELLOW double line with a yellow hatched island, and the dark opposite lanes with white dashes. On the right a long narrow triangle of white stripes with a guard rail and dense dark-green bushes behind it, and to the right of it ONE green lane with a white curved right-turn arrow that swings strongly to the RIGHT. Along the outside of the curve a white line, a light-grey kerb, a pale reddish brick pavement with a thin metal railing and a plain white rounded concrete wall. A big flat light-grey elevated railway bridge crosses the whole picture behind the board, below it a few pale buildings far away and green bushes. Only ONE sign board. NO pole, post or gantry near the board, no extra boards. ', _BLUE_B),
    'mr46': ('A country road junction seen from slightly above. On the left the opposite carriageway behind a light-grey steel guard rail and a solid yellow line, everything curving away to the LEFT. TWO dark lanes with white straight arrows and white dashes. A solid white double line, and to the right of it ONE green lane with a white straight arrow that starts at the bottom centre, runs up and bends a little to the LEFT, getting narrow. Right of it a long rounded traffic island with a light-grey kerb and guard rail, then ONE dark lane with a white straight arrow, a white zebra crossing block farther up, and at the right edge a pale blue-grey footpath with a white railing and a green lawn. In the distance a flat grey-green road bridge and low dark hills; at the right one plain low brown brick building and one white-and-red apartment block. Only ONE sign board. NO pole, post or gantry near the board, no extra boards. ', _GREEN_B),
    'mr47': ('A wide motorway seen from slightly above. On the left the opposite carriageway behind a wide plain light-grey concrete median wall. THREE dark through lanes with white straight arrows and white dashes running straight away to the horizon in the centre. A very narrow long triangle of white lines with ONE small yellow-and-black striped board at its tip, and to the right of it ONE green lane with a white straight arrow that runs up and gets narrow, and beside it ONE dark lane with a white straight arrow that bends away to the RIGHT. A white edge line, a light-grey kerb with a low guard rail, and dense bright-green trees all along the right side; trees and grass on the far left too. No buildings. Two sign boards close to each other. NO pole, post or gantry near the boards, no street lamp, no extra boards. ', _GREEN_B),
    'mr48': ('A motorway ramp fork seen from the driver seat. On the left ONE wide green lane with a white straight arrow that starts at the bottom left, runs up to the right and then curves back to the LEFT. A white dashed line and a small patch of white stripes with a guard rail tip behind it, and to the right of it TWO dark lanes with white straight arrows, separated by white dashes, that run up and bend to the RIGHT. On both sides a white edge line, a light-grey steel guard rail and big smooth olive-green lawns. A thin guard rail and a few low bushes on the horizon, wide clear sky. No buildings. Two sign boards directly side by side. NO pole, post or gantry near the boards, no extra boards. ', _GREEN_B),
})
# --- mr41 끝
# v439 자주 다니시는 길 (운전자 2026-12-26 '35곳부터 그려 줘') mr49
JXT_SPOT.update({
    'mr49': ('A riverside ramp fork seen from the driver seat. On the left ONE wide green lane with a white straight arrow that starts at the bottom left, runs up to the right and lies over to the RIGHT near the horizon, getting very narrow. A white ladder-shaped marking to the right of it, then ONE very wide dark lane with a white straight arrow that runs up to the horizon and gets a second narrow lane merging in from the right with white dashes. On the left a light-grey steel guard rail, dense green bushes behind it and far away a long row of pale apartment blocks with low blue hills. On the right a light-grey kerb, a strip of bright-green lawn, a narrow brown footpath, and a tall curved transparent noise barrier with grey steel frames, dark-green trees behind it. A few slim red-and-white plastic posts at the tip of the island. Only ONE sign board. NO pole, post or gantry near the board, no extra boards. ', _GREEN_B),
    'mr50': ('A motorway junction in open country seen from slightly above. On the left the opposite carriageway with a ramp behind a wide light-grey concrete median. THREE green lanes with white straight arrows, separated by dark strips with white dashes, run straight away to the horizon in the centre and get narrow. A white dashed line with a solid white line beside it, a pointed patch of white stripes farther up, and to the right of it TWO dark lanes with white straight arrows, separated by white dashes, that run up and then bend strongly to the RIGHT. Smooth green grassy slopes on both sides, light-grey guard rails along the bends, a thin wire fence at the right edge. Clear sky, no buildings. Two sign boards directly side by side. NO pole, post or gantry near the boards, no extra boards. ', _GREEN_B),
    'mr51': ('A city ramp fork seen from the driver seat. TWO wide green lanes with white straight arrows, separated by a dark strip with white dashes, start at the bottom left and centre, run up and then curve to the LEFT, getting narrow below the board. A solid YELLOW line along their left edge and dark opposite lanes with yellow and white lines far on the left. To the right of the green lanes a white dashed line that becomes a narrow patch of white stripes, then ONE wide dark lane with a white straight arrow and a solid YELLOW line along its right edge. On the right a light-grey guard rail and a very big smooth green grassy slope that fills the right side up to the top; a smaller green slope at the far left. Far away at the upper left a row of many tall pale-grey APARTMENT TOWERS with windows, side by side with small gaps, and a low dark hill behind them; no wall, no bridge. Only ONE sign board. NO pole, post or gantry near the board, no extra boards. ', _BLUE_B),
    'mr52': ('A country junction seen from slightly above. On the left the opposite carriageway and a light-grey concrete median wall with a thin BLUE stripe along it, a solid yellow line beside it. TWO dark lanes with white straight arrows and white dashes that run up and then curve to the LEFT. A white dashed line with a solid white line beside it and a small patch of white stripes, and to the right of it ONE green lane with a white right-turn arrow that runs up and then swings strongly to the RIGHT, getting very narrow, and leaves the picture at the right edge. Light-grey steel guard rails along the bends and wide smooth bright-green lawns. Dense dark-green woods and low hills on the horizon. No buildings. Two sign boards directly side by side. NO pole, post or gantry near the boards, no extra boards. ', _GREEN_B),
    'mr53': ('A motorway toll approach seen from the driver seat, every lane curving strongly to the LEFT towards a small distant toll plaza at the left edge. At the left TWO green lanes with white straight arrows, separated by a dark strip with white dashes, that start at the bottom left, run up and bend to the LEFT, getting narrow. Left of them a white double line, a narrow strip of grass with a kerb and one more dark road. To the right of the green lanes TWO dark lanes with white straight arrows and white dashes that bend to the LEFT as well, and a solid white edge line. On the right a long light-grey steel guard rail and a wide bright-green meadow, dense dark-green woods at the right behind the boards. A thin blue toll roof far away at the left edge. Two sign boards directly side by side. NO pole, post or gantry near the boards, no extra boards. ', _GREEN_B),
    'mr54': ('A wide motorway in flat open country seen from slightly above. On the left the opposite carriageway behind a wide light-grey concrete median. FOUR narrow dark through lanes with white straight arrows and white dashes running straight away to the horizon in the centre. A white ladder-shaped marking and a narrow light-grey concrete wall, and to the right of it TWO green lanes with white straight arrows, separated by a dark strip with white dashes, that run up beside the wall, get narrow and then turn to the RIGHT onto a long flat bridge that crosses the right side of the picture at the horizon. One thick concrete pier under that bridge at the right. A light-grey guard rail and a wire fence beside the ramp, wide smooth green lawns on both sides, low blue hills far away. No buildings. Two sign boards directly side by side. NO pole, post or gantry near the boards, no extra boards. ', _GREEN_B),
    'mr55': ('A country motorway exit seen from slightly above. On the left the opposite carriageway behind a wide light-grey concrete median wall. THREE dark through lanes with white straight arrows and white dashes running straight away to the horizon in the centre. A white ladder-shaped marking, and to the right of it ONE green lane with a white straight arrow that starts at the bottom right, runs up to the left and then bends to the RIGHT, getting narrow. White edge lines, a light-grey concrete kerb wall and dense dark-green bushes and woods all along the right side; green bushes at the far left, low blue-green hills on the horizon. No buildings. Only ONE sign board. NO pole, post or gantry near the board, no extra boards. ', _GREEN_B),
    'mr56': ('A country road fork seen from the driver seat. ONE wide green lane with a white straight arrow starts at the bottom left, runs straight up and gets narrow below the boards. A white dashed line, a pointed white ladder-shaped marking, and to the right of it ONE wide dark lane with a white curved right-turn arrow that runs up and bends to the RIGHT, with a solid white edge line. Along the left edge a solid white line, a dark strip with a row of seven slim red-and-white plastic posts, and a light-grey concrete barrier with a steel rail. Dense dark-green conifer trees on the left, and a big dark-green wooded slope with a light-grey kerb along the right side. No buildings. Two sign boards directly side by side. NO pole, post or gantry near the boards, no extra boards. ', _GREEN_B),
    'mr57': ('A suburban road junction seen from slightly above. On the left the dark opposite lanes with white dashes, then a long narrow YELLOW hatched strip with a row of slim red-and-white plastic posts and a low railing. TWO dark lanes with white straight arrows and white dashes running straight away to the horizon in the centre. A solid white double line, and to the right of it ONE green lane with a white curved right-turn arrow that starts at the bottom centre, runs up to the left and then swings to the RIGHT, getting narrow. Right of it a dark side road around a long pointed traffic island with a kerb and bushes on it. Wide bright-green lawns, a few round trees, low blue hills, a flat light-grey road bridge far away. No street lamps. Only ONE sign board. NO pole, post or gantry near the board, no extra boards. ', _GREEN_B),
    'mr58': ('A wide motorway in flat open country seen from slightly above. On the left the opposite carriageway behind a wide light-grey concrete median. THREE dark through lanes with white straight arrows and white dashes running straight away to the horizon in the centre. A white ladder-shaped marking, and to the right of it ONE green lane with a white straight arrow that starts at the bottom right, runs up to the left and then bends to the RIGHT, getting narrow. White edge lines, a light-grey steel guard rail along the outside of the bend and wide smooth bright-green lawns. Far away at the left a long row of pale apartment blocks, low green hills at the right. Only ONE sign board. NO pole, post or gantry near the board, no extra boards. ', _GREEN_B),
    'mr59': ('A big city crossroads seen from slightly above. TWO wide green lanes with small white left-turn arrows, separated by a dark strip with white dashes, start at the bottom left and centre, run up to the crossing and then turn sharply to the LEFT, leaving the picture at the left edge as one narrow band. Left of them the dark opposite lanes with white dashes and a small yellow hatched island with a low black fence. To the right of the green lanes a white dashed line and ONE wide dark lane with a small white right-turn arrow and a yellow line at the right edge; farther up a small traffic island with grass and yellow lines around it. Behind the crossing a light-grey concrete overpass runs across the very top of the picture, with one round concrete pier at the right, dense dark-green trees and a clipped green hedge below it, a red brick footpath corner. No sky, no buildings. Three sign boards directly side by side. NO pole, post or gantry near the boards, no extra boards. ', _BLUE_B),
    'mr60': ('The approach to a small motorway toll plaza on a hill, seen from the driver seat. Dark lanes with white dashes run up and get narrow. In the centre ONE green lane with a white straight arrow that starts at the bottom centre-left, runs straight up and gets narrow; to the right of it a dark strip with white dashes and ONE more green lane with a white straight arrow that starts at the bottom right corner, runs up to the left and gets narrow below the board. At the left TWO dark lanes with white straight arrows that bend away to the LEFT, light-grey kerbs between them. Three slim orange posts under the board where the lanes split. On the right a white edge line, a light-grey concrete retaining wall with a slim white railing on top, and a dark-green wooded mountain. A light-grey concrete toll building at the far left edge. One very wide sign board. NO other board. ', _GREEN_B),
    'mr61': ('A country road junction seen from slightly above. On the left the opposite lanes behind a light-grey steel railing and a solid yellow line. TWO dark lanes with white straight arrows and white dashes that run up, bend a little to the LEFT and climb a long flyover to the horizon at the upper left. A solid white line, and to the right of it ONE green lane with a white curved right-turn arrow that starts at the bottom centre, runs up and then swings strongly to the RIGHT, getting very narrow, and leaves the picture at the right edge. In the fork a small yellow-and-black striped marker and four slim red-and-white plastic posts. Light-grey steel guard rails along the bend, a green meadow and dense dark-green bushes at the right, dense woods and a low mountain behind. No buildings, no street lamps. One big sign board and below it one small sign board. NO pole, post or gantry near the boards, no extra boards. ', _GREEN_B),
    'mr62': ('A motorway ramp fork in open country seen from the driver seat. ONE very wide dark lane with a white straight arrow starts at the bottom left and runs straight up to the horizon to the right. A white dashed line with a solid white line beside it and a pointed patch of white stripes, and to the right of it ONE very wide green lane with a white straight arrow that starts at the bottom right, runs up to the left and then swings to the RIGHT, getting narrow, and leaves the picture at the right edge. Along the right edge of the green lane a white line with short slanted white strokes. On the left the opposite carriageway and a long low yellow-and-black striped rubber barrier with a short steel guard rail at its end. Light-grey guard rails along the bend, wide smooth green lawns, low green hills, a flat road bridge far away at the right. No buildings. Two sign boards directly side by side. NO pole, post or gantry near the boards, no extra boards. ', _GREEN_B),
    'mr63': ('An airport road junction in flat open country seen from the driver seat. ONE dark lane with a white straight arrow at the bottom left that runs up to the right, a solid YELLOW line along its left edge and a wide low light-grey concrete kerb beside it, then the dark opposite lanes. In the centre ONE wide green lane with a white straight arrow that starts at the bottom centre, runs up and then swings strongly to the RIGHT, getting very narrow, and leaves the picture at the right edge. A pointed patch of white stripes in the fork to the left of it. To the right a white dashed line and ONE dark lane with a white straight arrow that bends to the RIGHT beside it, with a solid YELLOW line along its right edge. A light-grey kerb and very wide smooth bright-green lawns, a thin line of dark-green trees on the horizon. No buildings. Two sign boards directly side by side. NO pole, post or gantry near the boards, no extra boards. ', _GREEN_B),
    'mr64': ('A city expressway junction seen from slightly above. THREE narrow dark lanes with white straight arrows and white dashes that run up and curve to the LEFT below a flat light-grey concrete overpass that crosses the left half of the picture; the opposite carriageway behind a light-grey concrete median at the left. To the right of them ONE green lane with a small white right-turn arrow that starts at the bottom centre-right, runs up to the left and gets narrow, ending just below the boards. A solid white double line and a small patch of white stripes, and to the right of it ONE dark lane with a white curved arrow that bends away to the RIGHT, light-grey guard rails along the bend. A very big smooth bright-green grassy slope fills the right side behind the boards, with dark-green woods along its top. No buildings. Two sign boards directly side by side. NO pole, post or gantry near the boards, no extra boards. ', _GREEN_B),
    'mr65': ('A ramp fork seen from the driver seat. ONE very wide green lane with a small white left-turn arrow fills the bottom left, runs up to the right and gets narrow below the board. A thick white dashed line, a small patch of white stripes, and to the right of it ONE wide dark lane with a small white curved arrow that runs up and bends away to the RIGHT, where the road surface turns dark red. On the left a solid white line, a light-grey steel guard rail and the dark opposite lanes. On the right a white edge line, a light-grey concrete kerb and a tall grey steel mesh fence. Big smooth green grassy slopes on both sides with dark-green wooded hills behind. No buildings. Only ONE sign board. NO pole, post or gantry near the board, no extra boards. ', _BLUE_B),
    'mr66': ('A city road inside a large noise-barrier canopy, seen from slightly above: grey steel frames and pale translucent panels cover the top and both sides, no open sky. THREE dark lanes with white straight arrows, separated by thin solid white lines, run straight away in the centre and go down into two small dark tunnel mouths far away. At the left the opposite lanes behind a light-grey steel railing. A white ladder-shaped marking and a solid white line, and to the right of it ONE green lane with a white straight arrow that starts at the bottom right corner, runs up to the left beside the tunnel and gets narrow. A solid YELLOW double line along its right edge, then a light-grey concrete wall with tall grey steel posts and pale panels above it. One very wide sign board. NO other board, NO lamp. ', _BLUE_B),
    'mr67': ('A city road seen from the driver seat. At the left edge ONE green lane with a white straight arrow that starts at the bottom left corner, runs up to the right, gets narrow and goes down into an underpass below the board, with a solid YELLOW double line along its left edge. To the right of it a white dashed line, a pointed YELLOW hatched island with a small concrete block at its end, and THREE dark lanes with white straight arrows and white dashes that run up and bend a little to the LEFT. A solid YELLOW double line along the right edge. Plain light-grey concrete retaining walls on both sides, with a slim white railing on top at the right. Behind them rows of tall white apartment blocks with many blue windows at the left and at the right, a grey concrete overpass at the left and a low plain grey building at the right. Only ONE sign board. NO pole, post or gantry near the board, no extra boards. ', _BLUE_B),
    'mr68': ('A country road junction seen from slightly above. On the left the dark opposite lanes behind a light-grey steel railing and a solid YELLOW line. TWO dark lanes with white straight arrows and white dashes running straight away to the horizon at the upper centre. A solid white line and a small patch of white stripes with ONE small yellow-and-black striped marker at its tip, and to the right of it ONE green lane with a white curved right-turn arrow that starts at the bottom centre, runs up to the left and then swings strongly to the RIGHT, getting very narrow. White edge line, light-grey steel guard rail along the bend and a slope with dense green bushes and a few small orange flowers at the right. Green trees on the left, a dark-green mountain and far blue mountains on the horizon. No buildings, no street lamps. Only ONE sign board. NO pole, post or gantry near the board, no extra boards. ', _GREEN_B),
    'mr69': ('A wide motorway in flat open country seen from slightly above. On the left the opposite carriageway behind a light-grey concrete median with a low railing. FOUR dark through lanes with white straight arrows, separated by thin solid white lines, running straight away to the horizon in the centre. A white ladder-shaped marking, and to the right of it ONE green lane with a white straight arrow that starts at the bottom right corner, runs up to the left and then bends to the RIGHT, getting narrow. White edge lines, a light-grey kerb with a low guard rail along the outside of the bend and wide smooth bright-green lawns. A few very pale apartment blocks far away at the right edge, a thin dark line of trees at the left. Four sign boards directly side by side in one row. NO pole, post or gantry near the boards, no extra boards. ', _GREEN_B),
})
# --- mr49 끝
# v439 자주 다니시는 길 (운전자 2026-12-26 '35곳부터 그려 줘') mr70
JXT_SPOT.update({
    'mr70': ('A motorway exit in open country seen from the driver seat. On the left the opposite carriageway behind a light-grey concrete median wall with a thin GREEN stripe along it, a solid yellow line beside it. THREE dark through lanes with white straight arrows and white dashes running straight away to the horizon in the centre. A white dashed line with a solid white line beside it and a small patch of white stripes, and to the right of it TWO green lanes with white curved right-turn arrows, separated by a dark strip with white dashes, that start at the bottom right, run up to the left and then swing strongly to the RIGHT, getting very narrow, and leave the picture at the right edge. Light-grey guard rail along the bend, wide smooth bright-green lawns, a light-grey wall with dark-green woods at the left, low blue-green mountains on the horizon. No buildings. Only ONE sign board. NO pole, post or gantry near the board, no extra boards. ', _GREEN_B),
    'mr71': ('A motorway junction seen from the driver seat. A flat light-grey concrete motorway bridge with a dark-green girder crosses the whole picture behind the boards. On the left the opposite carriageway behind a light-grey concrete median with a thin yellow line. FOUR narrow dark lanes with white straight arrows and white dashes running straight away below the left board. A patch of white stripes with ONE yellow-and-black striped marker at its tip, to the right of it ONE dark lane with a white straight arrow that bends to the RIGHT and goes into a wide dark rectangular concrete underpass at the right, and at the far right ONE green lane with a white right-turn arrow that starts at the bottom right, runs up to the left and then swings strongly to the RIGHT behind the lower board. A grassy bright-green embankment between the boards and the underpass, plain grey pavement at the bottom right corner. No street lamps, no poles. Two sign boards side by side and one more separate board at the right edge lower down. NO other boards. ', _GREEN_B),
    'mr72': ('A motorway junction in wooded mountains seen from the driver seat. TWO wide green lanes with white straight arrows, separated by a dark strip with white dashes, start at the bottom left and centre, run straight up and get very narrow below the left board. On the left a white line, a light-grey concrete median wall and the dark opposite lanes. To the right of the green lanes a white dashed line, a pointed patch of white stripes, and ONE wide dark lane with a white straight arrow that runs up to the left and then bends away to the RIGHT, with white edge lines and a light-grey concrete kerb wall. A light-grey guard rail in the fork. Dense dark-green woods on both sides and big dark blue-green mountains behind. No buildings. Two sign boards directly side by side. NO pole, post or gantry near the boards, no extra boards. ', _GREEN_B),
    'mr73': ('A country road junction seen from the driver seat. On the left the opposite carriageway behind a light-grey concrete median wall with a thin BLUE stripe along it. TWO wide green lanes with white straight arrows, separated by a dark strip with white dashes, start at the bottom left and centre, run up and lean over to the RIGHT, getting very narrow below the boards. A white dashed line with a solid white line beside it and a small patch of white stripes, and to the right of it ONE dark lane with a white curved right-turn arrow that runs up and bends away to the RIGHT. Behind the fork the road goes on as a thin dark strip with a low concrete wall across the lawn to the right edge. White edge line, light-grey steel guard rail along the bend and wide smooth bright-green lawns. A thin line of dark-green woods and low hills on the horizon. No buildings. Two sign boards directly side by side. NO pole, post or gantry near the boards, no extra boards. ', _GREEN_B),
    'mr74': ('A city riverside road seen from slightly above. TWO wide dark lanes with white straight arrows and white dashes run straight up and go down into a low wide dark underpass mouth in the centre. A long low yellow-and-black striped rubber barrier and a solid YELLOW line along their left edge, then the dark opposite lanes. A thick solid white line, and to the right of it TWO wide green lanes with white straight arrows, separated by a dark strip with white dashes, that start at the bottom centre and right, run up to the left beside the underpass, bend a little and get very narrow at the horizon. To the right of the green lanes a big area with many slanted wide white stripes on dark asphalt. Far away a row of pale apartment towers, grey city buildings at the right with a smooth green slope in front, a river and low hills at the far left. NO sign board at all, no poles, no gantry. ', _GREEN_B),
    'mr75': ('A motorway junction between wooded hills seen from slightly above. On the left the opposite carriageway behind a light-grey concrete median. TWO dark lanes with white straight arrows and white dashes running straight away to the horizon below the left board. A solid white line and a patch of thin white stripes, and to the right of it TWO green lanes with white straight arrows, touching each other with a white dashed line between them, that start at the bottom right, run up to the left, make a gentle S-bend and get narrow. A white edge line, a light-grey concrete wall along the right side and behind it a tall steel mesh fence with slim posts in front of green trees. Dense dark-green wooded hills on both sides, a light-grey noise barrier at the far left. No buildings. Three sign boards directly side by side. NO pole, post or gantry near the boards, no extra boards. ', _GREEN_B),
    'mr76': ('A motorway junction in green hills seen from high above. A long flat pale-green and grey bridge with a railing crosses the picture far away. On the left the dark opposite lanes behind a light-grey steel railing and a solid YELLOW line. TWO dark lanes with white straight arrows and white dashes running straight away under the bridge to the horizon in the upper centre. A solid white double line and a small patch of white stripes with ONE small yellow-and-black marker at its tip, and to the right of it ONE wide green lane with a white curved right-turn arrow that starts at the bottom right, runs up to the left and then swings strongly to the RIGHT below the board, getting very narrow. White edge line, light-grey guard rail along the bend, a strip of lawn and dense round green trees at the right. Dense green woods and low hills on the left. No buildings. Only ONE sign board. NO pole, post or gantry near the board, no extra boards. ', _GREEN_B),
    'mr77': ('A city underpass entrance seen from the driver seat. TWO wide green lanes with white straight arrows, separated by a solid white line on a dark strip, start at the bottom left, run up to the right and go down into two dark square tunnel mouths of a light-beige concrete underpass portal. A solid YELLOW line and a light-grey steel railing along their left edge, then the dark opposite lanes. To the right of the green lanes a solid white line, ONE dark lane with a white straight arrow that runs straight up beside the underpass, a big patch of slanted white stripes, and at the right ONE dark lane with a white curved right-turn arrow that bends away to the RIGHT around a light-grey stone kerb. Plain grey pavements at the right with a thin strip of lawn. Behind the underpass one long low plain grey building with a row of dark windows, one pale tower at the right edge. Only ONE sign board. NO pole, post or gantry near the board, no extra boards. ', _GREEN_B),
    'mr78': ('A riverside ramp fork seen from the driver seat. At the left ONE dark lane with a white straight arrow that starts at the bottom left, runs up to the right and lies over to the RIGHT near the horizon. A white ladder-shaped marking to the right of it, then ONE very wide GREEN lane with a white straight arrow that starts at the bottom centre, runs up, gets narrow and swings to the RIGHT near the horizon. To the right of the green lane a second narrow dark lane merging in from the right with white dashes and white slanted arrows. On the left a light-grey steel guard rail, dense green bushes behind it and far away a long row of pale apartment blocks with low blue hills. On the right a light-grey kerb, a strip of bright-green lawn, a narrow brown footpath, and a tall curved transparent noise barrier with grey steel frames, dark-green trees behind it. No street lamps. Only ONE sign board. NO pole, post or gantry near the board, no extra boards. ', _GREEN_B),
    'mr79': ('A city bridge approach seen from the driver seat. TWO green lanes with white straight arrows, separated by a dark strip with white dashes, start at the bottom left, run straight up and get very narrow at the horizon left of the board. A solid YELLOW line and a wide low light-grey concrete median along their left edge, then the dark opposite lanes with white stripes. To the right of the green lanes a long pointed white ladder-shaped marking with ONE small yellow-and-black marker in front of a LOW plain concrete kerb nose with nothing standing on it, and TWO dark lanes with a white left-turn arrow and a white right-turn arrow that run up, cross one white-and-yellow striped speed table and bend down to the RIGHT. Light-grey concrete kerb walls, a red brick footpath with a slim grey railing at the right, dense dark-green trees on both sides of the road. Low dark hills on the horizon. No buildings, no street lamps. Only ONE sign board. NO pole, post or gantry near the board, no extra boards. ', _GREEN_B),
})
# --- mr70 끝
# v439 자주 다니시는 길 (운전자 2026-12-26 '35곳부터 그려 줘') mr80
JXT_SPOT.update({
    'mr80': ('A wide city road in front of an underpass seen from the driver seat, SIX lanes with white straight arrows and white dashes. TWO dark lanes at the left lean to the RIGHT and go down into the underpass. In the centre TWO wide GREEN lanes, touching each other with a white dashed line between them, start at the bottom centre, run straight up to the right of the concrete divider wall and get very narrow below the second board. To the right of them TWO more dark lanes that run straight up. On the left a solid YELLOW line, a light-grey median fence with a thin GREEN rail on top, and the dark opposite lanes with white dashes, a red brick footpath and dense dark-green trees behind a pale noise barrier. In the centre a wide concrete flat underpass portal below the boards with a dark mouth, a narrow light-grey concrete divider wall with a white-striped nose, and a small pointed island with a green hedge farther right. At the right a light-grey concrete flyover curving away, a small traffic island with a red brick edge and bright-green lawn below it, and a white zebra crossing at the far right. Four sign boards directly side by side in one row. NO pole, post or gantry near the boards, no extra boards, no letters or numbers on the road. ', _GREEN_B),
    'mr81': ('A wide city road in front of an underpass seen from the driver seat, SIX lanes with white straight arrows and white dashes. TWO wide GREEN lanes at the left, touching each other with a white dashed line between them, start at the bottom left corner, lean over to the RIGHT, get narrow and go down into the dark underpass mouth in the centre. To the right of them FOUR dark lanes that run straight up to the right of the concrete divider wall. Between the second and the third of these four lanes the line is made of thin BLUE dashes, the other lines are white dashes. On the left a solid YELLOW line, a light-grey median fence with a thin GREEN rail on top, and the dark opposite lanes with white dashes, a red brick footpath and dense dark-green trees behind a pale noise barrier. In the centre a wide concrete flat underpass portal below the boards with a dark mouth, a narrow light-grey concrete divider wall with a white-striped nose, and a small pointed island with a green hedge farther right. At the right a light-grey concrete flyover curving away, a small traffic island with a red brick edge and bright-green lawn below it, and a white zebra crossing at the far right. Four sign boards directly side by side in one row. NO pole, post or gantry near the boards, no extra boards, no letters or numbers on the road. ', _GREEN_B),
})
# --- mr80 끝
for _id, (_g, _bc) in JXT_SPOT.items():
    JXS['jxs_%s_day' % _id] = (('ref/jxs_%s.png' % _id,), JXT_EDIT % (_g, _bc), JX_DAY)
# v320 부모 세션 대조 (운전자 3차 표시와 하나씩): 고른 낮 그림에서 한 곳만 고친다
_KEEP = (' Keep EVERYTHING else exactly identical, pixel for pixel: the camera, every lane, lane line, curve, island, kerb, the green lane '
         'paint, every other arrow, the sign boards (blank) and the scenery. ')
JXS['jxs_tc1_dayfix'] = (('ai/jxs_tc1_day__sunburst26t__1.png',),
                         'Edit this junction view. Change ONLY ONE thing: the white road arrow in the rightmost grey lane (the lane right of the '
                         'green lane, near the bottom right) is now a straight-ahead arrow; redraw it as a right-turn arrow: its shaft points straight '
                         'up along that lane and its head bends to the RIGHT (the Korean road marking for turning right, like the symbol ↱), '
                         'white, the same size and in the same place.' + _KEEP, JX_DAY)
# v332 확대 검토: 홍은사거리 — 두 초록 차로 사이 흰 점선이 아래쪽에서 끊기고 초록이 덮었다 / 가양대교북단 — 왼쪽 차로 화살표 아래 흰 점 네 개 (네이버에 없음)
JXS['jxs_hes1_dayfix'] = (('ai/jxs_hes1_day__sunburst26t__2.png',),
                          'Edit this junction view. Change ONLY ONE thing: between the two green lanes on the left there is a white dashed lane '
                          'line on a narrow dark asphalt strip; near the bottom of the picture this strip and line are interrupted and the green '
                          'paint covers the gap. Continue the narrow dark strip with the white dashed line straight down to the bottom edge, '
                          'evenly, the same width and dash spacing as above, so the two green lanes stay separated all the way.' + _KEEP, JX_DAY)
JXS['jxs_gyb1_dayfix'] = (('ai/jxs_gyb1_day__sunburst26t__1.png',),
                          'Edit this junction view. Change ONLY these things: (1) in the grey lane on the left, just below the white bent arrow, '
                          'there is a short row of four small white dots painted on the road; remove them and fill with plain dark asphalt like '
                          'around it. (2) far ahead in the same lane there is a darker rectangular patch on the asphalt; make it the same plain '
                          'asphalt as the rest of the lane.' + _KEEP, JX_DAY)
# v321 (운전자 12/3 17번에 빨간 X — 표지 기둥 왼쪽 빗금 표시 위쪽 끝): AI 가 그 위에 네이버에 없는 분리대와 갈라지는 차로를 세웠다
JXS['jxs_ys1_dayfix'] = (('ai/jxs_ys1_day__s55t__1.png',),
                         'Edit this junction view. Change ONLY these things. (1) Just left of the sign pole, at the far end of the flat white-bordered '
                         'parallelogram with diagonal hatching painted on the road, there is a raised brown concrete median / barrier that rises and runs '
                         'far into the distance, with a separate lane splitting off to its right. REMOVE that barrier and that extra lane completely: the '
                         'marking is only flat white paint on the asphalt (white border and diagonal hatching), nothing stands on it, and right of it the '
                         'right edge of the main road (a thick white dashed line) simply follows the main road as it curves gently to the left in the '
                         'distance. (2) At the foot of the sign pole, on the kerb corner just above the green lane, add one orange traffic drum, a small '
                         'black-and-yellow striped crash cushion and two thin orange delineator posts. (3) The chevron markings inside the green lane are '
                         'clean, smooth, slightly lighter green chevrons with crisp straight edges (no jagged edges, no specks).' + _KEEP, JX_DAY)
# v322 (부모 세션 대조: 네이버는 서울 4차로 | 일산안양 차로 사이가 흰 실선 + 흰 점선 겹선) — 고른 낮 그림에 점선 한 줄만 더
_DBL = ('Edit this junction view. Change ONLY ONE thing: the boundary between the rightmost green lane and the first grey exit lane is now a single '
        'solid white line; make it a DOUBLE line exactly like a Korean expressway: keep the solid white line and add a white DASHED line immediately '
        'to its right, parallel to it, from the tip of the hatched gore all the way down to the bottom of the picture.')
JXS['jxs_1020k_dayfix'] = (('ai/jxs_1020k_day__sunburst26v__2.png',), _DBL + _KEEP, JX_DAY)
# v322 2·3번 (판교분기점 '일산, 구리'): 4번과 같은 자리 — 4번 그림(점선 넣은 것)에서 칠만 옮겨 같은 장면으로
JXS['jxs_1020_from1020k'] = (('ai/jxs_1020k_dayfix__flare26v__2.png',),
                             'Edit this junction view. Change ONLY the lane paint: the four green lanes on the left become plain dark grey asphalt '
                             '(keep every white dashed line, the blue dashed bus-lane line and the yellow line exactly where they are, and the dark bands '
                             'between them simply become the same grey asphalt), and the three grey exit lanes on the right (beyond the solid + dashed '
                             'double line and the hatched gore, curving to the right) become solid bright green (#00C853), EACH exit lane painted '
                             'separately with a dark asphalt band and a white dashed line between them. Keep the white arrows white.' + _KEEP, JX_DAY)
# v322 (운전자 12/4 14번 네이버에 동그라미 — 왼쪽 회색 차로 옆 검정·노랑 줄무늬 띠): 고른 낮 그림에 그 띠만
JXS['jxs_s159_dayfix'] = (('ai/jxs_s159_day__flare26v__2.png',),
                          'Edit this junction view. Change ONLY ONE thing: along the LEFT edge of the single grey lane on the left, add a long low '
                          'black-and-yellow striped chevron strip (a row of diagonal black and yellow stripes, like a painted kerb / crash barrier '
                          'marking) that runs from the lower left of the picture up along the lane towards the distant bridge, getting thinner with '
                          'distance, exactly like the Korean junction view, on the ground between that grey lane and the road further left.' + _KEEP, JX_DAY)
# v322 (부모 세션: 9번 파랑 두 차로 화살표가 네이버는 오른쪽으로 굽은 화살표)
JXS['jxs_303_dayfix'] = (('ai/jxs_303_day__sunburst26t__1.png',),
                         'Edit this junction view. Change ONLY the two white road arrows inside the two green lanes on the right: redraw each as a '
                         'right-turn arrow (its shaft points straight up along the lane and its head bends to the RIGHT, like the Korean road marking '
                         'for a right exit), white, the same size and in the same place. Every other arrow stays a straight arrow.' + _KEEP, JX_DAY)
# v322 (운전자 '이 부분 점선도 적용 되는 거지?' · 부모 세션: 실선 옆 점선 토막이 너무 짧아 점줄처럼 보임 — 네이버는 토막 길고 간격은 토막보다 조금 길다)
_DASH = ('Edit this junction view. Change ONLY ONE thing: the white dashed line that runs immediately to the right of the solid white line between '
         'the main lanes and the exit lanes (from the hatched gore down to the bottom) now has very short dashes that look like dots. Redraw it as a '
         'proper Korean expressway dashed line: each white dash about twice as long as now (as long as the dashes between the other lanes) and each '
         'gap slightly longer than a dash. Keep the solid white line next to it exactly as it is.')
JXS['jxs_1020k_dash'] = (('ai/jxs_1020k_dayfix__flare26v__2.png',), _DASH + _KEEP, JX_DAY)
JXS['jxs_1020_dash'] = (('ai/jxs_1020_from1020k__s55t__1.png',), _DASH + _KEEP, JX_DAY)
JXS['jxs_839_dayfix'] = (('ai/jxs_839_day__flare26t__2.png',),
                         'Edit this junction view. Change ONLY ONE thing: at the bottom right, outside the solid white edge line of the rightmost green '
                         'lane, there are short white dash pieces on the shoulder and kerb that look like another lane. Remove them: the strip right of '
                         'that solid white edge line is one plain dark asphalt shoulder and then a plain grey concrete kerb under the guard rail, with no '
                         'white dashes and no other lane.' + _KEEP, JX_DAY)
# v316 (운전자 12/3 '낮 밤 그림이 많이 달라져버리는데 말 그대로 같은 그림에서 낮과 밤만 바뀌게'): 고른 낮 그림을 그대로 밤으로 — 곳마다
#   NIGHT_FROM_DAY 에 고른 낮 그림(tools/icon-src/ai 의 png)을 적으면 'jxs_<id>_nightd' 칸이 생긴다
NIGHT_FROM_DAY = {
    'mr81': 'jxs_mr81_day__flare26t__3.png',
    'mr80': 'jxs_mr80_day__flare26t__2.png',
    'mr79': 'jxs_mr79_day__flare26t__2.png',
    'mr78': 'jxs_mr78_day__flare26t__1.png',
    'mr77': 'jxs_mr77_day__flare26t__1.png',
    'mr76': 'jxs_mr76_day__flare26t__1.png',
    'mr75': 'jxs_mr75_day__flare26t__1.png',
    'mr74': 'jxs_mr74_day__flare26t__2.png',
    'mr73': 'jxs_mr73_day__flare26t__1.png',
    'mr72': 'jxs_mr72_day__flare26t__3.png',
    'mr71': 'jxs_mr71_day__flare26t__3.png',
    'mr70': 'jxs_mr70_day__flare26t__2.png',
    'mr69': 'jxs_mr69_day__flare26t__3.png',
    'mr68': 'jxs_mr68_day__flare26t__1.png',
    'mr67': 'jxs_mr67_day__flare26t__1.png',
    'mr66': 'jxs_mr66_day__flare26t__3.png',
    'mr65': 'jxs_mr65_day__flare26t__1.png',
    'mr64': 'jxs_mr64_day__flare26t__1.png',
    'mr63': 'jxs_mr63_day__flare26t__3.png',
    'mr62': 'jxs_mr62_day__flare26t__3.png',
    'mr61': 'jxs_mr61_day__flare26t__1.png',
    'mr60': 'jxs_mr60_day__flare26t__1.png',
    'mr59': 'jxs_mr59_day__flare26t__3.png',
    'mr58': 'jxs_mr58_day__flare26t__1.png',
    'mr57': 'jxs_mr57_day__flare26t__1.png',
    'mr56': 'jxs_mr56_day__flare26t__1.png',
    'mr55': 'jxs_mr55_day__flare26t__1.png',
    'mr54': 'jxs_mr54_day__flare26t__3.png',
    'mr53': 'jxs_mr53_day__flare26t__3.png',
    'mr52': 'jxs_mr52_day__flare26t__1.png',
    'mr51': 'jxs_mr51_day__flare26t__2.png',
    'mr50': 'jxs_mr50_day__flare26t__1.png',
    'mr49': 'jxs_mr49_day__flare26t__1.png',
    'mr48': 'jxs_mr48_day__flare26t__1.png',
    'mr47': 'jxs_mr47_day__flare26t__3.png',
    'mr46': 'jxs_mr46_day__flare26t__1.png',
    'mr45': 'jxs_mr45_day__flare26t__9.png',
    'mr44': 'jxs_mr44_day__flare26t__9.png',
    'mr43': 'jxs_mr43_day__flare26t__1.png',
    'mr42': 'jxs_mr42_day__flare26t__3.png',
    'mr41': 'jxs_mr41_day__flare26t__2.png',
    'mr40': 'jxs_mr40_day__flare26t__2.png',
    'mr39': 'jxs_mr39_day__flare26t__1.png',
    'mr38': 'jxs_mr38_day__flare26t__9.png',
    'mr37': 'jxs_mr37_day__flare26t__1.png',
    'mr36': 'jxs_mr36_day__flare26t__1.png',
    'mr35': 'jxs_mr35_day__flare26t__2.png',
    'mr34': 'jxs_mr34_day__flare26t__2.png',
    'mr33': 'jxs_mr33_day__flare26t__3.png',
    'mr32': 'jxs_mr32_day__flare26t__1.png',
    'mr31': 'jxs_mr31_day__flare26t__9.png',
    'mr30': 'jxs_mr30_day__flare26t__1.png',
    'mr29': 'jxs_mr29_day__flare26t__9.png',
    'mr28': 'jxs_mr28_day__flare26t__9.png',
    'mr27': 'jxs_mr27_day__flare26t__2.png',
    'mr26': 'jxs_mr26_day__flare26t__9.png',
    'mr25': 'jxs_mr25_day__flare26t__9.png',
    'mr24': 'jxs_mr24_day__flare26t__9.png',
    'mr23': 'jxs_mr23_day__flare26t__2.png',
    'mr22': 'jxs_mr22_day__flare26t__9.png',
    'mr21': 'jxs_mr21_day__flare26t__9.png',
    'mr20': 'jxs_mr20_day__flare26t__9.png',
    'mr19': 'jxs_mr19_day__flare26t__1.png',
    'mr18': 'jxs_mr18_day__flare26t__2.png',
    'mr17': 'jxs_mr17_day__flare26t__9.png',
    'mr16': 'jxs_mr16_day__flare26t__3.png',
    'mr15': 'jxs_mr15_day__flare26t__1.png',
    'mr14': 'jxs_mr14_day__flare26t__1.png',
    'mr13': 'jxs_mr13_day__flare26t__2.png',
    'mr12': 'jxs_mr12_day__flare26t__1.png',
    'mr11': 'jxs_mr11_day__flare26t__9.png',
    'mr10': 'jxs_mr10_day__flare26t__1.png',
    'mr09': 'jxs_mr09_day__flare26t__9.png',
    'mr08': 'jxs_mr08_day__flare26t__9.png',
    'mr07': 'jxs_mr07_day__flare26t__9.png',
    'mr06': 'jxs_mr06_day__flare26t__9.png',
    'mr05': 'jxs_mr05_day__flare26t__2.png',
    'mr04': 'jxs_mr04_day__flare26t__2.png',
    'mr03': 'jxs_mr03_day__flare26t__3.png',
    'mr02': 'jxs_mr02_day__flare26t__2.png',
    'mr01': 'jxs_mr01_day__flare26t__2.png',
    's564': 'jxs_s564_day__flare26t__1.png', '839': 'jxs_839_dayfix__flare26t__1.png', 's151': 'jxs_s151_day__sunburst26t__1.png',
    's159': 'jxs_s159_dayfix__s55t__1.png', '1021': 'jxs_1021_day__sunburst26t__1.png', 's538': 'jxs_s538_day__sunburst26t__1.png',
    'tc2': 'jxs_tc2_day__sunburst26t__1.png', 'tc1': 'jxs_tc1_dayfix__flare26t__2.png',
    '1020': 'jxs_1020_dash__sunburst26t__1.png', '1020k': 'jxs_1020k_dash__s55t__1.png', '303': 'jxs_303_dayfix__flare26w__2.png',
    'ys1': 'jxs_ys1_dayfix__sunburst26t__2.png',
    '1060': 'jxs_1060_day__sunburst26t__1.png', 'n222': 'jxs_n222_day__flare26v__1.png', 's339': 'jxs_s339_day__sunburst26v__2.png',
    'sh1': 'jxs_sh1_day__flare26t__2.png', 'sg1': 'jxs_sg1_day__flare26t__2.png', 'sp1': 'jxs_sp1_day__flare26t__1.png',   # v327
    'ds1': 'jxs_ds1_day__sunburst26t__1.png', 'gd1': 'jxs_gd1_day__sunburst26t__1.png', 'ss1': 'jxs_ss1_day__sunburst26t__3.png',   # v328
    'ss2': 'jxs_ss2_day__sunburst26t__3.png', 'sj1': 'jxs_sj1_day__sunburst26t__2.png', 'ys2': 'jxs_ys2_day__sunburst26t__1.png',
    'sb1': 'jxs_sb1_day__sunburst26t__3.png', 'md1': 'jxs_md1_day__sunburst26t__2.png', 'jm1': 'jxs_jm1_day__flare26t__2.png',   # v330
    'ci1': 'jxs_ci1_day__flare26t__2.png', 'bd1': 'jxs_bd1_day__sunburst26t__1.png', 'wc3': 'jxs_wc3_day__sunburst26t__3.png',
    'ssj1': 'jxs_ssj1_day__sunburst26t__1.png',   # v331
    'dso1': 'jxs_dso1_day__sunburst26t__2.png',
    'ss31': 'jxs_ss31_day__sunburst26t__1.png',
    'bdg1': 'jxs_bdg1_day__sunburst26t__1.png',
    'ys31': 'jxs_ys31_day__sunburst26t__3.png',
    'nas1': 'jxs_nas1_day__flare26t__1.png', 'yij1': 'jxs_yij1_day__sunburst26t__3.png', 'yjb1': 'jxs_yjb1_day__sunburst26t__2.png',   # v332
    'hes1': 'jxs_hes1_dayfix__sunburst26t__2.png', 'cri1': 'jxs_cri1_day__sunburst26t__1.png', 'bdm1': 'jxs_bdm1_day__sunburst26t__2.png',
    'gyn1': 'jxs_gyn1_day__sunburst26t__3.png', 'gyb1': 'jxs_gyb1_dayfix__flare26t__2.png',
    'cdb1': 'jxs_cdb1_day__sunburst26t__3.png', 'sjr1': 'jxs_sjr1_day__sunburst26t__1.png', 'heo1': 'jxs_heo1_day__sunburst26t__3.png',   # v333
    'hyh1': 'jxs_hyh1_day__sunburst26t__3.png', 'smk1': 'jxs_smk1_day__flare26t__3.png',   # v334
    'sdi1': 'jxs_sdi1_day__sunburst26t__1.png', 'bru1': 'jxs_bru1_day__flare26t__1.png', 'brc1': 'jxs_brc1_day__flare26t__1.png',   # v335
    'sdh1': 'jxs_sdh1_day__sunburst26t__1.png', 'gks1': 'jxs_gks1_day__sunburst26t__1.png',   # v335
    'gyd1': 'jxs_gyd1_day__flare26t__3.png', 'gbk1': 'jxs_gbk1_day__sunburst26t__1.png', 'gle1': 'jxs_gle1_day__sunburst26t__3.png',   # v336
    'ghi1': 'jxs_ghi1_day__sunburst26t__3.png', 'pgi1': 'jxs_pgi1_day__flare26t__2.png',   # v336
    'asb1': 'jxs_asb1_day__flare26t__1.png', 'ktx1': 'jxs_ktx1_day__sunburst26t__3.png', 'cjb1': 'jxs_cjb1_day__sunburst26t__3.png',   # v337
    'wga1': 'jxs_wga1_day__flare26t__2.png', 'cjs1': 'jxs_cjs1_day__flare26t__1.png', 'nmi1': 'jxs_nmi1_day__flare26t__1.png',   # v337
    'brs1': 'jxs_brs1_day__sunburst26t__2.png', 'ssb1': 'jxs_ssb1_day__flare26t__1.png', 'jyr1': 'jxs_jyr1_day__sunburst26t__2.png',   # v338
    'osn1': 'jxs_osn1_day__flare26t__2.png', 'hjk1': 'jxs_hjk1_day__sunburst26t__3.png',   # v339
    'ssi1': 'jxs_ssi1_day__flare26t__3.png', 'ssw1': 'jxs_ssw1_day__sunburst26t__3.png', 'nbs1': 'jxs_nbs1_day__sunburst26t__1.png',   # v339
    'mda1': 'jxs_mda1_day__sunburst26t__1.png', 'swb1': 'jxs_swb1_day__flare26t__3.png', 'drw1': 'jxs_drw1_day__sunburst26t__2.png',   # v340
    'jys1': 'jxs_jys1_day__flare26t__1.png',   # v340
    'sdo1': 'jxs_sdo1_day__flare26t__2.png', 'sdm1': 'jxs_sdm1_day__flare26t__3.png', 'swd1': 'jxs_swd1_day__sunburst26t__2.png',   # v353 서울 투어
    'swl1': 'jxs_swl1_day__sunburst26t__3.png', 'snb1': 'jxs_snb1_day__sunburst26t__3.png', 'hwb1': 'jxs_hwb1_day__flare26t__2.png',   # v353
    'wre1': 'jxs_wre1_day__flare26t__2.png', 'wg11': 'jxs_wg11_day__flare26t__3.png', 'wrr1': 'jxs_wrr1_day__flare26t__1.png', 'jrg1': 'jxs_jrg1_day__sunburst26t__2.png',   # v354
    'yhg1': 'jxs_yhg1_day__sunburst26t__2.png', 'mwh1': 'jxs_mwh1_day__sunburst26t__1.png', 'yhk1': 'jxs_yhk1_day__sunburst26t__1.png', 'kws1': 'jxs_kws1_day__flare26t__2.png',
    'dbg1': 'jxs_dbg1_day__flare26t__2.png', 'hjs1': 'jxs_hjs1_day__flare26t__1.png', 'yhp1': 'jxs_yhp1_day__flare26t__1.png', 'sbu1': 'jxs_sbu1_day__flare26t__2.png', 'csg1': 'jxs_csg1_day__sunburst26t__3.png',   # v355
    'gkp1': 'jxs_gkp1_day__sunburst26t__1.png', 'ngy1': 'jxs_ngy1_day__sunburst26t__1.png', 'yjs1': 'jxs_yjs1_day__flare26t__1.png', 'dbe1': 'jxs_dbe1_day__flare26t__3.png', 'ghj1': 'jxs_ghj1_day__sunburst26t__3.png', 'wbt1': 'jxs_wbt1_day__sunburst26t__3.png',   # v356
    'ssk1': 'jxs_ssk1_day__sunburst26t__3.png',   # v357
    # v359 (서울 투어 둘째 회)
    'tbg1': 'jxs_tbg1_day__sunburst26t__2.png', 'ssd1': 'jxs_ssd1_day__sunburst26t__2.png', 'ssu1': 'jxs_ssu1_day__sunburst26t__2.png',
    'sjh1': 'jxs_sjh1_day__sunburst26t__2.png', 'ssl1': 'jxs_ssl1_day__sunburst26t__1.png', 'ysu1': 'jxs_ysu1_day__flare26t__3.png',
    'yhy1': 'jxs_yhy1_day__flare26t__1.png', 'yhd1': 'jxs_yhd1_day__flare26t__2.png', 'geu1': 'jxs_geu1_day__flare26t__3.png',
    'wgs1': 'jxs_wgs1_day__sunburst26t__3.png', 'ghw1': 'jxs_ghw1_day__sunburst26t__1.png', 'dbj1': 'jxs_dbj1_day__sunburst26t__3.png',
    'gjc1': 'jxs_gjc1_day__flare26t__1.png', 'gjj1': 'jxs_gjj1_day__sunburst26t__1.png', 'gjg1': 'jxs_gjg1_day__sunburst26t__3.png',
    'yug1': 'jxs_yug1_day__flare26t__1.png', 'hgn1': 'jxs_hgn1_day__flare26t__3.png', 'gyk1': 'jxs_gyk1_day__flare26t__1.png',
    'gyh1': 'jxs_gyh1_day__sunburst26t__2.png', 'bsy1': 'jxs_bsy1_day__sunburst26t__2.png', 'yhm1': 'jxs_yhm1_day__sunburst26t__3.png',
    'gbo1': 'jxs_gbo1_day__flare26t__3.png', 'sai1': 'jxs_sai1_day__sunburst26t__2.png', 'wrt1': 'jxs_wrt1_day__flare26t__1.png',
    'skj1': 'jxs_skj1_day__flare26t__2.png', 'shw1': 'jxs_shw1_day__sunburst26t__3.png',
    'yud1': 'jxs_yud1_day__sunburst26t__3.png', 'yjg1': 'jxs_yjg1_day__flare26t__1.png',
    'gak1': 'jxs_gak1_day__flare26t__2.png', 'hnj1': 'jxs_hnj1_day__flare26t__3.png', 'gjr1': 'jxs_gjr1_day__sunburst26t__2.png',
    'chs1': 'jxs_chs1_day__sunburst26t__2.png', 'cho1': 'jxs_cho1_day__sunburst26t__3.png',
    'yus1': 'jxs_yus1_day__sunburst26t__3.png',
    'hgs1': 'jxs_hgs1_day__sunburst26t__1.png', 'dsj1': 'jxs_dsj1_day__sunburst26t__2.png', 'ysy1': 'jxs_ysy1_day__sunburst26t__2.png',
    'chu1': 'jxs_chu1_day__sunburst26t__3.png',
    'jbu1': 'jxs_jbu1_day__sunburst26t__3.png', 'ysm1': 'jxs_ysm1_day__sunburst26t__2.png', 'jaj1': 'jxs_jaj1_day__flare26t__3.png',
    'smb1': 'jxs_smb1_day__sunburst26t__1.png',
    'ngr1': 'jxs_ngr1_day__flare26t__3.png', 'oln1': 'jxs_oln1_day__sunburst26t__1.png', 'bpn1': 'jxs_bpn1_day__sunburst26t__2.png',
    'whn1': 'jxs_whn1_day__sunburst26t__2.png', 'djb1': 'jxs_djb1_day__flare26t__1.png',   # v371 서울 투어 2026-12-20 낮 화면 묶음
    'bpl1': 'jxs_bpl1_day__sunburst26t__2.png', 'ysr1': 'jxs_ysr1_day__flare26t__1.png', 'yjd1': 'jxs_yjd1_day__sunburst26t__2.png',
    'yji1': 'jxs_yji1_day__flare26t__2.png', 'yji2': 'jxs_yji2_day__sunburst26t__2.png',   # v377 서울 투어 2026-12-20d 낮 화면 묶음
    'scj1': 'jxs_scj1_day__flare26t__1.png', 'sdg1': 'jxs_sdg1_day__sunburst26t__3.png', 'oru1': 'jxs_oru1_day__sunburst26t__3.png',
    'chd1': 'jxs_chd1_day__sunburst26t__2.png', 'olb1': 'jxs_olb1_day__sunburst26t__1.png', 'sye1': 'jxs_sye1_day__flare26t__3.png',   # v379 서울 투어 2026-12-20d 낮 화면 묶음 둘
    'ycg1': 'jxs_ycg1_day__sunburst26t__1.png', 'hcw1': 'jxs_hcw1_day__flare26t__3.png', 'nsp1': 'jxs_nsp1_day__sunburst26t__3.png',
    'nyg1': 'jxs_nyg1_day__sunburst26t__3.png', 'jrm1': 'jxs_jrm1_day__sunburst26t__1.png',   # v382 서울 투어 2026-12-20d 낮 화면 묶음 셋
    'heg1': 'jxs_heg1_day__sunburst26t__2.png', 'jsg1': 'jxs_jsg1_day__sunburst26t__3.png', 'gyq1': 'jxs_gyq1_day__sunburst26t__3.png',
    'gyq2': 'jxs_gyq2_day__sunburst26t__2.png', 'wgy1': 'jxs_wgy1_day__flare26t__1.png',   # v384 2026-12-21d 낮에 다시 달린 회
    'yjc1': 'jxs_yjc1_day__flare26t__3.png', 'gyq3': 'jxs_gyq3_day__sunburst26t__3.png', 'gnb1': 'jxs_gnb1_day__flare26t__3.png',
    'yhb1': 'jxs_yhb1_day__sunburst26t__3.png',   # v387 2026-12-21d 낮에 다시 달린 회
    'cgj1': 'jxs_cgj1_day__flare26t__2.png', 'gyn2': 'jxs_gyn2_day__sunburst26t__2.png', 'sci1': 'jxs_sci1_day__sunburst26t__3.png',
    'npg1': 'jxs_npg1_day__sunburst26t__3.png', 'jsb1': 'jxs_jsb1_day__sunburst26t__3.png',   # v393 묶음
    'sgj1': 'jxs_sgj1_day__flare26t__1.png', 'jjb1': 'jxs_jjb1_day__flare26t__1.png', 'grb1': 'jxs_grb1_day__sunburst26t__3.png',
    'msi1': 'jxs_msi1_day__flare26t__3.png',   # v395 묶음
    'bsa1': 'jxs_bsa1_day__flare26t__2.png', 'bsa2': 'jxs_bsa2_day__flare26t__3.png', 'gpk1': 'jxs_gpk1_day__flare26t__1.png',
    'jyr2': 'jxs_jyr2_day__flare26t__3.png', 'mhb1': 'jxs_mhb1_day__sunburst26t__2.png',   # v397 묶음
    'dgy1': 'jxs_dgy1_day__flare26t__3.png', 'mhx1': 'jxs_mhx1_day__sunburst26t__1.png', 'gpx1': 'jxs_gpx1_day__sunburst26t__2.png',
    'ysb1': 'jxs_ysb1_day__sunburst26t__2.png',   # v399 묶음
    'ycn1': 'jxs_ycn1_day__sunburst26t__2.png', 'ghj2': 'jxs_ghj2_day__sunburst26t__2.png', 'nps1': 'jxs_nps1_day__flare26t__1.png',   # v401 묶음
    'shg1': 'jxs_shg1_day__sunburst26t__3.png', 'yhr2': 'jxs_yhr2_day__flare26t__3.png', 'yhr3': 'jxs_yhr3_day__flare26t__2.png',
    'ssj3': 'jxs_ssj3_day__sunburst26t__3.png', 'djk1': 'jxs_djk1_day__flare26t__3.png', 'kpg1': 'jxs_kpg1_day__flare26t__1.png',   # v408 묶음
    'njg1': 'jxs_njg1_day__sunburst26t__1.png', 'gil2': 'jxs_gil2_day__flare26t__1.png', 'ssb2': 'jxs_ssb2_day__flare26t__1.png',
    'dyg1': 'jxs_dyg1_day__flare26t__1.png', 'yca1': 'jxs_yca1_day__sunburst26t__2.png', 'kpg2': 'jxs_kpg2_day__flare26t__1.png',   # v410 묶음
    'grn1': 'jxs_grn1_day__flare26t__2.png', 'grn2': 'jxs_grn2_day__flare26t__1.png', 'ims1': 'jxs_ims1_day__sunburst26t__1.png', 'hni1': 'jxs_hni1_day__flare26t__1.png',
    'gju1': 'jxs_gju1_day__flare26t__1.png', 'gpo1': 'jxs_gpo1_day__flare26t__1.png', 'sas1': 'jxs_sas1_day__flare26t__1.png', 'gsn1': 'jxs_gsn1_day__flare26t__1.png',   # v412 묶음
    'bgy1': 'jxs_bgy1_day__flare26t__3.png', 'bgy2': 'jxs_bgy2_day__flare26t__1.png', 'bgy3': 'jxs_bgy3_day__flare26t__2.png', 'hci1': 'jxs_hci1_day__flare26t__2.png',
    'smj1': 'jxs_smj1_day__flare26t__2.png', 'ssg1': 'jxs_ssg1_day__flare26t__2.png', 'gju2': 'jxs_gju2_day__flare26t__2.png', 'djn1': 'jxs_djn1_day__flare26t__1.png',   # v414 묶음
    'sjj1': 'jxs_sjj1_day__flare26t__2.png', 'hni2': 'jxs_hni2_day__flare26t__1.png', 'sgk1': 'jxs_sgk1_day__flare26t__2.png',
    'dyy1': 'jxs_dyy1_day__flare26t__2.png', 'grk1': 'jxs_grk1_day__flare26t__1.png', 'gpo2': 'jxs_gpo2_day__flare26t__2.png', 'gcn1': 'jxs_gcn1_day__flare26t__2.png',   # v415 묶음
    'usj1': 'jxs_usj1_day__flare26t__1.png', 'usj2': 'jxs_usj2_day__flare26t__2.png', 'mjk1': 'jxs_mjk1_day__flare26t__2.png', 'dst1': 'jxs_dst1_day__flare26t__3.png', 'yjj1': 'jxs_yjj1_day__flare26t__3.png',   # v417 묶음
    'glj1': 'jxs_glj1_day__flare26t__1.png', 'gli1': 'jxs_gli1_day__flare26t__6.png', 'gli2': 'jxs_gli2_day__flare26t__6.png', 'bgn1': 'jxs_bgn1_day__flare26t__1.png', 'bgn2': 'jxs_bgn2_day__flare26t__2.png',   # v423 묶음
    'msa1': 'jxs_msa1_day__flare26t__3.png', 'sjg1': 'jxs_sjg1_day__flare26t__2.png', 'sjg2': 'jxs_sjg2_day__flare26t__3.png', 'hwg1': 'jxs_hwg1_day__flare26t__3.png', 'hwg2': 'jxs_hwg2_day__flare26t__2.png', 'uns1': 'jxs_uns1_day__flare26t__2.png',   # v425 묶음
    'npo1': 'jxs_npo1_day__flare26t__2.png', 'dgh1': 'jxs_dgh1_day__flare26t__3.png', 'sus1': 'jxs_sus1_day__flare26t__1.png', 'sus2': 'jxs_sus2_day__flare26t__1.png', 'pht1': 'jxs_pht1_day__flare26t__3.png',   # v426 묶음
    'jyu1': 'jxs_jyu1_day__flare26t__3.png', 'jyu2': 'jxs_jyu2_day__flare26t__3.png', 'hjd1': 'jxs_hjd1_day__flare26t__2.png', 'hjd2': 'jxs_hjd2_day__flare26t__2.png', 'mpg1': 'jxs_mpg1_day__flare26t__2.png', 'dhp1': 'jxs_dhp1_day__flare26t__2.png',   # v428 묶음
    'hob1': 'jxs_hob1_day__flare26t__3.png', 'hob2': 'jxs_hob2_day__flare26t__1.png', 'dms1': 'jxs_dms1_day__flare26t__1.png', 'dms2': 'jxs_dms2_day__flare26t__2.png', 'sng1': 'jxs_sng1_day__flare26t__2.png', 'grg1': 'jxs_grg1_day__flare26t__3.png',   # v430 묶음
    'scx1': 'jxs_scx1_day__flare26t__9.png', 'sgx1': 'jxs_sgx1_day__flare26t__9.png', 'dsx1': 'jxs_dsx1_day__flare26t__3.png', 'snx1': 'jxs_snx1_day__flare26t__9.png', 'asx1': 'jxs_asx1_day__flare26t__9.png', 'gjx1': 'jxs_gjx1_day__flare26t__1.png', 'snx2': 'jxs_snx2_day__flare26t__9.png', 'gjx2': 'jxs_gjx2_day__flare26t__3.png',   # v436 앞 출구가 남은 동안 (9 = 네이버 높이에 맞춰 내린 그림)
    'pgl1': 'jxs_pgl1_day__flare26t__1.png', 'pgn1': 'jxs_pgn1_day__flare26t__3.png',   # v438 자주 다니시는 판교 두 곳
    'pgb1': 'jxs_pgb1_day__sunburst26t__2.png',   # v440 판교IC '분당' 요금소
    # v441 (운전자 2026-12-26 '모든 분기점이나 알려주는 그림이 맞는지도 대조해줘야 해'): 네이버가 다른 차로를 칠한 그림을 띄우는 아홉 곳
    'agc1': 'jxs_agc1_day__sunburst26t__2.png', 'jhp1': 'jxs_jhp1_day__sunburst26t__2.png', 'njh1': 'jxs_njh1_day__sunburst26t__2.png',
    'mpc1': 'jxs_mpc1_day__flare26t__2.png', 'jad1': 'jxs_jad1_day__sunburst26t__2.png', 'mda2': 'jxs_mda2_day__sunburst26t__1.png',
    'gyd2': 'jxs_gyd2_day__sunburst26t__2.png', 'chd2': 'jxs_chd2_day__flare26t__2.png', 'hes2': 'jxs_hes2_day__flare26t__1.png',
}
_NIGHTD = (_NIGHT_HEAD + 'Redraw THIS EXACT picture as the same scene at night. Keep everything else identical: the camera, every lane and lane '
           'line, the coloured lane paint, every white road arrow exactly as drawn, the gore hatching, kerbs, grass, guardrails, walls, the gantry and '
           'the exact position, size and blank faces of the sign boards. Only the light and the sky change: deep navy night sky, warm street '
           'lights on, headlight glow on the asphalt. ')
# v298 1060 밤: 운전자가 동그라미 친 낮 그림(flare26p 2, ↱ 몸통은 차로 따라 기울고 끝만 위로)을 그대로 밤으로 — 밤 후보의 ↱ 가 그 모양이 안 나와서
JXS['jxs_1060_nightd'] = (('ai/jxs_1060_day__flare26p__2.png',),
                          _NIGHT_HEAD + 'Redraw THIS EXACT picture as the same scene at night. Keep everything else identical: the camera, every lane and '
                          'lane line, the green lane paint, every white road arrow exactly as drawn (above all the bent arrow in the rightmost green '
                          'lane: its shaft leans along the lane and only its tip turns up), the gore hatching, the gantry and the exact position, '
                          'size and blank faces of the sign boards. Only the light and the sky change. ', JX_NIGHT)
for _id, _day in NIGHT_FROM_DAY.items():
    JXS['jxs_%s_nightd' % _id] = (('ai/' + _day,), _NIGHTD, JX_NIGHT)
# v410: 낮 그림에 건물이 없는 곳 — '아파트 창문 불빛' 글이 있으면 밤에만 산 위에 아파트가 생긴다 (담양IC)
_NO_BLD = {'mr80', 'mr81', 'mr70', 'mr71', 'mr72', 'mr73', 'mr75', 'mr76', 'mr79', 'mr50', 'mr52', 'mr53', 'mr54', 'mr55', 'mr56', 'mr57', 'mr59', 'mr61', 'mr62', 'mr63', 'mr64', 'mr65', 'mr66', 'mr68', 'mr41', 'mr47', 'mr48', 'mr33', 'mr35', 'mr36', 'mr37', 'mr38', 'mr39', 'mr18', 'mr19', 'mr22', 'mr23', 'mr27', 'mr17', 'mr12', 'mr14', 'mr16', 'mr11', 'mr08', 'mr09', 'mr07', 'mr02', 'mr03', 'mr04', 'mr05', 'mr06', 'snx2', 'dsx1', 'snx1', 'asx1', 'dyg1', 'gil2', 'ssb2', 'grn1', 'grn2', 'ims1', 'hni1', 'gju1', 'gpo1', 'sas1', 'gsn1', 'bgy1', 'bgy2', 'bgy3', 'hci1', 'smj1', 'ssg1', 'gju2', 'djn1', 'hni2', 'sgk1', 'dyy1', 'grk1', 'gpo2', 'gcn1', 'sjj1', 'usj1', 'usj2', 'mjk1', 'dst1', 'yjj1', 'glj1', 'gli1', 'gli2', 'bgn1', 'bgn2', 'msa1', 'sjg1', 'hwg1', 'hwg2', 'uns1', 'npo1', 'dgh1', 'sus1', 'sus2', 'pht1', 'hjd1', 'hjd2', 'mpg1', 'dhp1', 'hob1', 'hob2', 'dms2', 'sng1', 'grg1'}
for _id in _NO_BLD:
    _f = lambda t: t.replace('the apartment windows on the horizon are lit, ', '').replace(' apartment windows glowing,', '')
    JXS['jxs_%s_nightd' % _id] = (('ai/' + NIGHT_FROM_DAY[_id],), _f(_NIGHTD) + 'There are NO buildings in this picture and none may be added: the hills and '
                                  'the horizon stay completely dark, with NO lit windows and NO city lights. ', _f(JX_NIGHT))
# v298: 2판 모양 그림 밤도 같은 머리말 (x42c 밤을 처음 그리기 전에 — 26e 모델은 밤 글이 맨 끝이면 낮으로 그리기 쉽다)
for _k in [k for k in JX2 if k.endswith('_night')]:
    JX2[_k] = (JX2[_k][0], _NIGHT_HEAD + JX2[_k][1], JX2[_k][2])


def _gpt25(model):
    return (model, 0.005, lambda p, imgs, wide=False: {'prompt': p, 'images': imgs, 'size': '1536x1024' if wide else '1024x1024',
                                                       'quality': 'medium', 'background': 'opaque', 'output_format': 'png', 'n': 1})


# 모델: 짧은 이름 → (모델 ID, 장당 가격, 요청 본문 만들기)
MODELS = {
    'flare': _gpt25('openai/gpt-image-2.5-flare/edit'),          # 기본 (싸고 최신)
    'sunburst': _gpt25('openai/gpt-image-2.5-sunburst/edit'),    # 기본 (싸고 최신)
    'gptdev': ('openai/gpt-image-2-developer/edit', 0.005,
               lambda p, imgs, wide=False: {'prompt': p, 'images': imgs, 'size': '1536x1024' if wide else '1024x1024',
                                           'quality': 'high', 'output_format': 'png'}),
    'gpt15': ('openai/gpt-image-1.5/edit', 0.005,
              lambda p, imgs, wide=False: {'prompt': p, 'images': imgs, 'size': '1536x1024' if wide else '1024x1024',
                                          'quality': 'high', 'input_fidelity': 'high', 'output_format': 'png'}),
    'gpt': ('openai/gpt-image-2/edit', 0.006,
            lambda p, imgs, wide=False: {'prompt': p, 'images': imgs, 'size': '1536x1024' if wide else '1024x1024',
                                        'quality': 'high', 'output_format': 'png'}),
    's55': ('bytedance/seedream-v5.5/edit', 0.016,
            lambda p, imgs, wide=False: {'prompt': p, 'reference_images': imgs, 'size': '2048*1152' if wide else '1024*1024',
                                        'output_format': 'png', 'background': 'opaque'}),
    's50p': ('bytedance/seedream-v5.0-pro/edit', 0.036,
             lambda p, imgs, wide=False: {'prompt': p, 'images': imgs, 'size': '2048*1152' if wide else '1024*1024',
                                         'output_format': 'png', 'background': 'opaque'}),
    'flare26e': ('openai/gpt-image-2.6-flare/edit', 0.008,
                 lambda p, imgs, wide=False: {'prompt': p, 'images': imgs, 'size': 'auto', 'quality': 'medium',
                                              'background': 'opaque', 'output_format': 'png', 'n': 1}),
    'sunburst26e': ('openai/gpt-image-2.6-sunburst/edit', 0.008,
                    lambda p, imgs, wide=False: {'prompt': p, 'images': imgs, 'size': 'auto', 'quality': 'medium',
                                                 'background': 'opaque', 'output_format': 'png', 'n': 1}),
    # 글로만 그리는 모델 (참고 그림을 보내지 않는다)
    'flare26': ('openai/gpt-image-2.6-flare/text-to-image', 0.007,
                lambda p, imgs, wide=False: {'prompt': p, 'size': '1536x576' if wide == 'pano' else '1536x1024' if wide else '1024x1024', 'quality': 'medium',
                                             'complexity': 'high', 'background': 'opaque', 'output_format': 'png', 'n': 1}),
    'sunburst26': ('openai/gpt-image-2.6-sunburst/text-to-image', 0.007,
                   lambda p, imgs, wide=False: {'prompt': p, 'size': '1536x576' if wide == 'pano' else '1536x1024' if wide else '1024x1024', 'quality': 'medium',
                                                'complexity': 'high', 'background': 'opaque', 'output_format': 'png', 'n': 1}),
    'ideo': ('ideogram/v4/quality/text-to-image', 0.025,
             lambda p, imgs, wide=False: {'prompt': p[:2000], 'image_size': 'landscape_4_3' if wide else 'square_hd',
                                          'output_format': 'png'}),
    'nb2': ('google/nano-banana-2/edit', 0.08,
            lambda p, imgs, wide=False: {'prompt': p, 'images': imgs, 'aspect_ratio': '16:9' if wide else '1:1',
                                        'resolution': '1k', 'output_format': 'png'}),
}


MODELS['flare26b'], MODELS['sunburst26b'] = MODELS['flare26'], MODELS['sunburst26']        # 3판(굵은 화살표)
MODELS['flare26g'], MODELS['sunburst26g'] = MODELS['flare26e'], MODELS['sunburst26e']      # 회전교차로 잔디
MODELS['flare26n'], MODELS['sunburst26n'] = MODELS['flare26e'], MODELS['sunburst26e']      # v298 jxs 밤 다시 (같은 모델, 앞 후보를 덮어쓰지 않게 파일 이름만 다르게)
MODELS['flare26p'], MODELS['sunburst26p'] = MODELS['flare26e'], MODELS['sunburst26e']      # v298b ↱ 원근 (운전자 빨간 그림) — 지금 고른 26n 그림을 덮어쓰지 않게
MODELS['flare26q'], MODELS['sunburst26q'] = MODELS['flare26e'], MODELS['sunburst26e']      # v298c 1060 네이버 길 모양 밑그림 — 26p 그림을 덮어쓰지 않게
MODELS['flare26y'], MODELS['sunburst26y'], MODELS['s55y'] = MODELS['flare26e'], MODELS['sunburst26e'], MODELS['s55']   # v316 운전자 16곳 검토 다시 그림 (12/3 밤)
MODELS['s55z'] = MODELS['s55']   # v315 1060 카메라 오른쪽으로 3m 밑그림 — 앞 s55s 그림을 덮어쓰지 않게
MODELS['flare26m'], MODELS['sunburst26m'], MODELS['s55m'] = MODELS['flare26e'], MODELS['sunburst26e'], MODELS['s55']   # v318 1060 원주 따로 · 위에서 본 구도 (운전자 12/3 7·8번 다시)
MODELS['flare26t'], MODELS['sunburst26t'], MODELS['s55t'] = MODELS['flare26e'], MODELS['sunburst26e'], MODELS['s55']   # v320 네이버 따라 칠한 밑그림 (운전자 12/3 3차)
MODELS['flare26w'] = MODELS['flare26e']   # v320 고친 낮 그림(12번 갓길 · 15번 ↱)을 밤으로 — 앞 밤 그림을 덮어쓰지 않게
MODELS['flare26v'], MODELS['sunburst26v'], MODELS['s55v'] = MODELS['flare26e'], MODELS['sunburst26e'], MODELS['s55']   # v322 1020k 네이버 따라 칠한 밑그림
MODELS['s55s'] = MODELS['s55']   # v298c 1060 인천 길 S자(오른쪽 → 왼쪽) 밑그림 — 앞 s55 그림을 덮어쓰지 않게
MODELS['flare26v'], MODELS['sunburst26v'] = MODELS['flare26e'], MODELS['sunburst26e']      # 초록 길·입체감 (2026-11-15)
MODELS['flare26s'], MODELS['sunburst26s'] = MODELS['flare26e'], MODELS['sunburst26e']      # 분기점 그림 파란 빛 은은하게
MODELS['flare26d'], MODELS['sunburst26d'] = MODELS['flare26e'], MODELS['sunburst26e']      # 회전교차로 거리감
MODELS['flare26j'], MODELS['sunburst26j'] = MODELS['flare26'], MODELS['sunburst26']        # 분기점 그림: 길게 이어진 화살표
MODELS['flare26k'], MODELS['sunburst26k'] = MODELS['flare26e'], MODELS['sunburst26e']      # 비켜 가기 굵게
MODELS['flare26x'], MODELS['sunburst26x'] = MODELS['flare26e'], MODELS['sunburst26e']      # 분기점 그림: 깔끔하게·긴 화살표
MODELS['flare26t'], MODELS['sunburst26t'] = MODELS['flare26e'], MODELS['sunburst26e']      # 분기점 그림: 흰 점선 그대로, 옆 틈만 은은하게
MODELS['flare26f'], MODELS['sunburst26f'] = MODELS['flare26e'], MODELS['sunburst26e']      # 분기점 그림: 사용자 표시한 곳만 고치기 (fix4)
MODELS['flare26r'], MODELS['sunburst26r'] = MODELS['flare26e'], MODELS['sunburst26e']      # 낮 나가기 2차 (fix5)
MODELS['flare26w'], MODELS['sunburst26w'] = MODELS['flare26e'], MODELS['sunburst26e']      # 지하차도 진입 벽 없애기 (fix6)
MODELS['flare26u'], MODELS['sunburst26u'] = MODELS['flare26'], MODELS['sunburst26']        # 지하차도 진입 새 구도 (under3d, 글로만)
MODELS['flare26z'], MODELS['sunburst26z'] = MODELS['flare26e'], MODELS['sunburst26e']      # v315 탄천IC tc1 '수서' ↱ 밑그림 다시 — 앞 26n 그림을 덮어쓰지 않게
T2I_MODELS = {'flare26', 'sunburst26', 'ideo', 'flare26b', 'sunburst26b', 'flare26j', 'sunburst26j', 'flare26u', 'sunburst26u'}


def http(method, url, key, body=None, timeout=60):
    data = json.dumps(body).encode('utf-8') if body is not None else None
    req = urllib.request.Request(url, data=data, method=method, headers={
        'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json', 'User-Agent': UA})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, json.loads(r.read().decode('utf-8') or '{}')
    except urllib.error.HTTPError as e:
        txt = e.read().decode('utf-8', 'replace')
        try:
            return e.code, json.loads(txt)
        except ValueError:
            return e.code, {'raw': txt[:300]}


def ref_input(rel):
    """참고 그림: GitHub Pages 주소가 열리고 내 파일과 같은 크기면 주소, 아니면 base64 data URI
    (밑그림을 고쳐 올린 직후에는 Pages 가 10분쯤 예전 파일을 줄 수 있어 크기로 확인한다)"""
    url = PAGES + rel
    path = os.path.join(SRC, rel)
    try:
        with urllib.request.urlopen(urllib.request.Request(url, method='HEAD', headers={'User-Agent': UA}), timeout=15) as r:
            if r.status == 200 and str(os.path.getsize(path)) == (r.headers.get('Content-Length') or ''):
                return url
    except Exception:
        pass
    mime = 'image/webp' if path.endswith('.webp') else 'image/png'
    with open(path, 'rb') as fh:
        return 'data:%s;base64,' % mime + base64.b64encode(fh.read()).decode('ascii')


def submit(key, model_id, body):
    body = dict(body, model=model_id)
    st, j = http('POST', API + '/generateImage', key, body)
    pid = (j.get('data') or {}).get('id') if isinstance(j, dict) else None
    if st != 200 or not pid:
        raise RuntimeError('submit %s: HTTP %s %s' % (model_id, st, json.dumps(j, ensure_ascii=False)[:300]))
    return pid


def wait(key, pid, limit=300):
    t0 = time.time()
    while time.time() - t0 < limit:
        st, j = http('GET', API + '/prediction/' + pid, key)
        d = (j.get('data') or {}) if isinstance(j, dict) else {}
        s = str(d.get('status', '')).lower()
        if s in ('completed', 'succeeded'):
            outs = d.get('outputs') or d.get('urls') or []
            if not outs:
                raise RuntimeError('완료됐는데 결과 주소가 없음: ' + json.dumps(d, ensure_ascii=False)[:300])
            return outs[0]
        if s == 'failed':
            raise RuntimeError('실패: ' + str(d.get('error') or d)[:300])
        time.sleep(3)
    raise RuntimeError('5분 안에 끝나지 않음')


def save(out, path):
    if out.startswith('http'):
        with urllib.request.urlopen(urllib.request.Request(out, headers={'User-Agent': UA}), timeout=60) as r:
            data = r.read()
    else:
        data = base64.b64decode(out.split(',', 1)[-1])
    with open(path, 'wb') as fh:
        fh.write(data)


def contact(files):
    try:
        from PIL import Image, ImageDraw
    except ImportError:
        return None
    icons = sorted({os.path.basename(f).split('__')[0] for f in files})
    cols = sorted({'__'.join(os.path.basename(f).split('__')[1:]) for f in files})
    cell = 220
    sheet = Image.new('RGB', (cell * len(cols), (cell + 18) * len(icons)), (40, 40, 40))
    d = ImageDraw.Draw(sheet)
    for f in files:
        b = os.path.basename(f)
        r, c = icons.index(b.split('__')[0]), cols.index('__'.join(b.split('__')[1:]))
        im = Image.open(f).convert('RGB').resize((cell - 6, cell - 6))
        sheet.paste(im, (c * cell + 3, r * (cell + 18) + 3))
        d.text((c * cell + 6, r * (cell + 18) + cell - 2), b.replace('.png', ''), fill=(230, 230, 230))
    path = os.path.join(OUT, 'contact.png')
    sheet.save(path)
    return path

# 옛 방식 갈림 그림 (v437 에 없앰): 칸 이름 앞머리와 묶음 이름 — main() 이 받지 않는다
OLD_SLOTS = ('junc_', 'jx_', 'jx2_')
OLD_GROUPS = {'jx', 'jx2', 'junc', 'junc2', 'junc3', 'jbg', 'soft', 'clean', 'under3d', 'mainline', 'fix4', 'fix5', 'fix6'}



def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--models', default='')   # 비우면: 참고 그림이 있는 칸은 flare,sunburst / 글로만 쓰는 칸은 flare26,sunburst26   # 다른 모델도: flare,sunburst,gptdev,gpt15,gpt,s55,s50p,nb2
    ap.add_argument('--icons', default=','.join(k for k in JOBS if not k.startswith(OLD_SLOTS)))
    ap.add_argument('--per', type=int, default=1)
    ap.add_argument('--dry', action='store_true')
    a = ap.parse_args()
    # v437 고정 규칙 (운전자 2026-12-26 '초기 기존 파란색 길 이런것도 없애주고 … 기존 방식은 버려줘'): 갈림 그림은 그 자리의 네이버 화면을 따라 그린 곳마다 그림(jxs_<곳>)만.
    #   옛 방식 그림은 더 만들지 않는다 (앱 · 그림 목록 · 관리 페이지에서도 뺐다 — 아래 옛 글은 참고용으로만 남아 있다)
    old = [i for i in a.icons.split(',') if i in OLD_GROUPS or i.startswith(OLD_SLOTS)]
    if old:
        sys.exit('옛 방식 갈림 그림은 더 만들지 않습니다 (v437 고정 규칙): ' + ', '.join(old) + ' — 곳마다 그림(jxs_<곳>)만 그립니다')
    if 'grass' in a.icons.split(','):
        JOBS.update(GRASS)   # 회전교차로 4칸을 '잔디' 편집으로
    if 'green' in a.icons.split(','):
        JOBS.update(GREEN)   # 고른 그림을 초록 길·입체감으로 고치기
    if 'soft' in a.icons.split(','):
        JOBS.update(SOFT)    # 분기점 그림 파란 빛 은은하게
    if 'rbdepth' in a.icons.split(','):
        JOBS.update(RBDEPTH)   # 회전교차로 거리감
    if 'slbold' in a.icons.split(','):
        JOBS.update(SLBOLD)   # 살짝 왼쪽 굵게
    if 'sharp' in a.icons.split(','):
        JOBS.update(SHARPBOLD)   # 급회전 굵게
    if 'klbold' in a.icons.split(','):
        JOBS.update(KLBOLD)   # 비켜 가기(왼쪽) 굵게
    if 'clean' in a.icons.split(','):
        JOBS.update(CLEAN)   # 분기점 그림: 깔끔하게, 화살표 꼬리를 맨 아래까지
    if 'under3d' in a.icons.split(','):
        JOBS.update(UNDER3D)   # 지하차도 진입 새 구도
    if 'grade3' in a.icons.split(','):
        JOBS.update(GRADE3)   # 고가·지하차도 진입 정면 입체 아이콘 (2026-11-15)
    if 'grade4' in a.icons.split(','):
        JOBS.update(GRADE4)   # 지하차도·고가·옆길 강한 원근 (2026-11-15)
    if 'mainline' in a.icons.split(','):
        JOBS.update(MAINLINE)   # 본선 직진 분기점 (v133)
    if 'fix6' in a.icons.split(','):
        JOBS.update(FIX6)   # 지하차도 진입 벽 없애기
    if 'fix5' in a.icons.split(','):
        JOBS.update(FIX5)   # 낮 나가기 2차
    if 'fix4' in a.icons.split(','):
        JOBS.update(FIX4)   # 분기점 그림: 사용자가 X·동그라미 친 곳만 고치기
    if 'jc' in a.icons.split(','):
        JOBS.update(JCNAVER)   # 분기 후 합류 (v156)
    if 'jbg' in a.icons.split(','):
        JOBS.update(JBG)   # v197 분기점 장면 풍경
    if 'jx' in a.icons.split(',') or any(i.startswith('jx_') for i in a.icons.split(',')):
        JOBS.update(JX)   # 네이버식 분기점 그림 (2026-11-25)
    if 'jx2' in a.icons.split(',') or any(i.startswith('jx2_') for i in a.icons.split(',')):
        JOBS.update(JX2)   # 2판 (v256, 정사각형 → 앱이 4:3)
    if 'jxs' in a.icons.split(',') or any(i.startswith('jxs_') for i in a.icons.split(',')):
        JOBS.update(JXS)   # v298 곳마다 그림
    if 'junc3' in a.icons.split(','):
        JOBS.update(JUNC3)   # 분기점 그림 14장: 길게 이어진 화살표·은은한 파란 빛
    models = [m for m in (a.models or 'flare,sunburst,flare26,sunburst26').split(',') if m in MODELS]
    # 묶음 이름: cars = 모든 차 아이콘(car_*·cute_*), guide = 차가 아닌 안내 아이콘·분기점 그림 전부
    is_car = lambda k: k.startswith(('car_', 'cute_'))
    is_sign = lambda k: k.startswith('sign_')
    groups = {'cars': [k for k in JOBS if is_car(k)], 'signs': [k for k in JOBS if is_sign(k)],
              'guide': [k for k in JOBS if not is_car(k) and not is_sign(k)],
              'roads': ROADS, 'rb': RBS, 'redo': ROADS + RBS,
              'fix': RBS + ['inr', 'outs', 'ins', 'under_s', 'side_l', 'side_r'], 'fix2': RBS + ['under_s'], 'fix3': ['outs', 'ins', 'over_r', 'under_s', 'under_r', 'side_r', 'oside_r'], 'grass': RBS, 'junc': sorted(PANO), 'green': list(GREEN_KIND), 'junc2': JV2, 'soft': list(SOFT), 'rbdepth': list(RBDEPTH), 'junc3': list(JUNC3), 'clean': list(CLEAN), 'klbold': ['kl'], 'sharp': ['sharp_r'], 'slbold': ['sl'], 'fix4': list(FIX4), 'fix5': list(FIX5), 'fix6': list(FIX6), 'under3d': list(UNDER3D), 'grade3': list(GRADE3), 'grade4': list(GRADE4), 'mainline': list(MAINLINE), 'jc': ['jc'], 'cams': list(CAMS), 'camnum': list(CAMNUM), 'jbg': list(JBG), 'jx': list(JX), 'jx2': list(JX2), 'jxs': list(JXS)}
    want = []
    for i in a.icons.split(','):
        want += groups.get(i, [i])
    icons = [i for i in dict.fromkeys(want) if i in JOBS and not i.startswith(OLD_SLOTS)]   # 묶음(guide …)에 섞인 옛 칸도 뺀다
    # 글로만 쓰는 칸(참고 그림 없음)은 글로 그리는 모델로만
    auto = not a.models
    jobs = [(i, m, n) for i in icons for m in models for n in range(1, a.per + 1)
            if (m in T2I_MODELS) == (not JOBS[i][0]) or (not auto and (JOBS[i][0] or m in T2I_MODELS))]
    cost = sum(MODELS[m][1] for _, m, _ in jobs)
    print('만들 그림 %d장, 예상 비용 약 $%.2f  (모델: %s)' % (len(jobs), cost, ', '.join(m for m in models if any(m == x for _, x, _ in jobs))))
    if a.dry:
        return
    key = os.environ.get('ATLAS_API_KEY') or os.environ.get('ATLASCLOUD_API_KEY')
    if not key and os.name == 'nt':
        # setx 로 저장한 키는 이미 열려 있던 창에는 안 보인다: 사용자 환경 변수(레지스트리)에서 직접 읽는다
        try:
            import winreg
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, 'Environment') as hk:
                key = winreg.QueryValueEx(hk, 'ATLAS_API_KEY')[0]
        except OSError:
            key = None
    if not key:
        sys.exit('ATLAS_API_KEY 환경 변수가 없습니다. PowerShell: $env:ATLAS_API_KEY = "<키>" 를 먼저 입력하세요.')
    os.makedirs(OUT, exist_ok=True)
    as_list = lambda r: [r] if isinstance(r, str) else list(r)
    cache = {}
    refs = {i: [cache.setdefault(r, ref_input(r)) for r in as_list(JOBS[i][0])] for i in icons}
    print('참고 그림:', ', '.join('%s=%s' % (i, '+'.join('URL' if r.startswith('http') else 'b64' for r in rs)) for i, rs in refs.items()))
    pending = []
    for i, m, n in jobs:
        mid, price, mk = MODELS[m]
        try:
            ref, style, extra = JOBS[i]
            try:
                pid = submit(key, mid, mk(style + extra, refs[i], 'pano' if i in PANO else i in WIDE or i in WIDE_JX))
            except RuntimeError as e:
                if len(refs[i]) < 2:
                    raise
                print('  (참고 그림 여러 장이 안 돼 밑그림 한 장으로 다시: %s)' % str(e)[:120])
                pid = submit(key, mid, mk(style + extra, refs[i][:1], 'pano' if i in PANO else i in WIDE or i in WIDE_JX))
            pending.append((i, m, n, pid))
            print('  보냄 %-5s %-5s #%d' % (i, m, n))
        except Exception as e:
            print('  ✗ 보내기 실패 %-5s %-5s #%d: %s' % (i, m, n, e))
        time.sleep(0.4)
    files = []
    for i, m, n, pid in pending:
        path = os.path.join(OUT, '%s__%s__%d.png' % (i, m, n))
        try:
            save(wait(key, pid), path)
            files.append(path)
            print('  ✓ %s' % os.path.relpath(path, ROOT))
        except Exception as e:
            print('  ✗ %-5s %-5s #%d: %s' % (i, m, n, e))
    sheet = contact(files) if files else None
    print('\n완료: %d/%d장%s' % (len(files), len(jobs), ('  · 한눈에 보기: ' + os.path.relpath(sheet, ROOT)) if sheet else ''))
    if files:
        # 명령 하나로 끝나게: 분홍 바탕을 빼 앱·관리 페이지용 img/ai/*.webp 와 manifest.json 까지 만든다
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        import build_ai_icons
        build_ai_icons.main()
        print('\n다 됐어요. Claude 에게 "다 했어" 라고 알려 주세요.')


if __name__ == '__main__':
    main()
