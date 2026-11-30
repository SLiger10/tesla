"""목적지 없이 고속도로를 달릴 때 앞 휴게소까지 도로를 따라 잰 거리 (v303, 2026-11-30 운전자 '목적지를 찍지 않고 일반 주행하고
있을때 가는 곳이 고속도로면 휴게소 정도는 보여줘도 좋을 거 같고').

    set TMP=D:\\tmp & set TEMP=D:\\tmp
    py -X utf8 tools/osm_rest_ahead.py D:/osm/south-korea-latest.osm.pbf

길안내 중에는 경로선을 따라 휴게소 진입로까지 잰다(ensureRouteRest). 경로가 없으면 앞으로 갈 길을 모르므로, OSM 고속도로 본선
(motorway, 한 방향 trunk)의 진행 방향 길을 휴게소 진입로 갈림점(data/rest.json entries, tools/osm_rest.py)에서 거슬러 LIMIT 만큼
따라가 '이 본선 점에서 그 진입로까지 몇 m'를 미리 재 둔다. 겹치는 길은 한 번만 담는다:
  1. 거슬러 간 길(모든 휴게소의 것을 합친 것)을 갈림·합류·진입로 점에서 끊어 줄(chain)로 나눈다.
  2. 줄마다 점을 줄이고(Douglas-Peucker 8m), 줄 끝에서 닿는 진입로와 그 거리(줄 끝 → 진입로)를 적는다.
  3. data/rest_ahead.json: {date, limit, chains: [[점(1e5 정수, 앞 점과의 차), 길이 m, [[휴게소 행 번호, 줄 끝에서 m], ...]], ...]}
앱은 내 차가 어느 줄 위(20m 안, 진행 방향 35° 안)인지 찾아 '줄에서 남은 길이 + 줄 끝에서 진입로까지'로 앞 휴게소를 고른다.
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
OUT = ROOT + 'data/rest_ahead.json'
LIMIT = 32000.0
KY = 110540.0


def kx(lat):
    return 111320.0 * math.cos(math.radians(lat))


def dist_m(a, b):
    dy = (a[0] - b[0]) * KY
    dx = (a[1] - b[1]) * kx((a[0] + b[0]) / 2)
    return math.hypot(dx, dy)


class H(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.ways = []

    def way(self, w):
        hw = w.tags.get('highway')
        if hw not in ('motorway', 'trunk'):
            return
        ow = w.tags.get('oneway', '')
        if hw == 'trunk' and ow not in ('yes', '1', 'true', '-1'):
            return   # 양방향 일반 국도는 반대 차로와 섞인다
        if hw == 'motorway' and ow == 'no':
            return
        try:
            nodes = [(n.ref, n.lat, n.lon) for n in w.nodes]
        except osmium.InvalidLocationError:
            return
        if len(nodes) < 2:
            return
        if ow == '-1':
            nodes.reverse()
        self.ways.append((nodes, hw == 'motorway'))


h = H()
h.apply_file(PBF, locations=True, idx='flex_mem')
print('main ways', len(h.ways))

pos = {}
rev = defaultdict(list)    # v → [(u, d)]  u→v
fwd = defaultdict(list)
grid = defaultdict(list)
mw = {}
for nodes, ismw in h.ways:
    for r, la, lo in nodes:
        if r not in pos:
            pos[r] = (la, lo)
            grid[(int(la * 500), int(lo * 500))].append(r)   # 약 200m 칸
    for k in range(len(nodes) - 1):
        a, b = nodes[k][0], nodes[k + 1][0]
        if a == b:
            continue
        d = dist_m(pos[a], pos[b])
        rev[b].append((a, d))
        fwd[a].append((b, d))
        mw[(a, b)] = mw.get((a, b), False) or ismw


def near_node(p, m):
    cy, cx = int(p[0] * 500), int(p[1] * 500)
    best = None
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            for r in grid.get((cy + dy, cx + dx), ()):
                d = dist_m(pos[r], p)
                if d < m and (best is None or d < best[0]):
                    best = (d, r)
    return best[1] if best else None


data = json.load(open(REST, encoding='utf-8'))
items, entries = data['items'], data['entries']
trees = []          # (휴게소 행, 진입로 점, {점: 진입로까지 m}, {점: 다음 점(진입로 쪽)})
miss = []
for k, ents in enumerate(entries):
    if not ents:
        miss.append(items[k][2] + ' ' + items[k][3])
    for e in ents:
        src = near_node((e[0], e[1]), 6)
        if src is None:
            miss.append(items[k][2] + ' ' + items[k][3] + ' (본선 점 없음)')
            continue
        dist, nxt = {src: 0.0}, {src: None}
        pq = [(0.0, src)]
        while pq:
            d, v = heapq.heappop(pq)
            if d > dist.get(v, 1e18):
                continue
            for u, w in rev.get(v, ()):
                nd = d + w
                if nd > LIMIT + 3000:
                    continue
                if nd < dist.get(u, 1e18):
                    dist[u] = nd
                    nxt[u] = v
                    heapq.heappush(pq, (nd, u))
        trees.append((k, src, dist, nxt))
print('entry trees', len(trees), 'missing', len(miss))
for m in miss:
    print('  -', m)

# 모든 나무의 길(u → nxt[u])을 합친다
edges = set()
srcs = set()
for _, src, dist, nxt in trees:
    srcs.add(src)
    for u, v in nxt.items():
        if v is not None:
            edges.add((u, v))
out_n = defaultdict(list)
in_n = defaultdict(list)
for u, v in edges:
    out_n[u].append(v)
    in_n[v].append(u)
nodes_all = set(out_n) | set(in_n)


def is_break(n):
    return n in srcs or len(out_n.get(n, ())) != 1 or len(in_n.get(n, ())) != 1


# 줄: 끊는 점에서 시작해 다음 끊는 점까지
chains = []
seen = set()
for s in nodes_all:
    if not is_break(s):
        continue
    for v in out_n.get(s, ()):
        if (s, v) in seen:
            continue
        line = [s, v]
        seen.add((s, v))
        while not is_break(line[-1]):
            nx = out_n[line[-1]][0]
            if (line[-1], nx) in seen:
                break
            seen.add((line[-1], nx))
            line.append(nx)
        chains.append(line)
# 고리처럼 끊는 점이 없는 줄 (드묾)
for u, v in edges:
    if (u, v) not in seen:
        line = [u, v]
        seen.add((u, v))
        while out_n.get(line[-1]) and (line[-1], out_n[line[-1]][0]) not in seen:
            nx = out_n[line[-1]][0]
            seen.add((line[-1], nx))
            line.append(nx)
        chains.append(line)
print('chains', len(chains))


def dp(pts, tol):
    if len(pts) < 3:
        return list(range(len(pts)))
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    st = [(0, len(pts) - 1)]
    while st:
        a, b = st.pop()
        A, B = pts[a], pts[b]
        ax, ay = 0.0, 0.0
        bx, by = (B[1] - A[1]) * kx(A[0]), (B[0] - A[0]) * KY
        L2 = bx * bx + by * by
        best, bi = -1.0, -1
        for i in range(a + 1, b):
            px, py = (pts[i][1] - A[1]) * kx(A[0]), (pts[i][0] - A[0]) * KY
            t = 0.0 if L2 == 0 else max(0.0, min(1.0, (px * bx + py * by) / L2))
            d = math.hypot(px - t * bx, py - t * by)
            if d > best:
                best, bi = d, i
        if best > tol:
            keep[bi] = True
            st.append((a, bi))
            st.append((bi, b))
    return [i for i, k in enumerate(keep) if k]


out = []
npts = 0
for line in chains:
    end = line[-1]
    last = line[-2]
    ents = []
    for k, src, dist, nxt in trees:
        # 줄의 마지막 길이 이 진입로 나무의 길이면(마지막 앞 점의 다음 점이 줄 끝) 줄 끝에서 그 진입로까지 dist[end]
        if end in dist and nxt.get(last) == end and dist[end] <= LIMIT:
            ents.append([k, round(dist[end])])
    if not ents:
        continue
    pts = [pos[n] for n in line]
    length = sum(dist_m(pts[i], pts[i + 1]) for i in range(len(pts) - 1))
    keep = dp(pts, 8.0)
    sp = [pts[i] for i in keep]
    enc = []
    py_, px_ = 0, 0
    for la, lo in sp:
        iy, ix = round(la * 1e5), round(lo * 1e5)
        enc += [iy - py_, ix - px_]
        py_, px_ = iy, ix
    npts += len(sp)
    ents.sort(key=lambda x: x[1])
    out.append([enc, round(length), ents, 1 if all(mw.get((line[i], line[i + 1]), False) for i in range(len(line) - 1)) else 0])
print('chains kept', len(out), 'points', npts)
with open(OUT, 'w', encoding='utf-8', newline='\n') as fh:
    json.dump({'date': data.get('date', ''), 'limit': LIMIT, 'chains': out}, fh, ensure_ascii=False, separators=(',', ':'))
import os  # noqa: E402
print('bytes', os.path.getsize(OUT))
