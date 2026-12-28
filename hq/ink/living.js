/* HQ ink view: the living parts of the paintings (D-101): mist, wind, birds, animals. Everything drawn here is a
   painted piece or the painting's own pixels, moved; nothing is invented by code. It knows nothing of cards or agents.
   How it moves and why is in docs/hq/DECISIONS.md: stillness by default, gusts that pass, poses held. */
window.HQInkLiving=(()=>{
const AT='ink/assets/living/', D={birds:AT+'birds.webp',ripple:AT+'ripple.webp',rippleM:{"w": 669, "h": 109, "n": 3},
  birdA:[{"body": [147.6, 126.0], "feet": [149.8, 187.0]}, {"body": [145.5, 123.5], "feet": [143, 171.0]}, {"body": [130.8, 131.3], "feet": [100.9, 253.0]}, {"body": [139.6, 121.9], "feet": [122.4, 166.0]}, {"body": [129.5, 113.3], "feet": [151.6, 199.0]}, {"body": [125.5, 142.2], "feet": [134.2, 205.0]}, {"body": [113.1, 145.3], "feet": [164, 222]}, {"body": [134.5, 120.2], "feet": [130, 186.0]}, {"body": [140.2, 137.0], "feet": [144, 196.0]}, {"body": [140.8, 123.9], "feet": [146, 193.0]}, {"body": [139.9, 126.3], "feet": [137, 197.0]}, {"body": [136.3, 129.9], "feet": [126, 177.0]}, {"body": [127.2, 135.6], "feet": [140.9, 203.0]}, {"body": [141.1, 125.6], "feet": [139.3, 157.0]}]};
const rnd=(a,b)=>a+Math.random()*(b-a), lerp=(a,b,t)=>a+(b-a)*t, clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
/* ---------- mist: soft banks cut from the painting's own bare paper, always drifting ---------- */
function Mist(cv,img,src,bands){
  const c=cv.getContext('2d'); cv.width=800; cv.height=450;
  const sp=document.createElement('canvas'); sp.width=sp.height=256; let ready=false;
  const B=[]; bands.forEach(b=>{for(let i=0;i<b.n;i++)B.push({x:rnd(-300,1900),y:rnd(b.y0,b.y1),r:rnd(b.r0,b.r1),a:rnd(b.a0,b.a1),v:rnd(5,13),ph:rnd(0,7),sq:rnd(.34,.56)})});
  function cut(){const s=sp.getContext('2d'); s.drawImage(img,src[0],src[1],src[2],src[2],0,0,256,256);
    const g=s.createRadialGradient(128,128,0,128,128,128); g.addColorStop(0,'rgba(0,0,0,1)'); g.addColorStop(.35,'rgba(0,0,0,.62)'); g.addColorStop(.7,'rgba(0,0,0,.17)'); g.addColorStop(1,'rgba(0,0,0,0)');
    s.globalCompositeOperation='destination-in'; s.fillStyle=g; s.fillRect(0,0,256,256); ready=true}
  img.complete&&img.naturalWidth?cut():img.addEventListener('load',cut);
  return {cv, draw(t,dt,thick,gust){ if(!ready) return; c.setTransform(.5,0,0,.5,0,0); c.clearRect(0,0,1600,900);
    for(const b of B){ b.x+=b.v*dt*(1+3.2*(gust?gust(b.x):0)); if(b.x-b.r>1700) b.x=-b.r-60;   // the gust hurries the mist along
      c.globalAlpha=clamp(b.a*(.72+.28*Math.sin(t*.21+b.ph))*thick,0,1); const h=b.r*b.sq;
      c.drawImage(sp,b.x-b.r,b.y-h+Math.sin(t*.13+b.ph)*8,b.r*2,h*2) } c.globalAlpha=1 }};
}

/* ---------- wind: a gust crosses the painting, the trees lean in turn, then everything settles back to stillness ---------- */
function Wind(art,img,regs){
  const cv=document.createElement('canvas'); cv.className='trees'; cv.width=1600; cv.height=900; art.insertBefore(cv,img.nextSibling); const c=cv.getContext('2d'); let R=null;
  function build(){ R=regs.map(([kind,x,y,w,h,amp])=>{ const src=document.createElement('canvas'), buf=document.createElement('canvas'), mask=document.createElement('canvas');
      for(const k of [src,buf,mask]){ k.width=w; k.height=h }
      src.getContext('2d').drawImage(img,x,y,w,h,0,0,w,h);
      const m=mask.getContext('2d'), fx=Math.min(28,w*.2)/w, fy=Math.min(28,h*.2)/h; let g=m.createLinearGradient(0,0,w,0);
      g.addColorStop(0,'rgba(0,0,0,0)'); g.addColorStop(fx,'#000'); g.addColorStop(1-fx,'#000'); g.addColorStop(1,'rgba(0,0,0,0)'); m.fillStyle=g; m.fillRect(0,0,w,h);
      m.globalCompositeOperation='destination-in'; g=m.createLinearGradient(0,0,0,h);
      g.addColorStop(0,'rgba(0,0,0,0)'); g.addColorStop(fy,'#000'); g.addColorStop(1-fy,'#000'); g.addColorStop(1,'rgba(0,0,0,0)'); m.fillStyle=g; m.fillRect(0,0,w,h);
      // a tall pine rocks slowly and long, grass quickly and briefly, a hung scroll swings longest
      const per=kind==='tree'?1.5+h/150:kind==='hang'?3.3:1.9, damp=kind==='tree'?.8+h/300:kind==='hang'?2.6:1.1, lag=kind==='tree'?.22:.11;
      return {kind,x,y,w,h,amp,src,buf,mask,per,damp,lag,pk:null} }) }
  img.complete&&img.naturalWidth?build():img.addEventListener('load',build);
  const RISE=.42, gusts=[]; let next=1.8;
  // the push comes fast, holds, then lets go: a rocking that dies away
  function env(tau,hold,per,damp){ if(tau<=0) return 0; if(tau<RISE){ const u=tau/RISE; return 1-Math.pow(1-u,3) } if(tau<RISE+hold) return 1; const r=tau-RISE-hold; return Math.exp(-r/damp)*Math.cos(2*Math.PI*r/per) }
  function lean(t,x,per,damp,lag){ let v=0; for(const g of gusts) v+=g.s*env(t-g.t0-x/g.v-lag,g.hold,per,damp); return v }
  function push(t,x){ let v=0; for(const g of gusts){ const tau=t-g.t0-x/g.v; if(tau>0&&tau<RISE+g.hold) v=Math.max(v,g.s*Math.min(1,tau/RISE)) } return v }   // is the wind on this spot right now
  return {lean, push,
    arrive(t){ next=t+rnd(1.5,2.2) },                       // stillness first, then the first gust
    poke(t,x,y,s){ if(R) for(const r of R) if(x>r.x&&x<r.x+r.w&&y>r.y-14&&y<r.y+r.h+14) r.pk={t0:t,s} },   // something landed here
    tick(t){ if(t>next){ const soft=Math.random()<.28; gusts.push({t0:t,v:rnd(340,500),s:soft?rnd(.3,.5):rnd(.8,1.25),hold:rnd(.7,1.9)}); next=t+rnd(13,28) }
      while(gusts.length&&t-gusts[0].t0>20) gusts.shift() },
    draw(t){ if(!R) return; c.clearRect(0,0,1600,900);
      for(const r of R){ const cx=r.x+r.w/2, base=lean(t,cx,r.per,r.damp,0), top=lean(t,cx,r.per,r.damp,r.lag), on=push(t,cx);
        let pk=0; if(r.pk){ const a=t-r.pk.t0; pk=a>4?0:-r.pk.s*Math.exp(-a/.7)*Math.cos(2*Math.PI*a/.9); if(a>4) r.pk=null }
        if((Math.abs(base)+Math.abs(top)+Math.abs(pk))*r.amp<.14&&on<.01) continue;                                  // perfectly still: leave the painting alone
        const b=r.buf.getContext('2d'), H=4; b.globalCompositeOperation='source-over'; b.clearRect(0,0,r.w,r.h);
        for(let y=0;y<r.h;y+=H){ const v=(y+H/2)/r.h, p=r.kind==='tree'?Math.pow(1-v,1.5):r.kind==='hang'?v:Math.sin(Math.PI*v);   // rooted below, hung from above, or a bough that stirs
          const l=lerp(base,top,p);                                                                        // the crown follows a moment after the trunk
          b.drawImage(r.src,0,y,r.w,H, r.amp*p*(l+pk+.07*on*Math.sin(t*9+y*.11)), y, r.w, H) }
        b.globalCompositeOperation='destination-in'; b.drawImage(r.mask,0,0); c.drawImage(r.buf,r.x,r.y) } }};
}

/* ---------- birds: twelve painted poses, and each bird its own creature ---------- */
const CELL=260, STAND=0, CROUCH=1, UP=2, LEVEL=3, DOWN=4, GLIDE=5, FLARE=6, HALF=7, PECK=8, PREEN=9, ALERT=10, FLUFF=11, TAILUP=12, DIP=13, FLAP=[UP,LEVEL,DOWN,LEVEL];
function Flock(art,spots){
  const A=D.birdA, pickW=w=>{ let r=Math.random()*Object.values(w).reduce((p,c)=>p+c,0); for(const k in w){ if((r-=w[k])<0) return k } return 'peck' };
  const birds=spots.map(s=>{ const el=document.createElement('div'); el.className='bird'; el.style.backgroundImage='url('+D.birds+')'; art.appendChild(el);
    const shy=Math.random(), room=s[4]==null?45:s[4];
    return {el, ox:s[0], oy:s[1], hx:s[0], hy:s[1], x:s[0], y:s[1], room, k:s[2]/CELL*rnd(.84,1.18), dir:s[3]||1, tone:rnd(.68,1),
      shy,                              // 0 is bold, 1 is nervous
      speed:rnd(210,330), hz:rnd(8.5,13), bounds:Math.random()<.5, curl:rnd(-.55,.55), ph:rnd(0,3),
      bobber:Math.random()<.6, habit:{bob:rnd(.2,1.2), peck:rnd(1,4), preen:rnd(.3,2), look:rnd(.4,1.8), turn:rnd(.4,1.4), hop:rnd(.5,2.5), flit:room>=40?rnd(.12,.6):0, fluff:shy<.55?rnd(.2,1.3):0},
      mode:'idle', f:STAND, t:0, next:rnd(3,22), seed:Math.floor(rnd(0,6)), blown:false, burst:1, n:0, a:1, z:1, g:1, vx:0, vy:0, th:[0,0], from:[0,0], to:[0,0], far:4.5}});
  const grounded=b=>b.mode==='idle'||b.mode==='bob'||b.mode==='peck'||b.mode==='preen'||b.mode==='look'||b.mode==='fluff'||b.mode==='hop'||b.mode==='tuck';
  const go=(b,mode,n)=>{ b.mode=mode; b.t=0; if(n!=null) b.n=n };
  const idle=b=>{ go(b,'idle'); b.next=rnd(5,24) };
  let quiet=0, tickN=0, acc=0, draw=true, air=null, now=0;
  function act(b){ const k=pickW(b.habit);
    if(k==='peck') go(b,'peck',2+Math.floor(Math.random()*4)); else if(k==='bob') go(b,'bob',2+Math.floor(Math.random()*3)); else if(k==='preen') go(b,'preen',rnd(1.1,2.8)); else if(k==='look') go(b,'look',rnd(.7,1.8));
    else if(k==='fluff') go(b,'fluff',rnd(4,10)); else if(k==='turn'){ b.dir=-b.dir; idle(b) }
    else if(k==='hop'){ const d=rnd(7,20)*(Math.random()<.75?b.dir:-b.dir), tx=clamp(b.x+d,b.ox-b.room,b.ox+b.room); b.dir=tx<b.x?-1:1; b.from=[b.x,b.y]; b.to=[tx,b.oy+rnd(-2,2)]; go(b,'hop') }
    else flit(b,clamp(b.x+rnd(60,150)*(Math.random()<.5?-1:1),b.ox-b.room*3,b.ox+b.room*3)) }
  // a short low flight to a new place nearby
  function flit(b,tx){ b.from=[b.x,b.y]; b.to=[tx,b.oy+rnd(-4,4)]; b.dir=tx<b.x?-1:1; go(b,'flit',clamp(Math.abs(tx-b.x)/b.speed*1.5+.35,.55,1.3)) }
  const wing=b=>b.k*CELL>44?[UP,LEVEL,DOWN][(tickN+b.seed)%3]:[UP,DOWN][(tickN+b.seed)%2];   // near birds get three wing pictures, far ones two
  function launch(b){ let ax=b.x-b.th[0], ay=b.y-b.th[1]; const d=Math.hypot(ax,ay)||1; ax/=d; ay/=d; const tw=rnd(-.5,.5);
    b.vx=(ax*Math.cos(tw)-ay*Math.sin(tw))*b.speed; b.vy=(ax*Math.sin(tw)+ay*Math.cos(tw))*b.speed*.5-rnd(170,260); b.dir=b.vx<0?-1:1; b.far=rnd(3.4,5.6); b.burst=1.9; go(b,'flee') }
  function startle(b,px,py,q){ b.th=[px,py];
    if(b.shy<.38&&q>.5){ // a bold bird at a distance only looks up, then moves off a little way
      go(b,'look',rnd(.5,1.2)); b.after=()=>{ if(b.room>=40) flit(b,clamp(b.x+(b.x<px?-1:1)*rnd(70,150),b.ox-b.room*3,b.ox+b.room*3)); else idle(b) } }
    else go(b,'wary',q*.22+(1-b.shy)*rnd(.04,.42)+(b.f===FLUFF?.25:0)) }
  function scare(px,py,R){ let any=false; for(const b of birds){ if(!grounded(b)) continue; const d=Math.hypot(b.x-px,b.y-py); if(d<R){ startle(b,px,py,d/R); any=true } } return any }
  function step(b,dt,ptr){ b.t+=dt; const m=b.mode;
    if(m==='idle'){ b.f=STAND; b.g=1; b.next-=dt; if(b.next<0){ if(quiet>0) b.next=rnd(.5,2.5); else { act(b); quiet=rnd(1.2,3.2) } } }
    else if(m==='peck'){ const p=Math.floor(b.t/.17); b.f=p%2?STAND:PECK; if(p>=b.n*2) idle(b) }
    else if(m==='bob'){ const p=Math.floor(b.t/.15); b.f=p%2?STAND:TAILUP; if(p>=b.n*2) idle(b) }
    else if(m==='preen'){ b.f=PREEN; if(b.t>b.n) idle(b) }
    else if(m==='fluff'){ b.f=FLUFF; if(b.t>b.n) idle(b) }
    else if(m==='look'){ b.f=ALERT; if(b.t>b.n){ const f=b.after; b.after=null; f?f():idle(b) } }
    else if(m==='hop'){ const u=b.t/.3; if(u>=1){ b.x=b.to[0]; b.y=b.to[1]; b.hx=b.x; b.hy=b.y; idle(b); b.next=rnd(.3,3) } else { b.x=lerp(b.from[0],b.to[0],u); b.y=lerp(b.from[1],b.to[1],u)-Math.sin(Math.PI*u)*7*b.k*4; b.f=u<.2||u>.82?CROUCH:STAND } }
    else if(m==='wary'){ b.f=b.t<0?b.f:ALERT; if(b.t>b.n) go(b,'spring') }
    else if(m==='spring'){ b.f=CROUCH; b.g=1; if(b.t>.2) launch(b) }
    else if(m==='flee'){ b.g=Math.max(0,b.g-dt*7);
      let dx=(b.vx<0?-1:1)*b.speed*.78, dy=-150; if(ptr){ const ex=b.x-ptr[0], ey=b.y-ptr[1], d=Math.hypot(ex,ey); if(d<300){ dx+=ex/d*260; dy+=ey/d*260 } }
      const cs=Math.cos(b.curl*dt), sn=Math.sin(b.curl*dt), vx=b.vx*cs-b.vy*sn, vy=b.vx*sn+b.vy*cs; b.vx=vx; b.vy=vy;          // each bird banks its own way
      const beat=!b.bounds||((b.t+b.ph)%.66)<.4;                                                                             // some flap steadily, some in bursts with a dip between
      const kick=1+(b.burst-1)*Math.exp(-b.t/.22); b.vx+=(dx-b.vx)*dt*1.1; b.vy+=beat?(dy-b.vy)*dt*1.3:150*dt; b.x+=b.vx*dt*kick; b.y+=b.vy*dt*kick; b.dir=b.vx<0?-1:1;
      b.f=beat?wing(b):GLIDE; b.z=lerp(1,.42,clamp(b.t/b.far,0,1)); b.a=1-clamp((b.t-b.far*.55)/(b.far*.45),0,1);
      if(b.t>b.far){ go(b,'gone',lerp(6,22,b.shy)+rnd(0,6)) } }
    else if(m==='gone'){ b.a=0; if(b.t>b.n){ const side=Math.random()<.5?-1:1; b.hx=clamp(b.ox+rnd(-b.room,b.room),b.ox-b.room,b.ox+b.room); b.hy=b.oy+rnd(-2,2);
        b.x=b.hx+side*rnd(360,560); b.y=b.hy-rnd(220,360); b.vx=-side*140; b.vy=70; b.z=.45; b.g=0; go(b,'back') } }
    else if(m==='back'){ const tx=b.hx, ty=b.hy-34*b.k*4, ex=tx-b.x, ey=ty-b.y, d=Math.hypot(ex,ey)||1, sp=Math.min(b.speed*.8,d*1.5+34);
      b.vx+=(ex/d*sp-b.vx)*dt*2.4; b.vy+=(ey/d*sp-b.vy)*dt*2.4; b.x+=b.vx*dt; b.y+=b.vy*dt; b.dir=b.vx<0?-1:1;
      b.f=d<130?GLIDE:wing(b); b.a=clamp(b.t/1.3,0,1); b.z=lerp(b.z,1,dt*1.3);
      if(d<16){ b.from=[b.x,b.y]; b.to=[b.hx,b.hy]; go(b,'flare') } }
    else if(m==='flit'){ const u=b.t/b.n; if(u>=.8){ b.to=[b.to[0],b.to[1]]; b.from=[b.x,b.y]; b.hx=b.to[0]; b.hy=b.to[1]; go(b,'flare') }
      else { const e=u/.8, h=26+Math.abs(b.to[0]-b.from[0])*.22; b.x=lerp(b.from[0],b.to[0],e*.92); b.y=lerp(b.from[1],b.to[1],e)-Math.sin(Math.PI*Math.min(1,e*1.08))*h-10*e*(1-e);
        b.g=Math.max(0,b.g-dt*7); b.f=u<.14?CROUCH:u>.66?GLIDE:wing(b) } }
    else if(m==='flare'){ // wings thrown up to brake, feet reaching for the ground
      const u=clamp(b.t/.26,0,1), e=1-(1-u)*(1-u); b.x=lerp(b.from[0],b.to[0],e); b.y=lerp(b.from[1],b.to[1],e); b.f=FLARE; b.g=e; b.a=1; b.z=lerp(b.z,1,.3); if(u>=1){ b.z=1; go(b,'tuck'); if(air) air.poke(now,b.x,b.y,.7) } }
    else if(m==='tuck'){ // wings half open, then folded away
      b.g=1; b.f=b.t<.17?HALF:b.t<.34?DIP:b.t<.5?STAND:b.bobber&&(b.t<.64||(b.t>.78&&b.t<.92))?TAILUP:STAND;   // the weight comes down, then the tail bobs
      if(b.t>(b.bobber?1.05:.6)){ if(b.shy>.55) go(b,'look',rnd(.5,1.1)); else { idle(b); b.next=rnd(4,12) } } }
    if(!draw) return;
    const f=b.f, an=[lerp(A[f].body[0],A[f].feet[0],b.g), lerp(A[f].body[1],A[f].feet[1],b.g)], s=b.k*b.z, sc=s*CELL/60;
    b.el.style.backgroundPosition=(-f*60)+'px 0'; b.el.style.opacity=(b.a*b.tone).toFixed(3);
    b.el.style.transform=b.dir<0 ? 'translate('+(b.x+an[0]*s).toFixed(1)+'px,'+(b.y-an[1]*s).toFixed(1)+'px) scale('+(-sc).toFixed(4)+','+sc.toFixed(4)+')'
                                 : 'translate('+(b.x-an[0]*s).toFixed(1)+'px,'+(b.y-an[1]*s).toFixed(1)+'px) scale('+sc.toFixed(4)+')';
  }
  return {birds, scare, grounded,
    glance(x,y,R){ for(const b of birds) if(b.mode==='idle'&&Math.hypot(b.x-x,b.y-y)<R){ go(b,'look',rnd(.6,1.5)); b.t=-rnd(0,.3) } },
    step(dt,ptr,wind,t){ air=wind; now=t; quiet-=dt; acc+=dt; draw=acc>=1/12; if(draw){ acc%=1/12; tickN++ }
      for(const b of birds){ const was=b.mode;
        // when the gust reaches a bird it hunkers down, or looks up, or is blown a little way along
        if(wind){ const p=wind.push(t,b.x); if(p>.55&&!b.blown){ b.blown=true; if(b.mode==='idle'||b.mode==='peck'||b.mode==='preen'){ const r=Math.random();
              if(r<.3) go(b,'fluff',rnd(1.6,3)); else if(r<.4&&b.room>=40) flit(b,clamp(b.x+rnd(40,110),b.ox-b.room*3,b.ox+b.room*3)); else if(r<.58) go(b,'look',rnd(.7,1.4)) } } else if(p<.05) b.blown=false }
        step(b,dt,ptr);
        if(was==='spring'&&b.mode==='flee') for(const o of birds) if(o!==b&&grounded(o)&&Math.hypot(o.x-b.x,o.y-b.y)<160)   // one going up sets off the nervous ones beside it
          { o.th=[b.x,b.y+40]; if(o.shy>.3) go(o,'wary',rnd(.08,.5)); else go(o,'look',rnd(.6,1.4)) } } },
    near(px,py){ for(const b of birds) if(grounded(b)&&Math.hypot(b.x-px,b.y-py)<44+b.shy*52) return true; return false }};
}

/* ---------- animals: long stillness, then one clear change of pose. Where in-between pictures exist the change travels through them. ---------- */
function Animal(art,strip,C,n,x,y,size,poses,alert,gustLook,opt){
  opt=opt||{};
  const els=[0,1].map(()=>{const e=document.createElement('div'); e.className='animal'; e.style.backgroundImage='url('+strip+')'; e.style.backgroundSize=(n*100)+'% 100%';
    e.style.transform='translate('+(x-size/2).toFixed(1)+'px,'+(y-size*(C-16)/C).toFixed(1)+'px) scale('+(size/60).toFixed(4)+')'; art.appendChild(e); return e});
  let cur=0, pose=-1, hold=0, wary=false, blown=false, queue=[], flick=rnd(5,16); const me={x,y:y-size*.4,onPose:null};
  // a cut for travelling through in-betweens, a quick three-step dissolve otherwise
  function set(i,cut){ if(i===pose) return; pose=i; cur=1-cur; const a=els[cur], b=els[1-cur]; a.style.transitionDuration=b.style.transitionDuration=cut?'0s':'.25s';
    a.style.backgroundPosition=(-i*60)+'px 0'; a.classList.add('on'); b.classList.remove('on'); if(me.onPose) me.onPose(i) }
  function pick(){ let r=Math.random()*poses.reduce((p,c)=>p+c.w,0); for(let i=0;i<poses.length;i++){ if((r-=poses[i].w)<0) return i } return 0 }
  function travel(to,stay){ const mid=opt.via?opt.via(pose,to):[]; queue=mid.map(p=>[p,.15,true]).concat([[to,stay,mid.length>0]]) }
  function next(){ const q=queue.shift(); set(q[0],q[2]); hold=q[1] }
  { const p=pick(); set(p,true); hold=rnd(poses[p].hold[0],poses[p].hold[1])*rnd(.3,1) }
  me.startle=()=>{ if(wary) return; wary=true; const stay=rnd(2.5,5);
    if(pose===alert&&opt.ear!=null) queue=[[opt.ear,.22,true],[alert,stay,true]];           // the ears turn first
    else { travel(alert,stay); if(opt.ear!=null) queue.splice(queue.length-1,0,[opt.ear,.2,true]) }
    hold=0 };
  me.step=(dt,ptr,air,t)=>{
    if(ptr&&Math.hypot(ptr[0]-x,ptr[1]-me.y)<110) me.startle();
    const p=air.push(t,x); if(p>.6&&!blown){ blown=true; if(Math.random()<gustLook) me.startle() } else if(p<.05) blown=false;
    hold-=dt;
    if(hold<=0){ if(queue.length){ next(); if(!queue.length&&wary){ wary=false } return }
      const was=poses[pose]; let n2=was&&was.then!=null?was.then:pick(); if(n2===pose) n2=(n2+1)%poses.length; travel(n2,rnd(poses[n2].hold[0],poses[n2].hold[1])); next(); return }
    // small living touches while it stands: an ear turns, the tail flicks twice
    if(opt.flicks&&!queue.length&&pose===alert&&hold>1.2){ flick-=dt; if(flick<0){ flick=rnd(6,18); const f=opt.flicks[Math.floor(Math.random()*opt.flicks.length)], rest=hold; queue=f.map(s=>[s[0],s[1],true]).concat([[alert,rest,true]]); hold=0 } } };
  return me;
}

/* ---------- a ripple: three painted rings, one after another, then gone ---------- */
function Ripple(art,x,y,w){
  const R=D.rippleM, h=w*R.h/R.w, el=document.createElement('div'); el.className='animal'; el.style.cssText+=';width:'+w+'px;height:'+h+'px;background-size:300% 100%;transition:opacity .2s steps(2,end)';
  el.style.backgroundImage='url('+D.ripple+')'; el.style.transform='translate('+(x-w/2)+'px,'+(y-h/2)+'px)'; art.appendChild(el); let t=-1;
  return {start(){ t=0 }, step(dt){ if(t<0) return; t+=dt; const i=t<.14?-1:t<.4?0:t<.75?1:t<1.3?2:-2;
      if(i===-2){ t=-1; el.classList.remove('on'); return } if(i<0) return; el.style.backgroundPosition=(-i*w)+'px 0'; el.style.opacity=''; el.classList.add('on'); if(i===2) el.style.opacity=.55 }};
}

/* ---------- far birds: two strokes that flicker, crossing the top of the sheet once in a long while ---------- */
function Far(art){
  const bs=[0,1,2].map(i=>{ const el=document.createElement('div'); el.className='bird'; el.style.backgroundImage='url('+D.birds+')'; el.style.opacity=0; art.appendChild(el); return {el,dx:-i*rnd(26,44),dy:i*rnd(-9,12)} });
  let wait=rnd(14,30), x=-80, y=150, v=0, n=0, acc=0;
  return {step(dt){ if(v===0){ wait-=dt; if(wait<0){ v=rnd(30,44); x=-90; y=rnd(90,210); n=0 } return }
      x+=v*dt; y-=3*dt; acc+=dt; if(acc<1/8) return; acc%=1/8; n++;                           // drawn on threes: eight pictures a second
      const s=13/CELL, sc=s*CELL/60; for(const b of bs){ const f=(n+bs.indexOf(b))%2?UP:DOWN;
        b.el.style.backgroundPosition=(-f*60)+'px 0'; b.el.style.opacity=(.5*clamp(Math.min(x+90,1690-x)/160,0,1)).toFixed(2);
        b.el.style.transform='translate('+(x+b.dx).toFixed(1)+'px,'+(y+b.dy).toFixed(1)+'px) scale('+sc.toFixed(4)+')' }
      if(x>1700){ v=0; wait=rnd(45,100); for(const b of bs) b.el.style.opacity=0 } }};
}


/* Everything alive in one painting. cfg: mist, wind, spots (birds), beasts, far, ripple. */
function mount(art,img,mistCv,cfg){
  const air=Wind(art,img,cfg.wind||[]);
  const beasts=(cfg.beasts||[]).map(a=>Animal(art,AT+a[0]+'.webp',...a.slice(1)));
  const flock=Flock(art,cfg.spots||[]), far=cfg.far?Far(art):null, ripple=cfg.ripple?Ripple(art,...cfg.ripple):null, mist=Mist(mistCv,img,cfg.mist.src,cfg.mist.bands);
  if(cfg.strike!=null)beasts[cfg.strike].onPose=i=>{if(i===1){flock.glance(beasts[cfg.strike].x,beasts[cfg.strike].y,260);if(ripple)ripple.start()}};
  let tw=0;
  return {air,flock,beasts,time:()=>tw,arrive:()=>air.arrive(tw),
    step(t,dt,ptr){tw+=dt;air.tick(tw);air.draw(tw);flock.step(dt,ptr,air,tw);beasts.forEach(a=>a.step(dt,ptr,air,tw));if(far)far.step(dt);if(ripple)ripple.step(dt);mist.draw(t,dt,1,x=>air.push(tw,x))},
    near(p){if(flock.near(p[0],p[1]))flock.scare(p[0],p[1],150)},
    startle(p){const flew=flock.scare(p[0],p[1],330);beasts.forEach(a=>{if(flew||Math.hypot(a.x-p[0],a.y-p[1])<360)a.startle()})}};
}
return {mount};
})();
