/* Orthographic software renderer. Each bay, vehicle, charger and cable is a scene object. */
const COLORS = ['#ecf0ed', '#7d9caa', '#384952', '#c9d5ce', '#a8cfbf', '#a8afb4'];

function advanceReplay(time, elapsedMs, speed) {
  return Math.min(24, time + elapsedMs * speed / 60000)
}

function vehicleState(car, time, policy, slots) {
  let goal = car.request,
    deadline = car.deadline,
    recorded = false;
  for (const [when, kwh, dep] of car.events) {
    if (when <= Math.min(time, car.dep)) {
      goal = kwh;
      deadline = dep;
      recorded = true
    }
  }
  let served = car.carry[policy] || 0,
    power = 0,
    dayEnergy = 0;
  for (const [hour, kwh] of slots) {
    const stop = Math.min(hour + 1, car.dep),
      duration = stop - hour;
    if (duration <= 0) continue;
    const energy = kwh * Math.min(1, Math.max(0, (time - hour) / duration));
    served += energy;
    dayEnergy += energy;
    if (hour <= time && time < stop) power = kwh / duration;
  }
  const connected = car.arr <= time && time < car.dep,
    remaining = Math.max(0, goal - served);
  const state = time < car.arr ? 'Upcoming' : !connected ? (remaining > .001 ? 'Departed · unmet' : 'Departed · complete') : power > .001 ? 'Charging' : remaining <= .001 ? 'Complete' : 'Waiting';
  return {
    goal,
    deadline,
    recorded,
    served,
    power,
    dayEnergy,
    remaining,
    connected,
    state,
    progress: goal ? Math.min(100, 100 * served / goal) : 100
  };
}

function garageRenderer(canvas, low = false) {
  const ctx = canvas.getContext('2d');
  let scale = 1,
    ox, oy, hit = [],
    zoom = 1,
    portrait = false;

  function P(x, y, z = 0) {
    return portrait ? [ox + (.42 * x - y) * scale, oy + (.34 * x + .09 * y - z) * scale] : [ox + (x - .58 * y) * scale, oy + (.18 * x + .54 * y - z) * scale]
  }

  function poly(pts, color, stroke = null, width = 1) {
    ctx.beginPath();
    pts.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = width;
      ctx.stroke()
    }
  }

  function face(coords, c, s = null) {
    poly(coords.map(p => P(...p)), c, s)
  }

  function floor(x, y, w, l, z, c) {
    face([
      [x, y, z],
      [x + w, y, z],
      [x + w, y + l, z],
      [x, y + l, z]
    ], c)
  }

  function box(x, y, w, l, h, z, top, front, side) {
    floor(x, y, w, l, z + h, top);
    face([
      [x + w, y, z + h],
      [x + w, y + l, z + h],
      [x + w, y + l, z],
      [x + w, y, z]
    ], side);
    face([
      [x, y + l, z + h],
      [x + w, y + l, z + h],
      [x + w, y + l, z],
      [x, y + l, z]
    ], front)
  }

  function path(points, color, width = 1, dash = []) {
    ctx.save();
    ctx.beginPath();
    points.map(p => P(...p)).forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    ctx.strokeStyle = color;
    ctx.lineWidth = width * scale;
    ctx.setLineDash(dash);
    ctx.stroke();
    ctx.restore()
  }

  function text(x, y, z, str, size, color) {
    let [u, v] = P(x, y, z);
    ctx.font = '600 ' + size * scale + 'px Segoe UI';
    ctx.textAlign = 'center';
    ctx.fillStyle = color;
    ctx.fillText(str, u, v)
  }

  function wallText(x, y, z, str, size) {
    const [u, v] = P(x, y, z);
    ctx.save();
    ctx.transform(1, .18, 0, 1, u, v);
    ctx.fillStyle = '#285951';
    ctx.font = 'bold ' + size * scale + 'px Segoe UI';
    ctx.fillText(str, 0, 0);
    ctx.restore()
  }

  function car(x, y, paint, select = false) {
    const pt = (a, b, c) => P(x + a, y + b, c);
    const shell = [
      [-.64, -1.99],
      [.63, -1.99],
      [.86, -1.83],
      [.94, -1.45],
      [.98, .99],
      [.92, 1.55],
      [.73, 1.91],
      [.47, 2.01],
      [-.48, 2.01],
      [-.76, 1.9],
      [-.93, 1.55],
      [-.98, -1.40],
      [-.86, -1.82]
    ];
    const tint = (hex, f) => '#' + hex.slice(1).match(/../g).map(v => Math.round(Math.min(255, parseInt(v, 16) * f)).toString(16).padStart(2, '0')).join('');
    if (!low) {
      ctx.save();
      ctx.shadowBlur = scale * .2;
      ctx.shadowColor = '#26352e77';
      poly(shell.map(([a, b]) => pt(a + .10, b + .12, .01)), '#65756c66');
      ctx.restore()
    }
    // Tapered bumper, beltline and bonnet rings. Draw the two visible faces.
    const rings = [
      [.22, .90, .97],
      [.36, 1, 1],
      [.62, 1, .975],
      [.74, .92, .91]
    ];
    for (let n = 1; n < rings.length; n++) {
      const [az, ax, ay] = rings[n - 1], [bz, bx, by] = rings[n];
      for (let i = 0; i < shell.length; i++) {
        const a = shell[i],
          b = shell[(i + 1) % shell.length],
          dx = b[0] - a[0],
          dy = b[1] - a[1];
        if (dy - dx * .75 <= 0) continue;
        const shade = n === 1 ? .59 : n === 2 ? .83 : .95;
        poly([pt(a[0] * ax, a[1] * ay, az), pt(b[0] * ax, b[1] * ay, az), pt(b[0] * bx, b[1] * by, bz), pt(a[0] * bx, a[1] * by, bz)], tint(paint, shade));
      }
    }
    poly(shell.map(([a, b]) => pt(a * .92, b * .91, .74)), tint(paint, 1.04));
    for (const wheel of [-1.23, 1.24]) {
      const [wx, wy] = pt(.96, wheel, .29), rx = portrait ? .29 : .205, tilt = portrait ? .025 : -.28;
      for (const [r, c] of [
          [1, '#263034'],
          [.68, '#909ca0'],
          [.48, '#536168'],
          [.23, '#c1cbcb']
        ]) {
        ctx.fillStyle = c;
        ctx.beginPath();
        ctx.ellipse(wx, wy, r * rx * scale, r * .32 * scale, tilt, 0, Math.PI * 2);
        ctx.fill()
      }
    }
    const glass = '#374d58',
      back = [pt(-.76, -1.42, .75), pt(.78, -1.42, .75), pt(.62, -.70, 1.19), pt(-.60, -.70, 1.19)];
    poly(back, '#60747b');
    poly([pt(.78, -1.42, .75), pt(.88, -.83, .76), pt(.87, .73, .77), pt(.70, .49, 1.18), pt(.62, -.70, 1.19)], glass);
    poly([pt(-.60, -.70, 1.19), pt(.62, -.70, 1.19), pt(.70, .49, 1.18), pt(-.64, .49, 1.18)], tint(paint, 1.08));
    poly([pt(-.64, .49, 1.18), pt(.70, .49, 1.18), pt(.87, .73, .77), pt(.78, 1.17, .75), pt(-.77, 1.17, .75)], '#4d6570');
    poly([pt(-.63, .52, 1.17), pt(-.23, .52, 1.17), pt(.44, 1.13, .77), pt(.02, 1.13, .77)], '#779094');
    path([
      [x + .86, y - .08, .76],
      [x + .67, y - .11, 1.18]
    ], '#a2b0ad', .052);
    path([
      [x + .83, y - 1.22, .74],
      [x + .91, y - .80, .74],
      [x + .91, y + .79, .74]
    ], '#a8b4b4', .028);
    path([
      [x + .97, y - .08, .60],
      [x + .97, y - .05, .32]
    ], tint(paint, .58), .017);
    for (const b of [-.62, .52]) path([
      [x + .96, y + b, .62],
      [x + .96, y + b + .18, .62]
    ], '#a0aeae', .035);
    box(x + .82, y + .64, .18, .19, .10, .76, paint, tint(paint, .79), tint(paint, .62));
    path([
      [x - .51, y + 1.96, .42],
      [x + .53, y + 1.96, .42]
    ], '#435455', .065);
    for (const a of [-1, 1]) {
      poly([pt(a * .48, 1.82, .704), pt(a * .80, 1.65, .711), pt(a * .84, 1.60, .63), pt(a * .49, 1.86, .632)], '#f1f6dd');
      path([
        [x + a * .74, y - 1.81, .58],
        [x + a * .90, y - 1.52, .58]
      ], '#ba5e52', .055)
    }
    if (select) path([
      [x - 1.16, y - 2.2, .04],
      [x + 1.16, y - 2.2, .04],
      [x + 1.16, y + 2.2, .04],
      [x - 1.16, y + 2.2, .04],
      [x - 1.16, y - 2.2, .04]
    ], '#008b70', .14)
  }

  function draw(cars, time, deck, sel, stations, preferred) {
    let w = canvas.clientWidth,
      h = Math.max(230, Math.min(440, w * .49, innerHeight * (innerHeight < 850 ? .36 : .43)));
    let dpr = Math.min(devicePixelRatio, low ? 1 : 2);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.height = h + 'px'
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    scale = Math.min(w / 40.5, h / 19.7) * zoom;
    ox = w / 2 - 8.7 * scale;
    oy = h / 2 - 5.35 * scale;
    hit = [];
    if (!low) {
      ctx.save();
      ctx.shadowColor = '#23393155';
      ctx.shadowBlur = scale * .7;
      ctx.shadowOffsetY = scale * .4;
      floor(-.6, -.7, 28.6, 17.8, -.5, '#b5bdb7');
      ctx.restore()
    }
    box(-.6, -.7, 28.6, 17.8, .45, -.45, '#d7dcd6', '#adb6ae', '#9ba69e');
    floor(0, 0, 27, 16, 0, '#b9c2be');
    box(0, -.45, 27, .42, .67, 0, '#e5eae4', '#d5dbd3', '#adb8ae');
    box(0, -.45, 27, .42, .55, 2.35, '#f2f4ed', '#d5dbd3', '#adb8ae');
    box(0, -.45, 6, .42, 2.38, 0, '#eceee8', '#c7d0ca', '#adb8ae');
    wallText(.65, -.01, 1.58, 'CALTECH', .64);
    wallText(.65, -.01, .94, 'GARAGE 01', .45);
    box(.35, -.04, 5.5, .035, .14, .38, '#218278', '#198578', '#198578');
    for (let x = 0; x < 27; x += 3) {
      box(x, -.5, .35, .65, 2.55, 0, '#edf0eb', '#c4cec4', '#9ba99f');
      if (!low) {
        box(x + .52, -.10, 2.25, .45, .52, 0, '#9fada0', '#d6dcd2', '#a9b5aa');
        for (let j = 0; j < 6; j++) {
          let [u, v] = P(x + .65 + j * .32, .06, .76 + (j % 3) * .09);
          ctx.fillStyle = ['#728c6d', '#93a581', '#809777'][j % 3];
          ctx.beginPath();
          ctx.arc(u, v, .28 * scale, 0, 7);
          ctx.fill()
        }
      }
    }
    for (let r = 0; r < 2; r++)
      for (let j = 0; j < 9; j++) {
        let bay = deck * 18 + r * 9 + j;
        if (bay >= stations.length) continue;
        let x = j * 3,
          y = r ? 10.4 : .65;
        floor(x + .14, y, 2.75, 4.9, .01, bay === sel ? '#d1e6d8' : '#c4ccc6');
        floor(x + .09, y, .075, 5, .02, '#fbfcf6');
        floor(x + .09, r ? y : y + 4.94, 2.9, .07, .02, '#f4f6ef');
        box(x + .87, r ? 15.02 : 1.02, 1.3, .24, .11, 0, '#b8a37c', '#887958', '#ab936c');
        text(x + 1.5, r ? 9.96 : 6.19, .03, String(bay + 1).padStart(2, '0'), .55, '#53685e');
        hit.push({
          bay,
          poly: [
            [x, y],
            [x + 3, y],
            [x + 3, y + 5],
            [x, y + 5]
          ].map(p => P(...p))
        })
      }
    for (let x = 1; x < 26; x += 5) {
      floor(x, 7.87, 2, .11, .02, '#eff3ec');
      face([
        [x + 2, 7.55, .02],
        [x + 2.6, 7.94, .02],
        [x + 2, 8.33, .02]
      ], '#eff3ec')
    }
    for (let r = 0; r < 2; r++)
      for (let j = 0; j < 9; j++) {
        let bay = deck * 18 + r * 9 + j;
        if (bay >= stations.length) continue;
        let x = j * 3 + 1.49,
          y = r ? 12.75 : 3.35,
          py = r ? 15.48 : .34;
        const v = cars.find(v => v.id === preferred && v.bay === bay && v.s.connected) || cars.find(v => v.bay === bay && v.s.connected) || cars.find(v => v.bay === bay && time >= v.dep && time < v.dep + .025);
        let active = v && v.s.power > .001;
        box(x - .68, py, .44, .44, 1.5, 0, '#b6d6c9', '#31877b', '#1c665f');
        box(x - .63, py + .44, .34, .03, .45, .85, '#253e3e', '#263c3c', '#263c3c');
        if (active) {
          let route = [
            [.0, 14.5, .045],
            [.6, 14.5, .045],
            [.6, py, .045],
            [x - .50, py, .045],
            [x - .5, y, .05]
          ];
          path(route, '#178c77', .13);
          if (!low) {
            ctx.lineDashOffset = -time * 160;
            path(route, '#a9ffe5', .075 + .045 * Math.min(1, v.s.power / 6.6), [scale * .22, scale * .35]);
            ctx.lineDashOffset = 0
          }
        }
        if (v) {
          let ease = t => t * t * (3 - 2 * t),
            entry = low ? 1 : ease(Math.min(1, Math.max(0, (time - v.arr) / .025))),
            exit = low ? 0 : ease(Math.min(1, Math.max(0, (time - v.dep) / .025)));
          const lane = r ? 9 : 7;
          let cy = lane + (y - lane) * entry * (1 - exit);
          car(x, cy, COLORS[bay % COLORS.length], bay === sel);
          let col = active ? '#058374' : v.s.state === 'Waiting' ? '#ca8b32' : v.s.state.includes('unmet') ? '#bc5146' : '#559060';
          hit.unshift({
            bay,
            poly: [
              [x - .82, cy - 1.4, .75],
              [x + .78, cy - 1.4, 1.2],
              [x + .96, cy + 1.8, .64],
              [x - .80, cy + 1.8, .56]
            ].map(p => P(...p))
          });
          let [u, z] = P(x, cy, 1.60);
          ctx.fillStyle = col;
          ctx.beginPath();
          ctx.arc(u, z, .18 * scale, 0, 7);
          ctx.fill();
          if (entry === 1 && !exit) path([
            [x - .51, py + .22, 1],
            [x - .96, (py + y) / 2, .22],
            [x - .85, y - .8, .58]
          ], '#465852', .075);
          if (bay === sel) {
            ctx.font = '600 11px Segoe UI';
            const label = 'EV ' + v.id.slice(0, 5).toUpperCase() + ' · ' + Math.round(v.s.progress) + '%',
              bw = ctx.measureText(label).width + 14;
            ctx.fillStyle = '#fff';
            ctx.strokeStyle = col;
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.roundRect(u - bw / 2, z - 25, bw, 19, 5);
            ctx.fill();
            ctx.stroke();
            ctx.textAlign = 'center';
            ctx.fillStyle = '#19483e';
            ctx.fillText(label, u, z - 12)
          }
        }
      }
    box(-.55, 13, 1.2, 2.3, 2, 0, '#cbd9cf', '#93a49b', '#758a80');
    text(.05, 15.36, 1.1, 'ϟ', .87, '#fff');
    for (let k = 0; k < 5; k++) path([
      [-.42, 15.32, .72 + k * .16],
      [.47, 15.32, .72 + k * .16]
    ], '#5c7569', .045);
    for (let x = 0; x < 27; x += 6) box(x, 16.1, 3.4, .24, .47, 0, '#dce2da', '#b3bfb3', '#95a798')
  }

  function preview(bay) {
    portrait = true;
    const w = canvas.clientWidth,
      h = 91,
      d = Math.min(devicePixelRatio, 2);
    canvas.width = w * d;
    canvas.height = h * d;
    ctx.setTransform(d, 0, 0, d, 0, 0);
    scale = Math.min(w / 5.2, 46);
    ox = w / 2;
    oy = h * .76;
    car(0, 0, COLORS[bay % COLORS.length]);
    portrait = false
  }
  return {
    draw,
    preview,
    pick(px, py) {
      return hit.find(({
        poly: p
      }) => {
        let inside = false;
        for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
          if ((p[i][1] > py) !== (p[j][1] > py) && px < (p[j][0] - p[i][0]) * (py - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) inside = !inside
        }
        return inside
      })?.bay
    },
    setLow(v) {
      low = v
    },
    setZoom(v) {
      zoom = v
    }
  };
}
