// Can you keep hitting it just beside a deep fielder on the off side?
//   node test/gaps.js
// One batter picks the gap beside the first man sent back and stays with it; the other
// always aims just beside whoever is there now.
['math','physics','strokes','batting','bowling','fielding'].forEach(f=>require('../js/'+f));const CK=globalThis.CK;
const ang=(m)=>Math.atan2(m.x,-m.z)*180/Math.PI;
const G={'grounded, beside him':[2,31],'lofted, beside him':[24,31],'big sixes, beside him':[33,37]};
for(const lv of ['club','test'])for(const stay of [false,true])for(const g in G)for(const side of [-1,1]){const level=CK.LEVELS[lv],rnd=CK.rng(8);let runs=0,outs=0,balls=0,four=0,moved=0,sameSpot=0;
for(let inn=0;inn<40;inn++){let plan=CK.newPlan();const shots=[];let aim=null;
 for(let o=0;o<12;o++){const bw=CK.BOWLERS[(inn+o%2)%5];if(o)plan=CK.captain(plan,shots,level);let f=CK.setField(bw,level,false,plan),over=[];
  for(let b=0;b<6;b++){
   const deep=f.men.filter(m=>!m.keeper&&Math.abs(ang(m)-30)<32&&CK.boundaryFrac(m.x,m.z)>.7).sort((p,q)=>Math.abs(ang(p)-30)-Math.abs(ang(q)-30))[0];
   if(deep&&aim===null)aim=ang(deep)+side*10;const c=stay?(aim===null?30:aim):deep?ang(deep)+side*10:30; const a=c+4*rnd.gauss();
   const [up0,s0]=G[g];const s=s0*(.55+.45*level.pace)*rnd.range(.75,1.08),up=(up0+3*rnd.gauss())*CK.DEG,h=a*CK.DEG;
   const r=CK.resolveShot(CK.simulateHit([0,.7,-.6],[Math.sin(h)*Math.cos(up)*s,Math.sin(up)*s,-Math.cos(h)*Math.cos(up)*s]),f,level,rnd);
   const n=r.type==='four'?4:r.type==='six'?6:r.type==='fielded'?CK.safeRuns(r.back):0;
   shots.push({a,runs:n,out:r.type==='caught',soft:false});runs+=n;balls++;outs+=r.type==='caught';four+=n>=4;
   if(over){over.push(shots[shots.length-1]);const nx=CK.midOver(plan,over,level);if(nx){const w=f;f=CK.setField(bw,level,false,nx);if(CK.fieldNews(w.men,f.men)){plan=nx;over=null;moved++}else f=w}}
 }}}
console.log(lv.padEnd(5),stay?'same gap':'chases  ',g.padEnd(22),side<0?'straighter':'wider     ',(runs/balls).toFixed(2),'a ball, boundaries',Math.round(100*four/balls)+'%, out',Math.round(100*outs/balls)+'%, mid-over moves',Math.round(600*moved/balls)+'%')}
