/* map.js — Leaflet map, markers and layers */

const map = (() => {
  let _map = null;
  let _originLayer = null;
  let _maskedLayer = null;
  let _backgroundLayer = null;
  let _showBackground = true;

  function init() {
    _map = L.map('map').setView([20, 0], 2);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19,
    }).addTo(_map);

    _originLayer     = L.layerGroup().addTo(_map);
    _maskedLayer     = L.layerGroup().addTo(_map);
    _backgroundLayer = L.layerGroup().addTo(_map);

    const overlays = {
      'Original points':  _originLayer,
      'Masked points':    _maskedLayer,
      'Background addresses': _backgroundLayer,
    };
    L.control.layers(null, overlays, { collapsed: false }).addTo(_map);
  }

  function showPoints(points) {
    _originLayer.clearLayers();
    if (!points.length) return;
    const bounds = [];
    for (const p of points) {
      const popup = `<b>${p.id}</b><br>${p.lat.toFixed(6)}, ${p.lon.toFixed(6)}`
        + (p.snapLabel ? `<br><small>${p.snapLabel}</small>` : '');
      L.circleMarker([p.lat, p.lon], {
        radius: 7, color: '#1a6fbc', fillColor: '#2196f3', fillOpacity: 0.85, weight: 2,
      }).bindPopup(popup).bindTooltip(p.id).addTo(_originLayer);
      bounds.push([p.lat, p.lon]);
    }
    _map.fitBounds(bounds, { padding: [40, 40] });
  }

  function showMasked(points) {
    _maskedLayer.clearLayers();
    for (const p of points) {
      if (!p.applied) continue;
      const a = p.applied;
      const popup = `<b>${p.id}</b> → masked<br>depth ${a.depth}, k ≥ ${a.k}, disp. ${a.euclidM.toFixed(0)} m`;
      // Line from original to masked
      L.polyline([[p.lat, p.lon], [a.maskedLat, a.maskedLon]],
        { color: '#d32f2f', weight: 1.5, opacity: 0.7 }).addTo(_maskedLayer);
      // Masked node marker
      L.circleMarker([a.maskedLat, a.maskedLon], {
        radius: 7, color: '#b71c1c', fillColor: '#f44336', fillOpacity: 0.9, weight: 2,
      }).bindPopup(popup).bindTooltip(`masked ${p.id}: depth ${a.depth}, k ≥ ${a.k}`)
        .addTo(_maskedLayer);
      // k-anonymity radius circle
      L.circle([a.maskedLat, a.maskedLon], {
        radius: a.euclidM, color: '#d32f2f', weight: 1, fillOpacity: 0, opacity: 0.35,
      }).bindTooltip(`k-anonymity radius ${a.euclidM.toFixed(0)} m`).addTo(_maskedLayer);
    }
  }

  function showBackground(addresses) {
    _backgroundLayer.clearLayers();
    if (!_showBackground || !addresses.length) return;
    const sample = addresses.length > 4000
      ? addresses.filter((_, i) => i % Math.ceil(addresses.length / 4000) === 0)
      : addresses;
    for (const a of sample) {
      L.circleMarker([a.lat, a.lon], {
        radius: 2, color: '#757575', fillColor: '#9e9e9e', fillOpacity: 0.5, weight: 0,
      }).addTo(_backgroundLayer);
    }
  }

  function toggleBackground() {
    _showBackground = document.getElementById('chk-background').checked;
    // Re-render handled by app after toggle
  }

  function clearMasked() { _maskedLayer.clearLayers(); }
  function clearBackground() { _backgroundLayer.clearLayers(); }

  return { init, showPoints, showMasked, showBackground, toggleBackground, clearMasked, clearBackground };
})();

document.addEventListener('DOMContentLoaded', () => map.init());
