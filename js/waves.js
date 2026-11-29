// Waves: a second style, tried at ?style=waves.
//
// Tens of thousands of particles of light are drawn onto a set of slowly
// changing wave lines (the contour lines of a moving noise field) and stream
// along them, leaving short fading trails. Together they form flowing
// filaments and silky sheets; where many overlap on a crest the light builds
// and warms toward white. It all sits in the same night sky: dark space,
// faint twinkling stars and fine film grain.
//
// MOOD shapes the composition itself, not just its colour. The existing
// analysis (major/minor, loudness, drive, tempo) is read as a blend of four
// moods, an artistic interpretation rather than a measurement:
//   warm     - expansive, loose ribbons, gentle curves, copper and champagne
//   tender   - sparse, very fine filaments, delicate, lots of space, lavender
//              and pearl
//   stormy   - intersecting currents, layered turbulence, unstable direction,
//              deep indigo with occasional luminous accents
//   restless - tighter loops, more curvature, irregular turns, overlapping
//              textures, sharper rhythmic accents
// The blend moves continuously; half of it is the song's own average so far,
// and the key seeds the wave field, so each song settles into a recognisable
// landscape of its own.
//
// On top of the mood, the music moment to moment:
//   volume   -> brightness, speed, and how long the trails are
//   fullness -> how many wave lines there are, and how far they spread
//   mid      -> the shape of the waves: how they curve and fold
//   bass     -> a slow swell rolling through the waves
//   highs    -> a fine dust of particles drifting off the lines
//   harmony  -> colour (the same major/minor palettes); chords shift it
//
// GPU passes each frame:
//   1. simulate  - move every particle (positions live in a float texture)
//   2. trails    - fade the previous frame's light a little, then draw the
//                  particles on top (additive)
//   3. output    - gentle tone mapping, warm crests, stars and film grain
(function () {
  const MB = (window.MB = window.MB || {});
  const clamp = MB.clamp;
  const rnd = (a, b) => a + Math.random() * (b - a);
  const ease = (dt, tau) => 1 - Math.exp(-dt / tau);
  const MAXS = 70;

  const QUAD_VS = `#version 300 es
in vec2 a; void main(){ gl_Position = vec4(a, 0., 1.); }`;

  const NOISE = `
float hash(vec2 p){ uvec2 q = uvec2(ivec2(floor(p))) * uvec2(1597334673U, 3812015801U); uint n = (q.x ^ q.y) * 1597334673U; return float(n) * (1. / 4294967295.); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y); }
const mat2 ROT = mat2(.8, .6, -.6, .8);
float fbm(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 4; i++) { s += a * noise(p); p = ROT * p * 2.07 + vec2(1.7, 9.2); a *= .5; } return s; }
float h1(float x){ return fract(sin(x * 127.1) * 43758.5453); }`;

  // SOFT COMPOSITIONAL GUIDANCE (?style=ribbons, the "hybrid"). The original
  // simulation below runs unchanged; guidance is an extra layer on top:
  //  - a guide curve y = gY(x), three layered sines whose amplitudes and
  //    phases evolve on slow / medium / bass-driven timescales;
  //  - the wave field rises with distance FROM that curve (instead of
  //    straight up), so filaments run along the gesture but still fold,
  //    curl and stretch with the noise;
  //  - a soft restoring force inside a band around the curve: particles move
  //    freely within it and are drawn back gently when they stray;
  //  - a travelling pinch along the curve makes the ribbon narrow, twist
  //    and widen, catching more light where it folds.
  const GUIDE_FN = `
uniform float u_guide, u_gBand, u_gPull, u_gWarp, u_gSwell, u_gArch, u_gLen, u_gFine;
uniform vec3 u_gA, u_gK, u_gPh, u_gTw;
// (u_gArch bows the whole gesture into an arc)
// THE FREE-DRAWN LINE: a smooth curve through 9 heights spread along the
// gesture (u_gSpan either side of the centre), each moving up and down on its
// own like a string; added to the layered sines
uniform float u_gH[9]; uniform float u_gSpan;
// TWO CURRENTS: a second formation follows the same guide plus an offset
// curve (9 heights, u_gO). Calm music keeps the offset a generous, steady
// gap; musical activity lets it swing through zero so the currents cross
// and intertwine. Each shader sets gSel per particle: 0 = first current,
// 1 = second (the pair sits either side of the guide).
uniform float u_gO[9]; uniform float u_twoOn, u_twoShare;
float formOf(float seed){ return u_twoOn > .5 && fract(sin(seed * 37.3 * 127.1) * 43758.5453) < u_twoShare ? 1. : 0.; }
float gSel = 0.;
float gHt(int i, int w){ int j = clamp(i, 0, 8); return w == 0 ? u_gH[j] : u_gO[j]; }
float gCurve(float x, int w, out float dydx){
  float u = clamp((x / u_gSpan * .5 + .5) * 8., 0., 8.);
  int i = int(min(floor(u), 7.)); float t = u - float(i);
  float p0 = gHt(i - 1, w), p1 = gHt(i, w), p2 = gHt(i + 1, w), p3 = gHt(i + 2, w);
  float a = -p0 + p2, b = 2. * p0 - 5. * p1 + 4. * p2 - p3, c = -p0 + 3. * p1 - 3. * p2 + p3;
  float inside = step(abs(x), u_gSpan);
  dydx = .5 * (a + 2. * b * t + 3. * c * t * t) * (4. / u_gSpan) * inside;
  return .5 * (2. * p1 + a * t + b * t * t + c * t * t * t);
}
float gLine(float x, out float dydx){
  float d0, d1;
  float y = gCurve(x, 0, d0);
  float o = u_twoOn > .5 ? gCurve(x, 1, d1) : (d1 = 0., 0.);
  float k = u_twoOn > .5 ? gSel - .5 : 0.;
  dydx = d0 + k * d1;
  return y + k * o;
}
float gY(float x){ float d; return u_gA.x * sin(u_gK.x * x + u_gPh.x) + u_gA.y * sin(u_gK.y * x + u_gPh.y) + u_gA.z * sin(u_gK.z * x + u_gPh.z) + u_gArch * x * x + gLine(x, d); }
float gDY(float x){ float d; gLine(x, d); return u_gA.x * u_gK.x * cos(u_gK.x * x + u_gPh.x) + u_gA.y * u_gK.y * cos(u_gK.y * x + u_gPh.y) + u_gA.z * u_gK.z * cos(u_gK.z * x + u_gPh.z) + 2. * u_gArch * x + d; }
// signed distance from the guide (approximate), in the guide's frame
// (the true nearest distance, found by checking nearby points along the
// curve: the old slope-corrected vertical gap badly underestimated it on
// steep stretches, so far-away particles counted as part of the wave)
float gDist(vec2 r){
  float y0 = gY(r.x), v = r.y - y0, best = abs(v);
  for (int k = -7; k <= 7; k++) {
    if (k == 0) continue;
    float x = r.x + float(k) * .05;
    best = min(best, length(r - vec2(x, gY(x))));
  }
  return sign(v) * best;
}
// 1 = full width; smaller where the ribbon pinches and turns over
float gPinch(float x){ return mix(1., .32 + .68 * abs(cos(u_gTw.y * x + u_gTw.z)), u_gTw.x); }`;

  const FIELD_FN = `
// Long wave lines that run across the screen (not closed loops): the field
// rises steadily in one direction, and noise bends the lines into waves.
float field(vec2 p, float ang, vec2 off){
  // LOW FREQUENCIES: deep, slow currents carry the whole field; large-scale
  // displacement that every strand rides on
  p += u_deep * (vec2(fbm(p * .35 + vec2(u_deepPh, 2.1)), fbm(p * .35 + vec2(7.4, -u_deepPh))) - .47) * 2.;
  float ca = cos(ang), sa = sin(ang);
  vec2 r = mat2(ca, sa, -sa, ca) * p;
  vec2 q = r * u_freq + off;
  // the waves bend and fold (midrange, and the mood's curvature)
  // (guided: the finer octave, which makes filaments cross at odd angles,
  // is scaled by u_gFine)
  float w = fbm(q * .55 + vec2(u_time * .018, 1.7))
          + .5 * (u_guide > .5 ? u_gFine : 1.) * fbm(q * 1.1 + vec2(-u_time * .025, 8.3) + fbm(q * .4 + 3.1));
  // a slow swell rolling along them (bass)
  float swell = u_bassAmp * sin(r.x * 2.2 + u_bassPhase);
  float rise = r.y;
  if (u_guide > .5) {
    // guided: rise with distance from the guide curve, compressed where it
    // pinches (so the ribbon narrows and turns over there)
    vec2 rg = mat2(ca, sa, -sa, ca) * (p - u_center);
    rise = gDist(rg) / gPinch(rg.x);
  }
  // (guided: the noise folds filaments WITHIN the gesture rather than
  // displacing whole lines away from it; the large-scale motion comes from
  // the guide itself, which keeps both forces in agreement)
  float gw = u_guide > .5 ? u_gWarp : 1., gs = u_guide > .5 ? u_gSwell : 1.;
  return rise * u_freq * .9 + u_warp * w * gw + swell * gs;
}`;

  // 1. Move every particle.
  const SIM = `#version 300 es
precision highp float;
uniform sampler2D u_state;
uniform float u_time, u_dt, u_asp;
uniform float u_freq, u_warp, u_levels, u_pull, u_flow, u_dust, u_spread, u_bassAmp, u_bassPhase;
uniform vec2 u_center, u_seedOff; uniform float u_ang, u_thick, u_cross, u_crossAng, u_turb, u_strands, u_deep, u_deepPh, u_loosen;
uniform float u_spine, u_spinePos; // CORE STRAND: share of particles in it, and where across the wave
uniform float u_sideThin;          // SIDE WAVES: their thickness relative to the main wave
uniform float u_sideShare;         // SIDE WAVES: share of particles that live on them
uniform float u_sideGap;           // SIDE WAVES: how far out they run (fraction of the spacing between wave lines)
uniform vec4 u_rip[4];
layout(location = 0) out vec4 o;
layout(location = 1) out vec4 o2; // per particle: how much it belongs to a side wave
${NOISE}
${GUIDE_FN}
${FIELD_FN}
float life(float seed){ return 5. + 9. * h1(seed * 3.1); }
void main(){
  vec4 s = texelFetch(u_state, ivec2(gl_FragCoord.xy), 0);
  vec2 p = s.xy; float age = s.z, seed = s.w;
  gSel = formOf(seed); // which current this particle belongs to
  float e = .003;
  // STORMY: some particles follow a second set of currents that cross the first
  bool crossing = h1(seed * 5.9) < u_cross;
  float ang = crossing ? u_ang + u_crossAng : u_ang;
  vec2 off = u_seedOff + (crossing ? vec2(17.3, -4.1) : vec2(0.));
  // SIDE WAVES have their own particles: born on the neighbouring wave
  // lines and streaming along them, so they are evenly filled like the main
  // wave (not just strays knocked out of it)
  bool sidePop = u_guide > .5 && h1(seed * 23.1) < u_sideShare;
  float n = field(p, ang, off);
  vec2 g = vec2(field(p + vec2(e, 0.), ang, off) - n, field(p + vec2(0., e), ang, off) - n) / e;
  float g2 = dot(g, g) + 1e-3;
  // pulled onto the nearest wave line (a contour of the field)...
  // each particle sits a little off its line; louder music makes the band
  // of particles around each wave wider, so the waves get thicker
  // Each wave is a bundle of strands: tender music has only a few, with
  // clear gaps between them (fine filaments); other moods have many, which
  // blend into a silky ribbon.
  float lane = (floor(h1(seed * 4.3) * u_strands) + .5) / u_strands - .5;
  // CORE STRAND: some particles gather into one lane that grounds the wave
  if (h1(seed * 19.7) < u_spine) lane = u_spinePos;
  // SIDE WAVES (the smaller waves either side of the main one) are drawn
  // thinner and are pushed around less, so they stay clean lines. Which
  // wave a particle belongs to is read from the field itself: the main
  // wave is the wave line passing nearest the guide at this point, so the
  // main wave is never mistaken for a side wave where it strays from the
  // guide.
  float sideK = 0.;
  if (u_guide > .5) {
    float ca0 = cos(u_ang), sa0 = sin(u_ang);
    mat2 R0 = mat2(ca0, sa0, -sa0, ca0);
    float gx = (R0 * (p - u_center)).x;
    vec2 pg = u_center + transpose(R0) * vec2(gx, gY(gx));
    float guideLevel = field(pg, ang, off) * u_levels + .5 * u_guide - .5;
    float myLine = floor(n * u_levels + lane * u_thick + .5 * u_guide - .5 + .5);
    // only the wave line nearest the guide is the current (a line two-thirds
    // of a step or more away is hidden; exactly between two lines both show,
    // softly, so the hand-over is smooth)
    sideK = smoothstep(.44, .58, abs(myLine - guideLevel));
  }
  // a side-wave particle follows a line parallel to the main wave, a
  // fraction of the way to the next wave line (one or two steps out, on a
  // side fixed per particle): close, clean, and the same shape
  float sideOff = 0.;
  if (sidePop) {
    float sgn = h1(seed * 29.3) < .5 ? -1. : 1., order = h1(seed * 31.7) < .75 ? 1. : 2.;
    sideOff = sgn * order * u_sideGap;
    sideK = 1.;
  }
  float d = fract(n * u_levels + lane * u_thick * mix(1., u_sideThin, sideK) + sideOff + .5 * u_guide) - .5;
  vec2 toLine = (-d / u_levels) * g / g2;
  // ...and streaming along it
  // half the particles flow each way along the waves, so the light builds
  // evenly across the screen instead of piling up downstream
  vec2 along = vec2(-g.y, g.x) / sqrt(g2) * (h1(seed * 11.3) < .5 ? -1. : 1.);
  // some particles (more with the highs) drift off the lines as dust
  float dusty = step(1. - u_dust, h1(seed * 7.7));
  if (sidePop) dusty = 0.; // side waves stay clean lines (no drifting dust)
  // background particles (see the point shader) drift more slowly: parallax
  float layerSpeed = h1(seed * 6.1) < .45 ? .6 : 1.;
  // QUIET / SILENCE: the lines loosen their hold, so strands slowly dissolve
  vec2 v = toLine * u_pull * (1. - .85 * dusty) * (1. - .75 * u_loosen) + along * u_flow * (1. + .5 * dusty) * layerSpeed;
  // PERCUSSION: ripples travel outward through the strands, nudging them
  // across their lines; the lines then draw them back
  vec2 nrm = g / sqrt(g2);
  for (int i = 0; i < 4; i++) {
    vec4 R = u_rip[i];
    if (R.w <= 0.) continue;
    float dd = length(p - R.xy) - R.z * .42;
    v += nrm * R.w * exp(-dd * dd / .004) * sin(dd * 55.) * exp(-R.z * .9);
  }
  // TURBULENCE: layered eddies that push particles off their lines
  if (u_turb > .001) {
    vec2 tq = p * 3.2 + u_seedOff;
    vec2 eddy = vec2(fbm(tq + vec2(u_time * .21, 0.)), fbm(tq + vec2(5.2, -u_time * .19))) - .47;
    v += eddy * u_turb * .55 * (1. - .8 * sideK);
  }
  // GUIDANCE: free inside the band around the guide; outside it, a soft
  // force draws particles back toward the composition
  if (u_guide > .5 && !sidePop) {
    float ca = cos(u_ang), sa = sin(u_ang);
    mat2 Rm = mat2(ca, sa, -sa, ca);
    vec2 rg = Rm * (p - u_center);
    float gd = gDist(rg);
    float ex = clamp(gd - clamp(gd, -u_gBand, u_gBand), -.3, .3);
    vec2 nR = normalize(vec2(-gDY(rg.x), 1.));
    v -= transpose(Rm) * nR * ex * u_gPull;
  }
  // the waves spread out as the music fills out, and gather when it's sparse
  vec2 c = p - u_center;
  vec2 cn = abs(c / vec2(u_spread * u_asp * .6, u_spread * .6));
  if (u_guide > .5) {
    // guided: the same soft rectangle, but aligned with the gesture
    float ca = cos(u_ang), sa = sin(u_ang);
    cn = abs((mat2(ca, sa, -sa, ca) * c) / vec2(u_spread * u_gLen * .6, u_spread * .6 + u_gBand));
  }
  float r = pow(pow(cn.x, 4.) + pow(cn.y, 4.), .25); // a soft rectangle, reaching the corners
  v -= c * max(r - 1., 0.) * .6;
  p += v * u_dt;
  age += u_dt;
  bool out_ = abs(p.x) > u_asp * .62 || abs(p.y) > .62;
  if (age > life(seed) || out_) {
    // reborn somewhere inside the current spread
    // reborn anywhere inside the current spread, evenly
    vec2 j = vec2(h1(seed + u_time * 1.3), h1(seed * 1.7 + u_time)) * 2. - 1.;
    p = u_center + j * vec2(u_spread * u_asp * .6, u_spread * .6) * .95;
    if (u_guide > .5) {
      // guided: reborn along the gesture, within its band
      float ca = cos(u_ang), sa = sin(u_ang);
      float rx = j.x * u_spread * u_gLen * .6;
      vec2 rg = vec2(rx, gY(rx) + j.y * u_gBand * .8);
      if (sidePop) {
        // reborn near its line: the spacing between wave lines here,
        // measured across the guide, times its offset
        float D = gPinch(rx) / max(u_levels * u_freq * .9, .2);
        vec2 nR = normalize(vec2(-gDY(rx), 1.));
        rg = vec2(rx, gY(rx)) + nR * (-sideOff * D + j.y * u_gBand * .1);
      }
      p = u_center + transpose(mat2(ca, sa, -sa, ca)) * rg;
    }
    age = 0.;
  }
  o = vec4(p, age, seed);
  o2 = vec4(sideK, 0., 0., 1.);
}`;

  // 2s. SILK: the direction and bend of the wave line each particle is on,
  // read from the same field the simulation uses (rendering only).
  const TAN = `#version 300 es
precision highp float;
uniform sampler2D u_state;
uniform float u_time, u_freq, u_warp, u_bassAmp, u_bassPhase, u_deep, u_deepPh, u_ang, u_cross, u_crossAng;
uniform vec2 u_center, u_seedOff;
out vec4 o;
${NOISE}
${GUIDE_FN}
${FIELD_FN}
float gmag;
vec2 tang(vec2 p, float ang, vec2 off){
  // (a wide, centred difference: the direction of the wave over a stroke's
  // length, not every small ripple in it, so strokes run smooth and parallel)
  float e = .014;
  vec2 g = vec2(field(p + vec2(e, 0.), ang, off) - field(p - vec2(e, 0.), ang, off),
                field(p + vec2(0., e), ang, off) - field(p - vec2(0., e), ang, off)) / (2. * e);
  gmag = length(g);
  return normalize(vec2(-g.y, g.x) + 1e-7);
}
void main(){
  vec4 s = texelFetch(u_state, ivec2(gl_FragCoord.xy), 0);
  gSel = formOf(s.w);
  bool crossing = h1(s.w * 5.9) < u_cross;
  float ang = crossing ? u_ang + u_crossAng : u_ang;
  vec2 off = u_seedOff + (crossing ? vec2(17.3, -4.1) : vec2(0.));
  vec2 t = tang(s.xy, ang, off);
  float gm = gmag;
  float h = .04;
  vec2 t2 = tang(s.xy + t * h, ang, off);
  if (dot(t, t2) < 0.) t2 = -t2;
  float k = clamp((t.x * t2.y - t.y * t2.x) / h, -40., 40.); // signed curvature
  o = vec4(t, k, gm);
}`;

  // 2a. Fade the trails a little each frame.
  const FADE = `#version 300 es
precision highp float;
uniform sampler2D u_prev; uniform vec2 u_res; uniform float u_keep;
out vec4 o;
void main(){ o = vec4(texture(u_prev, gl_FragCoord.xy / u_res).rgb * u_keep, 1.); }`;

  // 2b. Draw the particles as points of light.
  const PTS_VS = `#version 300 es
precision highp float;
uniform sampler2D u_state; uniform int u_w; uniform float u_asp, u_size, u_spread, u_visible, u_ang;
uniform float u_mat, u_strands, u_cross, u_time;
uniform float u_spine, u_coreBright, u_coreSize; // CORE STRAND
uniform float u_sideVis; // SIDE WAVES: how much they show
uniform sampler2D u_side;  // per particle: how much it belongs to a side wave (from the simulation)
uniform float u_sideShare; // SIDE WAVES: share of particles that live on them
${GUIDE_FN}
uniform vec2 u_center;
out float v_a; out float v_s; out float v_acc; out float v_layer; out float v_sharp; out vec2 v_pos; out float v_sig; out float v_form;
out vec3 v_dbg; uniform float u_dustD; // DIAGNOSTIC: what kind of particle this is
uniform float u_sheet; out float v_along; out float v_spark; // SILKY THREADS
#ifdef SEG
#define NSEG 8
uniform sampler2D u_tan; uniform vec2 u_res; uniform float u_lineW, u_len, u_dust, u_arcFocus; uniform int u_stride;
out float v_d; out float v_w;
#endif
float h1(float x){ return fract(sin(x * 127.1) * 43758.5453); }
void main(){
#ifdef SEG
  int id = gl_InstanceID * u_stride; // long strokes: only every few particles need one
#else
  int id = gl_VertexID;
#endif
  ivec2 ij = ivec2(id % u_w, id / u_w);
  vec4 s = texelFetch(u_state, ij, 0);
  gSel = formOf(s.w);
  v_form = gSel;
  // DIAGNOSTIC colours: green = first current, blue = second current,
  // red = dust, yellow = on a neighbouring wave line (being hidden),
  // magenta = far from its current (being hidden)
  v_dbg = gSel > .5 ? vec3(.3, .55, 1.) : vec3(.3, 1., .4);
  if (h1(s.w * 7.7) > 1. - u_dustD) v_dbg = vec3(1., .25, .2);
  // SILKY THREADS: where along the wave this is (for a colour gradient), and
  // whether it is a speck of high-frequency dust (drawn as a sparkle)
  { float ca = cos(u_ang), sa = sin(u_ang);
    v_along = clamp(.5 + .5 * (mat2(ca, sa, -sa, ca) * (s.xy - u_center)).x / max(u_spread * u_asp * .6, .1), 0., 1.); }
  v_spark = u_sheet * step(1. - u_dustD, h1(s.w * 7.7));
  float life = 5. + 9. * h1(s.w * 3.1);
  float env = smoothstep(0., 2.5, s.z) * (1. - smoothstep(life - 2.5, life, s.z));
  v_a = env;
  // thin out softly toward the edge of the spread
  vec2 cn = abs((s.xy - u_center) / vec2(u_spread * u_asp * .6, u_spread * .6));
  float r = pow(pow(cn.x, 4.) + pow(cn.y, 4.), .25);
  v_a *= 1. - smoothstep(.7, 1.1, r);
  v_s = s.w;
  v_pos = s.xy;
  float expr = 1.; // how expressive this spot is (the guide's core and folds)
  if (u_guide > .5 && h1(s.w * 23.1) < u_sideShare) {
    // a side-wave particle: its own amount of light, thin and quiet
    // (no fading with distance from the main gesture: it lives away from it)
    v_a *= u_sideVis * .6;
#ifdef SEG
    v_a *= .15; // (silk streaks on side waves read as stray dashes: keep them faint)
#endif
  } else if (u_guide > .5) {
    // the core of the gesture is brightest; filaments that wander out from
    // it are fainter; where the ribbon pinches and folds it catches light
    float ca = cos(u_ang), sa = sin(u_ang);
    vec2 rg = mat2(ca, sa, -sa, ca) * (s.xy - u_center);
    float gd = gDist(rg) / (u_gBand * .8);
    v_a *= (.3 + .7 * exp(-gd * gd)) * (1. + .7 * (1. - gPinch(rg.x)));
    // stray main-wave particles that drift onto other wave lines are hidden
    // (they made the side waves look scrappy); the side waves have their own
    float sk = texelFetch(u_side, ij, 0).x;
    if (sk > .05) v_dbg = vec3(1., .9, .2);
    v_a *= 1. - sk;
    // small groups that stray well clear of the ribbon fade away rather than
    // leaving short comb-like trails out in the dark
    if (abs(gd) > .85) v_dbg = vec3(1., .3, 1.);
    v_a *= 1. - smoothstep(.85, 1.25, abs(gd));
    expr = exp(-gd * gd * 1.6) * (.6 + 1.4 * (1. - gPinch(rg.x)));
  }
  // TENDER: only some particles are drawn, so the filaments are sparse
  v_a *= step(h1(s.w * 2.9), u_visible);
  v_acc = step(h1(s.w * 13.7), .035); // a few particles can carry luminous accents

  // DEPTH: background (45%), middle (42%), foreground (13%)
  float lh = h1(s.w * 6.1);
  float layer = lh < .45 ? 0. : lh < .87 ? 1. : 2.;
  // the core strand sits in the middle layer (no parallax, so it stays one line)
  bool core = h1(s.w * 19.7) < u_spine;
  if (core) layer = 1.;
  v_layer = layer;
  vec2 pos = s.xy;
  // the background sits a little further back: drawn slightly closer to the
  // centre (parallax) and fainter; the foreground slightly forward
  float par = layer == 0. ? .9 : layer == 2. ? 1.04 : 1.;
  pos = u_center + (pos - u_center) * par;
  float size = layer == 0. ? .75 : layer == 2. ? 1.35 : 1.;
  v_sharp = layer == 0. ? 0. : layer == 2. ? 1. : .55;
  v_a *= layer == 0. ? .45 : layer == 2. ? 1.15 : 1.;
  if (core) { v_sharp = 1.; size *= u_coreSize; v_a *= u_coreBright; }
  v_sig = 0.;

  // SILK MATERIAL (rendering only; the particles move exactly the same).
  // Three tiers of the same particles: most become fine, faint supporting
  // filaments with uneven visibility; a few become crisp signature
  // filaments along the expressive curves; the soft atmospheric veil is
  // made from all of them in the output pass.
  if (u_mat > .5) {
    float sig = step(h1(s.w * 17.3), .06) * step(.5, layer);
    // supporting filaments: visibility varies by strand lane (so the lanes
    // are no longer evenly spaced lines), drifting slowly over time, and
    // per particle; one flow direction and the crossing currents recede,
    // so intersecting trails stop competing
    float laneI = floor(h1(s.w * 4.3) * u_strands);
    float lr = h1(laneI * 7.31 + 1.7);
    float laneW = smoothstep(.1, .9, lr) * (.55 + .45 * sin(u_time * (.05 + .08 * h1(laneI * 3.1)) + lr * 6.28));
    float pv = pow(h1(s.w * 8.7), 1.6);
    float dirW = h1(s.w * 11.3) < .5 ? 1. : .45;
    float crossW = h1(s.w * 5.9) < u_cross ? .4 : 1.;
    float support = .5 * (.12 + 1.1 * laneW) * (.35 + .9 * pv) * dirW * crossW;
    // signature filaments: luminous and sharp, strongest where the
    // gesture is most expressive; a few stay present even elsewhere
    float signature = 1.6 * (.2 + .8 * clamp(expr, 0., 1.6));
    v_a *= mix(support, signature, sig);
    v_sig = sig;
    v_sharp = mix(v_sharp * .3, .85, sig);
    // taper: fine at the start and end of each particle's life
    size *= mix(.62 * (.55 + .45 * env), 1.45, sig);
  }

#ifdef SEG
  // SILK: each particle draws a short, tapered arc of light along the wave
  // line it sits on, bent with the line's curvature. Overlapping arcs from
  // neighbouring particles join into smooth, continuous filaments that
  // follow the ribbon's current shape (instead of the paths particles took
  // while the ribbon moved, which is what crosshatched).
  vec4 tk = texelFetch(u_tan, ij, 0);
  vec2 t = tk.xy, nr = vec2(-t.y, t.x);
  float len = u_len * par * mix(.7 + .6 * h1(s.w * 9.4), 1.7, v_sig);
  // dust drifting off the lines stays a short, faint mote
  float dusty = step(1. - u_dust, h1(s.w * 7.7));
  len *= 1. - .8 * dusty; v_a *= 1. - .65 * dusty;
  // where the lines bunch into a knot their direction is unreliable: fade
  v_a *= smoothstep(.15, .6, tk.w) / (1. + .15 * tk.z * tk.z * len * len);
  float k = clamp(tk.z, -2.5 / len, 2.5 / len);
  int seg = gl_VertexID / 2;
  float u = float(seg) / float(NSEG);
  float x = (u - .5) * len, th = k * x;
  vec2 P = pos + t * x + nr * (.5 * k * x * x);
  vec2 dir = normalize(t + nr * th);
  float taper = sin(3.14159 * u);
  vec2 q = P * u_res.y;                      // world -> pixels (isotropic)
  float w = u_lineW * size * (.7 + .6 * h1(s.w * 5.3)) * (.35 + .65 * taper);
  float side = (gl_VertexID & 1) == 0 ? -1. : 1.;
  float e = w + 1.;
  q += vec2(-dir.y, dir.x) * side * e;
  v_d = side * e; v_w = w;
  v_a *= taper * taper;
  // GALLERY: crisp accents gather at the concentrated bends and folds;
  // elsewhere they fade, so the detail blends into the light around it
  v_a *= mix(1., smoothstep(.35, 1.3, expr) * 1.8, u_arcFocus);
  gl_Position = vec4(q / (.5 * u_res), 0., 1.);
#else
  gl_Position = vec4(pos.x / (u_asp * .5), pos.y / .5, 0., 1.);
  gl_PointSize = u_size * size * (.7 + .6 * h1(s.w * 5.3));
#endif
}`;
  const PTS_FS = `#version 300 es
precision highp float;
uniform vec3 u_colA, u_colB, u_colAcc; uniform float u_twoTint; uniform float u_bright, u_accent, u_lumin, u_shimmer, u_time, u_irid;
in float v_a; in float v_s; in float v_acc; in float v_layer; in float v_sharp; in vec2 v_pos; in float v_sig; in float v_form;
in vec3 v_dbg; uniform float u_dbgView;
uniform float u_sheet; in float v_along; in float v_spark;
#ifdef SEG
in float v_d; in float v_w;
#endif
// rotate a colour's hue (YIQ), keeping its brightness
vec3 hueRot(vec3 c, float a){
  vec3 y = mat3(.299, .596, .211, .587, -.274, -.523, .114, -.322, .312) * c;
  float cs = cos(a), sn = sin(a);
  y.yz = vec2(y.y * cs - y.z * sn, y.y * sn + y.z * cs);
  return max(mat3(1., 1., 1., .956, -.272, -1.106, .621, -.647, 1.703) * y, 0.);
}
out vec4 o;
float h1(float x){ return fract(sin(x * 127.1) * 43758.5453); }
void main(){
#ifdef SEG
  // coverage across the line (box-filtered, so hairlines stay smooth)
  float disc = clamp(v_w + .5 - abs(v_d), 0., 1.);
#else
  vec2 c = gl_PointCoord - .5;
  float rr = length(c);
  // sharper points in front, softer behind
  float disc = mix(exp(-rr * rr * 14.), smoothstep(.5, .15, rr), v_sharp);
#endif
  vec3 col = mix(u_colA, u_colB, h1(v_s * 9.1));
  // TWO CURRENTS: each leans toward its own colour; where they cross, the light mixes
  col = mix(col, v_form > .5 ? mix(u_colB, u_colA, .2 * h1(v_s * 9.1)) : mix(u_colA, u_colB, .2 * h1(v_s * 9.1)), u_twoTint);
  // IRIDESCENCE: an understated hue drift across the field and between
  // fibres, within the palette (u_irid = max shift in radians; 0 = off)
  if (u_irid > 0.) col = hueRot(col, u_irid * sin(dot(v_pos, vec2(3.1, 2.3)) + u_time * .07 + h1(v_s * 3.3) * 1.2));
  vec3 lit = col * (.6 + .8 * h1(v_s * 2.3));
  // TONAL ACCENTS: a few strands carry a lighter shade of their own colour,
  // revealed as the music grows more intense
  float tone = step(h1(v_s * 21.7), .07) * step(.5, v_layer);
  lit = mix(lit, mix(col, vec3(1., .97, .92), .45) * 1.6, tone * u_lumin * .8);
  // HIGH FREQUENCIES: a fine, fleeting shimmer on the surface of the
  // strands (each particle catching a little more or less light, changing
  // several times a second), like light moving over silk
  float fl = h1(v_s * 31.7 + floor(u_time * 9. + h1(v_s * 3.3) * 9.) * 1.618);
  lit *= 1. + u_shimmer * (fl * fl * 2.2 - .55) * step(.5, v_layer);
  // STORMY / RESTLESS: occasional luminous accent strands
  lit += u_colAcc * v_acc * u_accent * 4.;
  // signature filaments hold a little more of their own colour's light
  lit = mix(lit, col * 1.25, v_sig);
  if (u_sheet > .5) {
    // a gentle gradient along each wave, from one colour into the other
    vec3 grad = mix(u_colA, u_colB, smoothstep(.1, .9, v_along));
    lit = mix(lit, grad * (.6 + .8 * h1(v_s * 2.3)), .45);
    // high-frequency dust: tiny, crisp, twinkling points of light
#ifndef SEG
    if (v_spark > .5) {
      float tw = .35 + .65 * pow(.5 + .5 * sin(u_time * (3. + 4. * h1(v_s * 5.1)) + v_s * 40.), 3.);
      lit = mix(lit, vec3(1., .95, .92), .35) * 2.2 * tw;
      disc = smoothstep(.5, .1, rr);
    }
#endif
  }
  if (u_dbgView > .5) lit = v_dbg * 1.6; // DIAGNOSTIC: colour by kind
  o = vec4(lit * u_bright * v_a * disc, 1.);
}`;

  // 2c. A soft glow source: a quarter-size copy of only the brightest light.
  const GLOW = `#version 300 es
precision highp float;
uniform sampler2D u_light; uniform vec2 u_px; uniform float u_thresh;
out vec4 o;
void main(){
  vec2 uv = gl_FragCoord.xy * u_px;
  vec3 a = vec3(0.);
  for (int i = 0; i < 4; i++) for (int j = 0; j < 4; j++)
    a += texture(u_light, uv + (vec2(i, j) - 1.5) * u_px * .25).rgb;
  a /= 16.;
  float l = dot(a, vec3(.3, .59, .11));
  o = vec4(u_thresh > 0. ? a * smoothstep(u_thresh, u_thresh * 2.5, l) : a, 1.);
}`;

  // 3. Tone map, warm crests, stars and film grain.
  const OUT = `#version 300 es
precision highp float;
uniform sampler2D u_light, u_glow, u_veil, u_arcs; uniform vec2 u_res, u_gpx, u_vpx; uniform float u_time, u_exposure, u_lumin, u_glowAmt, u_veilAmt, u_trailAmt, u_arcOn; uniform vec3 u_base;
uniform float u_compress; // SHEER: highlight compression (0 = off)
uniform float u_sat;      // colour saturation (1 = as before)
uniform float u_yshift;   // steer yellow/olive hues toward amber/peach (0 = off)
// GALLERY treatment (each 0 = off, grain 1 = as before)
uniform float u_toe, u_lc, u_halation, u_split, u_drift, u_grain;
const mat3 TOYIQ = mat3(.299, .596, .211, .587, -.274, -.523, .114, -.322, .312);
const mat3 FROMYIQ = mat3(1., 1., 1., .956, -.272, -1.106, .621, -.647, 1.703);
out vec4 o;
float hash(vec2 p){ uvec2 q = uvec2(ivec2(floor(p))) * uvec2(1597334673U, 3812015801U); uint n = (q.x ^ q.y) * 1597334673U; return float(n) * (1. / 4294967295.); }
void main(){
  vec2 uv = gl_FragCoord.xy / u_res;
  vec3 L = texture(u_light, uv).rgb;
  // SELECTIVE LUMINOSITY: where strands converge and overlap the light builds
  // up faster than it adds; intense music reveals this, quiet music doesn't
  float ll = dot(L, vec3(.3, .59, .11));
  L *= 1. + u_lumin * 2.4 * smoothstep(.1, .8, ll);
  // particle trails, weighted on their own
  vec3 T = L;
  L = T * u_trailAmt;
  // SOFT DIFFUSED LIGHT around the most luminous filaments (wide, faint)
  vec3 G = vec3(0.);
  for (int i = 0; i < 12; i++) {
    float a = float(i) * .5236, rad = (i % 2 == 0) ? 2.5 : 5.;
    G += texture(u_glow, uv + vec2(cos(a), sin(a)) * rad * u_gpx).rgb;
  }
  G += texture(u_glow, uv).rgb * 2.;
  L += G / 14. * u_glowAmt;                              // glow
  if (u_arcOn > 0.) L += texture(u_arcs, uv).rgb;         // SILK: this frame's strokes
  // SILK: ATMOSPHERIC VEIL. A wide, faint translucent haze of coloured light
  // made from the filaments themselves (no fog of its own): it gathers
  // where they are dense and falls away fast where they aren't, so the
  // black ground and the negative space stay clean. Sharp detail on top is
  // untouched (no global blur).
  if (u_veilAmt > 0.) {
    vec3 V = texture(u_veil, uv).rgb * 2.;
    for (int i = 0; i < 12; i++) {
      float a = float(i) * .5236 + .26, rad = (i % 2 == 0) ? 2.2 : 4.6;
      V += texture(u_veil, uv + vec2(cos(a), sin(a)) * rad * u_vpx).rgb;
    }
    V /= 14.;
    float vl = dot(V, vec3(.3, .59, .11));
    L += V * smoothstep(.004, .05, vl) * u_veilAmt;           // veil
  }
  // GALLERY 2, selective light: faint, diffuse light is held lower, so the
  // shadows stay rich and the darkness generous, while the focal areas
  // keep their brightness
  if (u_toe > 0.) {
    float lm = dot(L, vec3(.3, .59, .11));
    // (eased in quiet music, which is already restrained, so it never fades out)
    L *= mix(1. - u_toe * (.35 + .65 * u_lumin), 1., smoothstep(.03, .5, lm));
  }
  // GALLERY 5, local contrast: light set against its own soft surround (the
  // veil source), so concentrated bends read clearly and diffuse stretches
  // fall back; scaled by brightness so faint edges dissolve gently
  if (u_lc > 0. && u_veilAmt > 0.) {
    vec3 S = texture(u_veil, uv).rgb;
    float lm = dot(L, vec3(.3, .59, .11));
    L = max(L + (L - S * 1.3) * u_lc * smoothstep(.06, .5, lm), 0.);
  }
  // GALLERY 3, halation: a warm, slightly irregular bleed around only the
  // strongest highlights (the thresholded glow source), carrying a little
  // of their own colour out beyond them
  if (u_halation > 0.) {
    vec3 H = vec3(0.);
    for (int i = 0; i < 10; i++) {
      float a = float(i) * .628 + 1.2 * sin(uv.x * 6.1 + uv.y * 4.3 + u_time * .05);
      float rad = 4.5 + 2.5 * sin(uv.y * 8.7 - uv.x * 3.9 + float(i) * 1.7);
      H += texture(u_glow, uv + vec2(cos(a), sin(a)) * rad * u_gpx).rgb;
    }
    H /= 10.;
    float hl = dot(H, vec3(.3, .59, .11));
    L += mix(H, hl * vec3(1.2, .7, .48), .5) * u_halation;
  }
  // SHEER: compress the brightest light (above a knee) by luminance only, so
  // the brightest regions keep their colour and detail instead of burning
  // out to white
  if (u_compress > 0.) {
    float lm = dot(L, vec3(.3, .59, .11)), k = .45;
    if (lm > k) L *= (k + (lm - k) / (1. + (lm - k) * u_compress * 2.)) / lm;
  }
  // (stars are drawn afterwards as small points; see STAR_VS/STAR_FS)
  vec3 tm = 1. - exp(-L * u_exposure);
  // where light piles up on a crest it warms toward soft white
  float crest = smoothstep(.45, 1., dot(tm, vec3(.3, .59, .11)));
  tm = mix(tm, vec3(1., .93, .82) * max(tm.r, max(tm.g, tm.b)), crest * .55 * (1. - .7 * u_compress));
  // SATURATION: richer colour at the same brightness (luminance kept);
  // eased off in the very brightest light so crests don't clip
  float Y = dot(tm, vec3(.3, .59, .11));
  float satK = mix(u_sat, 1. + (u_sat - 1.) * .4, smoothstep(.6, .95, Y));
  // keep golds from turning olive: yellows and greens are turned toward
  // amber/peach and saturated less
  if (u_yshift > 0.) {
    vec3 q = mat3(.299, .596, .211, .587, -.274, -.523, .114, -.322, .312) * tm;  // YIQ
    float h = atan(q.z, q.y), c = length(q.yz);
    float yel = smoothstep(-.15, -.55, h) * (1. - smoothstep(-2.3, -2.7, h));
    h += yel * u_yshift;
    satK = mix(satK, 1., yel * .6);
    q.yz = vec2(cos(h), sin(h)) * c;
    tm = max(mat3(1., 1., 1., .956, -.272, -1.106, .621, -.647, 1.703) * q, 0.);
  }
  tm = clamp(mix(vec3(Y), tm, satK), 0., 1.);
  // GALLERY 4, nuanced colour: like split-toning a print, the brighter
  // light leans toward amber and rose, the dimmer toward mauve and violet,
  // with a slow spatial drift so warm and cool coexist within one
  // formation. Only the hue direction moves (within the palette's own warm
  // to cool arc), never the brightness, and only part of the way.
  if (u_split > 0.) {
    vec3 q = TOYIQ * tm;
    float c = length(q.yz);
    float drift = .5 * sin(uv.x * 2.3 + uv.y * 1.7 + u_time * .021) + .3 * sin(uv.y * 3.1 - uv.x * 1.4 - u_time * .016);
    float warmth = clamp(smoothstep(.12, .7, q.x) + u_drift * drift, 0., 1.);
    float ta = mix(1.3, .12, warmth);              // mauve .. amber-rose (YIQ hue angle)
    q.yz = mix(q.yz, vec2(cos(ta), sin(ta)) * c, u_split * .45);
    tm = clamp(FROMYIQ * q, 0., 1.);
  }
  vec3 col = u_base + tm;
  float gf = floor(u_time * 12.);
  float g = hash(gl_FragCoord.xy + fract(gf * .618) * vec2(311., 173.) + vec2(mod(gf, 97.), 0.)) - .5;
  float lum = dot(col, vec3(.3, .59, .11));
  col += g * (.022 + .09 * lum) * u_grain;   // GALLERY: grain (1 = as before)
  o = vec4(col, 1.);
}`;

  // 4. Stars, drawn once each as a small point (much cheaper than checking
  // every star at every pixel), hidden where the light behind them is bright.
  const STAR_VS = `#version 300 es
precision highp float;
uniform vec4 u_stars[${MAXS}]; uniform vec2 u_res;
out vec4 v_star;
void main(){
  vec4 S = u_stars[gl_VertexID];
  v_star = S;
  gl_Position = vec4(S.xy / u_res * 2. - 1., 0., 1.);
  gl_PointSize = S.z * 6. + 1.;
}`;
  const STAR_FS = `#version 300 es
precision highp float;
uniform sampler2D u_light; uniform vec2 u_res; uniform float u_exposure;
in vec4 v_star;
out vec4 o;
void main(){
  float d = length(gl_FragCoord.xy - (v_star.xy));
  float z = v_star.z;
  float clear = 1. - smoothstep(.05, .45, dot(texture(u_light, gl_FragCoord.xy / u_res).rgb, vec3(.3, .59, .11)));
  float s = v_star.w * clear * (smoothstep(z, z * .3, d) + .25 * exp(-d * d / (z * z * 4.)));
  o = vec4(vec3(.9, .93, 1.) * (1. - exp(-s * u_exposure)), 1.);
}`;

  // Tuning for the soft guidance (?style=ribbons). Distances are in screen
  // heights. Three timescales: slow (the main sweep), medium (folds and the
  // travelling pinch, driven by mids/energy) and bass (a rolling swell).
  const GUIDE = {
    // (speeds are kept below what the particles can follow, so the gesture
    // bends and travels without tearing apart)
    sweepAmp: 0.01, sweepAmpVol: 0.05, sweepCycles: 1.0, sweepSpeed: 0.04, sweepSpeedEnergy: 0.04,
    foldAmp: 0.065, foldAmpMid: 0.09, foldK: 2.1, foldSpeed: 0.08, foldSpeedMid: 0.22,
    rollAmp: 0.025, rollAmpBass: 0.1, rollK: 0.6, rollSpeed: 0.3,
    pinch: 0.5, pinchTension: 0.25, pinchK: 1.3, pinchSpeed: 0.08, pinchSpeedEnergy: 0.15,
    turb: 0.3,          // share of the original eddy turbulence kept
    band: 0.12, bandLush: 0.08, bandVol: 0.06, // free-movement band around the guide
    warp: 0.3, swell: 0.4, // share of the original noise warp / bass swell kept inside the band
    pull: 1.5,          // strength of the soft restoring force outside the band
    wander: 0.35,       // how much of the original directional wander remains

    // VARIETY. Each refinement is independent; set its amount to 0 to turn
    // it off. All evolve continuously from slow noise (minutes), never switch.
    orient: 0.3,        // rad: how far the gesture's axis turns (diagonal..near-vertical)
    orientSpeed: 0.011, //   how quickly it turns
    arch: 0.45,         // bow into sweeping arcs (curvature at the ends)
    archSpeed: 0.009,
    scaleRange: 0.35,   // scale drift: 1 +/- this (intimate .. expansive)
    scaleEnergy: 0.25,  //   energetic music opens it up a little more
    scaleSpeed: 0.008,
    curl: 0.95,         // occasional swelling of the folds into curls/overlaps
    curlSpeed: 0.014,
    fine: 0.5,          // share of the fine warp octave kept (1 = as before; less = less crosshatching)
    // MUSIC RESHAPES THE WAVE (all smooth, over seconds):
    shapeMusic: 1,      // how much the music reshapes it (0 = fixed shape)
    line: 0.85,         // free-drawn line: its share of the shape (0 = the layered sines only)
    lineAmp: 1,         //   how high it swings
    lineSpeed: 1,       //   how quickly its points rise and fall
    pluck: 1,           //   how strongly beats pluck it
    turnMusic: 0.6,     // how far it turns with the music (radians)
    driftMusic: 1,      // how much it moves around the screen with energy
    irid: 0.72,         // rad: max secondary-hue shift (iridescence; 0 = off)
  };

  // Colour families by tonal temperature. They share a similar lightness on
  // purpose: harmony changes the temperature of the light, never how dark it
  // is. (Minor is not darker, major is not brighter.)
  // (Strong chroma: thousands of additive particles lighten any colour, so
  // these hold their tint as the light builds up.)
  const WARM_A = [0.92, 0.5, 0.34], WARM_B = [0.95, 0.76, 0.5];    // copper rose, champagne
  const COOL_A = [0.5, 0.44, 0.96], COOL_B = [0.72, 0.62, 0.98];   // slate lavender, pearl lilac

  // INK palette (Paige's): a ramp from cool to warm. Minor-leaning harmony
  // sits toward the inky blues, major-leaning toward copper rose and
  // tarnished gold, with plum and black cherry as the bridge. The swatches
  // are muted, dark colours; as additive light they are lifted part of the
  // way toward full brightness (the darker ones less), keeping their hue.
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const lift = (c) => { const k = Math.pow(0.92 / Math.max(...c), 0.6); return c.map((v) => Math.min(1, v * k)); };
  const INK = ['#284F5B', '#526B86', '#70516D', '#8E475B', '#B7796B', '#B59A66'].map((h) => lift(hex(h)));
  //          petrol ink  storm blue  bruised plum black cherry copper rose tarnished gold
  const INK_GROUND = hex('#111016'); // aubergine charcoal
  const inkRamp = (p) => {
    p = Math.max(0, Math.min(INK.length - 1, p));
    const i = Math.min(INK.length - 2, Math.floor(p)), t = p - i;
    return INK[i].map((v, k) => v + (INK[i + 1][k] - v) * t);
  };

  function rgbToHsl([r, g, b]) {
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
    if (mx === mn) return [0, 0, l];
    const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    let h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h * 60, s, l];
  }

  function hslToRgb(h, s, l) {
    h = ((h % 360) + 360) % 360 / 360; s /= 100; l /= 100;
    const f = (n) => {
      const k = (n + h * 12) % 12;
      return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    };
    return [f(0), f(8), f(4)];
  }

  // SILK material tuning (rendering only)
  const SILK = {
    lineW: 0.32,  // half-width of a filament line, in CSS pixels (x tier size)
    // (stroke brightness, stride, length and the veil are in RENDER below)
  };

  // HOW THE LIGHT IS DRAWN (all adjustable live in the ?dev panel). These
  // are Paige's settings from the experiment panel.
  //   trailBase/trailVol: how long trails last, seconds: (base + vol * loudness) * mood
  //   trailOpacity:  how much the particle trails count in the final image
  //   comp:          brighten particles to make up for short trails (0 = off)
  //   silkBright/stride/len: the short silk strokes (brightness, one per
  //                  `stride` particles, length); arcFocus gathers them at bends
  //   veil, glow:    the atmospheric veil and the soft glow
  //   saturation, compress (bright colours stay coloured), yellowShift (golds
  //   never olive), toe (shadow depth), localContrast, halation (warm halo),
  //   splitTone / colourDrift (warm highlights, cool shadows), grain, palette
  const RENDER = {
    trailBase: 0.06, trailVol: 0.55, trailOpacity: 0.3, comp: 0,
    silkBright: 0, stride: 10,   // (silk streaks off: Paige prefers the look without them)
    len: 0.03, arcFocus: 1,
    veil: 0.95, glow: 1.4,
    saturation: 1.05, compress: 0.75, yellowShift: 0.25,
    toe: 0, localContrast: 0.12, halation: 1.15, splitTone: 0, colourDrift: 0.35, grain: 0.35,
    palette: 'ink',
  };

  class Waves {
    constructor(canvas, opts = {}) {
      this.c = canvas;
      // 'guides': the original simulation plus soft compositional guidance
      this.guides = opts.mode === 'guides';
      // the 'silk' material: short silk strokes and the atmospheric veil on
      // top of the particle trails (see PTS_VS and OUT)
      this.silk = true;
      const q = new URLSearchParams(location.search);
      this.R = { ...RENDER };
      // DIAGNOSTIC VIEWS (X): to find where a visual artefact comes from
      this.diag = 0;
      const DIAG = ['', 'without silk streaks', 'without particle trails', 'without glow and haze', 'coloured by kind: green first current · blue second · red dust · yellow neighbouring line · magenta far from its current'];
      window.addEventListener('keydown', (e) => {
        if ((e.key === 'x' || e.key === 'X') && !(e.target instanceof HTMLInputElement)) {
          this.diag = (this.diag + 1) % DIAG.length;
          let tag = document.getElementById('diag-tag');
          if (!tag) {
            tag = document.createElement('p');
            tag.id = 'diag-tag';
            tag.style.cssText = 'position:fixed;top:14px;left:20px;right:20px;margin:0;font:13px Inter,system-ui,sans-serif;color:#f0e6ee;pointer-events:none;text-shadow:0 1px 2px #000';
            document.body.appendChild(tag);
          }
          tag.textContent = this.diag ? `view ${this.diag}/4: ${DIAG[this.diag]} (X for next)` : '';
        }
      });
      // TWEAKS: overall multipliers on the music-driven shape and light, set
      // from the ?dev panel (1 = as designed)
      this.tw = { threadLen: 1.5, sheet: new URLSearchParams(location.search).get('look') === 'classic' ? 0 : 1, // SILKY THREADS look (?look=classic = without)
        twoOn: 1, twoShare: 0.42, twoGap: 1, twoThr: 0.37, inter: 1, interThr: 0.45, interAmp: 1, interIn: 1, interOut: 1,
        waves: 1, thick: 0.3, spread: 1.1, speed: 1.15, wavy: 0, bright: 1, ripples: 2.85, strands: 1.55, fineness: 0.5, spine: 0.39, spinePos: -0.18, coreBright: 0.65, coreSize: 2.55, side: 0.75, sideThin: 0.45, sideMusic: 1.4, sideShare: 0, sideGap: 0.3, dust: 0.2 };  // (side waves off by default)
      if (q.has('dev')) this._devPanel();
      const gl = (this.gl = canvas.getContext('webgl2', { antialias: false, alpha: false, premultipliedAlpha: false }));
      if (!gl) throw new Error('WebGL2 is not available');
      if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('Float render targets are not available');
      this.pSim = this._prog(QUAD_VS, SIM);
      this.pFade = this._prog(QUAD_VS, FADE);
      this.pPts = this._prog(PTS_VS, PTS_FS);
      const seg = (src) => src.replace('precision highp float;', '#define SEG\nprecision highp float;');
      this.pSeg = this._prog(seg(PTS_VS), seg(PTS_FS));
      this.pTan = this._prog(QUAD_VS, TAN);
      this.pOut = this._prog(QUAD_VS, OUT);
      this.pGlow = this._prog(QUAD_VS, GLOW);
      this.pStar = this._prog(STAR_VS, STAR_FS);
      this.quad = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      this.vao = gl.createVertexArray(); // particles need no attributes
      // fewer particles on small screens
      const small = Math.min(window.innerWidth, window.innerHeight) < 700;
      this.PW = small ? 256 : 384;
      this.PH = small ? 192 : 256;
      this.t = rnd(0, 100);
      this.focus = { x: 0, y: 0, seed: rnd(0, 50) };
      this.colA = [0.45, 0.55, 0.9];
      this.colB = [0.7, 0.6, 0.95];
      this.bassPhase = 0;
      this.forms = []; // (kept so shared debug tools don't trip)
      this.resize();
      this._makeStars();
      window.addEventListener('resize', () => this.resize());
      this.reset();
    }

    _prog(vs, fs) {
      const gl = this.gl;
      const sh = (type, src) => {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
        return s;
      };
      const p = gl.createProgram();
      gl.attachShader(p, sh(gl.VERTEX_SHADER, vs));
      gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
      gl.bindAttribLocation(p, 0, 'a');
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      const u = {};
      const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < n; i++) {
        const name = gl.getActiveUniform(p, i).name.replace(/\[0\]$/, '');
        u[name] = gl.getUniformLocation(p, name);
      }
      return { p, u };
    }

    _tex(w, h, type, data = null) {
      const gl = this.gl;
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      if (type === 'state') gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, w, h, 0, gl.RGBA, gl.FLOAT, data);
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
      const filt = type === 'state' ? gl.NEAREST : gl.LINEAR;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filt);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filt);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      return { tex: t, fb, w, h };
    }

    resize() {
      const gl = this.gl;
      const dpr = Math.min(1.5, window.devicePixelRatio || 1);
      const w = window.innerWidth, h = window.innerHeight;
      this.c.width = Math.round(w * dpr);
      this.c.height = Math.round(h * dpr);
      this.dpr = dpr;
      this.asp = w / h;
      this.light = [this._tex(this.c.width, this.c.height, 'light'), this._tex(this.c.width, this.c.height, 'light')];
      this.glow = this._tex(Math.max(16, Math.round(this.c.width / 4)), Math.max(16, Math.round(this.c.height / 4)), 'light');
      // silk arcs are drawn fresh each frame into their own buffer (no trails),
      // so they show only the ribbon's present shape and never pile up
      this.arcs = this._tex(this.c.width, this.c.height, 'light');
      this.veil = this._tex(Math.max(8, Math.round(this.c.width / 10)), Math.max(8, Math.round(this.c.height / 10)), 'light');
      for (const L of this.light) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, L.fb);
        gl.clearColor(0, 0, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
      }
    }

    // Particles start scattered loosely around the middle.
    reset() {
      this.twoPres = 0; this._pOn = false; this._iS = 0; this._iOn = false; // each song starts as one line
      if (this.g) { this.g.O = null; this.g.Ov = null; }
      // a new song starts a new fingerprint
      this.songD = null;
      this.dims = null;
      this.songT = 0;
      const n = this.PW * this.PH;
      const data = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * 0.35;
        data[i * 4] = Math.cos(a) * r * this.asp;
        data[i * 4 + 1] = Math.sin(a) * r;
        data[i * 4 + 2] = Math.random() * 8; // age, staggered so they don't all fade at once
        data[i * 4 + 3] = Math.random() * 1000; // seed
      }
      const gl = this.gl;
      for (const T of [...(this.state || []), this.side]) if (T) { gl.deleteTexture(T.tex); gl.deleteFramebuffer(T.fb); }
      this.state = [this._tex(this.PW, this.PH, 'state', data), this._tex(this.PW, this.PH, 'state', null)];
      // the simulation also writes, per particle, whether it is on a side wave
      this.side = this._tex(this.PW, this.PH, 'state', null);
      for (const S of this.state) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, S.fb);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, this.side.tex, 0);
        gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      }
      this.tan = this.tan || this._tex(this.PW, this.PH, 'light');
      for (const L of this.light || []) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, L.fb);
        gl.clearColor(0, 0, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
      }
    }

    _makeStars() {
      const seed = rnd(0, 50);
      this.stars = [];
      const want = Math.round(clamp((window.innerWidth * window.innerHeight) / (1280 * 800), 0.35, 1) * MAXS);
      let tries = 0;
      while (this.stars.length < want && tries++ < 4000) {
        const x = Math.random(), y = Math.random();
        const dens = 0.5 + 0.5 * MB.noise3(x * 2.2, y * 2.2, seed);
        if (Math.random() > dens * dens * 1.6) continue;
        const r = Math.random();
        this.stars.push({ x, y, size: 0.9 + r * r * 1.2, base: 0.1 + Math.pow(Math.random(), 3) * 0.5, tw: rnd(0.25, 1.1), ph: rnd(0, Math.PI * 2), glint: 0 });
      }
    }

    // muted palette colours (the same major/minor logic as the rest of the app)
    // Read the music along six independent, continuous dimensions. Each is a
    // sustained characteristic: smoothed over seconds, so the interpretation
    // never jumps, and 30% of it is the song's own running average (its
    // fingerprint). Then each dimension shapes its own part of the picture.
    _mood(f, dt) {
      const on = !f.silent;
      // raw readings, reused from the analysis
      this.rmsL = (this.rmsL ?? 0.05) + ((on ? f.rms || 0 : 0) - (this.rmsL ?? 0.05)) * ease(dt, 3);
      this.onsetRate = (this.onsetRate ?? 1.5) + ((f.beat ? 1 / Math.max(dt, 1e-3) : 0) - (this.onsetRate ?? 1.5)) * ease(dt, 5);
      if (f.chordId !== undefined && f.chordId !== this.lastChordId) {
        if (this.lastChordId !== undefined) this.chordHits = (this.chordHits || 0) + 1;
        this.lastChordId = f.chordId;
      }
      this.chordRate = (this.chordRate ?? 0.3) + (((this.chordHits || 0) / Math.max(dt, 1e-3)) - (this.chordRate ?? 0.3)) * ease(dt, 8);
      this.chordHits = 0;
      const drive = this.drive ?? 0.5;
      const level = this.vol ?? 0.3;

      // HARMONIC CHARACTER: tonal temperature, from major/minor and how bright
      // the sound is. Colour only.
      const harm = clamp(0.5 + 0.55 * ((f.mode ?? 0.5) - 0.5) + 0.35 * ((f.brightness ?? 0.5) - 0.5));
      // ENERGY: loudness against the song's own levels, plus drive and how
      // full the sound is. Raw loudness counts only a little, because most
      // recordings are mastered loud; an intimate song with no drums and
      // little layering reads as calm however it was mastered.
      const energy = on ? clamp(0.3 * level + 0.15 * clamp(this.rmsL / 0.12) + 0.33 * drive + 0.22 * clamp(f.lush ?? 0)) : 0;
      // RHYTHMIC ACTIVITY: how often notes strike, and how driven they are
      const rhythm = on ? clamp(0.5 * clamp((this.onsetRate - 1) / 3) + 0.5 * drive) : 0;
      // HARMONIC TENSION: computed in update() from chord fit and distance
      const tension = this.tension ?? 0;
      // TEXTURE: how full and layered the sound is (spread across the
      // spectrum, low weight, shimmer up high)
      const texture = on ? clamp(0.75 * (f.lush ?? 0) + 0.25 * (this.high ?? 0)) : 0;
      // DYNAMIC VARIATION: how much the music is changing: energy moving away
      // from its long-term level, and the pace of chord changes
      this.eLong = (this.eLong ?? energy) + (energy - (this.eLong ?? energy)) * ease(dt, 20);
      this.eDev = (this.eDev ?? 0) + (Math.abs(energy - this.eLong) - (this.eDev ?? 0)) * ease(dt, 6);
      const variation = clamp(0.65 * clamp(this.eDev * 5) + 0.35 * clamp((this.chordRate - 0.1) / 0.7));

      const raw = { harm, energy, rhythm, tension, texture, variation };
      const tau = { harm: 6, energy: 3, rhythm: 4, tension: 3, texture: 5, variation: 6 };
      if (!this.idle && on) {
        this.songT = (this.songT || 0) + dt;
        this.songD = this.songD || { ...raw };
        const k2 = Math.min(1, dt / Math.max(4, this.songT));
        for (const k in raw) this.songD[k] += (raw[k] - this.songD[k]) * k2;
      }
      this.dims = this.dims || { ...raw };
      for (const k in raw) {
        const target = this.songD && !this.idle ? 0.7 * raw[k] + 0.3 * this.songD[k] : raw[k];
        this.dims[k] += (target - this.dims[k]) * ease(dt, tau[k]);
      }
      const D = this.dims;
      const { energy: E, rhythm: R, texture: X, variation: V } = D;
      const T = D.tension;

      // Each dimension has its own, restrained contribution.
      this.M = {
        // TEXTURE: how many strands, how many fibres per strand, softness
        density: 0.75 + 0.5 * X,
        strands: 3 + 13 * X,          // fewer, bolder fibres per strand
        visible: 0.3 + 0.3 * X,       // fewer particles drawn, each thicker
        dust: 0.12 + 0.4 * X,         // less loose, hair-like dust
        thick: 0.55 + 0.6 * X + 0.25 * E,
        // TENSION: curvature and structural complexity (more is added in
        // render, where tension also folds and crosses the strands)
        curve: 0.85 + 0.35 * T,
        fold: 0.65 + 0.2 * R,
        turb: 0.04 + 0.25 * R * E,
        cross: 0,
        instab: 0.08 + 0.45 * T * (0.4 + 0.6 * R) + 0.2 * V,
        // ENERGY: speed, expansion, luminosity
        speed: 0.55 + 0.75 * E,
        spread: 0.72 + 0.48 * E,
        light: 0.75 + 0.35 * E,
        // RHYTHM: disturbances and their sharpness
        trail: 1.3 - 0.55 * R,
        accent: 0.45 * R * E,
        swell: 0.5 + 0.6 * E,
      };
      // DYNAMIC VARIATION: how quickly the composition transforms
      this.evolveT = (this.evolveT ?? this.t) + dt * (0.45 + 1.1 * V + 0.3 * E);

      // the key seeds the shape of the wave field, so a song returns to a
      // similar landscape (moves smoothly if the key estimate changes)
      if (!this.idle && f.tonic !== undefined && !this.guides) {
        const tx = (f.tonic || 0) * 2.37 + (f.keyMode > 0.5 ? 0 : 7.1), ty = (f.tonic || 0) * 1.13;
        this.seedOff = this.seedOff || [tx, ty];
        this.seedOff[0] += (tx - this.seedOff[0]) * ease(dt, 10);
        this.seedOff[1] += (ty - this.seedOff[1]) * ease(dt, 10);
      }
    }

    // The guide curve's parameters, on three timescales. Uses the same
    // smoothed signals as the original renderer (no extra smoothing).
    _guideStep(dt) {
      const G = GUIDE, t = this.t, sd = this.focus.seed, N = MB.noise3;
      const vol = this.vol ?? 0.3, mid = this.mid ?? 0.3, bass = this.bass ?? 0;
      const E = this.dims ? this.dims.energy : 0.3, T = this.tension || 0, lush = this.lush ?? 0.3;
      const k1 = (Math.PI * 2 * G.sweepCycles) / Math.max(1, this.asp);
      const g = (this.g = this.g || { ph: [rnd(0, 6), rnd(0, 6), 0], tw: rnd(0, 6) });
      // slow: the main sweep evolves and breathes
      g.ph[0] += dt * (G.sweepSpeed + G.sweepSpeedEnergy * E);
      g.A = [
        G.sweepAmp * (1 + 0.35 * N(t * 0.02, sd, 1)) + G.sweepAmpVol * vol,
        // medium: folds that travel along it, shaped by the midrange
        G.foldAmp + G.foldAmpMid * mid,
        // bass: a rolling swell through the whole composition
        G.rollAmp + G.rollAmpBass * bass,
      ];
      g.ph[1] += dt * (G.foldSpeed + G.foldSpeedMid * mid);
      g.ph[2] = this.bassPhase * G.rollSpeed;
      g.K = [k1, k1 * G.foldK, k1 * G.rollK];
      // medium: the travelling pinch where the ribbon narrows and turns over
      g.tw += dt * (G.pinchSpeed + G.pinchSpeedEnergy * E);
      g.Tw = [clamp(G.pinch + G.pinchTension * T, 0, 0.9), k1 * G.pinchK, g.tw];
      g.band = G.band + G.bandLush * lush + G.bandVol * vol;

      // ---- VARIETY (slow, continuous) ----
      const sn = (sp, z) => clamp(N(t * sp, sd * 1.3, z) * 2.6, -1, 1); // smooth, roughly -1..1
      // orientation: the whole composition turns slowly
      g.orient = G.orient * sn(G.orientSpeed, 31);
      this.ang += g.orient;
      // arched sweeps
      g.arch = G.arch * sn(G.archSpeed, 47);
      // scale: intimate .. expansive (energy opens it a little)
      g.scale = clamp(1 + G.scaleRange * sn(G.scaleSpeed, 59) + G.scaleEnergy * (E - 0.4), 0.5, 1.6);
      g.A = g.A.map((v) => v * g.scale);
      g.band *= Math.sqrt(g.scale);
      // curls: now and then the folds swell enough to overlap
      g.A[1] *= 1 + G.curl * Math.max(0, sn(G.curlSpeed, 73));
      // ---- THE MUSIC RESHAPES IT (smoothly, over seconds) ----
      const D = this.dims || {};
      const Vv = D.variation ?? 0.3, Rr = D.rhythm ?? 0.3, SM = G.shapeMusic;
      const ez = (key, target, tau) => (g[key] = (g[key] ?? target) + (target - (g[key] ?? target)) * (1 - Math.exp(-dt / tau)));
      // sparse, calm music relaxes it toward a straight line; tense,
      // energetic, changing music folds it deeply
      const depth = ez('depthM', 0.15 + 1.7 * clamp(0.45 * E + 0.35 * T + 0.3 * Vv), 7);
      g.A[1] *= 1 + SM * (depth - 1);
      g.A[2] *= 1 + SM * 0.6 * (depth - 1);
      // a big sweep rises with energy and change, and settles when calm
      g.A[0] += SM * 0.12 * ez('sweepM', clamp(0.6 * E + 0.6 * Vv - 0.25), 4) * g.scale;
      // wavelength: long gentle curves .. tighter, quicker ones (drifting
      // slowly, quicker with busier rhythm)
      const wl = ez('waveM', clamp(0.55 + 0.9 * (0.5 + 0.5 * sn(0.02, 83)) + 0.5 * (Rr - 0.4), 0.45, 2), 14);
      g.K[1] *= 1 + SM * (wl - 1);
      // it turns: slowly, further when the music is changing
      g.turnPh = (g.turnPh ?? rnd(0, 6)) + dt * (0.015 + 0.05 * Vv);
      this.ang += G.turnMusic * Math.sin(g.turnPh) * ez('turnM', 0.5 + 0.5 * clamp(E + Vv), 9);
      // and it moves around the screen more when the music has energy
      this.driftAmt = 1 + G.driftMusic * 1.2 * ez('driftM', E, 8);
      // length of the gesture across the screen for its current orientation
      g.len = Math.abs(Math.cos(this.ang)) * this.asp + Math.abs(Math.sin(this.ang));
      g.K = g.K.map((k) => k * Math.max(1, this.asp) / Math.max(0.8, g.len));

      // ---- THE FREE-DRAWN LINE: 9 heights along the gesture, each rising
      // and falling on its own (slow, related noise), like a string: they
      // pull on their neighbours, so a movement travels along the line, and
      // strong beats pluck it (see update). Calm music flattens it,
      // energetic music swings it; busier music moves it faster.
      const LN = G.line;
      g.A[0] *= 1 - 0.95 * LN;
      g.A[1] *= 1 - 0.95 * LN;
      g.span = g.len * 0.5 * 1.15;
      g.H = g.H || new Float32Array(9);
      g.Hv = g.Hv || new Float32Array(9);
      g.Hb = g.Hb || new Float32Array(9); // swells from beats (eased in, fading out)
      for (let i = 0; i < 9; i++) g.Hb[i] *= Math.exp(-dt / 1.4);
      const midS = ez('midS', mid, 5); // (a slow average: the pace never twitches)
      g.Hph = (g.Hph ?? rnd(0, 50)) + dt * G.lineSpeed * (0.05 + 0.18 * midS + 0.12 * Vv + 0.04 * (this.quietAmt || 0));
      const amp = LN * G.lineAmp * g.scale * (0.03 + 0.2 * depth + 0.03 * (this.quietAmt || 0)); // (in silence: a slow, gentle bob)
      const steps = 4, h = dt / steps;
      for (let st = 0; st < steps; st++) {
        for (let i = 0; i < 9; i++) {
          const target = amp * clamp(N(g.Hph + i * 0.62, sd * 2.1, 91) * 2.6, -1, 1) + g.Hb[i];
          const lap = (g.H[Math.max(0, i - 1)] + g.H[Math.min(8, i + 1)] - 2 * g.H[i]);
          g.Hv[i] += (3 * (target - g.H[i]) + 8 * lap - 4.2 * g.Hv[i]) * h;
        }
        for (let i = 0; i < 9; i++) g.H[i] += g.Hv[i] * h;
      }
      this._intertwine(dt, g);
      // keep the whole composition on screen: if the line's swings plus the
      // currents' spread would reach the edge, scale them down
      const reach = Math.max(...g.H.map(Math.abs)) + (g.O ? 0.5 * Math.max(...g.O.map(Math.abs)) : 0) + (g.band || 0.15) * 0.8;
      const room = 0.44 - Math.abs(this.focus.y || 0);
      if (reach > room) {
        const k = room / reach;
        for (let i = 0; i < 9; i++) { g.H[i] *= k; if (g.O) g.O[i] *= k; }
      }
    }

    // INTERTWINING. How engaged the two currents are is read from the music
    // alone (see _interaction). The second current is the first plus an
    // offset curve: at rest the offset is a generous, steady gap (with only
    // a gentle independent drift); as the interaction rises the gap closes
    // and the offset swings through zero in places, so whole formations
    // cross and wind around each other, wherever the music's own slow
    // variation puts the crossings (never a fixed braid). Neighbouring
    // offsets are coupled so the curves stay smooth.
    _intertwine(dt, g) {
      const TW = this.tw, N = MB.noise3, sd = this.focus.seed;
      // the second current is present only once the music asks for it;
      // until then it sits exactly on the first (one line), and it parts
      // out of it as it appears; intertwining needs it to be there
      const pres = this.twoPres || 0;
      const I = Math.min(this._interaction(dt), pres);
      g.O = g.O || new Float32Array(9); // (starts as one line)
      g.Ov = g.Ov || new Float32Array(9);
      const sep = 0.3 * TW.twoGap * (g.scale || 1) * pres;   // the calm gap (screen heights), 0 while one line
      const D = this.dims || {};
      g.Oph = (g.Oph ?? rnd(0, 50)) + dt * (0.03 + 0.12 * I * (0.5 + (D.rhythm ?? 0.3)));
      const swing = TW.interAmp * 0.42 * (g.scale || 1);
      const steps = 4, h = dt / steps;
      for (let st = 0; st < steps; st++) {
        for (let i = 0; i < 9; i++) {
          const n = clamp(N(g.Oph + i * 0.95, sd * 3.7, 123) * 2.2, -1, 1);
          const calm = sep * (1 + 0.12 * n);
          const engaged = sep * 0.05 + swing * n;
          const target = calm + (engaged - calm) * I;
          const lap = g.O[Math.max(0, i - 1)] + g.O[Math.min(8, i + 1)] - 2 * g.O[i];
          g.Ov[i] += (2.5 * (target - g.O[i]) + 4 * lap - 3.6 * g.Ov[i]) * h;
        }
        for (let i = 0; i < 9; i++) g.O[i] += g.Ov[i] * h;
      }
    }

    // How strongly the music asks the currents to engage, 0..1. Built only
    // from measures that are relative to the song itself (so a quiet
    // recording is not automatically calm, nor a loud one energetic):
    //   sustained energy  loudness against the song's own recent peak,
    //                     averaged over several seconds
    //   rhythmic density  onsets per second (each judged against the song's
    //                     own typical spectral flux) and drive
    //   richness          how evenly sound spreads across the spectrum, plus
    //                     high and low presence (a ratio: volume-independent)
    //   change            how far the intensity is moving from its long-term level
    // A calm threshold with hysteresis gates it, then it eases in (attack)
    // and out (release) over seconds.
    _interaction(dt) {
      const TW = this.tw, ez = (k, x, tau) => (this[k] = (this[k] ?? x) + (x - (this[k] ?? x)) * (1 - Math.exp(-dt / tau)));
      const on = !this.idle && TW.twoOn > 0.5 && TW.inter > 0;
      const energy = ez('_iE', clamp(this.vol ?? 0), 4);
      const rhythm = ez('_iR', clamp(0.6 * clamp(((this.onsetRate ?? 1) - 0.8) / 3.2) + 0.4 * (this.drive ?? 0.4)), 3);
      const rich = ez('_iX', clamp(this.lush ?? 0), 4);
      const change = ez('_iV', clamp((this.eDev ?? 0) * 5), 3);
      const raw = clamp(0.25 * energy + 0.3 * rhythm + 0.3 * rich + 0.15 * change) * (1 - (this.quietAmt || 0));
      const thr = TW.interThr, hys = 0.06;
      if (this._iOn) { if (raw < thr - hys) this._iOn = false; } else if (raw > thr + hys) this._iOn = true;
      const k = clamp((raw - thr + hys) / 0.28), target = on && this._iOn ? clamp(TW.inter * k * k * (3 - 2 * k)) : 0;
      const cur = this._iS ?? 0;
      const tau = target > cur ? 3.5 / Math.max(0.05, TW.interIn) : 6 / Math.max(0.05, TW.interOut);
      this._iS = cur + (target - cur) * (1 - Math.exp(-dt / tau));
      // PRESENCE of the second current: appears when the activity rises
      // above its own (lower) threshold, eases in over seconds, and merges
      // back only after a long calm (slow release, with hysteresis)
      const pThr = TW.twoThr;
      if (this._pOn) { if (raw < pThr - 0.08) this._pOn = false; } else if (raw > pThr + 0.04) this._pOn = true;
      const pT = !this.idle && TW.twoOn > 0.5 && this._pOn ? 1 : 0;
      const pc = this.twoPres || 0;
      this.twoPres = pc + (pT - pc) * (1 - Math.exp(-dt / (pT > pc ? 4 : 12)));
      this.interDbg = { energy, rhythm, rich, change, raw, thr, engaged: !!this._iOn, strength: this._iS, presence: this.twoPres, pThr };
      return this._iS;
    }

    // a strong beat plucks the line near a random point
    _pluck(strength) {
      const g = this.g;
      if (!g || !g.Hv || !GUIDE.pluck) return;
      const j = 1 + Math.floor(Math.random() * 7), sgn = Math.random() < 0.5 ? -1 : 1;
      // a gentle swell near that point (the line eases into it and out again)
      const k = GUIDE.pluck * strength * 0.05 * (g.scale || 1);
      if (!g.Hb) return;
      g.Hb[j] += sgn * k;
      g.Hb[j - 1] += sgn * k * 0.6;
      g.Hb[j + 1] += sgn * k * 0.6;
    }
    _gY(x) {
      const g = this.g;
      let y = g.A[0] * Math.sin(g.K[0] * x + g.ph[0]) + g.A[1] * Math.sin(g.K[1] * x + g.ph[1]) + g.A[2] * Math.sin(g.K[2] * x + g.ph[2]) + (g.arch || 0) * x * x;
      if (g.H) {
        const H = g.H, h = (i) => H[Math.max(0, Math.min(8, i))];
        const u = Math.max(0, Math.min(8, (x / g.span * 0.5 + 0.5) * 8)), i = Math.min(7, Math.floor(u)), t = u - i;
        const p0 = h(i - 1), p1 = h(i), p2 = h(i + 1), p3 = h(i + 2);
        y += 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
        if (g.O && this.tw && this.tw.twoOn > 0.5) {
          const O = g.O, o = (j) => O[Math.max(0, Math.min(8, j))];
          const q0 = o(i - 1), q1 = o(i), q2 = o(i + 1), q3 = o(i + 2);
          y -= 0.25 * (2 * q1 + (-q0 + q2) * t + (2 * q0 - 5 * q1 + 4 * q2 - q3) * t * t + (-q0 + 3 * q1 - 3 * q2 + q3) * t * t * t);
        }
      }
      return y;
    }
    _setGuide(P) {
      const gl = this.gl, g = this.g;
      gl.uniform1f(P.u.u_guide, this.guides && g ? 1 : 0);
      if (!this.guides || !g) return;
      gl.uniform3f(P.u.u_gA, g.A[0], g.A[1], g.A[2]);
      if (P.u.u_gH) { gl.uniform1fv(P.u.u_gH, g.H || new Float32Array(9)); gl.uniform1f(P.u.u_gSpan, g.span || 1); }
      if (P.u.u_gO) gl.uniform1fv(P.u.u_gO, g.O || new Float32Array(9));
      if (P.u.u_twoOn) gl.uniform1f(P.u.u_twoOn, this.tw && this.tw.twoOn > 0.5 ? 1 : 0);
      if (P.u.u_twoShare) gl.uniform1f(P.u.u_twoShare, this.tw ? this.tw.twoShare : 0);
      gl.uniform3f(P.u.u_gK, g.K[0], g.K[1], g.K[2]);
      gl.uniform3f(P.u.u_gPh, g.ph[0], g.ph[1], g.ph[2]);
      gl.uniform3f(P.u.u_gTw, g.Tw[0], g.Tw[1], g.Tw[2]);
      gl.uniform1f(P.u.u_gBand, g.band);
      gl.uniform1f(P.u.u_gPull, GUIDE.pull);
      gl.uniform1f(P.u.u_gWarp, GUIDE.warp);
      gl.uniform1f(P.u.u_gSwell, GUIDE.swell);
      gl.uniform1f(P.u.u_gArch, g.arch || 0);
      gl.uniform1f(P.u.u_gLen, g.len || this.asp);
      gl.uniform1f(P.u.u_gFine, GUIDE.fine);
    }

    update(f, dt) {
      this.idle = !!f.idle;
      const t = (this.t += dt);
      // THE MUSICAL LAYERS. Each signal has its own attack and decay, matched
      // to the part of the composition it moves. The band and loudness inputs
      // are already measured against each track's own sustained levels (see
      // listener.js), so differently mastered songs behave alike.
      const follow = (key, x, up, down) => {
        const cur = this[key] ?? x;
        this[key] = cur + (x - cur) * ease(dt, x > cur ? up : down);
        return this[key];
      };
      const on = !f.silent;
      // dynamic intensity: luminosity, expansion, density
      follow('vol', on ? (f.level ?? f.energy ?? 0.3) : 0, 0.9, 2.5);
      // low: deep, slow currents (slow to build, slower to settle)
      follow('bass', on ? (f.bass ?? 0) : 0, 0.6, 3);
      // mid: the filaments' form, curvature and expressive movement
      follow('mid', on ? (f.mid ?? 0.3) : 0, 0.5, 1.6);
      // high: fleeting surface detail (quick, but not jittery)
      follow('high', on ? (f.high ?? 0) : 0, 0.15, 0.7);
      // HARMONIC TENSION, only where it can be read reliably: the harmony
      // fits a triad poorly, or the chord sits far from the key on the circle
      // of fifths; confidence fades out when the music is quiet or thin
      // (conservative: flowing arpeggios and melody notes blur the fit a
      // little, so only a clearly poor fit counts)
      const fitT = clamp((0.78 - (f.triadFit ?? 0.86)) / 0.38);
      const k5 = ((((f.chordRoot ?? 0) - (f.tonic ?? 0)) * 7) % 12 + 12) % 12;
      const farT = clamp((Math.min(k5, 12 - k5) - 1.5) / 3);
      const conf = on ? clamp((f.mid ?? 0) * 2) : 0;
      follow('tension', this.idle ? 0 : (0.7 * fitT + 0.3 * farT) * conf, 2, 3);
      // SILENCE: builds up over a few seconds of quiet, clears quickly when
      // the music returns
      const hush = f.silent ? 1 : clamp(1 - (f.level ?? 0.5) * 3.5);
      follow('quietAmt', this.idle ? 0 : hush, 3, 0.6);
      // PERCUSSION: ripples. Onset strength is judged against this song's
      // own typical onsets, and scaled by drive, so drums ripple clearly and
      // a piano barely does
      this.ripples = (this.ripples || []).filter((r) => (r.t += dt) < 4);
      if (f.beat && on && !this.idle) {
        const bs = f.beatStrength || 0.3;
        this.beatAvg = (this.beatAvg ?? bs) + (bs - (this.beatAvg ?? bs)) * 0.08;
        const rel = clamp(bs / Math.max(0.15, this.beatAvg * 1.6));
        this.ripCool = (this.ripCool || 0);
        const R = this.dims ? this.dims.rhythm : 0.3;
        if (rel > 0.85 - 0.45 * R && this.ripCool <= 0 && this.ripples.length < 4) {
          const amp = 0.07 * rel * (0.12 + 0.88 * R) * (this.tw ? this.tw.ripples : 1);
          const sp = (this.spreadNow || 0.8) * 0.5;
          if (this.guides && this.g) {
            // guided: start on the gesture, so the wave travels through it
            const rx = rnd(-sp, sp) * this.asp, ry = this._gY(rx), ca = Math.cos(this.ang), sa = Math.sin(this.ang);
            this.ripples.push({ x: this.focus.x + ca * rx + sa * ry, y: this.focus.y - sa * rx + ca * ry, t: 0, a: amp });
            this._pluck(rel * (0.3 + 0.7 * R));
          } else {
            this.ripples.push({ x: this.focus.x + rnd(-sp, sp) * this.asp, y: this.focus.y + rnd(-sp, sp) * 0.8, t: 0, a: amp });
          }
          this.ripCool = 0.25 + 2.5 * (1 - R) * (1 - R);
        }
      }
      this.ripCool = (this.ripCool || 0) - dt;
      // fullness, as far as the visuals are concerned, needs some drive (drums)
      const hiN = clamp((Math.log10(((f.dbg && f.dbg.hi) || 0) + 1e-9) + 5) / 2.7);
      this.drive = (this.drive ?? 0.5) + (hiN - (this.drive ?? 0.5)) * ease(dt, 3);
      const lushRaw = (f.lush || 0) * (0.35 + 0.65 * this.drive);
      this.lush = (this.lush ?? lushRaw) + (lushRaw - (this.lush ?? lushRaw)) * ease(dt, 2.5);
      this.bpm = (this.bpm ?? f.bpm ?? 90) + ((f.bpm || 90) - (this.bpm ?? 90)) * ease(dt, 6);
      this.bassPhase += dt * (0.6 + 1.6 * this.bass) * (this.M ? 0.4 + 0.6 * this.M.swell : 1);
      this.deepPh = (this.deepPh || 0) + dt * (0.01 + 0.06 * this.bass);
      this._mood(f, dt);
      const M = this.M;
      // the waves' direction turns slowly; restless and stormy music makes it
      // wander and change course irregularly
      const wander = MB.noise3((this.evolveT ?? t) * (0.012 + 0.05 * M.instab), this.focus.seed, 7.7);
      this.ang = 0.3 * Math.sin(t * 0.013 + this.focus.seed) + 0.9 * M.instab * wander;
      if (this.guides) {
        this.ang *= GUIDE.wander;
        this._guideStep(dt);
      }
      // LUMINOSITY follows energy (and a little texture and rhythm), not the
      // key: quiet, intimate music stays restrained however deep its feeling
      const Dm = this.dims;
      const lumRaw = this.idle ? 0.15 : clamp(0.6 * Dm.energy * (0.4 + 0.6 * (this.vol ?? 0.3)) + 0.25 * Dm.texture * (this.vol ?? 0.3) + 0.15 * Dm.rhythm * Dm.energy);
      this.lumin = (this.lumin ?? lumRaw) + (lumRaw - (this.lumin ?? lumRaw)) * ease(dt, lumRaw > (this.lumin ?? lumRaw) ? 1.5 : 4);
      // rhythmic accents (restless, stormy): a quick rise on strong beats
      if (f.beat && !f.silent) this.acc = Math.max(this.acc || 0, f.beatStrength || 0.5);
      this.acc = (this.acc || 0) * Math.exp(-dt / 0.35);

      // the waves' centre drifts slowly near the middle
      const fs = this.focus.seed;
      const dA = this.driftAmt || 1; // (more with energy, see _guideStep)
      this.focus.x = clamp(MB.noise3(t * 0.01 * Math.sqrt(dA), fs, 0) * 0.3 * dA * this.asp * 0.5, -0.16 * this.asp, 0.16 * this.asp);
      this.focus.y = clamp(MB.noise3(fs, t * 0.01 * Math.sqrt(dA), 3) * 0.18 * dA, -0.1, 0.1);

      // HARMONIC CHARACTER: colour temperature. Brighter, major-leaning
      // harmony warms toward copper and champagne; darker-hued, minor-leaning
      // harmony cools toward lavender and pearl; the light stays equally
      // bright either way. Low energy mutes the colour (melancholy reads as
      // muted, not dark). The key turns the hue a little, and the current
      // chord sets the second family: close to home it stays a neighbour,
      // far from home it reaches toward a contrasting colour.
      // (stretched, so leaning one way reads clearly; the middle still blends)
      const tw = clamp((Dm.harm - 0.25) / 0.5);
      const twS = tw * tw * (3 - 2 * tw);
      const mute = 0.22 - 0.16 * Dm.energy;
      const shift = (f.hueShift || 0) * 0.6;
      const finish = (c) => {
        const [h, sat, l] = rgbToHsl(c);
        const g = hslToRgb(h + shift, sat * 100, l * 100);
        const y = 0.3 * g[0] + 0.59 * g[1] + 0.11 * g[2];
        return g.map((v) => v + (y - v) * mute);
      };
      let ta = finish(WARM_A.map((v, i) => v * twS + COOL_A[i] * (1 - twS)));
      let tb = finish(WARM_B.map((v, i) => v * twS + COOL_B[i] * (1 - twS)));
      const ink = this.R && this.R.palette === 'ink';
      if (ink) {
        // position on the ink ramp: harmony sets it, the key nudges it a
        // little; the second colour is the next one along (a neighbour)
        const pos = twS * 4 + (f.hueShift || 0) / 90;  // 0 petrol+storm .. 2 plum+cherry .. 4 copper+gold
        const inkMute = (c) => { const y = 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]; return c.map((v) => v + (y - v) * mute * 0.5); };
        ta = inkMute(inkRamp(pos));
        tb = inkMute(inkRamp(pos + 1));
        // the current chord moves the second colour along the same ramp
        // (major chords toward the warm end, minor toward the cool), farther
        // the farther the chord is from home: never off the palette
        if (!this.idle && f.chordId) {
          const dist = Math.min(k5, 12 - k5) / 6;
          tb = tb.map((v, i) => 0.6 * v + 0.4 * inkMute(inkRamp(pos + 1 + (f.chordQual ? 1 : -1) * (0.4 + 1.4 * dist)))[i]);
        }
      } else if (!this.idle && f.chordId) {
        const dist = Math.min(k5, 12 - k5) / 6; // 0 home .. 1 farthest
        const [h, sat, l] = rgbToHsl(ta);
        const rel = hslToRgb(h + (f.chordQual ? 1 : -1) * (12 + 70 * dist), sat * 100, Math.min(0.85, l + 0.08) * 100);
        tb = tb.map((v, i) => 0.6 * v + 0.4 * rel[i]);
      }
      // accents are a lighter shade within the same family
      this.colAcc = tb.map((v) => Math.min(1, v * 1.15 + 0.08));
      this.colA = this.colA.map((v, i) => v + (ta[i] - v) * ease(dt, 5));
      this.colB = this.colB.map((v, i) => v + (tb[i] - v) * ease(dt, 3));

      // stars
      // stars
      for (const st of this.stars) {
        st.x = (st.x + dt * 0.0012 + 1) % 1;
        st.glint *= Math.exp(-dt / 0.7);
        if (Math.random() < 0.05 * dt) st.glint = Math.max(st.glint, rnd(0.35, 0.7));
      }
      if (f.spark && Math.random() < 0.6) {
        const st = this.stars[Math.floor(Math.random() * this.stars.length)];
        if (st) st.glint = Math.min(1, st.glint + 0.8);
      }

      this.render(f, dt);
    }

    render(f, dt) {
      const gl = this.gl;
      dt = Math.min(dt || 1 / 60, 0.05);
      const vol = this.vol ?? 0.3, mid = this.mid ?? 0.3, high = this.high ?? 0, lush = this.lush ?? 0.3, bass = this.bass ?? 0;
      const tempo = clamp((this.bpm ?? 90) / 100, 0.6, 1.6);
      const M = this.M || { density: 1, thick: 1, dust: 1, swell: 1, strands: 20, curve: 1, fold: 1, turb: 0, cross: 0, instab: 0, speed: 1, spread: 1, light: 1, visible: 1, trail: 1, accent: 0 };
      const acc = this.acc || 0;
      gl.disable(gl.BLEND);

      // 1. simulate
      const [sIn, sOut] = this.state;
      gl.bindVertexArray(null);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, sOut.fb);
      gl.viewport(0, 0, this.PW, this.PH);
      let P = this.pSim;
      gl.useProgram(P.p);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, sIn.tex);
      gl.uniform1i(P.u.u_state, 0);
      // DYNAMIC VARIATION: the field transforms faster when the music changes
      gl.uniform1f(P.u.u_time, this.evolveT ?? this.t);
      gl.uniform1f(P.u.u_dt, dt);
      gl.uniform1f(P.u.u_asp, this.asp);
      const tension = this.tension || 0, quiet = this.quietAmt || 0;
      gl.uniform1f(P.u.u_freq, (1.0 + 0.3 * mid) * M.curve);     // MID + MOOD: the curvature of the filaments
      gl.uniform1f(P.u.u_warp, (0.5 + 0.5 * mid + 0.25 * tension) * M.fold * this.tw.wavy); // MID + TENSION: how they fold
      gl.uniform1f(P.u.u_levels, (1.4 + 0.8 * lush + 0.5 * vol) * M.density * this.tw.waves); // INTENSITY + MOOD: strand density
      gl.uniform1f(P.u.u_thick, clamp((0.08 + 0.34 * vol) * M.thick * this.tw.thick * (this.tw.sheet > 0.5 ? 1.5 : 1), 0.02, 0.8)); // INTENSITY + MOOD: thickness
      gl.uniform1f(P.u.u_pull, 3.5 + 2 * (1 - high));            // tighter lines when it's clean
      // MID + TEMPO + MOOD: the filaments' expressive movement (not volume);
      // it softens and slows in quiet passages
      gl.uniform1f(P.u.u_flow, (0.03 + 0.11 * mid) * tempo * M.speed * (1 + 0.5 * M.instab * acc) * (1 - 0.65 * quiet) * this.tw.speed);
      gl.uniform1f(P.u.u_dust, (0.1 + 0.2 * high + 0.08 * quiet) * M.dust * this.tw.dust * (this.tw.sheet > 0.5 ? 2.2 : 1)); // HIGH (+ a little in silence): strands fray into dust
      gl.uniform1f(P.u.u_turb, (M.turb * (0.5 + 0.5 * mid) + 0.45 * tension) * (this.guides ? GUIDE.turb : 1)); // MOOD + TENSION: turbulence
      const FU = { // the field's shape, shared with the silk tangent pass
        u_time: this.evolveT ?? this.t, u_freq: (1.0 + 0.3 * mid) * M.curve,
        u_warp: (0.5 + 0.5 * mid + 0.25 * tension) * M.fold * this.tw.wavy, u_deep: 0.06 + 0.32 * bass, u_deepPh: this.deepPh || 0,
        u_bassAmp: (0.04 + 0.2 * bass) * M.swell, u_bassPhase: this.bassPhase, u_ang: this.ang,
        u_cross: this.guides ? 0 : Math.min(0.6, M.cross + 0.3 * tension), u_crossAng: 1.05 + 0.4 * Math.sin(this.t * 0.02),
      };
      gl.uniform1f(P.u.u_deep, 0.06 + 0.32 * bass);              // LOW: deep currents displace the field
      gl.uniform1f(P.u.u_deepPh, this.deepPh || 0);
      gl.uniform1f(P.u.u_loosen, 0.35 * quiet);                  // SILENCE: lines loosen a little (a faint line stays)
      const rip = new Float32Array(16);
      (this.ripples || []).slice(0, 4).forEach((r, i) => rip.set([r.x, r.y, r.t, r.a], i * 4));
      gl.uniform4fv(P.u.u_rip, rip);                             // PERCUSSION: ripples
      gl.uniform1f(P.u.u_strands, Math.max(1, M.strands * this.tw.strands * (this.tw.sheet > 0.5 ? 2.4 : 1))); // MOOD: filaments or silk
      gl.uniform1f(P.u.u_spine, this.tw.spine);
      gl.uniform1f(P.u.u_spinePos, this.tw.spinePos);
      gl.uniform1f(P.u.u_sideThin, this.tw.sideThin);
      gl.uniform1f(P.u.u_sideGap, this.tw.sideGap);
      gl.uniform1f(P.u.u_sideShare, this.guides ? this.tw.sideShare : 0);
      // (guided: no independent crossing currents)
      gl.uniform1f(P.u.u_cross, this.guides ? 0 : Math.min(0.6, M.cross + 0.3 * tension)); // MOOD + TENSION: intersecting currents
      gl.uniform1f(P.u.u_crossAng, 1.05 + 0.4 * Math.sin(this.t * 0.02));
      gl.uniform2f(P.u.u_seedOff, (this.seedOff || [0, 0])[0], (this.seedOff || [0, 0])[1]);
      this.spreadNow = (0.5 + 0.35 * lush + 0.35 * vol) * M.spread * (1 - 0.2 * (this.quietAmt || 0)) * (this.guides && this.g ? this.g.scale : 1) * this.tw.spread; // INTENSITY + MOOD (+ VARIETY scale): expansion
      gl.uniform1f(P.u.u_spread, this.spreadNow);                // FULLNESS: how far it spreads
      gl.uniform1f(P.u.u_bassAmp, (0.04 + 0.2 * bass) * M.swell); // LOW + MOOD: a slow swell
      gl.uniform1f(P.u.u_bassPhase, this.bassPhase);
      gl.uniform2f(P.u.u_center, this.focus.x, this.focus.y);
      gl.uniform1f(P.u.u_ang, this.ang);
      gl.uniform1f(P.u.u_irid, this.guides ? GUIDE.irid : 0);
      this._setGuide(P);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      this.state = [sOut, sIn];
      if (this.silk) {
        // 1s. silk: the wave line's direction and bend at every particle
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.tan.fb);
        P = this.pTan;
        gl.useProgram(P.p);
        gl.bindTexture(gl.TEXTURE_2D, sOut.tex);
        gl.uniform1i(P.u.u_state, 0);
        for (const k in FU) gl.uniform1f(P.u[k], FU[k]);
        gl.uniform2f(P.u.u_center, this.focus.x, this.focus.y);
        gl.uniform2f(P.u.u_seedOff, (this.seedOff || [0, 0])[0], (this.seedOff || [0, 0])[1]);
        this._setGuide(P);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }

      // 2. trails: fade the light a little, then draw particles on top
      const [lIn, lOut] = this.light;
      gl.bindFramebuffer(gl.FRAMEBUFFER, lOut.fb);
      gl.viewport(0, 0, lOut.w, lOut.h);
      P = this.pFade;
      gl.useProgram(P.p);
      gl.bindTexture(gl.TEXTURE_2D, lIn.tex);
      gl.uniform1i(P.u.u_prev, 0);
      gl.uniform2f(P.u.u_res, lOut.w, lOut.h);
      // VOLUME: louder music leaves longer, silkier trails
      const R = this.R;
      // SILKY THREADS look: many finer, longer threads, a gradient along each
      // wave, sparkling highs, a softer glow (drawing only)
      const SH = this.tw.sheet > 0.5;
      const trailTau = (R.trailBase + R.trailVol * vol) * M.trail * (SH ? this.tw.threadLen : 1);
      // (the previous trail length, used only to keep overall light level)
      const baseTau = (0.18 + 0.45 * vol) * M.trail;
      gl.uniform1f(P.u.u_keep, Math.exp(-dt / trailTau));  // MOOD: soft or sharp
      const shTrailK = SH ? Math.pow(this.tw.threadLen, -0.3) : 1; // longer trails gather more light: keep the brightness
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.bindVertexArray(this.vao);
      // SILK: the original points stay as they are; the silk arcs are a
      // second, gentler layer of the same particles drawn on top of them
      for (const isSeg of this.silk ? [false, true] : [false]) {
      if (isSeg) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.arcs.fb);
        gl.clearColor(0, 0, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
      }
      P = isSeg ? this.pSeg : this.pPts;
      gl.useProgram(P.p);
      gl.bindTexture(gl.TEXTURE_2D, this.state[0].tex);
      gl.uniform1i(P.u.u_state, 0);
      gl.activeTexture(gl.TEXTURE5);
      gl.bindTexture(gl.TEXTURE_2D, this.side.tex);
      gl.uniform1i(P.u.u_side, 5);
      gl.activeTexture(gl.TEXTURE0);
      if (isSeg) {
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, this.tan.tex);
        gl.uniform1i(P.u.u_tan, 1);
        gl.uniform1f(P.u.u_len, R.len);
        gl.uniform1f(P.u.u_arcFocus, R.arcFocus);
        gl.uniform1f(P.u.u_dust, (0.1 + 0.2 * high + 0.08 * quiet) * M.dust * this.tw.dust * (SH ? 2.2 : 1));
        gl.activeTexture(gl.TEXTURE0);
        gl.uniform2f(P.u.u_res, lOut.w, lOut.h);
        gl.uniform1f(P.u.u_lineW, SILK.lineW * this.dpr);
      }
      gl.uniform1i(P.u.u_w, this.PW);
      gl.uniform1f(P.u.u_spread, this.spreadNow);
      gl.uniform2f(P.u.u_center, this.focus.x, this.focus.y);
      gl.uniform1f(P.u.u_asp, this.asp);
      gl.uniform1f(P.u.u_ang, this.ang);
      gl.uniform1f(P.u.u_irid, this.guides ? GUIDE.irid : 0);
      this._setGuide(P);
      gl.uniform1f(P.u.u_mat, isSeg ? 1 : 0);
      gl.uniform1f(P.u.u_strands, Math.max(1, M.strands * this.tw.strands * (SH ? 2.4 : 1)));
      gl.uniform1f(P.u.u_spine, this.tw.spine);
      gl.uniform1f(P.u.u_coreBright, this.tw.coreBright);
      gl.uniform1f(P.u.u_coreSize, this.tw.coreSize);
      // SIDE WAVES: base amount, raised by fullness and energy (upbeat, lush)
      const fullE = clamp(0.6 * lush + 0.4 * (this.dims ? this.dims.energy : 0.4));
      gl.uniform1f(P.u.u_sideShare, this.guides ? this.tw.sideShare : 0);
      gl.uniform1f(P.u.u_sideVis, this.tw.side * (1 + this.tw.sideMusic * (1.6 * fullE - 0.6)));
      gl.uniform1f(P.u.u_cross, this.guides ? 0 : Math.min(0.6, M.cross + 0.3 * tension));
      gl.uniform1f(P.u.u_size, 2.4 * this.dpr * this.tw.fineness * (SH ? 0.72 : 1));  // (silky threads: finer)
      gl.uniform3fv(P.u.u_colA, this.colA);
      gl.uniform1f(P.u.u_dbgView, this.diag === 4 ? 1 : 0);
      gl.uniform1f(P.u.u_dustD, (0.1 + 0.2 * high + 0.08 * quiet) * M.dust * this.tw.dust * (SH ? 2.2 : 1));
      gl.uniform1f(P.u.u_sheet, SH ? 1 : 0);
      gl.uniform1f(P.u.u_twoTint, this.tw.twoOn > 0.5 ? 0.75 * (this.twoPres || 0) : 0);
      gl.uniform3fv(P.u.u_colB, this.colB);
      gl.uniform3fv(P.u.u_colAcc, this.colAcc || [1, 1, 1]);
      gl.uniform1f(P.u.u_visible, M.visible * (1 - 0.65 * quiet)); // MOOD + SILENCE: strands thin out to a faint line
      gl.uniform1f(P.u.u_shimmer, this.idle ? 0.1 : 0.6 * high * (0.4 + 0.6 * (this.lumin ?? 0.2))); // HIGH: surface shimmer
      gl.uniform1f(P.u.u_time, this.t);
      gl.uniform1f(P.u.u_lumin, this.lumin ?? 0.2);
      gl.uniform1f(P.u.u_accent, M.accent * (0.15 + 0.85 * acc) * (this.idle ? 0 : 1)); // MOOD: luminous accents
      // brightness per particle: louder is brighter; fewer particles each brighter
      const per = (98304 / (this.PW * this.PH)) * (this.idle ? 0.006 : 0.0085 + 0.013 * vol);
      // MOOD: luminosity (sparser moods draw fewer particles, each a touch brighter)
      // shorter trails hold less light; brighten the particles to make up
      // for it (by R.comp) rather than letting their trajectories linger
      const comp = Math.pow(baseTau / Math.max(1e-3, trailTau), R.comp);
      gl.uniform1f(P.u.u_bright, shTrailK * comp * per * dt * 60 * M.light / Math.sqrt(Math.max(0.3, M.visible)));
      if (isSeg) {
        // lines deposit light once per pass, not once per frame
        // (no trails here, so each arc carries what a trail would have built up)
        gl.uniform1f(P.u.u_bright, R.silkBright * per * baseTau * 60 * M.light / Math.sqrt(Math.max(0.3, M.visible)));
        const stride = Math.max(1, Math.round(R.stride));
        gl.uniform1i(P.u.u_stride, stride);
        if (R.silkBright > 0 && this.diag !== 1) gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 18, Math.floor(this.PW * this.PH / stride));
      } else gl.drawArrays(gl.POINTS, 0, this.PW * this.PH);
      }
      gl.disable(gl.BLEND);
      gl.bindVertexArray(null);
      this.light = [lOut, lIn];

      // 2c. soft glow source from the brightest light only
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.glow.fb);
      gl.viewport(0, 0, this.glow.w, this.glow.h);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      P = this.pGlow;
      gl.useProgram(P.p);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, lOut.tex);
      gl.uniform1i(P.u.u_light, 0);
      gl.uniform2f(P.u.u_px, 1 / this.glow.w, 1 / this.glow.h);
      gl.uniform1f(P.u.u_thresh, 0.16);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      if (this.silk) {
        // 2d. the atmospheric veil source: all the light, very low resolution
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.veil.fb);
        gl.viewport(0, 0, this.veil.w, this.veil.h);
        gl.uniform2f(P.u.u_px, 1 / this.veil.w, 1 / this.veil.h);
        gl.uniform1f(P.u.u_thresh, 0);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }

      // 3. output
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, this.c.width, this.c.height);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      P = this.pOut;
      gl.useProgram(P.p);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, lOut.tex);
      gl.uniform1i(P.u.u_light, 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.glow.tex);
      gl.uniform1i(P.u.u_glow, 1);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, this.veil.tex);
      gl.uniform1i(P.u.u_veil, 2);
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, this.arcs.tex);
      gl.uniform1i(P.u.u_arcs, 3);
      gl.uniform2f(P.u.u_vpx, 1 / this.veil.w, 1 / this.veil.h);
      gl.uniform1f(P.u.u_veilAmt, this.diag === 3 ? 0 : this.silk ? R.veil * (0.7 + 0.6 * (this.lumin ?? 0.2)) : 0);
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform2f(P.u.u_res, this.c.width, this.c.height);
      gl.uniform2f(P.u.u_gpx, 1 / this.glow.w, 1 / this.glow.h);
      gl.uniform1f(P.u.u_time, this.t);
      const lum2 = this.lumin ?? 0.2;
      gl.uniform1f(P.u.u_lumin, lum2);
      gl.uniform1f(P.u.u_glowAmt, this.diag === 3 ? 0 : (0.15 + 0.55 * lum2) * R.glow * (this.tw.sheet > 0.5 ? 1.35 : 1));
      gl.uniform1f(P.u.u_trailAmt, this.diag === 2 ? 0 : R.trailOpacity);
      gl.uniform1f(P.u.u_compress, R.compress);
      gl.uniform1f(P.u.u_sat, R.saturation);
      gl.uniform1f(P.u.u_yshift, R.yellowShift);
      gl.uniform1f(P.u.u_toe, R.toe);
      gl.uniform1f(P.u.u_lc, R.localContrast);
      gl.uniform1f(P.u.u_halation, R.halation);
      gl.uniform1f(P.u.u_split, R.splitTone);
      gl.uniform1f(P.u.u_drift, R.colourDrift);
      gl.uniform1f(P.u.u_grain, R.grain);
      gl.uniform1f(P.u.u_arcOn, this.silk && R.silkBright > 0 ? 1 : 0);
      // quiet passages sit lower; intense ones open up
      gl.uniform1f(P.u.u_exposure, (0.95 + 0.75 * lum2) * this.tw.bright);
      const tint = this.colA.map((v) => v * 0.02);
      gl.uniform3fv(P.u.u_base, this.R.palette === 'ink' ? INK_GROUND.map((v, i) => v * 0.8 + tint[i] * 0.5) : [0.03 + tint[0], 0.03 + tint[1], 0.04 + tint[2]]);
      const sa = new Float32Array(MAXS * 4);
      let ns = 0;
      const skyVis = 0.75 - 0.15 * lush;
      for (const st of this.stars) {
        const n = clamp(0.5 + 0.8 * MB.noise3(st.ph * 7.3, this.t * st.tw * 2.4, 0.7));
        const tw = 0.3 + 0.7 * Math.pow(n, 1.4);
        const b = (st.base * tw + st.glint * 0.6) * skyVis;
        sa.set([st.x * this.c.width, st.y * this.c.height, st.size * this.dpr * (0.85 + 0.3 * tw + 0.3 * st.glint), b], ns * 4);
        ns++;
      }
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      // 4. stars on top, one small point each, faded behind bright light
      if (ns) {
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE);
        gl.bindVertexArray(this.vao);
        const PS = this.pStar;
        gl.useProgram(PS.p);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, lOut.tex);
        gl.uniform1i(PS.u.u_light, 0);
        gl.uniform2f(PS.u.u_res, this.c.width, this.c.height);
        gl.uniform1f(PS.u.u_exposure, 0.95 + 0.75 * lum2);
        gl.uniform4fv(PS.u.u_stars, sa);
        gl.drawArrays(gl.POINTS, 0, ns);
        gl.disable(gl.BLEND);
        gl.bindVertexArray(null);
      }
    }

    _flag(text) {
      let tag = document.getElementById('render-tag');
      if (!tag) {
        tag = document.createElement('p');
        tag.id = 'render-tag';
        tag.style.cssText = 'position:fixed;top:36px;right:20px;margin:0;font-size:15px;color:var(--ink-soft);transition:opacity .8s;pointer-events:none';
        document.body.appendChild(tag);
      }
      tag.textContent = text;
      tag.style.opacity = 1;
      clearTimeout(tag._t);
      tag._t = setTimeout(() => { tag.style.opacity = 0; }, 1600);
    }

    // ?dev: a panel of plain-language sliders for experimenting. Changes are
    // live; they are remembered in this browser (on the ?dev link only), and
    // "copy settings" copies them to paste into a message. T hides the panel.
    _devPanel() {
      const R = this.R, TW = this.tw, G = GUIDE;
      const DEF = { R: { ...R }, TW: { ...TW }, G: { ...G } };
      const S = [
        ['Shape and movement'],
        ['Number of waves', 'How many wave lines there are', TW, 'waves', 0.3, 2.5, 0.05],
        ['Wave thickness', 'How wide each wave is', TW, 'thick', 0.1, 3, 0.05],
        ['Size of the whole form', 'How far the waves spread across the screen', TW, 'spread', 0.4, 1.8, 0.05],
        ['Big sweeping curve', 'How much the whole gesture rises and falls', G, 'sweepAmp', 0, 0.45, 0.01],
        ['Bends and folds', 'Medium-size bends along the waves', G, 'foldAmp', 0, 0.2, 0.005],
        ['Small wiggles', 'Smaller wobble inside the waves (lower = smoother)', TW, 'wavy', 0, 2.5, 0.05],
        ['Fine roughness', 'The finest texture in the waves (lower = smoother)', G, 'fine', 0, 1, 0.05],
        ['Turbulence', 'How much particles get pushed off their lines', G, 'turb', 0, 1.5, 0.05],
        ['Dust', 'Specks that drift off the waves (with the highs and in quiet passages)', TW, 'dust', 0, 2, 0.05],
        ['Curls', 'How often the folds swell into curls', G, 'curl', 0, 3, 0.05],
        ['Music reshapes the wave', 'How much the music straightens, deepens and stretches it (0 = fixed shape)', G, 'shapeMusic', 0, 2, 0.05],
        ['Free-drawn line', 'How much the wave is a freely moving line (vs. the repeating curve)', G, 'line', 0, 1, 0.05],
        ['Line height', 'How high the line swings up and down', G, 'lineAmp', 0, 3, 0.05],
        ['Line movement speed', 'How quickly its points rise and fall', G, 'lineSpeed', 0, 4, 0.05],
        ['Beats pluck the line', 'How strongly beats pluck it, sending a ripple along it', G, 'pluck', 0, 3, 0.05],
        ['Turning with the music', 'How far the whole wave turns as the music changes', G, 'turnMusic', 0, 1.5, 0.05],
        ['Moving around', 'How much it drifts around the screen with energy', G, 'driftMusic', 0, 2, 0.05],
        ['Flow speed', 'How fast the light streams along the waves', TW, 'speed', 0, 3, 0.05],
        ['Tilting', 'How far the whole form turns over time', G, 'orient', 0, 2, 0.05],
        ['Beat ripples', 'How strongly beats send ripples through the waves', TW, 'ripples', 0, 3, 0.05],
        ['Look'],
        ['Silky threads', 'Finer, longer threads, a colour gradient along each wave and sparkling highs (0 = the previous look)', TW, 'sheet', 0, 1, 1],
        ['Thread length', 'How long each thread of light lingers: longer is silkier but floatier (dims while the waves move)', TW, 'threadLen', 1, 3, 0.05],
        ['Two currents and intertwining'],
        ['Second current', 'Show a second current alongside the first (0 = off)', TW, 'twoOn', 0, 1, 1],
        ['Second current share', 'How many particles the second current has', TW, 'twoShare', 0.15, 0.6, 0.01],
        ['Second current appears', 'How much musical activity it takes for the second current to part from the first', TW, 'twoThr', 0.05, 0.9, 0.01],
        ['Calm gap', 'How far apart the currents sit when the music is calm', TW, 'twoGap', 0.3, 2, 0.05],
        ['Intertwining', 'Interaction strength: how much musical activity draws them together (0 = never)', TW, 'inter', 0, 1.5, 0.05],
        ['Calm threshold', 'Music below this keeps them apart', TW, 'interThr', 0.1, 0.9, 0.01],
        ['Intertwining amplitude', 'How far they swing across each other when engaged', TW, 'interAmp', 0, 2, 0.05],
        ['Convergence speed', 'How quickly they come together as the music builds', TW, 'interIn', 0.1, 3, 0.05],
        ['Release speed', 'How quickly they part as the music softens', TW, 'interOut', 0.1, 3, 0.05],
        ['Strands'],
        ['Number of strands', 'How many fine strands make up each wave (fewer = clearer gaps)', TW, 'strands', 0.1, 3, 0.05],
        ['Strand fineness', 'How thick the particles that draw the strands are', TW, 'fineness', 0.3, 2.5, 0.05],
        ['Core strand', 'How many particles gather into one grounding strand (0 = none)', TW, 'spine', 0, 0.5, 0.01],
        ['Core brightness', 'How bright the grounding strand is', TW, 'coreBright', 0, 3, 0.05],
        ['Core width', 'How thick the grounding strand is', TW, 'coreSize', 0.5, 3, 0.05],
        ['Core position', 'Where it runs across the wave (0 = middle, -0.5 / 0.5 = an edge)', TW, 'spinePos', -0.6, 0.6, 0.02],
        ['Side waves'],
        ['Side waves', 'How much the smaller waves around the main one show', TW, 'side', 0, 2, 0.05],
        ['Side wave density', 'How many particles the side waves have (0 = no side waves)', TW, 'sideShare', 0, 0.5, 0.01],
        ['Side wave spacing', 'How far out from the main wave they run', TW, 'sideGap', 0.1, 0.5, 0.01],
        ['Side wave thickness', 'How thick they are compared with the main wave', TW, 'sideThin', 0.1, 1.2, 0.05],
        ['Side waves follow the music', 'How much fuller, more upbeat passages bring them forward', TW, 'sideMusic', 0, 1.5, 0.05],
        ['Light and texture'],
        ['Brightness', 'Overall exposure', TW, 'bright', 0.3, 2.5, 0.05],
        ['Trail length', 'How long each particle leaves a trail', R, 'trailBase', 0, 1, 0.01],
        ['Particle trails', 'How much the particle trails show', R, 'trailOpacity', 0, 1.5, 0.05],
        ['Silk streaks', 'The short bright streaks along the waves', R, 'silkBright', 0, 3, 0.05],
        ['Haze', 'The soft veil of light around the waves', R, 'veil', 0, 2.5, 0.05],
        ['Glow', 'Soft glow around the brightest parts', R, 'glow', 0, 4, 0.05],
        ['Warm halo', 'Warm bleed around the strongest highlights', R, 'halation', 0, 2, 0.05],
        ['Shadow depth', 'Holds faint light lower, for deeper darkness', R, 'toe', 0, 0.9, 0.05],
        ['Grain', 'Film grain', R, 'grain', 0, 2, 0.05],
        ['Colour'],
        ['Colour richness', 'Saturation (1 = natural)', R, 'saturation', 0, 2.5, 0.05],
        ['Warm highlights / cool shadows', 'Brighter light leans warm, dimmer leans cool', R, 'splitTone', 0, 1, 0.05],
        ['Shimmer of colour', 'A gentle hue drift across the waves', G, 'irid', 0, 1.2, 0.02],
        ['Bright colours stay coloured', 'Keeps the brightest parts from turning white', R, 'compress', 0, 2, 0.05],
      ];
      const KEY = 'minorbloom-tune';
      const save = () => { try { localStorage.setItem(KEY, JSON.stringify(this._tuneState())); } catch (e) { /* storage off */ } };
      this._tuneState = () => {
        const out = {};
        for (const sp of S) if (sp.length > 1) out[sp[3]] = +sp[2][sp[3]].toFixed(3);
        return out;
      };
      // restore what was set last time (on the ?dev link only)
      try {
        const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
        if (saved) for (const sp of S) if (sp.length > 1 && saved[sp[3]] != null) sp[2][sp[3]] = saved[sp[3]];
      } catch (e) { /* storage off */ }

      const box = document.createElement('div');
      box.id = 'tune';
      box.style.cssText = 'position:fixed;top:12px;left:12px;z-index:9;width:330px;max-height:calc(100vh - 24px);overflow:auto;padding:12px 14px;background:rgba(14,12,20,.86);color:#e6e1ea;font:12px Inter,system-ui,sans-serif;border-radius:8px;line-height:1.5';
      const head = document.createElement('div');
      head.innerHTML = '<b style="font-weight:600">Experiment</b> <span style="opacity:.6">· T hides this panel</span>';
      box.append(head);
      // live readout: why the currents are (or aren't) intertwining
      const read = document.createElement('div');
      read.style.cssText = 'margin-top:8px;padding:6px 8px;border-radius:5px;background:rgba(255,255,255,.06);font-variant-numeric:tabular-nums;line-height:1.6';
      box.append(read);
      const bar = (v) => '▮'.repeat(Math.round(clamp(v) * 10)).padEnd(10, '▯');
      setInterval(() => {
        const d = this.interDbg;
        if (!d) { read.textContent = 'intertwining: waiting for music'; return; }
        read.innerHTML = `<b>second current ${(d.presence * 100).toFixed(0)}%</b> (appears above ${d.pThr.toFixed(2)})<br><b>intertwining ${(d.strength * 100).toFixed(0)}%</b> ${d.engaged ? '· engaged' : '· apart (calm)'}<br>`
          + `music activity ${bar(d.raw)} ${d.raw.toFixed(2)} (threshold ${d.thr.toFixed(2)})<br>`
          + `<span style="opacity:.7">energy ${bar(d.energy)} ${d.energy.toFixed(2)}<br>rhythm ${bar(d.rhythm)} ${d.rhythm.toFixed(2)}<br>`
          + `richness ${bar(d.rich)} ${d.rich.toFixed(2)}<br>change ${bar(d.change)} ${d.change.toFixed(2)}</span>`;
      }, 250);
      const inputs = [];
      for (const sp of S) {
        if (sp.length === 1) {
          const h = document.createElement('div');
          h.textContent = sp[0];
          h.style.cssText = 'margin:12px 0 4px;color:#a89cb4;text-transform:uppercase;letter-spacing:.1em;font-size:10px';
          box.append(h);
          continue;
        }
        const [label, help, obj, key, lo, hi, st] = sp;
        const row = document.createElement('label');
        row.title = help;
        row.style.cssText = 'display:grid;grid-template-columns:1fr 46px;gap:2px 8px;align-items:center;margin:4px 0';
        const name = document.createElement('span');
        name.textContent = label;
        const val = document.createElement('span');
        val.style.cssText = 'text-align:right;opacity:.75;font-variant-numeric:tabular-nums';
        const inp = document.createElement('input');
        Object.assign(inp, { type: 'range', min: lo, max: hi, step: st });
        inp.style.cssText = 'grid-column:1 / 3;width:100%;margin:0';
        const show = () => { inp.value = obj[key]; val.textContent = (+obj[key]).toFixed(st < 0.05 ? 2 : 2); };
        inp.addEventListener('input', () => { obj[key] = +inp.value; val.textContent = (+inp.value).toFixed(2); save(); });
        row.append(name, val, inp);
        box.append(row);
        inputs.push(show);
        show();
      }
      const btns = document.createElement('div');
      btns.style.cssText = 'display:flex;gap:8px;margin-top:12px';
      const mk = (t, fn) => { const b = document.createElement('button'); b.textContent = t; b.style.cssText = 'flex:1;font:12px Inter,system-ui,sans-serif;color:#e6e1ea;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.15);border-radius:5px;padding:6px'; b.addEventListener('click', fn); btns.append(b); return b; };
      const copyBtn = mk('copy settings', async () => {
        const text = 'Minor Bloom settings: ' + JSON.stringify(this._tuneState());
        try { await navigator.clipboard.writeText(text); copyBtn.textContent = 'copied!'; }
        catch (e) { window.prompt('Copy these settings:', text); }
        setTimeout(() => { copyBtn.textContent = 'copy settings'; }, 1500);
      });
      mk('reset', () => {
        Object.assign(R, DEF.R); Object.assign(TW, DEF.TW); Object.assign(G, DEF.G);
        try { localStorage.removeItem(KEY); } catch (e) { /* storage off */ }
        inputs.forEach((f) => f());
      });
      box.append(btns);
      const note = document.createElement('div');
      note.style.cssText = 'margin-top:8px;opacity:.6';
      note.textContent = 'Hover a slider for what it does. Your settings are kept on this link only; the normal site is unchanged.';
      box.append(note);
      this._devSync = () => inputs.forEach((f) => f());
      document.body.appendChild(box);
      window.addEventListener('keydown', (e) => {
        if ((e.key === 't' || e.key === 'T') && !(e.target instanceof HTMLInputElement)) box.hidden = !box.hidden;
      });
    }

    // A still of the current moment, for saving.
    capture(f) {
      this.render(f, 1 / 60);
      const out = document.createElement('canvas');
      out.width = this.c.width;
      out.height = this.c.height;
      out.getContext('2d').drawImage(this.c, 0, 0);
      return out;
    }
  }

  MB.Waves = Waves;
})();
