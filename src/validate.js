// Compare the JS port with iunits_v4.m (Octave) on selected scans.
// usage: node validate.js [v4|legacy] file1.stl file2.stl ...   (names resolved in the STL folder)
const fs = require('fs'), path = require('path'), vm = require('vm');
vm.runInThisContext(fs.readFileSync(path.join(__dirname, 'node_modules/delaunator/delaunator.min.js'), 'utf8'));
require('./iunits-v4.js');
const mode = process.argv[2];
const files = process.argv.slice(3);
const SRC = process.env.STL_DIR || '/mnt/user-data/uploads/COMPILED COMPRESSION';
const OCT = (process.env.OCT_DIRS || `/home/claude/rerun/runA/Export_${mode},/home/claude/rerun/runB/Export_${mode}`).split(',');

function splitCSV(line) {
  const f = []; let cur = '', q = false;
  for (let k = 0; k < line.length; k++) {
    const c = line[k];
    if (q) { if (c === '"') { if (line[k + 1] === '"') { cur += '"'; k++; } else q = false; } else cur += c; }
    else if (c === '"') q = true; else if (c === ',') { f.push(cur); cur = ''; } else cur += c;
  }
  f.push(cur); return f;
}
const oct = {};
for (const d of OCT) {
  const p = path.join(d, 'keyOutputs.csv'); if (!fs.existsSync(p)) continue;
  const L = fs.readFileSync(p, 'utf8').split('\n').filter(Boolean), H = splitCSV(L[0]);
  for (const l of L.slice(1)) { const f = splitCSV(l), r = {}; H.forEach((h, i) => { r[h] = f[i]; }); r._dir = d; oct[r.name] = r; }
}
const COLS = IU4.KEY_COLS.slice(IU4.KEY_COLS.indexOf('unitScale'), IU4.KEY_COLS.indexOf('medianBase_mm') + 1);
const worst = {};
let nOK = 0;
for (const f of files) {
  const name = path.basename(f), full = fs.existsSync(f) ? f : path.join(SRC, name);
  const b = fs.readFileSync(full);
  const t0 = Date.now();
  const mesh = IU4.readSTL(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  const t1 = Date.now();
  const r = IU4.analyzeScan(mesh, { Legacy: mode === 'legacy' });
  const t2 = Date.now();
  const o = oct[name];
  if (!o) { console.log(name, 'no Octave row'); continue; }
  const bad = [];
  for (const c of COLS) {
    const a = r.key[c], e = Number(o[c] === '' ? NaN : o[c]);
    if (!(e === e) && !(a === a)) continue;
    const rel = Math.abs(a - e) / Math.max(Math.abs(e), 1e-6);
    // Octave writes 6 significant digits
    const tol = 2e-5;
    if (!(rel <= tol)) bad.push(`${c}: js ${a} oct ${e} (rel ${rel.toExponential(1)})`);
    if (!worst[c] || rel > worst[c][0] || !(rel === rel)) worst[c] = [rel, name];
  }
  // triangles
  const tp = path.join(o._dir, name.replace(/\.stl$/i, ''), 'triangles.csv');
  let triNote = '';
  if (fs.existsSync(tp)) {
    const L = fs.readFileSync(tp, 'utf8').split('\n').filter(Boolean).slice(1);
    let mism = 0;
    const n = Math.min(L.length, r.tri.length);
    for (let i = 0; i < n; i++) {
      const v = L[i].split(',').map(Number);
      if (v[0] !== r.tri[i][0] || Math.abs(v[10] - r.tri[i][8]) > 1e-5 * Math.max(1, Math.abs(v[10])) || Math.abs(v[3] - r.tri[i][3]) > 2e-6) mism++;
    }
    triNote = `tri js ${r.tri.length} oct ${L.length} rowMismatch ${mism}`;
  }
  if (!bad.length) nOK++;
  console.log(`${name}  read ${t1 - t0} ms, analyze ${t2 - t1} ms, ${triNote}${bad.length ? '\n   ' + bad.join('\n   ') : '  all columns match'}`);
}
console.log(`\n${nOK}/${files.length} scans match every column to 2e-5`);
const w = Object.entries(worst).sort((a, b) => b[1][0] - a[1][0]).slice(0, 8);
console.log('largest relative differences:', w.map(([c, [v, n]]) => `${c} ${v.toExponential(1)} (${n})`).join('; '));
