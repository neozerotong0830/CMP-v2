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
    code: 'CC',
    name: '履帶式吊機',
    en: 'Crawler Crane',
    short: '吊機',
    mountsEngine: true,
    fields: [
      { key: 'jibLengthM', label: '主臂長度', unit: 'm' },
      { key: 'flyJibM', label: '副臂長度', unit: 'm' },
      { key: 'counterweightT', label: '配重', unit: 't' },
      { key: 'swlT', label: '安全操作負荷', unit: 't' },
    ],
  },
  {
    code: 'RCD',
    name: '反循環系統鑽機',
    en: 'Reverse Circulation Drill',
    short: '反循環',
    fields: [
      { key: 'maxDiameterMm', label: '最大鑽徑', unit: 'mm' },
      { key: 'maxDepthM', label: '最大深度', unit: 'm' },
    ],
  },
  {
    code: 'BG',
    name: '旋挖鑽機',
    en: 'Rotary Piling Rig',
    short: '旋挖機',
    mountsEngine: true,
    fields: [
      { key: 'torqueKnm', label: '最大扭矩', unit: 'kN·m' },
      { key: 'maxDiameterMm', label: '最大樁徑', unit: 'mm' },
      { key: 'maxDepthM', label: '最大鑽深', unit: 'm' },
    ],
  },
  {
    code: 'OS',
    name: '磨樁機',
    en: 'Oscillator',
    short: '磨樁',
    fields: [
      { key: 'casingDiameterMm', label: '套管直徑', unit: 'mm' },
      { key: 'torqueKnm', label: '扭矩', unit: 'kN·m' },
    ],
  },
  {
    code: 'RC',
    name: '全迴轉搓管機',
    en: 'Casing Rotator',
    short: '搓管機',
    fields: [
      { key: 'casingDiameterMm', label: '最大套管徑', unit: 'mm' },
      { key: 'extractionKn', label: '拔管力', unit: 'kN' },
    ],
  },
  {
    code: 'SD',
    name: '探土機',
    en: 'Soil Drill',
    short: '探土',
    fields: [
      { key: 'maxDepthM', label: '最大鑽探深度', unit: 'm' },
      { key: 'mastHeightM', label: '桅杆高度', unit: 'm' },
    ],
  },
  {
    code: 'EX',
    name: '液壓挖掘機',
    en: 'Hydraulic Excavator',
    short: '挖機',
    mountsEngine: true,
    fields: [
      { key: 'bucketM3', label: '鏟斗容量', unit: 'm³' },
      { key: 'operatingWeightT', label: '整機重量', unit: 't' },
    ],
  },
  {
    code: 'TD',
    name: '炮機',
    en: 'Hydraulic Breaker',
    short: '炮機',
    mountsEngine: true,
    fields: [
      { key: 'chiselKg', label: '錘頭重量', unit: 'kg' },
      { key: 'impactJ', label: '衝擊能量', unit: 'J' },
    ],
  },
  {
    code: 'AC',
    name: '高壓風機',
    en: 'Air Compressor',
    short: '風機',
    mountsEngine: true,
    fields: [
      { key: 'airflow', label: '出風量', unit: 'm³/min' },
      { key: 'pressureKpa', label: '風壓', unit: 'kPa' },
    ],
  },
  {
    code: 'GEN',
    name: '柴油發電機組',
    en: 'Diesel Generator',
    short: '發電機',
    mountsEngine: true,
    fields: [
      { key: 'primeKva', label: '額定容量', unit: 'kVA' },
      { key: 'voltageV', label: '輸出電壓', unit: 'V' },
    ],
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

export const STATUSES = ['在場', '維修中', '調遷', '停用'];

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
