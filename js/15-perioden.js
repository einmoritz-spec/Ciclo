import { generatePeriodId, savePeriods } from './01-storage.js';
import { State, showToast } from './02-state-theme.js';
import { addDays, daysBetween, escapeAttr, formatISODate, parseISODate } from './03-utils.js';
import { APP_DATA } from './data/app-data.js';

/**
 * @typedef {import('./types.js').Period} Period
 */

/* ---------------------------------------------------
   PERIODEN ÄNDERN
   Gemeinsame Logik für das neue Eintragen (16-tag-erfassen.js) und den neuen
   Kalender (17-kalender-neu.js). Der obere Teil sind reine Funktionen: Liste
   rein, neue Liste raus, die Eingabe bleibt unverändert. Gespeichert wird nur
   über commitPeriods(), das immer "Rückgängig" anbietet.

   Der bisherige Kalender (handleDayClick() in 04-calendar.js) behält seine
   eigene Klick-Logik und nutzt von hier nur periodRangeLabel().
--------------------------------------------------- */

const shiftISO = (iso, n) => formatISODate(addDays(parseISODate(iso), n));
const isoDiff = (a, b) => daysBetween(parseISODate(a), parseISODate(b));
const byStart = (a, b) => a.start.localeCompare(b.start);

/** @param {Period[]} periods @param {string} iso */
export function periodOn(periods, iso){
  return periods.find(p => iso >= p.start && iso <= p.end) || null;
}

/** Nachbar-Periode, die sich bis zu diesem Tag verlängern lässt. Wie im
    bisherigen Kalender gilt die Grenze MAX_SELECTION_RANGE_DAYS, hier aber in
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

/** Verschiebt Beginn oder Ende um `delta` Tage. null, wenn das nicht geht:
    Ende vor Beginn, Beginn in der Zukunft, oder kein freier Tag mehr zur
    Nachbar-Periode.
    @param {Period[]} periods @param {string} id @param {'start'|'end'} edge
    @param {number} delta @param {string} todayISO @returns {Period[]|null} */
export function shiftPeriodEdge(periods, id, edge, delta, todayISO){
  const period = periods.find(p => p.id === id);
  if (!period) return null;
  const next = { ...period, [edge]: shiftISO(period[edge], delta) };
  if (next.start > next.end) return null;
  if (edge === 'start' && delta > 0 && next.start > todayISO) return null;
  const collides = periods.some(p => p.id !== id && p.start <= shiftISO(next.end, 1) && p.end >= shiftISO(next.start, -1));
  if (collides) return null;
  return periods.map(p => p.id === id ? next : p).sort(byStart);
}

/** Welche Perioden-Aktion passt zu diesem Tag? null: keine (ein Tag in der
    Zukunft kann eine Periode verlängern, aber keine beginnen).
    @param {Period[]} periods @param {string} iso @param {string} todayISO
    @returns {{type: 'edit'|'until'|'from'|'start', label: string, period: Period|null}|null} */
export function periodActionFor(periods, iso, todayISO){
  const hit = periodOn(periods, iso);
  if (hit) return { type: 'edit', label: 'Periode ändern', period: hit };
  const ext = extensionFor(periods, iso);
  if (ext && ext.edge === 'end') return { type: 'until', label: 'Periode bis hier', period: ext.period };
  if (iso > todayISO) return null;
  if (ext) return { type: 'from', label: 'Periode ab hier', period: ext.period };
  return { type: 'start', label: 'Periode beginnt', period: null };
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
export function commitPeriods(next, text, onChange){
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

/* ---------- Sheet "Periode ändern" ---------- */

/** Beginn und Ende tageweise verschieben oder die Periode löschen. Jeder Tipp
    speichert sofort, wie überall in der App.
    @param {string} periodId @param {() => void} onChange */
export function openPeriodEditSheet(periodId, onChange){
  const existing = document.getElementById('periodEditBackdrop');
  if (existing) existing.remove();
  const returnFocus = /** @type {HTMLElement|null} */ (document.activeElement);
  const backdrop = document.createElement('div');
  backdrop.className = 'pain-sheet-backdrop';
  backdrop.id = 'periodEditBackdrop';
  document.body.appendChild(backdrop);

  const onKey = e => { if (e.key === 'Escape') close(); };
  const close = () => {
    backdrop.remove();
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('popstate', close);
    if (returnFocus && returnFocus.isConnected) returnFocus.focus({ preventScroll: true });
  };
  document.addEventListener('keydown', onKey);
  window.addEventListener('popstate', close);

  const todayISO = formatISODate(new Date());
  const render = focusKey => {
    const period = State.periods.find(p => p.id === periodId);
    if (!period) return close();
    const days = isoDiff(period.start, period.end) + 1;
    const row = (edge, label) => {
      const text = parseISODate(period[edge]).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'long' });
      const btn = (delta, sign, word) => `<button type="button" class="edge-step" data-edge="${edge}" data-delta="${delta}"
        aria-label="${label} einen Tag ${word}" ${shiftPeriodEdge(State.periods, periodId, edge, delta, todayISO) ? '' : 'disabled'}>${sign}</button>`;
      return `<div class="edge-row"><span class="edge-text"><small>${label}</small>${escapeAttr(text)}</span>${btn(-1, '−', 'früher')}${btn(1, '+', 'später')}</div>`;
    };
    backdrop.innerHTML = `
      <div class="pain-sheet entry-sheet" role="dialog" aria-modal="true" aria-label="Periode ändern" tabindex="-1">
        <div class="entry-sheet-body">
          <p class="entry-title">Periode ändern</p>
          <p class="entry-hint">${days === 1 ? '1 Tag' : days + ' Tage'}</p>
          <div class="entry-card">${row('start', 'Beginn')}${row('end', 'Ende')}</div>
          <button type="button" class="entry-delete" id="periodDeleteBtn">Periode löschen</button>
        </div>
        <div class="entry-footer"><button type="button" class="entry-btn" id="periodEditDoneBtn">Fertig</button></div>
      </div>`;
    backdrop.querySelectorAll('.edge-step').forEach(el => {
      const btn = /** @type {HTMLButtonElement} */ (el);
      btn.onclick = () => {
        const edge = /** @type {'start'|'end'} */ (btn.dataset.edge);
        const next = shiftPeriodEdge(State.periods, periodId, edge, Number(btn.dataset.delta), todayISO);
        if (!next) return;
        savePeriods(next);
        State.periods = next;
        onChange();
        render(`[data-edge="${edge}"][data-delta="${btn.dataset.delta}"]`);
      };
    });
    document.getElementById('periodEditDoneBtn').onclick = close;
    document.getElementById('periodDeleteBtn').onclick = () => {
      close();
      commitPeriods(State.periods.filter(p => p.id !== periodId), 'Periode gelöscht', onChange);
    };
    const target = /** @type {HTMLElement|null} */ ((focusKey && backdrop.querySelector(focusKey + ':not(:disabled)')) || backdrop.querySelector('[role="dialog"]'));
    target.focus({ preventScroll: true });
  };
  backdrop.addEventListener('click', e => { if (e.target === backdrop) close(); });
  render();
}
