import { deleteCustomItem, exportAllData, importAllData, loadCustomItems, loadDayLogs, loadPeriods, loadSettings, renameCustomItem, saveSettings } from './01-storage.js';
import { State, applyColorScheme, applyThemePreset, attachLongPress, favoriteColors, hideItem, isItemHidden, isNewViewOn, isSoftStyle, moodCatalog, previewSoftAccent, resolvedColorScheme, setNewView, setSoftAccent, setUiStyle, showItem, showToast, softAccent, symptomCatalog, toggleFavoriteColor } from './02-state-theme.js';
import { addDays, average, computeChartData, computeItemFrequency, computePainStats, computePhaseOccurrenceStats, computeTimeOfDayMatrix, daysBetween, escapeAttr, formatISODate, generateEarthyTheme, parseISODate, topItemsFromCounts } from './03-utils.js';
import { pushView } from './05-navigation.js';
import { goImport } from './06-import.js';
import { barChartSVG, categoryBarChartSVG, fmtDateShort, fmtDaysAvg, fmtHour, hourlyAreaSVG, timeOfDayHeatmapSVG } from './07-chart.js';
import { fmtDateReadable } from './08-stats-progress.js';
import { SOFT_ACCENTS, SOFT_ACCENT_DEFAULT, sameColor, softDisplayColor } from './18-weiche-farben.js';
import { openColorPicker } from './19-farbwaehler.js';
import { APP_DATA } from './data/app-data.js';

/* ---------------------------------------------------
   EINSTELLUNGEN
   Eigener Sub-Flow wie 06-import.js (kein Bottom-Nav-Tab, eigener Zurück-
   Header), erreichbar über das Drei-Punkte-Icon oben rechts. Eine Übersicht
   mit Gruppen (Ansichten, Aussehen, Eintragen, Daten) und genau einer Zeile pro
   Einstellung, ohne Erklärtext. Erklärungen und Details liegen eine Ebene tiefer
   auf eigenen Unterseiten (SETTINGS_PAGES unten).
   Welche Unterseite offen ist, steht in history.state.page — so führen die
   Zurück-Taste und ein Neuladen von selbst an die richtige Stelle.

   Der Bericht kommt bewusst OHNE PDF-Bibliothek aus: ein druckfertiger Report
   wird ins DOM gerendert und über den nativen Druckdialog (window.print(),
   siehe @media print in css/styles.css) als PDF speicherbar gemacht.
--------------------------------------------------- */

// Welcher eigene Symptom-/Stimmungs-Chip gerade im "Eigene Kategorien"-
// Abschnitt umbenannt wird (null = keiner) — { field: 'symptoms'|'moods', id }.
// Siehe customItemRowHTML() weiter unten.
let editingCustomItem = null;

// Ob die Palette für "Eigene Farbe" gerade aufgeklappt ist (siehe
// customThemeRowHTML()/customPaletteHTML() weiter unten).
let showCustomPalette = false;

const COLOR_SCHEMES = [
  { id: 'light', label: 'Hell' },
  { id: 'dark', label: 'Dunkel' },
  { id: 'system', label: 'Wie das Gerät' }
];

const UI_STYLES = [
  { id: 'classic', label: 'Klassisch', hint: 'Flächig, mit dunkler Kopfzeile' },
  { id: 'soft', label: 'Weich', hint: 'Plastische Tasten und Karten, Akzentfarbe frei wählbar' }
];

const DETAIL_LEVELS = [
  { id: 'quick', label: 'Nur Schmerztage', hint: 'Langes Drücken auf einen Tag markiert ihn als Schmerztag.' },
  { id: 'detailed', label: 'Alles', hint: 'Schmerzen, Symptome und Stimmung. Langes Drücken auf einen Tag öffnet die Eingabe mit Art, Stärke und Tageszeit.' }
];

/** Auswahl mit genau einer aktiven Zeile (Häkchen rechts). */
function choiceListHTML(options, currentId, dataAttr){
  return `
    <div class="settings-card settings-list" role="radiogroup">
      ${options.map(o => `
        <button type="button" class="settings-row" role="radio" aria-checked="${o.id === currentId}" ${dataAttr}="${o.id}">
          <span class="settings-row-text">${o.label}${o.hint ? `<small>${o.hint}</small>` : ''}</span>
          <span class="settings-row-check">${APP_DATA.ICONS.CHECK}</span>
        </button>
      `).join('')}
    </div>
  `;
}

/** Eine Zeile in der Farbthema-Liste: 3-Streifen-Vorschau (aus preset.swatch),
    Themenname und ein Häkchen, das nur beim aktiven Thema sichtbar ist (siehe
    .theme-preset-row.is-active in css/styles.css). */
function themePresetRowHTML(preset, currentId){
  const isActive = preset.id === currentId;
  const stripesHTML = preset.swatch.map(color => `<span style="background:${color}"></span>`).join('');
  return `
    <button type="button" class="theme-preset-row${isActive ? ' is-active' : ''}" data-theme-preset="${preset.id}">
      <span class="theme-preset-swatch">${stripesHTML}</span>
      <span class="theme-preset-name">${preset.name}</span>
      <span class="theme-preset-check">${APP_DATA.ICONS.CHECK}</span>
    </button>
  `;
}

/** 5. Zeile in der Farbthema-Liste: "Eigene Farbe" — statt eines fest
    hinterlegten Variablensatzes wird hier bei Auswahl eines Palette-Farbtons
    live ein komplettes Hell/Dunkel-Set abgeleitet (generateEarthyTheme(),
    03-utils.js). Die 3-Streifen-Vorschau zeigt, sofern schon eine Farbe
    gewählt wurde, Akzent/Fläche/Header-Ton des ABGELEITETEN Themas (damit die
    Vorschau genauso funktioniert wie bei den festen Themen) — ohne gewählte
    Farbe stattdessen drei Beispieltöne aus der Palette als Hinweis "hier
    warten mehr Farben". Ein Tap öffnet/schließt die Palette darunter
    (showCustomPalette, siehe unten) statt sofort ein Thema zu setzen — erst
    ein Tap auf einen konkreten Farbton wählt & aktiviert. */
function customThemeRowHTML(currentId){
  const isActive = currentId === 'custom';
  const chosenColor = State.settings.customThemeColor;
  const previewColors = chosenColor
    ? (() => {
        const t = generateEarthyTheme(chosenColor).light;
        return [t['--color-accent'], t['--color-bg'], t['--color-header-bg']];
      })()
    : [APP_DATA.EARTHY_PALETTE[1], APP_DATA.EARTHY_PALETTE[5], APP_DATA.EARTHY_PALETTE[10]];
  const stripesHTML = previewColors.map(color => `<span style="background:${color}"></span>`).join('');

  return `
    <button type="button" class="theme-preset-row${isActive ? ' is-active' : ''}" id="customThemeToggleBtn">
      <span class="theme-preset-swatch">${stripesHTML}</span>
      <span class="theme-preset-name">Eigene Farbe</span>
      <span class="theme-preset-check">${APP_DATA.ICONS.CHECK}</span>
    </button>
    ${showCustomPalette ? customPaletteHTML() : ''}
  `;
}

/** Raster mit der kompletten erdig-pastelligen Farbpalette (APP_DATA.
    EARTHY_PALETTE) — jeder Tap wählt die Farbe direkt aus und aktiviert
    "Eigene Farbe" sofort (kein separater Bestätigungs-Schritt), siehe
    wireSettingsView(). Die aktuell gewählte Farbe ist per Rahmen markiert. */
function customPaletteHTML(){
  const chosenColor = State.settings.customThemeColor;
  return `
    <div class="custom-palette">
      <p class="settings-text">Wähle einen Farbton. Die passenden hellen und dunklen Farben entstehen automatisch.</p>
      <div class="custom-palette-grid">
        ${APP_DATA.EARTHY_PALETTE.map(hex => `
          <button type="button" class="custom-palette-swatch${chosenColor === hex ? ' is-selected' : ''}" data-color="${hex}" style="background:${hex}" aria-label="Farbe ${hex}"></button>
        `).join('')}
      </div>
    </div>
  `;
}

/** Sinnvoller Vorschlags-Zeitraum für den Bericht: die letzten ~6 Monate, oder
    ab der ersten erfassten Periode, falls die App noch kürzer genutzt wird. */
function defaultReportRange(){
  const toISO = formatISODate(State.today);
  const sixMonthsAgoISO = formatISODate(addDays(State.today, -182));
  const sortedPeriods = [...State.periods].sort((a, b) => a.start.localeCompare(b.start));
  const earliestStart = sortedPeriods.length ? sortedPeriods[0].start : null;
  const fromISO = earliestStart && earliestStart > sixMonthsAgoISO ? earliestStart : sixMonthsAgoISO;
  return { fromISO, toISO };
}

/** Schalterzeile mit Titel und einem data-Attribut, an dem wireSettingsView()
    erkennt, was geschaltet wird. */
function switchRowHTML(label, dataAttr, id, on){
  return `
    <label class="switch-row">
      <span class="switch-row-text">${label}</span>
      <input type="checkbox" role="switch" class="switch-input" ${dataAttr}="${id}" ${on ? 'checked' : ''}>
    </label>
  `;
}

/** Eine Zeile in "Eigene Kategorien" (Einstellungen -> Beschwerden): zeigt
    entweder das Label mit Umbenennen-/Löschen-Buttons ODER, wenn gerade
    bearbeitet (editingCustomItem, siehe unten), ein Eingabefeld mit Speichern/
    Abbrechen. field: 'symptoms' | 'moods'. */
function customItemRowHTML(field, item){
  const isEditing = editingCustomItem && editingCustomItem.field === field && editingCustomItem.id === item.id;
  if (isEditing){
    return `
      <div class="custom-item-row custom-item-row--editing" data-field="${field}" data-id="${item.id}">
        <input type="text" class="chip-add-input" id="customItemEditInput" value="${escapeAttr(item.label)}">
        <button type="button" class="chip-add-btn custom-item-save-btn" data-field="${field}" data-id="${item.id}" aria-label="Speichern">${APP_DATA.ICONS.CHECK}</button>
        <button type="button" class="custom-item-cancel-btn" id="customItemCancelBtn" aria-label="Abbrechen">×</button>
      </div>
    `;
  }
  return `
    <div class="custom-item-row" data-field="${field}" data-id="${item.id}">
      <span class="custom-item-label">${escapeAttr(item.label)}</span>
      <button type="button" class="custom-item-rename-btn" data-field="${field}" data-id="${item.id}" aria-label="Umbenennen">✎</button>
      <button type="button" class="custom-item-delete-btn" data-field="${field}" data-id="${item.id}" aria-label="Löschen">×</button>
    </div>
  `;
}

/* ---------- Unterseiten ---------- */

function entryPageHTML(){
  return choiceListHTML(DETAIL_LEVELS, State.settings.detailLevel || 'quick', 'data-detail-level');
}

/** Eigene, per "+ Eigenes" beim Eintragen angelegte Symptome/Stimmungen
    (State.customItems) umbenennen oder löschen — die feste Grundliste
    (APP_DATA.SYMPTOM_CATEGORIES/MOOD_CATEGORIES) ist bewusst nicht
    bearbeitbar. */
function customPageHTML(){
  const { symptoms, moods } = State.customItems;
  if (!symptoms.length && !moods.length){
    return `
      <div class="settings-card">
        <p class="settings-text">Du hast noch nichts Eigenes angelegt. Tippe beim Eintragen auf „+ Eigenes“, dann kannst du es hier umbenennen oder löschen.</p>
      </div>
    `;
  }
  const listHTML = (title, field, items) => items.length ? `
    <h2 class="settings-group-title">${title}</h2>
    <div class="settings-card"><div class="custom-item-list">${items.map(i => customItemRowHTML(field, i)).join('')}</div></div>
  ` : '';
  return listHTML('Symptome', 'symptoms', symptoms) + listHTML('Stimmungen', 'moods', moods);
}

function stylePageHTML(){
  return choiceListHTML(UI_STYLES, isSoftStyle() ? 'soft' : 'classic', 'data-ui-style');
}

/** Name der Akzentfarbe im weichen Design, für die Übersicht. */
function softAccentName(){
  const known = SOFT_ACCENTS.find(c => sameColor(c.hex, softAccent()));
  return known ? known.name.replace(' (Standard)', '') : 'Eigene';
}

/** Farbwahl im weichen Design: Palette, Favoriten und freier Farbwähler. */
function softColorPageHTML(){
  const current = softAccent();
  const favorites = favoriteColors();
  const known = [...SOFT_ACCENTS.map(c => c.hex), ...favorites];
  // Eine eigene Farbe ohne Stern bekommt ebenfalls ein Feld, sonst wäre keins markiert.
  const own = known.some(hex => sameColor(hex, current)) ? [] : [{ name: `Eigene Farbe ${current.toUpperCase()}`, hex: current }];
  const swatch = (c, isFavorite) => {
    const on = sameColor(c.hex, current);
    return `<button type="button" class="accent-swatch" role="radio" aria-checked="${on}" aria-label="${c.name}" data-accent="${c.hex}"${isFavorite ? ' data-favorite' : ''}
      style="background:${softDisplayColor(c.hex, resolvedColorScheme())}">${on ? APP_DATA.ICONS.CHECK : ''}</button>`;
  };
  return `
    <div class="settings-card">
      <div class="accent-grid" role="radiogroup" aria-label="Akzentfarbe">
        ${SOFT_ACCENTS.map(c => swatch(c, false)).join('')}
        ${favorites.map(hex => swatch({ name: `Favorit ${hex.toUpperCase()}`, hex }, true)).join('')}
        ${own.map(c => swatch(c, false)).join('')}
      </div>
      <button type="button" class="settings-action-btn settings-action-btn--secondary" id="accentCustomBtn"><i class="color-wheel" aria-hidden="true"></i>Eigene Farbe wählen</button>
      ${favorites.length ? '<p class="settings-text">Favoriten entfernst du mit langem Drücken.</p>' : ''}
    </div>
  `;
}

function openAccentPicker(){
  openColorPicker({
    hex: softAccent(),
    isFavorite: hex => favoriteColors().some(c => sameColor(c, hex)),
    onFavorite: toggleFavoriteColor,
    onPreview: previewSoftAccent,
    onClose: hex => {
      if (hex) setSoftAccent(hex); else previewSoftAccent(softAccent());
      // Beim Schließen über die Zurück-Taste ist schon eine andere Seite dran.
      if (document.getElementById('accentCustomBtn')) renderSettingsView();
    }
  });
}

function confirmFavoriteRemoval(hex){
  showToast('Favorit entfernen?', {
    label: 'Entfernen',
    onConfirm: () => {
      toggleFavoriteColor(hex);
      if (sameColor(hex, softAccent())) setSoftAccent(SOFT_ACCENT_DEFAULT);
      if (document.getElementById('accentCustomBtn')) renderSettingsView();
    }
  });
}

function colorPageHTML(){
  if (isSoftStyle()) return softColorPageHTML();
  const currentPreset = State.settings.themePreset || APP_DATA.DEFAULT_THEME_PRESET_ID;
  return `
    <div class="settings-card">
      <div class="theme-preset-list" id="themePresetList">
        ${APP_DATA.THEME_PRESETS.map(p => themePresetRowHTML(p, currentPreset)).join('')}
        ${customThemeRowHTML(currentPreset)}
      </div>
    </div>
  `;
}

function schemePageHTML(){
  return choiceListHTML(COLOR_SCHEMES, State.settings.colorScheme || 'system', 'data-scheme');
}

/** Karten der Auswertung ein- und ausblenden, gruppiert nach
    APP_DATA.VISIBILITY_GROUPS. Der Zustand kommt aus isItemHidden() (02-state-
    theme.js), derselben Quelle, die auch beim Rendern entscheidet. */
function visibilityPageHTML(){
  return `
    <p class="settings-intro">Hier blendest du Karten ein und aus. In der Auswertung geht das Ausblenden auch mit langem Drücken auf eine Karte.</p>
    ${APP_DATA.VISIBILITY_GROUPS.map(group => ({
      ...group,
      // Mit „Heute“ steht die nächste Periode dort und nicht in der Auswertung.
      items: group.items.filter(i => i.id !== 'stat-nextPeriod' || !isNewViewOn('newHome'))
    })).map(group => `
      <h2 class="settings-group-title">${group.label}</h2>
      <div class="settings-card settings-list">
        ${group.items.map(i => switchRowHTML(i.label, 'data-vis-id', i.id, !isItemHidden(i.id))).join('')}
      </div>
    `).join('')}
  `;
}

function backupPageHTML(){
  return `
    <div class="settings-card">
      <p class="settings-text">Speichert alle Einträge und Einstellungen als Datei. Damit kannst du sie später oder auf einem anderen Gerät wieder einspielen.</p>
      <button type="button" class="settings-action-btn" id="exportBtn">Sicherung speichern</button>
    </div>
  `;
}

function restorePageHTML(){
  return `
    <div class="settings-card">
      <p class="settings-text">Wähle eine Sicherung, die du vorher gespeichert hast. Sie ersetzt alles, was jetzt in der App steht.</p>
      <label class="settings-action-btn">
        Sicherung auswählen
        <input type="file" accept="application/json,.json" id="importBackupInput" class="visually-hidden-input">
      </label>
      <p class="import-error" id="settingsError" role="alert"></p>
      <p class="settings-text" id="settingsStatus" role="status"></p>
    </div>
  `;
}

function reportPageHTML(){
  const { fromISO, toISO } = defaultReportRange();
  return `
    <div class="settings-card">
      <p class="settings-text">Diagramme und Kennzahlen für einen Zeitraum deiner Wahl. Im Druckfenster kannst du den Bericht als PDF speichern.</p>
      <div class="settings-date-row">
        <label class="settings-date-field">
          <span class="settings-label">Von</span>
          <input type="date" id="reportFromInput" value="${fromISO}">
        </label>
        <label class="settings-date-field">
          <span class="settings-label">Bis</span>
          <input type="date" id="reportToInput" value="${toISO}">
        </label>
      </div>
      <button type="button" class="settings-action-btn" id="reportGenerateBtn">Bericht erstellen</button>
      <p class="import-error" id="reportError" role="alert"></p>
    </div>
  `;
}

const SETTINGS_PAGES = {
  visibility: { title: 'Auswertung anpassen', html: visibilityPageHTML },
  style: { title: 'Stil', html: stylePageHTML },
  color: { title: 'Farbe', html: colorPageHTML },
  scheme: { title: 'Hell oder dunkel', html: schemePageHTML },
  entry: { title: 'Umfang', html: entryPageHTML },
  custom: { title: 'Eigene Symptome und Stimmungen', html: customPageHTML },
  backup: { title: 'Sicherung speichern', html: backupPageHTML },
  restore: { title: 'Sicherung einspielen', html: restorePageHTML },
  report: { title: 'Bericht als PDF', html: reportPageHTML }
};

/* ---------- Übersicht ---------- */

/** Der Umfang gilt nur für das bisherige Eintragen. */
function syncEntryRow(){
  const row = /** @type {HTMLElement|null} */ (document.querySelector('[data-settings-page="entry"]'));
  if (row) row.hidden = isNewViewOn('newEntry');
}

/** Zeile, die weiterführt, mit dem aktuellen Wert rechts. */
function linkRowHTML(label, attr, value = ''){
  return `
    <button type="button" class="settings-row" ${attr}>
      <span class="settings-row-text">${label}</span>
      ${value ? `<span class="settings-row-value">${value}</span>` : ''}
      <span class="settings-row-chevron" aria-hidden="true">›</span>
    </button>
  `;
}

function pageRowHTML(pageId, value = ''){
  return linkRowHTML(SETTINGS_PAGES[pageId].title, `data-settings-page="${pageId}"`, value);
}

function groupHTML(title, rowsHTML){
  return `
    <h2 class="settings-group-title">${title}</h2>
    <div class="settings-card settings-list">${rowsHTML}</div>
  `;
}

function overviewHTML(){
  const { settings } = State;
  const detail = DETAIL_LEVELS.find(d => d.id === settings.detailLevel) || DETAIL_LEVELS[0];
  const scheme = COLOR_SCHEMES.find(c => c.id === settings.colorScheme) || COLOR_SCHEMES[2];
  const preset = APP_DATA.THEME_PRESETS.find(p => p.id === settings.themePreset);
  // Nur Ansichten zeigen, die schon eingebaut sind (ready).
  const newViews = APP_DATA.NEW_VIEWS.filter(v => v.ready);

  return `
    ${groupHTML('Ansichten',
      newViews.map(v => switchRowHTML(v.label, 'data-new-view', v.id, isNewViewOn(/** @type {'newHome'|'newEntry'} */ (v.id)))).join('') +
      pageRowHTML('visibility'))}
    ${groupHTML('Aussehen',
      pageRowHTML('style', isSoftStyle() ? 'Weich' : 'Klassisch') +
      pageRowHTML('color', isSoftStyle() ? softAccentName() : settings.themePreset === 'custom' ? 'Eigene' : (preset ? preset.name : '')) +
      pageRowHTML('scheme', scheme.label))}
    ${groupHTML('Eintragen',
      pageRowHTML('entry', detail.label) +
      pageRowHTML('custom'))}
    ${groupHTML('Daten',
      pageRowHTML('backup') +
      pageRowHTML('restore') +
      linkRowHTML('Aus Drip übernehmen', 'id="dripImportRow"') +
      pageRowHTML('report'))}
  `;
}

export function downloadJSON(data, filename){
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function handleExportClick(){
  downloadJSON(exportAllData(), `ciclo-backup-${formatISODate(State.today)}.json`);
}

function handleBackupFileSelected(event){
  const file = event.target.files && event.target.files[0];
  if (!file) return;
  const errorEl = document.getElementById('settingsError');
  if (errorEl) errorEl.textContent = '';

  const reader = new FileReader();
  reader.onload = () => {
    try {
      importAllData(JSON.parse(String(reader.result)));
      State.periods = loadPeriods();
      State.dayLogs = new Map(loadDayLogs().map(e => [e.date, e]));
      State.customItems = loadCustomItems();
      State.settings = { ...State.settings, ...loadSettings() };
      if (!Array.isArray(State.settings.hiddenItems)) State.settings.hiddenItems = [];
      if (!State.settings.themePreset) State.settings.themePreset = APP_DATA.DEFAULT_THEME_PRESET_ID;
      if (!State.settings.detailLevel) State.settings.detailLevel = 'quick';
      // Ältere Backups kennen neuere Einstellungen nicht: den zusammengeführten
      // Stand sichern, damit er auch nach dem nächsten Start gilt.
      saveSettings(State.settings);
      applyColorScheme(State.settings.colorScheme || 'system');
      renderSettingsView();
      const statusEl = document.getElementById('settingsStatus');
      if (statusEl) statusEl.textContent = `Sicherung eingespielt: ${State.periods.length} ${State.periods.length === 1 ? 'Periode' : 'Perioden'}.`;
    } catch (err){
      if (errorEl) errorEl.textContent = err.message || 'Die Sicherung konnte nicht gelesen werden.';
    }
  };
  reader.onerror = () => {
    if (errorEl) errorEl.textContent = 'Die Sicherung konnte nicht gelesen werden.';
  };
  reader.readAsText(file, 'UTF-8');
}

function handleSchemeSelect(scheme){
  applyColorScheme(scheme);
  saveSettings({ ...loadSettings(), colorScheme: scheme });
  renderSettingsView();
}

function handleThemePresetSelect(presetId){
  applyThemePreset(presetId);
  renderSettingsView();
}

function handleDetailLevelSelect(level){
  State.settings.detailLevel = level;
  saveSettings(State.settings);
  renderSettingsView();
}

/** Baut den druckfertigen Berichts-Inhalt für den gewählten Zeitraum. Zyklus-
    längen werden aus dem VOLLSTÄNDIGEN Datensatz berechnet (computeChartData
    über alle Perioden) und erst danach auf den Zeitraum gefiltert, damit ein
    Zyklus am Rand des Zeitraums nicht durch fehlende Nachbar-Perioden verfälscht
    wird — nur die Anzeige ist eingegrenzt, die Werte bleiben korrekt. */
function buildReportHTML(fromISO, toISO){
  const { periodLengths, cycleLengths } = computeChartData(State.periods);
  const inRange = e => e.start >= fromISO && e.start <= toISO;
  const rangePeriodLengths = periodLengths.filter(inRange);
  const rangeCycleLengths = cycleLengths.filter(inRange);
  const rangeDayLogs = Array.from(State.dayLogs.values()).filter(e => e.date >= fromISO && e.date <= toISO);
  const rangePeriods = [...State.periods]
    .filter(p => p.start >= fromISO && p.start <= toISO)
    .sort((a, b) => a.start.localeCompare(b.start));

  const avgPeriod = rangePeriodLengths.length ? average(rangePeriodLengths.map(p => p.length)) : null;
  const avgCycle = rangeCycleLengths.length ? average(rangeCycleLengths.map(c => c.length)) : null;

  const periodChart = rangePeriodLengths.length
    ? barChartSVG(rangePeriodLengths.map(p => ({ label: fmtDateShort(parseISODate(p.start)), value: p.length })), '--color-period-text', avgPeriod)
    : '<p>Keine Perioden im gewählten Zeitraum.</p>';

  const cycleChart = rangeCycleLengths.length
    ? barChartSVG(rangeCycleLengths.map(c => ({ label: fmtDateShort(parseISODate(c.start)), value: c.length })), '--color-accent', avgCycle)
    : '<p>Braucht mindestens zwei Periodenstarts im Zeitraum.</p>';

  const rangePainStats = computePainStats(State.periods, rangeDayLogs);
  let painSection = '';
  if (rangePainStats.totalCount){
    const painPhaseStats = computePhaseOccurrenceStats(State.periods, rangePainStats.entries.map(e => e.iso));
    const painPhaseEntries = Object.entries(painPhaseStats.counts).map(([label, value]) => ({ label, value }));
    const timeEntries = APP_DATA.PAIN_TIME_OF_DAY.map(t => ({ label: t.label, value: rangePainStats.byTimeOfDay[t.id] || 0 }));
    painSection = `
      <h2>Schmerzen</h2>
      <ul class="report-summary-list">
        <li>${rangePainStats.totalCount} Schmerz-Eintrag${rangePainStats.totalCount === 1 ? '' : 'e'} im Zeitraum</li>
        ${rangePainStats.avgIntensity !== null ? `<li>Ø Intensität: ${fmtDaysAvg(rangePainStats.avgIntensity)}/10</li>` : ''}
      </ul>
      <h2>Schmerzen nach Zyklusphase</h2>
      ${categoryBarChartSVG(painPhaseEntries, '--color-pain')}
      <h2>Schmerzen nach Tageszeit</h2>
      ${categoryBarChartSVG(timeEntries, '--color-pain')}
    `;
  }

  // Tagesverlauf im Bericht: dieselbe Heatmap/Verteilung wie im Chart-Tab
  // (computeTimeOfDayMatrix(), 03-utils.js), aber nur ueber die Tage im
  // gewaehlten Zeitraum.
  let timeOfDaySection = '';
  const rangeTodMatrix = computeTimeOfDayMatrix(rangeDayLogs, symptomCatalog(), moodCatalog());
  if (rangeTodMatrix.totalEntries){
    const peakHour = rangeTodMatrix.hourTotals.indexOf(Math.max(...rangeTodMatrix.hourTotals));
    timeOfDaySection = `
      <h2>Tagesverlauf</h2>
      <p class="report-meta">${rangeTodMatrix.totalEntries} Eintr\u00e4ge mit Uhrzeit · Schwerpunkt gegen ${fmtHour(peakHour)}</p>
      ${hourlyAreaSVG(rangeTodMatrix.hourTotals)}
      <h2>Was tritt wann auf?</h2>
      ${timeOfDayHeatmapSVG(rangeTodMatrix)}
    `;
  }

  let symptomMoodSection = '';
  const symptomCounts = topItemsFromCounts(computeItemFrequency(rangeDayLogs, 'symptoms'), symptomCatalog(), 8);
  const moodCounts = topItemsFromCounts(computeItemFrequency(rangeDayLogs, 'moods'), moodCatalog(), 8);
  if (symptomCounts.length || moodCounts.length){
    symptomMoodSection = `
      <h2>Symptome &amp; Stimmung</h2>
      <ul class="report-summary-list">
        ${symptomCounts.map(s => `<li>${s.label}: ${s.count}x</li>`).join('')}
        ${moodCounts.map(m => `<li>${m.label}: ${m.count}x</li>`).join('')}
      </ul>
    `;
  }

  const tableRows = rangePeriods.map(p => `
    <tr>
      <td>${fmtDateReadable(parseISODate(p.start))}</td>
      <td>${fmtDateReadable(parseISODate(p.end))}</td>
      <td>${daysBetween(parseISODate(p.start), parseISODate(p.end)) + 1} Tage</td>
    </tr>
  `).join('');

  return `
    <h1>Perioden-Bericht</h1>
    <p class="report-meta">Zeitraum: ${fmtDateReadable(parseISODate(fromISO))} – ${fmtDateReadable(parseISODate(toISO))} · erstellt am ${fmtDateReadable(State.today)}</p>

    <h2>Zusammenfassung</h2>
    <ul class="report-summary-list">
      <li>${rangePeriods.length} erfasste Periode${rangePeriods.length === 1 ? '' : 'n'} im Zeitraum</li>
      <li>Ø Periodendauer: ${avgPeriod !== null ? fmtDaysAvg(avgPeriod) + ' Tage' : 'keine Daten'}</li>
      <li>Ø Zykluslänge: ${avgCycle !== null ? fmtDaysAvg(avgCycle) + ' Tage' : 'keine Daten'}</li>
      ${rangePainStats.totalCount ? `<li>Schmerz-Einträge im Zeitraum: ${rangePainStats.totalCount}</li>` : ''}
    </ul>

    <h2>Periodendauer</h2>
    ${periodChart}

    <h2>Zykluslänge</h2>
    ${cycleChart}

    ${painSection}

    ${timeOfDaySection}

    ${symptomMoodSection}

    <h2>Erfasste Perioden im Zeitraum</h2>
    ${rangePeriods.length ? `
      <table class="report-table">
        <thead><tr><th>Start</th><th>Ende</th><th>Dauer</th></tr></thead>
        <tbody>${tableRows}</tbody>
      </table>
    ` : '<p>Keine Perioden in diesem Zeitraum erfasst.</p>'}
  `;
}

function handleGenerateReport(){
  const fromInput = document.getElementById('reportFromInput');
  const toInput = document.getElementById('reportToInput');
  const errorEl = document.getElementById('reportError');
  if (errorEl) errorEl.textContent = '';

  const fromISO = fromInput.value;
  const toISO = toInput.value;
  if (!fromISO || !toISO){
    if (errorEl) errorEl.textContent = 'Bitte Start- und Enddatum wählen.';
    return;
  }
  if (fromISO > toISO){
    if (errorEl) errorEl.textContent = '"Von" muss vor "Bis" liegen.';
    return;
  }

  let printRoot = document.getElementById('printReportRoot');
  if (!printRoot){
    printRoot = document.createElement('div');
    printRoot.id = 'printReportRoot';
    document.body.appendChild(printRoot);
  }
  printRoot.innerHTML = buildReportHTML(fromISO, toISO);

  // document.title steuert den Dateinamens-Vorschlag im "Als PDF speichern"-Dialog
  // der Browser — so landet der gewählte Zeitraum direkt im Dateinamen, nicht nur
  // im Dokument selbst. Nach dem Dialog (ob gespeichert oder abgebrochen) wird der
  // ursprüngliche Titel wiederhergestellt.
  const originalTitle = document.title;
  document.title = `Perioden-Bericht_${fromISO}_bis_${toISO}`;

  window.print();

  window.addEventListener('afterprint', function restoreTitle(){
    document.title = originalTitle;
    window.removeEventListener('afterprint', restoreTitle);
  });
}

/** Verdrahtet die gerade gezeigte Seite. Jede Seite enthält nur einen Teil der
    Elemente, deshalb läuft alles über querySelectorAll bzw. onClick(). */
function wireSettingsView(){
  syncEntryRow();
  const onClick = (id, handler) => {
    const el = document.getElementById(id);
    if (el) el.onclick = handler;
  };
  document.querySelectorAll('[data-settings-page]').forEach(btn => {
    btn.onclick = () => openSettingsPage(btn.dataset.settingsPage);
  });
  document.querySelectorAll('.settings-row[data-scheme]').forEach(btn => {
    btn.onclick = () => handleSchemeSelect(btn.dataset.scheme);
  });
  document.querySelectorAll('.settings-row[data-ui-style]').forEach(btn => {
    btn.onclick = () => { setUiStyle(btn.dataset.uiStyle); renderSettingsView(); };
  });
  document.querySelectorAll('.accent-swatch').forEach(btn => {
    btn.onclick = () => { setSoftAccent(btn.dataset.accent); renderSettingsView(); };
    if ('favorite' in btn.dataset) attachLongPress(btn, () => confirmFavoriteRemoval(btn.dataset.accent));
  });
  onClick('accentCustomBtn', openAccentPicker);
  document.querySelectorAll('.settings-row[data-detail-level]').forEach(btn => {
    btn.onclick = () => handleDetailLevelSelect(btn.dataset.detailLevel);
  });
  document.querySelectorAll('#themePresetList .theme-preset-row[data-theme-preset]').forEach(btn => {
    btn.onclick = () => handleThemePresetSelect(btn.dataset.themePreset);
  });
  onClick('customThemeToggleBtn', () => { showCustomPalette = !showCustomPalette; renderSettingsView(); });
  document.querySelectorAll('.custom-palette-swatch').forEach(btn => {
    btn.onclick = () => {
      State.settings.customThemeColor = btn.dataset.color;
      showCustomPalette = false;
      handleThemePresetSelect('custom');
    };
  });
  document.querySelectorAll('.switch-input[data-new-view]').forEach(input => {
    input.onchange = () => {
      setNewView(input.dataset.newView, input.checked);
      syncEntryRow();
      const view = APP_DATA.NEW_VIEWS.find(v => v.id === input.dataset.newView);
      if (input.checked && view) showToast(view.hint);
    };
  });
  document.querySelectorAll('.switch-input[data-vis-id]').forEach(input => {
    input.onchange = () => {
      if (input.checked) showItem(input.dataset.visId); else hideItem(input.dataset.visId);
    };
  });
  onClick('exportBtn', handleExportClick);
  onClick('dripImportRow', () => goImport());
  onClick('reportGenerateBtn', handleGenerateReport);
  const backupInput = document.getElementById('importBackupInput');
  if (backupInput) backupInput.onchange = handleBackupFileSelected;

  // "Eigene Kategorien": Umbenennen öffnet die Inline-Bearbeitung (kein
  // Storage-Zugriff nötig, nur ein Re-Render mit editingCustomItem gesetzt),
  // Speichern/Abbrechen/Löschen greifen auf die Storage-Funktionen aus
  // 01-storage.js zu und aktualisieren State.customItems danach direkt aus
  // deren Rückgabewert (kein erneutes loadCustomItems() nötig).
  document.querySelectorAll('.custom-item-rename-btn').forEach(btn => {
    btn.onclick = () => {
      editingCustomItem = { field: btn.dataset.field, id: btn.dataset.id };
      renderSettingsView();
    };
  });
  onClick('customItemCancelBtn', () => { editingCustomItem = null; renderSettingsView(); });
  document.querySelectorAll('.custom-item-save-btn').forEach(btn => {
    btn.onclick = () => {
      const input = document.getElementById('customItemEditInput');
      const newLabel = input.value.trim();
      if (!newLabel) return;
      State.customItems = renameCustomItem(btn.dataset.field, btn.dataset.id, newLabel);
      editingCustomItem = null;
      renderSettingsView();
    };
  });
  document.querySelectorAll('.custom-item-delete-btn').forEach(btn => {
    btn.onclick = () => {
      const field = btn.dataset.field;
      const id = btn.dataset.id;
      const item = State.customItems[field].find(i => i.id === id);
      const label = item ? item.label : 'diese Kategorie';
      if (!confirm(`"${label}" wirklich löschen? Sie wird auch aus bereits erfassten Tagen entfernt.`)) return;
      const result = deleteCustomItem(field, id);
      State.customItems = result.customItems;
      State.dayLogs = new Map(result.dayLogs.map(e => [e.date, e]));
      renderSettingsView();
    };
  });
}

/** Zeigt die Übersicht oder die Unterseite aus history.state.page. */
export function renderSettingsView(){
  const app = document.getElementById('app');
  const pageId = history.state && history.state.view === 'settings' ? history.state.page : undefined;
  const page = SETTINGS_PAGES[pageId];
  // Wird dieselbe Seite nach einer Auswahl neu gezeichnet, soll sie nicht nach
  // oben springen.
  const previous = app.querySelector('.settings-scroll');
  const scrollTop = previous && previous.dataset.page === (pageId || '') ? previous.scrollTop : 0;

  app.innerHTML = `
    <header class="app-header back-header">
      <button type="button" class="back-btn" id="settingsBackBtn" aria-label="Zurück">←</button>
      <span class="app-title">${page ? page.title : 'Einstellungen'}</span>
      <span class="header-spacer"></span>
    </header>
    <div class="settings-scroll" data-page="${pageId || ''}">
      ${page ? page.html() : overviewHTML()}
    </div>
  `;
  app.querySelector('.settings-scroll').scrollTop = scrollTop;
  document.getElementById('settingsBackBtn').onclick = () => history.back();
  wireSettingsView();
}

function openSettingsPage(pageId){
  editingCustomItem = null;
  showCustomPalette = false;
  history.pushState({ view: 'settings', page: pageId }, '', '');
  renderSettingsView();
}

export function goSettings(push){ if (push !== false) pushView('settings'); renderSettingsView(); }
