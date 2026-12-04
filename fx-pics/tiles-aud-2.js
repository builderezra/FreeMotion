/* FreeMotion audio effect pictures, set 2 of 3: the rest of Dynamics (De-esser, Limiter, Noise Gate, Tremolo, Trance Gate)
   and all of Character (Distortion .. Pitch Shift), in CONTEXT.md order. Same contract and house style as fx-pics/:
   make(px) returns draw(ctx, tSeconds), drawn in 0..100 units, pure canvas 2D, deterministic (FXK.rng / hash), no ctx.filter,
   every loop seamless (each tile's state at mod(t,P) = 0 equals its state at P).
   Every picture is the effect's own maths at a normal setting, read from js/audio-fx.js: the Limiter's look-ahead gain, the
   Gate's hold and release, Trance Gate's default 'Trance' pattern (xx-xx-x-xx-xx-x-), Distortion's driveCurve (tanh, k = .35 x
   Drive), Bit Crush's crushCurve (step 2 / 2^bits), Lo-Fi's curve, a flanger and a phaser's real frequency response, Ring Mod's
   multiplication, Pitch Shift's 2^(semitones / 12). Furniture (tabs, scales, readouts) is unmistakably UI. */
(function(){ 'use strict';
const {TAU,clamp,lerp,seg,E,rng,hash}=window.FXK;

const BONE='#e7e2d5', INK='#16130f', COAL='#0c0c0d', NAVY='#161c28', HAIR='#2b3547', TEXT='#eef2f8', DIM='#8b96a8',
      VERM='#e4471d', YEL='#ffce4a', GREEN='#1f7f70', GOLD='#f6c544', SILVER='#c4c9d1';
const MONO=s=>'bold '+s+'px "Courier Prime","Courier New",monospace';
const SANS=s=>'800 '+s+'px "Helvetica Neue",Helvetica,Arial,"Segoe UI",system-ui,sans-serif';
const mod=(t,P)=>((t%P)+P)%P;
const reset=(c,px)=>{ c.setTransform(px/100,0,0,px/100,0,0); c.globalAlpha=1; c.globalCompositeOperation='source-over';
  c.lineCap='round'; c.lineJoin='round'; c.setLineDash([]); c.textAlign='left'; c.textBaseline='alphabetic'; };
/* a damped settle: 0 to 1 with one small overshoot */
const settle=p=>{ p=clamp(p); return p>=1?1:1-Math.exp(-7*p)*Math.cos(p*12); };
/* a flat Courier tab, as on the visual tiles; returns its width */
const tab=(c,x,y,txt,s,bg,fg)=>{ c.font=MONO(s); const w=c.measureText(txt).width; c.fillStyle=bg; c.fillRect(x,y,w+s*.9,s*1.5);
  c.fillStyle=fg; c.textBaseline='middle'; c.textAlign='left'; c.fillText(txt,x+s*.45,y+s*.8); c.textBaseline='alphabetic'; return w+s*.9; };
const rrect=(c,x,y,w,h,r)=>{ c.beginPath(); c.moveTo(x+r,y); c.arcTo(x+w,y,x+w,y+h,r); c.arcTo(x+w,y+h,x,y+h,r); c.arcTo(x,y+h,x,y,r); c.arcTo(x,y,x+w,y,r); c.closePath(); };
/* stroke y = fn(x) from x0 to x1 */
const curve=(c,x0,x1,st,fn)=>{ c.beginPath(); let first=true; for(let x=x0;x<=x1+1e-6;x+=st){ const y=fn(x); if(first){ c.moveTo(x,y); first=false; } else c.lineTo(x,y); } };
/* complex helpers for the frequency responses */
const cx=(re,im)=>({re,im});
const cmul=(a,b)=>cx(a.re*b.re-a.im*b.im,a.re*b.im+a.im*b.re);
const cdiv=(a,b)=>{ const d=b.re*b.re+b.im*b.im; return cx((a.re*b.re+a.im*b.im)/d,(a.im*b.re-a.re*b.im)/d); };
const cabs=a=>Math.hypot(a.re,a.im);
const dB=v=>20*Math.log10(Math.max(1e-6,v));

window.FX_TILES=window.FX_TILES||[];
window.FX_TILES.push(

/* DE-ESSER. Type poster, Ink on vermilion. The word SAYS as a voice waveform: the two S's are dense hiss (thin hairlines, high
   frequency), the vowels are wide smooth lobes. Reduction 6 dB (the default) on the s band only: the hiss halves in height,
   what it takes away is left as a Bone ghost, and the vowels do not move at all. */
{ id:'deesser', name:'De-esser', section:'Dynamics', isNew:true, still:2.4, loop:4.4,
  line:'Only the sharp s sounds are turned down, 6 dB here; the vowels between them are left exactly as they were.',
  make(px){
    const P=4.4, CY=45, R=rng(5153);
    const SEGS=[{x0:5,x1:24,k:'s',ch:'S'},{x0:28,x1:48,k:'v',ch:'A',a:24,per:5.0},{x0:52,x1:71,k:'v',ch:'Y',a:19,per:4.2},{x0:75,x1:95,k:'s',ch:'S'}];
    for(const s of SEGS) if(s.k==='s'){ s.h=[]; for(let x=s.x0;x<=s.x1+1e-6;x+=.62){ const p=(x-s.x0)/(s.x1-s.x0), env=Math.pow(Math.sin(Math.PI*clamp(p,.02,.98)),.5); s.h.push([x,33*env*(.45+.55*R())]); } }
    const red=u=>u<1?0:u<3.3?settle(seg(u,1,1.5)):1-E.inOut(seg(u,3.3,3.8));
    return (c,t)=>{
      const u=mod(t,P), r=red(u), g=Math.pow(10,-6*r/20); reset(c,px);
      c.fillStyle=VERM; c.fillRect(0,0,100,100);
      c.fillStyle=INK; c.globalAlpha=.4; c.fillRect(3,CY-.2,94,.4); c.globalAlpha=1;
      for(const s of SEGS){
        if(s.k==='s'){
          c.lineCap='butt'; c.lineWidth=.44;
          c.strokeStyle=BONE; c.beginPath();
          for(const [x,h] of s.h){ if(h*(1-g)>.08){ c.moveTo(x,CY-h); c.lineTo(x,CY-h*g); c.moveTo(x,CY+h*g); c.lineTo(x,CY+h); } }
          c.stroke();
          c.strokeStyle=INK; c.beginPath(); for(const [x,h] of s.h){ c.moveTo(x,CY-h*g); c.lineTo(x,CY+h*g); } c.stroke();
        } else {
          c.lineCap='round'; c.lineWidth=1.35; c.strokeStyle=INK;
          curve(c,s.x0,s.x1,.2,x=>{ const p=(x-s.x0)/(s.x1-s.x0), env=Math.pow(Math.sin(Math.PI*p),1.3); return CY-s.a*env*Math.sin(TAU*(x-s.x0)/s.per); });
          c.stroke();
        }
        c.font=SANS(13); c.fillStyle=INK; c.textAlign='center'; c.fillText(s.ch,(s.x0+s.x1)/2,94); c.textAlign='left';
      }
      tab(c,4,4,'6 kHz  '+(r>.02?'−'+Math.min(6,6*r).toFixed(1):'0.0')+' dB',4.4,INK,BONE);
    };
  } },

/* LIMITER. Broadcast bench, true black. Four drum hits; the yellow lines are the Ceiling (-1 dB). Off, the peaks run past it and
   the overs show in vermilion. On, the limiter's own gain (a look-ahead minimum, then a release back up) turns each hit down
   just enough to sit under the line, and the read-out gives the gain reduction. */
{ id:'limiter', name:'Limiter', section:'Dynamics', isNew:true, still:2.2, loop:4.4,
  line:'Peaks that would go over the Ceiling are turned down just enough to stay under it, so nothing gets past the line.',
  make(px){
    const P=4.4, CY=53, C=26, X0=4, X1=96, ST=.2, LA=Math.round(2/ST), REL=7;
    const HITS=[[8,1.7],[31,1.32],[54,1.78],[77,1.42]];
    const N=Math.round((X1-X0)/ST)+1, env=new Float32Array(N), sig=new Float32Array(N), g=new Float32Array(N), need=new Float32Array(N);
    for(let i=0;i<N;i++){ const x=X0+i*ST; let e=.2; for(const [h,a] of HITS){ const d=x-h; if(d>=-1.2) e=Math.max(e,d<0?a*(1+d/1.2):a*Math.exp(-d/13)); }
      env[i]=e; sig[i]=Math.sin(TAU*x/2.2+.7*Math.sin(x*.41))*(.84+.16*hash(i,3)); need[i]=Math.min(1,1/e); }
    let prev=1; for(let i=0;i<N;i++){ let la=1; for(let j=i;j<Math.min(N,i+LA);j++) la=Math.min(la,need[j]); const rel=prev+(1-prev)*(1-Math.exp(-ST/REL)); g[i]=Math.min(la,rel); prev=g[i]; }
    let gmin=1; for(let i=0;i<N;i++) gmin=Math.min(gmin,g[i]);
    const on=u=>u<.9?0:u<3.3?settle(seg(u,.9,1.35)):1-E.inOut(seg(u,3.3,3.75));
    return (c,t)=>{
      const u=mod(t,P), b=on(u); reset(c,px);
      c.fillStyle='#000'; c.fillRect(0,0,100,100);
      const path=()=>{ c.beginPath(); for(let i=0;i<N;i++){ const x=X0+i*ST, y=CY-env[i]*C*sig[i]*lerp(1,g[i],b); i?c.lineTo(x,y):c.moveTo(x,y); } };
      c.lineWidth=.6; c.strokeStyle=TEXT; path(); c.stroke();
      c.save(); c.beginPath(); c.rect(0,0,100,CY-C); c.rect(0,CY+C,100,100-(CY+C)); c.clip(); c.strokeStyle=VERM; c.lineWidth=.95; path(); c.stroke(); c.restore();
      c.fillStyle=YEL; c.fillRect(2,CY-C-.35,96,.7); c.fillRect(2,CY+C-.35,96,.7);
      c.font=MONO(4.2); c.fillStyle=YEL; c.textAlign='right'; c.fillText('CEILING −1.0',97,CY-C-2.2); c.textAlign='left';
      const gr=-dB(lerp(1,gmin,clamp(b)));
      c.font=MONO(4.4); c.fillStyle=TEXT; c.fillText('GR '+(gr>.05?'−'+gr.toFixed(1):' 0.0')+' dB',4,95.5);
    };
  } },

/* NOISE GATE. Comp sheets on green. The sound runs left to right through the gate: two Ink sheets that slam shut when what is
   at the gate falls under the Threshold (the yellow marks) and spring open for each word. Hold 0.05 s, Release 0.15 s, Floor 0:
   on the way out the hiss between the words is gone and each word still finishes before the gate closes. */
{ id:'noisegate', name:'Noise Gate', section:'Dynamics', isNew:true, still:1.1, loop:5,
  line:'The quiet hiss between words is muted, and each word is let through whole before the gate shuts again.',
  make(px){
    const P=5, L=100, ST=.25, NN=Math.round(L/ST), V=L/P, CY=52, A=30, GX=50, THR=.24;
    const WORDS=[[10,25,1],[47,57,.85],[73,87,.95]];
    const env=new Float32Array(NN), smp=new Float32Array(NN), G=new Float32Array(NN);
    for(let k=0;k<NN;k++){ const u=k*ST; let e=0; for(const [a,b,h] of WORDS){ if(u>a&&u<b){ const p=(u-a)/(b-a); e=Math.max(e,h*Math.pow(Math.sin(Math.PI*p),.6)*(.75+.25*Math.sin(p*17))); } }
      env[k]=e; const hiss=(hash(k,11)*2-1)*.14; smp[k]=e>0?e*Math.sin(TAU*u/1.75)*(.8+.2*hash(k,5))+hiss*.4:hiss; }
    /* gate state when sample k reached the gate: time runs as k falls (the sound moves right), so walk k downwards, twice round */
    const HOLD=.05*V/ST, RELD=.15*V/ST; let gs=0, hold=0;
    for(let pass=0;pass<2;pass++) for(let k=NN-1;k>=0;k--){ if(env[k]>THR){ gs=1; hold=HOLD; } else if(hold>0) hold--; else gs*=Math.exp(-1/RELD); G[k]=gs; }
    return (c,t)=>{
      const u=mod(t,P), shift=V*u, s0=Math.floor(shift/ST), fr=shift-s0*ST; reset(c,px);
      c.fillStyle=GREEN; c.fillRect(0,0,100,100);
      /* threshold marks on the way in */
      c.fillStyle=YEL; for(let x=4;x<GX-4;x+=3){ c.fillRect(x,CY-THR*A-.3,1.6,.6); c.fillRect(x,CY+THR*A-.3,1.6,.6); }
      c.lineWidth=.62; c.strokeStyle=BONE; c.beginPath(); let first=true;
      for(let j=0;j<=L/ST+1;j++){ const x=j*ST+fr; if(x>100.5) break; const k=((j-s0)%NN+NN)%NN; const y=CY-A*smp[k]*(x>GX?G[k]:1); if(first){ c.moveTo(x,y); first=false; } else c.lineTo(x,y); }
      c.stroke();
      /* the gate: its opening is the gate state of what is at it now */
      const kg=((Math.round((GX-fr)/ST)-s0)%NN+NN)%NN, o=G[kg], gap=lerp(0,40,o);
      c.fillStyle=INK; c.globalAlpha=.5; c.fillRect(GX-2.85,4,.4,92); c.fillRect(GX+2.45,4,.4,92); c.globalAlpha=1;
      c.fillRect(GX-2.6,4,5.2,Math.max(0,CY-4-gap)); c.fillRect(GX-2.6,CY+gap,5.2,Math.max(0,96-CY-gap));
      c.fillStyle=BONE; c.fillRect(GX-2.6,CY-gap-.5,5.2,.5); c.fillRect(GX-2.6,CY+gap,5.2,.5);
      c.font=MONO(4.2); c.fillStyle=BONE; c.fillText('IN',4,8.5); c.textAlign='right'; c.fillText('OUT',96,8.5); c.textAlign='left';
      tab(c,4,90,o>.5?'OPEN':'SHUT',4.2,INK,BONE);
    };
  } },

/* TREMOLO. Comp sheet on Bone: a channel fader rides up and down and the sound it lets through swells and dips with it, so the
   wave comes out in beads. Depth 0.7 (the default) takes the quiet point to 0.3 of full, -10.5 dB on the fader's own scale. Shown
   slowed down so the fader can be followed. */
{ id:'tremolo', name:'Tremolo', section:'Dynamics', isNew:true, still:1.25, loop:4,
  line:'The volume rises and falls over and over at a steady rate, so a held sound pulses.',
  make(px){
    const P=4, V=19, L=V*P, ST=.25, NN=Math.round(L/ST), DEP=.7, CY=50, A=33, WX=30, FX=15, FY0=12, FY1=88;
    const gain=tt=>1-DEP*(.5-.5*Math.cos(TAU*tt));            /* one cycle a second here */
    const yOf=g=>{ const d=-dB(g); return FY0+d/12*(FY1-FY0); };
    return (c,t)=>{
      const u=mod(t,P); reset(c,px);
      c.fillStyle=BONE; c.fillRect(0,0,100,100);
      /* the wave: what left the fader (x - WX) / V seconds ago */
      const s0=Math.floor(V*u/ST), fr=V*u-s0*ST;
      c.lineWidth=.62; c.strokeStyle=INK; c.beginPath(); let first=true;
      for(let j=0;;j++){ const x=WX+j*ST-(ST-fr); if(x<WX){ continue; } if(x>97) break; const tau=u-(x-WX)/V; const k=((j-s0)%NN+NN)%NN;
        const y=CY-A*gain(tau)*Math.sin(TAU*k*ST/1.9); if(first){ c.moveTo(x,y); first=false; } else c.lineTo(x,y); }
      c.stroke();
      /* the fader: track, dB scale, cap */
      c.fillStyle=INK; c.fillRect(FX-.6,FY0,1.2,FY1-FY0);
      c.font=MONO(3.8); c.textAlign='right'; c.textBaseline='middle';
      for(const d of [0,3,6,9,12]){ const y=FY0+d/12*(FY1-FY0); c.fillRect(FX-4.5,y-.2,2.4,.4); c.fillText(d?'−'+d:'0',FX-5.6,y+.2); }
      c.textAlign='left'; c.textBaseline='alphabetic';
      const y=yOf(gain(u));
      c.fillStyle=INK; c.fillRect(FX-5,y-4,10,8); c.fillStyle=VERM; c.fillRect(FX-5,y-.55,10,1.1);
      tab(c,WX,4,'DEPTH 0.70',4.2,INK,BONE);
    };
  } },

/* TRANCE GATE. Ink, keyframe yellow. The default pattern, Trance: xx-xx-x-xx-xx-x-, 16 steps a bar. The playhead steps through
   the row; a held pad (faint) comes out chopped into the pattern's blocks, which build up step by step and start again each bar. */
{ id:'trancegate', name:'Trance Gate', section:'Dynamics', isNew:true, still:1.95, loop:4,
  line:'A held sound is switched on and off in a rhythm, here the Trance pattern, sixteen steps to a bar.',
  make(px){
    const P=4, PAT='xx-xx-x-xx-xx-x-', X0=5, X1=95, CW=(X1-X0)/16, CY=60, A=21, SPS=8;
    const pad=x=>Math.sin(TAU*x/1.45)*(.82+.18*Math.sin(x*.21))*(.92+.08*Math.sin(x*.05+1));
    return (c,t)=>{
      const u=mod(t,P), step=Math.floor(u*SPS+1e-6)%16; reset(c,px);
      c.fillStyle=INK; c.fillRect(0,0,100,100);
      /* the input pad, faint */
      c.lineWidth=.55; c.strokeStyle=BONE; c.globalAlpha=.2; curve(c,X0,X1,.18,x=>CY-A*pad(x)); c.stroke(); c.globalAlpha=1;
      /* chopped output, up to the playhead */
      for(let i=0;i<=step;i++){ if(PAT[i]!=='x') continue; const a=X0+i*CW, b=a+CW;
        c.save(); c.beginPath(); c.rect(a,0,CW,100); c.clip(); c.strokeStyle=BONE; c.lineWidth=.6; curve(c,a-.5,b+.5,.18,x=>CY-A*pad(x)); c.stroke(); c.restore(); }
      /* the step row */
      for(let i=0;i<16;i++){ const x=X0+i*CW+.45, w=CW-.9, y=13, h=9;
        if(PAT[i]==='x'){ c.fillStyle=YEL; c.globalAlpha=i<=step?1:.45; c.fillRect(x,y,w,h); c.globalAlpha=1; }
        else { c.strokeStyle=BONE; c.globalAlpha=.35; c.lineWidth=.45; c.strokeRect(x+.22,y+.22,w-.44,h-.44); c.globalAlpha=1; } }
      const px0=X0+step*CW;
      c.fillStyle=BONE; c.fillRect(px0+.45,24,CW-.9,1.1);
      c.fillStyle=YEL; c.globalAlpha=.9; c.fillRect(px0+CW-.3,30,.6,60); c.globalAlpha=1;
      c.font=MONO(4.2); c.fillStyle=BONE; c.globalAlpha=.75; c.fillText('PATTERN  TRANCE',X0,8.8); c.globalAlpha=1;
      c.textAlign='right'; c.fillStyle=YEL; c.fillText(String(step+1).padStart(2,'0')+'/16',X1,96); c.textAlign='left';
    };
  } },

/* DISTORTION. Two-ink print on Bone: vermilion and Ink, overprinted. driveCurve: y = tanh(k x) / tanh(k), k = 0.35 x Drive.
   The Ink line is the clean wave; the vermilion is what comes out. Drive is keyed 0 to 30 (the default) on twos, so the round
   wave squares off into flat-topped blocks, holds, and comes back. */
{ id:'distortion', name:'Distortion', section:'Character', isNew:true, still:2.6, loop:4.6,
  line:'The wave is pushed harder than it can go, so its round tops are squashed flat into a gritty, square sound.',
  make(px){
    const P=4.6, X0=5, X1=95, CY=55, A=31, CYC=2;
    const R=rng(9061), SP=document.createElement('canvas'); SP.width=SP.height=px; const sp=SP.getContext('2d'); sp.setTransform(px/100,0,0,px/100,0,0);
    for(let i=0;i<420;i++){ const x=R()*100, y=R()*100, r=.1+R()*.25; sp.fillStyle='rgba(22,19,15,.3)'; sp.beginPath(); sp.arc(x,y,r,0,TAU); sp.fill(); }
    const drv=u=>{ const f=Math.floor(u*12)/12; return f<.8?0:f<1.9?30*E.out(seg(f,.8,1.9)):f<3.7?30:30*(1-E.inOut(seg(f,3.7,4.3))); };
    return (c,t)=>{
      const u=mod(t,P), d=drv(u), k=.35*d, nrm=Math.tanh(k); reset(c,px);
      c.fillStyle=BONE; c.fillRect(0,0,100,100);
      const sh=x=>{ const v=Math.sin(TAU*CYC*(x-X0)/(X1-X0)); return k<1e-3?v:Math.tanh(k*v)/nrm; };
      c.beginPath(); c.moveTo(X0,CY); for(let x=X0;x<=X1+1e-6;x+=.2) c.lineTo(x,CY-A*sh(x)); c.lineTo(X1,CY); c.closePath();
      c.fillStyle=VERM; c.fill();
      c.globalCompositeOperation='multiply';
      c.lineWidth=1.25; c.strokeStyle=INK; curve(c,X0+.7,X1+.7,.2,x=>CY+.6-A*Math.sin(TAU*CYC*(x-.7-X0)/(X1-X0))); c.stroke();
      c.fillStyle=INK; c.fillRect(X0,CY-.25,X1-X0,.5);
      c.globalCompositeOperation='source-over';
      c.drawImage(SP,0,0,100,100);
      tab(c,4,4,'DRIVE '+Math.round(d),4.6,INK,BONE);
    };
  } },

/* BIT CRUSH. Keyframe yellow, Ink. crushCurve: every value is rounded to the nearest of 2^bits steps across -1..1, so the wave
   becomes a staircase (amplitude only; the steps fall wherever the wave crosses a level). Bits keyed 16, 5, 4, 3 on hard cuts. */
{ id:'bitcrush', name:'Bit Crush', section:'Character', isNew:true, still:2.6, loop:4.4,
  line:'Every moment of the wave is rounded to a few fixed levels, so it turns into steps: the crunchy 8-bit sound.',
  make(px){
    const P=4.4, X0=4, X1=96, CY=54, A=40;
    const src=x=>{ const th=TAU*1.5*(x-X0)/(X1-X0); return .9*(Math.sin(th)+.32*Math.sin(2*th+.7))/1.17; };
    const bitsAt=u=>u<.8?16:u<1.25?5:u<1.7?4:u<3.8?3:16;
    return (c,t)=>{
      const u=mod(t,P), b=bitsAt(u), st=2/Math.pow(2,b); reset(c,px);
      c.fillStyle=YEL; c.fillRect(0,0,100,100);
      if(b<16){ c.fillStyle=INK; c.globalAlpha=.16; for(let v=-1;v<=1+1e-9;v+=st){ c.fillRect(X0,CY-A*v-.18,X1-X0,.36); } c.globalAlpha=1; }
      c.lineWidth=.55; c.strokeStyle=INK; c.globalAlpha=.45; curve(c,X0,X1,.25,x=>CY-A*src(x)); c.stroke(); c.globalAlpha=1;
      c.lineWidth=2.1; c.lineJoin='miter'; c.lineCap='butt'; c.strokeStyle=INK; c.beginPath(); let prev=null;
      for(let x=X0;x<=X1+1e-6;x+=.1){ const q=Math.round(src(x)/st)*st, y=CY-A*q; if(prev===null) c.moveTo(x,y); else if(Math.abs(y-prev)>1e-6){ c.lineTo(x,prev); c.lineTo(x,y); } else c.lineTo(x,y); prev=y; }
      c.stroke();
      tab(c,4,4,'BITS '+b,4.8,INK,YEL);
    };
  } },

/* LO-FI. A cassette on navy, reels turning, and the sound coming off it. lofiCurve at Amount keyed 0 to 0.6 (the default): the
   band closes toward the middle (the fine top detail goes) and the curve rounds the peaks, so a bright, spiky wave turns soft. */
{ id:'lofi', name:'Lo-Fi', section:'Character', isNew:true, still:2.6, loop:4.4,
  line:'The sound is narrowed and softly crushed, like an old cassette: the bright detail goes and the peaks round off.',
  make(px){
    const P=4.4, X0=6, X1=94, CY=80, A=13;
    const H=[[1,1,0],[2,.36,1.1],[9,.2,.4],[17,.12,2.2]];
    const amt=u=>u<.8?0:u<1.6?.6*E.inOut(seg(u,.8,1.6)):u<3.6?.6:.6*(1-E.inOut(seg(u,3.6,4.1)));
    const wave=(x,a)=>{ const th=TAU*3*(x-X0)/(X1-X0), hc=lerp(60,3.4,a/.6); let s=0;
      for(const [h,m,ph] of H){ const lp=1/Math.sqrt(1+Math.pow(h/hc,4)), hp=h<1.5?lerp(1,.8,a/.6):1; s+=m*lp*hp*Math.sin(h*th+ph); }
      s*=.62; const k=a*3; return k<1e-3?s:Math.tanh(k*s)/Math.tanh(k); };
    const reel=(c,x,y,r,ang)=>{ c.fillStyle=BONE; c.beginPath(); c.arc(x,y,r,0,TAU); c.fill();
      c.fillStyle=INK; c.beginPath(); c.arc(x,y,r*.42,0,TAU); c.fill();
      c.fillStyle=BONE; for(let i=0;i<6;i++){ const a=ang+i*TAU/6; c.save(); c.translate(x,y); c.rotate(a); c.fillRect(r*.2,-.45,r*.26,.9); c.restore(); }
      c.fillStyle=BONE; c.beginPath(); c.arc(x,y,r*.16,0,TAU); c.fill(); };
    return (c,t)=>{
      const u=mod(t,P), a=amt(u), ang=TAU*2*u/P/3; reset(c,px);
      c.fillStyle=NAVY; c.fillRect(0,0,100,100);
      /* the cassette */
      rrect(c,11,6,78,50,3.2); c.fillStyle=BONE; c.fill();
      c.fillStyle=VERM; c.fillRect(16,10,68,5.2);
      c.font=MONO(3.6); c.fillStyle=BONE; c.fillText('SIDE A',18,13.9);
      c.strokeStyle=INK; c.lineWidth=.45; c.strokeRect(16,10,68,30);
      rrect(c,29,20,42,15,2.2); c.fillStyle=INK; c.fill();
      reel(c,39.5,27.5,5.6,ang); reel(c,60.5,27.5,5.6,ang);
      c.beginPath(); c.moveTo(25,56); c.lineTo(29,46.5); c.lineTo(71,46.5); c.lineTo(75,56); c.closePath(); c.fillStyle='rgba(22,19,15,.16)'; c.fill();
      c.fillStyle=INK; for(const [hx,hy] of [[34,51.5],[66,51.5]]){ c.beginPath(); c.arc(hx,hy,1.5,0,TAU); c.fill(); }
      for(const [hx,hy] of [[14,9],[86,9],[14,53],[86,53]]){ c.beginPath(); c.arc(hx,hy,.8,0,TAU); c.fill(); }
      /* the sound */
      c.font=MONO(4); c.fillStyle=DIM; c.fillText('AMOUNT '+a.toFixed(2),X0,64);
      c.lineWidth=1.3; c.strokeStyle=TEXT; curve(c,X0,X1,.12,x=>CY-A*wave(x,a)); c.stroke();
    };
  } },

/* CHORUS. Chronophotograph: black and silver on a ruled time scale. One voice; then the chorus adds two copies a few
   milliseconds late, each slowly drifting in time (Rate 0.8 Hz, Depth 0.5), so one line becomes a thick braid. Voices 3. */
{ id:'chorus', name:'Chorus', section:'Character', isNew:true, still:2.4, loop:4.8,
  line:'Copies of the sound are laid over it, each a few milliseconds late and drifting, so one voice sounds like several.',
  make(px){
    const P=4.8, X0=4, X1=96, CY=50, A=24;
    const v=x=>{ const th=TAU*(x-X0)/34; return (Math.sin(th)+.42*Math.sin(2*th+1.1)+.18*Math.sin(5*th+.3))/1.38; };
    const show=(u,a)=>u<a?0:u<a+.06?1:u<3.7?1:u<4.2?1-E.inOut(seg(u,3.7,4.2)):0;
    return (c,t)=>{
      const u=mod(t,P); reset(c,px);
      c.fillStyle='#000'; c.fillRect(0,0,100,100);
      c.fillStyle='#fff'; c.globalAlpha=.15; for(let x=X0;x<=X1+1e-6;x+=9.2) c.fillRect(x-.15,10,.3,80); c.globalAlpha=1;
      c.fillStyle=SILVER; for(let x=X0,i=0;x<=X1+1e-6;x+=9.2,i++) c.fillRect(x-.2,90,.4,i%5===0?3.6:2);
      c.font=MONO(3.8); c.fillStyle=SILVER; c.fillText('0',X0-.9,98.5); c.fillText('10 ms',X0+9.2*5-1.2,98.5);
      const s1=show(u,.8), s2=show(u,1.1), lfo=Math.sin(TAU*u/2.4);
      const copies=[[s1,3.2+2.2*lfo,.62],[s2,6.0-2.4*Math.sin(TAU*u/2.4+1.9),.42]];
      for(const [s,dl,al] of copies){ if(s<=0) continue; const d=dl*s; c.lineWidth=1.4; c.strokeStyle=SILVER; c.globalAlpha=al*Math.min(1,s*1.4); curve(c,X0,X1,.25,x=>CY-A*v(x-d)); c.stroke(); }
      c.globalAlpha=1; c.lineWidth=1.9; c.strokeStyle='#f4f5f7'; curve(c,X0,X1,.25,x=>CY-A*v(x)); c.stroke();
      tab(c,4,3.5,'VOICES '+(1+(s1>0?1:0)+(s2>0?1:0)),4.3,SILVER,'#000');
    };
  } },

/* FLANGER. Coal, Bone, keyframe yellow read-out. The flanger's real frequency response, 0 to 5 kHz on a straight scale:
   H = 0.5 + 0.5 e^(-jwT) / (1 - 0.5 e^(-jwT)) (Feedback 0.5, Mix 0.5). Its notches fall every 1/T, so the spectrum is a comb,
   and as the delay T sweeps from 1.2 to 4 ms the teeth close up and spread: the jet whoosh. */
{ id:'flanger', name:'Flanger', section:'Character', isNew:true, still:1.3, loop:5,
  line:'A copy delayed by a few milliseconds cuts a comb of gaps through the sound, and the comb sweeps up and down: the jet whoosh.',
  make(px){
    const P=5, X0=5, X1=95, FMAX=5000, Y0=14, DBTOP=8, DBBOT=-30, YB=82, FB=.5;
    const yOf=d=>Y0+(DBTOP-clamp(d,DBBOT,DBTOP))/(DBTOP-DBBOT)*(YB-Y0);
    return (c,t)=>{
      const u=mod(t,P), T=(2.6-1.4*Math.cos(TAU*u/P))/1000; reset(c,px);
      c.fillStyle=COAL; c.fillRect(0,0,100,100);
      c.fillStyle=HAIR; c.fillRect(X0,yOf(0)-.15,X1-X0,.3);
      c.beginPath(); c.moveTo(X0,YB);
      for(let x=X0;x<=X1+1e-6;x+=.12){ const f=(x-X0)/(X1-X0)*FMAX, w=TAU*f*T, z=cx(Math.cos(w),-Math.sin(w));
        const wet=cdiv(z,cx(1-FB*z.re,-FB*z.im)), H=cx(.5+.5*wet.re,.5*wet.im); c.lineTo(x,yOf(dB(cabs(H)))); }
      c.lineTo(X1,YB); c.closePath(); c.fillStyle=BONE; c.fill();
      c.fillStyle=DIM; c.font=MONO(3.8); c.textAlign='center';
      for(let k=1;k<=4;k++){ const x=X0+k/5*(X1-X0); c.fillRect(x-.15,YB+1,.3,2); c.fillText(k+'k',x,YB+8); }
      c.textAlign='left';
      tab(c,4,3.5,'DELAY '+(T*1000).toFixed(1)+' ms',4.3,YEL,INK);
    };
  } },

/* PHASER. Viewer overlay on navy. A four-stage phaser's real response on a log scale, 100 Hz to 10 kHz: each all-pass stage turns
   the phase by 2 atan(f / fc), the sum cancels the dry sound where it reaches 180 and 540 degrees, so there are two broad notches
   (at 0.41 fc and 2.41 fc), and Feedback 0.4 lifts the peaks between them. fc sweeps; the yellow diamonds mark the notches. */
{ id:'phaser', name:'Phaser', section:'Character', isNew:true, still:1.6, loop:5,
  line:'Two smooth dips sweep slowly up and down through the sound, giving it a swirling, swooshing movement.',
  make(px){
    const P=5, X0=6, X1=94, L0=Math.log10(100), L1=Math.log10(10000), Y0=20, DBTOP=6, DBBOT=-30, YB=78, FB=.4, ST=4;
    const yOf=d=>Y0+(DBTOP-clamp(d,DBBOT,DBTOP))/(DBTOP-DBBOT)*(YB-Y0);
    const xOf=f=>X0+(Math.log10(f)-L0)/(L1-L0)*(X1-X0);
    const resp=(f,fc)=>{ const ph=-2*ST*Math.atan(f/fc), A=cx(Math.cos(ph),Math.sin(ph)), wet=cdiv(A,cx(1-FB*A.re,-FB*A.im)); return dB(cabs(cx(.5+.5*wet.re,.5*wet.im))); };
    return (c,t)=>{
      const u=mod(t,P), fc=Math.pow(10,Math.log10(800)+.3*Math.sin(TAU*u/P)); reset(c,px);
      c.fillStyle=NAVY; c.fillRect(0,0,100,100);
      c.fillStyle=HAIR; for(const f of [100,1000,10000]) c.fillRect(xOf(f)-.15,Y0-4,.3,YB-Y0+6);
      c.fillRect(X0,yOf(0)-.15,X1-X0,.3);
      c.fillStyle=DIM; c.font=MONO(3.8); c.textAlign='center'; c.fillText('100',xOf(100)+3,YB+8); c.fillText('1k',xOf(1000),YB+8); c.fillText('10k',xOf(10000)-3.5,YB+8); c.textAlign='left';
      const fy=x=>yOf(resp(Math.pow(10,L0+(x-X0)/(X1-X0)*(L1-L0)),fc));
      c.beginPath(); c.moveTo(X0,YB+2); for(let x=X0;x<=X1+1e-6;x+=.2) c.lineTo(x,fy(x)); c.lineTo(X1,YB+2); c.closePath(); c.fillStyle=TEXT; c.globalAlpha=.1; c.fill(); c.globalAlpha=1;
      c.lineWidth=1.8; c.strokeStyle=TEXT; curve(c,X0,X1,.2,fy); c.stroke();
      for(const m of [Math.tan(Math.PI/8),Math.tan(3*Math.PI/8)]){ const f=fc*m; if(f<100||f>10000) continue; const x=xOf(f), y=yOf(DBBOT)+4.5;
        c.fillStyle=YEL; c.beginPath(); c.moveTo(x,y-2.2); c.lineTo(x+2.2,y); c.lineTo(x,y+2.2); c.lineTo(x-2.2,y); c.closePath(); c.fill(); }
      const n=fc*Math.tan(Math.PI/8);
      c.font=MONO(4.3); c.fillStyle=TEXT; c.fillText('NOTCH '+Math.round(n)+' Hz',X0-1,10);
    };
  } },

/* VIBRATO. Cut paper: green, Bone, and a gold pitch line. The wave's own spacing squeezes and stretches as its pitch is pushed up
   and down (Depth 0.3), on threes; the gold line above traces the pitch the ear hears. Off, held, on, held, off. */
{ id:'vibrato', name:'Vibrato', section:'Character', isNew:true, still:2.3, loop:4.5,
  line:'The pitch is bent up and down, quickly and evenly, so a held note wavers like a singer’s.',
  make(px){
    const P=4.5, X0=5, X1=95, CY=60, A=19, LAM=10.5, LM=45, BETA=.36*LM/LAM;
    const dep=u=>u<.7?0:u<3.5?settle(seg(u,.7,1.2)):1-E.inOut(seg(u,3.5,3.95));
    return (c,t)=>{
      const u0=mod(t,P), u=Math.floor(u0*8)/8, d=dep(u0), ph=TAU*u/P*3; reset(c,px);
      c.fillStyle=GREEN; c.fillRect(0,0,100,100);
      const phase=x=>TAU*(x-X0)/LAM+d*BETA*Math.sin(TAU*(x-X0)/LM-ph);
      c.lineWidth=2.2; c.strokeStyle=BONE; curve(c,X0,X1,.15,x=>CY-A*Math.sin(phase(x))); c.stroke();
      /* the pitch the ear hears: d(phase)/dx, around its mean */
      c.lineWidth=1.5; c.strokeStyle=GOLD; curve(c,X0,X1,.3,x=>23-7*d*Math.cos(TAU*(x-X0)/LM-ph)); c.stroke();
      c.font=MONO(3.9); c.fillStyle=GOLD; c.fillText('PITCH',X0,11);
      tab(c,X0,89,'DEPTH '+(.3*clamp(d)).toFixed(2),4.2,GOLD,INK);
    };
  } },

/* AUTO-WAH. Cut paper on vermilion: Ink and Bone. The wah's band-pass (Resonance 5) on a log scale from 100 Hz to 8 kHz; each
   note that hits opens it from Base 500 Hz up toward 3 kHz (Base + Range) and it falls back as the note dies. The pedal under it
   rocks heel to toe with the same envelope, which is what the effect does by itself. */
{ id:'autowah', name:'Auto-Wah', section:'Character', isNew:true, still:.62, loop:4.4,
  line:'A filter peak jumps up with every note and falls back as it fades: the guitar wah pedal, working by itself.',
  make(px){
    const P=4.4, X0=6, X1=94, L0=2, L1=Math.log10(8000), Y0=16, YB=56, Q=5, HITS=[.3,1.5,2.1,3.3];
    const xOf=f=>X0+(Math.log10(f)-L0)/(L1-L0)*(X1-X0);
    const envAt=u=>{ let e=0; for(const h of HITS){ for(const hh of [h,h-P]){ const d=u-hh; if(d>=0) e=Math.max(e,d<.04?d/.04:Math.exp(-(d-.04)/.42)); } } return e; };
    const bp=(f,fc)=>{ const r=f/fc; return (r/Q)/Math.sqrt((1-r*r)*(1-r*r)+(r/Q)*(r/Q)); };
    const yOf=d=>Y0+clamp(-d,0,22)/22*(YB-Y0);
    return (c,t)=>{
      const u=mod(t,P), e=envAt(u), fc=500+2500*e; reset(c,px);
      c.fillStyle=VERM; c.fillRect(0,0,100,100);
      const fy=x=>yOf(dB(bp(Math.pow(10,L0+(x-X0)/(X1-X0)*(L1-L0)),fc)));
      c.beginPath(); c.moveTo(X0,YB); for(let x=X0;x<=X1+1e-6;x+=.2) c.lineTo(x,fy(x)); c.lineTo(X1,YB); c.closePath(); c.fillStyle=INK; c.fill();
      c.fillStyle=INK; c.fillRect(X0,YB,X1-X0,.5);
      c.font=MONO(4.2); c.fillStyle=INK; const lab=fc>=1000?(fc/1000).toFixed(1)+' kHz':Math.round(fc)+' Hz';
      c.textAlign='right'; c.fillText(lab,96,10); c.textAlign='left';
      /* the pedal: a low body and a treadle pivoting on it, heel down = Base, toe down = the top of the Range */
      const ang=lerp(-6,6,e)*Math.PI/180;
      rrect(c,13,85,74,10,1.6); c.fillStyle=INK; c.fill();
      c.fillRect(48,80,8,6);
      c.save(); c.translate(52,80.5); c.rotate(ang);
      rrect(c,-39,-5.2,78,5.6,1.4); c.fillStyle=INK; c.fill();
      rrect(c,-37,-4.4,74,3,.8); c.fillStyle=BONE; c.fill();
      c.fillStyle=INK; for(let i=-33;i<=33;i+=5.5) c.fillRect(i-.35,-4.4,.7,3);
      c.restore();
      c.fillStyle=BONE; c.beginPath(); c.arc(52,82.6,1.3,0,TAU); c.fill();
    };
  } },

/* RING MOD. Pen plotter on Bone, Ink pen and a red pen for the operators. The sound times a 220 Hz sine is the ring-modulated
   sound: the plotter draws the voice, the carrier, then their product, and holds the finished figure. */
{ id:'ringmod', name:'Ring Mod', section:'Character', isNew:true, still:4.2, loop:4.8,
  line:'The sound is multiplied by a steady tone, which turns it metallic and clangy: the classic robot voice.',
  make(px){
    const P=4.8, X0=16, X1=95, ROWS=[[17,8.5],[45,7],[78,15]], SPAN=X1-X0;
    const a=x=>{ const th=TAU*(x-X0)/40; return .62*Math.sin(th)+.38*Math.sin(2.1*th+.6); };
    const car=x=>Math.sin(TAU*(x-X0)/6.6);
    const fns=[a,car,x=>a(x)*car(x)];
    /* the finished figure holds across the loop point; a hard cut clears the sheet at 0.6 s and the pen starts again */
    const T=[[.75,1.55],[1.65,2.45],[2.55,3.75]];
    return (c,t)=>{
      const u0=mod(t,P), u=u0<.6?P:u0; reset(c,px);
      c.fillStyle=BONE; c.fillRect(0,0,100,100);
      c.font=MONO(9); c.fillStyle=VERM; c.textAlign='center'; c.textBaseline='middle';
      if(u>=T[1][0]-.1) c.fillText('×',7.5,ROWS[1][0]+.5);
      if(u>=T[2][0]-.1) c.fillText('=',7.5,ROWS[2][0]+.5);
      c.textAlign='left'; c.textBaseline='alphabetic';
      let head=null;
      for(let r=0;r<3;r++){ const p=seg(u,T[r][0],T[r][1]); if(p<=0) continue; const xe=X0+SPAN*p, [cy,amp]=ROWS[r];
        c.fillStyle=INK; c.beginPath(); c.arc(X0,cy-amp*fns[r](X0),.55,0,TAU); c.fill();
        c.lineWidth=r===2?1.05:.85; c.strokeStyle=INK; curve(c,X0,xe,.15,x=>cy-amp*fns[r](x)); c.stroke();
        if(p<1) head=[xe,cy-amp*fns[r](xe)]; }
      if(head){ c.fillStyle=INK; c.beginPath(); c.arc(head[0],head[1],1.1,0,TAU); c.fill(); }
      c.font=MONO(3.8); c.fillStyle=INK; c.globalAlpha=.8; c.textAlign='right'; c.fillText('FIG. 2   220 Hz',X1,97); c.textAlign='left'; c.globalAlpha=1;
    };
  } },

/* VOCAL REMOVE. Comp sheets on Coal. A song laid out left to right as the stereo picture: guitar left, keys right, the voice and
   the bass in the middle. Vocal Remove cancels what is in the middle, and Keep Bass (on by default, below 180 Hz) keeps the bass:
   the VOX sheet drops out, its place stays marked, and the BASS sheet behind it stays. */
{ id:'vocalremove', name:'Vocal Remove', section:'Character', isNew:true, still:2.4, loop:4.8,
  line:'What sits in the middle of the mix, usually the voice, is cancelled out, and the bass and the sides stay: a karaoke track.',
  make(px){
    const P=4.8, Y0=17, Y1=88, CARDS=[[5,29,'GTR'],[38,62,'VOX'],[71,95,'KEYS']];
    const mini=(c,x0,x1,cy,amp,per,seed)=>{ c.lineWidth=.5; c.strokeStyle=INK; c.beginPath(); let i=0;
      for(let x=x0;x<=x1+1e-6;x+=.3,i++){ const env=Math.pow(Math.sin(Math.PI*(x-x0)/(x1-x0)),.7)*(.55+.45*hash(Math.floor(x/2.4),seed)); const y=cy-amp*env*Math.sin(TAU*x/per); i?c.lineTo(x,y):c.moveTo(x,y); } c.stroke(); };
    const drop=u=>u<1.0?0:u<1.5?E.in(seg(u,1.0,1.5)):u<3.6?1:1-settle(seg(u,3.6,4.3));
    return (c,t)=>{
      const u=mod(t,P), dd=drop(u); reset(c,px);
      c.fillStyle=COAL; c.fillRect(0,0,100,100);
      c.font=MONO(3.8); c.fillStyle=DIM; c.fillText('L',5,10); c.textAlign='center'; c.fillText('C',50,10); c.textAlign='right'; c.fillText('R',95,10); c.textAlign='left';
      c.fillStyle=HAIR; c.fillRect(9,8.6,36,.35); c.fillRect(55,8.6,36,.35);
      /* the bass sheet, behind the voice */
      c.fillStyle='#cfc9bb'; c.fillRect(38,66,24,Y1-66); mini(c,40,60,79,4.5,4.2,3);
      tab(c,38,66,'BASS',3.6,INK,BONE);
      /* the hole the voice leaves */
      if(dd>.02){ c.setLineDash([1.4,1.2]); c.lineWidth=.45; c.strokeStyle=DIM; c.strokeRect(38.2,Y0+.2,23.6,66-Y0-.4); c.setLineDash([]); }
      for(const [x0,x1,lab] of CARDS){ const voice=lab==='VOX', dy=voice?dd*110:0, y1=voice?66:Y1;
        if(dy>100) continue;
        c.save(); c.translate(0,dy); if(voice){ c.translate(50,Y0); c.rotate(dd*.35); c.translate(-50,-Y0); }
        c.fillStyle=BONE; c.fillRect(x0,Y0,x1-x0,y1-Y0);
        mini(c,x0+2,x1-2,voice?42:(Y0+y1)/2+2,voice?11:12,voice?2.6:lab==='GTR'?3.4:3.0,voice?7:lab==='GTR'?1:2);
        tab(c,x0,Y0,lab,3.6,voice?VERM:INK,voice?INK:BONE);
        c.restore(); }
    };
  } },

/* PITCH SHIFT. Ink, Bone and keyframe yellow. A keyboard on its side: the lit key is the pitch. Semitones keyed 0 to +12 and back:
   the lit key climbs an octave, and the same stretch of time now holds twice as many waves (2^(12/12) = 2), with the original
   left as a faint line. The length does not change, only the pitch. */
{ id:'pitch', name:'Pitch Shift', section:'Character', isNew:true, still:2.3, loop:4.6,
  line:'The sound is moved up or down in pitch without changing its speed: here a whole octave up, +12 semitones.',
  make(px){
    const P=4.6, KX0=4, KX1=22, KY0=6, KY1=94, NW=15, WH=(KY1-KY0)/NW, X0=29, X1=96, CY=50, A=27, CYC=2.5;
    /* white keys bottom to top: C3 D E F G A B C4 D E F G A B C5 */
    const BLACK=[0,1,3,4,5];            /* a black key above white key i (within the octave) */
    const st=u=>u<.8?0:u<1.6?12*E.inOut(seg(u,.8,1.6)):u<3.6?12:12*(1-E.inOut(seg(u,3.6,4.2)));
    const WHITE_ST=[0,2,4,5,7,9,11];
    const keyOf=s=>{ const r=Math.round(s), o=Math.floor(r/12), n=((r%12)+12)%12; const wi=WHITE_ST.indexOf(n); return wi>=0?{w:7+o*7+wi}:{b:7+o*7+WHITE_ST.findIndex(v=>v===n-1)}; };
    const v=th=>(Math.sin(th)+.35*Math.sin(2*th+.8))/1.25;
    return (c,t)=>{
      const u=mod(t,P), s=st(u), k=keyOf(s); reset(c,px);
      c.fillStyle=INK; c.fillRect(0,0,100,100);
      for(let i=0;i<NW;i++){ const y=KY1-(i+1)*WH; c.fillStyle=(k.w===i)?YEL:BONE; c.fillRect(KX0,y+.3,KX1-KX0,WH-.6); }
      for(let i=0;i<NW-1;i++){ if(!BLACK.includes(i%7)) continue; const y=KY1-(i+1)*WH; c.fillStyle=(k.b===i)?YEL:INK; c.fillRect(KX0,y-1.7,11,3.4);
        if(k.b!==i){ c.strokeStyle=BONE; c.lineWidth=.3; c.strokeRect(KX0,y-1.7,11,3.4); } }
      c.font=MONO(3.4); c.fillStyle=INK; c.fillText('C4',KX1-5.4,KY1-7*WH-1.4); c.fillText('C5',KX1-5.4,KY1-14*WH-1.4);
      /* the original, faint, and the shifted wave over the same length */
      c.lineWidth=.7; c.strokeStyle=BONE; c.globalAlpha=.3; curve(c,X0,X1,.2,x=>CY-A*v(TAU*CYC*(x-X0)/(X1-X0))); c.stroke(); c.globalAlpha=1;
      const r=Math.pow(2,s/12);
      c.lineWidth=1.7; c.strokeStyle=BONE; curve(c,X0,X1,.12,x=>CY-A*v(TAU*CYC*r*(x-X0)/(X1-X0))); c.stroke();
      const lab=(s>=.5?'+':'')+Math.round(s)+' ST';
      tab(c,X0,4,lab,4.6,YEL,INK);
    };
  } }

);
})();
