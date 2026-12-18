import re, sys, glob, json, statistics as st
d=sys.argv[1]
recs=[]
pat=re.compile(r'\{([^{}]*)\}')
kv=re.compile(r'(\w+):"([^"]*)"')
for f in sorted(glob.glob(d+"/page_*.json")):  # Open API(인증키) 형식
    recs += [{k: str(v) for k, v in r.items()} for r in json.load(open(f, encoding="utf-8"))]
for f in sorted(glob.glob(d+"/jg_p*.json")):  # 시트 미리보기 형식(이전 수집분)
    t=open(f,encoding="utf-8").read()
    i=t.find("list:[")
    for m in pat.finditer(t,i):
        r=dict(kv.findall(m.group(1)))
        if "MGTNO" in r: recs.append(r)
best={}
for r in recs:
    k=r["MGTNO"]
    if k not in best or r.get("UPDATEDT","")>best[k].get("UPDATEDT",""): best[k]=r
recs=list(best.values()); ids=set(best)
print("records",len(recs),"unique",len(ids))
op=[r for r in recs if r.get("TRDSTATEGBN")=="01"]
print("open",len(op))
def fl(x):
    try: return float(x)
    except: return None
def summ(name,rs,key):
    v=sorted(x for x in (fl(r.get(key)) for r in rs) if x and x>0)
    if not v: print(name,key,"none"); return
    q=lambda p:v[int(p*(len(v)-1))]
    print(f"{name} {key}: n={len(v)} median={st.median(v):.1f} p25={q(.25):.1f} p75={q(.75):.1f} mean={st.mean(v):.1f}")
summ("중구 영업중",op,"SITEAREA"); summ("중구 영업중",op,"FACILTOTSCP")
# 을지로12길
e12=[r for r in op if "을지로12길" in r.get("RDNWHLADDR","")]
print("을지로12길 open",len(e12))
xy=[(fl(r.get("X")),fl(r.get("Y"))) for r in e12 if fl(r.get("X"))]
if xy:
    cx=sum(a for a,b in xy)/len(xy); cy=sum(b for a,b in xy)/len(xy)
    print("centroid",round(cx),round(cy))
    for R in (150,250):
        near=[r for r in op if fl(r.get("X")) and ((fl(r["X"])-cx)**2+(fl(r["Y"])-cy)**2)**.5<=R]
        summ(f"을지로12길 반경{R}m",near,"SITEAREA"); summ(f"을지로12길 반경{R}m",near,"FACILTOTSCP")
        ut={}
        for r in near: ut[r.get("UPTAENM")]=ut.get(r.get("UPTAENM"),0)+1
        print("  업태 top",sorted(ut.items(),key=lambda x:-x[1])[:6])
summ("을지로12길 도로명",e12,"SITEAREA")
# 신당동 (법정동) 
sd=[r for r in op if "중구 신당동" in r.get("SITEWHLADDR","")]
summ("신당동(법정동) 영업중",sd,"SITEAREA")
# 호프·주점류
hof=[r for r in op if r.get("UPTAENM") in ("호프/통닭","정종/대포집/소주방","감성주점","라이브카페")]
summ("중구 주점류",hof,"SITEAREA")
# diff SITEAREA vs FACILTOTSCP
dd=[(fl(r.get("SITEAREA")),fl(r.get("FACILTOTSCP"))) for r in op]
same=sum(1 for a,b in dd if a and b and abs(a-b)<0.01); print("SITEAREA==FACILTOTSCP",same,"of",sum(1 for a,b in dd if a and b))
