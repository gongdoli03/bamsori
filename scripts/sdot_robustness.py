"""주말 심야 소음 상승이 두 주 모두에서 재현되는지 확인 (모든 지역 유형).

주차별로 (금·토 밤 01-03시 평균) - (같은 주 일~목 밤 01-03시 평균)을 계산하고,
두 주 모두 +2dB 이상인 센서만 '일관된 주말 심야 소음 상승'으로 본다.
"""
import csv, glob, os, sys, datetime, statistics, collections

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
sys.path.insert(0, os.path.dirname(__file__))
from read_xlsx import read_rows  # noqa: E402

vals = collections.defaultdict(list)  # (serial, week, kind) -> [dB]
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
            db = float(v)
            if db <= 0 or db > 130:
                continue
            t = datetime.datetime.strptime(row[iT], '%Y-%m-%d_%H:%M:%S')
            if t.hour not in (1, 2):
                continue
            night = (t - datetime.timedelta(days=1)).date()
            # 주차: 월요일 시작. 일요일 밤(일→월 새벽)은 그 주에 포함
            week = (night - datetime.timedelta(days=night.weekday())).isoformat()
            kind = 'we' if night.weekday() in (4, 5) else 'wd'
            vals[(row[iS], week, kind)].append(db)
            meta[row[iS]] = (row[iA], row[iG], row[iD])

loc = {row[1]: row[2] for row in read_rows(os.path.join(ROOT, 'data/raw/sdot/sdot_locations.xlsx'))[1:] if len(row) > 2}
weeks = sorted({k[1] for k in vals if k[2] == 'we'})  # 금·토 밤이 있는 주만 (11/8 일요일 밤만 있는 주 제외)
out = []
for s, (area, gu, dong) in meta.items():
    diffs = []
    for w in weeks:
        we, wd = vals.get((s, w, 'we'), []), vals.get((s, w, 'wd'), [])
        if len(we) >= 3 and len(wd) >= 4:
            diffs.append((statistics.mean(we) - statistics.mean(wd), statistics.mean(wd), statistics.mean(we)))
    if len(diffs) == len(weeks) and len(weeks) >= 2:
        out.append({'serial': s, 'area': area, 'gu': gu, 'dong': dong, 'address': loc.get(s, ''),
                    'diffs': [round(d[0], 1) for d in diffs], 'wd': round(statistics.mean(d[1] for d in diffs), 1),
                    'we': round(statistics.mean(d[2] for d in diffs), 1), 'min_diff': min(d[0] for d in diffs)})

print('주차:', weeks, '/ 두 주 모두 비교 가능한 센서:', len(out))
cons = [x for x in out if x['min_diff'] >= 2]
print('두 주 모두 주말 01-03시가 평일보다 +2dB 이상 높은 센서:', len(cons))
by_area = collections.Counter(x['area'] for x in cons)
print('  지역 유형별:', by_area.most_common())
for x in sorted(cons, key=lambda x: -x['min_diff']):
    print(f"  [{x['area']}] {x['gu']} {x['dong']} | {x['address']} | 평일 {x['wd']} → 주말 {x['we']} dB | 주별 차이 {x['diffs']}")

with open(os.path.join(ROOT, 'data/processed/sensor_weekend_consistency.csv'), 'w', encoding='utf-8-sig', newline='') as fh:
    w = csv.writer(fh)
    w.writerow(['serial', 'area', 'gu', 'dong', 'address', 'weekday_0103', 'weekend_0103', 'diff_week1', 'diff_week2', 'consistent_2db'])
    for x in sorted(out, key=lambda x: -x['min_diff']):
        w.writerow([x['serial'], x['area'], x['gu'], x['dong'], x['address'], x['wd'], x['we'], *x['diffs'][:2], x['min_diff'] >= 2])
