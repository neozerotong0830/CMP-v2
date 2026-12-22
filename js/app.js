import { drawDial } from '../assets/dial.js';
import { closeDialog, toast, wireReadouts } from '../assets/fx.js';
import {
  CERT_FORMS,
  COMPANIES,
  DISCIPLINES,
  DOC_KINDS,
  REPAIR_TYPES,
  ROLES,
  SITE_PRESETS,
  STATUSES,
} from './catalog.js';
import { applyHourLink, canMount, engineIsRepairing, meterPunch, PM_TIERS, trailStamp } from './engines.js';
import {
  applyHoursCsvImport,
  downloadHoursImportTemplate,
  downloadJsonBackup,
  exportCertsCsv,
  exportDrillsCsv,
  exportHoursCsv,
  exportMachinesCsv,
  exportRepairsCsv,
  exportSiteToolsCsv,
  exportTransfersCsv,
  parseAndRestoreBackup,
  previewHoursCsvImport,
} from './export.js';
import { esc, fmtMinutes, safeSrc, splitShift, today, uid } from './format.js';
import { clearMediaVault, initMediaVault, putMedia } from './idb.js';
import {
  destroyMap,
  filterMapSearch,
  focusMachine,
  focusSite,
  mountMap,
  resetMapBounds,
  setMapDisplayMode,
} from './map.js';
import { mountOrgCanvas } from './orgcanvas.js';
import {
  drillWearInfo,
  dueCertificates,
  fleetDial,
  renderAlertSheet,
  renderCasingActionDialog,
  renderCasingPieceDialog,
  renderDataVault,
  renderHoursImportPreview,
  renderOrgGroupsDialog,
  renderRodActionDialog,
  renderRoute,
  renderSpotlight,
  renderTransferDetailDialog,
  renderTransferNewDialog,
  renderTransferStepDialog,
  toolComplianceInfo,
} from './pages.js';
import {
  commit,
  currentUserId,
  descendants,
  drillByCode,
  drillById,
  engineByCode,
  engineById,
  getState,
  init,
  machineByCode,
  machineById,
  machineTypeByCode,
  newId,
  nextDrillCode,
  nextEngineCode,
  nextMachineCode,
  nextRepairNumber,
  nextToolCode,
  nextTransferNumber,
  personById,
   repairByNumber,
  replaceState,
  resetData,
  setCurrentUser,
  staffIdsOf,
  toolByCode,
  toolById,
  transferById,
} from './store.js';
import { mountWeather } from './weather.js';

const TITLES = {
  overview: '指揮台',
  machines: '機械設備',
  engines: '動力引擎',
  drills: '鑽具',
  electrical: '電器',
  tools: '地盤工具',
  repairs: '維修與機鐘',
  hours: '維修與機鐘',
  transfers: '設備調動',
  fleet: '設備總覽',
  map: '地圖分佈',
  papers: '證書及文件',
  dept: '部門組織圖',
  users: '人員管理',
  stores: '物資倉務',
};

let draft = null;
let meterDraft = null;
let formCache = null;
let specRows = [];
let specTouched = false;
let specFocus = false;
let pendingTypePreview;
let notice = '';
let listQ = '';
let mapQ = '';
let lastPath = '';
let lastView = '';
let entered = false;
let viewMode = localStorage.getItem('ckw-view-mode') === 'table' ? 'table' : 'cards';
let dossierTab = '';
let specsExpanded = false;
let galleryDraft = { takenOn: '', note: '', staged: [] };
let galleryOpen = {};
let galleryEditing = '';
let repairPicker = { q: '', type: '', site: '' };
let meterPicker = { q: '', type: '' };
let pendingHoursImport = null;
const photoFocus = {};

const state = init();

const main = document.getElementById('app');
const cmd = document.getElementById('cmd');
const side = document.getElementById('side');
const tab = document.getElementById('tab');

window.addEventListener('hashchange', () => render());
document.addEventListener('click', onClick);
document.addEventListener('change', onChange);
document.addEventListener('input', onInput);
document.addEventListener('submit', (event) => event.preventDefault());
document.addEventListener('keydown', onKeyDown);
document.addEventListener('dragover', onGalleryDragOver);
document.addEventListener('dragleave', onGalleryDragLeave);
document.addEventListener('drop', onGalleryDrop);

for (const id of ['sheet', 'ask', 'preview', 'spot']) {
  const dialog = document.getElementById(id);
  if (!dialog) continue;
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    closeDialog(dialog);
  });
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) closeDialog(dialog);
  });
}

if (!location.hash) history.replaceState(null, '', '#/');
render();
initMediaVault(state, () => {
  commit();
  render();
});
pushNotify();

function onKeyDown(event) {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    openSpotlight();
    return;
  }
  const dialog = document.getElementById('preview');
  if (!dialog?.open) return;
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
  const dir = event.key === 'ArrowLeft' ? '-1' : '1';
  const button = dialog.querySelector(`[data-act="photo-step"][data-dir="${dir}"]`);
  if (!button || button.disabled) return;
  event.preventDefault();
  button.click();
}

function parseHash() {
  const raw = location.hash.startsWith('#') ? location.hash.slice(1) : '/';
  const [pathPart, qs] = raw.split('?');
  const path = pathPart.startsWith('/') ? pathPart : `/${pathPart}`;
  const parts = path.split('/').filter(Boolean);
  const query = Object.fromEntries(new URLSearchParams(qs || ''));
  return { path: path || '/', parts, query };
}

function render() {
  const route = parseHash();
  const viewKey = `${route.path}|${route.query.person || ''}|${route.query.machine || ''}|${route.query.engine || ''}|${route.query.drill || ''}|${route.query.tool || ''}|${route.query.cat || ''}|${route.query.tab || ''}|${route.query.kind || ''}|${route.query.status || ''}|${route.query.alert || ''}|${route.query.tsite || ''}|${route.query.tcert || ''}|${route.query.type || ''}|${route.query.at || ''}|${route.query.site || ''}|${route.query.mstatus || ''}|${route.query.mtype || ''}|${route.query.company || ''}|${route.query.sort || ''}|${route.query.view || ''}|${route.query.page || ''}|${route.query.all || ''}|${route.query.cstatus || ''}|${route.query.cgroup || ''}`;
  const pathChanged = route.path !== lastPath;
  const viewChanged = viewKey !== lastView;
  if (pathChanged) {
    lastPath = route.path;
    listQ = '';
    mapQ = '';
    dossierTab = '';
    specsExpanded = false;
    galleryDraft = { takenOn: '', note: '', staged: [] };
    galleryOpen = {};
    galleryEditing = '';
    repairPicker = { q: '', type: '', site: '' };
    meterPicker = { q: '', type: '' };
    window.scrollTo({ top: 0, behavior: 'instant' });
  }
  if (viewChanged) {
    lastView = viewKey;
    formCache = null;
    notice = '';
    setupDraft(route);
    setupSpecs(route);
    setupMeter(route);
    entered = true;
    for (const id of ['preview', 'sheet', 'spot']) {
      const dialog = document.getElementById(id);
      if (dialog?.open) closeDialog(dialog);
    }
  }
  destroyMap();
  const user = personById(currentUserId());
  const due = dueCertificates(state).length;
  paintChrome(route, user, due);
  const machineCode = route.parts[0] === 'machines' ? route.parts[1] : '';
  const focused = machineCode ? machineByCode(machineCode) : null;
  main.innerHTML = renderRoute(route, {
    state,
    user,
    draft,
    formCache,
    notice,
    q: listQ,
    mapQ,
    routeQuery: route.query,
    photoId: photoFocus[focused?.id] || '',
    specRows,
    typePreview: pendingTypePreview,
    meterDraft,
    viewMode,
    dossierTab,
    specsExpanded,
    galleryDraft,
    galleryOpen,
    galleryEditing,
    repairPicker,
    meterPicker,
  });
  document.title = `${TITLES[route.parts[0]] || '指揮台'} // 機械部管理系統`;
  if (!route.parts[0]) mountWeather(main);
  if (route.parts[0] === 'fleet') {
    const dial = main.querySelector('[data-dial]');
    if (dial) drawDial(dial, fleetDial(state, route.query.company || ''));
  }
  if (route.parts[0] === 'map') {
    mountMap({
      selectedCode: route.query.at || '',
      selectedSite: route.query.site || '',
      mstatus: route.query.mstatus || '',
      company: route.query.company || '',
      mtype: route.query.mtype || '',
      q: mapQ,
    });
  }
  if (route.parts[0] === 'dept') {
    mountOrgCanvas(main);
  }
  if (specFocus) {
    specFocus = false;
    const labels = main.querySelectorAll('[name="specLabel"], [name="fieldLabel"]');
    labels[labels.length - 1]?.focus();
  }
  applySearch();
  if (entered) {
    entered = false;
    wireReadouts(main);
    main.querySelector('h1')?.focus({ preventScroll: true });
  }
}

function paintChrome(route, user, due) {
  const section = route.parts[0] || 'overview';
  const item = (id, zh, en, href, count = 0, opts = {}) => {
    const current = Array.isArray(opts.match) ? opts.match.includes(section) : section === id;
    const classes = ['sub'];
    if (opts.nest) classes.push('nest');
    if (opts.staged) classes.push('is-staged');
    const badge = count
      ? `<span class="n">${count}</span>`
      : opts.staged
        ? '<span class="tag-staged">待開放</span>'
        : '';
    return `<a class="${classes.join(' ')}" href="${href}" ${current ? 'aria-current="page"' : ''}>${esc(zh)}<small>${esc(en)}</small>${badge}</a>`;
  };
  const block = (no, zh, en) => `<p class="group"><small>// ${esc(no)} ${esc(en)}</small><strong>${esc(zh)}</strong></p>`;
  const homeCurrent = section === 'overview' ? ' aria-current="page"' : '';
  const repairing = state.machines.filter((machine) => machine.status === '維修中').length;
  const engineAlerts = (state.engines || []).filter((engine) => engineIsRepairing(engine, state.repairs)).length;
  const drillAlerts = (state.drills || []).filter((d) => d.status !== '報廢' && drillWearInfo(d).needsAlert).length;
  const toolAlerts = (state.siteTools || []).filter((t) => t.status !== '報廢' && toolComplianceInfo(t).alert).length;
  const activeTransfers = (state.transfers || []).filter((t) => t.status === 'pending' || t.status === 'in_transit').length;
  const openRepairs = state.repairs.filter((item) => item.status === 'open').length;

  side.innerHTML = `<a class="brand" href="#/"><span class="seal" aria-hidden="true">機</span><span><small>ENDFIELD // PLANT</small>機械部系統</span></a>
    <a class="head-link" href="#/"${homeCurrent}><small>// 01 Command Deck</small>戰術指揮台</a>
    ${block('02', '設備與運維', 'Fleet & Ops')}
    ${item('fleet', '設備總覽', 'Overview Console', '#/fleet', repairing)}
    ${item('machines', '機械名冊', 'Machines', '#/machines')}
    ${item('engines', '動力引擎', 'Engines', '#/engines', engineAlerts, { nest: true })}
    ${item('map', '地圖分佈', 'Sector Map', '#/map')}
    ${item('transfers', '設備調動', 'Mobilization', '#/transfers', activeTransfers)}
    ${item('repairs', '維修與機鐘', 'Repairs & Hours', '#/repairs', openRepairs, { match: ['repairs', 'hours'] })}
    ${item('drills', '鑽具設備', 'Drilling Tool', '#/drills', drillAlerts)}
    ${item('electrical', '電器設備', 'Electrical', '#/electrical', 0, { staged: true })}
    ${item('tools', '地盤工具', 'Site Tool', '#/tools', toolAlerts)}
    ${block('03', '後勤與合規', 'Logistics')}
    ${item('papers', '證書及圖紙', 'Certificates & Docs', '#/papers', due)}
    ${item('stores', '物資倉務', 'Spare Stores', '#/stores', 0, { staged: true })}
    ${block('04', '部門編制', 'Department')}
    ${item('dept', '部門組織圖', 'Organization', '#/dept')}
    ${item('users', '人員管理', 'Personnel', '#/users')}
    <div class="side-foot"><b></b>AIC.LOCAL // IDB VAULT<br/>HK CONSTRUCTION SECTOR</div>`;

  const roleInfo = ROLES.find((r) => r.code === user?.role);
  const people = state.people
    .map((person) => `<option value="${esc(person.id)}"${person.id === user?.id ? ' selected' : ''}>${esc(person.name)}</option>`)
    .join('');
  const dark =
    document.documentElement.dataset.theme === 'dark' ||
    (!document.documentElement.dataset.theme && matchMedia('(prefers-color-scheme: dark)').matches);

  cmd.innerHTML = `<div class="topbar-meta">
      <span class="sector-pill"><i></i>HK-SECTOR // ${esc(TITLES[section] || '指揮台')}</span>
      <button class="spot-trigger" type="button" data-act="open-spot" aria-label="開啟全局搜尋">
        <span>// 搜尋機械、工單、證書或人員</span>
        <kbd>Ctrl+K</kbd>
      </button>
    </div>
    <button class="ef-btn small" type="button" data-act="open-vault">數據與匯出</button>
    <button class="ef-btn small" type="button" data-act="open-alerts">提醒${due ? ` <span class="alert-count">${due}</span>` : ''}</button>
    <label class="who">
      <span class="who-role">${esc(roleInfo?.zh || '人員')}</span>
      <select id="who" aria-label="當前人員">${people}</select>
    </label>
    <button class="ef-btn small" type="button" data-act="theme" aria-pressed="${dark ? 'true' : 'false'}">${dark ? '淺色' : '深色'}</button>`;

  const moreCurrent = ['fleet', 'engines', 'transfers', 'drills', 'electrical', 'tools', 'papers', 'stores', 'dept', 'users'].includes(section);
  const tabs = [
    ['overview', 'Deck', '指揮', '#/'],
    ['machines', 'Machines', '機械', '#/machines'],
    ['repairs', 'Ops', '維修機鐘', '#/repairs'],
    ['map', 'Map', '地圖', '#/map'],
  ];
  tab.innerHTML = `${tabs.map(([id, en, zh, href]) => `<a href="${href}" ${(id === 'repairs' ? section === 'repairs' || section === 'hours' : section === id) ? 'aria-current="page"' : ''}><small>${esc(en)}</small>${esc(zh)}</a>`).join('')}
    <button type="button" data-act="open-more" ${moreCurrent ? 'aria-current="page"' : ''}><small>More</small>更多</button>`;
}

function setupMeter(route) {
  meterDraft = null;
  if (route.parts[0] !== 'hours') return;
  const machines = state.machines
    .filter((item) => Number.isFinite(Number(item.hours)))
    .slice()
    .sort((a, b) => a.code.localeCompare(b.code));
  const preset = route.query.machine ? machines.find((m) => m.code === route.query.machine) : null;
  const initial = preset || machines[0];
  meterDraft = {
    date: today(),
    rows: initial ? [{ machineId: initial.id, reading: '' }] : [],
  };
}

function pullMeter() {
  const form = document.getElementById('meter-form');
  if (!form || !meterDraft) return;
  if (form.elements.date) meterDraft.date = form.elements.date.value;
  meterDraft.rows = [...form.querySelectorAll('[data-meter-row]')].map((row) => ({
    machineId: row.querySelector('[data-meter-machine]')?.value || '',
    reading: row.querySelector('[data-meter-reading]')?.value ?? '',
  }));
}

function batchLoadMeter(actor) {
  pullMeter();
  if (!meterDraft) return;
  const existingMap = new Map(meterDraft.rows.map((r) => [r.machineId, r.reading]));
  let pool = state.machines.filter((item) => Number.isFinite(Number(item.hours)));
  if (actor.dataset.scope === 'active') pool = pool.filter((m) => m.status === '運作中');
  else if (actor.dataset.company) pool = pool.filter((m) => m.company === actor.dataset.company);
  else if (actor.dataset.site) pool = pool.filter((m) => m.site === actor.dataset.site);
  pool.sort((a, b) => a.code.localeCompare(b.code));
  if (!pool.length) {
    toast('沒有符合此條件的設備');
    return;
  }
  meterDraft.rows = pool.map((m) => ({
    machineId: m.id,
    reading: existingMap.get(m.id) ?? '',
  }));
  notice = '';
  render();
  toast(`已載入 ${pool.length} 台機械`);
}

function paintMeterReading(input) {
  const row = input.closest('[data-meter-row]');
  if (!row) return;
  const punch = input.value === '' ? null : meterPunch(row.dataset.previous, row.dataset.cumulative, input.value);
  const run = row.querySelector('[data-meter-run]');
  const sum = row.querySelector('[data-meter-sum]');
  const shown = (value) => Number(value).toLocaleString('en-HK');
  if (run) run.textContent = punch ? `${shown(punch.run)} 小時` : '—';
  if (sum) sum.textContent = punch ? shown(punch.cumulative) : '—';
  const slot = row.querySelector('.meter-now');
  let flagEl = slot?.querySelector('.ef-state');
  let note = slot?.querySelector('small');
  if (punch?.replaced) {
    if (!flagEl) {
      flagEl = document.createElement('span');
      flagEl.className = 'ef-state is-alert';
      flagEl.textContent = '換新錶';
      slot.append(flagEl);
    }
    if (!note) {
      note = document.createElement('small');
      note.textContent = '讀數低於上次，已視為換新錶。';
      slot.append(note);
    }
  } else {
    flagEl?.remove();
    note?.remove();
  }
  const filled = [...document.querySelectorAll('[data-meter-reading]')].filter((item) => item.value !== '').length;
  const total = document.querySelectorAll('[data-meter-row]').length;
  const count = document.querySelector('.meter-foot .ef-field');
  if (count) count.textContent = `已填寫 ${filled} / ${total} 列設備`;
  const pill = document.querySelector('.meter-progress-pill');
  if (pill) pill.textContent = `已填寫 ${filled} / ${total}`;
}

function addMeterRow(machineId = '') {
  pullMeter();
  const used = new Set(meterDraft.rows.map((row) => row.machineId));
  const pickedId = machineId || document.getElementById('add-meter-select')?.value || '';
  const picked = pickedId && !used.has(pickedId) ? machineById(pickedId) : null;
  if (machineId && used.has(machineId)) {
    toast('此設備已在打卡清單中');
    return;
  }
  const next =
    picked ||
    state.machines
      .filter((item) => Number.isFinite(Number(item.hours)) && !used.has(item.id))
      .sort((a, b) => a.code.localeCompare(b.code))[0];
  if (!next) {
    toast('所有可打卡機械皆已在列表中。');
    return;
  }
  meterDraft.rows.push({ machineId: next.id, reading: '' });
  render();
}

function clearMeterRows() {
  pullMeter();
  const first = state.machines.find((item) => Number.isFinite(Number(item.hours)));
  meterDraft.rows = first ? [{ machineId: first.id, reading: '' }] : [];
  notice = '';
  render();
  toast('已重設打卡清單');
}

function removeMeterRow(index) {
  pullMeter();
  meterDraft.rows.splice(index, 1);
  if (!meterDraft.rows.length) {
    const first = state.machines.find((item) => Number.isFinite(Number(item.hours)));
    if (first) meterDraft.rows.push({ machineId: first.id, reading: '' });
  }
  render();
}

function saveMeter(button) {
  pullMeter();
  if (!meterDraft.date) {
    notice = flag('注意', '請填寫打卡日期。');
    render();
    return;
  }
  const filledRows = meterDraft.rows.filter((row) => String(row.reading).trim() !== '');
  if (!filledRows.length) {
    notice = flag('注意', '請至少填寫一部設備的本次讀數。');
    render();
    return;
  }
  const seen = new Set();
  const punches = [];
  for (const row of filledRows) {
    const machine = machineById(row.machineId);
    if (!machine || !Number.isFinite(Number(machine.hours))) {
      notice = flag('注意', '請選擇有效的機械設備。');
      render();
      return;
    }
    if (seen.has(machine.id)) {
      notice = flag('注意', `${machine.code} 重複出現兩次，請合併或移除重複列。`);
      render();
      return;
    }
    seen.add(machine.id);
    const face = machine.meter == null || machine.meter === '' ? Number(machine.hours) || 0 : Number(machine.meter) || 0;
    const punch = meterPunch(face, machine.hours, row.reading);
    if (!punch || punch.run <= 0) {
      notice = flag('注意', `${machine.code} 的讀數沒有增加運行時數。`);
      render();
      return;
    }
    punches.push({ machine, punch });
  }
  button.setAttribute('aria-busy', 'true');
  if (!Array.isArray(state.hourLogs)) state.hourLogs = [];
  for (const { machine, punch } of punches) {
    const face = machine.meter == null || machine.meter === '' ? Number(machine.hours) || 0 : Number(machine.meter) || 0;
    machine.hours = punch.cumulative;
    machine.meter = punch.reading;
    const engine = state.engines.find((item) => item.mountedMachineId === machine.id);
    if (engine) {
      engine.hours = (Number(engine.hours) || 0) + punch.run;
      state.engineTrail.push(trailRow('hours', engine, machine, punch.run));
    }
    state.hourLogs.push({
      id: newId('h-'),
      date: meterDraft.date,
      machineId: machine.id,
      machineCode: machine.code,
      previous: face,
      reading: punch.reading,
      replaced: punch.replaced,
      runHours: punch.run,
      cumulative: punch.cumulative,
      engineId: engine?.id || '',
    });
  }
  commit();
  toast(`已成功提交 ${punches.length} 台機械機鐘`);
  setupMeter(parseHash());
  notice = '';
  render();
}

function setupDraft(route) {
  draft = null;
  const [section, id, action] = route.parts;
  if (section !== 'repairs') return;
  if (id === 'new') {
    draft = blankDraft();
    const engine = engineByCode(route.query.engine || '');
    if (engine) {
      draft.assetKind = 'engine';
      draft.engineId = engine.id;
      draft.machineId = '';
      draft.location = machineById(engine.mountedMachineId)?.site || '屯門工場';
      draft.equipType = 'engine';
      draft.step = 3;
      return;
    }
    const drill = drillByCode(route.query.drill || '');
    if (drill) {
      draft.assetKind = 'drill';
      draft.drillId = drill.id;
      draft.machineId = '';
      draft.engineId = '';
      draft.location = drill.site || '屯門工場';
      draft.equipType = 'drill';
      draft.step = 3;
      return;
    }
    const tool = toolByCode(route.query.tool || '');
    if (tool) {
      draft.assetKind = 'tool';
      draft.toolId = tool.id;
      draft.machineId = '';
      draft.engineId = '';
      draft.drillId = '';
      draft.location = tool.site || '屯門工場';
      draft.equipType = 'tool';
      draft.step = 3;
      return;
    }
    const machine = machineByCode(route.query.machine || '');
    if (machine) {
      draft.machineId = machine.id;
      draft.location = machine.site;
      draft.equipType = 'machine';
      draft.step = 3;
      const pmCode = String(route.query.pm || '').toUpperCase();
      const pmTier = PM_TIERS[pmCode];
      if (pmTier) {
        draft.type = '保養';
        draft.process = `【${pmTier.name}】\n${pmTier.checklist.map((item) => `- ${item}`).join('\n')}`;
      }
    }
    return;
  }
  if (action === 'session') {
    const repair = repairByNumber(id);
    if (!repair || repair.status !== 'open') return;
    if (repair.assetKind === 'engine') {
      const engine = engineById(repair.engineId);
      if (!engine) return;
      draft = blankDraft();
      draft.repairId = repair.id;
      draft.assetKind = 'engine';
      draft.engineId = engine.id;
      draft.machineId = '';
      draft.location = machineById(engine.mountedMachineId)?.site || '屯門工場';
      draft.equipType = 'engine';
      draft.step = 3;
      return;
    }
    const machine = machineById(repair.machineId);
    if (!machine) return;
    draft = blankDraft();
    draft.repairId = repair.id;
    draft.machineId = machine.id;
    draft.location = machine.site;
    draft.equipType = 'machine';
    draft.step = 3;
  }
  if (action === 'edit') {
    const repair = repairByNumber(id);
    const session = repair?.sessions.find((item) => item.id === route.parts[3]);
    if (!repair || repair.status !== 'open' || !session) return;
    const ids = staffIdsOf(session);
    draft = blankDraft();
    draft.sessionId = session.id;
    draft.repairId = repair.id;
    draft.assetKind = repair.assetKind === 'engine' ? 'engine' : 'machine';
    draft.engineId = repair.engineId || '';
    draft.machineId = repair.machineId || '';
    draft.date = session.date;
    draft.location = session.location || '';
    draft.staffIds = ids.slice();
    draft.staffId = ids[0] || '';
    draft.start = session.start;
    draft.end = session.end;
    draft.type = session.type;
    draft.fault = session.fault || '';
    draft.process = session.process || '';
    draft.parts = (session.parts || []).map((part) => ({
      name: part.name || '',
      qty: part.qty || '1',
      partNo: part.partNo || '',
    }));
  }
  if (!action && id && id !== 'new') {
    const repair = repairByNumber(id);
    if (!repair || repair.status !== 'draft' || repair.ownerId !== currentUserId()) return;
    const session = repair.sessions[0];
    const ids = session ? staffIdsOf(session) : [currentUserId()];
    draft = blankDraft();
    draft.repairId = repair.id;
    draft.assetKind = repair.assetKind === 'engine' ? 'engine' : 'machine';
    draft.equipType = draft.assetKind;
    draft.engineId = repair.engineId || '';
    draft.machineId = repair.machineId || '';
    draft.step = Math.min(Math.max(repair.draftStep || 1, 1), 3);
    if (!session) return;
    draft.date = session.date || draft.date;
    draft.location = session.location || '';
    draft.staffIds = ids.slice();
    draft.staffId = ids[0] || '';
    draft.start = session.start || draft.start;
    draft.end = session.end || draft.end;
    draft.type = session.type || draft.type;
    draft.fault = session.fault || '';
    draft.process = session.process || '';
    draft.parts = (session.parts || []).map((part) => ({
      name: part.name || '',
      qty: part.qty || '1',
      partNo: part.partNo || '',
    }));
  }
}

function setupSpecs(route) {
  specRows = [];
  specTouched = false;
  pendingTypePreview = undefined;
  const [section, id, action] = route.parts;
  if (section === 'machines' && id === 'types') {
    const type = action && action !== 'new' ? machineTypeByCode(action) : null;
    specRows = (type?.fields || []).map((row) => ({
      key: row.key || '',
      label: row.label || '',
      unit: row.unit || '',
      value: '',
    }));
    specTouched = Boolean(type);
    return;
  }
  if (section === 'engines' && (id === 'new' || action === 'edit')) {
    const engine = id === 'new' ? null : engineByCode(id);
    specRows = (engine?.specList || []).map((row) => ({
      label: row.label || '',
      unit: row.unit || '',
      value: row.value || '',
    }));
    specTouched = Boolean(engine);
    return;
  }
  const editing = section === 'machines' && (id === 'new' || action === 'edit');
  if (!editing) return;
  const machine = id === 'new' ? null : machineByCode(id);
  if (machine && Array.isArray(machine.specList)) {
    specRows = machine.specList.map((row) => ({
      label: row.label || '',
      unit: row.unit || '',
      value: row.value || '',
    }));
    specTouched = true;
    return;
  }
  specRows = templateRows(machine?.type || route.query.type || state.machineTypes[0]?.code || 'CC', machine);
}

function templateRows(typeCode, machine) {
  const type = machineTypeByCode(typeCode);
  if (!type) return [];
  return type.fields.map((field) => ({
    label: field.label,
    unit: field.unit,
    value: machine && machine.type === typeCode && field.key ? String(machine.specs?.[field.key] ?? '') : '',
  }));
}

function specFormId() {
  if (document.getElementById('machine-form')) return 'machine-form';
  if (document.getElementById('engine-form')) return 'engine-form';
  if (document.getElementById('type-form')) return 'type-form';
  return '';
}

function pullSpecs() {
  const id = specFormId();
  const form = id ? document.getElementById(id) : null;
  if (!form) return;
  const data = new FormData(form);
  if (id === 'type-form') {
    const labels = data.getAll('fieldLabel');
    const units = data.getAll('fieldUnit');
    const keys = data.getAll('fieldKey');
    specRows = labels.map((label, index) => ({
      key: String(keys[index] ?? ''),
      label: String(label),
      unit: String(units[index] ?? ''),
      value: '',
    }));
    return;
  }
  const labels = data.getAll('specLabel');
  const values = data.getAll('specValue');
  const units = data.getAll('specUnit');
  specRows = labels.map((label, index) => ({
    label: String(label),
    value: String(values[index] ?? ''),
    unit: String(units[index] ?? ''),
  }));
}

function blankDraft() {
  return {
    step: 1,
    repairId: '',
    equipType: '',
    assetKind: 'machine',
    engineId: '',
    machineId: state.machines[0]?.id || '',
    date: today(),
    location: '',
    staffId: defaultRepairStaffIds()[0] || '',
    staffIds: defaultRepairStaffIds(),
    start: '08:00',
    end: '18:00',
    type: '保養',
    fault: '',
    process: '',
    parts: [],
  };
}

function capture() {
  if (document.getElementById('repair-form')) pullRepair();
  else if (document.getElementById('meter-form')) pullMeter();
  else if (specFormId()) {
    pullSpecs();
    formCache = rememberForm(specFormId());
  } else if (document.getElementById('cert-form')) formCache = readForm('cert-form');
  else if (document.getElementById('doc-form')) formCache = readForm('doc-form');
  else if (document.getElementById('person-form')) formCache = readForm('person-form');
}

function onClick(event) {
  const dialogLink = event.target.closest('dialog a[href^="#"]');
  if (dialogLink) {
    const dialog = dialogLink.closest('dialog');
    if (dialog?.open) closeDialog(dialog);
  }
  const closer = event.target.closest('[data-close]');
  if (closer) {
    const dialog = closer.closest('dialog');
    if (dialog) closeDialog(dialog, closer.dataset.close || '');
    return;
  }
  const go = event.target.closest('[data-go]');
  if (go) {
    const dialog = go.closest('dialog');
    if (dialog?.open) closeDialog(dialog);
    location.hash = go.dataset.go;
    return;
  }
  const actor = event.target.closest('[data-act]');
  if (!actor) {
    const row = event.target.closest('tr[data-href]');
    if (row && !event.target.closest('a, button, input, select, textarea, label')) {
      location.hash = row.dataset.href;
    }
    return;
  }
  const act = actor.dataset.act;
  if (act === 'theme') flipTheme(event, actor);
  else if (act === 'open-alerts') openSheet(renderAlertSheet(state));
  else if (act === 'open-more') openMore();
  else if (act === 'open-vault') openDataVault();
  else if (act === 'open-org-groups') openOrgGroups();
  else if (act === 'add-org-group') addOrgGroup();
  else if (act === 'rename-org-group') renameOrgGroup(actor.dataset.id);
  else if (act === 'delete-org-group') deleteOrgGroup(actor.dataset.id);
  else if (act === 'open-spot') openSpotlight();
  else if (act === 'export-json') {
    downloadJsonBackup(state);
    toast('已匯出完整 JSON 備份');
  } else if (act === 'export-csv') {
    const kind = actor.dataset.kind;
    if (kind === 'machines') exportMachinesCsv(state);
    else if (kind === 'repairs') exportRepairsCsv(state);
    else if (kind === 'hours') exportHoursCsv(state);
    else if (kind === 'certs') exportCertsCsv(state);
    else if (kind === 'drills') exportDrillsCsv(state);
    else if (kind === 'tools') exportSiteToolsCsv(state);
    else if (kind === 'transfers') exportTransfersCsv(state);
    toast('CSV 報表已下載');
  } else if (act === 'set-accent') {
    setAccent(actor.dataset.accent || '');
  } else if (act === 'view-mode') {
    viewMode = actor.dataset.mode === 'table' ? 'table' : 'cards';
    try {
      localStorage.setItem('ckw-view-mode', viewMode);
    } catch {}
    render();
  } else if (act === 'dossier-tab') {
    dossierTab = actor.dataset.tab || 'specs';
    render();
  } else if (act === 'toggle-specs') {
    specsExpanded = !specsExpanded;
    render();
  } else if (act === 'pick-site') {
    pickSitePreset(actor);
  } else if (act === 'batch-meter') {
    batchLoadMeter(actor);
  } else if (act === 'map-fit') {
    resetMapBounds();
  } else if (act === 'map-mode') {
    setMapDisplayMode(actor.dataset.mode || 'auto');
  } else if (act === 'site-focus') {
    focusSite(actor.dataset.site || '', false);
  } else if (act === 'site-expand') {
    focusSite(actor.dataset.site || '', true);
  } else if (act === 'enable-notify') enableNotify();
  else if (act === 'filter') setQuery({ [actor.dataset.key]: actor.dataset.value || '' });
  else if (act === 'repair-scope') setRepairScope(actor.dataset.value || '');
  else if (act === 'continue-repair') continueRepair(actor.dataset.id);
  else if (act === 'repair-kind') pickRepairKind(actor.dataset.kind);
  else if (act === 'repair-pick-asset') {
    if (draft) {
      if (actor.dataset.kind === 'engine') draft.engineId = actor.dataset.id || '';
      else draft.machineId = actor.dataset.id || '';
      draft.repairId = '';
    }
    render();
  } else if (act === 'repair-pick-type') {
    repairPicker.type = actor.dataset.type || '';
    render();
  }
  else if (act === 'new-repair') {
    pullRepair();
    draft.repairId = '';
    draft.assetKind = 'machine';
    draft.engineId = '';
    if (!draft.machineId) draft.machineId = state.machines[0]?.id || '';
    notice = '';
    render();
  } else if (act === 'step') {
    pullRepair();
    draft.step = Number(actor.dataset.step);
    notice = '';
    render();
  } else if (act === 'repair-next') repairNext();
  else if (act === 'repair-submit') submitRepair(actor.dataset.finish === '1', actor);
  else if (act === 'save-draft') saveDraft();
  else if (act === 'save-session') saveSession();
  else if (act === 'add-spec') {
    pullSpecs();
    specTouched = true;
    specRows.push({ key: '', label: '', unit: '', value: '' });
    const formId = specFormId();
    if (formId) formCache = rememberForm(formId);
    specFocus = true;
    notice = '';
    render();
  } else if (act === 'remove-spec') {
    pullSpecs();
    specTouched = true;
    specRows.splice(Number(actor.dataset.index), 1);
    const formId = specFormId();
    if (formId) formCache = rememberForm(formId);
    notice = '';
    render();
  } else if (act === 'add-part') {
    pullRepair();
    draft.parts.push({ name: '', qty: '1', partNo: '' });
    render();
  } else if (act === 'remove-part') {
    pullRepair();
    draft.parts.splice(Number(actor.dataset.index), 1);
    render();
  } else if (act === 'complete-repair') completeRepair(actor.dataset.id);
  else if (act === 'delete-repair') removeRepair(actor.dataset.id);
  else if (act === 'save-machine') saveMachine(actor);
  else if (act === 'delete-machine') removeMachine(actor.dataset.id);
  else if (act === 'save-type') saveType(actor);
  else if (act === 'clear-type-preview') clearTypePreview();
  else if (act === 'delete-type') removeType(actor.dataset.code);
  else if (act === 'save-engine') saveEngine(actor);
  else if (act === 'delete-engine') removeEngine(actor.dataset.id);
  else if (act === 'mount-engine') mountEngine(actor);
  else if (act === 'unmount-engine') unmountEngine(actor.dataset.id);
  else if (act === 'save-person') savePerson(actor.dataset.id);
  else if (act === 'delete-person') removePerson(actor.dataset.id);
  else if (act === 'select-person') {
    location.hash = `#/users?person=${encodeURIComponent(actor.dataset.id)}`;
  } else if (act === 'save-cert') saveCert(actor);
  else if (act === 'delete-cert') removeCert(actor.dataset.id);
  else if (act === 'save-doc') saveDoc(actor);
  else if (act === 'delete-doc') removeDoc(actor.dataset.id);
  else if (act === 'preview-doc') previewDoc(actor.dataset.source, actor.dataset.id);
  else if (act === 'preview-photo') previewPhoto(actor.dataset.id, actor.dataset.photo);
  else if (act === 'preview-library') previewLibrary(actor.dataset.id, actor.dataset.photo);
  else if (act === 'photo-step') stepPhoto(actor.dataset.id, actor.dataset.dir, actor.dataset.view === '1', actor.dataset.source || '');
  else if (act === 'delete-photo') removePhoto(actor.dataset.id, actor.dataset.photo);
  else if (act === 'make-cover') makeCover(actor.dataset.id, actor.dataset.photo);
  else if (act === 'delete-library') removeLibraryPhoto(actor.dataset.id, actor.dataset.photo);
  else if (act === 'gallery-unstage') unstageGalleryPhoto(actor.dataset.stageId);
  else if (act === 'gallery-save') saveGalleryBatch(actor.dataset.id);
  else if (act === 'gallery-toggle') toggleGalleryBatch(actor.dataset.batch);
  else if (act === 'gallery-download') downloadGalleryBatch(actor.dataset.id, actor.dataset.batch);
  else if (act === 'gallery-edit') {
    galleryEditing = actor.dataset.batch || '';
    galleryOpen[galleryEditing] = true;
    render();
  } else if (act === 'gallery-edit-cancel') {
    galleryEditing = '';
    render();
  } else if (act === 'gallery-edit-save') saveGalleryEdit(actor.dataset.id, actor.dataset.batch);
  else if (act === 'map-focus') focusMachine(actor.dataset.code);
  else if (act === 'save-meter') saveMeter(actor);
  else if (act === 'add-meter') addMeterRow(actor.dataset.id || '');
  else if (act === 'clear-meter') clearMeterRows();
  else if (act === 'meter-pick-type') {
    pullMeter();
    meterPicker.type = actor.dataset.type || '';
    render();
  }
  else if (act === 'remove-meter') removeMeterRow(Number(actor.dataset.index));
  else if (act === 'download-hours-template') {
    downloadHoursImportTemplate(state);
    toast('已下載機鐘匯入範本 (.csv)');
  } else if (act === 'confirm-hours-import') confirmHoursImport();
  else if (act === 'renew-cert') renewCert(actor.dataset.id);
  else if (act === 'save-drill') saveDrill(actor);
  else if (act === 'delete-drill') removeDrill(actor.dataset.id);
  else if (act === 'transfer-drill') transferDrill(actor.dataset.id);
  else if (act === 'log-drill-wear') logDrillWear(actor.dataset.id);
  else if (act === 'refurbish-drill') refurbishDrill(actor.dataset.id);
  else if (act === 'open-casing-modal') openCasingModal(actor.dataset.id, actor.dataset.mode);
  else if (act === 'inspect-casing-piece') inspectCasingPiece(actor.dataset.pool, actor.dataset.piece);
  else if (act === 'submit-casing-action') submitCasingAction(actor.dataset.id, actor.dataset.mode);
  else if (act === 'open-rod-modal') openRodModal(actor.dataset.id, actor.dataset.mode);
  else if (act === 'submit-rod-action') submitRodAction(actor.dataset.id, actor.dataset.mode);
  else if (act === 'save-tool') saveTool(actor);
  else if (act === 'delete-tool') removeTool(actor.dataset.id);
  else if (act === 'transfer-tool') transferTool(actor.dataset.id);
  else if (act === 'return-tool') returnTool(actor.dataset.id);
  else if (act === 'inspect-tool') inspectTool(actor.dataset.id);
  else if (act === 'renew-tool-cert') renewToolCert(actor.dataset.id);
  else if (act === 'open-transfer-new') openTransferNew();
  else if (act === 'submit-transfer-new') submitTransferNew();
  else if (act === 'open-transfer-step') openTransferStep(actor.dataset.id, actor.dataset.next);
  else if (act === 'confirm-transfer-step') confirmTransferStep(actor.dataset.id, actor.dataset.next);
  else if (act === 'inspect-transfer') inspectTransfer(actor.dataset.id);
  else if (act === 'print-page') window.print();
  else if (act === 'reset-data') resetAll();
  else if (act === 'pick-staff') openStaffPicker();
  else if (act === 'apply-staff') applyStaff();
}

function onChange(event) {
  const target = event.target;
  if (target.id === 'who') {
    capture();
    setCurrentUser(target.value);
    if (draft && !document.getElementById('repair-form')?.querySelector('[name="staffId"]')) {
      const nextIds = isRepairStaff(personById(target.value)) ? [target.value] : [];
      draft.staffId = nextIds[0] || '';
      draft.staffIds = nextIds;
    }
    render();
    return;
  }
  if (target.matches('[data-backup-import]')) {
    importBackupFile(target);
    return;
  }
  if (target.matches('[data-hours-csv-import]')) {
    importHoursCsvFile(target);
    return;
  }
  if (target.matches('[data-repair-filter]')) {
    setQuery({ [target.dataset.repairFilter]: target.value });
    return;
  }
  if (target.matches('[data-repair-site]')) {
    repairPicker.site = target.value || '';
    render();
    return;
  }
  if (target.matches('[data-repair-asset]')) {
    if (draft) {
      if (target.name === 'engineId') draft.engineId = target.value;
      else if (target.name === 'drillId') draft.drillId = target.value;
      else if (target.name === 'toolId') draft.toolId = target.value;
      else draft.machineId = target.value;
      draft.repairId = '';
    }
    render();
    return;
  }
  if (target.matches('[data-drill-cat]')) {
    const data = readForm('drill-form');
    const editingId = document.querySelector('[data-act="save-drill"]')?.dataset.id || '';
    if (!editingId) data.code = nextDrillCode(data.category);
    formCache = data;
    render();
    return;
  }
  if (target.matches('[data-tool-cat]')) {
    const data = readForm('tool-form');
    const editingId = document.querySelector('[data-act="save-tool"]')?.dataset.id || '';
    if (!editingId) data.code = nextToolCode(data.category);
    formCache = data;
    render();
    return;
  }
  if (target.matches('[data-transfer-kind]')) {
    const dialog = document.getElementById('ask');
    if (dialog) dialog.innerHTML = renderTransferNewDialog(state, target.value);
    return;
  }
  if (target.matches('[data-casing-return-site]')) {
    const pool = (state.casingPools || []).find((p) => p.id === target.dataset.casingReturnSite);
    const dialog = document.getElementById('ask');
    if (pool && dialog) dialog.innerHTML = renderCasingActionDialog(pool, 'return', target.value);
    return;
  }
  if (target.matches('[data-batch-site]')) {
    if (target.value) batchLoadMeter({ dataset: { site: target.value } });
    return;
  }
  if (target.matches('[data-meter-machine]')) {
    pullMeter();
    render();
    return;
  }
  if (target.matches('[data-type-select]')) {
    pullSpecs();
    const data = readForm('machine-form');
    const editingId = document.querySelector('[data-act="save-machine"]')?.dataset.id || '';
    const prefix = String(data.code || '').replace(/\d+$/, '');
    if (!editingId && (!data.code || data.code === nextMachineCode(prefix || data.type))) {
      data.code = nextMachineCode(data.type);
    }
    if (!specTouched) specRows = templateRows(data.type, machineById(editingId));
    formCache = data;
    notice = '';
    render();
    return;
  }
  if (target.matches('[data-cert-form]')) {
    const data = readForm('cert-form');
    const meta = CERT_FORMS.find((item) => item.code === data.form);
    if (meta) data.leadDays = String(meta.lead);
    formCache = data;
    render();
    return;
  }
  if (target.matches('[data-photo-for]')) addPhoto(target);
  if (target.matches('[data-library-for]')) addLibraryPhoto(target);
  if (target.matches('[data-gallery-stage]')) stageGalleryFiles([...(target.files || [])], target);
  if (target.matches('[data-gallery-append]')) appendGalleryBatch(target);
  if (target.matches('[data-type-preview]')) setTypePreview(target);
}

function onInput(event) {
  const target = event.target;
  if (target.id === 'spot-input') {
    const dialog = document.getElementById('spot');
    const slot = dialog?.querySelector('#spot-results');
    if (slot) {
      const tmp = document.createElement('div');
      tmp.innerHTML = renderSpotlight(state, target.value);
      slot.innerHTML = tmp.querySelector('#spot-results')?.innerHTML || '';
    }
    return;
  }
  if (target.matches('[data-meter-search]')) {
    meterPicker.q = target.value;
    const needle = target.value.trim().toLowerCase();
    const items = document.querySelectorAll('.meter-add-item[data-search]');
    let shown = 0;
    items.forEach((item) => {
      const ok = !needle || item.dataset.search.includes(needle);
      item.hidden = !ok;
      if (ok) shown += 1;
    });
    const counter = document.getElementById('meter-pick-count');
    if (counter) counter.textContent = `顯示 ${shown} 台`;
    const empty = document.getElementById('meter-pick-empty');
    if (empty) empty.hidden = shown > 0;
    return;
  }
  if (target.matches('[data-repair-search]')) {
    repairPicker.q = target.value;
    const needle = target.value.trim().toLowerCase();
    const cards = document.querySelectorAll('.repair-pick-card[data-search]');
    let shown = 0;
    cards.forEach((card) => {
      const ok = !needle || card.dataset.search.includes(needle);
      card.hidden = !ok;
      if (ok) shown += 1;
    });
    const counter = document.getElementById('repair-pick-count');
    if (counter) counter.textContent = `顯示 ${shown} / ${cards.length} 台`;
    const empty = document.getElementById('repair-pick-empty');
    if (empty) empty.hidden = shown > 0;
    return;
  }
  if (target.matches('[data-map-search]')) {
    mapQ = target.value;
    filterMapSearch(mapQ);
    const qLower = mapQ.trim().toLowerCase();
    document.querySelectorAll('#map-list > li').forEach((card) => {
      card.hidden = qLower ? !card.textContent.toLowerCase().includes(qLower) : false;
    });
    return;
  }
  if (target.matches('[data-search]')) {
    const wasEmpty = !listQ.trim();
    listQ = target.value;
    const isEmpty = !listQ.trim();
    const route = parseHash();
    const onMachineList =
      route.parts[0] === 'machines' &&
      (route.query.view === 'all' || route.parts[1] === 'type') &&
      route.query.all !== '1';
    const onPapersList =
      route.parts[0] === 'papers' &&
      !route.parts[1] &&
      route.query.all !== '1';
    const onToolsList =
      route.parts[0] === 'tools' &&
      !route.parts[1] &&
      route.query.all !== '1';
    if ((onMachineList || onPapersList || onToolsList) && wasEmpty !== isEmpty) {
      const pos = target.selectionStart ?? listQ.length;
      render();
      const fresh = main.querySelector('[data-search]');
      if (fresh) {
        fresh.focus({ preventScroll: true });
        try {
          fresh.setSelectionRange(pos, pos);
        } catch {}
      }
      return;
    }
    applySearch();
    return;
  }
  if (target.name === 'specLabel' || target.name === 'specUnit' || target.name === 'fieldLabel' || target.name === 'fieldUnit') {
    specTouched = true;
  }
  if (target.matches('[data-meter-reading]')) {
    paintMeterReading(target);
    return;
  }
  if (target.name === 'start' || target.name === 'end') {
    if (draft) {
      draft.start = target.form.elements.start.value;
      draft.end = target.form.elements.end.value;
    }
    const slot = document.getElementById('shift-readout');
    if (slot) slot.innerHTML = shiftHtml(splitShift(target.form.elements.start.value, target.form.elements.end.value));
  }
}

function pickSitePreset(actor) {
  const form = document.getElementById('machine-form');
  if (!form) return;
  pullSpecs();
  const data = readForm('machine-form');
  data.site = actor.dataset.site || '';
  data.lat = actor.dataset.lat || '';
  data.lng = actor.dataset.lng || '';
  formCache = data;
  render();
  toast(`已帶入 ${data.site} 座標`);
}

function openDataVault() {
  const dialog = document.getElementById('ask');
  dialog.innerHTML = renderDataVault(state);
  if (!dialog.open) dialog.showModal();
}

function openOrgGroups() {
  const dialog = document.getElementById('ask');
  dialog.innerHTML = renderOrgGroupsDialog(state);
  if (!dialog.open) dialog.showModal();
}

function addOrgGroup() {
  const divEl = document.getElementById('new-org-group-div');
  const nameEl = document.getElementById('new-org-group-name');
  const division = divEl?.value === 'Site Operation' ? 'Site Operation' : 'Depot Operation';
  const name = String(nameEl?.value || '').trim();
  if (!name) return toast('請輸入新小組名稱');
  state.orgGroups = state.orgGroups || [];
  if (state.orgGroups.some((g) => g.division === division && (g.label === name || g.key === name))) {
    return toast('此分部已有相同名稱的小組');
  }
  state.orgGroups.push({
    id: newId('og-'),
    division,
    key: name,
    label: name,
  });
  commit();
  render();
  openOrgGroups();
  toast(`已新增小組「${name}」`);
}

function renameOrgGroup(id) {
  const group = (state.orgGroups || []).find((g) => g.id === id);
  if (!group) return;
  const input = document.querySelector(`[data-org-group-input="${CSS.escape(id)}"]`);
  const nextName = String(input?.value || '').trim();
  if (!nextName) return toast('小組名稱不能空白');
  if (nextName === group.label && nextName === group.key) return toast('名稱未變更');
  const dup = state.orgGroups.some(
    (g) => g.id !== id && g.division === group.division && (g.label === nextName || g.key === nextName),
  );
  if (dup) return toast('此分部已有相同名稱的小組');
  const oldKey = group.key;
  group.label = nextName;
  group.key = nextName;
  for (const p of state.people || []) {
    if (p.division === group.division && p.unit === oldKey) {
      p.unit = nextName;
    }
  }
  commit();
  render();
  openOrgGroups();
  toast(`已將小組改名為「${nextName}」`);
}

function deleteOrgGroup(id) {
  const groups = state.orgGroups || [];
  const idx = groups.findIndex((g) => g.id === id);
  if (idx < 0) return;
  const target = groups[idx];
  const siblings = groups.filter((g) => g.division === target.division && g.id !== id);
  if (!siblings.length) return toast('每個分部至少需保留一個小組');
  const fallback = siblings[0];
  let moved = 0;
  for (const p of state.people || []) {
    if (p.division === target.division && p.unit === target.key) {
      p.unit = fallback.key;
      moved += 1;
    }
  }
  groups.splice(idx, 1);
  commit();
  render();
  openOrgGroups();
  toast(moved ? `已刪除「${target.label}」，原 ${moved} 位成員已移至「${fallback.label}」` : `已刪除小組「${target.label}」`);
}

function openSpotlight() {
  const dialog = document.getElementById('spot');
  if (!dialog) return;
  dialog.innerHTML = renderSpotlight(state, '');
  if (!dialog.open) dialog.showModal();
  dialog.querySelector('#spot-input')?.focus();
}

function setAccent(code) {
  const html = document.documentElement;
  if (!code) {
    html.removeAttribute('data-ef-accent');
    try {
      localStorage.removeItem('ef-accent');
    } catch {}
  } else {
    html.setAttribute('data-ef-accent', code);
    try {
      localStorage.setItem('ef-accent', code);
    } catch {}
  }
  const dialog = document.getElementById('ask');
  if (dialog?.open && dialog.querySelector('.vault-panel')) {
    dialog.innerHTML = renderDataVault(state);
  }
  toast('已切換終端信號色');
}

async function importBackupFile(input) {
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  try {
    const nextState = await parseAndRestoreBackup(file);
    replaceState(nextState);
    const dialog = document.getElementById('ask');
    if (dialog?.open) closeDialog(dialog);
    toast('備份已成功還原');
    render();
  } catch {
    toast('備份檔格式不正確或無法解析');
  }
}

async function importHoursCsvFile(input) {
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  try {
    const text = await file.text();
    const preview = previewHoursCsvImport(state, text);
    pendingHoursImport = preview;
    const dialog = document.getElementById('ask');
    dialog.innerHTML = renderHoursImportPreview(preview);
    if (!dialog.open) dialog.showModal();
  } catch {
    toast('CSV 欄位無法辨識（需含「機械編號」與「本次讀數」欄）');
  }
}

function confirmHoursImport() {
  if (!pendingHoursImport) return;
  const count = applyHoursCsvImport(state, pendingHoursImport, newId, trailRow);
  pendingHoursImport = null;
  commit();
  const dialog = document.getElementById('ask');
  if (dialog?.open) closeDialog(dialog);
  toast(`已成功批次寫入 ${count} 台機械機鐘`);
  render();
}

function renewCert(id) {
  const cert = (state.certificates || []).find((c) => c.id === id);
  if (!cert) return;
  const baseDate = cert.expiresOn && cert.expiresOn > today() ? cert.expiresOn : today();
  const dt = new Date(`${baseDate}T00:00:00Z`);
  if (!Number.isFinite(dt.getTime())) return;
  dt.setUTCFullYear(dt.getUTCFullYear() + 1);
  const nextExpiry = dt.toISOString().slice(0, 10);
  cert.issuedOn = today();
  cert.expiresOn = nextExpiry;
  commit();
  formCache = null;
  toast(`已續期至 ${nextExpiry}`);
  location.hash = '#/papers';
}

function shiftHtml(shift) {
  if (!shift) return '<p class="ef-notice" data-flag="注意">請填寫開始和結束時間。</p>';
  const note = shift.overnight ? '<p class="ef-notice" data-flag="跨日">結束時間不晚於開始，這次會當成跨日計算。</p>' : '';
  return `${note}<span class="ef-kv"><span>正班</span><span>${esc(fmtMinutes(shift.regularMin))}</span></span>
    <span class="ef-kv"><span>加班</span><span>${esc(fmtMinutes(shift.otMin))}</span></span>
    <span class="ef-kv"><span>合計</span><span>${esc(fmtMinutes(shift.totalMin))}</span></span>`;
}

function applySearch() {
  const slot = document.getElementById('list-slot');
  if (!slot) return;
  const q = listQ.trim().toLowerCase();
  const rows = slot.querySelectorAll('[data-search-row], .ef-records > li');
  rows.forEach((row) => {
    row.hidden = q ? !row.textContent.toLowerCase().includes(q) : false;
  });
  slot.querySelectorAll('.group').forEach((group) => {
    const items = [...group.querySelectorAll('[data-search-row], .ef-records > li')];
    group.hidden = items.length > 0 && items.every((row) => row.hidden);
  });
  const empty = document.getElementById('list-empty');
  if (!empty) return;
  const visibleCount = [...rows].filter((r) => !r.hidden).length;
  empty.hidden = rows.length === 0 ? !q : visibleCount > 0;
}

function setQuery(patch) {
  const route = parseHash();
  const query = { ...route.query, ...patch };
  if (!('page' in patch) && !('all' in patch)) delete query.page;
  for (const [key, value] of Object.entries(query)) if (!value) delete query[key];
  const qs = new URLSearchParams(query).toString();
  location.hash = `${route.path}${qs ? `?${qs}` : ''}`;
}

function setRepairScope(value) {
  setQuery({ mine: value === 'mine' ? '1' : '' });
}

function isRepairStaff(person) {
  if (!person) return false;
  const repairGroupIds = new Set(['og-bp-plant', 'og-si-plant', 'og-site-plant']);
  const repairPairs = new Set([
    'Depot Operation|BorePile / DTH Plant',
    'Depot Operation|SI Plant',
    'Site Operation|Plant',
  ]);
  for (const g of state?.orgGroups || []) {
    if (repairGroupIds.has(g.id)) repairPairs.add(`${g.division}|${g.key}`);
  }
  return repairPairs.has(`${person.division}|${person.unit}`);
}

function defaultRepairStaffIds() {
  const me = personById(currentUserId());
  return isRepairStaff(me) ? [me.id] : [];
}

function openStaffPicker() {
  if (!draft) return;
  pullRepair();
  const picked = new Set(draft.staffIds || []);
  const eligible = (state.people || []).filter(isRepairStaff);

  // Group cleanly by 所屬小組
  const groups = new Map();
  for (const person of eligible) {
    const label = person.division === 'Site Operation' ? 'Site Operation · Plant' : person.unit || '修理組';
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(person);
  }

  const sectionsHtml = [...groups.entries()]
    .map(
      ([groupLabel, members]) => `<div class="staff-grp-block">
        <div class="staff-grp-head">
          <span>${esc(groupLabel)}</span>
          <span class="ef-field">${members.length} 人</span>
        </div>
        <div class="staff-chip-grid">${members
          .map(
            (person) => `<label class="staff-chip">
              <input type="checkbox" name="pickStaff" value="${esc(person.id)}"${picked.has(person.id) ? ' checked' : ''}>
              <span>${esc(person.name)}</span>
            </label>`,
          )
          .join('')}</div>
      </div>`,
    )
    .join('');

  const dialog = document.getElementById('ask');
  dialog.innerHTML = `<div class="ef-panel staff-picker-panel">
    <p class="ef-eyebrow slash">Repair Crew Selection</p>
    <h2>選擇修理人員</h2>
    <p class="ef-lede" style="margin:0.2rem 0 0.85rem">直接點選姓名即可複選（共 ${eligible.length} 位修理人員）。</p>
    <div class="staff-grp-list">${sectionsHtml}</div>
    <p class="ef-actions" style="margin-top:1rem">
      <button class="ef-btn go" type="button" data-act="apply-staff">確定套用</button>
      <button class="ef-btn" type="button" data-close>取消</button>
    </p>
  </div>`;
  if (!dialog.open) dialog.showModal();
}

function applyStaff() {
  const ids = [...document.querySelectorAll('#ask [name="pickStaff"]:checked')].map((box) => box.value);
  draft.staffIds = ids;
  draft.staffId = ids[0] || '';
  closeDialog(document.getElementById('ask'));
  render();
}

function pullRepair() {
  const form = document.getElementById('repair-form');
  if (!form || !draft) return;
  const data = new FormData(form);
  for (const key of ['machineId', 'engineId', 'drillId', 'toolId', 'date', 'location', 'start', 'end', 'type', 'fault', 'process']) {
    if (data.has(key)) draft[key] = String(data.get(key) || '');
  }
  if (form.querySelector('[name="staffId"]')) {
    draft.staffIds = data.getAll('staffId').map(String).filter(Boolean);
    draft.staffId = draft.staffIds[0] || '';
  }
  if (form.elements.partName) {
    const names = data.getAll('partName');
    const qtys = data.getAll('partQty');
    const nos = data.getAll('partNo');
    draft.parts = names.map((name, index) => ({
      name: String(name).trim(),
      qty: String(qtys[index] || '1').trim(),
      partNo: String(nos[index] || '').trim(),
    }));
  }
}

function continueRepair(id) {
  pullRepair();
  const repair = state.repairs.find((item) => item.id === id);
  if (!repair || repair.status !== 'open') return;
  draft.repairId = repair.id;
  if (repair.assetKind === 'engine') {
    const engine = engineById(repair.engineId);
    if (!engine) return;
    draft.assetKind = 'engine';
    draft.engineId = engine.id;
    draft.machineId = '';
    draft.location = draft.location || machineById(engine.mountedMachineId)?.site || '屯門工場';
  } else {
    const machine = machineById(repair.machineId);
    if (!machine) return;
    draft.assetKind = 'machine';
    draft.engineId = '';
    draft.machineId = machine.id;
    draft.location = draft.location || machine.site;
  }
  draft.equipType = draft.assetKind;
  draft.step = 3;
  notice = '';
  render();
}

function pickRepairKind(kind) {
  pullRepair();
  draft.equipType = kind || '';
  draft.repairId = '';
  if (kind !== 'machine' && kind !== 'engine' && kind !== 'drill' && kind !== 'tool') {
    notice = flag('注意', '這類設備的維修登記即將開放。');
    render();
    return;
  }
  draft.assetKind = kind;
  if (kind === 'engine') {
    draft.machineId = '';
    draft.drillId = '';
    draft.toolId = '';
    draft.engineId = state.engines[0]?.id || '';
    draft.location = machineById(engineById(draft.engineId)?.mountedMachineId)?.site || '屯門工場';
  } else if (kind === 'drill') {
    draft.machineId = '';
    draft.engineId = '';
    draft.toolId = '';
    draft.drillId = state.drills?.[0]?.id || '';
    draft.location = drillById(draft.drillId)?.site || '屯門工場';
  } else if (kind === 'tool') {
    draft.machineId = '';
    draft.engineId = '';
    draft.drillId = '';
    draft.toolId = state.siteTools?.[0]?.id || '';
    draft.location = toolById(draft.toolId)?.site || '屯門工場';
  } else {
    draft.engineId = '';
    draft.drillId = '';
    draft.toolId = '';
    draft.machineId = state.machines[0]?.id || '';
    draft.location = machineById(draft.machineId)?.site || '';
  }
  draft.step = 2;
  notice = '';
  render();
}

function repairNext() {
  pullRepair();
  const problem = draft.step === 2 ? validateAssetChoice() : '';
  if (problem) {
    notice = flag('注意', problem);
    render();
    return;
  }
  if (draft.step === 2 && !draft.repairId && draft.assetKind === 'machine') {
    const machine = machineById(draft.machineId);
    if (machine && !draft.location) draft.location = machine.site;
  }
  if (draft.step === 2 && !draft.repairId && draft.assetKind === 'engine') {
    const host = machineById(engineById(draft.engineId)?.mountedMachineId);
    if (host && !draft.location) draft.location = host.site;
  }
  if (draft.step === 2 && !draft.repairId && draft.assetKind === 'drill') {
    const drill = drillById(draft.drillId);
    if (drill && !draft.location) draft.location = drill.site;
  }
  if (draft.step === 2 && !draft.repairId && draft.assetKind === 'tool') {
    const tool = toolById(draft.toolId);
    if (tool && !draft.location) draft.location = tool.site;
  }
  draft.step += 1;
  notice = '';
  render();
}

function validateAssetChoice() {
  if (draft.repairId) return '';
  if (draft.assetKind === 'engine') {
    return draft.engineId ? '' : '請選擇引擎，或接續一項未完成的維修。';
  }
  if (draft.assetKind === 'drill') {
    return draft.drillId ? '' : '請選擇鑽具，或接續一項未完成的維修。';
  }
  if (draft.assetKind === 'tool') {
    return draft.toolId ? '' : '請選擇地盤工具，或接續一項未完成的維修。';
  }
  return draft.machineId ? '' : '請選擇機械，或接續一項未完成的維修。';
}

function validateRepairDetails() {
  if (!draft.date || !draft.location.trim() || !draft.staffIds?.length) return '請填寫日期、地點和負責人員。';
  const shift = splitShift(draft.start, draft.end);
  if (!shift || shift.totalMin <= 0) return '請填寫有效的開始和結束時間。';
  if (!REPAIR_TYPES.includes(draft.type)) return '請選擇維修類型。';
  if (draft.type === '突發維修' && !draft.fault.trim()) return '突發維修必須填寫故障原因。';
  if (!draft.process.trim()) return '請填寫維修及處理過程。';
  return '';
}

function submitRepair(finish, button) {
  pullRepair();
  const problem = validateRepairDetails();
  if (problem) {
    notice = flag('注意', problem);
    render();
    return;
  }
  button.setAttribute('aria-busy', 'true');
  const session = {
    id: uid('s-'),
    date: draft.date,
    location: draft.location.trim(),
    staffId: draft.staffIds[0] || '',
    staffIds: draft.staffIds.slice(),
    start: draft.start,
    end: draft.end,
    type: draft.type,
    fault: draft.fault.trim(),
    process: draft.process.trim(),
    parts: draft.parts.filter((part) => part.name),
  };
  let repair = state.repairs.find((item) => item.id === draft.repairId);
  if (repair?.status === 'draft') {
    if (repair.ownerId !== currentUserId()) {
      toast('這份草稿不是你的');
      return;
    }
    session.id = repair.sessions[0]?.id || session.id;
    repair.sessions = [session];
    repair.assetKind = draft.assetKind === 'engine' ? 'engine' : 'machine';
    repair.engineId = repair.assetKind === 'engine' ? draft.engineId : '';
    repair.machineId = repair.assetKind === 'engine' ? '' : draft.machineId;
    delete repair.draftStep;
  } else if (repair) {
    repair.sessions.push(session);
  } else {
    const assetKind = ['engine', 'drill', 'tool'].includes(draft.assetKind) ? draft.assetKind : 'machine';
    repair = {
      id: newId('r-'),
      number: nextRepairNumber(),
      assetKind,
      engineId: assetKind === 'engine' ? draft.engineId : '',
      drillId: assetKind === 'drill' ? draft.drillId : '',
      toolId: assetKind === 'tool' ? draft.toolId : '',
      machineId: assetKind === 'machine' ? draft.machineId : '',
      status: 'open',
      openedOn: draft.date,
      closedOn: '',
      sessions: [session],
    };
    state.repairs.push(repair);
  }
  if (finish) {
    repair.status = 'done';
    repair.closedOn = draft.date;
    if (repair.assetKind === 'engine' && session.type === '保養') {
      const eng = engineById(repair.engineId);
      if (eng) eng.lastServiceHours = Number(eng.hours) || 0;
    } else if (repair.assetKind === 'machine' && session.type === '保養') {
      const host = machineById(repair.machineId);
      if (host) host.lastServiceHours = Number(host.hours) || 0;
    } else if (repair.assetKind === 'drill') {
      const drill = drillById(repair.drillId);
      if (drill && drill.status === '翻新維修') drill.status = '在倉待命';
    } else if (repair.assetKind === 'tool') {
      const tool = toolById(repair.toolId);
      if (tool && tool.status === '待檢驗／維修') tool.status = '在倉待命';
    }
  } else {
    repair.status = 'open';
    if (repair.assetKind === 'drill') {
      const drill = drillById(repair.drillId);
      if (drill) drill.status = '翻新維修';
    } else if (repair.assetKind === 'tool') {
      const tool = toolById(repair.toolId);
      if (tool) tool.status = '待檢驗／維修';
    }
  }
  if (repair.assetKind === 'machine') syncMachine(repair.machineId);
  commit();
  toast(finish ? `${repair.number} 已完成結案` : `${repair.number} 已保存，後續可續做`);
  location.hash = `#/repairs/${repair.number}`;
}

function saveDraft() {
  pullRepair();
  const engineJob = draft?.assetKind === 'engine';
  if (!draft || (engineJob ? !draft.engineId : !draft.machineId)) {
    toast('請先選擇機械或引擎');
    return;
  }
  const session = {
    id: uid('s-'),
    date: draft.date,
    location: draft.location.trim(),
    staffId: draft.staffIds?.[0] || '',
    staffIds: (draft.staffIds || []).slice(),
    start: draft.start,
    end: draft.end,
    type: draft.type,
    fault: draft.fault.trim(),
    process: draft.process.trim(),
    parts: (draft.parts || []).filter((part) => part.name),
  };
  let repair = state.repairs.find((item) => item.id === draft.repairId);
  if (repair && (repair.status !== 'draft' || repair.ownerId !== currentUserId())) {
    toast('這項紀錄不能存成草稿');
    return;
  }
  if (repair) {
    session.id = repair.sessions[0]?.id || session.id;
    repair.sessions = [session];
    repair.assetKind = engineJob ? 'engine' : 'machine';
    repair.engineId = engineJob ? draft.engineId : '';
    repair.machineId = engineJob ? '' : draft.machineId;
    repair.draftStep = draft.step;
  } else {
    repair = {
      id: newId('r-'),
      number: nextRepairNumber(),
      assetKind: engineJob ? 'engine' : 'machine',
      engineId: engineJob ? draft.engineId : '',
      machineId: engineJob ? '' : draft.machineId,
      status: 'draft',
      ownerId: currentUserId(),
      draftStep: draft.step,
      openedOn: draft.date,
      closedOn: '',
      sessions: [session],
    };
    state.repairs.push(repair);
  }
  commit();
  toast(`${repair.number} 已存成草稿`);
  location.hash = '#/repairs?status=draft';
}

function saveSession() {
  pullRepair();
  const repair = state.repairs.find((item) => item.id === draft?.repairId);
  const session = repair?.sessions.find((item) => item.id === draft?.sessionId);
  if (!repair || !session || repair.status !== 'open') {
    toast('這項維修已完成，不能再改');
    return;
  }
  const problem = validateRepairDetails();
  if (problem) {
    notice = flag('注意', problem);
    render();
    return;
  }
  Object.assign(session, {
    date: draft.date,
    location: draft.location.trim(),
    staffId: draft.staffIds[0] || '',
    staffIds: draft.staffIds.slice(),
    start: draft.start,
    end: draft.end,
    type: draft.type,
    fault: draft.fault.trim(),
    process: draft.process.trim(),
    parts: draft.parts.filter((part) => part.name),
  });
  commit();
  toast('出勤紀錄已更新');
  location.hash = `#/repairs/${repair.number}`;
}

function completeRepair(id) {
  const repair = state.repairs.find((item) => item.id === id);
  if (!repair) return;
  repair.status = 'done';
  repair.closedOn = today();
  if (repair.assetKind !== 'engine') syncMachine(repair.machineId);
  commit();
  toast(`${repair.number} 已標為完成`);
  render();
}

function syncMachine(machineId) {
  const machine = machineById(machineId);
  if (!machine) return;
  const open = state.repairs.some((item) => item.machineId === machineId && item.status === 'open');
  if (open && machine.status === '運作中') machine.status = '維修中';
  if (!open && machine.status === '維修中') machine.status = '運作中';
}

async function removeRepair(id) {
  const repair = state.repairs.find((item) => item.id === id);
  if (!repair) return;
  const ok = await ask('刪除這項維修', `${repair.number} 和裡面每一次出勤紀錄會一併刪除。`, '確認刪除');
  if (!ok) return;
  state.repairs = state.repairs.filter((item) => item.id !== id);
  if (repair.assetKind !== 'engine') syncMachine(repair.machineId);
  commit();
  toast('工單已刪除');
  location.hash = '#/repairs';
}

async function saveMachine(button) {
  pullSpecs();
  const data = readForm('machine-form');
  const type = machineTypeByCode(data.type);
  if (!type) return failMachine(data, '請選擇機械種類。');
  let code = String(data.code || '').trim().toUpperCase();
  if (!code) code = nextMachineCode(type.code);
  if (!code.startsWith(type.code) || !/^[A-Z]+\d+$/.test(code)) {
    return failMachine(data, `編號要用 ${type.code} 加號碼，例如 ${type.code}01。`);
  }
  const id = button.dataset.id;
  if (state.machines.some((item) => item.code === code && item.id !== id)) return failMachine(data, '這個編號已經被使用。');
  if (!COMPANIES.includes(data.company)) return failMachine(data, '請選擇所屬公司。');
  if (!DISCIPLINES.some((item) => item.code === data.discipline)) return failMachine(data, '請選擇工程類別。');
  if (!STATUSES.includes(data.status)) return failMachine(data, '請選擇狀態。');
  for (const key of ['manufacturer', 'model', 'serial', 'site']) {
    if (!String(data[key] || '').trim()) return failMachine(data, '廠商、型號、序列號和所在地盤皆為必填。');
  }
  const year = Number(data.yearMade);
  if (!Number.isInteger(year) || year < 1970 || year > 2035) return failMachine(data, '請填寫合理的出廠年份 (1970–2035)。');
  const hours = Number(data.hours);
  if (!Number.isFinite(hours) || hours < 0) return failMachine(data, '請填寫累計運行機鐘。');
  const lat = Number(data.lat);
  const lng = Number(data.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return failMachine(data, '請填寫地盤的緯度和經度（或點選上方常用地盤快速帶入）。');
  const specList = [];
  for (const row of specRows) {
    const label = row.label.trim();
    const value = row.value.trim();
    const unit = row.unit.trim();
    if (!label && !value && !unit) continue;
    if (!label) return failMachine(data, '請為每一項規格填寫名稱，或移除空白項。');
    specList.push({ label, value, unit });
  }
  const prior = state.machines.find((item) => item.id === id);
  const mounted = prior ? state.engines.find((item) => item.mountedMachineId === prior.id) : null;
  if (mounted && !type.mountsEngine) return failMachine(data, '這台機械已掛載引擎，不能改為不可掛載引擎的種類。');
  button.setAttribute('aria-busy', 'true');
  let linkedNote = '';
  if (prior && mounted) {
    const applied = applyHourLink(mounted.hours, prior.hours, hours);
    if (applied.delta > 0) {
      mounted.hours = applied.engineHours;
      state.engineTrail.push(trailRow('hours', mounted, { id: prior.id, code, hours }, applied.delta));
      linkedNote = `引擎 ${mounted.code} 機鐘同步增加 ${applied.delta} 小時`;
    }
  }
  const record = {
    id: prior?.id || newId('m-'),
    code,
    type: type.code,
    company: data.company,
    discipline: data.discipline,
    manufacturer: data.manufacturer.trim(),
    model: data.model.trim(),
    serial: data.serial.trim(),
    yearMade: year,
    hours,
    site: data.site.trim(),
    lat,
    lng,
    status: data.status,
    specs: prior?.specs || {},
    specList,
    photos: prior?.photos || [],
    library: prior?.library || [],
  };
  if (prior) Object.assign(prior, record);
  else state.machines.push(record);
  commit();
  const outside = lat < 22.13 || lat > 22.58 || lng < 113.82 || lng > 114.45;
  const notes = [`${code} 已保存`];
  if (outside) notes.push('座標不在香港常用範圍');
  if (linkedNote) notes.push(linkedNote);
  toast(notes.join(' · '));
  location.hash = `#/machines/${code}`;
}

function failMachine(data, text) {
  formCache = data;
  notice = flag('注意', text);
  render();
}

async function removeMachine(id) {
  const machine = machineById(id);
  if (!machine) return;
  if (state.engines.some((item) => item.mountedMachineId === id)) {
    toast('這台機械仍安裝著引擎，請先拆卸才能刪除');
    return;
  }
  const used =
    state.repairs.some((item) => item.assetKind !== 'engine' && item.machineId === id) ||
    state.certificates.some((item) => item.machineId === id) ||
    state.documents.some((item) => item.machineId === id);
  if (used) {
    toast('這台機械仍有維修、證書或文件關聯，不能直接刪除');
    return;
  }
  const ok = await ask('刪除這台機械', `${machine.code} 會從資產名冊移除。`, '確認刪除');
  if (!ok) return;
  state.machines = state.machines.filter((item) => item.id !== id);
  commit();
  toast('已刪除機械');
  location.hash = machine.type ? `#/machines/type/${machine.type}` : '#/machines';
}

function saveType(button) {
  pullSpecs();
  const data = readForm('type-form');
  const priorCode = button.dataset.code || '';
  const prior = machineTypeByCode(priorCode);
  const used = prior ? state.machines.some((item) => item.type === prior.code) : false;
  const code = used ? prior.code : String(data.code || '').trim().toUpperCase();
  if (!/^[A-Z]{2,4}$/.test(code)) return failNote('代號要用 2 至 4 個英文字母，例如 SC。', data);
  if (state.machineTypes.some((item) => item.code === code && item.code !== priorCode)) return failNote('這個代號已經用過。', data);
  const name = String(data.name || '').trim();
  const short = String(data.short || '').trim();
  const en = String(data.en || '').trim() || code;
  if (!name || !short) return failNote('請填寫中文名稱和簡稱。', data);
  if (short.length > 6) return failNote('簡稱最多 6 個字，錶盤才放得下。', data);
  const mountsEngine = data.mountsEngine === '1';
  if (prior?.mountsEngine && !mountsEngine) {
    const hosts = new Set(state.machines.filter((item) => item.type === prior.code).map((item) => item.id));
    if (state.engines.some((item) => hosts.has(item.mountedMachineId))) {
      return failNote('這類機械上仍有引擎，請先拆卸才能關閉安裝。', data);
    }
  }
  const fields = [];
  for (const row of specRows) {
    const label = row.label.trim();
    const unit = row.unit.trim();
    if (!label && !unit) continue;
    if (!label) return failNote('請為每一項預設欄位填名稱，或移除空白項。', data);
    fields.push({ key: row.key || '', label, unit });
  }
  let preview = prior?.preview?.dataUrl ? prior.preview : null;
  if (pendingTypePreview === null) preview = null;
  else if (pendingTypePreview?.dataUrl) preview = pendingTypePreview;
  const record = { code, name, en, short, mountsEngine, fields };
  if (preview?.dataUrl) record.preview = { name: preview.name || '', dataUrl: preview.dataUrl };
  pendingTypePreview = undefined;
  if (prior) {
    const index = state.machineTypes.findIndex((item) => item.code === priorCode);
    state.machineTypes[index] = record;
  } else {
    state.machineTypes.push(record);
  }
  commit();
  toast(`${code} 種類已保存`);
  location.hash = '#/machines';
}

function clearTypePreview() {
  pendingTypePreview = null;
  const formId = specFormId();
  if (formId) {
    pullSpecs();
    formCache = rememberForm(formId);
  }
  notice = '';
  render();
}

async function setTypePreview(input) {
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  let dataUrl = '';
  try {
    dataUrl = await shrinkImage(file);
  } catch {
    toast('這張圖片未能讀取，請換一張再試');
    return;
  }
  const ref = await putMedia(dataUrl, 'type');
  pendingTypePreview = { name: file.name, dataUrl: ref };
  const formId = specFormId();
  if (formId) {
    pullSpecs();
    formCache = rememberForm(formId);
  }
  notice = '';
  render();
}

async function removeType(code) {
  const type = machineTypeByCode(code);
  if (!type) return;
  if (state.machines.some((item) => item.type === code)) {
    toast('仍有機械使用這個種類，不能刪除');
    return;
  }
  const ok = await ask('刪除這個種類', `${type.code} ${type.name} 會從種類名單移除。`, '確認刪除');
  if (!ok) return;
  state.machineTypes = state.machineTypes.filter((item) => item.code !== code);
  commit();
  toast('已刪除種類');
  location.hash = '#/machines';
}

function saveEngine(button) {
  pullSpecs();
  const data = readForm('engine-form');
  const id = button.dataset.id;
  const prior = engineById(id);
  let code = String(data.code || '').trim().toUpperCase();
  if (!code) code = nextEngineCode();
  if (!/^EN\d+$/.test(code)) return failNote('編號要用 EN 加號碼，例如 EN04。', data);
  if (state.engines.some((item) => item.code === code && item.id !== id)) return failNote('這個編號已經用過。', data);
  for (const key of ['manufacturer', 'model', 'serial']) {
    if (!String(data[key] || '').trim()) return failNote('廠商、型號和序列號都要填。', data);
  }
  const year = Number(data.yearMade);
  if (!Number.isInteger(year) || year < 1970 || year > 2035) return failNote('請填寫合理的出廠年份。', data);
  const hours = Number(data.hours);
  if (!Number.isFinite(hours) || hours < 0) return failNote('請填寫累計運行機鐘。', data);
  const oilRaw = String(data.oilHours ?? '').trim();
  const oilHours = oilRaw === '' ? '' : Number(oilRaw);
  if (oilHours !== '' && (!Number.isFinite(oilHours) || oilHours <= 0)) return failNote('機油更換週期要填正數小時，或留空。', data);
  const lastServiceRaw = Number(data.lastServiceHours ?? 0);
  const lastServiceHours = Number.isFinite(lastServiceRaw) && lastServiceRaw >= 0 ? lastServiceRaw : 0;

  const specList = [];
  for (const row of specRows) {
    const label = row.label.trim();
    const value = row.value.trim();
    const unit = row.unit.trim();
    if (!label && !value && !unit) continue;
    if (!label) return failNote('請為每一項規格填名稱，或刪掉空白項。', data);
    specList.push({ label, value, unit });
  }
  const record = {
    id: prior?.id || newId('e-'),
    code,
    manufacturer: data.manufacturer.trim(),
    model: data.model.trim(),
    serial: data.serial.trim(),
    yearMade: year,
    hours,
    lastServiceHours,
    specList,
    fuel: String(data.fuel || '').trim(),
    emission: String(data.emission || '').trim(),
    oilHours: data.oilHours === '' || data.oilHours == null ? '' : oilHours,
    mountedMachineId: prior?.mountedMachineId || '',
  };
  if (prior) Object.assign(prior, record);
  else state.engines.push(record);
  commit();
  toast(`${code} 已保存`);
  location.hash = `#/engines/${code}`;
}

async function removeEngine(id) {
  const engine = engineById(id);
  if (!engine) return;
  if (engine.mountedMachineId) {
    toast('這台引擎仍安裝在機械上，先拆卸才能刪除');
    return;
  }
  if (engineIsRepairing(engine, state.repairs) || state.repairs.some((item) => item.assetKind === 'engine' && item.engineId === id)) {
    toast('這台引擎仍有維修紀錄，不能刪除');
    return;
  }
  const ok = await ask('刪除這台引擎', `${engine.code} 會從名冊移除。`, '確認刪除');
  if (!ok) return;
  state.engines = state.engines.filter((item) => item.id !== id);
  commit();
  toast('已刪除引擎');
  location.hash = '#/engines';
}

function mountEngine(button) {
  const engine = engineById(button.dataset.id);
  const data = readForm('mount-form');
  const machine = machineById(data.hostId);
  const type = machineTypeByCode(machine?.type);
  const check = canMount({
    engine,
    machine,
    type,
    engines: state.engines,
    repairing: engineIsRepairing(engine, state.repairs),
  });
  if (!check.ok) {
    toast(check.reason);
    return;
  }
  engine.mountedMachineId = machine.id;
  state.engineTrail.push(trailRow('install', engine, machine, 0));
  commit();
  toast(`${engine.code} 已安裝於 ${machine.code}`);
  render();
}

async function unmountEngine(id) {
  const engine = engineById(id);
  const machine = machineById(engine?.mountedMachineId);
  if (!engine || !machine) return;
  const ok = await ask('拆卸引擎', `${engine.code} 會從 ${machine.code} 拆下，回到庫存待命。`, '確認拆卸');
  if (!ok) return;
  engine.mountedMachineId = '';
  state.engineTrail.push(trailRow('remove', engine, machine, 0));
  commit();
  toast(`${engine.code} 已拆卸回庫`);
  render();
}

function trailRow(kind, engine, machine, delta) {
  return {
    id: newId('et-'),
    at: trailStamp(),
    kind,
    actorId: currentUserId(),
    engineId: engine.id,
    engineCode: engine.code,
    machineId: machine?.id || '',
    machineCode: machine?.code || '',
    engineHours: Number(engine.hours) || 0,
    machineHours: Number(machine?.hours) || 0,
    delta,
  };
}

async function addPhoto(input) {
  const files = [...(input.files || [])];
  const machine = machineById(input.dataset.photoFor);
  input.value = '';
  if (!files.length || !machine) return;
  const added = [];
  let skipped = 0;
  for (const file of files) {
    try {
      const dataUrl = await shrinkImage(file, 1440);
      const ref = await putMedia(dataUrl, 'ph');
      added.push({ id: uid('ph-'), name: file.name, dataUrl: ref });
    } catch {
      skipped += 1;
    }
  }
  if (!added.length) {
    toast('圖片未能讀取，請換另一張再試');
    return;
  }
  if (!Array.isArray(machine.photos)) machine.photos = [];
  machine.photos = machine.photos.concat(added);
  commit();
  toast(skipped ? `已存入 IndexedDB ${added.length} 張（${skipped} 張略過）` : `已存入 IndexedDB ${added.length} 張照片`);
  render();
}

async function addLibraryPhoto(input) {
  const files = [...(input.files || [])];
  if (!files.length) return;
  await stageGalleryFiles(files, input);
}

function captureGalleryDraft() {
  const form = document.getElementById('library-form');
  if (!form) return;
  const takenOn = form.querySelector('[name="takenOn"]')?.value;
  const note = form.querySelector('[name="note"]')?.value;
  if (typeof takenOn === 'string') galleryDraft.takenOn = takenOn;
  if (typeof note === 'string') galleryDraft.note = note;
}

function inferGalleryTag(note) {
  const text = String(note || '');
  if (/進場|例行|巡檢|檢查/.test(text)) return '進場檢查';
  if (/故障|損壞|異常|漏油|報修/.test(text)) return '故障紀錄';
  if (/檢修|保養|更換|滑輪|鋼絲繩|維修/.test(text)) return '檢修保養';
  return '現場紀錄';
}

function onGalleryDragOver(event) {
  const zone = event.target?.closest?.('[data-gallery-drop]');
  if (!zone) return;
  event.preventDefault();
  zone.classList.add('is-dragover');
}

function onGalleryDragLeave(event) {
  const zone = event.target?.closest?.('[data-gallery-drop]');
  if (!zone) return;
  if (!zone.contains(event.relatedTarget)) zone.classList.remove('is-dragover');
}

function onGalleryDrop(event) {
  const zone = event.target?.closest?.('[data-gallery-drop]');
  if (!zone) return;
  event.preventDefault();
  zone.classList.remove('is-dragover');
  const files = [...(event.dataTransfer?.files || [])].filter((f) => f.type.startsWith('image/'));
  if (files.length) stageGalleryFiles(files);
}

async function stageGalleryFiles(files, input) {
  captureGalleryDraft();
  if (input) input.value = '';
  if (!files.length) return;
  let added = 0;
  for (const file of files) {
    try {
      const dataUrl = await shrinkImage(file, 1440);
      galleryDraft.staged.push({
        id: uid('stg-'),
        name: file.name,
        sizeBytes: file.size || Math.round((dataUrl.length * 3) / 4),
        dataUrl,
      });
      added += 1;
    } catch {}
  }
  if (!added) {
    toast('圖片未能讀取，請換另一張再試');
    return;
  }
  toast(`已暫存 ${added} 張相片，點擊「儲存此筆紀錄」即可入庫`);
  render();
}

function unstageGalleryPhoto(stageId) {
  captureGalleryDraft();
  galleryDraft.staged = galleryDraft.staged.filter((item) => item.id !== stageId);
  render();
}

async function saveGalleryBatch(machineId) {
  captureGalleryDraft();
  const machine = machineById(machineId);
  if (!machine) return;
  const takenOn = String(galleryDraft.takenOn || today()).trim();
  const note = String(galleryDraft.note || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(takenOn)) {
    toast('請先填寫拍攝日期');
    return;
  }
  if (!note) {
    toast('請先填寫這批圖片的說明');
    return;
  }
  if (!galleryDraft.staged.length) {
    toast('請先選擇或拖曳至少一張相片');
    return;
  }
  const user = personById(currentUserId());
  const uploader = user ? `${user.name}${user.title ? ` (${user.title})` : ''}` : '機械部人員';
  const batchId = uid('batch-');
  const tag = inferGalleryTag(note);
  const title = note.split(/[，。,.；;\n]/)[0].trim() || note;
  const added = [];
  for (const item of galleryDraft.staged) {
    const ref = await putMedia(item.dataUrl, 'lib');
    added.push({
      id: uid('lib-'),
      batchId,
      name: item.name,
      sizeBytes: item.sizeBytes,
      dataUrl: ref,
      takenOn,
      title,
      note,
      tag,
      uploader,
    });
  }
  if (!Array.isArray(machine.library)) machine.library = [];
  machine.library = machine.library.concat(added);
  galleryDraft = { takenOn: '', note: '', staged: [] };
  galleryOpen[batchId] = true;
  commit();
  toast(`已儲存紀錄（共 ${added.length} 張相片）`);
  render();
}

async function appendGalleryBatch(input) {
  const files = [...(input.files || [])];
  const machine = machineById(input.dataset.id);
  const batchKey = input.dataset.galleryAppend || '';
  input.value = '';
  if (!files.length || !machine || !batchKey) return;
  const existing = (machine.library || []).find((p) => (p.batchId || `${p.takenOn}|${p.note}`) === batchKey);
  if (!existing) return;
  const batchId = existing.batchId || batchKey;
  if (!existing.batchId) {
    for (const p of machine.library) {
      if (`${p.takenOn}|${p.note}` === batchKey) p.batchId = batchId;
    }
  }
  const added = [];
  for (const file of files) {
    try {
      const dataUrl = await shrinkImage(file, 1440);
      const ref = await putMedia(dataUrl, 'lib');
      added.push({
        id: uid('lib-'),
        batchId,
        name: file.name,
        sizeBytes: file.size || Math.round((dataUrl.length * 3) / 4),
        dataUrl: ref,
        takenOn: existing.takenOn,
        title: existing.title || existing.note,
        note: existing.note,
        tag: existing.tag || inferGalleryTag(existing.note),
        uploader: existing.uploader || personById(currentUserId())?.name || '機械部人員',
      });
    } catch {}
  }
  if (!added.length) return toast('圖片未能讀取，請換另一張再試');
  machine.library = machine.library.concat(added);
  galleryOpen[batchId] = true;
  commit();
  toast(`已補傳 ${added.length} 張相片到此紀錄`);
  render();
}

function toggleGalleryBatch(batchKey) {
  if (!batchKey) return;
  galleryOpen[batchKey] = !galleryOpen[batchKey];
  render();
}

function saveGalleryEdit(machineId, batchKey) {
  const machine = machineById(machineId);
  if (!machine || !batchKey) return;
  const form = document.querySelector(`[data-gallery-edit-form="${batchKey}"]`);
  if (!form) return;
  const takenOn = String(form.querySelector('[name="takenOn"]')?.value || '').trim();
  const title = String(form.querySelector('[name="title"]')?.value || '').trim();
  const note = String(form.querySelector('[name="note"]')?.value || '').trim();
  const tag = String(form.querySelector('[name="tag"]')?.value || '').trim() || '現場紀錄';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(takenOn) || !note) {
    toast('請填寫日期與說明');
    return;
  }
  for (const p of machine.library || []) {
    if ((p.batchId || `${p.takenOn}|${p.note}`) === batchKey) {
      p.batchId = p.batchId || batchKey;
      p.takenOn = takenOn;
      p.title = title || note.split(/[，。,.；;\n]/)[0].trim();
      p.note = note;
      p.tag = tag;
    }
  }
  galleryEditing = '';
  commit();
  toast('已更新圖片紀錄');
  render();
}

function downloadGalleryBatch(machineId, batchKey) {
  const machine = machineById(machineId);
  if (!machine || !batchKey) return;
  const items = (machine.library || []).filter((p) => (p.batchId || `${p.takenOn}|${p.note}`) === batchKey);
  if (!items.length) return;
  items.forEach((p, idx) => {
    const src = resolveMedia(p.dataUrl);
    if (!src) return;
    const a = document.createElement('a');
    a.href = src;
    a.download = p.name || `${machine.code}-${idx + 1}.jpg`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  });
  toast(`已開始下載 ${items.length} 張相片`);
}

function stepPhoto(machineId, dir, reopen, source) {
  const machine = machineById(machineId);
  if (!machine) return;
  if (source === 'library') {
    const photos = libraryOf(machine);
    const current = photoFocus[`${machineId}:library`];
    let index = photos.findIndex((item) => item.id === current);
    if (index < 0) index = 0;
    const next = index + Number(dir);
    if (next < 0 || next >= photos.length) return;
    photoFocus[`${machineId}:library`] = photos[next].id;
    if (reopen) previewLibrary(machineId, photos[next].id);
    return;
  }
  const photos = machine.photos;
  if (!photos.length) return;
  const current = photoFocus[machineId];
  let index = photos.findIndex((item) => item.id === current);
  if (index < 0) index = 0;
  const next = index + Number(dir);
  if (next < 0 || next >= photos.length) return;
  photoFocus[machineId] = photos[next].id;
  render();
  if (reopen) previewPhoto(machineId, photos[next].id);
}

function previewPhoto(machineId, photoId) {
  const machine = machineById(machineId);
  const photos = machine?.photos || [];
  const index = photos.findIndex((item) => item.id === photoId);
  const photo = index >= 0 ? photos[index] : photos[0];
  if (!photo) return;
  photoFocus[machineId] = photo.id;
  const at = photos.findIndex((item) => item.id === photo.id);
  const step =
    photos.length > 1
      ? `
    <button class="ef-btn small" type="button" data-act="photo-step" data-id="${esc(machine.id)}" data-dir="-1" data-view="1"${at === 0 ? ' disabled' : ''}>上一張</button>
    <span class="ef-field">${at + 1} / ${photos.length}</span>
    <button class="ef-btn small" type="button" data-act="photo-step" data-id="${esc(machine.id)}" data-dir="1" data-view="1"${at === photos.length - 1 ? ' disabled' : ''}>下一張</button>`
      : '';
  const cover =
    at === 0
      ? '<span class="ef-field">主預覽</span>'
      : `<button class="ef-btn small" type="button" data-act="make-cover" data-id="${esc(machine.id)}" data-photo="${esc(photo.id)}">設為主預覽</button>`;
  openPreview(
    photo.name || '預覽圖',
    photo.dataUrl,
    'image/jpeg',
    `${step}${cover}<button class="ef-btn danger small" type="button" data-act="delete-photo" data-id="${esc(machine.id)}" data-photo="${esc(photo.id)}">移除預覽圖</button>`,
  );
}

function previewLibrary(machineId, photoId) {
  const machine = machineById(machineId);
  const photos = libraryOf(machine);
  const index = photos.findIndex((item) => item.id === photoId);
  if (index < 0) return;
  const photo = photos[index];
  photoFocus[`${machineId}:library`] = photo.id;
  const step =
    photos.length > 1
      ? `
    <button class="ef-btn small" type="button" data-act="photo-step" data-source="library" data-id="${esc(machine.id)}" data-dir="-1" data-view="1"${index === 0 ? ' disabled' : ''}>上一張</button>
    <span class="ef-field">${index + 1} / ${photos.length}</span>
    <button class="ef-btn small" type="button" data-act="photo-step" data-source="library" data-id="${esc(machine.id)}" data-dir="1" data-view="1"${index === photos.length - 1 ? ' disabled' : ''}>下一張</button>`
      : '';
  const when = photo.takenOn ? photo.takenOn.replaceAll('-', '.') : '未記日期';
  openPreview(
    photo.note || photo.name || '圖片',
    photo.dataUrl,
    'image/jpeg',
    `<span class="ef-field">${esc(when)}</span>${step}<button class="ef-btn danger small" type="button" data-act="delete-library" data-id="${esc(machine.id)}" data-photo="${esc(photo.id)}">從圖片庫移除</button>`,
  );
}

function libraryOf(machine) {
  return (machine?.library || [])
    .slice()
    .sort((a, b) => String(b.takenOn).localeCompare(String(a.takenOn)) || String(b.id).localeCompare(String(a.id)));
}

function makeCover(machineId, photoId) {
  const machine = machineById(machineId);
  const photos = machine?.photos || [];
  const index = photos.findIndex((item) => item.id === photoId);
  if (index <= 0) return;
  const [photo] = photos.splice(index, 1);
  photos.unshift(photo);
  commit();
  toast('已設為主預覽');
  render();
  const dialog = document.getElementById('preview');
  if (dialog?.open) previewPhoto(machineId, photo.id);
}

function removePhoto(machineId, photoId) {
  const machine = machineById(machineId);
  if (!machine) return;
  machine.photos = machine.photos.filter((item) => item.id !== photoId);
  delete photoFocus[machineId];
  commit();
  toast('已移除預覽圖');
  render();
  const dialog = document.getElementById('preview');
  if (dialog?.open) closeDialog(dialog);
}

function removeLibraryPhoto(machineId, photoId) {
  const machine = machineById(machineId);
  if (!machine) return;
  const photos = libraryOf(machine);
  const index = photos.findIndex((item) => item.id === photoId);
  machine.library = (machine.library || []).filter((item) => item.id !== photoId);
  commit();
  toast('已從圖片庫移除');
  render();
  const dialog = document.getElementById('preview');
  const next = libraryOf(machine)[Math.min(Math.max(index, 0), libraryOf(machine).length - 1)];
  if (dialog?.open && next) previewLibrary(machine.id, next.id);
  else if (dialog?.open) closeDialog(dialog);
}

function savePerson(id) {
  const data = readForm('person-form');
  formCache = data;
  const name = String(data.name || '').trim();
  const title = String(data.title || '').trim();
  if (!name || !title) return failNote('請填寫姓名和職位。');
  if (!ROLES.some((item) => item.code === data.role)) return failNote('請選擇崗位。');
  if (data.reportsTo === id) return failNote('不能把自己設為上司。');
  const otherRoots = state.people.filter((person) => !person.reportsTo && person.id !== id);
  if (!data.reportsTo && otherRoots.length) return failNote('請選擇上司。部門只保留一位最高負責人。');
  const [division = 'Depot Operation', unit = 'BorePile / DTH Plant'] = String(data.orgSlot || '').split('|');
  const record = {
    id: id || newId('p-'),
    name,
    title,
    role: data.role,
    reportsTo: data.reportsTo,
    company: COMPANIES.includes(data.company) ? data.company : '',
    phone: String(data.phone || '').trim(),
    division,
    unit,
  };
  const prior = personById(id);
  if (prior) Object.assign(prior, record);
  else state.people.push(record);
  commit();
  toast(`${name} 資料已保存`);
  location.hash = `#/users?person=${record.id}`;
}

function failNote(text, data) {
  if (data) formCache = data;
  notice = flag('注意', text);
  render();
}

async function removePerson(id) {
  const person = personById(id);
  if (!person) return;
  if (descendants(id).size) {
    toast('請先把下屬改派給其他主管');
    return;
  }
  const used = state.repairs.some((repair) => repair.sessions.some((session) => staffIdsOf(session).includes(id)));
  if (used) {
    toast('這位人員仍有維修出勤紀錄，不能刪除');
    return;
  }
  const ok = await ask('刪除這位人員', `${person.name} 會從部門編制移除。`, '確認刪除');
  if (!ok) return;
  state.people = state.people.filter((item) => item.id !== id);
  if (currentUserId() === id) setCurrentUser(state.people[0]?.id || '');
  commit();
  toast('已刪除人員');
  location.hash = '#/users';
}

async function saveCert(button) {
  const data = readForm('cert-form');
  const meta = CERT_FORMS.find((item) => item.code === data.form);
  if (!meta) return failCert(data, '請選擇證書表格類型。');
  if (!machineById(data.machineId)) return failCert(data, '請選擇所屬機械。');
  if (!data.number.trim()) return failCert(data, '請填寫證書編號。');
  if (!data.issuedOn) return failCert(data, '請填寫簽發日期。');
  const lead = Number(data.leadDays);
  if (!Number.isFinite(lead) || lead < 0 || lead > 365) return failCert(data, '提前提醒日數請填 0 至 365。');
  const id = button.dataset.id;
  const prior = state.certificates.find((item) => item.id === id);
  let href = prior?.href || '';
  let mime = prior?.mime || '';
  const file = document.querySelector('#cert-form input[type="file"]')?.files?.[0];
  if (file) {
    const stored = await storeFile(file, 'cert');
    if (!stored) return failCert(data, '檔案太大或未能讀取。請使用 6 MB 以內的圖片或 PDF。');
    href = stored.href;
    mime = stored.mime;
  }
  button.setAttribute('aria-busy', 'true');
  const record = {
    id: prior?.id || newId('c-'),
    machineId: data.machineId,
    form: meta.code,
    number: data.number.trim(),
    issuedOn: data.issuedOn,
    expiresOn: data.expiresOn || '',
    leadDays: lead,
    href,
    mime,
  };
  if (prior) Object.assign(prior, record);
  else state.certificates.push(record);
  commit();
  toast('證書已保存');
  location.hash = '#/papers';
}

function failCert(data, text) {
  formCache = data;
  notice = flag('注意', text);
  render();
}

async function removeCert(id) {
  const cert = state.certificates.find((item) => item.id === id);
  if (!cert) return;
  const ok = await ask('刪除這份證書', `${cert.number} 會從名冊移除。`, '確認刪除');
  if (!ok) return;
  state.certificates = state.certificates.filter((item) => item.id !== id);
  commit();
  toast('已刪除證書');
  location.hash = '#/papers';
}

async function saveDoc(button) {
  const data = readForm('doc-form');
  if (!data.title.trim()) return failDoc(data, '請填寫文件標題。');
  if (!DOC_KINDS.some((item) => item.code === data.kind)) return failDoc(data, '請選擇文件類別。');
  const id = button.dataset.id;
  const prior = state.documents.find((item) => item.id === id);
  let href = prior?.href || '';
  let mime = prior?.mime || '';
  const file = document.querySelector('#doc-form input[type="file"]')?.files?.[0];
  if (file) {
    const stored = await storeFile(file, 'doc');
    if (!stored) return failDoc(data, '檔案太大或未能讀取。請使用 6 MB 以內的圖片或 PDF。');
    href = stored.href;
    mime = stored.mime;
  }
  if (!href) return failDoc(data, '請選擇要上傳的檔案。');
  button.setAttribute('aria-busy', 'true');
  const record = {
    id: prior?.id || newId('d-'),
    machineId: data.machineId,
    kind: data.kind,
    title: data.title.trim(),
    href,
    mime,
  };
  if (prior) Object.assign(prior, record);
  else state.documents.push(record);
  commit();
  toast('技術文件已保存');
  location.hash = '#/papers/docs';
}

function failDoc(data, text) {
  formCache = data;
  notice = flag('注意', text);
  render();
}

async function removeDoc(id) {
  const doc = state.documents.find((item) => item.id === id);
  if (!doc) return;
  const ok = await ask('刪除這份文件', `${doc.title} 會從名冊移除。`, '確認刪除');
  if (!ok) return;
  state.documents = state.documents.filter((item) => item.id !== id);
  commit();
  toast('已刪除文件');
  location.hash = '#/papers/docs';
}

function previewDoc(source, id) {
  const item =
    source === 'cert'
      ? state.certificates.find((cert) => cert.id === id)
      : state.documents.find((doc) => doc.id === id);
  if (!item?.href) {
    toast('這份紀錄尚未上傳可預覽的檔案');
    return;
  }
  const title = item.title || item.number;
  openPreview(title, item.href, item.mime);
}

function openPreview(title, href, mime, extra = '') {
  const src = safeSrc(href);
  if (!src) {
    toast('這個檔案暫時無法預覽');
    return;
  }
  const pdf = mime === 'application/pdf' || src.startsWith('data:application/pdf');
  const dialog = document.getElementById('preview');
  dialog.innerHTML = `<div class="ef-panel">
    <p class="ef-eyebrow slash">AIC Document Viewer</p>
    <h2>${esc(title)}</h2>
    ${pdf ? `<iframe src="${src}" title="${esc(title)}"></iframe>` : `<img src="${src}" alt="${esc(title)}">`}
    <p class="ef-actions">${extra}<button class="ef-btn go" type="button" data-close>關閉預覽</button></p></div>`;
  if (!dialog.open) dialog.showModal();
}

async function storeFile(file, hint = 'file') {
  if (file.size > 6 * 1024 * 1024) return null;
  try {
    if (file.type.startsWith('image/') && file.type !== 'image/svg+xml') {
      const dataUrl = await shrinkImage(file, 1600);
      const href = await putMedia(dataUrl, hint);
      return { href, mime: 'image/jpeg' };
    }
    const dataUrl = await readDataUrl(file);
    const href = await putMedia(String(dataUrl), hint);
    return { href, mime: file.type || 'application/octet-stream' };
  } catch {
    return null;
  }
}

function shrinkImage(file, max = 1280) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      const scale = Math.min(1, max / Math.max(image.width, image.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/jpeg', 0.8));
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('image'));
    };
    image.src = url;
  });
}

function readDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function readForm(id) {
  const form = document.getElementById(id);
  return form ? Object.fromEntries(new FormData(form).entries()) : {};
}

function rememberForm(id) {
  const data = readForm(id);
  if (id === 'type-form') data.mountsEngine = document.querySelector('#type-form [name="mountsEngine"]')?.checked ? '1' : '';
  return data;
}

function flag(name, text) {
  return `<p class="ef-notice" data-flag="${esc(name)}">${esc(text)}</p>`;
}

function openSheet(html) {
  const dialog = document.getElementById('sheet');
  dialog.innerHTML = html;
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  const headEl = dialog.querySelector('header');
  if (headEl) {
    headEl.setAttribute('tabindex', '-1');
    headEl.focus({ preventScroll: true });
  }
}

function openMore() {
  openSheet(`<div class="body"><div class="grab"></div>
    <header><span class="ef-pair"><span class="ef-eyebrow slash">AIC Menu</span><span>戰術選單</span></span></header>
    <button class="ef-act" type="button" data-go="#/fleet"><span>設備總覽</span></button>
    <button class="ef-act" type="button" data-go="#/engines"><span>動力引擎</span></button>
    <button class="ef-act" type="button" data-go="#/hours"><span>機鐘打卡</span></button>
    <button class="ef-act" type="button" data-go="#/papers"><span>證書及圖紙</span></button>
    <button class="ef-act" type="button" data-go="#/dept"><span>部門組織圖</span></button>
    <button class="ef-act" type="button" data-go="#/users"><span>人員管理</span></button>
    <button class="ef-act" type="button" data-act="open-vault"><span>數據備份與報表中心</span></button>
    <button class="ef-act" type="button" data-act="theme"><span>切換深淺主題</span></button>
    <button class="ef-act" type="button" data-close><span>關閉</span></button>
  </div>`);
}

function ask(title, text, confirm) {
  const dialog = document.getElementById('ask');
  dialog.innerHTML = `<div class="ef-panel"><h2>${esc(title)}</h2><p>${esc(text)}</p>
    <p class="ef-actions"><button class="ef-btn danger" type="button" data-close="ok">${esc(confirm)}</button>
    <button class="ef-btn" type="button" data-close>取消</button></p></div>`;
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'ok'), { once: true });
    if (!dialog.open) dialog.showModal();
  });
}

async function resetAll() {
  const vault = document.getElementById('ask');
  if (vault?.open) closeDialog(vault);
  const ok = await ask('恢復示例資料', '這部瀏覽器上新增或修改的機械、維修、機鐘、證書、照片與人員會被清除並還原為預設示例。建議先匯出 JSON 備份。', '清除並恢復示例');
  if (!ok) return;
  await clearMediaVault();
  resetData();
  Object.assign(state, getState());
  toast('已恢復示例資料');
  location.hash = '#/';
  render();
}

function flipTheme(event, actor) {
  const html = document.documentElement;
  const isDark = () =>
    html.dataset.theme === 'dark' || (!html.dataset.theme && matchMedia('(prefers-color-scheme: dark)').matches);
  const apply = () => {
    capture();
    html.dataset.theme = isDark() ? 'light' : 'dark';
    try {
      localStorage.setItem('theme', html.dataset.theme);
    } catch {}
    const dialog = document.getElementById('sheet');
    if (dialog?.open) closeDialog(dialog);
    render();
  };
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced || !document.startViewTransition || !actor?.getBoundingClientRect) {
    apply();
    return;
  }
  const box = actor.getBoundingClientRect();
  const x = event.clientX || box.left + box.width / 2;
  const y = event.clientY || box.top + box.height / 2;
  const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  html.classList.add('ef-theming');
  const transition = document.startViewTransition(apply);
  transition.ready
    .then(() => {
      html.animate(
        { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
        {
          duration: Math.max(240, Math.min(580, radius / 3)),
          easing: 'cubic-bezier(0.7, 0, 0.2, 1)',
          pseudoElement: '::view-transition-new(root)',
        },
      );
    })
    .catch(() => {});
  transition.finished.finally(() => html.classList.remove('ef-theming'));
}

function enableNotify() {
  if (!('Notification' in window)) {
    toast('這部瀏覽器不支援系統通知，提醒仍會保留在頂部');
    return;
  }
  Notification.requestPermission().then((permission) => {
    if (permission !== 'granted') {
      toast('未授權系統通知，提醒仍會保留在頂部');
      return;
    }
    state.settings.notified[currentUserId()] = '';
    commit();
    toast('已開啟桌面到期推播');
    pushNotify();
    render();
  });
}

function pushNotify() {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const user = personById(currentUserId());
  if (!user || (user.role !== 'logistics' && user.role !== 'manager')) return;
  const due = dueCertificates(state);
  if (!due.length) return;
  const day = today();
  if (state.settings.notified?.[user.id] === day) return;
  state.settings.notified[user.id] = day;
  commit();
  const note = new Notification('機械部管理系統 // AIC ALERT', { body: `現有 ${due.length} 份證書需要安排續期` });
  note.onclick = () => {
    location.hash = '#/papers';
    window.focus();
  };
}

function saveDrill(button) {
  const data = readForm('drill-form');
  const id = button.dataset.id || '';
  const code = String(data.code || '').trim().toUpperCase();
  const name = String(data.name || '').trim();
  if (!code || !name) {
    formCache = data;
    notice = flag('注意', '請填寫鑽具編號與名稱。');
    render();
    return;
  }
  const dup = (state.drills || []).find((d) => d.code.toUpperCase() === code && d.id !== id);
  if (dup) {
    formCache = data;
    notice = flag('注意', `編號 ${code} 已經存在。`);
    render();
    return;
  }
  const wearMeters = Math.max(0, Number(data.wearMeters) || 0);
  const maxMeters = Math.max(1, Number(data.maxMeters) || 500);
  const record = {
    id: id || newId('d-'),
    code,
    category: data.category || 'CASING',
    name,
    company: data.company || '建榮',
    discipline: data.discipline || 'BP',
    spec: String(data.spec || '').trim(),
    serial: String(data.serial || '').trim(),
    site: data.site || '屯門工場',
    mountedMachineId: id ? drillById(id)?.mountedMachineId || '' : '',
    status: data.status || '在倉待命',
    wearMeters,
    maxMeters,
    note: String(data.note || '').trim(),
    updatedOn: today(),
  };
  if (!Array.isArray(state.drills)) state.drills = [];
  if (id) {
    const idx = state.drills.findIndex((d) => d.id === id);
    if (idx >= 0) state.drills[idx] = record;
  } else {
    state.drills.push(record);
  }
  commit();
  formCache = null;
  notice = '';
  toast(id ? `${code} 已更新` : `已登記新鑽具 ${code}`);
  location.hash = `#/drills/${encodeURIComponent(code)}`;
}

async function removeDrill(id) {
  const drill = drillById(id);
  if (!drill) return;
  if (!(await confirmAsk('刪除鑽具', `確定刪除 ${drill.code}（${drill.name}）嗎？此動作無法復原。`))) return;
  state.drills = (state.drills || []).filter((d) => d.id !== id);
  state.drillLogs = (state.drillLogs || []).filter((l) => l.drillId !== id);
  commit();
  toast(`已刪除 ${drill.code}`);
  location.hash = '#/drills';
}

function transferDrill(id) {
  const drill = drillById(id);
  const form = document.getElementById('drill-transfer-form');
  if (!drill || !form) return;
  const data = readForm('drill-transfer-form');
  const prevSite = drill.site;
  drill.site = data.site || drill.site;
  drill.mountedMachineId = data.mountedMachineId || '';
  drill.status = data.status || drill.status;
  drill.updatedOn = today();
  if (!Array.isArray(state.drillLogs)) state.drillLogs = [];
  state.drillLogs.push({
    id: newId('dl-'),
    drillId: drill.id,
    drillCode: drill.code,
    at: trailStamp(),
    kind: 'transfer',
    fromSite: prevSite,
    toSite: drill.site,
    deltaMeters: 0,
    totalMeters: drill.wearMeters,
    actorId: currentUserId(),
    note: String(data.note || '').trim() || `調撥至 ${drill.site}`,
  });
  commit();
  toast(`${drill.code} 已更新部署至 ${drill.site}`);
  render();
}

function logDrillWear(id) {
  const drill = drillById(id);
  const form = document.getElementById('drill-wear-form');
  if (!drill || !form) return;
  const data = readForm('drill-wear-form');
  const delta = Number(data.deltaMeters);
  if (!Number.isFinite(delta) || delta <= 0) {
    toast('請輸入大於 0 的進尺米數');
    return;
  }
  drill.wearMeters = (Number(drill.wearMeters) || 0) + delta;
  drill.updatedOn = today();
  if (!Array.isArray(state.drillLogs)) state.drillLogs = [];
  state.drillLogs.push({
    id: newId('dl-'),
    drillId: drill.id,
    drillCode: drill.code,
    at: trailStamp(),
    kind: 'wear',
    fromSite: drill.site,
    toSite: drill.site,
    deltaMeters: delta,
    totalMeters: drill.wearMeters,
    actorId: currentUserId(),
    note: String(data.note || '').trim() || `累加鑽進 +${delta}m`,
  });
  commit();
  toast(`${drill.code} 已累加 +${delta}m（累計 ${drill.wearMeters}m）`);
  render();
}

async function refurbishDrill(id) {
  const drill = drillById(id);
  if (!drill) return;
  if (!(await confirmAsk('翻新完成並歸零進尺', `確定將 ${drill.code} 標記為已翻新、進尺損耗歸零並設為「在倉待命」？`))) return;
  drill.wearMeters = 0;
  drill.status = '在倉待命';
  drill.updatedOn = today();
  if (!Array.isArray(state.drillLogs)) state.drillLogs = [];
  state.drillLogs.push({
    id: newId('dl-'),
    drillId: drill.id,
    drillCode: drill.code,
    at: trailStamp(),
    kind: 'refurbish',
    fromSite: drill.site,
    toSite: drill.site,
    deltaMeters: 0,
    totalMeters: 0,
    actorId: currentUserId(),
    note: '完成翻新／更換耐磨件，累計進尺歸零重新計算',
  });
  commit();
  toast(`${drill.code} 已完成翻新並歸零`);
  render();
}

function openCasingModal(poolId, mode) {
  const pool = (state.casingPools || []).find((p) => p.id === poolId);
  if (!pool) return;
  const dialog = document.getElementById('ask');
  dialog.innerHTML = renderCasingActionDialog(pool, mode);
  if (!dialog.open) dialog.showModal();
}

function inspectCasingPiece(poolId, pieceId) {
  const pool = (state.casingPools || []).find((p) => p.id === poolId);
  const piece = (pool?.pieces || []).find((x) => x.id === pieceId);
  if (!pool || !piece) return;
  const dialog = document.getElementById('ask');
  dialog.innerHTML = renderCasingPieceDialog(pool, piece);
  if (!dialog.open) dialog.showModal();
}

function submitCasingAction(poolId, mode) {
  const pool = (state.casingPools || []).find((p) => p.id === poolId);
  const form = document.getElementById('casing-action-form');
  if (!pool || !form) return;
  const fd = new FormData(form);
  const site = String(fd.get('site') || '').trim();
  const pickedIds = new Set(fd.getAll('pickId').map(String).filter(Boolean));
  if (!site || !pickedIds.size) {
    toast('請選擇地盤並至少勾選 1 支套管');
    return;
  }
  const now = trailStamp();
  const actorId = currentUserId();
  const note = String(fd.get('note') || '').trim();
  if (!Array.isArray(state.casingLogs)) state.casingLogs = [];

  if (mode === 'dispatch') {
    const moved = (pool.pieces || []).filter((x) => x.status === '在庫' && pickedIds.has(x.id));
    if (!moved.length) return;
    let sent = 0;
    for (const p of moved) {
      const len = Number(p.currentLength) || 0;
      sent += len;
      p.status = '地盤中';
      p.site = site;
      if (!Array.isArray(p.history)) p.history = [];
      p.history.push({ at: now, kind: 'dispatch', site, prevLen: len, nextLen: len, loss: 0, actorId, note: note || `出車派送至 ${site}` });
    }
    state.casingLogs.push({
      id: newId('cl-'),
      poolId: pool.id,
      diameter: pool.diameter,
      at: now,
      kind: 'dispatch',
      site,
      pcs: moved.length,
      sentMeters: +sent.toFixed(2),
      measuredMeters: 0,
      lossMeters: 0,
      scrappedPcs: 0,
      scrappedMeters: 0,
      actorId,
      note: note || `派送 ${moved.map((p) => `${p.tag}(${p.currentLength.toFixed(1)}m)`).join('、')} 至 ${site}`,
    });
    toast(`已派送 ${pool.diameter} 套管 ${moved.length} 支（共 ${sent.toFixed(1)}m）至 ${site}`);
  } else {
    const picked = (pool.pieces || []).filter((x) => x.status === '地盤中' && x.site === site && pickedIds.has(x.id));
    if (!picked.length) return;
    let sent = 0;
    let measuredTotal = 0;
    let cutLossTotal = 0;
    let scrapPcs = 0;
    let scrapMeters = 0;
    let returnedCount = 0;

    for (const p of picked) {
      const orig = Number(p.currentLength) || 0;
      sent += orig;
      if (!Array.isArray(p.history)) p.history = [];
      const isScrap = fd.get(`scrap_${p.id}`) === '1';
      const mVal = isScrap ? 0 : Math.min(orig, Math.max(0, Number(fd.get(`measured_${p.id}`)) || 0));
      if (isScrap || mVal <= 0) {
        scrapPcs += 1;
        scrapMeters += orig;
        p.status = '已報廢';
        p.currentLength = 0;
        p.site = site;
        p.history.push({ at: now, kind: 'scrap', site, prevLen: orig, nextLen: 0, loss: orig, actorId, note: note || `由 ${site} 拉回檢驗後判定報廢` });
      } else {
        const cutLoss = Math.max(0, +(orig - mVal).toFixed(2));
        measuredTotal += mVal;
        cutLossTotal += cutLoss;
        returnedCount += 1;
        p.status = '在庫';
        p.site = '屯門工場';
        p.currentLength = +mVal.toFixed(2);
        p.history.push({ at: now, kind: 'return', site, prevLen: orig, nextLen: p.currentLength, loss: cutLoss, actorId, note: note || `由 ${site} 回倉實測 ${p.currentLength.toFixed(1)}m（切損 ${cutLoss.toFixed(1)}m）` });
      }
    }

    state.casingLogs.push({
      id: newId('cl-'),
      poolId: pool.id,
      diameter: pool.diameter,
      at: now,
      kind: 'return',
      site,
      pcs: picked.length,
      sentMeters: +sent.toFixed(2),
      measuredMeters: +measuredTotal.toFixed(2),
      lossMeters: +cutLossTotal.toFixed(2),
      scrappedPcs: scrapPcs,
      scrappedMeters: +scrapMeters.toFixed(2),
      actorId,
      note: note || `由 ${site} 逐支回倉 ${picked.length} 支（入倉 ${returnedCount} 支 / ${measuredTotal.toFixed(1)}m，切損 ${cutLossTotal.toFixed(1)}m，報廢 ${scrapPcs} 支）`,
    });
    toast(`已歸因 ${site} 並回倉入帳：入倉 ${returnedCount} 支 (${measuredTotal.toFixed(1)}m)，切損 ${cutLossTotal.toFixed(1)}m，報廢 ${scrapPcs} 支`);
  }
  commit();
  const dialog = document.getElementById('ask');
  if (dialog?.open) closeDialog(dialog);
  render();
}

function openRodModal(poolId, mode) {
  const pool = (state.rodPools || []).find((p) => p.id === poolId);
  if (!pool) return;
  const dialog = document.getElementById('ask');
  dialog.innerHTML = renderRodActionDialog(pool, mode);
  if (!dialog.open) dialog.showModal();
}

function submitRodAction(poolId, mode) {
  const pool = (state.rodPools || []).find((p) => p.id === poolId);
  if (!pool) return;
  const data = readForm('rod-action-form');
  const qty = Math.floor(Number(data.qty));
  if (!Number.isFinite(qty) || qty <= 0) {
    toast('請輸入大於 0 的枝數');
    return;
  }
  if (!pool.sites) pool.sites = {};
  if (!Array.isArray(state.rodLogs)) state.rodLogs = [];

  const getQty = (loc) => (loc === '屯門工場' ? Number(pool.depotQty || 0) : Number(pool.sites[loc] || 0));
  const setQty = (loc, val) => {
    const clean = Math.max(0, Math.floor(val));
    if (loc === '屯門工場') pool.depotQty = clean;
    else if (clean <= 0) delete pool.sites[loc];
    else pool.sites[loc] = clean;
  };

  if (mode === 'transfer') {
    const from = data.fromSite;
    const to = data.toSite;
    if (!from || !to || from === to) {
      toast('調出與調入地點不能相同');
      return;
    }
    if (qty > getQty(from)) {
      toast(`${from} 結存不足（現有 ${getQty(from)} 枝）`);
      return;
    }
    setQty(from, getQty(from) - qty);
    setQty(to, getQty(to) + qty);
    state.rodLogs.push({
      id: newId('rl-'),
      poolId: pool.id,
      rodName: pool.name,
      at: trailStamp(),
      kind: 'dispatch',
      fromSite: from,
      toSite: to,
      qty,
      actorId: currentUserId(),
      note: String(data.note || '').trim() || `由 ${from} 批量調撥 ${qty} 枝至 ${to}`,
    });
    toast(`已批量調撥 ${qty} 枝（${from} → ${to}）`);
  } else {
    const kind = data.kind || 'repair';
    const from = data.fromSite || '屯門工場';
    if (kind === 'fixed') {
      if (qty > Number(pool.repairQty || 0)) {
        toast(`待修絲扣數量不足（現有 ${pool.repairQty} 枝）`);
        return;
      }
      pool.repairQty -= qty;
      pool.depotQty = Number(pool.depotQty || 0) + qty;
      state.rodLogs.push({
        id: newId('rl-'),
        poolId: pool.id,
        rodName: pool.name,
        at: trailStamp(),
        kind: 'fixed',
        fromSite: '絲扣待修區',
        toSite: '屯門工場',
        qty,
        actorId: currentUserId(),
        note: String(data.note || '').trim() || `修復絲扣完成入倉 ${qty} 枝`,
      });
      toast(`已修復入倉 ${qty} 枝`);
    } else {
      if (qty > getQty(from)) {
        toast(`${from} 結存不足（現有 ${getQty(from)} 枝）`);
        return;
      }
      setQty(from, getQty(from) - qty);
      if (kind === 'repair') pool.repairQty = Number(pool.repairQty || 0) + qty;
      else pool.scrappedQty = Number(pool.scrappedQty || 0) + qty;
      state.rodLogs.push({
        id: newId('rl-'),
        poolId: pool.id,
        rodName: pool.name,
        at: trailStamp(),
        kind,
        fromSite: from,
        toSite: kind === 'repair' ? '絲扣待修區' : '報廢',
        qty,
        actorId: currentUserId(),
        note: String(data.note || '').trim() || (kind === 'repair' ? `送修絲扣 ${qty} 枝` : `批量報廢 ${qty} 枝`),
      });
      toast(kind === 'repair' ? `已轉入待修絲扣 ${qty} 枝` : `已批量報廢 ${qty} 枝`);
    }
  }
  commit();
  const dialog = document.getElementById('ask');
  if (dialog?.open) closeDialog(dialog);
  render();
}

function saveTool(button) {
  const data = readForm('tool-form');
  const id = button.dataset.id || '';
  const code = String(data.code || '').trim().toUpperCase();
  const name = String(data.name || '').trim();
  if (!code || !name) {
    formCache = data;
    notice = flag('注意', '請填寫地盤工具編號與名稱。');
    render();
    return;
  }
  const dup = (state.siteTools || []).find((t) => t.code.toUpperCase() === code && t.id !== id);
  if (dup) {
    formCache = data;
    notice = flag('注意', `編號 ${code} 已經存在。`);
    render();
    return;
  }
  const record = {
    id: id || newId('tl-'),
    code,
    category: data.category || 'MAN_CAGE',
    name,
    company: data.company || '建榮',
    discipline: data.discipline || 'BP',
    spec: String(data.spec || '').trim(),
    swl: String(data.swl || '').trim(),
    certNo: String(data.certNo || '').trim(),
    certExpiresOn: String(data.certExpiresOn || '').trim(),
    site: data.site || '屯門工場',
    custodianId: data.custodianId || 'p-pang-wh',
    status: data.status || '在倉待命',
    note: String(data.note || '').trim(),
    updatedOn: today(),
  };
  if (!Array.isArray(state.siteTools)) state.siteTools = [];
  if (id) {
    const idx = state.siteTools.findIndex((t) => t.id === id);
    if (idx >= 0) state.siteTools[idx] = record;
  } else {
    state.siteTools.push(record);
  }
  commit();
  formCache = null;
  notice = '';
  toast(id ? `${code} 已更新` : `已登記地盤工具 ${code}`);
  location.hash = `#/tools/${encodeURIComponent(code)}`;
}

async function removeTool(id) {
  const tool = toolById(id);
  if (!tool) return;
  if (!(await confirmAsk('刪除地盤工具', `確定刪除 ${tool.code}（${tool.name}）嗎？此動作無法復原。`))) return;
  state.siteTools = (state.siteTools || []).filter((t) => t.id !== id);
  state.toolLogs = (state.toolLogs || []).filter((l) => l.toolId !== id);
  commit();
  toast(`已刪除 ${tool.code}`);
  location.hash = '#/tools';
}

function transferTool(id) {
  const tool = toolById(id);
  const form = document.getElementById('tool-transfer-form');
  if (!tool || !form) return;
  const data = readForm('tool-transfer-form');
  const prevSite = tool.site;
  tool.site = data.site || tool.site;
  tool.custodianId = data.custodianId || tool.custodianId;
  tool.status = data.status || (tool.site === '屯門工場' ? '在倉待命' : '地盤使用中');
  tool.updatedOn = today();
  if (!Array.isArray(state.toolLogs)) state.toolLogs = [];
  state.toolLogs.push({
    id: newId('tll-'),
    toolId: tool.id,
    toolCode: tool.code,
    at: trailStamp(),
    kind: tool.site === '屯門工場' ? 'return' : 'checkout',
    fromSite: prevSite,
    toSite: tool.site,
    custodianId: tool.custodianId,
    actorId: currentUserId(),
    note: String(data.note || '').trim() || `調撥至 ${tool.site}`,
  });
  commit();
  toast(`${tool.code} 已更新至 ${tool.site}`);
  render();
}

function returnTool(id) {
  const tool = toolById(id);
  if (!tool) return;
  const prevSite = tool.site;
  tool.site = '屯門工場';
  tool.status = '在倉待命';
  tool.custodianId = 'p-pang-wh';
  tool.updatedOn = today();
  if (!Array.isArray(state.toolLogs)) state.toolLogs = [];
  state.toolLogs.push({
    id: newId('tll-'),
    toolId: tool.id,
    toolCode: tool.code,
    at: trailStamp(),
    kind: 'return',
    fromSite: prevSite,
    toSite: '屯門工場',
    custodianId: tool.custodianId,
    actorId: currentUserId(),
    note: `由 ${prevSite} 歸還入屯門工場待命`,
  });
  commit();
  toast(`${tool.code} 已歸還屯門工場`);
  render();
}

function inspectTool(id) {
  const tool = toolById(id);
  const form = document.getElementById('tool-inspect-form');
  if (!tool || !form) return;
  const data = readForm('tool-inspect-form');
  const fail = data.result === 'fail';
  if (fail) tool.status = '待檢驗／維修';
  tool.updatedOn = today();
  if (!Array.isArray(state.toolLogs)) state.toolLogs = [];
  state.toolLogs.push({
    id: newId('tll-'),
    toolId: tool.id,
    toolCode: tool.code,
    at: trailStamp(),
    kind: 'inspect',
    fromSite: tool.site,
    toSite: tool.site,
    custodianId: tool.custodianId,
    actorId: currentUserId(),
    note: String(data.note || '').trim() || (fail ? '現場巡檢發現異常，轉入待檢驗／維修' : '現場安全巡檢合格'),
  });
  commit();
  toast(fail ? `${tool.code} 已標記異常並轉入待檢修` : `${tool.code} 巡檢合格已存檔`);
  render();
}

function renewToolCert(id) {
  const tool = toolById(id);
  if (!tool) return;
  const baseDate = tool.certExpiresOn && tool.certExpiresOn > today() ? tool.certExpiresOn : today();
  const dt = new Date(`${baseDate}T00:00:00Z`);
  if (!Number.isFinite(dt.getTime())) return;
  dt.setUTCMonth(dt.getUTCMonth() + 6);
  const nextExpiry = dt.toISOString().slice(0, 10);
  tool.certExpiresOn = nextExpiry;
  if (tool.status === '待檢驗／維修') tool.status = tool.site === '屯門工場' ? '在倉待命' : '地盤使用中';
  tool.updatedOn = today();
  if (!Array.isArray(state.toolLogs)) state.toolLogs = [];
  state.toolLogs.push({
    id: newId('tll-'),
    toolId: tool.id,
    toolCode: tool.code,
    at: trailStamp(),
    kind: 'renew',
    fromSite: tool.site,
    toSite: tool.site,
    custodianId: tool.custodianId,
    actorId: currentUserId(),
    note: `完成半年表格六／七複檢，有效期展延至 ${nextExpiry}`,
  });
  commit();
  toast(`${tool.code} 已完成半年複檢（到期日 ${nextExpiry}）`);
  render();
}

function openTransferNew(kind = 'machine') {
  const dialog = document.getElementById('ask');
  dialog.innerHTML = renderTransferNewDialog(state, kind);
  if (!dialog.open) dialog.showModal();
}

function submitTransferNew() {
  const data = readForm('transfer-new-form');
  const kind = ['machine', 'drill', 'tool'].includes(data.assetKind) ? data.assetKind : 'machine';
  const asset = kind === 'drill' ? drillById(data.assetId) : kind === 'tool' ? toolById(data.assetId) : machineById(data.assetId);
  const toSite = String(data.toSite || '').trim();
  const reason = String(data.reason || '').trim();
  if (!asset || !toSite || !reason) {
    toast('請選擇設備、目標地盤並填寫調動原因');
    return;
  }
  if (asset.site === toSite) {
    toast(`${asset.code} 目前已在 ${toSite}，請選擇其他目標地盤`);
    return;
  }
  const now = trailStamp();
  const numCode = nextTransferNumber();
  const assetName = kind === 'machine' ? `${asset.manufacturer} ${asset.model}`.trim() : asset.name;
  if (!Array.isArray(state.transfers)) state.transfers = [];
  state.transfers.unshift({
    id: newId('tr-'),
    number: numCode,
    assetKind: kind,
    assetId: asset.id,
    assetCode: asset.code,
    assetName,
    fromSite: asset.site || '屯門工場',
    toSite,
    requestedDate: data.requestedDate || today(),
    requesterId: currentUserId(),
    approverId: '',
    status: 'pending',
    reason,
    transportNote: '',
    createdAt: now,
    timeline: [
      { at: now, status: 'pending', actorId: currentUserId(), note: `提交申請：${reason}` },
    ],
  });
  commit();
  const dialog = document.getElementById('ask');
  if (dialog?.open) closeDialog(dialog);
  toast(`已提交調動申請 ${numCode}（待管理層審批）`);
  render();
}

function openTransferStep(id, nextStatus) {
  const tr = transferById(id);
  if (!tr) return;
  const dialog = document.getElementById('ask');
  dialog.innerHTML = renderTransferStepDialog(tr, nextStatus);
  if (!dialog.open) dialog.showModal();
}

function inspectTransfer(id) {
  const tr = transferById(id);
  if (!tr) return;
  const dialog = document.getElementById('ask');
  dialog.innerHTML = renderTransferDetailDialog(tr);
  if (!dialog.open) dialog.showModal();
}

function confirmTransferStep(id, nextStatus) {
  const tr = transferById(id);
  if (!tr) return;
  const data = readForm('transfer-step-form');
  const note = String(data.note || '').trim();
  const now = trailStamp();
  const actorId = currentUserId();

  tr.status = nextStatus;
  if (nextStatus === 'approved' || nextStatus === 'rejected') tr.approverId = actorId;
  if (note) tr.transportNote = note;
  if (!Array.isArray(tr.timeline)) tr.timeline = [];

  const defaultNotes = {
    approved: '管理層批核通過，准予安排出車',
    rejected: '申請已駁回',
    in_transit: '工場／運輸組已裝車出發運送',
    completed: `已送達 ${tr.toSite} 簽收完成，設備位置已同步`,
  };
  tr.timeline.push({ at: now, status: nextStatus, actorId, note: note || defaultNotes[nextStatus] || '' });

  // Sync actual asset status & location on transit / completion!
  if (tr.assetKind === 'machine') {
    const m = machineById(tr.assetId);
    if (m) {
      if (nextStatus === 'in_transit' && m.status !== '維修中') m.status = '調遷';
      if (nextStatus === 'completed') {
        m.site = tr.toSite;
        const preset = SITE_PRESETS.find((s) => s.name === tr.toSite);
        if (preset) {
          m.lat = preset.lat;
          m.lng = preset.lng;
        }
        if (m.status === '調遷') m.status = '運作中';
      }
    }
  } else if (tr.assetKind === 'drill' && nextStatus === 'completed') {
    const d = drillById(tr.assetId);
    if (d) {
      const prevSite = d.site;
      d.site = tr.toSite;
      d.status = tr.toSite === '屯門工場' ? '在倉待命' : '運作中';
      d.updatedOn = today();
      if (!Array.isArray(state.drillLogs)) state.drillLogs = [];
      state.drillLogs.push({
        id: newId('dl-'),
        drillId: d.id,
        drillCode: d.code,
        at: now,
        kind: 'transfer',
        fromSite: prevSite,
        toSite: tr.toSite,
        deltaMeters: 0,
        totalMeters: d.wearMeters || 0,
        actorId,
        note: `調動單 ${tr.number} 簽收完成`,
      });
    }
  } else if (tr.assetKind === 'tool' && nextStatus === 'completed') {
    const t = toolById(tr.assetId);
    if (t) {
      const prevSite = t.site;
      t.site = tr.toSite;
      t.status = tr.toSite === '屯門工場' ? '在倉待命' : '地盤使用中';
      t.updatedOn = today();
      if (!Array.isArray(state.toolLogs)) state.toolLogs = [];
      state.toolLogs.push({
        id: newId('tll-'),
        toolId: t.id,
        toolCode: t.code,
        at: now,
        kind: tr.toSite === '屯門工場' ? 'return' : 'checkout',
        fromSite: prevSite,
        toSite: tr.toSite,
        custodianId: t.custodianId,
        actorId,
        note: `調動單 ${tr.number} 簽收完成`,
      });
    }
  }

  commit();
  const dialog = document.getElementById('ask');
  if (dialog?.open) closeDialog(dialog);
  toast(`${tr.number} 狀態已更新：${defaultNotes[nextStatus] || nextStatus}`);
  render();
}
