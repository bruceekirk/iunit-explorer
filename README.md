# I-Unit Explorer

A web page for the surface scans in *Geometry and Thickness Govern the Buckling of Compressed Liquid Crystal Elastomer Cones* (McCracken, Kirkpatrick, Duffy, Anseth, Biggins and White). This repository does two things:

- **Shows the paper's dataset.** Every analyzed scan (the 495 scans of 37 films as labeled; the ten files excluded from the analysis are not included) and every simulated surface (102 states of three MorphoShell series), with the outputs of `iunits_v4.3` and, for the scans, the per-scan values of the paper's further analyses (film outline and its change in the compression cycle, ring order, ridge-spacing regularity, flattened fraction, where the strain sits). Pick a condition, thickness and film in the toolbar, then a scan on the plots or in the table, to see its height map, I-unit node and patch maps, excess-area map, six of its diameters and its numbers. The full table downloads as CSV.
- **Analyzes your own scans.** Drop STL files (and, if you have one, a `scan_metadata.csv`) on the page. A JavaScript port of `iunits_v4.3` runs in the browser, so the files never leave your computer, and every setting of the analysis can be changed.


## What is in this folder

| Path | Contents |
|---|---|
| `index.html` | the whole page: layout, the analysis (`src/iunits-v4.js`) and the app (`src/app.js`) |
| `data/scans.csv` | one row per scan and simulated state: the `iunits_v4.3` outputs written by Octave (pooled reference, with the film reference alongside), with `dataset`, `series`, `film` and, for the simulations, the true excess length measured on the mesh (`trueExcess_pct`); the last nine columns (`hull_mm2` … `radialCV`) are the paper's Python analyses, appended by `src/add_paper_columns.py` (blank where an analysis does not cover the scan) |
| `data/films.json`, `data/films/*.txt` | for each film or simulation series, what the maps and the profile panel draw (height map at 0.02 units, excess-area map, every triangle, six diameters), computed by the JavaScript port from the same meshes; gzip, base64 |
| `samples/*.txt` | four compact meshes (a 30 µm film, a 960 µm stack, two simulation series) that the page can re-analyze with any settings |
| `src/` | the sources: `iunits-v4.js` (the port), `app.js` and `app.part.html` (the page), `build.py` (assembles `index.html`), `build_dataset.js` (builds `data/` from the STL folders and the Octave outputs), `add_paper_columns.py` (appends the paper's analysis columns to `data/scans.csv` and rewords the session notes), `build_samples.js`, `validate.js` (compares the port with Octave scan by scan), `validate_refs.js` (compares the v4.3 references of the port with the Octave tables, both reference options) |

## How the numbers are made

`iunits_v4.3` (MATLAB or GNU Octave, in the paper's Supporting Information) levels each mesh on the plane of the film corners, removes dust, measures the height, the slide plane through the ridge tops and the excess area of the mesh, and sweeps 180 diameters. On each diameter, the ridges are found on a profile smoothed over 5 bins and measured on the unsmoothed profile: every pair of neighboring maxima (or minima) and the extremum between them form a triangle, which gives Equation 7, ε_I = ((π/2) H/L)², and the arc length of the profile gives the exact excess length. Each scan is referred to the uncompressed cones of its formulation, temperature and thickness (the pooled reference: H0, λ and ε_A0 are means over all of them; v4.3) or, as an option, to its own film's (v4.2); where the ridge tops trace the slide, h is the slide height at the film center and its spread across the film, half the change of the slide height over the central 12 mm, is given with it. The JavaScript port reproduces the Octave outputs to within 2 × 10⁻⁵ on the scans we checked; where two bins of a profile have nearly equal heights, rounding can move one extremum, which changes a few triangles of a scan (at most 0.7% of a mean value). The table in `data/scans.csv` holds the Octave values.
