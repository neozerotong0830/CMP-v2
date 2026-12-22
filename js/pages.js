import {
  CERT_FORMS,
  COMPANIES,
  DISCIPLINES,
  DOC_KINDS,
  DRILL_CATEGORIES,
  DRILL_STATUSES,
  REPAIR_TYPES,
  ROLES,
  SITE_PRESETS,
  STATUSES,
  TOOL_CATEGORIES,
  TOOL_STATUSES,
  TRANSFER_STATUSES,
} from './catalog.js';
import {
  engineIsRepairing,
  engineServiceInfo,
  engineStatusCode,
  engineStatusText,
  machinePmInfo,
  meterPunch,
  PM_TIERS,
} from './engines.js';
import {
  certTiming,
  esc,
  fmtDate,
  fmtMinutes,
  repairTotals,
  splitShift,
  today,
} from './format.js';
import { resolveMedia, storageStats } from './idb.js';
import { filteredMapMachines, getMapMode, groupMachinesBySite } from './map.js';
import {
  getState,
  localBytesUsed,
  machineById,
  nextDrillCode,
  nextEngineCode,
  nextMachineCode,
  nextToolCode,
  personById,
  staffIdsOf,
} from './store.js';

const STEPS = ['類型', '設備', '紀錄'];

function typeOf(code, state = getState()) {
  return (state?.machineTypes || []).find((item) => item.code === code) || null;
}

export function fleetDial(state, company = '') {
  const types = state.machineTypes?.length ? state.machineTypes : [{ code: '—', short: '—', name: '沒有種類' }];
  const scopedMachines = company
    ? state.machines.filter((item) => item.company === company)
    : state.machines;
  const scopedIds = new Set(scopedMachines.map((m) => m.id));
  const tail = company ? `?company=${encodeURIComponent(company)}` : '';
  const sections = types
    .map((type) => {
      const rows = scopedMachines.filter((item) => item.type === type.code);
      return {
        zh: type.short,
        en: type.code,
        href: `#/machines/type/${type.code}${tail}`,
        big: rows.length,
        unit: '台',
        sub: type.name,
        alert: rows.some((item) => item.status === '維修中'),
      };
    })
    .filter((sec) => !company || sec.big > 0)
    .sort((a, b) => b.big - a.big)
    .slice(0, 12);
  const repairing = scopedMachines.filter((item) => item.status === '維修中').length;
  const scopedCerts = company
    ? (state.certificates || []).filter((c) => scopedIds.has(c.machineId))
    : state.certificates || [];
  const due = dueCertificates(state).filter(({ cert }) => !company || scopedIds.has(cert.machineId)).length;
  return {
    idle: {
      label: company ? `${company} · 在冊機械` : '全機隊在冊',
      big: scopedMachines.length,
      unit: '台',
      sub: `TELEMETRY · ${fmtDate(today())}`,
    },
    gauges: [
      { label: '維修中', share: scopedMachines.length ? repairing / scopedMachines.length : 0 },
      { label: '證書預警', share: scopedCerts.length ? due / scopedCerts.length : 0 },
    ],
    sections: sections.length
      ? sections
      : [{ zh: '無設備', en: 'NONE', href: '#/machines', big: 0, unit: '台', sub: '此公司暫無機械', alert: false }],
  };
}

export function dueCertificates(state) {
  return (state.certificates || [])
    .map((cert) => ({ cert, timing: certTiming(cert) }))
    .filter((item) => item.timing.state === 'due' || item.timing.state === 'expired')
    .sort((a, b) => a.timing.days - b.timing.days);
}

export function dueMachinePm(state) {
  const rank = { D: 4, C: 3, B: 2, A: 1 };
  const rows = [];
  for (const machine of state.machines || []) {
    const pm = machinePmInfo(machine);
    if (!pm || (!pm.overdue && !pm.dueSoon)) continue;
    rows.push({ machine, pm });
  }
  return rows.sort((a, b) => {
    if (a.pm.overdue !== b.pm.overdue) return a.pm.overdue ? -1 : 1;
    if (rank[b.pm.tier.code] !== rank[a.pm.tier.code]) return rank[b.pm.tier.code] - rank[a.pm.tier.code];
    return a.pm.remaining - b.pm.remaining;
  });
}

export function overhaulSchedule(state, refYear = Number(today().slice(0, 4))) {
  const rows = [];
  for (const m of state.machines || []) {
    if (m.status === '停用') continue;
    let raw = m.specs?.nextOverhaul ?? '';
    if (!raw && Array.isArray(m.specList)) {
      raw = m.specList.find((s) => /下次大維修/.test(s.label || ''))?.value || '';
    }
    const match = String(raw || '').match(/(20\d{2})/);
    if (!match) continue;
    const year = Number(match[1]);
    if (year > refYear + 1) continue;
    const stateCode = year < refYear ? 'overdue' : year === refYear ? 'due' : 'upcoming';
    rows.push({
      machine: m,
      nextYear: year,
      lastYear: String(m.specs?.overhaulYear || ''),
      state: stateCode,
    });
  }
  return rows.sort((a, b) => a.nextYear - b.nextYear || a.machine.code.localeCompare(b.machine.code));
}

export function meterWatchAlerts(state, refDate = today(), staleDays = 35) {
  const latestByMachine = new Map();
  const anomalyByMachine = new Map();
  for (const log of state.hourLogs || []) {
    const prev = latestByMachine.get(log.machineId);
    if (!prev || String(log.date) > String(prev.date)) latestByMachine.set(log.machineId, log);
    if (!log.replaced && Number(log.runHours) >= 400) {
      const prevAnom = anomalyByMachine.get(log.machineId);
      if (!prevAnom || Number(log.runHours) > Number(prevAnom.runHours)) {
        anomalyByMachine.set(log.machineId, log);
      }
    }
  }
  const refMs = Date.parse(`${refDate}T00:00:00Z`);
  const rows = [];
  for (const m of state.machines || []) {
    if (m.status === '停用' || !Number(m.hours)) continue;
    const latest = latestByMachine.get(m.id);
    const anom = anomalyByMachine.get(m.id);
    if (anom) {
      rows.push({
        machine: m,
        kind: 'jump',
        days: 0,
        lastDate: anom.date,
        detail: `單次暴增 +${Number(anom.runHours).toLocaleString('en-HK')}h`,
      });
      continue;
    }
    if (!latest) continue;
    const lastMs = Date.parse(`${latest.date}T00:00:00Z`);
    if (!Number.isFinite(lastMs) || !Number.isFinite(refMs)) continue;
    const days = Math.floor((refMs - lastMs) / 86400000);
    if (days >= staleDays) {
      rows.push({
        machine: m,
        kind: 'stale',
        days,
        lastDate: latest.date,
        detail: `已逾 ${days} 日未打卡`,
      });
    }
  }
  return rows.sort((a, b) => (a.kind === 'jump' ? -1 : b.kind === 'jump' ? 1 : b.days - a.days));
}

export function renderRoute(route, extras) {
  const [section, id, action] = route.parts;
  const { state } = extras;
  if (!section) return renderOverview(state, extras);
  if (section === 'fleet') return renderFleet(state, route.query);
  if (section === 'machines' && id === 'types') {
    if (!action || action === 'new') return renderTypeForm(state, null, extras);
    const type = typeOf(action, state);
    if (!type) return missingRecord('機械種類', '#/machines');
    return renderTypeForm(state, type, extras);
  }
  if (section === 'machines' && id === 'type') {
    const type = typeOf(action, state);
    if (!type) return missingRecord('機械種類', '#/machines');
    return renderMachineCodes(state, type, route.query, extras);
  }
  if (section === 'machines' && id === 'new') return renderMachineForm(state, null, extras);
  if (section === 'machines' && action === 'edit') return renderMachineForm(state, findCode(state, id), extras);
  if (section === 'machines' && id) return renderMachine(state, findCode(state, id), extras);
  if (section === 'machines' && route.query.type) {
    const type = typeOf(route.query.type, state);
    if (type) return renderMachineCodes(state, type, route.query, extras);
  }
  if (section === 'machines' && (route.query.status || route.query.view === 'all')) {
    return renderMachineCodes(state, null, route.query, extras);
  }
  if (section === 'machines') return renderTypeIndex(state, route.query, extras);
  if (section === 'engines' && id === 'new') return renderEngineForm(state, null, extras);
  if (section === 'engines' && action === 'edit') return renderEngineForm(state, findEngine(state, id), extras);
  if (section === 'engines' && id) return renderEngine(state, findEngine(state, id), extras);
  if (section === 'engines') return renderEngineList(state, route.query, extras);
  if (section === 'repairs' && id === 'new') return renderRepairForm(state, extras);
  if (section === 'repairs' && action === 'session') return renderRepairForm(state, extras);
  if (section === 'repairs' && action === 'edit') return renderRepairEdit(state, extras);
  if (section === 'repairs' && id) {
    const repair = state.repairs.find((item) => item.number === id) || null;
    if (repair?.status === 'draft') {
      if (repair.ownerId !== extras.user?.id) return missingRecord('維修', '#/repairs');
      return renderRepairForm(state, extras);
    }
    return renderRepair(state, repair);
  }
  if (section === 'repairs') return renderRepairList(state, route.query, extras);
  if (section === 'hours') return renderHourForm(state, extras);
  if (section === 'map') return renderMapPage(state, route.query, extras);
  if (section === 'papers' && id === 'cert') return renderCertForm(state, action === 'new' ? null : state.certificates.find((item) => item.id === action), extras);
  if (section === 'papers' && id === 'doc') return renderDocForm(state, action === 'new' ? null : state.documents.find((item) => item.id === action), extras);
  if (section === 'papers') return renderPapers(state, route, extras);
  if (section === 'dept') return renderDept(state);
  if (section === 'users') return renderUsers(state, route.query, extras);
  if (section === 'drills' && id === 'new') return renderDrillForm(state, null, extras);
  if (section === 'drills' && action === 'edit') return renderDrillForm(state, findDrill(state, id), extras);
  if (section === 'drills' && id) return renderDrillDetail(state, findDrill(state, id), extras);
  if (section === 'drills') return renderDrillList(state, route.query, extras);
  if (section === 'tools' && id === 'new') return renderToolForm(state, null, extras);
  if (section === 'tools' && action === 'edit') return renderToolForm(state, findTool(state, id), extras);
  if (section === 'tools' && id) return renderToolDetail(state, findTool(state, id), extras);
  if (section === 'tools') return renderToolList(state, route.query, extras);
  if (section === 'transfers') return renderTransfersPage(state, route.query, extras);
  if (section === 'electrical') return renderLater('電器', 'Electrical Equipment', '發電機、配電箱及定期絕緣測試紀錄將於下一階段開放。');
  if (section === 'stores') return renderStores();
  return renderMissing();
}

export function renderAlertSheet(state) {
  const rows = dueCertificates(state);
  const pmRows = dueMachinePm(state).slice(0, 10);
  const logistics = state.people.filter((person) => person.role === 'logistics').map((person) => person.name);
  const body = rows.length
    ? `<ul class="ef-records">${rows.map(({ cert, timing }) => {
        const machine = machineById(cert.machineId);
        const form = CERT_FORMS.find((item) => item.code === cert.form);
        const when = timing.state === 'expired' ? `已過期 ${Math.abs(timing.days)} 日` : `餘 ${timing.days} 日`;
        return `<li><a class="ef-record" href="#/papers/cert/${esc(cert.id)}">
          <span class="ef-tag is-current">${esc(form?.name || cert.form)}</span>
          <span class="ef-field">${esc(when)}</span>
          <span class="name">${esc(machine?.code || '—')} ${esc(form?.full || '')}</span>
          <span class="ef-field">${esc(fmtDate(cert.expiresOn))}</span>
        </a></li>`;
      }).join('')}</ul>`
    : '<p class="ef-empty" style="padding-inline: var(--ef-pad)">現時沒有到期或將到期的證書。</p>';
  const pmBody = pmRows.length
    ? `<ul class="ef-records">${pmRows
        .map(({ machine, pm }) => {
          const when = pm.overdue ? `已超期 ${num(Math.abs(pm.remaining))}h` : `餘 ${num(pm.remaining)}h`;
          return `<li><a class="ef-record" href="#/machines/${esc(machine.code)}">
            <span class="ef-tag${pm.overdue || pm.tier.code === 'D' || pm.tier.code === 'C' ? ' is-current' : ''}">${esc(pm.tier.code)} 級</span>
            <span class="ef-field">${esc(when)}</span>
            <span class="name">${esc(machine.code)} · ${esc(pm.tier.short)}</span>
            <span class="ef-field">${num(pm.nextAt)}h</span>
          </a></li>`;
        })
        .join('')}</ul>`
    : '<p class="ef-empty" style="padding-inline: var(--ef-pad)">現時沒有即將到達機鐘保養里程碑的機械。</p>';
  return `<div class="body"><div class="grab"></div>
    <header><span class="ef-pair"><span class="ef-eyebrow slash">Compliance &amp; PM Alerts</span><span>證書與分級保養提醒 (${rows.length + pmRows.length})</span></span></header>
    <p class="ef-lede" style="padding-inline: var(--ef-pad); margin-top: 0.25rem; margin-bottom: 0.5rem">法定證書到期 (${rows.length}) · 負責跟進後勤：${esc(logistics.join('、') || '後勤組')}。</p>
    ${body}
    <p class="ef-eyebrow slash" style="padding-inline: var(--ef-pad); margin-top: 1rem">Machine PM Tiers // 機鐘分級保養預警 (${pmRows.length})</p>
    ${pmBody}
    <p class="ef-actions" style="margin-top:0.75rem">
      <button class="ef-btn" type="button" data-act="enable-notify">開啟桌面推播</button>
      <button class="ef-btn go" type="button" data-close>關閉</button>
    </p></div>`;
}

export function renderDataVault(state) {
  const stats = storageStats(localBytesUsed());
  const localShare = Math.min(1, stats.localBytes / stats.localLimit);
  const fmtKb = (b) => (b >= 1024 * 1024 ? `${(b / (1024 * 1024)).toFixed(2)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
  const curAccent = document.documentElement.getAttribute('data-ef-accent') || 'yellow';
  const accents = [
    ['', '終末地標準電光黃 (#FFFA00)', curAccent === 'yellow' || !document.documentElement.hasAttribute('data-ef-accent')],
    ['lime', '夜戰螢光綠 (#B8FF3D)', curAccent === 'lime'],
    ['ice', '極地冰藍 (#7DE6FF)', curAccent === 'ice'],
    ['amber', '工地琥珀 (#FFB31F)', curAccent === 'amber'],
  ];
  return `<div class="ef-panel vault-panel">
    <p class="ef-eyebrow slash">AIC Data &amp; Telemetry Vault</p>
    <h2>數據備份、報表匯出與終端視覺</h2>
    <p>結構化業務資料儲存於 <code>localStorage</code>，高容量照片與 PDF 證書掃描檔自動分流至 <code>IndexedDB</code>。</p>

    <div class="ef-progress" role="progressbar" aria-valuenow="${Math.round(localShare * 100)}" style="--p: ${localShare.toFixed(3)}; margin-bottom: 0.65rem">
      <span class="ef-eyebrow">LocalStorage 結構索引佔用</span>
      <span class="ef-field">${fmtKb(stats.localBytes)} / 5.00 MB</span>
      <i></i>
    </div>
    <p class="ef-field" style="margin: 0 0 1rem">IndexedDB 媒體儲存庫：已存 ${stats.idbCount} 個檔案（共 ${fmtKb(stats.idbBytes)} · 容量無 5MB 限制）</p>

    <p class="ef-eyebrow slash">01 / Full Backup &amp; Restore</p>
    <div class="vault-grid">
      <button class="ef-btn go" type="button" data-act="export-json">匯出完整 JSON 備份</button>
      <label class="file-btn"><span class="ef-btn" style="width:100%;justify-content:center">匯入 JSON 備份還原</span><input type="file" accept=".json,application/json" data-backup-import aria-label="匯入 JSON 備份還原"></label>
    </div>

    <p class="ef-eyebrow slash">02 / Excel CSV Reports &amp; Batch Import (UTF-8 BOM)</p>
    <div class="vault-grid">
      <button class="ef-btn small" type="button" data-act="export-csv" data-kind="machines">匯出機械名冊 (.csv)</button>
      <button class="ef-btn small" type="button" data-act="export-csv" data-kind="repairs">匯出維修工單月報 (.csv)</button>
      <button class="ef-btn small" type="button" data-act="export-csv" data-kind="hours">匯出機鐘打卡明細 (.csv)</button>
      <button class="ef-btn small" type="button" data-act="export-csv" data-kind="certs">匯出證書合規清單 (.csv)</button>
      <button class="ef-btn small" type="button" data-act="download-hours-template">下載機鐘匯入範本 (.csv)</button>
      <label class="file-btn"><span class="ef-btn small go" style="width:100%;justify-content:center">批次匯入機鐘 (.csv)</span><input type="file" accept=".csv,text/csv" data-hours-csv-import aria-label="批次匯入機鐘 CSV"></label>
    </div>

    <p class="ef-eyebrow slash">03 / Endfield Signal Accent</p>
    <div class="accent-bar">
      ${accents.map(([code, label, on]) => `<button type="button" class="ef-chip${on ? ' is-active' : ''}" aria-pressed="${on}" data-act="set-accent" data-accent="${code}">${esc(label)}</button>`).join('')}
    </div>

    <p class="ef-actions">
      <button class="ef-btn danger small" type="button" data-act="reset-data">清除並恢復示例</button>
      <button class="ef-btn" type="button" data-close>關閉</button>
    </p>
  </div>`;
}

export function renderHoursImportPreview(preview) {
  const rows = (preview?.rows || [])
    .slice(0, 80)
    .map((r) => {
      const cls = r.status === 'ready' ? 'is-ok' : r.status === 'missing' ? 'is-alert' : '';
      const label = r.status === 'ready' ? r.note : r.note;
      return `<tr>
        <td><span class="ef-tag${r.status === 'ready' ? ' is-current' : ''}">${esc(r.code)}</span></td>
        <td>${esc(r.date || '—')}</td>
        <td class="num">${r.previous != null ? num(r.previous) : '—'}</td>
        <td class="num">${r.reading !== '' && r.reading != null ? esc(r.reading) : '—'}</td>
        <td><span class="ef-state ${cls}">${esc(label)}</span></td>
      </tr>`;
    })
    .join('');
  const extra = (preview?.rows?.length || 0) > 80 ? `<p class="ef-field" style="margin-top:0.5rem">僅預覽前 80 列，共解析 ${preview.rows.length} 列。</p>` : '';
  return `<div class="ef-panel vault-panel">
    <p class="ef-eyebrow slash">Batch Telemetry Import // CSV Diff Preview</p>
    <h2>批次匯入機鐘差異預覽</h2>
    <p class="ef-lede" style="margin-bottom:0.75rem">可寫入 <strong>${preview.readyCount}</strong> 台 · 略過 <strong>${preview.skipCount}</strong> 列 · 查無編號 <strong>${preview.missingCount}</strong> 列。</p>
    <div class="meter-scroll" style="max-height:20rem">
      <table class="ef-table">
        <thead><tr><th>機號</th><th>日期</th><th class="num">上次讀數</th><th class="num">本次讀數</th><th>狀態 / 增量</th></tr></thead>
        <tbody>${rows || '<tr><td colspan="5">沒有可解析的資料列。</td></tr>'}</tbody>
      </table>
    </div>
    ${extra}
    <p class="ef-actions" style="margin-top:0.9rem">
      ${preview.readyCount ? `<button class="ef-btn go" type="button" data-act="confirm-hours-import">確認寫入 ${preview.readyCount} 台機鐘</button>` : ''}
      <button class="ef-btn" type="button" data-close>取消</button>
    </p>
  </div>`;
}

export function renderSpotlight(state, q = '') {
  const term = q.trim().toLowerCase();
  const items = [];
  for (const m of state.machines || []) {
    const t = typeOf(m.type, state);
    items.push({
      tag: m.code,
      kind: '機械',
      name: `${t?.name || m.type} · ${m.manufacturer} ${m.model}`,
      meta: `${m.site} · ${m.status}`,
      href: `#/machines/${encodeURIComponent(m.code)}`,
    });
  }
  for (const e of state.engines || []) {
    items.push({
      tag: e.code,
      kind: '引擎',
      name: `${e.manufacturer} ${e.model}`,
      meta: `${num(e.hours)} 小時`,
      href: `#/engines/${encodeURIComponent(e.code)}`,
    });
  }
  for (const d of state.drills || []) {
    items.push({
      tag: d.code,
      kind: '鑽具',
      name: `${d.name} · ${d.spec}`,
      meta: `${d.site} · ${d.status}`,
      href: `#/drills/${encodeURIComponent(d.code)}`,
    });
  }
  for (const t of state.siteTools || []) {
    const cust = personById(t.custodianId);
    items.push({
      tag: t.code,
      kind: '地盤工具',
      name: `${t.name} · ${t.swl || t.spec}`,
      meta: `${t.site}${cust ? ` · ${cust.name}` : ''}`,
      href: `#/tools/${encodeURIComponent(t.code)}`,
    });
  }
  for (const tr of state.transfers || []) {
    items.push({
      tag: tr.number,
      kind: '調動',
      name: `${tr.assetCode} ${tr.assetName}`,
      meta: `${tr.fromSite} → ${tr.toSite}`,
      href: `#/transfers`,
    });
  }
  for (const r of state.repairs || []) {
    if (r.status === 'draft') continue;
    const sub = repairSubject(state, r);
    items.push({
      tag: r.number,
      kind: '維修',
      name: `${sub.code} ${sub.name} · ${r.sessions?.at(-1)?.type || ''}`,
      meta: r.status === 'open' ? '進行中' : '已完成',
      href: `#/repairs/${encodeURIComponent(r.number)}`,
    });
  }
  for (const c of state.certificates || []) {
    const m = machineById(c.machineId);
    const f = CERT_FORMS.find((x) => x.code === c.form);
    items.push({
      tag: f?.name || c.form,
      kind: '證書',
      name: `${m?.code || ''} ${c.number}`,
      meta: `到期 ${fmtDate(c.expiresOn)}`,
      href: `#/papers/cert/${encodeURIComponent(c.id)}`,
    });
  }
  for (const p of state.people || []) {
    items.push({
      tag: p.name,
      kind: '人員',
      name: p.title,
      meta: p.company || '機械部',
      href: `#/users?person=${encodeURIComponent(p.id)}`,
    });
  }

  const matched = (term
    ? items.filter((it) => `${it.tag} ${it.kind} ${it.name} ${it.meta}`.toLowerCase().includes(term))
    : items
  ).slice(0, 14);

  const rows = matched.length
    ? `<ul class="ef-records spot-list">${matched
        .map(
          (it, idx) => `<li><a class="ef-record" href="${it.href}">
          <span class="ef-tag${idx === 0 ? ' is-current' : ''}">${esc(it.tag)}</span>
          <span class="ef-field">${esc(it.kind)}</span>
          <span class="name">${esc(it.name)}</span>
          <span class="ef-field">${esc(it.meta)}</span>
        </a></li>`,
        )
        .join('')}</ul>`
    : '<p class="ef-empty">找不到符合的機械、引擎、工單或證書。</p>';

  return `<div class="ef-panel">
    <p class="ef-eyebrow slash">AIC Quick Dispatch // Ctrl+K</p>
    <h2>全局戰術跳轉</h2>
    <label class="ef-search" style="margin-bottom:0.4rem">
      <input id="spot-input" value="${esc(q)}" placeholder="輸入機械編號 (CC01)、工單 (WR-)、地盤、證書或人員..." aria-label="全局搜尋">
    </label>
    <div id="spot-results">${rows}</div>
    <p class="ef-actions" style="margin-top:0.85rem"><button class="ef-btn" type="button" data-close>關閉 (Esc)</button></p>
  </div>`;
}

function renderOverview(state) {
  const notices = (state.notices || []).slice().sort((a, b) => b.date.localeCompare(a.date));
  const alerts = state.alerts || [];
  const due = dueCertificates(state);
  const expiredCount = due.filter((d) => d.timing.state === 'expired').length;
  const openRepairs = state.repairs.filter((r) => r.status === 'open');
  const totalMachines = state.machines.length;
  const operational = state.machines.filter((m) => m.status === '運作中' || m.status === '調遷').length;
  const availShare = totalMachines ? operational / totalMachines : 1;
  const availPct = Math.round(availShare * 100);
  const totalHours = state.machines.reduce((sum, m) => sum + (Number(m.hours) || 0), 0);
  const siteCount = new Set(state.machines.map((m) => m.site).filter(Boolean)).size;

  const recent = state.repairs
    .filter((item) => item.status !== 'draft')
    .slice()
    .sort((a, b) => latestDate(b).localeCompare(latestDate(a)) || b.number.localeCompare(a.number))
    .slice(0, 5);

  // Live Endfield Alert Ticker items
  const overhauls = overhaulSchedule(state);
  const duePm = dueMachinePm(state);
  const tickerEntries = [
    ...due.slice(0, 5).map(({ cert, timing }) => {
      const m = machineById(cert.machineId);
      const f = CERT_FORMS.find((x) => x.code === cert.form);
      const badge = timing.state === 'expired' ? `過期 ${Math.abs(timing.days)}D` : `餘 ${timing.days}D`;
      return `<li><a href="#/papers/cert/${esc(cert.id)}"><b>${esc(badge)}</b><span>${esc(m?.code || '—')} · ${esc(f?.name || cert.form)} (${esc(cert.number)})</span></a></li>`;
    }),
    ...duePm.slice(0, 4).map(({ machine, pm }) => {
      const badge = pm.overdue ? `${pm.tier.code}級超期` : `${pm.tier.code}級餘${pm.remaining}h`;
      return `<li><a href="#/machines/${esc(machine.code)}"><b>${esc(badge)}</b><span>${esc(machine.code)} · ${esc(pm.tier.short)} (目標 ${num(pm.nextAt)}h)</span></a></li>`;
    }),
    ...overhauls.filter((o) => o.state !== 'upcoming').slice(0, 4).map((o) => `<li><a href="#/machines/${esc(o.machine.code)}"><b>大維修 ${o.nextYear}</b><span>${esc(o.machine.code)} · ${esc(o.machine.site)} (${o.state === 'overdue' ? '已逾期' : '今年排期'})</span></a></li>`),
    ...openRepairs.slice(0, 4).map((r) => {
      const sub = repairSubject(state, r);
      return `<li><a href="#/repairs/${esc(r.number)}"><b>維修中</b><span>${esc(r.number)} · ${esc(sub.code)} ${esc(r.sessions?.at(-1)?.location || '')}</span></a></li>`;
    }),
  ].join('');

  const ticker = tickerEntries
    ? `<div class="ticker-wrap ef-in-power" style="--i:0">
        <span class="ticker-tag">// ALERT STREAM</span>
        <div class="ef-ticker" aria-label="即時預警動態">
          <div class="track">
            <ul>${tickerEntries}</ul>
            <ul aria-hidden="true">${tickerEntries}</ul>
          </div>
        </div>
      </div>`
    : '';

  const noticeItems = notices.map((item) => {
    const author = personById(item.authorId);
    return `<li>
      <p class="ef-field">${esc(fmtDate(item.date))}${author ? ` │ ${esc(author.name)}` : ''}</p>
      <p class="name">${esc(item.title)}</p>
      <p>${esc(item.body)}</p>
    </li>`;
  }).join('');

  const alertItems = alerts.map((item) => `<li>
      <p class="name">${esc(item.title)}</p>
      <p>${esc(item.body)}</p>
    </li>`).join('');

  const repairItems = recent.map((repair, index) => repairRecord(state, repair, index === 0)).join('');

  return `<div class="home">
      <div class="home-header">
        <div>
          <p class="ef-crumb"><span>ENDFIELD // AIC-PLANT</span><span>機械部</span><span>指揮台</span></p>
          <p class="ef-eyebrow slash">01 / Command Deck</p>
          <h1 class="home-title ef-in-drive" tabindex="-1"><span class="ef-marker">今日戰術概況</span></h1>
          <ul class="ef-facts">
            <li class="ef-field">${esc(fmtDate(today()))}</li>
            <li class="ef-field">在冊 ${totalMachines} 台</li>
            <li class="ef-field">活躍地盤 ${siteCount} 區</li>
            <li class="ef-field">公告 ${notices.length} 則</li>
          </ul>
        </div>
        <div class="quick-strip">
          <a class="ef-btn go" href="#/repairs/new">+ 填寫維修工單</a>
          <a class="ef-btn" href="#/hours">+ 機鐘打卡</a>
          <a class="ef-btn" href="#/machines/new">+ 登記機械</a>
          <button class="ef-btn" type="button" data-act="open-vault">數據與匯出</button>
        </div>
      </div>

      ${ticker}

      <section class="kpi-grid" aria-label="關鍵運行指標">
        <a class="kpi-card hud-corner is-signal ef-in-power" style="--i:1" href="#/fleet">
          <div class="kpi-top"><span class="ef-eyebrow slash">Availability</span><span class="ef-tag is-current">機隊妥善率</span></div>
          <p class="kpi-num"><span data-fx-load>${availPct}%</span><small>${operational} / ${totalMachines} 台可運作</small></p>
          <div class="ef-progress" aria-hidden="true" style="--p:${availShare.toFixed(2)}"><i></i></div>
        </a>
        <a class="kpi-card hud-corner ef-in-power" style="--i:2" href="#/repairs?status=open">
          <div class="kpi-top"><span class="ef-eyebrow slash">Work Orders</span><span class="ef-state ${openRepairs.length ? 'is-alert' : ''}">進行中維修</span></div>
          <p class="kpi-num"><span data-fx-load>${openRepairs.length}</span><small>張未結案工單</small></p>
          <p class="kpi-sub">維修中機械 ${state.machines.filter((m) => m.status === '維修中').length} 台 · 引擎 ${(state.engines || []).filter((e) => engineIsRepairing(e, state.repairs)).length} 台</p>
        </a>
        <a class="kpi-card hud-corner ef-in-power" style="--i:3" href="#/papers">
          <div class="kpi-top"><span class="ef-eyebrow slash">Compliance</span><span class="ef-state ${due.length ? 'is-alert' : ''}">證書預警</span></div>
          <p class="kpi-num"><span data-fx-load>${due.length}</span><small>份需跟進續期</small></p>
          <p class="kpi-sub">已過期 ${expiredCount} 份 · 即將到期 ${Math.max(0, due.length - expiredCount)} 份</p>
        </a>
        <a class="kpi-card hud-corner ef-in-power" style="--i:4" href="#/hours">
          <div class="kpi-top"><span class="ef-eyebrow slash">Telemetry</span><span class="ef-tag">累計機鐘</span></div>
          <p class="kpi-num"><span data-fx-load>${totalHours.toLocaleString('en-HK')}</span><small>HRS</small></p>
          <p class="kpi-sub">已記錄 ${(state.hourLogs || []).length} 筆打卡 · 點此批次更新</p>
        </a>
      </section>

      <div class="home-grid">
        <section class="ef-panel hud-corner home-notices">
          <h2><span class="ef-pair"><span class="ef-eyebrow slash">Notices</span><span>部門公告</span></span></h2>
          ${noticeItems ? `<ul class="note-list">${noticeItems}</ul>` : '<p class="ef-empty">還沒有公告。部門通知會列在這裡。</p>'}
        </section>
        <section class="ef-panel hud-corner home-safety">
          <h2><span class="ef-pair"><span class="ef-eyebrow slash">Safety Protocol</span><span>安全警惕</span></span></h2>
          <div data-live-warn></div>
          ${alertItems ? `<ul class="note-list">${alertItems}</ul>` : '<p class="ef-empty">還沒有安全警惕。</p>'}
        </section>
        <section class="ef-panel hud-corner home-weather" data-weather>
          <h2><span class="ef-pair"><span class="ef-eyebrow slash">Meteo Telemetry</span><span>天氣預報</span></span> <small>香港天文台 · 15m 快取</small></h2>
          <div data-wx><p class="ef-empty">正在讀取香港天文台的預報。</p></div>
        </section>
        <section class="ef-panel hud-corner home-repairs">
          <h2><span class="ef-pair"><span class="ef-eyebrow slash">Recent Work Orders</span><span>近期維修工單</span></span> <a href="#/repairs">全部紀錄 →</a></h2>
          ${repairItems ? `<ul class="ef-records">${repairItems}</ul>` : '<p class="ef-empty">還沒有維修紀錄。填寫之後會出現在這裡。</p>'}
        </section>
      </div>
    </div>`;
}

function renderFleet(state, query = {}) {
  const allMachines = state.machines;
  const activeCompany = COMPANIES.includes(query.company) ? query.company : '';
  const machines = activeCompany
    ? allMachines.filter((item) => item.company === activeCompany)
    : allMachines;
  const scopedIds = new Set(machines.map((m) => m.id));
  const companyTail = activeCompany ? `&company=${encodeURIComponent(activeCompany)}` : '';
  const companyQs = activeCompany ? `?company=${encodeURIComponent(activeCompany)}` : '';
  const count = (match) => machines.filter(match).length;

  const companyTabs = [
    `<a class="ef-chip${!activeCompany ? ' is-active' : ''}" href="#/fleet">全部公司 <b>${allMachines.length}</b></a>`,
    ...COMPANIES.map((company) => {
      const n = allMachines.filter((item) => item.company === company).length;
      const on = activeCompany === company;
      return `<a class="ef-chip${on ? ' is-active' : ''}" href="#/fleet?company=${encodeURIComponent(company)}">${esc(company)} <b>${n}</b></a>`;
    }),
  ].join('');

  const companyFigs = COMPANIES.map((company) => {
    const n = allMachines.filter((item) => item.company === company).length;
    const on = activeCompany === company;
    return `<a href="#/fleet?company=${encodeURIComponent(company)}"${on ? ' class="is-current-company"' : ''}><b data-fx-load>${n}</b><span>${esc(company)}</span></a>`;
  }).join('');
  const onSite = count((item) => item.status === '運作中');
  const repairing = count((item) => item.status === '維修中');
  const moving = count((item) => item.status === '調遷');
  const stopped = count((item) => item.status === '停用');
  const disciplineRows = DISCIPLINES.map((item) => `<li><span>${esc(item.code)} ${esc(item.name)}</span><span class="ef-field">${count((machine) => machine.discipline === item.code)} 台</span></li>`).join('');
  const due = dueCertificates(state)
    .filter(({ cert }) => !activeCompany || scopedIds.has(cert.machineId))
    .slice(0, 4);
  const dueRows = due.map(({ cert, timing }) => {
    const machine = machineById(cert.machineId);
    const when = timing.state === 'expired' ? `已過期 ${Math.abs(timing.days)} 日` : `餘 ${timing.days} 日`;
    return `<li><span>${esc(machine?.code || '—')} ${esc(cert.number)}</span><span class="ef-field warn">${esc(when)}</span></li>`;
  }).join('');
  const hours = machines.reduce((sum, item) => sum + Number(item.hours || 0), 0);
  const sites = new Set(machines.map((item) => item.site).filter(Boolean));
  const openRepairs = state.repairs
    .filter((item) => item.status === 'open' && (!activeCompany || !item.machineId || scopedIds.has(item.machineId)))
    .sort((a, b) => latestDate(b).localeCompare(latestDate(a)));
  const repairList = openRepairs.length
    ? `<ul class="ef-records">${openRepairs.map((item) => repairRecord(state, item, false)).join('')}</ul>`
    : '<p class="ef-empty">現時沒有進行中的維修。</p>';
  const repairMachines = machines.filter((item) => item.status === '維修中').sort((a, b) => a.code.localeCompare(b.code));
  const machineList = repairMachines.length
    ? `<ul class="ef-records">${repairMachines.map((item) => machineRecord(state, item, false)).join('')}</ul>`
    : '<p class="ef-empty">現時沒有維修中的機械。</p>';

  // Chart 1: Fleet Count by Machine Type (scoped to selected company!)
  const types = state.machineTypes || [];
  const allScopedTypes = types
    .map((t) => ({ t, n: count((m) => m.type === t.code) }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n);
  const rankedTypes = allScopedTypes.slice(0, 12);
  const maxTypeCount = Math.max(1, ...rankedTypes.map((x) => x.n));
  const typeBars = rankedTypes
    .map(({ t, n }) => {
      const hasRepair = machines.some((m) => m.type === t.code && m.status === '維修中');
      const ratio = Math.max(0.06, n / maxTypeCount).toFixed(3);
      return `<li class="${hasRepair ? 'is-here' : ''}" style="--v:${ratio}" title="${esc(t.name)} (${esc(t.code)})：${n} 台">
        <b class="bar-val">${n}</b>
        <span>${esc(t.code)}</span>
        <a class="bar-hit" href="#/machines/type/${esc(t.code)}${companyQs}" aria-label="${esc(t.name)} (${esc(t.code)})：${n} 台"></a>
      </li>`;
    })
    .join('');

  // Full clickable list of machine types owned by the selected company (or all)
  const typePills = allScopedTypes
    .map(({ t, n }) => {
      const hasRepair = machines.some((m) => m.type === t.code && m.status === '維修中');
      return `<a class="ef-chip fleet-type-pill${hasRepair ? ' is-alert' : ''}" href="#/machines/type/${esc(t.code)}${companyQs}">
        <span class="ef-tag${hasRepair ? ' is-current' : ''}">${esc(t.code)}</span>
        <span>${esc(t.name)}</span>
        <b>${n} 台</b>
      </a>`;
    })
    .join('');

  // Chart 2: Top 14 Highest-Runtime Units in scope
  const topHoursUnits = machines
    .filter((m) => Number(m.hours) > 0)
    .slice()
    .sort((a, b) => (Number(b.hours) || 0) - (Number(a.hours) || 0))
    .slice(0, 14);
  const maxHrs = Math.max(1, ...topHoursUnits.map((m) => Number(m.hours) || 0));
  const topBars = topHoursUnits
    .map((m) => {
      const hrs = Number(m.hours) || 0;
      const ratio = Math.max(0.06, hrs / maxHrs).toFixed(3);
      const isAlert = m.status === '維修中';
      const isHigh = hrs >= 10000;
      const shortHrs = hrs >= 1000 ? `${(hrs / 1000).toFixed(1)}k` : `${hrs}`;
      return `<li class="${isAlert ? 'is-here' : ''}${isHigh ? ' is-over' : ''}" style="--v:${ratio}" title="${esc(m.code)} (${esc(m.site)})：${num(m.hours)} 小時 · ${esc(m.status)}">
        <b class="bar-val">${shortHrs}</b>
        <span>${esc(m.code)}</span>
        <a class="bar-hit" href="#/machines/${encodeURIComponent(m.code)}" aria-label="${esc(m.code)}：${num(m.hours)} 小時"></a>
      </li>`;
    })
    .join('');

  const scopeTitle = activeCompany ? `${activeCompany} 機隊 ${machines.length} 台` : `全機隊 ${machines.length} 台`;

  const scopedPmDue = dueMachinePm(state).filter(({ machine }) => scopedIds.has(machine.id));
  const pmDueList = scopedPmDue.length
    ? `<ul class="ef-records">${scopedPmDue
        .slice(0, 12)
        .map(({ machine, pm }) => {
          const when = pm.overdue ? `已超期 ${num(Math.abs(pm.remaining))}h` : `餘 ${num(pm.remaining)}h`;
          const alert = pm.overdue || pm.tier.code === 'D' || pm.tier.code === 'C';
          return `<li><a class="ef-record" href="#/machines/${esc(machine.code)}">
            <span class="ef-tag${alert ? ' is-current' : ''}">${esc(machine.code)}</span>
            <span class="pm-tier-badge is-tier-${pm.tier.code.toLowerCase()}">${esc(pm.tier.short)}</span>
            <span class="name">${esc(machine.site)} · 目標 ${num(pm.nextAt)}h (${esc(pm.tier.summary)})</span>
            <span class="ef-state ${pm.overdue ? 'is-alert' : ''}">${esc(when)}</span>
          </a></li>`;
        })
        .join('')}</ul>`
    : '<p class="ef-empty">此範圍內暫無即將到達 250h / 500h / 1,000h / 2,000h 保養節點的機械。</p>';

  const scopedOverhauls = overhaulSchedule(state).filter((o) => scopedIds.has(o.machine.id));
  const overhaulList = scopedOverhauls.length
    ? `<ul class="ef-records">${scopedOverhauls
        .slice(0, 10)
        .map((o) => {
          const badge = o.state === 'overdue' ? '已逾期' : o.state === 'due' ? '今年到期' : '明年排期';
          const cls = o.state === 'upcoming' ? '' : 'is-alert';
          return `<li><a class="ef-record" href="#/machines/${esc(o.machine.code)}">
            <span class="ef-tag${o.state === 'overdue' ? ' is-current' : ''}">${esc(o.machine.code)}</span>
            <span class="ef-state ${cls}">${o.nextYear} · ${badge}</span>
            <span class="name">${esc(typeOf(o.machine.type, state)?.short || o.machine.type)} · ${esc(o.machine.site)}${o.lastYear ? ` (上次 ${esc(o.lastYear)})` : ''}</span>
            <span class="ef-field">${num(o.machine.hours)} h</span>
          </a></li>`;
        })
        .join('')}</ul>`
    : '<p class="ef-empty">此範圍內暫無即將到期的大維修排程。</p>';

  const scopedMeterAlerts = meterWatchAlerts(state).filter((a) => scopedIds.has(a.machine.id));
  const meterAlertList = scopedMeterAlerts.length
    ? `<ul class="ef-records">${scopedMeterAlerts
        .slice(0, 10)
        .map((a) => `<li><a class="ef-record" href="#/hours?machine=${esc(a.machine.code)}">
          <span class="ef-tag${a.kind === 'jump' ? ' is-current' : ''}">${esc(a.machine.code)}</span>
          <span class="ef-state ${a.kind === 'jump' ? 'is-alert' : ''}">${esc(a.detail)}</span>
          <span class="name">${esc(a.machine.site)} · 上次打卡 ${esc(fmtDate(a.lastDate))}</span>
          <span class="ef-field">去打卡 →</span>
        </a></li>`)
        .join('')}</ul>`
    : '<p class="ef-empty">所有計時設備近期機鐘打卡正常，無異常暴增。</p>';

  return `${head('設備總覽', 'AIC Fleet Telemetry', `${scopeTitle} · ${allScopedTypes.length} 類機種 · 累計 ${hours.toLocaleString('en-HK')} 小時`)}
    <div class="fleet-company-bar ef-panel hud-corner" role="navigation" aria-label="按公司篩選設備總覽">
      <div class="fleet-company-bar-head">
        <span class="ef-eyebrow slash">Company Scope // 先選公司再看所屬機械</span>
        <div class="ef-actions" style="margin:0">
          <a class="ef-btn go small" href="#/machines${activeCompany ? `?company=${encodeURIComponent(activeCompany)}` : '?view=all'}">${activeCompany ? `查看${esc(activeCompany)}機械名冊` : '全部機械一覽'}</a>
          <a class="ef-btn small" href="#/hours">批次紀錄機鐘</a>
          <button class="ef-btn small" type="button" data-act="export-csv" data-kind="machines">匯出報表 (.csv)</button>
        </div>
      </div>
      <div class="fleet-company-chips">${companyTabs}</div>
    </div>
    <div class="fleet">
      <div class="orbit">
        <figure class="hub"><svg class="ef-dial" data-dial role="group" aria-label="機種台數"></svg></figure>
        <section class="ef-panel cut-br l1">
          <h2><span class="ef-pair"><span class="ef-eyebrow">Companies</span><span>所屬公司</span></span></h2>
          <div class="ef-figs">${companyFigs}</div>
        </section>
        <section class="ef-panel cut-bl tab-right r1">
          <h2><span class="ef-pair"><span class="ef-eyebrow">Status</span><span>運行狀態</span></span></h2>
          <div class="ef-figs">
            <a href="#/machines?status=${encodeURIComponent('運作中')}${companyTail}"><b data-fx-load>${onSite}</b><span>運作中</span></a>
            <a href="#/machines?status=${encodeURIComponent('維修中')}${companyTail}"${repairing ? ' class="is-alert"' : ''}><b data-fx-load>${repairing}</b><span>維修中</span></a>
            <a href="#/machines?status=${encodeURIComponent('停用')}${companyTail}"><b data-fx-load>${stopped}</b><span>停用</span></a>
          </div>
        </section>
        <section class="ef-panel lead-right l2">
          <h2><span class="ef-pair"><span class="ef-eyebrow">Disciplines</span><span>工程類別</span></span></h2>
          <ul class="ef-ledger">${disciplineRows}</ul>
        </section>
        <section class="ef-panel lead-left tab-right r2">
          <h2><span class="ef-pair"><span class="ef-eyebrow">Certificates</span><span>將到期證書</span></span> <a href="#/papers">全部</a></h2>
          ${dueRows ? `<ul class="ef-ledger">${dueRows}</ul>` : '<p class="ef-empty">現時沒有到期或將到期的證書。</p>'}
        </section>
        <section class="ef-panel cut-tr l3">
          <h2><span class="ef-pair"><span class="ef-eyebrow">Hours</span><span>機鐘遙測</span></span> <a href="#/hours">打卡</a></h2>
          <ul class="ef-ledger">
            <li><span>累計運行</span><span class="ef-field">${hours.toLocaleString('en-HK')} 小時</span></li>
            <li><span>在冊設備</span><span class="ef-field">${machines.length} 台</span></li>
          </ul>
        </section>
        <section class="ef-panel cut-tl tab-right r3">
          <h2><span class="ef-pair"><span class="ef-eyebrow">Sites</span><span>地盤分佈</span></span> <a href="#/map">地圖</a></h2>
          <ul class="ef-ledger">
            <li><span>有機械的地盤</span><span class="ef-field">${sites.size} 個</span></li>
            <li><span>調遷中</span><span class="ef-field">${moving} 台</span></li>
            <li><span>停用封存</span><span class="ef-field">${stopped} 台</span></li>
          </ul>
        </section>
      </div>

      <section class="ef-panel hud-corner fleet-types-shelf">
        <h2>
          <span class="ef-pair">
            <span class="ef-eyebrow slash">Machine Categories</span>
            <span>${activeCompany ? `${esc(activeCompany)} 所屬機種明細` : '全機隊機種明細'}（共 ${allScopedTypes.length} 類 · 點擊直接進入該類機械）</span>
          </span>
        </h2>
        <div class="fleet-type-pills">${typePills || '<p class="ef-empty">暫無機械資料。</p>'}</div>
      </section>

      <div class="fleet-charts-2">
        <section class="ef-panel hud-corner fleet-chart-panel" style="margin-top:0">
          <h2><span class="ef-pair"><span class="ef-eyebrow slash">Fleet Composition</span><span>${activeCompany ? `${esc(activeCompany)} 主要機種分佈` : '前 12 大機種規模分佈'}（高亮 = 該機種有維修中設備）</span></span></h2>
          ${typeBars ? `<ol class="ef-bars" style="margin-top:1.1rem">${typeBars}</ol>` : '<p class="ef-empty">暫無資料。</p>'}
        </section>
        <section class="ef-panel hud-corner fleet-chart-panel" style="margin-top:0">
          <h2><span class="ef-pair"><span class="ef-eyebrow slash">High-Runtime Watchlist</span><span>${activeCompany ? `${esc(activeCompany)} 高時數監控機組` : '高時數重點監控機組'} Top 14（頂標 = 超過 10,000 小時）</span></span></h2>
          ${topBars ? `<ol class="ef-bars" style="margin-top:1.1rem">${topBars}</ol>` : '<p class="ef-empty">此公司暫無計時設備。</p>'}
        </section>
      </div>

      <section class="ef-panel hud-corner" style="margin-top:1.15rem">
        <h2>
          <span class="ef-pair">
            <span class="ef-eyebrow slash">Hour-Based PM Schedule</span>
            <span>機鐘分級保養建議與臨期清單 (${scopedPmDue.length} 台 · 250h A級 / 500h B級 / 1,000h C級 / 2,000h D級)</span>
          </span>
          <a href="#/hours">更新機鐘 →</a>
        </h2>
        ${pmDueList}
      </section>

      <div class="fleet-cols">
        <section class="ef-panel hud-corner">
          <h2><span class="ef-pair"><span class="ef-eyebrow slash">Overhaul Schedule</span><span>年度大維修排程預警 (${scopedOverhauls.length})</span></span> <a href="#/machines?view=all">全部機械 →</a></h2>
          ${overhaulList}
        </section>
        <section class="ef-panel hud-corner">
          <h2><span class="ef-pair"><span class="ef-eyebrow slash">Meter Watchlist</span><span>機鐘漏打卡與異常跳升 (${scopedMeterAlerts.length})</span></span> <a href="#/hours">批次打卡 →</a></h2>
          ${meterAlertList}
        </section>
      </div>

      <div class="fleet-cols">
        <section class="ef-panel hud-corner">
          <h2><span class="ef-pair"><span class="ef-eyebrow slash">Active Work Orders</span><span>進行中的維修</span></span> <a href="#/repairs">全部 →</a></h2>
          ${repairList}
        </section>
        <section class="ef-panel hud-corner">
          <h2><span class="ef-pair"><span class="ef-eyebrow slash">Down Units</span><span>維修中的機械</span></span> <a href="#/machines?status=${encodeURIComponent('維修中')}${companyTail}">名冊 →</a></h2>
          ${machineList}
        </section>
      </div>
    </div>`;
}

function renderTypeIndex(state, query = {}) {
  const matched = (type) =>
    state.machines.filter(
      (item) =>
        item.type === type.code &&
        (!query.company || item.company === query.company) &&
        (!query.discipline || item.discipline === query.discipline),
    );
  const shown = (state.machineTypes || []).filter((type) => (!query.company && !query.discipline) || matched(type).length);

  // Cross-filtered chip counts (fixes count desync bug!)
  const companyPool = state.machines.filter((m) => !query.discipline || m.discipline === query.discipline);
  const disciplinePool = state.machines.filter((m) => !query.company || m.company === query.company);
  const filteredTotal = state.machines.filter(
    (item) => (!query.company || item.company === query.company) && (!query.discipline || item.discipline === query.discipline),
  );

  const cards = shown
    .map((type, idx) => {
      const units = matched(type);
      const activeCount = units.filter((m) => m.status === '運作中').length;
      const repCount = units.filter((m) => m.status === '維修中').length;
      const share = units.length ? activeCount / units.length : 0;
      const keep = new URLSearchParams();
      if (query.company) keep.set('company', query.company);
      if (query.discipline) keep.set('discipline', query.discipline);
      const tail = keep.toString();
      const previewSrc = resolveMedia(type.preview?.dataUrl || '');
      const visual = previewSrc
        ? `<img src="${esc(previewSrc)}" alt="${esc(type.name)}">`
        : `<span class="type-code-big">${esc(type.code)}</span>`;

      return `<li class="type-card hud-corner ef-in-power" style="--i:${idx}">
        <a class="type-card-main" href="#/machines/type/${esc(type.code)}${tail ? `?${tail}` : ''}">
          <div class="type-visual">${visual}</div>
          <div class="type-info">
            <div class="type-info-top">
              <span class="ef-tag${repCount ? ' is-current' : ''}">${esc(type.code)} · ${esc(type.short || '')}</span>
              <span class="ef-field">${units.length} 台</span>
            </div>
            <h3>${esc(type.name)}</h3>
            <p class="type-en">// ${esc(type.en || type.code)}${type.mountsEngine ? ' · ENGINE-MOUNT' : ''}</p>
            <div class="type-stats">
              <span class="ef-field">運作中 ${activeCount}</span>
              ${repCount ? `<span class="ef-state is-alert">維修中 ${repCount}</span>` : '<span class="ef-field">無停機維修</span>'}
            </div>
          </div>
        </a>
        <div style="padding: 0 1.05rem 0.7rem">
          <div class="ef-progress" aria-hidden="true" style="--p:${share.toFixed(2)}"><i></i></div>
        </div>
        <div class="type-card-foot">
          <a class="ef-btn small go" href="#/machines/type/${esc(type.code)}${tail ? `?${tail}` : ''}">進入名冊 (${units.length})</a>
          <span class="ef-actions">
            <a class="ef-btn small" href="#/machines/new?type=${esc(type.code)}">+ 登記</a>
            <a class="ef-btn small" href="#/machines/types/${esc(type.code)}">設定</a>
          </span>
        </div>
      </li>`;
    })
    .join('');

  return `${head('機械設備', 'Machines Registry', `符合條件共 ${filteredTotal.length} 台 · 分為 ${(state.machineTypes || []).length} 大機種`)}
    <div class="lede-row">
      <p class="ef-lede">點選機種卡片進入編號名冊，或切換至全機隊總表橫向對比。</p>
      <span class="ef-actions">
        <a class="ef-btn go" href="#/machines?view=all">全部機械總表 (${state.machines.length})</a>
        <a class="ef-btn" href="#/machines/types/new">+ 新增機種</a>
        <button class="ef-btn" type="button" data-act="export-csv" data-kind="machines">匯出 CSV</button>
      </span>
    </div>
    ${chipRow('所屬公司', [['', '全部', companyPool.length], ...COMPANIES.map((company) => [company, company, companyPool.filter((item) => item.company === company).length])], 'company', query.company || '')}
    ${chipRow('工程類別', [['', '全部', disciplinePool.length], ...DISCIPLINES.map((item) => [item.code, `${item.code} ${item.name}`, disciplinePool.filter((machine) => machine.discipline === item.code).length])], 'discipline', query.discipline || '')}
    ${cards ? `<ul class="type-grid">${cards}</ul>` : '<p class="ef-empty">沒有符合篩選條件的機械種類。</p>'}`;
}

function typePreviewOf(type, extras) {
  const pending = extras?.typePreview;
  if (pending === null) return null;
  if (pending?.dataUrl) return pending;
  return type?.preview?.dataUrl ? type.preview : null;
}

function typeMark(code, preview) {
  const src = resolveMedia(preview?.dataUrl || '');
  if (src) return `<span class="type-preview"><img src="${esc(src)}" alt=""></span>`;
  return `<span class="type-preview is-empty">${esc(code || '代號')}</span>`;
}

function renderMachineCodes(state, type, query, extras) {
  let scope = type ? state.machines.filter((item) => item.type === type.code) : state.machines.slice();
  if (query.company) scope = scope.filter((item) => item.company === query.company);
  if (query.discipline) scope = scope.filter((item) => item.discipline === query.discipline);
  let rows = scope.slice();
  if (query.status) rows = rows.filter((item) => item.status === query.status);

  const sortBy = query.sort || 'code';
  const sorted = rows.slice().sort((a, b) => {
    if (sortBy === 'hours') return (Number(b.hours) || 0) - (Number(a.hours) || 0);
    if (sortBy === 'site') return String(a.site).localeCompare(String(b.site)) || a.code.localeCompare(b.code);
    if (sortBy === 'year') return (Number(b.yearMade) || 0) - (Number(a.yearMade) || 0) || a.code.localeCompare(b.code);
    return a.code.localeCompare(b.code, undefined, { numeric: true });
  });
  const mode = extras.viewMode || 'cards';
  const pageSize = 24;
  const searchTerm = String(extras.q || '').trim().toLowerCase();
  const showAll = query.all === '1' || Boolean(searchTerm) || sorted.length <= pageSize;
  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const currentPage = Math.min(totalPages, Math.max(1, Number(query.page) || 1));
  const paged = showAll ? sorted : sorted.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const countOf = (match) => scope.filter(match).length;
  const title = type ? type.name : [query.company, query.discipline, query.status].filter(Boolean).join(' · ') || '全機隊名冊';
  const en = type ? `${type.code} // ${type.en || 'UNITS'}` : 'ALL FLEET UNITS';
  const registerHref = type ? `#/machines/new?type=${esc(type.code)}` : '#/machines/new';

  const sortOptions = [
    ['code', '排序：編號 A→Z'],
    ['hours', '排序：機鐘 高→低'],
    ['site', '排序：所在地盤'],
    ['year', '排序：出廠年份 新→舊'],
  ]
    .map(([v, label]) => `<option value="${v}"${sortBy === v ? ' selected' : ''}>${label}</option>`)
    .join('');

  const companyOptions = [['', '全部公司'], ...COMPANIES.map((c) => [c, c])]
    .map(([v, label]) => `<option value="${esc(v)}"${(query.company || '') === v ? ' selected' : ''}>${esc(label)}</option>`)
    .join('');

  let listContent = '';
  if (paged.length) {
    if (mode === 'table') {
      const trs = paged
        .map((m) => {
          const t = typeOf(m.type, state);
          const eng = (state.engines || []).find((e) => e.mountedMachineId === m.id);
          const dueCerts = (state.certificates || []).filter(
            (c) => c.machineId === m.id && ['due', 'expired'].includes(certTiming(c).state),
          ).length;
          return `<tr data-search-row data-href="#/machines/${esc(m.code)}">
            <td><a class="ef-tag" href="#/machines/${esc(m.code)}">${esc(m.code)}</a></td>
            <td>${esc(t?.short || m.type)}</td>
            <td><strong><a href="#/machines/${esc(m.code)}">${esc(m.manufacturer)} ${esc(m.model)}</a></strong></td>
            <td>${esc(m.company)} · ${esc(m.discipline)}</td>
            <td>${esc(m.site)}</td>
            <td>${eng ? `<a class="ef-chip" href="#/engines/${esc(eng.code)}">${esc(eng.code)}</a>` : '<span class="ef-field">—</span>'}</td>
            <td>${dueCerts ? `<span class="ef-state is-alert">預警 ${dueCerts}</span>` : '<span class="ef-field">正常</span>'}</td>
            <td><span class="ef-state ${stateClass(m.status)}">${esc(m.status)}</span></td>
            <td class="num">${num(m.hours)} h</td>
          </tr>`;
        })
        .join('');
      listContent = `<div class="ef-panel ef-table-wrap"><table class="ef-table">
        <thead><tr><th>編號</th><th>機種</th><th>廠商與型號</th><th>公司 / 工程</th><th>所在地盤</th><th>掛載引擎</th><th>證書</th><th>狀態</th><th class="num">累計機鐘</th></tr></thead>
        <tbody>${trs}</tbody>
      </table></div>`;
    } else {
      const cards = paged
        .map((m, idx) => {
          const t = typeOf(m.type, state);
          const eng = (state.engines || []).find((e) => e.mountedMachineId === m.id);
          const dueCerts = (state.certificates || []).filter(
            (c) => c.machineId === m.id && ['due', 'expired'].includes(certTiming(c).state),
          ).length;
          const alert = m.status === '維修中' || dueCerts > 0;
          const animDelay = Math.min(idx, 10);
          return `<li class="unit-card hud-corner${alert ? ' is-alert' : ''} ef-in-come" style="--i:${animDelay}" data-search-row>
            <div class="unit-head">
              <a class="ef-tag${alert ? ' is-current' : ''}" href="#/machines/${esc(m.code)}">${esc(m.code)}</a>
              <span class="ef-state ${stateClass(m.status)}">${esc(m.status)}</span>
            </div>
            <div>
              <h3 class="unit-title"><a href="#/machines/${esc(m.code)}">${esc(m.manufacturer)} ${esc(m.model)}</a></h3>
              <p class="unit-sub">${esc(t?.name || m.type)} · ${esc(m.yearMade)} 出廠 · S/N ${esc(m.serial)}</p>
            </div>
            <div class="unit-meta">
              <div><small>Site 地盤</small><strong>${esc(m.site)}</strong></div>
              <div><small>Company 公司</small><strong>${esc(m.company)} · ${esc(m.discipline)}</strong></div>
              <div><small>Runtime 機鐘</small><strong>${num(m.hours)} 小時</strong></div>
              <div><small>Engine 引擎</small><strong>${eng ? eng.code : '未掛載'}</strong></div>
            </div>
            <div class="unit-foot">
              ${dueCerts ? `<a class="ef-state is-alert" href="#/machines/${esc(m.code)}">證書續期預警 ×${dueCerts}</a>` : '<span class="ef-field">證書合規有效</span>'}
              <span class="ef-actions">
                <a class="ef-btn small" href="#/map?at=${esc(m.code)}">地圖</a>
                <a class="ef-btn small go" href="#/machines/${esc(m.code)}">檔案</a>
              </span>
            </div>
          </li>`;
        })
        .join('');
      listContent = `<ul class="machine-grid">${cards}</ul>`;
    }
  }

  const pager = sorted.length > pageSize && !searchTerm
    ? `<div class="pager-bar">
        <span class="ef-field">${showAll ? `顯示全部 ${sorted.length} 台` : `第 ${currentPage} / ${totalPages} 頁 · 顯示 ${(currentPage - 1) * pageSize + 1}–${Math.min(currentPage * pageSize, sorted.length)} / 共 ${sorted.length} 台`}</span>
        <span class="ef-actions">
          ${!showAll ? `<button class="ef-btn small" type="button" data-act="filter" data-key="page" data-value="${Math.max(1, currentPage - 1)}"${currentPage <= 1 ? ' disabled' : ''}>← 上一頁</button>
          <button class="ef-btn small" type="button" data-act="filter" data-key="page" data-value="${Math.min(totalPages, currentPage + 1)}"${currentPage >= totalPages ? ' disabled' : ''}>下一頁 →</button>
          <button class="ef-btn small" type="button" data-act="filter" data-key="all" data-value="1">顯示全部 (${sorted.length})</button>` : `<button class="ef-btn small" type="button" data-act="filter" data-key="all" data-value="">恢復分頁 (每頁 ${pageSize} 台)</button>`}
        </span>
      </div>`
    : '';

  return `<p class="ef-crumb"><a href="#/machines">機械種類</a><span>${esc(title)}</span></p>
    ${head(title, en, `共 ${scope.length} 台`)}
    <div class="view-toolbar">
      ${searchBox('即時搜尋百台機械編號、廠商、型號、序列號或地盤...', extras.q)}
      <div class="toolbar-right">
        <select data-repair-filter="company" aria-label="篩選公司" style="height:2.25rem;padding:0 0.6rem;border:1px solid var(--ef-rule);background:var(--ef-panel);color:var(--ef-ink);font:inherit;font-size:0.8rem;font-weight:700">${companyOptions}</select>
        <select data-repair-filter="sort" aria-label="排序方式" style="height:2.25rem;padding:0 0.6rem;border:1px solid var(--ef-rule);background:var(--ef-panel);color:var(--ef-ink);font:inherit;font-size:0.8rem;font-weight:700">${sortOptions}</select>
        <div class="mode-toggle" role="group" aria-label="檢視模式">
          <button type="button" aria-pressed="${mode === 'cards'}" data-act="view-mode" data-mode="cards">戰術卡片</button>
          <button type="button" aria-pressed="${mode === 'table'}" data-act="view-mode" data-mode="table">數據表格</button>
        </div>
        <a class="ef-btn go" href="${registerHref}">+ 登記機械</a>
        <button class="ef-btn" type="button" data-act="export-csv" data-kind="machines">匯出 CSV</button>
      </div>
    </div>
    ${chipRow('狀態', [['', '全部', scope.length], ...STATUSES.map((status) => [status, status, countOf((item) => item.status === status)])], 'status', query.status || '')}
    <div id="list-slot">${listContent}</div>
    ${pager}
    <p class="ef-empty" id="list-empty" ${sorted.length ? 'hidden' : ''}>${type ? '這類還沒有符合的機械。' : '沒有符合條件的機械。'}</p>`;
}

function machineSilhouetteSvg(typeCode) {
  if (typeCode === 'CC' || typeCode === 'SC') {
    return `<svg class="dossier-silhouette dossier-silhouette-cc" viewBox="16 14 220 250" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <!-- Crawler Undercarriage -->
      <rect x="44" y="232" width="128" height="24" rx="12" fill="currentColor" fill-opacity="0.1"/>
      <rect x="52" y="237" width="112" height="14" rx="7" fill="var(--ef-panel)" stroke-width="1.2"/>
      <circle cx="62" cy="244" r="5" fill="currentColor" fill-opacity="0.22"/>
      <circle cx="80" cy="244" r="4" fill="currentColor" fill-opacity="0.16"/>
      <circle cx="96" cy="244" r="4" fill="currentColor" fill-opacity="0.16"/>
      <circle cx="112" cy="244" r="4" fill="currentColor" fill-opacity="0.16"/>
      <circle cx="128" cy="244" r="4" fill="currentColor" fill-opacity="0.16"/>
      <circle cx="144" cy="244" r="4" fill="currentColor" fill-opacity="0.16"/>
      <circle cx="156" cy="244" r="5" fill="currentColor" fill-opacity="0.22"/>
      <!-- Slewing Ring -->
      <rect x="82" y="224" width="48" height="8" fill="currentColor" fill-opacity="0.18"/>
      <!-- Counterweight Stack -->
      <rect x="28" y="180" width="22" height="44" rx="2" fill="currentColor" fill-opacity="0.16"/>
      <line x1="28" y1="194" x2="50" y2="194" stroke-width="1.1"/>
      <line x1="28" y1="208" x2="50" y2="208" stroke-width="1.1"/>
      <!-- Upper House & Machinery Deck -->
      <path d="M50 186 H132 L144 196 V224 H50 Z" fill="currentColor" fill-opacity="0.08"/>
      <rect x="114" y="196" width="24" height="18" rx="1.5" fill="var(--ef-panel)" stroke-width="1.3"/>
      <line x1="56" y1="210" x2="106" y2="210" stroke-width="1" stroke-dasharray="4 3"/>
      <!-- A-Frame Gantry & Pendant Cables -->
      <path d="M56 186 L68 156 L84 186" stroke-width="1.6"/>
      <line x1="68" y1="156" x2="212" y2="32" stroke-width="1.2"/>
      <line x1="68" y1="156" x2="216" y2="38" stroke-width="1"/>
      <!-- Lattice Boom -->
      <path d="M98 192 L208 26 L220 34 L118 202 Z" fill="currentColor" fill-opacity="0.06" stroke-width="1.8"/>
      <path d="M110 182 L128 186 L124 162 L142 164 L138 140 L156 142 L152 118 L170 120 L166 96 L184 98 L180 74 L198 76 L194 52 L212 54" stroke-width="1.15"/>
      <!-- Boom Head Sheave -->
      <circle cx="215" cy="31" r="6" fill="var(--ef-panel)" stroke-width="1.6"/>
      <circle cx="215" cy="31" r="2" fill="currentColor"/>
      <!-- Hoist Ropes -->
      <line x1="212" y1="37" x2="212" y2="112" stroke-width="1.3"/>
      <line x1="218" y1="37" x2="218" y2="112" stroke-width="1.3"/>
      <!-- Yellow Hook Block -->
      <path d="M206 112 H224 V130 L218 138 H212 L206 130 Z" fill="var(--ef-signal)" stroke="currentColor" stroke-width="1.6"/>
      <circle cx="215" cy="121" r="3" fill="var(--ef-on-signal)" stroke="none"/>
      <path d="M215 138 V146 C215 151 221 152 221 147 C221 144 218 143 218 143" stroke-width="2"/>
    </svg>`;
  }
  if (['RCD', 'BG', 'SD', 'P', 'TD', 'PR', 'HH', 'VH', 'SL'].includes(typeCode)) {
    return `<svg class="dossier-silhouette" viewBox="0 0 280 220" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
      <rect x="64" y="168" width="104" height="22" rx="9" fill="currentColor" fill-opacity="0.14"/>
      <rect x="76" y="130" width="76" height="38" fill="currentColor" fill-opacity="0.1"/>
      <rect x="170" y="24" width="16" height="166" fill="currentColor" fill-opacity="0.08"/>
      <rect x="160" y="84" width="36" height="28" fill="var(--ef-signal)" stroke="currentColor"/>
      <line x1="152" y1="134" x2="170" y2="66" stroke-dasharray="4 3"/>
    </svg>`;
  }
  if (['EX', 'EVEX', 'DTEX', 'HL', 'EVHL'].includes(typeCode)) {
    return `<svg class="dossier-silhouette" viewBox="0 0 280 220" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
      <rect x="52" y="168" width="92" height="22" rx="9" fill="currentColor" fill-opacity="0.14"/>
      <path d="M64 168V130H128V168" fill="currentColor" fill-opacity="0.1"/>
      <path d="M124 142L174 72L218 106L204 156" stroke-width="4" stroke-linejoin="round"/>
      <path d="M196 156H216L208 182Z" fill="var(--ef-signal)" stroke="currentColor"/>
    </svg>`;
  }
  return `<svg class="dossier-silhouette" viewBox="0 0 280 220" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
    <rect x="56" y="84" width="168" height="82" fill="currentColor" fill-opacity="0.08"/>
    <rect x="72" y="100" width="64" height="46" fill="currentColor" fill-opacity="0.12"/>
    <rect x="150" y="100" width="58" height="18" fill="var(--ef-signal)" stroke="currentColor"/>
    <line x1="150" y1="134" x2="208" y2="134" stroke-dasharray="6 4"/>
    <line x1="40" y1="166" x2="240" y2="166" stroke-width="2.5"/>
  </svg>`;
}

const DOSSIER_ICONS = {
  clock: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="8" cy="8" r="6"/><path d="M8 4.8V8l2.2 1.4"/></svg>',
  pin: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M8 14s4.5-4.1 4.5-7.6a4.5 4.5 0 1 0-9 0C3.5 9.9 8 14 8 14Z"/><circle cx="8" cy="6.4" r="1.5"/></svg>',
  calendar: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="2.2" y="3.2" width="11.6" height="10.6" rx="1.2"/><path d="M2.2 6.6h11.6M5.4 1.8v2.6M10.6 1.8v2.6"/></svg>',
  factory: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2 14V7.5l4 2.2V7.5l4 2.2V3h4v11H2Z"/></svg>',
  tag: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2.2 8.2V2.6h5.6l6 6-5.6 5.6-6-6Z"/><circle cx="5.4" cy="5.6" r="1"/></svg>',
  barcode: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2.5 3.5v9M5.2 3.5v9M8 3.5v9M11.2 3.5v9M13.5 3.5v9"/></svg>',
  status: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="8" cy="8" r="5.5"/><path d="M8 5v3l2 1.2"/></svg>',
  ruler: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3 13 13 3M6.2 6.2l1.6 1.6M8.8 3.6l1.6 1.6M3.6 8.8l1.6 1.6"/></svg>',
  weight: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M5.5 5.5a2.5 2.5 0 0 1 5 0M3 13.5l1.2-7h7.6l1.2 7H3Z"/></svg>',
  load: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M8 2v4M5.5 6h5v3.5L8 11.5 5.5 9.5V6ZM8 11.5v1.6a1.5 1.5 0 1 0 1.5 1.5"/></svg>',
  power: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M9 1.8 3.8 9h4l-1 5.2L12.2 7h-4L9 1.8Z"/></svg>',
  gear: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="8" cy="8" r="2.5"/><path d="M8 1.8v1.7M8 12.5v1.7M1.8 8h1.7M12.5 8h1.7M3.6 3.6l1.2 1.2M11.2 11.2l1.2 1.2M12.4 3.6l-1.2 1.2M4.8 11.2l-1.2 1.2"/></svg>',
};

function renderMachinePmAdvisor(machine) {
  const pm = machinePmInfo(machine);
  if (!pm) return '';
  const statusBadge = pm.overdue
    ? `<span class="ef-state is-alert">已超期 ${num(Math.abs(pm.remaining))} 小時</span>`
    : pm.dueSoon
      ? `<span class="ef-state is-alert">即將到達 · 餘 ${num(pm.remaining)} 小時</span>`
      : `<span class="ef-field">距離下次保養尚餘 ${num(pm.remaining)} 小時</span>`;
  const listHtml = pm.tier.checklist.map((item) => `<li>${esc(item)}</li>`).join('');
  return `<section class="ef-panel hud-corner pm-advisor">
    <h2 class="dossier-panel-head">
      <span class="ef-pair">
        <span class="ef-eyebrow slash">Preventive Maintenance // 機鐘分級保養建議</span>
        <span>${esc(pm.tier.name)}</span>
      </span>
      <a class="ef-btn small go" href="#/repairs/new?machine=${esc(machine.code)}&pm=${esc(pm.tier.code)}">+ 按此級別開立保養單</a>
    </h2>
    <div class="pm-advisor-top">
      <span class="pm-tier-badge is-tier-${pm.tier.code.toLowerCase()}">${esc(pm.tier.short)}</span>
      <span class="ef-field">目標里程碑：<strong>${num(pm.nextAt)} 小時</strong>（目前 ${num(pm.current)} 小時）</span>
      ${statusBadge}
    </div>
    <div class="ef-progress" role="progressbar" aria-valuenow="${Math.round(pm.share * 100)}" style="--p:${pm.share.toFixed(3)}; margin: 0.65rem 0 0.75rem">
      <span class="ef-eyebrow">本輪 250h 保養週期進度 (${num(pm.lastAt)} → ${num(pm.nextAt)}h)</span>
      <span class="ef-field">${Math.round(pm.share * 100)}%</span>
      <i></i>
    </div>
    <p class="pm-advisor-summary">${esc(pm.tier.summary)} — 建議檢修項目：</p>
    <ul class="pm-checklist">${listHtml}</ul>
  </section>`;
}

function specMeta(label) {
  const map = {
    主臂長度: { en: 'Main Boom', cat: '尺寸尺度', tone: 'dim', icon: 'ruler', note: '標準配置' },
    副臂長度: { en: 'Jib Length', cat: '尺寸尺度', tone: 'dim', icon: 'ruler', note: '可選附屬配置' },
    配重: { en: 'Counterweight', cat: '重量自重', tone: 'weight', icon: 'weight', note: '標準配重配置' },
    安全操作負荷: { en: 'SWL', cat: '作業負荷', tone: 'load', icon: 'load', note: '最大額定負荷' },
    最大鑽徑: { en: 'Max Diameter', cat: '尺寸尺度', tone: 'dim', icon: 'ruler', note: '標準鑽頭配置' },
    最大樁徑: { en: 'Max Pile Dia.', cat: '尺寸尺度', tone: 'dim', icon: 'ruler', note: '標準樁徑範圍' },
    最大深度: { en: 'Max Depth', cat: '作業範圍', tone: 'dim', icon: 'ruler', note: '最大額定深度' },
    最大鑽深: { en: 'Max Drill Depth', cat: '作業範圍', tone: 'dim', icon: 'ruler', note: '標準鑽桿配置' },
    最大鑽探深度: { en: 'Max Core Depth', cat: '作業範圍', tone: 'dim', icon: 'ruler', note: '地質鑽探上限' },
    桅杆高度: { en: 'Mast Height', cat: '尺寸尺度', tone: 'dim', icon: 'ruler', note: '展開作業高度' },
    最大扭矩: { en: 'Max Torque', cat: '動力性能', tone: 'power', icon: 'power', note: '額定輸出扭矩' },
    扭矩: { en: 'Torque', cat: '動力性能', tone: 'power', icon: 'power', note: '額定輸出扭矩' },
    套管直徑: { en: 'Casing Dia.', cat: '尺寸尺度', tone: 'dim', icon: 'ruler', note: '適用鋼套管' },
    最大套管徑: { en: 'Max Casing', cat: '尺寸尺度', tone: 'dim', icon: 'ruler', note: '適用最大套管' },
    拔管力: { en: 'Extraction Force', cat: '作業負荷', tone: 'load', icon: 'load', note: '最大液壓拔力' },
    鏟斗容量: { en: 'Bucket Capacity', cat: '作業負荷', tone: 'load', icon: 'load', note: '標準土方斗' },
    整機重量: { en: 'Operating Weight', cat: '重量自重', tone: 'weight', icon: 'weight', note: '含標準工作裝置' },
    錘頭重量: { en: 'Chisel Weight', cat: '重量自重', tone: 'weight', icon: 'weight', note: '液壓破碎錘配置' },
    衝擊能量: { en: 'Impact Energy', cat: '動力性能', tone: 'power', icon: 'power', note: '單次額定衝擊' },
    出風量: { en: 'Free Air Delivery', cat: '動力性能', tone: 'power', icon: 'power', note: '額定連續排氣量' },
    風壓: { en: 'Working Pressure', cat: '動力性能', tone: 'power', icon: 'power', note: '標準工作氣壓' },
    額定容量: { en: 'Prime Power', cat: '動力性能', tone: 'power', icon: 'power', note: '連續發電額定輸出' },
    輸出電壓: { en: 'Output Voltage', cat: '動力性能', tone: 'power', icon: 'power', note: '三相工業供電' },
    功率: { en: 'Rated Power', cat: '動力性能', tone: 'power', icon: 'power', note: '額定輸出功率' },
    排量: { en: 'Displacement', cat: '引擎本體', tone: 'dim', icon: 'gear', note: '氣缸總排氣量' },
    機油更換週期: { en: 'Oil PM Interval', cat: '保養週期', tone: 'load', icon: 'clock', note: '建議定期保養間隔' },
    下次保養剩餘: { en: 'PM Remaining', cat: '保養狀態', tone: 'weight', icon: 'status', note: '距下次換油倒數' },
    廢氣排放標準: { en: 'Emission Std.', cat: '環保合規', tone: 'load', icon: 'status', note: 'NRMM / 排放級別' },
    大維修年份: { en: 'Last Overhaul', cat: '維修履歷', tone: 'weight', icon: 'calendar', note: '最近一次大修記錄' },
    下次大維修年份: { en: 'Next Overhaul', cat: '維修履歷', tone: 'dim', icon: 'calendar', note: '預計下次大修年份' },
    車頭序號: { en: 'Engine S/N', cat: '動力核心', tone: 'power', icon: 'barcode', note: '機組引擎出廠序號' },
    '適用機型／狀況': { en: 'Usage / Status', cat: '配套用途', tone: 'dim', icon: 'gear', note: '對應配套機組或狀態' },
    新款分油器: { en: 'Oil Distributor', cat: '液壓改裝', tone: 'power', icon: 'gear', note: '分油器升級記錄' },
    直起火牛: { en: 'Direct PSU', cat: '電氣配置', tone: 'power', icon: 'power', note: '火牛供電配置' },
    動力站型號: { en: 'Power Pack', cat: '動力配套', tone: 'power', icon: 'power', note: '配套液壓動力站' },
    動力站序號: { en: 'PP Serial', cat: '動力配套', tone: 'misc', icon: 'barcode', note: '動力站出廠編號' },
    引擎型號: { en: 'Engine Model', cat: '動力核心', tone: 'power', icon: 'power', note: '裝配引擎型號' },
    引擎編號: { en: 'Engine No.', cat: '動力核心', tone: 'misc', icon: 'barcode', note: '引擎機身序號' },
    鉗身序號: { en: 'Clamp S/N', cat: '配套機身', tone: 'weight', icon: 'barcode', note: '對應震動錘鉗身序號' },
    備註: { en: 'Remarks', cat: '檔案備註', tone: 'misc', icon: 'tag', note: '機械部備忘記錄' },
  };
  return map[label] || { en: '', cat: '技術規格', tone: 'misc', icon: 'gear', note: '設備登記參數' };
}

function renderMachine(state, machine, extras = {}) {
  if (!machine) return missingRecord('機械', '#/machines');
  const type = typeOf(machine.type, state);
  const repairs = state.repairs.filter((item) => item.assetKind !== 'engine' && item.machineId === machine.id);
  const openRepairsCount = repairs.filter((r) => r.status === 'open').length;
  const certs = state.certificates.filter((item) => item.machineId === machine.id);
  const expiredCerts = certs.filter((c) => certTiming(c).state === 'expired');
  const dueCerts = certs.filter((c) => certTiming(c).state === 'due');
  const dueCertsCount = expiredCerts.length + dueCerts.length;
  const docs = state.documents.filter((item) => item.machineId === machine.id);
  const logs = (state.hourLogs || [])
    .filter((h) => h.machineId === machine.id)
    .slice()
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const discipline = DISCIPLINES.find((item) => item.code === machine.discipline);
  const engineCard = engineOnMachine(state, machine);
  const activeTab = ['specs', 'repairs', 'papers', 'library'].includes(extras.dossierTab) ? extras.dossierTab : 'specs';
  const libRows = libraryPhotos(machine);
  const specsExpanded = Boolean(extras.specsExpanded);

  // Build Alert Strip (expired/due certs + open repairs)
  const alertParts = [];
  if (expiredCerts.length) {
    const names = expiredCerts
      .slice(0, 3)
      .map((c) => certForm(c.form)?.name || c.form)
      .join('、');
    const more = expiredCerts.length > 3 ? '等' : '';
    alertParts.push(`此設備有 <strong>${expiredCerts.length} 份證書已過期</strong>（${esc(names)}${more}）`);
  } else if (dueCerts.length) {
    const names = dueCerts
      .slice(0, 3)
      .map((c) => certForm(c.form)?.name || c.form)
      .join('、');
    alertParts.push(`此設備有 <strong>${dueCerts.length} 份證書即將到期</strong>（${esc(names)}）`);
  }
  if (openRepairsCount) {
    alertParts.push(`<strong>${openRepairsCount} 項維修工單進行中</strong>`);
  }
  const alertTargetTab = expiredCerts.length || dueCerts.length ? 'papers' : 'repairs';
  const alertBanner = alertParts.length
    ? `<div class="dossier-alert-bar" role="status">
        <div class="dossier-alert-text">
          <span class="dossier-alert-ico" aria-hidden="true">▲</span>
          <span>注意：${alertParts.join(' <span class="dossier-alert-sep">|</span> ')}</span>
        </div>
        <button type="button" class="dossier-alert-btn" data-act="dossier-tab" data-tab="${alertTargetTab}">立即查閱 →</button>
      </div>`
    : '';

  // Status badge(s) in header
  const statusTone =
    machine.status === '維修中' ? 'is-warn' : machine.status === '運作中' ? 'is-ok' : machine.status === '停用' ? 'is-danger' : 'is-muted';
  const secondarySitePill =
    machine.status === '維修中' && machine.site && machine.site !== '屯門工場'
      ? '<span class="dossier-pill is-ok-soft">運作中</span>'
      : '';

  // Build Tab Content
  let tabContent = '';
  if (activeTab === 'specs') {
    const specs = specRowsOf(state, machine);
    const extraSpecs = [
      { label: '所屬公司', en: 'Owner', value: machine.company, unit: '', cat: '歸屬編制', tone: 'misc', icon: 'factory', note: '機械資產歸屬' },
      { label: '工程類別', en: 'Discipline', value: `${machine.discipline} ${discipline?.name || ''}`.trim(), unit: '', cat: '作業分類', tone: 'load', icon: 'gear', note: discipline?.en || '' },
      { label: '地盤座標', en: 'GPS Telemetry', value: machine.lat && machine.lng ? `${Number(machine.lat).toFixed(3)}, ${Number(machine.lng).toFixed(3)}` : '—', unit: '', cat: '地理定位', tone: 'dim', icon: 'pin', note: machine.site || '' },
      { label: '機種代號', en: 'Asset Class', value: `${machine.type} ${type?.name || ''}`.trim(), unit: '', cat: '資產分類', tone: 'weight', icon: 'tag', note: type?.en || '' },
    ];

    const specRowsHtml = specs.length
      ? specs
          .map((row) => {
            const val = String(row.value || '').trim();
            const unit = val && row.unit ? ` ${row.unit}` : '';
            const meta = specMeta(row.label);
            const labelEn = meta.en ? ` <span class="spec-en">(${esc(meta.en)})</span>` : '';
            return `<tr>
              <td class="spec-col-name"><span class="d-ico" aria-hidden="true">${DOSSIER_ICONS[meta.icon] || DOSSIER_ICONS.gear}</span><span>${esc(row.label)}${labelEn}</span></td>
              <td class="spec-col-val"><strong>${val ? `${esc(val)}${esc(unit)}` : '—'}</strong></td>
              <td class="spec-col-cat"><span class="spec-cat-tag is-${meta.tone}">${esc(meta.cat)}</span></td>
              <td class="spec-col-note">${esc(meta.note)}</td>
            </tr>`;
          })
          .join('')
      : `<tr><td colspan="4" class="spec-empty-cell">尚未設定機種專屬規格，點擊上方「參數設置」即可新增。</td></tr>`;

    const extraRowsHtml = specsExpanded
      ? extraSpecs
          .map(
            (row) => `<tr class="is-extra-spec">
              <td class="spec-col-name"><span class="d-ico" aria-hidden="true">${DOSSIER_ICONS[row.icon] || DOSSIER_ICONS.gear}</span><span>${esc(row.label)} <span class="spec-en">(${esc(row.en)})</span></span></td>
              <td class="spec-col-val"><strong>${esc(row.value)}</strong></td>
              <td class="spec-col-cat"><span class="spec-cat-tag is-${row.tone}">${esc(row.cat)}</span></td>
              <td class="spec-col-note">${esc(row.note)}</td>
            </tr>`,
          )
          .join('')
      : '';

    let hoursBody = '<p class="ef-empty" style="margin:0.75rem 0 0">尚無打卡紀錄。點擊上方「+ 紀錄機鐘」即可新增第一筆運行時數。</p>';
    if (logs.length) {
      const recent = logs.slice(-12);
      const maxRun = Math.max(1, ...recent.map((l) => Number(l.runHours) || 0));
      const slimBars = recent
        .map((l) => {
          const v = Math.max(0.18, (Number(l.runHours) || 0) / maxRun).toFixed(3);
          return `<li style="--v:${v}" title="${esc(fmtDate(l.date))}：+${num(l.runHours)} 小時">
            <b>${num(l.runHours)}h</b>
            <span>${esc(l.date.slice(5).replace('-', '.'))}</span>
          </li>`;
        })
        .join('');
      const logItems = logs
        .slice()
        .reverse()
        .slice(0, 12)
        .map(
          (l) => `<li>
            <span class="ef-field">${esc(fmtDate(l.date))}</span>
            <span class="ef-field hour-log-range">${num(l.previous)} → ${num(l.reading)}</span>
            <span class="hour-delta-pill">+${num(l.runHours)}h</span>
            <span class="ef-field hour-log-status">${l.replaced ? '<span class="ef-state is-alert">換新錶</span>' : '正常打卡'}</span>
          </li>`,
        )
        .join('');
      hoursBody = `<div class="dossier-hours-split">
        <div class="slim-chart-wrap">
          <span class="ef-eyebrow slash">Runtime Telemetry // 近次稼動時數</span>
          <ol class="ef-bars-slim">${slimBars}</ol>
        </div>
        <ul class="hour-log-list">${logItems}</ul>
      </div>`;
    }

    tabContent = `<section class="ef-panel hud-corner dossier-unified-panel">
        <h2 class="dossier-panel-head">
          <span class="ef-pair"><span class="ef-eyebrow slash">Telemetry &amp; Specifications</span><span>通用數據與機械規格</span></span>
        </h2>
        <div class="dossier-specs-split">
          <div class="dossier-subblock">
            <div class="dossier-subhead">
              <div class="dossier-subhead-left">
                <h3>通用數據</h3>
                <span class="dossier-mini-pill">設備基本檔案</span>
              </div>
            </div>
            <div class="dossier-table-wrap">
              <table class="dossier-data-table">
                <thead>
                  <tr><th>資料項目</th><th class="num-col">當前數值</th></tr>
                </thead>
                <tbody>
                  <tr><td><span class="d-ico" aria-hidden="true">${DOSSIER_ICONS.clock}</span>累計運行機鐘</td><td class="num-col" data-fx-load><strong>${num(machine.hours)} 小時</strong></td></tr>
                  <tr><td><span class="d-ico" aria-hidden="true">${DOSSIER_ICONS.pin}</span>所在地盤</td><td class="num-col"><strong>${esc(machine.site)}</strong></td></tr>
                  <tr><td><span class="d-ico" aria-hidden="true">${DOSSIER_ICONS.calendar}</span>出廠年份</td><td class="num-col"><strong>${esc(machine.yearMade)}</strong></td></tr>
                  <tr><td><span class="d-ico" aria-hidden="true">${DOSSIER_ICONS.factory}</span>製造商</td><td class="num-col"><strong>${esc(machine.manufacturer)}</strong></td></tr>
                  <tr><td><span class="d-ico" aria-hidden="true">${DOSSIER_ICONS.tag}</span>型號</td><td class="num-col"><strong>${esc(machine.model)}</strong></td></tr>
                  <tr><td><span class="d-ico" aria-hidden="true">${DOSSIER_ICONS.barcode}</span>序列號</td><td class="num-col"><strong class="ef-field">${esc(machine.serial)}</strong></td></tr>
                  <tr><td><span class="d-ico" aria-hidden="true">${DOSSIER_ICONS.status}</span>狀態</td><td class="num-col"><span class="dossier-pill ${statusTone}">${esc(machine.status)}</span></td></tr>
                </tbody>
              </table>
            </div>
          </div>

          <div class="dossier-subblock">
            <div class="dossier-subhead">
              <div class="dossier-subhead-left">
                <h3>機械規格</h3>
              </div>
              <div class="dossier-subhead-acts">
                <a class="dossier-sub-btn" href="#/machines/${esc(machine.code)}/edit"><span class="d-ico" aria-hidden="true">${DOSSIER_ICONS.gear}</span>參數設置</a>
                <button type="button" class="dossier-sub-btn" data-act="toggle-specs">${specsExpanded ? '收合全部規格 ↑' : '展開全部規格 →'}</button>
              </div>
            </div>
            <div class="dossier-table-wrap">
              <table class="dossier-spec-table">
                <thead>
                  <tr><th>參數項目</th><th class="num-col">當前數值</th><th>分類</th><th>備註</th></tr>
                </thead>
                <tbody>
                  ${specRowsHtml}
                  ${extraRowsHtml}
                </tbody>
              </table>
              <button type="button" class="dossier-spec-expand-bar" data-act="toggle-specs">
                <span>${specsExpanded ? '⌃ 收合額外技術規格' : `⌄ 展開其餘 ${extraSpecs.length} 項技術規格（所屬公司、工程類別、地盤座標等）`}</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      <section class="ef-panel hud-corner dossier-meter-panel">
        <h2 class="dossier-panel-head">
          <span class="ef-pair"><span class="ef-eyebrow slash">Meter History</span><span>機鐘打卡與稼動趨勢</span></span>
          <a class="ef-btn small dossier-act-dark" href="#/hours?machine=${esc(machine.code)}">+ 紀錄機鐘</a>
        </h2>
        ${hoursBody}
      </section>
      ${renderMachinePmAdvisor(machine)}`;
  } else if (activeTab === 'repairs') {
    tabContent = `<section class="ef-panel hud-corner">
      <h2>
        <span class="ef-pair"><span class="ef-eyebrow slash">Work Orders</span><span>維修工單紀錄 (${repairs.length})</span></span>
        <a class="ef-btn small go" href="#/repairs/new?machine=${esc(machine.code)}">+ 填寫維修</a>
      </h2>
      ${repairs.length ? `<ul class="ef-records">${repairs.map((item, idx) => repairRecord(state, item, idx === 0)).join('')}</ul>` : '<p class="ef-empty">這台機械目前沒有維修紀錄。</p>'}
    </section>`;
  } else if (activeTab === 'papers') {
    tabContent = `<div class="dossier-papers-grid">
      <section class="ef-panel hud-corner">
        <h2>
          <span class="ef-pair"><span class="ef-eyebrow slash">Certificates</span><span>法定及環保證書 (${certs.length})</span></span>
          <a class="ef-btn small" href="#/papers/cert/new?machine=${esc(machine.code)}">+ 加證書</a>
        </h2>
        ${certs.length ? `<ul class="ef-records">${certs.map((item) => certRecord(state, item)).join('')}</ul>` : '<p class="ef-empty">這台機械尚未登記證書。</p>'}
      </section>
      <section class="ef-panel hud-corner">
        <h2>
          <span class="ef-pair"><span class="ef-eyebrow slash">Technical Docs</span><span>技術圖紙與說明文件 (${docs.length})</span></span>
          <a class="ef-btn small" href="#/papers/doc/new?machine=${esc(machine.code)}">+ 加文件</a>
        </h2>
        ${docs.length ? `<ul class="ef-records">${docs.map((item) => docRecord(item)).join('')}</ul>` : '<p class="ef-empty">這台機械尚未上傳說明書或工程圖紙。</p>'}
      </section>
    </div>`;
  } else {
    tabContent = `<section class="ef-panel hud-corner dossier-gallery-panel">${photoLibrary(machine, extras)}</section>`;
  }

  const repairTabBadge = openRepairsCount
    ? `<span class="tab-badge is-warn">${openRepairsCount} 進行中</span>`
    : repairs.length
      ? `<span class="tab-badge">${repairs.length}</span>`
      : '';
  const paperTabBadge = expiredCerts.length
    ? `<span class="tab-badge is-danger">${expiredCerts.length} 已過期</span>`
    : dueCerts.length
      ? `<span class="tab-badge is-warn">${dueCerts.length} 將到期</span>`
      : certs.length + docs.length
        ? `<span class="tab-badge">${certs.length + docs.length}</span>`
        : '';
  const libTabBadge = libRows.length ? `<span class="tab-badge">${libRows.length}</span>` : '';

  return `<div class="dossier-page">
      <p class="ef-crumb" style="margin:0"><a href="#/machines">機械設備</a><a href="#/machines/type/${esc(machine.type)}">${esc(type?.name || machine.type)}</a><span>${esc(machine.code)}</span></p>

      <header class="dossier-banner">
        <div class="dossier-banner-inner">
          <div class="dossier-id-group">
            <span class="dossier-code">${esc(machine.code)}</span>
            <div class="dossier-heading">
              <div class="dossier-title-row">
                <h1 tabindex="-1">${esc(machine.manufacturer)} ${esc(machine.model)}</h1>
                <span class="dossier-pill ${statusTone}"><i class="dossier-dot" aria-hidden="true"></i>${esc(machine.status)}</span>
                ${secondarySitePill}
              </div>
              <p class="dossier-meta-line">${esc(type?.name || machine.type)} · ${esc(machine.company)} · ${esc(machine.discipline)} ${esc(discipline?.name || '')} · ${esc(machine.site)} · S/N ${esc(machine.serial)} · ${esc(machine.yearMade)}出廠</p>
            </div>
          </div>
          <div class="dossier-banner-acts">
            <button class="ef-btn small dossier-act-dark" type="button" data-act="print-page">列印 / PDF</button>
            <a class="ef-btn small dossier-act-dark" href="#/map?at=${esc(machine.code)}">地圖定位</a>
            <a class="ef-btn small dossier-act-dark" href="#/machines/${esc(machine.code)}/edit">編輯</a>
            <button class="ef-btn small dossier-act-danger" type="button" data-act="delete-machine" data-id="${esc(machine.id)}">刪除</button>
          </div>
        </div>
        ${alertBanner}
      </header>

      <div class="dossier-grid">
        <aside class="dossier-side">
          <section class="dossier-viewport" aria-label="設備外觀預覽">
            ${bodyPhotos(machine, extras.photoId)}
          </section>

          ${engineCard}
        </aside>

        <div class="dossier-main">
          <div class="dossier-tabs" role="tablist" aria-label="設備檔案分頁">
            <button type="button" class="dossier-tab" role="tab" aria-selected="${activeTab === 'specs'}" data-act="dossier-tab" data-tab="specs">01 規格與數據</button>
            <button type="button" class="dossier-tab" role="tab" aria-selected="${activeTab === 'repairs'}" data-act="dossier-tab" data-tab="repairs">02 維修工單 ${repairTabBadge}</button>
            <button type="button" class="dossier-tab" role="tab" aria-selected="${activeTab === 'papers'}" data-act="dossier-tab" data-tab="papers">03 證書與圖紙 ${paperTabBadge}</button>
            <button type="button" class="dossier-tab" role="tab" aria-selected="${activeTab === 'library'}" data-act="dossier-tab" data-tab="library">04 現場圖片庫 ${libTabBadge}</button>
          </div>
          ${tabContent}
        </div>
      </div>
    </div>`;
}

function bodyPhotos(machine, focusedPhotoId = '') {
  const photos = machine.photos || [];
  const uploadBtn = `<label class="file-btn"><span class="dossier-upload-btn">上傳預覽圖</span><input type="file" accept="image/*" multiple data-photo-for="${esc(machine.id)}" aria-label="上傳預覽圖"></label>`;
  if (!photos.length) {
    return `<div class="dossier-photo-box">${machineSilhouetteSvg(machine.type)}</div>
      <div class="dossier-viewport-bar">
        <div class="dossier-pager">
          <button type="button" class="dossier-page-btn" disabled aria-label="上一張">&lt;</button>
          <span class="dossier-page-num">1/1</span>
          <button type="button" class="dossier-page-btn" disabled aria-label="下一張">&gt;</button>
        </div>
        ${uploadBtn}
      </div>`;
  }
  let idx = photos.findIndex((p) => p.id === focusedPhotoId);
  if (idx < 0) idx = 0;
  const active = photos[idx];
  const activeSrc = resolveMedia(active.dataUrl);
  return `<div class="dossier-photo-box">
      <button type="button" class="dossier-cover-btn" data-act="preview-photo" data-id="${esc(machine.id)}" data-photo="${esc(active.id)}" aria-label="放大預覽圖">
        <img src="${esc(activeSrc)}" alt="${esc(active.name)}">
      </button>
    </div>
    <div class="dossier-viewport-bar">
      <div class="dossier-pager">
        <button type="button" class="dossier-page-btn" data-act="photo-step" data-id="${esc(machine.id)}" data-dir="-1"${idx === 0 ? ' disabled' : ''} aria-label="上一張">&lt;</button>
        <span class="dossier-page-num">${idx + 1}/${photos.length}</span>
        <button type="button" class="dossier-page-btn" data-act="photo-step" data-id="${esc(machine.id)}" data-dir="1"${idx === photos.length - 1 ? ' disabled' : ''} aria-label="下一張">&gt;</button>
      </div>
      ${uploadBtn}
    </div>`;
}

function fmtFileSize(bytes) {
  const n = Number(bytes) || 0;
  if (!n) return '';
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}

function groupLibraryBatches(rows) {
  const map = new Map();
  for (const photo of rows) {
    const key = photo.batchId || `${photo.takenOn || ''}|${photo.note || ''}`;
    if (!map.has(key)) {
      map.set(key, {
        key,
        takenOn: photo.takenOn || '',
        title: photo.title || String(photo.note || photo.name || '現場圖片紀錄').split(/[，。,.；;\n]/)[0].trim(),
        note: photo.note || '',
        tag: photo.tag || '現場紀錄',
        uploader: photo.uploader || '機械部人員',
        photos: [],
      });
    }
    map.get(key).photos.push(photo);
  }
  return [...map.values()].sort((a, b) => String(b.takenOn).localeCompare(String(a.takenOn)));
}

function photoLibrary(machine, extras = {}) {
  const rows = libraryPhotos(machine);
  const batches = groupLibraryBatches(rows);
  const draft = extras.galleryDraft || { takenOn: '', note: '', staged: [] };
  const openMap = extras.galleryOpen || {};
  const editingKey = extras.galleryEditing || '';
  const staged = draft.staged || [];
  const draftDate = draft.takenOn || today();
  const draftNote = draft.note || '';

  const stagedChips = staged.length
    ? `<div class="gallery-staged-list">${staged
        .map(
          (item) => `<div class="gallery-staged-chip">
            <img src="${esc(item.dataUrl)}" alt="">
            <div class="gallery-staged-meta">
              <span class="gallery-staged-name"><i class="gallery-check" aria-hidden="true">✓</i>${esc(item.name)}</span>
              <small>${esc(fmtFileSize(item.sizeBytes))}</small>
            </div>
            <button type="button" class="gallery-unstage-btn" data-act="gallery-unstage" data-stage-id="${esc(item.id)}" aria-label="移除 ${esc(item.name)}">×</button>
          </div>`,
        )
        .join('')}</div>`
    : '<p class="gallery-drop-empty">尚未選擇相片。可一次選取多張，或直接將相片拖曳至此框內。</p>';

  const historyHtml = batches.length
    ? `<div class="gallery-records">${batches
        .map((batch, idx) => {
          const isOpen = batch.key in openMap ? Boolean(openMap[batch.key]) : idx === 0;
          const isEditing = editingKey === batch.key;
          const dateLabel = batch.takenOn ? batch.takenOn.replaceAll('-', '/') : '未記日期';
          const tagTone = batch.tag === '檢修保養' ? 'is-maint' : batch.tag === '進場檢查' ? 'is-inspect' : batch.tag === '故障紀錄' ? 'is-fault' : 'is-misc';

          if (!isOpen && !isEditing) {
            return `<article class="gallery-record-card is-collapsed">
              <div class="gallery-record-head">
                <div class="gallery-record-title-wrap">
                  <span class="gallery-rec-ico" aria-hidden="true">📁</span>
                  <strong class="gallery-record-title">紀錄：${esc(dateLabel)} · ${esc(batch.title)}</strong>
                  <span class="gallery-cat-pill ${tagTone}">${esc(batch.tag)}</span>
                  <span class="gallery-count-pill">共 ${batch.photos.length} 張相片</span>
                </div>
                <div class="gallery-record-acts">
                  <span class="gallery-uploader">上傳者：${esc(batch.uploader)}</span>
                  <button type="button" class="dossier-sub-btn" data-act="gallery-toggle" data-batch="${esc(batch.key)}">展開相片 (${batch.photos.length}張) →</button>
                </div>
              </div>
            </article>`;
          }

          const editBlock = isEditing
            ? `<div class="gallery-edit-box" data-gallery-edit-form="${esc(batch.key)}">
                <div class="gallery-edit-grid">
                  <label class="field"><span>拍攝日期</span><input type="date" name="takenOn" value="${esc(batch.takenOn || today())}"></label>
                  <label class="field"><span>分類標籤</span><select name="tag">
                    ${['檢修保養', '進場檢查', '故障紀錄', '現場紀錄'].map((t) => `<option value="${esc(t)}"${batch.tag === t ? ' selected' : ''}>${esc(t)}</option>`).join('')}
                  </select></label>
                  <label class="field"><span>紀錄標題</span><input type="text" name="title" value="${esc(batch.title)}"></label>
                  <label class="field"><span>詳細說明</span><input type="text" name="note" value="${esc(batch.note)}"></label>
                </div>
                <div class="gallery-edit-acts">
                  <button type="button" class="ef-btn small dossier-act-dark" data-act="gallery-edit-save" data-id="${esc(machine.id)}" data-batch="${esc(batch.key)}">儲存變更</button>
                  <button type="button" class="dossier-sub-btn" data-act="gallery-edit-cancel">取消</button>
                </div>
              </div>`
            : batch.note
              ? `<p class="gallery-record-note">說明：${esc(batch.note)}</p>`
              : '';

          const photoCards = batch.photos
            .map((photo, pIdx) => {
              const src = resolveMedia(photo.dataUrl);
              const sizeStr = fmtFileSize(photo.sizeBytes);
              return `<div class="gallery-photo-card">
                <button type="button" class="gallery-photo-thumb" data-act="preview-library" data-id="${esc(machine.id)}" data-photo="${esc(photo.id)}" aria-label="預覽 ${esc(photo.name)}">
                  <img src="${esc(src)}" alt="${esc(photo.name)}">
                </button>
                <div class="gallery-photo-foot">
                  <div class="gallery-photo-name-row">
                    <span class="gallery-photo-name" title="${esc(photo.name)}">${pIdx + 1}. ${esc(photo.name)}</span>
                    <button type="button" class="gallery-eye-btn" data-act="preview-library" data-id="${esc(machine.id)}" data-photo="${esc(photo.id)}" aria-label="放大檢視">
                      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M1.5 8s2.4-4 6.5-4 6.5 4 6.5 4-2.4 4-6.5 4-6.5-4-6.5-4Z"/><circle cx="8" cy="8" r="1.8"/></svg>
                    </button>
                  </div>
                  ${sizeStr ? `<span class="gallery-photo-size">${esc(sizeStr)}</span>` : ''}
                </div>
              </div>`;
            })
            .join('');

          return `<article class="gallery-record-card is-expanded">
            <div class="gallery-record-head">
              <div class="gallery-record-title-wrap">
                <span class="gallery-rec-ico is-pin" aria-hidden="true">📌</span>
                <strong class="gallery-record-title">紀錄：${esc(dateLabel)} · ${esc(batch.title)}</strong>
                <span class="gallery-cat-pill ${tagTone}">${esc(batch.tag)}</span>
                <span class="gallery-count-pill">共 ${batch.photos.length} 張相片</span>
              </div>
              <div class="gallery-record-acts">
                <span class="gallery-uploader">上傳者：${esc(batch.uploader)}</span>
                <button type="button" class="dossier-sub-btn" data-act="gallery-download" data-id="${esc(machine.id)}" data-batch="${esc(batch.key)}">↓ 下載全部相片</button>
                <button type="button" class="dossier-sub-btn" data-act="gallery-edit" data-batch="${esc(batch.key)}">✎ 編輯</button>
                <label class="file-btn"><span class="dossier-sub-btn">+ 補傳相片</span><input type="file" accept="image/*" multiple data-id="${esc(machine.id)}" data-gallery-append="${esc(batch.key)}" aria-label="補傳相片"></label>
                <button type="button" class="dossier-sub-btn" data-act="gallery-toggle" data-batch="${esc(batch.key)}" title="收合">⌃</button>
              </div>
            </div>
            ${editBlock}
            <div class="gallery-photo-grid">${photoCards}</div>
          </article>`;
        })
        .join('')}</div>`
    : '<p class="ef-empty" style="margin:0.4rem 0 0">還沒有歷史圖片紀錄。可於上方選擇多張相片建立第一筆現場紀錄。</p>';

  return `<h2 class="dossier-panel-head"><span class="ef-pair"><span class="ef-eyebrow slash">Field Gallery</span><span>現場圖片庫 (${batches.length} 筆紀錄 · 共 ${rows.length} 張相片)</span></span></h2>
    <div class="gallery-section">
      <h3 class="gallery-section-title">新增圖片紀錄 (支援批次上傳多張相片)</h3>
      <form class="ef-form gallery-add-form" id="library-form">
        <div class="gallery-inputs-row">
          ${field('拍攝日期', 'takenOn', draftDate, '', 'date')}
          ${field('說明', 'note', draftNote, '這批圖片在記錄什麼（如：更換主卷揚鋼絲繩與滑輪檢修，檢查鋼絲繩磨損及滑輪運轉狀態。）')}
        </div>
        <div class="gallery-dropzone" data-gallery-drop>
          <div class="gallery-drop-top">
            <label class="gallery-pick-trigger">
              <span class="d-ico" aria-hidden="true"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="2" y="3.5" width="12" height="9.5" rx="1.2"/><circle cx="8" cy="8.3" r="2.2"/><path d="M5.5 3.5 6.3 2h3.4l.8 1.5"/></svg></span>
              <span>點擊選擇相片 或 拖曳多張相片至此 (支援批次上傳)</span>
              <input type="file" accept="image/*" multiple data-gallery-stage aria-label="選擇多張相片">
            </label>
          </div>
          <div class="gallery-drop-body">
            ${stagedChips}
            <button type="button" class="ef-btn small dossier-act-dark gallery-save-btn" data-act="gallery-save" data-id="${esc(machine.id)}"${staged.length ? '' : ' disabled'}>+ 儲存此筆紀錄 (${staged.length}張相片)</button>
          </div>
        </div>
      </form>
    </div>

    <div class="gallery-section gallery-history-section">
      <h3 class="gallery-section-title">歷史紀錄 (每筆紀錄可儲存多張相片)</h3>
      ${historyHtml}
    </div>`;
}

function libraryPhotos(machine) {
  return (machine.library || [])
    .slice()
    .sort((a, b) => String(b.takenOn).localeCompare(String(a.takenOn)) || String(b.id).localeCompare(String(a.id)));
}

function renderMachineForm(state, machine, extras) {
  const cache = extras.formCache || {};
  const liveTypes = state.machineTypes || [];
  const value = (key, fallback = '') => (key in cache ? cache[key] : machine ? (machine[key] ?? fallback) : fallback);
  const preset = extras.routeQuery?.type || '';
  const typeCode = value('type', machine?.type || (liveTypes.some((item) => item.code === preset) ? preset : liveTypes[0]?.code || 'CC'));
  const type = typeOf(typeCode, state) || liveTypes[0];
  const code = value('code', machine?.code || (type ? nextMachineCode(type.code) : ''));
  const cancel = machine ? `#/machines/${esc(machine.code)}` : type ? `#/machines/type/${esc(type.code)}` : '#/machines';
  const currentSite = value('site', machine?.site || '');

  const siteChips = SITE_PRESETS.map(
    (s) =>
      `<button type="button" class="ef-chip${currentSite === s.name ? ' is-active' : ''}" data-act="pick-site" data-site="${esc(s.name)}" data-lat="${s.lat}" data-lng="${s.lng}">${esc(s.name)}</button>`,
  ).join('');

  return `${head(machine ? '編輯機械檔案' : '登記新機械', machine ? 'Edit Asset' : 'Register Asset', machine ? machine.code : '編號會按機種代號自動遞增')}
    <section class="ef-panel"><form class="ef-form stack" id="machine-form">
      ${extras.notice || ''}
      <div class="grid-2">
        ${selectField('機械種類', 'type', liveTypes.map((item) => [item.code, `${item.code} ${item.name}`]), type?.code || '', 'data-type-select')}
        ${field('機械編號', 'code', code, '例如 CC03')}
        ${selectField('所屬公司', 'company', COMPANIES.map((item) => [item, item]), value('company', machine?.company || COMPANIES[0]))}
        ${selectField('工程類別', 'discipline', DISCIPLINES.map((item) => [item.code, `${item.code} ${item.name}`]), value('discipline', machine?.discipline || 'BP'))}
        ${selectField('狀態', 'status', STATUSES.map((item) => [item, item]), value('status', machine?.status || '運作中'))}
        ${field('廠商', 'manufacturer', value('manufacturer', machine?.manufacturer || ''))}
        ${field('型號', 'model', value('model', machine?.model || ''))}
        ${field('序列號', 'serial', value('serial', machine?.serial || ''))}
        ${field('出廠年份', 'yearMade', value('yearMade', machine?.yearMade || new Date().getFullYear()), '', 'number')}
        ${field('累計運行機鐘', 'hours', value('hours', machine?.hours ?? 0), '小時', 'number')}
        <div class="site-preset-bar">
          <span class="filter-label">// 快速帶入常用地盤與座標：</span>
          ${siteChips}
        </div>
        ${field('所在地盤', 'site', currentSite, '可點選上方常用地盤自動帶入經緯度，或自行輸入', 'text', 'is-wide')}
        ${field('緯度 (Latitude)', 'lat', value('lat', machine?.lat ?? 22.312), '', 'number')}
        ${field('經度 (Longitude)', 'lng', value('lng', machine?.lng ?? 114.202), '', 'number')}
      </div>
      <h2>機種專屬技術規格</h2>
      <p class="ef-lede">已預先載入此機種的標準欄位。可自行修改名稱、新增項目或移除不適用欄位。</p>
      ${specEditor(extras.specRows || [])}
      <p class="ef-actions">
        <button class="ef-btn go" type="button" data-act="save-machine" data-id="${esc(machine?.id || '')}">保存檔案</button>
        <a class="ef-btn" href="${cancel}">取消</a>
      </p>
    </form></section>`;
}

function renderTypeForm(state, type, extras) {
  const cache = extras.formCache || {};
  const pick = (key, fallback = '') => (key in cache ? cache[key] : fallback);
  const used = Boolean(type && state.machines.some((item) => item.type === type.code));
  const code = type ? type.code : pick('code');
  const mounts = 'mountsEngine' in cache ? cache.mountsEngine === '1' : Boolean(type?.mountsEngine);
  const preview = typePreviewOf(type, extras);
  const slotCode = String(code || '').trim() || '代號';
  return `${head(type ? '編輯機械種類' : '新增機械種類', type ? 'Edit Type' : 'New Type', type ? type.code : '代號會成為機械編號前綴')}
    <section class="ef-panel"><form class="ef-form stack" id="type-form">
      ${extras.notice || ''}
      <div class="grid-2">
        <label class="field"><span>代號</span><input name="code" value="${esc(code)}" ${used ? 'readonly' : ''} autocapitalize="characters"><small>${used ? '已有機械使用，代號不能改。' : '2 至 4 個英文字母，例如 SC。'}</small></label>
        ${field('中文名稱', 'name', pick('name', type?.name || ''))}
        ${field('簡稱', 'short', pick('short', type?.short || ''), '總覽錶盤上的短名（最多 6 字）')}
        ${field('英文名稱', 'en', pick('en', type?.en || ''), '例如 Service Crane')}
      </div>
      <label class="field check"><input type="checkbox" name="mountsEngine" value="1"${mounts ? ' checked' : ''}><span>可安裝獨立引擎</span><small>勾選後，庫存引擎可掛載至這類機械並自動同步機鐘。</small></label>
      <h2>機種代表圖</h2>
      <p class="ef-lede">顯示在種類卡片左方。未上傳時自動顯示大號戰術代號。</p>
      ${typeMark(slotCode, preview)}
      <p class="ef-actions">
        <label class="file-btn"><span class="ef-btn">上傳代表圖</span><input type="file" accept="image/*" data-type-preview aria-label="上傳預覽圖"></label>
        ${preview ? '<button class="ef-btn" type="button" data-act="clear-type-preview">移除代表圖</button>' : ''}
      </p>
      <h2>新機械預設規格欄</h2>
      <p class="ef-lede">登記這類新機械時會自動帶出以下規格欄。</p>
      ${fieldEditor(extras.specRows || [])}
      <p class="ef-actions">
        <button class="ef-btn go" type="button" data-act="save-type" data-code="${esc(type?.code || '')}">保存種類</button>
        ${type && !used ? `<button class="ef-btn danger" type="button" data-act="delete-type" data-code="${esc(type.code)}">刪除這個種類</button>` : ''}
        <a class="ef-btn" href="#/machines">取消</a>
      </p>
    </form></section>`;
}

function engineOnMachine(state, machine) {
  const mounted = (state.engines || []).find((item) => item.mountedMachineId === machine.id);
  const type = typeOf(machine.type, state);
  if (!mounted && !type?.mountsEngine) return '';
  if (!mounted) {
    return `<section class="ef-panel hud-corner dossier-engine-card">
      <div class="dossier-engine-head">
        <div>
          <span class="ef-eyebrow slash">Mounted Engine</span>
          <h3>掛載動力引擎</h3>
        </div>
        <span class="dossier-engine-state">未掛載</span>
      </div>
      <p class="dossier-engine-empty">此機組動力槽位目前為空</p>
      <div class="dossier-engine-foot">
        <a class="dossier-engine-link" href="#/engines">前往引擎名冊安裝 →</a>
      </div>
    </section>`;
  }
  const repairing = engineIsRepairing(mounted, state.repairs);
  const label = engineStatusText(mounted, machine.code, repairing);
  const pm = engineServiceInfo(mounted);
  return `<section class="ef-panel hud-corner dossier-engine-card">
    <div class="dossier-engine-head">
      <div>
        <span class="ef-eyebrow slash">Mounted Engine</span>
        <h3>掛載動力引擎</h3>
      </div>
      <span class="dossier-engine-state">${esc(label)}</span>
    </div>
    <a class="dossier-engine-row-card" href="#/engines/${esc(mounted.code)}">
      <span class="dossier-engine-badge">${esc(mounted.code)}</span>
      <strong class="dossier-engine-model">${esc(mounted.manufacturer)} ${esc(mounted.model)}</strong>
      <span class="dossier-engine-hours">${num(mounted.hours)} h</span>
    </a>
    ${pm ? `<div class="dossier-pm-wrap">
      <div class="dossier-pm-meta">
        <span>機油保養週期 (${num(pm.interval)}H)</span>
        <strong class="${pm.overdue ? 'is-overdue' : ''}">${pm.overdue ? `超期 ${num(Math.abs(pm.remaining))}h` : `餘 ${num(pm.remaining)}h`}</strong>
      </div>
      <div class="dossier-pm-bar" style="--p:${Math.min(1, Math.max(0, pm.share)).toFixed(3)}"><i></i></div>
    </div>` : ''}
    <div class="dossier-engine-foot">
      <a class="dossier-engine-link" href="#/engines/${esc(mounted.code)}">前往引擎名冊 →</a>
    </div>
  </section>`;
}

function renderEngineList(state, query, extras) {
  const rows = (state.engines || []).slice().sort((a, b) => a.code.localeCompare(b.code));
  const codeOf = (engine) => engineStatusCode(engine, engineIsRepairing(engine, state.repairs));
  const count = (code) => rows.filter((engine) => codeOf(engine) === code).length;
  const shown = query.status ? rows.filter((engine) => codeOf(engine) === query.status) : rows;
  let marked = false;
  const records = shown
    .map((engine) => {
      const first = !marked;
      marked = true;
      const host = state.machines.find((item) => item.id === engine.mountedMachineId);
      const label = engineStatusText(engine, host?.code, codeOf(engine) === 'repair');
      const cls = codeOf(engine) === 'repair' ? 'is-alert' : '';
      const pm = engineServiceInfo(engine);
      const pmTag = pm?.overdue
        ? '<span class="ef-state is-alert">保養超期</span>'
        : pm?.dueSoon
          ? `<span class="ef-state is-alert">距保養 ${num(pm.remaining)}h</span>`
          : '';
      return `<li data-search-row><a class="ef-record" href="#/engines/${esc(engine.code)}">
      <span class="ef-tag${first ? ' is-current' : ''}">${esc(engine.code)}</span>
      <span class="ef-field">${esc(engine.yearMade)}</span>
      <span class="name">${esc(engine.manufacturer)} ${esc(engine.model)} <span class="ef-state ${cls}">${esc(label)}</span> ${pmTag}</span>
      <span class="ef-field">${num(engine.hours)} 機鐘</span>
    </a></li>`;
    })
    .join('');
  return `${head('動力引擎', 'Engines Registry', `共 ${rows.length} 台 · 支援掛載至吊機 / 炮機 / 風機`)}
    <p class="ef-actions" style="margin-bottom:1rem"><a class="ef-btn go" href="#/engines/new">+ 登記引擎</a></p>
    ${searchBox('搜尋編號、廠商、型號或掛載機械...', extras.q)}
    ${chipRow('掛載狀態', [
      ['', '全部', rows.length],
      ['stock', '庫存待命', count('stock')],
      ['repair', '維修中', count('repair')],
      ['mounted', '已安裝', count('mounted')],
    ], 'status', query.status || '')}
    <div id="list-slot">${records ? `<ul class="ef-records">${records}</ul>` : ''}</div>
    <p class="ef-empty" id="list-empty" ${records ? 'hidden' : ''}>沒有符合條件的引擎。</p>`;
}

function engineSilhouetteSvg() {
  return `<svg class="dossier-silhouette" viewBox="16 14 248 210" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <!-- Base Mounting Skid -->
    <rect x="34" y="182" width="212" height="14" rx="2" fill="currentColor" fill-opacity="0.12"/>
    <line x1="24" y1="196" x2="256" y2="196" stroke-width="2.2"/>
    <rect x="52" y="172" width="22" height="10" fill="currentColor" fill-opacity="0.18"/>
    <rect x="206" y="172" width="22" height="10" fill="currentColor" fill-opacity="0.18"/>
    <!-- Oil Pan -->
    <path d="M70 152 H210 L202 172 H78 Z" fill="currentColor" fill-opacity="0.1"/>
    <!-- Main Engine Block -->
    <rect x="64" y="72" width="152" height="80" rx="3" fill="currentColor" fill-opacity="0.07" stroke-width="1.8"/>
    <!-- Yellow Valve Cover / Cylinder Head -->
    <rect x="78" y="48" width="124" height="24" rx="2" fill="var(--ef-signal)" stroke="currentColor" stroke-width="1.6"/>
    <line x1="108" y1="48" x2="108" y2="72" stroke-width="1.2"/>
    <line x1="140" y1="48" x2="140" y2="72" stroke-width="1.2"/>
    <line x1="172" y1="48" x2="172" y2="72" stroke-width="1.2"/>
    <!-- Exhaust Stack & Turbo -->
    <path d="M188 48 V28 H206 V48" fill="currentColor" fill-opacity="0.12"/>
    <circle cx="197" cy="60" r="10" fill="var(--ef-panel)" stroke-width="1.5"/>
    <circle cx="197" cy="60" r="4" fill="currentColor" fill-opacity="0.25"/>
    <!-- Flywheel & Belt Pulley Assembly -->
    <circle cx="102" cy="112" r="26" fill="currentColor" fill-opacity="0.1"/>
    <circle cx="102" cy="112" r="16" fill="var(--ef-panel)" stroke-width="1.4"/>
    <circle cx="102" cy="112" r="7" fill="var(--ef-signal)" stroke="currentColor" stroke-width="1.4"/>
    <!-- Radiator / Cooling Louvers -->
    <rect x="142" y="88" width="60" height="48" rx="2" fill="currentColor" fill-opacity="0.09"/>
    <line x1="150" y1="98" x2="194" y2="98" stroke-width="1.4"/>
    <line x1="150" y1="108" x2="194" y2="108" stroke-width="1.4"/>
    <line x1="150" y1="118" x2="194" y2="118" stroke-width="1.4"/>
    <line x1="150" y1="128" x2="194" y2="128" stroke-width="1.4"/>
    <!-- Front & Rear Couplings -->
    <rect x="40" y="94" width="24" height="36" rx="2" fill="currentColor" fill-opacity="0.14"/>
    <line x1="40" y1="106" x2="64" y2="106" stroke-width="1.1"/>
    <line x1="40" y1="118" x2="64" y2="118" stroke-width="1.1"/>
    <rect x="216" y="86" width="24" height="52" rx="2" fill="currentColor" fill-opacity="0.14"/>
    <line x1="224" y1="86" x2="224" y2="138" stroke-width="1.1"/>
  </svg>`;
}

function renderEngine(state, engine, extras = {}) {
  if (!engine) return missingRecord('引擎', '#/engines');
  const host = state.machines.find((item) => item.id === engine.mountedMachineId);
  const repairing = engineIsRepairing(engine, state.repairs);
  const label = engineStatusText(engine, host?.code, repairing);
  const repairs = state.repairs.filter((item) => item.assetKind === 'engine' && item.engineId === engine.id);
  const openRepairsCount = repairs.filter((r) => r.status === 'open').length;
  const specs = Array.isArray(engine.specList) ? engine.specList : [];
  const pm = engineServiceInfo(engine);
  const trail = (state.engineTrail || [])
    .filter((item) => item.engineId === engine.id)
    .slice()
    .sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const installed = host ? trail.find((item) => item.kind === 'install' && item.machineId === host.id) : null;
  const installedOn = installed ? String(installed.at).slice(0, 10) : '';
  const candidates = mountCandidates(state, engine);
  const activeTab = ['overview', 'trail', 'repairs'].includes(extras.dossierTab) ? extras.dossierTab : 'overview';

  const statusTone = repairing ? 'is-warn' : host ? 'is-ok' : 'is-muted';

  const alertParts = [];
  if (pm?.overdue) {
    alertParts.push(`機油保養已超期 <strong>${num(Math.abs(pm.remaining))} 小時</strong>（目標 ${num(pm.nextAt)} h）`);
  }
  if (openRepairsCount) {
    alertParts.push(`<strong>${openRepairsCount} 項維修工單進行中</strong>`);
  }
  const alertBanner = alertParts.length
    ? `<div class="dossier-alert-bar" role="status">
        <div class="dossier-alert-text">
          <span class="dossier-alert-ico" aria-hidden="true">▲</span>
          <span>注意：${alertParts.join(' <span class="dossier-alert-sep">|</span> ')}</span>
        </div>
        <button type="button" class="dossier-alert-btn" data-act="dossier-tab" data-tab="${openRepairsCount ? 'repairs' : 'overview'}">立即查閱 →</button>
      </div>`
    : '';

  let mountControl = '';
  if (engine.mountedMachineId) {
    mountControl = `<p class="ef-lede" style="margin:0 0 0.85rem">此引擎目前掛載於 <a class="dossier-engine-badge" style="text-decoration:none" href="#/machines/${esc(host?.code || '')}">${esc(host?.code || '—')}</a>（${esc(host ? typeOf(host.type, state)?.name || '' : '')} · ${esc(host?.site || '')}），宿主機械打卡機鐘時將自動同步累加。</p>
      <p class="ef-actions" style="margin:0"><button class="ef-btn small dossier-act-dark" type="button" data-act="unmount-engine" data-id="${esc(engine.id)}">從 ${esc(host?.code || '機械')} 拆卸回庫</button><a class="ef-btn small" href="#/machines/${esc(host?.code || '')}">查看宿主機械 →</a></p>`;
  } else if (repairing) {
    mountControl = '<p class="ef-notice" data-flag="維修鎖定" style="margin:0">此引擎目前有進行中的維修工單，完成結案後即可重新掛載至機械。</p>';
  } else if (!candidates.length) {
    mountControl = '<p class="ef-empty" style="margin:0">現時沒有可掛載的空置機械槽位。</p>';
  } else {
    const options = candidates
      .map((item) => `<option value="${esc(item.id)}">${esc(item.code)} ${esc(typeOf(item.type, state)?.name || '')} (${esc(item.site)})</option>`)
      .join('');
    mountControl = `<form class="ef-form stack" id="mount-form">
      <label class="field"><span>選擇掛載目標機械（僅列出支援掛載且空置的設備）</span><select name="hostId">${options}</select></label>
      <p class="ef-actions"><button class="ef-btn go" type="button" data-act="mount-engine" data-id="${esc(engine.id)}">執行安裝掛載</button></p>
    </form>`;
  }

  let tabBody = '';
  if (activeTab === 'overview') {
    const combinedSpecs = [
      ...specs.map((row) => ({
        label: row.label,
        value: String(row.value || '').trim() ? `${String(row.value).trim()}${row.unit ? ` ${row.unit}` : ''}` : '—',
      })),
      {
        label: '機油更換週期',
        value: engine.oilHours ? `每 ${num(engine.oilHours)} h` : '未設定',
      },
      {
        label: '下次保養剩餘',
        value: pm ? (pm.overdue ? `超期 ${num(Math.abs(pm.remaining))} h` : `${num(pm.remaining)} h`) : '—',
      },
    ];

    const specRowsHtml = combinedSpecs
      .map((row) => {
        const meta = specMeta(row.label);
        const labelEn = meta.en ? ` <span class="spec-en">(${esc(meta.en)})</span>` : '';
        return `<tr>
          <td class="spec-col-name"><span class="d-ico" aria-hidden="true">${DOSSIER_ICONS[meta.icon] || DOSSIER_ICONS.gear}</span><span>${esc(row.label)}${labelEn}</span></td>
          <td class="spec-col-val"><strong>${esc(row.value)}</strong></td>
          <td class="spec-col-cat"><span class="spec-cat-tag is-${meta.tone}">${esc(meta.cat)}</span></td>
          <td class="spec-col-note">${esc(meta.note)}</td>
        </tr>`;
      })
      .join('');

    tabBody = `<section class="ef-panel hud-corner dossier-unified-panel">
        <h2 class="dossier-panel-head">
          <span class="ef-pair"><span class="ef-eyebrow slash">Telemetry &amp; Specifications</span><span>通用數據與引擎規格</span></span>
        </h2>
        <div class="dossier-specs-split">
          <div class="dossier-subblock">
            <div class="dossier-subhead">
              <div class="dossier-subhead-left">
                <h3>基本與掛載資訊</h3>
                <span class="dossier-mini-pill">引擎基本檔案</span>
              </div>
            </div>
            <div class="dossier-table-wrap">
              <table class="dossier-data-table">
                <thead>
                  <tr><th>資料項目</th><th class="num-col">當前數值</th></tr>
                </thead>
                <tbody>
                  <tr><td><span class="d-ico" aria-hidden="true">${DOSSIER_ICONS.clock}</span>總運行機鐘</td><td class="num-col" data-fx-load><strong>${num(engine.hours)} 小時</strong></td></tr>
                  <tr><td><span class="d-ico" aria-hidden="true">${DOSSIER_ICONS.pin}</span>目前安裝於</td><td class="num-col">${host ? `<a class="dossier-engine-badge" style="text-decoration:none" href="#/machines/${esc(host.code)}">${esc(host.code)}</a>` : '<strong>庫存待命</strong>'}</td></tr>
                  <tr><td><span class="d-ico" aria-hidden="true">${DOSSIER_ICONS.calendar}</span>安裝日期</td><td class="num-col"><strong>${esc(installedOn ? fmtDate(installedOn) : '—')}</strong></td></tr>
                  <tr><td><span class="d-ico" aria-hidden="true">${DOSSIER_ICONS.power}</span>燃料類型</td><td class="num-col"><strong>${esc(engine.fuel || '—')}</strong></td></tr>
                  <tr><td><span class="d-ico" aria-hidden="true">${DOSSIER_ICONS.gear}</span>排放標準</td><td class="num-col"><strong>${esc(engine.emission || '—')}</strong></td></tr>
                  <tr><td><span class="d-ico" aria-hidden="true">${DOSSIER_ICONS.factory}</span>出廠年份</td><td class="num-col"><strong>${esc(engine.yearMade)}</strong></td></tr>
                  <tr><td><span class="d-ico" aria-hidden="true">${DOSSIER_ICONS.barcode}</span>序列號</td><td class="num-col"><strong class="ef-field">${esc(engine.serial)}</strong></td></tr>
                  <tr><td><span class="d-ico" aria-hidden="true">${DOSSIER_ICONS.status}</span>狀態</td><td class="num-col"><span class="dossier-pill ${statusTone}">${esc(label)}</span></td></tr>
                </tbody>
              </table>
            </div>
          </div>

          <div class="dossier-subblock">
            <div class="dossier-subhead">
              <div class="dossier-subhead-left">
                <h3>引擎規格</h3>
              </div>
              <div class="dossier-subhead-acts">
                <a class="dossier-sub-btn" href="#/engines/${esc(engine.code)}/edit"><span class="d-ico" aria-hidden="true">${DOSSIER_ICONS.gear}</span>參數設置</a>
              </div>
            </div>
            <div class="dossier-table-wrap">
              <table class="dossier-spec-table">
                <thead>
                  <tr><th>參數項目</th><th class="num-col">當前數值</th><th>分類</th><th>備註</th></tr>
                </thead>
                <tbody>
                  ${specRowsHtml}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>

      <section class="ef-panel hud-corner">
        <h2 class="dossier-panel-head">
          <span class="ef-pair"><span class="ef-eyebrow slash">Mount Control</span><span>宿主機械掛載與拆卸操作</span></span>
          <span class="dossier-pill ${statusTone}">${esc(label)}</span>
        </h2>
        ${mountControl}
      </section>`;
  } else if (activeTab === 'trail') {
    const trs = trail
      .map((item) => {
        const person = personById(item.actorId);
        const kind = item.kind === 'install' ? '安裝' : item.kind === 'remove' ? '拆卸' : '機鐘同步';
        return `<tr>
          <td>${esc(fmtStamp(item.at))}</td>
          <td><span class="ef-state">${esc(kind)}</span></td>
          <td>${item.machineCode ? `<a class="dossier-engine-badge" style="text-decoration:none" href="#/machines/${esc(item.machineCode)}">${esc(item.machineCode)}</a>` : '—'}</td>
          <td>${esc(person?.name || '—')}</td>
          <td class="num">${item.kind === 'hours' ? `+${num(item.delta)} h` : '—'}</td>
          <td class="num">${num(item.engineHours)} h</td>
          <td class="num">${num(item.machineHours)} h</td>
        </tr>`;
      })
      .join('');
    tabBody = `<section class="ef-panel hud-corner">
      <h2><span class="ef-pair"><span class="ef-eyebrow slash">Audit Trail</span><span>掛載與機鐘同步履歷 (${trail.length} 筆)</span></span></h2>
      ${trs ? `<div class="ef-table-wrap"><table class="ef-table">
        <thead><tr><th>時間</th><th>動作</th><th>宿主機械</th><th>操作人員</th><th class="num">同步增量</th><th class="num">引擎機鐘</th><th class="num">機械機鐘</th></tr></thead>
        <tbody>${trs}</tbody>
      </table></div>` : '<p class="ef-empty">還沒有安裝、拆卸或機鐘同步紀錄。</p>'}
    </section>`;
  } else {
    tabBody = `<section class="ef-panel hud-corner">
      <h2>
        <span class="ef-pair"><span class="ef-eyebrow slash">Work Orders</span><span>引擎維修工單 (${repairs.length})</span></span>
        <a class="ef-btn small go" href="#/repairs/new?engine=${esc(engine.code)}">+ 填寫維修</a>
      </h2>
      ${repairs.length ? `<ul class="ef-records">${repairs.map((item, idx) => repairRecord(state, item, idx === 0)).join('')}</ul>` : '<p class="ef-empty">這台引擎目前沒有維修紀錄。</p>'}
    </section>`;
  }

  const repairTabBadge = openRepairsCount
    ? `<span class="tab-badge is-warn">${openRepairsCount} 進行中</span>`
    : `<span class="tab-badge">${repairs.length}</span>`;

  return `<div class="dossier-page">
      <p class="ef-crumb" style="margin:0"><a href="#/engines">動力引擎名冊</a><span>${esc(engine.code)}</span></p>

      <header class="dossier-banner">
        <div class="dossier-banner-inner">
          <div class="dossier-id-group">
            <span class="dossier-code">${esc(engine.code)}</span>
            <div class="dossier-heading">
              <div class="dossier-title-row">
                <h1 tabindex="-1">${esc(engine.manufacturer)} ${esc(engine.model)}</h1>
                <span class="dossier-pill ${statusTone}"><i class="dossier-dot" aria-hidden="true"></i>${esc(label)}</span>
              </div>
              <p class="dossier-meta-line">動力引擎 · ${esc(engine.fuel || '柴油')} · ${esc(engine.emission || '—')} · ${esc(engine.yearMade)} 出廠 · S/N ${esc(engine.serial)}</p>
            </div>
          </div>
          <div class="dossier-banner-acts">
            <a class="ef-btn small dossier-act-dark" href="#/repairs/new?engine=${esc(engine.code)}">+ 填寫維修</a>
            <a class="ef-btn small dossier-act-dark" href="#/engines/${esc(engine.code)}/edit">編輯規格</a>
            <button class="ef-btn small dossier-act-danger" type="button" data-act="delete-engine" data-id="${esc(engine.id)}">刪除此引擎</button>
          </div>
        </div>
        ${alertBanner}
      </header>

      <div class="dossier-grid">
        <aside class="dossier-side">
          <section class="dossier-viewport" aria-label="引擎示意圖">
            <div class="dossier-photo-box">${engineSilhouetteSvg()}</div>
          </section>

          ${pm ? `<section class="ef-panel hud-corner dossier-engine-card">
            <div class="dossier-engine-head">
              <div>
                <span class="ef-eyebrow slash">Oil Service PM</span>
                <h3>機油保養週期</h3>
              </div>
              <span class="dossier-engine-state">${Math.round(pm.share * 100)}%</span>
            </div>
            <div class="dossier-pm-wrap">
              <div class="dossier-pm-meta">
                <span>每 ${num(pm.interval)}H 保養</span>
                <strong class="${pm.overdue ? 'is-overdue' : ''}">${pm.overdue ? `超期 ${num(Math.abs(pm.remaining))}h` : `餘 ${num(pm.remaining)}h`}</strong>
              </div>
              <div class="dossier-pm-bar" style="--p:${Math.min(1, Math.max(0, pm.share)).toFixed(3)}"><i></i></div>
            </div>
            <div class="dossier-table-wrap">
              <table class="dossier-data-table">
                <tbody>
                  <tr><td>上次保養機鐘</td><td class="num-col"><strong>${num(pm.lastAt)} 小時</strong></td></tr>
                  <tr><td>下次保養目標</td><td class="num-col"><strong>${num(pm.nextAt)} 小時</strong></td></tr>
                </tbody>
              </table>
            </div>
            ${host ? `<div class="dossier-engine-foot"><a class="dossier-engine-link" href="#/machines/${esc(host.code)}">前往宿主機械 ${esc(host.code)} →</a></div>` : ''}
          </section>` : ''}
        </aside>

        <div class="dossier-main">
          <div class="dossier-tabs" role="tablist" aria-label="引擎檔案分頁">
            <button type="button" class="dossier-tab" role="tab" aria-selected="${activeTab === 'overview'}" data-act="dossier-tab" data-tab="overview">01 規格與掛載</button>
            <button type="button" class="dossier-tab" role="tab" aria-selected="${activeTab === 'trail'}" data-act="dossier-tab" data-tab="trail">02 掛載與機鐘履歷 <span class="tab-badge">${trail.length}</span></button>
            <button type="button" class="dossier-tab" role="tab" aria-selected="${activeTab === 'repairs'}" data-act="dossier-tab" data-tab="repairs">03 維修紀錄 ${repairTabBadge}</button>
          </div>
          ${tabBody}
        </div>
      </div>
    </div>`;
}

function renderEngineForm(state, engine, extras) {
  const cache = extras.formCache || {};
  const value = (key, fallback = '') => (key in cache ? cache[key] : engine ? (engine[key] ?? fallback) : fallback);
  const code = value('code', engine?.code || nextEngineCode());
  return `${head(engine ? '編輯引擎' : '登記引擎', engine ? 'Edit Engine' : 'New Engine', engine ? engine.code : '編號由 EN 自動遞增')}
    <section class="ef-panel"><form class="ef-form stack" id="engine-form">
      ${extras.notice || ''}
      <div class="grid-2">
        ${field('引擎編號', 'code', code, '例如 EN04')}
        ${field('廠商', 'manufacturer', value('manufacturer', engine?.manufacturer || ''))}
        ${field('型號', 'model', value('model', engine?.model || ''))}
        ${field('序列號', 'serial', value('serial', engine?.serial || ''))}
        ${field('出廠年份', 'yearMade', value('yearMade', engine?.yearMade || new Date().getFullYear()), '', 'number')}
        ${field('累計運行機鐘', 'hours', value('hours', engine?.hours ?? 0), '小時', 'number')}
        ${field('燃料類型', 'fuel', value('fuel', engine?.fuel || '柴油'), '例如 柴油')}
        ${field('排放標準', 'emission', value('emission', engine?.emission || 'Tier 4'), '例如 Tier 3 / Tier 4')}
        ${field('機油更換週期', 'oilHours', value('oilHours', engine?.oilHours ?? 500), '小時，可留空', 'number')}
        ${field('上次保養時機鐘', 'lastServiceHours', value('lastServiceHours', engine?.lastServiceHours ?? 0), '用於計算下次保養倒數', 'number')}
      </div>
      <h2>技術規格</h2>
      <p class="ef-lede">功率、排量或其他需要隨引擎流轉的技術參數。</p>
      ${specEditor(extras.specRows || [])}
      <p class="ef-actions">
        <button class="ef-btn go" type="button" data-act="save-engine" data-id="${esc(engine?.id || '')}">保存引擎</button>
        <a class="ef-btn" href="${engine ? `#/engines/${esc(engine.code)}` : '#/engines'}">取消</a>
      </p>
    </form></section>`;
}

function infoRow(label, value) {
  return `<li><span>${esc(label)}</span><span class="ef-field">${value}</span></li>`;
}

function powerLine(specs) {
  const text = (label) => {
    const row = specs.find((item) => item.label === label);
    const shown = String(row?.value || '').trim();
    if (!shown) return '';
    return row.unit ? `${shown} ${row.unit}` : shown;
  };
  return [text('功率'), text('排量')].filter(Boolean).join(' / ') || '—';
}

function mountCandidates(state, engine) {
  const taken = new Set(
    (state.engines || []).filter((item) => item.id !== engine.id && item.mountedMachineId).map((item) => item.mountedMachineId),
  );
  return state.machines
    .filter((machine) => typeOf(machine.type, state)?.mountsEngine && !taken.has(machine.id))
    .sort((a, b) => a.code.localeCompare(b.code));
}

function findEngine(state, code) {
  if (!code) return null;
  return (state.engines || []).find((item) => item.code === code) || null;
}

function machinesWithMeter(state) {
  return state.machines
    .filter((item) => Number.isFinite(Number(item.hours)))
    .slice()
    .sort((a, b) => a.code.localeCompare(b.code));
}

function meterFace(machine) {
  if (machine.meter == null || machine.meter === '') return Number(machine.hours) || 0;
  return Number(machine.meter) || 0;
}

function opsHubTabs(state, active) {
  const openCount = (state.repairs || []).filter((r) => r.status === 'open').length;
  const meterCount = machinesWithMeter(state).length;
  return `<div class="dossier-tabs" role="tablist" aria-label="維修與機鐘分頁" style="margin-bottom:1rem">
    <a class="dossier-tab" role="tab" aria-selected="${active === 'repairs'}" href="#/repairs">01 維修工單紀錄 <span class="tab-badge${openCount ? ' is-alert' : ''}">${openCount ? `${openCount} 進行中` : (state.repairs || []).filter((r) => r.status !== 'draft').length}</span></a>
    <a class="dossier-tab" role="tab" aria-selected="${active === 'hours'}" href="#/hours">02 機鐘批次打卡 <span class="tab-badge">${meterCount} 台</span></a>
  </div>`;
}

export function renderHourForm(state, extras) {
  const draft = extras.meterDraft;
  const machines = machinesWithMeter(state);
  if (!draft) return missingRecord('機鐘', '#/repairs');
  if (!machines.length) {
    return `${head('維修工單與機鐘打卡', 'Maintenance & Hours Hub', '沒有可記的設備')}
      ${opsHubTabs(state, 'hours')}
      <p class="ef-empty">還沒有帶運行機鐘的設備。</p>
      <p class="ef-actions"><a class="ef-btn" href="#/repairs">返回</a></p>`;
  }

  const siteCounts = new Map();
  for (const m of machines) {
    if (!m.site) continue;
    siteCounts.set(m.site, (siteCounts.get(m.site) || 0) + 1);
  }
  const siteOptions = [...siteCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([site, n]) => `<option value="${esc(site)}">${esc(site)} (${n} 台)</option>`)
    .join('');

  const usedIds = new Set((draft.rows || []).map((r) => r.machineId));
  const mPicker = extras.meterPicker || { q: '', type: '' };
  const sortedMachines = machines.slice().sort((a, b) => a.code.localeCompare(b.code));
  const pickerTypes = [
    ['', '全部'],
    ...(state.machineTypes || []).map((t) => [t.code, t.code]),
  ]
    .map(
      ([code, label]) =>
        `<button type="button" class="meter-type-pill${mPicker.type === code ? ' is-active' : ''}" data-act="meter-pick-type" data-type="${esc(code)}">${esc(label)}</button>`,
    )
    .join('');

  const pickerPool = mPicker.type ? sortedMachines.filter((m) => m.type === mPicker.type) : sortedMachines;
  const qNeedle = String(mPicker.q || '').trim().toLowerCase();
  let pickerShown = 0;
  const pickerItems = pickerPool
    .map((m) => {
      const t = typeOf(m.type, state);
      const inQueue = usedIds.has(m.id);
      const searchStr = `${m.code} ${m.manufacturer} ${m.model} ${m.site} ${m.company} ${t?.name || ''} ${t?.short || ''}`.toLowerCase();
      const hide = Boolean(qNeedle && !searchStr.includes(qNeedle));
      if (!hide) pickerShown += 1;
      return `<button type="button" class="meter-add-item${inQueue ? ' is-added' : ''}" data-act="add-meter" data-id="${esc(m.id)}" data-search="${esc(searchStr)}"${hide ? ' hidden' : ''}${inQueue ? ' disabled' : ''}>
        <span class="meter-add-code">${esc(m.code)}</span>
        <span class="meter-add-info">
          <strong>${esc(m.model || m.manufacturer || '—')}</strong>
          <small>${esc(m.site)} · ${num(meterFace(m))} h</small>
        </span>
        <span class="meter-add-state">${inQueue ? '已加入' : '+ 加入'}</span>
      </button>`;
    })
    .join('');

  const rows = (draft.rows.length ? draft.rows : [{ machineId: machines[0].id, reading: '' }])
    .map((row, index) => {
      const machine = machines.find((item) => item.id === row.machineId) || machines[0];
      const previous = meterFace(machine);
      const cumulative = Number(machine.hours) || 0;
      const reading = String(row.reading ?? '');
      const punch = reading === '' ? null : meterPunch(previous, cumulative, reading);
      const flag = punch?.replaced
        ? '<span class="ef-state is-alert">換新錶</span><small>讀數低於上次，已視為換新錶。</small>'
        : '';
      return `<tr data-meter-row data-previous="${previous}" data-cumulative="${cumulative}">
      <td class="meter-col-code"><a class="ef-tag" href="#/machines/${esc(machine.code)}">${esc(machine.code)}</a><input type="hidden" data-meter-machine value="${esc(machine.id)}"></td>
      <td class="meter-col-model"><strong>${esc(machine.manufacturer)} ${esc(machine.model || '—')}</strong><small>${esc(machine.site)} · ${esc(machine.company)}</small></td>
      <td class="num ef-field">${num(previous)}</td>
      <td class="meter-col-input"><label class="meter-now"><input type="number" min="0" step="any" data-meter-reading value="${esc(reading)}" placeholder="> ${previous}" aria-label="本次讀數"></label>${flag}</td>
      <td class="num ef-field" data-meter-run>${punch ? `<span class="hour-delta-pill">+${num(punch.run)} h</span>` : '—'}</td>
      <td class="num ef-field" data-meter-sum>${punch ? `${num(punch.cumulative)} h` : '—'}</td>
      <td class="meter-col-act"><button class="meter-rm-btn" type="button" data-act="remove-meter" data-index="${index}" aria-label="移除 ${esc(machine.code)}" title="移除">×</button></td>
    </tr>`;
    })
    .join('');

  const filled = (draft.rows.length ? draft.rows : [{ reading: '' }]).filter((row) => String(row.reading ?? '') !== '').length;
  const total = draft.rows.length || 1;

  // Recent hourLogs table
  const recentLogs = (state.hourLogs || [])
    .slice()
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))
    .slice(0, 12);
  const engineMap = new Map((state.engines || []).map((e) => [e.id, e.code]));
  const historyRows = recentLogs
    .map(
      (h) => `<tr data-href="#/machines/${esc(h.machineCode)}">
      <td>${esc(fmtDate(h.date))}</td>
      <td><a class="ef-tag" href="#/machines/${esc(h.machineCode)}">${esc(h.machineCode)}</a></td>
      <td class="num">${num(h.previous)}</td>
      <td class="num">${num(h.reading)}${h.replaced ? ' <span class="ef-state is-alert">換錶</span>' : ''}</td>
      <td class="num">+${num(h.runHours)} h</td>
      <td class="num">${num(h.cumulative)} h</td>
      <td>${h.engineId ? `<a class="ef-chip" href="#/engines/${esc(engineMap.get(h.engineId) || '')}">${esc(engineMap.get(h.engineId) || '引擎')}</a>` : '—'}</td>
    </tr>`,
    )
    .join('');

  return `${head('維修工單與機鐘打卡', 'Maintenance & Hours Hub', `全機隊共 ${machines.length} 台可打卡 · 自動同步掛載引擎時數`)}
    ${opsHubTabs(state, 'hours')}
    <section class="ef-panel hud-corner meter-panel"><form class="ef-form stack" id="meter-form">
      ${extras.notice || ''}
      <div class="meter-date-row">
        <label class="field meter-date-field"><span>打卡日期</span><input name="date" type="date" value="${esc(draft.date || today())}" required></label>
        <p class="ef-lede" style="margin:0">可於下方左側搜尋單台加入，或於右側依地盤／公司一鍵批次載入至打卡清單。</p>
      </div>

      <div class="meter-add-row">
        <section class="meter-picker-panel" aria-label="快速加入機械">
          <div class="meter-picker-head">
            <strong>快速加入機械</strong>
            <span class="ef-field" id="meter-pick-count">顯示 ${pickerShown} 台</span>
          </div>
          <input type="search" class="repair-search-input" data-meter-search value="${esc(mPicker.q || '')}" placeholder="搜尋編號、型號、地盤（如 CC02、啟德）..." aria-label="搜尋要加入的機械">
          <div class="meter-type-strip" role="group" aria-label="按機種篩選">${pickerTypes}</div>
          <div class="meter-picker-list">${pickerItems}</div>
          <p class="ef-empty" id="meter-pick-empty" style="margin:0.35rem 0 0"${pickerShown > 0 ? ' hidden' : ''}>找不到符合條件的機械。</p>
        </section>

        <aside class="meter-batch-panel" aria-label="快速批次載入">
          <div class="meter-picker-head">
            <strong>快速批次載入（免逐台新增）</strong>
          </div>
          <div class="batch-strip">
            <select data-batch-site aria-label="按地盤批次載入">
              <option value="">按地盤載入（全 ${siteCounts.size} 區）...</option>
              ${siteOptions}
            </select>
            <div class="batch-chips">
              ${COMPANIES.map((c) => `<button type="button" class="ef-chip" data-act="batch-meter" data-company="${esc(c)}">${esc(c)}</button>`).join('')}
              <button type="button" class="ef-chip" data-act="batch-meter" data-scope="active">全部運作中 (${machines.filter((m) => m.status === '運作中').length})</button>
            </div>
            ${total > 1 ? '<button type="button" class="dossier-sub-btn" data-act="clear-meter">重設打卡清單</button>' : ''}
          </div>
        </aside>
      </div>

      <div class="meter-sheet">
        <div class="meter-sheet-head">
          <div>
            <strong>本次打卡清單 (${total} 台)</strong>
            <small>僅提交已填寫「本次讀數」的列；未填寫的空白列會自動略過。</small>
          </div>
          <span class="meter-progress-pill">已填寫 ${filled} / ${total}</span>
        </div>
        <div class="meter-scroll"><table class="meter-table">
          <thead><tr><th>設備編號</th><th>型號與地盤</th><th class="num">上次讀數</th><th>本次讀數</th><th class="num">運行時數</th><th class="num">最新累計</th><th></th></tr></thead>
          <tbody>${rows}</tbody>
        </table></div>
        <div class="meter-foot">
          <span class="ef-field">已填寫 ${filled} / ${total} 列設備</span>
          <span class="ef-actions">
            <button class="ef-btn small" type="button" data-act="export-csv" data-kind="hours">匯出打卡紀錄 (.csv)</button>
            <button class="ef-btn small dossier-act-dark" type="button" data-act="save-meter">確認提交機鐘</button>
          </span>
        </div>
      </div>
    </form></section>

    <h2 class="ef-group-head"><span>近期機鐘打卡履歷</span><span class="ef-field">共 ${(state.hourLogs || []).length} 筆</span></h2>
    ${historyRows ? `<div class="ef-panel ef-table-wrap" style="margin-top:0.75rem"><table class="ef-table">
      <thead><tr><th>日期</th><th>機械</th><th class="num">上次錶面</th><th class="num">本次讀數</th><th class="num">本次運行</th><th class="num">累計機鐘</th><th>同步引擎</th></tr></thead>
      <tbody>${historyRows}</tbody>
    </table></div>` : '<p class="ef-empty">尚無歷史打卡紀錄。</p>'}`;
}

function renderRepairList(state, query, extras) {
  const mineId = extras.user?.id;
  const visible = state.repairs.filter((item) => item.status !== 'draft' || item.ownerId === mineId);
  let rows = visible.slice().sort((a, b) => latestDate(b).localeCompare(latestDate(a)));
  if (query.status) rows = rows.filter((item) => item.status === query.status);
  if (query.mine === '1') rows = rows.filter((item) => item.ownerId === mineId || item.sessions.some((session) => staffIdsOf(session).includes(mineId)));
  if (query.from || query.to) rows = rows.filter((item) => sessionInRange(item, query.from, query.to));
  if (query.rtype) rows = rows.filter((item) => item.sessions.some((session) => session.type === query.rtype));

  // Aggregate regular & overtime hours across filtered rows
  const sumStats = rows.reduce(
    (acc, r) => {
      const t = repairTotals(r);
      acc.reg += t.regular;
      acc.ot += t.ot;
      if (r.status === 'open') acc.open += 1;
      return acc;
    },
    { reg: 0, ot: 0, open: 0 },
  );

  const groups = new Map();
  for (const repair of rows) {
    const key = latestDate(repair).slice(0, 7);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(repair);
  }
  let markedRepair = false;
  const body = [...groups.entries()]
    .map(([key, items]) => {
      const records = items
        .map((item) => {
          const first = !markedRepair;
          markedRepair = true;
          return repairRecord(state, item, first);
        })
        .join('');
      return `<section class="group"><h3 class="ef-group-head"><span>${esc(key.replace('-', '.'))}</span><span class="ef-field">${items.length} 項</span></h3>
      <ul class="ef-records">${records}</ul></section>`;
    })
    .join('');

  const mine = query.mine === '1';
  const who = extras.user?.name || '';
  const typeOptions = ['', ...REPAIR_TYPES]
    .map((item) => `<option value="${esc(item)}"${(query.rtype || '') === item ? ' selected' : ''}>${item ? esc(item) : '全部類型'}</option>`)
    .join('');
  const statuses = [['', '全部狀態'], ['open', '進行中'], ['done', '已完成'], ['draft', '個人草稿']];
  const statusOptions = statuses
    .map(([value, label]) => `<option value="${value}"${(query.status || '') === value ? ' selected' : ''}>${label}</option>`)
    .join('');

  return `${head('維修工單與機鐘打卡', 'Maintenance & Hours Hub', `符合條件工單共 ${rows.length} 項 · 可直接切換至機鐘批次打卡`)}
    ${opsHubTabs(state, 'repairs')}
    <div class="repair-summary">
      <div class="ef-panel hud-corner"><span class="ef-eyebrow slash">Filtered</span><p class="kpi-num" style="margin-top:0.25rem">${rows.length}<small>張工單</small></p></div>
      <div class="ef-panel hud-corner"><span class="ef-eyebrow slash">Open Jobs</span><p class="kpi-num" style="margin-top:0.25rem">${sumStats.open}<small>進行中</small></p></div>
      <div class="ef-panel hud-corner"><span class="ef-eyebrow slash">Regular Shift</span><p class="kpi-num" style="margin-top:0.25rem;font-size:1.55rem">${esc(fmtMinutes(sumStats.reg))}</p></div>
      <div class="ef-panel hud-corner"><span class="ef-eyebrow slash">Overtime</span><p class="kpi-num" style="margin-top:0.25rem;font-size:1.55rem">${esc(fmtMinutes(sumStats.ot))}</p></div>
    </div>

    <div class="scope-switch" role="group" aria-label="維修範圍">
      <button class="ef-btn${mine ? '' : ' go'}" type="button" aria-pressed="${mine ? 'false' : 'true'}" data-act="repair-scope" data-value="">全部維修紀錄</button>
      <button class="ef-btn${mine ? ' go' : ''}" type="button" aria-pressed="${mine ? 'true' : 'false'}" data-act="repair-scope" data-value="mine">個人參與紀錄${who ? ` · ${esc(who)}` : ''}</button>
    </div>
    <div class="repair-filters">
      <label class="field"><span>日期由</span><input type="date" data-repair-filter="from" value="${esc(query.from || '')}"${query.from ? ' class="is-on"' : ''}></label>
      <label class="field"><span>日期至</span><input type="date" data-repair-filter="to" value="${esc(query.to || '')}"${query.to ? ' class="is-on"' : ''}></label>
      <label class="field"><span>維修類型</span><select data-repair-filter="rtype"${query.rtype ? ' class="is-on"' : ''}>${typeOptions}</select></label>
      <label class="field"><span>工單狀態</span><select data-repair-filter="status"${query.status ? ' class="is-on"' : ''}>${statusOptions}</select></label>
    </div>
    ${searchBox('搜尋工單編號、機械、引擎或地盤...', extras.q)}
    <div class="lede-row">
      <p class="ef-lede">正班為每日 08:00–18:00；未完成工單可分次「續做」並獨立累計正班與加班時數。</p>
      <span class="ef-actions">
        <a class="ef-btn go" href="#/repairs/new">+ 填寫維修</a>
        <a class="ef-btn" href="#/hours">紀錄機鐘</a>
        <button class="ef-btn" type="button" data-act="export-csv" data-kind="repairs">匯出月報 (.csv)</button>
      </span>
    </div>
    <div id="list-slot">${body}</div>
    <p class="ef-empty" id="list-empty" ${body ? 'hidden' : ''}>沒有符合條件的維修紀錄。</p>`;
}

function renderRepair(state, repair) {
  if (!repair) return missingRecord('維修', '#/repairs');
  const subject = repairSubject(state, repair);
  const totals = repairTotals(repair);
  const targetMachine = repair.assetKind !== 'engine' && repair.machineId ? machineById(repair.machineId) : null;
  const targetEngine = repair.assetKind === 'engine' && repair.engineId ? engineById(repair.engineId) : null;
  const isOpen = repair.status === 'open';

  // Aggregate unique crew & all parts across sessions
  const allCrewIds = new Set();
  const allParts = [];
  for (const s of repair.sessions || []) {
    for (const sid of staffIdsOf(s)) allCrewIds.add(sid);
    for (const pt of s.parts || []) {
      if (pt?.name) allParts.push({ ...pt, date: s.date });
    }
  }
  const crewNames = [...allCrewIds].map((id) => personById(id)?.name).filter(Boolean);
  const regShare = totals.total > 0 ? Math.round((totals.regular / totals.total) * 100) : 100;
  const otShare = Math.max(0, 100 - regShare);
  const latestLoc = repair.sessions?.at(-1)?.location || targetMachine?.site || '—';

  // Related work orders on the same machine/engine
  const related = (state.repairs || [])
    .filter(
      (r) =>
        r.id !== repair.id &&
        r.status !== 'draft' &&
        ((repair.machineId && r.machineId === repair.machineId) ||
          (repair.engineId && r.engineId === repair.engineId)),
    )
    .sort((a, b) => latestDate(b).localeCompare(latestDate(a)))
    .slice(0, 4);

  const sessions = repair.sessions
    .map((session, index) => {
      const part = splitShift(session.start, session.end);
      const names = staffIdsOf(session).map((id) => personById(id)?.name).filter(Boolean);
      const partsHtml = session.parts?.length
        ? `<div class="wo-parts-chips">${session.parts
            .map(
              (item) =>
                `<span class="wo-part-chip"><strong>${esc(item.name)}</strong> × ${esc(item.qty || '1')}${item.partNo ? ` <small>${esc(item.partNo)}</small>` : ''}</span>`,
            )
            .join('')}</div>`
        : '<span class="wo-muted">沒有更換零件</span>';
      return `<section class="wo-session-card ef-panel hud-corner">
        <header class="wo-session-head">
          <div class="wo-session-head-left">
            <span class="ef-tag is-current">SESSION ${String(index + 1).padStart(2, '0')}</span>
            <h3>第 ${index + 1} 次出勤紀錄</h3>
            <span class="wo-type-pill">${esc(session.type)}</span>
          </div>
          <div class="wo-session-head-right">
            <span class="ef-field">${esc(fmtDate(session.date))} · ${esc(session.start)}–${esc(session.end)}</span>
            ${isOpen ? `<a class="ef-btn small" href="#/repairs/${esc(repair.number)}/edit/${encodeURIComponent(session.id)}">修改這次紀錄</a>` : ''}
          </div>
        </header>

        <div class="wo-session-meta">
          <div class="wo-meta-item"><span>修理人員</span><strong>${esc(names.join('、') || '—')}</strong></div>
          <div class="wo-meta-item"><span>作業地點</span><strong>${esc(session.location || '—')}</strong></div>
          <div class="wo-meta-item"><span>正班時數</span><strong>${esc(fmtMinutes(part?.regularMin || 0))}</strong></div>
          <div class="wo-meta-item"><span>加班時數</span><strong class="${part?.otMin ? 'wo-ot-val' : ''}">${esc(fmtMinutes(part?.otMin || 0))}</strong></div>
        </div>

        <div class="wo-session-notes">
          <div class="wo-note-box">
            <span class="ef-eyebrow">FAULT // 故障原因</span>
            <p>${esc(session.fault || '沒有填寫（例行保養／檢查）')}</p>
          </div>
          <div class="wo-note-box">
            <span class="ef-eyebrow">PROCESS // 維修過程</span>
            <p>${esc(session.process || '—')}</p>
          </div>
        </div>

        <div class="wo-session-parts">
          <span class="ef-eyebrow">PARTS // 更換零件</span>
          ${partsHtml}
        </div>
      </section>`;
    })
    .join('');

  const openActions = isOpen
    ? `<a class="ef-btn go small" href="#/repairs/${esc(repair.number)}/session">+ 續做下一次</a>
       <button class="ef-btn small" type="button" data-act="complete-repair" data-id="${esc(repair.id)}">標為完成結案</button>`
    : '';

  const assetRows = targetMachine
    ? `<li><span>設備編號</span><strong class="ef-field">${esc(targetMachine.code)}</strong></li>
       <li><span>廠牌型號</span><span>${esc(targetMachine.manufacturer)} ${esc(targetMachine.model)}</span></li>
       <li><span>所屬公司</span><span>${esc(targetMachine.company)}</span></li>
       <li><span>目前狀態</span><span class="ef-state ${targetMachine.status === '運作中' ? 'is-ok' : targetMachine.status === '停用' ? 'is-danger' : 'is-alert'}">${esc(targetMachine.status)}</span></li>
       <li><span>所在地盤</span><span>${esc(targetMachine.site || '—')}</span></li>
       <li><span>累計機鐘</span><strong class="ef-field">${num(targetMachine.hours)} 小時</strong></li>`
    : targetEngine
      ? `<li><span>引擎編號</span><strong class="ef-field">${esc(targetEngine.code)}</strong></li>
         <li><span>廠牌型號</span><span>${esc(targetEngine.manufacturer)} ${esc(targetEngine.model)}</span></li>
         <li><span>累計機鐘</span><strong class="ef-field">${num(targetEngine.hours)} 小時</strong></li>
         <li><span>燃料／排放</span><span>${esc(targetEngine.fuel || '柴油')} · ${esc(targetEngine.emission || '—')}</span></li>`
      : `<li><span>目標設備</span><span>${esc(subject.code)} ${esc(subject.name)}</span></li>`;

  const partsManifestHtml = allParts.length
    ? `<ul class="ef-ledger">${allParts
        .map(
          (p) =>
            `<li><span>${esc(p.name)}${p.partNo ? ` <small class="wo-muted">(${esc(p.partNo)})</small>` : ''}</span><span class="ef-field">× ${esc(p.qty || '1')}</span></li>`,
        )
        .join('')}</ul>`
    : '<p class="ef-empty" style="margin:0.4rem 0 0">本工單尚未記錄任何更換零件。</p>';

  const relatedHtml = related.length
    ? `<ul class="ef-records" style="margin-top:0.5rem">${related
        .map(
          (r) => `<li><a class="ef-record" href="#/repairs/${esc(r.number)}">
            <span class="ef-tag${r.status === 'open' ? ' is-current' : ''}">${esc(r.number)}</span>
            <span class="ef-field">${esc(fmtDate(latestDate(r)))}</span>
            <span class="name">${esc(r.sessions?.at(-1)?.type || '維修')}</span>
            <span class="ef-field">${r.status === 'open' ? '進行中' : '已完成'}</span>
          </a></li>`,
        )
        .join('')}</ul>`
    : '<p class="ef-empty" style="margin:0.4rem 0 0">此設備目前沒有其他維修工單。</p>';

  return `<article class="wo-page">
    <header class="wo-banner ef-panel hud-corner">
      <div class="wo-banner-top">
        <div class="wo-banner-left">
          <p class="ef-crumb" style="margin:0 0 0.35rem"><a href="#/repairs">維修工單</a><span>${esc(repair.number)}</span></p>
          <div class="wo-title-row">
            <span class="ef-tag is-current">${esc(repair.number)}</span>
            <h1 tabindex="-1">${esc(subject.code)} ${esc(subject.name)}</h1>
            <span class="ef-state ${isOpen ? 'is-alert' : 'is-ok'}">${isOpen ? '進行中' : '已完成'}</span>
          </div>
          <p class="wo-banner-sub">
            ${esc(fmtDate(repair.openedOn))} 開立${repair.closedOn ? ` · ${esc(fmtDate(repair.closedOn))} 結案` : ''} · ${esc(latestLoc)} · 共 ${repair.sessions.length} 次出勤 · 累計 ${esc(fmtMinutes(totals.total))}
          </p>
        </div>
        <div class="wo-banner-actions">
          ${openActions}
          <button class="ef-btn small" type="button" data-act="print-page">列印工單 / PDF</button>
          <a class="ef-btn small" href="${subject.href}">開啟設備檔案 →</a>
          <button class="ef-btn small danger" type="button" data-act="delete-repair" data-id="${esc(repair.id)}">刪除工單</button>
        </div>
      </div>
    </header>

    <div class="wo-grid">
      <div class="wo-main">
        <div class="wo-section-title">
          <span class="ef-eyebrow slash">Service Sessions // 出勤與檢修紀錄 (${repair.sessions.length})</span>
        </div>
        ${sessions || '<section class="ef-panel"><p class="ef-empty">這項維修還沒有任何一次紀錄。</p></section>'}
      </div>

      <aside class="wo-side">
        <section class="ef-panel hud-corner wo-side-card">
          <h2><span class="ef-pair"><span class="ef-eyebrow slash">Labor Telemetry</span><span>工時與參與人力</span></span></h2>
          <div class="wo-kpi-3">
            <div class="wo-kpi-box"><span>累計總工時</span><strong>${esc(fmtMinutes(totals.total))}</strong></div>
            <div class="wo-kpi-box"><span>正班合計</span><strong>${esc(fmtMinutes(totals.regular))}</strong></div>
            <div class="wo-kpi-box${totals.ot ? ' is-ot' : ''}"><span>加班合計</span><strong>${esc(fmtMinutes(totals.ot))}</strong></div>
          </div>
          <div class="wo-shift-bar" aria-hidden="true">
            <i class="is-reg" style="width:${regShare}%"></i>
            <i class="is-ot" style="width:${otShare}%"></i>
          </div>
          <div class="wo-crew-row">
            <span class="ef-eyebrow">參與人員 (${crewNames.length})</span>
            <div class="wo-crew-pills">${crewNames.length ? crewNames.map((n) => `<span class="ef-tag">${esc(n)}</span>`).join('') : '<span class="wo-muted">—</span>'}</div>
          </div>
        </section>

        <section class="ef-panel hud-corner wo-side-card">
          <h2><span class="ef-pair"><span class="ef-eyebrow slash">Target Asset</span><span>目標設備檔案</span></span> <a href="${subject.href}">詳情 →</a></h2>
          <ul class="ef-ledger">${assetRows}</ul>
        </section>

        <section class="ef-panel hud-corner wo-side-card">
          <h2><span class="ef-pair"><span class="ef-eyebrow slash">Parts Manifest</span><span>更換零件彙整 (${allParts.length})</span></span></h2>
          ${partsManifestHtml}
        </section>

        <section class="ef-panel hud-corner wo-side-card">
          <h2><span class="ef-pair"><span class="ef-eyebrow slash">Related Orders</span><span>同設備其他工單</span></span></h2>
          ${relatedHtml}
        </section>
      </aside>
    </div>
  </article>`;
}

function renderRepairForm(state, extras) {
  const draft = extras.draft;
  if (!draft) return missingRecord('維修', '#/repairs');
  const repair = state.repairs.find((item) => item.id === draft.repairId);
  const continuing = Boolean(repair && repair.status !== 'draft');
  const openRepairs = state.repairs.filter((item) => item.status === 'open');
  const shift = splitShift(draft.start, draft.end);
  const step = draft.step;
  let body = '';
  if (step === 1) {
    const kinds = [
      ['machine', '機械設備 (Machines)', '選擇此類型 →'],
      ['engine', '動力引擎 (Engines)', '選擇此類型 →'],
      ['drill', '鑽具設備 (Drilling Tools)', '選擇此類型 →'],
      ['tool', '地盤工具 (吊人籠 / 風煤籠 / 水缸)', '選擇此類型 →'],
      ['electrical', '電器設備', '即將開放'],
    ];
    const cards = kinds
      .map(([kind, name, action]) => {
        const on = draft.equipType === kind;
        return `<button type="button" class="kind-card${on ? ' is-current' : ''}" aria-pressed="${on}" data-act="repair-kind" data-kind="${kind}"><span class="name">${name}</span><span class="ef-field">${action}</span></button>`;
      })
      .join('');
    body = `<p class="ef-lede">請選擇這次維修或保養的目標設備類型。</p><div class="kind-grid">${cards}</div>`;
  } else if (step === 2) {
    const pickingEngine = draft.assetKind === 'engine';
    const pickingDrill = draft.assetKind === 'drill';
    const pickingTool = draft.assetKind === 'tool';
    const picker = extras.repairPicker || { q: '', type: '', site: '' };
    const selectedId = continuing
      ? pickingEngine
        ? repair?.engineId
        : pickingDrill
          ? repair?.drillId
          : pickingTool
            ? repair?.toolId
            : repair?.machineId
      : pickingEngine
        ? draft.engineId || state.engines?.[0]?.id || ''
        : pickingDrill
          ? draft.drillId || state.drills?.[0]?.id || ''
          : pickingTool
            ? draft.toolId || state.siteTools?.[0]?.id || ''
            : draft.machineId || state.machines?.[0]?.id || '';
    const matchedOpen = selectedId
      ? openRepairs.filter((item) =>
          pickingEngine
            ? item.assetKind === 'engine' && item.engineId === selectedId
            : pickingDrill
              ? item.assetKind === 'drill' && item.drillId === selectedId
              : pickingTool
                ? item.assetKind === 'tool' && item.toolId === selectedId
                : !['engine', 'drill', 'tool'].includes(item.assetKind) && item.machineId === selectedId,
        )
      : [];
    const continues = matchedOpen
      .map((item) => {
        const subject = repairSubject(state, item);
        const on = continuing && draft.repairId === item.id;
        return `<button type="button" class="ef-chip${on ? ' is-active' : ''}" aria-pressed="${on}" data-act="continue-repair" data-id="${esc(item.id)}">續做 ${esc(item.number)} · ${esc(subject.code)}</button>`;
      })
      .join('');

    const selectName = pickingEngine ? 'engineId' : pickingDrill ? 'drillId' : pickingTool ? 'toolId' : 'machineId';
    const openByAsset = new Set(
      openRepairs.map((r) =>
        r.assetKind === 'engine'
          ? `e:${r.engineId}`
          : r.assetKind === 'drill'
            ? `d:${r.drillId}`
            : r.assetKind === 'tool'
              ? `t:${r.toolId}`
              : `m:${r.machineId}`,
      ),
    );

    let selectedSummary = '尚未選擇設備';
    let filterBar = '';
    let cardsHtml = '';
    let totalPoolCount = 0;
    let shownCount = 0;

    if (pickingTool) {
      const tools = (state.siteTools || []).slice().sort((a, b) => a.code.localeCompare(b.code));
      const picked = tools.find((t) => t.id === selectedId);
      if (picked) {
        selectedSummary = `<span class="dossier-engine-badge">${esc(picked.code)}</span> <strong>${esc(picked.name)}</strong> <span class="ef-field">· ${esc(picked.site)} · ${esc(picked.swl || picked.spec)}</span>`;
      }
      const qNeedle = String(picker.q || '').trim().toLowerCase();
      totalPoolCount = tools.length;
      cardsHtml = tools
        .map((t) => {
          const hasOpen = openByAsset.has(`t:${t.id}`);
          const searchStr = `${t.code} ${t.name} ${t.spec} ${t.site} ${t.company}`.toLowerCase();
          const hide = Boolean(qNeedle && !searchStr.includes(qNeedle));
          if (!hide) shownCount += 1;
          const on = t.id === selectedId;
          return `<label class="repair-pick-card${on ? ' is-selected' : ''}${hasOpen ? ' is-repairing' : ''}" data-search="${esc(searchStr)}"${hide ? ' hidden' : ''}>
            <input type="radio" name="${selectName}" value="${esc(t.id)}" data-repair-asset${on ? ' checked' : ''}>
            <div class="repair-pick-top">
              <span class="repair-pick-code">${esc(t.code)}</span>
              <span class="ef-state ${t.status === '待檢驗／維修' ? 'is-alert' : ''}">${esc(t.status)}</span>
            </div>
            <div class="repair-pick-name">${esc(t.name)}</div>
            <div class="repair-pick-meta">${esc(t.site)} · ${esc(t.swl || '—')}</div>
          </label>`;
        })
        .join('');
      filterBar = `<div class="repair-pick-bar">
        <label class="ef-search" style="margin:0;flex:1 1 16rem">
          <input type="search" data-repair-search value="${esc(picker.q)}" placeholder="輸入地盤工具編號 (TL-MC01)、吊人籠、風煤籠、水缸或地盤..." aria-label="搜尋地盤工具">
        </label>
        <span class="ef-field" id="repair-pick-count">顯示 ${shownCount} / ${totalPoolCount} 件</span>
      </div>`;
    } else if (pickingDrill) {
      const drills = (state.drills || []).slice().sort((a, b) => a.code.localeCompare(b.code));
      const picked = drills.find((d) => d.id === selectedId);
      if (picked) {
        selectedSummary = `<span class="dossier-engine-badge">${esc(picked.code)}</span> <strong>${esc(picked.name)}</strong> <span class="ef-field">· ${esc(picked.site)} · ${esc(picked.spec)}</span>`;
      }
      const qNeedle = String(picker.q || '').trim().toLowerCase();
      totalPoolCount = drills.length;
      cardsHtml = drills
        .map((d) => {
          const hasOpen = openByAsset.has(`d:${d.id}`);
          const searchStr = `${d.code} ${d.name} ${d.spec} ${d.site} ${d.company}`.toLowerCase();
          const hide = Boolean(qNeedle && !searchStr.includes(qNeedle));
          if (!hide) shownCount += 1;
          const on = d.id === selectedId;
          return `<label class="repair-pick-card${on ? ' is-selected' : ''}${hasOpen ? ' is-repairing' : ''}" data-search="${esc(searchStr)}"${hide ? ' hidden' : ''}>
            <input type="radio" name="${selectName}" value="${esc(d.id)}" data-repair-asset${on ? ' checked' : ''}>
            <div class="repair-pick-top">
              <span class="repair-pick-code">${esc(d.code)}</span>
              <span class="ef-state ${d.status === '翻新維修' ? 'is-alert' : ''}">${esc(d.status)}</span>
            </div>
            <div class="repair-pick-name">${esc(d.name)}</div>
            <div class="repair-pick-meta">${esc(d.site)} · ${num(d.wearMeters)}/${num(d.maxMeters)}m</div>
          </label>`;
        })
        .join('');
      filterBar = `<div class="repair-pick-bar">
        <label class="ef-search" style="margin:0;flex:1 1 16rem">
          <input type="search" data-repair-search value="${esc(picker.q)}" placeholder="輸入鑽具編號 (DR-HM01)、名稱、規格或地盤..." aria-label="搜尋鑽具">
        </label>
        <span class="ef-field" id="repair-pick-count">顯示 ${shownCount} / ${totalPoolCount} 件</span>
      </div>`;
    } else if (pickingEngine) {
      const engines = (state.engines || []).slice().sort((a, b) => a.code.localeCompare(b.code));
      const picked = engines.find((e) => e.id === selectedId);
      if (picked) {
        const host = state.machines.find((m) => m.id === picked.mountedMachineId);
        selectedSummary = `<span class="dossier-engine-badge">${esc(picked.code)}</span> <strong>${esc(picked.manufacturer)} ${esc(picked.model)}</strong> <span class="ef-field">· ${host ? `掛載於 ${esc(host.code)}` : '庫存待命'} · S/N ${esc(picked.serial)}</span>`;
      }
      const qNeedle = String(picker.q || '').trim().toLowerCase();
      totalPoolCount = engines.length;
      cardsHtml = engines
        .map((e) => {
          const host = state.machines.find((m) => m.id === e.mountedMachineId);
          const hasOpen = openByAsset.has(`e:${e.id}`);
          const searchStr = `${e.code} ${e.manufacturer} ${e.model} ${e.serial} ${host?.code || '庫存'}`.toLowerCase();
          const hide = Boolean(qNeedle && !searchStr.includes(qNeedle));
          if (!hide) shownCount += 1;
          const on = e.id === selectedId;
          return `<button type="button" class="repair-pick-card${on ? ' is-selected' : ''}" data-act="repair-pick-asset" data-kind="engine" data-id="${esc(e.id)}" data-search="${esc(searchStr)}"${hide ? ' hidden' : ''}${continuing ? ' disabled' : ''}>
            <div class="repair-pick-head">
              <span class="repair-pick-code">${esc(e.code)}</span>
              ${hasOpen ? '<span class="repair-pick-open">未完成工單</span>' : ''}
            </div>
            <strong class="repair-pick-model">${esc(e.manufacturer)} ${esc(e.model)}</strong>
            <span class="repair-pick-meta">${host ? `掛載於 ${esc(host.code)}` : '庫存待命'} · ${num(e.hours)} h</span>
          </button>`;
        })
        .join('');
    } else {
      const machines = state.machines.slice().sort((a, b) => a.code.localeCompare(b.code));
      const picked = machines.find((m) => m.id === selectedId);
      if (picked) {
        const pt = typeOf(picked.type, state);
        selectedSummary = `<span class="dossier-engine-badge">${esc(picked.code)}</span> <strong>${esc(picked.manufacturer)} ${esc(picked.model)}</strong> <span class="ef-field">· ${esc(pt?.short || picked.type)} · ${esc(picked.site)} · ${esc(picked.company)}</span>`;
      }
      const sites = [...new Set(machines.map((m) => m.site).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-Hant'));
      const siteOptions = [`<option value="">全部地盤 (${sites.length})</option>`, ...sites.map((s) => `<option value="${esc(s)}"${picker.site === s ? ' selected' : ''}>${esc(s)}</option>`)].join('');
      const downCount = machines.filter((m) => m.status === '維修中' || openByAsset.has(`m:${m.id}`)).length;
      const typeChips = [
        ['', `全部 (${machines.length})`],
        ['__DOWN__', `維修中 (${downCount})`],
        ...(state.machineTypes || []).map((t) => [t.code, `${t.code} ${t.short} (${machines.filter((m) => m.type === t.code).length})`]),
      ]
        .map(
          ([code, text]) =>
            `<button type="button" class="ef-chip${picker.type === code ? ' is-active' : ''}" data-act="repair-pick-type" data-type="${esc(code)}">${esc(text)}</button>`,
        )
        .join('');

      filterBar = `<div class="repair-picker-filters">
        <div class="repair-picker-row">
          <input type="search" class="repair-search-input" data-repair-search value="${esc(picker.q || '')}" placeholder="搜尋機械編號、廠商、型號、地盤、序列號（如 CC01、啟德）..." aria-label="搜尋機械">
          <select class="repair-site-select" data-repair-site aria-label="按地盤篩選">${siteOptions}</select>
        </div>
        <div class="repair-type-chips" role="group" aria-label="按機種快速篩選">${typeChips}</div>
      </div>`;

      const filtered = machines.filter((m) => {
        if (picker.site && m.site !== picker.site) return false;
        if (picker.type === '__DOWN__') return m.status === '維修中' || openByAsset.has(`m:${m.id}`);
        if (picker.type && m.type !== picker.type) return false;
        return true;
      });
      totalPoolCount = filtered.length;
      const qNeedle = String(picker.q || '').trim().toLowerCase();
      cardsHtml = filtered
        .map((m) => {
          const t = typeOf(m.type, state);
          const hasOpen = openByAsset.has(`m:${m.id}`);
          const searchStr = `${m.code} ${m.manufacturer} ${m.model} ${m.site} ${m.company} ${m.serial} ${t?.name || ''} ${t?.short || ''}`.toLowerCase();
          const hide = Boolean(qNeedle && !searchStr.includes(qNeedle));
          if (!hide) shownCount += 1;
          const on = m.id === selectedId;
          return `<button type="button" class="repair-pick-card${on ? ' is-selected' : ''}" data-act="repair-pick-asset" data-kind="machine" data-id="${esc(m.id)}" data-search="${esc(searchStr)}"${hide ? ' hidden' : ''}${continuing ? ' disabled' : ''}>
            <div class="repair-pick-head">
              <span class="repair-pick-code">${esc(m.code)}</span>
              ${hasOpen ? '<span class="repair-pick-open">未完成工單</span>' : `<span class="repair-pick-status ${m.status === '維修中' ? 'is-warn' : ''}">${esc(m.status)}</span>`}
            </div>
            <strong class="repair-pick-model">${esc(m.manufacturer)} ${esc(m.model)}</strong>
            <span class="repair-pick-meta">${esc(m.site)} · ${esc(m.company)}</span>
          </button>`;
        })
        .join('');
    }

    const searchInputForEngine = pickingEngine
      ? `<div class="repair-picker-filters"><input type="search" class="repair-search-input" data-repair-search value="${esc(picker.q || '')}" placeholder="搜尋引擎編號、型號、宿主機械（如 EN02、CC02）..." aria-label="搜尋引擎"></div>`
      : '';

    body = `<input type="hidden" name="${selectName}" value="${esc(selectedId)}">
      <div class="repair-selected-bar">
        <div class="repair-selected-main">
          <span class="ef-eyebrow slash">Selected Asset // 已選目標</span>
          <div class="repair-selected-info">${selectedSummary}</div>
          <small class="repair-selected-hint">${matchedOpen.length ? '此設備目前有未完成工單，可點選下方「續做」附加於既有工單，或直接按「下一步」新開工單。' : '此設備目前沒有未完成工單，可直接按「下一步」新開工單。'}</small>
        </div>
        ${continuing ? '<button class="ef-btn small" type="button" data-act="new-repair">改為新開一張工單</button>' : ''}
      </div>
      ${continues ? `<div class="filters" role="group" aria-label="未完成維修"><span class="filter-label">// 此設備未完成工單：</span>${continues}</div>` : ''}
      <div class="repair-picker-box${continuing ? ' is-locked' : ''}">
        <div class="repair-picker-top">
          <strong>${pickingEngine ? '選擇目標引擎' : '快速選擇目標機械'}</strong>
          <span class="ef-field" id="repair-pick-count">顯示 ${shownCount} / ${totalPoolCount} 台</span>
        </div>
        ${filterBar || searchInputForEngine}
        <div class="repair-picker-grid">${cardsHtml}</div>
        <p class="ef-empty" id="repair-pick-empty" style="margin:0.5rem 0 0"${shownCount > 0 ? ' hidden' : ''}>找不到符合條件的設備，請調整搜尋關鍵字或篩選條件。</p>
      </div>`;
  } else {
    const types = REPAIR_TYPES.map((item) => `<option${item === draft.type ? ' selected' : ''}>${esc(item)}</option>`).join('');
    const parts = (draft.parts.length ? draft.parts : [{ name: '', qty: '1', partNo: '' }]).map((part, index) => partRow(part, index)).join('');
    body = `${lockedAsset(state, draft, repair)}
      <div class="grid-2">
        ${field('出勤日期', 'date', draft.date, '', 'date')}
        ${field('作業地點', 'location', draft.location)}
      </div>
      ${staffPicker(state, draft)}
      <div class="grid-2">
        ${field('開始時間', 'start', draft.start, '', 'time')}
        ${field('結束時間', 'end', draft.end, '', 'time')}
      </div>
      <p class="ef-lede">正班為 08:00 至 18:00（共 10 小時），其餘時段自動計入加班。</p>
      <div class="shift-readout" id="shift-readout">${shiftBox(shift)}</div>
      <label class="field"><span>維修類型</span><select name="type">${types}</select></label>
      <label class="field"><span>故障原因</span><textarea name="fault" rows="3">${esc(draft.fault)}</textarea><small>保養和例行檢查可留空；突發維修必填故障原因。</small></label>
      <label class="field"><span>維修及處理過程</span><textarea name="process" rows="4">${esc(draft.process)}</textarea></label>
      <div class="stack" id="parts">${parts}<p class="ef-actions"><button class="ef-btn small" type="button" data-act="add-part">+ 加一件更換零件</button></p></div>`;
  }
  const next =
    step === 2
      ? '<button class="ef-btn go" type="button" data-act="repair-next">下一步 →</button>'
      : step > 2
        ? `<button class="ef-btn go" type="button" data-act="repair-submit" data-finish="1">提交並完成結案</button>
       <button class="ef-btn" type="button" data-act="repair-submit" data-finish="0">提交，尚未完成（待續做）</button>`
        : '';
  const keep =
    step > 1 && (!repair || repair.status === 'draft')
      ? '<button class="ef-btn" type="button" data-act="save-draft">存為個人草稿</button>'
      : '';
  const drop =
    repair?.status === 'draft'
      ? `<button class="ef-btn danger" type="button" data-act="delete-repair" data-id="${esc(repair.id)}">刪除草稿</button>`
      : '';
  return `${head(repair?.status === 'draft' ? '編輯維修草稿' : repair ? '續做維修工單' : '填寫維修工單', 'Work Order Wizard', repair ? repair.number : '新開紀錄')}
    <section class="ef-panel"><form class="ef-form stack" id="repair-form">
      ${stepBar(step)}
      ${extras.notice || ''}
      ${body}
      <p class="ef-actions">${next}${keep}${drop}<a class="ef-btn" href="${repair && repair.status !== 'draft' ? `#/repairs/${esc(repair.number)}` : '#/repairs'}">取消</a></p>
    </form></section>`;
}

function renderRepairEdit(state, extras) {
  const draft = extras.draft;
  const repair = draft?.repairId ? state.repairs.find((item) => item.id === draft.repairId) : null;
  const session = repair?.sessions.find((item) => item.id === draft?.sessionId);
  if (!repair || repair.status !== 'open' || !session) return missingRecord('維修', repair ? `#/repairs/${repair.number}` : '#/repairs');
  const index = repair.sessions.findIndex((item) => item.id === session.id);
  const shift = splitShift(draft.start, draft.end);
  const types = REPAIR_TYPES.map((item) => `<option${item === draft.type ? ' selected' : ''}>${esc(item)}</option>`).join('');
  const parts = (draft.parts.length ? draft.parts : [{ name: '', qty: '1', partNo: '' }]).map((part, row) => partRow(part, row)).join('');
  return `${head('修改出勤紀錄', 'Edit Session', `${repair.number} · 第 ${index + 1} 次`)}
    <section class="ef-panel"><form class="ef-form stack" id="repair-form">
      ${extras.notice || ''}
      ${lockedAsset(state, draft, repair)}
      <div class="grid-2">
        ${field('日期', 'date', draft.date, '', 'date')}
        ${field('地點', 'location', draft.location)}
      </div>
      ${staffPicker(state, draft)}
      <div class="grid-2">
        ${field('開始時間', 'start', draft.start, '', 'time')}
        ${field('結束時間', 'end', draft.end, '', 'time')}
      </div>
      <p class="ef-lede">正班為 08:00 至 18:00，共 10 小時。工單標為完成後將鎖定不可修改。</p>
      <div class="shift-readout" id="shift-readout">${shiftBox(shift)}</div>
      <label class="field"><span>維修類型</span><select name="type">${types}</select></label>
      <label class="field"><span>故障原因</span><textarea name="fault" rows="3">${esc(draft.fault)}</textarea><small>保養和檢查可以留空。突發維修要填原因。</small></label>
      <label class="field"><span>維修過程</span><textarea name="process" rows="4">${esc(draft.process)}</textarea></label>
      <div class="stack" id="parts">${parts}<p class="ef-actions"><button class="ef-btn small" type="button" data-act="add-part">+ 加一件零件</button></p></div>
      <p class="ef-actions">
        <button class="ef-btn go" type="button" data-act="save-session">保存修改</button>
        <a class="ef-btn" href="#/repairs/${esc(repair.number)}">取消</a>
      </p>
    </form></section>`;
}

function staffPicker(state, draft) {
  const picked = draft.staffIds?.length ? draft.staffIds : draft.staffId ? [draft.staffId] : [];
  const names = picked.map((id) => state.people.find((person) => person.id === id)?.name).filter(Boolean);
  const hidden = picked.map((id) => `<input type="hidden" name="staffId" value="${esc(id)}">`).join('');
  const label = names.length ? names.join('、') : '選擇參與人員';
  return `<label class="field">
    <span>負責及參與人員（可多選）</span>
    <button class="staff-box${names.length ? '' : ' is-empty'}" type="button" data-act="pick-staff">${esc(label)}</button>
    ${hidden}
  </label>`;
}

function renderMapPage(state, query = {}, extras = {}) {
  const selectedCode = query.at || '';
  const selectedSite = query.site || '';
  const mstatus = query.mstatus || '';
  const company = query.company || '';
  const mtype = query.mtype || '';
  const q = extras.mapQ || '';

  const visible = filteredMapMachines(state, { mstatus, company, mtype, q });
  const sites = groupMachinesBySite(state, visible);
  const alertCount = state.machines.filter((m) => machineNeedsLook(state, m)).length;
  const mode = getMapMode();

  const companyOpts = [['', '全部公司'], ...COMPANIES.map((c) => [c, `${c} (${state.machines.filter((m) => m.company === c).length})`])]
    .map(([v, label]) => `<option value="${esc(v)}"${company === v ? ' selected' : ''}>${esc(label)}</option>`)
    .join('');

  const typeOpts = [
    ['', `全部機種 (${(state.machineTypes || []).length} 類)`],
    ...(state.machineTypes || []).map((t) => [t.code, `${t.code} ${t.name} (${state.machines.filter((m) => m.type === t.code).length})`]),
  ]
    .map(([v, label]) => `<option value="${esc(v)}"${mtype === v ? ' selected' : ''}>${esc(label)}</option>`)
    .join('');

  const statusOpts = [
    ['', `全部狀態 (${state.machines.length})`],
    ['alert', `需關注 / 預警 (${alertCount})`],
    ...STATUSES.map((s) => [s, `${s} (${state.machines.filter((m) => m.status === s).length})`]),
  ]
    .map(([v, label]) => `<option value="${esc(v)}"${mstatus === v ? ' selected' : ''}>${esc(label)}</option>`)
    .join('');

  const selectedMachine = findCode(state, selectedCode);
  const selectedSiteObj = selectedSite ? sites.find((s) => s.name === selectedSite) : null;
  const initialCard = selectedMachine
    ? renderMapCard(selectedMachine, state)
    : selectedSiteObj
      ? renderSiteMapCard(selectedSiteObj, state)
      : renderMapCard(null, state, sites);

  const siteMatrixCards = sites
    .map((site) => {
      const share = site.count ? site.active / site.count : 0;
      const pills = site.machines
        .map((m) => {
          const alert = machineNeedsLook(state, m);
          return `<button type="button" class="${alert ? 'is-alert' : ''}" data-act="map-focus" data-code="${esc(m.code)}" title="${esc(m.code)} · ${esc(typeOf(m.type, state)?.name || '')} (${esc(m.status)})">${esc(m.code)}</button>`;
        })
        .join('');
      return `<li class="site-card hud-corner${site.name === selectedSite ? ' is-current' : ''}" data-site-card="${esc(site.name)}">
        <div class="site-card-head">
          <button type="button" class="site-card-title" data-act="site-focus" data-site="${esc(site.name)}">
            <small>// ${esc(site.zone)}</small>
            <strong>${esc(site.name)}</strong>
          </button>
          <span class="ef-tag${site.alerts ? ' is-current' : ''}">${site.count} 台</span>
        </div>
        <div class="ef-progress" aria-hidden="true" style="--p:${share.toFixed(2)}">
          <span class="ef-field">運作中 ${site.active} · 維修 ${site.repairing}</span>
          <span class="ef-field">${site.alerts ? `預警 ${site.alerts}` : '正常'}</span>
          <i></i>
        </div>
        <div class="site-pills">${pills}</div>
      </li>`;
    })
    .join('');

  return `${head('全港戰術地盤分佈圖', 'HK Sector Tactical Map', `顯示 ${sites.length} 個活躍工區 · ${visible.length} / ${state.machines.length} 台機械`)}
    <div class="map-toolbar">
      <label class="ef-search"><input data-map-search value="${esc(q)}" placeholder="搜尋機號 (BG05)、地盤 (古洞)、廠商或型號..." aria-label="地圖即時搜尋"></label>
      <select data-repair-filter="company" aria-label="所屬公司">${companyOpts}</select>
      <select data-repair-filter="mtype" aria-label="機械種類">${typeOpts}</select>
      <select data-repair-filter="mstatus" aria-label="運行狀態">${statusOpts}</select>
      <button class="ef-btn" type="button" data-act="map-fit">全港視野</button>
    </div>

    <div class="map-subbar">
      <div class="filters" style="margin:0">
        <span class="filter-label">// 快速篩選：</span>
        <button type="button" class="ef-chip${!mstatus ? ' is-active' : ''}" data-act="filter" data-key="mstatus" data-value="">全部 <span class="n">${state.machines.length}</span></button>
        <button type="button" class="ef-chip${mstatus === 'alert' ? ' is-active' : ''}" data-act="filter" data-key="mstatus" data-value="alert">需關注預警 <span class="n">${alertCount}</span></button>
        <button type="button" class="ef-chip${mstatus === '運作中' ? ' is-active' : ''}" data-act="filter" data-key="mstatus" data-value="運作中">運作中 <span class="n">${state.machines.filter((m) => m.status === '運作中').length}</span></button>
        <button type="button" class="ef-chip${mstatus === '維修中' ? ' is-active' : ''}" data-act="filter" data-key="mstatus" data-value="維修中">維修中 <span class="n">${state.machines.filter((m) => m.status === '維修中').length}</span></button>
      </div>
      <div class="mode-toggle" role="group" aria-label="地圖圖層模式">
        <button type="button" aria-pressed="${mode === 'auto'}" data-act="map-mode" data-mode="auto">自動縮放聚合</button>
        <button type="button" aria-pressed="${mode === 'sites'}" data-act="map-mode" data-mode="sites">地盤聚合</button>
        <button type="button" aria-pressed="${mode === 'units'}" data-act="map-mode" data-mode="units">單機展開</button>
      </div>
    </div>

    <div class="map-layout">
      <div class="map-frame">
        <div class="map-hud-overlay" id="map-layer-readout">初始化戰術圖層...</div>
        <div id="hk-map" role="region" aria-label="香港機械位置"></div>
        <div class="map-legend">
          <span><i style="background:#fffa00"></i>維修中 / 證書預警</span>
          <span><i style="background:#00ffa2"></i>全機正常運作</span>
          <span><i style="border:1px dashed #fffa00"></i>放大至工區自動同心圓展開單機</span>
        </div>
      </div>
      <section class="ef-panel hud-corner" id="map-card">${initialCard}</section>
    </div>

    <h2 class="ef-group-head"><span>各區地盤部署矩陣（點選地盤定位工區，點選機號直達單機）</span><span class="ef-field">${sites.length} 個工區 · ${visible.length} 台</span></h2>
    ${siteMatrixCards ? `<ul class="site-matrix" id="map-list">${siteMatrixCards}</ul>` : '<p class="ef-empty">沒有符合篩選條件的地盤或機械。</p>'}`;
}

export function renderSiteMapCard(site, state = getState()) {
  if (!site) return '';
  const typeCounts = new Map();
  for (const m of site.machines) {
    typeCounts.set(m.type, (typeCounts.get(m.type) || 0) + 1);
  }
  const typeChips = [...typeCounts.entries()]
    .map(([code, n]) => `<span class="ef-chip">${esc(code)} ${esc(typeOf(code, state)?.short || '')} <span class="n">×${n}</span></span>`)
    .join('');

  const share = site.count ? site.active / site.count : 0;
  const rows = site.machines
    .map((m) => {
      const look = machineNeedsLook(state, m);
      return `<li><button type="button" class="ef-record" data-act="map-focus" data-code="${esc(m.code)}">
        <span class="ef-tag${look ? ' is-current' : ''}">${esc(m.code)}</span>
        <span class="ef-field">${esc(m.company)}</span>
        <span class="name">${esc(typeOf(m.type, state)?.short || m.type)} · ${esc(m.model)}</span>
        <span class="ef-state ${stateClass(m.status)}">${esc(m.status)}</span>
      </button></li>`;
    })
    .join('');

  return `<p class="ef-eyebrow slash">Sector Hub // ${esc(site.zone)}</p>
    <h2 style="margin-bottom:0.25rem">${esc(site.name)} <span class="ef-tag is-current">${site.count} 台</span></h2>
    <p class="ef-field" style="margin:0 0 0.75rem">GPS ${site.lat.toFixed(4)}, ${site.lng.toFixed(4)} · 運作中 ${site.active} 台 · 維修 ${site.repairing} 台</p>
    <div class="ef-progress" aria-hidden="true" style="--p:${share.toFixed(2)}; margin-bottom:0.75rem">
      <span class="ef-eyebrow">工區妥善率</span>
      <span class="ef-field">${Math.round(share * 100)}%</span>
      <i></i>
    </div>
    <div class="filters" style="margin-bottom:0.65rem">${typeChips}</div>
    <p class="ef-actions">
      <button class="ef-btn small go" type="button" data-act="site-expand" data-site="${esc(site.name)}">放大並展開此地盤單機</button>
      <button class="ef-btn small" type="button" data-act="map-fit">返回全港</button>
    </p>
    <div class="site-unit-scroll"><ul class="ef-records">${rows}</ul></div>`;
}

export function renderMapCard(machine, state = getState(), sites = null) {
  if (!machine) {
    const topSites = (sites || groupMachinesBySite(state, state?.machines || [])).slice(0, 8);
    const leaderboard = topSites
      .map((s) => {
        const statusParts = [];
        if (s.repairing) statusParts.push(`修 ${s.repairing}`);
        const certAlerts = Math.max(0, (s.alerts || 0) - (s.repairing || 0));
        if (certAlerts > 0) statusParts.push(`警 ${certAlerts}`);
        else if (!s.repairing && s.alerts) statusParts.push(`警 ${s.alerts}`);
        const statusLabel = statusParts.length ? statusParts.join(' · ') : '正常';
        return `<li><button type="button" class="ef-record" data-act="site-focus" data-site="${esc(s.name)}">
          <span class="ef-tag${s.alerts ? ' is-current' : ''}">${s.count} 台</span>
          <span class="name"><strong>${esc(s.name)}</strong></span>
          <span class="ef-field">${esc(statusLabel)}</span>
          <span class="ef-field">定位 →</span>
        </button></li>`;
      })
      .join('');
    return `<p class="ef-eyebrow slash">HK Sector Overview</p>
      <h2>全港工區部署排行</h2>
      <p class="ef-lede" style="margin-top:0.25rem;font-size:0.86rem">點選地圖上的<strong>地盤聚合節點</strong>或下方重點工區，即可檢視駐場機隊並展開單機位置。</p>
      <div class="site-unit-scroll"><ul class="ef-records">${leaderboard}</ul></div>`;
  }
  const type = typeOf(machine.type, state);
  const eng = (state?.engines || []).find((e) => e.mountedMachineId === machine.id);
  const dueCerts = (state?.certificates || []).filter(
    (c) => c.machineId === machine.id && ['due', 'expired'].includes(certTiming(c).state),
  ).length;

  return `<p class="ef-eyebrow slash">Unit Telemetry // ${esc(machine.type)}</p>
    <h2>${esc(machine.code)} <span class="ef-state ${stateClass(machine.status)}">${esc(machine.status)}</span></h2>
    <p style="margin:0 0 0.75rem;font-weight:700">${esc(type?.name || machine.type)} · ${esc(machine.manufacturer)} ${esc(machine.model)}</p>
    <ul class="ef-ledger">
      <li><span>所屬公司</span><span class="ef-field">${esc(machine.company)}</span></li>
      <li><span>工程類別</span><span class="ef-field">${esc(machine.discipline)}</span></li>
      <li><span>部署地盤</span><span class="ef-field">${esc(machine.site)}</span></li>
      <li><span>GPS 座標</span><span class="ef-field">${Number(machine.lat).toFixed(4)}, ${Number(machine.lng).toFixed(4)}</span></li>
      <li><span>累計機鐘</span><span class="ef-field">${num(machine.hours)} 小時</span></li>
      <li><span>掛載引擎</span><span class="ef-field">${eng ? esc(eng.code) : '—'}</span></li>
      <li><span>證書狀態</span><span class="ef-field${dueCerts ? ' warn' : ''}">${dueCerts ? `${dueCerts} 份需續期` : '合規有效'}</span></li>
    </ul>
    <p class="ef-actions" style="margin-top:0.9rem">
      <a class="ef-btn go" href="#/machines/${esc(machine.code)}">開啟完整檔案</a>
      <button class="ef-btn small" type="button" data-act="site-focus" data-site="${esc(machine.site)}">← 返回地盤 (${esc(machine.site)})</button>
      <a class="ef-btn small" href="#/repairs/new?machine=${esc(machine.code)}">報修</a>
    </p>`;
}

function renderPapers(state, route, extras) {
  const docs = route.parts[1] === 'docs';
  const mode = `<div class="filters" role="group" aria-label="證書或文件">
      <a class="ef-chip${docs ? '' : ' is-active'}" href="#/papers"${docs ? '' : ' aria-current="page"'}>法定與環保證書 <span class="n">${state.certificates.length}</span></a>
      <a class="ef-chip${docs ? ' is-active' : ''}" href="#/papers/docs"${docs ? ' aria-current="page"' : ''}>技術圖紙與說明書 <span class="n">${state.documents.length}</span></a>
    </div>`;
  if (docs) {
    const groups = DOC_KINDS.map((kind) => {
      const items = state.documents.filter((item) => item.kind === kind.code);
      if (!items.length) return '';
      return `<section class="group"><h3 class="ef-group-head"><span>${esc(kind.name)} <small class="ef-field">// ${esc(kind.en)}</small></span><span class="ef-field">${items.length} 份</span></h3>
        <ul class="ef-records">${items.map((item) => docRecord(item)).join('')}</ul></section>`;
    }).join('');
    return `${head('技術文件與工程圖紙', 'Technical Documents', `共 ${state.documents.length} 份 · 點選即可在線高清預覽`)}
      <div class="papers-bar">
        ${mode}
        <p class="ef-actions"><a class="ef-btn go" href="#/papers/doc/new">+ 加入技術文件</a></p>
      </div>
      ${searchBox('搜尋文件名稱或機械編號...', extras.q)}
      <div id="list-slot">${groups}</div>
      <p class="ef-empty" id="list-empty" ${groups ? 'hidden' : ''}>還沒有文件。</p>`;
  }
  const due = dueCertificates(state);
  const allCerts = state.certificates || [];
  const cstatus = route.query?.cstatus || '';
  const cgroup = route.query?.cgroup || '';
  const expiredCount = allCerts.filter((c) => certTiming(c).state === 'expired').length;
  const dueSoonCount = allCerts.filter((c) => certTiming(c).state === 'due').length;
  const okCount = allCerts.filter((c) => ['ok', 'none'].includes(certTiming(c).state)).length;

  let scopedCerts = allCerts;
  if (cstatus === 'expired') scopedCerts = scopedCerts.filter((c) => certTiming(c).state === 'expired');
  else if (cstatus === 'due') scopedCerts = scopedCerts.filter((c) => certTiming(c).state === 'due');
  else if (cstatus === 'ok') scopedCerts = scopedCerts.filter((c) => ['ok', 'none'].includes(certTiming(c).state));
  if (cgroup === 'statutory' || cgroup === 'env') {
    scopedCerts = scopedCerts.filter((c) => certForm(c.form)?.group === cgroup);
  }

  const pageSize = 30;
  const searchActive = Boolean(String(extras.q || '').trim());
  const showAll = route.query?.all === '1' || searchActive || scopedCerts.length <= pageSize;
  const totalPages = Math.max(1, Math.ceil(scopedCerts.length / pageSize));
  const currentPage = Math.min(totalPages, Math.max(1, Number(route.query?.page) || 1));
  const pagedCerts = showAll ? scopedCerts : scopedCerts.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const statutory = pagedCerts.filter((item) => certForm(item.form)?.group === 'statutory');
  const env = pagedCerts.filter((item) => certForm(item.form)?.group === 'env');
  const block = (title, items) =>
    items.length
      ? `<section class="group"><h3 class="ef-group-head"><span>${title}</span><span class="ef-field">${items.length} 份</span></h3><ul class="ef-records">${items.map((item) => certRecord(state, item)).join('')}</ul></section>`
      : '';
  const pager =
    scopedCerts.length > pageSize && !searchActive
      ? `<div class="pager-bar">
          <span class="ef-field">${showAll ? `顯示全部 ${scopedCerts.length} 份` : `第 ${currentPage} / ${totalPages} 頁 · 顯示 ${(currentPage - 1) * pageSize + 1}–${Math.min(currentPage * pageSize, scopedCerts.length)} / 共 ${scopedCerts.length} 份`}</span>
          <span class="ef-actions">
            ${!showAll ? `<button class="ef-btn small" type="button" data-act="filter" data-key="page" data-value="${Math.max(1, currentPage - 1)}"${currentPage <= 1 ? ' disabled' : ''}>← 上一頁</button>
            <button class="ef-btn small" type="button" data-act="filter" data-key="page" data-value="${Math.min(totalPages, currentPage + 1)}"${currentPage >= totalPages ? ' disabled' : ''}>下一頁 →</button>
            <button class="ef-btn small" type="button" data-act="filter" data-key="all" data-value="1">顯示全部 (${scopedCerts.length})</button>` : `<button class="ef-btn small" type="button" data-act="filter" data-key="all" data-value="">恢復分頁 (每頁 ${pageSize} 份)</button>`}
          </span>
        </div>`
      : '';
  const certFilters = `<div class="papers-filter-bar" role="group" aria-label="證書狀態篩選">
      <button type="button" class="ef-chip${!cstatus ? ' is-active' : ''}" data-act="filter" data-key="cstatus" data-value="">全部狀態 <span class="n">${allCerts.length}</span></button>
      <button type="button" class="ef-chip${cstatus === 'expired' ? ' is-active' : ''}" data-act="filter" data-key="cstatus" data-value="expired">已過期 <span class="n">${expiredCount}</span></button>
      <button type="button" class="ef-chip${cstatus === 'due' ? ' is-active' : ''}" data-act="filter" data-key="cstatus" data-value="due">即將到期 <span class="n">${dueSoonCount}</span></button>
      <button type="button" class="ef-chip${cstatus === 'ok' ? ' is-active' : ''}" data-act="filter" data-key="cstatus" data-value="ok">正常有效 <span class="n">${okCount}</span></button>
      <button type="button" class="ef-chip${cgroup === 'statutory' ? ' is-active' : ''}" data-act="filter" data-key="cgroup" data-value="${cgroup === 'statutory' ? '' : 'statutory'}">法定表格 1–7</button>
      <button type="button" class="ef-chip${cgroup === 'env' ? ' is-active' : ''}" data-act="filter" data-key="cgroup" data-value="${cgroup === 'env' ? '' : 'env'}">環保 NRMM / QPME</button>
    </div>`;
  return `${head('法定及環保證書', 'Compliance Certificates', `共 ${allCerts.length} 份 · 自動追蹤表格一至七、NRMM 及 QPME`)}
    <div class="papers-bar">
      ${mode}
      <p class="ef-actions">
        <button class="ef-btn" type="button" data-act="export-csv" data-kind="certs">匯出合規清單 (.csv)</button>
        <a class="ef-btn go" href="#/papers/cert/new">+ 加入證書</a>
      </p>
    </div>
    ${due.length ? `<p class="ef-notice" data-flag="續期預警" style="margin-bottom:1rem">現有 ${due.length} 份證書已過期或即將到期，請後勤組安排檢驗續期。</p>` : ''}
    ${certFilters}
    ${searchBox('搜尋證書編號、表格名稱或機械編號...', extras.q)}
    <div id="list-slot">${block('法定起重機械證書（勞工處表格一至七）', statutory)}${block('環保署核准標籤（NRMM / QPME）', env)}</div>
    <p class="ef-empty" id="list-empty" ${scopedCerts.length ? 'hidden' : ''}>沒有符合的證書。</p>
    ${pager}`;
}

function renderCertForm(state, cert, extras) {
  const cache = extras.formCache || {};
  const pick = (key, fallback = '') => (key in cache ? cache[key] : cert ? (cert[key] ?? fallback) : fallback);
  const preset = extras.routeQuery?.machine || '';
  const presetMachine = findCode(state, preset);
  const machineId = pick('machineId', cert?.machineId || presetMachine?.id || state.machines[0]?.id || '');
  const form = pick('form', cert?.form || 'F5');
  const meta = certForm(form);
  const options = state.machines
    .map((item) => `<option value="${esc(item.id)}"${item.id === machineId ? ' selected' : ''}>${esc(item.code)} ${esc(typeOf(item.type, state)?.name || '')}</option>`)
    .join('');
  const forms = CERT_FORMS.map((item) => `<option value="${esc(item.code)}"${item.code === form ? ' selected' : ''}>${esc(item.name)} — ${esc(item.full)}</option>`).join('');
  return `${head(cert ? '編輯證書' : '加入證書', 'Certificate', meta?.full || '')}
    <section class="ef-panel"><form class="ef-form stack" id="cert-form">
      ${extras.notice || ''}
      <div class="grid-2">
        <label class="field"><span>所屬機械</span><select name="machineId">${options}</select></label>
        <label class="field"><span>證書表格類型</span><select name="form" data-cert-form>${forms}</select></label>
        ${field('證書編號', 'number', pick('number', cert?.number || ''))}
        ${field('提前提醒日數', 'leadDays', pick('leadDays', cert?.leadDays ?? meta?.lead ?? 30), '到期前自動列入頂部提醒', 'number')}
        ${field('簽發日期', 'issuedOn', pick('issuedOn', cert?.issuedOn || today()), '', 'date')}
        ${field('到期日期', 'expiresOn', pick('expiresOn', cert?.expiresOn || ''), '無到期日可留空', 'date')}
      </div>
      <label class="field"><span>掃描檔（圖片或 PDF，自動存入 IndexedDB）</span><input name="file" type="file" accept="image/*,.pdf,application/pdf"><small>${cert?.href ? '已有掃描檔。重新選擇檔案將覆蓋舊檔。' : '可選填（支援最大 5 MB 圖片或 PDF）。'}</small></label>
      ${cert?.href ? `<p class="ef-actions"><button class="ef-btn small" type="button" data-act="preview-doc" data-id="${esc(cert.id)}" data-source="cert">預覽現有掃描檔</button></p>` : ''}
      <p class="ef-actions">
        <button class="ef-btn go" type="button" data-act="save-cert" data-id="${esc(cert?.id || '')}">保存證書</button>
        ${cert ? `<button class="ef-btn" type="button" data-act="renew-cert" data-id="${esc(cert.id)}">一鍵續期 (+1 年)</button>` : ''}
        ${cert ? `<button class="ef-btn danger" type="button" data-act="delete-cert" data-id="${esc(cert.id)}">刪除這份證書</button>` : ''}
        <a class="ef-btn" href="#/papers">取消</a>
      </p>
    </form></section>`;
}

function renderDocForm(state, doc, extras) {
  const cache = extras.formCache || {};
  const pick = (key, fallback = '') => (key in cache ? cache[key] : doc ? (doc[key] ?? fallback) : fallback);
  const preset = findCode(state, extras.routeQuery?.machine || '');
  const machineId = pick('machineId', doc?.machineId || preset?.id || '');
  const options = [`<option value="">通用文件（不指定單一機械）</option>`]
    .concat(state.machines.map((item) => `<option value="${esc(item.id)}"${item.id === machineId ? ' selected' : ''}>${esc(item.code)} ${esc(typeOf(item.type, state)?.name || '')}</option>`))
    .join('');
  const kinds = DOC_KINDS.map((item) => `<option value="${esc(item.code)}"${item.code === pick('kind', doc?.kind || 'manual') ? ' selected' : ''}>${esc(item.name)}</option>`).join('');
  return `${head(doc ? '編輯技術文件' : '加入技術文件', 'Technical Document', '支援 SVG / 圖片 / PDF 在線預覽')}
    <section class="ef-panel"><form class="ef-form stack" id="doc-form">
      ${extras.notice || ''}
      ${field('文件標題', 'title', pick('title', doc?.title || ''))}
      <div class="grid-2">
        <label class="field"><span>文件類別</span><select name="kind">${kinds}</select></label>
        <label class="field"><span>關聯機械</span><select name="machineId">${options}</select></label>
      </div>
      <label class="field"><span>上傳檔案（存入 IndexedDB）</span><input name="file" type="file" accept="image/*,.pdf,application/pdf,.svg"><small>支援圖片、SVG 或 PDF（最大 5 MB）。${doc?.href ? '留空則保留現有檔案。' : ''}</small></label>
      ${doc?.href ? `<p class="ef-actions"><button class="ef-btn small" type="button" data-act="preview-doc" data-id="${esc(doc.id)}" data-source="doc">預覽現有檔案</button></p>` : ''}
      <p class="ef-actions">
        <button class="ef-btn go" type="button" data-act="save-doc" data-id="${esc(doc?.id || '')}">保存文件</button>
        ${doc ? `<button class="ef-btn danger" type="button" data-act="delete-doc" data-id="${esc(doc.id)}">刪除這份文件</button>` : ''}
        <a class="ef-btn" href="#/papers/docs">取消</a>
      </p>
    </form></section>`;
}

function renderDept(state) {
  const people = state.people || [];
  const counted = people.filter((p) => !p.excluded);
  const byUnit = (div, unit) => people.filter((p) => p.division === div && p.unit === unit);

  const execs = people.filter((p) => p.division === 'Executive');
  const plantSup = byUnit('Management', 'Plant Supervision');
  const mechEng = byUnit('Management', 'Mechanical Engineering');
  const siteSup = byUnit('Site Operation', 'Site Supervision');

  const orgGroups = state.orgGroups || [];
  const depotUnits = orgGroups.filter((g) => g.division === 'Depot Operation');
  const siteUnits = orgGroups.filter((g) => g.division === 'Site Operation');

  const renderGroupedMgmtCard = (list, subtitle, codeTag) => {
    const searchHay = list.map((p) => `${p.name} ${p.title} ${subtitle}`).join(' ').toLowerCase();
    const nameBtns = list
      .map(
        (p) =>
          `<button type="button" class="oc2-inline-person" data-act="select-person" data-id="${esc(p.id)}" data-org-node data-org-search="${esc(`${p.name} ${p.title} ${subtitle}`.toLowerCase())}" title="${esc(p.name)} · ${esc(p.title)}">${esc(p.name)}</button>`,
      )
      .join('<span class="oc2-slash"> / </span>');
    return `<div class="oc2-mgmt-card" data-org-search="${esc(searchHay)}">
      <div class="oc2-mgmt-names">${nameBtns}</div>
      <div class="oc2-mgmt-sub">(${esc(subtitle)})</div>
      <span class="oc2-code-pill">// ${esc(codeTag)}</span>
    </div>`;
  };

  const renderCol = (div, u) => {
    const members = byUnit(div, u.key);
    const cards = members
      .map((m) => {
        const sText = `${m.name} ${m.title} ${u.label} ${u.key} ${m.company || ''}`.toLowerCase();
        return `<button type="button" class="oc2-member-card${m.excluded ? ' is-excluded' : ''}" data-act="select-person" data-id="${esc(m.id)}" data-org-node data-org-search="${esc(sText)}" title="${esc(m.name)} · ${esc(m.title)}">
          <strong>${esc(m.name)}</strong>
          <span>${esc(m.title)}</span>
        </button>`;
      })
      .join('');
    return `<div class="oc2-col" data-org-branch>
      <div class="oc2-col-head">
        <span>${esc(u.label)}</span>
        <button type="button" class="oc2-col-toggle" data-org-collapse title="摺疊／展開">[−]</button>
      </div>
      <div class="oc2-col-stack">${cards}</div>
    </div>`;
  };

  const depotTotal = people.filter((p) => p.division === 'Depot Operation').length;
  const siteTotal = people.filter((p) => p.division === 'Site Operation').length;
  const depotCounted = counted.filter((p) => p.division === 'Depot Operation').length;
  const siteCounted = counted.filter((p) => p.division === 'Site Operation').length;
  const depotCount = depotTotal === depotCounted ? `${depotTotal}` : `${depotCounted} / 含編制外 ${depotTotal}`;
  const siteCount = siteTotal === siteCounted ? `${siteTotal}` : `${siteCounted} / 含編制外 ${siteTotal}`;
  const mgmtCount = counted.filter((p) => p.division === 'Management').length;
  const totalCounted = counted.length || 1;
  const depotPct = ((counted.filter((p) => p.division === 'Depot Operation').length / totalCounted) * 100).toFixed(1);
  const sitePct = ((counted.filter((p) => p.division === 'Site Operation').length / totalCounted) * 100).toFixed(1);
  const mgmtPct = Math.max(0, 100 - Number(depotPct) - Number(sitePct)).toFixed(1);

  const groupOrder = [
    'Fitter & Foreman (Site)',
    'Fitter & Foreman (Depot)',
    'Electrician',
    'Foreman (DT)',
    'Rigger (BP Repair) & Labour',
    'Welder (BP Repair)',
    'Welder (SI Repair)',
    'Management (Engineer, Supervisor & Admin)',
    'Rigger (Lifting)',
    'Crane Operator',
    'Assistant Depot Supervisor',
    'D.A',
    'Driver',
  ];
  const groupCounts = new Map();
  for (const p of counted) {
    const key = p.group || 'Other';
    groupCounts.set(key, (groupCounts.get(key) || 0) + 1);
  }
  const distRows = [
    ...groupOrder.filter((k) => groupCounts.has(k)),
    ...[...groupCounts.keys()].filter((k) => !groupOrder.includes(k)),
  ]
    .map((k) => `<li><span>${esc(k)}</span><b>${groupCounts.get(k)}</b></li>`)
    .join('');

  const execNode = execs[0];

  return `<div class="oc2-shell" data-org-shell>
    <header class="oc2-topbar">
      <div class="oc2-brand">
        <div class="oc2-brand-row">
          <h1 tabindex="-1">部門組織架構</h1>
          <span class="oc2-brand-en">// INTERACTIVE ORG CANVAS</span>
        </div>
        <span class="oc2-brand-sub">CKW MACHINERY LIMITED · UPDATED 2026/12/7</span>
      </div>
      <div class="oc2-controls">
        <label class="oc2-search-box">
          <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2"/><path d="M20 20l-3.5-3.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
          <input type="search" data-org-search-input placeholder="搜尋姓名或職位..." aria-label="搜尋姓名或職位">
        </label>
        <div class="oc2-zoom-pill" role="group" aria-label="縮放控制">
          <button type="button" data-org-zoom="out" title="縮小">−</button>
          <span data-org-zoom-pct>100%</span>
          <button type="button" data-org-zoom="in" title="放大">+</button>
          <button type="button" class="oc2-fit-btn" data-org-zoom="fit" title="全覽適配">全覽適配</button>
        </div>
        <button type="button" class="oc2-fs-btn" data-org-fullscreen title="全螢幕檢視">全螢幕</button>
        <button type="button" class="oc2-fs-btn" data-act="open-org-groups" title="新增、改名或刪除組織小組">管理小組</button>
        <a class="oc2-add-btn" href="#/users?person=new">+ 登記新人員</a>
      </div>
    </header>

    <div class="oc2-stage-wrap">
      <div class="oc2-stage" data-org-stage aria-label="部門組織架構互動畫布">
        <div class="oc-world" data-org-world>
          <div class="oc2-tree" data-org-tree>
            <svg class="oc2-links" data-org-links aria-hidden="true"></svg>
            <!-- Tier 1: Executive -->
            <div class="oc2-tier-exec">
              ${
                execNode
                  ? `<button type="button" class="oc2-exec-card" data-act="select-person" data-id="${esc(execNode.id)}" data-org-node data-org-search="${esc(`${execNode.name} ${execNode.title}`.toLowerCase())}">
                      <div class="oc2-exec-main"><strong>${esc(execNode.name)}</strong> · Assistant General Manager</div>
                      <div class="oc2-exec-sub">(Site Operation)</div>
                      <span class="oc2-code-pill">// GM-01</span>
                    </button>`
                  : ''
              }
            </div>

            <!-- Tier 2: Management Pair -->
            <div class="oc2-tier-mgmt">
              ${renderGroupedMgmtCard(plantSup, 'Plant Supervision', 'SUPV-A')}
              ${renderGroupedMgmtCard(mechEng, 'Mechanical Engineering', 'ENG-M')}
            </div>

            <!-- Tier 3: Depot Operation Box & Site Operation Box -->
            <div class="oc2-tier-ops">
              <section class="oc2-op-box is-depot" data-org-branch>
                <header class="oc2-op-head">
                  <span>DEPOT OPERATION (${depotCount})</span>
                  <button type="button" class="oc2-op-toggle" data-org-collapse title="收合／展開 Depot Operation">−</button>
                </header>
                <div class="oc2-op-body">
                  <div class="oc2-bus-cols is-depot-cols">
                    ${depotUnits.map((u) => renderCol('Depot Operation', u)).join('')}
                  </div>
                </div>
              </section>

              <section class="oc2-op-box is-site" data-org-branch>
                <header class="oc2-op-head">
                  <span>SITE OPERATION (${siteCount})</span>
                  <button type="button" class="oc2-op-toggle" data-org-collapse title="收合／展開 Site Operation">−</button>
                </header>
                <div class="oc2-op-body is-site-body">
                  ${
                    siteSup[0]
                      ? `<div class="oc2-site-lead-wrap">
                          <button type="button" class="oc2-site-lead-card" data-act="select-person" data-id="${esc(siteSup[0].id)}" data-org-node data-org-search="${esc(`${siteSup[0].name} ${siteSup[0].title}`.toLowerCase())}">
                            <strong>${esc(siteSup[0].name)}</strong>
                            <span>${esc(siteSup[0].title)}</span>
                          </button>
                        </div>`
                      : ''
                  }
                  <div class="oc2-bus-cols is-site-cols">
                    ${siteUnits.map((u) => renderCol('Site Operation', u)).join('')}
                  </div>
                </div>
              </section>
            </div>
          </div>
        </div>

        <!-- Floating Bottom-Left HUD: Chamfered Headcount Card -->
        <aside class="oc2-hud-dist is-collapsed" data-org-dist>
          <div class="oc2-hud-top">
            <span class="oc2-hud-title">人數分佈 // 總人數 <b>${counted.length}</b></span>
            <button type="button" class="oc2-hud-btn" data-org-dist-toggle title="展開／收合 13 類明細">明細 +</button>
          </div>
          <div class="oc2-hud-bar" aria-hidden="true">
            <i class="is-depot" style="width:${depotPct}%"></i>
            <i class="is-site" style="width:${sitePct}%"></i>
            <i class="is-mgmt" style="width:${mgmtPct}%"></i>
          </div>
          <div class="oc2-hud-legend">
            <span><i class="dot is-depot"></i>DEPOT: ${counted.filter((p) => p.division === 'Depot Operation').length}</span>
            <span><i class="dot is-site"></i>SITE: ${counted.filter((p) => p.division === 'Site Operation').length}</span>
            <span><i class="dot is-mgmt"></i>MGMT: ${mgmtCount}</span>
          </div>
          <ul class="oc2-hud-detail">${distRows}</ul>
        </aside>

        <!-- Floating Bottom-Right HUD: Mini-Map -->
        <aside class="oc2-minimap" data-org-minimap aria-label="組織圖小地圖">
          <div class="oc2-minimap-canvas" data-org-minimap-canvas>
            <div class="oc-minimap-blocks" data-org-minimap-blocks></div>
            <div class="oc2-minimap-view" data-org-minimap-view></div>
          </div>
        </aside>
      </div>
    </div>
  </div>`;
}

function renderUsers(state, query, extras) {
  const selected = query.person && query.person !== 'new' ? personById(query.person) : null;
  const creating = query.person === 'new';
  const rows = state.people
    .map((person) => {
      const role = ROLES.find((item) => item.code === person.role);
      const current = person.id === selected?.id;
      return `<li><a class="ef-record" href="#/users?person=${esc(person.id)}">
      <span class="ef-tag${current ? ' is-current' : ''}">${esc(person.name)}</span>
      <span class="ef-field">${esc(role?.zh || '')}</span>
      <span class="name">${esc(person.title)}</span>
      <span class="ef-field">${esc(person.company || '機械部')}</span>
    </a></li>`;
    })
    .join('');
  const panel =
    creating || selected
      ? personForm(state, creating ? null : selected, extras)
      : `<p class="ef-eyebrow slash">Personnel File</p><h2>人員資料管理</h2><p class="ef-empty">由左側名單點選一位人員檢視與編輯，或登記新進人員。</p>
      <p class="ef-actions" style="margin-top:1rem"><a class="ef-btn go" href="#/users?person=new">+ 登記新人員</a></p>`;
  return `${head('用戶與人員名冊', 'Personnel Directory', `共 ${state.people.length} 位在職人員`)}
    <div class="dept-layout">
      <div class="user-list-col">
        ${searchBox('搜尋姓名、職位、角色或公司...', extras.q)}
        <div id="list-slot"><ul class="ef-records user-records">${rows}</ul></div>
        <p class="ef-empty" id="list-empty" hidden>沒有符合條件的人員。</p>
      </div>
      <section class="ef-panel hud-corner">${panel}</section>
    </div>`;
}

function drillCatOf(code) {
  return DRILL_CATEGORIES.find((c) => c.code === code) || DRILL_CATEGORIES[0];
}

function findDrill(state, code) {
  return (state.drills || []).find((d) => d.code === code) || null;
}

export function drillWearInfo(drill) {
  const wear = Math.max(0, Number(drill?.wearMeters) || 0);
  const max = Math.max(1, Number(drill?.maxMeters) || 500);
  const ratio = Math.min(1, wear / max);
  const pct = Math.round((wear / max) * 100);
  return {
    wear,
    max,
    ratio,
    pct,
    overdue: pct >= 100,
    highWear: pct >= 80 && pct < 100,
    needsAlert: pct >= 80 || drill?.status === '翻新維修',
  };
}

function renderDrillList(state, query = {}, extras = {}) {
  const activeTab = ['casings', 'rods', 'numbered'].includes(query.tab) ? query.tab : 'casings';
  const casings = state.casingPools || [];
  const rods = state.rodPools || [];
  const numbered = (state.drills || []).slice().sort((a, b) => a.code.localeCompare(b.code));

  const piecesOf = (p) => (Array.isArray(p.pieces) ? p.pieces : []);
  const activePiecesOf = (p) => piecesOf(p).filter((x) => x.status !== '已報廢');
  const depotPiecesOf = (p) => piecesOf(p).filter((x) => x.status === '在庫');
  const sitePiecesOf = (p) => piecesOf(p).filter((x) => x.status === '地盤中');
  const scrapPiecesOf = (p) => piecesOf(p).filter((x) => x.status === '已報廢');
  const sumLen = (arr) => arr.reduce((a, x) => a + (Number(x.currentLength) || 0), 0);
  const sumLossOf = (p) =>
    piecesOf(p).reduce((acc, x) => acc + Math.max(0, (Number(x.initialLength) || 8) - (Number(x.currentLength) || 0)), 0);

  const totalCasingPcs = casings.reduce((s, p) => s + activePiecesOf(p).length, 0);
  const totalCasingMeters = casings.reduce((s, p) => s + sumLen(activePiecesOf(p)), 0);
  const totalRodQty = rods.reduce(
    (s, p) => s + (Number(p.depotQty) || 0) + Object.values(p.sites || {}).reduce((a, b) => a + (Number(b) || 0), 0),
    0,
  );
  const numberedAlerts = numbered.filter((d) => drillWearInfo(d).needsAlert && d.status !== '報廢').length;

  const tabBar = `<div class="dossier-tabs" role="tablist" aria-label="鑽具三軌管理模式" style="margin-bottom:1rem">
    <a class="dossier-tab" role="tab" aria-selected="${activeTab === 'casings'}" href="#/drills?tab=casings">01 套管單支追蹤池（起始 8m · 損耗至報廢）<span class="tab-badge">${num(totalCasingPcs)} 支 · ${totalCasingMeters.toFixed(0)}m</span></a>
    <a class="dossier-tab" role="tab" aria-selected="${activeTab === 'rods'}" href="#/drills?tab=rods">02 鑽桿批量池（千枝級 · 按枝數）<span class="tab-badge">${num(totalRodQty)} 枝</span></a>
    <a class="dossier-tab" role="tab" aria-selected="${activeTab === 'numbered'}" href="#/drills?tab=numbered">03 獨立編號鑽具（鑽頭 / 夾 / 衝擊器）<span class="tab-badge${numberedAlerts ? ' is-alert' : ''}">${numbered.length} 件</span></a>
  </div>`;

  let bodyHtml = '';

  if (activeTab === 'casings') {
    const depotPcsTotal = casings.reduce((s, p) => s + depotPiecesOf(p).length, 0);
    const depotTotal = casings.reduce((s, p) => s + sumLen(depotPiecesOf(p)), 0);
    const sitePcsTotal = casings.reduce((s, p) => s + sitePiecesOf(p).length, 0);
    const siteTotal = casings.reduce((s, p) => s + sumLen(sitePiecesOf(p)), 0);
    const lossTotal = casings.reduce((s, p) => s + sumLossOf(p), 0);
    const scrapPcsTotal = casings.reduce((s, p) => s + scrapPiecesOf(p).length, 0);
    const logs = (state.casingLogs || []).slice().sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 12);

    const renderPieceButtons = (poolId, arr, isScrap = false) =>
      arr
        .slice()
        .sort((a, b) => (Number(b.currentLength) || 0) - (Number(a.currentLength) || 0))
        .map((piece) => {
          const n = Number(piece.currentLength) || 0;
          const cls = isScrap ? 'is-scrap' : n < 6.0 ? 'is-short' : n >= 7.8 ? 'is-full' : 'is-mid';
          const label = isScrap ? `${piece.tag} · 廢` : `${n.toFixed(1)}m`;
          const title = isScrap
            ? `${piece.tag} 已報廢（終點：${piece.site || '工場'}）· 點擊查看全程履歷`
            : `${piece.tag} · 現長 ${n.toFixed(1)}m / 起始 ${piece.initialLength}m（點選查看地盤損耗履歷）`;
          return `<button type="button" class="casing-piece-chip ${cls}" data-act="inspect-casing-piece" data-pool="${esc(poolId)}" data-piece="${esc(piece.id)}" title="${esc(title)}">${esc(label)}</button>`;
        })
        .join('');

    const poolCards = casings
      .map((p) => {
        const depotArr = depotPiecesOf(p);
        const siteArr = sitePiecesOf(p);
        const scrapArr = scrapPiecesOf(p);
        const depotM = sumLen(depotArr);
        const siteM = sumLen(siteArr);
        const usablePcs = depotArr.length + siteArr.length;
        const usableMeters = depotM + siteM;
        const avgLen = usablePcs > 0 ? (usableMeters / usablePcs).toFixed(2) : '0.00';
        const shortCount = [...depotArr, ...siteArr].filter((x) => Number(x.currentLength) < 6.0).length;
        const lost = sumLossOf(p);

        const bySite = new Map();
        for (const piece of siteArr) {
          const st = piece.site || '未指派地盤';
          if (!bySite.has(st)) bySite.set(st, []);
          bySite.get(st).push(piece);
        }

        const locBlocks = [
          `<div class="casing-loc-block">
            <div class="casing-loc-head">
              <strong>屯門工場（在庫）</strong>
              <span class="ef-field">${depotArr.length} 支 · ${depotM.toFixed(1)} m</span>
            </div>
            <div class="casing-piece-grid">${depotArr.length ? renderPieceButtons(p.id, depotArr) : '<span class="ef-field">工場暫無庫存</span>'}</div>
          </div>`,
          ...[...bySite.entries()].map(
            ([st, arr]) => `<div class="casing-loc-block">
              <div class="casing-loc-head">
                <strong>${esc(st)}</strong>
                <span class="ef-field">${arr.length} 支 · ${sumLen(arr).toFixed(1)} m</span>
              </div>
              <div class="casing-piece-grid">${renderPieceButtons(p.id, arr)}</div>
            </div>`,
          ),
          scrapArr.length
            ? `<div class="casing-loc-block is-scrap-block">
                <div class="casing-loc-head">
                  <strong>已報廢套管檔案（點擊追溯最後損耗地盤）</strong>
                  <span class="ef-field">${scrapArr.length} 支已報廢</span>
                </div>
                <div class="casing-piece-grid">${renderPieceButtons(p.id, scrapArr, true)}</div>
              </div>`
            : '',
        ].join('');

        return `<section class="ef-panel hud-corner">
          <div class="dossier-panel-head" style="margin-bottom:0.65rem">
            <div style="display:flex;align-items:center;gap:0.6rem;flex-wrap:wrap">
              <span class="ef-tag is-current">${esc(p.diameter)}</span>
              <strong>${esc(p.wallType)}</strong>
              <span class="ef-field">${esc(p.company)} · 均長 ${avgLen}m / 起始 ${p.stdLength || 8}m${shortCount ? ` · 短節(&lt;6m) ${shortCount} 支` : ''}</span>
            </div>
            <div class="ef-actions" style="margin:0">
              <button class="ef-btn small" type="button" data-act="open-casing-modal" data-mode="dispatch" data-id="${esc(p.id)}">選支派送地盤</button>
              <button class="ef-btn small go" type="button" data-act="open-casing-modal" data-mode="return" data-id="${esc(p.id)}">回倉逐支量度</button>
            </div>
          </div>
          <div class="repair-summary" style="margin-bottom:0.75rem">
            <div class="ef-panel"><span class="ef-eyebrow">總可用套管</span><p class="kpi-num" style="margin-top:0.2rem;font-size:1.25rem">${num(usablePcs)} 支 <small>${usableMeters.toFixed(1)}m</small></p></div>
            <div class="ef-panel"><span class="ef-eyebrow">屯門工場在庫</span><p class="kpi-num" style="margin-top:0.2rem;font-size:1.25rem">${num(depotArr.length)} 支 <small>${depotM.toFixed(1)}m</small></p></div>
            <div class="ef-panel"><span class="ef-eyebrow">地盤使用中</span><p class="kpi-num" style="margin-top:0.2rem;font-size:1.25rem">${num(siteArr.length)} 支 <small>${siteM.toFixed(1)}m</small></p></div>
            <div class="ef-panel"><span class="ef-eyebrow">累計損耗 / 報廢</span><p class="kpi-num" style="margin-top:0.2rem;font-size:1.15rem">-${lost.toFixed(1)}m <small>(廢 ${num(scrapArr.length)} 支)</small></p></div>
          </div>
          <div class="casing-legend">
            <span><i class="casing-piece-chip is-full"></i> ≥ 7.8m 滿長</span>
            <span><i class="casing-piece-chip is-mid"></i> 6.0–7.7m 正常損耗</span>
            <span><i class="casing-piece-chip is-short"></i> &lt; 6.0m 短節預警</span>
            <span><i class="casing-piece-chip is-scrap"></i> 已報廢（點擊任意色塊查該支完整地盤損耗史）</span>
          </div>
          <div class="casing-loc-list">${locBlocks}</div>
          ${p.note ? `<p class="ef-field" style="margin:0.55rem 0 0">備註：${esc(p.note)}</p>` : ''}
        </section>`;
      })
      .join('');

    const logRows = logs
      .map((l) => {
        const actor = personById(l.actorId);
        const isRet = l.kind === 'return';
        return `<tr>
          <td>${esc(fmtStamp(l.at))}</td>
          <td><span class="ef-tag${isRet ? ' is-current' : ''}">${esc(l.diameter)}</span></td>
          <td><span class="ef-state ${l.scrappedPcs > 0 || l.scrappedMeters > 0 ? 'is-alert' : ''}">${isRet ? '回倉量度' : '出車派送'}</span></td>
          <td>${esc(l.site)}</td>
          <td class="num">${num(l.pcs || 0)} 支 · ${Number(l.sentMeters).toFixed(1)}m</td>
          <td class="num">${isRet ? `${Number(l.measuredMeters).toFixed(1)} m` : '—'}</td>
          <td class="num">${l.lossMeters > 0 || l.scrappedMeters > 0 ? `-${(Number(l.lossMeters) + Number(l.scrappedMeters)).toFixed(1)}m${l.scrappedPcs ? ` (廢${l.scrappedPcs}支)` : ''}` : '0'}</td>
          <td>${esc(actor?.name || '—')}</td>
          <td>${esc(l.note || '—')}</td>
        </tr>`;
      })
      .join('');

    bodyHtml = `<section class="kpi-grid" aria-label="套管長度池概況">
        <div class="kpi-card hud-corner is-signal"><div class="kpi-top"><span class="ef-eyebrow slash">Total Casings</span><span class="ef-tag is-current">總可用套管</span></div><p class="kpi-num">${num(totalCasingPcs)}<small>支 · ${totalCasingMeters.toFixed(1)} m</small></p><p class="kpi-sub">點選任意一支即可追溯地盤損耗至報廢</p></div>
        <div class="kpi-card hud-corner"><div class="kpi-top"><span class="ef-eyebrow slash">On Sites</span><span class="ef-tag">地盤服役中</span></div><p class="kpi-num">${num(sitePcsTotal)}<small>支 · ${siteTotal.toFixed(1)} m</small></p><p class="kpi-sub">分佈於各鑽孔樁工區</p></div>
        <div class="kpi-card hud-corner"><div class="kpi-top"><span class="ef-eyebrow slash">Depot Stock</span><span class="ef-tag">屯門工場待命</span></div><p class="kpi-num">${num(depotPcsTotal)}<small>支 · ${depotTotal.toFixed(1)} m</small></p><p class="kpi-sub">點選具體長度即可裝車派送</p></div>
        <div class="kpi-card hud-corner"><div class="kpi-top"><span class="ef-eyebrow slash">Cut &amp; Scrap</span><span class="ef-state is-alert">累計損耗／報廢</span></div><p class="kpi-num">${lossTotal.toFixed(1)}<small>m · 廢 ${num(scrapPcsTotal)} 支</small></p><p class="kpi-sub">完整保留報廢套管地盤歸因紀錄</p></div>
      </section>
      <div class="stack" style="margin-top:0.75rem">${poolCards}</div>
      <section class="ef-panel hud-corner" style="margin-top:1rem">
        <h2><span class="ef-pair"><span class="ef-eyebrow slash">Return Measurement Ledger</span><span>近期套管出車與回倉量度流水帳 (${logs.length})</span></span></h2>
        ${logRows ? `<div class="ef-table-wrap"><table class="ef-table"><thead><tr><th>時間</th><th>口徑</th><th>動作</th><th>關聯地盤</th><th class="num">派送/拉回</th><th class="num">回倉實測</th><th class="num">切損/報廢</th><th>檢驗員</th><th>備註</th></tr></thead><tbody>${logRows}</tbody></table></div>` : '<p class="ef-empty">暫無套管出入流水紀錄。</p>'}
      </section>`;
  } else if (activeTab === 'rods') {
    const depotRods = rods.reduce((s, p) => s + (Number(p.depotQty) || 0), 0);
    const siteRods = rods.reduce((s, p) => s + Object.values(p.sites || {}).reduce((a, b) => a + (Number(b) || 0), 0), 0);
    const repairRods = rods.reduce((s, p) => s + (Number(p.repairQty) || 0), 0);
    const logs = (state.rodLogs || []).slice().sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 12);

    const rodCards = rods
      .map((p) => {
        const onSites = Object.entries(p.sites || {}).filter(([, q]) => Number(q) > 0);
        const siteSum = onSites.reduce((a, [, q]) => a + Number(q), 0);
        const total = (Number(p.depotQty) || 0) + siteSum;
        const pills = onSites.length
          ? onSites.map(([st, q]) => `<span class="ef-chip">${esc(st)} <b>${num(q)} 枝</b></span>`).join('')
          : '<span class="ef-field">現時全部在屯門工場</span>';
        return `<section class="ef-panel hud-corner">
          <div class="dossier-panel-head" style="margin-bottom:0.65rem">
            <div style="display:flex;align-items:center;gap:0.6rem;flex-wrap:wrap">
              <span class="ef-tag is-current">${esc(p.discipline)}</span>
              <strong>${esc(p.name)}</strong>
              <span class="ef-field">${esc(p.spec)} · ${esc(p.company)}</span>
            </div>
            <div class="ef-actions" style="margin:0">
              <button class="ef-btn small go" type="button" data-act="open-rod-modal" data-mode="transfer" data-id="${esc(p.id)}">批量調撥出車</button>
              <button class="ef-btn small" type="button" data-act="open-rod-modal" data-mode="adjust" data-id="${esc(p.id)}">批量報損 / 修復</button>
            </div>
          </div>
          <div class="repair-summary" style="margin-bottom:0.75rem">
            <div class="ef-panel"><span class="ef-eyebrow">可用總枝數</span><p class="kpi-num" style="margin-top:0.2rem;font-size:1.35rem">${num(total)}<small>枝</small></p></div>
            <div class="ef-panel"><span class="ef-eyebrow">屯門工場在庫</span><p class="kpi-num" style="margin-top:0.2rem;font-size:1.35rem">${num(p.depotQty)}<small>枝</small></p></div>
            <div class="ef-panel"><span class="ef-eyebrow">地盤分佈總數</span><p class="kpi-num" style="margin-top:0.2rem;font-size:1.35rem">${num(siteSum)}<small>枝</small></p></div>
            <div class="ef-panel"><span class="ef-eyebrow">待修絲扣 / 已報廢</span><p class="kpi-num" style="margin-top:0.2rem;font-size:1.15rem">${num(p.repairQty)} 待修 · ${num(p.scrappedQty)} 廢</p></div>
          </div>
          <div class="filters" style="margin:0">
            <span class="filter-label">// 各地盤結存：</span>
            ${pills}
          </div>
        </section>`;
      })
      .join('');

    const logRows = logs
      .map((l) => {
        const actor = personById(l.actorId);
        const kindLabel = l.kind === 'dispatch' ? '批量調撥' : l.kind === 'repair' ? '送修絲扣' : l.kind === 'fixed' ? '修復入倉' : '批量報廢';
        return `<tr>
          <td>${esc(fmtStamp(l.at))}</td>
          <td><strong>${esc(l.rodName)}</strong></td>
          <td><span class="ef-state ${l.kind === 'scrap' ? 'is-alert' : ''}">${esc(kindLabel)}</span></td>
          <td>${esc(l.fromSite)} → ${esc(l.toSite)}</td>
          <td class="num"><strong>${num(l.qty)} 枝</strong></td>
          <td>${esc(actor?.name || '—')}</td>
          <td>${esc(l.note || '—')}</td>
        </tr>`;
      })
      .join('');

    bodyHtml = `<section class="kpi-grid" aria-label="鑽桿批量池概況">
        <div class="kpi-card hud-corner is-signal"><div class="kpi-top"><span class="ef-eyebrow slash">Total Rods</span><span class="ef-tag is-current">可用鑽桿總量</span></div><p class="kpi-num">${num(totalRodQty)}<small>枝</small></p><p class="kpi-sub">千枝級大宗批量按規格與地盤管控</p></div>
        <div class="kpi-card hud-corner"><div class="kpi-top"><span class="ef-eyebrow slash">On Sites</span><span class="ef-tag">地盤作業結存</span></div><p class="kpi-num">${num(siteRods)}<small>枝</small></p><p class="kpi-sub">分佈於 DTH / SI / BP 各工區</p></div>
        <div class="kpi-card hud-corner"><div class="kpi-top"><span class="ef-eyebrow slash">Depot Stock</span><span class="ef-tag">工場待命庫存</span></div><p class="kpi-num">${num(depotRods)}<small>枝</small></p><p class="kpi-sub">可隨時整批調撥支援地盤</p></div>
        <div class="kpi-card hud-corner"><div class="kpi-top"><span class="ef-eyebrow slash">Thread Repair</span><span class="ef-state ${repairRods ? 'is-alert' : ''}">待修絲扣</span></div><p class="kpi-num">${num(repairRods)}<small>枝</small></p><p class="kpi-sub">工場車床翻修絲扣中</p></div>
      </section>
      <div class="stack" style="margin-top:0.75rem">${rodCards}</div>
      <section class="ef-panel hud-corner" style="margin-top:1rem">
        <h2><span class="ef-pair"><span class="ef-eyebrow slash">Bulk Movement Log</span><span>鑽桿批量調撥與報損流水帳 (${logs.length})</span></span></h2>
        ${logRows ? `<div class="ef-table-wrap"><table class="ef-table"><thead><tr><th>時間</th><th>鑽桿規格</th><th>動作</th><th>流向</th><th class="num">數量</th><th>人員</th><th>備註</th></tr></thead><tbody>${logRows}</tbody></table></div>` : '<p class="ef-empty">暫無鑽桿調撥紀錄。</p>'}
      </section>`;
  } else {
    const activeCat = query.cat || '';
    const activeCompany = query.company || '';
    const activeStatus = query.status || '';
    const filtered = numbered.filter(
      (d) =>
        (!activeCat || d.category === activeCat) &&
        (!activeCompany || d.company === activeCompany) &&
        (!activeStatus || d.status === activeStatus),
    );
    const catChips = [
      ['', '全部類別', numbered.length],
      ...DRILL_CATEGORIES.map((c) => [c.code, c.name, numbered.filter((d) => d.category === c.code).length]),
    ];
    const compChips = [
      ['', '全部公司', numbered.length],
      ...COMPANIES.map((c) => [c, c, numbered.filter((d) => d.company === c).length]),
    ];
    const statusChips = [
      ['', '全部狀態', numbered.length],
      ...DRILL_STATUSES.map((s) => [s, s, numbered.filter((d) => d.status === s).length]),
    ];
    const cards = filtered
      .map((d, idx) => {
        const cat = drillCatOf(d.category);
        const wear = drillWearInfo(d);
        const host = d.mountedMachineId ? machineById(d.mountedMachineId) : null;
        const isAlert = wear.overdue || d.status === '翻新維修';
        const wearLabel = wear.overdue ? `已達上限 ${wear.pct}%` : wear.highWear ? `高損耗 ${wear.pct}%` : `${wear.pct}%`;
        return `<li data-search-row class="ef-in-come" style="--i:${Math.min(idx, 10)}">
          <a class="unit-card${isAlert ? ' is-alert' : ''}" href="#/drills/${esc(d.code)}">
            <div class="unit-head">
              <span class="ef-tag${isAlert ? ' is-current' : ''}">${esc(d.code)}</span>
              <span class="ef-state ${isAlert || wear.highWear ? 'is-alert' : ''}">${esc(d.status)}</span>
            </div>
            <div>
              <h3 class="unit-title">${esc(d.name)}</h3>
              <p class="unit-sub">${esc(cat.name)} · ${esc(d.spec)}</p>
            </div>
            <div class="ef-progress" aria-hidden="true" style="--p:${wear.ratio.toFixed(2)}">
              <span class="ef-eyebrow">進尺損耗 (${num(wear.wear)} / ${num(wear.max)} m)</span>
              <span class="ef-field">${esc(wearLabel)}</span>
              <i></i>
            </div>
            <div class="unit-meta">
              <div><small>Site</small><strong>${esc(d.site)}</strong></div>
              <div><small>Paired Rig</small><strong>${host ? esc(host.code) : '獨立 / 在倉'}</strong></div>
            </div>
            <div class="unit-foot">
              <span class="ef-field">${esc(d.company)} · ${esc(d.discipline)}</span>
              <span class="ef-field">檢視與調撥 →</span>
            </div>
          </a>
        </li>`;
      })
      .join('');

    bodyHtml = `<div class="view-toolbar">
        ${searchBox('搜尋編號 (DR-BT01 / DR-CL01)、名稱、規格、地盤或配對鑽機...', extras.q)}
        <div class="toolbar-right">
          <button class="ef-btn small" type="button" data-act="export-csv" data-kind="drills">匯出編號鑽具 (.csv)</button>
          <a class="ef-btn go small" href="#/drills/new">+ 登記編號鑽具</a>
        </div>
      </div>
      ${chipRow('鑽具類別', catChips, 'cat', activeCat)}
      ${chipRow('所屬公司', compChips, 'company', activeCompany)}
      ${chipRow('當前狀態', statusChips, 'status', activeStatus)}
      <div id="list-slot">${cards ? `<ul class="machine-grid">${cards}</ul>` : ''}</div>
      <p class="ef-empty" id="list-empty" ${cards ? 'hidden' : ''}>沒有符合篩選條件的獨立編號鑽具。</p>`;
  }

  return `${head('鑽具設備管理', 'Drilling Tools // 3-Track System', '套管無編號按回倉實測米數 · 鑽桿千枝級批量池 · 鑽頭／夾／衝擊器獨立編號')}
    ${tabBar}
    ${bodyHtml}`;
}

export function renderCasingPieceDialog(pool, piece) {
  if (!pool || !piece) return '';
  const hist = (piece.history || []).slice().reverse();
  const siteLossMap = new Map();
  for (const h of piece.history || []) {
    if ((h.kind === 'return' || h.kind === 'scrap') && Number(h.loss) > 0) {
      siteLossMap.set(h.site || '未知地盤', +((siteLossMap.get(h.site || '未知地盤') || 0) + Number(h.loss)).toFixed(2));
    }
  }
  const siteLossPills = [...siteLossMap.entries()]
    .map(([st, loss]) => `<span class="ef-chip is-active">${esc(st)} <b>-${loss.toFixed(1)} m</b></span>`)
    .join('');
  const initLen = Number(piece.initialLength) || 8;
  const curLen = Number(piece.currentLength) || 0;
  const totalLost = Math.max(0, +(initLen - curLen).toFixed(2));
  const remainShare = Math.max(0, Math.min(1, curLen / initLen));

  const rows = hist
    .map((h) => {
      const actor = personById(h.actorId);
      const kindMap = { init: '新管入倉', dispatch: '派送地盤', return: '回倉量度', scrap: '判定報廢' };
      const cls = h.kind === 'scrap' ? 'is-alert' : h.kind === 'return' && h.loss > 0 ? 'is-alert' : '';
      return `<tr>
        <td>${esc(fmtStamp(h.at))}</td>
        <td><span class="ef-state ${cls}">${esc(kindMap[h.kind] || h.kind)}</span></td>
        <td><strong>${esc(h.site || '—')}</strong></td>
        <td class="num">${Number(h.prevLen).toFixed(1)} → ${Number(h.nextLen).toFixed(1)}m</td>
        <td class="num">${h.loss > 0 ? `-${Number(h.loss).toFixed(1)}m` : '0'}</td>
        <td>${esc(actor?.name || '—')}</td>
        <td>${esc(h.note || '—')}</td>
      </tr>`;
    })
    .join('');

  return `<div class="ef-panel vault-panel">
    <p class="ef-eyebrow slash">Single Casing Lifecycle // ${esc(pool.diameter)}</p>
    <h2><span class="ef-tag is-current">${esc(piece.tag)}</span> 單支全生命週期損耗追蹤 <span class="ef-state ${piece.status === '已報廢' ? 'is-alert' : ''}">${esc(piece.status)}</span></h2>
    <div class="repair-summary" style="margin:0.75rem 0">
      <div class="ef-panel"><span class="ef-eyebrow">起始長度</span><p class="kpi-num" style="margin-top:0.2rem;font-size:1.25rem">${initLen.toFixed(1)}<small>m</small></p></div>
      <div class="ef-panel"><span class="ef-eyebrow">現存實測</span><p class="kpi-num" style="margin-top:0.2rem;font-size:1.25rem">${curLen.toFixed(1)}<small>m</small></p></div>
      <div class="ef-panel"><span class="ef-eyebrow">累計總損耗</span><p class="kpi-num" style="margin-top:0.2rem;font-size:1.25rem">-${totalLost.toFixed(1)}<small>m</small></p></div>
      <div class="ef-panel"><span class="ef-eyebrow">${piece.status === '已報廢' ? '最終報廢地盤' : '目前所在位置'}</span><p class="kpi-num" style="margin-top:0.2rem;font-size:1rem">${esc(piece.site || '屯門工場')}</p></div>
    </div>
    <div class="ef-progress" style="--p:${remainShare.toFixed(2)}; margin-bottom:0.75rem">
      <span class="ef-eyebrow">剩餘長度比例 (${Math.round(remainShare * 100)}%)</span>
      <span class="ef-field">${curLen.toFixed(1)} / ${initLen.toFixed(1)} m</span>
      <i></i>
    </div>
    <div class="filters" style="margin-bottom:0.85rem">
      <span class="filter-label">// 各地盤損耗歸因：</span>
      ${siteLossPills || '<span class="ef-field">尚無切損紀錄（滿長全新狀態）</span>'}
    </div>
    <div class="meter-scroll" style="max-height:17rem">
      <table class="ef-table">
        <thead><tr><th>時間</th><th>階段</th><th>責任地盤</th><th class="num">長度變化</th><th class="num">損耗</th><th>人員</th><th>紀錄備註</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
    <p class="ef-actions" style="margin-top:0.85rem">
      <button class="ef-btn go" type="button" data-close>關閉</button>
    </p>
  </div>`;
}

export function renderCasingActionDialog(pool, mode, selectedSite = '') {
  if (!pool) return '';
  const isReturn = mode === 'return';
  const pieces = Array.isArray(pool.pieces) ? pool.pieces : [];
  const depotArr = pieces.filter((x) => x.status === '在庫').sort((a, b) => b.currentLength - a.currentLength);
  const siteMap = new Map();
  for (const x of pieces.filter((x) => x.status === '地盤中')) {
    if (!siteMap.has(x.site)) siteMap.set(x.site, []);
    siteMap.get(x.site).push(x);
  }
  const siteEntries = [...siteMap.entries()];
  const activeSite = isReturn
    ? (selectedSite && siteMap.has(selectedSite) ? selectedSite : siteEntries[0]?.[0] || '')
    : selectedSite || SITE_PRESETS.find((s) => s.name !== '屯門工場')?.name || '';

  const siteOpts = isReturn
    ? (siteEntries.length
        ? siteEntries
            .map(([st, arr]) => `<option value="${esc(st)}"${st === activeSite ? ' selected' : ''}>${esc(st)}（現有 ${arr.length} 支 · ${arr.reduce((a, b) => a + b.currentLength, 0).toFixed(1)} m）</option>`)
            .join('')
        : `<option value="">目前無地盤結存</option>`)
    : SITE_PRESETS.filter((s) => s.name !== '屯門工場')
        .map((s) => `<option value="${esc(s.name)}"${s.name === activeSite ? ' selected' : ''}>${esc(s.name)}</option>`)
        .join('');

  const pickList = isReturn
    ? (siteMap.get(activeSite) || []).slice().sort((a, b) => b.currentLength - a.currentLength)
    : depotArr;

  const rowsHtml = pickList
    .map((piece, idx) => {
      const n = Number(piece.currentLength) || 0;
      const defaultChecked = idx < 3 ? ' checked' : '';
      if (!isReturn) {
        return `<label class="casing-pick-chip">
          <input type="checkbox" name="pickId" value="${esc(piece.id)}"${defaultChecked}>
          <span>${esc(piece.tag)} · <strong>${n.toFixed(1)}m</strong></span>
        </label>`;
      }
      return `<tr>
        <td><input type="checkbox" name="pickId" value="${esc(piece.id)}"${defaultChecked} aria-label="選取 ${esc(piece.tag)}"></td>
        <td><strong>${esc(piece.tag)}</strong></td>
        <td class="num">${n.toFixed(1)} m</td>
        <td><input type="number" step="0.1" min="0" max="${n.toFixed(1)}" name="measured_${esc(piece.id)}" value="${Math.max(0, +(n - 0.3).toFixed(1))}" style="width:5.5rem"></td>
        <td><label style="display:inline-flex;align-items:center;gap:0.3rem;font-size:0.8rem"><input type="checkbox" name="scrap_${esc(piece.id)}" value="1">報廢</label></td>
      </tr>`;
    })
    .join('');

  return `<div class="ef-panel vault-panel">
    <p class="ef-eyebrow slash">Casing Single-Piece Tracking // ${esc(pool.diameter)}</p>
    <h2>${isReturn ? '套管運輸回倉 · 逐支實測與損耗歸因' : '勾選工場套管出車派送至地盤'}</h2>
    <form class="ef-form stack" id="casing-action-form">
      <label class="field">
        <span>${isReturn ? '拉回來源地盤（損耗將歸屬此地盤）' : '派送目標地盤'}</span>
        <select name="site"${isReturn ? ` data-casing-return-site="${esc(pool.id)}"` : ''}>${siteOpts}</select>
      </label>
      ${isReturn
        ? `<div class="meter-scroll" style="max-height:17rem">
            <table class="ef-table">
              <thead><tr><th>拉回</th><th>追蹤號</th><th class="num">派前長度</th><th>回倉實測 (m)</th><th>判定報廢</th></tr></thead>
              <tbody>${rowsHtml || '<tr><td colspan="5">此地盤沒有套管。</td></tr>'}</tbody>
            </table>
          </div>`
        : `<div>
            <p class="ef-field" style="margin:0 0 0.45rem">勾選屯門工場要出車的套管（共 ${depotArr.length} 支可選，預設勾選最長 3 支）：</p>
            <div class="casing-pick-grid">${rowsHtml || '<span class="ef-field">工場目前無庫存。</span>'}</div>
          </div>`}
      <label class="field"><span>檢驗 / 運輸備註</span><input name="note" placeholder="${isReturn ? '例如：管口微變形切短，已記入該地盤損耗' : '例如：派送長節支援開樁'}"></label>
      <p class="ef-actions">
        <button class="ef-btn go" type="button" data-act="submit-casing-action" data-mode="${esc(mode)}" data-id="${esc(pool.id)}">${isReturn ? '確認逐支回倉歸因入帳' : '確認勾選支數出車'}</button>
        <button class="ef-btn" type="button" data-close>取消</button>
      </p>
    </form>
  </div>`;
}

export function renderRodActionDialog(pool, mode) {
  if (!pool) return '';
  const isTransfer = mode === 'transfer';
  const allSites = ['屯門工場', ...SITE_PRESETS.filter((s) => s.name !== '屯門工場').map((s) => s.name)];
  const opts = allSites
    .map((name) => {
      const q = name === '屯門工場' ? pool.depotQty : Number(pool.sites?.[name] || 0);
      return `<option value="${esc(name)}">${esc(name)}（結存 ${num(q)} 枝）</option>`;
    })
    .join('');
  return `<div class="ef-panel vault-panel">
    <p class="ef-eyebrow slash">Bulk Drill Rod Pool // ${esc(pool.discipline)}</p>
    <h2>${isTransfer ? '鑽桿批量調撥出車' : '鑽桿批量報損／送修絲扣／修復入倉'}</h2>
    <p class="ef-lede" style="margin-bottom:0.8rem"><strong>${esc(pool.name)}</strong>（${esc(pool.spec)}）</p>
    <form class="ef-form stack" id="rod-action-form">
      ${isTransfer
        ? `<div class="grid-2">
            <label class="field"><span>調出地點</span><select name="fromSite">${opts}</select></label>
            <label class="field"><span>調入地點</span><select name="toSite">${opts}</select></label>
          </div>`
        : `<div class="grid-2">
            <label class="field"><span>作業類別</span><select name="kind">
              <option value="repair">送修絲扣（從地盤/工場轉入待修）</option>
              <option value="fixed">絲扣修復完成（待修轉回屯門工場，現有 ${num(pool.repairQty)} 枝）</option>
              <option value="scrap">批量報廢（永久扣減庫存）</option>
            </select></label>
            <label class="field"><span>來源地點（修復入倉免選）</span><select name="fromSite">${opts}</select></label>
          </div>`}
      <label class="field"><span>批量枝數</span><input name="qty" type="number" min="1" step="1" value="50" required></label>
      <label class="field"><span>備註</span><input name="note" placeholder="例如：支援古洞北 DTH 班組 / 絲扣滑牙報廢"></label>
      <p class="ef-actions">
        <button class="ef-btn go" type="button" data-act="submit-rod-action" data-mode="${esc(mode)}" data-id="${esc(pool.id)}">確認更新庫存</button>
        <button class="ef-btn" type="button" data-close>取消</button>
      </p>
    </form>
  </div>`;
}

function renderDrillDetail(state, drill, extras = {}) {
  if (!drill) return missingRecord('鑽具設備', '#/drills');
  const cat = drillCatOf(drill.category);
  const wear = drillWearInfo(drill);
  const host = drill.mountedMachineId ? machineById(drill.mountedMachineId) : null;
  const logs = (state.drillLogs || [])
    .filter((l) => l.drillId === drill.id)
    .slice()
    .sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const repairs = (state.repairs || []).filter((r) => r.assetKind === 'drill' && r.drillId === drill.id);
  const drillRigs = (state.machines || [])
    .filter((m) => m.status !== '停用' && ['RCD', 'TD', 'SD', 'OS', 'P', 'CC', 'HDC', 'PR'].includes(m.type))
    .sort((a, b) => a.code.localeCompare(b.code));

  const siteOpts = SITE_PRESETS.map(
    (s) => `<option value="${esc(s.name)}"${s.name === drill.site ? ' selected' : ''}>${esc(s.name)}</option>`,
  ).join('');
  const rigOpts = [`<option value="">不綁定鑽機（獨立／在倉）</option>`]
    .concat(
      drillRigs.map(
        (m) =>
          `<option value="${esc(m.id)}"${m.id === drill.mountedMachineId ? ' selected' : ''}>${esc(m.code)} ${esc(typeOf(m.type, state)?.short || m.type)} (${esc(m.site)})</option>`,
      ),
    )
    .join('');

  const logRows = logs
    .map((l) => {
      const actor = personById(l.actorId);
      const kindLabel = l.kind === 'transfer' ? '地盤調撥' : l.kind === 'refurbish' ? '翻新歸零' : '進尺損耗';
      return `<tr>
        <td>${esc(fmtStamp(l.at))}</td>
        <td><span class="ef-state ${l.kind === 'refurbish' ? 'is-ok' : ''}">${esc(kindLabel)}</span></td>
        <td>${esc(l.fromSite && l.fromSite !== l.toSite ? `${l.fromSite} → ${l.toSite}` : l.toSite || '—')}</td>
        <td class="num">${l.deltaMeters ? `+${num(l.deltaMeters)} m` : '—'}</td>
        <td class="num">${num(l.totalMeters)} m</td>
        <td>${esc(actor?.name || '—')}</td>
        <td>${esc(l.note || '—')}</td>
      </tr>`;
    })
    .join('');

  return `<div class="dossier-page">
    <p class="ef-crumb" style="margin:0"><a href="#/drills">鑽具設備</a><span>${esc(drill.code)}</span></p>
    <header class="dossier-banner">
      <div class="ef-tri" aria-hidden="true"><i></i><i></i><i></i></div>
      <div class="dossier-banner-inner">
        <div class="dossier-id-group">
          <span class="dossier-code">${esc(drill.code)}</span>
          <div class="dossier-heading">
            <div class="dossier-title-row">
              <h1 tabindex="-1">${esc(drill.name)}</h1>
              <span class="ef-state ${wear.needsAlert ? 'is-alert' : ''}">${esc(drill.status)}</span>
            </div>
            <p class="dossier-meta-line">${esc(cat.name)} (${esc(cat.en)}) · ${esc(drill.company)} · ${esc(drill.discipline)} · ${esc(drill.spec)} · S/N ${esc(drill.serial || '—')}</p>
          </div>
        </div>
        <div class="dossier-banner-acts">
          <a class="ef-btn go small" href="#/repairs/new?drill=${esc(drill.code)}">+ 填寫維修／翻新單</a>
          <a class="ef-btn small" href="#/drills/${esc(drill.code)}/edit">編輯資料</a>
          <button class="ef-btn small danger" type="button" data-act="delete-drill" data-id="${esc(drill.id)}">刪除</button>
        </div>
      </div>
    </header>

    <div class="dossier-grid">
      <aside class="dossier-side">
        <section class="ef-panel hud-corner">
          <h2><span class="ef-pair"><span class="ef-eyebrow slash">Wear Lifecycle</span><span>進尺損耗壽命</span></span><span class="ef-state ${wear.needsAlert ? 'is-alert' : ''}">${wear.pct}%</span></h2>
          <div class="ef-progress" style="--p:${wear.ratio.toFixed(2)}; margin:0.6rem 0 0.75rem"><i></i></div>
          <ul class="ef-ledger">
            ${infoRow('累計進尺／損耗', `${num(wear.wear)} m`)}
            ${infoRow('建議翻新上限', `${num(wear.max)} m`)}
            ${infoRow('剩餘壽命額度', wear.overdue ? `已超限 ${num(wear.wear - wear.max)} m` : `${num(wear.max - wear.wear)} m`)}
          </ul>
          <p class="ef-actions" style="margin-top:0.75rem">
            <button class="ef-btn small" type="button" data-act="refurbish-drill" data-id="${esc(drill.id)}">翻新完成 · 進尺歸零</button>
          </p>
        </section>

        <section class="ef-panel hud-corner">
          <h2><span class="ef-pair"><span class="ef-eyebrow slash">Asset Specs</span><span>鑽具規格與配置</span></span></h2>
          <ul class="ef-ledger">
            ${infoRow('所在地盤', esc(drill.site))}
            ${infoRow('配對鑽機', host ? `<a class="ef-tag is-current" href="#/machines/${esc(host.code)}">${esc(host.code)}</a>` : '未綁定')}
            ${infoRow('所屬公司', esc(drill.company))}
            ${infoRow('工程類別', esc(drill.discipline))}
            ${infoRow('尺寸規格', esc(drill.spec))}
            ${infoRow('序列號', esc(drill.serial || '—'))}
            ${drill.note ? infoRow('備註', esc(drill.note)) : ''}
          </ul>
        </section>
      </aside>

      <div class="dossier-main">
        <div class="grid-2">
          <section class="ef-panel hud-corner">
            <h2><span class="ef-pair"><span class="ef-eyebrow slash">Site Transfer</span><span>地盤調撥與配對鑽機</span></span></h2>
            <form class="ef-form stack" id="drill-transfer-form">
              <label class="field"><span>調撥目標地盤／工場</span><select name="site">${siteOpts}</select></label>
              <label class="field"><span>綁定配對鑽機（選填）</span><select name="mountedMachineId">${rigOpts}</select></label>
              <label class="field"><span>狀態更新</span><select name="status">${DRILL_STATUSES.map((s) => `<option value="${esc(s)}"${s === drill.status ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select></label>
              <label class="field"><span>調撥備註</span><input name="note" placeholder="例如：隨 RCD01 調往啟德 B 區開樁"></label>
              <p class="ef-actions"><button class="ef-btn go small" type="button" data-act="transfer-drill" data-id="${esc(drill.id)}">執行調撥更新</button></p>
            </form>
          </section>

          <section class="ef-panel hud-corner">
            <h2><span class="ef-pair"><span class="ef-eyebrow slash">Wear Logging</span><span>紀錄本次鑽進進尺</span></span></h2>
            <form class="ef-form stack" id="drill-wear-form">
              <label class="field"><span>新增進尺米數 (+m)</span><input name="deltaMeters" type="number" min="1" step="1" placeholder="例如：45" required></label>
              <label class="field"><span>地層／磨耗備註</span><input name="note" placeholder="例如：微風化花崗岩層，邊齒輕微磨耗"></label>
              <p class="ef-lede" style="margin:0;font-size:0.82rem">提交後自動累加至累計進尺，達 80% 自動亮起高損耗預警。</p>
              <p class="ef-actions"><button class="ef-btn go small" type="button" data-act="log-drill-wear" data-id="${esc(drill.id)}">+ 累加進尺損耗</button></p>
            </form>
          </section>
        </div>

        <section class="ef-panel hud-corner">
          <h2><span class="ef-pair"><span class="ef-eyebrow slash">Audit Trail</span><span>調撥與損耗履歷 (${logs.length})</span></span></h2>
          ${logRows ? `<div class="ef-table-wrap"><table class="ef-table"><thead><tr><th>時間</th><th>動作</th><th>地盤變動</th><th class="num">本次進尺</th><th class="num">累計進尺</th><th>人員</th><th>備註</th></tr></thead><tbody>${logRows}</tbody></table></div>` : '<p class="ef-empty">暫無調撥或進尺紀錄。</p>'}
        </section>

        <section class="ef-panel hud-corner">
          <h2>
            <span class="ef-pair"><span class="ef-eyebrow slash">Work Orders</span><span>鑽具維修與翻新工單 (${repairs.length})</span></span>
            <a class="ef-btn small go" href="#/repairs/new?drill=${esc(drill.code)}">+ 開立維修單</a>
          </h2>
          ${repairs.length ? `<ul class="ef-records">${repairs.map((r, i) => repairRecord(state, r, i === 0)).join('')}</ul>` : '<p class="ef-empty">此鑽具目前沒有維修工單紀錄。</p>'}
        </section>
      </div>
    </div>
  </div>`;
}

function renderDrillForm(state, drill, extras = {}) {
  const cache = extras.formCache || {};
  const val = (k, fb = '') => (k in cache ? cache[k] : drill ? (drill[k] ?? fb) : fb);
  const cat = val('category', 'BIT');
  const code = val('code', drill?.code || nextDrillCode(cat));
  const catOpts = DRILL_CATEGORIES.map((c) => `<option value="${esc(c.code)}"${c.code === cat ? ' selected' : ''}>${esc(c.name)} (${esc(c.en)})</option>`).join('');
  const compOpts = COMPANIES.map((c) => `<option value="${esc(c)}"${c === val('company', '建榮') ? ' selected' : ''}>${esc(c)}</option>`).join('');
  const discOpts = DISCIPLINES.map((d) => `<option value="${esc(d.code)}"${d.code === val('discipline', 'BP') ? ' selected' : ''}>${esc(d.code)} ${esc(d.name)}</option>`).join('');
  const siteOpts = SITE_PRESETS.map((s) => `<option value="${esc(s.name)}"${s.name === val('site', '屯門工場') ? ' selected' : ''}>${esc(s.name)}</option>`).join('');
  const statusOpts = DRILL_STATUSES.map((s) => `<option value="${esc(s)}"${s === val('status', '在倉待命') ? ' selected' : ''}>${esc(s)}</option>`).join('');
  return `${head(drill ? '編輯鑽具資料' : '登記新鑽具', drill ? 'Edit Drilling Tool' : 'New Drilling Tool', drill ? drill.code : '自動生成 DR- 分類編號')}
    <section class="ef-panel"><form class="ef-form stack" id="drill-form">
      ${extras.notice || ''}
      <div class="grid-2">
        ${field('鑽具編號', 'code', code, '例如 DR-CS05')}
        <label class="field"><span>鑽具類別</span><select name="category" data-drill-cat>${catOpts}</select></label>
        ${field('鑽具名稱', 'name', val('name', ''), '例如 Ø2000 雙壁套管')}
        ${field('尺寸規格', 'spec', val('spec', ''), '例如 Ø2000 × 6.0m')}
        <label class="field"><span>所屬公司</span><select name="company">${compOpts}</select></label>
        <label class="field"><span>工程類別</span><select name="discipline">${discOpts}</select></label>
        <label class="field"><span>所在地盤／工場</span><select name="site">${siteOpts}</select></label>
        <label class="field"><span>當前狀態</span><select name="status">${statusOpts}</select></label>
        ${field('序列號 / 鋼印號', 'serial', val('serial', ''))}
        ${field('目前累計進尺 (m)', 'wearMeters', val('wearMeters', '0'), '', 'number')}
        ${field('建議翻新上限 (m)', 'maxMeters', val('maxMeters', '500'), '達 80% 自動預警', 'number')}
        ${field('備註', 'note', val('note', ''))}
      </div>
      <p class="ef-actions">
        <button class="ef-btn go" type="button" data-act="save-drill" data-id="${esc(drill?.id || '')}">保存鑽具</button>
        <a class="ef-btn" href="${drill ? `#/drills/${esc(drill.code)}` : '#/drills'}">取消</a>
      </p>
    </form></section>`;
}

function toolCatOf(code) {
  return TOOL_CATEGORIES.find((c) => c.code === code) || TOOL_CATEGORIES[0];
}

function findTool(state, code) {
  return (state.siteTools || []).find((t) => t.code === code) || null;
}

export function toolComplianceInfo(tool) {
  const cat = toolCatOf(tool?.category);
  if (!tool?.certExpiresOn) {
    return {
      needsCert: Boolean(cat.needsCert),
      state: cat.needsCert ? 'none' : 'exempt',
      days: null,
      label: cat.needsCert ? '未登記表格六／七' : '免法定吊檢',
      alert: Boolean(cat.needsCert) || tool?.status === '待檢驗／維修',
    };
  }
  const t = certTiming({ expiresOn: tool.certExpiresOn, leadDays: 30 });
  const label =
    t.state === 'expired'
      ? `檢驗過期 ${Math.abs(t.days)} 日`
      : t.state === 'due'
        ? `複檢餘 ${t.days} 日`
        : `合格 · 餘 ${t.days} 日`;
  return {
    needsCert: true,
    state: t.state,
    days: t.days,
    label,
    alert: t.state === 'expired' || t.state === 'due' || tool?.status === '待檢驗／維修',
  };
}

function renderToolList(state, query = {}, extras = {}) {
  const all = (state.siteTools || []).slice().sort((a, b) => a.code.localeCompare(b.code));
  const activeCat = query.cat || '';
  const activeCompany = query.company || '';
  const activeStatus = query.status || '';
  const activeSite = query.tsite || '';
  const activeCert = query.tcert || '';
  const alertOnly = query.alert === '1';

  const filtered = all.filter((t) => {
    if (activeCat && t.category !== activeCat) return false;
    if (activeCompany && t.company !== activeCompany) return false;
    if (activeStatus && t.status !== activeStatus) return false;
    if (activeSite && t.site !== activeSite) return false;
    const comp = toolComplianceInfo(t);
    if (alertOnly && (t.status === '報廢' || !comp.alert)) return false;
    if (activeCert === 'expired' && comp.state !== 'expired') return false;
    if (activeCert === 'due' && comp.state !== 'due') return false;
    if (activeCert === 'ok' && comp.state !== 'ok') return false;
    if (activeCert === 'exempt' && comp.state !== 'exempt') return false;
    return true;
  });

  const onSiteCount = all.filter((t) => t.status === '地盤使用中').length;
  const depotCount = all.filter((t) => t.status === '在倉待命').length;
  const alertCount = all.filter((t) => t.status !== '報廢' && toolComplianceInfo(t).alert).length;

  // Pagination (30 items/page, automatically bypassed when searching or show-all)
  const PAGE_SIZE = 30;
  const searching = Boolean(String(extras.q || '').trim());
  const showAll = query.all === '1' || searching;
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const curPage = Math.min(totalPages, Math.max(1, Number(query.page) || 1));
  const pageItems = showAll ? filtered : filtered.slice((curPage - 1) * PAGE_SIZE, curPage * PAGE_SIZE);

  const catChips = [
    ['', '全部類別', all.length],
    ...TOOL_CATEGORIES.map((c) => [c.code, c.name, all.filter((t) => t.category === c.code).length]),
  ];
  const compChips = [
    ['', '全部公司', all.length],
    ...COMPANIES.map((c) => [c, c, all.filter((t) => t.company === c).length]),
  ];

  const siteCounts = new Map();
  for (const t of all) siteCounts.set(t.site, (siteCounts.get(t.site) || 0) + 1);
  const siteOpts = [`<option value="">全部地盤 (${all.length})</option>`]
    .concat(
      [...siteCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([st, n]) => `<option value="${esc(st)}"${st === activeSite ? ' selected' : ''}>${esc(st)} (${n})</option>`),
    )
    .join('');

  const statusOpts = [`<option value="">全部狀態</option>`]
    .concat(TOOL_STATUSES.map((s) => `<option value="${esc(s)}"${s === activeStatus ? ' selected' : ''}>${esc(s)}</option>`))
    .join('');

  const certOpts = [
    ['', '全部檢驗狀態'],
    ['expired', '表格六／七已過期'],
    ['due', '30 日內即將到期'],
    ['ok', '檢驗有效'],
    ['exempt', '免法定吊檢（水缸等）'],
  ]
    .map(([v, l]) => `<option value="${v}"${v === activeCert ? ' selected' : ''}>${l}</option>`)
    .join('');

  const rowsHtml = pageItems
    .map((t) => {
      const cat = toolCatOf(t.category);
      const comp = toolComplianceInfo(t);
      const cust = personById(t.custodianId);
      const isAlert = t.status !== '報廢' && comp.alert;
      const certCls = comp.state === 'expired' || comp.state === 'due' ? 'is-alert' : comp.state === 'ok' ? 'is-ok' : '';
      const quickAct =
        t.status === '地盤使用中'
          ? `<button class="ef-btn small" type="button" data-act="return-tool" data-id="${esc(t.id)}" title="歸還入屯門工場">歸還</button>`
          : '';
      return `<tr data-search-row>
        <td><a class="ef-tag${isAlert ? ' is-current' : ''}" href="#/tools/${esc(t.code)}">${esc(t.code)}</a></td>
        <td><span class="ef-field">${esc(cat.name)}</span></td>
        <td>
          <a href="#/tools/${esc(t.code)}" style="font-weight:800;text-decoration:none;color:inherit">${esc(t.name)}</a>
          <div class="ef-field" style="font-size:0.75rem">${esc(t.spec)}</div>
        </td>
        <td><span class="ef-field">${esc(t.swl || '—')}</span></td>
        <td><strong>${esc(t.site)}</strong><div class="ef-field" style="font-size:0.74rem">${esc(t.company)} · ${esc(t.discipline)}</div></td>
        <td>${esc(cust?.name || '—')}</td>
        <td><span class="ef-state ${certCls}">${esc(comp.label)}</span>${t.certNo ? `<div class="ef-field" style="font-size:0.72rem">${esc(t.certNo)}</div>` : ''}</td>
        <td><span class="ef-state ${t.status === '待檢驗／維修' ? 'is-alert' : ''}">${esc(t.status)}</span></td>
        <td>
          <div style="display:flex;gap:0.35rem;align-items:center;white-space:nowrap">
            ${quickAct}
            <a class="ef-btn small" href="#/tools/${esc(t.code)}">詳情 →</a>
          </div>
        </td>
      </tr>`;
    })
    .join('');

  const pagerBar =
    !searching && filtered.length > PAGE_SIZE
      ? `<div class="pager-bar">
          <span class="ef-field">${showAll ? `已展開全部 ${filtered.length} 件` : `第 ${curPage} / ${totalPages} 頁（本頁 ${pageItems.length} 件 · 共 ${filtered.length} 件）`}</span>
          <div class="ef-actions" style="margin:0">
            ${!showAll && curPage > 1 ? `<button class="ef-btn small" type="button" data-act="filter" data-key="page" data-value="${curPage - 1}">← 上一頁</button>` : ''}
            ${!showAll && curPage < totalPages ? `<button class="ef-btn small" type="button" data-act="filter" data-key="page" data-value="${curPage + 1}">下一頁 →</button>` : ''}
            <button class="ef-btn small" type="button" data-act="filter" data-key="all" data-value="${showAll ? '' : '1'}">${showAll ? '恢復分頁 (30/頁)' : `展開全部 (${filtered.length})`}</button>
          </div>
        </div>`
      : '';

  return `${head('地盤工具與吊運籠具清冊', 'Site Tools High-Density Ledger', `共 ${all.length} 件 · 高密度清單模式，支援跨頁即時搜尋與行內快速歸還`)}
    <section class="kpi-grid" aria-label="地盤工具概況">
      <div class="kpi-card hud-corner is-signal"><div class="kpi-top"><span class="ef-eyebrow slash">Total Fleet</span><span class="ef-tag is-current">在冊地盤工具</span></div><p class="kpi-num">${all.length}<small>件</small></p><p class="kpi-sub">吊人籠、風煤籠、水缸、吊料籠與索具</p></div>
      <div class="kpi-card hud-corner"><div class="kpi-top"><span class="ef-eyebrow slash">On Sites</span><span class="ef-tag">地盤使用中</span></div><p class="kpi-num">${onSiteCount}<small>件</small></p><p class="kpi-sub">分佈於全港各工區</p></div>
      <div class="kpi-card hud-corner"><div class="kpi-top"><span class="ef-eyebrow slash">Depot Ready</span><span class="ef-tag">屯門工場在庫</span></div><p class="kpi-num">${depotCount}<small>件</small></p><p class="kpi-sub">檢驗合格可隨時調撥領用</p></div>
      <a class="kpi-card hud-corner" href="#/tools${alertOnly ? '' : '?alert=1'}"><div class="kpi-top"><span class="ef-eyebrow slash">Safety Alerts</span><span class="ef-state ${alertCount ? 'is-alert' : ''}">檢驗預警 / 待修</span></div><p class="kpi-num">${alertCount}<small>件需跟進</small></p><p class="kpi-sub">${alertOnly ? '目前僅顯示預警項目（點此看全部）' : '點此一鍵篩選過期／臨期表格七'}</p></a>
    </section>

    <div class="view-toolbar">
      ${searchBox('跨頁搜尋編號 (TL-MC01)、吊人籠、風煤籠、水缸、地盤或領用人...', extras.q)}
      <div class="toolbar-right">
        <button class="ef-btn small" type="button" data-act="export-csv" data-kind="tools">匯出清冊 (.csv)</button>
        <a class="ef-btn go small" href="#/tools/new">+ 登記地盤工具</a>
      </div>
    </div>

    ${chipRow('工具類別', catChips, 'cat', activeCat)}
    ${chipRow('所屬公司', compChips, 'company', activeCompany)}

    <div class="repair-filters" style="grid-template-columns:repeat(3,minmax(0,1fr));margin-bottom:0.85rem">
      <label class="field"><span>所在地盤篩選</span><select data-repair-filter="tsite"${activeSite ? ' class="is-on"' : ''}>${siteOpts}</select></label>
      <label class="field"><span>表格六／七檢驗狀態</span><select data-repair-filter="tcert"${activeCert ? ' class="is-on"' : ''}>${certOpts}</select></label>
      <label class="field"><span>使用狀態</span><select data-repair-filter="status"${activeStatus ? ' class="is-on"' : ''}>${statusOpts}</select></label>
    </div>

    <div id="list-slot">
      ${rowsHtml
        ? `<div class="ef-table-wrap"><table class="ef-table">
            <thead>
              <tr>
                <th>編號</th>
                <th>類別</th>
                <th>名稱與規格</th>
                <th>SWL / 容量</th>
                <th>所在地盤</th>
                <th>領用人</th>
                <th>表格六／七檢驗</th>
                <th>狀態</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table></div>`
        : ''}
    </div>
    ${pagerBar}
    <p class="ef-empty" id="list-empty" ${rowsHtml ? 'hidden' : ''}>沒有符合篩選條件的地盤工具。</p>`;
}

function renderToolDetail(state, tool) {
  if (!tool) return missingRecord('地盤工具', '#/tools');
  const cat = toolCatOf(tool.category);
  const comp = toolComplianceInfo(tool);
  const cust = personById(tool.custodianId);
  const logs = (state.toolLogs || [])
    .filter((l) => l.toolId === tool.id)
    .slice()
    .sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const repairs = (state.repairs || []).filter((r) => r.assetKind === 'tool' && r.toolId === tool.id);

  const siteOpts = SITE_PRESETS.map(
    (s) => `<option value="${esc(s.name)}"${s.name === tool.site ? ' selected' : ''}>${esc(s.name)}</option>`,
  ).join('');
  const peopleOpts = (state.people || [])
    .map((p) => `<option value="${esc(p.id)}"${p.id === tool.custodianId ? ' selected' : ''}>${esc(p.name)}（${esc(p.title)}）</option>`)
    .join('');

  const logRows = logs
    .map((l) => {
      const actor = personById(l.actorId);
      const keeper = personById(l.custodianId);
      const kindMap = { checkout: '領用調撥', return: '歸還入倉', inspect: '安全複檢', renew: '證書續期' };
      return `<tr>
        <td>${esc(fmtStamp(l.at))}</td>
        <td><span class="ef-state ${l.kind === 'renew' || l.kind === 'inspect' ? 'is-ok' : ''}">${esc(kindMap[l.kind] || l.kind)}</span></td>
        <td>${esc(l.fromSite && l.fromSite !== l.toSite ? `${l.fromSite} → ${l.toSite}` : l.toSite || '—')}</td>
        <td>${esc(keeper?.name || '—')}</td>
        <td>${esc(actor?.name || '—')}</td>
        <td>${esc(l.note || '—')}</td>
      </tr>`;
    })
    .join('');

  return `<div class="dossier-page">
    <p class="ef-crumb" style="margin:0"><a href="#/tools">地盤工具與籠具</a><span>${esc(tool.code)}</span></p>
    <header class="dossier-banner">
      <div class="ef-tri" aria-hidden="true"><i></i><i></i><i></i></div>
      <div class="dossier-banner-inner">
        <div class="dossier-id-group">
          <span class="dossier-code">${esc(tool.code)}</span>
          <div class="dossier-heading">
            <div class="dossier-title-row">
              <h1 tabindex="-1">${esc(tool.name)}</h1>
              <span class="ef-state ${comp.alert ? 'is-alert' : ''}">${esc(tool.status)}</span>
            </div>
            <p class="dossier-meta-line">${esc(cat.name)} (${esc(cat.en)}) · ${esc(tool.company)} · ${esc(tool.discipline)} · ${esc(tool.spec)} · SWL / 容量 ${esc(tool.swl || '—')}</p>
          </div>
        </div>
        <div class="dossier-banner-acts">
          <button class="ef-btn small" type="button" data-act="print-page">列印 / PDF</button>
          <a class="ef-btn go small" href="#/repairs/new?tool=${esc(tool.code)}">+ 填寫維修單</a>
          <a class="ef-btn small" href="#/tools/${esc(tool.code)}/edit">編輯資料</a>
          <button class="ef-btn small danger" type="button" data-act="delete-tool" data-id="${esc(tool.id)}">刪除</button>
        </div>
      </div>
    </header>

    <div class="dossier-grid">
      <aside class="dossier-side">
        <section class="ef-panel hud-corner">
          <h2><span class="ef-pair"><span class="ef-eyebrow slash">Safety Compliance</span><span>安全檢驗狀態</span></span><span class="ef-state ${comp.alert ? 'is-alert' : ''}">${esc(comp.label)}</span></h2>
          <ul class="ef-ledger">
            ${infoRow('安全負荷 / 容量', esc(tool.swl || '—'))}
            ${infoRow('表格六／七編號', esc(tool.certNo || (cat.needsCert ? '未填寫' : '免法定吊檢')))}
            ${infoRow('檢驗到期日期', esc(tool.certExpiresOn ? fmtDate(tool.certExpiresOn) : '—'))}
          </ul>
          ${cat.needsCert ? `<p class="ef-actions" style="margin-top:0.75rem"><button class="ef-btn small go" type="button" data-act="renew-tool-cert" data-id="${esc(tool.id)}">完成半年複檢 (+6 個月)</button></p>` : ''}
        </section>

        <section class="ef-panel hud-corner">
          <h2><span class="ef-pair"><span class="ef-eyebrow slash">Tool Profile</span><span>基本規格與保管人</span></span></h2>
          <ul class="ef-ledger">
            ${infoRow('目前地點', esc(tool.site))}
            ${infoRow('領用責任人', esc(cust ? `${cust.name} (${cust.title})` : '未指派'))}
            ${infoRow('所屬公司', esc(tool.company))}
            ${infoRow('工程類別', esc(tool.discipline))}
            ${infoRow('規格尺寸', esc(tool.spec))}
            ${tool.note ? infoRow('備註', esc(tool.note)) : ''}
          </ul>
        </section>
      </aside>

      <div class="dossier-main">
        <div class="grid-2">
          <section class="ef-panel hud-corner">
            <h2><span class="ef-pair"><span class="ef-eyebrow slash">Checkout / Return</span><span>領用調撥與歸還入倉</span></span></h2>
            <form class="ef-form stack" id="tool-transfer-form">
              <label class="field"><span>目標地盤／屯門工場</span><select name="site">${siteOpts}</select></label>
              <label class="field"><span>簽收／保管責任人</span><select name="custodianId">${peopleOpts}</select></label>
              <label class="field"><span>更新狀態</span><select name="status">${TOOL_STATUSES.map((s) => `<option value="${esc(s)}"${s === tool.status ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select></label>
              <label class="field"><span>調撥 / 簽收備註</span><input name="note" placeholder="例如：派送至啟德跑道區配吊機使用"></label>
              <p class="ef-actions">
                <button class="ef-btn go small" type="button" data-act="transfer-tool" data-id="${esc(tool.id)}">確認領用／調撥</button>
                <button class="ef-btn small" type="button" data-act="return-tool" data-id="${esc(tool.id)}">一鍵歸還屯門工場</button>
              </p>
            </form>
          </section>

          <section class="ef-panel hud-corner">
            <h2><span class="ef-pair"><span class="ef-eyebrow slash">Field Inspection</span><span>安全巡檢與狀態紀錄</span></span></h2>
            <form class="ef-form stack" id="tool-inspect-form">
              <label class="field"><span>巡檢結果</span><select name="result">
                <option value="pass">合格 — 結構／門鎖／吊耳／閥門正常</option>
                <option value="fail">發現異常 — 轉為「待檢驗／維修」</option>
              </select></label>
              <label class="field"><span>巡檢紀錄（例：門鎖、吊環焊縫、水缸無滲漏）</span><input name="note" placeholder="填寫本次現場檢查細節..."></label>
              <p class="ef-actions"><button class="ef-btn go small" type="button" data-act="inspect-tool" data-id="${esc(tool.id)}">寫入巡檢紀錄</button></p>
            </form>
          </section>
        </div>

        <section class="ef-panel hud-corner">
          <h2><span class="ef-pair"><span class="ef-eyebrow slash">Custody &amp; Audit Log</span><span>領用調撥與巡檢履歷 (${logs.length})</span></span></h2>
          ${logRows ? `<div class="ef-table-wrap"><table class="ef-table"><thead><tr><th>時間</th><th>動作</th><th>地點變動</th><th>領用人</th><th>紀錄人員</th><th>備註</th></tr></thead><tbody>${logRows}</tbody></table></div>` : '<p class="ef-empty">暫無領用或巡檢紀錄。</p>'}
        </section>

        <section class="ef-panel hud-corner">
          <h2>
            <span class="ef-pair"><span class="ef-eyebrow slash">Work Orders</span><span>維修工單紀錄 (${repairs.length})</span></span>
            <a class="ef-btn small go" href="#/repairs/new?tool=${esc(tool.code)}">+ 開立維修單</a>
          </h2>
          ${repairs.length ? `<ul class="ef-records">${repairs.map((r, i) => repairRecord(state, r, i === 0)).join('')}</ul>` : '<p class="ef-empty">此地盤工具目前沒有維修工單紀錄。</p>'}
        </section>
      </div>
    </div>
  </div>`;
}

function renderToolForm(state, tool, extras = {}) {
  const cache = extras.formCache || {};
  const val = (k, fb = '') => (k in cache ? cache[k] : tool ? (tool[k] ?? fb) : fb);
  const cat = val('category', 'MAN_CAGE');
  const code = val('code', tool?.code || nextToolCode(cat));
  const catOpts = TOOL_CATEGORIES.map((c) => `<option value="${esc(c.code)}"${c.code === cat ? ' selected' : ''}>${esc(c.name)} (${esc(c.en)})</option>`).join('');
  const compOpts = COMPANIES.map((c) => `<option value="${esc(c)}"${c === val('company', '建榮') ? ' selected' : ''}>${esc(c)}</option>`).join('');
  const discOpts = DISCIPLINES.map((d) => `<option value="${esc(d.code)}"${d.code === val('discipline', 'BP') ? ' selected' : ''}>${esc(d.code)} ${esc(d.name)}</option>`).join('');
  const siteOpts = SITE_PRESETS.map((s) => `<option value="${esc(s.name)}"${s.name === val('site', '屯門工場') ? ' selected' : ''}>${esc(s.name)}</option>`).join('');
  const statusOpts = TOOL_STATUSES.map((s) => `<option value="${esc(s)}"${s === val('status', '在倉待命') ? ' selected' : ''}>${esc(s)}</option>`).join('');
  const peopleOpts = (state.people || [])
    .map((p) => `<option value="${esc(p.id)}"${p.id === val('custodianId', 'p-pang-wh') ? ' selected' : ''}>${esc(p.name)}（${esc(p.title)}）</option>`)
    .join('');

  return `${head(tool ? '編輯地盤工具' : '登記地盤工具', tool ? 'Edit Site Tool' : 'New Site Tool', tool ? tool.code : '自動生成 TL- 分類編號')}
    <section class="ef-panel"><form class="ef-form stack" id="tool-form">
      ${extras.notice || ''}
      <div class="grid-2">
        ${field('工具編號', 'code', code, '例如 TL-MC04')}
        <label class="field"><span>工具類別</span><select name="category" data-tool-cat>${catOpts}</select></label>
        ${field('名稱', 'name', val('name', ''), '例如 雙人標準吊人籠 / 20m³ 鋼製水缸')}
        ${field('SWL 安全負荷 / 容量', 'swl', val('swl', ''), '例如 500 kg / 1,000 kg / 20 m³')}
        ${field('規格尺寸', 'spec', val('spec', ''), '例如 1.2×1.2×2.2m · 限載 2 人')}
        <label class="field"><span>所屬公司</span><select name="company">${compOpts}</select></label>
        <label class="field"><span>工程類別</span><select name="discipline">${discOpts}</select></label>
        <label class="field"><span>所在地盤／工場</span><select name="site">${siteOpts}</select></label>
        <label class="field"><span>領用／保管責任人</span><select name="custodianId">${peopleOpts}</select></label>
        <label class="field"><span>當前狀態</span><select name="status">${statusOpts}</select></label>
        ${field('表格六／七證書編號', 'certNo', val('certNo', ''), '非吊運類（如水缸）可留空')}
        ${field('檢驗到期日', 'certExpiresOn', val('certExpiresOn', ''), '每 6 個月複檢到期日', 'date')}
      </div>
      ${field('備註', 'note', val('note', ''))}
      <p class="ef-actions">
        <button class="ef-btn go" type="button" data-act="save-tool" data-id="${esc(tool?.id || '')}">保存地盤工具</button>
        <a class="ef-btn" href="${tool ? `#/tools/${esc(tool.code)}` : '#/tools'}">取消</a>
      </p>
    </form></section>`;
}

function transferStatusMeta(code) {
  return TRANSFER_STATUSES.find((s) => s.code === code) || TRANSFER_STATUSES[0];
}

function transferAssetHref(tr) {
  if (tr.assetKind === 'drill') return `#/drills/${encodeURIComponent(tr.assetCode)}`;
  if (tr.assetKind === 'tool') return `#/tools/${encodeURIComponent(tr.assetCode)}`;
  return `#/machines/${encodeURIComponent(tr.assetCode)}`;
}

function renderTransfersPage(state, query = {}, extras = {}) {
  const all = (state.transfers || []).slice().sort((a, b) => String(b.number).localeCompare(String(a.number)));
  const activeStatus = query.status || '';
  const activeKind = query.kind || '';
  const filtered = all.filter(
    (t) => (!activeStatus || t.status === activeStatus) && (!activeKind || t.assetKind === activeKind),
  );

  const pendingCount = all.filter((t) => t.status === 'pending').length;
  const approvedCount = all.filter((t) => t.status === 'approved').length;
  const transitCount = all.filter((t) => t.status === 'in_transit').length;
  const doneCount = all.filter((t) => t.status === 'completed').length;

  const statusChips = [
    ['', '全部申請', all.length],
    ...TRANSFER_STATUSES.map((s) => [s.code, s.label, all.filter((t) => t.status === s.code).length]),
  ];
  const kindChips = [
    ['', '全部類別', all.length],
    ['machine', '機械設備', all.filter((t) => t.assetKind === 'machine').length],
    ['drill', '編號鑽具', all.filter((t) => t.assetKind === 'drill').length],
    ['tool', '地盤工具', all.filter((t) => t.assetKind === 'tool').length],
  ];

  const rowsHtml = filtered
    .map((tr) => {
      const meta = transferStatusMeta(tr.status);
      const req = personById(tr.requesterId);
      const app = personById(tr.approverId);
      const kindLabel = tr.assetKind === 'drill' ? '鑽具' : tr.assetKind === 'tool' ? '地盤工具' : '機械';
      const stCls =
        tr.status === 'pending' || tr.status === 'in_transit' || tr.status === 'rejected'
          ? 'is-alert'
          : tr.status === 'completed'
            ? 'is-ok'
            : '';

      let actionBtns = '';
      if (tr.status === 'pending') {
        actionBtns = `<button class="ef-btn small go" type="button" data-act="open-transfer-step" data-id="${esc(tr.id)}" data-next="approved">批核</button>
          <button class="ef-btn small danger" type="button" data-act="open-transfer-step" data-id="${esc(tr.id)}" data-next="rejected">駁回</button>`;
      } else if (tr.status === 'approved') {
        actionBtns = `<button class="ef-btn small go" type="button" data-act="open-transfer-step" data-id="${esc(tr.id)}" data-next="in_transit">確認出車</button>`;
      } else if (tr.status === 'in_transit') {
        actionBtns = `<button class="ef-btn small go" type="button" data-act="open-transfer-step" data-id="${esc(tr.id)}" data-next="completed">確認簽收</button>`;
      }

      return `<tr data-search-row>
        <td><button type="button" class="ef-tag${tr.status === 'pending' || tr.status === 'in_transit' ? ' is-current' : ''}" style="border:0;cursor:pointer" data-act="inspect-transfer" data-id="${esc(tr.id)}">${esc(tr.number)}</button></td>
        <td>
          <a href="${transferAssetHref(tr)}" style="font-weight:800;text-decoration:none;color:inherit">${esc(tr.assetCode)} · ${esc(tr.assetName)}</a>
          <div class="ef-field" style="font-size:0.74rem">${esc(kindLabel)} · ${esc(tr.reason)}</div>
        </td>
        <td><strong>${esc(tr.fromSite)}</strong> → <strong>${esc(tr.toSite)}</strong></td>
        <td><span class="ef-field">${esc(fmtDate(tr.requestedDate))}</span></td>
        <td>${esc(req?.name || '—')}${app ? `<div class="ef-field" style="font-size:0.72rem">批：${esc(app.name)}</div>` : ''}</td>
        <td><span class="ef-state ${stCls}">${esc(meta.label)}</span></td>
        <td>
          <div style="display:flex;gap:0.35rem;flex-wrap:wrap;align-items:center">
            ${actionBtns}
            <button class="ef-btn small" type="button" data-act="inspect-transfer" data-id="${esc(tr.id)}">追蹤</button>
          </div>
        </td>
      </tr>`;
    })
    .join('');

  return `${head('設備調動申請與審批追蹤', 'Equipment Mobilization & Approval', '地盤提交調動申請 → 管理層批核 → 工場出車（自動標示調遷）→ 地盤簽收（自動更新地盤與地圖座標）')}
    <section class="kpi-grid" aria-label="設備調動概況">
      <a class="kpi-card hud-corner is-signal" href="#/transfers?status=pending"><div class="kpi-top"><span class="ef-eyebrow slash">Pending Approval</span><span class="ef-tag is-current">待審批</span></div><p class="kpi-num">${pendingCount}<small>宗</small></p><p class="kpi-sub">等待管理層批核派車</p></a>
      <a class="kpi-card hud-corner" href="#/transfers?status=approved"><div class="kpi-top"><span class="ef-eyebrow slash">Ready to Ship</span><span class="ef-tag">已批核待出車</span></div><p class="kpi-num">${approvedCount}<small>宗</small></p><p class="kpi-sub">已批准，待工場裝車出發</p></a>
      <a class="kpi-card hud-corner" href="#/transfers?status=in_transit"><div class="kpi-top"><span class="ef-eyebrow slash">In Transit</span><span class="ef-state ${transitCount ? 'is-alert' : ''}">運送調遷中</span></div><p class="kpi-num">${transitCount}<small>宗</small></p><p class="kpi-sub">運送途中，待目標地盤簽收</p></a>
      <a class="kpi-card hud-corner" href="#/transfers?status=completed"><div class="kpi-top"><span class="ef-eyebrow slash">Delivered</span><span class="ef-tag">已送達簽收</span></div><p class="kpi-num">${doneCount}<small>宗</small></p><p class="kpi-sub">已同步更新設備地盤與座標</p></a>
    </section>

    <div class="view-toolbar">
      ${searchBox('搜尋調動單號 (TR-2026-)、設備編號、起點／目標地盤或申請人...', extras.q)}
      <div class="toolbar-right">
        <button class="ef-btn small" type="button" data-act="export-csv" data-kind="transfers">匯出調動報表 (.csv)</button>
        <button class="ef-btn go small" type="button" data-act="open-transfer-new">+ 申請設備調動</button>
      </div>
    </div>

    ${chipRow('審批進度', statusChips, 'status', activeStatus)}
    ${chipRow('設備類別', kindChips, 'kind', activeKind)}

    <div id="list-slot">
      ${rowsHtml
        ? `<div class="ef-table-wrap"><table class="ef-table">
            <thead>
              <tr>
                <th>調動單號</th>
                <th>調動設備與原因</th>
                <th>起點 → 目標地盤</th>
                <th>預計日期</th>
                <th>申請 / 批核</th>
                <th>狀態</th>
                <th>審批與追蹤</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table></div>`
        : ''}
    </div>
    <p class="ef-empty" id="list-empty" ${rowsHtml ? 'hidden' : ''}>沒有符合篩選條件的調動申請紀錄。</p>`;
}

export function renderTransferNewDialog(state, assetKind = 'machine') {
  const kind = ['machine', 'drill', 'tool'].includes(assetKind) ? assetKind : 'machine';
  let assetOpts = '';
  if (kind === 'drill') {
    assetOpts = (state.drills || [])
      .filter((d) => d.status !== '報廢')
      .sort((a, b) => a.code.localeCompare(b.code))
      .map((d) => `<option value="${esc(d.id)}">${esc(d.code)} ${esc(d.name)}（現駐：${esc(d.site)}）</option>`)
      .join('');
  } else if (kind === 'tool') {
    assetOpts = (state.siteTools || [])
      .filter((t) => t.status !== '報廢')
      .sort((a, b) => a.code.localeCompare(b.code))
      .map((t) => `<option value="${esc(t.id)}">${esc(t.code)} ${esc(t.name)}（現駐：${esc(t.site)}）</option>`)
      .join('');
  } else {
    assetOpts = (state.machines || [])
      .filter((m) => m.status !== '停用')
      .sort((a, b) => a.code.localeCompare(b.code))
      .map((m) => `<option value="${esc(m.id)}">${esc(m.code)} ${esc(m.manufacturer)} ${esc(m.model)}（現駐：${esc(m.site)} · ${esc(m.status)}）</option>`)
      .join('');
  }
  const siteOpts = SITE_PRESETS.map((s) => `<option value="${esc(s.name)}">${esc(s.name)}</option>`).join('');
  return `<div class="ef-panel vault-panel">
    <p class="ef-eyebrow slash">New Mobilization Request // 地盤調動申請</p>
    <h2>申請設備跨地盤調動</h2>
    <form class="ef-form stack" id="transfer-new-form">
      <div class="grid-2">
        <label class="field">
          <span>設備類別</span>
          <select name="assetKind" data-transfer-kind>
            <option value="machine"${kind === 'machine' ? ' selected' : ''}>機械設備</option>
            <option value="drill"${kind === 'drill' ? ' selected' : ''}>獨立編號鑽具</option>
            <option value="tool"${kind === 'tool' ? ' selected' : ''}>地盤工具與籠具</option>
          </select>
        </label>
        <label class="field"><span>預計調動日期</span><input name="requestedDate" type="date" value="${esc(today())}" required></label>
      </div>
      <label class="field"><span>選擇調動設備（自動帶入目前所在地盤）</span><select name="assetId">${assetOpts}</select></label>
      <label class="field"><span>目標地盤／屯門工場</span><select name="toSite">${siteOpts}</select></label>
      <label class="field"><span>申請調動原因與工程需求</span><input name="reason" placeholder="例如：啟德 B 區開樁急需吊機支援 / 拉回工場半年複檢" required></label>
      <p class="ef-actions">
        <button class="ef-btn go" type="button" data-act="submit-transfer-new">提交調動申請</button>
        <button class="ef-btn" type="button" data-close>取消</button>
      </p>
    </form>
  </div>`;
}

export function renderTransferStepDialog(tr, nextStatus) {
  if (!tr) return '';
  const labels = {
    approved: { title: '批核設備調動申請', btn: '確認批核通過', ph: '例如：安排 45 噸低架拖頭明早 08:00 裝車' },
    rejected: { title: '駁回調動申請', btn: '確認駁回', ph: '請填寫駁回原因（例如：設備維修中或工區仍在使用）' },
    in_transit: { title: '確認工場／運輸組出車', btn: '確認出車運送', ph: '例如：拖頭車牌 KW-8821 已裝車出發（機械將自動標為「調遷」）' },
    completed: { title: '目標地盤確認送達簽收', btn: '確認簽收並更新地盤', ph: '例如：設備已安全卸貨就位（將自動更新設備地盤與地圖座標）' },
  };
  const cfg = labels[nextStatus] || labels.approved;
  return `<div class="ef-panel vault-panel">
    <p class="ef-eyebrow slash">${esc(tr.number)} // Workflow Transition</p>
    <h2>${esc(cfg.title)}</h2>
    <p class="ef-lede" style="margin-bottom:0.75rem"><strong>${esc(tr.assetCode)} ${esc(tr.assetName)}</strong>：${esc(tr.fromSite)} → <strong>${esc(tr.toSite)}</strong></p>
    <form class="ef-form stack" id="transfer-step-form">
      <label class="field"><span>審批 / 運輸 / 簽收備註</span><input name="note" placeholder="${esc(cfg.ph)}"></label>
      <p class="ef-actions">
        <button class="ef-btn ${nextStatus === 'rejected' ? 'danger' : 'go'}" type="button" data-act="confirm-transfer-step" data-id="${esc(tr.id)}" data-next="${esc(nextStatus)}">${esc(cfg.btn)}</button>
        <button class="ef-btn" type="button" data-close>取消</button>
      </p>
    </form>
  </div>`;
}

export function renderTransferDetailDialog(tr) {
  if (!tr) return '';
  const meta = transferStatusMeta(tr.status);
  const rows = (tr.timeline || [])
    .slice()
    .reverse()
    .map((ev) => {
      const m = transferStatusMeta(ev.status);
      const actor = personById(ev.actorId);
      return `<tr>
        <td>${esc(fmtStamp(ev.at))}</td>
        <td><span class="ef-state ${ev.status === 'completed' ? 'is-ok' : ev.status === 'rejected' ? 'is-alert' : ''}">${esc(m.label)}</span></td>
        <td>${esc(actor?.name || '—')}</td>
        <td>${esc(ev.note || '—')}</td>
      </tr>`;
    })
    .join('');
  return `<div class="ef-panel vault-panel">
    <p class="ef-eyebrow slash">Mobilization Tracking // ${esc(tr.number)}</p>
    <h2>${esc(tr.assetCode)} ${esc(tr.assetName)} <span class="ef-state ${tr.status === 'completed' ? 'is-ok' : 'is-alert'}">${esc(meta.label)}</span></h2>
    <ul class="ef-ledger" style="margin:0.65rem 0">
      ${infoRow('調動路線', `${esc(tr.fromSite)} → <strong>${esc(tr.toSite)}</strong>`)}
      ${infoRow('預計日期', esc(fmtDate(tr.requestedDate)))}
      ${infoRow('申請原因', esc(tr.reason || '—'))}
      ${tr.transportNote ? infoRow('最新批核／運輸備註', esc(tr.transportNote)) : ''}
    </ul>
    <div class="meter-scroll" style="max-height:15rem">
      <table class="ef-table">
        <thead><tr><th>時間</th><th>狀態節點</th><th>操作人</th><th>備註紀錄</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
    <p class="ef-actions" style="margin-top:0.85rem">
      <a class="ef-btn small" href="${transferAssetHref(tr)}">開啟設備檔案 →</a>
      <button class="ef-btn go small" type="button" data-close>關閉</button>
    </p>
  </div>`;
}

function renderLater(zh, en, sentence) {
  return `${head(zh, en, '階段二規劃模組 // STAGED MODULE')}
    <section class="ef-panel hud-corner">
      <p class="ef-eyebrow slash">AIC Expansion Module</p>
      <h2>此子系統已預留架構接口</h2>
      <p class="ef-lede">${esc(sentence)}</p>
      <p class="ef-actions" style="margin-top:1rem"><a class="ef-btn go" href="#/">返回指揮台</a><a class="ef-btn" href="#/machines">前往機械名冊</a></p>
    </section>`;
}

function renderStores() {
  return renderLater('物資與備件倉務', 'Spare Parts & Stores', '零件庫存、最低安全存量預警及維修工單領料自動扣帳將於第二階段開放。');
}

function personForm(state, person, extras) {
  const cache = extras.formCache || {};
  const pick = (key, fallback = '') => (key in cache ? cache[key] : (person?.[key] ?? fallback));
  const reportsTo = pick('reportsTo');
  const role = pick('role', person ? '' : 'tech');
  const company = pick('company');
  const blocked = new Set(person ? [person.id, ...descendantsOf(state, person.id)] : []);
  const bosses = state.people.filter((item) => !blocked.has(item.id));
  const bossOptions = [`<option value="">沒有上司（最高負責人）</option>`]
    .concat(bosses.map((item) => `<option value="${esc(item.id)}"${reportsTo === item.id ? ' selected' : ''}>${esc(item.name)} · ${esc(item.title)}</option>`))
    .join('');
  const roles = ROLES.map((item) => `<option value="${esc(item.code)}"${role === item.code ? ' selected' : ''}>${esc(item.zh)} (${esc(item.en)})</option>`).join('');
  const companies = [`<option value="">本部直屬（不指定下屬公司）</option>`]
    .concat(COMPANIES.map((item) => `<option value="${esc(item)}"${company === item ? ' selected' : ''}>${esc(item)}</option>`))
    .join('');
  const orgSlots = [
    ['Executive|Management', '高層管理 (AGM)'],
    ['Management|Plant Supervision', '管理層 · Plant Supervision (機械督導)'],
    ['Management|Mechanical Engineering', '管理層 · Mechanical Engineering (機械工程師)'],
    ...(state.orgGroups || [])
      .filter((g) => g.division === 'Depot Operation')
      .map((g) => [`Depot Operation|${g.key}`, `Depot Operation · ${g.label}`]),
    ['Site Operation|Site Supervision', 'Site Operation · 地盤主管'],
    ...(state.orgGroups || [])
      .filter((g) => g.division === 'Site Operation')
      .map((g) => [`Site Operation|${g.key}`, `Site Operation · ${g.label}`]),
  ];
  const currentSlot = pick('orgSlot', person?.division && person?.unit ? `${person.division}|${person.unit}` : 'Depot Operation|BorePile / DTH Plant');
  const slotOptions = orgSlots
    .map(([val, label]) => `<option value="${esc(val)}"${currentSlot === val ? ' selected' : ''}>${esc(label)}</option>`)
    .join('');
  return `<p class="ef-eyebrow slash">${person ? 'Edit Personnel' : 'New Personnel'}</p>
    <h2>${person ? `編輯人員 · ${esc(person.name)}` : '登記新人員'}</h2>
    <form class="ef-form stack" id="person-form">
      ${extras.notice || ''}
      ${field('姓名', 'name', pick('name'))}
      ${field('職位名稱', 'title', pick('title'))}
      <label class="field"><span>組織圖所屬小組</span><select name="orgSlot">${slotOptions}</select></label>
      <label class="field"><span>職能崗位</span><select name="role">${roles}</select></label>
      <label class="field"><span>直屬上司</span><select name="reportsTo">${bossOptions}</select></label>
      <label class="field"><span>駐點／所屬公司</span><select name="company">${companies}</select></label>
      ${field('聯絡電話', 'phone', pick('phone'))}
      <p class="ef-actions">
        <button class="ef-btn go" type="button" data-act="save-person" data-id="${esc(person?.id || '')}">保存資料</button>
        ${person ? `<button class="ef-btn danger" type="button" data-act="delete-person" data-id="${esc(person.id)}">刪除人員</button>` : ''}
        <a class="ef-btn" href="#/dept">返回組織圖</a>
      </p>
    </form>`;
}

function orgTree(people, parentId, currentId) {
  const nodes = people.filter((person) => (person.reportsTo || '') === parentId);
  if (!nodes.length) return '';
  return `<ul class="${parentId ? '' : 'org-tree'}">${nodes
    .map((person) => {
      const role = ROLES.find((item) => item.code === person.role);
      const current = person.id === currentId;
      return `<li class="org-node"><button type="button" class="org-card${current ? ' is-current' : ''}" data-act="select-person" data-id="${esc(person.id)}"${current ? ' aria-current="true"' : ''}>
      <span class="ef-eyebrow">${esc(role?.en || '')}</span><strong>${esc(person.name)}</strong><em>${esc(person.title)}</em>
    </button>${orgTree(people, person.id, currentId)}</li>`;
    })
    .join('')}</ul>`;
}

function descendantsOf(state, id) {
  const out = [];
  const walk = (parent) => {
    for (const person of state.people.filter((item) => item.reportsTo === parent)) {
      out.push(person.id);
      walk(person.id);
    }
  };
  walk(id);
  return out;
}

function renderMissing() {
  return `${head('找不到頁面', '404 Missing', '')}<p class="ef-empty">這個路由位置沒有內容。<a href="#/">返回指揮台</a></p>`;
}

function missingRecord(name, href) {
  return `${head(name, 'Record Not Found', '')}<p class="ef-empty">找不到這項紀錄。<a href="${href}">返回列表</a></p>`;
}

function head(zh, en, text) {
  return `<header class="ef-head"><h1 class="ef-in-drive" tabindex="-1">${esc(zh)} <small>// ${esc(en)}</small></h1>${text ? `<p class="ef-field">${esc(text)}</p>` : ''}</header>`;
}

function searchBox(label, value) {
  return `<label class="ef-search"><input data-search value="${esc(value || '')}" placeholder="${esc(label)}" aria-label="${esc(label)}"></label>`;
}

function chipRow(label, items, key, current) {
  return `<div class="filters" role="group" aria-label="${esc(label)}"><span class="filter-label">${esc(label)}</span>${items
    .map(([value, text, count]) => {
      const on = current === value;
      return `<button type="button" class="ef-chip${on ? ' is-active' : ''}" aria-pressed="${on}" data-act="filter" data-key="${esc(key)}" data-value="${esc(value)}">${esc(text)} <span class="n">${count}</span></button>`;
    })
    .join('')}</div>`;
}

function field(label, name, value, hint = '', type = 'text', extra = '') {
  const step = type === 'number' ? ' step="any"' : '';
  return `<label class="field${extra ? ` ${extra}` : ''}"><span>${esc(label)}</span><input name="${esc(name)}" type="${esc(type)}" value="${esc(value)}"${step}>${hint ? `<small>${esc(hint)}</small>` : ''}</label>`;
}

function fieldEditor(rows) {
  const body = rows.length
    ? rows
        .map(
          (row, index) => `<div class="spec-row is-pair">
        <label class="field"><span>規格名稱</span><input name="fieldLabel" value="${esc(row.label)}" placeholder="例如 主臂長度"></label>
        <label class="field"><span>單位</span><input name="fieldUnit" value="${esc(row.unit)}" placeholder="例如 m"></label>
        <input type="hidden" name="fieldKey" value="${esc(row.key || '')}">
        <button class="ef-btn small danger" type="button" data-act="remove-spec" data-index="${index}">移除</button>
      </div>`,
        )
        .join('')
    : '<p class="ef-empty">還沒有預設欄。新增之後，登記這類機械時會自動帶出。</p>';
  return `<div class="spec-list">${body}</div>
    <p class="ef-actions"><button class="ef-btn" type="button" data-act="add-spec">+ 新增規格欄</button></p>`;
}

function specEditor(rows) {
  const body = rows.length
    ? rows
        .map(
          (row, index) => `<div class="spec-row">
        <label class="field"><span>名稱</span><input name="specLabel" value="${esc(row.label)}" placeholder="例如 出風量"></label>
        <label class="field"><span>數值</span><input name="specValue" value="${esc(row.value)}"></label>
        <label class="field"><span>單位</span><input name="specUnit" value="${esc(row.unit)}" placeholder="例如 m³/min"></label>
        <button class="ef-btn small danger" type="button" data-act="remove-spec" data-index="${index}">移除</button>
      </div>`,
        )
        .join('')
    : '<p class="ef-empty">還沒有特定數據。新增之後會跟這台設備一起保存。</p>';
  return `<div class="spec-list">${body}</div>
    <p class="ef-actions"><button class="ef-btn" type="button" data-act="add-spec">+ 新增一項數據</button></p>`;
}

function selectField(label, name, options, current, extra = '') {
  const opts = options.map(([value, text]) => `<option value="${esc(value)}"${value === current ? ' selected' : ''}>${esc(text)}</option>`).join('');
  return `<label class="field"><span>${esc(label)}</span><select name="${esc(name)}" ${extra}>${opts}</select></label>`;
}

function machineRecord(state, machine, first) {
  const type = typeOf(machine.type, state);
  return `<li data-search-row><a class="ef-record" href="#/machines/${esc(machine.code)}">
    <span class="ef-tag${first ? ' is-current' : ''}">${esc(machine.code)}</span>
    <span class="ef-field">${esc(machine.site)}</span>
    <span class="name">${esc(type?.name || '')} · ${esc(machine.manufacturer)} ${esc(machine.model)} <span class="ef-state ${stateClass(machine.status)}">${esc(machine.status)}</span></span>
    <span class="ef-field">${num(machine.hours)} 機鐘</span>
  </a></li>`;
}

function repairRecord(state, repair, first) {
  const subject = repairSubject(state, repair);
  const totals = repairTotals(repair);
  const label = repair.status === 'draft' ? '草稿' : repair.status === 'open' ? '進行中' : '已完成';
  const cls = repair.status === 'open' ? 'is-alert' : repair.status === 'draft' ? 'is-draft' : '';
  const dates = repair.sessions.map((session) => session.date).filter(Boolean);
  const when = latestDate(repair);
  const spot =
    [...repair.sessions].reverse().find((session) => session.date === when)?.location ||
    repair.sessions.at(-1)?.location ||
    '';
  const days = new Set(dates).size || (repair.openedOn ? 1 : 0);
  return `<li data-search-row><a class="ef-record is-repair" href="#/repairs/${esc(repair.number)}">
    <span class="ef-tag${first ? ' is-current' : ''}">${esc(repair.number)}</span>
    <span class="ef-field">${esc(fmtDate(when))}</span>
    <span class="ef-field">${esc(spot || '—')}</span>
    <span class="ef-field">${esc(subject.code)}</span>
    <span><span class="ef-state ${cls}">${label}</span></span>
    <span class="ef-field">${days} 日 · ${esc(fmtMinutes(totals.total))}</span>
  </a></li>`;
}

function repairSubject(state, repair) {
  if (repair.assetKind === 'engine') {
    const engine = (state.engines || []).find((item) => item.id === repair.engineId);
    return {
      code: engine?.code || '引擎',
      name: '動力引擎',
      href: engine ? `#/engines/${encodeURIComponent(engine.code)}` : '#/engines',
    };
  }
  if (repair.assetKind === 'drill') {
    const drill = (state.drills || []).find((item) => item.id === repair.drillId);
    return {
      code: drill?.code || '鑽具',
      name: drill?.name || '鑽具設備',
      href: drill ? `#/drills/${encodeURIComponent(drill.code)}` : '#/drills',
    };
  }
  if (repair.assetKind === 'tool') {
    const tool = (state.siteTools || []).find((item) => item.id === repair.toolId);
    return {
      code: tool?.code || '工具',
      name: tool?.name || '地盤工具',
      href: tool ? `#/tools/${encodeURIComponent(tool.code)}` : '#/tools',
    };
  }
  const machine = machineById(repair.machineId);
  return {
    code: machine?.code || '—',
    name: typeOf(machine?.type, state)?.name || '',
    href: machine ? `#/machines/${encodeURIComponent(machine.code)}` : '#/machines',
  };
}

function certRecord(state, cert) {
  const machine = machineById(cert.machineId);
  const form = certForm(cert.form);
  const timing = certTiming(cert);
  const flag =
    timing.state === 'expired'
      ? `已過期 ${Math.abs(timing.days)} 日`
      : timing.state === 'due'
        ? `餘 ${timing.days} 日`
        : timing.state === 'none'
          ? '無到期日'
          : '有效';
  const cls = timing.state === 'expired' || timing.state === 'due' ? 'is-alert' : timing.state === 'none' ? 'is-draft' : '';
  return `<li data-search-row><a class="ef-record" href="#/papers/cert/${esc(cert.id)}">
    <span class="ef-tag">${esc(form?.name || cert.form)}</span>
    <span class="ef-field">${esc(fmtDate(cert.expiresOn))}</span>
    <span class="name">${esc(machine?.code || '—')} · ${esc(cert.number)} <span class="ef-state ${cls}">${esc(flag)}</span></span>
    <span class="ef-field">${esc(form?.group === 'env' ? '環保' : '法定')}</span>
  </a></li>`;
}

function docRecord(doc) {
  const machine = machineById(doc.machineId);
  const kind = DOC_KINDS.find((item) => item.code === doc.kind);
  return `<li data-search-row><button type="button" class="ef-record" data-act="preview-doc" data-id="${esc(doc.id)}" data-source="doc">
    <span class="ef-tag">${esc(kind?.name || '文件')}</span>
    <span class="ef-field">${esc(machine?.code || '通用')}</span>
    <span class="name">${esc(doc.title)}</span>
    <span class="ef-field">開啟預覽 →</span>
  </button></li>`;
}

function specRowsOf(state, machine) {
  if (Array.isArray(machine.specList)) return machine.specList;
  const type = typeOf(machine.type, state);
  if (!type) return [];
  return type.fields.map((field) => ({
    label: field.label,
    unit: field.unit,
    value: field.key ? (machine.specs?.[field.key] || '') : '',
  }));
}

function specItems(state, machine) {
  const rows = specRowsOf(state, machine);
  if (!rows.length) return '<p class="ef-empty">這台機械還沒有特定規格數據。編輯時可新增。</p>';
  return `<ul class="ef-ledger">${rows
    .map((row) => {
      const shown = String(row.value || '').trim();
      const unit = shown && row.unit ? ` ${row.unit}` : '';
      return `<li><span>${esc(row.label)}</span><span class="ef-field">${shown ? `${esc(shown)}${esc(unit)}` : '—'}</span></li>`;
    })
    .join('')}</ul>`;
}

function stepBar(current) {
  return `<ol class="steps">${STEPS.map((name, index) => {
    const n = index + 1;
    const cls = n < current ? 'is-done' : n === current ? 'is-current' : 'is-future';
    const inner = `<b>${String(n).padStart(2, '0')}</b>${esc(name)}`;
    if (n < current) return `<li class="${cls}"><button type="button" data-act="step" data-step="${n}">${inner}</button></li>`;
    if (n === current) return `<li class="${cls}" aria-current="step"><span>${inner}</span></li>`;
    return `<li class="${cls}"><span>${inner}</span></li>`;
  }).join('')}</ol>`;
}

function lockedAsset(state, draft, repair) {
  const tail = repair ? ` · ${esc(repair.number)}` : '';
  if (draft?.assetKind === 'engine') {
    const engine = (state.engines || []).find((item) => item.id === draft.engineId);
    if (!engine) return '';
    return `<p class="ef-lede">目標設備：<a href="#/engines/${esc(engine.code)}">${esc(engine.code)} 動力引擎</a>${tail}</p>`;
  }
  const machine = machineById(draft?.machineId);
  if (!machine) return '';
  const type = typeOf(machine.type, state);
  return `<p class="ef-lede">目標設備：<a href="#/machines/${esc(machine.code)}">${esc(machine.code)} ${esc(type?.name || '')}</a>${tail}</p>`;
}

function shiftBox(shift) {
  if (!shift) return '<p class="ef-notice" data-flag="注意">請填寫開始和結束時間。</p>';
  const note = shift.overnight ? '<p class="ef-notice" data-flag="跨日">結束時間不晚於開始，系統已按跨夜班次計算。</p>' : '';
  return `${note}<span class="ef-kv"><span>正班</span><span>${esc(fmtMinutes(shift.regularMin))}</span></span>
    <span class="ef-kv"><span>加班</span><span>${esc(fmtMinutes(shift.otMin))}</span></span>
    <span class="ef-kv"><span>合計</span><span>${esc(fmtMinutes(shift.totalMin))}</span></span>`;
}

function partRow(part, index) {
  return `<div class="part-row">
    ${field('零件名稱', 'partName', part.name)}
    ${field('數量', 'partQty', part.qty || '1')}
    ${field('零件編號', 'partNo', part.partNo || '')}
    <button class="ef-btn small" type="button" data-act="remove-part" data-index="${index}">移除</button>
  </div>`;
}

function fmtStamp(value) {
  const [date, time] = String(value || '').split(' ');
  return `${fmtDate(date)}${time ? ` ${time}` : ''}`;
}

function certForm(code) {
  return CERT_FORMS.find((item) => item.code === code) || null;
}

function findCode(state, code) {
  if (!code) return null;
  return state.machines.find((item) => item.code === code) || null;
}

function sessionInRange(repair, from, to) {
  const dates = repair.sessions.map((session) => session.date).filter(Boolean);
  const list = dates.length ? dates : [repair.openedOn].filter(Boolean);
  return list.some((date) => (!from || date >= from) && (!to || date <= to));
}

function latestDate(repair) {
  const dates = repair.sessions.map((session) => session.date).sort();
  return dates.at(-1) || repair.openedOn;
}

function stateClass(status) {
  if (status === '維修中') return 'is-alert';
  if (status === '停用') return 'is-danger';
  if (status === '運作中') return 'is-ok';
  if (status === '調遷') return 'is-draft';
  return '';
}

function num(value) {
  return Number(value || 0).toLocaleString('en-HK');
}

export function machineNeedsLook(state, machine) {
  if (machine.status === '維修中') return true;
  return (state.certificates || []).some(
    (cert) => cert.machineId === machine.id && ['due', 'expired'].includes(certTiming(cert).state),
  );
}


export function renderOrgGroupsDialog(state) {
  const groups = state.orgGroups || [];
  const people = state.people || [];

  const renderDivisionBlock = (division, titleZh) => {
    const items = groups.filter((g) => g.division === division);
    const rows = items
      .map((g) => {
        const count = people.filter((p) => p.division === division && p.unit === g.key).length;
        return `<li class="org-grp-row">
          <input type="text" value="${esc(g.label)}" data-org-group-input="${esc(g.id)}" aria-label="小組名稱">
          <span class="ef-field org-grp-cnt">${count} 人</span>
          <button type="button" class="ef-btn small" data-act="rename-org-group" data-id="${esc(g.id)}">改名</button>
          <button type="button" class="ef-btn small danger" data-act="delete-org-group" data-id="${esc(g.id)}"${items.length <= 1 ? ' disabled title="每個分部至少保留一個小組"' : ''}>刪除</button>
        </li>`;
      })
      .join('');
    return `<div class="org-grp-section">
      <p class="ef-eyebrow slash">${esc(division)} // ${esc(titleZh)} (${items.length} 組)</p>
      <ul class="org-grp-list">${rows}</ul>
    </div>`;
  };

  return `<div class="ef-panel org-grp-mgr">
    <p class="ef-eyebrow slash">Organization Units Manager</p>
    <h2>管理組織圖小組</h2>
    <p class="ef-lede" style="margin:0.2rem 0 0.85rem">可直接在這裡新增、改名或刪除小組，系統會自動同步更新組織圖與人員編輯選單。</p>

    <div class="org-grp-add">
      <select id="new-org-group-div" aria-label="選擇所屬分部">
        <option value="Depot Operation">Depot Operation（工場及後勤）</option>
        <option value="Site Operation">Site Operation（地盤運作）</option>
      </select>
      <input type="text" id="new-org-group-name" placeholder="輸入新小組名稱（如：焊接組、物流部）..." aria-label="新小組名稱">
      <button type="button" class="ef-btn go small" data-act="add-org-group">+ 新增小組</button>
    </div>

    ${renderDivisionBlock('Depot Operation', '工場及後勤')}
    ${renderDivisionBlock('Site Operation', '地盤運作')}

    <p class="ef-actions" style="margin-top:0.9rem">
      <button class="ef-btn" type="button" data-close>完成並關閉</button>
    </p>
  </div>`;
}
