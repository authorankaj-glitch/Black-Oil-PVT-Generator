/*
 * run-tests.js -- regression tests for the PVT correlation library.
 *   node pvt/tests/run-tests.js
 *
 * Reference values were produced from an independent implementation of the
 * published equations; the remaining tests assert the physical invariants a
 * reservoir simulator relies on (monotonicity, continuity at the bubble point,
 * deck structure and unit conversions) and the regression against laboratory
 * data (recovery of known multipliers, correlation ranking, deck headers).
 */
'use strict';
var C = require('../js/correlations.js');
var M = require('../js/pvt-model.js');
var E = require('../js/export.js');
var FS = require('../js/fluid-state.js');
var TU = require('../js/tuning.js');
var SM = require('../js/samples.js');
var PJ = require('../js/project.js');
var RP = require('../js/reports.js');
var GR = require('../js/gas-reports.js');
var EO = require('../js/eos.js');
var RE = require('../js/report-pdf.js');
var MU = require('../js/contamination.js');
var RC = require('../js/recovery.js');
var CP = require('../js/compare.js');
var EM = require('../js/eosmodel.js');
var EOS = require('../js/eos.js');

var pass = 0, fail = 0;
function ok(name, cond, detail) {
  if (cond) { pass++; console.log('  ok   ' + name); }
  else { fail++; console.log('  FAIL ' + name + (detail ? '  -> ' + detail : '')); }
}
function near(name, got, want, relTol) {
  var tol = relTol === undefined ? 1e-4 : relTol;
  var err = Math.abs(got - want) / Math.max(Math.abs(want), 1e-12);
  ok(name, err <= tol, 'got ' + got + ', expected ' + want + ' (rel err ' + err.toExponential(2) + ')');
}
function section(t) { console.log('\n' + t); }

var S = { api: 35, gammaG: 0.75, tempF: 180, tSepF: 80, pSepPsia: 114.7, rsb: 600, pb: 0 };
var RS = 600;

section('1. Bubble-point correlations (reference values)');
near('Standing (1947)',          C.PB.standing(RS, S),        2463.0110, 1e-6);
near('Vasquez & Beggs (1980)',   C.PB.vasquezBeggs(RS, S),    2758.0998, 1e-6);
near('Glaso (1980)',             C.PB.glaso(RS, S),           2854.0233, 1e-6);
near('Al-Marhoun (1988)',        C.PB.alMarhoun(RS, S),       2832.9853, 1e-6);
near('Lasater (1958)',           C.PB.lasater(RS, S),         2790.7589, 1e-6);
ok('Petrosky & Farshad within 20% of the correlation family',
   Math.abs(C.PB.petroskyFarshad(RS, S) - 2800) / 2800 < 0.20,
   'got ' + C.PB.petroskyFarshad(RS, S));

section('2. Bubble point responds correctly to the inputs');
Object.keys(C.PB).forEach(function (k) {
  var light = C.PB[k](RS, Object.assign({}, S, { api: 45 }));
  var heavy = C.PB[k](RS, Object.assign({}, S, { api: 25 }));
  ok(k + ': Pb falls as the oil gets lighter', light < heavy, light + ' vs ' + heavy);
  ok(k + ': Pb rises with Rs', C.PB[k](RS * 1.5, S) > C.PB[k](RS, S));
  ok(k + ': Pb rises with temperature', C.PB[k](RS, Object.assign({}, S, { tempF: 250 })) > C.PB[k](RS, S));
});

section('3. Rs(p) inverts Pb(Rs) exactly');
Object.keys(C.PB).forEach(function (k) {
  var s = Object.assign({}, S, { pb: C.PB[k](RS, S) });
  near(k + ': Rs(Pb) = Rsb', C.solutionGor(k, s.pb, s), RS, 1e-6);
  ok(k + ': Rs increases with pressure',
     C.solutionGor(k, 0.4 * s.pb, s) < C.solutionGor(k, 0.8 * s.pb, s));
  ok(k + ': Rs clipped at Rsb above Pb', C.solutionGor(k, 2 * s.pb, s) === RS);
});

section('4. Oil FVF and viscosity (reference values)');
near('Bo Standing',          C.BO.standing(RS, S),        1.3351887, 1e-6);
near('Bo Glaso',             C.BO.glaso(RS, S),           1.3102581, 1e-6);
near('Bo Al-Marhoun',        C.BO.alMarhoun(RS, S),       1.3347652, 1e-6);
near('Bo Petrosky-Farshad',  C.BO.petroskyFarshad(RS, S), 1.3331954, 1e-6);
near('mu_od Beggs-Robinson', C.MU_OD.beggsRobinson(S),    2.1833493, 1e-6);
near('mu_od Beal',           C.MU_OD.beal(S),             1.6656215, 1e-6);
near('mu_od Glaso',          C.MU_OD.glaso(S),            1.7446399, 1e-6);
near('mu_od Ng-Egbogah',     C.MU_OD.ngEgbogah(S),        2.2968617, 1e-6);
near('mu_ob Beggs-Robinson', C.MU_OB.beggsRobinson(C.MU_OD.beggsRobinson(S), RS), 0.5776164, 1e-6);
ok('Bo -> ~1.0 as Rs -> 0', Math.abs(C.BO.standing(0, S) - 1.0) < 0.06, C.BO.standing(0, S));
ok('dissolved gas thins the oil', C.MU_OB.beggsRobinson(2.18, RS) < 2.18);
ok('undersaturated oil thickens above Pb',
   C.MU_OU.vasquezBeggs(0.578, 4000, 2463) > 0.578 &&
   C.MU_OU.petroskyFarshad(0.578, 4000, 2463) > 0.578);

section('5. Gas z-factor');
near('Standing-Katz anchor z(Ppr=2.0, Tpr=1.5) ~ 0.82', C.ZFACTOR.dak(2.0, 1.5), 0.82, 0.02);
[[0.5, 1.1], [1.0, 1.3], [2.0, 1.5], [4.0, 2.0], [6.0, 1.8], [8.0, 2.4]].forEach(function (pt) {
  var d = C.ZFACTOR.dak(pt[0], pt[1]), h = C.ZFACTOR.hallYarborough(pt[0], pt[1]);
  ok('DAK vs Hall-Yarborough agree within 1.5% at Ppr=' + pt[0] + ', Tpr=' + pt[1],
     Math.abs(d - h) / h < 0.015, d.toFixed(4) + ' vs ' + h.toFixed(4));
});
ok('z -> 1 at low pressure', Math.abs(C.ZFACTOR.dak(0.01, 1.5) - 1) < 0.01);
ok('z stays physical over a wide grid', (function () {
  for (var ppr = 0.2; ppr <= 12; ppr += 0.4) {
    for (var tpr = 1.05; tpr <= 3.0; tpr += 0.15) {
      var z = C.ZFACTOR.dak(ppr, tpr);
      if (!(z > 0.15 && z < 3.0) || !isFinite(z)) return false;
    }
  }
  return true;
})());

section('6. Pseudo-criticals and non-hydrocarbon corrections');
var pcSweet = C.pseudoCriticals(0.75, { method: 'sutton' });
near('Sutton Tpc (0.75 sg)', pcSweet.tpc, 169.2 + 349.5 * 0.75 - 74.0 * 0.5625, 1e-9);
var pcSour = C.pseudoCriticals(0.75, { method: 'sutton', yCO2: 0.05, yH2S: 0.10 });
ok('Wichert-Aziz lowers Tpc for sour gas', pcSour.tpc < pcSweet.tpc, pcSour.tpc + ' vs ' + pcSweet.tpc);
ok('Wichert-Aziz epsilon is positive for sour gas', pcSour.eps > 0);

section('7. Gas density, FVF and viscosity (reference values)');
near('rho_g at 3000 psia, z = 0.9', C.gasDensity(0.9, 3000, 180, 0.75), 10.5477043, 1e-6);
near('mu_g Lee-Gonzalez-Eakin', C.MU_G.leeGonzalezEakin(10.5477043, 180, 0.75), 0.0203499, 1e-5);
near('Bg at 3000 psia, z = 0.9', C.gasBg(0.9, 3000, 180), 0.0282793 * 0.9 * 639.67 / 3000, 1e-9);
ok('cg ~ 1/p at low pressure',
   Math.abs(C.gasCompressibility('dak', 100, 180, 0.75, {}) - 1 / 100) / (1 / 100) < 0.05);

section('8. Formation water (reference values)');
near('Bw at 3000 psia, 180 degF', C.waterBw(3000, 180), 1.0272697, 1e-6);
near('mu_w at 3 wt% NaCl',        C.waterViscosity(3000, 180, 3.0), 0.4302322, 1e-6);
ok('cw is of order 3e-6 1/psi', (function () {
  var cw = C.waterCompressibility(3000, 180, 3.0);
  return cw > 1e-6 && cw < 6e-6;
})(), C.waterCompressibility(3000, 180, 3.0));
ok('brine is denser than fresh water', C.waterDensitySC(10) > C.waterDensitySC(0));

section('9. Model assembly and physical consistency');
var m = M.build({ api: 35, gammaG: 0.75, rsb: 600, tempF: 180, pMax: 6000, nSat: 12, nUnsat: 5 });
near('model Pb matches the correlation', m.pb, C.PB.standing(600, S), 1e-9);
ok('table spans the requested pressure range',
   Math.abs(m.oil[m.oil.length - 1].p - 6000) < 1e-6 && m.oil[0].p > 0);
ok('the bubble point is a table node',
   m.oil.some(function (r) { return Math.abs(r.p - m.pb) < 1e-6; }));
ok('Rs is monotonic and capped at Rsb', (function () {
  for (var i = 1; i < m.oil.length; i++) {
    if (m.oil[i].rs < m.oil[i - 1].rs - 1e-9) return false;
    if (m.oil[i].rs > m.rsb + 1e-9) return false;
  }
  return true;
})());
ok('Bo peaks at the bubble point', (function () {
  var maxRow = m.oil.reduce(function (a, b) { return b.bo > a.bo ? b : a; });
  return Math.abs(maxRow.p - m.pb) < 1e-6;
})());
ok('oil viscosity is minimum at the bubble point', (function () {
  var minRow = m.oil.reduce(function (a, b) { return b.muo < a.muo ? b : a; });
  return Math.abs(minRow.p - m.pb) < 1e-6;
})());
ok('Bo and mu_o are continuous across Pb', (function () {
  var i = m.oil.findIndex(function (r) { return Math.abs(r.p - m.pb) < 1e-6; });
  return Math.abs(m.oil[i].bo - m.bob) < 1e-9 && Math.abs(m.oil[i].muo - m.muob) < 1e-9;
})());
ok('Bg decreases monotonically with pressure', (function () {
  for (var i = 1; i < m.gas.length; i++) if (m.gas[i].bg > m.gas[i - 1].bg) return false;
  return true;
})());
ok('gas viscosity increases monotonically with pressure', (function () {
  for (var i = 1; i < m.gas.length; i++) if (m.gas[i].mug < m.gas[i - 1].mug) return false;
  return true;
})());
ok('oil density decreases as gas goes into solution', (function () {
  var sat = m.oil.filter(function (r) { return r.saturated; });
  return sat[0].rhoO > sat[sat.length - 1].rhoO;
})());
ok('PVTO branches do not cross', (function () {
  for (var i = 1; i < m.pvto.length; i++) {
    var a = m.pvto[i - 1].rows, b = m.pvto[i].rows;
    if (b[b.length - 1].bo < a[a.length - 1].bo) return false;
  }
  return true;
})());

section('10. Specification by measured bubble point and calibration');
var mp = M.build({ api: 35, gammaG: 0.75, spec: 'pb', pbMeas: 3200, tempF: 180, pMax: 6000 });
near('spec=pb reproduces the measured Pb', mp.pb, 3200, 1e-6);
near('spec=pb back-solves a consistent Rsb', C.PB.standing(mp.rsb, S), 3200, 1e-5);
var mc = M.build({
  api: 35, gammaG: 0.75, rsb: 600, tempF: 180, pMax: 6000,
  calib: { pbMeas: 3000, bobMeas: 1.42 }
});
near('calibrated Pb honours the measurement', mc.pb, 3000, 1e-9);
near('calibrated Bob honours the measurement', mc.bob, 1.42, 1e-9);
near('Rs still reaches Rsb at the calibrated Pb',
     mc.oil.filter(function (r) { return r.saturated; }).pop().rs, 600, 1e-6);
ok('calibration leaves Rs monotonic', (function () {
  for (var i = 1; i < mc.oil.length; i++) if (mc.oil[i].rs < mc.oil[i - 1].rs - 1e-9) return false;
  return true;
})());

section('11. Export formats');
var ecl = E.eclipse(m, 'field');
['DENSITY', 'PVTO', 'PVDG', 'PVTW', 'ROCK', 'FIELD'].forEach(function (kw) {
  ok('Eclipse deck contains ' + kw, new RegExp('^' + kw + '\\s*$', 'm').test(ecl));
});
ok('every PVTO record is terminated', (function () {
  var body = ecl.split('PVTO\n')[1].split('\n/\n')[0];
  var slashes = body.split('\n').filter(function (l) { return /\/\s*$/.test(l); }).length;
  return slashes === m.pvto.length;
})());
function pvtoRecordHeads(deck) {
  /* a record head carries four columns (Rs, Pbub, Bo, Visc); continuation
     rows leave the Rs column blank */
  return deck.split('PVTO\n')[1].split('\n/\n')[0].trim().split('\n')
    .map(function (l) { return l.replace(/\/\s*$/, '').trim().split(/\s+/); })
    .filter(function (c) { return c.length === 4; });
}
ok('PVTO has one record head per saturated node',
   pvtoRecordHeads(ecl).length === m.pvto.length);
ok('PVTO Rs is written in Mscf/STB', (function () {
  var heads = pvtoRecordHeads(ecl);
  var rsb = parseFloat(heads[heads.length - 1][0]);
  return Math.abs(rsb - m.rsb / 1000) < 1e-4;
})(), 'last head = ' + pvtoRecordHeads(ecl).pop().join(' '));
ok('no unparsable numbers in the deck', (function () {
  return ecl.split('\n').every(function (l) {
    if (/^\s*(--|$)/.test(l) || /^[A-Z]+\s*$/.test(l)) return true;
    return l.replace(/\//g, '').trim().split(/\s+/).every(function (t) {
      return t === '' || isFinite(parseFloat(t));
    });
  });
})());
var eclM = E.eclipse(m, 'metric');
ok('metric deck is labelled METRIC', /^METRIC\s*$/m.test(eclM));
ok('metric pressures are converted to bar', (function () {
  var rows = eclM.split('PVDG\n')[1].split('\n/')[0].trim().split('\n');
  var pFirst = parseFloat(rows[0].trim().split(/\s+/)[0]);
  return Math.abs(pFirst - m.gas[0].p * 0.0689475729) < 1e-2;
})());
ok('metric Rs is converted to sm3/sm3', (function () {
  var heads = pvtoRecordHeads(eclM);
  var rs = parseFloat(heads[heads.length - 1][0]);
  return Math.abs(rs - m.rsb * 0.178107607) < 1e-2;
})());
var imex = E.cmg(m, 'field');
['\\*MODEL \\*BLACKOIL', '\\*PVT \\*BG 1', '\\*DENSITY \\*OIL', '\\*CO ', '\\*BWI'].forEach(function (kw) {
  ok('IMEX deck contains ' + kw.replace(/\\/g, ''), new RegExp(kw).test(imex));
});
function imexTable(deck) {
  var rows = [];
  deck.split('*PVT *BG 1\n')[1].split('\n').every(function (l) {
    if (!l.trim()) return false;
    rows.push(l.trim().split(/\s+/));
    return true;
  });
  return rows;
}
ok('IMEX gas expansion factor is 5.6146/Bg (scf/bbl)', (function () {
  var rows = imexTable(imex);
  var eg = parseFloat(rows[0][3]);
  return Math.abs(eg - 5.614583 / m.gas[0].bg) / eg < 1e-4;
})());
ok('IMEX saturated table ends at the bubble point', (function () {
  var rows = imexTable(imex);
  return Math.abs(parseFloat(rows[rows.length - 1][0]) - m.pb) < 0.5;
})());
ok('IMEX table holds only saturated nodes',
   imexTable(imex).length === m.oil.filter(function (r) { return r.saturated; }).length);
var csv = E.csv(m);
ok('CSV has one data row per pressure node', (function () {
  var lines = csv.split('\n').filter(function (l) { return l && !/^#/.test(l); });
  return lines.length === m.oil.length + 1;
})());
ok('CSV parses as numbers', (function () {
  var lines = csv.split('\n').filter(function (l) { return l && !/^#/.test(l); });
  return lines.slice(1).every(function (l) {
    var c = l.split(',');
    return isFinite(parseFloat(c[0])) && isFinite(parseFloat(c[7]));
  });
})());
ok('JSON round-trips', (function () {
  var j = JSON.parse(E.json(m));
  return j.oil.length === m.oil.length && Math.abs(j.pb - m.pb) < 1e-9;
})());
ok('every export carries the provenance header', (function () {
  return /PhaseWiz \(Black-Oil PVT Generator/.test(ecl) && /PhaseWiz \(Black-Oil PVT Generator/.test(imex) &&
         /PhaseWiz \(Black-Oil PVT Generator/.test(csv) && /CORRELATIONS/.test(ecl);
})());

section('12. Robustness across a fluid sweep');
var swept = 0, refused = 0, bad = [];
[20, 30, 40, 50].forEach(function (api) {
  [0.65, 0.85, 1.05].forEach(function (gg) {
    [120, 200, 280].forEach(function (t) {
      [100, 500, 1200, 2000].forEach(function (rsb) {
        Object.keys(C.PB).forEach(function (pbCorr) {
          var mm;
          try {
            mm = M.build({ api: api, gammaG: gg, rsb: rsb, tempF: t, pMax: 8000,
                           nSat: 8, nUnsat: 4, corr: { pb: pbCorr } });
          } catch (e) {
            /* A refusal is acceptable only when the correlation itself returns a
               non-physical bubble point; it must name the correlation and say so. */
            var raw = C.PB[pbCorr](rsb, { api: api, gammaG: gg, tempF: t, tSepF: 80, pSepPsia: 114.7 });
            if (!(raw <= 0) || !/non-physical bubble point/.test(e.message)) {
              bad.push([api, gg, t, rsb, pbCorr, e.message].join('/'));
            } else { refused++; }
            return;
          }
          swept++;
          var finite = mm.oil.every(function (r) { return isFinite(r.bo) && isFinite(r.muo) && r.bo > 0 && r.muo > 0; }) &&
                       mm.gas.every(function (r) { return isFinite(r.z) && r.z > 0.15 && isFinite(r.mug) && r.mug > 0; });
          if (!finite) bad.push([api, gg, t, rsb, pbCorr].join('/'));
        });
      });
    });
  });
});
ok(swept + ' fluid/correlation combinations produce finite, positive properties (' +
   refused + ' refused with a non-physical bubble point)',
   bad.length === 0, bad.slice(0, 5).join(' | '));

section('13. Cursor-linked fluid state (barrel)');
var fm = M.build({ api: 35, gammaG: 0.75, rsb: 600, tempF: 180, pMin: 100, pMax: 6000, nSat: 15, nUnsat: 6 });
near('table lookup is exact at a node', FS.interp(fm.oil, fm.pb, 'bo'), fm.bob, 1e-9);
ok('table lookup clamps outside the range',
   FS.interp(fm.oil, 1e9, 'rs') === fm.rsb && FS.interp(fm.oil, -5, 'rs') === fm.oil[0].rs);
var atPb = FS.barrelState(fm, fm.pb);
near('no free gas at the bubble point', atPb.freeGasScf, 0, 1e-6);
near('the cell is all liquid at the bubble point', atPb.liquidFrac, 1, 1e-9);
near('V/Vb is 1 at the bubble point', atPb.relVol, 1, 1e-9);
ok('above Pb nothing comes out of solution', (function () {
  for (var p = fm.pb + 50; p <= 6000; p += 250) {
    var s = FS.barrelState(fm, p);
    if (s.freeGasScf > 1e-9 || Math.abs(s.liquidFrac - 1) > 1e-9) return false;
  }
  return true;
})());
ok('below Pb the gas fraction grows as pressure falls', (function () {
  var prev = -1;
  for (var p = fm.pb; p >= 100; p -= 100) {
    var g = FS.barrelState(fm, p).gasFrac;
    if (g < prev - 1e-12) return false;
    prev = g;
  }
  return prev > 0.8;
})());
ok('below Pb the cell expands as pressure falls', (function () {
  var prev = 0;
  for (var p = fm.pb; p >= 100; p -= 100) {
    var v = FS.barrelState(fm, p).totalRb;
    if (v < prev - 1e-9) return false;
    prev = v;
  }
  return prev > FS.barrelState(fm, fm.pb).totalRb;
})());
ok('dissolved fraction falls monotonically with pressure', (function () {
  var prev = 2;
  for (var p = fm.pb; p >= 100; p -= 100) {
    var d = FS.barrelState(fm, p).dissolvedFrac;
    if (d > prev + 1e-12) return false;
    prev = d;
  }
  return prev < 0.1;
})());
ok('liquid and gas fractions sum to one', (function () {
  for (var p = 100; p <= 6000; p += 137) {
    var s = FS.barrelState(fm, p);
    if (Math.abs(s.liquidFrac + s.gasFrac - 1) > 1e-12) return false;
  }
  return true;
})());
ok('free gas volume equals the evolved gas times Bg', (function () {
  var s = FS.barrelState(fm, 1000);
  var bg = FS.interp(fm.gas, 1000, 'bg');
  return Math.abs(s.freeGasRb - s.freeGasScf * bg / 5.614583) < 1e-12;
})());

section('14. Schematic phase envelope');
var env = FS.phaseEnvelope(fm);
near('the bubble branch passes through the computed bubble point',
     env.bubbleAt(fm.input.tempF), fm.pb, 1e-9);
ok('the critical point sits above and right of the bubble point',
   env.pc > fm.pb && env.tc > fm.input.tempF, env.pc + ' / ' + env.tc);
ok('the bubble branch rises monotonically with temperature', (function () {
  for (var i = 1; i < env.bubble.length; i++) {
    if (env.bubble[i].p <= env.bubble[i - 1].p) return false;
  }
  return true;
})());
ok('the bubble branch starts at standard conditions and ends at the critical point',
   Math.abs(env.bubble[0].t - 60) < 1e-9 && Math.abs(env.bubble[0].p - 14.696) < 1e-6 &&
   Math.abs(env.bubble[env.bubble.length - 1].t - env.tc) < 1e-6 &&
   Math.abs(env.bubble[env.bubble.length - 1].p - env.pc) < 1e-6);
ok('the dew branch starts at the critical point and turns back to low pressure',
   Math.abs(env.dew[0].t - env.tc) < 1e-6 &&
   env.dew[env.dew.length - 1].p < 0.05 * env.pc);
ok('the cricondentherm lies beyond the critical temperature', env.tMax > env.tc);
ok('quality lines fan out from the critical point', env.quality.every(function (q) {
  return Math.abs(q.points[0].t - env.tc) < 1e-6 && Math.abs(q.points[0].p - env.pc) < 1e-6;
}));
ok('quality lines are ordered between the two branches', (function () {
  var k = 20, a = env.quality[0].points[k], b = env.quality[1].points[k], c = env.quality[2].points[k];
  return a.t < b.t && b.t < c.t;    /* 75% closest to the bubble line */
})());
ok('a heavier, lower-GOR fluid sits further from its critical point', (function () {
  var heavy = FS.phaseEnvelope(M.build({ api: 18, gammaG: 0.65, rsb: 120, tempF: 130, pMin: 50, pMax: 3000 }));
  var vol = FS.phaseEnvelope(M.build({ api: 45, gammaG: 0.85, rsb: 1800, tempF: 250, pMin: 200, pMax: 8000, corr: { pb: 'glaso' } }));
  return heavy.dT > vol.dT && heavy.fluidType === 'black oil' && vol.fluidType !== 'black oil';
})());
ok('the envelope is anchored for every preset fluid', (function () {
  var cases = [
    { api: 38, gammaG: 0.72, rsb: 900, tempF: 200, pMax: 6500 },
    { api: 18, gammaG: 0.65, rsb: 120, tempF: 130, pMin: 50, pMax: 3000 },
    { api: 45, gammaG: 0.85, rsb: 1800, tempF: 250, pMin: 200, pMax: 8000 },
    { api: 30, gammaG: 0.88, rsb: 500, tempF: 210, pMax: 5500, yH2S: 0.08, yCO2: 0.04 }
  ];
  return cases.every(function (c) {
    var mm = M.build(c), ee = FS.phaseEnvelope(mm);
    return Math.abs(ee.bubbleAt(c.tempF) - mm.pb) / mm.pb < 1e-9 && ee.pc > mm.pb && isFinite(ee.tMax);
  });
})());
var st = FS.stateAt(env, fm, fm.pb + 500);
ok('state above Pb reports a single liquid phase',
   st.phase === 'Single-phase liquid' && Math.abs(st.liquidFrac - 1) < 1e-9);
ok('state below Pb reports two phases',
   FS.stateAt(env, fm, fm.pb - 500).phase === 'Two-phase');

section('15. Gas reservoirs - recombination and model assembly');
near('well-stream gravity (McCain) reference value', C.wellstreamGravity(0.7, 100, 50), 0.98670481, 1e-6);
ok('no condensate leaves the separator gravity unchanged', C.wellstreamGravity(0.7, 0, 50) === 0.7);
ok('richer gas is heavier', C.wellstreamGravity(0.7, 200, 50) > C.wellstreamGravity(0.7, 50, 50));
near('condensate MW = 5954/(API - 8.811)', C.condensateMW(50), 5954 / 41.189, 1e-12);
ok('well-stream factor is 1 for a dry gas and above 1 otherwise',
   C.wellstreamFactor(0, 50) === 1 && C.wellstreamFactor(100, 50) > 1);

var GBASE = { fluid: 'gas', gammaG: 0.68, tempF: 230, apiC: 55, pMin: 200, pMax: 6000,
              tSepF: 80, pSepPsia: 514.7, nSat: 20 };
function gm(o) { return M.build(Object.assign({}, GBASE, o)); }
var gDry = gm({ gasKind: 'dry', cgr: 50 });
var gWet = gm({ gasKind: 'wet', cgr: 12 });

ok('fluid flag is carried on every model', gDry.fluid === 'gas' && M.build({}).fluid === 'oil');
ok('only dry and wet gas are modelled - a condensate input falls back to dry',
   M.build({ fluid: 'gas', gasKind: 'condensate', gammaG: 0.7, cgr: 90, apiC: 52, tempF: 250 }).gasKind === 'dry');
ok('neither gas has a saturation pressure in the reservoir',
   gDry.psat === null && gWet.psat === null);
ok('a dry gas ignores any CGR entered', gDry.cgr === 0 && gDry.gammaW === 0.68 && gDry.fws === 1 &&
   gDry.gas.every(function (g) { return g.rv === 0 && Math.abs(g.bg - g.bgw) < 1e-15; }));
ok('dry-gas Bg = 0.0282793 z T / p', gDry.gas.every(function (g) {
  return Math.abs(g.bg - 0.0282793 * g.z * (230 + 459.67) / g.p) < 1e-12;
}));
ok('Eg is 1/Bg at every node', gWet.gas.every(function (g) { return Math.abs(g.eg - 1 / g.bg) < 1e-12; }));
ok('wet gas: reservoir gas is heavier than separator gas', gWet.gammaW > gWet.input.gammaG);
ok('wet gas: Bg on the separator basis = well-stream Bg x well-stream factor',
   gWet.gas.every(function (g) { return Math.abs(g.bg - g.bgw * gWet.fws) < 1e-12; }));
ok('wet gas: Rv stays at the CGR at every pressure',
   gWet.gas.every(function (g) { return g.rv === 12; }));
ok('Bg falls monotonically with pressure', [gDry, gWet].every(function (m) {
  for (var i = 1; i < m.gas.length; i++) if (m.gas[i].bg >= m.gas[i - 1].bg) return false;
  return true;
}));
ok('a rich wet gas is flagged as a possible condensate',
   gm({ gasKind: 'wet', cgr: 120 }).warnings.some(function (w) { return /gas condensate/.test(w); }));
ok('clean dry and wet gases carry no QC warnings',
   gDry.warnings.length === 0 && gWet.warnings.length === 0, gDry.warnings.concat(gWet.warnings).join(' | '));

section('16. Gas barrel (single-phase expansion)');
ok('no liquid anywhere in the reservoir', [gDry, gWet].every(function (m) {
  for (var p = 200; p <= 6000; p += 200) {
    var s = FS.barrelState(m, p);
    if (s.liquidFrac !== 0 || s.gasFrac !== 1) return false;
  }
  return true;
}));
near('V/Vi is 1 at the top of the table', FS.barrelState(gWet, 6000).relVol, 1, 1e-9);
ok('the cell expands as pressure falls', (function () {
  var prev = 0;
  for (var p = 6000; p >= 200; p -= 100) {
    var v = FS.barrelState(gDry, p).relVol;
    if (v < prev - 1e-9) return false;
    prev = v;
  }
  return prev > 1;
})());
ok('the gas thins out as it expands', FS.barrelState(gDry, 1000).densityFrac < FS.barrelState(gDry, 4000).densityFrac);
ok('the barrel reports the vaporised condensate a wet gas carries',
   FS.barrelState(gWet, 3000).rv === 12 && FS.barrelState(gDry, 3000).rv === 0);

section('17. Gas phase envelopes');
var eWet = FS.phaseEnvelope(gWet), eDry = FS.phaseEnvelope(gDry);
ok('wet gas: cricondentherm below the reservoir temperature, separator inside',
   eWet.tct < 230 && eWet.sep.inside && !eWet.inside(230, 2000));
ok('dry gas: cricondentherm below the separator temperature, separator outside',
   eDry.tct < 80 && !eDry.sep.inside);
ok('the critical point sits at the gas pseudo-criticals, pressure a little above Ppc',
   Math.abs(eDry.tc - (gDry.pcrit.tpc - 459.67)) < 1e-9 && eDry.pc > gDry.pcrit.ppc);
ok('fluid type follows the gas type', eDry.fluidType === 'dry gas' && eWet.fluidType === 'wet gas');
ok('neither envelope reports a saturation pressure', eDry.psat === null && eWet.psat === null);
ok('state reporting is single-phase gas at every pressure', [[eDry, gDry], [eWet, gWet]].every(function (c) {
  for (var p = 200; p <= 6000; p += 400) if (FS.stateAt(c[0], c[1], p).phase !== 'Single-phase gas') return false;
  return true;
}));

section('18. Gas exports');
var eclW = E.generate(gWet, 'eclipse', 'field'), eclD = E.generate(gDry, 'eclipse', 'field');
['DENSITY', 'PVDG', 'PVTW', 'ROCK'].forEach(function (kw) {
  ok('gas deck contains ' + kw, new RegExp('^' + kw + '\\s*$', 'm').test(eclW));
});
ok('no live-oil or wet-gas keywords in a gas deck',
   !/^PVTO\s*$/m.test(eclW) && !/^PVTG\s*$/m.test(eclW) && !/^PVTO\s*$/m.test(eclD));
ok('PVDG carries one row per pressure node in rb/Mscf', (function () {
  var body = eclD.split(/^PVDG\s*$/m)[1].split(/^\/\s*$/m)[0];
  var rows = body.split('\n').filter(function (l) { return /^\s+\d/.test(l); });
  if (rows.length !== gDry.gas.length) return false;
  var first = rows[0].trim().split(/\s+/);
  return Math.abs(parseFloat(first[1]) - gDry.gas[0].bg * 1000 / 5.614583) < 1e-5;
})());

/* CMG IMEX gas decks follow the keyword set in the user-supplied example:
   dry gas *MODEL *GASWATER with *PVTG (p, Eg, visg); wet gas
   *MODEL *GASWATER_WITH_CONDENSATE with *PVTG *RV (p, Eg, Rv, visg). */
var cmgD = E.generate(gDry, 'cmg', 'field'), cmgW = E.generate(gWet, 'cmg', 'field');
ok('dry-gas CMG deck: *MODEL *GASWATER and a plain *PVTG table',
   /^\*MODEL \*GASWATER\b/m.test(cmgD) && /^\*PVTG\s*$/m.test(cmgD) && !/\*PVTG \*RV/.test(cmgD));
ok('wet-gas CMG deck: *MODEL *GASWATER_WITH_CONDENSATE and *PVTG *RV',
   /^\*MODEL \*GASWATER_WITH_CONDENSATE\b/m.test(cmgW) && /^\*PVTG \*RV\s*$/m.test(cmgW));
ok('CMG decks declare the surface densities they need',
   /^\*RESERVOIR \*GAS\s*$/m.test(cmgD) && /^\*DENSITY \*GAS/m.test(cmgD) && /^\*DENSITY \*WATER/m.test(cmgD) &&
   !/^\*DENSITY \*OIL/m.test(cmgD) && /^\*DENSITY \*OIL/m.test(cmgW));
ok('dry-gas *PVTG rows are p, Eg, visg', (function () {
  var body = cmgD.split(/^\*PVTG\s*$/m)[1];
  var rows = body.split('\n').filter(function (l) { return /^\s+\d/.test(l); });
  if (rows.length !== gDry.gas.length) return false;
  var f = rows[0].trim().split(/\s+/), g = gDry.gas[0];
  return f.length === 3 && Math.abs(parseFloat(f[0]) - g.p) < 0.01 &&
         Math.abs(parseFloat(f[1]) - g.eg) < 1e-3 && Math.abs(parseFloat(f[2]) - g.mug) < 1e-6;
})());
ok('wet-gas *PVTG *RV rows are p, Eg, Rv, visg with Rv in STB/MMscf', (function () {
  var body = cmgW.split(/^\*PVTG \*RV\s*$/m)[1];
  var rows = body.split('\n').filter(function (l) { return /^\s+\d/.test(l); });
  if (rows.length !== gWet.gas.length) return false;
  var f = rows[0].trim().split(/\s+/), g = gWet.gas[0];
  return f.length === 4 && Math.abs(parseFloat(f[1]) - g.eg) < 1e-3 &&
         Math.abs(parseFloat(f[2]) - 12) < 1e-6 && Math.abs(parseFloat(f[3]) - g.mug) < 1e-6;
})());
ok('the SI CMG deck converts pressure to kPa and Rv to m3/m3', (function () {
  var si = E.generate(gWet, 'cmg', 'metric');
  var rows = si.split(/^\*PVTG \*RV\s*$/m)[1].split('\n').filter(function (l) { return /^\s+\d/.test(l); });
  var f = rows[0].trim().split(/\s+/), g = gWet.gas[0];
  return /^\*INUNIT \*SI\s*$/m.test(si) && Math.abs(parseFloat(f[0]) - g.p * 6.89475729) < 0.05 &&
         Math.abs(parseFloat(f[2]) - 12 * 5.614583e-6) < 1e-10;
})());
ok('gas CMG decks carry the water and rock sections',
   /^\*REFPW /m.test(cmgW) && /^\*BWI /m.test(cmgW) && /^\*CW /m.test(cmgW) &&
   /^\*CPOR /m.test(cmgW) && /^\*PRPOR /m.test(cmgW));
ok('gas CSV has one row per pressure with an Rv column', (function () {
  var lines = E.generate(gWet, 'csv').split('\n').filter(function (l) { return l && !/^#/.test(l); });
  return /Rv_STB_MMscf/.test(lines[0]) && !/Liquid_dropout/.test(lines[0]) && lines.length - 1 === gWet.gas.length;
})());
ok('every gas export header states the single-phase scope',
   /single-phase gas/.test(eclW) && /single-phase gas/.test(cmgW));

section('19. Brine salinity reporting (page takes ppm, correlations take wt%)');
ok('every deck header reports salinity in ppm with the weight percent beside it', (function () {
  var m = M.build({ api: 35, gammaG: 0.75, rsb: 600, tempF: 180, pMax: 6000, salinity: 3 });
  var line = E.generate(m, 'eclipse', 'field').split('\n').filter(function (l) { return /Brine salinity/.test(l); })[0];
  return /30000 ppm NaCl equivalent \(3\.000 wt%\)/.test(line);
})());
ok('the gas decks report it the same way', (function () {
  var g = M.build({ fluid: 'gas', gasKind: 'wet', gammaG: 0.68, cgr: 12, apiC: 58, tempF: 230,
                    pMax: 6000, salinity: 5 });
  return /50000 ppm NaCl equivalent \(5\.000 wt%\)/.test(
    E.generate(g, 'cmg', 'field').split('\n').filter(function (l) { return /Brine salinity/.test(l); })[0]);
})());
ok('water properties still respond to salinity', (function () {
  var fresh = M.build({ api: 35, gammaG: 0.75, rsb: 600, tempF: 180, pMax: 6000, salinity: 0.1 });
  var briny = M.build({ api: 35, gammaG: 0.75, rsb: 600, tempF: 180, pMax: 6000, salinity: 20 });
  return briny.rhoWsc > fresh.rhoWsc && briny.water[0].muw > fresh.water[0].muw;
})());

section('20. Robustness across a gas sweep');
ok('every gas case builds finite, positive tables', (function () {
  var bad = [];
  ['dry', 'wet'].forEach(function (kind) {
    [0.56, 0.65, 0.8, 0.95].forEach(function (g) {
      [120, 200, 300].forEach(function (t) {
        [5, 25, 60].forEach(function (cgr) {
          [[0, 0, 0], [0.06, 0.10, 0.02]].forEach(function (inert) {
            try {
              var m = M.build({ fluid: 'gas', gasKind: kind, gammaG: g, tempF: t, cgr: cgr, apiC: 50,
                                pMin: 150, pMax: 8000, tSepF: 80, pSepPsia: 314.7,
                                yCO2: inert[0], yH2S: inert[1], yN2: inert[2] });
              var fine = m.gas.every(function (r) {
                return r.bg > 0 && r.eg > 0 && r.z > 0.2 && r.mug > 0 && isFinite(r.cg) && r.rv >= 0;
              });
              var e = FS.phaseEnvelope(m);
              var decks = E.generate(m, 'cmg', 'field').length > 500 && E.generate(m, 'eclipse', 'metric').length > 500;
              if (!fine || !isFinite(e.tct) || !isFinite(e.pc) || !decks) bad.push([kind, g, t, cgr].join('/'));
            } catch (ex) { bad.push([kind, g, t, cgr, ex.message].join('/')); }
          });
        });
      });
    });
  });
  if (bad.length) console.log('     ' + bad.slice(0, 5).join('\n     '));
  return bad.length === 0;
})());


section('21. Laboratory data: tuning and correlation ranking');
(function () {
  var base = { api: 35, gammaG: 0.75, rsb: 600, tempF: 180, tSepF: 80, pSepPsia: 114.7, pMax: 6000 };
  var clone = function (o, extra) { var r = JSON.parse(JSON.stringify(o)); for (var k in extra) r[k] = extra[k]; return r; };

  /* no tuning = the published correlations, bit for bit */
  var m0 = M.build(base), m1 = M.build(clone(base, { tuning: { pbMult: 1, boMult: 1 } }));
  ok('unit multipliers leave the model unchanged',
     m0.pb === m1.pb && m0.oil.every(function (r, i) { return r.bo === m1.oil[i].bo && r.muo === m1.oil[i].muo; }));
  ok('an untuned model reports no tuning', m0.tuning === null);

  /* model.at() is the table's own evaluator */
  ok('model.at(p) reproduces every oil and gas table row', m0.oil.every(function (r, i) {
    var a = m0.at(r.p), g = m0.gas[i];
    return Math.abs(a.bo - r.bo) < 1e-12 && Math.abs(a.rs - r.rs) < 1e-9 &&
           Math.abs(a.muo - r.muo) < 1e-12 && Math.abs(a.z - g.z) < 1e-12 && Math.abs(a.mug - g.mug) < 1e-15;
  }));
  ok('model.at is not serialised into the JSON export', !/"at"/.test(E.generate(m0, 'json', 'field')));

  /* each multiplier does what it says */
  var t = M.build(clone(base, { tuning: { pbMult: 1.1, boMult: 0.9, muodMult: 1.3, tpcMult: 1.02, mugMult: 1.1 } }));
  near('pbMult stretches Pb', t.pb, m0.pbCalc * 1.1, 1e-9);
  near('boMult scales Bob - 1', t.bob - 1, 0.9 * (C.BO.standing(600, { api: 35, gammaG: 0.75, tempF: 180, tSepF: 80, pSepPsia: 114.7 }) - 1), 1e-9);
  near('muodMult scales the dead-oil viscosity', t.muod, m0.muod * 1.3, 1e-12);
  near('tpcMult scales Tpc', t.pcrit.tpc, m0.pcrit.tpc * 1.02, 1e-12);
  ok('tuned PVTO still passes the simulator consistency checks',
     !t.warnings.some(function (w) { return /monoton|cross/.test(w); }), t.warnings.join(' | '));

  /* synthetic laboratory data from known multipliers is recovered */
  var truth = { pbMult: 1.12, boMult: 0.93, coMult: 1.4, muodMult: 1.3, muouMult: 0.7,
                tpcMult: 1.03, ppcMult: 0.97, mugMult: 1.08 };
  var ref = M.build(clone(base, { tuning: truth, pointsOnly: true }));
  var rows = [5000, 4000, 3000, ref.pb, 2400, 2000, 1500, 1000, 600, 300, 100].map(function (p) {
    var r = ref.at(p); return { p: p, rs: r.rs, bo: r.bo, muo: r.muo, z: r.z, mug: r.mug };
  });
  var reg = TU.regress(base, { rows: rows });
  Object.keys(truth).forEach(function (k) { near('regression recovers ' + k, reg.tuning[k], truth[k], 2e-3); });
  ok('every property fits to better than 0.1 % AARE after tuning', Object.keys(reg.after).every(function (k) {
    return !reg.after[k].n || reg.after[k].aare < 0.1;
  }));

  var reg2 = TU.regress(base, { pb: 2750, muod: 3.1, rows: rows });
  near('a measured Pb is honoured exactly', M.build(clone(base, { tuning: reg2.tuning })).pb, 2750, 1e-9);
  near('a measured dead-oil viscosity is honoured exactly', M.build(clone(base, { tuning: reg2.tuning })).muod, 3.1, 1e-9);
  ok('Pb specified as an input is not moved by the regression',
     TU.regress(clone(base, { spec: 'pb', pbMeas: 2500 }), { pb: 2800, rows: rows }).tuning.pbMult === 1);

  /* tuning never worsens the fit: a wrong correlation gets multiplier 1 or better */
  var worst = TU.regress(clone(base, { corr: { pb: 'petroskyFarshad' } }), { rows: rows });
  ok('tuned AARE never exceeds untuned AARE', Object.keys(worst.after).every(function (k) {
    var a = worst.after[k], b = worst.before[k];
    return !a.n || !b.n || a.n !== b.n || a.aare <= b.aare + 1e-9;
  }));

  /* ranking: the generating correlation wins its family */
  var sc = TU.screen(base, { rows: rows });
  var fam = function (c) { return sc.filter(function (f) { return f.corr === c; })[0]; };
  ok('ranking picks the correlation the data came from for Rs', fam('pb').best === 'standing', fam('pb') && fam('pb').best);
  ok('ranking picks the correlation the data came from for Bo', fam('bo').best === 'standing', fam('bo') && fam('bo').best);
  ok('ranking covers all nine oil-mode families', sc.length === 9, sc.length);
  ok('every ranked candidate carries its own tuning, so its tuned curve can be drawn',
     sc.every(function (f) { return f.rows.every(function (r) { return r.error || (r.tuning && r.tuning.pbMult > 0); }); }));

  /* gas reservoir */
  var gi = { fluid: 'gas', gasKind: 'wet', gammaG: 0.68, cgr: 12, apiC: 58, tempF: 230, pMax: 6000 };
  var gref = M.build(clone(gi, { tuning: { tpcMult: 0.97, ppcMult: 1.04, mugMult: 0.9 }, pointsOnly: true }));
  var grows = [500, 1500, 3000, 4500, 6000].map(function (p) { var q = gref.at(p); return { p: p, z: q.z, mug: q.mug }; });
  var greg = TU.regress(gi, { rows: grows });
  near('gas: Tpc multiplier recovered', greg.tuning.tpcMult, 0.97, 2e-3);
  near('gas: Ppc multiplier recovered', greg.tuning.ppcMult, 1.04, 2e-3);
  near('gas: viscosity multiplier recovered', greg.tuning.mugMult, 0.9, 2e-3);
  var gm = M.build(clone(gi, { tuning: greg.tuning }));
  ok('gas: tuned z carries into Bg and Eg = 1/Bg', gm.gas.every(function (r) {
    return Math.abs(r.eg * r.bg - 1) < 1e-12 && Math.abs(r.bg - r.bgw * gm.fws) < 1e-15;
  }));
  ok('gas: oil-only laboratory columns are ignored', TU.normalize({ pb: 3000, rows: [{ p: 1000, bo: 1.2 }] }, 'gas').rows.length === 0);

  /* decks record the tuning */
  var tm = M.build(clone(base, { tuning: { pbMult: 1.1, fit: [{ label: 'Solution GOR', n: 9, before: 8.7, after: 0.4 }] } }));
  var deck = E.generate(tm, 'eclipse', 'field'), cdeck = E.generate(gm, 'cmg', 'field');
  ok('ECLIPSE header lists the multipliers and the fit',
     /TUNED TO LABORATORY DATA/.test(deck) && /Pb \/ Rs\(p\) stretch\s+: x 1\.1000/.test(deck) && /8\.70 -> 0\.40/.test(deck));
  ok('CMG gas header lists the multipliers', /\*\* TUNED TO LABORATORY DATA/.test(cdeck) && /Pseudo-critical T/.test(cdeck));
  ok('an untuned deck has no tuning block', !/TUNED TO LABORATORY/.test(E.generate(m0, 'eclipse', 'field')));

  /* spreadsheet paste */
  var pr = TU.parseTable('Pressure\tRs\tBo\npsia\tscf/STB\trb/STB\n3000\t600\t1.31\n2000\t\t1.25\n', ['p', 'rs', 'bo']);
  ok('pasted table: header and unit rows skipped, blanks kept as null',
     pr.length === 2 && pr[0].p === 3000 && pr[1].rs === null && pr[1].bo === 1.25, JSON.stringify(pr));
  ok('1-D minimiser finds a bracketed minimum',
     Math.abs(TU.minimize1D(function (m) { return Math.abs(Math.log(m / 1.37)); }, 0.5, 2).value - 1.37) < 1e-3);
})();

section('22. Several PVT reports: screening and the field-wide fit');
(function () {
  /* a synthetic field: the truth is the default correlations with these
     multipliers; lab values carry 0.2 - 1 % deterministic scatter */
  var truth = { pbMult: 1.07, boMult: 0.94, coMult: 1.25, muodMult: 1.35, muobMult: 1, muouMult: 0.8 };
  var seed = 11;
  function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
  function jit(v, s) { return v * (1 + (rnd() * 2 - 1) * s); }
  function r(v, d) { return Number(v.toFixed(d)); }
  function mk(id, type, f, sampling) {
    var m = M.build({ api: f.api, gammaG: f.gammaG, rsb: f.rsb, tempF: f.tempF, tuning: truth, pointsOnly: true });
    var ps = [m.pb + 2000, m.pb + 1000, m.pb, m.pb * 0.75, m.pb * 0.5, m.pb * 0.25, 200];
    var rows = ps.map(function (p) {
      p = Math.round(p); var q = m.at(p);
      return { p: p, rs: p >= m.pb ? f.rsb : r(jit(q.rs, 0.005), 0), bo: r(jit(q.bo, 0.001), 4), muo: r(jit(q.muo, 0.008), 3),
               z: p <= m.pb ? r(q.z, 4) : null, mug: p <= m.pb ? r(q.mug, 4) : null };
    });
    return { id: id, name: id, type: type, fluid: f, sampling: sampling,
             lab: { pb: r(jit(m.pb, 0.003), 0), muod: r(jit(m.muod, 0.005), 3), rows: rows } };
  }
  var base = { corr: JSON.parse(JSON.stringify(M.DEFAULTS.corr)) };
  var good = [
    mk('A1', 'bhs', { api: 34.2, gammaG: 0.76, rsb: 640, tempF: 186 }, { pRes: 4650, pwf: 3900, gor: 650, depth: 8550 }),
    mk('A2', 'bhs', { api: 35.0, gammaG: 0.78, rsb: 705, tempF: 182 }, { pRes: 4600, pwf: 3950, gor: 700, depth: 8300 }),
    mk('A3', 'bhs', { api: 34.6, gammaG: 0.77, rsb: 668, tempF: 184 }, { pRes: 4620, pwf: 4000, gor: 670, depth: 8420 }),
    mk('B1', 'sep', { api: 33.6, gammaG: 0.75, rsb: 585, tempF: 190 }, { pRes: 4700, gor: 590 })
  ];
  var typo = mk('T', 'bhs', { api: 34.4, gammaG: 0.77, rsb: 655, tempF: 185 }, { pRes: 4630, pwf: 3980, gor: 660, depth: 8480 });
  typo.lab.rows[4].bo = r(typo.lab.rows[4].bo + 0.07, 4);
  /* a bottomhole sample that lost gas: Pb well below its neighbours', and
     sampled below that Pb... */
  var lost = mk('L', 'bhs', { api: 33.9, gammaG: 0.76, rsb: 560, tempF: 189 }, { pRes: 4680, pwf: 2650, gor: 760, depth: 8740 });
  lost.lab.pb = r(lost.lab.pb * 0.8, 0);
  lost.sampling.pwf = r(lost.lab.pb * 0.95, 0);
  var recomb = mk('R', 'sep', { api: 34.8, gammaG: 0.77, rsb: 910, tempF: 185 }, { pRes: 4640, gor: 700 });

  var set = good.concat([typo, lost, recomb]);
  var scr = SM.screenSamples(base, set);
  var by = {}; scr.forEach(function (x) { by[x.id] = x; });
  var st = function (id, key) { return by[id].checks.filter(function (c) { return c.key === key; })[0].status; };
  ok('sound samples pass and are used', ['A1', 'A2', 'A3', 'B1'].every(function (id) {
    return by[id].status !== 'fail' && by[id].included;
  }), JSON.stringify(scr.map(function (x) { return [x.id, x.status]; })));
  ok('a Bo typo fails as a point out of line, and names the right point',
     st('T', 'points') === 'fail' && /at 2\d{3} psia|at 1\d{3} psia/.test(by.T.checks.filter(function (c) { return c.key === 'points'; })[0].detail) &&
     new RegExp(String(typo.lab.rows[4].bo)).test(by.T.checks.filter(function (c) { return c.key === 'points'; })[0].detail));
  ok('a two-phase bottomhole sample fails the sampling check', st('L', 'sampling') === 'fail');
  ok('its Pb stands out against the other samples', st('L', 'fieldPb') === 'fail');
  ok('and off the depth trend of the other bottomhole samples', st('L', 'fieldDepth') === 'fail');
  ok('a recombination at the wrong GOR fails the sampling check', st('R', 'sampling') === 'fail');
  ok('failed samples are left out by default', !by.T.included && !by.L.included && !by.R.included);
  ok('sound bottomhole samples sit on the depth trend', ['A1', 'A2', 'A3'].every(function (id) { return st(id, 'fieldDepth') === 'pass'; }));
  ok('separator samples are not tested against depth', st('B1', 'fieldDepth') === 'na');

  /* the engineer's override */
  var ov = set.map(function (x) { var c = JSON.parse(JSON.stringify(x)); if (c.id === 'T') c.include = true; if (c.id === 'A1') c.include = false; return c; });
  var scr2 = SM.screenSamples(base, ov);
  ok('Use overrides the screening both ways', scr2[4].included && scr2[4].overridden && !scr2[0].included && scr2[0].overridden);

  /* temperature falling with depth is flagged */
  var inv = good.map(function (x) { return JSON.parse(JSON.stringify(x)); });
  inv[0].sampling.depth = 8200; inv[1].sampling.depth = 8700;
  var scr3 = SM.screenSamples(base, inv);
  ok('a temperature that falls with depth is questioned',
     scr3.slice(0, 3).some(function (x) { return x.checks.filter(function (c) { return c.key === 'fieldDepth'; })[0].status !== 'pass'; }));

  /* field-wide fit on the accepted samples */
  var acc = set.filter(function (x) { return by[x.id].included; });
  var fit = SM.regressPooled(base, acc);
  near('pooled: Pb multiplier recovered', fit.tuning.pbMult, 1.07, 0.01);
  near('pooled: Bo multiplier recovered', fit.tuning.boMult, 0.94, 0.01);
  near('pooled: dead-oil viscosity multiplier recovered', fit.tuning.muodMult, 1.35, 0.02);
  ok('pooled: every sample reported, tuned AARE below 1 %', fit.perSample.length === 4 &&
     fit.props.filter(function (p) { return p.n; }).every(function (p) { return p.after < 1 && p.after <= p.before + 1e-9; }),
     JSON.stringify(fit.props.map(function (p) { return [p.key, p.after]; })));
  var one = SM.regressPooled(base, [good[0]]);
  var direct = TU.regress(SM.sampleInput(base, good[0]), good[0].lab);
  ok('one accepted sample: identical to the single-report regression',
     M.TUNING_KEYS.every(function (k) { return Math.abs(one.tuning[k] - direct.tuning[k]) < 1e-12; }));
  var fam = SM.rankFamilyPooled(base, acc, TU.FAMILIES.oil[1]);
  ok('pooled ranking scores every Bo correlation and picks the generating one',
     fam.rows.length === TU.FAMILIES.oil[1].list.length && fam.best === 'standing', JSON.stringify(fam && fam.best));
})();

section('23. Project files and credits');
(function () {
  var state = {
    name: 'Field X / study 2', fluid: 'oil', units: 'metric', labMode: 'several', now: new Date('2026-09-27T13:31:00Z'),
    inputs: { oil: { inputs: { fluid: 'oil', api: 34, lab: { rows: [] }, tune: true }, preset: '' }, gas: null },
    lab: { oil: { pb: 2700, rows: [] }, gas: { rows: [] } },
    samples: { list: [{ id: 'a', name: 'A-1' }], fieldTune: true }
  };
  var packed = PJ.pack(state);
  var back = PJ.unpack(JSON.stringify(packed));
  ok('project round-trips fluid, units, mode, inputs, lab and samples',
     back.fluid === 'oil' && back.units === 'metric' && back.labMode === 'several' && back.inputs.oil.inputs.api === 34 &&
     back.lab.oil.pb === 2700 && back.samples.list[0].name === 'A-1' && back.samples.fieldTune && back.inputs.gas === null);
  ok('case inputs are saved without their laboratory copy', packed.inputs.oil.inputs.lab === undefined && packed.inputs.oil.inputs.tune === undefined);
  ok('project carries the author', /Ankaj Kumar Sinha/.test(packed.copyright));
  var threw = function (t) { try { PJ.unpack(t); return null; } catch (e) { return e.message; } };
  ok('not JSON is refused', /not valid JSON/.test(threw('{nope')));
  ok('another JSON file is refused', /not a PVT Generator project/.test(threw('{"a":1}')));
  ok('a newer format is refused', /newer version/.test(threw(JSON.stringify({ kind: 'pvt-project', version: 99, inputs: {} }))));
  ok('file name from the project name and time', PJ.filename('Field X / study 2', new Date('2026-09-27T13:31:00Z')) === 'Field-X-study-2_2026-09-27_1331.json',
     PJ.filename('Field X / study 2', new Date('2026-09-27T13:31:00Z')));

  var m = M.build({ api: 35, gammaG: 0.75, rsb: 600, tempF: 180 });
  var g = M.build({ fluid: 'gas', gasKind: 'wet', gammaG: 0.68, cgr: 12, apiC: 58, tempF: 230, pMax: 6000 });
  ok('every deck and file header carries the copyright', ['eclipse', 'cmg', 'csv'].every(function (f) {
    return /Copyright \(c\) 2026 Ankaj Kumar Sinha/.test(E.generate(m, f, 'field')) &&
           /Copyright \(c\) 2026 Ankaj Kumar Sinha/.test(E.generate(g, f, 'field'));
  }));
  var js = JSON.parse(E.generate(m, 'json', 'field'));
  ok('JSON export names the generator and its author', js.generator === 'PhaseWiz (Black-Oil PVT Generator)' && /Ankaj Kumar Sinha/.test(js.copyright) && /PolyForm Noncommercial License 1\.0\.0/.test(js.copyright) && js.pb > 0);
})();

section('24. PVT reports: import, QC and the separator correction');
(function () {
  /* the built-in example reports: one sound study, one with planted faults */
  var demo = RP.demoReports(M);
  var q0 = RP.qcReport(demo[0]), q1 = RP.qcReport(demo[1]), q2 = RP.qcReport(demo[2]);
  var st = function (q, k) { return q.checks.filter(function (c) { return c.key === k; })[0].status; };
  ok('sound example reports pass every check', q0.status === 'pass' && q2.status === 'pass',
     JSON.stringify(q0.checks.concat(q2.checks).filter(function (c) { return c.status !== 'pass'; }).map(function (c) { return c.key; })));
  ok('the faulted report is caught: composition total, Y-function, DL density, viscosity, reported Pb',
     st(q1, 'compSum') === 'fail' && st(q1, 'yFunc') !== 'pass' && st(q1, 'dlRho') !== 'pass' &&
     st(q1, 'viscTrend') !== 'pass' && st(q1, 'pbAgree') !== 'pass');

  /* Amyx et al.: Bo = Bod f, Rs = Rsfb - (Rsdb - Rsd) f, f = Bofb / Bodb */
  var fin = RP.finalise(demo[0]);
  var dl = demo[0].dl.rows.filter(function (r) { return r.p > 50; });
  var top = dl[0], sep = RP.sepSummary(demo[0].sep.tests[0]), f = sep.bofb / top.bo;
  var mid = dl[3], row = fin.rows.filter(function (r) { return r.p === mid.p; })[0];
  near('separator correction of Bo (Amyx)', row.bo, mid.bo * f, 1e-9);
  near('separator correction of Rs (Amyx)', row.rs, sep.rsfb - (top.rs - mid.rs) * f, 1e-9);
  ok('finalised data is complete and on the separator basis', fin.ready && fin.fluid.rsb === sep.rsfb && fin.method === 'amyx');

  /* a synthetic report as a spreadsheet saves it: rows padded with
     separators, an inline comment, a quoted name */
  var csv = [
    '# synthetic test report,,,,,',
    '[report],,,,,',
    'name,"Test well 7, DST 1",,,,',
    'sample type,bhs   # bhs = bottomhole, sep = separator,,,',
    'reservoir temperature degF,190,,,,',
    'reported bubble point psia,2000,,,,',
    ',,,,,',
    '[cce],,,,,',
    'pressure psia,relative volume V/Vsat,,,,',
    '3000,0.985,,,,',
    '2050,0.9996,,,,',
    '2000,1,,,,',
    '1500,1.18,,,,',
    '1000,1.55,,,,',
    '[dl],,,,,',
    'pressure psia,Rsd scf/bbl,Bod bbl/bbl,oil density g/cm3,gas z,gas gravity',
    '2000,600,1.35,,,',
    '1000,320,1.22,,0.9,0.75',
    '14.7,0,1.06,,,1.3',
    '[separator: 100 psig / 80 degF],,,,,',
    'stock-tank oil gravity API,35,,,,',
    'Bofb bbl/STB,1.31,,,,',
    'stage pressure psia,stage temperature degF,stage GOR scf/STB,gas gravity,,',
    '114.7,80,450,0.72,,',
    '14.7,60,90,1.2,,'
  ].join('\r\n');
  var rep = RP.parseReportText(csv, 'x')[0];
  ok('spreadsheet-padded CSV: sections, quoted name and inline comment read',
     rep.name === 'Test well 7, DST 1' && rep.type === 'bhs' && rep.tempF === 190 && rep.cce.rows.length === 5 &&
     rep.dl.rows.length === 3 && rep.sep.tests[0].stages.length === 2 && rep.sep.tests[0].bofb === 1.31, JSON.stringify(rep.sep));
  ok('CCE bubble point is the reading at V/Vsat = 1, not one just above it', RP.ccePb(rep.cce.rows) === 2000, RP.ccePb(rep.cce.rows));
  var eu = csv.split('\r\n').map(function (l) { return /^#/.test(l) ? l : l.replace(/,/g, ';').replace(/(\d)\.(\d)/g, '$1,$2'); }).join('\n');
  var rep2 = RP.parseReportText(eu, 'x')[0];
  ok('semicolon file with decimal commas reads the same', JSON.stringify(rep2.dl.rows) === JSON.stringify(rep.dl.rows) &&
     rep2.sep.tests[0].bofb === 1.31);
  ok('the page templates import', RP.parseReportText(RP.TEMPLATE)[0].dl.rows.length > 0 && GR.parseReportText(GR.TEMPLATE)[0].cce.rows.length > 0 &&
     GR.isGasText(GR.TEMPLATE) && !GR.isGasText(RP.TEMPLATE));
  var threw = null; try { RP.parseReportText('a,b\n1,2'); } catch (e) { threw = e.message; }
  ok('a file with no sections is refused', /No PVT data/.test(threw || ''));

  /* gas reports */
  var gd = GR.demoReports(), gq = gd.map(function (r) { return GR.qcReport(r); });
  ok('gas examples: sound wet and dry gas pass, the faulted one fails', gq[0].status === 'pass' && gq[2].status === 'pass' && gq[1].status === 'fail');
  ok('gas type from the CGR', GR.finalise(gd[0]).gasKind === 'wet' && GR.finalise(gd[2]).gasKind === 'dry');

  /* equation of state: a light oil has a bubble point, a lean gas none at Tres */
  var oil = EO.mixture({ rows: [{ c: 'C1', z: 40 }, { c: 'C2', z: 8 }, { c: 'C3', z: 6 }, { c: 'nC4', z: 4 }, { c: 'C6', z: 4 }, { c: 'C7+', z: 38 }], mw7: 210, sg7: 0.86 });
  var sp = EO.satPressure(oil, 190, 12000);
  ok('Peng-Robinson bubble point of a black oil is a bubble point in a sound range', sp && sp.kind === 'bubble' && sp.p > 800 && sp.p < 6000, JSON.stringify(sp));
  var m = EO.matchPb({ rows: oil.comps.filter(function (c) { return !c.plus; }).map(function (c) { return { c: c.c, z: c.z * 100 }; }).concat([{ c: 'C7+', z: 38 }]), mw7: 210, sg7: 0.86 }, 190, sp.p * 1.1);
  ok('the C1-C7+ interaction brings the bubble point to a target', m && m.matched && Math.abs(m.pb / (sp.p * 1.1) - 1) < 0.01, JSON.stringify(m));

  var pk = PJ.unpack(JSON.stringify(PJ.pack({ inputs: { oil: { inputs: { fluid: 'oil' } } }, reports: { list: [rep], pick: rep.id } })));
  ok('project files carry the reports', pk.reports.list.length === 1 && pk.reports.pick === rep.id);
})();

/* Releases: every script and stylesheet the page loads carries the release
   number of the footer, so a browser cannot keep last release's files */
(function () {
  section('Release cache-busting');
  var html = require('fs').readFileSync(require('path').join(__dirname, '..', 'index.html'), 'utf8');
  var foot = (html.match(/>v(\d+\.\d+\.\d+) &ndash; what/) || [])[1];
  var refs = html.match(/(?:src|href)="(?:js|css)\/[^"]+"/g) || [];
  ok('footer states the release', !!foot);
  ok('every script and stylesheet is tagged ?v=' + foot, refs.length >= 15 &&
     refs.every(function (r) { return r.indexOf('?v=' + foot + '"') > 0; }), refs.filter(function (r) { return r.indexOf('?v=' + foot + '"') < 0; }).join(' '));
})();

section('25. Oil-based mud contamination: skimming, subtraction and the clean oil');
(function () {
  /* synthetic stock-tank oil: exponential C7+ profile, C30+ plus fraction,
     blended with a known share of a C11 - C23 base oil */
  var clean = RP.demoMudRows(0), dirty = RP.demoMudRows(0.08);
  var oilOnly = dirty.map(function (r) { return { n: r.n, w: r.w }; });
  var sk = MU.skim({ rows: oilOnly }), sub = MU.subtract({ rows: dirty }), skF = MU.skim({ rows: dirty });
  near('subtraction recovers a known 8 wt % contamination', sub.c, 0.08, 0.01);
  ok('skimming recovers it within 0.5 wt %, filtrate range found by itself', Math.abs(sk.c - 0.08) <= 0.005 && sk.hump && sk.hump[0] <= 13 && sk.hump[1] >= 19,
     (100 * sk.c).toFixed(2) + ' wt %, C' + (sk.hump || []).join('-C'));
  ok('skimming with the filtrate range from the filtrate composition', Math.abs(skF.c - 0.08) <= 0.005 && skF.humpFrom === 'filtrate');
  var sk0 = MU.skim({ rows: clean.map(function (r) { return { n: r.n, w: r.w }; }) }), sub0 = MU.subtract({ rows: clean.map(function (r, i) { return { n: r.n, w: r.w, f: dirty[i].f }; }) });
  ok('a clean oil reads as clean by both methods', sk0.c < 0.002 && sub0.c < 0.002, sk0.c + ' ' + sub0.c);
  var noisy = dirty.map(function (r, i) { return { n: r.n, w: r.w * (1 + 0.03 * Math.sin(7.3 * i)), f: r.f }; });
  var skN = MU.skim({ rows: noisy.map(function (r) { return { n: r.n, w: r.w }; }) }), subN = MU.subtract({ rows: noisy });
  ok('3 % analytical scatter moves either estimate by under 1 wt %', Math.abs(skN.c - 0.08) < 0.01 && Math.abs(subN.c - 0.08) < 0.01,
     skN.c.toFixed(4) + ' ' + subN.c.toFixed(4));
  ok('subtraction stops before a cleaned carbon number turns negative', sub.cMax > sub.c &&
     sub.rows.every(function (r) { return r.wClean >= 0; }) && !sub.atLimit);
  var skOut = MU.skim({ rows: oilOnly.map(function (r) { return r.n === 25 ? { n: 25, w: r.w * 3, use: false } : r; }) });
  ok('an unticked bad reading stays out of the fit (it still counts in the total)', Math.abs(skOut.fit.b / sk.fit.b - 1) < 1e-3 &&
     Math.abs(skOut.c * skOut.total / (sk.c * sk.total) - 1) < 0.01, skOut.fit.b + ' ' + sk.fit.b + ' ' + skOut.c);
  var est = MU.estimate({ rows: dirty }), ch = MU.checks({ rows: dirty }, est);
  var stOf = function (k) { return ch.filter(function (c) { return c.key === k; })[0].status; };
  ok('8 wt % warns, the fit passes and the two methods agree', est.method === 'subtract' && stOf('mudLevel') === 'warn' &&
     stOf('mudFit') === 'pass' && stOf('mudAgree') === 'pass');
  ok('15 wt % fails the contamination level', MU.checks({ rows: RP.demoMudRows(0.15) }, MU.estimate({ rows: RP.demoMudRows(0.15) }))[0].status === 'fail');
  ok('no carbon-number data: the sample is taken as clean', MU.estimate({ rows: [] }) === null && MU.checks({ rows: [] }, null)[0].status === 'na');

  /* the correction of the finalised data */
  var demo = RP.demoReports(M), r4 = demo[3], q = RP.qcReport(r4), fin = q.final, m = fin.mud;
  ok('the contaminated example: corrected, consistent and only the contamination level warns', !!m &&
     q.checks.filter(function (c) { return c.status !== 'pass'; }).map(function (c) { return c.key; }).join() === 'mudLevel',
     JSON.stringify(q.checks.filter(function (c) { return c.status !== 'pass'; }).map(function (c) { return c.key; })));
  near('volume fraction vF = c g_o / g_F', m.vF, m.c * (141.5 / (131.5 + m.before.api)) / 0.80, 1e-12);
  near('Rsb of the clean oil = Rsb / (1 - vF)', m.after.rsb, m.before.rsb / (1 - m.vF), 1e-12);
  near('Bob of the clean oil = (Bob - vF B_F) / (1 - vF)', m.after.bob, (m.before.bob - m.vF * m.bF) / (1 - m.vF), 1e-12);
  near('the clean oil recovers the 35.0 API and Rsb 720 it was built from', m.after.api, 35.0, 0.003);
  near('... and its Rsb', m.after.rsb, 720, 0.005);
  ok('cleaning raises the bubble point (EOS flash) and the Standing ratio agrees within 5 %', m.pbFrom === 'eos' && m.after.pb > m.before.pb &&
     (function () { var x = MU.cleanMud(r4.mud); x.pbFrom = 'corr'; var r = JSON.parse(JSON.stringify(r4)); r.mud = x;
       var f2 = RP.finalise(r); return f2.mud.pbFrom === 'corr' && Math.abs(f2.pb / m.after.pb - 1) < 0.05; })());
  ok('the finalised Bo / Rs rows stay thermodynamically consistent', q.checks.filter(function (c) { return c.key === 'ineq'; })[0].status === 'pass');
  ok('the clean bubble point heads the saturated rows; gas z stays at its measured pressure',
     fin.rows.some(function (r) { return Math.abs(r.p - fin.pb) < 1e-6 && Math.abs(r.rs - m.after.rsb) < 1e-9; }) &&
     r4.dl.rows.filter(function (r) { return r.z !== null; }).every(function (d) { return fin.rows.some(function (r) { return r.p === d.p && r.z === d.z; }); }));
  var off = JSON.parse(JSON.stringify(r4)); off.mud.apply = false;
  ok('correction off: the finalised data are the contaminated sample', !RP.finalise(off).mud && RP.finalise(off).fluid.rsb === m.before.rsb);
  ok('clean viscosity by Arrhenius blending', Math.abs(Math.log(m.after.muod) - (Math.log(m.before.muod) - m.vF * Math.log(1.15)) / (1 - m.vF)) < 1e-12);
  var cc = MU.cleanComposition({ rows: [{ c: 'C1', z: 40 }, { c: 'C7+', z: 60 }], mw7: 220, sg7: 0.86 }, 0.1, 220, 0.80);
  ok('filtrate taken out of the C7+ by mass and volume', Math.abs(cc.rows[0].z + cc.rows[1].z - 100) < 1e-9 && cc.sg7 > 0.86 && Math.abs(cc.mw7 - 220) < 1e-9);

  /* import: the template's [mud] block and Excel padding */
  var t = RP.parseReportText(RP.TEMPLATE)[0];
  ok('the template imports its [mud] block', t.mud.rows.length === 25 && t.mud.sgF === 0.8 && t.mud.muF === 1.1 && t.mud.method === 'auto');
  var csv = ['[report],,', 'name,X,', '[mud],,', 'filtrate specific gravity,0.81,', 'method,skimming,', 'carbon number,STO wt%,filtrate wt%',
             'C12,5.1,9.8', '"C30+",13.9,'].join('\n');
  var x = RP.parseReportText(csv)[0];
  ok('a [mud] section from a spreadsheet: C-names, plus fraction, settings', x.mud.rows.length === 2 && x.mud.rows[1].n === 30 &&
     x.mud.rows[0].f === 9.8 && x.mud.sgF === 0.81 && x.mud.method === 'skim');
  ok('a saved report without a mud section reopens clean', RP.cleanReport({ name: 'old' }).mud.rows.length === 0 && RP.cleanReport({ name: 'old' }).mud.apply === true);
})();

section('26. Recovery screening from the PVT model');
(function () {
  var m = M.build({ api: 35, gammaG: 0.75, tempF: 180, rsb: 600, pMax: 5000 });
  var e = RC.estimate(m, {});
  ok('defaults resolve and validate; every result is marked as using defaults', !e.errors.length && e.usesDefaults &&
     e.results.every(function (r) { return r.basis.usesDefaults; }) && e.values.pi === 5000 && e.values.pa === 500);

  /* expansion: the material-balance formula with the model's Bo */
  var bo = m.at(m.pb).bo, boi = m.at(5000).bo, cw = C.waterCompressibility(m.pb, 180, m.input.salinity);
  near('expansion to Pb = [(Bob - Boi) + Boi (cw Swi + cf) dp / (1 - Swi)] / Bob', e.expansion.rf,
       ((bo - boi) + boi * (cw * 0.2 + 4e-6) * (5000 - m.pb) / 0.8) / bo, 1e-9);

  /* Muskat: the gas balance closes - gas in solution at Pb = gas still dissolved
     + free gas in the tank + gas produced (integral of R dNp) */
  var c = e.muskat.curve, gp = 0;
  for (var i = 1; i < c.length; i++) if (isFinite(c[i].gor) && isFinite(c[i - 1].gor)) gp += 0.5 * (c[i].gor + c[i - 1].gor) * (c[i].rf - c[i - 1].rf);
  var last = c[c.length - 1], bgL = m.at(last.p).bg / 5.614583;
  var lhs = (1 - e.expansion.rf) * m.rsb, rhs = (1 - last.rf) * last.rs + last.sg * boi / (0.8 * bgL) + gp;
  near('Muskat: the gas material balance closes within 1 %', rhs, lhs, 0.01);
  ok('Muskat: producing GOR equals Rs until gas reaches Sgc, then exceeds it', c.filter(function (q) { return q.sg < 0.05 - 1e-6; })
     .every(function (q) { return Math.abs(q.gor - q.rs) < 1e-6; }) && last.gor > 2 * last.rs);
  ok('Muskat: recovery grows monotonically as pressure falls', c.every(function (q, k) { return !k || q.rf >= c[k - 1].rf - 1e-12; }));
  ok('solution-gas recovery in the screening range 5 - 30 %', e.muskat.rf > 0.05 && e.muskat.rf < 0.30, (100 * e.muskat.rf).toFixed(1));

  /* Buckley-Leverett: linear kr and equal viscosities displace like a piston */
  var muw = C.waterViscosity(3000, 180, 3);
  var mock = { fluid: 'oil', pb: 1000, input: { tempF: 180, salinity: 3 }, at: function () { return { muo: muw }; } };
  var v = RC.resolve({ fluid: 'oil', pb: 1000, input: {}, oil: [{ p: 3000 }], at: mock.at }, { pi: 3000, pa: 300, pw: 3000, no: 1, ng: 1, now: 1, nw: 1, krwMax: 1 }).v;
  var wdP = RC.waterDrive(mock, v);
  near('Buckley-Leverett: piston-like displacement recovers (1 - Swi - Sorw)/(1 - Swi)', wdP.edBt, (1 - 0.2 - 0.25) / 0.8, 2e-3);
  ok('water drive: breakthrough <= Ed <= the residual-oil limit', e.water.edBt <= e.water.ed + 1e-12 && e.water.ed <= e.water.edLimit + 1e-9 &&
     e.water.fwf > 0 && e.water.fwf < 1);
  var heavy = RC.estimate(M.build({ api: 16, gammaG: 0.7, tempF: 150, rsb: 100, pMax: 3000 }), {});
  ok('a viscous oil has the higher mobility ratio and the lower displacement efficiency', heavy.water.mobility > e.water.mobility && heavy.water.ed < e.water.ed);

  /* gas: exact p/z with a constant z, and the trapped-gas formula */
  var zMock = { fluid: 'gas', input: {}, gas: [{ p: 4000 }], at: function (p) { return { z: 0.9, bg: 0.0282793 * 0.9 * 660 / p }; } };
  var gv = RC.resolve(zMock, { pa: 400 }).v;
  near('p/z depletion with constant z: RF = 1 - pa/pi', RC.gasDepletion(zMock, gv).rf, 0.9, 1e-12);
  near('gas water drive: RF = 1 - (Bgi/Bgw)(Sgr/Sgi)', RC.gasWater(zMock, gv).rf, 1 - 0.25 / 0.8, 1e-12);
  var g = RC.estimate(M.build({ fluid: 'gas', gammaG: 0.65, tempF: 200, pMax: 5000 }), {});
  ok('gas reservoir: depletion 70 - 95 %, water drive below it', !g.errors.length && g.depletion.rf > 0.7 && g.depletion.rf < 0.95 && g.gasWater.rf < g.depletion.rf);

  /* API (Arps et al. 1967) */
  near('API solution-gas formula', e.api.solutionGas, 41.815 * Math.pow(0.2 * 0.8 / m.bob, 0.1611) * Math.pow(0.1 / m.muob, 0.0979) *
       Math.pow(0.2, 0.3722) * Math.pow(m.pb / 500, 0.1741) / 100, 1e-12);

  /* defaults, bands, overrides, validation */
  ok('each sensitivity band contains its estimate', e.results.every(function (r) { return r.rf === null || !r.band || r.band.lo <= r.rf + 1e-9 && r.band.hi >= r.rf - 1e-9; }));
  var all = {}; RC.ORDER.forEach(function (k) { all[k] = e.values[k]; });
  var eAll = RC.estimate(m, all);
  ok('with every input entered nothing is marked default and no band is drawn', !eAll.usesDefaults &&
     eAll.results.every(function (r) { return !r.band || r.band.hi - r.band.lo < 1e-12; }));
  ok('an entered Swi moves the estimate and is marked entered', RC.estimate(m, { swi: 0.3 }).muskat.rf !== e.muskat.rf &&
     RC.estimate(m, { swi: 0.3 }).results[1].basis.rock.filter(function (q) { return q.key === 'swi'; })[0].isDefault === false);
  ok('impossible inputs are refused with a reason', RC.estimate(m, { pa: 6000 }).errors.length > 0 && RC.estimate(m, { swi: 0.7, sorg: 0.3 }).errors.length > 0);

  /* outputs carry the basis */
  var csv = RC.toCsv(e);
  ok('CSV starts with the disclaimer and marks defaults', /not a simulation forecast/.test(csv.split('\n')[1]) && /swi=0\.2 \(default\)/.test(csv));
  var pdf = Buffer.from(RE.build(m, { recovery: e })).toString('latin1'), pdf0 = Buffer.from(RE.build(m, {})).toString('latin1');
  ok('the PDF report carries the recovery section and its disclaimer only when asked', /Recovery screening/.test(pdf) &&
     /SPE-PRMS/.test(pdf) && !/Recovery screening/.test(pdf0));
  var pk = PJ.unpack(JSON.stringify(PJ.pack({ fluid: 'oil', inputs: { oil: { inputs: { api: 35 } } }, recovery: { oil: { swi: 0.25, pa: null }, gas: {} } })));
  ok('project files keep the recovery inputs; older files open with defaults', pk.recovery.oil.swi === 0.25 && pk.recovery.oil.pa === null &&
     JSON.stringify(PJ.unpack(JSON.stringify(PJ.pack({ fluid: 'oil', inputs: { oil: { inputs: { api: 35 } } } }))).recovery) === '{"oil":{},"gas":{}}');
})();

section('27. Samples tab: comparing PVT reports');
(function () {
  var d = RP.demoReports(M);
  d.forEach(function (r, i) { r.id = 'r' + i; r.final = true; });
  var res = CP.collect(d, RP.qcReport, { fluid: 'oil' });
  var failing = d.filter(function (r) { return RP.qcReport(r).status === 'fail'; }).map(function (r) { return r.name; });
  ok('accepted reports take part; a report failing QC is left out with the reason', res.samples.length === d.length - failing.length &&
     res.excluded.every(function (x) { return x.why === 'fails QC'; }) && failing.length === res.excluded.length);
  ok('...and comes back when asked', CP.collect(d, RP.qcReport, { fluid: 'oil', failed: true }).samples.length === d.length);
  d[0].final = false;
  ok('a report not yet accepted is left out unless asked', CP.collect(d, RP.qcReport, { fluid: 'oil' }).excluded.some(function (x) { return x.why === 'not accepted yet'; }) &&
     CP.collect(d, RP.qcReport, { fluid: 'oil', unaccepted: true }).samples.some(function (s) { return s.id === 'r0'; }));
  ok('gas reports do not appear among the oil samples', CP.collect(d.concat([{ id: 'g', fluid: 'gas', name: 'G', final: true }]), RP.qcReport, { fluid: 'oil' })
     .samples.every(function (s) { return s.fluid === 'oil'; }));
  var s0 = res.samples[0], tot = 0;
  CP.ORDER.forEach(function (k) { tot += s0.composition.z[k]; });
  near('compositions are normalised to 100 mol % in a fixed component order', tot, 100, 1e-9);
  ok('component names from reports map onto the order (NC4, IC5, C7PLUS)', CP.compName('NC4') === 'nC4' && CP.compName('ic5') === 'iC5' && CP.compName('C7PLUS') === 'C7+' && CP.compName('XYZ') === null);
  var fin = RP.finalise(d[0]);
  ok('key properties are those of the finalised data', s0.props.pb === fin.pb && s0.props.bob === fin.bob && s0.props.rsb === fin.fluid.rsb);
  near('a property at a pressure interpolates the finalised rows', CP.at([{ p: 1000, rs: 100 }, { p: 2000, rs: 300 }], 1250, 'rs'), 150, 1e-12);
  ok('the mud-contaminated example carries its corrected values and its carbon-number profile',
     res.samples.some(function (s) { return s.props.mudPct > 6 && s.props.mudPct < 8 && s.scn && s.scn.length > 20; }));
  var tr = CP.trend([{ x: 1, y: 3 }, { x: 2, y: 5 }, { x: 3, y: 7 }, { x: 4, y: 9.4 }]);
  res.samples.forEach(function (q, i) { q.color = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100'][i]; });
  var mm = M.build({ api: 35, gammaG: 0.75, tempF: 180, rsb: 600, pMax: 5000 });
  var pdfS = Buffer.from(RE.build(mm, { samples: res })).toString('latin1');
  ok('the PDF report carries the sample comparison when asked, and not otherwise', /Sample comparison/.test(pdfS) &&
     /Composition by component/.test(pdfS) && /Bubble point against Rsb/.test(pdfS) && !/Sample comparison/.test(Buffer.from(RE.build(mm, {})).toString('latin1')) &&
     /SAMPLE COMPARISON/.test(RE.outline(mm, { samples: res })));
  ok('trend line by least squares, with residuals for outlier flags', Math.abs(tr.b - 2.12) < 1e-9 && tr.r2 > 0.99 && tr.resid.length === 4 &&
     CP.trend([{ x: 1, y: 1 }, { x: 2, y: 2 }]) === null);
})();

section('28. EOS study: characterisation, simulated tests, regression, black-oil tables, decks');
(function () {
  /* the cubic: pure-component vapour pressures at 100 degF (GPSA: propane 188.6, n-butane 51.7 psia) */
  function vp(c, eos) {
    var L = EOS.LIB[c], mix = { comps: [{ c: c, m: L[0], tc: L[1], pc: L[2], w: L[3] }], n: 1, kij: [[0]], z: [1], eos: eos }, lo = 1, hi = 1000;
    for (var i = 0; i < 80; i++) { var pp = (lo + hi) / 2; if (EOS.lnPhi(mix, [1], 559.67, pp, 'L').lnphi[0] > EOS.lnPhi(mix, [1], 559.67, pp, 'V').lnphi[0]) lo = pp; else hi = pp; }
    return lo;
  }
  near('PR78: propane vapour pressure at 100 degF', vp('C3', 'PR78'), 188.6, 0.02);
  near('SRK: n-butane vapour pressure at 100 degF', vp('nC4', 'SRK'), 51.7, 0.02);
  near('regularised incomplete gamma: P(1, x) = 1 - exp(-x)', EM.gammaP(1, 0.7), 1 - Math.exp(-0.7), 1e-10);
  ['whitson', 'pedersen'].forEach(function (how) {
    var sp = EM.splitPlus(20, 8.8, 452, { split: how, alpha: 1 }), zt = 0, zm = 0;
    sp.forEach(function (q) { zt += q.z; zm += q.z * q.m; });
    ok('plus-fraction split (' + how + ') honours the plus mole fraction and MW', Math.abs(zt - 8.8) < 1e-6 && Math.abs(zm / zt - 452) < 0.5, zt + ' ' + zm / zt);
  });
  var bo = EM.synthetic('blackOil');
  [6, 8, 12].forEach(function (n) {
    var mm = EM.characterize(bo, { nComp: n }), zs = mm.eff.reduce(function (a, q) { return a + q.z; }, 0);
    ok('lumping to ' + n + ' components keeps the composition (sum 1) and the C7+ mass', mm.eff.length === n && Math.abs(zs - 1) < 1e-12 &&
       mm.kijEff.every(function (r, i) { return r.every(function (v, j) { return v === mm.kijEff[j][i]; }); }));
  });
  var m = EM.characterize(bo, {});
  ok('a composition without a plus fraction is refused with a reason', !!EM.characterize({ tempF: 200, rows: [{ c: 'C1', z: 50 }, { c: 'C7', z: 50 }] }).errors);
  /* flash: equal fugacities and a closed material balance */
  var fl = EOS.flash(m.mix, 200, 1500), dev = 0, mb = 0;
  var lf = EOS.lnPhi(m.mix, fl.x, 659.67, 1500, 'L'), vf = EOS.lnPhi(m.mix, fl.y, 659.67, 1500, 'V');
  for (var i = 0; i < m.mix.n; i++) {
    dev = Math.max(dev, Math.abs(Math.log(fl.x[i]) + lf.lnphi[i] - Math.log(fl.y[i]) - vf.lnphi[i]));
    mb = Math.max(mb, Math.abs((1 - fl.beta) * fl.x[i] + fl.beta * fl.y[i] - m.mix.z[i]));
  }
  ok('two-phase flash: equal fugacities and a closed material balance', dev < 1e-5 && mb < 1e-9, dev + ' ' + mb);
  var sim = EM.simulate(m), d = sim.dl.rows;
  ok('differential liberation: Rsd and Bod fall with pressure; Rsd at Pb is all the gas liberated', d.every(function (r, k) { return !k || r.rsd <= d[k - 1].rsd + 1e-9 && r.bod <= d[k - 1].bod + 1e-9; }) &&
     d[0].rsd > d[d.length - 1].rsd && sim.kind === 'bubble');
  ok('separator test: a black-oil GOR, Bo and API', sim.sep.gor > 300 && sim.sep.gor < 1500 && sim.sep.bo > 1.1 && sim.sep.bo < 2 && sim.sep.api > 20 && sim.sep.api < 50);
  var cnd = EM.characterize(EM.synthetic('condensate'), {}), sc = EM.simulate(cnd);
  ok('gas condensate: a dew point, CVD liquid dropout that rises then falls, gas produced growing', sc.kind === 'dew' && sc.cvd.rows.length > 4 &&
     sc.cvd.rows.every(function (r, k) { return r.dropout >= 0 && (!k || r.gp > sc.cvd.rows[k - 1].gp); }) &&
     Math.max.apply(null, sc.cvd.rows.map(function (r) { return r.dropout; })) > sc.cvd.rows[0].dropout && sc.sep.cgr > 20 && sc.sep.cgr < 300);
  ok('LBC viscosity: oil thicker than gas, both in a physical range', d[0].muo > 0.1 && d[0].muo < 5 && d[1].mug > 0.008 && d[1].mug < 0.05);
  /* regression recovers the synthetic truth */
  EM.SYNTHETIC.forEach(function (k) {
    var f = EM.synthetic(k), r = EM.regress(EM.characterize(f, {}), f.lab, {});
    ok('regression (' + k + '): error from ' + (100 * r.before.aare).toFixed(1) + ' % to under 1 %, saturation pressure within 0.5 %, nothing at a bound',
       r.after.aare < 0.01 && r.before.aare > 0.05 && Math.abs(r.after.groups['Saturation pressure']) < 0.005 && !r.atBound.length, (100 * r.after.aare).toFixed(2));
  });
  /* Whitson-Torp black-oil tables and decks */
  var t = EM.regress(m, bo.lab, {}).model, b = EM.blackOil(t), sat = b.rows.filter(function (r) { return Math.abs(r.p - b.psat) < 1e-6; })[0];
  var sp0 = EM.separate(t, t.mix.z, bo.sep.stages);
  near('EOS black-oil: Rs at the bubble point is the separator GOR of the reservoir oil', sat.rs, sp0.gasScf / sp0.stoBbl, 1e-9);
  var und = b.rows.filter(function (r) { return !r.saturated; });
  ok('EOS black-oil: Bo falls above the bubble point, Rs and Bo fall below it', und.every(function (r) { return r.bo < sat.bo; }) &&
     b.rows.filter(function (r) { return r.saturated && r.p < b.psat; }).every(function (r) { return r.rs < sat.rs && r.bo < sat.bo; }));
  var deckB = EM.blackOilDeck(b, 'x');
  ok('black-oil deck: PVTO with an undersaturated branch, and PVTG or PVDG', /\nPVTO\n/.test(deckB) && /(PVTG|PVDG)\n/.test(deckB) && /Ankaj Kumar Sinha/.test(deckB));
  var gb = EM.blackOil(EM.regress(cnd, EM.synthetic('condensate').lab, {}).model), dg = EM.blackOilDeck(gb, 'g');
  ok('gas condensate: PVTG with Rv and a dry-gas line from the separator gas', gb.kind === 'dew' && /\nPVTG\n/.test(dg) && /0\.000000/.test(dg) &&
     gb.rows.some(function (r) { return r.rv > 1e-5; }));
  var e3 = EM.deck(t, 'e300'), gem = EM.deck(t, 'gem'), n = t.eff.length;
  ok('E300 deck: EOS, NCOMPS, CNAMES, critical properties, BIC triangle, ZI', /\nNCOMPS\n8 \/\n/.test(e3) && /\nTCRIT/.test(e3) && /\nBIC/.test(e3) && /\nZI\n/.test(e3) &&
     e3.split('\nCNAMES\n')[1].split('\n/')[0].split('\n').length === n && e3.split('\nBIC')[1].split('\n/')[0].split('\n').length === n);
  ok('tNavigator deck: the E300 keywords; GEM deck: *NC and *BIN', /tNavigator/.test(EM.deck(t, 'tnav')) && /\*NC 8 8/.test(gem) && /\*BIN/.test(gem) && /\*VSHIFT/.test(gem));
  /* faults found in the v2.0.0 review */
  var off = [];
  ['PR78', 'SRK'].forEach(function (e) {
    var mm = EM.characterize(bo, { eos: e });
    mm.mix.comps.filter(function (q) { return q.heavy; }).forEach(function (q) {
      var v = EOS.lnPhi({ comps: [q], n: 1, kij: [[0]], z: [1], eos: e }, [1], 519.67, 14.696, 'L').v - q.cshift;
      off.push(Math.abs(q.m / v / 62.366 / q.sg - 1));
    });
  });
  ok('each heavy pseudo-component has its specific gravity at 60 degF, untuned (PR and SRK)', Math.max.apply(null, off) < 0.05, Math.max.apply(null, off));
  ok('a plus-fraction MW below its first carbon number is refused', !!EM.characterize({ tempF: 200, rows: [{ c: 'C1', z: 90 }, { c: 'C20+', z: 10, mw: 270, sg: 0.9 }] }).errors);
  ok('no saturation pressure is claimed when the fluid is still two-phase at the limit', EOS.satPressure(m.mix, 200, 1000) === null);
  var short = EM.compare(sim, { dl: [{ p: sim.psat + 500, rsd: 700, bod: 1.4 }], cce: [{ p: 60, relV: 8 }] });
  ok('laboratory points outside the simulated range are still compared', short.items.length === 3, short.items.length);
  var rc = EM.regress(cnd, EM.synthetic('condensate').lab, {});
  ok('the fit compares the same points before and after', rc.before.items.length === rc.after.items.length);
  var cb = EM.blackOil(rc.model), cdk = EM.blackOilDeck(cb, 'c');
  ok('condensate deck: DENSITY, and an undersaturated branch on the richest PVTO record', cb.oilUnder.length > 0 && /\nDENSITY\n/.test(cdk) && /PVTO[\s\S]*\n {16}[\d.]+ /.test(cdk));
  ok('component names fit 8 characters', t.eff.every(function (q) { return EM.shortName(q).length <= 8; }));
})();

/* PDF report: a valid file, the sections asked for, both fluids and unit systems */
(function () {
  section('PDF report');
  function asText(b) { var s = ''; for (var i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return s; }
  var oil = M.build({ api: 35, gammaG: 0.75, tempF: 180, rsb: 600, pMin: 100, pMax: 6000, nSat: 15, nUnsat: 6, salinity: 3,
                      lab: { rows: [{ p: 1000, rs: 250, bo: 1.15, muo: 1.1 }] } });
  var when = new Date(Date.UTC(2026, 9, 17, 4, 0, 0));
  var b = RE.build(oil, { project: 'Field X', preparedBy: 'A. Engineer', now: when }), t = asText(b);
  ok('report is a PDF file with an end-of-file marker', /^%PDF-1\.4/.test(t) && /%%EOF\n$/.test(t));
  var xref = +t.match(/startxref\n(\d+)/)[1];
  ok('startxref points at the cross-reference table', t.substr(xref, 4) === 'xref');
  var offs = t.slice(xref).match(/\d{10} 00000 n/g).map(function (l) { return +l.slice(0, 10); });
  ok('every object offset in the xref is right', offs.every(function (o, i) { return t.substr(o, String(i + 1).length + 6) === (i + 1) + ' 0 obj'; }));
  var lens = t.match(/\/Length (\d+) >>\nstream\n/g).length, pages = +t.match(/\/Type \/Pages \/Count (\d+)/)[1];
  ok('one content stream per page, several pages', lens === pages && pages >= 3, pages + ' pages');
  ok('stream lengths match their contents', (function () {
    var re = /\/Length (\d+) >>\nstream\n/g, m;
    while ((m = re.exec(t))) { if (t.substr(m.index + m[0].length + +m[1], 10) !== '\nendstream') return false; }
    return true;
  })());
  ok('the report carries the summary, the plots, the calculations and the credit',
     ['Executive summary', 'Key results', 'Key plots', 'Key calculations', 'PVT property table', 'Method and limitations',
      'Field X', 'A. Engineer', 'Ankaj Kumar Sinha', 'PhaseWiz'].every(function (k) { return t.indexOf(k) >= 0; }));
  ok('the bubble point is stated in the executive summary', RE.summary(oil, {}).join(' ').indexOf(oil.pb.toFixed(0) + ' psia') >= 0);
  ok('metric report states the bubble point in bara', RE.summary(oil, { units: 'metric' }).join(' ').indexOf((oil.pb * 0.0689475729).toFixed(1) + ' bara') >= 0);
  var short = asText(RE.build(oil, { plots: false, calcs: false, method: false, now: when }));
  ok('sections can be left out', short.indexOf('Key plots') < 0 && short.indexOf('Key calculations') < 0 &&
     short.indexOf('Executive summary') >= 0 && short.length < t.length);
  ok('text is WinAnsi: degree sign and parentheses encoded', RE.encode('180 °F (x)') === '180 °F \\(x\\)' &&
     RE.encode('≤') === '<=');
  ok('wrapped lines fit their width', RE.wrap(RE.summary(oil, {})[0], 300, 9.5).every(function (l) { return RE.textWidth(l, 9.5) <= 300; }));
  var gas = M.build({ fluid: 'gas', gasKind: 'wet', gammaG: 0.68, tempF: 230, cgr: 12, apiC: 58, pMin: 200, pMax: 6000, salinity: 3 });
  var g = asText(RE.build(gas, { units: 'metric', now: when }));
  ok('gas report builds, in metric units', /Wet gas reservoir/.test(g) && /bara/.test(g) && /%%EOF/.test(g));
  ok('the page footer clears the page number, even on a long report',
     ['Page 1 of 5', 'Page 12 of 99', 'Page 100 of 100'].every(function (pl) {
       return RE.textWidth(RE.footerText(pl), RE.FOOT_SIZE) + RE.textWidth(pl, RE.FOOT_SIZE) + RE.FOOT_GAP <= RE.CONTENT_W + 1e-9;
     }) && /PolyForm Noncommercial 1\.0\.0/.test(RE.footerText('Page 1 of 5')) && /Ankaj Kumar Sinha/.test(RE.footerText('Page 100 of 100')));
  ok('report file name follows the project name', RE.filename(oil, { project: 'Field X / North' }) === 'Field_X_North_report.pdf' &&
     RE.filename(oil, {}) === 'PVT_report.pdf');
})();

/* ---------------- help icons and How it works ---------------- */
(function () {
  console.log('\nHelp icons and How it works');
  var fs = require('fs'), path = require('path');
  var H = require('../js/help.js');
  var html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  var ids = (html.match(/<details class="g-topic" id="(g-[a-z]+)"/g) || []).map(function (s) { return s.split('id="')[1].slice(0, -1); });
  var lost = H.ENTRIES.filter(function (e) { return ids.indexOf(e.guide) < 0; });
  ok('every help pop-up links to a topic that exists', ids.length >= 14 && !lost.length, lost.map(function (e) { return e.guide; }).join(' '));
  ok('every help pop-up has a title, a place and three filled rows', H.ENTRIES.every(function (e) {
    return e.title && e.sel && e.rows.length === 3 && e.rows.every(function (r) { return r[0] && r[1]; });
  }));
  var labels = H.ENTRIES.map(function (e) { var m = /^label\[for="(\w+)"\]$/.exec(e.sel); return m && m[1]; }).filter(Boolean);
  ok('every input with help exists on the page', labels.length > 10 && labels.every(function (id) {
    return html.indexOf('for="' + id + '"') > 0 && html.indexOf('id="' + id + '"') > 0;
  }));
  var links = (html.match(/data-g-go="(g-[a-z]+)"/g) || []).map(function (s) { return s.slice(11, -1); });
  ok('contents list and topics match', links.join() === ids.join());
  ok('How it works uses no #anchor links (the hash holds shared cases)', html.indexOf('href="#') < 0);
})();

/* a case saved with the withdrawn McCain co still builds, on Vasquez & Beggs */
(function () {
  var base = { api: 35, gammaG: 0.75, rsb: 600, tempF: 180, pMax: 5000 };
  var old = M.build(Object.assign({}, base, { corr: { co: 'mccain' } }));
  var vb = M.build(Object.assign({}, base, { corr: { co: 'vasquezBeggs' } }));
  ok('the withdrawn McCain co is no longer in the library', !C.CO.mccain && !C.RANGES.mccain);
  ok('a case naming it builds with Vasquez & Beggs', old.oil[old.oil.length - 1].bo === vb.oil[vb.oil.length - 1].bo);
})();

/* ---------------- 3D phase diagram ---------------- */
(function () {
  console.log('\n3D phase diagram');
  var E = require('../js/eos.js'), EM = require('../js/eosmodel.js'), P3 = require('../js/phase3d.js');
  var f = EM.synthetic('volatile'), m = EM.characterize(f), env = E.envelope(m.mix, { tMin: 0, pMax: 12000 });
  var d = P3.compute(m, env, { tRes: f.tempF, pRes: f.pRes, nT: 12 });
  var all = [];
  d.cols.forEach(function (c) { c.below.concat(c.two, c.above).forEach(function (q) { all.push(q); }); });
  ok('every surface point is physical', all.every(function (q) { return q.v > 0 && isFinite(q.v) && q.L >= 0 && q.L <= 1; }));
  var path = P3.path(d, f.tempF), sat = E.satPressure(m.mix, f.tempF, 12000);
  ok('the depletion path turns two-phase at the EOS saturation pressure', Math.abs(path.psat - sat.p) < 1e-6 &&
    path.points.every(function (q) { return q.two ? q.p <= sat.p * 1.002 : q.p >= sat.p * 0.998; }));
  var units = { t: function (v) { return v; }, p: function (v) { return v; }, tLabel: 'F', pLabel: 'psia', metric: false };
  ok('all three axis choices draw without invalid numbers', Object.keys(P3.MODES).every(function (k) {
    var svg = P3.markup(d, { mode: k, yaw: -35, pitch: 24, path: path, showPath: true, showProj: true, units: units });
    return svg.length > 2000 && !/NaN|Infinity|undefined/.test(svg);
  }));
  var g = EM.characterize(EM.synthetic('condensate'));
  var ge = E.envelope(g.mix, { tMin: 0, pMax: 12000 });
  ok('no critical point is claimed when none is in range', ge.critFound === false &&
    P3.compute(g, ge, { tRes: 260, nT: 8 }).crit === null);
})();

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
