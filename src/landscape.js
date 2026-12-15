// 《墨龙》 — procedural xuan-paper ink landscape painter (Canvas 2D, static plate generation).
// Layers are generated once at load, painted with washes, cun strokes, dry brush, ridge lines, pines.
window.MLLandscape = (() => {
  const clamp = (x,a=0,b=1)=>Math.min(b,Math.max(a,x));
  const lerp = (a,b,t)=>a+(b-a)*t;
  const sstep = (a,b,x)=>{ const t=clamp((x-a)/(b-a)); return t*t*(3-2*t); };

  // texture world extents in stage units (u = X/1080, v = Y/1080)
  const U_MIN = -1.10, U_MAX = 1.10, V_MIN = -0.06, V_MAX = 1.10;
  const D = 1080;
  const SCALE_PHYS = 2160; // final pixels per stage unit => 4K-grade plates

  function rng(seed){
    let a = seed >>> 0;
    return () => {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function hash1(n){ const s = Math.sin(n*127.1+311.7)*43758.5453123; return s-Math.floor(s); }
  function noise1(x, seed=0){
    const i = Math.floor(x), f = x - i, u = f*f*(3-2*f);
    return lerp(hash1(i + seed*17.13), hash1(i + 1 + seed*17.13), u);
  }
  function fbm1(x, seed=0, oct=3){
    let s=0,a=0.5,f=1;
    for(let i=0;i<oct;i++){ s += a*noise1(x*f + i*3.7, seed+i); f*=2.03; a*=0.5; }
    return s;
  }
  function rndNoise(seed){ const r=rng(seed); return () => r()*2-1; }

  // ---------- peak shapes ----------
  function peakShape(x, c, h, w, skew, sharp){
    let t = (x - c) / w;
    if (t < 0) t /= skew;
    const body = Math.max(0, 1 - Math.abs(t));
    return h * Math.pow(body, sharp);
  }

  const LAYERS = [
    { // 0 far range
      name:'far', seed:11, base:0.575, crag:0.024, crag2:0.010,
      peaks:[
        [-0.74,0.080,0.23,1.15,1.20],[-0.46,0.108,0.21,1.30,1.16],[-0.19,0.062,0.15,1.10,1.24],
        [0.09,0.100,0.20,1.20,1.15],[0.35,0.070,0.18,1.10,1.22],[0.61,0.128,0.24,1.30,1.13],
        [0.88,0.090,0.20,1.25,1.20],[-0.98,0.100,0.22,1.20,1.18]
      ],
      depth:0.50, ink:[46,44,41], alphaTop:0.36, alphaMid:0.24,
      fadeStart:0.555, fadeEnd:0.705, ridgeW:[70,34,14,5], ridgeA:[0.045,0.06,0.09,0.15],
      clusters:16, strokesPer:[5,10], strokes:0.06, dry:3, strata:0, pines:0
    },
    { // 1 far-mid range
      name:'farMid', seed:23, base:0.660, crag:0.042, crag2:0.017,
      peaks:[
        [-0.83,0.140,0.20,1.20,1.20],[-0.59,0.185,0.16,1.30,1.16],[-0.36,0.285,0.215,1.40,1.08],
        [-0.13,0.152,0.13,0.95,1.18],[0.12,0.088,0.14,1.05,1.22],[0.38,0.150,0.18,1.20,1.18],
        [0.62,0.272,0.225,1.50,1.10],[0.83,0.182,0.17,1.15,1.16],[1.00,0.115,0.15,1.20,1.20]
      ],
      depth:0.70, ink:[32,30,27], alphaTop:0.62, alphaMid:0.48,
      fadeStart:0.595, fadeEnd:0.800, ridgeW:[80,40,16,5], ridgeA:[0.05,0.075,0.11,0.20],
      clusters:38, strokesPer:[6,14], strokes:0.09, dry:8, strata:2, pines:10
    },
    { // 2 near-mid range (dark, dramatic)
      name:'near', seed:37, base:0.762, crag:0.050, crag2:0.020,
      peaks:[
        [-0.82,0.235,0.20,1.25,1.16],[-0.56,0.342,0.19,1.30,1.10],[-0.325,0.425,0.215,1.45,1.045],
        [-0.12,0.238,0.13,0.95,1.14],[0.14,0.095,0.15,1.00,1.22],[0.40,0.155,0.17,1.15,1.18],
        [0.655,0.275,0.21,1.45,1.10],[0.86,0.312,0.19,1.25,1.10],[1.04,0.192,0.16,1.25,1.18]
      ],
      depth:0.90, ink:[20,18,15], alphaTop:0.93, alphaMid:0.80,
      fadeStart:0.675, fadeEnd:0.905, ridgeW:[110,56,24,8], ridgeA:[0.07,0.10,0.16,0.28],
      clusters:62, strokesPer:[7,16], strokes:0.12, dry:16, strata:3, pines:16
    },
    { // 3 foreground cliffs
      name:'front', seed:53, base:0.990, crag:0.045, crag2:0.020,
      peaks:[
        [-0.95,0.520,0.36,1.00,1.22],[-0.66,0.240,0.17,1.45,1.10],[-0.51,0.080,0.13,1.30,1.22],
        [-0.02,0.070,0.20,1.05,1.30],
        [1.00,0.520,0.42,1.20,1.20],[0.79,0.200,0.16,1.25,1.18]
      ],
      depth:1.16, ink:[13,11,9], alphaTop:1.0, alphaMid:0.95,
      fadeStart:1.095, fadeEnd:1.30, ridgeW:[130,64,26,8], ridgeA:[0.08,0.11,0.18,0.30],
      clusters:70, strokesPer:[8,18], strokes:0.13, dry:20, strata:2, pines:5
    }
  ];

  function makeRidge(spec){
    return (u) => {
      let h = spec.base;
      for (const p of spec.peaks) h -= peakShape(u, p[0], p[1], p[2], p[3], p[4]);
      const raise = spec.base - h;
      // jagged silhouette
      const r1 = clamp(raise / 0.10, 0, 1);
      h -= (noise1(u * 34.0 + spec.seed * 1.7, spec.seed) - 0.5) * spec.crag * (0.45 + 0.55*r1);
      h -= (noise1(u * 88.0 + spec.seed * 2.3, spec.seed + 3.1) - 0.5) * spec.crag2 * (0.5 + 0.5*r1);
      h -= sstep(0.015, 0.11, raise) * (fbm1(u * 16.0 + spec.seed * 4.3, spec.seed + 11) - 0.42) * (spec.crag * 1.35);
      h -= sstep(0.015, 0.11, raise) * (noise1(u * 52.0 + spec.seed * 6.1, spec.seed + 23) - 0.40) * (spec.crag2 * 1.5);
      return h;
    };
  }

  function rgba(ink, a){ return `rgba(${ink[0]},${ink[1]},${ink[2]},${a})`; }

  function ridgePoints(ridge, step=1.9){
    const xMin = U_MIN*D - 20, xMax = U_MAX*D + 20;
    const pts = [];
    for (let X = xMin; X <= xMax; X += step) pts.push([X, ridge(X / D) * D]);
    return pts;
  }

  function pathFromPoints(ctx, pts, closeToY){
    ctx.beginPath();
    if (closeToY !== undefined) { ctx.moveTo(pts[0][0], closeToY); for (const p of pts) ctx.lineTo(p[0], p[1]); ctx.lineTo(pts[pts.length-1][0], closeToY); ctx.closePath(); }
    else { ctx.moveTo(pts[0][0], pts[0][1]); for (let i=1;i<pts.length;i++) ctx.lineTo(pts[i][0], pts[i][1]); }
  }

  function strokePolyline(ctx, pts, color, width, alpha){
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    pathFromPoints(ctx, pts); ctx.stroke();
    ctx.restore();
  }

  // ---------------- pine tree ----------------
  function drawPine(ctx, X, Y, height, seed, ink, alpha=1, leanDir=1){
    const R = rng(seed);
    ctx.save();
    ctx.translate(X, Y);
    // tiny distant trees: soft ink clusters, no telegraph poles
    if (height < 26){
      const blobs = 4 + Math.floor(R()*4);
      const spread = height * (0.30 + R()*0.25);
      for (let b=0;b<blobs;b++){
        const bx = (R()-0.5)*spread*2.0;
        const by = -height*(0.25 + R()*0.62);
        const rx = Math.max(1.4, height*(0.16 + R()*0.16));
        const ry = rx*(0.55 + R()*0.5);
        ctx.fillStyle = rgba(ink, (0.45 + R()*0.45)*alpha);
        ctx.beginPath(); ctx.ellipse(bx, by, rx, ry, (R()-0.5)*0.8, 0, Math.PI*2); ctx.fill();
      }
      // short trunk hint
      ctx.strokeStyle = rgba(ink, 0.65*alpha); ctx.lineWidth = Math.max(0.8, height*0.05); ctx.lineCap='round';
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo((R()-0.5)*height*0.1, -height*0.62); ctx.stroke();
      ctx.restore();
      return;
    }
    // trunk
    const lean = (R()-0.5)*0.16*height + leanDir*0.07*height;
    const segs = 9;
    const trunkPts = [];
    for (let i=0;i<=segs;i++){
      const t=i/segs;
      const y=-height*t;
      const x=lean*t*t + Math.sin(t*2.2+seed)*height*0.045*Math.sin(t*Math.PI);
      trunkPts.push([x,y]);
    }
    // soft ink aura
    ctx.strokeStyle = rgba(ink, 0.14*alpha); ctx.lineWidth = Math.max(4, height*0.065); ctx.lineCap='round'; ctx.lineJoin='round';
    ctx.beginPath(); ctx.moveTo(trunkPts[0][0], trunkPts[0][1]); for(const p of trunkPts) ctx.lineTo(p[0],p[1]); ctx.stroke();
    // trunk core with taper
    ctx.strokeStyle = rgba(ink, 0.94*alpha); ctx.lineCap='round'; ctx.lineJoin='round';
    for (let i=0;i<segs;i++){
      ctx.lineWidth = Math.max(1.8, height*(0.058 - 0.036*i/segs));
      ctx.beginPath(); ctx.moveTo(trunkPts[i][0], trunkPts[i][1]);
      const nx=(trunkPts[i+1][0]+trunkPts[i][0])/2 + (R()-0.5)*3.0, ny=(trunkPts[i+1][1]+trunkPts[i][1])/2;
      ctx.quadraticCurveTo(nx, ny, trunkPts[i+1][0], trunkPts[i+1][1]); ctx.stroke();
    }
    // bark flecks
    for (let k=0;k<10;k++){
      const t = 0.1 + R()*0.75; const idx = Math.min(segs-1, Math.floor(t*segs));
      const bx = lerp(trunkPts[idx][0], trunkPts[idx+1][0], t*segs-idx);
      const by = lerp(trunkPts[idx][1], trunkPts[idx+1][1], t*segs-idx);
      ctx.strokeStyle = rgba(ink, 0.55*alpha); ctx.lineWidth = 1.2 + R()*1.2;
      ctx.beginPath(); ctx.moveTo(bx-1, by); ctx.lineTo(bx + (R()-0.5)*5, by - height*(0.015+R()*0.03)); ctx.stroke();
    }
    // foliage pads + branches
    const nb = 6 + Math.floor(R()*3);
    const drawPad = (bx, by, side, blen, t) => {
      // ink cloud base of the pad
      const pads = 3;
      for (let p=0;p<pads;p++){
        const tt = 0.22 + 0.33*p + (R()-0.5)*0.06;
        const px = bx + side*blen*tt;
        const py = by - blen*0.30*Math.sin(Math.PI*Math.min(1,tt))*0.7 - blen*0.06 + (R()-0.5)*blen*0.08;
        const rx = blen*(0.20 + R()*0.10) * (1.0 - 0.16*p);
        const ry = rx * (0.34 + R()*0.14);
        // soft wash
        let rg = ctx.createRadialGradient(px, py, 0, px, py, rx);
        rg.addColorStop(0, rgba(ink, (0.50 + R()*0.22)*alpha));
        rg.addColorStop(0.65, rgba(ink, 0.30*alpha));
        rg.addColorStop(1, rgba(ink, 0));
        ctx.save(); ctx.translate(px, py); ctx.scale(1, ry/rx); ctx.translate(-px, -py);
        ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(px, py, rx, 0, Math.PI*2); ctx.fill();
        ctx.restore();
        // needle fans: mostly upper and outer direction, thick tiny strokes
        const n = 16 + Math.floor(R()*10);
        for (let k=0;k<n;k++){
          const an = -Math.PI*0.98 + (k/(n-1))*Math.PI*0.96 + (R()-0.5)*0.18;
          const nl = blen*(0.20 + R()*0.13) * (1.0 - 0.12*p);
          const x2 = px + Math.cos(an)*nl*1.15 + side*rx*0.22, y2 = py + Math.sin(an)*nl*0.62 + R()*2;
          ctx.strokeStyle = rgba(ink, (0.50 + R()*0.42)*alpha);
          ctx.lineWidth = Math.max(1.1, height*0.014 + R()*height*0.010);
          ctx.beginPath(); ctx.moveTo(px + (R()-0.5)*rx*0.3, py + ry*0.25);
          ctx.quadraticCurveTo(px + (x2-px)*0.55 + side*2, py + (y2-py)*0.45 - 2, x2, y2); ctx.stroke();
        }
      }
    };
    for (let b=0;b<nb;b++){
      const t = 0.26 + 0.68*(b/(nb-1)) + (R()-0.5)*0.035;
      const idx = Math.min(segs-1, Math.floor(t*segs));
      const bx = lerp(trunkPts[idx][0], trunkPts[idx+1][0], t*segs-idx);
      const by = lerp(trunkPts[idx][1], trunkPts[idx+1][1], t*segs-idx);
      // alternate sides, occasionally two-sided
      let side = (b%2===0?1:-1);
      if (R()<0.18) side = -side;
      const blen = height*(0.34 - 0.20*t) * (0.85+R()*0.40);
      const ex = bx + side*blen, ey = by - blen*0.18 + (R()-0.5)*blen*0.10;
      // branch
      ctx.strokeStyle = rgba(ink, 0.92*alpha); ctx.lineWidth = Math.max(1.4, height*0.028*(1.15-t)); ctx.lineCap='round';
      ctx.beginPath(); ctx.moveTo(bx,by);
      ctx.quadraticCurveTo(bx + side*blen*0.45, by - blen*0.26, ex, ey); ctx.stroke();
      drawPad(bx, by, side, blen, t);
    }
    // crown pad
    const tx=trunkPts[segs][0], ty=trunkPts[segs][1];
    drawPad(tx - height*0.04, ty + height*0.03, leanDir, height*0.26, 1.0);
    ctx.restore();
  }

  // ---------------- paint one plate ----------------
  function paintLayer(spec, idx){
    const physW = Math.round((U_MAX - U_MIN) * SCALE_PHYS);
    const physH = Math.round((V_MAX - V_MIN) * SCALE_PHYS);
    const cv = document.createElement('canvas'); cv.width = physW; cv.height = physH;
    const ctx = cv.getContext('2d');
    const s = SCALE_PHYS / D; // physical px per design-unit pixel
    ctx.setTransform(s, 0, 0, s, -U_MIN*D*s, -V_MIN*D*s);
    const R = rng(spec.seed * 97 + 5);
    const ridge = makeRidge(spec);
    const pts = ridgePoints(ridge);
    const topMost = Math.min(...pts.map(p=>p[1]));
    const fadeA = spec.fadeStart * D, fadeB = spec.fadeEnd * D;
    const ink = spec.ink;
    const x0 = U_MIN*D - 30, x1 = U_MAX*D + 30, yBottom = 1400, yTop = V_MIN*D - 20;

    // ---- silhouette clip + base wash ----
    ctx.save();
    pathFromPoints(ctx, pts.map(p=>[p[0], p[1]]), yBottom);
    ctx.clip();

    // broad base wash, vertical profile
    const g = ctx.createLinearGradient(0, topMost, 0, fadeB);
    const peakA = spec.alphaTop, midA = spec.alphaMid;
    g.addColorStop(0.0, rgba(ink, peakA));
    g.addColorStop(clamp((fadeA - topMost) / (fadeB - topMost), 0.02, 0.95), rgba(ink, midA));
    g.addColorStop(1.0, rgba(ink, 0));
    ctx.fillStyle = g;
    ctx.fillRect(x0, yTop, x1 - x0, yBottom - yTop);

    // large-scale tonal variation (wet ink pooled in places)
    const washN = 26 + idx*8;
    for (let i=0;i<washN;i++){
      const X = lerp(-1150, 1150, R());
      const rY = ridge(X/D) * D;
      if (rY > fadeB) continue;
      const depthPx = (0.10 + R()*0.55) * (fadeB - rY);
      const Y = rY + depthPx;
      const rad = 90 + R()*260;
      const a = 0.035 + R()*0.085 * (idx>=2 ? 1.2 : 0.8);
      const rg = ctx.createRadialGradient(X, Y, 0, X, Y, rad);
      rg.addColorStop(0, rgba(ink, a));
      rg.addColorStop(0.55, rgba(ink, a*0.45));
      rg.addColorStop(1, rgba(ink, 0));
      ctx.fillStyle = rg; ctx.fillRect(X-rad, Y-rad, rad*2, rad*2);
    }

    // ridge-side darkening: clipped strokes with decreasing width
    const ridgePath = pts.map(p=>[p[0], p[1]]);
    for (let k=0;k<spec.ridgeW.length;k++){
      strokePolyline(ctx, ridgePath, rgba(ink,1), spec.ridgeW[k], spec.ridgeA[k]);
    }

    // inner rock-face washes / dark clefts
    const peakList = spec.peaks.slice().sort((a,b)=>b[1]-a[1]);
    for (let pi=0;pi<Math.min(peakList.length, idx>=2?7:4);pi++){
      const pk = peakList[pi];
      const cx = pk[0]*D, cyBase = (spec.base - pk[1])*D;
      const sides = (pi%2===0) ? [-1, 1] : [1, -1];
      for (const sd of sides){
        const w = pk[2]*D*0.28*(0.7+R()*0.5);
        const cx2 = cx + sd*w;
        const cy = cyBase + (fadeB-cyBase)*(0.24+R()*0.2);
        ctx.save();
        ctx.translate(cx2, cy);
        ctx.scale(0.72, 1.9);
        const rr = w*2.2;
        const rg = ctx.createRadialGradient(0, 0, 0, 0, 0, rr);
        rg.addColorStop(0, rgba(ink, 0.34 + 0.12*R()));
        rg.addColorStop(0.45, rgba(ink, 0.16));
        rg.addColorStop(0.8, rgba(ink, 0.04));
        rg.addColorStop(1, rgba(ink, 0));
        ctx.fillStyle = rg; ctx.fillRect(-rr, -rr, rr*2, rr*2);
        ctx.restore();
      }
    }

    // ---- cun strokes (皴) ----
    const cunCount = spec.clusters;
    for (let c=0;c<cunCount;c++){
      // choose a peak-biased X
      let u;
      if (R() < 0.62 && peakList.length){
        const pk = peakList[Math.floor(R()*peakList.length)];
        u = pk[0] + (R()-0.5)*pk[2]*1.8;
      } else u = lerp(-1.08, 1.08, R());
      const X0 = u*D;
      const rY = ridge(u)*D;
      if (rY > fadeB - 20) continue;
      const slope = (ridge((X0+10)/D) - ridge((X0-10)/D)) / 20;
      const n = Math.floor(lerp(spec.strokesPer[0], spec.strokesPer[1], R()));
      // local darkening behind the cluster
      if (idx >= 1){
        const ry2 = rY + (fadeB - rY) * (0.12 + R()*0.4);
        const rr = 70 + R()*130;
        const rg = ctx.createRadialGradient(X0, ry2, 0, X0, ry2, rr);
        rg.addColorStop(0, rgba(ink, 0.10 + 0.08*R()));
        rg.addColorStop(1, rgba(ink, 0));
        ctx.fillStyle = rg; ctx.fillRect(X0-rr, ry2-rr, rr*2, rr*2);
      }
      for (let k=0;k<n;k++){
        const X = X0 + (R()-0.5)*pk2Width(peakList) * 0.8 + (R()-0.5)*60;
        const rrY = ridge(X/D)*D;
        if (rrY > fadeB - 10) continue;
        const depth = Math.pow(R(), 1.35) * (fadeB - rrY) * 0.86 + 6;
        const Y = rrY + depth;
        const localSlope = slope*0.75 + (R()-0.5)*0.55;
        const len = Math.max(10, (18 + R()*80) * (0.65 + 0.55*idx/3));
        const ang = Math.PI/2 + Math.atan(localSlope)*0.55 + (R()-0.5)*0.32;
        const dx = Math.cos(ang)*len, dy = Math.sin(ang)*len;
        const bend = (R()-0.5)*len*0.55;
        const w = (0.8 + R()*R()*4.6) * (idx>=2 ? 1.25 : 1.0);
        const a = spec.strokes * (0.45 + R()*0.85) * (0.55 + 0.45*(1-depth/(fadeB-rrY)));
        ctx.strokeStyle = rgba(ink, a);
        ctx.lineWidth = w; ctx.lineCap='round';
        // occasionally a dry / split stroke
        ctx.beginPath(); ctx.moveTo(X, Y);
        ctx.quadraticCurveTo(X + dx*0.5 - dy/len*bend*0.4, Y + dy*0.5 + dx/len*bend*0.4, X + dx, Y + dy);
        ctx.stroke();
        if (R() < 0.16){ // split end of a dry brush
          ctx.strokeStyle = rgba(ink, a*0.7); ctx.lineWidth = Math.max(0.5, w*0.45);
          ctx.beginPath(); ctx.moveTo(X + dx*0.45, Y + dy*0.45);
          ctx.lineTo(X + dx*1.12 + (R()-0.5)*6, Y + dy*1.1 + (R()-0.5)*6); ctx.stroke();
        }
        // occasional pale scratch (飞白) in the stroke
        if (R() < 0.10){
          ctx.save(); ctx.globalCompositeOperation='destination-out';
          ctx.strokeStyle = 'rgba(0,0,0,'+(0.10+R()*0.14)+')'; ctx.lineWidth = Math.max(0.6, w*0.5);
          ctx.beginPath(); ctx.moveTo(X + dx*0.15, Y + dy*0.15);
          ctx.lineTo(X + dx*(0.7+R()*0.3), Y + dy*(0.7+R()*0.3)); ctx.stroke();
          ctx.restore();
        }
      }
    }

    // ---- strata / inner contour lines ----
    if (spec.strata > 0){
      for (let st=0; st<spec.strata; st++){
        const offBase = (0.035 + st*0.052 + R()*0.018);
        let drawing = false;
        ctx.lineCap='round'; ctx.lineJoin='round';
        for (let X=-1140; X<1140; X+=7){
          const rY = ridge(X/D)*D;
          const depth = (fadeB - rY) * offBase + (noise1(X*0.021 + st*7.7, spec.seed+31) - 0.5) * 36;
          const Y = rY + depth;
          const vis = (rY < fadeB - 100) && (noise1(X*0.012 + st*3.3, spec.seed+st*4.1) > 0.44 - idx*0.05) && (fbm1(X*0.008+st*5.1, spec.seed+st) > 0.26);
          if (!drawing || !vis){
            if (drawing) ctx.stroke();
            if (vis){ ctx.beginPath(); ctx.moveTo(X, Y); drawing = true; }
            else drawing = false;
          } else { ctx.lineTo(X, Y); }
          if (drawing){
            ctx.strokeStyle = rgba(ink, 0.10 + 0.12*R());
            ctx.lineWidth = 1.2 + R()*2.2 * (idx>=2?1.3:1);
            // stroke is committed on segments of ~20 px to vary width/alpha
            if ((X+1140) % 28 === 0){ ctx.stroke(); ctx.beginPath(); ctx.moveTo(X, Y); }
          }
        }
        if (drawing) ctx.stroke();
      }
    }

    // ---- dry-brush erasure (飞白 / paper breathing) ----
    for (let d=0; d<spec.dry; d++){
      const X0 = lerp(-1100, 1100, R());
      const rY = ridge(X0/D)*D;
      if (rY > fadeB - 30) continue;
      const frac = 0.08 + R()*0.7;
      const Y0 = rY + (fadeB - rY)*frac;
      const ang = Math.PI/2 + (R()-0.5)*1.6 + (R()<0.25 ? Math.PI*0.5 : 0);
      const len = 26 + R()*95;
      const lines = 3 + Math.floor(R()*7);
      ctx.save(); ctx.globalCompositeOperation='destination-out'; ctx.lineCap='round';
      for (let k=0;k<lines;k++){
        const off = (k - lines/2) * (1.2 + R()*3.0);
        const ox = X0 + Math.cos(ang+Math.PI/2)*off, oy = Y0 + Math.sin(ang+Math.PI/2)*off;
        const l2 = len*(0.30 + R()*0.7);
        ctx.strokeStyle = 'rgba(0,0,0,'+(0.025 + R()*0.060)+')';
        ctx.lineWidth = 0.6 + R()*1.5;
        ctx.beginPath(); ctx.moveTo(ox, oy);
        ctx.quadraticCurveTo(ox + Math.cos(ang)*l2*0.5 + (R()-0.5)*10, oy + Math.sin(ang)*l2*0.5 + (R()-0.5)*10,
                             ox + Math.cos(ang)*l2, oy + Math.sin(ang)*l2);
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.restore(); // end silhouette clip

    // ---- crisp ridge contour strokes on top of the edge ----
    const nSeg = 7;
    for (let pass=0; pass<2; pass++){
      let i = 0;
      while (i < pts.length - 1){
        const segLen = 4 + Math.floor(R()*12);
        const j = Math.min(pts.length-1, i + segLen);
        const gap = R() < (pass===0 ? 0.10 : 0.34);
        if (!gap){
          ctx.beginPath(); ctx.moveTo(pts[i][0], pts[i][1] + (pass===0?0:1.4));
          for (let k=i+1;k<=j;k++) ctx.lineTo(pts[k][0], pts[k][1] + (pass===0?0:1.4));
          ctx.strokeStyle = rgba(ink, (pass===0 ? 0.78 : 0.36) * (idx===0 ? 0.55 : 1));
          ctx.lineWidth = (pass===0 ? 1.3 + R()*2.6 : 0.7 + R()*1.3) * (idx===0?0.75:1);
          ctx.lineCap='round'; ctx.lineJoin='round';
          ctx.stroke();
        }
        i = j + Math.floor(R()*3);
      }
    }
    // tiny ink flecks near ridge
    const flecks = idx===0 ? 30 : 90 + idx*35;
    for (let i=0;i<flecks;i++){
      const X = lerp(-1120, 1120, R());
      const Y = ridge(X/D)*D + (R()-0.25)*18;
      const rad = 0.5 + R()*R()*2.6;
      ctx.fillStyle = rgba(ink, (0.25 + R()*0.55) * (idx===0?0.5:1));
      ctx.beginPath(); ctx.ellipse(X, Y, rad*(0.6+R()*1.4), rad, R()*3.14, 0, Math.PI*2); ctx.fill();
    }

    // ---- base fade to mist (destination-in) ----
    if (fadeA < 1250){
      ctx.save();
      ctx.globalCompositeOperation = 'destination-in';
      const fg = ctx.createLinearGradient(0, fadeA, 0, fadeB);
      fg.addColorStop(0, 'rgba(0,0,0,1)');
      fg.addColorStop(0.55, 'rgba(0,0,0,0.62)');
      fg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = fg; ctx.fillRect(x0, yTop, x1-x0, yBottom-yTop+200);
      ctx.restore();
    }

    // ---- trees ----
    if (spec.pines > 0){
      for (let p=0;p<spec.pines;p++){
        let u;
        if (idx===3) u = (p<4) ? lerp(-0.96,-0.56,R()) : lerp(0.80,0.98,R());
        else u = lerp(-0.95, 0.97, R());
        const Y0 = ridge(u)*D;
        if (Y0 > fadeB - 40) continue;
        const far = idx <= 1;
        const h = (idx===3 ? 100 + R()*78 : (idx===2 ? 24 + R()*30 : 9 + R()*10));
        drawPine(ctx, u*D, Y0+1.5, h, spec.seed*7 + p*13, ink, idx===0 ? 0.5 : (idx===1 ? 0.65 : 1), (R()<0.5?-1:1));
      }
    }

    return { canvas: cv, name: spec.name, depth: spec.depth };
  }

  function pk2Width(peakList){
    if (!peakList.length) return 100;
    return (peakList[0][2] || 0.2) * D * 0.9;
  }

  let layers = null;
  function build(){
    layers = LAYERS.map((spec, idx) => paintLayer(spec, idx));
    return layers;
  }
  function getLayers(){ return layers; }

  return { build, getLayers, TEX: { uMin:U_MIN, uMax:U_MAX, vMin:V_MIN, vMax:V_MAX }, D };
})();
