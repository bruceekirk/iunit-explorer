// Nov 15, 2026: check the v4.3 references of the JS port (addSampleReferences, 'Reference' pooled | film) against the
// Octave v4.3 tables: the per-scan values are taken from keyOutputs.csv, the references recomputed in JavaScript and
// compared column by column. usage: node validate_refs.js dir1/Export_v4 [dir2/Export_v4 ...]
const fs = require('fs'), path = require('path');
require('./iunits-v4.js');
function splitCSV(line) {
  const f = []; let cur = '', q = false;
  for (let k = 0; k < line.length; k++) {
    const c = line[k];
    if (q) { if (c === '"') { if (line[k + 1] === '"') { cur += '"'; k++; } else q = false; } else cur += c; }
    else if (c === '"') q = true; else if (c === ',') { f.push(cur); cur = ''; } else cur += c;
  }
  f.push(cur); return f;
}
const TEXT = new Set(['name', 'folder', 'formulation', 'replicate', 'sample', 'cycle', 'note', 'metaSource', 'mode', 'H0source', 'hSource', 'H0filmSource']);
const CHECK = ['H0_mm', 'nGroupUnc', 'nGroupFilms', 'H0film_mm', 'h_mm', 'relHeight', 'relHeightMax', 'relHeightNominal', 'lambdaInSitu',
  'stretchFree_pct', 'arcRetained', 'arealRetained', 'relHeightFilm', 'arcRetainedFilm', 'arealRetainedFilm', 'hHalfRange_mm'];
const SCHECK = ['H0_mm', 'H0_sd_mm', 'nGroupUnc', 'nGroupFilms', 'H0film_mm', 'H0film_sd_mm', 'arealExcess0film_pct', 'H0apex_mm', 'R_mm',
  'coneSlope0', 'lambdaInSitu', 'stretchFree_pct', 'eq7Cone_pct', 'arcExcess0_pct', 'arealExcess0_pct', 'minRelHeight', 'maxBucklingMode'];
let worstAll = 0, nRows = 0, nBad = 0;
for (const d of process.argv.slice(2)) {
  const L = fs.readFileSync(path.join(d, 'keyOutputs.csv'), 'utf8').replace(/\r/g, '').split('\n').filter(Boolean), H = splitCSV(L[0]);
  const oct = L.slice(1).map((l) => { const f = splitCSV(l), r = {}; H.forEach((h, i) => { r[h] = TEXT.has(h) ? f[i] : (f[i] === '' ? NaN : Number(f[i])); }); return r; });
  const SL = fs.readFileSync(path.join(d, 'samples.csv'), 'utf8').replace(/\r/g, '').split('\n').filter(Boolean), SH = splitCSV(SL[0]);
  const octS = SL.slice(1).map((l) => { const f = splitCSV(l), r = {}; SH.forEach((h, i) => { r[h] = TEXT.has(h) ? f[i] : (f[i] === '' ? NaN : Number(f[i])); }); return r; });
  for (const mode of ['pooled', 'film']) {
    // per-scan values only: strip every reference column, then recompute
    const rows = oct.map((o) => { const r = {}; for (const h of H) if (!CHECK.includes(h) && !['H0source', 'hSource', 'H0filmSource'].includes(h)) r[h] = o[h]; return r; });
    const samples = IU4.addSampleReferences(rows, { Reference: mode });
    let worst = 0, bad = 0;
    rows.forEach((r, i) => {
      const o = oct[i];
      // in 'film' mode the Octave pooled columns are not the target: compare relHeight with relHeightFilm etc.
      const pairs = mode === 'pooled' ? CHECK.map((c) => [c, c]) :
        [['H0_mm', 'H0film_mm'], ['relHeight', 'relHeightFilm'], ['arcRetained', 'arcRetainedFilm'], ['arealRetained', 'arealRetainedFilm'], ['h_mm', 'h_mm'], ['hHalfRange_mm', 'hHalfRange_mm'], ['relHeightFilm', 'relHeightFilm']];
      for (const [cj, co] of pairs) {
        const a = r[cj], e = o[co];
        if (!(a === a) && !(e === e)) continue;
        const rel = Math.abs(a - e) / Math.max(Math.abs(e), 1e-6);
        if (!(rel <= 2e-5)) { bad++; if (bad <= 5) console.log('  ', mode, o.name, cj, 'js', a, 'oct', e); }
        if (rel > worst) worst = rel;
      }
      if (mode === 'pooled' && (r.H0source !== o.H0source || r.hSource !== o.hSource || r.H0filmSource !== o.H0filmSource)) { bad++; console.log('  text', o.name, r.H0source, o.H0source, r.hSource, o.hSource); }
    });
    if (mode === 'pooled') {
      for (const s of samples) {
        const o = octS.find((x) => x.sample === s.sample); if (!o) { console.log('  no sample row', s.sample); continue; }
        for (const c of SCHECK) { const a = s[c], e = o[c]; if (!(a === a) && !(e === e)) continue; const rel = Math.abs(a - e) / Math.max(Math.abs(e), 1e-6); if (!(rel <= 2e-5)) { bad++; console.log('  sample', s.sample, c, a, e); } if (rel > worst) worst = rel; }
      }
    }
    console.log(d, mode, rows.length, 'scans', samples.length, 'samples; worst relative difference', worst.toExponential(1), 'bad', bad);
    worstAll = Math.max(worstAll, worst); nRows += rows.length; nBad += bad;
  }
}
console.log('TOTAL', nRows, 'rows checked in both modes; worst', worstAll.toExponential(1), 'bad', nBad);
