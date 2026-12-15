// 《墨龙》 — WebGL2 compositor + offline export.
(() => {
  const T = window.MLTimeline;
  const SH = window.ML_SHADERS;
  let gl, glCanvas, fgCanvas, ctx, W = 1920, H = 1080, aspect = 16/9;
  let prog, uni = {}, layerTex, vao, staticTex = [];
  let postProg, postUni = {}, fbo, fboTex, fboW = 0, fboH = 0;
  let encoder = null, muxer = null, exp = null, currentT = 0, lastST = null;

  function log(...a){ console.log('[ML]', ...a); }

  function initGL(){
    glCanvas = document.getElementById('gl');
    fgCanvas = document.getElementById('fg');
    glCanvas.width = W; glCanvas.height = H;
    fgCanvas.width = W; fgCanvas.height = H;
    fgCanvas.style.width = W + 'px'; fgCanvas.style.height = H + 'px';
    glCanvas.style.width = W + 'px'; glCanvas.style.height = H + 'px';
    ctx = fgCanvas.getContext('2d', { alpha: true, willReadFrequently: false });
    if (!ctx) throw new Error('no 2d context');
    gl = glCanvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, preserveDrawingBuffer: true, powerPreference: 'high-performance', desynchronized: false });
    if (!gl) throw new Error('no webgl2');

    function compile(type, src){
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src); gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        const info = gl.getShaderInfoLog(sh);
        console.error('SHADER ERROR:\n' + info);
        throw new Error('shader compile failed: ' + info);
      }
      return sh;
    }
    const vs = compile(gl.VERTEX_SHADER, SH.VERT);
    const fs = compile(gl.FRAGMENT_SHADER, SH.FRAG);
    prog = gl.createProgram();
    gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const info = gl.getProgramInfoLog(prog);
      console.error('LINK ERROR:\n' + info);
      throw new Error('link failed: ' + info);
    }
    gl.useProgram(prog);
    const n = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++){
      const info = gl.getActiveUniform(prog, i);
      uni[info.name] = { loc: gl.getUniformLocation(prog, info.name), type: info.type };
    }
    log('uniforms:', Object.keys(uni).join(','));
    vao = gl.createVertexArray();
    gl.bindVertexArray(vao);

    layerTex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, layerTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);

    // painted landscape plates
    if (window.MLLandscape && window.MLLandscape.getLayers()){
      const layers = window.MLLandscape.getLayers();
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      layers.forEach((lay, i) => {
        const t = gl.createTexture();
        gl.activeTexture(gl.TEXTURE1 + i);
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, lay.canvas);
        gl.generateMipmap(gl.TEXTURE_2D);
        staticTex.push(t);
      });
      gl.activeTexture(gl.TEXTURE0);
      log('landscape plates uploaded', layers.map(l=>l.name+':'+l.canvas.width+'x'+l.canvas.height).join(', '));
    }
    // post-processing program + scene framebuffer for motion blur
    const pvs = compile(gl.VERTEX_SHADER, SH.VERT);
    const pfs = compile(gl.FRAGMENT_SHADER, SH.POST_FRAG);
    postProg = gl.createProgram();
    gl.attachShader(postProg, pvs); gl.attachShader(postProg, pfs); gl.linkProgram(postProg);
    if (!gl.getProgramParameter(postProg, gl.LINK_STATUS)) throw new Error('post link failed: ' + gl.getProgramInfoLog(postProg));
    const pn = gl.getProgramParameter(postProg, gl.ACTIVE_UNIFORMS);
    for (let i=0;i<pn;i++){ const info = gl.getActiveUniform(postProg, i); postUni[info.name] = { loc: gl.getUniformLocation(postProg, info.name), type: info.type }; }
    fboTex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE7);
    gl.bindTexture(gl.TEXTURE_2D, fboTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, fboTex, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('fbo incomplete');
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.activeTexture(gl.TEXTURE0);
    fboW = W; fboH = H;
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.viewport(0, 0, W, H);
  }

  function uploadLayer(){
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, layerTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, fgCanvas);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  function setU(name, ...vals){
    const ent = uni[name];
    if (!ent) return;
    const loc = ent.loc;
    if (ent.type === gl.INT || ent.type === gl.BOOL || ent.type === gl.SAMPLER_2D) { gl.uniform1i(loc, vals[0] | 0); return; }
    if (vals.length === 1) gl.uniform1f(loc, vals[0]);
    else if (vals.length === 2) gl.uniform2f(loc, vals[0], vals[1]);
    else if (vals.length === 3) gl.uniform3f(loc, vals[0], vals[1], vals[2]);
    else if (vals.length === 4) gl.uniform4f(loc, vals[0], vals[1], vals[2], vals[3]);
  }

  function renderAt(t, opts = {}){
    const st = T.state(t);
    lastST = st;
    currentT = t;
    // foreground canvas
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, W, H);
    const s = H / 1080;
    ctx.setTransform(s, 0, 0, s, 0, 0);
    ctx.save();
    T.drawForeground(ctx, st.time, st, W, H);
    ctx.restore();

    uploadLayer();

    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(0, 0, W, H);
    gl.useProgram(prog);
    gl.bindVertexArray(vao);
    gl.clearColor(0.0, 0.0, 0.0, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const A = W / H;
    setU('uRes', W, H); setU('uTime', st.time); setU('uAspect', A);
    setU('uCam', st.cam[0], st.cam[1], st.cam[2]);
    setU('uMount', st.mount);
    setU('uSun', st.sun[0], st.sun[1], st.sun[2], st.sun[3]);
    setU('uSunGlow', st.sunGlow);
    setU('uGenesis', st.genesis);
    setU('uCloud', st.cloud[0], st.cloud[1], st.cloud[2]);
    setU('uCloudFront', st.cloudFront);
    setU('uInkPlume', st.inkPlume[0], st.inkPlume[1], st.inkPlume[2], st.inkPlume[3]);
    setU('uInkPlume2', st.inkPlume2[0], st.inkPlume2[1], st.inkPlume2[2], st.inkPlume2[3]);
    setU('uDust', st.dust);
    setU('uLayer', 0);
    for (let i = 0; i < staticTex.length && i < 4; i++) setU('uL' + i, i + 1);
    if (window.MLLandscape) setU('uLTex', window.MLLandscape.TEX.uMin, window.MLLandscape.TEX.uMax, window.MLLandscape.TEX.vMin, window.MLLandscape.TEX.vMax);
    setU('uLayerGain', st.layerGain);
    setU('uShake', st.shake[0], st.shake[1]);
    setU('uFlash', st.flash);
    setU('uVignette', st.vignette);
    setU('uSceneDim', st.sceneDim);
    setU('uContrast', st.contrast);
    setU('uMistMul', st.mistMul === undefined ? 1.0 : st.mistMul);
    setU('uCloudMood', st.cloudMood === undefined ? 0.0 : st.cloudMood);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // ---- post pass (motion blur) to the default framebuffer ----
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
    gl.useProgram(postProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, fboTex);
    if (postUni.uTex) gl.uniform1i(postUni.uTex.loc, 0);
    const bd = st.blurDir || [0, 0];
    const zb = st.zoomBlur || 0;
    const bDir = opts.noBlur ? [0,0] : [bd[0] || 0, bd[1] || 0];
    const zBl = opts.noBlur ? 0 : (zb || 0);
    if (postUni.uBlurDir) gl.uniform2f(postUni.uBlurDir.loc, bDir[0], bDir[1]);
    if (postUni.uZoomBlur) gl.uniform1f(postUni.uZoomBlur.loc, zBl);
    if (postUni.uResY) gl.uniform1f(postUni.uResY.loc, H);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return st;
  }

  function snapshot(t, type = 'image/png', q = 0.94){
    renderAt(t);
    gl.finish();
    return glCanvas.toDataURL(type, q);
  }

  // ---------------- offline video export via WebCodecs ----------------
  async function beginExport(opts){
    const { width, height, total, fps, bitrate, codec, latency, keyInt } = opts;
    if (width !== W || height !== H) throw new Error('size mismatch');
    muxer = new Mp4Muxer.Muxer({
      target: new Mp4Muxer.ArrayBufferTarget(),
      video: { codec: 'avc', width, height, frameRate: fps },
      fastStart: 'in-memory',
      firstTimestampBehavior: 'offset'
    });
    exp = { total, fps, chunks: 0, bytes: 0, keys: 0, errors: [], codec: codec || 'avc1.640033', queueMax: 0 };
    encoder = new VideoEncoder({
      output: (chunk, meta) => {
        try {
          muxer.addVideoChunk(chunk, meta);
          exp.chunks++; exp.bytes += chunk.byteLength; if (chunk.type === 'key') exp.keys++;
        } catch (e) { exp.errors.push(String(e && e.message || e)); console.error('MUXERR', e); }
      },
      error: (e) => { exp.errors.push(String(e && e.message || e)); console.error('ENCERR', e); }
    });
    const cfg = { codec: exp.codec, width, height, bitrate, framerate: fps, hardwareAcceleration: 'prefer-hardware', latencyMode: latency || 'realtime', avc: { format: 'avc' } };
    const sup = await VideoEncoder.isConfigSupported(cfg);
    if (!sup.supported) { log('codec not supported', cfg); throw new Error('encoder config unsupported'); }
    encoder.configure(cfg);
    log('export begin', JSON.stringify({ width, height, total, fps, bitrate, codec: exp.codec, latency: cfg.latencyMode }));
    return true;
  }

  async function exportRange(start, end){
    if (!encoder) throw new Error('no export');
    const { fps, total } = exp;
    const kint = Math.round(fps * 2.5);
    for (let i = start; i < end; i++){
      const t = i / fps;
      renderAt(t);
      const frame = new VideoFrame(glCanvas, { timestamp: Math.round(i * 1e6 / fps), duration: Math.round(1e6 / fps) });
      encoder.encode(frame, { keyFrame: (i % kint) === 0 });
      frame.close();
      if (encoder.encodeQueueSize > 6) {
        // let the hardware encoder breathe
        while (encoder.encodeQueueSize > 3) await new Promise(r => setTimeout(r, 1));
      }
      exp.queueMax = Math.max(exp.queueMax, encoder.encodeQueueSize);
    }
    await encoder.flush();
    return { chunks: exp.chunks, bytes: exp.bytes, keys: exp.keys, errors: exp.errors.slice(-3), queueMax: exp.queueMax };
  }

  async function finishExport(saveName = 'molong_video.mp4'){
    await encoder.flush();
    encoder.close();
    muxer.finalize();
    const target = muxer.target;
    const buf = target.buffer;
    const bytes = buf.byteLength;
    const stats = { chunks: exp.chunks, keys: exp.keys, errs: exp.errors.length ? exp.errors.slice(0, 2).map(e => String(e).slice(0, 200)) : [] };
    // Upload in 4 MB slices: a single >100 MB fetch body makes Playwright's CDP pipe choke on 4K exports.
    const SLICE = 4 * 1024 * 1024;
    let txt = '';
    for (let off = 0; off < bytes; off += SLICE){
      const end = Math.min(bytes, off + SLICE);
      const part = buf.slice(off, end);
      const res = await fetch('/save-chunk?name=' + encodeURIComponent(saveName) + '&first=' + (off === 0 ? 1 : 0) + '&last=' + (end === bytes ? 1 : 0), { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: part });
      txt = (await res.text()).slice(0, 200);
      if (!res.ok) throw new Error('chunk upload failed: ' + txt);
    }
    // drop the large buffer reference before returning to Playwright
    target.buffer = new ArrayBuffer(0);
    exp = null; encoder = null; muxer = null;
    const msg = 'ok|bytes=' + bytes + '|save=' + txt + '|chunks=' + stats.chunks + '|keys=' + stats.keys + '|errs=' + JSON.stringify(stats.errs);
    log('export done', msg);
    return msg;
  }

  async function loadFonts(){
    try {
      const manifest = await (await fetch('assets/fonts/manifest.json')).json();
      const loaded = [];
      const WANT = ['mashanzheng','jfzsk','zhimangxing'];
      if (manifest && manifest.fonts) {
        for (const f of manifest.fonts) {
          if (!WANT.includes(f.id)) continue;
          try {
            const ff = new FontFace(f.family, `url(assets/fonts/${f.file})`);
            await ff.load();
            document.fonts.add(ff);
            loaded.push(f.family);
          } catch (e) { console.warn('font failed', f.file, e.message); }
        }
      }
      window.__fontsLoaded = loaded;
      log('fonts loaded', loaded.join(', '));
    } catch (e) { console.warn('no font manifest yet', e.message); }
  }

  async function boot(){
    const q = new URLSearchParams(location.search);
    window.__mlQuery = Object.fromEntries(q.entries());
    W = parseInt(q.get('w') || '1920', 10);
    H = parseInt(q.get('h') || '1080', 10);
    aspect = W / H;
    if (window.MLLandscape) {
      const t0 = performance.now();
      window.MLLandscape.build();
      log('landscape plates painted in ' + Math.round(performance.now() - t0) + ' ms');
    }
    initGL();
    await loadFonts();
    if (window.MLDragon && window.MLDragon.init) await window.MLDragon.init(W, H);
    renderAt(parseFloat(q.get('t') || '0'));
    window.__ready = true;
    log('ready', W, H);
  }

  window.MLApp = {
    renderAt, snapshot, beginExport, exportRange, finishExport,
    getST: () => lastST, getSize: () => [W, H], getGL: () => gl, getCanvas: () => glCanvas,
    drawAt: (t) => { renderAt(t); }
  };

  window.addEventListener('load', () => { boot().catch(e => { console.error('BOOT ERROR', e && e.stack || e); window.__bootError = String(e && e.stack || e); }); });
})();
