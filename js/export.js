import { CERT_FORMS } from './catalog.js';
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
