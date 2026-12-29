import { addCustomMood, addCustomSymptom, addMoodOccurrence, addPainEntry, addSymptomOccurrence, emptyDayEntry, removeMoodOccurrence, removePainEntry, removeSymptomOccurrence, restoreDayItems, setDayNote, setTaggedWhen, stampFromDateAndTime, updatePainEntry } from './01-storage.js';
import { State, moodCatalog, showToast, symptomCatalog } from './02-state-theme.js';
import { daypartIndex, daysBetween, escapeAttr, formatISODate, parseISODate, timeInputValue } from './03-utils.js';
import { canMarkBleeding, markBleedingAndSave, periodOn, periodRangeLabel, unmarkBleedingAndSave } from './15-perioden.js';
import { APP_DATA } from './data/app-data.js';

/* ---------------------------------------------------
   NEUES EINTRAGEN (Schalter "newEntry", APP_DATA.NEW_VIEWS)
   Antippen wählt aus, nochmal antippen nimmt es zurück. Jeder Tipp speichert
   sofort. Geöffnet wird die Ansicht nur über openDayEntry() in 04-calendar.js,
   das je nach Schalter diese hier oder das bisherige Tages-Sheet zeigt. Beide
   schreiben in dieselben Tages-Logs.

   Alles steht auf einem Bildschirm: vorne die häufigsten Einträge, der Rest
   samt "+ Eigenes" hinter "Mehr". Was für den Tag gewählt ist, bleibt immer
   sichtbar.

   Langes Drücken auf einen Eintrag klappt darunter die genauen Angaben auf:
   Tageszeit, Uhrzeit, mehrmals am Tag. Nur ein Eintrag ist zugleich aufgeklappt
   (sheet.detail).

   Jeder Abschnitt wird nach einer Änderung einzeln neu aufgebaut, damit eine
   angefangene Notiz und die Scroll-Position unberührt bleiben.
--------------------------------------------------- */

/** @typedef {'mood'|'pain'|'symptom'} Kind */

/** Offenes Sheet oder null. "order" und "front" (ohne "Mehr" sichtbar) stehen
    ab dem Öffnen fest, sonst springen die Chips beim Antippen.
    @type {{iso: string, onClose: (() => void)|null, view: string|undefined, note: string, order: Record<Kind, string[]>, front: Record<Kind, Set<string>>, open: Set<Kind>, adding: 'symptom'|'mood'|null, detail: string|null, returnFocus: HTMLElement|null}|null} */
let sheet = null;

const setLogs = logs => { State.dayLogs = new Map(logs.map(e => [e.date, e])); };
const entryOf = iso => State.dayLogs.get(iso) || emptyDayEntry(iso);
const currentView = () => (history.state || {}).view;

/** Nur ein Eintrag für heute bekommt die aktuelle Uhrzeit. Bei nachgetragenen
    Tagen ist sie unbekannt und würde die Auswertung nach Tageszeit verfälschen. */
const stampFor = iso => iso === formatISODate(new Date()) ? new Date().toISOString() : null;

/** Zwei Arten mit gleichem Verhalten: Symptome und Stimmungen. */
const TAGS = {
  symptom: { field: 'symptoms', title: 'Symptome', placeholder: 'Eigenes Symptom', catalog: symptomCatalog, add: addSymptomOccurrence, remove: removeSymptomOccurrence, addCustom: addCustomSymptom },
  mood: { field: 'moods', title: 'Stimmung', placeholder: 'Eigene Stimmung', catalog: moodCatalog, add: addMoodOccurrence, remove: removeMoodOccurrence, addCustom: addCustomMood }
};

/** Vorne stehen so viele Einträge, wie "first" nennt. "first" füllt auf,
    solange noch wenig eingetragen ist. */
const KINDS = {
  mood: { field: 'moods', idOf: o => o.catalogId, ids: () => moodCatalog().map(c => c.id), first: ['energie', 'traurig', 'reizbar', 'ausgeglichen'] },
  pain: { field: 'pain', idOf: o => o.category || '', ids: () => APP_DATA.PAIN_CATEGORIES.map(c => c.id), first: ['unterleib', 'kopf', 'ruecken'] },
  symptom: { field: 'symptoms', idOf: o => o.catalogId, ids: () => symptomCatalog().map(c => c.id), first: ['muedigkeit', 'blaehungen', 'heisshunger'] }
};

/** Alle Einträge einer Art, häufigste zuerst (gezählt werden Tage).
    @param {Kind} kind @returns {string[]} */
function orderFor(kind){
  const { field, idOf, ids, first } = KINDS[kind];
  const days = {};
  State.dayLogs.forEach(log => new Set(log[field].map(idOf)).forEach(id => { days[id] = (days[id] || 0) + 1; }));
  return [...new Set([...first, ...ids()])].sort((a, b) => (days[b] || 0) - (days[a] || 0));
}

const selectedIds = (kind, iso) => entryOf(iso)[KINDS[kind].field].map(KINDS[kind].idOf);

/** Sichtbare Einträge in fester Reihenfolge. @param {Kind} kind */
function visibleIds(kind){
  const shown = new Set([...sheet.front[kind], ...selectedIds(kind, sheet.iso)]);
  return sheet.order[kind].filter(id => sheet.open.has(kind) || shown.has(id));
}

/** @param {Kind} kind @param {string} title */
function moreHTML(kind, title){
  const open = sheet.open.has(kind);
  return `<button type="button" class="pick pick--add" data-key="more:${kind}" aria-expanded="${open}" aria-label="${open ? 'Weniger' : 'Mehr'} ${title}">${open ? 'Weniger' : 'Mehr'}</button>`;
}

/** Tageszeit und Uhrzeit gehören zusammen: Ohne eigene Wahl ist die Tageszeit
    markiert, in der die Uhrzeit liegt. */
function daypartRowHTML(kind, o){
  const part = daypartIndex(o);
  return `<div class="pick-row pick-row--even">${APP_DATA.PAIN_TIME_OF_DAY.map((t, i) => chip(`tod:${kind}:${o.id}:${t.id}`, t.label, i === part)).join('')}</div>`;
}

const timeRowHTML = (kind, o) => `<div class="when-row">
    <label>Uhrzeit <input type="time" class="chip-add-input" data-when="${kind}:${o.id}" value="${o.loggedAt ? timeInputValue(o.loggedAt) : ''}"></label>
    <button type="button" class="pick pick--add" data-key="drop:${kind}:${o.id}">Entfernen</button>
  </div>`;

const againHTML = kind => `<div class="pick-row"><button type="button" class="pick pick--add" data-key="again:${kind}">+ Noch einmal</button><button type="button" class="pick pick--add" data-key="close:${kind}">Zuklappen</button></div>`;

/** Genaue Angaben zu einem Symptom oder einer Stimmung, je Vorkommen ein Block. */
function tagDetailHTML(kind, label, items){
  return `<div class="pain-detail"><p class="pain-detail-title"><span>${escapeAttr(label)}</span></p>
    ${items.map(o => daypartRowHTML(kind, o) + timeRowHTML(kind, o)).join('')}${againHTML(kind)}</div>`;
}

const chip = (key, label, on, extra = '') =>
  `<button type="button" class="pick" data-key="${escapeAttr(key)}" aria-pressed="${on}">${label}${extra}</button>`;

function periodCardHTML(iso){
  const today = formatISODate(new Date());
  const period = periodOn(State.periods, iso);
  if (!canMarkBleeding(State.periods, iso, today)) return '';
  const info = period
    ? `<p class="entry-hint">Tag ${daysBetween(parseISODate(period.start), parseISODate(iso)) + 1}, ${periodRangeLabel(period)}</p>` : '';
  return `<div><h3>Periode</h3>${info}</div>
    <div class="pick-row">${chip('period:no', 'Nein', !period)}${chip('period:yes', 'Ja', !!period)}</div>`;
}

function tagCardHTML(kind, iso){
  const t = TAGS[kind];
  const counts = {};
  entryOf(iso)[t.field].forEach(o => { counts[o.catalogId] = (counts[o.catalogId] || 0) + 1; });
  const catalog = t.catalog();
  const chips = visibleIds(kind).map(id => chip(`${kind}:${id}`, escapeAttr((catalog.find(c => c.id === id) || { label: id }).label), !!counts[id],
    counts[id] > 1 ? `<span class="pick-count">${counts[id]}×</span>` : '')).join('');
  const own = sheet.open.has(kind)
    ? `<button type="button" class="pick pick--add" data-key="add:${kind}" aria-expanded="${sheet.adding === kind}">+ Eigenes</button>` : '';
  const add = sheet.adding === kind
    ? `<form class="chip-add-row" data-add="${kind}"><input type="text" class="chip-add-input" maxlength="40" aria-label="${t.placeholder}" placeholder="${t.placeholder} …"><button type="submit" class="entry-add-btn">Hinzufügen</button></form>`
    : '';
  const detail = sheet.detail && sheet.detail.startsWith(`${kind}:`) ? sheet.detail.slice(kind.length + 1) : null;
  const items = entryOf(iso)[t.field].filter(o => o.catalogId === detail);
  const detailHTML = items.length ? tagDetailHTML(kind, (catalog.find(c => c.id === detail) || { label: detail }).label, items) : '';
  return `<h3>${t.title}</h3><div class="pick-row">${chips}${own}${moreHTML(kind, t.title)}</div>${detailHTML}${add}`;
}

const painLabel = category => (APP_DATA.PAIN_CATEGORIES.find(c => c.id === category) || { label: 'Schmerzen' }).label;

function painDetailHTML(p, i, all){
  const open = sheet.detail === `pain:${p.category || ''}`;
  const last = !all.slice(i + 1).some(o => o.category === p.category);
  const steps = Array.from({ length: 10 }, (_, i) => {
    const n = i + 1;
    return `<button type="button" class="strength${n <= (p.intensity || 0) ? ' is-filled' : ''}" data-key="str:${p.id}:${n}" aria-label="Stärke ${n} von 10" aria-pressed="${n === p.intensity}">${n}</button>`;
  }).join('');
  return `<div class="pain-detail">
      <p class="pain-detail-title"><span>${painLabel(p.category)}</span><span>${p.intensity == null ? 'Wie stark?' : `${p.intensity} von 10`}</span></p>
      <div class="strength-row">${steps}</div>
      ${daypartRowHTML('pain', p)}
      ${p.category === 'sonstige' ? `<input type="text" class="chip-add-input" data-pain-note="${p.id}" aria-label="Was genau?" placeholder="Was genau?" value="${escapeAttr(p.note || '')}">` : ''}
      ${open ? timeRowHTML('pain', p) + (last ? againHTML('pain') : '') : ''}
    </div>`;
}

function painCardHTML(iso){
  const pain = entryOf(iso).pain;
  // Pauschaler Schmerztag aus dem "Schnell"-Modus: hat keine Kategorie und
  // bekommt nur dann einen eigenen Chip, wenn es ihn an diesem Tag gibt.
  const generic = pain.some(p => !p.category) ? chip('pain:', 'Schmerztag', true) : '';
  const chips = visibleIds('pain').map(id => chip(`pain:${id}`, painLabel(id).replace(/schmerzen$/, '').replace(/^Muskel$/, 'Muskeln'), pain.some(p => p.category === id))).join('');
  return `<h3>Schmerzen</h3><div class="pick-row">${generic}${chips}${moreHTML('pain', 'Schmerzen')}</div>${pain.map(painDetailHTML).join('')}`;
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
  if (hits.length > 1 || hits.some(o => o.timeOfDay)) offerUndo((t.catalog().find(c => c.id === id) || { label: 'Eintrag' }).label, before);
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

/** Entfernt ein einzelnes Vorkommen aus den genauen Angaben. */
function dropOne(kind, id){
  const { iso } = sheet;
  const before = entryOf(iso);
  const item = before[KINDS[kind].field].find(o => o.id === id);
  if (!item) return;
  setLogs(kind === 'pain' ? removePainEntry(iso, id) : TAGS[kind].remove(iso, id));
  offerUndo(kind === 'pain' ? painLabel(item.category) : (TAGS[kind].catalog().find(c => c.id === item.catalogId) || { label: 'Eintrag' }).label, before);
}

/** Setzt Tageszeit und Uhrzeit eines Vorkommens. @param {Kind} kind */
function setWhen(kind, id, when){
  if (kind === 'pain') patchPain(id, when);
  else setLogs(setTaggedWhen(sheet.iso, /** @type {'symptoms'|'moods'} */ (TAGS[kind].field), id, when));
}

const findItem = (kind, id) => entryOf(sheet.iso)[KINDS[kind].field].find(o => o.id === id);

/** Eine Tageszeit, die nicht zur Uhrzeit passt, ersetzt sie: "Morgens" heißt,
    dass die automatisch gesetzte Uhrzeit nicht stimmt. Nochmal antippen löscht beides. */
function pickDaypart(kind, id, part){
  const item = findItem(kind, id);
  if (!item) return;
  const current = daypartIndex(item);
  const chosen = APP_DATA.PAIN_TIME_OF_DAY.findIndex(t => t.id === part);
  setWhen(kind, id, { timeOfDay: current === chosen ? null : part, loggedAt: null });
}

/** Die Uhrzeit bestimmt die Tageszeit. Nur die Markierung wird nachgezogen: Ein
    Neuaufbau würde das Feld mitten in der Eingabe schließen. */
function changeTime(input){
  const [kind, id] = input.dataset.when.split(':');
  if (!findItem(kind, id)) return;
  setWhen(kind, id, { timeOfDay: null, loggedAt: input.value ? stampFromDateAndTime(sheet.iso, input.value) : null });
  const part = daypartIndex(findItem(kind, id));
  APP_DATA.PAIN_TIME_OF_DAY.forEach((t, i) => {
    const btn = document.querySelector(`#entrySheet [data-key="tod:${kind}:${id}:${t.id}"]`);
    if (btn) btn.setAttribute('aria-pressed', String(i === part));
  });
}

/** Langes Drücken: wählt den Eintrag aus, falls nötig, und klappt die genauen
    Angaben auf. */
function openDetail(key){
  const [kind, id] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
  if (!selectedIds(kind, sheet.iso).includes(id)){
    sheet.front[kind].add(id);
    if (kind === 'pain') togglePain(id); else toggleTag(kind, id);
  }
  const before = sheet.detail;
  sheet.detail = key;
  if (before && !before.startsWith(`${kind}:`)) renderCard(before.slice(0, before.indexOf(':')));
  renderCard(kind, key);
  const input = document.querySelector(`#entrySheet [data-card="${kind}"] [data-when]`);
  const block = input && input.closest('.pain-detail');
  if (block && block.scrollIntoView) block.scrollIntoView({ block: 'nearest' });
}

function patchPain(id, change){
  const item = entryOf(sheet.iso).pain.find(p => p.id === id);
  if (item) setLogs(updatePainEntry(sheet.iso, id, { ...item, ...change }));
}

function handlePick(key){
  const [kind, a, b, c] = key.split(':');
  const { iso } = sheet;
  if (kind === 'period'){
    const active = !!periodOn(State.periods, iso);
    if (a === 'yes' && !active) markBleedingAndSave(iso, refresher());
    if (a === 'no' && active) unmarkBleedingAndSave(iso, refresher());
    return renderCard('period', key);
  }
  if (kind === 'note'){
    showNote();
    document.getElementById('entryNote').focus({ preventScroll: true });
    // Die Notiz steht ganz unten, sonst bliebe das Feld halb verdeckt.
    const body = document.querySelector('#entrySheet .entry-sheet-body');
    body.scrollTop = body.scrollHeight;
    return;
  }
  if (kind === 'more'){
    const k = /** @type {Kind} */ (a);
    if (!sheet.open.delete(k)) sheet.open.add(k);
    else if (sheet.adding === k) sheet.adding = null;
    return renderCard(k, key);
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
  if (kind === 'tod'){
    pickDaypart(a, b, c);
    return renderCard(a, key);
  }
  if (kind === 'drop'){
    dropOne(a, b);
    return renderCard(a);
  }
  if (kind === 'close'){
    const chipKey = sheet.detail;
    sheet.detail = null;
    return renderCard(a, chipKey);
  }
  if (kind === 'again'){
    const id = sheet.detail.slice(a.length + 1);
    // Die Uhrzeit des weiteren Mals ist offen, sie wird gleich darunter eingestellt.
    if (a === 'pain') setLogs(addPainEntry(iso, { category: id, intensity: null, timeOfDay: null, loggedAt: null }));
    else setLogs(TAGS[a].add(iso, id, null));
    return renderCard(a, key);
  }
  // Einmal angetippt bleibt der Chip stehen, auch wenn er wieder abgewählt ist.
  if (kind === 'symptom' || kind === 'mood' || kind === 'pain') sheet.front[kind].add(a);
  if (kind === 'symptom' || kind === 'mood') toggleTag(kind, a);
  else if (kind === 'pain') togglePain(a);
  else if (kind === 'str'){
    const n = Number(b), item = entryOf(iso).pain.find(p => p.id === a);
    patchPain(a, { intensity: item && item.intensity === n ? null : n });
  }
  if (sheet.detail === key) sheet.detail = null;
  renderCard(kind === 'str' ? 'pain' : kind, key);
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
    sheet.order[kind].push(id);
  }
  sheet.front[kind].add(id);
  if (!entryOf(sheet.iso)[t.field].some(o => o.catalogId === id)) toggleTag(kind, id);
  sheet.adding = null;
  renderCard(kind, `${kind}:${id}`);
}

function showNote(){
  document.getElementById('entryNote').hidden = false;
  document.getElementById('entryNoteBtn').hidden = true;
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

/** Langes Drücken auf einen Eintrag. Am Rechner und mit der Tastatur geht es über
    das Kontextmenü. Der click beim Loslassen wird geschluckt: Der Chip ist da
    schon neu gezeichnet, deshalb hängt alles am Sheet statt am Chip. */
function wireLongPress(root){
  let timer = null, fired = false, x = 0, y = 0;
  const chipKey = e => {
    const btn = /** @type {HTMLElement|null} */ (/** @type {Element} */ (e.target).closest('.pick[data-key]'));
    return btn && /^(mood|pain|symptom):/.test(btn.dataset.key) ? btn.dataset.key : null;
  };
  const stop = () => { clearTimeout(timer); timer = null; };
  const fire = key => { stop(); fired = true; if (sheet) openDetail(key); };
  root.addEventListener('pointerdown', e => {
    stop();
    fired = false;
    const key = e.button ? null : chipKey(e);
    if (!key) return;
    x = e.clientX; y = e.clientY;
    timer = setTimeout(() => fire(key), 500);
  });
  root.addEventListener('pointermove', e => { if (timer && Math.hypot(e.clientX - x, e.clientY - y) > 10) stop(); });
  root.addEventListener('pointerup', stop);
  root.addEventListener('pointercancel', stop);
  root.addEventListener('contextmenu', e => {
    const key = chipKey(e);
    if (!key) return;
    e.preventDefault();
    const touch = timer !== null;
    if (!fired) fire(key);
    if (!touch) fired = false; // Rechtsklick und Tastatur lösen danach keinen click aus
  });
  root.addEventListener('click', e => {
    if (fired){ e.stopImmediatePropagation(); e.preventDefault(); }
    fired = false;
  }, true);
}

/** @param {string} iso @param {() => void} [onClose] */
export function openEntrySheet(iso, onClose){
  closeEntrySheet();
  const order = { mood: orderFor('mood'), pain: orderFor('pain'), symptom: orderFor('symptom') };
  const front = kind => new Set([...order[kind].slice(0, KINDS[kind].first.length), ...selectedIds(kind, iso)]);
  sheet = {
    iso, onClose: onClose || null, view: currentView(),
    note: entryOf(iso).note || '',
    order,
    front: { mood: front('mood'), pain: front('pain'), symptom: front('symptom') },
    open: new Set(),
    adding: null,
    detail: null,
    returnFocus: /** @type {HTMLElement|null} */ (document.activeElement)
  };
  const date = parseISODate(iso);
  const dayName = iso === formatISODate(new Date()) ? 'Heute' : date.toLocaleDateString('de-DE', { weekday: 'long' });
  const backdrop = document.createElement('div');
  backdrop.className = 'pain-sheet-backdrop';
  backdrop.id = 'entrySheetBackdrop';
  backdrop.innerHTML = `
    <div class="pain-sheet entry-sheet" id="entrySheet" role="dialog" aria-modal="true" aria-labelledby="entryTitle" tabindex="-1">
      <div class="entry-sheet-body">
        <h2 class="entry-title" id="entryTitle">${dayName}, ${date.toLocaleDateString('de-DE', { day: 'numeric', month: 'long' })}</h2>
        <p class="entry-hint entry-tip">Lange drücken für Uhrzeit und Tageszeit</p>
        <div class="entry-card">
          <section class="entry-section entry-section--row" data-card="period" style="--kind:var(--color-period-text)"></section>
          <section class="entry-section" data-card="mood" style="--kind:var(--color-mood, var(--color-text-heading))"></section>
          <section class="entry-section" data-card="pain" style="--kind:var(--color-pain)"></section>
          <section class="entry-section" data-card="symptom" style="--kind:var(--color-symptom)"></section>
          <section class="entry-section entry-section--row"><h3><label for="entryNote">Notiz</label></h3>
            <button type="button" class="pick pick--add" id="entryNoteBtn" data-key="note">+ Schreiben</button>
            <textarea class="day-note-textarea" id="entryNote" placeholder="Zum Beispiel Medikamente oder Anlass" hidden>${escapeAttr(sheet.note)}</textarea></section>
        </div>
      </div>
      <div class="entry-footer"><button type="button" class="entry-btn" id="entryDoneBtn">Fertig</button></div>
    </div>`;
  document.body.appendChild(backdrop);
  Object.keys(CARDS).forEach(name => renderCard(name));
  if (sheet.note) showNote();

  wireLongPress(backdrop);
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
    if (input.dataset.when) changeTime(input);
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
