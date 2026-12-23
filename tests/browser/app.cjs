/* Shared browser harness. It opens the running app in Microsoft Edge or Chrome and adds a few helpers for
   reading positions and moving around. Nothing is downloaded: it uses a Playwright driver that is already
   on the computer. Set CHARGEWISE_PLAYWRIGHT to the folder of a playwright package to use another one. */
const path = require('node:path');
const ROOT = path.join(__dirname, '..', '..');

function playwright() {
  const places = [
    process.env.CHARGEWISE_PLAYWRIGHT, 'playwright', 'playwright-core',
    ...['.venv', '.venv-old'].map(v => path.join(ROOT, v, 'Lib', 'site-packages', 'playwright', 'driver', 'package'))
  ].filter(Boolean);
  for (const place of places) {
    try { return require(place); } catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; }
  }
  throw new Error('No Playwright driver found. Set CHARGEWISE_PLAYWRIGHT to a folder that contains the playwright package.');
}

async function launch() {
  const { chromium } = playwright(), options = { headless: true, ignoreDefaultArgs: ['--hide-scrollbars'] };
  for (const channel of ['msedge', 'chrome']) {
    try { return await chromium.launch({ ...options, channel }); } catch {}
  }
  return chromium.launch(options);
}

// Community Cloud embeds the Streamlit page in another frame.
async function componentFrame(page) {
  const isComponent = frame => frame.url().includes('/component/app.chargewise_console/');
  return page.frames().find(isComponent) ?? await page.waitForEvent('framenavigated', {
    predicate: isComponent, timeout: 90000
  });
}

// Opens the app in a fresh profile, locally or at a deployed Community Cloud URL.
async function open(browser, { w = 1440, h = 900, port = 8516, reduced = false, touch = false, scale = 1 } = {}) {
  const context = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: scale, reducedMotion: reduced ? 'reduce' : 'no-preference', hasTouch: touch, acceptDownloads: true }),
    page = await context.newPage(), problems = [], hosted = process.env.CHARGEWISE_TEST_URL,
    home = hosted || 'http://127.0.0.1:' + port;
  page.on('pageerror', e => problems.push('error: ' + e.message));
  page.on('console', m => {
    if (hosted && !m.location().url.includes('/component/app.chargewise_console/')) return;
    // Streamlit itself prints two browser notes about its iframe permissions.
    if (['error', 'warning'].includes(m.type()) && !/Unrecognized feature|escape its sandboxing/.test(m.text())) problems.push(m.type() + ': ' + m.text().slice(0, 200));
  });
  page.on('request', r => { if (!hosted && !/^(data:|blob:|about:)/.test(r.url()) && !r.url().startsWith(home) && !r.url().startsWith(home.replace('http', 'ws'))) problems.push('outside request: ' + r.url()); });
  page.on('response', r => { if (r.status() >= 400 && (!hosted || r.url().startsWith(new URL(home).origin + '/~/+/'))) problems.push('HTTP ' + r.status() + ' ' + r.url()); });
  await page.goto(home, { waitUntil: 'domcontentloaded' });
  const frame = await componentFrame(page);
  await frame.waitForSelector('#view[data-page] h1', { timeout: 90000 });
  await page.waitForTimeout(500);

  const t = {
    context, page, frame, problems, w, h,
    pause: ms => page.waitForTimeout(ms),
    top: () => frame.evaluate(() => Math.round(scroller.scrollTop)),
    limit: () => frame.evaluate(() => scroller.scrollHeight - scroller.clientHeight),
    jump: y => frame.evaluate(y => scroller.scrollTo({ top: y < 0 ? scroller.scrollHeight : y, behavior: 'instant' }), y),
    text: s => frame.evaluate(s => document.querySelector(s)?.textContent.trim() ?? null, s),
    // Resolves with the scroll position once it has stopped changing.
    rest: (quiet = 160) => frame.evaluate(quiet => new Promise(done => {
      const began = performance.now();
      let last = scroller.scrollTop, since = began;
      const look = now => {
        if (Math.abs(scroller.scrollTop - last) > .5) { last = scroller.scrollTop; since = now; }
        if (now - since > quiet || now - began > 5000) done(Math.round(scroller.scrollTop));
        else requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    }), quiet),
    // Distance from the top of the window to an element.
    place: s => frame.evaluate(s => { const e = document.querySelector(s); return e ? Math.round(e.getBoundingClientRect().top) : null; }, s),
    // True when a section came to rest directly under the header.
    under: async s => { await page.waitForTimeout(120); await t.rest(260); const y = await t.place(s); return y !== null && y >= 50 && y <= 130; },
    go: async name => {
      if (await frame.evaluate(n => view.dataset.page === n, name)) return;
      if (await frame.isVisible('#menu')) { await frame.click('#menu'); await page.waitForTimeout(260); }
      await frame.click('#nav [data-go="' + name + '"]');
      await frame.waitForFunction(n => view.dataset.page === n, name);
      if (name === 'simulator') await frame.waitForSelector('#stage canvas', { timeout: 30000 });
      await page.waitForTimeout(350);
    },
    day: async (date, change) => {
      await (change ? change() : frame.evaluate(d => setDate(d), date));
      await frame.waitForFunction(d => D.date === d && !pending, date, { timeout: 90000 });
      await page.waitForTimeout(300);
    },
    // Choose an entry of one of the custom drop-downs by its visible text.
    choose: async (host, text) => {
      await frame.click(host + ' .select');
      await frame.click('.listbox [role=option] >> text="' + text + '"');
      await page.waitForTimeout(200);
    },
    close: () => context.close()
  };
  return t;
}

module.exports = { ROOT, launch, open, componentFrame };
