/* iunits_v4 in JavaScript: a line-by-line port of iunits_v4.m version 4.3 (steps S1-S9 and P1-P3,
   plus the Legacy option): v4.1 adds the slide plane (S4b) and the compressed height at the film
   center; v4.2 finds the extrema on the smoothed profile and measures the triangles and the arc
   length on the unsmoothed profile, at the mean position of the points in each bin; v4.3 (Nov 2026) refers every
   scan to the pooled reference, the mean of all uncompressed scans of its formulation, temperature and thickness
   ('Reference', 'pooled'; 'film' reproduces v4.2), keeps the film reference alongside (H0film_mm, relHeightFilm,
   arealRetainedFilm) and writes hHalfRange_mm, half the change of the slide height across the central 12 mm.
   Each function carries the name of its MATLAB counterpart.
   Arrays are row-major (index iy * nx + ix) and 0-based; MATLAB is column-major and
   1-based, so loops that depend on order say so. */
(function (root) {
  'use strict';
  const REALMIN = 2.2250738585072014e-308;
  const EPS = 2.220446049250313e-16;

  // ---------------------------------------------------------------- options
  const DEFAULTS = {
    Legacy: false, NumSweeps: 180, BandWidth: 0.02, BinWidth: 0.01, Window: 5, SpikeWindow: 7,
    SpikeThreshold: 4, CoreRadius: 0.9, MinHeight: 0, HeightCell: 0.01, SlopeRange: [0.15, 0.85],
    ArealCell: 0.05, MaxFacetTilt: 75, DustFilter: true, DustWindow: 15, DustThreshold: 4,
    PatchOverlap: 'mean', MeasureOn: 'raw', HeightAt: 'center', SlideBlock: 15, SlideRadius: 0.8,
    SlidePercentile: 98, SlideMaxScatter: 0.03, SlideMinBlocks: 50, SlideMaxRelHeight: 0.3, SlideMaxPeakGap: 0.1,
    Reference: 'pooled',
  };

  // ---------------------------------------------------------------- small helpers
  const mround = (x) => (x < 0 ? -Math.round(-x) : Math.round(x));      // MATLAB round
  const mmod = (a, m) => ((a % m) + m) % m;                              // MATLAB mod, m > 0
  function sortNum(a) { return Float64Array.from(a).sort(); }
  function median(a) {
    const n = a.length; if (!n) return NaN;
    const s = sortNum(a), h = n >> 1;
    return n % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
  }
  function mean(a) { const n = a.length; if (!n) return NaN; let t = 0; for (let i = 0; i < n; i++) t += a[i]; return t / n; }
  function std(a) {
    const n = a.length; if (n < 2) return NaN;
    const m = mean(a); let t = 0; for (let i = 0; i < n; i++) t += (a[i] - m) * (a[i] - m);
    return Math.sqrt(t / (n - 1));
  }
  function localPrctile(a, p) {                      // localPrctile (MATLAB prctile convention)
    const n = a.length; if (!n) return NaN;
    const s = sortNum(a); if (n === 1) return s[0];
    const pk = (k) => 100 * (k + 0.5) / n;          // k 0-based
    if (p <= pk(0)) return s[0];
    if (p >= pk(n - 1)) return s[n - 1];
    // interp1(pk, x, p): find the interval
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (pk(m) <= p) lo = m; else hi = m; }
    const x0 = pk(lo), x1 = pk(hi);
    return s[lo] + (s[hi] - s[lo]) * (p - x0) / (x1 - x0);
  }
  function movWindow(n, k, i) {                     // MATLAB movfun window, 'shrink' ends
    let lo, hi;
    if (k % 2) { lo = i - (k - 1) / 2; hi = i + (k - 1) / 2; } else { lo = i - k / 2; hi = i + k / 2 - 1; }
    return [Math.max(0, lo), Math.min(n - 1, hi)];
  }
  function movmean(a, k) {
    const n = a.length, out = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const [lo, hi] = movWindow(n, k, i); let t = 0;
      for (let j = lo; j <= hi; j++) t += a[j];
      out[i] = t / (hi - lo + 1);
    }
    return out;
  }
  function movmedian(a, k) {
    const n = a.length, out = new Float64Array(n), buf = new Float64Array(k + 1);
    for (let i = 0; i < n; i++) {
      const [lo, hi] = movWindow(n, k, i); let m = 0;
      for (let j = lo; j <= hi; j++) buf[m++] = a[j];
      out[i] = medianOfBuf(buf, m);
    }
    return out;
  }
  // median of buf[0..n) (n >= 1), reordering buf; the two middle values are averaged
  function medianOfBuf(buf, n) {
    const k = (n - 1) >> 1;
    quickselect(buf, 0, n - 1, k);
    const a = buf[k];
    if (n % 2) return a;
    let b = Infinity; for (let i = k + 1; i < n; i++) if (buf[i] < b) b = buf[i];
    return (a + b) / 2;
  }
  function quickselect(a, l, r, k) {
    while (r > l) {
      const pivot = a[(l + r) >> 1];
      let i = l, j = r;
      while (i <= j) {
        while (a[i] < pivot) i++;
        while (a[j] > pivot) j--;
        if (i <= j) { const t = a[i]; a[i] = a[j]; a[j] = t; i++; j--; }
      }
      if (k <= j) r = j; else if (k >= i) l = i; else return;
    }
  }
  // least squares fit of z = c0*x + c1*y + c2 (A \ b for the 3-column system)
  function fitPlane(xs, ys, zs) {
    const n = xs.length;
    let mx = 0, my = 0, mz = 0;
    for (let i = 0; i < n; i++) { mx += xs[i]; my += ys[i]; mz += zs[i]; }
    mx /= n; my /= n; mz /= n;
    let sxx = 0, sxy = 0, syy = 0, sxz = 0, syz = 0;
    for (let i = 0; i < n; i++) {
      const dx = xs[i] - mx, dy = ys[i] - my, dz = zs[i] - mz;
      sxx += dx * dx; sxy += dx * dy; syy += dy * dy; sxz += dx * dz; syz += dy * dz;
    }
    const det = sxx * syy - sxy * sxy;
    const c0 = (sxz * syy - syz * sxy) / det, c1 = (syz * sxx - sxz * sxy) / det;
    return [c0, c1, mz - c0 * mx - c1 * my];
  }
  function fitLine(xs, ys) {            // y = b0 + b1 x
    const n = xs.length; const mx = mean(xs), my = mean(ys);
    let sxy = 0, sxx = 0;
    for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) * (xs[i] - mx); }
    const b1 = sxy / sxx; return [my - b1 * mx, b1];
  }

  // ================================================================ S1. READ AN STL FILE
  // readStl: unique vertices (sorted rows, as unique(V,'rows')) and facets as indices.
  function readSTL(buf) {
    const dv = new DataView(buf);
    const n = buf.byteLength >= 84 ? dv.getUint32(80, true) : 0;
    let V;
    if (n > 0 && buf.byteLength === 84 + 50 * n) {
      V = new Float64Array(n * 9);
      let o = 84, k = 0;
      for (let t = 0; t < n; t++) { o += 12; for (let v = 0; v < 9; v++) { V[k++] = dv.getFloat32(o, true); o += 4; } o += 2; }
    } else {
      const txt = new TextDecoder().decode(new Uint8Array(buf));
      const re = /vertex\s+(\S+)\s+(\S+)\s+(\S+)/g; const arr = []; let m;
      while ((m = re.exec(txt)) !== null) arr.push(+m[1], +m[2], +m[3]);
      if (arr.length < 9) throw new Error('No triangles found. Is this an STL file?');
      V = Float64Array.from(arr.slice(0, arr.length - (arr.length % 9)));
    }
    return uniqueMesh(V);
  }
  function uniqueMesh(V) {
    const nc = V.length / 3, idx = new Uint32Array(nc);
    for (let i = 0; i < nc; i++) idx[i] = i;
    idx.sort((a, b) => (V[3 * a] - V[3 * b]) || (V[3 * a + 1] - V[3 * b + 1]) || (V[3 * a + 2] - V[3 * b + 2]));
    const F = new Uint32Array(nc), P = new Float64Array(nc * 3);
    let nu = 0, px = NaN, py = NaN, pz = NaN;
    for (let k = 0; k < nc; k++) {
      const i = idx[k], x = V[3 * i], y = V[3 * i + 1], z = V[3 * i + 2];
      if (!(x === px && y === py && z === pz)) { P[3 * nu] = x; P[3 * nu + 1] = y; P[3 * nu + 2] = z; nu++; px = x; py = y; pz = z; }
      F[i] = nu - 1;
    }
    return { P: P.slice(0, 3 * nu), F, nV: nu, nF: nc / 3 };
  }

  // ================================================================ S3. LEVELING HELPERS
  const QUAD = [(x, y) => x >= 0 && y >= 0, (x, y) => x < 0 && y >= 0, (x, y) => x < 0 && y < 0, (x, y) => x >= 0 && y < 0];
  function quadrantBase(X, Y, Z, legacy) {      // quadrantMinima (legacy) / quadrantLowest(pts, 2)
    const bx = [], by = [], bz = [];
    for (const q of QUAD) {
      const ids = [];
      for (let i = 0; i < X.length; i++) if (q(X[i], Y[i])) ids.push(i);
      if (!ids.length) continue;
      if (legacy) {
        let best = ids[0];
        for (const i of ids) if (Z[i] < Z[best]) best = i;
        bx.push(X[best]); by.push(Y[best]); bz.push(Z[best]);
      } else {
        const zq = new Float64Array(ids.length); ids.forEach((i, k) => { zq[k] = Z[i]; });
        const thr = localPrctile(zq, 2);
        for (const i of ids) if (Z[i] <= thr) { bx.push(X[i]); by.push(Y[i]); bz.push(Z[i]); }
      }
    }
    return [bx, by, bz];
  }
  function rotationToZ(n, exact) {
    let v0 = n[0], v1 = n[1], v2 = n[2];
    if (exact) { const L = Math.hypot(v0, v1, v2); v0 /= L; v1 /= L; v2 /= L; }
    const v = [v1, -v0, 0];                     // n x z
    const s = Math.hypot(v[0], v[1], v[2]), c = v2;
    if (s < 1e-5) return [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    const vx = [[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]];
    const R = [[1, 0, 0], [0, 1, 0], [0, 0, 1]], f = (1 - c) / (s * s);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      let sq = 0; for (let k = 0; k < 3; k++) sq += vx[i][k] * vx[k][j];
      R[i][j] += vx[i][j] + sq * f;
    }
    return R;
  }
  // legacyOutlierFill: z-score > 2.5 replaced by linear interpolation (Octave griddata)
  function legacyOutlierFill(X, Y, Z) {
    const n = Z.length, m = mean(Z), s = std(Z);
    const out = [], cl = [];
    for (let i = 0; i < n; i++) ((Z[i] - m) / s > 2.5 ? out : cl).push(i);
    if (!out.length) return { n: 0, filled: true };
    if (!root.Delaunator) return { n: out.length, filled: false };   // triangulation library missing
    const zi = scatteredLinear(cl.map((i) => X[i]), cl.map((i) => Y[i]), cl.map((i) => Z[i]), out.map((i) => X[i]), out.map((i) => Y[i]));
    out.forEach((i, k) => { Z[i] = zi[k]; });
    return { n: out.length, filled: true };
  }
  function scatteredLinear(xs, ys, zs, qx, qy) {
    const D = root.Delaunator, coords = new Float64Array(xs.length * 2);
    for (let i = 0; i < xs.length; i++) { coords[2 * i] = xs[i]; coords[2 * i + 1] = ys[i]; }
    const d = new D(coords), T = d.triangles, nt = T.length / 3;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let i = 0; i < xs.length; i++) { if (xs[i] < x0) x0 = xs[i]; if (xs[i] > x1) x1 = xs[i]; if (ys[i] < y0) y0 = ys[i]; if (ys[i] > y1) y1 = ys[i]; }
    const G = 64, cw = (x1 - x0) / G || 1, ch = (y1 - y0) / G || 1, cells = Array.from({ length: G * G }, () => []);
    for (let t = 0; t < nt; t++) {
      const a = T[3 * t], b = T[3 * t + 1], c = T[3 * t + 2];
      const i0 = Math.max(0, Math.floor((Math.min(xs[a], xs[b], xs[c]) - x0) / cw)), i1 = Math.min(G - 1, Math.floor((Math.max(xs[a], xs[b], xs[c]) - x0) / cw));
      const j0 = Math.max(0, Math.floor((Math.min(ys[a], ys[b], ys[c]) - y0) / ch)), j1 = Math.min(G - 1, Math.floor((Math.max(ys[a], ys[b], ys[c]) - y0) / ch));
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) cells[j * G + i].push(t);
    }
    const out = new Float64Array(qx.length).fill(NaN);
    for (let q = 0; q < qx.length; q++) {
      const px = qx[q], py = qy[q], i = Math.floor((px - x0) / cw), j = Math.floor((py - y0) / ch);
      if (i < 0 || j < 0 || i >= G || j >= G) continue;
      for (const t of cells[j * G + i]) {
        const a = T[3 * t], b = T[3 * t + 1], c = T[3 * t + 2];
        const dd = (ys[b] - ys[c]) * (xs[a] - xs[c]) + (xs[c] - xs[b]) * (ys[a] - ys[c]);
        const l1 = ((ys[b] - ys[c]) * (px - xs[c]) + (xs[c] - xs[b]) * (py - ys[c])) / dd;
        const l2 = ((ys[c] - ys[a]) * (px - xs[c]) + (xs[a] - xs[c]) * (py - ys[c])) / dd;
        const l3 = 1 - l1 - l2, e = -1e-12;
        if (l1 >= e && l2 >= e && l3 >= e) { out[q] = l1 * zs[a] + l2 * zs[b] + l3 * zs[c]; break; }
      }
    }
    return out;
  }

  // ================================================================ S4. HEIGHT MAP
  function heightMap(X, Y, Z, cs) {
    const n = X.length;
    let xmin = Infinity, xmax = -Infinity, ymin = Infinity, ymax = -Infinity;
    for (let i = 0; i < n; i++) { if (X[i] < xmin) xmin = X[i]; if (X[i] > xmax) xmax = X[i]; if (Y[i] < ymin) ymin = Y[i]; if (Y[i] > ymax) ymax = Y[i]; }
    const x0 = Math.floor(xmin / cs) * cs, y0 = Math.floor(ymin / cs) * cs;
    const nx = Math.floor((xmax - x0) / cs) + 1, ny = Math.floor((ymax - y0) / cs) + 1;
    const S = new Float64Array(nx * ny), C = new Uint32Array(nx * ny), cell = new Uint32Array(n);
    for (let i = 0; i < n; i++) {
      const ix = Math.min(Math.floor((X[i] - x0) / cs), nx - 1), iy = Math.min(Math.floor((Y[i] - y0) / cs), ny - 1);
      const c = iy * nx + ix; cell[i] = c; S[c] += Z[i]; C[c]++;
    }
    const Zm = new Float64Array(nx * ny);
    for (let c = 0; c < nx * ny; c++) Zm[c] = C[c] ? S[c] / C[c] : NaN;
    const xc = new Float64Array(nx), yc = new Float64Array(ny);
    for (let i = 0; i < nx; i++) xc[i] = x0 + ((i + 1) - 0.5) * cs;
    for (let j = 0; j < ny; j++) yc[j] = y0 + ((j + 1) - 0.5) * cs;
    return { nx, ny, xc, yc, Z: Zm, cell };
  }
  // nanMedianK: w x w median that skips NaN cells; NaN where fewer than minCount hold data.
  // 'only' (optional) limits the work to the cells whose value will be used.
  function nanMedianK(Z, ny, nx, w, minCount, only) {
    const h = (w - 1) >> 1, out = new Float64Array(ny * nx).fill(NaN), buf = new Float64Array(w * w);
    for (let iy = 0; iy < ny; iy++) {
      const ya = Math.max(0, iy - h), yb = Math.min(ny - 1, iy + h);
      for (let ix = 0; ix < nx; ix++) {
        if (only && !only[iy * nx + ix]) continue;
        const xa = Math.max(0, ix - h), xb = Math.min(nx - 1, ix + h);
        let n = 0;
        for (let y = ya; y <= yb; y++) { const row = y * nx; for (let x = xa; x <= xb; x++) { const v = Z[row + x]; if (v === v) buf[n++] = v; } }
        if (n === 0 || n < minCount) continue;
        out[iy * nx + ix] = medianOfBuf(buf, n);
      }
    }
    return out;
  }
  function grow1(D, ny, nx) {             // conv2(D, ones(3), 'same') > 0
    const G = new Uint8Array(ny * nx);
    for (let iy = 0; iy < ny; iy++) for (let ix = 0; ix < nx; ix++) {
      if (!D[iy * nx + ix]) continue;
      for (let y = Math.max(0, iy - 1); y <= Math.min(ny - 1, iy + 1); y++)
        for (let x = Math.max(0, ix - 1); x <= Math.min(nx - 1, ix + 1); x++) G[y * nx + x] = 1;
    }
    return G;
  }
  function dustMask(Z, ny, nx, w, thr) {
    const N = ny * nx, minFill = Math.ceil(w * w / 4);
    const D = new Uint8Array(N);
    for (let pass = 0; pass < 3; pass++) {
      const Zc = Float64Array.from(Z), okZ = new Uint8Array(N);
      for (let i = 0; i < N; i++) { if (D[i]) Zc[i] = NaN; okZ[i] = Zc[i] === Zc[i] ? 1 : 0; }
      const med = nanMedianK(Zc, ny, nx, w, minFill, okZ);
      const adev = new Float64Array(N), okD = new Uint8Array(N);
      for (let i = 0; i < N; i++) { const d = Zc[i] - med[i]; adev[i] = Math.abs(d); okD[i] = d === d ? 1 : 0; }
      const md = nanMedianK(adev, ny, nx, w, minFill, okD);
      const Dn0 = new Uint8Array(N);
      for (let i = 0; i < N; i++) {
        if (!okD[i]) continue;
        const madv = 1.4826 * md[i];
        if (adev[i] > thr * madv && adev[i] > 0.003) Dn0[i] = 1;
      }
      const Dn = grow1(Dn0, ny, nx);
      let fresh = false;
      for (let i = 0; i < N; i++) { if (!(Z[i] === Z[i])) Dn[i] = 0; if (Dn[i] && !D[i]) fresh = true; }
      if (!fresh) break;
      for (let i = 0; i < N; i++) if (Dn[i]) D[i] = 1;
    }
    return D;
  }
  function fitConeSlope(M, range) {
    const rs = [], zs = [];
    for (let iy = 0; iy < M.ny; iy++) for (let ix = 0; ix < M.nx; ix++) {
      const r = Math.sqrt(M.xc[ix] * M.xc[ix] + M.yc[iy] * M.yc[iy]), z = M.Zf[iy * M.nx + ix];
      if (r > range[0] && r < range[1] && z === z) { rs.push(r); zs.push(z); }
    }
    if (rs.length < 10) return [NaN, NaN, NaN];
    const [b0, b1] = fitLine(rs, zs), mz = mean(zs);
    let sse = 0, sst = 0;
    for (let i = 0; i < rs.length; i++) { const p = b0 + b1 * rs[i]; sse += (zs[i] - p) ** 2; sst += (zs[i] - mz) ** 2; }
    return [-b1, 1 - sse / sst, b0];
  }

  // ================================================================ S5. AREAL EXCESS
  function arealExcess(X, Y, Z, F, keepV, o) {
    const nF = F.length / 3;
    const A3 = new Float64Array(nF), Ap = new Float64Array(nF), cx = new Float64Array(nF), cy = new Float64Array(nF);
    const good = new Uint8Array(nF), okF = new Uint8Array(nF);
    let cxmin = Infinity, cxmax = -Infinity, cymin = Infinity, cymax = -Infinity;
    for (let f = 0; f < nF; f++) {
      const a = F[3 * f], b = F[3 * f + 1], c = F[3 * f + 2];
      const ux = X[b] - X[a], uy = Y[b] - Y[a], uz = Z[b] - Z[a];
      const vx = X[c] - X[a], vy = Y[c] - Y[a], vz = Z[c] - Z[a];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      A3[f] = Math.sqrt(nx * nx + ny * ny + nz * nz) / 2;
      Ap[f] = Math.abs(nz) / 2;
      const tilt = Math.acos(Math.min(1, Ap[f] / Math.max(A3[f], REALMIN))) * 180 / Math.PI;
      okF[f] = A3[f] > 0 ? 1 : 0;
      good[f] = okF[f] && tilt <= o.MaxFacetTilt && keepV[a] && keepV[b] && keepV[c] ? 1 : 0;
      cx[f] = (X[a] + X[b] + X[c]) / 3; cy[f] = (Y[a] + Y[b] + Y[c]) / 3;
      if (cx[f] < cxmin) cxmin = cx[f]; if (cx[f] > cxmax) cxmax = cx[f];
      if (cy[f] < cymin) cymin = cy[f]; if (cy[f] > cymax) cymax = cy[f];
    }
    let s3c = 0, spc = 0, s3a = 0, spa = 0, spok = 0;
    for (let f = 0; f < nF; f++) {
      if (okF[f]) spok += Ap[f];
      if (!good[f]) continue;
      s3a += A3[f]; spa += Ap[f];
      if (Math.sqrt(cx[f] * cx[f] + cy[f] * cy[f]) < o.CoreRadius) { s3c += A3[f]; spc += Ap[f]; }
    }
    const out = {
      excessCore: (s3c / Math.max(spc, REALMIN) - 1) * 100,
      excessAll: (s3a / Math.max(spa, REALMIN) - 1) * 100,
      excludedFrac: 1 - spa / Math.max(spok, REALMIN),
    };
    const cs = o.ArealCell, x0 = Math.floor(cxmin / cs) * cs, y0 = Math.floor(cymin / cs) * cs;
    const nx = Math.floor((cxmax - x0) / cs) + 1, ny = Math.floor((cymax - y0) / cs) + 1;
    const S3 = new Float64Array(nx * ny), Sp = new Float64Array(nx * ny);
    for (let f = 0; f < nF; f++) {
      if (!good[f]) continue;
      const ix = Math.min(Math.floor((cx[f] - x0) / cs), nx - 1), iy = Math.min(Math.floor((cy[f] - y0) / cs), ny - 1);
      S3[iy * nx + ix] += A3[f]; Sp[iy * nx + ix] += Ap[f];
    }
    const E = new Float64Array(nx * ny), xc = new Float64Array(nx), yc = new Float64Array(ny);
    for (let i = 0; i < nx; i++) xc[i] = x0 + ((i + 1) - 0.5) * cs;
    for (let j = 0; j < ny; j++) yc[j] = y0 + ((j + 1) - 0.5) * cs;
    const thr = 0.3 * 9 * cs * cs, inC = [];
    for (let iy = 0; iy < ny; iy++) for (let ix = 0; ix < nx; ix++) {
      let a = 0, p = 0;
      for (let y = Math.max(0, iy - 1); y <= Math.min(ny - 1, iy + 1); y++)
        for (let x = Math.max(0, ix - 1); x <= Math.min(nx - 1, ix + 1); x++) { a += S3[y * nx + x]; p += Sp[y * nx + x]; }
      let e = (a / Math.max(p, REALMIN) - 1) * 100;
      if (p < thr) e = NaN;
      E[iy * nx + ix] = e;
    }
    // column-major order for the CV (order only matters at round-off)
    for (let ix = 0; ix < nx; ix++) for (let iy = 0; iy < ny; iy++) {
      const e = E[iy * nx + ix];
      if (e === e && Math.sqrt(xc[ix] * xc[ix] + yc[iy] * yc[iy]) < o.CoreRadius) inC.push(e);
    }
    Object.assign(out, { nx, ny, xc, yc, Z: E, mapCV: std(inC) / mean(inC) });
    return out;
  }

  // ================================================================ S6-S7. SWEEPS
  function sweepGrid(X, Y, o) {
    const N = o.NumSweeps;
    if (o.Legacy) {
      const tol = 1e-9;
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (let i = 0; i < X.length; i++) { if (X[i] < x0) x0 = X[i]; if (X[i] > x1) x1 = X[i]; if (Y[i] < y0) y0 = Y[i]; if (Y[i] > y1) y1 = Y[i]; }
      const xl = [Math.floor(x0 / 0.5 + tol) * 0.5, Math.ceil(x1 / 0.5 - tol) * 0.5];
      const yl = [Math.floor(y0 / 0.5 + tol) * 0.5, Math.ceil(y1 / 0.5 - tol) * 0.5];
      const L = Math.sqrt((xl[1] - xl[0]) ** 2 + (yl[1] - yl[0]) ** 2);
      const ang = (N - 1) * (180 / N) * Math.PI / 180;
      const e = [L * Math.cos(ang), L * Math.sin(ang)], s0 = [-e[0], -e[1]];
      const lv = [e[0] - s0[0], e[1] - s0[1]], ln = Math.hypot(lv[0], lv[1]), ld = [lv[0] / ln, lv[1] / ln];
      const pv = [ld[1] * 0.01 / 2, -ld[0] * 0.01 / 2];
      const cs = [[s0[0] + pv[0], s0[1] + pv[1]], [s0[0] - pv[0], s0[1] - pv[1]], [e[0] - pv[0], e[1] - pv[1]], [e[0] + pv[0], e[1] + pv[1]]];
      const boxX = [Math.min(...cs.map((c) => c[0])), Math.max(...cs.map((c) => c[0]))];
      const boxY = [Math.min(...cs.map((c) => c[1])), Math.max(...cs.map((c) => c[1]))];
      return { legacy: true, boxX, boxY, bandUsed: boxY[1] - boxY[0] };
    }
    let smax = 0;
    for (let i = 0; i < X.length; i++) { const r = Math.sqrt(X[i] * X[i] + Y[i] * Y[i]); if (r > smax) smax = r; }
    const smaxB = smax + o.BinWidth, nb = Math.ceil(2 * smaxB / o.BinWidth), edges0 = -nb * o.BinWidth / 2;
    return { legacy: false, nb, edges0, bandUsed: o.BandWidth };
  }
  // One diameter: band points, profile, extrema and triangles (k is 0-based).
  function sweepOne(X, Y, Z, k, o, g) {
    const N = o.NumSweeps, theta = k * Math.PI / N, ct = Math.cos(theta), st = Math.sin(theta);
    const s = [], z = [];
    let prof = null, dirDeg;
    if (g.legacy) {
      for (let i = 0; i < X.length; i++) {
        const xr = X[i] * ct - Y[i] * st, yr = X[i] * st + Y[i] * ct;
        if (xr >= g.boxX[0] && xr <= g.boxX[1] && yr >= g.boxY[0] && yr <= g.boxY[1]) { s.push(xr); z.push(Z[i]); }
      }
      dirDeg = -k * 180 / N;
      prof = legacyProfile(s, z, o.BinWidth);
    } else {
      const hw = o.BandWidth / 2;
      for (let i = 0; i < X.length; i++) {
        const d = -X[i] * st + Y[i] * ct;
        if (Math.abs(d) <= hw) { s.push(X[i] * ct + Y[i] * st); z.push(Z[i]); }
      }
      dirDeg = k * 180 / N;
      prof = v4Profile(s, z, g, o);
    }
    let T = [];
    if (prof) {
      let [mx, mn] = g.legacy ? legacyExtrema(prof.prof) : v4Extrema(prof.prof);   // where the ridges are
      prof.pos = prof.bc; prof.meas = prof.prof;
      if (!g.legacy && o.MeasureOn === 'raw') {                                      // what they measure
        [mx, mn] = refineExtrema(prof.rawf, mx, mn, Math.floor(o.Window / 2));
        prof.pos = prof.sRaw; prof.meas = prof.rawf;
      }
      prof.mx = mx; prof.mn = mn;
      T = g.legacy ? legacyTriangles(prof.bc, prof.prof, mx, mn) : v4Triangles(prof.pos, prof.meas, mx, mn, o.MinHeight);
    }
    let arc = NaN;
    if (prof && prof.bc.length > 2) {
      const bc = prof.pos, p = prof.meas; let i0 = -1, i1 = -1, cnt = 0;
      for (let i = 0; i < bc.length; i++) if (Math.abs(bc[i]) < o.CoreRadius) { if (i0 < 0) i0 = i; i1 = i; cnt++; }
      if (cnt > 2) {
        let seg = 0; for (let i = i0; i < i1; i++) seg += Math.sqrt((bc[i + 1] - bc[i]) ** 2 + (p[i + 1] - p[i]) ** 2);
        const Lp = bc[i1] - bc[i0]; arc = (seg - Lp) / Lp * 100;
      }
    }
    return { k, dirDeg, s, z, prof, T, arc, nSpk: prof && prof.nSpk ? prof.nSpk : 0 };
  }
  function legacyProfile(s, z, bw) {
    if (s.length < 3) return null;
    let xMin = Infinity, xMax = -Infinity;
    for (const v of s) { if (v < xMin) xMin = v; if (v > xMax) xMax = v; }
    const a = xMin + bw / 2, b = xMax - bw / 2;            // colon a:bw:b
    const cnt = b >= a ? Math.floor((b - a) / bw + 1e-10) + 1 : 0;
    if (cnt < 3) return null;
    const bc = new Float64Array(cnt); for (let k = 0; k < cnt; k++) bc[k] = a + k * bw;
    const sum = new Float64Array(cnt), c = new Float64Array(cnt);
    for (let i = 0; i < s.length; i++) {
      const id = Math.floor((s[i] - xMin) / bw);
      if (id >= 0 && id < cnt) { sum[id] += z[i]; c[id]++; }
    }
    const az = new Float64Array(cnt), good = [];
    for (let k = 0; k < cnt; k++) { az[k] = sum[k] / c[k]; if (az[k] === az[k]) good.push(k); }
    if (good.length < cnt) fillNaN(az, good, true);
    const raw = Float64Array.from(az);
    return { bc, prof: movmean(az, 5), raw, nSpk: 0 };
  }
  function fillNaN(a, good, extrap) {          // interp1(good, a(good), gaps, 'linear'[, 'extrap'])
    const n = a.length; let gi = 0;
    for (let k = 0; k < n; k++) {
      if (a[k] === a[k]) continue;
      while (gi < good.length && good[gi] < k) gi++;
      const lo = gi > 0 ? good[gi - 1] : -1, hi = gi < good.length ? good[gi] : -1;
      if (lo >= 0 && hi >= 0) a[k] = a[lo] + (a[hi] - a[lo]) * (k - lo) / (hi - lo);
      else if (extrap && good.length >= 2) {
        const [g0, g1] = lo < 0 ? [good[0], good[1]] : [good[good.length - 2], good[good.length - 1]];
        a[k] = a[g0] + (a[g1] - a[g0]) * (k - g0) / (g1 - g0);
      } else a[k] = NaN;
    }
  }
  function legacyExtrema(az) {
    const n = az.length; let mx = [], mn = [];
    if (n < 3) return [mx, mn];
    const fd = []; for (let i = 0; i < n - 1; i++) fd.push(az[i + 1] - az[i]);
    const fdp = [(fd[0] + fd[1]) / 2, ...fd, (fd[fd.length - 1] + fd[fd.length - 2]) / 2];
    for (let i = 0; i < fdp.length - 1; i++) {
      const sc = Math.sign(fdp[i + 1]) - Math.sign(fdp[i]);
      if (sc < 0) mx.push(i); else if (sc > 0) mn.push(i);
    }
    if (mn.length && mx.length && mn[0] < mx[0]) mx = [0, ...mx];
    else if (mx.length) mn = [0, ...mn];
    if (mx.length && mn.length && mx[mx.length - 1] > mn[mn.length - 1]) mn.push(n - 1);
    else if (mn.length) mx.push(n - 1);
    return [mx, mn];
  }
  function legacyTriangles(bc, az, mx, mn) {
    const T = [];
    for (let e = 0; e < mx.length - 1; e++) {
      const mid = (bc[mx[e]] + bc[mx[e + 1]]) / 2; let best = 0, bd = Infinity;
      mn.forEach((m, k) => { const d = Math.abs(bc[m] - mid); if (d < bd) { bd = d; best = k; } });
      const a = mn[best];
      T.push(triRow(bc, az, mx[e], mx[e + 1], a, az[mx[e]] - az[a]));
    }
    for (let g = 0; g < mn.length - 1; g++) {
      const mid = (bc[mn[g]] + bc[mn[g + 1]]) / 2; let best = 0, bd = Infinity;
      mx.forEach((m, k) => { const d = Math.abs(bc[m] - mid); if (d < bd) { bd = d; best = k; } });
      const a = mx[best];
      T.push(triRow(bc, az, mn[g], mn[g + 1], a, az[a] - az[mn[g]]));
    }
    return T;
  }
  function v4Profile(s, z, g, o) {
    if (s.length < 3) return null;
    const bw = o.BinWidth, nb = g.nb, edges0 = g.edges0;
    const sum = new Float64Array(nb), sumS = new Float64Array(nb), cnt = new Float64Array(nb);
    for (let i = 0; i < s.length; i++) {
      const id = Math.floor((s[i] - edges0) / bw);
      if (id >= 0 && id < nb) { sum[id] += z[i]; sumS[id] += s[i]; cnt[id]++; }
    }
    let first = -1, last = -1;
    for (let k = 0; k < nb; k++) if (cnt[k] > 0) { if (first < 0) first = k; last = k; }
    if (first < 0 || last - first < 2) return null;
    const m = last - first + 1, bc = new Float64Array(m), prof0 = new Float64Array(m), sRaw = new Float64Array(m), good = [];
    for (let k = 0; k < m; k++) {
      bc[k] = edges0 + ((first + k + 1) - 0.5) * bw;
      const c = cnt[first + k];
      prof0[k] = c > 0 ? sum[first + k] / c : NaN;
      sRaw[k] = c > 0 ? sumS[first + k] / c : bc[k];
      if (c > 0) good.push(k);
    }
    // v4.2: interior gaps interpolated at the bin center between the mean positions of their neighbours
    if (good.length < m) {
      let gi = 0;
      for (let k = 0; k < m; k++) {
        if (prof0[k] === prof0[k]) continue;
        while (gi < good.length && good[gi] < k) gi++;
        const lo = good[gi - 1], hi = good[gi];
        prof0[k] = prof0[lo] + (prof0[hi] - prof0[lo]) * (bc[k] - sRaw[lo]) / (sRaw[hi] - sRaw[lo]);
      }
    }
    const raw = Float64Array.from(prof0);
    let prof = prof0, nSpk = 0;
    const W = o.SpikeWindow;
    if (W > 1 && m > W) {
      const med = movmedian(prof, W), adev = new Float64Array(m);
      for (let k = 0; k < m; k++) adev[k] = Math.abs(prof[k] - med[k]);
      const md = movmedian(adev, W);
      for (let k = 0; k < m; k++) {
        const madv = 1.4826 * md[k];
        if (adev[k] > o.SpikeThreshold * madv && madv > 0) { prof[k] = med[k]; nSpk++; }
      }
    }
    const rawf = Float64Array.from(prof);              // binned, spike-filtered, not smoothed (v4.2)
    if (o.Window > 1) prof = movmean(prof, o.Window);
    return { bc, prof, raw, rawf, sRaw, nSpk };
  }
  // refineExtrema (v4.2): move each extremum to the highest (max) or lowest (min) unsmoothed bin within
  // w bins, never past the midpoint to its neighbours, so their order and number (and b_m) are kept.
  function refineExtrema(raw, mx, mn, w) {
    const n = raw.length;
    if (w < 1 || n < 3) return [mx, mn];
    const idx = mx.concat(mn).sort((a, b) => a - b), isMax = idx.map((i) => mx.includes(i)), out = idx.slice();
    for (let k = 0; k < idx.length; k++) {
      let lo = Math.max(0, idx[k] - w), hi = Math.min(n - 1, idx[k] + w);
      if (k > 0) lo = Math.max(lo, Math.floor((idx[k - 1] + idx[k]) / 2) + 1);
      if (k < idx.length - 1) hi = Math.min(hi, Math.ceil((idx[k] + idx[k + 1]) / 2) - 1);
      if (hi < lo) continue;
      let j = lo;
      for (let q = lo + 1; q <= hi; q++) if (isMax[k] ? raw[q] > raw[j] : raw[q] < raw[j]) j = q;
      out[k] = j;
    }
    return [out.filter((_, k) => isMax[k]), out.filter((_, k) => !isMax[k])];
  }
  function v4Extrema(p) {
    const n = p.length, mx = [], mn = [];
    if (n < 3) return [mx, mn];
    const d = new Int8Array(n - 1);
    for (let i = 0; i < n - 1; i++) d[i] = Math.sign(p[i + 1] - p[i]);
    if (!d.some((v) => v !== 0)) return [[], []];
    for (let k = d.length - 2; k >= 0; k--) if (d[k] === 0) d[k] = d[k + 1];
    for (let k = 1; k < d.length; k++) if (d[k] === 0) d[k] = d[k - 1];
    if (d[0] > 0) mn.push(0); else mx.push(0);
    for (let k = 1; k < d.length; k++) if (d[k] !== d[k - 1]) (d[k - 1] > 0 ? mx : mn).push(k);
    if (d[d.length - 1] > 0) mx.push(n - 1); else mn.push(n - 1);
    return [mx, mn];
  }
  function v4Triangles(bc, p, mx, mn, minH) {
    const T = [];
    for (const [base, apexSet] of [[mx, mn], [mn, mx]]) {
      for (let e = 0; e < base.length - 1; e++) {
        const i = base[e], j = base[e + 1];
        let a = -1, H = -1;
        for (const c of apexSet) {
          if (c <= i || c >= j) continue;
          const lineZ = p[i] + (p[j] - p[i]) * (bc[c] - bc[i]) / (bc[j] - bc[i]);
          const h = Math.abs(p[c] - lineZ);
          if (h > H) { H = h; a = c; }
        }
        if (a < 0 || H < minH) continue;
        T.push(triRow(bc, p, i, j, a, H));
      }
    }
    T.sort((u, v) => u[0] - v[0]);
    return T;
  }
  function triRow(bc, az, i, j, a, H) {   // [mid, left, right, apex, L, H, strainPct, arcPct]
    const L = bc[j] - bc[i];
    const strain = Math.pow((Math.PI / 2) * H / L, 2) * 1e5 / 1000;
    let seg = 0; for (let k = i; k < j; k++) seg += Math.sqrt((bc[k + 1] - bc[k]) ** 2 + (az[k + 1] - az[k]) ** 2);
    return [(bc[i] + bc[j]) / 2, bc[i], bc[j], bc[a], L, H, strain, (seg - L) / L * 100];
  }

  // ================================================================ S8. PATCH MAP
  function patchMap(tri, N, binWidth, rmax, overlap) {
    const nr = Math.ceil(rmax / binWidth), dphi = 180 / N, NS = 2 * N;
    const S = new Float64Array(NS * nr), C = new Uint16Array(NS * nr), MX = new Float64Array(NS * nr).fill(-Infinity);
    const rc = new Float64Array(nr); for (let i = 0; i < nr; i++) rc[i] = ((i + 1) - 0.5) * binWidth;
    for (const t of tri) {
      const v = t[8]; if (!(v === v)) continue;
      const d = t[1], l = t[3], rg = t[4];
      const spans = [[Math.max(l, 0), Math.max(rg, 0), d], [Math.max(-rg, 0), Math.max(-l, 0), d + 180]];
      for (const [a, b, ang] of spans) {
        if (b <= a) continue;
        const j = mmod(mround(mmod(ang, 360) / dphi), NS);
        for (let i = 0; i < nr; i++) {
          if (rc[i] < a || rc[i] > b) continue;
          const c = j * nr + i; S[c] += v; C[c]++; if (v > MX[c]) MX[c] = v;
        }
      }
    }
    const value = new Float64Array(NS * nr);
    for (let c = 0; c < NS * nr; c++) value[c] = C[c] === 0 ? NaN : (overlap === 'max' ? MX[c] : S[c] / C[c]);
    const rEdges = new Float64Array(nr + 1); for (let i = 0; i <= nr; i++) rEdges[i] = i * binWidth;
    return { value, NS, nr, dphi, rEdges };
  }
  function patchStats(PM, coreRadius) {
    let sw = 0, swv = 0, swAll = 0;
    const vals = [], ws = [];
    for (let i = 0; i < PM.nr; i++) {
      const r0 = PM.rEdges[i], r1 = PM.rEdges[i + 1];
      if (!(r1 <= coreRadius)) continue;
      const w = r1 * r1 - r0 * r0;
      for (let j = 0; j < PM.NS; j++) {
        swAll += w; const v = PM.value[j * PM.nr + i];
        if (v === v) { sw += w; swv += v * w; vals.push(v); ws.push(w); }
      }
    }
    if (!vals.length) return [NaN, 0, NaN];
    const m = swv / sw; let ss = 0;
    for (let k = 0; k < vals.length; k++) ss += ws[k] * (vals[k] - m) ** 2;
    return [m, sw / swAll, Math.sqrt(ss / sw) / m];
  }

  // ================================================================ analyzeScan (S1-S9)
  // slidePlane (S4b, v4.1): a plane through the ridge tops, the SlidePercentile of the map in blocks of
  // SlideBlock cells centered within SlideRadius, refitted without blocks beyond 3 robust SDs (up to 3 times).
  function slidePlane(M, o) {
    const sp = { center: NaN, gx: NaN, gy: NaN, scatter: NaN, n: 0 };
    const Z = M.Zf, nx = M.nx, ny = M.ny, b = o.SlideBlock, vals = [];
    for (let i0 = 0; i0 + b <= ny; i0 += b) for (let j0 = 0; j0 + b <= nx; j0 += b) {
      const blk = []; let tot = 0;
      for (let i = i0; i < i0 + b; i++) for (let j = j0; j < j0 + b; j++) { tot++; const v = Z[i * nx + j]; if (v === v) blk.push(v); }
      if (blk.length / tot < 0.5) continue;
      let bx = 0, by = 0;
      for (let j = j0; j < j0 + b; j++) bx += M.xc[j]; for (let i = i0; i < i0 + b; i++) by += M.yc[i];
      bx /= b; by /= b;
      if (bx * bx + by * by > o.SlideRadius * o.SlideRadius) continue;
      vals.push([bx, by, localPrctile(blk, o.SlidePercentile)]);
    }
    sp.n = vals.length;
    if (sp.n < 10) return sp;
    let keep = vals.map(() => true), p = null, s = NaN;
    for (let it = 0; it < 3; it++) {
      const kx = [], ky = [], kz = [];
      vals.forEach((v, i) => { if (keep[i]) { kx.push(v[0]); ky.push(v[1]); kz.push(v[2]); } });
      const c = fitPlane(kx, ky, kz);                 // z = c[0] x + c[1] y + c[2]
      p = c;
      const r = vals.map((v) => v[2] - (c[0] * v[0] + c[1] * v[1] + c[2]));
      const rk = r.filter((_, i) => keep[i]), mr = median(rk);
      s = 1.4826 * median(rk.map((x) => Math.abs(x - mr)));
      const keepNew = r.map((x) => Math.abs(x) < 3 * s);
      const nNew = keepNew.reduce((a, q) => a + (q ? 1 : 0), 0);
      if (nNew < 10 || keepNew.every((q, i) => q === keep[i])) break;
      keep = keepNew;
    }
    sp.center = p[2]; sp.gx = p[0]; sp.gy = p[1]; sp.scatter = s;
    return sp;
  }
  function analyzeScan(mesh, opts) {
    const o = Object.assign({}, DEFAULTS, opts || {});
    const N = o.NumSweeps, nV = mesh.nV;
    // ---- S1 units
    const P0 = mesh.P;
    let xmin = Infinity, xmax = -Infinity, ymin = Infinity, ymax = -Infinity;
    for (let i = 0; i < nV; i++) { const x = P0[3 * i], y = P0[3 * i + 1]; if (x < xmin) xmin = x; if (x > xmax) xmax = x; if (y < ymin) ymin = y; if (y > ymax) ymax = y; }
    const span = Math.max(xmax - xmin, ymax - ymin);
    const unitScale = Math.pow(10, -mround(Math.log10(span / 15)));
    // ---- S2 normalize
    let zmin = Infinity; xmin = Infinity; xmax = -Infinity; ymin = Infinity; ymax = -Infinity;
    const Xs = new Float64Array(nV), Ys = new Float64Array(nV), Zs = new Float64Array(nV);
    for (let i = 0; i < nV; i++) {
      Xs[i] = P0[3 * i] * unitScale; Ys[i] = P0[3 * i + 1] * unitScale; Zs[i] = P0[3 * i + 2] * unitScale;
      if (Xs[i] < xmin) xmin = Xs[i]; if (Xs[i] > xmax) xmax = Xs[i]; if (Ys[i] < ymin) ymin = Ys[i]; if (Ys[i] > ymax) ymax = Ys[i]; if (Zs[i] < zmin) zmin = Zs[i];
    }
    const largest = Math.max(xmax - xmin, ymax - ymin), mm = largest / 2, sf = 2 / largest;
    const cxb = (xmax + xmin) / 2, cyb = (ymax + ymin) / 2;
    let X = new Float64Array(nV), Y = new Float64Array(nV), Z = new Float64Array(nV);
    for (let i = 0; i < nV; i++) { X[i] = sf * (Xs[i] - cxb); Y[i] = sf * (Ys[i] - cyb); Z[i] = sf * (Zs[i] - zmin) - 1; }
    // ---- S3 level
    const [bx, by, bz] = quadrantBase(X, Y, Z, o.Legacy);
    const c = fitPlane(bx, by, bz);
    const R = rotationToZ([-c[0], -c[1], 1], !o.Legacy);
    const zShift = o.Legacy ? c[2] : c[2] / Math.sqrt(1 + c[0] * c[0] + c[1] * c[1]);
    for (let i = 0; i < nV; i++) {
      const x = X[i], y = Y[i], z = Z[i];
      X[i] = R[0][0] * x + R[0][1] * y + R[0][2] * z;
      Y[i] = R[1][0] * x + R[1][1] * y + R[1][2] * z;
      Z[i] = R[2][0] * x + R[2][1] * y + R[2][2] * z - zShift;
    }
    const baseTilt = Math.atan(Math.sqrt(c[0] * c[0] + c[1] * c[1])) * 180 / Math.PI;
    const ZL = Float64Array.from(Z);                 // ptsLevel (z only; x, y unchanged below)
    let nSpikes = 0, fillSkipped = false;
    if (o.Legacy) { const lf = legacyOutlierFill(X, Y, Z); nSpikes = lf.n; fillSkipped = !lf.filled; }
    // ---- S4 height map, dust, height, cone slope
    const hm = heightMap(X, Y, ZL, o.HeightCell);
    const NC = hm.nx * hm.ny;
    hm.dust = o.DustFilter ? dustMask(hm.Z, hm.ny, hm.nx, o.DustWindow, o.DustThreshold) : new Uint8Array(NC);
    const Zc = Float64Array.from(hm.Z);
    for (let i = 0; i < NC; i++) if (hm.dust[i]) Zc[i] = NaN;
    hm.Zf = nanMedianK(Zc, hm.ny, hm.nx, 3, 5);
    const keepV = new Uint8Array(nV);
    for (let i = 0; i < nV; i++) keepV[i] = hm.dust[hm.cell[i]] ? 0 : 1;
    let hmax = -Infinity, imax = -1;                 // first maximum in column-major order
    for (let ix = 0; ix < hm.nx; ix++) for (let iy = 0; iy < hm.ny; iy++) { const v = hm.Zf[iy * hm.nx + ix]; if (v > hmax) { hmax = v; imax = iy * hm.nx + ix; } }
    const peakX = hm.xc[imax % hm.nx], peakY = hm.yc[Math.floor(imax / hm.nx)];
    const [coneSlope, coneSlopeR2, coneApex] = fitConeSlope(hm, o.SlopeRange);
    const sp = slidePlane(hm, o);                    // S4b (v4.1)
    // ---- S5 areal excess
    const areal = arealExcess(X, Y, ZL, mesh.F, keepV, o);
    // ---- S6-S7 sweeps (v4 drops the dust points first; legacy keeps all, with its fill)
    let SX, SY, SZ;
    if (o.Legacy) { SX = X; SY = Y; SZ = Z; } else {
      let nk = 0; for (let i = 0; i < nV; i++) nk += keepV[i];
      SX = new Float64Array(nk); SY = new Float64Array(nk); SZ = new Float64Array(nk);
      for (let i = 0, k = 0; i < nV; i++) if (keepV[i]) { SX[k] = X[i]; SY[k] = Y[i]; SZ[k] = Z[i]; k++; }
    }
    const g = sweepGrid(SX, SY, o);
    const tri = [], sweeps = [];
    for (let k = 0; k < N; k++) {
      const sw = sweepOne(SX, SY, SZ, k, o, g);
      nSpikes += sw.nSpk;
      let sum = 0;
      for (const t of sw.T) { const row = [k + 1, sw.dirDeg, ...t]; tri.push(row); if (t[6] === t[6]) sum += t[6]; }
      sweeps.push([k + 1, sw.dirDeg, sw.s.length, sw.T.length, sw.arc, sum]);
    }
    // ---- S8 patch map
    let smax = 0;
    for (let i = 0; i < nV; i++) { const r = Math.sqrt(X[i] * X[i] + Y[i] * Y[i]); if (r > smax) smax = r; }
    const patch = patchMap(tri, N, o.BinWidth, smax, o.PatchOverlap);
    const [patchMean, patchCov, patchCV] = patchStats(patch, o.CoreRadius);
    // ---- S9 statistics
    const key = {};
    key.unitScale = unitScale; key.nPoints = nV; key.nFacets = mesh.nF; key.maxRange_mm = largest;
    key.mmPerUnit = mm; key.baseTilt_deg = baseTilt; key.bandWidth = g.bandUsed; key.nSpikes = nSpikes;
    key.height_mm = hmax * mm;
    let zr = -Infinity; for (let i = 0; i < nV; i++) if (ZL[i] > zr) zr = ZL[i];
    key.heightRaw_mm = zr * mm;
    key.peakX = peakX; key.peakY = peakY; key.peakOffset_mm = Math.sqrt(peakX * peakX + peakY * peakY) * mm;
    key.coneSlope = coneSlope; key.coneSlopeR2 = coneSlopeR2; key.coneApex_mm = coneApex * mm;
    const gsl = Math.sqrt(sp.gx * sp.gx + sp.gy * sp.gy);
    key.slideCenter_mm = sp.center * mm; key.slideTilt_deg = Math.atan(gsl) * 180 / Math.PI;
    key.slideRange_mm = 2 * o.SlideRadius * gsl * mm; key.slideHighSide_deg = mmod(Math.atan2(sp.gy, sp.gx) * 180 / Math.PI, 360);
    key.topScatter_mm = sp.scatter * mm; key.slideBlocks = sp.n;
    key.peakAbovePlane_mm = (hmax - (sp.center + sp.gx * peakX + sp.gy * peakY)) * mm;
    let nCore = 0, nDust = 0;
    const coreCell = new Uint8Array(NC);
    for (let iy = 0; iy < hm.ny; iy++) for (let ix = 0; ix < hm.nx; ix++) {
      const i = iy * hm.nx + ix;
      if (Math.sqrt(hm.xc[ix] * hm.xc[ix] + hm.yc[iy] * hm.yc[iy]) < o.CoreRadius && hm.Z[i] === hm.Z[i]) { coreCell[i] = 1; nCore++; if (hm.dust[i]) nDust++; }
    }
    key.dustFrac = nDust / Math.max(nCore, 1);
    const res = [];
    for (let ix = 0; ix < hm.nx; ix++) for (let iy = 0; iy < hm.ny; iy++) {   // column-major, as MATLAB
      const i = iy * hm.nx + ix; if (!coreCell[i] || !(Zc[i] === Zc[i])) continue;
      let bn = 0, bs = 0;
      for (let y = Math.max(0, iy - 1); y <= Math.min(hm.ny - 1, iy + 1); y++)
        for (let x = Math.max(0, ix - 1); x <= Math.min(hm.nx - 1, ix + 1); x++) { const v = Zc[y * hm.nx + x]; if (v === v) { bn++; bs += v; } }
      if (bn >= 7) res.push(Math.abs(Zc[i] - bs / Math.max(bn, 1)));
    }
    key.noise_um = 1.4826 * median(res) * mm * 1000;
    key.arealExcessCore = areal.excessCore; key.arealExcessAll = areal.excessAll;
    key.arealExcludedFrac = areal.excludedFrac; key.arealMapCV = areal.mapCV;
    const v = tri.map((t) => t[8]), vz = v.map((x) => (x === x ? x : 0));
    key.cumulativeIunits = vz.reduce((a, b) => a + b, 0);
    let counts;
    if (o.Legacy) {
      const maxK = tri.reduce((m, t) => Math.max(m, t[0]), 0);
      counts = new Array(maxK).fill(0);
    } else counts = new Array(N).fill(0);
    for (const t of tri) counts[t[0] - 1]++;
    if (!counts.length) counts = new Array(N).fill(0);
    key.bucklingMode = mean(counts); key.bmSD = std(counts);
    const ux = [], uy = []; let cum = 0;
    for (let i = 0; i < tri.length; i++) {
      cum += vz[i];
      if (i === tri.length - 1 || tri[i + 1][0] !== tri[i][0]) { ux.push(tri[i][0]); uy.push(cum); }
    }
    if (ux.length >= 2) {
      const [b0, b1] = fitLine(ux, uy), my = mean(uy); let ssr = 0, sst = 0;
      for (let i = 0; i < ux.length; i++) { ssr += (uy[i] - (b0 + b1 * ux[i])) ** 2; sst += (uy[i] - my) ** 2; }
      key.slope = b1; key.Rsq = 1 - ssr / sst;
    } else { key.slope = NaN; key.Rsq = NaN; }
    let inR = 0; tri.forEach((t, i) => { if (t[2] > -1 && t[2] < 1) inR += vz[i]; });
    key.radRatio = inR / Math.max(key.cumulativeIunits, EPS);
    const valid = tri.filter((t) => t[8] === t[8]);
    key.nTriangles = tri.length; key.nNaN = tri.length - valid.length;
    addStats(key, '', valid.map((t) => t[8]), valid.map((t) => t[6]));
    const core = valid.filter((t) => Math.abs(t[2]) < o.CoreRadius);
    key.nTrianglesCore = core.length;
    addStats(key, 'Core', core.map((t) => t[8]), null);
    key.meanArcCore = mean(core.map((t) => t[9])); key.medianArcCore = median(core.map((t) => t[9]));
    const arcs = sweeps.map((s) => s[4]).filter((x) => x === x);
    key.arcExcessCore = mean(arcs); key.arcExcessCoreSD = std(arcs);
    key.patchMeanStrain = patchMean; key.patchCoverage = patchCov; key.patchCV = patchCV;
    key.medianBase_mm = median(tri.map((t) => t[6])) * mm;
    return { key, tri, sweeps, hmap: hm, areal, patch, mm, opts: o, grid: g, pts: { X: SX, Y: SY, Z: SZ }, cumX: ux, cumY: uy, fillSkipped };
  }
  function addStats(key, sfx, v, L) {
    key['meanStrain' + sfx] = mean(v); key['sdStrain' + sfx] = std(v); key['medianStrain' + sfx] = median(v);
    key['q1Strain' + sfx] = localPrctile(v, 25); key['q3Strain' + sfx] = localPrctile(v, 75);
    if (!sfx) {
      let sl = 0, svl = 0; if (L) for (let i = 0; i < L.length; i++) { sl += L[i]; svl += v[i] * L[i]; }
      key.lwMeanStrain = !L || !L.length || sl === 0 ? NaN : svl / sl;
    }
  }
  // the sweep at index k (0-based) of an analysis, for the profile view
  function sweepOf(r, k) { return sweepOne(r.pts.X, r.pts.Y, r.pts.Z, k, r.opts, r.grid); }

  // ================================================================ SAMPLE INFORMATION
  const fmtG = (x) => (x === x ? String(+x.toPrecision(6)) : 'NaN');
  function sampleName(info) { return `${info.formulation}_${fmtG(info.temperature_C)}C_${fmtG(info.layers)}L_${info.replicate}`; }
  function parseName(fileName) {
    const info = { formulation: '', temperature_C: NaN, layers: NaN, thickness_um: NaN, replicate: '', cycle: '',
      nominalHeight_mm: NaN, uncompressed: 0, include: 1, note: '', sample: '', metaSource: 'filename' };
    let volts = NaN, code = '';
    const t1 = fileName.match(/^(CT[ln])-(\d+)L-([A-Za-z])-([0-9.Xx]+)compression(\d+[A-Za-z]?)-(\d+)[Vv]/);
    const t2 = fileName.match(/^(CT[ln])-([0-9.]+)compression(\d+)-(\d+)LYR-([A-Za-z])/);
    if (t1) {
      code = t1[1]; info.layers = Number(t1[2]); info.replicate = t1[3].toUpperCase();
      info.nominalHeight_mm = Number(t1[4]); info.cycle = t1[5]; volts = Number(t1[6]);
    } else if (t2) {
      code = t2[1]; info.nominalHeight_mm = Number(t2[2]); info.cycle = t2[3];
      info.layers = Number(t2[4]); info.replicate = t2[5].toUpperCase();
    } else {
      const m = fileName.match(/CT[ln]/); code = m ? m[0] : '';
      const tl = fileName.match(/(\d+)L[^A-Za-z]/); if (tl) info.layers = Number(tl[1]);
      const tv = fileName.match(/(\d+)\s*[Vv]/); if (tv) volts = Number(tv[1]);
      if (/(no|0)\s*compression/i.test(fileName)) info.nominalHeight_mm = 0;
    }
    info.formulation = code === 'CTl' ? 'C6BCnM' : code === 'CTn' ? 'CnM' : 'unknown';
    if (volts === 12) info.temperature_C = 110; else if (volts === 16) info.temperature_C = 145;
    info.thickness_um = 30 * info.layers;
    info.uncompressed = info.nominalHeight_mm === 0 ? 1 : 0;
    info.sample = sampleName(info);
    return info;
  }
  function csvSplit(line) {
    const f = []; let cur = '', inQ = false;
    for (let k = 0; k < line.length; k++) {
      const ch = line[k];
      if (inQ) { if (ch === '"') { if (line[k + 1] === '"') { cur += '"'; k++; } else inQ = false; } else cur += ch; }
      else if (ch === '"') inQ = true; else if (ch === ',') { f.push(cur); cur = ''; } else cur += ch;
    }
    f.push(cur); return f;
  }
  function readMetadata(text) {
    const lines = text.replace(/\r\n?/g, '\n').split('\n').filter((l) => l.trim());
    if (lines.length < 2) return null;
    const hdr = csvSplit(lines[0]).map((h) => h.trim().replace(/[^A-Za-z0-9_]/g, '_'));
    if (hdr.indexOf('file') < 0) throw new Error('The metadata file needs a "file" column.');
    return lines.slice(1).map((l) => { const f = csvSplit(l), row = {}; hdr.forEach((h, c) => { row[h] = (f[c] || '').trim(); }); return row; });
  }
  function scanInfo(fileName, meta) {
    const info = parseName(fileName);
    if (!meta || !meta.length) return info;
    let row = meta.find((r) => r.file === fileName);
    if (!row) row = meta.find((r) => (r.file || '').toLowerCase() === fileName.toLowerCase());
    if (!row) return info;
    info.metaSource = 'metadata';
    for (const f of ['formulation', 'replicate', 'note', 'cycle']) if (row[f] !== undefined && row[f] !== '') info[f] = row[f];
    for (const f of ['temperature_C', 'layers', 'thickness_um', 'nominalHeight_mm', 'uncompressed', 'include']) {
      if (row[f] === undefined || row[f] === '') continue;
      const val = Number(row[f]);
      if (Number.isFinite(val) || /^(nan|na)$/i.test(row[f])) info[f] = Number.isFinite(val) ? val : NaN;
    }
    if (row.layers !== undefined && row.layers !== '' && (row.thickness_um === undefined || row.thickness_um === '')) info.thickness_um = 30 * info.layers;
    info.sample = sampleName(info);
    return info;
  }
  // addSampleReferences (P1-P3): rows carry info + key fields; returns the samples table.
  // v4.3: 'Reference' 'pooled' (default) = the MEAN over all uncompressed scans of the group (formulation,
  // temperature, layers); 'film' = the MEDIAN over the sample's own uncompressed scans, else the other replicates
  // of the group (v4.2). The film reference is written alongside in both cases.
  function addSampleReferences(rows, opts) {
    opts = Object.assign({}, DEFAULTS, opts || {});
    const pooled = String(opts.Reference || 'pooled').toLowerCase() !== 'film';
    const names = rows.map((r) => r.sample), uNames = [...new Set(names)].sort();
    const grp = rows.map((r) => `${r.formulation}_${fmtG(r.temperature_C)}C_${fmtG(r.layers)}L`);
    const inc = rows.map((r) => r.include === 1), unc = rows.map((r, i) => r.uncompressed === 1 && inc[i]);
    const samples = [];
    const agg = pooled ? mean : median;
    const aggOf = (idx, f) => agg(idx.map((i) => rows[i][f]));
    const medOf = (idx, f) => median(idx.map((i) => rows[i][f]));
    for (const u of uNames) {
      const inS = []; rows.forEach((r, i) => { if (r.sample === u) inS.push(i); });
      const first = inS[0], own = inS.filter((i) => unc[i]);
      const inG = []; rows.forEach((r, i) => { if (grp[i] === grp[first] && unc[i]) inG.push(i); });
      // the v4.2 film reference (median), kept for comparison
      let fref = own, fsrc = 'sample';
      if (!fref.length) { fref = inG; fsrc = inG.length ? 'replicates' : 'none'; }
      // the reference used
      let ref, src;
      if (pooled) { ref = inG; src = 'pooled'; } else { ref = fref; src = fsrc; }
      if (!ref.length) src = 'none';
      const f0 = rows[first];
      const s = { sample: u, formulation: f0.formulation, temperature_C: f0.temperature_C, layers: f0.layers,
        thickness_um: f0.thickness_um, replicate: f0.replicate, nScans: inS.filter((i) => inc[i]).length,
        nUncompressed: own.length, H0source: src, H0_mm: NaN, H0_sd_mm: NaN, nGroupUnc: inG.length,
        nGroupFilms: new Set(inG.map((i) => names[i])).size, H0film_mm: NaN, H0film_sd_mm: NaN, arealExcess0film_pct: NaN,
        H0apex_mm: NaN, R_mm: NaN, coneSlope0: NaN, lambdaInSitu: NaN, stretchFree_pct: NaN, eq7Cone_pct: NaN,
        arcExcess0_pct: NaN, arealExcess0_pct: NaN, minRelHeight: NaN, maxBucklingMode: NaN, ref };
      if (own.length) {
        s.H0film_mm = medOf(own, 'height_mm'); s.H0film_sd_mm = std(own.map((i) => rows[i].height_mm));
        s.arealExcess0film_pct = medOf(own, 'arealExcessCore');
      }
      let H0film = NaN, arc0film = NaN, areal0film = NaN;
      if (fref.length) { H0film = medOf(fref, 'height_mm'); arc0film = medOf(fref, 'arcExcessCore'); areal0film = medOf(fref, 'arealExcessCore'); }
      if (ref.length) {
        s.H0_mm = aggOf(ref, 'height_mm'); s.H0_sd_mm = std(ref.map((i) => rows[i].height_mm));
        s.H0apex_mm = aggOf(ref, 'coneApex_mm'); s.R_mm = aggOf(ref, 'mmPerUnit'); s.coneSlope0 = aggOf(ref, 'coneSlope');
        s.lambdaInSitu = Math.pow(1 + s.coneSlope0 * s.coneSlope0, -1 / 3);
        s.stretchFree_pct = (Math.sqrt(1 + s.coneSlope0 * s.coneSlope0) - 1) * 100;
        s.eq7Cone_pct = (Math.PI ** 2 / 16) * s.coneSlope0 * s.coneSlope0 * 100;
        s.arcExcess0_pct = aggOf(ref, 'arcExcessCore'); s.arealExcess0_pct = aggOf(ref, 'arealExcessCore');
      }
      const incS = inS.filter((i) => inc[i]);
      for (const k of inS) {
        const r = rows[k];
        r.H0_mm = s.H0_mm; r.H0source = s.H0source; r.nGroupUnc = s.nGroupUnc; r.nGroupFilms = s.nGroupFilms;
        r.H0film_mm = H0film; r.H0filmSource = fsrc;
        r.relHeightMax = r.height_mm / s.H0_mm;
        const useSlide = (opts.HeightAt || 'center') === 'center' && r.uncompressed !== 1 &&
          r.relHeightMax < opts.SlideMaxRelHeight && r.slideBlocks >= opts.SlideMinBlocks &&
          r.topScatter_mm <= opts.SlideMaxScatter && r.slideCenter_mm === r.slideCenter_mm &&
          r.peakAbovePlane_mm <= opts.SlideMaxPeakGap;
        r.h_mm = useSlide ? r.slideCenter_mm : r.height_mm; r.hSource = useSlide ? 'center' : 'max';
        r.hHalfRange_mm = useSlide ? r.slideRange_mm / 2 : 0;
        r.relHeight = r.h_mm / s.H0_mm;
        r.relHeightNominal = r.nominalHeight_mm / s.H0_mm; r.lambdaInSitu = s.lambdaInSitu;
        r.stretchFree_pct = s.stretchFree_pct; r.arcRetained = r.arcExcessCore / s.arcExcess0_pct;
        r.arealRetained = r.arealExcessCore / s.arealExcess0_pct;
        r.relHeightFilm = r.h_mm / H0film; r.arcRetainedFilm = r.arcExcessCore / arc0film;
        r.arealRetainedFilm = r.arealExcessCore / areal0film;
      }
      if (incS.length) {
        s.minRelHeight = Math.min(...incS.map((i) => rows[i].relHeight));
        s.maxBucklingMode = Math.max(...incS.map((i) => rows[i].bucklingMode));
      }
      samples.push(s);
    }
    return samples;
  }

  // ================================================================ TABLES
  const KEY_COLS = ['name', 'folder', 'formulation', 'temperature_C', 'layers', 'thickness_um', 'replicate', 'sample', 'cycle',
    'nominalHeight_mm', 'uncompressed', 'include', 'note', 'metaSource', 'mode', 'unitScale', 'nPoints', 'nFacets', 'maxRange_mm',
    'mmPerUnit', 'baseTilt_deg', 'bandWidth', 'nSpikes', 'height_mm', 'heightRaw_mm', 'peakX', 'peakY', 'peakOffset_mm', 'coneSlope',
    'coneSlopeR2', 'coneApex_mm', 'slideCenter_mm', 'slideTilt_deg', 'slideRange_mm', 'slideHighSide_deg', 'topScatter_mm',
    'slideBlocks', 'peakAbovePlane_mm', 'dustFrac', 'noise_um', 'arealExcessCore', 'arealExcessAll', 'arealExcludedFrac', 'arealMapCV',
    'cumulativeIunits', 'bucklingMode', 'bmSD', 'slope', 'Rsq', 'radRatio', 'nTriangles', 'nNaN', 'meanStrain', 'sdStrain',
    'medianStrain', 'q1Strain', 'q3Strain', 'lwMeanStrain', 'nTrianglesCore', 'meanStrainCore', 'sdStrainCore', 'medianStrainCore',
    'q1StrainCore', 'q3StrainCore', 'meanArcCore', 'medianArcCore', 'arcExcessCore', 'arcExcessCoreSD', 'patchMeanStrain',
    'patchCoverage', 'patchCV', 'medianBase_mm', 'H0_mm', 'H0source', 'nGroupUnc', 'nGroupFilms', 'H0film_mm', 'H0filmSource', 'h_mm', 'hSource',
    'relHeight', 'relHeightMax', 'relHeightNominal', 'lambdaInSitu', 'stretchFree_pct', 'arcRetained', 'arealRetained', 'relHeightFilm',
    'arcRetainedFilm', 'arealRetainedFilm', 'hHalfRange_mm'];
  const SAMPLE_COLS = ['sample', 'formulation', 'temperature_C', 'layers', 'thickness_um', 'replicate', 'nScans', 'nUncompressed',
    'H0source', 'H0_mm', 'H0_sd_mm', 'nGroupUnc', 'nGroupFilms', 'H0film_mm', 'H0film_sd_mm', 'arealExcess0film_pct', 'H0apex_mm', 'R_mm',
    'coneSlope0', 'lambdaInSitu', 'stretchFree_pct', 'eq7Cone_pct', 'arcExcess0_pct', 'arealExcess0_pct', 'minRelHeight', 'maxBucklingMode'];
  const TEXT_COLS = new Set(['name', 'folder', 'formulation', 'replicate', 'sample', 'cycle', 'note', 'metaSource', 'mode', 'H0source', 'hSource', 'H0filmSource']);
  function fmtNum(x) {                         // num2str(x, '%.6g')
    if (x === Infinity) return 'Inf'; if (x === -Infinity) return '-Inf';
    if (!(x === x)) return '';
    if (x === 0) return '0';
    let [m, e] = x.toExponential(5).split('e'); const ex = Number(e);
    if (ex < -4 || ex >= 6) { m = m.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, ''); return `${m}e${ex < 0 ? '-' : '+'}${String(Math.abs(ex)).padStart(2, '0')}`; }
    let s = x.toFixed(Math.max(0, 5 - ex));
    if (s.indexOf('.') >= 0) s = s.replace(/0+$/, '').replace(/\.$/, '');
    return s;
  }
  function toCSV(rows, cols) {
    const out = [cols.join(',')];
    for (const r of rows) out.push(cols.map((c) => {
      const v = r[c];
      if (TEXT_COLS.has(c) || typeof v === 'string') return `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
      return v == null ? '' : fmtNum(v);
    }).join(','));
    return out.join('\n') + '\n';
  }


  // ================================================================ COMPACT MESH FORMAT
  // For the built-in samples: the unique vertices (in readSTL order) as indices into the
  // sorted unique x, y and z values, and the facets in a canonical order, as varints.
  // decodeMesh(encodeMesh(m)) gives the same vertices and the same facets (reordered).
  // byte planes of a float32 array (sorted floats share their high bytes, so gzip packs them)
  function shuffle4(u8, inverse) {
    const n = u8.length / 4, o = new Uint8Array(u8.length);
    for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) { if (inverse) o[i * 4 + k] = u8[k * n + i]; else o[k * n + i] = u8[i * 4 + k]; }
    return o;
  }
  function encodeMesh(m) {
    const nV = m.nV, P = m.P, F = m.F, nF = m.nF;
    const uniq = (c) => { const s = new Set(); for (let i = 0; i < nV; i++) s.add(Math.fround(P[3 * i + c])); return Float32Array.from([...s].sort((a, b) => a - b)); };
    const U = [uniq(0), uniq(1), uniq(2)];
    const maps = U.map((u) => { const mp = new Map(); u.forEach((v, i) => mp.set(v, i)); return mp; });
    const bytes = [];
    const vu = (x) => { while (x > 127) { bytes.push((x & 127) | 128); x = Math.floor(x / 128); } bytes.push(x); };
    const vz = (x) => vu(x >= 0 ? 2 * x : -2 * x - 1);
    let pi = [0, 0, 0];
    for (let i = 0; i < nV; i++) {
      const id = [0, 1, 2].map((c) => maps[c].get(Math.fround(P[3 * i + c])));
      vz(id[0] - pi[0]); vz(id[1] - pi[1]); vz(id[2] - pi[2]); pi = id;
    }
    const fac = [];
    for (let f = 0; f < nF; f++) {
      let a = F[3 * f], b = F[3 * f + 1], c = F[3 * f + 2];
      if (b < a && b < c) [a, b, c] = [b, c, a]; else if (c < a && c < b) [a, b, c] = [c, a, b];
      fac.push([a, b, c]);
    }
    fac.sort((u, v) => (u[0] - v[0]) || (u[1] - v[1]) || (u[2] - v[2]));
    let pa = 0;
    for (const [a, b, c] of fac) { vu(a - pa); vz(b - a); vz(c - a); pa = a; }
    const head = new Uint32Array([0x34554949, 1, nV, nF, U[0].length, U[1].length, U[2].length]);
    const out = new Uint8Array(head.byteLength + 4 * (U[0].length + U[1].length + U[2].length) + bytes.length);
    let o = 0;
    out.set(new Uint8Array(head.buffer), o); o += head.byteLength;
    for (const u of U) { out.set(shuffle4(new Uint8Array(u.buffer.slice(0)), false), o); o += u.byteLength; }
    out.set(bytes, o);
    return out;
  }
  function decodeMesh(buf) {
    const u8 = new Uint8Array(buf), h = new Uint32Array(buf.slice(0, 28));
    if (h[0] !== 0x34554949) throw new Error('Not a compact mesh');
    const nV = h[2], nF = h[3], n = [h[4], h[5], h[6]];
    let o = 28; const U = [];
    for (const k of n) { U.push(new Float32Array(shuffle4(new Uint8Array(buf.slice(o, o + 4 * k)), true).buffer)); o += 4 * k; }
    const rd = () => { let x = 0, mul = 1, b; do { b = u8[o++]; x += (b & 127) * mul; mul *= 128; } while (b & 128); return x; };
    const rz = () => { const x = rd(); return x % 2 ? -(x + 1) / 2 : x / 2; };
    const P = new Float64Array(3 * nV); let pi = [0, 0, 0];
    for (let i = 0; i < nV; i++) for (let c = 0; c < 3; c++) { pi[c] += rz(); P[3 * i + c] = U[c][pi[c]]; }
    const F = new Uint32Array(3 * nF); let pa = 0;
    for (let f = 0; f < nF; f++) { const a = pa + rd(); F[3 * f] = a; F[3 * f + 1] = a + rz(); F[3 * f + 2] = a + rz(); pa = a; }
    return { P, F, nV, nF };
  }


  // ================================================================ RESULTS FOR TRANSFER
  // A compact copy of an analysis for postMessage (typed arrays, listed for transfer).
  function pack(r, full) {
    const out = { key: r.key, fillSkipped: !!r.fillSkipped, transfer: [] };
    if (!full) return out;
    const n = r.tri.length, T = new Float64Array(n * 10);
    for (let i = 0; i < n; i++) { const t = r.tri[i]; for (let c = 0; c < 10; c++) T[i * 10 + c] = t[c]; }
    const SW = new Float64Array(r.sweeps.length * 6);
    r.sweeps.forEach((s, i) => { for (let c = 0; c < 6; c++) SW[i * 6 + c] = s[c]; });
    const h = r.hmap, a = r.areal, P = r.patch;
    Object.assign(out, {
      tri: T, nTri: n, sweeps: SW, mm: r.mm, opts: r.opts, grid: r.grid, pts: r.pts,
      hmap: { nx: h.nx, ny: h.ny, xc: h.xc, yc: h.yc, Zf: h.Zf, dust: h.dust },
      areal: { nx: a.nx, ny: a.ny, xc: a.xc, yc: a.yc, Z: a.Z },
      patch: { value: P.value, NS: P.NS, nr: P.nr, dphi: P.dphi, bw: r.opts.BinWidth, rEdges: P.rEdges },
    });
    out.transfer = [T.buffer, SW.buffer, h.xc.buffer, h.yc.buffer, h.Zf.buffer, h.dust.buffer, a.xc.buffer, a.yc.buffer, a.Z.buffer,
      P.value.buffer, P.rEdges.buffer, r.pts.X.buffer, r.pts.Y.buffer, r.pts.Z.buffer];
    return out;
  }
  // mm per normalized unit of a mesh (S1-S2 without the rest)
  function mmPerUnitOf(m) {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let i = 0; i < m.nV; i++) { const x = m.P[3 * i], y = m.P[3 * i + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const span = Math.max(x1 - x0, y1 - y0);
    return span * Math.pow(10, -mround(Math.log10(span / 15))) / 2;
  }

  // ================================================================ SYNTHETIC SURFACES
  // A cone, stretch-free rings or a stretch-free spiral on a square film, as a mesh
  // (grid points, two facets per grid square).
  function synth(o) {
    const W = o.widthMm, R = W / 2, n = o.n || 241, cot = Math.sqrt(Math.pow(o.lambda, -3) - 1);
    let seed = 12345; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
    const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
    const L = o.spacingMm, sh = o.sharpness;
    const triw = (u) => { const ph = ((u % 1) + 1) % 1; return ph < 0.5 ? 2 * ph : 2 - 2 * ph; };
    const smooth = (u) => 0.5 - 0.5 * Math.cos(2 * Math.PI * u);
    const prof = (u) => sh * triw(u) + (1 - sh) * smooth(u);
    let amp = cot * L / 2;
    if (o.shape !== 'cone') {           // amplitude that keeps the cone's excess length
      const target = Math.pow(o.lambda, -1.5) - 1; let lo = 0, hi = 4 * cot * L;
      for (let it = 0; it < 60; it++) {
        const A = (lo + hi) / 2; let s = 0; const m = 400;
        for (let j = 0; j < m; j++) s += Math.hypot(L / m, A * (prof((j + 1) / m) - prof(j / m)));
        if (s / L - 1 > target) hi = A; else lo = A;
      }
      amp = (lo + hi) / 2;
    }
    const P = new Float64Array(n * n * 3);
    let k = 0;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const x = -R + (W * j) / (n - 1), y = -R + (W * i) / (n - 1), r = Math.hypot(x, y);
      let z = 0;
      if (o.shape === 'cone') z = r < R ? cot * (R - r) : 0;
      else if (o.shape === 'rings') z = r < R ? amp * prof(r / L) : 0;
      else { const th = Math.atan2(y, x); z = r < R ? amp * prof(r / L - th / (2 * Math.PI)) : 0; }
      z += (o.noiseUm / 1000) * gauss();
      P[k++] = x; P[k++] = y; P[k++] = z;
    }
    const F = new Uint32Array((n - 1) * (n - 1) * 6); k = 0;
    for (let i = 0; i < n - 1; i++) for (let j = 0; j < n - 1; j++) {
      const a = i * n + j, b = a + 1, c = a + n, d = c + 1;
      F[k++] = a; F[k++] = b; F[k++] = d; F[k++] = a; F[k++] = d; F[k++] = c;
    }
    return { P, F, nV: n * n, nF: F.length / 3 };
  }

  root.IU4 = { DEFAULTS, readSTL, uniqueMesh, analyzeScan, sweepOf, parseName, readMetadata, scanInfo, addSampleReferences,
    KEY_COLS, SAMPLE_COLS, toCSV, fmtNum, synth, encodeMesh, decodeMesh, pack, mmPerUnitOf, sampleNameOf: sampleName,
    localPrctile, median, mean, std, patchMap };
})(typeof globalThis !== 'undefined' ? globalThis : this);
