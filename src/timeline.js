// 《墨龙》 — scene timeline / direction / foreground choreography.
window.MLTimeline = (() => {
  const clamp = (x, a=0, b=1) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
  const easeInOut = (t) => t < 0.5 ? 4*t*t*t : 1 - Math.pow(-2*t+2, 3)/2;
  const easeOut = (t) => 1 - Math.pow(1 - t, 3);
  const easeIn = (t) => t * t * t;
  const sm = (x) => x * x * (3 - 2 * x);
  const smooth = (x, a=0, b=1) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
  const hash = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
  const TAU = Math.PI * 2;
  function rng(seed){ let a=seed>>>0; return ()=>{ a|=0; a=a+0x6D2B79F5|0; let t=Math.imul(a^a>>>15,1|a); t=t+Math.imul(t^t>>>7,61|t)^t; return ((t^t>>>14)>>>0)/4294967296; }; }
  const D = window.MLDragon;

  function mono(xs, ys, x){
    const n = xs.length;
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n-1]) return ys[n-1];
    let i = 0; while (i < n-2 && x > xs[i+1]) i++;
    const h = xs[i+1]-xs[i], t = (x-xs[i])/h;
    const d = []; for (let k=0;k<n-1;k++) d.push((ys[k+1]-ys[k])/(xs[k+1]-xs[k]));
    const m = new Array(n); m[0]=d[0]; m[n-1]=d[n-2];
    for (let k=1;k<n-1;k++){
      if (d[k-1]*d[k] <= 0) m[k]=0;
      else { const w1=2*h + (xs[k]-xs[k-1]), w2=(xs[k+1]-xs[k]) + 2*h; m[k]=(w1+w2)/(w1/d[k-1]+w2/d[k]); }
    }
    const t2=t*t, t3=t2*t;
    return (2*t3-3*t2+1)*ys[i] + (t3-2*t2+t)*h*m[i] + (-2*t3+3*t2)*ys[i+1] + (t3-t2)*h*m[i+1];
  }

  const BASE = {
    time: 0, cam: [0, 0.5, 1], mount: 1, sun: [0.52, 0.205, 0.072, 0], sunGlow: 0,
    genesis: 0, cloud: [0, 0, 0.5], cloudFront: 0,
    inkPlume: [0, 0, 0.2, 0], inkPlume2: [0, 0, 0.2, 0],
    dust: 0, layerGain: 1, shake: [0, 0], flash: 0, vignette: 1, sceneDim: 0,
    contrast: 1, goldFlash: 0, freeze: 18.5, bgOnly: false, mistMul: 1, cloudMood: 0, blurDir: [0,0], zoomBlur: 0
  };

  function state(tIn) {
    const st = Object.assign({}, BASE);
    const t = Math.min(tIn, 18.5); // final 1.5 s is a held still frame
    st.time = t;
    st.sun = [0.515, 0.205, 0.074, 0];
    st.sunGlow = 0;
    st.cam = [0, 0.5, 1];

    if (t < 3.8) {
      st.genesis = 1 - sstep(2.48, 3.30, t);
      st.mount = sstep(2.25, 3.10, t);
      st.sun[3] = sstep(3.02, 3.62, t) * 0.96;
    } else {
      st.genesis = 0;
      st.mount = 1;
      st.sun[3] = 0.96;
    }

    if (t >= 3.0 && t < 4.8) {
      const seed = sstep(3.0, 4.8, t);
      st.cam = [0.0, 0.5, 1.0 + 0.075 * seed];
      st.sun = [0.515, 0.205, 0.074, 0.96];
      st.cloud[2] = 0.55;
      st.dust = 0.30 * (0.6 + 0.4 * sstep(3.2, 4.2, t));
    }

    if (t >= 4.8 && t < 7.7) {
      const camStart = [0.0, 0.5, 1.075];
      const camA = [0.02, 0.55, 1.30];
      const camB = [0.10, 0.485, 1.015];
      const cIn = easeInOut(sstep(4.8, 5.10, t));
      const cp = easeInOut(sstep(5.10, 6.85, t));
      const c1 = [lerp(camStart[0], camA[0], cIn), lerp(camStart[1], camA[1], cIn), lerp(camStart[2], camA[2], cIn)];
      st.cam = [lerp(c1[0], camB[0], cp), lerp(c1[1], camB[1], cp), lerp(c1[2], camB[2], cp)];
      st.sun = [0.50, 0.205, 0.074, 0.85];
      st.cloud[2] = 0.72;
      st.dust = 0.55;
      const er = sstep(4.74, 4.96, t) * (1 - sstep(5.35, 6.0, t));
      st.inkPlume = [0.03, 0.60, 0.18 + 0.40 * easeOut(sstep(4.74, 5.55, t)), 0.92 * er];
      const sh = (1 - sstep(5.0, 5.7, t)) * sstep(4.85, 4.95, t);
      st.shake = [0.004 * sh * Math.sin(t * 83.0), 0.005 * sh * Math.sin(t * 67.0 + 1.2)];
      st.blurDir = [0.0011 * sstep(5.3, 6.2, t) * (1 - sstep(7.55, 7.75, t)), -0.0005 * sstep(5.3, 6.2, t) * (1 - sstep(7.55, 7.75, t))];
      st.zoomBlur = 0.010 * sstep(5.0, 5.6, t) * (1 - sstep(5.8, 6.4, t));
    }

    if (t >= 7.7 && t < 9.2) {
      const cover = sstep(7.74, 7.98, t) * (1 - 0.06 * sstep(8.6, 9.2, t));
      st.cam = [0.13, 0.47, 1.02 + 0.10 * sstep(7.7, 8.2, t)];
      st.cloud[0] = cover;
      st.sun = [0.50, 0.205, 0.074, 0.85];
      st.sunGlow = 0.95 * cover;
      st.dust = 0.18;
      st.vignette = 0.85;
      st.cloudMood = 0.30 + 0.70 * sstep(8.10, 8.55, t);
      st.zoomBlur = 0.020 * sstep(7.95, 8.25, t) * (1 - sstep(8.55, 9.05, t));
    }

    if (t >= 9.2 && t < 12.3) {
      const cover = (1 - sstep(9.2, 9.95, t)) * 0.94;
      st.cam = [0.05, 0.49, 1.05 + 0.05 * sstep(9.2, 9.9, t)];
      st.cloud[0] = cover;
      st.sun = [0.50, 0.205, 0.074, 0.80];
      st.cloudMood = 0.85;
      st.sunGlow = 0.55 * cover;
      st.dust = 0.50;
      const pk = Math.exp(-Math.pow((t - 11.5) / 0.20, 2));
      st.flash = 0.55 * pk;
      const sh = 0.9 * pk + 0.35 * sstep(11.2, 11.5, t) * (1 - sstep(11.75, 12.3, t));
      st.shake = [0.006 * sh * Math.sin(t * 91.0), 0.007 * sh * Math.sin(t * 73.0 + 0.7)];
      st.cloudFront = 0.30 * pk;
      // ink burst behind the head around the roar
      const burst = sstep(11.30, 11.5, t) * (1 - sstep(11.85, 12.28, t));
      st.inkPlume2 = [0.0, 0.52, 0.20 + 0.85 * easeOut(sstep(11.32, 12.2, t)), 0.75 * burst];
      st.zoomBlur = (0.006 * sstep(9.0, 10.2, t) + 0.020 * sstep(10.3, 11.42, t) + 0.024 * pk + (1 - sstep(11.62, 12.3, t)) * 0.014 * sstep(11.2, 11.6, t)) * (1 - sstep(12.06, 12.28, t));
    }

    if (t >= 12.3 && t < 13.8) {
      const u = sstep(12.3, 13.8, t);
      const cam6 = [0.05, 0.49, 1.10];
      const camT = [0.08 + 0.28*u, 0.47 - 0.07*u, 1.18 + 0.42*u];
      const cb = smooth(clamp((t - 12.3) / 0.26));
      st.cam = [lerp(cam6[0], camT[0], cb), lerp(cam6[1], camT[1], cb), lerp(cam6[2], camT[2], cb)];
      st.sun = [0.52 + 0.12*u, 0.205, 0.074, 0.85];
      st.cloud[2] = 0.42;
      st.dust = 0.55 + 0.10*sstep(12.3,12.9,t);
      const sh = sstep(12.32, 12.5, t) * (1 - sstep(13.55, 13.75, t));
      st.shake = [0.0045 * sh * Math.sin(t * 79.0), 0.004 * sh * Math.sin(t * 57.0)];
      const zbHead = 0.055 * sstep(12.30, 12.44, t) * (1 - sstep(12.80, 12.95, t));
      const zbScale = 0.016 * sstep(12.92, 13.12, t) * (1 - sstep(13.55, 13.65, t));
      st.zoomBlur = zbHead + zbScale;
      const bscale = sstep(12.96, 13.14, t) * (1 - sstep(13.54, 13.64, t));
      st.blurDir = [0.0080 * bscale, -0.0046 * bscale];
    }

    if (t >= 13.8 && t < 16.9) {
      st.cam = [0.0, 0.5, 1.035 - 0.035 * easeOut(sstep(13.8, 15.0, t))];
      st.cloud[2] = 0.45;
      st.sun = [0.515, 0.205, 0.074, 0.90];
      st.dust = 0.35;
      st.zoomBlur = 0.022 * sstep(13.84, 14.04, t) * (1 - sstep(14.25, 14.85, t));
    }

    if (t >= 16.9) {
      const u = sstep(16.9, 18.35, t);
      st.cam = [0.0, 0.5, 1.0 + 0.012 * sstep(16.9, 18.3, t)];
      st.cloud[2] = 0.45 * (1 - 0.85 * u);
      st.mount = 1.0 - 0.70 * u;
      st.sun = [0.515, 0.205, 0.074, 0.90 * (1 - 0.80 * u)];
      st.dust = 0.35 * (1 - 0.52 * u);
      st.vignette = 1.0 - 0.14 * u;
    }

    if (tIn > 18.5) st.time = 18.5;
    const q = window.__mlQuery || {};
    if (q.mm !== undefined) st.mistMul = parseFloat(q.mm);
    if (q.mount !== undefined) st.mount = parseFloat(q.mount);
    return st;
  }

  // ============================================================
  // tracks and choreography data
  // ============================================================
  let TR=null;
  function initTracks(){
    if (TR) return TR;
    const LS = (pts) => D.makeTrack(pts, 36);
    // Act IV: rises from the valley on the left, then flows across and into the clouds on the right
    const t4 = LS([
      [552,1560],[554,1260],[562,1010],[588,810],[645,645],[730,515],[840,430],[955,395],[1060,422],
      [1142,512],[1228,588],[1318,568],[1405,480],[1505,405],[1605,398],[1688,472],[1738,595],[1760,780],
      [1762,1040],[1762,1360],[1760,1700]
    ]);
    const k4 = [
      [4.72, 0.000], // filled below
    ];
    const sA4 = t4.sNear(566, 942), sB4 = t4.sNear(612, 700), sC4 = t4.sNear(766, 470), sD4 = t4.sNear(960, 397),
          sE4 = t4.sNear(1228, 588), sF4 = t4.sNear(1408, 478), sG4 = t4.sNear(1558, 402), sH4 = t4.sNear(1716, 532), sI4 = t4.sNear(1760, 960);
    TR = {t4, k4:{xs:[4.72,5.08,5.46,5.96,6.40,6.82,7.15,7.46,7.98], ys:[sA4,sB4,sC4,sD4,sE4,sF4,sG4,sH4,sI4]}};
    // Act VII scales run: giant body crossing the frame
    TR.scaleTrack = LS([[-420,1640],[-60,1290],[330,920],[730,560],[1130,190],[1520,-170],[1920,-540],[2360,-950],[2800,-1330]]);
    // Act VIII: entry from the lower-left, then a clockwise circle exactly on the ink ring centreline
    const a0 = D.RING.a0, cx0 = D.RING.cx, cy0 = D.RING.cy;
    const ringR = (th)=> D.RING.R + 5.0*Math.sin(3*th+0.6) + 2.8*Math.sin(7*th+1.4) + 2.0*Math.sin(11*th+0.2);
    const joinTh = a0;
    const join = [cx0 + Math.cos(joinTh)*ringR(joinTh), cy0 + Math.sin(joinTh)*ringR(joinTh)];
    const tng = [-Math.sin(joinTh), Math.cos(joinTh)]; // clockwise tangent
    const back = [join[0]-tng[0]*150, join[1]-tng[1]*150];
    const entry = [[40,1330],[130,1050],[255,830],[410,650],[585,505],back,join];
    const circle = [];
    const cSteps = 96, cSweep = TAU + 0.17;
    for (let k=1;k<=cSteps;k++){
      const th = joinTh + (k/cSteps)*cSweep;
      circle.push([cx0 + Math.cos(th)*ringR(th), cy0 + Math.sin(th)*ringR(th)]);
    }
    const t8 = LS(entry.concat(circle));
    const sJoin = t8.sNear(join[0]+2, join[1]+2);
    const circ = (TAU) * D.RING.R * 1.01; // approx visible circumference
    TR.t8 = t8; TR.sJoin = sJoin; TR.circ = circ; TR.join = join;
    // keys for act VIII (arc length of head)
    const sEntryMid = t8.sNear(410, 650);
    const sEnd = t8.L;
    TR.k8 = { xs:[13.84, 14.10, 14.34, 15.20, 16.02, 16.22], ys:[0, sEntryMid, sJoin, sJoin + (sEnd-sJoin)*0.52, sJoin + (sEnd-sJoin)*0.985, sEnd] };
    return TR;
  }

  function ensureTracks(){
    if (!TR) { TR = { _dummy: true }; TR = null; }
    return initTracks();
  }

  // ============================================================
  // helpers
  // ============================================================
  function drawFrontalAt(ctx, cx, cy, S, rot, op){
    const o = Object.assign({}, op);
    o.glowMul = clamp(680 / Math.max(S, 1), 0.06, 1.0);
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(rot||0); ctx.scale(S, S);
    D.drawFrontalHead(ctx, o.flowTime===undefined ? 0 : o.flowTime, o);
    ctx.restore();
  }
  function drawCoils(ctx, cx, cy, S, t, alpha, glintT){
    if (alpha <= 0.01) return;
    const spin = 0.085*Math.sin(t*0.75);
    const sc = 1.0 + 0.028*Math.sin(t*1.15);
    const base = [[0.06,0.34],[0.78,0.86],[1.48,0.66],[1.86,-0.04],[1.52,-0.82],[0.70,-1.22],[-0.24,-1.14],[-0.96,-0.58],[-1.12,0.30],[-0.60,1.00],[0.12,1.10],[0.84,0.94],[1.28,0.42]];
    const cs=Math.cos(spin), sn=Math.sin(spin);
    const pts = base.map((p,i)=>{
      const wob = 0.06*Math.sin(t*2.1 + i*0.9);
      let x = p[0]+wob, y = p[1]+0.05*Math.cos(t*1.7 + i*0.8);
      const xr = x*cs - y*sn, yr = x*sn + y*cs;
      return [cx + xr*S*sc, cy + (yr+0.06)*S*sc];
    });
    const Sb = S*0.80;
    D.drawDragon(ctx, t, {
      S: Sb, body: pts, alpha, drawHead: false, widthMul: 1.0, samples: 260,
      smoke: 0.85, smokeGold: 0.35, glintTime: glintT, glint: 1.0, scaleGold: 0.86,
      legs: [
        {t:0.16, phase:t*2.6+0.3, far:true, sweep:0.30}, {t:0.19, phase:t*2.6, far:false, sweep:0.22},
        {t:0.52, phase:t*2.6+2.2, far:true, sweep:0.30}, {t:0.55, phase:t*2.6+1.8, far:false, sweep:0.22}
      ],
      tailWisps: 1.0, wind: 0.3
    });
  }

  // draw the ink wipe / huge swash crossing the lens
  function drawInkWipe(ctx, offsetPx, alpha=1, seed=1){
    if (alpha <= 0.002) return;
    const a = -0.36; // motion direction (right and up)
    const dx = Math.cos(a), dy = Math.sin(a);
    const px = -dy, py = dx; // band long axis
    const cx = 960 + dx*offsetPx, cy = 545 + dy*offsetPx;
    const halfLen = 1950, halfW = 1400;
    ctx.save();
    ctx.globalAlpha *= alpha;
    // band body with gently ragged edges
    const N=36, top=[], bot=[];
    for(let i=0;i<=N;i++){
      const s = -halfLen + 2*halfLen*i/N;
      const wv = 1 + 0.035*Math.sin(i*0.55+seed) + 0.02*Math.sin(i*1.7+seed*2.0);
      const x = cx + px*s, y = cy + py*s;
      top.push([x - dx*halfW*wv, y - dy*halfW*wv]);
      bot.push([x + dx*halfW*1.015*wv, y + dy*halfW*1.015*wv]);
    }
    ctx.beginPath(); ctx.moveTo(top[0][0], top[0][1]);
    for(let i=1;i<=N;i++) ctx.lineTo(top[i][0], top[i][1]);
    for(let i=N;i>=0;i--) ctx.lineTo(bot[i][0], bot[i][1]);
    ctx.closePath();
    ctx.fillStyle='#130f0c'; ctx.fill();

    // tonal ink texture inside the wash (keeps the wipe opaque)
    ctx.save(); ctx.clip();
    let s0 = seed*7919+13;
    const rnd = ()=>{ s0 = (s0*1664525 + 1013904223) >>> 0; return s0 / 4294967296; };
    for(let i=0;i<70;i++){
      const sl = -halfLen + 2*halfLen*rnd();
      const off = (rnd()*2-1)*halfW;
      const bx = cx + px*sl + dx*off, by = cy + py*sl + dy*off;
      const len = 160 + rnd()*820;
      const dir = Math.atan2(py, px) + (rnd()-0.5)*0.10;
      const ex2 = bx + Math.cos(dir)*len*0.5, ey2 = by + Math.sin(dir)*len*0.5;
      const light = rnd() < 0.45;
      ctx.strokeStyle = light ? `rgba(62,48,33,${0.10 + rnd()*0.16})` : `rgba(3,2,2,${0.18 + rnd()*0.22})`;
      ctx.lineWidth = 12 + rnd()*95; ctx.lineCap='round';
      ctx.beginPath(); ctx.moveTo(bx,by); ctx.quadraticCurveTo(ex2 + (rnd()-0.5)*40, ey2 + (rnd()-0.5)*40, bx + Math.cos(dir)*len, by + Math.sin(dir)*len); ctx.stroke();
    }
    // soft dry-brush mottling (slightly lighter grey-brown streaks, still opaque)
    for(let i=0;i<26;i++){
      const sl = -halfLen + 2*halfLen*rnd();
      const off = (rnd()*2-1)*halfW;
      const bx = cx + px*sl + dx*off, by = cy + py*sl + dy*off;
      const len = 200 + rnd()*600;
      const dir = Math.atan2(py, px) + (rnd()-0.5)*0.16;
      ctx.strokeStyle = `rgba(84,70,54,${0.05 + rnd()*0.08})`;
      ctx.lineWidth = 3 + rnd()*14; ctx.lineCap='round';
      ctx.beginPath(); ctx.moveTo(bx,by); ctx.lineTo(bx+Math.cos(dir)*len, by+Math.sin(dir)*len); ctx.stroke();
    }
    ctx.restore();

    // bristle fringes along both edges (connected to the band)
    ctx.save();
    for(const side of [-1, 1]){
      for(let i=0;i<34;i++){
        const sl = lerp(-halfLen*0.94, halfLen*0.94, (i + rnd()*0.8)/34);
        const edge = halfW*(side>0 ? 1.0 : 0.985);
        const bx = cx + px*sl + dx*edge*side, by = cy + py*sl + dy*edge*side;
        const len = 70 + rnd()*300;
        const dir = -side*(0.30 + rnd()*0.38); // bristles trail outward and slightly back
        const aa = a + dir + (rnd()-0.5)*0.3;
        ctx.strokeStyle = `rgba(19,15,12,${0.55 + rnd()*0.42})`;
        ctx.lineWidth = 6 + rnd()*32; ctx.lineCap='round';
        ctx.beginPath(); ctx.moveTo(bx,by);
        ctx.quadraticCurveTo(bx + Math.cos(aa)*len*0.5, by + Math.sin(aa)*len*0.5 + (rnd()-0.5)*20, bx + Math.cos(aa)*len, by + Math.sin(aa)*len); ctx.stroke();
      }
    }
    ctx.restore();
    ctx.restore();
  }

  // ============================================================
  // ACT DRAWINGS
  // ============================================================
  function drawAct4(ctx, t, st){
    const tr = ensureTracks(); const S = 238 - 58*sstep(4.95, 6.8, t);
    const sHead = mono(tr.k4.xs, tr.k4.ys, t);
    const bodyPts = D.trackBody(tr.t4, sHead, 6.7*S, t, {n:14, S, amp:S*0.12, k:0.023, omega:3.1});
    const rev = 0.04 + 0.96*smooth(clamp((t-5.02)/1.75));
    const scaleVis = (tb, arc, c) => {
      if (rev < 0.018) return {a:0, grow:0, fleck:0};
      if (tb > rev) return {a:0, grow:0, fleck:0};
      const edge = clamp((rev - tb)/0.12, 0, 1);
      return {a:1, grow:0.45+0.55*edge, fleck: 0.85*(1-edge) + 0.12*Math.pow(Math.max(0,Math.sin(tb*40 - t*9)), 4)};
    };
    const vanish = 1 - sstep(7.76, 7.98, t);
    D.drawDragon(ctx, t, {
      S, body: bodyPts, alpha: vanish, smoke: 0.85, smokeGold: 0.42, smokeSeed: 503, tailDrift: 1.15,
      scaleVis, glint: 1.0, scaleGold: 0.88, glintTime: t, wind: 0.45,
      head: { mouth: 0.20 + 0.12*Math.sin(t*2.2), eyeGlow: 0.95, eyeOpen: 0.95, wind: 0.62 + 0.10*Math.sin(t*2.7),
        flowTime: t, flowSpeed: 1.2, goldLight: 0.90, headGlow: 0.18 + 0.10*sstep(5.0,5.4,t)*(1-sstep(5.8,6.4,t)), maneAmp: 1.05 },
      legs: [
        {t:0.155, phase:t*4.4+0.5, far:true, sweep:0.48}, {t:0.19, phase:t*4.4, far:false, sweep:0.42},
        {t:0.505, phase:t*4.4+2.1, far:true, sweep:0.48}, {t:0.545, phase:t*4.4+1.7, far:false, sweep:0.42}
      ],
      tailWisps: 1.0
    });
  }

  function drawCranes(ctx, t){
    const list = [
      {x0:1910, y:372, s:26, vx:-92, vy:5, t0:3.02, ph:0.3},
      {x0:1750, y:442, s:19, vx:-70, vy:-3, t0:3.30, ph:1.4},
      {x0:1870, y:512, s:17, vx:-62, vy:2, t0:3.68, ph:2.6},
      {x0:2090, y:330, s:29, vx:-98, vy:5, t0:2.92, ph:3.3},
      {x0:2080, y:462, s:92, vx:-752, vy:10, t0:2.96, ph:0.8, hero:true}
    ];
    for (const c of list){
      const tt = t - c.t0; if (tt < -0.2) continue;
      const x = c.x0 + c.vx*tt;
      if (x < -200 || x > 2250) continue;
      const y = c.y + c.vy*tt + Math.sin(tt*1.2 + c.ph)*(c.hero?13:7);
      const a = sstep(c.t0-0.12, c.t0+0.16, t) * (c.hero ? (1 - sstep(4.62, 4.86, t)) : (1 - sstep(4.60, 4.82, t)));
      if (a <= 0.01) continue;
      D.drawCrane(ctx, x, y, c.s, c.ph + t*9.4, a);
    }
  }

  function drawAct6(ctx, t, st){
    if (t < 8.42) return;
    const S = mono([8.50, 9.2, 10.2, 10.9, 11.42, 11.62, 12.30], [236, 300, 386, 520, 738, 790, 1040], t);
    const cy = mono([8.50, 9.2, 10.2, 10.9, 11.42, 11.62, 12.30], [505, 520, 540, 562, 590, 596, 616], t);
    const cx = 960 + 7*Math.sin(t*0.63);
    const eyeIn = sstep(8.34, 8.62, t);
    const headIn = sstep(8.64, 9.28, t);
    const coilIn = sstep(9.02, 9.65, t);
    // opening of the maw / glow
    const open1 = sstep(10.30, 11.42, t);
    const open2 = 1 - 0.25*sstep(11.62, 12.30, t);
    const mouth = 0.14 + 0.05*Math.sin(t*2.1) + 0.98*open1*open2;
    const climax = Math.exp(-Math.pow((t-11.5)/0.22, 2));
    const eyeGlow = 0.55 + 0.28*sstep(8.6,9.4,t) + 0.55*open1 + 0.25*climax;
    const eyeOpen = 0.82 + 0.20*sstep(9.6, 11.3, t);
    const wind = 0.18 + 0.25*sstep(9.0,10.0,t) + 0.55*open1 + 0.18*climax;
    const headGlow = 0.10 + 0.25*sstep(9.2,10.2,t) + 0.70*climax;
    const fogA = t < 9.9 ? (1 - sstep(9.25, 9.95, t)) * 0.52 * sstep(8.62, 9.1, t) : 0;

    // --- shock waves (behind coils) at the roar ---
    if (t > 11.40 && t < 12.28){
      const mx = cx, my = cy + S*(0.42 + 0.25*clamp(mouth,0,1));
      D.drawRoarShock(ctx, mx, my, t-11.40, 1.0);
    }

    // --- coils behind the head ---
    if (coilIn > 0.01){
      // cloud haze behind coils early on
      drawCoils(ctx, cx + 4, cy - S*0.02, S, t, coilIn * (t>12.3 ? 0 : 1), t);
    }

    // --- front-facing head ---
    if (headIn > 0.01 && t < 12.30){
      drawFrontalAt(ctx, cx, cy, S, 0.012*Math.sin(t*0.8), {
        mouth: clamp(mouth, 0, 1.12), eyeGlow, eyeOpen, wind, flowTime: t, flowSpeed: 1.12 + 0.25*open1,
        goldLight: 0.80 + 0.15*climax, maneAmp: 1.0 + 0.25*open1, whiskerAmp: 1.0, headGlow, beard: 1.0
      });
      // silhouette softening fog (act V → VI)
      if (fogA > 0.01){
        D.drawFogBank(ctx, -80, 2000, -80, 1180, fogA, t, 57, 13);
      }
      // early 'lights in the mist' eye blooms
      if (t < 9.55){
        addEyeGlows(ctx, cx, cy, S, eyeIn * (1 - sstep(9.20, 9.60, t)) * 1.0, t);
      }
    } else if (t < 9.3){
      // before the silhouette forms: two golden lights in the fog
      addEyeGlows(ctx, cx, cy, S, eyeIn, t);
    }
  }

  function addEyeGlows(ctx, cx, cy, S, amt, t){
    if (amt <= 0.01) return;
    ctx.save();
    for (const s of [1,-1]){
      const ex = cx + s*0.305*S, ey = cy - 0.175*S;
      const pulse = 0.84 + 0.16*Math.sin(t*2.7 + s*0.5);
      const a = clamp(amt*pulse, 0, 1.25);
      const rr = S*0.62;
      const g = ctx.createRadialGradient(ex, ey, 0, ex, ey, rr);
      g.addColorStop(0.0, `rgba(255,250,226,${0.98*Math.min(1,a)})`);
      g.addColorStop(0.09, `rgba(255,226,144,${0.95*Math.min(1,a)})`);
      g.addColorStop(0.22, `rgba(250,182,82,${0.68*Math.min(1,a)})`);
      g.addColorStop(0.44, `rgba(224,132,50,${0.32*Math.min(1,a)})`);
      g.addColorStop(0.72, `rgba(196,104,38,${0.10*Math.min(1,a)})`);
      g.addColorStop(1, 'rgba(190,100,36,0)');
      ctx.fillStyle=g; ctx.beginPath(); ctx.arc(ex, ey, rr, 0, TAU); ctx.fill();
      // hot almond core
      ctx.save(); ctx.translate(ex, ey); ctx.scale(1.65, 0.86);
      const g2 = ctx.createRadialGradient(0,0,0,0,0,S*0.068);
      g2.addColorStop(0, `rgba(255,253,240,${Math.min(1,1.0*a)})`);
      g2.addColorStop(0.45, `rgba(255,235,170,${Math.min(1,0.85*a)})`);
      g2.addColorStop(1, 'rgba(255,220,140,0)');
      ctx.fillStyle=g2; ctx.beginPath(); ctx.arc(0,0,S*0.068,0,TAU); ctx.fill();
      ctx.restore();
      // horizontal lens flare
      ctx.save(); ctx.translate(ex,ey); ctx.scale(1, 0.085);
      const g3 = ctx.createRadialGradient(0,0,0,0,0,S*0.55);
      g3.addColorStop(0, `rgba(255,236,182,${0.55*a})`); g3.addColorStop(0.45,`rgba(250,196,110,${0.18*a})`); g3.addColorStop(1,'rgba(250,196,110,0)');
      ctx.fillStyle=g3; ctx.beginPath(); ctx.arc(0,0,S*0.55,0,TAU); ctx.fill(); ctx.restore();
    }
    ctx.restore();
  }

  function drawAct7(ctx, t, st){
    // A fast dodge: head sweeps past the camera, then the lens runs along the scaled body, then an ink wipe.
    const U = (a,b)=>clamp((t-a)/(b-a));
    // (1+2) giant frontal head: dodge, then skim past the eye, horn and mane (12.30–12.90)
    if (t < 12.90){
      const dodge = smooth(U(12.30, 12.56, t));
      const skim  = smooth(U(12.56, 12.88, t));
      const S = 1040 + 430*smooth(U(12.30,12.56,t)) + 470*skim;
      const cx = lerp(966, -640, Math.pow(dodge, 0.85)) + 510*skim;
      const cy = lerp(616, 650, dodge) - 12*skim;
      const rot = 0.004 + 0.26*dodge - 0.12*skim;
      D.drawSpeedLines(ctx, t, 0.58 + 0.22*Math.max(dodge, skim), 0.78);
      drawFrontalAt(ctx, cx, cy, S, rot, {
        mouth: 0.88 + 0.06*skim, eyeGlow: 1.35, eyeOpen: 1.06, wind: 0.85, flowTime: t, flowSpeed: 1.85,
        goldLight: 1.0, maneAmp: 1.38, whiskerAmp: 1.0, headGlow: 0.65, beard: 1
      });
      // foreground mane strands whipping across the lens
      const lens = smooth(clamp((t - 12.58) / 0.12)) * (1 - smooth(clamp((t - 12.84) / 0.08)));
      if (lens > 0.01){
        ctx.save(); ctx.globalAlpha *= lens;
        const R = rng(909);
        for(let i=0;i<18;i++){
          const y0 = -100 + R()*1280, len = 500 + R()*900, ph = R()*6.28;
          const stn = D.makeStrand({ x: -200 + R()*400 + (t-12.58)*850, y: y0, angle: 0.1 + (R()-0.5)*0.5, len, w0: 40+R()*60, w1: 2, curl: 0.35, freq: 4.0, phase: ph, speed: 4.0, t, wind: 0.2 });
          D.drawHair(ctx, stn, i%3===0 ? '#211a13' : '#0c0a08', 0.85, i%3===0 ? '#b58a48' : '#3a2d20', 0.32);
        }
        ctx.restore();
      }
    }
    // (3) flying along the scaled body (12.90–13.58)
    if (t >= 12.90 && t < 13.62){
      const tr = ensureTracks();
      const u = U(12.90, 13.58);
      D.drawSpeedLines(ctx, t, 0.9, 0.86);
      const S = 600 + 190*smooth(u);
      const sHead = lerp(tr.scaleTrack.L*0.635, tr.scaleTrack.L*0.975, u);
      const pts = D.trackBody(tr.scaleTrack, sHead, 6.3*S, t, {n:14, S, amp: S*0.14, k:0.011, omega:6.5, phase:1.0});
      const scaleVis = (tb, arc, c) => ({a:1, grow:1, fleck: 0.16*Math.pow(Math.max(0,Math.sin(tb*46 - t*18)), 6)});
      D.drawDragon(ctx, t, {
        S, body: pts, alpha: 1, drawHead: false, widthMul: 1.0, samples: 280,
        smoke: 0.95, smokeGold: 0.60, smokeSeed: 517, tailDrift: 1.6,
        scaleVis, glint: 1.55, scaleGold: 1.02, glintTime: t, wind: 0.6,
        tailWisps: 1.0
      });
    }
  }

  // Transition overlays are handled separately; see drawWipes()
  function drawWipeOverlays(ctx, t){
    // head → scale-run quick ink smear
    if (t >= 12.74 && t <= 13.08){
      let off, a=1;
      if (t < 12.84){ const u=smooth(U2(12.74,12.84,t)); off = lerp(-2700, 0, u); }
      else if (t < 12.94){ off = 0; }
      else { const u=smooth(U2(12.94,13.08,t)); off = lerp(0, 2700, u); }
      drawInkWipe(ctx, off, a, 3);
    }
    // act VII → act VIII: last wash of thick ink
    if (t >= 13.48 && t <= 14.06){
      let off;
      if (t < 13.72){ const u=smooth(U2(13.48,13.72,t)); off = lerp(-2700, 0, u); }
      else if (t < 13.86){ off = 0; }
      else { const u=smooth(U2(13.86,14.06,t)); off = lerp(0, 2700, u); }
      drawInkWipe(ctx, off, 1.0, 7);
    }
  }
  function U2(a,b,x){ return clamp((x-a)/(b-a)); }

  function drawAct8(ctx, t, st){
    const tr = ensureTracks();
    const sHead = mono(tr.k8.xs, tr.k8.ys, t);
    const S = 134;
    const bodyLen = 6.9*S;
    const sJoin = tr.sJoin, sEnd = tr.k8.ys[tr.k8.ys.length-1];
    const ringProg = clamp((sHead - sJoin - 10) / ((sEnd - sJoin) * 0.985), 0, 1);
    if (t >= 13.86 && ringProg > 0.003){
      D.drawInkRing(ctx, ringProg);
    }
    // body curve: follows ring with undulation in the entry, settles on the circle
    const n=14, pts=[];
    for(let i=0;i<n;i++){
      const u=i/(n-1); const s=sHead - bodyLen*u;
      const fr=tr.t8.at(s);
      // lateral wave in entry, zero on ring
      const env = (1 - smooth(clamp((s-(sJoin-360))/360))) * smooth(clamp(u/0.2));
      const off = 46*Math.sin(s*0.021 - t*3.6)*env;
      pts.push([fr.x + (-fr.ty)*off, fr.y + fr.tx*off]);
    }
    const fadeOut = smooth(clamp((t-15.92)/0.52));
    let alpha = 1 - fadeOut;
    if (sHead <= 8) alpha *= smooth(clamp(sHead/80));
    const scaleVis = (tb, arc, c) => {
      const tStart = 15.02 + 0.62*(1 - tb)*0.45 + 0.30*tb;
      const f = smooth(clamp((t - tStart)/0.42));
      const a = 1 - f;
      return {a: Math.max(0, a), grow: 1, fleck: 0.10*Math.pow(Math.max(0,Math.sin(tb*44 - t*15)), 5)};
    };
    if (alpha > 0.004 || t < 16.6){
      D.drawDragon(ctx, t, {
        S, body: pts, alpha, smoke: 0.9 + 0.5*fadeOut, smokeGold: 0.45, smokeSeed: 523, tailDrift: 1.3 + fadeOut,
        scaleVis, glint: 1.0, scaleGold: 0.88, glintTime: t, wind: 0.45,
        head: { mouth: 0.22 + 0.10*Math.sin(t*2.3), eyeGlow: 1.0, eyeOpen: 0.96, wind: 0.55, flowTime: t, flowSpeed: 1.2, goldLight: 0.9, headGlow: 0.25, maneAmp: 1.1 },
        legs: [
          {t:0.16, phase:t*4.0+0.4, far:true, sweep:0.45}, {t:0.20, phase:t*4.0, far:false, sweep:0.40},
          {t:0.51, phase:t*4.0+2.0, far:true, sweep:0.45}, {t:0.55, phase:t*4.0+1.6, far:false, sweep:0.40}
        ],
        tailWisps: 1.2 + fadeOut*1.3
      });
      // dissolving tail dust
      if (t > 15.25 && t < 16.7){
        const dustA = 0.55 * smooth(clamp((t-15.25)/0.4)) * (1 - smooth(clamp((t-16.3)/0.4)));
        D.drawDustMotes(ctx, t, st.time, dustA, 770, 610, 240, 40, 533);
      }
    }
  }

  function drawAct9(ctx, t, st){
    const tt = st.time;
    D.drawInkRing(ctx, 1.0);
    // drifting ink dust and gold motes
    const da = 0.85 * (1 - 0.35*sstep(3.0, 7.0, tt-16.0));
    D.drawDustMotes(ctx, t, tt, da, 960, 545, 390, 58, 571);
    // calligraphy: 墨 then 龙
    const pMo = clamp((tt-17.02)/0.80);
    const pLong = clamp((tt-17.86)/0.40);
    D.drawCalligraphy(ctx, pMo, pLong, tt);
    // seal
    const sealT = clamp((tt-18.30)/0.20, 0, 1);
    if (sealT > 0.001){
      ctx.save();
      // faint cinnabar breath around the seal
      D.drawSeal(ctx, sealT, tt);
      ctx.restore();
    }
  }

  // ============================================================
  // foreground master
  // ============================================================
  function drawForeground(ctx, t, st, W, H) {
    ctx.clearRect(0, 0, 1920, 1080);
    ensureTracks();
    // Act I: glossy drop, crown splash and flying ink beads
    if (t < 1.35 && t > 0.07) D.drawDropScene(ctx, t);
    // Act III: cranes crossing the valley
    if (t >= 2.95 && t < 4.88) drawCranes(ctx, t);

    // Act IV: dragon eruption; kept alive briefly into Act V for the cloud dive
    if (t >= 4.80 && t < 7.985){
      drawAct4(ctx, t, st);
      // mist bank the dragon rises from
      const emA = sstep(4.84, 5.0, t) * (1 - sstep(5.20, 5.80, t));
      if (emA > 0.005) D.drawFogBank(ctx, 360, 1040, 655, 930, emA*0.95, t, 21, 18);
      // cloud bank it dives into
      const enA = sstep(7.30, 7.68, t);
      if (enA > 0.004) D.drawFogBank(ctx, 1120, 2040, 210, 760, enA*0.96, t, 27, 20);
      if (t > 7.72) D.drawFogBank(ctx, -100, 2020, -150, 1250, sstep(7.74, 8.04, t)*1.15, t, 33, 26);
    }

    // Act V: white cloud sweeps the lens
    if (t >= 7.96 && t < 9.0){
      const a = sstep(7.86, 8.00, t) * (1 - sstep(8.20, 8.62, t));
      if (a > 0.004) D.drawFogBank(ctx, -150, 2070, -180, 1280, a*1.10, t, 41, 28);
    }

    // Acts V–VI: eyes in the fog, frontal dragon, roar
    if (t >= 8.42 && t < 12.30) drawAct6(ctx, t, st);

    // Act VII: dodge, close-up, scales run
    if (t >= 12.30 && t < 13.64) drawAct7(ctx, t, st);

    // Act VIII: dragon circles into the ink ring
    if (t >= 13.80 && t < 16.9){
      drawAct8(ctx, t, st);
    }

    // Act IX: ring, calligraphy, seal
    if (t >= 16.9) drawAct9(ctx, t, st);

    // ink wipe overlays (head→scales smear & act VII→VIII final wash)
    drawWipeOverlays(ctx, t);
  }

  return { state, drawForeground, initTracks, clamp, lerp, sstep, easeInOut, easeOut, easeIn, sm, hash, _tracks: ()=>TR };
})();
