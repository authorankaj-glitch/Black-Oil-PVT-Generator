/* PhaseWiz -- Black-Oil PVT Generator
 * Designed and developed by Ankaj Kumar Sinha.
 * Copyright (c) 2026 Ankaj Kumar Sinha. PolyForm Noncommercial License 1.0.0 (see LICENSE).
 */

/*
 * guide.js -- behaviour of the "How it works" tab (contents, search, open and
 * close, the correlation range table) and the "View results" button on narrow
 * screens. The text of the guide is plain HTML in index.html.
 *
 * Note: the page keeps shared cases in location.hash, so the contents list uses
 * buttons and scrolling, never #anchor links.
 */
(function () {
  'use strict';

  var guide = document.getElementById('guide');
  if (!guide) return;

  function all(sel, from) { return Array.prototype.slice.call((from || guide).querySelectorAll(sel)); }
  var topics = all('.g-topic');

  /* Open one topic (showing the tab first) and bring it into view. */
  function open(id) {
    var topic = document.getElementById(id);
    if (!topic) return;
    var tab = document.getElementById('tab-notes');
    if (tab.getAttribute('aria-selected') !== 'true') tab.click();
    clearSearch();
    topic.open = true;
    topic.scrollIntoView({ block: 'start' });
    topic.querySelector('summary').focus({ preventScroll: true });
  }

  function clearSearch() {
    var q = document.getElementById('g-q');
    if (q.value) { q.value = ''; search(''); }
  }

  /* Treat dashes, curly quotes and odd spaces as what a keyboard types. */
  function plain(s) {
    return s.toLowerCase().replace(/[\u2010-\u2015\u2212]/g, '-').replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ').trim();
  }
  var openBefore = null;   /* which topics were open when the search began */

  /* Show only the topics that contain every word typed; open those that match. */
  function search(words) {
    var needle = plain(words), terms = needle.split(' '), found = 0;
    if (needle && !openBefore) openBefore = topics.map(function (t) { return t.open; });
    topics.forEach(function (t) {
      var text = plain(t.textContent);
      var hit = !needle || terms.every(function (w) { return text.indexOf(w) >= 0; });
      t.hidden = !hit;
      if (needle) t.open = hit;
      var link = guide.querySelector('[data-g-go="' + t.id + '"]');
      if (link) link.hidden = !hit;
      if (hit) found++;
    });
    if (!needle && openBefore) {
      topics.forEach(function (t, i) { t.open = openBefore[i]; });
      openBefore = null;
    }
    all('.g-group').forEach(function (g) { g.hidden = !g.querySelector('.g-topic:not([hidden])'); });
    document.getElementById('g-count').textContent =
      !needle ? '' : found ? found + (found === 1 ? ' topic' : ' topics') + ' found' : 'No topic contains that';
  }

  /* Published applicability ranges, read from the library so they cannot drift. */
  function rangeTable() {
    var host = document.getElementById('g-ranges');
    if (!host || !window.PVTCorr) return;
    var names = {
      standing: ['Standing (1947)', 'Pb, Rs, Bo'],
      vasquezBeggs: ['Vasquez & Beggs (1980)', 'Pb, Rs, Bo, co, undersaturated viscosity'],
      glaso: ['Glaso (1980)', 'Pb, Rs, Bo, dead-oil viscosity; North Sea'],
      alMarhoun: ['Al-Marhoun (1988)', 'Pb, Rs, Bo; Middle East'],
      petroskyFarshad: ['Petrosky & Farshad (1993)', 'Pb, Rs, Bo, co, undersaturated viscosity; Gulf of Mexico'],
      lasater: ['Lasater (1958)', 'Pb, Rs'],
      beggsRobinson: ['Beggs & Robinson (1975)', 'Dead and saturated viscosity'],
      beal: ['Beal (1946)', 'Dead-oil viscosity'],
      ngEgbogah: ['Ng & Egbogah (1983)', 'Dead-oil viscosity'],
      chewConnally: ['Chew & Connally (1959)', 'Saturated viscosity']
    };
    var cols = [['api', 'Oil °API'], ['tempF', 'T, °F'], ['rsb', 'Rsb, scf/STB'], ['pb', 'Pb, psia'], ['gammaG', 'Gas gravity']];
    var table = document.createElement('table');
    var head = table.createTHead().insertRow();
    ['Correlation', 'Used for'].concat(cols.map(function (c) { return c[1]; })).forEach(function (h) {
      var th = document.createElement('th'); th.textContent = h; head.appendChild(th);
    });
    var body = table.createTBody();
    Object.keys(names).forEach(function (k) {
      var r = window.PVTCorr.RANGES[k];
      if (!r) return;
      var row = body.insertRow();
      row.insertCell().textContent = names[k][0];
      row.insertCell().textContent = names[k][1];
      cols.forEach(function (c) {
        row.insertCell().textContent = r[c[0]] ? r[c[0]][0] + ' – ' + r[c[0]][1] : '—';
      });
    });
    host.appendChild(table);
  }

  guide.addEventListener('click', function (ev) {
    var go = ev.target.closest('[data-g-go]');
    if (go) { open(go.getAttribute('data-g-go')); return; }
    var all_ = ev.target.closest('[data-g-all]');
    if (all_) {
      var value = all_.getAttribute('data-g-all') === 'open';
      topics.forEach(function (t) { if (!t.hidden) t.open = value; });
      return;
    }
    if (ev.target.closest('[data-g-top]')) guide.scrollIntoView({ block: 'start' });
  });
  document.getElementById('g-q').addEventListener('input', function (ev) { search(ev.target.value); });
  rangeTable();
  window.PVTGuide = { open: open };

  /* ---- "View results": on a narrow screen the results sit below the inputs ---- */
  var jump = document.getElementById('viewResults');
  var results = document.querySelector('.layout > main');
  if (!jump || !results) return;
  function placeJump() {
    var narrow = window.matchMedia('(max-width: 960px)').matches;
    jump.hidden = !(narrow && results.getBoundingClientRect().top > window.innerHeight * 0.85);
  }
  jump.addEventListener('click', function () { results.scrollIntoView({ block: 'start', behavior: 'smooth' }); });
  window.addEventListener('scroll', placeJump, { passive: true });
  window.addEventListener('resize', placeJump);
  placeJump();
})();
