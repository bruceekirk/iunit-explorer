// Build the Explorer's copy of the paper's dataset: one table of every scan (the iunits_v4.3 outputs written
// by Octave, so the numbers are the paper's) and, for every film or simulation series, one compact file with
// what the maps and the profile panel draw (height map, excess-area map, triangles, six diameters), computed
// here by the JavaScript port from the same meshes (it reproduces the Octave outputs to 2e-5).
// usage: node build_dataset.js [outDir]
const fs = require('fs'), path = require('path'), zlib = require('zlib'), vm = require('vm');
vm.runInThisContext(fs.readFileSync(path.join(__dirname, 'node_modules/delaunator/delaunator.min.js'), 'utf8'));
require('./iunits-v4.js');
const OUT = process.argv[2] || path.join(__dirname, 'site/data');
fs.mkdirSync(path.join(OUT, 'films'), { recursive: true });
// Nov 15, 2026: folders from the environment (IUNITS_DATA = the folder with runD/{c6,n110,n145} and sims_rebuild/{square,disk,thick},
// IUNITS_SIM_STL = the folder with the simulation meshes, IUNITS_SIM_TRUTH = true_excess_from_meshes.csv); the tables are the
// v4.3 ones (pooled reference; the simulations rebuilt with 'Rebuild'). ONLY=film1,film2 limits the drawing data to those films.
const DATA = process.env.IUNITS_DATA || '/home/claude/rerun', SIMSTL = process.env.IUNITS_SIM_STL || path.join(DATA, 'sims');
const RUNS = [
  { dir: path.join(DATA, 'runD/c6'), exp: 'Export_v4', group: 'experiments' },
  { dir: path.join(DATA, 'runD/n110'), exp: 'Export_v4', group: 'experiments' },
  { dir: path.join(DATA, 'runD/n145'), exp: 'Export_v4', group: 'experiments' },
  { dir: path.join(DATA, 'sims_rebuild/square'), stl: path.join(SIMSTL, 'square'), exp: 'Export_v4', group: 'simulations', series: 'square sheet' },
  { dir: path.join(DATA, 'sims_rebuild/disk'), stl: path.join(SIMSTL, 'disk'), exp: 'Export_v4', group: 'simulations', series: 'disc sheet' },
  { dir: path.join(DATA, 'sims_rebuild/thick'), stl: path.join(SIMSTL, 'thick'), exp: 'Export_v4', group: 'simulations', series: 'thick sheet' },
];
const SWEEP_ANGLES = [0, 30, 60, 90, 120, 150];
const TRUTH = process.env.IUNITS_SIM_TRUTH || path.join(DATA, 'results/sims/true_excess_from_meshes.csv');

function splitCSV(line) {
  const f = []; let cur = '', q = false;
  for (let k = 0; k < line.length; k++) {
    const c = line[k];
    if (q) { if (c === '"') { if (line[k + 1] === '"') { cur += '"'; k++; } else q = false; } else cur += c; }
    else if (c === '"') q = true; else if (c === ',') { f.push(cur); cur = ''; } else cur += c;
  }
  f.push(cur); return f;
}
function readCSV(p) {
  const L = fs.readFileSync(p, 'utf8').replace(/\r/g, '').split('\n').filter(Boolean), H = splitCSV(L[0]);
  return { head: H, rows: L.slice(1).map((l) => { const f = splitCSV(l), r = {}; H.forEach((h, i) => { r[h] = f[i] === undefined ? '' : f[i]; }); return r; }) };
}
const csvCell = (v) => { const s = v === undefined || v === null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

// true excess of the simulated meshes
const truth = {};
for (const r of readCSV(TRUTH).rows) truth[path.basename(r.file)] = +r.E_exact;

// ---- the table: every scan, Octave outputs
let head = null; const table = [];
for (const run of RUNS) {
  const K = readCSV(path.join(run.dir, run.exp, 'keyOutputs.csv'));
  if (!head) head = K.head;
  for (const r of K.rows) {
    // Nov 15 (b), 2026: the ten files excluded from the analysis (include = 0 in scan_metadata.csv) are not in the Explorer.
    if (run.group === 'experiments' && String(r.include) !== '1') continue;
    r.dataset = run.group; r.series = run.series || '';
    r.trueExcess_pct = run.group === 'simulations' && truth[r.name] !== undefined ? truth[r.name].toFixed(4) : '';
    r._dir = run.stl || run.dir;
    r.film = run.group === 'simulations' ? `sim_${run.series.split(' ')[0]}` : r.sample;
    table.push(r);
  }
}
const cols = ['dataset', 'series', 'film'].concat(head.filter((c) => c !== 'folder')).concat(['trueExcess_pct']);

// ---- compact per-scan drawing data
const q16 = (v, s) => Math.max(-32767, Math.min(32767, Math.round(v * s)));
function encodeScan(r) {
  const b = fs.readFileSync(path.join(r._dir, r.name));
  const mesh = IU4.readSTL(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  const res = IU4.analyzeScan(mesh, {});
  const k = res.key, check = ['bucklingMode', 'arealExcessCore', 'arcExcessCore', 'meanStrain', 'height_mm', 'slideCenter_mm'];
  let worst = 0;
  for (const c of check) { const e = Number(r[c]), a = k[c]; if (e === e && a === a) worst = Math.max(worst, Math.abs(a - e) / Math.max(Math.abs(e), 1e-6)); }
  // height map, 2 x 2 blocks (0.02 units), z / hmax in 255 steps (0 = no data)
  const hm = res.hmap, nx2 = Math.floor(hm.nx / 2), ny2 = Math.floor(hm.ny / 2), hmax = k.height_mm / res.mm;
  const H = new Uint8Array(nx2 * ny2);
  for (let iy = 0; iy < ny2; iy++) for (let ix = 0; ix < nx2; ix++) {
    let s = 0, n = 0;
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) { const v = hm.Zf[(2 * iy + dy) * hm.nx + 2 * ix + dx]; if (v === v) { s += v; n++; } }
    H[iy * nx2 + ix] = n ? 1 + Math.max(0, Math.min(254, Math.round(254 * (s / n) / hmax))) : 0;
  }
  const hx0 = (hm.xc[0] + hm.xc[1]) / 2, hy0 = (hm.yc[0] + hm.yc[1]) / 2, hcs = 2 * (hm.xc[1] - hm.xc[0]);
  // excess-area map, 0.01% steps (65535 = no data)
  const A = res.areal, AZ = new Uint16Array(A.nx * A.ny);
  for (let i = 0; i < AZ.length; i++) { const v = A.Z[i]; AZ[i] = v === v ? Math.max(0, Math.min(65534, Math.round(v * 100))) : 65535; }
  // triangles: sweep, left, right, apex (x 2e4), H (x 4e4), strainPct and arcPct (x 100)
  const n = res.tri.length, TS = new Uint8Array(n), TP = new Int16Array(3 * n), TH = new Uint16Array(n), TV = new Uint16Array(2 * n);
  res.tri.forEach((t, i) => {
    TS[i] = t[0] - 1; TP[3 * i] = q16(t[3], 2e4); TP[3 * i + 1] = q16(t[4], 2e4); TP[3 * i + 2] = q16(t[5], 2e4);
    TH[i] = Math.min(65535, Math.round(t[7] * 4e4));
    TV[2 * i] = t[8] === t[8] ? Math.min(65534, Math.round(t[8] * 100)) : 65535; TV[2 * i + 1] = t[9] === t[9] ? Math.min(65534, Math.round(t[9] * 100)) : 65535;
  });
  // six diameters: bin centers, measured profile (positions and heights), smoothed profile (x 2e4)
  const sw = SWEEP_ANGLES.map((ang) => {
    const s = IU4.sweepOf(res, ang), p = s.prof;
    if (!p) return { ang, n: 0 };
    return { ang, n: p.bc.length, bc0: p.bc[0], pos: Int16Array.from(p.pos, (v) => q16(v, 2e4)), meas: Int16Array.from(p.meas, (v) => q16(v, 2e4)),
      prof: Int16Array.from(p.prof, (v) => q16(v, 2e4)), arc: s.arc, nT: s.T.length };
  });
  const meta = { name: r.name, mm: res.mm, hmax, h: { nx: nx2, ny: ny2, x0: hx0, y0: hy0, cs: hcs },
    a: { nx: A.nx, ny: A.ny, x0: A.xc[0], y0: A.yc[0], cs: A.xc[1] - A.xc[0] }, nTri: n,
    sweeps: sw.map((s) => ({ ang: s.ang, n: s.n, bc0: s.bc0, arc: s.arc, nT: s.nT })) };
  const bufs = [H, AZ, TS, TP, TH, TV]; for (const s of sw) if (s.n) bufs.push(s.pos, s.meas, s.prof);
  return { meta, bufs, worst };
}
function pad4(u8) { const p = (4 - (u8.length % 4)) % 4; return p ? Buffer.concat([u8, Buffer.alloc(p)]) : u8; }

const films = [...new Set(table.map((r) => r.film))];
const index = [];
let worstAll = 0, total = 0;
const only = process.env.ONLY ? new Set(process.env.ONLY.split(',')) : null;
for (const film of films) {
  const rows = table.filter((r) => r.film === film);
  const fname = film.replace(/[^A-Za-z0-9_.-]/g, '_') + '.txt';
  index.push({ film, file: `films/${fname}`, n: rows.length });
  if (only && !only.has(film)) continue;
  const metas = [], parts = [];
  for (const r of rows) {
    let e;
    try { e = encodeScan(r); } catch (err) { console.log('  failed', r.name, err.message); continue; }
    worstAll = Math.max(worstAll, e.worst);
    if (e.worst > 1e-4) console.log('  check', r.name, e.worst.toExponential(1));
    e.meta.bytes = e.bufs.map((x) => x.byteLength);
    metas.push(e.meta);
    for (const x of e.bufs) parts.push(pad4(Buffer.from(x.buffer, x.byteOffset, x.byteLength)));
  }
  const headJ = Buffer.from(JSON.stringify({ film, scans: metas }), 'utf8');
  const all = Buffer.concat([Buffer.from(new Uint32Array([0x4d4c4946, headJ.length]).buffer), pad4(headJ), ...parts]);
  const gz = zlib.gzipSync(all, { level: 9 });
  fs.writeFileSync(path.join(OUT, 'films', fname), gz.toString('base64'));
  total += gz.length * 4 / 3;
  console.log(film, rows.length, 'scans', (gz.length * 4 / 3 / 1e6).toFixed(2), 'MB');
}
// table and index
const lines = [cols.join(',')].concat(table.map((r) => cols.map((c) => csvCell(r[c])).join(',')));
fs.writeFileSync(path.join(OUT, 'scans.csv'), lines.join('\n') + '\n');
fs.writeFileSync(path.join(OUT, 'films.json'), JSON.stringify({ version: 'iunits_v4.3', built: new Date().toISOString().slice(0, 10), sweepAngles: SWEEP_ANGLES, films: index }));
console.log('table', table.length, 'scans; films', films.length, '; drawing data', (total / 1e6).toFixed(1), 'MB; largest difference from Octave', worstAll.toExponential(1));
