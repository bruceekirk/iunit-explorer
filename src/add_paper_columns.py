#!/usr/bin/env python3
"""Dec 4, 2026: append the per-scan values of the paper's Python analyses (Supporting Information) to data/scans.csv.
The Octave columns are untouched. New columns (NaN where the analysis does not cover the scan):
  hull_mm2          area of the film outline (convex hull of the scan points), Section S10
  outlineChange_pct linear change of the outline relative to the start of the same compression cycle, Section S10 / Fig S7b
                    (its uncompressed scan, or its least compressed scan if that scan has h/H0 > 0.6; NaN without a reference)
  ringOrderS        ring order S of the ridges, Section S12 / Fig S10b (single films, h/H0 <= 0.35)
  baseLengthCV      coefficient of variation of the triangle base lengths within 0.9 units, Section S12 / Fig S10c
  countCV           coefficient of variation of the triangle count over the 180 diameters
  flattenedFrac20um fraction of the window (r < 0.9) within 20 um of the corner plane, Sections S11/S12 (h/H0 <= 0.1)
  outerInnerRatio   mean eps_I over 0.45-0.9 units / mean over < 0.45 units (triangles, base-length weighted), Section S12
  azimuthalCV       CV over the 180 diameters of each diameter's mean eps_I (numbers/uniformity_dec04.py)
  radialCV          CV over six radial bins of the azimuthally averaged eps_I
Sources: sens_rows_all.csv (Nov 7), ring_order_rows_nov07.csv, flattened_fraction_dec04.csv, uniformity_rows.csv."""
import numpy as np, pandas as pd, sys, os
site = sys.argv[1] if len(sys.argv) > 1 else os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
D = pd.read_csv(os.path.join(site, 'data/scans.csv'), dtype=str, keep_default_na=False)
n0 = len(D.columns)
R = pd.read_csv('/home/claude/ms2026/work/nov02/review/sens_rows_all.csv')[['name', 'hull_mm2']]
# outline reference per compression cycle, as in checks_dec04.py / make_tableS9_nov07.py
K = D[D['dataset'] == 'experiments'][['name', 'sample', 'cycle', 'uncompressed', 'relHeight']].copy()
K['relHeight'] = pd.to_numeric(K['relHeight'], errors='coerce'); K['uncompressed'] = pd.to_numeric(K['uncompressed'], errors='coerce')
X = K.merge(R, on='name', how='left')
X['cyc'] = X['sample'] + '_' + X['cycle'].astype(str)
U = X[X['uncompressed'] == 1]
unc = U.groupby('cyc')['hull_mm2'].mean()
Cc = X[X['uncompressed'] == 0].sort_values('relHeight', ascending=False)
first = Cc.groupby('cyc').head(1)
top = pd.Series(first['hull_mm2'].values, index=first['cyc'].values); top_h = pd.Series(first['relHeight'].values, index=first['cyc'].values)
ref = {c: (unc[c] if c in unc.index else (top[c] if (c in top.index and top_h[c] > 0.6) else np.nan)) for c in X['cyc'].unique()}
X['oref'] = X['cyc'].map(ref)
is_ref = (X['uncompressed'] == 0) & X.index.isin(first.index) & ~X['cyc'].isin(unc.index)
X.loc[is_ref, 'oref'] = np.nan
X['outlineChange_pct'] = 100 * (np.sqrt(X['hull_mm2'] / X['oref']) - 1)
X.loc[X['uncompressed'] == 1, 'outlineChange_pct'] = np.nan
O = X[['name', 'hull_mm2', 'outlineChange_pct']]
G = pd.read_csv('/home/claude/ms2026/work/nov02/wrinkles/ring_order_rows_nov07.csv')[['name', 'S', 'cv_base', 'cv_count']].rename(columns={'S': 'ringOrderS', 'cv_base': 'baseLengthCV', 'cv_count': 'countCV'})
F = pd.read_csv('/home/claude/dec04/flattened_fraction_dec04.csv')[['name', 'flat20']].rename(columns={'flat20': 'flattenedFrac20um'})
Un = pd.read_csv('/home/claude/dec04/uniformity_rows.csv')[['name', 'outerInner', 'angCV', 'radCV']].rename(columns={'outerInner': 'outerInnerRatio', 'angCV': 'azimuthalCV', 'radCV': 'radialCV'})
M = D[['name']].merge(O, on='name', how='left').merge(G, on='name', how='left').merge(F, on='name', how='left').merge(Un, on='name', how='left')
assert (M['name'].values == D['name'].values).all()
for c in ['hull_mm2', 'outlineChange_pct', 'ringOrderS', 'baseLengthCV', 'countCV', 'flattenedFrac20um', 'outerInnerRatio', 'azimuthalCV', 'radialCV']:
    assert c not in D.columns
    D[c] = M[c].map(lambda v: '' if pd.isna(v) else ('%.6g' % v))
# Dec 4, 2026: the notes shown on the page allude to the sessions without dates, as the paper does (scan_metadata.csv in the
# Supporting Information keeps the dated notes as the record)
import re
def reword(n):
    n = n.replace('Nov 2026 session (new high-compression scans;', 'second data collection session (high-compression scans;')
    n = re.sub(r'^reinstated \(Nov 2\): ', '', n)
    n = n.replace('May 2025 VR scan, uncompressed', 'VR scan, uncompressed')
    n = n.replace('STL exported Nov 13 2026 (the .zon was in the folder since Nov 2; the file was delivered as', 'STL exported after the rest of the session (delivered as')
    return n
D['note'] = D['note'].map(reword)
D.to_csv(os.path.join(site, 'data/scans.csv'), index=False)
print('rows', len(D), 'columns', n0, '->', len(D.columns))
for c in ['hull_mm2', 'outlineChange_pct', 'ringOrderS', 'baseLengthCV', 'countCV', 'flattenedFrac20um', 'outerInnerRatio', 'azimuthalCV', 'radialCV']:
    print('  %-18s %d scans' % (c, (D[c] != '').sum()))
# the pooled rho of the paper (-0.51, 333 scans) as a check of the outline column
chk = D[(D['dataset'] == 'experiments') & (D['outlineChange_pct'] != '') & (D['uncompressed'] == '0')]
from scipy import stats
print('check: Spearman(outline change, arealRetained) = %.2f over %d scans (paper: -0.51, 333)' % (stats.spearmanr(chk['outlineChange_pct'].astype(float), chk['arealRetained'].astype(float))[0], len(chk)))
