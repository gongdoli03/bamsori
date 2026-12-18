"""순간 소음(시간별 최대) vs 평균: 팀원 질문 '민원은 평균이 아니라 잘 때 튀는 소리 때문 아닌가' 검증.

입력: data/raw/sdot_api/*.csv (S-DoT Open API 2026.11.2~29, SN·MSRMT_HR·AVG_NIS·MAX_NIS)
주별 증가분 = 그 주 금·토 밤 − 같은 주 일~목 밤 (같은 센서·슬롯), 평균(AVG)과 최대(MAX) 각각.
센서·슬롯별로 4주 증가분의 중앙값을 비교한다.
"""
import csv, glob, os, datetime, statistics as st, collections

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
SLOT = {21: '21-23', 22: '21-23', 23: '23-01', 0: '23-01', 1: '01-03', 2: '01-03', 3: '03-05', 4: '03-05'}
LIM = {'21-23': 3, '23-01': 3, '01-03': 2, '03-05': 2}
PILOT = {'V02Q1940546': '신당5동', 'V02Q1940562': '을지로12길'}


def load():
    S = collections.defaultdict(lambda: collections.defaultdict(lambda: {'we': [], 'wd': []}))
    for f in sorted(glob.glob(os.path.join(ROOT, 'data/raw/sdot_api/*.csv'))):
        for r in csv.DictReader(open(f, encoding='utf-8')):
            try:
                t = r['MSRMT_HR']; d = datetime.date.fromisoformat(t[:10]); h = int(t[11:13])
                a = float(r['AVG_NIS']); m = float(r['MAX_NIS'])
            except (ValueError, KeyError):
                continue
            if h not in SLOT or not (20 <= a <= 120) or not (20 <= m <= 130):
                continue
            night = d - datetime.timedelta(days=1) if h < 5 else d
            wk = night - datetime.timedelta(days=(night.weekday() + 1) % 7)
            kind = 'we' if night.weekday() in (4, 5) else 'wd'
            S[r['SN']][(wk, SLOT[h])][kind].append((a, m))
    return S


def medians(S):
    out = {}
    for sn, wk in S.items():
        per = collections.defaultdict(lambda: {'a': [], 'm': []})
        for (w, slot), d in wk.items():
            if len(d['we']) >= 3 and len(d['wd']) >= 4:
                per[slot]['a'].append(st.mean(x for x, _ in d['we']) - st.mean(x for x, _ in d['wd']))
                per[slot]['m'].append(st.mean(y for _, y in d['we']) - st.mean(y for _, y in d['wd']))
        res = {s: (st.median(v['a']), st.median(v['m'])) for s, v in per.items() if len(v['a']) == 4}
        if len(res) == 4:
            out[sn] = res
    return out


def rank_corr(x, y):
    def rk(v):
        o = sorted(range(len(v)), key=lambda i: v[i]); r = [0] * len(v)
        for k, i in enumerate(o):
            r[i] = k
        return r
    rx, ry = rk(x), rk(y); n = len(x)
    return 1 - 6 * sum((a - b) ** 2 for a, b in zip(rx, ry)) / (n * (n * n - 1))


def main():
    M = medians(load())
    print(f'4주·4슬롯 모두 온전한 센서 {len(M)}개')
    for slot in LIM:
        a = [M[s][slot][0] for s in M]; m = [M[s][slot][1] for s in M]
        print(f'[{slot}] 증가분 중앙값 평균: 평균소음 {st.mean(a):+.2f}dB, 최대소음 {st.mean(m):+.2f}dB, 순위상관 {rank_corr(a, m):+.2f}')
    avg_flag = {s for s in M if any(M[s][k][0] > LIM[k] for k in LIM)}
    for th in (3, 5):
        peak_only = [s for s in M if s not in avg_flag and any(M[s][k][1] > th + LIM[k] - 2 for k in ('01-03', '03-05'))]
        print(f'평균 규칙 통과인데 01–05시 최대소음 증가분 중앙값 > +{th}dB: {len(peak_only)}곳 ({len(peak_only) / len(M):.1%})')
    both = [s for s in avg_flag if any(M[s][k][1] > LIM[k] for k in LIM)]
    print(f'평균 규칙에 걸린 {len(avg_flag)}곳 중 최대소음도 허용치 넘는 곳 {len(both)}곳')
    for sn, name in PILOT.items():
        if sn in M:
            print(f'{name} ({sn}): ' + ' | '.join(f'{k} 평균 {M[sn][k][0]:+.1f}·최대 {M[sn][k][1]:+.1f}' for k in LIM))


if __name__ == '__main__':
    main()
