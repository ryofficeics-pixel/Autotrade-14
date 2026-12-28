"""Profile J (docs/research/SNIPER.md). Needs numpy.

Usage: python3 research/strategies/sniper.py fetch <bars.json>   # 4-hour bars with taker buys, every USDT pair, delisted too (~5 min)
       python3 research/strategies/sniper.py test <bars.json>
"""
import datetime as d, json, os, re, sys, time, urllib.error, urllib.request
from concurrent.futures import ThreadPoolExecutor
import numpy as np

LIST = "https://s3-ap-northeast-1.amazonaws.com/data.binance.vision?delimiter=/&prefix=data/spot/monthly/klines/"
API = "https://data-api.binance.vision/api/v3/klines?interval=4h&limit=1000&symbol="
TODAY = int(time.time() * 1000) // 86_400_000 * 86_400_000


def get(url):
    for attempt in range(5):
        try:
            with urllib.request.urlopen(url, timeout=30) as response:
                return response.read()
        except urllib.error.HTTPError as error:
            if error.code == 400:
                return None  # unknown to the API
            if error.code in (418, 429):
                time.sleep(30)
            elif attempt == 4:
                raise
        except OSError:
            if attempt == 4:
                raise
        time.sleep(1 + attempt)
    raise SystemExit(f"rate limited: {url}")


def symbols():
    out, marker = [], ""
    while True:
        page = get(LIST + (f"&marker={marker}" if marker else "")).decode()
        found = re.findall(r"<Prefix>data/spot/monthly/klines/([A-Z0-9]+)/</Prefix>", page)
        out += found
        if "<IsTruncated>true" not in page or not found:
            pairs = {s for s in out if s.endswith("USDT")}
            # BTCUP is a leveraged token because BTC exists; SYRUP is not.
            return sorted(s for s in pairs if (m := re.sub(r"(UP|DOWN|BULL|BEAR)USDT$", "USDT", s)) == s or m not in pairs)
        marker = f"data/spot/monthly/klines/{found[-1]}/"


def bars(symbol):
    out, start = [], ms("2021-10-01")
    while True:
        page = get(f"{API}{symbol}&startTime={start}")
        if page is None:
            return symbol, []
        rows = json.loads(page)
        out += [[r[0], *map(float, r[1:5]), float(r[7]), float(r[10])] for r in rows if r[0] < TODAY]
        if len(rows) < 1000:
            return symbol, out
        start = rows[-1][0] + 1


ms=lambda s:int(d.datetime.fromisoformat(s+"T00:00:00+00:00").timestamp()*1000)

H=14400000;DAY=6*H
src=open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../lib/market/tokenized.ts")).read();stocks={x+"USDT" for x in re.search(r'new Set\(\((.*?)\)\.trim',src,re.S).group(1).replace('"',' ').replace('+',' ').split()}
ST=set("USDC FDUSD TUSD BUSD DAI USDP EUR EURI AEUR USD1 RLUSD PYUSD USDE USDS XUSD BFUSD FRAX GUSD LUSD UST USTC SUSD USDD USDJ PAX TRY BRL GBP AUD USDT U RWUSD KGST USDSB PAXG XAUT WBTC WBETH BETH BNSOL".split())
sw=np.lib.stride_tricks.sliding_window_view
def rsum(v,n): o=np.full(len(v),np.nan);c=np.cumsum(np.r_[0,v]);o[n-1:]=c[n:]-c[:-n];return o
def lag(v,n): return np.r_[np.full(n,np.nan),v[:-n]] if len(v)>n else np.full(len(v),np.nan)
C={}
def load(path):
  for s,b in json.load(open(path)).items():
      if s in stocks or s[:-4] in ST: continue
      a=np.array(b,float)
      cut=[0]+[i for i in range(1,len(a)) if a[i,0]-a[i-1,0]!=H or not .1<a[i,1]/a[i-1,4]<10 or not .1<a[i,4]/a[i-1,4]<10]+[len(a)]
      for k,(x,y) in enumerate(zip(cut,cut[1:])):
          z=a[x:y];n=len(z)
          if n<190: continue
          t,o,h,l,c,v,buy=z.T;d1=rsum(v,6)
          med=np.median(np.stack([lag(d1,6*q) for q in range(1,31)]),axis=0)
          hi=np.full(n,np.nan);lo=hi.copy();hi[83:]=sw(h,84).max(1);lo[83:]=sw(l,84).min(1)
          C[f"{s}#{k}"]=dict(t=t.astype(np.int64),o=o,h=h,l=l,c=c,vol=d1,flow=rsum(2*buy-v,18)/np.maximum(med,1),r7=c/lag(c,42)-1,rng=lag(hi/lo,6),med=med)
def sig(f,flow=.6): 
    with np.errstate(all="ignore"): return (f["flow"]>=flow)&(abs(f["r7"])<.1)&(f["rng"]<1.35)&(f["rng"]>1.05)&(f["vol"]>=1e6)
def trade(f,i,cost,end,tr=.5,md=90,g=1.5):
    e=f["o"][i+1];pk=e
    for j in range(i+1,len(f["t"])):
        if f["t"][j]>=end: j-=1;break
        st=pk*(1-tr)
        if f["l"][j]<=st: return j,min(st,f["o"][j])*(1-cost)/(e*(1+cost)),pk/e,"stop"
        pk=max(pk,f["h"][j])
        if j-i>=md*6 and pk<e*g: return j,f["c"][j]*(1-cost)/(e*(1+cost)),pk/e,"time"
    return j,f["c"][j]*(1-cost)/(e*(1+cost)),pk/e,"open"
def every(lo,hi,mask,cost=.003):
    r=[]
    for s,f in C.items():
        free=-1
        for i in np.nonzero(mask(f)&(f["t"]>=lo)&(f["t"]<hi))[0]:
            if i<=free or i+1>=len(f["t"]) or f["t"][i+1]>=hi: continue
            j,x,pk,w=trade(f,i,cost,hi);free=j;r.append((x,pk,s,str(d.datetime.fromtimestamp(f["t"][i]/1000,d.UTC))[:10],w))
    return sorted(r,reverse=True)
def port(lo,hi,cost=.003,slots=8,size=.025,flow=.6):
    ev=sorted((int(f["t"][i]),-f["flow"][i],s,i) for s,f in C.items() for i in np.nonzero(sig(f,flow)&(f["t"]>=lo)&(f["t"]<hi))[0] if i+1<len(f["t"]) and f["t"][i+1]<hi)
    eq=400.;op=[];R=[]
    for t,fl,s,i in ev:
        for q in sorted(q for q in op if q[0]<=t): eq+=q[1];op.remove(q)
        c=s.split("#")[0]
        if len(op)>=slots or any(q[2]==c for q in op): continue
        j,x,pk,w=trade(C[s],i,cost,hi);k=eq*size;op.append((int(C[s]["t"][j]),k*(x-1),c,s,i,k,j));R.append((x,pk,c,str(d.datetime.fromtimestamp(t/1000,d.UTC))[:10],w,k*(x-1),s,i,j,k))
    # mark-to-market curve
    days=np.arange(lo,hi,H);cur=np.full(len(days),400.)
    for x,pk,c,dt,w,p,s,i,j,k in R:
        f=C[s];a=(f["t"][i+1]-lo)//H;b=(f["t"][j]-lo)//H;cur[a:b+1]+=k*(f["c"][i+1:j+1]/f["o"][i+1]-1);cur[b+1:]+=p
    dd=(1-cur/np.maximum.accumulate(cur)).max()
    return cur[-1],dd,R
def show(n,r):
    a=np.array([x[0] for x in r]);print(f"{n:44s} n={len(a):4d} avg {100*(a.mean()-1):+6.1f}% ex-top1 {100*(a[1:].mean()-1):+6.1f}% ex-top3 {100*(a[3:].mean()-1):+6.1f}% med {100*(np.median(a)-1):+4.0f}% win {100*np.mean(a>1):3.0f}% reached2x {sum(x[1]>=2 for x in r)} 5x {sum(x[1]>=5 for x in r)} 10x {sum(x[1]>=10 for x in r)}")
if __name__=="__main__":
    if sys.argv[1]=="fetch":
        with ThreadPoolExecutor(16) as pool: json.dump({s:v for s,v in pool.map(bars,symbols()) if v},open(sys.argv[2],"w"))
        sys.exit()
    load(sys.argv[2])
    P={"search 2022-01..2025-02":(ms("2022-01-01"),ms("2025-03-01"))}
    P["TEST 2025-03.."]=(ms("2025-03-01"),max(int(f["t"][-1]) for f in C.values())+H)
    ctl=lambda f:sig(f,-99)&(np.random.default_rng(len(f["t"])).random(len(f["t"]))<.01)
    for n,(lo,hi) in P.items():
        r=every(lo,hi,sig);show(n+" rule",r);print("   best",[(round(float(x[0]),1),x[2],x[3],x[4]) for x in r[:6]])
        show(n+" 2x cost",every(lo,hi,sig,.006));show(n+" calm control",every(lo,hi,ctl))
        e,dd,R=port(lo,hi);show(n+" 8-slot account",sorted(R,reverse=True));print(f"   400 -> {e:.2f} USDT, drawdown {100*dd:.1f}%, open at end {sum(x[4]=='open' for x in R)}, best {[(x[2],round(float(x[5]),1)) for x in sorted(R,key=lambda q:-q[5])[:3]]}")
        y={}
        for x in r:y.setdefault(x[3][:4],[]).append(x[0])
        print("  ",{q:(len(v),round(float(np.mean(v)),2)) for q,v in sorted(y.items())})
