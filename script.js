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

function holidayKey(y, m, d) {
  return `${y}-${pad(m)}-${pad(d)}`;
}

// ===========================
// 時計（時・分を縦表示）
// ===========================

function updateClock() {
  const now = new Date();
  document.getElementById('clock-h').textContent = pad(now.getHours());
  document.getElementById('clock-m').textContent = pad(now.getMinutes());
  updateGarbage(now);
  if (weatherDate && weatherDate !== weatherDateTime(now).slice(0, 10)) {
    updateWeather();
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
// カレンダー
// ===========================

const MONTHS_JP = ['1月','2月','3月','4月','5月','6月',
                   '7月','8月','9月','10月','11月','12月'];

function buildCalendar() {
  const now    = new Date();
  const y      = now.getFullYear();
  const mo     = now.getMonth();
  const today  = now.getDate();

  document.getElementById('cal-year-month').textContent = `${y}年 ${MONTHS_JP[mo]}`;

  const grid = document.getElementById('cal-grid');
  grid.innerHTML = '';

  DAYS_JP.forEach(d => {
    const el = document.createElement('div');
    el.className = 'dow';
    el.textContent = d;
    grid.appendChild(el);
  });

  const firstDow    = new Date(y, mo, 1).getDay();
  const daysInMonth = new Date(y, mo + 1, 0).getDate();
  const prevLastDay = new Date(y, mo, 0).getDate();

  for (let i = 0; i < 42; i++) {
    const el  = document.createElement('div');
    const dow = i % 7;

    if (i < firstDow) {
      const d      = prevLastDay - firstDow + 1 + i;
      const prevY  = mo === 0 ? y - 1 : y;
      const prevMo = mo === 0 ? 12 : mo;
      const key       = holidayKey(prevY, prevMo, d);
      const isHoliday = !!HOLIDAYS[key];
      const isWeekend = dow === 0 || dow === 6;
      const classes   = ['day', 'other-month'];
      if (isHoliday)      classes.push('holiday');
      else if (isWeekend) classes.push('weekend');
      el.className   = classes.join(' ');
      el.textContent = d;
    } else if (i < firstDow + daysInMonth) {
      const d         = i - firstDow + 1;
      const key       = holidayKey(y, mo + 1, d);
      const isHoliday = !!HOLIDAYS[key];
      const isWeekend = dow === 0 || dow === 6;
      const isToday   = d === today;
      const classes = ['day'];
      if (isToday)        classes.push('today');
      if (isHoliday)      classes.push('holiday');
      else if (isWeekend) classes.push('weekend');
      el.className   = classes.join(' ');
      el.textContent = d;
    } else {
      const d      = i - firstDow - daysInMonth + 1;
      const nextY  = mo === 11 ? y + 1 : y;
      const nextMo = mo === 11 ? 1 : mo + 2;
      const key       = holidayKey(nextY, nextMo, d);
      const isHoliday = !!HOLIDAYS[key];
      const isWeekend = dow === 0 || dow === 6;
      const classes   = ['day', 'other-month'];
      if (isHoliday)      classes.push('holiday');
      else if (isWeekend) classes.push('weekend');
      el.className   = classes.join(' ');
      el.textContent = d;
    }

    grid.appendChild(el);
  }

  buildHolidayList();
}

// ===========================
// 今月の祝日リスト
// ===========================

function buildHolidayList() {
  const now      = new Date();
  const y        = now.getFullYear();
  const mo       = now.getMonth() + 1;
  const monthStr = `${y}-${pad(mo)}`;

  const list = document.getElementById('cal-holiday-list');
  list.innerHTML = '';

  const entries = Object.entries(HOLIDAYS)
    .filter(([key]) => key.startsWith(monthStr))
    .sort(([a], [b]) => a.localeCompare(b));

  entries.forEach(([key, name]) => {
    const d  = parseInt(key.split('-')[2]);
    const el = document.createElement('span');
    el.className   = 'holiday-chip';
    el.textContent = `${d}日 ${name}`;
    list.appendChild(el);
  });
}

// ===========================
// 予定（TimeTree プロキシ連携）
// proxy.py を起動した状態で使用する
// ===========================

// Vercel とローカル開発サーバーは同じ API パスを使用する。旧ローカルサーバーも利用可能。
const PROXY_URL = (location.protocol === 'file:' || ((location.hostname === 'localhost' || location.hostname === '127.0.0.1') && location.port !== '3001'))
  ? 'http://localhost:3001/events'
  : '/api/events';

function renderSchedule(allday, timed) {
  const now = new Date();
  const key = holidayKey(now.getFullYear(), now.getMonth() + 1, now.getDate());

  const alldayList = document.getElementById('allday-list');
  alldayList.innerHTML = '';

  if (HOLIDAYS[key]) {
    const el = document.createElement('div');
    el.className   = 'allday-item';
    el.textContent = HOLIDAYS[key];
    alldayList.appendChild(el);
  }

  allday.forEach(text => {
    const el = document.createElement('div');
    el.className   = 'allday-item';
    el.textContent = text;
    alldayList.appendChild(el);
  });

  const timedList = document.getElementById('timed-list');
  timedList.innerHTML = '';
  timed.forEach(item => {
    const el = document.createElement('div');
    el.className = 'timed-item';
    el.innerHTML = `<span class="timed-time">${item.time}</span><span class="timed-title">${item.title}</span>`;
    timedList.appendChild(el);
  });
}

async function buildSchedule() {
  renderSchedule([], []);  // 祝日のみ即時表示
  try {
    const res = await fetch(PROXY_URL);
    if (!res.ok) {
      console.warn('TimeTree API エラー:', res.status, await res.text());
      return;
    }
    const data = await res.json();
    renderSchedule(data.allday || [], data.timed || []);
  } catch (e) {
    console.warn('TimeTree プロキシ未接続:', e);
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

function weatherDateTime(now = new Date()) {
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
}

function displayWeather(weather, precip, max, min) {
  document.getElementById('weather-icon').textContent = weather.icon;
  document.getElementById('weather-label').textContent = weather.label;
  document.getElementById('weather-precip').textContent = precip;
  document.getElementById('weather-max').textContent = `↑${formatTemperature(max)}`;
  document.getElementById('weather-min').textContent = `↓${formatTemperature(min)}`;
}

async function updateWeather() {
  const timestamp = weatherDateTime();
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
    const currentTime = weatherDateTime();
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
  buildCalendar();
  await buildSchedule();
  await updateWeather();

  // 1秒ごとに時計更新（秒は非表示だが正確な分変わりのため）
  setInterval(updateClock, 1000);

  // 毎時0分にカレンダー・日付・予定を再構築（日付またぎ対応）
  setInterval(() => {
    const t = new Date();
    if (t.getMinutes() === 0) {
      updateDate();
      fetchHolidays(t.getFullYear()).then(buildCalendar);
      buildSchedule();
    }
  }, 60 * 1000);

  // 30分ごとに天気・予定を更新
  setInterval(updateWeather, 30 * 60 * 1000);
  setInterval(buildSchedule, 30 * 60 * 1000);
}

init();
