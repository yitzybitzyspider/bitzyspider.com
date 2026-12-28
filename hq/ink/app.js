/* HQ ink view (D-078, issue #140). The drawing code below is the prototype's, unchanged. The data comes from
   today_deck and agent_status through store.js, and is shaped by map.js. Card and agent text only ever reaches
   the page as text (textContent), never as HTML. */
const M=window.HQInkMap;
/* What the page does with the data lives in flow.js (issue #141, D-080): the decks, the agents, the open card,
   deciding, refreshing, what opens next, booting with a retry. This file draws it: the hooks below are the only
   way the flow touches the page. */
const F=window.HQInkFlow.Flow({
  now:()=>Date.now(),
  timer:{set:(f,ms)=>setTimeout(f,ms),clear:t=>clearTimeout(t),every:(f,ms)=>setInterval(f,ms)},
  paused:()=>busy,hidden:()=>document.hidden,
  view:{
    cast:()=>{FIGS=S.figs;hotId=null;buildHots();
      if(who&&VIEWS.person.classList.contains('on')){const f0=FIGS.find(f=>f.id===who.id);if(f0&&pf&&pf.pose!==f0.pose)pf={...f0,x:0,y:0,s:1,a:f0.a<.6?.5:1,st:{},el:null}}},
    field:()=>refreshField(),
    person:()=>{if(who&&VIEWS.person.classList.contains('on')){const a=agentOf(who.id);if(a){who=a;fillPerson(a)}}},
    table:()=>{if(VIEWS.table.classList.contains('on'))layoutTable(false)},
    layout:()=>layoutTable(false),
    show:card=>drawOpen(card),
    close:id=>drawClose(id),
    line:t=>{$('#sheet .err').textContent=t||''},
    notice:t=>notice(t),
    busy:on=>$('#sheet').classList.toggle('busy',on),
    refused:verb=>{if(verb==='back')setTimeout(()=>$('.note input').focus(),30)},
    leave:(card,verb)=>leave(card,verb),
    left:card=>{const el=cardEls.get(card.key);cardEls.delete(card.key);hist[hist.length-1].open=null;setTimeout(()=>{if(el)el.remove()},1000)},
    settle:async next=>{const sheet=$('#sheet');if(next!=null)sheet.classList.add('swap');await wait(next!=null?340:520);layoutTable(false);refreshField();if(next!=null)await wait(120)},
    empty:()=>{$('#table').classList.remove('open');$('#sheet').classList.remove('noting','busy')},
    stale:on=>$('#stale').classList.toggle('on',on),
    ready:mode=>{$('#state').classList.remove('on');$('#demo').classList.toggle('on',mode==='demo')}
  }});
const S=F.s;
const PORTRAITS=M.PORTRAITS;
const allCards=()=>F.allCards();
/* ===================== small helpers ===================== */
const $ = (s,el=document)=>el.querySelector(s);
const $$ = (s,el=document)=>[...el.querySelectorAll(s)];
const wait = ms=>new Promise(r=>setTimeout(r,ms));
const lerp=(a,b,t)=>a+(b-a)*t;
const mix=(a,b,t)=>[lerp(a[0],b[0],t),lerp(a[1],b[1],t)];
const sm=(a,b,x)=>{x=Math.max(0,Math.min(1,(x-a)/(b-a)));return x*x*(3-2*x)};
const rnd=seed=>{let s=seed>>>0;return()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296}};
const hash=(a,b)=>{let h=Math.imul(a*374761393+b*668265263|0,1274126177);h^=h>>>13;h=Math.imul(h,1274126177);return((h^(h>>>16))>>>0)/4294967296};
const agentOf=id=>S.agents.find(a=>a.id===id);
const reduced = matchMedia('(prefers-reduced-motion:reduce)').matches||new URLSearchParams(location.search).has('still');
if(reduced)document.documentElement.classList.add('still');
const INK='40,34,28';

/* ===================== stage fit ===================== */
const stage=$('#stage'); let SCALE=1;
function fit(){
  SCALE=Math.min(innerWidth/1600,innerHeight/900)*0.985;
  stage.style.transform='scale('+SCALE+')';
  sizeCanvases();
}
function sized(cv,w,h,q){const r=Math.min(3,Math.max(1,SCALE*(devicePixelRatio||1)))*q;cv.width=Math.round(w*r);cv.height=Math.round(h*r);cv._r=r}
function sizeCanvases(){sized($('#figs'),1600,900,1);sized($('#pfig'),380,340,1);sized($('#stacks'),560,260,1);sized($('#mfig'),1600,900,1);drawStacks()}

/* paper tooth laid over everything */
(function grain(){const cv=$('#grain'),c=cv.getContext('2d'),im=c.createImageData(800,450),R=rnd(11);
  for(let i=0;i<im.data.length;i+=4){const v=214+R()*41|0;im.data[i]=v;im.data[i+1]=v-2;im.data[i+2]=v-7;im.data[i+3]=255}
  c.putImageData(im,0,0)})();

/* =====================================================================
   THE PEOPLE. Each one is a few light strokes on a small skeleton.
   Local space: origin on the ground under the figure, y is up when negative,
   the figure faces +x. Standing height is about 64 units.

   Brushwork, sumi-e: every stroke is laid flat. A stroke replaces what is
   under it instead of adding to it, so ink never builds up where shapes
   cross. Tone comes from the stroke itself, never from overlap.
   TONE is the whole palette: raise or lower it to make everyone darker or lighter.
   ===================================================================== */
const TONE={farArm:.17,farLeg:.18,body:.25,nearLeg:.23,nearArm:.28,pool:1.5,hair:.62,face:.11,line:.36,tool:.46};
function ik(ax,ay,bx,by,l1,l2,bend){
  let dx=bx-ax,dy=by-ay,d=Math.hypot(dx,dy)||1e-3;const m=Math.min(d,l1+l2-.02);
  const ux=dx/d,uy=dy/d,a=(l1*l1-l2*l2+m*m)/(2*m),h=Math.sqrt(Math.max(0,l1*l1-a*a));
  return {jx:ax+ux*a-uy*h*bend,jy:ay+uy*a+ux*h*bend,ex:ax+ux*m,ey:ay+uy*m};
}
function flat(c){const f=c.fillStyle;c.globalCompositeOperation='destination-out';c.fillStyle='#000';c.fill();c.globalCompositeOperation='source-over';c.fillStyle=f;c.fill()}
function cap(c,ax,ay,bx,by,wa,wb){
  const g=Math.atan2(by-ay,bx-ax);c.beginPath();
  c.arc(ax,ay,wa/2,g+Math.PI/2,g+Math.PI*1.5);c.arc(bx,by,wb/2,g-Math.PI/2,g+Math.PI/2);c.closePath();flat(c);
}
const inkA=a=>'rgba('+INK+','+Math.max(0,Math.min(1,a)).toFixed(3)+')';
const stick=(c,a,x0,y0,x1,y1,w0,w1)=>{c.fillStyle=inkA(a);cap(c,x0,y0,x1,y1,w0,w1===undefined?w0:w1)};
const dot=(c,a,x,y,r)=>{c.fillStyle=inkA(a);c.beginPath();c.arc(x,y,r,0,7);flat(c)};
const edge=(st,key,v,th)=>{const was=st[key]===undefined?v:st[key];st[key]=v;return was<th&&v>=th};
const SPR=(()=>{const s=document.createElement('canvas');s.width=s.height=64;const g=s.getContext('2d'),r=g.createRadialGradient(32,32,0,32,32,32);
  r.addColorStop(0,'rgba('+INK+',1)');r.addColorStop(.45,'rgba('+INK+',.5)');r.addColorStop(1,'rgba('+INK+',0)');g.fillStyle=r;g.fillRect(0,0,64,64);return s})();
function wash(c,x,y,r,a){c.globalAlpha=a;c.drawImage(SPR,x-r,y-r,r*2,r*2);c.globalAlpha=1}
function loop(c,pts){
  const n=pts.length;let p=pts[n-1],q=pts[0];c.beginPath();c.moveTo((p[0]+q[0])/2,(p[1]+q[1])/2);
  for(let i=0;i<n;i++){p=pts[i];q=pts[(i+1)%n];c.quadraticCurveTo(p[0],p[1],(p[0]+q[0])/2,(p[1]+q[1])/2)}
  c.closePath();flat(c);
}
function thread(c,pts,w,a){
  if(pts.length<2)return;c.strokeStyle=inkA(a);c.lineCap='round';c.lineJoin='round';
  const run=(m,lw)=>{c.lineWidth=lw;c.beginPath();c.moveTo(pts[0][0],pts[0][1]);
    for(let i=1;i<m-1;i++)c.quadraticCurveTo(pts[i][0],pts[i][1],(pts[i][0]+pts[i+1][0])/2,(pts[i][1]+pts[i+1][1])/2);
    c.lineTo(pts[m-1][0],pts[m-1][1]);c.stroke()};
  run(pts.length,w*.55);run(Math.max(2,Math.ceil(pts.length*.62)),w*.8);
}
function brush(c,P,W,N,key,wob){
  const n=P.length,L=[],R=[];
  for(let i=0;i<n;i++){const a=P[Math.max(0,i-1)],b=P[Math.min(n-1,i+1)];let dx=b[0]-a[0],dy=b[1]-a[1];const d=Math.hypot(dx,dy)||1;dx/=d;dy/=d;
    const wl=W[i]/2*(1+N(key+i)*wob),wr=W[i]/2*(1+N(key+40+i)*wob);
    L.push([P[i][0]-dy*wl,P[i][1]+dx*wl]);R.push([P[i][0]+dy*wr,P[i][1]-dx*wr])}
  const a=P[n-2],b=P[n-1],d=Math.hypot(b[0]-a[0],b[1]-a[1])||1,tip=[b[0]+(b[0]-a[0])/d*W[n-1]*.45,b[1]+(b[1]-a[1])/d*W[n-1]*.45];
  const a0=P[1],b0=P[0],d0=Math.hypot(b0[0]-a0[0],b0[1]-a0[1])||1,tail=[b0[0]+(b0[0]-a0[0])/d0*W[0]*.4,b0[1]+(b0[1]-a0[1])/d0*W[0]*.4];
  loop(c,[...L,tip,...[...R].reverse(),tail]);
  return {L,R};
}
const BODY={T:21,TH:15.5,SH:15.5,UA:10.5,FA:10.5};
function frame0(p){ // where the shoulders and head land for a pose, before any wobble
  const ln=p.lean,sx=p.hip[0]+Math.sin(ln)*BODY.T,sy=p.hip[1]-Math.cos(ln)*BODY.T,hd=ln+(p.nod||0);
  return {sx,sy,cx:sx+Math.sin(hd)*6.1,cy:sy-Math.cos(hd)*6.1};
}
function drawMan(c,p,o){
  const A=o.a||1,j=o.j||(()=>0),N=o.n||(()=>0),{T,TH,SH,UA,FA}=BODY;
  const ink=al=>{c.fillStyle=inkA(al*A)};
  const hx=p.hip[0],hy=p.hip[1],ln=p.lean,ux=Math.sin(ln),uy=-Math.cos(ln),bx=-Math.cos(ln),by=-Math.sin(ln);
  const sx=hx+ux*T+j(1),sy=hy+uy*T+j(2);
  const hd=ln+(p.nod||0),cx=sx+Math.sin(hd)*6.1+j(3)*.6,cy=sy-Math.cos(hd)*6.1+j(4)*.6;
  const ax=sx-ux*2.4,ay=sy-uy*2.4;
  const aB=ik(ax,ay,p.hb[0]+j(5),p.hb[1]+j(6),UA,FA,p.elbB||1),aF=ik(ax,ay,p.hf[0]+j(7),p.hf[1]+j(8),UA,FA,p.elbF||1);
  const J={sx,sy,cx,cy,hF:[aF.ex,aF.ey],hB:[aB.ex,aB.ey]};
  const robe=!!p.robe,wide=robe?1.4:1;
  const AW=[5,5.6,5.6,5.3,4.5,3.5,2.5].map(w=>w*wide),LW=[6.2,5.8,5.2,5,4.4,3.6,2.8];
  const limb=(a,k,b)=>[a,mix(a,k,.5),mix(a,k,.85),k,mix(k,b,.15),mix(k,b,.5),b];
  const paint=(P,W,key,al,ox,oy)=>{ink(al);const e=brush(c,P,W,N,key,.32);ink(al*TONE.pool);brush(c,P.map(q=>[q[0]+ox,q[1]+oy]),W.map(w=>w*.46),N,key+90,.5);return e};
  // a sleeve: cloth hanging under the elbow first, then one loose stroke from shoulder to wrist over it
  const arm=(k,key,al)=>{const P=limb([ax,ay],[k.jx,k.jy],[k.ex,k.ey]),h=robe?7.5:3.2;ink(al*.8);
    loop(c,[P[1],P[3],P[5],[(P[3][0]+P[4][0])/2+N(key+7)*.9,Math.max(P[3][1],P[4][1])+h+N(key+8)*.8]]);
    return paint(P,AW,key,al,0,AW[3]*.17)};
  const leg=(k,key,al)=>{const P=limb([hx,hy],[k.jx+j(key),k.jy],[k.ex,k.ey]);
    const e=paint(P,LW,key,al,0,.9);ink(al);cap(c,k.ex,k.ey,k.ex+3.6,k.ey+.4,2.8,2.1);return e};
  const kk=Math.max(-.4,Math.min(1.5,1.5*Math.sin(ln))),sp=(d,b)=>[hx+ux*d+bx*b,hy+uy*d+by*b],nk=[sx+Math.sin(hd)*2.4,sy-Math.cos(hd)*2.4];
  const TP=robe?[[hx+j(9),-1],[hx,hy*.5],[hx,hy],sp(8,0),sp(15,0),[sx,sy],nk]:[sp(-5.8,0),[hx,hy],sp(7,kk*.8),sp(14,kk),[sx,sy],nk];
  const TW=robe?[19.5,18,16.2,14.6,14.6,13,6]:[11.6,10.4,9.4,10.6,9.9,5.4],hi=robe?2:1,m=TP[hi+1];
  // one breath of wash under the whole figure, so its edges stay soft
  wash(c,m[0],m[1],robe?14:11,.09*A);if(robe)wash(c,hx,hy*.4,13,.08*A);
  arm(aB,100,TONE.farArm);
  if(!robe)leg(ik(hx,hy,p.fb[0],p.fb[1],TH,SH,p.kneeB||-1),12,TONE.farLeg);
  const te=paint(TP,TW,200,TONE.body,bx*1.9,by*1.9);
  thread(c,[te.L[hi],[(te.L[hi][0]+te.R[hi][0])/2+N(260)*.5,(te.L[hi][1]+te.R[hi][1])/2+.7],te.R[hi]],1.3,TONE.line*.7*A);
  thread(c,te.R.slice(1,TP.length-1),.8,TONE.line*A);
  if(robe)thread(c,te.L.slice(1,5),.65,TONE.line*.6*A);
  else{const e=leg(ik(hx,hy,p.ff[0],p.ff[1],TH,SH,p.kneeF||-1),13,TONE.nearLeg);thread(c,e.L.slice(2,6),.65,TONE.line*.7*A)}
  // head: bare paper for a face, a dark cap of hair, a small knot
  ink(TONE.face);c.beginPath();c.arc(cx,cy,3.9,0,7);flat(c);
  const up=hd-Math.PI/2;ink(TONE.hair);c.beginPath();c.arc(cx,cy,4.15,up+.75,up-2.05,true);c.closePath();flat(c);
  c.beginPath();c.arc(cx+Math.sin(hd)*4.3-Math.cos(hd)*1.3,cy-Math.cos(hd)*4.3-Math.sin(hd)*1.3,1.65,0,7);flat(c);
  // near sleeve, with one dry line under it
  const e=arm(aF,300,TONE.nearArm),sum=q=>q.reduce((s,v)=>s+v[1],0),low=sum(e.L)>sum(e.R)?e.L:e.R;
  thread(c,low.slice(2,7),.7,TONE.line*A);
  ink(TONE.face*1.6);c.beginPath();c.arc(aF.ex,aF.ey,1.35,0,7);flat(c);
  return J;
}
function stake(c,x,h,a,dy){stick(c,a,x+.8,0,x,-h+(dy||0),3,2.2);stick(c,a*.6,x-1.6,-h+(dy||0)+1,x+1.8,-h+(dy||0)+.4,2.1,2.1)}
// a long tool held in two hands: from its working end back toward the body
function haft(b,p,off,g1,g2){const f=frame0(p);let dx=f.sx+off[0]-b[0],dy=f.sy+off[1]-b[1];const d=Math.hypot(dx,dy)||1;dx/=d;dy/=d;
  return {dx,dy,hf:[b[0]+dx*g1,b[1]+dy*g1],hb:[b[0]+dx*g2,b[1]+dy*g2]}}
// walking to and fro along a short path, with a pause to turn at each end
function walk(t,L,v,pz){const leg=2*L/v,T=2*(leg+pz),u=t%T;let x,dr,mv=1;
  if(u<leg){x=-L+v*u;dr=1}else if(u<leg+pz){x=L;dr=u-leg<pz/2?1:-1;mv=0}else if(u<2*leg+pz){x=L-v*(u-leg-pz);dr=-1}else{x=-L;dr=u-2*leg-pz<pz/2?-1:1;mv=0}
  const ph=dr*x/13*Math.PI;
  return {x,dr,mv,ph,ff:[7*Math.cos(ph)*mv+1,-Math.max(0,-Math.sin(ph))*3.4*mv],fb:[-7*Math.cos(ph)*mv-1,-Math.max(0,Math.sin(ph))*3.4*mv],bob:.7*Math.cos(2*ph)*mv}}

/* ---------- every motion a person can have. To add one: write a function of time that returns a pose. ---------- */
const KIND={work:['crouch','hoe','dig','saw','write','read','sweep','lift','carry','hammer','hold','brace'],idle:['sit','sip','leanon','sleep','stretch','pace'],
  watch:['watchA','watchB','watchC','drum'],stuck:['caller','despair'],fallen:['fallen','hurt']};
const POSES={
  /* ----- working ----- */
  hammer(t,W,st){
    const P=2.8,u=(t%P)/P;let k,puffs;
    if(u<.5)k=sm(0,.5,u);else if(u<.62)k=1;else if(u<.72){const q=(u-.62)/.1;k=1-q*q*q}else if(u<.86){k=.13*Math.sin((u-.72)/.14*Math.PI)}else k=0;
    if(edge(st,'u',u,.72)){W.hit=W.now;puffs=[[51,-43,1]]}
    const phi=lerp(-.16,-1.74,k),b=[lerp(20,9,k),lerp(-40,-49,k)],dx=Math.cos(phi),dy=Math.sin(phi);
    return {hip:[lerp(3,0,k),lerp(-27.6,-30.6,k)],lean:lerp(.3,-.06,k),nod:lerp(.18,-.12,k),hb:b,hf:[b[0]+dx*8,b[1]+dy*8],ff:[9,0],fb:[-8,0],puffs,
      prop(c,W,a){stake(c,51,43,TONE.tool*a,Math.max(0,1-(W.now-W.hit)/.35)*1.2)},
      tool(c,J,a){stick(c,TONE.tool*a,b[0]-dx*3,b[1]-dy*3,b[0]+dx*31,b[1]+dy*31,2,1.7);
        const tx=b[0]+dx*31,ty=b[1]+dy*31;stick(c,TONE.tool*1.3*a,tx+dy*5.4,ty-dx*5.4,tx-dy*5.4,ty+dx*5.4,4.6,4.6)}};
  },
  hold(t,W){
    const s=Math.max(0,1-(W.now-W.hit)/.45),br=Math.sin(t*1.7)*.35;
    return {hip:[0,-13.6+br+s*1.3],lean:.24+s*.06,nod:.1+s*.35,hf:[24.5,-25+s*.8],hb:[24,-17.5+s*.8],ff:[9,0],fb:[-14,-1],fade:[-7,3,.85],
      solo(c,W,a){stake(c,25,43,TONE.tool*a,Math.max(0,1-(W.now-W.hit)/.35)*1.2)}};
  },
  brace(t,W){
    const s=Math.max(0,1-(W.now-W.hit)/.5),rock=Math.sin(t*2.244+1.2)*.5+.5,tip=[25.5,-41+s*1.2];
    return {hip:[1+rock*1.5,-25.2+rock*.6],lean:.46+rock*.07+s*.05,nod:.05,hb:[8+rock*1.5,-29.5],hf:[16.5+rock*1.2,-34.5],ff:[12,0],fb:[-12,0],
      solo(c,W,a){stake(c,26,43,TONE.tool*a,0)},
      tool(c,J,a){const hb=J.hB,dx=tip[0]-hb[0],dy=tip[1]-hb[1],d=Math.hypot(dx,dy);stick(c,TONE.tool*a,hb[0]-dx/d*7,hb[1]-dy/d*7,tip[0],tip[1],1.9,1.5)}};
  },
  hoe(t,W,st){
    const P=3.2,u=(t%P)/P,Aq=[22,-1],Bq=[37,-33],Cq=[35,0];let b;
    if(u<.42)b=mix(Aq,Bq,sm(0,.42,u));else if(u<.54){const q=(u-.42)/.12;b=mix(Bq,Cq,q*q)}else if(u<.62)b=Cq;else b=mix(Cq,Aq,sm(.62,1,u));
    const lift=Math.max(0,-b[1])/33,p={hip:[0,-26.6-lift*1.6],lean:.84-.32*lift,nod:.22-lift*.2,ff:[8,0],fb:[-9,0]},h=haft(b,p,[-8,12],24,35);
    return {...p,hf:h.hf,hb:h.hb,puffs:edge(st,'u',u,.54)?[[35,0,.6]]:null,
      tool(c,J,a){stick(c,TONE.tool*a,b[0],b[1],b[0]+h.dx*40,b[1]+h.dy*40,1.7,1.9);stick(c,TONE.tool*1.3*a,b[0],b[1],b[0]+h.dy*5.5-h.dx*1.5,b[1]-h.dx*5.5-h.dy*1.5+5,2.6,2)}};
  },
  crouch(t){
    const tt=t%12.5,w=1-sm(8.4,9.3,tt)+sm(11.4,12.3,tt),a=t*4.1;
    const hf=mix([9,-15],[25+2.6*Math.sin(a),-2-3.4*Math.max(0,Math.sin(a))],w),hb=mix([6,-14],[20+2.6*Math.sin(a+3.14),-2-3.4*Math.max(0,Math.sin(a+3.14))],w);
    return {hip:[-2,-11-(1-w)*1.6],lean:lerp(.4,.98,w),nod:lerp(-.34,.22,w),hf,hb,ff:[7,0],fb:[-3,0],fade:[-6,3,.85],
      prop(c,W,a){[[30,-1.4,1.6],[33.5,-.8,1.2],[27,-.6,1]].forEach(s=>dot(c,TONE.tool*.6*a,s[0],s[1],s[2]))}};
  },
  dig(t,W,st){
    const P=3.8,u=(t%P)/P,A0=[20,-13],Dn=[23,1.5],Tp=[35,-27];let b,ln;
    if(u<.2){const q=u/.2;b=mix(A0,Dn,q*q);ln=lerp(.5,.72,q)}else if(u<.42){b=Dn;ln=lerp(.72,.5,sm(.2,.42,u))}
    else if(u<.6){const q=sm(.42,.6,u);b=mix(Dn,Tp,q);ln=lerp(.5,.26,q)}else{const q=sm(.6,1,u);b=mix(Tp,A0,q);ln=lerp(.26,.5,q)}
    const p={hip:[0,-28.4-(ln-.5)*2],lean:ln,nod:.15,ff:[9,0],fb:[-8,0]},h=haft(b,p,[-7,9],17,29);
    return {...p,hf:h.hf,hb:h.hb,puffs:edge(st,'u',u,.58)?[[38,-28,.7]]:null,
      tool(c,J,a){stick(c,TONE.tool*a,b[0],b[1],b[0]+h.dx*35,b[1]+h.dy*35,1.8,1.8);stick(c,TONE.tool*1.3*a,b[0]-h.dx*6,b[1]-h.dy*6,b[0],b[1],3.4,4.4)}};
  },
  saw(t,W,st){
    const tt=t%10,w=1-sm(7,7.6,tt)+sm(9.2,9.9,tt),s=Math.sin(t*5.2)*w,p={hip:[s*1.4,-26.6],lean:.42+s*.06,nod:.2,ff:[10,0],fb:[-10,0]},f=frame0(p);
    const h=[17+6.5*s,-23.6];
    return {...p,hf:mix([f.sx+5,f.sy-6.6],h,w),hb:[h[0]-3.4,h[1]+1.1],puffs:edge(st,'s',s,.85)?[[31,-18,.3]]:null,
      prop(c,W,a){const A=TONE.tool*a;[[27,23],[27,31],[42,38],[42,46]].forEach(q=>stick(c,A*.8,q[0],-17.5,q[1],0,1.3,1.1));stick(c,A*.8,23,-20.6,47,-19.6,5.2,4.8)},
      tool(c,J,a){stick(c,TONE.tool*1.1*a,J.hB[0]+2,J.hB[1]-.6,J.hB[0]+19,J.hB[1]+2.6,1.5,1)}};
  },
  write(t){
    const tt=t%9,dip=sm(6.2,6.8,tt)*(1-sm(7.3,7.9,tt)),sw=Math.sin(t*2.1);
    return {hip:[0,-10+.25*Math.sin(t*1.6)],lean:.4+.03*Math.sin(t*.7),nod:.32-dip*.1,hf:mix([16.5+3.2*sw,-14.4-Math.abs(Math.sin(t*6.3))*.7],[25.5,-15],dip),hb:[11,-14.2],
      ff:[-1,-1],fb:[-2.5,-1],fade:[-5,3,.8],
      prop(c,W,a){const A=TONE.tool*a;stick(c,A*.8,9.5,-12,9,-1,1.3);stick(c,A*.8,27.5,-12,28,-1,1.3);stick(c,A,7,-12.6,29.5,-12.6,1.8);stick(c,A*.35,11.5,-14,21.5,-14,1.2);dot(c,A*1.2,26,-14.6,1.4)},
      tool(c,J,a){stick(c,TONE.tool*1.2*a,J.hF[0],J.hF[1]+.6,J.hF[0]-1.6,J.hF[1]-7,1.1,.7)}};
  },
  read(t){
    const tt=t%11,up=sm(7,7.8,tt)*(1-sm(9.4,10.2,tt)),sway=Math.sin(t*.5);
    return {hip:[sway*.8,-30.2],lean:.05+.02*sway,nod:.34-up*.5,hf:[9.5,-37.5-up],hb:[7.5,-31+up],ff:[4,0],fb:[-3.5,0],
      tool(c,J,a){const A=TONE.tool*a;stick(c,A*.3,J.hB[0]+1,J.hB[1],J.hF[0]+1,J.hF[1],4.4);stick(c,A,J.hF[0]-1.6,J.hF[1]-.6,J.hF[0]+3.4,J.hF[1]-.2,1.5);stick(c,A,J.hB[0]-1.6,J.hB[1]+.4,J.hB[0]+3.4,J.hB[1]+.8,1.5)}};
  },
  sweep(t,W,st){
    const w=t*2.6,cs=Math.cos(w),b=[19+9*cs,-.7-Math.max(0,Math.sin(w))*2.2],p={hip:[cs*1.2,-29.2],lean:.34+.05*cs,nod:.25,ff:[7,0],fb:[-7,0]},h=haft(b,p,[-3,3],22,33);
    return {...p,hf:h.hf,hb:h.hb,puffs:edge(st,'c',-cs,.95)?[[11,-1,.3]]:null,
      tool(c,J,a){stick(c,TONE.tool*a,b[0],b[1],b[0]+h.dx*41,b[1]+h.dy*41,1.6,1.6);stick(c,TONE.tool*.8*a,b[0]+h.dx*4.5,b[1]+h.dy*4.5,b[0]-h.dx,b[1]-h.dy,1.8,5.2)}};
  },
  lift(t){
    const P=5.6,u=(t%P)/P,k=sm(.12,.4,u)*(1-sm(.62,.9,u)),hands=mix([15,-3.5],[10,-31],k);
    return {hip:[lerp(-4,0,k),lerp(-17,-30.2,k)],lean:lerp(1,.06,k),nod:lerp(.1,0,k),hf:hands,hb:[hands[0]-2.5,hands[1]+1],ff:[7,0],fb:[-6,0],
      tool(c,J,a){dot(c,TONE.tool*.75*a,J.hF[0]+2.6,J.hF[1]+.8,4.6);dot(c,TONE.tool*1.1*a,J.hF[0]+3.4,J.hF[1]+2.6,2.4)}};
  },
  carry(t){
    const w=walk(t,78,10,1.6),p={hip:[0,-29.8+w.bob],lean:.1,nod:.08},f=frame0(p),sw=Math.sin(2*w.ph)*1.2*w.mv;
    return {...p,dx:w.x,flip:w.dr,ff:w.ff,fb:w.fb,hf:[f.sx+6.5,f.sy-2.4],hb:[-2+3.5*Math.sin(w.ph)*w.mv,-23],
      tool(c,J,a){const A=TONE.tool*a,y=J.sy-3;stick(c,A,J.sx-17,y-.4,J.sx+17,y+.4,1.7,1.5);
        [[-16,sw],[16,-sw]].forEach(q=>{const x=J.sx+q[0];thread(c,[[x,y],[x+q[1]*.5,y+6],[x+q[1],y+11]],.7,A);stick(c,A*.8,x+q[1]-3.4,y+13,x+q[1]+3.4,y+13,5.4,5.4)})}};
  },
  /* ----- not working ----- */
  sit(t){
    const look=Math.sin(t*.33);
    return {hip:[0,-5.6+.2*Math.sin(t*1.5)],lean:.14+.05*Math.sin(t*.9)+.1*sm(.6,1,Math.sin(t*.21)),nod:.12+.22*look,hf:[12,-15.5],hb:[10.5,-14],ff:[15,0],fb:[12.5,0],fade:[-4,3,.6]};
  },
  sip(t){
    const tt=t%7.5,r=sm(1.2,2.2,tt)*(1-sm(3.6,4.4,tt)),p={hip:[0,-10],lean:.12-r*.06,nod:.12-r*.3},f=frame0(p);
    return {...p,hf:mix([11,-15],[f.sx+6.5,f.sy-4.6],r),hb:[9,-13.5],ff:[-1,-1],fb:[-2.5,-1],fade:[-5,3,.8],
      tool(c,J,a){dot(c,TONE.tool*a,J.hF[0]+1,J.hF[1]-.6,2.2)}};
  },
  leanon(t){
    const tt=t%9,sh=sm(4,5,tt)*(1-sm(8,9,tt));
    return {hip:[-2.5+sh*1.6,-29.8],lean:.17-sh*.03,nod:.28+.06*Math.sin(t*.5),hf:[9.3,-39],hb:[8.8,-35.5],ff:[5.5,0],fb:[-5,0],
      prop(c,W,a){stick(c,TONE.tool*a,10.5,0,8.6,-45,1.7,1.3)}};
  },
  sleep(t){
    const br=Math.sin(t*1.25),sh=sm(.86,1,Math.sin(t*.17));
    return {hip:[0,-4.6-br*.25],lean:1.5-.02*br,nod:-.12,hf:[9+sh*2,-8.4-br*.5],hb:[24,-3],ff:mix([-17,-1.5],[-22,-1.8],sh),fb:[-30,-2],kneeF:1,kneeB:1,fade:[-3.5,3,.55],flat:true};
  },
  stretch(t){
    const tt=t%13,r=sm(2,3.4,tt)*(1-sm(6,7.4,tt)),p={hip:[0,-30.3-r*.3],lean:.02-r*.14,nod:-r*.3},f=frame0(p);
    return {...p,hf:mix([5,-28],[f.sx+3.5,f.sy-19],r),hb:mix([-1,-28],[f.sx-1,f.sy-19.5],r),ff:[4,0],fb:[-4,0]};
  },
  pace(t){
    const w=walk(t,26,5.5,2.4);
    return {dx:w.x,flip:w.dr,hip:[0,-29.9+w.bob*.7],lean:.07,nod:.28,ff:w.ff,fb:w.fb,hf:[-4,-25],hb:[-5,-24]};
  },
  /* ----- watching ----- */
  watchA(t){ // shades the eyes and looks out
    const tt=t%13,r=sm(4,5.2,tt)*(1-sm(8.2,9.4,tt)),p={hip:[.7*Math.sin(t*.52),-30],lean:.03+.02*Math.sin(t*.43),nod:.04-r*.1},f=frame0(p);
    return {...p,robe:true,hf:mix([4.5,-27],[f.sx+6.5,f.sy-7.2],r),hb:[3,-26.4],fade:[-9,2,.92]};
  },
  watchB(t){ // points something out, now and then
    const tt=(t+6)%17,r=sm(9,10.2,tt)*(1-sm(12.4,13.6,tt));
    return {robe:true,hip:[.8*Math.sin(t*.44+2),-30],lean:.02+.025*Math.sin(t*.37+1)+r*.07,nod:.05+r*.12,hf:mix([4.5,-27],[19.5,-39+Math.sin(t*3)*.5],r),hb:[3,-26.4],fade:[-9,2,.92]};
  },
  watchC(t){ // listens, head tilting
    const tt=(t+3)%15,r=sm(5,6.5,tt)*(1-sm(9.5,11,tt));
    return {robe:true,hip:[.9*Math.sin(t*.6+4),-30],lean:.03+.03*Math.sin(t*.5+3)+r*.05,nod:.03+r*.22+.05*Math.sin(t*.8),hf:[4.5,-27.2],hb:[3,-26.2],fade:[-9,2,.92]};
  },
  drum(t){ // keeps time on a small drum
    const tt=t%10,on=sm(5,5.4,tt)*(1-sm(8,8.5,tt)),beat=Math.abs(Math.sin(t*5.5))*on;
    return {robe:true,hip:[.7*Math.sin(t*.5),-30],lean:.03+.02*Math.sin(t*.4)-on*.03,nod:.04-on*.12,hf:[11,-26-beat*4.5],hb:[5.5,-21.5],fade:[-9,2,.92],
      tool(c,J,a){const A=TONE.tool*a;dot(c,A*.3,10,-21,4.6);c.strokeStyle=inkA(A);c.lineWidth=.9;c.beginPath();c.arc(10,-21,4.6,.4,5.6);c.stroke()}};
  },
  /* ----- stuck ----- */
  caller(t){
    const tt=t%9.6,cl=1-sm(5,6.1,tt)+sm(8.7,9.6,tt),p={hip:[0,-13.6-cl*1.3],lean:lerp(.56,.07,cl),nod:lerp(.25,-.3,cl)},f=frame0(p),shake=sm(6.3,6.6,tt)*(1-sm(7.6,8,tt));
    return {...p,hf:mix([27+shake*Math.sin(t*15)*.9,-8.5],[f.sx+5.5+4.4*Math.sin(t*4.6),f.sy-18.2+1.3*Math.cos(t*9.2)],cl),hb:mix([15,-9],[9,-14],cl),ff:[10,0],fb:[-14,-1],fade:[-7,3,.85]};
  },
  despair(t){ // head in hands, then one weak wave
    const tt=t%10,up=sm(6.4,7.2,tt)*(1-sm(8.8,9.6,tt)),p={hip:[0,-5.6],lean:lerp(.52+.05*Math.sin(t*1.4),.16,up),nod:lerp(.5,-.22,up)},f=frame0(p);
    return {...p,hf:mix([f.cx+1.5,f.cy+1.5],[f.sx+7+2*Math.sin(t*4),f.sy-15],up),hb:mix([f.cx-.5,f.cy+2],[10.5,-14],up),ff:[15,0],fb:[12.5,0],fade:[-4,3,.6]};
  },
  /* ----- fallen ----- */
  fallen(t,W,st){
    const tt=t%11,up=sm(2.5,4.2,tt)*(1-sm(4.62,4.86,tt)),look=sm(3.5,4.2,tt)*(1-sm(4.5,4.7,tt));
    const tr=up*Math.sin(t*44)*.5,plant=sm(2.2,2.8,tt)*(1-sm(5.2,6.6,tt)),draw=sm(6.8,8.3,tt)*(1-sm(8.9,10.6,tt)),br=Math.sin(t*1.9)*.35;
    return {hip:[0,-4.6-up*1.1+br*.3],lean:1.5-up*.44+tr*.02,nod:.06+up*.5-look*.85,puffs:edge(st,'f',tt,4.86)?[[23,-6,.8]]:null,
      hf:mix([33+Math.sin(t*.9)*1.5,-1.6],[19,0],plant),hb:mix([9,-1],[14,0],plant),elbF:plant>.5?1:-1,
      ff:mix([-30,-2.4],[-14,-2],draw),fb:[-30.5,-2],kneeF:1,kneeB:1,fade:[-3.5,3,.55],flat:true};
  },
  hurt(t){ // sitting, holding one arm, rocking
    const tt=t%6,w=sm(4.2,4.5,tt)*(1-sm(4.9,5.6,tt)),rock=Math.sin(t*2.2),tr=w*Math.sin(t*40)*.4;
    return {hip:[0,-5.6],lean:.3+.07*rock-w*.2+tr*.03,nod:.5-w*.75,hf:[8.5+tr,-17.5],hb:[6.5,-15.5],ff:[25,-1],fb:[13,0],fade:[-4,3,.6]};
  },
};

/* draw one figure at (x, ground y), facing dir, in a given world W */
function drawFigure(c,f,t,W,opt){
  opt=opt||{};const st=f.st||(f.st={}),tt=t+(f.off||0),p=POSES[f.pose](tt,W,st),s=f.s||1,base=f.dir||1,dir=base*(p.flip||1),dx=(p.dx||0)*s*base;
  const tick=Math.floor(t*6.5),amp=opt.amp!==undefined?opt.amp:.24,j=k=>(hash(f.seed*31+k,tick)-.5)*2*amp;
  const T0=Math.floor(t*.8),fr=sm(0,1,t*.8-T0),n=k=>(lerp(hash(f.seed*97+k,T0),hash(f.seed*97+k,T0+1),fr)-.5)*2;
  f.cx=f.x+dx;
  c.save();c.translate(f.x+dx,f.y);c.scale(dir*s,s);
  const a=(f.a||1)*(opt.hot?1.25:1);
  // a breath of wash where the figure meets the ground
  const g=c.createRadialGradient(4,0,1,4,0,30);g.addColorStop(0,inkA((p.flat?.06:.085)*a));g.addColorStop(1,inkA(0));
  c.save();c.scale(p.flat?1.5:1,.2);c.fillStyle=g;c.fillRect(-40,-34,90,68);c.restore();
  if(p.prop)p.prop(c,W,a);
  if(opt.solo&&p.solo)p.solo(c,W,a);
  const J=drawMan(c,p,{a,j,n});
  if(p.tool)p.tool(c,J,a);
  // mist takes the feet
  const fd=p.fade||[-10,3,.9];c.globalCompositeOperation='destination-out';
  const e=c.createLinearGradient(0,fd[0],0,fd[1]);e.addColorStop(0,'rgba(0,0,0,0)');e.addColorStop(1,'rgba(0,0,0,'+fd[2]+')');
  c.fillStyle=e;c.fillRect(-64,fd[0],140,fd[1]-fd[0]+8);c.globalCompositeOperation='source-over';
  c.restore();
  if(p.puffs)for(const q of p.puffs)W.puffs.push({x:f.x+dx+dir*s*q[0],y:f.y+s*q[1],t:W.now,k:q[2]*s});
}
function drawPuffs(c,W,t){
  W.puffs=W.puffs.filter(p=>t-p.t<1.3&&t>=p.t);
  for(const p of W.puffs){const q=(t-p.t)/1.3,r=3+q*15*p.k;
    for(let i=0;i<3;i++){const ox=(hash(i,p.t*100|0)-.5)*10*q*2,oy=-q*7*(i+1)*.5;
      const g=c.createRadialGradient(p.x+ox,p.y+oy,0,p.x+ox,p.y+oy,r);g.addColorStop(0,inkA(.1*(1-q)*p.k));g.addColorStop(1,inkA(0));
      c.fillStyle=g;c.fillRect(p.x+ox-r,p.y+oy-r,r*2,r*2)}}
}
const newWorld=()=>({hit:-9,now:0,puffs:[]});

/* ---------- where everyone stands: map.js hands out the places (M.place), so a new agent finds a spot on its own. ---------- */
const SHARED={hold:1,brace:1}; // these two set the same stake the hammer drives, when the hammer is there
let FIGS=[];
const FW=newWorld();let hotId=null;
function drawField(t){
  const cv=$('#figs'),c=cv.getContext('2d'),r=cv._r;FW.now=t;
  c.setTransform(r,0,0,r,0,0);c.clearRect(0,0,1600,900);
  const crew=FIGS.some(g=>g.pose==='hammer');
  for(const f of FIGS){drawFigure(c,f,t,FW,{hot:hotId===f.id,solo:!(SHARED[f.pose]&&crew)});
    if(f.el&&f.lx!==f.cx){f.lx=f.cx;const d=(f.cx-f.x).toFixed(1)+'px';f.el.style.transform='translateX('+d+')';f.tg.style.marginLeft=d}}
  drawPuffs(c,FW,t);
}

/* ===================== what is alive (living.js, D-101) ===================== */
// The deer's head goes down and comes up through two in-between pictures; standing, an ear turns or the tail flicks.
const DEER={ear:4,via:(a,b)=>b===1&&a!==1&&a!==6&&a!==7?[6,7]:a===1&&b!==1?[7,6]:[],flicks:[[[4,.24]],[[5,.16],[0,.12],[5,.16]]]};
const band=(n,y0,y1,r0,r1,a0,a1)=>({n,y0,y1,r0,r1,a0,a1});
const LIVING={
  field:{far:true,ripple:[934,735,84],strike:2,   // the heron strikes: a ripple, and the birds nearby look up
    // picture, cell, how many poses, feet x and y, size, its poses (how often, how long held, what follows), the wary pose, how often a gust makes it look up
    beasts:[['deer',460,8,852,624,62,[{w:1,hold:[3,6]},{w:6,hold:[12,28]},{w:1,hold:[4,8]},{w:1,hold:[3,5]}],0,.25,DEER],
      ['deer',460,8,928,612,64,[{w:5,hold:[14,30]},{w:1.2,hold:[6,12]},{w:2,hold:[4,9]},{w:1,hold:[3,5]}],0,.5,DEER],
      ['heron',460,4,962,734,66,[{w:7,hold:[18,45]},{w:1.5,hold:[.45,.7],then:0},{w:1.2,hold:[2,3.5],then:0},{w:1.5,hold:[5,9]}],0,0],
      ['fox',400,4,1338,600,48,[{w:5,hold:[18,40]},{w:2,hold:[5,10]},{w:1.2,hold:[4,7],then:0},{w:2,hold:[40,80]}],0,.35]],
    spots:[[622,712,36,1],[658,720,38,-1],[694,724,36,1],[742,722,40,-1],[768,714,36,1],[806,726,38,-1],[1010,646,30,1],[1040,650,30,-1]],
    wind:[['tree',200,150,260,300,5.5],['tree',0,235,108,185,3.2],['tree',112,255,95,165,3.2],['tree',455,270,130,150,3.6],['tree',582,338,62,68,2.2],['tree',1335,215,250,235,5],['tree',1265,148,140,110,2.4],['tree',1090,225,150,110,2],['tree',685,660,85,75,4.5]],
    mist:{src:[560,20,300],bands:[band(8,520,640,150,270,.2,.42),band(6,300,450,170,300,.12,.26),band(7,680,880,220,340,.16,.34)]}},
  cal:{spots:[[596,792,54,1],[628,804,58,-1],[716,796,54,1],[748,784,50,-1],[1086,284,36,1,20],[1128,284,36,-1,20],[1290,205,24,1,12]],
    wind:[['bough',90,50,400,160,2.6],['bough',15,160,130,90,2.2],['bough',195,195,140,95,2.2],['bough',520,165,250,170,2.8],['hang',330,222,186,560,6],['tree',8,610,95,190,4.5],['tree',195,612,85,160,4.5],['tree',895,690,110,110,4],['tree',1080,500,80,70,3]],
    mist:{src:[700,40,300],bands:[band(8,560,700,170,300,.18,.36),band(6,250,430,190,320,.14,.3),band(7,720,890,230,360,.2,.38)]}},
  body:{wind:[['hang',1106,462,76,130,2.6]],mist:{src:[120,60,300],bands:[band(7,790,890,190,320,.2,.4),band(4,60,200,180,280,.06,.14)]}}
};
const LIFE={field:HQInkLiving.mount($('#life'),$('#life img.bg'),$('#mist'),LIVING.field)};
let held=false;
const alive=name=>{if(!LIFE[name]){const el=$('#'+name);LIFE[name]=HQInkLiving.mount($('.world',el),$('.world>img.bg',el),$('canvas.mist',el),LIVING[name])}return LIFE[name]};
$('#hold').onclick=()=>{held=!held;$('#hold').textContent=held?'let it move':'hold still'};

/* ===================== the calendar and his health (pages.js, D-101): read when opened, kept nowhere ===================== */
const G=window.HQInkPages;let pageSeq=0;
const ROADSPOT={s1:[640,742,1],s2:[800,590,1],s3:[964,486,1],g1:[1192,452,0],g2:[1340,300,0]};
function clearPages(){pageSeq++;for(const s of ['#road','#scroll','#day','#health'])$(s).textContent='';$('#cal').classList.remove('day');$('#cal .world').style.transform='';$('#body .world>img.bg').removeAttribute('src')}
function readPage(name,fn){const seq=pageSeq;S.api.page(name).then(p=>{if(seq===pageSeq)fn(p,'')}).catch(()=>{if(seq===pageSeq)fn(null,'This page could not be read just now.')})}
function buildCal(){
  clearPages();$('#scroll').append(mk('span',null,'reading'));
  readPage('calendar',(p,err)=>{const v=G.calendar(p,Date.now()),sc=$('#scroll'),day=$('#day');if(err)v.notes=[err];
    sc.textContent='';(err?['could not','be read']:v.scroll).forEach(t=>sc.append(mk('span',null,t)));
    v.road.forEach(r=>{const at=ROADSPOT[r.at],c=mk('div','capt ink'+(at[2]?' left':''),r.text+(r.more?', and '+r.more+' more':''));c.style.cssText=`left:${at[0]}px;top:${at[1]}px`;$('#road').append(c)});
    day.append(mk('h2',null,v.title));
    v.day.forEach(e=>{const d=mk('div'),s=mk('span',null,e.title);if(e.sub)s.append(mk('i',null,e.sub));d.append(mk('b',null,e.time),s);day.append(d)});
    if(!v.day.length&&!err&&p)day.append(mk('p',null,'Nothing is set for today.'));
    if(v.road.length)day.append(mk('p',null,'Down the road: '+v.road.map(r=>r.text).join('; ')+'.'));
    v.notes.forEach(t=>day.append(mk('p',null,t)))});
}
function openDay(on){$('#cal').classList.toggle('day',on);$('#cal .world').style.transform=on?'translate(-450.7px,-550.7px) scale(1.85)':'';$('#cal .back span').textContent=on?'the road':'the field';return on}
$('#scroll').onclick=()=>openDay(true);
const PICTURE=/^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+\/=]+$/;
function buildBody(){
  clearPages();const box=$('#health');box.append(mk('p','cap','reading the record'));
  readPage('health',(p,err)=>{const v=G.health(p,Date.now());box.textContent='';if(err||v.empty){box.append(mk('p','cap',err||v.empty));return}
    const sym=n=>{const i=mk('img');i.src='ink/assets/living/'+n+'.webp';i.alt='';return i};
    const part=(title,mark,rows,cap,week,reach)=>{const h=mk('h2');h.append(mk('span','ink',title),sym(mark));box.append(h);
      rows.forEach(r=>{const d=mk('div','row'),n=mk('span');n.append(mk('b',null,r.value),mk('small',null,r.mark));d.append(mk('span',null,r.label),n);if(r.label==='Pulse variation')d.append(sym('heart'));box.append(d)});
      box.append(mk('p','cap',cap));
      week.forEach((w,i)=>{const d=mk('div','bar');d.append(mk('span',null,w.day));if(w.part!=null){const s=mk('img');s.src='ink/assets/stroke'+(i%3+1)+'.webp';s.alt='';d.append(s);const px=Math.max(8,Math.round(w.part*reach))+'px';if(reduced)s.style.width=px;else setTimeout(()=>{s.style.width=px},500+i*160)}d.append(mk('em',null,w.text));d.lastChild.style.fontStyle='normal';box.append(d)})};
    part('Movement','foot',v.movement,'steps, seven days',v.steps,190);part('Rest and pulse','moon',v.rest,'sleep, seven nights',v.sleep,190);
    if(v.note)box.append(mk('p','cap',v.note))});
  readPage('health-picture',p=>{const src=p&&p.data&&p.data.src;if(typeof src==='string'&&PICTURE.test(src))$('#body .world>img.bg').src=src});
}
$$('#places .word').forEach(b=>b.onclick=()=>go({view:b.dataset.go,from:b.dataset.go==='cal'?[700,120]:[900,120]}));

/* ===================== the cards lying on the table in the field: one stack per deck, one card thick per card ===================== */
const deckImg=new Image(),sealImg=new Image();
const STK=[[112,766],[226,741],[338,768],[66,812]],SEALED=[214,812];
function drawStacks(){
  const cv=$('#stacks');if(!cv._r||!deckImg.complete||!deckImg.naturalWidth)return;
  const c=cv.getContext('2d'),r=cv._r;c.setTransform(r,0,0,r,0,-640*r);c.clearRect(0,640,560,260);
  const A=[36,-8.5],B=[16.5,9.5],quad=(x,y)=>{c.beginPath();c.moveTo(x-A[0]-B[0],y-A[1]-B[1]);c.lineTo(x+A[0]-B[0],y+A[1]-B[1]);c.lineTo(x+A[0]+B[0],y+A[1]+B[1]);c.lineTo(x-A[0]+B[0],y-A[1]+B[1]);c.closePath()};
  const shadow=(x,y)=>{c.save();c.translate(x+6,y+5);c.scale(1,.34);const g=c.createRadialGradient(0,0,6,0,0,60);g.addColorStop(0,inkA(.26));g.addColorStop(1,inkA(0));c.fillStyle=g;c.fillRect(-60,-60,120,120);c.restore()};
  const order=S.decks.map((d,i)=>[i,d.cards.length]).filter(q=>q[1]&&STK[q[0]]).sort((p,q)=>STK[p[0]][1]-STK[q[0]][1]);
  for(const [i,n] of order){const [x,y]=STK[i],h=M.fieldStack(n).h;shadow(x,y); // one layer per card; a tall pile gets thinner layers
    for(let k=0;k<n;k++){quad(x,y-k*h);c.fillStyle=k%2?'#e6dcc6':'#ece3cf';c.fill();c.strokeStyle=inkA(.34);c.lineWidth=.5;c.stroke()}
    const yy=y-(n-1)*h,w=deckImg.naturalWidth,hh=deckImg.naturalHeight;
    c.save();c.transform(A[0]*1.8/w,A[1]*1.8/w,B[0]*1.8/hh,B[1]*1.8/hh,x-(A[0]+B[0])*.9,yy-(A[1]+B[1])*.9);c.globalAlpha=.8;c.drawImage(deckImg,0,0);c.restore()}
  if(waiting()){ // the one card turned face up, sealed: something here needs me
    const [x,y]=SEALED;shadow(x,y);quad(x,y);c.fillStyle='#efe7d5';c.fill();c.strokeStyle=inkA(.4);c.lineWidth=.6;c.stroke();
    if(sealImg.complete&&sealImg.naturalWidth){const w=sealImg.naturalWidth;c.save();c.transform(A[0]*.5/w,A[1]*.5/w,B[0]*.9/w,B[1]*.9/w,x-(A[0]*.25+B[0]*.45),y-(A[1]*.25+B[1]*.45));c.drawImage(sealImg,0,0);c.restore()}}
}
deckImg.onload=sealImg.onload=drawStacks;deckImg.src='ink/assets/deckback.webp';sealImg.src='ink/assets/seal.webp';

/* ===================== field hotspots ===================== */
const TABLE_AT=[240,800];
function buildHots(){
  const box=$('#hots');box.innerHTML='';
  for(const f of FIGS){
    const a=agentOf(f.id),s=f.s,low=POSES[f.pose](0,newWorld(),{}),flat=!!low.flat,short=low.hip[1]>-20;
    const w=flat?84*s:46*s,h=flat?34*s:(short?52:80)*s,x=flat?f.x-(f.dir>0?26:58)*s:f.x-23*s,y=f.y-h+4;
    const b=document.createElement('button');b.className='hot';b.style.cssText=`left:${x}px;top:${y}px;width:${w}px;height:${h}px`;
    b.setAttribute('aria-label',a.name+', '+a.tag);
    const tg=document.createElement('div');tg.className='tag';tg.style.cssText=`left:${f.x}px;top:${y-(f.pose==='hammer'||f.pose==='caller'?22:8)}px`;
    const sm=document.createElement('small');sm.textContent=a.tag;tg.append(document.createTextNode(a.name),sm);
    const on=()=>{hotId=f.id;tg.classList.add('on')},off=()=>{if(hotId===f.id)hotId=null;tg.classList.remove('on')};
    b.onmouseenter=on;b.onfocus=on;b.onmouseleave=off;b.onblur=off;
    b.onclick=()=>{off();go({view:'person',id:f.id,from:[f.cx||f.x,f.y-30*s]})};
    f.el=b;f.tg=tg;box.append(b,tg);
  }
  const tb=document.createElement('button');tb.className='hot';tb.id='tablehot';
  tb.style.cssText='left:0;top:690px;width:516px;height:210px;clip-path:polygon(0 21%,33% 1%,100% 26%,100% 100%,0 100%)';
  const tt=document.createElement('div');tt.className='tag';tt.id='tabletag';tt.style.cssText='left:330px;top:690px';
  const on=()=>tt.classList.add('on'),off=()=>tt.classList.remove('on');
  tb.onmouseenter=on;tb.onfocus=on;tb.onmouseleave=off;tb.onblur=off;
  tb.onclick=()=>{off();go({view:'table',from:TABLE_AT})};
  box.append(tb,tt);
}
function waiting(){return F.waiting()}
function refreshField(){
  const n=waiting();
  $('#tabletag').innerHTML='The table<small>'+(n?n+(n===1?' card waits':' cards wait')+' for you':'nothing waits')+'</small>';
  $('#tablehot').setAttribute('aria-label','The table, '+n+' waiting');
  drawStacks();
}

/* ===================== the table ===================== */
const COLX=[246,622,998,1374],DECKY=10,ROWY=[176,411,646];
const cardEls=new Map();
const mk=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e};
function makeCard(card,seed){
  const el=document.createElement('button');el.className='card undealt';el.dataset.id=card.key;
  el.style.setProperty('--rot',((hash(seed,7)-.5)*1.5).toFixed(2)+'deg');
  const im=mk('img','face');im.src='ink/assets/cards/face-'+card.art+'.webp';im.alt='';
  const st=mk('img','stamp');st.src='ink/assets/seal.webp';st.alt='';
  el.append(im,mk('div','ttl',card.title),mk('p','txt',card.text),mk('span','num',String(card.days)),st);
  el.title=card.head;
  el.setAttribute('aria-label',card.title+'. '+card.head+'. Waiting '+card.days+(card.days===1?' day.':' days.'));
  el.onclick=()=>{if(!S.open)showCard(card.key)};
  return el;
}
const seedOf=key=>{let h=7;for(const ch of String(key))h=Math.imul(h^ch.charCodeAt(0),16777619)>>>0;return h%100000};
let COL=[];const colOf=di=>COL[di]==null?di:COL[di];
function buildTable(){
  const box=$('#decks');box.innerHTML='';cardEls.clear();
  // columns are settled once per visit, so a deck never jumps while cards are being decided
  COL=M.tableOrder(S.decks);
  S.decks.forEach((d,di)=>{
    const ci=colOf(di);
    const dk=document.createElement('div');dk.className='deck';dk.id='deck-'+d.id;dk.style.cssText=`left:${COLX[ci]-122}px;top:${DECKY}px`;
    const nm=document.createElement('div');nm.className='dname';nm.id='dname-'+d.id;nm.style.cssText=`left:${COLX[ci]+138}px;top:${DECKY+92}px`;
    box.append(dk,nm);
  });
  layoutTable(true);
}
function layoutTable(fresh){
  const box=$('#decks');let urgent=null;const shown=new Set();
  S.decks.forEach((d,di)=>{
    const ci=colOf(di);
    // the stack shows exactly the cards still face down: one layer for each
    const t=M.tableStack(d.cards.length),rest=t.layers,dk=$('#deck-'+d.id),h=t.h;
    dk.classList.toggle('empty',rest===0);
    let sh=[];for(let i=1;i<=rest;i++)sh.push(`0 ${(i*h-.6).toFixed(2)}px 0 ${i%2?'#e9dfc9':'#efe6d2'}`,`0 ${(i*h).toFixed(2)}px 0 rgba(${INK},.34)`);
    sh.push(`0 ${rest?8+rest*h:0}px 14px -9px rgba(${INK},.5)`);dk.style.boxShadow=sh.join(',');
    // a deck with nothing waiting carries its name inside its own empty outline; the others name themselves to the right
    const nm=$('#dname-'+d.id),bare=!d.cards.length;nm.classList.toggle('in',bare);
    nm.style.left=(bare?COLX[ci]-110:COLX[ci]+138)+'px';nm.style.top=(bare?DECKY+46:DECKY+92)+'px';
    nm.textContent=d.name;nm.append(mk('small',null,d.cards.length?d.cards.length+' waiting':'clear'));
    d.cards.forEach((card,ri)=>{
      if(ri>2)return;
      let el=cardEls.get(card.key);shown.add(card.key);
      if(!el){el=makeCard(card,seedOf(card.key));cardEls.set(card.key,el);box.append(el);
        el.style.left=(COLX[ci]-126)+'px';el.style.top=ROWY[ri]+'px';el.style.setProperty('--from',(DECKY-ROWY[ri]-40)+'px');
        const delay=fresh?520+ci*110+ri*190:240;setTimeout(()=>el.classList.remove('undealt'),delay);
      }else if(card.key!==S.open){el.style.left=(COLX[ci]-126)+'px';el.style.top=ROWY[ri]+'px'}
      if(!urgent||card.days>urgent.days)urgent=card;
    });
  });
  // a card that is no longer face up (decided here or elsewhere, or slid back into its deck) leaves the table
  for(const [key,el] of [...cardEls])if(!shown.has(key)){el.classList.add('gone');setTimeout(()=>el.remove(),900);cardEls.delete(key)}
  // one seal on the table: the card that has waited longest
  $$('.card .mark').forEach(m=>m.remove());
  if(urgent&&cardEls.get(urgent.key)){const m=new Image();m.src='ink/assets/seal.webp';m.className='mark';m.alt='Waited longest';cardEls.get(urgent.key).append(m)}
  $('#cleared').classList.toggle('on',waiting()===0);
  fitNames();
}
// deck names share one size, small enough that the longest stops short of the next deck (or the paper's edge)
function fitNames(){
  const els=$$('#table .dname');els.forEach(e=>e.style.fontSize='');let k=1;
  els.forEach((e,di)=>{const ci=colOf(di),room=e.classList.contains('in')?220:(ci<COLX.length-1?COLX[ci+1]-122:1600)-(COLX[ci]+138)-12;e.style.maxWidth='';const w=e.scrollWidth;e.style.maxWidth=room+'px';if(w>room)k=Math.min(k,room/w)});
  if(k<1)els.forEach(e=>e.style.fontSize=Math.max(11,Math.floor(16*k*10)/10)+'px');
}
function bringUp(id){const hit=M.find(S.decks,id);if(hit&&hit.i>2){hit.d.cards.splice(hit.i,1);hit.d.cards.unshift(hit.card)}}
function setLine(t){F.setLine(t)}
let noticeT=0;
function notice(t){const n=$('#notice');n.textContent=t;n.classList.add('on');clearTimeout(noticeT);noticeT=setTimeout(()=>n.classList.remove('on'),4200)}
function showCard(id){return F.show(id)}
// Draw the open card. False when the card is not on the table, so the flow does not count it as open.
function drawOpen(card){
  const el=cardEls.get(card.key);if(!el)return false;
  const by=M.preparedBy(card.source,S.agents);
  hist[hist.length-1].open=card.key;
  const sheet=$('#sheet');sheet.classList.remove('noting','busy','swap');
  const bx=$('.by',sheet);bx.textContent='Prepared by ';
  if(by.id){const b=mk('button',null,by.name);b.dataset.agent=by.id;bx.append(b)}else bx.append(document.createTextNode(by.name));
  bx.append(document.createTextNode(' · waiting '+card.days+(card.days===1?' day':' days')));
  const h2=$('h2',sheet);h2.textContent=card.head;h2.className=card.head.length>180?'longer':card.head.length>90?'long':'';
  const wk=$('.work',sheet);wk.textContent='';for(const p of M.sheet(card))wk.append(mk('p',p.k,p.text));wk.scrollTop=0;
  sheet.classList.toggle('batch',!!card.batch);
  const n=waiting();$('.left',sheet).textContent=n>1?(n-1)+' more after this':'the last one';
  $('.note input',sheet).value='';$('.note input',sheet).placeholder='a note for '+by.name.toLowerCase();
  const x=parseFloat(el.style.left)+126,y=parseFloat(el.style.top)+114,k=1.75;
  el.classList.remove('undealt');el.style.transform=`translate(${440-x}px,${440-y}px) scale(${k}) rotate(-1.2deg)`;
  el.classList.add('open');$('#table').classList.add('open');
  $('.stamp',el).classList.remove('down');
}
function closeCard(){F.close()}
function drawClose(id){
  const el=cardEls.get(id);if(el){el.classList.remove('open','hit');el.style.transform=''}
  if(hist.length)hist[hist.length-1].open=null;$('#table').classList.remove('open');$('#sheet').classList.remove('noting','busy');
}
// Deciding lives in flow.js; the card's way off the table is drawn here.
function decide(verb,note){return F.decide(verb,note)}
async function leave(card,verb){
  const el=cardEls.get(card.key);if(!el)return;
  if(verb==='approve'){
    $('.stamp',el).classList.add('down');await wait(170);el.classList.add('hit');await wait(950);
    el.style.transform+=' translateY(-34px)';el.classList.add('gone');
  }else if(verb==='back'){
    await wait(250);el.style.transform='translate(-420px,-380px) scale(.7) rotate(-16deg)';el.classList.add('gone');
  }else{
    el.style.transform=`translateY(${DECKY-parseFloat(el.style.top)}px) scale(.9)`;el.classList.add('gone');
  }
}
$('#sheet').addEventListener('click',e=>{
  const a=e.target.closest('[data-agent]');if(a){go({view:'person',id:a.dataset.agent});return}
  const b=e.target.closest('[data-do]');if(!b)return;
  if(b.dataset.do==='back'){$('#sheet').classList.add('noting');setLine('');setTimeout(()=>$('.note input').focus(),30)}
  else decide(b.dataset.do);
});
$('#sheet .note').addEventListener('submit',e=>{e.preventDefault();decide('back',$('.note input').value)});
$('#shade').onclick=()=>{if(!S.settling)closeCard()};

/* ===================== one person ===================== */
let who=null,PW=newWorld(),pf=null;
function blob(seed,kind){
  const R=rnd(seed),n=11,r0=8.2+R()*1.6;let pts=[];
  for(let i=0;i<n;i++){const a=i/n*6.283,r=r0*(1+(R()-.5)*.2);pts.push([14+Math.cos(a)*r,14+Math.sin(a)*r])}
  if(kind==='fail'){let d='';const st=1+(R()*3|0);for(let i=0;i<n-1;i++){const p=pts[(i+st)%n];d+=(i?'L':'M')+p[0].toFixed(1)+' '+p[1].toFixed(1)}
    return `<path d="${d}" fill="none" stroke="rgba(${INK},.5)" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>`}
  let d='M'+((pts[0][0]+pts[n-1][0])/2).toFixed(1)+' '+((pts[0][1]+pts[n-1][1])/2).toFixed(1);
  for(let i=0;i<n;i++){const p=pts[i],q=pts[(i+1)%n];d+=`Q${p[0].toFixed(1)} ${p[1].toFixed(1)} ${((p[0]+q[0])/2).toFixed(1)} ${((p[1]+q[1])/2).toFixed(1)}`}
  return `<path d="${d}Z" fill="rgba(${INK},${kind==='ok'?(.56+R()*.12).toFixed(2):(.2+R()*.06).toFixed(2)})"/>`;
}
const RUNWORD={ok:'clean',live:'still running',fail:'fell'},BLOB={ok:'ok',live:'part',fail:'fail'};
let runsSeq=0;
function fillPerson(a){
  const P=$('#person'),L=M.lines(a.row,Date.now());
  $('.plate span',P).textContent=a.name;$('.role',P).textContent=a.role;
  $('.l1 p',P).textContent=L.now;$('.l2 p',P).textContent=L.next;$('.l3 p',P).textContent=L.last;
  const nd=M.needsYou(a,allCards(),S.agents);
  P.classList.toggle('needs',nd.on);P.classList.toggle('watch',a.state==='watch');
  $('.seal small',P).textContent=nd.card?'one card waits for your seal':nd.on?'this one needs a look':'';
  $('.seal',P).onclick=()=>{if(nd.card)go({view:'table',open:nd.card.key})};
}
function drawDots(a,runs){
  const kinds=M.dots(runs),box=$('#person .dots');box.textContent='';
  kinds.forEach((k,i)=>{const sv=document.createElementNS('http://www.w3.org/2000/svg','svg');sv.setAttribute('viewBox','0 0 28 28');sv.style.setProperty('--i',i);
    sv.setAttribute('role','img');sv.setAttribute('aria-label','run '+(i+1)+' of '+kinds.length+': '+RUNWORD[k]);
    sv.innerHTML='<title>Run '+(i+1)+' of '+kinds.length+': '+RUNWORD[k]+'</title>'+blob(i*17+a.name.length*5+3,BLOB[k]);box.append(sv)});
  box.append(mk('em',null,M.dotsNote(kinds)));
}
function buildPerson(id){
  const a=agentOf(id),P=$('#person');if(!a)return;who=a;
  fillPerson(a);
  const pt=PORTRAITS[a.portrait]||PORTRAITS.traveller,im=$('.portrait',P);
  im.src='ink/assets/people/'+pt[0]+'.webp';im.style.cssText=`left:${pt[1]}px;top:${pt[2]}px;width:${pt[3]}px;height:${pt[4]}px`;
  $('.dots',P).textContent='';$('.dots',P).append(mk('em',null,'reading the record'));
  const seq=++runsSeq;
  S.api.runs(a.id).then(r=>{if(seq===runsSeq&&who&&who.id===a.id)drawDots(a,r)}).catch(()=>{if(seq===runsSeq){$('.dots',P).textContent='';$('.dots',P).append(mk('em',null,'the run record could not be read'))}});
  PW=newWorld();const f0=FIGS.find(f=>f.id===id);pf={...f0,x:0,y:0,s:1,a:f0.a<.6?.5:1,st:{},el:null};
  P.classList.remove('arrive');void P.offsetWidth;P.classList.add('arrive');
}
function drawPerson(t){
  if(!who||!pf)return;PW.now=t;const cv=$('#pfig'),c=cv.getContext('2d'),r=cv._r;c.setTransform(r,0,0,r,0,0);c.clearRect(0,0,380,340);
  const watch=who.state==='watch',k=watch?1.15:(pf.pose==='carry'?1.25:1.9);
  const ox=watch?86:(pf.pose==='hammer'?238:pf.pose==='fallen'?215:pf.pose==='sleep'?170:186),oy=watch?306:296;
  c.save();c.translate(ox,oy);c.scale(k,k);
  drawFigure(c,pf,t,PW,{solo:true,amp:.18});drawPuffs(c,PW,t);c.restore();
}

/* ===================== every motion, on one sheet ===================== */
let MF=null;
function buildMotions(){
  const names=Object.keys(POSES),cols=9,cw=1600/cols,box=$('#mcaps');box.innerHTML='';
  const kind=n=>Object.keys(KIND).find(k=>KIND[k].includes(n))||'';
  MF=names.map((n,i)=>{const mid=cw*(i%cols)+cw/2,y=250+Math.floor(i/cols)*265,nudge={hammer:22,fallen:-6,sleep:-6,carry:0,pace:0}[n];
    const cp=document.createElement('div');cp.className='cap';cp.style.cssText=`left:${mid}px;top:${y+18}px`;cp.innerHTML=n+'<b>'+kind(n)+'</b>';box.append(cp);
    return {pose:n,x:mid+(nudge===undefined?-14:nudge),y,dir:n==='hammer'||n==='hold'?-1:1,s:n==='carry'?1.05:1.45,a:1,seed:i+5,off:0,st:{},w:newWorld()}});
}
function drawMotions(t){
  const cv=$('#mfig'),c=cv.getContext('2d'),r=cv._r;c.setTransform(r,0,0,r,0,0);c.clearRect(0,0,1600,900);
  for(const f of MF){f.w.now=t;drawFigure(c,f,t,f.w,{solo:true});drawPuffs(c,f.w,t)}
}

/* ===================== moving between places ===================== */
const VIEWS={field:$('#field'),table:$('#table'),person:$('#person'),cal:$('#cal'),body:$('#body'),motions:$('#motions')};
const cam=$('#field .cam');
let hist=[{view:'field'}],busy=false,lastFrom=TABLE_AT;
function origin(p){cam.style.transformOrigin=p[0]+'px '+p[1]+'px'}
async function swap(to){
  const from=VIEWS[document.querySelector('.view.on').id];
  if(from===VIEWS.field&&to.from&&!reduced){lastFrom=to.from;origin(to.from);cam.classList.add('in')}
  $('#veil').classList.add('on');await wait(reduced?350:1000);
  closeCard();
  from.classList.remove('on');VIEWS[to.view].classList.add('on');
  if(to.view==='table'){if(to.open)bringUp(to.open);buildTable();setBack('table')}
  if(to.view==='person'){buildPerson(to.id);setBack('person')}
  if(to.view==='motions')buildMotions();
  if(to.view==='cal'){buildCal();setBack('cal');alive('cal').arrive()}
  if(to.view==='body'){buildBody();setBack('body');alive('body').arrive()}
  if(to.view==='field'){refreshField();if(!reduced){cam.classList.add('snap','in');void cam.offsetWidth;cam.classList.remove('snap');requestAnimationFrame(()=>cam.classList.remove('in'))}}
  else{cam.classList.add('snap');cam.classList.remove('in');void cam.offsetWidth;cam.classList.remove('snap')}
  await wait(80);$('#veil').classList.remove('on');
  if(to.view==='table'&&to.open)setTimeout(()=>showCard(to.open),1500);
  await wait(reduced?300:650);
}
async function go(to){
  if(busy)return;busy=true;
  if(to.view==='field')hist=[{view:'field'}];else hist.push(to);
  await swap(to);busy=false;
}
async function back(){
  if(busy)return;if(S.open){closeCard();return}
  if(VIEWS.cal.classList.contains('on')&&$('#cal').classList.contains('day')){openDay(false);return}
  if(hist.length<2)return;busy=true;hist.pop();const to=hist[hist.length-1];
  if(to.view==='field')origin(lastFrom);
  await swap({...to});busy=false;
}
function setBack(view){
  const prev=hist[hist.length-2];$('#'+view+' .back span').textContent=prev&&prev.view!=='field'?(prev.view==='table'?'the table':'back'):'the field';
}
$$('[data-back]').forEach(b=>b.onclick=back);
addEventListener('keydown',e=>{
  if(e.target.tagName==='INPUT'){if(e.key==='Escape'){$('#sheet').classList.remove('noting');setLine('')}return}
  if(e.key==='Escape')back();
  if(e.key==='m'||e.key==='M'){if(VIEWS.motions.classList.contains('on'))back();else if(VIEWS.field.classList.contains('on'))go({view:'motions'})}
});

/* ===================== the clock ===================== */
let mx=0,my=0,px=0,py=0,last=performance.now();
addEventListener('mousemove',e=>{mx=(e.clientX/innerWidth-.5)*2;my=(e.clientY/innerHeight-.5)*2});
const par=$('#field .par'),mistEl=$('#mist');
let ptr=null,stirred=0;
const VIEW=()=>['field','cal','body'].find(n=>VIEWS[n].classList.contains('on'));
const inPainting=e=>{const r=stage.getBoundingClientRect();return [(e.clientX-r.left)/SCALE,(e.clientY-r.top)/SCALE]};
stage.addEventListener('pointermove',e=>{ptr=inPainting(e);const n=VIEW();if(n&&!held&&!busy&&LIFE[n])LIFE[n].near(ptr)});
stage.addEventListener('pointerleave',()=>{ptr=null});
stage.addEventListener('pointerdown',e=>{const n=VIEW();if(!n||held||busy||e.target.closest('button,a,#day'))return;alive(n).startle(inPainting(e))});
function frame(now){
  const t=now/1000,dt=Math.min(.05,(now-last)/1000);last=now;const n=VIEW();
  if(n){
    // With reduced motion each painting is drawn once and then holds still.
    const life=alive(n),step=held?0:reduced?(life.drawn?0:.09):dt;life.drawn=true;
    if(!reduced&&!held){px+=(mx-px)*.04;py+=(my-py)*.04}
    const shift=(k,j2)=>`translate(${(-px*k).toFixed(2)}px,${(-py*j2).toFixed(2)}px)`;
    if(n==='field'){if(!reduced){par.style.transform=shift(7,4)+' scale(1.022)';mistEl.style.transform=shift(9,3)}if(!held||!stirred){drawField(t);stirred=1}}
    life.step(held?life.t||t:t,step,held?null:ptr);if(!held)life.t=t;
    if(n==='cal')$('#scroll').style.transform='rotate('+(-6*life.air.lean(life.time(),423,3.3,2.6,.06)/560).toFixed(5)+'rad)';
  }else if(VIEWS.person.classList.contains('on'))drawPerson(t);
  else if(VIEWS.motions.classList.contains('on')&&MF)drawMotions(t);
  requestAnimationFrame(frame);
}
addEventListener('resize',fit);
fit();buildHots();refreshField();requestAnimationFrame(frame);

/* ===================== the data: read, refresh and decide live in flow.js ===================== */
function showState(text,again){
  const s=$('#state');s.textContent='';s.append(mk('p',null,text));
  if(again){const b=mk('button','act s1','Try again');b.append(mk('i'));b.onclick=()=>location.reload();s.append(b)}
  s.classList.add('on');
}
/* Signed out, or not the owner: the paper, one quiet line and one action (issue #172). The line is the page's own
   caption (.fine, as the sample note) and the action its own (.act, as Try again); nothing new is drawn. The
   "denied" words are the old page's, from beside hq/auth.js. */
const SIGNIN_LINE={signin:'Personal HQ. Sign in to walk out to the field.',denied:'This page belongs to one person, and that account is not it. You have been signed out.'};
function showSignIn(view,client){
  clearPages();   // nothing private stays on the page once signed out
  const s=$('#state');s.textContent='';
  const b=mk('button','act s1','Sign in with Google');b.append(mk('i'));
  b.onclick=()=>window.HQInkStore.signIn(client,location).catch(e=>showState('Could not sign in: '+((e&&e.message)||e),true));
  s.append(b,mk('p','fine on',SIGNIN_LINE[view]||SIGNIN_LINE.signin));
  s.classList.add('on');$('#demo').classList.remove('on');$('#stale').classList.remove('on');
}
// deep links, mostly for checking: ?motions  ?view=table  ?view=table&open=<card id>  ?view=person&id=<agent name>
function deepLinks(){
  const q=new URLSearchParams(location.search),v=q.get('view');
  if(q.has('motions'))go({view:'motions'});
  else if(v==='table')go({view:'table',open:q.get('open')||undefined});
  else if(v==='cal'||v==='body')go({view:v});
  else if(v==='person'&&agentOf(q.get('id')))go({view:'person',id:q.get('id')});
}
(function boot(){
  // The app's service worker (scope /hq/): network first, the cache only when offline, and the two push messages.
  if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js',{scope:'/hq/'}).catch(()=>{});
  const host=location.hostname,local=/^(localhost|127\.0\.0\.1|\[::1\])$/.test(host)||/\.localhost$/.test(host);
  let client=null;
  // Google sends the sign-in back here with ?code=; detectSessionInUrl trades it for a session before the gate reads it.
  if(window.supabase&&window.HQ_CONFIG)client=window.supabase.createClient(window.HQ_CONFIG.url,window.HQ_CONFIG.key,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,flowType:'pkce'}});
  showState('Walking out to the field.');
  // A failed first load says so and tries again on the next poll (flow.js, F-034).
  F.boot({client,local,search:location.search,demo:window.HQInkDemo&&window.HQInkDemo.api(),
    signin:view=>showSignIn(view,client),
    fail:msg=>showState('Could not load HQ: '+msg,true),
    started:deepLinks});
  // Signing out (here, or in another tab) returns to the sign-in line; signing in elsewhere loads the field.
  if(client)client.auth.onAuthStateChange(ev=>{F.auth(ev)});
})();
