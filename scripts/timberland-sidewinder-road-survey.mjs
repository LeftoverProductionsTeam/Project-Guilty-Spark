import {readFileSync} from 'node:fs';
const f=readFileSync(process.argv[2],'utf8').split(/\r?\n/);let at=8;
const materials=Array.from({length:+f[at++]},()=>{const m=f[at++];at++;return m;});
if(f.slice(at,at+3).join()!=='0,1,__unnamed')throw Error('not Spark JMS');at+=3;
const vert=Array.from({length:+f[at++]},()=>{at++;const v=f[at++].split(/\s+/).map(n=>Number(n)/100);at+=6;return v;});
const tris=Array.from({length:+f[at++]},()=>{
  at++;const m=materials[+f[at++]];
  const [a,b,c]=f[at++].split(/\s+/).map(n=>vert[+n]);
  return {a,b,c,m,xmin:Math.min(a[0],b[0],c[0]),xmax:Math.max(a[0],b[0],c[0]),ymin:Math.min(a[1],b[1],c[1]),ymax:Math.max(a[1],b[1],c[1])};
}).filter(t=>t.m!=='+sky'&&t.xmax>28&&t.xmin<96&&t.ymax>19&&t.ymin<49);
function ground(x,y){
 return tris.filter(t=>x>=t.xmin&&x<=t.xmax&&y>=t.ymin&&y<=t.ymax).flatMap(({a,b,c,m})=>{
  const [bx,by,bz]=b.map((n,i)=>n-a[i]),[cx,cy,cz]=c.map((n,i)=>n-a[i]),det=bx*cy-by*cx;
  if(det<=1e-7)return [];
  const u=((x-a[0])*cy-(y-a[1])*cx)/det, w=(bx*(y-a[1])-by*(x-a[0]))/det;
  const z=a[2]+bz*u+cz*w;
  return Math.min(u,w,1-u-w)>=-1e-6&&z>-28&&z<-14?[[+z.toFixed(2),m]]:[];
 }).sort((a,b)=>b[0]-a[0]);
}
const ys=[30,31,32,33,34,35,35.5,36,36.5,37,38,39,40,42,43];
console.log('y',...ys);
for(const x of [32,34.5,35.5,36.5,37.5,38.5,40,42,50,65,72,74,75.5,76,77,78,79,80,81,82,83,85,88,90])console.log(x,...ys.map(y=>ground(x,y)[0]?.[0]??'-'));
for(const p of [[33,43],[30,35],[33,30],[35,40],[40,43],[38,29],[32,28],[79.4,36.95],[76.9,35.5]])console.log(p,ground(...p).slice(0,4));