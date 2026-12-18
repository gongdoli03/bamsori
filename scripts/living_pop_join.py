"""생활인구(내국인, 행정동, 250m 기반)와 S-DoT 야간 소음 결합.

입력
  data/raw/living_pop/lp_YYYYMMDD.csv       행정동별 시간대 생활인구 (CP949)
  data/raw/resident/resident_dong.csv       상주인구 (행정동, 최신 분기)
  data/processed/sensor_night.csv           sdot_night_analysis.py 결과
  data/processed/sensor_weekend_consistency.csv  sdot_robustness.py 결과
출력
  data/processed/dong_living_night.csv      행정동별 야간 생활인구 지표
  data/processed/sensor_noise_pop.csv       센서별 소음 + 소속 행정동 생활인구
  stdout                                    보고서용 요약

정의
  밤 날짜: 06시 이전은 전날 밤. 주말 밤 = 금·토 밤, 평일 밤 = 일~목 밤
  심야 = 01~02시(소음 분석의 01-03 슬롯과 동일)
  주말 심야 인구 증가율 = 주말 심야 평균 / 평일 심야 평균 - 1
  심야 방문 배수 = 주말 심야 생활인구 / 상주인구
출처 표시: 서울특별시·KT, 서울시 통신데이터 (원본 재배포 금지, 분석 결과만 사용)
"""
import csv, glob, os, sys, re, datetime, statistics, collections, math

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
sys.path.insert(0, os.path.dirname(__file__))
from sdot_night_analysis import GU, romanize, norm_roman, digits  # noqa: E402
import difflib  # noqa: E402

# 1) 생활인구
pop = collections.defaultdict(list)       # (code, kind, hour) -> [인구]
hourly = collections.defaultdict(list)    # (code, kind, hour) for profile (모든 시간)
for f in sorted(glob.glob(os.path.join(ROOT, 'data/raw/living_pop/lp_*.csv'))):
    with open(f, encoding='cp949', newline='') as fh:
        r = csv.reader(fh)
        next(r)
        for row in r:
            ymd, hh, code, total = row[0], int(row[1]), row[2].strip(), row[3]
            try:
                v = float(total)
            except ValueError:
                continue
            d = datetime.date(int(ymd[:4]), int(ymd[4:6]), int(ymd[6:]))
            night = d - datetime.timedelta(days=1) if hh < 6 else d
            if not (datetime.date(2026, 11, 9) <= night <= datetime.date(2026, 11, 22)) and hh < 6:
                continue
            if not (datetime.date(2026, 11, 8) <= night <= datetime.date(2026, 11, 22)):
                continue
            kind = 'we' if night.weekday() in (4, 5) else 'wd'
            hourly[(code, kind, hh)].append(v)

# 2) 상주인구
res = {}
rows = list(csv.DictReader(open(os.path.join(ROOT, 'data/raw/resident/resident_dong.csv'), encoding='cp949')))
latest = max(x['기준_년분기_코드'] for x in rows)
for x in rows:
    if x['기준_년분기_코드'] == latest:
        res[x['행정동_코드']] = (x['행정동_코드_명'], int(x['총_상주인구_수']))


def m(code, kind, hours):
    vals = [statistics.mean(hourly[(code, kind, h)]) for h in hours if hourly.get((code, kind, h))]
    return statistics.mean(vals) if vals else None


codes = sorted({k[0] for k in hourly})
dong_rows = {}
for c in codes:
    wd, we = m(c, 'wd', (1, 2)), m(c, 'we', (1, 2))
    wd23, we23 = m(c, 'wd', (23, 0)), m(c, 'we', (23, 0))
    name, rp = res.get(c, ('', None))
    dong_rows[c] = {
        'code': c, 'name': name, 'residents': rp or '',
        'wd_0103': round(wd), 'we_0103': round(we), 'we_rise_0103': round(we / wd - 1, 3),
        'wd_2301': round(wd23), 'we_2301': round(we23), 'we_rise_2301': round(we23 / wd23 - 1, 3),
        'visit_ratio_we_0103': round(we / rp, 2) if rp else '',
    }
with open(os.path.join(ROOT, 'data/processed/dong_living_night.csv'), 'w', encoding='utf-8-sig', newline='') as fh:
    w = csv.DictWriter(fh, fieldnames=list(next(iter(dong_rows.values())).keys()))
    w.writeheader(); w.writerows(dong_rows.values())

# 3) 센서 → 행정동 코드 매칭 (로마자)
by_gu = collections.defaultdict(list)
for code, (name, _) in res.items():
    by_gu[GU.get(code[:5], '?')].append((code, name))


def match(gu_rom, dong_rom):
    cands = by_gu.get(gu_rom.replace('-gu', ''), [])
    d_dig, d_norm = digits(dong_rom), norm_roman(dong_rom)
    best, score = None, 0.0
    for code, name in cands:
        kn = re.sub(r'제(\d)', r'\1', name)
        if digits(kn) != d_dig:
            continue
        sc = difflib.SequenceMatcher(None, norm_roman(romanize(re.sub(r'[\d·.?]|동$', '', kn))), d_norm).ratio()
        if sc > score:
            best, score = code, sc
    return best if score >= 0.6 else None


sensors = list(csv.DictReader(open(os.path.join(ROOT, 'data/processed/sensor_night.csv'), encoding='utf-8-sig')))
cons = {r['serial']: r for r in csv.DictReader(open(os.path.join(ROOT, 'data/processed/sensor_weekend_consistency.csv'), encoding='utf-8-sig'))}
out = []; unmatched = 0
for s in sensors:
    code = match(s['gu'], s['dong'])
    if not code or code not in dong_rows:
        unmatched += 1
        continue
    d = dong_rows[code]
    out.append({**{k: s[k] for k in ('serial', 'area', 'gu', 'dong', 'address', '01-03_wkday', '01-03_wkend', 'wkend_excess_0103')},
                'dong_code': code, 'dong_name': d['name'], 'residents': d['residents'],
                'pop_wd_0103': d['wd_0103'], 'pop_we_0103': d['we_0103'], 'pop_we_rise_0103': d['we_rise_0103'],
                'visit_ratio_we_0103': d['visit_ratio_we_0103'],
                'consistent_2db': cons.get(s['serial'], {}).get('consistent_2db', '')})
with open(os.path.join(ROOT, 'data/processed/sensor_noise_pop.csv'), 'w', encoding='utf-8-sig', newline='') as fh:
    w = csv.DictWriter(fh, fieldnames=list(out[0].keys()))
    w.writeheader(); w.writerows(out)


# 4) 상관
def pearson(x, y):
    mx, my = statistics.mean(x), statistics.mean(y)
    sx = math.sqrt(sum((a - mx) ** 2 for a in x)); sy = math.sqrt(sum((b - my) ** 2 for b in y))
    return sum((a - mx) * (b - my) for a, b in zip(x, y)) / (sx * sy)


def ranks(v):
    order = sorted(range(len(v)), key=lambda i: v[i]); r = [0.0] * len(v); i = 0
    while i < len(v):
        j = i
        while j + 1 < len(v) and v[order[j + 1]] == v[order[i]]:
            j += 1
        for k in range(i, j + 1):
            r[order[k]] = (i + j) / 2
        i = j + 1
    return r


def spearman(x, y):
    return pearson(ranks(x), ranks(y))


print('생활인구 행정동 수:', len(dong_rows), '/ 센서 매칭:', len(out), '(실패', unmatched, ')')
ok = [o for o in out if o['wkend_excess_0103'] not in ('', None)]
for label, pool in (('전체 센서', ok), ('주거 센서', [o for o in ok if o['area'] == 'residential_area'])):
    x = [float(o['wkend_excess_0103']) for o in pool]; y = [float(o['pop_we_rise_0103']) for o in pool]
    print(f'{label} n={len(pool)}: 주말 심야 소음 상승(dB) vs 주말 심야 생활인구 증가율  '
          f'Pearson {pearson(x, y):+.2f}, Spearman {spearman(x, y):+.2f}')
    z = [float(o['visit_ratio_we_0103']) for o in pool if o['visit_ratio_we_0103'] != '']
    x2 = [float(o['01-03_wkend']) for o in pool if o['visit_ratio_we_0103'] != '' and o['01-03_wkend'] != '']
    z2 = [float(o['visit_ratio_we_0103']) for o in pool if o['visit_ratio_we_0103'] != '' and o['01-03_wkend'] != '']
    print(f'   주말 심야 소음(dB) vs 심야 방문 배수  Spearman {spearman(x2, z2):+.2f} (n={len(x2)})')

# 일관 상승 13곳 vs 나머지
c_yes = [float(o['pop_we_rise_0103']) for o in out if o['consistent_2db'] == 'True']
c_no = [float(o['pop_we_rise_0103']) for o in out if o['consistent_2db'] == 'False']
print(f'\n소음 일관 상승 센서의 동 주말 심야 인구 증가율: 중앙값 {statistics.median(c_yes):+.1%} (n={len(c_yes)}) '
      f'vs 나머지 {statistics.median(c_no):+.1%} (n={len(c_no)})')

print('\n소음 일관 상승 13곳 + 소속 동 생활인구 (01~02시 평균)')
for o in sorted([o for o in out if o['consistent_2db'] == 'True'], key=lambda o: -float(o['wkend_excess_0103'] or 0)):
    print(f"  {o['dong_name']:<10} {o['address']:<28} 소음 {o['01-03_wkday']}→{o['01-03_wkend']}dB | "
          f"생활인구 평일 {o['pop_wd_0103']:,} → 주말 {o['pop_we_0103']:,} ({o['pop_we_rise_0103']:+.0%}) | "
          f"상주 {o['residents']} | 방문배수 {o['visit_ratio_we_0103']}")

print('\n서울 전체: 주말 심야(01~02시) 생활인구 증가율 상위 10개 동')
for d in sorted(dong_rows.values(), key=lambda d: -d['we_rise_0103'])[:10]:
    print(f"  {d['name']:<12} 평일 {d['wd_0103']:,} → 주말 {d['we_0103']:,} ({d['we_rise_0103']:+.0%}) 상주 {d['residents']} 방문배수 {d['visit_ratio_we_0103']}")

# 5) 을지로동 시간대 프로파일
code = '11140605'
print('\n을지로동 시간대별 생활인구 (평일 밤 평균 / 주말 밤 평균)')
for hh in (18, 19, 20, 21, 22, 23, 0, 1, 2, 3, 4, 5):
    a, b = hourly.get((code, 'wd', hh)), hourly.get((code, 'we', hh))
    print(f'  {hh:02d}시  {statistics.mean(a):>8,.0f}  {statistics.mean(b):>8,.0f}  ({statistics.mean(b) / statistics.mean(a) - 1:+.0%})')
