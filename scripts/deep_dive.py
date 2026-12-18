"""기획안 보강용 심화 분석 (7차 토론 근거).

A. 밤 매출·점포 (상권분석 추정매출·점포-행정동, 2026년 2분기)
   - 외식업 10종의 밤(21~24시, 00~06시) 매출, 시범 후보 동의 가게당 주말 밤 1시간 매출 → SP 가격 근거
   - 서울 전체 외식업 밤 매출, '밤 상권 × 주거 혼재' 동 수 → 시장 규모
B. 행사일 소음 (문화행사 정보 × S-DoT 시간별)
   - 2026-11-09~22에 열린 축제·콘서트 반경 500m 센서의 행사일 21~23시 소음 vs 같은 센서의 다른 날
C. 시간대별 인파-소음 동조 (생활인구 × S-DoT 시간별, 핫스팟 3곳)
   - 같은 시각 평균을 뺀 '그날의 초과 인파'와 '그날의 초과 소음'이 같이 움직이는가

출처: 서울 열린데이터광장 (상권분석서비스: 서울신용보증재단 / 생활인구: 서울특별시·KT, 서울시 통신데이터 /
      S-DoT 환경정보 — 분석 결과는 서울시의 공식 입장이 아님 / 서울시 문화행사 정보)
"""
import csv, glob, io, os, math, datetime, statistics as st, collections as C

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
P = lambda *a: os.path.join(ROOT, *a)
FOOD = {f'CS1000{i:02d}' for i in range(1, 11)}  # 한식~커피-음료 (외식업 10종)
BAR = {'CS100009'}                                 # 호프-간이주점


def f(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


# ---------------------------------------------------------------- A. 매출·점포
sales = list(csv.DictReader(open(P('data/raw/sales/sales_dong_20262.csv'), encoding='cp949')))
stores = list(csv.DictReader(open(P('data/raw/stores/stores_dong_20262.csv'), encoding='cp949')))
rr =list(csv.DictReader(open(P('data/raw/resident/resident_dong.csv'), encoding='cp949')))
lq = max(x['기준_년분기_코드'] for x in rr)
res = {x['행정동_코드']: int(x['총_상주인구_수']) for x in rr if x['기준_년분기_코드'] == lq}

D = C.defaultdict(lambda: C.Counter())
names = {}
for x in sales:
    if x['서비스_업종_코드'] not in FOOD:
        continue
    c = x['행정동_코드']; names[c] = x['행정동_코드_명']
    d = D[c]
    d['total'] += f(x['당월_매출_금액']) or 0
    d['n2124'] += f(x['시간대_21~24_매출_금액']) or 0
    d['n0006'] += f(x['시간대_00~06_매출_금액']) or 0
    d['fri'] += f(x['금요일_매출_금액']) or 0
    d['sat'] += f(x['토요일_매출_금액']) or 0
    d['week'] += sum(f(x[k]) or 0 for k in ('월요일_매출_금액', '화요일_매출_금액', '수요일_매출_금액', '목요일_매출_금액',
                                           '금요일_매출_금액', '토요일_매출_금액', '일요일_매출_금액'))
    if x['서비스_업종_코드'] in BAR:
        d['bar_night'] += (f(x['시간대_21~24_매출_금액']) or 0) + (f(x['시간대_00~06_매출_금액']) or 0)
for x in stores:
    if x['서비스_업종_코드'] in FOOD:
        D[x['행정동_코드']]['stores'] += int(x['전체_점포_수'] or 0)
        names.setdefault(x['행정동_코드'], x['행정동_코드_명'])

# '당월_매출_금액'은 분기 데이터에서 월 평균 매출로 제공되는지 분기 합계인지 표기가 없음 → 비율 위주로 쓰고,
# 금액은 '월 기준'과 '분기 기준' 두 해석을 모두 표기
print('=== A. 외식업 밤 매출 (2026년 2분기, 행정동) ===')
tot = sum(d['total'] for d in D.values()); night = sum(d['n2124'] + d['n0006'] for d in D.values())
print(f'서울 외식업 매출 합계(데이터 기준) {tot/1e8:,.0f}억 원, 그중 21~06시 {night/1e8:,.0f}억 원 ({night/tot:.1%})')
print(f'서울 외식업 점포 수 {sum(d["stores"] for d in D.values()):,}')

HOT = {'11140605': '을지로동', '11440660': '서교동', '11680545': '압구정동', '11110615': '종로1·2·3·4가동',
       '11170650': '이태원1동', '11170685': '한남동'}
rows = []
for c, d in D.items():
    if not d['total']:
        continue
    ns = (d['n2124'] + d['n0006']) / d['total']
    frisat = (d['fri'] + d['sat']) / d['week'] if d['week'] else 0
    rows.append((c, names.get(c, ''), d, ns, frisat))
ns_all = sorted(r[3] for r in rows)
print(f'동별 외식업 밤(21~06시) 매출 비중 중앙값 {st.median(ns_all):.1%}, 상위 10% 경계 {ns_all[int(.9*len(ns_all))]:.1%}')
print('\n시범 후보 동 (외식업):')
print('  동 | 점포 | 밤 매출 비중 | 금·토 매출 비중 | 21~24시 매출 | 00~06시 매출 | 주점 밤 매출 | 상주인구')
for c, nm in HOT.items():
    d = D[c]
    if not d['total']:
        print('  ', nm, '매출 데이터 없음'); continue
    print(f"  {nm} | {d['stores']} | {(d['n2124']+d['n0006'])/d['total']:.1%} | {(d['fri']+d['sat'])/d['week']:.1%} | "
          f"{d['n2124']/1e8:.2f}억 | {d['n0006']/1e8:.2f}억 | {d['bar_night']/1e8:.2f}억 | {res.get(c,'')}")

# 가게당 주말 밤 1시간 매출: 21~24시 매출 × 금·토 비중 ÷ (금·토 밤 수) ÷ 3시간 ÷ 점포
# 분기 = 13주 → 금·토 밤 26일. '당월'이 월 평균이면 한 달 = 약 8.7일
print('\n가게당 금·토 21~24시 1시간 매출 (두 해석):')
for c, nm in HOT.items():
    d = D[c]
    if not d['stores'] or not d['week']:
        continue
    fs = (d['fri'] + d['sat']) / d['week']
    per_q = d['n2124'] * fs / 26 / 3 / d['stores']
    per_m = d['n2124'] * fs / (26 / 3) / 3 / d['stores']
    print(f'  {nm}: 분기 합계로 볼 때 {per_q:,.0f}원 / 월 기준으로 볼 때 {per_m:,.0f}원')

# 밤 상권 × 주거 혼재 동: 외식업 밤 매출 비중 상위 25% & 상주인구 1만 이상
q75 = ns_all[int(.75 * len(ns_all))]
mixed = [r for r in rows if r[3] >= q75 and res.get(r[0], 0) >= 10000]
print(f'\n밤 상권(밤 매출 비중 상위 25%, ≥{q75:.1%}) × 주거(상주 1만 명 이상) 동: {len(mixed)}개 / 전체 {len(rows)}개, '
      f'외식업 점포 {sum(r[2]["stores"] for r in mixed):,}곳, 자치구 {len({r[0][:5] for r in mixed})}곳')
print('  예:', ', '.join(r[1] for r in sorted(mixed, key=lambda r: -r[3])[:15]))
with open(P('data/processed/dong_night_sales.csv'), 'w', encoding='utf-8-sig', newline='') as fh:
    w = csv.writer(fh)
    w.writerow(['dong_code', 'dong', 'food_stores', 'night_share_21_06', 'frisat_share', 'residents', 'mixed_candidate'])
    mset = {r[0] for r in mixed}
    for c, nm, d, ns, fs in sorted(rows, key=lambda r: -r[3]):
        w.writerow([c, nm, d['stores'], round(ns, 4), round(fs, 4), res.get(c, ''), c in mset])

# ---------------------------------------------------------------- 공통: S-DoT 시간별
loc = {x['serial']: x for x in csv.DictReader(open(P('data/processed/sensor_night.csv'), encoding='utf-8-sig'))}
hourly = {}  # (serial, datetime(hour)) -> dB
for fpath in sorted(glob.glob(P('data/raw/sdot/sdot_*.csv'))):
    with open(fpath, encoding='cp949', newline='') as fh:
        r = csv.reader(fh); h = next(r)
        iS, iT, iN = h.index('시리얼'), h.index('측정시간'), h.index('소음 평균(dB)')
        for row in r:
            v = f(row[iN])
            if v is None or v <= 0 or v > 130 or row[iS] not in loc:
                continue
            t = datetime.datetime.strptime(row[iT], '%Y-%m-%d_%H:%M:%S').replace(minute=0, second=0)
            hourly[(row[iS], t)] = v


def night_of(t):
    return (t - datetime.timedelta(days=1)).date() if t.hour < 6 else t.date()


# ---------------------------------------------------------------- B. 행사일 소음
ev = list(csv.DictReader(io.open(P('data/raw/events/events.csv'), encoding='cp949', errors='replace', newline='')))
W0, W1 = datetime.date(2026, 11, 9), datetime.date(2026, 11, 22)
KIND = ('축제', '콘서트')
events = []
for e in ev:
    if not e['분류'].startswith(KIND):
        continue
    try:
        s = datetime.date.fromisoformat(e['시작일'][:10]); t = datetime.date.fromisoformat(e['종료일'][:10])
        lat, lng = float(e['위도(Y좌표)']), float(e['경도(X좌표)'])
    except ValueError:
        continue
    if t < W0 or s > W1 or (t - s).days > 2:   # 3일 이하 단기 행사만
        continue
    events.append((e['분류'], e['공연/행사명'], s, t, lat, lng))


def dist(a, b, c, d):
    a, b, c, d = map(math.radians, (a, b, c, d))
    return 6371000 * 2 * math.asin(math.sqrt(math.sin((c - a) / 2) ** 2 + math.cos(a) * math.cos(c) * math.sin((d - b) / 2) ** 2))


slot = C.defaultdict(list)  # (serial, night) -> 21~22시 값
for (s, t), v in hourly.items():
    if t.hour in (21, 22):
        slot[(s, t.date())].append(v)
diffs = []
for kind, name, s, t, lat, lng in events:
    for ser, x in loc.items():
        if f(x['lat']) is None or dist(lat, lng, f(x['lat']), f(x['lng'])) > 500:
            continue
        d = s
        while d <= t:
            if W0 <= d <= W1 and slot.get((ser, d)):
                kind_d = d.weekday() in (4, 5)
                base = [st.mean(v) for (ss, dd), v in slot.items() if ss == ser and dd != d and (dd.weekday() in (4, 5)) == kind_d
                        and not any(es <= dd <= et for _, _, es, et, _, _ in events)]
                if len(base) >= 3:
                    diffs.append((st.mean(slot[(ser, d)]) - st.mean(base), kind, name, x['address'], d))
            d += datetime.timedelta(days=1)
print('\n=== B. 행사일 소음 (축제·콘서트 3일 이하, 반경 500m 센서, 21~23시) ===')
print(f'행사 {len(events)}건, 센서×행사일 비교 {len(diffs)}건')
if diffs:
    v = [x[0] for x in diffs]
    print(f'행사일 − 같은 센서 평소(같은 요일 유형) 차이: 평균 {st.mean(v):+.2f}dB, 중앙값 {st.median(v):+.2f}dB, '
          f'+3dB 이상 {sum(a >= 3 for a in v)}건 ({sum(a >= 3 for a in v)/len(v):.0%})')
    for x in sorted(diffs, key=lambda x: -x[0])[:6]:
        print(f'   {x[0]:+.1f}dB {x[4]} {x[1][:24]} ({x[2]}) @ {x[3]}')

# ---------------------------------------------------------------- C. 인파-소음 동조
lp = C.defaultdict(dict)  # code -> datetime -> 인구
for fpath in sorted(glob.glob(P('data/raw/living_pop/lp_*.csv'))):
    with open(fpath, encoding='cp949', newline='') as fh:
        r = csv.reader(fh); next(r)
        for row in r:
            if row[2].strip() in ('11140605', '11440660', '11680545'):
                t = datetime.datetime.strptime(row[0], '%Y%m%d') + datetime.timedelta(hours=int(row[1]))
                lp[row[2].strip()][t] = float(row[3])


def pearson(x, y):
    mx, my = st.mean(x), st.mean(y)
    sx = math.sqrt(sum((a - mx) ** 2 for a in x)); sy = math.sqrt(sum((b - my) ** 2 for b in y))
    return sum((a - mx) * (b - my) for a, b in zip(x, y)) / (sx * sy)


print('\n=== C. 시간대별 인파-소음 동조 (21~04시, 같은 시각 평균을 뺀 값끼리) ===')
for ser_addr, code in (('서울특별시 중구 을지로12길 18', '11140605'), ('서울특별시 마포구 서교동 348-42', '11440660'),
                       ('서울특별시 강남구 신사동 664-15', '11680545')):
    ser = [s for s, x in loc.items() if x['address'] == ser_addr][0]
    pairs = [(t, hourly[(ser, t)], lp[code][t]) for (s, t) in hourly if s == ser and t in lp[code] and (t.hour >= 21 or t.hour <= 4)]
    byh = C.defaultdict(list)
    for t, n, p in pairs:
        byh[t.hour].append((n, p))
    mn = {h: (st.mean(a for a, _ in v), st.mean(b for _, b in v)) for h, v in byh.items()}
    dn = [n - mn[t.hour][0] for t, n, p in pairs]; dp = [(p - mn[t.hour][1]) / mn[t.hour][1] for t, n, p in pairs]
    raw = pearson([n for _, n, _ in pairs], [p for _, _, p in pairs])
    print(f'  {ser_addr}: n={len(pairs)}  원값 상관 {raw:+.2f} | 시각 효과 제거 후 상관 {pearson(dn, dp):+.2f}')
    # 인파 10% 증가 시 소음 증가 (단순 기울기)
    mx, my = st.mean(dp), st.mean(dn)
    slope = sum((a - mx) * (b - my) for a, b in zip(dp, dn)) / sum((a - mx) ** 2 for a in dp)
    print(f'     같은 시각 평소보다 인파가 10% 많을 때 소음 {slope*0.1:+.2f}dB')
