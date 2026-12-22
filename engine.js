/* Scree demo: the renderer and the editable world. No libraries. */

/* ---------- World: the voxel array plus everything that has to stay in step with it ---------- */
class ScreeWorld {
  constructor(K) {
    const n = K.NX * K.NY * K.NZ; this.K = K;
    this.vol = new Uint8Array(n); this.pristine = new Uint8Array(n); this.H = new Uint8Array(K.LAYER);
    this.cnt = new Uint8Array(K.BX * K.BY * K.BZ); this.top = K.NY; this.oct = new Uint32Array(this.cnt.length).fill(0xcccccccc); this.octS = new Int32Array(this.oct.buffer); this.pend = this.log = null; this.mask = new Uint32Array(this.cnt.length * 2);
    this.light = new Uint8Array(K.GX * K.GY * K.GZ * 4); this.lamps = []; this.solid = 0;
    this.CX = Math.ceil(K.NX / 16); this.CY = Math.ceil(K.NY / 16); this.CZ = Math.ceil(K.NZ / 16);
    this.dirty = new Uint8Array(this.CX * this.CY * this.CZ); this.list = []; this.touched = new Uint8Array(this.dirty.length);
    this.box = null; this.allBricks(); this.stale = false; this.edit = { x: 0, y: 0, z: 0, r: 0, until: 0 };
  }
  get(x, y, z) { const K = this.K; return x < 0 || y < 0 || z < 0 || x >= K.NX || y >= K.NY || z >= K.NZ ? 0 : this.vol[x + K.NX * (z + K.NZ * y)]; }
  setI(i, m) {
    const o = this.vol[i]; if (o === m) return; const K = this.K; this.vol[i] = m;
    const x = i % K.NX, r = (i / K.NX) | 0, z = r % K.NZ, y = (r / K.NZ) | 0;
    if (!o !== !m) {
      const b = (x >> 2) + K.BX * ((z >> 2) + K.BZ * (y >> 2)); this.mask[b * 2 + (y >> 1 & 1)] ^= 1 << ((y & 1) << 4 | (z & 3) << 2 | x & 3);
      if (m) { this.solid++; if (this.cnt[b]++ === 0) this.occupy(x >> 2, y >> 2, z >> 2); }
      else { this.solid--; if (--this.cnt[b] === 0) { this.oct[b] = 0x11111111; this.stale = true; this.grow(x >> 2, y >> 2, z >> 2, x >> 2, y >> 2, z >> 2); } }
    }
    const c = (x >> 4) + this.CX * ((z >> 4) + this.CZ * (y >> 4)); if (!this.dirty[c]) { this.dirty[c] = 1; this.list.push(c); } this.touched[c] = 1;
  }
  set(x, y, z, m) { const K = this.K; if (x >= 0 && y >= 1 && z >= 0 && x < K.NX && y < K.NY && z < K.NZ) this.setI(x + K.NX * (z + K.NZ * y), m); }
  // Which part of the skip table has to be sent again.
  grow(a, b, c, d, e, f) { const q = this.box; if (!q) this.box = [a, b, c, d, e, f]; else { if (a < q[0]) q[0] = a; if (b < q[1]) q[1] = b; if (c < q[2]) q[2] = c; if (d > q[3]) q[3] = d; if (e > q[4]) q[4] = e; if (f > q[5]) q[5] = f; } }
  allBricks() { const K = this.K; this.grow(0, 0, 0, K.BX - 1, K.BY - 1, K.BZ - 1); }
  // Height of the highest occupied brick: rays leaving upward are done there.
  crown() { const n = this.K.BX * this.K.BZ; let i = this.cnt.length; while (i && !this.cnt[i - 1]) i--; this.top = Math.ceil(i / n) * 4; }
  // A brick just gained its first voxel: shorten every jump that would have crossed it.
  occupy(bx, by, bz) {
    const { BX, BY, BZ, CAP } = this.K, d = this.oct, R = CAP - 1, x0 = Math.max(0, bx - R), x1 = Math.min(BX - 1, bx + R), y0 = Math.max(0, by - R), y1 = Math.min(BY - 1, by + R), z0 = Math.max(0, bz - R), z1 = Math.min(BZ - 1, bz + R);
    this.grow(x0, y0, z0, x1, y1, z1); this.top = Math.max(this.top, by * 4 + 4); if (this.log) this.log.push(bx + BX * (bz + BZ * by));
    for (const d of this.pend ? [this.octS, this.pend] : [this.octS]) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) {
      const a = Math.max(Math.abs(y - by), Math.abs(z - bz)), row = BX * (z + BZ * y);
      for (let u = y > by ? 0 : 1; u >= (y < by ? 1 : 0); u--) for (let w = z > bz ? 0 : 1; w >= (z < bz ? 1 : 0); w--) {
        const s = u * 8 + w * 16, r = s + 4, ks = ~(15 << s), kr = ~(15 << r);
        for (let x = x0; x <= bx; x++) { const v = Math.max(a, bx - x), q = d[row + x]; if ((q >>> r & 15) > v) d[row + x] = q & kr | v << r; }
        for (let x = bx; x <= x1; x++) { const v = Math.max(a, x - bx), q = d[row + x]; if ((q >>> s & 15) > v) d[row + x] = q & ks | v << s; }
      }
    }
  }
  touch(x, y, z, r) { Object.assign(this.edit, { x, y, z, r, until: performance.now() + 1400 }); this.lampStale = true; }
  // Pick with the same brick skipping the shader uses.
  ray(o, d, max = 900) {
    const K = this.K, N = [K.NX, K.NY, K.NZ]; let t = 0, ax = -1; const inv = d.map(v => 1 / (Math.abs(v) < 1e-6 ? 1e-6 : v));
    for (let k = 0; k < 3; k++) { const a = -o[k] * inv[k], b = (N[k] - o[k]) * inv[k], lo = Math.min(a, b); if (lo > t) { t = lo; ax = k; } max = Math.min(max, Math.max(a, b)); }
    const sh = (d[0] > 0 ? 4 : 0) + (d[1] > 0 ? 8 : 0) + (d[2] > 0 ? 16 : 0);
    for (let i = 0; i < 600 && t < max; i++) {
      const v = [0, 1, 2].map(k => Math.floor(o[k] + d[k] * t + (k === ax ? Math.sign(d[k]) * .5 : 0))); if (v.some((q, k) => q < 0 || q >= N[k])) return null;
      const b = v.map(q => q >> 2), D = this.oct[b[0] + K.BX * (b[2] + K.BZ * b[1])] >>> sh & 15; let pl;
      if (D > 0) pl = b.map((q, k) => (d[k] > 0 ? q + D : q - D + 1) * 4);
      else { const m = this.get(...v); if (m) { const n = [0, 0, 0]; if (ax >= 0) n[ax] = -Math.sign(d[ax]); return { v, n, t, m, p: o.map((q, k) => q + d[k] * t) }; } pl = v.map((q, k) => q + (d[k] > 0 ? 1 : 0)); }
      t = Infinity; for (let k = 0; k < 3; k++) { const q = (pl[k] - o[k]) * inv[k]; if (q < t) { t = q; ax = k; } }
    }
    return null;
  }
}

/* ---------- Materials: colour, emission, gloss, colour variation, lamp flag ---------- */
const SCREE_BIOMES = (() => {
  const base = [null,
    ['8d8782'], ['b1543a'], ['dc9365'], ['f0d6b2'], ['87392f'], ['6b4837'], ['8a9a42'], ['a9ac4e'], ['efdcb2'], ['f5fafc'], ['58392b'],
    ['c4402f', 0, 0, .17], ['de7f36', 0, 0, .16], ['dcb852', 0, 0, .14], ['2b6a50', 0, 0, .14], ['3c8562', 0, 0, .14],
    ['f3ece0', 0, 0, .05], ['a94536', 0, 0, .1], ['2a5f60', 0, 0, .1], ['6d452b'], ['ffd6a0', .55, .3, .04, 1], ['ffc877', 2.6, 0, .02, 1],
    ['ff5a1a', 1, .1, .12], ['45c2bb', 0, .75, .08], ['f4f0e6', 0, 0, .05], ['e3d5bf', 0, 0, .06], ['cdc0aa', 0, 0, .09], ['a5967f', 0, 0, .1],
    ['7f9140', 0, 0, .15], ['cbad86'], ['f3c153', 0, 0, .11], ['2b2833', 0, .5, .12], ['fff4ef'], ['ff7758', 0, 0, .04], ['a1714a', 0, 0, .1], ['77756c', 0, .35, .1]];
  const set = (o, water) => ({ mats: base.map((b, i) => b && (o[i] ? [o[i], ...b.slice(1)] : b)), ...water });
  return {
    maple: set({}, { deep: [.004, .075, .085], abs: [.40, .105, .095], tint: [1, 1, 1] }),
    salt: set({ 2: 'c98d8b', 3: 'e9bfb2', 4: 'f7e9df', 5: 'a96a72', 6: '9c7f78', 7: 'e9dccb', 8: 'd8c7b4', 9: 'fbf3e8', 12: '2f8f8a', 13: '58b3a4', 14: '9fd0bd', 15: '2a6f78', 16: '3f8b90', 29: '6faa9c' },
      { deep: [.05, .085, .13], abs: [.26, .13, .09], tint: [1, .98, 1.04] }),
    ash: set({ 1: '3b383d', 2: '4a3f43', 3: '5b4c4d', 4: '77645f', 5: '332c33', 6: '3a3235', 7: '6a6157', 8: '7d7263', 9: '4b464b', 10: 'b5aca8', 11: '2e2428', 12: 'ff6a2b', 13: 'ff9640', 14: 'ffc169', 15: '4d5b52', 16: '64715f', 29: '8b7a4f', 30: '8a7c70' },
      { deep: [.012, .03, .045], abs: [.34, .20, .17], tint: [1.05, .94, .88] }),
    thaw: set({ 2: '6f7f93', 3: '93a4b4', 4: 'c9d6de', 5: '55647a', 6: '6a6f78', 7: 'eaf3f6', 8: 'd9e8ee', 9: 'cfdde2', 12: '3f7f6b', 13: '5a9a80', 14: 'eef6f8', 15: '2b6456', 16: '3f7d6b', 29: 'eef6f8', 30: 'aab4b8' },
      { deep: [.008, .07, .12], abs: [.36, .11, .06], tint: [.95, 1, 1.08] }),
  };
})();

/* ---------- Renderer ---------- */
class ScreeEngine {
  constructor(canvas, world) {
    this.canvas = canvas; this.W = world; this.K = world.K;
    const gl = this.gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL2 is not available');
    this.cam = { pos: [160, 60, 420], r: [1, 0, 0], u: [0, 1, 0], f: [0, 0, -1], tan: [.4, .3], shift: [0, 0], focus: 180, dof: 0 };
    this.env = { hour: 8, sun: true, bounce: true, lamps: true, fog: true, mist: .0009 };
    this.pal = new Float32Array(64 * 8); this.palTo = null; this.water = { deep: [0, .07, .08], abs: [.4, .1, .1], tint: [1, 1, 1] };
    this.mode = 0; this.split = 0; this.cursor = [0, 0, 0, 0]; this.rip = new Float32Array(32); this.ripN = 0; this.ripAt = -99; this.sweepY = 1e4;
    this.inst = new Float32Array(4600 * 8); this.instN = 0; this.time = 0; this.frame = 0; this.gpu = {}; this.stats = { uploads: 0 };
    // Quality ladder: resolution scale, light-grid layers per frame, focus taps, reflection steps
    this.levels = [[.34, 5, 0, 40], [.44, 7, 0, 60], [.55, 10, 8, 80], [.68, 16, 12, 110], [.84, 28, 18, 140], [1, 56, 26, 180]];
    this.level = Math.min(innerWidth, innerHeight) < 600 ? 1 : 3; this.fails = {}; this.acc = []; this.settle = 0;
    this.airPx = 10; this.airN = 24; this.biome('maple', true); this.alive = true;
    this.init();
  }

  init() {
    const gl = this.gl, K = this.K, S = SCREE_GLSL;
    if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) throw new Error('Float render targets are not available');
    this.tq = gl.getExtension('EXT_disjoint_timer_query_webgl2'); this.pc = gl.getExtension('KHR_parallel_shader_compile'); this.queries = [];
    gl.bindVertexArray(this.vao0 = gl.createVertexArray());
    const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); return o; };
    const mk = (v, f) => { const p = gl.createProgram(), a = sh(gl.VERTEX_SHADER, v), b = sh(gl.FRAGMENT_SHADER, f); gl.attachShader(p, a); gl.attachShader(p, b); gl.linkProgram(p); return { p, a, b, u: null }; };
    this.P = { gi: mk(S.FULL, S.GI), beam: mk(S.FULL, S.BEAM), trace: mk(S.FULL, S.TRACE.replace('MODE', 'const int uMode=0')), inspect: mk(S.FULL, S.TRACE.replace('MODE', 'uniform int uMode')), air: mk(S.FULL, S.AIR.replaceAll('SLICES', this.nAir = this.slices())), cube: mk(S.CUBE_V, S.CUBE_F), taa: mk(S.FULL, S.TAA), half: mk(S.FULL, S.HALF), down: mk(S.FULL, S.DOWN), up: mk(S.FULL, S.UP), lens: mk(S.FULL, S.LENS) };
    this.ready = false; this.units = {}; this.bound = [];
    this.block = new Float32Array(88); this.ubo = gl.createBuffer(); gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo); gl.bufferData(gl.UNIFORM_BUFFER, this.block.byteLength, gl.DYNAMIC_DRAW); gl.bindBufferRange(gl.UNIFORM_BUFFER, 0, this.ubo, 0, 128); gl.bindBufferRange(gl.UNIFORM_BUFFER, 1, this.ubo, 256, 96);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    const t3 = (fmt, w, h, d, lin, levels = 1) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE15); gl.bindTexture(gl.TEXTURE_3D, t); gl.texStorage3D(gl.TEXTURE_3D, levels, fmt, w, h, d); for (const k of ['MIN', 'MAG']) gl.texParameteri(gl.TEXTURE_3D, gl[`TEXTURE_${k}_FILTER`], lin ? gl.LINEAR : gl.NEAREST); for (const k of 'STR') gl.texParameteri(gl.TEXTURE_3D, gl[`TEXTURE_WRAP_${k}`], gl.CLAMP_TO_EDGE); return t; }; this.t3 = t3;
    this.tVox = t3(gl.R8UI, K.NX, K.NZ, K.NY); this.tBrk = t3(gl.R32UI, K.BX, K.BZ, K.BY); this.tMask = t3(gl.RG32UI, K.BX, K.BZ, K.BY); this.tLamp = t3(gl.RGBA8, K.GX, K.GZ, K.GY, true);
    this.giCur = 0; this.giLayer = 0; this.giSweep = 0; this.giN = 0; this.still = 0;
    // noise: r = smooth, g = white, b/a = smooth, tileable
    const n = 256, px = new Uint8Array(n * n * 4), rnd = (() => { let s = 77; return () => (s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9 | 0, ((s ^ (s >>> 13)) >>> 0) / 4294967296); })();
    const layer = (ch, oct) => { const a = new Float32Array(n * n); let amp = 1; for (const c of oct) { const g = Float32Array.from({ length: c * c }, rnd); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const u = x / n * c, v = y / n * c, X = u | 0, Y = v | 0; let f = u - X, h = v - Y; f = f * f * (3 - 2 * f); h = h * h * (3 - 2 * h); const q = (i, j) => g[(X + i) % c + c * ((Y + j) % c)]; a[x + n * y] += amp * ((q(0, 0) * (1 - f) + q(1, 0) * f) * (1 - h) + (q(0, 1) * (1 - f) + q(1, 1) * f) * h); } amp *= .55; } let lo = 9, hi = -9; for (const v of a) { lo = Math.min(lo, v); hi = Math.max(hi, v); } for (let i = 0; i < a.length; i++) px[i * 4 + ch] = (a[i] - lo) / (hi - lo) * 255; };
    layer(0, [16, 32, 64]); layer(2, [32, 64, 128]); layer(3, [32, 64, 128]); for (let i = 0; i < n * n; i++) px[i * 4 + 1] = rnd() * 255;
    const t2 = (fmt, w, h, lin, rep) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE15); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, fmt, w, h); for (const k of ['MIN', 'MAG']) gl.texParameteri(gl.TEXTURE_2D, gl[`TEXTURE_${k}_FILTER`], lin ? gl.LINEAR : gl.NEAREST); for (const k of 'ST') gl.texParameteri(gl.TEXTURE_2D, gl[`TEXTURE_WRAP_${k}`], rep ? gl.REPEAT : gl.CLAMP_TO_EDGE); return t; }; this.t2 = t2;
    this.tGI = [0, 1].map(() => t2(gl.RGBA16F, K.GX * 8, K.GZ * Math.ceil(K.GY / 8), true)); this.fGI = this.tGI.map(t => { const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); return f; });
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('The light grid format is not renderable here');
    this.tNoise = t2(gl.RGBA8, n, n, true, true); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, n, n, gl.RGBA, gl.UNSIGNED_BYTE, px);
    this.tPal = t2(gl.RGBA16F, 64, 2, false); this.palDirty = true;
    this.vaoC = gl.createVertexArray(); gl.bindVertexArray(this.vaoC); this.bInst = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.bInst); gl.bufferData(gl.ARRAY_BUFFER, this.inst.byteLength, gl.DYNAMIC_DRAW);
    for (const a of [0, 1]) { gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 4, gl.FLOAT, false, 32, a * 16); gl.vertexAttribDivisor(a, 1); }
    gl.bindVertexArray(this.vao0); this.targets = null; this.full();
  }
  // Whole horizontal layers, used while a new world is being printed.
  layers(a, b) { this.lay = this.lay ? [Math.min(a, this.lay[0]), Math.max(b, this.lay[1])] : [a, b]; }
  // Re-send the whole world, used at start and after a lost context.
  full() { const { W } = this; W.list.length = 0; for (let c = 0; c < W.dirty.length; c++) { W.dirty[c] = 1; W.list.push(c); } W.allBricks(); this.lampDirty = true; this.giN = 0; }

  compiled() {
    if (this.ready) return true; const gl = this.gl, ps = Object.values(this.P);
    if (this.pc && ps.some(q => !gl.getProgramParameter(q.p, this.pc.COMPLETION_STATUS_KHR))) return false;
    for (const [name, q] of Object.entries(this.P)) {
      if (!gl.getProgramParameter(q.p, gl.LINK_STATUS)) throw new Error(`${name}: ${gl.getShaderInfoLog(q.a) || ''} ${gl.getShaderInfoLog(q.b) || ''} ${gl.getProgramInfoLog(q.p)}`);
      q.u = {}; q.tex = {}; gl.useProgram(q.p); ['World', 'View'].forEach((n, i) => { const k = gl.getUniformBlockIndex(q.p, n); if (k !== gl.INVALID_INDEX) gl.uniformBlockBinding(q.p, k, i); });
      for (let i = 0; i < gl.getProgramParameter(q.p, gl.ACTIVE_UNIFORMS); i++) { const a = gl.getActiveUniform(q.p, i), nm = a.name.replace('[0]', ''), loc = gl.getUniformLocation(q.p, a.name); if (!loc) continue; q.u[nm] = loc; if ([gl.SAMPLER_2D, gl.SAMPLER_3D, gl.UNSIGNED_INT_SAMPLER_3D].includes(a.type)) { const unit = this.units[nm] ??= Object.keys(this.units).length; q.tex[nm] = [unit, a.type === gl.SAMPLER_2D ? gl.TEXTURE_2D : gl.TEXTURE_3D]; gl.uniform1i(loc, unit); } }
    }
    return this.ready = true;
  }

  biome(name, now) {
    const b = SCREE_BIOMES[name], to = new Float32Array(64 * 8);
    b.mats.forEach((m, i) => { if (!m) return; const [hex, e = 0, g = 0, v = .08, l = 0] = m, c = parseInt(hex, 16); to.set([(c >> 16) / 255, (c >> 8 & 255) / 255, (c & 255) / 255, e], i * 4); to.set([g, v, l, 0], 256 + i * 4); });
    this.palTo = to; this.waterTo = b; if (now) { this.pal.set(to); this.water = { deep: [...b.deep], abs: [...b.abs], tint: [...b.tint] }; } this.palDirty = true;
  }

  // How many haze slices one draw can write: eight where the GPU allows it, four everywhere else.
  slices() {
    const gl = this.gl; if (Math.min(gl.getParameter(gl.MAX_DRAW_BUFFERS), gl.getParameter(gl.MAX_COLOR_ATTACHMENTS)) < 8) return 4;
    const t = gl.createTexture(), f = gl.createFramebuffer(); gl.activeTexture(gl.TEXTURE15); gl.bindTexture(gl.TEXTURE_3D, t); gl.texStorage3D(gl.TEXTURE_3D, 1, gl.RGBA16F, 4, 4, 8); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    for (let i = 0; i < 8; i++) gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, t, 0, i); gl.drawBuffers(Array.from({ length: 8 }, (_, i) => gl.COLOR_ATTACHMENT0 + i));
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE; gl.deleteFramebuffer(f); gl.deleteTexture(t); return ok ? 8 : 4;
  }

  resize() {
    const c = this.canvas, dpr = Math.min(devicePixelRatio || 1, 1.5); let w = Math.max(2, Math.round(c.clientWidth * dpr)), h = Math.max(2, Math.round(c.clientHeight * dpr));
    const cap = Math.sqrt(3.7e6 / (w * h)); if (cap < 1) { w = Math.round(w * cap); h = Math.round(h * cap); }
    const s = this.levels[this.level][0], tw = Math.max(2, Math.round(w * s)), th = Math.max(2, Math.round(h * s)), T = this.targets;
    if (T && T.w === w && T.h === h && T.tw === tw && T.th === th) return;
    const gl = this.gl, mk = (w, h, lin = true, fmt = gl.RGBA16F) => { const t = this.t2(fmt, w, h, lin), f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); return { t, f, w, h }; };
    const kill = o => { gl.deleteTexture(o.t); gl.deleteFramebuffer(o.f); };
    const out = T && T.w === w && T.h === h; let air = T?.air; if (T) { kill(T.trace); kill(T.beam); gl.deleteRenderbuffer(T.depth); if (!out) { T.hist.forEach(kill); T.bloom.forEach(kill); } }
    const beam = mk(Math.ceil(tw / 8), Math.ceil(th / 8), false), trace = mk(tw, th, false), depth = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, depth); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, tw, th);  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    if (!out) { // the haze volume: one texel per 10 output pixels, 24 depths spaced out quadratically
      if (T) { gl.deleteTexture(T.air.t); T.air.f.forEach(f => gl.deleteFramebuffer(f)); }
      const q = this.airPx, aw = Math.ceil(w / q), ah = Math.ceil(h / q), n = this.nAir, t = this.t3(gl.RGBA16F, aw, ah, this.airN, true), f = [];
      for (let a = 0; a < this.airN; a += n) { const o = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, o); for (let i = 0; i < n; i++) gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, t, 0, a + i); gl.drawBuffers(Array.from({ length: n }, (_, i) => gl.COLOR_ATTACHMENT0 + i)); f.push(o); }
      air = { t, f, w: aw, h: ah };
    }
    if (!out) { c.width = w; c.height = h; this.reset = true; }
    const bloom = out ? T.bloom : []; if (!out) for (let i = 1; i <= 6; i++) bloom.push(mk(Math.max(2, w >> i), Math.max(2, h >> i), true, gl.R11F_G11F_B10F));
    let half = T?.half; if (!out) { if (half) kill(half); half = mk(bloom[0].w, bloom[0].h); gl.bindFramebuffer(gl.FRAMEBUFFER, half.f); [bloom[0].t, half.t].forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0)); gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]); }
    this.targets = { w, h, tw, th, fresh: true, trace, depth, beam, bloom, half, air, hist: out ? T.hist : [mk(w, h), mk(w, h)], cur: out ? T.cur : 0 };
  }

  ripple(x, z, s = .5) { this.rip.set([x, z, this.time, s], (this.ripN++ & 7) * 4); this.ripAt = this.time; }

  /* Sun, moon and sky from the hour of the day. */
  sky(hour) {
    const a = (hour - 6) / 12 * Math.PI, nrm = v => { const l = Math.hypot(...v); return v.map(q => q / l); }, mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t), ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    const sun = nrm([Math.cos(a), Math.sin(a) * .95, .34 + .34 * Math.max(0, Math.sin(a))]), moon = nrm([-Math.cos(a) * .8 + .25, -Math.sin(a) * .8, .55]), y = sun[1];
    const keys = [ // sine of sun height, zenith, horizon, glow, light colour
      [-.32, [.006, .013, .036], [.014, .034, .066], [0, 0, 0], [0, 0, 0]],
      [-.12, [.020, .040, .115], [.15, .115, .16], [.32, .10, .04], [0, 0, 0]],
      [.0, [.060, .110, .260], [.66, .33, .22], [1.0, .34, .08], [1.1, .36, .10]],
      [.14, [.085, .205, .50], [.90, .58, .38], [.95, .44, .14], [3.7, 1.85, .80]],
      [.36, [.060, .26, .78], [.46, .73, 1.0], [.5, .34, .18], [4.6, 3.45, 2.25]],
      [.8, [.045, .25, .80], [.35, .68, 1.0], [.35, .3, .2], [4.5, 4.0, 3.2]]];
    let i = 0; while (i < keys.length - 2 && y > keys[i + 1][0]) i++; const t = Math.min(1, Math.max(0, (y - keys[i][0]) / (keys[i + 1][0] - keys[i][0]))), [zen, hor, glow, col] = [1, 2, 3, 4].map(k => mix(keys[i][k], keys[i + 1][k], t));
    const night = ss(.02, -.2, y), day = y > -.07, tint = this.water.tint;
    return { dir: day ? sun : moon, y, night, zen: zen.map((v, k) => v * tint[k]), hor: hor.map((v, k) => v * tint[k]), glow: day ? glow : glow.map(v => v * .4),
      col: day ? col.map((v, k) => v * ss(-.05, .05, y) * tint[k]) : [.10, .155, .27].map(v => v * ss(-.07, -.24, y)),
      lamp: ss(.17, -.06, y) * 2.9 + .1, exp: .86 + night * 1.15 + ss(.3, .0, y) * .16 };
  }

  // Each sampler name owns a texture unit, so passes that share the world only bind what changed.
  use(q, tex) { const gl = this.gl; gl.useProgram(q.p); for (const n in q.tex) { const t = tex[n], [u, type] = q.tex[n]; if (!t || this.bound[u] === t) continue; this.bound[u] = t; gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(type, t); } return q.u; }
  // Light, sky and camera go to the GPU once per frame.
  shared(jit) {
    const gl = this.gl, s = this.S, e = this.env, c = this.cam, [x, y, z] = s.dir, l = Math.hypot(x, z), a = z / l, b = -x / l, lum = .25 + 1.5 * s.hor[1], d = this.water.deep, U = this.block;
    U.set([x, y, z, e.lamps ? s.lamp : 0, a, 0, b, s.night, y * b, z * a - x * b, -y * a, this.time, ...s.col, e.bounce ? 1 : .02, ...s.zen, e.sun ? 1 : 0, ...s.hor, this.W.top, ...s.glow, 0, d[0] * lum, d[1] * lum, d[2] * lum, 0]);
    U.set([...c.r, 0, ...c.u, 0, ...c.f, 0, ...c.pos, 0, ...c.tan, ...c.shift, ...jit, 0, 0], 64);
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo); gl.bufferSubData(gl.UNIFORM_BUFFER, 0, U);
  }
  timed(name, fn) { const gl = this.gl; if (!this.sample) return fn(); const q = gl.createQuery(); gl.beginQuery(this.tq.TIME_ELAPSED_EXT, q); fn(); gl.endQuery(this.tq.TIME_ELAPSED_EXT); this.queries.push([name, q]); }
  poll() {
    const gl = this.gl; if (!this.tq) return; if (gl.getParameter(this.tq.GPU_DISJOINT_EXT)) { this.queries.forEach(q => gl.deleteQuery(q[1])); this.queries = []; return; }
    while (this.queries.length && gl.getQueryParameter(this.queries[0][1], gl.QUERY_RESULT_AVAILABLE)) { const [n, q] = this.queries.shift(), ms = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6; gl.deleteQuery(q); this.gpu[n] = this.gpu[n] === undefined ? ms : this.gpu[n] * .8 + ms * .2; }
  }

  upload() {
    const { gl, W, K } = this; let bytes = 0; gl.activeTexture(gl.TEXTURE15); // unit 15 is for uploads, so the bindings the passes rely on stay put
    if (this.lay || W.list.length || this.lampDirty) this.still = 0;
    if (this.lay) { const [a, b] = this.lay; this.lay = null; gl.bindTexture(gl.TEXTURE_3D, this.tVox); gl.texSubImage3D(gl.TEXTURE_3D, 0, 0, 0, a, K.NX, K.NZ, b - a, gl.RED_INTEGER, gl.UNSIGNED_BYTE, W.vol, a * K.LAYER); bytes += (b - a) * K.LAYER; const c = a >> 2, n = (b + 3 >> 2) - c, L = K.BX * K.BZ; gl.bindTexture(gl.TEXTURE_3D, this.tMask); gl.texSubImage3D(gl.TEXTURE_3D, 0, 0, 0, c, K.BX, K.BZ, n, gl.RG_INTEGER, gl.UNSIGNED_INT, W.mask, c * L * 2); bytes += n * L * 8; }
    if (W.list.length) {
      const all = W.list.length > W.dirty.length * .6, at = c => { const r = (c / W.CX) | 0; return [c % W.CX * 16, r % W.CZ * 16, ((r / W.CZ) | 0) * 16]; };
      gl.bindTexture(gl.TEXTURE_3D, this.tVox);
      if (all) { gl.texSubImage3D(gl.TEXTURE_3D, 0, 0, 0, 0, K.NX, K.NZ, K.NY, gl.RED_INTEGER, gl.UNSIGNED_BYTE, W.vol); bytes += W.vol.length; }
      else { gl.pixelStorei(gl.UNPACK_ROW_LENGTH, K.NX); gl.pixelStorei(gl.UNPACK_IMAGE_HEIGHT, K.NZ); for (const c of W.list) { const [x, z, y] = at(c); gl.texSubImage3D(gl.TEXTURE_3D, 0, x, z, y, 16, 16, 16, gl.RED_INTEGER, gl.UNSIGNED_BYTE, W.vol, x + K.NX * (z + K.NZ * y)); bytes += 4096; } }
      gl.bindTexture(gl.TEXTURE_3D, this.tMask);
      if (all) { gl.texSubImage3D(gl.TEXTURE_3D, 0, 0, 0, 0, K.BX, K.BZ, K.BY, gl.RG_INTEGER, gl.UNSIGNED_INT, W.mask); bytes += W.mask.byteLength; }
      else { gl.pixelStorei(gl.UNPACK_ROW_LENGTH, K.BX); gl.pixelStorei(gl.UNPACK_IMAGE_HEIGHT, K.BZ); for (const c of W.list) { const [x, z, y] = at(c).map(v => v >> 2); gl.texSubImage3D(gl.TEXTURE_3D, 0, x, z, y, 4, 4, 4, gl.RG_INTEGER, gl.UNSIGNED_INT, W.mask, (x + K.BX * (z + K.BZ * y)) * 2); bytes += 512; } }
      gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0); gl.pixelStorei(gl.UNPACK_IMAGE_HEIGHT, 0); W.dirty.fill(0); W.list.length = 0;
    }
    if (W.box) {
      const [a, b, c, d, f, g] = W.box; W.box = null; gl.bindTexture(gl.TEXTURE_3D, this.tBrk); gl.pixelStorei(gl.UNPACK_ROW_LENGTH, K.BX); gl.pixelStorei(gl.UNPACK_IMAGE_HEIGHT, K.BZ);
      gl.texSubImage3D(gl.TEXTURE_3D, 0, a, c, b, d - a + 1, g - c + 1, f - b + 1, gl.RED_INTEGER, gl.UNSIGNED_INT, W.oct, a + K.BX * (c + K.BZ * b)); bytes += (d - a + 1) * (g - c + 1) * (f - b + 1) * 4;
      gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0); gl.pixelStorei(gl.UNPACK_IMAGE_HEIGHT, 0);
    }
    if (this.lampDirty) { gl.bindTexture(gl.TEXTURE_3D, this.tLamp); gl.texSubImage3D(gl.TEXTURE_3D, 0, 0, 0, 0, K.GX, K.GZ, K.GY, gl.RGBA, gl.UNSIGNED_BYTE, W.light); bytes += W.light.length; this.lampDirty = false; }
    if (this.palDirty) { gl.bindTexture(gl.TEXTURE_2D, this.tPal); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 64, 2, gl.RGBA, gl.FLOAT, this.pal); this.palDirty = false; }
    this.stats.uploads = this.stats.uploads * .9 + bytes * .1;
  }

  /* One slice-by-slice sweep of the light grid. Every cell shares a direction per sweep, so the estimate converges without speckle. */
  lightGrid(layers) {
    const { gl, K, W } = this, q = this.P.gi; let left = layers;
    while (left > 0) {
      const i = this.giSweep, g = (i * .61803398875) % 1, v = (i * .75487766625 + .5) % 1, y = 1 - 2 * v, r = Math.sqrt(1 - y * y), a = g * 6.2831853;
      const u = this.use(q, { uVox: this.tVox, uBrk: this.tBrk, uMask: this.tMask, uGI: this.tGI[this.giCur], uLamp: this.tLamp, uPal: this.tPal, uNoise: this.tNoise });
      gl.uniform3f(u.uDir, r * Math.cos(a), y, r * Math.sin(a)); const s = this.S.dir, j = () => (Math.random() - .5) * .03; gl.uniform3f(u.uSunJ, s[0] + j(), s[1] + j(), s[2] + j());
      const E = W.edit; gl.uniform4f(u.uEdit, E.x, E.y, E.z, performance.now() < E.until ? E.r : 0); gl.uniform1f(u.uAlpha, Math.max(1 / (this.giN + 2), this.lightMoving ? .055 : .008)); gl.uniform1i(u.uSweep, i);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fGI[1 - this.giCur]); const n = Math.min(left, K.GY - this.giLayer);
      for (let l = this.giLayer, end = l + n; l < end;) { const col = l & 7, rows = col ? 0 : (end - l) >> 3, w = rows ? 8 : Math.min(8 - col, end - l); gl.viewport(col * K.GX, (l >> 3) * K.GZ, w * K.GX, (rows || 1) * K.GZ); gl.drawArrays(gl.TRIANGLES, 0, 3); l += rows ? rows * 8 : w; }
      this.giLayer += n; left -= n; if (this.giLayer >= K.GY) { this.giLayer = 0; this.giCur = 1 - this.giCur; this.giSweep++; this.giN++; this.still++; }
    }
  }

  viewProj() {
    const c = this.cam, n = .5, f = 4000, A = (f + n) / (f - n), B = -2 * f * n / (f - n), d = v => v[0] * c.pos[0] + v[1] * c.pos[1] + v[2] * c.pos[2], [tx, ty] = c.tan, [sx, sy] = c.shift; this.dep = [A, B];
    const row = (v, k, o = 0) => [v[0] * k, v[1] * k, v[2] * k, -d(v) * k + o], add = (a, b, k) => a.map((q, i) => q + b[i] * k), F = row(c.f, 1), X = add(row(c.r, 1 / tx), F, sx), Y = add(row(c.u, 1 / ty), F, sy), Z = row(c.f, A, B);
    return new Float32Array([X[0], Y[0], Z[0], F[0], X[1], Y[1], Z[1], F[1], X[2], Y[2], Z[2], F[2], X[3], Y[3], Z[3], F[3]]);
  }

  render(dt) {
    const gl = this.gl; if (!this.compiled()) return false; this.resize(); this.time += dt; this.frame++;
    const T = this.targets, L = this.levels[this.level], e = this.env, c = this.cam;
    // ease the palette and water toward the chosen biome
    let moved = 0; const k = 1 - Math.exp(-dt * 5); for (let i = 0; i < this.pal.length; i++) { const d = this.palTo[i] - this.pal[i]; if (Math.abs(d) > .002) { this.pal[i] += d * k; moved = 1; } else this.pal[i] = this.palTo[i]; }
    for (const n of ['deep', 'abs', 'tint']) this.water[n] = this.water[n].map((v, i) => v + (this.waterTo[n][i] - v) * k); if (moved) this.palDirty = true;
    this.S = this.sky(e.hour); const dh = Math.abs(e.hour - (this.lastHour ?? e.hour)); this.lastHour = e.hour; if (dh > .0004 || moved) this.moveT = this.time; this.lightMoving = this.time - (this.moveT ?? -9) < .7; if (this.lightMoving) this.giN = Math.min(this.giN, 16);
    this.sample = !!this.tq && this.frame % 12 === 0 && this.queries.length < 12; this.poll();
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); gl.bindVertexArray(this.vao0);
    const VP = this.viewProj(), h2 = (i, b) => { let f = 1, r = 0; while (i) { f /= b; r += f * (i % b); i = (i / b) | 0; } return r; }, j = this.frame % 16 + 1, jit = [h2(j, 2) - .5, h2(j, 3) - .5];
    this.upload(); this.shared(jit);
    // Nothing has changed for 240 sweeps, so the average has settled: keep it ticking over instead of redoing all of it.
    if (this.lightMoving || performance.now() < this.W.edit.until) this.still = 0;
    this.timed('light', () => this.lightGrid(this.giN < 40 ? Math.min(56, L[1] * 2) : this.still < 240 ? L[1] : Math.min(2, L[1])));
    const wt = { uVox: this.tVox, uBrk: this.tBrk, uMask: this.tMask, uGI: this.tGI[this.giCur], uLamp: this.tLamp, uPal: this.tPal, uNoise: this.tNoise };
    if (e.fog) this.timed('air', () => {
      const u = this.use(this.P.air, wt), A = T.air; gl.viewport(0, 0, A.w, A.h); gl.uniform2f(u.uRes, A.w, A.h); gl.uniform1f(u.uMist, e.mist); gl.uniform1f(u.uFrame, this.frame % 64); gl.uniform1i(u.uSlices, this.airN);
      const o = this.airCam, slow = o && !T.fresh && this.still > 2 && Math.hypot(...c.pos.map((v, i) => v - o[i])) < .1 && Math.hypot(...c.f.map((v, i) => v - o[i + 3])) < 4e-4; if (!slow || this.frame % A.f.length === 0) this.airCam = [...c.pos, ...c.f];
      A.f.forEach((f, i) => { if (slow && i !== this.frame % A.f.length) return; gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.uniform1i(u.uFirst, i * this.nAir); gl.drawArrays(gl.TRIANGLES, 0, 3); });
    });
    this.timed('trace', () => {
      const b = this.use(this.P.beam, wt); gl.bindFramebuffer(gl.FRAMEBUFFER, T.beam.f); gl.viewport(0, 0, T.beam.w, T.beam.h); gl.uniform2f(b.uRes, T.tw, T.th); gl.drawArrays(gl.TRIANGLES, 0, 3);
      const u = this.use(this.mode ? this.P.inspect : this.P.trace, { ...wt, uAir: T.air.t, uBeam: T.beam.t }); T.fresh = false; gl.bindFramebuffer(gl.FRAMEBUFFER, T.trace.f); gl.viewport(0, 0, T.tw, T.th); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.ALWAYS); gl.depthMask(true);
      gl.uniform2f(u.uRes, T.tw, T.th); gl.uniform2fv(u.uDep, this.dep);
      gl.uniform4fv(u.uCur, this.cursor); gl.uniform4fv(u.uRip, this.rip); gl.uniform1i(u.uRipN, this.time - this.ripAt < 7 ? 8 : 0); gl.uniform1f(u.uSweepY, this.sweepY); gl.uniform1f(u.uMist, e.mist); gl.uniform1f(u.uFogOn, e.fog ? 1 : 0); gl.uniform1f(u.uSplit, this.split); gl.uniform1f(u.uFrame, this.frame % 64); gl.uniform3fv(u.uAbs, this.water.abs); gl.uniform1i(u.uMode, this.mode); gl.uniform1i(u.uRefl, L[3]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    });
    if (this.instN) this.timed('cubes', () => {
      const u = this.use(this.P.cube, wt); gl.uniform1f(u.uCut, this.mode ? this.split * T.tw : 1e6); gl.depthFunc(gl.LESS); gl.uniformMatrix4fv(u.uVP, false, VP); gl.uniform2f(u.uRes, T.tw, T.th);
      gl.bindVertexArray(this.vaoC); gl.bindBuffer(gl.ARRAY_BUFFER, this.bInst); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.inst, 0, this.instN * 8); gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, this.instN); gl.bindVertexArray(this.vao0);
    });
    gl.disable(gl.DEPTH_TEST);
    this.timed('resolve', () => {
      const u = this.use(this.P.taa, { uCurT: T.trace.t, uHis: T.hist[T.cur].t }), o = T.hist[1 - T.cur]; gl.bindFramebuffer(gl.FRAMEBUFFER, o.f); gl.viewport(0, 0, T.w, T.h);
      gl.uniform2f(u.uCurRes, T.tw, T.th); gl.uniform2f(u.uOutRes, T.w, T.h); gl.uniformMatrix4fv(u.uPrev, false, this.prevVP || VP); gl.uniform1f(u.uBlend, this.reset ? 1 : .11); gl.uniform1f(u.uK, 1.6 + L[0] * 3);
      gl.drawArrays(gl.TRIANGLES, 0, 3); T.cur = 1 - T.cur; this.reset = false; this.prevVP = VP;
    });
    this.timed('lens', () => {
      const src = T.hist[T.cur], B = T.bloom, focus = u => { gl.uniform2f(u.uRes, T.w, T.h); gl.uniform1f(u.uFocus, c.focus); gl.uniform1f(u.uDof, c.dof * .012); gl.uniform1i(u.uTaps, c.dof > .001 ? L[2] : 0); }; let a = B[0], u = this.use(this.P.half, { uSrc: src.t });
      gl.bindFramebuffer(gl.FRAMEBUFFER, T.half.f); gl.viewport(0, 0, a.w, a.h); focus(u); gl.uniform1f(u.uFirst, 3.4); gl.drawArrays(gl.TRIANGLES, 0, 3);
      for (const b of B.slice(1)) { u = this.use(this.P.down, { uSrc: a.t }); gl.bindFramebuffer(gl.FRAMEBUFFER, b.f); gl.viewport(0, 0, b.w, b.h); gl.uniform2f(u.uPx, 1 / a.w, 1 / a.h); gl.drawArrays(gl.TRIANGLES, 0, 3); a = b; }
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); for (let i = B.length - 1; i > 1; i--) { const s = B[i], d = B[i - 1]; u = this.use(this.P.up, { uSrc: s.t }); gl.bindFramebuffer(gl.FRAMEBUFFER, d.f); gl.viewport(0, 0, d.w, d.h); gl.uniform2f(u.uPx, 1 / s.w, 1 / s.h); gl.drawArrays(gl.TRIANGLES, 0, 3); } gl.disable(gl.BLEND);
      u = this.use(this.P.lens, { uSrc: src.t, uBloom: B[1].t, uHalf: T.half.t }); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, T.w, T.h);
      focus(u); gl.uniform1f(u.uExp, this.S.exp); gl.uniform1f(u.uBl, .09); gl.uniform1f(u.uSplit, this.split); gl.uniform1f(u.uSharp, .3 + (1 - L[0]) * .3); gl.uniform1i(u.uMode, this.mode); gl.drawArrays(gl.TRIANGLES, 0, 3);
    });
    return true;
  }

  /* Move along the quality ladder from measured frame times. A level that missed its budget is not retried for a while. */
  adapt(ms, now) {
    if (ms > 200 || this.locked) return; this.acc.push(ms); if (this.acc.length < 40) return;
    const s = this.acc.sort((a, b) => a - b), mid = s[20], hi = s[34]; this.acc = []; if (now < this.settle) return;
    const total = this.tq ? Object.values(this.gpu).reduce((a, b) => a + b, 0) : 0;
    const bound = !total || total > mid * .4; // long frames with an idle GPU are the browser throttling us, not the renderer
    if (mid > 22 && bound && this.level > 0) { this.fails[this.level] = now; this.level -= mid > 40 && this.level > 1 ? 2 : 1; this.settle = now + 900; }
    else if (this.level < this.levels.length - 1 && (mid < 17.6 && hi < 21 || !bound) && (!total || total < 8) && !(now - this.fails[this.level + 1] < 45000)) { this.level++; this.settle = now + 1100; }
  }
}
