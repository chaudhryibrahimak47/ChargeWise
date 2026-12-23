/* Pure calculations and formatting shared by every page.
   Nothing here touches the DOM, so tests/ui_logic.cjs can run this file in Node. */
const HOUR = 3600000,
  ZONE = 'America/Los_Angeles',
  DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
  DAYS_LONG = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
  MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const sum = a => a.reduce((t, v) => t + v, 0),
  mean = a => a.length ? sum(a) / a.length : NaN,
  clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v)),
  range = n => Array.from({ length: n }, (_, i) => i),
  ok = Number.isFinite;

/* ---------- Formatting ---------- */
const fmt = (n, d = 1) => ok(n) ? n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) : '—',
  pct = (n, d = 1) => ok(n) ? fmt(n * 100, d) + '%' : '—',
  money = (n, d = 2) => ok(n) ? '$' + fmt(n, d) : '—';

function signed(n, d = 1, prefix = '') {
  if (!ok(n)) return '—';
  const v = +n.toFixed(d);
  return (v > 0 ? '+' : v < 0 ? '−' : '') + prefix + fmt(Math.abs(v), d);
}
// "60 kW" and "51.5 kW": one decimal only when it carries information.
const trim = (n, d = 1) => ok(n) ? fmt(n, Math.abs(n - Math.round(n)) < .5 * 10 ** -d ? 0 : d) : '—';
const plural = (n, one, many = one + 's') => fmt(n, 0) + ' ' + (n === 1 ? one : many);
const hourName = h => ((h + 11) % 12 + 1) + (h % 24 < 12 ? ' AM' : ' PM');
const modelName = m => m === 'Weekly naive' ? 'Weekly naïve' : m === 'Daily naive' ? 'Daily naïve' : m === 'Weekly naive reservation' ? 'Weekly naïve reservation' : m;
const shortModel = m => m.startsWith('SARIMA') ? 'SARIMA' : m === 'XGBoost direct' ? 'XGBoost' : modelName(m);
// The same name inside a sentence. Only the plain words lose their capital.
const midModel = m => shortModel(m).replace(/^(Weekly|Daily) na/, s => s.toLowerCase());

/* ---------- Local calendar time ---------- */
const zoneFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: ZONE, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit'
});
const hourCache = new Map();

// Local parts of an instant. Offsets are whole hours here, so one entry per hour is enough.
function local(ms) {
  const key = Math.floor(ms / HOUR);
  let v = hourCache.get(key);
  if (!v) {
    const p = {};
    for (const { type, value } of zoneFormat.formatToParts(key * HOUR)) p[type] = value;
    const date = p.year + '-' + p.month + '-' + p.day;
    v = { date, month: date.slice(0, 7), hour: +p.hour, dow: weekdayOf(date) };
    hourCache.set(key, v);
  }
  return v;
}
function weekdayOf(date) {
  return (new Date(date + 'T12:00Z').getUTCDay() + 6) % 7;
}
function addDays(date, n) {
  return new Date(Date.parse(date + 'T12:00Z') + n * 24 * HOUR).toISOString().slice(0, 10);
}
function addMonths(month, n) {
  const at = +month.slice(0, 4) * 12 + +month.slice(5, 7) - 1 + n;
  return Math.floor(at / 12) + '-' + String(at % 12 + 1).padStart(2, '0');
}
// Epoch of local midnight. Pacific time is UTC−8, or UTC−7 in summer.
function midnight(date) {
  for (const offset of [7, 8]) {
    const ms = Date.parse(date + 'T00:00Z') + offset * HOUR, at = local(ms);
    if (at.date === date && at.hour === 0) return ms;
  }
  return NaN;
}
const zoneName = ms => { const at = local(ms); return (Date.parse(at.date + 'T00:00Z') + at.hour * HOUR - Math.floor(ms / HOUR) * HOUR) / HOUR === -7 ? 'PDT' : 'PST'; };
function timeName(ms) {
  const minute = Math.floor(ms / 60000) % 60, h = local(ms).hour;
  return ((h + 11) % 12 + 1) + (minute ? ':' + String(minute).padStart(2, '0') : '') + (h < 12 ? ' AM' : ' PM');
}
const shortDate = date => MONTHS[+date.slice(5, 7) - 1] + ' ' + +date.slice(8, 10),
  fullDate = date => shortDate(date) + ', ' + date.slice(0, 4),
  weekdayDate = date => DAYS[weekdayOf(date)] + ', ' + shortDate(date),
  monthName = (month, long = false) => (long ? MONTHS_LONG : MONTHS)[+month.slice(5, 7) - 1] + ' ' + month.slice(0, 4),
  momentName = ms => shortDate(local(ms).date) + ', ' + timeName(ms);

function prepareHours(hourly) {
  return hourly.map(r => {
    const ms = Date.parse(r.timestamp);
    return { ms, energy: r.energy_kwh, arrivals: r.arrival_count, ...local(ms) };
  });
}

/* ---------- Calendar totals ----------
   Mirrors chargewise.periods.period_summary: half-open interval, Monday weeks, local calendar days.
   Missing hours lower the coverage; they are never counted as zero. */
function periodSummary(hours, start, end, unit) {
  if (!(start < end)) return [];
  const first = hours[0].ms, groups = new Map();
  for (let ms = start; ms < end; ms += HOUR) {
    const at = local(ms),
      key = unit === 'Hourly' ? ms : unit === 'Daily' ? at.date : unit === 'Weekly' ? addDays(at.date, -at.dow) : at.month;
    let g = groups.get(key);
    if (!g) groups.set(key, g = { expected: 0, valid: 0, energy: null });
    const value = hours[(ms - first) / HOUR]?.energy;
    g.expected++;
    if (ok(value)) {
      g.valid++;
      g.energy = (g.energy ?? 0) + value;
    }
  }
  return [...groups].map(([key, g]) => {
    const left = unit === 'Hourly' ? key : midnight(unit === 'Monthly' ? key + '-01' : key),
      right = unit === 'Hourly' ? key + HOUR : midnight(unit === 'Daily' ? addDays(key, 1) : unit === 'Weekly' ? addDays(key, 7) : addMonths(key, 1) + '-01'),
      full = Math.round((right - left) / HOUR);
    return {
      label: String(key), start: Math.max(start, left), end: Math.min(end, right), expected: g.expected, full_hours: full,
      valid: g.valid, energy: g.energy, coverage: g.valid / g.expected, partial: g.expected !== full
    };
  });
}
// How complete a bucket is, in words. "Clipped" means the selection cuts through the week or month.
function bucketState(b) {
  if (!b.valid) return 'No data';
  if (b.partial) return b.valid === b.expected ? 'Clipped by the selection' : 'Clipped, with gaps';
  return b.valid === b.expected ? 'Complete' : 'Some hours missing';
}

/* ---------- Repetition ---------- */
function heatCells(hours) {
  const cells = range(7).map(() => range(24).map(() => ({ n: 0, total: 0, min: Infinity, max: -Infinity })));
  for (const r of hours) {
    if (!ok(r.energy)) continue;
    const c = cells[r.dow][r.hour];
    c.n++;
    c.total += r.energy;
    c.min = Math.min(c.min, r.energy);
    c.max = Math.max(c.max, r.energy);
  }
  return cells.map((row, dow) => row.map((c, hour) => ({ ...c, dow, hour, mean: c.n ? c.total / c.n : null })));
}
const busiestCell = cells => cells.flat().filter(c => c.n).reduce((a, b) => !a || b.mean > a.mean ? b : a, null);
function hourProfile(hours, keep) {
  const total = Array(24).fill(0), n = Array(24).fill(0);
  for (const r of hours)
    if (ok(r.energy) && keep(r)) {
      total[r.hour] += r.energy;
      n[r.hour]++;
    }
  return total.map((t, h) => n[h] ? t / n[h] : null);
}
const peakIndex = values => values.reduce((best, v, i) => ok(v) && (best < 0 || v > values[best]) ? i : best, -1);

// Pearson correlation between the series and itself `lag` steps earlier, using only pairs that were both measured.
function lagCorrelation(values, lag) {
  let n = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
  for (let i = lag; i < values.length; i++) {
    const a = values[i - lag], b = values[i];
    if (!ok(a) || !ok(b)) continue;
    n++; sa += a; sb += b; saa += a * a; sbb += b * b; sab += a * b;
  }
  const va = n * saa - sa * sa, vb = n * sbb - sb * sb;
  return n > 2 && va > 0 && vb > 0 ? (n * sab - sa * sb) / Math.sqrt(va * vb) : null;
}
function spread(values) {
  const v = values.filter(ok), m = mean(v);
  return v.length ? Math.sqrt(mean(v.map(x => (x - m) ** 2))) : NaN;
}

/* ---------- One forecast day ---------- */
function forecastDay(day, model) {
  const rows = day.forecast[model],
    peak = peakIndex(rows.map(r => r.forecast)),
    seen = rows.filter(r => ok(r.actual)),
    measuredPeak = peakIndex(rows.map(r => r.actual));
  return {
    rows, peak, peakKw: rows[peak].forecast, peakMs: day.start + peak * HOUR,
    energy: sum(rows.map(r => r.forecast)),
    measured: seen.length, measuredPeak: measuredPeak < 0 ? null : measuredPeak,
    mae: mean(seen.map(r => Math.abs(r.forecast - r.actual))),
    bias: mean(seen.map(r => r.forecast - r.actual))
  };
}
function historyBefore(hours, start, n) {
  const at = Math.round((start - hours[0].ms) / HOUR);
  return range(n).map(i => ({ x: i - n, y: hours[at + i - n]?.energy ?? null }));
}

/* ---------- Charging outcomes ---------- */
function outcome(base, other) {
  const peak = other.peak_kw - base.peak_kw;
  return {
    peak, reduction: base.peak_kw ? -100 * peak / base.peak_kw : null,
    energy: other.energy_served_window - base.energy_served_window,
    cost: other.cost - base.cost, unmet: other.unmet_kwh - base.unmet_kwh, served: other.fully_served - base.fully_served
  };
}
const guidedName = policy => policy === 'Forecast guided' ? 'Forecast-guided charging' : modelName(policy);
// Nothing was charged under either rule, for example because no session was recorded.
const idleDay = (base, other) => base.energy_served_window < .005 && other.energy_served_window < .005;
function peakSentence(base, other, policy) {
  if (idleDay(base, other)) return 'No energy was charged.';
  const change = outcome(base, other).peak;
  if (Math.abs(change) < .05) return 'Both schedules peaked at ' + trim(other.peak_kw) + ' kW.';
  return guidedName(policy) + ' peaked ' + fmt(Math.abs(change)) + ' kW ' + (change < 0 ? 'lower' : 'higher') + '.';
}
function tradeoffSentence(base, other, policy) {
  if (idleDay(base, other)) return 'There was nothing to schedule.';
  const d = outcome(base, other), same = Math.abs(d.energy) < .05, flat = Math.abs(d.cost) < .005,
    energy = same ? 'the same energy' : fmt(Math.abs(d.energy), Math.abs(d.energy) >= 1 ? 0 : 1) + ' kWh ' + (d.energy > 0 ? 'more' : 'less'),
    cost = flat ? 'cost the same' : 'cost ' + money(Math.abs(d.cost)) + (d.cost > 0 ? ' more' : ' less');
  return guidedName(policy) + ' delivered ' + energy + ' and ' + cost + '.';
}

// What one day teaches about a rule, compared with charging on arrival.
function daySentence(base, other, policy, whole, days) {
  const d = outcome(base, other), more = d.energy > .5, less = d.energy < -.5, dear = d.cost > .005, cheap = d.cost < -.005;
  if (!more && !less && !dear && !cheap) return 'Both rules ended the day with the same result.';
  if (more && dear) return 'More energy costs more, so neither rule is better on both counts.';
  if (less && cheap) return 'The lower bill comes with less energy.';
  if (more || cheap) return 'Waiting paid off that day' + (whole && whole.energy < 0 && whole.cost > 0 ? ', but not over all ' + days + ' days.' : '.');
  return /guided|aware/.test(policy) ? 'A better forecast did not make a better schedule that day.' : 'Waiting did not pay off that day.';
}

/* ---------- Drawing helpers ---------- */
function niceTicks(lo, hi, count = 5) {
  if (!(hi > lo)) return [lo];
  const raw = (hi - lo) / count, power = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].find(s => s * power >= raw - 1e-12) * power, out = [];
  for (let i = Math.ceil(lo / step - 1e-9); i * step <= hi + step * 1e-6; i++) out.push(+(i * step).toFixed(10));
  return out;
}
// Split points at missing values so a gap is never bridged by a line.
function segments(points) {
  const out = [];
  let run = null;
  for (const p of points) {
    if (ok(p.y)) (run ??= (out.push([]), out.at(-1))).push(p);
    else run = null;
  }
  return out;
}
// Monotone cubic (Fritsch–Carlson): smooth, but it never overshoots a real value.
function smoothPath(points, X, Y, key = 'y') {
  const n = points.length, x = points.map(p => X(p.x)), y = points.map(p => Y(p[key]));
  if (n < 3) return x.map((v, i) => (i ? 'L' : 'M') + v.toFixed(1) + ',' + y[i].toFixed(1)).join('');
  const slope = [], m = [];
  for (let i = 0; i < n - 1; i++) slope.push((y[i + 1] - y[i]) / (x[i + 1] - x[i]));
  m[0] = slope[0];
  m[n - 1] = slope[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = slope[i - 1] * slope[i] <= 0 ? 0 : 2 / (1 / slope[i - 1] + 1 / slope[i]);
  let d = 'M' + x[0].toFixed(1) + ',' + y[0].toFixed(1);
  for (let i = 0; i < n - 1; i++) {
    const h = (x[i + 1] - x[i]) / 3;
    d += 'C' + (x[i] + h).toFixed(1) + ',' + (y[i] + m[i] * h).toFixed(1) + ' ' + (x[i + 1] - h).toFixed(1) + ',' + (y[i + 1] - m[i + 1] * h).toFixed(1) + ' ' + x[i + 1].toFixed(1) + ',' + y[i + 1].toFixed(1);
  }
  return d;
}
const straightPath = (points, X, Y, key = 'y') => points.map((p, i) => (i ? 'L' : 'M') + X(p.x).toFixed(1) + ',' + Y(p[key]).toFixed(1)).join('');
// Keep the first, lowest, highest and last point of every pixel column so spikes survive.
function thin(points, columns) {
  if (points.length <= columns * 4) return points;
  const lo = points[0].x, width = (points.at(-1).x - lo) / columns || 1, out = [];
  let bucket = [], at = 0;
  const flush = () => {
    if (!bucket.length) return;
    let a = 0, b = 0;
    bucket.forEach((p, i) => { if (p.y < bucket[a].y) a = i; if (p.y > bucket[b].y) b = i; });
    for (const i of [...new Set([0, a, b, bucket.length - 1])].sort((p, q) => p - q)) out.push(bucket[i]);
    bucket = [];
  };
  for (const p of points) {
    const c = Math.floor((p.x - lo) / width);
    if (c !== at) { flush(); at = c; }
    bucket.push(p);
  }
  flush();
  return out;
}
