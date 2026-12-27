import { togglePainDayQuick } from './01-storage.js';
import { State, isNewViewOn, moodCatalog, symptomCatalog } from './02-state-theme.js';
import { addDays, buildSearchOccurrences, computeCycleStats, cyclePositionForDate, daysBetween, escapeAttr, formatISODate, isToday, parseISODate } from './03-utils.js';
import { openDayEntry, refreshDayCells } from './04-calendar.js';
import { markBleedingAndSave, openPeriodEditSheet, periodActionFor, periodOn } from './15-perioden.js';

/* ---------------------------------------------------
   NEUER KALENDER (Schalter "newCalendar", APP_DATA.NEW_VIEWS)
   Ein Tipp zeigt den Tag in der Karte unter dem Kalender, geändert wird nur
   über deren Knöpfe. Monatsliste, Nachladen und Scrollen kommen unverändert
   aus 04-calendar.js, hier liegen nur Aussehen der Tage, Legende und Tageskarte.
--------------------------------------------------- */

const KINDS = [
  { id: 'pain', label: 'Schmerz' },
  { id: 'symptom', label: 'Symptom' },
  { id: 'mood', label: 'Stimmung' },
  { id: 'note', label: 'Notiz' }
];
const dot = kind => `<i class="cal-dot cal-dot--${kind}"></i>`;

/** iso -> Tag der erwarteten Periode (1, 2, ...) */
let expectedDays = new Map();
/** Alle Tage, an denen sie beginnen könnte (Streuung der letzten Zyklen) */
let possibleDays = new Set();

/** Einmal pro Änderung an den Perioden, nicht pro Tageszelle. */
export function updateExpectedDays(){
  expectedDays = new Map();
  possibleDays = new Set();
  const stats = computeCycleStats(State.periods, State.today);
  if (!stats.hasData) return;
  const todayISO = formatISODate(State.today);
  const length = Math.max(1, Math.round(stats.avgPeriodLength || 1));
  (stats.predictedPeriodStarts || []).forEach(start => {
    for (let i = 0; i < length; i++){
      const iso = formatISODate(addDays(start, i));
      if (iso >= todayISO && !periodOn(State.periods, iso)) expectedDays.set(iso, i + 1);
    }
  });
  (stats.predictedPeriodDays || []).forEach(d => possibleDays.add(d.iso));
}

function kindsOn(iso){
  const e = State.dayLogs.get(iso);
  if (!e) return [];
  return KINDS.filter(k => k.id === 'pain' ? e.pain.length : k.id === 'symptom' ? e.symptoms.length : k.id === 'mood' ? e.moods.length : !!e.note);
}

/** Klassen, Inhalt und Vorlesetext einer Tageszelle.
    @param {string} iso @param {Date} date */
export function newDayCell(iso, date){
  const period = periodOn(State.periods, iso);
  const expected = !period && expectedDays.has(iso);
  const classes = ['day-cell', 'cal-day'];
  if (period || expected){
    const inBand = d => { const n = formatISODate(addDays(date, d)); return period ? n >= period.start && n <= period.end : expectedDays.has(n); };
    const weekday = (date.getDay() + 6) % 7;
    const lastOfMonth = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
    classes.push(period ? 'is-period' : 'is-expected');
    // Echtes Ende: rund. Umbruch an Woche oder Monat: Band läuft sichtbar weiter.
    if (!inBand(-1)) classes.push('is-start');
    else if (weekday === 0 || date.getDate() === 1) classes.push('is-wrap-start');
    if (!inBand(1)) classes.push('is-end');
    else if (weekday === 6 || date.getDate() === lastOfMonth) classes.push('is-wrap-end');
  }
  const today = isToday(date);
  if (today) classes.push('is-now');
  const kinds = kindsOn(iso);
  const label = [
    date.toLocaleDateString('de-DE', { day: 'numeric', month: 'long' }),
    today && 'heute', period && 'Periode', expected && 'Periode erwartet', ...kinds.map(k => k.label)
  ].filter(Boolean).join(', ');
  return {
    className: classes.join(' '),
    label,
    pressed: State.calendar.selectedDay === iso,
    inner: `<span class="day-num">${date.getDate()}</span><span class="cal-dots">${kinds.map(k => dot(k.id)).join('')}</span>`
  };
}

export function newDayCellHTML(iso, date){
  const c = newDayCell(iso, date);
  return `<button type="button" class="${c.className}" data-date="${iso}" aria-pressed="${c.pressed}" aria-label="${c.label}">${c.inner}</button>`;
}

export function calendarLegendHTML(){
  return `<div class="cal-legend">
    <span><i class="cal-key"></i>Periode</span><span><i class="cal-key cal-key--expected"></i>erwartet</span>
    ${KINDS.map(k => `<span>${dot(k.id)}${k.label}</span>`).join('')}
  </div>`;
}

/** Zeile unter dem Datum: Periodentag, Erwartung oder Zyklustag. */
function dayStatusText(iso){
  const period = periodOn(State.periods, iso);
  if (period) return `Tag ${daysBetween(parseISODate(period.start), parseISODate(iso)) + 1} der Periode`;
  if (expectedDays.has(iso)) return `Periode erwartet, etwa Tag ${expectedDays.get(iso)}`;
  if (possibleDays.has(iso)) return 'Periode möglich';
  if (iso > formatISODate(State.today)) return '';
  const pos = cyclePositionForDate(iso, State.periods);
  // Nach langer Pause ohne Eintrag sagt die Zahl nichts mehr aus.
  return pos && pos.cycleDay <= 60 ? `Zyklustag ${pos.cycleDay}` : '';
}

/** Einträge des Tages; dasselbe Symptom mehrmals wird zu einer Zeile mit Anzahl. */
function dayItemsHTML(iso){
  const log = State.dayLogs.get(iso);
  const rows = [];
  (log ? buildSearchOccurrences([log], symptomCatalog(), moodCatalog()) : []).forEach(o => {
    const same = o.kind !== 'pain' && rows.find(r => r.key === o.key);
    if (same) same.count++;
    else rows.push({ ...o, count: 1 });
  });
  if (!rows.length) return '<p class="entry-hint">Nichts eingetragen</p>';
  return `<ul class="day-panel-list">${rows.map(r => {
    const detail = r.kind === 'pain' ? r.detail.replace(/(\d+)\/10/, '$1 von 10') : r.count > 1 ? `${r.count}×` : '';
    return r.kind === 'note'
      ? `<li>${dot('note')}<span class="day-panel-note">${escapeAttr(r.detail)}</span></li>`
      : `<li>${dot(r.kind)}<b>${escapeAttr(r.label)}</b><span>${escapeAttr(detail)}</span></li>`;
  }).join('')}</ul>`;
}

/** Was macht der Eintragen-Knopf? Im bisherigen Eintragen mit Detailgrad
    "Schnell" gibt es nur den pauschalen Schmerztag, dann schaltet er den um,
    solange an dem Tag nichts Genaueres steht. */
function entryAction(iso){
  const log = State.dayLogs.get(iso);
  if (!isNewViewOn('newEntry') && State.settings.detailLevel !== 'detailed'){
    if (!log) return { label: 'Schmerztag eintragen', quick: true };
    const onlyGenericPain = !log.note && !log.symptoms.length && !log.moods.length
      && log.pain.every(p => !p.category && p.intensity == null);
    if (onlyGenericPain) return { label: 'Schmerztag entfernen', quick: true };
  }
  return { label: log ? 'Bearbeiten' : 'Eintragen', quick: false };
}

/** Zeichnet Tage und Karte neu; ohne Wirkung, wenn der Kalender nicht zu sehen ist. */
function refreshCalendar(){
  if (!document.getElementById('dayPanel')) return;
  updateExpectedDays();
  refreshDayCells();
  renderDayPanel();
}

export function renderDayPanel(){
  const panel = document.getElementById('dayPanel');
  const iso = State.calendar.selectedDay;
  if (!panel || !iso) return;
  const date = parseISODate(iso);
  const action = periodActionFor(State.periods, iso, formatISODate(State.today));
  const entry = entryAction(iso);
  const status = dayStatusText(iso);
  const dateText = date.toLocaleDateString('de-DE', isToday(date) ? { day: 'numeric', month: 'long' } : { weekday: 'long', day: 'numeric', month: 'long' });
  panel.innerHTML = `
    <div class="day-panel-inner">
      <div class="day-panel-head" aria-live="polite"><h2>${isToday(date) ? 'Heute, ' : ''}${dateText}</h2>${status ? `<p class="entry-hint">${status}</p>` : ''}</div>
      ${dayItemsHTML(iso)}
      <div class="day-panel-actions">
        <button type="button" class="entry-btn" id="dayPanelEntryBtn">${entry.label}</button>
        ${action ? `<button type="button" class="entry-btn entry-btn--quiet" id="dayPanelPeriodBtn">${action.label}</button>` : ''}
      </div>
    </div>`;
  const focusAgain = id => { const el = document.getElementById(id); if (el) el.focus({ preventScroll: true }); };
  document.getElementById('dayPanelEntryBtn').onclick = () => {
    if (!entry.quick) return openDayEntry(iso, refreshCalendar);
    State.dayLogs = new Map(togglePainDayQuick(iso).map(e => [e.date, e]));
    refreshCalendar();
    focusAgain('dayPanelEntryBtn');
  };
  if (action) document.getElementById('dayPanelPeriodBtn').onclick = () => {
    if (action.type === 'edit') return openPeriodEditSheet(action.period.id, refreshCalendar);
    markBleedingAndSave(iso, refreshCalendar);
    focusAgain('dayPanelPeriodBtn');
  };
}

/** Tipp auf einen Tag: nur zeigen, nichts ändern. */
export function selectDay(iso){
  State.calendar.selectedDay = iso;
  refreshDayCells();
  renderDayPanel();
  // Die Karte kann höher geworden sein und den Tag verdecken.
  const cell = document.querySelector(`#calendarMonths [data-date="${iso}"]`);
  if (cell) cell.scrollIntoView({ block: 'nearest' });
}

/** Langer Druck: direkt zum Eintragen. */
export function longPressDay(iso){
  selectDay(iso);
  document.getElementById('dayPanelEntryBtn').click();
}
