"""주장 1 검증: 가게가 몰린 센서일수록 주말 새벽 소음이 더 오르나?

입력
  data/processed/sensor_noise_pop.csv  센서별 01-03시 주말 증가분 + 행정동 생활인구 주말 증가율
  data/processed/sensor_night.csv      센서 위경도(WGS84)
  data/raw/openapi/licenses_seoul/     서울시 일반음식점 인허가 Open API (영업 중만), 좌표 EPSG:5174
출력
  data/processed/sensor_shops.csv      센서별 반경 R m 안 음식점·주점 수
  stdout                               구간별 평균, 상관, 인파 통제 후 비교

좌표 변환: WGS84 → Bessel(7-파라미터 역변환) → TM(중부원점 EPSG:5174) — 외부 라이브러리 없이 구현.
"""
import csv, glob, json, math, os, sys, statistics as st, collections

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
R_LIST = (100, 150, 250)
BARS = {"호프/통닭", "정종/대포집/소주방", "감성주점", "라이브카페"}

# --- 좌표 변환 -----------------------------------------------------------
WGS = (6378137.0, 1 / 298.257223563)
BES = (6377397.155, 1 / 299.1528128)
# EPSG:5174 towgs84 (position vector, Bessel → WGS84)
TX, TY, TZ, RX, RY, RZ, DS = -145.907, 505.034, 685.756, -1.162, 2.347, 1.592, 6.342
SEC = math.pi / 180 / 3600


def geo2ecef(lat, lon, ell):
    a, f = ell; e2 = f * (2 - f)
    la, lo = math.radians(lat), math.radians(lon)
    n = a / math.sqrt(1 - e2 * math.sin(la) ** 2)
    return n * math.cos(la) * math.cos(lo), n * math.cos(la) * math.sin(lo), n * (1 - e2) * math.sin(la)


def ecef2geo(x, y, z, ell):
    a, f = ell; e2 = f * (2 - f)
    lon = math.atan2(y, x); p = math.hypot(x, y)
    lat = math.atan2(z, p * (1 - e2))
    for _ in range(10):
        n = a / math.sqrt(1 - e2 * math.sin(lat) ** 2)
        lat = math.atan2(z + e2 * n * math.sin(lat), p)
    return math.degrees(lat), math.degrees(lon)


def wgs_to_bessel(lat, lon):
    x, y, z = geo2ecef(lat, lon, WGS)
    s = 1 + DS * 1e-6
    rx, ry, rz = RX * SEC, RY * SEC, RZ * SEC
    dx, dy, dz = (x - TX) / s, (y - TY) / s, (z - TZ) / s
    # 역회전 R^T (position vector: R = [[1,-rz,ry],[rz,1,-rx],[-ry,rx,1]])
    bx = dx + rz * dy - ry * dz
    by = -rz * dx + dy + rx * dz
    bz = ry * dx - rx * dy + dz
    return ecef2geo(bx, by, bz, BES)


def tm(lat, lon, lat0=38.0, lon0=127.0028902777778, fe=200000.0, fn=500000.0, ell=BES):
    a, f = ell; e2 = f * (2 - f); ep2 = e2 / (1 - e2)
    def m(phi):
        return a * ((1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256) * phi
                    - (3 * e2 / 8 + 3 * e2 ** 2 / 32 + 45 * e2 ** 3 / 1024) * math.sin(2 * phi)
                    + (15 * e2 ** 2 / 256 + 45 * e2 ** 3 / 1024) * math.sin(4 * phi)
                    - (35 * e2 ** 3 / 3072) * math.sin(6 * phi))
    phi, lam = math.radians(lat), math.radians(lon - lon0)
    n = a / math.sqrt(1 - e2 * math.sin(phi) ** 2)
    t = math.tan(phi) ** 2; c = ep2 * math.cos(phi) ** 2; A = lam * math.cos(phi)
    x = fe + n * (A + (1 - t + c) * A ** 3 / 6 + (5 - 18 * t + t * t + 72 * c - 58 * ep2) * A ** 5 / 120)
    y = fn + (m(phi) - m(math.radians(lat0)) + n * math.tan(phi) * (
        A * A / 2 + (5 - t + 9 * c + 4 * c * c) * A ** 4 / 24 + (61 - 58 * t + t * t + 600 * c - 330 * ep2) * A ** 6 / 720))
    return x, y


def wgs_to_5174(lat, lon):
    return tm(*wgs_to_bessel(lat, lon))


# --- 통계 도우미 ------------------------------------------------------------
def rank(v):
    order = sorted(range(len(v)), key=lambda i: v[i]); r = [0.0] * len(v); i = 0
    while i < len(v):
        j = i
        while j + 1 < len(v) and v[order[j + 1]] == v[order[i]]:
            j += 1
        for k in range(i, j + 1):
            r[order[k]] = (i + j) / 2
        i = j + 1
    return r


def pearson(x, y):
    mx, my = st.mean(x), st.mean(y)
    sxy = sum((a - mx) * (b - my) for a, b in zip(x, y))
    return sxy / math.sqrt(sum((a - mx) ** 2 for a in x) * sum((b - my) ** 2 for b in y))


def spearman(x, y):
    return pearson(rank(x), rank(y))


def partial(x, y, z):
    rxy, rxz, ryz = spearman(x, y), spearman(x, z), spearman(y, z)
    return (rxy - rxz * ryz) / math.sqrt((1 - rxz ** 2) * (1 - ryz ** 2))


def perm_p(x, y, n=2000, seed=7):
    import random
    rnd = random.Random(seed); rx = rank(x); ry = rank(y); obs = abs(pearson(rx, ry)); c = 0
    for _ in range(n):
        rnd.shuffle(ry)
        if abs(pearson(rx, ry)) >= obs:
            c += 1
    return (c + 1) / (n + 1)


def main():
    # 센서 위치
    loc = {}
    for r in csv.DictReader(open(os.path.join(ROOT, 'data/processed/sensor_night.csv'), encoding='utf-8-sig')):
        try:
            loc[r['serial']] = (float(r['lat']), float(r['lng']))
        except ValueError:
            pass
    sens = []
    for r in csv.DictReader(open(os.path.join(ROOT, 'data/processed/sensor_noise_pop.csv'), encoding='utf-8-sig')):
        if r['serial'] in loc and r['wkend_excess_0103'] not in ('', 'nan'):
            r['xy'] = wgs_to_5174(*loc[r['serial']]); sens.append(r)
    # 가게
    shops = []
    for f in sorted(glob.glob(os.path.join(ROOT, 'data/raw/openapi/licenses_seoul/page_*.json'))):
        for s in json.load(open(f, encoding='utf-8')):
            try:
                x, y = float(s['X']), float(s['Y'])
            except (KeyError, ValueError, TypeError):
                continue
            shops.append((x, y, s.get('UPTAENM', ''), s.get('RDNWHLADDR', '') or s.get('SITEWHLADDR', '')))
    print(f'센서 {len(sens)}개, 영업 중 일반음식점(좌표 있음) {len(shops):,}곳')
    # 격자 색인
    G = 250; grid = collections.defaultdict(list)
    for s in shops:
        grid[(int(s[0] // G), int(s[1] // G))].append(s)
    for r in sens:
        x, y = r['xy']; gx, gy = int(x // G), int(y // G)
        near = [s for i in (-1, 0, 1) for j in (-1, 0, 1) for s in grid[(gx + i, gy + j)]]
        for R in R_LIST:
            inr = [s for s in near if (s[0] - x) ** 2 + (s[1] - y) ** 2 <= R * R]
            r[f'shops{R}'] = len(inr); r[f'bars{R}'] = sum(1 for s in inr if s[2] in BARS)
        r['nearest'] = min((math.hypot(s[0] - x, s[1] - y), s[3]) for s in near) if near else (None, '')
    # 변환 검증: 을지로12길 18 센서 ↔ 가장 가까운 가게 주소
    for r in sens:
        if r['serial'] == 'V02Q1940562':
            print('검증 을지로12길 18 센서 → 가장 가까운 가게', round(r['nearest'][0]), 'm,', r['nearest'][1])
    with open(os.path.join(ROOT, 'data/processed/sensor_shops.csv'), 'w', encoding='utf-8-sig', newline='') as fo:
        cols = ['serial', 'area', 'gu', 'dong', 'address', 'wkend_excess_0103', 'pop_we_rise_0103', 'consistent_2db'] + \
               [f'{k}{R}' for R in R_LIST for k in ('shops', 'bars')]
        w = csv.DictWriter(fo, fieldnames=cols, extrasaction='ignore'); w.writeheader(); w.writerows(sens)

    ex = [float(r['wkend_excess_0103']) for r in sens]
    for R in R_LIST:
        sh = [r[f'shops{R}'] for r in sens]; ba = [r[f'bars{R}'] for r in sens]
        print(f'\n[반경 {R}m] 음식점 Spearman {spearman(sh, ex):+.2f} · 주점 Spearman {spearman(ba, ex):+.2f}')
    R = 150
    bins = [(0, 0, '0곳'), (1, 9, '1~9곳'), (10, 29, '10~29곳'), (30, 10 ** 9, '30곳+')]
    print(f'\n반경 {R}m 음식점 수 구간별 01-03시 주말 증가분')
    for lo, hi, nm in bins:
        g = [r for r in sens if lo <= r[f'shops{R}'] <= hi]
        if g:
            e = [float(r['wkend_excess_0103']) for r in g]
            print(f'  {nm:7s} n={len(g):4d} 평균 {st.mean(e):+.2f}dB 중앙 {st.median(e):+.2f} '
                  f'+2dB초과 {sum(v > 2 for v in e) / len(e):5.1%} 두주연속 {sum(r["consistent_2db"] == "True" for r in g) / len(g):5.1%}')
    bb = [(0, 0, '0곳'), (1, 2, '1~2곳'), (3, 9, '3~9곳'), (10, 10 ** 9, '10곳+')]
    print(f'반경 {R}m 주점(호프·소주방 등) 수 구간별')
    for lo, hi, nm in bb:
        g = [r for r in sens if lo <= r[f'bars{R}'] <= hi]
        if g:
            e = [float(r['wkend_excess_0103']) for r in g]
            print(f'  {nm:7s} n={len(g):4d} 평균 {st.mean(e):+.2f}dB +2dB초과 {sum(v > 2 for v in e) / len(e):5.1%} '
                  f'두주연속 {sum(r["consistent_2db"] == "True" for r in g) / len(g):5.1%}')
    # 인파 통제
    ok = [r for r in sens if r['pop_we_rise_0103'] not in ('', 'nan')]
    sh = [r[f'shops{R}'] for r in ok]; ba = [r[f'bars{R}'] for r in ok]
    e = [float(r['wkend_excess_0103']) for r in ok]; p = [float(r['pop_we_rise_0103']) for r in ok]
    print(f'\n인파 통제 (n={len(ok)}): 생활인구 주말증가율–소음 Spearman {spearman(p, e):+.2f}, '
          f'음식점–소음 {spearman(sh, e):+.2f} → 인파 통제 후 편상관 {partial(sh, e, p):+.2f}; '
          f'주점–소음 {spearman(ba, e):+.2f} → {partial(ba, e, p):+.2f}')
    print(f'  순열검정 p (음식점–소음) = {perm_p(sh, e):.4f}, (주점–소음) = {perm_p(ba, e):.4f}')
    # 같은 인파 수준 안에서 비교 (생활인구 증가율 3분위)
    q = sorted(p); t1, t2 = q[len(q) // 3], q[2 * len(q) // 3]
    print('  생활인구 증가율 3분위별: 주점 0곳 vs 3곳+ 평균 증가분')
    for nm, lo, hi in (('인파 증가 하', -9, t1), ('중', t1, t2), ('상', t2, 9)):
        g = [r for r in ok if lo <= float(r['pop_we_rise_0103']) < hi or (hi == 9 and float(r['pop_we_rise_0103']) >= lo)]
        a = [float(r['wkend_excess_0103']) for r in g if r[f'bars{R}'] == 0]
        b = [float(r['wkend_excess_0103']) for r in g if r[f'bars{R}'] >= 3]
        if a and b:
            print(f'    {nm}: 주점 0곳 {st.mean(a):+.2f}dB (n={len(a)}) vs 3곳+ {st.mean(b):+.2f}dB (n={len(b)})')
    # 센서 유형별
    print('  센서 유형별 음식점–소음 Spearman')
    for area in sorted(set(r['area'] for r in sens)):
        g = [r for r in sens if r['area'] == area]
        if len(g) > 30:
            print(f'    {area:20s} n={len(g):4d} {spearman([r[f"shops{R}"] for r in g], [float(r["wkend_excess_0103"]) for r in g]):+.2f}')


if __name__ == '__main__':
    main()
