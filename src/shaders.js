// 《墨龙》 — GLSL shaders for the procedural ink-wash world.
window.ML_SHADERS = (() => {
const VERT = `#version 300 es
precision highp float;
out vec2 vUv;
void main(){
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;

uniform vec2 uRes;
uniform float uTime;
uniform float uAspect;
uniform vec3 uCam;          // target x, target y, zoom
uniform float uMount;       // mountain visibility 0..1
uniform vec4 uSun;          // x, y, radius, alpha
uniform float uSunGlow;     // warm glow through clouds
uniform float uGenesis;     // genesis overlay alpha
uniform vec3 uCloud;        // full cover, inside-cloud veil, valley mist
uniform float uCloudFront;  // foreground cloud veil (in front of dragon)
uniform vec4 uInkPlume;     // cx, cy, radius, alpha
uniform vec4 uInkPlume2;    // cx, cy, radius, alpha
uniform float uDust;        // floating ink dust strength
uniform sampler2D uLayer;
uniform sampler2D uL0;
uniform sampler2D uL1;
uniform sampler2D uL2;
uniform sampler2D uL3;
uniform vec4 uLTex;         // uMin, uMax, vMin, vMax
uniform float uLayerGain;
uniform vec2 uShake;        // stage-space sampling offset
uniform float uFlash;       // warm flash at climax
uniform float uVignette;
uniform float uSceneDim;    // global darkening / fade to paper
uniform float uPaper;       // paper visibility in faded ending
uniform float uInkRing;     // subtle final ring glow through shader (unused mostly)
uniform float uSunHalo;
uniform float uContrast;
uniform float uSeed;
uniform float uMistMul;
uniform float uCloudMood;

const vec3 PAPER_HI = vec3(0.980, 0.960, 0.912);
const vec3 PAPER_LO = vec3(0.925, 0.895, 0.832);
const vec3 INK      = vec3(0.058, 0.050, 0.042);
const vec3 INK_SOFT = vec3(0.24, 0.225, 0.20);
const vec3 GOLD     = vec3(0.84, 0.63, 0.30);
const vec3 CINNABAR = vec3(0.71, 0.165, 0.105);

/* ---------------- noise ---------------- */
float hash21(vec2 p){
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float hash11(float n){ return fract(sin(n) * 43758.5453123); }
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm(vec2 p){
  float s = 0.0, a = 0.5;
  for(int i = 0; i < 4; i++){
    s += a * vnoise(p);
    p = p * 2.03 + vec2(17.3, 9.2);
    a *= 0.5;
  }
  return s;
}
float fbm3(vec2 p){
  float s = 0.0, a = 0.5;
  for(int i = 0; i < 3; i++){
    s += a * vnoise(p);
    p = p * 2.07 + vec2(11.1, 5.6);
    a *= 0.5;
  }
  return s;
}
float fbm5(vec2 p){
  float s = 0.0, a = 0.5;
  for(int i = 0; i < 5; i++){
    s += a * vnoise(p);
    p = p * 2.02 + vec2(13.7, 7.1);
    a *= 0.5;
  }
  return s;
}

/* ---------------- paper ---------------- */
vec3 paperBase(vec2 p){
  vec2 q = p;
  float n1 = fbm(q * 1.15 + vec2(1.7, 4.2));
  float n2 = fbm(q * 3.6 + vec2(8.1, 2.6));
  float large = fbm(q * 0.55 + vec2(0.3, 2.2));
  vec3 c = mix(PAPER_LO, PAPER_HI, clamp(0.30 + 0.52 * large + 0.30 * n1, 0.0, 1.0));
  // warm/cool stains
  c = mix(c, c * vec3(0.972, 0.950, 0.905), smoothstep(0.52, 0.82, n2) * 0.42);
  c = mix(c, c * vec3(1.015, 1.008, 0.978), smoothstep(0.55, 0.85, 1.0 - n1) * 0.35);

  // long fine fibres of xuan paper
  vec2 fq = vec2(q.x * 14.0 + n1 * 2.4 + q.y * 2.0, q.y * 210.0 + n2 * 3.6);
  float fib1 = vnoise(fq) * 0.65 + vnoise(fq * 2.07 + 3.1) * 0.35;
  float fib2 = vnoise(vec2(q.x * 240.0 + q.y * 34.0, q.y * 19.0 - n1 * 2.0));
  float line1 = smoothstep(0.62, 0.86, fib1);
  float line2 = smoothstep(0.68, 0.90, fib2);
  c -= vec3(0.040, 0.036, 0.030) * line1 * 0.55;
  c -= vec3(0.032, 0.030, 0.026) * line2 * 0.42;
  c += vec3(0.020, 0.018, 0.014) * smoothstep(0.20, 0.04, fib1) * 0.6;

  // tiny fibres / specks
  float sp = hash21(floor(q * vec2(920.0, 1240.0)));
  c -= vec3(0.018, 0.016, 0.014) * smoothstep(0.992, 1.0, sp);
  c += vec3(0.020, 0.019, 0.016) * smoothstep(0.995, 1.0, hash21(floor(q * vec2(1300.0, 1700.0)) + 4.0));
  return c;
}

/* ---------------- cinnabar sun ---------------- */
vec4 sunDisc(vec2 p, vec4 s, float t){
  if(s.w <= 0.001) return vec4(0.0);
  vec2 q = p - s.xy;
  float r = length(q);
  float ang = atan(q.y, q.x);
  // softly irregular wet edge
  float wob = fbm3(vec2(cos(ang) * 2.3 + 1.7 + s.z * 31.0, sin(ang) * 2.3 + 4.7)) - 0.5;
  float edgeN = fbm3(vec2(cos(ang) * 8.0 + 3.0, sin(ang) * 8.0 + 9.0)) - 0.5;
  float rad = s.z * (1.0 + 0.050 * wob + 0.020 * edgeN);
  float disc = smoothstep(rad + 0.0018, rad - 0.0022, r);
  // cinnabar wash: lighter warm heart, deep granulating rim
  float m = fbm(q * 21.0 + vec2(2.4, 7.1));
  float m2 = fbm3(q * 68.0 + vec2(8.4, 1.1));
  float rr = r / max(rad, 0.001);
  vec3 inner = vec3(0.845, 0.300, 0.175);
  vec3 outer = vec3(0.645, 0.145, 0.082);
  vec3 col = mix(inner, outer, smoothstep(0.18, 1.05, rr + 0.35 * (m - 0.5)));
  col = mix(col, col * vec3(0.88, 0.86, 0.86), smoothstep(0.55, 0.86, m) * 0.55);
  col = mix(col, col * vec3(1.05, 1.02, 0.96), smoothstep(0.62, 0.28, rr) * 0.30);
  // paper catching pigment, dry granulation near the rim
  float gran = 0.82 + 0.18 * m2 + 0.10 * (m - 0.5);
  float rimDry = smoothstep(0.72, 1.0, rr) * smoothstep(0.45, 0.72, m2);
  float pigment = clamp(gran - 0.22 * rimDry, 0.0, 1.0);
  float a = disc * mix(0.86, 1.0, pigment) * s.w;
  // wet bleed halo, stronger in some directions
  float haloN = fbm3(vec2(cos(ang) * 3.6 + 5.0, sin(ang) * 3.6 + 2.0));
  float hd = max(r - rad, 0.0) / (s.z * 0.62);
  float halo = exp(-hd * 2.6) * (0.14 + 0.22 * haloN) * (1.0 - disc) * s.w;
  float halo2 = exp(-hd * 0.65) * 0.035 * (1.0 - disc) * s.w;
  vec3 haloCol = vec3(0.80, 0.34, 0.21);
  vec3 outc = mix(haloCol, col, disc);
  float outA = clamp(a + halo + halo2, 0.0, 1.0);
  return vec4(outc, outA);
}

/* ---------------- mist ---------------- */
vec4 mistBand(vec2 p, float center, float width, float strength, float seed, float t){
  float yb = exp(-pow((p.y - center) / width, 2.0));
  float flow = fbm3(vec2(p.x * 1.45 + t * 0.028 + seed, p.y * 4.2 - seed * 1.7 + t * 0.006));
  float wisp = fbm3(vec2(p.x * 3.4 - t * 0.040 + seed * 2.3, p.y * 10.0 + flow * 2.2 + seed));
  float v = flow * 0.64 + wisp * 0.36;
  float a = smoothstep(0.38, 0.80, v + 0.16) * yb * strength;
  vec3 c = mix(vec3(0.955, 0.935, 0.892), vec3(1.0, 0.988, 0.956), smoothstep(0.3, 0.8, v));
  return vec4(c, clamp(a, 0.0, 1.0));
}

/* ---------------- mountains ---------------- */
float peakShape(float x, float c, float h, float w, float skew, float sharp){
  float t = (x - c) / w;
  if(t < 0.0) t /= skew;
  float body = max(0.0, 1.0 - abs(t));
  return h * pow(body, sharp);
}
float crags(float x, float seed, float amp){
  float n = fbm3(vec2(x * 9.5 + seed * 3.1, seed * 1.7));
  float n2 = fbm3(vec2(x * 27.0 + seed * 5.3, seed * 2.9 + 1.0));
  float n3 = fbm3(vec2(x * 62.0 + seed * 7.7, seed * 4.1 + 2.0));
  return (n - 0.5) * amp + (n2 - 0.5) * amp * 0.58 + (n3 - 0.5) * amp * 0.28;
}
float ridge0(float x){
  float h = 0.562;
  h -= peakShape(x, -0.74, 0.070, 0.22, 1.20, 1.22);
  h -= peakShape(x, -0.46, 0.100, 0.21, 1.30, 1.18);
  h -= peakShape(x, -0.20, 0.062, 0.14, 1.10, 1.24);
  h -= peakShape(x, 0.09, 0.096, 0.19, 1.20, 1.16);
  h -= peakShape(x, 0.35, 0.068, 0.17, 1.10, 1.24);
  h -= peakShape(x, 0.61, 0.120, 0.22, 1.30, 1.15);
  h -= peakShape(x, 0.86, 0.086, 0.18, 1.25, 1.20);
  float raise = clamp((0.562 - h) / 0.10, 0.0, 1.0);
  h -= 0.020 * (fbm3(vec2(x * 29.0 + 1.0, 1.7)) - 0.5) * (0.4 + 0.6 * raise);
  h -= 0.030 * smoothstep(0.02, 0.11, 0.562 - h) * (fbm3(vec2(x * 13.0 + 3.1, 2.9)) - 0.32);
  return h;
}
float ridge1(float x){
  float h = 0.635;
  h -= peakShape(x, -0.82, 0.135, 0.19, 1.20, 1.20);
  h -= peakShape(x, -0.58, 0.170, 0.16, 1.35, 1.16);
  h -= peakShape(x, -0.34, 0.272, 0.205, 1.40, 1.10);
  h -= peakShape(x, -0.12, 0.148, 0.13, 0.95, 1.18);
  h -= peakShape(x, 0.12, 0.086, 0.14, 1.05, 1.22);
  h -= peakShape(x, 0.38, 0.142, 0.17, 1.20, 1.18);
  h -= peakShape(x, 0.63, 0.262, 0.21, 1.50, 1.12);
  h -= peakShape(x, 0.84, 0.172, 0.16, 1.15, 1.16);
  h -= peakShape(x, 1.00, 0.100, 0.14, 1.20, 1.20);
  float raise = 0.635 - h;
  h -= 0.024 * (fbm3(vec2(x * 28.0 + 5.0, 1.1)) - 0.5) * smoothstep(0.0, 0.08, raise);
  h -= 0.036 * smoothstep(0.02, 0.12, raise) * (fbm3(vec2(x * 17.0 + 2.1, 5.7)) - 0.32);
  h -= 0.015 * smoothstep(0.02, 0.12, raise) * (fbm3(vec2(x * 47.0 + 6.1, 2.7)) - 0.38);
  return h;
}
float ridge2(float x){
  float h = 0.735;
  h -= peakShape(x, -0.80, 0.225, 0.19, 1.25, 1.16);
  h -= peakShape(x, -0.54, 0.335, 0.19, 1.30, 1.10);
  h -= peakShape(x, -0.32, 0.405, 0.205, 1.45, 1.06);
  h -= peakShape(x, -0.12, 0.235, 0.12, 0.95, 1.14);
  h -= peakShape(x, 0.14, 0.095, 0.14, 1.00, 1.22);
  h -= peakShape(x, 0.40, 0.150, 0.16, 1.15, 1.18);
  h -= peakShape(x, 0.65, 0.270, 0.20, 1.45, 1.12);
  h -= peakShape(x, 0.86, 0.305, 0.18, 1.25, 1.12);
  h -= peakShape(x, 1.03, 0.180, 0.15, 1.25, 1.18);
  float raise = 0.735 - h;
  h -= 0.026 * (fbm3(vec2(x * 26.0 + 9.0, 1.9)) - 0.5) * smoothstep(0.0, 0.09, raise);
  h -= 0.044 * smoothstep(0.02, 0.16, raise) * (fbm3(vec2(x * 15.0 + 2.1, 3.7)) - 0.32);
  h -= 0.020 * smoothstep(0.02, 0.16, raise) * (fbm3(vec2(x * 43.0 + 4.1, 7.3)) - 0.38);
  return h;
}
float ridge3(float x){
  float h = 0.975;
  // left foreground massif
  h -= peakShape(x, -1.06, 0.470, 0.37, 0.95, 1.32);
  h -= peakShape(x, -0.72, 0.300, 0.16, 1.45, 1.12);
  h -= peakShape(x, -0.52, 0.115, 0.13, 1.25, 1.22);
  // small central dark islet
  h -= peakShape(x, -0.06, 0.080, 0.18, 1.05, 1.30);
  // right foreground cliff
  h -= peakShape(x, 1.03, 0.400, 0.30, 1.35, 1.32);
  h -= peakShape(x, 0.74, 0.165, 0.14, 1.25, 1.22);
  float raise = 0.975 - h;
  h -= 0.030 * smoothstep(0.03, 0.20, raise) * (fbm3(vec2(x * 16.0 + 6.1, 2.7)) - 0.33);
  h -= 0.015 * smoothstep(0.03, 0.20, raise) * (fbm3(vec2(x * 44.0 + 1.1, 5.3)) - 0.42);
  return h;
}

void addMountain(inout vec3 col, vec2 W, float top, float alpha, float fadeAmt, float seed, float texScale){
  float d = W.y - top;
  // rough wet edge with tiny crag strokes
  float ee = fbm3(vec2(W.x * 27.0 + seed * 7.0, seed * 3.1));
  float ee2 = fbm3(vec2(W.x * 74.0 + seed * 2.0, seed * 5.7));
  float edgeW = 0.0015 + 0.0022 * ee;
  float e = smoothstep(-edgeW, edgeW * 1.9, d + (ee - 0.5) * 0.0035 + (ee2 - 0.5) * 0.0018);
  if(e <= 0.0) return;

  vec2 q = W * texScale;
  vec2 warp = vec2(fbm3(q * vec2(2.4, 3.1) + seed + 3.0), fbm3(q * vec2(2.4, 3.1) + seed + 8.0)) - 0.5;
  // broad pool of diluted ink
  float wash = fbm(q * vec2(2.9, 3.8) + seed * 2.1 + warp * 1.2);
  // hemp-fibre strokes, slanted
  float slope = 0.32 + 0.16 * sin(seed * 2.3);
  float stroke1 = fbm3(vec2((q.x + q.y * slope) * 19.0 + seed * 1.3 + warp.x * 2.2,
                            (q.y - q.x * slope) * 5.6 + seed + warp.y * 1.8));
  float stroke2 = fbm3(vec2((q.x - q.y * 0.22) * 46.0 + seed * 2.7 + warp.y * 2.0,
                            (q.y + q.x * 0.20) * 12.0 + seed * 0.7 + warp.x * 1.2));
  float blotch = fbm3(q * vec2(5.5, 7.2) + seed * 4.0 + warp * 2.0);

  float ridgeInk = exp(-max(d, 0.0) * 30.0);
  float fade = mix(1.0, smoothstep(0.17, 0.0, d), fadeAmt);
  // wet wash body, with large holes for mist / paper breathing through
  float body = smoothstep(0.30, 0.60, wash * 0.55 + blotch * 0.28 + stroke1 * 0.17);
  // dark ink pooled in the strokes
  float strokeInk = smoothstep(0.50, 0.66, stroke1) * 0.55 + smoothstep(0.55, 0.72, stroke2) * 0.38;

  float a = alpha * e * fade;
  a *= 0.40 + 0.60 * body;
  a += alpha * e * fade * strokeInk * (0.25 + 0.45 * exp(-max(d, 0.0) * 6.5));
  a += alpha * e * ridgeInk * 0.38;
  // dry brush: speckled erosion, more toward the base
  float dryN = fbm3(q * vec2(9.0, 13.0) + seed * 3.0 + vec2(0.0, 0.0));
  float dryAmt = 0.20 + 0.35 * smoothstep(0.02, 0.22, d);
  a *= 1.0 - dryAmt * smoothstep(0.42, 0.62, dryN) * (0.4 + 0.6 * (1.0 - body));
  a = clamp(a, 0.0, 1.0);

  vec3 ink = vec3(0.050, 0.044, 0.038) + (wash - 0.5) * vec3(0.026, 0.022, 0.018);
  ink += vec3(0.060, 0.044, 0.020) * smoothstep(0.62, 0.95, wash + 0.2 * ridgeInk) * 0.75;
  col = mix(col, ink, a);
}

/* ---------------- clouds ---------------- */
float cloudNoise(vec2 p, float t){
  vec2 q = p;
  vec2 w = vec2(fbm3(q * 0.9 + vec2(1.3, 0.4) + t * 0.035),
                fbm3(q * 0.9 + vec2(6.2, 1.8) - t * 0.030));
  float n = fbm(q * vec2(1.35, 1.65) + w * 1.7 + vec2(t * 0.050, 0.0));
  float n2 = fbm3(q * vec2(3.6, 4.2) - w * 1.1 + vec2(-t * 0.060, t * 0.015));
  return clamp(n * 0.72 + n2 * 0.28, 0.0, 1.0);
}
vec3 cloudColor(vec2 p, float t, float sd){
  float c = cloudNoise(p * vec2(1.55, 1.85) + vec2(2.1, 0.3), t);
  float c2 = cloudNoise(p * vec2(2.7, 3.1) + vec2(7.7, 3.1), t * 0.8 + 3.0);
  float d = clamp(c * 0.68 + c2 * 0.32, 0.0, 1.0);
  vec3 dark = vec3(0.610, 0.620, 0.628);
  vec3 mid  = vec3(0.855, 0.850, 0.832);
  vec3 lit  = vec3(0.996, 0.978, 0.930);
  vec3 col = mix(dark, mid, smoothstep(0.08, 0.55, d));
  col = mix(col, lit, smoothstep(0.42, 0.92, d));
  // billowing volume: brighter crests, cooler troughs
  float crest = smoothstep(0.55, 0.92, c) * (1.0 - smoothstep(0.3, 0.8, c2));
  col = mix(col, vec3(0.995, 0.985, 0.955), crest * 0.45);
  float trough = (1.0 - smoothstep(0.12, 0.82, d)) * (0.45 + 0.55 * smoothstep(0.25, 0.75, c2));
  col = mix(col, vec3(0.40, 0.44, 0.49), trough * 0.52 * uCloudMood);
  col = mix(col, vec3(0.955, 0.950, 0.935), crest * 0.25 * uCloudMood);
  // faint warm sun glow through the clouds
  float sd2 = distance(p, vec2(0.45, 0.24));
  col += vec3(0.055, 0.020, 0.004) * sd * exp(-sd2 * 2.6) * (0.5 + 0.5 * c);
  return col;
}
float frontCloud(vec2 p, float t){
  float n = cloudNoise(p * vec2(1.85, 2.25) + vec2(3.1, 0.7) + vec2(t * 0.11, 0.02), t);
  float n2 = cloudNoise(p * vec2(3.4, 4.1) + vec2(-t * 0.14, 0.2), t * 0.7);
  return smoothstep(0.30, 0.82, n * 0.72 + n2 * 0.28);
}

/* ---------------- ink burst ---------------- */
vec3 inkPlume(vec3 col, vec2 p, vec4 P, float t, float seed){
  if(P.w <= 0.001) return col;
  vec2 q = (p - P.xy) / max(P.z, 0.01);
  float r = length(q);
  float sw = 0.9 * exp(-r * 0.9) * (0.55 + 0.45 * sin(t * 1.1 - r * 2.6 + seed));
  float cs = cos(sw), sn = sin(sw);
  q = mat2(cs, -sn, sn, cs) * q;
  vec2 w = vec2(fbm3(q * 1.7 + seed * 3.1 + t * 0.20),
                fbm3(q * 1.7 + seed * 5.3 + vec2(4.7, 1.2) - t * 0.16));
  float n = fbm(q * 2.5 + w * 2.0 + vec2(seed * 2.0, seed));
  float fil = fbm3(q * 6.3 + w * 2.5 + seed);
  float v = n * 0.66 + fil * 0.34;
  float mask = smoothstep(1.08, 0.30, r + (w.x - 0.5) * 0.62);
  float ink = smoothstep(0.42, 0.63, v + mask * 0.10) * mask;
  float gray = smoothstep(0.28, 0.55, v) * mask;
  float a = clamp(ink * 0.93 + gray * 0.26, 0.0, 1.0) * P.w;
  col = mix(col, INK, a);
  return col;
}

/* ---------------- ripples on water ---------------- */
vec3 ripples(vec3 col, vec2 p, float tt, float alpha){
  if(tt <= 0.0 || alpha <= 0.001) return col;
  vec2 cp = vec2(-0.02, 0.502);
  vec2 e = vec2(p.x - cp.x, (p.y - cp.y) / 0.335);
  float rr = length(e);
  float ang = atan(e.y, e.x);
  for(int i = 0; i < 9; i++){
    float age = tt - float(i) * 0.115;
    if(age > 0.0){
      float R = 0.028 + age * 0.52;
      float wob = 1.0 + 0.012 * sin(ang * 7.0 + float(i) * 1.7 + age * 2.4);
      float w = 0.0032 + 0.0046 * age;
      float ring = smoothstep(w, 0.0, abs(rr * wob - R));
      float al = exp(-age * 0.52) * ring * (0.68 + 0.16 * sin(age * 15.0));
      vec3 rc = mix(vec3(0.25, 0.23, 0.21), vec3(0.965, 0.94, 0.86), smoothstep(0.0, 0.62, ring));
      col = mix(col, rc, clamp(al * 1.25, 0.0, 1.0) * alpha);
      // dark trough shadow just inside each bright crest
      float sh = smoothstep(w * 2.8, 0.0, abs(rr * wob - (R - 0.014)));
      col = mix(col, vec3(0.42, 0.41, 0.38), sh * 0.22 * exp(-age * 0.65) * alpha);
    }
  }
  return col;
}

/* ---------------- ink genesis (acts I & II) ---------------- */
vec3 genesis(vec3 col, vec2 p, float t){
  // water plane (quiet sheet of water resting on the paper)
  float waterShow = smoothstep(0.02, 0.36, t);
  float horizon = 0.445;
  float yy = (p.y - horizon) / 0.36;
  float inWater = smoothstep(-0.018, 0.035, yy);
  // a clear, still pool: cool silver-grey wash, dark streaks of reflected ink and bright ripples
  float sheen = fbm3(vec2(p.x * 2.8 + t * 0.05, p.y * 25.0 + 2.0));
  float sheen2 = fbm3(vec2(p.x * 7.0 - t * 0.04, p.y * 62.0));
  float sheen3 = fbm(vec2(p.x * 1.7 - t * 0.035, p.y * 11.0 + 7.0));
  vec3 waterCol = col * vec3(0.900, 0.915, 0.935) - vec3(0.012, 0.008, 0.002);
  waterCol *= 1.0 - 0.12 * smoothstep(0.08, 1.0, yy);
  waterCol -= vec3(0.058, 0.055, 0.050) * smoothstep(0.50, 0.80, sheen) * 0.85;
  waterCol += vec3(0.055, 0.052, 0.044) * smoothstep(0.56, 0.82, sheen2) * 0.70;
  waterCol -= vec3(0.035, 0.034, 0.031) * smoothstep(0.52, 0.80, sheen3) * 0.65;
  float edgeSoft = 1.0 - smoothstep(0.88, 1.12, abs(p.x + 0.02) / 0.90);
  col = mix(col, waterCol, inWater * 0.86 * waterShow * edgeSoft);
  // horizon shimmer line + reflected light
  float hline = exp(-pow((p.y - horizon) / 0.011, 2.0));
  col = mix(col, vec3(0.36, 0.35, 0.33), hline * waterShow * 0.30);
  col += vec3(0.070, 0.067, 0.058) * exp(-pow((p.y - horizon - 0.026) / 0.018, 2.0)) * waterShow * 0.55;

  // ripples
  col = ripples(col, p, t - 0.86, waterShow);

  // ink bloom
  float tb = t - 0.90;
  if(tb > 0.0){
    float spread = smoothstep(0.0, 1.70, tb);
    float zoom = 1.0 + 1.05 * smoothstep(0.10, 1.85, tb);
    vec2 c = vec2(-0.02, 0.50);
    vec2 ps = p - c;
    float rs = length(ps * vec2(1.0, 0.90));
    float R = 0.035 + 1.55 * pow(spread, 1.48);
    // swirl sampled in zoomed/scaled space
    vec2 q = ps * zoom;
    // elliptical perspective does not apply to ink; it blooms freely
    float swAng = -1.25 * exp(-rs * 2.3) * (1.0 - exp(-tb * 1.3)) + 0.34 * tb * exp(-rs * 1.4);
    float cs = cos(swAng), sn = sin(swAng);
    q = mat2(cs, -sn, sn, cs) * q;

    vec2 w1 = vec2(fbm3(q * 2.1 + vec2(0.0, 0.0) + tb * 0.20),
                   fbm3(q * 2.1 + vec2(5.2, 1.3) - tb * 0.17 + 4.0));
    vec2 w2 = vec2(fbm3(q * 3.8 + w1 * 2.2 + vec2(1.7, 9.2) + tb * 0.14),
                   fbm3(q * 3.8 + w1 * 2.2 + vec2(8.3, 2.8) - tb * 0.11 + 2.0));
    float n = fbm(q * 2.9 + w2 * 2.5 + 1.3);
    float fil = fbm3(q * 8.0 + w2 * 4.4 + 7.7);
    float v = n * 0.66 + fil * 0.34;
    float radMask = smoothstep(1.02, 0.28, rs / R + (w1.x - 0.5) * 0.62);
    // soft feathered edge filaments
    float inkCore = smoothstep(0.465, 0.625, v + radMask * 0.11) * radMask;
    float inkMid  = smoothstep(0.320, 0.560, v + radMask * 0.08) * radMask;
    float inkPale = smoothstep(0.230, 0.460, v) * radMask;

    // wet outer halo
    col = mix(col, vec3(0.36, 0.35, 0.33), inkPale * 0.20);
    col = mix(col, vec3(0.15, 0.14, 0.125), inkMid * 0.58);
    col = mix(col, INK * 0.92, inkCore * 0.94);

    // floating tiny droplets / dust in the blossoming ink
    vec2 dq = p * vec2(1.0, 1.0);
    float dots = 0.0;
    for(int k = 0; k < 2; k++){
      vec2 g = dq * (70.0 + float(k) * 65.0) + vec2(float(k) * 9.1, 0.0) + vec2(tb * 4.0 * (float(k) == 0.0 ? 1.0 : -1.0), 0.0);
      vec2 id = floor(g);
      vec2 fr = fract(g) - 0.5;
      float h = hash21(id + float(k) * 17.0);
      vec2 off = vec2(hash21(id + 1.3), hash21(id + 4.7)) - 0.5;
      float dd = length(fr - off * 0.6);
      float close = step(0.80, h) * smoothstep(0.10, 0.02, dd) * smoothstep(0.75, 0.2, rs / max(R, 0.02));
      dots += close;
    }
    col = mix(col, INK, clamp(dots, 0.0, 1.0) * 0.75 * smoothstep(0.90, 1.05, t) * (1.0 - smoothstep(1.95, 2.35, t)));
  }
  return col;
}

/* ---------------- ink dust particles ---------------- */
float dustLayer(vec2 p, float t, float scale, float prob, float drift){
  vec2 g = p * scale + vec2(t * drift, 0.0);
  vec2 id = floor(g);
  vec2 fr = fract(g) - 0.5;
  float h = hash21(id);
  if(h < 1.0 - prob) return 0.0;
  vec2 off = (vec2(hash21(id + 3.1), hash21(id + 8.7)) - 0.5) * 0.65;
  float ph = hash21(id + 5.5) * 6.2831;
  off += vec2(sin(t * 0.8 + ph), cos(t * 0.6 + ph)) * 0.12;
  float dd = length(fr - off);
  float sz = mix(0.035, 0.085, hash21(id + 2.2));
  float a = smoothstep(sz, sz * 0.2, dd) * (0.55 + 0.45 * sin(t * 2.0 + ph * 3.0));
  return a;
}

vec4 mountainSample(sampler2D tex, vec2 p, float depth, float extraZoom){
  float z = (1.0 + (uCam.z - 1.0) * depth) * extraZoom;
  vec2 W = uCam.xy + (p - vec2(0.0, 0.5)) / z;
  vec2 tuv = (W - vec2(uLTex.x, uLTex.z)) / vec2(uLTex.y - uLTex.x, uLTex.w - uLTex.z);
  return texture(tex, tuv);
}

/* ---------------- main ---------------- */
void main(){
  vec2 p = vec2((vUv.x - 0.5) * uAspect, 1.0 - vUv.y);
  p += uShake;

  vec3 col = paperBase(p);

  /* ----- sky warmth ----- */
  float sky = smoothstep(0.75, 0.0, p.y);
  col = mix(col, col * vec3(1.012, 1.003, 0.978), sky * 0.55);
  // faint warm light from upper right
  vec2 lp = p - vec2(0.46, 0.18);
  col += vec3(0.030, 0.022, 0.010) * exp(-dot(lp, lp) * 1.6);

  /* ----- sun ----- */
  vec4 sd = sunDisc(p, uSun, uTime);
  if(sd.a > 0.0001){
    col = mix(col, sd.rgb, sd.a * (1.0 - 0.0));
    // dry halo
    float hr = length(p - uSun.xy) / max(uSun.z, 0.01);
    float halo = smoothstep(2.6, 0.8, hr) * 0.06 * uSun.w;
    col += vec3(0.10, 0.036, 0.012) * halo * (0.6 + 0.4 * fbm3(p * 9.0 + 2.0));
  }

  /* ----- landscape (painted Canvas plates) ----- */
  if(uMount > 0.0005){
    float m = uMount;
    vec4 l0 = mountainSample(uL0, p, 0.50, 1.0);
    col = mix(col, l0.rgb, clamp(l0.a * m, 0.0, 1.0));
    if(uMistMul > 0.001){
      vec2 Wm = uCam.xy + (p - vec2(0.0, 0.5)) / (1.0 + (uCam.z - 1.0) * 0.58);
      vec4 mi = mistBand(Wm, 0.595, 0.054, 0.72 * m, 2.2, uTime);
      col = mix(col, mi.rgb, mi.a * 0.72 * uMistMul);
    }

    vec4 l1 = mountainSample(uL1, p, 0.70, 1.0);
    col = mix(col, l1.rgb, clamp(l1.a * m, 0.0, 1.0));
    if(uMistMul > 0.001){
      vec2 Wm = uCam.xy + (p - vec2(0.0, 0.5)) / (1.0 + (uCam.z - 1.0) * 0.78);
      vec4 m1 = mistBand(Wm, 0.678, 0.062, 0.80 * m, 4.4, uTime);
      col = mix(col, m1.rgb, m1.a * 0.76 * uMistMul);
    }

    vec4 l2 = mountainSample(uL2, p, 0.90, 1.0);
    col = mix(col, l2.rgb, clamp(l2.a * m, 0.0, 1.0));
    if(uMistMul > 0.001){
      vec2 Wm = uCam.xy + (p - vec2(0.0, 0.5)) / (1.0 + (uCam.z - 1.0) * 0.98);
      vec4 m2 = mistBand(Wm, 0.792, 0.058, 0.76 * m, 6.6, uTime);
      col = mix(col, m2.rgb, m2.a * 0.70 * uMistMul);
    }

    vec4 l3 = mountainSample(uL3, p, 1.16, 1.0);
    col = mix(col, l3.rgb, clamp(l3.a * m, 0.0, 1.0));
  }

  /* ----- valley mist cloud bank (screen-space, only when landscape visible) ----- */
  if(uCloud.z > 0.0015 && uMount > 0.001){
    float s = uCloud.z * uMistMul;
    float band = exp(-pow((p.y - 0.640) / 0.135, 2.0));
    float cn = cloudNoise(p * vec2(1.05, 1.65) + vec2(uTime * 0.045, 0.0), uTime) * 0.72;
    float cn2 = cloudNoise(p * vec2(2.2, 2.9) + vec2(-uTime * 0.03, 1.0), uTime * 0.8) * 0.28;
    float a = smoothstep(0.22, 0.78, cn + cn2 + band * 0.22) * band * s;
    vec3 cc = mix(vec3(0.915, 0.900, 0.862), vec3(0.998, 0.985, 0.952), smoothstep(0.25, 0.8, cn + band * 0.2));
    col = mix(col, cc, clamp(a, 0.0, 0.92));
  }

  /* ----- genesis ink (acts I-II) ----- */
  if(uGenesis > 0.0005){
    vec3 gcol = genesis(col, p, uTime);
    col = mix(col, gcol, uGenesis);
  }

  /* ----- ink plumes (dragon eruption, roar shock) ----- */
  col = inkPlume(col, p, uInkPlume, uTime, 1.3);
  col = inkPlume(col, p, uInkPlume2, uTime, 5.9);

  /* ----- floating ink dust ----- */
  if(uDust > 0.001){
    float d = dustLayer(p + vec2(0.0, 0.01), uTime, 46.0, 0.42, 0.022);
    d += dustLayer(p + uShake, uTime * 1.11, 82.0, 0.30, -0.040) * 0.7;
    d += dustLayer(p, uTime * 0.83, 130.0, 0.20, 0.010) * 0.45;
    col = mix(col, INK, clamp(d, 0.0, 1.0) * uDust * 0.62);
  }

  /* ----- whiteout / inside clouds ----- */
  if(uCloud.x > 0.0005){
    vec3 cc = cloudColor(p, uTime, uSunGlow);
    // slight paper grain in cloud whites
    cc *= 0.985 + 0.03 * fbm3(p * 24.0 + 5.0);
    col = mix(col, cc, clamp(uCloud.x, 0.0, 1.0));
    // cinnabar sun faintly burning through the cloud veil (acts V-VI)
    float sunVeil = clamp(uCloud.x, 0.0, 1.0) * smoothstep(0.25, 0.80, uCloudMood) * uSun.w;
    if (sunVeil > 0.002){
      float sr = length(p - uSun.xy);
      float sunBlur = fbm3(p * 8.0 + 2.0);
      float soft = smoothstep(uSun.z * 1.12, uSun.z * 0.55, sr + (sunBlur - 0.5) * uSun.z * 0.5);
      float halo = smoothstep(uSun.z * 2.4, uSun.z * 0.7, sr);
      col = mix(col, vec3(0.80, 0.30, 0.19), soft * 0.32 * sunVeil * (0.55 + 0.45 * sunBlur));
      col += vec3(0.10, 0.035, 0.015) * halo * 0.20 * sunVeil;
    }
  }

  /* ----- foreground layer (Canvas 2D: dragon, cranes, calligraphy) ----- */
  vec2 luv = vUv + vec2(uShake.x / uAspect, -uShake.y);
  vec4 fg = texture(uLayer, luv);
  vec4 fgl = textureLod(uLayer, luv, 3.6);
  float halo = max(fgl.a - fg.a * 0.55, 0.0) * 0.50;
  // soft ink bleed/glow that sits behind the sharp layer
  vec3 haloCol = mix(vec3(0.34, 0.31, 0.27), vec3(0.17, 0.15, 0.13), fgl.a);
  col = mix(col, haloCol, clamp(halo * uLayerGain, 0.0, 0.55));
  if(fg.a > 0.0001){
    col = col * (1.0 - fg.a * clamp(uLayerGain, 0.0, 1.0)) + fg.rgb * uLayerGain;
  }

  /* ----- cloud veil in front of dragon (act V fog) ----- */
  if(uCloud.y > 0.0015 || uCloudFront > 0.0015){
    float cn = frontCloud(p * vec2(1.25, 1.45) + vec2(0.3, 0.2), uTime);
    float a = max(smoothstep(0.15, 0.85, cn) * uCloud.y, smoothstep(0.28, 0.86, cn) * uCloudFront);
    vec3 cc = mix(vec3(0.87, 0.865, 0.845), vec3(0.998, 0.986, 0.950), smoothstep(0.25, 0.85, cn));
    col = mix(col, cc, clamp(a, 0.0, 0.97));
  }

  /* ----- final grade ----- */
  // gentle warm filmic contrast
  vec3 g = col;
  g = pow(max(g, 0.0), vec3(0.965));
  g = mix(g, g * g * (3.0 - 2.0 * g), 0.16 * uContrast);
  g = mix(vec3(dot(g, vec3(0.299, 0.587, 0.114))), g, 1.045);
  // highlight warmth, shadow warmth
  g += vec3(0.012, 0.006, -0.006) * smoothstep(0.55, 1.0, dot(g, vec3(0.333)));
  g *= vec3(1.004, 0.998, 0.986);

  // floating ink dust in front too
  if(uDust > 0.001){
    float d = dustLayer(p * 1.03 + 0.4, uTime * 1.07, 60.0, 0.26, 0.058);
    g = mix(g, vec3(0.07, 0.06, 0.05), clamp(d, 0.0, 1.0) * uDust * 0.45);
  }

  // climax warm flash
  if(uFlash > 0.0005){
    float r = length((p - vec2(0.0, 0.47)) * vec2(1.0, 1.1));
    g += vec3(1.0, 0.84, 0.56) * (0.10 + 0.28 * exp(-r * 2.2)) * uFlash;
  }
  // soft bloom from foreground gold highlights: sample blurred layer color
  vec3 glow = textureLod(uLayer, luv, 4.6).rgb;
  g += glow * vec3(0.30, 0.22, 0.10) * 0.55;
  // dim / fade
  g = mix(g, g * vec3(0.50, 0.47, 0.42), clamp(uSceneDim, 0.0, 1.0));
  // vignette
  vec2 vq = (vUv - 0.5) * vec2(1.0, 1.06);
  float vig = smoothstep(0.82, 0.30, length(vq));
  g *= mix(1.0, 0.80 + 0.20 * vig, uVignette);

  // fine static paper-grain unifying layer
  float gr = hash21(floor(vUv * uRes / 1.35)) - 0.5;
  g += gr * 0.016;
  // subtle edge burning
  float edge = smoothstep(0.0, 0.10, min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y)));
  g *= mix(0.965, 1.0, edge);

  g = clamp(g, 0.0, 1.0);
  fragColor = vec4(g, 1.0);
}`;

const POST_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uTex;
uniform vec2 uBlurDir;    // directional motion blur, uv units (already scaled)
uniform float uZoomBlur;  // radial / dolly zoom blur amount
uniform float uResY;
vec3 blurSample(vec2 uv){
  vec3 acc = vec3(0.0); float wsum = 0.0;
  if (dot(uBlurDir,uBlurDir) > 1e-12){
    for (int i=-3;i<=3;i++){
      float t = float(i)/3.0;
      float w = 1.0 - 0.30*abs(t);
      acc += texture(uTex, uv + uBlurDir * t).rgb * w; wsum += w;
    }
    return acc / wsum;
  }
  if (uZoomBlur > 0.00002){
    vec2 d = (uv - 0.5) * uZoomBlur;
    for (int i=-4;i<=4;i++){
      float t = float(i)/4.0;
      float w = 1.0 - 0.35*abs(t);
      acc += texture(uTex, uv + d * t).rgb * w; wsum += w;
    }
    return acc / wsum;
  }
  return texture(uTex, uv).rgb;
}
void main(){
  vec3 c = blurSample(vUv);
  // subtle highlight roll-off to keep blur from clipping to white
  c = min(c, vec3(1.0));
  fragColor = vec4(c, 1.0);
}`;
return { VERT, FRAG, POST_FRAG };
})();
