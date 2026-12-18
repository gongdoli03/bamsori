"""시뮬레이션용 데이터: 시범 센서 2개(을지로12길 18, 신당동 152-7)의 11월 4주 주별·슬롯별 증가분과 밤 시간별 평균.
입력 data/raw/sdot_api/*.csv (S-DoT Open API 2026.11.2~29). 주 정의는 scripts/peak_vs_avg.py와 같음.
출력 시뮬레이션/sim_data.json. 실행: python3 -I scripts/sim_data.py
"""
import csv, glob, os, json, datetime, statistics as st, collections as C
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
SLOT = {21: '21-23', 22: '21-23', 23: '23-01', 0: '23-01', 1: '01-03', 2: '01-03', 3: '03-05', 4: '03-05'}
PILOT = {'V02Q1940562': 'euljiro', 'V02Q1940546': 'sindang'}
S = C.defaultdict(lambda: C.defaultdict(lambda: {'we': [], 'wd': []}))
H = C.defaultdict(lambda: C.defaultdict(list))   # sn -> (night date, hour) -> avg
for f in sorted(glob.glob(os.path.join(ROOT, 'data/raw/sdot_api/*.csv'))):
    for r in csv.DictReader(open(f, encoding='utf-8')):
        if r.get('SN') not in PILOT: continue
        try:
            t = r['MSRMT_HR']; d = datetime.date.fromisoformat(t[:10]); h = int(t[11:13]); a = float(r['AVG_NIS'])
        except (ValueError, KeyError):
            continue
        if h not in SLOT or not (20 <= a <= 120): continue
        night = d - datetime.timedelta(days=1) if h < 5 else d
        wk = night - datetime.timedelta(days=(night.weekday() + 1) % 7)
        kind = 'we' if night.weekday() in (4, 5) else 'wd'
        S[r['SN']][(wk, SLOT[h])][kind].append(a)
        H[r['SN']][(night.isoformat(), h)].append(a)
out = {}
for sn, key in PILOT.items():
    weeks = sorted({w for w, _ in S[sn]})
    o = {'weeks': [w.isoformat() for w in weeks], 'inc': {}, 'wd': {}, 'we': {}}
    for slot in ('21-23', '23-01', '01-03', '03-05'):
        inc, wd, we = [], [], []
        for w in weeks:
            d = S[sn].get((w, slot))
            if d and len(d['we']) >= 3 and len(d['wd']) >= 4:
                inc.append(round(st.mean(d['we']) - st.mean(d['wd']), 2)); wd.append(round(st.mean(d['wd']), 1)); we.append(round(st.mean(d['we']), 1))
            else:
                inc.append(None); wd.append(None); we.append(None)
        o['inc'][slot] = inc; o['wd'][slot] = wd; o['we'][slot] = we
    # 시간별: 금·토 밤 평균, 일~목 밤 평균
    hrs = [21, 22, 23, 0, 1, 2, 3, 4]
    prof = {'we': [], 'wd': []}
    for h in hrs:
        for kind in ('we', 'wd'):
            v = [st.mean(x) for (n, hh), x in H[sn].items() if hh == h and ((datetime.date.fromisoformat(n).weekday() in (4, 5)) == (kind == 'we'))]
            prof[kind].append(round(st.mean(v), 1) if v else None)
    o['hours'] = hrs; o['profile'] = prof
    out[key] = o
json.dump(out, open(os.path.join(ROOT, '시뮬레이션/sim_data.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(json.dumps(out, ensure_ascii=False))
