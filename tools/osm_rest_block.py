"""진입로보다 뒤에서 본선에 합쳐지는 길: 그 길로 들어오면 휴게소에 못 들어간다 (v349, 2026-12-13).

    py -X utf8 tools/osm_rest_block.py D:/osm/south-korea-latest.osm.pbf

운전자 (2026-12-13): '휴게소가 나오는건 맞지만 내가 가는 방향에서는 휴게소를 갈 수 없는 상황도 있는데 그게 헷갈리네, 자꾸 나오니까'.
예: 중부고속도로 → 하남분기점 → 서울외곽 판교 방향. 분기점 연결로가 서하남행복드림쉼터 진입로가 갈라진 뒤에 본선에 합쳐져
이 길로 오면 쉼터에 못 들어가는데, 경로가 진입로 갈림점 20m 옆을 같은 방향으로 지나서 '다음 휴게소'로 떴다.

경로선이 갈림점 옆을 지나는지로는 이 둘(본선으로 온 차 · 뒤에서 합쳐지는 연결로로 온 차)을 가를 수 없어 도로망으로 미리 찾는다:
  1. 진입로 갈림점(data/rest.json entries, tools/osm_rest.py)에서 본선을 진행 방향으로 2km 따라가며
     본선에 들어오는 다른 길(연결로·다른 고속도로)을 모두 찾는다.
  2. 그 길을 합류점에서 거슬러 120m 올라간 점과 그 점의 진행 방위각을 '막힘 점'으로 적는다
     (그 점에서 같은 휴게소의 어느 진입로에도 3km 안에 닿을 수 없는 것만).
  3. data/rest.json 에 blocks 를 덧붙인다: 휴게소 행마다 [[위도, 경도, 방위각], ...]
앱(ensureRouteRest)은 경로가 막힘 점을 같은 방향으로 지난 뒤 그 휴게소 옆을 지나면 그 휴게소를 뺀다.
"""
import json
import math
import sys
import heapq
from collections import defaultdict

sys.path.insert(0, r'D:\pylib')
import osmium  # noqa: E402

PBF = sys.argv[1] if len(sys.argv) > 1 else r'D:\osm\south-korea-latest.osm.pbf'
ROOT = __file__.rsplit('tools', 1)[0]
REST = ROOT + 'data/rest.json'
MAIN = {'motorway', 'trunk'}
ROADS = MAIN | {'motorway_link', 'trunk_link', 'primary', 'primary_link', 'secondary', 'secondary_link', 'tertiary', 'service', 'unclassified'}
DOWN = 2000.0     # 갈림점 뒤 이만큼 안에서 합쳐지는 길
BACK = 120.0      # 합류점에서 거슬러 올라간 막힘 점
REACH = 3000.0
KY = 110540.0


def kx(lat):
    return 111320.0 * math.cos(math.radians(lat))


def dist_m(a, b):
    dy = (a[0] - b[0]) * KY
    dx = (a[1] - b[1]) * kx((a[0] + b[0]) / 2)
    return math.hypot(dx, dy)


def bearing(a, b):
    dy = (b[0] - a[0]) * KY
    dx = (b[1] - a[1]) * kx((a[0] + b[0]) / 2)
    return (math.degrees(math.atan2(dx, dy)) + 360) % 360


data = json.load(open(REST, encoding='utf8'))
items, entries = data['items'], data['entries']
# 휴게소 둘레 6km 안의 길만 담는다
cells = set()
for it in items:
    for dy in range(-6, 7):
        for dx in range(-6, 7):
            cells.add((int(it[0] / 0.01) + dy, int(it[1] / 0.01) + dx))


class H(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.pos = {}
        self.out = defaultdict(list)    # 노드 → [(다음 노드, 본선?)]
        self.inn = defaultdict(list)    # 노드 → [(앞 노드, 본선?)]

    def way(self, w):
        hw = w.tags.get('highway')
        if hw not in ROADS:
            return
        try:
            nodes = [(n.ref, n.lat, n.lon) for n in w.nodes]
        except osmium.InvalidLocationError:
            return
        if not any((int(la / 0.01), int(lo / 0.01)) in cells for _, la, lo in nodes):
            return
        ow = w.tags.get('oneway', '')
        if ow == '-1':
            nodes = nodes[::-1]
        one = ow in ('yes', '1', 'true', '-1') or hw in ('motorway', 'motorway_link') and ow != 'no' or w.tags.get('junction') == 'roundabout'
        main = hw in MAIN and one
        for ref, la, lo in nodes:
            self.pos[ref] = (la, lo)
        for i in range(len(nodes) - 1):
            a, b = nodes[i][0], nodes[i + 1][0]
            self.out[a].append((b, main))
            self.inn[b].append((a, main))
            if not one:
                self.out[b].append((a, main))
                self.inn[a].append((b, main))


h = H()
h.apply_file(PBF, locations=True, idx='flex_mem')
pos, out, inn = h.pos, h.out, h.inn
print('nodes', len(pos))

grid = defaultdict(list)
for ref, (la, lo) in pos.items():
    if any(m for _, m in out.get(ref, [])):
        grid[(int(la / 0.002), int(lo / 0.002))].append(ref)


def main_node(p):
    best = None
    cy, cx = int(p[0] / 0.002), int(p[1] / 0.002)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            for ref in grid.get((cy + dy, cx + dx), []):
                d = dist_m(p, pos[ref])
                if best is None or d < best[0]:
                    best = (d, ref)
    return best


def reach(src, dsts, lim):
    dist = {src: 0.0}
    pq = [(0.0, src)]
    while pq:
        c, a = heapq.heappop(pq)
        if a in dsts:
            return True
        if c > lim or c > dist.get(a, 1e18):
            continue
        for b, _ in out.get(a, []):
            nc = c + dist_m(pos[a], pos[b])
            if nc < dist.get(b, 1e18):
                dist[b] = nc
                heapq.heappush(pq, (nc, b))
    return False


def seg_dist(p, a, b):
    ax, ay = (a[1] - p[1]) * kx(p[0]), (a[0] - p[0]) * KY
    bx, by = (b[1] - p[1]) * kx(p[0]), (b[0] - p[0]) * KY
    dx, dy = bx - ax, by - ay
    L = dx * dx + dy * dy
    t = 0 if L == 0 else max(0.0, min(1.0, -(ax * dx + ay * dy) / L))
    return math.hypot(ax + t * dx, ay + t * dy)


def main_sep(p, hdg):
    """p 에서 같은 방향(40° 안) 본선까지 거리 — 본선 옆에 바짝 붙은 점은 본선으로 달리는 경로와 헷갈린다."""
    best = 1e9
    cy, cx = int(p[0] / 0.002), int(p[1] / 0.002)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            for a in grid.get((cy + dy, cx + dx), []):
                for b, m in out.get(a, []):
                    if not m:
                        continue
                    if abs((bearing(pos[a], pos[b]) - hdg + 540) % 360 - 180) > 40:
                        continue
                    best = min(best, seg_dist(p, pos[a], pos[b]))
    return best


def back_point(merge, frm):
    """합류점 merge 로 들어오는 길(바로 앞 노드 frm)을 거슬러 BACK m 넘게, 같은 방향 본선에서 30m 넘게 떨어진 점까지 올라간 점과 방위각."""
    cur, prev, run = frm, merge, dist_m(pos[frm], pos[merge])
    seen = {merge}
    while run < BACK or (run < 600 and main_sep(pos[cur], bearing(pos[cur], pos[prev])) < 30):
        seen.add(cur)
        ups = [a for a, _ in inn.get(cur, []) if a not in seen and a != prev]
        if len(ups) != 1:
            break
        prev, cur = cur, ups[0]
        run += dist_m(pos[cur], pos[prev])
    return cur, prev


blocks_all = []
n_rest = 0
for k, it in enumerate(items):
    ents = entries[k] if k < len(entries) else []
    enodes = set()
    for e in ents:
        mn = main_node((e[0], e[1]))
        if mn and mn[0] < 15:
            enodes.add(mn[1])
    blocks = []
    for d0 in list(enodes):
        # 본선을 진행 방향으로 DOWN 까지 따라가며 들어오는 다른 길을 모은다
        cur, prev, run, seen = d0, None, 0.0, {d0}
        while run < DOWN:
            nxt = [b for b, m in out.get(cur, []) if m and b not in seen]
            if not nxt:
                break
            if prev is not None:
                for a, _ in inn.get(cur, []):
                    if a == prev or a in seen:
                        continue
                    p, q = back_point(cur, a)
                    if reach(p, enodes, REACH):
                        continue    # 그 길로도 (앞쪽 다른 진입로로) 들어갈 수 있다
                    if reach(d0, {p}, REACH):
                        continue    # 갈림점에서 닿는 길(휴게소 자기 출구 등) — 이미 진입로를 지난 차
                    if main_sep(pos[p], bearing(pos[p], pos[q])) < 30:
                        continue    # 본선에 바짝 붙어 경로로는 가를 수 없다
                    lat, lng = pos[p]
                    blk = [round(lat, 6), round(lng, 6), round(bearing(pos[p], pos[q]))]
                    if all(dist_m((b[0], b[1]), (lat, lng)) > 30 for b in blocks):
                        blocks.append(blk)
            nb = min(nxt, key=lambda b: 0)   # 본선이 갈리면 첫 길만 (분기점 뒤는 휴게소에서 멀다)
            run += dist_m(pos[cur], pos[nb])
            prev, cur = cur, nb
            seen.add(cur)
    if blocks:
        n_rest += 1
    blocks_all.append(blocks)

data['blocks'] = blocks_all
with open(REST, 'w', encoding='utf8') as fh:
    json.dump(data, fh, ensure_ascii=False, separators=(',', ':'))
print('rests with blocks', n_rest, 'of', len(items), 'blocks', sum(len(b) for b in blocks_all))
for it, b in zip(items, blocks_all):
    if b:
        print(' ', it[2], it[3], len(b), b[:3])
