(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const N_SWEEPS = 180;
  const BUILTIN = [
    { id: 'paper', label: "The paper's dataset", dataset: true },
    { id: 'thin', file: 'samples/thin.txt', label: 'C6BCnM film, 30 µm, 110°C (11 scans)', mb: 2.9 },
    { id: 'thick', file: 'samples/thick.txt', label: 'C6BCnM stack, 960 µm, 110°C (9 scans)', mb: 1.8 },
    { id: 'simsq', file: 'samples/simsq.txt', label: 'Simulated square sheet (4 states)', mb: 2.0 },
    { id: 'simthick', file: 'samples/simthick.txt', label: 'Simulated thick sheet (3 states)', mb: 0.8 },
  ];
  const SETTINGS = [ // id, option, default, label formatter
    ['pBand', 'BandWidth', 0.02, (v) => v.toFixed(3)],
    ['pBin', 'BinWidth', 0.01, (v) => v.toFixed(3)],
    ['pWin', 'Window', 5, (v) => (v <= 1 ? 'off' : `${v} bins`)],
    ['pSpk', 'SpikeWindow', 7, (v) => (v <= 1 ? 'off' : `${v} bins`)],
    ['pSpkT', 'SpikeThreshold', 4, (v) => `${v.toFixed(1)} MAD`],
    ['pCore', 'CoreRadius', 0.9, (v) => v.toFixed(2)],
    ['pMinH', null, 0, (v) => `${v.toFixed(1)} µm`],
    ['pDustW', 'DustWindow', 15, (v) => `${v} cells`],
    ['pDustT', 'DustThreshold', 4, (v) => `${v.toFixed(1)} MAD`],
    ['pHCell', 'HeightCell', 0.01, (v) => v.toFixed(3)],
    ['pACell', 'ArealCell', 0.05, (v) => v.toFixed(3)],
    ['pTilt', 'MaxFacetTilt', 75, (v) => `${v}°`],
    ['pSlo', null, 0.15, (v) => v.toFixed(2)],
    ['pShi', null, 0.85, (v) => v.toFixed(2)],
  ];

  // ------------------------------------------------------------------ state
  const S = {
    setId: 0, gen: 0, set: null, meta: null, scans: [], current: -1, samples: [],
    full: new Map(), legacyOn: false, view: 'v4', ang: 90,
    ds: null,                                  // the paper's dataset: { rows, index, films: Map, filter }
    mapStyle: 'both', scaleMode: 'fixed', cmap: 'viridis', hNorm: 'mm', showDust: false,
    t0: 0,
  };

  // ------------------------------------------------------------------ formatting
  const f = (v, d) => (Number.isFinite(v) ? v.toFixed(d) : '–');
  const pc = (v, d = 2) => (Number.isFinite(v) ? `${v.toFixed(d)}%` : '–');
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function prettySample(s) { return s ? s.replace(/_NaNC/, '').replace(/_NaNL/, '').replace(/_$/, '').replace(/_/g, ' ') : '–'; }
  function setStatus(t, busy) { const s = $('status'); s.textContent = t; s.classList.toggle('busy', !!busy); }
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

  // ------------------------------------------------------------------ colormaps (anchors from iunits_v4.m)
  const ANCH = {
    viridis: [[0.2670, 0.0049, 0.3294], [0.2823, 0.0950, 0.4173], [0.2788, 0.1755, 0.4834], [0.2590, 0.2515, 0.5247], [0.2297, 0.3224, 0.5457], [0.1994, 0.3876, 0.5546], [0.1727, 0.4488, 0.5579], [0.1490, 0.5081, 0.5573], [0.1276, 0.5669, 0.5506], [0.1206, 0.6258, 0.5335], [0.1579, 0.6838, 0.5017], [0.2461, 0.7389, 0.4520], [0.3692, 0.7889, 0.3829], [0.5160, 0.8312, 0.2943], [0.6785, 0.8637, 0.1895], [0.8456, 0.8873, 0.0997], [0.9932, 0.9062, 0.1439]],
    cividis: [[0.0000, 0.1351, 0.3048], [0.0000, 0.1788, 0.4148], [0.1034, 0.2204, 0.4358], [0.1951, 0.2644, 0.4259], [0.2637, 0.3078, 0.4228], [0.3242, 0.3513, 0.4263], [0.3808, 0.3952, 0.4357], [0.4352, 0.4398, 0.4511], [0.4887, 0.4853, 0.4710], [0.5478, 0.5319, 0.4717], [0.6091, 0.5798, 0.4636], [0.6720, 0.6293, 0.4480], [0.7365, 0.6806, 0.4240], [0.8027, 0.7340, 0.3902], [0.8707, 0.7896, 0.3433], [0.9411, 0.8475, 0.2758], [0.9957, 0.9093, 0.2178]],
    magma: [[0.0015, 0.0005, 0.0139], [0.0396, 0.0311, 0.1335], [0.1131, 0.0655, 0.2768], [0.2117, 0.0620, 0.4186], [0.3167, 0.0717, 0.4854], [0.4147, 0.1104, 0.5047], [0.5128, 0.1482, 0.5076], [0.6136, 0.1818, 0.4985], [0.7164, 0.2150, 0.4753], [0.8169, 0.2559, 0.4365], [0.9043, 0.3196, 0.3881], [0.9609, 0.4183, 0.3596], [0.9867, 0.5356, 0.3822], [0.9961, 0.6537, 0.4462], [0.9969, 0.7696, 0.5349], [0.9924, 0.8843, 0.6401], [0.9871, 0.9914, 0.7495]],
  };
  const LUT = {};
  function lut(name) {
    if (LUT[name]) return LUT[name];
    const out = new Uint8ClampedArray(256 * 3);
    for (let i = 0; i < 256; i++) {
      const t = i / 255; let c;
      if (name === 'jet') { const g = (x) => Math.min(1, Math.max(0, x)); c = [g(1.5 - Math.abs(4 * t - 3)), g(1.5 - Math.abs(4 * t - 2)), g(1.5 - Math.abs(4 * t - 1))]; }
      else { const A = ANCH[name], x = t * (A.length - 1), k = Math.min(A.length - 2, Math.floor(x)), w = x - k; c = [0, 1, 2].map((j) => A[k][j] + (A[k + 1][j] - A[k][j]) * w); }
      out[3 * i] = Math.round(255 * c[0]); out[3 * i + 1] = Math.round(255 * c[1]); out[3 * i + 2] = Math.round(255 * c[2]);
    }
    return (LUT[name] = out);
  }
  function col(name, t) { const L = lut(name), i = 3 * Math.round(255 * Math.min(1, Math.max(0, Number.isFinite(t) ? t : 0))); return [L[i], L[i + 1], L[i + 2]]; }
  const rgb = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

  // ------------------------------------------------------------------ canvas
  function fit(c) {
    const r = c.getBoundingClientRect(), d = window.devicePixelRatio || 1;
    const w = Math.max(10, Math.round(r.width)), h = Math.max(10, Math.round(r.height));
    if (c.width !== Math.round(w * d) || c.height !== Math.round(h * d)) { c.width = Math.round(w * d); c.height = Math.round(h * d); }
    const g = c.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h);
    return { g, w, h, d };
  }
  function niceStep(x) {
    if (!(x > 0)) return 1;
    const e = Math.pow(10, Math.floor(Math.log10(x))), m = x / e;
    return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * e;
  }

  // ------------------------------------------------------------------ analysis engine (a Web Worker, else this page)
  function workerMain() {
    /* runs inside the worker, after the core script */
    const meshes = new Map();
    let triedD = false;
    self.onmessage = (ev) => {
      const m = ev.data;
      if (m.type === 'ping') { self.postMessage({ type: 'pong' }); return; }
      if (m.type === 'mesh') { meshes.set(m.id, m.mesh); return; }
      if (m.type === 'clear') { meshes.clear(); return; }
      try {
        if (m.type === 'parse') {
          const mesh = self.IU4.readSTL(m.buf); meshes.set(m.id, mesh);
          self.postMessage({ type: 'result', job: m.job, out: { nV: mesh.nV, nF: mesh.nF, mm: self.IU4.mmPerUnitOf(mesh) } });
        } else if (m.type === 'analyze') {
          if (m.opts.Legacy && !self.Delaunator && !triedD) { triedD = true; try { importScripts('https://cdn.jsdelivr.net/npm/delaunator@5.0.1/delaunator.min.js'); } catch (e) { /* fill is reported as skipped */ } }
          const mesh = meshes.get(m.id);
          if (!mesh) throw new Error('scan not loaded');
          const out = self.IU4.pack(self.IU4.analyzeScan(mesh, m.opts), m.full);
          self.postMessage({ type: 'result', job: m.job, out }, out.transfer);
        }
      } catch (e) { self.postMessage({ type: 'error', job: m.job, message: String((e && e.message) || e) }); }
    };
  }
  const Engine = (() => {
    let worker = null, mode = 'pending', running = null, seq = 0;
    const local = new Map(), queue = [], pre = [];
    let readyResolve; const ready = new Promise((r) => { readyResolve = r; });
    function start() {
      try {
        const src = $('iu-core').textContent + '\n;(' + workerMain.toString() + ')();\n';
        worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
        const t = setTimeout(() => fallback(), 5000);
        worker.onmessage = (ev) => {
          const m = ev.data;
          if (m.type === 'pong') { clearTimeout(t); if (mode === 'pending') { mode = 'worker'; flushPre(); readyResolve(); } return; }
          if (!running || m.job !== running.job) return;
          const j = running; running = null;
          if (m.type === 'result') j.resolve(m.out); else j.reject(new Error(m.message));
          pump();
        };
        worker.onerror = (e) => {
          e.preventDefault && e.preventDefault();
          clearTimeout(t);
          if (mode === 'pending') fallback();
          else if (running) { const j = running; running = null; j.reject(new Error(e.message || 'analysis failed')); pump(); }
        };
        worker.postMessage({ type: 'ping' });
      } catch (e) { fallback(); }
    }
    function fallback() {
      if (mode !== 'pending') return;
      mode = 'local';
      try { if (worker) worker.terminate(); } catch (e) { /* ignore */ }
      worker = null; flushPre(); readyResolve();
    }
    function flushPre() { for (const [type, a, b] of pre.splice(0)) post(type, a, b); }
    function post(type, id, mesh) {
      if (mode === 'pending') { pre.push([type, id, mesh]); return; }
      if (type === 'clear') { if (worker) worker.postMessage({ type: 'clear' }); local.clear(); return; }
      if (worker) worker.postMessage({ type: 'mesh', id, mesh }, [mesh.P.buffer, mesh.F.buffer]); else local.set(id, mesh);
    }
    function pump() {
      if (running || !queue.length || mode === 'pending') return;
      const j = running = queue.shift();
      if (worker) {
        const msg = { type: j.type, job: j.job, id: j.id, opts: j.opts, full: j.full };
        if (j.type === 'parse') { msg.buf = j.buf; worker.postMessage(msg, [j.buf]); } else worker.postMessage(msg);
        return;
      }
      setTimeout(() => {
        let out, err = null;
        try {
          if (j.type === 'parse') { const mesh = IU4.readSTL(j.buf); local.set(j.id, mesh); out = { nV: mesh.nV, nF: mesh.nF, mm: IU4.mmPerUnitOf(mesh) }; }
          else out = IU4.pack(IU4.analyzeScan(local.get(j.id), j.opts), j.full);
        } catch (e) { err = e; }
        if (running !== j) return;
        running = null;
        if (err) j.reject(err); else j.resolve(out);
        pump();
      }, 0);
    }
    function request(job, front) {
      return new Promise((resolve, reject) => {
        const j = Object.assign({ job: ++seq, resolve, reject }, job);
        if (front) queue.unshift(j); else queue.push(j);
        ready.then(pump);
      });
    }
    function cancel(pred) {
      for (let i = queue.length - 1; i >= 0; i--) if (!pred || pred(queue[i])) { const j = queue.splice(i, 1)[0]; j.reject({ canceled: true }); }
    }
    return { start, addMesh: (id, mesh) => post('mesh', id, mesh), clear: () => { cancel(); post('clear'); }, request, cancel, get mode() { return mode; } };
  })();

  // ------------------------------------------------------------------ settings
  function baseOpts() {
    const o = {};
    for (const [id, key] of SETTINGS) if (key) o[key] = +$(id).value;
    o.SlopeRange = [+$('pSlo').value, +$('pShi').value];
    o.DustFilter = $('pDust').checked;
    o.PatchOverlap = $('pOverlap').value;
    o.MeasureOn = $('pMeasure').value;
    o.HeightAt = $('pHeightAt').value;
    o.Reference = $('pReference').value;
    return o;
  }
  function optsFor(sc, legacy) {
    const o = baseOpts(), um = +$('pMinH').value;
    o.MinHeight = um > 0 && sc.mm > 0 ? (um / 1000) / sc.mm : 0;
    o.Legacy = !!legacy;
    return o;
  }

  // ------------------------------------------------------------------ loading data
  async function gunzip(u8) {
    if (typeof DecompressionStream === 'undefined') throw new Error('this browser cannot unpack the example data; open STL files instead');
    return new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  }
  async function loadBuiltin(id) {
    const b = BUILTIN.find((x) => x.id === id); if (!b) return;
    setStatus(`Loading ${b.label} (${b.mb} MB)…`, true);
    try {
      const r = await fetch(b.file);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const txt = (await r.text()).trim(), bin = atob(txt), u8 = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      const buf = await gunzip(u8), dv = new DataView(buf);
      if (dv.getUint32(0, true) !== 0x53455249) throw new Error('unexpected file format');
      const hl = dv.getUint32(4, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, hl)));
      let o = 8 + hl; const items = [];
      for (const sc of head.scans) {
        const len = dv.getUint32(o, true); o += 4;
        const mesh = IU4.decodeMesh(buf.slice(o, o + len)); o += len;
        items.push({ name: sc.file, mesh, truth: sc.truth, meta: sc.meta });
      }
      newSet({ title: head.title, note: head.note, meta: items.map((x) => x.meta).filter(Boolean), show: head.show, builtin: id }, items);
    } catch (e) {
      setStatus(`Couldn't load the example (${e.message}). Open STL files instead.`, false);
    }
  }
  async function loadFiles(list) {
    const files = [...list], csvs = files.filter((x) => /\.csv$/i.test(x.name)), stls = files.filter((x) => /\.stl$/i.test(x.name));
    let meta = null;
    if (csvs.length) {
      try { meta = IU4.readMetadata(await csvs[0].text()); } catch (e) { setStatus(`Couldn't read ${csvs[0].name}: ${e.message}`, false); return; }
    }
    if (!stls.length) {
      if (meta && S.scans.length) { applyMeta(meta, csvs[0].name); return; }
      setStatus('That selection has no STL files.', false); return;
    }
    $('builtin').value = '';
    const items = stls.map((x) => ({ name: x.name, file: x, truth: null }));
    newSet({ title: stls.length === 1 ? stls[0].name : `${stls.length} scans`, note: `Your files${meta ? ` with ${csvs[0].name}` : ''}. They stay in this browser.`, meta, show: null }, items);
  }
  // ------------------------------------------------------------------ the paper's dataset
  const DS_TEXT = new Set(['name', 'dataset', 'series', 'film', 'formulation', 'replicate', 'sample', 'cycle', 'note', 'metaSource', 'mode', 'H0source', 'hSource']);
  const MAIN_CONDS = ['C6BCnM 110°C', 'CnM 110°C', 'CnM 145°C'];
  const COND_OF = (r) => {
    if (r.dataset === 'simulations') return 'Simulations';
    const c = `${r.formulation} ${r.temperature_C}°C`;
    return MAIN_CONDS.includes(c) ? c : 'Other files (left out)';
  };
  function parseCSV(text) {
    const lines = text.replace(/\r\n?/g, '\n').split('\n').filter((l) => l.length);
    const split = (line) => { const f = []; let cur = '', q = false; for (let k = 0; k < line.length; k++) { const c = line[k]; if (q) { if (c === '"') { if (line[k + 1] === '"') { cur += '"'; k++; } else q = false; } else cur += c; } else if (c === '"') q = true; else if (c === ',') { f.push(cur); cur = ''; } else cur += c; } f.push(cur); return f; };
    const H = split(lines[0]);
    return lines.slice(1).map((l) => { const f = split(l), r = {}; H.forEach((h, i) => { const v = f[i] === undefined ? '' : f[i]; r[h] = DS_TEXT.has(h) ? v : (v === '' ? NaN : Number(v)); }); return r; });
  }
  async function loadDataset() {
    setStatus("Loading the paper's dataset…", true);
    try {
      if (!S.ds) {
        const [csv, idx] = await Promise.all([fetch('data/scans.csv').then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.text(); }),
          fetch('data/films.json').then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })]);
        S.ds = { rows: parseCSV(csv), index: idx, films: new Map(), filter: { cond: 'C6BCnM 110°C', layers: '1', film: '' } };
        buildDatasetFilters();
      }
      $('dsFilter').hidden = false;
      datasetSet();
    } catch (e) {
      setStatus(`Couldn't load the dataset (${e.message}). Choose example data or open STL files instead.`, false);
    }
  }
  function buildDatasetFilters() {
    const rows = S.ds.rows, seen = new Set(rows.map(COND_OF)), conds = MAIN_CONDS.concat(['Simulations', 'Other files (left out)']).filter((c) => seen.has(c));
    $('dsCond').innerHTML = conds.map((c) => `<option>${esc(c)}</option>`).join('') + '<option value="all">All experiments</option>';
    $('dsCond').value = S.ds.filter.cond;
    fillFilmFilters();
  }
  function fillFilmFilters() {
    const F = S.ds.filter, rows = S.ds.rows.filter((r) => F.cond === 'all' ? r.dataset === 'experiments' : COND_OF(r) === F.cond);
    const sim = F.cond === 'Simulations';
    const layers = [...new Set(rows.map((r) => r.layers))].filter(Number.isFinite).sort((a, b) => a - b);
    $('dsLayers').disabled = sim;
    $('dsLayers').innerHTML = '<option value="">All thicknesses</option>' + layers.map((L) => `<option value="${L}">${L * 30} µm (${L} layer${L > 1 ? 's' : ''})</option>`).join('');
    if (sim || !layers.includes(+F.layers)) F.layers = sim ? '' : F.layers && layers.includes(+F.layers) ? F.layers : '';
    $('dsLayers').value = F.layers;
    const films = [...new Set(rows.filter((r) => !F.layers || r.layers === +F.layers).map((r) => r.film))].sort();
    $('dsFilm').innerHTML = `<option value="">All ${sim ? 'series' : 'films'}</option>` + films.map((x) => `<option value="${esc(x)}">${esc(prettySample(x.replace(/^sim_/, '') + (sim ? ' sheet' : '')))}</option>`).join('');
    if (!films.includes(F.film)) F.film = '';
    $('dsFilm').value = F.film;
  }
  function datasetRows() {
    const F = S.ds.filter;
    return S.ds.rows.filter((r) => (F.cond === 'all' ? r.dataset === 'experiments' : COND_OF(r) === F.cond) &&
      (!F.layers || r.layers === +F.layers) && (!F.film || r.film === F.film));
  }
  function datasetSet(showName) {
    S.setId++; S.gen++; S.full.clear(); Engine.clear();
    const rows = datasetRows(), F = S.ds.filter;
    const what = F.film ? prettySample(F.film) : F.cond === 'all' ? 'all experiments' : `${F.cond}${F.layers ? `, ${+F.layers * 30} µm` : ''}`;
    const useFilm = $('pReference').value === 'film';
    let filmLam = {};                             // film reference: lambda of the film's own cone, recomputed (the table carries the pooled one)
    if (useFilm) {
      const all = S.ds.rows.filter((r) => r.dataset === 'experiments').map((r) => Object.assign({}, r));
      const smp = IU4.addSampleReferences(all, { Reference: 'film' });
      for (const x of smp) filmLam[x.sample] = x;
    }
    S.set = { title: what, note: `Octave outputs of iunits_v4.3 at the default settings, ${useFilm ? 'film' : 'pooled'} reference (dataset of ${S.ds.index.built}); ${rows.length} scan${rows.length === 1 ? '' : 's'}`, meta: null, show: null, dataset: true };
    S.meta = null;
    S.scans = rows.map((r, i) => ({ id: `${S.setId}:${i}`, name: r.name, truth: Number.isFinite(r.trueExcess_pct) ? r.trueExcess_pct : null,
      info: { formulation: r.formulation, temperature_C: r.temperature_C, layers: r.layers, thickness_um: r.thickness_um, replicate: r.replicate,
        sample: r.sample, cycle: r.cycle, nominalHeight_mm: r.nominalHeight_mm, uncompressed: r.uncompressed, include: r.include, note: r.note, metaSource: r.metaSource },
      override: {}, key: r, keyGen: S.gen, legacyKey: null, legacyGen: -1, status: 'done', err: '', mm: r.mmPerUnit, nV: r.nPoints, nF: r.nFacets,
      film: r.film, cond: COND_OF(r),
      ref: useFilm
        ? { sample: r.sample || r.film, H0_mm: r.H0film_mm, H0source: r.H0filmSource, relHeight: r.relHeightFilm, relHeightMax: r.height_mm / r.H0film_mm, h_mm: r.h_mm, hSource: r.hSource,
          hHalfRange_mm: r.hHalfRange_mm, relHeightNominal: r.nominalHeight_mm / r.H0film_mm, lambdaInSitu: filmLam[r.sample] ? filmLam[r.sample].lambdaInSitu : NaN,
          stretchFree_pct: filmLam[r.sample] ? filmLam[r.sample].stretchFree_pct : NaN, arcRetained: r.arcRetainedFilm,
          arealRetained: r.arealRetainedFilm, eq7Cone_pct: NaN, arealExcess0_pct: r.arealExcessCore / r.arealRetainedFilm, relHeightFilm: r.relHeightFilm, relHeightPooled: r.relHeight,
          nGroupUnc: r.nGroupUnc, nGroupFilms: r.nGroupFilms, H0film_mm: r.H0film_mm }
        : { sample: r.sample || r.film, H0_mm: r.H0_mm, H0source: r.H0source, relHeight: r.relHeight, relHeightMax: r.relHeightMax, h_mm: r.h_mm, hSource: r.hSource,
          hHalfRange_mm: r.hHalfRange_mm, relHeightNominal: r.relHeightNominal, lambdaInSitu: r.lambdaInSitu, stretchFree_pct: r.stretchFree_pct, arcRetained: r.arcRetained,
          arealRetained: r.arealRetained, eq7Cone_pct: NaN, arealExcess0_pct: r.arealExcessCore / r.arealRetained, relHeightFilm: r.relHeightFilm, relHeightPooled: r.relHeight,
          nGroupUnc: r.nGroupUnc, nGroupFilms: r.nGroupFilms, H0film_mm: r.H0film_mm } }));
    S.samples = [];
    let cur = showName ? S.scans.findIndex((sc) => sc.name === showName) : -1;
    if (cur < 0) {                                // a buckled scan near h/H0 = 0.15 shows the most
      let best = Infinity; S.scans.forEach((sc, i) => { const d = Math.abs(Math.log((sc.ref.relHeight || 1e-3) / 0.15)); if (sc.info.include === 1 && d < best) { best = d; cur = i; } });
    }
    S.current = Math.max(0, cur); S.t0 = performance.now();
    renderAll();
    setStatus(`${S.scans.length} scans from the paper's dataset. Select a scan to load its maps.`, false);
    ensureDatasetFull(S.scans[S.current]);
  }
  async function loadFilm(film) {
    const D = S.ds; if (D.films.has(film)) return D.films.get(film);
    const ent = D.index.films.find((x) => x.film === film); if (!ent) throw new Error('no drawing data for this film');
    const p = (async () => {
      const txt = (await (await fetch('data/' + ent.file)).text()).trim(), bin = atob(txt), u8 = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      const buf = await gunzip(u8), dv = new DataView(buf);
      if (dv.getUint32(0, true) !== 0x4d4c4946) throw new Error('unexpected file format');
      const hl = dv.getUint32(4, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, hl)));
      let o = 8 + hl + ((4 - (hl % 4)) % 4);
      const take = (Ctor, nBytes) => { const a = new Ctor(buf.slice(o, o + nBytes)); o += nBytes + ((4 - (nBytes % 4)) % 4); return a; };
      const out = new Map();
      for (const m of head.scans) {
        const b = m.bytes; let k = 0;
        const d = { meta: m, H: take(Uint8Array, b[k++]), AZ: take(Uint16Array, b[k++]), TS: take(Uint8Array, b[k++]), TP: take(Int16Array, b[k++]),
          TH: take(Uint16Array, b[k++]), TV: take(Uint16Array, b[k++]), sweeps: [] };
        for (const sw of m.sweeps) {
          if (!sw.n) { d.sweeps.push(Object.assign({}, sw)); continue; }
          d.sweeps.push(Object.assign({}, sw, { pos: take(Int16Array, b[k++]), meas: take(Int16Array, b[k++]), prof: take(Int16Array, b[k++]) }));
        }
        out.set(m.name, d);
      }
      return out;
    })();
    D.films.set(film, p);
    try { return await p; } catch (e) { D.films.delete(film); throw e; }
  }
  function buildFull(sc, d) {
    const m = d.meta, opts = Object.assign({}, IU4.DEFAULTS);
    const hx = new Float64Array(m.h.nx), hy = new Float64Array(m.h.ny);
    for (let i = 0; i < m.h.nx; i++) hx[i] = m.h.x0 + i * m.h.cs; for (let i = 0; i < m.h.ny; i++) hy[i] = m.h.y0 + i * m.h.cs;
    const Zf = Float64Array.from(d.H, (v) => (v ? (v - 1) / 254 * m.hmax : NaN));
    const ax = new Float64Array(m.a.nx), ay = new Float64Array(m.a.ny);
    for (let i = 0; i < m.a.nx; i++) ax[i] = m.a.x0 + i * m.a.cs; for (let i = 0; i < m.a.ny; i++) ay[i] = m.a.y0 + i * m.a.cs;
    const AZ = Float64Array.from(d.AZ, (v) => (v === 65535 ? NaN : v / 100));
    const n = m.nTri, T = new Float64Array(10 * n), rows = [];
    for (let i = 0; i < n; i++) {
      const l = d.TP[3 * i] / 2e4, r = d.TP[3 * i + 1] / 2e4, a = d.TP[3 * i + 2] / 2e4, sv = d.TV[2 * i], av = d.TV[2 * i + 1];
      const row = [d.TS[i] + 1, d.TS[i], (l + r) / 2, l, r, a, r - l, d.TH[i] / 4e4, sv === 65535 ? NaN : sv / 100, av === 65535 ? NaN : av / 100];
      for (let c = 0; c < 10; c++) T[10 * i + c] = row[c];
      rows.push(row);
    }
    const P = IU4.patchMap(rows, N_SWEEPS, opts.BinWidth, 1.45, opts.PatchOverlap);
    const dsSweeps = d.sweeps.map((sw) => sw.n ? { ang: sw.ang, arc: sw.arc, bc: Float64Array.from({ length: sw.n }, (_, i) => sw.bc0 + i * opts.BinWidth),
      pos: Float64Array.from(sw.pos, (v) => v / 2e4), meas: Float64Array.from(sw.meas, (v) => v / 2e4), prof: Float64Array.from(sw.prof, (v) => v / 2e4) } : { ang: sw.ang, arc: NaN, bc: null });
    return { key: sc.key, mm: m.mm, opts, tri: T, nTri: n, dsSweeps,
      hmap: { nx: m.h.nx, ny: m.h.ny, xc: hx, yc: hy, Zf, dust: new Uint8Array(m.h.nx * m.h.ny) },
      areal: { nx: m.a.nx, ny: m.a.ny, xc: ax, yc: ay, Z: AZ },
      patch: { value: P.value, NS: P.NS, nr: P.nr, dphi: P.dphi, bw: opts.BinWidth, rEdges: P.rEdges } };
  }
  async function ensureDatasetFull(sc) {
    if (!sc || getFull(sc, 'v4')) return;
    const setId = S.setId;
    try {
      const film = await loadFilm(sc.film), d = film.get(sc.name);
      if (!d) throw new Error('no drawing data for this scan');
      if (S.setId !== setId) return;
      putFull(sc, 'v4', buildFull(sc, d));
    } catch (e) { sc.err = e.message || String(e); }
    if (S.setId === setId && S.scans[S.current] === sc) { renderViews(); renderHead(); }
  }

  function applyMeta(meta, fname) {
    S.meta = meta;
    for (const sc of S.scans) { sc.info = IU4.scanInfo(sc.name, meta); sc.override = {}; }
    updateRefs(); renderAll();
    setStatus(`Sample information from ${fname} applied to ${S.scans.filter((s) => s.info.metaSource === 'metadata').length} of ${S.scans.length} scans.`, false);
  }
  function makeSynth() {
    const shape = $('sShape').value, lam = +$('sLam').value, sp = +$('sSp').value, sh = +$('sSh').value, nz = +$('sNz').value;
    const base = { lambda: lam, spacingMm: sp, sharpness: sh, noiseUm: nz, widthMm: 14.4, n: 241 };
    const truth = (Math.pow(lam, -1.5) - 1) * 100;
    const meta = [{ file: 'synthetic-cone.stl', formulation: 'synthetic', replicate: 'A', uncompressed: '1', include: '1', note: 'ideal cone on a 14.4 mm film' }];
    const items = [{ name: 'synthetic-cone.stl', mesh: IU4.synth(Object.assign({ shape: 'cone' }, base)), truth }];
    if (shape !== 'cone') {
      const nm = `synthetic-${shape}.stl`;
      meta.push({ file: nm, formulation: 'synthetic', replicate: 'A', uncompressed: '0', include: '1', note: `stretch-free ${shape}, ridges ${sp.toFixed(2)} mm apart` });
      items.push({ name: nm, mesh: IU4.synth(Object.assign({ shape }, base)), truth });
    }
    $('builtin').value = '';
    newSet({ title: `Synthetic film, λ = ${lam.toFixed(3)}`, note: `The cone and its buckled surface keep the excess length of a stretch-free cone, ${truth.toFixed(2)}%.`, meta, show: items[items.length - 1].name }, items);
  }
  function mmOfMesh(m) {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let i = 0; i < m.nV; i++) { const x = m.P[3 * i], y = m.P[3 * i + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const span = Math.max(x1 - x0, y1 - y0), us = Math.pow(10, -Math.round(Math.log10(span / 15)));
    return span * us / 2;
  }
  async function newSet(set, items) {
    S.setId++; S.gen++; S.full.clear(); Engine.clear();
    if ($('dsFilter')) $('dsFilter').hidden = true;
    const setId = S.setId;
    S.set = set; S.meta = set.meta;
    S.scans = items.map((it, i) => ({ id: `${setId}:${i}`, name: it.name, truth: it.truth, info: IU4.scanInfo(it.name, S.meta), override: {},
      key: null, keyGen: -1, legacyKey: null, legacyGen: -1, ref: {}, status: 'queued', err: '', mm: it.mesh ? mmOfMesh(it.mesh) : NaN,
      nV: it.mesh ? it.mesh.nV : NaN, nF: it.mesh ? it.mesh.nF : NaN }));
    let cur = 0;
    if (set.show) { const k = S.scans.findIndex((s) => s.name === set.show); if (k >= 0) cur = k; }
    S.current = cur; S.t0 = performance.now();
    renderAll();
    // meshes to the engine (files are read and parsed there)
    const parses = [];
    items.forEach((it, i) => {
      const sc = S.scans[i];
      if (it.mesh) { Engine.addMesh(sc.id, it.mesh); return; }
      parses.push(it.file.arrayBuffer().then((buf) => Engine.request({ type: 'parse', id: sc.id, buf })).then((o) => {
        if (S.setId !== setId) return; sc.nV = o.nV; sc.nF = o.nF; sc.mm = o.mm;
      }).catch((e) => { if (e && e.canceled) return; sc.status = 'error'; sc.err = e.message || String(e); }));
    });
    if (parses.length) { setStatus(`Reading ${parses.length} file${parses.length > 1 ? 's' : ''}…`, true); await Promise.all(parses); if (S.setId !== setId) return; }
    scheduleAll();
  }

  // ------------------------------------------------------------------ scheduling
  const fullKey = (sc, kind) => `${sc.id}|${kind}|${S.gen}`;
  function getFull(sc, kind) { return sc ? S.full.get(fullKey(sc, kind)) || null : null; }
  function putFull(sc, kind, out) {
    const k = fullKey(sc, kind); S.full.delete(k); S.full.set(k, out);
    while (S.full.size > 4) S.full.delete(S.full.keys().next().value);
  }
  function scheduleAll() {
    if (S.set && S.set.dataset) return;
    Engine.cancel((j) => j.type === 'analyze');
    const gen = S.gen, setId = S.setId;
    const order = [S.current];
    S.scans.forEach((sc, i) => { if (i !== S.current && sc.info.uncompressed === 1) order.push(i); });
    S.scans.forEach((sc, i) => { if (!order.includes(i)) order.push(i); });
    for (const i of order) {
      const sc = S.scans[i];
      if (sc.status === 'error' && !Number.isFinite(sc.nV)) continue;
      const needFull = i === S.current && !getFull(sc, 'v4');
      if (sc.keyGen === gen && !needFull) continue;
      sc.status = 'queued';
      runJob(sc, 'v4', i === S.current, gen, setId, false);
    }
    if (S.legacyOn) scheduleLegacy(false);
    updateStatus();
  }
  function scheduleLegacy(front) {
    if (S.set && S.set.dataset) return;
    const sc = S.scans[S.current];
    if (!sc || getFull(sc, 'legacy')) return;
    runJob(sc, 'legacy', true, S.gen, S.setId, front);
  }
  function runJob(sc, kind, full, gen, setId, front) {
    if (kind === 'v4') sc.status = 'queued';
    Engine.request({ type: 'analyze', id: sc.id, opts: optsFor(sc, kind === 'legacy'), full }, front).then((out) => {
      if (S.setId !== setId || S.gen !== gen) return;
      if (kind === 'v4') { sc.key = out.key; sc.keyGen = gen; sc.status = 'done'; sc.err = ''; }
      else { sc.legacyKey = out.key; sc.legacyGen = gen; sc.fillSkipped = out.fillSkipped; }
      if (full) putFull(sc, kind, out);
      if (kind === 'v4') updateRefs();
      const isCur = S.scans[S.current] === sc;
      renderTable(); renderSeries(); renderHead(); renderReadout();
      if (isCur && full && kind === S.view) renderViews(); else if (kind === 'v4') renderHist();
      updateStatus();
    }).catch((e) => {
      if (e && e.canceled) return;
      if (S.setId !== setId || S.gen !== gen) return;
      if (kind === 'v4') { sc.status = 'error'; sc.err = e.message || String(e); }
      renderTable(); updateStatus();
      if (S.scans[S.current] === sc) renderHead();
    });
  }
  function updateStatus() {
    const n = S.scans.length; if (!n) { setStatus('', false); return; }
    const done = S.scans.filter((s) => s.keyGen === S.gen && s.status === 'done').length;
    const bad = S.scans.filter((s) => s.status === 'error').length;
    if (done + bad < n) setStatus(`Analyzing ${Math.min(n, done + bad + 1)} of ${n}…`, true);
    else setStatus(`${done} scan${done === 1 ? '' : 's'} analyzed in ${f((performance.now() - S.t0) / 1000, 1)} s${bad ? ` · ${bad} could not be read` : ''}${Engine.mode === 'local' ? ' (in this page)' : ''}`, false);
  }
  function select(i) {
    if (i === S.current || !S.scans[i]) return;
    S.current = i;
    const sc = S.scans[i];
    renderAll();
    if (S.set && S.set.dataset) { ensureDatasetFull(sc); return; }
    if (!getFull(sc, 'v4') && sc.status !== 'error') runJob(sc, 'v4', true, S.gen, S.setId, true);
    if (S.legacyOn) scheduleLegacy(true);
  }
  let settingsTimer = 0;
  function settingsChanged() {
    clearTimeout(settingsTimer);
    if (S.set && S.set.dataset) { setStatus("The paper's scans were analyzed at the default settings. Open STL files to analyze them with other settings.", false); return; }
    settingsTimer = setTimeout(() => {
      S.gen++; S.t0 = performance.now();
      for (const sc of S.scans) if (sc.status !== 'error') sc.status = 'queued';
      renderTable(); scheduleAll();
    }, 250);
  }

  // ------------------------------------------------------------------ film references (P1-P3)
  function rowOf(sc) {
    const info = Object.assign({}, sc.info, sc.override);
    info.sample = IU4.sampleNameOf ? IU4.sampleNameOf(info) : info.sample;
    return Object.assign({ name: sc.name, folder: '', mode: 'v4' }, info, sc.key);
  }
  function updateRefs() {
    if (S.set && S.set.dataset) return;
    const ok = S.scans.filter((sc) => sc.keyGen === S.gen && sc.key);
    const rows = ok.map(rowOf);
    S.samples = rows.length ? IU4.addSampleReferences(rows, { HeightAt: $('pHeightAt').value, Reference: $('pReference').value }) : [];
    let pooledRel = null;                        // with the film reference chosen, the pooled h/H0 is shown alongside
    if (rows.length && $('pReference').value === 'film') {
      const copy = rows.map((r) => Object.assign({}, r));
      IU4.addSampleReferences(copy, { HeightAt: $('pHeightAt').value, Reference: 'pooled' });
      pooledRel = copy.map((r) => r.relHeight);
    }
    ok.forEach((sc, k) => {
      const r = rows[k];
      sc.ref = { sample: r.sample, H0_mm: r.H0_mm, H0source: r.H0source, relHeight: r.relHeight, relHeightMax: r.relHeightMax, h_mm: r.h_mm, hSource: r.hSource, relHeightNominal: r.relHeightNominal,
        lambdaInSitu: r.lambdaInSitu, stretchFree_pct: r.stretchFree_pct, arcRetained: r.arcRetained, arealRetained: r.arealRetained,
        hHalfRange_mm: r.hHalfRange_mm, relHeightFilm: r.relHeightFilm, relHeightPooled: pooledRel ? pooledRel[k] : r.relHeight, nGroupUnc: r.nGroupUnc, nGroupFilms: r.nGroupFilms, H0film_mm: r.H0film_mm };
      const s = S.samples.find((x) => x.sample === r.sample);
      sc.ref.eq7Cone_pct = s ? s.eq7Cone_pct : NaN; sc.ref.arealExcess0_pct = s ? s.arealExcess0_pct : NaN;
    });
    S.scans.forEach((sc) => { if (!(sc.keyGen === S.gen && sc.key)) sc.ref = {}; });
  }
  const effInfo = (sc) => Object.assign({}, sc.info, sc.override);

  // ------------------------------------------------------------------ render: header and readout
  function renderAll() { renderHead(); renderReadout(); renderViews(); renderSeries(); renderTable(); }
  function renderHead() {
    const sc = S.scans[S.current];
    if (!sc) { $('dsName').textContent = 'No scans loaded'; $('dsNote').textContent = ''; $('chips').innerHTML = ''; return; }
    const inf = effInfo(sc), k = sc.keyGen === S.gen ? sc.key : null;
    $('dsName').textContent = sc.name;
    const film = prettySample(sc.ref.sample || IU4.sampleNameOf(inf));
    const parts = [`Film ${film}`];
    if (S.set && S.set.note) parts.push(S.set.note);
    if (inf.note) parts.push(`Note: ${inf.note}.`);
    $('dsNote').textContent = parts.join(' · ');
    const chips = [];
    if (inf.uncompressed === 1) chips.push('<span class="chip">uncompressed reference</span>');
    if (inf.include !== 1) chips.push('<span class="chip warn">left out of film references</span>');
    if (sc.ref.H0source === 'pooled') chips.push(`<span class="chip">H₀ pooled over ${sc.ref.nGroupUnc} uncompressed scan${sc.ref.nGroupUnc === 1 ? '' : 's'} of ${sc.ref.nGroupFilms} film${sc.ref.nGroupFilms === 1 ? '' : 's'}</span>`);
    if (sc.ref.H0source === 'replicates') chips.push('<span class="chip">H₀ from replicate films</span>');
    if (sc.ref.H0source === 'none') chips.push('<span class="chip warn">no uncompressed scan for this group</span>');
    if (k && k.unitScale !== 1) chips.push(`<span class="chip warn">rescaled ×${k.unitScale} (exported in other units)</span>`);
    if (k && k.dustFrac > 0.05) chips.push(`<span class="chip warn">dust ${f(100 * k.dustFrac, 1)}% of the core</span>`);
    if (sc.status === 'error') chips.push(`<span class="chip warn">${esc(sc.err || 'could not be analyzed')}</span>`);
    if (Number.isFinite(sc.nV)) chips.push(`<span class="chip">${sc.nV.toLocaleString()} points · ${sc.nF.toLocaleString()} facets</span>`);
    if (sc.truth != null) chips.push(`<span class="chip">true excess ${f(sc.truth, 2)}%</span>`);
    $('chips').innerHTML = chips.join('');
  }
  function renderReadout() {
    const sc = S.scans[S.current], grid = $('roGrid');
    if (!sc) { grid.innerHTML = '<p class="empty">Open a scan to see its numbers.</p>'; return; }
    const k = sc.keyGen === S.gen ? sc.key : null, rf = sc.ref || {};
    const lk = S.legacyOn && sc.legacyGen === S.gen ? sc.legacyKey : null, showL = S.legacyOn;
    if (!k) { grid.innerHTML = `<p class="empty">${sc.status === 'error' ? esc(sc.err) : 'Analyzing this scan…'}</p>`; return; }
    const mm = (v) => (Number.isFinite(v) ? `${v.toFixed(3)} mm` : '–');
    const film = (fn) => [fn, () => '–'];
    const both = (fn) => [fn, fn];
    const G = [
      { cap: 'Height and cone', rows: [
        ['Highest point, h<sub>max</sub>', both((x) => mm(x.height_mm))],
        ['Compressed height, h', film(() => (Number.isFinite(rf.h_mm) ? `${rf.h_mm.toFixed(3)} mm` : '–')), 'key'],
        ['h taken as', film(() => (rf.hSource === 'center' ? 'slide at center' : rf.hSource === 'max' ? 'highest point' : '–'))],
        ['Spread of h across the film, ± half slide range', film(() => (rf.hSource === 'center' && Number.isFinite(rf.hHalfRange_mm) ? `± ${rf.hHalfRange_mm.toFixed(3)} mm` : rf.hSource === 'max' ? 'h is an upper bound' : '–'))],
        [rf.H0source === 'pooled' ? 'Reference H₀ (pooled over the group)' : 'Reference H₀ (this film)', film(() => (Number.isFinite(rf.H0_mm) ? `${rf.H0_mm.toFixed(3)} mm` : 'none'))],
        ['h/H₀', film(() => f(rf.relHeight, 3)), 'key'],
        [rf.H0source === 'pooled' ? 'h/H₀ with the film\'s own reference' : 'h/H₀ with the pooled reference', film(() => f(rf.H0source === 'pooled' ? rf.relHeightFilm : rf.relHeightPooled, 3))],
        ['Cone slope fit, −dz/dr (R²)', both((x) => `${f(x.coneSlope, 3)} (${f(x.coneSlopeR2, 2)})`)],
        ['Film contraction, 1 − λ', film(() => pc(100 * (1 - rf.lambdaInSitu), 2))],
        ['Stretch-free excess, λ⁻³ᐟ² − 1', film(() => pc(rf.stretchFree_pct))],
      ] },
      { cap: 'Excess', rows: [
        ['Areal excess ε<sub>A</sub>, core', both((x) => pc(x.arealExcessCore)), 'key'],
        ['Retained, ε<sub>A</sub>/ε<sub>A0</sub>', film(() => f(rf.arealRetained, 3)), 'key'],
        ['Profile excess, mean ± SD', both((x) => `${pc(x.arcExcessCore)} ± ${f(x.arcExcessCoreSD, 2)}`)],
        ['Patch mean ε<sub>I</sub>', both((x) => pc(x.patchMeanStrain))],
        ['Eq. 7 mean ± SD', both((x) => `${pc(x.meanStrain)} ± ${f(x.sdStrain, 2)}`)],
        ['Median ε<sub>I</sub>, core [IQR]', both((x) => `${pc(x.medianStrainCore)} [${f(x.q1StrainCore, 2)}–${f(x.q3StrainCore, 2)}]`)],
      ] },
      { cap: 'Ridges', rows: [
        ['Buckling mode b<sub>m</sub> ± SD', both((x) => `${f(x.bucklingMode, 2)} ± ${f(x.bmSD, 2)}`), 'key'],
        ['Stretch-free prediction, 2H₀/h', film(() => f(2 / rf.relHeight, 1))],
        ['Ridge spacing (median base)', both((x) => mm(x.medianBase_mm))],
        ['Triangles (in the core)', both((x) => `${x.nTriangles.toLocaleString()} (${x.nTrianglesCore.toLocaleString()})`)],
        ['Length-weighted mean ε<sub>I</sub>', both((x) => pc(x.lwMeanStrain))],
        ['Cumulative Σε<sub>I</sub> (R² vs sweep)', both((x) => `${f(x.cumulativeIunits, 0)} (${f(x.Rsq, 3)})`)],
      ] },
      { cap: 'Uniformity and scan quality', rows: [
        ['Patch map CV', both((x) => f(x.patchCV, 3)), 'key'],
        ['Areal map CV', both((x) => f(x.arealMapCV, 3))],
        ['Dust (core cells flagged)', both((x) => pc(100 * x.dustFrac, 2))],
        ['Noise (robust SD)', both((x) => `${f(x.noise_um, 2)} µm`)],
        ['Spikes replaced', both((x) => (Number.isFinite(x.nSpikes) ? x.nSpikes.toLocaleString() : '–'))],
        ['Base tilt · peak offset', both((x) => `${f(x.baseTilt_deg, 2)}° · ${f(x.peakOffset_mm, 2)} mm`)],
        ['Ridge-top plane: tilt · scatter', both((x) => `${f(x.slideTilt_deg, 2)}° · ${f(1000 * x.topScatter_mm, 0)} µm`)],
      ] },
    ];
    if (S.set && S.set.dataset) G.push({ cap: "Paper analyses (Python; SI Sections S10–S12)", rows: [   // Dec 4, 2026: per-scan values of the paper's further analyses
      ['Film outline (convex hull)', film(() => (Number.isFinite(k.hull_mm2) ? `${f(k.hull_mm2, 1)} mm²` : '–'))],
      ['Outline change in the cycle', film(() => (Number.isFinite(k.outlineChange_pct) ? `${k.outlineChange_pct >= 0 ? '+' : ''}${f(k.outlineChange_pct, 2)}%` : '–')), 'key'],
      ['Ring order S (1 = rings)', film(() => f(k.ringOrderS, 3)), 'key'],
      ['Ridge spacing CV (base lengths)', film(() => f(k.baseLengthCV, 3))],
      ['Count CV over the diameters', film(() => f(k.countCV, 3))],
      ['Pressed flat (within 20 µm of the stage)', film(() => (Number.isFinite(k.flattenedFrac20um) ? pc(100 * k.flattenedFrac20um, 1) : '–'))],
      ['Outer/inner ε<sub>I</sub> (0.45–0.9 / < 0.45 units)', film(() => f(k.outerInnerRatio, 3))],
      ['Azimuthal · radial CV of ε<sub>I</sub>', film(() => (Number.isFinite(k.azimuthalCV) ? `${f(k.azimuthalCV, 2)} · ${f(k.radialCV, 2)}` : '–'))],
    ] });
    const refs = [];
    if (sc.truth != null) refs.push(['True excess length (simulation mesh)', pc(sc.truth)]);
    if (Number.isFinite(rf.eq7Cone_pct)) refs.push(['Eq. 7 on the uncompressed V, (π²/16)s²', pc(rf.eq7Cone_pct)]);
    let html = '';
    G.forEach((g, gi) => {
      html += `<section><table class="ro"><caption>${g.cap}</caption>`;
      if (showL) html += '<thead><tr><th scope="col"></th><th scope="col">v4</th><th scope="col">Legacy</th></tr></thead>';
      html += '<tbody>';
      for (const [lab, fns, cls] of g.rows) {
        html += `<tr${cls ? ` class="${cls}"` : ''}><td>${lab}</td><td class="num">${fns[0](k)}</td>`;
        if (showL) html += `<td class="num">${lk ? fns[1](lk) : '…'}</td>`;
        html += '</tr>';
      }
      if (gi === 1) for (const [lab, v] of refs) html += `<tr class="ref"><td>${lab}</td><td class="num"${showL ? ' colspan="2"' : ''}>${v}</td></tr>`;
      html += '</tbody></table></section>';
    });
    if (showL && lk && sc.fillSkipped) html += '<p class="hint">Legacy outlier fill skipped: its triangulation library did not load.</p>';
    grid.classList.toggle('wide', showL);
    grid.innerHTML = html;
  }

  // ------------------------------------------------------------------ render: maps
  const EXT = 1.06;
  const toPx = (x, y, w) => [(x + EXT) / (2 * EXT) * w, (EXT - y) / (2 * EXT) * w];
  const fromPx = (px, py, w) => [px / w * 2 * EXT - EXT, EXT - py / w * 2 * EXT];
  function viewResult() {
    const sc = S.scans[S.current];
    if (!sc) return null;
    if (S.legacyOn && S.view === 'legacy') return getFull(sc, 'legacy');
    return getFull(sc, 'v4');
  }
  function strainScale(r) {
    if (S.scaleMode === 'fixed') return 6;
    const T = r.tri, n = r.nTri, v = [];
    for (let i = 0; i < n; i++) { const s = T[i * 10 + 8]; if (s === s) v.push(s); }
    const a = []; for (const x of r.areal.Z) if (x === x) a.push(x);
    return Math.sqrt(Math.max(1, IU4.localPrctile(v, 98) || 0, IU4.localPrctile(a, 98) || 0));
  }
  function sweepK(r, d) { return r.opts.Legacy ? (N_SWEEPS - d) % N_SWEEPS : d; }
  function drawGridImage(g, w, M, valueAt, colorOf) {
    const { nx, ny, xc, yc } = M, cs = xc.length > 1 ? xc[1] - xc[0] : 0.01;
    const img = new ImageData(nx, ny);
    for (let iy = 0; iy < ny; iy++) for (let ix = 0; ix < nx; ix++) {
      const v = valueAt(iy * nx + ix), o = 4 * ((ny - 1 - iy) * nx + ix);
      const c = colorOf(v, iy * nx + ix);
      if (!c) continue;
      img.data[o] = c[0]; img.data[o + 1] = c[1]; img.data[o + 2] = c[2]; img.data[o + 3] = 255;
    }
    const off = document.createElement('canvas'); off.width = nx; off.height = ny; off.getContext('2d').putImageData(img, 0, 0);
    const [x0, y0] = toPx(xc[0] - cs / 2, yc[ny - 1] + cs / 2, w), [x1, y1] = toPx(xc[nx - 1] + cs / 2, yc[0] - cs / 2, w);
    g.imageSmoothingEnabled = false; g.drawImage(off, x0, y0, x1 - x0, y1 - y0);
  }
  function drawSweepLine(g, w, r) {
    const t = S.ang * Math.PI / 180, a = toPx(-1.02 * Math.cos(t), -1.02 * Math.sin(t), w), b = toPx(1.02 * Math.cos(t), 1.02 * Math.sin(t), w);
    g.save(); g.strokeStyle = css('--mark'); g.lineWidth = 1.4; g.setLineDash([5, 4]);
    g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); g.restore();
  }
  function placeholder(c, text) {
    const { g, w, h } = fit(c);
    g.fillStyle = css('--ink-3'); g.font = `13px ${css('--font-body')}`; g.textAlign = 'center';
    g.fillText(text, w / 2, h / 2); g.textAlign = 'start';
  }
  function renderMaps() {
    const r = viewResult(), sc = S.scans[S.current];
    const style = S.mapStyle;
    $('mNodes').hidden = style === 'patches'; $('mPatches').hidden = style === 'nodes';
    const ids = ['cHeight', 'cNodes', 'cPatches', 'cAreal'];
    if (!r) {
      const msg = !sc ? 'No scan' : sc.status === 'error' ? 'Could not analyze this scan' : 'Analyzing…';
      ids.forEach((id) => { if (!$(id).closest('.map').hidden) placeholder($(id), msg); });
      ['hInfo', 'nInfo', 'pInfo', 'aInfo'].forEach((id) => { $(id).textContent = ''; });
      fit($('hBar')); fit($('sBar'));
      return;
    }
    const vmax = strainScale(r), cm = S.cmap, k = r.key;
    // height
    let c = fit($('cHeight'));
    const hmax = k.height_mm / r.mm, dustCol = (() => { const m = css('--mark'); const t = document.createElement('canvas').getContext('2d'); t.fillStyle = m; t.fillRect(0, 0, 1, 1); return Array.from(t.getImageData(0, 0, 1, 1).data.slice(0, 3)); })();
    drawGridImage(c.g, c.w, r.hmap, (i) => r.hmap.Zf[i], (v, i) => {
      if (S.showDust && r.hmap.dust[i]) return dustCol;
      return v === v ? col('cividis', v / hmax) : null;
    });
    drawSweepLine(c.g, c.w, r);
    const rfh = (sc && sc.ref) || {};
    $('hInfo').textContent = `h = ${f(Number.isFinite(rfh.h_mm) ? rfh.h_mm : k.height_mm, 3)} mm${rfh.hSource === 'center' ? ` (center; max ${f(k.height_mm, 3)})` : ''}${S.showDust ? ` · dust ${f(100 * k.dustFrac, 1)}%` : ''}`;
    // nodes
    const T = r.tri, n = r.nTri;
    if (!$('mNodes').hidden) {
      c = fit($('cNodes'));
      const ord = []; for (let i = 0; i < n; i++) if (T[i * 10 + 8] === T[i * 10 + 8]) ord.push(i);
      ord.sort((a, b) => T[a * 10 + 8] - T[b * 10 + 8]);
      const rad = Math.max(0.9, c.w / 380);
      for (const i of ord) {
        const d = T[i * 10 + 1] * Math.PI / 180, m = T[i * 10 + 2];
        const p = toPx(m * Math.cos(d), m * Math.sin(d), c.w);
        c.g.fillStyle = rgb(col(cm, Math.sqrt(Math.max(0, T[i * 10 + 8])) / vmax));
        c.g.fillRect(p[0] - rad, p[1] - rad, 2 * rad, 2 * rad);
      }
      drawSweepLine(c.g, c.w, r);
      $('nInfo').textContent = `${n.toLocaleString()} triangles · bm ${f(k.bucklingMode, 1)}`;
    }
    // patches (rasterized from the polar grid)
    if (!$('mPatches').hidden) {
      c = fit($('cPatches'));
      const W = Math.round(c.w * c.d), img = new ImageData(W, W), P = r.patch, L = lut(cm);
      for (let py = 0; py < W; py++) for (let px = 0; px < W; px++) {
        const x = (px + 0.5) / W * 2 * EXT - EXT, y = EXT - (py + 0.5) / W * 2 * EXT;
        const rr = Math.sqrt(x * x + y * y), i = Math.floor(rr / P.bw); if (i >= P.nr) continue;
        let phi = Math.atan2(y, x) * 180 / Math.PI; if (phi < 0) phi += 360;
        const j = Math.round(phi / P.dphi) % P.NS, v = P.value[j * P.nr + i];
        if (!(v === v)) continue;
        const t = Math.round(255 * Math.min(1, Math.sqrt(Math.max(0, v)) / vmax)), o = 4 * (py * W + px);
        img.data[o] = L[3 * t]; img.data[o + 1] = L[3 * t + 1]; img.data[o + 2] = L[3 * t + 2]; img.data[o + 3] = 255;
      }
      c.g.setTransform(1, 0, 0, 1, 0, 0); c.g.putImageData(img, 0, 0); c.g.setTransform(c.d, 0, 0, c.d, 0, 0);
      drawSweepLine(c.g, c.w, r);
      $('pInfo').textContent = `mean ${pc(k.patchMeanStrain)} · CV ${f(k.patchCV, 2)}`;
    }
    // areal excess
    c = fit($('cAreal'));
    drawGridImage(c.g, c.w, r.areal, (i) => r.areal.Z[i], (v) => (v === v ? col(cm, Math.sqrt(Math.max(0, v)) / vmax) : null));
    drawSweepLine(c.g, c.w, r);
    $('aInfo').textContent = `core ${pc(k.arealExcessCore)} · CV ${f(k.arealMapCV, 2)}`;
    drawBars(r, vmax);
  }
  function drawBars(r, vmax) {
    const ink2 = css('--ink-2'), font = `11.5px ${css('--font-data')}`;
    // height bar
    let c = fit($('hBar')); const W = c.w, x0 = 4, x1 = W - 10, bh = 10;
    for (let x = Math.floor(x0); x < x1; x++) { c.g.fillStyle = rgb(col('cividis', (x - x0) / (x1 - x0))); c.g.fillRect(x, 2, 1, bh); }
    c.g.fillStyle = ink2; c.g.font = font;
    const hm = r.key.height_mm;
    if (S.hNorm === 'rel') { for (const t of [0, 0.5, 1]) label(c.g, x0 + t * (x1 - x0), t === 0 ? '0' : f(t, 1), bh); c.g.fillText('height, z/h', x0, 39); }
    else { const st = niceStep(hm / 4), dg = st >= 1 ? 0 : Math.ceil(-Math.log10(st) - 1e-9); for (let v = 0; v <= hm + 1e-9; v += st) label(c.g, x0 + v / hm * (x1 - x0), v === 0 ? '0' : f(v, dg), bh); c.g.fillText('height (mm)', x0, 39); }
    // strain bar
    c = fit($('sBar')); const Ws = c.w, s0 = 4, s1 = Ws - 12, L = lut(S.cmap);
    for (let x = Math.floor(s0); x < s1; x++) { const t = Math.round(255 * (x - s0) / (s1 - s0)); c.g.fillStyle = `rgb(${L[3 * t]},${L[3 * t + 1]},${L[3 * t + 2]})`; c.g.fillRect(x, 2, 1, bh); }
    c.g.fillStyle = ink2; c.g.font = font;
    const ticks = [0, 1, 4, 9, 16, 25, 36, 49, 64, 100, 144].filter((v) => Math.sqrt(v) <= vmax + 1e-9);
    for (const v of ticks) label(c.g, s0 + Math.sqrt(v) / vmax * (s1 - s0), String(v), bh);
    c.g.fillText('I-unit or areal excess (%), square-root scale', s0, 39);
    function label(g, x, t, y) { g.fillRect(x - 0.5, y + 2, 1, 3); const tw = g.measureText(t).width; g.fillText(t, Math.min(Math.max(0, x - tw / 2), g.canvas.width / (window.devicePixelRatio || 1) - tw), y + 14); }
  }
  // hover and click on the maps
  function mapProbe(ev, which) {
    const r = viewResult(), tip = $('mapTip'); if (!r) { tip.hidden = true; return null; }
    const cv = ev.currentTarget, rect = cv.getBoundingClientRect(), w = rect.width;
    const [x, y] = fromPx(ev.clientX - rect.left, ev.clientY - rect.top, w);
    const rr = Math.hypot(x, y) * r.mm, lines = [];
    if (which === 'cHeight') {
      const M = r.hmap, ix = Math.floor((x - (M.xc[0] - 0.5 * (M.xc[1] - M.xc[0]))) / (M.xc[1] - M.xc[0])), iy = Math.floor((y - (M.yc[0] - 0.5 * (M.yc[1] - M.yc[0]))) / (M.yc[1] - M.yc[0]));
      if (ix >= 0 && iy >= 0 && ix < M.nx && iy < M.ny) {
        const v = M.Zf[iy * M.nx + ix];
        if (v === v) lines.push(`z ${f(v * r.mm, 3)} mm · z/h ${f(v * r.mm / r.key.height_mm, 2)}`);
        if (M.dust[iy * M.nx + ix]) lines.push('dust cell, left out');
      }
    } else if (which === 'cAreal') {
      const M = r.areal, cs = M.xc[1] - M.xc[0], ix = Math.floor((x - M.xc[0] + cs / 2) / cs), iy = Math.floor((y - M.yc[0] + cs / 2) / cs);
      if (ix >= 0 && iy >= 0 && ix < M.nx && iy < M.ny) { const v = M.Z[iy * M.nx + ix]; if (v === v) lines.push(`ε_A ${pc(v)}`); }
    } else {
      const P = r.patch, i = Math.floor(Math.hypot(x, y) / P.bw);
      let phi = Math.atan2(y, x) * 180 / Math.PI; if (phi < 0) phi += 360;
      const j = Math.round(phi / P.dphi) % P.NS;
      if (i < P.nr) { const v = P.value[j * P.nr + i]; if (v === v) lines.push(`patch ε_I ${pc(v)}`); }
      if (which === 'cNodes') {
        let best = -1, bd = 1e9; const T = r.tri;
        for (let t = 0; t < r.nTri; t++) {
          const d = T[t * 10 + 1] * Math.PI / 180, m = T[t * 10 + 2], dx = m * Math.cos(d) - x, dy = m * Math.sin(d) - y, dd = dx * dx + dy * dy;
          if (dd < bd) { bd = dd; best = t; }
        }
        if (best >= 0 && Math.sqrt(bd) / (2 * EXT) * w < 7) { const b = best * 10; lines.unshift(`node ε_I ${pc(T[b + 8])} · L ${f(T[b + 6] * r.mm, 2)} mm`); }
      }
    }
    lines.push(`r ${f(rr, 2)} mm`);
    const host = $('maps').getBoundingClientRect(), pr = cv.closest('.panel').getBoundingClientRect();
    tip.innerHTML = lines.map(esc).join('<br>').replace(/ε_I/g, 'ε<sub>I</sub>').replace(/ε_A/g, 'ε<sub>A</sub>');
    tip.style.left = `${ev.clientX - pr.left}px`; tip.style.top = `${ev.clientY - pr.top}px`; tip.hidden = false;
    void host;
    return [x, y];
  }

  // ------------------------------------------------------------------ render: one diameter
  let profGeom = null;
  // the diameter to draw: recomputed from the scan points (your files) or read from the dataset (six diameters)
  function profileOf(r) {
    if (r.dsSweeps) {
      let best = r.dsSweeps[0];
      for (const sw of r.dsSweeps) { const d = (a) => Math.min(Math.abs(a - S.ang), 180 - Math.abs(a - S.ang)); if (d(sw.ang) < d(best.ang)) best = sw; }
      if (!best.bc) return null;
      const T = [];
      for (let i = 0; i < r.nTri; i++) if (r.tri[10 * i] === best.ang + 1) T.push(Array.from(r.tri.subarray(10 * i + 2, 10 * i + 10)));
      return { ang: best.ang, bc: best.bc, smooth: best.prof, pos: best.pos, meas: best.meas, T, arc: best.arc, s: null, z: null, stored: true };
    }
    const sw = IU4.sweepOf({ pts: r.pts, opts: r.opts, grid: r.grid }, sweepK(r, S.ang));
    if (!sw.prof) return null;
    const p = sw.prof;
    return { ang: S.ang, bc: p.bc, smooth: p.prof, pos: p.pos || p.bc, meas: p.meas || p.prof, T: sw.T, arc: sw.arc, s: sw.s, z: sw.z,
      legacy: !!r.opts.Legacy, measuredRaw: p.pos !== p.bc };
  }
  function renderProfile() {
    const r = viewResult(), c = fit($('profile')), g = c.g, W = c.w, Hh = c.h;
    $('angO').textContent = `${S.ang}°`;
    const ink = css('--ink'), ink2 = css('--ink-2'), ink3 = css('--ink-3'), rule = css('--rule');
    g.font = `12px ${css('--font-data')}`;
    if (!r) { g.fillStyle = ink3; g.fillText(S.set && S.set.dataset ? 'Loading this scan…' : 'Analyzing…', 12, 24); profGeom = null; $('pNote').textContent = ''; $('profLegend').innerHTML = ''; return; }
    const P = profileOf(r);
    if (!P) { g.fillStyle = ink3; g.fillText('Too few points on this diameter.', 12, 24); profGeom = null; return; }
    if (P.stored) $('angO').textContent = `${P.ang}° (stored)`;
    const mm = r.mm, bc = P.bc, ps = P.smooth, pos = P.pos, pm = P.meas;
    let zmin = Infinity, zmax = -Infinity;
    if (P.z) for (const v of P.z) { if (v < zmin) zmin = v; if (v > zmax) zmax = v; }
    for (const v of pm) { if (v < zmin) zmin = v; if (v > zmax) zmax = v; }
    zmin = Math.min(zmin, 0); const pad = (zmax - zmin) * 0.06; zmax += pad;
    const L = 52, R = 12, Tm = 10, B = 34;
    const s0 = Math.min(bc[0], -1), s1 = Math.max(bc[bc.length - 1], 1);
    const X = (s) => L + (s - s0) / (s1 - s0) * (W - L - R), Y = (z) => Tm + (1 - (z - zmin) / (zmax - zmin || 1)) * (Hh - Tm - B);
    // grid and axes
    g.strokeStyle = rule; g.lineWidth = 1; g.fillStyle = ink3;
    const zUm = (zmax - zmin) * mm * 1000, stUm = niceStep(zUm / 4);
    for (let v = Math.ceil(zmin * mm * 1000 / stUm) * stUm; v <= zmax * mm * 1000 + 1e-9; v += stUm) {
      const y = Y(v / (mm * 1000)); g.beginPath(); g.moveTo(L, y); g.lineTo(W - R, y); g.stroke();
      g.fillText(Math.abs(v) >= 1000 ? `${f(v / 1000, stUm >= 1000 ? 0 : 1)} mm` : `${f(v, 0)} µm`, 2, y + 4);
    }
    const stMm = niceStep((s1 - s0) * mm / 7);
    for (let v = Math.ceil(s0 * mm / stMm) * stMm; v <= s1 * mm + 1e-9; v += stMm) { const x = X(v / mm); const t = f(v, stMm < 1 ? 1 : 0); g.fillText(t, x - g.measureText(t).width / 2, Hh - 18); }
    g.fillText('mm along the diameter', W - R - g.measureText('mm along the diameter').width, Hh - 3);
    // core limits
    g.save(); g.setLineDash([3, 4]); g.strokeStyle = ink3;
    for (const sgn of [-1, 1]) { const x = X(sgn * r.opts.CoreRadius); g.beginPath(); g.moveTo(x, Tm); g.lineTo(x, Hh - B); g.stroke(); }
    g.restore();
    // triangles, on the measured profile
    const vmax = strainScale(r);
    const near = (sv) => { let lo = 0, hi = pos.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (pos[m] < sv) lo = m; else hi = m; } return Math.abs(pos[lo] - sv) <= Math.abs(pos[hi] - sv) ? lo : hi; };
    const polys = P.T.map((t) => {
      const a = near(t[1]), b = near(t[2]), ap = near(t[3]);
      return { pts: [[X(pos[a]), Y(pm[a])], [X(pos[ap]), Y(pm[ap])], [X(pos[b]), Y(pm[b])]], t, c: col(S.cmap, Math.sqrt(Math.max(0, t[6])) / vmax) };
    });
    for (const q of polys) { g.fillStyle = rgb(q.c, 0.38); g.beginPath(); g.moveTo(...q.pts[0]); g.lineTo(...q.pts[1]); g.lineTo(...q.pts[2]); g.closePath(); g.fill(); }
    // scan points, the smoothed profile (where the ridges are) and the measured profile (what they measure)
    if (P.s) { g.fillStyle = ink3; const stp = Math.max(1, Math.floor(P.s.length / 4000)); for (let i = 0; i < P.s.length; i += stp) g.fillRect(X(P.s[i]) - 0.6, Y(P.z[i]) - 0.6, 1.2, 1.2); }
    const two = !P.legacy && P.measuredRaw !== false;
    if (two) {
      g.save(); g.strokeStyle = ink3; g.globalAlpha = 0.55; g.lineWidth = 3.2; g.lineJoin = 'round'; g.beginPath();
      for (let i = 0; i < bc.length; i++) { const x = X(bc[i]), y = Y(ps[i]); if (i) g.lineTo(x, y); else g.moveTo(x, y); }
      g.stroke(); g.restore();
    }
    g.strokeStyle = ink; g.lineWidth = two ? 1.1 : 1.7; g.beginPath();
    for (let i = 0; i < pos.length; i++) { const x = X(pos[i]), y = Y(pm[i]); if (i) g.lineTo(x, y); else g.moveTo(x, y); }
    g.stroke();
    profGeom = { polys, mm };
    $('profLegend').innerHTML = (P.s ? `<span><i style="background:${ink3}"></i>scan points in the band</span>` : '') +
      (two ? `<span><i class="line" style="border-color:${ink3};border-top-width:3px;opacity:.6"></i>smoothed: finds the ridges</span><span><i class="line" style="border-top-width:1px"></i>binned, unsmoothed: measured</span>`
        : '<span><i class="line"></i>filtered and smoothed</span>') +
      `<span><i style="background:${rgb(col(S.cmap, 0.7), 0.6)};border-radius:2px"></i><span>triangles, colored by ε<sub>I</sub></span></span><span><i class="dash"></i>core</span>`;
    const dir = P.legacy ? `sweep ${sweepK(r, S.ang) + 1} (legacy direction −${sweepK(r, S.ang)}°)` : `sweep ${P.ang + 1}`;
    $('pNote').textContent = `${dir}: ${P.T.length} triangles · profile excess inside the core ${pc(P.arc)}.${P.stored ? ' The dataset keeps six diameters per scan (0°, 30°, … 150°); open the STL file to see any other.' : ''} Hover a triangle for its numbers.`;
  }
  function onProfileMove(ev) {
    const tip = $('profTip');
    if (!profGeom) { tip.hidden = true; return; }
    const rect = $('profile').getBoundingClientRect(), x = ev.clientX - rect.left, y = ev.clientY - rect.top;
    let best = null;
    for (const q of profGeom.polys) { const xs = q.pts.map((pt) => pt[0]); if (x >= Math.min(...xs) && x <= Math.max(...xs) && (!best || q.t[4] < best.t[4])) best = q; }
    if (!best) { tip.hidden = true; return; }
    const t = best.t, mm = profGeom.mm;
    tip.innerHTML = `L ${f(t[4] * mm, 3)} mm · H ${f(t[5] * mm * 1000, 1)} µm<br>ε<sub>I</sub> ${pc(t[6])} · arc ${pc(t[7])}`;
    tip.style.left = `${Math.min(rect.width - 80, Math.max(80, x))}px`; tip.style.top = `${y}px`; tip.hidden = false;
  }

  // ------------------------------------------------------------------ render: histogram
  function renderHist() {
    const r = viewResult(), c = fit($('hist')), g = c.g, W = c.w, H = c.h, sc = S.scans[S.current];
    const ink2 = css('--ink-2'), ink3 = css('--ink-3'), rule = css('--rule');
    g.font = `12px ${css('--font-data')}`;
    const legend = $('histLegend');
    if (!r) { g.fillStyle = ink3; g.fillText('Analyzing…', 12, 24); legend.innerHTML = ''; return; }
    const T = r.tri, v = [];
    for (let i = 0; i < r.nTri; i++) { const s = T[i * 10 + 8]; if (s === s && Math.abs(T[i * 10 + 2]) < r.opts.CoreRadius) v.push(s); }
    if (!v.length) { g.fillStyle = ink3; g.fillText('No triangles in the core.', 12, 24); legend.innerHTML = ''; return; }
    const k = r.key, rf = sc.ref || {};
    // measured values (solid, series colors) and references (ink, each with its own dash)
    const lines = [
      { x: k.medianStrainCore, c: css('--s1'), lab: 'median ε<sub>I</sub>', dash: [] },
      { x: k.arcExcessCore, c: css('--s2'), lab: 'profile excess', dash: [] },
      { x: k.arealExcessCore, c: css('--s3'), lab: 'areal excess', dash: [] },
    ];
    if (Number.isFinite(rf.stretchFree_pct)) lines.push({ x: rf.stretchFree_pct, c: ink2, lab: 'stretch-free, film', dash: [5, 3] });
    if (Number.isFinite(rf.eq7Cone_pct)) lines.push({ x: rf.eq7Cone_pct, c: ink2, lab: 'Eq. 7 on the V, film', dash: [1.5, 3] });
    if (sc.truth != null) lines.push({ x: sc.truth, c: ink2, lab: 'true excess', dash: [7, 3, 1.5, 3] });
    let xmax = Math.max(0.5, IU4.localPrctile(v, 97), ...lines.slice(0, 3).map((m) => (Number.isFinite(m.x) ? m.x : 0))) * 1.12;
    for (const q of lines.slice(3)) if (q.x > xmax && q.x <= xmax * 1.6) xmax = q.x * 1.06;
    const nb = 48, bw = xmax / nb, counts = new Array(nb).fill(0); let over = 0;
    for (const x of v) { if (x >= xmax) over++; else counts[Math.min(nb - 1, Math.max(0, Math.floor(x / bw)))]++; }
    const L = 44, R = 14, Tp = 10, B = 26, cmax = Math.max(1, ...counts);
    const X = (x) => L + x / xmax * (W - L - R), Y = (n) => Tp + (1 - n / cmax) * (H - Tp - B);
    g.strokeStyle = rule; g.fillStyle = ink3;
    const ys = niceStep(cmax / 3);
    for (let n = 0; n <= cmax; n += ys) { const y = Y(n); g.beginPath(); g.moveTo(L, y); g.lineTo(W - R, y); g.stroke(); g.fillText(String(n), 2, y + 4); }
    const xs = niceStep(xmax / (W < 500 ? 4 : 6));
    for (let x = 0; x <= xmax + 1e-9; x += xs) { const t = `${f(x, xs < 1 ? 1 : 0)}%`; g.fillText(t, X(x) - g.measureText(t).width / 2, H - 8); }
    g.fillStyle = css('--bar');
    for (let i = 0; i < nb; i++) { if (!counts[i]) continue; const x0 = X(i * bw) + 1, x1 = X((i + 1) * bw) - 1; g.fillRect(x0, Y(counts[i]), Math.max(1, x1 - x0), Y(0) - Y(counts[i])); }
    for (const ln of lines) {
      if (!Number.isFinite(ln.x) || ln.x > xmax) continue;
      const x = X(ln.x);
      g.save(); g.strokeStyle = ln.c; g.lineWidth = ln.dash.length ? 1.4 : 2; g.setLineDash(ln.dash);
      g.beginPath(); g.moveTo(x, Tp); g.lineTo(x, Y(0)); g.stroke(); g.restore();
    }
    if (over) {
      const txt = `${over.toLocaleString()} above ${f(xmax, xmax < 10 ? 1 : 0)}%`, tw = g.measureText(txt).width, x = W - R - tw - 4, y = Tp + 14;
      g.save(); g.globalAlpha = 0.9; g.fillStyle = css('--surface'); g.fillRect(x - 4, y - 12, tw + 8, 16); g.restore();
      g.fillStyle = ink2; g.fillText(txt, x, y);
    }
    const sample = (ln) => `<svg viewBox="0 0 20 8" aria-hidden="true"><line x1="0" y1="4" x2="20" y2="4" stroke="${ln.c}" stroke-width="${ln.dash.length ? 1.6 : 2.4}" stroke-dasharray="${ln.dash.join(' ')}"/></svg>`;
    legend.innerHTML = `<span><i style="background:${css('--bar')};border-radius:2px"></i>triangles in the core (${v.length.toLocaleString()})</span>` +
      lines.map((ln) => `<span>${sample(ln)}<span>${ln.lab} <b>${pc(ln.x)}</b>${ln.x > xmax ? ' (off scale)' : ''}</span></span>`).join('');
  }
  function renderViews() { renderMaps(); renderProfile(); renderHist(); }

  // ------------------------------------------------------------------ render: compression series
  let seriesGeom = [];
  function filmColors() {
    if (S.set && S.set.dataset) {                  // the paper's dataset: one color per condition
      const pal = { 'C6BCnM 110°C': css('--s1'), 'CnM 110°C': css('--s2'), 'CnM 145°C': css('--s3') }, m = new Map(), conds = [];
      for (const sc of S.scans) { const k = sc.ref.sample; if (!m.has(k)) m.set(k, pal[sc.cond] || css('--ink-3')); if (!conds.includes(sc.cond)) conds.push(sc.cond); }
      const films = [...m.keys()]; films.conds = conds.map((c) => [c, pal[c] || css('--ink-3')]); return { films, m };
    }
    const films = [...new Set(S.scans.map((sc) => sc.ref.sample || IU4.sampleNameOf(effInfo(sc))))];
    const pal = [css('--s1'), css('--s2'), css('--s3')], m = new Map();
    films.forEach((s, i) => m.set(s, i < 3 ? pal[i] : css('--ink-3')));
    return { films, m };
  }
  function renderSeries() {
    const pts = S.scans.map((sc, i) => ({ sc, i, x: sc.ref.relHeight, bm: sc.keyGen === S.gen && sc.key ? sc.key.bucklingMode : NaN, ret: sc.ref.arealRetained }))
      .filter((p) => Number.isFinite(p.x) && p.x > 0);
    const { films, m } = filmColors();
    const nUnc = S.scans.filter((sc) => effInfo(sc).uncompressed === 1 && effInfo(sc).include === 1).length;
    $('seriesInfo').textContent = S.scans.length ? `${S.scans.length} scan${S.scans.length > 1 ? 's' : ''} · ${films.length} film${films.length > 1 ? 's' : ''} · ${nUnc} uncompressed` : '';
    let leg = films.conds ? films.conds.map(([c, colr]) => `<span><i style="background:${colr}"></i>${esc(c)}</span>`).join('')
      : films.length > 1 ? films.map((s) => `<span><i style="background:${m.get(s)}"></i>${esc(prettySample(s))}</span>`).join('') : '';
    leg += `<span><i style="border:1.5px solid ${css('--ink-2')};background:transparent"></i>uncompressed reference</span><span><i class="dash"></i>b<sub>m</sub> = 2H₀/h, buckling without stretching · ε<sub>A</sub>/ε<sub>A0</sub> = 1</span>`;
    $('seriesLegend').innerHTML = leg;
    seriesGeom = [];
    drawSeries($('chBm'), pts, (p) => p.bm, { log: true, lo: 0.8, hi: 80, ref: (x) => 2 / x, label: 'b_m' }, m);
    drawSeries($('chRet'), pts, (p) => p.ret, { log: false, lo: 0, hi: 1.6, ref: () => 1, label: 'ε_A/ε_A0' }, m);
  }
  function drawSeries(cv, pts, yOf, o, colors) {
    const c = fit(cv), g = c.g, W = c.w, H = c.h;
    const ink2 = css('--ink-2'), ink3 = css('--ink-3'), rule = css('--rule'), surf = css('--surface');
    g.font = `11.5px ${css('--font-data')}`;
    const L = 40, R = 12, T = 10, B = 30;
    const xs = pts.map((p) => p.x);
    const xlo = Math.min(0.01, ...xs.map((x) => x / 1.3)), xhi = Math.max(1.3, ...xs.map((x) => x * 1.1));
    const ys = pts.map(yOf).filter(Number.isFinite);
    let ylo = o.lo, yhi = o.hi;
    if (o.log) { yhi = Math.max(o.hi, ...ys.map((y) => y * 1.3)); ylo = Math.min(o.lo, ...ys.map((y) => y / 1.3)); }
    else yhi = Math.max(o.hi, Math.min(2.2, Math.max(0, ...ys) * 1.08));
    const X = (x) => L + (Math.log(x) - Math.log(xlo)) / (Math.log(xhi) - Math.log(xlo)) * (W - L - R);
    const Y = o.log ? (y) => T + (1 - (Math.log(y) - Math.log(ylo)) / (Math.log(yhi) - Math.log(ylo))) * (H - T - B) : (y) => T + (1 - (y - ylo) / (yhi - ylo)) * (H - T - B);
    g.strokeStyle = rule; g.lineWidth = 1; g.fillStyle = ink3;
    for (const t of [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1]) { if (t < xlo || t > xhi) continue; const x = X(t); g.beginPath(); g.moveTo(x, T); g.lineTo(x, H - B); g.stroke(); const s = String(t); g.fillText(s, x - g.measureText(s).width / 2, H - B + 14); }
    g.fillText('h/H₀', W - R - g.measureText('h/H₀').width, H - 3);
    const yt = o.log ? [1, 2, 5, 10, 20, 50, 100, 200].filter((t) => t >= ylo && t <= yhi) : (() => { const a = []; for (let t = 0; t <= yhi + 1e-9; t += 0.25) a.push(+t.toFixed(2)); return a; })();
    for (const t of yt) { const y = Y(t); g.beginPath(); g.moveTo(L, y); g.lineTo(W - R, y); g.stroke(); const s = String(t); g.fillText(s, L - 6 - g.measureText(s).width, y + 4); }
    // reference line
    g.save(); g.strokeStyle = ink2; g.lineWidth = 1.2; g.setLineDash([5, 4]); g.beginPath();
    let first = true;
    for (let k = 0; k <= 80; k++) {
      const x = Math.exp(Math.log(xlo) + k / 80 * (Math.log(xhi) - Math.log(xlo))), y = o.ref(x);
      if (!(y >= ylo && y <= yhi)) { first = true; continue; }
      if (first) { g.moveTo(X(x), Y(y)); first = false; } else g.lineTo(X(x), Y(y));
    }
    g.stroke(); g.restore();
    if (!pts.length) { g.fillStyle = ink3; g.fillText(S.scans.length ? 'Waiting for the film references…' : 'No scans', L + 8, T + 16); return; }
    const cur = S.scans[S.current];
    const drawn = [];
    for (const p of pts) {
      const y = yOf(p); if (!Number.isFinite(y)) continue;
      const yc = Math.min(yhi, Math.max(ylo, y)), px = X(p.x), py = Y(yc);
      const film = p.sc.ref.sample, color = colors.get(film) || ink3, unc = effInfo(p.sc).uncompressed === 1, inc = effInfo(p.sc).include === 1;
      g.beginPath(); g.arc(px, py, 4.5, 0, 2 * Math.PI);
      if (unc || !inc) { g.fillStyle = surf; g.fill(); g.lineWidth = 2; g.strokeStyle = color; g.stroke(); }
      else { g.fillStyle = color; g.fill(); g.lineWidth = 1.5; g.strokeStyle = surf; g.stroke(); }
      if (y > yhi) { g.fillStyle = color; g.fillRect(px - 4, T - 1, 8, 2); }
      if (p.sc === cur) { g.beginPath(); g.arc(px, py, 8, 0, 2 * Math.PI); g.lineWidth = 1.6; g.strokeStyle = css('--ink'); g.stroke(); }
      drawn.push({ px, py, p, y });
    }
    seriesGeom.push({ cv, drawn, label: o.label });
  }
  function seriesProbe(ev) {
    const cv = ev.currentTarget, rect = cv.getBoundingClientRect(), x = ev.clientX - rect.left, y = ev.clientY - rect.top;
    const geo = seriesGeom.find((s) => s.cv === cv); if (!geo) return null;
    let best = null, bd = 12 * 12;
    for (const d of geo.drawn) { const dd = (d.px - x) ** 2 + (d.py - y) ** 2; if (dd < bd) { bd = dd; best = d; } }
    const tip = $('seriesTip');
    if (!best) { tip.hidden = true; return null; }
    const sc = best.p.sc, k = sc.key || {}, pr = cv.closest('.panel').getBoundingClientRect();
    tip.innerHTML = `${esc(sc.name)}<br>h/H₀ ${f(sc.ref.relHeight, 3)} · b<sub>m</sub> ${f(k.bucklingMode, 1)} · ε<sub>A</sub>/ε<sub>A0</sub> ${f(sc.ref.arealRetained, 2)}`;
    tip.style.left = `${Math.min(pr.width - 140, Math.max(140, ev.clientX - pr.left))}px`; tip.style.top = `${ev.clientY - pr.top}px`; tip.hidden = false;
    return best;
  }

  // ------------------------------------------------------------------ render: scans table
  function renderTable() {
    const tb = $('scanTable');
    if (!S.scans.length) { tb.innerHTML = ''; return; }
    const order = S.scans.map((sc, i) => i).sort((a, b) => {
      const A = S.scans[a], Bs = S.scans[b], sa = A.ref.sample || IU4.sampleNameOf(effInfo(A)), sb = Bs.ref.sample || IU4.sampleNameOf(effInfo(Bs));
      if (sa !== sb) return sa < sb ? -1 : 1;
      const ra = Number.isFinite(A.ref.relHeight) ? A.ref.relHeight : -1, rb = Number.isFinite(Bs.ref.relHeight) ? Bs.ref.relHeight : -1;
      return rb - ra || (A.name < Bs.name ? -1 : 1);
    });
    let h = '<thead><tr><th scope="col">Scan</th><th scope="col">Film</th><th scope="col">Unc.</th><th scope="col">Use</th><th scope="col">h (mm)</th><th scope="col">± (mm)</th><th scope="col">h/H₀</th><th scope="col">b<sub>m</sub></th><th scope="col">2H₀/h</th><th scope="col">ε<sub>A</sub> (%)</th><th scope="col">ε<sub>A</sub>/ε<sub>A0</sub></th><th scope="col">Profile (%)</th><th scope="col">Eq. 7 mean (%)</th><th scope="col">Patch CV</th><th scope="col">S</th><th scope="col">Outline (%)</th><th scope="col"></th></tr></thead><tbody>';
    const ti = $('tableInfo'); if (ti) ti.textContent = `${S.scans.length} scan${S.scans.length === 1 ? '' : 's'}, by film and h/H₀`;
    for (const i of order) {
      const sc = S.scans[i], inf = effInfo(sc), k = sc.keyGen === S.gen ? sc.key : null, rf = sc.ref;
      const st = sc.status === 'error' ? 'error' : !k ? (sc.status === 'queued' ? 'queued' : '…') : '';
      h += `<tr data-i="${i}" tabindex="0"${i === S.current ? ' class="cur" aria-current="true"' : ''}><td class="fn">${esc(sc.name)}</td><td class="txt">${esc(prettySample(rf.sample || IU4.sampleNameOf(inf)))}</td>`;
      h += `<td class="c"><input type="checkbox" data-unc="${i}" aria-label="Uncompressed reference" ${inf.uncompressed === 1 ? 'checked' : ''}></td><td class="c"><input type="checkbox" data-inc="${i}" aria-label="Use in film references" ${inf.include === 1 ? 'checked' : ''}></td>`;
      h += `<td class="num">${k ? f(Number.isFinite(rf.h_mm) ? rf.h_mm : k.height_mm, 3) : ''}</td><td class="num">${rf.hSource === 'center' ? f(rf.hHalfRange_mm, 3) : ''}</td><td class="num">${f(rf.relHeight, 3)}</td><td class="num">${k ? f(k.bucklingMode, 1) : ''}</td><td class="num">${f(2 / rf.relHeight, 1)}</td>`;
      h += `<td class="num">${k ? f(k.arealExcessCore, 2) : ''}</td><td class="num">${f(rf.arealRetained, 2)}</td><td class="num">${k ? f(k.arcExcessCore, 2) : ''}</td><td class="num">${k ? f(k.meanStrain, 2) : ''}</td><td class="num">${k ? f(k.patchCV, 2) : ''}</td><td class="num">${k && Number.isFinite(k.ringOrderS) ? f(k.ringOrderS, 2) : ''}</td><td class="num">${k && Number.isFinite(k.outlineChange_pct) ? (k.outlineChange_pct >= 0 ? '+' : '') + f(k.outlineChange_pct, 1) : ''}</td><td class="st">${st}</td></tr>`;
    }
    tb.innerHTML = h + '</tbody>';
  }

  // ------------------------------------------------------------------ export
  let DL = null;
  function keyRows() {
    return S.scans.filter((sc) => sc.keyGen === S.gen && sc.key).map((sc) => Object.assign(rowOf(sc), sc.ref, { mode: 'v4', folder: '' }));
  }
  function trianglesCSV(r) {
    const T = r.tri, mm = r.mm, L = ['sweep,angle_deg,position,leftX,rightX,apexX,baseL,heightH,baseL_mm,heightH_mm,strainPct,arcPct,nodeX,nodeY'];
    for (let i = 0; i < r.nTri; i++) {
      const b = i * 10, d = T[b + 1] * Math.PI / 180;
      L.push([T[b].toFixed(0), T[b + 1].toFixed(4), T[b + 2].toFixed(6), T[b + 3].toFixed(6), T[b + 4].toFixed(6), T[b + 5].toFixed(6), T[b + 6].toFixed(6), T[b + 7].toFixed(6),
        (T[b + 6] * mm).toFixed(6), (T[b + 7] * mm).toFixed(6), T[b + 8].toFixed(6), T[b + 9].toFixed(6), (T[b + 2] * Math.cos(d)).toFixed(6), (T[b + 2] * Math.sin(d)).toFixed(6)].join(','));
    }
    return L.join('\n') + '\n';
  }
  async function saveFile(name, text) {
    if (!DL) {                                      // outside Claude (for example GitHub Pages): a plain download
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); a.download = name;
      document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000); setStatus(`Saved ${name}`, false); return;
    }
    try { await DL.save({ filename: name, data: text }); setStatus(`Saved ${name}`, false); }
    catch (e) {
      const code = e && e.code;
      if (code === 'declined') setStatus('Save cancelled.', false);
      else if (code === 'rate_limited') setStatus('Another save is still waiting for an answer.', false);
      else { setStatus(`Couldn't save ${name}. Use Copy table as CSV instead.`, false); if (['unavailable', 'not_granted', 'capability_disabled', 'capability_removed'].includes(code)) showSave(false); }
    }
  }
  function showSave(on) { ['saveKey', 'saveSam', 'saveTri'].forEach((id) => { $(id).hidden = !on; }); }
  function copyText(text, done) {
    const fallback = () => {
      const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); done(); } catch (e) { setStatus('Copy failed. Select the scans table instead.', false); }
      ta.remove();
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, fallback); else fallback();
  }

  // ------------------------------------------------------------------ controls
  function bindRange(id, fmt) {
    const el = $(id), out = $(id + 'O');
    const show = () => { if (out) out.textContent = fmt(+el.value); };
    el.addEventListener('input', show); show();
    return el;
  }
  function init() {
    const sel = $('builtin');
    sel.innerHTML = '<option value="">Choose example data…</option>' + BUILTIN.map((b) => `<option value="${b.id}">${esc(b.label)}</option>`).join('');
    sel.addEventListener('change', () => { if (sel.value === 'paper') loadDataset(); else if (sel.value) loadBuiltin(sel.value); });
    $('dsCond').addEventListener('change', () => { S.ds.filter.cond = $('dsCond').value; S.ds.filter.film = ''; fillFilmFilters(); datasetSet(); });
    $('dsLayers').addEventListener('change', () => { S.ds.filter.layers = $('dsLayers').value; S.ds.filter.film = ''; fillFilmFilters(); datasetSet(); });
    $('dsFilm').addEventListener('change', () => { S.ds.filter.film = $('dsFilm').value; datasetSet(); });
    const drop = $('drop'), file = $('file');
    drop.addEventListener('click', () => file.click());
    drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); file.click(); } });
    file.addEventListener('change', () => { if (file.files.length) loadFiles(file.files); file.value = ''; });
    ['dragenter', 'dragover'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
    drop.addEventListener('drop', (e) => { if (e.dataTransfer.files.length) loadFiles(e.dataTransfer.files); });
    bindRange('sLam', (v) => v.toFixed(3)); bindRange('sSp', (v) => `${v.toFixed(2)} mm`); bindRange('sSh', (v) => v.toFixed(2)); bindRange('sNz', (v) => `${v.toFixed(1)} µm`);
    $('sGo').addEventListener('click', makeSynth);
    for (const [id, , , fmt] of SETTINGS) bindRange(id, fmt).addEventListener('input', settingsChanged);
    ['pDust', 'pOverlap', 'pMeasure'].forEach((id) => $(id).addEventListener('change', settingsChanged));
    $('pHeightAt').addEventListener('change', () => { if (S.set && S.set.dataset) { settingsChanged(); return; } updateRefs(); renderAll(); });
    $('pReference').addEventListener('change', () => { if (S.set && S.set.dataset) { const cur = S.scans[S.current]; datasetSet(cur ? cur.name : null); return; } updateRefs(); renderAll(); });
    const drawer = $('drawer'), scrim = $('scrim'), setBtn = $('setBtn');
    const openDrawer = (on) => { drawer.classList.toggle('open', on); drawer.setAttribute('aria-hidden', String(!on)); scrim.hidden = !on; setBtn.setAttribute('aria-expanded', String(on)); if (on) drawer.focus?.(); };
    setBtn.addEventListener('click', () => openDrawer(!drawer.classList.contains('open')));
    $('setClose').addEventListener('click', () => openDrawer(false));
    scrim.addEventListener('click', () => openDrawer(false));
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && drawer.classList.contains('open')) openDrawer(false); });
    $('reset').addEventListener('click', () => {
      for (const [id, , def] of SETTINGS) { $(id).value = def; $(id).dispatchEvent(new Event('input')); }
      $('pDust').checked = true; $('pOverlap').value = 'mean'; $('pMeasure').value = 'raw'; $('pHeightAt').value = 'center'; $('pReference').value = 'pooled'; settingsChanged();
    });
    $('pLegacy').addEventListener('change', () => {
      S.legacyOn = $('pLegacy').checked; $('viewSeg').hidden = !S.legacyOn;
      if (!S.legacyOn) setView('v4'); else scheduleLegacy(true);
      renderReadout();
    });
    const setView = (v) => { S.view = v; $('vV4').setAttribute('aria-pressed', v === 'v4'); $('vLeg').setAttribute('aria-pressed', v === 'legacy'); renderViews(); };
    $('vV4').addEventListener('click', () => setView('v4'));
    $('vLeg').addEventListener('click', () => setView('legacy'));
    $('mapStyle').addEventListener('change', () => { S.mapStyle = $('mapStyle').value; renderMaps(); });
    $('scaleMode').addEventListener('change', () => { S.scaleMode = $('scaleMode').value; renderViews(); });
    $('cmap').addEventListener('change', () => { S.cmap = $('cmap').value; renderViews(); });
    $('hNorm').addEventListener('change', () => { S.hNorm = $('hNorm').value; renderMaps(); });
    $('showDust').addEventListener('change', () => { S.showDust = $('showDust').checked; renderMaps(); });
    $('ang').addEventListener('input', () => { S.ang = +$('ang').value; renderMaps(); renderProfile(); });
    for (const id of ['cHeight', 'cNodes', 'cPatches', 'cAreal']) {
      const cv = $(id);
      cv.addEventListener('mousemove', (ev) => mapProbe(ev, id));
      cv.addEventListener('mouseleave', () => { $('mapTip').hidden = true; });
      cv.addEventListener('click', (ev) => {
        const r = viewResult(); if (!r) return;
        const rect = cv.getBoundingClientRect(), [x, y] = fromPx(ev.clientX - rect.left, ev.clientY - rect.top, rect.width);
        let d = Math.round(Math.atan2(y, x) * 180 / Math.PI); d = ((d % 180) + 180) % 180;
        S.ang = d; $('ang').value = d; renderMaps(); renderProfile();
      });
    }
    $('profile').addEventListener('mousemove', onProfileMove);
    $('profile').addEventListener('mouseleave', () => { $('profTip').hidden = true; });
    for (const id of ['chBm', 'chRet']) {
      const cv = $(id);
      cv.addEventListener('mousemove', (ev) => { cv.style.cursor = seriesProbe(ev) ? 'pointer' : 'default'; });
      cv.addEventListener('mouseleave', () => { $('seriesTip').hidden = true; });
      cv.addEventListener('click', (ev) => { const b = seriesProbe(ev); if (b) select(b.p.i); });
    }
    const tb = $('scanTable');
    tb.addEventListener('click', (ev) => {
      const t = ev.target;
      if (t.matches('input[data-unc]')) { const sc = S.scans[+t.dataset.unc]; sc.override.uncompressed = t.checked ? 1 : 0; updateRefs(); renderAll(); return; }
      if (t.matches('input[data-inc]')) { const sc = S.scans[+t.dataset.inc]; sc.override.include = t.checked ? 1 : 0; updateRefs(); renderAll(); return; }
      const tr = t.closest('tr[data-i]'); if (tr) select(+tr.dataset.i);
    });
    tb.addEventListener('keydown', (ev) => { const tr = ev.target.closest && ev.target.closest('tr[data-i]'); if (tr && (ev.key === 'Enter' || ev.key === ' ') && ev.target === tr) { ev.preventDefault(); select(+tr.dataset.i); } });
    $('copyKey').addEventListener('click', () => {
      const rows = keyRows(); if (!rows.length) { setStatus('Nothing analyzed yet.', false); return; }
      copyText(IU4.toCSV(rows, IU4.KEY_COLS), () => setStatus(`Copied ${rows.length} row${rows.length > 1 ? 's' : ''} of keyOutputs as CSV`, false));
    });
    $('saveKey').addEventListener('click', () => { const rows = keyRows(); if (rows.length) saveFile('keyOutputs.csv', IU4.toCSV(rows, IU4.KEY_COLS)); });
    $('saveSam').addEventListener('click', () => { if (S.samples.length) saveFile('samples.csv', IU4.toCSV(S.samples, IU4.SAMPLE_COLS)); });
    $('saveTri').addEventListener('click', () => {
      const r = viewResult(), sc = S.scans[S.current]; if (!r || !sc) return;
      saveFile(`${sc.name.replace(/\.stl$/i, '')}_triangles${r.opts.Legacy ? '_legacy' : ''}.csv`, trianglesCSV(r));
    });
    (async () => {
      try { DL = window.claude && typeof window.claude.use === 'function' ? await window.claude.use('downloads') : null; } catch (e) { DL = null; }
      showSave(true);
    })();
    let rt = 0;
    new ResizeObserver(() => { clearTimeout(rt); rt = setTimeout(() => { renderViews(); renderSeries(); }, 90); }).observe(document.querySelector('main'));
    const rerender = () => { renderViews(); renderSeries(); renderTable(); };
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', rerender);
    new MutationObserver(rerender).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    Engine.start();
    sel.value = 'paper';
    loadDataset().then(() => { if (!S.set) { sel.value = 'thin'; loadBuiltin('thin'); } });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
