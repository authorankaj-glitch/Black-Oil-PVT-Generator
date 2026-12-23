/*
 * PhaseWiz - Black-Oil PVT Generator
 * Copyright (c) 2026 Ankaj Kumar Sinha. PolyForm Noncommercial License 1.0.0 (see LICENSE).
 *
 * app.js -- UI wiring for the PVT generator.
 *
 * Two fluid systems share one page: an oil reservoir (black oil with its
 * solution gas) and a gas reservoir (dry gas or wet gas).
 * The Oil / Gas switch swaps the inputs, presets, charts, tables, exports and
 * the two cursor-linked pictures; each fluid keeps its own inputs.
 *
 * Inputs are held in FIELD units internally; the unit toggle converts what is
 * shown (inputs, charts, tables) and the export panel writes decks in either
 * unit system independently.
 *
 * Laboratory data (Lab data & tuning tab) is held per fluid, also in field
 * units. With tuning switched on, every recompute regresses the selected
 * correlations against it (tuning.js) and the tuned model feeds the charts,
 * tables and exports; the untuned model is kept for the match charts.
 *
 * The PVT samples tab holds several PVT reports (samples.js screens them
 * and fits one set of multipliers to the accepted ones). With its field-wide
 * tuning switched on, that tuning takes precedence over the Lab data tab.
 */
(function () {
  'use strict';

  var C = window.PVTCorr, Model = window.PVTModel, Exp = window.PVTExport, Chart = window.PVTChart;
  var FS = window.PVTFluidState, Vis = window.PVTVisuals, Tune = window.PVTTuning;
  var $ = function (id) { return document.getElementById(id); };

  /* ---------------- unit handling ---------------- */
  var U = {
    field: {
      p: { f: function (x) { return x; }, inv: function (x) { return x; }, u: 'psia', d: 0 },
      T: { f: function (x) { return x; }, inv: function (x) { return x; }, u: '°F', d: 1 },
      rs: { f: function (x) { return x; }, inv: function (x) { return x; }, u: 'scf/STB', d: 1 },
      bo: { f: function (x) { return x; }, inv: function (x) { return x; }, u: 'bbl/STB', d: 4 },
      bg: { f: function (x) { return x; }, inv: function (x) { return x; }, u: 'ft³/scf', d: 5 },
      rho: { f: function (x) { return x; }, inv: function (x) { return x; }, u: 'lb/ft³', d: 3 },
      c: { f: function (x) { return x; }, inv: function (x) { return x; }, u: '1/psi', d: -1 },
      mu: { f: function (x) { return x; }, inv: function (x) { return x; }, u: 'cp', d: 4 },
      cgr: { f: function (x) { return x; }, inv: function (x) { return x; }, u: 'STB/MMscf', d: 2 },
      len: { f: function (x) { return x; }, inv: function (x) { return x; }, u: 'ft', d: 0 },
      none: { f: function (x) { return x; }, inv: function (x) { return x; }, u: '\u2013', d: 4 }
    },
    metric: {
      p: { f: function (x) { return x * 0.0689475729; }, inv: function (x) { return x / 0.0689475729; }, u: 'bara', d: 1 },
      T: { f: function (x) { return (x - 32) / 1.8; }, inv: function (x) { return x * 1.8 + 32; }, u: '°C', d: 1 },
      rs: { f: function (x) { return x * 0.178107607; }, inv: function (x) { return x / 0.178107607; }, u: 'sm³/sm³', d: 2 },
      bo: { f: function (x) { return x; }, inv: function (x) { return x; }, u: 'rm³/sm³', d: 4 },
      bg: { f: function (x) { return x; }, inv: function (x) { return x; }, u: 'rm³/sm³', d: 5 },
      rho: { f: function (x) { return x * 16.0184634; }, inv: function (x) { return x / 16.0184634; }, u: 'kg/m³', d: 1 },
      c: { f: function (x) { return x / 0.0689475729; }, inv: function (x) { return x * 0.0689475729; }, u: '1/bar', d: -1 },
      mu: { f: function (x) { return x; }, inv: function (x) { return x; }, u: 'mPa·s', d: 4 },
      /* 1 STB/MMscf = 0.158987 m3 / 28316.85 m3 -> 5.614583 sm3 per 1e6 sm3 */
      cgr: { f: function (x) { return x * 5.614583; }, inv: function (x) { return x / 5.614583; }, u: 'sm³/10⁶sm³', d: 2 },
      len: { f: function (x) { return x * 0.3048; }, inv: function (x) { return x / 0.3048; }, u: 'm', d: 1 },
      none: { f: function (x) { return x; }, inv: function (x) { return x; }, u: '–', d: 4 }
    }
  };
  var units = 'field';
  function uu(kind) { return U[units][kind]; }
  function conv(kind, v) { return uu(kind).f(v); }
  function fmt(kind, v) {
    if (v === null || v === undefined || !isFinite(v)) return '—';
    var m = uu(kind), x = m.f(v);
    return m.d < 0 ? x.toExponential(3) : x.toFixed(m.d);
  }
  function label(kind) { return uu(kind).u; }

  /* which input carries which physical kind (null = dimensionless) */
  var INPUT_KIND = {
    api: null, gammaG: null, tempF: 'T', rsb: 'rs', pbMeas: 'p', pSepPsia: 'p',
    tSepF: 'T', yCO2: null, yH2S: null, yN2: null, salinity: null,
    pRefRock: 'p', rockComp: 'c', pMin: 'p', pMax: 'p', nSat: null, nUnsat: null,
    labPb: 'p', labMuod: 'mu', labPRes: 'p', labPwf: 'p', labGor: 'rs',
    cgr: 'cgr', apiC: null
  };

  /* which reservoir fluid the page is modelling: 'oil' or 'gas' */
  var fluid = 'oil';

  /* Brine salinity is entered in ppm (mg NaCl per kg of brine), which is how
     water analyses report it; every correlation takes weight percent. */
  function ppmToWtPct(ppm) { return ppm === null || ppm === undefined ? null : ppm / 1e4; }
  function wtPctToPpm(pct) { return pct === null || pct === undefined ? null : pct * 1e4; }

  /* ---------------- presets (field units) ---------------- */
  var PRESETS = {
    light:    { api: 38, gammaG: 0.72, tempF: 200, rsb: 900, pMin: 100, pMax: 6500, yCO2: 0, yH2S: 0, yN2: 0, salinity: 30000, cPb: 'standing' },
    medium:   { api: 35, gammaG: 0.75, tempF: 180, rsb: 600, pMin: 100, pMax: 6000, yCO2: 0, yH2S: 0, yN2: 0, salinity: 30000, cPb: 'standing' },
    heavy:    { api: 18, gammaG: 0.65, tempF: 130, rsb: 120, pMin: 50, pMax: 3000, yCO2: 0, yH2S: 0, yN2: 0, salinity: 50000, cPb: 'standing' },
    volatile: { api: 45, gammaG: 0.85, tempF: 250, rsb: 1800, pMin: 200, pMax: 8000, yCO2: 1, yH2S: 0, yN2: 0.5, salinity: 20000, cPb: 'glaso' },
    sour:     { api: 30, gammaG: 0.88, tempF: 210, rsb: 500, pMin: 100, pMax: 5500, yCO2: 4, yH2S: 8, yN2: 1, salinity: 80000, cPb: 'vasquezBeggs' },
    northsea: { api: 36, gammaG: 0.78, tempF: 220, rsb: 700, pMin: 100, pMax: 7000, yCO2: 0.5, yH2S: 0, yN2: 0.5, salinity: 35000, cPb: 'glaso' }
  };
  var PRESET_LABELS = {
    oil: [['light', 'Light oil — 38 API, 900 scf/STB'], ['medium', 'Medium oil — 35 API, 600 scf/STB'],
          ['heavy', 'Heavy oil — 18 API, 120 scf/STB'], ['volatile', 'Volatile oil — 45 API, 1800 scf/STB'],
          ['sour', 'Sour medium oil — 30 API, 8% H2S'], ['northsea', 'North Sea oil — 36 API, 700 scf/STB']],
    gas: [['gDry', 'Dry gas — 0.60 gravity, 200 °F'],
          ['gLeanDry', 'Deep dry gas — 0.64 gravity, 300 °F'],
          ['gWet', 'Wet gas — 0.68 gravity, 12 STB/MMscf'],
          ['gRichWet', 'Rich wet gas — 0.74 gravity, 35 STB/MMscf'],
          ['gSour', 'Sour wet gas — 10% H2S, 6% CO2'],
          ['gN2', 'Nitrogen-rich dry gas — 12% N2']]
  };
  var DEFAULT_PRESET = { oil: 'medium', gas: 'gWet' };
  var GAS_PRESETS = {
    gDry:     { gasKind: 'dry', gammaG: 0.60, tempF: 200, cgr: 0, apiC: 55, pMin: 200, pMax: 5000, yCO2: 1, yH2S: 0, yN2: 1, salinity: 30000, tSepF: 80, pSepPsia: 814.7 },
    gLeanDry: { gasKind: 'dry', gammaG: 0.64, tempF: 300, cgr: 0, apiC: 55, pMin: 500, pMax: 9000, yCO2: 2, yH2S: 0, yN2: 2, salinity: 50000, tSepF: 90, pSepPsia: 1014.7 },
    gWet:     { gasKind: 'wet', gammaG: 0.68, tempF: 230, cgr: 12, apiC: 58, pMin: 200, pMax: 6000, yCO2: 2, yH2S: 0, yN2: 0.5, salinity: 30000, tSepF: 80, pSepPsia: 514.7 },
    gRichWet: { gasKind: 'wet', gammaG: 0.74, tempF: 250, cgr: 35, apiC: 52, pMin: 300, pMax: 7000, yCO2: 3, yH2S: 0, yN2: 0.5, salinity: 40000, tSepF: 85, pSepPsia: 614.7 },
    gSour:    { gasKind: 'wet', gammaG: 0.78, tempF: 260, cgr: 8, apiC: 55, pMin: 200, pMax: 7000, yCO2: 6, yH2S: 10, yN2: 1, salinity: 60000, tSepF: 90, pSepPsia: 814.7 },
    gN2:      { gasKind: 'dry', gammaG: 0.66, tempF: 210, cgr: 0, apiC: 55, pMin: 200, pMax: 5500, yCO2: 1, yH2S: 0, yN2: 12, salinity: 40000, tSepF: 80, pSepPsia: 714.7 }
  };

  /* ---------------- input <-> model ---------------- */
  function num(id) { var v = parseFloat($(id).value); return isFinite(v) ? v : null; }

  /* Converting a displayed value back and forth would otherwise drift
     (180 degF -> 82.2 degC -> 180.0 degF). Remember the exact field-unit value
     behind every string this code writes, and reuse it until the user edits
     that input. */
  var exact = {};
  function setInput(id, fieldValue) {
    var k = INPUT_KIND[id];
    var str = fieldValue === null || fieldValue === undefined || fieldValue === ''
      ? '' : trim(k ? U[units][k].f(fieldValue) : fieldValue, k);
    $(id).value = str;
    exact[id] = { shown: str, field: str === '' ? null : fieldValue };
  }
  function toField(id) {
    var raw = $(id).value;
    if (exact[id] && exact[id].shown === raw) return exact[id].field;
    var v = num(id);
    if (v === null) return null;
    var k = INPUT_KIND[id];
    return k ? U[units][k].inv(v) : v;
  }

  function readInputs() {
    return {
      fluid: fluid,
      gasKind: $('gasKind').value, cgr: toField('cgr'), apiC: toField('apiC'),
      api: toField('api'), gammaG: toField('gammaG'), tempF: toField('tempF'),
      spec: $('spec').value,
      rsb: toField('rsb'), pbMeas: toField('pbMeas'),
      tSepF: toField('tSepF'), pSepPsia: toField('pSepPsia'),
      gasType: $('gasType').value,
      yCO2: (toField('yCO2') || 0) / 100, yH2S: (toField('yH2S') || 0) / 100, yN2: (toField('yN2') || 0) / 100,
      /* the correlations take weight percent; the page asks for ppm */
      salinity: ppmToWtPct(toField('salinity')), salinityPpm: toField('salinity'),
      pRefRock: toField('pRefRock'), rockComp: toField('rockComp'),
      pMin: toField('pMin'), pMax: toField('pMax'),
      nSat: Math.round(toField('nSat')), nUnsat: Math.round(toField('nUnsat')),
      corr: {
        pb: $('cPb').value, bo: $('cBo').value, co: $('cCo').value,
        muod: $('cMuod').value, muob: $('cMuob').value, muou: $('cMuou').value,
        pcrit: $('cPcrit').value, inertCorr: $('cInert').value,
        z: $('cZ').value, mug: $('cMug').value
      },
      lab: labForModel(), tune: lab[fluid].tune, labMode: labMode
    };
  }

  function writeInputs(o) {
    Object.keys(o).forEach(function (k) {
      var elm = $(k);
      if (!elm) return;
      if (elm.tagName === 'SELECT') { elm.value = o[k]; return; }
      var v = o[k];
      setInput(k, v === null || v === undefined || v === '' ? null : v);
    });
  }
  function trim(v, kind) {
    if (v === null || v === undefined || !isFinite(v)) return '';
    if (Math.abs(v) > 0 && Math.abs(v) < 1e-3) return v.toExponential(2);
    /* show a converted value at the precision its unit deserves, never
       1.8000000000000003 degC */
    var d = kind ? uu(kind).d : 6;
    if (d < 0) return v.toExponential(3);
    /* keep at least four significant figures */
    var mag = Math.floor(Math.log(Math.abs(v) || 1) / Math.LN10);
    d = Math.max(d, Math.min(6, 3 - mag));
    return String(Number(v.toFixed(d)));
  }

  /* ---------------- rendering ---------------- */
  var model = null, charts = {};
  var coWithdrawn = false;   /* a loaded case asked for the withdrawn McCain co */
  var barrel = null, phase = null, envelope = null, cursorP = null, playTimer = null;

  function tile(parent, label, value, unit, hero) {
    var d = document.createElement('div');
    d.className = 'tile' + (hero ? ' hero' : '');
    var l = document.createElement('div');
    l.className = 'label'; l.textContent = label;
    var v = document.createElement('div');
    v.className = 'value'; v.textContent = value;
    if (unit) { var s = document.createElement('small'); s.textContent = unit; v.appendChild(s); }
    d.appendChild(l); d.appendChild(v);
    parent.appendChild(d);
  }

  function renderSummary() {
    var t = $('tiles');
    t.textContent = '';
    if (model.fluid === 'gas') renderGasTiles(t);
    else renderOilTiles(t);
    renderQc();
  }

  function renderGasTiles(t) {
    var g = model.gas, top = g[g.length - 1];
    var wet = model.gasKind === 'wet';
    tile(t, 'Fluid type', wet ? 'Wet gas' : 'Dry gas', '', true);
    tile(t, 'z at max pressure', top.z.toFixed(4), '(' + fmt('p', top.p) + ' ' + label('p') + ')');
    tile(t, 'Bg at max pressure', fmt('bg', top.bg), label('bg'));
    tile(t, 'Eg at max pressure', top.eg.toFixed(1), 'scf/ft³');
    tile(t, 'Gas viscosity at max pressure', fmt('mu', top.mug), label('mu'));
    tile(t, 'Gas density at max pressure', fmt('rho', top.rhoG), label('rho'));
    if (wet) {
      tile(t, 'Condensate-gas ratio', fmt('cgr', model.cgr), label('cgr'));
      tile(t, 'Condensate gravity', model.apiC.toFixed(1), '°API');
    }
    tile(t, 'Reservoir-gas gravity', model.gammaW.toFixed(4), 'air = 1');
    tile(t, 'Gas Tpc / Ppc', model.pcrit.tpc.toFixed(0) + ' / ' + model.pcrit.ppc.toFixed(0), '°R, psia');
  }

  function renderOilTiles(t) {
    tile(t, 'Bubble-point pressure', fmt('p', model.pb), label('p'), true);
    tile(t, 'Solution GOR at Pb', fmt('rs', model.rsb), label('rs'));
    tile(t, 'Oil FVF at Pb', fmt('bo', model.bob), label('bo'));
    tile(t, 'Oil viscosity at Pb', fmt('mu', model.muob), label('mu'));
    tile(t, 'Dead-oil viscosity', fmt('mu', model.muod), label('mu'));
    tile(t, 'Oil density at Pb', fmt('rho', model.oil.filter(function (r) { return r.saturated; }).pop().rhoO), label('rho'));
    tile(t, 'co at Pb', fmt('c', model.cob), label('c'));
    tile(t, 'Stock-tank oil density', fmt('rho', model.rhoOsc), label('rho'));
    tile(t, 'Gas Tpc / Ppc', model.pcrit.tpc.toFixed(0) + ' / ' + model.pcrit.ppc.toFixed(0), '°R, psia');
  }

  function renderQc() {
    var qc = $('qc');
    qc.textContent = '';
    if (model.tuning && fieldTuned) {
      qc.appendChild(notice('info', 'i', 'These tables use the field-wide tuning fitted to ' + fieldTuned.perSample.length +
        ' screened PVT sample' + (fieldTuned.perSample.length === 1 ? '' : 's') + ' - the PVT samples & tuning tab shows the screening and the fit.'));
    }
    if (model.tuning && regression) {
      var n = regression.data.rows.length + (regression.data.pb ? 1 : 0) + (regression.data.muod ? 1 : 0);
      qc.appendChild(notice('info', 'i', 'These tables are tuned to ' + n + ' laboratory value' +
        (n === 1 ? '' : 's') + ' - the Lab data & tuning tab shows the multipliers and the fit.'));
    }
    if (coWithdrawn) {
      qc.appendChild(notice('warn', '!', 'This case used McCain et al. (1988) compressibility, which has been withdrawn. ' +
        'Vasquez & Beggs is used instead, so Bo and co above the bubble point differ from the saved results.'));
    }
    if (!model.warnings.length) {
      qc.appendChild(notice('ok', '✓', 'All inputs lie inside the published range of the selected correlations, and the generated tables pass the monotonicity checks a simulator applies.'));
    } else {
      model.warnings.forEach(function (w) { qc.appendChild(notice('warn', '!', w)); });
    }
  }

  function notice(kind, icon, text) {
    var d = document.createElement('div');
    d.className = 'notice ' + kind;
    var i = document.createElement('span');
    i.className = 'icon'; i.textContent = icon;
    var p = document.createElement('span');
    p.textContent = text;
    d.appendChild(i); d.appendChild(p);
    return d;
  }

  function series(name, slot, rows, xKey, yKey, yKind) {
    return {
      name: name, slot: slot,
      points: rows.map(function (r) {
        return { x: conv('p', r[xKey]), y: yKind ? conv(yKind, r[yKey]) : r[yKey] };
      })
    };
  }

  /* Charts against pressure (those that feed the pressure cursor) track
     together: hovering one puts the crosshair, and its readout, at the same
     pressure on every other, on the Summary and Charts tabs alike; at rest
     they all sit at the pressure cursor. */
  function chartInto(container, key, opts) {
    var host = document.createElement('div');
    container.appendChild(host);
    if (opts.onCursor) {
      opts.linked = true;
      opts.onLeave = function () { trackCharts(false); };
    }
    charts[key] = Chart.create(host, opts);
    if (opts.linked && cursorP !== null && model) charts[key].track(conv('p', cursorP), false);
  }
  function trackCharts(withTip) {
    if (cursorP === null || !model) return;
    var x = conv('p', cursorP);
    Object.keys(charts).forEach(function (k) {
      var c = charts[k];
      if (c.opts && c.opts.linked) c.track(x, withTip && c.root.offsetParent !== null);
    });
  }

  var CHART_DEFS = [
    { key: 'rs', title: 'Solution gas-oil ratio', slot: 1, src: 'oil', y: 'rs', kind: 'rs', yMinZero: true,
      sub: 'Gas dissolved in the oil; constant above the bubble point' },
    { key: 'bo', title: 'Oil formation volume factor', slot: 1, src: 'oil', y: 'bo', kind: 'bo',
      sub: 'Peaks at Pb, then falls as the undersaturated oil is compressed' },
    { key: 'muo', title: 'Oil viscosity', slot: 1, src: 'oil', y: 'muo', kind: 'mu',
      sub: 'Minimum at Pb: gas thins the oil below it, pressure thickens it above' },
    { key: 'rhoO', title: 'Oil density', slot: 1, src: 'oil', y: 'rhoO', kind: 'rho',
      sub: 'Reservoir-condition live-oil density' },
    { key: 'z', title: 'Gas deviation factor', slot: 2, src: 'gas', y: 'z', kind: null,
      sub: 'z-factor from the selected correlation' },
    { key: 'bg', title: 'Gas formation volume factor', slot: 2, src: 'gas', y: 'bg', kind: 'bg',
      sub: 'Free gas shrinks sharply as pressure rises' },
    { key: 'mug', title: 'Gas viscosity', slot: 2, src: 'gas', y: 'mug', kind: 'mu',
      sub: 'Rises monotonically with pressure' },
    { key: 'rhoG', title: 'Gas density', slot: 2, src: 'gas', y: 'rhoG', kind: 'rho',
      sub: 'Reservoir-condition free-gas density' },
    { key: 'bw', title: 'Water formation volume factor', slot: 3, src: 'water', y: 'bw', kind: 'bo',
      sub: 'McCain (1991) correlation' },
    { key: 'muw', title: 'Water viscosity', slot: 3, src: 'water', y: 'muw', kind: 'mu',
      sub: 'Brine viscosity at the stated salinity' }
  ];

  var GAS_CHART_DEFS = [
    { key: 'z', title: 'Gas deviation factor', slot: 2, src: 'gas', y: 'z', kind: null,
      sub: 'z-factor of the reservoir gas from the selected correlation' },
    { key: 'bg', title: 'Gas formation volume factor', slot: 2, src: 'gas', y: 'bg', kind: 'bg',
      sub: 'Reservoir volume per standard volume of separator gas' },
    { key: 'mug', title: 'Gas viscosity', slot: 2, src: 'gas', y: 'mug', kind: 'mu',
      sub: 'Rises with pressure as the gas densifies' },
    { key: 'rhoG', title: 'Gas density', slot: 2, src: 'gas', y: 'rhoG', kind: 'rho',
      sub: 'Reservoir-condition gas density' },
    { key: 'cg', title: 'Gas compressibility', slot: 2, src: 'gas', y: 'cg', kind: 'c',
      sub: 'Isothermal compressibility, roughly 1/p at low pressure' },
    { key: 'eg', title: 'Gas expansion factor', slot: 2, src: 'gas', y: 'eg', kind: 'eg', yMinZero: true,
      sub: 'Standard volume per reservoir volume — the CMG *PVTG column' },
    { key: 'bw', title: 'Water formation volume factor', slot: 3, src: 'water', y: 'bw', kind: 'bo',
      sub: 'McCain (1991) correlation' },
    { key: 'muw', title: 'Water viscosity', slot: 3, src: 'water', y: 'muw', kind: 'mu',
      sub: 'Brine viscosity at the stated salinity' }
  ];

  /* y-axis caption and formatting for a chart kind; 'pct' is a plain percentage */
  /* 'eg' is a volume ratio the unit switch leaves alone */
  function kindLabel(kind) { return kind === 'eg' ? 'scf/ft³' : (kind ? label(kind) : 'z (–)'); }
  function kindConv(kind, v) { return kind && kind !== 'eg' ? conv(kind, v) : v; }
  function kindDigits(kind) { return kind === 'eg' ? 1 : (kind ? uu(kind).d : 4); }

  function satMarker() {
    if (!(model.psat > 0)) return null;
    return { x: conv('p', model.psat), label: model.fluid === 'gas' ? 'Pd' : 'Pb' };
  }

  function chartOpts(def) {
    var rows = model[def.src];
    return {
      title: def.title,
      subtitle: def.sub,
      xLabel: 'Pressure (' + label('p') + ')',
      yLabel: kindLabel(def.kind),
      xUnit: label('p'),
      series: [{
        name: def.title, slot: def.slot,
        points: rows.map(function (r) { return { x: conv('p', r.p), y: kindConv(def.kind, r[def.y]) }; })
      }],
      marker: satMarker(),
      yMinZero: def.yMinZero,
      endLabels: false,
      onCursor: function (x) { setCursor(uu('p').inv(x), 'chart'); },
      fmtX: function (v) { return v.toFixed(uu('p').d); },
      fmtY: function (v) {
        var d = kindDigits(def.kind);
        return d < 0 ? v.toExponential(3) : v.toFixed(d);
      }
    };
  }

  function renderCharts() {
    var sum = $('summaryCharts'), all = $('allCharts');
    sum.textContent = ''; all.textContent = ''; charts = {};
    var gas = model.fluid === 'gas';
    var defs = gas ? GAS_CHART_DEFS.filter(function (d) {
      return !d.only || d.only.indexOf(model.gasKind) >= 0;
    }) : CHART_DEFS;
    /* the two charts that tell the story of this fluid sit under the pictures */
    var onSummary = gas ? ['z', 'bg'] : ['rs', 'bo'];
    defs.forEach(function (def) {
      if (onSummary.indexOf(def.key) >= 0) chartInto(sum, 's_' + def.key, chartOpts(def));
      chartInto(all, def.key, chartOpts(def));
    });
  }

  /* ---------------- cursor-linked fluid visuals ---------------- */
  function pRange() {
    var rows = model.fluid === 'gas' ? model.gas : model.oil;
    return { lo: rows[0].p, hi: rows[rows.length - 1].p };
  }
  function atSaturation(p) {
    return model.psat > 0 && Math.abs(p - model.psat) < 0.004 * model.psat;
  }

  /* One pressure drives the barrel, the phase diagram, the slider and the
     readout, wherever the pointer happens to be. */
  function setCursor(p, source) {
    if (!model) return;
    var r = pRange();
    cursorP = Math.max(r.lo, Math.min(r.hi, p));
    if (barrel) barrel.update(cursorP);
    if (phase) phase.update(cursorP);
    var slider = $('pCursor');
    if (source !== 'slider') slider.value = String(conv('p', cursorP));
    $('cursorReadout').textContent = fmt('p', cursorP) + ' ' + label('p');
    trackCharts(source === 'chart');
    var st = $('cursorState');
    var atSat = atSaturation(cursorP), twoPhase;
    if (model.fluid === 'gas') {
      st.textContent = 'Single-phase gas';
      st.className = 'state-chip';
      return;
    }
    twoPhase = cursorP <= model.pb + 1e-6;
    st.textContent = atSat ? 'At the bubble point'
      : (twoPhase ? 'Two-phase: oil + free gas' : 'Single-phase undersaturated oil');
    st.className = 'state-chip' + (twoPhase && !atSat ? ' two-phase' : '');
  }

  /* ---------- phase envelope: schematic, or from a report's composition ---------- */
  var Eos = window.PVTEos;
  var envSource = { oil: null, gas: null };       /* report id per fluid; null = schematic */
  var eosEnvCache = {}, eosPending = null;
  function restoreEnvSource() {
    try {
      var o = JSON.parse(localStorage.getItem('pvt.envSource'));
      if (o) envSource = { oil: o.oil || null, gas: o.gas || null };
    } catch (e) { /* ignore */ }
  }
  function setEnvSource(id) {
    envSource[fluid] = id || null;
    try { localStorage.setItem('pvt.envSource', JSON.stringify(envSource)); } catch (e) { /* ignore */ }
  }
  /* reports of this fluid with a composition the EOS can use */
  function envReports() {
    if (!Eos || typeof fluidReports !== 'function') return [];
    return fluidReports().filter(function (r) { return !!repApi(r).eosComposition(r); });
  }
  function eosKey(m, comp) {
    var inp = m.input;
    return JSON.stringify([m.fluid, comp, inp.tempF, m.fluid === 'oil' ? Math.round(m.pb) : [inp.pSepPsia, inp.tSepF]]);
  }
  /* The computed envelope for the model, null for the schematic, or
     undefined while it is being computed (a few hundred ms). */
  function eosEnvelope(m) {
    var rep = envSource[m.fluid] && repById(envSource[m.fluid]);
    if (!rep || (rep.fluid || 'oil') !== m.fluid) return null;
    var comp = repApi(rep).eosComposition(rep);
    if (!comp) return null;
    var key = eosKey(m, comp);
    if (key in eosEnvCache) return eosEnvCache[key];
    if (eosPending !== key) {
      eosPending = key;
      setTimeout(function () {
        var env = null;
        try { env = computeEosEnvelope(m, comp, rep.name); } catch (e) { env = null; }
        eosEnvCache[key] = env;
        eosPending = null;
        if (model === m) renderVisuals();
      }, 30);
    }
    return undefined;
  }
  function computeEosEnvelope(m, comp, name) {
    var inp = m.input, t = inp.tempF;
    if (m.fluid === 'oil') {
      var mt = Eos.matchPb(comp, t, m.pb) || { kPlus: undefined, matched: false };
      var mix = Eos.mixture(Object.assign({}, comp, mt.kPlus !== undefined ? { kPlus: mt.kPlus } : {}));
      var e = mix && Eos.envelope(mix, { tMin: 0, pMax: 12000 });
      return e ? FS.fromEos(m, e, { source: name, kPlus: mt.kPlus, pbBase: mt.pbBase, pbEos: mt.pb, matched: mt.matched }) : null;
    }
    var mg = Eos.mixture(comp);
    var eg = mg && Eos.envelope(mg, { pMax: 10000, levels: [0.1, 0.05, 0.02] });
    if (!eg) return null;
    var dew = t < eg.tct ? Eos.satPressure(mg, t, 10000) : null;
    return FS.fromEos(m, eg, { source: name, sepInside: Eos.twoPhase(mg, inp.tSepF, inp.pSepPsia), dew: dew ? dew.p : null });
  }

  function renderVisuals() {
    var eosEnv = eosEnvelope(model);
    envelope = eosEnv || FS.phaseEnvelope(model);
    var r = pRange();
    var host = $('fluidVisuals');
    host.textContent = '';

    var slider = $('pCursor');
    slider.min = String(conv('p', r.lo));
    slider.max = String(conv('p', r.hi));
    slider.step = String((conv('p', r.hi) - conv('p', r.lo)) / 600);

    var state = function (p) { return FS.barrelState(model, p); };
    var kind = model.fluid === 'gas' ? model.gasKind : 'oil';
    var bHost = document.createElement('div');
    host.appendChild(bHost);
    barrel = Vis.createBarrel(bHost, {
      kind: kind, state: state, fmt: fmt, label: label,
      atBubblePoint: atSaturation, atSat: atSaturation, cgr: model.cgr
    });

    var pHost = document.createElement('div');
    host.appendChild(pHost);
    var srcs = envReports(), envBar = null;
    if (srcs.length) {
      var bar = document.createElement('div');
      bar.className = 'phase-source';
      var lb = document.createElement('label'); lb.htmlFor = 'envSourceSel'; lb.textContent = 'Phase envelope';
      var sel = document.createElement('select'); sel.id = 'envSourceSel';
      var o0 = document.createElement('option'); o0.value = ''; o0.textContent = 'Schematic (no composition)'; sel.appendChild(o0);
      srcs.forEach(function (r2) { var op = document.createElement('option'); op.value = r2.id; op.textContent = 'From the composition of ' + r2.name; sel.appendChild(op); });
      sel.value = srcs.some(function (r2) { return r2.id === envSource[fluid]; }) ? envSource[fluid] : '';
      sel.addEventListener('change', function () { setEnvSource(sel.value); renderVisuals(); });
      bar.appendChild(lb); bar.appendChild(sel);
      if (eosEnv === undefined) {
        var w = document.createElement('span'); w.className = 'hint'; w.setAttribute('role', 'status');
        w.textContent = 'Computing the envelope from the composition…';
        bar.appendChild(w);
      }
      envBar = bar;
    }
    phase = Vis.createPhaseDiagram(pHost, {
      env: envelope, state: state, fmt: fmt, label: label,
      atBubblePoint: atSaturation, atSat: atSaturation,
      convT: function (t) { return conv('T', t); },
      convP: function (p) { return conv('p', p); },
      invP: function (v) { return uu('p').inv(v); },
      /* a temperature difference converts by the scale factor alone */
      convDeltaT: function (d) { return units === 'metric' ? d / 1.8 : d; },
      ticks: Chart.niceTicks, fmtTick: Chart.fmtTick,
      pMinTable: r.lo, pMaxTable: r.hi,
      onPressure: function (p) { setCursor(p, 'phase'); }
    });
    /* the envelope chooser sits under the card title */
    if (envBar) pHost.insertBefore(envBar, pHost.children[1] || null);
    if (window.PVTPhase3D && EM) pHost.appendChild(link3D());

    var keep = cursorP !== null && cursorP >= r.lo && cursorP <= r.hi ? cursorP
      : (model.psat > 0 ? model.psat : r.hi);
    setCursor(keep);
  }

  /* The 3D diagram lives on the EOS study tab, which has its own fluid. */
  function link3D() {
    var box = document.createElement('div'); box.className = 'p3-link';
    var b = document.createElement('button'); b.type = 'button'; b.textContent = 'View in 3D';
    var h = document.createElement('p'); h.className = 'hint';
    h.textContent = 'Opens the EOS study. The 3D diagram is for the fluid chosen there, which can differ from this case.';
    b.addEventListener('click', function () {
      $('tab-eos').click();
      /* the diagram is computed after the tab draws, and drawn again when the envelope arrives */
      var tries = 0, seen = 0;
      (function find() {
        if ($('panel-eos').hidden) return;
        var head = document.querySelector('#eosBody .p3-head');
        if (head && document.querySelector('#eosBody .p3')) {
          head.scrollIntoView({ block: 'start' });
          if (++seen > 3) return;
        }
        if (++tries < 150) setTimeout(find, 200);
      })();
    });
    box.appendChild(b); box.appendChild(h);
    return box;
  }

  function togglePlay() {
    var btn = $('btnPlay');
    if (playTimer) {
      cancelAnimationFrame(playTimer);
      playTimer = null;
      btn.textContent = 'Play depletion';
      btn.classList.remove('primary');
      return;
    }
    btn.textContent = 'Stop';
    btn.classList.add('primary');
    var r = pRange(), t0 = null, span = 9000;
    var step = function (ts) {
      if (t0 === null) t0 = ts;
      var f = ((ts - t0) % span) / span;           /* 1 -> 0, then repeat */
      setCursor(r.hi - f * (r.hi - r.lo));
      playTimer = requestAnimationFrame(step);
    };
    playTimer = requestAnimationFrame(step);
  }

  /* ---------------- tables ---------------- */
  var TABLE_DEFS = {
    oil: {
      caption: 'Oil properties. The highlighted row is the bubble point.',
      cols: [
        { h: 'Pressure', k: 'p', kind: 'p' }, { h: 'State', k: 'state' },
        { h: 'Rs', k: 'rs', kind: 'rs' }, { h: 'Bo', k: 'bo', kind: 'bo' },
        { h: 'mu_o', k: 'muo', kind: 'mu' }, { h: 'rho_o', k: 'rhoO', kind: 'rho' },
        { h: 'co', k: 'co', kind: 'c' }
      ]
    },
    gas: {
      caption: 'Dry-gas properties at reservoir temperature.',
      cols: [
        { h: 'Pressure', k: 'p', kind: 'p' }, { h: 'z', k: 'z' },
        { h: 'Bg', k: 'bg', kind: 'bg' }, { h: 'mu_g', k: 'mug', kind: 'mu' },
        { h: 'rho_g', k: 'rhoG', kind: 'rho' }, { h: 'cg', k: 'cg', kind: 'c' }
      ]
    },
    water: {
      caption: 'Formation-water properties at the stated salinity.',
      cols: [
        { h: 'Pressure', k: 'p', kind: 'p' }, { h: 'Bw', k: 'bw', kind: 'bo' },
        { h: 'mu_w', k: 'muw', kind: 'mu' }, { h: 'rho_w', k: 'rhoW', kind: 'rho' },
        { h: 'cw', k: 'cw', kind: 'c' }
      ]
    }
  };

  var GAS_TABLE_DEFS = {
    gas: {
      caption: 'Gas properties at reservoir temperature, per standard volume of separator gas.',
      cols: [
        { h: 'Pressure', k: 'p', kind: 'p' }, { h: 'z', k: 'z' },
        { h: 'Bg', k: 'bg', kind: 'bg' }, { h: 'Bg well stream', k: 'bgw', kind: 'bg' },
        { h: 'Eg (scf/ft³)', k: 'eg', fixed: 1 },
        { h: 'mu_g', k: 'mug', kind: 'mu' }, { h: 'rho_g', k: 'rhoG', kind: 'rho' },
        { h: 'cg', k: 'cg', kind: 'c' }, { h: 'Rv', k: 'rv', kind: 'cgr', not: ['dry'] }
      ]
    },
    water: TABLE_DEFS.water
  };

  /* the table choices depend on the fluid being modelled */
  function tableOptions() {
    if (model.fluid !== 'gas') {
      return [['oil', 'Oil properties'], ['gas', 'Gas properties'], ['water', 'Water properties'],
              ['pvto', 'PVTO records (live oil)']];
    }
    return [['gas', 'Gas properties'], ['water', 'Water properties']];
  }
  function refreshTableSelect() {
    var sel = $('tableSel'), cur = sel.value, opts = tableOptions();
    sel.textContent = '';
    opts.forEach(function (o) {
      var op = document.createElement('option');
      op.value = o[0]; op.textContent = o[1];
      sel.appendChild(op);
    });
    sel.value = opts.some(function (o) { return o[0] === cur; }) ? cur : opts[0][0];
  }

  function renderTable() {
    refreshTableSelect();
    var which = $('tableSel').value;
    var tbl = $('dataTable');
    tbl.textContent = '';
    var gas = model.fluid === 'gas';
    if (which === 'pvto') return renderPvto(tbl, model);
    var def = gas ? GAS_TABLE_DEFS[which] : TABLE_DEFS[which];
    var rows = model[which], satRows = gas ? model.gas : model.oil;
    var psat = model.psat;
    def = {
      caption: def.caption,
      cols: def.cols.filter(function (c) {
        return !(gas && c.not && c.not.indexOf(model.gasKind) >= 0);
      })
    };
    var cap = document.createElement('caption');
    cap.textContent = def.caption;
    tbl.appendChild(cap);
    var thead = document.createElement('thead'), tr = document.createElement('tr');
    def.cols.forEach(function (c) {
      var th = document.createElement('th');
      th.scope = 'col';
      th.textContent = c.h + (c.kind ? ' (' + label(c.kind) + ')' : '');
      tr.appendChild(th);
    });
    thead.appendChild(tr); tbl.appendChild(thead);
    var tb = document.createElement('tbody');
    rows.forEach(function (r, i) {
      var row = document.createElement('tr');
      if (psat > 0 && Math.abs(r.p - psat) < 1e-6) row.className = 'is-pb';
      def.cols.forEach(function (c) {
        var td = document.createElement('td');
        if (c.k === 'state') td.textContent = satRows[i].saturated ? 'saturated' : 'undersaturated';
        else if (c.fixed !== undefined) td.textContent = r[c.k].toFixed(c.fixed);
        else td.textContent = c.kind ? fmt(c.kind, r[c.k]) : (r[c.k] === null ? '—' : r[c.k].toFixed(4));
        row.appendChild(td);
      });
      tb.appendChild(row);
    });
    tbl.appendChild(tb);
  }

  function renderPvto(tbl, src) {
    src = src || model;
    var cap = document.createElement('caption');
    cap.textContent = 'PVTO records: each saturated node carries its own saturation pressure and undersaturated branch.';
    tbl.appendChild(cap);
    var thead = document.createElement('thead'), tr = document.createElement('tr');
    ['Rs (' + label('rs') + ')', 'Pressure (' + label('p') + ')', 'Bo (' + label('bo') + ')',
     'mu_o (' + label('mu') + ')', 'Branch'].forEach(function (h) {
      var th = document.createElement('th'); th.scope = 'col'; th.textContent = h; tr.appendChild(th);
    });
    thead.appendChild(tr); tbl.appendChild(thead);
    var tb = document.createElement('tbody');
    src.pvto.forEach(function (rec) {
      rec.rows.forEach(function (r, k) {
        var row = document.createElement('tr');
        if (k === 0 && Math.abs(rec.pb - src.pb) < 1e-6) row.className = 'is-pb';
        [k === 0 ? fmt('rs', rec.rs) : '', fmt('p', r.p), fmt('bo', r.bo), fmt('mu', r.muo),
         k === 0 ? 'saturated' : 'undersaturated'].forEach(function (v) {
          var td = document.createElement('td'); td.textContent = v; row.appendChild(td);
        });
        tb.appendChild(row);
      });
    });
    tbl.appendChild(tb);
  }

  /* ---------------- correlation spread ---------------- */
  var PB_LIST = [
    ['standing', 'Standing'], ['vasquezBeggs', 'Vasquez-Beggs'], ['glaso', 'Glaso'],
    ['alMarhoun', 'Al-Marhoun'], ['petroskyFarshad', 'Petrosky-Farshad'], ['lasater', 'Lasater']
  ];
  var BO_LIST = [
    ['standing', 'Standing'], ['vasquezBeggs', 'Vasquez-Beggs'], ['glaso', 'Glaso'],
    ['alMarhoun', 'Al-Marhoun'], ['petroskyFarshad', 'Petrosky-Farshad']
  ];
  var MUOD_LIST = [
    ['beggsRobinson', 'Beggs-Robinson'], ['beal', 'Beal'], ['glaso', 'Glaso'], ['ngEgbogah', 'Ng-Egbogah']
  ];

  var Z_LIST = [['dak', 'Dranchuk-Abou-Kassem'], ['hallYarborough', 'Hall-Yarborough'], ['beggsBrill', 'Beggs-Brill']];

  /* Gas mode: the spread across z-factor, viscosity and pseudo-critical
     correlations, evaluated on the reservoir gas (well-stream gravity). */
  function renderCompareGas() {
    var host = $('compareCharts');
    host.textContent = '';
    var inp = model.input, gW = model.gammaW;
    var grid = [], n = 40, i;
    var hi = model.gas[model.gas.length - 1].p;
    for (i = 0; i <= n; i++) grid.push(inp.pMin + (hi - inp.pMin) * i / n);
    var opt = { _pc: model.pcrit, yCO2: inp.yCO2, yH2S: inp.yH2S, yN2: inp.yN2 };

    chartInto(host, 'cmpZ', {
      title: 'Gas deviation factor — all z correlations',
      subtitle: 'Reservoir gas at gravity ' + gW.toFixed(3) + '; same pseudo-criticals for every fit',
      xLabel: 'Pressure (' + label('p') + ')', yLabel: 'z (–)', xUnit: label('p'),
      series: Z_LIST.map(function (c, k) {
        return { name: c[1], slot: (k % 8) + 1, points: grid.map(function (p) {
          return { x: conv('p', p), y: C.gasZ(c[0], p, inp.tempF, gW, opt) };
        }) };
      }),
      marker: satMarker(),
      onCursor: function (x) { setCursor(uu('p').inv(x), 'chart'); },
      fmtX: function (v) { return v.toFixed(uu('p').d); },
      fmtY: function (v) { return v.toFixed(4); }
    });

    var zSel = inp.corr.z, tpr = (inp.tempF + C.TZERO) / model.pcrit.tpc;
    chartInto(host, 'cmpMug', {
      title: 'Gas viscosity — both correlations',
      subtitle: 'Evaluated with the selected z-factor for the density term',
      xLabel: 'Pressure (' + label('p') + ')', yLabel: label('mu'), xUnit: label('p'),
      series: [['leeGonzalezEakin', 'Lee-Gonzalez-Eakin'], ['carrKobayashiBurrows', 'Carr-Kobayashi-Burrows']].map(function (c, k) {
        return { name: c[1], slot: (k % 8) + 1, points: grid.map(function (p) {
          var z = C.gasZ(zSel, p, inp.tempF, gW, opt);
          var mu = c[0] === 'leeGonzalezEakin'
            ? C.MU_G.leeGonzalezEakin(C.gasDensity(z, p, inp.tempF, gW), inp.tempF, gW)
            : C.MU_G.carrKobayashiBurrows(p / model.pcrit.ppc, tpr, inp.tempF, gW, opt);
          return { x: conv('p', p), y: mu };
        }) };
      }),
      marker: satMarker(),
      onCursor: function (x) { setCursor(uu('p').inv(x), 'chart'); },
      fmtX: function (v) { return v.toFixed(uu('p').d); },
      fmtY: function (v) { return v.toFixed(5); }
    });

    /* table: every correlation at the maximum table pressure and at Pd */
    var tbl = $('compareTable');
    tbl.textContent = '';
    var cap = document.createElement('caption');
    var pRef = model.psat > 0 ? model.psat : hi;
    cap.textContent = 'Every gas correlation evaluated at ' + fmt('p', pRef) + ' ' + label('p') +
      (model.psat > 0 ? ' (the dew point)' : ' (maximum table pressure)') +
      '. "Deviation" is measured against the correlation currently selected.';
    tbl.appendChild(cap);
    var thead = document.createElement('thead'), tr = document.createElement('tr');
    ['Property / correlation', 'Value', 'Unit', 'Deviation'].forEach(function (h) {
      var th = document.createElement('th'); th.scope = 'col'; th.textContent = h; tr.appendChild(th);
    });
    thead.appendChild(tr); tbl.appendChild(thead);
    var tb = document.createElement('tbody');
    function group(title, list, valueFn, digits, unit, selected) {
      var gh = document.createElement('tr'), th = document.createElement('th');
      th.colSpan = 4; th.scope = 'colgroup'; th.style.textAlign = 'left'; th.textContent = title;
      gh.appendChild(th); tb.appendChild(gh);
      var ref = valueFn(selected);
      list.forEach(function (c) {
        var v = valueFn(c[0]);
        var row = document.createElement('tr');
        if (c[0] === selected) row.className = 'is-pb';
        [c[1] + (c[0] === selected ? '  (selected)' : ''), isFinite(v) ? v.toFixed(digits) : '—', unit,
         isFinite(v) && ref ? ((v - ref) / ref * 100).toFixed(1) + ' %' : '—'].forEach(function (t) {
          var td = document.createElement('td'); td.textContent = t; row.appendChild(td);
        });
        tb.appendChild(row);
      });
    }
    group('z-factor', Z_LIST, function (k) { return C.gasZ(k, pRef, inp.tempF, gW, opt); }, 4, '–', zSel);
    var zRef = C.gasZ(zSel, pRef, inp.tempF, gW, opt);
    group('Gas viscosity', [['leeGonzalezEakin', 'Lee-Gonzalez-Eakin'], ['carrKobayashiBurrows', 'Carr-Kobayashi-Burrows']],
      function (k) {
        return k === 'leeGonzalezEakin'
          ? C.MU_G.leeGonzalezEakin(C.gasDensity(zRef, pRef, inp.tempF, gW), inp.tempF, gW)
          : C.MU_G.carrKobayashiBurrows(pRef / model.pcrit.ppc, tpr, inp.tempF, gW, opt);
      }, 5, label('mu'), inp.corr.mug);
    var pcOf = function (k) {
      return C.pseudoCriticals(gW, {
        method: k === 'standing' ? (model.gasKind === 'dry' ? 'standingDry' : 'standingWet') : 'sutton',
        correction: inp.corr.inertCorr === 'carr' ? 'carr' : 'wichertAziz',
        yCO2: inp.yCO2, yH2S: inp.yH2S, yN2: inp.yN2
      });
    };
    var PC_LIST = [['sutton', 'Sutton (1985)'], ['standing', 'Standing (1977)']];
    group('Pseudo-critical temperature', PC_LIST, function (k) { return pcOf(k).tpc; }, 1, '°R', inp.corr.pcrit);
    group('Pseudo-critical pressure', PC_LIST, function (k) { return pcOf(k).ppc; }, 1, 'psia', inp.corr.pcrit);
    group('z-factor with each pseudo-critical set (' + Z_LIST.filter(function (c) { return c[0] === zSel; })[0][1] + ')',
      PC_LIST, function (k) {
        return C.gasZ(zSel, pRef, inp.tempF, gW, { _pc: pcOf(k) });
      }, 4, '–', inp.corr.pcrit);
    tbl.appendChild(tb);
  }

  function renderCompare() {
    if (model.fluid === 'gas') return renderCompareGas();
    var host = $('compareCharts');
    host.textContent = '';
    var inp = model.input;
    var s = { api: inp.api, gammaG: inp.gammaG, tempF: inp.tempF, tSepF: inp.tSepF,
              pSepPsia: inp.pSepPsia, rsb: model.rsb, pb: 0 };
    var grid = [], n = 40, i;
    for (i = 0; i <= n; i++) grid.push(inp.pMin + (Math.max(inp.pMax, model.pb) - inp.pMin) * i / n);

    /* Rs(p) for every Pb correlation on a common pressure grid */
    var rsSeries = [], pbValues = {};
    PB_LIST.forEach(function (c, k) {
      var pbc = C.PB[c[0]](model.rsb, s);
      pbValues[c[0]] = pbc;
      if (!(pbc > 0)) return;
      var sc = { api: s.api, gammaG: s.gammaG, tempF: s.tempF, tSepF: s.tSepF,
                 pSepPsia: s.pSepPsia, rsb: model.rsb, pb: pbc };
      rsSeries.push({
        name: c[1], slot: (k % 8) + 1,
        points: grid.map(function (p) {
          return { x: conv('p', p), y: conv('rs', C.solutionGor(c[0], p, sc)) };
        })
      });
    });
    chartInto(host, 'cmpRs', {
      title: 'Solution GOR — all Pb correlations',
      subtitle: 'Same fluid, same Rsb; each correlation puts the bubble point somewhere different',
      xLabel: 'Pressure (' + label('p') + ')', yLabel: label('rs'), xUnit: label('p'),
      series: rsSeries, marker: { x: conv('p', model.pb), label: 'Pb (selected)' },
      yMinZero: true,
      onCursor: function (x) { setCursor(uu('p').inv(x), 'chart'); },
      fmtX: function (v) { return v.toFixed(uu('p').d); },
      fmtY: function (v) { return v.toFixed(uu('rs').d); }
    });

    /* Bo(p) for every Bo correlation, on the selected Rs curve */
    var boSeries = BO_LIST.map(function (c, k) {
      return {
        name: c[1], slot: (k % 8) + 1,
        points: grid.filter(function (p) { return p <= model.pb; }).map(function (p) {
          var rs = C.solutionGor(inp.corr.pb, p, { api: s.api, gammaG: s.gammaG, tempF: s.tempF,
            tSepF: s.tSepF, pSepPsia: s.pSepPsia, rsb: model.rsb, pb: model.pb });
          return { x: conv('p', p), y: conv('bo', C.BO[c[0]](rs, s)) };
        })
      };
    }).filter(function (ss) { return ss.points.length > 1; });
    if (boSeries.length) {
      chartInto(host, 'cmpBo', {
        title: 'Saturated oil FVF — all Bo correlations',
        subtitle: 'Evaluated on the Rs curve of the selected Pb correlation',
        xLabel: 'Pressure (' + label('p') + ')', yLabel: label('bo'), xUnit: label('p'),
        series: boSeries, marker: { x: conv('p', model.pb), label: 'Pb' },
        fmtX: function (v) { return v.toFixed(uu('p').d); },
        fmtY: function (v) { return v.toFixed(4); }
      });
    }

    /* z-factor for the three z correlations */
    var zSeries = [['dak', 'Dranchuk-Abou-Kassem'], ['hallYarborough', 'Hall-Yarborough'],
                   ['beggsBrill', 'Beggs-Brill']].map(function (c, k) {
      return {
        name: c[1], slot: (k % 8) + 1,
        points: grid.map(function (p) {
          return { x: conv('p', p), y: C.gasZ(c[0], p, inp.tempF, inp.gammaG, { _pc: model.pcrit }) };
        })
      };
    });
    chartInto(host, 'cmpZ', {
      title: 'Gas deviation factor — all z correlations',
      subtitle: 'Same pseudo-criticals; the fits diverge most near the critical region',
      xLabel: 'Pressure (' + label('p') + ')', yLabel: 'z (–)', xUnit: label('p'),
      series: zSeries,
      fmtX: function (v) { return v.toFixed(uu('p').d); },
      fmtY: function (v) { return v.toFixed(4); }
    });

    renderCompareTable(pbValues, s);
  }

  function renderCompareTable(pbValues, s) {
    var tbl = $('compareTable');
    tbl.textContent = '';
    var cap = document.createElement('caption');
    cap.textContent = 'Every correlation evaluated on the current fluid. "Deviation" is measured against the correlation currently selected.';
    tbl.appendChild(cap);
    var thead = document.createElement('thead'), tr = document.createElement('tr');
    ['Property / correlation', 'Value', 'Unit', 'Deviation'].forEach(function (h) {
      var th = document.createElement('th'); th.scope = 'col'; th.textContent = h; tr.appendChild(th);
    });
    thead.appendChild(tr); tbl.appendChild(thead);
    var tb = document.createElement('tbody');

    function group(title, list, valueFn, kind, selected) {
      var gh = document.createElement('tr');
      var th = document.createElement('th');
      th.colSpan = 4; th.scope = 'colgroup';
      th.style.textAlign = 'left';
      th.textContent = title;
      gh.appendChild(th); tb.appendChild(gh);
      var ref = valueFn(selected), vals = [];
      list.forEach(function (c) {
        var v = valueFn(c[0]);
        vals.push(v);
        var row = document.createElement('tr');
        if (c[0] === selected) row.className = 'is-pb';
        var cells = [
          c[1] + (c[0] === selected ? '  (selected)' : ''),
          isFinite(v) && v > 0 ? fmt(kind, v) : '—',
          label(kind),
          isFinite(v) && isFinite(ref) && ref !== 0 && v > 0
            ? ((v - ref) / ref * 100).toFixed(1) + ' %' : '—'
        ];
        cells.forEach(function (t) {
          var td = document.createElement('td'); td.textContent = t; row.appendChild(td);
        });
        tb.appendChild(row);
      });
      var good = vals.filter(function (v) { return isFinite(v) && v > 0; });
      if (good.length > 1) {
        var lo = Math.min.apply(null, good), hi = Math.max.apply(null, good);
        var sr = document.createElement('tr');
        [['Spread (max − min)'], [fmt(kind, hi - lo)], [label(kind)],
         [((hi - lo) / ref * 100).toFixed(1) + ' %']].forEach(function (t) {
          var td = document.createElement('td');
          td.textContent = t[0];
          td.style.color = 'var(--text-secondary)';
          sr.appendChild(td);
        });
        tb.appendChild(sr);
      }
    }

    var inp = model.input;
    group('Bubble-point pressure', PB_LIST, function (k) { return C.PB[k](model.rsb, s); }, 'p', inp.corr.pb);
    group('Oil FVF at Pb', BO_LIST, function (k) { return C.BO[k](model.rsb, s); }, 'bo', inp.corr.bo);
    group('Dead-oil viscosity', MUOD_LIST, function (k) { return C.MU_OD[k](s); }, 'mu', inp.corr.muod);
    group('z-factor at Pb', [['dak', 'Dranchuk-Abou-Kassem'], ['hallYarborough', 'Hall-Yarborough'],
      ['beggsBrill', 'Beggs-Brill']], function (k) {
      return C.gasZ(k, model.pb, inp.tempF, inp.gammaG, { _pc: model.pcrit });
    }, 'none', inp.corr.z);
    tbl.appendChild(tb);
  }

  /* ================================================================ *
   * Laboratory data, correlation ranking and tuning
   * ================================================================ */

  /* Columns of the laboratory table; kind drives the unit conversion. */
  var LAB_COLS = {
    oil: [
      { k: 'p', kind: 'p', head: 'Pressure' },
      { k: 'rs', kind: 'rs', head: 'Rs' },
      { k: 'bo', kind: 'bo', head: 'Bo' },
      { k: 'muo', kind: 'mu', head: 'Oil viscosity' },
      { k: 'z', kind: null, head: 'Gas z' },
      { k: 'mug', kind: 'mu', head: 'Gas viscosity' }
    ],
    gas: [
      { k: 'p', kind: 'p', head: 'Pressure' },
      { k: 'z', kind: null, head: 'z-factor' },
      { k: 'mug', kind: 'mu', head: 'Gas viscosity' }
    ]
  };
  /* correlation family -> sidebar select */
  var CORR_SELECT = { pb: 'cPb', bo: 'cBo', co: 'cCo', muod: 'cMuod', muob: 'cMuob',
                      muou: 'cMuou', z: 'cZ', pcrit: 'cPcrit', mug: 'cMug' };
  var CORR_NAMES = {
    standing: 'Standing', vasquezBeggs: 'Vasquez-Beggs', glaso: 'Glaso', alMarhoun: 'Al-Marhoun',
    petroskyFarshad: 'Petrosky-Farshad', lasater: 'Lasater',
    beggsRobinson: 'Beggs-Robinson', beal: 'Beal', ngEgbogah: 'Ng-Egbogah',
    chewConnally: 'Chew-Connally', none: 'Constant above Pb', dak: 'Dranchuk-Abou-Kassem',
    hallYarborough: 'Hall-Yarborough', beggsBrill: 'Beggs-Brill', sutton: 'Sutton',
    leeGonzalezEakin: 'Lee-Gonzalez-Eakin', carrKobayashiBurrows: 'Carr-Kobayashi-Burrows'
  };

  function emptySampling() { return { type: 'bhs', pRes: null, pwf: null, gor: null }; }
  function emptyLab() { return { pb: null, muod: null, rows: [], tune: false, sampling: emptySampling() }; }
  var lab = { oil: emptyLab(), gas: emptyLab() };
  var baseModel = null, regression = null, tuneError = null, fieldTuned = null;
  var screenResult = null, screenKey = null, screening = false;

  function finiteOrNull(v) { return typeof v === 'number' && isFinite(v) ? v : null; }
  function cleanLab(o) {
    o = o || {};
    return {
      pb: finiteOrNull(o.pb), muod: finiteOrNull(o.muod), tune: !!o.tune,
      sampling: {
        type: o.sampling && o.sampling.type === 'sep' ? 'sep' : 'bhs',
        pRes: finiteOrNull((o.sampling || {}).pRes), pwf: finiteOrNull((o.sampling || {}).pwf),
        gor: finiteOrNull((o.sampling || {}).gor)
      },
      rows: (o.rows || []).map(function (r) {
        var out = {};
        ['p', 'rs', 'bo', 'muo', 'z', 'mug'].forEach(function (k) { out[k] = finiteOrNull(r[k]); });
        return out;
      })
    };
  }

  /* What the model and the regression receive: complete rows only. */
  function labForModel() {
    var L = lab[fluid];
    return { pb: fluid === 'oil' ? L.pb : null, muod: fluid === 'oil' ? L.muod : null,
             rows: L.rows.filter(function (r) { return r.p !== null; }) };
  }

  /* Restore laboratory data from a saved or shared case. Cases saved before
     the lab table existed carry a three-value calibration: carry it over. */
  function restoreLab(o) {
    var f = o.fluid === 'gas' ? 'gas' : 'oil';
    if (o.lab) {
      /* case inputs carry the table but not the sampling conditions */
      var keepSampling = lab[f] && lab[f].sampling;
      lab[f] = cleanLab(o.lab);
      if (!o.lab.sampling && keepSampling) lab[f].sampling = keepSampling;
      lab[f].tune = !!o.tune;
    } else if (o.calib && (o.calib.pbMeas > 0 || o.calib.bobMeas > 0 || o.calib.muodMeas > 0)) {
      var c = o.calib;
      lab.oil = emptyLab();
      lab.oil.pb = c.pbMeas > 0 ? c.pbMeas : null;
      lab.oil.muod = c.muodMeas > 0 ? c.muodMeas : null;
      if (c.bobMeas > 0 && c.pbMeas > 0) lab.oil.rows.push({ p: c.pbMeas, rs: null, bo: c.bobMeas, muo: null, z: null, mug: null });
      lab.oil.tune = true;
    }
    if (f === fluid) { setInput('labPb', lab.oil.pb); setInput('labMuod', lab.oil.muod); }
    renderLabTable();
  }

  /* Tuning handed to the model: the multipliers plus the fit summary the
     deck header prints. */
  function tuningPayload(reg) {
    var out = {}, k;
    for (k in reg.tuning) out[k] = reg.tuning[k];
    out.fit = Tune.PROPS[fluid].filter(function (pr) { return reg.after[pr.key].n; }).map(function (pr) {
      return { label: pr.label, n: reg.after[pr.key].n,
               before: reg.before[pr.key].aare, after: reg.after[pr.key].aare };
    });
    return out;
  }

  /* Show the one-report sampling conditions in the inputs. */
  function writeLabSampling() {
    var sm = lab.oil.sampling || emptySampling();
    lab.oil.sampling = sm;
    $('labType').value = sm.type;
    setInput('labPRes', sm.pRes); setInput('labPwf', sm.pwf); setInput('labGor', sm.gor);
    $('rowLabPwf').hidden = sm.type !== 'bhs';
    if (sm.pRes !== null || sm.pwf !== null || sm.gor !== null) $('labPwf').closest('details').open = true;
  }

  /* The one report as a sample, with the case's fluid description: the
     same checks the several-report screening applies to each sample. */
  function renderLabChecks() {
    var host = $('labChecks');
    host.textContent = '';
    if (fluid !== 'oil' || !baseModel || !Tune.hasData(labForModel(), 'oil')) return;
    var inp = baseModel.input;
    var sm = lab.oil.sampling || emptySampling();
    var q = Smp.qcSample(sampleBase(), {
      id: 'case', name: 'This report', type: sm.type,
      fluid: { api: inp.api, gammaG: inp.gammaG, rsb: baseModel.rsb, tempF: inp.tempF },
      sampling: sm, lab: labForModel()
    });
    var h = document.createElement('h3');
    h.className = 'screen-detail-head';
    var st = q.checks.reduce(function (a, c) {
      return { fail: 3, warn: 2, pass: 1, na: 0 }[c.status] > { fail: 3, warn: 2, pass: 1, na: 0 }[a] ? c.status : a;
    }, 'na');
    h.textContent = 'Data checks: ' + { pass: 'the report passes', warn: 'the report passes with warnings',
      fail: 'the report fails - correct it before tuning', na: 'nothing to check yet' }[st];
    host.appendChild(h);
    renderCheckList(host, q.checks);
  }

  /* ---------- the editable table ---------- */

  function labCellText(col, v) { return v === null || v === undefined ? '' : trim(col.kind ? conv(col.kind, v) : v, col.kind); }
  function labCellValue(col, str) {
    var v = parseFloat(String(str).replace(/,/g, '').trim());
    if (!isFinite(v)) return null;
    return col.kind ? uu(col.kind).inv(v) : v;
  }

  function renderLabTable() {
    var tbl = $('labTable');
    if (!tbl) return;
    var cols = LAB_COLS[fluid], L = lab[fluid];
    while (L.rows.length < 3) L.rows.push({ p: null, rs: null, bo: null, muo: null, z: null, mug: null });
    tbl.textContent = '';
    var th = document.createElement('thead'), hr = document.createElement('tr');
    cols.forEach(function (c) {
      var h = document.createElement('th');
      h.textContent = c.head + (c.kind ? ' (' + label(c.kind) + ')' : '');
      hr.appendChild(h);
    });
    ['Branch', ''].forEach(function (t) { var h = document.createElement('th'); h.textContent = t; hr.appendChild(h); });
    th.appendChild(hr); tbl.appendChild(th);
    var tb = document.createElement('tbody');
    L.rows.forEach(function (r, i) {
      var tr = document.createElement('tr');
      cols.forEach(function (c, j) {
        var td = document.createElement('td');
        var inp = document.createElement('input');
        inp.type = 'text'; inp.inputMode = 'decimal';
        inp.value = labCellText(c, r[c.k]);
        inp.setAttribute('aria-label', c.head + ', row ' + (i + 1));
        inp.dataset.row = i; inp.dataset.col = j;
        td.appendChild(inp); tr.appendChild(td);
      });
      var br = document.createElement('td');
      br.className = 'lab-branch';
      tr.appendChild(br);
      var del = document.createElement('td');
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'ghost lab-del'; b.textContent = '✕';
      b.dataset.row = i;
      b.setAttribute('aria-label', 'Delete row ' + (i + 1));
      del.appendChild(b); tr.appendChild(del);
      tb.appendChild(tr);
    });
    tbl.appendChild(tb);
    updateBranches();
  }

  /* Which rows the regression treats as saturated and undersaturated. */
  function updateBranches() {
    var tbl = $('labTable');
    if (!tbl || !model) return;
    var split = fluid === 'oil' ? (regression && regression.pbSplit) || lab.oil.pb || model.pb : null;
    tbl.querySelectorAll('tbody tr').forEach(function (tr, i) {
      var r = lab[fluid].rows[i], cell = tr.querySelector('.lab-branch');
      if (!cell) return;
      cell.textContent = !r || r.p === null || split === null ? ''
        : r.p <= split + 1e-6 ? 'saturated' : 'undersaturated';
    });
  }

  /* Paste a block copied from a spreadsheet, starting at the focused cell. */
  function pasteBlock(r0, c0, text) {
    var cols = LAB_COLS[fluid], L = lab[fluid];
    var lines = text.replace(/\r/g, '').split('\n').filter(function (l) { return l.trim() !== ''; });
    lines.forEach(function (line, i) {
      var cells = line.split('\t');
      if (cells.length === 1) cells = line.split(/[;,]\s*/);
      var r = r0 + i;
      /* a header or unit row has no number in its first cell - skip it */
      if (labCellValue(cols[c0] || cols[0], cells[0]) === null && i === 0 && lines.length > 1) { r0--; return; }
      while (L.rows.length <= r) L.rows.push({ p: null, rs: null, bo: null, muo: null, z: null, mug: null });
      cells.forEach(function (cell, j) {
        var col = cols[c0 + j];
        if (col) L.rows[r][col.k] = labCellValue(col, cell);
      });
    });
    labChanged(true);
  }

  function labChanged(rebuildTable) {
    if (rebuildTable) renderLabTable();
    /* an earlier ranking stays on screen, marked stale by rankKey() */
    schedule();
  }

  /* ---------- results: fit table, notes, match charts ---------- */

  function fmtPct(v) { return v === null || v === undefined || !isFinite(v) ? '–' : v.toFixed(2) + ' %'; }

  function renderLabResults() {
    if (!$('labTable')) return;
    updateBranches();
    $('tuneOn').checked = !!lab[fluid].tune;
    var has = Tune.hasData(labForModel(), fluid);
    $('labStatus').textContent = has ? '' : 'Enter at least one laboratory value to rank or tune the correlations.';
    $('btnRank').disabled = !has || screening;

    /* fit table */
    var tbl = $('tuneTable'), notes = $('tuneNotes');
    tbl.textContent = ''; notes.textContent = '';
    var cmp = has ? Tune.compare(Model.build(Object.assign({}, baseModel.input, { pointsOnly: true, tuning: null })),
      Tune.normalize(labForModel(), fluid), fluid === 'oil' ? lab.oil.pb || baseModel.pb : undefined) : null;
    if (tuneError) notes.appendChild(notice('error', '✕', 'The regression failed: ' + tuneError));
    if (has) {
      var th = document.createElement('thead'), hr = document.createElement('tr');
      ['Property', 'Points', 'Untuned AARE', 'Tuned AARE', 'Max error, tuned'].forEach(function (h) {
        var e = document.createElement('th'); e.textContent = h; hr.appendChild(e);
      });
      th.appendChild(hr); tbl.appendChild(th);
      var tb = document.createElement('tbody');
      Tune.PROPS[fluid].forEach(function (pr) {
        var b = cmp[pr.key], a = regression ? regression.after[pr.key] : null;
        if (!b.n && !(a && a.n)) return;
        var tr = document.createElement('tr');
        [pr.label, String(a ? a.n : b.n), fmtPct(b.aare), a ? fmtPct(a.aare) : '–',
         a ? fmtPct(a.maxAre) : '–'].forEach(function (t) {
          var td = document.createElement('td'); td.textContent = t; tr.appendChild(td);
        });
        tb.appendChild(tr);
      });
      if (regression && regression.params.length) {
        var gr = document.createElement('tr');
        gr.className = 'group-row';
        var gtd = document.createElement('td'); gtd.colSpan = 5; gtd.textContent = 'Regressed multipliers';
        gr.appendChild(gtd); tb.appendChild(gr);
        regression.params.forEach(function (q) {
          var tr = document.createElement('tr');
          if (q.atBound) tr.className = 'at-bound';
          [q.label, String(q.points), '', '× ' + q.value.toFixed(4), q.atBound ? 'at search limit' : ''].forEach(function (t) {
            var td = document.createElement('td'); td.textContent = t; tr.appendChild(td);
          });
          tb.appendChild(tr);
        });
      }
      tbl.appendChild(tb);
    }
    if (regression) regression.notes.forEach(function (n) { notes.appendChild(notice('warn', '!', n)); });
    if (has && !lab[fluid].tune) {
      notes.appendChild(notice('info', 'i', 'Tuning is off: the tables and exports use the published correlations. Switch it on to apply the regressed multipliers.'));
    }

    renderLabChecks();
    renderScreen();
    renderMatchCharts(has);
  }

  function renderMatchCharts(has) {
    var host = $('labCharts');
    host.textContent = '';
    if (!has) return;
    var data = Tune.normalize(labForModel(), fluid);
    var defs = fluid === 'oil' ? [
      { col: 'rs', src: 'oil', title: 'Solution GOR', kind: 'rs', slot: 1 },
      { col: 'bo', src: 'oil', title: 'Oil formation volume factor', kind: 'bo', slot: 1 },
      { col: 'muo', src: 'oil', title: 'Oil viscosity', kind: 'mu', slot: 1 },
      { col: 'z', src: 'gas', title: 'Gas z-factor', kind: null, slot: 2 },
      { col: 'mug', src: 'gas', title: 'Gas viscosity', kind: 'mu', slot: 2 }
    ] : [
      { col: 'z', src: 'gas', title: 'Gas z-factor', kind: null, slot: 2 },
      { col: 'mug', src: 'gas', title: 'Gas viscosity', kind: 'mu', slot: 2 }
    ];
    var tuned = model !== baseModel;
    defs.forEach(function (d) {
      var pts = data.rows.filter(function (r) { return r[d.col] !== null; });
      if (!pts.length) return;
      var curve = function (m) {
        return m[d.src].map(function (r) { return { x: conv('p', r.p), y: kindConv(d.kind, r[d.col]) }; });
      };
      var series = [];
      if (tuned) series.push({ name: 'Tuned', slot: d.slot, points: curve(model) });
      series.push({ name: tuned ? 'Untuned' : 'Correlation', slot: tuned ? 7 : d.slot, dashed: tuned, points: curve(baseModel) });
      series.push({ name: 'Laboratory', slot: 8, scatter: true, points: pts.map(function (r) {
        return { x: conv('p', r.p), y: kindConv(d.kind, r[d.col]) };
      }) });
      chartInto(host, 'lab_' + d.col, {
        title: d.title, subtitle: 'Laboratory points against the ' + (tuned ? 'tuned and untuned correlations' : 'selected correlation'),
        xLabel: 'Pressure (' + label('p') + ')', yLabel: kindLabel(d.kind), xUnit: label('p'),
        series: series, marker: satMarker(), endLabels: false,
        onCursor: function (x) { setCursor(uu('p').inv(x), 'chart'); },
        fmtX: function (v) { return v.toFixed(uu('p').d); },
        fmtY: function (v) { var k = kindDigits(d.kind); return k < 0 ? v.toExponential(3) : v.toFixed(k); }
      });
    });
  }

  /* ---------- correlation ranking ---------- */

  /* The ranking depends on the fluid description and the data, not on which
     correlations are selected at the moment - it varies those itself. */
  function rankKey() {
    var i = readInputs();
    return JSON.stringify([i.fluid, i.api, i.gammaG, i.tempF, i.spec, i.rsb, i.pbMeas, i.tSepF, i.pSepPsia,
      i.gasType, i.gasKind, i.cgr, i.apiC, i.yCO2, i.yH2S, i.yN2, i.lab]);
  }

  function runRanking() {
    if (screening || !baseModel) return;
    var inp = readInputs(), fams = Tune.FAMILIES[inp.fluid], out = [], k = 0;
    var key = rankKey();
    screening = true;
    $('btnRank').disabled = true;
    var step = function () {
      if (k >= fams.length) {
        screening = false;
        screenResult = out; screenKey = key;
        $('rankStatus').textContent = '';
        renderLabResults();
        return;
      }
      $('rankStatus').textContent = 'Ranking ' + fams[k].label.toLowerCase() + '…';
      try {
        var r = Tune.screenFamily(inp, inp.lab, fams[k]);
        if (r) out.push(r);
      } catch (e) { /* a family that cannot be evaluated is left out */ }
      k++;
      setTimeout(step, 0);   /* let the page repaint between families */
    };
    setTimeout(step, 0);
  }

  /* Which curves the ranking charts draw: the published correlations or
     each one after its own tuning. */
  var rankCurveMode = 'raw';

  /* Chart of one family: every candidate on a common pressure grid (so the
     tooltip compares them at the same pressure) and the laboratory points.
     Curves are cached on the family, per mode, in field units. */
  var RANK_PLOT = {
    pb: { col: 'rs', kind: 'rs', title: 'Solution GOR' },
    bo: { col: 'bo', kind: 'bo', title: 'Oil formation volume factor' },
    co: { col: 'bo', kind: 'bo', title: 'Oil formation volume factor' },
    muod: { col: 'muo', kind: 'mu', title: 'Oil viscosity' },
    muob: { col: 'muo', kind: 'mu', title: 'Oil viscosity' },
    muou: { col: 'muo', kind: 'mu', title: 'Oil viscosity' },
    z: { col: 'z', kind: null, title: 'Gas z-factor' },
    pcrit: { col: 'z', kind: null, title: 'Gas z-factor' },
    mug: { col: 'mug', kind: 'mu', title: 'Gas viscosity' }
  };

  function familyCurves(fam, inp, data) {
    fam.curves = fam.curves || {};
    if (fam.curves[rankCurveMode]) return fam.curves[rankCurveMode];
    var plot = RANK_PLOT[fam.corr], part = plot.col === 'z' || plot.col === 'mug' ? 'gas' : 'oil';
    var lo = inp.pMin, hi = inp.pMax;
    data.rows.forEach(function (r) { lo = Math.min(lo, r.p); hi = Math.max(hi, r.p); });
    if (data.pb) hi = Math.max(hi, data.pb);
    var grid = [], n = 60, i;
    for (i = 0; i <= n; i++) grid.push(lo + (hi - lo) * i / n);
    var out = {};
    fam.rows.forEach(function (r) {
      var ci = JSON.parse(JSON.stringify(inp));
      ci.corr[fam.corr] = r.corr;
      ci.tuning = rankCurveMode === 'tuned' ? r.tuning : null;
      ci.pointsOnly = true;
      try {
        var m = Model.build(ci);
        out[r.corr] = grid.map(function (p) { return { p: p, v: m.at(p, part)[plot.col] }; })
          .filter(function (q) { return isFinite(q.v); });
      } catch (e) { out[r.corr] = []; }
    });
    fam.curves[rankCurveMode] = out;
    return out;
  }

  function familyChart(host, fam, sel, inp) {
    var plot = RANK_PLOT[fam.corr];
    var data = Tune.normalize(inp.lab, inp.fluid);
    var curves = familyCurves(fam, inp, data);
    var labPts = data.rows.filter(function (r) { return r[plot.col] !== null; })
      .map(function (r) { return { p: r.p, v: r[plot.col] }; });
    /* the scalar measurements belong on the chart of the family they tune */
    if (fam.corr === 'pb' && data.pb && inp.spec !== 'pb' && inp.rsb > 0) labPts.push({ p: data.pb, v: inp.rsb });
    if (fam.corr === 'muod' && data.muod) labPts.push({ p: 14.696, v: data.muod });
    labPts.sort(function (a, b) { return a.p - b.p; });

    /* the selected correlation first (it drives the tooltip), drawn bold */
    var order = fam.rows.map(function (r) { return r.corr; }).sort(function (a, b) {
      return (b === sel) - (a === sel);
    });
    var series = order.map(function (c) {
      var k = fam.rows.map(function (r) { return r.corr; }).indexOf(c);
      var tags = [];
      if (c === fam.best) tags.push('best');
      if (c === sel) tags.push('selected');
      return {
        name: (CORR_NAMES[c] || c) + (tags.length ? ' (' + tags.join(', ') + ')' : ''),
        slot: (k % 7) + 1, bold: c === sel, muted: c !== sel,
        points: curves[c].map(function (q) { return { x: conv('p', q.p), y: kindConv(plot.kind, q.v) }; })
      };
    }).filter(function (s) { return s.points.length; });
    series.push({ name: 'Laboratory', slot: 8, scatter: true, points: labPts.map(function (q) {
      return { x: conv('p', q.p), y: kindConv(plot.kind, q.v) };
    }) });
    chartInto(host, 'rank_' + fam.corr, {
      title: plot.title,
      subtitle: (rankCurveMode === 'tuned' ? 'Each correlation after its own tuning' : 'Published correlations, untuned') +
        ', against the laboratory points',
      xLabel: 'Pressure (' + label('p') + ')', yLabel: kindLabel(plot.kind), xUnit: label('p'),
      series: series, endLabels: false,
      onCursor: function (x) { setCursor(uu('p').inv(x), 'chart'); },
      fmtX: function (v) { return v.toFixed(uu('p').d); },
      fmtY: function (v) { var d = kindDigits(plot.kind); return d < 0 ? v.toExponential(3) : v.toFixed(d); }
    });
  }

  function renderScreen() {
    var host = $('rankResults'), useBtn = $('btnUseBest');
    host.textContent = '';
    var fresh = screenResult && screenKey === rankKey();
    useBtn.hidden = !fresh;
    $('rankCurves').hidden = !screenResult;
    $('rankCurvesRaw').setAttribute('aria-pressed', String(rankCurveMode === 'raw'));
    $('rankCurvesTuned').setAttribute('aria-pressed', String(rankCurveMode === 'tuned'));
    if (!screenResult) { $('rankHint').textContent = ''; return; }
    $('rankHint').textContent = fresh ? ''
      : 'The fluid inputs or the laboratory data have changed since this ranking - rank again before using it.';
    var inp = readInputs(), changes = 0;
    screenResult.forEach(function (fam) {
      var sel = inp.corr[fam.corr];
      if (fam.best && fam.best !== sel) changes++;
      var nPts = fam.rows.reduce(function (a, r) { return r.corr === (fam.best || sel) ? r.n : a; },
        fam.rows[0] ? fam.rows[0].n : 0);

      var block = document.createElement('div');
      block.className = 'rank-family';
      var head = document.createElement('h3');
      head.textContent = fam.label + ' (' + nPts + ' point' + (nPts === 1 ? '' : 's') + ')';
      block.appendChild(head);

      /* with one or two points every candidate can be tuned to fit exactly;
         say so, since the ranking then rests on the size of the adjustment */
      var tuned = fam.rows.filter(function (r) { return r.aareTuned !== null; });
      if (tuned.length > 1 && tuned.every(function (r) { return r.aareTuned < 0.1; })) {
        var why = document.createElement('p');
        why.className = 'hint';
        why.textContent = 'Every correlation can be tuned to fit ' + (nPts === 1 ? 'this point' : 'these points') +
          ' exactly, so the ranking goes to the one needing the smallest adjustment (multiplier closest to 1). ' +
          'More laboratory points would separate them.';
        block.appendChild(why);
      }

      var body = document.createElement('div');
      body.className = 'rank-body';
      var wrap = document.createElement('div');
      wrap.className = 'table-wrap';
      var tbl = document.createElement('table');
      var th = document.createElement('thead'), hr = document.createElement('tr');
      ['Use', 'Correlation', 'Untuned AARE', 'Tuned AARE', 'Multiplier'].forEach(function (h) {
        var e = document.createElement('th'); e.textContent = h; hr.appendChild(e);
      });
      th.appendChild(hr); tbl.appendChild(th);
      var tb = document.createElement('tbody');
      fam.rows.forEach(function (r) {
        var tr = document.createElement('tr');
        if (r.corr === sel) tr.className = 'is-selected';
        var tdR = document.createElement('td');
        var rb = document.createElement('input');
        rb.type = 'radio'; rb.name = 'rank-' + fam.corr; rb.value = r.corr;
        rb.checked = r.corr === sel;
        rb.dataset.family = fam.corr;
        rb.id = 'rank-' + fam.corr + '-' + r.corr;
        rb.setAttribute('aria-label', 'Use ' + (CORR_NAMES[r.corr] || r.corr) + ' for ' + fam.label.toLowerCase());
        tdR.appendChild(rb); tr.appendChild(tdR);
        var tdN = document.createElement('td');
        var lb = document.createElement('label');
        lb.htmlFor = rb.id;
        lb.textContent = CORR_NAMES[r.corr] || r.corr;
        tdN.appendChild(lb);
        if (r.corr === fam.best) {
          var badge = document.createElement('span');
          badge.className = 'best-badge'; badge.textContent = 'best fit';
          tdN.appendChild(badge);
        }
        tr.appendChild(tdN);
        [fmtPct(r.aareRaw), fmtPct(r.aareTuned), r.mult ? '× ' + r.mult.toFixed(3) : '–'].forEach(function (t) {
          var td = document.createElement('td'); td.textContent = t; tr.appendChild(td);
        });
        tb.appendChild(tr);
      });
      tbl.appendChild(tb);
      wrap.appendChild(tbl);
      body.appendChild(wrap);
      var chartHost = document.createElement('div');
      body.appendChild(chartHost);
      block.appendChild(body);
      host.appendChild(block);
      familyChart(chartHost, fam, sel, inp);
    });
    useBtn.disabled = !changes;
    useBtn.textContent = changes ? 'Use the best-fitting correlations (' + changes + ' change' + (changes === 1 ? '' : 's') + ')'
      : 'The best-fitting correlations are selected';
  }

  /* A choice in the ranking goes straight to the sidebar select, so the
     tuning step - and the tables and exports - use it. */
  function chooseCorrelation(family, name) {
    if (!CORR_SELECT[family]) return;
    $(CORR_SELECT[family]).value = name;
    $('preset').value = '';
    recompute();
  }

  function setRankCurves(mode) {
    if (mode === rankCurveMode) return;
    rankCurveMode = mode;
    renderScreen();
  }

  function useBest() {
    if (!screenResult) return;
    screenResult.forEach(function (fam) {
      if (fam.best && CORR_SELECT[fam.corr]) $(CORR_SELECT[fam.corr]).value = fam.best;
    });
    $('preset').value = '';
    recompute();
  }

  function initLab() {
    renderLabTable();
    setInput('labPb', lab.oil.pb);
    setInput('labMuod', lab.oil.muod);
    var tbl = $('labTable');
    tbl.addEventListener('input', function (ev) {
      var t = ev.target;
      if (t.dataset.row === undefined) return;
      var col = LAB_COLS[fluid][+t.dataset.col];
      lab[fluid].rows[+t.dataset.row][col.k] = labCellValue(col, t.value);
      labChanged(false);
    });
    tbl.addEventListener('paste', function (ev) {
      var t = ev.target, text = (ev.clipboardData || window.clipboardData).getData('text');
      if (t.dataset.row === undefined || !/[\t\n]/.test(text.trim())) return;
      ev.preventDefault();
      pasteBlock(+t.dataset.row, +t.dataset.col, text);
    });
    tbl.addEventListener('click', function (ev) {
      var b = ev.target.closest('.lab-del');
      if (!b) return;
      lab[fluid].rows.splice(+b.dataset.row, 1);
      labChanged(true);
    });
    ['labPb', 'labMuod'].forEach(function (id) {
      $(id).addEventListener('input', function () {
        lab.oil[id === 'labPb' ? 'pb' : 'muod'] = toField(id);
        labChanged(false);
      });
    });
    writeLabSampling();
    [['labPRes', 'pRes'], ['labPwf', 'pwf'], ['labGor', 'gor']].forEach(function (pr) {
      $(pr[0]).addEventListener('input', function () {
        lab.oil.sampling[pr[1]] = toField(pr[0]);
        labChanged(false);
      });
    });
    $('labType').addEventListener('change', function () {
      lab.oil.sampling.type = $('labType').value;
      $('rowLabPwf').hidden = lab.oil.sampling.type !== 'bhs';
      labChanged(false);
    });
    $('btnAddRow').addEventListener('click', function () {
      lab[fluid].rows.push({ p: null, rs: null, bo: null, muo: null, z: null, mug: null });
      renderLabTable();
      var cells = $('labTable').querySelectorAll('tbody tr:last-child input');
      if (cells.length) cells[0].focus();
    });
    $('btnClearLab').addEventListener('click', function () {
      var keep = lab[fluid].tune;
      lab[fluid] = emptyLab(); lab[fluid].tune = keep;
      if (fluid === 'oil') { setInput('labPb', null); setInput('labMuod', null); writeLabSampling(); }
      labChanged(true);
    });
    $('tuneOn').addEventListener('change', function (ev) {
      lab[fluid].tune = ev.target.checked;
      recompute();
    });
    $('btnRank').addEventListener('click', runRanking);
    $('btnUseBest').addEventListener('click', useBest);
    $('rankResults').addEventListener('change', function (ev) {
      if (ev.target.type === 'radio' && ev.target.dataset.family) chooseCorrelation(ev.target.dataset.family, ev.target.value);
    });
    $('rankCurvesRaw').addEventListener('click', function () { setRankCurves('raw'); });
    $('rankCurvesTuned').addEventListener('click', function () { setRankCurves('tuned'); });
  }

  /* ---------------- export ---------------- */
  var Report = window.PVTReport;

  /* The PDF report's options: what the report panel of the Export tab shows,
     plus the project name from the case inputs for the cover. */
  /* full: compute the recovery estimate (the PDF); the outline preview,
     redrawn on every keystroke, reuses the last one or just names it */
  function reportOpts(full) {
    return {
      units: $('pdfUnits').value, title: $('pdfTitle').value, preparedBy: $('pdfAuthor').value,
      project: $('projectName').value,
      plots: $('pdfPlots').checked, calcs: $('pdfCalcs').checked, method: $('pdfMethod').checked,
      recovery: $('pdfRecovery').checked && Rec && model ? (full ? recoveryFor(model) : recFresh(model)) : null,
      recoveryOn: $('pdfRecovery').checked,
      samples: $('pdfSamples').checked && full ? cmpForReport() : null,
      samplesOn: $('pdfSamples').checked && effectiveMode() !== 'none' && fluidReports().length > 0
    };
  }
  function saveReportOpts() {
    var o = reportOpts();
    try {
      localStorage.setItem('pvt.report', JSON.stringify({ title: o.title, preparedBy: o.preparedBy,
        units: o.units, plots: o.plots, calcs: o.calcs, method: o.method, recovery: o.recoveryOn, samples: $('pdfSamples').checked }));
    } catch (e) { /* ignore */ }
  }
  function restoreReportOpts() {
    var o = null;
    try { o = JSON.parse(localStorage.getItem('pvt.report')); } catch (e) { o = null; }
    if (!o) return;
    $('pdfTitle').value = o.title || '';
    $('pdfAuthor').value = o.preparedBy || '';
    if (o.units === 'field' || o.units === 'metric') $('pdfUnits').value = o.units;
    $('pdfPlots').checked = o.plots !== false;
    $('pdfCalcs').checked = o.calcs !== false;
    $('pdfMethod').checked = o.method !== false;
    $('pdfRecovery').checked = o.recovery !== false;
    $('pdfSamples').checked = o.samples !== false;
  }

  /* The report panel's "Report contents" preview. */
  function renderReportOutline() {
    if (!model) return;
    $('pdfOutline').textContent = Report.outline(model, reportOpts());
  }

  /* Simulator decks / CSV / JSON preview, and the report contents. */
  function renderExport() {
    if (!model) return;
    renderReportOutline();
    var text = Exp.generate(model, $('fmtSel').value, $('fmtUnits').value);
    var lines = text.split('\n');
    $('exportPreview').textContent = lines.length > 900
      ? lines.slice(0, 900).join('\n') + '\n... (' + (lines.length - 900) + ' more lines in the downloaded file)'
      : text;
  }

  /* Inside a claude.ai artifact page the sandbox blocks plain download
     links, so the file goes through the viewer's `downloads` capability
     (which only accepts common extensions: .INC / .dat get a .txt suffix).
     Opened as a local file or on GitHub Pages, a normal link is used. */
  var downloadsApi = null;
  if (window.claude && typeof window.claude.use === 'function') {
    window.claude.use('downloads').then(function (d) { downloadsApi = d; }, function () { downloadsApi = null; });
  }

  function downloadReport() {
    var bytes, opts = reportOpts(true);
    try { bytes = Report.build(model, opts); } catch (e) {
      $('pdfStatus').textContent = 'The report could not be built: ' + e.message;
      return;
    }
    saveBinary(Report.filename(model, opts), bytes, 'application/pdf', function (saved, msg) {
      $('pdfStatus').textContent = saved ? 'Saved ' + saved + '.' : msg;
    });
  }

  /* Hand a binary file (the PDF report) to the viewer; same contract as saveFile. */
  function saveBinary(name, bytes, mime, done) {
    var blob = new Blob([bytes], { type: mime });
    function viaLink() {
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 0);
      done(name);
    }
    if (downloadsApi) {
      downloadsApi.save({ filename: name, data: blob }).then(function () { done(name); }, function (e) {
        if (e && e.code === 'declined') done(null, 'Download cancelled.');
        else viaLink();
      });
      return;
    }
    viaLink();
  }

  function download() {
    var fmtName = $('fmtSel').value, u = $('fmtUnits').value;
    var name = Exp.filename(fmtName, u);
    saveFile(name, Exp.generate(model, fmtName, u), function (saved, msg) {
      $('copyStatus').textContent = saved ? 'Saved ' + saved + (/\.txt$/.test(saved) && fmtName !== 'csv' && fmtName !== 'json'
        ? ' - remove the .txt suffix before loading it into the simulator.' : '.')
        : msg + (msg === 'Download cancelled.' ? '' : ' Use Copy to clipboard instead.');
    });
  }

  /* Hand a text file to the viewer. done(savedName) on success, or
     done(null, message) when it was cancelled or cannot be saved here. */
  function saveFile(name, text, done) {
    if (downloadsApi) {
      if (!/\.(csv|json|txt)$/i.test(name)) name += '.txt';
      downloadsApi.save({ filename: name, data: text }).then(function () { done(name); }, function (e) {
        var code = e && e.code;
        done(null, code === 'declined' ? 'Download cancelled.' : 'Download is not available here.');
      });
      return;
    }
    var blob = new Blob([text], { type: /\.json$/i.test(name) ? 'application/json' : 'text/plain;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 0);
    done(name);
  }

  /* ---------------- project files: save and reopen a session ---------------- */
  var Proj = window.PVTProject;

  function projectState() {
    var other = fluid === 'oil' ? 'gas' : 'oil', inputs = {};
    inputs[fluid] = { inputs: readInputs(), preset: $('preset').value };
    var back = savedByFluid[other];
    if (!back) { try { back = JSON.parse(localStorage.getItem('pvt.inputs.' + other)); } catch (e) { back = null; } }
    inputs[other] = back && back.inputs ? back : null;
    return { name: $('projectName').value, fluid: fluid, units: units, labMode: labMode,
             inputs: inputs, lab: lab, samples: samples,
             reports: { list: reports.list, pick: reports.pick, envSource: envSource },
             recovery: recInputs, eos: eosState };
  }

  function projectSay(text) { $('projectStatus').textContent = text; }

  function saveProject() {
    var p = Proj.pack(projectState());
    var name = Proj.filename(p.name, new Date(p.savedAt));
    saveFile(name, JSON.stringify(p, null, 1), function (saved, msg) {
      projectSay(saved ? 'Saved ' + saved + '. Open it later with Open project to carry on.' : msg);
    });
  }

  /* Opening a project puts it where the page keeps its own state and
     reloads, so it starts exactly as a returning visit would. */
  function openProjectFile(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      var p;
      try { p = Proj.unpack(String(reader.result)); }
      catch (e) { projectSay(e.message); return; }
      try {
        var cur = p.inputs[p.fluid];
        localStorage.setItem('pvt.inputs', JSON.stringify(cur.inputs));
        localStorage.setItem('pvt.preset', cur.preset || '');
        ['oil', 'gas'].forEach(function (f) {
          if (p.inputs[f]) localStorage.setItem('pvt.inputs.' + f, JSON.stringify(p.inputs[f]));
          else localStorage.removeItem('pvt.inputs.' + f);
        });
        localStorage.setItem('pvt.units', p.units);
        localStorage.setItem('pvt.labMode', p.labMode);
        localStorage.setItem('pvt.lab', JSON.stringify(p.lab && p.lab.oil && p.lab.gas ? p.lab : { oil: emptyLab(), gas: emptyLab() }));
        localStorage.setItem('pvt.samples', JSON.stringify(p.samples));
        localStorage.setItem('pvt.reports', JSON.stringify({ list: p.reports.list, pick: p.reports.pick }));
        localStorage.setItem('pvt.envSource', JSON.stringify(p.reports.envSource || { oil: null, gas: null }));
        localStorage.setItem('pvt.projectName', p.name);
        localStorage.setItem('pvt.recovery', JSON.stringify(p.recovery || { oil: {}, gas: {} }));
        if (p.eos) localStorage.setItem('pvt.eos', JSON.stringify(p.eos)); else localStorage.removeItem('pvt.eos');
      } catch (e) {
        projectSay('This browser blocks the storage the page needs to open a project.');
        return;
      }
      location.hash = '';
      location.reload();
    };
    reader.onerror = function () { projectSay('The file could not be read.'); };
    reader.readAsText(file);
  }

  function initProject() {
    try { $('projectName').value = localStorage.getItem('pvt.projectName') || ''; } catch (e) { /* ignore */ }
    $('projectName').addEventListener('input', function () {
      try { localStorage.setItem('pvt.projectName', $('projectName').value); } catch (e) { /* ignore */ }
      renderReportOutline();
    });
    $('btnSaveProject').addEventListener('click', saveProject);
    $('btnOpenProject').addEventListener('click', function () { $('projectFile').value = ''; $('projectFile').click(); });
    $('projectFile').addEventListener('change', function (ev) { openProjectFile(ev.target.files[0]); });
  }

  /* ---------------- compute + render ---------------- */
  function say(kind, text) {
    var box = $('errorBox');
    box.textContent = '';
    if (!text) { box.hidden = true; return; }
    box.hidden = false;
    box.appendChild(notice(kind, kind === 'error' ? '✕' : 'i', text));
  }

  function recompute() {
    var inp;
    try {
      inp = readInputs();
      if (inp.fluid === 'gas') {
        if (inp.gasKind !== 'dry') {
          if (!(inp.apiC > 30 && inp.apiC < 90)) throw new Error('Condensate gravity must lie between 30 and 90 API.');
          if (!(inp.cgr >= 0 && inp.cgr < 1000)) throw new Error('The condensate-gas ratio must lie between 0 and 1000 STB/MMscf.');
        }
      } else if (!(inp.api > 5 && inp.api < 70)) throw new Error('Oil gravity must lie between 5 and 70 API.');
      if (!(inp.salinityPpm >= 0 && inp.salinityPpm <= 350000)) {
        throw new Error('Brine salinity must lie between 0 and 350,000 ppm (0 - 35 wt% NaCl).');
      }
      if (!(inp.gammaG > 0.5 && inp.gammaG < 2.0)) throw new Error('Gas gravity must lie between 0.5 and 2.0 (air = 1).');
      if (!(inp.tempF > 32 && inp.tempF < 400)) throw new Error('Reservoir temperature must lie between 32 and 400 degF (0 - 204 degC).');
      if (!(inp.pMax > inp.pMin && inp.pMin > 0)) throw new Error('The maximum table pressure must exceed the minimum, and both must be positive.');
      if (inp.yCO2 + inp.yH2S + inp.yN2 >= 1) throw new Error('Non-hydrocarbon mole fractions must sum to less than 100%.');
      baseModel = Model.build(inp);
      model = baseModel;
      say(null, null);
    } catch (e) {
      say('error', e.message);
      return;
    }
    /* regress the selected correlations against the laboratory data */
    regression = null; tuneError = null; fieldTuned = null;
    var mode = effectiveMode();
    var pooled = mode === 'several' && samples.fieldTune ? ensurePooledFit() : null;
    if (pooled) {
      /* field-wide tuning from the PVT samples tab */
      inp.tuning = pooledPayload(pooled);
      fieldTuned = pooled;
      try { model = Model.build(inp); } catch (e) { tuneError = e.message; model = baseModel; }
      delete inp.tuning;
    } else if (mode === 'one' && inp.tune && Tune.hasData(inp.lab, inp.fluid)) {
      try {
        regression = Tune.regress(inp, inp.lab);
        inp.tuning = tuningPayload(regression);
        model = Model.build(inp);
      } catch (e) {
        regression = null; tuneError = e.message; model = baseModel;
        delete inp.tuning;
      }
    }
    renderSummary();
    renderCharts();
    renderVisuals();
    renderTable();
    renderCompare();
    renderLabResults();
    renderSamples();
    renderExport();
    renderRecovery();
    renderSampleCmp();
    persist(inp);
  }

  var timer = null;
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(recompute, 120);
  }

  /* ================================================================ *
   * PVT samples: screening several PVT reports and a field-wide fit
   * ================================================================ */

  var Smp = window.PVTSamples;

  /* Scalar fields of a sample: where they live in the sample, and their unit kind. */
  var SAMPLE_FIELDS = [
    { k: 'api', grp: 'fluid', kind: null, head: 'Oil gravity', unit: 'API' },
    { k: 'gammaG', grp: 'fluid', kind: null, head: 'Gas gravity', unit: 'air = 1' },
    { k: 'rsb', grp: 'fluid', kind: 'rs', head: 'R<sub>sb</sub>' },
    { k: 'tempF', grp: 'fluid', kind: 'T', head: 'Temperature' },
    { k: 'pb', grp: 'lab', kind: 'p', head: 'Measured P<sub>b</sub>' },
    { k: 'muod', grp: 'lab', kind: 'mu', head: 'Dead-oil viscosity' },
    { k: 'pRes', grp: 'sampling', kind: 'p', head: 'Reservoir pressure at sampling' },
    { k: 'pwf', grp: 'sampling', kind: 'p', head: 'Flowing pressure at sampling', bhsOnly: true },
    { k: 'gor', grp: 'sampling', kind: 'rs', head: 'Producing GOR at sampling' },
    { k: 'depth', grp: 'sampling', kind: 'len', head: 'Sampling depth, TVD', bhsOnly: true }
  ];
  var SAMPLE_COLS = ['p', 'rs', 'bo', 'muo', 'z', 'mug'];
  var STATUS_GLYPH = { pass: '✓', warn: '!', fail: '✕', na: '–' };
  var STATUS_WORD = { pass: 'passes', warn: 'passes with warnings', fail: 'fails', na: 'not checked' };

  /* The example field: three sound samples and three with textbook faults
     (a typo in Bo, a bottomhole sample that lost gas, a recombination at the
     wrong GOR). Bottomhole samples carry a sampling depth (ft TVD) on a
     1.6 degF/100 ft geothermal gradient. Rows are [p, Rs, Bo, muo, z, mug]
     in field units. */
  var DEMO_SAMPLES = [{"id":"s1","name":"A-1 DST 2","type":"bhs","fluid":{"api":34.2,"gammaG":0.76,"rsb":640,"tempF":186},"sampling":{"pRes":4650,"pwf":3900,"gor":655,"depth":8550},"lab":{"pb":2853,"muod":2.957,"rows":[[4850,640,1.3019,0.781,null,null],[4050,640,1.3144,0.729,null,null],[3450,640,1.3264,0.696,null,null],[2850,640,1.3402,0.663,0.8519,0.0204],[2280,489,1.2683,0.78,0.8389,0.0183],[1710,348,1.2033,0.955,0.8521,0.0161],[1140,217,1.1438,1.234,0.8893,0.0146],[570,97,1.0927,1.754,0.942,0.0133],[200,30,1.0662,2.406,0.9764,0.0129]]}},{"id":"s2","name":"A-2 MDT","type":"bhs","fluid":{"api":35,"gammaG":0.78,"rsb":705,"tempF":182},"sampling":{"pRes":4600,"pwf":3950,"gor":690,"depth":8300},"lab":{"pb":2939,"muod":2.906,"rows":[[4930,705,1.3311,0.726,null,null],[4130,705,1.347,0.677,null,null],[3530,705,1.3612,0.637,null,null],[2930,703,1.3737,0.618,0.8439,0.0213],[2350,539,1.2931,0.719,0.8286,0.0187],[1760,383,1.2185,0.887,0.8391,0.0165],[1170,237,1.1529,1.158,0.8787,0.0145],[590,107,1.0966,1.682,0.9322,0.0133],[200,32,1.0661,2.33,0.9752,0.0126]]}},{"id":"s3","name":"B-1 DST 1","type":"sep","fluid":{"api":33.6,"gammaG":0.75,"rsb":585,"tempF":190},"sampling":{"pRes":4700,"gor":600},"lab":{"pb":2754,"muod":2.967,"rows":[[4740,585,1.2763,0.825,null,null],[3940,585,1.2865,0.765,null,null],[3340,585,1.2982,0.735,null,null],[2750,585,1.3128,0.702,null,null],[2200,447,1.2507,0.828,0.853,0.0179],[1650,321,1.1909,0.994,0.8611,0.0158],[1100,197,1.1354,1.293,0.8952,0.0145],[550,88,1.0924,1.814,0.947,0.0133],[200,29,1.0696,2.419,0.9789,0.0128]]}},{"id":"s4","name":"A-3 repeat study","type":"bhs","fluid":{"api":34.6,"gammaG":0.77,"rsb":668,"tempF":184},"sampling":{"pRes":4620,"pwf":4000,"gor":660,"depth":8420},"lab":{"pb":2874,"muod":2.92,"rows":[[4880,668,1.3123,0.767,null,null],[4080,668,1.3297,0.707,null,null],[3480,668,1.3391,0.665,null,null],[2880,668,1.3549,0.633,null,null],[2300,513,1.2789,0.756,0.8357,0.0182],[1730,363,1.2808,0.91,0.8494,0.0163],[1150,224,1.1481,1.205,0.8873,0.0146],[580,102,1.0942,1.702,0.938,0.0134],[200,31,1.0655,2.369,0.9803,0.0128]]}},{"id":"s5","name":"B-2 production test","type":"bhs","fluid":{"api":33.9,"gammaG":0.76,"rsb":560,"tempF":189},"sampling":{"pRes":4680,"pwf":2650,"gor":760,"depth":8740},"lab":{"pb":2075,"muod":2.939,"rows":[[4070,543,1.2716,0.815,null,null],[3270,543,1.2856,0.749,null,null],[2670,543,1.3023,0.72,null,null],[2070,418,1.2421,0.83,0.848,0.0173],[1660,320,1.1955,0.979,0.8626,0.016],[1240,226,1.1525,1.163,0.8847,0.0148],[830,142,1.1153,1.483,0.9152,0.0139],[410,63,1.0815,1.999,0.9542,0.0132],[170,24,1.0656,2.477,0.981,0.0127]]}},{"id":"s6","name":"C-1 recombined","type":"sep","fluid":{"api":34.8,"gammaG":0.77,"rsb":910,"tempF":185},"sampling":{"pRes":4640,"gor":700},"lab":{"pb":3704,"muod":2.814,"rows":[[5710,910,1.4353,0.612,null,null],[4910,910,1.4473,0.574,null,null],[4310,910,1.4642,0.549,null,null],[3710,904,1.4769,0.516,0.8841,0.0243],[2970,693,1.3703,0.621,0.847,0.0211],[2230,493,1.2718,0.75,0.8368,0.0183],[1490,306,1.1843,1,0.8604,0.0154],[740,134,1.1081,1.503,0.9242,0.0135],[200,31,1.0669,2.293,0.9751,0.0128]]}}];

  var samples = { list: [], fieldTune: false };
  var openSample = {}, pickedSample = null;
  var sampleScreen = null, sampleScreenKey = null;
  var pooledFit = null, pooledKey = null, pooledError = null;
  var poolRank = null, poolRankKey = null, poolRanking = false;

  function newSampleId() { return 's' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36); }
  function emptySampleRow() { return { p: null, rs: null, bo: null, muo: null, z: null, mug: null }; }

  function cleanSample(o) {
    o = o || {};
    var f = o.fluid || {}, sm = o.sampling || {}, l = o.lab || {};
    return {
      id: o.id || newSampleId(), name: String(o.name || 'Sample'),
      type: o.type === 'sep' ? 'sep' : 'bhs',
      fluid: { api: finiteOrNull(f.api), gammaG: finiteOrNull(f.gammaG), rsb: finiteOrNull(f.rsb), tempF: finiteOrNull(f.tempF) },
      sampling: { pRes: finiteOrNull(sm.pRes), pwf: finiteOrNull(sm.pwf), gor: finiteOrNull(sm.gor),
                  depth: finiteOrNull(sm.depth) },
      lab: { pb: finiteOrNull(l.pb), muod: finiteOrNull(l.muod),
             rows: (l.rows || []).map(function (r) {
               if (Array.isArray(r)) r = { p: r[0], rs: r[1], bo: r[2], muo: r[3], z: r[4], mug: r[5] };
               var out = {};
               SAMPLE_COLS.forEach(function (k) { out[k] = finiteOrNull(r[k]); });
               return out;
             }) },
      include: o.include === true || o.include === false ? o.include : null
    };
  }

  /* What the screening sees: complete rows only. */
  function samplesForModel() {
    return samples.list.map(function (s) {
      var c = JSON.parse(JSON.stringify(s));
      c.lab.rows = c.lab.rows.filter(function (r) { return r.p !== null; });
      return c;
    });
  }

  /* The case settings the samples share: the selected correlations. */
  function sampleBase() {
    var inp = readInputs();
    return { corr: inp.corr, salinity: inp.salinity, pMax: inp.pMax };
  }

  function sampleField(s, f) { return s[f.grp][f.k]; }

  /* ---------- editor ---------- */

  function renderSampleList() {
    var host = $('sampleList');
    if (!host) return;
    host.textContent = '';
    if (!samples.list.length) {
      var p = document.createElement('p');
      p.className = 'hint';
      p.textContent = 'No samples yet. Add one per PVT report, add the Lab data table, or load the example field to see the screening at work.';
      host.appendChild(p);
      return;
    }
    samples.list.forEach(function (s, i) { host.appendChild(sampleCard(s, i)); });
    paintSampleStatus();
  }

  function sampleCard(s, i) {
    var d = document.createElement('details');
    d.className = 'sample-card';
    d.dataset.id = s.id;
    d.open = !!openSample[s.id];
    d.addEventListener('toggle', function () { openSample[s.id] = d.open; });

    var sum = document.createElement('summary');
    var dot = document.createElement('span');
    dot.className = 'qc-dot na'; dot.dataset.statusFor = s.id; dot.textContent = STATUS_GLYPH.na;
    var nm = document.createElement('span');
    nm.className = 'sample-name'; nm.textContent = s.name;
    var meta = document.createElement('span');
    meta.className = 'sample-meta';
    meta.dataset.metaFor = s.id;
    sum.appendChild(dot); sum.appendChild(nm); sum.appendChild(meta);
    d.appendChild(sum);

    var body = document.createElement('div');
    body.className = 'sample-body';

    var top = document.createElement('div');
    top.className = 'sample-top';
    var fName = document.createElement('div');
    fName.className = 'field';
    fName.innerHTML = '<label>Name</label>';
    var inName = document.createElement('input');
    inName.type = 'text'; inName.value = s.name;
    inName.setAttribute('aria-label', 'Sample name');
    inName.addEventListener('input', function () {
      s.name = inName.value || 'Sample'; nm.textContent = s.name; samplesChanged();
    });
    fName.appendChild(inName);
    var fType = document.createElement('div');
    fType.className = 'field';
    fType.innerHTML = '<label>Sample type</label>';
    var selType = document.createElement('select');
    [['bhs', 'Bottomhole'], ['sep', 'Separator recombination']].forEach(function (o) {
      var op = document.createElement('option'); op.value = o[0]; op.textContent = o[1]; selType.appendChild(op);
    });
    selType.value = s.type;
    selType.setAttribute('aria-label', 'Sample type');
    selType.addEventListener('change', function () {
      s.type = selType.value;
      body.querySelectorAll('.bhs-only').forEach(function (e) { e.hidden = s.type !== 'bhs'; });
      samplesChanged();
    });
    fType.appendChild(selType);
    top.appendChild(fName); top.appendChild(fType);
    body.appendChild(top);

    var grid = document.createElement('div');
    grid.className = 'sample-scalars';
    SAMPLE_FIELDS.forEach(function (f) {
      var w = document.createElement('div');
      w.className = 'field' + (f.bhsOnly ? ' bhs-only' : '');
      if (f.bhsOnly) w.hidden = s.type !== 'bhs';
      var lb = document.createElement('label');
      lb.innerHTML = f.head + ' <span class="unit">' + (f.kind ? label(f.kind) : f.unit) + '</span>';
      var inp = document.createElement('input');
      inp.type = 'text'; inp.inputMode = 'decimal';
      inp.value = labCellText(f, sampleField(s, f));
      inp.placeholder = '—';
      inp.addEventListener('input', function () {
        s[f.grp][f.k] = labCellValue(f, inp.value);
        samplesChanged();
      });
      lb.htmlFor = inp.id = 'smp-' + s.id + '-' + f.k;
      w.appendChild(lb); w.appendChild(inp);
      grid.appendChild(w);
    });
    body.appendChild(grid);

    var wrap = document.createElement('div');
    wrap.className = 'table-wrap lab-wrap';
    var tbl = document.createElement('table');
    tbl.className = 'lab-table';
    wrap.appendChild(tbl);
    body.appendChild(wrap);
    renderSampleTable(tbl, s);

    var bar = document.createElement('div');
    bar.className = 'export-bar lab-actions';
    var add = document.createElement('button');
    add.type = 'button'; add.textContent = 'Add row';
    add.addEventListener('click', function () { s.lab.rows.push(emptySampleRow()); renderSampleTable(tbl, s); });
    var dup = document.createElement('button');
    dup.type = 'button'; dup.className = 'ghost'; dup.textContent = 'Duplicate sample';
    dup.addEventListener('click', function () {
      var c = cleanSample(JSON.parse(JSON.stringify(s)));
      c.id = newSampleId(); c.name = s.name + ' (copy)';
      samples.list.splice(i + 1, 0, c);
      openSample[c.id] = true;
      renderSampleList(); samplesChanged();
    });
    var del = document.createElement('button');
    del.type = 'button'; del.className = 'ghost danger'; del.textContent = 'Delete sample';
    del.addEventListener('click', function () {
      samples.list = samples.list.filter(function (x) { return x.id !== s.id; });
      if (pickedSample === s.id) pickedSample = null;
      renderSampleList(); samplesChanged();
    });
    bar.appendChild(add); bar.appendChild(dup); bar.appendChild(del);
    body.appendChild(bar);
    d.appendChild(body);
    return d;
  }

  function renderSampleTable(tbl, s) {
    var cols = LAB_COLS.oil;
    while (s.lab.rows.length < 3) s.lab.rows.push(emptySampleRow());
    tbl.textContent = '';
    var th = document.createElement('thead'), hr = document.createElement('tr');
    cols.forEach(function (c) {
      var h = document.createElement('th');
      h.textContent = c.head + (c.kind ? ' (' + label(c.kind) + ')' : '');
      hr.appendChild(h);
    });
    hr.appendChild(document.createElement('th'));
    th.appendChild(hr); tbl.appendChild(th);
    var tb = document.createElement('tbody');
    s.lab.rows.forEach(function (r, i) {
      var tr = document.createElement('tr');
      cols.forEach(function (c, j) {
        var td = document.createElement('td');
        var inp = document.createElement('input');
        inp.type = 'text'; inp.inputMode = 'decimal';
        inp.value = labCellText(c, r[c.k]);
        inp.setAttribute('aria-label', s.name + ', ' + c.head + ', row ' + (i + 1));
        inp.addEventListener('input', function () { r[c.k] = labCellValue(c, inp.value); samplesChanged(); });
        inp.addEventListener('paste', function (ev) {
          var text = (ev.clipboardData || window.clipboardData).getData('text');
          if (!/[\t\n;]/.test(text)) return;
          ev.preventDefault();
          pasteSampleBlock(s, i, j, text);
          renderSampleTable(tbl, s);
          samplesChanged();
        });
        td.appendChild(inp); tr.appendChild(td);
      });
      var tdD = document.createElement('td');
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'ghost lab-del'; b.textContent = '✕';
      b.setAttribute('aria-label', 'Delete row ' + (i + 1));
      b.addEventListener('click', function () { s.lab.rows.splice(i, 1); renderSampleTable(tbl, s); samplesChanged(); });
      tdD.appendChild(b); tr.appendChild(tdD);
      tb.appendChild(tr);
    });
    tbl.appendChild(tb);
  }

  /* Same rules as the Lab data table: header and unit rows are skipped. */
  function pasteSampleBlock(s, r0, c0, text) {
    var cols = LAB_COLS.oil;
    var lines = text.replace(/\r/g, '').split('\n').filter(function (l) { return l.trim() !== ''; });
    var r = r0;
    lines.forEach(function (line) {
      var cells = line.split('\t');
      if (cells.length === 1) cells = line.split(/[;,]\s*/);
      if (labCellValue(cols[c0] || cols[0], cells[0]) === null) return;
      while (s.lab.rows.length <= r) s.lab.rows.push(emptySampleRow());
      cells.forEach(function (cell, j) {
        var col = cols[c0 + j];
        if (col) s.lab.rows[r][col.k] = labCellValue(col, cell);
      });
      r++;
    });
  }

  var sampleTimer = null;
  function samplesChanged() {
    persistSamples();
    clearTimeout(sampleTimer);
    sampleTimer = setTimeout(function () {
      if (samples.fieldTune) recompute(); else renderSamples();
    }, 250);
  }

  function persistSamples() {
    try { localStorage.setItem('pvt.samples', JSON.stringify(samples)); } catch (e) { /* ignore */ }
  }
  function restoreSamples() {
    try {
      var o = JSON.parse(localStorage.getItem('pvt.samples'));
      if (o && Array.isArray(o.list)) {
        samples.list = o.list.map(cleanSample);
        samples.fieldTune = !!o.fieldTune;
      }
    } catch (e) { /* ignore */ }
  }

  /* ---------- screening and the pooled fit (cached) ---------- */

  function screenKeyNow() { return JSON.stringify([samplesForModel(), sampleBase().corr]); }

  function ensureSampleScreen() {
    var key = screenKeyNow();
    if (key === sampleScreenKey) return sampleScreen;
    sampleScreenKey = key;
    sampleScreen = samples.list.length ? Smp.screenSamples(sampleBase(), samplesForModel()) : null;
    return sampleScreen;
  }

  function acceptedSamples() {
    var scr = ensureSampleScreen();
    if (!scr) return [];
    var list = samplesForModel();
    return list.filter(function (s, i) { return scr[i].included; });
  }

  function ensurePooledFit() {
    var acc = acceptedSamples();
    var key = JSON.stringify([acc, sampleBase().corr]);
    if (key === pooledKey) return pooledFit;
    pooledKey = key; pooledFit = null; pooledError = null;
    if (!acc.length) return null;
    try { pooledFit = Smp.regressPooled(sampleBase(), acc); }
    catch (e) { pooledError = e.message; }
    return pooledFit;
  }

  /* The model's tuning block: multipliers, the pooled fit for the deck
     header, and where they came from. */
  function pooledPayload(fit) {
    var out = {}, k;
    for (k in fit.tuning) out[k] = fit.tuning[k];
    out.fit = fit.props.filter(function (p) { return p.n; }).map(function (p) {
      return { label: p.label, n: p.n, before: p.before, after: p.after };
    });
    out.source = 'field-wide fit to ' + fit.perSample.length + ' screened PVT sample' +
      (fit.perSample.length === 1 ? '' : 's') + ' (' + fit.perSample.map(function (s) { return s.name; }).join(', ') + ')';
    return out;
  }

  /* ---------- rendering ---------- */

  function renderSamples() {
    if (!$('screenTable') || effectiveMode() !== 'several') return;
    var scr = ensureSampleScreen();
    paintSampleStatus();
    renderScreenTable(scr);
    renderScreenDetail(scr);
    renderScreenCharts(scr);
    renderPooled();
    renderCaseSampleSelect();
    $('fieldTuneOn').checked = samples.fieldTune;
  }

  function paintSampleStatus() {
    var scr = sampleScreen;
    samples.list.forEach(function (s, i) {
      var dot = document.querySelector('[data-status-for="' + s.id + '"]');
      var meta = document.querySelector('[data-meta-for="' + s.id + '"]');
      var r = scr && scr[i] && scr[i].id === s.id ? scr[i] : null;
      if (dot) { dot.className = 'qc-dot ' + (r ? r.status : 'na'); dot.textContent = STATUS_GLYPH[r ? r.status : 'na']; }
      if (meta) {
        var n = s.lab.rows.filter(function (x) { return x.p !== null; }).length;
        meta.textContent = (s.type === 'sep' ? 'Recombined' : 'Bottomhole') + ', ' + n + ' row' + (n === 1 ? '' : 's') +
          (r ? ' — ' + (r.included ? 'used in the fit' : 'left out') : '');
      }
    });
  }

  function renderScreenTable(scr) {
    var tbl = $('screenTable'), sumHost = $('screenSummary');
    tbl.textContent = ''; sumHost.textContent = '';
    if (!scr) return;
    var nIn = scr.filter(function (r) { return r.included; }).length;
    var nFail = scr.filter(function (r) { return r.status === 'fail'; }).length;
    sumHost.appendChild(notice(nIn ? (nFail ? 'warn' : 'ok') : 'error', nIn ? (nFail ? '!' : '✓') : '✕',
      nIn + ' of ' + scr.length + ' sample' + (scr.length === 1 ? '' : 's') + ' used in the fit' +
      (nFail ? '; ' + nFail + ' fail' + (nFail === 1 ? 's' : '') + ' the screening' : '') + '.' +
      (scr.length < 3 ? ' The checks against the other samples need three or more.' : '')));

    var checks = Smp.CHECKS;
    var th = document.createElement('thead'), hr = document.createElement('tr');
    ['Use', 'Sample', 'Pb meas.', 'Pb corr.'].concat(checks.map(function (c) { return c.short; })).forEach(function (h, k) {
      var e = document.createElement('th');
      e.textContent = h;
      if (k === 2 || k === 3) e.textContent += ' (' + label('p') + ')';
      if (k >= 4) e.title = checks[k - 4].label;
      hr.appendChild(e);
    });
    th.appendChild(hr); tbl.appendChild(th);
    var tb = document.createElement('tbody');
    scr.forEach(function (r, i) {
      var s = samples.list[i];
      var tr = document.createElement('tr');
      if (r.id === pickedSample) tr.className = 'is-selected';
      if (!r.included) tr.classList.add('is-out');
      var tdU = document.createElement('td');
      var cb = document.createElement('input');
      cb.type = 'checkbox'; cb.checked = r.included;
      cb.setAttribute('aria-label', 'Use ' + r.name + ' in the fit');
      cb.addEventListener('change', function () {
        s.include = cb.checked === r.auto ? null : cb.checked;
        samplesChanged();
      });
      tdU.appendChild(cb);
      if (r.overridden) {
        var ov = document.createElement('button');
        ov.type = 'button'; ov.className = 'ghost override';
        ov.textContent = 'your call';
        ov.title = 'Overrides the screening - select to follow the screening again';
        ov.addEventListener('click', function () { s.include = null; samplesChanged(); });
        tdU.appendChild(ov);
      }
      tr.appendChild(tdU);
      var tdN = document.createElement('td');
      var nb = document.createElement('button');
      nb.type = 'button'; nb.className = 'link'; nb.textContent = r.name;
      nb.addEventListener('click', function () { pickedSample = r.id; renderSamples(); });
      tdN.appendChild(nb); tr.appendChild(tdN);
      [r.pbMeas, r.pbCalc].forEach(function (v) {
        var td = document.createElement('td'); td.textContent = v ? fmt('p', v) : '–'; tr.appendChild(td);
      });
      checks.forEach(function (c) {
        var q = r.checks.filter(function (x) { return x.key === c.key; })[0];
        var st = q ? q.status : 'na';
        var td = document.createElement('td');
        var sp = document.createElement('span');
        sp.className = 'qc-dot ' + st; sp.textContent = STATUS_GLYPH[st];
        sp.title = c.label + ': ' + (q ? q.detail : 'not checked');
        td.appendChild(sp); tr.appendChild(td);
      });
      tb.appendChild(tr);
    });
    tbl.appendChild(tb);
  }

  function renderScreenDetail(scr) {
    var host = $('screenDetail');
    host.textContent = '';
    if (!scr) return;
    var r = scr.filter(function (x) { return x.id === pickedSample; })[0];
    if (!r) {
      /* nothing picked: open on the first sample that needs attention */
      r = scr.filter(function (x) { return x.status === 'fail'; })[0] || scr.filter(function (x) { return x.status === 'warn'; })[0];
      if (!r) return;
    }
    var h = document.createElement('h3');
    h.className = 'screen-detail-head';
    h.textContent = r.name + ' ' + STATUS_WORD[r.status] + (r.included ? ' — used in the fit' : ' — left out of the fit');
    host.appendChild(h);
    renderCheckList(host, r.checks);
  }

  /* Problems in full, passes and unchecked items as a compact list. */
  function renderCheckList(host, checks) {
    checks.filter(function (c) { return c.status === 'fail' || c.status === 'warn'; })
      .sort(function (a, b) { return (a.status === 'fail' ? 0 : 1) - (b.status === 'fail' ? 0 : 1); })
      .forEach(function (c) {
        var n = notice(c.status === 'fail' ? 'error' : 'warn', STATUS_GLYPH[c.status], '');
        var b = document.createElement('strong'); b.textContent = c.label + '. ';
        n.lastChild.appendChild(b); n.lastChild.appendChild(document.createTextNode(c.detail));
        host.appendChild(n);
      });
    var rest = checks.filter(function (c) { return c.status === 'pass' || c.status === 'na'; });
    if (!rest.length) return;
    var ul = document.createElement('ul');
    ul.className = 'check-list';
    rest.forEach(function (c) {
      var li = document.createElement('li');
      var dot = document.createElement('span');
      dot.className = 'qc-dot ' + c.status; dot.textContent = STATUS_GLYPH[c.status];
      var b = document.createElement('strong'); b.textContent = c.label + '. ';
      li.appendChild(dot); li.appendChild(b); li.appendChild(document.createTextNode(c.detail));
      ul.appendChild(li);
    });
    host.appendChild(ul);
  }

  /* Measured against correlated Pb: the field trend is the accepted
     samples' median bias; a sample off the trend stands out at a glance. */
  function renderScreenCharts(scr) {
    var host = $('screenCharts');
    host.textContent = '';
    if (!scr) return;
    var pts = scr.filter(function (r) { return r.pbMeas && r.pbCalc; });
    if (!pts.length) return;
    var acc = pts.filter(function (r) { return r.included; }), out = pts.filter(function (r) { return !r.included; });
    var lo = Infinity, hi = 0;
    pts.forEach(function (r) { lo = Math.min(lo, r.pbCalc, r.pbMeas); hi = Math.max(hi, r.pbCalc, r.pbMeas); });
    lo *= 0.85; hi *= 1.1;
    var line = function (k) { return [{ x: conv('p', lo), y: conv('p', lo * k) }, { x: conv('p', hi), y: conv('p', hi * k) }]; };
    var series = [{ name: 'Measured = correlation', slot: 7, dashed: true, points: line(1) }];
    if (acc.length) {
      var logs = acc.map(function (r) { return Math.log(r.pbMeas / r.pbCalc); }).sort(function (a, b) { return a - b; });
      var med = logs.length % 2 ? logs[(logs.length - 1) / 2] : 0.5 * (logs[logs.length / 2 - 1] + logs[logs.length / 2]);
      series.push({ name: 'Field trend (' + (med >= 0 ? '+' : '') + (100 * (Math.exp(med) - 1)).toFixed(1) + ' %)', slot: 1, points: line(Math.exp(med)) });
    }
    var dots = function (list) { return list.map(function (r) { return { x: conv('p', r.pbCalc), y: conv('p', r.pbMeas) }; }); };
    if (acc.length) series.push({ name: 'Used in the fit', slot: 1, scatter: true, points: dots(acc) });
    if (out.length) series.push({ name: 'Left out', slot: 5, scatter: true, points: dots(out) });
    chartInto(host, 'smp_pb', {
      title: 'Measured against correlated bubble point',
      subtitle: 'Correlation: ' + (CORR_NAMES[sampleBase().corr.pb] || sampleBase().corr.pb) + ', untuned, at each sample\'s Rsb',
      xLabel: 'Pb from the correlation (' + label('p') + ')', yLabel: 'Measured Pb (' + label('p') + ')', xUnit: label('p'),
      series: series, endLabels: false,
      fmtX: function (v) { return v.toFixed(uu('p').d); }, fmtY: function (v) { return v.toFixed(uu('p').d); }
    });
  }

  function renderPooled() {
    var fit = ensurePooledFit();
    var notes = $('poolNotes'), tbl = $('poolTable'), tbl2 = $('poolSampleTable'), charts2 = $('poolCharts');
    notes.textContent = ''; tbl.textContent = ''; tbl2.textContent = ''; charts2.textContent = '';
    var acc = acceptedSamples();
    $('btnPoolRank').disabled = !acc.length || poolRanking;
    renderPoolRank();
    if (pooledError) notes.appendChild(notice('error', '✕', 'The field-wide regression failed: ' + pooledError));
    if (!fit) {
      if (samples.list.length) notes.appendChild(notice('info', 'i', 'No sample passes the screening yet - correct the failing checks or tick Use to include a sample on your own judgement.'));
      return;
    }
    fit.notes.forEach(function (n) { notes.appendChild(notice('warn', '!', n)); });

    /* pooled fit per property */
    var th = document.createElement('thead'), hr = document.createElement('tr');
    ['Property', 'Samples', 'Points', 'Untuned AARE', 'Tuned AARE', 'Max error, tuned'].forEach(function (h) {
      var e = document.createElement('th'); e.textContent = h; hr.appendChild(e);
    });
    th.appendChild(hr); tbl.appendChild(th);
    var tb = document.createElement('tbody');
    fit.props.filter(function (p) { return p.n; }).forEach(function (p) {
      var tr = document.createElement('tr');
      [p.label, String(p.samples), String(p.n), fmtPct(p.before), fmtPct(p.after), fmtPct(p.maxAfter)].forEach(function (t) {
        var td = document.createElement('td'); td.textContent = t; tr.appendChild(td);
      });
      tb.appendChild(tr);
    });
    var sep = document.createElement('tr');
    sep.className = 'section-row';
    var st = document.createElement('td'); st.colSpan = 6; st.textContent = 'Field-wide multipliers';
    sep.appendChild(st); tb.appendChild(sep);
    fit.params.forEach(function (q) {
      var tr = document.createElement('tr');
      if (q.atBound) tr.className = 'at-bound';
      [q.label, '', String(q.points), '', '× ' + q.value.toFixed(4), q.atBound ? 'at search limit' : ''].forEach(function (t) {
        var td = document.createElement('td'); td.textContent = t; tr.appendChild(td);
      });
      tb.appendChild(tr);
    });
    tbl.appendChild(tb);

    /* tuned AARE per sample: one sample far worse than the rest is pulling
       against the others */
    var props = fit.props.filter(function (p) { return p.n; });
    var th2 = document.createElement('thead'), hr2 = document.createElement('tr');
    ['Tuned AARE by sample'].concat(props.map(function (p) { return p.label; })).forEach(function (h) {
      var e = document.createElement('th'); e.textContent = h; hr2.appendChild(e);
    });
    th2.appendChild(hr2); tbl2.appendChild(th2);
    var tb2 = document.createElement('tbody');
    fit.perSample.forEach(function (s) {
      var tr = document.createElement('tr');
      var td0 = document.createElement('td'); td0.textContent = s.name; tr.appendChild(td0);
      props.forEach(function (p) {
        var c = s.props[p.key], td = document.createElement('td');
        td.textContent = c && c.n ? fmtPct(c.after) : '–';
        if (c && c.n && p.after !== null && c.after > Math.max(3 * p.after, 2)) td.className = 'cell-flag';
        tr.appendChild(td);
      });
      tb2.appendChild(tr);
    });
    tbl2.appendChild(tb2);

    renderPoolCharts(fit);
  }

  /* Each accepted sample in its own colour: laboratory points and the
     field-tuned correlation evaluated with that sample's fluid. */
  function renderPoolCharts(fit) {
    var host = $('poolCharts');
    var defs = [
      { col: 'rs', title: 'Solution GOR', kind: 'rs' },
      { col: 'bo', title: 'Oil formation volume factor', kind: 'bo' },
      { col: 'muo', title: 'Oil viscosity', kind: 'mu' }
    ];
    defs.forEach(function (d) {
      var series = [];
      fit.items.forEach(function (it, k) {
        var slot = (k % 7) + 1;
        var pts = it.data.rows.filter(function (r) { return r[d.col] !== null; });
        if (!pts.length) return;
        var hi = pts.reduce(function (a, r) { return Math.max(a, r.p); }, 0) * 1.02;
        var m;
        try { m = Model.build(Object.assign({}, it.input, { tuning: fit.tuning, pointsOnly: true })); } catch (e) { return; }
        var grid = [];
        for (var i = 0; i <= 40; i++) grid.push(14.7 + (hi - 14.7) * i / 40);
        if (m.pb < hi) grid.push(m.pb);
        grid.sort(function (a, b) { return a - b; });
        series.push({ name: it.name, slot: slot, points: grid.map(function (p) {
          return { x: conv('p', p), y: kindConv(d.kind, m.at(p, 'oil')[d.col]) };
        }) });
        series.push({ name: it.name + ' (lab)', slot: slot, scatter: true, legend: false, points: pts.map(function (r) {
          return { x: conv('p', r.p), y: kindConv(d.kind, r[d.col]) };
        }) });
      });
      if (!series.length) return;
      chartInto(host, 'pool_' + d.col, {
        title: d.title, subtitle: 'Accepted samples against the field-tuned correlation, each at its own Rsb and temperature',
        xLabel: 'Pressure (' + label('p') + ')', yLabel: kindLabel(d.kind), xUnit: label('p'),
        series: series, endLabels: false,
        fmtX: function (v) { return v.toFixed(uu('p').d); },
        fmtY: function (v) { var k = kindDigits(d.kind); return k < 0 ? v.toExponential(3) : v.toFixed(k); }
      });
    });
  }

  /* ---------- pooled ranking ---------- */

  function runPoolRank() {
    if (poolRanking) return;
    var base = sampleBase(), acc = acceptedSamples();
    if (!acc.length) return;
    var fams = Tune.FAMILIES.oil, out = [], k = 0;
    var key = JSON.stringify([acc, readInputs().salinity]);
    poolRanking = true;
    $('btnPoolRank').disabled = true;
    var step = function () {
      if (k >= fams.length) {
        poolRank = out; poolRankKey = key; poolRanking = false;
        $('poolStatus').textContent = '';
        renderSamples();
        return;
      }
      $('poolStatus').textContent = 'Ranking ' + fams[k].label.toLowerCase() + ' (' + (k + 1) + ' of ' + fams.length + ')…';
      try {
        var r = Smp.rankFamilyPooled(base, acc, fams[k]);
        if (r) out.push(r);
      } catch (e) { /* a family that cannot be ranked is left out */ }
      k++;
      setTimeout(step, 0);
    };
    setTimeout(step, 0);
  }

  function renderPoolRank() {
    var host = $('poolRank'), btn = $('btnPoolBest');
    host.textContent = '';
    btn.hidden = true;
    if (!poolRank) return;
    var fresh = poolRankKey === JSON.stringify([acceptedSamples(), readInputs().salinity]);
    if (!fresh) {
      host.appendChild(notice('info', 'i', 'The accepted samples have changed since this ranking - rank again before using it.'));
    }
    var inp = readInputs(), changes = 0;
    var list = document.createElement('div');
    list.className = 'pool-rank';
    poolRank.forEach(function (fam) {
      var sel = inp.corr[fam.corr];
      if (fam.best && fam.best !== sel) changes++;
      var row = document.createElement('div');
      row.className = 'pool-rank-row';
      var head = document.createElement('div');
      head.className = 'pool-rank-fam';
      head.textContent = fam.label;
      var chips = document.createElement('div');
      chips.className = 'pool-rank-chips';
      fam.rows.filter(function (r) { return r.aareTuned !== null; })
        .sort(function (x, y) { return x.aareTuned - y.aareTuned; }).forEach(function (r) {
          var b = document.createElement('button');
          b.type = 'button'; b.className = 'chip' + (r.corr === sel ? ' on' : '');
          b.setAttribute('aria-pressed', String(r.corr === sel));
          b.textContent = (CORR_NAMES[r.corr] || r.corr) + ' ' + r.aareTuned.toFixed(2) + ' %';
          if (r.corr === fam.best) {
            var bb = document.createElement('span'); bb.className = 'best-badge'; bb.textContent = 'best fit';
            b.appendChild(bb);
          }
          b.title = 'Tuned AARE ' + r.aareTuned.toFixed(2) + ' % (untuned ' + fmtPct(r.aareRaw) + '), multiplier × ' +
            (r.mult ? r.mult.toFixed(3) : '–') + '. Select to use ' + (CORR_NAMES[r.corr] || r.corr) + '.';
          b.addEventListener('click', function () { chooseCorrelation(fam.corr, r.corr); });
          chips.appendChild(b);
        });
      row.appendChild(head); row.appendChild(chips);
      list.appendChild(row);
    });
    host.appendChild(list);
    btn.hidden = !fresh;
    btn.disabled = !changes;
    btn.textContent = changes ? 'Use the best-fitting correlations (' + changes + ' change' + (changes === 1 ? '' : 's') + ')'
      : 'The best-fitting correlations are selected';
  }

  function usePoolBest() {
    if (!poolRank) return;
    poolRank.forEach(function (fam) {
      if (fam.best && CORR_SELECT[fam.corr]) $(CORR_SELECT[fam.corr]).value = fam.best;
    });
    $('preset').value = '';
    recompute();
  }

  /* ---------- apply ---------- */

  function renderCaseSampleSelect() {
    var sel = $('caseSample'), cur = sel.value;
    sel.textContent = '';
    samples.list.forEach(function (s) {
      var op = document.createElement('option'); op.value = s.id; op.textContent = s.name; sel.appendChild(op);
    });
    if (samples.list.some(function (s) { return s.id === cur; })) sel.value = cur;
    $('btnLoadSample').disabled = !samples.list.length;
  }

  function loadSampleIntoCase() {
    var s = samples.list.filter(function (x) { return x.id === $('caseSample').value; })[0];
    if (!s) return;
    var f = s.fluid;
    writeInputs({ api: f.api, gammaG: f.gammaG, rsb: f.rsb, tempF: f.tempF });
    $('spec').value = 'rsb';
    $('preset').value = '';
    /* its data become the one-report table, so switching to One PVT report
       carries on with this sample */
    var keep = lab.oil.tune;
    lab.oil = cleanLab({ pb: s.lab.pb, muod: s.lab.muod, rows: s.lab.rows.filter(function (r) { return r.p !== null; }),
      sampling: { type: s.type, pRes: s.sampling.pRes, pwf: s.sampling.pwf, gor: s.sampling.gor } });
    lab.oil.tune = keep;
    setInput('labPb', lab.oil.pb); setInput('labMuod', lab.oil.muod);
    writeLabSampling();
    renderLabTable();
    applyFluidVisibility();
    recompute();
    say('info', s.name + ' is now the case: its fluid description is in the case inputs and its laboratory data in the one-report table.');
  }

  /* Switching from one report to several: the one report becomes the
     first sample, so nothing entered is lost. */
  function seedSamplesFromLab() {
    if (samples.list.length || !Tune.hasData(lab.oil, 'oil') || !baseModel || baseModel.fluid !== 'oil') return false;
    var inp = baseModel.input, L = lab.oil;
    var s = cleanSample({
      name: 'Case report', type: L.sampling ? L.sampling.type : 'bhs',
      fluid: { api: inp.api, gammaG: inp.gammaG, rsb: baseModel.rsb, tempF: inp.tempF },
      sampling: L.sampling || {},
      lab: { pb: L.pb, muod: L.muod, rows: L.rows.filter(function (r) { return r.p !== null; }) }
    });
    samples.list.push(s);
    samples.fieldTune = !!L.tune;
    openSample[s.id] = true;
    persistSamples();
    renderSampleList();
    return true;
  }

  /* ================================================================ *
   * PVT reports: raw laboratory tests, QC, corrections, finalised data
   * ================================================================ */

  var Rep = window.PVTReports, GRep = window.PVTGasReports, Mud = window.PVTMud, Rec = window.PVTRecovery, Cmp = window.PVTCompare, EM = window.PVTEosModel;
  var reports = { list: [], pick: null };
  /* the module that owns a report: oil (reports.js) or gas (gas-reports.js) */
  function repApi(rep) { return rep && rep.fluid === 'gas' && GRep ? GRep : Rep; }
  function fluidApi() { return fluid === 'gas' && GRep ? GRep : Rep; }
  /* the reports of the fluid on screen */
  function fluidReports() { return reports.list.filter(function (r) { return (r.fluid || 'oil') === fluid; }); }
  var openReport = {}, openTest = {};
  var repQcCache = {};
  var repTimer = null;

  /* Which tests a report card shows, in the order a PVT report lists them. */
  var TEST_DEFS = [
    { key: 'comp', title: 'Composition', cols: 'comp' },
    { key: 'cce', title: 'Constant composition expansion (CCE)', cols: 'cce' },
    { key: 'dl', title: 'Differential liberation (DL)', cols: 'dl' },
    { key: 'sep', title: 'Separator tests' },
    { key: 'visc', title: 'Viscosity', cols: 'visc' },
    { key: 'mud', title: 'Mud contamination (stock-tank oil by carbon number)', cols: 'mud' }
  ];
  var REP_FIELDS = [
    { k: 'tempF', kind: 'T', head: 'Reservoir temperature', get: function (r) { return r.tempF; }, set: function (r, v) { r.tempF = v; } },
    { k: 'pbReported', kind: 'p', head: 'Reported bubble point', get: function (r) { return r.pbReported; }, set: function (r, v) { r.pbReported = v; } },
    { k: 'pRes', kind: 'p', head: 'Reservoir pressure at sampling', get: function (r) { return r.sampling.pRes; }, set: function (r, v) { r.sampling.pRes = v; } },
    { k: 'pwf', kind: 'p', head: 'Flowing pressure at sampling', bhsOnly: true, get: function (r) { return r.sampling.pwf; }, set: function (r, v) { r.sampling.pwf = v; } },
    { k: 'gor', kind: 'rs', head: 'Producing GOR at sampling', get: function (r) { return r.sampling.gor; }, set: function (r, v) { r.sampling.gor = v; } },
    { k: 'depth', kind: 'len', head: 'Sampling depth, TVD', bhsOnly: true, get: function (r) { return r.sampling.depth; }, set: function (r, v) { r.sampling.depth = v; } }
  ];
  /* Gas reports: well-stream composition, recombination, CCE, viscosity. */
  var GAS_TEST_DEFS = [
    { key: 'comp', title: 'Composition', cols: 'comp' },
    { key: 'recomb', title: 'Separator and recombination' },
    { key: 'cce', title: 'Constant composition expansion (CCE)', cols: 'cce' },
    { key: 'visc', title: 'Gas viscosity', cols: 'visc' }
  ];
  var GAS_REP_FIELDS = [
    REP_FIELDS[0],
    { k: 'pRes', kind: 'p', head: 'Reservoir pressure at sampling', get: function (r) { return r.sampling.pRes; }, set: function (r, v) { r.sampling.pRes = v; } },
    { k: 'cgrF', kind: 'cgr', head: 'Producing CGR at sampling', get: function (r) { return r.sampling.cgr; }, set: function (r, v) { r.sampling.cgr = v; } },
    { k: 'depth', kind: 'len', head: 'Sampling depth, TVD', bhsOnly: true, get: function (r) { return r.sampling.depth; }, set: function (r, v) { r.sampling.depth = v; } }
  ];
  var GAS_TEST_SCALARS = {
    recomb: [
      { head: 'Separator pressure', kind: 'p', get: function (r) { return r.recomb.pSep; }, set: function (r, v) { r.recomb.pSep = v; } },
      { head: 'Separator temperature', kind: 'T', get: function (r) { return r.recomb.tSep; }, set: function (r, v) { r.recomb.tSep = v; } },
      { head: 'Separator gas gravity', unit: 'air = 1', get: function (r) { return r.recomb.gg; }, set: function (r, v) { r.recomb.gg = v; } },
      { head: 'Condensate-gas ratio (recombination)', kind: 'cgr', get: function (r) { return r.recomb.cgr; }, set: function (r, v) { r.recomb.cgr = v; } },
      { head: 'Condensate gravity', unit: 'API', get: function (r) { return r.recomb.api; }, set: function (r, v) { r.recomb.api = v; } }
    ]
  };
  var GAS_TEST_HINTS = {
    comp: 'Mole percent of the well stream, and of the separator gas and liquid it was recombined from (they drive the Hoffman equilibrium check). The well stream also places the fluid on its phase envelope.',
    recomb: 'The conditions and ratio the laboratory recombined at. CGR in STB per MMscf of separator gas; 0 for a dry gas. The separator gas gravity and condensate API become the case inputs.',
    cce: 'At reservoir temperature: gas z, relative volume V/V<sub>ref</sub> (any reference) and liquid dropout. Any liquid at reservoir temperature makes it a gas condensate.',
    visc: 'Gas viscosity at reservoir temperature, measured or as the laboratory reports it.'
  };
  var TEST_SCALARS = {
    comp: [{ head: 'C7+ molecular weight', unit: 'g/mol', get: function (r) { return r.comp.mw7; }, set: function (r, v) { r.comp.mw7 = v; } },
           { head: 'C7+ specific gravity', unit: '60/60 °F', get: function (r) { return r.comp.sg7; }, set: function (r, v) { r.comp.sg7 = v; } }],
    dl: [{ head: 'Residual oil gravity', unit: 'API at 60 °F', get: function (r) { return r.dl.apiResidual; }, set: function (r, v) { r.dl.apiResidual = v; } }],
    visc: [{ head: 'Dead-oil viscosity at T<sub>res</sub>', kind: 'mu', get: function (r) { return r.visc.muod; }, set: function (r, v) { r.visc.muod = v; } }],
    mud: [{ head: 'Filtrate specific gravity', unit: '60/60 °F (blank: 0.80)', get: function (r) { return r.mud.sgF; }, set: function (r, v) { r.mud.sgF = v; } },
          { head: 'Filtrate viscosity at T<sub>res</sub>', kind: 'mu', get: function (r) { return r.mud.muF; }, set: function (r, v) { r.mud.muF = v; } },
          { head: 'Filtrate volume factor at T<sub>res</sub>', unit: 'bbl/bbl (blank: thermal expansion)', get: function (r) { return r.mud.bF; }, set: function (r, v) { r.mud.bF = v; } },
          { head: 'Fit the clean trend from', unit: 'carbon number', get: function (r) { return r.mud.fitFrom; },
            set: function (r, v) { r.mud.fitFrom = v === null ? 8 : Math.max(6, Math.round(v)); } },
          { head: 'Filtrate range from', unit: 'carbon number (blank: automatic)', get: function (r) { return r.mud.winFrom; }, set: function (r, v) { r.mud.winFrom = v === null ? null : Math.round(v); } },
          { head: 'Filtrate range to', unit: 'carbon number', get: function (r) { return r.mud.winTo; }, set: function (r, v) { r.mud.winTo = v === null ? null : Math.round(v); } }]
  };
  var TEST_HINTS = {
    comp: 'Mole percent of the reservoir fluid, and of the separator gas and liquid when the report gives them (they drive the Hoffman equilibrium check). There is no Use column here: correct a wrong analysis rather than dropping a component.',
    cce: 'Relative volume V/Vsat at reservoir temperature; 1 at the saturation pressure. Densities above P<sub>b</sub> are optional and check the volumes.',
    dl: 'As reported: R<sub>sd</sub> in scf per barrel of residual oil, B<sub>od</sub> in barrels per barrel of residual oil, starting at P<sub>b</sub>. Gas gravity is that of the gas liberated at the stage.',
    sep: 'One block per separator test. Stage GOR in scf per stock-tank barrel; the last stage is the stock tank. The test marked "Use" supplies R<sub>sfb</sub>, B<sub>ofb</sub>, the API and the gas gravity - pick the one matching the field separators.',
    visc: 'Live-oil viscosity at reservoir temperature; gas viscosity is optional (usually calculated by the laboratory).',
    mud: 'For a sample drilled with oil-based mud: the stock-tank oil composition by carbon number in weight per cent, as the gas chromatograph reports it (C6 to C30+ or beyond), and, when the laboratory analysed it, the mud filtrate (base oil) in the next column. The filtrate shows as a hump above the straight line of a clean oil on the semi-log plot below. Skimming needs only the oil; subtraction also needs the filtrate. Untick a carbon number to leave it out of the fit. Leave the table empty for a clean sample.'
  };

  function repColumns(rep, key) { return repApi(rep).COLS[key]; }
  function testDefs(rep) { return rep && rep.fluid === 'gas' ? GAS_TEST_DEFS : TEST_DEFS; }
  function repFields(rep) { return rep && rep.fluid === 'gas' ? GAS_REP_FIELDS : REP_FIELDS; }
  function testScalars(rep, key) { return (rep && rep.fluid === 'gas' ? GAS_TEST_SCALARS : TEST_SCALARS)[key]; }
  function testHint(rep, key) { return (rep && rep.fluid === 'gas' ? GAS_TEST_HINTS : TEST_HINTS)[key]; }
  /* DL columns are per barrel of residual oil, not per stock-tank barrel */
  function repUnit(col) {
    var u = col.kind ? label(col.kind) : col.unit || '';
    return col.resid ? u.replace('/STB', '/bbl') : u;
  }
  function repCellText(col, v) {
    if (col.text) return v || '';
    return v === null || v === undefined ? '' : trim(col.kind ? conv(col.kind, v) : v, col.kind);
  }
  function repCellValue(col, str) {
    if (col.text) return String(str || '').trim().slice(0, 12);
    if (col.cn) { var m = /^\s*c?\s*(\d{1,2})/i.exec(String(str || '')); return m ? +m[1] : null; }
    return labCellValue(col, str);
  }
  function repById(id) { return reports.list.filter(function (r) { return r.id === id; })[0] || null; }
  function pickedReport() {
    var r = repById(reports.pick);
    return r && (r.fluid || 'oil') === fluid ? r : fluidReports()[0] || null;
  }

  function reportQc(rep) {
    var key = JSON.stringify(rep);
    var c = repQcCache[rep.id];
    if (c && c.key === key) return c.q;
    var q;
    try { q = repApi(rep).qcReport(rep); } catch (e) { q = { checks: [], flags: [], status: 'fail', error: e.message, final: { rows: [], notes: [e.message] } }; }
    repQcCache[rep.id] = { key: key, q: q };
    return q;
  }

  function persistReports() {
    try { localStorage.setItem('pvt.reports', JSON.stringify(reports)); } catch (e) { /* ignore */ }
  }
  function restoreReports() {
    try {
      var o = JSON.parse(localStorage.getItem('pvt.reports'));
      if (o && Array.isArray(o.list)) {
        reports.list = o.list.map(function (x) { return repApi(x).cleanReport(x); });
        reports.pick = o.pick || null;
      }
    } catch (e) { /* ignore */ }
  }

  /* Edits repaint the checks after a short pause; structural changes
     (rows added or removed, a report added) rebuild the cards. */
  function reportsChanged(rebuild) {
    persistReports();
    if (rebuild) renderReportList();
    clearTimeout(repTimer);
    repTimer = setTimeout(function () { paintReportStatus(); renderReportDetail(); }, 220);
  }

  /* ---------- the tab and its visibility ---------- */

  function applyReportsTab() {
    var tab = $('tab-reports');
    if (!tab) return;
    var hide = effectiveMode() === 'none';
    tab.hidden = hide;
    if (hide && tab.getAttribute('aria-selected') === 'true') $('tab-summary').click();
    var st = $('tab-samplecmp');
    if (st) {
      st.hidden = hide;
      if (hide && st.getAttribute('aria-selected') === 'true') $('tab-summary').click();
    }
  }

  /* ---------- report list and cards ---------- */

  /* The step texts of the tab, for the fluid on screen. */
  var REP_STEP_HINTS = {
    gas: {
      repHintTests: 'Enter each gas PVT report as it was issued &mdash; well-stream, separator gas and separator liquid compositions, the separator conditions and CGR of the recombination, the CCE at reservoir temperature and the gas viscosities &mdash; in the units the page shows. Paste a block from a spreadsheet into any cell, or import report files (download the gas template for the layout).',
      repHintCheck: 'Each report is checked for consistency: the composition and its C7+, the separator gas gravity and the Hoffman plot, the well-stream gravity against the recombination, the laboratory CGR against the producing CGR, the phase envelope of the composition (cricondentherm against reservoir temperature, separator inside or outside), liquid dropout, z against the composition, p&middot;V/z along the CCE and the viscosity against Lee-Gonzalez-Eakin.',
      repHintFinal: 'What the tuning will see: z and gas viscosity against pressure, with the separator gas gravity, CGR, condensate API, separator conditions and CO<sub>2</sub>/H<sub>2</sub>S/N<sub>2</sub> for the case inputs. Accept the report when you are satisfied with it.'
    },
    oil: {}
  };
  function applyReportStepHints() {
    Object.keys(REP_STEP_HINTS.gas).forEach(function (id) {
      var e = $(id);
      if (!e) return;
      if (!(id in REP_STEP_HINTS.oil)) REP_STEP_HINTS.oil[id] = e.innerHTML;
      e.innerHTML = REP_STEP_HINTS[fluid === 'gas' ? 'gas' : 'oil'][id];
    });
  }

  function renderReportList() {
    var host = $('reportList');
    if (!host) return;
    applyReportStepHints();
    host.textContent = '';
    var mine = fluidReports();
    if (!mine.length) {
      var p = document.createElement('p');
      p.className = 'hint';
      p.textContent = 'No ' + (fluid === 'gas' ? 'gas' : 'oil') + ' reports yet. Add one and type or paste its tests, import report files (CSV, one per report - download the template for the layout), or load the example reports.';
      host.appendChild(p);
    }
    mine.forEach(function (r) { host.appendChild(reportCard(r)); });
    paintReportStatus();
    renderReportDetail();
  }

  function reportCard(rep) {
    var d = document.createElement('details');
    d.className = 'sample-card report-card';
    d.dataset.rep = rep.id;
    if (openReport[rep.id]) d.open = true;
    d.addEventListener('toggle', function () { openReport[rep.id] = d.open; });

    var sum = document.createElement('summary');
    var dot = document.createElement('span'); dot.className = 'qc-dot na rep-dot'; dot.textContent = '–';
    var nm = document.createElement('span'); nm.className = 'sample-name'; nm.textContent = rep.name;
    var meta = document.createElement('span'); meta.className = 'sample-meta rep-meta';
    var badge = document.createElement('span'); badge.className = 'rep-final-badge'; badge.textContent = 'Ready for tuning';
    sum.appendChild(dot); sum.appendChild(nm); sum.appendChild(meta); sum.appendChild(badge);
    d.appendChild(sum);

    var body = document.createElement('div');
    body.className = 'sample-body';
    var top = document.createElement('div');
    top.className = 'sample-top';
    var fName = document.createElement('div'); fName.className = 'field';
    var lName = document.createElement('label'); lName.textContent = 'Report name';
    var inName = document.createElement('input'); inName.type = 'text'; inName.maxLength = 80; inName.value = rep.name;
    lName.htmlFor = inName.id = 'rn-' + rep.id;
    inName.addEventListener('input', function () { rep.name = inName.value || 'PVT report'; nm.textContent = rep.name; reportsChanged(); });
    fName.appendChild(lName); fName.appendChild(inName);
    var fType = document.createElement('div'); fType.className = 'field';
    var lType = document.createElement('label'); lType.textContent = 'Sample type';
    var selType = document.createElement('select');
    lType.htmlFor = selType.id = 'rt-' + rep.id;
    (rep.fluid === 'gas' ? [['sep', 'Separator recombination'], ['bhs', 'Downhole']] : [['bhs', 'Bottomhole'], ['sep', 'Separator recombination']]).forEach(function (o) {
      var op = document.createElement('option'); op.value = o[0]; op.textContent = o[1]; selType.appendChild(op);
    });
    selType.value = rep.type;
    selType.addEventListener('change', function () {
      rep.type = selType.value;
      body.querySelectorAll('.bhs-only').forEach(function (e) { e.hidden = rep.type !== 'bhs'; });
      reportsChanged();
    });
    fType.appendChild(lType); fType.appendChild(selType);
    top.appendChild(fName); top.appendChild(fType);
    body.appendChild(top);

    var sc = document.createElement('div');
    sc.className = 'sample-scalars';
    repFields(rep).forEach(function (f) {
      sc.appendChild(scalarField(rep, f.head, f.kind, f.unit, f.get, f.set, f.bhsOnly));
    });
    body.appendChild(sc);

    testDefs(rep).forEach(function (t) { body.appendChild(testBlock(rep, t)); });

    var acts = document.createElement('div');
    acts.className = 'export-bar';
    acts.style.marginTop = '10px';
    var chk = document.createElement('button');
    chk.type = 'button'; chk.textContent = 'Check this report';
    chk.addEventListener('click', function () {
      reports.pick = rep.id; persistReports(); renderReportDetail();
      var h = $('repStepCheck'); if (h && h.scrollIntoView) h.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    var dup = document.createElement('button');
    dup.type = 'button'; dup.className = 'ghost'; dup.textContent = 'Duplicate';
    dup.addEventListener('click', function () {
      var c = repApi(rep).cleanReport(JSON.parse(JSON.stringify(rep)));
      c.id = repApi(rep).emptyReport().id; c.name = rep.name + ' (copy)'; c.final = false;
      reports.list.splice(reports.list.indexOf(rep) + 1, 0, c);
      openReport[c.id] = true;
      reportsChanged(true);
    });
    var del = document.createElement('button');
    del.type = 'button'; del.className = 'ghost danger'; del.textContent = 'Remove report';
    del.addEventListener('click', function () {
      reports.list = reports.list.filter(function (x) { return x.id !== rep.id; });
      if (reports.pick === rep.id) reports.pick = null;
      reportsChanged(true);
    });
    acts.appendChild(chk); acts.appendChild(dup); acts.appendChild(del);
    body.appendChild(acts);
    d.appendChild(body);
    return d;
  }

  /* One labelled number input bound to a report value (field units inside). */
  function scalarField(rep, head, kind, unit, get, set, bhsOnly) {
    var f = document.createElement('div');
    f.className = 'field' + (bhsOnly ? ' bhs-only' : '');
    if (bhsOnly) f.hidden = rep.type !== 'bhs';
    var lb = document.createElement('label');
    lb.innerHTML = head + ' <span class="unit">' + (kind ? label(kind) : unit || '') + '</span>';
    var inp = document.createElement('input');
    inp.type = 'text'; inp.inputMode = 'decimal'; inp.placeholder = '—';
    inp.id = 'rs-' + rep.id + '-' + Math.random().toString(36).slice(2, 8);
    lb.htmlFor = inp.id;
    var v = get(rep);
    inp.value = v === null || v === undefined ? '' : trim(kind ? conv(kind, v) : v, kind);
    inp.addEventListener('input', function () { set(rep, labCellValue({ kind: kind }, inp.value)); reportsChanged(); });
    f.appendChild(lb); f.appendChild(inp);
    return f;
  }

  function testCount(rep, key) {
    if (key === 'comp') return rep.comp.rows.filter(function (q) { return q.z !== null || q.y !== null || q.x !== null; }).length;
    if (key === 'sep') return rep.sep.tests.filter(function (t) { return t.stages.some(function (s) { return s.gor !== null; }); }).length;
    if (key === 'recomb') return ['pSep', 'tSep', 'gg', 'cgr', 'api'].filter(function (k) { return rep.recomb[k] !== null; }).length;
    if (key === 'mud') return rep.mud ? rep.mud.rows.filter(function (q) { return q.n !== null && q.w !== null; }).length : 0;
    return rep[key].rows.filter(function (q) { return q.p !== null; }).length;
  }
  function testMeta(rep, key) {
    var n = testCount(rep, key);
    if (!n) return 'not entered';
    if (key === 'comp') return n + ' components';
    if (key === 'sep') return n + (n > 1 ? ' tests' : ' test');
    if (key === 'recomb') return n + ' of 5 values';
    if (key === 'mud') return n + ' carbon numbers' + (Mud && Mud.hasFiltrate(rep.mud) ? ', with filtrate' : '');
    return n + (n > 1 ? ' pressures' : ' pressure');
  }

  function testBlock(rep, t) {
    var d = document.createElement('details');
    d.className = 'test-block';
    d.dataset.test = t.key;
    var oid = rep.id + ':' + t.key;
    if (openTest[oid]) d.open = true;
    d.addEventListener('toggle', function () { openTest[oid] = d.open; });
    var s = document.createElement('summary');
    var h = document.createElement('span'); h.className = 'test-title'; h.textContent = t.title;
    var m = document.createElement('span'); m.className = 'sample-meta test-meta'; m.textContent = testMeta(rep, t.key);
    var dot = document.createElement('span'); dot.className = 'qc-dot na test-dot'; dot.textContent = '–';
    s.appendChild(dot); s.appendChild(h); s.appendChild(m);
    d.appendChild(s);
    var body = document.createElement('div');
    body.className = 'test-body';
    var hint = document.createElement('p'); hint.className = 'hint'; hint.innerHTML = testHint(rep, t.key);
    body.appendChild(hint);
    var scal = testScalars(rep, t.key) || (rep.fluid === 'gas' && t.key === 'comp' ? TEST_SCALARS.comp : null);
    if (scal) {
      var sc = document.createElement('div'); sc.className = 'sample-scalars';
      scal.forEach(function (f) { sc.appendChild(scalarField(rep, f.head, f.kind, f.unit, f.get, f.set)); });
      body.appendChild(sc);
    }
    if (t.key === 'mud') {
      var pl = document.createElement('label'); pl.className = 'switch';
      var pc = document.createElement('input'); pc.type = 'checkbox'; pc.checked = rep.mud.plus !== false;
      pc.addEventListener('change', function () { rep.mud.plus = pc.checked; reportsChanged(); });
      pl.appendChild(pc); pl.appendChild(document.createTextNode(' The last carbon number is a plus fraction (kept in the totals, not fitted)'));
      body.appendChild(pl);
    }
    if (t.key === 'sep') body.appendChild(sepEditor(rep));
    else if (t.cols) body.appendChild(gridEditor(rep, t.key, rep[t.key].rows, repColumns(rep, t.cols), { use: t.key !== 'comp', fixed: t.key === 'comp' }));
    d.appendChild(body);
    return d;
  }

  /* Separator tests: one block per test, a radio picks the one in use. */
  function sepEditor(rep) {
    var wrap = document.createElement('div');
    rep.sep.tests.forEach(function (t, i) {
      var box = document.createElement('div');
      box.className = 'sep-test';
      var head = document.createElement('div');
      head.className = 'sep-head';
      var rl = document.createElement('label'); rl.className = 'sep-use';
      var rb = document.createElement('input'); rb.type = 'radio'; rb.name = 'sepPick-' + rep.id; rb.checked = rep.sep.pick === i;
      rb.addEventListener('change', function () { if (rb.checked) { rep.sep.pick = i; reportsChanged(); } });
      rl.appendChild(rb); rl.appendChild(document.createTextNode(' Use'));
      var nmI = document.createElement('input'); nmI.type = 'text'; nmI.value = t.name; nmI.maxLength = 60;
      nmI.setAttribute('aria-label', 'Separator test name');
      nmI.addEventListener('input', function () { t.name = nmI.value || 'Test ' + (i + 1); reportsChanged(); });
      head.appendChild(rl); head.appendChild(nmI);
      if (rep.sep.tests.length > 1) {
        var rm = document.createElement('button'); rm.type = 'button'; rm.className = 'ghost danger'; rm.textContent = 'Remove test';
        rm.addEventListener('click', function () {
          rep.sep.tests.splice(i, 1);
          rep.sep.pick = Math.min(rep.sep.pick > i ? rep.sep.pick - 1 : rep.sep.pick, rep.sep.tests.length - 1);
          reportsChanged(true);
        });
        head.appendChild(rm);
      }
      box.appendChild(head);
      var sc = document.createElement('div'); sc.className = 'sample-scalars';
      sc.appendChild(scalarField(rep, 'Stock-tank oil gravity', null, 'API', function () { return t.api; }, function (r, v) { t.api = v; }));
      sc.appendChild(scalarField(rep, 'B<sub>ofb</sub>', 'bo', null, function () { return t.bofb; }, function (r, v) { t.bofb = v; }));
      box.appendChild(sc);
      box.appendChild(gridEditor(rep, 'sep', t.stages, repColumns(rep, 'stage'), { use: false, sepIndex: i, minRows: 2 }));
      wrap.appendChild(box);
    });
    var add = document.createElement('button');
    add.type = 'button'; add.textContent = 'Add separator test';
    add.addEventListener('click', function () {
      rep.sep.tests.push(Rep.emptySepTest('Test ' + (rep.sep.tests.length + 1)));
      openTest[rep.id + ':sep'] = true;
      reportsChanged(true);
    });
    wrap.appendChild(add);
    return wrap;
  }

  /* An editable table bound to an array of row objects. Paste a block from
     a spreadsheet into any cell; header and unit rows are skipped. */
  function gridEditor(rep, test, rows, cols, opts) {
    var w = document.createElement('div');
    w.className = 'table-wrap lab-wrap rep-wrap';
    var tbl = document.createElement('table');
    tbl.className = 'lab-table rep-table';
    tbl.dataset.rep = rep.id; tbl.dataset.test = test;
    if (opts.sepIndex !== undefined) tbl.dataset.sep = opts.sepIndex;
    var newRow = function () { var o = {}; cols.forEach(function (c) { o[c.k] = null; }); if (opts.use) o.use = true; return o; };
    var paint = function () {
      if (!opts.fixed) while (rows.length < (opts.minRows || 3)) rows.push(newRow());
      tbl.textContent = '';
      var th = document.createElement('thead'), hr = document.createElement('tr');
      if (opts.use) { var hu = document.createElement('th'); hu.textContent = 'Use'; hu.title = 'Untick to leave the row out of every check and the finalised data'; hr.appendChild(hu); }
      cols.forEach(function (c) {
        var h = document.createElement('th');
        var u = repUnit(c);
        h.textContent = c.head + (u ? ' (' + u + ')' : '');
        hr.appendChild(h);
      });
      ['', ''].forEach(function () { hr.appendChild(document.createElement('th')); });
      th.appendChild(hr); tbl.appendChild(th);
      var tb = document.createElement('tbody');
      rows.forEach(function (r, i) {
        var tr = document.createElement('tr');
        tr.dataset.row = i;
        if (opts.use) {
          var tu = document.createElement('td');
          var cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = r.use !== false;
          cb.setAttribute('aria-label', 'Use row ' + (i + 1));
          cb.addEventListener('change', function () { r.use = cb.checked; tr.classList.toggle('is-out', !cb.checked); reportsChanged(); });
          tu.appendChild(cb); tr.appendChild(tu);
          if (r.use === false) tr.classList.add('is-out');
        }
        cols.forEach(function (c, j) {
          var td = document.createElement('td');
          var inp = document.createElement('input');
          inp.type = 'text';
          if (!c.text) inp.inputMode = 'decimal'; else inp.className = 'rep-text';
          inp.value = repCellText(c, r[c.k]);
          inp.setAttribute('aria-label', c.head + ', row ' + (i + 1));
          inp.addEventListener('input', function () {
            r[c.k] = repCellValue(c, inp.value);
            if (c.text) r[c.k] = Rep.normComp(r[c.k]) || r[c.k];
            reportsChanged();
          });
          inp.addEventListener('paste', function (ev) {
            var text = (ev.clipboardData || window.clipboardData).getData('text');
            if (!/[\t\n]/.test(text)) return;
            ev.preventDefault();
            pasteRows(rows, cols, i, j, text, newRow, opts.fixed);
            paint(); reportsChanged(); refreshTestMeta(rep);
          });
          td.appendChild(inp); tr.appendChild(td);
        });
        var fl = document.createElement('td'); fl.className = 'rep-flag'; tr.appendChild(fl);
        var dl = document.createElement('td');
        if (!opts.fixed) {
          var b = document.createElement('button');
          b.type = 'button'; b.className = 'ghost lab-del'; b.textContent = '✕';
          b.setAttribute('aria-label', 'Delete row ' + (i + 1));
          b.addEventListener('click', function () { rows.splice(i, 1); paint(); reportsChanged(); refreshTestMeta(rep); });
          dl.appendChild(b);
        }
        tr.appendChild(dl);
        tb.appendChild(tr);
      });
      tbl.appendChild(tb);
    };
    paint();
    w.appendChild(tbl);
    var bar = document.createElement('div');
    bar.className = 'export-bar lab-actions';
    if (!opts.fixed) {
      var add = document.createElement('button');
      add.type = 'button'; add.textContent = 'Add row';
      add.addEventListener('click', function () { rows.push(newRow()); paint(); });
      bar.appendChild(add);
    }
    var clr = document.createElement('button');
    clr.type = 'button'; clr.className = 'ghost'; clr.textContent = 'Clear table';
    clr.addEventListener('click', function () {
      if (opts.fixed) rows.forEach(function (r) { cols.forEach(function (c) { if (!c.text) r[c.k] = null; }); });
      else rows.length = 0;
      paint(); reportsChanged(); refreshTestMeta(rep);
    });
    bar.appendChild(clr);
    var outer = document.createElement('div');
    outer.appendChild(w); outer.appendChild(bar);
    return outer;
  }

  function pasteRows(rows, cols, r0, c0, text, newRow, fixed) {
    var lines = text.replace(/\r/g, '').split('\n').filter(function (l) { return l.trim() !== ''; });
    var r = r0;
    lines.forEach(function (line) {
      var cells = line.split('\t');
      if (cells.length === 1) cells = line.split(/[;,]\s*/);
      var first = cols[c0] || cols[0];
      if (first.text) {
        /* composition: match the component by name, wherever it sits */
        var c = Rep.normComp(cells[0]);
        if (!c) return;
        var hit = rows.filter(function (q) { return Rep.normComp(q.c) === c; })[0];
        if (!hit) { if (fixed) return; hit = newRow(); hit.c = c; rows.push(hit); }
        cells.slice(1).forEach(function (cell, j) { var col = cols[c0 + 1 + j]; if (col) hit[col.k] = repCellValue(col, cell); });
        return;
      }
      if (repCellValue(first, cells[0]) === null) return;
      while (rows.length <= r) rows.push(newRow());
      cells.forEach(function (cell, j) { var col = cols[c0 + j]; if (col && !col.text) rows[r][col.k] = repCellValue(col, cell); });
      r++;
    });
  }

  function refreshTestMeta(rep) {
    var card = document.querySelector('.report-card[data-rep="' + rep.id + '"]');
    if (!card) return;
    card.querySelectorAll('.test-block').forEach(function (b) {
      b.querySelector('.test-meta').textContent = testMeta(rep, b.dataset.test);
    });
  }

  /* Status dots on the cards and their tests, and flags on single rows. */
  function paintReportStatus() {
    fluidReports().forEach(function (rep) {
      var card = document.querySelector('.report-card[data-rep="' + rep.id + '"]');
      if (!card) return;
      var q = reportQc(rep);
      var dot = card.querySelector('.rep-dot');
      dot.className = 'qc-dot rep-dot ' + q.status; dot.textContent = STATUS_GLYPH[q.status];
      var nT = testDefs(rep).filter(function (t) { return testCount(rep, t.key); }).length;
      var gas = rep.fluid === 'gas';
      card.querySelector('.rep-meta').textContent = (rep.type === 'sep' ? 'Separator recombination' : gas ? 'Downhole' : 'Bottomhole') +
        ', ' + nT + (nT === 1 ? ' test' : ' tests') +
        (gas ? (q.final && q.final.ready ? ', ' + q.final.gasKind + ' gas' : '')
             : (q.final && q.final.pb ? ', Pb ' + fmt('p', q.final.pb) + ' ' + label('p') : ''));
      card.querySelector('.rep-final-badge').hidden = !rep.final;
      refreshTestMeta(rep);
      card.querySelectorAll('.test-block').forEach(function (b) {
        var key = b.dataset.test;
        var st = worstStatus(q.checks.filter(function (c) { return c.test === key || (key === 'dl' && c.test === 'pb'); })
          .map(function (c) { return c.status; }));
        var td = b.querySelector('.test-dot');
        td.className = 'qc-dot test-dot ' + st; td.textContent = STATUS_GLYPH[st];
      });
      card.querySelectorAll('table.rep-table').forEach(function (t) {
        t.querySelectorAll('tbody tr').forEach(function (tr) {
          var f = (q.flags || []).filter(function (x) { return x.test === t.dataset.test && String(x.row) === tr.dataset.row; });
          var cell = tr.querySelector('.rep-flag');
          tr.classList.toggle('is-flagged', f.length > 0);
          cell.textContent = f.length ? '!' : '';
          cell.title = f.map(function (x) { return x.text; }).join(' ');
        });
      });
    });
  }
  function worstStatus(list) {
    var R = { na: 0, pass: 1, warn: 2, fail: 3 };
    return list.reduce(function (a, s) { return R[s] > R[a] ? s : a; }, 'na');
  }

  /* ---------- step 2 and 3: checks, corrections, finalised data ---------- */

  function renderReportDetail() {
    var host = $('repDetail');
    if (!host) return;
    Object.keys(charts).forEach(function (k) { if (k.indexOf('rep-') === 0) delete charts[k]; });
    host.textContent = '';
    $('repFinal').textContent = '';
    renderReportSend();
    var rep = pickedReport();
    if (!rep) {
      var p = document.createElement('p'); p.className = 'hint';
      p.textContent = 'Add or import a report to check it here.';
      host.appendChild(p);
      return;
    }
    reports.pick = rep.id;
    var q = reportQc(rep);

    /* report chooser */
    if (fluidReports().length > 1) {
      var chips = document.createElement('div');
      chips.className = 'rep-chips';
      fluidReports().forEach(function (r) {
        var b = document.createElement('button');
        b.type = 'button'; b.className = 'chip' + (r.id === rep.id ? ' on' : '');
        var st = reportQc(r).status;
        var dd = document.createElement('span'); dd.className = 'qc-dot ' + st; dd.textContent = STATUS_GLYPH[st];
        b.appendChild(dd); b.appendChild(document.createTextNode(' ' + r.name));
        b.setAttribute('aria-pressed', String(r.id === rep.id));
        b.addEventListener('click', function () { reports.pick = r.id; persistReports(); renderReportDetail(); });
        chips.appendChild(b);
      });
      host.appendChild(chips);
    }

    /* corrections */
    var set = document.createElement('div');
    set.className = 'rep-settings';
    if (rep.fluid === 'gas') {
      var gb = document.createElement('div');
      gb.className = 'rep-boxes';
      gb.appendChild(settingCheck('Normalise the composition to 100 mol %', rep.settings.normalise, function (v) { rep.settings.normalise = v; }));
      set.appendChild(gb);
      host.appendChild(set);
      if (q.error) host.appendChild(notice('error', '✕', 'The checks stopped: ' + q.error));
      reportChecksAndCharts(host, rep, q);
      return;
    }
    var cand = q.pbCandidates || {};
    var pbOpt = [['cce', 'CCE saturation pressure', cand.cce], ['dl', 'First DL stage', cand.dl], ['report', 'Reported value', cand.report]]
      .map(function (o) { return [o[0], o[1] + (o[2] ? ' (' + fmt('p', o[2]) + ' ' + label('p') + ')' : ' (none)')]; });
    set.appendChild(settingSelect('Bubble point from', rep.settings.pbSource, pbOpt, function (v) { rep.settings.pbSource = v; }));
    set.appendChild(settingSelect('DL to separator basis', rep.settings.method, [
      ['amyx', 'Amyx et al.: Rs = Rsfb − (Rsdb − Rsd)·Bofb/Bodb'],
      ['ratio', 'Ratio: Rs = Rsd·Rsfb/Rsdb'],
      ['none', 'None: keep the DL values']], function (v) { rep.settings.method = v; }));
    var sepOpt = rep.sep.tests.map(function (t, i) {
      var s = Rep.sepSummary(t);
      return [String(i), t.name + (s && s.bofb ? ' (Bofb ' + s.bofb.toFixed(4) + ', Rsfb ' + fmt('rs', s.rsfb) + ', ' + (s.api || '–') + ' API)' : '')];
    });
    set.appendChild(settingSelect('Separator test', String(rep.sep.pick), sepOpt, function (v) { rep.sep.pick = parseInt(v, 10); }));
    var boxes = document.createElement('div');
    boxes.className = 'rep-boxes';
    boxes.appendChild(settingCheck('Smooth the undersaturated CCE volumes', rep.settings.smoothCce, function (v) { rep.settings.smoothCce = v; }));
    boxes.appendChild(settingCheck('Normalise the composition to 100 mol %', rep.settings.normalise, function (v) { rep.settings.normalise = v; }));
    if (Mud && Mud.hasData(rep.mud)) {
      boxes.appendChild(settingCheck('Correct the finalised data for mud contamination', rep.mud.apply, function (v) { rep.mud.apply = v; }));
    }
    set.appendChild(boxes);
    if (Mud && Mud.hasData(rep.mud)) {
      set.appendChild(settingSelect('Mud contamination from', rep.mud.method, [
        ['auto', 'Automatic: subtraction when the filtrate is entered, else skimming'],
        ['skim', 'Skimming: excess above the clean trend'],
        ['subtract', 'Subtraction: remove the filtrate composition']], function (v) { rep.mud.method = v; }));
      set.appendChild(settingSelect('Clean bubble point from', rep.mud.pbFrom, [
        ['eos', 'Peng-Robinson: flash the cleaned composition'],
        ['corr', 'Standing ratio: Pb × Pb(clean) / Pb(measured)']], function (v) { rep.mud.pbFrom = v; }));
    }
    host.appendChild(set);

    if (q.error) host.appendChild(notice('error', '✕', 'The checks stopped: ' + q.error));
    reportChecksAndCharts(host, rep, q);
  }

  function reportChecksAndCharts(host, rep, q) {
    var h = document.createElement('h3');
    h.className = 'screen-detail-head';
    h.textContent = rep.name + ': ' + { pass: 'every check passes', warn: 'passes with warnings',
      fail: 'fails - correct or untick the flagged rows', na: 'nothing to check yet' }[q.status];
    host.appendChild(h);
    renderCheckList(host, q.checks);
    var nFlag = (q.flags || []).length;
    if (nFlag) {
      var fp = document.createElement('p'); fp.className = 'hint';
      fp.textContent = nFlag + ' row' + (nFlag > 1 ? 's are' : ' is') + ' marked ! in the report tables above - hover the mark for the reason, then correct the value or untick the row.';
      host.appendChild(fp);
    }

    var ph = document.createElement('p');
    ph.className = 'hint rep-pick-hint';
    ph.textContent = 'Click a reading on a chart to leave it out of the checks and the finalised data (it turns into a dashed ring); click it again to bring it back. The Use boxes in the tables do the same.';
    host.appendChild(ph);
    var grid = document.createElement('div');
    grid.className = 'chart-grid samples-chart rep-charts';
    host.appendChild(grid);
    if (rep.fluid === 'gas') gasReportCharts(grid, rep, q);
    else { reportCharts(grid, rep, q); if (Mud) mudCharts(grid, rep, q.mud); }

    renderReportFinal(rep, q);
  }

  function settingSelect(text, value, options, onChange) {
    var f = document.createElement('div'); f.className = 'field';
    var lb = document.createElement('label'); lb.textContent = text;
    var sel = document.createElement('select');
    sel.id = 'rset-' + text.replace(/\W+/g, '');
    lb.htmlFor = sel.id;
    options.forEach(function (o) { var op = document.createElement('option'); op.value = o[0]; op.textContent = o[1]; sel.appendChild(op); });
    sel.value = value;
    sel.addEventListener('change', function () { onChange(sel.value); persistReports(); paintReportStatus(); renderReportDetail(); });
    f.appendChild(lb); f.appendChild(sel);
    return f;
  }
  function settingCheck(text, value, onChange) {
    var lb = document.createElement('label'); lb.className = 'switch';
    var cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = !!value;
    cb.addEventListener('change', function () { onChange(cb.checked); persistReports(); paintReportStatus(); renderReportDetail(); });
    lb.appendChild(cb); lb.appendChild(document.createTextNode(' ' + text));
    return lb;
  }

  function pFmt(v) { return v.toFixed(uu('p').d); }
  function repChart(grid, key, opts, rep) {
    if (!opts.series.some(function (s) { return s.points.length; })) return;
    opts.series.forEach(function (s) { s.points.sort(function (a, b) { return a.x - b.x; }); });
    opts.fmtX = opts.fmtX || pFmt;
    if (rep) {
      opts.onPick = function (ref) { toggleReading(rep, ref); };
      opts.pickHint = function (ref) {
        var r = rep[ref.test] && rep[ref.test].rows[ref.row];
        return r ? fmt('p', r.p) + ' ' + label('p') + ': click to ' + (r.use === false ? 'bring this reading back' : 'leave this reading out') : '';
      };
    }
    chartInto(grid, 'rep-' + key, opts);
  }

  /* A reading clicked on a QC chart: flip its Use box. */
  function toggleReading(rep, ref) {
    var r = rep[ref.test] && rep[ref.test].rows[ref.row];
    if (!r) return;
    r.use = r.use === false;
    persistReports();
    renderReportList();
    paintReportStatus();
    renderReportDetail();
  }
  /* row index of a reading, matched by pressure (checks run on a copy) */
  function rowAt(rep, test, p) {
    var rows = rep[test].rows;
    for (var i = 0; i < rows.length; i++) if (rows[i].p !== null && Math.abs(rows[i].p - p) < 1e-6) return i;
    return -1;
  }
  function excludedRows(rep, test, has) {
    return rep[test].rows.map(function (r, i) { return { r: r, i: i }; })
      .filter(function (o) { return o.r.use === false && o.r.p !== null && has(o.r); });
  }

  /* The pictures an engineer looks at when checking a PVT report. */
  function reportCharts(grid, rep, q) {
    var P = function (p) { return conv('p', p); };
    var pb = q.pb && q.pb.pb;
    var marker = pb ? { x: P(pb), label: 'Pb' } : null;
    /* Y-function */
    var yf = q.yFunc;
    if (yf && yf.fit) {
      var xs = yf.pts.map(function (o) { return o.x; });
      var lo = Math.min.apply(null, xs), hi = Math.max(Math.max.apply(null, xs), pb || 0);
      repChart(grid, 'yfunc', {
        title: 'CCE Y-function', subtitle: 'Y = (Pb − p) / [p (V/Vsat − 1)] should be a straight line below Pb',
        xLabel: 'Pressure (' + label('p') + ')', yLabel: 'Y (–)', marker: marker,
        series: [
          { name: 'Straight-line fit', slot: 1, points: [lo, hi].map(function (p) { return { x: P(p), y: yf.fit.a + yf.fit.b * p }; }) },
          { name: 'CCE readings', slot: 1, scatter: true, points: yf.pts.filter(function (o) { return !o.bad; }).map(function (o) { return { x: P(o.x), y: o.y, ref: { test: 'cce', row: o.i } }; }) },
          { name: 'Off the line', slot: 8, scatter: true, points: yf.pts.filter(function (o) { return o.bad; }).map(function (o) { return { x: P(o.x), y: o.y, ref: { test: 'cce', row: o.i } }; }) },
          { name: 'Left out', slot: 1, scatter: true, excluded: true, points: excludedRows(rep, 'cce', function (r) {
              return r.v !== null && r.v > 1 && r.p < (q.pbCandidates.cce || pb); }).map(function (o) {
              var pbY = q.pbCandidates.cce || pb;
              return { x: P(o.r.p), y: (pbY - o.r.p) / (o.r.p * (o.r.v - 1)), ref: { test: 'cce', row: o.i } }; }) }
        ].filter(function (s) { return s.points.length; }),
        fmtY: function (v) { return v.toFixed(3); }
      }, rep);
    }
    /* undersaturated relative volume */
    var us = q.undersat;
    if (us && us.pts.length >= 2 && us.vAt) {
      var hiU = us.pts.reduce(function (a, o) { return Math.max(a, o.p); }, 0), base = q.pbCandidates.cce || pb;
      var grid1 = []; for (var k = 0; k <= 20; k++) grid1.push(base + (hiU - base) * k / 20);
      repChart(grid, 'under', {
        title: 'CCE above the bubble point', subtitle: 'Relative volume and its fitted compressibility curve',
        xLabel: 'Pressure (' + label('p') + ')', yLabel: 'V/Vsat (–)',
        series: [
          { name: 'Fitted curve', slot: 1, points: grid1.map(function (p) { return { x: P(p), y: us.vAt(p) }; }) },
          { name: 'CCE readings', slot: 1, scatter: true, points: us.pts.filter(function (o) { return !o.bad; }).map(function (o) { return { x: P(o.p), y: o.v, ref: { test: 'cce', row: o.i } }; }) },
          { name: 'Off the curve', slot: 8, scatter: true, points: us.pts.filter(function (o) { return o.bad; }).map(function (o) { return { x: P(o.p), y: o.v, ref: { test: 'cce', row: o.i } }; }) },
          { name: 'Left out', slot: 1, scatter: true, excluded: true, points: excludedRows(rep, 'cce', function (r) { return r.v !== null && r.p > base; })
              .map(function (o) { return { x: P(o.r.p), y: o.r.v, ref: { test: 'cce', row: o.i } }; }) }
        ].filter(function (s) { return s.points.length; }),
        fmtY: function (v) { return v.toFixed(5); }
      }, rep);
    }
    /* DL density mass balance */
    var dn = q.density;
    if (dn) {
      var calc = dn.rows.filter(function (o) { return o.calc !== null; });
      var meas = dn.rows.filter(function (o) { return o.meas !== null; });
      if (calc.length > 1 && meas.length) {
        /* the checks ran on a cleaned copy: match flagged stages by pressure */
        var flaggedDl = (q.flags || []).filter(function (f) { return f.test === 'dl' && /Density/.test(f.text); })
          .map(function (f) { return rep.dl.rows[f.row] && rep.dl.rows[f.row].p; });
        repChart(grid, 'dlrho', {
          title: 'DL oil density: measured against the mass balance', subtitle: 'Residual oil plus the gas still in solution, in Bod barrels',
          xLabel: 'Pressure (' + label('p') + ')', yLabel: 'Oil density (g/cm³)', marker: marker,
          series: [
            { name: 'Mass balance', slot: 1, points: calc.map(function (o) { return { x: P(o.p), y: o.calc }; }) },
            { name: 'Measured', slot: 1, scatter: true, points: meas.filter(function (o) { return flaggedDl.indexOf(o.p) < 0; }).map(function (o) { return { x: P(o.p), y: o.meas, ref: { test: 'dl', row: rowAt(rep, 'dl', o.p) } }; }) },
            { name: 'Flagged', slot: 8, scatter: true, points: meas.filter(function (o) { return flaggedDl.indexOf(o.p) >= 0; }).map(function (o) { return { x: P(o.p), y: o.meas, ref: { test: 'dl', row: rowAt(rep, 'dl', o.p) } }; }) },
            { name: 'Left out', slot: 1, scatter: true, excluded: true, points: excludedRows(rep, 'dl', function (r) { return r.rho !== null; })
                .map(function (o) { return { x: P(o.r.p), y: o.r.rho, ref: { test: 'dl', row: o.i } }; }) }
          ].filter(function (s) { return s.points.length; }),
          fmtY: function (v) { return v.toFixed(4); }
        }, rep);
      }
    }
    /* DL against separator basis */
    var fin = q.final;
    var dlRows = rep.dl.rows.filter(function (r) { return r.use !== false && r.p !== null && r.rs !== null && r.bo !== null; })
      .sort(function (a, b) { return b.p - a.p; });
    var finSat = (fin.rows || []).filter(function (r) { return r.rs !== null && r.bo !== null; });
    if (dlRows.length > 1 && finSat.length > 1) {
      [['rs', 'Solution GOR: DL and separator basis', 'rs', 'Rsd (per bbl residual oil)', 'Rs, finalised'],
       ['bo', 'Oil FVF: DL and separator basis', 'bo', 'Bod (per bbl residual oil)', 'Bo, finalised']].forEach(function (d) {
        repChart(grid, 'basis-' + d[0], {
          title: d[1], subtitle: fin.method === 'none' ? 'No correction applied' : 'Corrected with Bofb/Bodb = ' + fin.factor.toFixed(4),
          xLabel: 'Pressure (' + label('p') + ')', yLabel: d[0] === 'rs' ? 'Rs (' + label('rs') + ')' : 'Bo (' + label('bo') + ')', marker: marker,
          series: [
            { name: d[3], slot: 7, dashed: true, points: dlRows.map(function (r) { return { x: P(r.p), y: conv(d[2], r[d[0]]) }; }) },
            { name: d[4], slot: 1, points: finSat.map(function (r) { return { x: P(r.p), y: conv(d[2], r[d[0]]) }; }) },
            { name: 'DL stages', slot: 7, scatter: true, legend: false, points: dlRows.map(function (r) { return { x: P(r.p), y: conv(d[2], r[d[0]]), ref: { test: 'dl', row: rep.dl.rows.indexOf(r) } }; }) },
            { name: 'Left out', slot: 7, scatter: true, excluded: true, points: excludedRows(rep, 'dl', function (r) { return r[d[0]] !== null; })
                .map(function (o) { return { x: P(o.r.p), y: conv(d[2], o.r[d[0]]), ref: { test: 'dl', row: o.i } }; }) }
          ].filter(function (s) { return s.points.length; }),
          fmtY: function (v) { return v.toFixed(d[0] === 'rs' ? uu('rs').d : 4); }
        }, rep);
      });
    }
    /* Hoffman */
    var hf = q.hoffman;
    if (hf && hf.fit) {
      var fx = hf.pts.map(function (o) { return o.x; });
      var f0 = Math.min.apply(null, fx), f1 = Math.max.apply(null, fx);
      repChart(grid, 'hoffman', {
        title: 'Hoffman plot of the separator samples', subtitle: 'log(K·p) against the characterisation factor F; one straight line at equilibrium',
        xLabel: 'F (–)', yLabel: 'log₁₀(K·p), p in psia',
        series: [
          { name: 'Straight-line fit', slot: 1, points: [f0, f1].map(function (x) { return { x: x, y: hf.fit.a + hf.fit.b * x }; }) },
          { name: 'Components', slot: 1, scatter: true, points: hf.pts.filter(function (o) { return !o.bad; }).map(function (o) { return { x: o.x, y: o.y }; }) },
          { name: 'Off the line (' + hf.pts.filter(function (o) { return o.bad; }).map(function (o) { return o.c; }).join(', ') + ')', slot: 8, scatter: true,
            points: hf.pts.filter(function (o) { return o.bad; }).map(function (o) { return { x: o.x, y: o.y }; }) },
          { name: 'N2, CO2, H2S (not fitted)', slot: 1, scatter: true, excluded: true, points: (hf.inert || []).map(function (o) { return { x: o.x, y: o.y }; }) }
        ].filter(function (s) { return s.points.length; }),
        fmtX: function (v) { return v.toFixed(2); }, fmtY: function (v) { return v.toFixed(3); }
      });
    }
    /* viscosity */
    var vr = rep.visc.rows.filter(function (r) { return r.use !== false && r.p !== null && r.muo !== null; }).sort(function (a, b) { return b.p - a.p; });
    if (vr.length > 1) {
      var vFlag = (q.flags || []).filter(function (f) { return f.test === 'visc'; }).map(function (f) { return rep.visc.rows[f.row]; });
      repChart(grid, 'visc', {
        title: 'Oil viscosity', subtitle: 'Falls to a minimum at Pb, rises above it',
        xLabel: 'Pressure (' + label('p') + ')', yLabel: 'μo (' + label('mu') + ')', marker: marker,
        series: [
          { name: 'Readings', slot: 1, points: vr.map(function (r) { return { x: P(r.p), y: r.muo }; }) },
          { name: 'Readings', slot: 1, scatter: true, legend: false, points: vr.filter(function (r) { return vFlag.indexOf(r) < 0; }).map(function (r) { return { x: P(r.p), y: r.muo, ref: { test: 'visc', row: rep.visc.rows.indexOf(r) } }; }) },
          { name: 'Flagged', slot: 8, scatter: true, points: vr.filter(function (r) { return vFlag.indexOf(r) >= 0; }).map(function (r) { return { x: P(r.p), y: r.muo, ref: { test: 'visc', row: rep.visc.rows.indexOf(r) } }; }) },
          { name: 'Left out', slot: 1, scatter: true, excluded: true, points: excludedRows(rep, 'visc', function (r) { return r.muo !== null; })
              .map(function (o) { return { x: P(o.r.p), y: o.r.muo, ref: { test: 'visc', row: o.i } }; }) }
        ].filter(function (s) { return s.points.length; }),
        fmtY: function (v) { return v.toFixed(3); }
      }, rep);
    }
  }

  /* The pictures for a gas report: z against the composition, the CCE
     volumes against z, viscosity against Lee-Gonzalez-Eakin, the Hoffman
     plot. Every measured reading can be clicked out or back in. */
  function gasReportCharts(grid, rep, q) {
    var P = function (p) { return conv('p', p); };
    var flagged = function (test) { return (q.flags || []).filter(function (f) { return f.test === test; }).map(function (f) { return f.row; }); };
    var cceFlag = flagged('cce'), viscFlag = flagged('visc');
    var zp = (q.zPts || []).slice().sort(function (a, b) { return a.p - b.p; });
    if (zp.length) {
      var withC = zp.filter(function (o) { return o.zc !== null; });
      var grid1 = [];
      if (withC.length && q.analysis) {
        var lo = zp[0].p, hi = zp[zp.length - 1].p, t = rep.tempF;
        for (var k = 0; k <= 30; k++) { var pp = lo + (hi - lo) * k / 30; grid1.push({ x: P(pp), y: GRep.zFrom(q.analysis, t, pp) }); }
      }
      repChart(grid, 'gz', {
        title: 'Gas z: measured and from the composition', subtitle: 'Kay pseudo-criticals with Kesler-Lee C7+, Wichert-Aziz, Dranchuk-Abou-Kassem',
        xLabel: 'Pressure (' + label('p') + ')', yLabel: 'z (–)',
        series: [
          { name: 'From the composition', slot: 1, points: grid1 },
          { name: 'Measured', slot: 1, scatter: true, points: zp.filter(function (o) { return cceFlag.indexOf(o.i) < 0; }).map(function (o) { return { x: P(o.p), y: o.z, ref: { test: 'cce', row: o.i } }; }) },
          { name: 'Flagged', slot: 8, scatter: true, points: zp.filter(function (o) { return cceFlag.indexOf(o.i) >= 0; }).map(function (o) { return { x: P(o.p), y: o.z, ref: { test: 'cce', row: o.i } }; }) },
          { name: 'Left out', slot: 1, scatter: true, excluded: true, points: excludedRows(rep, 'cce', function (r) { return r.z !== null; })
              .map(function (o) { return { x: P(o.r.p), y: o.r.z, ref: { test: 'cce', row: o.i } }; }) }
        ].filter(function (s) { return s.points.length; }),
        fmtY: function (v) { return v.toFixed(4); }
      }, rep);
    }
    var zv = q.zv && q.zv.ref ? q.zv.ref : null;
    var zvRows = rep.cce.rows.map(function (r, i) { return { r: r, i: i }; }).filter(function (o) { return o.r.p !== null && o.r.z !== null && o.r.v !== null && o.r.v > 0; });
    if (zv && zvRows.length > 1) {
      var used = zvRows.filter(function (o) { return o.r.use !== false; });
      repChart(grid, 'gzv', {
        title: 'CCE volumes against z', subtitle: 'p·V/z stays constant at constant temperature; each reading against the median of the others',
        xLabel: 'Pressure (' + label('p') + ')', yLabel: 'Difference (%)',
        series: [
          { name: 'Zero difference', slot: 7, dashed: true, points: [used[used.length - 1] || zvRows[0], used[0] || zvRows[zvRows.length - 1]].map(function (o) { return { x: P(o.r.p), y: 0 }; }) },
          { name: 'Readings', slot: 1, scatter: true, points: used.filter(function (o) { return cceFlag.indexOf(o.i) < 0; }).map(function (o) { return { x: P(o.r.p), y: 100 * (o.r.p * o.r.v / o.r.z / zv - 1), ref: { test: 'cce', row: o.i } }; }) },
          { name: 'Flagged', slot: 8, scatter: true, points: used.filter(function (o) { return cceFlag.indexOf(o.i) >= 0; }).map(function (o) { return { x: P(o.r.p), y: 100 * (o.r.p * o.r.v / o.r.z / zv - 1), ref: { test: 'cce', row: o.i } }; }) },
          { name: 'Left out', slot: 1, scatter: true, excluded: true, points: zvRows.filter(function (o) { return o.r.use === false; })
              .map(function (o) { return { x: P(o.r.p), y: 100 * (o.r.p * o.r.v / o.r.z / zv - 1), ref: { test: 'cce', row: o.i } }; }) }
        ].filter(function (s) { return s.points.length; }),
        fmtY: function (v) { return v.toFixed(2) + ' %'; }
      }, rep);
    }
    var vp = (q.vPts || []).slice().sort(function (a, b) { return a.p - b.p; });
    if (vp.length > 1) {
      repChart(grid, 'gmu', {
        title: 'Gas viscosity', subtitle: 'Rises with pressure; the line is Lee-Gonzalez-Eakin at the measured z',
        xLabel: 'Pressure (' + label('p') + ')', yLabel: 'μg (' + label('mu') + ')',
        series: [
          { name: 'Lee-Gonzalez-Eakin', slot: 1, points: vp.filter(function (o) { return o.lge !== null; }).map(function (o) { return { x: P(o.p), y: conv('mu', o.lge) }; }) },
          { name: 'Measured', slot: 1, scatter: true, points: vp.filter(function (o) { return viscFlag.indexOf(o.i) < 0; }).map(function (o) { return { x: P(o.p), y: conv('mu', o.mug), ref: { test: 'visc', row: o.i } }; }) },
          { name: 'Flagged', slot: 8, scatter: true, points: vp.filter(function (o) { return viscFlag.indexOf(o.i) >= 0; }).map(function (o) { return { x: P(o.p), y: conv('mu', o.mug), ref: { test: 'visc', row: o.i } }; }) },
          { name: 'Left out', slot: 1, scatter: true, excluded: true, points: excludedRows(rep, 'visc', function (r) { return r.mug !== null; })
              .map(function (o) { return { x: P(o.r.p), y: conv('mu', o.r.mug), ref: { test: 'visc', row: o.i } }; }) }
        ].filter(function (s) { return s.points.length; }),
        fmtY: function (v) { return v.toFixed(5); }
      }, rep);
    }
    var hf = q.hoffman;
    if (hf && hf.fit) {
      var fx = hf.pts.map(function (o) { return o.x; });
      var f0 = Math.min.apply(null, fx), f1 = Math.max.apply(null, fx);
      repChart(grid, 'ghoff', {
        title: 'Hoffman plot of the separator samples', subtitle: 'log(K·p) against the characterisation factor F; one straight line at equilibrium',
        xLabel: 'F (–)', yLabel: 'log₁₀(K·p), p in psia',
        series: [
          { name: 'Straight-line fit', slot: 1, points: [f0, f1].map(function (x) { return { x: x, y: hf.fit.a + hf.fit.b * x }; }) },
          { name: 'Hydrocarbons', slot: 1, scatter: true, points: hf.pts.filter(function (o) { return !o.bad; }).map(function (o) { return { x: o.x, y: o.y }; }) },
          { name: 'Off the line', slot: 8, scatter: true, points: hf.pts.filter(function (o) { return o.bad; }).map(function (o) { return { x: o.x, y: o.y }; }) },
          { name: 'N2, CO2, H2S (not fitted)', slot: 1, scatter: true, excluded: true, points: (hf.inert || []).map(function (o) { return { x: o.x, y: o.y }; }) }
        ].filter(function (s) { return s.points.length; }),
        fmtX: function (v) { return v.toFixed(2); }, fmtY: function (v) { return v.toFixed(3); }
      });
    }
  }

  /* Oil-based mud: the stock-tank oil on the semi-log plot the skimming
     reads, and the subtraction's misfit against the contamination tried. */
  function mudCharts(grid, rep, est) {
    var u = est && est.use;
    if (!u || u.error || !u.rows) return;
    var rows = u.rows.filter(function (r) { return !r.plus && r.n >= 6; });
    var Z = rows.reduce(function (a, r) { return a + (r.w > 0 ? r.w / Mud.mwOf(r.n) : 0); }, 0);
    if (!(Z > 0)) return;
    var lg = function (w, n) { return Math.log(100 * w / Mud.mwOf(n) / Z) / Math.LN10; };
    var fTot = rows.reduce(function (a, r) { return a + (r.f || 0); }, 0) + u.rows.filter(function (r) { return r.plus; }).reduce(function (a, r) { return a + (r.f || 0); }, 0);
    var used = rows.filter(function (r) { return r.use && r.w > 0; });
    /* the filtrate's tails would stretch the axis and flatten the hump: show it where the oil is */
    var yLow = used.reduce(function (a, r) { return Math.min(a, lg(r.w, r.n)); }, Infinity) - 0.25;
    var series = [
      { name: 'Clean trend', slot: 2, points: rows.filter(function (r) { return r.wFit > 0; }).map(function (r) { return { x: r.n, y: lg(r.wFit, r.n) }; }) },
      { name: 'Stock-tank oil', slot: 1, scatter: true, points: used.map(function (r) { return { x: r.n, y: lg(r.w, r.n) }; }) },
      { name: 'Cleaned oil', slot: 3, scatter: true, points: used.filter(function (r) { return r.inHump && r.wClean > 0 && Math.abs(r.wClean - r.w) > 1e-9; })
          .map(function (r) { return { x: r.n, y: lg(r.wClean, r.n) }; }) },
      { name: 'Filtrate share', slot: 4, points: fTot > 0 ? rows.filter(function (r) { return r.f > 0; })
          .map(function (r) { return { x: r.n, y: lg(u.c * u.total * r.f / fTot, r.n) }; }).filter(function (o) { return o.y >= yLow; }) : [] },
      { name: 'Left out', slot: 1, scatter: true, excluded: true, points: rows.filter(function (r) { return !r.use && r.w > 0; }).map(function (r) { return { x: r.n, y: lg(r.w, r.n) }; }) }
    ].filter(function (s) { return s.points.length; });
    repChart(grid, 'mud', {
      title: 'Stock-tank oil by carbon number', subtitle: (u.method === 'skim' ? 'Skimming' : 'Subtraction') + ': ' + (100 * u.c).toFixed(1) +
        ' wt % mud filtrate' + (u.hump ? ', C' + u.hump[0] + ' – C' + u.hump[1] : '') + '. A clean oil falls on the straight line.',
      xLabel: 'Carbon number', yLabel: 'log₁₀ (mol %)', series: series,
      fmtX: function (v) { return 'C' + Math.round(v); },
      fmtY: function (v) { return Number(Math.pow(10, v).toPrecision(3)) + ' mol %'; }
    });
    var d = est.subtract;
    if (d && !d.error && d.curve) {
      repChart(grid, 'mudsub', {
        title: 'Subtraction: straightness against contamination', subtitle: 'The contamination is the minimum: the cleaned C' + rep.mud.fitFrom + '+ profile is straightest there',
        xLabel: 'Filtrate in the stock-tank oil (wt %)', yLabel: 'RMS misfit of ln x (–)', marker: { x: 100 * d.c, label: (100 * d.c).toFixed(1) + ' %' },
        series: [{ name: 'Misfit', slot: 1, points: d.curve.filter(function (o) { return o.rms !== null; }).map(function (o) { return { x: 100 * o.c, y: o.rms }; }) }],
        fmtX: function (v) { return v.toFixed(2); }, fmtY: function (v) { return v.toFixed(4); }
      });
    }
  }

  /* Step 3: the finalised data set and the engineer's acceptance. */
  function renderReportFinal(rep, q) {
    var host = $('repFinal');
    host.textContent = '';
    var fin = q.final;
    if (rep.fluid === 'gas') { renderGasReportFinal(host, rep, q, fin); return; }
    var fl = fin.fluid || {};
    var tiles = document.createElement('div');
    tiles.className = 'tiles rep-tiles';
    var v = function (x, f) { return x === null || x === undefined ? '–' : f(x); };
    tile(tiles, 'Bubble point', v(fin.pb, function (x) { return fmt('p', x); }), label('p'));
    tile(tiles, 'R<sub>sb</sub>', v(fl.rsb, function (x) { return fmt('rs', x); }), label('rs'));
    tile(tiles, 'B<sub>ob</sub>', v(fin.bob, function (x) { return x.toFixed(4); }), label('bo'));
    tile(tiles, 'Stock-tank oil', v(fl.api, function (x) { return x.toFixed(1); }), 'API');
    tile(tiles, 'Gas gravity', v(fl.gammaG, function (x) { return x.toFixed(4); }), 'air = 1');
    tile(tiles, 'Dead-oil viscosity', v(fin.muod, function (x) { return fmt('mu', x); }), label('mu'));
    if (fin.mud) tile(tiles, 'Mud filtrate', (100 * fin.mud.c).toFixed(1), 'wt % of STO');
    host.appendChild(tiles);
    /* tile() writes its label as text; let the subscripts render */
    tiles.querySelectorAll('.tile-label, .tile .label').forEach(function (e) { if (/&lt;sub&gt;|<sub>/.test(e.innerHTML)) e.innerHTML = e.textContent; });

    (fin.notes || []).forEach(function (n) { host.appendChild(notice('info', 'i', n)); });
    if (fin.mud) host.appendChild(mudTable(fin.mud));
    else if (q.mud && q.mud.use && !q.mud.use.error && rep.mud && rep.mud.apply === false) {
      host.appendChild(notice('warn', '!', (100 * q.mud.use.c).toFixed(1) + ' wt % mud filtrate is estimated in the stock-tank oil, but the correction is off: the finalised data are those of the contaminated sample.'));
    }

    var wrap = document.createElement('div');
    wrap.className = 'table-wrap';
    var tbl = document.createElement('table');
    var cols = [['p', 'p', 'Pressure'], ['rs', 'rs', 'Rs'], ['bo', 'bo', 'Bo'], ['muo', 'mu', 'Oil viscosity'], ['z', null, 'Gas z'], ['mug', 'mu', 'Gas viscosity']];
    var th = document.createElement('thead'), hr = document.createElement('tr');
    cols.forEach(function (c) { var h = document.createElement('th'); h.textContent = c[2] + (c[1] ? ' (' + label(c[1]) + ')' : ''); hr.appendChild(h); });
    ['Branch', 'From'].forEach(function (t) { var h = document.createElement('th'); h.textContent = t; hr.appendChild(h); });
    th.appendChild(hr); tbl.appendChild(th);
    var tb = document.createElement('tbody');
    (fin.rows || []).forEach(function (r) {
      var tr = document.createElement('tr');
      cols.forEach(function (c) {
        var td = document.createElement('td');
        var x = r[c[0]];
        td.textContent = x === null || x === undefined ? '' : c[1] ? fmt(c[1], x) : x.toFixed(4);
        tr.appendChild(td);
      });
      var b = document.createElement('td'); b.textContent = fin.pb && r.p > fin.pb * 1.001 ? 'undersaturated' : 'saturated'; tr.appendChild(b);
      var s = document.createElement('td'); s.textContent = r.src; tr.appendChild(s);
      tb.appendChild(tr);
    });
    tbl.appendChild(tb); wrap.appendChild(tbl);
    host.appendChild(wrap);

    var acc = document.createElement('label');
    acc.className = 'switch rep-accept';
    var cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = !!rep.final; cb.disabled = !fin.ready;
    cb.addEventListener('change', function () { rep.final = cb.checked; persistReports(); paintReportStatus(); renderReportSend(); });
    acc.appendChild(cb);
    acc.appendChild(document.createTextNode(' Accept the finalised data of ' + rep.name + ' for tuning'));
    host.appendChild(acc);
    if (!fin.ready) {
      host.appendChild(notice('warn', '!', 'Not complete yet: the tuning needs the oil gravity, gas gravity, Rsb, reservoir temperature and at least one row. A separator test supplies the first three.'));
    } else if (q.status === 'fail' && !rep.final) {
      var p = document.createElement('p'); p.className = 'hint';
      p.textContent = 'Some checks fail. You can still accept the report - the engineer decides - but say why in your study.';
      host.appendChild(p);
    }
  }

  /* Measured (contaminated) against corrected (clean oil) values. */
  function mudTable(m) {
    var wrap = document.createElement('div');
    wrap.className = 'table-wrap mud-table';
    var tbl = document.createElement('table');
    var th = document.createElement('thead'), hr = document.createElement('tr');
    ['Property', 'Contaminated sample', 'Clean oil'].forEach(function (t) { var h = document.createElement('th'); h.textContent = t; hr.appendChild(h); });
    th.appendChild(hr); tbl.appendChild(th);
    var f = function (x, g) { return x === null || x === undefined ? '–' : g(x); };
    var lines = [
      ['Bubble point (' + label('p') + ')', function (x) { return fmt('p', x); }, 'pb'],
      ['Rsb (' + label('rs') + ')', function (x) { return fmt('rs', x); }, 'rsb'],
      ['Bob (' + label('bo') + ')', function (x) { return x.toFixed(4); }, 'bob'],
      ['Stock-tank oil (API)', function (x) { return x.toFixed(1); }, 'api'],
      ['Dead-oil viscosity (' + label('mu') + ')', function (x) { return fmt('mu', x); }, 'muod']
    ];
    var tb = document.createElement('tbody');
    lines.forEach(function (l) {
      var tr = document.createElement('tr');
      [l[0], f(m.before[l[2]], l[1]), f(m.after[l[2]], l[1])].forEach(function (t) { var td = document.createElement('td'); td.textContent = t; tr.appendChild(td); });
      tb.appendChild(tr);
    });
    tbl.appendChild(tb); wrap.appendChild(tbl);
    return wrap;
  }

  function renderGasReportFinal(host, rep, q, fin) {
    var tiles = document.createElement('div');
    tiles.className = 'tiles rep-tiles';
    var v = function (x, f) { return x === null || x === undefined ? '–' : f(x); };
    tile(tiles, 'Fluid', fin.gasKind === 'wet' ? 'Wet gas' : 'Dry gas', '');
    tile(tiles, 'Separator gas gravity', v(fin.gammaG, function (x) { return x.toFixed(4); }), 'air = 1');
    tile(tiles, 'Condensate-gas ratio', v(fin.cgr, function (x) { return fmt('cgr', x); }), label('cgr'));
    tile(tiles, 'Condensate gravity', fin.cgr > 0 ? v(fin.apiC, function (x) { return x.toFixed(1); }) : '–', 'API');
    tile(tiles, 'Reservoir temperature', v(fin.tempF, function (x) { return fmt('T', x); }), label('T'));
    host.appendChild(tiles);
    (fin.notes || []).forEach(function (n) { host.appendChild(notice('info', 'i', n)); });
    var wrap = document.createElement('div');
    wrap.className = 'table-wrap';
    var tbl = document.createElement('table');
    var th = document.createElement('thead'), hr = document.createElement('tr');
    ['Pressure (' + label('p') + ')', 'Gas z', 'Gas viscosity (' + label('mu') + ')', 'From'].forEach(function (t) { var h = document.createElement('th'); h.textContent = t; hr.appendChild(h); });
    th.appendChild(hr); tbl.appendChild(th);
    var tb = document.createElement('tbody');
    (fin.rows || []).forEach(function (r) {
      var tr = document.createElement('tr');
      [fmt('p', r.p), r.z === null ? '' : r.z.toFixed(4), r.mug === null ? '' : fmt('mu', r.mug), r.src].forEach(function (t) {
        var td = document.createElement('td'); td.textContent = t; tr.appendChild(td);
      });
      tb.appendChild(tr);
    });
    tbl.appendChild(tb); wrap.appendChild(tbl);
    host.appendChild(wrap);
    var acc = document.createElement('label');
    acc.className = 'switch rep-accept';
    var cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = !!rep.final; cb.disabled = !fin.ready;
    cb.addEventListener('change', function () { rep.final = cb.checked; persistReports(); paintReportStatus(); renderReportSend(); });
    acc.appendChild(cb);
    acc.appendChild(document.createTextNode(' Accept the finalised data of ' + rep.name + ' for tuning'));
    host.appendChild(acc);
    if (!fin.ready) {
      host.appendChild(notice('warn', '!', 'Not complete yet: the tuning needs the separator gas gravity, the reservoir temperature, at least one z or viscosity row and, for a wet gas, the condensate API.'));
    } else if (q.status === 'fail' && !rep.final) {
      var p = document.createElement('p'); p.className = 'hint';
      p.textContent = 'Some checks fail. You can still accept the report - the engineer decides - but say why in your study.';
      host.appendChild(p);
    }
  }

  /* ---------- step 4: hand the finalised data to the tuning ---------- */

  function renderReportSend() {
    var host = $('repSend');
    if (!host) return;
    host.textContent = '';
    var ready = fluidReports().filter(function (r) { return r.final; });
    var m = effectiveMode();
    var p = document.createElement('p'); p.className = 'hint';
    if (!ready.length) {
      p.textContent = 'Accept at least one report in step 3. Its finalised data then goes to the ' +
        (m === 'several' ? 'PVT samples for screening and the field-wide fit.' : 'one-report laboratory table for ranking and tuning.');
      host.appendChild(p);
      return;
    }
    var bar = document.createElement('div'); bar.className = 'export-bar';
    if (m === 'several') {
      p.textContent = ready.length + ' accepted report' + (ready.length > 1 ? 's go' : ' goes') + ' to the PVT samples, one sample each, ' +
        'with the fluid description (API, gas gravity, Rsb, temperature) and sampling conditions from the report. ' +
        'Sending again updates the same samples; the samples you entered by hand are kept.';
      var b = document.createElement('button'); b.type = 'button'; b.className = 'primary';
      b.textContent = 'Send ' + ready.length + ' report' + (ready.length > 1 ? 's' : '') + ' to the PVT samples';
      b.addEventListener('click', sendReportsToSamples);
      bar.appendChild(b);
    } else {
      p.textContent = fluid === 'gas'
        ? 'The chosen report becomes the case: its separator gas gravity, temperature, separator conditions, gas type, CGR, condensate API and CO2/H2S/N2 go to the case inputs, its z and viscosity rows to the laboratory table, and its composition draws the phase envelope.'
        : 'The chosen report becomes the case: its API, gas gravity, Rsb, temperature, separator conditions and separator-gas CO2/H2S/N2 go to the case inputs, its finalised rows, Pb and dead-oil viscosity to the laboratory table, and its composition draws the phase envelope.';
      var f = document.createElement('div'); f.className = 'field';
      var lb = document.createElement('label'); lb.textContent = 'Report'; lb.htmlFor = 'repSendSel';
      var sel = document.createElement('select'); sel.id = 'repSendSel';
      ready.forEach(function (r) { var op = document.createElement('option'); op.value = r.id; op.textContent = r.name; sel.appendChild(op); });
      if (ready.some(function (r) { return r.id === reports.pick; })) sel.value = reports.pick;
      f.appendChild(lb); f.appendChild(sel);
      var b2 = document.createElement('button'); b2.type = 'button'; b2.className = 'primary';
      b2.textContent = 'Use this report for tuning';
      b2.addEventListener('click', function () { sendReportToCase(repById(sel.value)); });
      bar.appendChild(f); bar.appendChild(b2);
    }
    host.appendChild(p); host.appendChild(bar);
  }

  function sendReportsToSamples() {
    var n = 0, skipped = [];
    fluidReports().filter(function (r) { return r.final; }).forEach(function (rep) {
      var fin = Rep.finalise(rep);
      if (!fin.ready) { skipped.push(rep.name); return; }
      var id = 'rep-' + rep.id;
      var s = cleanSample(Rep.toSample(fin, id));
      var at = -1;
      samples.list.forEach(function (x, i) { if (x.id === id) at = i; });
      if (at >= 0) { s.include = samples.list[at].include; samples.list[at] = s; } else samples.list.push(s);
      n++;
    });
    pickedSample = null; poolRank = null;
    renderSampleList();
    samplesChanged();
    $('tab-lab').click();
    say('info', n + ' report' + (n === 1 ? '' : 's') + ' sent to the PVT samples' +
      (skipped.length ? '; not complete, so left out: ' + skipped.join(', ') : '') + '. Screen them and fit the correlations below.');
  }

  function sendGasReportToCase(rep) {
    var fin = GRep.finalise(rep);
    if (!fin.ready) { say('error', rep.name + ' is not complete enough to tune to - see step 3.'); return; }
    var w = { gammaG: +fin.gammaG.toFixed(4), tempF: fin.tempF, gasKind: fin.gasKind };
    if (fin.pSep !== null) w.pSepPsia = fin.pSep;
    if (fin.tSep !== null) w.tSepF = fin.tSep;
    if (fin.gasKind === 'wet') { w.cgr = +fin.cgr.toFixed(2); w.apiC = fin.apiC; }
    if (fin.impurities) { w.yCO2 = +(fin.impurities.yCO2 * 100).toFixed(3); w.yH2S = +(fin.impurities.yH2S * 100).toFixed(3); w.yN2 = +(fin.impurities.yN2 * 100).toFixed(3); }
    writeInputs(w);
    $('preset').value = '';
    var keep = lab.gas.tune;
    lab.gas = cleanLab({ rows: fin.rows.map(function (r) { return { p: r.p, z: r.z, mug: r.mug }; }),
      sampling: { type: fin.type, pRes: fin.sampling.pRes } });
    lab.gas.tune = keep;
    setEnvSource(rep.id);
    renderLabTable();
    applyFluidVisibility();
    recompute();
    $('tab-lab').click();
    say('info', rep.name + ' is now the case: its fluid description is in the case inputs and its z and viscosity in the laboratory table. Rank and tune below.');
  }

  function sendReportToCase(rep) {
    if (!rep) return;
    if (rep.fluid === 'gas') { sendGasReportToCase(rep); return; }
    var fin = Rep.finalise(rep);
    if (!fin.ready) { say('error', rep.name + ' is not complete enough to tune to - see step 3.'); return; }
    var f = fin.fluid;
    var w = { api: f.api, gammaG: +f.gammaG.toFixed(4), rsb: f.rsb, tempF: f.tempF };
    if (f.pSepPsia !== null) w.pSepPsia = f.pSepPsia;
    if (f.tSepF !== null) w.tSepF = f.tSepF;
    if (fin.impurities) { w.yCO2 = +(fin.impurities.yCO2 * 100).toFixed(3); w.yH2S = +(fin.impurities.yH2S * 100).toFixed(3); w.yN2 = +(fin.impurities.yN2 * 100).toFixed(3); }
    writeInputs(w);
    $('spec').value = 'rsb';
    $('preset').value = '';
    var keep = lab.oil.tune;
    lab.oil = cleanLab({ pb: fin.pb, muod: fin.muod, rows: Rep.toSample(fin, 'x').lab.rows,
      sampling: { type: fin.type, pRes: fin.sampling.pRes, pwf: fin.sampling.pwf, gor: fin.sampling.gor } });
    lab.oil.tune = keep;
    setEnvSource(rep.id);
    setInput('labPb', lab.oil.pb); setInput('labMuod', lab.oil.muod);
    writeLabSampling();
    renderLabTable();
    applyFluidVisibility();
    recompute();
    $('tab-lab').click();
    say('info', rep.name + ' is now the case: its fluid description is in the case inputs and its finalised data in the laboratory table. Rank and tune below.');
  }

  /* ---------- import, template, example ---------- */

  /* Oil or gas, CSV or JSON: each report goes to the module that owns it. */
  function parseAnyReport(text, name) {
    var t = String(text || '').replace(/^\uFEFF/, '').trim();
    if (t.charAt(0) === '{' || /^\[\s*[{\]]/.test(t)) {
      var j;
      try { j = JSON.parse(t); } catch (e) { throw new Error('The file looks like JSON but does not parse.'); }
      var list = Array.isArray(j) ? j : Array.isArray(j.reports) ? j.reports : j.reports && Array.isArray(j.reports.list) ? j.reports.list : [j];
      return list.map(function (o) { return repApi(o).cleanReport(o); });
    }
    if (GRep && GRep.isGasText(t)) return GRep.parseReportText(t, name);
    return Rep.parseReportText(t, name);
  }

  function importReportFiles(files) {
    var list = Array.prototype.slice.call(files || []);
    if (!list.length) return;
    var msgs = [], added = 0, left = list.length;
    list.forEach(function (file) {
      var reader = new FileReader();
      reader.onload = function () {
        try {
          var reps = parseAnyReport(String(reader.result), file.name.replace(/\.[^.]+$/, ''));
          reps.forEach(function (r) {
            if (repById(r.id)) r.id = repApi(r).emptyReport().id;
            reports.list.push(r); openReport[r.id] = true; added++;
          });
        } catch (e) { msgs.push(file.name + ': ' + e.message); }
        done();
      };
      reader.onerror = function () { msgs.push(file.name + ': the file could not be read.'); done(); };
      reader.readAsText(file);
    });
    function done() {
      if (--left) return;
      if (added && !repById(reports.pick)) reports.pick = reports.list[reports.list.length - added].id;
      /* show the fluid the files were for */
      var lastRep = reports.list[reports.list.length - 1];
      if (added && lastRep && (lastRep.fluid || 'oil') !== fluid) msgs.push('Switch to ' + (lastRep.fluid === 'gas' ? 'Gas reservoir' : 'Oil reservoir') + ' to see the imported reports.');
      reportsChanged(true);
      $('repStatus').textContent = (added ? added + ' report' + (added > 1 ? 's' : '') + ' imported.' : 'Nothing imported.') +
        (msgs.length ? ' ' + msgs.join(' ') : '');
    }
  }

  function initReports() {
    if (!Rep || !$('panel-reports')) return;
    restoreReports();
    renderReportList();
    $('btnRepAdd').addEventListener('click', function () {
      var r = fluidApi().emptyReport('Report ' + (fluidReports().length + 1));
      reports.list.push(r);
      openReport[r.id] = true; openTest[r.id + ':cce'] = true;
      reports.pick = r.id;
      reportsChanged(true);
    });
    $('btnRepImport').addEventListener('click', function () { $('repFiles').value = ''; $('repFiles').click(); });
    $('repFiles').addEventListener('change', function (ev) { importReportFiles(ev.target.files); });
    $('btnRepTemplate').addEventListener('click', function () {
      saveFile(fluid === 'gas' ? 'pvt-gas-report-template.csv' : 'pvt-report-template.csv', fluidApi().TEMPLATE, function (saved, msg) {
        $('repStatus').textContent = saved ? 'Saved ' + saved + '. Fill one copy per report and import them together.' : msg;
      });
    });
    $('btnRepDemo').addEventListener('click', function () {
      var demo = fluid === 'gas' ? GRep.demoReports() : Rep.demoReports(Model);
      reports.list = reports.list.filter(function (r) { return (r.fluid || 'oil') !== fluid; }).concat(demo);
      openReport = {}; openTest = {};
      openReport[demo[1].id] = true;
      reports.pick = demo[1].id;
      reportsChanged(true);
      $('repStatus').textContent = fluid === 'gas'
        ? 'Three example gas reports loaded. The second has faults to find: a z reading, a CCE volume, a viscosity, the composition total and a field CGR the recombination does not match. The third is a dry gas.'
        : 'Three example reports loaded. The second has faults to find: a DL density, a CCE reading, a viscosity, the composition and the reported Pb.';
    });
    $('btnRepClear').addEventListener('click', function () {
      reports.list = reports.list.filter(function (r) { return (r.fluid || 'oil') !== fluid; }); reports.pick = null; openReport = {}; openTest = {};
      reportsChanged(true);
      $('repStatus').textContent = '';
    });
  }

  /* ================================================================ *
   * Laboratory data mode: none, one report, several reports
   * ================================================================ */

  var labMode = 'none';
  var LAB_TAB = { one: 'Lab data & tuning', several: 'PVT samples & tuning' };
  var LAB_HINT = {
    none: 'Tables come from the published correlations.',
    one: 'Enter, check and tune to one PVT study on the Lab data & tuning tab.',
    several: 'Screen several PVT studies and tune field-wide on the PVT samples & tuning tab.'
  };

  /* Several reports is an oil-reservoir workflow; a gas reservoir tunes to one. */
  function effectiveMode() { return labMode === 'several' && fluid === 'gas' ? 'one' : labMode; }

  function applyLabMode() {
    var m = effectiveMode(), tab = $('tab-lab');
    $('labMode').value = labMode;
    $('labModeHint').textContent = LAB_HINT[labMode] +
      (labMode === 'several' && fluid === 'gas' ? ' Gas reservoirs use one report.' : '');
    tab.hidden = m === 'none';
    if (m !== 'none') tab.textContent = LAB_TAB[m];
    if (m === 'none' && tab.getAttribute('aria-selected') === 'true') $('tab-summary').click();
    document.querySelectorAll('#panel-lab .mode-one').forEach(function (e) { e.hidden = m !== 'one'; });
    document.querySelectorAll('#panel-lab .mode-several').forEach(function (e) { e.hidden = m !== 'several'; });
    applyReportsTab();
    renderReportSend();
    var note = $('labModeNote');
    note.textContent = '';
    if (labMode === 'several' && fluid === 'gas') {
      note.appendChild(notice('info', 'i', 'Screening several reports covers oil reservoirs. For a gas reservoir, enter one report here; your oil samples are kept for when you switch back.'));
    }
  }

  function setLabMode(next) {
    if (['none', 'one', 'several'].indexOf(next) < 0) return;
    var prev = labMode;
    labMode = next;
    try { localStorage.setItem('pvt.labMode', next); } catch (e) { /* ignore */ }
    var seeded = prev === 'one' && next === 'several' && fluid === 'oil' && seedSamplesFromLab();
    applyLabMode();
    recompute();
    if (seeded) say('info', 'Your one-report data is now the first sample, "Case report". Add the other reports beside it.');
  }

  /* First visit: ask how laboratory data will be used. Closing the question
     without an answer keeps whatever the stored data implies. */
  function initLabMode(fromLink) {
    var stored = null;
    try { stored = localStorage.getItem('pvt.labMode'); } catch (e) { /* ignore */ }
    var inferred = samples.list.length ? 'several' : Tune.hasData(lab.oil, 'oil') || Tune.hasData(lab.gas, 'gas') ? 'one' : 'none';
    if (fromLink) labMode = fromLink;
    else labMode = stored || inferred;
    $('labMode').addEventListener('change', function (ev) { setLabMode(ev.target.value); });
    var dlg = $('labModeDialog');
    dlg.querySelectorAll('[data-mode]').forEach(function (b) {
      b.addEventListener('click', function () { dlg.close(); setLabMode(b.dataset.mode); });
    });
    dlg.addEventListener('cancel', function () {
      try { localStorage.setItem('pvt.labMode', labMode); } catch (e) { /* ignore */ }
    });
    applyLabMode();
    if (!stored && !fromLink && typeof dlg.showModal === 'function') {
      var pre = dlg.querySelector('[data-mode="' + inferred + '"]');
      dlg.showModal();
      if (pre) pre.focus();
    }
  }

  function initSamples() {
    restoreSamples();
    renderSampleList();
    $('btnSampleAdd').addEventListener('click', function () {
      var s = cleanSample({ name: 'Sample ' + (samples.list.length + 1) });
      samples.list.push(s);
      openSample[s.id] = true;
      renderSampleList(); samplesChanged();
    });
    $('btnSampleDemo').addEventListener('click', function () {
      samples.list = DEMO_SAMPLES.map(cleanSample);
      openSample = {}; pickedSample = null; poolRank = null;
      renderSampleList(); samplesChanged();
    });
    $('btnSampleClear').addEventListener('click', function () {
      samples.list = []; samples.fieldTune = false; pickedSample = null; poolRank = null;
      renderSampleList(); samplesChanged();
      recompute();
    });
    $('btnPoolRank').addEventListener('click', runPoolRank);
    $('btnPoolBest').addEventListener('click', usePoolBest);
    $('fieldTuneOn').addEventListener('change', function (ev) {
      samples.fieldTune = ev.target.checked;
      persistSamples();
      recompute();
    });
    $('btnLoadSample').addEventListener('click', loadSampleIntoCase);
  }

  /* ---------------- persistence + sharing ---------------- */
  function persist(inp) {
    try {
      localStorage.setItem('pvt.inputs', JSON.stringify(inp));
      localStorage.setItem('pvt.units', units);
      localStorage.setItem('pvt.preset', $('preset').value);
      localStorage.setItem('pvt.lab', JSON.stringify(lab));
    } catch (e) { /* private mode or blocked storage - the page still works */ }
  }
  var linkLabMode = null;
  function restore() {
    var loaded = null;
    if (location.hash.length > 1) {
      try { loaded = JSON.parse(decodeURIComponent(escape(atob(location.hash.slice(1))))); }
      catch (e) { loaded = null; }
      /* a shared case says how its laboratory data is used; older links
         with laboratory data mean one report */
      if (loaded) {
        linkLabMode = ['none', 'one', 'several'].indexOf(loaded.labMode) >= 0 ? loaded.labMode
          : loaded.lab && Tune.hasData(loaded.lab, loaded.fluid === 'gas' ? 'gas' : 'oil') ? 'one' : null;
      }
    }
    if (!loaded) {
      try { loaded = JSON.parse(localStorage.getItem('pvt.inputs')); } catch (e) { loaded = null; }
    }
    try {
      var saved = JSON.parse(localStorage.getItem('pvt.lab'));
      if (saved && saved.oil && saved.gas) {
        lab.oil = cleanLab(saved.oil); lab.gas = cleanLab(saved.gas);
      }
    } catch (e) { /* ignore */ }
    try {
      var us = localStorage.getItem('pvt.units');
      if (us === 'metric' || us === 'field') units = us;
      var th = localStorage.getItem('pvt.theme');
      if (th) document.documentElement.setAttribute('data-theme', th);
    } catch (e) { /* ignore */ }
    if (!loaded) return false;
    applyModelInputs(loaded);
    return true;
  }
  /* keepLab: switching fluids keeps the live laboratory tables rather than
     the snapshot taken when that fluid was last shown */
  function applyModelInputs(o, keepLab) {
    if (o.fluid === 'gas' || o.fluid === 'oil') fluid = o.fluid;
    writeInputs({
      cgr: o.cgr, apiC: o.apiC,
      api: o.api, gammaG: o.gammaG, tempF: o.tempF, rsb: o.rsb, pbMeas: o.pbMeas,
      tSepF: o.tSepF, pSepPsia: o.pSepPsia,
      salinity: o.salinityPpm !== undefined && o.salinityPpm !== null ? o.salinityPpm : wtPctToPpm(o.salinity),
      pRefRock: o.pRefRock,
      rockComp: o.rockComp, pMin: o.pMin, pMax: o.pMax, nSat: o.nSat, nUnsat: o.nUnsat,
      yCO2: (o.yCO2 || 0) * 100, yH2S: (o.yH2S || 0) * 100, yN2: (o.yN2 || 0) * 100,
      spec: o.spec, gasType: o.gasType
    });
    if (o.gasKind) $('gasKind').value = o.gasKind;
    if (o.corr) {
      $('cPb').value = o.corr.pb; $('cBo').value = o.corr.bo; $('cCo').value = o.corr.co === 'mccain' ? 'vasquezBeggs' : o.corr.co;
      coWithdrawn = o.corr.co === 'mccain';
      $('cMuod').value = o.corr.muod; $('cMuob').value = o.corr.muob; $('cMuou').value = o.corr.muou;
      $('cPcrit').value = o.corr.pcrit; $('cInert').value = o.corr.inertCorr;
      $('cZ').value = o.corr.z; $('cMug').value = o.corr.mug;
    }
    if (!keepLab) restoreLab(o);
    applyFluidVisibility();
  }

  /* ---------------- oil / gas reservoir switching ---------------- */
  function showAll(selector, show) {
    document.querySelectorAll(selector).forEach(function (e) { e.hidden = !show; });
  }

  /* Show only the inputs the selected fluid (and gas type) actually uses. */
  function applyFluidVisibility() {
    var gas = fluid === 'gas', kind = $('gasKind').value;
    showAll('.oil-only', !gas);
    showAll('.gas-only', gas);
    if (gas) {
      showAll('.liq-only', kind !== 'dry');
    } else {
      $('rowRsb').hidden = $('spec').value === 'pb';
      $('rowPb').hidden = $('spec').value !== 'pb';
    }
    $('oilCorrSet').hidden = gas;
    $('gammaGText').textContent = gas ? 'Separator gas gravity' : 'Solution gas gravity';
    $('nSatLabel').textContent = gas ? 'Pressure nodes' : 'Saturated nodes';
    $('nUnsat').closest('.field').hidden = gas;
    $('fluidOil').setAttribute('aria-pressed', String(!gas));
    $('fluidGas').setAttribute('aria-pressed', String(gas));
    document.documentElement.setAttribute('data-fluid', fluid);
  }

  function buildPresetOptions(selected) {
    var sel = $('preset');
    sel.textContent = '';
    var custom = document.createElement('option');
    custom.value = ''; custom.textContent = 'Custom';
    sel.appendChild(custom);
    PRESET_LABELS[fluid].forEach(function (pr) {
      var op = document.createElement('option');
      op.value = pr[0]; op.textContent = pr[1];
      sel.appendChild(op);
    });
    var known = PRESET_LABELS[fluid].some(function (pr) { return pr[0] === selected; });
    sel.value = known ? selected : '';
  }

  function applyPreset(key) {
    if (fluid === 'gas') {
      var g = GAS_PRESETS[key];
      if (!g) return;
      writeInputs({
        gammaG: g.gammaG, tempF: g.tempF, cgr: g.cgr, apiC: g.apiC,
        pMin: g.pMin, pMax: g.pMax, yCO2: g.yCO2, yH2S: g.yH2S, yN2: g.yN2,
        salinity: g.salinity, tSepF: g.tSepF, pSepPsia: g.pSepPsia
      });
      $('gasKind').value = g.gasKind;
      if (!(toField('nSat') >= 10)) setInput('nSat', 15);
    } else {
      var p = PRESETS[key];
      if (!p) return;
      writeInputs({
        api: p.api, gammaG: p.gammaG, tempF: p.tempF, rsb: p.rsb, pMin: p.pMin, pMax: p.pMax,
        yCO2: p.yCO2, yH2S: p.yH2S, yN2: p.yN2, salinity: p.salinity,
        tSepF: 80, pSepPsia: 114.7
      });
      $('spec').value = 'rsb';
      $('cPb').value = p.cPb;
    }
    applyFluidVisibility();
  }

  /* Each fluid keeps its own inputs while the user flips between them. */
  var savedByFluid = {};
  function setFluid(next) {
    if (next === fluid) return;
    savedByFluid[fluid] = { inputs: readInputs(), preset: $('preset').value };
    try { localStorage.setItem('pvt.inputs.' + fluid, JSON.stringify(savedByFluid[fluid])); } catch (e) { /* ignore */ }
    var back = savedByFluid[next];
    if (!back) {
      try { back = JSON.parse(localStorage.getItem('pvt.inputs.' + next)); } catch (e) { back = null; }
    }
    if (playTimer) togglePlay();
    fluid = next;
    cursorP = null;
    renderLabTable();
    if (back && back.inputs) {
      applyModelInputs(back.inputs, true);
      buildPresetOptions(back.preset);
    } else {
      buildPresetOptions(DEFAULT_PRESET[next]);
      applyPreset(DEFAULT_PRESET[next]);
    }
    applyFluidVisibility();
    applyLabMode();
    renderReportList();
    recompute();
  }

  /* ---------------- unit switching ---------------- */
  function setUnits(next) {
    if (next === units) return;
    var fieldValues = {};
    Object.keys(INPUT_KIND).forEach(function (id) { fieldValues[id] = toField(id); });
    units = next;
    Object.keys(INPUT_KIND).forEach(function (id) { setInput(id, fieldValues[id]); });
    document.querySelectorAll('.unit[data-unit]').forEach(function (sp) {
      sp.textContent = label(sp.getAttribute('data-unit'));
    });
    $('unitField').setAttribute('aria-pressed', String(units === 'field'));
    $('unitMetric').setAttribute('aria-pressed', String(units === 'metric'));
    renderLabTable();
    renderSampleList();
    renderReportList();
    recompute();
    renderEos();
  }

  /* ---------------- tabs ---------------- */
  function initTabs() {
    var tabs = Array.prototype.slice.call(document.querySelectorAll('[role="tab"]'));
    tabs.forEach(function (t) {
      t.addEventListener('click', function () {
        tabs.forEach(function (o) {
          var sel = o === t;
          o.setAttribute('aria-selected', String(sel));
          $(o.getAttribute('aria-controls')).hidden = !sel;
        });
        /* charts sized while hidden measure zero - redraw on reveal */
        Object.keys(charts).forEach(function (k) { charts[k].draw(); });
        /* the phase-diagram callout is measured with getBBox, which reads zero
           while its tab is hidden - place it again now that it is visible */
        if (model && cursorP !== null) setCursor(cursorP, 'tab');
        if (t.id === 'tab-recovery' && recDirty) renderRecovery();
        if (t.id === 'tab-samplecmp') renderSampleCmp();
        if (t.id === 'tab-eos') renderEos();
        if (t.id === 'tab-export' && model) renderReportOutline();
      });
    });
  }


  /* ================================================================
   * Recovery: screening recovery factors from the PVT model
   * ================================================================ */
  var recInputs = (function () {
    var o = null;
    try { o = JSON.parse(localStorage.getItem('pvt.recovery')); } catch (e) { o = null; }
    o = o && typeof o === 'object' ? o : {};
    return { oil: Rec ? Rec.cleanInputs(o.oil) : {}, gas: Rec ? Rec.cleanInputs(o.gas) : {} };
  })();
  var recDirty = true, recLast = null;
  function persistRecovery() {
    try { localStorage.setItem('pvt.recovery', JSON.stringify(recInputs)); } catch (e) { /* ignore */ }
  }
  /* Rock inputs shown for each fluid, grouped. */
  var REC_GROUPS = {
    oil: [['Pressures', ['pi', 'pa', 'pw']], ['Rock', ['swi', 'cf']],
          ['Relative permeability (Corey)', ['sgc', 'sorg', 'sorw', 'no', 'ng', 'now', 'nw', 'kroMax', 'krgMax', 'krwMax']],
          ['Water drive', ['fwMax']], ['API cross-check only', ['phi', 'kmd']]],
    gas: [['Pressures', ['pi', 'pa', 'pw']], ['Rock', ['swi', 'sgr']]]
  };
  function recShown(k) { var d = Rec.INPUTS[k]; return d.kind ? conv(d.kind, 1) !== 1 || true : true; }
  function recDisp(k, v) {
    var d = Rec.INPUTS[k];
    if (v === null || v === undefined) return '';
    if (d.kind === 'p') return fmt('p', v);
    if (d.kind === 'c') return conv('c', v).toExponential(2);
    return String(+(+v).toPrecision(4));
  }
  function recUnit(k) {
    var d = Rec.INPUTS[k];
    return d.kind ? label(d.kind) : d.frac ? 'fraction' : '';
  }
  function pct(x, d) { return x === null || x === undefined || !isFinite(x) ? '–' : (100 * x).toFixed(d === undefined ? 1 : d) + ' %'; }
  function defBadge(isDef) {
    var b = document.createElement('span');
    b.className = 'def-badge' + (isDef ? '' : ' entered');
    b.textContent = isDef ? 'default' : 'entered';
    b.title = isDef ? 'Still at the typical default: enter your own value under Rock and economic inputs' : 'Your value';
    return b;
  }

  function renderRecovery() {
    var host = $('recoveryBody');
    if (!host || !Rec) return;
    if ($('panel-recovery').hidden) { recDirty = true; return; }
    recDirty = false;
    host.textContent = '';
    if (!model) return;
    var f = model.fluid, ent = recInputs[f];
    var est;
    try { est = Rec.estimate(model, ent); } catch (e) { host.appendChild(notice('error', '!', 'Recovery could not be estimated: ' + e.message)); return; }
    recLast = est;

    /* inputs */
    var det = document.createElement('details');
    det.className = 'rec-inputs';
    var nEnt = Rec.ORDER.filter(function (k) { return ent[k] !== null && ent[k] !== undefined; }).length;
    det.open = !!est.errors.length || nEnt > 0 && recInputsOpen !== false || recInputsOpen === true;
    det.addEventListener('toggle', function () { recInputsOpen = det.open; });
    var sm = document.createElement('summary');
    sm.textContent = 'Rock and economic inputs';
    var cnt = document.createElement('span');
    cnt.className = 'def-badge' + (nEnt ? ' entered' : '');
    cnt.textContent = nEnt ? nEnt + ' entered, the rest default' : 'all default';
    sm.appendChild(cnt);
    det.appendChild(sm);
    var body = document.createElement('div');
    body.className = 'rec-input-body';
    var hint = document.createElement('p');
    hint.className = 'hint';
    hint.textContent = 'Leave a box empty to use the typical default shown in grey. Saturations and porosity are fractions. ' +
      'Every result below says which of these it uses and whether each is still a default.';
    body.appendChild(hint);
    var grid = document.createElement('div');
    grid.className = 'rec-grid';
    REC_GROUPS[f].forEach(function (g) {
      var h = document.createElement('div'); h.className = 'rec-group'; h.textContent = g[0]; grid.appendChild(h);
      g[1].forEach(function (k) {
        var d = Rec.INPUTS[k], fd = document.createElement('div');
        fd.className = 'field';
        var lb = document.createElement('label');
        lb.htmlFor = 'rec_' + k;
        lb.textContent = d.label + ' ';
        var u = document.createElement('span'); u.className = 'unit'; u.textContent = recUnit(k); lb.appendChild(u);
        if (d.note) lb.title = d.note;
        var inp = document.createElement('input');
        inp.type = 'text'; inp.inputMode = 'decimal'; inp.id = 'rec_' + k;
        inp.placeholder = recDisp(k, est.values[k]);
        var e = ent[k];
        if (e !== null && e !== undefined) { inp.value = recDisp(k, e); inp.classList.add('entered'); }
        inp.addEventListener('change', function () {
          var t = inp.value.trim().replace(',', '.');
          if (t === '') ent[k] = null;
          else {
            var x = parseFloat(t);
            if (!isFinite(x)) { inp.value = ''; ent[k] = null; }
            else ent[k] = d.kind ? uu(d.kind).inv(x) : x;
          }
          persistRecovery();
          renderRecovery();
        });
        fd.appendChild(lb); fd.appendChild(inp); grid.appendChild(fd);
      });
    });
    body.appendChild(grid);
    var reset = document.createElement('button');
    reset.type = 'button'; reset.className = 'ghost'; reset.textContent = 'Reset all to defaults';
    reset.style.marginTop = '8px';
    reset.addEventListener('click', function () { recInputs[f] = Rec.cleanInputs({}); persistRecovery(); renderRecovery(); });
    body.appendChild(reset);
    det.appendChild(body);
    host.appendChild(det);

    if (est.errors.length) { est.errors.forEach(function (m) { host.appendChild(notice('error', '!', m)); }); return; }
    if (model.tuning) host.appendChild(notice('info', 'i', 'Uses the tuned PVT model (laboratory data), as on the other tabs.'));

    recSummary(host, est);
    est.notes.forEach(function (n) { host.appendChild(notice('warn', '!', n)); });

    var cg = document.createElement('div');
    cg.className = 'chart-grid';
    host.appendChild(cg);
    if (f === 'oil') recOilCharts(cg, est); else recGasCharts(cg, est);

    var bh = document.createElement('h3');
    bh.className = 'screen-detail-head';
    bh.textContent = 'Basis of each estimate';
    host.appendChild(bh);
    est.results.forEach(function (r) { host.appendChild(basisCard(r)); });

    var dl = document.createElement('div');
    dl.className = 'project-actions';
    dl.style.maxWidth = '360px';
    var b = document.createElement('button');
    b.type = 'button'; b.textContent = 'Download recovery curves (CSV)';
    b.addEventListener('click', function () {
      var name = ($('projectName').value.trim() || 'phasewiz').replace(/[^\w.-]+/g, '_') + '_recovery.csv';
      saveFile(name, Rec.toCsv(est, 'Copyright (c) 2026 Ankaj Kumar Sinha - PolyForm Noncommercial License 1.0.0'), function () { /* nothing */ });
    });
    dl.appendChild(b);
    host.appendChild(dl);
  }
  var recInputsOpen = null;
  /* The estimate for the report: the one on screen when it is current. */
  function recFresh(m) { return recLast && recLast.fluid === m.fluid && !recDirty ? recLast : null; }
  function recoveryFor(m) {
    if (recLast && recLast.fluid === m.fluid && !recDirty) return recLast;
    try { return Rec.estimate(m, recInputs[m.fluid]); } catch (e) { return null; }
  }

  /* One bar per mechanism, with the band the default rock inputs span. */
  var REC_COLOR = { expansion: 1, solutionGas: 2, water: 3, apiSg: 7, apiWd: 7, depletion: 2 };
  var REC_SUB = {
    expansion: 'oil, water and rock expansion, Pi to Pb',
    solutionGas: 'Muskat tank, Pi to abandonment (includes the expansion)',
    water: 'Buckley-Leverett, full sweep: × sweep for field recovery',
    apiSg: 'Arps et al. (1967): indicative',
    apiWd: 'Arps et al. (1967): indicative',
    depletion: 'p/z material balance, Pi to abandonment'
  };
  function recSummary(host, est) {
    var box = document.createElement('div');
    box.className = 'rec-summary';
    var h = document.createElement('h3'); h.textContent = 'Recovery by drive mechanism';
    box.appendChild(h);
    var sub = document.createElement('p'); sub.className = 'chart-sub';
    sub.textContent = 'Bars: estimate. Shaded: the range when each rock input still at its default is moved across its typical range. ' +
      'Water drive is a displacement efficiency (complete sweep), not a field recovery factor.';
    sub.style.marginBottom = '6px';
    box.appendChild(sub);
    est.results.forEach(function (r) {
      var row = document.createElement('div'); row.className = 'rec-row';
      var nm = document.createElement('div'); nm.className = 'rec-name';
      nm.textContent = r.title + ' ';
      if (r.basis.usesDefaults) nm.appendChild(defBadge(true));
      var sm = document.createElement('small');
      sm.textContent = est.fluid === 'gas' && r.key === 'water' ? 'gas trapped behind the water at Sgr, full sweep' : REC_SUB[r.key] || '';
      nm.appendChild(sm);
      var tr = document.createElement('div'); tr.className = 'rec-track';
      var c = 'rec-c' + (REC_COLOR[r.key] || 1);
      if (r.band && r.band.hi > r.band.lo + 1e-4) {
        var bd = document.createElement('div'); bd.className = 'rec-band ' + c;
        bd.style.left = (100 * Math.max(0, r.band.lo)) + '%'; bd.style.width = (100 * (Math.min(1, r.band.hi) - Math.max(0, r.band.lo))) + '%';
        bd.title = 'Range ' + pct(r.band.lo) + ' – ' + pct(r.band.hi);
        tr.appendChild(bd);
      }
      if (r.rf !== null) {
        var bar = document.createElement('div'); bar.className = 'rec-bar ' + c;
        bar.style.width = (100 * Math.max(0, Math.min(1, r.rf))) + '%';
        tr.appendChild(bar);
      }
      var val = document.createElement('div'); val.className = 'rec-val';
      val.textContent = r.rf === null ? '–' : pct(r.rf);
      var vs = document.createElement('small');
      vs.textContent = r.rf === null ? (r.error ? 'not applicable' : '') : r.band && r.band.hi > r.band.lo + 1e-4 ? pct(r.band.lo, 0) + ' – ' + pct(r.band.hi, 0) : 'no default varied';
      val.appendChild(vs);
      row.appendChild(nm); row.appendChild(tr); row.appendChild(val);
      box.appendChild(row);
    });
    var sc = document.createElement('div'); sc.className = 'rec-scale';
    var a = document.createElement('span'), m = document.createElement('div'), z = document.createElement('span');
    [0, 25, 50, 75, 100].forEach(function (t) { var q = document.createElement('span'); q.textContent = t + ' %'; m.appendChild(q); });
    sc.appendChild(a); sc.appendChild(m); sc.appendChild(z);
    box.appendChild(sc);
    host.appendChild(box);
  }

  function recMarks(est) {
    var v = est.values, out = [{ x: conv('p', v.pi), label: 'Pi' }];
    if (model.fluid === 'oil' && model.pb < v.pi && model.pb > v.pa) out.push({ x: conv('p', model.pb), label: 'Pb' });
    out.push({ x: conv('p', v.pa), label: 'Abandonment' });
    return out;
  }
  function recOilCharts(cg, est) {
    var pf = function (x) { return x.toFixed(uu('p').d) + ' ' + label('p'); };
    var rfPts = est.expansion.curve.map(function (c) { return { x: conv('p', c.p), y: 100 * c.rf }; });
    var mu = est.muskat.error ? [] : est.muskat.curve;
    var muPts = mu.map(function (c) { return { x: conv('p', c.p), y: 100 * c.rf }; });
    var bands = est.sens.curve ? [{ slot: 2, points: est.sens.curve.map(function (c) { return { x: conv('p', c.p), lo: 100 * c.lo, hi: 100 * c.hi }; }) }] : [];
    chartInto(cg, 'rec-rf', { endLabels: false, title: 'Recovery factor against pressure', subtitle: 'Depletion from Pi: expansion to Pb, then solution-gas drive. Shaded: range over the default rock inputs',
      xLabel: 'Pressure (' + label('p') + ')', yLabel: 'Recovery (% of oil in place)', yMinZero: true, markers: recMarks(est), bands: bands,
      series: [{ name: 'Expansion', slot: 1, points: rfPts.slice().reverse() }, { name: 'Solution-gas drive', slot: 2, points: muPts.slice().reverse() }],
      fmtX: pf, fmtY: function (v) { return v.toFixed(1) + ' %'; } });
    if (mu.length) {
      chartInto(cg, 'rec-gor', { endLabels: false, title: 'Producing GOR against pressure', subtitle: 'Falls below Rs until gas reaches Sgc, then rises as free gas flows',
        xLabel: 'Pressure (' + label('p') + ')', yLabel: 'Gas-oil ratio (' + label('rs') + ')', yMinZero: true,
        markers: est.muskat.pCritGas ? [{ x: conv('p', est.muskat.pCritGas), label: 'Sg = Sgc' }] : [],
        series: [{ name: 'Producing GOR', slot: 2, points: mu.filter(function (c) { return isFinite(c.gor); }).map(function (c) { return { x: conv('p', c.p), y: conv('rs', c.gor) }; }).reverse() },
                 { name: 'Solution GOR, Rs', slot: 1, dashed: true, points: mu.map(function (c) { return { x: conv('p', c.p), y: conv('rs', c.rs) }; }).reverse() }],
        fmtX: pf, fmtY: function (v) { return v.toFixed(uu('rs').d) + ' ' + label('rs'); } });
      chartInto(cg, 'rec-sat', { endLabels: false, title: 'Saturations against pressure', subtitle: 'Free gas grows below Pb; the tank stops at abandonment or Sorg',
        xLabel: 'Pressure (' + label('p') + ')', yLabel: 'Saturation (fraction)', yMinZero: true,
        series: [{ name: 'Gas, Sg', slot: 2, points: mu.map(function (c) { return { x: conv('p', c.p), y: c.sg }; }).reverse() },
                 { name: 'Oil, So', slot: 1, points: mu.map(function (c) { return { x: conv('p', c.p), y: c.so }; }).reverse() }],
        fmtX: pf, fmtY: function (v) { return v.toFixed(3); } });
    }
    var wd = est.water;
    chartInto(cg, 'rec-fw', { endLabels: false, title: 'Fractional flow of water', subtitle: 'μo ' + wd.muo.toFixed(3) + ' cp, μw ' + wd.muw.toFixed(3) +
        ' cp at ' + fmt('p', wd.pw) + ' ' + label('p') + '. The Welge tangent marks the front',
      xLabel: 'Water saturation (fraction)', yLabel: 'Water fraction flowing, fw', yMinZero: true,
      markers: [{ x: wd.swf, label: 'Front Sw ' + wd.swf.toFixed(3) }],
      series: [{ name: 'fw', slot: 3, points: wd.fwCurve.map(function (q) { return { x: q.sw, y: q.fw }; }) },
               { name: 'Welge tangent', slot: 7, dashed: true, points: wd.tangent.map(function (q) { return { x: q.sw, y: q.fw }; }) }],
      fmtX: function (v) { return 'Sw ' + v.toFixed(3); }, fmtY: function (v) { return v.toFixed(3); } });
    chartInto(cg, 'rec-wc', { endLabels: false, title: 'Water cut against displacement efficiency', subtitle: 'Breakthrough at ' + pct(wd.edBt) + '; ' + pct(wd.ed) +
        ' at ' + Math.round(100 * est.values.fwMax) + ' % water cut (complete sweep)',
      xLabel: 'Displacement efficiency, Ed (%)', yLabel: 'Water cut (%)', yMinZero: true,
      markers: [{ x: 100 * wd.ed, label: 'Economic limit' }],
      series: [{ name: 'Water cut', slot: 3, points: wd.cut.map(function (q) { return { x: 100 * q.ed, y: 100 * q.fw }; }) }],
      fmtX: function (v) { return 'Ed ' + v.toFixed(1) + ' %'; }, fmtY: function (v) { return v.toFixed(1) + ' %'; } });
    recKrCharts(cg, est);
  }
  function recKrCharts(cg, est) {
    var tag = function (keys) { return keys.some(function (k) { return est.isDefault[k]; }) ? ' (default Corey)' : ' (entered)'; };
    chartInto(cg, 'rec-krgo', { endLabels: false, title: 'Gas-oil relative permeability' + tag(['sgc', 'sorg', 'no', 'ng', 'kroMax', 'krgMax']),
      subtitle: 'Corey curves against gas saturation, with Swi present', xLabel: 'Gas saturation, Sg (fraction)', yLabel: 'kr', yMinZero: true,
      series: [{ name: 'krg', slot: 2, points: est.kr.gasOil.map(function (q) { return { x: q.sg, y: q.krg }; }) },
               { name: 'kro', slot: 1, points: est.kr.gasOil.map(function (q) { return { x: q.sg, y: q.kro }; }) }],
      fmtX: function (v) { return 'Sg ' + v.toFixed(3); }, fmtY: function (v) { return v.toFixed(3); } });
    chartInto(cg, 'rec-krwo', { endLabels: false, title: 'Water-oil relative permeability' + tag(['swi', 'sorw', 'now', 'nw', 'kroMax', 'krwMax']),
      subtitle: 'Corey curves against water saturation', xLabel: 'Water saturation, Sw (fraction)', yLabel: 'kr', yMinZero: true,
      series: [{ name: 'krw', slot: 3, points: est.kr.waterOil.map(function (q) { return { x: q.sw, y: q.krw }; }) },
               { name: 'kro', slot: 1, points: est.kr.waterOil.map(function (q) { return { x: q.sw, y: q.kro }; }) }],
      fmtX: function (v) { return 'Sw ' + v.toFixed(3); }, fmtY: function (v) { return v.toFixed(3); } });
  }
  function recGasCharts(cg, est) {
    var d = est.depletion, pf = function (x) { return x.toFixed(uu('p').d) + ' ' + label('p'); };
    chartInto(cg, 'rec-pz', { endLabels: false, title: 'p/z against gas recovered', subtitle: 'Volumetric depletion is a straight line on this plot; z from the PVT model',
      xLabel: 'Gas recovered (% of gas in place)', yLabel: 'p/z (' + label('p') + ')', yMinZero: true,
      markers: [{ x: 100 * d.rf, label: 'Abandonment ' + pct(d.rf) }],
      series: [{ name: 'p/z', slot: 2, points: d.curve.map(function (c) { return { x: 100 * c.rf, y: conv('p', c.pz) }; }) }],
      fmtX: function (v) { return v.toFixed(1) + ' % recovered'; }, fmtY: function (v) { return v.toFixed(uu('p').d) + ' ' + label('p'); } });
    chartInto(cg, 'rec-grf', { endLabels: false, title: 'Recovery factor against pressure', subtitle: 'Volumetric depletion from Pi to abandonment',
      xLabel: 'Pressure (' + label('p') + ')', yLabel: 'Recovery (% of gas in place)', yMinZero: true, markers: recMarks(est),
      series: [{ name: 'Depletion', slot: 2, points: d.curve.map(function (c) { return { x: conv('p', c.p), y: 100 * c.rf }; }).reverse() }],
      fmtX: pf, fmtY: function (v) { return v.toFixed(1) + ' %'; } });
    chartInto(cg, 'rec-gz', { endLabels: false, title: 'Gas deviation factor over the depletion', subtitle: 'The z values the p/z line uses',
      xLabel: 'Pressure (' + label('p') + ')', yLabel: 'z (–)',
      series: [{ name: 'z', slot: 2, points: d.curve.map(function (c) { return { x: conv('p', c.p), y: c.z }; }).reverse() }],
      fmtX: pf, fmtY: function (v) { return v.toFixed(4); } });
  }

  function basisCard(r) {
    var b = r.basis, det = document.createElement('details');
    det.className = 'basis-card';
    var sm = document.createElement('summary');
    var t = document.createElement('span'); t.textContent = r.title; t.style.fontWeight = '600';
    var v = document.createElement('span'); v.className = 'basis-val'; v.textContent = r.rf === null ? '–' : pct(r.rf);
    sm.appendChild(t); sm.appendChild(v);
    sm.appendChild(defBadge(b.usesDefaults));
    if (!b.usesDefaults) sm.lastChild.textContent = 'all entered';
    det.appendChild(sm);
    var body = document.createElement('div'); body.className = 'basis-body';
    var ref = document.createElement('p'); ref.className = 'basis-ref';
    ref.textContent = b.method + ' — ' + b.reference + (r.error ? '. ' + r.error : '');
    body.appendChild(ref);
    var c1 = document.createElement('div');
    var h1 = document.createElement('h4'); h1.textContent = 'From the PVT model'; c1.appendChild(h1);
    var dl1 = document.createElement('dl');
    b.pvt.forEach(function (q) {
      var dt = document.createElement('dt'); dt.textContent = q[0];
      var dd = document.createElement('dd'); dd.textContent = q[1];
      dl1.appendChild(dt); dl1.appendChild(dd);
    });
    c1.appendChild(dl1); body.appendChild(c1);
    var c2 = document.createElement('div');
    var h2 = document.createElement('h4'); h2.textContent = 'Rock and economic inputs'; c2.appendChild(h2);
    var dl2 = document.createElement('dl');
    b.rock.forEach(function (q) {
      var dt = document.createElement('dt'); dt.textContent = q.label;
      var dd = document.createElement('dd');
      dd.textContent = recDisp(q.key, q.value) + (Rec.INPUTS[q.key].kind ? ' ' + label(Rec.INPUTS[q.key].kind) : '') + ' ';
      dd.appendChild(defBadge(q.isDefault));
      dl2.appendChild(dt); dl2.appendChild(dd);
    });
    c2.appendChild(dl2); body.appendChild(c2);
    var c3 = document.createElement('div');
    var h3 = document.createElement('h4'); h3.textContent = 'Assumptions'; c3.appendChild(h3);
    var ul = document.createElement('ul');
    b.assumptions.forEach(function (a) { var li = document.createElement('li'); li.textContent = a; ul.appendChild(li); });
    c3.appendChild(ul); body.appendChild(c3);
    det.appendChild(body);
    return det;
  }


  /* ================================================================
   * Samples tab: accepted PVT reports side by side
   * ================================================================ */
  var cmpOpts = (function () {
    var o = null;
    try { o = JSON.parse(localStorage.getItem('pvt.sampleCmp')); } catch (e) { o = null; }
    o = o && typeof o === 'object' ? o : {};
    return { unaccepted: !!o.unaccepted, failed: !!o.failed, logBars: !!o.logBars, hidden: Array.isArray(o.hidden) ? o.hidden : [] };
  })();
  var cmpEnv = {};          /* envelope cache: key -> envelope | null */
  var cmpEnvBusy = false;
  function persistCmp() { try { localStorage.setItem('pvt.sampleCmp', JSON.stringify(cmpOpts)); } catch (e) { /* ignore */ } }
  function slotOf(i) { return (i % 8) + 1; }

  function renderSampleCmp() {
    var host = $('sampleCmpBody');
    if (!host || !Cmp) return;
    if ($('panel-samplecmp').hidden) return;
    host.textContent = '';
    var res = Cmp.collect(reports.list, reportQc, { fluid: fluid, unaccepted: cmpOpts.unaccepted, failed: cmpOpts.failed });
    /* controls */
    var ctl = document.createElement('div'); ctl.className = 'cmp-controls';
    [['unaccepted', 'Include reports not yet accepted'], ['failed', 'Include reports that fail QC']].forEach(function (q) {
      var l = document.createElement('label'); l.className = 'switch';
      var c = document.createElement('input'); c.type = 'checkbox'; c.checked = cmpOpts[q[0]];
      c.addEventListener('change', function () { cmpOpts[q[0]] = c.checked; persistCmp(); renderSampleCmp(); });
      l.appendChild(c); l.appendChild(document.createTextNode(' ' + q[1]));
      ctl.appendChild(l);
    });
    host.appendChild(ctl);
    if (res.excluded.length) {
      host.appendChild(notice('info', 'i', 'Not shown: ' + res.excluded.map(function (x) { return x.name + ' (' + x.why + ')'; }).join('; ') + '.'));
    }
    if (!res.samples.length) {
      host.appendChild(notice('warn', '!', 'No ' + (fluid === 'gas' ? 'gas' : 'oil') + ' reports to compare yet. Enter or import reports on the PVT reports & QC tab and accept the good ones in step 3' +
        (reports.list.length ? ', or tick the boxes above.' : '.')));
      return;
    }
    /* sample chips: colour key and show / hide */
    res.samples.forEach(function (s, i) { s.slot = slotOf(i); });
    var chips = document.createElement('div'); chips.className = 'cmp-chips';
    res.samples.forEach(function (s) {
      var b = document.createElement('button'); b.type = 'button';
      var off = cmpOpts.hidden.indexOf(s.id) >= 0;
      b.className = 'chip' + (off ? ' off' : ' on');
      b.title = (off ? 'Show ' : 'Hide ') + s.name;
      var sw = document.createElement('span'); sw.className = 'cmp-swatch slot-' + s.slot; b.appendChild(sw);
      var dot = document.createElement('span'); dot.className = 'qc-dot ' + s.status;
      dot.textContent = s.status === 'pass' ? '✓' : s.status === 'warn' ? '!' : s.status === 'fail' ? '✕' : '–';
      dot.title = 'QC: ' + s.status + (s.accepted ? ', accepted' : ', not accepted yet');
      b.appendChild(dot);
      b.appendChild(document.createTextNode(s.name + (s.accepted ? '' : ' (not accepted)')));
      b.addEventListener('click', function () {
        var k = cmpOpts.hidden.indexOf(s.id);
        if (k >= 0) cmpOpts.hidden.splice(k, 1); else cmpOpts.hidden.push(s.id);
        persistCmp(); renderSampleCmp();
      });
      chips.appendChild(b);
    });
    host.appendChild(chips);
    var S = res.samples.filter(function (s) { return cmpOpts.hidden.indexOf(s.id) < 0; });
    if (!S.length) { host.appendChild(notice('info', 'i', 'All samples are hidden: click a sample above to show it.')); return; }
    var gas = fluid === 'gas';

    /* 1. compositions */
    cmpHead(host, '1. Compositions', 'Reservoir-fluid composition, mol %' + (gas ? '' : ' (recombined or bottomhole)'));
    var withComp = S.filter(function (s) { return s.composition; });
    if (withComp.length) {
      var lg = document.createElement('label'); lg.className = 'switch'; lg.style.marginBottom = '6px';
      var lc = document.createElement('input'); lc.type = 'checkbox'; lc.checked = cmpOpts.logBars;
      lc.addEventListener('change', function () { cmpOpts.logBars = lc.checked; persistCmp(); renderSampleCmp(); });
      lg.appendChild(lc); lg.appendChild(document.createTextNode(' Logarithmic scale (shows the small components)'));
      host.appendChild(lg);
      host.appendChild(compBars(withComp, res.components, cmpOpts.logBars));
    } else host.appendChild(notice('info', 'i', 'None of these reports has a composition.'));
    var grid1 = document.createElement('div'); grid1.className = 'chart-grid cmp-charts'; host.appendChild(grid1);
    var scn = S.filter(function (s) { return s.scn; });
    if (scn.length && Mud) {
      chartInto(grid1, 'cmp-scn', { title: 'Stock-tank oil by carbon number', subtitle: 'From the mud-contamination test of each report; a clean oil falls on a straight line',
        xLabel: 'Carbon number', yLabel: 'log₁₀ (mol %)', endLabels: false,
        series: scn.map(function (s) {
          var Z = s.scn.reduce(function (a, q) { return a + q.w / Mud.mwOf(q.n); }, 0);
          return { name: s.name, slot: s.slot, points: s.scn.slice(0, -1).map(function (q) { return { x: q.n, y: Math.log(100 * q.w / Mud.mwOf(q.n) / Z) / Math.LN10 }; }) };
        }),
        fmtX: function (v) { return 'C' + Math.round(v); }, fmtY: function (v) { return Number(Math.pow(10, v).toPrecision(3)) + ' mol %'; } });
    }
    if (withComp.length) {
      chartInto(grid1, 'cmp-c7', { title: 'C1 against C7+', subtitle: 'Lighter fluids sit to the upper left; samples of one fluid should cluster',
        xLabel: 'C7+ (mol %)', yLabel: 'C1 (mol %)', endLabels: false,
        series: withComp.map(function (s) { return { name: s.name, slot: s.slot, scatter: true, points: [{ x: s.composition.z['C7+'], y: s.composition.z.C1 }] }; }),
        fmtX: function (v) { return v.toFixed(2); }, fmtY: function (v) { return v.toFixed(2); } });
    }

    /* 2. key properties */
    cmpHead(host, '2. Key properties', 'From each report\'s finalised data' + (gas ? '' : ' (corrected for mud contamination where that test is entered)'));
    host.appendChild(cmpTable(S, gas));

    /* 3. overlays against pressure */
    cmpHead(host, '3. Finalised data against pressure', 'Linked to the pressure cursor like the other charts');
    var grid3 = document.createElement('div'); grid3.className = 'chart-grid cmp-charts'; host.appendChild(grid3);
    var defs = gas ? [['z', 'Gas deviation factor', null], ['mug', 'Gas viscosity', 'mu'], ['bg', 'Gas FVF', 'bg']]
                   : [['rs', 'Solution gas-oil ratio', 'rs'], ['bo', 'Oil formation volume factor', 'bo'], ['muo', 'Oil viscosity', 'mu'], ['z', 'Gas deviation factor', null]];
    defs.forEach(function (d) {
      var ser = S.map(function (s) {
        return { name: s.name, slot: s.slot, points: s.rows.filter(function (r) { return r[d[0]] !== null && r[d[0]] !== undefined && isFinite(r[d[0]]); })
          .map(function (r) { return { x: conv('p', r.p), y: d[2] ? kindConv(d[2], r[d[0]]) : r[d[0]] }; }) };
      }).filter(function (q) { return q.points.length; });
      if (!ser.length) return;
      chartInto(grid3, 'cmp-' + d[0], { title: d[1], subtitle: ser.length + ' sample' + (ser.length > 1 ? 's' : ''), xLabel: 'Pressure (' + label('p') + ')',
        yLabel: d[2] ? kindLabel(d[2]) : 'z (–)', series: ser, endLabels: false, xUnit: label('p'),
        onCursor: function (x) { setCursor(uu('p').inv(x), 'chart'); },
        fmtX: function (v) { return v.toFixed(uu('p').d); },
        fmtY: function (v) { var dg = d[2] ? kindDigits(d[2]) : 4; return dg < 0 ? v.toExponential(3) : v.toFixed(dg); } });
    });

    /* 4. phase envelopes */
    cmpHead(host, '4. Phase envelopes', 'Peng-Robinson from each composition' + (gas ? '' : ', C1-C7+ interaction matched to the report\'s bubble point') +
      '; dots mark reservoir temperature and pressure');
    var envHost = document.createElement('div'); envHost.className = 'chart-grid cmp-charts'; host.appendChild(envHost);
    cmpEnvelopes(envHost, withComp, gas);

    /* 5. trends */
    cmpHead(host, '5. Trends with depth and with each other', 'Dashed: least-squares line through the samples shown; a sample far off it is flagged under the chart');
    var grid5 = document.createElement('div'); grid5.className = 'chart-grid cmp-charts'; host.appendChild(grid5);
    var tdefs = gas
      ? [['depth', 'cgr', 'CGR against depth', 'Depth (ft)', 'CGR (STB/MMscf)'], ['depth', 'c1', 'Methane against depth', 'Depth (ft)', 'C1 (mol %)'],
         ['depth', 'gammaG', 'Separator-gas gravity against depth', 'Depth (ft)', 'Gas gravity (air = 1)']]
      : [['depth', 'pb', 'Bubble point against depth', 'Depth (ft)', 'Pb (' + label('p') + ')'], ['depth', 'rsb', 'Rsb against depth', 'Depth (ft)', 'Rsb (' + label('rs') + ')'],
         ['rsb', 'pb', 'Bubble point against Rsb', 'Rsb (' + label('rs') + ')', 'Pb (' + label('p') + ')'], ['depth', 'api', 'Oil gravity against depth', 'Depth (ft)', 'API']];
    tdefs.forEach(function (t) { cmpTrend(grid5, S, t, gas); });
  }

  function cmpHead(host, title, sub) {
    var d = document.createElement('div'); d.className = 'cmp-section';
    var h = document.createElement('h3'); h.textContent = title; d.appendChild(h);
    var p = document.createElement('p'); p.className = 'hint'; p.textContent = sub; d.appendChild(p);
    host.appendChild(d);
  }

  /* Grouped bars: one group per component, one bar per sample. */
  function compBars(S, comps, logScale) {
    var box = document.createElement('div'); box.className = 'cmp-bars chart';
    var head = document.createElement('div'); head.className = 'chart-head';
    var h = document.createElement('h3'); h.textContent = 'Composition by component'; head.appendChild(h);
    var sub = document.createElement('p'); sub.className = 'chart-sub'; sub.textContent = 'mol %, normalised to 100' + (logScale ? ', logarithmic scale' : ''); head.appendChild(sub);
    box.appendChild(head);
    var plot = document.createElement('div'); plot.className = 'chart-plot'; box.appendChild(plot);
    var W = 900, Hh = 280, ML = 52, MR = 12, MT = 14, MB = 34, n = comps.length, k = S.length;
    var NS = 'http://www.w3.org/2000/svg', mk = function (t, a) { var e = document.createElementNS(NS, t); for (var q in a) e.setAttribute(q, a[q]); return e; };
    var svg = mk('svg', { viewBox: '0 0 ' + W + ' ' + Hh, role: 'img', 'aria-label': 'Composition by component for ' + k + ' samples' });
    var vmax = 0, vmin = Infinity;
    S.forEach(function (s) { comps.forEach(function (c) { var v = s.composition.z[c]; if (v > vmax) vmax = v; if (v > 0 && v < vmin) vmin = v; }); });
    var lo = logScale ? Math.pow(10, Math.floor(Math.log(Math.max(vmin, 1e-3)) / Math.LN10)) : 0;
    var hi = logScale ? Math.pow(10, Math.ceil(Math.log(vmax) / Math.LN10)) : Math.ceil(vmax / 10) * 10;
    var y = function (v) {
      var f = logScale ? (Math.log(Math.max(v, lo)) - Math.log(lo)) / (Math.log(hi) - Math.log(lo)) : v / hi;
      return MT + (Hh - MT - MB) * (1 - f);
    };
    var ticks = [];
    if (logScale) for (var t = lo; t <= hi * 1.0001; t *= 10) ticks.push(t);
    else for (var t2 = 0; t2 <= hi + 1e-9; t2 += hi / 5) ticks.push(t2);
    ticks.forEach(function (t3) {
      svg.appendChild(mk('line', { class: 'grid', x1: ML, x2: W - MR, y1: y(t3), y2: y(t3) }));
      var tx = mk('text', { class: 'tick', x: ML - 6, y: y(t3) + 4, 'text-anchor': 'end' });
      tx.textContent = logScale ? String(t3 < 1 ? +t3.toPrecision(1) : t3) : String(+t3.toFixed(1));
      svg.appendChild(tx);
    });
    var gw = (W - ML - MR) / n, bw = Math.max(2, Math.min(18, (gw - 8) / k));
    var tip = document.createElement('div'); tip.className = 'chart-tip'; tip.hidden = true;
    comps.forEach(function (c, i) {
      var gx = ML + gw * i + (gw - bw * k) / 2;
      S.forEach(function (s, j) {
        var v = s.composition.z[c];
        var r = mk('rect', { class: 'cmp-bar slot-' + s.slot, x: gx + j * bw, width: Math.max(1, bw - 1), y: y(v), height: Math.max(0, y(logScale ? lo : 0) - y(v)) });
        r.addEventListener('pointerenter', function () {
          tip.textContent = '';
          var hd = document.createElement('div'); hd.className = 'tip-head'; hd.textContent = c; tip.appendChild(hd);
          S.forEach(function (s2) {
            var row = document.createElement('div'); row.className = 'tip-row';
            var key = document.createElement('span'); key.className = 'cmp-swatch slot-' + s2.slot; row.appendChild(key);
            var st = document.createElement('strong'); st.textContent = s2.composition.z[c].toFixed(3) + ' %'; row.appendChild(st);
            var nm = document.createElement('span'); nm.className = 'tip-name'; nm.textContent = s2.name; row.appendChild(nm);
            tip.appendChild(row);
          });
          var px = (gx / W) * plot.clientWidth;
          tip.style.left = Math.max(4, Math.min(plot.clientWidth - 200, px + 10)) + 'px'; tip.style.top = '8px';
          tip.hidden = false;
        });
        r.addEventListener('pointerleave', function () { tip.hidden = true; });
        svg.appendChild(r);
      });
      var lb = mk('text', { class: 'tick', x: ML + gw * (i + 0.5), y: Hh - MB + 16, 'text-anchor': 'middle' });
      lb.textContent = c; svg.appendChild(lb);
    });
    svg.appendChild(mk('line', { class: 'axis', x1: ML, x2: W - MR, y1: y(logScale ? lo : 0), y2: y(logScale ? lo : 0) }));
    var yl = mk('text', { class: 'axis-label', x: 12, y: MT + (Hh - MT - MB) / 2, 'text-anchor': 'middle', transform: 'rotate(-90 12 ' + (MT + (Hh - MT - MB) / 2) + ')' });
    yl.textContent = 'mol %'; svg.appendChild(yl);
    plot.appendChild(svg); plot.appendChild(tip);
    var leg = document.createElement('ul'); leg.className = 'legend';
    S.forEach(function (s) {
      var li = document.createElement('li');
      var sw = document.createElement('span'); sw.className = 'cmp-swatch slot-' + s.slot; li.appendChild(sw);
      li.appendChild(document.createTextNode(s.name)); leg.appendChild(li);
    });
    box.appendChild(leg);
    return box;
  }

  function cmpTable(S, gas) {
    var cols = gas
      ? [['Depth', 'len', function (s) { return s.depth; }], ['P res', 'p', function (s) { return s.pRes; }], ['T res', 'T', function (s) { return s.tempF; }],
         ['Gas gravity', null, function (s) { return s.props.gammaG; }, 3], ['CGR', 'cgr', function (s) { return s.props.cgr; }],
         ['Condensate API', null, function (s) { return s.props.apiC; }, 1], ['z at P res', null, function (s) { return s.props.zRes; }, 4],
         ['μg at P res', 'mu', function (s) { return s.props.mugRes; }], ['C1 mol %', null, function (s) { return s.composition ? s.composition.z.C1 : null; }, 2],
         ['C7+ mol %', null, function (s) { return s.composition ? s.composition.z['C7+'] : null; }, 2],
         ['C7+ MW', null, function (s) { return s.props.mw7; }, 0], ['C7+ SG', null, function (s) { return s.props.sg7; }, 3]]
      : [['Depth', 'len', function (s) { return s.depth; }], ['P res', 'p', function (s) { return s.pRes; }], ['T res', 'T', function (s) { return s.tempF; }],
         ['Pb', 'p', function (s) { return s.props.pb; }], ['Rsb', 'rs', function (s) { return s.props.rsb; }], ['API', null, function (s) { return s.props.api; }, 1],
         ['Bob', 'bo', function (s) { return s.props.bob; }], ['μob', 'mu', function (s) { return s.props.muob; }], ['μod', 'mu', function (s) { return s.props.muod; }],
         ['Gas gravity', null, function (s) { return s.props.gammaG; }, 3],
         ['C1 mol %', null, function (s) { return s.composition ? s.composition.z.C1 : null; }, 2],
         ['C7+ mol %', null, function (s) { return s.composition ? s.composition.z['C7+'] : null; }, 2],
         ['C7+ MW', null, function (s) { return s.props.mw7; }, 0], ['C7+ SG', null, function (s) { return s.props.sg7; }, 3],
         ['Mud filtrate', null, function (s) { return s.props.mudPct; }, 1, 'wt %']];
    var wrap = document.createElement('div'); wrap.className = 'table-wrap'; wrap.style.marginBottom = '6px';
    var tbl = document.createElement('table'); tbl.className = 'cmp-table';
    var thd = document.createElement('thead'), hr = document.createElement('tr');
    var th0 = document.createElement('th'); th0.textContent = 'Sample'; hr.appendChild(th0);
    var thq = document.createElement('th'); thq.textContent = 'QC'; hr.appendChild(thq);
    cols.forEach(function (c) { var th = document.createElement('th'); th.textContent = c[0] + (c[1] ? ' (' + label(c[1]) + ')' : c[4] ? ' (' + c[4] + ')' : ''); hr.appendChild(th); });
    thd.appendChild(hr); tbl.appendChild(thd);
    var tb = document.createElement('tbody');
    S.forEach(function (s) {
      var tr = document.createElement('tr');
      var td0 = document.createElement('td');
      var sw = document.createElement('span'); sw.className = 'cmp-swatch slot-' + s.slot; sw.style.marginRight = '6px'; td0.appendChild(sw);
      td0.appendChild(document.createTextNode(s.name)); tr.appendChild(td0);
      var tq = document.createElement('td'); tq.textContent = s.status + (s.accepted ? '' : ' (not accepted)'); tr.appendChild(tq);
      cols.forEach(function (c) {
        var td = document.createElement('td'), v = c[2](s);
        td.textContent = v === null || v === undefined || !isFinite(v) ? '–' : c[1] ? fmt(c[1], v) : v.toFixed(c[3] === undefined ? 2 : c[3]);
        tr.appendChild(td);
      });
      tb.appendChild(tr);
    });
    tbl.appendChild(tb); wrap.appendChild(tbl);
    return wrap;
  }

  /* Envelopes are a few hundred ms each: computed one at a time after the
     tab draws, cached by composition, and the chart redrawn as they land. */
  function cmpEnvKey(s) { return JSON.stringify([s.fluid, s.composition, s.tempF, s.props.pb || null, s.id]); }
  function cmpEnvelopes(host, S, gas) {
    if (!Eos || !S.length) { host.appendChild(notice('info', 'i', 'Phase envelopes need a composition with the C7+ MW and SG.')); return; }
    var rep = function (s) { return repById(s.id); };
    var ready = [], pending = [];
    S.forEach(function (s) {
      var r = rep(s), comp = r && repApi(r).eosComposition(r);
      if (!comp) return;
      var k = cmpEnvKey(s);
      if (k in cmpEnv) { if (cmpEnv[k]) ready.push({ s: s, e: cmpEnv[k] }); }
      else pending.push({ s: s, comp: comp, k: k });
    });
    if (ready.length) {
      var ser = [];
      ready.forEach(function (o) {
        var e = o.e, pts = e.bubble.concat(e.dew.slice(1)).map(function (q) { return { x: conv('T', q.t), y: conv('p', q.p) }; });
        ser.push({ name: o.s.name, slot: o.s.slot, points: pts });
        if (o.s.tempF !== null && o.s.pRes !== null) ser.push({ name: o.s.name + ' reservoir', slot: o.s.slot, scatter: true, legend: false, points: [{ x: conv('T', o.s.tempF), y: conv('p', o.s.pRes) }] });
      });
      chartInto(host, 'cmp-env', { title: 'Phase envelopes', subtitle: ready.length + ' of ' + (ready.length + pending.length) + ' computed' + (pending.length ? ', the rest follow' : ''),
        xLabel: 'Temperature (' + label('T') + ')', yLabel: 'Pressure (' + label('p') + ')', series: ser, endLabels: false, yMinZero: true,
        fmtX: function (v) { return v.toFixed(0) + ' ' + label('T'); }, fmtY: function (v) { return v.toFixed(uu('p').d) + ' ' + label('p'); } });
    } else if (pending.length) {
      host.appendChild(notice('info', 'i', 'Computing ' + pending.length + ' phase envelope' + (pending.length > 1 ? 's' : '') + '…'));
    } else host.appendChild(notice('info', 'i', 'Phase envelopes need a composition with the C7+ MW and SG.'));
    if (pending.length && !cmpEnvBusy) {
      cmpEnvBusy = true;
      setTimeout(function () {
        var o = pending[0];
        cmpEnv[o.k] = cmpEnvCompute(o.s, o.comp);
        cmpEnvBusy = false;
        if (!$('panel-samplecmp').hidden) renderSampleCmp();
      }, 30);
    }
  }

  function cmpEnvCompute(s, comp) {
    var env = null;
    try {
      if (s.fluid === 'oil') {
        var mt = s.props.pb ? Eos.matchPb(comp, s.tempF, s.props.pb) : null;
        var mx = Eos.mixture(Object.assign({}, comp, mt && mt.kPlus !== undefined ? { kPlus: mt.kPlus } : {}));
        env = mx && Eos.envelope(mx, { tMin: 0, pMax: 12000 });
      } else {
        var mg = Eos.mixture(comp);
        env = mg && Eos.envelope(mg, { pMax: 10000 });
      }
    } catch (e) { env = null; }
    return env && env.bubble && env.dew ? env : null;
  }

  /* The comparison for the PDF: the samples the Samples tab shows (same
     ticks, same hidden samples, same colours), with their envelopes -
     computed now if the tab has not done so yet. */
  var SLOT_HEX = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#4a3aa7', '#e34948'];
  function cmpForReport() {
    if (!Cmp || effectiveMode() === 'none') return null;
    var res = Cmp.collect(reports.list, reportQc, { fluid: fluid, unaccepted: cmpOpts.unaccepted, failed: cmpOpts.failed });
    res.samples.forEach(function (s, i) { s.color = SLOT_HEX[i % 8]; });
    res.samples = res.samples.filter(function (s) { return cmpOpts.hidden.indexOf(s.id) < 0; });
    if (!res.samples.length) return null;
    res.opts = { unaccepted: cmpOpts.unaccepted, failed: cmpOpts.failed };
    res.envelopes = [];
    if (Eos) res.samples.forEach(function (s) {
      if (!s.composition) return;
      var r = repById(s.id), comp = r && repApi(r).eosComposition(r);
      if (!comp) return;
      var k = cmpEnvKey(s);
      if (!(k in cmpEnv)) cmpEnv[k] = cmpEnvCompute(s, comp);
      var e = cmpEnv[k];
      if (!e) return;
      res.envelopes.push({ name: s.name, color: s.color, points: e.bubble.concat(e.dew.slice(1)),
                           res: s.tempF !== null && s.pRes !== null ? { t: s.tempF, p: s.pRes } : null });
    });
    return res;
  }

  function cmpVal(s, key) {
    if (key === 'depth') return s.depth;
    if (key === 'c1') return s.composition ? s.composition.z.C1 : null;
    return s.props[key] !== undefined ? s.props[key] : null;
  }
  function cmpConv(key, v) {
    if (v === null) return null;
    if (key === 'depth') return v;
    if (key === 'pb') return conv('p', v);
    if (key === 'rsb') return conv('rs', v);
    if (key === 'cgr') return conv('cgr', v);
    return v;
  }
  function cmpTrend(grid, S, t, gas) {
    var pts = S.map(function (s) { return { s: s, x: cmpConv(t[0], cmpVal(s, t[0])), y: cmpConv(t[1], cmpVal(s, t[1])) }; })
      .filter(function (q) { return q.x !== null && q.y !== null && isFinite(q.x) && isFinite(q.y); });
    if (!pts.length) return;
    var ser = pts.map(function (q) { return { name: q.s.name, slot: q.s.slot, scatter: true, points: [{ x: q.x, y: q.y }] }; });
    var tr = Cmp.trend(pts), flag = [];
    if (tr) {
      var xs = pts.map(function (q) { return q.x; }), x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs);
      ser.unshift({ name: 'Trend (R² ' + tr.r2.toFixed(2) + ')', slot: 7, dashed: true, points: [{ x: x0, y: tr.a + tr.b * x0 }, { x: x1, y: tr.a + tr.b * x1 }] });
      if (pts.length >= 4) pts.forEach(function (q, i) { if (Math.abs(tr.resid[i]) > 2 * tr.sd) flag.push(q.s.name); });
    }
    var wrap = document.createElement('div'); grid.appendChild(wrap);
    var dk = t[0] === 'depth' ? 'len' : null;
    chartInto(wrap, 'cmp-t-' + t[0] + '-' + t[1], { title: t[2], subtitle: pts.length < 3 ? 'A trend line needs three samples' : flag.length ? 'Off the trend: ' + flag.join(', ') : 'No sample is more than two standard deviations off the line',
      xLabel: t[0] === 'depth' ? 'Depth (' + label('len') + ')' : t[3], yLabel: t[4], series: ser, endLabels: false,
      fmtX: function (v) { return v.toFixed(0); }, fmtY: function (v) { return v.toFixed(t[1] === 'gammaG' ? 3 : t[1] === 'api' || t[1] === 'c1' ? 1 : 0); } });
    if (dk) { /* depth is stored in ft; show the chosen unit */
      ser.forEach(function (q) { q.points.forEach(function (p) { p.x = conv('len', p.x); }); });
      charts['cmp-t-' + t[0] + '-' + t[1]].update(charts['cmp-t-' + t[0] + '-' + t[1]].opts);
    }
  }


  /* ================================================================
   * EOS study (optional): characterise, simulate, regress, publish
   * ================================================================ */
  var eosState = (function () {
    var o = null;
    try { o = JSON.parse(localStorage.getItem('pvt.eos')); } catch (e) { o = null; }
    o = o && typeof o === 'object' ? o : {};
    return { source: typeof o.source === 'string' ? o.source : '', text: typeof o.text === 'string' ? o.text : '',
             opts: o.opts && typeof o.opts === 'object' ? o.opts : {}, tune: o.tune && typeof o.tune === 'object' ? o.tune : null,
             params: Array.isArray(o.params) ? o.params : null, fit: o.fit || null, tuneSig: typeof o.tuneSig === 'string' ? o.tuneSig : '' };
  })();
  var eosCache = { key: null };    /* rebuilt whenever the fluid, options or tune change */
  function persistEos() { try { localStorage.setItem('pvt.eos', JSON.stringify(eosState)); } catch (e) { /* ignore */ } }

  /* A report as an EOS fluid: its composition (C7+ as the plus fraction) and lab data. */
  function eosFluidFromReport(rep) {
    var comp = repApi(rep).eosComposition(rep);
    if (!comp) return null;
    var q = reportQc(rep), fin = q.final || {}, f = fin.fluid || {};
    var rows = comp.rows.map(function (r) { return { c: r.c === 'C7+' ? 'C7+' : r.c, z: r.z, mw: r.c === 'C7+' ? comp.mw7 : null, sg: r.c === 'C7+' ? comp.sg7 : null }; });
    var lab = {};
    if (fin.pb) lab.psat = fin.pb;
    if (rep.cce && rep.cce.rows) lab.cce = rep.cce.rows.filter(function (r) { return r.use !== false && r.p > 0 && r.v > 0; }).map(function (r) { return { p: r.p, relV: r.v }; });
    if (rep.dl && rep.dl.rows) lab.dl = rep.dl.rows.filter(function (r) { return r.use !== false && r.p > 15 && (r.rs > 0 || r.bo > 0); }).map(function (r) { return { p: r.p, rsd: r.rs, bod: r.bo }; });
    if (rep.visc && rep.visc.rows) lab.visc = rep.visc.rows.filter(function (r) { return r.use !== false && r.p > 0 && r.muo > 0; }).map(function (r) { return { p: r.p, muo: r.muo }; });
    var t = rep.sep && rep.sep.tests ? rep.sep.tests[rep.sep.pick || 0] : null, stages = [];
    if (t && t.stages) t.stages.forEach(function (s) { if (s.p > 15 && s.t !== null && s.t !== undefined) stages.push([s.p, s.t]); });
    if (t) { var gor = 0; (t.stages || []).forEach(function (s) { if (s.gor > 0) gor += s.gor; }); lab.sep = { gor: gor || null, bo: t.bofb || null, api: t.api || null }; }
    return { name: rep.name, type: rep.fluid === 'gas' ? 'gas' : 'oil', tempF: f.tempF || rep.tempF, pRes: rep.sampling ? rep.sampling.pRes : null,
             sep: stages.length ? { stages: stages.filter(function (s) { return s[0] > 20; }) } : null, rows: rows, lab: lab };
  }
  /* Accepted reports with a usable composition, best first: QC, then tests on file. */
  function eosReportChoices() {
    var rank = { pass: 0, warn: 1, na: 2, fail: 3 };
    return reports.list.filter(function (r) { return r.final && repApi(r).eosComposition(r); }).map(function (r) {
      var q = reportQc(r), tests = ['cce', 'dl', 'visc'].filter(function (k) { return r[k] && r[k].rows && r[k].rows.length; }).length;
      return { rep: r, status: q.status, score: (rank[q.status] === undefined ? 2 : rank[q.status]) * 10 - tests };
    }).sort(function (a, b) { return a.score - b.score; });
  }
  function eosCompText(f) {
    return f.rows.map(function (r) { return [r.c, r.z].concat(r.mw ? [r.mw, r.sg] : []).join(', '); }).join('\n');
  }
  function eosParseText(t) {
    var rows = [], ignored = [];
    String(t || '').split(/\r?\n/).forEach(function (line) {
      if (!line.trim()) return;
      var c = line.split(/[,;\t]+/).map(function (x) { return x.trim(); });
      if (!c[0] || !EM.parseName(c[0]) || !isFinite(parseFloat(c[1]))) { ignored.push(line.trim()); return; }
      rows.push({ c: c[0], z: parseFloat(c[1]), mw: c[2] ? parseFloat(c[2]) : null, sg: c[3] ? parseFloat(c[3]) : null });
    });
    return { rows: rows, ignored: ignored };
  }
  /* The fluid the study works on: the chosen source, with the edited composition. */
  function eosFluid() {
    var src = eosState.source, f = null;
    if (/^syn:/.test(src)) f = EM.synthetic(src.slice(4));
    else if (/^rep:/.test(src)) { var r = repById(src.slice(4)); f = r ? eosFluidFromReport(r) : null; }
    if (!f) {
      var ch = eosReportChoices();
      if (ch.length) { eosState.source = 'rep:' + ch[0].rep.id; f = eosFluidFromReport(ch[0].rep); }
      else { eosState.source = 'syn:blackOil'; f = EM.synthetic('blackOil'); }
      /* the edit and the tune belonged to the fluid that is gone */
      if (src) { eosState.text = ''; eosState.tune = null; eosState.fit = null; }
    }
    f.ignored = [];
    if (eosState.text) { var p = eosParseText(eosState.text); if (p.rows.length) f.rows = p.rows; f.ignored = p.ignored; }
    return f;
  }

  function renderEos() {
    var host = $('eosBody');
    if (!host || !EM || $('panel-eos').hidden) return;
    host.textContent = '';
    var f = eosFluid();
    /* step 1: source and composition */
    var s1 = eosStep(host, 1, 'Fluid and composition', 'The best accepted PVT report with a composition is chosen by default; the synthetic fluids carry synthetic laboratory data for trying the study out.');
    var sel = document.createElement('select'); sel.style.maxWidth = '460px';
    var opts = [];
    eosReportChoices().forEach(function (c, i) { opts.push(['rep:' + c.rep.id, (i === 0 ? '★ ' : '') + c.rep.name + ' (QC ' + c.status + (i === 0 ? ', best' : '') + ')']); });
    opts.push(['syn:blackOil', 'Synthetic black oil (synthetic lab data)'], ['syn:volatile', 'Synthetic volatile oil (synthetic lab data)'], ['syn:condensate', 'Synthetic gas condensate (synthetic lab data)']);
    opts.forEach(function (o) { var op = document.createElement('option'); op.value = o[0]; op.textContent = o[1]; sel.appendChild(op); });
    sel.value = eosState.source;
    sel.addEventListener('change', function () { eosState.source = sel.value; eosState.text = ''; eosState.tune = null; eosState.fit = null; persistEos(); renderEos(); });
    s1.appendChild(labelled('Study fluid', sel));
    if (/^syn:/.test(eosState.source)) s1.appendChild(notice('warn', '!', 'Synthetic fluid: its laboratory data were generated for testing the study, not measured.'));
    var row = document.createElement('div'); row.className = 'eos-two';
    var ta = document.createElement('textarea'); ta.className = 'eos-comp'; ta.rows = 12; ta.spellcheck = false;
    ta.value = eosState.text || eosCompText(f);
    ta.setAttribute('aria-label', 'Composition: component, mol %, and MW, SG for the plus fraction');
    ta.addEventListener('change', function () { eosState.text = ta.value; eosState.tune = null; eosState.fit = null; persistEos(); renderEos(); });
    var lt = document.createElement('div');
    var hl = document.createElement('p'); hl.className = 'hint';
    hl.textContent = 'One component per line: name, mol %, and for the plus fraction (e.g. C20+) its MW and SG. Paste from a spreadsheet; ' +
      'single carbon numbers C7, C8 ... are kept as measured.';
    lt.appendChild(hl); lt.appendChild(ta);
    if (f.ignored.length) lt.appendChild(notice('warn', '!', 'Lines not read (unknown component or no mol %): ' + f.ignored.join(' | ')));
    var total = f.rows.reduce(function (a, r) { return a + r.z; }, 0);
    if (Math.abs(total - 100) > 2) lt.appendChild(notice('warn', '!', 'The composition adds up to ' + total.toFixed(2) + ' mol %; it is normalised to 100.'));
    var reset = document.createElement('button'); reset.type = 'button'; reset.className = 'ghost'; reset.textContent = 'Reset to the source composition';
    reset.addEventListener('click', function () { eosState.text = ''; eosState.tune = null; eosState.fit = null; persistEos(); renderEos(); });
    lt.appendChild(reset);
    row.appendChild(lt);
    var info = document.createElement('div');
    var dl0 = document.createElement('dl'); dl0.className = 'readout';
    [['Fluid type', f.type === 'gas' ? 'Gas / gas condensate' : f.type === 'volatile' ? 'Volatile oil' : 'Oil'], ['Reservoir temperature', fmt('T', f.tempF) + ' ' + label('T')],
     ['Reservoir pressure', f.pRes ? fmt('p', f.pRes) + ' ' + label('p') : '–'],
     ['Separator train', (f.sep && f.sep.stages ? f.sep.stages : [[114.7, 80]]).map(function (s) { return fmt('p', s[0]) + ' ' + label('p') + ' / ' + fmt('T', s[1]) + ' ' + label('T'); }).join(' → ') + ' → stock tank'],
     ['Laboratory data', ['psat', 'cce', 'dl', 'sep', 'cvd', 'visc'].filter(function (k) { var v = f.lab[k]; return v && (!Array.isArray(v) || v.length); })
       .map(function (k) { return { psat: 'Psat', cce: 'CCE', dl: 'DL', sep: 'separator test', cvd: 'CVD', visc: 'viscosity' }[k]; }).join(', ') || 'none']].forEach(function (q) {
      var dt = document.createElement('dt'); dt.textContent = q[0]; var dd = document.createElement('dd'); dd.textContent = q[1]; dl0.appendChild(dt); dl0.appendChild(dd);
    });
    info.appendChild(dl0); row.appendChild(info);
    s1.appendChild(row);

    /* step 2: characterisation */
    var s2 = eosStep(host, 2, 'Characterisation', 'Split the plus fraction, assign critical properties, lump, and set the interaction coefficients and volume shifts.');
    var o = {}; for (var k in EM.DEFAULTS) o[k] = eosState.opts[k] !== undefined ? eosState.opts[k] : EM.DEFAULTS[k];
    var set = document.createElement('div'); set.className = 'rep-settings';
    var chg = function (key) { return function (v) { eosState.opts[key] = v; eosState.tune = null; eosState.fit = null; persistEos(); renderEos(); }; };
    set.appendChild(eosSelect('Equation of state', o.eos, [['PR78', 'Peng-Robinson (1978)'], ['SRK', 'Soave-Redlich-Kwong']], chg('eos')));
    set.appendChild(eosSelect('Plus-fraction splitting', o.split, [['whitson', 'Whitson gamma distribution'], ['pedersen', 'Pedersen exponential']], chg('split')));
    set.appendChild(eosSelect('Critical properties', o.crit, [['keslerLee', 'Kesler-Lee (1976)'], ['riaziDaubert', 'Riazi-Daubert (1980)']], chg('crit')));
    set.appendChild(eosSelect('Components after lumping', String(o.nComp), [6, 7, 8, 9, 10, 11, 12].map(function (n) { return [String(n), n + ' components']; }), function (v) { chg('nComp')(+v); }));
    set.appendChild(eosSelect('Gamma shape α (Whitson)', String(o.alpha), [['0.5', '0.5'], ['0.75', '0.75'], ['1', '1 (exponential)'], ['1.5', '1.5'], ['2', '2']], function (v) { chg('alpha')(+v); }));
    var bx = document.createElement('div'); bx.className = 'rep-boxes';
    bx.appendChild(eosCheck('Volume shift (Péneloux)', o.shift, chg('shift')));
    set.appendChild(bx);
    s2.appendChild(set);
    var m0 = EM.characterize(f, o);
    if (m0.errors) { m0.errors.forEach(function (e) { s2.appendChild(notice('error', '!', e)); }); return; }
    /* a tune is only valid for the data it was regressed to */
    var sig = JSON.stringify([f.rows, f.tempF, f.sep, o, f.lab]);
    if (eosState.tune && eosState.tuneSig !== sig) {
      eosState.tune = null; eosState.fit = null; persistEos();
      s2.appendChild(notice('info', 'i', 'The fluid or its laboratory data changed since the last regression, so the tuned parameters were dropped. Run the regression again.'));
    }
    var key = JSON.stringify([sig, f.pRes, eosState.tune]);
    if (eosCache.key !== key) {
      var t = eosState.tune ? EM.withTune(m0, eosState.tune) : null;
      eosCache = { key: key, base: m0, sim: EM.simulate(m0), tuned: t, simT: t ? EM.simulate(t) : null };
    }
    var C = eosCache, M = C.tuned || C.base;
    s2.appendChild(eosCompTable(M));
    var cg2 = document.createElement('div'); cg2.className = 'chart-grid cmp-charts'; s2.appendChild(cg2);
    eosSplitChart(cg2, m0, f);
    eosBipTable(s2, M);

    /* step 3: simulated lab tests */
    var s3 = eosStep(host, 3, 'Laboratory tests simulated', eosState.tune ? 'Tuned EOS (solid) against the untuned EOS (dashed) and the laboratory data (circles).' : 'Untuned EOS (lines) against the laboratory data (circles).');
    var sim = eosCache.simT || eosCache.sim;
    if (sim.error) { s3.appendChild(notice('error', '!', sim.error)); return; }
    var tiles = document.createElement('div'); tiles.className = 'tiles rep-tiles';
    tile(tiles, sim.kind === 'bubble' ? 'Bubble point (EOS)' : 'Dew point (EOS)', fmt('p', sim.psat), label('p'), true);
    if (f.lab.psat) tile(tiles, 'Laboratory saturation pressure', fmt('p', f.lab.psat), label('p'));
    if (sim.kind === 'bubble') {
      tile(tiles, 'Separator GOR', fmt('rs', sim.sep.gor), label('rs')); tile(tiles, 'Bo at Psat', sim.sep.bo ? sim.sep.bo.toFixed(4) : '–', label('bo')); tile(tiles, 'Stock-tank oil', sim.sep.api ? sim.sep.api.toFixed(1) : '–', '°API');
    } else {
      tile(tiles, 'Condensate-gas ratio', fmt('cgr', sim.sep.cgr), label('cgr')); tile(tiles, 'Condensate', sim.sep.api ? sim.sep.api.toFixed(1) : '–', '°API');
      tile(tiles, 'Maximum liquid dropout (CVD)', sim.cvd ? (100 * Math.max.apply(null, sim.cvd.rows.map(function (r) { return r.dropout; }))).toFixed(1) : '–', '% of Vsat');
    }
    s3.appendChild(tiles);
    var cmp0 = EM.compare(eosCache.sim, f.lab), cmpT = eosCache.simT ? EM.compare(eosCache.simT, f.lab) : null;
    if (cmp0.items.length) s3.appendChild(eosFitTable(cmp0, cmpT));
    else s3.appendChild(notice('info', 'i', 'No laboratory data to compare with: the simulated tests are shown on their own.'));
    var cg3 = document.createElement('div'); cg3.className = 'chart-grid cmp-charts'; s3.appendChild(cg3);
    eosTestCharts(cg3, eosCache.sim, eosCache.simT, f);
    eosStudyEnvelope(cg3, f);
    eosPhase3D(s3, f);

    /* step 4: regression */
    var s4 = eosStep(host, 4, 'Regression', 'Guided, in stages: saturation pressure (C1-heavy interaction), then volumetrics (heavy Tc, ω, volume shift with the interaction), then viscosity (heavy Vc). Untick a parameter to hold it.');
    var use = eosState.params || Object.keys(EM.PARAMS);
    var pb = document.createElement('div'); pb.className = 'rep-boxes'; pb.style.gridTemplateColumns = 'repeat(auto-fill, minmax(260px, 1fr))'; pb.style.display = 'grid';
    Object.keys(EM.PARAMS).forEach(function (pk) {
      pb.appendChild(eosCheck(EM.PARAMS[pk].label + ' (stage ' + EM.PARAMS[pk].stage + ')', use.indexOf(pk) >= 0, function (v) {
        var u = (eosState.params || Object.keys(EM.PARAMS)).slice(), i = u.indexOf(pk);
        if (v && i < 0) u.push(pk); if (!v && i >= 0) u.splice(i, 1);
        eosState.params = u; persistEos();
      }));
    });
    s4.appendChild(pb);
    var bar = document.createElement('div'); bar.className = 'export-bar'; bar.style.marginTop = '8px';
    var go = document.createElement('button'); go.type = 'button'; go.className = 'primary'; go.textContent = eosState.tune ? 'Run the regression again' : 'Run the regression';
    var st = document.createElement('span'); st.className = 'hint'; st.setAttribute('role', 'status');
    go.disabled = !cmp0.items.length;
    if (!cmp0.items.length) st.textContent = 'Needs laboratory data to regress to.';
    go.addEventListener('click', function () {
      go.disabled = true; st.textContent = 'Regressing… (a few seconds)';
      setTimeout(function () {
        if (eosCache !== C) return;               /* the study changed meanwhile */
        try {
          var r = EM.regress(C.base, f.lab, { params: eosState.params || Object.keys(EM.PARAMS) });
          eosState.tune = r.tune; eosState.tuneSig = sig; eosState.fit = { before: r.before.aare, after: r.after.aare, stages: r.stages.map(function (x) { return x.stage; }), atBound: r.atBound };
          persistEos(); renderEos();
        } catch (e) { st.textContent = 'The regression failed: ' + e.message; go.disabled = false; }
      }, 30);
    });
    bar.appendChild(go);
    if (eosState.tune) {
      var undo = document.createElement('button'); undo.type = 'button'; undo.textContent = 'Back to the untuned EOS';
      undo.addEventListener('click', function () { eosState.tune = null; eosState.fit = null; persistEos(); renderEos(); });
      bar.appendChild(undo);
    }
    bar.appendChild(st);
    s4.appendChild(bar);
    if (eosState.tune) {
      var fit = eosState.fit || {};
      s4.appendChild(notice(fit.atBound && fit.atBound.length ? 'warn' : 'ok', fit.atBound && fit.atBound.length ? '!' : '✓',
        'Average error ' + (fit.before !== undefined && fit.before !== null ? (100 * fit.before).toFixed(2) + ' % untuned → ' : '') + (fit.after !== undefined && fit.after !== null ? (100 * fit.after).toFixed(2) + ' % tuned' : '') +
        (fit.stages && fit.stages.length ? ' (stages: ' + fit.stages.join(', ') + ').' : '.') +
        (fit.atBound && fit.atBound.length ? ' At a bound: ' + fit.atBound.map(function (x) { return EM.PARAMS[x].label; }).join(', ') + ' - the characterisation or the data may need a look.' : '')));
      var tw = document.createElement('div'); tw.className = 'table-wrap'; var tt = document.createElement('table');
      var tb = document.createElement('tbody');
      tt.innerHTML = '<thead><tr><th>Parameter</th><th>Tuned</th><th>Bounds</th></tr></thead>';
      Object.keys(EM.PARAMS).forEach(function (pk) {
        var tr = document.createElement('tr'), P = EM.PARAMS[pk];
        [P.label, (+eosState.tune[pk]).toFixed(4), P.lo + ' – ' + P.hi].forEach(function (x) { var td = document.createElement('td'); td.textContent = x; tr.appendChild(td); });
        tb.appendChild(tr);
      });
      tt.appendChild(tb); tw.appendChild(tt); s4.appendChild(tw);
    }

    /* step 5: publish */
    var s5 = eosStep(host, 5, 'Black-oil tables and compositional decks', (eosState.tune ? 'From the tuned EOS. ' : 'From the untuned EOS - run the regression first for a defensible model. ') +
      'Black-oil tables by Whitson & Torp: each equilibrium phase of the depletion is taken through the separator train.');
    if (!C.bo) { try { C.bo = EM.blackOil(M, { pMax: Math.max(f.pRes || 0, sim.psat) + 1000 }); } catch (e) { C.bo = { error: e.message }; } }
    var bo = C.bo;
    if (bo.error) s5.appendChild(notice('error', '!', bo.error));
    else {
      var cg5 = document.createElement('div'); cg5.className = 'chart-grid cmp-charts'; s5.appendChild(cg5);
      eosBlackOilCharts(cg5, bo);
      s5.appendChild(eosBlackOilTable(bo));
    }
    var dbar = document.createElement('div'); dbar.className = 'export-bar'; dbar.style.marginTop = '10px';
    var dl = function (text, name) { saveFile(name, text, function () { /* nothing */ }); };
    var nm = (f.name || 'eos').replace(/[^\w.-]+/g, '_');
    [['ECLIPSE black-oil tables (PVTO / PVTG)', function () { dl(EM.blackOilDeck(bo, f.name), nm + '_EOS_blackoil.INC'); }, !bo.error],
     ['ECLIPSE E300 compositional', function () { dl(EM.deck(M, 'e300'), nm + '_E300.INC'); }, true],
     ['tNavigator compositional', function () { dl(EM.deck(M, 'tnav'), nm + '_tNav.INC'); }, true],
     ['CMG GEM component data', function () { dl(EM.deck(M, 'gem'), nm + '_GEM.dat'); }, true]].forEach(function (b) {
      var btn = document.createElement('button'); btn.type = 'button'; btn.textContent = b[0]; btn.disabled = !b[2];
      btn.addEventListener('click', b[1]); dbar.appendChild(btn);
    });
    s5.appendChild(dbar);
    s5.appendChild(notice('info', 'i', 'Using the EOS black-oil tables as the basis of the other tabs (Summary, Charts, Recovery, exports, PDF) is the next step of the EOS plan; for now they are exported from here. Check the deck keywords against your simulator version before use.'));
  }

  function eosSelect(text, value, options, onChange) {
    var f = document.createElement('div'); f.className = 'field';
    var lb = document.createElement('label'); lb.textContent = text;
    var sel = document.createElement('select'); sel.id = 'eos-' + text.replace(/\W+/g, ''); lb.htmlFor = sel.id;
    options.forEach(function (o) { var op = document.createElement('option'); op.value = o[0]; op.textContent = o[1]; sel.appendChild(op); });
    sel.value = value;
    sel.addEventListener('change', function () { onChange(sel.value); });
    f.appendChild(lb); f.appendChild(sel);
    return f;
  }
  function eosCheck(text, value, onChange) {
    var l = document.createElement('label'); l.className = 'switch';
    var c = document.createElement('input'); c.type = 'checkbox'; c.checked = !!value;
    c.addEventListener('change', function () { onChange(c.checked); });
    l.appendChild(c); l.appendChild(document.createTextNode(' ' + text));
    return l;
  }
  function eosStep(host, n, title, hint) {
    var sec = document.createElement('section'); sec.className = 'lab-step';
    var h = document.createElement('h2'); var no = document.createElement('span'); no.className = 'step-no'; no.textContent = n;
    h.appendChild(no); h.appendChild(document.createTextNode(title)); sec.appendChild(h);
    if (hint) { var p = document.createElement('p'); p.className = 'hint'; p.textContent = hint; sec.appendChild(p); }
    host.appendChild(sec);
    return sec;
  }
  function labelled(text, el2) {
    var d = document.createElement('div'); d.className = 'field wide'; d.style.maxWidth = '480px';
    var l = document.createElement('label'); l.textContent = text; d.appendChild(l); d.appendChild(el2); return d;
  }
  function eosCompTable(M) {
    var w = document.createElement('div'); w.className = 'table-wrap'; w.style.margin = '10px 0';
    var t = document.createElement('table');
    var hd = ['Component', 'mol %', 'MW', 'SG', 'Tc (' + label('T') + ')', 'Pc (' + label('p') + ')', 'ω', 'Vc (ft³/lbmol)', 'Volume shift', 'Members'];
    var thead = document.createElement('thead'), tr0 = document.createElement('tr');
    hd.forEach(function (x) { var th = document.createElement('th'); th.textContent = x; tr0.appendChild(th); }); thead.appendChild(tr0); t.appendChild(thead);
    var tb = document.createElement('tbody');
    M.eff.forEach(function (q) {
      var tr = document.createElement('tr');
      [EM.shortName(q), (100 * q.z).toFixed(3), q.m.toFixed(2), q.sg ? q.sg.toFixed(4) : '–', fmt('T', q.tc - 459.67), fmt('p', q.pc), q.w.toFixed(4), q.vc.toFixed(3), q.s.toFixed(4),
       q.members.length > 4 ? q.members[0] + ' … ' + q.members[q.members.length - 1] + ' (' + q.members.length + ')' : q.members.join(', ')].forEach(function (x) {
        var td = document.createElement('td'); td.textContent = x; tr.appendChild(td);
      });
      tb.appendChild(tr);
    });
    t.appendChild(tb); w.appendChild(t); return w;
  }
  function eosSplitChart(cg, m, f) {
    var meas = f.rows.map(function (r) { var p = EM.parseName(r.c); return p && p.kind !== 'light' && !(p.kind === 'plus') ? { x: p.n, y: r.z } : null; }).filter(Boolean);
    var split = m.full.filter(function (q) { return q.fromPlus; });
    var tot = f.rows.reduce(function (a, r) { return a + r.z; }, 0);
    var plus = f.rows.filter(function (r) { var p = EM.parseName(r.c); return p && p.kind === 'plus'; })[0];
    chartInto(cg, 'eos-split', { title: 'Heavy end by carbon number', subtitle: 'Measured single carbon numbers and the split of ' + (plus ? plus.c : 'the plus fraction') + ' (log scale)',
      xLabel: 'Carbon number', yLabel: 'log₁₀ (mol %)', endLabels: false,
      series: [{ name: 'Split of the plus fraction', slot: 2, points: split.map(function (q) { return { x: q.n, y: Math.log(100 * q.z) / Math.LN10 }; }) },
               { name: 'Measured', slot: 1, scatter: true, points: meas.map(function (q) { return { x: q.x, y: Math.log(q.y * 100 / tot) / Math.LN10 }; }) }],
      fmtX: function (v) { return 'C' + Math.round(v); }, fmtY: function (v) { return Number(Math.pow(10, v).toPrecision(3)) + ' mol %'; } });
  }
  function eosBipTable(host, M) {
    var d = document.createElement('details'); d.className = 'lab-sampling';
    var s = document.createElement('summary'); s.textContent = 'Binary interaction coefficients (' + M.eff.length + ' × ' + M.eff.length + ')'; d.appendChild(s);
    var w = document.createElement('div'); w.className = 'table-wrap'; var t = document.createElement('table');
    var tr0 = document.createElement('tr'); var th0 = document.createElement('th'); tr0.appendChild(th0);
    M.eff.forEach(function (q) { var th = document.createElement('th'); th.textContent = EM.shortName(q); tr0.appendChild(th); });
    var thead = document.createElement('thead'); thead.appendChild(tr0); t.appendChild(thead);
    var tb = document.createElement('tbody');
    M.eff.forEach(function (q, i) {
      var tr = document.createElement('tr'); var td0 = document.createElement('td'); td0.textContent = EM.shortName(q); tr.appendChild(td0);
      M.eff.forEach(function (q2, j) { var td = document.createElement('td'); td.textContent = j < i ? M.kijEff[i][j].toFixed(4) : ''; tr.appendChild(td); });
      tb.appendChild(tr);
    });
    t.appendChild(tb); w.appendChild(t); d.appendChild(w); host.appendChild(d);
  }
  function eosFitTable(c0, cT) {
    var w = document.createElement('div'); w.className = 'table-wrap'; w.style.margin = '6px 0 12px';
    var t = document.createElement('table');
    t.innerHTML = '<thead><tr><th>Test</th><th>Points</th><th>Average error, untuned</th>' + (cT ? '<th>Average error, tuned</th>' : '') + '</tr></thead>';
    var tb = document.createElement('tbody');
    Object.keys(c0.groups).forEach(function (g) {
      var n = c0.items.filter(function (it) { return it.group === g; }).length, tr = document.createElement('tr');
      [g, String(n), (100 * c0.groups[g]).toFixed(2) + ' %'].concat(cT ? [cT.groups[g] !== undefined ? (100 * cT.groups[g]).toFixed(2) + ' %' : '–'] : []).forEach(function (x) {
        var td = document.createElement('td'); td.textContent = x; tr.appendChild(td);
      });
      tb.appendChild(tr);
    });
    t.appendChild(tb); w.appendChild(t); return w;
  }
  function eosTestCharts(cg, s0, sT, f) {
    var pf = function (v) { return v.toFixed(uu('p').d) + ' ' + label('p'); }, lab = f.lab || {};
    function chart(key, title, sub, yl, getter, labRows, labKey, fy) {
      var ser = [];
      var mk = function (sim) { var rows = getter(sim); return rows ? rows.filter(function (r) { return r.y !== null && r.y !== undefined && isFinite(r.y); }).map(function (r) { return { x: conv('p', r.p), y: r.y }; }) : []; };
      if (sT) { ser.push({ name: 'Tuned EOS', slot: 2, points: mk(sT) }); ser.push({ name: 'Untuned EOS', slot: 1, dashed: true, points: mk(s0) }); }
      else ser.push({ name: 'EOS', slot: 1, points: mk(s0) });
      if (labRows && labRows.length) ser.push({ name: 'Laboratory', slot: 8, scatter: true, points: labRows.filter(function (r) { return r[labKey] !== null && r[labKey] !== undefined; }).map(function (r) { return { x: conv('p', r.p), y: fy ? fy(r[labKey]) : r[labKey] }; }) });
      ser.forEach(function (q) { q.points.sort(function (a, b) { return a.x - b.x; }); });
      if (!ser.some(function (q) { return q.points.length; })) return;
      chartInto(cg, key, { title: title, subtitle: sub, xLabel: 'Pressure (' + label('p') + ')', yLabel: yl, series: ser, endLabels: false, xUnit: label('p'),
        onCursor: function (x) { setCursor(uu('p').inv(x), 'chart'); }, fmtX: function (v) { return v.toFixed(uu('p').d); }, fmtY: function (v) { return v.toFixed(4); } });
    }
    chart('eos-cce', 'CCE relative volume', 'V / Vsat at reservoir temperature', 'V / Vsat', function (s) { return s.cce.rows.map(function (r) { return { p: r.p, y: r.relV }; }); }, lab.cce, 'relV');
    if (s0.dl) {
      chart('eos-rsd', 'Differential liberation: Rsd', 'Gas in solution per barrel of residual oil', 'Rsd (' + label('rs') + ')',
        function (s) { return s.dl ? s.dl.rows.map(function (r) { return { p: r.p, y: conv('rs', r.rsd) }; }) : null; }, lab.dl, 'rsd', function (v) { return conv('rs', v); });
      chart('eos-bod', 'Differential liberation: Bod', 'Oil volume per barrel of residual oil', 'Bod (' + label('bo') + ')',
        function (s) { return s.dl ? s.dl.rows.map(function (r) { return { p: r.p, y: r.bod }; }) : null; }, lab.dl, 'bod');
      chart('eos-mu', 'Oil viscosity (LBC)', 'Along the differential liberation', 'μo (' + label('mu') + ')',
        function (s) { return s.dl ? s.dl.rows.map(function (r) { return { p: r.p, y: r.muo }; }) : null; }, lab.visc, 'muo');
    }
    if (s0.cvd) {
      chart('eos-drop', 'CVD liquid dropout', 'Liquid volume as a fraction of the saturation volume', 'Liquid (fraction of Vsat)',
        function (s) { return s.cvd ? s.cvd.rows.map(function (r) { return { p: r.p, y: r.dropout }; }) : null; }, lab.cvd, 'dropout');
      chart('eos-zg', 'CVD gas Z-factor', 'Equilibrium gas removed at each step', 'Z (–)',
        function (s) { return s.cvd ? s.cvd.rows.map(function (r) { return { p: r.p, y: r.zGas }; }) : null; }, lab.cvd, 'zGas');
    }
  }
  /* envelope: computed after the tab draws (a few hundred ms) */
  function eosStudyEnvelope(cg, f) {
    var C = eosCache, M = C.tuned || C.base;
    if (C.env === undefined) {
      var ph = document.createElement('div'); cg.appendChild(ph);
      ph.appendChild(notice('info', 'i', 'Computing the phase envelope…'));
      setTimeout(function () {
        if (eosCache !== C || !ph.isConnected) return;
        if (C.env === undefined) {
          try { C.env = Eos.envelope(M.mix, { tMin: 0, pMax: 12000 }) || false; } catch (x) { C.env = false; }
        }
        var step = cg.parentNode;
        ph.remove();
        eosStudyEnvelope(cg, f);
        eosPhase3D(step, f);
      }, 30);
      return;
    }
    var e = C.env;
    if (!e) return;
    var pts = e.bubble.concat(e.dew.slice(1)).map(function (q) { return { x: conv('T', q.t), y: conv('p', q.p) }; });
    var ser = [{ name: 'Phase envelope', slot: 2, points: pts }];
    if (f.pRes) ser.push({ name: 'Reservoir', slot: 8, scatter: true, points: [{ x: conv('T', f.tempF), y: conv('p', f.pRes) }] });
    if (e.critFound !== false) ser.push({ name: 'Critical point', slot: 7, scatter: true, points: [{ x: conv('T', e.crit.t), y: conv('p', e.crit.p) }] });
    chartInto(cg, 'eos-env', { title: 'Phase envelope', subtitle: (C.tuned ? 'Tuned' : 'Untuned') + ' EOS; the critical point sets bubble (left) against dew (right)',
      xLabel: 'Temperature (' + label('T') + ')', yLabel: 'Pressure (' + label('p') + ')', series: ser, endLabels: false, yMinZero: true,
      fmtX: function (v) { return v.toFixed(0) + ' ' + label('T'); }, fmtY: function (v) { return v.toFixed(uu('p').d) + ' ' + label('p'); } });
  }
  var eosView = {};   /* view settings of the 3D diagram, kept between redraws */
  function eosPhase3D(host, f) {
    var P3 = window.PVTPhase3D, C = eosCache, env = C.env, M = C.tuned || C.base;
    if (!P3 || !env) return;                        /* called again when the envelope is ready */
    var h = document.createElement('h3'); h.className = 'p3-head'; h.textContent = 'Phase diagram in 3D';
    host.appendChild(h);
    var slot = document.createElement('div'); host.appendChild(slot);
    var show = function () {
      slot.textContent = '';
      if (!C.p3) { slot.appendChild(notice('warn', '!', 'The 3D diagram could not be computed for this composition.')); return; }
      var metric = units === 'metric';
      slot.appendChild(P3.view(C.p3, { tRes: f.tempF, state: eosView,
        units: { t: function (v) { return conv('T', v); }, p: function (v) { return conv('p', v); }, tLabel: label('T'), pLabel: label('p'), metric: metric },
        fmtT: function (v) { return fmt('T', v) + ' ' + label('T'); }, fmtP: function (v) { return fmt('p', v) + ' ' + label('p'); } }));
    };
    if (C.p3 !== undefined) { show(); return; }
    slot.appendChild(notice('info', 'i', 'Computing the 3D phase diagram…'));
    setTimeout(function () {
      if (eosCache !== C || !slot.isConnected) return;
      if (C.p3 === undefined) {
        try { C.p3 = P3.compute(M, env, { tRes: f.tempF, pRes: f.pRes }) || null; } catch (x) { C.p3 = null; }
      }
      show();
    }, 60);
  }

  function eosBlackOilCharts(cg, bo) {
    var rows = bo.rows.slice().sort(function (a, b) { return a.p - b.p; });
    var mk = function (k, f2) { return rows.filter(function (r) { return r[k] !== undefined && r[k] !== null && isFinite(r[k]); }).map(function (r) { return { x: conv('p', r.p), y: f2 ? f2(r[k]) : r[k] }; }); };
    var corr = model && model.fluid === 'oil' && bo.kind === 'bubble' ? model.oil : null;
    var c = function (k, kind) { return corr ? corr.map(function (r) { return { x: conv('p', r.p), y: kind ? conv(kind, r[k]) : r[k] }; }) : []; };
    var defs = bo.kind === 'bubble'
      ? [['eos-bo-rs', 'Rs from the EOS', 'Solution GOR through the separator train', 'Rs (' + label('rs') + ')', mk('rs', function (v) { return conv('rs', v); }), c('rs', 'rs')],
         ['eos-bo-bo', 'Bo from the EOS', 'Oil formation volume factor', 'Bo (' + label('bo') + ')', mk('bo'), c('bo', null)],
         ['eos-bo-mu', 'Oil viscosity from the EOS', 'LBC', 'μo (' + label('mu') + ')', mk('muo'), c('muo', null)]]
      : [['eos-bo-rv', 'Rv from the EOS', 'Vaporised oil-gas ratio', 'Rv (' + label('cgr') + ')', mk('rv', function (v) { return conv('cgr', v * 1e6); }), []],
         ['eos-bo-bg', 'Bg from the EOS', 'Gas formation volume factor (separator-gas basis)', 'Bg (ft³/scf)', mk('bg'), []]];
    if (bo.kind === 'bubble' && rows.some(function (r) { return r.rv > 1e-7; })) defs.push(['eos-bo-rv', 'Rv from the EOS', 'Volatile oil: oil carried by the gas', 'Rv (' + label('cgr') + ')', mk('rv', function (v) { return conv('cgr', v * 1e6); }), []]);
    defs.forEach(function (d) {
      var ser = [{ name: 'EOS (Whitson-Torp)', slot: 2, points: d[4] }];
      if (d[5].length) ser.push({ name: 'Correlations (current case)', slot: 1, dashed: true, points: d[5] });
      chartInto(cg, d[0], { title: d[1], subtitle: d[2], xLabel: 'Pressure (' + label('p') + ')', yLabel: d[3], series: ser, endLabels: false, xUnit: label('p'),
        onCursor: function (x) { setCursor(uu('p').inv(x), 'chart'); }, fmtX: function (v) { return v.toFixed(uu('p').d); }, fmtY: function (v) { return v.toPrecision(5); } });
    });
  }
  function eosBlackOilTable(bo) {
    var d = document.createElement('details'); d.className = 'lab-sampling';
    var s = document.createElement('summary'); s.textContent = 'Black-oil table from the EOS (' + bo.rows.length + ' pressures)'; d.appendChild(s);
    var w = document.createElement('div'); w.className = 'table-wrap'; var t = document.createElement('table');
    var cols = [['p', 'Pressure (' + label('p') + ')', function (v) { return fmt('p', v); }], ['rs', 'Rs (' + label('rs') + ')', function (v) { return fmt('rs', v); }], ['bo', 'Bo', function (v) { return v.toFixed(5); }],
      ['muo', 'μo (' + label('mu') + ')', function (v) { return v.toFixed(4); }], ['rv', 'Rv (' + label('cgr') + ')', function (v) { return fmt('cgr', v * 1e6); }],
      ['bg', 'Bg (ft³/scf)', function (v) { return v.toFixed(6); }], ['mug', 'μg (' + label('mu') + ')', function (v) { return v.toFixed(5); }]];
    var tr0 = document.createElement('tr'); cols.forEach(function (c) { var th = document.createElement('th'); th.textContent = c[1]; tr0.appendChild(th); });
    var th1 = document.createElement('th'); th1.textContent = ''; tr0.appendChild(th1);
    var thead = document.createElement('thead'); thead.appendChild(tr0); t.appendChild(thead);
    var tb = document.createElement('tbody');
    bo.rows.forEach(function (r) {
      var tr = document.createElement('tr'); if (Math.abs(r.p - bo.psat) < 1e-6) tr.className = 'is-pb';
      cols.forEach(function (c) { var td = document.createElement('td'); var v = r[c[0]]; td.textContent = v === undefined || v === null || !isFinite(v) ? '–' : c[2](v); tr.appendChild(td); });
      var tdn = document.createElement('td'); tdn.textContent = r.saturated ? '' : 'undersaturated'; tr.appendChild(tdn);
      tb.appendChild(tr);
    });
    t.appendChild(tb); w.appendChild(t); d.appendChild(w); return d;
  }

  /* ---------------- wiring ---------------- */
  function init() {
    var restored = restore(), lastPreset = '';
    try { lastPreset = localStorage.getItem('pvt.preset') || ''; } catch (e) { /* ignore */ }
    /* a shared link carries no preset; a restored session keeps its own */
    buildPresetOptions(!restored ? DEFAULT_PRESET[fluid] : (location.hash.length > 1 ? '' : lastPreset));
    applyFluidVisibility();
    initTabs();

    $('inputs').addEventListener('submit', function (ev) { ev.preventDefault(); });
    $('inputs').addEventListener('input', function (ev) {
      if (ev.target.id === 'projectName' || ev.target.id === 'projectFile') return;
      if (ev.target.id === 'preset') return;
      if (['api', 'gammaG', 'tempF', 'rsb', 'pbMeas', 'yCO2', 'yH2S', 'yN2',
           'cgr', 'apiC'].indexOf(ev.target.id) >= 0) {
        $('preset').value = '';
      }
      schedule();
    });
    $('inputs').addEventListener('change', function (ev) {
      if (ev.target.id === 'projectName' || ev.target.id === 'projectFile') return;
      if (ev.target.id === 'spec') applyFluidVisibility();
      if (ev.target.id === 'gasKind') {
        $('preset').value = '';
        cursorP = null;
        applyFluidVisibility();
      }
      if (ev.target.id === 'preset' && ev.target.value) applyPreset(ev.target.value);
      schedule();
    });

    $('fluidOil').addEventListener('click', function () { setFluid('oil'); });
    $('fluidGas').addEventListener('click', function () { setFluid('gas'); });
    $('pCursor').addEventListener('input', function (ev) {
      setCursor(uu('p').inv(parseFloat(ev.target.value)), 'slider');
    });
    $('btnPlay').addEventListener('click', togglePlay);
    initLab();
    initSamples();
    restoreEnvSource();
    initReports();
    initLabMode(linkLabMode);
    initProject();
    $('tableSel').addEventListener('change', renderTable);
    $('fmtSel').addEventListener('change', renderExport);
    $('fmtUnits').addEventListener('change', renderExport);
    $('btnDownload').addEventListener('click', download);
    $('btnPdf').addEventListener('click', downloadReport);
    restoreReportOpts();
    ['pdfTitle', 'pdfAuthor', 'pdfUnits', 'pdfPlots', 'pdfCalcs', 'pdfMethod', 'pdfRecovery', 'pdfSamples'].forEach(function (id) {
      $(id).addEventListener(/^pdf(Title|Author)$/.test(id) ? 'input' : 'change', function () {
        saveReportOpts();
        renderReportOutline();
      });
    });
    $('btnCopy').addEventListener('click', function () {
      var text = Exp.generate(model, $('fmtSel').value, $('fmtUnits').value);
      var done = function (msg) {
        $('copyStatus').textContent = msg;
        setTimeout(function () { $('copyStatus').textContent = ''; }, 2500);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { done('Copied.'); },
          function () { done('Copy blocked - select the text and copy manually.'); });
      } else { done('Copy blocked - select the text and copy manually.'); }
    });
    $('btnShare').addEventListener('click', function () {
      var hash = btoa(unescape(encodeURIComponent(JSON.stringify(readInputs()))));
      location.hash = hash;
      var url = location.href;
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url);
      say('info', 'A link describing this case is now in the address bar' +
        (navigator.clipboard ? ' and on your clipboard.' : '.'));
    });
    $('cCo').addEventListener('change', function () { coWithdrawn = false; });  /* the form then recalculates */
    $('btnReset').addEventListener('click', function () {
      location.hash = '';
      try {
        localStorage.removeItem('pvt.inputs');
        localStorage.removeItem('pvt.inputs.oil');
        localStorage.removeItem('pvt.inputs.gas');
        localStorage.removeItem('pvt.lab');
        localStorage.removeItem('pvt.samples');
        localStorage.removeItem('pvt.reports');
        localStorage.removeItem('pvt.labMode');
        localStorage.removeItem('pvt.projectName');
        localStorage.removeItem('pvt.report');
        localStorage.removeItem('pvt.eos');
        localStorage.removeItem('pvt.recovery');
        localStorage.removeItem('pvt.envSource');
      } catch (e) { /* ignore */ }
      location.reload();
    });

    $('unitField').addEventListener('click', function () { setUnits('field'); });
    $('unitMetric').addEventListener('click', function () { setUnits('metric'); });
    $('themeToggle').addEventListener('click', function () {
      var cur = document.documentElement.getAttribute('data-theme');
      var isDark = cur ? cur === 'dark'
        : window.matchMedia('(prefers-color-scheme: dark)').matches;
      var next = isDark ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
      try { localStorage.setItem('pvt.theme', next); } catch (e) { /* ignore */ }
    });

    /* reflect the restored unit system in the labels */
    if (units === 'metric') { units = 'field'; setUnits('metric'); }
    else recompute();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
