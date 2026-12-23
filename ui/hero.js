/* Overview hero. The car and charger are one still picture; everything that moves is drawn on a canvas:
   the waveform and floor pulses behind the car, and energy packets along the cable in front of it.
   Decoration only. Nothing here is measured or simulated. */
const Hero = (() => {
  // Coordinates of the picture at its natural 946 × 343 size.
  const WIDE = 946, TALL = 343;
  const WAVE = [[-150, 172], [-120, 160], [-90, 168], [-60, 150], [-30, 160], [0, 163], [20, 166], [40, 156], [60, 137], [87, 145], [110, 128], [122, 100], [135, 85], [150, 103], [165, 118], [184, 110], [200, 107], [215, 88], [228, 58], [244, 28], [258, 45], [270, 72], [282, 92], [294, 100], [310, 93], [326, 80], [342, 97], [355, 112], [372, 118], [400, 122]];
  const PEAKS = [[135, 85], [244, 28], [326, 80]];
  const CABLE = [[816, 147], [808, 158], [806, 172], [806, 180], [804, 195], [801, 212], [797, 228], [791, 243], [783, 257], [773, 269], [760, 278], [745, 283], [725, 286], [700, 288], [675, 289], [650, 288], [632, 284], [617, 277], [603, 267], [592, 255], [582, 240], [574, 222], [568, 207], [562, 195], [558, 188], [553, 178], [545, 170], [536, 167]];
  const OUTLINE = 'M177 262L181 218L193 187L212 167L250 147L312 143L330 137L352 126L400 96L460 82L545 78L605 84L655 101L702 136L738 151L750 200L747 230L735 262L718 273L680 268L667 256L526 271L503 294L465 298L432 280L285 275L250 288L203 271Z';
  let node, canvas, ctx, plate, mask, raf = 0, clock = 2.4, last = 0, playing = !calm.matches, onScreen = true, wave, cable;

  const resample = (points, n) => {
    const at = [0];
    for (let i = 1; i < points.length; i++) at.push(at[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
    return range(n + 1).map(k => {
      const d = at.at(-1) * k / n, i = Math.min(points.length - 2, Math.max(0, at.findLastIndex(a => a <= d))), t = (d - at[i]) / (at[i + 1] - at[i] || 1),
        [p0, p1, p2, p3] = [points[Math.max(0, i - 1)], points[i], points[i + 1], points[Math.min(points.length - 1, i + 2)]];
      return [0, 1].map(c => .5 * (2 * p1[c] + (p2[c] - p0[c]) * t + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t * t + (3 * p1[c] - p0[c] - 3 * p2[c] + p3[c]) * t ** 3));
    });
  };
  const specks = range(30).map(i => { const r = k => { const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); }; return { x: r(1), y: r(2), size: .7 + r(3) * 1.5, pace: .35 + r(4) * .8, phase: r(5) * 6.28 }; });

  function build() {
    node = el('<section class="hero" id="hero" aria-label="ChargeWise introduction"><div class="hero-scene" role="img" aria-label="Illustration of a white electric car connected to a charging post. The moving lights are decorative and do not show data."><img class="hero-plate" alt="" width="1892" height="686" decoding="async"><canvas class="hero-fx" aria-hidden="true"></canvas></div><div class="hero-copy"><h1 class="hero-brand"><span class="sr">ChargeWise</span><svg class="hero-mark" aria-hidden="true"><use href="#cw-mark"/></svg><svg class="hero-word" aria-hidden="true"><use href="#cw-word"/></svg></h1><p class="hero-title">EV Charging Demand Forecasting</p><p class="hero-sub">Caltech Garage 01<i></i>24-hour forecast</p><div class="hero-actions"><button type="button" class="btn primary" id="explore">Explore forecast' + icon('down') + '</button><button type="button" class="btn quiet" id="to-simulator">Open simulator' + icon('up') + '</button></div></div><button type="button" class="hero-play" id="hero-play"></button></section>');
    canvas = $('canvas', node);
    ctx = canvas.getContext('2d');
    wave = resample(WAVE, 170);
    cable = resample(CABLE, 260);
    plate = $('.hero-plate', node);
    plate.onerror = () => {
      plate.replaceWith(el('<svg class="hero-plate fallback" viewBox="0 0 946 343" aria-hidden="true"><path d="M816 147C800 160 812 250 745 283S600 290 568 207L536 167" fill="none" stroke="#10252b" stroke-width="6" stroke-linecap="round"/><path d="' + OUTLINE + '" fill="#fff" stroke="#007e75" stroke-width="3" stroke-linejoin="round"/><path d="M345 134L410 98L520 84L542 90L520 136ZM560 92L605 92L650 112L680 134L556 138Z" fill="#33494f"/><ellipse cx="492" cy="234" rx="38" ry="60" fill="#25363b"/><ellipse cx="492" cy="234" rx="24" ry="42" fill="#c7d3d2"/><ellipse cx="716" cy="221" rx="32" ry="50" fill="#25363b"/><ellipse cx="716" cy="221" rx="20" ry="35" fill="#c7d3d2"/><rect x="790" y="47" width="70" height="230" rx="10" fill="#fff" stroke="#007e75" stroke-width="3"/><rect x="800" y="120" width="34" height="135" rx="7" fill="#0b5a51"/></svg>'));
    };
    plate.src = 'assets/hero-ev.webp?v=5';
    mask = new Image();
    mask.onload = draw;
    mask.src = 'assets/hero-mask.png?v=5';
    $('#hero-play', node).onclick = () => { playing = !playing; label(); run(); };
    new ResizeObserver(() => { size(); draw(); }).observe(node);
    new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; run(); }, { root: scroller }).observe(node);
    document.addEventListener('visibilitychange', run);
    calm.addEventListener('change', () => { playing = !calm.matches; label(); run(); });
    label();
  }
  function label() {
    const b = $('#hero-play', node), text = playing ? 'Pause hero animation' : 'Play hero animation';
    b.innerHTML = icon(playing ? 'pause' : 'play');
    b.setAttribute('aria-label', text);
    b.dataset.hint = text;
  }
  function size() {
    const scene = $('.hero-scene', node), ratio = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(scene.clientWidth * ratio);
    canvas.height = Math.round(scene.clientHeight * ratio);
  }
  function run() {
    cancelAnimationFrame(raf);
    if (!playing || !onScreen || document.hidden || !node.isConnected) return;
    last = performance.now();
    raf = requestAnimationFrame(tick);
  }
  function tick(now) {
    // Decoration does not need 144 frames a second; about 60 leaves room for scrolling.
    if (now - last > 14) {
      clock += Math.min(.05, (now - last) / 1000);
      last = now;
      draw();
    }
    if (playing && onScreen && node.isConnected) raf = requestAnimationFrame(tick);
  }

  function draw() {
    if (!canvas?.width) return;
    const s = canvas.height / TALL, left = canvas.width - WIDE * s, t = clock;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(s, 0, 0, s, left, 0);
    ctx.lineCap = ctx.lineJoin = 'round';
    ribbons(t, -left / s);
    particles(t, -left / s);
    waveform(t);
    pulses(t);
    if (mask.complete && mask.naturalWidth) {
      // Everything so far belongs behind the car and charger.
      ctx.globalCompositeOperation = 'destination-out';
      ctx.drawImage(mask, 0, 0, WIDE, TALL);
      ctx.globalCompositeOperation = 'source-over';
    }
    current(t);
  }
  function ribbons(t, from) {
    for (let k = 0; k < 3; k++) {
      ctx.beginPath();
      for (let x = from; x <= 520; x += 14) {
        const y = 262 + k * 15 + Math.sin(x * .0072 + t * .22 + k * .7) * (17 - k * 3) + Math.sin(x * .0031 - t * .13 + k) * 16;
        x === from ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      }
      const g = ctx.createLinearGradient(from, 0, 520, 0);
      g.addColorStop(0, 'rgba(255,255,255,.55)');
      g.addColorStop(.5, 'rgba(140,236,205,.45)');
      g.addColorStop(1, 'rgba(140,236,205,0)');
      ctx.strokeStyle = g;
      ctx.lineWidth = 1.6 - k * .3;
      ctx.stroke();
    }
  }
  function particles(t, from) {
    for (const p of specks) {
      const span = WIDE - from, x = from + ((p.x + t * .006 * p.pace) % 1) * span, y = 12 + ((p.y - t * .009 * p.pace + 9) % 1) * 235, glow = .35 + .55 * Math.max(0, Math.sin(t * p.pace + p.phase));
      ctx.fillStyle = 'rgba(255,255,255,' + glow.toFixed(3) + ')';
      ctx.beginPath();
      ctx.arc(x, y, p.size, 0, 7);
      ctx.fill();
    }
  }
  function waveform(t) {
    const lift = ([x, y]) => {
      const calmEdge = Math.min(1, Math.max(0, (x + 150) / 120)) * Math.min(1, Math.max(0, (400 - x) / 60));
      return [x, y + calmEdge * (3.2 * Math.sin(x * .034 - t * 1.05) + 2 * Math.sin(x * .071 + t * .75))];
    }, pts = wave.map(lift), scan = -150 + (t * 62) % 640;
    // Thin vertical samples below the curve, brighter where the scan passes.
    for (let i = 0; i < pts.length; i += 2) {
      const [x, y] = pts[i], near = Math.exp(-(((x - scan) / 46) ** 2)), foot = y + (150 - y * .42) * (.35 + .1 * Math.sin(i * 1.7));
      const g = ctx.createLinearGradient(0, y, 0, foot);
      g.addColorStop(0, 'rgba(255,255,255,' + (.42 + .5 * near).toFixed(3) + ')');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.strokeStyle = g;
      ctx.lineWidth = .8;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, foot);
      ctx.stroke();
    }
    ctx.beginPath();
    pts.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    const line = ctx.createLinearGradient(-150, 0, 400, 0);
    line.addColorStop(0, 'rgba(255,255,255,0)');
    line.addColorStop(.25, 'rgba(255,255,255,.85)');
    line.addColorStop(.9, 'rgba(255,255,255,.95)');
    line.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.save();
    ctx.shadowColor = 'rgba(20,190,140,.55)';
    ctx.shadowBlur = 9;
    ctx.strokeStyle = line;
    ctx.lineWidth = 2;
    ctx.stroke();
    for (const [px, py] of PEAKS) {
      const [x, y] = lift([px, py]), near = Math.exp(-(((x - scan) / 40) ** 2));
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(x, y, 3 + 1.8 * near, 0, 7);
      ctx.fill();
    }
    ctx.restore();
  }
  function pulses(t) {
    for (let k = 0; k < 3; k++) {
      const p = ((t * .2 + k / 3) % 1), rx = 175 + 185 * p, fade = Math.sin(Math.PI * p) ** 1.4;
      ctx.strokeStyle = 'rgba(64,232,176,' + (.62 * fade).toFixed(3) + ')';
      ctx.lineWidth = 3.2 - 1.8 * p;
      ctx.beginPath();
      ctx.ellipse(385, 289, rx, rx * .08, 0, 0, 7);
      ctx.stroke();
    }
    const g = ctx.createRadialGradient(385, 289, 20, 385, 289, 330), beat = .13 + .05 * Math.sin(t * 1.6);
    g.addColorStop(0, 'rgba(45,220,165,' + beat.toFixed(3) + ')');
    g.addColorStop(1, 'rgba(45,220,165,0)');
    ctx.save();
    ctx.translate(0, 289);
    ctx.scale(1, .085);
    ctx.translate(0, -289);
    ctx.fillStyle = g;
    ctx.fillRect(40, -40, 700, 660);
    ctx.restore();
  }
  function current(t) {
    const n = cable.length - 1, dot = (x, y, r, a) => {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(214,255,240,' + a + ')');
      g.addColorStop(.35, 'rgba(58,240,176,' + a * .75 + ')');
      g.addColorStop(1, 'rgba(30,220,150,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, 7);
      ctx.fill();
    };
    // A faint live line keeps the cable readable between packets.
    ctx.strokeStyle = 'rgba(70,240,180,.28)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    cable.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    ctx.stroke();
    let arrival = 0;
    for (let k = 0; k < 5; k++) {
      const head = (t * .23 + k / 5) % 1;
      arrival += Math.exp(-(1 - head) / .05);
      const visible = Math.min(1, head / .05) * Math.min(1, (1 - head) / .02);
      for (let j = 14; j >= 0; j--) {
        const at = Math.round(n * (head - j * .0052));
        if (at < 0) continue;
        const [x, y] = cable[at], a = visible * (1 - j / 15) ** 1.7;
        dot(x, y, j ? 4.6 - j * .16 : 8.5, a * (j ? .55 : 1));
      }
    }
    dot(541, 171, 17 + 7 * Math.min(1, arrival), .3 + .35 * Math.min(1, arrival));
    // Light travelling down the charger's edge.
    const led = 52 + (t * 70) % 260, g = ctx.createLinearGradient(0, led - 46, 0, led + 10);
    g.addColorStop(0, 'rgba(120,255,205,0)');
    g.addColorStop(.85, 'rgba(190,255,230,.95)');
    g.addColorStop(1, 'rgba(120,255,205,0)');
    ctx.save();
    ctx.beginPath();
    ctx.rect(844, 50, 8, 220);
    ctx.clip();
    ctx.strokeStyle = g;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(848, 50);
    ctx.lineTo(848, 270);
    ctx.stroke();
    ctx.restore();
  }
  return {
    // The same node is reused, so leaving and returning never reloads the picture.
    attach(host) {
      if (!node) build();
      host.append(node);
      size();
      draw();
      run();
      return node;
    },
    stop() { cancelAnimationFrame(raf); },
    get playing() { return playing; },
    get clock() { return clock; }
  };
})();
