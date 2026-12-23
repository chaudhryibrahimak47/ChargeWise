/* ChargeWise shell: shared state, Streamlit messages, navigation, scrolling and custom controls. */
const $ = (s, root = document) => root.querySelector(s),
  $$ = (s, root = document) => [...root.querySelectorAll(s)],
  esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function el(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

/* ---------- Icons: one 24 px grid, one stroke weight ---------- */
const ICONS = {
  overview: '<rect x="3.5" y="3.5" width="7.5" height="8.5" rx="1.8"/><rect x="13" y="3.500" width="7.500" height="5" rx="1.800"/><rect x="13" y="12" width="7.500" height="8.500" rx="1.800"/><rect x="3.500" y="15.500" width="7.500" height="5" rx="1.800"/>',
  patterns: '<path d="M2.500 12c1.600-6 3.200-6 4.750 0s3.200 6 4.750 0 3.200-6 4.750 0 3.200 6 4.750 0"/><path d="M4.900 19.500h14.200M4.900 19.500l2-1.600M4.900 19.500l2 1.600M19.100 19.500l-2-1.600M19.100 19.500l-2 1.600"/>',
  lab: '<path d="M9 3.500h6M10.300 3.500v6L5 18a2 2 0 0 0 1.700 3h10.600a2 2 0 0 0 1.700-3l-5.300-8.500v-6"/><path d="M7.600 14.500h8.800"/>',
  simulator: '<path d="M3 16.200v-2.700c0-1 .7-1.900 1.700-2.100l2.200-.5 2.300-3.300a2.600 2.600 0 0 1 2.100-1.100h3.300c.8 0 1.500.3 2 .9l2.600 3.200.6.200c.9.300 1.500 1.100 1.500 2v3.400h-1.900M14.900 16.200H9.300M5 16.200H3"/><circle cx="7.150" cy="16.700" r="2.100"/><circle cx="17.050" cy="16.700" r="2.100"/>',
  methods: '<ellipse cx="12" cy="5.800" rx="7.700" ry="2.800"/><path d="M4.300 5.800v6.200c0 1.550 3.450 2.800 7.700 2.800s7.700-1.250 7.700-2.800V5.800"/><path d="M4.300 12v6.200c0 1.550 3.450 2.800 7.700 2.800s7.700-1.250 7.700-2.800V12"/>',
  bolt: '<path d="M13.200 2.800 5 13.400h5.800l-1 7.800L18.600 10h-6z"/>',
  clock: '<circle cx="12" cy="12" r="8.700"/><path d="M12 7v5.200l3.400 2"/>',
  bars: '<path d="M5.500 20v-7M12 20V4M18.500 20V9" stroke-width="3.200"/>',
  trophy: '<path d="M7.200 4h9.600v5.300a4.800 4.800 0 0 1-9.600 0z"/><path d="M7.200 5.800H4v1.300a3.600 3.600 0 0 0 3.600 3.600M16.800 5.800H20v1.300a3.600 3.600 0 0 1-3.600 3.600M12 14.100v3.200M8.300 20.500h7.400M9.700 20.300c0-1.900.9-3 2.300-3s2.300 1.100 2.300 3"/>',
  leaf: '<path d="M5.600 18.800C3.200 11 8.500 4.500 19.800 4.200c.4 10.300-4 16.200-11.300 15.700a4.600 4.600 0 0 1-2.900-1.100z"/><path d="M4.500 21c1.700-5.200 4.800-8.700 9.200-10.800"/>',
  layers: '<path d="M12 3.300 3.500 7.600l8.500 4.300 8.500-4.300z"/><path d="m3.500 12 8.500 4.300 8.500-4.300"/><path d="m3.500 16.300 8.500 4.300 8.500-4.300"/>',
  medal: '<circle cx="12" cy="9" r="5.500"/><circle cx="12" cy="9" r="2"/><path d="m8.700 13.600-1.500 7 4.800-2.600 4.800 2.600-1.500-7"/>',
  history: '<path d="M4.300 9.200A8.500 8.500 0 1 1 3.500 13"/><path d="M4 4.300v5h5M12 7.700V12.300l3.200 1.900"/>',
  calendar: '<rect x="3.500" y="5" width="17" height="15.500" rx="2.200"/><path d="M3.500 10h17M8 3v4M16 3v4"/>',
  pin: '<path d="M12 21s7-6 7-11.400A7 7 0 0 0 5 9.600C5 15 12 21 12 21z"/><circle cx="12" cy="9.700" r="2.500"/>',
  up: '<path d="M7 17 17 7M8.700 7H17v8.300"/>',
  down: '<path d="M12 4.500v15M6 13.500l6 6 6-6"/>',
  right: '<path d="M4.500 12h15M13.500 6l6 6-6 6"/>',
  left: '<path d="M19.500 12h-15M10.500 6l-6 6 6 6"/>',
  chevron: '<path d="m6.500 9.500 5.500 5.500 5.500-5.500"/>',
  prev: '<path d="M14.500 6.500 9 12l5.500 5.500"/>',
  next: '<path d="M9.500 6.500 15 12l-5.500 5.500"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h10"/>',
  play: '<path d="M8 5.200v13.600L19 12z" fill="currentColor"/>',
  pause: '<path d="M8.500 5.500v13M15.500 5.500v13" stroke-width="3"/>',
  table: '<rect x="3.500" y="4.500" width="17" height="15" rx="2"/><path d="M3.500 9.500h17M3.500 14.500h17M9.500 9.500v10"/>',
  reset: '<path d="M4.200 12a7.800 7.800 0 1 1 2.400 5.600"/><path d="M4 21v-5h5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  turnLeft: '<path d="M3.5 12c0 2.500 3.800 4.500 8.500 4.500s8.500-2 8.500-4.500-3.800-4.500-8.500-4.500"/><path d="m14.500 4.500-3 3 3 3"/>',
  turnRight: '<path d="M20.5 12c0 2.500-3.800 4.500-8.500 4.500S3.500 14.500 3.500 12 7.300 7.500 12 7.500"/><path d="m9.500 4.500 3 3-3 3"/>',
  fit: '<path d="M4 9V6a2 2 0 0 1 2-2h3M15 4h3a2 2 0 0 1 2 2v3M20 15v3a2 2 0 0 1-2 2h-3M9 20H6a2 2 0 0 1-2-2v-3"/>',
  focus: '<path d="M4 9V6a2 2 0 0 1 2-2h3M15 4h3a2 2 0 0 1 2 2v3M20 15v3a2 2 0 0 1-2 2h-3M9 20H6a2 2 0 0 1-2-2v-3"/><circle cx="12" cy="12" r="2.500"/>',
  download: '<path d="M12 4v11M7 10.500l5 5 5-5M4.500 20h15"/>',
  check: '<path d="m5 12.700 4.500 4.500L19 7.500"/>',
  close: '<path d="m6.500 6.500 11 11M17.500 6.500l-11 11"/>',
  alert: '<path d="M12 4 2.800 19.500h18.400z"/><path d="M12 10v4.200M12 17v.1"/>',
  info: '<circle cx="12" cy="12" r="8.700"/><path d="M12 11v5M12 7.800v.1"/>',
  sliders: '<path d="M4 7.500h8.500M17.500 7.500H20M4 16.500h2.500M11.500 16.500H20"/><circle cx="15" cy="7.500" r="2.500"/><circle cx="9" cy="16.500" r="2.500"/>',
  target: '<circle cx="12" cy="12" r="8.500"/><circle cx="12" cy="12" r="4.200"/><path d="M12 12v.1"/>',
  gauge: '<path d="M4.300 17.500a8.700 8.700 0 1 1 15.400 0"/><path d="m12 13.500 3.800-4.700"/>',
  plug: '<path d="M9 3v4.500M15 3v4.500M6.500 7.500h11v3.700a5.500 5.500 0 0 1-11 0zM12 16.700V21"/>',
  battery: '<rect x="3" y="7.500" width="15.500" height="9" rx="2"/><path d="M21 10.500v3M6.200 10.500v3M9.500 10.500v3"/>',
  dollar: '<path d="M12 3v18M16.700 7.700C16.200 6 14.500 5 12.200 5 9.500 5 7.600 6.300 7.600 8.500c0 4.700 9.300 2.300 9.300 7 0 2.200-2 3.500-4.800 3.500-2.700 0-4.700-1.100-5.200-3.200"/>',
  shield: '<path d="M12 3l7.500 2.800v5.700c0 4.700-3.200 8-7.500 9.500-4.300-1.500-7.500-4.800-7.500-9.500V5.800z"/><path d="m8.700 12 2.300 2.300 4.300-4.600"/>',
  repeat: '<path d="M4 11V9.500a3 3 0 0 1 3-3h12.500M16.500 3.500l3 3-3 3M20 13v1.500a3 3 0 0 1-3 3H4.500M7.500 20.500l-3-3 3-3"/>',
  car: '<path d="M3 16.200v-2.700c0-1 .7-1.900 1.700-2.100l2.200-.5 2.300-3.300a2.600 2.600 0 0 1 2.100-1.100h3.300c.8 0 1.500.3 2 .9l2.600 3.200.6.200c.9.300 1.500 1.100 1.500 2v3.400h-1.900M14.900 16.200H9.300M5 16.200H3"/><circle cx="7.150" cy="16.700" r="2.100"/><circle cx="17.050" cy="16.700" r="2.100"/>',
  split: '<path d="M4 6.500h16M4 12h10M4 17.500h5"/>',
  eye: '<path d="M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12z"/><circle cx="12" cy="12" r="2.800"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4.500 20.500c.8-4 3.700-6 7.500-6s6.700 2 7.500 6"/>',
  book: '<path d="M12 6.500C10.300 5.200 8 4.500 4.500 4.500v14c3.500 0 5.800.7 7.500 2 1.700-1.300 4-2 7.500-2v-14c-3.500 0-5.800.7-7.500 2zM12 6.500v14"/>'
};
const icon = (name, cls = '') => '<svg class="i ' + cls + '" viewBox="0 0 24 24" aria-hidden="true">' + ICONS[name] + '</svg>';

/* ---------- State ----------
   S = saved study, D = selected day and scenario, B = analysis, H = prepared hourly measurements. */
let S, D, B, H = [];
const Pages = {};
const ORDER = ['overview', 'patterns', 'lab', 'simulator', 'methods'];
const ui = {
  page: 'overview', model: '', rival: 'Weekly naive', band: 80, reveal: false, policy: 'Forecast guided'
};
const scroller = $('#scroll'), view = $('#view'), bar = $('#bar'), layer = $('#layer'), tipBox = $('#tip');
const calm = matchMedia('(prefers-reduced-motion: reduce)'), narrow = matchMedia('(max-width: 900px)');
const metric = policy => D.metrics.find(r => r.policy === policy),
  held = policy => S.performance.find(r => r.policy === policy),
  scoreOf = model => S.scores.find(r => r.split === 'test' && r.model === model),
  winner = () => S.experiment.energy.winner;

/* ---------- Streamlit messages ---------- */
const send = (type, data) => parent.postMessage({ isStreamlitMessage: true, type: 'streamlit:' + type, ...data }, '*');
const reportHeight = () => send('setFrameHeight', { height: innerHeight || 768 });
const settingsOf = day => ({ date: day.date, capacity: day.capacity, flat: day.flat, factor: day.factor, arrival_model: day.arrivalModel });
const sameSettings = (a, b) => Object.keys(a).every(k => a[k] === b[k]);
let pending = null, settled = null, busyTimer, slowTimer;

// Ask Python for another day or scenario. `done(changed)` runs once the matching answer is on screen.
function request(changes, message, done) {
  const next = { ...(pending ?? settingsOf(D)), ...changes };
  if (!pending && sameSettings(next, settingsOf(D))) {
    done?.(false);
    return;
  }
  pending = next;
  settled = done ?? null;
  setBusy(true, message);
  send('setComponentValue', { dataType: 'json', value: next });
}
function setBusy(on, message = 'Loading saved results') {
  clearTimeout(busyTimer);
  clearTimeout(slowTimer);
  $('#progress').hidden = !on;
  view.setAttribute('aria-busy', String(on));
  document.body.classList.toggle('busy', on);
  if (!on) {
    $('#notice').hidden = true;
    return;
  }
  busyTimer = setTimeout(() => showNotice(icon('history') + '<span>' + esc(message) + '</span>'), 450);
  slowTimer = setTimeout(() => {
    showNotice(icon('alert') + '<span>The local server has not answered yet.</span><button type="button" class="btn small" id="give-up">Keep current results</button>');
    $('#give-up').onclick = () => {
      pending = settled = null;
      setBusy(false);
      Pages[ui.page].refresh?.({ cancelled: true });
      paintDate();
    };
  }, 30000);
}
function showNotice(html, ms) {
  const box = $('#notice');
  box.innerHTML = html;
  box.hidden = false;
  if (ms) busyTimer = setTimeout(() => { box.hidden = true; }, ms);
}
addEventListener('message', e => {
  if (e.source !== parent || e.data?.type !== 'streamlit:render') return;
  const { study, day, analysis } = e.data.args ?? {};
  // An answer to an older request can still arrive; keep waiting for the latest one.
  if (!study || !day || (pending && !sameSettings(pending, settingsOf(day)))) return;
  const first = !S, dateChanged = D?.date !== day.date, wasPending = pending;
  if (S?.experiment.hourly_sha256 !== study.experiment.hourly_sha256) H = prepareHours(study.hourly);
  S = study;
  B = analysis;
  const unchanged = !first && !wasPending && sameSettings(settingsOf(D), settingsOf(day));
  D = day;
  pending = null;
  setBusy(false);
  reportHeight();
  if (first) {
    ui.model = winner();
    start();
  } else if (!unchanged) {
    paintDate();
    Pages[ui.page].refresh?.({ dateChanged });
  }
  const done = settled;
  settled = null;
  done?.(true);
});
addEventListener('resize', reportHeight);

/* ---------- Navigation ---------- */
let restoring = false;
function buildShell() {
  $('#nav').innerHTML = '<i class="nav-pill" aria-hidden="true"></i>' + ORDER.map(id =>
    '<button type="button" class="nav-item" data-go="' + id + '" data-hint="' + Pages[id].title + '">' + icon(id) + '<span>' + Pages[id].title + '</span></button>').join('');
  $('#menu').innerHTML = icon('menu');
  $('#back').innerHTML = icon('left');
  $('#nav').onclick = e => {
    const item = e.target.closest('[data-go]');
    if (item) go(item.dataset.go);
  };
  $('#lockup').onclick = () => go('overview');
  $('#back').onclick = () => history.back();
  $('#side-toggle').onclick = () => collapseSide(!document.body.classList.contains('slim'), true);
  $('#menu').onclick = () => drawer(true);
  $('#scrim').onclick = () => drawer(false);
  let slim = false;
  try { slim = localStorage.getItem('chargewise-sidebar') === 'slim'; } catch {}
  collapseSide(slim);
  // The sidebar artwork is the average weekday demand curve, not a random wave.
  const curve = hourProfile(H, r => r.dow < 5), top = Math.max(...curve),
    points = curve.map((v, i) => ({ x: i / 23 * 232, y: 128 - v / top * 92 })), line = smoothPath(points, v => v, v => v);
  $('#side-art').innerHTML = '<defs><linearGradient id="side-fade" x1="0" x2="0" y1="0" y2="1"><stop stop-color="#2DBDA9" stop-opacity=".26"/><stop offset="1" stop-color="#2DBDA9" stop-opacity="0"/></linearGradient></defs><path d="' + line + 'L232,150L0,150Z" fill="url(#side-fade)"/><path d="' + line + '" fill="none" stroke="#2DBDA9" stroke-opacity=".5" stroke-width="1.500" vector-effect="non-scaling-stroke"/>';
  buildBar();
}
function collapseSide(slim, remember) {
  document.body.classList.toggle('slim', slim);
  const b = $('#side-toggle');
  b.innerHTML = icon(slim ? 'next' : 'prev');
  b.setAttribute('aria-label', slim ? 'Expand sidebar' : 'Collapse sidebar');
  b.dataset.hint = slim ? 'Expand sidebar' : 'Collapse sidebar';
  if (remember) {
    hideHint();
    try { localStorage.setItem('chargewise-sidebar', slim ? 'slim' : 'full'); } catch {}
  }
}
function drawer(open) {
  document.body.classList.toggle('drawer', open);
  $('#scrim').hidden = !open;
  $('#menu').setAttribute('aria-expanded', String(open));
  scroller.inert = open;
  if (open) $('#nav [aria-current]')?.focus();
  else if (narrow.matches) $('#menu').focus({ preventScroll: true });
}
function paintShell() {
  $$('#nav .nav-item').forEach(b => {
    const on = b.dataset.go === ui.page;
    b.toggleAttribute('aria-current', on);
    if (on) b.setAttribute('aria-current', 'page');
  });
  $('#nav').style.setProperty('--at', ORDER.indexOf(ui.page));
  $('#bar-title').textContent = Pages[ui.page].title;
  $('#back').hidden = !(history.state?.depth > 0);
  const status = Pages[ui.page].status;
  $('#status').innerHTML = icon(status.icon) + '<span>' + status.text + '</span>';
  document.title = Pages[ui.page].title + ' · ChargeWise';
}
// Open a page. `section` scrolls to one part of it once it is laid out; `after` runs when the page exists.
function go(page, { section, focus, after } = {}) {
  if (document.body.classList.contains('drawer')) drawer(false);
  if (!restoring && (page !== ui.page || section)) {
    history.replaceState({ ...history.state, top: scroller.scrollTop }, '');
    history.pushState({ page, depth: (history.state?.depth ?? 0) + 1 }, '', '#' + page);
  }
  if (page !== ui.page || !view.dataset.page) showPage(page, 0);
  else if (!section) scroller.scrollTo({ top: 0, behavior: calm.matches ? 'auto' : 'smooth' });
  paintShell();
  after?.();
  if (section) reveal(section, { focus });
}
function showPage(page, top) {
  closePopover();
  hideTip();
  Pages[ui.page].leave?.();
  ui.page = page;
  view.dataset.page = page;
  view.replaceChildren();
  Pages[page].mount(view);
  scroller.scrollTo({ top, behavior: 'instant' });
  if (!calm.matches) view.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'ease-out' });
  const heading = $('h1', view);
  if (heading) {
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }
}
addEventListener('popstate', e => {
  if (!e.state?.page || !S) return;
  restoring = true;
  revealing++;
  showPage(e.state.page, e.state.top ?? 0);
  paintShell();
  restoring = false;
});
let saveTimer;
scroller.addEventListener('scroll', () => {
  bar.classList.toggle('lifted', scroller.scrollTop > 6);
  placePopover();
  hideTip();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => history.replaceState({ ...history.state, top: scroller.scrollTop }, ''), 250);
}, { passive: true });

/* ---------- Scrolling ---------- */
let revealing = 0;
const topOf = target => clamp(scroller.scrollTop + target.getBoundingClientRect().top - scroller.getBoundingClientRect().top - bar.offsetHeight - 16, 0, scroller.scrollHeight - scroller.clientHeight);

// Bring a section under the header. The position is checked again after the motion ends, because
// charts can change height while the page is moving. Any manual scroll cancels the correction.
function reveal(target, { focus, flash = true } = {}) {
  const token = ++revealing;
  requestAnimationFrame(() => {
    const section = typeof target === 'string' ? $(target) : target;
    if (!section || token !== revealing) return;
    if (focus) (typeof focus === 'string' ? $(focus) : focus)?.focus({ preventScroll: true });
    const far = Math.abs(topOf(section) - scroller.scrollTop) > 2, smooth = far && !calm.matches;
    scroller.scrollTo({ top: topOf(section), behavior: smooth ? 'smooth' : 'instant' });
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      if (token !== revealing || !section.isConnected) return;
      if (Math.abs(topOf(section) - scroller.scrollTop) > 2) scroller.scrollTo({ top: topOf(section), behavior: 'instant' });
      if (flash) {
        section.classList.remove('flash');
        void section.offsetWidth;
        section.classList.add('flash');
        setTimeout(() => section.classList.remove('flash'), 1800);
      }
    };
    if (smooth) {
      scroller.addEventListener('scrollend', finish, { once: true });
      setTimeout(finish, 1100);
    } else finish();
  });
}
for (const type of ['wheel', 'touchmove', 'pointerdown']) scroller.addEventListener(type, () => { revealing++; }, { passive: true });
// The sidebar and pop-ups sit outside the scroll area, so pass the wheel on when they have nothing to scroll.
$('#side').addEventListener('wheel', e => {
  const side = $('#side');
  if (side.scrollHeight <= side.clientHeight + 1 && !e.ctrlKey) scroller.scrollBy({ top: e.deltaMode === 1 ? e.deltaY * 32 : e.deltaY });
}, { passive: true });
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && document.body.classList.contains('drawer')) return drawer(false);
  if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || $('#dialog').open || document.body.classList.contains('drawer')) return;
  const at = e.target;
  if (at.closest?.('input, textarea, select, [contenteditable], [role=listbox], [role=slider], [role=grid], .pop')) return;
  if (e.key === ' ' && at.closest?.('button, a, summary, [role=button], [role=switch], [role=radio]')) return;
  const screen = scroller.clientHeight - bar.offsetHeight - 48,
    step = { PageDown: screen, PageUp: -screen, ' ': e.shiftKey ? -screen : screen, ArrowDown: 64, ArrowUp: -64, Home: -1e9, End: 1e9 }[e.key];
  if (step === undefined || (e.key.startsWith('Arrow') && at.closest?.('[role=radio], [role=gridcell]'))) return;
  // With focus inside the scroll area the browser already does this. Outside it, nothing would move.
  if (scroller.contains(at)) return;
  e.preventDefault();
  revealing++;
  scroller.scrollBy({ top: step, behavior: calm.matches || e.repeat ? 'instant' : 'smooth' });
});

/* ---------- Pop-ups ---------- */
let pop = null, popFrame;
function openPopover(anchor, node, { align = 'start', gap = 8, onClose, wide } = {}) {
  closePopover();
  node.classList.add('pop');
  if (wide) node.style.minWidth = anchor.offsetWidth + 'px';
  layer.append(node);
  pop = { anchor, node, align, gap, onClose };
  if (anchor.hasAttribute('aria-haspopup')) anchor.setAttribute('aria-expanded', 'true');
  placePopover();
  return node;
}
function placePopover() {
  if (!pop) return;
  cancelAnimationFrame(popFrame);
  const { anchor, node, align, gap } = pop, a = anchor.getBoundingClientRect();
  if (!anchor.isConnected || a.bottom < 0 || a.top > innerHeight) return closePopover();
  node.style.maxHeight = '';
  const n = node.getBoundingClientRect(), below = innerHeight - a.bottom - gap - 10, above = a.top - gap - 10,
    up = n.height > below && above > below;
  node.style.maxHeight = Math.max(140, up ? above : below) + 'px';
  const h = Math.min(n.height, up ? above : below);
  node.style.top = (up ? a.top - gap - h : a.bottom + gap) + 'px';
  node.style.left = clamp(align === 'end' ? a.right - n.width : align === 'center' ? a.left + a.width / 2 - n.width / 2 : a.left, 10, Math.max(10, innerWidth - n.width - 10)) + 'px';
}
function closePopover(refocus) {
  if (!pop) return;
  const { anchor, node, onClose } = pop;
  pop = null;
  node.remove();
  if (anchor.hasAttribute('aria-expanded')) anchor.setAttribute('aria-expanded', 'false');
  if (refocus) anchor.focus({ preventScroll: true });
  onClose?.();
}
addEventListener('resize', () => placePopover());
document.addEventListener('pointerdown', e => {
  if (pop && !pop.node.contains(e.target) && !pop.anchor.contains(e.target)) closePopover();
}, true);
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && pop) {
    e.preventDefault();
    closePopover(true);
  }
});
addEventListener('blur', () => { if (pop && !document.hasFocus()) closePopover(); });

/* ---------- Select menu ---------- */
let menuCount = 0;
// options: [{ value, text, note, tag }] or plain strings. Works with mouse, arrow keys, Home/End and typing.
function menu(host, { label, options, value, onChange, hideLabel }) {
  const id = 'menu-' + ++menuCount, list = options.map(o => typeof o === 'string' ? { value: o, text: o } : o);
  host.classList.add('field');
  host.innerHTML = '<span class="field-label' + (hideLabel ? ' sr' : '') + '" id="' + id + '-l">' + esc(label) + '</span><button type="button" class="select" id="' + id + '" aria-haspopup="listbox" aria-expanded="false" aria-labelledby="' + id + '-l ' + id + '"><span class="select-text"></span>' + icon('chevron') + '</button>';
  const button = $('.select', host), text = $('.select-text', host);
  const paint = other => { text.textContent = list.find(o => o.value === value)?.text ?? other ?? '—'; };
  function open() {
    const box = el('<ul role="listbox" tabindex="-1" class="listbox" aria-labelledby="' + id + '-l"></ul>');
    list.forEach((o, i) => {
      const item = el('<li role="option" id="' + id + '-' + i + '"><span class="opt-text"></span>' + icon('check') + '</li>');
      $('.opt-text', item).textContent = o.text;
      if (o.tag) $('.opt-text', item).after(el('<em class="opt-tag">' + esc(o.tag) + '</em>'));
      if (o.note) $('.opt-text', item).append(el('<small>' + esc(o.note) + '</small>'));
      item.setAttribute('aria-selected', String(o.value === value));
      item.onpointermove = () => mark(i, false);
      item.onclick = () => pick(i);
      box.append(item);
    });
    let at = Math.max(0, list.findIndex(o => o.value === value)), typed = '', typedAt = 0;
    const mark = (i, scroll = true) => {
      at = clamp(i, 0, list.length - 1);
      [...box.children].forEach((c, j) => c.classList.toggle('at', j === at));
      box.setAttribute('aria-activedescendant', id + '-' + at);
      if (scroll) box.children[at].scrollIntoView({ block: 'nearest' });
    };
    const pick = i => {
      const changed = list[i].value !== value;
      value = list[i].value;
      paint();
      closePopover(true);
      if (changed) onChange(value);
    };
    box.onkeydown = e => {
      const move = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: list.length - 1, PageDown: at + 6, PageUp: at - 6 }[e.key];
      if (move !== undefined) { e.preventDefault(); mark(move); }
      else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(at); }
      else if (e.key === 'Tab') closePopover(true);
      else if (e.key.length === 1) {
        typed = e.timeStamp - typedAt > 700 ? e.key : typed + e.key;
        typedAt = e.timeStamp;
        const hit = list.findIndex(o => o.text.toLowerCase().startsWith(typed.toLowerCase()));
        if (hit >= 0) mark(hit);
      }
    };
    openPopover(button, box, { wide: true, align: host.dataset.align });
    box.focus({ preventScroll: true });
    mark(at);
  }
  button.onclick = () => pop?.anchor === button ? closePopover(true) : open();
  button.onkeydown = e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); open(); }
  };
  paint();
  return { get value() { return value; }, set(v, other) { value = v; paint(other); }, button };
}

/* ---------- Segmented control and switch ---------- */
function segmented(host, { label, options, value, onChange, showLabel }) {
  const list = options.map(o => typeof o === 'string' ? { value: o, text: o } : o);
  host.classList.add('field');
  host.innerHTML = '<span class="field-label' + (showLabel ? '' : ' sr') + '">' + esc(label) + '</span><div class="seg" role="radiogroup" aria-label="' + esc(label) + '">' + list.map(o => '<button type="button" role="radio"' + (o.title ? ' data-hint="' + esc(o.title) + '"' : '') + '>' + esc(o.text) + '</button>').join('') + '</div>';
  const buttons = $$('[role=radio]', host);
  const paint = () => buttons.forEach((b, i) => {
    const on = list[i].value === value;
    b.setAttribute('aria-checked', String(on));
    b.tabIndex = on ? 0 : -1;
  });
  const pick = (i, focus) => {
    if (focus) buttons[i].focus();
    if (list[i].value === value) return;
    value = list[i].value;
    paint();
    onChange(value);
  };
  buttons.forEach((b, i) => {
    b.onclick = () => pick(i);
    b.onkeydown = e => {
      const to = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1 }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      pick((to + list.length) % list.length, true);
    };
  });
  paint();
  return { get value() { return value; }, set(v) { value = v; paint(); } };
}
function toggle(host, { label, value, onChange }) {
  host.classList.add('field');
  host.innerHTML = '<button type="button" role="switch" class="switch"><i></i><span>' + esc(label) + '</span></button>';
  const b = $('button', host), paint = () => b.setAttribute('aria-checked', String(value));
  b.onclick = () => { value = !value; paint(); onChange(value); };
  paint();
  return { set(v) { value = v; paint(); }, button: b };
}

/* ---------- Hints for icon buttons ---------- */
let hintNode, hintTimer;
function hideHint() {
  clearTimeout(hintTimer);
  hintNode?.remove();
  hintNode = null;
}
function showHint(target) {
  hideHint();
  // Sidebar labels are already visible unless it is collapsed.
  if (target.classList.contains('nav-item') && !document.body.classList.contains('slim')) return;
  hintNode = el('<div class="hint" role="tooltip"></div>');
  hintNode.textContent = target.dataset.hint;
  layer.append(hintNode);
  const a = target.getBoundingClientRect(), n = hintNode.getBoundingClientRect(), beside = target.closest('.side');
  const top = beside ? a.top + a.height / 2 - n.height / 2 : a.bottom + n.height + 14 > innerHeight ? a.top - n.height - 7 : a.bottom + 7;
  hintNode.style.top = top + 'px';
  hintNode.style.left = (beside ? a.right + 10 : clamp(a.left + a.width / 2 - n.width / 2, 8, innerWidth - n.width - 8)) + 'px';
}
document.addEventListener('pointerover', e => {
  const t = e.target.closest?.('[data-hint]');
  if (!t || e.pointerType === 'touch') return;
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => t.isConnected && showHint(t), 350);
});
document.addEventListener('pointerout', e => { if (e.target.closest?.('[data-hint]')) hideHint(); });
document.addEventListener('pointerdown', hideHint, true);
document.addEventListener('focusin', e => { if (e.target.matches?.('[data-hint]:focus-visible')) showHint(e.target); });
document.addEventListener('focusout', hideHint);

/* ---------- Plain-language definitions ---------- */
const GLOSSARY = {
  mae: ['Mean absolute error (MAE)', () => 'The average size of an hourly miss, in kWh. If a model says 40 and the meter reads 45, that hour’s error is 5. Lower is better.'],
  rmse: ['Root mean squared error (RMSE)', () => 'Like MAE, but large misses count much more. A few very bad hours raise RMSE a lot while MAE barely moves.'],
  peakmae: ['Peak size error', () => 'The gap between a day’s highest forecast and its highest measured load, averaged over test days with all 24 hours measured.'],
  timing: ['Peak timing error', () => 'How many hours separate the predicted busiest hour from the measured one, averaged over test days with all 24 hours measured.'],
  kw: ['kW and kWh', () => 'kW is how fast energy flows. kWh is how much was delivered. Charging at 6 kW for 2 hours delivers 12 kWh. In hourly data, an average of 50 kW over one hour is 50 kWh.'],
  interval: ['Prediction interval', () => 'A range that should contain the measured value most of the time. An 80% interval should catch about 8 hours in 10. For ' + shortModel(winner()) + ' it caught ' + pct(scoreOf(winner()).coverage80) + ' of test hours.'],
  season: ['Seasonal cycle', () => 'A pattern that comes back after a fixed time. Charging has two: one repeats every 24 hours and one every 168 hours, which is a week.'],
  guided: ['Forecast-guided charging', () => 'Each hour, a scheduler looks at the connected cars, the arrivals it expects, prices and the site limit. It then decides how much energy each car gets in the next hour.'],
  immediate: ['Immediate charging', () => 'The baseline. Every car charges as soon as it connects, as fast as its port and the site limit allow.'],
  naive: ['Weekly naïve', () => 'The simplest sensible forecast: repeat what happened at the same hour last week. A useful model has to beat it.'],
  holdout: ['Held-out test', () => 'November and December were kept aside. No model was fitted, chosen or tuned on them, so these scores describe unseen hours.'],
  limit: ['Site limit', () => 'The most power the whole garage may draw, averaged over an hour. 60 kW is an assumption of this study, not the garage’s real contract.'],
  fulfilment: ['Request fulfilment', () => 'Energy delivered as a share of what the driver asked for. It is not the battery’s state of charge, which the data does not record.'],
  origin: ['Forecast issued', () => 'The moment the forecast is made: midnight, local time. Only measurements from before this line are used.'],
  coverage: ['Coverage', () => 'The share of hours with a usable measurement. Missing hours stay missing. They are never counted as zero.'],
  tariff: ['Time-of-use price', () => 'An assumed electricity price that depends on the hour: $0.37 per kWh from 4 PM to 9 PM and $0.13 at other times.'],
  acf: ['Autocorrelation', () => 'How closely the series follows an earlier copy of itself. 1 means a perfect match and 0 means no linear relation.'],
  pacf: ['Partial autocorrelation', () => 'The correlation left at one lag after the shorter lags have been accounted for.'],
  residual: ['Residual', () => 'What is left after the known patterns are removed: measured value minus what the pattern or model explains.'],
  fourier: ['Fourier terms', () => 'Sine and cosine waves of fixed length. Adding a few of them together can draw a smooth daily or weekly shape.'],
  mstl: ['MSTL decomposition', () => 'A method that splits a series into a slow trend, several repeating cycles and a remainder. Added together, the parts give the original series.'],
  validation: ['Validation-selected', () => 'The model was chosen because it had the lowest error in September and October. The November–December scores were only read afterwards.']
};
const term = (key, text) => '<button type="button" class="term" data-term="' + key + '" aria-haspopup="dialog" aria-expanded="false">' + text + '</button>';
let termTimer;
function openTerm(anchor) {
  const [title, body] = GLOSSARY[anchor.dataset.term], node = el('<div class="explain" role="dialog"><strong></strong><p></p></div>');
  $('strong', node).textContent = title;
  $('p', node).textContent = body();
  node.setAttribute('aria-label', title);
  openPopover(anchor, node, { align: 'center' });
}
document.addEventListener('click', e => {
  const t = e.target.closest?.('[data-term]');
  if (t) {
    e.preventDefault();
    if (pop?.anchor === t && !t.dataset.hovered) closePopover();
    else openTerm(t);
    delete t.dataset.hovered;
  }
});
document.addEventListener('pointerover', e => {
  if (e.pointerType === 'touch') return;
  const t = e.target.closest?.('[data-term]');
  if (t && pop?.anchor !== t) {
    clearTimeout(termTimer);
    termTimer = setTimeout(() => { if (t.isConnected && !pop) { openTerm(t); t.dataset.hovered = '1'; } }, 280);
  }
});
document.addEventListener('pointerout', e => {
  const t = e.target.closest?.('[data-term]');
  if (!t) return;
  clearTimeout(termTimer);
  if (t.dataset.hovered && pop?.anchor === t) {
    delete t.dataset.hovered;
    closePopover();
  }
});

/* ---------- Shared header tools ---------- */
function buildBar() {
  $('#bar-tools').innerHTML = '<button type="button" class="chip site" id="site" aria-haspopup="dialog" aria-expanded="false">' + icon('pin') + '<span>Caltech Garage 01</span></button><button type="button" class="chip status" id="status" aria-haspopup="dialog" aria-expanded="false"></button><i class="bar-rule" aria-hidden="true"></i><div class="date"><button type="button" class="icon-btn" id="day-prev" aria-label="Previous day" data-hint="Previous day">' + icon('prev') + '</button><button type="button" class="date-btn" id="date" aria-haspopup="dialog" aria-expanded="false" aria-label="Replay date">' + icon('calendar') + '<span id="date-text"></span>' + icon('chevron') + '</button><button type="button" class="icon-btn" id="day-next" aria-label="Next day" data-hint="Next day">' + icon('next') + '</button></div>';
  const facts = (anchor, title, body, rows) => {
    if (pop?.anchor === anchor) return closePopover(true);
    const node = el('<div class="explain facts" role="dialog"><strong></strong><p></p><dl></dl></div>');
    $('strong', node).textContent = title;
    $('p', node).textContent = body;
    node.setAttribute('aria-label', title);
    $('dl', node).innerHTML = rows.map(([k, v]) => '<div><dt>' + esc(k) + '</dt><dd>' + esc(v) + '</dd></div>').join('');
    openPopover(anchor, node, { align: 'end' });
  };
  $('#site').onclick = e => facts(e.currentTarget, 'Caltech Garage 01', 'A workplace garage in Pasadena, California. Its chargers report measured energy to the public ACN-Data archive.', [
    ['Mapped stations', S.quality.stations], ['Sessions in 2019', fmt(S.quality.traces_overlapping, 0)], ['Time zone', 'Pacific, with daylight saving'], ['Assumed site limit', D.capacity + ' kW']
  ]);
  $('#status').onclick = e => {
    const seen = historyBefore(H, D.start, 48).filter(p => p.y !== null).length;
    facts(e.currentTarget, 'Historical replay', Pages[ui.page].status.note, [
      ['Forecast issued', fullDate(D.date) + ', 12 AM'], ['Horizon', 'Next 24 hours'], ['History available', seen + ' of 48 hours'], ['Scenario', D.default ? 'Study default' : 'Custom settings']
    ]);
  };
  $('#date').onclick = () => pop?.anchor === $('#date') ? closePopover(true) : openCalendar();
  $('#day-prev').onclick = () => stepDay(-1);
  $('#day-next').onclick = () => stepDay(1);
  paintDate();
}
const currentDate = () => pending?.date ?? D.date;
function paintDate() {
  const at = S.dates.indexOf(currentDate());
  $('#date-text').textContent = fullDate(currentDate());
  $('#day-prev').disabled = at <= 0;
  $('#day-next').disabled = at >= S.dates.length - 1;
}
function stepDay(n) {
  const date = S.dates[S.dates.indexOf(currentDate()) + n];
  if (date) setDate(date);
}
function setDate(date) {
  request({ date }, 'Loading ' + shortDate(date));
  paintDate();
}
// Calendar for the replay days. Cell shade shows how much energy was measured that day.
function openCalendar() {
  const totals = new Map(S.periods['All months'].Daily.map(r => [r.label, r])), most = Math.max(...S.dates.map(d => totals.get(d)?.energy ?? 0));
  let month = currentDate().slice(0, 7);
  const months = [...new Set(S.dates.map(d => d.slice(0, 7)))], node = el('<div class="calendar" role="dialog" aria-label="Choose a replay day"></div>');
  const draw = focusDate => {
    const first = month + '-01', lead = weekdayOf(first), days = Math.round((midnight(addMonths(month, 1) + '-01') - midnight(first)) / 24 / HOUR), at = months.indexOf(month);
    node.innerHTML = '<div class="cal-head"><button type="button" class="icon-btn" aria-label="Previous month"' + (at ? '' : ' disabled') + '>' + icon('prev') + '</button><strong>' + monthName(month, true) + '</strong><button type="button" class="icon-btn" aria-label="Next month"' + (at < months.length - 1 ? '' : ' disabled') + '>' + icon('next') + '</button></div><div class="cal-grid" role="grid">' + DAYS.map(d => '<span class="cal-dow">' + d[0] + '</span>').join('') + '<i></i>'.repeat(lead) + range(days).map(i => {
      const date = month + '-' + String(i + 1).padStart(2, '0'), t = totals.get(date), open = S.dates.includes(date);
      const words = weekdayDate(date) + ', ' + (t?.valid ? fmt(t.energy, 0) + ' kWh measured' + (t.valid < t.expected ? ' in ' + t.valid + ' of ' + t.expected + ' hours' : '') : 'no measurements');
      return '<button type="button" role="gridcell" data-date="' + date + '"' + (open ? '' : ' disabled') + ' tabindex="' + (date === focusDate ? 0 : -1) + '" aria-selected="' + (date === currentDate()) + '" aria-label="' + words + '" title="' + words + '" style="--heat:' + (t?.energy ? .12 + .88 * t.energy / most : 0).toFixed(2) + '"' + (t && t.valid < t.expected ? ' class="gappy"' : '') + '><b>' + (i + 1) + '</b></button>';
    }).join('') + '</div><p class="cal-key"><span class="cal-scale"></span>Darker = more energy measured <span class="cal-gap"></span>Hours missing</p>';
    const [back, ahead] = $$('.cal-head .icon-btn', node);
    back.onclick = () => { month = months[at - 1]; draw(month + '-01'); };
    ahead.onclick = () => { month = months[at + 1]; draw(month + '-01'); };
  };
  draw(currentDate());
  node.onclick = e => {
    const cell = e.target.closest('[data-date]');
    if (cell) { closePopover(true); setDate(cell.dataset.date); }
  };
  node.onkeydown = e => {
    const cell = e.target.closest('[data-date]'), step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (!cell || !step) return;
    e.preventDefault();
    const to = addDays(cell.dataset.date, step);
    if (!S.dates.includes(to)) return;
    if (to.slice(0, 7) !== month) month = to.slice(0, 7);
    draw(to);
    $('[data-date="' + to + '"]', node).focus();
  };
  openPopover($('#date'), node, { align: 'end' });
  $('[data-date][tabindex="0"]', node)?.focus({ preventScroll: true });
}

/* ---------- Dialog with the numbers behind a chart ---------- */
const dialog = $('#dialog');
function openDialog(title, note, content) {
  closePopover();
  dialog.innerHTML = '<header><div><h2 id="dialog-title"></h2><p></p></div><button type="button" class="icon-btn" aria-label="Close">' + icon('close') + '</button></header><div class="dialog-body"></div>';
  $('h2', dialog).textContent = title;
  $('p', dialog).textContent = note ?? '';
  $('.dialog-body', dialog).append(content);
  $('.icon-btn', dialog).onclick = () => dialog.close();
  document.body.classList.add('locked');
  dialog.showModal();
}
dialog.addEventListener('close', () => {
  document.body.classList.remove('locked');
  dialog.replaceChildren();
});
dialog.addEventListener('click', e => {
  const r = dialog.getBoundingClientRect();
  if (e.target === dialog && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) dialog.close();
});
const tableHTML = (heads, rows, cls = '') => '<div class="table-wrap ' + cls + '" tabindex="0"><table><thead><tr>' + heads.map(h => '<th scope="col">' + esc(h) + '</th>').join('') + '</tr></thead><tbody>' + rows.map(r => '<tr>' + r.map((c, i) => i ? '<td>' + esc(c) + '</td>' : '<th scope="row">' + esc(c) + '</th>').join('') + '</tr>').join('') + '</tbody></table></div>';
function openTable({ title, note, heads, rows, file }) {
  const box = el('<div><div class="dialog-tools"><span>' + plural(rows.length, 'row') + '</span><button type="button" class="btn small">' + icon('download') + 'Download CSV</button></div>' + tableHTML(heads, rows) + '</div>');
  $('.btn', box).onclick = () => {
    const cell = v => /[",\n]/.test(v) ? '"' + String(v).replace(/"/g, '""') + '"' : v,
      url = URL.createObjectURL(new Blob(['﻿' + [heads, ...rows].map(r => r.map(cell).join(',')).join('\n')], { type: 'text/csv' })),
      a = document.createElement('a');
    a.href = url;
    a.download = (file ?? 'chargewise') + '.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };
  openDialog(title, note, box);
}

/* ---------- Chart tooltip ---------- */
function showTip(x, y, { title, rows = [], note }) {
  tipBox.replaceChildren();
  const add = (cls, text) => {
    const n = document.createElement('div');
    n.className = cls;
    n.textContent = text;
    tipBox.append(n);
    return n;
  };
  if (title) add('tip-title', title);
  for (const r of rows) {
    const line = add('tip-row', ''), key = document.createElement('i'), name = document.createElement('span'), value = document.createElement('b');
    key.className = 'key ' + (r.shape ?? 'line');
    key.style.setProperty('--c', r.color ?? 'transparent');
    name.textContent = r.name;
    value.textContent = r.value;
    line.append(key, name, value);
  }
  if (note) add('tip-note', note);
  tipBox.hidden = false;
  const w = tipBox.offsetWidth, h = tipBox.offsetHeight;
  tipBox.style.transform = 'translate(' + Math.round(x + 16 + w > innerWidth - 8 ? Math.max(8, x - 16 - w) : x + 16) + 'px,' + Math.round(clamp(y - h - 14 < 8 ? y + 18 : y - h - 14, 8, innerHeight - h - 8)) + 'px)';
}
function hideTip() { tipBox.hidden = true; }
const say = text => { $('#live').textContent = text; };

/* ---------- Small shared templates ---------- */
const legend = items => '<ul class="legend">' + items.filter(Boolean).map(([shape, color, text]) => '<li><i class="key ' + shape + '" style="--c:' + color + '"></i>' + text + '</li>').join('') + '</ul>';
const panelHead = (title, sub, tools = '') => '<header class="panel-head"><div><h2>' + title + '</h2>' + (sub ? '<p>' + sub + '</p>' : '') + '</div>' + (tools ? '<div class="tools">' + tools + '</div>' : '') + '</header>';
const finding = (html, kind = '') => '<p class="finding ' + kind + '">' + html + '</p>';
const more = (title, body, id = '') => '<details class="more"' + (id ? ' id="' + id + '"' : '') + '><summary>' + icon('chevron') + '<span>' + title + '</span></summary><div class="more-body">' + body + '</div></details>';
const nextLink = (page, question) => '<button type="button" class="next-link" data-next="' + page + '"><span><small>Next question</small>' + question + '</span>' + icon('right') + '</button>';
const pageHead = (question, answer, art = '') => '<header class="page-head"><div><h1>' + question + '</h1><p class="answer">' + answer + '</p></div>' + (art ? '<div class="page-art" aria-hidden="true">' + art + '</div>' : '') + '</header>';
const COLOR = {
  observed: '#4a6273', forecast: '#00856f', amber: '#c7791a', blue: '#4a78c9', plum: '#a24b8f', ink: '#10252b', soft: '#9fb4b3', line: '#e1eae8', mint: '#d9f5ed', gap: '#fbe9cd', red: '#b5473a'
};
document.addEventListener('click', e => {
  const next = e.target.closest?.('[data-next]');
  if (next) go(next.dataset.next);
});
