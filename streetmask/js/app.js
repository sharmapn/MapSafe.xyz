/* app.js — step controller */

const app = (() => {

  // ── State ──────────────────────────────────────────────────────────
  let _dbReady   = false;  // true once dbModule.open() succeeds
  let _points    = [];     // loaded user points
  let _background = [];    // background addresses around bbox
  let _country   = null;

  // ── Helpers ────────────────────────────────────────────────────────
  function setStatus(msg) {
    document.getElementById('status-label').textContent = msg;
  }
  function setBusy(on) {
    const pb = document.getElementById('progress-bar');
    pb.style.display = on ? 'block' : 'none';
    if (on) pb.removeAttribute('value'); else pb.value = 1;
  }
  function enable(id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.disabled = false;
    el.closest('fieldset')?.classList.remove('disabled');
  }
  function disable(id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.disabled = true;
  }
  function enableGroup(fieldsetId) {
    document.getElementById(fieldsetId)?.classList.remove('disabled');
    document.querySelectorAll(`#${fieldsetId} button, #${fieldsetId} input, #${fieldsetId} select`)
      .forEach(el => { if (!el.dataset.keepDisabled) el.disabled = false; });
  }
  function disableGroup(fieldsetId) {
    document.getElementById(fieldsetId)?.classList.add('disabled');
    document.querySelectorAll(`#${fieldsetId} button, #${fieldsetId} input, #${fieldsetId} select`)
      .forEach(el => el.disabled = true);
  }

  function parseCSV(text) {
    const lines = text.trim().split(/\r?\n/);
    if (!lines.length) throw new Error('Empty file');
    const header = lines[0].split(',').map(h => h.trim().toLowerCase().replace(/"/g, ''));
    const latCol = ['latitude','lat','y'].find(c => header.includes(c));
    const lonCol = ['longitude','lon','lng','long','x'].find(c => header.includes(c));
    const idCol  = ['id','point_id','name'].find(c => header.includes(c));
    if (!latCol || !lonCol) throw new Error('CSV must have latitude and longitude columns');
    const latI = header.indexOf(latCol);
    const lonI = header.indexOf(lonCol);
    const idI  = idCol ? header.indexOf(idCol) : -1;
    const points = [];
    for (let i = 1; i < lines.length; i++) {
      const row = lines[i].split(',').map(v => v.trim().replace(/"/g, ''));
      const lat = parseFloat(row[latI]);
      const lon = parseFloat(row[lonI]);
      if (isNaN(lat) || isNaN(lon)) continue;
      points.push({
        id:  idI >= 0 ? row[idI] : String(i),
        lat, lon,
        nodePk: null, nodeId: null, cellSize: null,
        snapM: null,  snapLabel: '',
        suggested: null, suggestedDepth: null, suggestedK: null,
        applied: null,
      });
    }
    if (!points.length) throw new Error('No valid rows in CSV');
    return points;
  }

  function refreshTable() {
    const tbody = document.getElementById('results-tbody');
    tbody.innerHTML = '';
    for (const p of _points) {
      const a = p.applied;
      const failed = p.suggestedDepth === null && p.snapLabel;
      const tr = document.createElement('tr');
      if (failed) tr.style.background = '#fff0f0';
      const pointCell = failed
        ? `<td title="${p.snapLabel}" style="color:#c0392b;">${p.id} ⚠</td>`
        : p.snapLabel
          ? `<td title="${p.snapLabel}">${p.id}</td>`
          : `<td>${p.id}</td>`;
      const dataCells = [
        p.nodeId ?? '—',
        p.cellSize ?? '—',
        p.snapM != null ? p.snapM.toFixed(0) : '—',
        a ? a.depth : (p.suggestedDepth ?? '—'),
        a ? a.euclidM.toFixed(0) : '—',
        a ? a.k : '—',
        a ? (a.kInv === '—' ? '—' : a.kInv) : '—',
        a ? (a.kInvAny === '—' ? '—' : a.kInvAny) : '—',
        p.suggested?.tau ?? '—',
        p.suggested?.alpha ?? '—',
        '—',
        '—',
      ].map(v => `<td>${v}</td>`).join('');
      tr.innerHTML = pointCell + dataCells;
      tbody.appendChild(tr);
    }
  }

  const MAX_SAFE_MB = 500;

  // ── Step 1a: Load database ─────────────────────────────────────────
  function onLoadDbClicked() {
    document.getElementById('file-db').click();
  }

  async function onDbFileSelected(input) {
    const file = input.files[0];
    if (!file) return;
    const mb = (file.size / 1e6).toFixed(0);
    if (file.size > MAX_SAFE_MB * 1e6) {
      document.getElementById('lbl-db').textContent =
        `${file.name} is ${mb} MB — too large to load in the browser (limit ~${MAX_SAFE_MB} MB). ` +
        `Use a regional subset or the desktop app for the full 14 GB database.`;
      document.getElementById('lbl-db').className = 'info-label warning';
      input.value = '';
      return;
    }
    setStatus(`Reading ${file.name} (${mb} MB) …`);
    setBusy(true);
    try {
      const buf = await file.arrayBuffer();
      setStatus(`Opening SQLite (${mb} MB) …`);
      await dbModule.open(new Uint8Array(buf));
      _dbReady = true;
      document.getElementById('lbl-db').textContent =
        `${file.name} (${mb} MB) — database ready.`;
      document.getElementById('lbl-db').className = 'info-label ok';
      if (_points.length) document.getElementById('btn-lookup').disabled = false;
      setStatus('Database loaded. Load a points CSV or choose a sample dataset.');
    } catch (err) {
      document.getElementById('lbl-db').textContent = `Failed: ${err.message}`;
      document.getElementById('lbl-db').className = 'info-label warning';
    } finally {
      setBusy(false);
      input.value = '';
    }
  }

  // ── Step 1b: Load CSV ──────────────────────────────────────────────
  function onLoadCsvClicked() {
    document.getElementById('file-csv').click();
  }

  function onCsvFileSelected(input) {
    const file = input.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = e => {
      try {
        _points = parseCSV(e.target.result);
        const n = _points.length;
        document.getElementById('lbl-csv').textContent =
          `${file.name}: ${n} point${n !== 1 ? 's' : ''} loaded.`;
        document.getElementById('lbl-csv').classList.remove('warning');
        map.showPoints(_points);
        enableGroup('grp-target');
        enableGroup('grp-lookup');
        enableGroup('grp-mask');
        enableGroup('grp-verify');
        // Keep mask and export disabled until lookup completes
        document.querySelectorAll('#grp-mask button, #grp-export button')
          .forEach(b => b.disabled = true);
        document.getElementById('btn-lookup').disabled = false;
        setStatus('');
        refreshTable();
      } catch (err) {
        document.getElementById('lbl-csv').textContent = 'Error: ' + err.message;
        document.getElementById('lbl-csv').classList.add('warning');
      }
    };
    reader.readAsText(file);
    input.value = '';
  }

  // ── Step 3: Lookup mode toggle ─────────────────────────────────────
  function onLookupModeChanged() {
    const isModel = document.getElementById('radio-model').checked;
    document.getElementById('model-file-row').style.display = isModel ? 'block' : 'none';
    document.getElementById('btn-lookup').textContent = isModel
      ? 'Suggest Depth From Model'
      : 'Suggest Masking From Database';
  }

  function onLoadModelClicked() {
    document.getElementById('file-model').click();
  }
  function onModelFileSelected(input) {
    const file = input.files[0];
    if (!file) return;
    document.getElementById('lbl-model-file').textContent =
      `${file.name} — model loaded (inference in Phase 3).`;
    input.value = '';
  }

  // ── Step 3: Lookup ────────────────────────────────────────────────
  async function onLookupClicked() {
    if (!_dbReady) { _demoLookup(); return; }

    const k          = parseInt(document.getElementById('inp-k').value, 10);
    const policyIdx  = parseInt(document.getElementById('sel-policy').value, 10);
    const reqInverse = document.getElementById('chk-inverse').checked;

    document.getElementById('btn-lookup').disabled = true;
    setBusy(true);
    setStatus(`Looking up ${_points.length} point(s)…`);

    try {
      const results = await dbModule.suggestAll(
        _points, k, policyIdx, reqInverse,
        (done, total) => setStatus(`Looked up ${done} / ${total}…`),
      );

      let nOk = 0, nFail = 0;
      for (const r of results) {
        const p = _points[r.idx];
        if (r.error) {
          nFail++;
          p.snapLabel = r.error; p._lookupResult = null;
          p.suggestedDepth = null; p.suggestedK = null;
        } else {
          nOk++;
          p.nodePk = r.nodePk; p.nodeId = r.nodeId;
          p.cellSize = r.cellSize; p.snapM = r.snapM;
          p.snapLabel = `${r.country} node ${r.nodeId}, snap ${r.snapM.toFixed(0)} m`;
          p.suggestedDepth = r.depth; p.suggestedK = r.kMin;
          p.suggested = { tau: null, alpha: null };
          p._lookupResult = r;
        }
      }

      const depths = _points.filter(p => p.suggestedDepth).map(p => p.suggestedDepth);
      const med = depths.length ? Math.round(depths.reduce((a,b)=>a+b,0)/depths.length) : '—';
      document.getElementById('lbl-lookup').textContent =
        `k ≥ ${k}: ${nOk} point(s) have a valid depth` +
        (nFail ? `, ${nFail} unreachable` : '') +
        (depths.length ? `. Max depth ${Math.max(...depths)}, median ${med}.` : '.');

      if (nOk) {
        document.getElementById('btn-mask').disabled = false;
        document.getElementById('grp-mask').classList.remove('disabled');
        document.querySelectorAll('#grp-mask button, #grp-mask input, #grp-mask select')
          .forEach(el => el.disabled = false);
      }
      refreshTable();
      setStatus('');
    } catch (err) {
      document.getElementById('lbl-lookup').textContent = 'Lookup failed: ' + err.message;
      document.getElementById('lbl-lookup').className = 'info-label warning';
      setStatus('');
    } finally {
      document.getElementById('btn-lookup').disabled = false;
      setBusy(false);
    }
  }

  function _demoLookup() {
    const k = parseInt(document.getElementById('inp-k').value, 10);
    for (const p of _points) {
      p.suggestedDepth = 10 + Math.floor(Math.random() * 20);
      p.suggestedK = k; p.suggested = { tau: null, alpha: null };
      p._lookupResult = null;
    }
    const depths = _points.map(p => p.suggestedDepth);
    document.getElementById('lbl-lookup').textContent =
      `k ≥ ${k}: max depth ${Math.max(...depths)}, median ${Math.round(depths.reduce((a,b)=>a+b,0)/depths.length)}. `
      + `(demo — load a database for real depths)`;
    document.getElementById('btn-mask').disabled = false;
    document.getElementById('grp-mask').classList.remove('disabled');
    document.querySelectorAll('#grp-mask button, #grp-mask input, #grp-mask select')
      .forEach(el => el.disabled = false);
    refreshTable();
    setStatus('');
  }

  // ── Step 4: Mask ──────────────────────────────────────────────────
  function onMaskClicked() {
    const uniform = document.getElementById('chk-uniform').checked;
    const depths  = _points.filter(p => p.suggestedDepth).map(p => p.suggestedDepth);
    if (!depths.length) return;
    const uniformDepth = Math.max(...depths);
    for (const p of _points) {
      if (!p.suggestedDepth && !uniform) continue;
      const r = p._lookupResult;
      if (r) {
        // Real database result — use exact masked node coordinates
        const d = uniform ? uniformDepth : r.depth;
        // If uniform override: re-pick from curve at the uniform depth
        let maskedLon = r.maskedLon, maskedLat = r.maskedLat, euclidM = r.euclidM, kMin = r.kMin, kInv = r.kInv, kInvAny = r.kInvAny;
        if (uniform && p.nodePk) {
          try {
            const cg = dbModule.getCurveAndGrid(p.nodePk, p._lookupResult.nodePk);
            const idx = cg ? cg.grid.indexOf(d) : -1;
            if (idx >= 0) {
              const rec = cg.curve[idx];
              maskedLon = rec.masked_lon; maskedLat = rec.masked_lat;
              euclidM = rec.node_euclid_m; kMin = rec.k_min; kInv = rec.k_inv; kInvAny = rec.k_inv_any;
            }
          } catch (_) {}
        }
        p.applied = {
          depth: d, maskedLat, maskedLon, euclidM,
          k: kMin, kInv, kInvAny,
        };
      } else {
        // Demo mode — random offset placeholder
        const d = uniform ? uniformDepth : (p.suggestedDepth || uniformDepth);
        const angle = Math.random() * 2 * Math.PI;
        const dist  = 200 + Math.random() * 400;
        const dLat  = (dist / 111320) * Math.cos(angle);
        const dLon  = (dist / (111320 * Math.cos(p.lat * Math.PI / 180))) * Math.sin(angle);
        p.applied = {
          depth: d, maskedLat: p.lat + dLat, maskedLon: p.lon + dLon,
          euclidM: dist, k: p.suggestedK || parseInt(document.getElementById('inp-k').value, 10),
          kInv: '—', kInvAny: '—',
        };
      }
    }
    const ks    = _points.filter(p=>p.applied).map(p => p.applied.k);
    const disps = _points.filter(p=>p.applied).map(p => p.applied.euclidM);
    document.getElementById('lbl-mask').textContent =
      `Masked ${_points.filter(p=>p.applied).length} point(s): `
      + `guaranteed k min ${Math.min(...ks)}, median ${Math.round(disps.reduce((a,b)=>a+b,0)/disps.length)} m displacement.`;
    map.showMasked(_points);
    document.getElementById('btn-export').disabled = false;
    document.getElementById('btn-export').closest('fieldset').classList.remove('disabled');
    refreshTable();
  }

  const SAMPLES = {
    wellington: [
      {id:'wtn_1', lat:-41.2865, lon:174.7762}, {id:'wtn_2', lat:-41.2920, lon:174.7810},
      {id:'wtn_3', lat:-41.2840, lon:174.7730}, {id:'wtn_4', lat:-41.2900, lon:174.7680},
      {id:'wtn_5', lat:-41.2780, lon:174.7800}, {id:'wtn_6', lat:-41.2960, lon:174.7750},
      {id:'wtn_7', lat:-41.2830, lon:174.7840}, {id:'wtn_8', lat:-41.2870, lon:174.7700},
      {id:'wtn_9', lat:-41.2810, lon:174.7760}, {id:'wtn_10',lat:-41.2950, lon:174.7820},
    ],
    torshavn: [
      {id:'fo_1', lat:62.0107, lon:-6.7741}, {id:'fo_2', lat:62.0145, lon:-6.7680},
      {id:'fo_3', lat:62.0080, lon:-6.7810}, {id:'fo_4', lat:62.0170, lon:-6.7760},
      {id:'fo_5', lat:62.0060, lon:-6.7700}, {id:'fo_6', lat:62.0130, lon:-6.7850},
      {id:'fo_7', lat:62.0200, lon:-6.7720}, {id:'fo_8', lat:62.0090, lon:-6.7640},
    ],
    ottawa: [
      {id:'ott_1', lat:45.4215, lon:-75.6919}, {id:'ott_2', lat:45.4250, lon:-75.6980},
      {id:'ott_3', lat:45.4180, lon:-75.6860}, {id:'ott_4', lat:45.4300, lon:-75.6940},
      {id:'ott_5', lat:45.4160, lon:-75.7020}, {id:'ott_6', lat:45.4270, lon:-75.6830},
      {id:'ott_7', lat:45.4230, lon:-75.7060}, {id:'ott_8', lat:45.4140, lon:-75.6900},
      {id:'ott_9', lat:45.4310, lon:-75.6870}, {id:'ott_10',lat:45.4190, lon:-75.7000},
    ],
  };

  function _saveFile(filename, text) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
    a.download = filename;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
  }

  function loadSample(name) {
    const pts = SAMPLES[name];
    if (!pts) return;
    _points = pts.map(p => ({
      id: p.id, lat: p.lat, lon: p.lon,
      nodePk: null, nodeId: null, cellSize: null,
      snapM: null, snapLabel: '', suggested: null,
      suggestedDepth: null, suggestedK: null, applied: null,
    }));
    const label = {wellington:'Wellington, NZ', torshavn:'Tórshavn, FO', ottawa:'Ottawa, CA'}[name];
    document.getElementById('lbl-csv').textContent = `Sample: ${label} (• ${pts.length} points loaded)`;
    document.getElementById('lbl-csv').className = 'info-label ok';
    map.showPoints(_points);
    enableGroup('grp-target');
    enableGroup('grp-lookup');
    document.querySelectorAll('#grp-mask button, #grp-export button').forEach(b => b.disabled = true);
    document.getElementById('grp-mask').classList.add('disabled');
    document.getElementById('grp-export').classList.add('disabled');
    document.getElementById('btn-lookup').disabled = false;
    map.clearMasked();
    setStatus('');
    refreshTable();
  }

  // ── Step 6: Export ─────────────────────────────────────────────────
  function onExportClicked() {
    const header = [
      'point_id','original_lat','original_lon',
      'masked_lat','masked_lon',
      'road_node_osm_id','country','cell_size','snap_m',
      'depth','displacement_m',
      'k_guaranteed','k_inverse','k_inv_depth_unknown',
      'status',
    ];
    const rows = _points.map(p => {
      if (!p.applied) {
        // Not masked — include original coords with blanks and an error/status note
        const status = p._lookupResult === undefined ? 'not_looked_up'
          : (p.snapLabel && !p.nodeId ? p.snapLabel : 'no_valid_depth');
        return [p.id, p.lat, p.lon, '', '', p.nodeId??'', p._lookupResult?.country??'',
                p.cellSize??'', p.snapM!=null?p.snapM.toFixed(0):'',
                '', '', '', '', '', status];
      }
      const a = p.applied;
      return [
        p.id, p.lat, p.lon,
        a.maskedLat.toFixed(7), a.maskedLon.toFixed(7),
        p.nodeId??'', p._lookupResult?.country??'', p.cellSize??'',
        p.snapM!=null ? p.snapM.toFixed(0) : '',
        a.depth, a.euclidM.toFixed(0),
        a.k, a.kInv??'', a.kInvAny??'',
        'ok',
      ];
    });
    _saveFile('masked_points.csv', [header, ...rows].map(r => r.join(',')).join('\n'));
  }

  return {
    onLoadDbClicked, onDbFileSelected,
    onLoadCsvClicked, onCsvFileSelected,
    onLookupModeChanged, onLoadModelClicked, onModelFileSelected,
    onLookupClicked, onMaskClicked, onExportClicked, loadSample,
  };
})();
