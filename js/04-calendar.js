import { addCustomMood, addCustomSymptom, addMoodOccurrence, addPainEntry, addPeriodEntry, addSymptomOccurrence, deletePeriodEntry, emptyDayEntry, loadPeriods, removeMoodOccurrence, removePainEntry, removeSymptomOccurrence, setDayNote, togglePainDayQuick, updateMoodOccurrenceTime, updatePainEntry, updatePeriodEntry, updateSymptomOccurrenceTime } from './01-storage.js';
import { State, attachLongPress, isNewViewOn, moodCatalog, showToast, symptomCatalog } from './02-state-theme.js';
import { addDays, computeCycleStats, daysBetween, escapeAttr, fmtTimeShort, formatISODate, getMonthLabel, isToday, parseISODate, shiftYearMonth, timeInputValue } from './03-utils.js';
import { appLogoButtonHTML, bottomNavHTML, goCalendarHome, headerActionsHTML, wireHeaderActions, wireBottomNav } from './05-navigation.js';
import { fmtDateReadable } from './08-stats-progress.js';
import { periodRangeLabel } from './15-perioden.js';
import { openEntrySheet } from './16-tag-erfassen.js';
import { calendarLegendHTML, longPressDay, newDayCell, newDayCellHTML, renderDayPanel, selectDay, updateExpectedDays } from './17-kalender-neu.js';
import { APP_DATA } from './data/app-data.js';

/* ---------------------------------------------------
   KALENDER (Startseite)
   Fortlaufende Monatsliste (wie 04-calendar.js der Trainings-App), aber in
   BEIDE Richtungen per IntersectionObserver nachladbar (dort nur abwärts).
   Start: das gesamte aktuelle Kalenderjahr, danach automatisches Scrollen
   zum aktuellen Monat.

   Klick-Logik zum Eintragen einer Periode:
   1. Klick auf einen Tag OHNE bestehende Periode und AUSSERHALB der Verlängerungs-
      Zone jeder Periode -> setzt Perioden-START für eine neue Auswahl
      (State.calendar.selection.start)
   2. Klick auf Folgetag dieser Auswahl (0–12 Tage nach dem Start) -> füllt den
      Bereich als NEUE Periode und speichert sie (01-storage.js)
   3. Klick auf einen Tag VOR dem Auswahl-Start oder MEHR als 12 Tage danach
      -> verwirft die alte Auswahl, der geklickte Tag wird der neue Start
   4. Klick auf einen Tag OHNE bestehende Periode, aber innerhalb von 12 Tagen
      NACH dem Start einer bereits gespeicherten Periode -> verlängert diese
      bestehende Periode bis zum geklickten Tag (findExtendablePeriod()), statt
      eine neue anzulegen — so lässt sich eine zu kurz erfasste Periode
      nachträglich korrigieren, ohne sie erst löschen zu müssen
   5. Klick auf den LETZTEN Tag einer mehrtägigen Periode -> entfernt nur diesen
      einen Tag (Enddatum einen Tag zurück), statt den ganzen Eintrag zu löschen
   6. Klick auf einen anderen bereits markierten Tag (Start oder ein Tag in der
      Mitte) -> fragt nach und löscht erst nach Bestätigung den gesamten Eintrag
   7. Klick auf eine eintägige Periode -> löscht sie direkt (nur dieser eine Tag,
      ein weiterer Klick trägt ihn wieder ein)

   Diese Logik gilt für den bisherigen Kalender. Ist der Schalter "newCalendar"
   an, zeichnet 17-kalender-neu.js die Tage und ein Klick zeigt nur den Tag.

   Langer Druck (Pointer-Events, siehe wireCalendarDayClicks()) auf eine Tages-
   zelle öffnet unabhängig davon die Tages-Erfassung (Schmerz/Symptome/
   Stimmung) — rein informativ, beeinflusst keine Perioden-Logik. Verhalten
   hängt vom Detailgrad ab (State.settings.detailLevel, Einstellungen ->
   Schmerzen):
   - "quick" (Standard): schaltet nur einen generischen Schmerztag um/aus
     (togglePainDayQuick() in 01-storage.js) — kein Zugriff auf Symptome/
     Stimmung, die gehören ausschließlich zu "detailed".
   - "detailed": öffnet stattdessen das große Tages-Sheet (openDayDetailSheet()
     unten) für mehrere Schmerz-Einträge (Kategorie + Intensität 1–10 +
     Tageszeit, siehe APP_DATA.PAIN_CATEGORIES/PAIN_TIME_OF_DAY), Symptome und
     Stimmung (APP_DATA.SYMPTOM_CATEGORIES/MOOD_CATEGORIES + eigene Einträge).
--------------------------------------------------- */

// Nur Lade-Guards für den Infinite-Scroll, kein Anwendungs-State (der liegt
// ausschließlich in State.calendar, siehe 02-state-theme.js).
let calendarLoadingPrev = false;
let calendarLoadingNext = false;
let calendarTopObserver = null;
let calendarBottomObserver = null;

// iso -> intensity (0–1) für die Vorhersage-Einfärbung kommender Periodentage
// (siehe predictedPeriodDays in computeCycleStats(), 03-utils.js). Wird beim
// Rendern des Kalenders sowie nach jeder Änderung an State.periods neu befüllt
// (siehe renderCalendarView() / handleDayClick() weiter unten).
let predictedDaysMap = new Map();
/** Optionaler Rückruf nach dem Schließen des Tages-Sheets (z.B. Suche aktualisiert ihre Treffer). */
let daySheetOnClose = null;

function findPeriodForDate(iso){
  return State.periods.find(p => iso >= p.start && iso <= p.end) || null;
}

function computePredictedDaysMap(){
  const map = new Map();
  const stats = computeCycleStats(State.periods, State.today);
  if (stats.hasData && Array.isArray(stats.predictedPeriodDays)){
    stats.predictedPeriodDays.forEach(d => map.set(d.iso, d.intensity));
  }
  return map;
}

/** Klassen + "hat bereits eine Periode"-Flag für eine Tageszelle. Getrennt von
    der eigentlichen HTML-Erzeugung (dayCellHTML() unten), da beide Aufrufer
    (initialer Aufbau UND refreshDayCells()) dieselbe hasPeriod-Information für
    den Vorhersage-Ring brauchen. */
function dayCellMeta(iso, date){
  const hasPeriod = !!findPeriodForDate(iso);
  const classes = ['day-cell'];
  if (isToday(date)) classes.push('is-today');
  if (hasPeriod) classes.push('has-period');
  if (State.calendar.selection.start === iso) classes.push('is-selecting');
  return { hasPeriod, className: classes.join(' ') };
}

/** Vorhersage-Ring als eigenes kleines SVG (statt CSS-Border): so lässt sich
    die Strichlänge des gestrichelten Rings frei einstellen (etwas weiter
    auseinander als ein normaler CSS-"dashed"-Rand) und die Farbe entspricht
    jetzt bewusst derselben wie an echten Periodentagen oben
    (var(--color-period-text), statt einer eigenen Vorhersage-Farbe) — der
    wahrscheinlichste Tag (intensity === 1) bekommt einen durchgezogenen Ring,
    die übrigen Tage im Fenster einen gestrichelten. Nur für Tage OHNE bereits
    eingetragene Periode (has-period hat Vorrang, kein Ring dann nötig). */
function predictedRingHTML(iso, hasPeriod){
  if (hasPeriod) return '';
  const intensity = predictedDaysMap.get(iso);
  if (intensity === undefined) return '';
  const isPeak = intensity === 1;
  const dashAttr = isPeak ? '' : ' stroke-dasharray="5 6"';
  return `<svg class="day-ring" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="18"${dashAttr}></circle></svg>`;
}

/** Größe/Deckkraft des Schmerz-Markers richten sich nach der höchsten an
    diesem Tag erfassten Intensität (1–10) — je stärker, desto größer/kräftiger.
    Ohne erfasste Intensität (z.B. "Schnell"-Modus oder migrierte alte
    Schmerztage) wird ein mittelgroßer, gut sichtbarer Standard-Punkt gezeigt,
    statt gar keine Größenangabe treffen zu können. */
function painMarkerStyle(entry){
  const intensities = (entry.pain || []).map(p => p.intensity).filter(v => v != null);
  if (!intensities.length) return 'width:6px;height:6px;opacity:0.8';
  const max = Math.max(...intensities);
  const size = 4 + max * 0.5;
  const opacity = Math.min(1, 0.4 + max * 0.055);
  return `width:${size.toFixed(1)}px;height:${size.toFixed(1)}px;opacity:${opacity.toFixed(2)}`;
}

/** Zeigt für einen Tag mit Einträgen GENAU EINEN Punkt (statt bis zu drei
    nebeneinander) — das hält die Zelle neben dem Vorhersage-Ring ruhig,
    statt Ring + mehrere Punkte optisch übereinanderzustapeln. Priorität
    Schmerz > Symptom > Stimmung (Schmerz transportiert über Größe/Deckkraft
    zusätzlich die Intensität, siehe painMarkerStyle()). Sind an einem Tag
    MEHRERE Kategorien erfasst, bekommt der Punkt zusätzlich einen dünnen Rand
    in der Farbe der zweitwichtigsten Kategorie als dezenten Hinweis "hier ist
    mehr als eine Sache erfasst" — ohne einen zweiten, separaten Punkt zu
    brauchen. */
function dayMarkersHTML(iso){
  const entry = State.dayLogs.get(iso);
  if (!entry) return '';
  const hasPain = !!(entry.pain && entry.pain.length);
  const hasSymptom = !!(entry.symptoms && entry.symptoms.length);
  const hasMood = !!(entry.moods && entry.moods.length);
  if (!hasPain && !hasSymptom && !hasMood) return '';

  let markerClass, baseStyle = '', secondaryVar = null;
  if (hasPain){
    markerClass = 'day-marker--pain';
    baseStyle = painMarkerStyle(entry);
    secondaryVar = hasSymptom ? '--color-symptom' : (hasMood ? '--color-text-heading' : null);
  } else if (hasSymptom){
    markerClass = 'day-marker--symptom';
    secondaryVar = hasMood ? '--color-text-heading' : null;
  } else {
    markerClass = 'day-marker--mood';
  }

  const ringStyle = secondaryVar ? `box-shadow:0 0 0 1.5px var(${secondaryVar})` : '';
  const style = [baseStyle, ringStyle].filter(Boolean).join(';');
  return `<span class="day-markers"><span class="day-marker ${markerClass}" style="${style}"></span></span>`;
}

function dayCellHTML(iso, date, day){
  if (isNewViewOn('newCalendar')) return newDayCellHTML(iso, date);
  const meta = dayCellMeta(iso, date);
  return `<button type="button" class="${meta.className}" data-date="${iso}">${predictedRingHTML(iso, meta.hasPeriod)}<span class="day-num">${day}</span>${dayMarkersHTML(iso)}</button>`;
}

function monthBlockHTML(year, month0){
  const daysInMonth = new Date(year, month0 + 1, 0).getDate();
  const firstWeekday = (new Date(year, month0, 1).getDay() + 6) % 7; // 0 = Montag

  const weekdayLabelsHTML = APP_DATA.WEEKDAYS_DE.map(l => `<span class="weekday-label">${l}</span>`).join('');
  const blanksHTML = Array.from({ length: firstWeekday }, () => `<span class="day-cell empty"></span>`).join('');
  const dayCellsHTML = Array.from({ length: daysInMonth }, (_, i) => {
    const day = i + 1;
    const date = new Date(year, month0, day);
    const iso = formatISODate(date);
    return dayCellHTML(iso, date, day);
  }).join('');

  return `
    <section class="month-block" data-year="${year}" data-month="${month0}">
      <h2 class="month-title">${getMonthLabel(year, month0)}</h2>
      <div class="weekday-row">${weekdayLabelsHTML}</div>
      <div class="days-grid">${blanksHTML}${dayCellsHTML}</div>
    </section>
  `;
}

/** Aktualisiert Klassen UND Inhalt (Vorhersage-Ring + Marker-Punkte) aller
    bestehenden Tageszellen, ohne die Monate komplett neu aufzubauen — günstig
    genug, um nach jeder Änderung über ALLE geladenen Monate zu laufen. */
export function refreshDayCells(){
  const isNew = isNewViewOn('newCalendar');
  document.querySelectorAll('#calendarMonths .day-cell[data-date]').forEach(btn => {
    const iso = btn.dataset.date;
    const date = parseISODate(iso);
    if (isNew){
      const cell = newDayCell(iso, date);
      btn.className = cell.className;
      btn.innerHTML = cell.inner;
      btn.setAttribute('aria-pressed', String(cell.pressed));
      btn.setAttribute('aria-label', cell.label);
      return;
    }
    const meta = dayCellMeta(iso, date);
    btn.className = meta.className;
    btn.innerHTML = `${predictedRingHTML(iso, meta.hasPeriod)}<span class="day-num">${date.getDate()}</span>${dayMarkersHTML(iso)}`;
  });
}

/** Findet die bestehende Periode, deren Verlängerungs-Zone (bis zu 12 Tage NACH
    ihrem Start) den geklickten Tag einschließt — Voraussetzung: der Tag gehört
    noch zu keiner Periode (sonst würde stattdessen gelöscht, siehe handleDayClick).
    Bei mehreren Treffern gewinnt die Periode mit dem geringsten Abstand. */
function findExtendablePeriod(iso){
  const clickedDate = parseISODate(iso);
  let best = null;
  let bestDiff = Infinity;
  State.periods.forEach(p => {
    const diff = daysBetween(parseISODate(p.start), clickedDate);
    if (diff > 0 && diff <= APP_DATA.CYCLE_DEFAULTS.MAX_SELECTION_RANGE_DAYS && diff < bestDiff){
      best = p;
      bestDiff = diff;
    }
  });
  return best;
}

function handleDayClick(iso){
  const clickedDate = parseISODate(iso);
  const existingPeriod = findPeriodForDate(iso);
  const selectionStart = State.calendar.selection.start;

  if (!selectionStart){
    if (existingPeriod){
      if (iso === existingPeriod.end && existingPeriod.start !== existingPeriod.end){
        // Letzter Tag einer mehrtägigen Periode -> nur diesen Tag entfernen
        // (Ende einen Tag zurücksetzen), statt den ganzen Eintrag zu löschen.
        const newEnd = formatISODate(addDays(clickedDate, -1));
        State.periods = updatePeriodEntry(existingPeriod.id, { end: newEnd });
      } else if (existingPeriod.start === existingPeriod.end){
        State.periods = deletePeriodEntry(existingPeriod.id);
      } else {
        confirmPeriodDelete(existingPeriod);
        return;
      }
    } else {
      const extendable = findExtendablePeriod(iso);
      if (extendable){
        // Tag liegt innerhalb von 12 Tagen nach dem Start einer bestehenden
        // Periode -> diese verlängern statt eine neue Auswahl zu beginnen.
        State.periods = updatePeriodEntry(extendable.id, { end: iso });
      } else {
        State.calendar.selection.start = iso;
      }
    }
  } else {
    const startDate = parseISODate(selectionStart);
    const diff = daysBetween(startDate, clickedDate);
    if (diff < 0 || diff > APP_DATA.CYCLE_DEFAULTS.MAX_SELECTION_RANGE_DAYS){
      // Vor dem Start oder mehr als 12 Tage danach geklickt -> neuer Start statt Bereich
      State.calendar.selection.start = iso;
    } else {
      addPeriodEntry(selectionStart, iso);
      State.periods = loadPeriods();
      State.calendar.selection.start = null;
    }
  }
  refreshAfterPeriodChange();
}

/** Perioden können sich geändert haben -> Vorhersage-Fenster neu berechnen, bevor
    die Zellen aktualisiert werden. */
function refreshAfterPeriodChange(){
  predictedDaysMap = computePredictedDaysMap();
  refreshDayCells();
}

/** Eine mehrtägige Periode wird erst nach einem zweiten Tipp gelöscht: ein
    versehentlicher Tipp mitten hinein darf den Eintrag nicht kosten. */
function confirmPeriodDelete(period){
  showToast(`Periode ${periodRangeLabel(period)} löschen?`, {
    label: 'Löschen',
    onConfirm: () => {
      State.periods = deletePeriodEntry(period.id);
      refreshAfterPeriodChange();
    }
  });
}

/** "Schnell": schaltet nur einen generischen Schmerztag um (wie zuvor).
    "Detailliert": öffnet das große Tages-Sheet mit Schmerz-Einträgen
    (Kategorie/Intensität/Tageszeit), Symptomen und Stimmung (siehe
    openDayDetailSheet() unten) — dort ist auch "Kein Schmerztag" nicht mehr
    nötig, da einzelne Schmerz-Einträge dort direkt entfernbar sind. */
function handleDayLongPress(iso){
  if (isNewViewOn('newEntry')){
    openDayEntry(iso, refreshAfterPeriodChange);
  } else if (State.settings.detailLevel === 'detailed'){
    openDayDetailSheet(iso);
  } else {
    State.dayLogs = new Map(togglePainDayQuick(iso).map(e => [e.date, e]));
    refreshDayCells();
  }
}

/** Formatiert einen einzelnen Schmerz-Eintrag für die Liste im Sheet, z.B.
    "Unterleib · 7/10 · Abends · erfasst 14:32" — fehlende Angaben (Intensität/
    Tageszeit noch nicht gesetzt, Kategorie im "Schnell"-Modus generisch)
    werden ausgelassen statt Platzhalter anzuzeigen. Bei Kategorie "Sonstige"
    wird die frei eingegebene Notiz mit angezeigt; die Erfassungszeit
    (loggedAt) wird IMMER automatisch gesetzt (siehe addPainEntry(),
    01-storage.js) und ist damit bei jedem neuen Eintrag vorhanden. */
function painEntryLabel(entry){
  const parts = [];
  const cat = APP_DATA.PAIN_CATEGORIES.find(c => c.id === entry.category);
  parts.push(cat ? cat.label : 'Allgemein');
  if (entry.category === 'sonstige' && entry.note) parts.push(entry.note);
  if (entry.intensity != null) parts.push(`${entry.intensity}/10`);
  const time = APP_DATA.PAIN_TIME_OF_DAY.find(t => t.id === entry.timeOfDay);
  if (time) parts.push(time.label);
  const loggedTime = fmtTimeShort(entry.loggedAt);
  if (loggedTime) parts.push(`erfasst ${loggedTime}`);
  return parts.join(' · ');
}

/** Liste bereits erfasster Schmerz-Einträge des Tages, je Zeile mit ×-Button
    zum Entfernen (removePainEntry() in 01-storage.js). Ein langer Druck auf
    die Zeile selbst öffnet das volle Bearbeiten-Formular (siehe
    painSubformHTML() unten, Aufruf über wireDaySheetBody()). */
function painEntryListHTML(entry){
  if (!entry.pain.length) return '<p class="day-sheet-empty-hint">Noch keine Schmerz-Einträge.</p>';
  return entry.pain.map(p => `
    <div class="pain-entry-row" data-entry-id="${p.id}">
      <span>${painEntryLabel(p)}</span>
      <button type="button" class="pain-entry-remove" data-remove-id="${p.id}" aria-label="Entfernen">×</button>
    </div>
  `).join('');
}

/** Unterformular zum Anlegen EINES neuen Schmerz-Eintrags ODER zum
    vollständigen Bearbeiten eines bereits bestehenden (draft.editId gesetzt,
    siehe wireDaySheetBody()) — beide teilen sich dieselben Felder: Kategorie
    (Einfachauswahl-Chips), Intensität (Schieberegler 1–10), Tageszeit-Kategorie
    (Einfachauswahl-Chips), — nur bei Kategorie "Sonstige" — ein freies
    Textfeld, UND eine manuell wählbare Uhrzeit (draft.time). Die Uhrzeit ist
    bewusst IMMER editierbar (nicht nur beim nachträglichen Bearbeiten): ein
    rückwirkend für einen vergangenen Tag angelegter Eintrag soll nicht
    zwangsläufig die aktuelle Uhrzeit bekommen, sondern die tatsächliche.
    Wird nur gezeigt, wenn draft nicht null ist. */
function painSubformHTML(draft){
  if (!draft) return '';
  const catChips = APP_DATA.PAIN_CATEGORIES.map(c => `
    <button type="button" class="chip${draft.category === c.id ? ' is-selected' : ''}" data-draft-category="${c.id}">${c.label}</button>
  `).join('');
  const timeChips = APP_DATA.PAIN_TIME_OF_DAY.map(t => `
    <button type="button" class="chip${draft.timeOfDay === t.id ? ' is-selected' : ''}" data-draft-time="${t.id}">${t.label}</button>
  `).join('');
  const noteFieldHTML = draft.category === 'sonstige' ? `
    <p class="pain-subform-label">Was genau?</p>
    <input type="text" class="chip-add-input" id="painDraftNote" placeholder="Kurze Beschreibung …" value="${escapeAttr(draft.note || '')}">
  ` : '';
  return `
    <div class="pain-subform" id="painSubform">
      <p class="pain-subform-label">Wo?</p>
      <div class="chip-row">${catChips}</div>
      ${noteFieldHTML}
      <p class="pain-subform-label">Wie stark? <strong>${draft.intensity}/10</strong></p>
      <input type="range" min="1" max="10" step="1" value="${draft.intensity}" class="intensity-slider" id="painDraftIntensity">
      <p class="pain-subform-label">Tageszeit?</p>
      <div class="chip-row">${timeChips}</div>
      <p class="pain-subform-label">Uhrzeit</p>
      <input type="time" class="chip-add-input" id="painDraftTime" value="${draft.time}">
      <div class="pain-subform-actions">
        <button type="button" class="pain-sheet-btn pain-sheet-btn--secondary" id="painDraftCancelBtn">Abbrechen</button>
        <button type="button" class="pain-sheet-btn" id="painDraftAddBtn" ${draft.category ? '' : 'disabled'}>${draft.editId ? 'Speichern' : 'Hinzufügen'}</button>
      </div>
    </div>
  `;
}

/** Ein Chip pro Katalog-Eintrag, mit einem kleinen Zähler-Badge oben rechts,
    sobald mindestens ein Vorkommen heute existiert — MEHRFACHES Tippen auf
    denselben Chip ist bewusst möglich (z.B. Übelkeit dreimal am Tag), der
    Chip zeigt dafür KEINEN starken "ausgewählt"-Zustand (dark-filled) mehr,
    sondern nur einen dezenten Rahmen ("blasses Feld"), da er nicht mehr an/
    aus, sondern ein Zähler ist. occurrences: das volle Symptom-/Stimmungs-
    Array des Tages (TaggedItem[]), gruppiert hier nach catalogId. */
function chipRowHTML(catalog, occurrences, dataAttr){
  const counts = {};
  occurrences.forEach(o => { counts[o.catalogId] = (counts[o.catalogId] || 0) + 1; });
  return catalog.map(item => {
    const count = counts[item.id] || 0;
    const trackedClass = count > 0 ? ' is-tracked' : '';
    const badge = count > 0 ? `<span class="chip-count-badge">${count}</span>` : '';
    return `<button type="button" class="chip${trackedClass}" data-${dataAttr}="${item.id}">${item.label}${badge}</button>`;
  }).join('');
}

// Laufender Entwurf für einen neuen Schmerz-Eintrag im offenen Sheet (null =
// Unterformular ausgeblendet). Reiner UI-Zwischenstand, nichts davon ist
// gespeichert, bevor "Hinzufügen" getippt wird.
let painDraft = null;
let daySheetISO = null;

// Aktueller Text der allgemeinen Tages-Notiz (unabhängig von der Schmerz-
// Notiz). Wird als eigene Variable statt direkt aus State.dayLogs gehalten,
// damit ein Re-Render des Sheets durch eine ANDERE Aktion (z.B. ein Chip-Tap)
// während des Tippens den noch nicht gespeicherten Text nicht verwirft — erst
// beim Verlassen des Feldes (onblur) wird tatsächlich gespeichert.
let dayNoteDraft = '';

// Für welchen Symptom-/Stimmungs-Katalog-Eintrag gerade die Liste seiner
// heutigen Vorkommen zum Bearbeiten/Entfernen offen ist (langer Druck auf
// einen bereits getrackten Chip, siehe attachLongPress()-Wiring in
// wireDaySheetBody()) — { kind: 'symptom'|'mood', catalogId } oder null.
// Schmerz-Einträge haben ein eigenes, volles Bearbeiten-Formular
// (painDraft.editId, siehe painSubformHTML() oben) statt dieser Liste, da sie
// weitere Felder als nur die Uhrzeit haben.
let occurrenceEditTarget = null;

/** Inline-Liste aller heutigen Vorkommen EINES Symptoms/einer Stimmung, je
    Zeile mit Uhrzeit (bearbeitbar) und ×-Button zum Entfernen — erscheint
    nach langem Druck auf einen bereits getrackten Chip (siehe
    wireDaySheetBody()). Nutzt dieselbe Optik wie das Schmerz-Unterformular
    (.pain-subform). */
function occurrenceEditorHTML(label, occurrences){
  const rows = occurrences.map(o => `
    <div class="occurrence-row" data-entry-id="${o.id}">
      <input type="time" class="chip-add-input occurrence-time-input" data-entry-id="${o.id}" value="${timeInputValue(o.loggedAt)}">
      <button type="button" class="pain-entry-remove" data-remove-occurrence-id="${o.id}" aria-label="Entfernen">×</button>
    </div>
  `).join('');
  return `
    <div class="pain-subform" id="occurrenceEditor">
      <p class="pain-subform-label">${label} — ${occurrences.length}x erfasst</p>
      <div class="occurrence-list">${rows}</div>
      <div class="pain-subform-actions">
        <button type="button" class="pain-sheet-btn" id="occurrenceEditorCloseBtn">Fertig</button>
      </div>
    </div>
  `;
}

/** Baut den kompletten Sheet-Inhalt aus dem AKTUELLEN Tages-Log neu auf (nach
    jeder Änderung neu gerufen, siehe renderDaySheetContent()) — hält die
    Anzeige synchron zu State.dayLogs, ohne das ganze Sheet (inkl. Backdrop)
    neu zu erzeugen. */
function daySheetBodyHTML(iso){
  const entry = State.dayLogs.get(iso) || emptyDayEntry(iso);

  const painBottomHTML = painDraft
    ? painSubformHTML(painDraft)
    : '<button type="button" class="day-sheet-add-btn" id="addPainEntryBtn">+ Schmerz hinzufügen</button>';

  const symptomOccurrences = occurrenceEditTarget && occurrenceEditTarget.kind === 'symptom'
    ? entry.symptoms.filter(s => s.catalogId === occurrenceEditTarget.catalogId) : [];
  const symptomEditHTML = symptomOccurrences.length
    ? occurrenceEditorHTML((symptomCatalog().find(c => c.id === occurrenceEditTarget.catalogId) || {}).label || occurrenceEditTarget.catalogId, symptomOccurrences)
    : '';

  const moodOccurrences = occurrenceEditTarget && occurrenceEditTarget.kind === 'mood'
    ? entry.moods.filter(m => m.catalogId === occurrenceEditTarget.catalogId) : [];
  const moodEditHTML = moodOccurrences.length
    ? occurrenceEditorHTML((moodCatalog().find(c => c.id === occurrenceEditTarget.catalogId) || {}).label || occurrenceEditTarget.catalogId, moodOccurrences)
    : '';

  return `
    <div class="day-sheet-section">
      <p class="day-sheet-section-title">Notiz zum Tag</p>
      <textarea class="day-note-textarea" id="dayNoteTextarea" placeholder="z.B. besonderer Anlass, Krankheit, Medikamente …">${escapeAttr(dayNoteDraft)}</textarea>
    </div>

    <div class="day-sheet-section">
      <p class="day-sheet-section-title">Schmerzen</p>
      <p class="day-sheet-hint">Zum Bearbeiten (Kategorie, Stärke, Uhrzeit, …) einen Eintrag lange gedrückt halten.</p>
      <div class="pain-entry-list" id="painEntryList">${painEntryListHTML(entry)}</div>
      ${painBottomHTML}
    </div>

    <div class="day-sheet-section">
      <p class="day-sheet-section-title">Symptome</p>
      <p class="day-sheet-hint">Tippen trackt erneut (Zähler steigt) — zum Bearbeiten/Entfernen einzelner Zeitpunkte lange gedrückt halten.</p>
      <div class="chip-row" id="symptomChipRow">${chipRowHTML(symptomCatalog(), entry.symptoms, 'symptom')}</div>
      ${symptomEditHTML}
      <div class="chip-add-row">
        <input type="text" class="chip-add-input" id="symptomCustomInput" placeholder="Eigenes Symptom …">
        <button type="button" class="chip-add-btn" id="symptomCustomAddBtn">+</button>
      </div>
    </div>

    <div class="day-sheet-section">
      <p class="day-sheet-section-title">Stimmung</p>
      <p class="day-sheet-hint">Tippen trackt erneut (Zähler steigt) — zum Bearbeiten/Entfernen einzelner Zeitpunkte lange gedrückt halten.</p>
      <div class="chip-row" id="moodChipRow">${chipRowHTML(moodCatalog(), entry.moods, 'mood')}</div>
      ${moodEditHTML}
      <div class="chip-add-row">
        <input type="text" class="chip-add-input" id="moodCustomInput" placeholder="Eigene Stimmung …">
        <button type="button" class="chip-add-btn" id="moodCustomAddBtn">+</button>
      </div>
    </div>
  `;
}

/** Baut nur den Sheet-INHALT neu auf (nicht den Backdrop/die Öffnen-Animation)
    und verdrahtet ihn neu — wird nach jeder Datenänderung aufgerufen, damit
    z.B. die Schmerz-Liste sofort einen neu hinzugefügten Eintrag zeigt. */
function renderDaySheetContent(){
  const body = document.getElementById('daySheetBody');
  if (!body) return;
  body.innerHTML = daySheetBodyHTML(daySheetISO);
  wireDaySheetBody();
  refreshDayCells();
}

function wireDaySheetBody(){
  const dayNoteTextarea = document.getElementById('dayNoteTextarea');
  if (dayNoteTextarea) dayNoteTextarea.oninput = () => { dayNoteDraft = dayNoteTextarea.value; };
  if (dayNoteTextarea) dayNoteTextarea.onblur = () => {
    State.dayLogs = new Map(setDayNote(daySheetISO, dayNoteDraft).map(e => [e.date, e]));
  };

  const addBtn = document.getElementById('addPainEntryBtn');
  if (addBtn) addBtn.onclick = () => {
    painDraft = { editId: null, category: null, intensity: 5, timeOfDay: null, note: '', time: timeInputValue(null) };
    renderDaySheetContent();
  };

  const cancelBtn = document.getElementById('painDraftCancelBtn');
  if (cancelBtn) cancelBtn.onclick = () => { painDraft = null; renderDaySheetContent(); };

  document.querySelectorAll('#painSubform [data-draft-category]').forEach(btn => {
    btn.onclick = () => { painDraft.category = btn.dataset.draftCategory; renderDaySheetContent(); };
  });
  document.querySelectorAll('#painSubform [data-draft-time]').forEach(btn => {
    btn.onclick = () => {
      painDraft.timeOfDay = painDraft.timeOfDay === btn.dataset.draftTime ? null : btn.dataset.draftTime;
      renderDaySheetContent();
    };
  });
  const intensityInput = document.getElementById('painDraftIntensity');
  if (intensityInput) intensityInput.oninput = () => { painDraft.intensity = Number(intensityInput.value); };
  if (intensityInput) intensityInput.onchange = () => { painDraft.intensity = Number(intensityInput.value); renderDaySheetContent(); };

  // Kein Re-Render bei jedem Tastendruck/jeder Uhrzeit-Änderung (anders als
  // bei den Chips/dem Slider) — sonst würde das Feld bei jeder Eingabe den
  // Fokus verlieren. Der Wert wird trotzdem sofort im Entwurf (painDraft)
  // mitgeführt.
  const noteInput = document.getElementById('painDraftNote');
  if (noteInput) noteInput.oninput = () => { painDraft.note = noteInput.value; };
  const timeInput = document.getElementById('painDraftTime');
  if (timeInput) timeInput.oninput = () => { painDraft.time = timeInput.value; };

  const addDraftBtn = document.getElementById('painDraftAddBtn');
  if (addDraftBtn) addDraftBtn.onclick = () => {
    if (!painDraft.category) return;
    const updated = painDraft.editId
      ? updatePainEntry(daySheetISO, painDraft.editId, painDraft)
      : addPainEntry(daySheetISO, painDraft);
    State.dayLogs = new Map(updated.map(e => [e.date, e]));
    painDraft = null;
    renderDaySheetContent();
  };

  document.querySelectorAll('.pain-entry-remove').forEach(btn => {
    btn.onclick = () => {
      State.dayLogs = new Map(removePainEntry(daySheetISO, btn.dataset.removeId).map(e => [e.date, e]));
      renderDaySheetContent();
    };
  });
  // Langer Druck auf einen Schmerz-Eintrag öffnet das volle Bearbeiten-
  // Formular (Kategorie/Intensität/Tageszeit/Notiz/Uhrzeit, vorausgefüllt mit
  // den bisherigen Werten) — ein kurzer Tap tut nichts (nur der ×-Button
  // innerhalb der Zeile reagiert auf normale Taps).
  document.querySelectorAll('.pain-entry-row').forEach(row => {
    attachLongPress(row, () => {
      const entry = State.dayLogs.get(daySheetISO) || emptyDayEntry(daySheetISO);
      const item = entry.pain.find(p => p.id === row.dataset.entryId);
      if (!item) return;
      painDraft = {
        editId: item.id,
        category: item.category,
        intensity: item.intensity ?? 5,
        timeOfDay: item.timeOfDay,
        note: item.note || '',
        time: timeInputValue(item.loggedAt)
      };
      renderDaySheetContent();
    });
  });

  document.querySelectorAll('#symptomChipRow .chip').forEach(chip => {
    // Tippen fügt IMMER ein neues Vorkommen hinzu (kein Toggle mehr) — der
    // Zähler-Badge auf dem Chip steigt entsprechend, mehrfaches Tracken am
    // selben Tag ist bewusst möglich (z.B. Übelkeit dreimal am Tag).
    chip.onclick = () => {
      State.dayLogs = new Map(addSymptomOccurrence(daySheetISO, chip.dataset.symptom).map(e => [e.date, e]));
      renderDaySheetContent();
    };
    // Langer Druck öffnet die Liste aller heutigen Vorkommen zum Bearbeiten/
    // Entfernen (occurrenceEditorHTML() oben) — NUR wenn schon mindestens
    // eines existiert.
    attachLongPress(chip, () => {
      const entry = State.dayLogs.get(daySheetISO) || emptyDayEntry(daySheetISO);
      if (!entry.symptoms.some(s => s.catalogId === chip.dataset.symptom)) return;
      occurrenceEditTarget = { kind: 'symptom', catalogId: chip.dataset.symptom };
      renderDaySheetContent();
    });
  });
  document.querySelectorAll('#moodChipRow .chip').forEach(chip => {
    chip.onclick = () => {
      State.dayLogs = new Map(addMoodOccurrence(daySheetISO, chip.dataset.mood).map(e => [e.date, e]));
      renderDaySheetContent();
    };
    attachLongPress(chip, () => {
      const entry = State.dayLogs.get(daySheetISO) || emptyDayEntry(daySheetISO);
      if (!entry.moods.some(m => m.catalogId === chip.dataset.mood)) return;
      occurrenceEditTarget = { kind: 'mood', catalogId: chip.dataset.mood };
      renderDaySheetContent();
    });
  });

  const occurrenceEditorCloseBtn = document.getElementById('occurrenceEditorCloseBtn');
  if (occurrenceEditorCloseBtn) occurrenceEditorCloseBtn.onclick = () => { occurrenceEditTarget = null; renderDaySheetContent(); };

  document.querySelectorAll('.occurrence-time-input').forEach(input => {
    input.onchange = () => {
      const updated = occurrenceEditTarget.kind === 'symptom'
        ? updateSymptomOccurrenceTime(daySheetISO, input.dataset.entryId, input.value)
        : updateMoodOccurrenceTime(daySheetISO, input.dataset.entryId, input.value);
      State.dayLogs = new Map(updated.map(e => [e.date, e]));
      renderDaySheetContent();
    };
  });
  document.querySelectorAll('[data-remove-occurrence-id]').forEach(btn => {
    btn.onclick = () => {
      const updated = occurrenceEditTarget.kind === 'symptom'
        ? removeSymptomOccurrence(daySheetISO, btn.dataset.removeOccurrenceId)
        : removeMoodOccurrence(daySheetISO, btn.dataset.removeOccurrenceId);
      State.dayLogs = new Map(updated.map(e => [e.date, e]));
      // Waren das gerade die letzten Vorkommen dieses Katalog-Eintrags,
      // schließt sich der Editor automatisch (statt eine leere "0x erfasst"-
      // Box stehen zu lassen).
      const entry = State.dayLogs.get(daySheetISO) || emptyDayEntry(daySheetISO);
      const remaining = occurrenceEditTarget.kind === 'symptom'
        ? entry.symptoms.filter(s => s.catalogId === occurrenceEditTarget.catalogId)
        : entry.moods.filter(m => m.catalogId === occurrenceEditTarget.catalogId);
      if (!remaining.length) occurrenceEditTarget = null;
      renderDaySheetContent();
    };
  });

  const addSymptomBtn = document.getElementById('symptomCustomAddBtn');
  const symptomInput = document.getElementById('symptomCustomInput');
  if (addSymptomBtn) addSymptomBtn.onclick = () => {
    const label = symptomInput.value.trim();
    if (!label) return;
    const { customItems, item } = addCustomSymptom(label);
    State.customItems = customItems;
    State.dayLogs = new Map(addSymptomOccurrence(daySheetISO, item.id).map(e => [e.date, e]));
    renderDaySheetContent();
  };

  const addMoodBtn = document.getElementById('moodCustomAddBtn');
  const moodInput = document.getElementById('moodCustomInput');
  if (addMoodBtn) addMoodBtn.onclick = () => {
    const label = moodInput.value.trim();
    if (!label) return;
    const { customItems, item } = addCustomMood(label);
    State.customItems = customItems;
    State.dayLogs = new Map(addMoodOccurrence(daySheetISO, item.id).map(e => [e.date, e]));
    renderDaySheetContent();
  };
}

/** Großes Bottom-Sheet für Schmerz-Einträge (Kategorie + Intensität +
    Tageszeit, mehrere pro Tag möglich), Symptome und Stimmung — nur im
    Detailgrad "Detailliert" (Einstellungen -> Schmerzen), siehe
    handleDayLongPress() oben. Liegt außerhalb von #app (wie der Toast in
    02-state-theme.js), damit ein Re-Render der aktuellen View das Sheet nicht
    versehentlich mit wegreißt. Jede Interaktion speichert sofort (kein
    separater "Speichern"-Schritt) — Tap auf den abgedunkelten Hintergrund oder
    "Schließen" beendet die Eingabe. */
function openDayDetailSheet(iso, onClose){
  closeDaySheet();
  daySheetISO = iso;
  daySheetOnClose = onClose || null;
  painDraft = null;
  occurrenceEditTarget = null;
  dayNoteDraft = (State.dayLogs.get(iso) || {}).note || '';
  const date = parseISODate(iso);

  const backdrop = document.createElement('div');
  backdrop.className = 'pain-sheet-backdrop';
  backdrop.id = 'daySheetBackdrop';
  backdrop.innerHTML = `
    <div class="pain-sheet day-sheet" role="dialog" aria-modal="true" aria-label="Tag erfassen">
      <p class="pain-sheet-date">${fmtDateReadable(date)}</p>
      <p class="pain-sheet-title">Was hast du erlebt?</p>
      <div id="daySheetBody">${daySheetBodyHTML(iso)}</div>
      <div class="pain-sheet-actions">
        <button type="button" class="pain-sheet-btn pain-sheet-btn--secondary" id="daySheetCloseBtn">Schließen</button>
      </div>
    </div>
  `;
  document.body.appendChild(backdrop);

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeDaySheet();
  });
  document.getElementById('daySheetCloseBtn').onclick = () => closeDaySheet();

  wireDaySheetBody();
}

/** Öffnet das Eintragen für einen Tag, je nach Schalter "newEntry" neu
    (16-tag-erfassen.js) oder das bisherige Tages-Sheet. Einziger Einstieg für
    andere Ansichten (Suche, Kalender, Startseite).
    @param {string} iso @param {() => void} [onClose] */
export function openDayEntry(iso, onClose){
  if (isNewViewOn('newEntry')) openEntrySheet(iso, onClose);
  else openDayDetailSheet(iso, onClose);
}

function closeDaySheet(){
  const backdrop = document.getElementById('daySheetBackdrop');
  if (backdrop && daySheetISO){
    // Ungespeicherte Notiz-Änderung beim Schließen noch sichern (z.B. Tap
    // direkt auf den abgedunkelten Hintergrund feuert keine Blur-Reihenfolge,
    // die zuverlässig VOR dem Entfernen des Sheets greift).
    State.dayLogs = new Map(setDayNote(daySheetISO, dayNoteDraft).map(e => [e.date, e]));
  }
  if (backdrop) backdrop.remove();
  const onClose = daySheetOnClose;
  daySheetOnClose = null;
  daySheetISO = null;
  painDraft = null;
  occurrenceEditTarget = null;
  dayNoteDraft = '';
  if (onClose) onClose();
}

// Ein delegierter Klick-Handler auf dem Monats-Container statt Wiring pro Tageszelle:
// Die Liste wächst per Infinite-Scroll unbegrenzt, ein Handler pro Zelle würde bei
// mehreren Jahren unnötig viele Listener anhäufen. Zusätzlich per Pointer-Events
// eine einfache Long-Press-Erkennung für Schmerztage (siehe handleDayLongPress()):
// nach LONG_PRESS_MS ohne nennenswerte Fingerbewegung gilt der Druck als "lang" und
// der anschließende click (der beim Loslassen ohnehin feuert) wird einmalig unterdrückt.
const LONG_PRESS_MS = 500;
const LONG_PRESS_MOVE_TOLERANCE = 10;
let longPressTimer = null;
let longPressTriggered = false;
let longPressStartX = 0;
let longPressStartY = 0;

function clearLongPressTimer(){
  clearTimeout(longPressTimer);
  longPressTimer = null;
}

function wireCalendarDayClicks(){
  const container = document.getElementById('calendarMonths');

  container.onclick = (e) => {
    const btn = e.target.closest('.day-cell[data-date]');
    if (!btn) return;
    if (longPressTriggered){
      longPressTriggered = false;
      return;
    }
    if (isNewViewOn('newCalendar')) selectDay(btn.dataset.date);
    else handleDayClick(btn.dataset.date);
  };

  container.onpointerdown = (e) => {
    const btn = e.target.closest('.day-cell[data-date]');
    if (!btn) return;
    // Ein langer Druck, dessen click nicht hier ankam (Sheet lag schon darüber),
    // darf den nächsten Tipp nicht verschlucken.
    longPressTriggered = false;
    longPressStartX = e.clientX;
    longPressStartY = e.clientY;
    clearLongPressTimer();
    longPressTimer = setTimeout(() => {
      longPressTriggered = true;
      if (isNewViewOn('newCalendar')) longPressDay(btn.dataset.date);
      else handleDayLongPress(btn.dataset.date);
    }, LONG_PRESS_MS);
  };

  container.onpointermove = (e) => {
    if (!longPressTimer) return;
    const dx = Math.abs(e.clientX - longPressStartX);
    const dy = Math.abs(e.clientY - longPressStartY);
    // Zu viel Bewegung während des Drucks -> vermutlich Scrollen, kein Long-Press
    if (dx > LONG_PRESS_MOVE_TOLERANCE || dy > LONG_PRESS_MOVE_TOLERANCE) clearLongPressTimer();
  };

  container.onpointerup = clearLongPressTimer;
  container.onpointercancel = clearLongPressTimer;
  container.onpointerleave = clearLongPressTimer;
}

function appendMonthsToEnd(monthsAscending){
  const container = document.getElementById('calendarMonths');
  const html = monthsAscending.map(({ year, month }) => monthBlockHTML(year, month)).join('');
  container.insertAdjacentHTML('beforeend', html);
}

function prependMonthsToStart(monthsAscending){
  const container = document.getElementById('calendarMonths');
  const scrollEl = document.getElementById('calendarScroll');
  const prevHeight = scrollEl.scrollHeight;
  const prevTop = scrollEl.scrollTop;

  const html = monthsAscending.map(({ year, month }) => monthBlockHTML(year, month)).join('');
  container.insertAdjacentHTML('afterbegin', html);

  // Scroll-Position kompensieren, damit sich die sichtbaren Monate beim Nachladen
  // nach oben NICHT verschieben (klassisches Infinite-Scroll-nach-oben-Problem).
  const newHeight = scrollEl.scrollHeight;
  scrollEl.scrollTop = prevTop + (newHeight - prevHeight);
}

function loadPreviousMonths(count){
  if (calendarLoadingPrev) return;
  calendarLoadingPrev = true;

  const before = State.calendar.earliestLoaded;
  let cursor = { year: before.year, month: before.month };
  const monthsToAdd = [];
  for (let i = 0; i < count; i++){
    cursor = shiftYearMonth(cursor.year, cursor.month, -1);
    monthsToAdd.unshift(cursor); // ergibt aufsteigende Reihenfolge (älteste zuerst)
  }
  prependMonthsToStart(monthsToAdd);
  State.calendar.earliestLoaded = monthsToAdd[0];

  calendarLoadingPrev = false;
}

function loadNextMonths(count){
  if (calendarLoadingNext) return;
  calendarLoadingNext = true;

  const after = State.calendar.latestLoaded;
  let cursor = { year: after.year, month: after.month };
  const monthsToAdd = [];
  for (let i = 0; i < count; i++){
    cursor = shiftYearMonth(cursor.year, cursor.month, 1);
    monthsToAdd.push(cursor);
  }
  appendMonthsToEnd(monthsToAdd);
  State.calendar.latestLoaded = monthsToAdd[monthsToAdd.length - 1];

  calendarLoadingNext = false;
}

function setupCalendarObservers(){
  const scrollEl = document.getElementById('calendarScroll');
  const topSentinel = document.getElementById('calendarSentinelTop');
  const bottomSentinel = document.getElementById('calendarSentinelBottom');

  if (calendarTopObserver) calendarTopObserver.disconnect();
  if (calendarBottomObserver) calendarBottomObserver.disconnect();

  // rootMargin sorgt dafür, dass schon VOR dem Erreichen des Rands nachgeladen wird,
  // damit das Scrollen ohne sichtbares Ruckeln/Nachladen-Stottern wirkt.
  const options = { root: scrollEl, rootMargin: '600px 0px 600px 0px', threshold: 0 };

  calendarTopObserver = new IntersectionObserver(entries => {
    entries.forEach(e => { if (e.isIntersecting) loadPreviousMonths(3); });
  }, options);
  calendarBottomObserver = new IntersectionObserver(entries => {
    entries.forEach(e => { if (e.isIntersecting) loadNextMonths(3); });
  }, options);

  calendarTopObserver.observe(topSentinel);
  calendarBottomObserver.observe(bottomSentinel);
}

export function scrollToCurrentMonth(){
  const y = State.today.getFullYear();
  const m = State.today.getMonth();
  const block = document.querySelector(`.month-block[data-year="${y}"][data-month="${m}"]`);
  if (block) block.scrollIntoView({ block: 'start' });
}

export function renderCalendarView(){
  const app = document.getElementById('app');
  const isNew = isNewViewOn('newCalendar');
  app.innerHTML = `
    <header class="app-header app-header-row">
      ${appLogoButtonHTML('appTitleBtn')}
      ${headerActionsHTML('')}
    </header>
    ${isNew ? calendarLegendHTML() : ''}
    <div class="calendar-scroll${isNew ? ' is-new' : ''}" id="calendarScroll">
      <div class="calendar-sentinel-top" id="calendarSentinelTop"></div>
      <div class="calendar-months" id="calendarMonths"></div>
      <div class="calendar-sentinel-bottom" id="calendarSentinelBottom"></div>
    </div>
    ${isNew ? '<section class="day-panel" id="dayPanel" aria-label="Ausgewählter Tag"></section>' : ''}
    ${bottomNavHTML('calendar')}
  `;
  document.getElementById('appTitleBtn').onclick = () => goCalendarHome();
  wireHeaderActions('');

  // Zustand VOR dem HTML-Aufbau zurücksetzen: monthBlockHTML() liest
  // State.calendar.selection.start direkt beim Rendern — ein Reset danach
  // würde eine evtl. noch offene Auswahl aus einem früheren Aufruf (z.B. Tab
  // gewechselt, ohne die Perioden-Auswahl abzuschließen) im frischen HTML
  // fälschlich weiter als "is-selecting" anzeigen.
  State.calendar.selection.start = null;

  // Vorhersage-Fenster einmal pro Render bestimmen (ändert sich nur, wenn sich
  // State.periods ändert, siehe handleDayClick()) — monthBlockHTML() liest es
  // synchron beim Aufbau der Tageszellen.
  predictedDaysMap = computePredictedDaysMap();

  State.calendar.selectedDay = isNew ? formatISODate(State.today) : null;
  if (isNew) updateExpectedDays();

  // Initial: das GESAMTE laufende Kalenderjahr, damit von Anfang an in beide
  // Richtungen flüssig gescrollt werden kann, ohne sofort nachladen zu müssen.
  const year = State.today.getFullYear();
  const container = document.getElementById('calendarMonths');
  let html = '';
  for (let m = 0; m <= 11; m++) html += monthBlockHTML(year, m);
  container.innerHTML = html;

  State.calendar.earliestLoaded = { year, month: 0 };
  State.calendar.latestLoaded = { year, month: 11 };

  wireCalendarDayClicks();
  setupCalendarObservers();
  wireBottomNav();
  if (isNew){
    // Die erwartete Periode soll auch am Jahresende gleich zu sehen sein.
    loadNextMonths(2);
    renderDayPanel();
  }
  scrollToCurrentMonth();
}
