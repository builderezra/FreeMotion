/* FreeMotion audio pictures, set 3 of 3: the sixteen Voice presets (js/audio-fx.js VOICES).
   One family: a speaker (a character or the object the sound comes through) on the left, facing right, and the sound
   leaving it to the right as a travelling wave drawn with what that voice's stack really does to it:
   pitch is wavelength, distortion and grit are clipped tops, reverb and echo are tails and repeats, band limits are a thin
   small wave, hiss is jitter. Cut paper (flat fills, straight edges, one accent), motion on twos (12 fps), with holds.
   Every number on a tab is the voice's own setting. Draw in 0..100 units; deterministic; seamless loops. */
(function(){ 'use strict';
const {TAU,clamp,lerp,seg,E,hash}=window.FXK;

const BONE='#e7e2d5', INK='#16130f', COAL='#0c0c0d', NAVY='#161c28', DIM='#8b96a8', VERM='#e4471d', YEL='#ffce4a',
      RG='#1f7f70', RY='#f6c544';
const MONO=s=>'bold '+s+'px "Courier Prime","Courier New",monospace';
const mod=(t,P)=>((t%P)+P)%P;
const q12=t=>Math.floor(t*12+1e-6)/12;
const reset=(c,px)=>{ c.setTransform(px/100,0,0,px/100,0,0); c.globalAlpha=1; c.globalCompositeOperation='source-over';
  c.lineCap='round'; c.lineJoin='round'; c.setLineDash([]); c.textAlign='left'; c.textBaseline='alphabetic'; };
const ground=(c,col)=>{ c.fillStyle=col; c.fillRect(0,0,100,100); };
/* a flat Courier tab; right=true anchors its right edge at x */
const tab=(c,x,y,txt,s,bg,fg,right)=>{ c.font=MONO(s); const w=c.measureText(txt).width+s*.9, h=s*1.45, X=right?x-w:x;
  c.fillStyle=bg; c.fillRect(X,y,w,h); c.fillStyle=fg; c.textBaseline='middle'; c.textAlign='left'; c.fillText(txt,X+s*.45,y+h*.54); c.textBaseline='alphabetic'; };
const path=(c,p)=>{ c.beginPath(); for(let i=0;i<p.length;i+=2) i?c.lineTo(p[i],p[i+1]):c.moveTo(p[i],p[i+1]); c.closePath(); };
const fillP=(c,p,col)=>{ c.fillStyle=col; path(c,p); c.fill(); };
const disc=(c,x,y,r,col)=>{ c.fillStyle=col; c.beginPath(); c.arc(x,y,r,0,TAU); c.fill(); };
const settle=p=>p<=0?0:p>=1?1:1-Math.pow(2,-8.5*p)*Math.cos(p*9.5);
/* speech: syllables [start, length, loudness] make an envelope 0..1 over a loop of P seconds (flat=true: a hard on/off) */
const speech=(P,syl,flat)=>tau=>{ tau=mod(tau,P); let v=0;
  for(const [s,d,a] of syl){ const f=(tau-s)/d; if(f>0&&f<1) v=Math.max(v,flat?a:a*Math.pow(Math.sin(Math.PI*f),.6)); } return v; };
/* a wave travelling right from x0 at v units/s: y = axis - amp*env(t - d/v)*shape((d - v t)/lam). Loops when v*P/lam is whole. */
function wavePath(c,o){
  const {x0,x1,y,amp,lam,v,t,env}=o, shape=o.shape||(p=>Math.sin(TAU*p)), dx=o.dx||.35, ph=o.phase||0, off=o.off;
  /* silence draws nothing (gap:false keeps a line through it, for a hiss that never stops) */
  const gap=o.gap!==false;
  /* runs of points; a run shorter than ~1.4 units is dropped so a word's first sliver never prints as a dot */
  const runs=[]; let run=null;
  for(let x=x0, i=0; x<=x1+1e-6; x+=dx, i++){ const d=x-x0, e=env(t-d/v);
    if(gap&&e<.05){ run=null; continue; }
    let yy=y-amp*e*shape((d-v*t)/lam+ph); if(off) yy+=off(d,i,e);
    if(!run){ run=[]; runs.push(run); } run.push(x,yy); }
  c.beginPath();
  for(const r of runs){ if(r.length*dx/2<1.4) continue; c.moveTo(r[0],r[1]); for(let k=2;k<r.length;k+=2) c.lineTo(r[k],r[k+1]); }
}
/* the wave, over a faint axis so the pauses between words still read as one line of sound */
function wave(c,o){
  if(o.gap!==false&&o.base!==false){ c.save(); c.globalAlpha*=.3; c.strokeStyle=o.col; c.lineWidth=.8; c.lineCap='butt';
    c.beginPath(); c.moveTo(o.x0,o.y); c.lineTo(o.x1,o.y); c.stroke(); c.restore(); }
  wavePath(c,o); c.strokeStyle=o.col; c.lineWidth=o.lw; c.stroke(); }

/* a person's head and shoulders in profile, facing right, in a 40-wide box (head about 36 tall); m opens the jaw */
function person(c,x,y,s,m,col){
  const P=[9,44, 8,34, 5,24, 6,14, 12,5, 21,1.2, 29,3, 34,9, 35.2,15, 34.4,17.5, 37.6,23, 34.2,25, 34.8,27, 31.6,28.2,
           34.2,28.6+m, 33.6,31+m, 31,35+m, 26,35.6+m*.6, 22.5,38, 23.5,44, 31,47, 40,53, 42,64, -2,64, -2,50];
  c.save(); c.translate(x,y); c.scale(s,s); fillP(c,P,col); c.restore();
}

window.FX_TILES.push(

/* ------------------------------------------------------------------ CHIPMUNK: +7 semitones, top +3 */
{ id:'chipmunk', name:'Chipmunk', section:'Voice', isNew:true, still:.58, loop:2.4,
  line:'A chipmunk chatters, and its voice leaves as a tight, fast wave: seven semitones up, with a brighter top.',
  make(px){
    const P=2.4, LAM=6.4, V=LAM*8/P;
    const env=speech(P,[[.12,.15,1],[.3,.15,.85],[.48,.15,1],[.66,.13,.8],[1.2,.15,1],[1.38,.15,.9],[1.56,.18,1]]);
    /* sitting up in profile: body, head and snout in one cut; the tail is a second sheet behind it */
    const body=c=>{ c.beginPath(); c.moveTo(24,97); c.bezierCurveTo(15,84,16,62,27,51); c.bezierCurveTo(31,45,33,39,33,32);
      c.bezierCurveTo(33,21,41,15.5,50,16.5); c.bezierCurveTo(57.5,17.5,62.5,25,65,33); c.lineTo(68.6,38.8); c.lineTo(66,42.6);
      c.lineTo(58.4,44.2); c.bezierCurveTo(60.4,51.5,57,55.6,52.6,57); c.bezierCurveTo(57,64,58.6,77,55,88);
      c.bezierCurveTo(53,94,47,97,40,97); c.closePath(); };
    const tail=c=>{ c.beginPath(); c.moveTo(26,95); c.bezierCurveTo(5,93,-1,72,4,55); c.bezierCurveTo(8,42,15,33,22,27);
      c.bezierCurveTo(25,38,21,50,19.5,60); c.bezierCurveTo(18,73,21,85,31,91); c.closePath(); };
    return (c,t)=>{
      t=q12(t); const u=mod(t,P), m=env(u); reset(c,px); ground(c,BONE);
      c.fillStyle=INK; tail(c); c.fill();
      /* the ear, behind the head */
      disc(c,40.4,20.4,4.8,VERM); disc(c,40.6,21,2.2,INK);
      /* the open mouth and the two front teeth, under the jaw */
      if(m>.05){ fillP(c,[57.6,44.4, 66.4,42.4, 65.4,48.6, 58.6,50],INK); c.fillStyle=BONE; c.fillRect(62.4,42.8,2.2,3.4); }
      /* a cut edge of ground colour where the body lies over the tail */
      c.strokeStyle=BONE; c.lineWidth=2.4; body(c); c.stroke();
      c.fillStyle=VERM; body(c); c.fill();
      c.save(); body(c); c.clip();
      /* belly and cheek pouch, pale */
      c.fillStyle=BONE; c.beginPath(); c.ellipse(58,79,8,17,-.12,0,TAU); c.fill();
      c.beginPath(); c.ellipse(51.6,47.6,8.6,6.6,-.2,0,TAU); c.fill();
      /* the back stripes, dark-pale-dark, following the line of the back */
      c.lineCap='butt';
      c.strokeStyle=INK; c.lineWidth=3.4; c.beginPath(); c.moveTo(36,25); c.bezierCurveTo(33,40,22,52,21.6,70); c.lineTo(23,98); c.stroke();
      c.strokeStyle=BONE; c.lineWidth=2.2; c.beginPath(); c.moveTo(39.6,29); c.bezierCurveTo(37,43,27.4,54,27,71); c.lineTo(28.6,98); c.stroke();
      c.strokeStyle=INK; c.lineWidth=3; c.beginPath(); c.moveTo(43,34); c.bezierCurveTo(41,46,32.6,56,32.4,72); c.lineTo(34,98); c.stroke();
      /* the face: a pale stripe over the eye, a dark one through it */
      c.lineCap='round';
      c.strokeStyle=BONE; c.lineWidth=2.4; c.beginPath(); c.moveTo(62.6,31.4); c.quadraticCurveTo(52,24.4,41,27); c.stroke();
      c.strokeStyle=INK; c.lineWidth=2.8; c.beginPath(); c.moveTo(66,37.2); c.quadraticCurveTo(54,31,41,33.6); c.stroke();
      c.restore();
      /* eye with its pale ring, nose, paw */
      disc(c,52.4,32.6,3.9,BONE); disc(c,52.8,32.6,2.9,INK); disc(c,67.4,39.2,1.6,INK);
      c.save(); c.translate(57.4,61.4); c.rotate(-.55); c.strokeStyle=BONE; c.lineWidth=1.4; c.fillStyle=VERM;
      c.beginPath(); c.ellipse(0,0,4.6,2.7,0,0,TAU); c.stroke(); c.fill(); c.restore();
      /* the lower jaw, hinged at the mouth corner */
      c.save(); c.translate(58.4,44.2); c.rotate(.38*m); fillP(c,[-.6,0, 7.4,-1.6, 6.4,2.4, .4,3.6],VERM); c.restore();
      /* the voice */
      wave(c,{x0:71,x1:101,y:41,amp:7,lam:LAM,v:V,t:u,env,col:INK,lw:2.4});
      tab(c,96,86,'+7 ST',5.4,INK,BONE,true);
    };
  } },

/* ------------------------------------------------------------------ HELIUM: +12 semitones, a whole octave */
{ id:'helium', name:'Helium', section:'Voice', isNew:true, still:1.9, loop:3.2,
  line:'A balloon lifts and the voice goes up a whole octave: twice as many waves in the same space as the voice it came from.',
  make(px){
    const P=3.2, V=15;
    const up=u=>u<.5?0:u<2.5?settle(seg(u,.5,1.25)):1-E.inOut(seg(u,2.5,2.95));
    return (c,t)=>{
      t=q12(t); const u=mod(t,P), s=up(u); reset(c,px); ground(c,NAVY);
      /* the balloon, tilted, with its string */
      const bx=40, by=40-8*s, rot=-.32;
      const kx=bx-Math.sin(rot)*-27.5, ky=by+Math.cos(rot)*27.5;
      c.strokeStyle=DIM; c.lineWidth=1.1; c.beginPath(); c.moveTo(kx,ky); c.bezierCurveTo(kx+4,ky+10,kx-8,ky+16,kx-4,ky+30); c.stroke();
      c.save(); c.translate(bx,by); c.rotate(rot);
      c.fillStyle=VERM; c.beginPath(); c.moveTo(0,25); c.bezierCurveTo(-14,22,-22,8,-22,-4); c.bezierCurveTo(-22,-18,-12,-27,0,-27);
      c.bezierCurveTo(12,-27,22,-18,22,-4); c.bezierCurveTo(22,8,14,22,0,25); c.closePath(); c.fill();
      fillP(c,[-2.6,28.6, 2.6,28.6, 0,24.2],VERM);
      c.fillStyle=BONE; c.beginPath(); c.ellipse(-10,-12,2.6,6.4,.45,0,TAU); c.fill();
      c.restore();
      /* the voice it came from (hairline) and the voice it becomes: wavelength halves */
      const lam=16/(1+s), env=()=>1;
      c.setLineDash([1.6,1.6]); wave(c,{x0:4,x1:96,y:82,amp:8,lam:16,v:V,t:u,env,col:DIM,lw:1,base:false}); c.setLineDash([]);
      wave(c,{x0:4,x1:96,y:82,amp:8,lam,v:V,t:u,env,col:YEL,lw:2.6,base:false});
      tab(c,96,4,s>.5?'+12 ST':'0 ST',5.4,BONE,INK,true);
    };
  } },

/* ------------------------------------------------------------------ DEEP: -5 semitones, bass +4 */
{ id:'deep', name:'Deep', section:'Voice', isNew:true, still:1, loop:3,
  line:'A broad-chested man speaks and the voice comes out long and heavy: five semitones down, with more bass.',
  make(px){
    const P=3, LAM=26, V=LAM*3/P;
    const env=speech(P,[[.25,.75,1],[1.1,.55,.8],[1.75,.7,1]]);
    return (c,t)=>{
      t=q12(t); const u=mod(t,P), m=env(u)*3.4; reset(c,px); ground(c,VERM);
      fillP(c,[-1,101, -1,74, 10,70, 19,66, 20,56, 16,46, 15,34, 18,22, 26,13, 37,9, 47,11, 54,17, 57.4,25, 57.4,31, 55.2,33.4,
               58.4,38.5, 63.4,45.4, 58.4,47.4, 58.6,49.4, 53.6,50.4, 57.8,50.6+m, 60.6,55+m, 59.4,62+m, 54.6,68.4+m, 46,70.6+m*.5,
               40.6,72.4, 44.4,77.6, 62,82, 76.6,90, 83,101],INK);
      fillP(c,[48.4,27.4, 53.6,27.8, 50.6,30.4],VERM);
      wave(c,{x0:63,x1:101,y:51,amp:14,lam:LAM,v:V,t:u,env,col:BONE,lw:3.6});
      tab(c,96,4,'-5 ST',5.4,INK,BONE,true);
    };
  } },

/* ------------------------------------------------------------------ MONSTER: -10 semitones, distortion, reverb */
{ id:'monster', name:'Monster', section:'Voice', isNew:true, still:1.1, loop:3.2,
  line:'A horned beast roars: the voice drops ten semitones, the growl flattens the tops of the wave, and the room carries a tail after it.',
  make(px){
    const P=3.2, LAM=16, V=LAM*4/P;
    const roar=speech(P,[[.35,1.35,1]]);
    /* the reverb: once the roar stops, the room keeps it going and lets it die away */
    const env=tau=>{ tau=mod(tau,P); const r=roar(tau), tail=tau>1.7?.62*Math.exp(-(tau-1.7)/.42):0; return Math.max(r,tail); };
    const clip=x=>Math.max(-.55,Math.min(.55,x));
    return (c,t)=>{
      t=q12(t); const u=mod(t,P), o=roar(u), f=Math.floor(t*12);
      const jx=o>.3?(hash(f,3)-.5)*1.4:0, jy=o>.3?(hash(f,7)-.5)*1.2:0;
      reset(c,px); ground(c,COAL);
      c.save(); c.translate(jx,jy);
      /* horn */
      c.fillStyle=BONE; c.beginPath(); c.moveTo(25,22); c.quadraticCurveTo(14,8,2,5.5); c.quadraticCurveTo(15,3.5,33,18.5); c.closePath(); c.fill();
      /* lower jaw with its teeth, hinged at the mouth corner */
      c.save(); c.translate(44,55); c.rotate(.55*o);
      fillP(c,[0,0, 25,1.4, 23,8, 6,10.5, -2,6],VERM);
      for(let k=0;k<4;k++){ const x=8+k*4.4; fillP(c,[x,1.2, x+3.2,1.4, x+1.5,-3.6],BONE); }
      c.restore();
      /* head */
      fillP(c,[-1,101, -1,42, 8,29, 22,18.5, 38,16.5, 50,21, 55.6,28.6, 51.4,32.4, 57,36.4, 67,41.6, 71.6,48, 69.4,53.2, 44.4,55,
               43,66, 38.6,80, 41,101],VERM);
      /* upper teeth */
      for(let k=0;k<4;k++){ const x=51+k*4.4; fillP(c,[x,53.8, x+3.4,53.6, x+1.6,59.4],BONE); }
      /* eye under the brow, nostril */
      fillP(c,[45,32.6, 53.4,33.2, 49.4,36.6],BONE); disc(c,50.2,34.2,1.2,COAL);
      fillP(c,[66.4,45.2, 69.4,46.2, 67,47.8],COAL);
      c.restore();
      wave(c,{x0:73,x1:101,y:57,amp:17,lam:LAM,v:V,t:u,env,shape:p=>clip(Math.sin(TAU*p))/.55,col:VERM,lw:3,dx:.25});
      tab(c,96,4,'-10 ST',5.4,BONE,COAL,true);
    };
  } },

/* ------------------------------------------------------------------ ROBOT: a 60 Hz square ring mod, a metal flange */
{ id:'robot', name:'Robot', section:'Voice', isNew:true, still:.4, loop:2.4,
  line:'A machine head drops its jaw plate to talk and the voice leaves as a square wave: a buzzing 60 Hz square carrier rings it.',
  make(px){
    const P=2.4, LAM=9, V=LAM*6/P;
    const env=speech(P,[[.15,.3,1],[.55,.3,1],[.95,.3,1],[1.45,.3,1],[1.85,.3,1]],true);
    const rr=(c,x,y,w,h,r)=>{ c.beginPath(); c.roundRect(x,y,w,h,r); };
    return (c,t)=>{
      t=q12(t); const u=mod(t,P), m=env(u), drop=m*7; reset(c,px); ground(c,YEL);
      /* neck stalk and antenna */
      c.fillStyle=INK; c.fillRect(21,72,18,30); c.fillStyle=YEL; c.fillRect(21,80,18,1.6); c.fillRect(21,88,18,1.6);
      c.strokeStyle=INK; c.lineWidth=2.6; c.lineCap='butt'; c.beginPath(); c.moveTo(24,26); c.lineTo(19,10); c.stroke();
      disc(c,18.6,8.2,3.8,m>0?VERM:INK);
      /* the speaker grille that shows when the jaw plate drops */
      c.fillStyle=INK; c.fillRect(30,58,22,6+drop);
      c.fillStyle=YEL; for(let k=0;k<4;k++) c.fillRect(33+k*4.8,59.2,2.2,3.6+drop);
      /* the head, then the jaw plate */
      c.fillStyle=INK; rr(c,8,24,46,35,[5,5,0,0]); c.fill();
      rr(c,8,64+drop-5.5+5.5,46,10,[0,0,4,4]); c.fill();
      c.fillRect(8,58,22,7+drop);
      /* the eye (cut out), the bolt where an ear would be */
      disc(c,43.6,38.6,5.6,YEL); disc(c,45,38.6,2.4,INK);
      c.strokeStyle=YEL; c.lineWidth=2; c.beginPath(); c.arc(20,44,5.4,0,TAU); c.stroke(); disc(c,20,44,1.6,YEL);
      /* the carrier never stops buzzing while it talks: words only lift it */
      wave(c,{x0:58,x1:101,y:60,amp:7.5,lam:LAM,v:V,t:u,env:tau=>.4+.6*env(tau),shape:p=>Math.sin(TAU*p)>=0?1:-1,col:INK,lw:2.6,dx:.2});
      tab(c,96,86,'60 HZ',5.4,INK,YEL,true);
    };
  } },

/* ------------------------------------------------------------------ ALIEN: +4 semitones, ring mod 400 Hz, phaser */
{ id:'alien', name:'Alien', section:'Voice', isNew:true, still:.9, loop:3,
  line:'A tall-skulled visitor speaks: the voice goes up a little, a 400 Hz ring mod beats it into lobes, and the phaser twists it.',
  make(px){
    const P=3, LAM=10, V=LAM*6/P;
    const say=speech(P,[[.1,1.3,1],[1.5,1.4,1]]);
    return (c,t)=>{
      t=q12(t); const u=mod(t,P), m=say(u); reset(c,px); ground(c,RG);
      c.fillStyle=RY; c.beginPath(); c.moveTo(20,72); c.bezierCurveTo(3,60,1,30,17,15); c.bezierCurveTo(31,3,56,7,60,26);
      c.bezierCurveTo(62,36,61,44,58.6,50); c.bezierCurveTo(57.4,56,54.4,60,50,62); c.bezierCurveTo(44,64,40,66,37,72);
      c.lineTo(39,101); c.lineTo(17,101); c.closePath(); c.fill();
      c.save(); c.translate(47.4,38.4); c.rotate(.42); c.fillStyle=INK; c.beginPath(); c.moveTo(-9.5,0); c.quadraticCurveTo(0,-7.4,9,0);
      c.quadraticCurveTo(0,5.6,-9.5,0); c.closePath(); c.fill(); c.restore();
      c.fillStyle=INK; c.beginPath(); c.ellipse(55.2,55,1.6,.6+1.6*m,0,0,TAU); c.fill();
      /* two strands, half a turn apart, whose height beats with the ring mod: the twist is the phaser */
      const lobe=(d,tt)=>.35+.65*Math.abs(Math.cos(TAU*(d/30-tt*V/30)));
      const env=say;
      c.globalAlpha=.3; c.strokeStyle=RY; c.lineWidth=.8; c.beginPath(); c.moveTo(61,55); c.lineTo(101,55); c.stroke();
      for(const [ph,al,lw] of [[.5,.55,1.8],[0,1,2.8]]){
        c.globalAlpha=al;
        c.beginPath(); let down=false;
        for(let x=61;x<=101;x+=.35){ const d=x-61, e0=env(u-d/V); if(e0<.06){ down=false; continue; }
          const e=e0*lobe(d,u), yy=55-12*e*Math.sin(TAU*((d-V*u)/LAM+ph)); down?c.lineTo(x,yy):c.moveTo(x,yy); down=true; }
        c.strokeStyle=RY; c.lineWidth=lw; c.stroke();
      }
      c.globalAlpha=1;
      tab(c,96,86,'+4 ST',5.4,INK,RY,true);
    };
  } },

/* ------------------------------------------------------------------ MEGAPHONE: 500-2800 Hz, grit 70 */
{ id:'megaphone', name:'Megaphone', section:'Voice', isNew:true, still:.55, loop:2.4,
  line:'Shouted through a loudhailer: the cone kicks with each shout and the wave comes out narrow and clipped flat by the grit.',
  make(px){
    const P=2.4, LAM=8, V=LAM*6/P, A=-.4;
    const env=speech(P,[[.18,.5,1],[.82,.42,.9],[1.4,.6,1]]);
    const kicks=[.18,.82,1.4];
    const clip=x=>Math.max(-.5,Math.min(.5,x))/.5;
    return (c,t)=>{
      t=q12(t); const u=mod(t,P); reset(c,px); ground(c,BONE);
      let k=0; for(const s of kicks){ if(u>=s) k=-2.6*(1-settle(seg(u,s,s+.35))); }
      c.save(); c.translate(13,68); c.rotate(A); c.translate(k,0);
      /* the voice, out of the bell along the cone's axis */
      wave(c,{x0:52,x1:110,y:0,amp:11,lam:LAM,v:V,t:u,env,shape:p=>clip(Math.sin(TAU*p)),col:INK,lw:2.6,dx:.25});
      fillP(c,[17,4, 26,4, 24.4,19, 16.6,19],INK);
      fillP(c,[-8,-4, 9,-4, 9,4, -8,4],INK);
      fillP(c,[8,-5.4, 46,-21, 46,21, 8,5.4],VERM);
      c.fillStyle=INK; c.fillRect(45,-22.6,4.2,45.2);
      fillP(c,[14,-4.4, 40,-14.6, 40,-11.4, 14,-2.8],BONE);
      c.restore();
      tab(c,96,86,'GRIT 70',5.4,INK,BONE,true);
    };
  } },

/* ------------------------------------------------------------------ WALKIE-TALKIE: 400-2600 Hz, grit 55, hiss 0.1 */
{ id:'walkie', name:'Walkie-talkie', section:'Voice', isNew:true, still:1.1, loop:3.2,
  line:'Press to talk: the handset sends short, thin bursts of voice with a little hiss riding on them, then lets go.',
  make(px){
    const P=3.2, LAM=6, V=LAM*8/P;
    const tx=u=>u>=.3&&u<2.3;
    const say=speech(P,[[.42,.36,1],[.86,.3,.8],[1.26,.42,1],[1.76,.36,.9]]);
    /* while the button is down the carrier is open: hiss travels with it */
    const open=tau=>tx(mod(tau,P))?1:0;
    return (c,t)=>{
      t=q12(t); const u=mod(t,P), f=Math.floor(t*12), on=tx(u); reset(c,px); ground(c,INK);
      /* antenna, knob, push-to-talk */
      c.fillStyle=YEL; c.beginPath(); c.roundRect(20,8,5,30,[2.5,2.5,0,0]); c.fill();
      c.fillRect(37,28,6,8);
      c.fillRect(on?14:11.4,46,5,15);
      c.beginPath(); c.roundRect(16,34,33,60,4); c.fill();
      /* grille, display, keys */
      c.fillStyle=INK; for(let k=0;k<5;k++){ c.beginPath(); c.roundRect(21.5,41+k*4.2,22,2.1,1); c.fill(); }
      c.fillRect(21.5,65,22,9.4);
      if(on){ c.font=MONO(6); c.fillStyle=YEL; c.textBaseline='middle'; c.fillText('TX',25,70); c.textBaseline='alphabetic'; }
      for(let r=0;r<2;r++) for(let k=0;k<3;k++){ c.beginPath(); c.roundRect(22+k*7.6,79+r*6,5.4,3.4,1); c.fill(); }
      /* the transmission */
      wave(c,{x0:53,x1:101,y:52,amp:8,lam:LAM,v:V,t:u,env:tau=>Math.max(say(tau),open(tau)*.1),col:BONE,lw:2.2,dx:.5,
        off:(d,i)=>open(u-d/V)*(hash(i*13+f*977,5)-.5)*2.6});
      tab(c,96,4,'2.6 KHZ',5.4,BONE,INK,true);
    };
  } },

/* ------------------------------------------------------------------ RADIO: band-pass 1800 Hz, a little drive, hiss 0.3 */
{ id:'radio', name:'Radio', section:'Voice', isNew:true, still:2.2, loop:3.6,
  line:'An old cathedral radio is tuned in: the voice comes through thin and a little dirty, with hiss under it.',
  make(px){
    const P=3.6, LAM=5.6, V=LAM*9/P;
    const tuned=u=>u>=1.05&&u<3.2;
    const say=speech(P,[[1.15,.5,1],[1.75,.45,.85],[2.3,.6,1]]);
    const needle=u=>u<.25?-1.05:u<3.2?lerp(-1.05,.25,settle(seg(u,.25,1.05))):lerp(.25,-1.05,E.inOut(seg(u,3.2,3.55)));
    return (c,t)=>{
      t=q12(t); const u=mod(t,P), f=Math.floor(t*12); reset(c,px); ground(c,VERM);
      const arch=(c,i)=>{ c.beginPath(); c.moveTo(8+i,92); c.lineTo(8+i,48); c.bezierCurveTo(8+i,13+i*1.6,60-i,13+i*1.6,60-i,48); c.lineTo(60-i,92); c.closePath(); };
      c.fillStyle=INK; arch(c,0); c.fill(); c.fillRect(4,88,60,6);
      /* grille slats inside the arch */
      c.save(); arch(c,6); c.clip(); c.fillStyle=BONE; for(let x=16;x<54;x+=5.2) c.fillRect(x,20,2.1,38); c.restore();
      /* the dial: a half moon with ticks and a needle; two knobs */
      c.fillStyle=BONE; c.beginPath(); c.moveTo(22,76); c.arc(34,76,12,Math.PI,0); c.closePath(); c.fill();
      c.strokeStyle=INK; c.lineWidth=.9; c.lineCap='butt';
      for(let k=0;k<=8;k++){ const a=Math.PI+k*Math.PI/8; c.beginPath(); c.moveTo(34+Math.cos(a)*9.4,76+Math.sin(a)*9.4); c.lineTo(34+Math.cos(a)*11.2,76+Math.sin(a)*11.2); c.stroke(); }
      const na=-Math.PI/2+needle(u); c.lineWidth=1.4; c.beginPath(); c.moveTo(34,76); c.lineTo(34+Math.cos(na)*10.6,76+Math.sin(na)*10.6); c.stroke();
      disc(c,15.6,83,3.4,BONE); disc(c,52.4,83,3.4,BONE);
      /* the sound: hiss always, the voice once tuned */
      const env=tau=>tuned(mod(tau,P))?say(tau):0;
      wave(c,{x0:64,x1:101,y:50,amp:6,lam:LAM,v:V,t:u,env,col:BONE,lw:1.9,dx:.6,gap:false,
        shape:p=>Math.max(-.8,Math.min(.8,Math.sin(TAU*p)))/.8,
        off:(d,i)=>(hash(i*7+f*631,9)-.5)*(tuned(mod(u-d/V,P))?1.8:3.2)});
      tab(c,96,4,'AM',5.4,INK,BONE,true);
    };
  } },

/* ------------------------------------------------------------------ UNDERWATER: low-pass 450 Hz (24 dB), vibrato, reverb */
{ id:'underwater', name:'Underwater', section:'Voice', isNew:true, still:1.3, loop:3.6,
  line:'Talking under the surface: bubbles rise, and the voice comes out rounded and soft with a slow wobble in it.',
  make(px){
    const P=3.6, LAM=13, V=LAM*4/P, SURF=19;
    const say=speech(P,[[.3,.8,1],[1.25,.7,.85],[2.1,.9,1]]);
    const bubbles=[[.35,0],[.7,1],[1.3,2],[1.6,3],[2.15,4],[2.6,5]];
    return (c,t)=>{
      t=q12(t); const u=mod(t,P); reset(c,px); ground(c,RG);
      /* above the water */
      c.fillStyle=INK; c.beginPath(); c.moveTo(0,0); c.lineTo(100,0);
      for(let x=100;x>=0;x-=1) c.lineTo(x,SURF+1.4*Math.sin(TAU*(x/25+u/P*2)));
      c.closePath(); c.fill();
      person(c,-6,32,1.18,say(u)*2.2,BONE);
      disc(c,26.8,46.6,1.4,RG);
      /* bubbles leave the mouth and rise to the surface */
      c.strokeStyle=BONE; c.lineWidth=1.5;
      for(const [s,k] of bubbles){ for(const lap of [0,-P]){ const age=u-s-lap; if(age<0||age>1.7) continue;
        const y=64-age*28, x=40+k%2*3+Math.sin(age*6+k)*1.6, r=1.3+age*1.3; if(y-r<SURF+1) continue;
        c.beginPath(); c.arc(x,y,r,0,TAU); c.stroke(); } }
      /* low-passed: round, small, and its wavelength wobbles with the vibrato */
      wave(c,{x0:46,x1:101,y:68,amp:8,lam:LAM,v:V,t:u,env:say,col:BONE,lw:2.8,
        shape:p=>Math.sin(TAU*p+.9*Math.sin(TAU*p/4))});
      tab(c,96,86,'450 HZ',5.4,INK,BONE,true);
    };
  } },

/* ------------------------------------------------------------------ CAVE: reverb size .9, decay 5; echo 0.25 s, feedback .3 */
{ id:'cave', name:'Cave', section:'Voice', isNew:true, still:1.6, loop:4,
  line:'One call goes into a rock cave and comes back again and again, each echo deeper in and quieter, hanging in the air.',
  make(px){
    const P=4, VX=58, VY=60;
    const MOUTH=[6,101, 8,64, 16,36, 32,17, 55,12, 75,21, 88,43, 92,70, 94,101];
    const layer=(c,s,col)=>{ c.fillStyle=col; c.beginPath(); c.rect(-10,-10,120,120);
      for(let i=0;i<MOUTH.length;i+=2){ const x=VX+(MOUTH[i]-VX)*s, y=VY+(MOUTH[i+1]-VY)*s; i?c.lineTo(x,y):c.moveTo(x,y); }
      c.closePath(); c.fill('evenodd'); };
    /* the call, then echoes every 0.5 s (drawn at half speed), each 0.62 as loud, each further in */
    const POS=[[44,86],[54.4,73.4],[60.6,65],[64.4,59.4],[66.8,55.6]];
    const hits=POS.map((p,k)=>({at:.25+k*.5,s:Math.pow(.62,k),a:Math.pow(.7,k),x:p[0],y:p[1]}));
    return (c,t)=>{
      t=q12(t); const u=mod(t,P); reset(c,px); ground(c,COAL);
      layer(c,.58,'#3b3832'); layer(c,.78,'#6f6a5f'); layer(c,1,BONE);
      for(const h of hits){ const age=u-h.at; if(age<0) continue;
        /* they all hang, then die away together before the next call */
        const fade=1-E.inOut(seg(u,3.15,3.8)); if(fade<=0) continue;
        const W=28*h.s, A=7.5*h.s, L=6.6*h.s;
        c.globalAlpha=h.a*fade; c.beginPath();
        for(let i=0;i<=90;i++){ const x=-1+2*i/90, g=Math.exp(-x*x*2.6), y=h.y-A*g*Math.sin(TAU*(x*W/2/L-age*1.5)); i?c.lineTo(h.x+x*W/2,y):c.moveTo(h.x+x*W/2,y); }
        c.strokeStyle=VERM; c.lineWidth=Math.max(1,2.8*h.s); c.stroke(); }
      c.globalAlpha=1;
      tab(c,4,4,'0.25 S',5.4,INK,BONE);
    };
  } },

/* ------------------------------------------------------------------ STADIUM: reverb size 1, decay 3.5; slap 0.12 s */
{ id:'stadium', name:'Stadium', section:'Voice', isNew:true, still:1.1, loop:3.2,
  line:'Over the PA in a huge open bowl: each word leaves the horns as a wide front, with a slapback following it across the stands.',
  make(px){
    const P=3.2, C=[37,31], SP=46;
    const words=[.2,.75,1.3];
    const horns=[[20.5,-.22],[31,0],[41.5,.22]];
    return (c,t)=>{
      t=q12(t); const u=mod(t,P); reset(c,px); ground(c,YEL);
      /* the stands */
      c.strokeStyle=INK; c.lineCap='butt';
      [[30,2.6],[36,3],[43,3.4],[51,3.8]].forEach(([ry,lw],k)=>{ c.lineWidth=lw; c.beginPath(); c.ellipse(64,122,82,ry+k*6,0,Math.PI*1.08,Math.PI*1.92); c.stroke(); });
      /* the fronts: each word, then its slapback 0.12 s behind (drawn wider apart to read) */
      c.lineCap='round';
      for(const w of words) for(const lap of [0,-P]) for(const [dl,col,lw] of [[0,INK,2.6],[.16,VERM,2]]){
        const age=u-w-lap-dl; if(age<0||age>1.6) continue; const r=8+age*SP, al=1-seg(age,.7,1.6);
        c.globalAlpha=al; c.strokeStyle=col; c.lineWidth=lw; c.beginPath(); c.arc(C[0],C[1],r,-.75,.95); c.stroke(); }
      c.globalAlpha=1;
      /* the pole and the horn cluster */
      c.fillStyle=INK; c.fillRect(14.6,15,4.4,87);
      for(const [y,a] of horns){ c.save(); c.translate(19,y); c.rotate(a); fillP(c,[0,-2.2, 15,-4.6, 15,4.6, 0,2.2],INK); c.fillStyle=VERM; c.fillRect(14,-4.6,2.4,9.2); c.restore(); }
      tab(c,96,4,'PA',5.4,INK,YEL,true);
    };
  } },

/* ------------------------------------------------------------------ OLD RECORD: Lo-Fi .7, low-pass 4.5 kHz, wow 0.55 Hz */
{ id:'oldrecord', name:'Old record', section:'Voice', isNew:true, still:1, loop:3.6,
  line:'A worn record turns at 33 1/3: the voice comes off it narrow and crunchy, warbling once per turn with the wow.',
  make(px){
    const P=3.6, CX=40, CY=42, R=34;   /* two turns at 33 1/3 rpm; the wow is 0.55 Hz, once a turn */
    return (c,t)=>{
      t=q12(t); const u=mod(t,P), ang=TAU*u/1.8; reset(c,px); ground(c,BONE);
      disc(c,CX,CY,R,INK);
      c.strokeStyle='rgba(231,226,213,.16)'; c.lineWidth=.45; for(let r=15;r<R-1;r+=2.1){ c.beginPath(); c.arc(CX,CY,r,0,TAU); c.stroke(); }
      /* a fixed sheen: the light does not turn, the record does */
      c.fillStyle='rgba(231,226,213,.13)'; c.beginPath(); c.moveTo(CX,CY); c.arc(CX,CY,R-1,-2.4,-2.0); c.closePath(); c.fill();
      c.beginPath(); c.moveTo(CX,CY); c.arc(CX,CY,R-1,.74,1.14); c.closePath(); c.fill();
      c.save(); c.translate(CX,CY); c.rotate(ang);
      disc(c,0,0,12,VERM); c.fillStyle=INK; c.fillRect(-7,-6.2,14,1.6); c.fillRect(-5,-3.4,10,1); c.fillRect(-6,4.2,12,1.6);
      c.restore(); disc(c,CX,CY,1.5,BONE);
      /* tone arm */
      disc(c,88,14,5.2,INK); c.strokeStyle=INK; c.lineWidth=2.6; c.lineCap='round'; c.beginPath(); c.moveTo(88,14); c.lineTo(76,48); c.lineTo(66,58); c.stroke();
      c.save(); c.translate(66,58); c.rotate(.8); c.fillStyle=INK; c.fillRect(-2.6,-1.8,7,4.2); c.restore();
      /* the wave: stepped (crunchy), and its wavelength warbles once a turn */
      const wow=Math.sin(TAU*u/1.8);
      c.beginPath();
      for(let x=4,i=0;x<=96.01;x+=.25,i++){ const ph=(x-u*20)/(9*(1+.18*wow))+.6*Math.sin(TAU*(x/90-u/1.8));
        const yy=88-Math.round(5.6*Math.sin(TAU*ph)/1.4)*1.4; i?c.lineTo(x,yy):c.moveTo(x,yy); }
      c.strokeStyle=INK; c.lineWidth=2; c.lineJoin='miter'; c.stroke();
      tab(c,96,62,'33 1/3',5.2,INK,BONE,true);
    };
  } },

/* ------------------------------------------------------------------ PHONE CALL: 300-3400 Hz, grit 30 */
{ id:'phone', name:'Phone call', section:'Voice', isNew:true, still:.9, loop:3,
  line:'The other end of a call: the voice comes out of the receiver small and narrow, the band a phone line carries.',
  make(px){
    const P=3, LAM=6, V=LAM*8/P;
    const say=speech(P,[[.1,.5,1],[.62,.42,.8],[1.06,.6,1],[1.7,.5,.9],[2.24,.62,.85]]);
    return (c,t)=>{
      t=q12(t); const u=mod(t,P); reset(c,px); ground(c,NAVY);
      /* the coiled cord, from the mouthpiece out of the frame */
      c.strokeStyle=DIM; c.lineWidth=1.2; c.beginPath();
      for(let i=0;i<=200;i++){ const s=i/200, bx=lerp(20,4,s)+Math.sin(s*3)*4, by=lerp(70,102,s), a=s*TAU*9;
        const x=bx+Math.cos(a)*2.6, y=by+Math.sin(a)*1.4; i?c.lineTo(x,y):c.moveTo(x,y); } c.stroke();
      /* the receiver */
      c.save(); c.translate(37,50); c.rotate(-.42);
      /* the handle, bowed, and a cup at each end that turns down to the face */
      c.strokeStyle=BONE; c.lineWidth=9; c.lineCap='round'; c.beginPath(); c.moveTo(-21,-1); c.quadraticCurveTo(0,-9,21,-1); c.stroke();
      c.lineJoin='round'; c.lineWidth=2.4;
      for(const sx of [1,-1]){ c.fillStyle=BONE; c.strokeStyle=BONE;
        c.beginPath(); c.moveTo(sx*15,-4); c.lineTo(sx*27,-6.6); c.lineTo(sx*35,11.6); c.lineTo(sx*13,13.4); c.closePath(); c.fill(); c.stroke();
        c.fillStyle=NAVY; c.fillRect(Math.min(sx*16,sx*33),10.2,17,1.6); }
      c.restore();
      /* narrow: a small, slightly squared wave, inside the band marks */
      const y=61;
      c.strokeStyle=DIM; c.lineWidth=.6; c.setLineDash([1.4,1.4]);
      c.beginPath(); c.moveTo(64,y-6.5); c.lineTo(98,y-6.5); c.moveTo(64,y+6.5); c.lineTo(98,y+6.5); c.stroke(); c.setLineDash([]);
      wave(c,{x0:64,x1:101,y,amp:5.6,lam:LAM,v:V,t:u,env:say,shape:p=>Math.tanh(2*Math.sin(TAU*p))/Math.tanh(2),col:YEL,lw:2.2,dx:.3});
      tab(c,96,86,'3.4 KHZ',5.4,BONE,INK,true);
    };
  } },

/* ------------------------------------------------------------------ GHOST: high-pass 300, -2 st, chorus, reverb decay 6.5 */
{ id:'ghost', name:'Ghost', section:'Voice', isNew:true, still:1.2, loop:3.6,
  line:'A sheet ghost breathes out a thin, doubled voice that drifts up and away, thinning out into a huge empty space.',
  make(px){
    const P=3.6, LAM=7, V=LAM*5/P;
    const say=speech(P,[[.25,1.1,1]]);
    /* six and a half seconds of tail: it outlasts the loop, so the next breath starts while the last still hangs */
    const env=tau=>{ tau=mod(tau,P); const s=say(tau), tail=tau>1.35?.85*Math.exp(-(tau-1.35)/1.4):0, prev=.85*Math.exp(-(tau+P-1.35)/1.4); return Math.max(s,tail,prev); };
    const sheet=[13,84, 12.4,44, 14,30, 20,20, 29,15, 39,15.4, 47,20, 52.6,29, 54.4,44, 56,82, 49.6,76, 44,85, 37.6,77, 31.6,87, 25.4,79, 19.4,87];
    return (c,t)=>{
      t=q12(t); const u=mod(t,P), s=say(u); reset(c,px); ground(c,INK);
      const dy=s>0?-1.4:0;
      c.save(); c.translate(0,dy);
      fillP(c,sheet,BONE);
      c.fillStyle=INK; c.beginPath(); c.ellipse(38,35,2.6,4.2,0,0,TAU); c.fill(); c.beginPath(); c.ellipse(48,34.4,2.3,3.9,0,0,TAU); c.fill();
      c.beginPath(); c.ellipse(46.4,48,2.4,1+3.6*s,0,0,TAU); c.fill();
      c.restore();
      /* the voice rises away from the mouth, drawn in short pieces so it can thin and fade as it goes */
      const pt=d=>{ const e=env(u-d/V)*(1-.5*d/45), axis=48+dy-d*.42-.004*d*d; return [56+d, axis-7.5*e*Math.sin(TAU*(d-V*u)/LAM)]; };
      c.strokeStyle=BONE; c.lineCap='butt';
      for(let d=0; d<46; d+=1.5){ if(env(u-d/V)<.03&&env(u-(d+1.5)/V)<.03) continue;
        const a=pt(d), b=pt(d+.75), e2=pt(d+1.5), f=d/46;
        c.globalAlpha=1-.75*f; c.lineWidth=2.6-1.7*f; c.beginPath(); c.moveTo(a[0],a[1]); c.quadraticCurveTo(b[0],b[1],e2[0],e2[1]); c.stroke(); }
      c.globalAlpha=1;
      tab(c,96,86,'DECAY 6.5',5.4,BONE,INK,true);
    };
  } },

/* ------------------------------------------------------------------ CHOIR: chorus 6 voices, spread 1, reverb */
{ id:'choir', name:'Choir', section:'Voice', isNew:true, still:.8, loop:3,
  line:'One voice becomes six: two rows of singers open together, and six strands, each drifting a little in time, fan out from them.',
  make(px){
    const P=3, LAM=12, V=LAM*6/P;
    const sing=speech(P,[[.15,1.2,1],[1.55,1.15,1]]);
    /* two rows of three singers, the back row in Ink, the front row in Bone, each a hair late on the note: the six voices */
    const HEADS=[[2,20,INK],[21,18,INK],[40,20,INK],[-8,44,BONE],[11,42,BONE],[30,44,BONE]];
    return (c,t)=>{
      t=q12(t); const u=mod(t,P); reset(c,px); ground(c,VERM);
      /* six strands fanning out with distance (spread); each one's timing drifts, which is what a chorus does */
      for(let k=0;k<6;k++){ const sp=(k-2.5);
        c.beginPath(); let down=false;
        for(let x=66;x<=101;x+=.35){ const d=x-66, e=.3+.7*sing(u-d/V);
          const axis=50+sp*(1.4+d*.2), yy=axis-2.4*e*Math.sin(TAU*((d-V*u)/LAM+k*.11+.16*Math.sin(TAU*u/P+k*1.1))); down?c.lineTo(x,yy):c.moveTo(x,yy); down=true; }
        c.strokeStyle=INK; c.lineWidth=1.5; c.stroke(); }
      HEADS.forEach(([x,y,col],k)=>{ const m=sing(u-.04*(k%3))*2.6;
        c.save(); c.translate(x,y); c.scale(.6,.6);
        /* a thin cut edge in the ground colour keeps each copy its own sheet */
        c.strokeStyle=VERM; c.lineWidth=2.4; c.lineJoin='round';
        path(c,[9,44, 8,34, 5,24, 6,14, 12,5, 21,1.2, 29,3, 34,9, 35.2,15, 34.4,17.5, 37.6,23, 34.2,25, 34.8,27, 31.6,28.2,
           34.2,28.6+m, 33.6,31+m, 31,35+m, 26,35.6+m*.6, 22.5,38, 23.5,44, 30,47, 36,52.6, 37.4,100, -2,100, -2,50]);
        c.stroke(); c.fillStyle=col; c.fill(); c.restore(); });
      tab(c,96,4,'6 VOICES',5.4,INK,BONE,true);
    };
  } }

);
})();
