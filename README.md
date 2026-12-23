<img src="pvt/favicon.svg" width="72" height="72" alt="PhaseWiz logo" align="right">

# PhaseWiz

**Black-Oil PVT Generator**

**© 2026 Ankaj Kumar Sinha** &middot; [PolyForm Noncommercial 1.0.0](LICENSE)

An interactive, dependency-free PVT generator for **oil reservoirs** and **gas
reservoirs** (dry gas and wet gas), plus formation water &mdash; built for field
development work, with tables that go straight into a reservoir simulator.

**Live: https://authorankaj-glitch.github.io/Black-Oil-PVT-Generator/**

Or open `pvt/index.html` from a local clone. There is no build step, no server
and no network access: everything is computed in the browser, so confidential
fluid data never leaves your machine.

## What it does

Takes routine field inputs &mdash; stock-tank oil gravity, separator gas
gravity, reservoir temperature, and either the solution GOR or a measured
bubble-point pressure &mdash; and builds a complete, self-consistent PVT model.

| Phase | Properties |
|---|---|
| Oil | P<sub>b</sub>, R<sub>s</sub>(p), B<sub>o</sub>(p), &mu;<sub>o</sub>(p), &rho;<sub>o</sub>(p), c<sub>o</sub>(p), saturated and undersaturated |
| Gas | z(p), B<sub>g</sub>(p), &rho;<sub>g</sub>(p), c<sub>g</sub>(p), &mu;<sub>g</sub>(p), with non-hydrocarbon corrections |
| Water | B<sub>w</sub>(p), &mu;<sub>w</sub>(p), c<sub>w</sub>(p), &rho;<sub>w</sub>(p) at a given brine salinity (entered in ppm NaCl) |

Switch the input panel to **Gas reservoir** to model a dry gas or a wet gas from
the separator gas gravity, and &mdash; for a wet gas &mdash; the condensate-gas
ratio and condensate gravity: the reservoir gas is recombined with its
condensate (McCain), and every gas property is reported per standard volume of
separator gas. Both fluids are single-phase in the reservoir; a retrograde gas
condensate is out of scope, as its drop-out below the dew point needs a CCE/CVD
study or a compositional model.

Nineteen published correlations across the three phases, each carrying the
applicability range of the data it was fitted to; inputs outside that range
raise a QC warning before anything is exported. The **Correlation spread** view
evaluates every correlation on the current fluid, which is the honest
uncertainty band to quote when no laboratory study is available.

Laboratory data is optional, and the page asks at the start how it will be
used (the *Laboratory data* choice in the case inputs changes it later):

- **None** &mdash; tables from the published correlations.
- **One PVT report** &mdash; the **Lab data & tuning** tab takes the study as a
  table (pressure, R<sub>s</sub>, B<sub>o</sub>, oil viscosity, gas z and
  viscosity &mdash; paste straight from a spreadsheet), checks it (sampling
  conditions, trends, B<sub>o</sub>&ndash;R<sub>s</sub> consistency, points out
  of line), ranks every correlation by its fit before and after tuning,
  regresses one multiplier per property, and builds the final tables and
  simulator decks from the tuned correlations.
- **Several PVT reports** (oil reservoirs) &mdash; the **PVT samples & tuning**
  tab screens every sample from the reservoir: each on its own, then against
  the others (bias against the correlation by a robust z-score, oil gravity,
  and for bottomhole samples temperature, P<sub>b</sub> and R<sub>sb</sub>
  against the depth trend of the other samples). Samples that fail are left
  out (the engineer can override), and one set of multipliers is fitted to all
  the accepted samples together &mdash; a field-wide correction, each sample at
  its own R<sub>sb</sub> and temperature.

The multipliers and the fit are written into every deck header.

Reports can also start from the laboratory tests as issued, on the **PVT
reports & QC** tab: composition, CCE, differential liberation, separator tests
and viscosity for an oil; well-stream composition, recombination, CCE and gas
viscosity for a dry or wet gas. Type or paste them, or import one CSV per report
(download the template from the tab; files saved from Excel, with semicolons and
decimal commas or tab-separated, all read). Every test is checked for internal
consistency &mdash; bubble points that agree, the CCE Y-function, undersaturated
volumes and densities, a stage-by-stage DL density mass balance, the separator
test against the bubble-point density, the composition and its Hoffman plot, the
bubble point a Peng&ndash;Robinson equation of state gives from the composition,
viscosity trends and dB<sub>o</sub>/dp &lt; B<sub>g</sub>dR<sub>s</sub>/dp.
Readings that fail are flagged and can be left out with a click. The DL is
converted to the separator basis (Amyx et al. or the ratio form), and the
accepted, finalised data goes to the one-report tuning or to the PVT samples. A
report with a composition also draws a computed phase envelope in place of the
schematic one.

**Save project** writes the whole session &mdash; inputs for both fluids, units,
laboratory data, samples and choices &mdash; to a JSON file that **Open project**
reads back, so a study can be stopped midway and picked up later or elsewhere.
The page also keeps its state in the browser between visits.

Two cursor-linked pictures follow the same pressure as every chart on the page,
and both change with the fluid: for oil, a barrel showing gas coming out of
solution and a bubble-point-anchored envelope; for gas, a barrel of expanding
reservoir gas whose molecule density tracks &rho;<sub>g</sub>, and an envelope
that places the reservoir and the separator relative to the cricondentherm
&mdash; which is what separates a dry gas from a wet one.

## Export

| Format | Contents |
|---|---|
| ECLIPSE / OPM Flow / tNavigator (`.INC`) | oil: `DENSITY`, `PVTO`, `PVDG`, `PVTW`, `ROCK`; gas: `DENSITY`, `PVDG`, `PVTW`, `ROCK` &mdash; FIELD or METRIC |
| CMG IMEX (`.dat`) | oil: `*MODEL *BLACKOIL`, `*PVT *BG`, `*CO`/`*CVO`; dry gas: `*MODEL *GASWATER` + `*PVTG`; wet gas: `*MODEL *GASWATER_WITH_CONDENSATE` + `*PVTG *RV` &mdash; FIELD or SI |
| CSV / JSON | the full property table, and the complete model for scripting |
| PDF report | an executive summary, the key results, inputs, QC, tuning, key plots and worked calculations &mdash; FIELD or METRIC |

Every export carries a header recording the inputs, the correlations used and
any QC warnings, so a deck can be traced back to the assumptions that produced
it.

The correlation library is also a set of UMD modules, so the same files the
page loads can be used from Node:

```js
const Model = require('./pvt/js/pvt-model.js');
const Exp   = require('./pvt/js/export.js');
const m = Model.build({ api: 35, gammaG: 0.75, rsb: 600, tempF: 180, pMax: 6000 });
console.log(Exp.eclipse(m, 'field'));

// wet gas
const g = Model.build({ fluid: 'gas', gasKind: 'wet', gammaG: 0.68, cgr: 12,
                        apiC: 58, tempF: 230, pMax: 6000 });
console.log(Exp.generate(g, 'cmg', 'field'));

// PDF report (Uint8Array)
const Rep = require('./pvt/js/report-pdf.js');
require('fs').writeFileSync('report.pdf', Rep.build(m, { project: 'Field X', units: 'metric' }));
```

## What's new

**2.0.0** &mdash; an optional **EOS study** tab (characterise a composition,
simulate CCE, DL, separator and CVD tests, run a guided regression, get
black-oil tables and ECLIPSE E300, tNavigator and CMG GEM decks) with a
**3D phase diagram**; **information icons** beside inputs, results and charts;
**How it works** rebuilt with contents, search, a quick start and a glossary;
layout fixes. The McCain undersaturated compressibility option is removed.

**1.8.0 (2026-11-22)** &mdash; a **Recovery** tab: screening recovery factors from
the PVT model (expansion, Muskat solution-gas drive, Buckley&ndash;Leverett water
drive, gas p/z and trapped gas, API cross-check) with default rock properties
you can override, sensitivity bands and the basis of every number; plus
**oil-based mud contamination** on the PVT reports & QC tab (skimming and
subtraction, with Rs, Bo, API, viscosity and the bubble point taken back to the
clean oil before tuning). A **Samples** tab compares the accepted PVT
reports side by side (compositions, key properties, curves, phase envelopes,
depth trends), and charts against pressure now track together across tabs.

**1.7.2 (2026-11-05)** &mdash; the PDF report footer no longer runs into the
page number.

**1.7.1 (2026-11-05)** &mdash; a browser now always loads the current release
instead of last release's cached scripts.

**1.7.0 (2026-11-05)** &mdash; the tool is now **PhaseWiz**, with a new logo: a
phase envelope with a spark at the critical point, and the licence is now
PolyForm Noncommercial 1.0.0. Deck, CSV, JSON, PDF and
project-file headers carry the new name.

**1.6.1 (2026-10-17)** &mdash; the PDF report gets its own Download PDF report
button in the Export tab, outside the Format list.

**1.6.0 (2026-10-17)** &mdash; a PDF report from the Export tab: an executive
summary, the key results, the inputs, QC and tuning, the key plots and worked
calculations with the numbers substituted.

**1.5.0 (2026-10-16)** &mdash; the PVT reports & QC tab: laboratory reports as
issued, consistency checks, the separator correction of DL data and a
Peng&ndash;Robinson envelope from the composition. Every major update, with
what it added and changed, is listed in [`CHANGELOG.md`](CHANGELOG.md).

## Documentation

[`pvt/README.md`](pvt/README.md) covers the full correlation list with
references, the calculation sequence, laboratory calibration, the QC checks, the
construction of the schematic phase envelope, and the limitations worth stating
in a report.

## Tests

```bash
node pvt/tests/run-tests.js
```

360 checks: reference values for every correlation, the physical invariants a
simulator depends on, cross-agreement between the z-factor fits, deck structure
and unit conversions for each export format, a sweep of 849 fluid/correlation
combinations, and the gas-reservoir model (recombination, separator-basis
B<sub>g</sub>/E<sub>g</sub>, envelope classification, ECLIPSE and CMG gas deck
structure, a 192-case gas sweep), and the regression against laboratory data
(recovery of known multipliers from synthetic data, correlation ranking,
deck headers), the several-report screening (each fault in a synthetic field
caught by the right check, depth trends, overrides, field-wide multipliers
recovered), the PVT report reader and QC (faults planted in example reports
caught, the separator correction, spreadsheet-saved CSV files, the
Peng&ndash;Robinson bubble point), the mud-contamination estimates and
corrections (a known filtrate share recovered from synthetic data by both
methods) and project files.

## Deployment

Published to GitHub Pages by
[`.github/workflows/pages.yml`](.github/workflows/pages.yml) on every push to
`main`. The workflow runs the test suite first and deploys only if it passes, so
a broken correlation cannot reach the live page.

## License

Copyright &copy; 2026 Ankaj Kumar Sinha. Licensed under the
[PolyForm Noncommercial License 1.0.0](LICENSE).

* **Free for noncommercial use** &mdash; personal study, research,
  teaching, hobby projects, and use by charities, educational and research
  institutions, public bodies and other noncommercial organisations.
* **Commercial use** &mdash; including use in a company's paid work for
  clients or its own operations &mdash; needs a separate licence. Contact the
  author through GitHub ([@authorankaj-glitch](https://github.com/authorankaj-glitch)).
* Copies and derived works must carry the licence terms (or their URL) and the
  `Required Notice:` line at the top of [`LICENSE`](LICENSE).

Releases up to and including 1.6.1 were published under the MIT licence, and
copies obtained under it keep those terms. The correlations themselves are
published science, cited in [pvt/README.md](pvt/README.md); the licence covers
the implementation.
