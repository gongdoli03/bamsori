"""지도 시뮬레이션 데이터 (시뮬레이션/map_data.js).
- 서울 전체: S-DoT 센서(4주 자료가 온전한 곳) 위치(EPSG:5174 m)·01–03시 4주 중앙값·반복 상승(중앙값 > +2dB)·조용한 63동 후보
- 배경: 영업 중 일반음식점 250m 격자 수(인허가 Open API)
- 시범 골목 2곳: 센서 반경 350m 안 음식점 위치(센서 기준 m)·주점 여부
- 구 이름 위치: 구별 센서 평균 위치
실행: python3 -I scripts/sim_map_data.py
"""
import csv, glob, json, os, sys, collections, statistics as st
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
sys.path.insert(0, os.path.dirname(__file__))
from shop_density_noise import wgs_to_5174, BARS  # noqa: E402
P = lambda *a: os.path.join(ROOT, *a)
rd = lambda p: list(csv.DictReader(open(P(p), encoding='utf-8-sig')))
GU = {'Jongno-gu':'종로구','Jung-gu':'중구','Yongsan-gu':'용산구','Seongdong-gu':'성동구','Gwangjin-gu':'광진구','Dongdaemun-gu':'동대문구','Jungnang-gu':'중랑구','Seongbuk-gu':'성북구','Gangbuk-gu':'강북구','Dobong-gu':'도봉구','Nowon-gu':'노원구','Eunpyeong-gu':'은평구','Seodaemun-gu':'서대문구','Mapo-gu':'마포구','Yangcheon-gu':'양천구','Gangseo-gu':'강서구','Guro-gu':'구로구','Geumcheon-gu':'금천구','Yeongdeungpo-gu':'영등포구','Dongjak-gu':'동작구','Gwanak-gu':'관악구','Seocho-gu':'서초구','Gangnam-gu':'강남구','Songpa-gu':'송파구','Gangdong-gu':'강동구'}
night = {r['serial']: r for r in rd('data/processed/sensor_night.csv')}
fw = {r['serial']: r for r in rd('data/processed/sensor_four_weeks.csv')}
shops_s = {r['serial']: r for r in rd('data/processed/sensor_shops.csv')}
pop = {r['serial']: r for r in rd('data/processed/sensor_noise_pop.csv')}
# 조용한 63동 후보 센서 (scripts/quiet_dong_sales.py와 같은 조건)
quiet = set()
for s, x in shops_s.items():
    if x['area'] != 'residential_area' or s not in pop or s not in fw: continue
    try: r = int(pop[s]['residents'] or 0)
    except ValueError: r = 0
    if r < 10000 or int(x['shops150']) < 20 or int(x['bars150']) < 3: continue
    w = [float(fw[s][k]) for k in ('w1', 'w2', 'w3', 'w4') if fw[s][k] != '']
    if len(w) == 4 and max(w) <= 1.0: quiet.add(s)
sens, gxy = [], collections.defaultdict(list)
for s, r in fw.items():
    w = [r[k] for k in ('w1', 'w2', 'w3', 'w4')]
    if '' in w or s not in night: continue
    try: lat, lng = float(night[s]['lat']), float(night[s]['lng'])
    except ValueError: continue
    x, y = wgs_to_5174(lat, lng); m = float(r['median'])
    sens.append([round(x), round(y), round(m, 1), 1 if m > 2 else 0, 1 if s in quiet else 0, s])
    gxy[GU.get(r['gu'], r['gu'])].append((x, y))
print('sensors', len(sens), 'hot', sum(a[3] for a in sens), 'quiet', sum(a[4] for a in sens))
shops = []
for f in sorted(glob.glob(P('data/raw/openapi/licenses_seoul/page_*.json'))):
    for s in json.load(open(f, encoding='utf-8')):
        try: shops.append((float(s['X']), float(s['Y']), s.get('UPTAENM', '') in BARS))
        except (KeyError, ValueError, TypeError): pass
G = 250; grid = collections.Counter((int(x // G), int(y // G)) for x, y, _ in shops)
pil = {}
for key, sn in (('euljiro', 'V02Q1940562'), ('sindang', 'V02Q1940546')):
    cx, cy = wgs_to_5174(float(night[sn]['lat']), float(night[sn]['lng']))
    near = [[round(x - cx), round(y - cy), int(b)] for x, y, b in shops if (x - cx) ** 2 + (y - cy) ** 2 <= 350 ** 2]
    near.sort(key=lambda a: a[0] ** 2 + a[1] ** 2)
    pil[key] = {'x': round(cx), 'y': round(cy), 'shops': near}
    print(key, 'shops350', len(near), 'within150', sum(1 for a in near if a[0] ** 2 + a[1] ** 2 <= 150 ** 2), 'bars150', sum(1 for a in near if a[2] and a[0] ** 2 + a[1] ** 2 <= 150 ** 2))
out = {'G': G, 'grid': [[gx, gy, c] for (gx, gy), c in grid.items()], 'sensors': [a[:5] for a in sens],
       'gu': {k: [round(st.mean(a for a, _ in v)), round(st.mean(b for _, b in v))] for k, v in gxy.items()}, 'pilot': pil}
js = 'window.MAPDATA=' + json.dumps(out, ensure_ascii=False, separators=(',', ':')) + ';\n'
open(P('시뮬레이션/map_data.js'), 'w', encoding='utf-8').write(js)
print('grid cells', len(grid), 'bytes', len(js))
