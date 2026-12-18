/**
 * CKW Machinery Limited Organization Chart (Updated Date: 2026/12/7).
 * Total counted headcount: 51 (+ 2 shaded "不計算人數分佈": 陳江華, 許蘊盈 = 53 entries).
 */
export const STAFF_2026 = [
  // ==================== Top Management & Engineering ====================
  { id: 'p-chan-kw', name: '陳江華', title: 'Assistant General Manager (Site Operation)', role: 'manager', phone: '', company: '', reportsTo: '', division: 'Executive', unit: 'Management', group: 'Management', excluded: true },
  { id: 'p-ng-wy', name: '吳永賢', title: 'Chief Plant Supervisor', role: 'manager', phone: '', company: '', reportsTo: 'p-chan-kw', division: 'Management', unit: 'Plant Supervision', group: 'Management (Engineer, Supervisor & Admin)' },
  { id: 'p-chan-ch', name: '陳振軒', title: 'Assistant Plant Supervisor', role: 'manager', phone: '', company: '', reportsTo: 'p-ng-wy', division: 'Management', unit: 'Plant Supervision', group: 'Management (Engineer, Supervisor & Admin)' },
  { id: 'p-cheung-yw', name: '張裕榮', title: 'Chief Mechanical Engineer', role: 'manager', phone: '', company: '', reportsTo: 'p-chan-kw', division: 'Management', unit: 'Mechanical Engineering', group: 'Management (Engineer, Supervisor & Admin)' },
  { id: 'p-lam-yy', name: '林源耀', title: 'Chief Mechanical Engineer', role: 'manager', phone: '', company: '', reportsTo: 'p-cheung-yw', division: 'Management', unit: 'Mechanical Engineering', group: 'Management (Engineer, Supervisor & Admin)' },
  { id: 'p-chan-ht', name: '陳浩東', title: 'Senior Mechanical Engineer', role: 'manager', phone: '', company: '', reportsTo: 'p-lam-yy', division: 'Management', unit: 'Mechanical Engineering', group: 'Management (Engineer, Supervisor & Admin)' },
  { id: 'p-lau-mh', name: '劉銘鴻', title: 'Assistant Mechanical Engineer', role: 'manager', phone: '', company: '', reportsTo: 'p-chan-ht', division: 'Management', unit: 'Mechanical Engineering', group: 'Management (Engineer, Supervisor & Admin)' },

  // ==================== Depot Operation: Lifting ====================
  { id: 'p-pang-kh', name: '彭金開', title: 'Rigger', role: 'workshop', phone: '', company: '建榮', reportsTo: 'p-ng-wy', division: 'Depot Operation', unit: 'Lifting', group: 'Rigger (Lifting)' },
  { id: 'p-kam-ch', name: '甘志雄', title: 'Crane Operator', role: 'workshop', phone: '', company: '建榮', reportsTo: 'p-ng-wy', division: 'Depot Operation', unit: 'Lifting', group: 'Crane Operator' },
  { id: 'p-ip-kh', name: '葉嘉豪', title: 'Crane Operator', role: 'workshop', phone: '', company: '建榮', reportsTo: 'p-ng-wy', division: 'Depot Operation', unit: 'Lifting', group: 'Crane Operator' },

  // ==================== Depot Operation: Administration ====================
  { id: 'p-pang-wh', name: '彭詠霞', title: 'Senior Depot Officer', role: 'logistics', phone: '', company: '', reportsTo: 'p-ng-wy', division: 'Depot Operation', unit: 'Administration', group: 'Management (Engineer, Supervisor & Admin)' },
  { id: 'p-chan-hy', name: '陳巧兒', title: 'Depot Officer', role: 'logistics', phone: '', company: '', reportsTo: 'p-pang-wh', division: 'Depot Operation', unit: 'Administration', group: 'Management (Engineer, Supervisor & Admin)' },
  { id: 'p-hui-wy', name: '許蘊盈', title: 'Part-time Administration Assistant', role: 'logistics', phone: '', company: '', reportsTo: 'p-chan-hy', division: 'Depot Operation', unit: 'Administration', group: 'Administration', excluded: true },

  // ==================== Depot Operation: DTH ====================
  { id: 'p-chow-cl', name: '周志龍', title: 'Foreman (DT)', role: 'workshop', phone: '', company: '鑽達', reportsTo: 'p-ng-wy', division: 'Depot Operation', unit: 'DTH', group: 'Foreman (DT)' },
  { id: 'p-wong-wc', name: '黃惠祥', title: 'Rigger', role: 'workshop', phone: '', company: '鑽達', reportsTo: 'p-chow-cl', division: 'Depot Operation', unit: 'DTH', group: 'Rigger (Lifting)' },

  // ==================== Depot Operation: SI ====================
  { id: 'p-lin-cy', name: '連松源', title: 'Assistant Depot Supervisor', role: 'logistics', phone: '', company: '鑽達', reportsTo: 'p-ng-wy', division: 'Depot Operation', unit: 'SI', group: 'Assistant Depot Supervisor' },
  { id: 'p-sin-cw', name: '冼志華', title: 'D.A', role: 'logistics', phone: '', company: '鑽達', reportsTo: 'p-lin-cy', division: 'Depot Operation', unit: 'SI', group: 'D.A' },
  { id: 'p-li-wc', name: '李永志', title: 'D.A', role: 'logistics', phone: '', company: '鑽達', reportsTo: 'p-lin-cy', division: 'Depot Operation', unit: 'SI', group: 'D.A' },
  { id: 'p-wong-hy', name: '王浩然', title: 'D.A', role: 'logistics', phone: '', company: '鑽達', reportsTo: 'p-lin-cy', division: 'Depot Operation', unit: 'SI', group: 'D.A' },
  { id: 'p-lau-ch', name: '劉澤雄', title: 'D.A', role: 'logistics', phone: '', company: '鑽達', reportsTo: 'p-lin-cy', division: 'Depot Operation', unit: 'SI', group: 'D.A' },
  { id: 'p-wong-sh', name: '王兆恒', title: 'Driver', role: 'logistics', phone: '', company: '鑽達', reportsTo: 'p-lin-cy', division: 'Depot Operation', unit: 'SI', group: 'Driver' },

  // ==================== Depot Operation: BP工具維修部 ====================
  { id: 'p-chan-sf', name: '陳少鋒', title: 'Senior Fitter Foreman', role: 'workshop', phone: '', company: '建榮', reportsTo: 'p-ng-wy', division: 'Depot Operation', unit: 'BP工具維修部', group: 'Fitter & Foreman (Depot)' },
  { id: 'p-to-kl', name: '杜錦龍', title: 'Welder (BP Repair)', role: 'tech', phone: '', company: '建榮', reportsTo: 'p-chan-sf', division: 'Depot Operation', unit: 'BP工具維修部', group: 'Welder (BP Repair)' },
  { id: 'p-chan-kc', name: '陳乾聰', title: 'Welder (BP Repair)', role: 'tech', phone: '', company: '建榮', reportsTo: 'p-chan-sf', division: 'Depot Operation', unit: 'BP工具維修部', group: 'Welder (BP Repair)' },
  { id: 'p-tang-tc', name: '鄧子聰', title: 'Welder (BP Repair)', role: 'tech', phone: '', company: '建榮', reportsTo: 'p-chan-sf', division: 'Depot Operation', unit: 'BP工具維修部', group: 'Welder (BP Repair)' },
  { id: 'p-chan-cc', name: '陳志祥', title: 'Welder (SI Repair)', role: 'tech', phone: '', company: '鑽達', reportsTo: 'p-chan-sf', division: 'Depot Operation', unit: 'BP工具維修部', group: 'Welder (SI Repair)' },
  { id: 'p-poon-wc', name: '潘永程', title: 'Rigger (BP Repair)', role: 'tech', phone: '', company: '建榮', reportsTo: 'p-chan-sf', division: 'Depot Operation', unit: 'BP工具維修部', group: 'Rigger (BP Repair) & Labour' },
  { id: 'p-wu-ks', name: '胡建誠', title: 'Rigger (BP Repair)', role: 'tech', phone: '', company: '建榮', reportsTo: 'p-chan-sf', division: 'Depot Operation', unit: 'BP工具維修部', group: 'Rigger (BP Repair) & Labour' },
  { id: 'p-kwan-wh', name: '關詠豪', title: 'Rigger (BP Repair)', role: 'tech', phone: '', company: '建榮', reportsTo: 'p-chan-sf', division: 'Depot Operation', unit: 'BP工具維修部', group: 'Rigger (BP Repair) & Labour' },
  { id: 'p-chan-th', name: '陳翠紅', title: 'Labour', role: 'workshop', phone: '', company: '建榮', reportsTo: 'p-chan-sf', division: 'Depot Operation', unit: 'BP工具維修部', group: 'Rigger (BP Repair) & Labour' },

  // ==================== Depot Operation: BorePile / DTH Plant ====================
  { id: 'p-chan-yl', name: '陳爾樂', title: 'Senior Fitter Foreman', role: 'workshop', phone: '', company: '建榮', reportsTo: 'p-ng-wy', division: 'Depot Operation', unit: 'BorePile / DTH Plant', group: 'Fitter & Foreman (Depot)' },
  { id: 'p-li-hl', name: '李軒麟', title: 'Fitter Foreman', role: 'workshop', phone: '', company: '建榮', reportsTo: 'p-chan-yl', division: 'Depot Operation', unit: 'BorePile / DTH Plant', group: 'Fitter & Foreman (Depot)' },
  { id: 'p-chan-cm', name: '陳俊文', title: 'Senior Fitter', role: 'tech', phone: '', company: '建榮', reportsTo: 'p-li-hl', division: 'Depot Operation', unit: 'BorePile / DTH Plant', group: 'Fitter & Foreman (Depot)' },
  { id: 'p-ho-sw', name: '何兆華', title: 'Fitter', role: 'tech', phone: '', company: '建榮', reportsTo: 'p-li-hl', division: 'Depot Operation', unit: 'BorePile / DTH Plant', group: 'Fitter & Foreman (Depot)' },
  { id: 'p-li-hk', name: '李康勤', title: 'Fitter', role: 'tech', phone: '', company: '建榮', reportsTo: 'p-li-hl', division: 'Depot Operation', unit: 'BorePile / DTH Plant', group: 'Fitter & Foreman (Depot)' },
  { id: 'p-wu-cw', name: '胡俊榮', title: 'Fitter', role: 'tech', phone: '', company: '建榮', reportsTo: 'p-li-hl', division: 'Depot Operation', unit: 'BorePile / DTH Plant', group: 'Fitter & Foreman (Depot)' },

  // ==================== Depot Operation: SI Plant ====================
  { id: 'p-chung-kf', name: '鍾景輝', title: 'Senior Fitter Foreman', role: 'workshop', phone: '', company: '鑽達', reportsTo: 'p-ng-wy', division: 'Depot Operation', unit: 'SI Plant', group: 'Fitter & Foreman (Depot)' },
  { id: 'p-shum-hc', name: '沈濠泉', title: 'Fitter', role: 'tech', phone: '', company: '鑽達', reportsTo: 'p-chung-kf', division: 'Depot Operation', unit: 'SI Plant', group: 'Fitter & Foreman (Depot)' },
  { id: 'p-chung-wh', name: '鍾偉雄', title: 'Fitter', role: 'tech', phone: '', company: '鑽達', reportsTo: 'p-chung-kf', division: 'Depot Operation', unit: 'SI Plant', group: 'Fitter & Foreman (Depot)' },

  // ==================== Site Operation: Head ====================
  { id: 'p-chung-kh', name: '鍾加慶', title: 'Assistant Plant Superintendent', role: 'site', phone: '', company: '', reportsTo: 'p-chan-kw', division: 'Site Operation', unit: 'Site Supervision', group: 'Fitter & Foreman (Site)' },

  // ==================== Electrical (Depot / SI & Site) ====================
  { id: 'p-lo-yy', name: '盧游英', title: 'Assistant Electrician Foreman', role: 'site', phone: '', company: '', reportsTo: 'p-chung-kh', division: 'Site Operation', unit: 'Electrical', group: 'Electrician' },
  { id: 'p-leung-kl', name: '梁金龍', title: 'Electrician (Depot / SI)', role: 'tech', phone: '', company: '鑽達', reportsTo: 'p-lo-yy', division: 'Site Operation', unit: 'Electrical', group: 'Electrician' },
  { id: 'p-law-sh', name: '羅新雄', title: 'Electrician', role: 'tech', phone: '', company: '建榮', reportsTo: 'p-lo-yy', division: 'Site Operation', unit: 'Electrical', group: 'Electrician' },
  { id: 'p-chung-kp', name: '鍾景配', title: 'Electrician', role: 'tech', phone: '', company: '建榮', reportsTo: 'p-lo-yy', division: 'Site Operation', unit: 'Electrical', group: 'Electrician' },
  { id: 'p-leung-cb', name: '梁楚濱', title: 'Electrician', role: 'tech', phone: '', company: '建榮', reportsTo: 'p-lo-yy', division: 'Site Operation', unit: 'Electrical', group: 'Electrician' },
  { id: 'p-cheung-sw', name: '張訊威', title: 'Electrician', role: 'tech', phone: '', company: '建榮', reportsTo: 'p-lo-yy', division: 'Site Operation', unit: 'Electrical', group: 'Electrician' },

  // ==================== Site Operation: Plant ====================
  { id: 'p-lai-cf', name: '賴志輝', title: 'Fitter Foreman', role: 'site', phone: '', company: '建榮', reportsTo: 'p-chung-kh', division: 'Site Operation', unit: 'Plant', group: 'Fitter & Foreman (Site)' },
  { id: 'p-chan-hc', name: '陳漢釗', title: 'Fitter Foreman', role: 'site', phone: '', company: '建榮', reportsTo: 'p-chung-kh', division: 'Site Operation', unit: 'Plant', group: 'Fitter & Foreman (Site)' },
  { id: 'p-li-cs', name: '李進城', title: 'Fitter Foreman', role: 'site', phone: '', company: '建榮', reportsTo: 'p-chung-kh', division: 'Site Operation', unit: 'Plant', group: 'Fitter & Foreman (Site)' },
  { id: 'p-tang-ch', name: '鄧志雄', title: 'Senior Fitter', role: 'tech', phone: '', company: '建榮', reportsTo: 'p-lai-cf', division: 'Site Operation', unit: 'Plant', group: 'Fitter & Foreman (Site)' },
  { id: 'p-siu-cy', name: '蕭振宇', title: 'Senior Fitter', role: 'tech', phone: '', company: '建榮', reportsTo: 'p-lai-cf', division: 'Site Operation', unit: 'Plant', group: 'Fitter & Foreman (Site)' },
  { id: 'p-so-kc', name: '蘇家財', title: 'Fitter', role: 'tech', phone: '', company: '建榮', reportsTo: 'p-chan-hc', division: 'Site Operation', unit: 'Plant', group: 'Fitter & Foreman (Site)' },
  { id: 'p-hui-tw', name: '許大偉', title: 'Fitter', role: 'tech', phone: '', company: '建榮', reportsTo: 'p-li-cs', division: 'Site Operation', unit: 'Plant', group: 'Fitter & Foreman (Site)' },
];
