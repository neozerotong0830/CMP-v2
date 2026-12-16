import { esc } from './format.js';

const HKO = 'https://data.weather.gov.hk/weatherAPI/opendata/weather.php';
const CACHE_KEY = 'ckw-hko-cache-v1';
const TTL_MS = 15 * 60 * 1000; // 15 minutes

function readCached(allowStale = false) {
  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const entry = JSON.parse(raw);
    if (!entry?.data || !entry?.ts) return null;
    if (!allowStale && Date.now() - entry.ts > TTL_MS) return null;
    return entry.data;
  } catch {
    return null;
  }
}

function writeCached(data) {
  try {
    sessionStorage.setItem(CACHE_KEY, JSON.stringify({ ts: Date.now(), data }));
  } catch {
    /* ignore quota errors */
  }
}

export function mountWeather(root) {
  const box = root.querySelector('[data-weather]');
  const live = root.querySelector('[data-live-warn]');
  if (!box) return;
  const cached = readCached(false);
  if (cached) {
    paintWeather(box, live, cached);
    return;
  }
  const token = {};
  box._wx = token;
  loadForecast()
    .then((data) => {
      writeCached(data);
      if (box._wx !== token || !box.isConnected) return;
      paintWeather(box, live, data);
    })
    .catch(() => {
      if (box._wx !== token || !box.isConnected) return;
      const stale = readCached(true);
      if (stale) {
        paintWeather(box, live, stale);
        return;
      }
      const slot = box.querySelector('[data-wx]');
      if (slot) slot.innerHTML = '<p class="ef-empty">暫時讀不到香港天文台的預報。重新整理後可以再試。</p>';
    });
}

function paintWeather(box, live, data) {
  const slot = box.querySelector('[data-wx]');
  if (slot) slot.innerHTML = forecastHtml(data);
  if (live && live.isConnected) live.innerHTML = warningHtml(data.warnings);
}

async function loadForecast() {
  const [now, forecast, warnings] = await Promise.all([
    read('rhrread'),
    read('fnd'),
    read('warnsum'),
  ]);
  const temp = now.temperature?.data?.find((item) => item.place === '香港天文台') || now.temperature?.data?.[0];
  const humidity = now.humidity?.data?.[0];
  const days = (forecast.weatherForecast || []).slice(0, 5).map((day) => ({
    date: `${day.forecastDate.slice(4, 6)}.${day.forecastDate.slice(6, 8)}`,
    week: String(day.week || '').replace('星期', '周'),
    weather: day.forecastWeather,
    max: Number(day.forecastMaxtemp?.value),
    min: Number(day.forecastMintemp?.value),
  }));
  const active = Object.values(warnings || {}).filter(
    (item) => item && item.name && item.actionCode && item.actionCode !== 'CANCEL',
  );
  return {
    place: temp?.place || '香港天文台',
    temp: temp?.value,
    humidity: humidity?.value,
    days,
    warnings: active,
  };
}

function read(type) {
  return fetch(`${HKO}?dataType=${type}&lang=tc`).then((response) => {
    if (!response.ok) throw new Error(String(response.status));
    return response.json();
  });
}

function forecastHtml(data) {
  if (!data.days.length && data.temp == null) {
    return '<p class="ef-empty">香港天文台暫時沒有可顯示的預報。</p>';
  }
  const todayWx = data.days[0];
  const mins = data.days.map((d) => d.min).filter(Number.isFinite);
  const maxs = data.days.map((d) => d.max).filter(Number.isFinite);
  const lo = mins.length ? Math.min(...mins) - 1 : 10;
  const hi = maxs.length ? Math.max(...maxs) + 1 : 35;
  const span = Math.max(1, hi - lo);

  const days = data.days
    .map((day) => {
      const hasRange = Number.isFinite(day.min) && Number.isFinite(day.max);
      const left = hasRange ? (((day.min - lo) / span) * 100).toFixed(1) : '0';
      const width = hasRange ? Math.max(8, ((day.max - day.min) / span) * 100).toFixed(1) : '0';
      return `<li class="wx-row">
        <span class="ef-field">${esc(day.date)} ${esc(day.week)}</span>
        <span class="wx-bar" aria-hidden="true"><i style="left:${left}%;width:${width}%"></i></span>
        <span class="ef-field wx-range">${hasRange ? `${esc(day.min)}–${esc(day.max)}°C` : '—'}</span>
      </li>`;
    })
    .join('');

  return `<div class="wx-head">
      <p class="wx-now" data-fx-load>${data.temp == null ? '—' : esc(data.temp)}<span>°C</span></p>
      <div class="wx-meta">
        <span class="ef-tag">HKO · LIVE</span>
        <p class="ef-field">${esc(data.place)}${data.humidity == null ? '' : ` │ 濕度 ${esc(data.humidity)}%`}</p>
      </div>
    </div>
    ${todayWx ? `<p class="wx-text">${esc(todayWx.weather)}</p>` : ''}
    ${days ? `<ul class="ef-ledger wx-ledger">${days}</ul>` : ''}`;
}

function warningHtml(warnings) {
  return (warnings || []).map((item) => `<p class="ef-notice" data-flag="天文台警告">${esc(item.name)}現正生效。</p>`).join('');
}
