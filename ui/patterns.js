/* Demand Patterns: the measured year, the repeating week, and what the repetition is made of. */
Object.assign(ui, { unit: 'Daily', days: null, cover: 0, whole: false, cell: null, focusDate: null, scope: 'year', shift: 168, span: 14 });
const UNITS = ['Hourly', 'Daily', 'Weekly', 'Monthly'];
const PART_COLORS = [COLOR.observed, '#7a8f98', COLOR.forecast, COLOR.blue, COLOR.plum];
let yearDates = [], repeatCache;

const dayMs = i => midnight(i < yearDates.length ? yearDates[i] : addDays(yearDates.at(-1), 1));
const hoursIn = (a, b) => { const first = H[0].ms; return H.slice(Math.max(0, (a - first) / HOUR), (b - first) / HOUR); };
// Correlation of the measured series with itself for every shift up to eight days.
function repeats() {
  if (repeatCache?.key !== S.experiment.hourly_sha256) {
    const values = H.map(r => r.energy);
    repeatCache = { key: S.experiment.hourly_sha256, r: [1, ...range(192).map(i => lagCorrelation(values, i + 1))] };
  }
  return repeatCache.r;
}
function fullDayMeans() {
  const totals = periodSummary(H, H[0].ms, H.at(-1).ms + HOUR, 'Daily').filter(b => b.valid === b.full_hours);
  const of = keep => totals.filter(b => keep(weekdayOf(b.label))).map(b => b.energy);
  return { weekday: mean(of(d => d < 5)), weekend: mean(of(d => d > 4)), days: totals.length };
}
const bucketTitle = b => ui.unit === 'Hourly' ? momentName(b.start) : ui.unit === 'Daily' ? weekdayDate(b.label) : ui.unit === 'Weekly' ? 'Week of ' + shortDate(b.label) : monthName(b.label, true);

let energyChart, yearStrip, partCharts = [], periodMenu;
Pages.patterns = {
  title: 'Demand Patterns',
  status: { icon: 'history', text: 'Measured data', note: 'This page shows what the chargers measured in 2019. The replay day only sets which weeks are used as examples.' },

  mount(root) {
    yearDates = [...new Set(H.map(r => r.date))];
    ui.days ??= [0, yearDates.length];
    if (ui.focusDate) {
      const month = ui.focusDate.slice(0, 7);
      ui.days = [yearDates.findIndex(d => d.startsWith(month)), yearDates.findLastIndex(d => d.startsWith(month)) + 1];
      ui.unit = 'Daily';
      ui.cover = 0;
      ui.whole = false;
    }
    if (ui.cell) ui.scope = 'year';
    const weekday = hourProfile(H, r => r.dow < 5), weekend = hourProfile(H, r => r.dow > 4), at = peakIndex(weekday), means = fullDayMeans(), r = repeats(), cells = heatCells(H);
    root.append(el('<div class="stack">' + pageHead('Why does demand repeat?', 'People drive to work on the same days and plug in when they arrive. Weekdays peak at <b>' + hourName(at) + '</b> with ' + fmt(weekday[at]) + ' kWh on average, and the best guide to any hour is <b>the same hour last week</b>.', weekRibbon(cells)) +
      '<section class="kpis four" aria-label="Key patterns">' + [
        { id: 'covered', glyph: 'shield', tone: 'mint', label: 'Hours measured', value: pct(S.quality.available_hours / H.length), note: fmt(S.quality.available_hours, 0) + ' of ' + fmt(H.length, 0) + ' hours', mini: miniBars(S.quality.monthly.map(m => m.available / m.hours), '#2dbda9', -1, '#7fd3bf') + '<span class="mini-cap">Share by month</span>', scope: 'All of 2019', does: 'Go to the energy timeline' },
        { id: 'usual', glyph: 'clock', tone: 'orange', label: 'Usual busiest hour', value: hourName(at), note: 'Weekdays, ' + fmt(weekday[at]) + ' kWh on average', mini: miniArea(weekday, '#cf6a22', { peak: at }), scope: 'Weekdays in 2019', does: 'Go to the hourly pattern' },
        { id: 'weekend', glyph: 'calendar', tone: 'blue', label: 'Weekday vs weekend', value: fmt(means.weekday / means.weekend) + '×', note: 'More energy on a weekday', mini: miniPair([{ name: 'Weekday', value: means.weekday, text: fmt(means.weekday, 0), color: '#2f86d8' }, { name: 'Weekend', value: means.weekend, text: fmt(means.weekend, 0), color: '#a9d2f6' }]), scope: 'Mean kWh, ' + means.days + ' complete days', does: 'Go to the hourly pattern' },
        { id: 'repeat', glyph: 'repeat', tone: 'violet', label: 'Strongest repeat', value: '1 week', note: 'Better match than 1 day', mini: miniPair([{ name: '1 day', value: r[24], text: fmt(r[24], 2), color: '#c4b9f3' }, { name: '1 week', value: r[168], text: fmt(r[168], 2), color: '#7460d6' }]), scope: 'Correlation, 1 is perfect', does: 'Go to the shift experiment' }
      ].map((c, i) => kpiCard({ ...c, i })).join('') + '</section>' +
      '<section class="panel" id="energy-panel">' + panelHead('How much energy did the garage use?', 'Measured energy in local time. Weeks start on Monday.', '<div id="energy-legend"></div>') +
      '<div class="controls"><div id="unit-pick"></div><div id="period-pick"></div><div id="cover-pick"></div><div id="whole-pick"></div><div id="energy-tools"></div></div><div class="chart-frame"><div id="energy-chart"></div><div class="empty" id="energy-empty" hidden></div></div><div id="year-strip"></div><div id="energy-finding"></div>' + more('Coverage and totals for every period', '<div id="energy-table"></div>') + '</section>' +
      '<section class="panel" id="repeat-panel">' + panelHead('Which hours repeat every week?', 'Pick an hour to follow that weekday through the day.', '<div id="scope-pick"></div>') + '<div class="cols two"><div><h3 class="sub">Average energy by weekday and hour</h3><div id="heat"></div></div><div><h3 class="sub" id="profile-title"></h3><div id="profile-legend"></div><div id="profile"></div></div></div><div id="repeat-finding"></div></section>' +
      '<section class="panel" id="echo-panel">' + panelHead('How long until demand looks like itself again?', 'Slide the series over itself. When the two lines match, the past is a good guide.') + '<div class="controls"><label class="slider"><span id="shift-label"></span><input type="range" id="shift" min="1" max="192" step="1"></label><div id="shift-presets"></div></div><div class="cols two"><div><h3 class="sub">Two weeks of demand, and the same series shifted</h3><div id="echo-legend"></div><div id="echo"></div></div><div><h3 class="sub">Match at every shift, all of 2019</h3><div class="legend-gap"></div><div id="match"></div></div></div><div id="echo-finding"></div></section>' +
      '<section class="panel" id="parts-panel">' + panelHead('What is the pattern made of?', term('mstl', 'MSTL') + ' splits the series into a slow trend, a daily cycle, a weekly cycle and a remainder. The parts add up to demand.', '<div id="span-pick"></div><div class="stepper"><button type="button" class="icon-btn" id="parts-prev" aria-label="Earlier">' + icon('prev') + '</button><span id="parts-when"></span><button type="button" class="icon-btn" id="parts-next" aria-label="Later">' + icon('next') + '</button></div>') + '<div class="parts" id="parts"></div><div id="parts-finding"></div></section>' +
      '<section class="insight"><span class="tile t-mint">' + icon('target') + '</span><div><h2>What this means for forecasting</h2><p id="insight"></p></div><button type="button" class="btn" id="to-fourier">See it in the models' + icon('right') + '</button></section>' +
      '<section class="panel technical"><h2>Technical detail</h2>' +
      more('Autocorrelation and partial autocorrelation', '<p>' + term('acf', 'Autocorrelation') + ' compares the series with an earlier copy of itself. ' + term('pacf', 'Partial autocorrelation') + ' removes what the shorter lags already explain. Both use the gap-filled series that the models see.</p><div class="cols two"><div><h3>Autocorrelation</h3><div id="acf"></div></div><div><h3>Partial autocorrelation</h3><div id="pacf"></div></div></div><p id="acf-note"></p>', 'acf-more') +
      more('Is the series stationary?', '<div id="stationary"></div>') +
      more('How the decomposition works', '<p class="formula">y<sub>t</sub> = T<sub>t</sub> + S<sub>t</sub><sup>(24)</sup> + S<sub>t</sub><sup>(168)</sup> + R<sub>t</sub></p><p>MSTL fits a robust local trend, removes it, and estimates one cycle at a time: first 24 hours, then 168 hours. It repeats until the parts settle. It describes the past and does not forecast.</p><p>The method needs a value for every hour. Only for this step, missing hours are filled from earlier hours. The energy totals and all forecast scores keep them missing.</p>') +
      more('Weeks, days and clock changes', '<p>Days, weeks and months follow the local calendar in Pasadena. March 10, 2019 has 23 hours and November 3 has 25, so a complete day is not always 24 hours. A week or month cut by the edge of the selection is marked as clipped, because its total covers only part of the period.</p>') + '</section>' +
      nextLink('lab', 'Which model predicts demand best?') + '</div>'));

    segmented($('#unit-pick'), { label: 'Resolution', options: UNITS, value: ui.unit, onChange: u => { ui.unit = u; ui.focusDate = null; this.energy(); } });
    const months = [...new Set(yearDates.map(d => d.slice(0, 7)))];
    periodMenu = menu($('#period-pick'), { label: 'Period', value: null, options: [{ value: 'all', text: 'All of 2019' }, ...months.map(m => ({ value: m, text: monthName(m, true) }))], onChange: v => { ui.focusDate = null; this.setDays(v === 'all' ? [0, yearDates.length] : [yearDates.findIndex(d => d.startsWith(v)), yearDates.findLastIndex(d => d.startsWith(v)) + 1]); } });
    const cover = menu($('#cover-pick'), { label: 'Show periods with', value: ui.cover, options: [{ value: 0, text: 'Any data' }, { value: .9, text: '90% of hours or more' }, { value: .95, text: '95% of hours or more' }, { value: 1, text: 'Every hour' }], onChange: v => { ui.cover = v; this.energy(); } });
    const whole = toggle($('#whole-pick'), { label: 'Hide clipped periods', value: ui.whole, onChange: v => { ui.whole = v; this.energy(); } });
    this.clearFilters = () => { ui.cover = 0; ui.whole = false; cover.set(0); whole.set(false); this.energy(); };
    chartTools($('#energy-tools'), () => ({ zoomBy: k => this.scale(k), reset: () => { ui.focusDate = null; this.setDays([0, yearDates.length]); } }), { table: () => this.energyTable() });
    yearStrip = new YearStrip($('#year-strip'), days => { ui.focusDate = null; this.setDays(days); });
    segmented($('#scope-pick'), { label: 'Hours used', options: [{ value: 'year', text: 'All of 2019' }, { value: 'range', text: 'Selected period' }], value: ui.scope, onChange: v => { ui.scope = v; this.week(); } });
    $('#shift').oninput = e => { ui.shift = +e.target.value; this.echo(); };
    $('#shift-presets').innerHTML = '<div class="presets">' + [[1, '1 hour'], [24, '1 day'], [48, '2 days'], [168, '1 week']].map(([v, t]) => '<button type="button" class="btn small" data-shift="' + v + '">' + t + '</button>').join('') + '</div>';
    $('#shift-presets').onclick = e => { const b = e.target.closest('[data-shift]'); if (b) { ui.shift = +b.dataset.shift; this.echo(); } };
    segmented($('#span-pick'), { label: 'Length shown', options: [{ value: 14, text: '2 weeks' }, { value: 56, text: '8 weeks' }, { value: 365, text: 'Year' }], value: ui.span, onChange: v => { ui.span = v; this.parts(); } });
    $('#parts-prev').onclick = () => { ui.partsAt = this.partsStart() - ui.span / 2; this.parts(); };
    $('#parts-next').onclick = () => { ui.partsAt = this.partsStart() + ui.span / 2; this.parts(); };
    $('#to-fourier').onclick = () => go('lab', { section: '#fourier-panel' });
    $('#kpi-covered').onclick = () => reveal('#energy-panel');
    $('#kpi-usual').onclick = $('#kpi-weekend').onclick = () => reveal('#repeat-panel');
    $('#kpi-repeat').onclick = () => { ui.shift = 168; this.echo(); reveal('#echo-panel'); };
    $('#acf-more').ontoggle = () => this.technical();
    const daily = scoreOf('Fourier daily').mae, both = scoreOf('Fourier daily + weekly').mae;
    $('#insight').innerHTML = 'Demand runs on two clocks. A model that knows only the ' + term('season', 'daily cycle') + ' cannot tell Friday from Saturday. Adding the weekly cycle to the same model lowered its test error from ' + fmt(daily, 2) + ' to ' + fmt(both, 2) + ' kWh.';
    this.stationary();
    this.energy();
    this.week();
    this.echo();
    this.parts();
  },
  refresh({ dateChanged } = {}) {
    if (!dateChanged) return;
    ui.partsAt = null;
    yearStrip.draw();
    this.echo();
    this.parts();
  },
  leave() { ui.focusDate = null; },

  /* ---------- Energy timeline ---------- */
  setDays([a, b]) {
    ui.days = [clamp(a, 0, yearDates.length - 1), clamp(b, 1, yearDates.length)];
    this.energy();
    if (ui.scope === 'range') this.week();
  },
  scale(k) {
    const [a, b] = ui.days, c = (a + b) / 2, half = Math.max(.5, (b - a) * k / 2);
    ui.focusDate = null;
    this.setDays([Math.round(Math.max(0, c - half)), Math.round(Math.min(yearDates.length, Math.max(c + half, c - half + 1)))]);
  },
  buckets() {
    const all = periodSummary(H, dayMs(ui.days[0]), dayMs(ui.days[1]), ui.unit);
    return { all, fits: b => b.valid > 0 && b.coverage >= ui.cover - 1e-9 && !(ui.whole && b.partial) };
  },
  energy() {
    const { all, fits } = this.buckets(), [a, b] = ui.days, first = H[0].ms, x0 = (dayMs(a) - first) / HOUR, x1 = (dayMs(b) - first) / HOUR, hourly = ui.unit === 'Hourly',
      month = yearDates[a].slice(0, 7), wholeMonth = a === yearDates.findIndex(d => d.startsWith(month)) && b === yearDates.findLastIndex(d => d.startsWith(month)) + 1,
      span = a === 0 && b === yearDates.length ? 'All of 2019' : wholeMonth ? monthName(month, true) : b - a === 1 ? fullDate(yearDates[a]) : shortDate(yearDates[a]) + ' to ' + shortDate(yearDates[b - 1]);
    periodMenu.set(a === 0 && b === yearDates.length ? 'all' : wholeMonth ? month : 'custom', span);
    $$('#unit-pick [role=radio]').forEach((r, i) => { r.setAttribute('aria-checked', String(UNITS[i] === ui.unit)); r.tabIndex = UNITS[i] === ui.unit ? 0 : -1; });
    const shown = all.filter(fits), top = Math.max(hourly ? 10 : 50, ...shown.map(r => r.energy)), size = { Hourly: 1, Daily: 24, Weekly: 168, Monthly: 730 }[ui.unit], mid = r => ((r.start + r.end) / 2 - first) / HOUR,
      few = all.length <= 8, some = all.length <= 31, dense = all.length > 62, ticks = niceTicks(0, top * 1.06, 5), short = r => r.valid < r.expected || r.partial;
    const missing = [];
    for (const r of all) if (!r.valid) {
      const s = (r.start - first) / HOUR, e = (r.end - first) / HOUR, last = missing.at(-1);
      if (last && Math.abs(last.x1 - s) < .01) last.x1 = e;
      else missing.push({ x0: s, x1: e });
    }
    const marks = hourly ? [
      ...(b - a <= 62 ? missing.map(g => ({ type: 'zone', ...g, fill: '#fbe3bd', opacity: .85, label: 'No data' })) : []),
      { type: 'area', points: all.map(r => ({ x: mid(r), y: fits(r) ? r.energy : null })), color: '#2dbda9', from: .26 },
      { type: 'line', points: all.map(r => ({ x: mid(r), y: fits(r) ? r.energy : null })), color: COLOR.forecast, width: b - a > 100 ? 1 : 1.8 },
      b - a > 62 && { type: 'rug', spans: missing, color: COLOR.amber }
    ] : [
      ...missing.map(g => ({ type: 'zone', ...g, fill: '#fbe3bd', opacity: .85, label: 'No data' })),
      { type: 'bars', ratio: size * .74, max: 46, points: all.map(r => ({ x: mid(r), y: fits(r) ? r.energy : null, hatch: !dense && short(r), color: r.label === ui.focusDate ? COLOR.ink : ui.unit === 'Daily' && weekdayOf(r.label) > 4 ? '#8ecfc0' : COLOR.forecast, label: !fits(r) || r.label === ui.focusDate ? '' : few ? fmt(r.energy, 0) + ' kWh' + (r.coverage < 1 ? ' · ' + pct(r.coverage, 0) : '') : some && r.coverage < .995 && ui.unit !== 'Daily' ? pct(r.coverage, 0) : '' })) },
      dense && { type: 'rug', spans: all.filter(r => fits(r) && short(r)).map(r => ({ x0: (r.start - first) / HOUR + 3, x1: (r.end - first) / HOUR - 3 })), color: '#dc9c43' },
      { type: 'dots', points: all.filter(r => fits(r) && r.energy === 0).map(r => ({ x: mid(r), y: 0 })), color: COLOR.forecast, r: 4, ring: true }
    ];
    const focus = ui.focusDate && all.find(r => r.label === ui.focusDate);
    if (focus && fits(focus)) marks.push({ type: 'callout', x: mid(focus), y: focus.energy, text: shortDate(ui.focusDate) + ' · ' + fmt(focus.energy, 0) + ' kWh measured' });
    energyChart = chart('#energy-chart', {
      height: w => w > 900 ? 320 : 270, margin: { l: 56, r: 12, t: 38, b: 32 },
      label: 'Measured energy, ' + ui.unit.toLowerCase() + ' values, ' + span + '. Use the left and right arrow keys to read values. Press Enter to open a period.',
      x: { domain: [x0, x1], ticks: (p, q, w) => ui.unit === 'Weekly' && some ? all.map(r => ({ at: mid(r), label: shortDate(local(r.start).date) })) : ui.unit === 'Monthly' && all.length > 1 ? all.map(r => ({ at: mid(r), label: MONTHS[+r.label.slice(5) - 1] })) : ui.unit === 'Daily' && all.length <= 8 ? all.map(r => ({ at: mid(r), label: weekdayDate(r.label) })) : timeTicks(first + p * HOUR, first + q * HOUR, w).map(t => ({ ...t, at: (t.at - first) / HOUR })) },
      y: { domain: [0, Math.max(top * 1.12, ticks.at(-1))], ticks, unit: 'kWh', format: v => fmt(v, 0) },
      marks, snap: all.map(mid), zoom: { min: 24 },
      onBrush: ([p, q]) => {
        // Zooming selects whole local days, so totals always describe complete dates.
        const from = yearDates.indexOf(local(first + p * HOUR).date), to = yearDates.indexOf(local(first + (q - .01) * HOUR).date) + 1;
        ui.focusDate = null;
        this.setDays([from, Math.max(from + 1, to)]);
      },
      read: i => {
        const r = all[i];
        if (!r) return null;
        return { title: bucketTitle(r), rows: r.valid ? [{ name: 'Measured', value: fmt(r.energy, hourly ? 2 : 0) + ' kWh', color: COLOR.forecast, shape: hourly ? 'line' : 'box' }] : [], note: !r.valid ? 'No measurement. This is not zero.' : !fits(r) ? 'Hidden by the filters above' : hourly ? (r.energy === 0 ? 'Measured zero: no car was charging' : '') : r.valid + ' of ' + r.expected + ' hours measured' + (r.partial ? '. Only part of this ' + ui.unit.replace('ly', '').toLowerCase() + ' is selected' : ''), dots: hourly && fits(r) ? [{ y: r.energy, color: COLOR.forecast }] : [] };
      },
      click: hourly ? null : i => this.open(all[i])
    });
    $('#energy-legend').innerHTML = legend(hourly ? [['line', COLOR.forecast, 'Measured energy'], missing.length && ['box', '#fbe3bd', 'No data']] : [['box', COLOR.forecast, ui.unit === 'Daily' ? 'Weekday' : 'Complete'], ui.unit === 'Daily' && ['box', '#8ecfc0', 'Weekend'], all.some(r => r.valid && short(r)) && (dense ? ['rug', '#dc9c43', 'Some hours missing'] : ['hatch', COLOR.forecast, 'Some hours missing']), all.some(r => fits(r) && r.energy === 0) && ['ring', COLOR.forecast, 'Measured zero'], missing.length && ['box', '#fbe3bd', 'No data']]);
    const seen = all.filter(r => r.valid), total = sum(seen.map(r => r.energy)), valid = sum(all.map(r => r.valid)), expected = sum(all.map(r => r.expected)), one = ui.unit.toLowerCase().replace('daily', 'day').replace(/ly$/, ''), empty = !shown.length;
    $('#energy-empty').hidden = !empty;
    if (empty) {
      $('#energy-empty').innerHTML = icon('info') + '<strong>' + (valid ? 'No ' + one + ' here meets the filters' : 'Nothing was measured in this period') + '</strong><p>' + (valid ? 'The data has gaps: ' + valid + ' of ' + expected + ' hours were measured. Partial totals are still useful if you read them as a minimum.' : 'The chargers sent no usable readings. Choose another period.') + '</p><button type="button" class="btn primary small" id="energy-fix">' + (valid ? 'Show partial ' + one + 's' : 'Show all of 2019') + '</button>';
      $('#energy-fix').onclick = () => valid ? this.clearFilters() : this.setDays([0, yearDates.length]);
    }
    $('#energy-finding').innerHTML = finding('<b>' + span + ': ' + fmt(total, 0) + ' kWh measured</b> in ' + fmt(valid, 0) + ' of ' + fmt(expected, 0) + ' hours (' + pct(valid / expected) + '). ' + (valid < expected ? plural(expected - valid, 'hour has', 'hours have') + ' no data, so the true total is at least this much. ' : 'Every hour is covered. ') + (hourly ? 'Drag across the chart to look closer.' : 'Select a bar to open that ' + one + '.'));
    $('#energy-table').innerHTML = hourly ? '<p>Hourly values are in the table behind the grid icon above the chart. Choose a daily, weekly or monthly view to compare coverage.</p>' : tableHTML(...Object.values(this.energyRows(all)));
    yearStrip.draw();
  },
  energyRows: all => ({ heads: ['Period', 'Hours measured', 'Hours selected', 'Hours in full period', 'Coverage', 'Measured kWh', 'Status'], rows: all.map(b => [bucketTitle(b), b.valid, b.expected, b.full_hours, pct(b.coverage), b.valid ? fmt(b.energy, 2) : '—', bucketState(b)]) }),
  energyTable() {
    const { all } = this.buckets();
    return { title: ui.unit + ' measured energy', note: 'Missing hours lower the coverage. They are not counted as zero.', file: 'energy-' + ui.unit.toLowerCase(), ...this.energyRows(all) };
  },
  open(b) {
    if (!b) return;
    const at = date => Math.max(0, yearDates.indexOf(date)), from = at(local(b.start).date), to = at(local(b.end - 1).date) + 1;
    ui.focusDate = null;
    ui.unit = ui.unit === 'Monthly' ? 'Daily' : 'Hourly';
    this.setDays([from, to]);
  },

  /* ---------- Repeating week ---------- */
  week() {
    const rows = ui.scope === 'year' ? H : hoursIn(dayMs(ui.days[0]), dayMs(ui.days[1])), cells = heatCells(rows), best = busiestCell(cells);
    if (!best) {
      $('#heat').innerHTML = $('#profile').innerHTML = '';
      $('#repeat-finding').innerHTML = finding('Nothing was measured in the selected period, so there is no weekly pattern to show. Choose “All of 2019”.', 'warn');
      return;
    }
    const pick = ui.cell ?? { dow: best.dow, hour: best.hour }, c = cells[pick.dow][pick.hour], weekday = hourProfile(rows, r => r.dow < 5), weekend = hourProfile(rows, r => r.dow > 4), own = cells[pick.dow].map(x => x.mean),
      lines = [['Weekdays', weekday, COLOR.forecast], ['Weekends', weekend, COLOR.blue], [DAYS_LONG[pick.dow], own, COLOR.ink, '2 4']].filter(l => l[1].some(ok)), top = Math.max(...lines.flatMap(l => l[1].filter(ok)), c.mean ?? 0);
    heatmap($('#heat'), cells, { selected: pick, label: 'Average energy by weekday and hour. Use the arrow keys to move and Enter to select.', onPick: p => { ui.cell = p; this.week(); $('#heat [data-d="' + p.dow + '"][data-h="' + p.hour + '"]').focus({ preventScroll: true }); } });
    $('#profile-title').textContent = 'The average day, with ' + DAYS_LONG[pick.dow] + ' highlighted';
    $('#profile-legend').innerHTML = legend(lines.map(([n, , col, dash]) => [dash ? 'dots' : 'line', col, n]));
    const plot = chart('#profile', {
      height: 236, margin: { l: 40, r: 10, t: 34, b: 28 }, label: 'Average energy through the day for weekdays, weekends and ' + DAYS_LONG[pick.dow],
      x: { domain: [0, 23], ticks: () => range(8).map(i => ({ at: i * 3, label: hourName(i * 3) })) }, y: { domain: [0, top * 1.16], ticks: 4, unit: 'kWh' },
      marks: [{ type: 'area', points: weekday.map((y, x) => ({ x, y })), color: '#2dbda9', from: .2 }, { type: 'rule', x: pick.hour, color: '#7d9296', dash: '3 3' }, ...lines.map(([name, v, color, dash]) => ({ type: 'line', key: name.startsWith('Week') ? name : 'own', smooth: true, points: v.map((y, x) => ({ x, y })), color, dash, width: dash ? 2.4 : 2.2 })), c.mean !== null && { type: 'dots', points: [{ x: pick.hour, y: c.mean }], color: COLOR.ink, r: 5 }, c.mean !== null && { type: 'callout', x: pick.hour, y: c.mean, text: DAYS[pick.dow] + ' ' + hourName(pick.hour) + ' · ' + fmt(c.mean) + ' kWh' }],
      snap: range(24), read: h => ({ title: hourName(h) + ' to ' + hourName((h + 1) % 24), rows: lines.map(([name, v, color]) => ({ name, value: fmt(v[h]) + ' kWh', color })), dots: lines.map(([, v, color]) => ({ y: v[h], color })) }),
      click: h => { ui.cell = { dow: pick.dow, hour: h }; this.week(); }
    });
    const ratio = weekday[pick.hour] / weekend[pick.hour];
    $('#repeat-finding').innerHTML = finding('<b>' + DAYS_LONG[pick.dow] + ' at ' + hourName(pick.hour) + '</b> averages ' + (c.n ? fmt(c.mean) + ' kWh over ' + plural(c.n, 'measured hour') + ', ranging from ' + fmt(c.min, 0) + ' to ' + fmt(c.max, 0) : 'nothing, because it was never measured here') + '. ' + (best.dow === pick.dow && best.hour === pick.hour ? 'It is the busiest hour of the week. ' : 'The busiest hour is ' + DAYS_LONG[best.dow] + ' at ' + hourName(best.hour) + ', with ' + fmt(best.mean) + ' kWh. ') + (ok(ratio) && ratio > 1.15 ? 'At this time of day, weekdays use ' + fmt(ratio) + ' times as much as weekends: the morning arrival at work is what repeats.' : ok(ratio) && ratio < .87 ? 'At this time of day, weekends use more than weekdays.' : 'At this time of day, weekdays and weekends look alike.'));
  },

  /* ---------- Shifted copy ---------- */
  echo() {
    const r = repeats(), k = ui.shift, value = r[k], end = Math.round((D.start - H[0].ms) / HOUR), from = Math.max(192, end - 336), hours = range(336).map(i => from + i), now = hours.map((i, x) => ({ x, y: H[i]?.energy ?? null })), then = hours.map((i, x) => ({ x, y: H[i - k]?.energy ?? null })), base = H[from].ms,
      words = k % 24 ? plural(k, 'hour') : k === 168 ? '1 week' : plural(k / 24, 'day'), top = Math.max(...now.map(p => p.y ?? 0), ...then.map(p => p.y ?? 0));
    $('#shift').value = k;
    $('#shift').style.setProperty('--fill', (k - 1) / 191 * 100 + '%');
    $('#shift').setAttribute('aria-valuetext', words + ', correlation ' + fmt(value, 2));
    $('#shift-label').innerHTML = 'Shift by <b>' + words + '</b>';
    $$('[data-shift]').forEach(b => b.classList.toggle('on', +b.dataset.shift === k));
    $('#echo-legend').innerHTML = legend([['line', COLOR.observed, 'Measured'], ['line', '#29b394', words + ' earlier']]);
    chart('#echo', {
      height: 232, margin: { l: 36, r: 8, t: 24, b: 28 }, label: 'Two weeks of measured demand with a copy shifted by ' + words,
      x: { domain: [0, 335], ticks: (p, q, w) => timeTicks(base, base + 335 * HOUR, w, 58).map(t => ({ ...t, at: (t.at - base) / HOUR })) }, y: { domain: [0, top * 1.08], ticks: 4, unit: 'kWh' },
      marks: [{ type: 'area', points: then, color: '#2dbda9', from: .34, to: .08 }, { type: 'line', points: then, color: '#29b394', width: 1.5 }, { type: 'line', points: now, color: COLOR.observed, width: 1.8 }],
      snap: range(336), read: i => ({ title: momentName(base + i * HOUR), rows: [{ name: 'Measured', value: now[i].y === null ? 'No data' : fmt(now[i].y) + ' kWh', color: COLOR.observed }, { name: words + ' earlier', value: then[i].y === null ? 'No data' : fmt(then[i].y) + ' kWh', color: '#29b394' }], dots: [{ y: now[i].y, color: COLOR.observed }, { y: then[i].y, color: '#29b394' }] })
    });
    const peaks = [24, 168];
    chart('#match', {
      height: 232, margin: { l: 36, r: 10, t: 24, b: 28 }, label: 'Correlation of demand with itself for shifts from 1 to 192 hours. It peaks at whole days and is highest at one week.',
      x: { domain: [0, 192], ticks: () => range(9).map(i => ({ at: i * 24, label: i === 7 ? '1 week' : i === 1 ? '1 day' : String(i), strong: i === 7 || i === 1 })) }, y: { domain: [Math.min(-.4, ...r) - .02, 1], ticks: [0, .5, 1], unit: 'Correlation', start: true, format: v => v ? fmt(v, 1) : '0' },
      marks: [{ type: 'area', points: r.map((y, x) => ({ x, y })), color: '#7460d6', from: .22, to: .04 }, { type: 'line', points: r.map((y, x) => ({ x, y })), color: '#7460d6', width: 2 }, { type: 'dots', points: peaks.map(x => ({ x, y: r[x] })), color: '#7460d6', r: 4 }, { type: 'rule', x: k, color: COLOR.ink, dash: '3 3' }, { type: 'dots', points: [{ x: k, y: value }], color: COLOR.ink, r: 6 }],
      snap: range(193), read: i => ({ title: 'Shift of ' + (i % 24 || !i ? plural(i, 'hour') : i === 168 ? '1 week' : plural(i / 24, 'day')), rows: [{ name: 'Correlation', value: fmt(r[i], 2), color: '#7460d6' }], dots: [{ y: r[i], color: '#7460d6' }] }), click: i => { ui.shift = clamp(i, 1, 192); this.echo(); }
    });
    const quality = value > .7 ? 'a strong match' : value > .5 ? 'a fair match' : value > .2 ? 'a weak match' : value > -.1 ? 'almost no match' : 'an opposite pattern';
    $('#echo-finding').innerHTML = finding('Shifted by ' + words + ', the correlation is <b>' + fmt(value, 2) + '</b>: ' + quality + '. ' + (k === 168 ? 'One week works better than one day (' + fmt(r[24], 2) + '), because yesterday may have been a Sunday. This is why repeating last week is the benchmark every model has to beat.' : k === 24 ? 'It fails around weekends: Monday is compared with Sunday, and Saturday with Friday. A full week reaches ' + fmt(r[168], 2) + '.' : 'Compare it with one day (' + fmt(r[24], 2) + ') and one week (' + fmt(r[168], 2) + ').'));
  },

  /* ---------- Decomposition ---------- */
  partsStart() {
    const last = yearDates.length - ui.span;
    // Begin on a Monday, with the replay day in view.
    let at = ui.partsAt ?? (() => { const i = yearDates.indexOf(D.date) - 9; return i - weekdayOf(yearDates[Math.max(0, i)]); })();
    return clamp(Math.round(at), 0, Math.max(0, last));
  },
  parts() {
    const a = this.partsStart(), b = Math.min(yearDates.length, a + ui.span), first = H[0].ms, i0 = (dayMs(a) - first) / HOUR, i1 = (dayMs(b) - first) / HOUR, idx = range(i1 - i0).map(i => i + i0), year = ui.span > 300,
      series = [H.map(r => r.energy), ...range(4).map(k => B.components.map(c => c[k]))], swing = series.map(spread), most = Math.max(...swing.slice(1)),
      rows = [['Measured', 'What the meters recorded'], ['Trend', 'Slow change over weeks'], ['Daily cycle', 'Repeats every 24 hours'], ['Weekly cycle', 'Repeats every 168 hours'], ['Remainder', 'What no pattern explains']];
    $('#parts-when').textContent = year ? 'All of 2019' : shortDate(yearDates[a]) + ' to ' + shortDate(yearDates[b - 1]);
    $('#parts-prev').disabled = a === 0;
    $('#parts-next').disabled = b >= yearDates.length;
    if (!$('#parts').children.length) $('#parts').innerHTML = rows.map(([n, t], i) => '<div class="part"><div class="part-name" style="--c:' + PART_COLORS[i] + '"><strong>' + n + '</strong><span>' + t + '</span>' + (i ? '<div class="swing" title="Typical size of this part over the year"><i style="width:' + (100 * swing[i] / most).toFixed(0) + '%"></i></div><small>Typical size ' + fmt(swing[i]) + ' kWh</small>' : '<small class="part-value"></small>') + '</div><div class="part-chart"></div></div>').join('');
    const hosts = $$('.part-chart'), at = i => first + (i0 + i) * HOUR, sync = i => partCharts.forEach(c => c.cursor(i === null ? undefined : i));
    partCharts = hosts.map((host, k) => {
      const points = idx.map((j, x) => ({ x, y: series[k][j] })), v = points.map(p => p.y).filter(ok), lo = Math.min(0, ...v), hi = Math.max(1, ...v), pad = (hi - lo) * .08, last = k === 4;
      return chart(host, {
        height: last ? 118 : 92, margin: { l: 42, r: 8, t: 8, b: last ? 30 : 6 }, label: rows[k][0] + ' component',
        x: { domain: [0, idx.length - 1], ticks: last ? (p, q, w) => timeTicks(at(0), at(idx.length - 1), w).map(t => ({ ...t, at: (t.at - at(0)) / HOUR })) : null },
        y: { domain: [lo - (lo < 0 ? pad : 0), hi + pad], ticks: niceTicks(lo, hi, 2), format: v => fmt(v, 0) },
        marks: [(k === 2 || k === 3 || k === 0) && !year && { type: 'area', points, color: PART_COLORS[k], from: .2, to: .06 }, { type: 'line', points, color: PART_COLORS[k], width: year ? 1 : 1.8 }],
        snap: range(idx.length),
        onPoint: sync, onClear: () => sync(null),
        read: i => ({ title: momentName(at(i)), rows: rows.map(([name], j) => ({ name, value: ok(series[j][idx[i]]) ? (j ? signed : fmt)(series[j][idx[i]]) + ' kWh' : 'No data', color: PART_COLORS[j] })), dots: [{ y: points[i].y, color: PART_COLORS[k] }] })
      });
    });
    $('#parts-finding').innerHTML = finding('The <b>daily cycle</b> is the largest part: it typically moves demand by ' + fmt(swing[2]) + ' kWh. The <b>weekly cycle</b> adds ' + fmt(swing[3]) + ' kWh, mostly by switching weekends off. The remainder is still ' + fmt(swing[4]) + ' kWh, and that part cannot be read from the calendar.');
  },

  /* ---------- Technical sections ---------- */
  technical() {
    if (!$('#acf-more').open) return;
    const bound = 1.96 / Math.sqrt(H.length), draw = (host, values, label) => chart(host, {
      height: 200, margin: { l: 36, r: 8, t: 12, b: 28 }, label, x: { domain: [0, 193], ticks: () => range(9).map(i => ({ at: i * 24, label: i ? i * 24 + '' : '0' })) }, y: { domain: [-.5, 1], ticks: [-.5, 0, .5, 1], format: v => fmt(v, 1) },
      marks: [{ type: 'bars', ratio: .8, points: values.slice(1).map((y, i) => ({ x: i + 1, y })), color: '#7460d6' }, { type: 'rule', y: bound, color: COLOR.amber, dash: '3 3' }, { type: 'rule', y: -bound, color: COLOR.amber, dash: '3 3' }],
      snap: range(192).map(i => i + 1), read: i => ({ title: 'Lag ' + plural(i + 1, 'hour'), rows: [{ name: 'Correlation', value: fmt(values[i + 1], 3), color: '#7460d6', shape: 'box' }] })
    });
    draw('#acf', B.correlation.acf, 'Autocorrelation up to 192 hours');
    draw('#pacf', B.correlation.pacf, 'Partial autocorrelation up to 192 hours');
    $('#acf-note').innerHTML = 'The dashed lines mark ±' + fmt(bound, 3) + ', the band expected from pure noise. Autocorrelation peaks at 24 hours (' + fmt(B.correlation.acf[24], 2) + ') and 168 hours (' + fmt(B.correlation.acf[168], 2) + '). Partial autocorrelation is largest at lag 1 (' + fmt(B.correlation.pacf[1], 2) + '), then drops, and a small spike remains at 168 hours (' + fmt(B.correlation.pacf[168], 2) + ').';
  },
  stationary() {
    const s = B.stationarity, low = p => p <= .01 ? 'below 0.01' : fmt(p, 3);
    $('#stationary').innerHTML = '<p>The two tests ask opposite questions, and here they disagree on purpose.</p>' + tableHTML(['Test', 'Statistic', 'p-value', 'What it says'], [['ADF: is there a random walk?', fmt(s['ADF statistic'], 2), low(s['ADF p-value']), 'No. Demand keeps returning to a normal level'], ['KPSS: is the level constant?', fmt(s['KPSS statistic'], 2), low(s['KPSS p-value']), 'No. The level shifts through the year']]) + '<p>Demand is pulled back to a pattern, but the pattern changes with the hour, the weekday and the season. That is why the models use seasonal lags or calendar terms instead of assuming one fixed average.</p>';
  }
};

// The average week as one ribbon, for the page header.
function weekRibbon(cells) {
  const flat = cells.flat(), top = busiestCell(cells).mean, pts = flat.map((c, x) => ({ x, y: c.mean ?? 0 })), X = v => v / 167 * 560, Y = v => 92 - v / top * 80, line = smoothPath(pts, X, Y);
  return '<div class="ribbon"><svg viewBox="0 0 560 96" preserveAspectRatio="none"><defs><linearGradient id="ribbon-fill" x1="0" x2="0" y1="0" y2="1"><stop stop-color="#1fb894" stop-opacity=".5"/><stop offset="1" stop-color="#1fb894" stop-opacity=".04"/></linearGradient></defs><path d="' + line + 'L560,92L0,92Z" fill="url(#ribbon-fill)"/><path d="' + line + '" fill="none" stroke="#00856f" stroke-width="2" vector-effect="non-scaling-stroke"/></svg><div class="ribbon-days">' + DAYS.map(d => '<span>' + d + '</span>').join('') + '</div></div>';
}

/* ---------- Year overview with a movable selection ---------- */
class YearStrip {
  constructor(host, onChange) {
    this.host = host;
    this.onChange = onChange;
    host.classList.add('year');
    host.innerHTML = '<div class="year-plot"><svg preserveAspectRatio="none" viewBox="0 0 ' + yearDates.length + ' 40" aria-hidden="true"></svg><i class="year-off a"></i><i class="year-off b"></i><div class="year-window" title="Drag to move the selection"></div><button type="button" class="year-grip a" role="slider" aria-label="First day"></button><button type="button" class="year-grip b" role="slider" aria-label="Last day"></button><i class="year-day" title="Replay day"></i></div><div class="year-months"></div>';
    this.plot = $('.year-plot', host);
    const daily = periodSummary(H, H[0].ms, H.at(-1).ms + HOUR, 'Daily'), top = Math.max(...daily.map(d => d.energy ?? 0));
    $('svg', host).innerHTML = daily.map((d, i) => d.valid ? '<rect x="' + (i + .12) + '" y="' + (40 - 37 * d.energy / top).toFixed(1) + '" width=".76" height="' + (37 * d.energy / top).toFixed(1) + '" fill="' + (weekdayOf(d.label) > 4 ? '#a5cfc6' : '#5fae9f') + '"/>' : '<rect x="' + i + '" y="0" width="1" height="40" fill="#fbe3bd"/>').join('');
    $('.year-months', host).innerHTML = MONTHS.map((m, i) => { const at = yearDates.findIndex(d => +d.slice(5, 7) === i + 1); return '<button type="button" style="left:' + 100 * at / yearDates.length + '%" data-month="' + i + '">' + m + '</button>'; }).join('');
    $('.year-months', host).onclick = e => {
      const m = e.target.dataset.month;
      if (m === undefined) return;
      const key = yearDates[0].slice(0, 5) + String(+m + 1).padStart(2, '0');
      onChange([yearDates.findIndex(d => d.startsWith(key)), yearDates.findLastIndex(d => d.startsWith(key)) + 1]);
    };
    this.grips = $$('.year-grip', host);
    this.grips.forEach((g, end) => {
      g.onkeydown = e => {
        const step = { ArrowLeft: -1, ArrowRight: 1, ArrowDown: -1, ArrowUp: 1, PageDown: -7, PageUp: 7, Home: -999, End: 999 }[e.key];
        if (!step) return;
        e.preventDefault();
        const next = [...ui.days];
        next[end] = end ? clamp(next[1] + step, next[0] + 1, yearDates.length) : clamp(next[0] + step, 0, next[1] - 1);
        onChange(next);
      };
    });
    this.plot.onpointerdown = e => this.drag(e);
    this.draw();
  }
  drag(e) {
    if (e.button) return;
    const n = yearDates.length, box = this.plot.getBoundingClientRect(), day = ev => clamp((ev.clientX - box.left) / box.width * n, 0, n), from = day(e), start = [...ui.days], grip = this.grips.indexOf(e.target), inside = e.target.classList.contains('year-window') && start[1] - start[0] < n;
    this.plot.setPointerCapture(e.pointerId);
    let moved = false, frame, latest;
    const apply = () => { frame = 0; this.onChange(latest); };
    this.plot.onpointermove = ev => {
      const at = day(ev), d = Math.round(at - from);
      if (!moved && Math.abs(ev.clientX - e.clientX) < 3) return;
      moved = true;
      if (grip === 0) latest = [Math.min(Math.round(at), start[1] - 1), start[1]];
      else if (grip === 1) latest = [start[0], Math.max(Math.round(at), start[0] + 1)];
      else if (inside) { const a = clamp(start[0] + d, 0, n - (start[1] - start[0])); latest = [a, a + start[1] - start[0]]; }
      else latest = [Math.floor(Math.min(from, at)), Math.max(Math.ceil(Math.max(from, at)), Math.floor(Math.min(from, at)) + 1)];
      frame ||= requestAnimationFrame(apply);
    };
    this.plot.onpointerup = this.plot.onpointercancel = () => { this.plot.onpointermove = this.plot.onpointerup = this.plot.onpointercancel = null; };
  }
  draw() {
    const n = yearDates.length, [a, b] = ui.days.map(v => 100 * v / n), set = (sel, css) => Object.assign($(sel, this.host).style, css);
    set('.year-off.a', { width: a + '%' });
    set('.year-off.b', { left: b + '%', width: 100 - b + '%' });
    set('.year-window', { left: a + '%', width: b - a + '%' });
    this.grips.forEach((g, i) => {
      g.style.left = (i ? b : a) + '%';
      const day = ui.days[i] - i;
      g.setAttribute('aria-valuemin', 0);
      g.setAttribute('aria-valuemax', n - 1);
      g.setAttribute('aria-valuenow', day);
      g.setAttribute('aria-valuetext', fullDate(yearDates[day]));
    });
    set('.year-day', { left: 100 * (yearDates.indexOf(D.date) + .5) / n + '%' });
  }
}
