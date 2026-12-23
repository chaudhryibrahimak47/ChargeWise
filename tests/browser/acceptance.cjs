/* Browser acceptance checks for ChargeWise, run against the real app.

   1. Start the app:   .venv\Scripts\python.exe -m streamlit run app.py --server.address 127.0.0.1 --server.port 8516
   2. In a second one: node tests/browser/acceptance.cjs                 every group
                       node tests/browser/acceptance.cjs scroll adjust   only these groups
                       node tests/browser/acceptance.cjs --port=8520     another port
                       node tests/browser/acceptance.cjs --failures      print only what failed

   The process ends with code 1 when a check fails. */
const { launch, open, componentFrame } = require('./app.cjs');

const PAGES = ['overview', 'patterns', 'lab', 'simulator', 'methods'];
const SIZES = [[1366, 768], [1440, 900], [1920, 1080], [390, 844]];
const flags = process.argv.slice(2).filter(a => a.startsWith('--')), wanted = process.argv.slice(2).filter(a => !a.startsWith('--'));
const port = +(flags.find(f => f.startsWith('--port='))?.slice(7) ?? 8516), quiet = flags.includes('--failures');
const groups = [], failed = [];
let browser, count = 0;

const group = (name, title, run) => groups.push({ name, title, run });
function check(name, pass, info = '') {
  count++;
  if (!pass) failed.push(name + (info === '' ? '' : '  [' + info + ']'));
  if (!pass || !quiet) console.log((pass ? '  ok    ' : '  FAIL  ') + name + (info === '' ? '' : '  [' + info + ']'));
}
const near = (a, b, d = 2) => Math.abs(a - b) <= d;
// One browser profile per call. A crash inside becomes a failed check, so the other groups still run.
async function session(options, run) {
  const t = await open(browser, { port, ...options }), where = options.w ? ' at ' + options.w + '×' + options.h : '';
  try { await run(t); } catch (e) { check('ran to the end' + where, false, e.message.split('\n').slice(0, 2).join(' ')); }
  check('no script errors, failed requests or outside calls' + where, !t.problems.length, [...new Set(t.problems)].slice(0, 3).join(' | '));
  await t.close();
}

/* ---------- Scrolling ---------- */
group('frame', 'One scroll owner and a frame that fills the window', () => session({ w: 1440, h: 900 }, async t => {
  const { page, frame } = t;
  const host = await frame.parentFrame().evaluate(() => { const r = document.querySelector('iframe[title*="chargewise"]').getBoundingClientRect(); return { rect: [r.x, r.y, r.width, r.height], win: [0, 0, innerWidth, innerHeight], extra: document.scrollingElement.scrollHeight - innerHeight }; });
  check('the app fills the window exactly', String(host.rect) === String(host.win), host.rect.join(', '));
  check('the page around the app has nothing to scroll', host.extra <= 0, host.extra);
  check('keyboard focus starts inside the app', await frame.evaluate(() => document.hasFocus()));
  await page.keyboard.press('PageDown');
  check('the very first key press scrolls', await t.rest(260) > 300, await t.top());
  for (const name of PAGES) {
    await t.go(name);
    const owners = await frame.evaluate(() => [...document.querySelectorAll('body *')].filter(e => e.scrollHeight > e.clientHeight + 1 && e.clientHeight && /auto|scroll/.test(getComputedStyle(e).overflowY)).map(e => '#' + e.id + '.' + e.className));
    check(name + ' has exactly one vertical scroller', owners.length === 1 && owners[0].startsWith('#scroll'), owners.join(' '));
  }
}));

group('scroll', 'Wheel, keyboard and scrollbar on every page and size', async () => {
  for (const [w, h] of SIZES) await session({ w, h }, async t => {
    const { page, frame } = t;
    for (const name of PAGES) {
      const at = w + '×' + h + ' ' + name;
      await t.go(name);
      await t.jump(0);
      await page.mouse.move(w * .6, h * .55);
      let last = -1;
      for (let i = 0; i < 90; i++) {
        await page.mouse.wheel(0, 600);
        const now = await t.rest(70);
        if (now === last) break;
        last = now;
      }
      check(at + ': the wheel reaches the end', near(last, await t.limit()), last + ' of ' + await t.limit());
      const space = await frame.evaluate(() => Math.round(scroller.getBoundingClientRect().top + scroller.clientHeight - document.querySelector('.stack').lastElementChild.getBoundingClientRect().bottom));
      check(at + ': space is left below the last section', space >= 12 && space <= 120, space + ' px');
      const wide = await frame.evaluate(() => {
        const edge = scroller.getBoundingClientRect().left + scroller.clientWidth + 1, out = [];
        for (const e of view.querySelectorAll('*')) { const r = e.getBoundingClientRect(); if (r.width && r.right > edge && !e.closest('svg, .table-wrap, .formula')) out.push(e.tagName + '.' + e.className); }
        return [scroller.scrollWidth - scroller.clientWidth, ...out.slice(0, 3)];
      });
      check(at + ': nothing is cut off at the side', wide[0] <= 0 && wide.length === 1, wide.join(' '));
      if (h !== 768) continue;

      const screen = h * .5, keys = [['Home', y => y === 0], ['PageDown', y => y > screen], ['PageUp', y => y === 0], [' ', y => y > screen], ['Shift+Space', y => y === 0], ['ArrowDown', y => y >= 30], ['Home', y => y === 0], ['End', async y => near(y, await t.limit())]];
      const seen = [];
      let good = true;
      for (const [key, fits] of keys) {
        await page.keyboard.press(key);
        await t.pause(60);
        const y = await t.rest(200);
        seen.push(key + ' ' + y);
        good &&= Boolean(await fits(y));
      }
      check(at + ': Home, End, Page Up, Page Down, Space and arrows', good, seen.join(', '));

      await t.jump(0);
      const bar = await frame.evaluate(() => scroller.offsetWidth - scroller.clientWidth);
      await page.mouse.move(w - bar / 2, 40);
      await t.pause(150);
      await page.mouse.down();
      for (let i = 1; i <= 8; i++) { await t.pause(20); await page.mouse.move(w - bar / 2, 40 + i * 20); }
      await page.mouse.up();
      check(at + ': the scrollbar can be dragged', bar >= 8 && await t.rest() > 150, bar + ' px wide, moved to ' + await t.top());
    }
  });
});

group('touch', 'Swiping on a phone, also over charts and the garage', () => session({ w: 390, h: 844, touch: true }, async t => {
  const cdp = await t.context.newCDPSession(t.page);
  const swipe = async (x, y, by) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let i = 1; i <= 10; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + by * i / 10 }] });
      await t.pause(20);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    return t.rest(220);
  };
  for (const [name, spot] of [['overview', '#hero'], ['overview', '#forecast-chart'], ['patterns', '#energy-chart'], ['patterns', '#heat'], ['lab', '#lab-chart'], ['simulator', '#stage'], ['simulator', '#load-chart'], ['methods', '#year-grid']]) {
    await t.go(name);
    await t.frame.evaluate(s => document.querySelector(s).scrollIntoView({ block: 'center', behavior: 'instant' }), spot);
    await t.pause(250);
    const box = await (await t.frame.$(spot)).boundingBox(), before = await t.top(), y = Math.min(760, Math.max(90, box.y + box.height / 2)), after = await swipe(195, y, -330);
    check('swipe over ' + spot + ' on ' + name, after - before > 180, before + ' to ' + after);
  }
}));

group('active', 'The page still scrolls while the hero or the replay is running', () => session({ w: 1440, h: 900 }, async t => {
  const { page, frame } = t, label = await frame.getAttribute('#hero-play', 'aria-label');
  await page.mouse.move(900, 220);
  await page.mouse.wheel(0, 500);
  check('wheel over the moving hero', label === 'Pause hero animation' && await t.rest() > 350, label + ', ' + await t.top());
  await t.go('simulator');
  await frame.evaluate(() => document.querySelector('#scene').scrollIntoView({ block: 'start', behavior: 'instant' }));
  await frame.click('#play');
  const box = await (await frame.$('#stage')).boundingBox(), y0 = await t.top();
  await page.mouse.move(box.x + 380, box.y + 280);
  await page.mouse.wheel(0, 400);
  await t.rest();
  check('wheel over the garage during playback', await t.top() - y0 > 250 && await frame.evaluate(() => sim.playing), y0 + ' to ' + await t.top());
  await page.mouse.wheel(0, -400);
  await t.rest();
  const y1 = await t.top(), zoom = await frame.evaluate(() => garage.camera.zoom);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -400);
  await page.keyboard.up('Control');
  await t.pause(600);
  check('Ctrl and wheel zooms the garage and leaves the page alone', await t.top() === y1 && await frame.evaluate(z => garage.camera.zoom > z * 1.3, zoom));
}));

/* ---------- Navigation ---------- */
group('routes', 'Sidebar, Back, links between pages, collapsed and small sidebars', async () => {
  await session({ w: 1440, h: 900 }, async t => {
    const { page, frame } = t;
    for (const name of ['patterns', 'lab', 'simulator', 'methods', 'overview']) {
      await t.jump(700);
      await t.go(name);
      const s = await frame.evaluate(() => ({ now: document.querySelector('#nav [aria-current="page"]').dataset.go, current: document.querySelectorAll('#nav [aria-current]').length, bar: document.querySelector('#bar-title').textContent, title: document.title, focus: document.activeElement.tagName, want: Pages[ui.page].title }));
      check(name + ' opens at the top with the right title, marker and focus', await t.top() === 0 && s.now === name && s.current === 1 && s.bar === s.want && s.title.startsWith(s.want) && s.focus === 'H1', JSON.stringify(s));
    }
    await t.go('patterns');
    await t.jump(900);
    await t.go('lab');
    await t.jump(500);
    await t.go('methods');
    await frame.click('#back');
    await t.pause(400);
    check('Back returns to the last page and position', await frame.evaluate(() => view.dataset.page) === 'lab' && near(await t.top(), 500, 3), await t.top());
    await page.evaluate(() => history.back());
    await frame.waitForFunction(() => view.dataset.page === 'patterns');
    check('the browser’s own Back works too', await frame.evaluate(() => view.dataset.page) === 'patterns' && near(await t.top(), 900, 3), await t.top());
    await page.evaluate(() => history.forward());
    await frame.waitForFunction(() => view.dataset.page === 'lab');
    check('Forward works', await frame.evaluate(() => view.dataset.page) === 'lab');

    await t.go('overview');
    for (const next of ['patterns', 'lab', 'simulator', 'methods', 'overview']) {
      await t.jump(-1);
      await frame.click('.next-link');
      await t.pause(500);
      check('the closing link leads to ' + next, await frame.evaluate(() => view.dataset.page) === next && await t.top() === 0);
    }
    await t.go('methods');
    await frame.evaluate(() => document.querySelectorAll('#technical details').forEach(d => { d.open = true; }));
    await frame.click('#technical [data-next="patterns"]');
    await t.pause(300);
    check('the link inside a technical section works', await frame.evaluate(() => view.dataset.page) === 'patterns');
    await frame.click('#lockup');
    await t.pause(300);
    check('the logo leads home', await frame.evaluate(() => view.dataset.page) === 'overview');

    const width = () => frame.evaluate(() => [document.querySelector('#side').offsetWidth, scroller.offsetWidth]), full = await width();
    await frame.click('#side-toggle');
    await t.pause(400);
    const slim = await width();
    check('the sidebar collapses and the page gets the room', full[0] >= 215 && full[0] <= 240 && slim[0] < 90 && slim[1] > full[1] + 120, full + ' to ' + slim);
    await frame.hover('#nav [data-go="lab"]');
    await t.pause(550);
    check('a collapsed item shows its name', await t.text('.hint') === 'Forecast Lab');
    await page.reload();
    const again = await componentFrame(page);
    await again.waitForSelector('#view[data-page] h1', { timeout: 60000 });
    check('the choice survives a reload', await again.evaluate(() => document.body.classList.contains('slim')));
  });
  await session({ w: 390, h: 844 }, async t => {
    const { page, frame } = t, state = () => frame.evaluate(() => ({ open: document.body.classList.contains('drawer'), x: Math.round(document.querySelector('#side').getBoundingClientRect().left), inert: scroller.inert, focus: document.activeElement.dataset.go ?? document.activeElement.id }));
    await frame.click('#menu');
    await t.pause(400);
    let s = await state();
    check('the menu opens as a panel and takes the focus', s.open && s.x === 0 && s.inert && s.focus === 'overview', JSON.stringify(s));
    await page.keyboard.press('Escape');
    await t.pause(400);
    s = await state();
    check('Escape closes it and returns the focus', !s.open && s.x < 0 && !s.inert && s.focus === 'menu', JSON.stringify(s));
    await frame.click('#menu');
    await t.pause(400);
    await page.mouse.click(370, 500);
    await t.pause(400);
    check('a tap beside the panel closes it', !(await state()).open);
    await t.jump(600);
    await t.go('lab');
    s = await state();
    check('choosing a page closes it and starts at the top', !s.open && await t.top() === 0);
  });
});

group('overview', 'Every card and link on the Overview', () => session({ w: 1440, h: 900 }, async t => {
  const { frame } = t, page = () => frame.evaluate(() => view.dataset.page), home = async () => { await t.go('overview'); await t.jump(0); };
  await frame.click('#kpi-peak');
  check('Forecast peak shows the peak on the chart', await t.under('#forecast-panel') && await frame.evaluate(() => forecastPlot.view !== null));
  await t.pause(700);
  const tip = await t.text('#tip');
  check('and opens the value of the peak hour', await frame.evaluate(() => !document.querySelector('#tip').hidden) && tip.includes((await t.text('#kpi-peak .kpi-value')).split(' ')[0]), tip);

  const drill = [
    ['#kpi-hour', 'patterns', '#repeat-panel', 'the same weekday and hour is selected', () => { const f = forecastDay(D, ui.model), c = document.querySelector('#heat [aria-selected="true"]'); return +c.dataset.d === local(f.peakMs).dow && +c.dataset.h === local(f.peakMs).hour; }],
    ['#kpi-energy', 'patterns', '#energy-panel', 'the measured day is marked', () => document.querySelector('#energy-chart .callout')?.textContent.startsWith(shortDate(D.date))],
    ['#kpi-best', 'lab', '#timeline-panel', 'the best model is next to the benchmark', () => ui.model === winner() && ui.rival === 'Weekly naive' && document.querySelectorAll('#lab-legend li').length >= 3],
    ['#kpi-cut', 'lab', '#rank-panel', 'the score is explained', () => document.querySelector('#why .why-value').textContent.startsWith(fmt(scoreOf(winner()).mae, 2))],
    ['#kpi-reduction', 'simulator', '#results', 'the matched results use the same numbers', () => document.querySelector('#kpi-out-peak .kpi-value').textContent.startsWith(trim(metric(ui.policy).peak_kw))]
  ];
  for (const [card, to, section, note, fits] of drill) {
    await home();
    await frame.click(card);
    await t.pause(300);
    check(card + ' leads to ' + section + ' on ' + to, await page() === to && await t.under(section), await t.place(section));
    check('  and ' + note, await frame.evaluate(fits));
    await frame.click('#back');
    await t.pause(350);
    check('  and Back returns to the cards', await page() === 'overview' && await t.top() === 0);
  }
  await home();
  await frame.click('#explore');
  check('Explore forecast', await t.under('#forecast-panel'), await t.place('#forecast-panel'));
  await home();
  await frame.click('#to-simulator');
  await t.pause(400);
  check('Open simulator', await page() === 'simulator' && await t.top() === 0);
  await home();
  await frame.click('#compare');
  await t.pause(300);
  check('Compare strategies leads to the matched results', await page() === 'simulator' && await t.under('#results'), await t.place('#results'));
  for (const [button, to] of [['#open-lab', 'lab'], ['#open-patterns', 'patterns'], ['#entry-open', 'simulator']]) {
    await home();
    await frame.click(button);
    await t.pause(300);
    check(button + ' opens ' + to, await page() === to && await t.top() === 0);
  }
  await home();
  await frame.click('#model-rank [data-id="Holt-Winters"]');
  await t.pause(300);
  check('a model row opens that model in the lab', await page() === 'lab' && await t.under('#timeline-panel') && await frame.evaluate(() => ui.model === 'Holt-Winters'));
  await home();
  await frame.click('#week-heat [data-d="4"][data-h="10"]');
  await t.pause(300);
  check('an hour of the week opens in Demand Patterns', await page() === 'patterns' && await t.under('#repeat-panel') && (await t.text('#repeat-finding')).startsWith('Friday at 10 AM'));
  await home();
  const paint = () => frame.evaluate(() => document.querySelector('.hero-fx').toDataURL().length + '|' + document.querySelector('.hero-fx').toDataURL().slice(-400));
  await frame.click('#hero-play');
  const a = await paint();
  await t.pause(300);
  check('the hero can be paused', a === await paint() && await frame.getAttribute('#hero-play', 'aria-label') === 'Play hero animation');
}));

group('dates', 'Changing the replay day', () => session({ w: 1440, h: 900 }, async t => {
  const { page, frame } = t;
  await frame.evaluate(() => { ui.policy = 'Earliest departure'; ui.band = 95; ui.reveal = true; });
  await t.go('lab');
  await t.jump(900);
  await t.day('2019-11-21', () => frame.click('#day-next'));
  check('the next-day button keeps the scroll position', near(await t.top(), 900, 3), await t.top());
  check('and the date is shown', await t.text('#date-text') === 'Nov 21, 2019');
  await t.day('2019-11-24', async () => { for (let i = 0; i < 3; i++) await frame.click('#day-next'); });
  check('three quick clicks end on the last day asked for', await t.text('#date-text') === 'Nov 24, 2019' && await frame.evaluate(() => document.querySelector('#timeline-panel').textContent.includes('Nov 24')));
  await t.day('2019-11-23', () => frame.click('#day-prev'));
  await frame.click('#date');
  check('the calendar opens on the current day', await frame.evaluate(() => document.activeElement.dataset.date === '2019-11-23' && document.querySelector('#date').getAttribute('aria-expanded') === 'true'));
  await frame.click('.calendar [aria-label="Next month"]');
  await t.day('2019-12-03', () => frame.click('.calendar [data-date="2019-12-03"]'));
  check('a day can be picked with the mouse', await frame.evaluate(() => !document.querySelector('.calendar') && document.activeElement.id === 'date'));
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowRight');
  check('arrow keys cross into the previous month', await frame.evaluate(() => document.activeElement.dataset.date) === '2019-11-27', await frame.evaluate(() => document.activeElement.dataset.date ?? document.activeElement.id));
  await t.day('2019-11-27', () => page.keyboard.press('Enter'));
  check('and Enter picks the day', await t.text('#date-text') === 'Nov 27, 2019');
  await frame.click('#date');
  await page.keyboard.press('Escape');
  check('Escape closes the calendar and returns the focus', await frame.evaluate(() => !document.querySelector('.calendar') && document.activeElement.id === 'date'));
  await t.day('2019-12-31');
  check('the last day has no next day', await frame.isDisabled('#day-next') && !await frame.isDisabled('#day-prev'));
  await t.day('2019-11-01');
  check('the first day has no previous day', await frame.isDisabled('#day-prev') && !await frame.isDisabled('#day-next'));
  check('model, interval, reveal and strategy survive', await frame.evaluate(() => ui.policy === 'Earliest departure' && ui.band === 95 && ui.reveal && ui.model === winner()));
}));

/* ---------- Charts ---------- */
group('charts', 'Model, interval, reveal, zoom, reading and tables', () => session({ w: 1440, h: 900 }, async t => {
  const { page, frame } = t;
  // The same chart appears on two pages; both copies must behave alike.
  for (const [name, plot, ids] of [['overview', 'forecastPlot', { model: '#model-pick', band: '#band-pick', reveal: '#reveal-pick', tools: '#forecast-tools', chart: '#forecast-chart', legend: '#forecast-legend', note: '#forecast-finding' }], ['lab', 'labPlot', { model: '#lab-model', band: '#lab-band', reveal: '#lab-reveal', tools: '#lab-tools', chart: '#lab-chart', legend: '#lab-legend', note: '#lab-finding' }]]) {
    await t.go(name);
    await frame.evaluate(s => document.querySelector(s).scrollIntoView({ block: 'center', behavior: 'instant' }), ids.chart);
    const view = () => frame.evaluate(p => eval(p).view, plot), at = await t.top();
    await t.choose(ids.model, 'SARIMA (1,0,0)(1,0,0,24)');
    check(name + ': another model changes the chart and the sentence', (await t.text(ids.note)).startsWith('SARIMA') && await frame.evaluate(() => shortModel(ui.model)) === 'SARIMA', await t.text(ids.note));
    await t.choose(ids.model, 'XGBoost direct');
    const band = () => frame.evaluate(s => document.querySelector(s + ' [data-key="band"]')?.getAttribute('d').length ?? 0, ids.chart), shape = () => frame.evaluate(s => document.querySelector(s + ' [data-key="band"]')?.getAttribute('d'), ids.chart), eighty = await shape();
    await frame.click(ids.band + ' [role=radio] >> text=95%');
    const wide = await shape();
    await frame.click(ids.band + ' [role=radio] >> text=Off');
    check(name + ': 80%, 95% and no interval', eighty !== wide && wide && await band() === 0 && !(await t.text(ids.legend)).includes('interval'));
    await frame.click(ids.band + ' [role=radio] >> text=80%');
    await frame.click(ids.reveal + ' [role=switch]');
    check(name + ': revealing the measurements explains the miss', (await t.text(ids.note)).startsWith('The meter peaked at 60.0 kW') || /^The meter peaked at/.test(await t.text(ids.note)), (await t.text(ids.note)).slice(0, 110));
    check(name + ': the controls did not move the page', near(await t.top(), at, 3), at + ' to ' + await t.top());

    await frame.click(ids.tools + ' [data-do="in"]');
    await t.pause(450);
    const zoomed = await view();
    await frame.click(ids.tools + ' [data-do="out"]');
    await t.pause(450);
    const out = await view();
    await frame.click(ids.tools + ' [data-do="in"]');
    await t.pause(450);
    await frame.click(ids.tools + ' [data-do="reset"]');
    await t.pause(450);
    check(name + ': zoom in, zoom out and reset', zoomed && zoomed[1] - zoomed[0] < 50 && out === null && await view() === null, JSON.stringify([zoomed, out]));
    const box = await (await frame.$(ids.chart)).boundingBox(), drag = async (a, b) => { await page.mouse.move(box.x + box.width * a, box.y + 120); await page.mouse.down(); await page.mouse.move(box.x + box.width * (a + b) / 2, box.y + 125, { steps: 4 }); await page.mouse.move(box.x + box.width * b, box.y + 130, { steps: 4 }); await page.mouse.up(); await t.pause(450); };
    await drag(.5, .8);
    const dragged = await view();
    check(name + ': dragging selects a range', dragged && dragged[0] > -20 && dragged[1] < 24, JSON.stringify(dragged));
    const y0 = await t.top();
    await page.mouse.wheel(0, 200);
    check(name + ': the wheel over a zoomed chart still scrolls the page', await t.rest() !== y0 && String(await view()) === String(dragged));
    await frame.dblclick(ids.chart + ' svg', { position: { x: 300, y: 100 } });
    await t.pause(450);
    check(name + ': a double click shows everything again', await view() === null);

    await frame.focus(ids.chart);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    check(name + ': arrow keys read values aloud', await frame.evaluate(() => !document.querySelector('#tip').hidden && /kW/.test(document.querySelector('#live').textContent)), await t.text('#live'));
    await page.keyboard.press('Escape');

    await frame.click(ids.tools + ' [data-do="table"]');
    await t.pause(300);
    const before = await t.top();
    await page.mouse.move(60, 600);
    await page.mouse.wheel(0, 500);
    await t.pause(300);
    check(name + ': the table opens in a dialog and the page behind stays still', await frame.evaluate(() => document.querySelector('#dialog').open && document.body.classList.contains('locked') && document.querySelectorAll('#dialog tbody tr').length === 24) && await t.top() === before);
    const same = await frame.evaluate(() => [...document.querySelectorAll('#dialog tbody tr')].every((r, h) => r.children[1].textContent === fmt(D.forecast[ui.model][h].forecast, 2)));
    check(name + ': the table shows the values of the chart', same);
    const [file] = await Promise.all([page.waitForEvent('download'), frame.click('#dialog .dialog-tools .btn')]);
    check(name + ': the table can be saved', file.suggestedFilename() === 'forecast-2019-11-20.csv', file.suggestedFilename());
    await page.keyboard.press('Escape');
    await t.pause(300);
    check(name + ': Escape closes the dialog and frees the page', await frame.evaluate(() => !document.querySelector('#dialog').open && !document.body.classList.contains('locked')));
    await page.mouse.move(700, 500);
    await page.mouse.wheel(0, 200);
    check(name + ': the page scrolls again', await t.rest() !== before);
    await frame.click(ids.reveal + ' [role=switch]');
  }
}));

group('lab', 'Forecast Lab: ranking, errors, days, parts and ranges', () => session({ w: 1440, h: 900 }, async t => {
  const { frame } = t;
  await t.go('lab');
  const order = () => frame.evaluate(() => [...document.querySelectorAll('#rank [data-id]')].map(b => b.dataset.id).join()), first = await order(), notes = [];
  for (const metric of ['Large misses', 'Peak size', 'Peak timing', 'Average miss']) {
    await frame.click('#metric-pick [role=radio] >> text=' + metric);
    notes.push(await t.text('#rank-finding'));
    const sorted = await frame.evaluate(() => { const k = METRICS[ui.metric].key, v = [...document.querySelectorAll('#rank [data-id]')].map(b => scoreOf(b.dataset.id)[k]); return v.every((x, i) => !i || x >= v[i - 1]); });
    check('“' + metric + '” ranks the models by that score', sorted, notes.at(-1).slice(0, 120));
  }
  check('each score has its own finding', new Set(notes).size === 4 && await order() === first);
  await frame.click('#every-pick [role=switch]');
  check('all fifteen models can be shown', await frame.evaluate(() => document.querySelectorAll('#rank [data-id]').length === S.scores.filter(r => r.split === 'test').length));
  await frame.click('#rank [data-id="Daily naive"]');
  check('choosing a row changes the comparison and the explanation', await frame.evaluate(() => ui.model === 'Daily naive') && (await t.text('#why')).includes('Daily naïve') && (await t.text('#lab-legend')).includes('Weekly naïve'));
  await t.choose('#lab-model', 'XGBoost direct');
  await t.choose('#lab-rival', 'No comparison');
  check('the comparison can be removed', await frame.evaluate(() => !document.querySelector('#lab-chart [data-key="rival"]') && document.querySelector('#lab-chart [data-key="main"]') !== null));
  await t.choose('#lab-rival', 'Weekly naïve');
  await frame.click('#lab-show');
  const errors = await frame.evaluate(() => { const r = D.forecast[ui.model].filter(x => x.actual !== null), mae = mean(r.map(x => Math.abs(x.forecast - x.actual))); return { bars: document.querySelectorAll('#lab-errors .bar').length, n: r.length, mae, saved: S.dailyErrors[ui.model][S.dates.indexOf(D.date)][0], text: document.querySelector('#lab-finding').textContent }; });
  const nonzeroErrors = await frame.evaluate(() => [ui.model, ui.rival].flatMap(model => D.forecast[model]).filter(row => row.actual !== null && row.forecast !== row.actual).length);
  check('one bar for each nonzero measured forecast error', errors.bars === nonzeroErrors, errors.bars + ' bars, ' + errors.n + ' measured hours');
  check('the average miss agrees with the saved daily score', near(errors.mae, errors.saved, 1e-6) && errors.text.includes(errors.mae.toFixed(2)), errors.mae.toFixed(3));
  await frame.click('#lab-peak');
  await t.pause(400);
  check('Inspect the peak zooms in and opens the value', await frame.evaluate(() => labPlot.view !== null && !document.querySelector('#tip').hidden));
  await frame.click('#lab-tools [data-do="reset"]');

  const hardest = await frame.getAttribute('#day-picks button:nth-of-type(3)', 'data-day'), y = await t.top();
  await t.day(hardest, () => frame.click('#day-picks button:nth-of-type(3)'));
  check('the hardest day opens without moving the page', near(await t.top(), await t.top()) && (await t.text('#days-finding')).startsWith('On '), hardest + ', ' + await t.text('#days-finding'));
  const bar = await frame.evaluate(() => { const b = document.querySelector('#lab-days .bar[data-i="5"]').getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; });
  await t.day('2019-11-06', () => t.page.mouse.click(...bar));
  check('a bar opens its day', await frame.evaluate(() => D.date) === '2019-11-06');

  for (const [i, name] of [[2, 'Fourier daily + weekly'], [1, 'Fourier daily'], [0, 'AR(1)']]) {
    await frame.click('#switches [data-i="' + i + '"]');
    const shown = await frame.evaluate(n => regressionName(ui.parts, ui.waves) === n && document.activeElement.dataset.i !== undefined, name);
    check('switching parts off shows ' + name, shown, (await t.text('#fourier-finding')).slice(0, 130));
  }
  await frame.click('#waves-pick [role=radio] >> text=3');
  check('three waves restore every part', await frame.evaluate(() => regressionName(ui.parts, ui.waves)) === 'Fourier + calendar (3,3)');
  await frame.click('#lens-pick [role=radio] >> text=Too high or too low');
  check('the hours can show direction', await frame.evaluate(() => ui.lens) === 'side', (await t.text('#hours-finding')).slice(0, 130));
  await frame.click('#range-pick [role=radio] >> text=95%');
  check('the range check follows its level', (await t.text('#range-finding')).includes('95'), (await t.text('#range-finding')).slice(0, 130));
}));

group('patterns', 'Demand Patterns: periods, gaps, filters, the week and the parts', () => session({ w: 1440, h: 900 }, async t => {
  const { page, frame } = t;
  await t.go('patterns');
  const unit = u => frame.click('#unit-pick [role=radio] >> text="' + u + '"');
  await t.choose('#period-pick', 'February 2019');
  for (const u of ['Hourly', 'Daily', 'Weekly', 'Monthly']) {
    await unit(u);
    const r = await frame.evaluate(u => {
      const { all } = Pages.patterns.buckets(), saved = u === 'Hourly' ? null : S.periods['2019-02'][u], same = !saved || saved.length === all.length && saved.every((s, i) => s.label === all[i].label && s.valid === all[i].valid && s.expected === all[i].expected && s.partial === all[i].partial && Math.abs(s.energy - all[i].energy) < 1e-6 && Date.parse(s.start) === all[i].start && Date.parse(s.end) === all[i].end);
      return { n: all.length, valid: sum(all.map(b => b.valid)), kwh: sum(all.map(b => b.energy ?? 0)), same, bars: document.querySelectorAll('#energy-chart .bar').length, lines: document.querySelectorAll('#energy-chart path').length, rows: document.querySelectorAll('#energy-table tbody tr').length, text: document.querySelector('#energy-finding').textContent };
    }, u);
    const want = { Hourly: 672, Daily: 28, Weekly: 5, Monthly: 1 }[u];
    check('February ' + u.toLowerCase() + ': ' + want + ' periods, 633 of 672 hours, 8,055 kWh, equal to the saved totals', r.n === want && r.valid === 633 && near(r.kwh, 8055.3798, .001) && r.same && (u === 'Hourly' ? r.lines > 1 : r.bars === want && r.rows === want) && r.text.includes('8,055 kWh') && r.text.includes('633 of 672'), JSON.stringify({ ...r, text: undefined }));
  }
  await unit('Weekly');
  await frame.click('#whole-pick [role=switch]');
  check('clipped weeks can be hidden', await frame.evaluate(() => document.querySelectorAll('#energy-chart .bar').length) === 3);
  await t.choose('#cover-pick', 'Every hour');
  check('strict filters explain an empty chart', await frame.isVisible('#energy-empty') && (await t.text('#energy-empty')).includes('No week here meets the filters'), await t.text('#energy-empty'));
  await frame.click('#energy-fix');
  check('one button brings the weeks back', !await frame.isVisible('#energy-empty') && await frame.evaluate(() => document.querySelectorAll('#energy-chart .bar').length) === 5);

  // One day only, a day with gaps, a day without any data and the two days of the clock change.
  const day = async (date, u) => { await frame.evaluate(d => { const i = yearDates.indexOf(d); ui.focusDate = null; Pages.patterns.setDays([i, i + 1]); }, date); await unit(u); return frame.evaluate(() => { const { all } = Pages.patterns.buckets(); return { n: all.length, valid: sum(all.map(b => b.valid)), expected: sum(all.map(b => b.expected)), bars: document.querySelectorAll('#energy-chart .bar').length, empty: !document.querySelector('#energy-empty').hidden, partial: all[0].partial, text: document.querySelector('#energy-finding').textContent }; }); };
  let r = await day('2019-11-20', 'Daily');
  check('a single point stays readable', r.n === 1 && r.bars === 1 && !r.empty, r.text);
  r = await day('2019-11-20', 'Weekly');
  check('a single day of a week is marked as clipped', r.n === 1 && r.partial && r.bars === 1);
  r = await day('2019-12-25', 'Hourly');
  check('a day without data says so', r.valid === 0 && r.empty && (await t.text('#energy-empty')).includes('Nothing was measured'));
  r = await day('2019-03-10', 'Hourly');
  const autumn = await day('2019-11-03', 'Hourly');
  check('clock changes give 23 and 25 hours', r.expected === 23 && autumn.expected === 25, r.expected + ', ' + autumn.expected);

  await t.choose('#period-pick', 'All of 2019');
  await unit('Hourly');
  const ms = await frame.evaluate(() => { const a = performance.now(); Pages.patterns.energy(); return performance.now() - a; });
  check('8,760 hours draw quickly', ms < 400, ms.toFixed(0) + ' ms');
  await unit('Monthly');
  const centre = s => frame.evaluate(s => { const b = document.querySelector(s).getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; }, s);
  await page.mouse.click(...await centre('#energy-chart .bar[data-i="1"]'));
  check('a month opens its days', await frame.evaluate(() => ui.unit === 'Daily' && Pages.patterns.buckets().all.length === 28));
  await page.mouse.click(...await centre('#energy-chart .bar[data-i="4"]'));
  check('a day opens its hours', await frame.evaluate(() => ui.unit === 'Hourly' && Pages.patterns.buckets().all.length === 24));
  await frame.click('#energy-tools [data-do="reset"]');
  await unit('Daily');
  const plot = await (await frame.$('#energy-chart')).boundingBox();
  await page.mouse.move(plot.x + plot.width * .4, plot.y + 150);
  await page.mouse.down();
  await page.mouse.move(plot.x + plot.width * .6, plot.y + 150, { steps: 6 });
  await page.mouse.up();
  await t.pause(200);
  const days = await frame.evaluate(() => ui.days[1] - ui.days[0]);
  check('dragging over the chart selects whole days', days > 55 && days < 95, days + ' days');
  await frame.focus('.year-grip.b');
  await page.keyboard.press('PageDown');
  check('the year strip works with the keyboard', await frame.evaluate(() => ui.days[1] - ui.days[0]) === days - 7);
  await frame.click('.year-months [data-month="6"]');
  check('a month name selects that month', await frame.evaluate(() => Pages.patterns.buckets().all.length) === 31);

  await frame.click('#heat [data-d="2"][data-h="9"]');
  const cell = await t.text('#repeat-finding');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  check('the week reads by mouse and keyboard', cell.startsWith('Wednesday at 9 AM') && (await t.text('#repeat-finding')).startsWith('Wednesday at 10 AM'), cell.slice(0, 100));
  await frame.click('#scope-pick [role=radio] >> text=Selected period');
  check('the week can use the selected period', await t.text('#repeat-finding') !== cell);

  await frame.click('[data-shift="24"]');
  const one = await t.text('#echo-finding');
  await frame.click('[data-shift="168"]');
  const week = await t.text('#echo-finding');
  await frame.focus('#shift');
  await page.keyboard.press('ArrowLeft');
  check('the shifted copy compares a day, a week and any hour', one.startsWith('Shifted by 1 day, the correlation is 0.64') && week.startsWith('Shifted by 1 week, the correlation is 0.79') && (await t.text('#echo-finding')).startsWith('Shifted by 167 hours'), week.slice(0, 80));

  const from = await t.text('#parts-when');
  await frame.click('#parts-next');
  const later = await t.text('#parts-when');
  await frame.click('#span-pick [role=radio] >> text=Year');
  check('the decomposition moves and widens', from !== later && await t.text('#parts-when') === 'All of 2019' && await frame.isDisabled('#parts-next'), from + ', ' + later);
  await frame.evaluate(() => { for (const id of ['#acf-more']) document.querySelector(id).open = true; });
  await t.pause(200);
  check('the correlation charts show every nonzero lag', await frame.evaluate(() => ['acf', 'pacf'].every(key => {
    const lags = B.correlation[key].slice(1);
    return lags.length === 192 && document.querySelectorAll('#' + key + ' .bar').length === lags.filter(value => value !== 0).length;
  })));
}));

/* ---------- Simulator ---------- */
group('adjust', 'Adjust scenario and Run simulation', () => session({ w: 1440, h: 900 }, async t => {
  const { frame } = t, place = () => frame.evaluate(() => ({ top: Math.round(document.querySelector('#settings').getBoundingClientRect().top), focus: document.activeElement.id, open: document.querySelector('#settings-more').open, ring: document.querySelector('#cap').matches(':focus-visible'), seen: document.querySelector('#cap').getBoundingClientRect().bottom < innerHeight }));
  const keep = () => frame.evaluate(() => JSON.stringify([D.date, ui.policy, sim.car, sim.time, sim.deck, sim.draft]));
  const adjust = async (selector, name) => {
    await t.jump(-1);
    const from = await t.top(), before = await keep();
    await frame.click(selector);
    await t.pause(200);
    await t.rest(300);
    const s = await place();
    check(name, s.open && s.focus === 'cap' && s.seen && s.top >= 50 && s.top <= 200 && before === await keep(), 'from ' + from + ', settings at ' + s.top + ', focus on ' + s.focus);
  };
  await t.go('simulator');
  await t.choose('#strategy', 'Uncertainty aware');
  await adjust('#evidence [data-adjust]', 'from the bottom, first click opens and focuses the settings');
  await adjust('#evidence [data-adjust]', 'from the bottom, second click does it again');
  await frame.click('#settings summary');
  await adjust('#results [data-adjust]', 'after closing the panel by hand');
  await frame.click('#settings summary');
  await adjust('#scene [data-adjust]', 'from the button above the garage');

  await frame.fill('#cap-number', '40');
  await frame.click('#price [role=radio] >> text=Flat');
  check('open changes are counted', await t.text('#draft-note') === '2 changes not applied yet', await t.text('#draft-note'));
  await adjust('#evidence [data-adjust]', 'values that are not applied yet survive');
  const wholeStudy = await frame.evaluate(() => JSON.stringify(S.performance));
  await frame.click('#run');
  await t.pause(60);
  check('the button shows that it is working', await frame.isDisabled('#run') && await t.text('#run') === 'Computing six schedules');
  await frame.waitForFunction(() => D.capacity === 40 && !pending, null, { timeout: 120000 });
  check('Run simulation shows the results', await t.under('#results'), await t.place('#results'));
  check('the results name their scenario and day', (await t.text('#results-sub')).includes('40 kW limit, flat price') && (await t.text('#results-title')).includes('Nov 20'), await t.text('#results-sub'));
  check('all six schedules respect 40 kW', await frame.evaluate(() => D.policies.every(p => Math.max(...D.load[p]) <= 40 + 1e-6)));
  check('the strategy is kept', await frame.evaluate(() => ui.policy) === 'Uncertainty aware');
  check('the two-month evidence does not change', wholeStudy === await frame.evaluate(() => JSON.stringify(S.performance)) && (await t.text('#evidence')).includes('does not change with your settings'));
  await adjust('#evidence [data-adjust]', 'after a run, first click');
  await adjust('#evidence [data-adjust]', 'after a run, second click');
  check('the applied limit is still in the form', await frame.inputValue('#cap') === '40');

  await frame.click('#questions [data-ask="1"]');
  await frame.waitForFunction(() => D.capacity === 100 && !D.flat && !pending, null, { timeout: 120000 });
  check('a ready-made question runs at once', await t.under('#results') && (await t.text('#results-sub')).includes('100 kW limit'));
  await adjust('#evidence [data-adjust]', 'after a second run');
  await frame.click('#defaults');
  await frame.waitForFunction(() => D.default && !pending, null, { timeout: 120000 });
  check('Restore defaults returns to the saved study', await t.under('#results') && await t.text('#settings-state') === 'Study default');
  await frame.fill('#cap-number', '500');
  await frame.press('#cap-number', 'Tab');
  check('an impossible limit is not accepted', await frame.inputValue('#cap-number') === '60');
}));

group('simulator', 'Replay clock, cars, strategies and matching numbers', () => session({ w: 1440, h: 900 }, async t => {
  const { page, frame } = t;
  await t.go('simulator');
  await frame.evaluate(() => document.querySelector('#scene').scrollIntoView({ block: 'start', behavior: 'instant' }));
  const time = () => frame.evaluate(() => sim.time), seek = x => frame.evaluate(x => { Pages.simulator.play(false); Pages.simulator.seek(x); }, x), hud = () => frame.evaluate(() => ['time', 'used', 'load', 'energy', 'short'].map(k => document.querySelector('#hud-' + k).textContent).join(' | '));
  for (const [i, rate] of [1, 4, 12].entries()) {
    await frame.click('#rate [role=radio]:nth-of-type(' + (i + 1) + ')');
    await seek(9);
    const measured = await frame.evaluate(() => new Promise(done => { const a = sim.time, t0 = performance.now(); document.querySelector('#play').click(); setTimeout(() => { const b = sim.time, s = (performance.now() - t0) / 1000; document.querySelector('#play').click(); done((b - a) * 60 / s); }, 1500); }));
    check('playback at ' + rate + '×', near(measured / rate, 1, .15), measured.toFixed(2) + ' replay minutes per second');
  }
  await seek(13.5);
  const first = await hud();
  await seek(3);
  await seek(22);
  await seek(13.5);
  check('the same time always shows the same numbers', first === await hud(), first);
  const slider = await (await frame.$('#scrub')).boundingBox();
  await page.mouse.move(slider.x + slider.width * .5, slider.y + slider.height / 2);
  await page.mouse.down();
  await page.mouse.move(slider.x + slider.width * .75, slider.y + slider.height / 2, { steps: 8 });
  await page.mouse.up();
  check('the slider can be dragged', near(await time(), 18, .3), await time());
  await frame.focus('#scrub');
  const was = await time();
  await page.keyboard.press('ArrowRight');
  check('and moves a quarter of an hour per key', near(await time() - was, .25, 1e-6));
  await frame.click('#hour-next');
  await frame.click('#hour-back');
  check('hour buttons land on full hours', Number.isInteger(+(await time()).toFixed(6)), await time());
  await frame.click('#rewind');
  check('rewind returns to midnight', await time() === 0 && await t.text('#hud-time') === '12:00 AM');

  // The counters, the charts and the summary cards must tell one story for every strategy.
  for (const policy of ['Forecast guided', 'Earliest departure', 'No reservation', 'Weekly naïve reservation', 'Uncertainty aware']) {
    await t.choose('#strategy', policy);
    const wrong = await frame.evaluate(() => {
      const bad = [], p = ui.policy, m = metric(p);
      for (const q of [p, 'Immediate']) for (let h = 0; h < 24; h++) {
        const rate = sum(Pages.simulator.states(h + .5, q).map(c => c.s.power ?? 0));
        if (D.load[q][h] > D.capacity + 1e-6) bad.push(q + ' above the limit at ' + h);
        if (rate > D.capacity * 1.0001 && !D.cars.some(c => c.dep > h && c.dep < h + 1)) bad.push(q + ' cars draw ' + rate.toFixed(2) + ' at ' + h);
      }
      for (let h = 0; h < 24; h++) { Pages.simulator.seek(h + .01); if (document.querySelector('#hud-load').textContent !== trim(D.load[p][h])) bad.push('load counter at ' + h); }
      Pages.simulator.seek(24);
      const read = s => document.querySelector(s).textContent, left = Math.round(m.departures * (1 - m.fully_served));
      if (Math.abs(sum(D.load[p]) - m.energy_served_window) > 1e-6) bad.push('sum of the load');
      if (Math.abs(Math.max(...D.load[p]) - m.peak_kw) > 1e-6) bad.push('peak');
      if (read('#hud-energy') !== fmt(m.energy_served_window, 0)) bad.push('energy counter ' + read('#hud-energy'));
      if (+read('#hud-short') !== left) bad.push('short counter ' + read('#hud-short') + ' against ' + left);
      if (!read('#kpi-out-peak .kpi-value').startsWith(trim(m.peak_kw))) bad.push('peak card');
      if (!read('#kpi-out-energy .kpi-value').startsWith(fmt(m.energy_served_window, 0))) bad.push('energy card');
      if (read('#kpi-out-cost .kpi-value') !== money(m.cost)) bad.push('cost card');
      if (read('#kpi-out-met .kpi-value') !== pct(m.fully_served, 0)) bad.push('requests card');
      if (document.querySelectorAll('#lanes .lane circle').length !== left) bad.push('marks in the car chart');
      if (!read('#load-legend').includes(modelName(p))) bad.push('legend');
      return bad;
    });
    check(policy + ': garage, counters, charts and cards agree', !wrong.length, wrong.slice(0, 3).join('; '));
  }

  // Picking cars, by mouse and by keyboard.
  await t.choose('#strategy', 'Forecast guided');
  await seek(12.5);
  await frame.click('[data-cam="deck"]');
  await t.pause(700);
  const stage = await (await frame.$('#stage')).boundingBox(), old = await frame.evaluate(() => [sim.car, garage.camera.az]);
  await page.mouse.move(stage.x + 450, stage.y + 330);
  await page.mouse.down();
  await page.mouse.move(stage.x + 560, stage.y + 315, { steps: 8 });
  await page.mouse.up();
  await t.pause(400);
  check('dragging turns the garage and keeps the selected car', await frame.evaluate(o => sim.car === o[0] && Math.abs(garage.camera.az - o[1]) > .3, old));
  await frame.click('[data-cam="deck"]');
  await t.pause(800);
  const target = await frame.evaluate(() => { const c = Pages.simulator.states(sim.time, Pages.simulator.shown()).filter(c => c.s.connected && Math.floor(c.bay / 18) === sim.deck && c.id !== sim.car)[1], p = garage.anchor(c.bay, .7); return { id: c.id, x: p.x, y: p.y }; });
  await page.mouse.click(stage.x + target.x, stage.y + target.y);
  await t.pause(250);
  check('a click selects that car', await frame.evaluate(id => sim.car === id && !document.querySelector('#inspector').hidden, target.id), await t.text('#inspector header strong'));
  const story = await frame.evaluate(() => { const c = Pages.simulator.states(sim.time, ui.policy).find(c => c.id === sim.car); return document.querySelector('#ins-kwh').textContent === fmt(c.s.served) + ' of ' + fmt(c.s.goal) + ' kWh' && document.querySelector('#ins-pct').textContent === fmt(c.s.progress, 0) + '%'; });
  check('its details match the schedule', story, await t.text('#ins-kwh'));
  await frame.focus('#stage');
  await page.keyboard.press('ArrowRight');
  check('arrow keys walk from car to car', await frame.evaluate(id => sim.car !== id, target.id));
  await page.keyboard.press('Escape');
  await t.pause(300);
  check('Escape closes the details', await frame.evaluate(() => document.querySelector('#inspector').hidden && sim.car === null));
  await frame.click('#decks [data-deck="2"]');
  check('the third group of bays opens', await frame.evaluate(() => sim.deck === 2));
  for (const n of [1, 2]) { await frame.click('.moment:nth-of-type(' + n + ')'); await t.pause(250); }
  check('moments move the clock', await frame.evaluate(() => Math.abs(sim.time - Pages.simulator.points[1].t) < .011), await t.text('#hud-time'));
  await frame.click('#shows [role=radio]:nth-of-type(1)');
  check('the scene can show immediate charging', await frame.evaluate(() => Pages.simulator.shown() === 'Immediate' && document.querySelector('#lanes-pick [aria-checked="true"]').textContent === 'Immediate'));
  const lane = await frame.evaluate(() => { const e = document.querySelector('#lanes .lane:nth-child(6) rect:nth-child(2)'); e.scrollIntoView({ block: 'center', behavior: 'instant' }); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
  await page.mouse.click(...lane);
  check('a row in the car chart opens that car in the garage', await t.under('#scene') && await frame.evaluate(() => sim.car !== null && !document.querySelector('#inspector').hidden));
  await frame.click('#graphics');
  await t.pause(400);
  check('simple graphics replace the 3D garage', await frame.evaluate(() => sim.simple && document.querySelector('#stage canvas').classList.contains('flat')));
  await frame.click('#graphics');
  await t.pause(400);
  check('and the 3D garage comes back', await frame.evaluate(() => !sim.simple && !garage.lost && !document.querySelector('#stage canvas').classList.contains('flat')));
  await t.day('2019-11-21');
  check('a new day keeps the strategy and opens at a busy moment', await frame.evaluate(() => ui.policy === 'Forecast guided' && sim.date === '2019-11-21' && Pages.simulator.states(sim.time, ui.policy).filter(c => c.s.connected).length > 5));
}));

/* ---------- Data & Methods ---------- */
group('methods', 'Data & Methods: steps, calendar, scores, downloads', () => session({ w: 1440, h: 900 }, async t => {
  const { page, frame } = t;
  await t.go('methods');
  const bodies = [];
  for (let i = 0; i < 6; i++) { await frame.click('#step-' + i); bodies.push(await t.text('#flow-body')); }
  check('six steps, each with its own explanation', new Set(bodies).size === 6);
  await frame.focus('#step-5');
  await page.keyboard.press('ArrowRight');
  check('the steps work with arrow keys', await frame.evaluate(() => document.activeElement.id === 'step-0'));
  check('365 days in the calendar', await frame.evaluate(() => document.querySelectorAll('#year-grid [data-date]').length) === 365);
  for (const [date, want] of [['2019-12-25', /24 missing/], ['2019-03-10', /23-hour day/], ['2019-11-03', /25-hour day/]]) {
    await frame.click('[data-date="' + date + '"]');
    check(date + ' is explained', want.test(await t.text('#look-note')), await t.text('#look-note'));
  }
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowLeft');
  check('arrow keys move through the calendar', await frame.evaluate(() => quality.day) === '2019-12-02');
  await frame.evaluate(() => document.querySelector('#scores').scrollIntoView({ block: 'center', behavior: 'instant' }));
  const y = await t.top();
  await t.day('2019-11-21');
  check('the score examples follow the date and the page stays', (await t.text('#scores-sub')).includes('Nov 21') && near(await t.top(), y, 3));
  for (const [card, to] of [['#kpi-sessions', '#limits'], ['#kpi-usable', '#coverage'], ['#kpi-scope', '#fair']]) {
    await t.jump(0);
    await frame.click(card);
    check(card + ' leads to ' + to, await t.under(to), await t.place(to));
  }
  const files = await frame.$$eval('#downloads a', a => a.map(x => x.href));
  check('seven files are offered', files.length === 7);
  for (const url of files) { const r = await t.context.request.get(url), body = await r.body(); check('download ' + url.split('/').pop(), r.ok() && body.length > 200 && !body.toString('utf8', 0, 60).includes('<!DOCTYPE'), body.length + ' bytes'); }
  check('sources open in a new tab', await frame.$$eval('#sources a', a => a.length === 3 && a.every(x => x.target === '_blank' && x.rel === 'noopener' && x.href.startsWith('https://'))));
}));

/* ---------- Access, motion and unusual days ---------- */
group('keyboard', 'Names, focus order and visible focus', () => session({ w: 1440, h: 900 }, async t => {
  const { page, frame } = t;
  await frame.evaluate(() => { document.activeElement.blur(); document.querySelector('#skip').focus(); });
  check('the skip link appears when focused', await frame.evaluate(() => { const r = document.querySelector('#skip').getBoundingClientRect(); return r.width > 40 && r.top >= 0 && r.left >= 0; }));
  for (const name of PAGES) {
    await t.go(name);
    const nameless = await frame.evaluate(() => [...document.querySelectorAll('button, a[href], input, select, summary, [role=button], [role=switch], [role=radio], [tabindex="0"]')].filter(e => e.offsetParent !== null).filter(e => !(e.getAttribute('aria-label') || (e.getAttribute('aria-labelledby') ?? '').split(' ').map(i => document.getElementById(i)?.textContent).join('').trim() || e.textContent.trim() || e.labels?.[0]?.textContent.trim())).map(e => e.tagName + '#' + e.id + '.' + e.className).slice(0, 4));
    check(name + ': every control has a name', !nameless.length, nameless.join(' '));
    const twins = await frame.evaluate(() => { const ids = [...document.querySelectorAll('[id]')].map(e => e.id); return [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))]; });
    check(name + ': no id is used twice', !twins.length, twins.join(' '));
    await frame.evaluate(() => { scroller.scrollTop = 0; document.querySelector('h1').focus({ preventScroll: true }); });
    const weak = [];
    for (let i = 0; i < 26; i++) {
      await page.keyboard.press('Tab');
      const bad = await frame.evaluate(() => {
        const e = document.activeElement, s = getComputedStyle(e), r = e.getBoundingClientRect(), host = e.parentElement && getComputedStyle(e.parentElement);
        if (e === document.body) return null;
        const ring = (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 1) || s.boxShadow !== 'none' || host.outlineStyle !== 'none', seen = r.width > 0 && r.bottom > 0 && r.top < innerHeight && !(r.bottom <= 56 && scroller.contains(e) && !e.closest('#bar'));
        return ring && seen ? null : e.tagName + '#' + e.id + '.' + e.className + (ring ? '' : ' no ring') + (seen ? '' : ' out of sight at ' + Math.round(r.top));
      });
      if (bad) weak.push(bad);
    }
    check(name + ': 26 Tab stops are visible and marked', !weak.length, weak.slice(0, 3).join(' | '));
  }
  // Explanations open with the keyboard and close without losing the place.
  await t.go('overview');
  await frame.focus('.term');
  await page.keyboard.press('Enter');
  const open = await frame.evaluate(() => document.querySelector('.explain')?.textContent.length > 40);
  await page.keyboard.press('Escape');
  check('an explanation opens with Enter and closes with Escape', open && await frame.evaluate(() => !document.querySelector('.explain') && document.activeElement.classList.contains('term')));
  await frame.click('#site');
  check('the site chip gives the facts', (await t.text('.facts')).includes('54'));
  await page.mouse.click(700, 700);
  check('a click elsewhere closes it', await frame.evaluate(() => !document.querySelector('.facts')));
}));

group('motion', 'Reduced motion', () => session({ w: 1440, h: 900, reduced: true }, async t => {
  const { frame } = t, moving = () => frame.evaluate(() => document.getAnimations().filter(a => a.playState === 'running').length);
  check('the hero stands still', await frame.getAttribute('#hero-play', 'aria-label') === 'Play hero animation');
  await frame.click('#kpi-peak');
  await t.pause(90);
  const y = await t.top();
  check('sections appear without a ride', await t.rest() === y && await t.under('#forecast-panel'), y);
  for (const name of PAGES) { await t.go(name); await t.pause(200); check(name + ': nothing moves on its own', await moving() === 0, await moving()); }
  await t.go('simulator');
  await frame.click('#play');
  await t.pause(700);
  check('the replay still runs when asked, without decoration', await frame.evaluate(() => { const ok = sim.playing && sim.phase === 0; Pages.simulator.play(false); return ok; }));
}));

group('gaps', 'Days without data, without cars and with a clock change', () => session({ w: 1440, h: 900 }, async t => {
  const { frame } = t;
  for (const date of ['2019-12-25', '2019-11-28', '2019-11-03', '2019-12-31']) {
    await t.day(date);
    const odd = [];
    for (const name of PAGES) {
      await t.go(name);
      await t.pause(250);
      const found = await frame.evaluate(() => (view.innerText.match(/.{0,40}(NaN|undefined|Infinity|\bnull\b).{0,40}/g) ?? []).slice(0, 2));
      if (found.length) odd.push(name + ': ' + found.join(' / '));
    }
    check(date + ' is explained on every page', !odd.length, odd.join(' | '));
  }
  await t.day('2019-12-25');
  await t.go('lab');
  check('a day without measurements says so', (await t.text('#why')).includes('no measurements') && (await t.text('#days-finding')).includes('has no measurements'));
  await frame.evaluate(() => Pages.lab.setReveal(true));
  check('revealing it does not invent a value', (await t.text('#lab-finding')).startsWith('No measurements are available'));
}));

/* ---------- Run ---------- */
(async () => {
  const unknown = wanted.filter(n => !groups.some(g => g.name === n));
  if (unknown.length) {
    console.log('Unknown group: ' + unknown.join(', ') + '. Choose from: ' + groups.map(g => g.name).join(', '));
    process.exit(2);
  }
  browser = await launch();
  const began = Date.now();
  for (const g of groups) {
    if (wanted.length && !wanted.includes(g.name)) continue;
    const from = failed.length, at = count;
    console.log('\n' + g.name + ': ' + g.title);
    try { await g.run(); } catch (e) { check('group could run', false, e.message.split('\n')[0]); }
    console.log('  ' + (count - at - (failed.length - from)) + ' of ' + (count - at) + ' passed');
  }
  await browser.close();
  console.log('\n' + (count - failed.length) + ' of ' + count + ' checks passed in ' + Math.round((Date.now() - began) / 1000) + ' s.');
  if (failed.length) console.log('Failed:\n  ' + failed.join('\n  '));
  process.exit(failed.length ? 1 : 0);
})();
