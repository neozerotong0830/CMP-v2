import { CERT_FORMS, COMPANIES, DRILL_CATEGORIES, MACHINE_TYPES, SITE_PRESETS } from './catalog.js';
import { addDays, today, uid } from './format.js';
import { PLANT_2026 } from './plant2026.js';
import { SI_PLANT_2026 } from './si2026.js';
import { METER_2026, METER_MONTH_DATES } from './meter2026.js';
import { STAFF_2026 } from './staff2026.js';

const KEY = 'ckw-mech-v10-2026';

export const DEFAULT_ORG_GROUPS = [
  { id: 'og-lifting', division: 'Depot Operation', key: 'Lifting', label: 'Lifting' },
  { id: 'og-admin', division: 'Depot Operation', key: 'Administration', label: 'Admin' },
  { id: 'og-dth', division: 'Depot Operation', key: 'DTH', label: 'DTH' },
  { id: 'og-si', division: 'Depot Operation', key: 'SI', label: 'SI' },
  { id: 'og-bp', division: 'Depot Operation', key: 'BP工具維修部', label: 'BP工具維修部' },
  { id: 'og-bp-plant', division: 'Depot Operation', key: 'BorePile / DTH Plant', label: 'BorePile/DTH Plant' },
  { id: 'og-si-plant', division: 'Depot Operation', key: 'SI Plant', label: 'SI Plant' },
  { id: 'og-elec', division: 'Site Operation', key: 'Electrical', label: 'Electrical' },
  { id: 'og-site-plant', division: 'Site Operation', key: 'Plant', label: 'Plant' },
];
const USER_KEY = 'ckw-mech-user';

function certForm(code) {
  return CERT_FORMS.find((item) => item.code === code);
}

const TYPE_DISCIPLINE = {
  CC: 'BP',
  OS: 'BP',
  OSP: 'BP',
  RCD: 'BP',
  RCDPP: 'BP',
  DS: 'BP',
  HH: 'BP',
  PR: 'BP',
  VH: 'BP',
  VHPP: 'BP',
  SL: 'BP',
  P: 'DTH',
  TD: 'DTH',
  AC: 'DTH',
  EX: 'General',
  EVEX: 'General',
  DTEX: 'General',
  HL: 'General',
  EVHL: 'General',
  GE: 'General',
  AWP: 'General',
  KDW: 'General',
  SC: 'General',
  ES: 'General',
  // SI (Site Investigation / 探土)
  SD: 'SI',
  HDC: 'SI',
  DAC: 'SI',
  AFP: 'SI',
  BP: 'SI',
  DG: 'SI',
  GG: 'SI',
  LED: 'SI',
  LTM: 'SI',
  HM: 'SI',
  WP: 'SI',
  WT: 'SI',
};

const NON_METER_TYPES = new Set(['WT', 'HM', 'LED']);

const REPAIRING_CODES = new Set(['CC26', 'AC50', 'GE14', 'RCD12', 'OS3010', 'SC11', 'TD15', 'P12']);

/**
 * Builds the real 2026 Plant & Equipment fleet (~355 machines across 24 types)
 * directly from the normalized Excel workbook (PLANT_2026).
 */
function buildFleetCatalog() {
  const siteWeights = [
    0, 0, 0, // 啟德跑道區
    1, 1,    // 屯門第54區
    2, 2,    // 屯門工場
    3, 3, 3, // 古洞北新發展區
    4, 4,    // 粉嶺北發展區
    5, 5,    // 新田科技城工區
    6, 6,    // 洪水橋新發展區
    7,       // 元朗朗屏南
    8, 8,    // 東涌東擴展區
    9, 9,    // 機場三跑附屬區
    10, 10,  // 將軍澳第137區
    11,      // 沙田石門安睦街
    12,      // 大埔白石角
    13,      // 葵涌貨櫃碼頭南
    14, 14,  // 西九龍高鐵上蓋
    15,      // 觀塘海濱行動區
    16,      // 北角糖水道海旁
    17,      // 黃竹坑站五期
  ];

  const workshop = SITE_PRESETS.find((s) => s.name === '屯門工場') || SITE_PRESETS[2];
  const machines = [];
  const allRows = [...PLANT_2026, ...SI_PLANT_2026];

  allRows.forEach((row, idx) => {
    const [code, type, company, mfg, model, serial, yearMade, , , emission, retiredFlag, exactHours, extraSpecs] = row;
    const seq = idx + 1;
    const discipline = TYPE_DISCIPLINE[type] || 'General';
    const isRetired = retiredFlag === 1;
    const sitePreset = isRetired
      ? workshop
      : SITE_PRESETS[siteWeights[(seq * 7 + type.charCodeAt(0)) % siteWeights.length]];

    let status = '運作中';
    if (isRetired) status = '停用';
    else if (REPAIRING_CODES.has(code)) status = '維修中';

    const age = Math.max(1, 2026 - (Number(yearMade) || 2020));
    const hours = NON_METER_TYPES.has(type)
      ? 0
      : exactHours > 0
        ? exactHours
        : isRetired
          ? Math.min(22000, age * 780)
          : Math.min(18500, 420 + age * 640 + ((seq * 137) % 900));

    const jitterLat = (((seq * 19) % 9) - 4) * 0.0003;
    const jitterLng = (((seq * 23) % 9) - 4) * 0.0003;

    const specs = { ...(extraSpecs || {}) };
    if (emission) specs.emission = emission;

    machines.push(
      machine(
        code,
        type,
        company,
        discipline,
        mfg,
        model,
        serial,
        yearMade,
        hours,
        sitePreset.name,
        +(sitePreset.lat + jitterLat).toFixed(5),
        +(sitePreset.lng + jitterLng).toFixed(5),
        status,
        specs,
      ),
    );
  });

  // Pin key flagship machines to major sites
  const pin = (code, patch) => {
    const target = machines.find((m) => m.code === code);
    if (target) Object.assign(target, patch);
  };
  pin('CC26', { site: '啟德跑道區', lat: 22.312, lng: 114.202, status: '維修中' });
  pin('CC27', { site: '屯門第54區', lat: 22.403, lng: 113.976, status: '運作中' });
  pin('RCD01', { site: '啟德跑道區', lat: 22.3125, lng: 114.2026, status: '運作中' });
  pin('AC50', { site: '東涌東擴展區', lat: 22.293, lng: 113.956, status: '維修中' });

  return machines;
}

function seedHourLogs(day, machines, engines = []) {
  const mountedEngineByMachineId = new Map(
    engines.filter((e) => e.mountedMachineId).map((e) => [e.mountedMachineId, e.id]),
  );
  const logs = [];

  for (const m of machines) {
    const series = METER_2026[m.code];
    if (!Array.isArray(series)) continue;

    let prevReading = null;
    let cumulative = 0;
    let lastReading = null;
    let lastIdx = -1;
    let pushedForMachine = 0;
    const engineId = mountedEngineByMachineId.get(m.id) || '';

    for (let i = 0; i < series.length; i += 1) {
      const raw = series[i];
      if (raw == null || !Number.isFinite(raw)) continue;
      const val = Math.round(raw);

      if (prevReading === null) {
        prevReading = val;
        cumulative = val;
        lastReading = val;
        lastIdx = i;
        continue;
      }

      let replaced = false;
      let runHours = 0;
      if (val < prevReading && val < prevReading * 0.5) {
        // Genuine hour-meter replacement / rollover
        replaced = true;
        runHours = val;
        cumulative += val;
        prevReading = val;
      } else if (val < prevReading) {
        // Minor reading correction dip: keep previous high-water mark so next month doesn't double-count
        replaced = false;
        runHours = 0;
        cumulative = Math.max(cumulative, val);
      } else {
        replaced = false;
        runHours = val - prevReading;
        cumulative += runHours;
        prevReading = val;
      }

      if (runHours > 0 || replaced) {
        logs.push({
          id: `h-26-${m.code.toLowerCase()}-${String(i + 1).padStart(2, '0')}`,
          date: METER_MONTH_DATES[i] || addDays(day, -1),
          machineId: m.id,
          machineCode: m.code,
          previous: replaced ? lastReading : val - runHours,
          reading: val,
          replaced,
          runHours,
          cumulative,
          engineId,
        });
        pushedForMachine += 1;
      }

      lastReading = val;
      lastIdx = i;
    }

    if (lastReading !== null) {
      m.meter = lastReading;
      m.hours = cumulative;
      if (pushedForMachine === 0 && lastIdx >= 0) {
        logs.push({
          id: `h-26-${m.code.toLowerCase()}-${String(lastIdx + 1).padStart(2, '0')}`,
          date: METER_MONTH_DATES[lastIdx] || addDays(day, -1),
          machineId: m.id,
          machineCode: m.code,
          previous: lastReading,
          reading: lastReading,
          replaced: false,
          runHours: 0,
          cumulative,
          engineId,
        });
      }
    }
  }

  return logs;
}

function seed() {
  const day = today();
  const year = day.slice(0, 4);
  const people = STAFF_2026.map((p) => ({ ...p }));

  const machines = buildFleetCatalog();

  // Build open repairs matching machines marked '維修中' + historical completed repairs
  const repairingMachines = machines.filter((m) => m.status === '維修中');
  const repairs = [
    {
      id: 'r-cc26',
      number: `WR-${year}-014`,
      machineId: 'm-cc26',
      status: 'open',
      openedOn: addDays(day, -2),
      closedOn: '',
      sessions: [
        {
          id: 's-cc26-a',
          date: addDays(day, -2),
          location: '啟德跑道區',
          staffId: 'p-chan-cm',
          start: '08:00',
          end: '18:00',
          type: '突發維修',
          fault: '主卷揚制動時有異響。',
          process: '拆檢制動器，來令片已磨損，當日未有配件可換。',
          parts: [],
        },
        {
          id: 's-cc26-b',
          date: addDays(day, -1),
          location: '啟德跑道區',
          staffId: 'p-chan-cm',
          start: '09:00',
          end: '13:30',
          type: '突發維修',
          fault: '主卷揚制動時有異響。',
          process: '更換來令片後試機，仍有輕微異響，留待下次續查。',
          parts: [{ name: '來令片', qty: '2', partNo: 'BR-440' }],
        },
      ],
    },
    {
      id: 'r-rcd01',
      number: `WR-${year}-015`,
      machineId: 'm-rcd01',
      status: 'done',
      openedOn: addDays(day, -7),
      closedOn: addDays(day, -7),
      sessions: [
        {
          id: 's-rcd01',
          date: addDays(day, -7),
          location: '啟德跑道區',
          staffId: 'p-ho-sw',
          start: '08:00',
          end: '19:30',
          type: '保養',
          fault: '',
          process: '按保養表更換機油及濾芯，試機正常。',
          parts: [
            { name: '機油濾芯', qty: '1', partNo: 'OF-75' },
            { name: '液壓油', qty: '20', partNo: 'HY-46' },
          ],
        },
      ],
    },
    {
      id: 'r-ac50',
      number: `WR-${year}-017`,
      machineId: 'm-ac50',
      status: 'open',
      openedOn: day,
      closedOn: '',
      sessions: [
        {
          id: 's-ac50',
          date: day,
          location: '東涌東擴展區',
          staffId: 'p-ho-sw',
          start: '07:30',
          end: '11:00',
          type: '檢查',
          fault: '出風不穩。',
          process: '清潔進氣濾網。濾芯未到貨，這次先收工。',
          parts: [],
        },
      ],
    },
    {
      id: 'r-en03',
      number: `WR-${year}-018`,
      machineId: '',
      engineId: 'e-en03',
      assetKind: 'engine',
      status: 'open',
      openedOn: day,
      closedOn: '',
      sessions: [
        {
          id: 's-en03',
          date: day,
          location: '屯門工場',
          staffId: 'p-chan-cm',
          start: '09:00',
          end: '12:00',
          type: '突發維修',
          fault: '起動困難，起動馬達空轉。',
          process: '拆檢起動馬達，碳刷已短。新件未到，這次先收工。',
          parts: [],
        },
      ],
    },
  ];

  // Ensure every other machine marked '維修中' has a matching open work order
  const faultSamples = [
    ['液壓主泵壓力偏低，動力頭轉速下降。', '檢測先導溢流閥及更換高壓密封圈，待壓力錶複測。'],
    ['行走馬達減速箱滲油。', '拆檢浮動油封，已向屯門倉申領備件。'],
    ['散熱水箱溫升過高警報。', '清洗散熱網及檢查節溫器，待試車確認。'],
    ['控制電磁閥訊號間歇中斷。', '查修 24V 線束接頭並做防水絕緣處理。'],
  ];
  let wrNo = 19;
  for (const m of repairingMachines) {
    if (repairs.some((r) => r.machineId === m.id && r.status === 'open')) continue;
    const [fault, process] = faultSamples[wrNo % faultSamples.length];
    repairs.push({
      id: `r-auto-${m.code.toLowerCase()}`,
      number: `WR-${year}-${String(wrNo).padStart(3, '0')}`,
      machineId: m.id,
      status: 'open',
      openedOn: addDays(day, -(wrNo % 5)),
      closedOn: '',
      sessions: [
        {
          id: `s-auto-${wrNo}`,
          date: addDays(day, -(wrNo % 3)),
          location: m.site,
          staffId: wrNo % 2 === 0 ? 'p-chan-cm' : 'p-ho-sw',
          start: '08:30',
          end: '16:30',
          type: '突發維修',
          fault,
          process,
          parts: [],
        },
      ],
    });
    wrNo += 1;
  }

  // Real NRMM & QPME labels imported directly from PLANT_2026 Excel + statutory Form 5 for active cranes
  const certificates = [];
  PLANT_2026.forEach((row, idx) => {
    const [code, type, , , , , yearMade, nrmm, qpme, , retiredFlag] = row;
    const machineId = `m-${code.toLowerCase()}`;
    const issued = `${yearMade || 2020}-06-01`;
    if (nrmm) {
      certificates.push(cert(`c-${code.toLowerCase()}-nrmm`, machineId, 'NRMM', nrmm, issued, ''));
    }
    if (qpme) {
      const exp = retiredFlag === 1 ? '' : addDays(day, idx % 17 === 0 ? -4 : idx % 11 === 0 ? 22 : 280);
      certificates.push(cert(`c-${code.toLowerCase()}-qpme`, machineId, 'QPME', qpme, issued, exp));
    }
    if (!retiredFlag && (type === 'CC' || type === 'SC') && idx % 3 === 0) {
      const exp = idx % 12 === 0 ? addDays(day, 14) : addDays(day, 155);
      certificates.push(cert(`c-${code.toLowerCase()}-f5`, machineId, 'F5', `LALG-F5-${year}-${100 + idx}`, addDays(day, -210), exp));
    }
  });

  const documents = [
    { id: 'd-cc-manual', machineId: 'm-cc26', kind: 'manual', title: 'HS8130 操作摘錄', href: 'samples/manual-cc01.svg', mime: 'image/svg+xml' },
    { id: 'd-cc-oil', machineId: 'm-cc26', kind: 'oil', title: 'HS8130 油路圖', href: 'samples/oil-cc01.svg', mime: 'image/svg+xml' },
    { id: 'd-cc-circuit', machineId: 'm-cc26', kind: 'circuit', title: 'HS8130 電路圖', href: 'samples/circuit-cc01.svg', mime: 'image/svg+xml' },
    { id: 'd-rcd-cat', machineId: 'm-rcd01', kind: 'catalog', title: 'WIRTH B18 產品冊摘頁', href: 'samples/catalog-rcd01.svg', mime: 'image/svg+xml' },
  ];

  const notices = [
    {
      id: 'n-parts',
      date: day,
      title: 'CC01 制動器配件及古洞北鑽機濾芯已到工場',
      body: '來令片及 BG 系列高壓濾芯已入屯門倉。啟德與古洞北的續做請聯絡機修領班。',
      authorId: 'p-pang-wh',
    },
    {
      id: 'n-stock',
      date: addDays(day, -1),
      title: '本週五全機隊百台設備月度盤點',
      body: '各區地盤管工請於週五 16:00 前完成當週機鐘打卡，屯門工場盤點後再開放領料。',
      authorId: 'p-ng-wy',
    },
    {
      id: 'n-form',
      date: addDays(day, -3),
      title: '履帶吊機表格一週檢請在到期前交回',
      body: '14 台履帶吊機的每週檢查由後勤跟進，地盤管工請預留停機時間。',
      authorId: 'p-chan-hy',
    },
  ];

  const alerts = [
    { id: 'a-zone', title: '吊運及旋挖迴轉範圍內不准站人', body: '吊臂、配重和鑽桅迴轉半徑要清空，訊號員留在指揮位置。' },
    { id: 'a-wind', title: '風力達到限制就停止高空吊運', body: '履帶吊機及高桅杆鑽機按風力限制收桿，並通知地盤機械主管。' },
    { id: 'a-lock', title: '維修未完成不得交回操作', body: '掛牌留在機械上，直到該項維修紀錄標為完成。' },
  ];

  const engines = [
    { id: 'e-en01', code: 'EN01', manufacturer: 'Cummins', model: 'QSB6.7', serial: 'CM-67-44120', yearMade: 2019, hours: 4200, lastServiceHours: 4000, specList: [{ label: '功率', value: '129', unit: 'kW' }, { label: '排量', value: '6.7', unit: 'L' }], mountedMachineId: '', fuel: '柴油', emission: 'Tier 3', oilHours: 500 },
    { id: 'e-en02', code: 'EN02', manufacturer: 'Liebherr', model: 'D946', serial: 'LB-946-2201', yearMade: 2017, hours: 9800, lastServiceHours: 9500, specList: [{ label: '功率', value: '270', unit: 'kW' }], mountedMachineId: 'm-cc27', fuel: '柴油', emission: 'Tier 4', oilHours: 500 },
    { id: 'e-en03', code: 'EN03', manufacturer: 'Kubota', model: 'V3800', serial: 'KB-3800-118', yearMade: 2021, hours: 1560, lastServiceHours: 1500, specList: [{ label: '功率', value: '65', unit: 'kW' }], mountedMachineId: '', fuel: '柴油', emission: 'Tier 4', oilHours: 250 },
    { id: 'e-en04', code: 'EN04', manufacturer: 'CAT', model: 'C13 ACERT', serial: 'LGK17202', yearMade: 2011, hours: 4158, lastServiceHours: 4000, specList: [{ label: '功率', value: '328', unit: 'kW' }, { label: '排量', value: '12.5', unit: 'L' }], mountedMachineId: 'm-vh04pp', fuel: '柴油', emission: 'EU IIIA', oilHours: 500 },
    { id: 'e-en05', code: 'EN05', manufacturer: 'CAT', model: 'C15 ACERT', serial: 'MCW17539', yearMade: 2024, hours: 1820, lastServiceHours: 1500, specList: [{ label: '功率', value: '403', unit: 'kW' }], mountedMachineId: 'm-vh07pp', fuel: '柴油', emission: 'EU IIIA', oilHours: 500 },
    { id: 'e-en06', code: 'EN06', manufacturer: 'Hino', model: 'J08E-UV', serial: 'HN-J08-3319', yearMade: 2018, hours: 7890, lastServiceHours: 7500, specList: [{ label: '功率', value: '213', unit: 'kW' }], mountedMachineId: 'm-sc15', fuel: '柴油', emission: 'Tier 4', oilHours: 500 },
    { id: 'e-en07', code: 'EN07', manufacturer: 'Isuzu', model: '6UZ1X', serial: 'IZ-6UZ-5510', yearMade: 2020, hours: 3420, lastServiceHours: 3000, specList: [{ label: '功率', value: '270', unit: 'kW' }], mountedMachineId: 'm-ex05', fuel: '柴油', emission: 'Tier 4F', oilHours: 500 },
    { id: 'e-en08', code: 'EN08', manufacturer: 'Komatsu', model: 'SAA6D140E', serial: 'KM-140-7721', yearMade: 2017, hours: 9164, lastServiceHours: 9000, specList: [{ label: '功率', value: '310', unit: 'kW' }], mountedMachineId: 'm-ge14', fuel: '柴油', emission: 'Tier 3', oilHours: 500 },
    { id: 'e-en09', code: 'EN09', manufacturer: 'Cummins', model: 'QSX15', serial: 'CM-15-6190', yearMade: 2022, hours: 2140, lastServiceHours: 2000, specList: [{ label: '功率', value: '447', unit: 'kW' }], mountedMachineId: 'm-ac66', fuel: '柴油', emission: 'Tier 4F', oilHours: 500 },
    { id: 'e-en10', code: 'EN10', manufacturer: 'Perkins', model: '1106D-E70TA', serial: 'PK-1106-104', yearMade: 2023, hours: 890, lastServiceHours: 500, specList: [{ label: '功率', value: '151', unit: 'kW' }], mountedMachineId: '', fuel: '柴油', emission: 'Tier 4', oilHours: 500 },
  ];

  const engineTrail = [
    { id: 'et-en02-install', at: `${addDays(day, -40)} 09:15`, kind: 'install', actorId: 'p-chan-yl', engineId: 'e-en02', engineCode: 'EN02', machineId: 'm-cc27', machineCode: 'CC27', engineHours: 9748, machineHours: 6180, delta: 0 },
    { id: 'et-en02-h1', at: `${addDays(day, -10)} 17:30`, kind: 'hours', actorId: 'p-lai-cf', engineId: 'e-en02', engineCode: 'EN02', machineId: 'm-cc27', machineCode: 'CC27', engineHours: 9775, machineHours: 6207, delta: 27 },
    { id: 'et-en02-h2', at: `${addDays(day, -3)} 17:45`, kind: 'hours', actorId: 'p-lai-cf', engineId: 'e-en02', engineCode: 'EN02', machineId: 'm-cc27', machineCode: 'CC27', engineHours: 9800, machineHours: 6232, delta: 25 },
  ];

  return normalize({
    people,
    machines,
    repairs,
    certificates,
    documents,
    notices,
    alerts,
    settings: { notified: {} },
    machineTypes: machineTypeSeed(),
    orgGroups: DEFAULT_ORG_GROUPS.map((g) => ({ ...g })),
    engines,
    engineTrail,
    hourLogs: seedHourLogs(day, machines, engines),
  });
}

function machineTypeSeed() {
  return MACHINE_TYPES.map((type) => ({
    code: type.code,
    name: type.name,
    en: type.en || type.code,
    short: type.short,
    mountsEngine: Boolean(type.mountsEngine),
    fields: type.fields.map((field) => ({
      key: field.key,
      label: field.label,
      unit: field.unit,
    })),
  }));
}

function seedDrills(day, machines = []) {
  const idOf = (code) => machines.find((m) => m.code === code)?.id || '';
  const row = (code, category, name, company, discipline, spec, serial, site, hostCode, status, wearMeters, maxMeters, note = '') => ({
    id: `d-${code.toLowerCase()}`,
    code,
    category,
    name,
    company,
    discipline,
    spec,
    serial,
    site,
    mountedMachineId: hostCode ? idOf(hostCode) : '',
    status,
    wearMeters,
    maxMeters,
    note,
    updatedOn: day,
  });
  return [
    row('DR-BT01', 'BIT', 'Ø2000 三牙輪岩石鑽頭', '建榮', 'BP', 'Ø2000 · 硬質合金齒滾刀 × 12', 'RB-2000-304', '啟德跑道區', 'RCD01', '運作中', 310, 350, '邊齒磨耗較快，接近翻新線'),
    row('DR-BT02', 'BIT', '18" 球齒潛孔鑽頭', '鑽達', 'DTH', '457mm · 碳化鎢球齒', 'BT-18-902', '古洞北新發展區', 'TD15', '運作中', 180, 260, ''),
    row('DR-BT03', 'BIT', '12" 球齒潛孔鑽頭', '鑽達', 'DTH', '305mm · 凹面硬岩型', 'BT-12-415', '粉嶺北發展區', '', '翻新維修', 275, 260, '3 顆邊齒斷裂，已送修磨齒'),
    row('DR-BT04', 'BIT', 'NQ 金剛石取芯鑽頭', '鑽達', 'SI', 'Ø75.7mm · 孕鑲金剛石', 'SI-NQ-118', '東涌東擴展區', '', '運作中', 95, 180, '探土花崗岩層專用'),
    row('DR-BT05', 'BIT', 'Ø1500 截齒平底鑽頭', '建榮', 'BP', 'Ø1500 · B47K22H 截齒', 'BT-1500-09', '屯門工場', '', '在倉待命', 40, 320, '剛補焊截齒完畢'),
    row('DR-CL01', 'CLAMP', 'Ø2000 液壓套管夾 (Casing Clamp)', '建榮', 'BP', 'Ø2000 · 夾持力 3200 kN', 'CL-2000-01', '啟德跑道區', 'OS3010', '運作中', 480, 800, '配對磨樁機 OS3010 使用'),
    row('DR-CL02', 'CLAMP', 'Ø2500 重型套管夾', '建榮', 'BP', 'Ø2500 · 雙油缸鎖緊', 'CL-2500-03', '啟德跑道區', 'CC26', '運作中', 690, 800, '夾瓦磨耗達 86%，需安排更換耐磨片'),
    row('DR-CL03', 'CLAMP', 'Ø1500 液壓套管夾', '建榮', 'BP', 'Ø1500 · 標準夾環', 'CL-1500-07', '屯門工場', '', '在倉待命', 210, 800, '已換全新夾瓦入倉'),
    row('DR-HM01', 'DTH_HAMMER', '18" 高風壓潛孔衝擊器', '鑽達', 'DTH', '18" (457mm) · 24 bar 高風壓', 'DTH-18-8841', '古洞北新發展區', 'TD15', '運作中', 860, 1000, '已累計 860m 硬岩進尺，建議檢查活塞套'),
    row('DR-HM02', 'DTH_HAMMER', '12" 高風壓潛孔衝擊器', '鑽達', 'DTH', '12" (305mm) · QL120 尾柄', 'DTH-12-7720', '新田科技城工區', 'P12', '翻新維修', 1030, 1000, '超出 1,000m 壽命上限，缸體內壁磨損返廠翻新'),
    row('DR-HM03', 'DTH_HAMMER', '8" 潛孔衝擊器', '鑽達', 'DTH', '8" (203mm) · DHD380', 'DTH-08-6612', '屯門工場', '', '在倉待命', 240, 1000, '已更換密封圈與止回閥'),
    row('DR-BK01', 'BUCKET', 'Ø2000 嵌岩截齒岩心筒', '建榮', 'BP', 'Ø2000 × 1.8m · 單環嵌岩', 'BK-2000-05', '洪水橋新發展區', '', '運作中', 290, 400, ''),
    row('DR-BK02', 'BUCKET', 'Ø1500 雙底撈砂斗', '建榮', 'BP', 'Ø1500 × 1.6m · 機械開底', 'BK-1500-12', '屯門工場', '', '在倉待命', 150, 450, ''),
    row('DR-CH01', 'CHISEL', '18 噸十字沖孔重錘', '建榮', 'BP', 'Ø1800 · 18t 高錳鋼鑄造', 'CH-18T-02', '將軍澳第137區', '', '運作中', 490, 600, '刃口補焊週期臨近'),
  ];
}

function genCasingPieces(poolCode, diameter, siteCounts, depotCount, scrapCount, day, seedBase) {
  const pieces = [];
  let seq = 1;
  const makeTag = () => `${diameter.replace(/\s*mm/i, '')}-#${String(seq).padStart(2, '0')}`;
  const allSites = ['啟德跑道區', '屯門第54區', '洪水橋新發展區', '古洞北新發展區', '將軍澳第137區', '粉嶺北發展區'];

  const buildPiece = (site, status, idxSeed) => {
    const tag = makeTag();
    const id = `cp-${poolCode}-${String(seq).padStart(3, '0')}`;
    seq += 1;
    const r = (seedBase * 17 + idxSeed * 31) % 23;
    const history = [
      {
        at: `${addDays(day, -(90 + (idxSeed % 30)))} 09:00`,
        kind: 'init',
        site: '屯門工場',
        prevLen: 8.0,
        nextLen: 8.0,
        loss: 0,
        actorId: 'p-pang-wh',
        note: '新套管入倉建檔（起始 8.0m）',
      },
    ];
    let cur = 8.0;

    if (status === '已報廢') {
      const s1 = allSites[(seedBase + idxSeed) % allSites.length];
      const s2 = allSites[(seedBase + idxSeed + 2) % allSites.length];
      history.push({ at: `${addDays(day, -62)} 08:30`, kind: 'dispatch', site: s1, prevLen: 8.0, nextLen: 8.0, loss: 0, actorId: 'p-pang-wh', note: `出車派送至 ${s1}` });
      cur = 6.9;
      history.push({ at: `${addDays(day, -40)} 15:10`, kind: 'return', site: s1, prevLen: 8.0, nextLen: cur, loss: 1.1, actorId: 'p-chan-sf', note: `由 ${s1} 回倉量度，管口變形切短 1.1m` });
      history.push({ at: `${addDays(day, -28)} 08:45`, kind: 'dispatch', site: s2, prevLen: cur, nextLen: cur, loss: 0, actorId: 'p-pang-wh', note: `出車派送至 ${s2}` });
      history.push({ at: `${addDays(day, -6)} 14:20`, kind: 'scrap', site: s2, prevLen: cur, nextLen: 0, loss: cur, actorId: 'p-chan-sf', note: `由 ${s2} 拉回檢驗，管身嚴重扭曲超限，判定報廢` });
      return { id, tag, initialLength: 8.0, currentLength: 0, lastValidLength: cur, site: s2, status: '已報廢', history };
    }

    // Simulate 0, 1, or 2 prior site trips with cutting loss
    if (r >= 7) {
      const prevSite = allSites[(seedBase + idxSeed) % allSites.length];
      const cut1 = r >= 21 ? 1.3 : r >= 16 ? 0.5 : 0.2;
      history.push({ at: `${addDays(day, -58)} 08:30`, kind: 'dispatch', site: prevSite, prevLen: 8.0, nextLen: 8.0, loss: 0, actorId: 'p-pang-wh', note: `派送至 ${prevSite}` });
      const next1 = +(cur - cut1).toFixed(1);
      history.push({ at: `${addDays(day, -34)} 15:00`, kind: 'return', site: prevSite, prevLen: cur, nextLen: next1, loss: cut1, actorId: 'p-chan-sf', note: `由 ${prevSite} 回倉量度切損 ${cut1.toFixed(1)}m` });
      cur = next1;
    }
    if (r >= 19) {
      const prevSite2 = allSites[(seedBase + idxSeed + 3) % allSites.length];
      const cut2 = r >= 21 ? 1.1 : 0.6;
      history.push({ at: `${addDays(day, -24)} 08:45`, kind: 'dispatch', site: prevSite2, prevLen: cur, nextLen: cur, loss: 0, actorId: 'p-pang-wh', note: `派送至 ${prevSite2}` });
      const next2 = +(cur - cut2).toFixed(1);
      history.push({ at: `${addDays(day, -10)} 16:15`, kind: 'return', site: prevSite2, prevLen: cur, nextLen: next2, loss: cut2, actorId: 'p-chan-sf', note: `由 ${prevSite2} 回倉量度切損 ${cut2.toFixed(1)}m` });
      cur = next2;
    }
    if (status === '地盤中') {
      history.push({ at: `${addDays(day, -4)} 09:00`, kind: 'dispatch', site, prevLen: cur, nextLen: cur, loss: 0, actorId: 'p-pang-wh', note: `派送至 ${site} 服役中` });
    }
    return { id, tag, initialLength: 8.0, currentLength: cur, site, status, history };
  };

  for (let i = 0; i < depotCount; i += 1) pieces.push(buildPiece('屯門工場', '在庫', i));
  let offset = depotCount;
  for (const [st, cnt] of Object.entries(siteCounts)) {
    for (let i = 0; i < cnt; i += 1) pieces.push(buildPiece(st, '地盤中', offset + i));
    offset += cnt;
  }
  for (let i = 0; i < scrapCount; i += 1) pieces.push(buildPiece('', '已報廢', offset + i));
  return pieces;
}

function seedCasingPools(day = today()) {
  return [
    {
      id: 'cp-2500',
      diameter: 'Ø2500 mm',
      wallType: '雙壁重型套管 (起始 8.0m/支)',
      stdLength: 8,
      company: '建榮',
      discipline: 'BP',
      pieces: genCasingPieces('2500', 'Ø2500 mm', { 啟德跑道區: 12, 洪水橋新發展區: 8 }, 14, 3, day, 1),
      note: '點選任意一支長度色塊，即可查看該支由新管 8.0m 歷經各地盤切損直至報廢的完整履歷',
    },
    {
      id: 'cp-2000',
      diameter: 'Ø2000 mm',
      wallType: '雙壁標準套管 (起始 8.0m/支)',
      stdLength: 8,
      company: '建榮',
      discipline: 'BP',
      pieces: genCasingPieces('2000', 'Ø2000 mm', { 啟德跑道區: 16, 屯門第54區: 10, 將軍澳第137區: 8 }, 22, 4, day, 4),
      note: '主力大口徑鑽孔樁套管（56 支服役／在倉 · 4 支已報廢歸檔）',
    },
    {
      id: 'cp-1500',
      diameter: 'Ø1500 mm',
      wallType: '雙壁套管 (起始 8.0m/支)',
      stdLength: 8,
      company: '建榮',
      discipline: 'BP',
      pieces: genCasingPieces('1500', 'Ø1500 mm', { 屯門第54區: 10, 古洞北新發展區: 8 }, 16, 2, day, 8),
      note: '',
    },
    {
      id: 'cp-1200',
      diameter: 'Ø1200 mm',
      wallType: '單／雙壁通用套管 (起始 8.0m/支)',
      stdLength: 8,
      company: '建榮',
      discipline: 'BP',
      pieces: genCasingPieces('1200', 'Ø1200 mm', { 粉嶺北發展區: 6 }, 12, 1, day, 11),
      note: '',
    },
  ];
}

function seedCasingLogs(day) {
  return [
    {
      id: 'cl-seed-1',
      poolId: 'cp-2000',
      diameter: 'Ø2000 mm',
      at: `${addDays(day, -2)} 15:20`,
      kind: 'return',
      site: '啟德跑道區',
      pcs: 5,
      sentMeters: 40.0,
      measuredMeters: 38.2,
      lossMeters: 1.8,
      scrappedPcs: 0,
      scrappedMeters: 0,
      actorId: 'p-chan-sf',
      note: '5 支（起始 8m）回倉實測共 38.2m，管口變形切短 1.8m 後全部合格入倉',
    },
    {
      id: 'cl-seed-2',
      poolId: 'cp-2500',
      diameter: 'Ø2500 mm',
      at: `${addDays(day, -5)} 11:10`,
      kind: 'return',
      site: '洪水橋新發展區',
      pcs: 4,
      sentMeters: 32.0,
      measuredMeters: 23.4,
      lossMeters: 0.6,
      scrappedPcs: 1,
      scrappedMeters: 8.0,
      actorId: 'p-chan-sf',
      note: '回倉 4 支中 1 支管身嚴重扭曲判定報廢（8.0m），其餘 3 支實測 23.4m 入倉',
    },
    {
      id: 'cl-seed-3',
      poolId: 'cp-1500',
      diameter: 'Ø1500 mm',
      at: `${addDays(day, -7)} 08:45`,
      kind: 'dispatch',
      site: '古洞北新發展區',
      pcs: 4,
      sentMeters: 31.2,
      measuredMeters: 0,
      lossMeters: 0,
      scrappedPcs: 0,
      scrappedMeters: 0,
      actorId: 'p-pang-wh',
      note: '屯門工場出車派送 4 支（共 31.2m）至古洞北',
    },
  ];
}

function seedRodPools() {
  return [
    {
      id: 'rp-dth140',
      name: 'Ø140 高壓 DTH 鑽桿 (6.0m)',
      spec: 'Ø140 × 6.0m · API 4-1/2" IF',
      company: '鑽達',
      discipline: 'DTH',
      depotQty: 480,
      sites: { 古洞北新發展區: 320, 新田科技城工區: 260, 粉嶺北發展區: 190 },
      repairQty: 42,
      scrappedQty: 38,
    },
    {
      id: 'rp-dth114',
      name: 'Ø114 標準 DTH 鑽桿 (6.0m)',
      spec: 'Ø114 × 6.0m · API 3-1/2" Reg',
      company: '鑽達',
      discipline: 'DTH',
      depotQty: 560,
      sites: { 屯門第54區: 280, 元朗朗屏南: 210, 東涌東擴展區: 170 },
      repairQty: 35,
      scrappedQty: 29,
    },
    {
      id: 'rp-si-hq',
      name: 'HQ / NQ 探土取芯鑽桿 (3.0m)',
      spec: 'Ø88.9 / Ø70mm · 繩索取芯',
      company: '鑽達',
      discipline: 'SI',
      depotQty: 720,
      sites: { 西九龍高鐵上蓋: 380, 啟德跑道區: 340, 東涌東擴展區: 290, 黃竹坑站五期: 220 },
      repairQty: 48,
      scrappedQty: 64,
    },
    {
      id: 'rp-rcd273',
      name: 'RCD 雙壁氣舉法蘭鑽桿 (3.0m)',
      spec: 'Ø273 × 3.0m · 雙壁法蘭快接',
      company: '建榮',
      discipline: 'BP',
      depotQty: 190,
      sites: { 啟德跑道區: 160, 洪水橋新發展區: 110, 將軍澳第137區: 85 },
      repairQty: 18,
      scrappedQty: 12,
    },
  ];
}

function seedRodLogs(day) {
  return [
    {
      id: 'rl-seed-1',
      poolId: 'rp-dth140',
      rodName: 'Ø140 高壓 DTH 鑽桿 (6.0m)',
      at: `${addDays(day, -1)} 10:15`,
      kind: 'dispatch',
      fromSite: '屯門工場',
      toSite: '古洞北新發展區',
      qty: 60,
      actorId: 'p-lin-cy',
      note: '增援古洞北 DTH 班組出車 60 枝',
    },
    {
      id: 'rl-seed-2',
      poolId: 'rp-si-hq',
      rodName: 'HQ / NQ 探土取芯鑽桿 (3.0m)',
      at: `${addDays(day, -4)} 16:40`,
      kind: 'scrap',
      fromSite: '啟德跑道區',
      toSite: '報廢',
      qty: 12,
      actorId: 'p-lin-cy',
      note: '絲扣滑牙及管身彎曲超標，批量報廢 12 枝',
    },
  ];
}

function seedDrillLogs(day, drills = []) {
  const logs = [];
  const sample = drills.slice(0, 6);
  sample.forEach((d, idx) => {
    logs.push({
      id: `dl-seed-${idx + 1}`,
      drillId: d.id,
      drillCode: d.code,
      at: `${addDays(day, -(idx * 3 + 2))} 09:30`,
      kind: idx % 2 === 0 ? 'transfer' : 'wear',
      fromSite: idx % 2 === 0 ? '屯門工場' : d.site,
      toSite: d.site,
      deltaMeters: idx % 2 === 0 ? 0 : 45 + idx * 10,
      totalMeters: d.wearMeters,
      actorId: 'p-chan-sf',
      note: idx % 2 === 0 ? `由屯門工場調撥至 ${d.site}` : `紀錄本週鑽進進尺，目前累計 ${d.wearMeters}m`,
    });
  });
  return logs;
}

export function normalize(data) {
  if (!data || typeof data !== 'object') return data;
  if (!data.settings || typeof data.settings !== 'object') data.settings = { notified: {} };
  if (!data.settings.notified) data.settings.notified = {};
  if (!Array.isArray(data.orgGroups) || !data.orgGroups.length) {
    data.orgGroups = DEFAULT_ORG_GROUPS.map((g) => ({ ...g }));
  }
  if (!Array.isArray(data.drills)) {
    data.drills = seedDrills(today(), data.machines || []);
  } else {
    // Migrate away any legacy numbered CASING/ROD rows if switching to 3-track model
    data.drills = data.drills.filter((d) => d.category !== 'CASING' && d.category !== 'ROD');
    if (!data.drills.some((d) => d.category === 'CLAMP')) {
      const clamps = seedDrills(today(), data.machines || []).filter((d) => d.category === 'CLAMP');
      data.drills.push(...clamps);
    }
  }
  if (!Array.isArray(data.drillLogs)) {
    data.drillLogs = seedDrillLogs(today(), data.drills);
  }
  if (!Array.isArray(data.casingPools) || data.casingPools.some((p) => !Array.isArray(p.pieces))) {
    data.casingPools = seedCasingPools(today());
    data.casingLogs = seedCasingLogs(today());
  }
  if (!Array.isArray(data.casingLogs)) {
    data.casingLogs = seedCasingLogs(today());
  }
  if (!Array.isArray(data.rodPools)) {
    data.rodPools = seedRodPools();
  }
  if (!Array.isArray(data.rodLogs)) {
    data.rodLogs = seedRodLogs(today());
  }
  for (const m of data.machines || []) {
    if (m.status === '在場') m.status = '運作中';
    if (m.company === '協興') m.company = '建榮';
  }
  for (const repair of data.repairs || []) {
    if (!repair.assetKind) repair.assetKind = 'machine';
    if (repair.engineId == null) repair.engineId = '';
    if (repair.drillId == null) repair.drillId = '';
    for (const session of repair.sessions || []) {
      if (!Array.isArray(session.staffIds) || !session.staffIds.length) {
        session.staffIds = session.staffId ? [session.staffId] : [];
      }
    }
  }
  return data;
}

export function staffIdsOf(session) {
  if (Array.isArray(session?.staffIds) && session.staffIds.length) return session.staffIds;
  return session?.staffId ? [session.staffId] : [];
}

function machine(code, type, company, discipline, manufacturer, model, serial, yearMade, hours, site, lat, lng, status, specs) {
  return {
    id: `m-${code.toLowerCase()}`,
    code,
    type,
    company,
    discipline,
    manufacturer,
    model,
    serial,
    yearMade,
    hours,
    site,
    lat,
    lng,
    status,
    specs,
    photos: [],
    library: [],
  };
}

function cert(id, machineId, form, number, issuedOn, expiresOn) {
  const meta = certForm(form);
  return {
    id,
    machineId,
    form,
    number,
    issuedOn,
    expiresOn,
    leadDays: meta?.lead ?? 30,
    href: '',
    mime: '',
  };
}

function load() {
  let data = null;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) data = JSON.parse(raw);
  } catch {
    /* keep the sample set if storage is unreadable */
  }
  if (!data) {
    data = seed();
    persist(data);
    return data;
  }
  normalize(data);
  return data;
}

function persist(data) {
  localStorage.setItem(KEY, JSON.stringify(data));
}

export function localBytesUsed() {
  try {
    return (localStorage.getItem(KEY) || '').length * 2;
  } catch {
    return 0;
  }
}

let state = null;

export function init() {
  state = load();
  return state;
}

export function getState() {
  return state;
}

export function commit() {
  persist(state);
}

export function replaceState(nextData) {
  const clean = normalize(nextData);
  for (const key of Object.keys(state)) delete state[key];
  Object.assign(state, clean);
  persist(state);
  return state;
}

export function resetData() {
  return replaceState(seed());
}

export function currentUserId() {
  try {
    const saved = localStorage.getItem(USER_KEY);
    if (saved && state.people.some((person) => person.id === saved)) return saved;
  } catch {
    /* fall through */
  }
  return state.people[0]?.id || 'p-chan-kw';
}

export function setCurrentUser(id) {
  localStorage.setItem(USER_KEY, id);
}

export function personById(id) {
  return state.people.find((person) => person.id === id) || null;
}

export function machineById(id) {
  return state.machines.find((item) => item.id === id) || null;
}

export function machineByCode(code) {
  return state.machines.find((item) => item.code === code) || null;
}

export function machineTypeByCode(code) {
  return state.machineTypes.find((item) => item.code === code) || null;
}

export function engineById(id) {
  return state.engines.find((item) => item.id === id) || null;
}

export function engineByCode(code) {
  return state.engines.find((item) => item.code === code) || null;
}

export function drillById(id) {
  return (state.drills || []).find((item) => item.id === id) || null;
}

export function drillByCode(code) {
  return (state.drills || []).find((item) => item.code === code) || null;
}

export function nextDrillCode(category = 'CASING') {
  const cat = DRILL_CATEGORIES.find((c) => c.code === category) || DRILL_CATEGORIES[0];
  const prefix = `DR-${cat.prefix}`;
  const re = new RegExp(`^DR-${cat.prefix}(\\d+)$`);
  const nums = (state.drills || [])
    .map((item) => Number(re.exec(item.code)?.[1]))
    .filter((n) => Number.isInteger(n));
  const next = (nums.length ? Math.max(...nums) : 0) + 1;
  return `${prefix}${String(next).padStart(2, '0')}`;
}

export function repairByNumber(number) {
  return state.repairs.find((item) => item.number === number) || null;
}

export function nextMachineCode(type) {
  const nums = state.machines
    .filter((item) => item.type === type)
    .map((item) => Number(item.code.slice(type.length)))
    .filter((n) => Number.isInteger(n));
  const next = (nums.length ? Math.max(...nums) : 0) + 1;
  return `${type}${String(next).padStart(2, '0')}`;
}

function repairNumberAfter(repairs) {
  const year = today().slice(0, 4);
  const re = new RegExp(`^WR-${year}-(\\d+)$`);
  let max = 0;
  for (const repair of repairs || []) {
    const match = re.exec(repair.number);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `WR-${year}-${String(max + 1).padStart(3, '0')}`;
}

export function nextRepairNumber() {
  return repairNumberAfter(state.repairs);
}

export function nextEngineCode() {
  const nums = state.engines
    .map((item) => Number(/^EN(\d+)$/.exec(item.code)?.[1]))
    .filter((n) => Number.isInteger(n));
  const next = (nums.length ? Math.max(...nums) : 0) + 1;
  return `EN${String(next).padStart(2, '0')}`;
}

export function descendants(id) {
  const out = new Set();
  const walk = (parent) => {
    for (const person of state.people.filter((item) => item.reportsTo === parent)) {
      out.add(person.id);
      walk(person.id);
    }
  };
  walk(id);
  return out;
}

export function newId(prefix) {
  return uid(prefix);
}
