/* Charging Simulator: one day, the same cars, two rules. The scene, the clock, the counters and the charts all read
   the same saved schedule, so they cannot disagree. Only the picture is animated; the numbers come from the schedule. */
const RULES = {
  'Immediate': 'Every car charges as soon as it connects',
  'Earliest departure': 'The car leaving first charges first. No forecast',
  'No reservation': 'Plans ahead, but only for cars already here',
  'Weekly naive reservation': 'Keeps room for cars that came at this hour last week',
  'Forecast guided': 'Keeps room for the cars a model expects',
  'Uncertainty aware': 'Keeps room for the high end of that forecast'
};
const CAR_WORDS = { Charging: ['Charging', 'charging'], Waiting: ['Waiting', 'waiting'], Complete: ['Request met', 'done'], Short: ['Left short', 'short'], Upcoming: ['Not here yet', 'none'] };
const PORT_KW = 6.6, SITE_KW = 60;
const simAt = h => D.start + h * HOUR, carName = id => 'EV ' + id.slice(0, 5).toUpperCase(), bayName = bay => 'Bay ' + String(bay + 1).padStart(2, '0');
// Everything a visitor sets here survives a change of page, date or strategy.
const sim = { time: 0, date: '', deck: 0, bay: null, car: null, hover: undefined, rate: 4, shows: 'policy', playing: false, phase: 0, open: false, draft: null, simple: false, no3d: false, touched: false };
let garage = null, flatGarage = null, loadPlot = null, lanePlot = null, simFrame = 0, simLast = 0, simPainted = 0, simSeen = true, simSlots = {}, simWatch = [];
try { sim.simple = localStorage.getItem('chargewise-graphics') === 'simple'; } catch {}

Pages.simulator = {
  title: 'Charging Simulator',
  status: { icon: 'car', text: 'Simulated replay', note: 'Arrivals, departures and requests were recorded in 2019. Only the charging schedule is simulated.' },

  mount(root) {
    this.prepare();
    if (sim.date !== D.date) this.opening();
    sim.draft ??= this.applied();
    root.append(el('<div class="stack">' + pageHead('Can forecasts help us charge smarter?', this.verdict(), this.dayCells()) +
      '<section class="panel scene" id="scene"><header class="scene-head"><div><h2>What happens inside the garage?</h2><p id="scene-sub"></p></div><div class="decks" id="decks" role="group" aria-label="Part of the garage to show"></div></header>' +
      '<div class="controls"><div id="strategy"></div><div id="shows"></div><button type="button" class="btn small" data-adjust>' + icon('sliders') + 'Adjust scenario</button></div>' +
      '<div class="stage-wrap"><div class="stage"><div class="stage-view" id="stage" tabindex="0" role="group" aria-roledescription="3D garage"><p class="stage-wait">' + icon('car') + 'Building the garage</p></div>' +
      '<div class="hud" id="hud"><div class="hud-clock"><strong id="hud-time"></strong><span id="hud-date"></span></div>' +
      '<div class="hud-bays"><p><b id="hud-used"></b> <span>of ' + D.stations.length + ' bays in use</span></p><i class="stack-bar" id="hud-bar"><u class="charging"></u><u class="waiting"></u><u class="done"></u></i><ul class="hud-key"><li class="charging"><b></b> charging</li><li class="waiting"><b></b> waiting</li><li class="done"><b></b> <span class="long">request</span> met</li></ul></div>' +
      '<div class="hud-meter"><p><b id="hud-load"></b> <span id="hud-limit"></span></p><i class="stack-bar"><u class="charging" id="hud-load-bar"></u></i><small id="hud-load-note"></small></div>' +
      '<div class="hud-meter"><p><b id="hud-energy"></b> <span>kWh so far</span></p><i class="stack-bar"><u class="charging" id="hud-energy-bar"></u></i><small id="hud-energy-note"></small></div>' +
      '<div class="hud-short"><p><b id="hud-short"></b> <span id="hud-short-text"></span></p><small>so far today</small></div></div>' +
      '<div class="cam" role="group" aria-label="Camera">' + [['left', 'turnLeft', 'Turn left'], ['right', 'turnRight', 'Turn right'], ['in', 'plus', 'Zoom in'], ['out', 'minus', 'Zoom out'], ['top', 'layers', 'View from above'], ['deck', 'fit', 'Show the whole deck']].map(([id, glyph, text]) => '<button type="button" class="icon-btn" data-cam="' + id + '" aria-label="' + text + '" data-hint="' + text + '">' + icon(glyph) + '</button>').join('') + '</div>' +
      '<p class="stage-hint" id="stage-hint"></p><div class="car-tag" id="car-tag" hidden><i></i><b></b><span></span></div></div><aside class="inspector" id="inspector" aria-label="Selected car" hidden></aside></div>' +
      '<div class="transport"><button type="button" class="btn primary play" id="play"></button><button type="button" class="icon-btn" id="hour-back" aria-label="Back one hour" data-hint="Back one hour">' + icon('prev') + '</button>' +
      '<div class="scrub"><div class="scrub-art" id="scrub-art" aria-hidden="true"></div><input type="range" id="scrub" min="0" max="24" step="0.01" aria-label="Replay time"><div class="scrub-hours" id="scrub-hours" aria-hidden="true"></div></div>' +
      '<button type="button" class="icon-btn" id="hour-next" aria-label="Forward one hour" data-hint="Forward one hour">' + icon('next') + '</button><div id="rate" data-hint="At 1×, one second is one minute of the day"></div><button type="button" class="icon-btn" id="rewind" aria-label="Back to midnight" data-hint="Back to midnight">' + icon('reset') + '</button></div>' +
      '<div class="moments" id="moments" aria-label="Jump to a moment"></div></section>' +

      '<section class="panel settings" id="settings"><details id="settings-more"' + (sim.open ? ' open' : '') + '><summary><span class="tile t-mint">' + icon('sliders') + '</span><span class="settings-title"><b>Scenario</b><small id="settings-state"></small></span><span class="settings-chips" id="settings-chips"></span><span class="settings-open">Adjust' + icon('chevron') + '</span></summary>' +
      '<form id="scenario"><div class="setting"><label for="cap"><b>Site limit</b><span>The most power the garage may draw</span></label><div class="cap-row"><input type="range" id="cap" min="20" max="140" step="1" aria-describedby="cap-help"><span class="num"><input type="number" id="cap-number" min="20" max="140" step="1" aria-label="Site limit in kilowatts" inputmode="numeric"><em>kW</em></span></div><small id="cap-help"></small></div>' +
      '<div class="setting"><p><b>Electricity price</b><span>Assumed, not the garage’s real contract</span></p><div id="price"></div><small id="price-help"></small></div>' +
      '<div class="setting"><p><b>Estimated energy needs</b><span>For cars without a driver request</span></p><div id="factor"></div><small id="factor-help"></small></div>' +
      '<div class="setting"><p><b>Arrival forecast</b><span>Used by the forecast strategies</span></p><div id="arrival"></div><small>Trained on January to August</small></div>' +
      '<footer><button type="submit" class="btn primary" id="run">' + icon('play') + '<span>Run simulation</span></button><button type="button" class="btn" id="defaults">Restore defaults</button><span id="draft-note" role="status"></span></footer></form>' +
      '<div class="questions" id="questions"><span>Or try a question</span></div></details></section>' +

      '<section class="results" id="results"><div class="stack"><div class="section-head"><div><h2 id="results-title"></h2><p id="results-sub"></p></div><button type="button" class="btn" data-adjust>' + icon('sliders') + 'Adjust scenario</button></div><div class="kpis four" id="outcomes"></div><div id="verdict-day"></div>' +
      '<section class="panel" id="load-panel">' + panelHead('Where does the load move?', 'Average power in each hour. The dark line is the replay clock. Select an hour to jump there.', '<div id="load-tools"></div>') + '<div id="load-legend"></div><div id="load-chart"></div>' +
      '<div class="lanes-head"><div><h3>Every car, from plug-in to departure</h3><div id="lanes-legend"></div></div><div id="lanes-pick"></div></div><div id="lanes"></div><div id="load-finding"></div></section>' +
      '<section class="panel" id="why-panel">' + panelHead('Why did the schedules differ?', 'Four things decide who gets power, and when') + '<div class="reasons" id="reasons"></div></section></div></section>' +

      '<section class="panel" id="evidence">' + this.evidence() + '</section>' + this.insight() +
      '<section class="panel technical"><h2>Technical detail</h2>' + this.technical() + '</section>' + nextLink('methods', 'Can we trust the findings?') + '</div>'));

    this.rule = menu($('#strategy'), { label: 'Strategy', options: D.policies.filter(p => p !== IMMEDIATE).map(p => ({ value: p, text: modelName(p), note: RULES[p], tag: p === GUIDED ? 'Our method' : '' })), value: ui.policy, onChange: p => { ui.policy = p; sim.shows = 'policy'; this.strategy(); } });
    segmented($('#rate'), { label: 'Speed', options: [{ value: 1, text: '1×' }, { value: 4, text: '4×' }, { value: 12, text: '12×' }], value: sim.rate, onChange: v => { sim.rate = v; } });
    root.onclick = e => {
      if (e.target.closest('[data-adjust]')) this.adjust();
      else if (e.target.closest('[data-assume]')) { $('#assumptions').open = true; reveal('#assumptions'); }
    };
    this.bindStage();
    this.bindTransport();
    this.bindSettings();
    this.trade();
    this.strategy();
    this.form();
    // The page appears at once. The scene follows one frame later, because its first build takes a moment.
    requestAnimationFrame(() => setTimeout(() => this.build(), 30));
    simWatch = [new IntersectionObserver(([e]) => { simSeen = e.isIntersecting; if (simSeen) this.paint(true); }), new ResizeObserver(() => { this.room(true); this.paint(true); })];
    for (const w of simWatch) w.observe($('.stage'));
  },
  refresh({ dateChanged, cancelled } = {}) {
    this.busy(false);
    if (cancelled) return;
    this.prepare();
    if (dateChanged) this.opening();
    this.strategy();
    this.form();
  },
  leave() {
    this.play(false);
    cancelAnimationFrame(simFrame);
    simFrame = 0;
    for (const w of simWatch) w.disconnect();
    simWatch = [];
    loadPlot = lanePlot = null;
  },

  /* ---------- Data ---------- */
  prepare() {
    simSlots = {};
    for (const [policy, id, h, kwh] of D.actions) (simSlots[policy + '|' + id] ??= []).push([h, kwh]);
  },
  applied: () => { const { date, ...rest } = settingsOf(D); return rest; },
  shown: () => sim.shows === 'base' ? IMMEDIATE : ui.policy,
  states(time, policy) { return D.cars.map(c => ({ ...c, preferred: c.id === sim.car, s: vehicleState(c, time, policy, simSlots[policy + '|' + c.id] ?? []) })); },
  visits: bay => D.cars.filter(c => c.bay === bay).sort((a, b) => a.arr - b.arr),
  // Open on a lively moment: the first half hour with at least 70% of the day's highest number of cars.
  opening() {
    const count = range(48).map(i => D.cars.filter(c => c.arr <= i / 2 && i / 2 < c.dep).length), most = Math.max(...count);
    sim.date = D.date;
    sim.playing = false;
    sim.time = most ? count.findIndex(n => n >= .7 * most) / 2 : 10;
    const cars = this.states(sim.time, this.shown()).filter(c => c.s.connected), decks = range(Math.ceil(D.stations.length / DECK)).map(d => cars.filter(c => Math.floor(c.bay / DECK) === d));
    sim.deck = decks.indexOf(decks.reduce((a, b) => b.length > a.length ? b : a));
    const first = decks[sim.deck].filter(c => c.s.state === 'Charging').sort((a, b) => Math.abs(a.s.progress - 45) - Math.abs(b.s.progress - 45))[0] ?? decks[sim.deck][0];
    sim.bay = first?.bay ?? null;
    sim.car = first?.id ?? null;
  },

  /* ---------- Scene ---------- */
  build() {
    const host = $('#stage');
    if (!host || ui.page !== 'simulator') return;
    if (!sim.simple && !garage && !sim.no3d) {
      try { garage = garage3d(el('<canvas></canvas>')); } catch (e) { console.warn('3D garage unavailable: ' + e.message); }
      if (garage) {
        garage.onLost = () => { sim.simple = true; this.build(); };
        garage.onRestored = () => { sim.simple = false; this.build(); };
      } else sim.no3d = sim.simple = true;
    }
    if (sim.simple) {
      const canvas = el('<canvas class="flat"></canvas>');
      host.replaceChildren(canvas);
      flatGarage = garageRenderer(canvas, true);
    } else host.replaceChildren(garage.canvas);
    host.parentElement.classList.toggle('flat', sim.simple);
    $$('[data-cam]').forEach(b => { b.disabled = sim.simple; });
    $('#stage-hint').innerHTML = (sim.simple ? '' : '<span>Drag to turn, Ctrl + scroll to zoom</span>') + '<button type="button" id="graphics">' + (sim.no3d ? 'Simple graphics: this browser has no WebGL 2' : sim.simple ? 'Use 3D graphics' : 'Use simple graphics') + '</button>';
    $('#graphics').disabled = sim.no3d;
    $('#graphics').onclick = () => {
      sim.simple = !sim.simple;
      try { localStorage.setItem('chargewise-graphics', sim.simple ? 'simple' : 'full'); } catch {}
      this.build();
    };
    this.inspected = '';
    this.room(true);
    this.paint(true);
  },
  bindStage() {
    const host = $('#stage'), place = e => { const r = host.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    let drag = null;
    const bayAt = e => {
      const [x, y] = place(e);
      if (sim.simple) { const c = $('canvas', host).getBoundingClientRect(), h = host.getBoundingClientRect(); return flatGarage?.pick(x - c.left + h.left, y - c.top + h.top); }
      return garage?.pick(x, y, sim.deck, D.stations.length);
    };
    host.onpointerdown = e => { if (!e.button) drag = { id: e.pointerId, x: e.clientX, y: e.clientY, far: 0 }; };
    host.onpointermove = e => {
      if (drag?.id === e.pointerId) {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        drag.far += Math.abs(dx) + Math.abs(dy);
        if (drag.far < 7 || sim.simple || !garage) return;
        if (!host.classList.contains('turning')) { host.setPointerCapture(e.pointerId); host.classList.add('turning'); hideTip(); }
        garage.orbit(-dx * .006, dy * .005);
        drag.x = e.clientX;
        drag.y = e.clientY;
        this.wake();
      } else if (e.pointerType !== 'touch') this.hover(bayAt(e), e);
    };
    host.onpointerup = e => {
      const click = drag && drag.far < 7;
      drag = null;
      host.classList.remove('turning');
      if (click) this.choose(bayAt(e));
    };
    host.onpointercancel = () => { drag = null; host.classList.remove('turning'); };
    host.onpointerleave = () => this.hover();
    // The wheel scrolls the page. It zooms only together with Ctrl.
    host.addEventListener('wheel', e => {
      if (!e.ctrlKey || sim.simple || !garage) return;
      e.preventDefault();
      garage.zoom(Math.exp(-e.deltaY * .0022));
      this.wake();
    }, { passive: false });
    host.onkeydown = e => {
      const act = { ArrowLeft: () => this.step(-1), ArrowRight: () => this.step(1), Enter: () => this.camera('car'), Escape: () => this.close(), '+': () => this.camera('in'), '=': () => this.camera('in'), '-': () => this.camera('out'), '0': () => this.camera('deck') }[e.key];
      if (!act || e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault();
      act();
    };
    $('.cam').onclick = e => { const b = e.target.closest('[data-cam]'); if (b) this.camera(b.dataset.cam); };
    $('#decks').onclick = e => {
      const b = e.target.closest('[data-deck]');
      if (!b) return;
      sim.deck = +b.dataset.deck;
      if (sim.bay !== null && Math.floor(sim.bay / DECK) !== sim.deck) sim.bay = sim.car = null;
      if (garage?.zoomed) garage.view('deck');
      this.room();
      this.paint(true);
      this.wake();
    };
  },
  camera(what) {
    if (sim.simple || !garage) return;
    if (what === 'left' || what === 'right') garage.orbit(what === 'left' ? .32 : -.32, 0);
    else if (what === 'in' || what === 'out') garage.zoom(what === 'in' ? 1.35 : 1 / 1.35);
    else if (what === 'car') { if (sim.bay !== null) garage.view('car', sim.bay); }
    else garage.view(what);
    this.wake();
  },
  hover(bay, e) {
    if (bay !== sim.hover) {
      sim.hover = bay;
      $('#stage')?.classList.toggle('over', bay !== undefined);
      if (!sim.playing) this.paint(true);
    }
    if (bay === undefined) return hideTip();
    const v = this.states(sim.time, this.shown()).find(c => c.bay === bay && c.s.connected);
    showTip(e.clientX, e.clientY, v ? { title: bayName(bay) + ', ' + carName(v.id), rows: [{ name: CAR_WORDS[stateKey(v.s.state)][0], value: fmt(v.s.progress, 0) + '%', color: 'rgb(' + STATE_RGB[stateKey(v.s.state)].map(c => Math.round(Math.sqrt(c) * 235)).join(' ') + ')', shape: 'dot' }], note: 'of its request delivered' } : { title: bayName(bay), note: 'Free right now' });
  },
  // Select a bay. Without a car given, take the one that is here, then the last to leave, then the next to come.
  choose(bay, car) {
    if (bay === undefined) return;
    const visits = this.visits(bay), here = visits.filter(c => c.arr <= sim.time && sim.time < c.dep);
    sim.bay = bay;
    sim.car = car ?? (here.find(c => c.id === sim.car) ?? here[0] ?? visits.filter(c => c.dep <= sim.time).at(-1) ?? visits[0])?.id ?? null;
    sim.deck = Math.floor(bay / DECK);
    garage?.aim(bay);
    this.inspected = '';
    this.paint(true);
    this.room();
    this.lanes();
    this.wake();
  },
  step(n) {
    const here = D.cars.filter(c => c.arr <= sim.time && sim.time < c.dep).sort((a, b) => a.bay - b.bay || a.arr - b.arr);
    if (!here.length) return;
    const at = here.findIndex(c => c.id === sim.car), next = at < 0 ? here.find(c => c.bay >= (sim.bay ?? sim.deck * DECK)) ?? here[0] : here[(at + n + here.length) % here.length];
    this.choose(next.bay, next.id);
    say(carName(next.id) + ', ' + bayName(next.bay));
  },
  close() {
    sim.bay = sim.car = null;
    this.paint(true);
    this.room();
    this.lanes();
    if (garage?.zoomed) garage.view('deck');
    this.wake();
  },
  room(instant) {
    if (!garage || sim.simple || !$('#stage canvas')) return;
    // On a wide page the counters, the buttons and the inspector float over the scene. On a narrow one they do not.
    const box = $('#inspector'), hud = $('#hud'), wide = getComputedStyle(hud).position === 'absolute';
    garage.room(wide ? { left: 50, right: box.hidden ? 0 : box.offsetWidth + 14, top: hud.offsetHeight + 14, bottom: 30 } : { left: 0, right: 0, top: 0, bottom: 54 });
    if (instant) garage.step(performance.now(), true);
  },

  /* ---------- Clock ---------- */
  bindTransport() {
    $('#play').onclick = () => this.play(!sim.playing);
    $('#scrub').oninput = e => this.seek(+e.target.value);
    $('#scrub').onkeydown = e => {
      const step = { ArrowLeft: -.25, ArrowRight: .25, PageDown: -1, PageUp: 1 }[e.key];
      if (step) { e.preventDefault(); this.seek(sim.time + step); }
    };
    $('#hour-back').onclick = () => this.seek(Math.ceil(sim.time - 1e-6) - 1);
    $('#hour-next').onclick = () => this.seek(Math.floor(sim.time + 1e-6) + 1);
    $('#rewind').onclick = () => { this.play(false); this.seek(0); };
    $('#moments').onclick = e => {
      const m = this.points[e.target.closest('[data-i]')?.dataset.i];
      if (!m) return;
      this.play(false);
      sim.time = m.t;
      if (m.car) this.choose(m.car.bay, m.car.id);
      else if (m.deck !== undefined && m.deck !== sim.deck) { sim.deck = m.deck; sim.bay = sim.car = null; this.room(); }
      this.seek(m.t);
      this.wake();
    };
  },
  seek(t) {
    sim.time = clamp(t, 0, 24);
    if (sim.time >= 24) sim.playing = false;
    this.paint(true);
  },
  play(on) {
    if (on === sim.playing && !on) return;
    sim.playing = on;
    if (on && sim.time >= 24) sim.time = 0;
    if ($('#play')) this.paint(true);
    if (on) this.wake();
  },
  wake() {
    if (simFrame) return;
    simLast = performance.now();
    simFrame = requestAnimationFrame(t => this.tick(t));
  },
  tick(now) {
    simFrame = 0;
    if (ui.page !== 'simulator' || !$('#stage')) return;
    // A hidden tab stops the frames. The cap keeps the clock from leaping when the tab comes back.
    const elapsed = clamp(now - simLast, 0, 250);
    simLast = now;
    if (sim.playing) {
      sim.time = advanceReplay(sim.time, elapsed, sim.rate);
      if (!calm.matches) sim.phase += elapsed / 1000;
      if (sim.time >= 24) { sim.playing = false; this.paint(true); say('The replay has reached midnight.'); }
      else garage?.watch(elapsed);
    }
    const turning = !sim.simple && garage?.step(now, calm.matches);
    this.paint(false);
    if (sim.playing || turning) simFrame = requestAnimationFrame(t => this.tick(t));
  },
  paint(force) {
    if (!$('#hud')) return;
    const policy = this.shown(), cars = this.states(sim.time, policy), now = performance.now(), ready = $('#stage canvas');
    if (force || now - simPainted > 85) {
      simPainted = now;
      this.counters(cars, policy);
      this.inspector(cars, policy);
    }
    if (ready && (simSeen || force)) {
      if (sim.simple) flatGarage?.draw(cars, sim.time, sim.deck, sim.bay, D.stations, sim.car);
      else garage.draw({ time: sim.time, pulse: sim.phase, deck: sim.deck, count: D.stations.length, cars, selected: sim.bay, hover: sim.hover, motion: !calm.matches });
    }
    const at = simAt(sim.time), scrub = $('#scrub');
    $('#hud-time').textContent = this.clock(at);
    scrub.value = sim.time;
    scrub.setAttribute('aria-valuetext', this.clock(at));
    $('#scrub-art').style.setProperty('--at', (100 * sim.time / 24).toFixed(3) + '%');
    loadPlot?.cursor(sim.time);
    lanePlot?.cursor(sim.time);
    this.tag(cars);
  },
  clock: ms => { const h = local(ms).hour, m = Math.floor(ms / 60000) % 60; return ((h + 11) % 12 + 1) + ':' + String(m).padStart(2, '0') + (h < 12 ? ' AM' : ' PM'); },
  // "Now" and "by midnight" stay visibly apart: the large number is now, the small print is the end of the day.
  counters(cars, policy) {
    const here = cars.filter(c => c.s.connected), n = k => here.filter(c => c.s.state === k).length, bays = new Set(here.map(c => c.bay)).size, load = sim.time >= 24 ? 0 : D.load[policy][Math.floor(sim.time)],
      done = sum(cars.map(c => c.s.dayEnergy)), total = metric(policy).energy_served_window, short = cars.filter(c => c.dep <= sim.time && c.s.remaining > .001).length, full = load >= D.capacity - .05, wide = v => (100 * v).toFixed(1) + '%', kinds = [['charging', n('Charging')], ['waiting', n('Waiting')], ['done', n('Complete')]];
    const text = (id, v) => { const e = $(id); if (e.textContent !== v) e.textContent = v; };
    text('#hud-date', weekdayDate(local(simAt(Math.min(sim.time, 23.99))).date) + ', ' + zoneName(simAt(sim.time)));
    text('#hud-used', String(bays));
    for (const [k, count] of kinds) { text('.hud-key .' + k + ' b', String(count)); $('#hud-bar .' + k).style.width = wide(count / D.stations.length); }
    text('#hud-load', trim(load));
    text('#hud-limit', 'of ' + D.capacity + ' kW');
    text('#hud-load-note', full ? 'At the site limit' : 'Average this hour');
    $('#hud-load-note').parentElement.classList.toggle('full', full);
    $('#hud-load-bar').style.width = wide(load / D.capacity);
    text('#hud-energy', fmt(done, 0));
    text('#hud-energy-note', fmt(total, 0) + ' kWh by midnight');
    $('#hud-energy-bar').style.width = wide(total ? done / total : 0);
    text('#hud-short', String(short));
    text('#hud-short-text', short === 1 ? 'car left short' : 'cars left short');
    $('#hud-short').parentElement.parentElement.classList.toggle('some', short > 0);
    const play = $('#play');
    if (play.dataset.on !== String(sim.playing)) {
      play.dataset.on = sim.playing;
      play.innerHTML = icon(sim.playing ? 'pause' : 'play');
      play.setAttribute('aria-label', sim.playing ? 'Pause' : 'Play');
    }
    $$('#decks [data-deck]').forEach((b, d) => {
      b.setAttribute('aria-pressed', String(d === sim.deck));
      const at = Array(DECK).fill('');
      for (const c of here) if (Math.floor(c.bay / DECK) === d) at[c.bay % DECK] = CAR_WORDS[c.s.state][1];
      const cells = $$('.deck-map i', b);
      cells.forEach((cell, i) => { const cls = at[i] + (sim.bay === d * DECK + i ? ' on' : ''); if (cell.className !== cls) cell.className = cls; });
      const words = plural(at.filter(Boolean).length, 'car');
      if ($('small', b).textContent !== words) $('small', b).textContent = words;
    });
  },
  tag(cars) {
    const tag = $('#car-tag'), v = cars.find(c => c.id === sim.car && c.s.connected), p = v && !sim.simple && $('#stage canvas') && Math.floor(v.bay / DECK) === sim.deck ? garage.anchor(v.bay) : null;
    tag.hidden = !p?.visible;
    if (!p?.visible) return;
    tag.style.transform = 'translate(-50%,-100%) translate(' + p.x.toFixed(1) + 'px,' + (p.y + $('#stage').offsetTop).toFixed(1) + 'px)';
    tag.className = 'car-tag ' + CAR_WORDS[v.s.state][1];
    $('b', tag).textContent = carName(v.id);
    $('span', tag).textContent = fmt(v.s.progress, 0) + '%';
  },

  /* ---------- Inspector ---------- */
  inspector(cars, policy) {
    const box = $('#inspector'), v = cars.find(c => c.id === sim.car);
    if (box.hidden !== (sim.bay === null)) { box.hidden = sim.bay === null; this.inspected = ''; }
    if (sim.bay === null) return;
    const key = [sim.bay, sim.car, ui.policy, D.date, sim.simple].join('|');
    if (key !== this.inspected) {
      this.inspected = key;
      this.portrayed = '';
      const visits = this.visits(sim.bay);
      box.innerHTML = '<header><button type="button" class="icon-btn" data-step="-1" aria-label="Previous car" data-hint="Previous car">' + icon('prev') + '</button><div><strong>' + (v ? carName(v.id) : bayName(sim.bay)) + '</strong><span>' + (v ? bayName(sim.bay) + ', ' : '') + 'station ' + esc(D.stations[sim.bay]) + '</span></div><button type="button" class="icon-btn" data-step="1" aria-label="Next car" data-hint="Next car">' + icon('next') + '</button><button type="button" class="icon-btn" data-close aria-label="Close details" data-hint="Close">' + icon('close') + '</button></header>' +
        (v ? '<div class="ins-car"><canvas aria-hidden="true"></canvas><span class="car-state" id="ins-state"></span>' + (sim.simple ? '' : '<button type="button" class="icon-btn" id="ins-zoom" aria-label="Zoom to this car" data-hint="Zoom to this car">' + icon('focus') + '</button>') + '</div>' +
          '<div class="ins-progress"><p><b id="ins-pct"></b><span>of ' + term('fulfilment', 'its request') + '</span><em id="ins-kwh"></em></p><i class="stack-bar"><u id="ins-bar"></u></i></div><p class="ins-note" id="ins-note"></p><dl id="ins-rows"></dl><div class="ins-strip" id="ins-strip"></div>' : '<p class="ins-note">No car used this bay on ' + shortDate(D.date) + '.</p>') +
        (visits.length > 1 ? '<div class="ins-visits"><span>This bay</span>' + visits.map(c => '<button type="button" data-visit="' + c.id + '" aria-pressed="' + (c.id === sim.car) + '">' + timeName(simAt(Math.max(0, c.arr))) + '</button>').join('') + '</div>' : '');
      box.onclick = e => {
        const step = e.target.closest('[data-step]'), visit = e.target.closest('[data-visit]');
        if (step) { this.step(+step.dataset.step); $('[data-step="' + step.dataset.step + '"]', box)?.focus({ preventScroll: true }); }
        else if (e.target.closest('[data-close]')) { this.close(); $('#stage').focus({ preventScroll: true }); }
        else if (e.target.closest('#ins-zoom')) this.camera(garage?.zoomed ? 'deck' : 'car');
        else if (visit) {
          const c = D.cars.find(x => x.id === visit.dataset.visit);
          if (!(c.arr <= sim.time && sim.time < c.dep)) sim.time = clamp(c.arr + .02, 0, 24);
          this.choose(c.bay, c.id);
          $('[data-visit="' + c.id + '"]', box)?.focus({ preventScroll: true });
        }
      };
    }
    if (!v) return;
    const s = v.s, kind = stateKey(s.state), gone = v.dep <= sim.time, set = (id, html) => { const n = $(id, box); if (n.innerHTML !== html) n.innerHTML = html; };
    set('#ins-state', CAR_WORDS[kind][0]);
    $('#ins-state', box).className = 'car-state ' + CAR_WORDS[kind][1];
    set('#ins-pct', fmt(s.progress, 0) + '%');
    set('#ins-kwh', fmt(s.served) + ' of ' + fmt(s.goal) + ' kWh');
    $('#ins-bar', box).style.width = s.progress.toFixed(1) + '%';
    $('#ins-bar', box).className = CAR_WORDS[kind][1];
    set('#ins-note', this.story(v, policy));
    set('#ins-rows', [[sim.time < v.arr ? 'Arrives' : 'Arrived', v.arr < 0 ? 'Before midnight' : timeName(simAt(v.arr))], [gone ? 'Left' : v.estimated || !s.recorded ? 'Expected to leave' : 'Plans to leave', timeName(simAt(gone ? v.dep : s.deadline)) + (gone && v.estimated ? ' (estimated)' : '')], [gone ? 'Missing' : 'Still needed', fmt(s.remaining) + ' kWh'], ['Request', s.recorded ? 'Given by the driver' : 'Estimated']].map(([k, w]) => '<div><dt>' + k + '</dt><dd>' + w + '</dd></div>').join(''));
    set('#ins-strip', this.strip(v));
    const portrait = v.id + kind;
    if (portrait !== this.portrayed && $('#stage canvas')) {
      this.portrayed = portrait;
      const canvas = $('.ins-car canvas', box);
      if (sim.simple) garageRenderer(canvas, true).preview(v.bay);
      else garage.portrait(canvas, v.id, s.state, sim.phase);
    }
  },
  // One sentence that explains what this car is experiencing right now.
  story(v, policy) {
    const s = v.s, first = Math.ceil(v.arr - 1e-9), load = sim.time < 24 ? D.load[policy][Math.floor(sim.time)] : 0, stay = v.dep - v.arr, early = s.deadline - v.dep;
    if (s.state === 'Upcoming') return 'Arrives at ' + timeName(simAt(v.arr)) + '.';
    if (s.state === 'Charging') return 'Charging at ' + fmt(s.power) + ' kW this hour.';
    if (s.state === 'Complete') return 'Has everything it asked for, but keeps the bay until it leaves.';
    if (s.state === 'Waiting') return sim.time < first ? 'Just arrived. Power is shared out at each full hour, so its first chance is ' + timeName(simAt(first)) + '.' : load >= D.capacity - .05 ? 'Waiting because the garage is at its ' + D.capacity + ' kW limit.' : policy === IMMEDIATE || policy === 'Earliest departure' ? 'Waiting for the next hourly slot.' : 'Waiting on purpose: the scheduler planned a later hour before it leaves.';
    if (s.remaining <= .001) return 'Left with everything it asked for.';
    return (s.goal > PORT_KW * stay + 1e-6 ? 'Asked for more than one charger can give in ' + fmt(stay) + ' hours' : !v.estimated && early >= 1 ? 'Left ' + fmt(early) + ' hours before the expected time' : 'Left before its turn was complete') + ', ' + fmt(s.remaining) + ' kWh short.';
  },
  // The hours in which this car charges, under both rules.
  strip(v) {
    const from = Math.max(0, Math.floor(v.arr)), to = Math.max(from + 3, Math.min(24, Math.ceil(Math.max(v.dep, v.s.deadline)))), X = h => ((clamp(h, from, to) - from) / (to - from) * 100), pick = p => simSlots[p + '|' + v.id] ?? [];
    return '<p><span>When it charges</span><span>' + timeName(simAt(from)) + ' to ' + timeName(simAt(to)) + '</span></p>' + [[IMMEDIATE, 'Immediate', '#e2a24b'], [ui.policy, ui.policy === GUIDED ? 'Guided' : 'Selected', COLOR.forecast]].map(([p, name, color]) => '<div><em>' + name + '</em><i><u class="stay" style="left:' + X(v.arr).toFixed(1) + '%;width:' + (X(v.dep) - X(v.arr)).toFixed(1) + '%"></u>' + pick(p).map(([h, k]) => { const a = Math.max(h, v.arr), b = Math.min(h + 1, v.dep); return '<u style="left:' + X(a).toFixed(1) + '%;width:' + Math.max(1, X(b) - X(a) - .6).toFixed(1) + '%;background:' + color + ';opacity:' + clamp(.35 + .65 * k / (PORT_KW * (b - a)), 0, 1).toFixed(2) + '"></u>'; }).join('') + '<u class="at" style="left:' + X(sim.time).toFixed(1) + '%"></u></i><b>' + fmt((v.carry[p] || 0) + sum(pick(p).map(a => a[1]))) + '</b></div>').join('');
  },

  /* ---------- Strategy: everything that depends on the day, the rule or the scenario ---------- */
  strategy() {
    const used = new Set(D.cars.map(c => c.bay)).size, options = [{ value: 'base', text: IMMEDIATE }, { value: 'policy', text: modelName(ui.policy) }], flip = v => { sim.shows = v; this.view(); };
    this.pick = segmented($('#shows'), { label: 'Scene shows', showLabel: true, options, value: sim.shows, onChange: flip });
    this.lanePick = segmented($('#lanes-pick'), { label: 'Schedule', options, value: sim.shows, onChange: flip });
    this.rule.set(ui.policy);
    $('#scene-sub').textContent = D.cars.length ? plural(D.cars.length, 'recorded car') + ' used ' + used + ' of ' + D.stations.length + ' stations. Every strategy gets the same cars.' : 'No charging session was recorded on ' + weekdayDate(D.date) + '.';
    $('#decks').innerHTML = range(Math.ceil(D.stations.length / DECK)).map(d => '<button type="button" class="deck" data-deck="' + d + '"><span class="deck-map" aria-hidden="true">' + '<i></i>'.repeat(Math.min(DECK, D.stations.length - d * DECK)) + '</span><span><b>Bays ' + (d * DECK + 1) + '–' + Math.min(D.stations.length, d * DECK + DECK) + '</b><small></small></span></button>').join('');
    this.results();
    this.view();
  },
  view() {
    this.pick.set(sim.shows);
    this.lanePick.set(sim.shows);
    this.profile();
    this.marks();
    this.lanes();
    this.inspected = '';
    $('#stage').setAttribute('aria-label', '3D garage under ' + modelName(this.shown()).toLowerCase() + '. Left and right arrows move between cars, Enter zooms in, plus and minus zoom.');
    this.paint(true);
    this.room();
    this.wake();
  },
  // The load of the day drawn behind the time slider.
  profile() {
    const load = D.load[this.shown()], top = D.capacity * 1.08, y = v => (30 - 28 * Math.min(1, v / top)).toFixed(2), path = 'M0,30' + load.map((v, h) => 'V' + y(v) + 'H' + (h + 1)).join('') + 'V30Z', limit = y(D.capacity);
    $('#scrub-art').innerHTML = ['', ' class="past"'].map(c => '<svg' + c + ' viewBox="0 0 24 30" preserveAspectRatio="none"><path d="' + path + '"/>' + (c ? '' : '<line x1="0" x2="24" y1="' + limit + '" y2="' + limit + '" vector-effect="non-scaling-stroke"/>') + '</svg>').join('');
    $('#scrub-hours').innerHTML = [0, 6, 12, 18, 24].map(h => '<span style="left:' + 100 * h / 24 + '%">' + timeName(simAt(h)) + '</span>').join('');
  },
  // Moments worth jumping to, found in the schedule of this day.
  marks() {
    const policy = this.shown(), limit = D.audit[policy].peak_hours, come = Array(24).fill(0), out = [];
    const add = (glyph, name, t, rest = {}) => out.push({ glyph, name, t: clamp(t, 0, 24), ...rest }), busiest = (t, keep) => { const n = Array(Math.ceil(D.stations.length / DECK)).fill(0); for (const c of this.states(t, policy)) if (keep(c)) n[Math.floor(c.bay / DECK)]++; return n.indexOf(Math.max(...n)); };
    const today = D.cars.filter(c => c.arr >= 0 && c.arr < 24).sort((a, b) => a.arr - b.arr);
    for (const c of today) come[Math.floor(c.arr)]++;
    if (today.length) add('car', 'First arrival', Math.max(0, today[0].arr - ARRIVE), { car: today[0] });
    if (Math.max(...come) > 2) { const h = peakIndex(come); add('repeat', come[h] + ' cars arrive', h, { deck: busiest(h + .99, c => c.arr >= h && c.arr < h + 1) }); }
    if (limit.length) add('gauge', 'Site limit reached', limit[0] + .01, { deck: busiest(limit[0] + .01, c => c.s.state === 'Charging') });
    let most = 1, when = null;
    for (let i = 0; i < 96; i++) { const n = this.states(i / 4 + .01, policy).filter(c => c.s.state === 'Waiting').length; if (n > most) { most = n; when = i / 4 + .01; } }
    if (when !== null) add('clock', most + ' cars waiting', when, { deck: busiest(when, c => c.s.state === 'Waiting') });
    const rise = range(24).find(h => local(simAt(h)).hour === 16);
    if (!D.flat && rise !== undefined && D.cars.some(c => c.dep > rise)) add('dollar', 'Price rises', rise);
    const short = D.cars.filter(c => c.dep > 0 && c.dep <= 24).sort((a, b) => a.dep - b.dep).find(c => vehicleState(c, c.dep, policy, simSlots[policy + '|' + c.id] ?? []).remaining > .001);
    if (short) add('alert', 'A car leaves short', Math.max(short.arr, short.dep - .04), { car: short });
    this.points = out.sort((a, b) => a.t - b.t);
    $('#moments').innerHTML = this.points.length ? '<span>Jump to</span>' + this.points.map((m, i) => '<button type="button" class="moment" data-i="' + i + '">' + icon(m.glyph) + '<b>' + m.name + '</b><small>' + timeName(simAt(m.t)) + '</small></button>').join('') : '';
  },

  /* ---------- Scenario ---------- */
  adjust() {
    $('#settings-more').open = true;
    reveal('#settings', { focus: '#cap' });
  },
  bindSettings() {
    const cap = $('#cap'), number = $('#cap-number'), set = (key, value) => { sim.draft[key] = value; this.note(); };
    $('#settings-more').ontoggle = e => { sim.open = e.target.open; };
    cap.oninput = () => { number.value = cap.value; cap.style.setProperty('--fill', this.fill(cap.value)); set('capacity', +cap.value); };
    number.oninput = () => { const v = Math.round(+number.value); if (number.value && v >= 20 && v <= 140) { cap.value = v; cap.style.setProperty('--fill', this.fill(v)); set('capacity', v); } };
    number.onchange = () => { number.value = sim.draft.capacity; };
    this.price = segmented($('#price'), { label: 'Electricity price', options: [{ value: false, text: 'Time of use' }, { value: true, text: 'Flat' }], value: sim.draft.flat, onChange: v => set('flat', v) });
    this.factor = segmented($('#factor'), { label: 'Estimated energy needs', options: [{ value: .5, text: 'Half' }, { value: 1, text: 'As estimated' }, { value: 1.5, text: '+50%' }], value: sim.draft.factor, onChange: v => set('factor', v) });
    this.arrival = menu($('#arrival'), { label: 'Arrival forecast', hideLabel: true, options: S.arrivalModels.map(m => ({ value: m, text: modelName(m), tag: m === S.experiment.arrivals.winner ? 'Best' : m === NAIVE ? 'Benchmark' : '' })).sort((a, b) => (b.tag === 'Best') - (a.tag === 'Best') || (b.tag === 'Benchmark') - (a.tag === 'Benchmark')), value: sim.draft.arrival_model, onChange: v => set('arrival_model', v) });
    $('#scenario').onsubmit = e => { e.preventDefault(); this.run(); };
    $('#defaults').onclick = () => this.run(this.defaults());
    const ask = [['What if the limit were 40 kW?', { capacity: 40 }], ['What if it were 100 kW?', { capacity: 100 }], ['What if power cost the same all day?', { flat: true }], ['What if estimated needs were 50% higher?', { factor: 1.5 }]];
    $('#questions').innerHTML += ask.map(([text], i) => '<button type="button" class="btn small" data-ask="' + i + '">' + text + '</button>').join('');
    $('#questions').onclick = e => { const b = e.target.closest('[data-ask]'); if (b) this.run({ ...this.defaults(), ...ask[b.dataset.ask][1] }); };
  },
  defaults: () => ({ capacity: SITE_KW, flat: false, factor: 1, arrival_model: S.experiment.arrivals.winner }),
  fill: v => ((v - 20) / 120 * 100).toFixed(1) + '%',
  run(changes = {}) {
    Object.assign(sim.draft, changes);
    this.form();
    this.busy(true);
    request({ ...sim.draft }, 'Computing six schedules for ' + shortDate(D.date), () => { this.busy(false); this.form(); reveal('#results'); });
  },
  busy(on) {
    const b = $('#run');
    if (!b) return;
    b.disabled = on;
    $('span', b).textContent = on ? 'Computing six schedules' : 'Run simulation';
    $$('#questions .btn, #defaults').forEach(x => { x.disabled = on; });
  },
  form() {
    const d = sim.draft, own = D.cars.filter(c => !c.events.length).length;
    $('#cap').value = $('#cap-number').value = d.capacity;
    $('#cap').style.setProperty('--fill', this.fill(d.capacity));
    this.price.set(d.flat);
    this.factor.set(d.factor);
    this.arrival.set(d.arrival_model);
    $('#cap-help').textContent = 'Between 20 and 140 kW. The study uses ' + SITE_KW + ' kW';
    $('#factor-help').textContent = 'Changes ' + own + ' of ' + plural(D.cars.length, 'car') + ' on this day, and every expected car';
    $('#settings-state').textContent = D.default ? 'Study default' : 'Custom, for ' + shortDate(D.date) + ' only';
    $('#settings-chips').innerHTML = [['gauge', D.capacity + ' kW limit'], ['dollar', D.flat ? 'Flat price' : 'Time-of-use price'], ['battery', D.factor === 1 ? 'Estimated needs' : 'Needs ×' + D.factor], ['repeat', shortModel(D.arrivalModel) + ' arrivals']].map(([g, t]) => '<span>' + icon(g) + t + '</span>').join('');
    this.note();
  },
  note() {
    const now = this.applied(), n = Object.keys(now).filter(k => now[k] !== sim.draft[k]).length;
    $('#price-help').textContent = sim.draft.flat ? '$0.13 per kWh all day' : '$0.37 from 4 to 9 PM, $0.13 otherwise';
    $('#draft-note').textContent = n ? plural(n, 'change') + ' not applied yet' : 'Applies to all six strategies on ' + shortDate(D.date);
    $('#draft-note').classList.toggle('open', n > 0);
  },

  /* ---------- Results of the selected day ---------- */
  results() {
    const a = metric(IMMEDIATE), b = metric(ui.policy), d = outcome(a, b), name = guidedName(ui.policy), day = shortDate(D.date), short = ui.policy === GUIDED ? 'Guided' : 'Selected', met = r => Math.round(r.fully_served * r.departures),
      pair = (x, y, f = v => trim(v)) => miniPair([{ name: 'Immediate', value: x, text: f(x), color: '#e2a24b' }, { name: short, value: y, text: f(y), color: '#2a9d86' }]), flag = (bad, text) => bad ? '<span class="kpi-flag">' + text + '</span>' : text;
    $('#results-title').textContent = 'What changed on ' + day + '?';
    $('#results-sub').innerHTML = name + ' against ' + term('immediate', 'immediate charging') + ', both ' + (D.default ? 'with the study’s default scenario' : 'with your scenario: ' + D.capacity + ' kW limit, ' + (D.flat ? 'flat price' : 'time-of-use price') + (D.factor === 1 ? '' : ', needs ×' + D.factor)) + '. Totals run to midnight.';
    $('#outcomes').innerHTML = [
      { id: 'out-peak', glyph: 'bolt', tone: 'mint', label: 'Peak load', value: trim(b.peak_kw), unit: 'kW', note: Math.abs(d.peak) < .05 ? 'Same as immediate' : flag(d.peak > 0, fmt(Math.abs(d.peak)) + ' kW ' + (d.peak < 0 ? 'lower' : 'higher')), mini: pair(a.peak_kw, b.peak_kw), scope: 'Highest hourly average, kW', does: 'Jump to that hour' },
      { id: 'out-energy', glyph: 'battery', tone: 'blue', label: 'Energy delivered', value: fmt(b.energy_served_window, 0), unit: 'kWh', note: Math.abs(d.energy) < .5 ? 'Same as immediate' : flag(d.energy < 0, fmt(Math.abs(d.energy), 0) + ' kWh ' + (d.energy < 0 ? 'less' : 'more')), mini: pair(a.energy_served_window, b.energy_served_window, v => fmt(v, 0)), scope: 'All cars, kWh', does: 'Show it car by car' },
      { id: 'out-cost', glyph: 'dollar', tone: 'orange', label: 'Electricity cost', value: money(b.cost), note: Math.abs(d.cost) < .005 ? 'Same as immediate' : flag(d.cost > 0, money(Math.abs(d.cost)) + (d.cost > 0 ? ' more' : ' less')), mini: pair(a.cost, b.cost, v => fmt(v, 2)), scope: 'Assumed prices, USD', does: 'Show why' },
      { id: 'out-met', glyph: 'check', tone: 'green', label: 'Requests fully met', value: pct(b.fully_served, 0), note: b.departures ? flag(met(b) < met(a), met(b) + ' of ' + b.departures + ' cars' + (met(a) === met(b) ? ', same as immediate' : ', immediate ' + met(a))) : 'No departures', mini: b.departures ? pair(a.fully_served || 0, b.fully_served || 0, v => pct(v, 0)) : '', scope: 'Cars that left by midnight', does: 'Show it car by car' }
    ].map((c, i) => kpiCard({ ...c, kind: 'sim', i })).join('');
    $('#kpi-out-peak').onclick = () => { this.seek((D.audit[ui.policy].peak_hours[0] ?? peakIndex(D.load[ui.policy])) + .01); reveal('#load-panel'); };
    $('#kpi-out-energy').onclick = $('#kpi-out-met').onclick = () => reveal('.lanes-head');
    $('#kpi-out-cost').onclick = () => reveal('#why-panel');
    $('#verdict-day').innerHTML = idleDay(a, b) ? finding('<b>No energy was charged.</b> No charging session was recorded on ' + day + ', so there was nothing to schedule.') : finding('<b>' + peakSentence(a, b, ui.policy) + '</b> ' + tradeoffSentence(a, b, ui.policy) + ' ' + (Math.abs(d.energy) >= .5 && Math.sign(d.energy) === Math.sign(d.cost) ? 'Read the two together: a bill is ' + (d.cost < 0 ? 'smaller when fewer kWh are delivered.' : 'larger when more kWh are delivered.') : d.energy < -.5 && d.cost > 0 ? 'Less energy for more money: waiting pushed charging into expensive hours.' : '') + ' This is a simulation of recorded arrivals, not a measured saving.', d.energy < -.5 && d.cost > 0 ? 'warn' : '');
    $('#day-more summary span').textContent = 'All six strategies on ' + day;
    $('#day-table').innerHTML = policyTable(metric);
    this.load();
    this.reasons();
  },
  ticks: (a, b, w) => timeTicks(D.start, simAt(24), w).map(t => ({ ...t, at: (t.at - D.start) / HOUR })),
  load() {
    const base = D.load[IMMEDIATE], mine = D.load[ui.policy], steps = v => v.flatMap((y, h) => [{ x: h, y }, { x: h + 1, y }]), top = Math.max(D.capacity, ...base, ...mine) * 1.16, dear = D.flat ? [] : range(24).filter(h => { const t = local(simAt(h)).hour; return t >= 16 && t < 21; }),
      when = v => { const p = Math.max(...v), at = range(24).filter(h => v[h] >= p - 1e-6); return p < .05 ? 'no load' : 'peak ' + trim(p) + ' kW ' + (at.length > 3 ? 'in ' + at.length + ' hours, first at ' + timeName(simAt(at[0])) : 'at ' + at.map(h => timeName(simAt(h))).join(', ').replace(/, ([^,]*)$/, ' and $1')); };
    $('#load-legend').innerHTML = legend([['dash', COLOR.amber, 'Immediate, ' + when(base)], ['line', COLOR.forecast, modelName(ui.policy) + ', ' + when(mine)], ['dots', '#7d9296', 'Site limit']]);
    chartTools($('#load-tools'), () => loadPlot, { zoom: false, table: () => ({ title: 'Scheduled load on ' + fullDate(D.date), note: 'Hourly average kW for all six strategies. Site limit ' + D.capacity + ' kW.', file: 'schedule-' + D.date, heads: ['Hour', ...D.policies.map(modelName)], rows: range(24).map(h => [momentName(simAt(h)), ...D.policies.map(p => fmt(D.load[p][h], 2))]) }) });
    loadPlot = chart('#load-chart', {
      height: 262, margin: { l: 46, r: 12, t: 28, b: 30 }, label: 'Scheduled load on ' + shortDate(D.date) + '. Use the arrow keys to read hours and Enter to move the replay there.', x: { domain: [0, 24], ticks: this.ticks }, y: { domain: [0, top], ticks: 4, unit: 'kW' },
      marks: [dear.length && { type: 'zone', x0: dear[0], x1: dear.at(-1) + 1, fill: '#ebe8fb', opacity: .8, label: 'Price $0.37', ink: '#5641b5' }, { type: 'area', points: steps(mine), color: '#2dbda9', from: .26, to: .06 }, { type: 'line', points: steps(base), color: COLOR.amber, width: 2, dash: '6 4' }, { type: 'line', points: steps(mine), color: COLOR.forecast, width: 2.6 }, { type: 'rule', y: D.capacity, color: '#7d9296', dash: '2 4', label: 'Site limit ' + D.capacity + ' kW', start: true }],
      snap: range(24).map(h => h + .5), click: h => this.seek(h + .01),
      read: h => ({ title: hourSpan(local(simAt(h)).hour), rows: [{ name: 'Immediate', value: fmt(base[h]) + ' kW', color: COLOR.amber }, { name: modelName(ui.policy), value: fmt(mine[h]) + ' kW', color: COLOR.forecast }], note: Math.abs(mine[h] - base[h]) < .05 ? 'No difference' : signed(mine[h] - base[h]) + ' kW against immediate', dots: [{ y: base[h], color: COLOR.amber }, { y: mine[h], color: COLOR.forecast }] })
    });
    const diff = mine.map((v, h) => v - base[h]), up = peakIndex(diff), down = peakIndex(diff.map(v => -v)), name = guidedName(ui.policy);
    $('#load-finding').innerHTML = !D.cars.length ? '' : finding(diff.every(v => Math.abs(v) < .05) ? 'Both rules drew the same power in every hour.' : diff[up] < .05 ? name + ' drew <b>' + fmt(-diff[down]) + ' kW less at ' + timeName(simAt(down)) + '</b> and never caught up. That energy was not delivered.' : -diff[down] < .05 ? name + ' drew <b>' + fmt(diff[up]) + ' kW more at ' + timeName(simAt(up)) + '</b> and never less than charging on arrival.' : name + ' drew <b>' + fmt(-diff[down]) + ' kW less at ' + timeName(simAt(down)) + '</b> and <b>' + fmt(diff[up]) + ' kW more at ' + timeName(simAt(up)) + '</b>. ' + (dear.includes(up) && !dear.includes(down) ? 'It moved load into the expensive hours, because cars that waited still had to charge before leaving.' : dear.includes(down) && !dear.includes(up) ? 'It moved load out of the expensive hours.' : 'Cars that waited were served in a later hour.'));
  },
  // One row per car: the pale bar is the stay, the solid blocks are the hours in which it charged.
  lanes() {
    if (!$('#lanes')) return;
    const policy = this.shown(), color = policy === IMMEDIATE ? '#d9912f' : COLOR.forecast, cars = this.states(24, policy).sort((a, b) => a.arr - b.arr || a.bay - b.bay), n = cars.length, row = clamp(330 / Math.max(1, n), 5.5, 11);
    $('#lanes-legend').innerHTML = legend([['box', '#dfe9e6', 'Connected'], ['box', color, 'Charging'], ['ring', COLOR.red, 'Left with less than requested']]);
    if (!n) { lanePlot = null; $('#lanes').innerHTML = '<p class="fine">No car was connected on this day.</p>'; return; }
    lanePlot = chart('#lanes', {
      height: n * row + 34, margin: { l: 46, r: 12, t: 4, b: 30 }, label: n + ' cars with their connected time and charging hours under ' + modelName(policy), x: { domain: [0, 24], ticks: this.ticks }, y: { domain: [n, 0], ticks: [], hide: true },
      marks: [{ type: 'raw', draw: (X, Y) => cars.map((c, i) => {
        const y = Y(i) + .8, h = row - 1.6, a = X(clamp(c.arr, 0, 24)), b = X(clamp(c.dep, 0, 24)), short = c.dep <= 24 && c.s.remaining > .001;
        return '<g class="lane' + (c.id === sim.car ? ' on' : '') + '" data-lane="' + i + '"><rect class="hit-row" x="' + X(0) + '" y="' + Y(i).toFixed(1) + '" width="' + (X(24) - X(0)).toFixed(1) + '" height="' + row.toFixed(1) + '"/><rect x="' + a.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + Math.max(1, b - a).toFixed(1) + '" height="' + h.toFixed(1) + '" rx="2" fill="#dfe9e6"/>' + (simSlots[policy + '|' + c.id] ?? []).map(([t, k]) => { const p = Math.max(t, c.arr), q = Math.min(t + 1, c.dep); return '<rect x="' + X(p).toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + Math.max(1, X(q) - X(p) - .8).toFixed(1) + '" height="' + h.toFixed(1) + '" rx="1.5" fill="' + color + '" opacity="' + clamp(.35 + .65 * k / (PORT_KW * (q - p)), 0, 1).toFixed(2) + '"/>'; }).join('') + (short ? '<circle cx="' + b.toFixed(1) + '" cy="' + (y + h / 2).toFixed(1) + '" r="' + Math.min(3.6, row * .42).toFixed(1) + '" fill="#fff" stroke="' + COLOR.red + '" stroke-width="1.8"/>' : '') + '</g>';
      }).join('') }]
    });
    lanePlot.cursor(sim.time);
    const host = $('#lanes'), rowAt = e => cars[e.target.closest('[data-lane]')?.dataset.lane];
    host.onpointermove = e => {
      const c = rowAt(e);
      if (!c) return hideTip();
      showTip(e.clientX, e.clientY, { title: carName(c.id) + ', ' + bayName(c.bay), rows: [{ name: 'Connected', value: timeName(simAt(Math.max(0, c.arr))) + ' to ' + (c.dep > 24 ? 'after midnight' : timeName(simAt(c.dep))), color: '#c4d4d0', shape: 'box' }, { name: 'Delivered', value: fmt(c.s.served) + ' of ' + fmt(c.s.goal) + ' kWh', color, shape: 'box' }], note: 'Select to find it in the garage' });
    };
    host.onpointerleave = hideTip;
    host.onclick = e => {
      const c = rowAt(e);
      if (!c) return;
      const t = (e.clientX - host.getBoundingClientRect().left - 46) / (host.clientWidth - 58) * 24;
      sim.time = clamp(t, Math.max(0, c.arr), Math.min(24, c.dep) - .01);
      hideTip();
      this.choose(c.bay, c.id);
      reveal('#scene', { flash: false });
    };
  },
  reasons() {
    const a = D.audit[IMMEDIATE], b = D.audit[ui.policy], none = metric('No reservation'), guide = metric(GUIDED), short = ui.policy === GUIDED ? 'Guided' : 'Selected', q = D.scope, name = guidedName(ui.policy).toLowerCase(),
      pair = (x, y, f, one = 'Immediate', two = short, colors = ['#e2a24b', '#2a9d86']) => miniPair([{ name: one, value: x, text: f(x), color: colors[0] }, { name: two, value: y, text: f(y), color: colors[1] }]), shift = b.tariff_window_energy - a.tariff_window_energy, gain = guide.energy_served_window - none.energy_served_window;
    $('#reasons').innerHTML = [
      ['gauge', 'mint', 'The limit', a.binding + b.binding ? 'Hours spent at the ' + D.capacity + ' kW limit. When it is reached, somebody has to wait.' : 'Neither rule reached the ' + D.capacity + ' kW limit, so nobody had to wait for power.', pair(a.binding, b.binding, v => plural(v, 'hour'))],
      ['dollar', 'orange', 'The price', D.flat ? 'One price all day, so moving load cannot lower the bill.' : 'kWh used between 4 and 9 PM, when power costs $0.37 instead of $0.13. ' + (Math.abs(shift) < .5 ? 'Both rules used the same.' : name[0].toUpperCase() + name.slice(1) + ' used ' + fmt(Math.abs(shift), 0) + (shift > 0 ? ' more.' : ' less.')), D.flat ? '' : pair(a.tariff_window_energy, b.tariff_window_energy, v => fmt(v, 0))],
      ['user', 'blue', 'Early departures', q.observed_departures ? q.early_departures + ' of ' + plural(q.observed_departures, 'recorded driver') + ' left at least an hour before the scheduler expected. A car that waits can miss its turn.' : 'No recorded departure on this day.', q.observed_departures ? '<span class="people">' + range(q.observed_departures).map(i => '<i' + (i < q.early_departures ? ' class="on"' : '') + '></i>').join('') + '</span>' : ''],
      ['target', 'violet', 'The forecast', 'kWh delivered by the same optimizer without a forecast, and with ' + shortModel(D.arrivalModel) + ' arrivals. ' + (Math.abs(gain) < .5 ? 'It made no difference that day.' : 'The forecast ' + (gain > 0 ? 'added ' : 'cost ') + fmt(Math.abs(gain), 0) + ' kWh.'), pair(none.energy_served_window, guide.energy_served_window, v => fmt(v, 0), 'Without', 'With', ['#b9aee9', '#6246cf'])]
    ].map(([g, tone, title, text, proof]) => '<article><h3><span class="tile t-' + tone + '">' + icon(g) + '</span>' + title + '</h3><p>' + text + '</p>' + proof + '</article>').join('');
  },

  /* ---------- Two months of evidence: the saved default experiment ---------- */
  verdict() {
    const a = held(IMMEDIATE), b = held(GUIDED), days = S.dailyComparisons.find(r => r.policy === GUIDED && r.baseline === IMMEDIATE), d = outcome(a, b), good = d.served >= 0 && d.cost <= 0, gap = S.departures.met[IMMEDIATE].map((n, i) => n - S.departures.met[GUIDED][i]);
    return '<b>' + (good ? 'Yes, in this study.' : 'Not on their own.') + '</b> Over ' + days.days + ' test days, forecast-guided charging lowered the daily peak ' + days.lower + ' times. It met ' + (d.served < 0 ? 'fewer' : 'more') + ' requests than charging on arrival, <b>' + pct(b.fully_served) + '</b> against <b>' + pct(a.fully_served) + '</b>, and cost ' + money(Math.abs(d.cost), 0) + (d.cost > 0 ? ' more' : ' less') + '.' + (sum(gap) > 0 ? ' ' + (gap[0] > gap[1] ? 'Most' : 'Part') + ' of that gap comes from drivers who left earlier than expected.' : '');
  },
  dayCells() {
    const r = S.dailyComparisons.find(x => x.policy === GUIDED && x.baseline === IMMEDIATE), kinds = [[r.lower, '#1f9d84', 'lower'], [r.equal, '#c6d6d2', 'the same'], [r.higher, '#dc9a3f', 'higher']];
    return '<div class="day-cells"><p>Daily peak with a forecast, compared with charging on arrival</p><div>' + kinds.map(([n, c]) => ('<i style="background:' + c + '"></i>').repeat(n)).join('') + '</div><ul>' + kinds.map(([n, c, t]) => '<li style="--c:' + c + '"><b>' + n + '</b> days ' + t + '</li>').join('') + '</ul></div>';
  },
  evidence() {
    const rows = S.dailyComparisons.filter(r => r.baseline === IMMEDIATE), q = S.departures, base = q.unmet[IMMEDIATE], mine = q.unmet[GUIDED], group = (title, n, i, note) => { const d = mine[i] - base[i]; return '<div class="group"><h4>' + title + '<small>' + fmt(n, 0) + ' drivers</small></h4>' + miniPair([{ name: 'Immediate', value: base[i], text: fmt(base[i], 0), color: '#e2a24b' }, { name: 'Guided', value: mine[i], text: fmt(mine[i], 0), color: '#2a9d86' }]) + '<span class="delta ' + (d > 0 ? 'bad' : 'good') + '">' + fmt(Math.abs(d), 0) + ' kWh ' + (d > 0 ? 'more' : 'less') + ' missing</span></div>'; };
    return panelHead('Does it help over two whole months?', 'All ' + fmt(q.sessions, 0) + ' departures in November and December 2019, with the study’s default scenario. This part does not change with your settings.', '<span class="chip-label">' + icon('history') + 'Full test period</span>') +
      '<div class="cols wide-even"><div class="column"><h3>What does each strategy give, and at what price?</h3><p class="fine">Up is better service. Left is a lower bill.</p><div id="trade"></div></div>' +
      '<div class="evidence-side"><div><h3>Days with a lower or higher peak than immediate</h3><div class="day-rows">' + rows.map(r => '<div><span>' + modelName(r.policy) + '</span><i>' + [[r.lower, '#1f9d84'], [r.equal, '#d5e1de'], [r.higher, '#dc9a3f']].map(([n, c]) => n ? '<u style="flex:' + n + ';background:' + c + '"></u>' : '').join('') + '</i><b>' + r.lower + ' / ' + r.equal + ' / ' + r.higher + '</b></div>').join('') + '</div>' + legend([['box', '#1f9d84', 'Lower'], ['box', '#d5e1de', 'Same'], ['box', '#dc9a3f', 'Higher']]) + '</div>' +
      '<div id="leavers"><h3>Who pays for waiting?</h3><p class="fine">Requested energy that was never delivered, in kWh</p><div class="groups">' + group('Left at least an hour early', q.early, 0) + group('Everyone else', q.sessions - q.early, 1) + '</div></div></div></div><div id="trade-finding"></div><div class="panel-foot"><button type="button" class="btn small" data-adjust>' + icon('sliders') + 'Adjust scenario</button><span>Try the same strategies on one day with your own limit and prices.</span></div>';
  },
  trade() {
    const rows = [...S.performance].sort((a, b) => a.cost - b.cost), costs = rows.map(r => r.cost), served = rows.map(r => r.fully_served), padX = (Math.max(...costs) - Math.min(...costs)) * .16, lo = Math.floor(Math.min(...served) * 20 - .2) / 20, hi = Math.ceil(Math.max(...served) * 20 + .2) / 20, color = p => p === IMMEDIATE ? COLOR.amber : p === GUIDED ? COLOR.forecast : p === 'No reservation' ? '#7460d6' : '#8aa19e';
    // On a phone the longest name moves below its point.
    const tight = $('#trade').clientWidth < 460, spot = { 'Immediate': tight ? { dy: 22, anchor: 'middle' } : { dx: -10, anchor: 'end' }, 'Weekly naive reservation': tight ? { dx: 8, dy: 21, anchor: 'end' } : { dx: 11, dy: 5 }, 'Forecast guided': { dx: -11, dy: 5, anchor: 'end' }, 'Uncertainty aware': { dx: -11, dy: 4, anchor: 'end' }, 'No reservation': { dx: 11, dy: 5 }, 'Earliest departure': { dx: 11, dy: 4 } }, none = held('No reservation'), guide = held(GUIDED);
    chart('#trade', {
      fill: true, height: 330, margin: { l: 46, r: 14, t: 28, b: 30 }, label: 'Cost and share of requests fully met for six strategies over the test period', x: { domain: [Math.min(...costs) - padX * 2.2, Math.max(...costs) + padX * (tight ? 1.4 : 4)], ticks: (a, b) => niceTicks(a, b, 4).map(v => ({ at: v, label: money(v, 0) })) }, y: { domain: [lo, hi], ticks: 5, unit: 'Requests fully met', start: true, format: v => pct(v, 0) },
      marks: [{ type: 'line', points: [{ x: none.cost, y: none.fully_served }, { x: guide.cost, y: guide.fully_served }], color: '#7460d6', width: 1.6, dash: '3 4' }, ...rows.map(r => ({ type: 'dots', points: [{ x: r.cost, y: r.fully_served }], color: color(r.policy), r: r.policy === GUIDED || r.policy === IMMEDIATE ? 7.5 : 6 })), { type: 'text', points: rows.map(r => ({ x: r.cost, y: r.fully_served, text: modelName(r.policy), strong: r.policy === GUIDED || r.policy === IMMEDIATE, ...spot[r.policy] })) }, !tight && { type: 'text', points: [{ x: (none.cost + guide.cost) / 2, y: (none.fully_served + guide.fully_served) / 2, dx: 9, dy: 8, text: 'adding a forecast' }] }],
      snap: costs, read: i => ({ title: modelName(rows[i].policy), rows: [{ name: 'Requests fully met', value: pct(rows[i].fully_served), color: color(rows[i].policy), shape: 'dot' }, { name: 'Electricity cost', value: money(rows[i].cost) }, { name: 'Delivered', value: fmt(rows[i].energy_served_window, 0) + ' kWh' }, { name: 'Never delivered', value: fmt(rows[i].unmet_kwh, 0) + ' kWh' }], note: RULES[rows[i].policy], dots: [{ y: rows[i].fully_served, color: color(rows[i].policy) }] })
    });
    const naive = held('Weekly naive reservation'), best = rows.reduce((a, b) => b.fully_served > a.fully_served ? b : a), gain = guide.energy_served_window - none.energy_served_window, points = 100 * (guide.fully_served - none.fully_served);
    $('#trade-finding').innerHTML = finding('<b>The forecast does help the optimizer.</b> With it, the same optimizer delivered ' + fmt(gain, 0) + ' kWh more and met ' + fmt(points) + ' points more requests. A better forecast added nothing further: copying last week’s arrivals did ' + (Math.abs(naive.fully_served - guide.fully_served) < .005 ? 'equally well' : naive.fully_served > guide.fully_served ? 'even better' : 'slightly worse') + ' (' + pct(naive.fully_served) + ' against ' + pct(guide.fully_served) + '). The best service came from a simple rule, <b>' + modelName(best.policy).toLowerCase() + '</b>, with ' + pct(best.fully_served) + '.');
  },
  insight() {
    const q = S.departures, base = q.unmet[IMMEDIATE], mine = q.unmet[GUIDED], early = mine[0] - base[0], rest = mine[1] - base[1];
    return '<section class="insight"><span class="tile t-mint">' + icon('user') + '</span><div><h2>' + (early > 0 && rest < 0 ? 'Waiting only pays off if the car is still there' : 'What waiting does to drivers') + '</h2><p>' + fmt(100 * q.early / q.observed, 0) + '% of drivers left at least an hour before the scheduler expected. Forecast-guided charging left them <b>' + fmt(Math.abs(early), 0) + ' kWh ' + (early > 0 ? 'worse' : 'better') + ' off</b> than charging on arrival, and everyone else <b>' + fmt(Math.abs(rest), 0) + ' kWh ' + (rest > 0 ? 'worse' : 'better') + ' off</b>. This suggests that knowing when drivers leave would help more than knowing more exactly when they arrive.</p></div><button type="button" class="btn" data-assume>See the assumptions</button></section>';
  },
  technical() {
    return more('What the simulation assumes', assumptionNotes(), 'assumptions') + more('How the optimizer decides', optimizerNotes()) +
      more('All six strategies on this day', '<div id="day-table"></div>', 'day-more') + more('All six strategies over the test period', policyTable(held, true)) +
      more('How the picture relates to the data', '<ul class="ticks"><li>The garage is a schematic: ' + D.stations.length + ' stations in three groups of up to 18. The real floor plan is not part of the data.</li><li>Cars turn into the lane just before their recorded plug-in time and drive off just after their recorded departure.</li><li>The colour, model and position in the lane are decoration. Bays, times, states and energy are data.</li><li>Within an hour, the scheduled energy is spread evenly over the time a car is connected.</li><li>A few records overlap on one station. The scene then shows one car, and the inspector lists every session of that bay.</li></ul>');
  }
};
const policyTable = (rows, days) => tableHTML(['Strategy', 'Peak, kW', 'Delivered, kWh', 'Cost, USD', 'Not delivered, kWh', 'Fully met', ...(days ? ['Peak days lower / same / higher'] : [])], D.policies.map(p => { const r = rows(p), c = S.dailyComparisons.find(x => x.policy === p && x.baseline === IMMEDIATE); return [modelName(p), fmt(r.peak_kw), fmt(r.energy_served_window), fmt(r.cost, 2), fmt(r.unmet_kwh), pct(r.fully_served), ...(days ? [c ? c.lower + ' / ' + c.equal + ' / ' + c.higher : 'Reference'] : [])]; }));
// Shared with Data & Methods.
const assumptionNotes = () => '<ul class="ticks"><li>Cars arrive and leave exactly as recorded in 2019. Drivers do not react to prices or to the schedule.</li><li>The ' + SITE_KW + ' kW ' + term('limit', 'site limit') + ' and the ' + term('tariff', 'prices') + ' are assumptions of this study. One port gives at most ' + PORT_KW + ' kW.</li><li>Power is shared out once per full hour. A car that plugs in at 10:05 gets its first chance at 11:00.</li><li>The scheduler sees only what was known at that moment: requests already entered, planned departures and the arrival forecast. An early departure is a surprise, as in reality.</li><li>Cars without a request get the typical energy of January to August sessions that began in the same hour. Cars without a recorded departure stay for the typical time, at most 24 hours.</li><li>' + fmt(S.departures.beyond_port, 0) + ' of ' + fmt(S.departures.sessions, 0) + ' drivers asked for more than one port can deliver during their stay. No strategy could meet those requests.</li></ul>';
const optimizerNotes = () => '<p class="formula">minimise &ensp; Σ<sub>t</sub> price<sub>t</sub> · Σ<sub>i</sub> x<sub>i,t</sub> &ensp;+&ensp; 0.30 · peak &ensp;+&ensp; 12 · Σ<sub>i</sub> unmet<sub>i</sub></p><p class="formula">subject to &ensp; Σ<sub>i</sub> x<sub>i,t</sub> ≤ peak ≤ site limit, &ensp; 0 ≤ x<sub>i,t</sub> ≤ 6.6 · share of hour connected, &ensp; Σ<sub>t</sub> x<sub>i,t</sub> + unmet<sub>i</sub> = energy still needed</p><p>x is the energy car i receives in hour t. The linear program looks 24 hours ahead and is solved again every hour; only the first hour is carried out. Expected cars enter as groups with typical energy needs and stays. The penalty of $12 per missing kWh makes service far more important than the bill.</p>';
