"""계절 비교: 야장 성수기(8월 말 2주) vs 비수기(11월 4주) 주말 증가분.

옥외 활동이 소음 원인의 한 축이면 여름 증가분이 더 커야 한다(특히 이른 슬롯 21–01시).
입력: data/raw/sdot_summer/*.csv (S-DoT 주간 파일 2026.8.17~30, cp949)
      data/raw/sdot_api/*.csv     (S-DoT Open API 2026.11.2~29)
주별 증가분 = 그 주 주말 밤(금·토) 평균 − 같은 주 평일 밤(일~목) 평균, 같은 센서, 슬롯별.
"""
import csv, glob, os, datetime, statistics as st, collections

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
SLOT = {21: '21-23', 22: '21-23', 23: '23-01', 0: '23-01', 1: '01-03', 2: '01-03', 3: '03-05', 4: '03-05'}


def add(store, sn, t, v, tp, temps):
    try:
        d = datetime.date.fromisoformat(t[:10]); h = int(t[11:13]); v = float(v)
    except ValueError:
        return
    if h not in SLOT or not (20 <= v <= 120):
        return
    night = d - datetime.timedelta(days=1) if h < 5 else d
    mon = night - datetime.timedelta(days=(night.weekday() + 1) % 7)   # 밤 기준 주: 일~토
    kind = 'we' if night.weekday() in (4, 5) else 'wd'
    store[sn][(mon, SLOT[h])][kind].append(v)
    if tp not in ('', None) and h in (1, 2):
        try:
            temps[night].append(float(tp))
        except ValueError:
            pass


def load():
    S = {'summer': collections.defaultdict(lambda: collections.defaultdict(lambda: {'we': [], 'wd': []})),
         'nov': collections.defaultdict(lambda: collections.defaultdict(lambda: {'we': [], 'wd': []}))}
    temps = {'summer': collections.defaultdict(list), 'nov': collections.defaultdict(list)}
    for f in glob.glob(os.path.join(ROOT, 'data/raw/sdot_summer/*.csv')):
        r = csv.reader(open(f, encoding='cp949', errors='replace')); h = next(r)
        ni, ti = h.index('소음 평균(dB)'), h.index('온도 평균(℃)')
        for row in r:
            if len(row) > ni:
                add(S['summer'], row[1], row[2], row[ni], row[ti], temps['summer'])
    for f in glob.glob(os.path.join(ROOT, 'data/raw/sdot_api/*.csv')):
        for row in csv.DictReader(open(f, encoding='utf-8')):
            if row['AVG_NIS']:
                add(S['nov'], row['SN'], row['MSRMT_HR'], row['AVG_NIS'], None, temps['nov'])
    return S, temps


def excess(store):
    """센서 → 슬롯 → 주별 증가분 평균"""
    out = collections.defaultdict(dict)
    for sn, wk in store.items():
        per = collections.defaultdict(list)
        for (mon, slot), d in wk.items():
            if len(d['we']) >= 3 and len(d['wd']) >= 4:
                per[slot].append(st.mean(d['we']) - st.mean(d['wd']))
        for slot, L in per.items():
            out[sn][slot] = st.mean(L)
    return out


def main():
    S, temps = load()
    E = {k: excess(v) for k, v in S.items()}
    ts = [st.mean(v) for d, v in temps['summer'].items() if d.weekday() in (4, 5)]
    print(f'여름 주말 밤 01–03시 평균 기온 {st.mean(ts):.1f}℃ (밤 {len(ts)}번)')
    four = {r['serial']: int(r['weeks_over_2db']) for r in csv.DictReader(open(os.path.join(ROOT, 'data/processed/sensor_four_weeks.csv'), encoding='utf-8-sig'))}
    shops = {r['serial']: r for r in csv.DictReader(open(os.path.join(ROOT, 'data/processed/sensor_shops.csv'), encoding='utf-8-sig'))}
    groups = {
        '반복 상승 7곳': [s for s in four if four[s] >= 3],
        '주점 10곳+ 밀집': [s for s in shops if int(shops[s]['bars150']) >= 10 and four.get(s, 0) < 3],
        '음식점 0곳': [s for s in shops if int(shops[s]['shops150']) == 0],
        '그 밖': [s for s in shops if int(shops[s]['bars150']) < 10 and int(shops[s]['shops150']) > 0 and four.get(s, 0) < 3],
    }
    for slot in ('21-23', '23-01', '01-03', '03-05'):
        print(f'\n[{slot}] 주말 증가분: 여름(8월 말) vs 11월 — 같은 센서끼리')
        for g, L in groups.items():
            pairs = [(E['summer'][s][slot], E['nov'][s][slot]) for s in L
                     if slot in E['summer'].get(s, {}) and slot in E['nov'].get(s, {})]
            if len(pairs) < 3:
                continue
            su = st.mean(a for a, _ in pairs); no = st.mean(b for _, b in pairs)
            over_s = sum(a > 2 for a, _ in pairs) / len(pairs); over_n = sum(b > 2 for _, b in pairs) / len(pairs)
            print(f'  {g:12s} n={len(pairs):4d}  여름 {su:+.2f}dB  11월 {no:+.2f}dB  차 {su - no:+.2f}  (+2dB 초과 {over_s:.0%} vs {over_n:.0%})')
    print('\n반복 상승 7곳 개별 (여름 vs 11월, 슬롯별):')
    for s in groups['반복 상승 7곳']:
        addr = shops.get(s, {}).get('address', s)[:26]
        cells = []
        for slot in ('21-23', '23-01', '01-03', '03-05'):
            a = E['summer'].get(s, {}).get(slot); b = E['nov'].get(s, {}).get(slot)
            cells.append(f'{slot} ' + (f'{a:+.1f}/{b:+.1f}' if a is not None and b is not None else 'NA'))
        print(f'  {addr:26s} ' + ' | '.join(cells))


if __name__ == '__main__':
    main()
