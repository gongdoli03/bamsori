"""소음보정 규칙을 실제 4주 데이터에 적용 (S-DoT Open API, 2026.11.2~29).

규칙(22차): 4주 주별 증가분의 중앙값 > 허용치(+2dB) → 2주 이상 크게 넘으면 걸리고 한 주만 튄 건 무시.
(이전 규칙 '4주 중 3주'는 2주씩 번갈아 시끄러운 패턴을 못 잡아 교체, 비교용으로 함께 출력)

주 = 월~일 아침 기준. 01–03시 슬롯(01:07·02:07 측정값) — 05시 이전 값은 전날 밤.
주말 밤 = 금·토 밤(토·일 아침), 평일 밤 = 일~목 밤(월~금 아침).
주별 증가분 = 그 주 주말 밤 평균 − 같은 주 평일 밤 평균 (같은 센서). 허용치 +2dB.
"""
import csv, glob, os, sys, datetime, statistics as st, collections

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
WEEKS = [datetime.date(2026, 11, 2) + datetime.timedelta(days=7 * i) for i in range(4)]
LIM = 2.0


def main():
    vals = collections.defaultdict(lambda: collections.defaultdict(lambda: {'we': [], 'wd': []}))
    meta = {}
    for f in sorted(glob.glob(os.path.join(ROOT, 'data/raw/sdot_api/*.csv'))):
        for r in csv.DictReader(open(f, encoding='utf-8')):
            t = r['MSRMT_HR']; v = r['AVG_NIS']
            if not v:
                continue
            try:
                d = datetime.date.fromisoformat(t[:10]); h = int(t[11:13]); v = float(v)
            except ValueError:
                continue
            if h not in (1, 2) or not (20 <= v <= 120):
                continue
            wk = next((i for i, w0 in enumerate(WEEKS) if w0 <= d < w0 + datetime.timedelta(days=7)), None)
            if wk is None:
                continue
            night = d - datetime.timedelta(days=1)          # 전날 밤
            kind = 'we' if night.weekday() in (4, 5) else 'wd'
            vals[r['SN']][wk][kind].append(v); meta[r['SN']] = (r['CGG'], r['DONG'])
    diffs = {}
    for sn, wks in vals.items():
        row = []
        for i in range(4):
            w = wks.get(i)
            if w and len(w['we']) >= 3 and len(w['wd']) >= 4:
                row.append(st.mean(w['we']) - st.mean(w['wd']))
            else:
                row.append(None)
        diffs[sn] = row
    full = {sn: d for sn, d in diffs.items() if all(x is not None for x in d)}
    print(f'센서 {len(diffs)}개 중 4주 모두 유효 {len(full)}개')
    cnt = collections.Counter(sum(x > LIM for x in d) for d in full.values())
    print('허용치(+2dB) 넘은 주 수 분포:', dict(sorted(cnt.items())))
    one = sum(1 for d in full.values() if sum(x > LIM for x in d) >= 1)
    three = [sn for sn, d in full.items() if sum(x > LIM for x in d) >= 3]
    med = [sn for sn, d in full.items() if st.median(d) > LIM]
    print(f'중앙값 규칙: {len(med)}개 ({len(med) / len(full):.1%}), 이전 3/4주 {len(three)}개 모두 포함 {set(three) <= set(med)}')
    print(f'한 주라도 넘은 센서 {one}개 ({one / len(full):.1%}) → 4주 중 3주 이상 {len(three)}개 ({len(three) / len(full):.1%})')
    two_consec = sum(1 for d in full.values() if any(d[i] > LIM and d[i + 1] > LIM for i in range(3)))
    print(f'(참고) 어느 두 주 연속 넘은 센서 {two_consec}개')
    # 주점 밀집과 겹침
    bars = {}
    p = os.path.join(ROOT, 'data/processed/sensor_shops.csv')
    for r in csv.DictReader(open(p, encoding='utf-8-sig')):
        bars[r['serial']] = (int(r['bars150']), r['address'])
    known = [sn for sn in med if sn in bars]
    dense = [sn for sn in known if bars[sn][0] >= 10]
    nd = sum(1 for sn in full if sn in bars and bars[sn][0] >= 10)
    nt = sum(1 for sn in full if sn in bars)
    from math import comb
    a, c = len(dense), len(known) - len(dense); b, d = nd - a, nt - nd - c
    n, r1, c1 = a + b + c + d, a + b, a + c
    pf = sum(comb(r1, x) * comb(n - r1, c1 - x) / comb(n, c1) for x in range(a, min(r1, c1) + 1))
    print(f'Fisher 단측 p = {pf:.5f}')
    print(f'중앙값 규칙 센서 중 위치 확인 {len(known)}개, 그중 주점 10곳+ 밀집 {len(dense)}개 (밀집 센서 비중 {nd}/{nt})')
    print('\n중앙값 규칙 센서 목록 (주별 증가분 dB, * = 이전 3/4주 규칙에도 걸림):')
    for sn in sorted(med, key=lambda s: -st.mean(full[s])):
        print(f' {"*" if sn in three else " "}{sn} {meta[sn][0]:16s} {bars.get(sn, (None, meta[sn][1]))[1][:28]:28s} 주점{bars.get(sn, ("?",))[0]!s:>3} ',
              ' '.join(f'{x:+.1f}' for x in full[sn]))
    for sn in ('V02Q1940562',):
        print(f'\n을지로12길 18 ({sn}):', ' '.join(f'{x:+.1f}' if x is not None else 'NA' for x in diffs.get(sn, [])))
    with open(os.path.join(ROOT, 'data/processed/sensor_four_weeks.csv'), 'w', encoding='utf-8-sig', newline='') as fo:
        w = csv.writer(fo); w.writerow(['serial', 'gu', 'dong', 'w1', 'w2', 'w3', 'w4', 'weeks_over_2db', 'median'])
        for sn, d in diffs.items():
            w.writerow([sn, *meta[sn], *[('' if x is None else round(x, 2)) for x in d],
                        sum(1 for x in d if x is not None and x > LIM),
                        (round(st.median(d), 2) if all(x is not None for x in d) else '')])


if __name__ == '__main__':
    main()
