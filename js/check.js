import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { MACHINE_TYPES, SITE_PRESETS } from './catalog.js';
import {
  applyHourLink,
  canMount,
  engineIsRepairing,
  engineServiceInfo,
  machinePmInfo,
  meterPunch,
  pmTierForMilestone,
} from './engines.js';
import { applyHoursCsvImport, buildCsv, parseCsv, previewHoursCsvImport } from './export.js';
import { addDays, certTiming, esc, repairTotals, splitShift } from './format.js';
import { groupMachinesBySite } from './map.js';
import { init as initStore } from './store.js';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

test('splitShift accurately separates 08:00–18:00 regular shift and overtime including overnight spans', () => {
  const regularOnly = splitShift('08:00', '18:00');
  assert.deepEqual(regularOnly, { regularMin: 600, otMin: 0, totalMin: 600, overnight: false });

  const mixed = splitShift('07:30', '19:30');
  assert.deepEqual(mixed, { regularMin: 600, otMin: 120, totalMin: 720, overnight: false });

  const overnight = splitShift('22:00', '09:00');
  assert.equal(overnight.overnight, true);
  assert.equal(overnight.totalMin, 660);
  assert.equal(overnight.regularMin, 60); // 08:00 to 09:00 next morning
  assert.equal(overnight.otMin, 600);
});

test('repairTotals sums multi-session regular and overtime minutes', () => {
  const totals = repairTotals({
    sessions: [
      { start: '08:00', end: '18:00' }, // 600 reg
      { start: '16:00', end: '20:00' }, // 120 reg + 120 ot
    ],
  });
  assert.deepEqual(totals, { regular: 720, ot: 120, total: 840 });
});

test('meterPunch handles normal increments and detects meter replacement rollover', () => {
  const normal = meterPunch(8396, 8396, 8426);
  assert.deepEqual(normal, { replaced: false, run: 30, cumulative: 8426, reading: 8426 });

  const replaced = meterPunch(9950, 12000, 45);
  assert.deepEqual(replaced, { replaced: true, run: 45, cumulative: 12045, reading: 45 });

  assert.equal(meterPunch(100, 100, -5), null);
});

test('applyHourLink synchronizes mounted engine hours when host machine advances', () => {
  assert.deepEqual(applyHourLink(9800, 12040, 12065), { delta: 25, engineHours: 9825 });
  assert.deepEqual(applyHourLink(9800, 12040, 12000), { delta: 0, engineHours: 9800 });
});

test('canMount enforces mountable machine types, single-engine host slot, and repair lockouts', () => {
  const ccType = MACHINE_TYPES.find((t) => t.code === 'CC');
  const rcdType = MACHINE_TYPES.find((t) => t.code === 'RCD');
  const engine = { id: 'e-en01', mountedMachineId: '' };
  const host = { id: 'm-cc01', code: 'CC01', type: 'CC' };

  assert.equal(canMount({ engine, machine: host, type: ccType, engines: [engine], repairing: false }).ok, true);
  assert.equal(canMount({ engine, machine: host, type: ccType, engines: [engine], repairing: true }).ok, false);
  assert.equal(canMount({ engine, machine: { id: 'm-rcd01', type: 'RCD' }, type: rcdType, engines: [engine], repairing: false }).ok, false);
  assert.equal(
    canMount({
      engine,
      machine: host,
      type: ccType,
      engines: [engine, { id: 'e-en02', mountedMachineId: 'm-cc01' }],
      repairing: false,
    }).ok,
    false,
  );
  assert.equal(
    engineIsRepairing({ id: 'e-en03' }, [{ status: 'open', assetKind: 'engine', engineId: 'e-en03' }]),
    true,
  );
});

test('engineServiceInfo computes preventive maintenance interval progress and overdue status', () => {
  const okInfo = engineServiceInfo({ hours: 4200, lastServiceHours: 4000, oilHours: 500 });
  assert.equal(okInfo.nextAt, 4500);
  assert.equal(okInfo.remaining, 300);
  assert.equal(okInfo.overdue, false);

  const overdueInfo = engineServiceInfo({ hours: 1810, lastServiceHours: 1500, oilHours: 250 });
  assert.equal(overdueInfo.overdue, true);
  assert.equal(overdueInfo.remaining, -60);

  // Tiered machine PM intervals (250h A / 500h B / 1000h C / 2000h D)
  assert.equal(pmTierForMilestone(250).code, 'A');
  assert.equal(pmTierForMilestone(500).code, 'B');
  assert.equal(pmTierForMilestone(1000).code, 'C');
  assert.equal(pmTierForMilestone(2000).code, 'D');
  assert.equal(pmTierForMilestone(3000).code, 'C');
  assert.equal(pmTierForMilestone(4000).code, 'D');

  const pmDueD = machinePmInfo({ status: '運作中', hours: 3970 });
  assert.equal(pmDueD.tier.code, 'D');
  assert.equal(pmDueD.nextAt, 4000);
  assert.equal(pmDueD.remaining, 30);
  assert.equal(pmDueD.dueSoon, true);

  const pmOverdueC = machinePmInfo({ status: '運作中', hours: 1040, lastServiceHours: 750 });
  assert.equal(pmOverdueC.tier.code, 'C');
  assert.equal(pmOverdueC.overdue, true);
  assert.equal(pmOverdueC.remaining, -40);
});

test('certTiming classifies ok, due, expired, and dateless certificates', () => {
  const ref = '2026-12-10';
  assert.deepEqual(certTiming({ expiresOn: addDays(ref, -4), leadDays: 30 }, ref), { state: 'expired', days: -4 });
  assert.deepEqual(certTiming({ expiresOn: addDays(ref, 11), leadDays: 30 }, ref), { state: 'due', days: 11 });
  assert.deepEqual(certTiming({ expiresOn: addDays(ref, 90), leadDays: 30 }, ref), { state: 'ok', days: 90 });
  assert.deepEqual(certTiming({ expiresOn: '', leadDays: 30 }, ref), { state: 'none', days: null });
});

test('buildCsv prepends UTF-8 BOM and escapes commas and quotes for Excel compatibility', () => {
  const csv = buildCsv(['編號', '備註'], [['CC01', '啟德, "A區"']]);
  assert.equal(csv.startsWith('\uFEFF'), true);
  assert.equal(csv.includes('"啟德, ""A區"""'), true);
  assert.equal(esc('<script>'), '&lt;script&gt;');
  assert.equal(SITE_PRESETS.length >= 18, true);
  assert.equal(MACHINE_TYPES.length >= 10, true);
});

test('fleet seed generates 100+ machines across 10 types and groups cleanly by HK construction sites', async () => {
  globalThis.localStorage = {
    _m: new Map(),
    getItem(k) { return this._m.get(k) ?? null; },
    setItem(k, v) { this._m.set(k, String(v)); },
    removeItem(k) { this._m.delete(k); },
  };
  const state = initStore();
  assert.equal(state.machines.length >= 300, true, `Expected >= 300 real machines, got ${state.machines.length}`);
  assert.equal(state.machineTypes.length, 36);
  const sites = groupMachinesBySite(state, state.machines);
  assert.equal(sites.length >= 15, true, `Expected >= 15 active HK sites, got ${sites.length}`);
  const summed = sites.reduce((acc, s) => acc + s.count, 0);
  assert.equal(summed, state.machines.length);

  const { renderRoute, renderSiteMapCard, renderCasingPieceDialog } = await import('./pages.js');
  const mapHtml = renderRoute({ path: '/map', parts: ['map'], query: {} }, { state, user: state.people[0] });
  assert.equal(mapHtml.includes('全港戰術地盤分佈圖'), true);
  assert.equal(mapHtml.includes('各區地盤部署矩陣'), true);

  const siteCardHtml = renderSiteMapCard(sites[0], state);
  assert.equal(siteCardHtml.includes('放大並展開此地盤單機'), true);
  assert.equal(siteCardHtml.includes(`${sites[0].count} 台`), true);

  const fleetHtml = renderRoute({ path: '/fleet', parts: ['fleet'], query: {} }, { state, user: state.people[0] });
  assert.equal(fleetHtml.includes('先選公司再看所屬機械'), true);
  assert.equal(fleetHtml.includes('機種規模分佈'), true);
  assert.equal(fleetHtml.includes('高時數重點監控機組 Top 14'), true);
  const fleetSiHtml = renderRoute({ path: '/fleet', parts: ['fleet'], query: { company: '永峰' } }, { state, user: state.people[0] });
  assert.equal(fleetSiHtml.includes('永峰 所屬機種明細'), true);

  const ccSpecsHtml = renderRoute({ path: '/machines/CC26', parts: ['machines', 'CC26'], query: {} }, { state, user: state.people[0], dossierTab: 'specs' });
  assert.equal(ccSpecsHtml.includes('dossier-banner'), true);
  assert.equal(ccSpecsHtml.includes('ef-bars-slim'), true);
  assert.equal(ccSpecsHtml.includes('01 規格與數據'), true);
  assert.equal(ccSpecsHtml.includes('通用數據與機械規格'), true);

  const ccPapersHtml = renderRoute({ path: '/machines/CC26', parts: ['machines', 'CC26'], query: {} }, { state, user: state.people[0], dossierTab: 'papers' });
  assert.equal(ccPapersHtml.includes('HS8130 油路圖'), true);
  assert.equal(ccPapersHtml.includes('EPD-A-001741-2016'), true);

  const ccLibHtml = renderRoute({ path: '/machines/CC26', parts: ['machines', 'CC26'], query: {} }, { state, user: state.people[0], dossierTab: 'library' });
  assert.equal(ccLibHtml.includes('ef-group-head'), false);
  assert.equal(ccLibHtml.includes('現場圖片庫'), true);

  const engOverview = renderRoute({ path: '/engines/EN01', parts: ['engines', 'EN01'], query: {} }, { state, user: state.people[0], dossierTab: '' });
  assert.equal(engOverview.includes('dossier-banner'), true);
  assert.equal(engOverview.includes('01 規格與掛載'), true);

  const trailEng = state.engines.find((e) => (state.engineTrail || []).some((t) => t.engineId === e.id)) || state.engines[0];
  const engTrail = renderRoute({ path: `/engines/${trailEng.code}`, parts: ['engines', trailEng.code], query: {} }, { state, user: state.people[0], dossierTab: 'trail' });
  assert.equal(engTrail.includes('ef-table'), true);
  assert.equal(engTrail.includes('掛載與機鐘同步履歷'), true);

  const allMachinesP1 = renderRoute({ path: '/machines', parts: ['machines'], query: { view: 'all' } }, { state, user: state.people[0], routeQuery: { view: 'all' }, q: '' });
  assert.equal(allMachinesP1.includes('pager-bar'), true);
  assert.equal((allMachinesP1.match(/data-search-row/g) || []).length, 24);

  const allMachinesSearch = renderRoute({ path: '/machines', parts: ['machines'], query: { view: 'all' } }, { state, user: state.people[0], routeQuery: { view: 'all' }, q: 'GE38' });
  assert.equal(allMachinesSearch.includes('GE38'), true);

  const hoursHtml = renderRoute({ path: '/hours', parts: ['hours'], query: {} }, { state, user: state.people[0], meterDraft: { date: '2026-12-16', rows: [{ machineId: state.machines[0].id, reading: '' }] } });
  assert.equal(hoursHtml.includes('01 維修工單紀錄'), true);
  assert.equal(hoursHtml.includes('02 機鐘批次打卡'), true);
  assert.equal(hoursHtml.includes('data-batch-site'), true);
  assert.equal(hoursHtml.includes('data-meter-search'), true);
  assert.equal(hoursHtml.includes('type="hidden" data-meter-machine'), true);

  const repairsHubHtml = renderRoute({ path: '/repairs', parts: ['repairs'], query: {} }, { state, user: state.people[0] });
  assert.equal(repairsHubHtml.includes('01 維修工單紀錄'), true);
  assert.equal(repairsHubHtml.includes('02 機鐘批次打卡'), true);

  // Phase 2: Overhaul schedule, meter watch alerts, tiered PM advisor, CSV batch import, cert renewal & print actions
  assert.equal(fleetHtml.includes('機鐘分級保養建議與臨期清單'), true);
  assert.equal(fleetHtml.includes('年度大維修排程預警'), true);
  assert.equal(fleetHtml.includes('機鐘漏打卡與異常跳升'), true);
  assert.equal(ccSpecsHtml.includes('data-act="print-page"'), true);
  assert.equal(ccSpecsHtml.includes('機鐘分級保養建議'), true);

  const firstCert = state.certificates[0];
  const certFormHtml = renderRoute({ path: `/papers/cert/${firstCert.id}`, parts: ['papers', 'cert', firstCert.id], query: {} }, { state, user: state.people[0], routeQuery: {} });
  assert.equal(certFormHtml.includes('data-act="renew-cert"'), true);

  const sampleMachine = state.machines.find((m) => m.status !== '停用' && Number(m.hours) > 0);
  const prevHours = Number(sampleMachine.hours);
  const csvSample = `\uFEFF打卡日期,機械編號,本次讀數\r\n2026-12-20,${sampleMachine.code},${prevHours + 18}\r\n2026-12-20,UNKNOWN999,1200\r\n`;
  assert.equal(parseCsv(csvSample).length, 3);
  const preview = previewHoursCsvImport(state, csvSample, '2026-12-20');
  assert.equal(preview.readyCount, 1);
  assert.equal(preview.missingCount, 1);
  let seq = 0;
  const applied = applyHoursCsvImport(state, preview, (p) => `${p}test-${++seq}`);
  assert.equal(applied, 1);
  assert.equal(sampleMachine.hours, prevHours + 18);

  // Phase 3.1: Drilling Equipment 3-Track System (#/drills)
  assert.equal(state.casingPools.length >= 4, true);
  assert.equal(state.rodPools.length >= 4, true);
  assert.equal(state.drills.length >= 12, true);
  const casingsHtml = renderRoute({ path: '/drills', parts: ['drills'], query: { tab: 'casings' } }, { state, user: state.people[0] });
  assert.equal(casingsHtml.includes('01 套管單支追蹤池'), true);
  assert.equal(casingsHtml.includes('回倉逐支量度'), true);
  assert.equal(casingsHtml.includes('已報廢套管檔案'), true);
  const scrappedPiece = state.casingPools[0].pieces.find((p) => p.status === '已報廢');
  const pieceDialogHtml = renderCasingPieceDialog(state.casingPools[0], scrappedPiece);
  assert.equal(pieceDialogHtml.includes('單支全生命週期損耗追蹤'), true);
  assert.equal(pieceDialogHtml.includes('各地盤損耗歸因'), true);
  assert.equal(pieceDialogHtml.includes('判定報廢'), true);
  const rodsHtml = renderRoute({ path: '/drills', parts: ['drills'], query: { tab: 'rods' } }, { state, user: state.people[0] });
  assert.equal(rodsHtml.includes('02 鑽桿批量池'), true);
  assert.equal(rodsHtml.includes('批量調撥出車'), true);
  const numberedHtml = renderRoute({ path: '/drills', parts: ['drills'], query: { tab: 'numbered' } }, { state, user: state.people[0] });
  assert.equal(numberedHtml.includes('DR-CL01'), true);
  assert.equal(numberedHtml.includes('DR-HM01'), true);
  const drillDetailHtml = renderRoute({ path: '/drills/DR-HM01', parts: ['drills', 'DR-HM01'], query: {} }, { state, user: state.people[0] });
  assert.equal(drillDetailHtml.includes('進尺損耗壽命'), true);
  assert.equal(drillDetailHtml.includes('地盤調撥與配對鑽機'), true);
  assert.equal(drillDetailHtml.includes('紀錄本次鑽進進尺'), true);

  // Phase 3.2: Site Tools (#/tools — 180+ items in high-density list/table mode)
  assert.equal(state.siteTools.length >= 150, true);
  const toolsListHtml = renderRoute({ path: '/tools', parts: ['tools'], query: {} }, { state, user: state.people[0] });
  assert.equal(toolsListHtml.includes('地盤工具與吊運籠具清冊'), true);
  assert.equal(toolsListHtml.includes('ef-table'), true);
  assert.equal(toolsListHtml.includes('pager-bar'), true);
  assert.equal((toolsListHtml.match(/data-search-row/g) || []).length, 30);
  const toolDetailHtml = renderRoute({ path: '/tools/TL-MC01', parts: ['tools', 'TL-MC01'], query: {} }, { state, user: state.people[0] });
  assert.equal(toolDetailHtml.includes('完成半年複檢'), true);
  assert.equal(toolDetailHtml.includes('領用調撥與歸還入倉'), true);

  // Equipment Mobilization & Approval Workflow (#/transfers)
  assert.equal(state.transfers.length >= 6, true);
  const transfersHtml = renderRoute({ path: '/transfers', parts: ['transfers'], query: {} }, { state, user: state.people[0] });
  assert.equal(transfersHtml.includes('設備調動申請與審批追蹤'), true);
  assert.equal(transfersHtml.includes('TR-2026-006'), true);
  assert.equal(transfersHtml.includes('open-transfer-new'), true);
});

test('all required static assets, variable fonts, and SVG technical schematics exist and are non-empty', () => {
  const requiredFiles = [
    'index.html',
    'assets/endfield.css',
    'assets/fonts/fonts.css',
    'assets/fonts/saira-latin-standard-normal.woff2',
    'assets/contours/contour-a.svg',
    'assets/contours/contour-b.svg',
    'css/app.css',
    'samples/manual-cc01.svg',
    'samples/oil-cc01.svg',
    'samples/circuit-cc01.svg',
    'samples/catalog-rcd01.svg',
  ];
  for (const rel of requiredFiles) {
    const full = resolve(ROOT, rel);
    assert.equal(existsSync(full), true, `Missing required file: ${rel}`);
    assert.equal(statSync(full).size > 100, true, `File unexpectedly empty or truncated: ${rel}`);
  }
});
