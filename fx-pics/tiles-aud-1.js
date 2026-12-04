/* FreeMotion audio effect pictures, set 1 of 3: EQ / Filter (9), Space / Stereo (8), and the first three of Dynamics.
   Same contract and house style as the 238 visual pictures (fx-pics/): each tile fills its own square, one accent, Courier tabs
   for furniture, a decisive move then a hold. Drawn in 0..100 units, pure canvas 2D, deterministic (hash / vnoise / rng, never
   Math.random), no ctx.filter, every loop seamless.
   Where a curve is drawn it is the real filter: the RBJ biquads Web Audio builds (lowshelf, highshelf, peaking, lowpass,
   highpass, bandpass, notch) evaluated at 48 kHz, with the defaults js/audio-fx.js uses (Bass at 200 Hz, Treble at 3 kHz;
   Low at 250 Hz, Mid 1 kHz width 1, High at 4 kHz; Graphic EQ bells Q 1 an octave apart from 31 Hz; Telephone 300 to 3400 Hz;
   Hum Remover 50 Hz and 4 harmonics; Compressor 4:1). */
(function(){ 'use strict';
const {TAU,clamp,lerp,seg,E,rng,hash,vnoise}=window.FXK;

const BONE='#e7e2d5', INK='#16130f', COAL='#0c0c0d', NAVY='#161c28', HAIR='#2b3547', TEXT='#eef2f8', DIM='#8b96a8',
      VERM='#e4471d', YEL='#ffce4a', TEAL='#29d9bb', BLACK='#000000', OFF='#6d685c';
const MONO=s=>'bold '+s+'px "Courier Prime","Courier New",monospace';
const mod=(t,P)=>((t%P)+P)%P;
const reset=(c,px)=>{ c.setTransform(px/100,0,0,px/100,0,0); c.globalAlpha=1; c.globalCompositeOperation='source-over';
  c.imageSmoothingEnabled=true; c.lineCap='butt'; c.lineJoin='miter'; c.setLineDash([]); c.textAlign='left'; c.textBaseline='alphabetic'; };
/* a damped settle: 0 to 1 with one small overshoot (the visual set's own) */
const settle=p=>p<=0?0:p>=1?1:1-Math.pow(2,-8.5*p)*Math.cos(p*9.5);
/* keyframes [[time,value,ease?],...]; the ease belongs to the segment that ends on that key */
function track(keys){ return m=>{ if(m<=keys[0][0]) return keys[0][1];
  for(let i=1;i<keys.length;i++){ const b=keys[i]; if(m<=b[0]){ const a=keys[i-1]; return lerp(a[1],b[1],(b[2]||E.inOut)(seg(m,a[0],b[0]))); } }
  return keys[keys.length-1][1]; }; }
/* the same, in the log domain (frequencies) */
function ftrack(keys){ const T=track(keys.map(k=>[k[0],Math.log(k[1]),k[2]])); return m=>Math.exp(T(m)); }
function tab(c,x,y,txt,s,bg,fg){ c.font=MONO(s); const w=c.measureText(txt).width; if(bg){ c.fillStyle=bg; c.fillRect(x,y,w+s*.9,s*1.5); }
  c.fillStyle=fg; c.textBaseline='middle'; c.textAlign='left'; c.fillText(txt,x+s*.45,y+s*.8); c.textBaseline='alphabetic'; return w+s*.9; }
function label(c,x,y,txt,s,fg,align){ c.font=MONO(s); c.fillStyle=fg; c.textAlign=align||'left'; c.textBaseline='alphabetic'; c.fillText(txt,x,y); c.textAlign='left'; }
function rrect(c,x,y,w,h,r){ c.beginPath(); c.moveTo(x+r,y); c.arcTo(x+w,y,x+w,y+h,r); c.arcTo(x+w,y+h,x,y+h,r); c.arcTo(x,y+h,x,y,r); c.arcTo(x,y,x+w,y,r); c.closePath(); }
const hz=f=>f>=1000?((f>=9950?Math.round(f/1000):Math.round(f/100)/10)+' KHZ'):(Math.round(f/10)*10+' HZ');
const dbs=v=>(v>0.05?'+':v<-0.05?'−':'')+Math.abs(v).toFixed(Math.abs(v)<9.95?1:0)+' DB';

/* ---- the biquads Web Audio builds (RBJ cookbook), at 48 kHz. lowpass/highpass Q is in dB, as Web Audio reads it ---- */
const FS=48000;
function bq(type,f0,Q,g){
  const w=TAU*Math.min(f0,FS*.49)/FS, cs=Math.cos(w), sn=Math.sin(w), A=Math.pow(10,(g||0)/40), sA=Math.sqrt(A);
  let b0,b1,b2,a0,a1,a2,al;
  switch(type){
    case 'lowpass':  al=sn/(2*Math.pow(10,(Q||0)/20)); b0=(1-cs)/2; b1=1-cs; b2=b0; a0=1+al; a1=-2*cs; a2=1-al; break;
    case 'highpass': al=sn/(2*Math.pow(10,(Q||0)/20)); b0=(1+cs)/2; b1=-(1+cs); b2=b0; a0=1+al; a1=-2*cs; a2=1-al; break;
    case 'bandpass': al=sn/(2*Q); b0=al; b1=0; b2=-al; a0=1+al; a1=-2*cs; a2=1-al; break;
    case 'notch':    al=sn/(2*Q); b0=1; b1=-2*cs; b2=1; a0=1+al; a1=-2*cs; a2=1-al; break;
    case 'peaking':  al=sn/(2*Q); b0=1+al*A; b1=-2*cs; b2=1-al*A; a0=1+al/A; a1=-2*cs; a2=1-al/A; break;
    case 'lowshelf': al=sn/2*Math.SQRT2;
      b0=A*((A+1)-(A-1)*cs+2*sA*al); b1=2*A*((A-1)-(A+1)*cs); b2=A*((A+1)-(A-1)*cs-2*sA*al);
      a0=(A+1)+(A-1)*cs+2*sA*al; a1=-2*((A-1)+(A+1)*cs); a2=(A+1)+(A-1)*cs-2*sA*al; break;
    default: /* highshelf */ al=sn/2*Math.SQRT2;
      b0=A*((A+1)+(A-1)*cs+2*sA*al); b1=-2*A*((A-1)+(A+1)*cs); b2=A*((A+1)+(A-1)*cs-2*sA*al);
      a0=(A+1)-(A-1)*cs+2*sA*al; a1=2*((A-1)-(A+1)*cs); a2=(A+1)-(A-1)*cs-2*sA*al;
  }
  return [b0/a0,b1/a0,b2/a0,a1/a0,a2/a0];
}
function magDb(k,f){ const w=TAU*f/FS, c1=Math.cos(w), s1=Math.sin(w), c2=Math.cos(2*w), s2=Math.sin(2*w);
  const nr=k[0]+k[1]*c1+k[2]*c2, ni=-(k[1]*s1+k[2]*s2), dr=1+k[3]*c1+k[4]*c2, di=-(k[3]*s1+k[4]*s2);
  return 10*Math.log10((nr*nr+ni*ni)/(dr*dr+di*di)+1e-30); }
const mag=(k,f)=>Math.pow(10,magDb(k,f)/20);
/* a log frequency axis, 20 Hz to 20 kHz across [x0,x1] */
const LF=Math.log(1000);
const xOfF=(f,x0,x1)=>x0+(x1-x0)*Math.log(f/20)/LF;
const fOfX=(x,x0,x1)=>20*Math.exp(LF*(x-x0)/(x1-x0));
function path(c,pts){ c.beginPath(); pts.forEach((p,i)=>i?c.lineTo(p[0],p[1]):c.moveTo(p[0],p[1])); }

window.FX_TILES=window.FX_TILES||[];
window.FX_TILES.push(

/* ================================================= EQ / FILTER ================================================= */

/* BASS & TREBLE. Two knobs, cut paper on Ink; under them the two shelves they drive, the real curve. */
{ id:'bassTreble', name:'Bass & Treble', section:'EQ / Filter', isNew:true, still:3.5, loop:5,
  line:'Bass turns up and the low end swells; then Treble turns up and the top lifts: two shelves, at 200 Hz and 3 kHz.',
  make(px){
    const P=5;
    const bass=track([[.6,0],[1.5,12,settle],[4.0,12],[4.6,0]]);
    const treb=track([[1.9,0],[2.8,9,settle],[4.0,9],[4.6,0]]);
    const X0=7, X1=93, Y0=85, K=1.45;
    const ang=g=>-Math.PI/2+(g/24)*(Math.PI*.75);
    function knob(c,x,y,g,name){
      /* the scale: 9 ticks, -24..+24 dB */
      c.strokeStyle=BONE; c.lineCap='butt';
      for(let i=0;i<=8;i++){ const a=ang(-24+i*6), r0=i===4?17.6:18.4, r1=20.6; c.globalAlpha=i===4?.9:.42; c.lineWidth=i===4?1.1:.8;
        c.beginPath(); c.moveTo(x+Math.cos(a)*r0,y+Math.sin(a)*r0); c.lineTo(x+Math.cos(a)*r1,y+Math.sin(a)*r1); c.stroke(); }
      c.globalAlpha=1;
      /* how far it is turned, as an arc from 0 dB */
      if(Math.abs(g)>.05){ c.strokeStyle=VERM; c.lineWidth=2.6; c.beginPath(); c.arc(x,y,15.4,ang(0),ang(g),g<0); c.stroke(); }
      c.fillStyle=BONE; c.beginPath(); c.arc(x,y,12.2,0,TAU); c.fill();
      const a=ang(g); c.strokeStyle=INK; c.lineWidth=2.6; c.lineCap='round';
      c.beginPath(); c.moveTo(x+Math.cos(a)*3.6,y+Math.sin(a)*3.6); c.lineTo(x+Math.cos(a)*9.6,y+Math.sin(a)*9.6); c.stroke(); c.lineCap='butt';
      label(c,x,y+28.5,name,4.6,BONE,'center');
    }
    return (c,t)=>{ reset(c,px); const m=mod(t,P), gb=bass(m), gt=treb(m);
      c.fillStyle=INK; c.fillRect(0,0,100,100);
      knob(c,27,31,gb,'BASS'); knob(c,73,31,gt,'TREBLE');
      const lo=bq('lowshelf',200,0,gb), hi=bq('highshelf',3000,0,gt), pts=[];
      for(let i=0;i<=120;i++){ const x=X0+(X1-X0)*i/120, f=fOfX(x,X0,X1); pts.push([x,Y0-K*(magDb(lo,f)+magDb(hi,f))]); }
      /* 0 dB and the two corners */
      c.strokeStyle=BONE; c.globalAlpha=.35; c.lineWidth=.6; c.beginPath(); c.moveTo(X0,Y0); c.lineTo(X1,Y0); c.stroke();
      c.globalAlpha=.55; for(const f of [200,3000]){ const x=xOfF(f,X0,X1); c.beginPath(); c.moveTo(x,Y0+1.6); c.lineTo(x,Y0+3.6); c.stroke(); }
      c.globalAlpha=1;
      label(c,xOfF(200,X0,X1),Y0+9,'200',3.8,'#a9a397','center'); label(c,xOfF(3000,X0,X1),Y0+9,'3K',3.8,'#a9a397','center');
      c.fillStyle=VERM; c.globalAlpha=.22; path(c,pts); c.lineTo(X1,Y0); c.lineTo(X0,Y0); c.closePath(); c.fill(); c.globalAlpha=1;
      c.strokeStyle=VERM; c.lineWidth=2.1; c.lineJoin='round'; path(c,pts); c.stroke();
    };
  } },

/* 3-BAND EQ. The app's own gizmos on navy: the real curve (low shelf 250 Hz, bell 1 kHz width 1, high shelf 4 kHz), a square
   handle per band, the band being moved named in a tab. */
{ id:'eq3', name:'3-Band EQ', section:'EQ / Filter', isNew:true, still:3.8, loop:5.2,
  line:'Three handles on one curve: the Mid lifts into a bell at 1 kHz, the Low drops, the High lifts.',
  make(px){
    const P=5.2;
    const mid=track([[.5,0],[1.3,10,settle],[4.4,10],[5.0,0]]);
    const low=track([[1.6,0],[2.3,-9,settle],[4.4,-9],[5.0,0]]);
    const high=track([[2.6,0],[3.3,6,settle],[4.4,6],[5.0,0]]);
    const X0=5, X1=95, Y0=50, K=1.75;
    return (c,t)=>{ reset(c,px); const m=mod(t,P), gl=low(m), gm=mid(m), gh=high(m);
      c.fillStyle=NAVY; c.fillRect(0,0,100,100);
      /* decades and 0 dB: every line measures */
      c.strokeStyle=HAIR; c.lineWidth=.6;
      for(const f of [100,1000,10000]){ const x=xOfF(f,X0,X1); c.beginPath(); c.moveTo(x,16); c.lineTo(x,82); c.stroke(); }
      c.beginPath(); c.moveTo(X0,Y0); c.lineTo(X1,Y0); c.stroke();
      label(c,xOfF(100,X0,X1),89,'100',3.9,DIM,'center'); label(c,xOfF(1000,X0,X1),89,'1K',3.9,DIM,'center'); label(c,xOfF(10000,X0,X1),89,'10K',3.9,DIM,'center');
      const ks=[bq('lowshelf',250,0,gl),bq('peaking',1000,1,gm),bq('highshelf',4000,0,gh)], pts=[];
      for(let i=0;i<=140;i++){ const x=X0+(X1-X0)*i/140, f=fOfX(x,X0,X1); let d=0; for(const k of ks) d+=magDb(k,f); pts.push([x,Y0-K*d]); }
      c.fillStyle=TEXT; c.globalAlpha=.1; path(c,pts); c.lineTo(X1,Y0); c.lineTo(X0,Y0); c.closePath(); c.fill(); c.globalAlpha=1;
      c.strokeStyle=TEXT; c.lineWidth=1.7; c.lineJoin='round'; path(c,pts); c.stroke();
      const act=m<1.6||m>=4.4?1:m<2.6?0:2, H=[[250,gl,'LOW'],[1000,gm,'MID'],[4000,gh,'HIGH']];
      H.forEach((h,i)=>{ const x=xOfF(h[0],X0,X1); let d=0; for(const k of ks) d+=magDb(k,h[0]); const y=Y0-K*d;
        if(i===act){ c.strokeStyle=TEAL; c.lineWidth=.8; c.strokeRect(x-4.2,y-4.2,8.4,8.4); }
        c.fillStyle=TEAL; c.fillRect(x-2.3,y-2.3,4.6,4.6); });
      tab(c,5,5,H[act][2]+' '+dbs(H[act][1]),4.4,HAIR,TEXT);
    };
  } },

/* GRAPHIC EQ. Two-ink print on Bone: ten sliders an octave apart, the caps in vermilion overprinting the ink curve the ten Q 1
   bells really make. */
{ id:'graphiceq', name:'Graphic EQ', section:'EQ / Filter', isNew:true, still:3.4, loop:5.2,
  line:'Ten sliders from 31 Hz to 16 kHz slide into a smile, deep bass and air up, the middle down, and the curve follows.',
  make(px){
    const P=5.2, F=[31.25,62.5,125,250,500,1000,2000,4000,8000,16000], LB=['31','62','125','250','500','1K','2K','4K','8K','16K'];
    const SMILE=[7,5.5,2.5,-1,-3,-3.5,-1.5,2,5,7.5];
    const XA=12, DX=8.6, YC=44, K=2.3;
    const gAt=(m,i)=>{ const up=settle(seg(m,.5+i*.075,1.15+i*.075)), dn=E.inOut(seg(m,3.9+i*.05,4.35+i*.05)); return SMILE[i]*(up-dn); };
    return (c,t)=>{ reset(c,px); const m=mod(t,P), g=F.map((_,i)=>gAt(m,i));
      c.fillStyle=BONE; c.fillRect(0,0,100,100);
      /* slots, the 0 dB marks, the range */
      c.strokeStyle=INK; c.lineWidth=.8;
      for(let i=0;i<10;i++){ const x=XA+i*DX; c.beginPath(); c.moveTo(x,YC-28); c.lineTo(x,YC+28); c.stroke();
        c.beginPath(); c.moveTo(x-2,YC); c.lineTo(x+2,YC); c.stroke(); }
      label(c,6.4,YC-26.6,'+12',3.3,INK,'right'); label(c,6.4,YC+1.2,'0',3.3,INK,'right'); label(c,6.4,YC+29,'−12',3.3,INK,'right');
      /* the curve the bells make, on the same axis: the sliders are octaves, so equal steps are a log axis */
      const ks=F.map((f,i)=>bq('peaking',f,1,g[i])), pts=[];
      for(let i=0;i<=150;i++){ const x=XA+DX*9*i/150, f=31.25*Math.pow(2,(x-XA)/DX); let d=0; for(const k of ks) d+=magDb(k,f); pts.push([x,clamp(YC-K*d,YC-30,YC+30)]); }
      c.strokeStyle=INK; c.lineWidth=1.5; c.lineJoin='round'; path(c,pts); c.stroke();
      /* the caps, overprinted */
      c.globalCompositeOperation='multiply';
      for(let i=0;i<10;i++){ const x=XA+i*DX, y=YC-K*g[i]; c.fillStyle=VERM; c.fillRect(x-3.3,y-2,6.6,4); }
      c.globalCompositeOperation='source-over';
      for(let i=0;i<10;i++){ const x=XA+i*DX, y=YC-K*g[i]; c.fillStyle=BONE; c.fillRect(x-3.3,y-.3,6.6,.6); }
      for(let i=0;i<10;i++) label(c,XA+i*DX,82,LB[i],3.4,INK,'center');
      label(c,XA-3.3,93,'GRAPHIC EQ · Q 1',3.6,INK,'left');
    };
  } },

/* LOW-PASS. Pen plotter on Coal: a sound with a low swell, a middle and a bright fizz on top. The cutoff comes down and the
   fizz goes, the swell is left. Each partial is scaled by the real lowpass at its frequency. */
{ id:'lowpass', name:'Low-Pass', section:'EQ / Filter', isNew:true, still:3.0, loop:5,
  line:'The cutoff comes down from 20 kHz to 700 Hz: the bright fizz on top of the sound is cut and the low swell is left.',
  make(px){
    const P=5, X0=6, X1=94, YC=38, A=12.5;
    const PART=[[180,2,1,0],[1400,7,.38,1.1],[7200,29,.42,.4]];   /* [Hz, cycles across, level, phase] */
    const fc=ftrack([[.7,20000],[1.7,700],[3.6,700],[4.3,20000]]);
    return (c,t)=>{ reset(c,px); const m=mod(t,P), f=fc(m), k=bq('lowpass',f,1), sc=m/P;
      c.fillStyle=COAL; c.fillRect(0,0,100,100);
      const amp=PART.map(p=>p[2]*mag(k,p[0])), pts=[];
      for(let i=0;i<=320;i++){ const u=i/320, x=X0+(X1-X0)*u; let y=0; PART.forEach((p,j)=>{ y+=amp[j]*Math.sin(TAU*(p[1]*(u+sc))+p[3]); }); pts.push([x,YC-A*y]); }
      c.strokeStyle=TEXT; c.lineWidth=1.25; c.lineJoin='round'; path(c,pts); c.stroke();
      c.fillStyle=TEXT; c.beginPath(); c.arc(pts[0][0],pts[0][1],1,0,TAU); c.fill();
      /* the response, 0 to -30 dB */
      const R0=72, RK=.62, rp=[];
      for(let i=0;i<=120;i++){ const x=X0+(X1-X0)*i/120; rp.push([x,R0-RK*Math.max(-30,magDb(k,fOfX(x,X0,X1)))]); }
      c.strokeStyle=DIM; c.lineWidth=.5; c.beginPath(); c.moveTo(X0,R0); c.lineTo(X1,R0); c.stroke();
      c.strokeStyle=TEXT; c.lineWidth=.9; path(c,rp); c.stroke();
      const xc=xOfF(f,X0,X1); c.fillStyle=TEXT; c.beginPath(); c.arc(Math.min(xc,X1),R0-RK*Math.max(-30,magDb(k,f)),1.3,0,TAU); c.fill();
      label(c,X0,96,'CUTOFF '+hz(f),4.2,TEXT,'left');
    };
  } },

/* HIGH-PASS. Ink on vermilion: the same kind of sound drawn as a filled wave. The cutoff climbs to 1.2 kHz and the big low
   swell (the rumble) is taken out, leaving the thin fast part on the centre line. */
{ id:'highpass', name:'High-Pass', section:'EQ / Filter', isNew:true, still:3.1, loop:5,
  line:'The cutoff climbs from 20 Hz to 1.2 kHz: the big low rumble is taken out and only the thin, fast part of the sound is left.',
  make(px){
    const P=5, X0=0, X1=100, YC=60, A=24;
    const PART=[[60,2,1,.3],[900,9,.24,0],[5200,27,.17,1.7]];
    const fc=ftrack([[.7,20],[1.7,1200],[3.6,1200],[4.3,20]]);
    return (c,t)=>{ reset(c,px); const m=mod(t,P), f=fc(m), k=bq('highpass',f,1), sc=-m/P;
      c.fillStyle=VERM; c.fillRect(0,0,100,100);
      const amp=PART.map(p=>p[2]*mag(k,p[0])), pts=[];
      for(let i=0;i<=360;i++){ const u=i/360, x=X0+(X1-X0)*u; let y=0; PART.forEach((p,j)=>{ y+=amp[j]*Math.sin(TAU*(p[1]*(u+sc))+p[3]); }); pts.push([x,YC-A*y]); }
      c.fillStyle=INK; path(c,pts); c.lineTo(X1,YC); c.lineTo(X0,YC); c.closePath(); c.fill();
      c.strokeStyle=INK; c.lineWidth=.6; c.beginPath(); c.moveTo(0,YC); c.lineTo(100,YC); c.stroke();
      /* the response strip, top: 0 to -30 dB */
      const R0=9, RK=.5, RX0=6, RX1=94, rp=[];
      for(let i=0;i<=120;i++){ const x=RX0+(RX1-RX0)*i/120; rp.push([x,R0-RK*Math.max(-30,magDb(k,fOfX(x,RX0,RX1)))]); }
      c.lineWidth=1.1; c.lineJoin='round'; path(c,rp); c.stroke();
      c.lineWidth=.4; c.beginPath(); c.moveTo(RX0,R0); c.lineTo(RX1,R0); c.stroke();
      label(c,RX0,31,'CUTOFF '+hz(f),4.2,INK,'left');
    };
  } },

/* BAND-PASS. Comp sheets: a yellow spectrum on Coal; two Bone sheets slam in from the sides and leave a slot round 1.2 kHz,
   then the slot travels (the Frequency moved), and the sheets part again. */
{ id:'bandpass', name:'Band-Pass', section:'EQ / Filter', isNew:true, still:1.7, loop:5.2,
  line:'Everything outside one band is shut out: only the slot round 1.2 kHz plays, and moving the Frequency moves the slot.',
  make(px){
    const P=5.2, X0=6, X1=94, NB=30, BASE=86, HW=12;
    const open=track([[.5,0],[1.2,1,settle],[4.15,1],[4.75,0]]);
    const fc=ftrack([[2.0,1200],[2.7,4200],[3.3,4200],[3.9,1200]]);
    const lvl=[]; for(let i=0;i<NB;i++){ const p=i/(NB-1); lvl.push(.92-.42*p+.12*Math.exp(-Math.pow((p-.42)/.12,2))+.06*vnoise(i*.9,3)); }
    return (c,t)=>{ reset(c,px); const m=mod(t,P), o=open(m), f=fc(m), fr=Math.floor(m*12);
      c.fillStyle=COAL; c.fillRect(0,0,100,100);
      const bw=(X1-X0)/NB;
      c.fillStyle=YEL;
      for(let i=0;i<NB;i++){ const h=56*lvl[i]*(.86+.14*hash(i*13+fr*7,4)); c.fillRect(X0+i*bw+.5,BASE-h,bw-1.1,h); }
      c.fillStyle=YEL; c.globalAlpha=.5; c.fillRect(X0,BASE+1.4,X1-X0,.6); c.globalAlpha=1;
      const xc=xOfF(f,X0,X1), L=lerp(-4,xc-HW,o), R=lerp(104,xc+HW,o);
      /* the sheets: flat Bone, a 1-unit Ink edge, a hard shadow on the Coal */
      c.fillStyle='rgba(0,0,0,.45)'; c.fillRect(L,0,1.6,100); c.fillRect(R-1.6,0,1.6,100);
      c.fillStyle=BONE; c.fillRect(-1,0,L+1,100); c.fillRect(R,0,102-R,100);
      c.fillStyle=INK; c.fillRect(L-1,0,1,100); c.fillRect(R,0,1,100);
      if(o>.02){ c.save(); c.beginPath(); c.rect(0,0,Math.max(0,L-1),100); c.clip(); tab(c,L-14,6,'CUT',4.2,INK,BONE); c.restore();
        c.save(); c.beginPath(); c.rect(R+1,0,100,100); c.clip(); tab(c,R+3,6,'CUT',4.2,INK,BONE); c.restore();
        c.save(); c.beginPath(); c.rect(0,0,Math.max(0,L-1),100); c.clip(); label(c,L-3,95,hz(f),4.2,INK,'right'); c.restore(); }
    };
  } },

/* NOTCH. Pen plotter on Bone: a spectrum with one whistle sticking out of it at 1 kHz. The red pen draws the notch's real
   response (Q 8) across the top; as it passes 1 kHz the whistle drops and nothing else moves. */
{ id:'notch', name:'Notch', section:'EQ / Filter', isNew:true, still:3.2, loop:5,
  line:'One narrow cut at 1 kHz: the whistle sticking out of the sound drops away and everything either side of it stays.',
  make(px){
    const P=5, X0=6, X1=94, BASE=88, F0=1000, Q=8, k=bq('notch',F0,Q), XN=xOfF(F0,X0,X1);
    const PEN0=.6, PEN1=1.9, CUT=4.3, YT=15, TK=.55;
    const base=x=>{ const u=(x-X0)/(X1-X0); return 14+9*Math.exp(-Math.pow((u-.3)/.22,2))-6*u+2.2*vnoise(u*9,11)+1.1*vnoise(u*23,12); };
    const spike=x=>26*Math.exp(-Math.pow((x-XN)/.9,2));
    return (c,t)=>{ reset(c,px); const m=mod(t,P), fr=Math.floor(m*12), drawn=m>=PEN0&&m<CUT;
      const penX=lerp(X0,X1,seg(m,PEN0,PEN1)), on=drawn?clamp((penX-XN+1)/3):0;
      c.fillStyle=BONE; c.fillRect(0,0,100,100);
      /* the spectrum, ink, the whistle scaled by the notch where the pen has drawn it */
      const pts=[];
      for(let i=0;i<=260;i++){ const x=X0+(X1-X0)*i/260, f=fOfX(x,X0,X1), g=lerp(1,Math.max(.32,mag(k,f)),on);   /* drawn on a 10 dB floor, so the cut reads as a dip, not a hairline */
        const tw=.92+.08*hash(fr,9); pts.push([x,BASE-(base(x)*(.97+.03*hash(i+fr*31,2))+spike(x)*tw)*g]); }
      c.strokeStyle=INK; c.lineWidth=1.25; c.lineJoin='round'; path(c,pts); c.stroke();
      c.fillStyle=INK; c.beginPath(); c.arc(pts[0][0],pts[0][1],1,0,TAU); c.fill();
      c.lineWidth=.5; c.beginPath(); c.moveTo(X0,BASE+2); c.lineTo(X1,BASE+2); c.moveTo(XN,BASE+2); c.lineTo(XN,BASE+4); c.stroke();
      label(c,XN,BASE+9,'1 KHZ',3.8,INK,'center');
      /* the red pen: the notch's response, 0 to -40 dB */
      if(drawn){ const rp=[];
        for(let i=0;i<=400;i++){ const x=X0+(X1-X0)*i/400; if(x>penX) break; rp.push([x,YT-TK*Math.max(-40,magDb(k,fOfX(x,X0,X1)))]); }
        c.strokeStyle=VERM; c.lineWidth=1.25; path(c,rp); c.stroke();
        c.fillStyle=VERM; c.beginPath(); c.arc(X0,YT,1,0,TAU); c.fill();
        if(m<PEN1){ const last=rp[rp.length-1]; c.beginPath(); c.arc(last[0],last[1],1.5,0,TAU); c.fill(); } }
      label(c,X1,8,'Q 8',3.8,INK,'right');
    };
  } },

/* HUM REMOVER. Broadcast bench, true black: a scope trace of a voice riding on 50 Hz mains hum, and the hum's spectrum, 50,
   100, 150, 200 Hz. The four notches cut in one by one, on the frame, and the trace goes flat under the voice. */
{ id:'humremove', name:'Hum Remover', section:'EQ / Filter', isNew:true, still:3.0, loop:5,
  line:'The steady 50 Hz mains hum and its harmonics are cut, one notch each, and the voice is left on a flat line.',
  make(px){
    const P=5, X0=6, X1=94, YC=33, HA=[1,.48,.32,.22], PH=[0,.9,2.1,.4], ON=[1.0,1.2,1.4,1.6], BACK=4.2;
    return (c,t)=>{ reset(c,px); const m=mod(t,P), fr=Math.floor(m*25);
      c.fillStyle=BLACK; c.fillRect(0,0,100,100);
      const cut=ON.map(o=>m>=o&&m<BACK);
      /* the scope */
      c.strokeStyle='#3a404c'; c.lineWidth=.5; c.strokeRect(X0,10,X1-X0,46);
      c.beginPath(); c.moveTo(X0,YC); c.lineTo(X1,YC); c.stroke();
      for(let i=1;i<10;i++){ const x=X0+(X1-X0)*i/10; c.beginPath(); c.moveTo(x,YC-1); c.lineTo(x,YC+1); c.stroke(); }
      const e1=.55+.45*vnoise(fr*.31,5), e2=.5+.5*vnoise(fr*.27+9,6), pts=[];
      for(let i=0;i<=300;i++){ const u=i/300, s=u*.06; let h=0;
        for(let k=0;k<4;k++) if(!cut[k]) h+=HA[k]*Math.sin(TAU*50*(k+1)*s+PH[k]);
        const env=Math.max(0,e1*Math.sin(Math.PI*clamp(u*1.6))+e2*Math.sin(Math.PI*clamp(u*1.8-.8)));
        const v=env*(Math.sin(TAU*230*s+fr)+.5*Math.sin(TAU*690*s+1+fr*.7)+.3*Math.sin(TAU*1450*s+fr*1.3));
        pts.push([X0+(X1-X0)*u,YC-10*h-5.2*v]); }
      c.strokeStyle=TEXT; c.lineWidth=1.15; c.lineJoin='round'; path(c,pts); c.stroke();
      /* the hum's spectrum, 0 to 250 Hz */
      const SB=86, SX=f=>X0+(X1-X0)*f/250;
      c.strokeStyle='#3a404c'; c.lineWidth=.5; c.beginPath(); c.moveTo(X0,SB); c.lineTo(X1,SB); c.stroke();
      for(let k=0;k<4;k++){ const x=SX(50*(k+1));
        if(!cut[k]){ c.fillStyle=YEL; c.fillRect(x-1.1,SB-22*HA[k]-2,2.2,22*HA[k]+2); }
        else { c.strokeStyle=YEL; c.lineWidth=.8; c.beginPath(); c.moveTo(x-2.4,SB-5.5); c.lineTo(x,SB-1.2); c.lineTo(x+2.4,SB-5.5); c.stroke(); }
        label(c,x,SB+7,String(50*(k+1)),3.6,DIM,'center'); }
      label(c,X1,SB+7,'HZ',3.6,DIM,'right');
    };
  } },

/* TELEPHONE. A handset, cut paper on navy, and under it the voice's spectrum: the line closes to 300 to 3400 Hz (the real two
   Q 1 filters) and the bite steps what is left. */
{ id:'telephone', name:'Telephone', section:'EQ / Filter', isNew:true, still:2.6, loop:5,
  line:'The voice is squeezed into the narrow band a phone line carries, 300 to 3400 Hz, with a little bite: thin, boxy, far away.',
  make(px){
    const P=5, X0=6, X1=94, NB=30, BASE=93, H=19;
    const close=track([[.6,0],[1.4,1,settle],[4.1,1],[4.6,0]]);
    const lvl=[]; for(let i=0;i<NB;i++){ const p=i/(NB-1); lvl.push(.55+.4*Math.exp(-Math.pow((p-.38)/.2,2))-.15*p+.08*vnoise(i*.8,21)); }
    function handset(c){
      c.save(); c.translate(47,35); c.rotate(-.33);
      c.fillStyle=BONE; c.strokeStyle=BONE; c.lineCap='round';
      c.lineWidth=9; c.beginPath(); c.moveTo(-20,-3); c.quadraticCurveTo(0,-13,20,-3); c.stroke();
      for(const s of [-1,1]){ c.save(); c.scale(s,1);
        c.beginPath(); c.moveTo(-27,-5); c.lineTo(-13,-5); c.quadraticCurveTo(-11,4,-12,9.5); c.lineTo(-36,9.5); c.quadraticCurveTo(-36,1,-27,-5); c.closePath(); c.fill();
        c.restore(); }
      /* the grilles, Navy on Bone */
      c.fillStyle=NAVY; for(const s of [-1,1]) for(let j=0;j<3;j++){ c.beginPath(); c.arc(s*(-24)+(j-1)*5.2,7.2,1.05,0,TAU); c.fill(); }
      c.restore();
    }
    function cord(c){ c.strokeStyle=BONE; c.lineWidth=.9; c.lineJoin='round'; c.beginPath();
      for(let i=0;i<=420;i++){ const s=i/420, bx=lerp(73,103,s), by=lerp(52,63,s)+10*Math.sin(Math.PI*s)*.6, a=TAU*11*s;
        const x=bx+2.2*Math.cos(a), y=by+2.2*Math.sin(a)*1.25; i?c.lineTo(x,y):c.moveTo(x,y); } c.stroke(); }
    return (c,t)=>{ reset(c,px); const m=mod(t,P), o=close(m), fr=Math.floor(m*12);
      c.fillStyle=NAVY; c.fillRect(0,0,100,100);
      cord(c); handset(c);
      const lc=Math.exp(lerp(Math.log(20),Math.log(300),o)), hc=Math.exp(lerp(Math.log(20000),Math.log(3400),o));
      const hp=bq('highpass',lc,1), lp=bq('lowpass',hc,1), bw=(X1-X0)/NB;
      for(let i=0;i<NB;i++){ const x=X0+i*bw, f=fOfX(x+bw/2,X0,X1); let h=H*lvl[i]*(.88+.12*hash(i*7+fr*5,3))*mag(hp,f)*mag(lp,f);
        if(o>.5) h=Math.round(h/3.2)*3.2;
        c.fillStyle=BONE; c.fillRect(x+.45,BASE-h,bw-.9,h); }
      for(const f of [lc,hc]){ const x=xOfF(f,X0,X1); if(x<X0+.5||x>X1-.5) continue; c.fillStyle=VERM; c.fillRect(x-.5,BASE-H-4,1,H+5); }
      if(o>.3){ c.globalAlpha=clamp((o-.3)/.3); label(c,xOfF(300,X0,X1)-1.6,BASE-H-1.6,'300',3.6,BONE,'right'); label(c,xOfF(3400,X0,X1)+1.6,BASE-H-1.6,'3400',3.6,BONE,'left'); c.globalAlpha=1; }
    };
  } },

/* ================================================= SPACE / STEREO ================================================= */

/* REVERB. A room in plan, Bone walls on Coal. One clap; its wavefronts and their reflections (the image sources, to the third
   order) spread, bounce and fade; under the room the tail the clap leaves, drawn as it happens. */
{ id:'reverb', name:'Reverb', section:'Space / Stereo', isNew:true, still:1.05, loop:4.4,
  line:'One clap in a room: the sound bounces off every wall, the reflections pile up and fade into a tail about 2 s long.',
  make(px){
    const P=4.4, RX0=8, RX1=92, RY0=8, RY1=70, SX=31, SY=46, CLAP=.3, V=52, LIFE=2.6, ORD=3;
    const img=(n,a,b,s)=>{ const L=b-a; return n%2===0?a+n*L+(s-a):a+(n+1)*L-(s-a); };
    const IM=[]; for(let i=-ORD;i<=ORD;i++) for(let j=-ORD;j<=ORD;j++){ const o=Math.abs(i)+Math.abs(j); if(o<=ORD) IM.push([img(i,RX0,RX1,SX),img(j,RY0,RY1,SY),o]); }
    const TAIL=[]; const R=rng(707); for(let i=0;i<84;i++) TAIL.push(.55+.45*R());
    return (c,t)=>{ reset(c,px); const m=mod(t,P), age=m-CLAP;
      c.fillStyle=COAL; c.fillRect(0,0,100,100);
      if(age>=0&&age<LIFE){ const r=V*age, fade=Math.pow(1-age/LIFE,1.4);
        c.save(); c.beginPath(); c.rect(RX0,RY0,RX1-RX0,RY1-RY0); c.clip();
        c.strokeStyle=BONE;
        for(const q of IM){ for(let j=0;j<3;j++){ const rr=r-j*2.6; if(rr<=0) continue;
          c.globalAlpha=.95*fade*Math.pow(.62,q[2])*(1-j*.3); c.lineWidth=j?.7:1.4;
          c.beginPath(); c.arc(q[0],q[1],rr,0,TAU); c.stroke(); } }
        c.restore(); c.globalAlpha=1; }
      /* the walls, a doorway in the bottom one */
      c.strokeStyle=BONE; c.lineWidth=1.6; c.lineJoin='miter';
      c.beginPath(); c.moveTo(62,RY1); c.lineTo(RX1,RY1); c.lineTo(RX1,RY0); c.lineTo(RX0,RY0); c.lineTo(RX0,RY1); c.lineTo(50,RY1); c.stroke();
      const pop=age>=0&&age<.25?1+.6*(1-age/.25):1;
      c.fillStyle=VERM; c.beginPath(); c.arc(SX,SY,2.3*pop,0,TAU); c.fill();
      /* the tail, as it is heard */
      const TX0=8, TW=84, TB=93, show=clamp(age/LIFE)*TW;
      c.strokeStyle='#3b3a36'; c.lineWidth=.5; c.beginPath(); c.moveTo(TX0,TB+.5); c.lineTo(TX0+TW,TB+.5); c.stroke();
      if(age>=0){ c.fillStyle=VERM; c.fillRect(TX0,TB-14,1.1,14);
        c.fillStyle=BONE; for(let i=2;i<TW;i++){ if(i>show) break; const a=i/TW*LIFE, h=12.5*Math.exp(-a/.55)*TAIL[i]*(i<6?1.2:1); if(h<.3) continue; c.fillRect(TX0+i,TB-h,.62,h); } }
      label(c,92,99,'2.0 S',3.6,'#8f8a7e','right');
    };
  } },

/* ECHO / DELAY. The timeline on Bone: a word, then its repeats every 0.35 s, each 60 % of the last, appearing as the playhead
   reaches them; the dashed line is the feedback's decay. */
{ id:'delay', name:'Echo / Delay', section:'Space / Stereo', isNew:true, still:2.9, loop:4.6,
  line:'The sound comes back again and again, every 0.35 s, each repeat quieter than the one before (Feedback 60 %).',
  make(px){
    const P=4.6, X0=8, STEP=14.5, YC=52, A=24, FB=.6, N=6, BW=10, T0=.3, SPEED=STEP/.35;
    const burst=[]; const R=rng(31); for(let i=0;i<12;i++){ const u=i/11; burst.push((u<.14?.35+u/.14*.65:Math.exp(-(u-.14)*2.6))*(.72+.28*R())); }
    return (c,t)=>{ reset(c,px); const m=mod(t,P), ph=X0-1+(m-T0)*SPEED;
      c.fillStyle=BONE; c.fillRect(0,0,100,100);
      /* the ruler */
      c.strokeStyle=INK; c.lineWidth=.6; c.beginPath(); c.moveTo(4,16); c.lineTo(96,16); c.stroke();
      for(let n=0;n<N;n++){ const x=X0+n*STEP; c.beginPath(); c.moveTo(x,12.5); c.lineTo(x,16); c.stroke();
        if(n%2===0) label(c,x,10.5,n?(n*.35).toFixed(2).replace(/^0/,''):'0',3.4,INK,'left'); }
      label(c,96,10.5,'S',3.4,INK,'right');
      /* the decay the feedback sets */
      c.setLineDash([1.2,1.6]); c.strokeStyle=INK; c.lineWidth=.5; c.beginPath();
      for(let i=0;i<=60;i++){ const x=X0+3+i/60*(N-1)*STEP, a=A*Math.pow(FB,(x-X0-3)/STEP); i?c.lineTo(x,YC-a):c.moveTo(x,YC-a); } c.stroke(); c.setLineDash([]);
      c.fillStyle=INK;
      for(let n=0;n<N;n++){ const x0=X0+n*STEP, born=ph>=x0; if(!born) continue;
        const k=settle(clamp((ph-x0)/12)), a=A*Math.pow(FB,n)*k;
        for(let i=0;i<burst.length;i++){ const h=Math.max(.5,a*burst[i]); c.fillRect(x0+i*(BW/12),YC-h,.62,2*h); } }
      c.fillStyle=INK; c.globalAlpha=.25; c.fillRect(4,YC-.25,92,.5); c.globalAlpha=1;
      if(ph<99){ c.fillStyle=VERM; c.fillRect(ph-.45,13,.9,72); }
      tab(c,5,86,'TIME 0.35 S',4.2,INK,BONE);
      label(c,95,91.5,'FEEDBACK 60 %',3.6,INK,'right');
    };
  } },

/* PING-PONG DELAY. Two speaker cabinets on Ink; the sound starts in the middle and its echoes bounce left, right, left, each
   one smaller, and each cabinet's cone kicks as an echo lands. */
{ id:'pingpong', name:'Ping-Pong Delay', section:'Space / Stereo', isNew:true, still:2.1, loop:4.6,
  line:'The echoes bounce from the left speaker to the right and back, each one quieter, so the repeats swing across the room.',
  make(px){
    const P=4.6, T0=.25, HOP=.5, NH=5, FB=.72, CLEAR=4.2;
    const LP=[25,58], RP=[75,58], CP=[50,90];
    const ends=[]; let from=CP; for(let i=0;i<NH;i++){ const to=i%2===0?LP:RP; ends.push([from,to]); from=to; }
    const hh=i=>i===0?30:34*Math.pow(FB,i-1)+3;
    const at=(i,s)=>{ const [a,b]=ends[i]; return [lerp(a[0],b[0],s),lerp(a[1],b[1],s)-hh(i)*4*s*(1-s)]; };
    function cab(c,x,lab,kick){ c.fillStyle=BONE; rrect(c,x,28,20,48,1.8); c.fill();
      c.fillStyle=INK; c.beginPath(); c.arc(x+10,38.5,3,0,TAU); c.fill();
      const r=7.2+1.6*kick; c.beginPath(); c.arc(x+10,57,r,0,TAU); c.fill();
      c.fillStyle=BONE; c.beginPath(); c.arc(x+10,57,2.3+.7*kick,0,TAU); c.fill();
      label(c,x+10,73,lab,4,INK,'center'); }
    return (c,t)=>{ reset(c,px); const m=mod(t,P), u=m-T0;
      c.fillStyle=INK; c.fillRect(0,0,100,100);
      let kL=0, kR=0;
      for(let i=0;i<NH;i++){ const land=T0+(i+1)*HOP, d=m-land; if(d>=0&&d<.4){ const k=Math.exp(-d*9)*Math.pow(FB,i); if(i%2===0) kL=Math.max(kL,k); else kR=Math.max(kR,k); } }
      cab(c,3,'L',kL); cab(c,77,'R',kR);
      if(u>=0&&m<CLEAR){ const done=Math.min(NH,u/HOP);
        /* the path so far, every hop lower than the last */
        c.setLineDash([1.1,1.7]); c.strokeStyle=VERM; c.lineWidth=.7; c.globalAlpha=.75;
        for(let i=0;i<NH&&i<done;i++){ const p=Math.min(1,done-i); c.beginPath(); for(let j=0;j<=30;j++){ const q=at(i,j/30*p); j?c.lineTo(q[0],q[1]):c.moveTo(q[0],q[1]); } c.stroke(); }
        c.setLineDash([]); c.globalAlpha=1;
        if(done<NH){ const i=Math.floor(done), q=at(i,done-i), r=4.6*Math.pow(FB,i)+.8; c.fillStyle=VERM; c.beginPath(); c.arc(q[0],q[1],r,0,TAU); c.fill(); } }
      label(c,50,98,'TIME 0.30 S',3.6,'#8f8a7e','center');
    };
  } },

/* STEREO WIDTH. Broadcast bench: a goniometer (M up, S across, L and R on the diagonals). Width goes 0 (mono, one vertical
   line), to 150 %: the same sound spreads sideways. */
{ id:'width', name:'Stereo Width', section:'Space / Stereo', isNew:true, still:2.6, loop:5,
  line:'Width opens the sound up: from mono, one line up the middle of the scope, out past normal stereo to 150 %.',
  make(px){
    const P=5, CX=50, CY=47, K=31, N=900;
    const W=track([[.8,0],[1.7,1.5,settle],[3.9,1.5],[4.5,0]]);
    const R=rng(4242), PT=[];
    for(let i=0;i<N;i++){ const g=()=>{ let s=0; for(let j=0;j<4;j++) s+=R(); return (s-2)/1.15; }; PT.push([g()*.46,g()*.38]); }
    return (c,t)=>{ reset(c,px); const m=mod(t,P), w=W(m), fr=Math.floor(m*25);
      c.fillStyle=BLACK; c.fillRect(0,0,100,100);
      /* graticule: the diamond, M, S, L, R */
      c.strokeStyle='#3a404c'; c.lineWidth=.55;
      c.beginPath(); c.moveTo(CX,CY-K); c.lineTo(CX+K,CY); c.lineTo(CX,CY+K); c.lineTo(CX-K,CY); c.closePath(); c.stroke();
      c.beginPath(); c.moveTo(CX,CY-K); c.lineTo(CX,CY+K); c.moveTo(CX-K,CY); c.lineTo(CX+K,CY); c.stroke();
      label(c,CX,CY-K-2.2,'M',3.8,DIM,'center'); label(c,CX-K/2-3,CY-K/2-2,'L',3.8,DIM,'right'); label(c,CX+K/2+3,CY-K/2-2,'R',3.8,DIM,'left');
      c.fillStyle=TEXT;
      for(let i=0;i<N;i++){ if((i*7+fr*13)%5===0) continue; const p=PT[i]; let x=p[1]*w, y=p[0];
        if(Math.abs(x)+Math.abs(y)>.96) continue;   /* past full scale: off the scope, as a real one clips */
        c.globalAlpha=.75; c.fillRect(CX+x*K-.45,CY-y*K-.45,.9,.9); }
      c.globalAlpha=1;
      label(c,6,95,'WIDTH '+Math.round(w*100)+' %',4.2,TEXT,'left');
    };
  } },

/* CHANNEL UTILITY. A patch bay on Ink: left and right in at the top, out at the bottom, each with its own signal drawn beside
   it. The cables swap ends (Channels: Swap), hold, and swap back. */
{ id:'channelutility', name:'Channel Utility', section:'Space / Stereo', isNew:true, still:2.8, loop:5,
  line:'Channels set to Swap: the two cables cross, so what was on the left speaker plays on the right and the right on the left.',
  make(px){
    const P=5, XL=30, XR=70, YI=24, YO=76;
    const sw=track([[.8,0],[1.6,1,settle],[3.8,1],[4.5,0,settle]]);
    function jack(c,x,y){ c.strokeStyle=BONE; c.lineWidth=1.2; c.beginPath(); c.arc(x,y,4.4,0,TAU); c.stroke(); }
    function sig(c,x,y,fast,col){ c.strokeStyle=col; c.lineWidth=1.1; c.lineJoin='round'; c.beginPath();
      for(let i=0;i<=40;i++){ const u=i/40, v=fast?Math.sign(Math.sin(TAU*3*u))*.85:Math.sin(TAU*1.5*u); const X=x-8+16*u, Y=y-2.4*v; i?c.lineTo(X,Y):c.moveTo(X,Y); } c.stroke(); }
    function cable(c,x0,x1,lift,col){ c.strokeStyle=col; c.lineWidth=3.2; c.lineCap='round';
      c.beginPath(); c.moveTo(x0,YI); c.bezierCurveTo(x0,YI+26,x1,YO-26-lift,x1,YO-lift); c.stroke();
      c.fillStyle=col; c.beginPath(); c.arc(x0,YI,2.7,0,TAU); c.fill(); c.beginPath(); c.arc(x1,YO-lift,2.7,0,TAU); c.fill(); c.lineCap='butt'; }
    return (c,t)=>{ reset(c,px); const m=mod(t,P), s=sw(m), lift=8*Math.sin(Math.PI*clamp(s));
      c.fillStyle=INK; c.fillRect(0,0,100,100);
      for(const [x,y] of [[XL,YI],[XR,YI],[XL,YO],[XR,YO]]) jack(c,x,y);
      label(c,XL,YI-8.5,'L',3.8,BONE,'center'); label(c,XR,YI-8.5,'R',3.8,BONE,'center');
      label(c,5,YI+1.4,'IN',3.6,'#a9a397','left'); label(c,5,YO+1.4,'OUT',3.6,'#a9a397','left');
      sig(c,XL,9,false,BONE); sig(c,XR,9,true,VERM);
      const xa=lerp(XL,XR,s), xb=lerp(XR,XL,s);
      cable(c,XR,xb,lift*.5,VERM); cable(c,XL,xa,lift,BONE);
      /* what each speaker gets, cross-fading as the plugs change jacks */
      const q=clamp(s);
      c.globalAlpha=1-q; sig(c,XL,91,false,BONE); sig(c,XR,91,true,VERM);
      c.globalAlpha=q; sig(c,XL,91,true,VERM); sig(c,XR,91,false,BONE); c.globalAlpha=1;
      tab(c,3,46,q>.5?'SWAP':'STEREO',4.2,BONE,INK);
    };
  } },

/* STEREOIZER. Two-ink print on Bone: the sound across the stereo field from L to R, in three bands. Mono, all three sit in the
   middle; the Stereoizer spreads the highs and mids across while the lows (under the 150 Hz Low cut) stay centred. */
{ id:'stereoizer', name:'Stereoizer', section:'Space / Stereo', isNew:true, still:2.9, loop:5,
  line:'A mono sound is spread wide: the highs and mids open out to both sides while the bass stays in the middle.',
  make(px){
    const P=5, CX=50, BH=12, ROWS=[[24,'HIGHS',82],[46,'MIDS',62],[68,'LOWS · UNDER 150 HZ',13]];
    const am=[0,1,2].map(i=>track([[.6+i*.1,0],[1.4+i*.1,1,settle],[3.9,1],[4.5,0]]));
    return (c,t)=>{ reset(c,px); const m=mod(t,P);
      c.fillStyle=BONE; c.fillRect(0,0,100,100);
      c.strokeStyle=INK; c.lineWidth=.6; c.beginPath(); c.moveTo(8,12); c.lineTo(92,12); c.moveTo(8,10); c.lineTo(8,14); c.moveTo(92,10); c.lineTo(92,14); c.moveTo(CX,10.5); c.lineTo(CX,13.5); c.stroke();
      label(c,8,8,'L',3.8,INK,'center'); label(c,92,8,'R',3.8,INK,'center');
      ROWS.forEach((r,i)=>{ const w=lerp(13,r[2],am[i](m));
        c.globalCompositeOperation='multiply'; c.fillStyle=i<2?VERM:INK; c.fillRect(CX-w/2,r[0],w,BH); c.globalCompositeOperation='source-over';
        label(c,8,r[0]-1.6,r[1],3.4,INK,'left'); });
      c.setLineDash([1,1.5]); c.strokeStyle=INK; c.lineWidth=.5; c.beginPath(); c.moveTo(CX,15); c.lineTo(CX,84); c.stroke(); c.setLineDash([]);
      label(c,8,94,'MONO-SAFE',3.6,INK,'left');
    };
  } },

/* PAN. The app's gizmos on navy: one pan control and the two meters it feeds, equal power. The sound goes hard left, holds,
   swings to the right, holds, and comes back to the centre. */
{ id:'pan', name:'Pan', section:'Space / Stereo', isNew:true, still:1.8, loop:5,
  line:'Pan moves the sound between the speakers: hard left, then over to the right, then back to the middle.',
  make(px){
    const P=5, SEG=12, MY0=14, MY1=78;
    const pan=track([[.5,0],[1.2,-.8,settle],[2.2,-.8],[2.9,.8,settle],[3.9,.8],[4.5,0]]);
    function meter(c,x,lvl,lab){ const h=(MY1-MY0)/SEG;
      for(let i=0;i<SEG;i++){ const y=MY1-(i+1)*h, on=(i+.5)/SEG<lvl; c.fillStyle=on?(i>=SEG-2?YEL:TEXT):HAIR; c.fillRect(x,y+.5,9,h-1); }
      label(c,x+4.5,86,lab,4.4,DIM,'center'); }
    return (c,t)=>{ reset(c,px); const m=mod(t,P), p=pan(m), fr=Math.floor(m*25), lv=.86+.1*vnoise(fr*.4,2);
      c.fillStyle=NAVY; c.fillRect(0,0,100,100);
      const a=(clamp(p,-1,1)+1)*Math.PI/4, gL=Math.cos(a)*lv*1.1, gR=Math.sin(a)*lv*1.1;
      meter(c,5,gL,'L'); meter(c,86,gR,'R');
      const TX0=24, TX1=76, TY=50, x=lerp(TX0,TX1,(p+1)/2);
      c.strokeStyle=HAIR; c.lineWidth=1.4; c.beginPath(); c.moveTo(TX0,TY); c.lineTo(TX1,TY); c.stroke();
      c.strokeStyle=DIM; c.lineWidth=.6; c.beginPath(); c.moveTo(50,TY-3); c.lineTo(50,TY+3); c.moveTo(TX0,TY-2); c.lineTo(TX0,TY+2); c.moveTo(TX1,TY-2); c.lineTo(TX1,TY+2); c.stroke();
      c.strokeStyle=TEAL; c.lineWidth=.8; c.strokeRect(x-4.4,TY-4.4,8.8,8.8);
      c.fillStyle=TEAL; c.fillRect(x-2.6,TY-2.6,5.2,5.2);
      const v=Math.round(Math.abs(p)*100), txt=v<3?'C':(p<0?'L ':'R ')+v;
      label(c,x,TY-8,txt,4.4,TEXT,'center');
    };
  } },

/* AUTO-PAN (8D). Seen from above: a head (nose forward, two ears) on Ink, and the sound circling it once every 2.5 s (Rate
   0.4 Hz). The ear it passes lights, and the two levels under it trade places. */
{ id:'autopan', name:'Auto-Pan (8D)', section:'Space / Stereo', isNew:true, still:.45, loop:2.5,
  line:'The sound circles your head, round from one ear to the other, once every 2.5 s (Rate 0.4 Hz): the 8D effect.',
  make(px){
    const P=2.5, CX=50, CY=47, R=31;
    return (c,t)=>{ reset(c,px); const m=mod(t,P), th=-Math.PI/2+TAU*m/P;
      c.fillStyle=INK; c.fillRect(0,0,100,100);
      c.setLineDash([1.2,2.2]); c.strokeStyle='#6d685c'; c.lineWidth=.6; c.beginPath(); c.arc(CX,CY,R,0,TAU); c.stroke(); c.setLineDash([]);
      const pan=Math.cos(th), a=(pan+1)*Math.PI/4, gL=Math.cos(a), gR=Math.sin(a);
      /* the head from above */
      c.fillStyle=BONE; c.beginPath(); c.ellipse(CX,CY,11,13,0,0,TAU); c.fill();
      c.beginPath(); c.moveTo(CX-3,CY-12.2); c.lineTo(CX,CY-16.6); c.lineTo(CX+3,CY-12.2); c.closePath(); c.fill();
      for(const [s,g] of [[-1,gL],[1,gR]]){ const ex=CX+s*12.4;
        c.fillStyle=BONE; rrect(c,ex-2,CY-4.5,4,9,1.6); c.fill();
        c.fillStyle=VERM; c.globalAlpha=clamp((g*g-.5)*2); rrect(c,ex-2,CY-4.5,4,9,1.6); c.fill(); c.globalAlpha=1; }
      /* the sound and where it just was */
      for(let k=4;k>=1;k--){ const b=th-k*.16; c.fillStyle=VERM; c.globalAlpha=.16*(5-k)/4; c.beginPath(); c.arc(CX+R*Math.cos(b),CY+R*Math.sin(b),3.2,0,TAU); c.fill(); }
      c.globalAlpha=1; c.fillStyle=VERM; c.beginPath(); c.arc(CX+R*Math.cos(th),CY+R*Math.sin(th),3.8,0,TAU); c.fill();
      /* the two levels */
      const Y=91; c.fillStyle='#3b3a36'; c.fillRect(14,Y-1.4,30,2.8); c.fillRect(56,Y-1.4,30,2.8);
      c.fillStyle=BONE; c.fillRect(44-30*gL,Y-1.4,30*gL,2.8); c.fillRect(56,Y-1.4,30*gR,2.8);
      label(c,9,Y+1.4,'L',3.8,BONE,'center'); label(c,91,Y+1.4,'R',3.8,BONE,'center');
      label(c,5,8,'0.4 HZ',3.6,'#a9a397','left');
    };
  } },

/* ================================================= DYNAMICS (first three) ================================================= */

/* GAIN / BOOST. A clip's waveform on Bone and the fader that drives it: +9 dB and the whole sound grows, nearly to the 0 dB
   lines, then back. */
{ id:'gain', name:'Gain / Boost', section:'Dynamics', isNew:true, still:2.6, loop:4.6,
  line:'Gain turns the whole sound up: +9 dB and every part of the waveform grows by the same amount.',
  make(px){
    const P=4.6, X0=6, X1=76, YC=50, N=62;
    const G=track([[.6,0],[1.4,9,settle],[3.6,9],[4.2,0]]);
    const env=[]; for(let i=0;i<N;i++){ const u=i/(N-1); const syl=Math.max(0,Math.sin(Math.PI*((u*4.2)%1)))*(u<.97?1:.3);
      env.push(2+7.4*Math.pow(syl,.7)*(.62+.38*hash(i,8))); }
    const FY=g=>50-g*1.5;
    return (c,t)=>{ reset(c,px); const m=mod(t,P), g=G(m), k=Math.pow(10,g/20);
      c.fillStyle=BONE; c.fillRect(0,0,100,100);
      c.setLineDash([1.2,1.6]); c.strokeStyle=INK; c.lineWidth=.5; c.beginPath(); c.moveTo(X0,YC-27); c.lineTo(X1,YC-27); c.moveTo(X0,YC+27); c.lineTo(X1,YC+27); c.stroke(); c.setLineDash([]);
      label(c,X0,YC-29,'0 DBFS',3.2,INK,'left');
      c.fillStyle=INK; const bw=(X1-X0)/N;
      for(let i=0;i<N;i++){ const h=Math.min(27,env[i]*k); c.fillRect(X0+i*bw+bw*.18,YC-h,bw*.64,2*h); }
      /* the fader, -24..+24 dB */
      const FX=88; c.strokeStyle=INK; c.lineWidth=.9; c.beginPath(); c.moveTo(FX,FY(24)); c.lineTo(FX,FY(-24)); c.stroke();
      c.lineWidth=.5; for(const d of [-24,-12,0,12,24]){ c.beginPath(); c.moveTo(FX+3.6,FY(d)); c.lineTo(FX+(d===0?6.4:5.2),FY(d)); c.stroke(); }
      c.fillStyle=VERM; c.fillRect(FX-4.8,FY(g)-2.3,9.6,4.6); c.fillStyle=BONE; c.fillRect(FX-4.8,FY(g)-.3,9.6,.6);
      tab(c,X0-1,88,'GAIN '+dbs(g),4.4,INK,BONE);
    };
  } },

/* LOUDNESS MATCH. Three clips on a Coal timeline, a quiet one, a loud one and one in between. Each is turned up or down until it
   measures -16 LUFS: the yellow line; the numbers over the clips are their loudness. */
{ id:'loudnessmatch', name:'Loudness Match', section:'Dynamics', isNew:true, still:2.6, loop:5,
  line:'A quiet clip, a loud one and one in between are each turned up or down until all three measure the same, -16 LUFS.',
  make(px){
    const P=5, BASE=86, HT=34, NBAR=20, CL=[[5,14,301],[36.5,56,302],[68,42,303]], CW=27;
    const env=CL.map(cl=>{ const a=[]; for(let i=0;i<NBAR;i++){ const u=i/(NBAR-1); a.push(clamp(.38+.5*Math.abs(vnoise(u*5.2,cl[2]))+.22*hash(i,cl[2]),.12,1)); } return a; });
    const mean=env.map(a=>a.reduce((s,v)=>s+v,0)/a.length);
    const k=CL.map((cl,i)=>track([[.6+i*.28,0],[1.35+i*.28,1,settle],[4.1,1],[4.6,0]]));
    return (c,t)=>{ reset(c,px); const m=mod(t,P);
      c.fillStyle=COAL; c.fillRect(0,0,100,100);
      const TY=BASE-HT*.62;
      CL.forEach((cl,i)=>{ const x0=cl[0], H=lerp(cl[1],HT,k[i](m)), bw=(CW-2)/NBAR;
        c.fillStyle='#1c1c1f'; rrect(c,x0,22,CW,BASE-22+2,1.6); c.fill();
        c.fillStyle=BONE; for(let j=0;j<NBAR;j++){ const h=H*env[i][j]; c.fillRect(x0+1+j*bw+bw*.2,BASE-h,bw*.6,h); }
        const lufs=-16+20*Math.log10(H/HT), s=Math.round(lufs);
        label(c,x0+CW/2,18.5,(s<0?'−':'+')+Math.abs(s),4.4,Math.abs(lufs+16)<.5?YEL:TEXT,'center'); });
      c.setLineDash([1.6,1.4]); c.strokeStyle=YEL; c.lineWidth=.8; c.beginPath(); c.moveTo(3,TY); c.lineTo(97,TY); c.stroke(); c.setLineDash([]);
      label(c,5,96.5,'TARGET −16 LUFS',3.8,YEL,'left');
      label(c,5,9,'LUFS',3.4,DIM,'left');
    };
  } },

/* COMPRESSOR. Navy, the sound scrolling past; the yellow lines are the Threshold (-24 dB). Switched on at 4:1, every peak that
   goes over is pushed back towards the line, and the meter on the right shows how far, as it happens. */
{ id:'compressor', name:'Compressor', section:'Dynamics', isNew:true, still:2.4, loop:4.8,
  line:'The loud peaks that go over the Threshold are squeezed back towards it (Ratio 4:1), so the loud and quiet parts sit closer.',
  make(px){
    const P=4.8, X0=6, X1=78, YC=50, TH=13, NB=64, SP=(X1-X0)/NB, RATIO=4;
    const on=track([[.5,0],[1.1,1,settle],[3.9,1],[4.4,0]]);
    const HITS=[[3,31],[16,22],[27,33],[37,19],[49,30],[58,24]], amp=[];
    for(let i=0;i<NB;i++){ let a=4+3.2*hash(i,77); for(const [p,h] of HITS){ const d=((i-p)%NB+NB)%NB; if(d<9) a=Math.max(a,h*Math.exp(-d/2.4)); } amp.push(a); }
    const out=(a,o)=>a<=TH?a:lerp(a,TH+(a-TH)/RATIO,o);
    return (c,t)=>{ reset(c,px); const m=mod(t,P), o=on(m), off=m/P*NB;
      c.fillStyle=NAVY; c.fillRect(0,0,100,100);
      c.fillStyle=TEXT; let now=0, nowX=-1;
      for(let i=0;i<NB;i++){ const x=X0+mod(i*SP-off*SP,NB*SP), a=out(amp[i],o); c.fillRect(x+SP*.18,YC-a,SP*.64,2*a); if(x>nowX){ nowX=x; now=i; } }
      c.strokeStyle=YEL; c.lineWidth=.8; c.beginPath(); c.moveTo(X0-2,YC-TH); c.lineTo(X1+1,YC-TH); c.moveTo(X0-2,YC+TH); c.lineTo(X1+1,YC+TH); c.stroke();
      /* gain reduction at the newest sample, 0 to 12 dB */
      /* with the 250 ms Release: the reduction falls back slowly after each peak */
      let gr=0; for(let j=0;j<16;j++){ const a=amp[(now-j+NB)%NB]; if(a>TH) gr=Math.max(gr,20*Math.log10(a/out(a,o))*Math.exp(-j/6)); }
      const MX=87, MY0=14, MY1=86;
      c.fillStyle=HAIR; c.fillRect(MX,MY0,6,MY1-MY0);
      c.fillStyle=YEL; c.fillRect(MX,MY0,6,(MY1-MY0)*clamp(gr/7));
      c.strokeStyle=DIM; c.lineWidth=.5; for(let d=0;d<=6;d+=2){ const y=MY0+(MY1-MY0)*d/7; c.beginPath(); c.moveTo(MX-1.6,y); c.lineTo(MX,y); c.stroke(); }
      label(c,MX+3,MY1+7,'GR',3.6,DIM,'center');
      tab(c,X0-1,5,o>.5?'4:1':'1:1',4.4,HAIR,TEXT);
      label(c,X0,95,'THRESHOLD −24 DB',3.6,YEL,'left');
    };
  } }

);
})();
