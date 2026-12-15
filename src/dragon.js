// 《墨龙》 — procedural Chinese ink-gold dragon, cranes, ink ring and calligraphy (Canvas 2D foreground).
window.MLDragon = (() => {
  const TAU = Math.PI * 2;
  const clamp = (x,a=0,b=1)=>Math.min(b,Math.max(a,x));
  const lerp = (a,b,t)=>a+(b-a)*t;
  const sstep = (a,b,x)=>{ const t=clamp((x-a)/(b-a)); return t*t*(3-2*t); };
  const smooth = (x)=>x*x*(3-2*x);
  const easeOut = (t)=>1-Math.pow(1-t,3);
  const easeInOut = (t)=>t<0.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2;
  const hash = (n)=>{ const s=Math.sin(n*127.1+311.7)*43758.5453123; return s-Math.floor(s); };
  function rng(seed){ let a=seed>>>0; return ()=>{ a|=0; a=a+0x6D2B79F5|0; let t=Math.imul(a^a>>>15,1|a); t=t+Math.imul(t^t>>>7,61|t)^t; return ((t^t>>>14)>>>0)/4294967296; }; }

  // stage helpers: design coords are 1920x1080; stage u = (X-960)/1080, v = Y/1080
  const PX = (u)=>960+u*1080, PY = (v)=>v*1080;

  // palette
  const C = {
    ink: '#100d0b', inkDeep: '#070605', inkSoft: '#2a221b', inkWarm: '#3a2d21',
    inkBlue: '#1a1c1e', goldD: '#6e4f1f', gold: '#c69747', goldL: '#e8c273', goldH: '#f8e2a8',
    ivory: '#efe2c6', ivoryD: '#b59a6c', mouth: '#3a0f0b', tongue: '#8a261b', tongueL: '#cc563a',
    cinnabar: '#b33420', paper: '#f2e9d6'
  };

  // ============================================================
  // geometry helpers
  // ============================================================
  function bez(p0,p1,p2,p3,t){
    const u=1-t, a=u*u*u, b=3*u*u*t, c=3*u*t*t, d=t*t*t;
    return [a*p0[0]+b*p1[0]+c*p2[0]+d*p3[0], a*p0[1]+b*p1[1]+c*p2[1]+d*p3[1]];
  }
  function bezD(p0,p1,p2,p3,t){
    const u=1-t, a=3*u*u, b=6*u*t, c=3*t*t;
    return [a*(p1[0]-p0[0])+b*(p2[0]-p1[0])+c*(p3[0]-p2[0]), a*(p1[1]-p0[1])+b*(p2[1]-p1[1])+c*(p3[1]-p2[1])];
  }
  function ribbon(ctx, pts, widths, close=true){
    const n=pts.length;
    if(n<2) return;
    const L=[], Rr=[];
    for(let i=0;i<n;i++){
      const p=pts[i];
      const a=pts[Math.max(0,i-1)], b=pts[Math.min(n-1,i+1)];
      let tx=b[0]-a[0], ty=b[1]-a[1]; const l=Math.hypot(tx,ty)||1; tx/=l; ty/=l;
      const nx=-ty, ny=tx, w=Math.max(0,widths[i])/2;
      L.push([p[0]+nx*w, p[1]+ny*w]);
      Rr.push([p[0]-nx*w, p[1]-ny*w]);
    }
    ctx.beginPath(); ctx.moveTo(L[0][0], L[0][1]);
    for(let i=1;i<n;i++) ctx.lineTo(L[i][0], L[i][1]);
    for(let i=n-1;i>=0;i--) ctx.lineTo(Rr[i][0], Rr[i][1]);
    ctx.closePath();
  }
  function bezRibbonPts(p0,p1,p2,p3,n=24){
    const pts=[]; for(let i=0;i<=n;i++) pts.push(bez(p0,p1,p2,p3,i/n)); return pts;
  }
  function strokeCurve(ctx, pts, color, width, alpha=1){
    ctx.save(); ctx.globalAlpha=alpha; ctx.strokeStyle=color; ctx.lineWidth=width; ctx.lineCap='round'; ctx.lineJoin='round';
    ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); for(let i=1;i<pts.length;i++) ctx.lineTo(pts[i][0], pts[i][1]); ctx.stroke(); ctx.restore();
  }
  function linGrad(ctx, x0,y0,x1,y1, stops){
    const g=ctx.createLinearGradient(x0,y0,x1,y1); for(const s of stops) g.addColorStop(s[0], s[1]); return g;
  }
  function radGrad(ctx, x,y,r0,r1, stops){
    const g=ctx.createRadialGradient(x,y,r0,x,y,r1); for(const s of stops) g.addColorStop(s[0], s[1]); return g;
  }
  function roundRect(ctx,x,y,w,h,r){ ctx.beginPath(); ctx.moveTo(x+r,y); ctx.arcTo(x+w,y,x+w,y+h,r); ctx.arcTo(x+w,y+h,x,y+h,r); ctx.arcTo(x,y+h,x,y,r); ctx.arcTo(x,y,x+w,y,r); ctx.closePath(); }

  // ============================================================
  // scales
  // ============================================================
  // Draw one scale centered at (x,y), aligned with local body frame; size h; gold highlights.
  function drawScale(ctx, x, y, size, rot, opts={}){
    const { gold=1, lit=0, alpha=1, fillA=0.95, grow=1, rimBase=0.34 } = opts;
    if (alpha <= 0.005 || grow <= 0.02) return;
    ctx.save();
    ctx.translate(x,y); ctx.rotate(rot); ctx.scale(size*grow, size*grow);
    ctx.globalAlpha *= alpha;
    // leaf-shield scale with free tip toward -x (tail-ward)
    const path = ()=>{
      ctx.beginPath();
      ctx.moveTo(0.42, 0.00);
      ctx.bezierCurveTo(0.36, -0.28, 0.14, -0.52, -0.12, -0.485);
      ctx.bezierCurveTo(-0.40, -0.44, -0.64, -0.18, -0.70, 0.00);
      ctx.bezierCurveTo(-0.64, 0.18, -0.40, 0.44, -0.12, 0.485);
      ctx.bezierCurveTo(0.14, 0.52, 0.36, 0.28, 0.42, 0.00);
      ctx.closePath();
    };
    path();
    const g = linGrad(ctx, 0.25, -0.48, -0.45, 0.42, [
      [0, 'rgba(58,48,36,0.98)'], [0.35, 'rgba(26,21,17,0.98)'], [0.72, 'rgba(11,9,8,0.99)'], [1, 'rgba(5,4,4,0.99)']
    ]);
    ctx.fillStyle = g; ctx.globalAlpha *= fillA; ctx.fill(); ctx.globalAlpha /= fillA;
    const ga = clamp(0.72*gold + 0.12, 0, 1);
    ctx.lineCap='round'; ctx.lineJoin='round';
    // closed base rim, dimmer
    ctx.strokeStyle = `rgba(120,88,42,${rimBase*ga})`; ctx.lineWidth = 0.062;
    ctx.beginPath();
    ctx.moveTo(-0.10, -0.48);
    ctx.bezierCurveTo(0.14, -0.52, 0.36, -0.28, 0.42, 0.0);
    ctx.bezierCurveTo(0.36, 0.28, 0.14, 0.52, -0.10, 0.48);
    ctx.stroke();
    // bright free rim on the tail-ward edge
    ctx.strokeStyle = `rgba(160,120,58,${0.85*ga})`; ctx.lineWidth = 0.085;
    ctx.beginPath();
    ctx.moveTo(0.10, -0.495); ctx.bezierCurveTo(-0.18, -0.535, -0.48, -0.35, -0.66, -0.12);
    ctx.moveTo(0.10, 0.495); ctx.bezierCurveTo(-0.18, 0.535, -0.48, 0.35, -0.66, 0.12);
    ctx.stroke();
    ctx.strokeStyle = `rgba(245,212,142,${0.88*ga})`; ctx.lineWidth = 0.040;
    ctx.beginPath();
    ctx.moveTo(0.08, -0.475); ctx.bezierCurveTo(-0.18, -0.51, -0.44, -0.335, -0.62, -0.14);
    ctx.moveTo(-0.60, -0.09); ctx.quadraticCurveTo(-0.73, -0.04, -0.72, 0.025);
    ctx.quadraticCurveTo(-0.69, 0.10, -0.58, 0.17);
    ctx.moveTo(0.08, 0.475); ctx.bezierCurveTo(-0.18, 0.51, -0.44, 0.335, -0.62, 0.14);
    ctx.stroke();
    // inner contour (ink ridge)
    ctx.strokeStyle = 'rgba(0,0,0,0.52)'; ctx.lineWidth = 0.040;
    ctx.beginPath(); ctx.moveTo(0.12,-0.28); ctx.quadraticCurveTo(-0.18,-0.27,-0.43,0.0);
    ctx.quadraticCurveTo(-0.18,0.27,0.12,0.28); ctx.stroke();
    ctx.strokeStyle = 'rgba(150,124,86,0.26)'; ctx.lineWidth = 0.035;
    ctx.beginPath(); ctx.moveTo(0.08,-0.22); ctx.quadraticCurveTo(-0.14,-0.22,-0.32,-0.02); ctx.stroke();
    // glint
    if (lit > 0.02){
      const gl = clamp(lit,0,1);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const rg = radGrad(ctx, 0.02, -0.14, 0, 0.70, [[0, `rgba(255,226,160,${0.55*gl})`],[0.45, `rgba(230,170,80,${0.22*gl})`],[1,'rgba(230,170,80,0)']]);
      ctx.fillStyle = rg; path(); ctx.fill();
      ctx.strokeStyle = `rgba(255,242,205,${0.85*gl})`; ctx.lineWidth = 0.046;
      ctx.beginPath(); ctx.moveTo(-0.40,-0.31); ctx.quadraticCurveTo(-0.12,-0.50,0.14,-0.40); ctx.stroke();
      ctx.restore();
      ctx.fillStyle = `rgba(255,247,220,${0.8*gl})`;
      ctx.beginPath(); ctx.ellipse(-0.12,-0.25, 0.10, 0.045, -0.3, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }

  // ============================================================
  // hair / mane / whisker strands
  // ============================================================
  function makeStrand(opts){
    const { n=26, x=0, y=0, angle=Math.PI, len=1.0, w0=0.06, w1=0.006, curl=0.5, freq=5.5,
      phase=0, speed=1.6, t=0, wind=0, taperPow=0.85, waveGrow=1.0 } = opts;
    const pts=[], ws=[];
    let px=x, py=y;
    const seg = len / n;
    for(let i=0;i<=n;i++){
      const s=i/n;
      // integrate direction; waves grow toward the tip like hair in a current
      const ang = angle + (curl * Math.sin(s * freq + phase - t * speed) + 0.35*curl*Math.sin(s*freq*1.9 + phase*0.6 - t*speed*1.35)) * Math.pow(s, waveGrow) + wind * s * s;
      pts.push([px,py]);
      ws.push(lerp(w0, w1, Math.pow(s, taperPow)));
      px += Math.cos(ang) * seg; py += Math.sin(ang) * seg;
    }
    return { pts, ws };
  }

  function drawHair(ctx, strand, color, alpha=1, highlight=null, highlightAlpha=0.35){
    const { pts, ws } = strand;
    ctx.save();
    ribbon(ctx, pts, ws);
    ctx.fillStyle = color; ctx.globalAlpha *= alpha; ctx.fill();
    if (highlight){
      // thin warm highlight ribbon along the upper side
      const hp = pts.map((p,i)=>{
        const a=pts[Math.max(0,i-1)], b=pts[Math.min(pts.length-1,i+1)];
        let tx=b[0]-a[0], ty=b[1]-a[1]; const l=Math.hypot(tx,ty)||1; tx/=l; ty/=l;
        const off = ws[i]*0.22;
        return [p[0]-ty*off, p[1]+tx*off];
      });
      const hw = ws.map((w,i)=> Math.max(0.0, w*0.30*Math.sin(Math.min(1,i/(pts.length-1))*Math.PI)));
      ribbon(ctx, hp, hw);
      ctx.fillStyle=highlight; ctx.globalAlpha = alpha*highlightAlpha; ctx.fill();
    }
    ctx.restore();
  }

  // ============================================================
  // antlers
  // ============================================================
  function antlerSegments(bx, by, sc=1){
    // each segment: [p0x,p0y, c1x,c1y, c2x,c2y, p3x,p3y, w0,w1]
    const S=(x,y)=>[bx+x*sc, by+y*sc];
    const mk=(p0,c1,c2,p3,w0,w1)=>[...S(...p0),...S(...c1),...S(...c2),...S(...p3),w0*sc,w1*sc];
    return [
      // main beam sweeping up and back
      mk([0.00,0.05],[0.00,-0.18],[0.03,-0.42],[-0.16,-0.72],0.118,0.020),
      // front tines
      mk([0.012,-0.16],[0.15,-0.22],[0.235,-0.36],[0.205,-0.53],0.072,0.011),
      mk([0.00,-0.40],[0.12,-0.48],[0.185,-0.60],[0.125,-0.76],0.060,0.009),
      // back crown tine
      mk([-0.055,-0.55],[-0.20,-0.61],[-0.315,-0.73],[-0.315,-0.89],0.060,0.008),
      // rear lower tine
      mk([-0.005,-0.26],[-0.14,-0.31],[-0.255,-0.41],[-0.285,-0.55],0.052,0.008),
      // small forward crown
      mk([-0.005,-0.63],[0.03,-0.72],[0.06,-0.80],[0.045,-0.88],0.040,0.007),
      // basal burr
      mk([0.00,-0.015],[0.025,-0.06],[0.055,-0.10],[0.105,-0.15],0.092,0.032),
    ];
  }
  function drawAntler(ctx, bx, by, sc, t, alpha, glow, far=false){
    const segs = antlerSegments(bx,by,sc);
    ctx.save();
    ctx.globalAlpha *= alpha;
    // draw tines first, main beam last
    const order = [5,4,2,1,3,6,0];
    for (const idx of order){
      const s = segs[idx];
      const p0=[s[0],s[1]], c1=[s[2],s[3]], c2=[s[4],s[5]], p3=[s[6],s[7]];
      const n=24, pts=[], ws=[];
      for(let i=0;i<=n;i++){
        const u=i/n;
        pts.push(bez(p0,c1,c2,p3,u));
        const w=lerp(s[8], s[9], Math.pow(u,0.82)) * (1 + 0.06*Math.sin(u*17+t*1.3+idx));
        ws.push(Math.max(0.003, w));
      }
      // ink core
      ribbon(ctx, pts, ws);
      const g = linGrad(ctx, p0[0], p0[1], p3[0], p3[1], [
        [0, far ? '#18120c' : '#201810'], [0.28, far ? '#2f2416' : '#46341e'], [0.55, far ? '#46351b' : '#72562b'],
        [0.78, far ? '#332818' : '#503d21'], [1, '#120e0a']
      ]);
      ctx.fillStyle=g; ctx.fill();
      // bright gold rim along the upper/left edge, dimmer on the other
      const ga = (far ? 0.32 : 0.62) * (0.66 + 0.34*glow);
      ctx.lineJoin='round'; ctx.lineCap='round';
      for (const side of [-1,1]){
        const edge = pts.map((p,i)=>{
          const a=pts[Math.max(0,i-1)], b=pts[Math.min(n,i+1)];
          let tx=b[0]-a[0], ty=b[1]-a[1]; const l=Math.hypot(tx,ty)||1; tx/=l; ty/=l;
          return [p[0]+side*(-ty)*ws[i]*0.5, p[1]+side*(tx)*ws[i]*0.5];
        });
        strokeCurve(ctx, edge, `rgba(240,200,122,${ga*(side<0?0.72:0.40)})`, Math.max(0.005, 0.011*sc));
      }
      // warm inner ridge highlight, only on the thick part
      const mid = pts.slice(2, Math.max(4, Math.floor(n*0.82))).map((p,i)=>{
        const k=i+2; return [p[0]-ws[k]*0.16, p[1]-ws[k]*0.10];
      });
      ctx.strokeStyle = `rgba(248,216,150,${ga*0.42})`; ctx.lineWidth = Math.max(0.004, 0.009*sc); ctx.lineCap='round';
      ctx.beginPath(); ctx.moveTo(mid[0][0], mid[0][1]); for(const p of mid) ctx.lineTo(p[0],p[1]); ctx.stroke();
      // dark ink tip
      const tip=pts[n];
      ctx.fillStyle='rgba(12,9,7,0.95)';
      ctx.beginPath(); ctx.arc(tip[0], tip[1], Math.max(0.006, ws[n-1]*0.55), 0, TAU); ctx.fill();
    }
    // faint gold glow at the base
    ctx.save(); ctx.globalCompositeOperation='lighter';
    const gr = radGrad(ctx, bx, by-0.05*sc, 0, 0.32*sc, [[0, `rgba(255,196,105,${0.15*glow})`],[1,'rgba(255,196,105,0)']]);
    ctx.fillStyle=gr; ctx.fillRect(bx-0.4*sc, by-0.45*sc, 0.8*sc, 0.8*sc);
    ctx.restore();
    ctx.restore();
  }

  // ============================================================
  // whiskers
  // ============================================================
  function drawWhisker(ctx, base, ctrl, opts={}){
    const { t=0, phase=0, width=0.022, alpha=1, wind=0, glow=1, far=false } = opts;
    const n=42; const pts=[], ws=[];
    for(let i=0;i<=n;i++){
      const u=i/n;
      // animate control points; tip lags behind the root
      const lag = Math.sin(t*2.6 - phase - u*2.6);
      const lag2 = Math.sin(t*3.7 - phase*1.3 - u*4.2 + 0.7);
      const c1=[ctrl[0][0] + 0.06*lag, ctrl[0][1] + 0.045*lag2 + 0.05*base[0]*wind*0.0];
      const c2=[ctrl[1][0] + 0.13*lag2, ctrl[1][1] + 0.08*lag + wind*0.0];
      const p3=[ctrl[2][0] + 0.20*lag2, ctrl[2][1] + 0.12*lag];
      // wind pushes whisker back
      const tip=[p3[0] - wind*0.35, p3[1] + wind*0.10 + u*u*0.0];
      // rebuild for each sample (cheap enough)
      const P1=[lerp(base[0], c1[0], 1), c1[1]];
      const Q1=[lerp(base[0], c1[0], 0.55) - wind*0.10, c1[1]];
      const Q2=[lerp(c2[0], tip[0], 0.5) - wind*0.12, lerp(c2[1], tip[1], 0.5)];
      const P3=[tip[0], tip[1]];
      pts.push(bez(base, Q1, Q2, P3, u));
      ws.push(Math.max(0.0022, width * Math.pow(1-u, 0.72) * (0.65 + 0.35*Math.sin(Math.min(1,u*3)*Math.PI*0.5))));
    }
    ctx.save();
    ctx.globalAlpha *= alpha;
    // soft aura
    if (glow > 0.01){
      ctx.save(); ctx.globalCompositeOperation='lighter';
      ctx.strokeStyle = `rgba(240,190,100,${(far?0.10:0.18)*glow})`; ctx.lineWidth = width*3.2; ctx.lineCap='round'; ctx.lineJoin='round';
      ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); for(const p of pts) ctx.lineTo(p[0],p[1]); ctx.stroke();
      ctx.restore();
    }
    // core ribbon
    ribbon(ctx, pts, ws);
    const g = linGrad(ctx, base[0],base[1], pts[n][0], pts[n][1], far
      ? [[0,'#6d5327'],[0.5,'#98763a'],[1,'#513f23']]
      : [[0,'#b38a43'],[0.28,'#f1cd82'],[0.65,'#d9a95a'],[1,'#7d5c2c']]);
    ctx.fillStyle=g; ctx.fill();
    // highlight line
    const hp = pts.map((p,i)=>{
      const a=pts[Math.max(0,i-1)], b=pts[Math.min(n,i+1)]; let tx=b[0]-a[0], ty=b[1]-a[1]; const l=Math.hypot(tx,ty)||1;
      return [p[0]-ty/l*ws[i]*0.24, p[1]+tx/l*ws[i]*0.24];
    });
    ribbon(ctx, hp, ws.map(w=>Math.max(0, w*0.30)));
    ctx.fillStyle = far ? 'rgba(230,196,130,0.22)' : 'rgba(255,240,200,0.72)'; ctx.fill();
    // tiny tip
    ctx.fillStyle='rgba(255,232,170,0.5)';
    ctx.beginPath(); ctx.arc(pts[n][0], pts[n][1], width*0.28, 0, TAU); ctx.fill();
    ctx.restore();
  }

  // ============================================================
  // teeth and mouth
  // ============================================================
  function drawTooth(ctx, x, y, len, w, dir, curve=0.15, alpha=1){
    // dir: 1 = pointing down, -1 = pointing up
    ctx.save(); ctx.translate(x,y);
    const tipX = curve*len, tipY = dir*len;
    const g = linGrad(ctx, 0,0, tipX,tipY, [[0,'#bfa778'],[0.25,'#f2e7ce'],[0.7,'#e8d9b8'],[1,'#9f8559']]);
    ctx.beginPath();
    ctx.moveTo(-w*0.5, 0);
    ctx.quadraticCurveTo(-w*0.42, dir*len*0.45, tipX, tipY);
    ctx.quadraticCurveTo(w*0.42 + curve*len*0.2, dir*len*0.5, w*0.5, 0);
    ctx.closePath();
    ctx.fillStyle=g; ctx.globalAlpha*=alpha; ctx.fill();
    ctx.strokeStyle='rgba(40,30,18,0.65)'; ctx.lineWidth=w*0.08; ctx.stroke();
    ctx.strokeStyle='rgba(255,248,225,0.55)'; ctx.lineWidth=w*0.09; ctx.lineCap='round';
    ctx.beginPath(); ctx.moveTo(-w*0.18, dir*len*0.12); ctx.quadraticCurveTo(-w*0.10, dir*len*0.4, tipX*0.7, dir*len*0.78); ctx.stroke();
    // gold gum ring
    ctx.fillStyle='rgba(190,146,72,0.6)'; ctx.beginPath(); ctx.ellipse(0,0,w*0.62,w*0.16,0,0,TAU); ctx.fill();
    ctx.restore();
  }

  // ============================================================
  // HEAD
  // ============================================================
  function maneStrands(seed=7, front=false){
    const R = rng(seed);
    const arr=[];
    const count = front ? 14 : 28;
    for (let i=0;i<count;i++){
      const t = count>1 ? i/(count-1) : 0;
      const ox = (front ? -0.05 : -0.08) - 0.11*Math.sin(t*Math.PI) + (R()-0.5)*0.06;
      const oy = front ? lerp(0.02, 0.22, t) + (R()-0.5)*0.04 : lerp(-0.38, 0.20, t) + (R()-0.5)*0.05;
      const baseAng = Math.PI + lerp(-0.66, 0.58, t) + (R()-0.5)*0.28;
      const long = (front ? 0.48 : 0.60) + R()*(front ? 0.42 : 0.60) + 0.16*Math.sin(t*Math.PI);
      arr.push({
        x: ox, y: oy, angle: baseAng, len: long, w0: 0.070 + R()*0.062,
        w1: 0.005, curl: 0.50 + R()*0.55, freq: 4.0 + R()*3.0,
        phase: R()*6.28, speed: 1.20 + R()*0.85, wind: 0.0, layer: front?'front':'back',
        gold: R() < 0.34, warm: R() < 0.55
      });
    }
    arr.sort((a,b)=>a.len-b.len);
    return arr;
  }
  function drawManeWash(ctx, t, wind, alpha=1){
    ctx.save();
    // voluminous wet-ink body behind the locks
    const blobs = [
      [-0.36,-0.26,0.42,0.30,0.44],[-0.44,-0.04,0.50,0.34,0.48],[-0.42,0.16,0.44,0.30,0.40],
      [-0.22,-0.14,0.28,0.26,0.50],[-0.62,0.02,0.34,0.26,0.30]
    ];
    for (const b of blobs){
      const dx = wind*0.12*b[0];
      ctx.save(); ctx.translate(b[0]+dx, b[1]); ctx.scale(1, b[3]/b[2]);
      const g = radGrad(ctx, 0,0, 0.02, b[2], [[0,`rgba(13,11,9,${b[4]*alpha})`],[0.62,`rgba(13,11,9,${b[4]*0.62*alpha})`],[1,'rgba(13,11,9,0)']]);
      ctx.fillStyle=g; ctx.beginPath(); ctx.arc(0,0,b[2],0,TAU); ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }
  let MANE_BACK=null, MANE_FRONT=null, BEARD=null, EARTH=null;

  function initHeadData(){
    MANE_BACK = maneStrands(71, false);
    MANE_FRONT = maneStrands(97, true);
    const R=rng(133);
    BEARD = [];
    for(let i=0;i<7;i++){
      BEARD.push({ x: 0.78 + R()*0.20, y: 0.295 + R()*0.03, angle: 1.20 + R()*0.85, len: 0.25 + R()*0.36,
        w0: 0.030 + R()*0.022, w1: 0.003, curl: 0.5 + R()*0.5, freq: 4.5 + R()*2.5, phase: R()*6.28,
        speed: 1.5 + R()*0.8, gold: R()<0.45 });
    }
  }

  function drawTooth(ctx, x, y, len, w, dir, curve=0.15, alpha=1){
    ctx.save(); ctx.translate(x,y);
    const tipX = curve*len, tipY = dir*len;
    const g = linGrad(ctx, 0,0, tipX,tipY, [[0,'#a9905f'],[0.28,'#e3d4b2'],[0.7,'#d9c8a3'],[1,'#8b7248']]);
    ctx.beginPath();
    ctx.moveTo(-w*0.5, 0);
    ctx.quadraticCurveTo(-w*0.40, dir*len*0.45, tipX, tipY);
    ctx.quadraticCurveTo(w*0.40 + curve*len*0.2, dir*len*0.5, w*0.5, 0);
    ctx.closePath();
    ctx.fillStyle=g; ctx.globalAlpha*=alpha; ctx.fill();
    ctx.strokeStyle='rgba(30,22,14,0.62)'; ctx.lineWidth=w*0.07; ctx.stroke();
    ctx.strokeStyle='rgba(255,246,220,0.42)'; ctx.lineWidth=w*0.082; ctx.lineCap='round';
    ctx.beginPath(); ctx.moveTo(-w*0.16, dir*len*0.14); ctx.quadraticCurveTo(-w*0.08, dir*len*0.42, tipX*0.72, dir*len*0.8); ctx.stroke();
    ctx.fillStyle='rgba(176,134,66,0.55)'; ctx.beginPath(); ctx.ellipse(0,0,w*0.60,w*0.14,0,0,TAU); ctx.fill();
    ctx.restore();
  }

  function drawTeethUpper(ctx, mouth, t, openAmt){
    // small teeth (mostly hidden)
    for (let i=0;i<3;i++){
      const x = 0.705 + i*0.075;
      drawTooth(ctx, x, 0.121, 0.026 + (i%2)*0.006, 0.026, 1, -0.04, 0.72);
    }
    const fl = 0.085 + 0.145*openAmt;
    drawTooth(ctx, 0.998, 0.107, fl, 0.070, 1, 0.26, 0.98);
    drawTooth(ctx, 0.880, 0.110, 0.060 + 0.090*openAmt, 0.052, 1, 0.14, 0.96);
    drawTooth(ctx, 0.790, 0.112, 0.034 + 0.050*openAmt, 0.040, 1, 0.08, 0.90);
  }

  const HEAD = {
    hinge: [0.30, 0.16],
    eye: [0.355, -0.192],
    nose: [1.13, -0.02],
  };

  function drawHead(ctx, t, op={}){
    // local coordinates: x forward, y down; origin at neck junction (unit scale by caller)
    const {
      mouth=0, eyeGlow=0.7, eyeOpen=1, wind=0, flowTime=0, flowSpeed=1.0,
      maneAmp=1, whiskerAmp=1, alpha=1, goldLight=0.7, farWhiskers=true, browAnger=0.0,
      maneFront=true, showTeeth=true, headGlow=0
    } = op;
    if (!MANE_BACK) initHeadData();
    const tt = flowTime;
    const mo = clamp(mouth, 0, 1.2);

    ctx.save();
    ctx.globalAlpha *= alpha;

    // subtle warm aura behind head
    if (goldLight > 0.01 || headGlow > 0.01){
      ctx.save(); ctx.globalCompositeOperation='lighter';
      const gg = radGrad(ctx, 0.36,-0.16, 0.05, 0.98, [[0,`rgba(226,166,80,${0.065*goldLight + 0.09*headGlow})`],[0.55,`rgba(190,120,50,${0.025*goldLight})`],[1,'rgba(190,120,50,0)']]);
      ctx.fillStyle=gg; ctx.fillRect(-0.7,-0.95,2.0,2.0);
      ctx.restore();
    }

    // ---- back mane ----
    drawManeWash(ctx, tt, wind, 1);
    for (const st of MANE_BACK){
      const strand = makeStrand({
        x: st.x, y: st.y, angle: st.angle - wind*0.33, len: st.len*(1+0.16*Math.min(1,Math.abs(wind))),
        w0: st.w0, w1: st.w1, curl: st.curl*maneAmp, freq: st.freq, phase: st.phase, speed: st.speed*flowSpeed, t: tt,
        wind: wind*1.35
      });
      drawHair(ctx, strand, st.warm ? '#1f1812' : '#110e0c', 0.95, st.gold ? '#c2944c' : '#4a3a29', 0.30);
    }

    // ---- antlers (far then near) ----
    drawAntler(ctx, 0.070, -0.385, 0.82, tt*0.9, 0.92, goldLight, true);
    drawAntler(ctx, 0.205, -0.405, 0.94, tt*0.9, 1.0, goldLight, false);

    // ---- ear fin ----
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0.075,-0.265); ctx.quadraticCurveTo(-0.16,-0.44,-0.31,-0.35);
    ctx.quadraticCurveTo(-0.20,-0.23,-0.02,-0.20); ctx.closePath();
    ctx.fillStyle = '#15110e'; ctx.fill();
    ctx.strokeStyle = 'rgba(198,151,71,0.50)'; ctx.lineWidth=0.013; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0.02,-0.25); ctx.quadraticCurveTo(-0.12,-0.35,-0.24,-0.34);
    ctx.strokeStyle='rgba(213,171,98,0.35)'; ctx.lineWidth=0.014; ctx.stroke();
    ctx.restore();

    // ---- jaw transform ----
    const jawAng = mo * 0.44 + 0.012;
    const hinge = HEAD.hinge;
    const rotJ = (p)=>{
      const c=Math.cos(jawAng), s=Math.sin(jawAng), dx=p[0]-hinge[0], dy=p[1]-hinge[1];
      return [hinge[0]+dx*c-dy*s, hinge[1]+dx*s+dy*c];
    };
    const jTopA = rotJ([0.30,0.148]), jTopB = rotJ([0.62,0.128]), jTopC = rotJ([0.93,0.138]), jFront = rotJ([1.035,0.185]);

    // ---- mouth cavity ----
    if (mo > 0.012){
      ctx.save();
      const cav = ctx.createLinearGradient(0.30,0.12,0.72,0.56);
      cav.addColorStop(0,'#150706'); cav.addColorStop(0.45,'#3a0e0a'); cav.addColorStop(1,'#120605');
      ctx.fillStyle = cav;
      ctx.beginPath();
      ctx.moveTo(0.26,0.12);
      ctx.bezierCurveTo(0.50,0.118, 0.82,0.095, 1.07,0.085);
      ctx.lineTo(jFront[0], jFront[1]-0.012);
      ctx.quadraticCurveTo(jTopC[0], jTopC[1]-0.025, jTopB[0], jTopB[1]-0.012);
      ctx.quadraticCurveTo(jTopA[0], jTopA[1]+0.015, 0.24, 0.155);
      ctx.closePath(); ctx.fill();
      ctx.save(); ctx.clip();
      const th = radGrad(ctx, 0.62, 0.33 + 0.30*mo, 0.02, 0.40, [[0,'rgba(176,64,38,0.50)'],[0.5,'rgba(100,26,20,0.30)'],[1,'rgba(45,9,7,0)']]);
      ctx.fillStyle=th; ctx.fillRect(0.2,0.08,0.92,0.75);
      // sinew shadows
      ctx.strokeStyle='rgba(8,3,3,0.45)'; ctx.lineWidth=0.035;
      ctx.beginPath(); ctx.moveTo(0.42,0.17); ctx.quadraticCurveTo(0.62,0.24+0.25*mo, 0.88,0.19+0.25*mo); ctx.stroke();
      ctx.restore();
      ctx.restore();
    }

    // ---- lower jaw ----
    ctx.save();
    ctx.translate(hinge[0], hinge[1]); ctx.rotate(jawAng); ctx.translate(-hinge[0], -hinge[1]);
    ctx.beginPath();
    ctx.moveTo(hinge[0], hinge[1]-0.012);
    ctx.bezierCurveTo(0.44,0.142, 0.62,0.128, 0.80,0.133);
    ctx.bezierCurveTo(0.92,0.138, 1.015,0.150, 1.04,0.195);
    ctx.bezierCurveTo(1.048,0.238, 0.985,0.285, 0.885,0.302);
    ctx.bezierCurveTo(0.72,0.335, 0.50,0.342, 0.34,0.296);
    ctx.bezierCurveTo(0.245,0.265, 0.215,0.205, hinge[0], hinge[1]-0.012);
    ctx.closePath();
    ctx.fillStyle = linGrad(ctx, 0.3,0.12, 0.95,0.36, [[0,'#1a1512'],[0.4,'#261f19'],[0.78,'#191410'],[1,'#0b0908']]);
    ctx.fill();
    // jaw underside rim light
    ctx.strokeStyle = 'rgba(175,132,70,0.45)'; ctx.lineWidth=0.017; ctx.lineCap='round';
    ctx.beginPath(); ctx.moveTo(0.33,0.285); ctx.bezierCurveTo(0.52,0.335,0.73,0.327,0.90,0.255); ctx.stroke();
    // jaw scales
    const jsc = [[0.335,0.235,0.100,-0.10],[0.44,0.262,0.105,-0.12],[0.55,0.266,0.103,-0.14],[0.66,0.252,0.098,-0.12],
                 [0.77,0.222,0.092,-0.06],[0.47,0.185,0.088,-0.04],[0.60,0.180,0.086,-0.02],[0.87,0.195,0.078,0.04]];
    for (const sc of jsc) drawScale(ctx, sc[0], sc[1], sc[2], sc[3], { gold:0.78, lit:0.05, alpha:0.92, rimBase:0.22 });
    // inner mouth ridge
    ctx.strokeStyle='rgba(170,54,36,0.50)'; ctx.lineWidth=0.024; ctx.lineCap='round';
    ctx.beginPath(); ctx.moveTo(0.31,0.152); ctx.bezierCurveTo(0.46,0.137,0.69,0.125,0.91,0.142); ctx.stroke();
    ctx.strokeStyle='rgba(5,4,3,0.55)'; ctx.lineWidth=0.030;
    ctx.beginPath(); ctx.moveTo(0.32,0.172); ctx.bezierCurveTo(0.48,0.158,0.70,0.145,0.94,0.160); ctx.stroke();
    // lower teeth
    if (showTeeth){
      for (let i=0;i<2;i++) drawTooth(ctx, 0.59 + i*0.085, 0.136, 0.024 + 0.014*mo, 0.024, -1, 0.03, 0.72);
      drawTooth(ctx, 0.930, 0.140, 0.060 + 0.090*mo, 0.056, -1, -0.18, 0.98);
      drawTooth(ctx, 0.810, 0.132, 0.040 + 0.058*mo, 0.042, -1, -0.08, 0.93);
    }
    // tongue
    if (mo > 0.06){
      ctx.save();
      ctx.globalAlpha *= clamp(mo*2.0, 0, 1);
      const tb=[0.34,0.166], tc1=[0.52,0.225 - 0.02*mo], tc2=[0.80,0.225 - 0.07*mo + 0.012*Math.sin(tt*2.2)], tte=[0.955 + 0.055*mo, 0.155 - 0.035*Math.sin(tt*1.6)];
      const tpts=[]; for(let i=0;i<=26;i++) tpts.push(bez(tb, tc1, tc2, tte, i/26));
      const tw = tpts.map((p,i)=> 0.052*Math.pow(Math.sin(clamp(i/26*0.9+0.08,0,1)*Math.PI),0.55)+0.004);
      ribbon(ctx, tpts, tw);
      ctx.fillStyle = linGrad(ctx, 0.35,0.17,0.95,0.2, [[0,'#3d0e0a'],[0.5,'#6f1e15'],[1,'#962e1e']]); ctx.fill();
      ctx.strokeStyle='rgba(22,5,4,0.55)'; ctx.lineWidth=0.013; ctx.stroke();
      const hl=tpts.map((p,i)=>[p[0], p[1]-tw[i]*0.22]); strokeCurve(ctx, hl.slice(3,22), 'rgba(212,98,66,0.38)', 0.014);
      const bl=tpts.map((p,i)=>[p[0], p[1]+tw[i]*0.05]); strokeCurve(ctx, bl.slice(4,23), 'rgba(180,178,178,0.10)', 0.022);
      // center groove
      const cl=tpts.map((p,i)=>[p[0], p[1]+tw[i]*0.05]); strokeCurve(ctx, cl.slice(4,24), 'rgba(45,8,6,0.5)', 0.010);
      ctx.restore();
    }
    ctx.restore(); // end jaw

    // ---- upper head silhouette ----
    const upperPath = ()=>{
      ctx.beginPath();
      ctx.moveTo(-0.22,-0.16);
      ctx.bezierCurveTo(-0.18,-0.30, -0.06,-0.40, 0.08,-0.42);
      ctx.bezierCurveTo(0.16,-0.44, 0.24,-0.47, 0.32,-0.445);
      ctx.bezierCurveTo(0.40,-0.42, 0.46,-0.36, 0.52,-0.325);
      ctx.bezierCurveTo(0.62,-0.31, 0.75,-0.265, 0.87,-0.20);
      ctx.bezierCurveTo(0.97,-0.155, 1.06,-0.115, 1.14,-0.065);
      ctx.bezierCurveTo(1.20,-0.03, 1.21,0.035, 1.155,0.075);
      ctx.bezierCurveTo(1.11,0.11, 1.05,0.115, 0.99,0.105);
      ctx.bezierCurveTo(0.91,0.095, 0.83,0.12, 0.75,0.12);
      ctx.bezierCurveTo(0.61,0.12, 0.46,0.128, 0.34,0.152);
      ctx.bezierCurveTo(0.24,0.175, 0.12,0.22, 0.01,0.20);
      ctx.bezierCurveTo(-0.12,0.18, -0.24,0.06, -0.22,-0.16);
      ctx.closePath();
    };
    upperPath();
    ctx.fillStyle = linGrad(ctx, 0.15,-0.46, 0.62,0.23, [[0,'#2e261f'],[0.25,'#1c1713'],[0.58,'#0e0c0a'],[1,'#18130f']]);
    ctx.fill();
    ctx.save(); upperPath(); ctx.clip();

    // wet ink modeling
    let wg = radGrad(ctx, 0.36,-0.34, 0.02, 0.42, [[0,'rgba(82,64,44,0.52)'],[0.4,'rgba(38,30,23,0.26)'],[1,'rgba(0,0,0,0)']]);
    ctx.fillStyle=wg; ctx.fillRect(-0.24,-0.5,0.9,0.65);
    wg = radGrad(ctx, 0.74,0.02, 0.02, 0.36, [[0,'rgba(50,40,30,0.40)'],[1,'rgba(0,0,0,0)']]);
    ctx.fillStyle=wg; ctx.fillRect(0.3,-0.2,0.8,0.45);
    wg = radGrad(ctx, 0.98,-0.06, 0.01, 0.24, [[0,'rgba(86,66,43,0.42)'],[1,'rgba(0,0,0,0)']]);
    ctx.fillStyle=wg; ctx.fillRect(0.7,-0.3,0.5,0.5);
    // nose bridge highlight plane
    strokeCurve(ctx, bezRibbonPts([0.53,-0.30],[0.68,-0.28],[0.85,-0.195],[1.00,-0.12],18), 'rgba(128,100,64,0.38)', 0.034, 0.85);
    strokeCurve(ctx, bezRibbonPts([0.22,-0.405],[0.31,-0.45],[0.41,-0.40],[0.49,-0.335],14), 'rgba(108,85,56,0.46)', 0.028, 0.75);
    // dry-brush snout texture
    const R = rng(191);
    for (let i=0;i<44;i++){
      const x = 0.22 + R()*0.86, y = -0.38 + R()*0.48;
      const len = 0.02 + R()*0.075, ang = 0.38 + (R()-0.5)*0.7;
      ctx.strokeStyle = `rgba(${R()<0.48?'96,77,53':'4,3,3'},${0.10+R()*0.15})`;
      ctx.lineWidth = 0.005 + R()*0.014; ctx.lineCap='round';
      ctx.beginPath(); ctx.moveTo(x,y); ctx.quadraticCurveTo(x+Math.cos(ang)*len*0.5, y+Math.sin(ang)*len*0.5 - 0.008, x+Math.cos(ang)*len, y+Math.sin(ang)*len); ctx.stroke();
    }
    // head scales (cheek and forehead)
    const headScales = [
      [0.01,0.01,0.12,-0.85],[0.10,0.09,0.13,-0.76],[0.20,0.105,0.12,-0.66],[0.31,0.085,0.115,-0.55],[0.42,0.06,0.105,-0.45],
      [0.04,-0.20,0.115,-1.05],[0.16,-0.30,0.115,-1.22],[0.28,-0.322,0.105,-1.32],[0.39,-0.27,0.095,-1.18]
    ];
    for (const sc of headScales) drawScale(ctx, sc[0],sc[1],sc[2],sc[3], { gold:0.68, lit:0.05, alpha:0.90, rimBase:0.18 });
    ctx.restore(); // clip

    // crisp lip edge
    ctx.strokeStyle='rgba(196,150,80,0.38)'; ctx.lineWidth=0.015; ctx.lineCap='round';
    ctx.beginPath(); ctx.moveTo(1.00,0.110); ctx.bezierCurveTo(0.88,0.10, 0.66,0.113, 0.39,0.145); ctx.stroke();
    // dark lip crease
    ctx.strokeStyle='rgba(4,3,3,0.75)'; ctx.lineWidth=0.020;
    ctx.beginPath(); ctx.moveTo(0.98,0.118); ctx.bezierCurveTo(0.78,0.115, 0.52,0.128, 0.33,0.160); ctx.stroke();
    // gold cheek/jowl contour
    ctx.strokeStyle='rgba(180,138,74,0.42)'; ctx.lineWidth=0.018; ctx.lineCap='round';
    ctx.beginPath(); ctx.moveTo(0.30,0.158); ctx.bezierCurveTo(0.16,0.195, 0.04,0.207, -0.08,0.165); ctx.stroke();

    // nostril raised swirl
    ctx.save();
    ctx.strokeStyle='rgba(3,2,2,0.85)'; ctx.lineWidth=0.036; ctx.lineCap='round';
    ctx.beginPath(); ctx.moveTo(1.005,-0.045); ctx.bezierCurveTo(1.065,-0.085, 1.145,-0.055, 1.14,0.005); ctx.bezierCurveTo(1.135,0.045, 1.085,0.055, 1.06,0.032); ctx.stroke();
    ctx.strokeStyle='rgba(214,170,96,0.62)'; ctx.lineWidth=0.012;
    ctx.beginPath(); ctx.moveTo(1.03,-0.042); ctx.bezierCurveTo(1.075,-0.068, 1.128,-0.04, 1.122,0.0); ctx.stroke();
    ctx.fillStyle='rgba(4,3,3,0.92)'; ctx.beginPath(); ctx.ellipse(1.088,0.012,0.026,0.015,-0.4,0,TAU); ctx.fill();
    ctx.restore();

    // ---- gold filigree (restrained, like inlaid gold) ----
    const goldCurve = (p0,c1,c2,p3,w=0.011,a=0.72)=>{
      const pts = bezRibbonPts(p0,c1,c2,p3,24);
      ctx.save(); ctx.globalCompositeOperation='lighter';
      strokeCurve(ctx, pts, 'rgba(236,180,90,0.14)', w*3.0);
      ctx.restore();
      strokeCurve(ctx, pts, `rgba(234,190,114,${a})`, w);
      strokeCurve(ctx, pts.map((p,i)=>[p[0],p[1]-w*0.20]), `rgba(255,238,196,${a*0.55})`, w*0.38);
    };
    goldCurve([0.56,-0.298],[0.73,-0.262],[0.87,-0.190],[1.015,-0.118],0.010,0.74);
    goldCurve([0.68,-0.222],[0.80,-0.185],[0.93,-0.128],[1.05,-0.058],0.008,0.52);
    // long cheek inlay band with a single restrained curl
    goldCurve([0.255,-0.09],[0.34,-0.115],[0.43,-0.08],[0.47,-0.015],0.0095,0.62);
    goldCurve([0.47,-0.015],[0.505,0.045],[0.445,0.085],[0.375,0.058],0.010,0.66);
    goldCurve([0.375,0.058],[0.335,0.042],[0.345,0.000],[0.385,0.004],0.008,0.50);
    // jowl flourish
    goldCurve([0.10,0.105],[0.18,0.070],[0.24,0.112],[0.205,0.160],0.009,0.48);
    // brow crest gold edge
    ctx.save(); ctx.strokeStyle='rgba(206,162,91,0.70)'; ctx.lineWidth=0.020; ctx.lineCap='round';
    ctx.beginPath(); ctx.moveTo(0.20,-0.418); ctx.bezierCurveTo(0.30,-0.462, 0.40,-0.418, 0.50,-0.345); ctx.stroke();
    ctx.strokeStyle='rgba(255,233,184,0.50)'; ctx.lineWidth=0.007;
    ctx.beginPath(); ctx.moveTo(0.23,-0.425); ctx.bezierCurveTo(0.31,-0.455, 0.39,-0.418, 0.475,-0.355); ctx.stroke();
    ctx.restore();

    // ---- eye ----
    const eo = clamp(eyeOpen, 0.0, 1.2);
    ctx.save();
    ctx.translate(HEAD.eye[0], HEAD.eye[1]); ctx.rotate(-0.36); ctx.scale(0.74, 0.74);
    // socket shadow
    ctx.fillStyle='rgba(3,2,2,0.92)';
    ctx.beginPath(); ctx.ellipse(0,0.006,0.130,0.078,0,0,TAU); ctx.fill();
    // almond eye (height follows eyeOpen)
    const eyeH = 0.060 * Math.max(0.16, eo);
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(-0.112, 0.008);
    ctx.bezierCurveTo(-0.060,-eyeH*1.28, 0.060,-eyeH*1.15, 0.112,-0.016);
    ctx.bezierCurveTo(0.060,eyeH*1.10, -0.058,eyeH*1.20, -0.112,0.008);
    ctx.closePath();
    ctx.fillStyle = radGrad(ctx, 0.0,-0.016, 0.004, 0.12, [[0,'#ffe3a0'],[0.32,'#e9b24c'],[0.66,'#a76d2a'],[1,'#3f2811']]);
    ctx.fill(); ctx.clip();
    const ir = 0.047;
    ctx.fillStyle = radGrad(ctx, 0.004,-0.006, 0.003, ir*1.25, [[0,'#fff1c0'],[0.20,'#ffd36e'],[0.55,'#dd922c'],[0.85,'#7f4a18'],[1,'#321c0b']]);
    ctx.beginPath(); ctx.arc(0.0,0.0,ir,0,TAU); ctx.fill();
    for(let i=0;i<20;i++){
      const a=i/20*TAU + 0.1;
      ctx.strokeStyle=`rgba(102,58,17,${0.22+0.2*hash(i+3)})`; ctx.lineWidth=0.0045;
      ctx.beginPath(); ctx.moveTo(Math.cos(a)*ir*0.40, Math.sin(a)*ir*0.40); ctx.lineTo(Math.cos(a)*ir*0.92, Math.sin(a)*ir*0.92); ctx.stroke();
    }
    ctx.fillStyle='#060403';
    ctx.beginPath(); ctx.ellipse(0.0,0.0, 0.0125*(1+0.2*eyeGlow), ir*0.88, 0, 0, TAU); ctx.fill();
    ctx.fillStyle='rgba(255,252,238,0.95)'; ctx.beginPath(); ctx.ellipse(-0.016,-0.021, 0.0135,0.0085, -0.5,0,TAU); ctx.fill();
    ctx.fillStyle='rgba(255,240,204,0.50)'; ctx.beginPath(); ctx.arc(0.018,0.018, 0.006,0,TAU); ctx.fill();
    ctx.restore();
    // heavy upper eyelid, sharp outer corner
    ctx.strokeStyle='#070504'; ctx.lineWidth=0.034; ctx.lineCap='round'; ctx.lineJoin='round';
    ctx.beginPath(); ctx.moveTo(-0.120,0.016); ctx.bezierCurveTo(-0.068,-eyeH*1.42-0.012, 0.066,-eyeH*1.32-0.012, 0.126,-0.024); ctx.stroke();
    ctx.strokeStyle='rgba(196,148,76,0.74)'; ctx.lineWidth=0.011; ctx.lineCap='round';
    ctx.beginPath(); ctx.moveTo(-0.088,-eyeH*1.02-0.008); ctx.bezierCurveTo(-0.032,-eyeH*1.42-0.02, 0.055,-eyeH*1.28-0.02, 0.105,-0.040); ctx.stroke();
    // lower lid
    ctx.strokeStyle='rgba(6,4,3,0.92)'; ctx.lineWidth=0.022;
    ctx.beginPath(); ctx.moveTo(-0.090,0.036*eo+0.010); ctx.quadraticCurveTo(0.016,eyeH*1.3+0.018, 0.104,0.004); ctx.stroke();
    // glowing iris haze
    ctx.save(); ctx.globalCompositeOperation='lighter';
    const glowA = 0.10 + 0.38*clamp(eyeGlow,0,1.4);
    const gg = radGrad(ctx, 0,0, 0.012, 0.21, [[0,`rgba(255,212,120,${glowA*0.62})`],[0.35,`rgba(240,170,70,${glowA*0.26})`],[1,'rgba(240,170,70,0)']]);
    ctx.fillStyle=gg; ctx.beginPath(); ctx.ellipse(0,0,0.22,0.145,0,0,TAU); ctx.fill();
    ctx.restore();
    ctx.restore();

    // ---- fierce brow over the eye ----
    ctx.save();
    ctx.fillStyle = linGrad(ctx, 0.16,-0.30, 0.53,-0.42, [[0,'#090705'],[0.55,'#1e1812'],[1,'#080605']]);
    ctx.beginPath();
    ctx.moveTo(0.150,-0.262);
    ctx.bezierCurveTo(0.200,-0.380 - browAnger*0.02, 0.330,-0.478, 0.535,-0.394);
    ctx.bezierCurveTo(0.45,-0.420, 0.36,-0.392, 0.292,-0.305);
    ctx.bezierCurveTo(0.262,-0.258, 0.196,-0.228, 0.150,-0.262);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle='rgba(214,168,92,0.68)'; ctx.lineWidth=0.013; ctx.lineCap='round';
    ctx.beginPath(); ctx.moveTo(0.172,-0.278); ctx.bezierCurveTo(0.24,-0.378, 0.35,-0.450, 0.525,-0.401); ctx.stroke();
    // flame-like brow tufts sweeping back
    for (let i=0;i<4;i++){
      const st = makeStrand({ x:0.225+i*0.060, y:-0.392 - i*0.010, angle:Math.PI-0.20 - i*0.08, len:0.19+0.045*i,
        w0:0.050, w1:0.004, curl:0.30, freq:5.0, phase:i*1.3, speed:1.5, t:tt, wind:wind*1.2 });
      drawHair(ctx, st, i%2 ? '#140f0c' : '#1e1712', 0.95, i===1 ? '#c4974f' : '#4a3a29', 0.38);
    }
    ctx.restore();

    // ---- whisker-pad detailing ----
    ctx.save();
    ctx.fillStyle='rgba(218,172,94,0.82)';
    for (let i=0;i<4;i++){ ctx.beginPath(); ctx.arc(1.015 - i*0.036, 0.052 + (i%2)*0.026, 0.0095 - i*0.0012, 0, TAU); ctx.fill(); }
    ctx.strokeStyle='rgba(200,152,80,0.55)'; ctx.lineWidth=0.011; ctx.lineCap='round';
    ctx.beginPath(); ctx.moveTo(0.861,0.070); ctx.quadraticCurveTo(0.93,0.03, 1.005,0.064); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0.851,0.094); ctx.quadraticCurveTo(0.935,0.064, 1.0,0.100); ctx.stroke();
    ctx.restore();

    // upper teeth & fangs
    if (showTeeth) drawTeethUpper(ctx, mo, tt, clamp(mo*1.6,0,1));

    // ---- beard tufts under the chin ----
    for (const st of BEARD){
      const strand = makeStrand({ x: st.x, y: st.y + 0.28*mo, angle: st.angle + wind*0.35, len: st.len, w0: st.w0, w1: st.w1,
        curl: st.curl, freq: st.freq, phase: st.phase, speed: st.speed*flowSpeed, t: tt, wind: wind*1.2 });
      drawHair(ctx, strand, st.gold ? '#332618' : '#110e0c', 0.94, st.gold ? '#d3a355' : '#443423', 0.40);
    }

    // ---- front mane ----
    if (maneFront){
      for (const st of MANE_FRONT){
        const strand = makeStrand({
          x: st.x-0.03, y: st.y+0.03, angle: st.angle - wind*0.33, len: st.len*(1+0.14*Math.min(1,Math.abs(wind))),
          w0: st.w0*0.88, w1: st.w1, curl: st.curl*maneAmp, freq: st.freq, phase: st.phase+0.8, speed: st.speed*flowSpeed, t: tt,
          wind: wind*1.3
        });
        drawHair(ctx, strand, st.warm ? '#191410' : '#0d0b09', 0.95, st.gold ? '#c89c52' : '#3d3024', 0.34);
      }
    }

    // ---- whiskers ----
    if (whiskerAmp > 0.01){
      ctx.save();
      ctx.globalAlpha *= clamp(whiskerAmp,0,1);
      if (farWhiskers){
        drawWhisker(ctx, [0.985, 0.03], [[1.33,-0.14], [1.55,0.17], [1.25,0.37]], { t:tt, phase:1.1, width:0.019, alpha:0.72, wind:wind, glow:goldLight*0.45, far:true });
        drawWhisker(ctx, [0.93, 0.11], [[1.33,0.15], [1.50,0.50], [1.15,0.65]], { t:tt, phase:2.0, width:0.017, alpha:0.62, wind:wind, glow:goldLight*0.45, far:true });
      }
      drawWhisker(ctx, [1.01, 0.015], [[1.46,-0.17], [1.72,0.25], [1.35,0.48]], { t:tt, phase:0.0, width:0.032, alpha:1, wind:wind, glow:goldLight, far:false });
      drawWhisker(ctx, [0.955, 0.105], [[1.43,0.18], [1.62,0.66], [1.14,0.83]], { t:tt, phase:0.9, width:0.029, alpha:1, wind:wind, glow:goldLight, far:false });
      drawWhisker(ctx, [0.885, 0.072], [[1.15,0.095], [1.32,0.18], [1.46,0.09]], { t:tt, phase:2.4, width:0.013, alpha:0.8, wind:wind, glow:goldLight*0.6, far:false });
      ctx.restore();
    }

    // forehead glint
    if (headGlow > 0.01){
      ctx.save(); ctx.globalCompositeOperation='lighter';
      const fg = radGrad(ctx, 0.32,-0.36, 0.0, 0.16, [[0,`rgba(255,224,150,${0.5*headGlow})`],[1,'rgba(255,224,150,0)']]);
      ctx.fillStyle=fg; ctx.fillRect(0.10,-0.55,0.45,0.38);
      ctx.restore();
    }

    ctx.restore();
  }

  // ============================================================
  // body path & frames (placeholder until rest of file below)
  // ============================================================
  // ============================================================
  // FRONTAL (face-on) dragon head for acts V-VII
  // ============================================================
  function frontalManeStrands(seed, front=false){
    const R = rng(seed); const arr=[];
    const count = front ? 8 : 14;
    for (let i=0;i<count;i++){
      const t = i/(count-1);
      const ox = 0.40 + 0.14*Math.sin(t*Math.PI) + (R()-0.5)*0.05;
      const oy = lerp(-0.35, 0.33, t) + (R()-0.5)*0.05 + (front?0.04:0);
      const baseAng = lerp(-0.86, 0.95, t) + (R()-0.5)*0.22 + (front?0.10:0);
      const len = (front ? 0.42 : 0.52) + R()*(front?0.32:0.44) + 0.08*Math.sin(t*Math.PI);
      const w0 = 0.080 + R()*0.065, curl = 0.48 + R()*0.46, freq = 4.0 + R()*2.8, speed = 1.2 + R()*0.8;
      const gold = R()<0.36, warm = R()<0.55, ph = R()*6.28;
      for (const side of [-1, 1]){
        arr.push({ side, ox, oy: oy + (side===0 ? -0.03 : 0), baseAng: baseAng + (side===0 ? -0.15 : 0), len: len*(side===0?1.10:1), w0, w1: 0.005, curl, freq, phase: ph + Math.abs(side)*0.35 + (side===0?1.1:0), speed, gold, warm });
      }
    }
    return arr;
  }
  let FMANE_BACK=null, FMANE_FRONT=null, FBEARD=null;
  function initFrontData(){
    FMANE_BACK = [frontalManeStrands(211,false), frontalManeStrands(223,false)];
    FMANE_FRONT = [frontalManeStrands(251,true), frontalManeStrands(263,true)];
    const R=rng(271); FBEARD=[];
    for (const s of [1,-1]){
      for (let i=0;i<5;i++){
        FBEARD.push({ side:s, x: 0.05 + i*0.045, y: 0.50, ang: Math.PI/2 + (i-2)*0.17 + (R()-0.5)*0.1,
          len: 0.28 + R()*0.32, w0: 0.045 + R()*0.03, curl: 0.5 + R()*0.4, freq: 4.5 + R()*2.0, phase: R()*6.28, speed: 1.5 + R()*0.7, gold: R()<0.42 });
      }
    }
  }

  function drawFrontAntler(ctx, s, t, glow, alpha){
    ctx.save();
    ctx.scale(s, 1);
    ctx.globalAlpha *= alpha;
    const segs = [
      [0.24,-0.42, 0.30,-0.72, 0.48,-0.98, 0.65,-1.24, 0.130, 0.020],
      [0.30,-0.66, 0.20,-0.80, 0.15,-0.94, 0.19,-1.08, 0.072, 0.010],
      [0.45,-0.88, 0.57,-0.98, 0.66,-1.10, 0.64,-1.23, 0.062, 0.009],
      [0.28,-0.52, 0.43,-0.58, 0.54,-0.68, 0.57,-0.83, 0.052, 0.008],
      [0.28,-0.47, 0.17,-0.50, 0.08,-0.60, 0.055,-0.73, 0.048, 0.007]
    ];
    const order=[4,3,1,2,0];
    for (const idx of order){
      const g0=segs[idx]; const p0=[g0[0],g0[1]], c1=[g0[2],g0[3]], c2=[g0[4],g0[5]], p3=[g0[6],g0[7]];
      const n=24, pts=[], ws=[];
      for(let i=0;i<=n;i++){ const u=i/n; pts.push(bez(p0,c1,c2,p3,u)); ws.push(Math.max(0.003, lerp(g0[8],g0[9],Math.pow(u,0.82)) * (1+0.06*Math.sin(u*17+t*1.3+idx)))); }
      ribbon(ctx, pts, ws);
      ctx.fillStyle = linGrad(ctx, p0[0],p0[1],p3[0],p3[1], [[0,'#201810'],[0.3,'#4a371f'],[0.56,'#7a5c2c'],[0.8,'#523e21'],[1,'#120e0a']]);
      ctx.fill();
      const ga = 0.66 * (0.68 + 0.32*glow);
      for (const sd of [-1,1]){
        const edge = pts.map((p,i)=>{
          const a=pts[Math.max(0,i-1)], b=pts[Math.min(n,i+1)]; let tx=b[0]-a[0], ty=b[1]-a[1]; const l=Math.hypot(tx,ty)||1; tx/=l; ty/=l;
          return [p[0]+sd*(-ty)*ws[i]*0.5, p[1]+sd*tx*ws[i]*0.5];
        });
        strokeCurve(ctx, edge, `rgba(242,204,128,${ga*(sd<0?0.72:0.36)})`, Math.max(0.005, 0.011));
      }
      const mid = pts.slice(2, Math.max(4, Math.floor(n*0.8))).map((p,i)=>{ const k=i+2; return [p[0]-ws[k]*0.16, p[1]-ws[k]*0.08]; });
      ctx.strokeStyle=`rgba(248,216,150,${ga*0.42})`; ctx.lineWidth=0.009; ctx.lineCap='round';
      ctx.beginPath(); ctx.moveTo(mid[0][0],mid[0][1]); for(const p of mid) ctx.lineTo(p[0],p[1]); ctx.stroke();
      ctx.fillStyle='rgba(12,9,7,0.95)'; ctx.beginPath(); ctx.arc(pts[n][0], pts[n][1], Math.max(0.006, ws[n-1]*0.55), 0, TAU); ctx.fill();
    }
    ctx.save(); ctx.globalCompositeOperation='lighter';
    const gr=radGrad(ctx, 0.24,-0.47, 0, 0.36, [[0,`rgba(255,196,105,${0.15*glow})`],[1,'rgba(255,196,105,0)']]);
    ctx.fillStyle=gr; ctx.fillRect(-.2,-.9,.9,.9);
    ctx.restore();
    ctx.restore();
  }

  function frontalUpperPath(ctx){
    ctx.beginPath();
    ctx.moveTo(0,-0.52);
    ctx.bezierCurveTo(0.16,-0.52, 0.32,-0.46, 0.42,-0.34);
    ctx.bezierCurveTo(0.58,-0.30, 0.72,-0.14, 0.725,0.04);
    ctx.bezierCurveTo(0.74,0.20, 0.64,0.36, 0.50,0.405);
    ctx.bezierCurveTo(0.40,0.435, 0.30,0.38, 0.24,0.32);
    ctx.bezierCurveTo(0.16,0.282, 0.08,0.27, 0,0.265);
    ctx.bezierCurveTo(-0.08,0.27, -0.16,0.282, -0.24,0.32);
    ctx.bezierCurveTo(-0.30,0.38, -0.40,0.435, -0.50,0.405);
    ctx.bezierCurveTo(-0.64,0.36, -0.74,0.20, -0.725,0.04);
    ctx.bezierCurveTo(-0.72,-0.14, -0.58,-0.30, -0.42,-0.34);
    ctx.bezierCurveTo(-0.32,-0.46, -0.16,-0.52, 0,-0.52);
    ctx.closePath();
  }
  function frontalJawPath(ctx){
    ctx.beginPath();
    ctx.moveTo(-0.315,0.280);
    ctx.bezierCurveTo(-0.300,0.405, -0.17,0.512, 0,0.518);
    ctx.bezierCurveTo(0.17,0.512, 0.300,0.405, 0.315,0.280);
    ctx.bezierCurveTo(0.19,0.305, 0.09,0.312, 0,0.312);
    ctx.bezierCurveTo(-0.09,0.312, -0.19,0.305, -0.315,0.280);
    ctx.closePath();
  }
  function frontalCavityPath(ctx, jawDrop){
    ctx.beginPath();
    ctx.moveTo(-0.258,0.268);
    ctx.bezierCurveTo(-0.13,0.252, 0.13,0.252, 0.258,0.268);
    ctx.bezierCurveTo(0.286,0.335, 0.245,0.40+jawDrop, 0.130,0.42+jawDrop);
    ctx.bezierCurveTo(0.055,0.43+jawDrop, -0.055,0.43+jawDrop, -0.130,0.42+jawDrop);
    ctx.bezierCurveTo(-0.245,0.40+jawDrop, -0.286,0.335, -0.258,0.268);
    ctx.closePath();
  }

  function drawFrontalHead(ctx, t, op={}){
    const {
      mouth=0.25, eyeGlow=0.75, eyeOpen=1, wind=0, flowTime=0, flowSpeed=1.0, alpha=1,
      goldLight=0.75, maneAmp=1, whiskerAmp=1, headGlow=0, beard=1, maneFront=true, glowMul=1
    } = op;
    if (!FMANE_BACK) initFrontData();
    const tt=flowTime, mo=clamp(mouth,0,1.15), jawDrop = Math.min(0.42, mo*0.42);
    ctx.save();
    ctx.globalAlpha *= alpha;

    if (goldLight>0.01 || headGlow>0.01){
      ctx.save(); ctx.globalCompositeOperation='lighter';
      const gg = radGrad(ctx, 0, -0.08, 0.05, 1.05, [[0,`rgba(226,166,80,${(0.07*goldLight+0.10*headGlow)*glowMul})`],[1,'rgba(190,120,50,0)']]);
      ctx.fillStyle=gg; ctx.fillRect(-1.2,-1.1,2.4,2.1);
      ctx.restore();
    }

    // back mane
    for (const sideList of [FMANE_BACK[0], FMANE_BACK[1]]){
      for (const st of sideList){
        const s=st.side;
        const ang = s>0 ? st.baseAng + wind*0.10 : (s<0 ? Math.PI - st.baseAng - wind*0.10 : -Math.PI/2 + st.baseAng + wind*0.08);
        const strand = makeStrand({ x: s*st.ox, y: st.oy, angle: ang, len: st.len*(1+0.16*Math.min(1,Math.abs(wind))), w0: st.w0, w1: st.w1,
          curl: st.curl*maneAmp, freq: st.freq, phase: st.phase + s*0.4, speed: st.speed*flowSpeed, t: tt, wind: wind*0.5 });
        drawHair(ctx, strand, st.warm ? '#1f1812' : '#100d0b', 0.95, st.gold ? '#c2944c' : '#4a3a29', 0.28);
      }
    }
    for (const s of [1,-1]){
      for (const b of [[0.48,-0.10,0.22,0.20,0.26],[0.52,0.14,0.22,0.22,0.24]]){
        ctx.save(); ctx.translate(s*b[0], b[1]); ctx.scale(1, b[3]/b[2]);
        const g=radGrad(ctx,0,0,0.02,b[2],[[0,`rgba(11,9,8,${b[4]})`],[0.55,`rgba(11,9,8,${b[4]*0.55})`],[1,'rgba(11,9,8,0)']]);
        ctx.fillStyle=g; ctx.beginPath(); ctx.arc(0,0,b[2],0,TAU); ctx.fill(); ctx.restore();
      }
    }
    for (let i=0;i<7;i++){
      const s = i<4 ? -1 : 1, k = i%4;
      const ang = -Math.PI/2 + s*(0.22 + k*0.23);
      const strand = makeStrand({ x: s*0.06, y: -0.46, angle: ang + wind*0.12*s, len: 0.42 + 0.16*k + 0.12*hash(i+3.1), w0: 0.065, w1: 0.004,
        curl: 0.45, freq: 4.5, phase: i*1.2, speed: 1.4*flowSpeed, t: tt, wind: wind*0.4 });
      drawHair(ctx, strand, '#120f0c', 0.94, i%3===0 ? '#c2944c' : '#463625', 0.26);
    }

    // antlers
    drawFrontAntler(ctx, 1, tt, goldLight*glowMul, 1.0);
    drawFrontAntler(ctx, -1, tt, goldLight*glowMul, 1.0);

    // upper face silhouette
    frontalUpperPath(ctx);
    ctx.fillStyle = linGrad(ctx, 0,-0.52, 0,0.42, [[0,'#2d251e'],[0.30,'#1a1612'],[0.66,'#0d0b09'],[1,'#15110e']]);
    ctx.fill();
    ctx.save(); frontalUpperPath(ctx); ctx.clip();
    let wg=radGrad(ctx, 0,-0.34, 0.02, 0.42, [[0,'rgba(88,68,46,0.60)'],[0.45,'rgba(42,33,25,0.28)'],[1,'rgba(0,0,0,0)']]);
    ctx.fillStyle=wg; ctx.fillRect(-0.5,-0.7,1.0,0.7);
    wg=radGrad(ctx, 0,-0.05, 0.03, 0.32, [[0,'rgba(84,65,43,0.50)'],[1,'rgba(0,0,0,0)']]);
    ctx.fillStyle=wg; ctx.fillRect(-0.4,-0.35,0.8,0.62);
    for (const s of [1,-1]){
      wg=radGrad(ctx, s*0.45,-0.06, 0.02, 0.32, [[0,'rgba(66,51,35,0.40)'],[1,'rgba(0,0,0,0)']]);
      ctx.fillStyle=wg; ctx.fillRect(s*0.45-0.35,-0.4,0.7,0.66);
      const pts=bezRibbonPts([s*0.26,-0.38],[s*0.44,-0.34],[s*0.60,-0.18],[s*0.64,0.03],16);
      strokeCurve(ctx, pts, 'rgba(112,88,58,0.38)', 0.04);
    }
    strokeCurve(ctx, bezRibbonPts([0,-0.42],[0,-0.30],[0,-0.15],[0,-0.02],14), 'rgba(118,93,61,0.36)', 0.075);
    const R=rng(331);
    for(let i=0;i<70;i++){
      const s=R()<0.5?1:-1, x=s*(0.08+R()*0.55), y=-0.40+R()*0.72, len=0.03+R()*0.08, ang=1.55+ (R()-0.5)*0.7;
      ctx.strokeStyle=`rgba(${R()<0.5?'92,73,50':'4,3,3'},${0.10+R()*0.14})`; ctx.lineWidth=0.006+R()*0.016; ctx.lineCap='round';
      ctx.beginPath(); ctx.moveTo(x,y); ctx.quadraticCurveTo(x+Math.cos(ang)*len*0.5, y+Math.sin(ang)*len*0.5, x+Math.cos(ang)*len, y+Math.sin(ang)*len); ctx.stroke();
    }
    const fsc = [
      [0.47,-0.01,0.125,0.55],[0.55,0.12,0.12,0.75],[0.44,0.23,0.115,0.95],[0.33,0.13,0.10,0.55],
      [0.35,-0.24,0.10,0.25],[0.49,-0.18,0.105,0.45],[0.25,0.255,0.085,1.25],[0.59,0.02,0.10,0.65]
    ];
    for (const s of [1,-1]) for (const sc of fsc){
      const rot = s>0 ? -sc[3] : Math.PI + sc[3];
      drawScale(ctx, s*sc[0], sc[1], sc[2], rot, { gold:0.72, lit:0.05, alpha:0.9, rimBase:0.16 });
    }
    drawScale(ctx, 0, -0.305, 0.115, -Math.PI/2, {gold:0.68, lit:0.05, alpha:0.9, rimBase:0.16});
    ctx.restore();

    // crisp outer edge accent
    ctx.save();
    ctx.strokeStyle='rgba(198,154,84,0.30)'; ctx.lineWidth=0.015; ctx.lineCap='round';
    ctx.beginPath(); ctx.moveTo(-0.42,-0.335); ctx.bezierCurveTo(-0.58,-0.295,-0.72,-0.14,-0.72,0.04); ctx.bezierCurveTo(-0.735,0.20,-0.64,0.355,-0.50,0.40); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0.42,-0.335); ctx.bezierCurveTo(0.58,-0.295,0.72,-0.14,0.72,0.04); ctx.bezierCurveTo(0.735,0.20,0.64,0.355,0.50,0.40); ctx.stroke();
    ctx.restore();

    // mouth cavity
    ctx.save();
    frontalCavityPath(ctx, jawDrop);
    ctx.fillStyle = linGrad(ctx, 0,0.26, 0,0.55+jawDrop, [[0,'#0f0605'],[0.4,'#2c0b09'],[0.75,'#4a120d'],[1,'#200807']]);
    ctx.fill();
    ctx.save();
    frontalCavityPath(ctx, jawDrop); ctx.clip();
    const tg=radGrad(ctx, 0, 0.37+jawDrop*0.7, 0.02, 0.28, [[0,`rgba(200,78,46,${0.35+0.28*mo})`],[0.5,'rgba(104,26,18,0.25)'],[1,'rgba(45,9,7,0)']]);
    ctx.fillStyle=tg; ctx.fillRect(-0.3,0.22,0.6,0.64+jawDrop);
    if (mo > 0.05){
      const trx=0.105+0.02*mo, try_=0.040+0.050*mo;
      const ty=0.335+jawDrop*0.66 + 0.010*Math.sin(tt*2.3);
      ctx.fillStyle=linGrad(ctx, 0,ty-try_, 0,ty+try_, [[0,'#6e1e15'],[0.45,'#9b3021'],[1,'#5a170f']]);
      ctx.beginPath(); ctx.ellipse(0,ty,trx,try_,0,0,TAU); ctx.fill();
      ctx.strokeStyle='rgba(36,7,5,0.6)'; ctx.lineWidth=0.018; ctx.beginPath(); ctx.moveTo(0,ty-try_*0.8); ctx.quadraticCurveTo(0.012,ty,0,ty+try_*0.75); ctx.stroke();
      ctx.strokeStyle='rgba(232,122,88,0.42)'; ctx.lineWidth=0.018; ctx.lineCap='round';
      ctx.beginPath(); ctx.moveTo(-trx*0.55,ty-try_*0.45); ctx.quadraticCurveTo(0,ty-try_*0.82,trx*0.55,ty-try_*0.42); ctx.stroke();
    }
    ctx.restore();
    ctx.restore();

    // lower jaw
    ctx.save();
    ctx.translate(0, jawDrop);
    frontalJawPath(ctx);
    ctx.fillStyle = linGrad(ctx, 0,0.28, 0,0.52, [[0,'#241c16'],[0.5,'#16120f'],[1,'#0b0908']]);
    ctx.fill();
    ctx.strokeStyle='rgba(190,146,78,0.50)'; ctx.lineWidth=0.018; ctx.lineCap='round';
    ctx.beginPath(); ctx.moveTo(-0.270,0.315); ctx.bezierCurveTo(-0.22,0.392,-0.110,0.460,0,0.466); ctx.bezierCurveTo(0.110,0.460,0.22,0.392,0.270,0.315); ctx.stroke();
    ctx.strokeStyle='rgba(162,52,34,0.55)'; ctx.lineWidth=0.022;
    ctx.beginPath(); ctx.moveTo(-0.22,0.318); ctx.quadraticCurveTo(0,0.342,0.22,0.318); ctx.stroke();
    for (const s of [1,-1]) for (const sc of [[0.24,0.38,0.085,0.75],[0.17,0.44,0.08,0.95],[0.09,0.475,0.075,1.1]]){
      drawScale(ctx, s*sc[0], sc[1], sc[2], s>0?sc[3]:Math.PI-sc[3], {gold:0.68, lit:0.04, alpha:0.9, rimBase:0.14});
    }
    for (const s of [1,-1]){
      drawTooth(ctx, s*0.125, 0.312, 0.100 + 0.110*mo, 0.080, -1, s*0.07, 0.98);
      drawTooth(ctx, s*0.225, 0.310, 0.050 + 0.060*mo, 0.050, -1, s*0.05, 0.92);
      drawTooth(ctx, s*0.045, 0.313, 0.036 + 0.030*mo, 0.036, -1, 0, 0.85);
    }
    ctx.restore();

    // upper teeth
    for (const s of [1,-1]){
      drawTooth(ctx, s*0.145, 0.270, 0.165 + 0.115*mo, 0.090, 1, s*0.11, 0.99);
      drawTooth(ctx, s*0.245, 0.276, 0.075 + 0.065*mo, 0.056, 1, s*0.06, 0.93);
      drawTooth(ctx, s*0.055, 0.268, 0.045 + 0.025*mo, 0.042, 1, 0, 0.88);
    }
    ctx.strokeStyle='rgba(6,5,4,0.85)'; ctx.lineWidth=0.030; ctx.lineCap='round';
    ctx.beginPath(); ctx.moveTo(-0.245,0.268); ctx.bezierCurveTo(-0.14,0.250, 0.14,0.250, 0.245,0.268); ctx.stroke();
    ctx.strokeStyle='rgba(200,156,86,0.45)'; ctx.lineWidth=0.014;
    ctx.beginPath(); ctx.moveTo(-0.21,0.255); ctx.bezierCurveTo(-0.11,0.240, 0.11,0.240, 0.21,0.255); ctx.stroke();

    // nose / muzzle
    for (const s of [1,-1]){
      ctx.save(); ctx.translate(s*0.155, 0.105); ctx.scale(s,1);
      ctx.beginPath(); ctx.moveTo(0,-0.08); ctx.bezierCurveTo(0.10,-0.08,0.15,-0.02,0.14,0.055); ctx.bezierCurveTo(0.13,0.125,0.04,0.145,0,0.135); ctx.bezierCurveTo(-0.02,0.07,-0.02,-0.02,0,-0.08); ctx.closePath();
      ctx.fillStyle=linGrad(ctx,0,-0.08,0,0.14,[[0,'rgba(34,28,22,0.90)'],[0.5,'rgba(22,18,14,0.95)'],[1,'rgba(10,8,7,0.96)']]); ctx.fill();
      ctx.strokeStyle='rgba(198,155,88,0.36)'; ctx.lineWidth=0.014; ctx.stroke();
      ctx.strokeStyle='rgba(3,2,2,0.92)'; ctx.lineWidth=0.042; ctx.lineCap='round';
      ctx.beginPath(); ctx.moveTo(0.020,0.035); ctx.bezierCurveTo(0.075,0.000,0.135,0.020,0.128,0.070); ctx.bezierCurveTo(0.122,0.108,0.075,0.115,0.055,0.092); ctx.stroke();
      ctx.strokeStyle='rgba(230,188,116,0.62)'; ctx.lineWidth=0.014;
      ctx.beginPath(); ctx.moveTo(0.040,0.036); ctx.bezierCurveTo(0.080,0.012,0.120,0.030,0.116,0.066); ctx.stroke();
      ctx.fillStyle='rgba(3,2,2,0.95)'; ctx.beginPath(); ctx.ellipse(0.088,0.062,0.026,0.018,-0.3,0,TAU); ctx.fill();
      ctx.fillStyle='rgba(218,172,94,0.75)';
      for(let i=0;i<3;i++){ ctx.beginPath(); ctx.arc(0.10+i*0.025, 0.11+ (i%2)*0.018, 0.0085, 0, TAU); ctx.fill(); }
      ctx.restore();
    }
    ctx.beginPath(); ctx.moveTo(-0.075,-0.05); ctx.quadraticCurveTo(0,-0.14,0.075,-0.05); ctx.quadraticCurveTo(0.09,0.03,0.0,0.06); ctx.quadraticCurveTo(-0.09,0.03,-0.075,-0.05); ctx.closePath();
    ctx.fillStyle=linGrad(ctx,0,-0.12,0,0.08,[[0,'rgba(70,54,37,0.85)'],[0.5,'rgba(26,21,16,0.95)'],[1,'rgba(11,9,8,0.95)']]); ctx.fill();
    ctx.strokeStyle='rgba(208,165,94,0.48)'; ctx.lineWidth=0.014; ctx.stroke();
    ctx.strokeStyle='rgba(4,3,3,0.65)'; ctx.lineWidth=0.022; ctx.lineCap='round';
    ctx.beginPath(); ctx.moveTo(-0.10,-0.02); ctx.quadraticCurveTo(0,-0.075,0.10,-0.02); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-0.07,-0.08); ctx.quadraticCurveTo(0,-0.115,0.07,-0.08); ctx.stroke();

    // eyes
    for (const s of [1,-1]){
      ctx.save();
      ctx.translate(s*0.305, -0.175);
      ctx.scale(s, 1);
      ctx.rotate(-0.33);
      ctx.scale(0.74, 0.74);
      const eo=clamp(eyeOpen,0,1.2);
      const eyeH=0.068*Math.max(0.16,eo);
      ctx.fillStyle='rgba(3,2,2,0.95)';
      ctx.beginPath(); ctx.ellipse(0,0.006,0.150,0.092,0,0,TAU); ctx.fill();
      ctx.save();
      ctx.beginPath(); ctx.moveTo(-0.130,0.014);
      ctx.bezierCurveTo(-0.070,-eyeH*1.35,0.070,-eyeH*1.15,0.135,-0.020);
      ctx.bezierCurveTo(0.070,eyeH*1.10,-0.068,eyeH*1.20,-0.130,0.014); ctx.closePath();
      ctx.fillStyle=radGrad(ctx,0,-0.02,0.004,0.14,[[0,'#ffe4a2'],[0.32,'#eab34e'],[0.66,'#a86e2b'],[1,'#3f2811']]);
      ctx.fill(); ctx.clip();
      const ir=0.056;
      ctx.fillStyle=radGrad(ctx,0.004,-0.006,0.003,ir*1.25,[[0,'#fff2c2'],[0.2,'#ffd36e'],[0.55,'#dd922c'],[0.85,'#7f4a18'],[1,'#321c0b']]);
      ctx.beginPath(); ctx.arc(0,0,ir,0,TAU); ctx.fill();
      for(let i=0;i<22;i++){
        const a=i/22*TAU+0.1;
        ctx.strokeStyle=`rgba(102,58,17,${0.22+0.2*hash(i+9)})`; ctx.lineWidth=0.005;
        ctx.beginPath(); ctx.moveTo(Math.cos(a)*ir*0.40, Math.sin(a)*ir*0.40); ctx.lineTo(Math.cos(a)*ir*0.92, Math.sin(a)*ir*0.92); ctx.stroke();
      }
      ctx.fillStyle='#060403';
      ctx.beginPath(); ctx.ellipse(0,0,0.015*(1+0.2*eyeGlow), ir*0.88, 0, 0, TAU); ctx.fill();
      ctx.fillStyle='rgba(255,252,238,0.95)'; ctx.beginPath(); ctx.ellipse(-0.020,-0.026,0.017,0.010,-0.5,0,TAU); ctx.fill();
      ctx.fillStyle='rgba(255,240,204,0.5)'; ctx.beginPath(); ctx.arc(0.022,0.022,0.007,0,TAU); ctx.fill();
      ctx.restore();
      ctx.strokeStyle='#070504'; ctx.lineWidth=0.040; ctx.lineCap='round'; ctx.lineJoin='round';
      ctx.beginPath(); ctx.moveTo(-0.142,0.022); ctx.bezierCurveTo(-0.075,-eyeH*1.46-0.012,0.078,-eyeH*1.28-0.012,0.148,-0.030); ctx.stroke();
      ctx.strokeStyle='rgba(198,150,78,0.72)'; ctx.lineWidth=0.014;
      ctx.beginPath(); ctx.moveTo(-0.105,-eyeH*1.05-0.012); ctx.bezierCurveTo(-0.040,-eyeH*1.46-0.025,0.070,-eyeH*1.30-0.022,0.125,-0.052); ctx.stroke();
      ctx.strokeStyle='rgba(6,4,3,0.92)'; ctx.lineWidth=0.026;
      ctx.beginPath(); ctx.moveTo(-0.105,0.040*eo+0.012); ctx.quadraticCurveTo(0.010,eyeH*1.30+0.02,0.118,0.002); ctx.stroke();
      ctx.save(); ctx.globalCompositeOperation='lighter';
      const glowA=(0.10+0.42*clamp(eyeGlow,0,1.4))*glowMul;
      const gg=radGrad(ctx,0,0,0.014,0.25,[[0,`rgba(255,212,120,${glowA*0.62})`],[0.35,`rgba(240,170,70,${glowA*0.26})`],[1,'rgba(240,170,70,0)']]);
      ctx.fillStyle=gg; ctx.beginPath(); ctx.ellipse(0,0,0.26,0.17,0,0,TAU); ctx.fill();
      ctx.restore();
      ctx.fillStyle=linGrad(ctx,0,-0.38,0.42,-0.20,[[0,'#090705'],[0.55,'#211a14'],[1,'#090705']]);
      ctx.beginPath(); ctx.moveTo(-0.15,-0.15); ctx.bezierCurveTo(-0.08,-0.34,0.14,-0.42,0.40,-0.31);
      ctx.bezierCurveTo(0.29,-0.345,0.16,-0.30,0.07,-0.19); ctx.bezierCurveTo(0.02,-0.135,-0.08,-0.10,-0.15,-0.15); ctx.closePath(); ctx.fill();
      ctx.strokeStyle='rgba(214,168,92,0.66)'; ctx.lineWidth=0.016; ctx.lineCap='round';
      ctx.beginPath(); ctx.moveTo(-0.10,-0.19); ctx.bezierCurveTo(-0.02,-0.33,0.15,-0.395,0.38,-0.315); ctx.stroke();
      for(let i=0;i<3;i++){
        const st=makeStrand({x:0.10+i*0.06, y:-0.32-i*0.005, angle:-1.15 - i*0.12 + wind*0.1, len:0.20+0.04*i, w0:0.052, w1:0.004,
          curl:0.32, freq:5.0, phase:i*1.3, speed:1.5*flowSpeed, t:tt, wind:wind*0.4});
        drawHair(ctx, st, i%2?'#130f0c':'#1d1611', 0.95, i===1?'#c4974f':'#4a3a29', 0.36);
      }
      ctx.restore();
    }

    // forehead gold sigil
    const goldLine=(p0,c1,c2,p3,w=0.014,a=0.78)=>{
      const pts=bezRibbonPts(p0,c1,c2,p3,22);
      ctx.save(); ctx.globalCompositeOperation='lighter'; strokeCurve(ctx, pts, 'rgba(236,180,90,0.15)', w*3.0); ctx.restore();
      strokeCurve(ctx, pts, `rgba(238,196,122,${a})`, w);
      strokeCurve(ctx, pts.map(p=>[p[0],p[1]-w*0.22]), `rgba(255,238,196,${a*0.58})`, w*0.38);
    };
    ctx.save(); ctx.globalCompositeOperation='lighter';
    const fg=radGrad(ctx,0,-0.315,0.0,0.17,[[0,`rgba(255,205,112,${(0.20+0.45*headGlow+0.1*goldLight)*glowMul})`],[0.5,`rgba(220,150,66,${0.10*glowMul})`],[1,'rgba(220,150,66,0)']]);
    ctx.fillStyle=fg; ctx.beginPath(); ctx.ellipse(0,-0.315,0.17,0.18,0,0,TAU); ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.fillStyle=linGrad(ctx,0,-0.42,0,-0.22,[[0,'#f0cd83'],[0.5,'#c99848'],[1,'#8a652f']]);
    ctx.beginPath(); ctx.moveTo(0,-0.425); ctx.bezierCurveTo(0.055,-0.38,0.065,-0.325,0.045,-0.27); ctx.bezierCurveTo(0.025,-0.235,0.012,-0.22,0,-0.205);
    ctx.bezierCurveTo(-0.012,-0.22,-0.025,-0.235,-0.045,-0.27); ctx.bezierCurveTo(-0.065,-0.325,-0.055,-0.38,0,-0.425); ctx.closePath(); ctx.fill();
    ctx.strokeStyle='rgba(255,238,190,0.55)'; ctx.lineWidth=0.009; ctx.stroke();
    ctx.fillStyle='rgba(20,16,12,0.9)'; ctx.beginPath(); ctx.ellipse(0,-0.315,0.016,0.042,0,0,TAU); ctx.fill();
    ctx.fillStyle='rgba(255,230,170,0.9)'; ctx.beginPath(); ctx.ellipse(0,-0.33,0.006,0.014,0,0,TAU); ctx.fill();
    ctx.restore();
    for (const s of [1,-1]){
      goldLine([0,-0.405],[s*0.10,-0.42],[s*0.18,-0.39],[s*0.23,-0.33],0.011,0.70);
      goldLine([s*0.08,-0.365],[s*0.16,-0.37],[s*0.22,-0.33],[s*0.26,-0.27],0.009,0.56);
      goldLine([s*0.36,-0.04],[s*0.46,-0.07],[s*0.55,0.02],[s*0.56,0.11],0.010,0.56);
      goldLine([s*0.56,0.11],[s*0.57,0.20],[s*0.49,0.25],[s*0.42,0.19],0.009,0.54);
      goldLine([s*0.09,-0.12],[s*0.14,-0.10],[s*0.18,-0.05],[s*0.18,0.00],0.008,0.50);
    }

    // forehead glint
    if (headGlow > 0.01){
      ctx.save(); ctx.globalCompositeOperation='lighter';
      const fg2=radGrad(ctx, 0,-0.34, 0.0, 0.25, [[0,`rgba(255,224,150,${0.45*headGlow*glowMul})`],[1,'rgba(255,224,150,0)']]);
      ctx.fillStyle=fg2; ctx.fillRect(-0.3,-0.62,0.6,0.58); ctx.restore();
    }

    // front mane
    if (maneFront){
      for (const sideList of [FMANE_FRONT[0], FMANE_FRONT[1]]){
        for (const st of sideList){
          const s=st.side;
          const ang = s>0 ? st.baseAng + wind*0.10 : (s<0 ? Math.PI - st.baseAng - wind*0.10 : -Math.PI/2 + st.baseAng + wind*0.08);
          const strand = makeStrand({ x: s*(st.ox+0.02), y: st.oy+0.02, angle: ang, len: st.len*(1+0.14*Math.min(1,Math.abs(wind))), w0: st.w0*0.86, w1: st.w1,
            curl: st.curl*maneAmp, freq: st.freq, phase: st.phase+s*0.6, speed: st.speed*flowSpeed, t: tt, wind: wind*0.5 });
          drawHair(ctx, strand, st.warm ? '#191410' : '#0d0b09', 0.95, st.gold ? '#c89c52' : '#3d3024', 0.33);
        }
      }
    }
    // beard under the jaw
    if (beard > 0.01){
      ctx.save(); ctx.globalAlpha *= beard;
      for (const st of FBEARD){
        const s=st.side;
        const strand=makeStrand({ x: s*st.x, y: st.y + jawDrop + 0.005, angle: st.ang + wind*0.12, len: st.len*(1+0.15*Math.min(1,Math.abs(wind))), w0: st.w0, w1: 0.004,
          curl: st.curl, freq: st.freq, phase: st.phase, speed: st.speed*flowSpeed, t: tt, wind: wind*0.5 });
        drawHair(ctx, strand, st.gold ? '#322517' : '#110e0b', 0.94, st.gold ? '#d3a355' : '#443423', 0.36);
      }
      ctx.restore();
    }
    // whiskers
    if (whiskerAmp > 0.01){
      for (const s of [1,-1]){
        ctx.save();
        ctx.scale(s,1);
        ctx.globalAlpha *= clamp(whiskerAmp,0,1) * (s>0?1:0.95);
        drawWhisker(ctx, [0.245, 0.060], [[0.66,0.02],[1.05,0.12],[1.24,0.44]], { t:tt, phase: s>0?1.0:1.6, width:0.027, alpha:0.66, wind:wind*0.25, glow:goldLight*0.45*glowMul, far:true });
        drawWhisker(ctx, [0.262, 0.105], [[0.72,0.02],[1.26,0.20],[1.25,0.68]], { t:tt, phase: s>0?0.2:0.7, width:0.048, alpha:1, wind:wind*0.30, glow:goldLight*glowMul, far:false });
        drawWhisker(ctx, [0.225, 0.150], [[0.62,0.20],[1.00,0.56],[0.98,0.92]], { t:tt, phase: s>0?1.6:2.2, width:0.032, alpha:0.92, wind:wind*0.25, glow:goldLight*0.7*glowMul, far:false });
        ctx.restore();
      }
    }
    ctx.restore();
  }

  function debugFrontDraw(ctx, t){
    ctx.save();
    ctx.translate(960, 690);
    ctx.scale(430, 430);
    drawFrontalHead(ctx, t, { mouth: 0.30 + 0.35*(0.5+0.5*Math.sin(t*1.2)), eyeGlow: 1.0, eyeOpen: 0.95, wind: 0.25, flowTime: t, flowSpeed: 1.0, goldLight: 0.9, headGlow: 0.2 });
    ctx.restore();
  }

  // ============================================================
  // body: spline, frames, widths
  // ============================================================
  function catmullRom(ctrl, sub=26){
    const out=[]; const n=ctrl.length;
    if(n<2) return ctrl.slice();
    for(let i=0;i<n-1;i++){
      const p0=ctrl[Math.max(0,i-1)], p1=ctrl[i], p2=ctrl[i+1], p3=ctrl[Math.min(n-1,i+2)];
      for(let j=0;j<sub;j++){
        const t=j/sub, t2=t*t, t3=t2*t;
        out.push([
          0.5*((2*p1[0]) + (-p0[0]+p2[0])*t + (2*p0[0]-5*p1[0]+4*p2[0]-p3[0])*t2 + (-p0[0]+3*p1[0]-3*p2[0]+p3[0])*t3),
          0.5*((2*p1[1]) + (-p0[1]+p2[1])*t + (2*p0[1]-5*p1[1]+4*p2[1]-p3[1])*t2 + (-p0[1]+3*p1[1]-3*p2[1]+p3[1])*t3)
        ]);
      }
    }
    out.push(ctrl[n-1].slice());
    return out;
  }
  function widthProfile(t){
    t = clamp(t, 0, 1);
    const base = 0.032 + 0.60 * Math.pow(Math.max(0, 1 - t), 0.88);
    const chest = 0.040 * Math.exp(-Math.pow((t - 0.075) / 0.065, 2));
    return base + chest;
  }
  function buildBody(ctrl, S, widthMul=1, N=320){
    const dense = catmullRom(ctrl, 26);
    const cum=[0];
    for(let i=1;i<dense.length;i++) cum.push(cum[i-1] + Math.hypot(dense[i][0]-dense[i-1][0], dense[i][1]-dense[i-1][1]));
    const L = cum[cum.length-1];
    const xs=[], ys=[], ts=[];
    let ptr=0;
    for(let k=0;k<N;k++){
      const s = L * k/(N-1);
      while(ptr < cum.length-2 && cum[ptr+1] < s) ptr++;
      const seg = cum[ptr+1]-cum[ptr] || 1;
      const u = (s - cum[ptr]) / seg;
      xs.push(lerp(dense[ptr][0], dense[ptr+1][0], u));
      ys.push(lerp(dense[ptr][1], dense[ptr+1][1], u));
      ts.push(s/L);
    }
    const fx=[], fy=[], nx=[], ny=[], hw=[];
    for(let i=0;i<N;i++){
      const ia=Math.max(0,i-1), ib=Math.min(N-1,i+1);
      let tx=xs[ib]-xs[ia], ty=ys[ib]-ys[ia]; const l=Math.hypot(tx,ty)||1; tx/=l; ty/=l;
      // forward is opposite of the head->tail tangent
      const Fx=-tx, Fy=-ty;
      fx.push(Fx); fy.push(Fy);
      nx.push(-Fy); ny.push(Fx);
      hw.push(S * widthMul * widthProfile(ts[i]) * 0.5);
    }
    return {M:N, x:xs, y:ys, t:ts, fx, fy, nx, ny, hw, length:L, S, widthMul};
  }
  function sampleFrame(body, t){
    t=clamp(t,0,1);
    const fi=t*(body.M-1), i=Math.floor(fi), j=Math.min(body.M-1,i+1), u=fi-i;
    let fx=lerp(body.fx[i],body.fx[j],u), fy=lerp(body.fy[i],body.fy[j],u);
    const l=Math.hypot(fx,fy)||1; fx/=l; fy/=l;
    return {
      x:lerp(body.x[i],body.x[j],u), y:lerp(body.y[i],body.y[j],u),
      fx, fy, nx:-fy, ny:fx, hw:lerp(body.hw[i],body.hw[j],u), t, angle:Math.atan2(fy,fx)
    };
  }
  function stripPath(ctx, body, o1, o2, t0=0, t1=1, close=true){
    const i0=Math.round(clamp(t0)* (body.M-1)), i1=Math.round(clamp(t1)*(body.M-1));
    if(i1<=i0) return false;
    ctx.beginPath();
    for(let i=i0;i<=i1;i++){
      const px=body.x[i]+body.nx[i]*body.hw[i]*o1, py=body.y[i]+body.ny[i]*body.hw[i]*o1;
      if(i===i0) ctx.moveTo(px,py); else ctx.lineTo(px,py);
    }
    for(let i=i1;i>=i0;i--){
      ctx.lineTo(body.x[i]+body.nx[i]*body.hw[i]*o2, body.y[i]+body.ny[i]*body.hw[i]*o2);
    }
    if(close) ctx.closePath();
    return true;
  }
  function bodyEdgePoints(body, off, reverse=false){
    const pts=[];
    for(let i=0;i<body.M;i+=1){
      pts.push([body.x[i]+body.nx[i]*body.hw[i]*off, body.y[i]+body.ny[i]*body.hw[i]*off]);
    }
    return reverse?pts.reverse():pts;
  }
  function strokePts(ctx, pts, color, width, alpha=1, step=1){
    if(!pts.length) return;
    ctx.save(); ctx.globalAlpha*=alpha; ctx.strokeStyle=color; ctx.lineWidth=width; ctx.lineCap='round'; ctx.lineJoin='round';
    ctx.beginPath(); ctx.moveTo(pts[0][0],pts[0][1]);
    for(let i=step;i<pts.length;i+=step) ctx.lineTo(pts[i][0],pts[i][1]);
    if((pts.length-1)%step!==0) ctx.lineTo(pts[pts.length-1][0], pts[pts.length-1][1]);
    ctx.stroke(); ctx.restore();
  }

  // ============================================================
  // ink smoke & dust
  // ============================================================
  function drawInkSmoke(ctx, body, time, opts={}){
    const { strength=0.6, gold=0.35, behind=true, seed=501, tailDrift=1.0 } = opts;
    if(strength <= 0.01) return;
    const R = rng(seed);
    const S = body.S;
    ctx.save();
    // puffs hugging the body (ink mist evaporating from the scales)
    const puffs = 30;
    for(let i=0;i<puffs;i++){
      const t = 0.10 + 0.88*R();
      const fr = sampleFrame(body, t);
      const side = (R()<0.6 ? -1 : 1) * (0.9 + R()*1.3);
      const drift = 8 + R()*34 + 10*Math.sin(time*0.9 + i);
      const back = (0.4 + R()*0.8) * drift * tailDrift;
      const x = fr.x + fr.nx*fr.hw*side - fr.fx*back;
      const y = fr.y + fr.ny*fr.hw*side - fr.fy*back - 6;
      const rad = S*(0.18 + R()*0.42);
      const a = strength * (0.045 + R()*0.075) * (1 - 0.25*t);
      const g = radGrad(ctx, x, y, 0, rad, [[0,`rgba(14,12,10,${a})`],[0.55,`rgba(14,12,10,${a*0.55})`],[1,'rgba(14,12,10,0)']]);
      ctx.fillStyle=g; ctx.beginPath(); ctx.arc(x,y,rad,0,TAU); ctx.fill();
    }
    // trailing smoke beyond the tail
    const tail = sampleFrame(body, 1.0);
    const T = {x:-tail.fx, y:-tail.fy};
    const count = 26;
    for(let i=0;i<count;i++){
      const ph = R();
      const span = S*(2.0 + 1.6*R());
      const d = ((ph + time*0.10*tailDrift) % 1) * span;
      const spread = S*(0.15 + d/S*0.45);
      const ang = Math.atan2(tail.fx, tail.fy)?0:0; // unused
      const ex = (R()-0.5)*1.2*spread, ey = (Math.sin(i*7.3+0.6))*0.7*spread - d*0.12;
      const x = tail.x + T.x*d + tail.nx*ex + tail.fx*ey*0.2;
      const y = tail.y + T.y*d + tail.ny*ex + tail.fy*ey*0.2;
      const k = 1 - d/span;
      const rad = S*(0.14 + 0.45*k) * (0.7+R()*0.5);
      const a = strength * Math.pow(k,1.1) * (0.05 + R()*0.07);
      const g = radGrad(ctx, x, y, 0, rad, [[0,`rgba(12,10,9,${a})`],[0.6,`rgba(12,10,9,${a*0.5})`],[1,'rgba(12,10,9,0)']]);
      ctx.fillStyle=g; ctx.beginPath(); ctx.arc(x,y,rad,0,TAU); ctx.fill();
    }
    // gold flecks carried in the ink mist
    if(gold > 0.02){
      ctx.save(); ctx.globalCompositeOperation='lighter';
      for(let i=0;i<36;i++){
        const tt = 0.33 + R()*0.65;
        const fr = sampleFrame(body, tt);
        const ph = R()*TAU;
        const d = S*(0.15 + R()*0.9) + 20*Math.sin(time*1.7+ph);
        const x = fr.x - fr.nx*fr.hw*(0.7+R()*0.9) - fr.fx*d + 8*Math.sin(time*2.1+ph*2);
        const y = fr.y - fr.ny*fr.hw*(0.7+R()*0.9) - fr.fy*d + 8*Math.cos(time*1.8+ph*1.3);
        const rad = S*(0.006 + R()*0.016);
        const a = gold*(0.20 + 0.45*Math.abs(Math.sin(time*2.3 + ph*4)));
        ctx.fillStyle = `rgba(246,206,126,${a})`;
        ctx.beginPath(); ctx.arc(x,y,Math.max(0.6,rad),0,TAU); ctx.fill();
      }
      ctx.restore();
    }
    ctx.restore();
  }

  // ============================================================
  // legs
  // ============================================================
  function drawLeg(ctx, S, phase, opts={}){
    const { far=false, alpha=1, sweep=0.0, spread=1.0 } = opts;
    ctx.save();
    ctx.scale(S, S);
    ctx.globalAlpha *= alpha * (far ? 0.62 : 1.0);
    const sc = far ? 0.90 : 1.0;
    const upperLen = 0.40*sc, foreLen = 0.34*sc, palmLen = 0.15*sc;
    const baseA = Math.PI/2 + 0.50 + sweep + 0.30*Math.sin(phase) * spread;
    const elbow = [Math.cos(baseA)*upperLen, Math.sin(baseA)*upperLen];
    const a2 = baseA - 0.98 - 0.40*Math.sin(phase + 0.95)*spread;
    const wrist = [elbow[0] + Math.cos(a2)*foreLen, elbow[1] + Math.sin(a2)*foreLen];
    const a3 = a2 + 0.72 + 0.28*Math.sin(phase + 2.0)*spread;
    const palm = [wrist[0] + Math.cos(a3)*palmLen, wrist[1] + Math.sin(a3)*palmLen];

    // helper to draw a tapered, slightly curved limb segment as a ribbon
    const limb = (p0, p1, w0, w1, bulge, bend=0.03) => {
      const dx=p1[0]-p0[0], dy=p1[1]-p0[1], l=Math.hypot(dx,dy)||1;
      const mx=(p0[0]+p1[0])/2 - dy/l*bend, my=(p0[1]+p1[1])/2 + dx/l*bend;
      const n=13, pts=[], ws=[];
      for(let i=0;i<=n;i++){
        const u=i/n, uu=1-u;
        pts.push([uu*uu*p0[0]+2*uu*u*mx+u*u*p1[0], uu*uu*p0[1]+2*uu*u*my+u*u*p1[1]]);
        const wk = lerp(w0,w1,u) + bulge*Math.sin(u*Math.PI);
        ws.push(wk);
      }
      return {pts, ws};
    };
    const drawLimb = (seg, extra=0, color=null, alphaMul=1) => {
      ctx.save(); ctx.globalAlpha *= alphaMul;
      ribbon(ctx, seg.pts, seg.ws.map(w=>w+extra));
      ctx.fillStyle = color || 'rgba(11,9,8,0.92)'; ctx.fill();
      if(!color){
        ribbon(ctx, seg.pts, seg.ws);
        const g = linGrad(ctx, seg.pts[0][0], seg.pts[0][1], seg.pts[seg.pts.length-1][0], seg.pts[seg.pts.length-1][1],
          [[0,'rgba(39,31,24,0.96)'],[0.45,'rgba(17,14,11,0.98)'],[1,'rgba(8,7,6,0.99)']]);
        ctx.fillStyle=g; ctx.fill();
      }
      ctx.restore();
    };
    // soft ink halo
    const up = limb([0,0.01], elbow, 0.205, 0.140, 0.045, 0.015);
    const fo = limb(elbow, wrist, 0.150, 0.090, 0.038, -0.035);
    const pa = limb(wrist, palm, 0.100, 0.075, 0.012, 0.01);
    drawLimb(up, 0.085, 'rgba(11,9,8,0.12)');
    drawLimb(fo, 0.070, 'rgba(11,9,8,0.12)');
    drawLimb(pa, 0.060, 'rgba(11,9,8,0.12)');
    // shoulder muscle blending into the body
    ctx.fillStyle='rgba(13,11,9,0.95)';
    ctx.beginPath(); ctx.ellipse(-0.02,0.02,0.175,0.150,0.25,0,TAU); ctx.fill();
    // limbs
    drawLimb(up); drawLimb(fo); drawLimb(pa);
    // warm ink rim highlights (top side of each limb)
    const rim = (seg, wv, av) => {
      const hp = seg.pts.map((p,i)=>{
        const a=seg.pts[Math.max(0,i-1)], b=seg.pts[Math.min(seg.pts.length-1,i+1)];
        let tx=b[0]-a[0], ty=b[1]-a[1]; const l=Math.hypot(tx,ty)||1;
        return [p[0]+ty/l*seg.ws[i]*0.30, p[1]-tx/l*seg.ws[i]*0.30];
      });
      ctx.save(); ctx.globalAlpha*=av; ctx.strokeStyle='rgba(196,157,94,0.75)'; ctx.lineWidth=wv; ctx.lineCap='round';
      ctx.beginPath(); ctx.moveTo(hp[1][0],hp[1][1]); for(let i=2;i<hp.length-1;i++) ctx.lineTo(hp[i][0],hp[i][1]); ctx.stroke(); ctx.restore();
    };
    rim(up, 0.026, 0.55); rim(fo, 0.022, 0.50);
    // scales on the limb
    drawScale(ctx, lerp(0.0,elbow[0],0.58) - 0.03, lerp(0.01,elbow[1],0.58), 0.115, baseA - Math.PI/2, {gold:0.50, lit:0.04, alpha:0.85, rimBase:0.12});
    drawScale(ctx, lerp(elbow[0],wrist[0],0.42) + 0.02, lerp(elbow[1],wrist[1],0.42), 0.090, a2 - Math.PI/2, {gold:0.50, lit:0.04, alpha:0.82, rimBase:0.10});
    // elbow flame tuft (hides the joint)
    for(let i=0;i<4;i++){
      const st = makeStrand({ x: elbow[0]-0.015, y: elbow[1]-0.015, angle: Math.PI + 0.38 - i*0.26 - sweep*0.5, len: 0.22 + i*0.035,
        w0: 0.075, w1: 0.004, curl: 0.55, freq: 5.0, phase: i*1.7 + phase*0.7 + 0.4, speed: 1.8, t: 0, wind: 0.30 });
      drawHair(ctx, st, i===1 ? '#231b14' : '#0f0c0a', 0.94, i===1 ? '#c2954c' : '#3f3124', 0.28);
    }
    // wrist tuft
    for(let i=0;i<2;i++){
      const st = makeStrand({ x: wrist[0], y: wrist[1], angle: Math.PI + 0.35 - i*0.35, len: 0.14 + i*0.03, w0: 0.050, w1: 0.003,
        curl: 0.45, freq: 5.0, phase: i*2.0 + phase, speed: 1.9, t: 0, wind: 0.25 });
      drawHair(ctx, st, '#120f0c', 0.9, '#3f3124', 0.2);
    }
    // paw pad
    ctx.fillStyle='#120f0c';
    ctx.beginPath(); ctx.ellipse(palm[0], palm[1], 0.088, 0.072, a3, 0, TAU); ctx.fill();
    ctx.strokeStyle='rgba(194,151,84,0.45)'; ctx.lineWidth=0.014;
    ctx.beginPath(); ctx.arc(palm[0], palm[1], 0.072, a3-2.2, a3+0.5); ctx.stroke();
    // talons: curved daggers, dark roots with pale gold-ivory blades
    const clawN = 4;
    for(let k=0;k<clawN;k++){
      const ca = a3 + (k - (clawN-1)/2) * 0.26 + 0.06;
      const b0 = palm[0] + Math.cos(ca)*0.028, b1 = palm[1] + Math.sin(ca)*0.028;
      const len = (0.215 - Math.abs(k-(clawN-1)/2)*0.028 + (k===1||k===2 ? 0.035 : 0)) * (far?0.88:1);
      const c1 = [b0 + Math.cos(ca - 0.10)*len*0.62, b1 + Math.sin(ca - 0.10)*len*0.62];
      const c2 = [b0 + Math.cos(ca + 0.34)*len*0.88, b1 + Math.sin(ca + 0.34)*len*0.88];
      const tip = [b0 + Math.cos(ca + 0.72)*len, b1 + Math.sin(ca + 0.72)*len];
      const pts=[]; for(let i=0;i<=14;i++) pts.push(bez([b0,b1], c1, c2, tip, i/14));
      const ws=[]; for(let i=0;i<=14;i++){ const u=i/14; ws.push((0.064*(1-u)*(1-u)+0.007) * (u<0.12 ? 0.8+u*1.6 : 1)); }
      ribbon(ctx, pts, ws);
      ctx.fillStyle = linGrad(ctx, b0,b1, tip[0],tip[1], [[0,'#2a2116'],[0.28,'#7b6238'],[0.5,'#ead8ae'],[0.8,'#f0e4c6'],[1,'#8b7248']]);
      ctx.fill();
      ctx.strokeStyle='rgba(22,16,11,0.62)'; ctx.lineWidth=0.011; ctx.stroke();
      ctx.strokeStyle='rgba(255,248,228,0.48)'; ctx.lineWidth=0.013; ctx.lineCap='round';
      ctx.beginPath(); ctx.moveTo(pts[3][0],pts[3][1]-0.008); ctx.quadraticCurveTo(pts[6][0],pts[6][1]-0.012, pts[10][0],pts[10][1]); ctx.stroke();
    }
    // wrist joint ornament
    ctx.strokeStyle='rgba(201,158,90,0.55)'; ctx.lineWidth=0.022; ctx.lineCap='round';
    ctx.beginPath(); ctx.arc(wrist[0], wrist[1], 0.070, a2-1.9, a2+0.4); ctx.stroke();
    ctx.restore();
  }

  // ============================================================
  // main dragon renderer
  // ============================================================
  function drawDragon(ctx, time, spec){
    const S = spec.S || 170;
    const alpha = spec.alpha===undefined ? 1 : spec.alpha;
    if(alpha <= 0.002) return null;
    const body = spec.bodyObj || buildBody(spec.body, S, spec.widthMul || 1, spec.samples || 300);
    const stageAlpha = alpha * (spec.bodyAlpha===undefined ? 1 : spec.bodyAlpha);
    ctx.save();
    ctx.globalAlpha *= alpha;

    // ---- ink smoke behind ----
    if (spec.smoke) drawInkSmoke(ctx, body, time, { strength: spec.smoke, gold: spec.smokeGold===undefined?0.35:spec.smokeGold, seed: spec.smokeSeed||501, tailDrift: spec.tailDrift||1.0 });

    // ---- legs (far side) ----
    const legs = spec.legs || [];
    for (const leg of legs){
      if (!leg.far) continue;
      const fr = sampleFrame(body, leg.t);
      ctx.save();
      ctx.translate(fr.x + fr.nx*fr.hw*0.48, fr.y + fr.ny*fr.hw*0.48);
      ctx.rotate(fr.angle);
      drawLeg(ctx, S, leg.phase || 0, { far:true, alpha: stageAlpha, sweep: leg.sweep || 0.25, spread: leg.spread===undefined?0.8:leg.spread });
      ctx.restore();
    }

    // ---- body ink aura ----
    ctx.save(); ctx.globalAlpha *= stageAlpha;
    if (stripPath(ctx, body, -1.28, 1.26)){ ctx.fillStyle='rgba(12,10,8,0.10)'; ctx.fill(); }
    if (stripPath(ctx, body, -1.62, 1.55)){ ctx.fillStyle='rgba(12,10,8,0.05)'; ctx.fill(); }

    // ---- body silhouette ----
    if (stripPath(ctx, body, -1.0, 1.0)){
      ctx.fillStyle = '#0f0c0a';
      ctx.fill();
    }
    ctx.save();
    if (stripPath(ctx, body, -1.0, 1.0)) ctx.clip();

    // dark ink wash interior variation
    const washBands = [[-1.0,-0.55,0.16],[-0.70,-0.10,0.10],[-0.2,0.32,0.16]];
    for(const wb of washBands){
      if(stripPath(ctx, body, wb[0], wb[1])){ ctx.fillStyle=`rgba(50,40,29,${wb[2]})`; ctx.fill(); }
    }

    // ---- belly plates ----
    if(stripPath(ctx, body, 0.20, 1.0)){ ctx.fillStyle='rgba(150,132,101,0.93)'; ctx.fill(); }
    if(stripPath(ctx, body, 0.52, 0.92)){ ctx.fillStyle='rgba(188,167,128,0.62)'; ctx.fill(); }
    if(stripPath(ctx, body, 0.90, 1.0)){ ctx.fillStyle='rgba(62,51,37,0.68)'; ctx.fill(); }
    if(stripPath(ctx, body, 0.16, 0.34)){ ctx.fillStyle='rgba(7,6,5,0.55)'; ctx.fill(); }

    // belly plates (transverse bands)
    {
      let sArc = 0, guard=0;
      const plates = [];
      while(sArc < body.length && guard++ < 300){
        const t = sArc/body.length;
        const fr = sampleFrame(body, t);
        const ds = clamp(fr.hw*0.58, 6, 44) * (1.15 - 0.35*t);
        plates.push({t, fr});
        sArc += ds;
      }
      for(const pl of plates){
        const fr=pl.fr; if(fr.hw<2) continue;
        const a=[fr.x + fr.nx*fr.hw*0.28 + fr.fx*fr.hw*0.10, fr.y + fr.ny*fr.hw*0.28 + fr.fy*fr.hw*0.10];
        const b=[fr.x + fr.nx*fr.hw*0.86 + fr.fx*fr.hw*0.03, fr.y + fr.ny*fr.hw*0.86 + fr.fy*fr.hw*0.03];
        const c=[fr.x + fr.nx*fr.hw*0.99 - fr.fx*fr.hw*0.04, fr.y + fr.ny*fr.hw*0.99 - fr.fy*fr.hw*0.04];
        ctx.strokeStyle='rgba(36,27,17,0.56)'; ctx.lineWidth=Math.max(0.9, Math.min(3.6, S*0.011)); ctx.lineCap='round';
        ctx.beginPath(); ctx.moveTo(a[0],a[1]); ctx.quadraticCurveTo((a[0]+b[0])/2 + fr.fx*fr.hw*0.08, (a[1]+b[1])/2 + fr.fy*fr.hw*0.08, b[0], b[1]); ctx.quadraticCurveTo((b[0]+c[0])/2, (b[1]+c[1])/2, c[0], c[1]); ctx.stroke();
        ctx.strokeStyle='rgba(240,224,188,0.28)'; ctx.lineWidth=Math.max(0.6, S*0.006);
        ctx.beginPath(); ctx.moveTo(a[0]+fr.fx*1.5, a[1]+fr.fy*1.5); ctx.lineTo(b[0]+fr.fx*1.5, b[1]+fr.fy*1.5); ctx.stroke();
      }
    }
    ctx.restore(); // end body clip

    // ---- dorsal fins ----
    {
      const fins=[];
      let sArc = body.length*0.055, guard=0;
      while(sArc < body.length*0.955 && guard++<200){
        const t=sArc/body.length; const fr=sampleFrame(body,t);
        const ds = clamp(fr.hw*1.30, 10, 85) * (1.0 - 0.12*t) * (0.80 + 0.35*hash(Math.floor(sArc*0.07)+3.7));
        fins.push({fr, ds, t});
        sArc += ds;
      }
      const fade = spec.finVis || (()=>1);
      for(let i=fins.length-1;i>=0;i--){
        const f=fins[i], fr=f.fr; const vis = fade(f.t); if(vis<=0.02) continue;
        const hw=fr.hw; const finLen = clamp(hw*0.78, 4, 65) * (0.62 + 0.38*Math.sin(f.t*Math.PI*2.5 + f.t*17.0 + 1.0)) * vis;
        // vectors: tail-ward T = (-fx,-fy), dorsal up = (-nx,-ny)
        const baseA = [fr.x - fr.nx*hw, fr.y - fr.ny*hw];
        const baseB = [fr.x - fr.nx*hw - fr.fx*f.ds*0.82, fr.y - fr.ny*hw - fr.fy*f.ds*0.82];
        const tip = [fr.x - fr.nx*(hw + finLen) - fr.fx*(f.ds*0.35 + finLen*0.95), fr.y - fr.ny*(hw + finLen) - fr.fy*(f.ds*0.35 + finLen*0.95)];
        const ctrlL = [fr.x - fr.nx*(hw + finLen*0.45) - fr.fx*(f.ds*0.05), fr.y - fr.ny*(hw + finLen*0.45) - fr.fy*(f.ds*0.05)];
        const ctrlR = [fr.x - fr.nx*(hw + finLen*0.55) - fr.fx*(f.ds*0.85 + finLen*0.5), fr.y - fr.ny*(hw + finLen*0.55) - fr.fy*(f.ds*0.85 + finLen*0.5)];
        ctx.beginPath(); ctx.moveTo(baseA[0],baseA[1]);
        ctx.quadraticCurveTo(ctrlL[0],ctrlL[1], tip[0],tip[1]);
        ctx.quadraticCurveTo(ctrlR[0],ctrlR[1], baseB[0],baseB[1]);
        ctx.closePath();
        ctx.fillStyle = `rgba(16,13,10,${0.94*Math.min(1,vis)})`; ctx.fill();
        ctx.strokeStyle = `rgba(190,148,82,${0.30*Math.min(1,vis)})`; ctx.lineWidth=Math.max(0.6, Math.min(2.2,S*0.007)); ctx.lineCap='round';
        ctx.beginPath(); ctx.moveTo(baseA[0],baseA[1]); ctx.quadraticCurveTo(ctrlL[0],ctrlL[1], tip[0],tip[1]); ctx.stroke();
        // ink wisp at the fin tip
        if (vis > 0.5 && hw > 7){
          ctx.strokeStyle=`rgba(15,12,10,${0.6*vis})`; ctx.lineWidth=Math.max(0.8,hw*0.10);
          ctx.beginPath(); ctx.moveTo(tip[0],tip[1]); ctx.quadraticCurveTo(tip[0]-fr.fx*finLen*0.5, tip[1]-fr.fy*finLen*0.5, tip[0]-fr.fx*finLen*0.9 - fr.nx*4, tip[1]-fr.fy*finLen*0.9 - fr.ny*4); ctx.stroke();
        }
      }
    }

    // ---- scales ----
    ctx.save();
    if (stripPath(ctx, body, -1.0, 0.35)) ctx.clip();
    {
      const cols = [-0.96, -0.60, -0.24, 0.12];
      const tilts = [0.10, 0.05, -0.01, -0.07];
      const scales=[];
      for(let c=0;c<cols.length;c++){
        let sArc = c*body.length*0.004 + (c%2)*S*0.05;
        let guard=0;
        while(sArc < body.length && guard++ < 400){
          const t=sArc/body.length; const fr=sampleFrame(body,t);
          const size = clamp(fr.hw*0.78, 3.2, 88) * (0.92 + 0.16*hash(sArc*0.031 + c*5.7));
          const ds = Math.max(size*0.50, 3.0);
          if (t > 0.012) scales.push({s:sArc, t, c, off:cols[c], size, tilt:tilts[c], fr});
          sArc += ds;
        }
      }
      scales.sort((a,b)=>b.s-a.s); // tail to head
      const scaleVis = spec.scaleVis || (()=>({a:1, grow:1, fleck:0}));
      const timeGlint = spec.glintTime===undefined ? time : spec.glintTime;
      const goldBase = spec.scaleGold===undefined ? 0.88 : spec.scaleGold;
      const glintAmp = spec.glint===undefined ? 1 : spec.glint;
      for(let i=0;i<scales.length;i++){
        const sc = scales[i]; const fr=sc.fr;
        if (fr.hw < 2.0) continue;
        const vis = scaleVis(sc.t, sc.s, sc.c);
        if (vis.a <= 0.01) continue;
        // travelling gold waves + gentle shimmer
        const w1 = Math.sin(sc.s*0.028 + sc.c*1.4 - timeGlint*2.6);
        const w2 = Math.sin(sc.s*0.012 - timeGlint*1.4 + 1.7);
        let lit = Math.pow(Math.max(0, w1), 6) * 0.85 + Math.pow(Math.max(0, w2), 10) * 0.45;
        // reveal flash near the leading wave
        let grow = vis.grow===undefined ? 1 : vis.grow;
        let flash = vis.fleck || 0;
        lit = clamp((lit + flash) * glintAmp, 0, 1);
        const jit = hash(sc.s*0.093 + sc.c*3.7) - 0.5;
        const px = fr.x + fr.nx*fr.hw*sc.off + fr.fx*jit*sc.size*0.15, py = fr.y + fr.ny*fr.hw*sc.off + fr.fy*jit*sc.size*0.15;
        const goldVar = 0.56 + 0.44*hash(sc.s*0.041 + sc.c*9.1);
        drawScale(ctx, px, py, sc.size, fr.angle + sc.tilt + jit*0.08, {
          gold: goldBase * goldVar, lit, alpha: vis.a, fillA: 0.97, grow: Math.max(0.05, grow), rimBase: 0.18
        });
      }
      // gold specular glint dots riding the same wave on the visible flank
      ctx.save(); ctx.globalCompositeOperation='lighter';
      for(let k=0;k<26;k++){
        const t = (k/26 + 0.03) % 1;
        const fr = sampleFrame(body, t);
        const wave = Math.pow(Math.max(0, Math.sin(fr.t*body.length*0.028 - timeGlint*2.6 + 0.6)), 14);
        if (wave < 0.05) continue;
        const off = (hash(k*7.1+2) - 0.15) * 0.95;
        const x = fr.x + fr.nx*fr.hw*off, y = fr.y + fr.ny*fr.hw*off;
        const rr = clamp(fr.hw*0.10, 1, 9);
        const a = 0.60 * wave * glintAmp * goldBase * (spec.scaleVis? 1:1);
        const g = radGrad(ctx, x,y,0, rr*3.2, [[0,`rgba(255,238,190,${a})`],[0.35,`rgba(240,194,104,${a*0.5})`],[1,'rgba(240,194,104,0)']]);
        ctx.fillStyle=g; ctx.beginPath(); ctx.arc(x,y,rr*3.2,0,TAU); ctx.fill();
      }
      ctx.restore();
    }
    ctx.restore(); // scales clip

    // dorsal gold rim light
    {
      const top = bodyEdgePoints(body, -1.0);
      ctx.save(); ctx.globalAlpha *= 1; ctx.lineCap='round';
      ctx.strokeStyle='rgba(201,157,86,0.32)'; ctx.lineWidth=Math.max(0.8, S*0.010);
      ctx.beginPath(); ctx.moveTo(top[0][0],top[0][1]); for(let i=3;i<top.length;i+=2) ctx.lineTo(top[i][0],top[i][1]); ctx.stroke();
      ctx.strokeStyle='rgba(247,220,160,0.24)'; ctx.lineWidth=Math.max(0.5, S*0.004);
      ctx.beginPath(); ctx.moveTo(top[0][0],top[0][1]); for(let i=4;i<top.length;i+=3) ctx.lineTo(top[i][0],top[i][1]); ctx.stroke();
      ctx.restore();
    }

    // ---- tail ink tuft (cloud-like brush wisps) ----
    if (spec.tailWisps !== 0){
      const fr0 = sampleFrame(body, 0.985);
      const T = Math.atan2(-fr0.fy, -fr0.fx);
      const tw = spec.tailWisps===undefined ? 1 : spec.tailWisps;
      // soft ink cloud at the root
      const rr = S*0.42;
      const cg = radGrad(ctx, fr0.x, fr0.y, 0, rr, [[0,'rgba(13,11,9,0.48)'],[0.55,'rgba(13,11,9,0.24)'],[1,'rgba(13,11,9,0)']]);
      ctx.save(); ctx.globalAlpha*=tw; ctx.fillStyle=cg; ctx.beginPath(); ctx.arc(fr0.x, fr0.y, rr, 0, TAU); ctx.fill(); ctx.restore();
      for(let i=0;i<8;i++){
        const off = (i-3.5)*0.20;
        const st = makeStrand({ x: fr0.x + fr0.nx*fr0.hw*off*0.8, y: fr0.y + fr0.ny*fr0.hw*off*0.8, angle: T + off*0.32,
          len: S*(0.42 + 0.24*Math.abs(off) + 0.10*hash(i*4.3+1)), w0: Math.max(1.6, S*0.075*(1-Math.abs(off)*0.10)), w1: 0.4,
          curl: 0.55, freq: 4.2 + 0.3*i, phase: i*1.17, speed: 1.8, t: time, wind: (spec.wind||0)*0.8 });
        drawHair(ctx, st, i%2 ? '#1a1511' : '#0c0a08', 0.92*tw, i===3 || i===4 ? '#c1954e' : '#433425', 0.38);
      }
    }

    ctx.restore(); // end body stage alpha

    // ---- legs (near side) ----
    for (const leg of legs){
      if (leg.far) continue;
      const fr = sampleFrame(body, leg.t);
      ctx.save();
      ctx.translate(fr.x + fr.nx*fr.hw*0.48, fr.y + fr.ny*fr.hw*0.48);
      ctx.rotate(fr.angle);
      drawLeg(ctx, S, leg.phase || 0, { far:false, alpha: stageAlpha, sweep: leg.sweep || 0.25, spread: leg.spread===undefined?1.0:leg.spread });
      ctx.restore();
    }

    // ---- head ----
    if (spec.drawHead !== false){
      const fr = sampleFrame(body, 0.0);
      ctx.save();
      ctx.translate(fr.x, fr.y);
      ctx.rotate(fr.angle + (spec.headTilt || 0));
      const hs = S * (spec.headScale || 1);
      ctx.scale(hs, hs);
      const hop = Object.assign({ mouth: 0.15, eyeGlow: 0.7, eyeOpen: 0.95, wind: 0, flowTime: time, flowSpeed: 1.0, goldLight: 0.75, alpha: 1 }, spec.head || {});
      drawHead(ctx, time, hop);
      ctx.restore();
    }

    ctx.restore();
    return { body, length: body.length };
  }

  function debugFrontDraw(ctx, t){
    ctx.save();
    // body coils behind
    const S=430;
    ctx.save();
    ctx.translate(960, 560);
    ctx.scale(S, S);
    drawFrontalHead(ctx, t, { mouth: 0.25 + 0.35*(0.5+0.5*Math.sin(t*1.2)), eyeGlow: 1.0, eyeOpen: 0.95, wind: 0.25, flowTime: t, flowSpeed: 1.0, goldLight: 0.9, headGlow: 0.2 });
    ctx.restore();
    ctx.restore();
  }

  // debug side dragon with S-curve
  function debugBodyDraw(ctx, t){
    const S=176;
    const pts=[];
    const ph = t*1.5;
    const base=[[1500,360],[1330,455],[1080,520],[830,470],[600,380],[390,450],[230,590],[120,700]];
    for(let i=0;i<base.length;i++){
      const k=i/(base.length-1);
      pts.push([base[i][0] + 18*Math.sin(ph*1.3 + i*0.8)*k, base[i][1] + (30 + 55*k)*Math.sin(ph*1.8 + i*0.95)]);
    }
    drawDragon(ctx, t, {
      S, body: pts, smoke: 0.7, smokeGold: 0.5,
      head: { mouth: 0.25, eyeGlow: 0.9, eyeOpen: 0.95, wind: 0.35, flowTime: t, flowSpeed: 1.0, goldLight: 0.8 },
      legs: [
        {t:0.155, phase: t*3.0+0.5, far:true, sweep:0.35},
        {t:0.19, phase: t*3.0, far:false, sweep:0.25},
        {t:0.50, phase: t*3.0+2.2, far:true, sweep:0.35},
        {t:0.54, phase: t*3.0+1.7, far:false, sweep:0.25}
      ]
    });
  }

  // ============================================================
  // cranes
  // ============================================================
  function drawCrane(ctx, x, y, s, phase, alpha=1){
    ctx.save();
    ctx.translate(x, y); ctx.scale(-s, s); ctx.globalAlpha *= alpha;
    const phi = 0.95 * Math.sin(phase) - 0.10;
    const drawWing = (ph, dark, grad, a=1) => {
      const L = 1.02;
      const sh = [0.06, -0.05];
      const sn = Math.sin(ph), cs = Math.cos(ph);
      const tip = [sh[0] - 0.24*L*sn + 0.05*cs, sh[1] + L*sn];
      const wrist = [sh[0] + 0.10*L - 0.10*L*sn, sh[1] + 0.52*L*sn - 0.06*cs];
      const back = [-0.24, 0.10];
      ctx.save(); ctx.globalAlpha *= a;
      // wing membrane
      ctx.beginPath();
      ctx.moveTo(sh[0], sh[1]);
      ctx.bezierCurveTo(wrist[0]-0.10, wrist[1]-0.10, tip[0]-0.22, tip[1]-0.02, tip[0], tip[1]);
      ctx.bezierCurveTo(tip[0]+0.08, tip[1]+0.08, wrist[0]+0.16, wrist[1]+0.22, back[0], back[1]);
      ctx.quadraticCurveTo(-0.10, 0.12, sh[0], sh[1]);
      ctx.closePath();
      ctx.fillStyle = grad; ctx.fill();
      ctx.strokeStyle = 'rgba(34,29,23,0.65)'; ctx.lineWidth = 0.012; ctx.lineJoin='round'; ctx.stroke();
      // primaries (black brush feathers at the wing tip)
      const nf = 6;
      for(let k=0;k<nf;k++){
        const f = k/(nf-1);
        const base = [lerp(wrist[0], tip[0], 0.45 + 0.55*f) + 0.02, lerp(wrist[1], tip[1], 0.45 + 0.55*f)];
        const dir = [Math.cos(ph*0.35 + Math.PI*0.98 - f*0.25), Math.sin(ph*0.35 + Math.PI*0.98 - f*0.25)];
        const fl = 0.40 + 0.16*Math.sin(f*Math.PI);
        const e = [base[0] + dir[0]*fl + 0.16, base[1] + dir[1]*fl*0.85 + 0.12];
        const pts=[]; const ws=[]; const nn=10;
        const c1=[base[0]+dir[0]*fl*0.5+0.02, base[1]+dir[1]*fl*0.5-0.02];
        for(let ii=0;ii<=nn;ii++){ const u=ii/nn; pts.push(bez(base,c1,e,e,u)); ws.push((0.085+0.03*Math.sin(f*Math.PI))*(1-u*0.88)+0.005); }
        ribbon(ctx, pts, ws);
        ctx.fillStyle = dark; ctx.fill();
      }
      // shoulder dark patch
      ctx.fillStyle = 'rgba(28,24,20,0.55)';
      ctx.beginPath(); ctx.ellipse(0.02,-0.05,0.15,0.06,-0.2,0,TAU); ctx.fill();
      ctx.restore();
    };
    // far wing (dim, behind)
    drawWing(-phi*0.85 - 0.12, '#2b2722', linGrad(ctx, 0,0, 0.3,1.2, [[0,'#bdb7aa'],[0.6,'#e7e1d4'],[1,'#d3ccbd']]), 0.85);
    // legs trailing
    ctx.strokeStyle='#2a2621'; ctx.lineWidth=0.022; ctx.lineCap='round'; ctx.lineJoin='round';
    ctx.beginPath(); ctx.moveTo(-0.38,0.09); ctx.bezierCurveTo(-0.65,0.11,-0.88,0.12,-1.16,0.10); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-0.36,0.12); ctx.bezierCurveTo(-0.60,0.18,-0.82,0.22,-1.06,0.22); ctx.stroke();
    ctx.lineWidth=0.014; ctx.beginPath(); ctx.moveTo(-1.16,0.10); ctx.lineTo(-1.26,0.08); ctx.moveTo(-1.16,0.10); ctx.lineTo(-1.25,0.12); ctx.stroke();
    // tail plumes
    for(let k=0;k<4;k++){
      const st=makeStrand({x:-0.38, y:0.02+k*0.018, angle: Math.PI-0.12+k*0.09, len:0.34-0.02*k, w0:0.07, w1:0.004, curl:0.25, freq:4.5, phase:k*1.1, speed:1.6, t:phase*0.4, wind:0.1});
      drawHair(ctx, st, k<2 ? '#171410' : '#3a342d', 0.92, null, 0);
    }
    // body
    ctx.fillStyle = linGrad(ctx, -0.4,-0.14, 0.4,0.18, [[0,'#fbf7ed'],[0.55,'#f2ecde'],[1,'#d9d2c2']]);
    ctx.beginPath(); ctx.ellipse(0.0, 0.02, 0.44, 0.165, -0.06, 0, TAU); ctx.fill();
    ctx.strokeStyle='rgba(38,32,26,0.55)'; ctx.lineWidth=0.012; ctx.stroke();
    // belly shadow
    ctx.fillStyle='rgba(110,104,92,0.22)';
    ctx.beginPath(); ctx.ellipse(0.02, 0.12, 0.30, 0.055, -0.04, 0, TAU); ctx.fill();
    // black thigh patch
    ctx.fillStyle='rgba(30,26,22,0.78)';
    ctx.beginPath(); ctx.ellipse(-0.22, 0.035, 0.17, 0.085, 0.18, 0, TAU); ctx.fill();
    // neck and head
    const neck=bezRibbonPts([0.34,-0.05],[0.52,-0.12],[0.72,-0.18],[0.93,-0.20],18);
    ribbon(ctx, neck, neck.map((p,i)=>0.10 - 0.035*(i/neck.length)));
    ctx.fillStyle = linGrad(ctx, 0.35,-0.15, 0.95,-0.2, [[0,'#4b443b'],[0.35,'#1e1a16'],[0.72,'#e9e3d5'],[1,'#f8f3e8']]);
    ctx.fill();
    ctx.strokeStyle='rgba(38,32,26,0.5)'; ctx.lineWidth=0.010; ctx.stroke();
    // head
    ctx.fillStyle='#f6f0e3'; ctx.beginPath(); ctx.ellipse(0.96,-0.205,0.105,0.070,-0.12,0,TAU); ctx.fill();
    ctx.strokeStyle='rgba(38,32,26,0.6)'; ctx.lineWidth=0.011; ctx.stroke();
    // black eye stripe + eye
    ctx.strokeStyle='#181410'; ctx.lineWidth=0.035; ctx.lineCap='round'; ctx.beginPath(); ctx.moveTo(0.92,-0.245); ctx.quadraticCurveTo(0.99,-0.24,1.03,-0.21); ctx.stroke();
    ctx.fillStyle='#14110e'; ctx.beginPath(); ctx.arc(1.00,-0.215,0.013,0,TAU); ctx.fill();
    // red crown
    ctx.fillStyle='#b5311f'; ctx.beginPath(); ctx.ellipse(0.955,-0.285,0.046,0.027,-0.2,0,TAU); ctx.fill();
    ctx.fillStyle='rgba(255,190,150,0.35)'; ctx.beginPath(); ctx.ellipse(0.945,-0.292,0.018,0.009,-0.2,0,TAU); ctx.fill();
    // beak
    ctx.fillStyle='#3a332b';
    ctx.beginPath(); ctx.moveTo(1.04,-0.225); ctx.lineTo(1.27,-0.185); ctx.lineTo(1.045,-0.185); ctx.closePath(); ctx.fill();
    ctx.fillStyle='rgba(230,220,200,0.22)'; ctx.beginPath(); ctx.moveTo(1.05,-0.215); ctx.lineTo(1.22,-0.19); ctx.lineTo(1.05,-0.195); ctx.closePath(); ctx.fill();
    // white plume behind the eye
    for(let k=0;k<3;k++){
      const st=makeStrand({x:0.88, y:-0.245, angle: Math.PI+0.35+k*0.18, len:0.26, w0:0.045, w1:0.003, curl:0.3, freq:5.0, phase:k*1.2, speed:1.8, t:phase*0.5, wind:0.2});
      drawHair(ctx, st, '#f2ecdd', 0.9, null, 0);
      drawHair(ctx, st, 'rgba(30,26,22,0.35)', 0.4, null, 0);
    }
    // near wing
    drawWing(phi, '#15120f', linGrad(ctx, 0,-1.1, 0.3,1.2, [[0,'#fffdf7'],[0.45,'#f3eee2'],[0.85,'#ddd6c6'],[1,'#cdc5b4']]), 1.0);
    // wing base ink wash
    ctx.fillStyle='rgba(28,24,20,0.6)';
    ctx.beginPath(); ctx.ellipse(0.02,-0.065,0.19,0.06,-0.12,0,TAU); ctx.fill();
    ctx.restore();
  }

  // ============================================================
  // ink drop & splash (act I)
  // ============================================================
  function drawDropScene(ctx, t){
    const tHit = 0.86, HX = 938, HY = 542;
    if (t < 0.08 || t > 1.9) return;
    if (t < tHit){
      const u = clamp((t - 0.08) / (tHit - 0.08));
      const ease = Math.pow(u, 2.15);
      const y = -150 + (HY + 150) * ease;
      const x = HX;
      const stretch = 1.0 + 0.95 * Math.pow(u, 3.2);
      const r = 47;
      const rx = r / Math.sqrt(stretch) * (1 - 0.05*Math.sin(u*Math.PI));
      const ry = r * stretch;
      // reflection hint near the waterline
      if (u > 0.55){
        const ra = 0.16 * (1 - 0.5*Math.pow(u,6));
        ctx.save(); ctx.globalAlpha = ra; ctx.fillStyle='#0c0a09';
        ctx.beginPath(); ctx.ellipse(x, HY + 16, rx*1.25 + 12, 28 + 12*smooth((u-0.55)/0.45), 0, 0, TAU); ctx.fill(); ctx.restore();
      }
      // faint trailing ghosts
      for (let k=2;k>=1;k--){
        const gy = y - ry*k*0.78, ga = 0.035*k*(1-u*0.3);
        ctx.save(); ctx.globalAlpha = ga; ctx.fillStyle = '#0c0a09';
        ctx.beginPath(); ctx.ellipse(x, gy, rx*0.9, ry*0.85, 0, 0, TAU); ctx.fill(); ctx.restore();
      }
      // drop body
      ctx.save();
      ctx.translate(x, y);
      ctx.beginPath();
      ctx.moveTo(0, -ry*1.10);
      ctx.bezierCurveTo(rx*0.78, -ry*0.72, rx, -ry*0.18, rx, ry*0.12);
      ctx.bezierCurveTo(rx, ry*0.70, rx*0.58, ry*0.98, 0, ry*0.98);
      ctx.bezierCurveTo(-rx*0.58, ry*0.98, -rx, ry*0.70, -rx, ry*0.12);
      ctx.bezierCurveTo(-rx, -ry*0.18, -rx*0.78, -ry*0.72, 0, -ry*1.10);
      ctx.closePath();
      const g = ctx.createLinearGradient(-rx, -ry, rx*0.8, ry);
      g.addColorStop(0, '#3a342c'); g.addColorStop(0.25, '#191512'); g.addColorStop(0.62, '#0b0908'); g.addColorStop(1, '#221b14');
      ctx.fillStyle = g; ctx.fill();
      // rim light
      ctx.strokeStyle = 'rgba(214,188,138,0.28)'; ctx.lineWidth = 2.2; ctx.stroke();
      // paper-soft wet halo
      ctx.globalCompositeOperation='destination-out';
      ctx.restore();
      // highlights are drawn normally
      ctx.save(); ctx.translate(x, y); ctx.globalCompositeOperation='source-over';
      // crescent main highlight
      ctx.fillStyle = 'rgba(255,249,238,0.88)';
      ctx.beginPath(); ctx.ellipse(-rx*0.36, -ry*0.24, rx*0.20, ry*0.24, -0.55, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,250,0.95)';
      ctx.beginPath(); ctx.ellipse(-rx*0.42, -ry*0.32, rx*0.075, ry*0.10, -0.5, 0, TAU); ctx.fill();
      // gold reflection in the belly of the drop
      const gg = radGrad(ctx, rx*0.28, ry*0.42, 2, rx*0.62, [[0,'rgba(245,204,124,0.75)'],[0.5,'rgba(199,150,74,0.28)'],[1,'rgba(199,150,74,0)']]);
      ctx.fillStyle = gg; ctx.beginPath(); ctx.ellipse(rx*0.22, ry*0.36, rx*0.45, ry*0.40, 0.2, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(250,220,160,0.45)'; ctx.lineWidth = 2.4; ctx.lineCap='round';
      ctx.beginPath(); ctx.arc(rx*0.10, ry*0.30, rx*0.55, 0.25, 1.25); ctx.stroke();
      // tiny cool highlight
      ctx.strokeStyle = 'rgba(180,200,220,0.20)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(-rx*0.15, ry*0.1, rx*0.72, ry*0.62, 0, 3.3, 4.6); ctx.stroke();
      ctx.restore();
    } else {
      const age = t - tHit;
      // splash crown: tapered rising fingers around an ellipse
      if (age < 0.34){
        const k = age / 0.34;
        const R = rng(777);
        const rx = 58 + 150 * Math.pow(k, 0.7), ry = rx * 0.30;
        const fingers = [];
        for (let i=0;i<20;i++){
          const a = i/20*TAU + (R()-0.5)*0.12;
          const front = Math.sin(a) >= 0;
          fingers.push({a, front, h: (82 + R()*150) * Math.pow(1-k, 0.75) * (0.72+0.28*Math.sin(k*Math.PI*1.2+0.3)), w: 12+R()*18, curve:(R()-0.5)*44});
        }
        fingers.sort((p,q)=>(p.front?1:0)-(q.front?1:0));
        for (const f of fingers){
          const bx = HX + Math.cos(f.a)*rx, by = HY + Math.sin(f.a)*ry;
          const lip = Math.exp(-Math.pow((f.a - Math.PI*0.5)/0.95, 2))*1.0 + 0.25; // more prominent at the front
          const h = f.h * (f.front ? 1.0 : 0.65) * lip;
          if (h < 5) continue;
          const tipX = bx + Math.cos(f.a)*18 + f.curve, tipY = by - h;
          const c1 = [bx + Math.cos(f.a)*6, by - h*0.45], c2 = [bx + Math.cos(f.a)*12 + f.curve*0.6, by - h*0.82];
          const pts=[]; const ws=[];
          for(let j=0;j<=12;j++){ const u=j/12; pts.push(bez([bx,by], c1, c2, [tipX,tipY], u)); ws.push(f.w * Math.pow(1-u, 0.55) + 3.5); }
          ribbon(ctx, pts, ws);
          ctx.fillStyle = f.front ? 'rgba(14,11,9,0.92)' : 'rgba(22,18,15,0.62)'; ctx.fill();
          // droplet bead at tip
          ctx.beginPath(); ctx.arc(tipX, tipY, ws[12]*0.62+2, 0, TAU); ctx.fill();
          if (f.front){
            ctx.strokeStyle='rgba(255,246,226,0.55)'; ctx.lineWidth=2.0; ctx.lineCap='round';
            ctx.beginPath(); ctx.moveTo(pts[3][0]-ws[3]*0.20, pts[3][1]); ctx.quadraticCurveTo(c2[0]-ws[6]*0.22, c2[1], pts[9][0]-ws[9]*0.12, pts[9][1]); ctx.stroke();
            ctx.fillStyle='rgba(246,208,132,0.42)'; ctx.beginPath(); ctx.arc(pts[8][0]+ws[8]*0.2, pts[8][1]+2, 2.4, 0, TAU); ctx.fill();
          }
        }
      }
      // flying droplets
      if (age < 0.95){
        const k = age / 0.95;
        const R = rng(8821);
        const g = 980;
        const n = 46;
        for (let i=0;i<n;i++){
          const a = -Math.PI*0.5 + (R()-0.5) * Math.PI*1.15;
          const sp = 180 + R()*760;
          const vx = Math.cos(a)*sp*1.15, vy = Math.sin(a)*sp*1.05;
          const life = 0.42 + R()*0.48;
          const ag = age;
          const x = HX + vx*ag, y = HY - 8 + vy*ag + 0.5*g*ag*ag;
          if (y > HY + 55 && ag > 0.2) continue;
          const fade = clamp(1 - ag/life, 0, 1); if (fade <= 0.02) continue;
          const rr = (4.0 + Math.pow(R(),2.0)*14) * (1 - 0.15*ag);
          const vx2 = vx, vy2 = vy + g*ag; const ang = Math.atan2(vy2, vx2);
          const stretch = 1 + Math.min(1.0, Math.hypot(vx2,vy2)/700)*0.8;
          ctx.save(); ctx.translate(x, y); ctx.rotate(ang); ctx.globalAlpha = fade * 0.92;
          ctx.fillStyle = '#0e0b09';
          ctx.beginPath(); ctx.ellipse(0,0, rr*stretch, rr*0.82, 0, 0, TAU); ctx.fill();
          if (rr > 5.0){
            ctx.fillStyle='rgba(255,248,235,0.62)'; ctx.beginPath(); ctx.ellipse(-rr*0.28, -rr*0.28, rr*0.34, rr*0.20, -0.5, 0, TAU); ctx.fill();
            ctx.fillStyle='rgba(236,194,112,0.35)'; ctx.beginPath(); ctx.ellipse(rr*0.34, rr*0.20, rr*0.25, rr*0.16, 0.3, 0, TAU); ctx.fill();
          }
          ctx.restore();
        }
      }
    }
  }

  // ============================================================
  // soft fog banks / mist overlays
  // ============================================================
  function drawFogBank(ctx, x0, x1, y0, y1, alpha, time, seed=1, count=16, opts={}){
    if (alpha <= 0.005) return;
    const R = rng(seed*131+7);
    ctx.save();
    ctx.globalAlpha *= 1;
    for (let i=0;i<count;i++){
      const x = lerp(x0, x1, R()) + Math.sin(time*0.35 + i*1.7) * (x1-x0)*0.035;
      const y = lerp(y0, y1, R());
      const rx = (x1-x0) * (0.16 + R()*0.15), ry = (y1-y0) * (0.30 + R()*0.32) + 30;
      const a = alpha * (0.30 + R()*0.32);
      ctx.save(); ctx.translate(x,y); ctx.scale(1, ry/rx);
      const g = ctx.createRadialGradient(0,0,0,0,0,rx);
      g.addColorStop(0, `rgba(247,243,234,${a})`);
      g.addColorStop(0.52, `rgba(245,241,232,${a*0.68})`);
      g.addColorStop(0.82, `rgba(229,226,219,${a*0.25})`);
      g.addColorStop(1, 'rgba(228,226,220,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0,0,rx,0,TAU); ctx.fill();
      ctx.restore();
    }
    // a few cooler grey underbellies
    for (let i=0;i<Math.floor(count*0.4);i++){
      const x = lerp(x0, x1, R()), y = lerp(y0, y1, R()) + (y1-y0)*0.18;
      const rx = (x1-x0)*(0.10 + R()*0.10), ry = (y1-y0)*(0.16+R()*0.16)+20;
      ctx.save(); ctx.translate(x,y); ctx.scale(1, ry/rx);
      const g = ctx.createRadialGradient(0,0,0,0,0,rx);
      g.addColorStop(0, `rgba(196,197,195,${alpha*0.20})`);
      g.addColorStop(0.6, `rgba(200,200,196,${alpha*0.10})`);
      g.addColorStop(1, 'rgba(200,200,196,0)');
      ctx.fillStyle=g; ctx.beginPath(); ctx.arc(0,0,rx,0,TAU); ctx.fill(); ctx.restore();
    }
    ctx.restore();
  }

  function drawRoarShock(ctx, x, y, age, strength=1){
    if (age < 0 || age > 0.95 * strength) return;
    const k = age / (0.95*strength);
    ctx.save();
    ctx.translate(x,y);
    // concentric ink shockwave rings
    for(let j=0;j<4;j++){
      const aj = age - j*0.055; if (aj <= 0) continue;
      const kj = aj / (0.95*strength); if (kj >= 1) continue;
      const rx = 90 + 980 * Math.pow(kj, 0.72) * (0.78 + 0.10*j), ry = rx * (0.50 + 0.03*j);
      const a = Math.pow(1-kj, 1.0) * (0.42 - 0.06*j) * strength;
      const Rn = rng(310+j*17);
      // ring broken into brush arcs
      const arcs = 7;
      for(let s=0;s<arcs;s++){
        const a0 = s/arcs*TAU + Rn()*0.5, a1 = a0 + (0.50 + Rn()*0.34);
        ctx.strokeStyle = `rgba(22,18,15,${a*(0.6+Rn()*0.5)})`;
        ctx.lineWidth = (7 + 16*(1-kj)) * (0.6+Rn()*0.6);
        ctx.lineCap='round';
        ctx.beginPath(); ctx.ellipse(0,0, rx, ry, 0, a0, a1); ctx.stroke();
      }
    }
    // ink spray flecks flying outward
    const R = rng(9241);
    for(let i=0;i<70;i++){
      const a = R()*TAU, sp = 0.25 + R()*0.8;
      const d = 100 + Math.pow(k, 0.75) * sp * 1250;
      const px = Math.cos(a)*d, py = Math.sin(a)*d*0.58;
      const rr = (1.5 + Math.pow(R(),2)*8) * (1-kjSafe(k));
      ctx.fillStyle = `rgba(18,15,12,${(1-k)*0.6})`;
      ctx.beginPath(); ctx.arc(px, py, Math.max(0.5, rr), 0, TAU); ctx.fill();
    }
    // gold spark streaks
    ctx.globalCompositeOperation='lighter';
    for(let i=0;i<28;i++){
      const a = R()*TAU, sp=0.35+R()*0.65;
      const d = 140 + Math.pow(k,0.8)*sp*1050;
      const px=Math.cos(a)*d, py=Math.sin(a)*d*0.55;
      const rr=2+R()*5;
      const g=radGrad(ctx, px,py,0,rr*3, [[0,`rgba(255,224,150,${0.55*(1-k)})`],[1,'rgba(255,224,150,0)']]);
      ctx.fillStyle=g; ctx.beginPath(); ctx.arc(px,py,rr*3,0,TAU); ctx.fill();
    }
    ctx.restore();
  }
  function kjSafe(k){ return clamp(k,0,1); }

  function drawSpeedLines(ctx, t, alpha, dir=0.85){
    if (alpha <= 0.01) return;
    const R = rng(Math.floor(t*60)*17 + 3);
    ctx.save();
    ctx.globalAlpha *= alpha;
    for(let i=0;i<46;i++){
      const X = -200 + R()*2320, Y = -100 + R()*1280;
      const L = 120 + R()*620, w = 1.2 + R()*5.5;
      const gold = R()<0.32;
      const a = 0.05 + R()*0.22;
      ctx.strokeStyle = gold ? `rgba(240,204,132,${a*1.25})` : `rgba(18,15,13,${a})`;
      ctx.lineWidth = w; ctx.lineCap='round';
      const dx = Math.cos(dir)*L, dy = Math.sin(dir)*L;
      ctx.beginPath(); ctx.moveTo(X, Y);
      ctx.quadraticCurveTo(X+dx*0.5 + (R()-0.5)*40, Y+dy*0.5 + (R()-0.5)*40, X+dx, Y+dy); ctx.stroke();
    }
    ctx.restore();
  }

  function drawDustMotes(ctx, t, time, alpha=1, cx=960, cy=545, radius=360, count=60, seed=404){
    if (alpha <= 0.005) return;
    const R = rng(seed);
    ctx.save();
    for(let i=0;i<count;i++){
      const a = R()*TAU, rr = Math.sqrt(R())*radius;
      const bx = cx + Math.cos(a)*rr, by = cy + Math.sin(a)*rr*0.82;
      const ph = R()*TAU, sp = 0.25 + R()*0.6;
      const x = bx + Math.sin(time*0.35*sp + ph)*16;
      const y = by + Math.cos(time*0.28*sp + ph*1.3)*11 - ((time*6*sp + R()*50) % 24) + 12;
      const rad = 0.7 + Math.pow(R(), 2.5)*3.2;
      const tw = 0.35 + 0.45*Math.abs(Math.sin(time*0.8 + ph*3));
      if (R() < 0.15){
        ctx.fillStyle = `rgba(212,170,96,${0.35*alpha*tw})`;
      } else {
        ctx.fillStyle = `rgba(16,13,11,${0.50*alpha*tw})`;
      }
      ctx.beginPath(); ctx.ellipse(x, y, rad, rad*(0.6+R()*0.5), R()*3.14, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }

  // ============================================================
  // spline track for choreography
  // ============================================================
  function makeTrack(points, sub=36){
    const dense = catmullRom(points, sub);
    const cum=[0];
    for(let i=1;i<dense.length;i++) cum.push(cum[i-1]+Math.hypot(dense[i][0]-dense[i-1][0], dense[i][1]-dense[i-1][1]));
    const L=cum[cum.length-1];
    const at = (s)=>{
      s = clamp(s, 0, L);
      let lo=0, hi=cum.length-1;
      while(hi-lo>1){ const mid=(lo+hi)>>1; if(cum[mid] <= s) lo=mid; else hi=mid; }
      const seg=cum[hi]-cum[lo]||1, u=(s-cum[lo])/seg;
      const x=lerp(dense[lo][0], dense[hi][0], u), y=lerp(dense[lo][1], dense[hi][1], u);
      let tx=dense[hi][0]-dense[lo][0], ty=dense[hi][1]-dense[lo][1]; const l=Math.hypot(tx,ty)||1; tx/=l; ty/=l;
      return {x,y,tx,ty,angle:Math.atan2(ty,tx), s};
    };
    const sNear=(x,y)=>{ let best=0, bd=1e18; for(let i=0;i<dense.length;i++){ const d=(dense[i][0]-x)**2 + (dense[i][1]-y)**2; if(d<bd){bd=d;best=cum[i];} } return best; };
    return {at, sNear, L, dense};
  }
  // extract control points from a track for a slithering body behind the head
  function trackBody(track, sHead, bodyLen, t, opts={}){
    const n=opts.n || 13; const S=opts.S||160; const amp=opts.amp===undefined ? S*0.12 : opts.amp;
    const k=opts.k===undefined ? 0.022 : opts.k; const omega=opts.omega===undefined ? 3.4 : opts.omega;
    const pts=[];
    for(let i=0;i<n;i++){
      const u=i/(n-1);
      const s=sHead - bodyLen*u;
      let fr=track.at(s);
      // extend beyond ends along tangent
      if(s < 0){ fr = track.at(0); fr = {x:fr.x + fr.tx*s, y:fr.y + fr.ty*s, tx:fr.tx, ty:fr.ty, nx:-fr.ty, ny:fr.tx}; }
      else if(s > track.L){ fr = track.at(track.L); const ds=s-track.L; fr = {x:fr.x + fr.tx*ds, y:fr.y + fr.ty*ds, tx:fr.tx, ty:fr.ty, nx:-fr.ty, ny:fr.tx}; }
      const env = opts.env ? opts.env(u) : smooth(clamp(u/0.22));
      const off = amp * Math.sin(s*k - t*omega + (opts.phase||0)) * env;
      pts.push([fr.x + (-fr.ty)*off, fr.y + fr.tx*off]);
    }
    return pts;
  }

  // ============================================================
  // final ink ring (brush circle)
  // ============================================================
  const RING = {cx:960, cy:536, R:234, a0:3.85, sweep:TAU+0.20, W:60};
  function ringRadius(th){
    return RING.R + 5.0*Math.sin(3*th+0.6) + 2.8*Math.sin(7*th+1.4) + 2.0*Math.sin(11*th+0.2);
  }
  function ringWidth(u){
    const start = 0.72 + 0.28*smooth(clamp(u/0.055));
    const body = 0.90 + 0.16*Math.sin(TAU*(u*1.35)+0.5) + 0.06*Math.sin(TAU*u*3.1+1.2);
    const tail = 1.0 - 0.34*smooth(clamp((u-0.80)/0.20));
    return RING.W * start * body * tail;
  }
  function randomWidth(u){ return 1.0 + 0.05*Math.sin(u*33.0+1.2) + 0.035*Math.sin(u*71.0+0.4); }
  function ringFrame(th, u){
    const r = ringRadius(th), cx=RING.cx, cy=RING.cy;
    const x = cx + Math.cos(th)*r, y = cy + Math.sin(th)*r;
    // tangent for increasing theta
    const dr = 5.0*3*Math.cos(3*th+0.6) + 2.8*7*Math.cos(7*th+1.4) + 2.0*11*Math.cos(11*th+0.2);
    const tx = -Math.sin(th)*r + Math.cos(th)*dr, ty = Math.cos(th)*r + Math.sin(th)*dr;
    const l = Math.hypot(tx,ty)||1;
    const ttx=tx/l, tty=ty/l;
    // normal pointing outward
    return {x,y,tx:ttx,ty:tty,nx:Math.cos(th),ny:Math.sin(th),r};
  }
  function ringArcPath(ctx, u0, u1, widthFn, expand=0, n=150){
    if(u1 <= u0) return false;
    const a0 = RING.a0 + u0*RING.sweep, a1 = RING.a0 + u1*RING.sweep;
    const N = Math.max(3, Math.ceil(n*(u1-u0))+2);
    const L=[], Rr=[];
    for(let i=0;i<=N;i++){
      const u=lerp(u0,u1,i/N), th=RING.a0+u*RING.sweep, fr=ringFrame(th,u);
      const w=(widthFn?widthFn(u):ringWidth(u)) + expand;
      L.push([fr.x - fr.nx*w*0.5, fr.y - fr.ny*w*0.5]);
      Rr.push([fr.x + fr.nx*w*0.5, fr.y + fr.ny*w*0.5]);
    }
    ctx.beginPath(); ctx.moveTo(L[0][0], L[0][1]);
    for(let i=1;i<L.length;i++) ctx.lineTo(L[i][0], L[i][1]);
    for(let i=Rr.length-1;i>=0;i--) ctx.lineTo(Rr[i][0], Rr[i][1]);
    ctx.closePath();
    return true;
  }

  // draw the large brush ensō with dry-brush tail, ink bleed, splatters
  function drawInkRing(ctx, progress, opts={}){
    const prog = clamp(progress, 0, 1);
    if (prog <= 0.002) return;
    const full = prog >= 0.999;
    ctx.save();

    // --- wet halo underneath ---
    if (ringArcPath(ctx, 0, Math.min(prog, 0.97), ringWidth, 24)){ ctx.fillStyle='rgba(28,23,18,0.05)'; ctx.fill(); }
    if (ringArcPath(ctx, 0, Math.min(prog, 0.97), ringWidth, 11)){ ctx.fillStyle='rgba(28,23,18,0.075)'; ctx.fill(); }

    // --- main solid ink body ---
    const baseEnd = Math.min(prog, 0.885);
    if (baseEnd > 0.001){
      if (ringArcPath(ctx, 0, baseEnd, ringWidth, 0, 220)){ ctx.fillStyle='rgba(19,15,12,0.955)'; ctx.fill(); }
      // pooled dark core
      if (ringArcPath(ctx, 0, baseEnd, (u)=>{ const th=RING.a0+u*RING.sweep; const f=ringFrame(th,u); return randomWidth(u)*0.70; }, 0, 200)){
        ctx.fillStyle='rgba(8,7,6,0.32)'; ctx.fill();
      }
      // warm dry sheen along the upper side (subtle tonal variation)
      if (ringArcPath(ctx, 0, baseEnd, (u)=>ringWidth(u)*0.24, 0, 200)){
        ctx.save(); ctx.translate(-3,-2); ctx.fillStyle='rgba(84,64,42,0.12)'; ctx.fill(); ctx.restore();
      }
    }

    // --- split-brush (飞白) tail: bristle bands begin to separate after u~0.80 ---
    if (prog > 0.785){
      const bandCount = 21;
      ctx.save();
      for (let b=0;b<bandCount;b++){
        const tB = -1 + 2*(b/(bandCount-1));
        const hb = hash(b*3.71+1.3), hb2 = hash(b*8.11+4.7);
        const endU = full ? clamp(1.0 - 0.205*Math.pow(hb2, 1.55) * (0.34 + 0.66*Math.abs(tB)), 0.80, 1.0) : 1.0;
        const startU = 0.792 - 0.022*hb;
        const u0=startU, u1=Math.min(prog, endU);
        if (u1 <= u0 + 0.002) continue;
        const N = Math.max(4, Math.ceil(120*(u1-u0)));
        const pts=[], ws=[];
        for(let i=0;i<=N;i++){
          const u=lerp(u0,u1,i/N), th=RING.a0+u*RING.sweep, fr=ringFrame(th,u);
          const w=ringWidth(u);
          const off=tB*(w*0.5-2.0);
          pts.push([fr.x+fr.nx*off, fr.y+fr.ny*off]);
          const taper = full ? smooth(clamp((endU-u)/0.035)) : 1;
          ws.push(Math.max(0.35, w*0.125*(0.62+0.38*hash(b*1.7))* (0.28+0.72*taper)));
        }
        ribbon(ctx, pts, ws);
        const a=0.58+0.34*hb;
        ctx.fillStyle = hb>0.74 ? `rgba(38,29,19,${a})` : `rgba(${15+Math.round(8*hash(b*2.3))},${12+Math.round(6*hash(b*2.3))},${10+Math.round(4*hash(b*2.3))},${a})`;
        ctx.fill();
      }
      ctx.restore();
    }

    // --- dry-brush erasure (destination-out) inside the stroke, heavier toward the tail ---
    ctx.save();
    const clipProg = Math.min(prog, 1.0);
    if (ringArcPath(ctx, 0, clipProg, (u)=>ringWidth(u)*1.015, 0, 220)) ctx.clip();
    ctx.globalCompositeOperation = 'destination-out';
    {
      const R = rng(4421);
      for(let i=0;i<34;i++){
        const inTail = i < 24;
        const uu = inTail ? lerp(0.80, 0.998, Math.pow(R(),0.8)) : Math.pow(R(),1.4)*0.78;
        const th = RING.a0 + uu*RING.sweep, fr=ringFrame(th,uu), w=ringWidth(uu);
        const off = (R()*2-1) * (w*0.5 - 2.0);
        const arc = (inTail ? 0.035 + R()*0.14 : 0.012 + R()*0.045) * RING.sweep;
        const rr = fr.r + off;
        ctx.strokeStyle = `rgba(0,0,0,${(inTail?0.12:0.05) + R()*0.11})`;
        ctx.lineWidth = 0.9 + R()*R()*(inTail?5.5:3.2);
        ctx.lineCap='round';
        ctx.beginPath(); ctx.arc(RING.cx, RING.cy, Math.abs(rr), th, th+arc); ctx.stroke();
      }
      for(let i=0;i<60;i++){
        const u=R()*0.98, th=RING.a0+u*RING.sweep, fr=ringFrame(th,u), w=ringWidth(u);
        const off=(R()*2-1)*(w*0.5-1.5), rr=fr.r+off;
        const edge = Math.abs(off)/(w*0.5);
        if (edge < 0.55 && R() < 0.65) continue;
        const a0=th, a1=th+0.003+R()*0.013;
        ctx.strokeStyle=`rgba(0,0,0,${0.05+R()*0.12})`; ctx.lineWidth=0.6+R()*1.6; ctx.lineCap='round';
        ctx.beginPath(); ctx.arc(RING.cx, RING.cy, Math.abs(rr), a0, a1); ctx.stroke();
      }
    }
    ctx.restore();

    // --- brush landing press at the start ---
    if (prog > 0.006){
      const th0=RING.a0, u0=0.012;
      const fr = ringFrame(th0, u0);
      const w = ringWidth(0.02);
      const tang = Math.atan2(fr.ty, fr.tx);
      ctx.save();
      ctx.translate(fr.x - fr.tx*2, fr.y - fr.ty*2); ctx.rotate(tang);
      // irregular landing blob
      ctx.beginPath();
      for(let i=0;i<14;i++){
        const a=i/14*TAU, rad = (i%2===0 ? 1.0 : 0.88) * (0.36 + 0.05*hash(i+3));
        const px=Math.cos(a)*w*rad, py=Math.sin(a)*w*rad*1.18;
        if(i===0) ctx.moveTo(px,py); else ctx.lineTo(px,py);
      }
      ctx.closePath(); ctx.fillStyle='rgba(18,14,11,0.93)'; ctx.fill();
      // bristle streaks pressing forward
      ctx.strokeStyle='rgba(18,14,11,0.82)'; ctx.lineCap='round';
      for(let i=0;i<11;i++){
        const off=(i-5)*w*0.078 + (hash(i+8)-0.5)*2;
        const len=22 + 62*hash(i*2.2+1) + (i%3)*12;
        ctx.lineWidth=2.4+2.6*hash(i+7);
        ctx.beginPath(); ctx.moveTo(-10, off);
        ctx.quadraticCurveTo(len*0.35, off + (hash(i+2)-0.5)*4, len, off + (hash(i+4)-0.5)*5); ctx.stroke();
      }
      ctx.restore();
    }

    // --- ink splatters around the circle (appear as the ring completes) ---
    if (prog > 0.45){
      const sAlpha = smooth(clamp((prog-0.45)/0.45));
      const R = rng(8807);
      for(let i=0;i<80;i++){
        const a = R()*TAU, rr = 1.08 + Math.pow(R(),2.0)*0.34;
        const x = RING.cx + Math.cos(a)*RING.R*rr, y = RING.cy + Math.sin(a)*RING.R*rr*0.98;
        const rad = (0.8 + Math.pow(R(),3.0)*6.8) * (0.8 + 0.3*R());
        const al = sAlpha * (0.25 + R()*0.62);
        ctx.fillStyle = `rgba(18,15,12,${al})`;
        ctx.beginPath(); ctx.ellipse(x, y, rad, rad*(0.55+R()*0.6), R()*3.14, 0, TAU); ctx.fill();
      }
      ctx.save(); ctx.globalCompositeOperation='lighter';
      for(let i=0;i<16;i++){
        const a=R()*TAU, rr=1.06+R()*0.26;
        const x=RING.cx+Math.cos(a)*RING.R*rr, y=RING.cy+Math.sin(a)*RING.R*rr;
        const rad=1.2+R()*2.4;
        ctx.fillStyle=`rgba(226,180,98,${sAlpha*(0.25+R()*0.35)})`;
        ctx.beginPath(); ctx.arc(x,y,rad,0,TAU); ctx.fill();
      }
      ctx.restore();
    }
    ctx.restore();
  }

  // ============================================================
  // calligraphy: Ma Shan Zheng glyphs revealed along stroke paths
  // ============================================================
  const CHAR_INFO = {
    '墨': { cx:957, cy:451, em:168,
      strokes: [
        [[250,105],[262,170],[282,238],[303,268]],
        [[238,103],[342,95],[478,92],[458,168],[424,210]],
        [[288,155],[318,188]],
        [[345,96],[350,180],[360,262]],
        [[400,138],[432,188]],
        [[255,326],[350,310],[468,296]],
        [[150,442],[192,402]],
        [[262,390],[326,433]],
        [[366,390],[412,432]],
        [[480,398],[550,438]],
        [[250,470],[402,464]],
        [[360,424],[350,500],[332,566]],
        [[198,600],[348,572],[508,558]]
      ]
    },
    '龙': { cx:961, cy:631, em:168,
      strokes: [
        [[188,256],[300,238],[470,238]],
        [[312,140],[280,262],[230,404],[160,522],[112,585]],
        [[350,312],[336,392],[340,472],[380,548],[466,584],[562,572],[604,520],[606,458]],
        [[345,465],[408,342]],
        [[420,140],[448,176]]
      ]
    }
  };
  let GLYPHS=null;
  function initGlyphs(){
    GLYPHS={};
    for (const ch of ['墨','龙']){
      const cv=document.createElement('canvas'); cv.width=700; cv.height=700;
      const c=cv.getContext('2d');
      c.font='600px "Ma Shan Zheng"';
      c.textAlign='left'; c.textBaseline='alphabetic';
      const m=c.measureText(ch);
      const w=(m.actualBoundingBoxLeft||0)+(m.actualBoundingBoxRight||0);
      const h=(m.actualBoundingBoxAscent||0)+(m.actualBoundingBoxDescent||0);
      const x = 350 - ((m.actualBoundingBoxRight||w/2) - (m.actualBoundingBoxLeft||w/2))/2;
      const y = 350 - ((m.actualBoundingBoxDescent||h/2) - (m.actualBoundingBoxAscent||h/2))/2;
      // paper-soft wet halo then crisp ink
      c.fillStyle='rgba(16,13,11,0.28)';
      c.filter='blur(7px)'; c.fillText(ch, x, y); c.filter='none';
      const g=c.createLinearGradient(0, 70, 0, 640);
      g.addColorStop(0,'#2a231c'); g.addColorStop(0.38,'#18130f'); g.addColorStop(0.78,'#0f0c0a'); g.addColorStop(1,'#090705');
      c.fillStyle=g; c.fillText(ch, x, y);
      // dry-brush feel inside the glyph
      c.globalCompositeOperation='destination-out';
      const R=rng(ch==='墨'?61:83);
      for(let i=0;i<20;i++){
        const px=120+R()*470, py=80+R()*560, l=30+R()*150, ang=-0.9+R()*1.8;
        c.strokeStyle=`rgba(0,0,0,${0.07+R()*0.16})`; c.lineWidth=2+R()*10; c.lineCap='round';
        c.beginPath(); c.moveTo(px,py); c.quadraticCurveTo(px+Math.cos(ang)*l*0.5+(R()-0.5)*20, py+Math.sin(ang)*l*0.5+(R()-0.5)*20, px+Math.cos(ang)*l, py+Math.sin(ang)*l); c.stroke();
      }
      c.globalCompositeOperation='source-over';
      GLYPHS[ch]=cv;
    }
  }
  function brushMaskPath(ch, progress, radiusPx){
    const info=CHAR_INFO[ch];
    const p=clamp(progress,0,1);
    const strokes=info.strokes;
    const lens=[]; let total=0;
    for (const st of strokes){
      let len=0; for(let i=1;i<st.length;i++) len += Math.hypot(st[i][0]-st[i-1][0], st[i][1]-st[i-1][1]);
      lens.push(len); total += len;
    }
    let remain = p*total;
    const K = info.em/600;
    const toX=(px)=> info.cx + (px-350)*K, toY=(py)=> info.cy + (py-350)*K;
    const r = radiusPx * K;
    const path = new Path2D();
    const addCircle=(px,py)=>{ path.moveTo(toX(px)+r, toY(py)); path.arc(toX(px), toY(py), r, 0, TAU); };
    for(let si=0; si<strokes.length; si++){
      if (remain <= 0) break;
      const st=strokes[si]; const len=lens[si];
      const take = Math.min(remain, len);
      const endFrac = len>0 ? take/len : 0;
      // walk the stroke adding circles up to endFrac
      for(let k=0;k<st.length-1;k++){
        const a=st[k], b=st[k+1]; const seg=Math.hypot(b[0]-a[0], b[1]-a[1]);
        const segStart = (()=>{ let acc=0; for(let q=0;q<k;q++) acc+=Math.hypot(st[q+1][0]-st[q][0], st[q+1][1]-st[q][1]); return acc; })();
        const segEnd = segStart + seg;
        if (segEnd/len > endFrac + 1e-9){
          const part = clamp((endFrac*len - segStart)/seg, 0, 1);
          if (part > 0){
            const steps = Math.max(1, Math.ceil(part*seg/(r/K*0.42)));
            for(let j=0;j<=steps;j++){ const u=part*j/steps; addCircle(lerp(a[0],b[0],u), lerp(a[1],b[1],u)); }
          }
          break;
        } else {
          const steps = Math.max(1, Math.ceil(seg/(r/K*0.42)));
          for(let j=0;j<=steps;j++){ const u=j/steps; addCircle(lerp(a[0],b[0],u), lerp(a[1],b[1],u)); }
        }
      }
      remain -= take;
    }
    return path;
  }
  function drawBrushChar(ctx, ch, progress, time){
    const info=CHAR_INFO[ch];
    if (progress <= 0.001) return;
    const img=GLYPHS[ch]; const K=info.em/600;
    const p=clamp(progress,0,1);
    const full = p >= 0.995;
    const radius700 = 37 + 2.5*Math.sin(time*9 + (ch==='墨'?0:1.7));
    ctx.save();
    if (!full){
      const mask = brushMaskPath(ch, p, radius700);
      ctx.clip(mask);
    }
    // soft wet bleed under the sharp glyph
    const dw=700*K, dh=700*K, dx=info.cx-350*K, dy=info.cy-350*K;
    ctx.save(); ctx.globalAlpha *= 0.28;
    ctx.drawImage(img, dx-3, dy-2, dw+6, dh+6);
    ctx.restore();
    // main ink
    ctx.save(); ctx.globalAlpha *= 0.975;
    ctx.drawImage(img, dx, dy, dw, dh);
    ctx.restore();
    // feibai: dry-brush erasures across the glyph (only inside current clip)
    if (p > 0.12){
      ctx.save();
      ctx.globalCompositeOperation='destination-out';
      const R=rng(ch==='墨'?101:131);
      const count = ch==='墨'?12:8;
      for(let i=0;i<count;i++){
        const px=dx + (0.18+R()*0.64)*dw, py=dy + (0.14+R()*0.74)*dh;
        const l=(0.15+R()*0.34)*dw, ang=-0.85+R()*1.7;
        ctx.strokeStyle=`rgba(0,0,0,${(0.10+R()*0.15)*(0.6+0.4*p)})`;
        ctx.lineWidth=(2.0+R()*5.5)*K*1.6; ctx.lineCap='round';
        ctx.beginPath(); ctx.moveTo(px,py); ctx.quadraticCurveTo(px+Math.cos(ang)*l*0.5+(R()-0.5)*10*K*2, py+Math.sin(ang)*l*0.5+(R()-0.5)*10*K*2, px+Math.cos(ang)*l, py+Math.sin(ang)*l); ctx.stroke();
      }
      ctx.restore();
    }
    // tiny wet ink flecks around the freshly written part
    if (!full){
      const R=rng(ch==='墨'?151:171);
      for(let i=0;i<7;i++){
        const px=dx + (0.12+R()*0.76)*dw, py=dy + (0.12+R()*0.76)*dh;
        ctx.fillStyle=`rgba(18,14,11,${0.10+R()*0.25})`;
        ctx.beginPath(); ctx.arc(px,py,(1.0+R()*2.4)*K*1.5,0,TAU); ctx.fill();
      }
    }
    ctx.restore();
  }
  function drawCalligraphy(ctx, pMo, pLong, time){
    if (pMo > 0.001){
      // character 墨
      drawBrushChar(ctx, '墨', pMo, time);
    }
    if (pLong > 0.001){
      drawBrushChar(ctx, '龙', pLong, time + 2.0);
    }
  }

  // ============================================================
  // cinnabar seal
  // ============================================================
  const SEAL = { cx:1121, cy:646, size:86 };
  function drawSeal(ctx, t, time){
    // t is local press progress 0..1; 0 = hidden, 1 = stamped
    if (t <= 0.001) return;
    const press = clamp(t,0,1);
    const drop = (1-smooth(clamp(press/0.72)))*34;
    const sc = 1.22 - 0.22*smooth(clamp(press/0.72));
    const after = smooth(clamp((press-0.72)/0.28));
    const squash = 1 - 0.035*Math.sin(clamp((press-0.62)/0.38)*Math.PI);
    const alpha = smooth(clamp(press/0.35));
    const S = SEAL.size;
    ctx.save();
    ctx.translate(SEAL.cx, SEAL.cy - drop);
    ctx.rotate(-0.018);
    ctx.scale(sc, sc*squash);
    ctx.globalAlpha *= alpha;
    // soft cinnabar bleed halo
    ctx.save(); ctx.globalCompositeOperation='multiply';
    ctx.fillStyle='rgba(147,42,25,0.16)';
    roundRect(ctx, -S*0.56, -S*0.56, S*1.12, S*1.12, 12); ctx.fill();
    ctx.restore();
    // seal base (rough edges via layered squares)
    const R = rng(713);
    for(let lay=0; lay<3; lay++){
      const inset = lay*1.1;
      roundRect(ctx, -S/2+inset, -S/2+inset, S-inset*2, S-inset*2, 7-lay*1.2);
      const g = ctx.createLinearGradient(-S/2,-S/2,S/2,S/2);
      g.addColorStop(0, lay===0?'#b53522':'#a92d1c'); g.addColorStop(0.5, '#b03320'); g.addColorStop(1, '#932417');
      ctx.fillStyle=g; ctx.fill();
    }
    // keep everything inside the seal square
    ctx.save();
    roundRect(ctx, -S/2, -S/2, S, S, 6); ctx.clip();
    // uneven stamped ink density: pale worn patches (composite destination-out)
    ctx.globalCompositeOperation='destination-out';
    for(let i=0;i<26;i++){
      const x=(R()-0.5)*S, y=(R()-0.5)*S, rx=2+R()*10, ry=1+R()*5;
      ctx.fillStyle=`rgba(0,0,0,${0.05+R()*0.13})`;
      ctx.beginPath(); ctx.ellipse(x,y,rx,ry,R()*3.14,0,TAU); ctx.fill();
    }
    // carved border
    ctx.strokeStyle='rgba(0,0,0,0.92)'; ctx.lineWidth=2.3;
    roundRect(ctx, -S/2+5.5, -S/2+5.5, S-11, S-11, 4); ctx.stroke();
    // carved characters (white-on-red intaglio)
    ctx.font = `${Math.round(S*0.42)}px "JFZSKSealScript", "Noto Serif SC", serif`;
    ctx.textAlign='center'; ctx.textBaseline='middle';
    ctx.fillStyle='rgba(0,0,0,1)';
    const fs = S*0.42;
    ctx.fillText('墨', 0, -fs*0.52 + 1.5);
    ctx.fillText('龙', 0,  fs*0.52 + 1.5);
    // slightly fuller carved strokes, like a chipped stone seal
    ctx.strokeStyle='rgba(0,0,0,0.96)'; ctx.lineWidth=1.05; ctx.lineJoin='round';
    ctx.strokeText('墨', 0, -fs*0.52 + 1.5);
    ctx.strokeText('龙', 0,  fs*0.52 + 1.5);
    // chipped edges / worn speckles
    for(let i=0;i<40;i++){
      const edge = Math.floor(R()*4);
      let x, y;
      if(edge===0){ x=(R()-0.5)*S; y=-S/2+1+R()*4; } else if(edge===1){ x=(R()-0.5)*S; y=S/2-1-R()*4; }
      else if(edge===2){ x=-S/2+1+R()*4; y=(R()-0.5)*S; } else { x=S/2-1-R()*4; y=(R()-0.5)*S; }
      ctx.fillStyle=`rgba(0,0,0,${0.15+R()*0.3})`;
      ctx.beginPath(); ctx.ellipse(x,y,1.5+R()*4.5,1.0+R()*2.5,R()*3.14,0,TAU); ctx.fill();
    }
    ctx.globalCompositeOperation='source-over';
    // warm wet ink rim highlight
    ctx.strokeStyle='rgba(255,170,130,0.20)'; ctx.lineWidth=1.2;
    roundRect(ctx, -S/2+1.2, -S/2+1.2, S-2.4, S-2.4, 6); ctx.stroke();
    ctx.restore(); // clip
    ctx.restore(); // seal transform
  }

  let debugDragon = false;

  async function init(W, H) { initHeadData(); if(!FMANE_BACK) initFrontData(); if (typeof document !== 'undefined' && document.fonts && document.fonts.check('600px "Ma Shan Zheng"')) { try { initGlyphs(); } catch(e) { console.warn('glyph init failed', e); } } }

  function debugHeadDraw(ctx, t){
    ctx.save();
    // draw at 4K-ish design scale
    ctx.translate(600, 690);
    ctx.rotate(-0.06);
    ctx.scale(500, 500);
    const mouth = 0.35 + 0.35*Math.sin(t*1.1);
    drawHead(ctx, t, { mouth, eyeGlow: 1.0, eyeOpen: 0.9, wind: 0.25*Math.sin(t*0.7), flowTime: t, flowSpeed: 1.0, goldLight: 0.9 });
    ctx.restore();
  }

  function draw(ctx, t, st, W, H) {
    const q = window.__mlQuery || {};
    if (q.dbg === 'head'){ debugHeadDraw(ctx, t); return; }
    if (q.dbg === 'body'){ debugBodyDraw(ctx, t); return; }
    if (q.dbg === 'front'){ debugFrontDraw(ctx, t); return; }
    if (q.dbg === 'final'){
      if (!GLYPHS) { try { initGlyphs(); } catch(e) { console.warn('glyph init', e); } }
      if (GLYPHS) drawInkRing(ctx, 1.0);
      if (GLYPHS) drawCalligraphy(ctx, 1.0, 1.0, st.time);
      drawSeal(ctx, 1.0, st.time);
      return;
    }
    if (q.dbg === 'drop'){ drawDropScene(ctx, t); return; }
    if (q.dbg === 'cranes'){
      const list=[[400,430,34,0.3],[520,395,26,1.3],[640,450,22,2.2],[730,380,16,3.0],[860,430,30,4.1]];
      for(const c of list) drawCrane(ctx, c[0], c[1], c[2], c[3]+t*3.0, 1.0);
      return;
    }
  }

  return {
    init, draw, drawHead, drawFrontalHead, drawDragon, drawScale, drawAntler, makeStrand, drawHair,
    buildBody, sampleFrame, makeTrack, trackBody, catmullRom,
    drawCrane, drawDropScene, drawFogBank, drawRoarShock, drawSpeedLines, drawDustMotes,
    drawInkRing, drawCalligraphy, drawSeal, initGlyphs, GLYPHS: ()=>GLYPHS, RING, SEAL, CHAR_INFO,
    _debug: { debugHeadDraw, debugFrontDraw, debugBodyDraw, initHeadData, initFrontData }
  };
})();
