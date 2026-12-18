"""밤소리 예산 1차 데이터 분석.

입력
  data/raw/sdot/sdot_*.csv          S-DoT 환경정보 주간 CSV (CP949)
  data/raw/sdot/sdot_locations.xlsx S-DoT 설치 위치
  data/raw/resident/resident_dong.csv 상권분석서비스 상주인구-행정동 (CP949)
출력
  data/processed/sensor_night.csv   센서별 슬롯·주말/평일 평균 소음
  data/processed/dong_night.csv     행정동별 집계 + 상주인구
  stdout                            보고서용 요약 수치

가정
  - 측정시간의 '시'를 그대로 그 시간대 값으로 사용 (예: 01:07 → 01시)
  - 밤 날짜: 05시 이전 값은 전날 밤으로 묶음
  - 주말 밤 = 금·토 밤, 평일 밤 = 일~목 밤
  - 환경기준(밤 22~06시, dB(A)): 주거지역 45, 상업지역·도로변 55 (환경정책기본법 시행령 환경기준, 지자체 게시 표 기준)
  - S-DoT는 간이측정기 1시간 평균값이라 법정 측정값이 아닌 '참고 지표'
"""
import csv, glob, os, sys, unicodedata, difflib, re, datetime, statistics, collections

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
sys.path.insert(0, os.path.dirname(__file__))
from read_xlsx import read_rows  # noqa: E402

SLOTS = {21: '21-23', 22: '21-23', 23: '23-01', 0: '23-01', 1: '01-03', 2: '01-03', 3: '03-05', 4: '03-05'}
NIGHT_HOURS_STD = {22, 23, 0, 1, 2, 3, 4, 5}
STD = {'residential_area': 45, 'commercial_area': 55, 'traditional_markets': 55,
       'main_street': 55, 'roads_and_parks': 55}

GU = {'11110': 'Jongno', '11140': 'Jung', '11170': 'Yongsan', '11200': 'Seongdong', '11215': 'Gwangjin',
      '11230': 'Dongdaemun', '11260': 'Jungnang', '11290': 'Seongbuk', '11305': 'Gangbuk', '11320': 'Dobong',
      '11350': 'Nowon', '11380': 'Eunpyeong', '11410': 'Seodaemun', '11440': 'Mapo', '11470': 'Yangcheon',
      '11500': 'Gangseo', '11530': 'Guro', '11545': 'Geumcheon', '11560': 'Yeongdeungpo', '11590': 'Dongjak',
      '11620': 'Gwanak', '11650': 'Seocho', '11680': 'Gangnam', '11710': 'Songpa', '11740': 'Gangdong'}

# --- 로마자 표기 (국어의 로마자 표기법 기본 규칙, 음운 변화 미반영) ---
INI = ['g', 'kk', 'n', 'd', 'tt', 'r', 'm', 'b', 'pp', 's', 'ss', '', 'j', 'jj', 'ch', 'k', 't', 'p', 'h']
MED = ['a', 'ae', 'ya', 'yae', 'eo', 'e', 'yeo', 'ye', 'o', 'wa', 'wae', 'oe', 'yo', 'u', 'wo', 'we', 'wi', 'yu', 'eu', 'ui', 'i']
FIN = ['', 'k', 'k', 'k', 'n', 'n', 'n', 't', 'l', 'k', 'm', 'l', 'l', 'l', 'p', 'l', 'm', 'p', 'p', 't', 't', 'ng', 't', 't', 'k', 't', 'p', 'h']


def romanize(s):
    out = []
    for ch in s:
        code = ord(ch) - 0xAC00
        if 0 <= code < 11172:
            out.append(INI[code // 588] + MED[(code % 588) // 28] + FIN[code % 28])
        else:
            out.append(ch)
    return ''.join(out)


def norm_roman(s):
    s = s.lower().replace('(i)', '').replace('-dong', '').replace('dong', '')
    return re.sub(r'[^a-z]', '', s)


def digits(s):
    return ''.join(re.findall(r'\d', s))


def parse_time(t):
    return datetime.datetime.strptime(t, '%Y-%m-%d_%H:%M:%S')


def main():
    # 1) S-DoT 읽기
    acc = collections.defaultdict(list)          # (serial, slot, kind) -> [dB]
    std_hits = collections.defaultdict(lambda: [0, 0])  # (serial, kind) -> [초과, 전체] (22~05시)
    meta = {}
    for f in sorted(glob.glob(os.path.join(ROOT, 'data/raw/sdot/sdot_*.csv'))):
        with open(f, encoding='cp949', newline='') as fh:
            r = csv.reader(fh)
            h = next(r)
            iS, iT, iA, iG, iD, iN = (h.index(x) for x in ('시리얼', '측정시간', '지역', '자치구', '행정동', '소음 평균(dB)'))
            for row in r:
                v = row[iN].strip()
                if not v:
                    continue
                try:
                    db = float(v)
                except ValueError:
                    continue
                if db <= 0 or db > 130:
                    continue
                t = parse_time(row[iT])
                hr = t.hour
                if hr not in SLOTS and hr != 5:
                    continue
                night = (t - datetime.timedelta(days=1)).date() if hr < 6 else t.date()
                kind = 'wkend' if night.weekday() in (4, 5) else 'wkday'
                s = row[iS]
                meta[s] = (row[iA], row[iG], row[iD])
                if hr in SLOTS:
                    acc[(s, SLOTS[hr], kind)].append(db)
                if hr in NIGHT_HOURS_STD and row[iA] in STD:
                    c = std_hits[(s, kind)]
                    c[1] += 1
                    if db > STD[row[iA]]:
                        c[0] += 1

    # 2) 위치
    loc = {}
    for row in read_rows(os.path.join(ROOT, 'data/raw/sdot/sdot_locations.xlsx'))[1:]:
        if len(row) > 5 and row[1]:
            loc[row[1]] = (row[2], row[4], row[5])

    # 3) 센서별 표
    os.makedirs(os.path.join(ROOT, 'data/processed'), exist_ok=True)
    sensor_rows = []
    for s, (area, gu, dong) in meta.items():
        rec = {'serial': s, 'area': area, 'gu': gu, 'dong': dong,
               'address': loc.get(s, ('', '', ''))[0], 'lat': loc.get(s, ('', '', ''))[1], 'lng': loc.get(s, ('', '', ''))[2]}
        for slot in ('21-23', '23-01', '01-03', '03-05'):
            for kind in ('wkday', 'wkend'):
                vals = acc.get((s, slot, kind), [])
                rec[f'{slot}_{kind}'] = round(statistics.mean(vals), 1) if len(vals) >= 3 else ''
                rec[f'{slot}_{kind}_n'] = len(vals)
        for kind in ('wkday', 'wkend'):
            hit, tot = std_hits.get((s, kind), [0, 0])
            rec[f'exceed_{kind}'] = round(hit / tot, 3) if tot >= 6 else ''
        a, b = rec['01-03_wkend'], rec['01-03_wkday']
        rec['wkend_excess_0103'] = round(a - b, 1) if a != '' and b != '' else ''
        a, b = rec['23-01_wkend'], rec['23-01_wkday']
        rec['wkend_excess_2301'] = round(a - b, 1) if a != '' and b != '' else ''
        sensor_rows.append(rec)
    with open(os.path.join(ROOT, 'data/processed/sensor_night.csv'), 'w', encoding='utf-8-sig', newline='') as fh:
        w = csv.DictWriter(fh, fieldnames=list(sensor_rows[0].keys()))
        w.writeheader(); w.writerows(sensor_rows)

    # 4) 상주인구 (최신 분기) + 로마자 매칭
    res = {}
    with open(os.path.join(ROOT, 'data/raw/resident/resident_dong.csv'), encoding='cp949', newline='') as fh:
        r = csv.DictReader(fh)
        rows = list(r)
    latest = max(x['기준_년분기_코드'] for x in rows)
    for x in rows:
        if x['기준_년분기_코드'] == latest:
            res[x['행정동_코드']] = (x['행정동_코드_명'], int(x['총_상주인구_수']))
    by_gu = collections.defaultdict(list)
    for code, (name, pop) in res.items():
        by_gu[GU.get(code[:5], '?')].append((code, name, pop))

    def match(gu_rom, dong_rom):
        gu_key = gu_rom.replace('-gu', '')
        cands = by_gu.get(gu_key, [])
        d_dig = digits(dong_rom); d_norm = norm_roman(dong_rom)
        best, score = None, 0.0
        for code, name, pop in cands:
            kn = name.replace('제', '') if re.search(r'제\d', name) else name
            if digits(kn) != d_dig:
                continue
            sc = difflib.SequenceMatcher(None, norm_roman(romanize(re.sub(r'\d|동$', '', kn))), d_norm).ratio()
            if sc > score:
                best, score = (code, name, pop), sc
        return (best, score) if score >= 0.75 else (None, score)

    # 5) 행정동 집계 (주거지역 센서만)
    dong = collections.defaultdict(list)
    for rec in sensor_rows:
        if rec['area'] == 'residential_area' and rec['wkend_excess_0103'] != '':
            dong[(rec['gu'], rec['dong'])].append(rec)
    dong_rows = []; unmatched = 0
    for (gu, dn), recs in dong.items():
        m, sc = match(gu, dn)
        if m is None:
            unmatched += 1
        dong_rows.append({
            'gu': gu, 'dong_roman': dn, 'dong_ko': m[1] if m else '', 'dong_code': m[0] if m else '',
            'residents': m[2] if m else '', 'sensors': len(recs),
            'wkend_0103': round(statistics.mean(x['01-03_wkend'] for x in recs), 1),
            'wkday_0103': round(statistics.mean(x['01-03_wkday'] for x in recs), 1),
            'wkend_excess_0103': round(statistics.mean(x['wkend_excess_0103'] for x in recs), 1),
            'exceed_wkend': round(statistics.mean(x['exceed_wkend'] for x in recs if x['exceed_wkend'] != '') , 3)
            if any(x['exceed_wkend'] != '' for x in recs) else '',
        })
    dong_rows.sort(key=lambda x: -x['wkend_excess_0103'])
    with open(os.path.join(ROOT, 'data/processed/dong_night.csv'), 'w', encoding='utf-8-sig', newline='') as fh:
        w = csv.DictWriter(fh, fieldnames=list(dong_rows[0].keys()))
        w.writeheader(); w.writerows(dong_rows)

    # 6) 요약
    resid = [x for x in sensor_rows if x['area'] == 'residential_area']
    def pct(cond, pool):
        pool = [x for x in pool if cond(x) is not None]
        return sum(1 for x in pool if cond(x)) / len(pool) * 100 if pool else 0, len(pool)
    print('기준 분기(상주인구):', latest)
    print('센서 수(소음값 있음):', len(sensor_rows), '/ 주거지역:', len(resid))
    for slot in ('21-23', '23-01', '01-03', '03-05'):
        wk = [x[f'{slot}_wkday'] for x in resid if x[f'{slot}_wkday'] != '']
        we = [x[f'{slot}_wkend'] for x in resid if x[f'{slot}_wkend'] != '']
        print(f'주거 {slot}: 평일 평균 {statistics.mean(wk):.1f} dB (n={len(wk)}), 주말 평균 {statistics.mean(we):.1f} dB (n={len(we)})')
    p, n = pct(lambda x: None if x['01-03_wkend'] == '' else x['01-03_wkend'] > 45, resid)
    print(f'주거 센서 중 금·토 01-03시 평균이 45dB 초과: {p:.1f}% (n={n})')
    p, n = pct(lambda x: None if x['01-03_wkday'] == '' else x['01-03_wkday'] > 45, resid)
    print(f'주거 센서 중 평일 01-03시 평균이 45dB 초과: {p:.1f}% (n={n})')
    ex = [x['wkend_excess_0103'] for x in resid if x['wkend_excess_0103'] != '']
    print(f'주거 센서 주말-평일 01-03시 차이: 평균 {statistics.mean(ex):+.1f} dB, 중앙값 {statistics.median(ex):+.1f}, '
          f'+3dB 이상 {sum(1 for e in ex if e >= 3)}개, +5dB 이상 {sum(1 for e in ex if e >= 5)}개 (n={len(ex)})')
    print('행정동 매칭 실패:', unmatched, '/', len(dong_rows))
    print('\n주말 심야(01-03시) 소음이 평일보다 가장 많이 오르는 주거지역 행정동 TOP 15')
    for d in dong_rows[:15]:
        print(f"  {d['gu']:<14} {d['dong_roman']:<22} {d['dong_ko'] or '?':<8} 상주인구 {d['residents'] or '?':>6}  "
              f"센서 {d['sensors']}  평일 {d['wkday_0103']} → 주말 {d['wkend_0103']} dB ({d['wkend_excess_0103']:+})  "
              f"45dB 초과시간 비율(주말) {d['exceed_wkend']}")


if __name__ == '__main__':
    main()
