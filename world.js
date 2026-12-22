/* Scree demo: world generation.
   ScreeKit() is self-contained on purpose. The page calls it directly, and its source is
   also handed to a Web Worker so that terrain can be rebuilt without dropping frames. */
function ScreeKit() {
  const NX = 320, NY = 112, NZ = 320, LAYER = NX * NZ;   // voxels; y is up
  const WL = 14;                                         // sea level
  const BX = NX / 4, BY = NY / 4, BZ = NZ / 4;           // 4x4x4 bricks used to skip empty space
  const GX = NX / 2, GY = NY / 2, GZ = NZ / 2;           // half-resolution light grid
  const idx = (x, y, z) => x + NX * (z + NZ * y);

  const M = { ROCK: 1, ST1: 2, ST2: 3, ST3: 4, ST4: 5, DIRT: 6, GRASS: 7, GRASS2: 8, SAND: 9, SNOW: 10, TRUNK: 11,
    LEAF1: 12, LEAF2: 13, LEAF3: 14, CON1: 15, CON2: 16, WALL: 17, ROOF: 18, ROOFD: 19, TIMBER: 20, WIN: 21, LAMP: 22,
    LAVA: 23, WATER: 24, LETTER: 25, LETTER2: 26, BRICK: 27, BRICKD: 28, MOSS: 29, PATH: 30, SANDL: 31, OBS: 32,
    FLOWER: 33, SAIL: 34, PLANK: 35, WET: 36 };
  // Materials that count as ground. Anything connected to one of these stays up.
  const ANCHOR = new Uint8Array(256);
  for (const m of [M.ROCK, M.ST1, M.ST2, M.ST3, M.ST4, M.DIRT, M.GRASS, M.GRASS2, M.SAND, M.SNOW, M.PATH]) ANCHOR[m] = 1;

  const mix = (a, b, t) => a + (b - a) * t;
  const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

  function generate(p) {
    const vol = new Uint8Array(NX * NY * NZ), H = new Uint8Array(LAYER), busy = new Uint8Array(LAYER);
    const S = (p.seed | 0) * 7919;
    const h2 = (x, z, s) => {
      let h = Math.imul(x, 374761393) ^ Math.imul(z, 668265263) ^ Math.imul(s + S, 1274126177);
      h = Math.imul(h ^ (h >>> 13), 1103515245); h = Math.imul(h ^ (h >>> 15), 2654435761); return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    };
    const vn = (x, z, s) => {
      const X = Math.floor(x), Z = Math.floor(z); let u = x - X, v = z - Z; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
      const a = h2(X, Z, s), b = h2(X + 1, Z, s), c = h2(X, Z + 1, s), d = h2(X + 1, Z + 1, s);
      return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
    };
    const fbm = (x, z, s, o) => { let a = 0, w = .5, n = 0; for (let i = 0; i < o; i++) { a += w * vn(x, z, s + i * 17); n += w; w *= .5; x = x * 2.03 + 11.7; z = z * 2.03 + 5.3; } return a / n; };
    let rs = (S ^ 0x9e3779b9) >>> 0;
    const rnd = () => { rs = (rs + 0x6D2B79F5) >>> 0; let t = rs; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

    /* ---- height field ---- */
    const F = new Float32Array(LAYER);
    for (let z = 0; z < NZ; z++) for (let x = 0; x < NX; x++) {
      const r = Math.hypot((x - 160) / 150, (z - 146) / 142) + (fbm(x * .014, z * .014, 1, 4) - .5) * .62;
      const land = ss(1.0, .62, r);
      let h = 3 + land * 16 + land * land * (fbm(x * .03, z * .03, 2, 3) - .35) * 18;
      const md = Math.hypot((x - 116) / 84, (z - 130) / 66) + (fbm(x * .028, z * .028, 3, 3) - .5) * .42;
      const rid = 1 - Math.abs(2 * fbm(x * .021, z * .021, 4, 4) - 1);
      h += Math.pow(ss(1, 0, md), 1.25) * p.relief * (52 + 44 * rid * rid) * land;
      if (h > WL + 4) { const q = h / 9, f = q - Math.floor(q); h = mix(h, (Math.floor(q) + ss(.58, 1, f)) * 9, p.terraces); }
      // bay in front of the sign
      h = mix(h, Math.min(h, 9 - ss(250, 300, z) * 6), ss(224, 244, z));
      // cove under the aqueduct, and the rock the lighthouse stands on
      const co = Math.hypot((x - 72) / 54, (z - 212) / 23); h = mix(Math.min(h, 8), h, ss(.72, 1.12, co));
      const lr = Math.hypot(x - 24, z - 212) + (vn(x * .2, z * .2, 9) - .5) * 5; h = mix(h, 22, ss(17, 11, lr));
      // terraced town
      const ex = Math.max(0, Math.abs(x - 236) - 40), ez = Math.max(0, Math.abs(z - 184) - 36), te = Math.hypot(ex, ez);
      h = mix(20 + 5 * Math.min(3, Math.max(0, Math.floor((220 - z) / 18))), h, ss(0, 15, te));
      // stepped quarry bowl
      const bd = Math.hypot(x - 160, z - 58);
      if (bd < 54) { const st = bd < 11 ? 22 : 22 + 5 * Math.min(5, 1 + Math.floor((bd - 11) / 6)); h = mix(st, h, ss(41, 54, bd)); }
      // ledge under the letters
      const lx = Math.max(0, Math.abs(x - 160) - 80), lz = Math.max(0, Math.abs(z - 266) - 9);
      const le = Math.hypot(lx, lz) + (vn(x * .16, z * .16, 12) - .5) * 9;
      h = Math.max(h, WL + 1.6 - Math.max(0, le - 2.5) * 1.3);
      F[x + NX * z] = h;
    }
    for (let i = 0; i < LAYER; i++) H[i] = Math.max(1, Math.min(NY - 8, Math.round(F[i])));

    /* ---- columns ---- */
    const bands = [M.ST1, M.ST2, M.ST2, M.ST3, M.ST1, M.ST4, M.ST2, M.ST3, M.ST3, M.ST1, M.ST4, M.ST1, M.ST2];
    for (let z = 0; z < NZ; z++) for (let x = 0; x < NX; x++) {
      const c = x + NX * z, h = H[c];
      const sl = Math.max(Math.abs(h - H[z * NX + Math.max(0, x - 1)]), Math.abs(h - H[z * NX + Math.min(NX - 1, x + 1)]),
        Math.abs(h - H[Math.max(0, z - 1) * NX + x]), Math.abs(h - H[Math.min(NZ - 1, z + 1) * NX + x]));
      const wob = vn(x * .035, z * .035, 21) * 9, bowl = Math.hypot(x - 160, z - 58) < 42;
      const sandy = h <= WL + 2 + vn(x * .08, z * .08, 22) * 2.4;
      const snow = h > 74 + vn(x * .1, z * .1, 23) * 9;
      const gr = vn(x * .06, z * .06, 24) > .52 ? M.GRASS2 : M.GRASS;
      for (let y = 0; y <= h; y++) {
        const d = h - y; let m;
        if (d < 3 && !bowl && (sl < 4 || d === 0 && sl < 6)) m = sandy ? M.SAND : snow ? M.SNOW : d === 0 ? gr : M.DIRT;
        else m = y < WL - 3 ? M.ROCK : bands[Math.floor((y + wob) / 2.7) % bands.length];
        vol[c + LAYER * y] = m;
      }
      if (bowl) busy[c] = 1;
      if (h > WL + 3 && sl < 2 && !snow && !bowl && h2(x, z, 31) < .035) vol[c + LAYER * (h + 1)] = h2(x, z, 32) < .3 ? M.FLOWER : gr;
    }

    /* ---- drawing helpers ---- */
    const inb = (x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < NX && y < NY && z < NZ;
    const put = (x, y, z, m) => { if (inb(x, y, z)) vol[x + NX * (z + NZ * y)] = m; };
    const get = (x, y, z) => inb(x, y, z) ? vol[x + NX * (z + NZ * y)] : 0;
    const box = (x0, y0, z0, x1, y1, z1, m) => { for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) put(x, y, z, m); };
    const claim = (x0, z0, x1, z1) => { for (let z = Math.max(0, z0); z <= Math.min(NZ - 1, z1); z++) for (let x = Math.max(0, x0); x <= Math.min(NX - 1, x1); x++) busy[x + NX * z] = 1; };
    const lamps = [];
    const lamp = (x, y, z, c, R) => lamps.push({ x, y, z, c, R, i: idx(x, y, z) });
    const WARM = [1, .62, .3];

    /* ---- the sign ---- */
    const LW = 26, LH = 36, LD = 12, LX = 85, LZ = 260, LY = WL + 2;
    const glyph = {
      S: (u, v) => (v < 8 || v >= 14 && v < 22 || v >= 28 || u < 8 && v < 22 || u >= 18 && v >= 14) && !(u + v < 4) && !(LW - 1 - u + LH - 1 - v < 4) && !(LW - 1 - u + v < 3) && !(u + LH - 1 - v < 3),
      C: (u, v) => (v < 8 || v >= 28 || u < 8 || u >= 18 && (v < 12 || v >= 24)) && !(u + v < 5) && !(u + LH - 1 - v < 5) && !(LW - 1 - u + v < 3) && !(LW - 1 - u + LH - 1 - v < 3),
      R: (u, v) => (u < 8 || v < 8 || v >= 14 && v < 22 && u < 22 || u >= 18 && v < 20 || v >= 20 && u >= 8 + (v - 20) * .58 && u < 17 + (v - 20) * .58) && !(LW - 1 - u + v < 5),
      E: (u, v) => u < 8 || v < 8 || v >= 28 || v >= 14 && v < 22 && u < 22,
    };
    [...'SCREE'].forEach((ch, k) => {
      const ox = LX + k * 31, g = glyph[ch];
      for (let v = 0; v < LH; v++) for (let u = 0; u < LW; u++) {
        if (!g(u, v)) continue;
        const rim = !g(u - 1, v) + !g(u + 1, v) + !g(u, v - 1) + !g(u, v + 1) + (u === 0) + (u === LW - 1) + (v === 0) + (v === LH - 1);
        const y = LY + LH - 1 - v, x = ox + u;
        for (let d = 0; d < LD; d++) {
          const ends = (d === 0) + (d === LD - 1);
          if (rim && rim + ends >= 2 && h2(x * 3 + d, y * 5, 41) < .2) continue;
          put(x, y, LZ + d, y < LY + 3 ? M.WET : (y - LY) % 9 === 8 || vn((x + d) * .16, y * .34, 42) > .8 ? M.LETTER2 : M.LETTER);
        }
        if ((v === 0 || !g(u, v - 1)) && y > LY + 6)
          for (let d = 0; d < LD; d++) if (vn(x * .17, (LZ + d) * .22 + y, 43) > .56 && get(x, y, LZ + d)) { put(x, y, LZ + d, M.MOSS); if (h2(x, d + y, 44) < .16) put(x, y + 1, LZ + d, M.GRASS2); }
      }
      for (let u = 0; u < LW; u++) for (let d = 0; d < LD; d++) for (let y = H[ox + u + NX * (LZ + d)] + 1; y < LY; y++) put(ox + u, y, LZ + d, M.ROCK);
    });
    claim(76, 252, 244, 280);

    /* ---- town ---- */
    const house = (x0, z0, w, d, h, roof) => {
      let y0 = 255; for (let z = z0; z < z0 + d; z++) for (let x = x0; x < x0 + w; x++) y0 = Math.min(y0, H[x + NX * z]);
      box(x0, y0 - 1, z0, x0 + w - 1, y0 + 1, z0 + d - 1, M.BRICK); y0 += 2;
      box(x0, y0, z0, x0 + w - 1, y0 + h + d, z0 + d - 1, 0);
      const x1 = x0 + w - 1, z1 = z0 + d - 1;
      for (let y = y0; y < y0 + h; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
        const ex = x === x0 || x === x1, ez = z === z0 || z === z1; if (!ex && !ez) continue;
        let m = ex && ez || y === y0 + h - 1 ? M.TIMBER : M.WALL;
        const a = ez ? x - x0 : z - z0, L = ez ? w : d, yy = (y - y0) % 7;
        if (m === M.WALL && yy >= 2 && yy <= 4 && a % 5 >= 2 && a % 5 <= 3 && a < L - 2) m = M.WIN;
        if (z === z1 && Math.abs(x - (x0 + (w >> 1))) <= 1 && y < y0 + 5) m = M.TIMBER;
        put(x, y, z, m);
      }
      const hd = Math.ceil(d / 2) + 1;
      for (let k = 0; k <= hd; k++) for (let x = x0 - 1; x <= x1 + 1; x++) for (let z = z0 - 2 + k; z <= z1 + 2 - k; z++) {
        const skin = z <= z0 - 1 + k || z >= z1 + 1 - k;
        if (skin) put(x, y0 + h + k, z, (x + k) % 7 === 0 ? M.TIMBER : roof);
        else if (x === x0 || x === x1) put(x, y0 + h + k, z, M.WALL);
      }
      box(x0 + 2, y0 + h, z0 + 2, x0 + 3, y0 + h + hd + 2, z0 + 3, M.BRICKD);
      const wy = y0 + 3, wx = x0 + 2;
      lamp(wx, wy, z1, WARM, 20); if (w > 14) lamp(x0 + w - 4, wy, z1, WARM, 18);
      claim(x0 - 3, z0 - 3, x1 + 3, z1 + 3);
    };
    const post = (x, z) => { const y = H[x + NX * z]; box(x, y + 1, z, x, y + 7, z, M.TIMBER); box(x, y + 8, z, x + 1, y + 9, z + 1, M.LAMP); put(x, y + 10, z, M.TIMBER); lamp(x, y + 8, z, WARM, 26); claim(x - 2, z - 2, x + 3, z + 3); };
    for (let z = 148; z < 246; z++) { const cx = Math.round(219 + Math.sin(z * .09) * 3); for (let x = cx - 2; x <= cx + 2; x++) { const h = H[x + NX * z]; if (h > WL) vol[idx(x, h, z)] = M.PATH; for (let y = h + 1; y < h + 3; y++) put(x, y, z, 0); busy[x + NX * z] = 1; } }
    for (let r = 0; r < 4; r++) {
      const z = 204 - r * 18; let x = 226 + Math.floor(rnd() * 3);
      while (x < 270) { const w = 12 + Math.floor(rnd() * 7), d = 10 + 2 * Math.floor(rnd() * 2); if (x + w > 278) break; house(x, z, w, d, rnd() < .4 ? 14 : 8, rnd() < .72 ? M.ROOF : M.ROOFD); x += w + 4 + Math.floor(rnd() * 5); }
      house(199 + Math.floor(rnd() * 3), z, 13, 11, rnd() < .35 ? 14 : 8, rnd() < .6 ? M.ROOF : M.ROOFD);
      post(224, z + 14);
    }
    post(214, 224); post(224, 236);
    // dock and boat
    box(214, WL + 2, 236, 222, WL + 2, 256, M.PLANK); for (const z of [240, 248, 255]) for (const x of [214, 222]) box(x, 3, z, x, WL + 4, z, M.TIMBER);
    box(222, WL + 5, 255, 223, WL + 6, 256, M.LAMP); lamp(222, WL + 5, 255, WARM, 26); claim(210, 232, 226, 258);
    for (let u = -11; u <= 11; u++) for (let v = -4; v <= 4; v++) for (let y = 0; y < 5; y++) {
      const a = Math.abs(u) / (8.5 + y * .7), b = Math.abs(v) / (2 + y * .55), e = a * a * a + b * b;
      if (e <= 1) put(258 + u, WL - 1 + y, 262 + v, y < 4 && a * a * a * 1.7 + b * b * 1.7 < 1 && y > 0 ? 0 : y === 4 ? M.ROOF : M.PLANK);
    }
    box(258, WL, 262, 258, WL + 24, 262, M.TIMBER);
    for (let k = 0; k < 18; k++) for (let u = 1; u <= Math.floor((18 - k) * .62) + 1; u++) put(258 + u, WL + 5 + k, 262 + (u > 4 ? 1 : 0), M.SAIL);
    for (let k = 0; k < 13; k++) for (let u = 1; u <= Math.floor((13 - k) * .5) + 1; u++) put(258 - u, WL + 5 + k, 262, M.WALL);

    /* ---- lighthouse and aqueduct ---- */
    const LTX = 24, LTZ = 212, LB = 23;
    for (let k = 0; k <= 60; k++) for (let z = -10; z <= 10; z++) for (let x = -10; x <= 10; x++) {
      const d = Math.hypot(x, z), y = LB + k, rr = 7.8 - k * .055; let m = -1;
      if (k <= 44) { if (d <= rr) m = d > rr - 2 ? (Math.floor(k / 9) & 1 ? M.ROOF : M.WALL) : k % 15 === 14 ? M.PLANK : 0; if (m > 0 && d > rr - 2 && k % 15 > 6 && k % 15 < 10 && Math.abs(x) < 1.5 && z > 0) m = M.WIN; }
      else if (k <= 46) { if (d <= 8.4) m = M.BRICKD; }
      else if (k <= 52) { if (d <= 4.6) m = d > 3.4 ? (Math.abs(x) === Math.abs(z) || k === 52 ? M.TIMBER : M.WIN) : M.LAMP; else if (d > 7.3 && d <= 8.4 && k < 49) m = M.TIMBER; }
      else if (d <= (60 - k) * .8 + .6) m = M.ROOFD;
      if (m >= 0) put(LTX + x, y, LTZ + z, m);
    }
    lamp(LTX, LB + 49, LTZ, [1, .75, .45], 44); lamp(LTX, LB + 9, LTZ + 7, WARM, 18); claim(8, 196, 40, 228);
    for (let x = 36; x <= 128; x++) for (let z = 206; z <= 217; z++) {
      const c = (x - 36) % 18, ox = c - 11.5, pier = c < 6, end = x > 120, edge = z === 206 || z === 217;
      for (let y = 1; y <= 53; y++) {
        let on = false;
        if (end) on = y <= 53; else if (y >= 46 && y <= 49) on = true; else if (y > 49) on = edge && y <= 51;
        else if (y >= 30) on = pier && !(edge && c === 0) || y >= 38 && ox * ox + (y - 38) * (y - 38) > 42;
        else on = pier || y >= 19 && ox * ox + (y - 19) * (y - 19) > 40 || y > 27;
        if (on && y > H[x + NX * z]) put(x, y, z, y === 29 || y === 45 || y === 30 ? M.BRICKD : (y + (x >> 2) * 3) % 5 === 0 ? M.BRICKD : M.BRICK);
      }
      if (!end && !edge && z > 207 && z < 216) put(x, 50, z, M.WATER);
      if (h2(x, z, 51) < .3) for (let y = 53; y > 48; y--) if (get(x, y, z) === M.BRICK) { put(x, y, z, M.MOSS); break; }
    }
    for (let k = 0; k < 40; k++) box(129 + k, 1, 208, 129 + k, Math.max(H[129 + k + NX * 212], 53 - k), 215, M.BRICK);
    claim(26, 194, 176, 229);

    /* ---- quarry trough ---- */
    box(157, 72, 60, 163, 72, 104, M.PLANK); box(157, 73, 60, 157, 75, 104, M.TIMBER); box(163, 73, 60, 163, 75, 104, M.TIMBER);
    for (const z of [74, 90, 103]) for (const x of [156, 164]) box(x, H[x + NX * z], z, x, 76, z, M.TIMBER);
    for (const z of [74, 90, 103]) box(156, 77, z, 164, 77, z, M.TIMBER);
    for (const [x, z] of [[128, 40], [192, 40], [128, 76], [192, 76]]) { const y = H[x + NX * z]; box(x, y + 1, z, x, y + 7, z, M.TIMBER); box(x, y + 8, z, x + 1, y + 9, z + 1, M.LAMP); lamp(x, y + 8, z, WARM, 26); }

    /* ---- boulders and trees ---- */
    for (let k = 0; k < 46; k++) {
      const x = 12 + Math.floor(rnd() * 296), z = 12 + Math.floor(rnd() * 296), c = x + NX * z, r = 2 + rnd() * 4; if (busy[c] || H[c] < 6) continue;
      for (let a = -6; a <= 6; a++) for (let b = -6; b <= 6; b++) for (let y = -4; y <= 5; y++) if (a * a + b * b + y * y * 1.7 < r * r * (.8 + h2(a + x, b * 7 + y, 61) * .4)) put(x + a, H[c] + y, z + b, y > r * .5 ? M.MOSS : M.ROCK);
      claim(x - 4, z - 4, x + 4, z + 4);
    }
    const blob = (x, y, z, r, a, b, sq) => { const R = Math.ceil(r); for (let j = -R; j <= R; j++) for (let k = -R; k <= R; k++) for (let i = -R; i <= R; i++) { const d = i * i + k * k + j * j * sq; if (d < r * r && (d < r * r * .5 || h2(x + i + j * 31, z + k, 71) < .8) && !get(x + i, y + j, z + k)) put(x + i, y + j, z + k, h2(x + i, z + k + j * 13, 72) < .3 + (j < 0 ? .3 : 0) ? b : a); } };
    let trees = 0;
    for (let gz = 6; gz < NZ - 6; gz += 7) for (let gx = 6; gx < NX - 6; gx += 7) {
      const x = gx + Math.floor(h2(gx, gz, 81) * 6), z = gz + Math.floor(h2(gx, gz, 82) * 6), c = x + NX * z, h = H[c];
      const top = vol[c + LAYER * h]; if (busy[c] || h < WL + 4 || top !== M.GRASS && top !== M.GRASS2 && top !== M.SNOW) continue;
      if (h2(gx, gz, 83) > p.forest * (.35 + 1.1 * fbm(x * .022, z * .022, 84, 2))) continue;
      trees++;
      if (h > 52 + h2(gx, gz, 85) * 16) {
        const th = 11 + Math.floor(h2(gx, gz, 86) * 9); box(x, h, z, x, h + 4, z, M.TRUNK);
        for (let y = 3; y <= th; y++) { const r = (1 - (y - 3) / (th - 2)) * 4.2 * (y % 3 === 0 ? 1 : .68) + .5, R = Math.ceil(r); for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) if (a * a + b * b <= r * r) put(x + a, h + y, z + b, h > 74 && y % 3 === 0 ? M.SNOW : h2(x + a, z + b + y, 87) < .5 ? M.CON1 : M.CON2); }
      } else {
        const th = 5 + Math.floor(h2(gx, gz, 86) * 5), t = vn(x * .05, z * .05, 88) + (h2(gx, gz, 89) - .5) * .4;
        const [a, b] = t < .34 ? [M.LEAF1, M.LEAF2] : t < .52 ? [M.LEAF2, M.LEAF1] : t < .7 ? [M.LEAF3, M.LEAF2] : [M.GRASS2, M.GRASS];
        box(x, h, z, x, h + th + 1, z, M.TRUNK); put(x + 1, h + 1, z, M.TRUNK); put(x, h + 1, z + 1, M.TRUNK);
        const r = 3 + h2(gx, gz, 90) * 1.8; blob(x, h + th + 2, z, r + .6, a, b, 1.7);
        for (let k = 0; k < 3; k++) blob(x + Math.round((h2(gx + k, gz, 91) - .5) * 7), h + th + 1 + Math.round(h2(gx, gz + k, 92) * 3), z + Math.round((h2(gx + k, gz + k, 93) - .5) * 7), r * .72, a, b, 1.6);
      }
    }
    // a small tree that took root on the last letter
    { const x = LX + 4 * 31 + 5, y = LY + LH, z = LZ + 6; box(x, y, z, x, y + 5, z, M.TRUNK); blob(x, y + 7, z, 4.4, M.LEAF1, M.LEAF2, 1.7); blob(x + 3, y + 6, z + 1, 3, M.LEAF2, M.LEAF1, 1.5); blob(x - 3, y + 6, z - 1, 3, M.LEAF1, M.LEAF2, 1.5); }

    /* ---- acceleration data ---- */
    const cnt = countBricks(vol), oct = octants(cnt), mask = masks(vol); let solid = 0;
    for (let i = 0; i < cnt.length; i++) solid += cnt[i];
    const light = new Uint8Array(GX * GY * GZ * 4); buildLamps(vol, lamps, light);
    return { vol, H, cnt, oct, mask, lamps, light, solid, trees };
  }

  function countBricks(vol) {
    const cnt = new Uint8Array(BX * BY * BZ); let i = 0;
    for (let y = 0; y < NY; y++) for (let z = 0; z < NZ; z++) { const b = BX * ((z >> 2) + BZ * (y >> 2)); for (let x = 0; x < NX; x++, i++) if (vol[i]) cnt[b + (x >> 2)]++; }
    return cnt;
  }

  // One bit per voxel, 64 to a brick, so a ray can cross a whole brick on a single texture read.
  function masks(vol) {
    const m = new Uint32Array(BX * BY * BZ * 2); let i = 0;
    for (let y = 0; y < NY; y++) for (let z = 0; z < NZ; z++) { const b = BX * ((z >> 2) + BZ * (y >> 2)), s = ((y & 1) << 4) | ((z & 3) << 2), h = (y >> 1) & 1; for (let x = 0; x < NX; x++, i++) if (vol[i]) m[(b + (x >> 2)) * 2 + h] |= 1 << (s | (x & 3)); }
    return m;
  }

  // For each brick and each of the eight ways a ray can lean: the side of the largest empty cube of bricks ahead of it.
  // Eight 4-bit numbers per brick, 0 where the brick itself holds something. octantJob does one direction per call.
  const CAP = 12;
  function octantJob(cnt, out) {
    const X = BX + 2, L = X * (BZ + 2), d = new Uint8Array(L * (BY + 2)); let o = 0;
    return () => {
      const sx = o & 1 ? 1 : -1, sy = o & 2 ? X * (BZ + 2) : -L, sz = o & 4 ? X : -X, sh = o * 4, keep = ~(15 << sh); d.fill(CAP);
      for (let j = 0; j < BY; j++) { const y = o & 2 ? BY - 1 - j : j;
        for (let k = 0; k < BZ; k++) { const z = o & 4 ? BZ - 1 - k : k; let t = BX * (z + BZ * y) + (o & 1 ? BX - 1 : 0), q = L * (y + 1) + X * (z + 1) + (o & 1 ? BX : 1);
          for (let i = 0; i < BX; i++, t -= sx, q -= sx) {
            let v = 0; if (!cnt[t]) { v = CAP - 1; let e = d[q + sx]; if (e < v) v = e; if ((e = d[q + sy]) < v) v = e; if ((e = d[q + sz]) < v) v = e; if ((e = d[q + sx + sy]) < v) v = e; if ((e = d[q + sx + sz]) < v) v = e; if ((e = d[q + sy + sz]) < v) v = e; if ((e = d[q + sx + sy + sz]) < v) v = e; v++; }
            d[q] = v; out[t] = out[t] & keep | v << sh;
          } } }
      return ++o === 8;
    };
  }
  const octants = cnt => { const out = new Uint32Array(cnt.length), run = octantJob(cnt, out); while (!run()); return out; };

  // Lamp light: a breadth-first flood through open cells. Euclidean falloff, dimmed where the path had to detour.
  let mark = null, stamp = 0, queue = null;
  // lampJob floods one lamp at a time and returns run(ms), so a live world can spread the work over frames.
  function lampJob(vol, lamps, out) {
    out.fill(0); if (!mark) { mark = new Uint16Array(GX * GY * GZ); queue = new Int32Array(1 << 17); }
    const L2 = GX * GZ;
    const full = (cx, cy, cz) => { const i = cx * 2 + NX * (cz * 2 + NZ * cy * 2); return !!vol[i] + !!vol[i + 1] + !!vol[i + NX] + !!vol[i + NX + 1] + !!vol[i + LAYER] + !!vol[i + LAYER + 1] + !!vol[i + LAYER + NX] + !!vol[i + LAYER + NX + 1] > 4; };
    const flood = l => {
      if (++stamp > 65000) { mark.fill(0); stamp = 1; }
      const sx = l.x >> 1, sy = l.y >> 1, sz = l.z >> 1, R = l.R / 2; let a = 0, b = 0;
      queue[b++] = sx + GX * (sz + GZ * sy); mark[queue[0]] = stamp; let steps = 0, end = b;
      while (a < b) {
        if (a === end) { steps++; end = b; }
        const c = queue[a++], cx = c % GX, r = (c / GX) | 0, cz = r % GZ, cy = (r / GZ) | 0;
        const dx = cx - sx, dy = cy - sy, dz = cz - sz, d2 = dx * dx + dy * dy + dz * dz; if (d2 > R * R) continue;
        const w = 1 - d2 / (R * R), detour = steps - Math.abs(dx) - Math.abs(dy) - Math.abs(dz), f = w * w / (1 + d2 * .09) * Math.exp(-detour * .22), o = c * 4;
        for (let k = 0; k < 3; k++) { const p = out[o + k] / 255; out[o + k] = Math.min(255, Math.sqrt(p * p + l.c[k] * f) * 255 + .5); }
        if (steps > 0 && full(cx, cy, cz)) continue;
        if (b > queue.length - 8) continue;
        const go = (n) => { if (mark[n] !== stamp) { mark[n] = stamp; queue[b++] = n; } };
        if (cx > 0) go(c - 1); if (cx < GX - 1) go(c + 1); if (cz > 0) go(c - GX); if (cz < GZ - 1) go(c + GX); if (cy > 0) go(c - L2); if (cy < GY - 1) go(c + L2);
      }
    };
    let at = 0; return ms => { const t = performance.now(); while (at < lamps.length) { flood(lamps[at++]); if (performance.now() - t > ms) break; } return at >= lamps.length; };
  }
  const buildLamps = (vol, lamps, out) => { lampJob(vol, lamps, out)(Infinity); };

  return { NX, NY, NZ, LAYER, WL, BX, BY, BZ, GX, GY, GZ, M, ANCHOR, idx, generate, octants, octantJob, masks, CAP, buildLamps, lampJob };
}
