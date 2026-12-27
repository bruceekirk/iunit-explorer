// Build the explorer's sample series (compact meshes + metadata), then check that the
// decoded meshes reproduce the Octave keyOutputs and the P1-P3 references.
const fs = require('fs'), path = require('path'), zlib = require('zlib'), vm = require('vm');
vm.runInThisContext(fs.readFileSync(path.join(__dirname, 'node_modules/delaunator/delaunator.min.js'), 'utf8'));
require('./iunits-v4.js');
const STL = '/mnt/user-data/uploads/COMPILED COMPRESSION/';
const SIM = '/home/claude/rerun/sims/';
function readCSV(p) {
  const L = fs.readFileSync(p, 'utf8').replace(/\r/g, '').split('\n').filter(Boolean);
  const split = (line) => { const f = []; let cur = '', q = false; for (let k = 0; k < line.length; k++) { const c = line[k]; if (q) { if (c === '"') { if (line[k + 1] === '"') { cur += '"'; k++; } else q = false; } else cur += c; } else if (c === '"') q = true; else if (c === ',') { f.push(cur); cur = ''; } else cur += c; } f.push(cur); return f; };
  const H = split(L[0]); return L.slice(1).map((l) => { const f = split(l), r = {}; H.forEach((h, i) => { r[h] = f[i] === undefined ? '' : f[i]; }); return r; });
}
const META = readCSV('/home/claude/rerun/scan_metadata.csv');
const SERIES = [
  { id: 'thin', title: 'C6BCnM film, 30 µm, 110 °C', short: '30 µm film',
    note: 'One single-layer film (C6BCnM_110C_1L_A): its three uncompressed scans and eight compression steps. 30 µm films keep their excess down to h/H₀ ≈ 0.1.',
    dir: STL, meta: META, show: 'CTl-1L-A-1.01compression3-12V.stl',
    files: ['CTl-1L-A-0compression1-12V.stl', 'CTl-1L-A-0compression2-12V.stl', 'CTl-1L-A-0compression3-12V.stl',
      'CTl-1L-A-3.25compression2-12V.stl', 'CTl-1L-A-2.56compression1-12V.stl', 'CTl-1L-A-1.78compression1-12V.stl',
      'CTl-1L-A-1.01compression3-12V.stl', 'CTl-1L-A-1.14compression1-12V.stl', 'CTl-1L-A-0.90compression1-12V.stl',
      'CTl-1L-A-0.18compression2-12v.stl', 'CTl-1L-A-0.29compression2-12V.stl'] },
  { id: 'thick', title: 'C6BCnM stack, 960 µm, 110 °C', short: '960 µm stack',
    note: 'One 32-layer stack (C6BCnM_110C_32L_B): three uncompressed scans and six compression steps. Thick stacks lose half their excess by h/H₀ ≈ 0.4–0.5.',
    dir: STL, meta: META, show: 'CTl-32L-B-2.60compression1-12V-sfc.stl',
    files: ['CTl-32L-B-0compression1-12V-sfc.stl', 'CTl-32L-B-0compression2-12V-sfc.stl', 'CTl-32L-B-0compression3-12V-sfc.stl',
      'CTl-32L-B-5.32compression1-12V-sfc.stl', 'CTl-32L-B-4.18compression2-12V-sfc.stl', 'CTl-32L-B-3.45compression1-12V-sfc.stl',
      'CTl-32L-B-2.60compression1-12V-sfc.stl', 'CTl-32L-B-2.25compression2-12V-sfc.stl', 'CTl-32L-B-1.45compression1-12V-sfc.stl'] },
  { id: 'simsq', title: 'MorphoShell square sheet (simulation)', short: 'Simulated sheet',
    note: 'Four states of a simulated square sheet. The true excess length, measured directly on each simulation mesh, is listed for comparison.',
    dir: SIM + 'square/', meta: readCSV(SIM + 'square/scan_metadata.csv'), show: 'square-type_cone_30.stl',
    files: ['square-type_cone_0.stl', 'square-type_cone_13.stl', 'square-type_cone_30.stl', 'square-type_cone_60.stl'],
    truth: { 'square-type_cone_0.stl': 15.0810, 'square-type_cone_13.stl': 15.88, 'square-type_cone_30.stl': 12.89, 'square-type_cone_60.stl': 8.796 } },
  { id: 'simthick', title: 'MorphoShell thick sheet (simulation)', short: 'Simulated thick sheet',
    note: 'Three states of a thicker simulated sheet: unloaded, tip inverted and highly squashed. True excess from the mesh for comparison.',
    dir: SIM + 'thick/', meta: readCSV(SIM + 'thick/scan_metadata.csv'), show: 'thick_cone_highly_squashed_state.stl',
    files: ['thick_cone_unsquashed_state.stl', 'thick_cone_tip-inverted_state.stl', 'thick_cone_highly_squashed_state.stl'],
    truth: { 'thick_cone_unsquashed_state.stl': 22.509, 'thick_cone_tip-inverted_state.stl': 22.153, 'thick_cone_highly_squashed_state.stl': 11.966 } },
];
// true excess from the simulation summary (exact values)
const SUM = readCSV('/home/claude/sim/py/sim_summary.csv');
for (const s of SERIES) if (s.truth) for (const f of Object.keys(s.truth)) {
  const row = SUM.find((r) => r.file && path.basename(r.file) === f);
  if (row) s.truth[f] = +Number(row.E_exact).toFixed(3);
}
const OCT = {};
for (const p of ['/home/claude/rerun/runA/Export_v4', '/home/claude/rerun/runB/Export_v4', SIM + 'square/Export_v4', SIM + 'thick/Export_v4'])
  for (const r of readCSV(path.join(p, 'keyOutputs.csv'))) OCT[r.name] = r;
const OUT = path.join(__dirname, 'site/samples');
fs.mkdirSync(OUT, { recursive: true });
const CHECK = ['height_mm', 'coneSlope', 'arealExcessCore', 'arcExcessCore', 'meanStrain', 'bucklingMode', 'patchCV', 'H0_mm', 'relHeight', 'lambdaInSitu', 'arealRetained'];
let worst = 0;
for (const s of SERIES) {
  const blobs = [], scans = [], rows = [];
  for (const f of s.files) {
    const b = fs.readFileSync(s.dir + f);
    const mesh = IU4.readSTL(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
    const enc = IU4.encodeMesh(mesh);
    blobs.push(enc);
    const metaRow = s.meta.find((r) => r.file === f);
    scans.push({ file: f, meta: metaRow || null, truth: s.truth ? s.truth[f] : null });
    // check from the decoded mesh
    const dec = IU4.decodeMesh(enc.buffer.slice(0));
    const r = IU4.analyzeScan(dec, {});
    const info = IU4.scanInfo(f, metaRow ? [metaRow] : null);
    rows.push(Object.assign({ name: f }, info, r.key));
  }
  IU4.addSampleReferences(rows);
  for (const r of rows) {
    const o = OCT[r.name];
    const diffs = CHECK.map((c) => { const e = Number(o[c]), a = r[c]; const rel = Math.abs(a - e) / Math.max(Math.abs(e), 1e-9); if (rel > worst && rel === rel) worst = rel; return rel > 2e-5 ? `${c} js ${a} oct ${e}` : null; }).filter(Boolean);
    if (diffs.length) console.log('  ', r.name, diffs.join('; '));
  }
  const head = Buffer.from(JSON.stringify({ id: s.id, title: s.title, short: s.short, note: s.note, show: s.show, scans }), 'utf8');
  const parts = [Buffer.from(new Uint32Array([0x53455249, head.length]).buffer), head];
  for (const e of blobs) { parts.push(Buffer.from(new Uint32Array([e.length]).buffer)); parts.push(Buffer.from(e)); }
  const gz = zlib.gzipSync(Buffer.concat(parts), { level: 9 });
  fs.writeFileSync(path.join(OUT, s.id + '.txt'), gz.toString('base64'));
  console.log(s.id, s.files.length, 'scans', (gz.length / 1e6).toFixed(2), 'MB gz', ((gz.length * 4 / 3) / 1e6).toFixed(2), 'MB base64;', 'H0', rows[0].H0_mm.toFixed(3), 'mm');
}
console.log('largest relative difference from Octave over the checked columns:', worst.toExponential(1));
