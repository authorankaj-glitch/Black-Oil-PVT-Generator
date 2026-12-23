/* PhaseWiz -- Black-Oil PVT Generator
 * Designed and developed by Ankaj Kumar Sinha.
 * Copyright (c) 2026 Ankaj Kumar Sinha. PolyForm Noncommercial License 1.0.0 (see LICENSE).
 */

/*
 * help.js -- the small "i" buttons beside headings, inputs and results.
 *
 * Every entry below names WHERE its button goes (a CSS selector, plus the
 * visible title when the element is built by the page at run time) and WHAT
 * the pop-up says. To add help somewhere new, add an entry; nothing else in
 * the app needs to change. The page rebuilds tiles and charts on every
 * recalculation, so a MutationObserver puts the buttons back afterwards.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PVTHelp = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* Row headings: inputs answer "what / where / typical", results "meaning / basis / watch". */
  function input(title, what, where, typical, guide) {
    return { title: title, guide: guide, rows: [['What it is', what], ['Where to get it', where], ['Good to know', typical]] };
  }
  function result(title, means, basis, watch, guide) {
    return { title: title, guide: guide, rows: [['What it means', means], ['How it is worked out', basis], ['Watch for', watch]] };
  }
  function section(title, what, how, watch, guide) {
    return { title: title, guide: guide, rows: [['What happens here', what], ['How to use it', how], ['Watch for', watch]] };
  }
  /* at(): attach to a fixed element. named(): attach to elements whose visible title matches. */
  function at(sel, e) { e.sel = sel; return e; }
  function named(sel, text, e) { e.sel = sel; e.text = text; return e; }

  var SIDE = '#inputs legend';
  var TILE = '.tiles:not(.rep-tiles) .tile .label';
  /* model charts only: the laboratory tabs chart measured data under the same titles */
  var CHART = '#panel-summary .chart-head h3, #panel-charts .chart-head h3';

  var ENTRIES = [
    /* ------------------------------------------------ case inputs -- */
    named(SIDE, 'Project', section('Project',
      'Saves the whole case (inputs, laboratory data and choices) to a file, and opens it again.',
      'Name the project, then Save project. The name also appears on the PDF cover.',
      'The browser keeps your last inputs, but only on this computer. Save a file to keep or share a case.', 'g-export')),
    named(SIDE, 'Reservoir fluid system', section('Reservoir fluid system',
      'Chooses between an oil reservoir and a gas reservoir (dry or wet gas).',
      'Pick this first. Each system keeps its own set of inputs.',
      'Retrograde gas condensate is not covered by either choice.', 'g-gas')),
    named(SIDE, 'Laboratory data', section('Laboratory data',
      'Decides which laboratory tools the page shows.',
      'None: published correlations only. One report: check it and tune to it. Several reports (oil only): screen them and tune one set to the field.',
      'Without laboratory data, treat every value as an estimate.', 'g-start')),
    named(SIDE, 'Fluid preset', section('Fluid preset',
      'Fills the inputs with a typical fluid so you can explore the tool.',
      'Choose a preset, then overwrite any value with your own. The preset then shows as Custom.',
      'Presets are examples, not data for your field.', 'g-start')),

    at('label[for="api"]', input('Stock-tank oil gravity',
      'API gravity of the dead oil at surface conditions.',
      'Well test, crude assay or the separator test in a PVT report.',
      'Above 45 °API the fluid may be a volatile oil, where black-oil tables are weaker.', 'g-inputs')),
    at('label[for="gammaG"]', input('Gas gravity',
      'Density of the separator (surface) gas relative to air = 1.',
      'Gas analysis, or the separator test in a PVT report.',
      'Commonly 0.6 to 1.2 for associated gas. Use the separator gas, not a stock-tank vent gas.', 'g-inputs')),
    at('label[for="tempF"]', input('Reservoir temperature',
      'Temperature at which every reservoir property is calculated. Tables are isothermal.',
      'Static temperature from a well log, DST or pressure survey, at datum depth.',
      'For oil, Pb/Rs, Bo, dead-oil viscosity and co correlations are checked against their temperature ranges. Gas mode has no temperature check.', 'g-corr')),
    at('label[for="spec"]', input('Saturation specified by',
      'Whether you give the solution GOR (Rsb) and calculate Pb, or give a measured Pb and back-solve Rsb.',
      'If Rsb is known, choose Rsb and enter any measured Pb as laboratory data, so tuning can honour both. Choose Pb only when Rsb is unknown.',
      'With Pb chosen, Rsb is back-solved from the correlation and Pb and Rs are not tuned.', 'g-seq')),
    at('label[for="rsb"]', input('Solution GOR at Pb (Rsb)',
      'Gas dissolved in the oil at and above the bubble point, per stock-tank barrel.',
      'Initial producing GOR while the reservoir was still above Pb, or the separator test total GOR.',
      'Include separator and stock-tank gas. A GOR measured below Pb is not Rsb.', 'g-inputs')),
    at('label[for="pbMeas"]', input('Bubble-point pressure (Pb)',
      'Pressure at which the first gas bubble leaves the oil at reservoir temperature.',
      'CCE test in a PVT report, or interpreted from pressure and GOR history.',
      'Absolute pressure (psia or bara), not gauge.', 'g-seq')),
    at('label[for="pSepPsia"]', input('Separator pressure',
      'First-stage separator pressure used when the gas gravity was measured.',
      'Well test or separator test conditions.',
      'Oil: used by Vasquez & Beggs to correct gas gravity to a 100 psig separator. Gas: only positions the separator point on the phase envelope. Absolute pressure.', 'g-inputs')),
    at('label[for="tSepF"]', input('Separator temperature',
      'Temperature of the same separator.',
      'Well test or separator test conditions.',
      'Oil: used with separator pressure in the Vasquez & Beggs gas gravity correction. Gas: only positions the separator point on the phase envelope.', 'g-inputs')),
    at('label[for="gasKind"]', input('Gas type',
      'Dry gas drops no liquid anywhere. Wet gas yields condensate at the separator only.',
      'Well test: a measurable condensate yield means wet gas.',
      'If liquid can form in the reservoir it is a condensate, which needs a CCE/CVD study.', 'g-gas')),
    at('label[for="cgr"]', input('Condensate-gas ratio (CGR)',
      'Condensate produced per volume of separator gas.',
      'Well test or production allocation, early in field life.',
      'Above about 50 STB/MMscf suspect a retrograde condensate.', 'g-gas')),
    at('label[for="apiC"]', input('Condensate gravity',
      'API gravity of the surface condensate.',
      'Condensate assay or well test.',
      'Used to recombine gas and condensate into the reservoir-gas gravity.', 'g-gas')),
    named(SIDE, 'Gas composition', input('Gas composition',
      'CO₂, H₂S and N₂ in the gas, in mole percent.',
      'Gas chromatography on a separator gas sample.',
      'They change z-factor and viscosity. Above 20 mol % in total, correlations lose accuracy.', 'g-inputs')),
    at('label[for="gasType"]', input('Gas system',
      'Tells the Standing pseudo-critical correlation which curve to use.',
      'Dry/associated for most solution gas; wet/condensate for rich gas.',
      'Has no effect when Sutton is selected for pseudo-criticals.', 'g-corr')),
    named(SIDE, 'Water and rock', input('Water and rock',
      'Formation water salinity and rock compressibility for the water and rock tables.',
      'Water analysis; core measurements for compressibility.',
      'Salinity is in ppm NaCl equivalent. Rock compressibility is often 3 to 6 × 10⁻⁶ 1/psi.', 'g-inputs')),
    named(SIDE, 'Table range', input('Table range',
      'Lowest and highest pressure in the tables, and how many rows lie below and above Pb.',
      'Cover from abandonment pressure to above initial reservoir pressure.',
      'A minimum close to atmospheric can make some viscosity correlations over-extrapolate.', 'g-export')),
    named(SIDE, /^(Oil|Water) correlations$/, section('Oil correlations',
      'The published equations used for each oil property.',
      'Start from a set developed on similar crude, or rank them against laboratory data.',
      'Check the Correlation spread tab before trusting a single set.', 'g-corr')),
    named(SIDE, 'Gas correlations', section('Gas correlations',
      'Equations for pseudo-criticals, non-hydrocarbon correction, z-factor and gas viscosity.',
      'The defaults suit most natural gases.',
      'For sour gas keep the Wichert & Aziz correction.', 'g-corr')),

    /* ------------------------------------------------ headline results -- */
    named(TILE, 'Bubble-point pressure', result('Bubble-point pressure',
      'Pressure below which free gas forms in the reservoir.',
      'From Rsb, gas gravity, API and temperature with the selected correlation (or your measured value).',
      'If it is above initial pressure, the reservoir is already two-phase and Rsb needs checking.', 'g-seq')),
    named(TILE, 'Solution GOR at Pb', result('Solution GOR at Pb',
      'Gas dissolved per stock-tank barrel at the bubble point.',
      'Your input, or back-solved from a measured Pb.',
      'Compare with the initial producing GOR.', 'g-seq')),
    named(TILE, 'Oil FVF at Pb', result('Oil formation volume factor (Bob)',
      'Reservoir barrels occupied by one stock-tank barrel plus its dissolved gas.',
      'Saturated Bo correlation evaluated at Rsb.',
      'Scales directly into oil in place: STOIIP divides by Bo.', 'g-seq')),
    named(TILE, 'Oil viscosity at Pb', result('Oil viscosity at Pb',
      'The lowest oil viscosity over the pressure range.',
      'Dead-oil viscosity reduced for dissolved gas.',
      'Viscosity correlations are the least certain of the set.', 'g-limits')),
    named(TILE, 'Dead-oil viscosity', result('Dead-oil viscosity',
      'Viscosity of the gas-free oil at reservoir temperature.',
      'Selected dead-oil correlation from API and temperature.',
      'Errors of 30 % or more are possible. Use a measurement if you have one.', 'g-corr')),
    named(TILE, 'Oil density at Pb', result('Oil density at Pb',
      'Live-oil density in the reservoir at the bubble point.',
      'Stock-tank oil plus dissolved gas mass, divided by Bo.',
      'Useful for checking pressure gradients from logs or RFT/MDT.', 'g-seq')),
    named(TILE, 'co at Pb', result('Oil compressibility (co)',
      'Fractional volume change of undersaturated oil per unit pressure.',
      'Selected undersaturated compressibility correlation.',
      'Drives recovery above the bubble point.', 'g-seq')),
    named(TILE, 'Stock-tank oil density', result('Stock-tank oil density',
      'Surface oil density, written to the simulator DENSITY data.',
      'Directly from API gravity.',
      'Keep it consistent with the density used for in-place volumes.', 'g-export')),
    named(TILE, 'Gas Tpc / Ppc', result('Gas pseudo-critical temperature and pressure',
      'Averaged critical point of the gas mixture, used to look up z.',
      'Sutton or Standing from gas gravity, then corrected for CO₂, H₂S and N₂.',
      'Not the critical point of the reservoir fluid.', 'g-corr')),
    named(TILE, 'Fluid type', result('Fluid type',
      'Dry or wet gas, as chosen in the case inputs.',
      'Decides whether condensate is recombined and exported.',
      'Retrograde condensate is outside this tool.', 'g-gas')),
    named(TILE, /^z at /, result('z-factor at maximum pressure',
      'How far the gas departs from ideal-gas behaviour.',
      'Selected z-factor correlation at the pseudo-reduced conditions.',
      'Accuracy falls at high pressure and with much CO₂ or H₂S.', 'g-corr')),
    named(TILE, /^Bg at /, result('Gas formation volume factor (Bg)',
      'Reservoir volume per standard volume of separator gas.',
      'From z, temperature and pressure; wet gas includes the condensate equivalent.',
      'Gas in place divides by Bg.', 'g-gas')),
    named(TILE, /^Eg at /, result('Gas expansion factor (Eg)',
      'Standard cubic feet obtained from one reservoir cubic foot.',
      'The inverse of Bg.',
      'CMG gas tables use this.', 'g-gas')),
    named(TILE, /^Gas viscosity at /, result('Gas viscosity',
      'Viscosity of the reservoir gas at the maximum table pressure.',
      'Selected gas viscosity correlation.',
      'Falls as the reservoir depletes.', 'g-corr')),
    named(TILE, /^Gas density at /, result('Gas density',
      'Density of the reservoir gas at the maximum table pressure.',
      'Real-gas law with the calculated z.',
      'Useful for checking gradients.', 'g-gas')),
    named(TILE, 'Condensate-gas ratio', result('Condensate-gas ratio',
      'Your CGR input, carried into Rv.',
      'Constant at every reservoir pressure.',
      'A falling CGR in production data points to a retrograde condensate.', 'g-gas')),
    named(TILE, 'Condensate gravity', result('Condensate gravity',
      'Your condensate API input.',
      'Used in the recombination and for surface density.',
      'The tool warns outside 40 to 70 °API.', 'g-gas')),
    named(TILE, 'Reservoir-gas gravity', result('Reservoir-gas gravity',
      'Gravity of the full well stream in the reservoir.',
      'Separator gas recombined with condensate (McCain, 1990).',
      'Equal to the separator gas gravity for a dry gas.', 'g-gas')),

    /* ------------------------------------------------ pictures, charts -- */
    at('label[for="pCursor"]', section('Cursor pressure',
      'One pressure shared by the barrel, the phase envelope and every chart.',
      'Drag the slider or the diagram, hover a curve, or press Play depletion.',
      'It only changes what is displayed, never the tables.', 'g-pictures')),
    named(CHART, /^(Gas coming out of solution|Gas expansion)$/, result('The barrel',
      'What one stock-tank barrel (or 1 Mscf of gas) looks like at the cursor pressure.',
      'Volumes come from the same Bo, Rs and Bg as the tables.',
      'The dots and bubbles illustrate; only the stated numbers are calculated.', 'g-pictures')),
    named(CHART, /phase envelope/i, result('Phase envelope',
      'Where the fluid is single-phase or two-phase in pressure and temperature.',
      'Schematic unless a report with a composition is chosen, then Peng-Robinson.',
      'Never quote the critical point of a schematic envelope as data.', 'g-pictures')),
    named(CHART, 'Solution gas-oil ratio', result('Solution GOR, Rs(p)',
      'Gas still dissolved at each pressure.', 'Rises to Rsb at Pb, then stays flat.',
      'A flat zero or a kink at low pressure comes from the correlation (Lasater can do this), not from your data.', 'g-seq')),
    named(CHART, 'Oil formation volume factor', result('Oil FVF, Bo(p)',
      'Swelling of the oil with dissolved gas.', 'Saturated correlation below Pb, compressibility above.',
      'Peaks at Pb.', 'g-seq')),
    named(CHART, 'Oil viscosity', result('Oil viscosity',
      'Oil viscosity at each pressure.', 'Minimum at Pb: gas thins the oil below it, pressure thickens it above.',
      'The least certain oil property.', 'g-seq')),
    named(CHART, 'Oil density', result('Oil density',
      'Live-oil density at reservoir conditions.', 'Oil plus dissolved gas mass over Bo.', 'Lowest at Pb.', 'g-seq')),
    named(CHART, 'Gas deviation factor', result('z-factor',
      'Departure from ideal gas.', 'Selected z correlation.', 'Watch the low point near the critical region.', 'g-corr')),
    named(CHART, 'Gas formation volume factor', result('Gas FVF, Bg(p)',
      'Reservoir volume per standard volume of gas.', 'From z.', 'Rises steeply at low pressure.', 'g-gas')),
    named(CHART, 'Gas viscosity', result('Gas viscosity', 'Viscosity at each pressure.',
      'Selected gas viscosity correlation.', 'Much smaller than oil viscosity.', 'g-corr')),
    named(CHART, 'Gas density', result('Gas density', 'Density at reservoir conditions.',
      'Real-gas law.', 'Falls with pressure.', 'g-gas')),
    named(CHART, 'Gas compressibility', result('Gas compressibility, cg',
      'Fractional volume change per unit pressure.', 'From z and its slope.', 'Roughly 1/p for an ideal gas.', 'g-gas')),
    named(CHART, 'Gas expansion factor', result('Gas expansion, Eg(p)',
      'Standard volume per reservoir volume.', 'Inverse of Bg.', 'Near-linear at low pressure.', 'g-gas')),
    named(CHART, 'Water formation volume factor', result('Water FVF, Bw(p)',
      'Reservoir volume per stock-tank volume of water.', 'McCain (1991).', 'Stays close to 1.', 'g-seq')),
    named(CHART, 'Water viscosity', result('Water viscosity',
      'Formation water viscosity.', 'McCain (1991), from salinity and temperature.', 'Depends strongly on temperature.', 'g-seq')),

    /* ------------------------------------------------ other tabs -- */
    at('label[for="tableSel"]', section('Property tables',
      'The numbers behind the charts.', 'Pick a table from the list.',
      'Units follow the Field / Metric switch at the top.', 'g-export')),
    at('#panel-compare > .hint', section('Correlation spread',
      'Runs every correlation on your fluid and shows how far apart they are.',
      'A wide spread means the choice of correlation matters: get laboratory data.',
      'Agreement between correlations does not prove any of them is right.', 'g-corr')),
    named('#panel-reports .lab-step h2', /PVT reports and their tests/, section('PVT reports',
      'Holds each laboratory report as it was issued.', 'Type, paste or import, one report per sample.',
      'Keep raw values; the next step applies the corrections.', 'g-qc')),
    named('#panel-reports .lab-step h2', /Check and correct/, section('Check and correct',
      'Internal consistency checks on each test.', 'Untick a doubtful reading or click it on a chart.',
      'A failed check is a flag to investigate, not an automatic rejection.', 'g-qc')),
    named('#panel-reports .lab-step h2', /Finalised data/, section('Finalised data',
      'What the tuning will see: separator-basis Rs and Bo for oil, z and viscosity for gas.', 'Review before sending.',
      'For oil, raw differential-liberation values are not the same as separator-basis values.', 'g-qc')),
    named('#panel-reports .lab-step h2', /Send to tuning/, section('Send to tuning',
      'Passes the accepted data to the tuning tools.', 'Send once the checks are settled.',
      'Send again after changing a report.', 'g-tune')),
    at('#panel-samplecmp > .hint', section('Sample comparison',
      'Accepted reports side by side.', 'Look for samples that do not belong with the rest.',
      'Trends with depth can indicate compositional grading or separate compartments.', 'g-samples')),
    named('#panel-lab .mode-one h2', /Laboratory data/, section('Laboratory data',
      'Measured values used to tune the correlations.', 'Type them, or paste a spreadsheet block into any cell.',
      'Enter separator-adjusted Rs and Bo, not raw differential-liberation values.', 'g-tune')),
    named('#panel-lab .mode-one h2', /Rank the correlations/, section('Rank the correlations',
      'Tries each correlation against your data.', 'Press Rank, then use the best or pick your own.',
      'AARE is the average absolute relative error. Rank again after data changes.', 'g-tune')),
    named('#panel-lab .mode-one h2', /Tune and apply/, section('Tune and apply',
      'Fits one multiplier per property and applies it to tables and exports.', 'Tick the box.',
      'A multiplier stopping at its limit means the correlation does not suit the fluid.', 'g-tune')),
    named('#panel-lab .mode-several h2', /PVT samples/, section('PVT samples',
      'One entry per report from the reservoir.', 'Add samples or load the example field.',
      'Each sample keeps its own gravity, Rsb and temperature.', 'g-samples')),
    named('#panel-lab .mode-several h2', /Screen the samples/, section('Screen the samples',
      'Checks each sample alone and against the others.', 'Review the flags and decide what to accept.',
      'Say why in your study if you keep a flagged sample.', 'g-samples')),
    named('#panel-lab .mode-several h2', /Fit the correlations/, section('Field-wide fit',
      'One set of multipliers for all accepted samples.', 'Rank, then use the best.',
      'A poor fit on one sample may mean a different fluid region.', 'g-tune')),
    named('#panel-lab .mode-several h2', /Apply to the case/, section('Apply to the case',
      'Uses the field-wide multipliers for the tables.', 'Tick the box; optionally make one sample the case.',
      'The multipliers act on the fluid in the case inputs.', 'g-tune')),
    named('#recoveryBody h3', 'Recovery by drive mechanism', result('Recovery by drive mechanism',
      'Screening recovery factors for each way the reservoir may produce.',
      'Material balance, Muskat tank, Buckley-Leverett and API correlations for oil; p/z for gas.',
      'Not reserves and not a forecast: no geology, wells, rates or time.', 'g-rec')),
    /* ------------------------------------------------ EOS study -- */
    named('#eosBody .lab-step h2', /Fluid and composition/, section('Fluid and composition',
      'Chooses the fluid to study: a PVT report with a composition, or a synthetic example.',
      'Check the composition: mol %, with MW and SG for the plus fraction. It can be pasted from a spreadsheet.',
      'Synthetic fluids carry generated laboratory data. Never quote them as measurements.', 'g-eos')),
    named('#eosBody .lab-step h2', /Characterisation/, section('Characterisation',
      'Splits the plus fraction, assigns critical properties and lumps the components.',
      'The defaults are a sensible start. Change one choice at a time and watch the errors.',
      'Changing a choice clears the regression, so run it again.', 'g-eos')),
    named('#eosBody .lab-step h2', /Laboratory tests simulated/, section('Simulated tests',
      'Runs the laboratory experiments with the equation of state and compares them with the data.',
      'Read the average error by test, then look at the charts for where it sits.',
      'With no laboratory data the curves are unchecked predictions.', 'g-eos')),
    named('#eosBody .lab-step h2', /Regression/, section('Regression',
      'Adjusts a few heavy-fraction parameters, within bounds, to match the data.',
      'Run it, then compare the errors before and after. Untick a parameter to hold it.',
      'A parameter ending at a bound points to a data or characterisation problem.', 'g-eos')),
    named('#eosBody .lab-step h2', /Black-oil tables/, section('Tables and decks',
      'Turns the EOS into black-oil tables and compositional simulator decks.',
      'Run the regression first, then download the deck you need.',
      'Check the keywords against your simulator version. Other tabs still use the correlations.', 'g-eos')),
    named('#eosBody .p3-head', /Phase diagram in 3D/, result('Phase diagram in 3D',
      'How the liquid volume or molar volume changes with pressure and temperature.',
      'Each point is a flash of the study EOS (tuned once the regression has run).',
      'It is interpolated between points: read values from the tables and charts, not the picture.', 'g-eos')),
    named('#eosBody .chart-head h3', /Phase envelope/, result('Phase envelope of the composition',
      'The pressure and temperature region where oil and gas exist together.',
      'Calculated with the study EOS.',
      'Very low temperatures and the region near the critical point are the least reliable.', 'g-eos')),
    at('#pdfHead', section('PDF report',
      'A readable study report of the current case.', 'Set the title and sections, then Download PDF report.',
      'Check the quality warnings before issuing it.', 'g-export')),
    at('label[for="fmtSel"]', section('Export format',
      'Writes the tables for a simulator or as data.', 'ECLIPSE/tNavigator .INC, CMG IMEX .dat, CSV or JSON.',
      'Check the deck on first import; keyword sets vary between simulator versions.', 'g-export'))
  ];

  /* ------------------------------------------------------ matching -- */

  /* The visible title of an element, without our button or the unit suffix. */
  function titleOf(node) {
    var out = '';
    Array.prototype.forEach.call(node.childNodes, function (n) {
      if (n.nodeType === 1 && (/(^| )(ib|unit|step-no)( |$)/.test(n.getAttribute('class') || ''))) return;
      out += n.textContent;
    });
    return out.replace(/\s+/g, ' ').trim();
  }

  function matches(entry, title) {
    if (entry.text === undefined) return true;
    return typeof entry.text === 'string' ? entry.text === title : entry.text.test(title);
  }

  /* ------------------------------------------------------ browser -- */

  var KEY = 'pvt.help', on = true, pop = null, current = null, timer = 0;

  function button(entry) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'ib';
    b.textContent = 'i';
    b.setAttribute('aria-label', 'About ' + entry.title);
    b.setAttribute('aria-expanded', 'false');
    b._help = entry;
    return b;
  }

  /* The "i" sits inside the label or legend, so name the control from the text
     alone; otherwise a screen reader adds "About ..." to every field. */
  function nameControl(node, title) {
    var target = node.tagName === 'LABEL' ? node.control || document.getElementById(node.htmlFor)
      : node.tagName === 'LEGEND' ? node.parentNode : null;
    if (!target) return;
    var unit = node.querySelector('.unit');
    var name = title + (unit ? ' ' + unit.textContent : '');
    if (target.getAttribute('aria-label') !== name) {
      target.setAttribute('aria-label', name);
      target.setAttribute('data-help-named', '');
    }
  }

  function scan() {
    timer = 0;
    if (!on) return;
    ENTRIES.forEach(function (e) {
      Array.prototype.forEach.call(document.querySelectorAll(e.sel), function (node) {
        var title = titleOf(node);
        if (!matches(e, title)) return;
        if (!node.querySelector('button.ib')) node.appendChild(button(e));
        nameControl(node, title);
      });
    });
    /* the page re-drew the element whose pop-up is open */
    if (current && !document.contains(current)) {
      var entry = current._help, hadFocus = pop && pop.contains(document.activeElement);
      close();
      if (!hadFocus) return;
      Array.prototype.some.call(document.querySelectorAll('button.ib'), function (b) {
        if (b._help !== entry || !b.offsetParent) return false;
        b.focus({ preventScroll: true });
        return true;
      });
    }
  }

  function later() { if (!timer) timer = setTimeout(scan, 80); }

  function close(returnFocus) {
    if (pop) { pop.remove(); pop = null; }
    if (current) {
      current.setAttribute('aria-expanded', 'false');
      if (returnFocus && document.contains(current)) current.focus({ preventScroll: true });
      current = null;
    }
  }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  function open(btn) {
    close();
    var e = btn._help;
    current = btn;
    btn.setAttribute('aria-expanded', 'true');
    pop = el('div', 'help-pop');
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', e.title);
    var head = el('div', 'help-head');
    head.appendChild(el('strong', '', e.title));
    var x = el('button', 'help-x', '×');
    x.type = 'button';
    x.setAttribute('aria-label', 'Close help');
    x.addEventListener('click', function () { close(true); });
    head.appendChild(x);
    pop.appendChild(head);
    var dl = el('dl');
    e.rows.forEach(function (r) { dl.appendChild(el('dt', '', r[0])); dl.appendChild(el('dd', '', r[1])); });
    pop.appendChild(dl);
    if (e.guide) {
      var more = el('button', 'help-more', 'More in How it works →');
      more.type = 'button';
      more.addEventListener('click', function () {
        close();
        if (window.PVTGuide) window.PVTGuide.open(e.guide);
      });
      pop.appendChild(more);
    }
    document.body.appendChild(pop);
    place();
    x.focus({ preventScroll: true });
  }

  /* Beside the button on a wide screen; a sheet along the bottom on a phone (CSS). */
  function place() {
    if (!pop || !current) return;
    if (window.matchMedia('(max-width: 640px)').matches) { pop.style.left = pop.style.top = ''; return; }
    var r = current.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
    var vw = document.documentElement.clientWidth, vh = window.innerHeight;
    var top = r.bottom + 8;
    if (top + h > vh - 8) top = Math.max(8, r.top - h - 8);
    pop.style.left = Math.max(8, Math.min(vw - w - 8, r.left - 14)) + 'px';
    pop.style.top = top + 'px';
  }

  function setOn(value) {
    on = !!value;
    try { localStorage.setItem(KEY, on ? '1' : '0'); } catch (e) { /* private browsing */ }
    var sw = document.getElementById('helpToggle');
    if (sw) sw.setAttribute('aria-pressed', String(on));
    if (on) scan();
    else {
      close();
      Array.prototype.forEach.call(document.querySelectorAll('button.ib'), function (b) { b.remove(); });
      Array.prototype.forEach.call(document.querySelectorAll('[data-help-named]'), function (n) {
        n.removeAttribute('aria-label');
        n.removeAttribute('data-help-named');
      });
    }
  }

  function boot() {
    var saved = null;
    try { saved = localStorage.getItem(KEY); } catch (e) { /* private browsing */ }
    var sw = document.getElementById('helpToggle');
    if (sw) sw.addEventListener('click', function () { setOn(!on); });

    /* capture phase: an "i" inside a label or summary must not also toggle it */
    document.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('button.ib') : null;
      if (b) {
        ev.preventDefault();
        ev.stopPropagation();
        if (current === b) close(); else open(b);
      } else if (pop && !pop.contains(ev.target)) close();
    }, true);
    document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && pop) close(true); });
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    new MutationObserver(later).observe(document.body, { childList: true, subtree: true });
    setOn(saved !== '0');
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
  }

  return { ENTRIES: ENTRIES, titleOf: titleOf, matches: matches, setOn: setOn };
});
