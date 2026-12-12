# StreetMask Web Tool

**Road-network k-anonymity masking for sensitive address points — directly in your browser. No server, no installation, no data leaves your machine.**

> **Live at: [mapsafe.xyz/streetmask/](https://mapsafe.xyz/streetmask/)**

---

## What is StreetMask?

StreetMask displaces a sensitive address (a home, clinic, support service) to a different point on the road network — the **masked node** — so that the displaced coordinate appears on a real street while protecting the original location. The key privacy property is **k-anonymity**: at least *k* other real-world addresses fall within the circle drawn from the original address to its masked position, making it impossible to narrow down which of those *k* addresses is the true one.

The masking is **look-up based**: a pre-computed SQLite database (`streetmask.sqlite`) stores depth curves for every road node in the covered region. Each depth curve records, for every possible routing depth, exactly how many addresses fall within the resulting displacement radius — so a masked point carries a provable k-guarantee without any live re-computation.

This web tool is the browser-based companion to the full Python desktop application. It runs the same look-up logic entirely in JavaScript using [sql.js](https://sql.js.org/) (SQLite compiled to WebAssembly) and [pako](https://nodeca.github.io/pako/) (zlib in the browser), so **your data never leaves your machine**.

---

## Features

| Feature | Detail |
|---|---|
| **Pure browser** | No server, no backend, no installation. Works offline once loaded. |
| **Real database lookups** | Load your own `streetmask.sqlite` file (up to ~500 MB) for exact depth curves |
| **Demo mode** | Try all steps without a database using random depths |
| **Sample datasets** | 3 built-in city datasets (see below) load directly onto the map |
| **4 masking policies** | Min depth, random low, random capped (recommended), random |
| **k-inverse guarantee** | Optionally require the inverse-k (store-holder) guarantee ≥ target |
| **Interactive map** | Leaflet map with original points, masked points, displacement lines, and k-radius circles |
| **15-column export** | Full CSV including road node OSM id, country, snap distance, k-inverse, and error status |
| **Error highlighting** | Failed rows (unreachable k) shown in pink with hover detail |

---

## Screenshots

### Step 1 — Initial load screen

![Step 1 — Load screen](images/step1-load.jpg)

The left panel shows the six workflow steps. Step 1 has the database loader, CSV loader, and three sample dataset buttons. The right panel shows a world map at default zoom.

---

### Step 2 — Sample dataset loaded on map

![Step 2 — Wellington sample loaded](images/step2-sample-loaded.jpg)

After clicking **Wellington, NZ**, 10 blue circle markers appear on Wellington's CBD streets. The results table fills in with point IDs — ready for lookup.

---

### Step 3 — After running lookup (demo mode)

![Step 3 — Lookup with demo depths](images/step3-lookup.jpg)

Clicking **Suggest Masking From Database** in demo mode assigns random depths (10–29). With a real database loaded, this shows exact depths from pre-computed depth curves. The table's Depth column fills in for each point.

---

### Step 4 — After applying masking

![Step 4 — Masked points on map](images/step4-masked.jpg)

Clicking **Apply Masking** displaces each point. Red markers show masked positions, thin lines connect each original point to its masked position, and dashed circles show the k-anonymity radius (the area within which at least *k* real addresses exist).

![Step 4 — Close-up of masked Wellington CBD](images/step4-masked-closeup.jpg)

Close-up of Wellington CBD showing the displacement pattern. Each original blue point is linked to its red masked node on the road network.

---

## Workflow (6 Steps)

The left panel mirrors the Python desktop app exactly, except Step 1 adds a database loader.

### Step 1 — Load

**Option A: Load your own data**

1. Click **Load Database (.sqlite)…** and select your `streetmask.sqlite` file.
   - Maximum size: ~500 MB in the browser (the full 14 GB corpus requires the desktop app).
   - The file is read entirely into browser memory — no data is uploaded anywhere.
2. Click **Load Points CSV…** and select a CSV of addresses to mask.

**Option B: Try a sample dataset**

Click one of the three sample buttons to load city points directly onto the map — no files needed. You can run Steps 2–4 in demo mode (random depths) without a database, or load a matching database subset for real results.

**CSV format:**

The CSV must have `latitude` and `longitude` columns (also accepted: `lat`/`lon`/`lng`/`long`/`y`/`x`). An optional `id`/`point_id`/`name` column labels each point. Example:

```csv
id,latitude,longitude
clinic_1,-41.2865,174.7762
clinic_2,-41.2920,174.7810
```

Rows with missing or non-numeric coordinates are silently skipped.

---

### Step 2 — Target

Set the **desired k-anonymity** value. The tool will find, for each point, the shallowest routing depth that guarantees at least *k* other addresses fall within the displacement radius.

| k value | Interpretation |
|---|---|
| 5 | At least 5 other addresses in the radius — weak protection |
| 20 | Recommended minimum for sensitive health/social data |
| 50 | Strong protection; may produce larger displacements |
| 100 | Very strong; some rural points may be unreachable |

---

### Step 3 — Look up

Choose the lookup mode:

| Mode | Description |
|---|---|
| **Database (exact)** | Queries `streetmask.sqlite` for the exact pre-computed depth curve at the nearest road node. Requires a loaded database. |
| **Surrogate model (~73%)** | *(Phase 4 — coming soon)* In-browser ONNX model that predicts achievable k from road-network features. No database needed; ~73% agreement with exact lookup. |

**Snap to nearest node:** Each address is snapped to the nearest road node within 500 m using the database's R*Tree spatial index. The snap distance is shown in the results table.

**Depth policies** (set in Step 4, applied during lookup):

| Policy | Behaviour |
|---|---|
| Smallest valid depth | Minimum displacement — picks the first depth where k ≥ target. |
| Random among 5 smallest | Slight variation while keeping displacement small. |
| **Random, capped at 2× minimum** *(recommended)* | Balances privacy and unpredictability. Displacement stays within 2× the minimum possible. |
| Random among all valid depths | Maximum unpredictability; can produce large displacements. |

**k-inverse requirement:** When checked, the tool also requires that the *inverse-k* guarantee (k_inv) ≥ target. The inverse guarantee covers the store-holder attack: an adversary who already knows which masked address belongs to which person. Unchecking this uses only k_min.

---

### Step 4 — Mask

Click **Apply Masking** to displace each point to its selected masked node.

- **Uniform depth:** When checked, all points are masked at the same (maximum) depth, trading privacy uniformity for consistent displacement distances.
- The map updates immediately: red markers show masked positions, displacement lines connect original to masked, and dashed circles show the k-anonymity radius.
- With a loaded database, masked coordinates are the **exact road node coordinates** from the depth curve. Without a database (demo mode), positions are random offsets for illustration.

---

### Step 5 — Verify

Live re-verification (re-running the masking algorithm against the full road network PBF) requires the Python desktop application. The web tool displays the **stored k-guarantee** from the database, which is an exact bound for the snap cell.

---

### Step 6 — Export

Click **Export CSV (all points, 15 columns)…** to download `masked_points.csv`.

**Output columns:**

| Column | Description |
|---|---|
| `point_id` | Original point identifier |
| `original_lat`, `original_lon` | Input coordinates |
| `masked_lat`, `masked_lon` | Masked node coordinates (blank if unreachable) |
| `road_node_osm_id` | OpenStreetMap node ID of the snap node |
| `country` | ISO country code from the database |
| `cell_size` | Masking cell size in metres |
| `snap_m` | Distance from input point to snap node (metres) |
| `depth` | Routing depth chosen |
| `displacement_m` | Euclidean distance from snap node to masked node (metres) |
| `k_guaranteed` | Minimum k-anonymity guarantee (k_min from depth curve) |
| `k_inverse` | Inverse-k guarantee (k_inv) — store-holder attack protection |
| `k_inv_depth_unknown` | k_inv_any — guarantee when depth is unknown to adversary |
| `status` | `ok`, `No road node within 500 m`, `k ≥ N unreachable`, etc. |

---

## Sample Datasets

Three city datasets are built into the tool for immediate demonstration. These are **synthetic address grids** placed in real city areas to show how the workflow functions — they are not real home addresses.

### Wellington, New Zealand (10 points)

CBD area around Lambton Quay and Te Aro. Coordinates roughly −41.28°, 174.77°. High-density urban network with short snap distances and low required depths.

### Tórshavn, Faroe Islands (8 points)

Capital of the Faroe Islands. Small city (~13 000 residents) with a compact road network. Demonstrates masking in a low-density European context.

### Ottawa, Canada (10 points)

Downtown and Centretown area, roughly 45.42°, −75.69°. Grid-pattern streets common in North American cities. Demonstrates larger-scale city masking.

---

## Database Requirements

The full `streetmask.sqlite` corpus covers **5 countries** (NZ, FO, CA, NL, DE) at ~14 GB total. This is too large to load in a browser. For the web tool you need a **regional subset** — a smaller SQLite file covering only the region of interest.

**Expected schema:**

```sql
-- Road nodes with pre-computed masking curves
CREATE TABLE node_curve (
    node_pk       INTEGER PRIMARY KEY,
    run_id        INTEGER,          -- links to mask_run for depth grid
    country       TEXT,             -- ISO 2-letter code (NZ, FO, CA, ...)
    node_id       INTEGER,          -- OpenStreetMap node ID
    lon           REAL,
    lat           REAL,
    cell_size     INTEGER,          -- masking cell size in metres
    cell_max_snap_m REAL,
    curve         BLOB,             -- b"n1" + zlib(NODE_CURVE_DTYPE array)
    trace         BLOB
);

-- R*Tree spatial index for fast nearest-node lookup
CREATE VIRTUAL TABLE node_rtree USING rtree(
    id, min_lon, max_lon, min_lat, max_lat
);

-- Depth grid per mask run
CREATE TABLE mask_run (
    run_id      INTEGER PRIMARY KEY,
    country     TEXT,
    depth_grid  TEXT    -- JSON array, e.g. [3,4,5,...,200]
    -- ... other columns
);
```

**Curve BLOB format:** Each `curve` blob is `b"n1" + zlib.compress(array)` where the array is a packed NumPy structured array of `NODE_CURVE_DTYPE` records (45 bytes each, little-endian):

| Field | Type | Offset | Description |
|---|---|---|---|
| `masked_node` | int64 | 0 | OSM node ID of the masked position |
| `masked_lon` | float64 | 8 | Longitude of masked node |
| `masked_lat` | float64 | 16 | Latitude of masked node |
| `network_m` | float32 | 24 | Network (road) distance (metres) |
| `node_euclid_m` | float32 | 28 | Euclidean displacement (metres) |
| `k_min` | int32 | 32 | Minimum k-anonymity guarantee |
| `k_inv` | int32 | 36 | Inverse-k guarantee |
| `k_inv_any` | int32 | 40 | k_inv when depth is unknown |
| `feasible` | int8 | 44 | 1 = this depth is usable, 0 = skip |

**Browser size limit:** sql.js loads the entire file into WASM memory. Browser heap limits mean files larger than ~500 MB will likely crash the tab. For larger regions, use the Python desktop app.

---

## Privacy Concepts

### k-anonymity

A point is **k-anonymous** when at least *k* other real addresses fall within the circle whose radius equals the distance from the original address to its masked position. An adversary who intercepts the masked coordinate cannot determine which of the *k* addresses in that circle is the true one.

### Routing depth

The masking algorithm traverses the road network outward from the snap node, expanding by one routing step per depth increment. A higher depth means a longer route and therefore a larger displacement. The depth is chosen as the minimum value at which k_min ≥ target.

### k-inverse (store-holder attack)

A store-holder (data custodian) already knows which masked point belongs to which person. The inverse-k guarantee (k_inv) bounds how precisely the custodian can pinpoint the original location even with that extra knowledge. Requiring k_inv ≥ target provides defence-in-depth.

### k_inv_any (depth unknown)

k_inv_any is the k_inv guarantee under the assumption that the adversary does not know the routing depth used — the strongest privacy property exposed by the tool.

---

## Technical Architecture

```
index.html          Single-page app — HTML structure + inline CSS
css/style.css       Layout (mirrors PyQt5 desktop app)
js/map.js           Leaflet map module — markers, layers, fit-bounds
js/db.js            sql.js + pako wrapper:
                      snapToNode()       R*Tree bbox + Haversine nearest
                      getCurveAndGrid()  read BLOB, zlib-decompress, parse struct
                      chooseDepth()      policy selection
                      suggestAll()       async loop over all points
js/app.js           UI controller — step wiring, CSV parsing, table, export
```

**Dependencies (CDN, no npm):**

| Library | Version | Purpose |
|---|---|---|
| [Leaflet](https://leafletjs.com/) | 1.9.4 | Interactive map |
| [pako](https://nodeca.github.io/pako/) | 2.1.0 | zlib decompression of curve BLOBs |
| [sql.js](https://sql.js.org/) | 1.10.3 | SQLite in WebAssembly |

---

## Running Locally

No build step required. Serve `streetmask-web/` from any static file server:

```powershell
# Python
python -m http.server 8080 --directory C:\ProjectsCode\streetmask-web

# Node
npx serve C:\ProjectsCode\streetmask-web
```

Then open `http://localhost:8080`.

> **Note:** sql.js requires the `sql-wasm.wasm` file to be served over HTTP (not `file://`). A local server is needed; opening `index.html` directly will fail to load the WASM binary.

---

## Limitations

| Limitation | Detail |
|---|---|
| **500 MB browser limit** | sql.js loads the entire SQLite file into browser memory. Regional subsets only. |
| **No live verification** | Re-running the masking algorithm against a road network PBF requires the Python desktop app. |
| **No model mode yet** | The surrogate model (Phase 4) is not yet implemented in the browser. |
| **5 countries only** | The corpus currently covers NZ, FO, CA, NL, DE. Points outside these countries will not snap. |
| **500 m snap radius** | Points further than 500 m from any road node will fail with "No road node within 500 m". |

---

## Research Background

This tool is the web companion to the StreetMask geoprivacy system described in:

> Sharma, P., *et al.* "StreetMask: Road-Network k-Anonymity for Sensitive Address Points." *GIScience 2027* (submitted).

The masking algorithm, database schema, and privacy metrics are described in full in that paper. The corpus covers five countries and was used to validate the k-anonymity and k-inverse guarantees reported there.

---

## Licence

Code: MIT. See `LICENSE` *(to be added)*.  
Sample datasets: Synthetic — no real addresses. Free to use.  
OpenStreetMap data (road network): © OpenStreetMap contributors, [ODbL](https://www.openstreetmap.org/copyright).
