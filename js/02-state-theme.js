import { saveSettings, saveThemeOverrides } from './01-storage.js';
import { generateEarthyTheme } from './03-utils.js';
import { SOFT_ACCENT_DEFAULT, SOFT_BG, isHexColor, sameColor, softAccentTones } from './18-weiche-farben.js';
import { APP_DATA } from './data/app-data.js';

/**
 * @typedef {import('./types.js').Period} Period
 * @typedef {import('./types.js').DayLog} DayLog
 * @typedef {import('./types.js').CustomItems} CustomItems
 * @typedef {import('./types.js').AppSettings} AppSettings
 */

/**
 * 02-state-theme.js
 * -----------------------------------------------------------------------
 * Einzige Quelle für globalen State. Tiefere Module (05, 06, ...) lesen
 * und schreiben ausschließlich über das State-Objekt, legen aber NIE neue
 * globale Variablen an.
 * -----------------------------------------------------------------------
 */

/**
 * @type {{
 *   periods: Period[],
 *   currentView: 'calendar'|'stats',
 *   calendar: { earliestLoaded: {year: number, month: number}|null, latestLoaded: {year: number, month: number}|null, selection: {start: string|null}, selectedDay: string|null },
 *   today: Date,
 *   settings: AppSettings,
 *   dayLogs: Map<string, DayLog>,
 *   customItems: CustomItems
 * }}
 */
export const State = {
  // Geladene Perioden-Einträge: [{ id, start: 'YYYY-MM-DD', end: 'YYYY-MM-DD' }]
  periods: [],

  // Aktive Tab-View: 'calendar' | 'stats'
  currentView: 'calendar',

  // Kalender-Laufzeitstatus
  calendar: {
    earliestLoaded: null,        // { year, month } ältester geladener Monat
    latestLoaded: null,          // { year, month } neuester geladener Monat
    selection: { start: null },  // laufende Klick-Auswahl (ISO-Datum) für Perioden-Eingabe
    selectedDay: null            // angetippter Tag im neuen Kalender (17-kalender-neu.js)
  },

  today: new Date(),

  // Nutzer-Einstellungen (09-settings.js). colorScheme: 'light' | 'dark' | 'system'.
  // themePreset: id aus APP_DATA.THEME_PRESETS ('sand' | 'wald' | 'ton' | 'stein').
  // detailLevel: 'quick' | 'detailed' — steuert, ob ein per langem Druck markierter
  // Schmerztag nur pauschal (quick) oder mit Kategorien aus APP_DATA.PAIN_CATEGORIES
  // (detailed) erfasst wird, siehe openDayDetailSheet() in 04-calendar.js.
  // hiddenItems: Array von IDs aus APP_DATA.VISIBILITY_GROUPS, die per langem Druck
  // ausgeblendet wurden (siehe hideItem()/showItem() unten).
  // newHome/newEntry/newCalendar: Schalter für die neuen Ansichten, siehe
  // isNewViewOn()/setNewView() unten.
  // uiStyle: 'classic' | 'soft' (weiches Design, css/weich.css), siehe setUiStyle().
  // softAccent/favoriteColors: Akzentfarbe des weichen Designs und eigene Favoriten.
  // Wird in initApp() (10-app-init.js) mit dem gespeicherten Wert aus loadSettings()
  // überschrieben; die Defaults hier gelten nur für Erstinstallationen.
  settings: { colorScheme: 'system', themePreset: 'wald', detailLevel: 'quick', hiddenItems: [], newHome: false, newEntry: false, newCalendar: false, uiStyle: 'classic', softAccent: SOFT_ACCENT_DEFAULT, favoriteColors: [] },

  // Map von ISO-Datum -> Tages-Log ({ date, pain: [...], symptoms: [...], moods: [...] }),
  // befüllt in initApp() aus loadDayLogs() (01-storage.js). pain ist ein Array,
  // da ein Tag mehrere Schmerz-Einträge (je mit Kategorie/Intensität/Tageszeit)
  // haben kann; im "Schnell"-Detailgrad enthält es höchstens einen generischen
  // Eintrag ohne Kategorie/Intensität. symptoms/moods sind Arrays von IDs aus
  // APP_DATA.SYMPTOM_CATEGORIES/MOOD_CATEGORIES bzw. State.customItems — beide
  // nur im Detailgrad "Detailliert" befüllbar (siehe openDayDetailSheet() in
  // 04-calendar.js).
  dayLogs: new Map(),

  // Nutzerdefinierte, zusätzliche Symptom-/Stimmungs-Chips (siehe
  // addCustomSymptom()/addCustomMood() in 01-storage.js), ergänzen die festen
  // Listen aus APP_DATA. Befüllt in initApp() aus loadCustomItems().
  customItems: { symptoms: [], moods: [] }
};

/** Volle Symptom-/Stimmungs-Liste (feste Katalog-Einträge + eigene, per
    "+ Eigenes" ergänzte Chips) — einzige Quelle für Sheet-Anzeige UND
    Label-Auflösung in den Statistiken (08-stats-progress.js). */
export function symptomCatalog(){
  return APP_DATA.SYMPTOM_CATEGORIES.concat(State.customItems.symptoms || []);
}
export function moodCatalog(){
  /** @type {import('./types.js').CustomCatalogItem[]} */
  const builtIn = APP_DATA.MOOD_CATEGORIES;
  return builtIn.concat(State.customItems.moods || []);
}

/**
 * Setzt Hell/Dunkel über ein data-Attribut auf <html> — die dunklen Varianten der
 * Farb-Variablen liegen als :root[data-theme="dark"]-Block in css/styles.css.
 * Bei 'system' wird die Betriebssystem-Einstellung per prefers-color-scheme gelesen.
 * Da jedes Farbthema (APP_DATA.THEME_PRESETS) einen eigenen Hell- UND Dunkel-
 * Variablensatz mitbringt, wird nach dem Umschalten direkt der zum aktiven
 * Thema passende Satz erneut angewendet (reapplyThemePresetVars()) — sonst
 * würde applyThemeVars() als Inline-Style weiterhin die Werte des vorherigen
 * Modus überschreiben.
 */
export function applyColorScheme(mode){
  const resolved = mode === 'system'
    ? (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
    : mode;
  document.documentElement.dataset.theme = resolved;
  State.settings.colorScheme = mode;
  reapplyThemePresetVars();
}

/**
 * Wendet ein Objekt aus CSS-Custom-Properties als Inline-Styles auf :root an.
 * Wird sowohl von reapplyThemePresetVars() (Farbthema-Wechsel) als auch beim
 * Wiederherstellen eines Backups genutzt.
 */
function applyThemeVars(overrides) {
  if (!overrides || typeof overrides !== 'object') return;
  const root = document.documentElement;
  Object.keys(overrides).forEach(key => {
    if (key.startsWith('--')) {
      root.style.setProperty(key, overrides[key]);
    }
  });
}

/** Liefert das aktuell aufgelöste Hell/Dunkel ('light'|'dark'), unabhängig davon,
    ob State.settings.colorScheme auf 'system' steht oder fest gesetzt ist. */
export function resolvedColorScheme(){
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

/** Wendet den Variablensatz (light/dark) des aktuell in State.settings.themePreset
    gewählten Farbthemas an und sichert ihn zusätzlich als rohes Overrides-Objekt
    (loadThemeOverrides()/saveThemeOverrides(), 01-storage.js) — u.a. damit ein
    Vollbackup (exportAllData()) den aktuellen Anzeigezustand mitsichert.
    Aktualisiert zusätzlich das <meta name="theme-color">-Tag: das steuert bei
    einer installierten PWA auf Android die Farbe der System-Statusleiste. Ohne
    diesen Schritt bliebe die Statusleiste unabhängig vom gewählten Farbthema
    fest auf der Farbe aus index.html (Wald, das Default-Thema) stehen. */
function reapplyThemePresetVars(){
  document.documentElement.dataset.style = isSoftStyle() ? 'soft' : 'classic';
  if (isSoftStyle()){
    // Die --color-*-Variablen kommen dann aus css/weich.css; Inline-Werte des
    // Farbthemas würden sie überdecken.
    Object.keys(APP_DATA.THEME_PRESETS[0].light).forEach(key => document.documentElement.style.removeProperty(key));
    previewSoftAccent(softAccent());
    setStatusBarColor(SOFT_BG[resolvedColorScheme()]);
    return;
  }
  setSoftTones(null);
  const presetId = State.settings.themePreset || APP_DATA.DEFAULT_THEME_PRESET_ID;
  let vars;
  if (presetId === 'custom' && State.settings.customThemeColor){
    // "Eigene Farbe": kein fester Eintrag in APP_DATA.THEME_PRESETS, sondern
    // live aus der gespeicherten Basisfarbe abgeleitet (generateEarthyTheme(),
    // 03-utils.js) — so bleibt der Vorrat an "fest hinterlegten" Themen klein
    // und trotzdem lässt sich aus der ganzen Palette wählen.
    const generated = generateEarthyTheme(State.settings.customThemeColor);
    vars = resolvedColorScheme() === 'dark' ? generated.dark : generated.light;
  } else {
    const preset = APP_DATA.THEME_PRESETS.find(p => p.id === presetId)
      || APP_DATA.THEME_PRESETS.find(p => p.id === APP_DATA.DEFAULT_THEME_PRESET_ID);
    vars = resolvedColorScheme() === 'dark' ? preset.dark : preset.light;
  }
  applyThemeVars(vars);
  saveThemeOverrides(vars);

  setStatusBarColor(vars['--color-header-bg']);
}

function setStatusBarColor(color){
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta && color) meta.setAttribute('content', color);
}

/* ---------- Weiches Design (css/weich.css) ---------- */

/** Nur ein ausdrückliches 'soft' zählt, alles andere heißt "wie bisher". */
export function isSoftStyle(){
  return State.settings.uiStyle === 'soft';
}

/** @param {'classic'|'soft'} style */
export function setUiStyle(style){
  State.settings.uiStyle = style;
  saveSettings(State.settings);
  reapplyThemePresetVars();
}

/** Akzentfarbe des weichen Designs. Unabhängig vom Farbthema des klassischen,
    damit beim Umschalten jede Wahl erhalten bleibt. Geprüft, weil der Wert aus
    einer Sicherungsdatei stammen kann. */
export function softAccent(){
  const { softAccent: hex } = State.settings;
  return isHexColor(hex) ? hex : SOFT_ACCENT_DEFAULT;
}

export function setSoftAccent(hex){
  State.settings.softAccent = hex;
  saveSettings(State.settings);
  reapplyThemePresetVars();
}

/** Zeigt eine Farbe an, ohne sie zu speichern (Farbwähler). */
export function previewSoftAccent(hex){
  // Orange ist in css/weich.css von Hand abgestimmt, dafür nichts berechnen.
  setSoftTones(sameColor(hex, SOFT_ACCENT_DEFAULT) ? null : softAccentTones(hex, resolvedColorScheme()));
}

function setSoftTones(tones){
  const root = document.documentElement.style;
  Object.keys(tones || softAccentTones(SOFT_ACCENT_DEFAULT, 'light')).forEach(name => {
    if (tones) root.setProperty(name, tones[name]); else root.removeProperty(name);
  });
}

/** @returns {string[]} */
export function favoriteColors(){
  const { favoriteColors: list } = State.settings;
  return Array.isArray(list) ? list.filter(isHexColor) : [];
}

export function toggleFavoriteColor(hex){
  const list = favoriteColors();
  State.settings.favoriteColors = list.some(c => sameColor(c, hex)) ? list.filter(c => !sameColor(c, hex)) : [...list, hex];
  saveSettings(State.settings);
}

/** Wechselt das Farbthema (Sand/Wald/Ton/Stein, siehe APP_DATA.THEME_PRESETS)
    und persistiert die Wahl in State.settings (09-settings.js). */
export function applyThemePreset(presetId){
  State.settings.themePreset = presetId;
  saveSettings(State.settings);
  reapplyThemePresetVars();
}

/** Ist eine der neuen Ansichten eingeschaltet? Einzige Abfrage-Stelle für die
    Schalter aus APP_DATA.NEW_VIEWS — nur ein ausdrückliches true zählt, alles
    andere (fehlt, altes Backup) heißt "wie bisher".
    @param {'newHome'|'newEntry'|'newCalendar'} id */
export function isNewViewOn(id){
  return State.settings[id] === true;
}

/** Schaltet eine neue Ansicht ein oder aus und speichert die Wahl.
    @param {'newHome'|'newEntry'|'newCalendar'} id
    @param {boolean} on */
export function setNewView(id, on){
  State.settings[id] = on === true;
  saveSettings(State.settings);
}

/* ---------------------------------------------------
   SICHTBARKEIT DER AUSWERTUNGS-KARTEN
   Jede Karte der Auswertung kann per langem Druck ausgeblendet
   werden (siehe attachLongPress() unten, verwendet in 08-stats-progress.js)
   und in den Einstellungen unter "Auswertung anpassen"
   wieder eingeblendet werden (09-settings.js). Die IDs kommen zentral aus
   APP_DATA.VISIBILITY_GROUPS. Persistiert als Teil von State.settings, also
   über dieselbe loadSettings()/saveSettings()-Ablage wie das Farbschema.
--------------------------------------------------- */
export function isItemHidden(id){
  return (State.settings.hiddenItems || []).includes(id);
}

export function hideItem(id){
  const hidden = new Set(State.settings.hiddenItems || []);
  hidden.add(id);
  State.settings.hiddenItems = Array.from(hidden);
  saveSettings(State.settings);
}

export function showItem(id){
  const hidden = new Set(State.settings.hiddenItems || []);
  hidden.delete(id);
  State.settings.hiddenItems = Array.from(hidden);
  saveSettings(State.settings);
}

/** Registriert Long-Press (500ms Pointer-Halten, bricht bei >10px Bewegung ab —
    gleiches Timing wie der Schmerztag-Long-Press im Kalender, 04-calendar.js,
    aber als eigenständige, wiederverwendbare Version für einzelne Elemente statt
    einen delegierten Container-Handler) auf einem einzelnen Element. Pointer
    Events statt separater Touch-/Maus-Handler, deckt beides ab. Unterdrückt den
    direkt folgenden Klick, damit kein onClick auf demselben Element danach
    zusätzlich feuert. */
export function attachLongPress(el, onLongPress, duration){
  let timer = null;
  let startX = 0, startY = 0;
  let triggered = false;

  const cancelTimer = () => { if (timer) clearTimeout(timer); timer = null; };

  el.addEventListener('pointerdown', (e) => {
    startX = e.clientX; startY = e.clientY;
    triggered = false;
    cancelTimer();
    timer = setTimeout(() => { triggered = true; onLongPress(); }, duration ?? 500);
  });
  el.addEventListener('pointermove', (e) => {
    if (!timer) return;
    if (Math.abs(e.clientX - startX) > 10 || Math.abs(e.clientY - startY) > 10) cancelTimer();
  });
  el.addEventListener('pointerup', cancelTimer);
  el.addEventListener('pointercancel', cancelTimer);
  el.addEventListener('click', (e) => {
    if (triggered){
      e.preventDefault();
      e.stopPropagation();
      triggered = false;
    }
  }, true);
}

/** Alle Sichtbarkeits-Items aus APP_DATA.VISIBILITY_GROUPS als flache Liste
    (ohne Gruppierung) — für Stellen, die nur die id->label-Auflösung brauchen,
    nicht die Gruppen-Struktur (z.B. wireVisibilityLongPress() unten). Die
    Gruppen selbst werden nur für die Anzeige in "Auswertung anpassen" (09-
    settings.js) gebraucht. */
function flatVisibilityItems(){
  return APP_DATA.VISIBILITY_GROUPS.flatMap(g => g.items);
}

/** Sucht innerhalb von `root` alle Elemente mit einem data-vis-id-Attribut und
    hängt attachLongPress() dran: beim Auslösen wird NICHT sofort ausgeblendet,
    sondern ein Bestätigungs-Toast mit "Ausblenden"-Button gezeigt (showToast()
    unten) — erst ein zusätzlicher Tap auf den Button blendet die Karte aus und
    ruft rerenderFn() auf. Ohne Bestätigung (Timeout/ignoriert) bleibt die Karte
    unverändert sichtbar, damit ein versehentlicher langer Druck nichts auslöst. */
export function wireVisibilityLongPress(root, rerenderFn){
  root.querySelectorAll('[data-vis-id]').forEach(el => {
    attachLongPress(el, () => {
      const id = el.dataset.visId;
      const item = flatVisibilityItems().find(i => i.id === id);
      const label = item ? item.label : 'Element';
      showToast(`"${label}" ausblenden?`, {
        label: 'Ausblenden',
        onConfirm: () => {
          hideItem(id);
          rerenderFn();
        }
      });
    });
  });
}

/** Kurzer, selbst verschwindender Hinweistext unten im Bildschirm. Ohne `action`
    reines Feedback (z.B. für zukünftige Meldungen), MIT `action` ein Bestätigungs-
    Toast mit Button: die eigentliche Wirkung (z.B. Ausblenden) passiert erst bei
    Tap auf den Button (action.onConfirm), nicht schon beim Long-Press selbst —
    siehe wireVisibilityLongPress() oben. Bestätigungs-Toasts bleiben länger stehen
    und sind (anders als reine Hinweis-Toasts) tap-fähig (pointer-events).
    Es gibt immer nur einen Toast, ein neuer ersetzt den vorigen. */
export function showToast(text, action){
  document.querySelectorAll('.visibility-toast').forEach(old => old.remove());
  const el = document.createElement('div');
  el.className = 'visibility-toast' + (action ? ' is-confirm' : '');

  const textEl = document.createElement('span');
  textEl.className = 'visibility-toast-text';
  textEl.textContent = text;
  el.appendChild(textEl);

  let removed = false;
  const remove = () => {
    if (removed) return;
    removed = true;
    el.remove();
  };

  if (action){
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'visibility-toast-btn';
    btn.textContent = action.label;
    btn.onclick = () => {
      action.onConfirm();
      remove();
    };
    el.appendChild(btn);
  }

  document.body.appendChild(el);
  setTimeout(remove, action ? 4700 : 2600);
}
