"""data/toured.json — 네이버와 맞춰 본 길 (v432 '처음 가는 길' 안내용).
전국 투어(에뮬레이터)가 끝까지 달린 코스의 경로만 쓴다. 사람이 달린 길로 만든 코스(이름이 v 로 시작)는 넣지 않는다.
usage: py -X utf8 tools/build_toured.py            (투어 한 회를 적용할 때마다, 배포 전에)
형식: {"d": 날짜, "km": 코스 길이 합, "n": 칸 수, "z": base64}
  칸 = (floor(lat/0.0009), floor(lng/0.00113)) 약 100m, 방향 8칸 비트. z = 칸 번호 순서로 [차이 varint][방향 비트 1바이트] …
  칸 번호 = (행 - 36000) * 8192 + (열 - 110000)"""
import base64, datetime, glob, json, math, os, re, sys
TOUR = 'D:/naver-check-data/tour'
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'toured.json')
GL, GO = 0.0009, 0.00113

def main():
    cells, km, n = {}, 0.0, 0
    for f in sorted(glob.glob(TOUR + '/day/*.json')):
        if not re.fullmatch(r'\d{4}-\d\d-\d\d[a-z]?\.json', os.path.basename(f)):
            continue
        st = json.load(open(f, encoding='utf-8'))
        for name, v in ((st.get('courses') or {}) if isinstance(st, dict) else {}).items():
            if not re.match(r't\d', name) or not isinstance(v, dict) or v.get('status') != 'ok':
                continue
            try:
                P = json.load(open('%s/shots/%s/route.json' % (TOUR, name), encoding='utf-8'))['path']
            except (OSError, ValueError, KeyError):
                print('no route', name); continue
            n += 1
            for a, b in zip(P, P[1:]):
                dy, dx = (b[0] - a[0]) * 111320, (b[1] - a[1]) * 111320 * math.cos(math.radians(a[0]))
                L = math.hypot(dx, dy)
                if L < .5:
                    continue
                km += L / 1000
                o = 1 << int(((math.degrees(math.atan2(dx, dy)) + 22.5) % 360) // 45)
                m = max(1, int(L / 15))
                for k in range(m):
                    t = k / m
                    c = (math.floor((a[0] + (b[0] - a[0]) * t) / GL) - 36000) * 8192 + math.floor((a[1] + (b[1] - a[1]) * t) / GO) - 110000
                    cells[c] = cells.get(c, 0) | o
    out, last = bytearray(), 0
    for c in sorted(cells):
        d = c - last; last = c
        while d > 127:
            out.append(d & 127 | 128); d >>= 7
        out += bytes((d, cells[c]))
    j = {'d': datetime.date.today().isoformat(), 'km': round(km), 'n': len(cells), 'z': base64.b64encode(bytes(out)).decode()}
    json.dump(j, open(OUT, 'w', encoding='utf-8', newline='\n'), separators=(',', ':'))
    print('courses', n, 'km', j['km'], 'cells', j['n'], 'bytes', os.path.getsize(OUT))

if __name__ == '__main__':
    main()
