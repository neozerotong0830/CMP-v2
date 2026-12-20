/** Mount rules, hour linkage, and preventive maintenance telemetry. */

export function hourDelta(previous, next) {
  const from = Number(previous);
  const to = Number(next);
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) return 0;
  return to - from;
}

export function meterPunch(previousFace, cumulative, reading) {
  const face = Number(previousFace);
  const total = Number(cumulative);
  const next = Number(reading);
  if (!Number.isFinite(face) || !Number.isFinite(total) || !Number.isFinite(next) || next < 0) return null;
  const replaced = next < face;
  const run = replaced ? next : next - face;
  return { replaced, run, cumulative: total + run, reading: next };
}

export function applyHourLink(engineHours, previousMachineHours, nextMachineHours) {
  const delta = hourDelta(previousMachineHours, nextMachineHours);
  const base = Number(engineHours);
  const safe = Number.isFinite(base) ? base : 0;
  return { delta, engineHours: safe + delta };
}

export function engineIsRepairing(engine, repairs) {
  if (!engine) return false;
  return (repairs || []).some((item) => item.status === 'open' && item.assetKind === 'engine' && item.engineId === engine.id);
}

export function engineStatusCode(engine, repairing) {
  if (repairing) return 'repair';
  if (engine?.mountedMachineId) return 'mounted';
  return 'stock';
}

export function engineStatusText(engine, hostCode, repairing) {
  if (repairing) return '維修中';
  if (engine?.mountedMachineId) return `已安裝於 ${hostCode || '—'}`;
  return '庫存中';
}

export function engineServiceInfo(engine) {
  const interval = Number(engine?.oilHours);
  if (!Number.isFinite(interval) || interval <= 0) return null;
  const current = Number(engine?.hours) || 0;
  const baseRaw = Number(engine?.lastServiceHours);
  const lastAt = Number.isFinite(baseRaw) && baseRaw >= 0 ? baseRaw : Math.floor(current / interval) * interval;
  const nextAt = lastAt + interval;
  const remaining = nextAt - current;
  const elapsed = Math.max(0, current - lastAt);
  const share = Math.max(0, Math.min(1, elapsed / interval));
  const warnThreshold = Math.min(50, Math.round(interval * 0.15));
  return {
    interval,
    lastAt,
    nextAt,
    remaining,
    share,
    overdue: remaining < 0,
    dueSoon: remaining >= 0 && remaining <= warnThreshold,
  };
}

export function canMount({ engine, machine, type, engines, repairing }) {
  if (!engine) return { ok: false, reason: '找不到這台引擎。' };
  if (repairing) return { ok: false, reason: '維修中的引擎不能安裝。' };
  if (engine.mountedMachineId) return { ok: false, reason: '這台引擎已經安裝在機械上。' };
  if (!machine) return { ok: false, reason: '請選擇要安裝的機械。' };
  if (!type?.mountsEngine) return { ok: false, reason: '這類機械不能安裝引擎。' };
  if ((engines || []).some((item) => item.id !== engine.id && item.mountedMachineId === machine.id)) {
    return { ok: false, reason: '這台機械已經安裝了引擎。' };
  }
  return { ok: true, reason: '' };
}

export const PM_TIERS = {
  A: {
    code: 'A',
    interval: 250,
    name: 'A 級日常保養（250h 小保）',
    short: 'A 級 · 250h 小保',
    summary: '基礎潤滑與機油濾清保養',
    checklist: ['更換引擎機油與機油格', '油水分離器放水清潔', '全機銷軸／軸承加注黃油', '檢查皮帶張力、電池電液及滲漏'],
  },
  B: {
    code: 'B',
    interval: 500,
    name: 'B 級中度保養（500h 中保）',
    short: 'B 級 · 500h 中保',
    summary: '含 A 級全部項目 ＋ 燃油／進氣系統保養',
    checklist: ['執行全部 A 級項目（機油／機油格／黃油）', '更換主／副柴油格（燃油濾芯）', '清潔或更換空氣濾芯外芯', '檢查液壓油位、冷卻液濃度及散熱排塵'],
  },
  C: {
    code: 'C',
    interval: 1000,
    name: 'C 級深度保養（1,000h 大保）',
    short: 'C 級 · 1,000h 大保',
    summary: '含 B 級全部項目 ＋ 液壓濾芯與齒輪箱換油',
    checklist: ['執行全部 B 級項目（機油／柴油格／風隔）', '更換液壓回油格及先導濾芯', '更換迴轉減速機與行走牙箱齒輪油', '更換空氣濾芯內外芯、檢查制動來令片與鋼絲繩'],
  },
  D: {
    code: 'D',
    interval: 2000,
    name: 'D 級全面檢修（2,000h 特保）',
    short: 'D 級 · 2,000h 特保',
    summary: '含 C 級全部項目 ＋ 全機油液更新與核心壓力校準',
    checklist: ['執行全部 C 級項目（全套濾芯／齒輪油）', '全面更換液壓油並清洗油箱吸油濾網', '更換水箱冷卻液並檢查節溫器', '校準引擎氣門間隙、主液壓泵壓力測試與結構焊縫檢查'],
  },
};

export function pmTierForMilestone(milestone) {
  const m = Number(milestone) || 250;
  if (m % 2000 === 0) return PM_TIERS.D;
  if (m % 1000 === 0) return PM_TIERS.C;
  if (m % 500 === 0) return PM_TIERS.B;
  return PM_TIERS.A;
}

export function machinePmInfo(machine) {
  if (!machine || machine.status === '停用') return null;
  const current = Number(machine.hours);
  if (!Number.isFinite(current) || current <= 0) return null;

  const step = 250;
  const hasExplicitLast = machine.lastServiceHours !== undefined && machine.lastServiceHours !== '' && Number.isFinite(Number(machine.lastServiceHours));
  const lastAt = hasExplicitLast ? Number(machine.lastServiceHours) : Math.floor(current / step) * step;
  const nextAt = (Math.floor(lastAt / step) + 1) * step;
  const remaining = nextAt - current;
  const elapsed = Math.max(0, current - lastAt);
  const share = Math.max(0, Math.min(1, elapsed / step));
  const tier = pmTierForMilestone(nextAt);
  const overdue = remaining <= 0;
  const dueSoon = !overdue && remaining <= 50;

  return {
    current,
    lastAt,
    nextAt,
    remaining,
    elapsed,
    share,
    tier,
    overdue,
    dueSoon,
    status: overdue ? 'overdue' : dueSoon ? 'due' : 'ok',
  };
}

export function trailStamp(date = new Date()) {
  const z = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${z(date.getMonth() + 1)}-${z(date.getDate())} ${z(date.getHours())}:${z(date.getMinutes())}`;
}
