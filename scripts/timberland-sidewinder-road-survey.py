import sys
from pathlib import Path
f = iter(Path(sys.argv[1]).read_text().splitlines()[8:])
m = [(next(f),next(f)) for _ in range(int(next(f)))]
assert [next(f),next(f),next(f)]==['0','1','__unnamed']
v=[]
for _ in range(int(next(f))):
    next(f)
    v.append(tuple(float(number)/100 for number in next(f).split()))
    for _ in range(6): next(f)
tr=[]
for i in range(int(next(f))):
    next(f)
    mat=int(next(f))
    a,b,c=(v[int(j)] for j in next(f).split())
    if max(a[0],b[0],c[0])>28 and min(a[0],b[0],c[0])<96 and max(a[1],b[1],c[1])>19 and min(a[1],b[1],c[1])<49:
      tr.append((a,b,c,m[mat][0]))
def ground(x,y):
    hits=[]
    for a,b,c,mat in tr:
        if mat=='+sky' or x<min(a[0],b[0],c[0]) or x>max(a[0],b[0],c[0]) or y<min(a[1],b[1],c[1]) or y>max(a[1],b[1],c[1]): continue
        bx,by,bz=(b[j]-a[j] for j in range(3))
        cx,cy,cz=(c[j]-a[j] for j in range(3))
        det=bx*cy-by*cx
        if det<=1e-7: continue
        u=((x-a[0])*cy-(y-a[1])*cx)/det
        w=(bx*(y-a[1])-by*(x-a[0]))/det
        if min(u,w,1-u-w)>=-1e-6:
            z=a[2]+bz*u+cz*w
            if -28<z<-14:
                hits.append((round(z,2),mat))
    return sorted(set(hits),reverse=True)
for x in [32,34.5,35.5,36.5,37.5,38.5,40,42,50,65,72,74,75.5,76,77,78,79,80,81,82,83,85,88,90]:
    ys = [30,31,32,33,34,35,35.5,36,36.5,37,38,39,40,42,43]
    print(x,' '.join(str(ground(x,y)[0][0]) if ground(x,y) else '-' for y in ys))
for p in ((33,43),(30,35),(33,30),(35,40),(40,43),(38,29),(32,28),(79.4,36.95),(76.9,35.5)):
    print(p,ground(*p))