/* Forecast Lab: fifteen models, one test, and where the best one still misses. */
Object.assign(ui, { metric: 'mae', explain: false, every: false, lens: 'size', parts: [true, true, true], waves: 2 });
const METRICS = {
  mae: { key: 'mae', text: 'Average miss', unit: 'kWh', d: 2, term: 'mae', name: 'Mean absolute error', best: 'the smallest average miss' },
  rmse: { key: 'rmse', text: 'Large misses', unit: 'kWh', d: 2, term: 'rmse', name: 'Root mean squared error', best: 'the lowest score when large misses count more' },
  peak: { key: 'peak_mae', text: 'Peak size', unit: 'kW', d: 1, term: 'peakmae', name: 'Peak size error', best: 'the closest peak size' },
  timing: { key: 'peak_timing_mae_hours', text: 'Peak timing', unit: 'hours', d: 1, term: 'timing', name: 'Peak timing error', best: 'the closest peak hour' }
};
const METHODS = [
  { model: 'Daily naive', idea: 'Copy yesterday', how: 'Tomorrow at 10 AM will look like today at 10 AM. On Mondays it copies a Sunday.', uses: k => k <= 24 ? 2 : 0 },
  { model: NAIVE, idea: 'Copy the same day last week', how: 'Keeps weekdays and weekends apart without any fitting. This is the benchmark.', uses: k => k > 144 ? 2 : 0 },
  { model: 'Holt-Winters', idea: 'Keep a running average', how: 'Updates a level and a 24-hour profile every hour, so recent days count more. It has no weekly cycle.', uses: k => k <= 48 ? 2 : k <= 120 ? 1 : 0 },
  { model: 'SARIMA (1,0,0)(1,0,0,24)', idea: 'Correct from recent hours', how: 'Combines the last hour with the same hour yesterday, then drifts back to the average. No weekly cycle here.', uses: k => k <= 25 ? 2 : 0 },
  { model: 'Fourier + calendar (3,3)', idea: 'Draw the week with waves', how: 'Adds three daily and three weekly waves to weekend and holiday flags. Only the last hour adjusts it.', uses: k => k === 1 ? 2 : 0 },
  { model: 'XGBoost direct', idea: 'Learn rules from examples', how: '140 small decision trees combine recent hours, yesterday, last week, rolling averages and the calendar.', uses: k => [1, 2, 3, 24, 48, 168].includes(k) ? 2 : 1 }
];
const PARTS = [
  ['Daily waves', 'Repeat every 24 hours', '#00856f'], ['Weekly waves', 'Repeat every 168 hours', '#4a78c9'], ['Calendar flags', 'Weekend and holiday', '#a24b8f']
];
// Each on/off combination is a regression that was fitted and scored on the same test hours.
function regressionName([daily, weekly, flags], waves = 2) {
  if (daily && weekly && flags) return waves === 2 ? 'Fourier + calendar' : 'Fourier + calendar (' + waves + ',' + waves + ')';
  return daily && weekly ? 'Fourier daily + weekly' : daily && flags ? 'Fourier daily + calendar' : weekly && flags ? 'Fourier weekly + calendar' : daily ? 'Fourier daily' : weekly ? 'Fourier weekly' : flags ? 'Calendar AR(1)' : 'AR(1)';
}
const splitAt = key => Date.parse(S.experiment.energy.split[key].replace(' ', 'T'));
const byHourOf = model => S.errors.filter(r => r.model === model).sort((a, b) => a.horizon - b.horizon);
const hourSpan = h => hourName(h) + ' to ' + hourName((h + 1) % 24);

let labPlot, labErrors, labRival;
Pages.lab = {
  title: 'Forecast Lab',
  status: { icon: 'history', text: 'Held-out test', note: 'Scores come from November and December 2019. No model was fitted or chosen on those months.' },

  mount(root) {
    const best = winner(), score = scoreOf(best), base = scoreOf(NAIVE), tests = S.scores.filter(r => r.split === 'test'), cut = 1 - score.mae / base.mae, beat = tests.filter(r => r.mae < base.mae - 1e-9).length,
      won = S.dailyErrors[best].map((r, i) => r[2] ? r[0] < S.dailyErrors[NAIVE][i][0] : null), played = won.filter(w => w !== null).length, wins = won.filter(Boolean).length,
      checked = S.scores.filter(r => r.split === 'validation').sort((a, b) => a.mae - b.mae);
    if (ui.explain) { ui.metric = 'mae'; ui.model = best; }
    if (ui.rival === ui.model) ui.rival = ui.model === NAIVE ? best : NAIVE;
    root.append(el('<div class="stack">' + pageHead('Which model predicts demand best?', '<b>' + shortModel(best) + '</b> misses by <b>' + fmt(score.mae, 2) + ' kWh</b> in an average hour, ' + (cut > 0 ? fmt(100 * cut) + '% less than repeating last week. ' : 'which is not better than repeating last week. ') + (beat === 1 ? 'It is the only one of ' + tests.length + ' models that beats that simple rule.' : beat + ' of ' + tests.length + ' models beat that simple rule.'), splitArt()) +
      '<section class="kpis four" aria-label="Test results">' + [
        { id: 'chosen', glyph: 'trophy', tone: 'violet', label: 'Best model', value: shortModel(best), note: 'Lowest error in September and October', mini: miniBars(checked.map(r => r.mae), '#6246cf', checked.findIndex(r => r.model === best), '#d3cbf8') + '<span class="mini-cap">Validation error, ' + checked.length + ' models</span>', scope: 'Chosen before the test', kind: 'test', does: 'Show its forecast' },
        { id: 'miss', glyph: 'target', tone: 'mint', label: 'Average miss', value: fmt(score.mae, 2), unit: 'kWh', note: 'Averaged over ' + fmt(score.n, 0) + ' measured hours', mini: miniPair([{ name: shortModel(best), value: score.mae, text: fmt(score.mae, 2), color: COLOR.forecast }, { name: 'Last week', value: base.mae, text: fmt(base.mae, 2), color: '#dca55a' }]), scope: 'Nov–Dec test, kWh', kind: 'test', does: 'Go to the ranking' },
        { id: 'gain', glyph: 'leaf', tone: 'green', label: 'Better than last week', value: fmt(100 * cut) + '%', note: 'Closer on ' + wins + ' of ' + played + ' measured days', mini: '<span class="mini-days">' + won.map(w => '<i class="' + (w === null ? 'none' : w ? 'yes' : 'no') + '"></i>').join('') + '</span><span class="mini-cap">Each day, November to December</span>', scope: 'Nov–Dec test', kind: 'test', does: 'Go to the day-by-day view' },
        { id: 'caught', glyph: 'eye', tone: 'blue', label: '80% range', value: pct(score.coverage80), note: 'Of measured hours fell inside', mini: '<span class="hit"><i style="width:' + (100 * score.coverage80).toFixed(1) + '%;background:#6aa9e6"></i><u style="left:80%"></u><em>Target 80%</em></span>', scope: 'Nov–Dec test', kind: 'test', does: 'Go to the range check' }
      ].map((c, i) => kpiCard({ ...c, i })).join('') + '</section>' +
      '<section class="panel" id="rank-panel">' + panelHead('How far off is each model?', 'Every model is scored on the same ' + fmt(score.n, 0) + ' hours it never saw. Shorter is better.', '<div id="metric-pick"></div><div id="every-pick"></div>') + '<div class="cols wide-left"><div><div id="rank"></div><div id="rank-finding"></div></div><aside class="why" id="why" aria-live="polite"></aside></div></section>' +
      '<section class="panel" id="timeline-panel">' + panelHead('Where does the forecast miss?', 'Compare two forecasts for the same day, then check them against the meter.') +
      '<div class="controls"><div id="lab-model"></div><div id="lab-rival"></div><div id="lab-band"></div><div id="lab-reveal"></div></div><div class="chart-row"><div id="lab-legend"></div><div><button type="button" class="btn small" id="lab-peak">' + icon('focus') + 'Inspect the peak</button><div id="lab-tools"></div></div></div><div id="lab-chart"></div>' +
      '<div class="error-view"><div id="lab-errors"></div><p class="error-note" id="error-note"><b>Error for each hour</b>Above zero, the forecast was too high. Below zero, it was too low.</p><button type="button" class="cta" id="lab-show">' + icon('eye') + '<span><b>Reveal actuals</b> to see the error of every hour</span></button></div><div id="lab-finding"></div>' +
      '<div class="days-head"><div><h3>Average miss on every test day</h3><div id="days-legend"></div></div><div class="presets" id="day-picks"></div></div><div id="lab-days"></div><div id="days-finding"></div></section>' +
      '<section class="panel" id="methods-panel">' + panelHead('How does each method think?', 'Six ideas, one day. Green is each forecast for <b id="methods-day"></b>. The strips show which of the last 168 hours a method uses.') + '<div class="methods" id="methods"></div></section>' +
      '<section class="panel" id="fourier-panel">' + panelHead('What does each part of the pattern add?', 'Switch parts of the ' + term('fourier', 'wave model') + ' on and off. Every combination was fitted and tested.', '<div id="waves-pick"></div>') + '<div class="switches" id="switches"></div><div class="cols wide-left"><div><div id="week-legend"></div><div id="week-shape"></div></div><div><h3 class="sub">Test error as parts are added</h3><div id="ladder"></div></div></div><div id="fourier-finding"></div></section>' +
      '<div class="cols two"><section class="panel column" id="hours-panel">' + panelHead('Which hours are hardest?', 'Average over all test days, by hour of the day', '<div id="lens-pick"></div>') + '<div id="hours-legend"></div><div id="hours"></div><div id="hours-finding"></div></section>' +
      '<section class="panel column" id="range-panel">' + panelHead('Can we trust the range?', 'An honest ' + term('interval', '80% range') + ' catches 80% of what happens', '<div id="range-pick"></div>') + '<div id="range-legend"></div><div id="range"></div><div id="range-finding"></div></section></div>' +
      '<section class="insight"><span class="tile t-mint">' + icon('target') + '</span><div><h2>What the best model improves, and what is left</h2><p id="takeaway"></p></div><button type="button" class="btn" id="hardest">See the hardest day' + icon('right') + '</button></section>' +
      '<section class="panel technical"><h2>Technical detail</h2>' +
      more('How the test stays fair', '<p>Time runs in one direction, so the data is split by date and never shuffled.</p>' + splitArt(true) + '<ul class="ticks"><li>Every model is fitted once, on January to August, and then stays fixed.</li><li>The winner is the model with the lowest error in September and October. The November and December scores were read afterwards.</li><li>Forecasts are issued at local midnight for the next 24 hours, using only measurements from before midnight.</li><li>Missing past hours are filled from earlier hours only. Missing future hours are left out of every score.</li><li>The width of each range comes from September and October errors at the same lead time.</li></ul>') +
      more('Do the errors still hold a pattern?', '<p>' + term('acf', 'Autocorrelation') + ' of the hourly test errors of ' + shortModel(best) + '. If a model had used everything predictable, these bars would stay inside the dashed band.</p><div id="lab-acf"></div><p id="lab-acf-note"></p>', 'acf-lab') +
      more('How each score is calculated', '<p class="formula">MAE = (1/n) Σ |y<sub>t</sub> − ŷ<sub>t</sub>| &emsp; RMSE = √( (1/n) Σ (y<sub>t</sub> − ŷ<sub>t</sub>)² )</p><p>The peak size error is | max(y) − max(ŷ) | for one day. The peak timing error is the number of hours between the two maxima. Both use only days with all 24 hours measured, ' + S.dailyErrors[best].filter(r => r[2] === 24).length + ' of ' + S.dates.length + '.</p>') +
      more('Model settings', modelSettings()) +
      more('Scores of all ' + tests.length + ' models', '<div id="all-scores"></div>') + '</section>' +
      nextLink('simulator', 'Can forecasts help us charge smarter?') + '</div>'));

    segmented($('#metric-pick'), { label: 'Score', options: Object.entries(METRICS).map(([value, m]) => ({ value, text: m.text })), value: ui.metric, onChange: v => { ui.metric = v; this.ranking(); } });
    toggle($('#every-pick'), { label: 'All ' + tests.length + ' models', value: ui.every, onChange: v => { ui.every = v; this.ranking(); } });
    this.modelMenu = menu($('#lab-model'), { label: 'Model', options: modelOptions(), value: ui.model, onChange: m => this.pick(m) });
    this.rivalMenu = menu($('#lab-rival'), { label: 'Compare with', options: [...modelOptions(), { value: null, text: 'No comparison' }], value: ui.rival, onChange: m => { if (m === ui.model) { ui.model = ui.rival ?? NAIVE; this.modelMenu.set(ui.model); } ui.rival = m; this.models(); } });
    segmented($('#lab-band'), { label: 'Prediction interval', options: [{ value: 80, text: '80%' }, { value: 95, text: '95%' }, { value: 0, text: 'Off' }], value: ui.band, onChange: b => { ui.band = b; this.timeline(); this.range(); }, showLabel: true });
    $('#lab-band .field-label').innerHTML = term('interval', 'Interval');
    this.revealSwitch = toggle($('#lab-reveal'), { label: 'Reveal actuals', value: ui.reveal, onChange: v => this.setReveal(v) });
    chartTools($('#lab-tools'), () => labPlot, { table: () => forecastTable(labRival) });
    $('#lab-show').onclick = () => this.setReveal(true);
    $('#lab-peak').onclick = () => this.inspect();
    segmented($('#waves-pick'), { label: 'Waves per cycle', options: [1, 2, 3].map(n => ({ value: n, text: String(n) })), value: ui.waves, showLabel: true, onChange: n => { ui.waves = n; ui.parts = [true, true, true]; this.fourier(); } });
    segmented($('#lens-pick'), { label: 'Show', options: [{ value: 'size', text: 'Size of the miss' }, { value: 'side', text: 'Too high or too low' }], value: ui.lens, onChange: v => { ui.lens = v; this.hours(); } });
    this.rangePick = segmented($('#range-pick'), { label: 'Interval', options: [{ value: 80, text: '80%' }, { value: 95, text: '95%' }], value: ui.band || 80, onChange: v => { this.level = v; this.range(); } });
    $('#kpi-chosen').onclick = () => { this.pick(best); reveal('#timeline-panel'); };
    $('#kpi-miss').onclick = () => reveal('#rank-panel');
    $('#kpi-gain').onclick = () => { ui.model = best; ui.rival = NAIVE; this.modelMenu.set(best); this.rivalMenu.set(NAIVE); this.models(); reveal($('.days-head')); };
    $('#kpi-caught').onclick = () => reveal('#range-panel');
    $('#acf-lab').ontoggle = () => this.leftovers();
    this.level = ui.band || 80;
    this.scores();
    this.takeaway();
    this.fourier();
    this.models();
    if (ui.explain) {
      ui.explain = false;
      setTimeout(() => $('#why')?.classList.add('flash'), calm.matches ? 0 : 900);
    }
  },
  refresh({ dateChanged } = {}) {
    if (!dateChanged) return;
    this.why();
    this.timeline();
    this.days();
    this.methods();
  },
  leave() { labPlot = labErrors = null; },

  pick(model) {
    if (model === ui.rival) ui.rival = ui.model === model ? null : ui.model;
    if (ui.rival === model) ui.rival = model === NAIVE ? winner() : NAIVE;
    ui.model = model;
    this.modelMenu.set(model);
    this.rivalMenu.set(ui.rival);
    this.models();
  },
  models() {
    this.ranking();
    this.timeline();
    this.days();
    this.methods();
    this.hours();
    this.range();
  },
  setReveal(on) {
    ui.reveal = on;
    this.revealSwitch.set(on);
    this.timeline();
    this.methods();
  },

  /* ---------- Ranking ---------- */
  ranking() {
    const m = METRICS[ui.metric], all = S.scores.filter(r => r.split === 'test').sort((a, b) => a[m.key] - b[m.key]), base = scoreOf(NAIVE)[m.key], best = all[0], chosen = winner(),
      shown = ui.every ? all : all.filter(r => KEY_MODELS.includes(r.model) || r.model === ui.model || r === best), beat = all.filter(r => r[m.key] < base - 1e-9).length;
    rankRows($('#rank'), {
      label: m.name + ' of each model', rule: { value: base, label: 'Weekly naïve benchmark, ' + fmt(base, m.d) + ' ' + m.unit }, onPick: id => this.pick(id),
      rows: shown.map(r => ({ id: r.model, name: shortModel(r.model), value: r[m.key], text: fmt(r[m.key], m.d), tag: r.model === chosen ? 'Chosen on validation' : r.model === NAIVE ? 'Benchmark' : '', color: r.model === chosen ? COLOR.forecast : r.model === NAIVE ? '#dca55a' : '#b4c8c3', selected: r.model === ui.model }))
    });
    const gap = 100 * (1 - best[m.key] / base);
    $('#rank-finding').innerHTML = finding('<b>' + shortModel(best.model) + '</b> has ' + m.best + ': ' + fmt(best[m.key], m.d) + ' ' + m.unit + (gap > 0 ? ', ' + fmt(gap, 0) + '% below the benchmark. ' : '. ') + (beat === 1 ? 'No other model beats “repeat last week” on this score.' : beat ? beat + ' of ' + all.length + ' models beat “repeat last week” on this score.' : 'Nothing beats “repeat last week” on this score.') + (best.model !== chosen ? ' ' + shortModel(chosen) + ', chosen on validation, ranks ' + (all.findIndex(r => r.model === chosen) + 1) + ' of ' + all.length + '.' : ''));
    this.why();
  },
  // The chosen score, explained with a real hour or a real peak from the selected day.
  why() {
    const m = METRICS[ui.metric], all = S.scores.filter(r => r.split === 'test').sort((a, b) => a[m.key] - b[m.key]), row = scoreOf(ui.model), base = scoreOf(NAIVE)[m.key], f = forecastDay(D, ui.model), day = shortDate(D.date), change = 100 * (row[m.key] / base - 1),
      pair = (a, b, unit) => miniPair([{ name: 'Forecast', value: a, text: fmt(a), color: COLOR.forecast }, { name: 'Measured', value: b, text: fmt(b), color: COLOR.observed }], ' ' + unit), rank = all.indexOf(row) + 1;
    let example, result;
    if (f.measuredPeak === null) example = '<p>' + day + ' has no measurements, so there is no example to show. Choose another day.</p>';
    else if (ui.metric === 'timing') {
      const gap = Math.abs(f.peak - f.measuredPeak);
      example = '<h4>One example: the peak on ' + day + '</h4><span class="mini-hours">' + range(24).map(h => '<i class="' + (h === f.peak && h === f.measuredPeak ? 'both' : h === f.peak ? 'a' : h === f.measuredPeak ? 'b' : '') + '"></i>').join('') + '</span><p class="why-key"><span><i class="key box" style="--c:' + COLOR.forecast + '"></i>Forecast ' + timeName(f.peakMs) + '</span><span><i class="key box" style="--c:' + COLOR.observed + '"></i>Measured ' + timeName(D.start + f.measuredPeak * HOUR) + '</span></p><p class="why-sum">' + (gap ? '<b>' + plural(gap, 'hour') + '</b> apart' : '<b>Same hour</b>') + '</p>';
      result = 'Do this for every complete test day and take the average:';
    } else {
      const at = ui.metric === 'mae' ? f.measuredPeak : f.rows.reduce((b, r, i) => ok(r.actual) && (b < 0 || Math.abs(r.forecast - r.actual) > Math.abs(f.rows[b].forecast - f.rows[b].actual)) ? i : b, -1), a = ui.metric === 'peak' ? f.peakKw : f.rows[at].forecast, b = ui.metric === 'peak' ? f.rows[f.measuredPeak].actual : f.rows[at].actual, gap = Math.abs(a - b);
      example = '<h4>One example: ' + (ui.metric === 'peak' ? 'the peak on ' + day : ui.metric === 'rmse' ? 'the largest miss on ' + day + ', ' + timeName(D.start + at * HOUR) : day + ', ' + timeName(D.start + at * HOUR)) + '</h4>' + pair(a, b, m.unit) + '<p class="why-sum">Off by <b>' + fmt(gap) + ' ' + m.unit + '</b></p>';
      result = ui.metric === 'mae' ? 'Do this for all ' + fmt(row.n, 0) + ' test hours, ignore the sign, and take the average:' : ui.metric === 'rmse' ? 'Square every miss, average them, then take the root. One miss of 20 weighs as much as sixteen misses of 5.' : 'Do this for every complete test day and take the average:';
    }
    $('#why').innerHTML = '<header><span>' + term(m.term, m.name) + '</span><strong>' + shortModel(ui.model) + '</strong></header>' + example + '<p class="why-how">' + (result ?? 'Averaged over the test:') + '</p><p class="why-value">' + fmt(row[m.key], m.d) + ' <small>' + m.unit + '</small></p><p class="why-rank"><span class="delta">Rank ' + rank + ' of ' + all.length + '</span>' + (ui.model === NAIVE ? '<span class="delta">This is the benchmark</span>' : '<span class="delta ' + (change < 0 ? 'good' : 'bad') + '">' + fmt(Math.abs(change)) + '% ' + (change < 0 ? 'below' : 'above') + ' the benchmark</span>') + '</p><button type="button" class="link" id="why-go">See its forecasts' + icon('down') + '</button>';
    $('#why-go').onclick = () => reveal('#timeline-panel');
  },

  /* ---------- Timeline, errors and days ---------- */
  timeline() {
    const rival = labRival = ui.rival && ui.rival !== ui.model ? ui.rival : null, past = 24, spec = forecastSpec({ rival, past, height: w => w > 900 ? 330 : 280 });
    $('#lab-legend').innerHTML = forecastLegend(rival);
    labPlot = chart('#lab-chart', {
      ...spec, onPoint: i => labErrors?.cursor(i - past), onClear: () => labErrors?.cursor(),
      onDraw: shown => { if (labErrors?.host.isConnected) { labErrors.view = shown; labErrors.draw(); $('#error-note').hidden = Boolean(shown) || !ui.reveal; } }
    });
    const f = forecastDay(D, ui.model), o = rival && forecastDay(D, rival), miss = r => ok(r.actual) ? r.forecast - r.actual : null, a = f.rows.map(miss), b = o?.rows.map(miss), most = Math.max(5, ...[...a, ...(b ?? [])].filter(ok).map(Math.abs)) * 1.12;
    $('#lab-errors').hidden = !ui.reveal;
    $('#lab-show').hidden = ui.reveal;
    if (ui.reveal) {
      labErrors = chart('#lab-errors', {
        height: 142, margin: { l: 46, r: 12, t: 24, b: 8 }, label: 'Forecast minus measured, hour by hour', x: { domain: spec.x.domain }, y: { domain: [-most, most], ticks: niceTicks(-most, most, 4), unit: 'kW', format: v => signed(v, 0) || '0' },
        marks: [{ type: 'zone', x0: 0, x1: 23.5, fill: '#dff5ed', opacity: .45 }, ...a.map((v, i) => v === null && { type: 'zone', x0: i - .5, x1: i + .5, fill: '#fbe3bd', opacity: .85 }), { type: 'bars', points: a.map((y, x) => ({ x, y })), color: COLOR.forecast, ratio: b ? .4 : .66, shift: b ? -.5 : 0, max: 18 }, b && { type: 'bars', points: b.map((y, x) => ({ x, y })), color: rivalColor(rival), ratio: .4, shift: .5, max: 18 }],
        snap: range(24), onPoint: i => labPlot.cursor(i), onClear: () => labPlot.cursor(),
        read: i => ({ title: momentName(D.start + i * HOUR), rows: a[i] === null ? [] : [{ name: shortModel(ui.model), value: signed(a[i]) + ' kW', color: COLOR.forecast, shape: 'box' }, b && { name: shortModel(rival), value: signed(b[i]) + ' kW', color: rivalColor(rival), shape: 'box' }].filter(Boolean), note: a[i] === null ? 'No measurement, so no error' : a[i] > 0 ? 'Forecast too high' : 'Forecast too low' })
      });
      labErrors.view = labPlot.view;
      labErrors.draw();
    } else labErrors = null;
    $('#error-note').hidden = !ui.reveal || Boolean(labPlot.view);
    $('#lab-finding').innerHTML = finding(ui.reveal ? revealSentence(f) + (o && ok(f.mae) ? ' ' + shortModel(rival) + ' missed by ' + fmt(o.mae, 2) + ' kWh, so ' + (Math.abs(o.mae - f.mae) < .005 ? 'the two were equally close.' : '<b>' + midModel(f.mae < o.mae ? ui.model : rival) + ' was closer</b> on this day.') : '') : shortModel(ui.model) + ' expects a peak of <b>' + fmt(f.peakKw) + ' kW at ' + timeName(f.peakMs) + '</b>' + (o ? '. ' + shortModel(rival) + ' expects ' + fmt(o.peakKw) + ' kW at ' + timeName(o.peakMs) : '') + '. Make your guess, then reveal what the meter recorded.');
  },
  inspect() {
    const f = forecastDay(D, ui.model), at = f.measuredPeak ?? f.peak;
    if (!ui.reveal) this.setReveal(true);
    labPlot.zoomTo([Math.min(at, f.peak) - 7, Math.max(at, f.peak) + 7], false);
    labPlot.host.focus({ preventScroll: true });
    labPlot.point(24 + at);
  },
  days() {
    const mine = S.dailyErrors[ui.model], rival = labRival, other = rival && S.dailyErrors[rival], n = S.dates.length, at = S.dates.indexOf(D.date), top = Math.max(...mine.map(r => r[0] ?? 0), ...(other ?? []).map(r => r[0] ?? 0)) * 1.08,
      full = S.dates.map((date, i) => ({ date, mae: mine[i][0], n: mine[i][2] })).filter(d => d.n === 24).sort((a, b) => a.mae - b.mae), picks = [['Easiest day', full[0]], ['Typical day', full[Math.floor(full.length / 2)]], ['Hardest day', full.at(-1)]];
    $('#days-legend').innerHTML = legend([['box', '#8fd0c0', shortModel(ui.model)], other && ['dot', rivalColor(rival), shortModel(rival)], ['box', COLOR.forecast, 'Selected day']]);
    chart('#lab-days', {
      height: 138, margin: { l: 46, r: 12, t: 24, b: 28 }, label: 'Average miss of ' + shortModel(ui.model) + ' on each of ' + n + ' test days. Press Enter to open a day.', x: { domain: [-.7, n - .3], ticks: () => S.dates.map((d, i) => ({ at: i, label: shortDate(d), day: +d.slice(8) })).filter(t => [1, 8, 15, 22].includes(t.day)) }, y: { domain: [0, top], ticks: 3, unit: 'kWh' },
      marks: [...mine.map((r, i) => !r[2] && { type: 'zone', x0: i - .5, x1: i + .5, fill: '#fbe3bd', opacity: .85 }), { type: 'bars', points: mine.map((r, i) => ({ x: i, y: r[0], color: i === at ? COLOR.forecast : '#8fd0c0' })), ratio: .74 }, other && { type: 'dots', points: other.map((r, i) => ({ x: i, y: r[0] })), color: rivalColor(rival), r: 3.4 }],
      snap: range(n), click: i => setDate(S.dates[i]),
      read: i => ({ title: weekdayDate(S.dates[i]), rows: mine[i][2] ? [{ name: shortModel(ui.model), value: fmt(mine[i][0], 2) + ' kWh', color: COLOR.forecast, shape: 'box' }, other && { name: shortModel(rival), value: fmt(other[i][0], 2) + ' kWh', color: rivalColor(rival), shape: 'dot' }].filter(Boolean) : [], note: mine[i][2] === 24 ? '' : mine[i][2] ? mine[i][2] + ' of 24 hours measured' : 'No measurements' })
    });
    $('#day-picks').innerHTML = picks.map(([name, d]) => '<button type="button" class="btn small' + (d.date === D.date ? ' on' : '') + '" data-day="' + d.date + '" data-hint="' + weekdayDate(d.date) + ', ' + fmt(d.mae, 2) + ' kWh. Among days with all 24 hours measured">' + name + '</button>').join('');
    $('#day-picks').onclick = e => { const b = e.target.closest('[data-day]'); if (b) setDate(b.dataset.day); };
    const pairs = other ? mine.map((r, i) => r[2] ? r[0] < other[i][0] : null).filter(v => v !== null) : null;
    $('#days-finding').innerHTML = finding((mine[at][2] ? 'On ' + shortDate(D.date) + ', ' + midModel(ui.model) + ' missed by <b>' + fmt(mine[at][0], 2) + ' kWh</b> on average. ' : shortDate(D.date) + ' has no measurements. ') + (pairs ? (mine[at][2] ? 'It' : 'Over the test, ' + midModel(ui.model)) + ' was closer than ' + midModel(rival) + ' on <b>' + pairs.filter(Boolean).length + ' of ' + pairs.length + ' days</b>.' : '') + ' Select a bar to open that day.');
  },

  /* ---------- Methods ---------- */
  methods() {
    const list = METHODS.filter(m => D.forecast[m.model]), seen = D.forecast[list[0].model].map(r => r.actual), top = Math.max(1, ...list.flatMap(m => D.forecast[m.model].map(r => r.forecast)), ...(ui.reveal ? seen.filter(ok) : [])), X = v => 2 + v / 23 * 236, Y = v => 66 - v / top * 60, past = historyBefore(H, D.start, 168), high = Math.max(1, ...past.map(p => p.y ?? 0));
    const actual = ui.reveal ? segments(seen.map((y, x) => ({ x, y }))).filter(r => r.length > 1).map(r => straightPath(r, X, Y)).join('') : '';
    $('#methods-day').textContent = shortDate(D.date);
    $('#methods').innerHTML = list.map(m => {
      const line = smoothPath(D.forecast[m.model].map((r, x) => ({ x, y: r.forecast })), X, Y), bars = ['', '', ''], score = scoreOf(m.model);
      let windows = '';
      past.forEach((p, i) => {
        const level = m.uses(168 - i);
        bars[level] += 'M' + (i + .5) + ',25V' + (p.y === null ? 23.5 : 24 - 21 * p.y / high).toFixed(1);
        if (level === 2) windows += 'M' + (i + .5) + ',0V25';
      });
      return '<button type="button" class="method" data-model="' + m.model + '" aria-pressed="' + (m.model === ui.model) + '"><span class="method-top"><strong>' + shortModel(m.model) + '</strong><em>' + fmt(score.mae, 2) + ' kWh</em></span><span class="method-idea">' + m.idea + '</span>' +
        '<svg class="method-plot" viewBox="0 0 240 70" preserveAspectRatio="none" aria-hidden="true"><path d="' + line + 'L238,66L2,66Z" fill="#2dbda9" fill-opacity=".18"/><path d="M2,66H238" stroke="#c9d8d4" vector-effect="non-scaling-stroke"/>' + (actual ? '<path d="' + actual + '" fill="none" stroke="' + COLOR.observed + '" stroke-width="1.6" vector-effect="non-scaling-stroke"/>' : '') + '<path d="' + line + '" fill="none" stroke="' + COLOR.forecast + '" stroke-width="2.2" vector-effect="non-scaling-stroke"/></svg><span class="method-how">' + m.how + '</span>' +
        '<svg class="method-uses" viewBox="0 0 168 25" preserveAspectRatio="none" aria-hidden="true"><path d="' + windows + '" stroke="#c4efe2" stroke-width="1.06"/>' + bars.map((d, i) => d && '<path d="' + d + '" stroke="' + ['#dbe6e3', '#8fd0c0', '#00856f'][i] + '" stroke-width=".9"/>').join('') + '</svg><span class="method-ends" aria-hidden="true"><i>7 days before</i><i>Midnight</i></span></button>';
    }).join('');
    $('#methods').onclick = e => { const b = e.target.closest('[data-model]'); if (b) { this.pick(b.dataset.model); reveal('#timeline-panel'); } };
  },

  /* ---------- Parts of the regression ---------- */
  fourier() {
    const name = regressionName(ui.parts, ui.waves), error = n => scoreOf(n).mae, all = ui.parts.every(Boolean), week = B.weeks[name], train = splitAt('training_end_exclusive'), seen = heatCells(H.filter(r => r.ms < train)).flat().map(c => c.mean),
      top = Math.max(...seen, ...week), bestName = 'Fourier + calendar (3,3)', base = scoreOf(NAIVE).mae;
    $('#switches').innerHTML = PARTS.map(([title, note, color], i) => {
      const flipped = ui.parts.map((v, j) => j === i ? !v : v), on = ui.parts[i], change = error(regressionName(flipped)) - error(name), gain = on ? change : -change,
        effect = all && ui.waves !== 2 ? 'Tested together' : Math.abs(gain) < .005 ? 'No change' : (on ? gain > 0 ? 'Cuts ' : 'Adds ' : gain > 0 ? 'Would cut ' : 'Would add ') + fmt(Math.abs(gain), 2) + ' kWh';
      return '<button type="button" class="part-switch" role="switch" aria-checked="' + on + '" data-i="' + i + '" style="--c:' + color + '"><i></i><span><strong>' + title + '</strong><small>' + note + '</small></span><em>' + effect + '</em></button>';
    }).join('');
    $$('#switches [data-i]').forEach(b => { b.onclick = () => { const i = +b.dataset.i; ui.parts = ui.parts.map((v, j) => j === i ? !v : v); ui.waves = 2; this.fourier(); $('#switches [data-i="' + i + '"]').focus({ preventScroll: true }); }; });
    $$('#waves-pick [role=radio]').forEach((b, i) => { b.setAttribute('aria-checked', String(all && ui.waves === i + 1)); b.tabIndex = i + 1 === ui.waves ? 0 : -1; });
    $('#week-legend').innerHTML = legend([['line', COLOR.observed, 'Average measured week, January to August'], ['line', COLOR.forecast, 'Shape the model learned']]);
    chart('#week-shape', {
      height: 268, margin: { l: 40, r: 10, t: 26, b: 28 }, label: 'Average measured week compared with the weekly shape of ' + name, x: { domain: [0, 167], center: true, ticks: () => DAYS.map((d, i) => ({ at: i * 24 + 11.5, label: d })) }, y: { domain: [0, top * 1.08], ticks: 4, unit: 'kWh' },
      marks: [...range(6).map(i => ({ type: 'rule', x: (i + 1) * 24 - .5, color: '#dfe9e6', dash: '2 3' })), { type: 'area', points: seen.map((y, x) => ({ x, y })), color: COLOR.observed, from: .2 }, { type: 'line', points: seen.map((y, x) => ({ x, y })), color: COLOR.observed, width: 1.6 }, { type: 'line', key: 'shape', points: week.map((y, x) => ({ x, y })), color: COLOR.forecast, width: 2.8 }],
      snap: range(168), read: i => ({ title: DAYS_LONG[Math.floor(i / 24)] + ', ' + hourName(i % 24), rows: [{ name: 'Average measured', value: fmt(seen[i]) + ' kWh', color: COLOR.observed }, { name: 'Learned shape', value: fmt(week[i]) + ' kWh', color: COLOR.forecast }], dots: [{ y: seen[i], color: COLOR.observed }, { y: week[i], color: COLOR.forecast }] })
    });
    const steps = [['AR(1)', 'No pattern', [false, false, false], 2], ['Fourier daily', '+ daily waves', [true, false, false], 2], ['Fourier daily + weekly', '+ weekly waves', [true, true, false], 2], ['Fourier + calendar', '+ calendar flags', [true, true, true], 2], [bestName, 'Three waves each', [true, true, true], 3]];
    if (!steps.some(s => s[0] === name)) steps.push([name, 'Your choice', ui.parts, ui.waves]);
    rankRows($('#ladder'), {
      label: 'Test error as parts are added', rule: { value: base, label: 'Weekly naïve benchmark, ' + fmt(base, 2) + ' kWh' }, onPick: id => { const s = steps.find(x => x[0] === id); ui.parts = [...s[2]]; ui.waves = s[3]; this.fourier(); },
      rows: steps.map(([id, text]) => ({ id, name: text, value: error(id), text: fmt(error(id), 2), color: id === name ? COLOR.forecast : '#b4c8c3', selected: id === name }))
    });
    const high = peakIndex(seen);
    $('#fourier-finding').innerHTML = finding((ui.parts[0] ? '' : 'Without daily waves the model cannot place the morning rush. ') + 'This version misses by <b>' + fmt(error(name), 2) + ' kWh</b>. ' + 'Daily waves do most of the work. Weekly waves and calendar flags both describe weekends, so the second one adds little. Even the best version (' + fmt(error(bestName), 2) + ') loses to repeating last week (' + fmt(base, 2) + '): the average week peaks at ' + fmt(seen[high], 0) + ' kWh, and this curve reaches only ' + fmt(Math.max(...week), 0) + '.') + '<p class="fine">The green curve is the repeating shape fitted on January to August. It is not a forecast for one day. Weekend flag ' + signed(B.flags.weekend) + ' kWh per hour, holiday flag ' + signed(B.flags.holiday) + ' kWh.</p>';
  },

  /* ---------- Error by hour and range check ---------- */
  hours() {
    const rival = labRival, mine = byHourOf(ui.model), other = rival && byHourOf(rival), size = ui.lens === 'size', key = size ? 'error' : 'bias', a = mine.map(r => r[key]), b = other?.map(r => r[key]), every = [...a, ...(b ?? [])], hi = Math.max(1, ...every) * 1.12, lo = size ? 0 : Math.min(-1, ...every) * 1.15, worst = peakIndex(mine.map(r => r.error));
    $('#hours-legend').innerHTML = legend([[size ? 'line' : 'box', COLOR.forecast, shortModel(ui.model)], other && [size ? 'dash' : 'box', rivalColor(rival), shortModel(rival)]]);
    chart('#hours', {
      height: 236, margin: { l: 42, r: 10, t: 26, b: 28 }, label: (size ? 'Average miss' : 'Average error with sign') + ' by hour of the day', x: { domain: size ? [0, 23] : [-.6, 23.6], ticks: () => range(8).map(i => ({ at: i * 3, label: hourName(i * 3) })) }, y: { domain: [lo, hi], ticks: 5, unit: 'kWh', format: v => size ? trim(v) : signed(v, 0) || '0' },
      marks: size ? [{ type: 'area', points: a.map((y, x) => ({ x, y })), color: '#2dbda9', from: .3 }, b && { type: 'line', points: b.map((y, x) => ({ x, y })), color: rivalColor(rival), width: 2, dash: '6 4' }, { type: 'line', points: a.map((y, x) => ({ x, y })), color: COLOR.forecast, width: 2.6 }, { type: 'dots', points: [{ x: worst, y: a[worst] }], color: COLOR.forecast, r: 5.5 }, { type: 'callout', x: worst, y: a[worst], text: hourName(worst) + ' · ' + fmt(a[worst]) + ' kWh', below: Boolean(b), drop: 58 }]
        : [{ type: 'bars', points: a.map((y, x) => ({ x, y })), color: COLOR.forecast, ratio: b ? .4 : .7, shift: b ? -.5 : 0 }, b && { type: 'bars', points: b.map((y, x) => ({ x, y })), color: rivalColor(rival), ratio: .4, shift: .5 }],
      snap: range(24), read: i => ({ title: hourSpan(i), rows: [{ name: shortModel(ui.model), value: (size ? fmt : signed)(a[i], 2) + ' kWh', color: COLOR.forecast, shape: size ? 'line' : 'box' }, b && { name: shortModel(rival), value: (size ? fmt : signed)(b[i], 2) + ' kWh', color: rivalColor(rival), shape: size ? 'line' : 'box' }].filter(Boolean), note: mine[i].n + ' test days measured', dots: size ? [{ y: a[i], color: COLOR.forecast }, b && { y: b[i], color: rivalColor(rival) }].filter(Boolean) : [] })
    });
    const lean = mine.map(r => r.bias), over = peakIndex(lean), average = sum(mine.map(r => r.bias * r.n)) / sum(mine.map(r => r.n)), under = peakIndex(lean.map(v => -v));
    $('#hours-finding').innerHTML = finding(size ? '<b>' + hourSpan(worst) + '</b> is the hardest hour, with a typical miss of ' + fmt(a[worst]) + ' kWh. That is the arrival rush: a few cars plugging in early or late change the whole hour. Nights are easy because little happens.' : shortModel(ui.model) + ' runs <b>' + (average > 0 ? 'too high' : 'too low') + ' by ' + fmt(Math.abs(average)) + ' kWh</b> on average. It leans furthest ' + (lean[over] >= -lean[under] ? 'above the meter at ' + hourName(over) + ' (' + signed(lean[over]) + ' kWh).' : 'below the meter at ' + hourName(under) + ' (' + signed(lean[under]) + ' kWh).'));
  },
  range() {
    const level = this.level, score = scoreOf(ui.model), rows = byHourOf(ui.model), key = 'coverage' + level, seen = score[key], goal = level / 100, low = rows.reduce((b, r, i) => r[key] < rows[b][key] ? i : b, 0), f = forecastDay(D, ui.model), inside = f.rows.filter(r => ok(r.actual) && r.actual >= r['lower' + level] && r.actual <= r['upper' + level]).length, before = S.scores.find(r => r.split === 'validation' && r.model === ui.model).mae;
    $('#range-legend').innerHTML = legend([['box', '#6aa9e6', 'Hours caught by the ' + level + '% range'], ['dash', COLOR.ink, 'Target']]);
    chart('#range', {
      height: 236, margin: { l: 46, r: 10, t: 26, b: 28 }, label: 'Share of measured hours inside the ' + level + '% range, by hour of the day', x: { domain: [-.6, 23.6], ticks: () => range(8).map(i => ({ at: i * 3, label: hourName(i * 3) })) }, y: { domain: [0, 1.04], ticks: [0, .25, .5, .75, 1], format: v => pct(v, 0), unit: 'Caught' },
      marks: [{ type: 'bars', points: rows.map((r, x) => ({ x, y: r[key] })), color: '#6aa9e6', ratio: .7 }, { type: 'rule', y: goal, color: COLOR.ink, dash: '5 4' }], snap: range(24), read: i => ({ title: hourSpan(i), rows: [{ name: 'Caught', value: pct(rows[i][key], 0), color: '#6aa9e6', shape: 'box' }, { name: 'Target', value: level + '%', color: COLOR.ink, shape: 'dash' }], note: Math.round(rows[i][key] * rows[i].n) + ' of ' + rows[i].n + ' days' })
    });
    $('#range-finding').innerHTML = finding('The ' + level + '% range of ' + midModel(ui.model) + ' caught <b>' + pct(seen) + '</b> of test hours. ' + (seen < goal - .01 ? 'It is slightly too narrow: it was sized on September and October' + (before < score.mae ? ', when the average miss was only ' + fmt(before, 2) + ' kWh' : ' errors') + '. ' : seen > goal + .01 ? 'It is wider than it needs to be. ' : 'That is close to its promise. ') + 'It is weakest at ' + hourName(low) + ' (' + pct(rows[low][key], 0) + '). Its average width is ' + fmt(score['width' + level]) + ' kWh' + (f.measured ? ', and on ' + shortDate(D.date) + ' it caught ' + inside + ' of ' + f.measured + ' hours.' : '.'));
  },

  /* ---------- Conclusion and technical sections ---------- */
  takeaway() {
    const best = winner(), a = byHourOf(best), b = byHourOf(NAIVE), gain = a.map((r, i) => b[i].error - r.error), at = peakIndex(gain), worst = peakIndex(a.map(r => r.error)),
      hard = S.dates.map((date, i) => ({ date, mae: S.dailyErrors[best][i][0], n: S.dailyErrors[best][i][2] })).filter(d => d.n).sort((p, q) => q.mae - p.mae), three = hard.slice(0, 3),
      holiday = three.every(d => ['2019-11-28', '2019-12-25', '2020-01-01'].some(h => Math.abs(Date.parse(h) - Date.parse(d.date)) <= 3 * 24 * HOUR));
    $('#takeaway').innerHTML = shortModel(best) + ' gains most at <b>' + hourName(at) + '</b>, where its typical miss is ' + fmt(gain[at]) + ' kWh smaller than the benchmark’s. ' + (worst === at ? 'That hour is still the hardest' : hourName(worst) + ' is still the hardest hour') + ', with a miss of ' + fmt(a[worst].error) + ' kWh. Its three hardest days were ' + three.map(d => shortDate(d.date)).join(', ').replace(/, ([^,]*)$/, ' and $1') + (holiday ? ', all within three days of Thanksgiving, Christmas or New Year' : '') + '.';
    $('#hardest').onclick = () => { this.pick(best); if (!ui.reveal) this.setReveal(true); setDate(hard[0].date); reveal('#timeline-panel'); };
  },
  leftovers() {
    if (!$('#acf-lab').open) return;
    const r = B.acf, bound = 1.96 / Math.sqrt(scoreOf(winner()).n), out = r.filter(v => Math.abs(v) > bound).length;
    chart('#lab-acf', {
      height: 190, margin: { l: 38, r: 8, t: 14, b: 28 }, label: 'Autocorrelation of test errors for shifts of 1 to 48 hours', x: { domain: [0, 49], ticks: () => range(9).slice(1).map(i => ({ at: i * 6, label: i * 6 + ' h' })) }, y: { domain: [Math.min(-.2, ...r) - .02, 1], ticks: [0, .5, 1], format: v => v ? fmt(v, 1) : '0' },
      marks: [{ type: 'bars', points: r.map((y, i) => ({ x: i + 1, y })), color: '#7460d6', ratio: .6 }, { type: 'rule', y: bound, color: COLOR.amber, dash: '3 3' }, { type: 'rule', y: -bound, color: COLOR.amber, dash: '3 3' }], snap: range(48).map(i => i + 1), read: i => ({ title: plural(i + 1, 'hour') + ' apart', rows: [{ name: 'Correlation', value: fmt(r[i], 2), color: '#7460d6', shape: 'box' }] })
    });
    $('#lab-acf-note').innerHTML = 'Errors one hour apart correlate at ' + fmt(r[0], 2) + ', and ' + out + ' of 48 shifts leave the band. When the forecast is too low at 9 AM, it is usually too low at 10 AM as well. A forecast updated every hour could use this. Ours is issued once, at midnight.';
  },
  scores() {
    const rows = S.scores.filter(r => r.split === 'test').sort((a, b) => a.mae - b.mae), before = m => S.scores.find(r => r.split === 'validation' && r.model === m);
    $('#all-scores').innerHTML = tableHTML(['Model', 'Validation MAE', 'Test MAE', 'Test RMSE', 'Peak size', 'Peak timing', '80% range', '95% range', 'Seconds'], rows.map(r => [modelName(r.model), fmt(before(r.model).mae, 2), fmt(r.mae, 2), fmt(r.rmse, 2), fmt(r.peak_mae, 1), fmt(r.peak_timing_mae_hours, 1) + ' h', pct(r.coverage80), pct(r.coverage95), fmt(r.runtime_seconds, 2)]));
  }
};

// The year in three parts: learn, choose, judge. Bars are real daily totals.
function splitArt(wide) {
  const days = periodSummary(H, H[0].ms, H.at(-1).ms + HOUR, 'Daily'), top = Math.max(...days.map(d => d.energy ?? 0)), a = splitAt('training_end_exclusive'), b = splitAt('validation_end_exclusive'), group = d => d.start < a ? 0 : d.start < b ? 1 : 2, n = [0, 1, 2].map(g => days.filter(d => group(d) === g).length), path = ['', '', ''];
  days.forEach((d, i) => { if (d.valid) path[group(d)] += 'M' + (i + .5) + ',60V' + (60 - 56 * d.energy / top).toFixed(1); });
  const names = [['Learn', 'Jan to Aug'], ['Choose', 'Sep, Oct'], ['Judge', 'Nov, Dec']], colors = ['#9dbdb8', '#6fa0dc', '#00856f'];
  return '<div class="split-art' + (wide ? ' wide' : '') + '"><svg viewBox="0 0 ' + days.length + ' 60" preserveAspectRatio="none" aria-hidden="true">' + path.map((d, i) => '<path d="' + d + '" stroke="' + colors[i] + '" stroke-width=".78"/>').join('') + '</svg><div style="grid-template-columns:' + n.map(v => v + 'fr').join(' ') + '">' + names.map(([t, s], i) => '<span style="--c:' + colors[i] + '"><b>' + t + '</b>' + s + (wide ? ', ' + n[i] + ' days' : '') + '</span>').join('') + '</div></div>';
}
// Also shown on Data & Methods.
const modelSettings = () => tableHTML(['Model', 'Equation or settings', 'Fitted on'], [
  ['Daily and weekly naïve', 'ŷ(t) = y(t − 24) and ŷ(t) = y(t − 168)', 'Nothing to fit'], ['Holt-Winters', 'Additive 24-hour season, no trend, updated each hour', 'January to August'], ['SARIMA', '(1,0,0)(1,0,0)₂₄ with a constant, maximum likelihood', 'January to August'],
  ['Fourier regressions', 'Sine and cosine pairs with AR(1) errors, 1 to 3 per cycle', 'January to August'], ['XGBoost', '140 trees, depth 5, learning rate 0.065, one model for all 24 lead times', 'January to August']
], 'text');
