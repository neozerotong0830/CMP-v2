import { SITE_PRESETS } from './catalog.js';
import { esc } from './format.js';
import { machineNeedsLook, renderMapCard, renderSiteMapCard } from './pages.js';
import { getState } from './store.js';

let map = null;
let markerLayer = null;
let currentCtx = {
  selectedCode: '',
  selectedSite: '',
  mstatus: '',
  company: '',
  mtype: '',
  mode: 'auto', // 'auto' | 'sites' | 'units'
  q: '',
};

const ZOOM_EXPAND_THRESHOLD = 14;

export function destroyMap() {
  if (!map) return;
  map.remove();
  map = null;
  markerLayer = null;
}

export function getMapMode() {
  return currentCtx.mode;
}

export function setMapDisplayMode(mode) {
  currentCtx.mode = mode || 'auto';
  if (map) redrawMarkers(false);
}

export function filterMapSearch(q) {
  currentCtx.q = String(q || '');
  if (map) redrawMarkers(false);
}

export function filteredMapMachines(state, ctx = currentCtx) {
  const term = String(ctx.q || '').trim().toLowerCase();
  return (state.machines || []).filter((m) => {
    if (ctx.company && m.company !== ctx.company) return false;
    if (ctx.mtype && m.type !== ctx.mtype) return false;
    if (ctx.mstatus) {
      if (ctx.mstatus === 'alert') {
        if (!machineNeedsLook(state, m)) return false;
      } else if (m.status !== ctx.mstatus) {
        return false;
      }
    }
    if (term) {
      const hay = `${m.code} ${m.type} ${m.site} ${m.company} ${m.discipline} ${m.manufacturer} ${m.model} ${m.serial}`.toLowerCase();
      if (!hay.includes(term)) return false;
    }
    return true;
  });
}

export function groupMachinesBySite(state, machines) {
  const groups = new Map();
  for (const m of machines) {
    const key = m.site || '未指定地盤';
    if (!groups.has(key)) {
      const preset = SITE_PRESETS.find((s) => s.name === key);
      groups.set(key, {
        name: key,
        short: preset?.short || key.slice(0, 4),
        zone: preset?.zone || 'HK SECTOR',
        latSum: 0,
        lngSum: 0,
        presetLat: preset?.lat ?? null,
        presetLng: preset?.lng ?? null,
        machines: [],
        repairing: 0,
        alerts: 0,
        active: 0,
      });
    }
    const g = groups.get(key);
    g.machines.push(m);
    g.latSum += Number(m.lat) || 0;
    g.lngSum += Number(m.lng) || 0;
    if (m.status === '維修中') g.repairing += 1;
    if (m.status === '運作中') g.active += 1;
    if (machineNeedsLook(state, m)) g.alerts += 1;
  }

  const out = [...groups.values()].map((g) => {
    const count = g.machines.length;
    const lat = g.presetLat ?? (count ? g.latSum / count : 22.35);
    const lng = g.presetLng ?? (count ? g.lngSum / count : 114.15);
    g.machines.sort((a, b) => a.code.localeCompare(b.code));
    return { ...g, count, lat, lng };
  });

  out.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  return out;
}

/**
 * Arranges N machines at a site in pixel-exact elliptical rings using Leaflet's
 * projection so 64x26px machine pins NEVER overlap at any zoom level.
 */
function buildConcentricOffsets(siteGroups, zoom) {
  const placements = [];

  for (const site of siteGroups) {
    if (site.machines.length === 1) {
      const m = site.machines[0];
      placements.push({
        machine: m,
        site,
        lat: site.lat,
        lng: site.lng,
        originLat: site.lat,
        originLng: site.lng,
        ringed: false,
      });
      continue;
    }

    const centerPt = map ? map.project([site.lat, site.lng], zoom) : null;
    let index = 0;
    let ring = 1;
    while (index < site.machines.length) {
      const capacity = ring === 1 ? Math.min(6, site.machines.length) : ring === 2 ? 12 : ring * 6;
      const slice = site.machines.slice(index, index + capacity);
      const rxPx = 92 + (ring - 1) * 76;
      const ryPx = 56 + (ring - 1) * 46;
      const phaseOffset = ring % 2 === 0 ? Math.PI / slice.length : 0;

      slice.forEach((m, i) => {
        const angle = (2 * Math.PI * i) / slice.length - Math.PI / 2 + phaseOffset;
        let lat = site.lat;
        let lng = site.lng;
        if (centerPt && window.L) {
          const targetPt = window.L.point(
            centerPt.x + rxPx * Math.cos(angle),
            centerPt.y + ryPx * Math.sin(angle),
          );
          const ll = map.unproject(targetPt, zoom);
          lat = ll.lat;
          lng = ll.lng;
        }
        placements.push({
          machine: m,
          site,
          lat,
          lng,
          originLat: site.lat,
          originLng: site.lng,
          ringed: true,
        });
      });
      index += slice.length;
      ring += 1;
    }
  }
  return placements;
}

export function mountMap(opts = {}) {
  const el = document.getElementById('hk-map');
  if (!el) return;
  if (!window.L) {
    el.innerHTML = '<p class="ef-empty" style="padding:1.25rem">地圖模組尚未載入。請檢查網絡連線後再打開這一頁。</p>';
    return;
  }

  currentCtx = {
    ...currentCtx,
    selectedCode: opts.selectedCode || '',
    selectedSite: opts.selectedSite || '',
    mstatus: opts.mstatus || '',
    company: opts.company || '',
    mtype: opts.mtype || '',
    q: opts.q || '',
  };

  const state = getState();
  if (currentCtx.selectedCode && !currentCtx.selectedSite) {
    const found = state.machines.find((m) => m.code === currentCtx.selectedCode);
    if (found) currentCtx.selectedSite = found.site;
  }

  map = window.L.map(el, { zoomControl: true });
  window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; OpenStreetMap',
    maxZoom: 19,
  }).addTo(map);

  markerLayer = window.L.layerGroup().addTo(map);

  // Set initial viewport before drawing zoom-dependent layers
  const visible = filteredMapMachines(state, currentCtx);
  const sites = groupMachinesBySite(state, visible);

  const selectedMachine = currentCtx.selectedCode ? state.machines.find((m) => m.code === currentCtx.selectedCode) : null;
  const selectedSiteObj = currentCtx.selectedSite ? sites.find((s) => s.name === currentCtx.selectedSite) : null;

  if (selectedMachine) {
    const hostSite = sites.find((s) => s.name === selectedMachine.site);
    map.setView([hostSite ? hostSite.lat : Number(selectedMachine.lat), hostSite ? hostSite.lng : Number(selectedMachine.lng)], 15);
  } else if (selectedSiteObj) {
    map.setView([selectedSiteObj.lat, selectedSiteObj.lng], 14);
  } else if (sites.length > 1) {
    map.fitBounds(
      window.L.latLngBounds(sites.map((s) => [s.lat, s.lng])),
      { padding: [42, 42], maxZoom: 12 },
    );
  } else if (sites.length === 1) {
    map.setView([sites[0].lat, sites[0].lng], 13);
  } else {
    map.setView([22.37, 114.12], 11);
  }

  redrawMarkers(false);

  map.on('zoomend', () => {
    if (!map) return;
    redrawMarkers(false);
  });

  syncInspectorCard();
}

function shouldShowUnits(zoom) {
  if (currentCtx.mode === 'sites') return false;
  if (currentCtx.mode === 'units') return true;
  return zoom >= ZOOM_EXPAND_THRESHOLD;
}

function redrawMarkers(fit = false) {
  if (!map || !markerLayer) return;
  const state = getState();
  markerLayer.clearLayers();

  const visible = filteredMapMachines(state, currentCtx);
  const sites = groupMachinesBySite(state, visible);
  const zoom = map.getZoom() || 11;
  const showUnits = shouldShowUnits(zoom);

  // Update HUD layer status indicator
  const layerBadge = document.getElementById('map-layer-readout');
  if (layerBadge) {
    layerBadge.textContent = showUnits
      ? `ZOOM ${zoom} · 單機展開層 (${visible.length} 台)`
      : `ZOOM ${zoom} · 地盤戰術聚合層 (${sites.length} 個工區 / ${visible.length} 台)`;
  }

  document.querySelectorAll('[data-act="map-mode"]').forEach((btn) => {
    btn.setAttribute('aria-pressed', String(btn.dataset.mode === currentCtx.mode));
  });

  if (!showUnits) {
    for (const site of sites) {
      const isCurrent = site.name === currentCtx.selectedSite;
      const hasAlert = site.alerts > 0;
      const tier = site.count >= 10 ? 'is-large' : site.count >= 6 ? 'is-mid' : '';
      const alertPill = site.repairing
        ? `<span class="site-pin-warn">修 ${site.repairing}</span>`
        : hasAlert
          ? `<span class="site-pin-warn">警 ${site.alerts}</span>`
          : '<span class="site-pin-ok"></span>';

      const icon = window.L.divIcon({
        className: 'pin-wrap',
        html: `<div class="site-pin ${tier}${hasAlert ? ' has-alert' : ''}${isCurrent ? ' is-current' : ''}">
          <b class="site-pin-count">${site.count}</b>
          <span class="site-pin-name">${esc(site.short)}</span>
          ${alertPill}
        </div>`,
        iconSize: [112, 32],
        iconAnchor: [56, 16],
      });

      const marker = window.L.marker([site.lat, site.lng], {
        icon,
        keyboard: true,
        title: `${site.name}：共 ${site.count} 台機械`,
      }).addTo(markerLayer);

      marker.on('click', () => focusSite(site.name, false));
    }
  } else {
    // Draw site center hub anchors + concentric machine pins
    for (const site of sites) {
      if (site.machines.length > 1) {
        const hubIcon = window.L.divIcon({
          className: 'pin-wrap',
          html: `<div class="site-hub-anchor" title="${esc(site.name)} (${site.count} 台)">${esc(site.short)} · ${site.count}</div>`,
          iconSize: [76, 22],
          iconAnchor: [38, 11],
        });
        const hub = window.L.marker([site.lat, site.lng], {
          icon: hubIcon,
          interactive: true,
          zIndexOffset: 200,
        }).addTo(markerLayer);
        hub.on('click', () => focusSite(site.name, false));
      }
    }

    const placements = buildConcentricOffsets(sites, zoom);
    for (const item of placements) {
      const { machine, lat, lng, originLat, originLng, ringed } = item;
      if (ringed) {
        window.L.polyline(
          [
            [originLat, originLng],
            [lat, lng],
          ],
          { color: '#161616', weight: 1.4, opacity: 0.45, dashArray: '4 4' },
        ).addTo(markerLayer);
      }
      const look = machineNeedsLook(state, machine);
      const current = machine.code === currentCtx.selectedCode;
      const icon = window.L.divIcon({
        className: 'pin-wrap',
        html: `<div class="pin${look ? ' is-alert' : ''}${current ? ' is-current' : ''}">${esc(machine.code)}</div>`,
        iconSize: [64, 26],
        iconAnchor: [32, 13],
      });
      const marker = window.L.marker([lat, lng], {
        icon,
        keyboard: true,
        zIndexOffset: current ? 500 : look ? 300 : 100,
        title: `${machine.code} · ${machine.site} (${machine.status})`,
      }).addTo(markerLayer);
      marker.on('click', () => focusMachine(machine.code));
    }
  }

  if (fit && sites.length > 1) {
    map.fitBounds(
      window.L.latLngBounds(sites.map((s) => [s.lat, s.lng])),
      { padding: [42, 42], maxZoom: 12 },
    );
  }
}

function syncInspectorCard() {
  const card = document.getElementById('map-card');
  if (!card) return;
  const state = getState();
  if (currentCtx.selectedCode) {
    const machine = state.machines.find((m) => m.code === currentCtx.selectedCode);
    if (machine) {
      card.innerHTML = renderMapCard(machine, state);
      return;
    }
  }
  if (currentCtx.selectedSite) {
    const visible = filteredMapMachines(state, currentCtx);
    const sites = groupMachinesBySite(state, visible);
    const siteObj =
      sites.find((s) => s.name === currentCtx.selectedSite) ||
      groupMachinesBySite(state, state.machines).find((s) => s.name === currentCtx.selectedSite);
    if (siteObj) {
      card.innerHTML = renderSiteMapCard(siteObj, state);
      return;
    }
  }
  const visible = filteredMapMachines(state, currentCtx);
  const sites = groupMachinesBySite(state, visible);
  card.innerHTML = renderMapCard(null, state, sites);
}

export function resetMapBounds() {
  if (!map || !window.L) return;
  currentCtx.selectedCode = '';
  currentCtx.selectedSite = '';
  if (currentCtx.mode === 'units') currentCtx.mode = 'auto';
  const state = getState();
  const sites = groupMachinesBySite(state, filteredMapMachines(state, currentCtx));
  if (sites.length > 1) {
    map.fitBounds(
      window.L.latLngBounds(sites.map((s) => [s.lat, s.lng])),
      { padding: [42, 42], maxZoom: 12 },
    );
  }
  redrawMarkers(false);
  syncInspectorCard();
}

export function focusSite(siteName, expandUnits = false) {
  const state = getState();
  const sites = groupMachinesBySite(state, filteredMapMachines(state, currentCtx));
  const site =
    sites.find((s) => s.name === siteName) ||
    groupMachinesBySite(state, state.machines).find((s) => s.name === siteName);
  if (!site || !map) return;

  currentCtx.selectedSite = site.name;
  currentCtx.selectedCode = '';
  if (expandUnits) {
    if (currentCtx.mode === 'sites') currentCtx.mode = 'auto';
    map.setView([site.lat, site.lng], 15);
  } else {
    map.setView([site.lat, site.lng], Math.max(map.getZoom(), 13));
  }
  redrawMarkers(false);
  syncInspectorCard();

  document.querySelectorAll('[data-site-card]').forEach((el) => {
    el.classList.toggle('is-current', el.dataset.siteCard === site.name);
  });
}

export function focusMachine(code) {
  const state = getState();
  const machine = state.machines.find((item) => item.code === code);
  if (!machine || !map) return;

  currentCtx.selectedCode = machine.code;
  currentCtx.selectedSite = machine.site;
  if (currentCtx.mode === 'sites') currentCtx.mode = 'auto';

  const url = new URL(location.hash.slice(1) || '/map', 'http://local');
  url.searchParams.set('at', code);
  const next = `#${url.pathname}?${url.searchParams.toString()}`;
  if (location.hash !== next) history.replaceState(null, '', next);

  const sites = groupMachinesBySite(state, state.machines);
  const hostSite = sites.find((s) => s.name === machine.site);
  const targetLat = hostSite ? hostSite.lat : Number(machine.lat);
  const targetLng = hostSite ? hostSite.lng : Number(machine.lng);

  map.setView([targetLat, targetLng], Math.max(map.getZoom(), 15));
  redrawMarkers(false);
  syncInspectorCard();
}
