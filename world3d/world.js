// Golfero - one continuous stylized 3D world of Golfclub Cleydael (W1 viewer).
// Frame: origin lat 51.141 / lon 4.36; x east (m), z south (m), y up (m).
// Standalone: index.html          Embedded in the app: index.html?embed=1&hole=N  (postMessage contract: EMBED.md)
import * as THREE from './vendor/three.module.min.js';

const Q = new URLSearchParams(location.search);
const EMBED = Q.get('embed') === '1';
const LOW = Q.get('tier') ? Q.get('tier') === 'low' : ((navigator.maxTouchPoints || 0) > 0 || Math.min(screen.width, innerWidth) < 900);
const BOTTOM_UI = EMBED ? 110 : 150;
if (EMBED) document.body.classList.add('embed');

const KX = 111320 * Math.cos(51.141 * Math.PI / 180), KZ = 110574;
const llToXZ = (lat, lon) => [(lon - 4.36) * KX, -(lat - 51.141) * KZ];
const PAL = { fog: 0xdde3da, sky: 0x9dbbd9, horizon: 0xe3e8e0, edge: [0.40, 0.49, 0.35],
  trees: [0x2f5226, 0x3b6230, 0x48703a], dark: 0x284824, conifer: 0x284a2c, trunk: 0x6b5e4e };

const post = (msg) => { if (EMBED && parent !== window) parent.postMessage({ golfero3d: 1, ...msg }, '*'); };
const fail = (message) => { post({ type: 'error', message }); console.error(message); };
const getJSON = async (u) => { try { const r = await fetch(u); return r.ok ? await r.json() : null; } catch { return null; } };
const getBin = async (u) => { try { const r = await fetch(u); return r.ok ? await r.arrayBuffer() : null; } catch { return null; } };

// ---------------------------------------------------------------- renderer
const canvas = document.getElementById('c');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: !LOW || (devicePixelRatio || 1) < 2, powerPreference: 'high-performance' });
} catch (e) { fail('WebGL niet beschikbaar'); throw e; }
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false;
canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); fail('WebGL-context verloren'); });
const maxAniso = Math.min(LOW ? 4 : 16, renderer.capabilities.getMaxAnisotropy());
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(PAL.fog, 400, 1600);
const camera = new THREE.PerspectiveCamera(50, 1, 2, 9000);

const [HO, TJ, TB, GJ, TR] = await Promise.all([getJSON('holes.json'), getJSON('terrain.json'), getBin('terrain.bin'),
  getJSON(LOW ? 'ground-m.json' : 'ground.json').then(g => g || getJSON(LOW ? 'ground.json' : 'ground-m.json')), getJSON('trees.json')]);
if (!HO) { fail('holes.json ontbreekt'); throw new Error('holes.json'); }
const BB = HO.bbox;
const status = { tier: LOW ? 'low' : 'high' };

// ---------------------------------------------------------------- terrain (+ rim blended to one height so the world meets the skirt)
const EDGE_FADE = 150;
let rawH = () => 0, EDGE_H = 0;
if (TJ && TB && TB.byteLength >= TJ.nx * TJ.nz * 4) {
  const h = new Float32Array(TB, 0, TJ.nx * TJ.nz);
  rawH = (x, z) => {
    const fx = (x - TJ.xmin) / TJ.step, fz = (z - TJ.zmin) / TJ.step;
    const ix = Math.max(0, Math.min(TJ.nx - 2, Math.floor(fx))), iz = Math.max(0, Math.min(TJ.nz - 2, Math.floor(fz)));
    const tx = Math.min(1, Math.max(0, fx - ix)), tz = Math.min(1, Math.max(0, fz - iz));
    const a = h[iz * TJ.nx + ix], b = h[iz * TJ.nx + ix + 1], c = h[(iz + 1) * TJ.nx + ix], d = h[(iz + 1) * TJ.nx + ix + 1];
    return a * (1 - tx) * (1 - tz) + b * tx * (1 - tz) + c * (1 - tx) * tz + d * tx * tz;
  };
  const e = []; for (let i = 0; i <= 100; i++) { const f = i / 100; e.push(rawH(BB.x0 + f * (BB.x1 - BB.x0), BB.z0), rawH(BB.x0 + f * (BB.x1 - BB.x0), BB.z1), rawH(BB.x0, BB.z0 + f * (BB.z1 - BB.z0)), rawH(BB.x1, BB.z0 + f * (BB.z1 - BB.z0))); }
  e.sort((a, b) => a - b); EDGE_H = e[e.length >> 1];
  status.terrain = 'LiDAR';
} else { status.terrain = 'vlak'; fail('terrein niet geladen'); }
const edgeDist = (x, z) => Math.min(x - BB.x0, BB.x1 - x, z - BB.z0, BB.z1 - z);
const heightAt = (x, z) => {
  const d = edgeDist(x, z);
  if (d <= 0) return EDGE_H;
  const w = THREE.MathUtils.smoothstep(d, 0, EDGE_FADE);
  return EDGE_H + (rawH(x, z) - EDGE_H) * w;
};

function terrainGeo(x0, x1, z0, z1, step, uvFn, lift = 0) {
  const nx = Math.max(2, Math.round((x1 - x0) / step) + 1), nz = Math.max(2, Math.round((z1 - z0) / step) + 1);
  const pos = new Float32Array(nx * nz * 3), uv = new Float32Array(nx * nz * 2);
  for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
    const i = iz * nx + ix, x = x0 + (x1 - x0) * ix / (nx - 1), z = z0 + (z1 - z0) * iz / (nz - 1);
    pos[i * 3] = x; pos[i * 3 + 1] = heightAt(x, z) + lift; pos[i * 3 + 2] = z;
    if (uvFn) { const [u, v] = uvFn(x, z); uv[i * 2] = u; uv[i * 2 + 1] = v; }
  }
  const idx = new Uint32Array((nx - 1) * (nz - 1) * 6); let k = 0;
  for (let iz = 0; iz < nz - 1; iz++) for (let ix = 0; ix < nx - 1; ix++) {
    const a = iz * nx + ix, b = a + nx, c = a + 1, d = b + 1;
    idx[k++] = a; idx[k++] = b; idx[k++] = c; idx[k++] = c; idx[k++] = b; idx[k++] = d;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1)); g.computeVertexNormals();
  return g;
}
// ground material: the outer EDGE_FADE metres blend into the forest/mist colour (no hard rectangle)
function edgeFade(mat) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uBB = { value: new THREE.Vector4(BB.x0, BB.x1, BB.z0, BB.z1) };
    sh.uniforms.uEdgeCol = { value: new THREE.Vector3(...PAL.edge) };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vWXZ;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vWXZ; uniform vec4 uBB; uniform vec3 uEdgeCol;')
      .replace('#include <fog_fragment>', `float ed = min(min(vWXZ.x - uBB.x, uBB.y - vWXZ.x), min(vWXZ.y - uBB.z, uBB.w - vWXZ.y));
        gl_FragColor.rgb = mix(uEdgeCol, gl_FragColor.rgb, smoothstep(${(EDGE_FADE * 0.1).toFixed(1)}, ${EDGE_FADE.toFixed(1)}, ed));
        #include <fog_fragment>`);
  };
  return mat;
}
const texLoader = new THREE.TextureLoader();
const loadTex = (u) => new Promise(res => texLoader.load(u, t => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = maxAniso; res(t); }, undefined, () => res(null)));

const STEP = LOW ? 5 : 2.5;
const edgeColor = new THREE.Color().setRGB(...PAL.edge, THREE.SRGBColorSpace);
{
  const s = new THREE.Shape([[-9000, -9000], [9000, -9000], [9000, 9000], [-9000, 9000]].map(([x, y]) => new THREE.Vector2(x, y)));
  s.holes.push(new THREE.Path([[BB.x0 + 1, -(BB.z0 + 1)], [BB.x0 + 1, -(BB.z1 - 1)], [BB.x1 - 1, -(BB.z1 - 1)], [BB.x1 - 1, -(BB.z0 + 1)]].map(([x, y]) => new THREE.Vector2(x, y))));
  const g = new THREE.ShapeGeometry(s); g.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: edgeColor })); m.position.y = EDGE_H - 0.02; m.receiveShadow = true; scene.add(m);
}

// ---------------------------------------------------------------- ground texture: W2 tiles (full or half res), fallback drawings
function normTiles(g) {
  return (g.tiles || []).map(t => ({ file: t.file, x0: t.xMin ?? t.x0, x1: t.xMax ?? t.x1, z0: t.zMin ?? t.z0, z1: t.zMax ?? t.z1 }))
    .filter(t => t.file && isFinite(t.x0) && isFinite(t.z1));
}
let texBytes = 0;
const ground = new THREE.Group(); scene.add(ground);
if (GJ && normTiles(GJ).length) {
  const tiles = normTiles(GJ);
  const ok = await Promise.all(tiles.map(async t => {
    const tex = await loadTex(t.file); if (!tex) return false;
    texBytes += tex.image.width * tex.image.height * 4 * 4 / 3;
    const gx1 = Math.min(t.x1, BB.x1), gz1 = Math.min(t.z1, BB.z1);
    const g = terrainGeo(t.x0, gx1, t.z0, gz1, STEP, (x, z) => [(x - t.x0) / (t.x1 - t.x0), 1 - (z - t.z0) / (t.z1 - t.z0)]);
    const m = new THREE.Mesh(g, edgeFade(new THREE.MeshLambertMaterial({ map: tex })));
    m.receiveShadow = true; ground.add(m); return true;
  }));
  if (ok.includes(false)) fail('grondtegel niet geladen');
  status.ground = (GJ.mPerPx || '?') + ' m/px';
} else {
  status.ground = 'tekeningen (fallback)';
  const base = new THREE.Mesh(terrainGeo(BB.x0, BB.x1, BB.z0, BB.z1, 5, null), edgeFade(new THREE.MeshLambertMaterial({ color: 0x5f7d47 })));
  base.receiveShadow = true; ground.add(base);
  if (!EMBED) await Promise.all(HO.holes.map(async (h, i) => {
    const tex = await loadTex(h.img); if (!tex) return;
    const [p0, p1, , p3] = h.quad, ux = [p1[0] - p0[0], p1[1] - p0[1]], vy = [p3[0] - p0[0], p3[1] - p0[1]], det = ux[0] * vy[1] - ux[1] * vy[0];
    const uvFn = (x, z) => { const dx = x - p0[0], dz = z - p0[1]; return [(dx * vy[1] - dz * vy[0]) / det, 1 - (ux[0] * dz - ux[1] * dx) / det]; };
    const xs = h.quad.map(p => p[0]), zs = h.quad.map(p => p[1]);
    const m = new THREE.Mesh(terrainGeo(Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs), 2.5, uvFn, 0.04 + i * 0.005),
      new THREE.MeshLambertMaterial({ map: tex, transparent: true, depthWrite: false, alphaTest: 0.02, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
    m.renderOrder = 1 + i; ground.add(m);
  }));
  else fail('grondtegels ontbreken');
}
status.textureMB = +(texBytes / 1048576).toFixed(1);

// ---------------------------------------------------------------- trees: hole-1 style, chunked LOD (near: 2-lobe crown, far: 20-tri crown)
function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function mergeGeoms(list) {
  const arrs = list.map(g => (g.index ? g.toNonIndexed() : g).attributes.position.array);
  const out = new Float32Array(arrs.reduce((s, a) => s + a.length, 0)); let o = 0; for (const a of arrs) { out.set(a, o); o += a.length; }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(out, 3)); return geo;
}
function shadeY(geo, lo, span, min) {
  const p = geo.attributes.position, col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { const v = THREE.MathUtils.clamp(lo + span * (p.getY(i) + 0.9) / 1.6, min, 1); col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = v; }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.computeVertexNormals(); return geo;
}
function jitter(gg, rng, amt) {
  const p = gg.attributes.position, key = new Map();
  for (let i = 0; i < p.count; i++) { const k = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`; if (!key.has(k)) key.set(k, 1 + (rng() - 0.5) * amt); const f = key.get(k); p.setXYZ(i, p.getX(i) * f, p.getY(i) * f, p.getZ(i) * f); }
  return gg;
}
function crownHi() { const r = mulberry32(3); const a = jitter(new THREE.IcosahedronGeometry(1, 1), r, 0.16), b = jitter(new THREE.IcosahedronGeometry(0.62, 1), r, 0.16); b.translate(0.42, 0.28, -0.18); return shadeY(mergeGeoms([a, b]), 0.74, 0.3, 0.72); }
function crownLo() { const r = mulberry32(5); return shadeY(mergeGeoms([jitter(new THREE.IcosahedronGeometry(1.05, 0), r, 0.1)]), 0.74, 0.3, 0.72); }
function coniferHi() { const a = new THREE.ConeGeometry(1, 1.25, 7, 1); a.translate(0, -0.25, 0); const b = new THREE.ConeGeometry(0.72, 1.0, 7, 1); b.translate(0, 0.45, 0); return shadeY(mergeGeoms([a, b]), 0.6, 0.3, 0.55); }
function coniferLo() { const a = new THREE.ConeGeometry(1, 2.2, 5, 1); a.translate(0, 0.1, 0); return shadeY(mergeGeoms([a]), 0.6, 0.3, 0.55); }

const TREES = [];
if (TR && Array.isArray(TR.trees)) { const s = (TR.fields || [1, 2, 3, 4]).length; for (let i = 0; i + 3 < TR.trees.length; i += s) TREES.push({ x: TR.trees[i], z: TR.trees[i + 1], s: TR.trees[i + 2], t: TR.trees[i + 3] }); }
else fail('bomen niet geladen');
// ring of forest just outside the world box (decor, dissolves in the mist)
{
  const rng = mulberry32(99), band = 240, sp = LOW ? 16 : 12;
  for (let x = BB.x0 - band; x < BB.x1 + band; x += sp) for (let z = BB.z0 - band; z < BB.z1 + band; z += sp) {
    const px = x + (rng() - 0.5) * sp * 0.9, pz = z + (rng() - 0.5) * sp * 0.9;
    const d = edgeDist(px, pz);
    if (d < -4 && d > -band && rng() < 0.85) TREES.push({ x: px, z: pz, s: 4 + rng() * 2.5, t: rng() < 0.15 ? 1 : 0, ring: 1 });
  }
}
status.trees = TREES.length;
const CELL = 220, LOD_NEAR = LOW ? 300 : 520;
const cells = new Map();
for (const o of TREES) { const k = Math.floor(o.x / CELL) + ',' + Math.floor(o.z / CELL); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(o); }
const G_HI = crownHi(), G_LO = crownLo(), C_HI = coniferHi(), C_LO = coniferLo();
const crownMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
const trunkMat = new THREE.MeshLambertMaterial({ color: PAL.trunk });
const trunkGeo = new THREE.CylinderGeometry(0.11, 0.17, 1, 5, 1, true); trunkGeo.translate(0, 0.5, 0);
const treeCells = [];
{
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), ps = new THREE.Vector3(), col = new THREE.Color(), Y = new THREE.Vector3(0, 1, 0);
  for (const list of cells.values()) {
    const rng = mulberry32(Math.floor(list[0].x * 7 + list[0].z * 13));
    const dec = list.filter(o => o.t !== 1), con = list.filter(o => o.t === 1);
    const cell = { hi: [], lo: [], c: new THREE.Vector3() };
    for (const o of list) cell.c.x += o.x / list.length, cell.c.z += o.z / list.length;
    cell.c.y = heightAt(cell.c.x, cell.c.z);
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, list.length); let ti = 0;
    for (const [ids, gh, gl, conifer] of [[dec, G_HI, G_LO, false], [con, C_HI, C_LO, true]]) {
      if (!ids.length) continue;
      const hi = new THREE.InstancedMesh(gh, crownMat, ids.length), lo = new THREE.InstancedMesh(gl, crownMat, ids.length);
      ids.forEach((o, j) => {
        const r = THREE.MathUtils.clamp(o.s < 1.5 ? o.s * 4.5 : o.s, 2.5, 7.5);
        const h = conifer ? r * 4 + 2 : r * 2.3 + 3;
        const y0 = heightAt(o.x, o.z), rv = conifer ? r * 1.1 : r * (1.0 + rng() * 0.25), cy = conifer ? h * 0.55 : Math.max(h - rv, rv + 1.2);
        q.setFromAxisAngle(Y, rng() * Math.PI * 2);
        ps.set(o.x, y0 + cy, o.z); sc.set(r, conifer ? h * 0.42 : rv, r * (0.9 + rng() * 0.2));
        m.compose(ps, q, sc); hi.setMatrixAt(j, m); lo.setMatrixAt(j, m);
        col.setHex(conifer ? PAL.conifer : (o.t === 2 ? PAL.dark : PAL.trees[Math.floor(rng() * 3)]));
        col.offsetHSL((rng() - 0.5) * 0.025, (rng() - 0.5) * 0.06, (rng() - 0.5) * 0.05);
        hi.setColorAt(j, col); lo.setColorAt(j, col);
        ps.set(o.x, y0 - 0.2, o.z); sc.set(r * 0.5, (conifer ? h * 0.3 : cy - rv * 0.5) + 0.2, r * 0.5);
        trunks.setMatrixAt(ti++, m.compose(ps, q.identity(), sc));
      });
      for (const mesh of [hi, lo]) { mesh.computeBoundingSphere(); scene.add(mesh); }
      hi.receiveShadow = true; lo.castShadow = true;
      cell.hi.push(hi); cell.lo.push(lo);
    }
    trunks.count = ti; trunks.computeBoundingSphere(); scene.add(trunks); cell.hi.push(trunks);
    treeCells.push(cell);
  }
}
function updateLOD() {
  for (const c of treeCells) {
    const near = camera.position.distanceTo(c.c) < LOD_NEAR + CELL * 0.7;
    for (const m of c.hi) m.visible = near; for (const m of c.lo) m.visible = !near;
  }
}
const tgrid = new Map();
for (const o of TREES) { const k = Math.floor(o.x / 20) + ',' + Math.floor(o.z / 20); if (!tgrid.has(k)) tgrid.set(k, []); tgrid.get(k).push(o); }
function treeBlocks(x, y, z) {
  const k0 = Math.floor(x / 20), k1 = Math.floor(z / 20);
  for (let i = k0 - 1; i <= k0 + 1; i++) for (let j = k1 - 1; j <= k1 + 1; j++) for (const o of tgrid.get(i + ',' + j) || []) {
    const r = THREE.MathUtils.clamp(o.s < 1.5 ? o.s * 4.5 : o.s, 2.5, 7.5), top = heightAt(o.x, o.z) + (o.t === 1 ? r * 4 + 2 : r * 2.3 + 3);
    if ((o.x - x) ** 2 + (o.z - z) ** 2 < (r + 1.5) ** 2 && y < top + 1) return true;
  }
  return false;
}

// ---------------------------------------------------------------- flags + gps marker
// flags: tall white pole + red flag with darker border, soft light ring on the green; scaled up with distance (never a speck)
const flags = [];
{
  const P = 12;                                              // pole height (m) at scale 1
  const pinGeo = new THREE.CylinderGeometry(0.09, 0.09, P, 8); pinGeo.translate(0, P / 2, 0);
  const pinMat = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false });
  const fw = 4.2, fh = 2.7, b = 0.28;
  const edgeG = new THREE.PlaneGeometry(fw, fh); edgeG.translate(fw / 2, P - fh / 2, 0);
  const flagG = new THREE.PlaneGeometry(fw - 2 * b, fh - 2 * b); flagG.translate(fw / 2, P - fh / 2, 0.02);
  const flagG2 = flagG.clone(); flagG2.translate(0, 0, -0.04);
  const edgeMat = new THREE.MeshBasicMaterial({ color: 0x7a1712, side: THREE.DoubleSide, fog: false });
  const flagMat = new THREE.MeshBasicMaterial({ color: 0xC8302A, side: THREE.DoubleSide, fog: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const ringG = new THREE.RingGeometry(3.2, 4.4, 40); ringG.rotateX(-Math.PI / 2);
  const holeG = new THREE.CircleGeometry(0.9, 20); holeG.rotateX(-Math.PI / 2);
  const holeMat = new THREE.MeshBasicMaterial({ color: 0x1a1a1a, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  for (const h of HO.holes) {
    const [gx, gz] = h.green, gy = heightAt(gx, gz);
    const grp = new THREE.Group(); grp.position.set(gx, gy, gz);
    grp.add(new THREE.Mesh(pinGeo, pinMat));
    const f = new THREE.Group(); f.add(new THREE.Mesh(edgeG, edgeMat), new THREE.Mesh(flagG, flagMat), new THREE.Mesh(flagG2, flagMat)); grp.add(f);
    const ring = new THREE.Mesh(ringG, ringMat); ring.position.set(gx, gy + 0.15, gz); ring.renderOrder = 2; scene.add(ring);
    const hole = new THREE.Mesh(holeG, holeMat); hole.position.set(gx, gy + 0.16, gz); hole.renderOrder = 3; scene.add(hole);
    scene.add(grp); flags.push({ grp, f, ring, n: h.n });
  }
}
function updateFlags() {
  for (const o of flags) {
    const d = camera.position.distanceTo(o.grp.position);
    const mine = !cur || cur.n === o.n;                    // the selected hole's flag stands out; others stay small
    const s = mine ? Math.max(1, d / 260) : 0.55;          // keeps ~minimum screen size when far away
    o.grp.scale.setScalar(s); o.ring.scale.setScalar(mine ? Math.max(1, d / 200) : 0.7);
    // flag always shown side-on to the camera so it reads as a flag, not a sliver
    const a = Math.atan2(camera.position.x - o.grp.position.x, camera.position.z - o.grp.position.z);
    o.f.rotation.y = a + Math.PI / 2 - 0.35;
  }
}
const gps = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 96; const g = c.getContext('2d');
  g.fillStyle = 'rgba(30,110,240,0.22)'; g.beginPath(); g.arc(48, 48, 46, 0, 7); g.fill();
  g.fillStyle = '#fff'; g.beginPath(); g.arc(48, 48, 22, 0, 7); g.fill();
  g.fillStyle = '#1e6ef0'; g.beginPath(); g.arc(48, 48, 16, 0, 7); g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, sizeAttenuation: false, depthTest: false, transparent: true, fog: false }));
  sp.scale.set(0.075, 0.075, 1); sp.renderOrder = 10; sp.visible = false; scene.add(sp);
  return sp;
})();
let player = null;
function setGps(lat, lon) {
  if (lat == null || lon == null) { player = null; gps.visible = false; }
  else { const [x, z] = llToXZ(lat, lon); player = [x, z]; gps.position.set(x, heightAt(x, z) + 1.5, z); gps.visible = true; }
  needsRender = true;
}

// ---------------------------------------------------------------- sky + light
{
  const mat = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color(PAL.sky) }, bottom: { value: new THREE.Color(PAL.horizon) } },
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'uniform vec3 top; uniform vec3 bottom; varying vec3 vP; void main(){ float h = normalize(vP).y; float t = pow(clamp(h*1.6,0.0,1.0),0.7); gl_FragColor = vec4(mix(bottom, top, t),1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}' });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(8000, 24, 12), mat); sky.frustumCulled = false; sky.renderOrder = -1; scene.add(sky);
}
scene.add(new THREE.HemisphereLight(0xdfeaf5, 0x6a7a4e, 1.45));
const sun = new THREE.DirectionalLight(0xfff1dc, 2.4);
const CX = (BB.x0 + BB.x1) / 2, CZ = (BB.z0 + BB.z1) / 2;
sun.position.set(CX - 500, 600, CZ + 300); sun.target.position.set(CX, 0, CZ);
sun.castShadow = true; sun.shadow.mapSize.set(LOW ? 2048 : 4096, LOW ? 2048 : 4096);
{ const c = sun.shadow.camera; c.left = -950; c.right = 950; c.top = 950; c.bottom = -950; c.near = 50; c.far = 2500; }
sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.8;
scene.add(sun, sun.target);

// ---------------------------------------------------------------- camera rig: target T on the ground, distance, yaw, pitch
const rig = { T: new THREE.Vector3(CX, 0, CZ), dist: 600, yaw: 0, pitch: 0.6 };
const PITCH_MIN = THREE.MathUtils.degToRad(15), PITCH_MAX = THREE.MathUtils.degToRad(85);
const MIN_D = 25, MAX_D = 2400, MIN_CLEAR = 8;
let needsRender = true;
function applyRig() {
  rig.T.x = THREE.MathUtils.clamp(rig.T.x, BB.x0 - 100, BB.x1 + 100); rig.T.z = THREE.MathUtils.clamp(rig.T.z, BB.z0 - 100, BB.z1 + 100);
  rig.T.y = heightAt(rig.T.x, rig.T.z);
  rig.dist = THREE.MathUtils.clamp(rig.dist, MIN_D, MAX_D); rig.pitch = THREE.MathUtils.clamp(rig.pitch, PITCH_MIN, PITCH_MAX);
  for (let k = 0; k < 25; k++) {
    const cp = Math.cos(rig.pitch);
    camera.position.set(rig.T.x + rig.dist * cp * Math.sin(rig.yaw), rig.T.y + rig.dist * Math.sin(rig.pitch), rig.T.z + rig.dist * cp * Math.cos(rig.yaw));
    if (camera.position.y >= heightAt(camera.position.x, camera.position.z) + MIN_CLEAR || rig.pitch >= PITCH_MAX) break;
    rig.pitch = Math.min(PITCH_MAX, rig.pitch + 0.03);
  }
  camera.lookAt(rig.T); needsRender = true;
}
function rigFrom(pos, tgt) {
  const d = new THREE.Vector3().subVectors(pos, tgt);
  rig.T.copy(tgt); rig.dist = d.length(); rig.pitch = Math.asin(THREE.MathUtils.clamp(d.y / rig.dist, -1, 1)); rig.yaw = Math.atan2(d.x, d.z);
}
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), plane = new THREE.Plane();
function groundAt(cx, cy) {             // screen px -> point on the horizontal plane through the target
  const r = canvas.getBoundingClientRect();
  ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
  camera.updateMatrixWorld();
  ray.setFromCamera(ndc, camera);
  plane.set(new THREE.Vector3(0, 1, 0), -rig.T.y);
  const p = new THREE.Vector3();
  if (!ray.ray.intersectPlane(plane, p)) return null;
  if (p.distanceTo(camera.position) > 6000) return null;
  return p;
}

// ---- input: 1 finger / left mouse = pan (point stays under finger); 2 fingers = pinch zoom + twist rotate + vertical tilt
let anim = null, fly = null, inertia = null, cur = null;
const pts = new Map();
let gest = null;
const btn = document.getElementById('fly');
const setBusy = (b) => btn && btn.classList.toggle('busy', b);
function stopMotion() { anim = null; inertia = null; if (fly) { fly = null; post({ type: 'flydone' }); setBusy(false); } }
canvas.addEventListener('contextmenu', e => e.preventDefault());
// iOS Safari: stop page zoom/scroll stealing two-finger drags
for (const ev of ['touchstart', 'touchmove']) document.addEventListener(ev, e => { if (e.cancelable && (e.target === canvas || e.touches.length > 1)) e.preventDefault(); }, { passive: false });
for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(ev, e => e.preventDefault(), { passive: false });
function twoStart() {
  const [a, b] = [...pts.values()];
  const d = Math.hypot(b.x - a.x, b.y - a.y), an = Math.atan2(b.y - a.y, b.x - a.x), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  return { mode: 'two', d0: d, a0: an, m0: { x: mx, y: my }, last: { d, a: an, x: mx, y: my, ay: a.y, by: b.y }, on: { zoom: false, rot: false, tilt: false } };
}
canvas.addEventListener('pointerdown', (e) => {
  try { canvas.setPointerCapture(e.pointerId); } catch {}
  stopMotion();
  pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  const rot = e.pointerType === 'mouse' && (e.button === 2 || e.ctrlKey);
  gest = pts.size >= 2 ? twoStart() : { mode: rot ? 'rot' : 'pan', last: { x: e.clientX, y: e.clientY }, vel: [0, 0], lt: performance.now() };
});
canvas.addEventListener('pointermove', (e) => {
  if (!pts.has(e.pointerId) || !gest) return;
  const p = pts.get(e.pointerId);
  // remember each finger's latest movement: pointermove arrives one finger at a time, so tilt must compare across events
  const mdx = e.clientX - p.x, mdy = e.clientY - p.y;
  if (Math.abs(mdx) + Math.abs(mdy) > 0.2) { p.mdx = mdx; p.mdy = mdy; p.mt = performance.now(); }
  p.x = e.clientX; p.y = e.clientY;
  if (gest.mode === 'pan') {
    const g0 = groundAt(gest.last.x, gest.last.y), g1 = groundAt(e.clientX, e.clientY);
    if (g0 && g1) {
      const dx = g0.x - g1.x, dz = g0.z - g1.z; rig.T.x += dx; rig.T.z += dz;
      const now = performance.now(), dt = Math.max(8, now - gest.lt); gest.vel = [dx / dt, dz / dt]; gest.lt = now; applyRig();
    }
    gest.last = { x: e.clientX, y: e.clientY };
  } else if (gest.mode === 'rot') {
    rig.yaw -= (e.clientX - gest.last.x) * 0.006; rig.pitch += (e.clientY - gest.last.y) * 0.005; applyRig();
    gest.last = { x: e.clientX, y: e.clientY };
  } else if (gest.mode === 'two' && pts.size >= 2) {
    const [a, b] = [...pts.values()];
    const d = Math.hypot(b.x - a.x, b.y - a.y), ang = Math.atan2(b.y - a.y, b.x - a.x), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    const L = gest.last;
    // per-frame classification: both fingers moving the same vertical way (and not spreading/turning much) = tilt
    const dd = d - L.d;
    let s = ang - L.a; s = Math.atan2(Math.sin(s), Math.cos(s));
    const nowT = performance.now(), fresh = (q) => q.mt && nowT - q.mt < 120;
    const ya = a.mdy || 0, yb = b.mdy || 0, xa = a.mdx || 0, xb = b.mdx || 0;
    const tilt = fresh(a) && fresh(b) && ya * yb > 0 &&
      Math.abs(ya - yb) < 0.7 * Math.max(Math.abs(ya), Math.abs(yb)) &&     // similar vertical speed
      Math.abs(xa) + Math.abs(xb) < 0.8 * (Math.abs(ya) + Math.abs(yb));      // mostly vertical
    gest.acc = gest.acc || { d: 0, s: 0 };
    const mover = e.pointerId === [...pts.keys()][0] ? a : b, other = mover === a ? b : a;
    const waitOther = !tilt && !fresh(other) && Math.abs(mover.mdy || 0) > 1.5 * Math.abs(mover.mdx || 0);
    if (waitOther) { /* first finger of a possible two-finger vertical drag: wait for the other one */ }
    else if (tilt) {
      rig.pitch -= (my - L.y) * 0.007;               // fingers up -> steeper (top-down), down -> flatter
      applyRig();
    } else {
      gest.acc.d += Math.abs(dd); gest.acc.s += Math.abs(s);
      const anchor = groundAt(mx, my);
      if (gest.acc.d > 6 && L.d > 0) rig.dist *= L.d / d;
      if (gest.acc.s > 0.05) rig.yaw += s;
      applyRig();
      if (anchor) { const now = groundAt(mx, my); if (now) { rig.T.x += anchor.x - now.x; rig.T.z += anchor.z - now.z; applyRig(); } }
    }
    gest.last = { d, a: ang, x: mx, y: my, ay: a.y, by: b.y };
  }
});
const endPtr = (e) => {
  if (!pts.has(e.pointerId)) return;
  pts.delete(e.pointerId);
  if (gest && gest.mode === 'pan' && pts.size === 0 && performance.now() - gest.lt < 90) {
    inertia = { vx: gest.vel[0], vz: gest.vel[1], t: performance.now() }; needsRender = true;
  }
  if (pts.size === 1) { const [p] = [...pts.values()]; gest = { mode: 'pan', last: { x: p.x, y: p.y }, vel: [0, 0], lt: performance.now() }; }
  else if (pts.size === 0) gest = null;
};
canvas.addEventListener('pointerup', endPtr); canvas.addEventListener('pointercancel', endPtr);
canvas.addEventListener('wheel', (e) => {
  e.preventDefault(); stopMotion();
  const anchor = groundAt(e.clientX, e.clientY);
  rig.dist *= Math.exp(e.deltaY * 0.0012); applyRig();
  if (anchor) { const now = groundAt(e.clientX, e.clientY); if (now) { rig.T.x += anchor.x - now.x; rig.T.z += anchor.z - now.z; applyRig(); } }
}, { passive: false });

// ---------------------------------------------------------------- views per hole
const holeById = (n) => HO.holes.find(h => h.n === n) || null;
function holeAim(h) {
  const pts2 = [h.tee, ...h.line.slice(1, -1), h.green];
  let tot = 0; const seg = []; for (let i = 0; i < pts2.length - 1; i++) { const l = Math.hypot(pts2[i + 1][0] - pts2[i][0], pts2[i + 1][1] - pts2[i][1]); seg.push(l); tot += l; }
  return { tot, at: (f) => { let r = f * tot; for (let i = 0; i < seg.length; i++) { if (r <= seg[i]) { const t = r / seg[i]; return [pts2[i][0] + (pts2[i + 1][0] - pts2[i][0]) * t, pts2[i][1] + (pts2[i + 1][1] - pts2[i][1]) * t]; } r -= seg[i]; } return h.green; } };
}
const viewCache = new Map();
// generic tee view: behind+above the tee on the line of play, searched so no tree blocks tee or green
function teeView(h) {
  if (viewCache.has(h.n)) return viewCache.get(h.n);
  const aim = holeAim(h), first = aim.at(Math.min(0.25, 60 / aim.tot));
  const d = new THREE.Vector2(first[0] - h.tee[0], first[1] - h.tee[1]).normalize();
  const tgtXZ = aim.at(aim.tot > 250 ? 0.45 : 0.55);
  const tgt = new THREE.Vector3(tgtXZ[0], heightAt(...tgtXZ), tgtXZ[1]);
  const teeP = new THREE.Vector3(h.tee[0], heightAt(...h.tee) + 1, h.tee[1]);
  const greenP = new THREE.Vector3(h.green[0], heightAt(...h.green) + 3, h.green[1]);
  const clear = (a, b) => { for (let i = 1; i < 30; i++) { const f = i / 30; if (f < 0.97 && treeBlocks(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f, a.z + (b.z - a.z) * f)) return false; } return true; };
  let best = null;
  for (const back of [45, 70, 95, 125, 160]) for (const hh of [60, 80, 105, 135, 170]) for (const side of [0, 12, -12, 25, -25]) {
    const x = h.tee[0] - d.x * back - d.y * side, z = h.tee[1] - d.y * back + d.x * side;
    const pos = new THREE.Vector3(x, heightAt(x, z) + hh, z);
    if (treeBlocks(pos.x, pos.y - 2, pos.z)) continue;
    const okTee = clear(pos, teeP), okGreen = clear(pos, greenP);
    const score = (okTee ? 0 : 50) + (okGreen ? 0 : 35) + back * 0.12 + hh * 0.12 + Math.abs(side) * 0.3;
    if (!best || score < best.score) best = { score, pos, okTee, okGreen };
  }
  const v = { pos: best.pos, tgt, info: { okTee: best.okTee, okGreen: best.okGreen } };
  viewCache.set(h.n, v); return v;
}
function greenView(h) {
  const n = h.line.length, a = h.line[Math.max(0, n - 2)];
  const d = new THREE.Vector2(h.green[0] - a[0], h.green[1] - a[1]).normalize();
  const x = h.green[0] - d.x * 60 - d.y * 10, z = h.green[1] - d.y * 60 + d.x * 10;
  return { pos: new THREE.Vector3(x, heightAt(x, z) + 38, z), tgt: new THREE.Vector3(h.green[0] + d.x * 4, heightAt(...h.green), h.green[1] + d.y * 4) };
}
const overview = () => ({ pos: new THREE.Vector3(CX + 80, 1250, CZ + 1050), tgt: new THREE.Vector3(CX - 40, EDGE_H, CZ + 40) });
const ease = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
function goTo(v, dur = 1400) {
  stopMotion();
  if (!dur) { rigFrom(v.pos, v.tgt); applyRig(); return; }
  anim = { p0: camera.position.clone(), t0: rig.T.clone(), p1: v.pos.clone(), t1: v.tgt.clone(), s: performance.now(), dur }; needsRender = true;
}
function flyCurves(h) {
  const v0 = teeView(h), v1 = greenView(h), aim = holeAim(h);
  const mids = [0.3, 0.55, 0.78].map(f => { const p = aim.at(f); return new THREE.Vector3(p[0], heightAt(...p) + 70 - f * 30, p[1]); });
  const posC = new THREE.CatmullRomCurve3([v0.pos, ...mids, v1.pos], false, 'centripetal');
  const tgtC = new THREE.CatmullRomCurve3([v0.tgt, ...[0.62, 0.85].map(f => { const p = aim.at(f); return new THREE.Vector3(p[0], heightAt(...p), p[1]); }),
    new THREE.Vector3(h.green[0], heightAt(...h.green), h.green[1]), v1.tgt], false, 'centripetal');
  return { posC, tgtC };
}
function flyAt(t) { const e = ease(THREE.MathUtils.clamp(t, 0, 1)); camera.position.copy(fly.posC.getPointAt(e)); rig.T.copy(fly.tgtC.getPointAt(e)); camera.lookAt(rig.T); needsRender = true; }
function startFly() {
  if (!cur) { post({ type: 'flydone' }); return; }
  stopMotion(); fly = { ...flyCurves(cur), s: performance.now(), dur: 6500 }; setBusy(true); needsRender = true;
}

// ---------------------------------------------------------------- standalone UI (hidden in embed)
const title = document.getElementById('title'), sub = document.getElementById('sub');
function selectHole(n, dur = 1400) {
  cur = holeById(n);
  document.querySelectorAll('.holes button').forEach(b => b.classList.toggle('on', +b.dataset.n === (cur ? cur.n : 0)));
  if (cur) { if (title) { title.innerHTML = `Hole ${cur.n}<span class="dot">·</span>Par ${cur.par}`; sub.textContent = `Cleydael · HCP ${cur.hcp}`; } goTo(teeView(cur), dur); }
  else { if (title) { title.textContent = 'Golfclub Cleydael'; sub.textContent = 'Hele baan · kies een hole'; } goTo(overview(), dur); }
  if (!EMBED) try { localStorage.setItem('golfero3d.hole', String(n)); } catch {}
}
if (!EMBED) {
  const holesEl = document.getElementById('holes');
  const mk = (n, label, cls) => { const b = document.createElement('button'); if (cls) b.className = cls; b.textContent = label; b.dataset.n = n; b.onclick = () => selectHole(n); holesEl.appendChild(b); };
  mk(0, 'Baan', 'all'); for (const h of HO.holes) mk(h.n, h.n);
  btn.onclick = () => { if (fly) return; if (!cur) selectHole(1, 0); goTo(teeView(cur), 0); startFly(); };
}

// ---------------------------------------------------------------- messages from the app (embed)
addEventListener('message', (e) => {
  const m = e.data; if (!m || m.golfero3d !== 1) return;
  if (m.type === 'hole') selectHole(+m.hole);
  else if (m.type === 'gps') setGps(m.lat, m.lon);
  else if (m.type === 'recenter') { if (cur) goTo(teeView(cur)); else goTo(overview()); }
  else if (m.type === 'fly') { if (cur) { goTo(teeView(cur), 0); startFly(); } else post({ type: 'flydone' }); }
  else if (m.type === 'pause') setPaused(true);
  else if (m.type === 'resume') setPaused(false);
});

// ---------------------------------------------------------------- loop (render on demand, paused when hidden)
let paused = false, rafId = 0, readySent = false;
function resize() {
  const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.fov = w > h ? 42 : 52;
  const off = Math.min(BOTTOM_UI, h * 0.25);   // lift the optical centre above the bottom buttons
  camera.setViewOffset(w, h + off, 0, off, w, h); camera.updateProjectionMatrix(); needsRender = true;
}
addEventListener('resize', resize); resize();
function setPaused(p) { paused = p; if (!p && !rafId) { needsRender = true; rafId = requestAnimationFrame(frame); } }
document.addEventListener('visibilitychange', () => setPaused(document.hidden));
const stats = { lastMs: 0, calls: 0, tris: 0 };
function frame(now) {
  rafId = 0; if (paused) return;
  if (fly) { const t = (now - fly.s) / fly.dur; flyAt(t); if (t >= 1) { rigFrom(camera.position, rig.T); fly = null; setBusy(false); post({ type: 'flydone' }); if (cur) goTo(teeView(cur)); } }
  else if (anim) {
    const t = Math.min(1, (now - anim.s) / anim.dur), e = ease(t);
    const p = anim.p0.clone().lerp(anim.p1, e), tg = anim.t0.clone().lerp(anim.t1, e);
    p.y += Math.sin(Math.PI * t) * Math.min(220, anim.p0.distanceTo(anim.p1) * 0.25);
    camera.position.copy(p); rig.T.copy(tg); camera.lookAt(rig.T); needsRender = true;
    if (t >= 1) { rigFrom(anim.p1, anim.t1); applyRig(); anim = null; }
  } else if (inertia) {
    const dt = Math.min(50, now - inertia.t); inertia.t = now; const k = Math.exp(-dt / 260);
    rig.T.x += inertia.vx * dt; rig.T.z += inertia.vz * dt; inertia.vx *= k; inertia.vz *= k; applyRig();
    if (Math.hypot(inertia.vx, inertia.vz) < 0.002) inertia = null;
  }
  if (needsRender) {
    updateLOD(); updateFlags();
    const dist = camera.position.distanceTo(rig.T);
    scene.fog.near = 150 + dist * 0.55; scene.fog.far = 700 + dist * 1.45;
    const t0 = performance.now(); renderer.render(scene, camera); stats.lastMs = performance.now() - t0;
    stats.calls = renderer.info.render.calls; stats.tris = renderer.info.render.triangles;
    needsRender = false;
    if (!readySent) { readySent = true; post({ type: 'ready' }); }
  }
  rafId = requestAnimationFrame(frame);
}

let start = parseInt(Q.get('hole') ?? '', 10);
if (!isFinite(start) && !EMBED) { try { start = parseInt(localStorage.getItem('golfero3d.hole') || '1', 10); } catch { start = 1; } }
if (!isFinite(start)) start = 1;
selectHole(start, 0);
if (Q.get('view') === 'green' && cur) goTo(greenView(cur), 0);
if (Q.get('view') === 'fly' && cur) { fly = { ...flyCurves(cur), s: -1e9, dur: 1 }; flyAt(parseFloat(Q.get('t') || '0.45')); fly = null; }
if (Q.get('view') === 'hero') goTo({ pos: new THREE.Vector3(CX + 750, 460, CZ + 700), tgt: new THREE.Vector3(CX - 80, EDGE_H, CZ - 40) }, 0);
// bake the static shadow once with the far (shadow-casting) LODs visible
for (const c of treeCells) for (const m of c.lo) m.visible = true;
renderer.shadowMap.needsUpdate = true;
rafId = requestAnimationFrame(frame);

window.__w = {
  status, stats, rig, get cur() { return cur && cur.n; }, teeInfo: () => HO.holes.map(h => [h.n, teeView(h).info]),
  bench: (n = 20) => { const gl = renderer.getContext(), px = new Uint8Array(4); updateLOD(); renderer.render(scene, camera); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const t0 = performance.now(); for (let i = 0; i < n; i++) { renderer.render(scene, camera); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); }
    return { ms: +((performance.now() - t0) / n).toFixed(2), calls: renderer.info.render.calls, tris: renderer.info.render.triangles, texMB: status.textureMB, tier: status.tier }; },
  cam: () => [camera.position.x, camera.position.y, camera.position.z, rig.T.x, rig.T.z, rig.dist, rig.yaw, rig.pitch].map(v => +v.toFixed(2)),
};
window.__ready = true;
