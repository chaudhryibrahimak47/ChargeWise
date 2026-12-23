/* ChargeWise chart kit. A chart is described by a plain object; hover, keyboard reading, drag-to-zoom,
   resizing and number tables work the same way everywhere. Charts never listen to the wheel,
   and vertical touch drags always scroll the page. */
const chartOf = new WeakMap();
let chartCount = 0;
const chartSizes = new ResizeObserver(entries => {
  for (const e of entries) {
    const c = chartOf.get(e.target);
    if (c && (Math.abs(e.contentRect.width - c.width) > .5 || (c.spec.fill && Math.abs(e.contentRect.height - c.height) > .5))) c.draw();
  }
});

/* spec: { height, margin, x:{domain,ticks}, y:{domain,unit,ticks,format}, marks:[], snap:[x], read(i), click(i),
           zoom, onZoom(domain), onBrush([a,b]), onPoint(i), onClear(), onDraw(view), label, fill }
   With fill, the chart takes the free height of its flex column. */
function chart(host, spec) {
  if (typeof host === 'string') host = $(host);
  let c = chartOf.get(host);
  if (!c) {
    c = new Chart(host);
    chartOf.set(host, c);
    chartSizes.observe(host);
  }
  c.set(spec);
  return c;
}

class Chart {
  constructor(host) {
    this.host = host;
    this.id = 'c' + ++chartCount;
    this.view = null;
    this.at = -1;
    this.paths = new Map();
    host.classList.add('chart');
    host.setAttribute('role', 'group');
    host.setAttribute('aria-roledescription', 'chart');
    host.addEventListener('keydown', e => this.key(e));
    host.addEventListener('blur', () => this.clear());
  }
  set(spec) {
    const old = this.spec;
    this.spec = spec;
    if (old && (old.x.domain[0] !== spec.x.domain[0] || old.x.domain[1] !== spec.x.domain[1])) this.view = null;
    this.host.classList.toggle('fill', Boolean(spec.fill));
    this.host.setAttribute('aria-label', spec.label ?? '');
    if (spec.snap?.length) this.host.tabIndex = 0;
    else this.host.removeAttribute('tabindex');
    this.draw(true);
  }
  get domain() { return this.view ?? this.spec.x.domain; }

  draw(morph) {
    const { spec, host } = this, w = host.clientWidth;
    if (!w) return;
    this.width = w;
    const h = this.height = spec.fill ? host.clientHeight : typeof spec.height === 'function' ? spec.height(w) : spec.height,
      m = this.margin = { l: 44, r: 14, t: 26, b: 30, ...spec.margin },
      [x0, x1] = this.domain, [y0, y1] = spec.y.domain,
      right = w - m.r, bottom = h - m.b,
      X = this.X = v => m.l + (v - x0) / (x1 - x0) * (right - m.l),
      Y = this.Y = v => bottom - (v - y0) / (y1 - y0) * (bottom - m.t);
    this.right = right;
    this.bottom = bottom;
    const yTicks = Array.isArray(spec.y.ticks) ? spec.y.ticks : niceTicks(y0, y1, spec.y.ticks ?? 5), format = spec.y.format ?? (v => trim(v, 2)),
      next = new Map(), defs = [], back = [], front = [];
    for (const mark of spec.marks) if (mark) this.paint(mark, ['callout', 'dots', 'rule', 'text'].includes(mark.type) ? front : back, defs, next);
    const grid = spec.y.hide ? '' : yTicks.map(t => '<line class="' + (t === 0 ? 'base' : 'grid') + '" x1="' + m.l + '" x2="' + right + '" y1="' + Y(t).toFixed(1) + '" y2="' + Y(t).toFixed(1) + '"/><text class="tick" x="' + (m.l - 8) + '" y="' + Y(t).toFixed(1) + '" dy=".32em" text-anchor="end">' + format(t) + '</text>').join('');
    const xTicks = (spec.x.ticks?.(x0, x1, right - m.l) ?? []).filter(t => t.at >= x0 - 1e-6 && t.at <= x1 + 1e-6).map(t => {
      const x = X(t.at), edge = x < m.l + 14 && !spec.x.center ? 'start' : x > right - 14 && !spec.x.center ? 'end' : 'middle';
      return (t.line ? '<line class="grid" x1="' + x.toFixed(1) + '" x2="' + x.toFixed(1) + '" y1="' + m.t + '" y2="' + bottom + '"/>' : '') + '<text class="tick' + (t.strong ? ' strong' : '') + '" x="' + (edge === 'start' ? m.l : edge === 'end' ? right : x).toFixed(1) + '" y="' + (bottom + 19) + '" text-anchor="' + edge + '">' + esc(t.label) + '</text>' + (t.sub ? '<text class="tick" x="' + x.toFixed(1) + '" y="' + (bottom + 34) + '" text-anchor="' + edge + '">' + esc(t.sub) + '</text>' : '');
    }).join('');
    host.innerHTML = '<svg width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" aria-hidden="true"><defs><clipPath id="' + this.id + '"><rect x="' + (m.l - 1) + '" y="0" width="' + (right - m.l + 2) + '" height="' + (bottom + 2) + '"/></clipPath>' + defs.join('') + '</defs>' +
      (spec.y.unit ? '<text class="unit" x="' + (spec.y.hide ? m.l : spec.y.start ? 0 : m.l - 8) + '" y="' + (m.t - 13) + '" text-anchor="' + (spec.y.hide || spec.y.start ? 'start' : 'end') + '">' + esc(spec.y.unit) + '</text>' : '') +
      '<g class="zones" clip-path="url(#' + this.id + ')">' + back.filter(s => s.zone).map(s => s.svg).join('') + '</g>' + grid + xTicks +
      '<g clip-path="url(#' + this.id + ')">' + back.filter(s => !s.zone).map(s => s.svg).join('') + '</g><g class="front">' + front.map(s => s.svg).join('') + '</g>' +
      '<line class="now" y1="' + m.t + '" y2="' + bottom + '" visibility="hidden"/><g class="hover" visibility="hidden"><line y1="' + m.t + '" y2="' + bottom + '"/><g></g></g><rect class="brush" y="' + m.t + '" height="' + (bottom - m.t) + '" visibility="hidden"/></svg>';
    const svg = this.svg = host.firstElementChild;
    if (morph && !calm.matches && this.paths.size) $$('path[data-key]', svg).forEach(p => {
      const was = this.paths.get(p.dataset.key), now = p.getAttribute('d');
      // Same number of curve commands means the shape can glide from the old forecast to the new one.
      if (was && was !== now && was.replace(/[^A-Z]/g, '') === now.replace(/[^A-Z]/g, '')) p.animate([{ d: 'path("' + was + '")' }, { d: 'path("' + now + '")' }], { duration: 320, easing: 'cubic-bezier(.3,.7,.2,1)' });
    });
    this.paths = next;
    if (spec.snap?.length) this.bind(svg);
    if (this.now !== undefined) this.cursor(this.now);
    if (this.at >= 0) this.at = -1;
    spec.onDraw?.(this.view);
  }

  paint(k, out, defs, next) {
    const { X, Y, id, bottom, margin: m } = this, [x0, x1] = this.domain, clip = pts => {
      // Drop far-away points while zoomed, but keep one neighbour on each side so lines reach the edge.
      if (!this.view) return pts;
      const a = pts.findIndex(p => p.x >= x0), b = pts.findLastIndex(p => p.x <= x1);
      return a < 0 || b < 0 ? [] : pts.slice(Math.max(0, a - 1), b + 2);
    };
    const add = (svg, zone) => out.push({ svg, zone }), n = defs.length;
    if (k.type === 'raw') add(k.draw(X, Y));
    else if (k.type === 'zone') {
      const a = X(Math.max(k.x0, x0)), b = X(Math.min(k.x1, x1));
      if (b <= a) return;
      let fill = k.fill;
      if (k.fade) {
        fill = 'url(#' + id + 'z' + n + ')';
        defs.push('<linearGradient id="' + id + 'z' + n + '" x1="0" x2="0" y1="0" y2="1"><stop stop-color="' + k.fill + '" stop-opacity="' + (k.from ?? .3) + '"/><stop offset="1" stop-color="' + k.fill + '" stop-opacity="1"/></linearGradient>');
      }
      add('<rect class="' + (k.cls ?? '') + '" x="' + a.toFixed(1) + '" y="' + m.t + '" width="' + (b - a).toFixed(1) + '" height="' + (bottom - m.t) + '" fill="' + fill + '"' + (k.opacity ? ' opacity="' + k.opacity + '"' : '') + '/>' + (k.label && b - a > 44 ? '<text class="zone-label" x="' + ((a + b) / 2).toFixed(1) + '" y="' + (m.t + 14) + '" text-anchor="middle"' + (k.ink ? ' style="fill:' + k.ink + '"' : '') + '>' + esc(k.label) + '</text>' : ''), true);
    } else if (k.type === 'band') {
      const pts = clip(k.points), draw = k.smooth ? smoothPath : straightPath;
      if (!pts.length) return;
      const hi = draw(pts, X, Y, 'hi'), lo = draw([...pts].reverse(), X, Y, 'lo');
      this.push(add, next, k, hi + 'L' + lo.slice(1) + 'Z', 'fill="' + k.fill + '"' + (k.opacity ? ' fill-opacity="' + k.opacity + '"' : ''));
    } else if (k.type === 'line' || k.type === 'area') {
      const runs = segments(k.points).map(clip).filter(r => r.length), draw = k.smooth ? smoothPath : straightPath, columns = Math.max(60, this.right - m.l);
      if (k.type === 'area') {
        defs.push('<linearGradient id="' + id + 'a' + n + '" x1="0" x2="0" y1="0" y2="1"><stop stop-color="' + k.color + '" stop-opacity="' + (k.from ?? .28) + '"/><stop offset="1" stop-color="' + k.color + '" stop-opacity="' + (k.to ?? .02) + '"/></linearGradient>');
        const zero = Y(Math.max(0, this.spec.y.domain[0])).toFixed(1);
        for (const r of runs) if (r.length > 1) {
          const t = thin(r, columns);
          add('<path d="' + draw(t, X, Y) + 'L' + X(t.at(-1).x).toFixed(1) + ',' + zero + 'L' + X(t[0].x).toFixed(1) + ',' + zero + 'Z" fill="url(#' + id + 'a' + n + ')"/>');
        }
        return;
      }
      const d = runs.filter(r => r.length > 1).map(r => draw(thin(r, columns), X, Y)).join('');
      if (d) this.push(add, next, k, d, 'fill="none" stroke="' + k.color + '" stroke-width="' + (k.width ?? 2) + '"' + (k.dash ? ' stroke-dasharray="' + k.dash + '"' : '') + ' stroke-linejoin="round" stroke-linecap="' + (k.dash ? 'butt' : 'round') + '"' + (k.opacity ? ' opacity="' + k.opacity + '"' : ''));
      // A single measured hour between two gaps would vanish as a line, so draw it as a point.
      for (const r of runs) if (r.length === 1) add('<circle cx="' + X(r[0].x).toFixed(1) + '" cy="' + Y(r[0].y).toFixed(1) + '" r="2.6" fill="' + k.color + '"/>');
    } else if (k.type === 'bars') {
      const wide = Math.max(1, Math.min(k.max ?? 24, (X(1) - X(0)) * (k.ratio ?? .72))), zero = Y(0);
      // Hatching says "incomplete" and keeps the colour of the series it belongs to.
      const hatches = [...new Set(k.points.filter(p => p.hatch).map(p => p.color ?? k.color))];
      hatches.forEach((color, i) => defs.push('<pattern id="' + id + 'h' + n + i + '" width="6.500" height="6.500" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6.500" height="6.500" fill="#f1faf7"/><rect width="2.800" height="6.500" fill="' + color + '"/></pattern>'));
      const svg = [];
      k.points.forEach((p, i) => {
        if (!ok(p.y) || p.x < x0 - .6 || p.x > x1 + .6) return;
        const x = X(p.x) - wide / 2 + (k.shift ?? 0) * wide, y = Y(p.y), up = p.y >= 0, tall = Math.max(p.y === 0 ? 0 : 1.2, Math.abs(zero - y)), r = Math.min(4, wide / 2, tall), top = up ? zero - tall : zero, end = up ? zero : zero + tall;
        if (!tall) return;
        const d = up ? 'M' + x.toFixed(1) + ',' + end.toFixed(1) + 'V' + (top + r).toFixed(1) + 'q0,' + -r + ' ' + r + ',' + -r + 'h' + (wide - 2 * r).toFixed(1) + 'q' + r + ',0 ' + r + ',' + r + 'V' + end.toFixed(1) + 'Z'
          : 'M' + x.toFixed(1) + ',' + top.toFixed(1) + 'V' + (end - r).toFixed(1) + 'q0,' + r + ' ' + r + ',' + r + 'h' + (wide - 2 * r).toFixed(1) + 'q' + r + ',0 ' + r + ',' + -r + 'V' + top.toFixed(1) + 'Z';
        svg.push('<path class="bar" data-i="' + i + '" d="' + d + '" fill="' + (p.hatch ? 'url(#' + id + 'h' + n + hatches.indexOf(p.color ?? k.color) + ')' : p.color ?? k.color) + '"' + (p.hatch ? ' stroke="' + (p.color ?? k.color) + '" stroke-width="1"' : '') + '/>' + (p.label ? '<text class="bar-label" x="' + X(p.x).toFixed(1) + '" y="' + (up ? top - 7 : end + 14).toFixed(1) + '" text-anchor="middle">' + esc(p.label) + '</text>' : ''));
      });
      add(svg.join(''));
    } else if (k.type === 'rug') {
      // Short marks under a long series, where full-height shading would hide the data.
      add(k.spans.map(s => '<rect x="' + X(s.x0).toFixed(1) + '" y="' + (bottom - 1) + '" width="' + Math.max(1.4, X(s.x1) - X(s.x0)).toFixed(1) + '" height="5" fill="' + k.color + '"/>').join(''));
    } else if (k.type === 'dots') {
      for (const p of k.points) if (ok(p.y) && p.x >= x0 && p.x <= x1) {
        const x = X(p.x).toFixed(1), y = Y(p.y).toFixed(1), r = k.r ?? 5;
        add((k.pulse ? '<circle class="pulse" cx="' + x + '" cy="' + y + '" r="' + r + '" fill="' + k.color + '"/>' : '') + (k.shape === 'diamond' ? '<path d="M' + x + ',' + (y - r - 1) + 'l' + (r + 1) + ',' + (r + 1) + 'l' + -(r + 1) + ',' + (r + 1) + 'l' + -(r + 1) + ',' + -(r + 1) + 'Z" fill="' + k.color + '" stroke="#fff" stroke-width="2"/>' : '<circle cx="' + x + '" cy="' + y + '" r="' + r + '" fill="' + (k.ring ? '#fff' : k.color) + '" stroke="' + (k.ring ? k.color : '#fff') + '" stroke-width="2"/>'));
      }
    } else if (k.type === 'rule') {
      if (k.x !== undefined) {
        if (k.x < x0 || k.x > x1) return;
        const x = X(k.x), wide = k.label ? k.label.length * 6.6 + 18 : 0, left = clamp(k.side === 'left' ? x - wide - 4 : k.side === 'right' ? x + 4 : x - wide / 2, m.l, this.right - wide);
        add('<line x1="' + x.toFixed(1) + '" x2="' + x.toFixed(1) + '" y1="' + (k.label && !k.side ? m.t - 1 : m.t) + '" y2="' + bottom + '" stroke="' + k.color + '" stroke-width="1.6" stroke-dasharray="' + (k.dash ?? '5 4') + '"/>' + (k.label ? '<g class="chip-label"><rect x="' + left.toFixed(1) + '" y="' + (m.t - 23) + '" width="' + wide.toFixed(1) + '" height="22" rx="6"/><text x="' + (left + wide / 2).toFixed(1) + '" y="' + (m.t - 8) + '" text-anchor="middle">' + esc(k.label) + '</text></g>' : ''));
      } else {
        const y = Y(k.y);
        add('<line x1="' + m.l + '" x2="' + this.right + '" y1="' + y.toFixed(1) + '" y2="' + y.toFixed(1) + '" stroke="' + k.color + '" stroke-width="1.5" stroke-dasharray="' + (k.dash ?? '6 4') + '"/>' + (k.label ? '<text class="rule-label" x="' + (k.start ? m.l + 6 : this.right - 4) + '" y="' + (y - 7).toFixed(1) + '" text-anchor="' + (k.start ? 'start' : 'end') + '">' + esc(k.label) + '</text>' : ''));
      }
    } else if (k.type === 'text') {
      for (const p of k.points) add('<text class="point-label' + (p.strong ? ' strong' : '') + '" x="' + (X(p.x) + (p.dx ?? 0)).toFixed(1) + '" y="' + (Y(p.y) + (p.dy ?? 0)).toFixed(1) + '" text-anchor="' + (p.anchor ?? 'start') + '">' + esc(p.text) + '</text>');
    } else if (k.type === 'callout') {
      if (k.x < x0 || k.x > x1) return;
      const x = X(k.x), y = Y(k.y), wide = k.text.length * 7.1 + 22, left = clamp(x - wide / 2, m.l + 2, this.right - wide - 2), top = k.below ? Math.min(y + (k.drop ?? 17), bottom - 30) : Math.max(1, y - 43);
      if (k.below) add('<g class="callout">' + (k.drop > 24 ? '<line class="stem" x1="' + x.toFixed(1) + '" x2="' + x.toFixed(1) + '" y1="' + (y + 7).toFixed(1) + '" y2="' + (top - 6).toFixed(1) + '"/>' : '') + '<path d="M' + (x - 6).toFixed(1) + ',' + (top + .5).toFixed(1) + 'l6,-7l6,7Z"/><rect x="' + left.toFixed(1) + '" y="' + top.toFixed(1) + '" width="' + wide.toFixed(1) + '" height="27" rx="7"/><path class="lip" d="M' + (x - 5).toFixed(1) + ',' + (top + 1.4).toFixed(1) + 'h10"/><text x="' + (left + wide / 2).toFixed(1) + '" y="' + (top + 18).toFixed(1) + '" text-anchor="middle">' + esc(k.text) + '</text></g>');
      else add('<g class="callout"><path d="M' + (x - 6).toFixed(1) + ',' + (top + 26.5) + 'l6,7l6,-7Z"/><rect x="' + left.toFixed(1) + '" y="' + top.toFixed(1) + '" width="' + wide.toFixed(1) + '" height="27" rx="7"/><path class="lip" d="M' + (x - 5).toFixed(1) + ',' + (top + 25.6) + 'h10"/><text x="' + (left + wide / 2).toFixed(1) + '" y="' + (top + 18).toFixed(1) + '" text-anchor="middle">' + esc(k.text) + '</text></g>');
    }
  }
  push(add, next, mark, d, attributes) {
    if (mark.key) next.set(mark.key, d);
    add('<path' + (mark.key ? ' data-key="' + mark.key + '"' : '') + (mark.cls ? ' class="' + mark.cls + '"' : '') + ' d="' + d + '" ' + attributes + '/>');
  }

  /* Reading values */
  nearest(px) {
    const [x0, x1] = this.domain, x = x0 + (px - this.margin.l) / (this.right - this.margin.l) * (x1 - x0), s = this.spec.snap;
    let a = 0, b = s.length - 1;
    while (b - a > 1) { const c = (a + b) >> 1; if (s[c] < x) a = c; else b = c; }
    let i = Math.abs(s[a] - x) <= Math.abs(s[b] - x) ? a : b;
    if (s[i] < x0 && i < s.length - 1) i++;
    if (s[i] > x1 && i > 0) i--;
    return i;
  }
  point(i, tip = true) {
    const { spec, svg } = this, x = spec.snap[i], info = spec.read?.(i), g = $('.hover', svg);
    if (!info) return this.clear();
    this.at = i;
    const px = this.X(x), dots = (info.dots ?? []).filter(d => ok(d.y));
    g.setAttribute('visibility', 'visible');
    const line = $('line', g);
    line.setAttribute('x1', px);
    line.setAttribute('x2', px);
    $('g', g).innerHTML = dots.map(d => '<circle cx="' + px.toFixed(1) + '" cy="' + this.Y(d.y).toFixed(1) + '" r="4.500" fill="' + d.color + '" stroke="#fff" stroke-width="2"/>').join('');
    $$('.bar.on', svg).forEach(b => b.classList.remove('on'));
    $('.bar[data-i="' + (info.bar ?? i) + '"]', svg)?.classList.add('on');
    if (tip) {
      const r = svg.getBoundingClientRect(), y = dots.length ? Math.min(...dots.map(d => this.Y(d.y))) : this.margin.t + 30;
      showTip(r.left + px, r.top + y, info);
    }
    spec.onPoint?.(i);
    return info;
  }
  clear() {
    if (!this.svg) return;
    this.at = -1;
    $('.hover', this.svg)?.setAttribute('visibility', 'hidden');
    $$('.bar.on', this.svg).forEach(b => b.classList.remove('on'));
    hideTip();
    this.spec.onClear?.();
  }
  // A marker that stays, such as the simulator clock.
  cursor(x) {
    this.now = x;
    const line = this.svg && $('.now', this.svg);
    if (!line) return;
    if (x === undefined) return line.setAttribute('visibility', 'hidden');
    const [x0, x1] = this.domain, show = x >= x0 && x <= x1;
    line.setAttribute('visibility', show ? 'visible' : 'hidden');
    if (show) { line.setAttribute('x1', this.X(x)); line.setAttribute('x2', this.X(x)); }
  }

  bind(svg) {
    let start = null, brushing = false;
    const brush = $('.brush', svg), { spec } = this;
    svg.classList.toggle('clickable', Boolean(spec.click));
    const place = e => e.clientX - svg.getBoundingClientRect().left;
    svg.onpointerdown = e => {
      if (e.button) return;
      start = { px: place(e), id: e.pointerId };
      brushing = false;
    };
    svg.onpointermove = e => {
      const px = place(e);
      if (start && spec.zoom && e.pointerId === start.id && Math.abs(px - start.px) > 7) {
        if (!brushing) {
          brushing = true;
          svg.setPointerCapture(e.pointerId);
          this.clear();
        }
        const a = clamp(Math.min(px, start.px), this.margin.l, this.right), b = clamp(Math.max(px, start.px), this.margin.l, this.right);
        brush.setAttribute('visibility', 'visible');
        brush.setAttribute('x', a);
        brush.setAttribute('width', b - a);
        return;
      }
      if (px < this.margin.l - 8 || px > this.right + 8) return this.clear();
      const i = this.nearest(px);
      if (i !== this.at || tipBox.hidden) this.point(i);
    };
    const release = e => {
      if (!start) return;
      const from = start.px, to = place(e);
      start = null;
      brush.setAttribute('visibility', 'hidden');
      if (brushing) {
        brushing = false;
        const [x0, x1] = this.domain, value = p => x0 + (clamp(p, this.margin.l, this.right) - this.margin.l) / (this.right - this.margin.l) * (x1 - x0);
        const picked = [value(Math.min(from, to)), value(Math.max(from, to))];
        spec.onBrush ? spec.onBrush(picked) : this.zoomTo(picked);
      } else if (spec.click && to >= this.margin.l - 8 && to <= this.right + 8) spec.click(this.nearest(to));
    };
    svg.onpointerup = release;
    svg.onpointercancel = () => { start = null; brushing = false; brush.setAttribute('visibility', 'hidden'); };
    svg.onpointerleave = () => { if (!brushing) this.clear(); };
    svg.ondblclick = () => { if (spec.zoom && !spec.onBrush) this.reset(); };
  }
  key(e) {
    const { spec } = this, step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (e.ctrlKey || e.metaKey || e.altKey || !spec.snap?.length) return;
    if (step) {
      e.preventDefault();
      const [x0, x1] = this.domain, first = spec.snap.findIndex(x => x >= x0), last = spec.snap.findLastIndex(x => x <= x1);
      const info = this.point(this.at < 0 ? (step > 0 ? first : last) : clamp(this.at + step, first, last));
      if (info) say([info.title, ...(info.rows ?? []).map(r => r.name + ' ' + r.value), info.note].filter(Boolean).join('. '));
    } else if (e.key === 'Enter' && spec.click && this.at >= 0) { e.preventDefault(); spec.click(this.at); }
    else if (e.key === 'Escape' && this.at >= 0) { e.preventDefault(); this.clear(); }
    else if (spec.zoom && !spec.onBrush) {
      if (e.key === '+' || e.key === '=') this.zoomBy(.6);
      else if (e.key === '-') this.zoomBy(1 / .6);
      else if (e.key === '0') this.reset();
    }
  }

  /* Zoom is always explicit: drag across the plot, use the buttons, or press + and −. */
  zoomTo([a, b], animate = true) {
    const [lo, hi] = this.spec.x.domain, least = Math.min(this.spec.zoom?.min ?? (hi - lo) / 60, hi - lo);
    if (b - a < least) { const c = (a + b) / 2; a = c - least / 2; b = c + least / 2; }
    if (a < lo) { b += lo - a; a = lo; }
    if (b > hi) { a -= b - hi; b = hi; }
    a = Math.max(lo, a);
    const goal = b - a >= hi - lo - 1e-9 ? null : [a, b], from = this.domain, to = goal ?? [lo, hi], began = performance.now(), token = this.tween = {};
    this.clear();
    const step = now => {
      if (this.tween !== token || !this.host.isConnected) return;
      const t = Math.min(1, (now - began) / 260), k = 1 - (1 - t) ** 3;
      this.view = t < 1 ? [from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k] : goal;
      this.draw();
      if (t < 1) requestAnimationFrame(step);
      else this.spec.onZoom?.(this.view);
    };
    if (animate && !calm.matches && this.spec.snap.length < 3000) requestAnimationFrame(step);
    else { this.view = goal; this.draw(); this.spec.onZoom?.(goal); }
  }
  zoomBy(k) {
    const [a, b] = this.domain, c = this.at >= 0 ? this.spec.snap[this.at] : (a + b) / 2;
    this.zoomTo([c - (c - a) * k, c + (b - c) * k]);
  }
  reset() { this.zoomTo(this.spec.x.domain); }
}

/* Buttons that act on one chart. */
function chartTools(slot, getChart, { zoom = true, table } = {}) {
  slot.classList.add('chart-tools');
  const b = (id, name, text) => '<button type="button" class="icon-btn" data-do="' + id + '" aria-label="' + text + '" data-hint="' + text + '">' + icon(name) + '</button>';
  slot.innerHTML = (zoom ? b('in', 'plus', 'Zoom in') + b('out', 'minus', 'Zoom out') + b('reset', 'reset', 'Reset view') : '') + (table ? b('table', 'table', 'Show the numbers') : '');
  slot.onclick = e => {
    const act = e.target.closest('[data-do]')?.dataset.do;
    if (act === 'in') getChart().zoomBy(.6);
    if (act === 'out') getChart().zoomBy(1 / .6);
    if (act === 'reset') getChart().reset();
    if (act === 'table') openTable(table());
  };
}

/* Axis labels for real time. Sub-day steps show hours, with the date at local midnight. */
function timeTicks(from, to, width, gap = 74) {
  const room = Math.max(3, Math.floor(width / gap)), hours = (to - from) / HOUR, out = [], step = [1, 2, 3, 6, 12, 24].find(s => hours / s <= room);
  if (step) {
    for (let ms = Math.ceil(from / HOUR) * HOUR; ms <= to; ms += HOUR) {
      const at = local(ms);
      if (at.hour % step === 0) out.push({ at: ms, label: at.hour ? hourName(at.hour) : shortDate(at.date), strong: !at.hour });
    }
    return out;
  }
  const days = hours / 24, every = [2, 7, 14].find(s => days / s <= room);
  if (every) {
    for (let date = local(from).date, i = 0; midnight(date) < to; date = addDays(date, 1), i++)
      if (every === 2 ? i % 2 === 0 : weekdayOf(date) === 0 && (every === 7 || Math.round(Date.parse(date + 'T12:00Z') / 604800000) % 2 === 0)) out.push({ at: midnight(date), label: shortDate(date) });
    return out;
  }
  const months = [1, 2, 3].find(s => days / 30.4 / s <= room) ?? 3;
  for (let month = local(from).month, i = 0; midnight(month + '-01') < to; month = addMonths(month, 1), i++)
    if (i % months === 0) out.push({ at: Math.max(from, midnight(month + '-01')), label: MONTHS[+month.slice(5) - 1] });
  return out;
}

/* ---------- Ranked horizontal bars: real buttons, so they work with a keyboard ---------- */
function rankRows(host, { rows, rule, max, onPick, label }) {
  const top = max ?? Math.max(...rows.map(r => r.value), rule?.value ?? 0) * 1.04;
  host.innerHTML = '<ol class="rank" aria-label="' + esc(label) + '">' + rows.map(r => '<li><button type="button" class="rank-row' + (r.selected ? ' selected' : '') + '" data-id="' + esc(r.id) + '"' + (onPick ? ' aria-pressed="' + Boolean(r.selected) + '"' : ' disabled') + '><span class="rank-name">' + esc(r.name) + (r.tag ? '<em>' + esc(r.tag) + '</em>' : '') + '</span><span class="rank-track"><i style="width:' + (100 * r.value / top).toFixed(2) + '%;--c:' + r.color + '"></i>' + (rule ? '<u style="left:' + (100 * rule.value / top).toFixed(2) + '%"></u>' : '') + '</span><span class="rank-value">' + esc(r.text) + '</span></button></li>').join('') + '</ol>' + (rule ? '<p class="rank-rule"><i></i>' + esc(rule.label) + '</p>' : '');
  if (onPick) host.onclick = e => {
    const row = e.target.closest('.rank-row');
    if (row) onPick(row.dataset.id);
  };
}

/* ---------- Miniatures for cards. Every one is drawn from the numbers it stands for. ---------- */
function miniArea(values, color, { peak = -1, lines } = {}) {
  const W = 200, h = 46, top = Math.max(...values.filter(ok), 1e-9), pts = values.map((y, i) => ({ x: i, y })), X = v => 4 + v / (values.length - 1) * (W - 8), Y = v => h - 3 - v / top * (h - 12), line = smoothPath(pts.filter(p => ok(p.y)), X, Y), id = 'm' + ++chartCount;
  return '<svg class="mini" viewBox="0 0 ' + W + ' ' + h + '" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="' + id + '" x1="0" x2="0" y1="0" y2="1"><stop stop-color="' + color + '" stop-opacity=".32"/><stop offset="1" stop-color="' + color + '" stop-opacity=".03"/></linearGradient></defs><path d="' + line + 'L' + (W - 4) + ',' + h + 'L4,' + h + 'Z" fill="url(#' + id + ')"/><path d="' + line + '" fill="none" stroke="' + color + '" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>' + (lines ?? '') + '</svg>' +
    (peak >= 0 ? '<i class="mini-dot" style="left:' + (100 * X(peak) / W).toFixed(2) + '%;top:' + (100 * Y(values[peak]) / h).toFixed(2) + '%;--c:' + color + '"></i>' : '');
}
const miniBars = (values, color, hot = -1, soft = color) => {
  const top = Math.max(...values.filter(ok), 1e-9);
  return '<span class="mini-bars" aria-hidden="true">' + values.map((v, i) => '<i style="height:' + Math.max(2, 100 * (v ?? 0) / top).toFixed(1) + '%;background:' + (i === hot ? color : soft) + '"></i>').join('') + '</span>';
};
const miniStrip = (n, hot, color, soft) => '<span class="mini-strip" aria-hidden="true">' + range(n).map(i => '<i' + (i === hot ? ' class="hot"' : '') + ' style="background:' + (i === hot ? color : soft) + '"></i>').join('') + '</span>';
// Two labelled bars on one scale: a factual comparison where no trend exists.
const miniPair = (rows, unit = '') => {
  const top = Math.max(...rows.map(r => r.value), 1e-9);
  return '<span class="mini-pair" aria-hidden="true">' + rows.map(r => '<span><em>' + esc(r.name) + '</em><i><b style="width:' + (100 * r.value / top).toFixed(1) + '%;background:' + r.color + '"></b></i><strong>' + esc(r.text ?? trim(r.value)) + unit + '</strong></span>').join('') + '</span>';
};
