# 확대형 후보 63동의 밤 수요 근거: 주말−평일 시간대별 생활인구(23시 이후), 시간대별 음식점 매출(00~06시). 실행: python3 -I scripts/night_demand.py "$PWD"
# 주의: 생활인구 절대값은 집에서 자는 상주인구를 포함하므로 "밤에 밖에 있는 사람"으로 쓰지 않는다. 주말−평일 차이만 쓴다.
import csv,os,sys,glob,datetime,statistics as st,collections as C
R=sys.argv[1]; P=lambda *a: os.path.join(R,*a)
def rd(p,enc='utf-8-sig'): return list(csv.DictReader(open(P(p),encoding=enc)))
shops={x['serial']:x for x in rd('data/processed/sensor_shops.csv')}
pop={x['serial']:x for x in rd('data/processed/sensor_noise_pop.csv')}
fw={x['serial']:x for x in rd('data/processed/sensor_four_weeks.csv')}
codes=set()
for s,x in shops.items():
    if x['area']!='residential_area' or s not in pop or s not in fw: continue
    p=pop[s]
    try: r=int(p['residents'] or 0)
    except: r=0
    if r<10000 or int(x['shops150'])<20 or int(x['bars150'])<3: continue
    w=[float(fw[s][k]) for k in ('w1','w2','w3','w4') if fw[s][k]!='']
    if len(w)==4 and max(w)<=1.0: codes.add(p['dong_code'])
print('dongs',len(codes))
# living pop hourly: night date, we/wd
H=C.defaultdict(list)  # (code,kind,hh)
for f in sorted(glob.glob(P('data/raw/living_pop/lp_*.csv'))):
    with open(f,encoding='cp949',newline='') as fh:
        r=csv.reader(fh); next(r)
        for row in r:
            ymd,hh,code=row[0],int(row[1]),row[2].strip()
            try: v=float(row[3])
            except: continue
            d=datetime.date(int(ymd[:4]),int(ymd[4:6]),int(ymd[6:]))
            night=d-datetime.timedelta(days=1) if hh<12 else d
            kind='we' if night.weekday() in (4,5) else 'wd'
            H[(code,kind,hh)].append(v)
allc={k[0] for k in H}
def tot(cs,kind,hh): return sum(st.mean(H[(c,kind,hh)]) for c in cs if H.get((c,kind,hh)))
res={}
rows=rd('data/raw/resident/resident_dong.csv','cp949'); latest=max(x['기준_년분기_코드'] for x in rows)
for x in rows:
    if x['기준_년분기_코드']==latest: res[x['행정동_코드']]=int(x['총_상주인구_수'])
for label,cs in (('seoul',allc),('q63',codes)):
    rs=sum(res.get(c,0) for c in cs)
    print(label,'residents',rs)
    for hh in (19,21,22,23,0,1,2,3,5,7):
        we,wd=tot(cs,'we',hh),tot(cs,'wd',hh)
        print(f' {hh:02d} we {we:,.0f} wd {wd:,.0f} diff {we-wd:,.0f} we/res {we/rs:.2f}')
# sales by hour band for q63 and seoul (food)
FOOD={f'CS1000{i:02d}' for i in range(1,11)}
f=lambda v: float(v) if v not in ('',None) else 0.0
bands=['00~06','06~11','11~14','14~17','17~21','21~24']
S=C.defaultdict(C.Counter)
for x in rd('data/raw/sales/sales_dong_20262.csv','cp949'):
    if x['서비스_업종_코드'] not in FOOD: continue
    for b in bands: S[x['행정동_코드']][b]+=f(x[f'시간대_{b}_매출_금액'])
for label,cs in (('seoul',set(S)),('q63',codes)):
    t=C.Counter()
    for c in cs: t.update(S[c])
    T=sum(t.values())
    print(label,{b:f'{t[b]/1e8:,.0f}억 {t[b]/T*100:.1f}%' for b in bands})
