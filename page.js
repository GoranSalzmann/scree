/* Scree demo: the page. Camera rail, chapters, controls, flying, and the illustrations further down. */
{
  const $ = id => document.getElementById(id), root = document.documentElement, clamp = (v, a, b) => Math.min(b, Math.max(a, v)), lerp = (a, b, t) => a + (b - a) * t;
  const ease = t => t * t * t * (t * (t * 6 - 15) + 10), calmQ = matchMedia('(prefers-reduced-motion: reduce)'), narrow = () => innerWidth <= 820;
  let calm = calmQ.matches; calmQ.addEventListener('change', e => calm = e.matches);
  const say = t => { $('h-say').textContent = t; };

  /* ---------- static parts of the page: these must appear even if the engine cannot start ---------- */
  const PASSES = [['Bounce light', 4, 'Light that arrived after hitting something else first. Red roofs tint the walls beside them.'], ['Normals', 2, 'Which way each face points. A voxel face can only point in six directions.'], ['Occlusion', 3, 'How boxed-in each corner is, read from the eight voxels around it.'], ['Material', 1, 'Colour straight from the palette, before any light touches it.'], ['Ray steps', 5, 'How many hops each ray took. Dark is cheap. Red had to squeeze past an edge.']];
  $('passes').insertAdjacentHTML('beforeend', PASSES.map(([n, v], i) => `<label><input type="radio" name="pass" id="pass-${v}" value="${v}" ${i ? '' : 'checked'}>${n}</label>`).join(''));
  $('biomes').insertAdjacentHTML('beforeend', [['Maple', '#e0432f'], ['Salt', '#e9bfb2'], ['Ash', '#4a3f43'], ['Thaw', '#cfe3ea']].map(([n, c], i) => `<label><input type="radio" name="biome" id="biome-${n.toLowerCase()}" value="${n.toLowerCase()}" ${i ? '' : 'checked'}><i style="background:${c}"></i>${n}</label>`).join(''));
  $('kinds').insertAdjacentHTML('beforeend', [['Sand', 1, '#f3c153'], ['Water', 2, '#45c2bb'], ['Lava', 3, '#ff5a1a']].map(([n, v, c]) => `<label><input type="radio" name="kind" id="kind-${v}" value="${v}" ${v === 3 ? 'checked' : ''}><i style="background:${c}"></i>${n}</label>`).join(''));
  $('lights').insertAdjacentHTML('beforeend', [['Sun', 'sun'], ['Bounce', 'bounce'], ['Lamps', 'lamps'], ['Haze', 'fog']].map(([n, v]) => `<label><input type="checkbox" id="light-${v}" value="${v}" checked>${n}</label>`).join(''));
  const TOOLS = [['Blast', '#d0371f'], ['Stone', '#cdc0aa'], ['Sand', '#f3c153'], ['Water', '#45c2bb'], ['Lava', '#ff5a1a'], ['Lantern', '#ffc877']];
  $('belt').insertAdjacentHTML('beforeend', TOOLS.map(([n, c], i) => `<label title="Key ${i + 1}"><input type="radio" name="tool" id="tool-${i}" value="${i}" ${i ? '' : 'checked'}><i style="background:${c}"></i>${n}</label>`).join(''));

  /* Isometric voxel drawings for the toolkit, built from tiny models. */
  const iso = (n, f) => {
    const S = 12, vox = new Map(), key = (x, y, z) => x + ',' + y + ',' + z; for (let y = 0; y < n[1]; y++) for (let z = 0; z < n[2]; z++) for (let x = 0; x < n[0]; x++) { const c = f(x, y, z); if (c) vox.set(key(x, y, z), [x, y, z, c]); }
    const P = (x, y, z) => [(x - z) * S * .866, (x + z) * S * .5 - y * S], sh = (h, k) => { const c = parseInt(h, 16); return 'rgb(' + [c >> 16, c >> 8 & 255, c & 255].map(v => Math.round(clamp(v * k, 0, 255))).join() + ')'; };
    let out = '', x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    [...vox.values()].sort((a, b) => a[0] + a[1] + a[2] - b[0] - b[1] - b[2]).forEach(([x, y, z, c]) => {
      const j = 1 + (((x * 73 ^ y * 37 ^ z * 151) & 7) - 3.5) * .014, face = (pts, k) => { const q = pts.map(p => P(...p)); q.forEach(([a, b]) => { x0 = Math.min(x0, a); x1 = Math.max(x1, a); y0 = Math.min(y0, b); y1 = Math.max(y1, b); }); const col = sh(c, k * j); out += `<path d="M${q.map(p => p.map(v => v.toFixed(1)).join(' ')).join('L')}Z" fill="${col}" stroke="${col}" stroke-width=".6"/>`; };
      if (!vox.has(key(x, y + 1, z))) face([[x, y + 1, z], [x + 1, y + 1, z], [x + 1, y + 1, z + 1], [x, y + 1, z + 1]], 1.05);
      if (!vox.has(key(x, y, z + 1))) face([[x, y, z + 1], [x + 1, y, z + 1], [x + 1, y + 1, z + 1], [x, y + 1, z + 1]], .8);
      if (!vox.has(key(x + 1, y, z))) face([[x + 1, y, z], [x + 1, y, z + 1], [x + 1, y + 1, z + 1], [x + 1, y + 1, z]], .58);
    });
    return `<svg viewBox="${x0 - 2} ${y0 - 2} ${x1 - x0 + 4} ${y1 - y0 + 4}" preserveAspectRatio="xMinYMax meet" aria-hidden="true">${out}</svg>`;
  };
  const wob = (x, z) => Math.sin(x * .7) * 1.2 + Math.cos(z * .6 + x * .3) * 1.3;
  const models = {
    Runtime: iso([22, 18, 14], (x, y, z) => { const h = 5 + Math.round(wob(x, z) + (x > 13 ? (x - 13) * .55 : 0)); const cx = x - 6, cz = z - 7; if (x > 3 && x < 10 && z > 4 && z < 11 && y > 4) { if (y < 9) return (y === 6 || y === 7) && (x === 9 && (z === 6 || z === 9) || z === 10 && (x === 5 || x === 8)) ? 'ffd6a0' : 'f3ece0'; return Math.abs(cz) <= 12 - y && x > 2 ? 'c63f2d' : 0; } if (cx * cx + cz * cz < 26 && y > 4) return 0; if (y < Math.min(h, 11)) return y === Math.min(h, 11) - 1 ? 'a9ac4e' : ['b1543a', 'dc9365', 'f0d6b2', '87392f'][(y >> 1) % 4]; const tx = x - 17, ty = y - 14, tz = z - 4; if (tx * tx + ty * ty * 1.5 + tz * tz < 10) return (x + y * 3 + z) % 3 ? 'c4402f' : 'de7f36'; if (!tx && !tz && y < 14) return '58392b'; return 0; }),
    Chisel: iso([22, 15, 14], (x, y, z) => { if (y < 2) return 'cdc0aa'; const e = (x > 2 && x < 13 && z > 2 && z < 12 && y < 11) && !(x > 8 && z > 7 && y > 5) && !(x > 10 && z > 5 && y > 8); if (e) return (y % 4 === 1) ? 'e3d5bf' : 'f4f0e6'; const t = x - 12, on = y - 4 - Math.floor(t * .8); if (t >= 0 && z > 7 && z < 11 && on >= 0 && on < (t < 4 ? 2 : 3)) return t < 4 ? 'aebbbf' : t < 5 ? 'f4b63f' : 'd0371f'; if ((x * 7 + z * 5) % 11 === 0 && y === 2 && z > 11) return 'f4f0e6'; return 0; }),
    Strata: iso([14, 13, 14], (x, y, z) => { const h = Math.round(6 + wob(x + 3, z) * 1.5 + (13 - x) * .25); return y <= h ? (y === h ? '8a9a42' : ['6b4837', 'b1543a', 'f0d6b2', 'dc9365', '87392f', 'dc9365'][y % 6]) : 0; }),
    Grain: iso([14, 13, 14], (x, y, z) => { const d = Math.hypot(x - 6.5, z - 6.5); if (y < 2) return 'a5967f'; if ((x === 0 || z === 0 || x === 13 || z === 13) && y < 4) return 'cdc0aa'; if (d < 10 - y * 1.25 && x > 0 && z > 0 && x < 13 && z < 13) return 'f3c153'; if (x > 5 && x < 8 && z > 5 && z < 8 && y > 8) return 'f3c153'; return y === 2 && x > 0 && z > 0 && x < 13 && z < 13 ? '45c2bb' : 0; }),
    Kiln: iso([14, 14, 14], (x, y, z) => { const d = Math.hypot(x - 6.5, z - 6.5), r = y < 7 ? 6.4 : 6.4 - (y - 7) * .95; if (y > 11) return d < 1.8 ? '87392f' : 0; if (z > 9 && Math.abs(x - 6.5) < 2 && y > 0 && y < 5 && d < r) return z > 11 ? 0 : 'ff5a1a'; return d < r ? (y + (x >> 1)) % 4 ? 'b1543a' : '87392f' : 0; }),
  };
  $('tools').innerHTML = [['Runtime', 'The renderer and the editable world behind this page, as a library you link into your own game.'], ['Chisel', 'A voxel editor. Sculpt, paint and stamp structures, then drop them into a running world without a reload.'], ['Strata', 'Terrain graphs. Stack noise, masks and erosion, and judge every change at full size.'], ['Grain', 'The simulation behind the sand, water and lava. Write the rule for one voxel and it runs for all of them.'], ['Kiln', 'Packs a world for shipping: palettes, streamed chunks, and baked light for slower machines.']].map(([n, t]) => `<article>${models[n]}<h3>${n}</h3><p>${t}</p></article>`).join('');
  const BARS = [['light', 'Light grid'], ['air', 'Haze'], ['trace', 'Ray march'], ['cubes', 'Debris and leaves'], ['resolve', 'Temporal resolve'], ['lens', 'Bloom and lens']];
  $('bars').innerHTML = BARS.map(([k, n]) => `<div class="bar"><span>${n}</span><i id="bar-${k}" style="width:0"></i><b id="ms-${k}">–</b></div>`).join('') + '<p class="hint" id="bar-note" style="color:#a9c4bd">Waiting for the first measurements.</p>';
  $('copy').onclick = async () => { try { await navigator.clipboard.writeText($('start-code').textContent); $('copy').textContent = 'Copied'; } catch { getSelection().selectAllChildren($('start-code')); $('copy').textContent = 'Selected, press Ctrl+C'; } setTimeout(() => $('copy').textContent = 'Copy the code', 2200); };
  const fill = el => el.style.setProperty('--v', (el.value - el.min) / (el.max - el.min) * 100 + '%'); document.querySelectorAll('input[type=range]').forEach(el => { fill(el); el.addEventListener('input', () => fill(el)); });

  /* ---------- engine ---------- */
  const K = ScreeKit(), W = new ScreeWorld(K); let E = null, sim = null, dead = '';
  try { E = new ScreeEngine($('view'), W); sim = new ScreeSim(W, E); } catch (e) { dead = e.message; }
  const gen = { seed: 1881, relief: 1, terraces: .6, forest: .7, biome: 'maple' }; let job = null, pending = null, stream = null, busy = false, born = false, t0 = 0;
  const makeWorker = () => { try { return new Worker(URL.createObjectURL(new Blob([`const K=(${ScreeKit.toString()})();onmessage=e=>{const d=e.data;if(d.cnt){const o=K.octants(d.cnt);return postMessage({jumps:o,id:d.id},[o.buffer])}const r=K.generate(d);postMessage(r,[r.vol.buffer,r.H.buffer,r.cnt.buffer,r.oct.buffer,r.mask.buffer,r.light.buffer])}`], { type: 'text/javascript' }))); } catch { return null; } };
  const worker = dead ? null : makeWorker(); let useWorker = !!worker;
  const arrive = r => { busy = false; job = r; job.ms = performance.now() - t0; };
  const here = p => setTimeout(() => arrive(K.generate(p)), 30);
  if (worker) { sim.ask = (cnt, id) => worker.postMessage({ cnt, id }, [cnt.buffer]); worker.onmessage = e => e.data.jumps ? sim.jumped(e.data.jumps, e.data.id) : arrive(e.data); worker.onerror = e => { e.preventDefault?.(); useWorker = false; sim.ask = null; sim.dropJumps(); W.stale = true; if (busy) here({ ...gen }); }; }
  const grow = () => { if (busy || stream || job) { pending = { ...gen }; return; } pending = null; busy = true; t0 = performance.now(); say('Growing terrain'); useWorker ? worker.postMessage({ ...gen }) : here({ ...gen }); };
  // Print the new world over the old one, one horizontal layer at a time.
  const begin = r => { sim.falling = []; sim.act = []; sim.idle = []; sim.loose.fill(0); sim.flag.fill(0); sim.lava.fill(0); sim.count = 0; sim.fix = null; sim.removed = 0; sim.dropJumps(); W.top = K.NY; for (let i = 0; i < W.oct.length; i++) { let v = 0; for (let s = 0, a = W.oct[i], b = r.oct[i]; s < 32; s += 4) v |= Math.min(a >>> s & 15, b >>> s & 15) << s; W.oct[i] = v; } W.allBricks(); W.pristine.set(r.vol); W.H.set(r.H); stream = { r, y: 0, at: 0, secs: calm ? .01 : born ? .75 : 2.3 }; E.giN = born ? 6 : 0; if (!born) { W.light.set(r.light); E.lampDirty = true; } $('gen-time').textContent = `Generated in ${Math.round(r.ms)} ms, ${r.trees} trees`; };
  const advance = dt => {
    const s = stream; s.at += dt / s.secs; const e = clamp(s.at, 0, 1), to = Math.min(K.NY, Math.ceil(K.NY * (e < 1 ? e * (1.6 - .6 * e) : 1))); if (to > s.y) { let d = 0; const a = s.y * K.LAYER, b = to * K.LAYER; for (let i = a; i < b; i++) d += (s.r.vol[i] ? 1 : 0) - (W.vol[i] ? 1 : 0); W.solid += d; W.vol.set(s.r.vol.subarray(a, b), a); const L = K.BX * K.BZ * 2; for (let y = s.y; y < to; y++) { const h = y >> 1 & 1, m = 65535 << ((y & 1) << 4); for (let i = L * (y >> 2) + h, n = i + L; i < n; i += 2) W.mask[i] = W.mask[i] & ~m | s.r.mask[i] & m; } E.layers(s.y, to); s.y = to; }
    E.sweepY = s.y; say(`Printing layer ${s.y} of ${K.NY}`);
    if (s.y >= K.NY) { W.cnt.set(s.r.cnt); W.crown(); W.oct.set(s.r.oct); W.allBricks(); W.stale = false; sim.dropJumps(); W.lamps = s.r.lamps; W.light.set(s.r.light); E.lampDirty = true; sim.lampKey = ''; sim.job = null; W.touched.fill(0); W.solid = s.r.solid; E.sweepY = 1e4; E.giN = Math.min(E.giN, 10); born = true; stream = null; say(''); if (pending) grow(); }
  };

  /* ---------- camera rail: one key per chapter; hours run on past midnight so scrolling is one day ---------- */
  const KEYS = [
    { t: [160, 36, 262], az: -.24, el: .085, d: 185, W: 97, fov: 36, hour: 7.75, dof: .5, mist: .0008 },
    { t: [66, 34, 212], az: -.36, el: .19, d: 126, W: 62, fov: 40, hour: 9.6, dof: .6, mist: .0007 },
    { t: [226, 32, 192], az: .5, el: .34, d: 120, W: 54, fov: 40, hour: 11.4, dof: 0, mist: .0006 },
    { t: [158, 22, 164], az: .82, el: .66, d: 330, W: 168, fov: 34, hour: 13.6, dof: .5, mist: .0003 },
    { t: [160, 38, 56], az: Math.PI - .42, el: .5, d: 100, W: 46, fov: 42, hour: 16.35, dof: .5, mist: .0011 },
    { t: [238, 32, 194], az: Math.PI * 2 + .6, el: .2, d: 104, W: 50, fov: 40, hour: 19.1, dof: .55, mist: .0024 },
    { t: [158, 44, 160], az: Math.PI * 2 + 1.05, el: .17, d: 270, W: 138, fov: 40, hour: 30.35, dof: .3, mist: .0022 }];
  const secs = [...document.querySelectorAll('.ch')];
  let s = 0, hour = KEYS[0].hour, chapter = -1, mouse = [0, 0], par = [0, 0], fly = null, clock = 0;
  const railAt = () => { // hold while a panel is parked, travel during the screen of scroll between sections
    const y = scrollY, vh = innerHeight; let out = 0; secs.forEach((el, i) => { const a = el.offsetTop, b = a + el.offsetHeight - vh; if (y >= a) out = i; if (y > b && i < secs.length - 1) out = i + clamp((y - b) / vh, 0, 1); }); return out;
  };
  const basis = (c, f) => { const l = Math.hypot(f[0], f[2]) || 1e-6; c.f = f; c.r = [-f[2] / l, 0, f[0] / l]; const r = c.r; c.u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]]; };
  const ground = (x, z) => { let h = K.WL; for (let a = -4; a <= 4; a += 4) for (let b = -4; b <= 4; b += 4) { const X = Math.round(x + a), Z = Math.round(z + b); if (X >= 0 && Z >= 0 && X < K.NX && Z < K.NZ) h = Math.max(h, W.H[X + K.NX * Z]); } return h; };
  const railCam = dt => {
    const c = E.cam, i = Math.min(KEYS.length - 2, Math.floor(s)), a = KEYS[i], b = KEYS[i + 1], k = ease(clamp(s - i, 0, 1)), m = (p) => lerp(a[p], b[p], k), asp = innerWidth / innerHeight, nar = narrow();
    const side = n => nar ? [0, secs[n].dataset.side === 'base' ? .3 : .36] : { left: [.3, .02], right: [-.3, .02], base: [0, n ? .2 : .4] }[secs[n].dataset.side], sa = side(i), sb = side(i + 1), arc = Math.sin(Math.PI * k);
    const fov = m('fov') * (asp < .8 ? 1.3 : 1) * Math.PI / 180, ty = Math.tan(fov / 2), free = nar ? .98 : lerp(secs[i].dataset.side === 'base' ? .94 : .68, secs[i + 1].dataset.side === 'base' ? .94 : .68, k);
    const drift = calm ? 0 : 1; par = par.map((v, q) => v + (mouse[q] * drift - v) * (1 - Math.exp(-dt * 3)));
    const d = Math.max(m('d'), m('W') / (ty * asp * free)) * (1 + arc * .35), az = m('az') + par[0] * .06 + Math.sin(clock * .13) * .022 * drift, el = clamp(m('el') + arc * .22 + par[1] * .03 + Math.sin(clock * .17) * .008 * drift, .03, 1.4), t = [0, 1, 2].map(q => lerp(a.t[q], b.t[q], k));
    const p = [t[0] + d * Math.sin(az) * Math.cos(el), t[1] + d * Math.sin(el), t[2] + d * Math.cos(az) * Math.cos(el)], low = ground(p[0], p[2]) + 7; if (p[1] < low) p[1] = low;
    const jolt = calm ? 0 : sim.shake * 1.1; for (let q = 0; q < 3; q++) p[q] += (Math.random() - .5) * jolt; const f = t.map((v, q) => v - p[q]), l = Math.hypot(...f);
    c.pos = p; basis(c, f.map(v => v / l)); c.tan = [ty * asp, ty]; c.shift = [lerp(sa[0], sb[0], k), lerp(sa[1], sb[1], k)]; c.focus = d; c.dof = m('dof') * (1 - arc); E.env.mist = m('mist');
  };

  /* ---------- pointer: aim, blast, pour ---------- */
  const aim = (x, y) => { const c = E.cam, n = [x / innerWidth * 2 - 1 - c.shift[0], 1 - y / innerHeight * 2 - c.shift[1]], v = [0, 1, 2].map(q => c.r[q] * n[0] * c.tan[0] + c.u[q] * n[1] * c.tan[1] + c.f[q]), l = Math.hypot(...v), d = v.map(q => q / l), h = W.ray(c.pos, d); if (!h) return null; if (d[1] < 0) { const w = (K.WL - c.pos[1]) / d[1]; h.under = w < h.t; } return h; };
  const live = () => born && !stream, tool = () => +document.querySelector('[name=tool]:checked').value, kind = () => +document.querySelector('[name=kind]:checked').value;
  const what = () => fly ? ['blast', 'stone', 'pour1', 'pour2', 'pour3', 'lantern'][tool()] : [0, 1].includes(chapter) ? 'blast' : chapter === 4 ? 'pour' + kind() : '';
  const size = () => chapter === 1 && !fly ? +$('radius').value : fly ? 8 : 6.5; let held = null, at = null, down = null;
  const act = (h, w) => {
    if (!h || !live()) return; const [x, y, z] = h.v, n = h.n; lastEdit = clock;
    if (w === 'blast') { const r = size(); sim.blast(x + .5 - n[0] * r * .25, y + .5 - n[1] * r * .25, z + .5 - n[2] * r * .25, r); }
    else if (w === 'stone') { const c = h.v.map((q, i) => q + n[i] * 3); for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) for (let d = -3; d <= 3; d++) if (!W.get(c[0] + a, c[1] + b, c[2] + d)) W.set(c[0] + a, c[1] + b, c[2] + d, Math.max(Math.abs(a), Math.abs(b), Math.abs(d)) === 3 && (a + b + d) % 3 === 0 ? 28 : 27); W.touch(...c, 30); }
    else if (w === 'lantern') { const c = h.v.map((q, i) => q + n[i] * 2); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let d = -1; d <= 1; d++) W.set(c[0] + a, c[1] + b, c[2] + d, 22); W.lamps.push({ x: c[0], y: c[1], z: c[2], c: [1, .62, .3], R: 32, i: K.idx(...c) }); W.touch(...c, 30); }
    else if (w.startsWith('pour')) sim.pour(x + n[0] * 3, Math.min(K.NY - 4, y + n[1] * 3 + (fly ? 6 : 12)), z + n[2] * 3, +w[4], 12, 2.6);
  };
  let lastEdit = 0; const field = e => !e.target.closest?.('.panel,header,#deck,#pad,#hud,#wipe,#solid,button,input,label');
  addEventListener('pointermove', e => { mouse = [e.clientX / innerWidth * 2 - 1, e.clientY / innerHeight * 2 - 1]; at = e.pointerType === 'mouse' && field(e) ? [e.clientX, e.clientY] : null; if (held) held = [e.clientX, e.clientY]; if (fly && down) { const dx = e.clientX - down.x, dy = e.clientY - down.y; down.far += Math.abs(dx) + Math.abs(dy); down.x = e.clientX; down.y = e.clientY; if (down.far > 6) held = null; fly.yaw += dx * .0042; fly.pitch = clamp(fly.pitch - dy * .0042, -1.45, 1.45); } });
  addEventListener('pointerdown', e => { if (dead || !field(e) || e.button) return; down = { x: e.clientX, y: e.clientY, far: 0 }; if (what().startsWith('pour') && (e.pointerType === 'mouse' || fly)) held = [e.clientX, e.clientY]; });
  addEventListener('pointerup', e => { const tap = down && down.far <= 6; held = null; if (fly && tap && !what().startsWith('pour')) act(aim(e.clientX, e.clientY), what()); down = null; }); addEventListener('pointercancel', () => { held = down = null; });
  addEventListener('click', e => { if (dead || fly || !field(e) || !what()) return; const w = what(), h = aim(e.clientX, e.clientY); if (w.startsWith('pour')) { if (e.pointerType !== 'mouse') for (let i = 0; i < 12; i++) act(h, w); } else act(h, w); });

  /* ---------- controls ---------- */
  const go = id => document.getElementById(id).scrollIntoView({ behavior: calm ? 'auto' : 'smooth' });
  $('hit-sign').onclick = () => { if (!live()) return; const x = 98 + 31 * Math.floor(Math.random() * 5); sim.blast(x + (Math.random() - .5) * 12, 24 + Math.random() * 20, 271, 7.5); lastEdit = clock; };
  $('radius').oninput = () => $('radius-out').textContent = $('radius').value + ' voxels';
  let queue = []; const later = (t, f) => queue.push([clock + t, f]);
  $('drop-tower').onclick = () => { if (live()) { sim.blast(24, 30, 219, 9); later(.12, () => sim.blast(24, 29, 212, 10)); later(.24, () => sim.blast(24, 28, 205, 9)); lastEdit = clock; } };
  $('drop-aqueduct').onclick = () => { if (!live()) return; for (let i = 0; i < 5; i++) later(i * .16, () => { sim.blast(39 + i * 18, 20, 209, 7.5); sim.blast(39 + i * 18, 20, 215, 7.5); }); [50, 41, 32, 24].forEach((y, i) => later(.86 + i * .07, () => { sim.blast(118, y, 208, 7.5, .7); sim.blast(118, y, 215, 7.5, .7); })); lastEdit = clock; };
  $('mend').onclick = () => { if (live()) sim.restore(1.4); };
  const pass = () => { const v = +document.querySelector('[name=pass]:checked').value; $('pass-note').textContent = PASSES.find(p => p[1] === v)[2]; return v; }; $('passes').onchange = pass; pass();
  let split = .62; const wipe = $('wipe'), place = v => { split = clamp(v, .02, .98); wipe.style.left = split * 100 + '%'; wipe.setAttribute('aria-valuenow', Math.round(split * 100)); }; place(innerWidth <= 820 ? .5 : .68);
  wipe.addEventListener('pointerdown', e => { wipe.setPointerCapture(e.pointerId); wipe.onpointermove = m => place(m.clientX / innerWidth); }); wipe.addEventListener('pointerup', () => wipe.onpointermove = null); wipe.addEventListener('pointercancel', () => wipe.onpointermove = null);
  wipe.addEventListener('keydown', e => { const d = { ArrowLeft: -.03, ArrowRight: .03 }[e.key]; if (d) { e.preventDefault(); place(split + d); } });
  const code = () => { $('gen-code').textContent = `World.generate({\n  seed: ${gen.seed}, biome: "${gen.biome}",\n  relief: ${gen.relief.toFixed(2)}, terraces: ${gen.terraces.toFixed(2)}, forest: ${gen.forest.toFixed(2)}\n})`; for (const k of ['relief', 'terraces', 'forest']) $(k + '-out').textContent = Math.round(gen[k] * 100) + '%'; }; code();
  for (const k of ['relief', 'terraces', 'forest']) $(k).addEventListener('input', () => { gen[k] = +$(k).value; code(); if (E) grow(); });
  $('seed').onchange = () => { gen.seed = clamp(parseInt($('seed').value) || 0, 0, 99999); $('seed').value = gen.seed; code(); if (E) grow(); };
  $('reseed').onclick = () => { $('seed').value = Math.floor(Math.random() * 99999); $('seed').onchange(); };
  $('biomes').onchange = e => { gen.biome = e.target.value; code(); if (E) E.biome(gen.biome); };
  let open = true; $('spout').onclick = () => { open = !open; $('spout').textContent = open ? 'Close the spout' : 'Open the spout'; }; $('empty').onclick = () => { if (live()) sim.restore(.8); };
  const hourText = h => { const m = Math.round(((h % 24) + 24) % 24 * 60) % 1440; return String(m / 60 | 0).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
  const setHour = () => { const v = +$('hour').value; KEYS[5].hour = v < 6.5 ? v + 24 : v; $('hour-out').textContent = hourText(v); }; $('hour').addEventListener('input', setHour); setHour();
  $('lights').onchange = e => { if (E) { E.env[e.target.value] = e.target.checked; E.moveT = E.time; } };

  /* ---------- flying ---------- */
  const keys = new Set(); let push = 0, was = null;
  const takeoff = e => {
    if (!live()) return; was = e?.currentTarget; const c = E.cam; fly = { pos: [...c.pos], vel: [0, 0, 0], yaw: Math.atan2(c.f[0], -c.f[2]), pitch: Math.asin(c.f[1]), shift: [...c.shift] };
    root.classList.add('flying'); $('deck').hidden = false; $('pad').hidden = !matchMedia('(pointer:coarse)').matches; $('tool-0').focus({ preventScroll: true }); wipe.hidden = true; E.mode = 0;
  };
  const land = () => { fly = null; keys.clear(); push = 0; root.classList.remove('flying'); $('deck').hidden = $('pad').hidden = true; was?.focus?.({ preventScroll: true }); };
  for (const id of ['fly-top', 'fly-hero', 'fly-end']) $(id).onclick = takeoff; $('land').onclick = land;
  addEventListener('keydown', e => { if (!fly) return; if (e.key === 'Escape') return land(); const n = +e.key; if (n >= 1 && n <= 6) { $('tool-' + (n - 1)).checked = true; return; } if (/^(Key[WASDQE]|Arrow|Shift)/.test(e.code) && !e.metaKey && !e.ctrlKey) { if (e.code.startsWith('Arrow')) e.preventDefault(); keys.add(e.code); } }); addEventListener('keyup', e => keys.delete(e.code)); addEventListener('blur', () => keys.clear());
  for (const [id, v] of [['go', 1], ['back', -1]]) { $(id).addEventListener('pointerdown', e => { push = v; $(id).setPointerCapture(e.pointerId); }); for (const n of ['pointerup', 'pointercancel']) $(id).addEventListener(n, () => push = 0); }
  const flyCam = dt => {
    const c = E.cam, k = a => a.some(q => keys.has(q)) ? 1 : 0, cp = Math.cos(fly.pitch), f = [Math.sin(fly.yaw) * cp, Math.sin(fly.pitch), -Math.cos(fly.yaw) * cp]; basis(c, f);
    const fw = k(['KeyW', 'ArrowUp']) - k(['KeyS', 'ArrowDown']) + push, rt = k(['KeyD', 'ArrowRight']) - k(['KeyA', 'ArrowLeft']), up = k(['KeyE']) - k(['KeyQ']), v = k(['ShiftLeft', 'ShiftRight']) ? 150 : 62, g = 1 - Math.exp(-dt * 7);
    for (let q = 0; q < 3; q++) { const w = (f[q] * fw + c.r[q] * rt + (q === 1 ? up : 0)) * v; fly.vel[q] += (w - fly.vel[q]) * g; const n = fly.pos[q] + fly.vel[q] * dt, p = [...fly.pos]; p[q] = n + Math.sign(fly.vel[q]) * 2; if (!W.get(...p.map(Math.floor))) fly.pos[q] = n; else fly.vel[q] = 0; }
    fly.pos[1] = clamp(fly.pos[1], K.WL + 2.5, 260); for (const q of [0, 2]) fly.pos[q] = clamp(fly.pos[q], -260, 580);
    const asp = innerWidth / innerHeight, ty = lerp(c.tan[1], Math.tan((asp < .8 ? 33 : 28) * Math.PI / 180), g), j = calm ? 0 : sim.shake * .8; c.pos = fly.pos.map(q => q + (Math.random() - .5) * j); c.tan = [ty * asp, ty]; fly.shift = fly.shift.map(q => q * (1 - g)); c.shift = [...fly.shift]; c.dof *= 1 - g;
  };

  /* ---------- frame ---------- */
  const times = new Float32Array(60).fill(0); let ti = 0, gctx = $('graph').getContext('2d'), last = 0, hudAt = 0, avg = 16, uploads = 0;
  const hud = now => {
    if (now - hudAt < 250) return; hudAt = now; const T = E.targets, g = Object.values(E.gpu).reduce((a, b) => a + b, 0);
    $('h-ms').textContent = avg.toFixed(1) + ' ms'; $('h-gpu').textContent = g ? g.toFixed(1) + ' ms' : ''; $('h-gpu').parentNode.hidden = !g; $('h-res').textContent = T ? `${T.tw} × ${T.th}` : '–'; $('h-vox').textContent = Math.max(0, W.solid).toLocaleString('en-US'); $('h-up').textContent = E.stats.uploads < 1024 ? '0 KB' : Math.round(E.stats.uploads / 1024).toLocaleString('en-US') + ' KB';
    $('gone').textContent = sim.removed.toLocaleString('en-US'); $('grains').textContent = sim.count.toLocaleString('en-US'); $('moving').textContent = sim.act.length.toLocaleString('en-US');
    gctx.clearRect(0, 0, 120, 24); times.forEach((_, i) => { const v = times[(ti + i) % 60], h = clamp(Math.round(v / 33 * 8), 1, 8); gctx.fillStyle = v > 25 ? '#f4b63f' : '#45b9b1'; for (let k = 0; k < h; k++) gctx.fillRect(i * 2, 21 - k * 3, 2, 2); });
    const max = Math.max(...BARS.map(([k]) => E.gpu[k] || 0)); if (max > 0) { $('bar-note').textContent = `Total ${g.toFixed(2)} ms on the GPU at ${T.tw} × ${T.th}, shown at ${T.w} × ${T.h}.`; for (const [k] of BARS) { const v = E.gpu[k] || 0; $('bar-' + k).style.width = v / max * 100 + '%'; $('bar-' + k).parentNode.classList.toggle('top', v === max); $('ms-' + k).textContent = v.toFixed(2) + ' ms'; } } else if (now > 6000) $('bar-note').textContent = `This browser doesn’t expose GPU timers, so there’s no breakdown. Whole frames are taking ${avg.toFixed(1)} ms.`;
  };
  const enter = n => { // moving to a new chapter puts back whatever was broken in the last one
    if (chapter >= 0 && live() && !fly && (sim.removed || sim.count)) sim.restore(1); chapter = n; held = null; E.cursor[3] = 0;
  };
  let lost = false, stepping = false, lastY = 0; const frame = now => {
    const raw = now - last; if (raw < 6.5) return; last = now; const dt = clamp(raw / 1000, .001, .05); if (lost || document.hidden && !stepping) return;
    const top = $('solid').getBoundingClientRect().top; if (Math.abs(scrollY - lastY) > 3) { root.classList.toggle('past', top < 90 && scrollY > lastY); lastY = scrollY; }
    const covered = !fly && top <= 0; $('hud').style.translate = covered ? '0 110%' : ''; if (covered && born) { hud(now); return; }
    if (raw < 200) { times[ti] = raw; ti = (ti + 1) % 60; avg = avg * .92 + raw * .08; } clock += dt;
    try { if (!E.compiled()) { say('Compiling shaders'); return; } } catch (e) { console.error(e); lost = true; stop(e.message); return; }
    if (job && !stream) { const r = job; job = null; begin(r); } if (stream) advance(dt);
    queue = queue.filter(([t, f]) => t > clock || (live() && f(), false));
    const goal = railAt(); s = calm ? Math.round(goal) : s + (goal - s) * (1 - Math.exp(-dt * 5.5)); if (Math.abs(goal - s) < .0005) s = goal; const near = Math.round(s); if (near !== chapter) enter(near);
    const i = Math.min(KEYS.length - 2, Math.floor(s)), target = lerp(KEYS[i].hour, KEYS[i + 1].hour, ease(clamp(s - i, 0, 1))); if (!fly) hour = calm ? target : hour + (target - hour) * (1 - Math.exp(-dt * 6)); if (Math.abs(target - hour) < .002 && !fly) hour = target; E.env.hour = hour;
    fly ? flyCam(dt) : railCam(dt);
    // chapter behaviour
    const inspect = !fly && Math.abs(s - 2) < .3; E.mode = inspect ? pass() : 0; E.split = split; if (wipe.hidden === inspect) { wipe.hidden = !inspect; }
    if (live()) {
      if (chapter === 4 && !fly && Math.abs(s - 4) < .35 && open) { spoutT += dt; while (spoutT > 1 / 60) { spoutT -= 1 / 60; if (!sim.pour(160, 71, 59, kind(), 7, 2.2)) { open = true; $('spout').onclick(); break; } } }
      if (held) act(aim(...held), what()); if (chapter === 0 && !fly && sim.removed && clock - lastEdit > 11 && !sim.fix) sim.restore(1.6);
      const w = at && what(), h = w && !held ? aim(...at) : null; if (h && !h.under) { E.cursor = [h.v[0] + .5, h.v[1] + .5, h.v[2] + .5, w === 'blast' ? size() : w === 'stone' ? 4 : w === 'lantern' ? 2 : 3]; $('view').style.cursor = 'crosshair'; } else { E.cursor[3] = 0; }
      document.body.style.cursor = h ? 'crosshair' : '';
      sim.step(dt, E.cam, calm);
    }
    const drew = E.render(dt); if (drew && !shown) { shown = true; $('view').classList.add('on'); } if (born && !stream) E.adapt(raw, now); root.dataset.tod = E.S && E.S.y < .06 ? 'night' : 'day'; hud(now);
  };
  const loop = now => { requestAnimationFrame(loop); frame(now); };
  let spoutT = 0, shown = false;
  const stop = why => { // no renderer: say so plainly, and don't claim the page is running anything
    dead = why; $('hud').hidden = true; for (const id of ['fly-top', 'fly-hero', 'fly-end', 'hit-sign']) $(id).hidden = true; document.querySelector('#top .hint').hidden = true;
    document.querySelector('h1').textContent = 'Scree is a voxel engine toolkit'; document.querySelector('#top p').textContent = `This page normally runs a live voxel world, but it needs WebGL2 with float render targets. ${why}. A current desktop browser with graphics acceleration turned on should work.`;
    $('bar-note').textContent = 'No measurements: the renderer could not start here.';
  };
  if (dead) stop(dead); else {
    const v = $('view'); v.addEventListener('webglcontextlost', e => { e.preventDefault(); lost = true; v.classList.remove('on'); say('Graphics reset, reloading'); });
    v.addEventListener('webglcontextrestored', () => { try { E.init(); E.prevVP = null; lost = shown = false; say(''); } catch (e) { stop(e.message); } });
    grow(); requestAnimationFrame(loop);
  }
  // For poking at from the console: scree.tick(120) runs two seconds of frames at once.
  globalThis.scree = { E, W, sim, KEYS, tick(n = 60) { stepping = true; for (let i = 0; i < n; i++) frame(last + 16.7); stepping = false; last = performance.now(); } };
}
