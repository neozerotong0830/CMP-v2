/** Department vocabulary & Hong Kong construction site telemetry presets (10 types, 18 sites). */

export const COMPANIES = ['建榮', '鑽達', '永峰'];

export const DISCIPLINES = [
  { code: 'BP', name: '鑽孔樁', en: 'Bored Pile' },
  { code: 'DTH', name: '潛孔錘', en: 'Down-The-Hole' },
  { code: 'SI', name: '探土', en: 'Site Investigation' },
  { code: 'General', name: '一般', en: 'General Plant' },
];

export const MACHINE_TYPES = [
  {
    code: 'AC',
    name: '高壓風機',
    en: 'Air Compressor',
    short: '風機',
    mountsEngine: true,
    fields: [
      { key: 'emission', label: '廢氣排放標準', unit: '' },
      { key: 'note', label: '備註', unit: '' },
    ],
  },
  {
    code: 'OS',
    name: '液壓磨樁機',
    en: 'Hydraulic Oscillator',
    short: '磨樁機',
    fields: [
      { key: 'overhaulYear', label: '大維修年份', unit: '' },
      { key: 'nextOverhaul', label: '下次大維修年份', unit: '' },
      { key: 'note', label: '備註', unit: '' },
    ],
  },
  {
    code: 'CC',
    name: '履帶式吊機',
    en: 'Crawler Crane',
    short: '吊機',
    mountsEngine: true,
    fields: [
      { key: 'overhaulYear', label: '大維修年份', unit: '' },
      { key: 'nextOverhaul', label: '下次大維修年份', unit: '' },
      { key: 'engineSerial', label: '車頭序號', unit: '' },
      { key: 'emission', label: '廢氣排放標準', unit: '' },
      { key: 'note', label: '備註', unit: '' },
    ],
  },
  {
    code: 'GE',
    name: '柴油發電機組',
    en: 'Generator',
    short: '發電機',
    mountsEngine: true,
    fields: [
      { key: 'emission', label: '廢氣排放標準', unit: '' },
      { key: 'note', label: '備註', unit: '' },
    ],
  },
  {
    code: 'RCD',
    name: '反循環鑽機',
    en: 'Reverse Circulation Drill',
    short: '反循環',
    fields: [
      { key: 'emission', label: '廢氣排放標準', unit: '' },
      { key: 'oilDist', label: '新款分油器', unit: '' },
      { key: 'directPsu', label: '直起火牛', unit: '' },
      { key: 'note', label: '備註', unit: '' },
    ],
  },
  {
    code: 'RCDPP',
    name: '反循環動力站',
    en: 'RCD Power Pack',
    short: '反循環動力',
    mountsEngine: true,
    fields: [
      { key: 'usage', label: '適用機型／狀況', unit: '' },
      { key: 'emission', label: '廢氣排放標準', unit: '' },
      { key: 'note', label: '備註', unit: '' },
    ],
  },
  {
    code: 'SC',
    name: '服務吊機',
    en: 'Service Crane',
    short: '服務吊機',
    mountsEngine: true,
    fields: [
      { key: 'overhaulYear', label: '大維修年份', unit: '' },
      { key: 'nextOverhaul', label: '下次大維修年份', unit: '' },
      { key: 'emission', label: '廢氣排放標準', unit: '' },
      { key: 'note', label: '備註', unit: '' },
    ],
  },
  {
    code: 'OSP',
    name: '磨樁機動力站',
    en: 'Oscillator Power Pack',
    short: '磨樁動力',
    mountsEngine: true,
    fields: [
      { key: 'usage', label: '適用機型／狀況', unit: '' },
      { key: 'emission', label: '廢氣排放標準', unit: '' },
      { key: 'note', label: '備註', unit: '' },
    ],
  },
  {
    code: 'TD',
    name: '小型履帶鑽機',
    en: 'Crawler Drill (S)',
    short: '小型鑽機',
    mountsEngine: true,
    fields: [
      { key: 'emission', label: '廢氣排放標準', unit: '' },
      { key: 'note', label: '備註', unit: '' },
    ],
  },
  {
    code: 'P',
    name: '大型履帶鑽機',
    en: 'Crawler Drill (L)',
    short: '大型鑽機',
    mountsEngine: true,
    fields: [
      { key: 'overhaulYear', label: '大維修年份', unit: '' },
      { key: 'emission', label: '廢氣排放標準', unit: '' },
      { key: 'note', label: '備註', unit: '' },
    ],
  },
  {
    code: 'HH',
    name: '液壓打樁錘',
    en: 'Hydraulic Hammer',
    short: '打樁錘',
    fields: [
      { key: 'ppModel', label: '動力站型號', unit: '' },
      { key: 'ppSerial', label: '動力站序號', unit: '' },
      { key: 'overhaulYear', label: '大維修年份', unit: '' },
      { key: 'nextOverhaul', label: '下次大維修年份', unit: '' },
      { key: 'emission', label: '廢氣排放標準', unit: '' },
      { key: 'note', label: '備註', unit: '' },
    ],
  },
  {
    code: 'EVEX',
    name: '挖掘機 (永峰)',
    en: 'Excavator (Everest)',
    short: '永峰挖機',
    mountsEngine: true,
    fields: [
      { key: 'emission', label: '廢氣排放標準', unit: '' },
      { key: 'note', label: '備註', unit: '' },
    ],
  },
  {
    code: 'KDW',
    name: '柴油電焊機',
    en: 'Diesel Welder',
    short: '電焊機',
    mountsEngine: true,
    fields: [
      { key: 'emission', label: '廢氣排放標準', unit: '' },
      { key: 'note', label: '備註', unit: '' },
    ],
  },
  {
    code: 'AWP',
    name: '高空工作台',
    en: 'Aerial Work Platforms',
    short: '高空台',
    fields: [
      { key: 'emission', label: '廢氣排放標準', unit: '' },
      { key: 'note', label: '備註', unit: '' },
    ],
  },
  {
    code: 'DS',
    name: '除砂機',
    en: 'Desander',
    short: '除砂機',
    fields: [
      { key: 'emission', label: '廢氣排放標準', unit: '' },
      { key: 'note', label: '備註', unit: '' },
    ],
  },
  {
    code: 'PR',
    name: '打樁機',
    en: 'Pile Driver',
    short: '打樁機',
    mountsEngine: true,
    fields: [
      { key: 'overhaulYear', label: '大維修年份', unit: '' },
      { key: 'nextOverhaul', label: '下次大維修年份', unit: '' },
      { key: 'emission', label: '廢氣排放標準', unit: '' },
      { key: 'note', label: '備註', unit: '' },
    ],
  },
  {
    code: 'EX',
    name: '液壓挖掘機',
    en: 'Excavator',
    short: '挖機',
    mountsEngine: true,
    fields: [
      { key: 'emission', label: '廢氣排放標準', unit: '' },
      { key: 'note', label: '備註', unit: '' },
    ],
  },
  {
    code: 'VH',
    name: '震動錘',
    en: 'Vibration Hammer',
    short: '震動錘',
    fields: [{ key: 'note', label: '備註', unit: '' }],
  },
  {
    code: 'VHPP',
    name: '震動錘動力站',
    en: 'Vibration Hammer Power Pack',
    short: '震動動力',
    mountsEngine: true,
    fields: [
      { key: 'engineType', label: '引擎型號', unit: '' },
      { key: 'engineNo', label: '引擎編號', unit: '' },
      { key: 'clampSerial', label: '鉗身序號', unit: '' },
      { key: 'emission', label: '廢氣排放標準', unit: '' },
    ],
  },
  {
    code: 'DTEX',
    name: '挖掘機 (鑽達)',
    en: 'Excavator (DTEX)',
    short: '鑽達挖機',
    mountsEngine: true,
    fields: [
      { key: 'emission', label: '廢氣排放標準', unit: '' },
      { key: 'note', label: '備註', unit: '' },
    ],
  },
  {
    code: 'SL',
    name: '靜壓植樁機',
    en: 'Silent Piler',
    short: '靜壓機',
    fields: [
      { key: 'emission', label: '廢氣排放標準', unit: '' },
      { key: 'note', label: '備註', unit: '' },
    ],
  },
  {
    code: 'HL',
    name: '滑移裝載機',
    en: 'Skid-Steer Loader',
    short: '鏟車',
    mountsEngine: true,
    fields: [{ key: 'emission', label: '廢氣排放標準', unit: '' }],
  },
  {
    code: 'EVHL',
    name: '滑移裝載機 (永峰)',
    en: 'Skid-Steer Loader (Everest)',
    short: '永峰鏟車',
    mountsEngine: true,
    fields: [{ key: 'emission', label: '廢氣排放標準', unit: '' }],
  },
  {
    code: 'ES',
    name: '儲能系統',
    en: 'Energy Storage',
    short: '儲能',
    fields: [{ key: 'note', label: '備註', unit: '' }],
  },
  // ==================== SI (Site Investigation / 探土) ====================
  {
    code: 'SD',
    name: '立軸岩芯鑽機',
    en: 'Spindle Drill Rig',
    short: '岩芯鑽機',
    mountsEngine: true,
    fields: [
      { key: 'engineMfg', label: '引擎廠牌', unit: '' },
      { key: 'engineModel', label: '引擎型號', unit: '' },
      { key: 'engineSerial', label: '引擎序號', unit: '' },
      { key: 'enginePower', label: '引擎功率', unit: '' },
      { key: 'rpm', label: '轉速', unit: 'RPM' },
      { key: 'weight', label: '機重', unit: '' },
      { key: 'note', label: '備註', unit: '' },
    ],
  },
  {
    code: 'HDC',
    name: '水平定向鑽機',
    en: 'Horizontal Directional Drill',
    short: '水平鑽機',
    mountsEngine: true,
    fields: [
      { key: 'engineMfg', label: '引擎／馬達廠牌', unit: '' },
      { key: 'engineModel', label: '動力型號', unit: '' },
      { key: 'engineSerial', label: '動力序號', unit: '' },
      { key: 'enginePower', label: '功率', unit: '' },
      { key: 'rpm', label: '轉速', unit: 'RPM' },
      { key: 'weight', label: '機重', unit: '' },
      { key: 'note', label: '備註', unit: '' },
    ],
  },
  {
    code: 'DAC',
    name: 'SI 柴油空壓機',
    en: 'SI Air Compressor',
    short: 'SI風機',
    mountsEngine: true,
    fields: [
      { key: 'engineMfg', label: '引擎廠牌', unit: '' },
      { key: 'engineModel', label: '引擎型號', unit: '' },
      { key: 'engineSerial', label: '引擎序號', unit: '' },
      { key: 'enginePower', label: '引擎功率', unit: '' },
      { key: 'rpm', label: '轉速', unit: 'RPM' },
      { key: 'weight', label: '機重', unit: '' },
      { key: 'note', label: '備註', unit: '' },
    ],
  },
  {
    code: 'AFP',
    name: '氣泡泵',
    en: 'Air Foam Pump',
    short: '氣泡泵',
    mountsEngine: true,
    fields: [
      { key: 'engineMfg', label: '引擎廠牌', unit: '' },
      { key: 'engineModel', label: '引擎型號', unit: '' },
      { key: 'engineSerial', label: '引擎序號', unit: '' },
      { key: 'enginePower', label: '馬力', unit: 'HP' },
      { key: 'rpm', label: '轉速', unit: 'RPM' },
      { key: 'weight', label: '機重', unit: '' },
      { key: 'note', label: '備註', unit: '' },
    ],
  },
  {
    code: 'BP',
    name: '泥漿泵',
    en: 'Bentonite / Mud Pump',
    short: '泥漿泵',
    mountsEngine: true,
    fields: [
      { key: 'engineMfg', label: '引擎廠牌', unit: '' },
      { key: 'engineModel', label: '引擎型號', unit: '' },
      { key: 'engineSerial', label: '引擎序號', unit: '' },
      { key: 'enginePower', label: '馬力', unit: 'HP' },
      { key: 'rpm', label: '轉速', unit: 'RPM' },
      { key: 'weight', label: '機重', unit: '' },
      { key: 'note', label: '備註', unit: '' },
    ],
  },
  {
    code: 'DG',
    name: 'SI 柴油發電機',
    en: 'SI Diesel Generator',
    short: 'SI柴油電',
    mountsEngine: true,
    fields: [
      { key: 'engineMfg', label: '引擎廠牌', unit: '' },
      { key: 'engineModel', label: '引擎型號', unit: '' },
      { key: 'rpm', label: '轉速', unit: 'RPM' },
      { key: 'weight', label: '機重', unit: '' },
      { key: 'note', label: '備註', unit: '' },
    ],
  },
  {
    code: 'GG',
    name: '汽油發電機',
    en: 'Gasoline Generator',
    short: '汽油發電',
    mountsEngine: true,
    fields: [
      { key: 'engineMfg', label: '引擎廠牌', unit: '' },
      { key: 'engineModel', label: '引擎型號', unit: '' },
      { key: 'engineSerial', label: '引擎序號', unit: '' },
      { key: 'enginePower', label: '輸出功率', unit: '' },
      { key: 'rpm', label: '轉速', unit: 'RPM' },
      { key: 'weight', label: '機重', unit: '' },
      { key: 'note', label: '備註', unit: '' },
    ],
  },
  {
    code: 'LED',
    name: '輕型電鑽機',
    en: 'Light Electric Drill',
    short: '電鑽機',
    fields: [
      { key: 'enginePower', label: '功率', unit: '' },
      { key: 'rpm', label: '轉速', unit: 'RPM' },
      { key: 'weight', label: '機重', unit: '' },
      { key: 'note', label: '備註', unit: '' },
    ],
  },
  {
    code: 'LTM',
    name: '輕型運載車',
    en: 'Light Transport Machine',
    short: '運載車',
    mountsEngine: true,
    fields: [
      { key: 'engineMfg', label: '引擎廠牌', unit: '' },
      { key: 'enginePower', label: '馬力', unit: 'HP' },
      { key: 'rpm', label: '轉速', unit: 'RPM' },
      { key: 'weight', label: '機重', unit: '' },
      { key: 'note', label: '備註', unit: '' },
    ],
  },
  {
    code: 'HM',
    name: '液壓攪拌機',
    en: 'Hydraulic Mixer',
    short: '攪拌機',
    fields: [
      { key: 'rpm', label: '轉速', unit: 'RPM' },
      { key: 'weight', label: '機重', unit: '' },
      { key: 'note', label: '備註', unit: '' },
    ],
  },
  {
    code: 'WP',
    name: '高壓水泵',
    en: 'Water Pump',
    short: '水泵',
    mountsEngine: true,
    fields: [
      { key: 'engineMfg', label: '引擎廠牌', unit: '' },
      { key: 'engineModel', label: '引擎型號', unit: '' },
      { key: 'engineSerial', label: '引擎序號', unit: '' },
      { key: 'enginePower', label: '馬力', unit: 'HP' },
      { key: 'rpm', label: '轉速', unit: 'RPM' },
      { key: 'weight', label: '機重', unit: '' },
      { key: 'note', label: '備註', unit: '' },
    ],
  },
  {
    code: 'WT',
    name: '水箱',
    en: 'Water Tank',
    short: '水箱',
    fields: [{ key: 'note', label: '備註', unit: '' }],
  },
];

export const SITE_PRESETS = [
  { name: '啟德跑道區', short: '啟德', lat: 22.312, lng: 114.202, zone: '九龍東 KOWLOON EAST' },
  { name: '屯門第54區', short: '屯門54', lat: 22.403, lng: 113.976, zone: '新界西 NT WEST' },
  { name: '屯門工場', short: '屯門倉', lat: 22.383, lng: 113.962, zone: '本部工場 WORKSHOP' },
  { name: '古洞北新發展區', short: '古洞北', lat: 22.508, lng: 114.104, zone: '北部都會區 NORTH METRO' },
  { name: '粉嶺北發展區', short: '粉嶺北', lat: 22.503, lng: 114.142, zone: '北部都會區 NORTH METRO' },
  { name: '新田科技城工區', short: '新田', lat: 22.496, lng: 114.076, zone: '北部都會區 NORTH METRO' },
  { name: '洪水橋新發展區', short: '洪水橋', lat: 22.434, lng: 113.996, zone: '新界西 NT WEST' },
  { name: '元朗朗屏南', short: '元朗', lat: 22.447, lng: 114.025, zone: '新界西 NT WEST' },
  { name: '東涌東擴展區', short: '東涌東', lat: 22.293, lng: 113.956, zone: '大嶼山 LANTAU' },
  { name: '機場三跑附屬區', short: '三跑區', lat: 22.323, lng: 113.918, zone: '大嶼山 LANTAU' },
  { name: '將軍澳第137區', short: '將軍澳', lat: 22.275, lng: 114.274, zone: '新界東 NT EAST' },
  { name: '沙田石門安睦街', short: '石門', lat: 22.388, lng: 114.208, zone: '新界東 NT EAST' },
  { name: '大埔白石角', short: '白石角', lat: 22.431, lng: 114.205, zone: '新界東 NT EAST' },
  { name: '葵涌貨櫃碼頭南', short: '葵涌', lat: 22.345, lng: 114.122, zone: '葵青 KWAI TSING' },
  { name: '西九龍高鐵上蓋', short: '西九龍', lat: 22.304, lng: 114.162, zone: '九龍西 KOWLOON WEST' },
  { name: '觀塘海濱行動區', short: '觀塘', lat: 22.309, lng: 114.222, zone: '九龍東 KOWLOON EAST' },
  { name: '北角糖水道海旁', short: '北角', lat: 22.292, lng: 114.200, zone: '港島 HK ISLAND' },
  { name: '黃竹坑站五期', short: '黃竹坑', lat: 22.248, lng: 114.167, zone: '港島南 HK ISLAND SOUTH' },
];

export const STATUSES = ['運作中', '維修中', '調遷', '停用'];

export const REPAIR_TYPES = ['保養', '突發維修', '檢查'];

/** Factories and Industrial Undertakings (Lifting Appliances and Lifting Gear) Regulations, plus EPD labels. */
export const CERT_FORMS = [
  { code: 'F1', group: 'statutory', name: '表格一', full: '起重機械每週檢查結果報告', lead: 2 },
  { code: 'F2', group: 'statutory', name: '表格二', full: '起重機錨定及壓重測試證明書', lead: 14 },
  { code: 'F3', group: 'statutory', name: '表格三', full: '起重機、起重滑車及絞車測試證明書', lead: 30 },
  { code: 'F4', group: 'statutory', name: '表格四', full: '其他起重機械測試證明書', lead: 30 },
  { code: 'F5', group: 'statutory', name: '表格五', full: '起重機械十二個月徹底檢驗證明書', lead: 30 },
  { code: 'F6', group: 'statutory', name: '表格六', full: '鏈條、纜索及起重裝置測試證明書', lead: 30 },
  { code: 'F7', group: 'statutory', name: '表格七', full: '鏈條、纜索及起重裝置六個月檢驗證明書', lead: 30 },
  { code: 'NRMM', group: 'env', name: 'NRMM', full: '非道路移動機械標籤', lead: 60 },
  { code: 'QPME', group: 'env', name: 'QPME', full: '優質機動設備標籤', lead: 60 },
];

export const DOC_KINDS = [
  { code: 'catalog', name: '目錄／產品冊', en: 'CATALOG' },
  { code: 'manual', name: '說明書', en: 'MANUAL' },
  { code: 'oil', name: '油路圖', en: 'HYDRAULIC' },
  { code: 'circuit', name: '電路圖', en: 'CIRCUIT' },
];

export const ROLES = [
  { code: 'manager', zh: '管理', en: 'Lead' },
  { code: 'logistics', zh: '後勤', en: 'Logistics' },
  { code: 'workshop', zh: '工場', en: 'Workshop' },
  { code: 'site', zh: '地盤', en: 'Site' },
  { code: 'tech', zh: '技工', en: 'Technician' },
];

export const SHIFT_START = 8 * 60;
export const SHIFT_END = 18 * 60;

export const DRILL_CATEGORIES = [
  { code: 'BIT', prefix: 'BT', name: '鑽頭', en: 'Drill Bit', unit: 'm' },
  { code: 'CLAMP', prefix: 'CL', name: '套管夾／鑽具夾', en: 'Casing Clamp / Gripper', unit: 'm' },
  { code: 'DTH_HAMMER', prefix: 'HM', name: '潛孔衝擊器', en: 'DTH Hammer', unit: 'm' },
  { code: 'BUCKET', prefix: 'BK', name: '岩心筒／撈砂斗', en: 'Core Barrel / Bucket', unit: 'm' },
  { code: 'CHISEL', prefix: 'CH', name: '重錘／抓斗', en: 'Chisel / Grab', unit: 'm' },
];

export const DRILL_STATUSES = ['運作中', '在倉待命', '翻新維修', '報廢'];

export const TOOL_CATEGORIES = [
  { code: 'MAN_CAGE', prefix: 'MC', name: '吊人籠', en: 'Man Basket', needsCert: true },
  { code: 'GAS_CAGE', prefix: 'GC', name: '風煤籠', en: 'Gas Cylinder Cage', needsCert: true },
  { code: 'WATER_TANK', prefix: 'WT', name: '水缸／泥漿缸', en: 'Water / Slurry Tank', needsCert: false },
  { code: 'MATERIAL_CAGE', prefix: 'CG', name: '吊料籠／吊斗', en: 'Material Cage / Skip', needsCert: true },
  { code: 'LIFTING_GEAR', prefix: 'LG', name: '吊運索具／威也', en: 'Lifting Slings & Gear', needsCert: true },
  { code: 'SITE_EQUIP', prefix: 'EQ', name: '地盤附屬設施', en: 'Site Ancillary', needsCert: false },
];

export const TOOL_STATUSES = ['地盤使用中', '在倉待命', '待檢驗／維修', '報廢'];

export const TRANSFER_STATUSES = [
  { code: 'pending', label: '待審批', step: 1 },
  { code: 'approved', label: '已批核 · 待出車', step: 2 },
  { code: 'in_transit', label: '運送調遷中', step: 3 },
  { code: 'completed', label: '已送達簽收', step: 4 },
  { code: 'rejected', label: '已駁回', step: 0 },
];
