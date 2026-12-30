import { beforeEach, describe, it, expect, vi } from 'vitest';
import { loadPeriods } from '../js/01-storage.js';
import { State } from '../js/02-state-theme.js';
import { addDays, computeCyclePhases, computeTodayOutlook, computeUpcomingPatterns, formatISODate, parseISODate } from '../js/03-utils.js';
import { bottomNavHTML, renderViewByState } from '../js/05-navigation.js';

const iso = (start, offset) => formatISODate(addDays(parseISODate(start), offset));
const period = (start, days = 5) => ({ id: 'p_' + start, start, end: iso(start, days - 1) });
// Zykluslängen 27, 31, 29, 29 -> erwartet wird nach 29 Tagen, also am 5. Januar
const periods = ['2026-08-13', '2026-09-09', '2026-10-10', '2026-11-08', '2026-12-07'].map(s => period(s));
const at = (date, list = periods) => computeTodayOutlook(list, parseISODate(date));

describe('computeTodayOutlook', () => {
  it('zählt die Tage bis zur erwarteten Periode und nennt die eigene Spanne', () => {
    const o = at('2026-12-27');
    expect(o).toMatchObject({ state: 'waiting', cycleDay: 21, daysUntil: 9, canStartPeriod: true, continuePeriod: null });
    expect([o.expected, o.rangeFrom, o.rangeTo].map(formatISODate)).toEqual(['2027-01-05', '2027-01-03', '2027-01-07']);
  });
  it('unterscheidet heute erwartet, überfällig und Erfassungslücke', () => {
    expect(at('2027-01-05').state).toBe('due');
    expect(at('2027-01-09')).toMatchObject({ state: 'overdue', daysUntil: -4 });
    expect(at('2027-02-10').state).toBe('gap');
  });
  it('erkennt die laufende Periode und bietet dann keinen neuen Start an', () => {
    expect(at('2026-12-08')).toMatchObject({ state: 'period', cycleDay: 2, canStartPeriod: false });
  });
  it('fragt nach, wenn erst der Anfang der Periode eingetragen ist', () => {
    const list = [...periods.slice(0, -1), period('2026-12-07', 1)];
    const o = at('2026-12-08', list);
    expect(o).toMatchObject({ state: 'ask', canStartPeriod: false });
    expect(o.continuePeriod.start).toBe('2026-12-07');
  });
  it('lässt kurz nach der Periode nur Verlängern zu, erst später einen neuen Start', () => {
    expect(at('2026-12-13')).toMatchObject({ state: 'waiting', canStartPeriod: false });
    expect(at('2026-12-13').continuePeriod).not.toBeNull();
    expect(at('2026-12-18')).toMatchObject({ canStartPeriod: false, continuePeriod: null });
    expect(at('2026-12-20').canStartPeriod).toBe(true);
  });
  it('kommt ohne oder mit nur einer Periode zurecht', () => {
    expect(at('2026-12-27', []).state).toBe('empty');
    expect(at('2026-12-27', [period('2026-12-07')])).toMatchObject({ state: 'first', expected: null, rangeFrom: null });
    expect(at('2026-12-01', [period('2026-12-07')]).state).toBe('empty');
  });
});

describe('computeCyclePhases', () => {
  const phases = (date, list = periods, showFertile = true) => computeCyclePhases(at(date, list), showFertile)
    .map(p => [p.id, formatISODate(p.fromDate), formatISODate(p.toDate), p.isNow]);

  it('nennt alle Phasen lückenlos bis zum Tag vor der nächsten Periode', () => {
    expect(phases('2026-12-27')).toEqual([
      ['period', '2026-12-07', '2026-12-11', false],
      ['follicular', '2026-12-12', '2026-12-15', false],
      ['fertile', '2026-12-16', '2026-12-22', false],
      ['luteal', '2026-12-23', '2027-01-04', true]
    ]);
  });
  it('lässt ausgeblendete fruchtbare Tage weg, ohne eine Lücke zu lassen', () => {
    expect(phases('2026-12-10', periods, false)).toEqual([
      ['period', '2026-12-07', '2026-12-11', true],
      ['follicular', '2026-12-12', '2026-12-20', false],
      ['luteal', '2026-12-21', '2027-01-04', false]
    ]);
  });
  it('verlängert die Lutealphase bis heute, wenn die Periode überfällig ist', () => {
    expect(phases('2027-01-09').at(-1)).toEqual(['luteal', '2026-12-23', '2027-01-09', true]);
  });
  it('lässt bei kurzem Zyklus die leere Follikelphase weg', () => {
    const short = ['2026-10-26', '2026-11-16', '2026-12-07'].map(s => period(s));
    expect(phases('2026-12-13', short).map(p => p.slice(0, 3))).toEqual([
      ['period', '2026-12-07', '2026-12-11'], ['fertile', '2026-12-12', '2026-12-14'], ['luteal', '2026-12-15', '2026-12-27']
    ]);
  });
  it('bleibt ohne Vorhersage und bei einer Erfassungslücke leer', () => {
    expect(phases('2026-12-27', [])).toEqual([]);
    expect(phases('2026-12-27', [period('2026-12-07')])).toEqual([]);
    expect(phases('2027-02-10')).toEqual([]);
  });
});

describe('computeUpcomingPatterns', () => {
  const p = (label, anchor, from, to) => ({ key: label, kind: 'symptom', label, anchor, from, to });
  const upcoming = (date, patterns, ...rest) =>
    computeUpcomingPatterns(patterns, at(date), parseISODate(date), ...rest).map(u => [u.label, formatISODate(u.from), u.isNow]);

  it('rechnet Muster in Kalendertage um und sortiert nach Beginn', () => {
    expect(upcoming('2026-12-27', [p('Müde', 'start', 1, 2), p('Mitte', 'mid', 14, 15), p('Kopf', 'end', 2, 2), p('Stress', 'end', 5, 5)]))
      .toEqual([['Stress', '2026-12-31', false], ['Kopf', '2027-01-03', false], ['Müde', '2027-01-05', false]]);
  });
  it('markiert begonnene Zeiträume und hält Horizont und Höchstzahl ein', () => {
    expect(upcoming('2026-12-19', [p('Mitte', 'mid', 12, 15), p('Kopf', 'end', 2, 2)])).toEqual([['Mitte', '2026-12-18', true]]);
    expect(upcoming('2026-12-27', [p('A', 'end', 1, 1), p('B', 'end', 2, 2)], 14, 1)).toEqual([['B', '2027-01-03', false]]);
  });
  it('rechnet bei überfälliger Periode ab heute', () => {
    expect(upcoming('2027-01-09', [p('Kopf', 'end', 2, 2), p('Müde', 'start', 1, 2)])).toEqual([['Müde', '2027-01-09', true]]);
  });
});

describe('Startseite „Heute“', () => {
  const tabs = () => [...bottomNavHTML('').matchAll(/data-tab="(\w+)"/g)].map(m => m[1]);
  const button = label => [...document.querySelectorAll('#todayScroll button')].find(b => b.textContent === label);
  beforeEach(() => {
    localStorage.clear();
    State.periods = [];
    State.dayLogs = new Map();
    State.settings.newHome = true;
    document.body.innerHTML = '<div id="app"></div>';
  });

  it('lässt die Markierung nur beim Wechsel des Reiters gleiten', () => {
    const slides = [];
    const proto = /** @type {any} */ (HTMLElement.prototype);
    proto.animate = function(){ if (this.className === 'nav-well') slides.push(this.closest('.nav-tab').dataset.tab); };
    const width = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(120);
    const hadMatchMedia = window.matchMedia;
    window.matchMedia = /** @type {any} */ (() => ({ matches: false }));
    try {
      renderViewByState({ view: 'today' });
      slides.length = 0;
      renderViewByState({ view: 'today' });
      expect(slides).toEqual([]);
      renderViewByState({ view: 'stats' });
      renderViewByState({ view: 'today' });
      expect(slides).toEqual(['stats', 'today']);
    } finally {
      delete proto.animate;
      width.mockRestore();
      window.matchMedia = hadMatchMedia;
    }
  });

  it('wechselt beim Ziehen der Markierung erst beim Loslassen, und nur einmal', () => {
    const proto = /** @type {any} */ (HTMLElement.prototype);
    proto.setPointerCapture = () => {};
    proto.getAnimations = () => [];
    const width = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(100);
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function(){
      const tab = this.closest('.nav-tab');
      return /** @type {any} */ ({ left: tab ? ['today', 'calendar', 'stats'].indexOf(tab.dataset.tab) * 100 : 0 });
    });
    const active = () => /** @type {HTMLElement} */ (document.querySelector('.nav-tab.is-active')).dataset.tab;
    const fire = (type, x) => {
      const e = new MouseEvent(type, { bubbles: true, clientX: x });
      Object.assign(e, { pointerId: 1, isPrimary: true });
      document.querySelector('.bottom-nav .is-active').dispatchEvent(e);
    };
    try {
      renderViewByState({ view: 'today' });
      const before = history.length;
      fire('pointerdown', 50); fire('pointermove', 150); fire('pointermove', 250);
      expect(active()).toBe('today');
      fire('pointerup', 250);
      expect(active()).toBe('stats');
      /** @type {HTMLElement} */ (document.querySelector('[data-tab="calendar"]')).click(); // nachgeschickter Klick
      expect(active()).toBe('stats');
      expect(history.length).toBe(before + 1);
      fire('pointerdown', 250); fire('pointermove', 50); fire('pointercancel', 50);
      expect(active()).toBe('stats');
    } finally {
      delete proto.setPointerCapture;
      delete proto.getAnimations;
      width.mockRestore();
      rect.mockRestore();
    }
  });

  it('steht nur bei eingeschaltetem Schalter als erster Reiter in der Leiste', () => {
    expect(tabs()[0]).toBe('today');
    State.settings.newHome = false;
    expect(tabs()).not.toContain('today');
  });
  it('zeigt die Zeiträume der Phasen direkt, ohne Antippen', () => {
    vi.useFakeTimers({ now: parseISODate('2026-12-27'), toFake: ['Date'] });
    try {
      State.periods = periods;
      renderViewByState({ view: 'today' });
      const rows = [...document.querySelectorAll('.today-phases li')].map(li => [...li.querySelectorAll('span')].map(s => s.textContent.replace(/\u00a0/g, ' ')));
      expect(rows).toEqual([
        ['Periode', '7. bis 11. Dez.'], ['Follikelphase', '12. bis 15. Dez.'],
        ['Fruchtbare Tage', '16. bis 22. Dez.'], ['Lutealphase · jetzt', '23. Dez. bis 4. Jan.']
      ]);
    } finally {
      vi.useRealTimers();
    }
  });
  it('trägt den Beginn der Periode ein und nimmt ihn zurück', () => {
    renderViewByState({ view: 'today' });
    button('Periode beginnt').click();
    const today = formatISODate(new Date());
    expect(loadPeriods()).toMatchObject([{ start: today, end: today }]);
    expect(document.querySelector('h1').textContent).toBe('Tag 1 deiner Periode');
    button('Rückgängig').click();
    expect(loadPeriods()).toEqual([]);
    expect(State.periods).toEqual([]);
  });
});
