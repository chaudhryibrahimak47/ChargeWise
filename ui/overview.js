/* Overview: identity, six linked results, the forecast and what it means. */
const NAIVE = 'Weekly naive', GUIDED = 'Forecast guided', IMMEDIATE = 'Immediate';
const KEY_MODELS = ['XGBoost direct', NAIVE, 'Daily naive', 'Holt-Winters', 'SARIMA (1,0,0)(1,0,0,24)', 'Fourier + calendar (3,3)'];
const rivalColor = model => model === NAIVE ? COLOR.amber : COLOR.blue;
const modelOptions = () => Object.keys(D.forecast).map(m => ({ value: m, score: scoreOf(m)?.mae ?? 99 })).sort((a, b) => a.score - b.score)
  .map(({ value, score }) => ({ value, text: modelName(value), note: fmt(score, 2) + ' kWh average test error', tag: value === winner() ? 'Best' : value === NAIVE ? 'Benchmark' : '' }));

/* ---------- Forecast chart, shared with the Forecast Lab ---------- */
// x is hours from the moment the forecast was issued: negative is history, 0 to 23 is the forecast.
function forecastSpec({ rival = null, past: back = 48, height = 330, fill = false, pulse = false, onZoom } = {}) {
  const main = forecastDay(D, ui.model), other = rival && rival !== ui.model ? forecastDay(D, rival) : null,
    past = historyBefore(H, D.start, back), after = main.rows.map((r, i) => ({ x: i, y: r.actual })), band = ui.band,
    shown = ui.reveal ? [...past, ...after] : past, gaps = [];
  shown.forEach(p => {
    if (p.y !== null) return;
    const last = gaps.at(-1);
    if (last && last.x1 === p.x - .5) last.x1 = p.x + .5;
    else gaps.push({ x0: p.x - .5, x1: p.x + .5 });
  });
  const top = Math.max(10, ...shown.map(p => p.y ?? 0), main.peakKw, ...(band ? main.rows.map(r => r['upper' + band]) : []), ...(other ? other.rows.map(r => r.forecast) : [])),
    ticks = niceTicks(0, top * 1.04, 6), ceiling = Math.max(top * 1.1, ticks.at(-1)), at = x => D.start + x * HOUR, end = 23.5;
  return {
    height, fill, zoom: { min: 5 }, onZoom,
    label: 'Measured load for ' + back + ' hours, then the 24-hour forecast from ' + modelName(ui.model) + '. Forecast peak ' + fmt(main.peakKw) + ' kW at ' + timeName(main.peakMs) + '. Use the left and right arrow keys to read values.',
    margin: { l: 46, r: 12, t: 34, b: 34 },
    x: { domain: [-back, end], ticks: (a, b, w) => timeTicks(at(a), at(b), w).map(t => ({ ...t, at: (t.at - D.start) / HOUR })) },
    y: { domain: [0, ceiling], ticks, unit: 'kW' },
    marks: [
      { type: 'zone', x0: 0, x1: end, fill: '#dff5ed', fade: true, from: .25, opacity: .75 },
      ...gaps.map(g => ({ type: 'zone', ...g, fill: '#fbe3bd', opacity: .85, label: 'No data' })),
      band && { type: 'band', key: 'band', smooth: true, points: main.rows.map((r, i) => ({ x: i, lo: r['lower' + band], hi: r['upper' + band] })), fill: '#8fe0ca', opacity: .5 },
      { type: 'line', points: shown, color: COLOR.observed, width: 2.2 },
      other && { type: 'line', key: 'rival', smooth: true, points: other.rows.map((r, i) => ({ x: i, y: r.forecast })), color: rivalColor(rival), width: 2, dash: '6 4' },
      { type: 'line', key: 'main', smooth: true, points: main.rows.map((r, i) => ({ x: i, y: r.forecast })), color: COLOR.forecast, width: 2.8 },
      { type: 'rule', x: 0, color: COLOR.forecast, label: 'Forecast issued', side: 'left' },
      { type: 'dots', points: [{ x: main.peak, y: main.peakKw }], color: COLOR.forecast, r: 6, pulse },
      { type: 'callout', x: main.peak, y: main.peakKw, text: timeName(main.peakMs) + ' · ' + fmt(main.peakKw) + ' kW' }
    ],
    snap: range(back + 24).map(i => i - back),
    read: i => {
      const x = i - back, seen = shown[i]?.y;
      if (x < 0) return { title: momentName(at(x)), rows: seen === null ? [] : [{ name: 'Observed', value: fmt(seen) + ' kW', color: COLOR.observed }], note: seen === null ? 'No measurement for this hour' : '', dots: [{ y: seen, color: COLOR.observed }] };
      const r = main.rows[x], o = other?.rows[x];
      return {
        title: momentName(at(x)), rows: [
          { name: shortModel(ui.model) + ' forecast', value: fmt(r.forecast) + ' kW', color: COLOR.forecast },
          o && { name: shortModel(rival), value: fmt(o.forecast) + ' kW', color: rivalColor(rival) },
          band && { name: band + '% interval', value: fmt(r['lower' + band], 0) + ' to ' + fmt(r['upper' + band], 0), color: '#8fe0ca', shape: 'box' },
          ui.reveal && r.actual !== null && { name: 'Measured later', value: fmt(r.actual) + ' kW', color: COLOR.observed }
        ].filter(Boolean),
        note: ui.reveal && r.actual === null ? 'No measurement for this hour' : '',
        dots: [{ y: r.forecast, color: COLOR.forecast }, o && { y: o.forecast, color: rivalColor(rival) }, ui.reveal && { y: r.actual, color: COLOR.observed }].filter(Boolean)
      };
    }
  };
}
function forecastTable(rival) {
  const main = forecastDay(D, ui.model), other = rival && rival !== ui.model ? D.forecast[rival] : null;
  return {
    title: 'Forecast for ' + fullDate(D.date), note: 'Hourly average kW. Measurements after the forecast was issued were not used to make it.', file: 'forecast-' + D.date,
    heads: ['Hour', shortModel(ui.model), ...(other ? [shortModel(rival)] : []), '80% low', '80% high', '95% low', '95% high', 'Measured'],
    rows: main.rows.map((r, i) => [momentName(D.start + i * HOUR), fmt(r.forecast, 2), ...(other ? [fmt(other[i].forecast, 2)] : []), fmt(r.lower80, 2), fmt(r.upper80, 2), fmt(r.lower95, 2), fmt(r.upper95, 2), r.actual === null ? 'No data' : fmt(r.actual, 2)])
  };
}
const forecastLegend = rival => legend([
  ['line', COLOR.observed, ui.reveal ? 'Observed, before and after' : 'Observed'], ['line', COLOR.forecast, 'Forecast'],
  rival && rival !== ui.model && ['dash', rivalColor(rival), shortModel(rival)],
  ui.band && ['box', '#a9e6d5', ui.band + '% interval']
]);
// What the revealed measurements say about this one day.
function revealSentence(f) {
  if (f.measuredPeak === null) return 'No measurements are available for this day, so the forecast cannot be checked.';
  const seen = f.rows[f.measuredPeak].actual, late = f.peak - f.measuredPeak, off = f.peakKw - seen, average = scoreOf(ui.model).mae;
  return 'The meter peaked at <b>' + fmt(seen) + ' kW at ' + timeName(D.start + f.measuredPeak * HOUR) + '</b>. The forecast peak was ' + fmt(Math.abs(off)) + ' kW too ' + (off > 0 ? 'high' : 'low') + (late ? ' and ' + plural(Math.abs(late), 'hour') + ' ' + (late > 0 ? 'late' : 'early') : ' at the right hour') + '. The average miss this day was ' + fmt(f.mae, 2) + ' kWh, against ' + fmt(average, 2) + ' over the whole test' + (f.measured < 24 ? '. ' + plural(24 - f.measured, 'hour was', 'hours were') + ' not measured' : '') + '.';
}

/* ---------- Heatmap of the average week, shared with Demand Patterns ---------- */
function heatmap(host, cells, { selected, onPick, label }) {
  const top = busiestCell(cells)?.mean ?? 1, at = selected ?? { dow: 0, hour: 0 };
  host.innerHTML = '<div class="heat" role="grid" aria-label="' + esc(label) + '">' + cells.map((row, d) => '<div class="heat-row" role="row"><span role="rowheader">' + DAYS[d] + '</span>' + row.map((c, h) => {
    const on = selected?.dow === d && selected?.hour === h, share = c.mean === null ? 0 : c.mean / top;
    return '<button type="button" role="gridcell" data-d="' + d + '" data-h="' + h + '" tabindex="' + (at.dow === d && at.hour === h ? 0 : -1) + '" aria-selected="' + on + '" aria-label="' + DAYS_LONG[d] + ' ' + hourName(h) + ', ' + (c.n ? fmt(c.mean) + ' kWh on average' : 'no data') + '" class="' + (c.n ? '' : 'none') + '" style="--v:' + (100 * share ** .85).toFixed(1) + '%"></button>';
  }).join('') + '</div>').join('') + '<div class="heat-row hours" aria-hidden="true"><span></span>' + range(24).map(h => '<i>' + (h % 3 ? '' : hourName(h)) + '</i>').join('') + '</div></div><p class="heat-key" aria-hidden="true"><span>0</span><i></i><span>' + fmt(top, 0) + ' kWh in an average hour</span></p>';
  const grid = $('.heat', host), cellAt = t => t.closest?.('[data-d]');
  grid.onpointermove = e => {
    const b = cellAt(e.target);
    if (!b) return hideTip();
    const c = cells[b.dataset.d][b.dataset.h], r = b.getBoundingClientRect();
    showTip(r.left + r.width / 2, r.top, { title: DAYS_LONG[c.dow] + ', ' + hourName(c.hour) + ' to ' + hourName((c.hour + 1) % 24), rows: c.n ? [{ name: 'Average', value: fmt(c.mean) + ' kWh', color: COLOR.forecast, shape: 'box' }] : [], note: c.n ? 'From ' + plural(c.n, 'measured hour') : 'No measurements' });
  };
  grid.onpointerleave = hideTip;
  grid.onclick = e => {
    const b = cellAt(e.target);
    if (b) onPick({ dow: +b.dataset.d, hour: +b.dataset.h });
  };
  grid.onkeydown = e => {
    const b = cellAt(e.target), step = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[e.key];
    if (!b || !step) return;
    e.preventDefault();
    const to = $('[data-d="' + clamp(+b.dataset.d + step[0], 0, 6) + '"][data-h="' + clamp(+b.dataset.h + step[1], 0, 23) + '"]', grid);
    b.tabIndex = -1;
    to.tabIndex = 0;
    to.focus();
  };
}

/* ---------- Cards ---------- */
const kpiCard = ({ id, glyph, tone, label, value, unit = '', note = '', mini = '', scope, kind = '', does, i = 0 }) => {
  const tag = does ? 'button' : 'div';
  return '<' + tag + (does ? ' type="button"' : '') + ' class="kpi t-' + tone + '" id="kpi-' + id + '" style="--i:' + i + '"' + (does ? ' aria-label="' + esc(label + ', ' + value + ' ' + unit + '. ' + note.replace(/<[^>]+>/g, '') + '. ' + scope + '. ' + does) + '"' : '') + '><span class="kpi-top"><span class="tile">' + icon(glyph) + '</span><span>' + label + '</span>' + (does ? icon('up', 'go') : '') + '</span><span class="kpi-value">' + value + (unit ? ' <small>' + unit + '</small>' : '') + '</span><span class="kpi-note">' + note + '</span><span class="kpi-mini">' + mini + '</span><span class="kpi-scope ' + kind + '">' + scope + '</span></' + tag + '>';
};

let forecastPlot;
Pages.overview = {
  title: 'Overview',
  status: { icon: 'history', text: 'Historical replay', note: 'Past days are replayed as if each forecast were being made that night. Nothing here is live.' },

  mount(root) {
    Hero.attach(root);
    root.append(el('<div class="stack overview"><section class="kpis" id="kpis" aria-label="Key results"></section><section class="strip" aria-label="About the study"></section>' +
      '<div class="cols wide-left"><section class="panel" id="forecast-panel">' + panelHead('When will charging demand peak?', '<span id="forecast-sub"></span>', '<div id="forecast-legend"></div>') +
      '<div class="controls"><div id="model-pick"></div><div id="band-pick"></div><div id="reveal-pick"></div><div id="forecast-tools"></div></div><div id="forecast-chart"></div><div id="forecast-finding"></div></section>' +
      '<section class="panel learned" id="learned"><h2>What we learned</h2><ol id="lessons"></ol><button type="button" class="link" id="compare">Compare strategies' + icon('right') + '</button></section></div>' +
      '<div class="cols two"><section class="panel" id="models-panel">' + panelHead('How well did the prediction work?', 'Average hourly error on unseen November and December hours. ' + term('mae', 'Lower is better') + '.') + '<div id="model-rank"></div><div id="model-finding"></div><button type="button" class="link" id="open-lab">See all ' + S.scores.filter(r => r.split === 'test').length + ' models' + icon('right') + '</button></section>' +
      '<section class="panel" id="week-panel">' + panelHead('When does the week get busy?', 'Average measured energy for each hour of the week, 2019') + '<div id="week-heat"></div><div id="week-finding"></div><button type="button" class="link" id="open-patterns">Explore the patterns' + icon('right') + '</button></section></div>' +
      '<section class="band panel" id="simulator-entry"></section>' + nextLink('patterns', 'Why does demand repeat?') + '</div>'));

    $('.strip', root).innerHTML = [
      ['plug', fmt(S.quality.traces_overlapping, 0) + ' charging sessions', 'January to December 2019'],
      ['shield', pct(S.quality.available_hours / H.length) + ' of hours measured', fmt(S.quality.available_hours, 0) + ' of ' + fmt(H.length, 0) + ' hours. Gaps stay empty'],
      ['clock', '24-hour horizon', 'Issued each midnight, ' + S.dates.length + ' test days'],
      ['pin', S.quality.stations + ' charging stations', 'Caltech Garage 01, Pasadena']
    ].map(([g, a, b]) => '<div>' + icon(g) + '<p><b>' + a + '</b><span>' + b + '</span></p></div>').join('');

    menu($('#model-pick'), { label: 'Model', options: modelOptions(), value: ui.model, onChange: m => { ui.model = m; this.forecast(); this.models(); } });
    segmented($('#band-pick'), { label: 'Prediction interval', options: [{ value: 80, text: '80%' }, { value: 95, text: '95%' }, { value: 0, text: 'Off' }], value: ui.band, onChange: b => { ui.band = b; this.forecast(); }, showLabel: true });
    $('#band-pick .field-label').innerHTML = term('interval', 'Interval');
    toggle($('#reveal-pick'), { label: 'Reveal actuals', value: ui.reveal, onChange: v => { ui.reveal = v; this.forecast(); } });
    chartTools($('#forecast-tools'), () => forecastPlot, { table: () => forecastTable() });

    $('#explore').onclick = () => reveal('#forecast-panel');
    $('#to-simulator').onclick = () => go('simulator');
    $('#compare').onclick = () => go('simulator', { section: '#results' });
    $('#open-lab').onclick = () => go('lab');
    $('#open-patterns').onclick = () => go('patterns');
    this.week();
    this.refresh();
  },
  refresh() {
    this.cards();
    this.forecast();
    this.lessons();
    this.models();
    this.entry();
  },
  leave() { Hero.stop(); },

  cards() {
    const best = winner(), f = forecastDay(D, ui.model), score = scoreOf(best), base = scoreOf(NAIVE), a = metric(IMMEDIATE), b = metric(ui.policy), d = outcome(a, b), day = shortDate(D.date),
      cut = 1 - score.mae / base.mae, byHour = S.errors.filter(r => r.model === best).sort((p, q) => p.horizon - q.horizon).map(r => r.error);
    const service = idleDay(a, b) ? 'No cars to schedule' : d.energy < -.5 ? '<span class="kpi-flag">' + fmt(-d.energy, 0) + ' kWh less delivered</span>' : d.energy > .5 ? fmt(d.energy, 0) + ' kWh more delivered' : 'Same energy delivered';
    $('#kpis').innerHTML = [
      { id: 'peak', glyph: 'bolt', tone: 'mint', label: 'Forecast peak', value: fmt(f.peakKw), unit: 'kW', note: 'Highest hourly average', mini: miniArea(f.rows.map(r => r.forecast), '#0aa383', { peak: f.peak }), scope: day + ' forecast', does: 'Show it on the forecast chart' },
      { id: 'hour', glyph: 'clock', tone: 'orange', label: 'Busiest hour', value: timeName(f.peakMs), note: DAYS_LONG[weekdayOf(D.date)] + ', Pacific time', mini: miniStrip(24, f.peak, '#c4560f', '#fde2cf'), scope: day + ' forecast', does: 'Compare with that hour across the year' },
      { id: 'energy', glyph: 'bars', tone: 'blue', label: 'Daily energy', value: fmt(f.energy, 0), unit: 'kWh', note: 'Expected over 24 hours', mini: miniBars(f.rows.map(r => r.forecast), '#2f86d8', f.peak, '#a9d2f6'), scope: day + ' forecast', does: 'Show the measured energy for this day' },
      { id: 'best', glyph: 'trophy', tone: 'violet', label: 'Best model', value: shortModel(best), note: fmt(score.mae, 2) + ' kWh MAE', mini: miniArea(byHour, '#8b78e6') + '<span class="mini-cap">Error by hour of day</span>', scope: 'Nov–Dec test', kind: 'test', does: 'Open it in the Forecast Lab next to the benchmark' },
      { id: 'cut', glyph: 'leaf', tone: 'green', label: cut >= 0 ? 'Error reduction' : 'Error increase', value: fmt(100 * Math.abs(cut)) + '%', note: 'vs weekly naïve', mini: miniPair([{ name: shortModel(best), value: score.mae, text: fmt(score.mae, 2), color: '#1d9e57' }, { name: 'Last week', value: base.mae, text: fmt(base.mae, 2), color: '#b9c9c4' }]), scope: 'Nov–Dec test, kWh', kind: 'test', does: 'Open the model comparison' },
      { id: 'reduction', glyph: 'layers', tone: 'amber', label: d.reduction === null || d.reduction >= 0 ? 'Peak reduction' : 'Peak increase', value: d.reduction === null ? '—' : fmt(Math.abs(d.reduction)) + '%', note: service, mini: miniPair([{ name: 'Immediate', value: a.peak_kw, text: fmt(a.peak_kw), color: '#e2a24b' }, { name: ui.policy === GUIDED ? 'Guided' : 'Selected', value: b.peak_kw, text: fmt(b.peak_kw), color: '#2a9d86' }]), scope: day + ' simulated, kW', kind: 'sim', does: 'Open the matched results in the simulator' }
    ].map((c, i) => kpiCard({ ...c, i })).join('');
    $('#kpi-peak').onclick = () => this.focusPeak();
    $('#kpi-hour').onclick = () => { ui.cell = { dow: local(f.peakMs).dow, hour: local(f.peakMs).hour }; go('patterns', { section: '#repeat-panel' }); };
    $('#kpi-energy').onclick = () => { ui.focusDate = D.date; go('patterns', { section: '#energy-panel' }); };
    $('#kpi-best').onclick = () => { ui.model = best; ui.rival = NAIVE; go('lab', { section: '#timeline-panel' }); };
    $('#kpi-cut').onclick = () => { ui.metric = 'mae'; ui.explain = true; go('lab', { section: '#rank-panel' }); };
    $('#kpi-reduction').onclick = () => go('simulator', { section: '#results' });
  },
  focusPeak() {
    const f = forecastDay(D, ui.model);
    reveal('#forecast-panel');
    forecastPlot.zoomTo([Math.max(-48, f.peak - 14), 23.5], false);
    this.forecast({ pulse: true });
    // The value box follows the page, so open it only after the page has come to rest.
    const show = () => { if (ui.page === 'overview' && forecastPlot.host.isConnected) { forecastPlot.host.focus({ preventScroll: true }); forecastPlot.point(48 + f.peak); } };
    setTimeout(show, calm.matches ? 60 : 720);
  },
  forecast({ pulse = false } = {}) {
    const f = forecastDay(D, ui.model), prior = historyBefore(H, D.start, 24).filter(p => p.y !== null).length;
    $('#forecast-sub').innerHTML = '48 measured hours, then the 24-hour forecast ' + term('origin', 'made at midnight') + '.';
    $('#forecast-legend').innerHTML = forecastLegend();
    forecastPlot = chart('#forecast-chart', forecastSpec({ fill: true, pulse }));
    $('#forecast-finding').innerHTML = finding(ui.reveal ? revealSentence(f) : shortModel(ui.model) + ' expects demand to peak at <b>' + timeName(f.peakMs) + ', at ' + fmt(f.peakKw) + ' kW</b>. ' + (prior === 24 ? 'All of the previous 24 hours were measured.' : (24 - prior) + ' of the previous 24 hours ' + (prior === 23 ? 'has' : 'have') + ' no measurement, so the line stays open there.') + ' Turn on “Reveal actuals” to see what happened.');
  },
  lessons() {
    const best = winner(), score = scoreOf(best), base = scoreOf(NAIVE), a = metric(IMMEDIATE), b = metric(ui.policy), d = outcome(a, b), cut = 100 * (1 - score.mae / base.mae);
    const chip = (text, good) => '<span class="delta ' + (good === null ? '' : good ? 'good' : 'bad') + '">' + text + '</span>';
    $('#lessons').innerHTML = [
      ['medal', 'mint', shortModel(best) + ' cut forecast error by ' + fmt(cut) + '%.', 'Compared with ' + term('naive', 'repeating last week') + ', on ' + fmt(score.n, 0) + ' unseen hours.', miniPair([{ name: shortModel(best), value: score.mae, text: fmt(score.mae, 2), color: COLOR.forecast }, { name: 'Last week', value: base.mae, text: fmt(base.mae, 2), color: '#dca55a' }], ' kWh')],
      ['bars', 'mint', peakSentence(a, b, ui.policy), idleDay(a, b) ? 'No charging session was recorded on ' + shortDate(D.date) + ', so there was nothing to schedule. Choose another day to compare the rules.' : 'On ' + shortDate(D.date) + ', ' + tradeoffSentence(a, b, ui.policy).replace(/^Forecast-guided/, 'forecast-guided') + ' ' + daySentence(a, b, ui.policy, outcome(held(IMMEDIATE), held(ui.policy)), S.dates.length), idleDay(a, b) ? '' : '<span class="deltas">' + chip(signed(d.peak) + ' kW peak', Math.abs(d.peak) < .05 ? null : d.peak < 0) + chip(signed(d.energy) + ' kWh', Math.abs(d.energy) < .05 ? null : d.energy > 0) + chip(signed(d.cost, 2, '$') + ' cost', Math.abs(d.cost) < .005 ? null : d.cost < 0) + '</span>'],
      ['target', 'mint', 'Its 80% range caught ' + fmt(100 * score.coverage80, 0) + '% of hours.', 'The ' + term('interval', 'range') + ' is slightly too narrow, so busy hours can still surprise.', '<span class="hit"><i style="width:' + (100 * score.coverage80).toFixed(1) + '%"></i><u style="left:80%"></u><em>Target 80%</em></span>']
    ].map(([g, tone, title, text, proof]) => '<li><span class="tile t-' + tone + '">' + icon(g) + '</span><div><h3>' + title + '</h3><p>' + text + '</p>' + proof + '</div></li>').join('');
  },
  models() {
    const best = winner(), base = scoreOf(NAIVE).mae, rows = [...new Set([...KEY_MODELS, ui.model])].map(scoreOf).sort((a, b) => a.mae - b.mae);
    rankRows($('#model-rank'), {
      label: 'Average test error by model', rows: rows.map(r => ({ id: r.model, name: shortModel(r.model), value: r.mae, text: fmt(r.mae, 2), tag: r.model === best ? 'Chosen on validation' : r.model === NAIVE ? 'Benchmark' : '', color: r.model === best ? COLOR.forecast : r.model === NAIVE ? '#dca55a' : '#b4c8c3', selected: r.model === ui.model })),
      rule: { value: base, label: 'Weekly naïve benchmark, ' + fmt(base, 2) + ' kWh' }, onPick: m => { ui.model = m; ui.rival = m === NAIVE ? best : NAIVE; go('lab', { section: '#timeline-panel' }); }
    });
    const better = rows.filter(r => r.mae < base - 1e-9);
    $('#model-finding').innerHTML = finding(better.length === 1 ? 'Only <b>' + shortModel(better[0].model) + '</b> beat the simple rule of repeating last week. The other models did worse than the benchmark.' : better.length + ' of these ' + rows.length + ' models beat the weekly benchmark.');
  },
  week() {
    const cells = heatCells(H), top = busiestCell(cells), weekday = hourProfile(H, r => r.dow < 5), weekend = hourProfile(H, r => r.dow > 4), at = peakIndex(weekday);
    heatmap($('#week-heat'), cells, { label: 'Average energy by weekday and hour', onPick: c => { ui.cell = c; go('patterns', { section: '#repeat-panel' }); } });
    $('#week-finding').innerHTML = finding('Drivers plug in on weekday mornings. <b>' + DAYS_LONG[top.dow] + ' at ' + hourName(top.hour) + '</b> is the busiest hour of the average week. At ' + hourName(at) + ', a weekday uses ' + fmt(weekday[at] / weekend[at]) + ' times as much energy as a weekend day.');
  },
  entry() {
    const a = metric(IMMEDIATE), b = metric(ui.policy), hours = range(24), spec = [[IMMEDIATE, COLOR.amber, '6 4'], [ui.policy, COLOR.forecast]];
    $('#simulator-entry').innerHTML = '<div class="band-copy"><h2>Can forecasts help us charge smarter?</h2><p>The same cars, the same ' + D.capacity + ' kW ' + term('limit', 'site limit') + ' and the same prices, under two rules: charge at once, or let the forecast decide who waits.</p><p class="band-result"><b>' + peakSentence(a, b, ui.policy) + '</b> ' + tradeoffSentence(a, b, ui.policy) + '</p><button type="button" class="btn primary" id="entry-open">Replay ' + shortDate(D.date) + ' in the garage' + icon('right') + '</button></div><div class="band-chart">' + legend([['dash', COLOR.amber, IMMEDIATE], ['line', COLOR.forecast, modelName(ui.policy)]]) + '<div id="entry-chart"></div></div>';
    chart('#entry-chart', {
      height: 210, label: 'Scheduled load through ' + shortDate(D.date) + ' for both strategies', margin: { l: 40, r: 12, t: 30, b: 28 },
      x: { domain: [0, 23], ticks: (p, q, w) => timeTicks(D.start, D.start + 23 * HOUR, w).map(t => ({ ...t, at: (t.at - D.start) / HOUR })) },
      y: { domain: [0, Math.max(D.capacity * 1.18, a.peak_kw * 1.1)], unit: 'kW', ticks: 4 },
      marks: [{ type: 'area', points: hours.map(h => ({ x: h, y: D.load[ui.policy][h] })), color: '#2dbda9', from: .2 }, { type: 'rule', y: D.capacity, color: '#7d9296', label: 'Site limit ' + D.capacity + ' kW' }, ...spec.map(([p, color, dash]) => ({ type: 'line', points: hours.map(h => ({ x: h, y: D.load[p][h] })), color, dash, width: 2.2 }))],
      snap: hours, read: h => ({ title: momentName(D.start + h * HOUR), rows: spec.map(([p, color]) => ({ name: modelName(p), value: fmt(D.load[p][h]) + ' kW', color })), dots: spec.map(([p, color]) => ({ y: D.load[p][h], color })) })
    });
    $('#entry-open').onclick = () => go('simulator');
  }
};
