/* Scree demo: everything that moves. Blasts, falling pieces, tumbling debris, and pourable materials. */
class ScreeSim {
  constructor(world, engine) {
    this.W = world; this.K = world.K; this.E = engine; const n = world.vol.length;
    this.loose = new Uint8Array(n);        // which voxels are pourable, and of what kind
    this.flag = new Uint8Array(n);         // scratch marks for flood fills and falling pieces
    this.act = []; this.idle = []; this.count = 0; this.lavaDirty = false; this.lava = new Int16Array(40 * 40 * 14);
    this.MAX = 4000; this.p = Array.from({ length: 13 }, () => new Float32Array(this.MAX)); this.n = 0;
    this.leaves = Array.from({ length: 110 }, () => ({ x: 0, y: -99, z: 0, a: Math.random() * 6, s: .4 + Math.random() * .4, m: 12 + Math.floor(Math.random() * 3), k: Math.random() * 9 }));
    this.falling = []; this.fix = null; this.removed = 0; this.tick = 0; this.shake = 0; this.skip = this.ask = null; this.askId = 0;
  }

  debris(x, y, z, vx, vy, vz, m, s = 1, life = 5) {
    const P = this.p; let i = this.n; if (i >= this.MAX) i = Math.floor(Math.random() * this.MAX); else this.n++;
    const v = [x, y, z, vx, vy, vz, s, Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 6, (Math.random() - .5) * 14, m, life]; for (let k = 0; k < 13; k++) P[k][i] = v[k];
  }

  /* Clear a rough sphere, throw some of it outward, then check what is still holding on. */
  blast(cx, cy, cz, r, force = 1) {
    const { W, K } = this, R = Math.ceil(r + 1), out = []; this.fix = null;
    for (let y = Math.max(2, Math.floor(cy - R)); y <= Math.min(K.NY - 1, cy + R); y++) for (let z = Math.max(0, Math.floor(cz - R)); z <= Math.min(K.NZ - 1, cz + R); z++) for (let x = Math.max(0, Math.floor(cx - R)); x <= Math.min(K.NX - 1, cx + R); x++) {
      const i = K.idx(x, y, z), m = W.vol[i]; if (!m || this.flag[i] === 3) continue; const d = Math.hypot(x + .5 - cx, y + .5 - cy, z + .5 - cz); if (d < r - .9 + Math.random() * 1.5) out.push(i, m);
    }
    const share = Math.min(1, 620 / (out.length / 2 || 1));
    for (let q = 0; q < out.length; q += 2) {
      const i = out[q], x = i % K.NX, rr = (i / K.NX) | 0, z = rr % K.NZ, y = (rr / K.NZ) | 0; W.setI(i, 0); this.free(i);
      if (Math.random() < share) { const dx = x + .5 - cx, dy = y + .5 - cy, dz = z + .5 - cz, l = Math.hypot(dx, dy, dz) + .4, v = (16 + Math.random() * 40) * force * (1.15 - l / (r * 1.6)); this.debris(x + .5, y + .5, z + .5, dx / l * v, dy / l * v + 12 + Math.random() * 16, dz / l * v, out[q + 1], .55 + Math.random() * .6); }
    }
    const n = out.length / 2; this.removed += n; if (cy - r < K.WL) this.E.ripple(cx, cz, .8); this.shake = Math.min(1, this.shake + r * .05 * force);
    W.touch(cx, cy, cz, r + 26); this.wakeBox(cx, cy, cz, R + 2); this.support(cx, cy, cz, R + 2); return n;
  }

  /* Flood outward from the edge of a hole. A region that never meets the ground is unsupported and becomes a falling piece. */
  support(cx, cy, cz, R) {
    const { W, K, flag } = this, L = K.LAYER, marks = [], CAP = 90000;
    for (let y = Math.max(1, Math.floor(cy - R)); y <= Math.min(K.NY - 1, cy + R); y++) for (let z = Math.max(0, Math.floor(cz - R)); z <= Math.min(K.NZ - 1, cz + R); z++) for (let x = Math.max(0, Math.floor(cx - R)); x <= Math.min(K.NX - 1, cx + R); x++) {
      const s = K.idx(x, y, z); if (!W.vol[s] || flag[s] || K.ANCHOR[W.vol[s]] || this.loose[s] & 3) continue;
      const comp = [s], stack = [s]; let held = false; flag[s] = 1; marks.push(s);
      while (stack.length && !held) {
        const i = stack.pop(), ix = i % K.NX, iz = ((i / K.NX) | 0) % K.NZ;
        for (const j of [ix > 0 ? i - 1 : -1, ix < K.NX - 1 ? i + 1 : -1, iz > 0 ? i - K.NX : -1, iz < K.NZ - 1 ? i + K.NX : -1, i - L, i + L]) {
          if (j < 0 || j >= W.vol.length) continue; const m = W.vol[j]; if (!m || this.loose[j] & 3) continue;
          if (K.ANCHOR[m] || flag[j] === 2 || j < 2 * L) { held = true; break; } if (flag[j]) continue; flag[j] = 1; marks.push(j); comp.push(j); stack.push(j);
        }
        if (comp.length > CAP) held = true;
      }
      if (held) { for (const i of comp) flag[i] = 2; continue; }
      if (comp.length < 4) { for (const i of comp) { const m = W.vol[i]; W.setI(i, 0); const r = (i / K.NX) | 0; this.debris(i % K.NX + .5, ((r / K.NZ) | 0) + .5, r % K.NZ + .5, 0, 0, 0, m, .9); } continue; }
      const vox = Int32Array.from(comp).sort(); this.falling.push({ vox, mat: Uint8Array.from(vox, i => W.vol[i]), v: 0, acc: 0, hits: 0 }); for (const i of vox) flag[i] = 3;
    }
    for (const i of marks) if (flag[i] !== 3) flag[i] = 0;
  }

  fall(dt) {
    const { W, K, flag } = this, L = K.LAYER;
    this.falling = this.falling.filter(c => {
      c.v = Math.min(c.v + 95 * dt, 110); c.acc = Math.min(c.acc + c.v * dt, 5); let done = false;
      while (c.acc >= 1 && !done) {
        c.acc--; const hit = []; for (let q = 0; q < c.vox.length; q++) { const b = c.vox[q] - L; if (b < L * 2 || W.vol[b] && flag[b] !== 3 && (this.loose[b] & 3) !== 2) hit.push(q); }
        if (hit.length) {
          c.hits++; const held = hit.length > c.vox.length * .035; // a few pebbles can't hold up a bridge
          if (c.v < 17 && held || c.vox.length < 6 || c.hits > 44) { done = true; break; }
          // crush whatever struck, lose speed, keep coming down
          const kill = new Set(hit), keep = [], km = [], fx = Math.min(1, 90 / hit.length); this.shake = Math.min(1, this.shake + .1);
          c.vox.forEach((i, q) => { if (!kill.has(q)) { keep.push(i); km.push(c.mat[q]); return; } W.setI(i, 0); flag[i] = 0; if (Math.random() < fx) { const r = (i / K.NX) | 0; this.debris(i % K.NX + .5, ((r / K.NZ) | 0) + .8, r % K.NZ + .5, (Math.random() - .5) * 34, 6 + Math.random() * 22, (Math.random() - .5) * 34, c.mat[q], .6 + Math.random() * .5); } });
          c.vox = Int32Array.from(keep); c.mat = Uint8Array.from(km); c.v *= held ? .8 : .97; if (!keep.length) return false; continue;
        }
        const i0 = c.vox[0], y0 = (i0 / L) | 0; if (y0 === K.WL) { const r = (i0 / K.NX) | 0; this.E.ripple(i0 % K.NX, r % K.NZ, .9); c.v *= .7; }
        for (let q = 0; q < c.vox.length; q++) { const i = c.vox[q]; W.setI(i, 0); flag[i] = 0; c.vox[q] = i - L; this.free(i - L); W.setI(i - L, c.mat[q]); flag[i - L] = 3; }
      }
      const m = c.vox[c.vox.length >> 1], r = (m / K.NX) | 0; this.touchFall = [m % K.NX, (r / K.NZ) | 0, r % K.NZ];
      if (done) { for (let q = 0; q < c.vox.length; q++) { const i = c.vox[q]; flag[i] = 0; if (Math.random() < .5) this.make(i, 1); } W.touch(...this.touchFall, 60); return false; }
      return true;
    });
    if (this.falling.length && this.tick % 10 === 0) W.touch(...this.touchFall, 60);
  }

  /* ---- pourable materials ----
     loose[i]: low two bits are the kind (1 sand, 2 water, 3 lava); bit 4 means the active list already holds an entry for i. */
  lavaAt(i, d) { const K = this.K, r = (i / K.NX) | 0; this.lava[(i % K.NX >> 3) + 40 * ((r % K.NZ >> 3) + 40 * ((r / K.NZ | 0) >> 3))] += d; this.lavaDirty = true; }
  make(i, kind) { const o = this.loose[i]; if ((o & 3) === kind) return; if (!(o & 3)) this.count++; this.loose[i] = kind | 4; if (!(o & 4)) { this.act.push(i); this.idle.push(0); } if (kind === 3) this.lavaAt(i, 1); }
  free(i) { const o = this.loose[i]; if (o & 3) { this.count--; if ((o & 3) === 3) this.lavaAt(i, -1); this.loose[i] = o & 4; } }
  wake(i) { const o = this.loose[i]; if ((o & 3) && !(o & 4)) { this.loose[i] = o | 4; this.act.push(i); this.idle.push(0); } }
  wakeBox(cx, cy, cz, r) { const K = this.K; for (let y = Math.max(1, Math.floor(cy - r)); y <= Math.min(K.NY - 1, cy + r); y++) for (let z = Math.max(0, Math.floor(cz - r)); z <= Math.min(K.NZ - 1, cz + r); z++) for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(K.NX - 1, cx + r); x++) this.wake(K.idx(x, y, z)); }
  pour(x, y, z, kind, n = 10, r = 2.4) {
    const { W, K } = this; if (this.count > 42000) return false; this.fix = null;
    for (let k = 0; k < n; k++) {
      const a = Math.random() * 6.283, d = Math.sqrt(Math.random()) * r, X = Math.round(x + Math.cos(a) * d), Z = Math.round(z + Math.sin(a) * d), Y = Math.round(y + (Math.random() - .5) * 3);
      if (X < 1 || Z < 1 || X > K.NX - 2 || Z > K.NZ - 2 || Y < 2 || Y > K.NY - 2) continue; const i = K.idx(X, Y, Z); if (W.vol[i]) continue; W.setI(i, [0, 31, 24, 23][kind]); this.make(i, kind);
    }
    if (this.tick % 8 === 0) W.touch(x, y - 20, z, 60); return true;
  }
  cells() {
    const { W, K, loose, act, idle } = this, L = K.LAYER, V = W.vol, X = K.NX, side = [1, X, -1, -X], near = [L, 1, -1, X, -X, L + 1, L - 1, L + X, L - X], n = act.length, back = this.tick & 1;
    const kill = i => { W.setI(i, 0); this.free(i); };
    const steam = (x, y, z, f) => { if (Math.random() < f) this.debris(x + .5, y, z + .5, (Math.random() - .5) * 6, 15 + Math.random() * 11, (Math.random() - .5) * 6, 10, .75, 1.3); };
    for (let qq = 0; qq < n; qq++) {
      const q = back ? n - 1 - qq : qq; let i = act[q], id = idle[q]; const k = loose[i] & 3;
      if (!k) { loose[i] = 0; act[q] = -1; continue; }
      const x = i % X, z = ((i / X) | 0) % K.NZ, y = (i / L) | 0, drop = () => { loose[i] &= 3; act[q] = -1; };
      if (x < 2 || z < 2 || x > X - 3 || z > K.NZ - 3 || y < 2 || y > K.NY - 3) { kill(i); loose[i] = 0; act[q] = -1; continue; }
      if (y < K.WL && k > 1) { // the sea swallows water and freezes lava
        if (Math.random() < .03) this.E.ripple(x, z, .35); if (k === 3) { this.free(i); W.setI(i, 32); steam(x, K.WL + 1, z, .3); } else kill(i); loose[i] = 0; act[q] = -1; continue;
      }
      if (k === 3) {
        let met = 0; for (const s of [-L, L, 1, -1, X, -X]) if (V[i + s] === 24) { met = i + s; break; }
        if (met) { this.free(i); W.setI(i, 32); kill(met); steam(x, y + 1.5, z, .6); loose[i] = 0; act[q] = -1; continue; }
        if (this.tick % 3) continue;
      }
      let gone = false;
      for (let st = k === 3 ? 1 : 2; st > 0; st--) {
        const b = i - L; let j = -1;
        if (!V[b]) j = b;
        else if (k === 1 && (loose[b] & 3) === 2) { // sand sinks through water
          const eb = loose[b] & 4; W.setI(b, V[i]); W.setI(i, 24); loose[b] = 1 | eb; loose[i] = 2 | 4;
          if (!eb) { loose[b] |= 4; act.push(b); idle.push(0); } idle[q] = 0; gone = true; break;
        } else {
          const r = Math.floor(Math.random() * 4); for (let t = 0; t < 4; t++) { const s = side[(r + t) & 3]; if (!V[i + s] && !V[b + s]) { j = b + s; break; } }
          if (j < 0) { if (k === 1) id += 8; else { const s = side[(Math.imul(i, 2654435761) >>> 28) + ((this.tick / 6) | 0) & 3]; if (!V[i + s]) j = i + s; id += 1; } }
        }
        if (j < 0) break; if (j < i - L / 2) id = Math.max(0, id - 25);
        const m = V[i], had = loose[j] & 4; W.setI(i, 0); W.setI(j, m); loose[i] = 0; loose[j] = k | 4; if (k === 3) { this.lavaAt(i, -1); this.lavaAt(j, 1); }
        for (const s of near) if (i + s !== j) this.wake(i + s);
        i = j; if (had) { gone = true; act[q] = -1; break; } if (i % X < 2 || i % X > X - 3) break;
      }
      if (gone) continue; act[q] = i; idle[q] = id; if (id >= 60) drop();
    }
    let w = 0; for (let q = 0; q < act.length; q++) if (act[q] >= 0) { act[w] = act[q]; idle[w++] = idle[q]; } act.length = idle.length = w;
  }

  /* Put the world back the way the generator made it, bottom row first. */
  restore(secs = 1.3) {
    const { W } = this; this.falling.forEach(c => c.vox.forEach(i => this.flag[i] = 0)); this.falling = []; this.act = []; this.idle = []; this.loose.fill(0); this.lava.fill(0); this.lavaDirty = true; this.count = 0; const list = [], K = this.K;
    W.touched.forEach((t, c) => { if (!t) return; const x0 = c % W.CX * 16, r = (c / W.CX) | 0, z0 = r % W.CZ * 16, y0 = ((r / W.CZ) | 0) * 16; for (let y = y0; y < Math.min(K.NY, y0 + 16); y++) for (let z = z0; z < Math.min(K.NZ, z0 + 16); z++) for (let x = x0; x < Math.min(K.NX, x0 + 16); x++) { const i = K.idx(x, y, z); if (W.vol[i] !== W.pristine[i]) list.push(i); } });
    list.sort((a, b) => a - b); this.fix = list.length ? { list, at: 0, rate: list.length / secs } : null; this.removed = 0; W.touched.fill(0); return list.length;
  }

  step(dt, cam, calm) {
    const { W, K } = this, P = this.p, V = W.vol; this.tick++; this.shake *= Math.exp(-dt * 5);
    if (this.fix) { const f = this.fix, to = Math.min(f.list.length, f.at + Math.max(1, Math.ceil(f.rate * dt))); for (; f.at < to; f.at++) W.setI(f.list[f.at], W.pristine[f.list[f.at]]); const i = f.list[Math.min(f.at, f.list.length - 1)], r = (i / K.NX) | 0; if (this.tick % 6 === 0 || f.at >= f.list.length) W.touch(i % K.NX, (r / K.NZ) | 0, r % K.NZ, 70); if (f.at >= f.list.length) this.fix = null; }
    if (this.falling.length) this.fall(dt);
    this.cAcc = Math.min((this.cAcc || 0) + dt, .05); while (this.cAcc > 1 / 50) { this.cAcc -= 1 / 50; if (this.act.length) this.cells(); }
    // debris: bounce off voxels, then settle back into the grid
    const at = (x, y, z) => x < 0 || y < 0 || z < 0 || x >= K.NX || y >= K.NY || z >= K.NZ ? 0 : V[(x | 0) + K.NX * ((z | 0) + K.NZ * (y | 0))];
    for (let i = this.n - 1; i >= 0; i--) {
      let [x, y, z, vx, vy, vz] = [P[0][i], P[1][i], P[2][i], P[3][i], P[4][i], P[5][i]]; const wet = y < K.WL; vy -= (wet ? 14 : 62) * dt; if (wet) { const d = Math.exp(-dt * 3.4); vx *= d; vy *= d; vz *= d; }
      const ny = y + vy * dt; if (y >= K.WL && ny < K.WL && Math.random() < .12) this.E.ripple(x, z, .3); let hit = false;
      if (at(x + vx * dt, y, z)) { vx *= -.35; hit = true; } if (at(x, y, z + vz * dt)) { vz *= -.35; hit = true; } if (at(x, ny, z)) { vy = Math.abs(vy) < 7 ? 0 : -vy * .3; vx *= .72; vz *= .72; hit = true; }
      x += vx * dt; y += vy * dt; z += vz * dt; P[12][i] -= dt; if (hit) P[10][i] *= .8; P[9][i] += P[10][i] * dt;
      const still = hit && Math.abs(vx) + Math.abs(vy) + Math.abs(vz) < 5; let dead = P[12][i] <= 0 || y < -4;
      if (still && P[11][i] !== 10) { const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z); if (Y > 1 && !at(X, Y, Z) && at(X, Y - 1, Z) && P[6][i] > .7 && !this.fix) { W.set(X, Y, Z, P[11][i]); } dead = true; }
      if (dead) { const l = --this.n; for (let k = 0; k < 13; k++) P[k][i] = P[k][l]; continue; }
      P[0][i] = x; P[1][i] = y; P[2][i] = z; P[3][i] = vx; P[4][i] = vy; P[5][i] = vz;
    }
    const I = this.E.inst; let o = 0; for (let i = 0; i < this.n; i++) { I[o++] = P[0][i]; I[o++] = P[1][i]; I[o++] = P[2][i]; I[o++] = P[6][i] * Math.min(1, P[12][i] * 2); I[o++] = P[7][i]; I[o++] = P[8][i]; I[o++] = P[9][i]; I[o++] = P[11][i]; }
    if (!calm) for (const l of this.leaves) { // leaves on the wind, recycled around the camera
      const t = this.E.time + l.k * 40; l.x += (5 + Math.sin(t * .7) * 3) * dt; l.z += Math.cos(t * .5 + l.k) * 3 * dt; l.y -= (2.2 + Math.sin(t * 1.7) * 1.8) * dt; l.a += dt * (1.5 + l.s);
      const dx = l.x - cam.pos[0], dy = l.y - cam.pos[1], dz = l.z - cam.pos[2]; if (l.y < K.WL || dx * dx + dy * dy + dz * dz < 900 || dx * dx + dy * dy + dz * dz > 190 * 190 || at(l.x, l.y, l.z)) { const f = 60 + Math.random() * 115, s = (Math.random() - .5) * f * 1.7; for (let k = 0; k < 3; k++) l['xyz'[k]] = cam.pos[k] + cam.f[k] * f + cam.r[k] * s + cam.u[k] * (Math.random() - .3) * f * .9; if (l.y < K.WL + 4) l.y = K.WL + 4 + Math.random() * 40; if (l.x < 0 || l.z < 0 || l.x > K.NX || l.z > K.NZ) l.y = -99; }
      if (l.y > 0) { I[o++] = l.x; I[o++] = l.y; I[o++] = l.z; I[o++] = l.s; I[o++] = Math.sin(l.k); I[o++] = Math.cos(l.k); I[o++] = l.a; I[o++] = l.m; }
    }
    this.E.instN = o / 8;
    this.lamps(); this.jumps();
  }

  /* Bricks were emptied: work out the longer jumps in the background. With a worker (ask) the page does nothing but swap the answer in;
     without one it does one ray direction per frame. Bricks that fill meanwhile are patched into the result, so a jump is never too long. */
  jumps() {
    const W = this.W;
    if (this.skip) { if (this.skip()) { W.octS.set(W.pend); W.allBricks(); this.skip = W.pend = null; } return; }
    if (!W.stale || W.log || this.falling.length || this.fix || this.tick - (this.skipAt || -99) < (this.act.length ? 48 : 12)) return; this.skipAt = this.tick; W.stale = false;
    if (this.ask) { W.log = []; this.ask(W.cnt.slice(), ++this.askId); } else { W.pend = this.skipBuf ||= new Int32Array(W.oct.length); this.skip = this.K.octantJob(W.cnt, W.pend); }
  }
  jumped(oct, id) {
    const W = this.W, log = W.log, K = this.K; if (id !== this.askId || !log) return; W.log = null; W.oct.set(oct); W.allBricks();
    for (const b of log) if (W.cnt[b]) { const r = (b / K.BX) | 0; W.occupy(b % K.BX, (r / K.BZ) | 0, r % K.BZ); }
  }
  dropJumps() { this.skip = this.W.pend = this.W.log = null; this.askId++; }

  /* Lamps and lava feed the flood-filled light volume. Rebuilt a few times a second at most, only when something changed, and 2 ms per frame. */
  lamps() {
    const W = this.W, K = this.K, now = performance.now();
    if (this.job) { if (this.job(2)) { this.job = null; W.light.set(this.lampBuf); this.E.lampDirty = true; } return; }
    if (!(W.lampStale || this.lavaDirty) || now - (this.lampAt || 0) < 260) return; this.lampAt = now; W.lampStale = this.lavaDirty = false;
    const list = W.lamps.filter(l => W.vol[l.i] === K.M.LAMP || W.vol[l.i] === K.M.WIN || W.vol[l.i] === K.M.WALL || W.vol[l.i] === K.M.TIMBER), cl = new Map();
    this.lava.forEach((n, i) => { if (n > 0) cl.set(i, n); });
    [...cl].sort((a, b) => b[1] - a[1]).slice(0, 36).forEach(([i, n]) => { const b = Math.min(1, .15 + n / 60), r = (i / 40) | 0; list.push({ x: i % 40 * 8 + 4, y: Math.min(K.NY - 2, ((r / 40) | 0) * 8 + 6), z: r % 40 * 8 + 4, c: [b, b * .3, b * .05], R: 26 }); });
    const key = list.map(l => l.x + l.y * 400 + l.z * 5e4 + (l.c[0] * 9 | 0)).join(); if (key !== this.lampKey) { this.lampKey = key; this.job = K.lampJob(W.vol, list, this.lampBuf ||= new Uint8Array(W.light.length)); }
  }
}
