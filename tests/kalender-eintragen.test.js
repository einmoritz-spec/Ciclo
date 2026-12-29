// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { addPainEntry, addPeriodEntry, addSymptomOccurrence, loadDayLogs, loadPeriods } from '../js/01-storage.js';
import { State } from '../js/02-state-theme.js';
import { addDays, formatISODate } from '../js/03-utils.js';
import { openDayEntry, renderCalendarView } from '../js/04-calendar.js';
import { canMarkBleeding, extensionFor, markBleeding, periodRangeLabel, unmarkBleeding } from '../js/15-perioden.js';
import { closeEntrySheet } from '../js/16-tag-erfassen.js';
import { APP_DATA } from '../js/data/app-data.js';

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
  it('Zukunft kann verlängern, aber nicht beginnen', () => {
    const can = iso => canMarkBleeding([DEZ], iso, '2026-12-12');
    expect(['2026-12-09', '2026-12-04', '2026-12-12', '2026-12-13', '2026-12-25'].map(can)).toEqual([true, true, true, true, false]);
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

  function setup({ newEntry = false, detailLevel = 'quick' } = {}){
    Object.assign(State.settings, { newEntry, detailLevel });
    addPeriodEntry(D(7), D(11));
    State.periods = loadPeriods();
    State.dayLogs = new Map(loadDayLogs().map(e => [e.date, e]));
    renderCalendarView();
  }

  beforeEach(() => {
    closeEntrySheet();
    localStorage.clear();
    State.customItems = { symptoms: [], moods: [] };
    document.body.innerHTML = '<div id="app"></div>';
    vi.stubGlobal('IntersectionObserver', class { observe(){} disconnect(){} });
    Element.prototype.scrollIntoView = () => {};
  });

  it('Kalender: Tipp mitten in die Periode fragt erst nach', () => {
    setup();
    cell(D(9)).click();
    expect(loadPeriods()).toHaveLength(1);
    expect(document.querySelector('.visibility-toast-text').textContent).toBe('Periode 7. bis 11. Juni löschen?');
    toastBtn().click();
    expect(loadPeriods()).toHaveLength(0);
    expect(cell(D(9)).className).not.toContain('has-period');
  });

  it('Kalender: wer den entfernten neuen Kalender anhatte, sieht den normalen', () => {
    State.settings['newCalendar'] = true;
    setup();
    expect(cell(D(9)).className).toContain('has-period');
    expect(document.querySelector('.cal-legend, .day-panel')).toBe(null);
    delete State.settings['newCalendar'];
  });

  it('Kalender: letzter Tag kürzt und zwei Tipps tragen ein, wie zuvor', () => {
    setup();
    cell(D(11)).click();
    expect(loadPeriods()[0].end).toBe(D(10));
    cell(D(28)).click();
    cell(D(30)).click();
    expect(span(loadPeriods())[1]).toEqual([D(28), D(30)]);
  });

  it.each([[false, 'daySheetBackdrop'], [true, 'entrySheetBackdrop']])('langer Druck, newEntry=%s, öffnet das passende Eintragen', (newEntry, id) => {
    vi.useFakeTimers();
    setup({ newEntry, detailLevel: 'detailed' });
    // jsdom kennt onpointerdown nicht als Ereignis-Eigenschaft
    document.getElementById('calendarMonths').onpointerdown({ target: cell(D(20)), clientX: 0, clientY: 0 });
    vi.advanceTimersByTime(600);
    vi.useRealTimers();
    expect(document.querySelectorAll('.pain-sheet-backdrop')).toHaveLength(1);
    expect(document.getElementById(id)).not.toBe(null);
    cell(D(20)).click(); // der click beim Loslassen wird geschluckt
    expect(document.querySelectorAll('.pain-sheet-backdrop')).toHaveLength(1);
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
    pick(`tod:pain:${id}:evening`).click();
    expect(log(D(20)).pain[0]).toMatchObject({ category: 'kopf', intensity: 7, timeOfDay: 'evening' });
    pick('pain:kopf').click();
    expect(log(D(20))).toBe(undefined);
    toastBtn().click();
    expect(log(D(20)).pain[0]).toMatchObject({ category: 'kopf', intensity: 7, timeOfDay: 'evening' });
    expect(pick('pain:kopf').getAttribute('aria-pressed')).toBe('true');
  });

  /** Hält einen Chip lange gedrückt und lässt los (der click danach gehört dazu). */
  function hold(key){
    vi.useFakeTimers();
    pick(key).dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    vi.advanceTimersByTime(600);
    vi.useRealTimers();
    document.getElementById('entrySheet').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  }
  const setTime = (input, value) => { input.value = value; input.dispatchEvent(new Event('change', { bubbles: true })); };
  const whens = () => Array.from(document.querySelectorAll('#entrySheet [data-when]'));

  it('neues Eintragen: langes Drücken wählt aus und öffnet Uhrzeit und Tageszeit', () => {
    setup({ newEntry: true });
    openDayEntry(D(20));
    hold('symptom:muedigkeit');
    const id = log(D(20)).symptoms[0].id;
    expect(whens()).toHaveLength(1);
    setTime(whens()[0], '19:30');
    expect(new Date(log(D(20)).symptoms[0].loggedAt).getHours()).toBe(19);
    expect(formatISODate(new Date(log(D(20)).symptoms[0].loggedAt))).toBe(D(20));
    expect(pick(`tod:symptom:${id}:evening`).getAttribute('aria-pressed')).toBe('true');
    // Eine andere Tageszeit ersetzt die Uhrzeit, die dann nicht mehr stimmt.
    pick(`tod:symptom:${id}:morning`).click();
    expect(log(D(20)).symptoms[0]).toMatchObject({ timeOfDay: 'morning', loggedAt: null });
    expect(whens()[0].value).toBe('');
    // Nochmal lange drücken nimmt nichts weg.
    hold('symptom:muedigkeit');
    expect(log(D(20)).symptoms).toHaveLength(1);
    pick('symptom:muedigkeit').click();
    expect(log(D(20))).toBe(undefined);
    toastBtn().click();
    expect(log(D(20)).symptoms[0].timeOfDay).toBe('morning');
  });

  it('neues Eintragen: noch einmal am selben Tag, einzeln entfernen', () => {
    setup({ newEntry: true });
    openDayEntry(D(20));
    hold('pain:kopf');
    pick('again:pain').click();
    expect(log(D(20)).pain).toHaveLength(2);
    setTime(whens()[1], '08:15');
    const [first, second] = log(D(20)).pain;
    pick(`str:${second.id}:6`).click();
    pick(`drop:pain:${first.id}`).click();
    expect(log(D(20)).pain).toMatchObject([{ id: second.id, intensity: 6, loggedAt: second.loggedAt }]);
    expect(second.loggedAt).toBeTruthy();
    pick('close:pain').click();
    expect(whens()).toHaveLength(0);
  });

  it('neues Eintragen: die automatische Uhrzeit markiert die Tageszeit', () => {
    setup({ newEntry: true });
    openDayEntry(day(0));
    hold('mood:reizbar');
    expect(whens()[0].value).toMatch(/^\d\d:\d\d$/);
    expect(document.querySelectorAll('#entrySheet [data-key^="tod:mood"][aria-pressed="true"]')).toHaveLength(1);
  });

  it('Kalender: Verlängern lässt sich zurücknehmen', () => {
    setup();
    cell(D(18)).click();
    expect(loadPeriods()[0].end).toBe(D(18));
    toastBtn().click();
    expect(loadPeriods()[0].end).toBe(D(11));
    expect(cell(D(15)).className).not.toContain('has-period');
  });

  it('Kalender: ohne Periode erklärt ein Hinweis, wie man anfängt', () => {
    setup();
    const hint = () => document.getElementById('calendarStartHint');
    expect(hint().hidden).toBe(true);
    localStorage.clear();
    State.periods = [];
    renderCalendarView();
    expect(hint().hidden).toBe(false);
    cell(D(7)).click();
    expect(hint().textContent).toContain('letzten Tag');
    cell(D(11)).click();
    expect(hint().hidden).toBe(true);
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
    pick('more:symptom').click();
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

  const keys = card => Array.from(document.querySelectorAll(`#entrySheet [data-card="${card}"] [data-key]`)).map(b => b.dataset.key.replace(/^(mood|pain|symptom):/, ''));
  const visit = (iso, fn) => { openDayEntry(iso); fn(); closeEntrySheet(); };

  it('neues Eintragen: ohne Einträge steht vorne eine feste Auswahl, der Rest unter "Mehr"', () => {
    setup({ newEntry: true });
    openDayEntry(D(20));
    expect(keys('mood')).toEqual(['energie', 'traurig', 'reizbar', 'ausgeglichen', 'more:mood']);
    expect(keys('pain')).toEqual(['unterleib', 'kopf', 'ruecken', 'more:pain']);
    expect(keys('symptom')).toEqual(['muedigkeit', 'blaehungen', 'heisshunger', 'more:symptom']);
  });

  it('neues Eintragen: das Häufigste rückt nach vorne', () => {
    [1, 2, 3].forEach(d => addSymptomOccurrence(D(d), 'licht'));
    [1, 2].forEach(d => addPainEntry(D(d), { category: 'magen', intensity: null, timeOfDay: null }));
    setup({ newEntry: true });
    openDayEntry(D(20));
    expect(keys('symptom')).toEqual(['licht', 'muedigkeit', 'blaehungen', 'more:symptom']);
    expect(keys('pain')).toEqual(['magen', 'unterleib', 'kopf', 'more:pain']);
  });

  it('neues Eintragen: "Mehr" klappt alles samt "+ Eigenes" auf und wieder zu', () => {
    setup({ newEntry: true });
    openDayEntry(D(20));
    pick('more:symptom').click();
    expect(keys('symptom')).toHaveLength(APP_DATA.SYMPTOM_CATEGORIES.length + 2);
    expect(pick('add:symptom')).toBeTruthy();
    expect(pick('more:symptom').getAttribute('aria-expanded')).toBe('true');
    expect(pick('more:symptom').textContent).toBe('Weniger');
    expect(document.activeElement).toBe(pick('more:symptom'));
    pick('add:symptom').click();
    pick('more:symptom').click();
    expect(keys('symptom')).toHaveLength(4);
    expect(document.querySelector('#entrySheet form')).toBe(null);
  });

  it('neues Eintragen: Gewähltes aus "Mehr" bleibt sichtbar, auch beim nächsten Öffnen', () => {
    setup({ newEntry: true });
    [1, 2].forEach(d => visit(D(d), () => ['muedigkeit', 'blaehungen', 'heisshunger'].forEach(id => pick(`symptom:${id}`).click())));
    openDayEntry(D(20));
    pick('more:symptom').click();
    pick('symptom:licht').click();
    pick('more:symptom').click();
    expect(keys('symptom')).toContain('licht');
    closeEntrySheet();
    openDayEntry(D(20));
    expect(pick('symptom:licht').getAttribute('aria-pressed')).toBe('true');
    // Abgewählt springt der Chip nicht weg, sonst ließe sich ein Fehltipp nicht zurücknehmen.
    pick('symptom:licht').click();
    expect(pick('symptom:licht').getAttribute('aria-pressed')).toBe('false');
    closeEntrySheet();
    openDayEntry(D(21));
    expect(pick('symptom:licht')).toBe(undefined);
  });

  it('neues Eintragen: Notizfeld erst nach "Schreiben", mit Notiz sofort', () => {
    setup({ newEntry: true });
    openDayEntry(D(20));
    const note = () => document.getElementById('entryNote');
    expect(note().hidden).toBe(true);
    pick('note').click();
    expect(note().hidden).toBe(false);
    expect(document.activeElement).toBe(note());
    expect(pick('note').hidden).toBe(true);
    note().value = 'Ibuprofen';
    note().dispatchEvent(new Event('input'));
    closeEntrySheet();
    openDayEntry(D(20));
    expect(note().hidden).toBe(false);
    expect(note().value).toBe('Ibuprofen');
  });

  it('neues Eintragen: das Datum ist die Überschrift', () => {
    setup({ newEntry: true });
    openDayEntry(day(0));
    expect(document.getElementById('entryTitle').textContent).toMatch(/^Heute, \d+\. \S+$/);
    openDayEntry('2026-06-20');
    expect(document.getElementById('entryTitle').textContent).toBe('Samstag, 20. Juni');
  });
});
