import { CERT_FORMS, COMPANIES, MACHINE_TYPES, SITE_PRESETS } from './catalog.js';
import { addDays, today, uid } from './format.js';

const KEY = 'ckw-mech-v2';
const USER_KEY = 'ckw-mech-user';

function certForm(code) {
  return CERT_FORMS.find((item) => item.code === code);
}

/**
 * Deterministic fleet generator producing 128 realistic machines across 10 types
 * and 18 Hong Kong construction sites, preserving the core flagship machines (CC01, CC02, RCD01...).
 */
function buildFleetCatalog() {
  const blueprints = [
    {
      type: 'CC',
      count: 14,
      disciplines: ['BP', 'BP', 'DTH', 'General'],
      models: [
        ['Kobelco', 'CKS2500', 'KCX-2500', { jibLengthM: '60', flyJibM: '18', counterweightT: '80', swlT: '250' }],
        ['Liebherr', 'LR 1300', 'LR1300', { jibLengthM: '54', flyJibM: '12', counterweightT: '50', swlT: '300' }],
        ['Sumitomo', 'SCX1500A-3', 'SCX-150', { jibLengthM: '48', flyJibM: '12', counterweightT: '56', swlT: '150' }],
        ['Hitachi', 'CX1100G', 'HCX-110', { jibLengthM: '42', flyJibM: '9', counterweightT: '42', swlT: '110' }],
      ],
    },
    {
      type: 'RCD',
      count: 12,
      disciplines: ['BP', 'DTH'],
      models: [
        ['Soilmec', 'SR-75', 'SM-SR75', { maxDiameterMm: '2500', maxDepthM: '80' }],
        ['Leffer', 'RCD 2500', 'LF-R25', { maxDiameterMm: '2500', maxDepthM: '70' }],
        ['Wirth', 'B12A', 'WR-B12', { maxDiameterMm: '3000', maxDepthM: '95' }],
      ],
    },
    {
      type: 'BG',
      count: 14,
      disciplines: ['BP', 'BP', 'DTH'],
      models: [
        ['Bauer', 'BG 36', 'BG36-HK', { torqueKnm: '365', maxDiameterMm: '2500', maxDepthM: '88' }],
        ['Bauer', 'BG 45', 'BG45-HK', { torqueKnm: '452', maxDiameterMm: '3000', maxDepthM: '98' }],
        ['Casagrande', 'B300 XP-2', 'CG-B300', { torqueKnm: '300', maxDiameterMm: '2200', maxDepthM: '76' }],
        ['Liebherr', 'LB 36', 'LB36-410', { torqueKnm: '410', maxDiameterMm: '2800', maxDepthM: '85' }],
      ],
    },
    {
      type: 'OS',
      count: 12,
      disciplines: ['BP'],
      models: [
        ['Leffer', 'VRM 2000', 'LF-OS20', { casingDiameterMm: '2000', torqueKnm: '420' }],
        ['Leffer', 'VRM 1500', 'LF-OS15', { casingDiameterMm: '1500', torqueKnm: '280' }],
        ['Leffer', 'VRM 2500KL', 'LF-OS25', { casingDiameterMm: '2500', torqueKnm: '580' }],
      ],
    },
    {
      type: 'RC',
      count: 10,
      disciplines: ['BP', 'DTH'],
      models: [
        ['Nippon Sharyo', 'RT-200A', 'NS-RT200', { casingDiameterMm: '2000', extractionKn: '4310' }],
        ['Mitsubishi', 'MT150', 'MB-MT150', { casingDiameterMm: '1500', extractionKn: '3400' }],
        ['Nippon Sharyo', 'RT-260H', 'NS-RT260', { casingDiameterMm: '2600', extractionKn: '5500' }],
      ],
    },
    {
      type: 'SD',
      count: 12,
      disciplines: ['SI'],
      models: [
        ['Geomil', 'HT-200', 'GM-HT200', { maxDepthM: '60', mastHeightM: '18' }],
        ['Casagrande', 'C6', 'CG-C6', { maxDepthM: '40', mastHeightM: '14' }],
        ['Klemm', 'KR 806-3G', 'KL-806', { maxDepthM: '55', mastHeightM: '16' }],
      ],
    },
    {
      type: 'EX',
      count: 16,
      disciplines: ['General', 'BP', 'SI'],
      models: [
        ['Caterpillar', '336 GC', 'CAT-336', { bucketM3: '1.88', operatingWeightT: '35.2' }],
        ['Komatsu', 'PC210-11', 'KM-210', { bucketM3: '1.10', operatingWeightT: '22.1' }],
        ['Hitachi', 'ZX350H-7', 'HT-350', { bucketM3: '1.60', operatingWeightT: '35.6' }],
        ['Kobelco', 'SK135SR-7', 'KB-135', { bucketM3: '0.50', operatingWeightT: '14.5' }],
      ],
    },
    {
      type: 'TD',
      count: 12,
      disciplines: ['General', 'BP', 'DTH'],
      models: [
        ['Furukawa', 'HB2000', 'FR-2000', { chiselKg: '1800', impactJ: '4200' }],
        ['Epiroc', 'HB 3100', 'AC-3100', { chiselKg: '3100', impactJ: '6100' }],
        ['Soosan', 'SB121', 'SS-121', { chiselKg: '2250', impactJ: '5100' }],
      ],
    },
    {
      type: 'AC',
      count: 14,
      disciplines: ['DTH', 'General', 'BP'],
      models: [
        ['Atlas Copco', 'XAHS 186', 'AC-XA186', { airflow: '10.6', pressureKpa: '1200' }],
        ['Sullair', '900H', 'SU-900H', { airflow: '25.5', pressureKpa: '1000' }],
        ['Atlas Copco', 'XRVS 476', 'AC-XR476', { airflow: '27.7', pressureKpa: '2500' }],
        ['Airman', 'PDSF830S', 'AM-830', { airflow: '23.5', pressureKpa: '1030' }],
      ],
    },
    {
      type: 'GEN',
      count: 12,
      disciplines: ['General', 'BP', 'SI'],
      models: [
        ['Denyo', 'DCA-400SPK', 'DY-400', { primeKva: '350', voltageV: '400' }],
        ['Denyo', 'DCA-150ESK', 'DY-150', { primeKva: '125', voltageV: '400' }],
        ['Caterpillar', 'DE500GC', 'CAT-500', { primeKva: '450', voltageV: '400' }],
      ],
    },
  ];

  // Weighted site distribution so major hubs (啟德, 古洞北, 屯門工場, 屯門54區, 東涌東, 將軍澳) host larger clusters
  const siteWeights = [
    0, 0, 0, // 啟德跑道區
    1, 1,    // 屯門第54區
    2, 2, 2, // 屯門工場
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

  const machines = [];
  let seq = 0;

  for (const bp of blueprints) {
    for (let i = 1; i <= bp.count; i += 1) {
      seq += 1;
      const code = `${bp.type}${String(i).padStart(2, '0')}`;
      const [mfg, model, serialPrefix, specs] = bp.models[(i - 1) % bp.models.length];
      const company = COMPANIES[(seq + i) % COMPANIES.length];
      const discipline = bp.disciplines[(i - 1) % bp.disciplines.length];
      const siteIdx = siteWeights[(seq * 7 + i * 3) % siteWeights.length];
      const sitePreset = SITE_PRESETS[siteIdx];
      const yearMade = 2014 + ((seq * 5 + i) % 12); // 2014..2025
      const hours = 680 + ((seq * 613 + i * 270) % 12800);

      let status = '在場';
      if (sitePreset.name === '屯門工場' && i % 4 === 0) status = '停用';
      else if (seq % 13 === 0) status = '維修中';
      else if (seq % 17 === 0) status = '調遷';

      // Slight sub-hundred-meter deterministic jitter within large construction zones
      const jitterLat = (((seq * 19) % 9) - 4) * 0.00035;
      const jitterLng = (((seq * 23) % 9) - 4) * 0.00035;

      machines.push(
        machine(
          code,
          bp.type,
          company,
          discipline,
          mfg,
          model,
          `${serialPrefix}-${String(10200 + seq * 37)}`,
          yearMade,
          hours,
          sitePreset.name,
          +(sitePreset.lat + jitterLat).toFixed(5),
          +(sitePreset.lng + jitterLng).toFixed(5),
          status,
          { ...specs },
        ),
      );
    }
  }

  // Pin flagship units so documented examples (CC01, CC02, RCD01, AC01, AC02, SD02, TD01, OS01) match expected states
  const pin = (code, patch) => {
    const target = machines.find((m) => m.code === code);
    if (target) Object.assign(target, patch);
  };
  pin('CC01', { company: '建榮', discipline: 'BP', site: '啟德跑道區', lat: 22.312, lng: 114.202, status: '維修中', hours: 8426, yearMade: 2018 });
  pin('CC02', { company: '鑽達', discipline: 'BP', site: '屯門第54區', lat: 22.403, lng: 113.976, status: '在場', hours: 12040, yearMade: 2016 });
  pin('RCD01', { company: '建榮', discipline: 'BP', site: '啟德跑道區', lat: 22.3125, lng: 114.2026, status: '在場', hours: 5102, yearMade: 2019 });
  pin('AC01', { company: '永峰', discipline: 'General', site: '東涌東擴展區', lat: 22.293, lng: 113.956, status: '維修中', hours: 980, yearMade: 2022 });
  pin('AC02', { company: '建榮', discipline: 'General', site: '屯門工場', lat: 22.383, lng: 113.962, status: '停用', hours: 6402, yearMade: 2016 });
  pin('TD01', { company: '建榮', discipline: 'General', site: '觀塘海濱行動區', lat: 22.309, lng: 114.222, status: '在場', hours: 4300, yearMade: 2019 });
  pin('OS01', { company: '建榮', discipline: 'BP', site: '沙田石門安睦街', lat: 22.388, lng: 114.208, status: '在場', hours: 2860, yearMade: 2020 });
  pin('SD02', { company: '鑽達', discipline: 'SI', site: '北角糖水道海旁', lat: 22.292, lng: 114.200, status: '在場', hours: 11220, yearMade: 2014 });

  return machines; // Total: 14+12+14+12+10+12+16+12+14+12 = 128 machines!
}

function seedHourLogs(day, machines) {
  const logs = [
    { id: 'h-seed-1', date: addDays(day, -14), machineId: 'm-cc01', machineCode: 'CC01', previous: 8360, reading: 8396, replaced: false, runHours: 36, cumulative: 8396, engineId: '' },
    { id: 'h-seed-2', date: addDays(day, -7), machineId: 'm-cc01', machineCode: 'CC01', previous: 8396, reading: 8426, replaced: false, runHours: 30, cumulative: 8426, engineId: '' },
    { id: 'h-seed-3', date: addDays(day, -10), machineId: 'm-cc02', machineCode: 'CC02', previous: 11988, reading: 12015, replaced: false, runHours: 27, cumulative: 12015, engineId: 'e-en02' },
    { id: 'h-seed-4', date: addDays(day, -3), machineId: 'm-cc02', machineCode: 'CC02', previous: 12015, reading: 12040, replaced: false, runHours: 25, cumulative: 12040, engineId: 'e-en02' },
    { id: 'h-seed-5', date: addDays(day, -5), machineId: 'm-rcd01', machineCode: 'RCD01', previous: 5068, reading: 5102, replaced: false, runHours: 34, cumulative: 5102, engineId: '' },
    { id: 'h-seed-6', date: addDays(day, -4), machineId: 'm-bg01', machineCode: 'BG01', previous: 4120, reading: 4158, replaced: false, runHours: 38, cumulative: 4158, engineId: 'e-en04' },
    { id: 'h-seed-7', date: addDays(day, -2), machineId: 'm-ex01', machineCode: 'EX01', previous: 6205, reading: 6248, replaced: false, runHours: 43, cumulative: 6248, engineId: '' },
    { id: 'h-seed-8', date: addDays(day, -1), machineId: 'm-gen01', machineCode: 'GEN01', previous: 9100, reading: 9164, replaced: false, runHours: 64, cumulative: 9164, engineId: 'e-en08' },
  ];
  // Add extra realistic punches across the fleet
  const extras = machines.filter((m) => m.status === '在場').slice(0, 14);
  extras.forEach((m, idx) => {
    if (logs.some((l) => l.machineId === m.id)) return;
    const run = 18 + ((idx * 7) % 32);
    const prev = Math.max(0, m.hours - run);
    logs.push({
      id: `h-auto-${idx}`,
      date: addDays(day, -(idx % 9) - 1),
      machineId: m.id,
      machineCode: m.code,
      previous: prev,
      reading: m.hours,
      replaced: false,
      runHours: run,
      cumulative: m.hours,
      engineId: '',
    });
  });
  return logs;
}

function seed() {
  const day = today();
  const year = day.slice(0, 4);
  const people = [
    { id: 'p-chan', name: '陳國華', title: '機械部經理', role: 'manager', phone: '9100 1001', company: '', reportsTo: '' },
    { id: 'p-lee', name: '李婉儀', title: '後勤主管', role: 'logistics', phone: '9100 1002', company: '', reportsTo: 'p-chan' },
    { id: 'p-cheung', name: '張凱晴', title: '證書文員', role: 'logistics', phone: '9100 1003', company: '', reportsTo: 'p-lee' },
    { id: 'p-ho', name: '何志明', title: '倉務員', role: 'logistics', phone: '9100 1004', company: '', reportsTo: 'p-lee' },
    { id: 'p-wong', name: '黃志強', title: '工場主管', role: 'workshop', phone: '9100 1005', company: '', reportsTo: 'p-chan' },
    { id: 'p-chow', name: '周家豪', title: '機修領班', role: 'workshop', phone: '9100 1006', company: '', reportsTo: 'p-wong' },
    { id: 'p-ng', name: '吳俊傑', title: '機修技工', role: 'tech', phone: '9100 1007', company: '', reportsTo: 'p-chow' },
    { id: 'p-lam', name: '林子軒', title: '機修技工', role: 'tech', phone: '9100 1008', company: '', reportsTo: 'p-chow' },
    { id: 'p-ma', name: '馬詠詩', title: '地盤機械主管', role: 'site', phone: '9100 1009', company: '', reportsTo: 'p-chan' },
    { id: 'p-cheng', name: '鄭家樂', title: 'BP 管工', role: 'site', phone: '9100 1010', company: '建榮', reportsTo: 'p-ma' },
    { id: 'p-choi', name: '蔡穎琛', title: 'DTH 管工', role: 'site', phone: '9100 1011', company: '鑽達', reportsTo: 'p-ma' },
    { id: 'p-poon', name: '潘曉彤', title: 'SI 管工', role: 'site', phone: '9100 1012', company: '永峰', reportsTo: 'p-ma' },
  ];

  const machines = buildFleetCatalog();

  // Build open repairs matching machines marked '維修中' + historical completed repairs
  const repairingMachines = machines.filter((m) => m.status === '維修中');
  const repairs = [
    {
      id: 'r-cc01',
      number: `WR-${year}-014`,
      machineId: 'm-cc01',
      status: 'open',
      openedOn: addDays(day, -2),
      closedOn: '',
      sessions: [
        {
          id: 's-cc01-a',
          date: addDays(day, -2),
          location: '啟德跑道區',
          staffId: 'p-ng',
          start: '08:00',
          end: '18:00',
          type: '突發維修',
          fault: '主卷揚制動時有異響。',
          process: '拆檢制動器，來令片已磨損，當日未有配件可換。',
          parts: [],
        },
        {
          id: 's-cc01-b',
          date: addDays(day, -1),
          location: '啟德跑道區',
          staffId: 'p-ng',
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
          staffId: 'p-lam',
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
      id: 'r-td01',
      number: `WR-${year}-016`,
      machineId: 'm-td01',
      status: 'done',
      openedOn: addDays(day, -4),
      closedOn: addDays(day, -4),
      sessions: [
        {
          id: 's-td01',
          date: addDays(day, -4),
          location: '觀塘海濱行動區',
          staffId: 'p-chow',
          start: '14:00',
          end: '17:00',
          type: '檢查',
          fault: '',
          process: '檢查釬杆固定及潤滑，未發現需要停機的項目。',
          parts: [],
        },
      ],
    },
    {
      id: 'r-ac01',
      number: `WR-${year}-017`,
      machineId: 'm-ac01',
      status: 'open',
      openedOn: day,
      closedOn: '',
      sessions: [
        {
          id: 's-ac01',
          date: day,
          location: '東涌東擴展區',
          staffId: 'p-lam',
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
          staffId: 'p-ng',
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
          staffId: wrNo % 2 === 0 ? 'p-ng' : 'p-lam',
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

  // Certificates across lifting cranes, piling rigs, compressors, generators
  const certificates = [
    cert('c-cc01-f5', 'm-cc01', 'F5', `LALG-F5-${year}-018`, addDays(day, -354), addDays(day, 11)),
    cert('c-cc01-f1', 'm-cc01', 'F1', `LALG-F1-${year}-221`, addDays(day, -5), addDays(day, 2)),
    cert('c-cc01-nrmm', 'm-cc01', 'NRMM', 'NRMM-88421', addDays(day, -400), addDays(day, 39)),
    cert('c-cc02-f5', 'm-cc02', 'F5', `LALG-F5-${year}-004`, addDays(day, -200), addDays(day, 165)),
    cert('c-cc02-qpme', 'm-cc02', 'QPME', 'QPME-22018', addDays(day, -500), addDays(day, -4)),
    cert('c-rcd-nrmm', 'm-rcd01', 'NRMM', 'NRMM-19077', addDays(day, -100), addDays(day, 420)),
    cert('c-os-qpme', 'm-os01', 'QPME', 'QPME-31002', addDays(day, -20), addDays(day, 40)),
    cert('c-ac-nrmm', 'm-ac01', 'NRMM', 'NRMM-55201', addDays(day, -80), addDays(day, 8)),
  ];

  // Add statutory & NRMM/QPME certificates for additional cranes, rotary rigs & generators
  machines.forEach((m, idx) => {
    if (idx < 3) return;
    if (m.type === 'CC' && idx % 2 === 0) {
      certificates.push(cert(`c-${m.code}-f5`, m.id, 'F5', `LALG-F5-${year}-${100 + idx}`, addDays(day, -240), addDays(day, idx % 6 === 0 ? 18 : 125)));
    }
    if ((m.type === 'BG' || m.type === 'EX' || m.type === 'GEN') && idx % 3 === 0) {
      const form = idx % 2 === 0 ? 'NRMM' : 'QPME';
      const expOffset = idx % 15 === 0 ? -3 : idx % 9 === 0 ? 22 : 260;
      certificates.push(cert(`c-${m.code}-${form.toLowerCase()}`, m.id, form, `${form}-${70000 + idx * 13}`, addDays(day, -180), addDays(day, expOffset)));
    }
  });

  const documents = [
    { id: 'd-cc-manual', machineId: 'm-cc01', kind: 'manual', title: 'CKS2500 操作摘錄', href: 'samples/manual-cc01.svg', mime: 'image/svg+xml' },
    { id: 'd-cc-oil', machineId: 'm-cc01', kind: 'oil', title: 'CKS2500 油路圖', href: 'samples/oil-cc01.svg', mime: 'image/svg+xml' },
    { id: 'd-cc-circuit', machineId: 'm-cc01', kind: 'circuit', title: 'CKS2500 電路圖', href: 'samples/circuit-cc01.svg', mime: 'image/svg+xml' },
    { id: 'd-rcd-cat', machineId: 'm-rcd01', kind: 'catalog', title: 'SR-75 產品冊摘頁', href: 'samples/catalog-rcd01.svg', mime: 'image/svg+xml' },
  ];

  const notices = [
    {
      id: 'n-parts',
      date: day,
      title: 'CC01 制動器配件及古洞北鑽機濾芯已到工場',
      body: '來令片及 BG 系列高壓濾芯已入屯門倉。啟德與古洞北的續做請聯絡機修領班。',
      authorId: 'p-ho',
    },
    {
      id: 'n-stock',
      date: addDays(day, -1),
      title: '本週五全機隊百台設備月度盤點',
      body: '各區地盤管工請於週五 16:00 前完成當週機鐘打卡，屯門工場盤點後再開放領料。',
      authorId: 'p-lee',
    },
    {
      id: 'n-form',
      date: addDays(day, -3),
      title: '履帶吊機表格一週檢請在到期前交回',
      body: '14 台履帶吊機的每週檢查由後勤跟進，地盤管工請預留停機時間。',
      authorId: 'p-cheung',
    },
  ];

  const alerts = [
    { id: 'a-zone', title: '吊運及旋挖迴轉範圍內不准站人', body: '吊臂、配重和鑽桅迴轉半徑要清空，訊號員留在指揮位置。' },
    { id: 'a-wind', title: '風力達到限制就停止高空吊運', body: '履帶吊機及高桅杆鑽機按風力限制收桿，並通知地盤機械主管。' },
    { id: 'a-lock', title: '維修未完成不得交回操作', body: '掛牌留在機械上，直到該項維修紀錄標為完成。' },
  ];

  const engines = [
    { id: 'e-en01', code: 'EN01', manufacturer: 'Cummins', model: 'QSB6.7', serial: 'CM-67-44120', yearMade: 2019, hours: 4200, lastServiceHours: 4000, specList: [{ label: '功率', value: '129', unit: 'kW' }, { label: '排量', value: '6.7', unit: 'L' }], mountedMachineId: '', fuel: '柴油', emission: 'Tier 3', oilHours: 500 },
    { id: 'e-en02', code: 'EN02', manufacturer: 'Liebherr', model: 'D946', serial: 'LB-946-2201', yearMade: 2016, hours: 9800, lastServiceHours: 9500, specList: [{ label: '功率', value: '270', unit: 'kW' }], mountedMachineId: 'm-cc02', fuel: '柴油', emission: 'Tier 4', oilHours: 500 },
    { id: 'e-en03', code: 'EN03', manufacturer: 'Kubota', model: 'V3800', serial: 'KB-3800-118', yearMade: 2021, hours: 1560, lastServiceHours: 1500, specList: [{ label: '功率', value: '65', unit: 'kW' }], mountedMachineId: '', fuel: '柴油', emission: 'Tier 4', oilHours: 250 },
    { id: 'e-en04', code: 'EN04', manufacturer: 'CAT', model: 'C13 ACERT', serial: 'CAT-C13-8812', yearMade: 2020, hours: 4158, lastServiceHours: 4000, specList: [{ label: '功率', value: '328', unit: 'kW' }, { label: '排量', value: '12.5', unit: 'L' }], mountedMachineId: 'm-bg01', fuel: '柴油', emission: 'Tier 4F', oilHours: 500 },
    { id: 'e-en05', code: 'EN05', manufacturer: 'CAT', model: 'C15 ACERT', serial: 'CAT-C15-9041', yearMade: 2019, hours: 6320, lastServiceHours: 5850, specList: [{ label: '功率', value: '403', unit: 'kW' }], mountedMachineId: 'm-bg02', fuel: '柴油', emission: 'Tier 4F', oilHours: 500 },
    { id: 'e-en06', code: 'EN06', manufacturer: 'Hino', model: 'J08E-UV', serial: 'HN-J08-3319', yearMade: 2018, hours: 7890, lastServiceHours: 7500, specList: [{ label: '功率', value: '213', unit: 'kW' }], mountedMachineId: 'm-cc03', fuel: '柴油', emission: 'Tier 4', oilHours: 500 },
    { id: 'e-en07', code: 'EN07', manufacturer: 'Isuzu', model: '6UZ1X', serial: 'IZ-6UZ-5510', yearMade: 2021, hours: 3420, lastServiceHours: 3000, specList: [{ label: '功率', value: '270', unit: 'kW' }], mountedMachineId: 'm-ex03', fuel: '柴油', emission: 'Tier 4F', oilHours: 500 },
    { id: 'e-en08', code: 'EN08', manufacturer: 'Komatsu', model: 'SAA6D140E', serial: 'KM-140-7721', yearMade: 2017, hours: 9164, lastServiceHours: 9000, specList: [{ label: '功率', value: '310', unit: 'kW' }], mountedMachineId: 'm-gen01', fuel: '柴油', emission: 'Tier 3', oilHours: 500 },
    { id: 'e-en09', code: 'EN09', manufacturer: 'Cummins', model: 'QSX15', serial: 'CM-15-6190', yearMade: 2022, hours: 2140, lastServiceHours: 2000, specList: [{ label: '功率', value: '447', unit: 'kW' }], mountedMachineId: 'm-ac03', fuel: '柴油', emission: 'Tier 4F', oilHours: 500 },
    { id: 'e-en10', code: 'EN10', manufacturer: 'Perkins', model: '1106D-E70TA', serial: 'PK-1106-104', yearMade: 2023, hours: 890, lastServiceHours: 500, specList: [{ label: '功率', value: '151', unit: 'kW' }], mountedMachineId: '', fuel: '柴油', emission: 'Tier 4', oilHours: 500 },
  ];

  const engineTrail = [
    { id: 'et-en02-install', at: `${addDays(day, -40)} 09:15`, kind: 'install', actorId: 'p-chow', engineId: 'e-en02', engineCode: 'EN02', machineId: 'm-cc02', machineCode: 'CC02', engineHours: 9748, machineHours: 11988, delta: 0 },
    { id: 'et-en02-h1', at: `${addDays(day, -10)} 17:30`, kind: 'hours', actorId: 'p-choi', engineId: 'e-en02', engineCode: 'EN02', machineId: 'm-cc02', machineCode: 'CC02', engineHours: 9775, machineHours: 12015, delta: 27 },
    { id: 'et-en02-h2', at: `${addDays(day, -3)} 17:45`, kind: 'hours', actorId: 'p-choi', engineId: 'e-en02', engineCode: 'EN02', machineId: 'm-cc02', machineCode: 'CC02', engineHours: 9800, machineHours: 12040, delta: 25 },
    { id: 'et-en04-install', at: `${addDays(day, -25)} 10:00`, kind: 'install', actorId: 'p-chow', engineId: 'e-en04', engineCode: 'EN04', machineId: 'm-bg01', machineCode: 'BG01', engineHours: 4120, machineHours: 4120, delta: 0 },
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
    engines,
    engineTrail,
    hourLogs: seedHourLogs(day, machines),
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

export function normalize(data) {
  if (!data || typeof data !== 'object') return data;
  if (!data.settings || typeof data.settings !== 'object') data.settings = { notified: {} };
  if (!data.settings.notified) data.settings.notified = {};
  for (const repair of data.repairs || []) {
    if (!repair.assetKind) repair.assetKind = 'machine';
    if (repair.engineId == null) repair.engineId = '';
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
  return state.people[0]?.id || 'p-chan';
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
