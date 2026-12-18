"""레버 검증: 따뜻한 주말 밤에 증가분이 더 커지나? (옥외 활동이 소음의 원인이면 그래야 한다)

밤 기온 = 중구 S-DoT 센서 01–03시 평균 기온 (서울 안에서 밤 기온 차는 작음)
주말 밤 증가분 = 그 밤(금·토) 01–03시 값 − 같은 주 평일 밤 평균 (같은 센서), 센서별로 평균을 빼서 비교(고정효과)
그룹: 반복 상승 7곳(4주 중 3주) / 주점 10곳+ 밀집 / 나머지
"""
import csv, glob, os, datetime, statistics as st, collections, random

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
W0 = datetime.date(2026, 11, 2)


def week(d):
    i = (d - W0).days // 7
    return i if 0 <= i < 4 else None


def main():
    temp = collections.defaultdict(list)
    for r in csv.DictReader(open(os.path.join(ROOT, 'data/raw/sdot_api_temp/jung_temp.csv'), encoding='utf-8')):
        t = r['MSRMT_HR']
        if t[11:13] in ('01', '02') and r['AVG_TP']:
            try:
                temp[datetime.date.fromisoformat(t[:10])].append(float(r['AVG_TP']))
            except ValueError:
                pass
    T = {d: st.mean(v) for d, v in temp.items() if v}
    noise = collections.defaultdict(lambda: collections.defaultdict(list))   # sn -> morning date -> values
    for f in glob.glob(os.path.join(ROOT, 'data/raw/sdot_api/*.csv')):
        for r in csv.DictReader(open(f, encoding='utf-8')):
            t = r['MSRMT_HR']
            if t[11:13] in ('01', '02') and r['AVG_NIS']:
                try:
                    v = float(r['AVG_NIS']); d = datetime.date.fromisoformat(t[:10])
                except ValueError:
                    continue
                if 20 <= v <= 120:
                    noise[r['SN']][d].append(v)
    four = {r['serial']: int(r['weeks_over_2db']) for r in csv.DictReader(open(os.path.join(ROOT, 'data/processed/sensor_four_weeks.csv'), encoding='utf-8-sig'))}
    bars = {r['serial']: int(r['bars150']) for r in csv.DictReader(open(os.path.join(ROOT, 'data/processed/sensor_shops.csv'), encoding='utf-8-sig'))}
    pts = collections.defaultdict(list)   # group -> (sn, temp, excess)
    for sn, days in noise.items():
        wd = collections.defaultdict(list)
        for d, v in days.items():
            if (d - datetime.timedelta(days=1)).weekday() not in (4, 5) and week(d) is not None:
                wd[week(d)].extend(v)
        for d, v in days.items():
            nd = d - datetime.timedelta(days=1)
            if nd.weekday() in (4, 5) and week(d) is not None and len(wd[week(d)]) >= 4 and d in T:
                ex = st.mean(v) - st.mean(wd[week(d)])
                g = 'hot' if four.get(sn, 0) >= 3 else ('dense' if bars.get(sn, 0) >= 10 else 'other')
                pts[g].append((sn, T[d], ex))
    nights = sorted(d for d in T if (d - datetime.timedelta(days=1)).weekday() in (4, 5) and week(d) is not None)
    print('주말 밤 기온(01–03시, 중구 평균):', ', '.join(f'{(d - datetime.timedelta(days=1)).strftime("%m/%d")} {T[d]:.1f}℃' for d in nights))
    for g, nm in (('hot', '반복 상승 7곳'), ('dense', '주점 밀집(10곳+) 나머지'), ('other', '그 밖')):
        P = pts[g]
        by = collections.defaultdict(list)
        for sn, t, e in P:
            by[sn].append((t, e))
        X, Y = [], []
        for sn, L in by.items():
            if len(L) >= 5:
                mt = st.mean(t for t, _ in L); me = st.mean(e for _, e in L)
                X += [t - mt for t, _ in L]; Y += [e - me for _, e in L]
        if len(X) < 10:
            continue
        slope = sum(x * y for x, y in zip(X, Y)) / sum(x * x for x in X)
        rnd = random.Random(3); Yp = Y[:]; c = 0
        for _ in range(3000):
            rnd.shuffle(Yp)
            if abs(sum(x * y for x, y in zip(X, Yp)) / sum(x * x for x in X)) >= abs(slope):
                c += 1
        # 따뜻한 밤 4 vs 추운 밤 4
        med = st.median(T[d] for d in nights)
        warm = [e for sn, t, e in P if t > med]; cold = [e for sn, t, e in P if t <= med]
        print(f'{nm:18s} 센서 {len(by):4d} · 기온 1℃당 증가분 {slope:+.2f}dB (순열 p={(c + 1) / 3001:.3f}) · '
              f'따뜻한 밤 평균 {st.mean(warm):+.2f}dB vs 추운 밤 {st.mean(cold):+.2f}dB')


if __name__ == '__main__':
    main()
