/* ===========================
   HomeBoard — script.js
=========================== */

// ===========================
// 祝日データ（holidays-jp API）
// ===========================

let HOLIDAYS = {};

async function fetchHolidays(year) {
  try {
    const res = await fetch(`https://holidays-jp.github.io/api/v1/${year}/date.json`);
    const data = await res.json();
    Object.assign(HOLIDAYS, data);
  } catch (e) {
    console.warn('祝日データ取得失敗:', e);
  }
}

// ===========================
// ユーティリティ
// ===========================

function pad(n) {
  return String(n).padStart(2, '0');
}

// ===========================
// 時計（時・分を縦表示）
// ===========================

function updateClock() {
  const now = new Date();
  document.getElementById('clock-h').textContent = pad(now.getHours());
  document.getElementById('clock-m').textContent = pad(now.getMinutes());
  updateGarbage(now);
  updateForecastStates(now);
  const date = jstDateTime(now).slice(0, 10);
  if (weatherDate && weatherDate !== date) {
    updateWeather();
  }
  if (scheduleDate && scheduleDate !== date) {
    updateDate();
    buildSchedule();
  }
}

// ===========================
// 日付
// ===========================

const DAYS_JP = ['日','月','火','水','木','金','土'];

function updateDate() {
  const now = new Date();
  const m   = now.getMonth() + 1;
  const d   = now.getDate();
  const dow = DAYS_JP[now.getDay()];
  document.getElementById('date-display').textContent = `${m}月${d}日 (${dow})`;
}

// ===========================
// 今日のゴミ出し（市の公式収集カレンダー）
// ===========================

let garbageDate = '';

function updateGarbage(now = new Date()) {
  const month = `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
  const day = now.getDate();
  const date = `${month}-${pad(day)}`;
  if (date === garbageDate) return;
  garbageDate = date;

  const schedule = typeof GARBAGE_CALENDAR === 'undefined' ? undefined : GARBAGE_CALENDAR[month];
  const items = schedule
    ? Object.entries(schedule).filter(([, days]) => days.includes(day)).map(([name]) => name)
    : [];

  const display = document.getElementById('garbage-display');
  display.textContent = schedule ? (items.join('・') || '収集なし') : '日程未登録';
  display.classList.toggle('no-collection', items.length === 0);
}

// ===========================
// 予定（TimeTree プロキシ連携）
// proxy.py を起動した状態で使用する
// ===========================

// Vercel とローカル開発サーバーは同じ API パスを使用する。旧ローカルサーバーも利用可能。
const PROXY_URL = (location.protocol === 'file:' || ((location.hostname === 'localhost' || location.hostname === '127.0.0.1') && location.port !== '3001'))
  ? 'http://localhost:3001/events'
  : '/api/events';

let scheduleDate = '';
let scheduleEvents = [];
let scheduleRequest = 0;
let scheduleLoading = false;

function renderSchedule(events, message = '') {
  const today = jstDateTime().slice(0, 10);
  const firstDate = Date.parse(`${today}T00:00:00Z`);
  const dates = Array.from({ length: 7 }, (_, index) => new Date(firstDate + index * 86400000).toISOString().slice(0, 10));
  const rows = events.filter(event => dates.includes(event.date));

  for (const date of dates) {
    if (HOLIDAYS[date]) {
      rows.push({ date, time: '終日', title: HOLIDAYS[date], all_day: true });
    }
  }
  rows.sort((a, b) => a.date.localeCompare(b.date)
    || Number(b.all_day) - Number(a.all_day)
    || Number(b.time === '継続中') - Number(a.time === '継続中')
    || a.time.localeCompare(b.time));

  const list = document.getElementById('schedule-list');
  list.replaceChildren();
  for (const event of rows) {
    const date = new Date(`${event.date}T00:00:00Z`);
    const label = `${date.getUTCMonth() + 1}/${date.getUTCDate()} (${DAYS_JP[date.getUTCDay()]})`;
    const row = document.createElement('div');
    row.className = event.date === today ? 'schedule-row is-today' : 'schedule-row';
    row.setAttribute('role', 'listitem');

    for (const [className, value] of [
      ['schedule-date', label],
      ['schedule-marker', ''],
      ['schedule-time', event.time],
      ['schedule-title', event.title],
    ]) {
      const span = document.createElement('span');
      span.className = className;
      span.textContent = value;
      if (className === 'schedule-marker') span.setAttribute('aria-hidden', 'true');
      row.appendChild(span);
    }
    list.appendChild(row);
  }

  const status = document.getElementById('schedule-status');
  status.textContent = message || (rows.length ? '' : '今後7日間の予定はありません');
  status.hidden = !status.textContent;
}

async function buildSchedule() {
  const date = jstDateTime().slice(0, 10);
  if (scheduleLoading && scheduleDate === date) return;
  const request = ++scheduleRequest;
  scheduleLoading = true;
  if (scheduleDate !== date) {
    scheduleDate = date;
    scheduleEvents = [];
    renderSchedule(scheduleEvents, '予定を読み込み中');
  }

  try {
    const res = await fetch(PROXY_URL, { cache: 'no-store' });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = await res.json();
    if (request !== scheduleRequest || jstDateTime().slice(0, 10) !== date) return;
    if (data.date !== date || !Array.isArray(data.events)) throw new Error('7日間の予定データがありません');
    scheduleEvents = data.events;
    renderSchedule(scheduleEvents);
  } catch (e) {
    console.warn('TimeTree プロキシ未接続:', e);
    if (request === scheduleRequest && jstDateTime().slice(0, 10) === date) {
      renderSchedule(scheduleEvents, '予定を取得できません');
    }
  } finally {
    if (request === scheduleRequest) scheduleLoading = false;
  }
}

// ===========================
// 天気（Open-Meteo・東大和市の地点別予報）
// ===========================

// 東大和市役所付近。端末の位置情報許可は不要。
const WEATHER_LOCATION = { latitude: 35.7453, longitude: 139.4267 };
const WMO_WEATHER = {
  0:  { label: '快晴', icon: '☀︎' },
  1:  { label: '晴れ', icon: '☀︎' },
  2:  { label: '晴れ時々曇り', icon: '⛅︎' },
  3:  { label: '曇り', icon: '☁︎' },
  45: { label: '霧', icon: '☁︎' },
  48: { label: '霧', icon: '☁︎' },
  51: { label: '小雨', icon: '☂︎' },
  53: { label: '小雨', icon: '☂︎' },
  55: { label: '小雨', icon: '☂︎' },
  56: { label: '凍る霧雨', icon: '☂︎' },
  57: { label: '凍る霧雨', icon: '☂︎' },
  61: { label: '雨', icon: '☂︎' },
  63: { label: '雨', icon: '☂︎' },
  65: { label: '大雨', icon: '☂︎' },
  66: { label: '凍る雨', icon: '☂︎' },
  67: { label: '凍る雨', icon: '☂︎' },
  71: { label: '雪', icon: '❄︎' },
  73: { label: '雪', icon: '❄︎' },
  75: { label: '大雪', icon: '❄︎' },
  77: { label: '霰', icon: '❄︎' },
  80: { label: 'にわか雨', icon: '☂︎' },
  81: { label: 'にわか雨', icon: '☂︎' },
  82: { label: '激しいにわか雨', icon: '☂︎' },
  85: { label: 'にわか雪', icon: '❄︎' },
  86: { label: 'にわか雪', icon: '❄︎' },
  95: { label: '雷雨', icon: '⚡︎' },
  96: { label: '雷雨（雹）', icon: '⚡︎' },
  99: { label: '雷雨（雹）', icon: '⚡︎' },
};

let weatherDate = '';

function jstDateTime(now = new Date()) {
  // 日本標準時の日付・時間に揃える。
  return new Date(now.getTime() + 9 * 60 * 60 * 1000).toISOString();
}

function forecastPeriods(hourly, date) {
  return Array.from({ length: 8 }, (_, index) => {
    const hour = index * 3;
    const indexes = [0, 1, 2].map(offset => hourly.time.indexOf(`${date}T${pad(hour + offset)}:00`));
    const codes = indexes.map(i => hourly.weather_code[i]).filter(code => Number.isInteger(code) && WMO_WEATHER[code]);
    const probabilities = indexes.map(i => hourly.precipitation_probability[i]).filter(Number.isFinite);
    return {
      date,
      hour,
      codes,
      // 3時間内に雨・雪等が予想されていればアイコンに反映する。
      weather: codes.length ? WMO_WEATHER[Math.max(...codes)] : null,
      probability: probabilities.length ? Math.max(...probabilities) : null,
      temperature: hourly.temperature_2m?.[indexes[0]],
    };
  });
}

function summarizeWeather(codes, fallback) {
  if (!codes.length) return fallback;

  const sunny = codes.filter(code => code <= 2).length;
  const cloudy = codes.filter(code => code >= 3 && code < 51).length;
  const wet = codes.filter(code => code >= 51);

  if (wet.length) {
    const severe = WMO_WEATHER[Math.max(...wet)];
    if (wet.length >= Math.max(sunny, cloudy)) return severe;
    const primary = sunny >= cloudy ? '晴れ' : '曇り';
    const wetLabel = severe.icon === '❄︎' ? '雪' : severe.icon === '⚡︎' ? '雷雨' : '雨';
    return { icon: severe.icon, label: `${primary}・${wetLabel}` };
  }

  if (sunny && (cloudy || codes.includes(2))) {
    return { icon: '⛅︎', label: sunny >= cloudy ? '晴れ時々曇り' : '曇り時々晴れ' };
  }

  // 晴天・曇天のみの日は、最も長く続く天気を表示する。
  const counts = new Map();
  for (const code of codes) counts.set(code, (counts.get(code) || 0) + 1);
  const [mostCommon] = [...counts].sort((a, b) => b[1] - a[1])[0];
  return WMO_WEATHER[mostCommon];
}

function formatTemperature(value) {
  return Number.isFinite(value) ? `${Math.round(value)}°` : '--°';
}

function forecastSlotState(date, hour, now) {
  const start = Date.parse(`${date}T${pad(hour)}:00:00+09:00`);
  const end = start + 3 * 60 * 60 * 1000;
  const current = now.getTime();

  if (current >= end) return 'past';
  if (current >= start) return 'current';
  return 'future';
}

function updateForecastStates(now = new Date()) {
  for (const slot of document.querySelectorAll('.forecast-slot[data-forecast-date]')) {
    const state = forecastSlotState(slot.dataset.forecastDate, Number(slot.dataset.forecastHour), now);
    if (slot.dataset.state === state) continue;

    slot.dataset.state = state;
    if (state === 'current') {
      slot.setAttribute('aria-current', 'time');
    } else {
      slot.removeAttribute('aria-current');
    }
  }
}

function renderWeatherTimeline(periods = []) {
  const timeline = document.getElementById('weather-timeline');
  timeline.replaceChildren();

  for (let index = 2; index < 8; index++) {
    const hour = index * 3;
    const period = periods[index];
    const weather = period?.weather ?? { icon: '--', label: '不明' };
    const probability = Number.isFinite(period?.probability) ? `${period.probability}%` : '--';
    const temperature = formatTemperature(period?.temperature);
    const slot = document.createElement('div');
    slot.className = 'forecast-slot';
    if (period?.date) {
      slot.dataset.forecastDate = period.date;
      slot.dataset.forecastHour = String(hour);
    }
    slot.setAttribute('role', 'listitem');
    slot.title = `${hour}〜${hour + 3}時 ${weather.label}、${hour}時の気温${temperature}、降水確率最大${probability}`;
    slot.setAttribute('aria-label', slot.title);

    for (const [className, value] of [
      ['forecast-time', `${hour}時`],
      ['forecast-icon', weather.icon],
      ['forecast-temperature', temperature],
      ['forecast-precip', probability],
    ]) {
      const span = document.createElement('span');
      span.className = className;
      span.textContent = value;
      slot.appendChild(span);
    }
    timeline.appendChild(slot);
  }
  updateForecastStates();
}

function displayWeather(weather, precip, max, min) {
  document.getElementById('weather-icon').textContent = weather.icon;
  document.getElementById('weather-label').textContent = weather.label;
  document.getElementById('weather-precip').textContent = precip;
  document.getElementById('weather-max').textContent = `↑${formatTemperature(max)}`;
  document.getElementById('weather-min').textContent = `↓${formatTemperature(min)}`;
}

async function updateWeather() {
  const timestamp = jstDateTime();
  const date = timestamp.slice(0, 10);

  if (weatherDate !== date) {
    weatherDate = date;
    displayWeather({ icon: '--', label: '--' }, '--', null, null);
    renderWeatherTimeline();
  }

  try {
    const { latitude, longitude } = WEATHER_LOCATION;
    const url = 'https://api.open-meteo.com/v1/forecast'
      + `?latitude=${latitude}&longitude=${longitude}`
      + '&daily=weather_code,temperature_2m_max,temperature_2m_min'
      + '&hourly=weather_code,precipitation_probability,temperature_2m'
      + '&timezone=Asia%2FTokyo&forecast_days=1&models=best_match';
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    // 日付が変わってから到着した前日のレスポンスは表示しない。
    const currentTime = jstDateTime();
    if (currentTime.slice(0, 10) !== date) return;
    const today = data.daily.time.indexOf(date);
    if (today === -1) throw new Error('今日の天気予報がありません');

    const periods = forecastPeriods(data.hourly, date);
    const fallback = WMO_WEATHER[data.daily.weather_code[today]] ?? { label: '不明', icon: '？' };
    const weather = summarizeWeather(periods.flatMap(period => period.codes), fallback);
    const probabilities = periods.map(period => period.probability).filter(Number.isFinite);
    const precip = probabilities.length ? `${Math.max(...probabilities)}%` : '--';
    displayWeather(weather, precip, data.daily.temperature_2m_max[today], data.daily.temperature_2m_min[today]);
    renderWeatherTimeline(periods);
  } catch (e) {
    console.warn('天気データ取得失敗:', e);
  }
}

// ===========================
// 初期化 & 定期更新
// ===========================

async function init() {
  const now = new Date();
  const y   = now.getFullYear();

  updateGarbage(now);
  renderWeatherTimeline();

  await fetchHolidays(y);
  await fetchHolidays(y + 1);

  updateClock();
  updateDate();
  await buildSchedule();
  await updateWeather();

  // 1秒ごとに時計更新（秒は非表示だが正確な分変わりのため）
  setInterval(updateClock, 1000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) updateForecastStates();
  });

  // 毎時0分に祝日を更新（予定は30分間隔と日付変更時に更新）
  setInterval(() => {
    const t = new Date();
    if (t.getMinutes() === 0) {
      updateDate();
      fetchHolidays(t.getFullYear());
      fetchHolidays(t.getFullYear() + 1);
    }
  }, 60 * 1000);

  // 30分ごとに天気・予定を更新
  setInterval(updateWeather, 30 * 60 * 1000);
  setInterval(buildSchedule, 30 * 60 * 1000);
}

init();
