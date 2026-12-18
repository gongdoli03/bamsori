import csv,os,sys,statistics as st,collections as C
R=sys.argv[1]; P=lambda *a: os.path.join(R,*a)
def rd(p,enc='utf-8-sig'): return list(csv.DictReader(open(P(p),encoding=enc)))
shops={x['serial']:x for x in rd('data/processed/sensor_shops.csv')}
pop={x['serial']:x for x in rd('data/processed/sensor_noise_pop.csv')}
fw={x['serial']:x for x in rd('data/processed/sensor_four_weeks.csv')}
sel=[]
for s,x in shops.items():
    if x['area']!='residential_area' or s not in pop or s not in fw: continue
    p=pop[s]
    try: r=int(p['residents'] or 0)
    except: r=0
    if r<10000 or int(x['shops150'])<20 or int(x['bars150'])<3: continue
    w=[float(fw[s][k]) for k in ('w1','w2','w3','w4') if fw[s][k]!='']
    if len(w)<4: continue
    if max(w)<=1.0: sel.append((s,p['dong_code'],p['dong_name']))
codes={c for _,c,_ in sel}
print('sensors',len(sel),'dongs',len(codes))
FOOD={f'CS1000{i:02d}' for i in range(1,11)}
f=lambda v: float(v) if v not in ('',None) else 0.0
D=C.defaultdict(C.Counter); nm={}
for x in rd('data/raw/sales/sales_dong_20262.csv','cp949'):
    if x['서비스_업종_코드'] not in FOOD: continue
    d=D[x['행정동_코드']]; nm[x['행정동_코드']]=x['행정동_코드_명']
    d['n']+=f(x['시간대_21~24_매출_금액']); d['fs']+=f(x['금요일_매출_금액'])+f(x['토요일_매출_금액'])
    d['wk']+=sum(f(x[k+'요일_매출_금액']) for k in '월화수목금토일')
for x in rd('data/raw/stores/stores_dong_20262.csv','cp949'):
    if x['서비스_업종_코드'] in FOOD: D[x['행정동_코드']]['st']+=int(x['전체_점포_수'] or 0); nm.setdefault(x['행정동_코드'],x['행정동_코드_명'])
def hr(c):
    d=D[c]
    if not d['st'] or not d['wk']: return None
    return d['n']*(d['fs']/d['wk'])/26/3/d['st']
sd=[c for c,n in nm.items() if n=='신당5동'][0]
print('신당5동',round(hr(sd)))
v=sorted(h for h in (hr(c) for c in codes) if h)
print('63 n',len(v),'median',round(st.median(v)),'mean',round(st.mean(v)),'p25',round(v[len(v)//4]),'p75',round(v[3*len(v)//4]))
print('below 신당5동',sum(h<hr(sd) for h in v))
print('sum ratio (avg/신당5동)',round(st.mean(v)/hr(sd),2))
