/* Research views use only saved study results and matched scenario schedules. */
const HOUR = 3600000,
  weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
  slate = '#526b79';
let leadHour=12;
let selectedCell = null,
  patternFocusDate = null,
  completeOnly = false,
  minCoverage = 0,
  forecastZoom = null;

function forecastDay(m = model) {
  const rows = D.forecast[m],
    peakIndex = rows.reduce((i, r, j) => r.forecast > rows[i].forecast ? j : i, 0),
    peakMs = D.start + peakIndex * HOUR;
  return {
    rows,
    peakIndex,
    peak: rows[peakIndex].forecast,
    energy: sum(rows.map(r => r.forecast)),
    peakMs,
    peakTime: clock(peakMs),
    peakDate: localDate(peakMs)
  };
}
const signed = (n, d = 1) => Number.isFinite(n) ? (n > 1e-8 ? '+' : n < -1e-8 ? '−' : '') + fmt(Math.abs(n), d) : '—';
const localLabel = ms => new Date(ms).toLocaleDateString('en-US', {
  timeZone: 'America/Los_Angeles',
  month: 'short',
  day: 'numeric'
}) + ' · ' + clock(ms);
const metricScore = name => S.scores.find(r => r.split === 'test' && r.model === name);
const heatDate = ms => ({
  dow: (new Date(localDate(ms) + 'T12:00Z').getUTCDay() + 6) % 7,
  hour: +new Date(ms).toLocaleString('en-GB', {
    timeZone: 'America/Los_Angeles',
    hour: '2-digit',
    hourCycle: 'h23'
  })
});
const chartNote = message => '<p class="chart-note">' + message + '</p>';

function scrollToElement(selector, focusSelector = null) {
  const el = $(selector);
  if (!el) return;
  const root = document.scrollingElement,
    top = root.scrollTop + el.getBoundingClientRect().top - 16;
  root.scrollTo({
    top: Math.max(0, top),
    behavior: 'instant'
  });
  if (focusSelector) $(focusSelector)?.focus({
    preventScroll: true
  });
}

function historyHours(n) {
  const byTime = new Map(H.map(r => [r.ms, r.energy_kwh]));
  return Array.from({
    length: n
  }, (_, i) => ({
    h: i - n,
    energy: byTime.get(D.start + (i - n) * HOUR) ?? null
  }));
}

function spark(values) {
  const valid = values.filter(Number.isFinite);
  if (!valid.length) return '';
  const scale = Math.max(...valid, 1);
  let d = '',
    previous = false;
  values.forEach((v, i) => {
    if (Number.isFinite(v)) {
      d += (previous ? 'L' : 'M') + (i / (values.length - 1) * 100).toFixed(1) + ',' + (25 - v / scale * 23).toFixed(1);
      previous = true
    } else previous = false
  });
  return '<svg class="spark" viewBox="0 0 100 27" aria-hidden="true"><path d="' + d + '" fill="none" stroke="currentColor" stroke-width="1.8" vector-effect="non-scaling-stroke"/></svg>';
}

function hourStrip(peakIndex) {
  return '<div class="hourstrip" aria-hidden="true">' + Array.from({
    length: 24
  }, (_, i) => '<i ' + (i === peakIndex ? 'class="atpeak"' : '') + '></i>').join('') + '</div>';
}

function researchCard(id, iconId, label, value, unit, detail, mini = '') {
  return '<button class="research-card" type="button" id="kpi-' + id + '" aria-label="' + label + ', '+value+' '+unit+' — ' + detail + '"><span class="research-label">' + icon(iconId) + '<span>' + label + '</span><span class="card-action" aria-hidden="true">↗</span></span><span class="research-value">' + value + ' <small>' + unit + '</small></span><span class="research-detail">' + detail + '</span>' + mini + '</button>';
}

function missingShapes(x, y) {
  const groups = [];
  let start = null;
  for (let i = 0; i <= y.length; i++) {
    if (i < y.length && y[i] === null) {
      if (start === null) start = i
    } else if (start !== null) {
      groups.push({
        type: 'rect',
        xref: 'x',
        yref: 'paper',
        x0: x[start] - .5,
        x1: x[i - 1] + .5,
        y0: 0,
        y1: 1,
        fillcolor: '#f2d9a577',
        line: {
          width: 0
        },
        layer: 'below'
      });
      start = null
    }
  }
  return groups;
}

function forecast(id, other = null) {
  const f = forecastDay(),
    prior = historyHours(48),
    x = f.rows.map((_, i) => i),
    hx = prior.map(r => r.h),
    hy = prior.map(r => r.energy);
  const labels = xs => xs.map(h => localLabel(D.start + h * HOUR));

  function timed(xs, ys, name, color, dash = 'solid') {
    return {
      ...line(xs, ys, name, color, dash),
      customdata: labels(xs),
      hovertemplate: '%{customdata}<br>%{y:.2f} kW<extra>' + name + '</extra>'
    };
  }
  const traces = [timed(hx, hy, 'Observed history', slate), {
      ...timed(x, f.rows.map(r => r['lower' + band]), 'Lower bound', teal),
      line: {
        width: 0
      },
      showlegend: false,
      hoverinfo: 'skip'
    }, {
      ...timed(x, f.rows.map(r => r['upper' + band]), band + '% prediction interval', teal),
      fill: 'tonexty',
      fillcolor: '#c9eee4aa',
      line: {
        width: 0
      },
      hoverinfo: 'skip'
    },
    timed(x, f.rows.map(r => r.forecast), model, teal)
  ];
  if (reveal) {
    traces.push(timed(x, f.rows.map(r => r.actual), 'Measured actuals', amber, 'dot'));
    const observed = x.filter(i => f.rows[i].actual !== null);
    if (observed.length) {
      const i = observed.reduce((best, hour) => f.rows[hour].actual > f.rows[best].actual ? hour : best);
      traces.push({type:'scatter', mode:'markers', x:[i], y:[f.rows[i].actual],
        name:observed.length === 24 ? 'Measured peak' : 'Highest available actual',showlegend:false,
        marker:{symbol:'diamond',size:9,color:amber,line:{color:'white',width:1}},
        customdata:labels([i]),hovertemplate:'%{customdata}<br>%{y:.2f} kW<extra>%{fullData.name}</extra>'});
    }
  }
  if (other && other !== model) traces.push(timed(x, D.forecast[other].map(r => r.forecast), other, '#6574a5', 'dash'));
  const missing = [...prior.filter(r => r.energy === null).map(r => r.h), ...(reveal ? x.filter(h => f.rows[h].actual === null) : [])];
  if (missing.length) traces.push({
    type: 'scatter',
    mode: 'markers',
    name: 'Unavailable hour',
    x: missing,
    y: missing.map(() => 0),
    customdata: labels(missing),
    marker: {
      symbol: 'x',
      size: 8,
      color: '#aa772f'
    },
    hovertemplate: '%{customdata}<br>Measurement unavailable<extra></extra>'
  });
  traces.push({
    type: 'scatter',
    mode: 'markers',
    x: [f.peakIndex],
    y: [f.peak],
    name: 'Forecast peak',
    marker: {
      size: 11,
      color: teal,
      line: {
        width: 2,
        color: 'white'
      }
    },
    showlegend: false,
    hovertemplate: localLabel(f.peakMs) + '<br>%{y:.2f} kW<extra>Forecast peak</extra>'
  });
  const ticks = [-48, -36, -24, -12, 0, 6, 12, 18, 23];
  const annotations = [{
    x: 0,
    y: 1.04,
    yref: 'paper',
    text: 'Forecast issued',
    showarrow: false,
    xanchor: 'left',
    font: {
      size: 12,
      color: '#1f504a'
    },
    bgcolor: '#f1faf6'
  }, {
    x: f.peakIndex,
    y: f.peak,
    text: fmt(f.peak) + ' kW · ' + f.peakTime.replace(/:00 /, ' '),
    ax: 0,
    ay: -30,
    arrowhead: 2,
    bgcolor: '#ffffff',
    bordercolor: '#a6cfc4',
    font: {
      color: '#214d45',
      size: 12
    }
  }];
  const shapes = [{
    type: 'rect',
    xref: 'x',
    yref: 'paper',
    x0: 0,
    x1: 24,
    y0: 0,
    y1: 1,
    line: {
      width: 0
    },
    fillcolor: '#edf8f4',
    layer: 'below'
  }, ...missingShapes(hx, hy), ...(reveal ? missingShapes(x, f.rows.map(r => r.actual)) : []), {
    type: 'line',
    xref: 'x',
    yref: 'paper',
    x0: 0,
    x1: 0,
    y0: 0,
    y1: 1,
    line: {
      color: '#3e746b',
      width: 2,
      dash: 'dash'
    }
  }];
  return plot(id, traces, 'Hourly average kW', page === 0 ? (innerWidth >= 1650 ? 375 : 315) : 340, {
    margin: {
      l: 57,
      r: 22,
      t: 33,
      b: 65
    },
    xaxis: {
      type: 'linear',
      range: forecastZoom || [-48, 24],
      tickmode: 'array',
      tickvals: ticks,
      ticktext: ticks.map(h => localLabel(D.start + h * HOUR).replace(' · ', '<br>')),
      showgrid: false,
      automargin: true
    },
    yaxis: {
      title: 'Hourly average kW',
      rangemode: 'tozero',
      gridcolor: '#dde7e5',
      automargin: true
    },
    shapes,
    annotations,
    legend: {
      orientation: 'h',
      x: 0,
      y: -.26
    },
    hovermode: 'x unified'
  });
}

function focusForecast(hour) {
  forecastZoom = [Math.max(-48, hour - 5), Math.min(24, hour + 6)];
  scrollToElement('#timeline');
  const ticks = Array.from({
    length: 11
  }, (_, i) => hour + i - 5).filter(h => h >= -48 && h < 24);
  Plotly.relayout('forecast', {
    'xaxis.range': forecastZoom,
    'xaxis.tickvals': ticks,
    'xaxis.ticktext': ticks.map(h => localLabel(D.start + h * HOUR).replace(' · ', '<br>'))
  });
}

function resetForecast() {
  forecastZoom = null;
  const ticks = [-48, -36, -24, -12, 0, 6, 12, 18, 23];
  Plotly.relayout('forecast', {
    'xaxis.range': [-48, 24],
    'xaxis.tickvals': ticks,
    'xaxis.ticktext': ticks.map(h => localLabel(D.start + h * HOUR).replace(' · ', '<br>'))
  });
}

function intervalSummary() {
  const measured = forecastDay().rows.filter(r => r.actual !== null).length,
    available = historyHours(48).filter(r => r.energy !== null).length;
  return available + '/48 prior hours observed; ' + measured + '/24 forecast-window measurements available in the historical record. ' + band + '% interval covered ' + pct(metricScore(model)['coverage' + band]) + ' of matched test hours.';
}

function comparisonFinding(a = metric('Immediate'), b = metric(policy)) {
  const energy = b.energy_served_window - a.energy_served_window,
    cost = b.cost - a.cost,
    peak = b.peak_kw - a.peak_kw;
  const energyText = Math.abs(energy) < .005 ? 'the same energy' : fmt(Math.abs(energy), Math.abs(energy) >= 1 ? 0 : 2) + ' kWh ' + (energy > 0 ? 'more' : 'less');
  const peakText = Math.abs(peak) < 1e-6 ? 'Both schedules reached the same peak.' : policy + ' had a ' + fmt(Math.abs(peak)) + ' kW ' + (peak < 0 ? 'lower' : 'higher') + ' peak.';
  return peakText + ' ' + (policy === 'Forecast guided' ? 'Forecast-guided charging' : policy) + ' delivered ' + energyText + ' and ' + (Math.abs(cost) < .005 ? 'cost the same.' : 'cost ' + money(Math.abs(cost)) + ' ' + (cost > 0 ? 'more.' : 'less.'));
}

function ranking(compact = false) {
  const winner = S.experiment.energy.winner,
    selected = [winner, 'Weekly naive', 'Daily naive', 'Holt-Winters', 'SARIMA (1,0,0)(1,0,0,24)', 'Fourier + calendar (3,3)'];
  const type = compact ? 'mae' : score,
    base = metricScore('Weekly naive');
  const rows = S.scores.filter(r => r.split === 'test' && (!compact || selected.includes(r.model))).sort((a, b) => b[type] - a[type]);
  const names = rows.map(r => r.model.startsWith('SARIMA') ? 'SARIMA' : r.model);
  return plot('rank', [{
    type: 'bar',
    orientation: 'h',
    x: rows.map(r => r[type]),
    y: names,
    customdata: rows.map(r => [r.model, base[type] ? 100 * (r[type] - base[type]) / base[type] : null, r.n]),
    marker: {
      color: rows.map(r => r.model === winner ? teal : r.model === 'Weekly naive' ? amber : r.model === model ? '#528da3' : '#accfc5')
    },
    text: rows.map(r => fmt(r[type], 2)),
    textposition: 'outside',
    cliponaxis: false,
    hovertemplate: '%{customdata[0]}<br>' + type.toUpperCase() + ': %{x:.3f} kWh<br>%{customdata[1]:+.1f}% vs weekly naïve<br>%{customdata[2]} matched hours<extra></extra>'
  }], '', compact ? 222 : 388, {
    margin: {
      l: compact ? 135 : 178,
      r: 44,
      t: 10,
      b: 44
    },
    xaxis: {
      title: type.toUpperCase() + ' (kWh)',
      range: [0, Math.max(...rows.map(r => r[type])) * 1.17],
      gridcolor: '#e0e9e5'
    },
    yaxis: {
      type: 'category',
      automargin: true
    },
    hovermode: 'closest',
    shapes: [{
      type: 'line',
      xref: 'x',
      yref: 'paper',
      x0: base[type],
      x1: base[type],
      y0: 0,
      y1: 1,
      line: {
        color: amber,
        dash: 'dot',
        width: 1.5
      }
    }]
  }).then(el => {
    el.on('plotly_click', event => {
      model = event.points[0].customdata[0];
      labModel = 'Weekly naive';
      forecastZoom = null;
      if (compact) go(2, () => scrollToElement('#lab-comparison'));
      else {
        render();
        scrollToElement('#timeline')
      }
    });
    return el;
  });
}

function home() {
  forecastZoom = null;
  const f = forecastDay(),
    winner = S.experiment.energy.winner,
    best = metricScore(winner),
    active = metricScore(model),
    base = metricScore('Weekly naive');
  const prev = historyHours(24),
    priorCount = prev.filter(r => r.energy !== null).length,
    priorEnergy = sum(prev.filter(r => r.energy !== null).map(r => r.energy));
  const b = metric('Immediate'),
    o = metric(policy),
    change = o.peak_kw - b.peak_kw,
    energyChange = o.energy_served_window - b.energy_served_window;
  $('#sub').textContent = 'On ' + f.peakDate + ', ' + model + ' expects the busiest hour at ' + f.peakTime + ' with ' + fmt(f.peak) + ' kW of average load.';
  const pctChange = base.mae ? 100 * (active.mae - base.mae) / base.mae : null;
  const energyDetail = priorCount === 24 ? 'Previous 24 h: ' + fmt(priorEnergy, 0) + ' kWh' : priorCount + '/24 previous hours observed · full total unavailable';
  const peakValue = b.peak_kw ? signed(100 * change / b.peak_kw) + '%' : signed(change) + ' kW';
  A.innerHTML = '<div class="scope-grid"><section class="scope forecast-scope"><div class="scope-label"><span></span>Selected forecast <small>' + D.date + '</small></div><div class="scope-cards three">' +
    researchCard('peak', 5, 'Forecast peak', fmt(f.peak), 'kW', 'Highest hourly average', spark(f.rows.map(r => r.forecast))) +
    researchCard('hour', 6, 'Busiest hour', f.peakTime.replace(':00', '').replace(/ P[SD]T$/, ''), '', f.peakDate + ' · Pacific time', hourStrip(f.peakIndex)) +
    researchCard('energy', 7, 'Forecast energy', fmt(f.energy, 0), 'kWh', energyDetail) +
    '</div></section><section class="scope evaluation-scope"><div class="scope-label"><span></span>Held-out evaluation <small>Nov–Dec</small></div><div class="scope-cards two">' +
    researchCard('best', 2, 'Best model', fmt(best.mae, 2), 'kWh MAE', winner + ' · validation winner') +
    researchCard('improvement', 8, 'Forecast improvement', Number.isFinite(pctChange) ? signed(pctChange) + '%' : signed(active.mae - base.mae) + ' kWh', 'MAE', model + ' vs weekly naïve') +
    '</div></section><section class="scope simulation-scope"><div class="scope-label"><span></span>Simulation</div><div class="scope-cards">' +
    researchCard('impact', 3, 'Charging impact', peakValue, 'peak', signed(energyChange) + ' kWh served · ' + policy) +
    '</div></section></div>' +
    '<section class="panel timeline-panel" id="timeline"><div class="panelhead"><div><h2>When will charging demand peak?</h2><p class="sub">48 observed hours before the forecast boundary · 24-hour horizon</p></div><button id="reset-timeline" class="link">↺ Reset view</button></div>' + forecastControls() +
    '<div id="forecast"></div>' + chartNote(intervalSummary() + ' ' + (model !== winner ? 'Validation winner: ' + winner + '.' : '')) + '</section>' +
    '<div class="duo overview-lower"><section class="panel" id="model-evidence"><h2>How well did the prediction work?</h2><p class="sub">Held-out energy MAE · same scored hours · lower is better</p><div id="rank"></div>' + chartNote(winner + ' averaged ' + fmt(best.mae, 2) + ' kWh of error per hour versus ' + fmt(base.mae, 2) + ' kWh for weekly naïve.') + '<button class="link" id="open-lab">Explore all models →</button></section>' +
    '<section class="panel decision-panel"><div class="scope-label"><span></span>Selected-day simulation</div><h2>Did shifting charging help?</h2><p class="decision-finding">' + comparisonFinding(b, o) + '</p><div class="decision-body"><div class="photo" role="img" aria-label="Charging garage architectural concept"></div><div><p class="note">Same sessions, site limit and tariff. Forecast error improvement does not guarantee better charging outcomes.</p><button class="primary" id="open-simulator">Replay ' + D.date + ' →</button></div></div></section></div>';
  bindForecast();
  forecast('forecast');
  ranking(true);
  $('#reset-timeline').onclick = resetForecast;
  $('#kpi-peak').onclick = () => focusForecast(f.peakIndex);
  $('#kpi-hour').onclick = () => {
    selectedCell = heatDate(f.peakMs);
    month = f.peakDate.slice(0, 7);
    go(1, () => scrollToElement('#pattern-heat'))
  };
  $('#kpi-energy').onclick = () => {
    patternFocusDate = D.date;
    month = D.date.slice(0, 7);
    frequency = 'Daily';
    completeOnly = false;
    minCoverage = 0;
    go(1, () => scrollToElement('#energy-view'))
  };
  $('#kpi-best').onclick = () => {
    model = winner;
    labModel = 'Weekly naive';
    go(2, () => scrollToElement('#lab-comparison'))
  };
  $('#kpi-improvement').onclick = () => {
    labModel = 'Weekly naive';
    go(2, () => scrollToElement('#lab-comparison'))
  };
  $('#kpi-impact').onclick = () => go(3, () => scrollToElement('#scenario-comparison'));
  $('#open-lab').onclick = () => go(2);
  $('#open-simulator').onclick = () => go(3);
}

function bucketRows(rows) {
  if (frequency !== 'Hourly') return S.periods[month][frequency];
  return rows.map(r => ({
    label: localLabel(r.ms),
    start: r.timestamp,
    end: new Date(r.ms + HOUR).toISOString(),
    expected: 1,
    full_hours: 1,
    valid: r.energy_kwh === null ? 0 : 1,
    energy: r.energy_kwh,
    coverage: r.energy_kwh === null ? 0 : 1,
    partial: false
  }));
}

function bucketStatus(r) {
  if (r.valid === 0) return 'Unavailable';
  return r.partial ? (r.valid === r.expected ? 'Clipped boundary' : 'Clipped + gaps') : r.valid === r.expected ? 'Complete' : 'Incomplete';
}

function renderEnergy(rows) {
  const buckets = bucketRows(rows),
    qualifies = b => b.valid > 0 && b.coverage >= minCoverage && (!completeOnly || (!b.partial && b.valid === b.full_hours));
  const shown = buckets.filter(qualifies),
    observed = sum(buckets.filter(b => b.energy !== null).map(b => b.energy)),
    available = sum(buckets.map(b => b.valid)),
    expected = sum(buckets.map(b => b.expected));
  const custom = buckets.map(b => [b.label, b.valid, b.expected, b.full_hours, 100 * b.coverage, bucketStatus(b)]);
  const hover = '%{customdata[0]}<br>Observed: %{y:.2f} kWh<br>%{customdata[1]}/%{customdata[2]} hours (%{customdata[4]:.1f}%)<br>Full bucket: %{customdata[3]} hours<br>%{customdata[5]}<extra></extra>';
  const values = buckets.map(b => qualifies(b) ? b.energy : null),
    ids = buckets.map((b, i) => i);
  let traces, layout;
  if (frequency === 'Hourly') {
    traces = [{
      ...line(ids, values, 'Observed energy'),
      mode: 'lines+markers',
      marker: {
        size: rows.length > 2000 ? 2 : 3
      },
      customdata: custom,
      hovertemplate: hover
    }];
    layout = {
      shapes: missingShapes(ids, buckets.map(b => b.energy))
    };
  } else {
    traces = [{
      type: 'bar',
      x: ids,
      y: values,
      name: 'Observed subtotal',
      customdata: custom,
      hovertemplate: hover,
      text: buckets.length <= 31 ? buckets.map(b => qualifies(b) ? pct(b.coverage) + (b.partial ? ' · clipped' : '') : '') : undefined,
      textposition: 'outside',
      textfont: {
        size: 12,
        color: '#526b70'
      },
      cliponaxis: false,
      marker: {
        color: buckets.map(b => b.label === patternFocusDate ? '#135c80' : b.partial || b.valid < b.expected ? '#d5a350' : teal),
        pattern: {
          shape: buckets.map(b => b.partial || b.valid < b.expected ? '/' : ''),
          fgcolor: '#b58943',
          bgcolor: '#f5e9ce',
          solidity: .13,
          size: 10
        },
        line: {
          color: buckets.map(b => b.label === patternFocusDate ? '#0c4664' : '#ffffff'),
          width: buckets.map(b => b.label === patternFocusDate ? 2 : 0)
        }
      }
    }];
    layout = {
      yaxis: {
        title: 'Observed subtotal (kWh)',
        range: [0, Math.max(1, ...values.filter(Number.isFinite)) * 1.15],
        gridcolor: '#e0e9e5',
        automargin: true
      }
    };
  }
  const absent = buckets.map((b, i) => [b, i]).filter(([b]) => b.valid === 0);
  if (absent.length) traces.push({
    type: 'scatter',
    mode: 'markers',
    name: 'Unavailable',
    x: absent.map(([, i]) => i),
    y: absent.map(() => 0),
    marker: {
      symbol: 'x',
      size: 8,
      color: '#b07d32'
    },
    customdata: absent.map(([b]) => [b.label, b.expected]),
    hovertemplate: '%{customdata[0]}<br>0/%{customdata[1]} valid hours · unavailable<extra></extra>'
  });
  const zeros = buckets.map((b, i) => [b, i]).filter(([b]) => qualifies(b) && b.energy === 0);
  if (zeros.length) traces.push({
    type: 'scatter',
    mode: 'markers',
    name: 'Measured zero',
    x: zeros.map(([, i]) => i),
    y: zeros.map(() => 0),
    marker: {
      symbol: 'circle-open',
      size: 6,
      color: teal
    },
    customdata: zeros.map(([b]) => [b.label, b.valid, b.expected]),
    hovertemplate: '%{customdata[0]}<br>Measured 0 kWh · %{customdata[1]}/%{customdata[2]} hours<extra></extra>'
  });
  const step = Math.max(1, Math.ceil(buckets.length / (innerWidth >= 1650 ? 12 : 8)));
  const ticks = ids.filter(i => i % step === 0 || i === ids.length - 1 || buckets[i].label === patternFocusDate);
  const ticktext = ticks.map(i => frequency === 'Hourly' ? localLabel(Date.parse(buckets[i].start)).replace(' · ', '<br>') : buckets[i].label);
  plot('series', traces, frequency === 'Hourly' ? 'Measured kWh' : 'Observed subtotal (kWh)', frequency === 'Hourly' ? 350 : 385, {
    ...layout,
    showlegend: absent.length > 0 || zeros.length > 0,
    legend: {
      orientation: 'h',
      y: -.25
    },
    margin: {
      l: 65,
      r: 20,
      t: 15,
      b: 68
    },
    xaxis: {
      tickmode: 'array',
      tickvals: ticks,
      ticktext,
      range: [-.5, Math.max(.5, buckets.length - .5)],
      automargin: true,
      showgrid: false
    },
    hovermode: 'closest'
  });
  const period = month === 'All months' ? '2019' : month;
  $('#bucket-finding').innerHTML = '<b>' + period + ' · ' + (available ? fmt(observed, 2) + ' observed kWh' : 'No measured energy available') + '</b> across ' + fmt(available, 0) + ' of ' + fmt(expected, 0) + ' expected hours (' + pct(available / expected) + '). ' + (expected - available) + ' unavailable hours. ' + shown.length + ' of ' + buckets.length + ' ' + frequency.toLowerCase() + ' buckets visible.' + (shown.length === 0 ? ' <span class="empty-warning">No periods qualify with these filters.</span>' : '');
  $('#empty-periods').hidden = shown.length !== 0;
  $('#bucket-table').innerHTML = frequency === 'Hourly' ? '<p class="note">Each hourly point and missing marker includes its local timestamp and coverage in the tooltip. Select a daily, weekly or monthly view for the bucket table.</p>' :
    table(['Period start', 'Valid / expected', 'Full bucket hours', 'Coverage', 'Observed kWh', 'Status'], buckets.map(b => [b.label, b.valid + ' / ' + b.expected, b.full_hours, pct(b.coverage), fmt(b.energy, 2), bucketStatus(b)]));
}

function heat(id, rows) {
  const groups = Array.from({
    length: 7
  }, () => Array.from({
    length: 24
  }, () => []));
  for (const row of rows)
    if (row.energy_kwh !== null) groups[row.dow][row.hour].push(row.energy_kwh);
  const z = groups.map(d => d.map(a => a.length ? avg(a) : null));
  const shapes = selectedCell ? [{
    type: 'rect',
    x0: selectedCell.hour - .48,
    x1: selectedCell.hour + .48,
    y0: selectedCell.dow - .48,
    y1: selectedCell.dow + .48,
    line: {
      color: '#153c45',
      width: 3
    },
    fillcolor: 'rgba(0,0,0,0)'
  }] : [];
  return plot(id, [{
    type: 'heatmap',
    z,
    y: [0, 1, 2, 3, 4, 5, 6],
    x: Array.from({
      length: 24
    }, (_, i) => i),
    customdata: groups.map((d, i) => d.map((a, h) => [weekdays[i], h, a.length])),
    xgap: 2,
    ygap: 2,
    colorscale: [
      [0, '#edf8f2'],
      [.5, '#82ceb6'],
      [1, '#006f60']
    ],
    colorbar: {
      title: 'kWh',
      thickness: 10,
      len: .9
    },
    hovertemplate: '%{customdata[0]} %{customdata[1]}:00<br>Mean %{z:.2f} kWh · %{customdata[2]} hours<extra></extra>'
  }], '', 250, {
    shapes,
    margin: {
      l: 42,
      r: 13,
      t: 10,
      b: 45
    },
    yaxis: {
      tickvals: [0, 1, 2, 3, 4, 5, 6],
      ticktext: weekdays,
      autorange: 'reversed'
    },
    xaxis: {
      tickvals: [0, 4, 8, 12, 16, 20, 23],
      title: 'Local hour'
    },
    hovermode: 'closest'
  }).then(el => {
    if (el !== document.getElementById(id) || page !== 1) return;
    el.on('plotly_click', ev => {
      selectedCell = {
        dow: +ev.points[0].y,
        hour: +ev.points[0].x
      };
      heat(id, rows)
    });
    drawProfiles(rows, groups);
  });
}

function drawProfiles(rows, groups) {
  const hours = Array.from({
    length: 24
  }, (_, i) => i);
  const profiles = [0, 1].map(w => hours.map(h => avg(rows.filter(r => r.energy_kwh !== null && r.hour === h && (r.dow >= 5) === (w === 1)).map(r => r.energy_kwh))));
  const traces = profiles.map((ys, i) => line(hours, ys, ['Weekday', 'Weekend'][i], i ? amber : teal, i ? 'dash' : 'solid'));
  if (selectedCell) {
    const {
      dow,
      hour
    } = selectedCell, cell = groups[dow][hour], profile = profiles[dow >= 5 ? 1 : 0];
    traces.push(line(hours, groups[dow].map(avg), weekdays[dow] + ' profile', slate, 'dot'));
    traces.push({
      type: 'scatter',
      mode: 'markers',
      x: [hour],
      y: [profile[hour]],
      marker: {
        color: '#244956',
        size: 11
      },
      name: 'Selected hour',
      showlegend: false
    });
    $('#pattern-selection').textContent = weekdays[dow] + ' ' + String(hour).padStart(2, '0') + ':00 · ' + fmt(avg(cell)) + ' kWh mean from ' + cell.length + ' available observations.';
  } else {
    const ranked = groups.flatMap((day, dow) => day.map((a, hour) => ({
      dow,
      hour,
      mean: avg(a),
      n: a.length
    }))).filter(c => Number.isFinite(c.mean)).sort((a, b) => b.mean - a.mean);
    const top = ranked[0];
    $('#pattern-selection').textContent = top ? weekdays[top.dow] + ' ' + String(top.hour).padStart(2, '0') + ':00 has the highest observed mean (' + fmt(top.mean) + ' kWh, ' + top.n + ' hours). Click a cell to compare profiles.' : 'No measured heatmap cells are available.';
  }
  plot('profile', traces, 'Mean measured kWh', 250, {
    xaxis: {
      tickvals: [0, 4, 8, 12, 16, 20],
      title: 'Local hour'
    },
    legend: {
      orientation: 'h',
      y: -.28
    },
    margin: {
      l: 54,
      r: 18,
      t: 8,
      b: 65
    }
  });
  const peak = Math.max(...profiles[0].filter(Number.isFinite)),
    hour = profiles[0].indexOf(peak);
  $('#profile-finding').textContent = hour >= 0 ? 'Weekdays peak near ' + hour + ':00 at ' + fmt(peak) + ' kWh; the weekend mean then is ' + fmt(profiles[1][hour]) + ' kWh. Repeating local cycles help a model anticipate busy hours.' : 'There are too few weekday measurements in this period to identify a peak.';
}

function patterns() {
  const months = Object.keys(S.periods).filter(m => m !== 'All months'),
    rows = H.filter(r => month === 'All months' || r.month === month);
  A.innerHTML = '<section class="panel" id="energy-view"><h2>Measured energy</h2><p class="sub">Measured-only totals · local calendar · Monday-start weeks</p><div class="controls filter-bar"><label>Study period <select id="month">' + opts(['All months', ...months], month) + '</select></label><label>Resolution <select id="freq">' + opts(['Hourly', 'Daily', 'Weekly', 'Monthly'], frequency) + '</select></label><label>Coverage <select id="coverage-filter"><option value="0">All observed periods</option><option value="0.9">90% or higher</option><option value="0.95">95% or higher</option><option value="1">100% observed</option></select></label><label><input type="checkbox" id="complete-only" ' + (completeOnly ? 'checked' : '') + '> Entire complete periods</label></div><div id="bucket-finding" class="chart-note"></div><div id="series"></div><div class="period-legend"><span><i class="swatch complete"></i>Complete</span><span><i class="swatch partial"></i>Incomplete or clipped subtotal</span><span><i class="swatch missing">×</i>Unavailable · no measured value</span></div><p id="empty-periods" hidden class="empty-warning">No measured bucket meets the selected criteria. <button id="show-partial" class="primary">Show partial periods</button></p><details><summary>View bucket coverage and measured totals</summary><div id="bucket-table"></div></details></section>' +
    '<div class="duo"><section class="panel" id="pattern-heat"><h2>When demand repeats</h2><p class="sub">Mean measured energy by day and hour · click to explore</p><div id="heat"></div><p class="chart-note" id="pattern-selection"></p><div class="controls"><button id="clear-cell" class="link">Clear cell selection</button></div></section><section class="panel"><h2>Weekday and weekend profiles</h2><p class="sub">Same local hour · available measurements only</p><div id="profile"></div><p class="chart-note" id="profile-finding"></p></section></div>' +
    panel('Seasonal decomposition', 'MSTL · fitted 24-hour and 168-hour seasonal components', '<div class="controls"><label>Component <select id="comp">' + opts(['Observed', 'Trend', 'Daily cycle', 'Weekly cycle', 'Residual'], decomposition) + '</select></label></div><div id="decomp"></div><p class="chart-note" id="decomp-finding"></p>' + chartNote('The 24-hour and 168-hour components capture daily and weekly recurrence. Decomposition uses causally filled history; the measured-only series and forecast scoring keep missing hours unavailable.') + '<details><summary>How decomposition works</summary><p>Trend tracks gradual change, seasonal components describe repetition, and residuals show unexplained variation.</p></details>') +
    panel('Coverage through the year', 'Expected elapsed-hour index · local calendar months', '<div id="coverage"></div>' + chartNote(fmt(S.quality.available_hours, 0) + ' of ' + fmt(H.length, 0) + ' hourly measurements are usable across 2019. This coverage limits the certainty of comparisons.'));
  $('#coverage-filter').value = String(minCoverage);
  $('#month').onchange = e => {
    month = e.target.value;
    patternFocusDate = null;
    render()
  };
  $('#freq').onchange = e => {
    frequency = e.target.value;
    render()
  };
  $('#coverage-filter').onchange = e => {
    minCoverage = +e.target.value;
    renderEnergy(rows)
  };
  $('#complete-only').onchange = e => {
    completeOnly = e.target.checked;
    renderEnergy(rows)
  };
  $('#show-partial').onclick = () => {
    completeOnly = false;
    minCoverage = 0;
    $('#coverage-filter').value = '0';
    $('#complete-only').checked = false;
    renderEnergy(rows)
  };
  $('#clear-cell').onclick = () => {
    selectedCell = null;
    heat('heat', rows)
  };
  renderEnergy(rows);
  heat('heat', rows);

  function decompositionPlot() {
    decomposition = $('#comp').value;
    const k = ['Trend', 'Daily cycle', 'Weekly cycle', 'Residual'].indexOf(decomposition),
      indexes = H.map((r, i) => i).filter(i => month === 'All months' || H[i].month === month);
    const values = indexes.map(i => k < 0 ? H[i].energy_kwh : B.components[i][k]);
    plot('decomp', [line(indexes.map(i => H[i].timestamp), values, decomposition)], 'kWh', 265);
    const valid = values.filter(Number.isFinite);
    $('#decomp-finding').textContent = valid.length ? decomposition + ' ranges from ' + fmt(Math.min(...valid)) + ' to ' + fmt(Math.max(...valid)) + ' kWh in the selected period.' : 'No measured values are available for this period.';
  }
  $('#comp').onchange = decompositionPlot;
  decompositionPlot();
  const m = S.quality.monthly;
  plot('coverage', [{
    type: 'bar',
    x: m.map(r => r.month),
    y: m.map(r => 100 * r.available / r.hours),
    marker: {
      color: m.map(r => r.available === r.hours ? teal : amber)
    },
    customdata: m.map(r => [r.available, r.hours]),
    hovertemplate: '%{x}<br>%{customdata[0]} / %{customdata[1]} hours<extra></extra>'
  }], 'Available %', 200, {
    yaxis: {
      range: [0, 100],
      title: 'Available %'
    }
  });
}

function lab() {
  forecastZoom = null;
  const winner = S.experiment.energy.winner,
    best = metricScore(winner),
    b = metricScore('Weekly naive'),
    active = metricScore(model),
    f = forecastDay();
  const variants = ['Fourier daily', 'Fourier daily + weekly', 'Fourier + calendar', 'Fourier + calendar (3,3)'],
    effects = variants.map(metricScore);
  const measured = f.rows.map((r, i) => ({
    ...r,
    i
  })).filter(r => r.actual !== null);
  const observed = measured.length ? measured.reduce((x, y) => y.actual > x.actual ? y : x) : null;
  const missed = observed ? (measured.length === 24 ? 'Observed peak' : 'Highest available observed hour') + ' was ' + fmt(observed.actual) + ' kW at ' + localLabel(D.start + observed.i * HOUR) + '. ' + model + ' predicted ' + fmt(observed.forecast) + ' kW then (error ' + signed(observed.forecast - observed.actual) + ' kW).' : 'Measured peak unavailable for this date.';
  const change = b.mae ? 100 * (active.mae - b.mae) / b.mae : null;
  A.innerHTML = '<div class="study lab-evidence"><span><b>' + winner + '</b> · validation winner</span><span><strong>' + fmt(best.mae, 2) + ' kWh</strong> test MAE</span><span>' + fmt(b.mae, 2) + ' kWh weekly naïve</span><span>' + best.n + ' matched test hours</span></div>' +
    '<section class="panel" id="lab-comparison"><div class="panelhead"><div><h2>Ranked errors on unseen hours</h2><p class="sub">Weekly seasonal naïve is the reference line. Click a model to inspect its forecast.</p></div><label>Metric <select id="score">' + opts(['MAE', 'RMSE'], score.toUpperCase()) + '</select></label></div><div class="lab-grid"><div id="rank"></div><div class="lab-explanation"><span class="scope-label">Validation-selected model</span><strong>' + fmt(best.mae, 2) + ' <small>kWh MAE</small></strong><p>MAE is the average size of an hourly prediction error. ' + winner + ' improved on weekly repetition by ' + pct(1 - best.mae / b.mae) + ' on matched test hours.</p><p class="note">Selected model: ' + model + ' · ' + (Number.isFinite(change) ? signed(change) + '% MAE' : signed(active.mae - b.mae) + ' kWh') + ' relative to weekly naïve. Lower forecast error does not guarantee a better charging schedule.</p></div></div></section>' +
    '<section class="panel timeline-panel" id="timeline"><div class="panelhead"><div><h2>Inspect the actual forecast day</h2><p class="sub">Issued ' + D.date + ' at local midnight · compare two independently fitted models</p></div><button id="reset-timeline" class="link">↺ Reset view</button></div>' + forecastControls() + '<div class="controls"><label>Compare model <select id="variant">' + opts(Object.keys(D.forecast), labModel) + '</select></label><button class="link" id="inspect-miss" ' + (!observed ? 'disabled' : '') + '>Inspect observed peak →</button></div><div id="forecast"></div>' + chartNote(reveal ? missed : 'Reveal actuals to investigate the observed peak and prediction error.') + chartNote(intervalSummary()) + '</section>' +
    panel('Error by forecast horizon', 'Held-out error at each elapsed hour · selected models and weekly naïve', '<div class="controls"><label>Inspect lead hour <select id="lead-hour">'+opts(Array.from({length:24},(_,i)=>i+1),leadHour)+'</select></label><span class="note">Click the chart or select an hour.</span></div><div id="horizon"></div><p class="chart-note" id="horizon-finding"></p>') +
    '<div class="duo">' + panel('Fourier components', 'Fitted daily and weekly harmonics from training data', '<div id="fourier"></div>' + chartNote('Fitted daily terms span ' + fmt(Math.max(...B.fourier.Daily) - Math.min(...B.fourier.Daily)) + ' kWh peak-to-trough; weekly terms span ' + fmt(Math.max(...B.fourier.Weekly) - Math.min(...B.fourier.Weekly)) + ' kWh. Their sum represents the fitted seasonal contribution.')) +
    panel('Does the calendar improve prediction?', 'Fitted variants · same unseen hours', '<div id="ablation"></div>' + chartNote('Adding weekly terms changes MAE from ' + fmt(effects[0].mae, 2) + ' to ' + fmt(effects[1].mae, 2) + ' kWh; adding known weekend and holiday flags changes it to ' + fmt(effects[2].mae, 2) + ' kWh.')) + '</div>' +
    panel('When was the model fitted and tested?', 'Train → validate → test in chronological order', '<div class="split-diagram"><div class="split-train"><b>Train</b><span>Jan–Aug</span><small>Fit models</small></div><div class="split-val"><b>Validate</b><span>Sep–Oct</span><small>Select & calibrate</small></div><div class="split-test"><b>Test</b><span>Nov–Dec</span><small>Unseen hours</small></div></div><div id="split"></div>' + chartNote('Each forecast uses only history available at its issue time. Actual test labels evaluate predictions after the fact.')) +
    panel('Residual dependence', 'Validation winner · test residual correlation', '<details><summary>Open technical diagnostics and formulas</summary><div id="acf"></div><p class="note">Daily and weekly naïve repeat lags 24 and 168. Holt-Winters updates seasonal and level estimates. Seasonal ARIMA uses daily and lag-one feedback. Dynamic harmonic regression combines daily/weekly sine and cosine terms, calendar flags and AR(1) errors. XGBoost predicts horizons directly from past lags, rolling history and known calendar inputs.</p></details>');
  bindForecast();
  $('#variant').onchange = e => {
    labModel = e.target.value;
    render()
  };
  $('#score').onchange = e => {
    score = e.target.value.toLowerCase();
    render()
  };
  $('#reset-timeline').onclick = resetForecast;
  $('#inspect-miss').onclick = () => {
    reveal = true;
    render();
    requestAnimationFrame(() => focusForecast(observed.i))
  };
  ranking();
  forecast('forecast', labModel);
  const models = [...new Set([model, labModel, 'Weekly naive'])],
    errorKey = score === 'rmse' ? 'rmse' : 'error';
  const horizon = S.errors.filter(r => r.model === model),
    worst = horizon.reduce((a, b) => b[errorKey] > a[errorKey] ? b : a);
  const horizonShape=()=>({type:'line',xref:'x',yref:'paper',x0:leadHour,x1:leadHour,y0:0,y1:1,line:{color:'#315d57',width:2,dash:'dot'}});
  function inspectLead(h){
    leadHour=Math.max(1,Math.min(24,+h));
    $('#lead-hour').value=String(leadHour);
    const values=models.map(name=>{
      const r=S.errors.find(v=>v.model===name&&v.horizon===leadHour);
      return name+' '+fmt(r[errorKey],2)+' kWh';
    });
    $('#horizon-finding').textContent='Lead hour '+leadHour+' · '+score.toUpperCase()+': '+values.join(' · ')+'. '+model+' has its largest error at lead hour '+worst.horizon+' ('+fmt(worst[errorKey],2)+' kWh).';
    Plotly.relayout('horizon',{shapes:[horizonShape()]});
  }
  plot('horizon', models.map((name, i) => {
    const r = S.errors.filter(v => v.model === name);
    return line(r.map(t => t.horizon), r.map(t => t[errorKey]), name, colors[i])
  }), score.toUpperCase() + ' (kWh)', 245, {
    xaxis:{title:'Hours after forecast issue',dtick:4},shapes:[horizonShape()]
  }).then(el=>{
    if(el!==$('#horizon'))return;
    el.on('plotly_click',event=>inspectLead(event.points[0].x));
    inspectLead(leadHour);
  });
  $('#lead-hour').onchange=e=>inspectLead(e.target.value);
  const x = Array.from({
    length: 168
  }, (_, i) => i);
  plot('fourier', [line(x, B.fourier.Daily, 'Daily'), line(x, B.fourier.Weekly, 'Weekly', amber), line(x, x.map(i => B.fourier.Daily[i] + B.fourier.Weekly[i]), 'Combined', colors[2], 'dot')], 'Contribution kWh', 235);
  plot('ablation', [{
    type: 'bar',
    x: ['Daily', 'Daily + weekly', '+ calendar', '3 + 3 harmonics'],
    y: effects.map(r => r.mae),
    text: effects.map(r => fmt(r.mae, 2)),
    textposition: 'auto',
    marker: {
      color: ['#afcec7', '#90c3b7', '#6bb39f', teal]
    },
    hovertemplate: '%{x}<br>%{y:.3f} kWh<extra></extra>'
  }], 'MAE (kWh)', 235, {
    xaxis: {
      tickangle: -15
    }
  });
  const splitNames = ['Training', 'Validation', 'Test'];
  plot('split', splitNames.map((name, i) => {
    const r = H.filter(h => (h.month < '2019-09' ? 0 : h.month < '2019-11' ? 1 : 2) === i);
    return line(r.map(a => a.timestamp), r.map(a => a.energy_kwh), name, colors[i])
  }), 'Measured kWh', 185);
  const diag = $('#acf').closest('details');
  diag.ontoggle = () => {
    if (diag.open) plot('acf', [{
      type: 'bar',
      x: B.acf.map((_, i) => i + 1),
      y: B.acf,
      marker: {
        color: teal
      }
    }], 'Correlation', 200)
  };
}
