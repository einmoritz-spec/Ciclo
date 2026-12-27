import { addCustomMood, addCustomSymptom, addMoodOccurrence, addPainEntry, addSymptomOccurrence, emptyDayEntry, removeMoodOccurrence, removePainEntry, removeSymptomOccurrence, restoreDayItems, setDayNote, updatePainEntry } from './01-storage.js';
import { State, moodCatalog, showToast, symptomCatalog } from './02-state-theme.js';
import { computeItemFrequency, daysBetween, escapeAttr, formatISODate, parseISODate } from './03-utils.js';
import { markBleedingAndSave, periodActionFor, periodOn, periodRangeLabel, unmarkBleedingAndSave } from './15-perioden.js';
import { APP_DATA } from './data/app-data.js';

/* ---------------------------------------------------
   NEUES EINTRAGEN (Schalter "newEntry", APP_DATA.NEW_VIEWS)
   Antippen wählt aus, nochmal antippen nimmt es zurück. Jeder Tipp speichert
   sofort. Geöffnet wird die Ansicht nur über openDayEntry() in 04-calendar.js,
   das je nach Schalter diese hier oder das bisherige Tages-Sheet zeigt. Beide
   schreiben in dieselben Tages-Logs.

   Jede Karte wird nach einer Änderung einzeln neu aufgebaut, damit eine
   angefangene Notiz und die Scroll-Position unberührt bleiben.
--------------------------------------------------- */

/** Offenes Sheet oder null.
    @type {{iso: string, onClose: (() => void)|null, view: string|undefined, note: string, symptomOrder: string[], adding: 'symptom'|'mood'|null, returnFocus: HTMLElement|null}|null} */
let sheet = null;

const setLogs = logs => { State.dayLogs = new Map(logs.map(e => [e.date, e])); };
const entryOf = iso => State.dayLogs.get(iso) || emptyDayEntry(iso);
const currentView = () => (history.state || {}).view;

/** Nur ein Eintrag für heute bekommt die aktuelle Uhrzeit. Bei nachgetragenen
    Tagen ist sie unbekannt und würde die Auswertung nach Tageszeit verfälschen. */
const stampFor = iso => iso === formatISODate(new Date()) ? new Date().toISOString() : null;

/** Zwei Arten mit gleichem Verhalten: Symptome und Stimmungen. */
const TAGS = {
  symptom: { field: 'symptoms', title: 'Symptome', hint: 'Deine häufigsten zuerst', placeholder: 'Eigenes Symptom', catalog: symptomCatalog, add: addSymptomOccurrence, remove: removeSymptomOccurrence, addCustom: addCustomSymptom },
  mood: { field: 'moods', title: 'Stimmung', hint: '', placeholder: 'Eigene Stimmung', catalog: moodCatalog, add: addMoodOccurrence, remove: removeMoodOccurrence, addCustom: addCustomMood }
};

const chip = (key, label, on, extra = '') =>
  `<button type="button" class="pick" data-key="${escapeAttr(key)}" aria-pressed="${on}">${label}${extra}</button>`;

function periodCardHTML(iso){
  const today = formatISODate(new Date());
  const period = periodOn(State.periods, iso);
  if (!period && !periodActionFor(State.periods, iso, today)) return '';
  const info = period
    ? `<p class="entry-hint">Tag ${daysBetween(parseISODate(period.start), parseISODate(iso)) + 1}, eingetragen: ${periodRangeLabel(period)}</p>` : '';
  return `<h3>Periode</h3>
    <div class="pick-row" style="--kind:var(--color-period-text)">${chip('period:no', 'Nein', !period)}${chip('period:yes', 'Ja, Blutung', !!period)}</div>${info}`;
}

function tagCardHTML(kind, iso){
  const t = TAGS[kind];
  const counts = {};
  entryOf(iso)[t.field].forEach(o => { counts[o.catalogId] = (counts[o.catalogId] || 0) + 1; });
  let items = t.catalog();
  if (kind === 'symptom'){
    const rank = id => { const i = sheet.symptomOrder.indexOf(id); return i === -1 ? Infinity : i; };
    items = [...items].sort((a, b) => (rank(a.id) === rank(b.id) ? 0 : rank(a.id) - rank(b.id)));
  }
  const chips = items.map(i => chip(`${kind}:${i.id}`, escapeAttr(i.label), !!counts[i.id],
    counts[i.id] > 1 ? `<span class="pick-count">${counts[i.id]}×</span>` : '')).join('');
  const add = sheet.adding === kind
    ? `<form class="chip-add-row" data-add="${kind}"><input type="text" class="chip-add-input" maxlength="40" aria-label="${t.placeholder}" placeholder="${t.placeholder} …"><button type="submit" class="entry-add-btn">Hinzufügen</button></form>`
    : '';
  return `<h3>${t.title}</h3>${t.hint ? `<p class="entry-hint">${t.hint}</p>` : ''}
    <div class="pick-row">${chips}<button type="button" class="pick pick--add" data-key="add:${kind}" aria-expanded="${sheet.adding === kind}">+ Eigenes</button></div>${add}`;
}

const painLabel = category => (APP_DATA.PAIN_CATEGORIES.find(c => c.id === category) || { label: 'Schmerzen' }).label;

function painDetailHTML(p){
  const steps = Array.from({ length: 10 }, (_, i) => {
    const n = i + 1;
    return `<button type="button" class="strength${n <= (p.intensity || 0) ? ' is-filled' : ''}" data-key="str:${p.id}:${n}" aria-label="Stärke ${n} von 10" aria-pressed="${n === p.intensity}">${n}</button>`;
  }).join('');
  const times = APP_DATA.PAIN_TIME_OF_DAY.map(t => chip(`tod:${p.id}:${t.id}`, t.label, p.timeOfDay === t.id)).join('');
  return `<div class="pain-detail">
      <p class="pain-detail-title"><span>${painLabel(p.category)}</span><span>${p.intensity == null ? 'Wie stark?' : `${p.intensity} von 10`}</span></p>
      <div class="strength-row">${steps}</div>
      <div class="pick-row pick-row--even">${times}</div>
      ${p.category === 'sonstige' ? `<input type="text" class="chip-add-input" data-pain-note="${p.id}" aria-label="Was genau?" placeholder="Was genau?" value="${escapeAttr(p.note || '')}">` : ''}
    </div>`;
}

function painCardHTML(iso){
  const pain = entryOf(iso).pain;
  // Pauschaler Schmerztag aus dem "Schnell"-Modus: hat keine Kategorie und
  // bekommt nur dann einen eigenen Chip, wenn es ihn an diesem Tag gibt.
  const generic = pain.some(p => !p.category) ? chip('pain:', 'Schmerztag', true) : '';
  const chips = APP_DATA.PAIN_CATEGORIES.map(c => chip(`pain:${c.id}`, c.label.replace(/schmerzen$/, '').replace(/^Muskel$/, 'Muskeln'), pain.some(p => p.category === c.id))).join('');
  return `<h3>Schmerzen</h3><div class="pick-row">${generic}${chips}</div>${pain.map(painDetailHTML).join('')}`;
}

const CARDS = {
  period: periodCardHTML,
  mood: iso => tagCardHTML('mood', iso),
  pain: painCardHTML,
  symptom: iso => tagCardHTML('symptom', iso)
};

function renderCard(name, focusKey){
  const el = document.querySelector(`#entrySheet [data-card="${name}"]`);
  if (!el || !sheet) return;
  el.innerHTML = CARDS[name](sheet.iso);
  /** @type {HTMLElement} */ (el).hidden = !el.innerHTML;
  if (!focusKey) return;
  const target = Array.from(el.querySelectorAll('[data-key]')).find(b => /** @type {HTMLElement} */ (b).dataset.key === focusKey);
  if (target) /** @type {HTMLElement} */ (target).focus({ preventScroll: true });
}

/** Zeichnet nach "Rückgängig" neu: das Sheet, falls es für den Tag noch offen
    ist, sonst die Ansicht darunter, aber nur, wenn sie noch dieselbe ist. */
function refresher(){
  const { iso, onClose, view } = sheet;
  return () => {
    if (sheet && sheet.iso === iso) Object.keys(CARDS).forEach(name => renderCard(name));
    else if (onClose && currentView() === view) onClose();
  };
}

function toggleTag(kind, id){
  const t = TAGS[kind], { iso } = sheet;
  const before = entryOf(iso);
  const hits = before[t.field].filter(o => o.catalogId === id);
  if (!hits.length) return setLogs(t.add(iso, id, stampFor(iso)));
  hits.forEach(o => setLogs(t.remove(iso, o.id)));
  if (hits.length > 1) offerUndo((t.catalog().find(c => c.id === id) || { label: 'Eintrag' }).label, before);
}

function togglePain(category){
  const { iso } = sheet;
  const before = entryOf(iso);
  const hits = before.pain.filter(p => (p.category || '') === category);
  if (!hits.length) return setLogs(addPainEntry(iso, { category, intensity: null, timeOfDay: null, loggedAt: stampFor(iso) }));
  hits.forEach(p => setLogs(removePainEntry(iso, p.id)));
  if (hits.length > 1 || hits.some(p => p.intensity != null || p.timeOfDay || p.note)) offerUndo(painLabel(category), before);
}

/** Beim Abwählen gehen Stärke, Tageszeit oder mehrere Zeitpunkte verloren. */
function offerUndo(label, before){
  const { iso } = sheet, refresh = refresher();
  showToast(`${label} entfernt`, { label: 'Rückgängig', onConfirm: () => { setLogs(restoreDayItems(iso, before)); refresh(); } });
}

function patchPain(id, change){
  const item = entryOf(sheet.iso).pain.find(p => p.id === id);
  if (item) setLogs(updatePainEntry(sheet.iso, id, { ...item, ...change }));
}

function handlePick(key){
  const [kind, a, b] = key.split(':');
  const { iso } = sheet;
  if (kind === 'period'){
    const active = !!periodOn(State.periods, iso);
    if (a === 'yes' && !active) markBleedingAndSave(iso, refresher());
    if (a === 'no' && active) unmarkBleedingAndSave(iso, refresher());
    return renderCard('period', key);
  }
  if (kind === 'add'){
    sheet.adding = sheet.adding === a ? null : /** @type {'symptom'|'mood'} */ (a);
    renderCard('mood');
    renderCard('symptom');
    renderCard(a, key);
    const input = /** @type {HTMLElement|null} */ (document.querySelector('#entrySheet form input'));
    if (input) input.focus();
    return;
  }
  if (kind === 'symptom' || kind === 'mood') toggleTag(kind, a);
  else if (kind === 'pain') togglePain(a);
  else if (kind === 'str'){
    const n = Number(b), item = entryOf(iso).pain.find(p => p.id === a);
    patchPain(a, { intensity: item && item.intensity === n ? null : n });
  } else if (kind === 'tod'){
    const item = entryOf(iso).pain.find(p => p.id === a);
    patchPain(a, { timeOfDay: item && item.timeOfDay === b ? null : b });
  }
  renderCard(kind === 'str' || kind === 'tod' ? 'pain' : kind, key);
}

function addOwn(kind, input){
  const label = input.value.trim();
  if (!label) return;
  const t = TAGS[kind];
  // Gibt es den Namen schon, wird der vorhandene Eintrag ausgewählt.
  const known = t.catalog().find(c => c.label.toLowerCase() === label.toLowerCase());
  let id = known && known.id;
  if (!id){
    const { customItems, item } = t.addCustom(label);
    State.customItems = customItems;
    id = item.id;
  }
  if (!entryOf(sheet.iso)[t.field].some(o => o.catalogId === id)) toggleTag(kind, id);
  sheet.adding = null;
  renderCard(kind, `${kind}:${id}`);
}

const onKey = e => { if (e.key === 'Escape') closeEntrySheet(); };

export function closeEntrySheet(){
  if (!sheet) return;
  const { iso, note, onClose, returnFocus } = sheet;
  // Eine angefangene "Was genau?"-Eingabe löst beim Entfernen kein change aus.
  document.querySelectorAll('#entrySheet [data-pain-note]').forEach(el => {
    const input = /** @type {HTMLInputElement} */ (el);
    patchPain(input.dataset.painNote, { note: input.value });
  });
  setLogs(setDayNote(iso, note));
  sheet = null;
  document.getElementById('entrySheetBackdrop').remove();
  document.removeEventListener('keydown', onKey);
  window.removeEventListener('popstate', closeEntrySheet);
  if (returnFocus && returnFocus.isConnected) returnFocus.focus({ preventScroll: true });
  if (onClose) onClose();
}

/** @param {string} iso @param {() => void} [onClose] */
export function openEntrySheet(iso, onClose){
  closeEntrySheet();
  const counts = computeItemFrequency(Array.from(State.dayLogs.values()), 'symptoms');
  sheet = {
    iso, onClose: onClose || null, view: currentView(),
    note: entryOf(iso).note || '',
    // Einmal beim Öffnen festlegen, sonst springen die Chips beim Antippen.
    symptomOrder: Object.keys(counts).sort((a, b) => counts[b] - counts[a]),
    adding: null,
    returnFocus: /** @type {HTMLElement|null} */ (document.activeElement)
  };
  const dateText = parseISODate(iso).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
  const isToday = iso === formatISODate(new Date());
  const backdrop = document.createElement('div');
  backdrop.className = 'pain-sheet-backdrop';
  backdrop.id = 'entrySheetBackdrop';
  backdrop.innerHTML = `
    <div class="pain-sheet entry-sheet" id="entrySheet" role="dialog" aria-modal="true" aria-labelledby="entryTitle" tabindex="-1">
      <div class="entry-sheet-body">
        <p class="entry-hint">${isToday ? 'Heute, ' : ''}${dateText}</p>
        <h2 class="entry-title" id="entryTitle">Wie war dein Tag?</h2>
        <section class="entry-card" data-card="period"></section>
        <section class="entry-card" data-card="mood" style="--kind:var(--color-mood, var(--color-text-heading))"></section>
        <section class="entry-card" data-card="pain" style="--kind:var(--color-pain)"></section>
        <section class="entry-card" data-card="symptom" style="--kind:var(--color-symptom)"></section>
        <section class="entry-card"><h3><label for="entryNote">Notiz</label></h3>
          <textarea class="day-note-textarea" id="entryNote" placeholder="Optional, zum Beispiel Medikamente oder Anlass">${escapeAttr(sheet.note)}</textarea></section>
      </div>
      <div class="entry-footer"><span class="entry-hint">Wird automatisch gespeichert</span><button type="button" class="entry-btn" id="entryDoneBtn">Fertig</button></div>
    </div>`;
  document.body.appendChild(backdrop);
  Object.keys(CARDS).forEach(name => renderCard(name));

  backdrop.addEventListener('click', e => {
    if (e.target === backdrop) return closeEntrySheet();
    const btn = /** @type {HTMLElement} */ (/** @type {Element} */ (e.target).closest('[data-key]'));
    if (btn) handlePick(btn.dataset.key);
  });
  backdrop.addEventListener('submit', e => {
    e.preventDefault();
    const form = /** @type {HTMLElement} */ (e.target);
    addOwn(form.dataset.add, form.querySelector('input'));
  });
  backdrop.addEventListener('change', e => {
    const input = /** @type {HTMLInputElement} */ (e.target);
    if (input.dataset.painNote) patchPain(input.dataset.painNote, { note: input.value });
  });
  const note = /** @type {HTMLTextAreaElement} */ (document.getElementById('entryNote'));
  note.oninput = () => { sheet.note = note.value; };
  note.onblur = () => { if (sheet) setLogs(setDayNote(sheet.iso, sheet.note)); };
  document.getElementById('entryDoneBtn').onclick = closeEntrySheet;
  document.addEventListener('keydown', onKey);
  window.addEventListener('popstate', closeEntrySheet);
  document.getElementById('entrySheet').focus({ preventScroll: true });
}
