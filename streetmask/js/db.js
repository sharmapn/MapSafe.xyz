/* db.js — sql.js + pako wrappers for the StreetMask SQLite database (Phase 2)
 *
 * Schema (from node_store.py):
 *   node_curve (node_pk PK, run_id, country, node_id, lon, lat, cell_size,
 *               cell_max_snap_m, curve BLOB, trace BLOB)
 *   node_rtree  R*Tree: id=node_pk, min_lon=max_lon=lon, min_lat=max_lat=lat
 *   mask_run    (run_id PK, country, depth_grid JSON, ...)
 *
 * NODE_CURVE_DTYPE per depth (45 bytes, little-endian):
 *   masked_node  int64  @ 0
 *   masked_lon   f64    @ 8
 *   masked_lat   f64    @ 16
 *   network_m    f32    @ 24
 *   node_euclid_m f32   @ 28
 *   k_min        int32  @ 32
 *   k_inv        int32  @ 36
 *   k_inv_any    int32  @ 40
 *   feasible     int8   @ 44
 */

const dbModule = (() => {
  const RECORD_SIZE      = 45;
  const METRES_PER_LAT   = 111320;
  const DEFAULT_WITHIN_M = 500;

  let _db        = null;   // sql.js Database instance
  let _gridCache = {};     // run_id (string) -> int[]

  // ── sql.js initialisation ─────────────────────────────────────────
  async function open(uint8array) {
    if (!window.initSqlJs) throw new Error('sql.js not loaded');
    const SQL = await initSqlJs({
      locateFile: f => `https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.10.3/${f}`,
    });
    if (_db) { try { _db.close(); } catch (_) {} }
    _db = new SQL.Database(uint8array);
    _gridCache = {};
    return _db;
  }

  function getDb() {
    if (!_db) throw new Error('No database open');
    return _db;
  }

  // ── curve BLOB parsing ─────────────────────────────────────────────
  function unpackCurve(blobU8) {
    // Format: b"n1" + zlib-compressed NODE_CURVE_DTYPE array
    if (blobU8[0] !== 0x6e || blobU8[1] !== 0x31)
      throw new Error('Unknown curve format: ' + blobU8[0] + ',' + blobU8[1]);
    const bytes = pako.inflate(blobU8.slice(2));
    const G   = (bytes.byteLength / RECORD_SIZE) | 0;
    const dv  = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const recs = new Array(G);
    for (let i = 0; i < G; i++) {
      const o = i * RECORD_SIZE;
      // BigInt for masked_node (OSM id may exceed 2^53); convert to Number for display
      const hi = dv.getInt32(o + 4, true), lo = dv.getUint32(o, true);
      recs[i] = {
        masked_node:    hi * 0x100000000 + lo,         // approx – ok for display
        masked_lon:     dv.getFloat64(o + 8,  true),
        masked_lat:     dv.getFloat64(o + 16, true),
        network_m:      dv.getFloat32(o + 24, true),
        node_euclid_m:  dv.getFloat32(o + 28, true),
        k_min:          dv.getInt32  (o + 32, true),
        k_inv:          dv.getInt32  (o + 36, true),
        k_inv_any:      dv.getInt32  (o + 40, true),
        feasible:       dv.getInt8   (o + 44),
      };
    }
    return recs;
  }

  // ── depth grid ─────────────────────────────────────────────────────
  function getDepthGrid(runId) {
    const key = String(runId);
    if (_gridCache[key] !== undefined) return _gridCache[key];
    try {
      const res = getDb().exec('SELECT depth_grid FROM mask_run WHERE run_id = ?', [runId]);
      if (res.length && res[0].values.length) {
        const grid = JSON.parse(res[0].values[0][0]);
        _gridCache[key] = grid;
        return grid;
      }
    } catch (_) {}
    return null;   // mask_run not present in slim store; caller builds fallback
  }

  // Build a default grid [3..G+2] when mask_run is absent
  function fallbackGrid(G) {
    return Array.from({ length: G }, (_, i) => i + 3);
  }

  // ── Haversine ─────────────────────────────────────────────────────
  function haversineM(lon1, lat1, lon2, lat2) {
    const R = 6371000;
    const φ1 = lat1 * Math.PI / 180, φ2 = lat2 * Math.PI / 180;
    const Δφ = (lat2 - lat1) * Math.PI / 180;
    const Δλ = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(Δφ/2)**2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ/2)**2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  // ── nearest-node lookup ───────────────────────────────────────────
  function snapToNode(lon, lat, country = null, withinM = DEFAULT_WITHIN_M) {
    const dlat = withinM / METRES_PER_LAT;
    const dlon = dlat / Math.max(0.05, Math.cos(lat * Math.PI / 180));

    let sql =
      `SELECT n.node_pk, n.node_id, n.country, n.lon, n.lat,
              n.cell_size, n.cell_max_snap_m, n.run_id
       FROM node_rtree r JOIN node_curve n ON n.node_pk = r.id
       WHERE r.min_lon >= ? AND r.max_lon <= ?
         AND r.min_lat >= ? AND r.max_lat <= ?`;
    const params = [lon - dlon, lon + dlon, lat - dlat, lat + dlat];
    if (country) { sql += ' AND n.country = ?'; params.push(country.toUpperCase()); }

    const res = getDb().exec(sql, params);
    if (!res.length || !res[0].values.length) return null;

    const cols = res[0].columns;
    const rows = res[0].values.map(v => {
      const r = {};
      cols.forEach((c, i) => r[c] = v[i]);
      return r;
    });

    let best = null, bestD = Infinity;
    for (const row of rows) {
      const d = haversineM(row.lon, row.lat, lon, lat);
      if (d < bestD) { bestD = d; best = row; }
    }
    return (best && bestD <= withinM) ? { ...best, snapM: bestD } : null;
  }

  // ── curve + grid for one node ─────────────────────────────────────
  function getCurveAndGrid(nodePk, runId) {
    const res = getDb().exec('SELECT curve FROM node_curve WHERE node_pk = ?', [nodePk]);
    if (!res.length || !res[0].values.length) return null;
    const blob = res[0].values[0][0];   // sql.js returns BLOBs as Uint8Array
    if (!(blob instanceof Uint8Array)) return null;
    const curve = unpackCurve(blob);
    const grid  = getDepthGrid(runId) || fallbackGrid(curve.length);
    return { grid, curve };
  }

  // ── choose depth (mirrors node_store.choose_depth) ────────────────
  //   policyIdx: 0=min, 1=random_low, 2=random_capped, 3=random
  function chooseDepth(grid, curve, kTarget, policyIdx, requireInverse = true) {
    const nLow = 5, capFactor = 2.0, capMinM = 100.0, minDepth = 3;
    const ok = [];
    for (let j = 0; j < grid.length; j++) {
      const r = curve[j];
      if (!r.feasible) continue;
      if (grid[j] < minDepth) continue;
      if (r.k_min < kTarget) continue;
      if (requireInverse && r.k_inv < kTarget) continue;
      ok.push(j);
    }
    if (!ok.length) return null;
    if (policyIdx === 0) return ok[0];

    const minE = curve[ok[0]].node_euclid_m;
    if (policyIdx === 1) {
      const pool = ok.slice(0, nLow);
      return pool[(Math.random() * pool.length) | 0];
    }
    if (policyIdx === 2) {
      const cap  = Math.max(capFactor * minE, minE + capMinM);
      const pool = ok.filter(j => curve[j].node_euclid_m <= cap);
      const draw = pool.length ? pool : [ok[0]];
      return draw[(Math.random() * draw.length) | 0];
    }
    // policyIdx === 3: random
    return ok[(Math.random() * ok.length) | 0];
  }

  // ── suggest all points ─────────────────────────────────────────────
  async function suggestAll(points, kTarget, policyIdx, requireInverse, onProgress) {
    const out = [];
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      let entry = { idx: i };
      try {
        const node = snapToNode(p.lon, p.lat);
        if (!node) { entry.error = 'No road node within 500 m'; out.push(entry); continue; }

        const cg = getCurveAndGrid(node.node_pk, node.run_id);
        if (!cg) { entry.error = 'Curve not found'; out.push(entry); continue; }

        const j = chooseDepth(cg.grid, cg.curve, kTarget, policyIdx, requireInverse);
        if (j === null) { entry.error = `k ≥ ${kTarget} unreachable at this location`; out.push(entry); continue; }

        const rec = cg.curve[j];
        entry = {
          idx:          i,
          nodePk:       node.node_pk,
          nodeId:       node.node_id,
          country:      node.country,
          cellSize:     node.cell_size,
          snapM:        node.snapM,
          depth:        cg.grid[j],
          maskedNode:   rec.masked_node,
          maskedLon:    rec.masked_lon,
          maskedLat:    rec.masked_lat,
          networkM:     rec.network_m,
          euclidM:      rec.node_euclid_m,
          kMin:         rec.k_min,
          kInv:         rec.k_inv,
          kInvAny:      rec.k_inv_any,
        };
      } catch (err) {
        entry.error = err.message;
      }
      out.push(entry);
      if (onProgress) onProgress(i + 1, points.length);
      // yield to UI thread every 20 points
      if ((i & 19) === 19) await new Promise(r => setTimeout(r, 0));
    }
    return out;
  }

  return { open, snapToNode, getCurveAndGrid, chooseDepth, suggestAll };
})();
