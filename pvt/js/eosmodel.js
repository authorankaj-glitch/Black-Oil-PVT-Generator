/*
 * PhaseWiz - Black-Oil PVT Generator
 * Copyright (c) 2026 Ankaj Kumar Sinha. PolyForm Noncommercial License 1.0.0 (see LICENSE).
 *
 * eosmodel.js -- the EOS study: a characterised, tunable cubic equation of
 * state for black oils, volatile oils and gas condensates, the laboratory
 * experiments simulated with it, regression to laboratory data, black-oil
 * tables generated from it, and compositional simulator decks.
 *
 * It sits on eos.js (Peng-Robinson / SRK fugacities, stability, flash,
 * saturation pressure and envelope) and adds, in field units:
 *
 * Characterisation  (characterize)
 *   Input: N2, CO2, H2S, C1 ... C6, single carbon numbers C7 ... Cn-1 and a
 *   plus fraction Cn+ with its MW and SG (mol %).
 *   Splitting of the plus fraction to C80 (last group lumped):
 *     Whitson (1983) three-parameter gamma, eta = 14 n - 6, alpha (default 1),
 *       beta from the plus MW;  or
 *     Pedersen et al. (1984) exponential, ln z = A + B M, honouring the plus
 *       mole fraction and MW.
 *   SCN molecular weights: Katz & Firoozabadi (1978) to C45, then 14 per
 *   carbon number above it.
 *   SCN specific gravities: Soreide (1989), SG = 0.2855 + Cf (M - 66)^0.13,
 *     Cf honouring the plus SG; boiling points Soreide (1989).
 *   Critical properties: Kesler & Lee (1976) with their acentric factor, or
 *     Riazi & Daubert (1980) with Edmister's acentric factor.
 *   Lumping to 6 - 12 components: light groups by a fixed scheme, the C7+
 *     into pseudo-components of equal weight; Tc, Pc, omega, Vc molar
 *     averages (Kay), SG by volume; binary coefficients of a group pair the
 *     mole-weighted mean of its members' pairs.
 *   Critical volume: GPSA values for N2 ... C6; Vc = Zc R Tc / Pc with
 *     Zc = 0.2918 - 0.0928 omega for the heavy fractions.
 *   Binary interaction: N2, CO2, H2S with hydrocarbons at typical published
 *     values; hydrocarbon pairs by Chueh & Prausnitz (1967),
 *     k = A [1 - (2 (Vci Vcj)^(1/6) / (Vci^(1/3) + Vcj^(1/3)))^B], A 0.18, B 6.
 *   Volume shift (Peneloux et al., 1982), s = c / b: Jhaveri & Youngren
 *     (1988) values for N2 ... C6 (PR), s = 1 - 2.258 / M^0.1823 for the
 *     heavy fractions (PR); Peneloux's Rackett correlation for SRK.
 *     The shift changes volumes and densities, not phase equilibria.
 *   Viscosity: Lohrenz, Bray & Clark (1964) with Stiel & Thodos dilute-gas
 *     viscosities and the critical volumes above.
 *
 * Experiments  (simulate)
 *   Saturation pressure; constant composition expansion (relative volume,
 *   liquid volume or dropout, Z); differential liberation (Rsd, Bod, gas Z,
 *   Bg, gravity, oil density and viscosity, residual oil at 60 degF);
 *   multistage separator test to stock-tank (GOR, Bo, API, gas gravity);
 *   constant volume depletion (liquid dropout of Vsat, cumulative gas
 *   produced, gas Z, two-phase Z); liquid and gas viscosities.
 *   Standard conditions 14.696 psia and 60 degF, 379.49 scf/lbmol.
 *
 * Regression  (regress)
 *   Staged Levenberg-Marquardt on bounded parameters: C1-heavy interaction
 *   (saturation pressure), heavy-fraction Tc, Pc, omega and volume-shift
 *   multipliers (volumetrics), heavy-fraction Vc multiplier (viscosity).
 *   Objective: weighted relative errors of the experiments entered.
 *
 * Black-oil tables from the EOS  (blackOil)
 *   Whitson & Torp (1983): the reservoir fluid is depleted (DL for oils, CVD
 *   for gases and volatile oils); at each pressure the equilibrium oil and
 *   gas are each taken through the separator train, giving Rs, Bo and the
 *   oil viscosity, and Rv, Bg and the gas viscosity; above the saturation
 *   pressure the undersaturated branch is the single-phase fluid.
 *
 * Decks  (deck)
 *   ECLIPSE E300 (also read by tNavigator) and CMG GEM component data.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./eos.js'));
  else root.PVTEosModel = factory(root.PVTEos);
})(typeof self !== 'undefined' ? self : this, function (E) {
  'use strict';

  var R = E.R, TZ = E.TZ, SCF = 379.49, BBL = 5.614583, PSC = 14.696, TSC = 60, RHO_W = 62.37, M_AIR = 28.97;
  var LIGHT = ['N2', 'CO2', 'H2S', 'C1', 'C2', 'C3', 'iC4', 'nC4', 'iC5', 'nC5', 'C6'];
  var INERT = { N2: 1, CO2: 1, H2S: 1 };
  /* critical volume, ft3/lbmol (GPSA); volume shift s for PR (Jhaveri & Youngren) */
  var VC = { N2: 1.443, CO2: 1.505, H2S: 1.564, C1: 1.590, C2: 2.370, C3: 3.250, iC4: 4.208, nC4: 4.080, iC5: 4.899, nC5: 4.870, C6: 5.929 };
  var SHIFT_PR = { N2: -0.1927, CO2: -0.0817, H2S: -0.1288, C1: -0.1595, C2: -0.1134, C3: -0.0863, iC4: -0.0844, nC4: -0.0675, iC5: -0.0608, nC5: -0.0390, C6: -0.0080 };
  /* Katz & Firoozabadi (1978) SCN MW and SG */
  var KF = { 6: [84, 0.690], 7: [96, 0.727], 8: [107, 0.749], 9: [121, 0.768], 10: [134, 0.782], 11: [147, 0.793], 12: [161, 0.804],
    13: [175, 0.815], 14: [190, 0.826], 15: [206, 0.836], 16: [222, 0.843], 17: [237, 0.851], 18: [251, 0.856], 19: [263, 0.861],
    20: [275, 0.866], 21: [291, 0.871], 22: [300, 0.876], 23: [312, 0.881], 24: [324, 0.885], 25: [337, 0.888], 26: [349, 0.892],
    27: [360, 0.896], 28: [372, 0.899], 29: [382, 0.902], 30: [394, 0.905], 31: [404, 0.909], 32: [415, 0.912], 33: [426, 0.915],
    34: [437, 0.917], 35: [445, 0.920], 36: [456, 0.922], 37: [464, 0.925], 38: [475, 0.927], 39: [484, 0.929], 40: [495, 0.931],
    41: [502, 0.933], 42: [512, 0.934], 43: [521, 0.936], 44: [531, 0.938], 45: [539, 0.940] };
  var N_MAX = 80;
  var DEFAULTS = { eos: 'PR78', split: 'whitson', alpha: 1, crit: 'keslerLee', nComp: 8, cpA: 0.18, cpB: 6, shift: true };

  function num(v) { return typeof v === 'number' && isFinite(v) ? v : null; }
  /* Katz-Firoozabadi to C45, then 14 per carbon number from C45's 539 (14 n - 4 would jump 101 at C46) */
  function mwScn(n) { return KF[n] ? KF[n][0] : n > 45 ? 539 + 14 * (n - 45) : 14 * n - 4; }
  function bisect(f, lo, hi, n) {
    var flo = f(lo);
    for (var i = 0; i < (n || 80); i++) {
      var mid = 0.5 * (lo + hi), fm = f(mid);
      if ((fm > 0) === (flo > 0)) { lo = mid; flo = fm; } else hi = mid;
    }
    return 0.5 * (lo + hi);
  }
  /* regularised lower incomplete gamma P(a, x) */
  function lnGamma(x) {
    var c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
    var y = x, t = x + 5.5, s = 1.000000000190015;
    t -= (x + 0.5) * Math.log(t);
    for (var j = 0; j < 6; j++) s += c[j] / ++y;
    return -t + Math.log(2.5066282746310005 * s / x);
  }
  function gammaP(a, x) {
    if (x <= 0) return 0;
    var gl = lnGamma(a);
    if (x < a + 1) {
      var ap = a, sum = 1 / a, del = sum;
      for (var n = 0; n < 300; n++) { ap++; del *= x / ap; sum += del; if (Math.abs(del) < Math.abs(sum) * 1e-14) break; }
      return sum * Math.exp(-x + a * Math.log(x) - gl);
    }
    var b = x + 1 - a, c = 1e300, d = 1 / b, h = d;
    for (var i = 1; i < 300; i++) {
      var an = -i * (i - a); b += 2;
      d = an * d + b; if (Math.abs(d) < 1e-300) d = 1e-300;
      c = b + an / c; if (Math.abs(c) < 1e-300) c = 1e-300;
      d = 1 / d; var dl = d * c; h *= dl;
      if (Math.abs(dl - 1) < 1e-14) break;
    }
    return 1 - Math.exp(-x + a * Math.log(x) - gl) * h;
  }

  /* ------------------------------------------------------------ input */

  /* name -> { kind: 'light' | 'scn' | 'plus', n } */
  function parseName(c) {
    var t = String(c || '').replace(/\s/g, '');
    for (var i = 0; i < LIGHT.length; i++) if (LIGHT[i].toUpperCase() === t.toUpperCase()) return { kind: 'light', c: LIGHT[i] };
    var m = /^C(\d{1,2})(\+)?$/i.exec(t);
    if (!m) return null;
    var n = +m[1];
    if (n <= 6 && !m[2]) return n === 6 ? { kind: 'light', c: 'C6' } : null;
    return { kind: m[2] ? 'plus' : 'scn', n: n };
  }

  /* Clean fluid: { name, type, tempF, rows: [{ c, z, mw, sg }] } */
  function cleanFluid(f) {
    f = f || {};
    var rows = (f.rows || []).map(function (r) { return { c: String(r.c || ''), z: num(r.z), mw: num(r.mw), sg: num(r.sg) }; })
      .filter(function (r) { return r.c && parseName(r.c) && r.z !== null && r.z >= 0; });
    return { name: String(f.name || 'Fluid'), type: f.type === 'gas' ? 'gas' : f.type === 'volatile' ? 'volatile' : 'oil',
             tempF: num(f.tempF), pRes: num(f.pRes), rows: rows, lab: f.lab || {}, sep: f.sep || null };
  }

  function validateFluid(f) {
    var e = [];
    var plus = f.rows.filter(function (r) { return parseName(r.c).kind === 'plus'; });
    if (!f.rows.length) e.push('Enter the composition (mol %).');
    if (plus.length !== 1) e.push('The composition needs exactly one plus fraction (for example C20+ or C7+) with its MW and SG.');
    else if (!(plus[0].mw > 0 && plus[0].sg > 0.5 && plus[0].sg < 1.3)) e.push('The plus fraction needs its molecular weight and specific gravity.');
    else {
      var first = parseName(plus[0].c).n;
      if (!(plus[0].mw > mwScn(first))) e.push('The molecular weight of ' + plus[0].c + ' must be above that of C' + first + ' (' + mwScn(first) + ').');
    }
    if (!(f.tempF > 32 && f.tempF < 450)) e.push('Enter the reservoir temperature.');
    var tot = f.rows.reduce(function (a, r) { return a + r.z; }, 0);
    if (!(tot > 50 && tot < 150)) e.push('The composition should add up to about 100 mol % (it adds up to ' + tot.toFixed(2) + ').');
    return e;
  }

  /* ------------------------------------------------------------ characterisation */

  function critOf(m, sg, how) {
    var tb = E.soreideTb(m, sg);
    if (how === 'riaziDaubert') {
      var tc = 24.2787 * Math.pow(tb, 0.58848) * Math.pow(sg, 0.3596), pc = 3.12281e9 * Math.pow(tb, -2.3125) * Math.pow(sg, 2.3201);
      var w = 3 / 7 * Math.log(pc / 14.696) / Math.LN10 / (tc / tb - 1) - 1;
      return { tb: tb, tc: tc, pc: pc, w: w };
    }
    var kl = E.keslerLee(tb, sg);
    return { tb: tb, tc: kl.tc, pc: kl.pc, w: kl.w };
  }

  /* Split the plus fraction Cn+ into SCN n ... N_MAX (the last lumping the
     rest). Returns [{ n, z (mol %), m }]. */
  function splitPlus(n0, z, mw, opts) {
    var ns = [];
    for (var n = n0; n <= N_MAX; n++) ns.push(n);
    var M = ns.map(mwScn);
    if (opts.split === 'pedersen') {
      var mean = function (B) {
        var w = M.map(function (m) { return Math.exp(B * (m - M[0])); }), s = 0, sm = 0;
        w.forEach(function (v, i) { s += v; sm += v * M[i]; });
        return { w: w, s: s, mean: sm / s };
      };
      var B = bisect(function (b) { return mean(b).mean - mw; }, -0.5, -1e-7, 80);
      var d = mean(B);
      return ns.map(function (k, i) { return { n: k, z: z * d.w[i] / d.s, m: M[i] }; });
    }
    var alpha = opts.alpha > 0.3 ? opts.alpha : 1, eta = 14 * n0 - 6;
    var beta = Math.max((mw - eta) / alpha, 1);
    var bounds = [eta];
    for (var i = 0; i < M.length - 1; i++) bounds.push(0.5 * (M[i] + M[i + 1]));
    bounds.push(Infinity);
    var out = [];
    for (i = 0; i < M.length; i++) {
      var a = (bounds[i] - eta) / beta, b = bounds[i + 1] === Infinity ? Infinity : (bounds[i + 1] - eta) / beta;
      var p0 = gammaP(alpha, a), p1 = b === Infinity ? 1 : gammaP(alpha, b);
      var q0 = gammaP(alpha + 1, a), q1 = b === Infinity ? 1 : gammaP(alpha + 1, b);
      var frac = p1 - p0, mbar = frac > 1e-14 ? eta + alpha * beta * (q1 - q0) / frac : M[i];
      out.push({ n: ns[i], z: z * frac, m: mbar });
    }
    /* honour the plus MW exactly by scaling the MW of the last group */
    var zt = 0, zm = 0;
    out.forEach(function (o) { zt += o.z; zm += o.z * o.m; });
    var last = out[out.length - 1];
    if (last.z > 1e-12) last.m += (mw * zt - zm) / last.z;
    return out.filter(function (o) { return o.z > 1e-12 && o.m > 0; });
  }

  /* All components before lumping: lights, SCN, split plus fraction. */
  function components(f, opts) {
    var light = [], heavy = [], plus = null;
    f.rows.forEach(function (r) {
      var p = parseName(r.c);
      if (p.kind === 'light') light.push({ c: p.c, z: r.z });
      else if (p.kind === 'scn') heavy.push({ n: p.n, z: r.z, m: r.mw || mwScn(p.n), sg: r.sg || null, measured: true });
      else plus = { n: p.n, z: r.z, m: r.mw, sg: r.sg };
    });
    var split = splitPlus(plus.n, plus.z, plus.m, opts).map(function (s) { return { n: s.n, z: s.z, m: s.m, sg: null, fromPlus: true }; });
    /* SG of the split: Soreide with Cf honouring the plus SG */
    var wsum = 0; split.forEach(function (s) { wsum += s.z * s.m; });
    var cf = bisect(function (c) {
      var inv = 0;
      split.forEach(function (s) { inv += s.z * s.m / wsum / (0.2855 + c * Math.pow(Math.max(s.m - 66, 1), 0.13)); });
      return 1 / inv - plus.sg;
    }, 0.02, 1.5, 80);
    split.forEach(function (s) { s.sg = 0.2855 + cf * Math.pow(Math.max(s.m - 66, 1), 0.13); });
    heavy.forEach(function (h) { if (!h.sg) h.sg = KF[h.n] ? KF[h.n][1] : 0.2855 + cf * Math.pow(Math.max(h.m - 66, 1), 0.13); });
    heavy = heavy.concat(split);
    var all = [];
    light.forEach(function (q) {
      var L = E.LIB[q.c];
      all.push({ c: q.c, z: q.z, m: L[0], tc: L[1], pc: L[2], w: L[3], vc: VC[q.c], light: true });
    });
    heavy.forEach(function (h) {
      var cp = critOf(h.m, h.sg, opts.crit);
      var zc = 0.2918 - 0.0928 * cp.w;
      all.push({ c: 'C' + h.n + (h.fromPlus && h.n === N_MAX ? '+' : ''), n: h.n, z: h.z, m: h.m, sg: h.sg, tb: cp.tb, tc: cp.tc, pc: cp.pc, w: cp.w,
                 vc: zc * R * cp.tc / cp.pc, heavy: true, fromPlus: !!h.fromPlus });
    });
    var tot = all.reduce(function (a, q) { return a + q.z; }, 0);
    all.forEach(function (q) { q.z = q.z / tot; });
    return { all: all, plus: plus, cf: cf };
  }

  function kijPair(a, b, opts) {
    if (a === b) return 0;
    var ia = INERT[a.c], ib = INERT[b.c];
    if (ia && ib) {
      var pr = [a.c, b.c].sort().join('-');
      return pr === 'CO2-H2S' ? 0.10 : pr === 'H2S-N2' ? 0.13 : 0;
    }
    if (ia || ib) {
      var inert = ia ? a : b, other = ia ? b : a;
      if (inert.c === 'N2') return other.c === 'C1' ? 0.025 : other.heavy ? 0.10 : 0.08;
      if (inert.c === 'CO2') return other.c === 'C1' ? 0.105 : other.heavy ? 0.115 : 0.13;
      return other.c === 'C1' ? 0.07 : 0.06;
    }
    var vi = a.vc, vj = b.vc;
    return opts.cpA * (1 - Math.pow(2 * Math.pow(vi * vj, 1 / 6) / (Math.pow(vi, 1 / 3) + Math.pow(vj, 1 / 3)), opts.cpB));
  }

  /* Light-end lumping scheme by total component count. */
  function lightGroups(nTot) {
    if (nTot >= 11) return { groups: [['N2'], ['CO2', 'H2S'], ['C1'], ['C2'], ['C3'], ['iC4', 'nC4'], ['iC5', 'nC5'], ['C6']], heavy: nTot - 8 };
    if (nTot >= 8) return { groups: [['N2', 'C1'], ['CO2', 'H2S', 'C2'], ['C3', 'iC4', 'nC4'], ['iC5', 'nC5', 'C6']], heavy: nTot - 4 };
    return { groups: [['N2', 'C1'], ['CO2', 'H2S', 'C2', 'C3'], ['iC4', 'nC4', 'iC5', 'nC5', 'C6']], heavy: nTot - 3 };
  }

  /* Volume correction (ft3/lbmol) that makes the EOS liquid density of a heavy
     fraction at 60 degF and 14.696 psia equal to its specific gravity. */
  function sgShift(q, eos) {
    var pure = { comps: [{ c: q.c, m: q.m, tc: q.tc, pc: q.pc, w: q.w }], n: 1, kij: [[0]], z: [1], eos: eos };
    return E.lnPhi(pure, [1], TSC + TZ, PSC, 'L').v - q.m / (q.sg * RHO_W);
  }

  /*
   * characterize(fluid, opts) -> model
   *   model.comps: [{ c, z, m, tc, pc, w, vc, sg, s (shift), members }],
   *   model.kij, model.mix (for eos.js), model.full (before lumping), opts.
   */
  function characterize(fluid, options) {
    var f = cleanFluid(fluid), opts = {};
    for (var k in DEFAULTS) opts[k] = options && options[k] !== undefined ? options[k] : DEFAULTS[k];
    opts.nComp = Math.max(6, Math.min(12, Math.round(opts.nComp)));
    var errs = validateFluid(f);
    if (errs.length) return { errors: errs, fluid: f, opts: opts };
    var C = components(f, opts), all = C.all;
    var lg = lightGroups(opts.nComp);
    var groups = [];
    lg.groups.forEach(function (names) {
      var mem = all.filter(function (q) { return q.light && names.indexOf(q.c) >= 0 && q.z > 0; });
      if (mem.length) groups.push({ name: mem.map(function (q) { return q.c; }).join('+'), mem: mem, heavy: false });
    });
    /* heavy pseudo-components of equal weight */
    var hv = all.filter(function (q) { return q.heavy; }), wt = 0;
    hv.forEach(function (q) { wt += q.z * q.m; });
    var nh = Math.max(1, Math.min(lg.heavy, hv.length)), cur = [], acc = 0, kk = 0;
    hv.forEach(function (q, i) {
      cur.push(q); acc += q.z * q.m / wt;
      if ((acc >= (kk + 1) / nh - 1e-9 && kk < nh - 1 && hv.length - i - 1 >= nh - kk - 1) || hv.length - i - 1 < nh - kk - 1 + 0) {
        groups.push({ mem: cur, heavy: true }); cur = []; kk++;
      }
    });
    if (cur.length) groups.push({ mem: cur, heavy: true });
    groups.forEach(function (g) {
      if (g.heavy) {
        var a = g.mem[0], b = g.mem[g.mem.length - 1];
        g.name = a.c === b.c ? a.c : a.c.replace('+', '') + '-' + b.c.replace('+', '') + (b.c.slice(-1) === '+' ? '+' : '');
      }
      var z = 0, zm = 0, tc = 0, pc = 0, w = 0, vc = 0, vol = 0;
      g.mem.forEach(function (q) { z += q.z; zm += q.z * q.m; tc += q.z * q.tc; pc += q.z * q.pc; w += q.z * q.w; vc += q.z * q.vc; vol += q.z * q.m / (q.sg || 0.5); });
      g.z = z; g.m = zm / z; g.tc = tc / z; g.pc = pc / z; g.w = w / z; g.vc = vc / z; g.sg = g.heavy ? zm / vol : null;
    });
    /* binary coefficients of the full set, then group means */
    var n = groups.length, K = [];
    for (var i = 0; i < n; i++) K.push(new Array(n).fill(0));
    for (i = 0; i < n; i++) {
      for (var j = 0; j < i; j++) {
        var s = 0;
        groups[i].mem.forEach(function (a) { groups[j].mem.forEach(function (b) { s += a.z * b.z * kijPair(a, b, opts); }); });
        K[i][j] = K[j][i] = s / (groups[i].z * groups[j].z);      /* symmetric by construction */
      }
    }
    /* volume shift */
    var EQ = E.EOS[opts.eos] || E.EOS.PR78;
    groups.forEach(function (g) {
      var sh = 0;
      if (opts.shift) {
        var cs = 0;
        g.mem.forEach(function (q) {
          if (!q.light) { cs += q.z * sgShift(q, opts.eos); return; }
          /* lights: Jhaveri & Youngren for PR, Rackett-based for SRK */
          var s1 = opts.eos === 'SRK' ? 0.40768 * (0.29441 - (0.29056 - 0.08775 * q.w)) / EQ.ob : SHIFT_PR[q.c];
          cs += q.z * s1 * EQ.ob * R * q.tc / q.pc;
        });
        sh = cs / g.z / (EQ.ob * R * g.tc / g.pc);
      }
      g.s = sh;
    });
    var comps = groups.map(function (g) {
      return { c: g.name, z: g.z, m: g.m, tc: g.tc, pc: g.pc, w: g.w, vc: g.vc, sg: g.sg, s: g.s, heavy: g.heavy, plus: g.heavy,
               members: g.mem.map(function (q) { return q.c; }) };
    });
    return build({ fluid: f, opts: opts, comps: comps, kij: K, full: all, cf: C.cf, tune: null });
  }

  /* Apply tuning multipliers and make the eos.js mixture. */
  var TUNE0 = { kC1h: 0, tcH: 1, pcH: 1, wH: 1, sH: 1, vcH: 1 };
  function build(m) {
    var t = {}; for (var k in TUNE0) t[k] = m.tune && m.tune[k] !== undefined ? m.tune[k] : TUNE0[k];
    m.tune = t;
    var comps = m.comps.map(function (q) {
      var o = {}; for (var k2 in q) o[k2] = q[k2];
      if (q.heavy) { o.tc = q.tc * t.tcH; o.pc = q.pc * t.pcH; o.w = q.w * t.wH; o.s = q.s * t.sH; o.vc = q.vc * t.vcH; }
      return o;
    });
    var iC1 = comps.findIndex(function (q) { return /(^|\+)C1(\+|$)/.test(q.c); });
    var K = m.kij.map(function (r) { return r.slice(); });
    comps.forEach(function (q, j) {
      if (q.heavy && iC1 >= 0) { K[iC1][j] = Math.max(-0.2, Math.min(0.5, K[iC1][j] + t.kC1h)); K[j][iC1] = K[iC1][j]; }
    });
    var EQ = E.EOS[m.opts.eos] || E.EOS.PR78;
    comps.forEach(function (q) { q.cshift = q.s * EQ.ob * R * q.tc / q.pc; });
    m.eff = comps; m.kijEff = K;
    m.mix = { comps: comps, n: comps.length, kij: K, z: comps.map(function (q) { return q.z; }),
              mw: comps.reduce(function (a, q) { return a + q.z * q.m; }, 0), eos: m.opts.eos };
    return m;
  }
  function withTune(m, tune) {
    var c = { fluid: m.fluid, opts: m.opts, comps: m.comps, kij: m.kij, full: m.full, cf: m.cf, tune: tune };
    return build(c);
  }
  /* The same characterised fluid at another composition (lumped mole fractions). */
  function mixAt(m, z) {
    var s = 0; for (var i = 0; i < z.length; i++) s += z[i];
    return { comps: m.mix.comps, n: m.mix.n, kij: m.mix.kij, z: Array.prototype.map.call(z, function (v) { return v / s; }), eos: m.opts.eos };
  }

  /* ------------------------------------------------------------ phase properties */

  function lbcMu(m, x, rho, tR) {
    /* rho in lbmol/ft3; LBC in K, atm */
    var comps = m.mix.comps, n = comps.length, tpc = 0, ppc = 0, mw = 0, vpc = 0, num1 = 0, den1 = 0;
    for (var i = 0; i < n; i++) {
      var q = comps[i], tcK = q.tc / 1.8, pcA = q.pc / 14.696;
      var xi = Math.pow(tcK, 1 / 6) / (Math.sqrt(q.m) * Math.pow(pcA, 2 / 3)), tr = tR / q.tc;
      var mu = tr <= 1.5 ? 34e-5 * Math.pow(tr, 0.94) / xi : 17.78e-5 * Math.pow(4.58 * tr - 1.67, 0.625) / xi;
      num1 += x[i] * mu * Math.sqrt(q.m); den1 += x[i] * Math.sqrt(q.m);
      tpc += x[i] * tcK; ppc += x[i] * pcA; mw += x[i] * q.m; vpc += x[i] * q.vc;
    }
    var mu0 = num1 / den1, xim = Math.pow(tpc, 1 / 6) / (Math.sqrt(mw) * Math.pow(ppc, 2 / 3));
    var rr = rho * vpc;
    var poly = 0.1023 + 0.023364 * rr + 0.058533 * rr * rr - 0.040758 * rr * rr * rr + 0.0093324 * rr * rr * rr * rr;
    return mu0 + (Math.pow(poly, 4) - 1e-4) / xim;
  }

  /* Volume (shifted), density, Z, MW and viscosity of a phase. */
  function phase(m, x, tF, p, kind) {
    var tR = tF + TZ, f = E.lnPhi(m.mix, x, tR, p, kind), c = 0, mw = 0;
    for (var i = 0; i < x.length; i++) { c += x[i] * m.mix.comps[i].cshift; mw += x[i] * m.mix.comps[i].m; }
    var v = f.v - c;
    return { v: v, Z: f.Z, Zs: p * v / (R * tR), rho: mw / v, mw: mw, mu: lbcMu(m, x, 1 / v, tR) };
  }

  /* Flash at (T, p): { single, beta (vapour mole fraction), x, y, L, V } */
  function flashTP(m, mix, tF, p) {
    var fl = E.flash(mix, tF, p);
    if (!fl) {
      var ph = phase(m, mix.z, tF, p);
      var light = ph.Z > 0.3 && ph.rho < 18;
      return { single: true, beta: light ? 1 : 0, x: mix.z, y: mix.z, L: light ? null : ph, V: light ? ph : null };
    }
    return { single: false, beta: fl.beta, x: fl.x, y: fl.y, L: phase(m, fl.x, tF, p, 'L'), V: phase(m, fl.y, tF, p, 'V') };
  }

  /* ------------------------------------------------------------ experiments */

  function psat(m, tF) {
    var s = E.satPressure(m.mix, tF, 12000);
    return s ? { p: s.p, kind: s.kind } : null;
  }

  /* Separator train from a feed (moles 1): GOR, STO, gas gravity. stages [[p, T]] then stock tank. */
  function separate(m, z, stages) {
    var feed = Array.prototype.slice.call(z), nL = 1, gasMol = 0, gasMass = 0, gasZ = new Float64Array(z.length);
    var list = (stages && stages.length ? stages : [[114.7, 80]]).concat([[PSC, TSC]]);
    for (var k = 0; k < list.length; k++) {
      var mx = mixAt(m, feed), fl = flashTP(m, mx, list[k][1], list[k][0]);
      if (fl.single) {
        if (fl.beta === 1) { gasMol += nL; gasMass += nL * fl.V.mw; for (var q = 0; q < feed.length; q++) gasZ[q] += nL * feed[q]; nL = 0; break; }
        continue;
      }
      gasMol += nL * fl.beta; gasMass += nL * fl.beta * fl.V.mw;
      for (var q2 = 0; q2 < feed.length; q2++) gasZ[q2] += nL * fl.beta * fl.y[q2];
      nL *= 1 - fl.beta; feed = Array.prototype.slice.call(fl.x);
    }
    var gasComp = gasMol > 0 ? Array.prototype.map.call(gasZ, function (v) { return v / gasMol; }) : null;
    if (!(nL > 1e-12)) return { stoBbl: 0, gasScf: gasMol * SCF, gasGrav: gasMol > 0 ? gasMass / gasMol / M_AIR : null, sto: null, gasComp: gasComp };
    var sto = phase(m, mixAt(m, feed).z, TSC, PSC, 'L');
    var bbl = nL * sto.v / BBL, sg = sto.rho / RHO_W;
    return { stoBbl: bbl, gasScf: gasMol * SCF, gasGrav: gasMol > 0 ? gasMass / gasMol / M_AIR : null,
             api: 141.5 / sg - 131.5, stoX: feed, stoMol: nL, sto: sto, gasComp: gasComp };
  }

  function pressures(top, bottom, n) {
    var out = [];
    for (var i = 0; i <= n; i++) out.push(top - (top - bottom) * i / n);
    return out;
  }

  function cce(m, tF, ps, pmax) {
    var top = pmax || Math.max(ps.p * 1.5, ps.p + 1500), rows = [];
    var sat = phase(m, m.mix.z, tF, ps.p * 1.0005);
    var grid = pressures(top, ps.p, 6).concat(pressures(ps.p, Math.max(200, ps.p * 0.25), 10).slice(1));
    grid.forEach(function (p) {
      var fl = flashTP(m, m.mix, tF, p), vt, vl = 0;
      if (fl.single) vt = (fl.L || fl.V).v;
      else { vl = (1 - fl.beta) * fl.L.v; vt = vl + fl.beta * fl.V.v; }
      rows.push({ p: p, relV: vt / sat.v, liq: vl / vt, dropout: vl / sat.v, rho: fl.single ? (fl.L || fl.V).rho : null, Z: fl.single ? (fl.L || fl.V).Zs : null });
    });
    return { psat: ps.p, kind: ps.kind, rows: rows, rhoSat: sat.rho };
  }

  /* Differential liberation (oils). */
  function dl(m, tF, ps, n) {
    var steps = pressures(ps.p, 100, n || 10).concat([PSC]), z = Array.prototype.slice.call(m.mix.z), nL = 1, rows = [], libScf = [];
    steps.forEach(function (p, k) {
      var fl = k === 0 ? { single: true, beta: 0, x: z, L: phase(m, z, tF, p, 'L') } : flashTP(m, mixAt(m, z), tF, p);
      var gas = 0, vg = null;
      if (!fl.single && fl.beta > 0) { gas = nL * fl.beta; vg = fl.V; nL *= 1 - fl.beta; z = Array.prototype.slice.call(fl.x); }
      var L = fl.single ? phase(m, z, tF, p, 'L') : fl.L;
      libScf.push(gas * SCF);
      rows.push({ p: p, nL: nL, vOil: nL * L.v, rhoO: L.rho, muo: L.mu, gasZ: vg ? vg.Zs : null, gasGrav: vg ? vg.mw / M_AIR : null,
                  bg: vg ? 0.0282793 * vg.Zs * (tF + TZ) / p : null, mug: vg ? vg.mu : null });
    });
    var res = phase(m, z, TSC, PSC, 'L'), vRes = nL * res.v / BBL;
    var cum = 0, after = [];
    for (var k = libScf.length - 1; k >= 0; k--) { after[k] = cum; cum += libScf[k]; }
    rows.forEach(function (r, k) { r.rsd = after[k] / vRes; r.bod = r.vOil / BBL / vRes; });
    return { rows: rows.filter(function (r) { return r.p > PSC + 1; }), resApi: 141.5 / (res.rho / RHO_W) - 131.5 };
  }

  /* Constant volume depletion (gases and volatile oils). */
  function cvd(m, tF, ps, n) {
    var z = Array.prototype.slice.call(m.mix.z), moles = 1, vsat = phase(m, z, tF, ps.p * 1.0005).v, prod = 0, rows = [];
    pressures(ps.p, Math.max(500, ps.p * 0.15), n || 8).slice(1).forEach(function (p) {
      var fl = flashTP(m, mixAt(m, z), tF, p);
      if (fl.single) {
        var ph = fl.L || fl.V, vtot = moles * ph.v, rem = (vtot - vsat) / ph.v;
        prod += rem; moles -= rem;
        rows.push({ p: p, dropout: 0, gp: prod, zGas: ph.Zs, z2: p * vtot / ((moles + rem) * R * (tF + TZ)) });
        return;
      }
      var vl = moles * (1 - fl.beta) * fl.L.v, vv = moles * fl.beta * fl.V.v, vt = vl + vv;
      var z2 = p * vt / (moles * R * (tF + TZ));
      var remG = Math.min(moles * fl.beta, (vt - vsat) / fl.V.v);
      var nl = moles * (1 - fl.beta), ng = moles * fl.beta - remG;
      for (var i = 0; i < z.length; i++) z[i] = (nl * fl.x[i] + ng * fl.y[i]);
      prod += remG; moles = nl + ng;
      var s = 0; for (i = 0; i < z.length; i++) s += z[i];
      for (i = 0; i < z.length; i++) z[i] /= s;
      rows.push({ p: p, dropout: vl / vsat, gp: prod, zGas: fl.V.Zs, z2: z2, mug: fl.V.mu });
    });
    return { psat: ps.p, kind: ps.kind, rows: rows };
  }

  /* Everything the lab measures, simulated. */
  function simulate(m) {
    var f = m.fluid, T = f.tempF, ps = psat(m, T);
    if (!ps) return { error: 'No saturation pressure found up to 12,000 psia at reservoir temperature: the fluid is single-phase there, or still two-phase at 12,000 psia.' };
    var out = { psat: ps.p, kind: ps.kind, cce: cce(m, T, ps) };
    var stages = f.sep && f.sep.stages && f.sep.stages.length ? f.sep.stages : [[114.7, 80]];
    var sat = phase(m, m.mix.z, T, ps.p * 1.0005), sp = separate(m, m.mix.z, stages);
    out.sep = { stages: stages, gor: sp.stoBbl > 0 ? sp.gasScf / sp.stoBbl : null, bo: sp.stoBbl > 0 ? sat.v / BBL / sp.stoBbl : null, api: sp.api || null, gasGrav: sp.gasGrav,
                cgr: sp.gasScf > 0 ? sp.stoBbl / (sp.gasScf / 1e6) : null };
    if (ps.kind === 'bubble') out.dl = dl(m, T, ps);
    if (ps.kind === 'dew' || f.type !== 'oil') out.cvd = cvd(m, T, ps);
    out.env = null;
    return out;
  }

  /* ------------------------------------------------------------ comparison with lab data */

  /* lab = { psat, cce: [{p, relV}], dl: [{p, rsd, bod}], sep: {gor, bo, api},
             cvd: [{p, dropout, zGas}], visc: [{p, muo}] } */
  /* Linear interpolation on pressure. Outside the simulated range the end
     segment is extended (holdTop keeps the top value instead), so that every
     laboratory point is always compared. */
  function interpRows(rows, p, key, holdTop) {
    var r = rows.filter(function (q) { return q[key] !== null && q[key] !== undefined && isFinite(q[key]); }).sort(function (a, b) { return a.p - b.p; });
    if (!r.length) return null;
    var line = function (a, b) { return a[key] + (b[key] - a[key]) * (p - a.p) / (b.p - a.p || 1); };
    if (p < r[0].p) return r.length > 1 ? line(r[0], r[1]) : r[0][key];
    if (p > r[r.length - 1].p) return holdTop || r.length < 2 ? r[r.length - 1][key] : line(r[r.length - 2], r[r.length - 1]);
    for (var i = 1; i < r.length; i++) if (p <= r[i].p) return r[i - 1][key] + (r[i][key] - r[i - 1][key]) * (p - r[i - 1].p) / (r[i].p - r[i - 1].p || 1);
    return r[r.length - 1][key];
  }
  function compare(sim, lab) {
    var items = [], groups = {};
    /* floor: the smallest denominator, so values that tend to zero (Rsd near
       the stock tank) do not dominate with huge relative errors */
    function add(group, label, meas, calc, w, floor) {
      if (meas === null || meas === undefined || calc === null || calc === undefined || !isFinite(calc) || !(Math.abs(meas) > 1e-12)) return;
      var e = (calc - meas) / Math.max(Math.abs(meas), floor || 0) * (meas < 0 ? -1 : 1);
      items.push({ group: group, label: label, meas: meas, calc: calc, err: e, w: w || 1 });
      (groups[group] = groups[group] || []).push(Math.abs(e));
    }
    if (!sim || sim.error || !lab) return { items: items, groups: {}, aare: null };
    add('Saturation pressure', 'Psat', lab.psat, sim.psat, 5);
    var simCce = sim.cce.rows.map(function (r) { return { p: r.p, relV: r.relV, dropout: r.dropout }; });
    (lab.cce || []).forEach(function (r) { if (r.relV !== undefined) add('CCE relative volume', Math.round(r.p) + ' psia', r.relV, interpRows(simCce, r.p, 'relV')); });
    var rsdMax = Math.max.apply(null, [0].concat((lab.dl || []).map(function (r) { return r.rsd || 0; })));
    if (sim.dl) (lab.dl || []).forEach(function (r) {
      add('DL Rsd', Math.round(r.p) + ' psia', r.rsd, interpRows(sim.dl.rows, r.p, 'rsd', true), 1, 0.1 * rsdMax);
      add('DL Bod', Math.round(r.p) + ' psia', r.bod, interpRows(sim.dl.rows, r.p, 'bod', true));
    });
    if (lab.sep) { add('Separator test', 'GOR', lab.sep.gor, sim.sep.gor, 2); add('Separator test', 'Bo', lab.sep.bo, sim.sep.bo, 2); add('Separator test', 'API', lab.sep.api, sim.sep.api); }
    if (sim.cvd) (lab.cvd || []).forEach(function (r) {
      if (r.dropout > 0.005) add('CVD liquid dropout', Math.round(r.p) + ' psia', r.dropout, interpRows([{ p: sim.psat, dropout: 0 }].concat(sim.cvd.rows), r.p, 'dropout', true));
      add('CVD gas Z', Math.round(r.p) + ' psia', r.zGas, interpRows(sim.cvd.rows, r.p, 'zGas', true));
    });
    (lab.visc || []).forEach(function (r) {
      var c = sim.dl ? interpRows(sim.dl.rows, r.p, 'muo', true) : null;
      add('Viscosity', Math.round(r.p) + ' psia', r.muo, c);
    });
    var g = {}, tot = 0, nT = 0;
    Object.keys(groups).forEach(function (k) { var a = groups[k]; g[k] = a.reduce(function (s, v) { return s + v; }, 0) / a.length; tot += g[k]; nT++; });
    return { items: items, groups: g, aare: nT ? tot / nT : null };
  }

  /* ------------------------------------------------------------ regression */

  var PARAMS = {
    kC1h: { label: 'C1 - heavy interaction (added)', lo: -0.08, hi: 0.15, step: 0.005, stage: 1 },
    tcH: { label: 'Heavy Tc multiplier', lo: 0.9, hi: 1.1, step: 0.005, stage: 2 },
    pcH: { label: 'Heavy Pc multiplier', lo: 0.85, hi: 1.15, step: 0.005, stage: 2 },
    wH: { label: 'Heavy acentric factor multiplier', lo: 0.85, hi: 1.2, step: 0.005, stage: 2 },
    sH: { label: 'Heavy volume shift multiplier', lo: 0.5, hi: 1.5, step: 0.02, stage: 2 },
    vcH: { label: 'Heavy Vc multiplier (viscosity)', lo: 0.7, hi: 1.4, step: 0.01, stage: 3 }
  };
  var STAGES = [
    { name: 'Saturation pressure', params: ['kC1h'], groups: ['Saturation pressure'] },
    { name: 'Volumetrics', params: ['kC1h', 'tcH', 'pcH', 'wH', 'sH'], groups: ['Saturation pressure', 'CCE relative volume', 'DL Rsd', 'DL Bod', 'Separator test', 'CVD liquid dropout', 'CVD gas Z'] },
    { name: 'Viscosity', params: ['vcH'], groups: ['Viscosity'] }
  ];

  /* Weighted errors keyed by laboratory point. */
  function residuals(m, lab, groups) {
    var sim = simulate(m);
    if (sim.error) return null;
    var out = {};
    compare(sim, lab).items.forEach(function (it, i) {
      if (!groups || groups.indexOf(it.group) >= 0) out[it.group + '|' + it.label] = it.err * Math.sqrt(it.w);
    });
    return out;
  }

  /* Levenberg-Marquardt on bounded parameters (clamped). */
  function lm(m, lab, keys, groups, tune0, maxIt) {
    var t = {}; for (var k in TUNE0) t[k] = tune0[k];
    /* the points are fixed at the start: one that a trial model cannot
       simulate counts as a 100 % error instead of dropping out */
    var ids = null;
    var cost = function (tt) {
      var by = residuals(withTune(m, tt), lab, groups);
      if (!by) return null;
      if (!ids) ids = Object.keys(by);
      var r = ids.map(function (id) { return isFinite(by[id]) ? by[id] : 1; });
      return { r: r, c: r.reduce(function (a, v) { return a + v * v; }, 0) };
    };
    var cur = cost(t), lam = 1e-2;
    if (!cur || !cur.r.length) return { tune: t, cost: cur ? cur.c : null };
    for (var it = 0; it < (maxIt || 12); it++) {
      var J = keys.map(function (kk) {
        var h = PARAMS[kk].step, t2 = {}; for (var q in t) t2[q] = t[q];
        t2[kk] = t[kk] + h;
        if (t2[kk] > PARAMS[kk].hi) { t2[kk] = t[kk] - h; h = -h; }
        var c2 = cost(t2);
        return c2 ? c2.r.map(function (v, i) { return (v - cur.r[i]) / h; }) : cur.r.map(function () { return 0; });
      });
      var n = keys.length, A = [], g = [];
      for (var i = 0; i < n; i++) {
        A.push([]); var gi = 0;
        for (var j = 0; j < n; j++) { var s = 0; for (var r = 0; r < cur.r.length; r++) s += J[i][r] * J[j][r]; A[i].push(s); }
        for (var r2 = 0; r2 < cur.r.length; r2++) gi += J[i][r2] * cur.r[r2];
        g.push(-gi);
      }
      var improved = false;
      for (var tries = 0; tries < 6; tries++) {
        var M2 = A.map(function (row, a) { return row.map(function (v, b) { return a === b ? v * (1 + lam) + 1e-12 : v; }); });
        var d = solve(M2, g.slice());
        if (!d) { lam *= 10; continue; }
        var tn = {}; for (var q2 in t) tn[q2] = t[q2];
        keys.forEach(function (kk, a) { tn[kk] = Math.max(PARAMS[kk].lo, Math.min(PARAMS[kk].hi, t[kk] + d[a])); });
        var cn = cost(tn);
        if (cn && cn.c < cur.c) { t = tn; cur = cn; lam = Math.max(lam / 5, 1e-6); improved = true; break; }
        lam *= 8;
      }
      if (!improved || cur.c < 1e-10) break;
    }
    return { tune: t, cost: cur.c };
  }
  function solve(A, b) {
    var n = b.length;
    for (var i = 0; i < n; i++) {
      var p = i;
      for (var r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
      if (Math.abs(A[p][i]) < 1e-14) return null;
      var tmp = A[i]; A[i] = A[p]; A[p] = tmp; var tb = b[i]; b[i] = b[p]; b[p] = tb;
      for (r = i + 1; r < n; r++) { var f = A[r][i] / A[i][i]; for (var c = i; c < n; c++) A[r][c] -= f * A[i][c]; b[r] -= f * b[i]; }
    }
    var x = new Array(n);
    for (i = n - 1; i >= 0; i--) { var s = b[i]; for (var c2 = i + 1; c2 < n; c2++) s -= A[i][c2] * x[c2]; x[i] = s / A[i][i]; }
    return x;
  }

  /* Staged regression. opts.params: keys to use (default all); returns the
     tuned model, the stages run and the fit before and after. */
  function regress(m, lab, opts) {
    opts = opts || {};
    var use = opts.params || Object.keys(PARAMS);
    var before = compare(simulate(m), lab), t = {}; for (var k in TUNE0) t[k] = m.tune[k];
    var log = [];
    STAGES.forEach(function (st) {
      var keys = st.params.filter(function (k2) { return use.indexOf(k2) >= 0; });
      var has = before.items.some(function (it) { return st.groups.indexOf(it.group) >= 0; });
      if (!keys.length || !has) return;
      var r = lm(m, lab, keys, st.groups, t, opts.iterations || 10);
      t = r.tune;
      log.push({ stage: st.name, params: keys, cost: r.cost });
    });
    var tuned = withTune(m, t), after = compare(simulate(tuned), lab);
    var atBound = Object.keys(PARAMS).filter(function (k3) { return use.indexOf(k3) >= 0 && (Math.abs(t[k3] - PARAMS[k3].lo) < 1e-9 || Math.abs(t[k3] - PARAMS[k3].hi) < 1e-9); });
    return { model: tuned, tune: t, stages: log, before: before, after: after, atBound: atBound };
  }

  /* ------------------------------------------------------------ black-oil tables (Whitson & Torp) */

  function blackOil(m, opts) {
    opts = opts || {};
    var f = m.fluid, T = f.tempF, ps = psat(m, T);
    if (!ps) return { error: 'No saturation pressure at reservoir temperature.' };
    var stages = f.sep && f.sep.stages && f.sep.stages.length ? f.sep.stages : [[114.7, 80]];
    var top = opts.pMax || Math.max(ps.p + 1500, (f.pRes || 0) + 500);
    var z = Array.prototype.slice.call(m.mix.z), rows = [], oilCvd = ps.kind === 'bubble' && f.type === 'oil';
    var moles = 1, vsat = phase(m, z, T, ps.p * 1.0005).v, richest = null;
    function oilProps(x, p) {
      var L = phase(m, x, T, p, 'L'), s = separate(m, x, stages);
      return s.stoBbl > 0 ? { rs: s.gasScf / s.stoBbl, bo: L.v / BBL / s.stoBbl, muo: L.mu } : null;
    }
    function gasProps(y, p) {
      var V = phase(m, y, T, p, 'V'), s = separate(m, y, stages), dry = null;
      /* the dry-gas end of PVTG: the separator gas alone at (p, T) */
      if (s.gasComp) { var D = phase(m, s.gasComp, T, p, 'V'); dry = { bg: D.v / SCF, mug: D.mu }; }
      return s.gasScf > 0 ? { rv: s.stoBbl / s.gasScf, bg: V.v / s.gasScf, mug: V.mu, z: V.Zs, dry: dry } : null;
    }
    var grid = pressures(ps.p, Math.max(PSC + 50, 100), opts.n || 14);
    grid.forEach(function (p, k) {
      var x = z, y = z, ok = true;
      if (k > 0) {
        var fl = flashTP(m, mixAt(m, z), T, p);
        if (fl.single) ok = false;
        else {
          x = Array.prototype.slice.call(fl.x); y = Array.prototype.slice.call(fl.y);
          if (oilCvd) z = x.slice();                       /* DL: the gas leaves */
          else {                                            /* CVD: back to Vsat */
            var vl = moles * (1 - fl.beta) * fl.L.v, vv = moles * fl.beta * fl.V.v, rem = Math.min(moles * fl.beta, (vl + vv - vsat) / fl.V.v);
            var nl = moles * (1 - fl.beta), ng = moles * fl.beta - rem;
            for (var i = 0; i < z.length; i++) z[i] = nl * fl.x[i] + ng * fl.y[i];
            moles = nl + ng; var s = 0; for (i = 0; i < z.length; i++) s += z[i]; for (i = 0; i < z.length; i++) z[i] /= s;
          }
        }
      }
      if (!ok) return;
      var row = { p: p, saturated: true };
      if (k === 1 && ps.kind === 'dew') richest = { p: p, x: x.slice() };
      var o = ps.kind === 'bubble' || k > 0 ? oilProps(x, p) : null, g = ps.kind === 'dew' || k > 0 ? gasProps(y, p) : null;
      if (k === 0 && ps.kind === 'bubble') {                /* the first bubble of gas */
        var inc = flashTP(m, m.mix, T, p * 0.998);
        if (!inc.single) g = gasProps(Array.prototype.slice.call(inc.y), p);
      }
      if (o) { row.rs = o.rs; row.bo = o.bo; row.muo = o.muo; }
      if (g) { row.rv = g.rv; row.bg = g.bg; row.mug = g.mug; row.z = g.z; row.dry = g.dry; }
      rows.push(row);
    });
    /* undersaturated branch: the saturated fluid compressed */
    var under = pressures(top, ps.p, 5).slice(0, -1).map(function (p) {
      var ph = phase(m, m.mix.z, T, p), s = separate(m, m.mix.z, stages);
      return ps.kind === 'bubble'
        ? { p: p, saturated: false, rs: s.gasScf / s.stoBbl, bo: ph.v / BBL / s.stoBbl, muo: ph.mu }
        : { p: p, saturated: false, rv: s.stoBbl / s.gasScf, bg: ph.v / s.gasScf, mug: ph.mu, z: ph.Zs };
    });
    /* condensates: the richest oil compressed, which PVTO needs */
    var oilUnder = richest ? pressures(top, richest.p, 5).slice(0, -1).reverse().map(function (p) {
      var o = oilProps(richest.x, p);
      return o && { p: p, bo: o.bo, muo: o.muo };
    }).filter(Boolean) : [];
    var sp = separate(m, m.mix.z, stages);
    var density = sp.sto && sp.gasGrav ? { oil: sp.sto.rho, gas: sp.gasGrav * 0.076362 } : null;
    return { psat: ps.p, kind: ps.kind, rows: under.concat(rows).sort(function (a, b) { return b.p - a.p; }), stages: stages,
             oilUnder: oilUnder, density: density };
  }

  /* ECLIPSE black-oil keywords from the EOS tables (field units). */
  function blackOilDeck(bo, name) {
    var L = ['-- Black-oil tables from the EOS study "' + name + '" (Whitson & Torp), field units',
             '-- PhaseWiz - Copyright (c) 2026 Ankaj Kumar Sinha - PolyForm Noncommercial License 1.0.0', ''];
    var sat = bo.rows.filter(function (r) { return r.saturated; }).sort(function (a, b) { return a.p - b.p; });
    var und = bo.rows.filter(function (r) { return !r.saturated; }).sort(function (a, b) { return a.p - b.p; });
    var oil = sat.filter(function (r) { return r.rs > 0 && r.bo > 0; });
    var wet = sat.some(function (r) { return r.rv > 1e-7; });
    if (bo.density) {
      L.push('DENSITY', '-- oil  water  gas (lb/ft3); set the water density of your brine',
             '  ' + bo.density.oil.toFixed(3) + '  62.370  ' + bo.density.gas.toFixed(5) + ' /', '');
    }
    if (oil.length) {
      L.push('PVTO', '-- Rs (Mscf/STB)  P (psia)  Bo (rb/STB)  muo (cp)');
      oil.forEach(function (r, i) {
        var line = '  ' + (r.rs / 1000).toFixed(5) + '  ' + r.p.toFixed(1) + '  ' + r.bo.toFixed(5) + '  ' + r.muo.toFixed(4);
        var above = bo.kind === 'bubble' ? und : (bo.oilUnder || []);
        if (i === oil.length - 1 && above.length) {
          L.push(line);
          above.forEach(function (u, k) { L.push('                ' + u.p.toFixed(1) + '  ' + u.bo.toFixed(5) + '  ' + u.muo.toFixed(4) + (k === above.length - 1 ? ' /' : '')); });
        } else L.push(line + ' /');
      });
      L.push('/', '');
    }
    var gas = sat.filter(function (r) { return r.bg > 0; });
    if (bo.kind === 'dew') gas = gas.concat(und.map(function (u) { return u; })).sort(function (a, b) { return a.p - b.p; });
    if (wet) {
      L.push('PVTG', '-- P (psia)  Rv (STB/Mscf)  Bg (rb/Mscf)  mug (cp); second line: the separator gas alone (Rv = 0)');
      gas.forEach(function (r) {
        L.push('  ' + r.p.toFixed(1) + '  ' + (r.rv * 1000).toFixed(6) + '  ' + (r.bg * 1000 / BBL).toFixed(5) + '  ' + r.mug.toFixed(5));
        if (r.dry) L.push('           0.000000  ' + (r.dry.bg * 1000 / BBL).toFixed(5) + '  ' + r.dry.mug.toFixed(5) + ' /');
        else L[L.length - 1] += ' /';
      });
      L.push('/');
    } else {
      L.push('PVDG', '-- P (psia)  Bg (rb/Mscf)  mug (cp)');
      gas.forEach(function (r) { L.push('  ' + r.p.toFixed(1) + '  ' + (r.bg * 1000 / BBL).toFixed(5) + '  ' + r.mug.toFixed(5)); });
      L.push('/');
    }
    return L.join('\n') + '\n';
  }

  /* ------------------------------------------------------------ compositional decks */

  /* Simulator component names, 8 characters at most: N2-C1, C3-C4, C7-C12, C37+ */
  function shortName(q) {
    var strip = function (x) { return x.replace(/^[in](C\d)/, '$1'); };
    var nm;
    if (q.heavy) nm = /\+$/.test(q.c) ? q.c.replace(/^(C\d+)-.*$/, '$1') + '+' : q.c;
    else {
      var a = strip(q.members[0]), b = strip(q.members[q.members.length - 1]);
      nm = q.members.length === 1 ? q.members[0] : a === b ? a : a + '-' + b;
    }
    return nm.toUpperCase().slice(0, 8);
  }

  function deck(m, format, opts) {
    opts = opts || {};
    var c = m.eff, n = c.length, K = m.kijEff, T = m.fluid.tempF, name = m.fluid.name;
    var head = ['PhaseWiz EOS study "' + name + '": ' + (m.opts.eos === 'SRK' ? 'Soave-Redlich-Kwong' : 'Peng-Robinson (1978)') + ', ' + n + ' components',
      'Copyright (c) 2026 Ankaj Kumar Sinha - PolyForm Noncommercial License 1.0.0',
      'Check the keywords against the manual of your simulator version before use.'];
    var L = [], f = function (v, d) { return (+v).toFixed(d); };
    var names = c.map(shortName);
    if (format === 'gem') {
      head.forEach(function (h) { L.push('** ' + h); });
      L.push('** Units: TRES degC, TCRIT K, PCRIT atm, VCRIT m3/kmol');
      L.push('*MODEL *' + (m.opts.eos === 'SRK' ? 'SRK' : 'PR') + (m.opts.eos === 'SRK' ? '' : ' *1978'), '*NC ' + n + ' ' + n, '*TRES ' + f((T - 32) / 1.8, 2));
      L.push('*COMPNAME', names.map(function (s) { return "'" + s + "'"; }).join(' '));
      L.push('*HCFLAG', names.map(function () { return '0'; }).join(' '));
      L.push('*VISCOR *HZYT', '*MIXVC 1.0', '*PCRIT', c.map(function (q) { return f(q.pc / 14.696, 4); }).join(' '));
      L.push('*VCRIT', c.map(function (q) { return f(q.vc * 0.0624280, 5); }).join(' '));
      L.push('*TCRIT', c.map(function (q) { return f(q.tc / 1.8, 3); }).join(' '));
      L.push('*AC', c.map(function (q) { return f(q.w, 5); }).join(' '));
      L.push('*MW', c.map(function (q) { return f(q.m, 3); }).join(' '));
      L.push('*VSHIFT', c.map(function (q) { return f(q.s, 5); }).join(' '));
      L.push('*ZCRIT', c.map(function (q) { return f(q.pc * q.vc / (R * q.tc), 5); }).join(' '));
      L.push('*BIN');
      for (var i = 1; i < n; i++) L.push(K[i].slice(0, i).map(function (v) { return f(v, 5); }).join(' '));
      L.push('*ZGLOBALC', c.map(function (q) { return f(q.z, 6); }).join(' '));
      return L.join('\n') + '\n';
    }
    /* ECLIPSE E300 (tNavigator reads the same keywords) */
    head.forEach(function (h) { L.push('-- ' + h); });
    if (format === 'tnav') L.push('-- tNavigator: E300-compatible compositional keywords.');
    L.push('', '-- Field units: set FIELD in RUNSPEC', '', 'EOS', (m.opts.eos === 'SRK' ? 'SRK' : 'PR') + ' /', '', m.opts.eos === 'SRK' ? '' : 'PRCORR', '', 'NCOMPS', n + ' /', '', 'RTEMP', f(T, 2) + ' /', '');
    L.push('CNAMES'); names.forEach(function (s) { L.push("'" + s + "'"); }); L.push('/', '');
    var block = function (kw, vals, d, unit) { L.push(kw + (unit ? '  -- ' + unit : '')); vals.forEach(function (v) { L.push('  ' + f(v, d)); }); L.push('/', ''); };
    block('MW', c.map(function (q) { return q.m; }), 4);
    block('TCRIT', c.map(function (q) { return q.tc; }), 3, 'degR');
    block('PCRIT', c.map(function (q) { return q.pc; }), 3, 'psia');
    block('ACF', c.map(function (q) { return q.w; }), 5);
    block('VCRIT', c.map(function (q) { return q.vc; }), 5, 'ft3/lb-mol');
    block('ZCRIT', c.map(function (q) { return q.pc * q.vc / (R * q.tc); }), 5);
    block('SSHIFT', c.map(function (q) { return q.s; }), 5);
    L.push('BIC  -- lower triangle by rows');
    for (var r = 1; r < n; r++) L.push('  ' + K[r].slice(0, r).map(function (v) { return f(v, 5); }).join(' '));
    L.push('/', '', 'LBCCOEF', '  0.1023 0.023364 0.058533 -0.040758 0.0093324 /', '', 'ZI');
    c.forEach(function (q) { L.push('  ' + f(q.z, 6)); });
    L.push('/');
    return L.join('\n') + '\n';
  }

  /* ------------------------------------------------------------ synthetic fluids */

  /* Three synthetic fluids. Their "laboratory" data are simulated with a
     perturbed characterisation (the truth: heavier C7+ interaction, shifted
     Tc and omega, different shift and Vc) plus 0.5 % scatter, so the untuned
     EOS misses them the way a real one misses real data - and a regression
     has something known to recover. Synthetic: not field data. */
  var SYN = {
    blackOil: { name: 'Synthetic black oil', type: 'oil', tempF: 200, pRes: 4500, sep: { stages: [[114.7, 80]] }, truth: { kC1h: 0.04, tcH: 1.025, wH: 1.06, sH: 0.97, vcH: 1.12 },
      rows: [['N2', 0.3], ['CO2', 1.2], ['C1', 36.5], ['C2', 7.6], ['C3', 6.4], ['iC4', 1.3], ['nC4', 3.5], ['iC5', 1.4], ['nC5', 2.0], ['C6', 3.1],
             ['C7', 4.2], ['C8', 4.4], ['C9', 3.4], ['C10', 2.9], ['C11', 2.3], ['C12', 2.0], ['C13', 1.8], ['C14', 1.5], ['C15', 1.4], ['C16', 1.1], ['C17', 1.0], ['C18', 0.9], ['C19', 0.8], ['C20+', 8.8, 452, 0.915]] },
    volatile: { name: 'Synthetic volatile oil', type: 'volatile', tempF: 250, pRes: 6000, sep: { stages: [[300, 90], [80, 75]] }, truth: { kC1h: 0.03, tcH: 1.02, wH: 1.05, sH: 0.98, vcH: 1.1 },
      rows: [['N2', 0.4], ['CO2', 1.8], ['C1', 54.0], ['C2', 8.6], ['C3', 5.6], ['iC4', 1.1], ['nC4', 2.6], ['iC5', 1.0], ['nC5', 1.4], ['C6', 1.9],
             ['C7', 2.8], ['C8', 2.9], ['C9', 2.2], ['C10', 1.8], ['C11', 1.4], ['C12', 1.2], ['C13', 1.1], ['C14', 0.9], ['C15', 0.8], ['C16', 0.65], ['C17', 0.55], ['C18', 0.5], ['C19', 0.45], ['C20+', 4.15, 390, 0.895]] },
    condensate: { name: 'Synthetic gas condensate', type: 'gas', tempF: 260, pRes: 6200, sep: { stages: [[500, 90], [100, 75]] }, truth: { kC1h: 0.035, tcH: 1.02, wH: 1.05, sH: 0.98, vcH: 1.1 },
      rows: [['N2', 0.6], ['CO2', 3.2], ['C1', 72.5], ['C2', 8.2], ['C3', 4.4], ['iC4', 0.9], ['nC4', 1.7], ['iC5', 0.7], ['nC5', 0.8], ['C6', 1.1],
             ['C7', 1.2], ['C8', 1.15], ['C9', 0.8], ['C10', 0.6], ['C11', 0.4], ['C12', 0.33], ['C13', 0.28], ['C14', 0.22], ['C15', 0.18], ['C16', 0.13], ['C17', 0.1], ['C18', 0.08], ['C19', 0.07], ['C20+', 0.33, 330, 0.87]] }
  };
  function synthetic(key) {
    var s = SYN[key];
    if (!s) return null;
    var fluid = { name: s.name, type: s.type, tempF: s.tempF, pRes: s.pRes, sep: s.sep, synthetic: true,
                  rows: s.rows.map(function (r) { return { c: r[0], z: r[1], mw: r[2] || null, sg: r[3] || null }; }) };
    var truth = withTune(characterize(fluid, {}), s.truth), sim = simulate(truth);
    var seed = 11; var noise = function () { seed = (seed * 16807) % 2147483647; return 1 + 0.01 * (seed / 2147483647 - 0.5); };
    var lab = { psat: sim.psat * noise() };
    lab.cce = sim.cce.rows.filter(function (r, i) { return i % 2 === 0; }).map(function (r) { return { p: Math.round(r.p), relV: +(r.relV * noise()).toFixed(5) }; });
    lab.sep = { gor: sim.sep.gor * noise(), bo: sim.sep.bo * noise(), api: sim.sep.api * noise() };
    if (sim.dl) {
      lab.dl = sim.dl.rows.slice(1).map(function (r) { return { p: Math.round(r.p), rsd: +(r.rsd * noise()).toFixed(2), bod: +(r.bod * noise()).toFixed(5) }; });
      lab.visc = sim.dl.rows.filter(function (r, i) { return i % 2 === 0; }).map(function (r) { return { p: Math.round(r.p), muo: +(r.muo * noise()).toFixed(4) }; });
    }
    if (sim.cvd) lab.cvd = sim.cvd.rows.map(function (r) { return { p: Math.round(r.p), dropout: +(r.dropout * noise()).toFixed(5), zGas: +(r.zGas * noise()).toFixed(5) }; });
    fluid.lab = lab;
    return fluid;
  }

  return {
    DEFAULTS: DEFAULTS, PARAMS: PARAMS, STAGES: STAGES, TUNE0: TUNE0, SYNTHETIC: Object.keys(SYN), N_MAX: N_MAX,
    parseName: parseName, cleanFluid: cleanFluid, validateFluid: validateFluid, splitPlus: splitPlus, gammaP: gammaP,
    characterize: characterize, withTune: withTune, mixAt: mixAt, phase: phase, flashTP: flashTP, lbcMu: lbcMu,
    psat: psat, separate: separate, cce: cce, dl: dl, cvd: cvd, simulate: simulate, compare: compare,
    regress: regress, shortName: shortName, blackOil: blackOil, blackOilDeck: blackOilDeck, deck: deck, synthetic: synthetic
  };
});
