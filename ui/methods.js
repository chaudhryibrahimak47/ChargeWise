/* Data & Methods: where the numbers come from, what is missing, how the tests work and where to be careful. */
const MISSING = '#e2a24b';
const quality = { days: null, day: '', step: 0 };
let dayPlot = null, dayStepPlot = null;
const hourState = r => !ok(r.energy) ? 'missing' : r.energy > 0 ? 'energy' : 'zero';
const isoDay = at => shortDate(local(at).date);

Pages.methods = {
  title: 'Data & Methods',
  status: { icon: 'shield', text: 'Measured in 2019', note: 'Demand is measured. Forecasts are scored against it. Charging schedules are simulated on top of it.' },

  mount(root) {
    const q = S.quality, end = H.at(-1).ms + HOUR, share = q.available_hours / H.length, days = quality.days ??= periodSummary(H, H[0].ms, end, 'Daily'), kinds = { energy: 0, zero: 0, missing: 0 }, tests = S.scores.filter(r => r.split === 'test');
    for (const r of H) kinds[hourState(r)]++;
    // Open on the day that shows all three kinds of hours best.
    if (!quality.day) {
      const seen = new Map();
      for (const r of H) { const n = seen.get(r.date) ?? { energy: 0, zero: 0, missing: 0 }; n[hourState(r)]++; seen.set(r.date, n); }
      quality.day = [...seen].reduce((a, b) => Math.min(...Object.values(b[1])) > Math.min(...Object.values(a[1])) ? b : a)[0];
    }
    const trust = [[1, 'Energy totals match the garage’s own records'], [1, 'Gaps are marked, never filled with zeros'], [1, 'Models are scored on days they never saw'], [1, 'Every charging strategy gets the same cars'], [0, 'One garage, one year'], [0, 'Charging results are simulated']];
    root.append(el('<div class="stack">' + pageHead('Can we trust the findings?', '<b>Yes, within clear limits.</b> Demand is measured, and <b>' + pct(share) + '</b> of all hours in 2019 have a reliable reading. Every model was judged on two months it had never seen. The charging results are a replay with assumed prices, and everything describes one garage in one year.',
      '<ul class="trust">' + trust.map(([good, text]) => '<li class="' + (good ? 'good' : 'mind') + '">' + icon(good ? 'check' : 'alert') + text + '</li>').join('') + '</ul>') +
      '<section class="kpis four" aria-label="The dataset">' + [
        { id: 'span', glyph: 'calendar', tone: 'mint', label: 'Measured period', value: days.length, unit: 'days', note: shortDate(days[0].label) + ' to ' + fullDate(days.at(-1).label), mini: miniBars(q.monthly.map(m => m.measured_kwh), COLOR.forecast, -1, '#7cc7b5'), scope: 'Energy per month, Jan to Dec', does: 'Explore the year' },
        { id: 'sessions', glyph: 'plug', tone: 'blue', label: 'Charging sessions', value: fmt(q.traces_overlapping, 0), note: 'At ' + q.stations + ' stations in one garage', mini: miniPair([{ name: 'With request', value: q.traces_overlapping - q.check.without_request, text: fmt(q.traces_overlapping - q.check.without_request, 0), color: '#4a90dc' }, { name: 'With departure', value: q.traces_overlapping - q.check.without_departure, text: fmt(q.traces_overlapping - q.check.without_departure, 0), color: '#4a90dc' }]), scope: 'Known from driver records', does: 'See what this means' },
        { id: 'usable', glyph: 'shield', tone: 'green', label: 'Usable hours', value: pct(share), note: fmt(q.available_hours, 0) + ' of ' + fmt(H.length, 0) + ' hours', mini: '<span class="state-bar" aria-hidden="true"><i class="energy" style="flex:' + kinds.energy + '"></i><i class="zero" style="flex:' + kinds.zero + '"></i><i class="missing" style="flex:' + kinds.missing + '"></i></span>', scope: 'Energy, zero and missing hours', does: 'See the gaps' },
        { id: 'scope', glyph: 'target', tone: 'violet', label: 'Forecast test', value: S.dates.length, unit: 'days', note: '24 hours ahead, from each midnight', mini: '<span class="state-bar" aria-hidden="true"><i style="flex:243;background:#d9d3f3"></i><i style="flex:61;background:#b3a6ea"></i><i style="flex:61;background:#6246cf"></i></span>', scope: 'Learn, choose, then judge', does: 'See how the test works' }
      ].map((c, i) => kpiCard({ ...c, i })).join('') + '</section>' +

      '<section class="panel" id="pipeline">' + panelHead('How does a plug‑in become a finding?', 'Six steps. Select one to see what happens and how it was checked.') +
      '<div class="flow" role="tablist" aria-label="Steps of the study">' + this.steps().map((s, i) => '<button type="button" role="tab" class="flow-step t-' + s.tone + '" id="step-' + i + '" data-step="' + i + '" aria-controls="flow-body"><span class="tile">' + icon(s.glyph) + '</span><b><em>' + (i + 1) + '</em>' + s.name + '</b><small>' + s.line + '</small></button>').join('') + '</div><div id="flow-body" role="tabpanel" tabindex="-1"></div></section>' +

      '<section class="panel" id="coverage">' + panelHead('Is anything missing?', 'Each square is one day of 2019. Darker means more energy. Select a day to see its hours.', '<div id="coverage-tools"></div>') +
      '<div class="cols wide-left"><div><div id="year-grid"></div></div><div class="day-look"><header><button type="button" class="icon-btn" data-day="-1" aria-label="Previous day" data-hint="Previous day">' + icon('prev') + '</button><h3 id="look-title"></h3><button type="button" class="icon-btn" data-day="1" aria-label="Next day" data-hint="Next day">' + icon('next') + '</button></header><div id="look-chart"></div><p id="look-note"></p></div></div>' +
      '<div class="states">' + [
        ['energy', 'Energy measured', kinds.energy, 'At least one car was drawing power.'],
        ['zero', 'Measured zero', kinds.zero, 'The garage recorded cars that day, but none drew power in this hour. Zero is a real value and counts.'],
        ['missing', 'Missing', kinds.missing, 'No reliable reading. The hour stays empty. It never counts as zero, in no total and in no score.']
      ].map(([k, name, n, text]) => '<div class="state ' + k + '"><i aria-hidden="true">' + (k === 'zero' ? '0' : '') + '</i><p><b>' + fmt(n, 0) + ' hours</b><strong>' + name + '</strong><span>' + text + '</span></p></div>').join('') + '</div>' +
      '<div class="gap-hours"><h3>When do gaps happen?</h3><p class="fine">Missing hours in 2019 by time of day</p><div id="gap-chart"></div></div><div id="gap-finding"></div></section>' +

      '<section class="panel" id="fair">' + panelHead('Were the models tested fairly?', 'The year is split by date and never shuffled') + '<div class="cols two"><div>' + splitArt(true) + '<ol class="fair-steps">' + [
        ['Learn', splitAt('training_start'), splitAt('training_end_exclusive'), 'Every model is fitted once on these days.'],
        ['Choose', splitAt('training_end_exclusive'), splitAt('validation_end_exclusive'), 'The model with the lowest error here wins.'],
        ['Judge', splitAt('validation_end_exclusive'), splitAt('test_end_exclusive'), 'Only now are the final scores read.']
      ].map(([name, a, b, text]) => '<li><b>' + name + '</b><span>' + isoDay(a) + ' to ' + isoDay(b - HOUR) + '</span><p>' + text + '</p></li>').join('') + '</ol><p class="fine">Each forecast is made at local midnight and sees only earlier hours. All ' + tests.length + ' models are scored on the same ' + fmt(tests[0].n, 0) + ' measured hours.</p></div><div><h3>Did the winner hold up?</h3><p class="fine">Average miss in kWh. ' + term('mae', 'Lower is better') + '.</p><div id="hold"></div></div></div><div id="hold-finding"></div></section>' +

      '<section class="panel" id="scores">' + panelHead('How do we score a forecast?', '<span id="scores-sub"></span>') + '<div class="score-cards" id="score-cards"></div></section>' +

      '<section class="panel" id="limits">' + panelHead('Where should we be careful?', 'Limits that change how the results may be read') + '<div class="reasons three">' + this.limits(days).map(([glyph, tone, title, text]) => '<article><h3><span class="tile t-' + tone + '">' + icon(glyph) + '</span>' + title + '</h3><p>' + text + '</p></article>').join('') + '</div></section>' +

      '<section class="panel technical" id="technical"><h2>Technical detail</h2>' + this.technical(days) + '</section>' +
      '<div class="cols two"><section class="panel" id="sources"><h2>Where does the data come from?</h2><p class="lead">ACN-Data was collected and published by Caltech. This project uses the public snapshot and did not record any data itself.</p><div class="link-list">' + [
        ['https://ev.caltech.edu/dataset.html', 'ACN-Data', 'The official dataset page at Caltech'],
        ['https://github.com/tongxin-li/ACN-Data-Static', 'ACN-Data Static', 'The snapshot used here, version ' + q.source_commit_or_hash.slice(0, 7)],
        ['https://doi.org/10.1145/3307772.3328313', 'The dataset paper', 'Lee, Li and Low, ACM e-Energy 2019']
      ].map(([url, name, text]) => '<a href="' + url + '" target="_blank" rel="noopener"><span><b>' + name + '</b><small>' + text + '</small></span>' + icon('up') + '</a>').join('') + '</div><p class="cite">Lee, Z. J., Li, T., &amp; Low, S. H. (2019). <i>ACN-Data: Analysis and applications of an open EV charging dataset.</i> ACM e-Energy ’19. doi.org/10.1145/3307772.3328313</p></section>' +
      '<section class="panel" id="downloads"><h2>Take the results with you</h2><p class="lead">The files behind every chart. Session codes are anonymous.</p><div class="link-list files">' + [
        ['hourly.csv', 'Hourly demand', 'Energy, arrivals and availability'], ['predictions_energy.csv', 'Demand forecasts', 'All models, with ranges'], ['metrics_energy.csv', 'Demand scores', 'All models, both periods'],
        ['predictions_arrivals.csv', 'Arrival forecasts', 'Cars per hour'], ['metrics_arrivals.csv', 'Arrival scores', 'All models, both periods'], ['replay_metrics.csv', 'Charging results', 'Six strategies, ' + S.dates.length + ' days'], ['data_quality.md', 'Data quality report', 'Checks and monthly coverage']
      ].map(([file, name, text]) => '<a href="../../app/static/' + file + '" download="' + file + '"><span><b>' + name + '</b><small>' + text + '</small></span><em>' + file.split('.')[1].toUpperCase() + '</em>' + icon('download') + '</a>').join('') + '</div></section></div>' +
      '<button type="button" class="next-link" data-next="overview"><span><small>Back to the start</small>When will charging demand peak?</span>' + icon('right') + '</button></div>'));

    $('#kpi-span').onclick = () => go('patterns');
    $('#kpi-sessions').onclick = () => reveal('#limits');
    $('#kpi-usable').onclick = () => reveal('#coverage');
    $('#kpi-scope').onclick = () => reveal('#fair');
    const flow = $('.flow');
    flow.onclick = e => { const b = e.target.closest('[data-step]'); if (b) this.step(+b.dataset.step); };
    flow.onkeydown = e => {
      const to = { ArrowRight: quality.step + 1, ArrowLeft: quality.step - 1, Home: 0, End: 5 }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      this.step((to + 6) % 6);
      $('#step-' + quality.step).focus();
    };
    this.step(quality.step);
    this.year(days);
    this.look();
    this.gaps();
    this.hold();
    this.scores();
  },
  refresh({ cancelled } = {}) {
    if (cancelled) return;
    this.scores();
    if (quality.step === 3) this.step(3);
  },
  leave() { dayPlot = dayStepPlot = null; },

  /* ---------- The six steps ---------- */
  steps() {
    const q = S.quality, test = m => scoreOf(m).mae, energy = H.map(r => r.energy), day = lagCorrelation(energy, 24), week = lagCorrelation(energy, 168), best = winner();
    return [
      { name: 'Measure', glyph: 'plug', tone: 'blue', line: fmt(q.traces_overlapping, 0) + ' sessions', text: 'Every charging session leaves a meter trace: the time, the power and the energy delivered so far. We use every readable trace that overlaps with 2019, from ' + q.stations + ' stations.',
        checks: ['Our totals differ from the garage’s own records by ' + fmt(100 * Math.abs(q.check.traces_kwh / q.check.records_kwh - 1), 2) + '%', fmt(100 * q.check.close) + '% of ' + fmt(q.check.sessions, 0) + ' matched sessions agree within 0.1 kWh', 'Session names are replaced by anonymous codes'], link: ['See the data sources', () => reveal('#sources')],
        title: 'Do our energy totals match the garage’s records?', draw: h => { h.innerHTML = miniPair([{ name: 'Our totals', value: q.check.traces_kwh, text: fmt(q.check.traces_kwh, 0) + ' kWh', color: '#2f86d8' }, { name: 'Their records', value: q.check.records_kwh, text: fmt(q.check.records_kwh, 0) + ' kWh', color: '#8fbbe8' }]) + '<p class="fine">Energy of ' + fmt(q.check.sessions, 0) + ' sessions that appear in both sources</p>'; } },
      { name: 'Clean', glyph: 'shield', tone: 'green', line: pct(q.available_hours / H.length) + ' of hours usable', text: 'Readings do not arrive on the hour. The energy between two readings is split across the clock hours it falls into. A broken reading marks its whole hour as missing.',
        checks: [fmt(q.invalid_intervals, 0) + ' broken meter intervals found and excluded', fmt(q.duplicate_timestamps, 0) + ' repeated time stamps removed', fmt(q.power_fallback_traces, 0) + ' traces without an energy column rebuilt from measured power'], link: ['See the gaps', () => reveal('#coverage')], title: 'Example: 6 kW from 10:20 AM to 12:10 PM', draw: h => { h.innerHTML = this.hourSplit(); } },
      { name: 'Find cycles', glyph: 'patterns', tone: 'mint', line: 'Every 24 and 168 hours', text: 'The cleaned series repeats. Demand resembles the same hour one day earlier, with a correlation of ' + fmt(day, 2) + ', and the same hour one week earlier even more, with ' + fmt(week, 2) + '. These two cycles carry the forecasts.',
        checks: ['Only pairs of measured hours are compared', 'Trend and cycles are separated with MSTL', 'Two tests check that the series is stable enough to model'], link: ['Open Demand Patterns', () => go('patterns')], title: 'How similar is demand to 1 to 7 days earlier?', draw: h => { const v = range(7).map(i => lagCorrelation(energy, 24 * (i + 1))), top = Math.max(...v); h.innerHTML = '<div class="lag-bars">' + v.map((x, i) => '<span><u><b>' + fmt(x, 2) + '</b><i style="height:' + (84 * x / top).toFixed(1) + '%;background:' + (i === 6 ? '#0b8f7a' : i === 0 ? '#57bfa6' : '#c3dfd8') + '"></i></u><small>' + (i + 1) + (i ? ' days' : ' day') + '</small></span>').join('') + '</div>'; } },
      { name: 'Forecast', glyph: 'lab', tone: 'violet', line: S.scores.filter(r => r.split === 'test').length + ' models compared', text: 'At each local midnight, every model predicts the next 24 hours from earlier demand and the calendar. Simple rules, statistical models and machine learning compete on equal terms.',
        checks: ['No forecast sees a measurement from after midnight', 'Models are fitted once and never refitted on test days', 'Each forecast comes with an 80% and a 95% range'], link: ['Open the Forecast Lab', () => go('lab')], title: shortModel(ui.model) + ' on ' + weekdayDate(D.date), draw: h => this.dayPreview(h) },
      { name: 'Judge', glyph: 'target', tone: 'orange', line: S.dates.length + ' unseen days', text: 'The winner was chosen on September and October. Only then were November and December opened. A model has to beat the simplest honest rule: copy last week.',
        checks: ['Same days and same hours for every model', 'Hours without a measurement are left out for all', shortModel(best) + ' missed by ' + fmt(100 * (1 - test(best) / test(NAIVE))) + '% less than last week’s demand'], link: ['See how the test works', () => reveal('#fair')], title: 'Average miss on unseen days, in kWh', draw: h => rankRows(h, { label: 'Average miss of four models', rows: [best, ...KEY_MODELS.filter(m => m !== best)].slice(0, 4).map(m => ({ id: m, name: shortModel(m), value: test(m), text: fmt(test(m), 2), color: m === best ? '#2a9d86' : m === NAIVE ? '#e2a24b' : '#b7c9c5', selected: m === best })) }) },
      { name: 'Decide', glyph: 'simulator', tone: 'green', line: D.policies.length + ' charging strategies', text: 'A forecast of arriving cars goes into a scheduler. Every hour it decides which car gets how much power. The plan is then replayed with the cars that were really recorded.',
        checks: ['Same cars, same ' + SITE_KW + ' kW limit and same prices for every strategy', 'The scheduler never sees a future arrival or departure', 'Savings are simulated, not measured'], link: ['Open the Charging Simulator', () => go('simulator')], title: 'Requests fully met over ' + S.dates.length + ' days', draw: h => rankRows(h, { label: 'Requests fully met by strategy', max: 1, rows: [...S.performance].sort((a, b) => b.fully_served - a.fully_served).filter(r => r.policy !== 'Uncertainty aware' && r.policy !== 'Weekly naive reservation').map(r => ({ id: r.policy, name: modelName(r.policy), value: r.fully_served, text: pct(r.fully_served, 0), color: r.policy === IMMEDIATE ? '#e2a24b' : r.policy === GUIDED ? '#2a9d86' : '#b7c9c5', selected: r.policy === GUIDED })) }) }
    ];
  },
  step(i) {
    const s = this.steps()[i];
    quality.step = i;
    dayStepPlot = null;
    $$('.flow-step').forEach((b, k) => { b.setAttribute('aria-selected', String(k === i)); b.tabIndex = k === i ? 0 : -1; });
    $('.flow').style.setProperty('--step', i);
    $('#flow-body').setAttribute('aria-labelledby', 'step-' + i);
    $('#flow-body').innerHTML = '<div class="flow-text"><h3>' + s.name + '</h3><p>' + s.text + '</p><ul class="ticks">' + s.checks.map(t => '<li>' + t + '</li>').join('') + '</ul><button type="button" class="link">' + s.link[0] + icon('right') + '</button></div><figure class="flow-proof"><figcaption>' + s.title + '</figcaption><div class="proof"></div></figure>';
    $('#flow-body .link').onclick = s.link[1];
    s.draw($('#flow-body .proof'));
  },
  // A worked example of how energy between readings is shared out over clock hours.
  hourSplit() {
    const X = h => 40 + (h - 10) * 112, Y = v => 78 - v * 5.6, from = 10 + 1 / 3, to = 12 + 1 / 6, tone = ['#8fd3c3', '#2a9d86', '#57bfa6'], parts = [[from, 11], [11, 12], [12, to]], at = h => 6 * (clamp(h, from, to) - from);
    return '<svg class="split-example" viewBox="0 -8 390 198" role="img" aria-label="A car charges at 6 kW from 10:20 AM to 12:10 PM. 4 kWh belong to the 10 AM hour, 6 to the 11 AM hour and 1 to the 12 PM hour.">' + range(4).map(i => '<line class="edge" x1="' + X(10 + i) + '" x2="' + X(10 + i) + '" y1="8" y2="168"/>').join('') +
      '<text x="46" y="8" class="cap">Meter reading</text>' + parts.map(([a, b], i) => '<path d="M' + X(a) + ',' + Y(at(a)) + 'L' + X(b) + ',' + Y(at(b)) + 'V84H' + X(a) + 'Z" fill="' + tone[i] + '" opacity=".35"/><line x1="' + X(a) + '" y1="' + Y(at(a)) + '" x2="' + X(b) + '" y2="' + Y(at(b)) + '" stroke="' + tone[i] + '" stroke-width="3" stroke-linecap="round"/>').join('') +
      parts.map(([a, b], i) => { const kwh = 6 * (b - a), x = X(10 + i) + 26; return '<rect x="' + x + '" y="' + (168 - kwh * 8.4).toFixed(1) + '" width="60" height="' + (kwh * 8.4).toFixed(1) + '" rx="4" fill="' + tone[i] + '"/><text class="val" x="' + (x + 30) + '" y="' + (161 - kwh * 8.4).toFixed(1) + '" text-anchor="middle">' + trim(kwh) + ' kWh</text>'; }).join('') + '<line class="floor" x1="40" x2="376" y1="168" y2="168"/>' + range(4).map(i => '<text x="' + X(10 + i) + '" y="185" text-anchor="' + (i === 3 ? 'end' : 'middle') + '">' + hourName(10 + i) + '</text>').join('') + '</svg>';
  },
  dayPreview(host) {
    const f = forecastDay(D, ui.model), pts = key => f.rows.map((r, x) => ({ x, y: r[key] }));
    host.innerHTML = legend([['line', COLOR.forecast, 'Forecast'], ['line', COLOR.observed, 'Measured'], ['box', '#c7f0e4', '80% range']]) + '<div></div>';
    dayStepPlot = chart(host.lastChild, {
      height: 164, margin: { l: 34, r: 8, t: 24, b: 26 }, label: 'Forecast and measured demand on ' + shortDate(D.date), x: { domain: [0, 23], ticks: (a, b, w) => timeTicks(D.start, D.start + 23 * HOUR, w).map(t => ({ ...t, at: (t.at - D.start) / HOUR })) }, y: { domain: [0, Math.max(...f.rows.map(r => Math.max(r.upper80, r.actual ?? 0))) * 1.08], ticks: 3, unit: 'kWh' },
      marks: [{ type: 'band', points: f.rows.map((r, x) => ({ x, lo: r.lower80, hi: r.upper80 })), fill: '#8fe0ca', opacity: .5, smooth: true }, { type: 'line', points: pts('actual'), color: COLOR.observed, width: 2, smooth: true }, { type: 'line', points: pts('forecast'), color: COLOR.forecast, width: 2.5, smooth: true }], snap: range(24),
      read: i => ({ title: hourSpan(local(D.start + i * HOUR).hour), rows: [{ name: 'Forecast', value: fmt(f.rows[i].forecast) + ' kWh', color: COLOR.forecast }, { name: 'Measured', value: ok(f.rows[i].actual) ? fmt(f.rows[i].actual) + ' kWh' : 'Missing', color: COLOR.observed }] })
    });
  },

  /* ---------- Coverage ---------- */
  year(days) {
    const top = Math.max(...days.map(d => d.energy ?? 0)), byDate = new Map(days.map(d => [d.label, d])), host = $('#year-grid');
    host.innerHTML = '<div class="year-map" role="grid" aria-label="Measured energy and missing hours for each day of 2019">' + S.quality.monthly.map(m => '<div class="year-row" role="row"><span role="rowheader">' + MONTHS[+m.month.slice(5) - 1] + '</span>' + range(31).map(i => {
      const date = m.month + '-' + String(i + 1).padStart(2, '0'), d = byDate.get(date);
      if (!d) return '<i></i>';
      const gone = d.expected - d.valid;
      return '<button type="button" role="gridcell" data-date="' + date + '" tabindex="' + (date === quality.day ? 0 : -1) + '" aria-selected="' + (date === quality.day) + '" class="' + (!d.valid ? 'none' : gone ? 'part' : '') + '" style="--v:' + (100 * ((d.energy ?? 0) / top) ** .85).toFixed(0) + '%" aria-label="' + shortDate(date) + ', ' + (d.valid ? fmt(d.energy, 0) + ' kWh, ' : '') + d.valid + ' of ' + d.expected + ' hours measured"></button>';
    }).join('') + '<em>' + pct(m.available / m.hours, 0) + '</em></div>').join('') + '</div>' +
      '<div class="year-key"><span class="ramp"><small>0</small><i></i><small>' + fmt(top, 0) + ' kWh a day</small></span>' + '<span><i class="part"></i>Some hours missing</span><span><i class="none"></i>No data all day</span><span class="right">% of hours usable</span></div>';
    const grid = $('.year-map', host), cell = e => e.target.closest?.('[data-date]');
    grid.onclick = e => { const b = cell(e); if (b) this.pick(b.dataset.date); };
    grid.onkeydown = e => {
      const at = cell(e)?.dataset.date, step = { ArrowLeft: -1, ArrowRight: 1 }[e.key], jump = { ArrowUp: -1, ArrowDown: 1 }[e.key];
      if (!at || (!step && !jump)) return;
      e.preventDefault();
      const to = step ? addDays(at, step) : addMonths(at.slice(0, 7), jump) + at.slice(7);
      if (byDate.has(to)) { this.pick(to); $('[data-date="' + to + '"]', grid).focus(); }
    };
    grid.onpointermove = e => {
      const b = cell(e);
      if (!b) return hideTip();
      const d = byDate.get(b.dataset.date), r = b.getBoundingClientRect();
      showTip(r.left + r.width / 2, r.top, { title: weekdayDate(d.label), rows: [{ name: 'Measured energy', value: d.valid ? fmt(d.energy, 0) + ' kWh' : 'None', color: COLOR.forecast, shape: 'box' }, { name: 'Missing hours', value: String(d.expected - d.valid), color: MISSING, shape: 'box' }], note: d.valid + ' of ' + d.expected + ' hours usable' });
    };
    grid.onpointerleave = hideTip;
    $('.day-look').onclick = e => { const b = e.target.closest('[data-day]'); if (b && byDate.has(addDays(quality.day, +b.dataset.day))) this.pick(addDays(quality.day, +b.dataset.day)); };
    chartTools($('#coverage-tools'), () => null, { zoom: false, table: () => ({ title: 'Coverage by month', note: 'Hours with a reliable reading. Missing hours are not in the energy totals.', file: 'coverage-2019', heads: ['Month', 'Hours', 'Usable', 'Missing', 'Coverage', 'Measured kWh', 'Arrivals'], rows: S.quality.monthly.map(m => [monthName(m.month, true), m.hours, m.available, m.hours - m.available, pct(m.available / m.hours), fmt(m.measured_kwh), fmt(m.arrivals, 0)]) }) });
  },
  pick(date) {
    quality.day = date;
    $$('#year-grid [data-date]').forEach(b => { const on = b.dataset.date === date; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; });
    this.look();
  },
  // One day in 24 hours. A measured zero is written as 0. A missing hour is an empty, hatched slot.
  look() {
    const rows = H.filter(r => r.date === quality.day), start = rows[0].ms, n = rows.length, top = Math.max(1, ...rows.map(r => r.energy ?? 0)) * 1.12, count = k => rows.filter(r => hourState(r) === k).length, empty = count('missing') === n;
    $('#look-title').textContent = weekdayDate(quality.day);
    dayPlot = chart('#look-chart', {
      height: 208, margin: { l: 34, r: 4, t: 26, b: 28 }, label: 'Hours of ' + weekdayDate(quality.day), x: { domain: [0, n], ticks: (a, b, w) => timeTicks(start, start + n * HOUR, w, 58).map(t => ({ ...t, at: (t.at - start) / HOUR })) }, y: { domain: [0, top], ticks: empty ? [] : 3, unit: empty ? '' : 'kWh' },
      marks: [{ type: 'raw', draw: (X, Y) => '<defs><pattern id="gap-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="#fff6e6"/><rect width="2.200" height="6" fill="#edbd76"/></pattern></defs>' + rows.map((r, i) => { const x = X(i) + 1, w = X(i + 1) - X(i) - 2, kind = hourState(r); return kind === 'missing' ? '<rect x="' + x.toFixed(1) + '" y="' + Y(top).toFixed(1) + '" width="' + w.toFixed(1) + '" height="' + (Y(0) - Y(top)).toFixed(1) + '" fill="url(#gap-hatch)" rx="2"/>' : kind === 'zero' ? '<text class="zero-mark" x="' + (x + w / 2).toFixed(1) + '" y="' + (Y(0) - 5).toFixed(1) + '" text-anchor="middle">0</text>' : ''; }).join('') + (empty ? '<rect x="' + (X(n / 2) - 54) + '" y="' + (Y(top / 2) - 16) + '" width="108" height="32" rx="16" fill="#fff"/><text class="no-day" x="' + X(n / 2) + '" y="' + (Y(top / 2) + 5) + '" text-anchor="middle">No data</text>' : '') }, { type: 'bars', points: rows.map((r, i) => ({ x: i + .5, y: r.energy > 0 ? r.energy : null })), color: '#2a9d86', ratio: .84 }],
      snap: range(n).map(i => i + .5), read: i => ({ title: hourSpan(rows[i].hour), rows: hourState(rows[i]) === 'missing' ? [] : [{ name: 'Measured', value: fmt(rows[i].energy, rows[i].energy > 0 && rows[i].energy < .1 ? 3 : 1) + ' kWh', color: '#2a9d86', shape: 'box' }], note: { missing: 'Missing. Not counted anywhere', zero: 'Measured zero. No car drew power', energy: '' }[hourState(rows[i])] })
    });
    $('#look-note').innerHTML = [['energy', 'with energy'], ['zero', 'measured zero'], ['missing', 'missing']].map(([k, t]) => '<span><b>' + count(k) + '</b> ' + t + '</span>').join('') + (n !== 24 ? '<span>' + n + '-hour day, clock change</span>' : '');
  },
  gaps() {
    const gone = Array(24).fill(0), measured = sum(H.map(r => r.energy ?? 0)), lost = S.quality.summed_allocated_kwh - measured;
    for (const r of H) if (!ok(r.energy)) gone[r.hour]++;
    const busy = sum(gone.slice(8, 18)) / sum(gone);
    chart('#gap-chart', { height: 150, margin: { l: 34, r: 4, t: 24, b: 28 }, label: 'Missing hours by time of day', x: { domain: [-.5, 23.5], ticks: (a, b, w) => range(w < 420 ? 4 : 8).map(i => { const at = i * (w < 420 ? 6 : 3); return { at, label: hourName(at) }; }), center: true }, y: { domain: [0, Math.max(...gone) * 1.1], ticks: 3, unit: 'Hours', start: true }, marks: [{ type: 'bars', points: gone.map((y, x) => ({ x, y, color: x >= 8 && x < 18 ? MISSING : '#f0d3a6' })), color: MISSING, ratio: .74 }], snap: range(24), read: i => ({ title: hourSpan(i), rows: [{ name: 'Missing', value: plural(gone[i], 'hour'), color: MISSING, shape: 'box' }], note: 'Out of ' + H.filter(r => r.hour === i).length + ' days' }) });
    $('#gap-finding').innerHTML = finding('<b>Gaps are not random.</b> ' + pct(busy, 0) + ' of them fall between 8 AM and 6 PM, when many cars are connected and one broken reading marks the whole hour. The hours left out hold ' + fmt(lost, 0) + ' kWh of recorded energy, ' + pct(lost / S.quality.summed_allocated_kwh, 0) + ' of the year. The totals in this app are therefore slightly too low.', 'warn');
  },

  /* ---------- Fair test ---------- */
  hold() {
    const at = (split, m) => S.scores.find(r => r.split === split && r.model === m).mae, all = S.scores.filter(r => r.split === 'test').map(r => r.model), rows = [...new Set([winner(), ...KEY_MODELS])].map(m => ({ m, a: at('validation', m), b: at('test', m) })).sort((x, y) => x.b - y.b), top = Math.max(...rows.flatMap(r => [r.a, r.b])) * 1.05, best = winner(), worse = all.filter(m => at('test', m) > at('validation', m)).length, first = split => all.reduce((x, y) => at(split, y) < at(split, x) ? y : x);
    $('#hold').innerHTML = '<div class="hold">' + rows.map(r => { const c = r.m === best ? COLOR.forecast : r.m === NAIVE ? COLOR.amber : '#6f8a92', x = v => (100 * v / top).toFixed(1) + '%'; return '<div style="--c:' + c + '"><span>' + shortModel(r.m) + '</span><i><u style="left:' + x(Math.min(r.a, r.b)) + ';width:' + x(Math.abs(r.a - r.b)) + '"></u><b class="ring" style="left:' + x(r.a) + '"></b><b style="left:' + x(r.b) + '"></b></i><em>' + fmt(r.a) + ' → ' + fmt(r.b) + '</em></div>'; }).join('') + '</div>' + legend([['ring', COLOR.forecast, 'Choosing, Sep and Oct'], ['dot', COLOR.forecast, 'Judging, Nov and Dec']]);
    $('#hold-finding').innerHTML = finding('<b>' + (first('test') === best ? shortModel(best) + ' had the lowest error in both periods.' : shortModel(best) + ' won the choosing period, but ' + shortModel(first('test')) + ' had the lowest final error.') + '</b> It missed by ' + fmt(at('validation', best), 2) + ' kWh in September and October and by ' + fmt(at('test', best), 2) + ' kWh in November and December. ' + worse + ' of ' + all.length + ' models did worse in the final period, which includes Thanksgiving and the winter break.');
  },

  /* ---------- Scores, explained with the selected day ---------- */
  scores() {
    const best = winner(), f = forecastDay(D, best), s = scoreOf(best), seen = f.rows.map((r, i) => ({ ...r, i, miss: r.forecast - r.actual })).filter(r => ok(r.actual)), full = seen.length === 24, W = 240, T = 96, top = Math.max(...f.rows.map(r => Math.max(r.forecast, r.actual ?? 0, r.upper80))) * 1.04 || 1, X = i => 6 + i * (W - 12) / 23, Y = v => T - 5 - v / top * (T - 14),
      path = key => segments(f.rows.map((r, i) => ({ x: i, y: r[key] }))).map(p => smoothPath(p, X, Y)).join(''), line = (key, color, width = 2, more = '') => '<path d="' + path(key) + '" fill="none" stroke="' + color + '" stroke-width="' + width + '"' + more + '/>', base = '<line x1="0" x2="' + W + '" y1="' + (T - 5) + '" y2="' + (T - 5) + '" stroke="#cfdcd9"/>', both = line('actual', COLOR.observed) + line('forecast', COLOR.forecast, 2.4),
      pic = (body, name) => '<svg viewBox="0 0 ' + W + ' ' + T + '" role="img" aria-label="' + name + '">' + base + body + '</svg>', a = seen.length ? seen.reduce((x, y) => y.actual > x.actual ? y : x).i : -1, p = f.peak, amber = COLOR.amber, inside = seen.filter(r => r.actual >= r.lower80 && r.actual <= r.upper80).length, day = shortDate(D.date),
      band = '<path d="' + smoothPath(f.rows.map((r, x) => ({ x, y: r.upper80 })), X, Y) + smoothPath(f.rows.map((r, x) => ({ x, y: r.lower80 })).reverse(), X, Y).replace('M', 'L') + 'Z" fill="#c9ebe2" opacity=".8"/>', mark = (d, extra = '') => '<path d="' + d + '" stroke="' + amber + '" stroke-width="2" fill="none"' + extra + '/>';
    $('#scores-sub').innerHTML = !seen.length ? weekdayDate(D.date) + ' has no measurements, so only the forecast is drawn. Choose another day to see the scores at work.' : 'Drawn with ' + shortModel(best) + ' and the measured demand of ' + weekdayDate(D.date) + '. Test scores cover all ' + S.dates.length + ' days.' + (seen.length && !full ? ' A peak is only scored when all 24 hours were measured.' : '');
    // Squares for the largest misses, far enough apart to stay readable.
    const worst = [];
    for (const r of [...seen].sort((x, y) => Math.abs(y.miss) - Math.abs(x.miss))) if (worst.length < 3 && worst.every(w => Math.abs(w.i - r.i) > 3)) worst.push(r);
    const cards = [
      ['mae', 'Average miss', 'MAE', 'How far the forecast is off in a typical hour.', pic(seen.map(r => mark('M' + X(r.i).toFixed(1) + ',' + Y(r.actual).toFixed(1) + 'V' + Y(r.forecast).toFixed(1), ' opacity=".85"')).join('') + both, 'Vertical distance between forecast and measurement in every hour'), fmt(f.mae, 2) + ' kWh', fmt(s.mae, 2) + ' kWh', '(1/n) Σ |y − ŷ|'],
      ['rmse', 'Big misses', 'RMSE', 'Like the average miss, but one large error counts more than several small ones.', pic(worst.map(r => { const h = Math.abs(Y(r.actual) - Y(r.forecast)), x = X(r.i); return '<rect x="' + (x + h > W ? x - h : x).toFixed(1) + '" y="' + Math.min(Y(r.actual), Y(r.forecast)).toFixed(1) + '" width="' + h.toFixed(1) + '" height="' + h.toFixed(1) + '" fill="' + amber + '" fill-opacity=".22" stroke="' + amber + '" stroke-width="1.500"/>'; }).join('') + both, 'Squares over the largest misses'), fmt(Math.sqrt(mean(seen.map(r => r.miss ** 2))), 2) + ' kWh', fmt(s.rmse, 2) + ' kWh', '√( (1/n) Σ (y − ŷ)² )'],
      ['peakmae', 'Peak size', 'Peak error', 'How far the highest predicted hour is from the highest measured hour.', pic(both + (seen.length ? mark('M0,' + Y(f.rows[a].actual).toFixed(1) + 'H' + W, ' stroke-dasharray="4 4"') + mark('M0,' + Y(f.peakKw).toFixed(1) + 'H' + W, ' stroke-dasharray="4 4"') + mark('M' + (W - 14) + ',' + Y(f.rows[a].actual).toFixed(1) + 'V' + Y(f.peakKw).toFixed(1), ' stroke-width="4"') : ''), 'Height difference between the two peaks'), full ? fmt(Math.abs(f.rows[a].actual - f.peakKw), 1) + ' kW' : '', fmt(s.peak_mae, 1) + ' kW', '| max y − max ŷ |'],
      ['timing', 'Peak time', 'Timing error', 'How many hours lie between the predicted and the measured peak.', pic(both + (seen.length ? mark('M' + X(a).toFixed(1) + ',4V' + (T - 5), ' stroke-dasharray="4 4"') + mark('M' + X(p).toFixed(1) + ',4V' + (T - 5), ' stroke-dasharray="4 4"') + mark('M' + X(a).toFixed(1) + ',9H' + X(p).toFixed(1), ' stroke-width="4"') : ''), 'Hours between the two peaks'), full ? plural(Math.abs(a - p), 'hour') : '', fmt(s.peak_timing_mae_hours) + ' hours', '| argmax y − argmax ŷ |'],
      ['interval', 'Honest range', 'Coverage', 'How often the measured value lies inside the 80% range. The target is 80%.', pic(band + line('forecast', COLOR.forecast, 1.6) + seen.map(r => { const hit = r.actual >= r.lower80 && r.actual <= r.upper80; return '<circle cx="' + X(r.i).toFixed(1) + '" cy="' + Y(r.actual).toFixed(1) + '" r="' + (hit ? 2.6 : 3.6) + '" fill="' + (hit ? COLOR.observed : amber) + '"/>'; }).join(''), 'Measured points inside and outside the range'), seen.length ? inside + ' of ' + seen.length : '', pct(s.coverage80), 'share of lower ≤ y ≤ upper']
    ];
    $('#score-cards').innerHTML = cards.map(([key, name, short, text, art, now, all, math]) => '<article>' + art + '<h3>' + name + '<small>' + term(key, short) + '</small></h3><p>' + text + '</p><dl><div><dt>' + day + '</dt><dd>' + (seen.length ? now || 'Not scored' : 'No data') + '</dd></div><div><dt>All test days</dt><dd>' + all + '</dd></div></dl><code>' + math + '</code></article>').join('');
  },

  /* ---------- Limits ---------- */
  limits(days) {
    const q = S.quality, best = winner(), s = scoreOf(best), hard = S.dates.map((date, i) => ({ date, mae: S.dailyErrors[best][i][0], n: S.dailyErrors[best][i][2] })).filter(d => d.n).sort((a, b) => b.mae - a.mae).slice(0, 3).map(d => d.date).sort();
    return [
      ['pin', 'mint', 'One garage, one year', 'All data comes from ' + q.stations + ' stations at one university garage in 2019. A yearly cycle cannot be learned from a single year, and another garage may behave differently.'],
      ['car', 'blue', 'Charging is simulated', 'Arrivals and departures are recorded. The ' + SITE_KW + ' kW limit, the prices and the schedules are assumptions. No result here is a measured saving.'],
      ['user', 'violet', 'Some requests are estimated', fmt(q.check.without_request, 0) + ' of ' + fmt(q.traces_overlapping, 0) + ' sessions have no driver request and ' + fmt(q.check.without_departure, 0) + ' have no recorded departure. Typical values from January to August fill in.'],
      ['alert', 'orange', 'Gaps fall in busy hours', 'More connected cars mean more chances for a broken reading. Missing hours are left out of totals and scores, so busy hours are slightly under-represented.'],
      ['shield', 'green', 'Ranges are a little narrow', 'The 80% range caught ' + pct(s.coverage80, 0) + ' of the test hours and the 95% range ' + pct(s.coverage95, 0) + '. The end of the year was less regular than the autumn that set the ranges.'],
      ['calendar', 'amber', 'Holidays are hard', 'The largest misses came on ' + hard.map(d => shortDate(d)).join(', ').replace(/, ([^,]*)$/, ' and $1') + '. One year holds each holiday only once, so a model can hardly learn them.']
    ];
  },

  technical(days) {
    const q = S.quality, off = days.filter(d => !d.valid), models = S.scores.filter(r => r.split === 'test').sort((a, b) => a.mae - b.mae), before = m => S.scores.find(r => r.split === 'validation' && r.model === m), arrive = S.experiment.arrivals, code = (text, note) => '<div class="command"><span>' + note + '</span><code>' + text + '</code></div>';
    return more('How the raw readings become hourly demand', '<ul class="ticks"><li>Times are stored in UTC and shown in Pacific time. March 10 has 23 hours and November 3 has 25.</li><li>The energy between two readings is spread evenly over the time between them and added to the clock hours it touches.</li><li>An interval counts as broken if its two readings lie more than 5 minutes apart, if the energy falls, or if it rises faster than 30 kW plus a tolerance of 0.1 kWh.</li><li>A broken interval marks every hour it touches as missing. If the meter shows the same value before and after, no energy is in question and the hour stays usable.</li><li>A counter that jumps back to zero at the end of a session is normal and ignored.</li><li>A day without any trace is missing from start to end. In 2019 this happened ' + (off.length === 1 ? 'once, on ' + shortDate(off[0].label) : plural(off.length, 'time')) + '.</li><li>' + plural(q.unreadable, 'recording') + ' from 2019 held too little data to use and were left out.</li></ul>') +
      more('Models and their settings', modelSettings() + '<p>XGBoost sees the demand 1, 2, 3, 24, 48 and 168 hours before the forecast starts, the average and spread of the last 6, 24 and 168 hours, the number of hours ahead, the time of day and week, weekends and California public holidays. Negative forecasts are set to zero for every model.</p><p>Missing past hours are filled from one week, one day or one hour earlier, never from the future. Missing hours of the forecast day are left out of every score.</p>') +
      more('Validation and test scores', tableHTML(['Model', 'Validation MAE', 'Test MAE', 'Test RMSE', 'Peak size, kW', 'Peak time, h', '80% range', '95% range'], models.map(r => [modelName(r.model), fmt(before(r.model).mae, 2), fmt(r.mae, 2), fmt(r.rmse, 2), fmt(r.peak_mae, 1), fmt(r.peak_timing_mae_hours, 1), pct(r.coverage80, 0), pct(r.coverage95, 0)])) + '<p>All values in kWh unless noted. The charging strategies use a separate forecast of arriving cars. Its winner is also ' + shortModel(arrive.winner) + ', with an average miss of ' + fmt(arrive.test_mae, 2) + ' cars per hour against ' + fmt(arrive.weekly_naive_test_mae, 2) + ' for last week’s arrivals.</p>') +
      more('How the prediction ranges are made', '<p class="formula">range<sub>h</sub> = ŷ<sub>h</sub> ± q<sub>h</sub>, &ensp; q<sub>h</sub> = 80% quantile of | y − ŷ | in September and October, h hours ahead</p><p>Each model and each hour ahead has its own width. The lower end is never below zero. The November and December coverage was not used to adjust the width.</p>') +
      more('Cycles, trend and stability tests', '<p>MSTL separates the series into a trend, a 24-hour cycle, a 168-hour cycle and a remainder. The Fourier models describe the same cycles with sine and cosine waves. An ADF and a KPSS test check whether the level of the series drifts.</p><button type="button" class="link" data-next="patterns">See the results on Demand Patterns' + icon('right') + '</button>') +
      more('How charging is optimized', optimizerNotes()) + more('What the charging replay assumes', assumptionNotes()) +
      more('How to reproduce everything', code('.\\.venv\\Scripts\\python.exe -m chargewise.pipeline', 'Rebuild hourly data, forecasts and schedules from the raw files') + code('.\\.venv\\Scripts\\python.exe -m unittest discover -s tests -v', 'Run the tests') + code('.\\.venv\\Scripts\\python.exe -m streamlit run app.py --server.address 127.0.0.1 --server.port 8516', 'Open this app') + '<ul class="ticks"><li>Version of the source data <code>' + q.source_commit_or_hash.slice(0, 12) + '</code></li><li>Fingerprint of the hourly table <code>' + S.experiment.hourly_sha256.slice(0, 16) + '</code></li><li>XGBoost always starts from the same random seed, 473.</li><li>Opening the app never downloads data and never trains a model.</li></ul>');
  }
};
