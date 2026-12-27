// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { addPainEntry, addPeriodEntry, addSymptomOccurrence, loadDayLogs, loadPeriods } from '../js/01-storage.js';
import { State } from '../js/02-state-theme.js';
import { addDays, formatISODate } from '../js/03-utils.js';
import { openDayEntry, renderCalendarView } from '../js/04-calendar.js';
import { extensionFor, markBleeding, periodActionFor, periodRangeLabel, shiftPeriodEdge, unmarkBleeding } from '../js/15-perioden.js';
import { closeEntrySheet } from '../js/16-tag-erfassen.js';

const P = (start, end, id = start) => ({ id, start, end });
const span = list => list.map(p => [p.start, p.end]);
const DEZ = P('2026-12-07', '2026-12-11');

describe('Perioden-Logik', () => {
  it('Blutung verlängert nach hinten und nach vorn, füllt Lücken', () => {
    expect(span(markBleeding([DEZ], '2026-12-13'))).toEqual([['2026-12-07', '2026-12-13']]);
    expect(span(markBleeding([DEZ], '2026-12-05'))).toEqual([['2026-12-05', '2026-12-11']]);
  });
  it('weit entfernt entsteht eine neue Periode', () => {
    expect(span(markBleeding([DEZ], '2026-12-27'))).toEqual([['2026-12-07', '2026-12-11'], ['2026-12-27', '2026-12-27']]);
  });
  it('schließt sich die Lücke, wird es eine Periode', () => {
    expect(span(markBleeding([P('2026-12-01', '2026-12-03'), P('2026-12-05', '2026-12-08')], '2026-12-04'))).toEqual([['2026-12-01', '2026-12-08']]);
  });
  it('wächst nie über eine andere Periode hinweg', () => {
    const lang = P('2026-12-05', '2026-12-20');
    const ext = extensionFor([P('2026-12-01', '2026-12-02'), P('2026-12-04', '2026-12-05')], '2026-12-08');
    expect(ext.period.start).toBe('2026-12-04');
    expect(extensionFor([P('2026-12-12', '2026-12-13'), lang].slice(1), '2026-12-22')).toBe(null);
  });
  it('"Nein" kürzt am Anfang, in der Mitte und am Ende, ein einzelner Tag entfällt', () => {
    expect(span(unmarkBleeding([DEZ], '2026-12-07'))).toEqual([['2026-12-08', '2026-12-11']]);
    expect(span(unmarkBleeding([DEZ], '2026-12-09'))).toEqual([['2026-12-07', '2026-12-08']]);
    expect(span(unmarkBleeding([DEZ], '2026-12-11'))).toEqual([['2026-12-07', '2026-12-10']]);
    expect(unmarkBleeding([P('2026-12-07', '2026-12-07')], '2026-12-07')).toEqual([]);
  });
  it('Beginn und Ende lassen sich nur gültig verschieben', () => {
    const one = [P('2026-12-07', '2026-12-07')];
    expect(shiftPeriodEdge(one, '2026-12-07', 'end', -1, '2026-12-27')).toBe(null);
    expect(shiftPeriodEdge([DEZ, P('2026-12-13', '2026-12-14')], DEZ.id, 'end', 1, '2026-12-27')).toBe(null);
    expect(span(shiftPeriodEdge([DEZ], DEZ.id, 'start', -1, '2026-12-27'))).toEqual([['2026-12-06', '2026-12-11']]);
  });
  it('bietet zum Tag die passende Aktion an', () => {
    const type = iso => (periodActionFor([DEZ], iso, '2026-12-27') || {}).type;
    expect(['2026-12-09', '2026-12-13', '2026-12-04', '2026-12-25', '2027-01-05'].map(type)).toEqual(['edit', 'until', 'from', 'start', undefined]);
  });
  it('schreibt den Zeitraum aus', () => {
    expect(periodRangeLabel(DEZ)).toBe('7. bis 11. Dezember');
    expect(periodRangeLabel(P('2026-11-29', '2026-12-03'))).toBe('29. November bis 3. Dezember');
  });
});

describe('Ansichten', () => {
  const day = n => formatISODate(addDays(new Date(), n));
  const cell = iso => document.querySelector(`#calendarMonths [data-date="${iso}"]`);
  const toastBtn = () => document.querySelector('.visibility-toast-btn');
  const pick = key => Array.from(document.querySelectorAll('#entrySheet [data-key]')).find(b => b.dataset.key === key);
  const log = iso => loadDayLogs().find(e => e.date === iso);

  /** Perioden-Tage liegen im laufenden Jahr, das der Kalender immer aufbaut. */
  const YEAR = new Date().getFullYear();
  const D = d => `${YEAR}-06-${String(d).padStart(2, '0')}`;

  function setup({ newEntry = false, newCalendar = false, detailLevel = 'quick' } = {}){
    Object.assign(State.settings, { newEntry, newCalendar, detailLevel });
    addPeriodEntry(D(7), D(11));
    State.periods = loadPeriods();
    State.dayLogs = new Map(loadDayLogs().map(e => [e.date, e]));
    renderCalendarView();
  }

  beforeEach(() => {
    closeEntrySheet();
    localStorage.clear();
    document.body.innerHTML = '<div id="app"></div>';
    vi.stubGlobal('IntersectionObserver', class { observe(){} disconnect(){} });
    Element.prototype.scrollIntoView = () => {};
  });

  it('bisheriger Kalender: Tipp mitten in die Periode fragt erst nach', () => {
    setup();
    cell(D(9)).click();
    expect(loadPeriods()).toHaveLength(1);
    expect(document.querySelector('.visibility-toast-text').textContent).toBe('Periode 7. bis 11. Juni löschen?');
    toastBtn().click();
    expect(loadPeriods()).toHaveLength(0);
    expect(cell(D(9)).className).not.toContain('has-period');
  });

  it('bisheriger Kalender: letzter Tag kürzt und zwei Tipps tragen ein, wie zuvor', () => {
    setup();
    cell(D(11)).click();
    expect(loadPeriods()[0].end).toBe(D(10));
    cell(D(28)).click();
    cell(D(30)).click();
    expect(span(loadPeriods())[1]).toEqual([D(28), D(30)]);
    expect(document.getElementById('dayPanel')).toBe(null);
  });

  it('neuer Kalender: Tipp ändert nichts, Knopf ändert, Rückgängig stellt her', () => {
    setup({ newCalendar: true });
    const before = localStorage.getItem('tracker_periods_v1');
    [7, 9, 11, 13, 28].forEach(d => cell(D(d)).click());
    expect(localStorage.getItem('tracker_periods_v1')).toBe(before);
    cell(D(13)).click();
    document.getElementById('dayPanelPeriodBtn').click();
    expect(loadPeriods()[0].end).toBe(D(13));
    expect(cell(D(13)).className).toContain('is-end');
    toastBtn().click();
    expect(localStorage.getItem('tracker_periods_v1')).toBe(before);
  });

  it('neuer Kalender: Periode ändern verschiebt und löscht mit Rückgängig', () => {
    setup({ newCalendar: true });
    cell(D(9)).click();
    document.getElementById('dayPanelPeriodBtn').click();
    document.querySelector('[data-edge="end"][data-delta="1"]').click();
    expect(loadPeriods()[0].end).toBe(D(12));
    document.getElementById('periodDeleteBtn').click();
    expect(loadPeriods()).toHaveLength(0);
    toastBtn().click();
    expect(span(loadPeriods())).toEqual([[D(7), D(12)]]);
  });

  it.each([
    [false, false, 'daySheetBackdrop'], [true, false, 'entrySheetBackdrop'],
    [false, true, 'daySheetBackdrop'], [true, true, 'entrySheetBackdrop']
  ])('newEntry=%s, newCalendar=%s öffnet das passende Eintragen', (newEntry, newCalendar, id) => {
    vi.useFakeTimers();
    setup({ newEntry, newCalendar, detailLevel: 'detailed' });
    // jsdom kennt onpointerdown nicht als Ereignis-Eigenschaft
    document.getElementById('calendarMonths').onpointerdown({ target: cell(D(20)), clientX: 0, clientY: 0 });
    vi.advanceTimersByTime(600);
    vi.useRealTimers();
    expect(document.querySelectorAll('.pain-sheet-backdrop')).toHaveLength(1);
    expect(document.getElementById(id)).not.toBe(null);
    if (newCalendar) expect(State.calendar.selectedDay).toBe(D(20));
    cell(D(20)).click(); // der click beim Loslassen wird geschluckt
    expect(document.querySelectorAll('.pain-sheet-backdrop')).toHaveLength(1);
  });

  it('neuer Kalender mit "Schnell" und altem Eintragen schaltet nur den Schmerztag um', () => {
    setup({ newCalendar: true });
    cell(D(20)).click();
    const btn = () => document.getElementById('dayPanelEntryBtn');
    expect(btn().textContent).toBe('Schmerztag eintragen');
    btn().click();
    expect(log(D(20)).pain).toHaveLength(1);
    expect(btn().textContent).toBe('Schmerztag entfernen');
    btn().click();
    expect(log(D(20))).toBe(undefined);
  });

  it('neues Eintragen: antippen wählt aus, nochmal antippen nimmt zurück', () => {
    setup({ newEntry: true });
    openDayEntry(D(20));
    pick('mood:reizbar').click();
    expect(log(D(20)).moods.map(m => [m.catalogId, m.loggedAt])).toEqual([['reizbar', null]]);
    expect(pick('mood:reizbar').getAttribute('aria-pressed')).toBe('true');
    pick('mood:reizbar').click();
    expect(log(D(20))).toBe(undefined);
  });

  it('neues Eintragen: heute bekommt eine Uhrzeit', () => {
    setup({ newEntry: true });
    openDayEntry(day(0));
    pick('symptom:muedigkeit').click();
    expect(log(day(0)).symptoms[0].loggedAt).toBeTruthy();
  });

  it('neues Eintragen: Stärke und Tageszeit, Abwählen mit Rückgängig', () => {
    setup({ newEntry: true });
    openDayEntry(D(20));
    pick('pain:kopf').click();
    const id = log(D(20)).pain[0].id;
    expect(log(D(20)).pain[0].intensity).toBe(null);
    pick(`str:${id}:7`).click();
    pick(`tod:${id}:evening`).click();
    expect(log(D(20)).pain[0]).toMatchObject({ category: 'kopf', intensity: 7, timeOfDay: 'evening' });
    pick('pain:kopf').click();
    expect(log(D(20))).toBe(undefined);
    toastBtn().click();
    expect(log(D(20)).pain[0]).toMatchObject({ category: 'kopf', intensity: 7, timeOfDay: 'evening' });
    expect(pick('pain:kopf').getAttribute('aria-pressed')).toBe('true');
  });

  it('neues Eintragen: mehrfach Erfasstes geht nicht still verloren', () => {
    addSymptomOccurrence(D(20), 'uebelkeit');
    addSymptomOccurrence(D(20), 'uebelkeit');
    addPainEntry(D(20), { category: 'kopf', intensity: 5, timeOfDay: null });
    setup({ newEntry: true });
    openDayEntry(D(20));
    expect(pick('symptom:uebelkeit').textContent).toContain('2×');
    pick('symptom:uebelkeit').click();
    toastBtn().click();
    expect(log(D(20)).symptoms).toHaveLength(2);
    expect(log(D(20)).pain).toHaveLength(1);
  });

  it('neues Eintragen: Periode, Notiz und onClose', () => {
    setup({ newEntry: true });
    const onClose = vi.fn();
    openDayEntry(D(12), onClose);
    pick('period:yes').click();
    expect(loadPeriods()[0].end).toBe(D(12));
    pick('period:no').click();
    expect(loadPeriods()[0].end).toBe(D(11));
    const note = document.getElementById('entryNote');
    note.value = 'Ibuprofen';
    note.dispatchEvent(new Event('input'));
    document.getElementById('entryDoneBtn').click();
    expect(log(D(12)).note).toBe('Ibuprofen');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('neues Eintragen: eigenes Symptom wird angelegt, ausgewählt und nicht doppelt', () => {
    setup({ newEntry: true });
    openDayEntry(D(20));
    const add = text => {
      pick('add:symptom').click();
      const form = document.querySelector('#entrySheet form');
      form.querySelector('input').value = text;
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    };
    add('<b>Schwindel</b>');
    add('müdigkeit');
    expect(State.customItems.symptoms.map(s => s.label)).toEqual(['<b>Schwindel</b>']);
    expect(log(D(20)).symptoms).toHaveLength(2);
    expect(document.querySelector('#entrySheet .pick b')).toBe(null);
  });
});
