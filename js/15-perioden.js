import { generatePeriodId, savePeriods } from './01-storage.js';
import { State, showToast } from './02-state-theme.js';
import { addDays, daysBetween, escapeAttr, formatISODate, parseISODate } from './03-utils.js';
import { APP_DATA } from './data/app-data.js';

/**
 * @typedef {import('./types.js').Period} Period
 */

/* ---------------------------------------------------
   PERIODEN ÄNDERN
   Logik für das neue Eintragen (16-tag-erfassen.js). Der obere Teil sind reine
   Funktionen: Liste rein, neue Liste raus, die Eingabe bleibt unverändert.
   Gespeichert wird nur über commitPeriods(), das immer "Rückgängig" anbietet.

   Der Kalender (handleDayClick() in 04-calendar.js) behält seine eigene
   Klick-Logik und nutzt von hier nur periodRangeLabel().
--------------------------------------------------- */

const shiftISO = (iso, n) => formatISODate(addDays(parseISODate(iso), n));
const isoDiff = (a, b) => daysBetween(parseISODate(a), parseISODate(b));
const byStart = (a, b) => a.start.localeCompare(b.start);

/** @param {Period[]} periods @param {string} iso */
export function periodOn(periods, iso){
  return periods.find(p => iso >= p.start && iso <= p.end) || null;
}

/** Nachbar-Periode, die sich bis zu diesem Tag verlängern lässt. Wie im
    Kalender gilt die Grenze MAX_SELECTION_RANGE_DAYS, hier aber in
    beide Richtungen. Es zählen nur die direkten Nachbarn, damit keine Periode
    über eine andere hinweg wächst; bei zwei Treffern gewinnt der kleinere
    Abstand.
    @param {Period[]} periods @param {string} iso
    @returns {{period: Period, edge: 'start'|'end'}|null} */
export function extensionFor(periods, iso){
  const max = APP_DATA.CYCLE_DEFAULTS.MAX_SELECTION_RANGE_DAYS;
  const sorted = [...periods].sort(byStart);
  const prev = sorted.filter(p => p.end < iso).pop();
  const next = sorted.find(p => p.start > iso);
  const candidates = [];
  if (prev && isoDiff(prev.start, iso) <= max) candidates.push({ period: prev, edge: 'end', gap: isoDiff(prev.end, iso) });
  if (next && isoDiff(iso, next.end) <= max) candidates.push({ period: next, edge: 'start', gap: isoDiff(iso, next.start) });
  candidates.sort((a, b) => a.gap - b.gap);
  if (!candidates.length) return null;
  return { period: candidates[0].period, edge: /** @type {'start'|'end'} */ (candidates[0].edge) };
}

/** Perioden ohne freien Tag dazwischen sind eine einzige. */
function mergeTouching(periods){
  const out = [];
  [...periods].sort(byStart).forEach(p => {
    const last = out[out.length - 1];
    if (last && isoDiff(last.end, p.start) <= 1){
      out[out.length - 1] = { ...last, end: p.end > last.end ? p.end : last.end };
    } else out.push(p);
  });
  return out;
}

/** "Ja, Blutung" / "Periode beginnt" / "Periode bis hier" für einen Tag.
    @param {Period[]} periods @param {string} iso @returns {Period[]} */
export function markBleeding(periods, iso){
  if (periodOn(periods, iso)) return periods;
  const ext = extensionFor(periods, iso);
  if (!ext) return [...periods, { id: generatePeriodId(), start: iso, end: iso }].sort(byStart);
  return mergeTouching(periods.map(p => p.id === ext.period.id ? { ...p, [ext.edge]: iso } : p));
}

/** "Nein" für einen Tag, der bisher zur Periode gehört. Erster Tag: Beginn
    rückt einen Tag weiter. Sonst endet die Periode am Tag davor. Einziger Tag:
    Eintrag entfällt.
    @param {Period[]} periods @param {string} iso @returns {Period[]} */
export function unmarkBleeding(periods, iso){
  const hit = periodOn(periods, iso);
  if (!hit) return periods;
  if (hit.start === hit.end) return periods.filter(p => p.id !== hit.id);
  const change = iso === hit.start ? { start: shiftISO(iso, 1) } : { end: shiftISO(iso, -1) };
  return periods.map(p => p.id === hit.id ? { ...p, ...change } : p);
}

/** Lässt sich an diesem Tag Blutung eintragen? Ein Tag in der Zukunft kann eine
    Periode verlängern, aber keine beginnen.
    @param {Period[]} periods @param {string} iso @param {string} todayISO */
export function canMarkBleeding(periods, iso, todayISO){
  if (iso <= todayISO || periodOn(periods, iso)) return true;
  const ext = extensionFor(periods, iso);
  return !!ext && ext.edge === 'end';
}

/** "7. bis 11. Dezember", "29. November bis 3. Dezember" oder "7. Dezember". */
export function periodRangeLabel(period){
  const start = parseISODate(period.start), end = parseISODate(period.end);
  const long = d => d.toLocaleDateString('de-DE', { day: 'numeric', month: 'long' });
  if (period.start === period.end) return long(start);
  const sameMonth = period.start.slice(0, 7) === period.end.slice(0, 7);
  return `${sameMonth ? start.getDate() + '.' : long(start)} bis ${long(end)}`;
}

/** Speichert eine neue Perioden-Liste und bietet "Rückgängig" an.
    @param {Period[]} next @param {string} text @param {() => void} [onChange]
    läuft nach dem Speichern und noch einmal nach "Rückgängig" */
function commitPeriods(next, text, onChange){
  const before = State.periods;
  const apply = list => {
    savePeriods(list);
    State.periods = list;
    if (onChange) onChange();
  };
  apply(next);
  showToast(text, { label: 'Rückgängig', onConfirm: () => apply(before) });
}

export function markBleedingAndSave(iso, onChange){
  const next = markBleeding(State.periods, iso);
  const p = periodOn(next, iso);
  commitPeriods(next, `Periode: ${periodRangeLabel(p)}`, onChange);
}

export function unmarkBleedingAndSave(iso, onChange){
  const old = periodOn(State.periods, iso);
  if (!old) return;
  const next = unmarkBleeding(State.periods, iso);
  const rest = next.find(p => p.id === old.id);
  commitPeriods(next, rest ? `Periode: ${periodRangeLabel(rest)}` : 'Periode gelöscht', onChange);
}
