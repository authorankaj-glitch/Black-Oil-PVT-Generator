/*
 * PhaseWiz - Black-Oil PVT Generator
 * Copyright (c) 2026 Ankaj Kumar Sinha. PolyForm Noncommercial License 1.0.0 (see LICENSE).
 *
 * phase3d.js -- the 3D phase diagram of the EOS study. Every point of the
 * surface is a flash of the study's own equation of state: pressure,
 * temperature, liquid volume fraction and molar volume. Drawn as plain SVG
 * (no 3D library).
 *
 *   compute(model, env, opts) -> data   (no DOM; used by the tests)
 *   view(data, opts) -> element         (rotatable drawing with its controls)
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./eos.js'), require('./eosmodel.js'));
  else root.PVTPhase3D = factory(root.PVTEos, root.PVTEosModel);
})(typeof self !== 'undefined' ? self : this, function (E, EM) {
  'use strict';

  var N_TWO = 14, N_ABOVE = 7, N_BELOW = 3, FT3_TO_M3KMOL = 0.0624280;

  /* Liquid volume fraction and molar volume (ft3/lbmol, shifted) at (tF, p). */
  function state(m, tF, p, tCrit) {
    var f = EM.flashTP(m, m.mix, tF, p);
    if (f.single) {
      var ph = f.L || f.V;
      /* one phase: called liquid below the critical temperature, gas above */
      /* a low-density single phase below Tc is gas under the lower dew line */
      var gas = ph.Z > 0.75 && ph.rho < 12;
      return { p: p, L: tF < tCrit && !gas ? 1 : 0, v: ph.v, two: false };
    }
    var vl = (1 - f.beta) * f.L.v, vv = f.beta * f.V.v;
    return { p: p, L: vl / (vl + vv), v: vl + vv, two: true };
  }

  function span(a, b, n) {
    var out = [];
    for (var i = 0; i <= n; i++) out.push(a * Math.pow(b / a, i / n));
    return out;
  }

  /* One isotherm: below the two-phase band, inside it, above it. */
  function column(m, tF, band, pMin, pMax, tCrit, pNose) {
    var lo = band ? Math.max(band.lo, pMin) : pNose, hi = band ? Math.min(Math.max(band.hi, pMin), pMax) : pNose;
    var two = [], i;
    /* crowd the samples towards both edges of the band, where the surface bends */
    for (i = 0; i <= N_TWO; i++) {
      var s = 0.5 - 0.5 * Math.cos(Math.PI * i / N_TWO);
      var p = lo + (hi - lo) * s;
      var inside = i === 0 ? lo * 1.001 : i === N_TWO ? hi * 0.999 : p;
      var q = state(m, tF, band ? inside : p, tCrit);
      q.p = p;
      two.push(q);
    }
    var above = span(hi, pMax, N_ABOVE).map(function (p, k) { var q = state(m, tF, k ? p : p * 1.002, tCrit); q.p = p; return q; });
    var below = span(pMin, lo, N_BELOW).map(function (p, k) { var q = state(m, tF, k === N_BELOW ? p * 0.998 : p, tCrit); q.p = p; return q; });
    return { t: tF, band: band ? { lo: band.lo, hi: band.hi } : null, below: below, two: two, above: above };
  }

  /*
   * opts: { tRes (degF), pRes (psia), nT }
   * env: E.envelope(model.mix) -- gives the critical point and cricondentherm.
   */
  function compute(m, env, opts) {
    opts = opts || {};
    var tct = env.tct, found = env.critFound !== false;
    /* no bubble-to-dew turn in the envelope: the critical point lies outside it */
    var atRes = E.satPressure(m.mix, opts.tRes || 200, 12000);
    var tc = found ? env.crit.t : (atRes && atRes.kind === 'bubble' ? 1e4 : -1e4);
    var tMin = Math.max(40, Math.min(100, (opts.tRes || 200) - 80));
    var tMax = Math.min(1100, Math.max(tct + 120, (opts.tRes || 200) + 120));
    var nT = opts.nT || 32, temps = [];
    for (var i = 0; i <= nT; i++) temps.push(tMin + (tMax - tMin) * i / nT);
    /* sharpen the critical point and the nose */
    [tc - 1.5, tc + 1.5, tct - 1].forEach(function (t) { if (t > tMin && t < tMax) temps.push(t); });
    temps.sort(function (a, b) { return a - b; });
    var bands = temps.map(function (t) { return t > tct ? null : E.satPressure(m.mix, t, 12000); });
    bands = bands.map(function (b) { return b ? { lo: b.lo, hi: b.p } : null; });
    var top = 0;
    bands.forEach(function (b) { if (b) top = Math.max(top, b.hi); });
    var pMax = Math.min(12000, Math.max(top * 1.3, (opts.pRes || 0) * 1.1, 2000));
    pMax = Math.ceil(pMax / 500) * 500;
    var pMin = Math.max(100, Math.round(pMax * 0.04));
    var last = null;
    bands.forEach(function (b) { if (b) last = b; });
    var pNose = last ? Math.min(pMax, Math.max(pMin, Math.sqrt(last.lo * last.hi))) : pMin * 2;
    var cols = temps.map(function (t, k) { return column(m, t, bands[k], pMin, pMax, tc, pNose); });
    return { cols: cols, tc: tc, crit: found ? { t: tc, p: env.crit.p, v: EM.phase(m, m.mix.z, tc + 0.5, env.crit.p).v } : null,
             tct: tct, tMin: tMin, tMax: tMax, pMin: pMin, pMax: pMax, model: m };
  }

  /* The depletion path at a temperature: flashes from pMax down to pMin. */
  function path(data, tF) {
    var m = data.model, b = E.satPressure(m.mix, tF, 12000), psat = b ? b.p : null, pts = [];
    var ps = [];
    for (var i = 0; i <= 8; i++) ps.push(data.pMax - (data.pMax - (psat || data.pMin)) * i / 8);
    if (psat) for (i = 1; i <= 24; i++) ps.push(psat - (psat - data.pMin) * i / 24);
    ps.forEach(function (p) {
      var q = state(m, tF, psat && Math.abs(p - psat) < 1e-6 ? p * 1.001 : p, data.tc);
      q.p = p;
      pts.push(q);
    });
    return { t: tF, psat: psat, kind: b ? b.kind : null, points: pts };
  }

  /* ------------------------------------------------------------ drawing */

  var MODES = {
    liq: { name: 'P–T–Liquid volume %', keys: ['T', 'L', 'P'], front: 'P–T', side: 'P–Liquid', top: 'T–Liquid' },
    ptv: { name: 'P–T vs V (volume vertical)', keys: ['T', 'P', 'V'], front: 'V–T', side: 'V–P', top: 'P–T' },
    vtp: { name: 'V–T vs P (pressure vertical)', keys: ['T', 'V', 'P'], front: 'P–T', side: 'P–V', top: 'V–T' }
  };

  function niceTicks(a, b, n) {
    var raw = (b - a) / n, mag = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10));
    var step = [1, 2, 2.5, 5, 10].map(function (k) { return k * mag; }).filter(function (s) { return s >= raw; })[0];
    var out = [];
    for (var v = Math.ceil(a / step) * step; v <= b + 1e-9; v += step) out.push(v);
    return out;
  }

  function colour(L) {
    var g = [244, 166, 92], o = [52, 100, 168];
    return 'rgb(' + g.map(function (v, i) { return Math.round(v + (o[i] - v) * L); }).join(',') + ')';
  }

  /*
   * Axes for a mode. units: { t(degF), tInv, tLabel, p(psia), pLabel,
   * metric (bool) }.
   */
  function axes(data, u) {
    var vAll = [];
    data.cols.forEach(function (c) { c.below.concat(c.two, c.above).forEach(function (q) { vAll.push(q.v); }); });
    var vMin = Math.min.apply(null, vAll) * 0.9, vMax = Math.max.apply(null, vAll) * 1.05, vk = u.metric ? FT3_TO_M3KMOL : 1;
    var lin = function (a, b) { return function (v) { return (v - a) / (b - a); }; };
    var tA = u.t(data.tMin), tB = u.t(data.tMax), pB = u.p(data.pMax);
    var lnA = Math.log(vMin * vk), lnB = Math.log(vMax * vk);
    var vTicks = [];
    [0.01, 0.1, 1, 10, 100].forEach(function (d) { [1, 2, 5].forEach(function (k) { var t = k * d; if (t >= vMin * vk && t <= vMax * vk) vTicks.push(t); }); });
    return {
      T: { name: 'Temperature, ' + u.tLabel, n: function (s) { return lin(tA, tB)(u.t(s.t)); }, ticks: niceTicks(tA, tB, 4), at: lin(tA, tB), fmt: function (v) { return String(Math.round(v)); } },
      P: { name: 'Pressure, ' + u.pLabel, n: function (s) { return u.p(s.p) / pB; }, ticks: niceTicks(0, pB, 4), at: function (v) { return v / pB; }, fmt: function (v) { return String(Math.round(v)); } },
      L: { name: 'Liquid volume', n: function (s) { return s.L; }, ticks: [0, 0.5, 1], at: function (v) { return v; }, fmt: function (v) { return v * 100 + ' %'; } },
      V: { name: 'Molar volume, ' + (u.metric ? 'm³/kmol' : 'ft³/lbmol') + ' (log)', n: function (s) { return (Math.log(s.v * vk) - lnA) / (lnB - lnA); },
           ticks: vTicks, at: function (v) { return (Math.log(v) - lnA) / (lnB - lnA); }, fmt: function (v) { return String(+v.toPrecision(2)); } }
    };
  }

  /* SVG markup of the diagram for a view. o: { mode, yaw, pitch, tRes, path, showPath, showProj, units } */
  function markup(data, o) {
    var AX = axes(data, o.units), md = MODES[o.mode] || MODES.liq;
    var ax = AX[md.keys[0]], ay = AX[md.keys[1]], az = AX[md.keys[2]];
    var a = o.yaw * Math.PI / 180, ph = o.pitch * Math.PI / 180;
    var cosA = Math.cos(a), sinA = Math.sin(a), cosP = Math.cos(ph), sinP = Math.sin(ph);
    function cube(x0, y0, z0) {
      var x = (x0 - 0.5) * 1.25, y = y0 - 0.5, z = (z0 - 0.5) * 0.95;
      var X = x * cosA - y * sinA, D = x * sinA + y * cosA;
      return [400 + X * 440, 320 - (z * cosP + D * sinP) * 440, D * cosP - z * sinP];
    }
    function pr(t, s) { var w = { t: t, p: s.p, L: s.L, v: s.v }; return cube(ax.n(w), ay.n(w), az.n(w)); }
    function d(pts, close) { return 'M' + pts.map(function (q) { return q[0].toFixed(1) + ' ' + q[1].toFixed(1); }).join('L') + (close ? 'Z' : ''); }
    function depth(pts) { return pts.reduce(function (s, q) { return s + q[2]; }, 0) / pts.length; }
    var back = [], items = [], labels = [];
    function line(list, pts, stroke, sw, dash, lift) {
      list.push({ z: depth(pts) - (lift || 0), s: '<path d="' + d(pts) + '" fill="none" style="stroke:' + stroke + '" stroke-width="' + sw + '"' +
        (dash ? ' stroke-dasharray="' + dash + '"' : '') + ' stroke-linecap="round"/>' });
    }
    function label(q, text, strong, dx, dy) {
      labels.push('<text x="' + (q[0] + (dx || 0)).toFixed(1) + '" y="' + (q[1] + (dy || 0)).toFixed(1) + '" class="' + (strong ? 'p3-title' : 'p3-tick') + '">' + text + '</text>');
    }

    /* walls, grid and axis labels */
    var yFar = cosA >= 0 ? 1 : 0, xFar = sinA >= 0 ? 1 : 0, yNear = 1 - yFar, xNear = 1 - xFar;
    function grid(p, q) { line(back, [cube.apply(null, p), cube.apply(null, q)], 'var(--border)', 1); }
    ax.ticks.forEach(function (t) { var v = ax.at(t); grid([v, 0, 0], [v, 1, 0]); grid([v, yFar, 0], [v, yFar, 1]); });
    ay.ticks.forEach(function (t) { var v = ay.at(t); grid([0, v, 0], [1, v, 0]); grid([xFar, v, 0], [xFar, v, 1]); });
    az.ticks.forEach(function (t) { var v = az.at(t); grid([0, yFar, v], [1, yFar, v]); grid([xFar, 0, v], [xFar, 1, v]); });
    var faceOn = Math.abs(sinA) < 0.2, sideOn = Math.abs(cosA) < 0.2, flat = o.pitch > 75;
    if (!sideOn) {
      ax.ticks.forEach(function (t) { label(cube(ax.at(t), yNear, 0), ax.fmt(t), false, 0, 18); });
      label(cube(0.5, yNear, 0), ax.name, true, 0, 40);
    }
    if (!faceOn) {
      var side = flat && Math.abs(sinA) < 0.2;
      ay.ticks.forEach(function (t) { label(cube(side ? 0 : xNear, ay.at(t), 0), ay.fmt(t), false, side ? -26 : 0, side ? 4 : 18); });
      label(cube(side ? 0 : xNear, 0.5, 0), ay.name, true, 0, side ? -16 : 40);
    } else if (flat) {
      ay.ticks.forEach(function (t) { label(cube(0, ay.at(t), 0), ay.fmt(t), false, -26, 4); });
      label(cube(0, 1, 0), ay.name, true, 0, -14);
    }
    if (!flat) {
      var c = [[0, 0], [1, 0], [0, 1], [1, 1]].map(function (k) { return { k: k, q: cube(k[0], k[1], 0) }; }).sort(function (m, n) { return m.q[0] - n.q[0]; })[0].k;
      az.ticks.forEach(function (t, i) { if (i || az.at(t) > 0.05) label(cube(c[0], c[1], az.at(t)), az.fmt(t), false, -24, 4); });
      label(cube(c[0], c[1], 1), az.name, true, 0, -12);
    }

    /* the surface, isotherm to isotherm */
    function quad(t0, a0, a1, t1, b0, b1) {
      /* in the liquid-volume view, single-phase liquid and gas are not joined above the critical point */
      if (o.mode === 'liq' && !a0.two && !b0.two && a0.L !== b0.L) return;
      var pts = [pr(t0, a0), pr(t1, b0), pr(t1, b1), pr(t0, a1)];
      var col = colour((a0.L + a1.L + b0.L + b1.L) / 4);
      items.push({ z: depth(pts), s: '<path d="' + d(pts, true) + '" fill="' + col + '" stroke="' + col + '" stroke-width="0.8" stroke-linejoin="round"/>' });
    }
    var cols = data.cols;
    for (var i = 0; i + 1 < cols.length; i++) {
      var A = cols[i], B = cols[i + 1];
      ['below', 'two', 'above'].forEach(function (k) {
        for (var j = 0; j + 1 < A[k].length; j++) quad(A.t, A[k][j], A[k][j + 1], B.t, B[k][j], B[k][j + 1]);
      });
      /* bubble (liquid side) and dew (gas side) lines, and the lower dew line */
      if (A.band && B.band) {
        [[A.two[N_TWO], B.two[N_TWO]], [A.two[0], B.two[0]]].forEach(function (e, k) {
          if (e[0].p <= data.pMin * 1.001 || e[0].p >= data.pMax) return;
          var bubble = k === 0 && A.t < data.tc;
          var s0 = { p: e[0].p, v: e[0].v, L: bubble ? 1 : 0 }, s1 = { p: e[1].p, v: e[1].v, L: bubble ? 1 : 0 };
          if (k === 0 && A.t < data.tc && B.t > data.tc) return;
          line(items, [pr(A.t, s0), pr(B.t, s1)], bubble ? 'var(--p3-bubble)' : 'var(--p3-dew)', 3.5, null, 0.02);
        });
        /* lines of constant liquid volume */
        [0.2, 0.4, 0.6, 0.8].forEach(function (q) {
          var cross = [];
          for (var j = 0; j < N_TWO; j++) {
            var corners = [[A.t, A.two[j]], [B.t, B.two[j]], [B.t, B.two[j + 1]], [A.t, A.two[j + 1]]];
            var hit = [];
            for (var e = 0; e < 4; e++) {
              var u0 = corners[e], u1 = corners[(e + 1) % 4], l0 = u0[1].L, l1 = u1[1].L;
              if ((l0 - q) * (l1 - q) >= 0 || !u0[1].two || !u1[1].two) continue;
              var f = (q - l0) / (l1 - l0);
              hit.push(pr(u0[0] + f * (u1[0] - u0[0]), { p: u0[1].p + f * (u1[1].p - u0[1].p), v: u0[1].v + f * (u1[1].v - u0[1].v), L: q }));
            }
            if (hit.length === 2) cross.push(hit);
          }
          cross.forEach(function (h) { line(items, h, '#ffffff', 1, null, 0.01); });
        });
      }
    }

    /* depletion path at the reservoir temperature */
    var P = o.path, marks = [];
    function dot(q, fill) { return '<circle cx="' + q[0].toFixed(1) + '" cy="' + q[1].toFixed(1) + '" r="6" style="fill:' + fill + '" stroke="#ffffff" stroke-width="2"/>'; }
    if (o.showPath && P) {
      for (var j = 0; j + 1 < P.points.length; j++) {
        var s0 = P.points[j], s1 = P.points[j + 1];
        line(items, [pr(P.t, s0), pr(P.t, s1)], 'var(--p3-path)', s0.two || s1.two ? 4 : 2.5, s0.two || s1.two ? null : '6 5', 0.05);
      }
      if (P.psat) {
        var at = P.points[8], qp = pr(P.t, { p: P.psat, v: at.v, L: P.kind === 'bubble' ? 1 : 0 });
        marks.push(dot(qp, 'var(--p3-path)'));
        label(qp, P.kind === 'bubble' ? 'Pb' : 'Pd', true, -18, -9);
      }
    }
    if (data.crit && data.tc > data.tMin && data.tc < data.tMax) {
      var cv = { p: data.crit.p, v: data.crit.v };
      var cp = pr(data.tc, { p: cv.p, v: cv.v, L: 0.5 });
      if (o.mode === 'liq') line(items, [pr(data.tc, { p: cv.p, v: cv.v, L: 0 }), pr(data.tc, { p: cv.p, v: cv.v, L: 1 })], 'var(--text-primary)', 1.6, '3 4', 0.03);
      marks.push(dot(cp, 'var(--text-primary)'));
      label(cp, 'Critical', true, 0, -13);
    }

    /* shadow of the two-phase outline on the back wall */
    if (o.showProj) {
      var up = [], down = [];
      cols.forEach(function (col) {
        if (!col.band) return;
        [[up, col.two[N_TWO]], [down, col.two[0]]].forEach(function (e) {
          var w = { t: col.t, p: e[1].p, L: e[1].L, v: e[1].v };
          e[0].push(cube(ax.n(w), yFar, az.n(w)));
        });
      });
      var out = up.concat(down.reverse());
      if (out.length > 3) back.push({ z: 0, s: '<path d="' + d(out, true) + '" class="p3-shadow"/>' });
    }
    items.sort(function (m, n) { return n.z - m.z; });
    var all = back.map(function (q) { return q.s; }).concat(items.map(function (q) { return q.s; }), marks, labels);
    return all.join('');
  }

  /*
   * The diagram with its controls.
   * opts: { tRes, units, fmtT, fmtP, state (kept between redraws: mode, yaw,
   *         pitch, tRes, showPath, showProj) }
   */
  function view(data, opts) {
    var st = opts.state, doc = document;
    st.mode = MODES[st.mode] ? st.mode : 'liq';
    if (typeof st.yaw !== 'number') st.yaw = -35;
    if (typeof st.pitch !== 'number') st.pitch = 24;
    if (typeof st.showPath !== 'boolean') st.showPath = true;
    if (typeof st.showProj !== 'boolean') st.showProj = true;
    var tRes = typeof st.tRes === 'number' && st.tRes >= data.tMin && st.tRes <= data.tMax ? st.tRes : opts.tRes;
    var cur = path(data, tRes);

    function make(tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
    var box = make('div', 'p3');
    var figure = make('div', 'p3-figure');
    var svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 -35 800 725');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', '3D phase diagram. Drag, or use the Rotate and Tilt sliders, to turn it.');
    svg.setAttribute('tabindex', '0');
    figure.appendChild(svg);
    figure.appendChild(make('p', 'hint p3-hint', 'Drag to rotate (or use the arrow keys)'));
    var side = make('div', 'p3-controls');
    box.appendChild(figure); box.appendChild(side);

    var queued = false;
    function draw() {
      if (queued) return;
      queued = true;
      (window.requestAnimationFrame || setTimeout)(function () {
        queued = false;
        svg.innerHTML = markup(data, { mode: st.mode, yaw: st.yaw, pitch: st.pitch, path: cur, showPath: st.showPath, showProj: st.showProj, units: opts.units });
      });
    }
    function field(text, control) { var l = make('label', 'p3-field'); var s = make('span', null, text); l.appendChild(s); l.appendChild(control); side.appendChild(l); return s; }
    function range(min, max, step, value) { var r = make('input'); r.type = 'range'; r.min = min; r.max = max; r.step = step; r.value = value; return r; }

    var sel = make('select');
    Object.keys(MODES).forEach(function (k) { var o = make('option', null, MODES[k].name); o.value = k; sel.appendChild(o); });
    sel.value = st.mode;
    field('Axes', sel);
    var presets = make('div', 'p3-presets');
    var buttons = [['3D', -35, 24], ['front', 0, 0], ['side', -90, 0], ['top', 0, 90]].map(function (v) {
      var b = make('button', null, v[0]); b.type = 'button';
      b.addEventListener('click', function () { turn(v[1], v[2]); });
      presets.appendChild(b); return b;
    });
    side.appendChild(presets);
    function names() { ['front', 'side', 'top'].forEach(function (k, i) { buttons[i + 1].textContent = MODES[st.mode][k]; }); }
    var yaw = range(-180, 180, 1, st.yaw), pitch = range(0, 90, 1, st.pitch);
    field('Rotate', yaw); field('Tilt', pitch);
    function turn(y, p) {
      st.yaw = Math.round(Math.max(-180, Math.min(180, y))); st.pitch = Math.round(Math.max(0, Math.min(90, p)));
      yaw.value = st.yaw; pitch.value = st.pitch; draw();
    }
    var temp = range(Math.ceil(data.tMin), Math.floor(data.tMax), 1, Math.round(tRes));
    var tempText = field('', temp);
    function check(text, key) {
      var l = make('label', 'switch'), c = make('input'); c.type = 'checkbox'; c.checked = st[key];
      c.addEventListener('change', function () { st[key] = c.checked; draw(); });
      l.appendChild(c); l.appendChild(doc.createTextNode(' ' + text)); side.appendChild(l);
    }
    check('Depletion path at this temperature', 'showPath');
    check('Envelope shadow on the back wall', 'showProj');
    var reset = make('button', 'ghost', 'Back to reservoir temperature'); reset.type = 'button';
    side.appendChild(reset);
    var read = make('div', 'p3-read');
    side.appendChild(read);
    function describe() {
      tempText.textContent = 'Temperature of the path: ' + opts.fmtT(cur.t) + (Math.abs(cur.t - opts.tRes) < 0.5 ? ' (reservoir)' : ' (what-if)');
      reset.hidden = Math.abs(cur.t - opts.tRes) < 0.5;
      read.textContent = '';
      var a = make('div', null, (cur.psat ? (cur.kind === 'bubble' ? 'Bubble point: ' : 'Dew point: ') + opts.fmtP(cur.psat) : 'Single phase at every pressure at this temperature'));
      read.appendChild(a);
      read.appendChild(make('div', null, data.crit ? 'Critical point: ' + opts.fmtT(data.crit.t) + ', ' + opts.fmtP(data.crit.p) : 'Critical point: outside the temperature range calculated'));
      [['p3-k-bubble', 'Bubble line'], ['p3-k-dew', 'Dew line'], ['p3-k-path', 'Depletion path (dashed: single phase)']].forEach(function (k) {
        var row = make('div', 'p3-key'); row.appendChild(make('i', k[0])); row.appendChild(doc.createTextNode(k[1])); read.appendChild(row);
      });
      read.appendChild(make('div', 'p3-key p3-scale', 'Surface colour: orange all gas → blue all liquid; white lines every 20 %'));
    }
    sel.addEventListener('change', function () { st.mode = sel.value; names(); turn(-35, 24); });
    yaw.addEventListener('input', function () { turn(+yaw.value, st.pitch); });
    pitch.addEventListener('input', function () { turn(st.yaw, +pitch.value); });
    temp.addEventListener('change', function () { st.tRes = +temp.value; cur = path(data, st.tRes); describe(); draw(); });
    reset.addEventListener('click', function () { delete st.tRes; cur = path(data, opts.tRes); temp.value = Math.round(opts.tRes); describe(); draw(); });
    var drag = null;
    svg.addEventListener('pointerdown', function (e) { drag = [e.clientX, e.clientY, st.yaw, st.pitch]; if (svg.setPointerCapture) svg.setPointerCapture(e.pointerId); });
    svg.addEventListener('pointermove', function (e) { if (drag) turn(drag[2] + (e.clientX - drag[0]) * 0.4, drag[3] + (e.clientY - drag[1]) * 0.3); });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (n) { svg.addEventListener(n, function () { drag = null; }); });
    svg.addEventListener('keydown', function (e) {
      var k = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, 5], ArrowDown: [0, -5] }[e.key];
      if (k) { e.preventDefault(); turn(st.yaw + k[0], st.pitch + k[1]); }
    });
    names(); describe(); draw();
    return box;
  }

  return { compute: compute, path: path, markup: markup, view: view, state: state, MODES: MODES };
});
