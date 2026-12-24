await (async()=>{const c=__campus,s=ms=>new Promise(r=>setTimeout(r,ms)),k=(t,code)=>document.dispatchEvent(new KeyboardEvent(t,{code,bubbles:true}));c.input.play();
const A=Math.atan2(-0.5659,0.8245),C=Math.cos(A),S=Math.sin(A),W=(u,v)=>[-270.2+u*C-v*S,400.9+u*S+v*C];
const R={ // real routes round the quad, Azrieli, Herzberg (round 9 regression test)
 azrieliToDoor:[[-236,313],[-232.5,319],W(76.8,-48.5),W(76.8,-40.5),W(76.8,-21),W(86.4,-21),W(86.4,-42.5)],
 rimAllSides:[W(0.5,30),W(0.5,60),W(83,60),W(83,0),W(1.5,-0.4),W(-0.9,-2.6),W(-0.9,10.5),W(-0.2,14),W(0.6,16.9),W(20,16.9)],
 lawnLongWalk:[W(18.2,60),W(18.2,52),W(24,30),W(24,0)],
 rimToHerzberg:[W(84,60),W(86.85,62),W(86.85,75.5),W(94.8,76),W(95.2,82),W(100,84)],
 herzLink:[[-82,404],[-78,402],[-52,382.5]],herzLot:[[-84,404],[-91,411],[-116,372],[-125,361],[-117,341],[-93,323],[-78,300]]};
const out={},p=()=>c.player.position;k('keydown','ShiftLeft');
for(const[n,r]of Object.entries(R)){c.player.teleport(r[0][0],r[0][1],0,n.startsWith('rim')||n.startsWith('lawn')?20.9:null);await s(300);let last=c.player.feet,mx=0,lo=last,hi=last,stuck='',at=0;const y0=last;
 for(at=1;at<r.length&&!stuck;at++){const[x,z]=r[at];let t=0,best=1e9,bt=0;k('keydown','KeyW');for(;;){const dx=x-p().x,dz=z-p().z,d=Math.hypot(dx,dz);if(d<1.1)break;c.player.face(Math.atan2(-dx,-dz));await s(16);t+=16;const f=c.player.feet;mx=Math.max(mx,Math.abs(f-last));last=f;lo=Math.min(lo,f);hi=Math.max(hi,f);if(d<best-.2){best=d;bt=t}if(t-bt>1500){stuck=`at ${p().x.toFixed(1)},${p().z.toFixed(1)} y ${f.toFixed(1)} going to #${at}`;break}}k('keyup','KeyW')}
 out[n]={from:+y0.toFixed(2),to:+last.toFixed(2),lo:+lo.toFixed(2),hi:+hi.toFixed(2),maxStepPerFrame:+mx.toFixed(2),stuck:stuck||'no'}}
return out})()
