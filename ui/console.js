/* ChargeWise local console; immutable research results arrive from Python. */
const $ = s => document.querySelector(s),
  A = $('article'),
  names = ['Overview', 'Demand patterns', 'Forecast lab', 'Charging simulator', 'Data & methods'],
  titles = ['ChargeWise | EV Charging Demand Forecasting', 'What repeats every day and every week?', 'Which method predicted unseen hours best?', 'Did the forecast change the outcome?', 'How reliable is this result?'],
  subs = ['Explore the next 24 hours from a historical forecast origin.', 'Demand patterns · Caltech measurements and local calendar rhythms.', 'Forecast lab · compare models on the held-out November–December period.', 'Charging simulator · matched schedules and recorded session windows.', 'Data & methods · follow the evidence from measurements to decisions.'];
const glyphs = ['M3 11 12 3l9 8 M5 10v11h5v-7h4v7h5V10', 'M4 20V12 M9 20V7 M14 20V3 M19 20v-9', 'M9 3h6 M10 3v7L4 20h16l-6-10V3 M7 16h10', 'M3 15l2-6h14l2 6v5h-3v-2H6v2H3z M5 14h14 M7 9l2-4h6l2 4', 'M3 8l9-5 9 5-9 5z M3 12l9 5 9-5 M3 16l9 5 9-5', 'M13 2 4 14h7l-1 8 10-14h-8z', 'M12 2a10 10 0 1 0 .01 0 M12 6v6l4 2', 'M7 4h3V2h4v2h3v17H7z M13 8l-3 5h4l-2 4', 'M2 5l6 6 4-4 9 11 M15 18h6v-6'];
const icon = i => '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="' + glyphs[i] + '"/></svg>';
const fmt = (n, d = 1) => Number.isFinite(n) ? n.toLocaleString('en-US', {
    minimumFractionDigits: d,
    maximumFractionDigits: d
  }) : '—',
  pct = n => Number.isFinite(n) ? fmt(n * 100) + '%' : '—',
  money = n => '$' + fmt(n, 2),
  sum = a => a.reduce((s, x) => s + x, 0),
  avg = a => a.length ? sum(a) / a.length : NaN;
const opts = (vals, sel) => vals.map(v => '<option ' + (v === sel ? 'selected' : '') + '>' + v + '</option>').join('');
const panel = (title, sub, body, extra = '') => '<section class="panel ' + extra + '"><h2>' + title + '</h2><p class="sub">' + sub + '</p>' + body + '</section>';
const kpi = (i, label, value, detail) => '<div class="card"><label>' + icon(i) + label + '</label><strong>' + value + '</strong><small>' + detail + '</small></div>';
const table = (heads, rows) => '<div class="tablewrap"><table><thead><tr>' + heads.map(t => '<th>' + t + '</th>').join('') + '</tr></thead><tbody>' + rows.map(r => '<tr>' + r.map(x => '<td>' + x + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>';
const clock = (ms) => new Date(ms).toLocaleTimeString('en-US', {
    timeZone: 'America/Los_Angeles',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short'
  }),
  localDate = ms => new Date(ms).toLocaleDateString('en-CA', {
    timeZone: 'America/Los_Angeles'
  });
let S, D, B, page = 0,
  model = '',
  policy = 'Forecast guided',
  band = 80,
  reveal = false,
  score = 'mae',
  decomposition = 'Trend',
  month = 'All months',
  frequency = 'Daily',
  labModel = 'Fourier + calendar',
  playing = false,
  time = 10,
  deck = 0,
  selected = null,
  selectedVehicle = null,
  frame = 0,
  low = matchMedia('(prefers-reduced-motion: reduce)').matches,
  speed = 1;
let H = [],
  slots = {},
  nav = $('nav'),
  version = '';
const send = (type, data) => parent.postMessage({
  isStreamlitMessage: true,
  type: 'streamlit:' + type,
  ...data
}, '*');
const height = () => send('setFrameHeight', {
  height: window.innerHeight || 768
});

function go(n, action) {
  playing = false;
  cancelAnimationFrame(frame);
  page = n;
  render();
  document.scrollingElement.scrollTo({
    top: 0,
    behavior: 'instant'
  });
  if (action) requestAnimationFrame(action);
}
let pending = null,
  resumeAfterRequest = false,
  scenarioNavigation = false;

function settings(day) {
  return {
    date: day.date,
    capacity: day.capacity,
    flat: day.flat,
    factor: day.factor,
    arrival_model: day.arrivalModel
  }
}

function matches(a, b) {
  return Object.keys(a).every(k => a[k] === b[k])
}

function request(changes) {
  const resume = playing;
  playing = false;
  const current = settings(D),
    next = {
      ...current,
      ...changes
    };
  if (matches(current, next)) {
    playing = resume;
    render();
    finishScenarioNavigation();
    return
  }
  pending = next;
  resumeAfterRequest = resume;
  $('#busy').hidden = false;
  send('setComponentValue', {
    dataType: 'json',
    value: next
  })
}
window.addEventListener('message', e => {
  if (e.source !== parent || e.data.type !== 'streamlit:render') return;
  const a = e.data.args;
  if (!a.day || (pending && !matches(pending, settings(a.day)))) return;
  const wasPending = Boolean(pending);
  pending = null;
  S = a.study;
  B = a.analysis;
  const changed = D?.date !== a.day.date;
  D = a.day;
  if (changed) {
    time = 10;
    selected = null;
    selectedVehicle = null;
    playing = false;
    const occupancy = Array(Math.ceil(D.stations.length / 18)).fill(0);
    D.cars.filter(c => c.arr <= time && time < c.dep).forEach(c => occupancy[Math.floor(c.bay / 18)]++);
    deck = occupancy.indexOf(Math.max(...occupancy))
  }
  model = model || S.experiment.energy.winner;
  slots = {};
  for (const [p, id, h, k] of D.actions)(slots[p + '|' + id] ??= []).push([h, k]);
  if (version !== S.experiment.hourly_sha256) {
    H = S.hourly.map(r => {
      let ms = Date.parse(r.timestamp);
      let dt = new Date(ms).toLocaleString('sv-SE', {
        timeZone: 'America/Los_Angeles'
      });
      return {
        ...r,
        ms,
        date: dt.slice(0, 10),
        month: dt.slice(0, 7),
        dow: (new Date(dt.slice(0, 10) + 'T12:00Z').getUTCDay() + 6) % 7,
        hour: +dt.slice(11, 13)
      }
    });
    version = S.experiment.hourly_sha256
  }
  $('#busy').hidden = true;
  $('#date').innerHTML = opts(S.dates, D.date);
  $('#date').onchange = e => request({
    date: e.target.value
  });
  if (wasPending && !changed) playing = resumeAfterRequest;
  resumeAfterRequest = false;
  render();
  if (wasPending) finishScenarioNavigation();
  height()
});
send('componentReady', {
  apiVersion: 1
});
let resizeTimer;
window.addEventListener('resize', () => {
  height();
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (page === 3 && engine && $('#garage')) paint(true)
  }, 100);
});

function render() {
  const scrollPosition = document.scrollingElement.scrollTop;
  cancelAnimationFrame(frame);
  const resume = page === 3 && playing;
  document.querySelectorAll('.js-plotly-plot').forEach(p => Plotly.purge(p));
  nav.innerHTML = names.map((n, i) => '<button class="' + (page === i ? 'active' : '') + '" '+(page===i?'aria-current="page"':'')+' onclick="go(' + i + ')">' + icon(i) + n + '</button>').join('');
  $('#title').textContent = titles[page];
  $('#back-overview').hidden = page === 0;
  $('#sub').textContent = subs[page];
  $('#status').textContent = ['Historical replay', 'Measured energy', 'Held-out forecasts', 'Simulated replay', 'Verified study'][page];
  [home, patterns, lab, simulator, methods][page]();
  document.scrollingElement.scrollTo({
    top: scrollPosition,
    behavior: 'instant'
  });
  if (resume) {
    playing = true;
    lastTick = performance.now();
    frame = requestAnimationFrame(tick)
  }
}
const teal = '#007e75',
  amber = '#c58229',
  colors = [teal, amber, '#637d9a', '#9b6b90'];

function plot(id, traces, ytitle, h = 240, layout = {}) {
  let el = document.getElementById(id);
  if (!el) return;
  return Plotly.newPlot(el, traces, {
    height: h,
    margin: {
      l: 49,
      r: 15,
      t: 18,
      b: 45
    },
    paper_bgcolor: 'white',
    plot_bgcolor: 'white',
    colorway: colors,
    font: {
      family: 'Segoe UI, sans-serif',
      size: 12,
      color: '#354e50'
    },
    showlegend: traces.length > 1,
    legend: {
      orientation: 'h',
      x: 0,
      y: -.23
    },
    hovermode: 'x unified',
    xaxis: {
      automargin: true,
      showgrid: false
    },
    yaxis: {
      title: {
        text: ytitle,
        font: {
          size: 11
        }
      },
      gridcolor: '#e0e9e5',
      rangemode: 'tozero',
      automargin: true
    },
    ...layout
  }, {
    responsive: true,
    displayModeBar: false,
    scrollZoom: false
  })
}

function line(x, y, name, color = teal, dash = 'solid') {
  return {
    type: 'scatter',
    mode: 'lines',
    x,
    y,
    name,
    line: {
      color,
      width: 2.5,
      dash
    },
    connectgaps: false
  }
}

function forecastControls() {
  return '<div class="controls"><label>Model <select id="model">' + opts(Object.keys(D.forecast), model) + '</select></label><label>Interval <select id="band">' + opts(['80%', '95%'], band + '%') + '</select></label><label><input type="checkbox" id="reveal" ' + (reveal ? 'checked' : '') + '> Reveal actuals</label></div>'
}

function bindForecast() {
  $('#model').onchange = e => {
    model = e.target.value;
    render()
  };
  $('#band').onchange = e => {
    band = parseInt(e.target.value);
    render()
  };
  $('#reveal').onchange = e => {
    reveal = e.target.checked;
    render()
  }
}

const metric = p => D.metrics.find(r => r.policy === p),
  held = p => S.performance.find(r => r.policy === p);

function methods() {
  let q = S.quality,
    m = q.driver_inputs;
  A.innerHTML = '<div class="cards">' + kpi(4, 'Valid traces', fmt(q.traces_overlapping, 0), 'Sessions overlapping 2019') + kpi(0, 'Station IDs', q.stations, 'California Garage 01') + kpi(6, 'Available hours', fmt(q.available_hours, 0), 'Regular UTC hourly index') + kpi(2, 'Matched sessions', fmt(m.matched, 0), 'ID, station and time verified') + '</div>' + panel('From measurements to decisions', 'Caltech · January 1 to December 31, 2019 · Pacific time', '<div class="method-flow">' + [
    ['Measurements', 'Observed hourly energy', 'Timestamped energy counters'],
    ['Seasonal analysis', 'Daily & weekly patterns', 'MSTL and Fourier terms'],
    ['Forecast', 'Next 24 elapsed hours', 'Compare fitted models'],
    ['Historical evaluation', 'Unseen November–December', 'MAE, RMSE and coverage'],
    ['Charging decision', 'Matched replay', 'Cost, peak and fulfillment']
  ].map((v, i) => '<div class="flow-step">' + icon([4, 1, 5, 2, 3][i]) + '<b>' + v[0] + '</b><span>' + v[1] + '</span><small>' + v[2] + '</small></div>').join('') + '</div>' + chartNote('Fit January–August; select and calibrate September–October. Each historical local-midnight forecast uses only earlier available history and known calendar features.')) + panel('Metric definitions', 'Scope, units and source of displayed evidence', table(['Measure', 'Scope and units', 'Provenance'], [
    ['Peak / busiest hour', 'Selected forecast · max hourly average kW / local time', 'Energy predictions'],
    ['Daily energy', '24 elapsed hours · sum of forecast kWh', 'Energy predictions'],
    ['Peak reduction', 'Selected replay · 100 × (immediate − policy) / immediate', 'Hourly policy schedules'],
    ['Error / coverage', 'Held-out measured hours · kWh / percent', 'Forecast metrics'],
    ['Bill / service', 'Scenario window · USD / kWh; fulfillment at departure', 'Hourly costs and driver outcomes']
  ])) + panel('Coverage and missingness', 'Hours with unresolved energy gaps are excluded from scoring.', table(['Month', 'Elapsed hours', 'Available', 'Measured kWh', 'Trace arrivals'], q.monthly.map(r => [r.month, r.hours, r.available, fmt(r.measured_kwh), r.arrivals]))) + panel('Sources and reproducibility', 'Public ACN-Data · Lee, Li & Low (2019)', '<p><a target="_blank" href="https://github.com/tongxin-li/ACN-Data-Static">Static measurement archive</a> · <a target="_blank" href="https://ev.caltech.edu/dataset.html">Caltech session portal</a> · <a target="_blank" href="https://doi.org/10.1145/3307772.3328313">Original paper</a></p><details><summary>Technical appendix</summary><p>Source commit ' + q.source_commit_or_hash + '. ' + q.invalid_intervals + ' invalid intervals and ' + q.duplicate_timestamps + ' duplicate timestamps were audited. ' + q.power_fallback_traces + ' traces used measured power. ' + m.unmatched_trace_records + ' traces lack a verified metadata match.</p><p>XGBoost uses 140 trees, depth 5 and direct horizon features. Fourier orders are compared on validation. Empirical absolute-error quantiles calibrate intervals by horizon. Sample size supports daily and weekly analysis.</p><p>The rolling LP minimizes energy charges + $0.30/kW peak penalty + $12/kWh unmet-energy penalty, with 6.6 kW per session and an adjustable hourly site ceiling. Assumed time-of-use rates are $0.37/kWh from 16:00 to 21:00 and $0.13/kWh otherwise. Unknown requests and dwell times use training profiles. Decisions run hourly. Animation interpolates saved interval energy over the usable connected portion of its hour.</p><code>python -m chargewise.pipeline<br>python -m streamlit run app.py</code></details><h3 style="margin-top:16px">Download study results</h3>' + ['hourly.csv', 'predictions_energy.csv', 'predictions_arrivals.csv', 'metrics_energy.csv', 'metrics_arrivals.csv', 'replay_metrics.csv', 'data_quality.md'].map(x => '<a class="download" download href="/app/static/' + x + '">' + x + ' ↓</a>').join(''))
}

let settingsExpanded = false,
  settingsFlash;
let engine, lastTick = 0,
  lastPaint = 0,
  zoom = 1;

function simulator() {
  const decks = Array.from({
    length: Math.ceil(D.stations.length / 18)
  }, (_, i) => 'Bays ' + String(18 * i + 1).padStart(2, '0') + '–' + Math.min(D.stations.length, 18 * i + 18));
  const b = metric('Immediate'),
    o = metric(policy),
    redu = b.peak_kw ? 100 * (1 - o.peak_kw / b.peak_kw) : NaN;
  const topSettings = '<section class="panel scenario-settings" id="scenario-settings"><details id="settings-details" ' + (settingsExpanded ? 'open' : '') + '><summary>Scenario settings <span class="settings-summary">' + D.capacity + ' kW · ' + (D.flat ? 'Flat tariff' : 'Time-of-use tariff') + ' · ' + D.arrivalModel + '</span></summary><p class="sub">Apply shared inputs to all six strategies. Full-period evidence below retains the recorded default experiment.</p>' + '<form class="scenario" id="scenario"><label>Site limit (kW)<input type="number" id="cap" min="20" max="140" value="' + D.capacity + '"></label><label>Assumed tariff<select id="tariff">' + opts(['Time of use', 'Flat'], D.flat ? 'Flat' : 'Time of use') + '</select></label><label>Estimated energy needs ×<select id="factor">' + opts([.5, 1, 1.5], D.factor) + '</select></label><label>Arrival forecast<select id="arrival">' + opts(S.arrivalModels, D.arrivalModel) + '</select></label><button class="primary">Run scenario →</button><button type="button" id="defaults">Restore defaults</button></form>' + '</details></section>';
  const lead = '<div class="decision-banner"><div><span class="scope-label">Matched selected-day outcome · ' + D.date + '</span><h2>' + comparisonFinding(b, o) + '</h2><p class="note">The replay uses hourly decisions, recorded connections and requests where available, and training-period estimates for missing inputs.</p></div><button class="primary" id="adjust-top">Adjust scenario ↑</button></div>';
  A.innerHTML = lead + topSettings + '<div class="garagegrid"><section class="panel garagepanel"><div class="panelhead"><div><h2>Garage simulation</h2><p class="sub">Caltech Garage 01 · schematic decks · ' + D.stations.length + ' mapped stations</p></div><select aria-label="Charging strategy" id="policy">' + opts(D.policies, policy) + '</select></div><div class="controls"><select aria-label="Garage deck" id="deck">' + opts(decks, decks[deck]) + '</select><span class="legend"><b style="color:#007e75">●</b> Charging &nbsp; <b style="color:#b47526">●</b> Waiting &nbsp; ✓ Complete &nbsp; · Empty bay = available</span></div><canvas tabindex="0" aria-label="Isometric charging garage. Select a bay below for keyboard access." id="garage"></canvas><div id="live" class="live"></div><div class="clock"><button id="play" class="primary" aria-label="Play or pause">▶</button><strong id="time"></strong><input id="scrub" aria-label="Replay time in hours" type="range" min="0" max="24" step=".001"><select id="speed" aria-label="Playback speed">' + opts(['1×', '4×', '12×'], speed + '×') + '</select></div><div class="controls"><button id="back" title="Previous hour">−1 h</button><button id="next" title="Next hour">+1 h</button><button id="reset">Start of day</button><button id="zoom">Zoom / reset</button><label><input id="low" type="checkbox" ' + (low ? 'checked' : '') + '> Reduced motion</label></div><small>1× = one replay minute per second. Site load is the scheduled hourly average.</small></section><section class="panel inspector"><h2>Vehicle inspector</h2><p class="sub">Select a vehicle or charging bay.</p><select id="bay" aria-label="Inspect bay"></select><div id="ins"></div><button class="primary adjust" id="adjust">Adjust scenario →</button></section></div>' + '<div id="scenario-comparison" tabindex="-1">' + panel('Scenario comparison', 'End of the selected 24-hour window · ' + policy, '<div class="cards">' + kpi(8, 'Peak reduction', Number.isFinite(redu) ? fmt(redu) + '%' : signed(o.peak_kw - b.peak_kw) + ' kW', fmt(b.peak_kw) + ' → ' + fmt(o.peak_kw) + ' kW') + kpi(7, 'Energy charge', money(o.cost), (o.cost >= b.cost ? '+' : '−') + money(Math.abs(o.cost - b.cost)) + ' vs immediate') + kpi(5, 'Energy served', fmt(o.energy_served_window) + ' kWh', 'Immediate ' + fmt(b.energy_served_window) + ' kWh') + kpi(0, 'Fully served', pct(o.fully_served), fmt(o.unmet_kwh) + ' kWh unmet') + '</div><p class="note">' + (o.energy_served_window < b.energy_served_window - .01 ? 'Fewer kWh were served than with immediate charging. Compare costs alongside this service difference.' : 'Fulfillment is measured for drivers whose departure falls inside the selected window.') + '</p>') + scenarioAudit(b, o) + '<button class="primary compare-adjust" id="adjust-results">Adjust scenario ↑</button></div>' + panel('Load through the day', 'Immediate versus ' + policy.toLowerCase() + ' · cursor follows the replay clock', '<div id="compare"></div>' + chartNote(policy + ' peaks at ' + fmt(o.peak_kw) + ' kW; immediate reaches ' + fmt(b.peak_kw) + ' kW. Click any hour to move the garage clock. Peak values are hourly averages under the assumed site limit.')) + fullPeriodEvidence() + '<div class="bottom-actions"><button class="primary" id="adjust-bottom">Adjust scenario ↑</button><button class="link" id="back-garage">Back to garage ↑</button></div>';
  engine = garageRenderer($('#garage'), low);
  engine.setZoom(zoom);
  $('#settings-details').ontoggle = () => {
    if ($('#settings-details')) settingsExpanded = $('#settings-details').open
  };
  ['#adjust', '#adjust-top', '#adjust-results', '#adjust-bottom'].forEach(id => $(id).onclick = adjustScenario);
  $('#back-garage').onclick = () => scrollToElement('.garagegrid');
  const update = (t) => {
    time = Math.max(0, Math.min(24, t));
    paint(true)
  };
  $('#policy').onchange = e => {
    policy = e.target.value;
    render()
  };
  $('#deck').onchange = e => {
    deck = e.target.selectedIndex;
    selected = null;
    paint(true)
  };
  $('#speed').onchange = e => {
    speed = parseInt(e.target.value);
    lastTick = performance.now()
  };
  $('#scrub').oninput = e => update(+e.target.value);
  $('#back').onclick = () => update(Math.ceil(time) - 1);
  $('#next').onclick = () => update(Math.floor(time) + 1);
  $('#reset').onclick = () => {
    playing = false;
    update(0)
  };
  $('#low').onchange = e => {
    low = e.target.checked;
    engine.setLow(low);
    paint(true)
  };
  $('#zoom').onclick = () => {
    zoom = zoom === 1 ? 1.16 : 1;
    engine.setZoom(zoom);
    paint(true)
  };
  $('#play').onclick = () => {
    playing = !playing;
    cancelAnimationFrame(frame);
    if (playing && time >= 24) time = 0;
    lastTick = performance.now();
    paint(true);
    if (playing) frame = requestAnimationFrame(tick)
  };
  $('#garage').onclick = e => {
    const r = e.target.getBoundingClientRect(),
      bay = engine.pick(e.clientX - r.left, e.clientY - r.top);
    if (bay !== undefined) {
      selected = bay;
      selectedVehicle = null;
      paint(true)
    }
  };
  $('#garage').onpointermove = e => {
    const rect = e.target.getBoundingClientRect();
    const bay = engine.pick(e.clientX - rect.left, e.clientY - rect.top);
    if (bay === undefined) {
      e.target.title = '';
      return
    }
    const car = D.cars.find(c => c.bay === bay && c.arr <= time && time < c.dep);
    e.target.title = 'Bay ' + (bay + 1) + (car ? ' · EV ' + car.id.slice(0, 5).toUpperCase() : ' · Available')
  };
  $('#bay').onchange = e => {
    selected = +e.target.value;
    selectedVehicle = null;
    deck = Math.floor(selected / 18);
    $('#deck').selectedIndex = deck;
    paint(true)
  };
  $('#scenario').onsubmit = e => {
    e.preventDefault();
    scenarioNavigation = true;
    request({
      capacity: +$('#cap').value,
      flat: $('#tariff').value === 'Flat',
      factor: +$('#factor').value,
      arrival_model: $('#arrival').value
    })
  };
  $('#defaults').onclick = () => {
    scenarioNavigation = true;
    request({
      capacity: 60,
      flat: false,
      factor: 1,
      arrival_model: S.experiment.arrivals.winner
    });
  };
  let x = [...Array(24).keys()];
  plot('compare', [line(x, D.load.Immediate, 'Immediate', amber, 'dash'), line(x, D.load[policy], policy, teal), line(x, x.map(() => D.capacity), 'Site limit', '#687a76', 'dot')], 'Hourly average kW', 195, {
    xaxis: {
      tickvals: [0, 4, 8, 12, 16, 20],
      ticktext: [0, 4, 8, 12, 16, 20].map(h => clock(D.start + h * 3600000)),
      range: [0, 24]
    }
  }).then(el => el.on('plotly_click', event => update(+event.points[0].x)));
  $('#bay').innerHTML = D.stations.map((s, i) => '<option value="' + i + '">Bay ' + String(i + 1).padStart(2, '0') + ' · ' + s + '</option>').join('');
  paint(true)
}

function tick(now) {
  if (!playing || page !== 3) return;
  time = advanceReplay(time, now - lastTick, speed);
  lastTick = now;
  if (time >= 24) playing = false;
  if (now - lastPaint > (low ? 125 : 45) || !playing) {
    paint(false);
    lastPaint = now
  }
  if (playing) frame = requestAnimationFrame(tick)
}
let lastDetail = -1;

function paint(force) {
  let cars = D.cars.map(c => ({
      ...c,
      s: vehicleState(c, time, policy, slots[policy + '|' + c.id] || [])
    })),
    on = cars.filter(v => v.s.connected),
    active = on.filter(v => v.s.power > .001);
  if (selected === null) selected = (active.find(v => Math.floor(v.bay / 18) === deck) || on.find(v => Math.floor(v.bay / 18) === deck))?.bay ?? deck * 18;
  engine.draw(cars, time, deck, selected, D.stations, selectedVehicle);
  if (!force && Math.abs(time - lastDetail) < .012) return;
  lastDetail = time;
  $('#bay').value = selected;
  $('#scrub').value = time;
  $('#play').textContent = playing ? 'Ⅱ' : '▶';
  $('#time').textContent = clock(D.start + time * 3600000);
  let departed = cars.filter(v => v.dep <= time && v.s.remaining > .001),
    collisions = on.length - new Set(on.map(c => c.bay)).size;
  $('#live').title = 'Interpolated vehicle rates now total ' + fmt(sum(active.map(v => v.s.power))) + ' kW. The site meter and capacity use hourly averages.';
  $('#live').innerHTML = '<span><b>' + on.length + '</b> connected</span><span><b>' + active.length + '</b> charging</span><span><b>' + fmt(time === 24 ? 0 : D.load[policy][Math.floor(time)]) + ' / ' + D.capacity + '</b> kW</span><span><b>' + fmt(sum(cars.map(v => v.s.dayEnergy))) + '</b> kWh served</span><span><b>' + departed.length + '</b> departed unmet</span>' + (collisions ? ' · ' + collisions + ' shared-bay overflow' : '');
  let atBay = on.filter(v => v.bay === selected),
    v = atBay.find(c => c.id === selectedVehicle) || atBay[0] || cars.filter(c => c.bay === selected && c.dep <= time).sort((a, b) => b.dep - a.dep)[0];
  if (!v) {
    $('#ins').innerHTML = '<div class="inspect"><strong>Bay ' + (selected + 1) + '</strong>Available</div><p class="note">No vehicle connected at this time.</p>'
  } else {
    let s = v.s,
      ss = slots[policy + '|' + v.id] || [],
      state = s.state,
      field = (l, r) => '<div class="detail"><span>' + l + '</span><b>' + r + '</b></div>';
    $('#ins').innerHTML = '<div class="inspect"><strong>EV ' + v.id.slice(0, 5).toUpperCase() + '</strong><span class="chip ' + (state.includes('unmet') ? 'unmet' : state === 'Waiting' ? 'waiting' : '') + '">' + state + '</span><p class="sub">Bay ' + (selected + 1) + ' · ' + (s.recorded ? 'Recorded request' : 'Estimated request') + '</p><canvas class="preview" aria-label="Selected vehicle illustration"></canvas><div class="bar"><i style="width:' + s.progress + '%"></i></div><small>' + pct(s.progress / 100) + ' of request fulfilled</small></div>' + field('Arrival', clock(D.start + v.arr * 3600000)) + field(s.connected ? 'Planned departure' : v.estimated ? 'Scenario departure' : 'Observed departure', clock(D.start + (s.connected ? s.deadline : v.dep) * 3600000)) + field('Requested', fmt(s.goal) + ' kWh') + field('Delivered / left', fmt(s.served) + ' / ' + fmt(s.remaining) + ' kWh') + field('Interpolated rate', fmt(s.power) + ' kW') + '<p class="note">' + (s.connected ? (s.power ? 'Serving the current allocation.' : s.remaining > .001 ? 'Awaiting an hourly allocation.' : 'Request complete.') : 'Bay available · last departure shown.') + '</p><svg width="100%" height="31" viewBox="0 0 240 31" aria-label="Charging delivered up to replay time">' + ss.filter(([h]) => h < time).map(([h, k]) => {
      const delivered = k * Math.min(1, (time - h) / (Math.min(h + 1, v.dep) - h));
      return '<rect x="' + h * 10 + '" y="' + (30 - delivered * 4) + '" width="8" height="' + delivered * 4 + '" fill="#268b78"/> '
    }).join('') + '</svg><small>Charging timeline · midnight to midnight</small>' + (atBay.length > 1 ? '<label>Shared bay · inspect session<select id="overflow">' + atBay.map(c => '<option value="' + c.id + '" ' + (v.id === c.id ? 'selected' : '') + '>EV ' + c.id.slice(0, 5).toUpperCase() + '</option>').join('') + '</select></label>' : '')
  }
  const overflow = $('#overflow');
  if (overflow) overflow.onchange = e => {
    selectedVehicle = e.target.value;
    paint(true)
  };
  const preview = $('#ins .preview');
  if (preview) garageRenderer(preview, true).preview(selected);
  Plotly.relayout('compare', {
    shapes: [{
      type: 'line',
      x0: time,
      x1: time,
      y0: 0,
      y1: 1,
      yref: 'paper',
      line: {
        color: '#234941',
        width: 2
      }
    }]
  })
}
