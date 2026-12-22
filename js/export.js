import { CERT_FORMS, DRILL_CATEGORIES, TOOL_CATEGORIES, TRANSFER_STATUSES } from './catalog.js';
import { meterPunch } from './engines.js';
import { certTiming, fmtMinutes, repairTotals, today } from './format.js';
import { exportReferencedMedia, putMediaEntries } from './idb.js';
import { staffIdsOf } from './store.js';

function csvCell(value) {
  const text = String(value ?? '').replace(/\r?\n/g, ' ');
  if (/[",\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function buildCsv(headers, rows) {
  const lines = [headers.map(csvCell).join(',')];
  for (const row of rows) lines.push(row.map(csvCell).join(','));
  return `\uFEFF${lines.join('\r\n')}`;
}

function triggerDownload(filename, blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function downloadJsonBackup(state) {
  const payload = {
    schema: 'ckw-mech-backup-v1',
    exportedAt: new Date().toISOString(),
    state,
    media: exportReferencedMedia(state),
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
  triggerDownload(`ckw-mech-backup-${today()}.json`, blob);
}

export async function parseAndRestoreBackup(file) {
  const raw = await file.text();
  const parsed = JSON.parse(raw);
  const nextState = parsed?.schema === 'ckw-mech-backup-v1' && parsed.state ? parsed.state : parsed;
  if (!nextState || !Array.isArray(nextState.machines) || !Array.isArray(nextState.people)) {
    throw new Error('INVALID_BACKUP_SCHEMA');
  }
  if (parsed?.media && typeof parsed.media === 'object') {
    await putMediaEntries(parsed.media);
  }
  return nextState;
}

export function exportMachinesCsv(state) {
  const typeMap = new Map((state.machineTypes || []).map((t) => [t.code, t.name]));
  const headers = [
    '機械編號',
    '種類代號',
    '種類名稱',
    '所屬公司',
    '工程類別',
    '製造商',
    '型號',
    '序列號',
    '出廠年份',
    '所在地盤',
    '狀態',
    '累計機鐘(小時)',
    '掛載引擎',
    '到期或過期證書數',
  ];
  const rows = (state.machines || [])
    .slice()
    .sort((a, b) => a.code.localeCompare(b.code))
    .map((m) => {
      const engine = (state.engines || []).find((e) => e.mountedMachineId === m.id);
      const dueCount = (state.certificates || []).filter(
        (c) => c.machineId === m.id && ['due', 'expired'].includes(certTiming(c).state),
      ).length;
      return [
        m.code,
        m.type,
        typeMap.get(m.type) || m.type,
        m.company,
        m.discipline,
        m.manufacturer,
        m.model,
        m.serial,
        m.yearMade,
        m.site,
        m.status,
        m.hours,
        engine?.code || '—',
        dueCount,
      ];
    });
  triggerDownload(`machines-${today()}.csv`, new Blob([buildCsv(headers, rows)], { type: 'text/csv;charset=utf-8' }));
}

export function exportRepairsCsv(state) {
  const peopleMap = new Map((state.people || []).map((p) => [p.id, p.name]));
  const machineMap = new Map((state.machines || []).map((m) => [m.id, m.code]));
  const engineMap = new Map((state.engines || []).map((e) => [e.id, e.code]));
  const headers = [
    '工單編號',
    '狀態',
    '設備類別',
    '設備編號',
    '開立日期',
    '完成日期',
    '出勤次數',
    '正班時數',
    '加班時數',
    '合計時數',
    '最近地點',
    '參與人員',
    '維修類型',
    '故障與處理摘要',
    '更換零件',
  ];
  const rows = (state.repairs || [])
    .filter((r) => r.status !== 'draft')
    .slice()
    .sort((a, b) => b.number.localeCompare(a.number))
    .map((r) => {
      const totals = repairTotals(r);
      const code = r.assetKind === 'engine' ? engineMap.get(r.engineId) || '引擎' : machineMap.get(r.machineId) || '—';
      const staff = [
        ...new Set(
          (r.sessions || [])
            .flatMap((s) => staffIdsOf(s))
            .map((id) => peopleMap.get(id))
            .filter(Boolean),
        ),
      ].join('、');
      const types = [...new Set((r.sessions || []).map((s) => s.type).filter(Boolean))].join(' / ');
      const lastLoc = r.sessions?.at(-1)?.location || '';
      const summary = (r.sessions || [])
        .map((s) => [s.fault, s.process].filter(Boolean).join('：'))
        .join(' ｜ ');
      const parts = (r.sessions || [])
        .flatMap((s) => s.parts || [])
        .filter((p) => p.name)
        .map((p) => `${p.name}x${p.qty || 1}${p.partNo ? `(${p.partNo})` : ''}`)
        .join('、');
      return [
        r.number,
        r.status === 'open' ? '進行中' : '已完成',
        r.assetKind === 'engine' ? '引擎' : '機械',
        code,
        r.openedOn,
        r.closedOn || '—',
        r.sessions?.length || 0,
        fmtMinutes(totals.regular),
        fmtMinutes(totals.ot),
        fmtMinutes(totals.total),
        lastLoc,
        staff,
        types,
        summary,
        parts || '無',
      ];
    });
  triggerDownload(`repairs-${today()}.csv`, new Blob([buildCsv(headers, rows)], { type: 'text/csv;charset=utf-8' }));
}

export function exportHoursCsv(state) {
  const engineMap = new Map((state.engines || []).map((e) => [e.id, e.code]));
  const headers = ['打卡日期', '機械編號', '上次錶面讀數', '本次讀數', '換新錶', '本次運行時數', '最新累計機鐘', '同步引擎'];
  const rows = (state.hourLogs || [])
    .slice()
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))
    .map((h) => [
      h.date,
      h.machineCode,
      h.previous,
      h.reading,
      h.replaced ? '是' : '否',
      h.runHours,
      h.cumulative,
      engineMap.get(h.engineId) || '—',
    ]);
  triggerDownload(`machine-hours-${today()}.csv`, new Blob([buildCsv(headers, rows)], { type: 'text/csv;charset=utf-8' }));
}

export function exportCertsCsv(state) {
  const machineMap = new Map((state.machines || []).map((m) => [m.id, m]));
  const headers = ['分類', '表格代號', '證書名稱', '機械編號', '所屬公司', '所在地盤', '證書編號', '簽發日期', '到期日期', '剩餘日數', '狀態'];
  const rows = (state.certificates || [])
    .slice()
    .sort((a, b) => String(a.expiresOn || '9999').localeCompare(String(b.expiresOn || '9999')))
    .map((c) => {
      const form = CERT_FORMS.find((f) => f.code === c.form);
      const m = machineMap.get(c.machineId);
      const t = certTiming(c);
      const statusLabel =
        t.state === 'expired' ? '已過期' : t.state === 'due' ? '即將到期' : t.state === 'none' ? '無到期日' : '有效';
      return [
        form?.group === 'env' ? '環保證書' : '法定證書',
        form?.name || c.form,
        form?.full || '',
        m?.code || '—',
        m?.company || '—',
        m?.site || '—',
        c.number,
        c.issuedOn,
        c.expiresOn || '—',
        t.days == null ? '—' : t.days,
        statusLabel,
      ];
    });
  triggerDownload(`certificates-${today()}.csv`, new Blob([buildCsv(headers, rows)], { type: 'text/csv;charset=utf-8' }));
}

export function parseCsv(text) {
  const clean = String(text || '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"' && clean[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && clean[i + 1] === '\n') i += 1;
      row.push(cell.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some((c) => c !== '')) rows.push(row);
  return rows;
}

export function previewHoursCsvImport(state, csvText, defaultDate = today()) {
  const grid = parseCsv(csvText);
  if (grid.length < 2) throw new Error('EMPTY_CSV');
  const header = grid[0].map((h) => h.toLowerCase());
  const findCol = (patterns) => header.findIndex((h) => patterns.some((p) => h.includes(p)));
  const codeIdx = findCol(['機械編號', '機號', '編號', 'code']);
  const readIdx = findCol(['本次讀數', '最新讀數', '讀數', '機鐘', 'reading', 'hours']);
  const dateIdx = findCol(['打卡日期', '日期', 'date']);
  if (codeIdx < 0 || readIdx < 0) throw new Error('MISSING_COLUMNS');

  const byCode = new Map((state.machines || []).map((m) => [String(m.code).toUpperCase(), m]));
  const seen = new Set();
  const rows = [];
  let readyCount = 0;
  let skipCount = 0;
  let missingCount = 0;

  for (let i = 1; i < grid.length; i += 1) {
    const cols = grid[i];
    const rawCode = String(cols[codeIdx] || '').trim().toUpperCase();
    const rawReading = String(cols[readIdx] || '').replace(/,/g, '').trim();
    const rawDate = dateIdx >= 0 && cols[dateIdx] ? String(cols[dateIdx]).trim().replace(/\//g, '-') : defaultDate;
    if (!rawCode) continue;
    const machine = byCode.get(rawCode);
    if (!machine) {
      missingCount += 1;
      rows.push({ code: rawCode, date: rawDate, reading: rawReading, status: 'missing', note: '找不到此機械編號' });
      continue;
    }
    if (seen.has(machine.id)) {
      skipCount += 1;
      rows.push({ code: machine.code, machineId: machine.id, date: rawDate, reading: rawReading, status: 'skip', note: '檔案內重複機號' });
      continue;
    }
    if (rawReading === '') {
      skipCount += 1;
      rows.push({ code: machine.code, machineId: machine.id, date: rawDate, reading: '', status: 'skip', note: '讀數空白' });
      continue;
    }
    const face = machine.meter == null || machine.meter === '' ? Number(machine.hours) || 0 : Number(machine.meter) || 0;
    const punch = meterPunch(face, machine.hours, rawReading);
    if (!punch || punch.run <= 0) {
      skipCount += 1;
      rows.push({
        code: machine.code,
        machineId: machine.id,
        date: rawDate,
        previous: face,
        reading: rawReading,
        status: 'skip',
        note: '讀數未增加或無效',
      });
      continue;
    }
    seen.add(machine.id);
    readyCount += 1;
    rows.push({
      code: machine.code,
      machineId: machine.id,
      date: /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : defaultDate,
      previous: face,
      reading: punch.reading,
      run: punch.run,
      cumulative: punch.cumulative,
      replaced: punch.replaced,
      status: 'ready',
      note: punch.replaced ? '換新錶自動累計' : `+${punch.run} h`,
    });
  }
  return { rows, readyCount, skipCount, missingCount };
}

export function applyHoursCsvImport(state, preview, newIdFn, trailRowFn) {
  if (!Array.isArray(state.hourLogs)) state.hourLogs = [];
  if (!Array.isArray(state.engineTrail)) state.engineTrail = [];
  const machineMap = new Map((state.machines || []).map((m) => [m.id, m]));
  let applied = 0;
  for (const row of preview?.rows || []) {
    if (row.status !== 'ready') continue;
    const machine = machineMap.get(row.machineId);
    if (!machine) continue;
    machine.hours = row.cumulative;
    machine.meter = row.reading;
    const engine = (state.engines || []).find((e) => e.mountedMachineId === machine.id);
    if (engine) {
      engine.hours = (Number(engine.hours) || 0) + row.run;
      if (trailRowFn) state.engineTrail.push(trailRowFn('hours', engine, machine, row.run));
    }
    state.hourLogs.push({
      id: newIdFn('h-'),
      date: row.date,
      machineId: machine.id,
      machineCode: machine.code,
      previous: row.previous,
      reading: row.reading,
      replaced: Boolean(row.replaced),
      runHours: row.run,
      cumulative: row.cumulative,
      engineId: engine?.id || '',
    });
    applied += 1;
  }
  return applied;
}

export function downloadHoursImportTemplate(state) {
  const sample = (state.machines || [])
    .filter((m) => m.status !== '停用' && Number(m.hours) > 0)
    .slice(0, 10)
    .map((m) => [today(), m.code, Number(m.hours) + 24]);
  const headers = ['打卡日期', '機械編號', '本次讀數'];
  triggerDownload(`hours-import-template-${today()}.csv`, new Blob([buildCsv(headers, sample)], { type: 'text/csv;charset=utf-8' }));
}

export function exportDrillsCsv(state) {
  const catMap = new Map(DRILL_CATEGORIES.map((c) => [c.code, c.name]));
  const machineMap = new Map((state.machines || []).map((m) => [m.id, m.code]));
  const headers = ['鑽具編號', '類別', '名稱', '所屬公司', '工程類別', '尺寸規格', '序列號', '所在地盤', '配對鑽機', '狀態', '累計進尺(m)', '壽命上限(m)', '損耗率(%)', '備註'];
  const rows = (state.drills || [])
    .slice()
    .sort((a, b) => a.code.localeCompare(b.code))
    .map((d) => {
      const pct = d.maxMeters ? Math.round((Number(d.wearMeters || 0) / Number(d.maxMeters)) * 100) : 0;
      return [
        d.code,
        catMap.get(d.category) || d.category,
        d.name,
        d.company,
        d.discipline,
        d.spec,
        d.serial,
        d.site,
        machineMap.get(d.mountedMachineId) || '—',
        d.status,
        d.wearMeters ?? 0,
        d.maxMeters ?? 0,
        `${pct}%`,
        d.note || '',
      ];
    });
  triggerDownload(`drills-${today()}.csv`, new Blob([buildCsv(headers, rows)], { type: 'text/csv;charset=utf-8' }));
}

export function exportSiteToolsCsv(state) {
  const catMap = new Map(TOOL_CATEGORIES.map((c) => [c.code, c.name]));
  const peopleMap = new Map((state.people || []).map((p) => [p.id, p.name]));
  const headers = ['工具編號', '類別', '名稱', '所屬公司', '工程類別', '規格尺寸', 'SWL / 容量', '檢驗證書編號', '檢驗到期日', '所在地盤', '領用責任人', '狀態', '備註'];
  const rows = (state.siteTools || [])
    .slice()
    .sort((a, b) => a.code.localeCompare(b.code))
    .map((t) => [
      t.code,
      catMap.get(t.category) || t.category,
      t.name,
      t.company,
      t.discipline,
      t.spec,
      t.swl || '—',
      t.certNo || '免檢',
      t.certExpiresOn || '—',
      t.site,
      peopleMap.get(t.custodianId) || '—',
      t.status,
      t.note || '',
    ]);
  triggerDownload(`site-tools-${today()}.csv`, new Blob([buildCsv(headers, rows)], { type: 'text/csv;charset=utf-8' }));
}

export function exportTransfersCsv(state) {
  const peopleMap = new Map((state.people || []).map((p) => [p.id, p.name]));
  const stMap = new Map(TRANSFER_STATUSES.map((s) => [s.code, s.label]));
  const headers = ['調動單號', '狀態', '設備類別', '設備編號', '設備名稱', '調出起點', '目標地盤', '預計日期', '申請人', '審批人', '申請原因', '運輸/審批備註', '建立時間'];
  const rows = (state.transfers || [])
    .slice()
    .sort((a, b) => String(b.number).localeCompare(String(a.number)))
    .map((t) => [
      t.number,
      stMap.get(t.status) || t.status,
      t.assetKind === 'drill' ? '鑽具' : t.assetKind === 'tool' ? '地盤工具' : '機械',
      t.assetCode,
      t.assetName,
      t.fromSite,
      t.toSite,
      t.requestedDate,
      peopleMap.get(t.requesterId) || '—',
      peopleMap.get(t.approverId) || '—',
      t.reason || '',
      t.transportNote || '',
      t.createdAt || '',
    ]);
  triggerDownload(`transfers-${today()}.csv`, new Blob([buildCsv(headers, rows)], { type: 'text/csv;charset=utf-8' }));
}
