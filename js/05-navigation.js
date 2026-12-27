import { renderCalendarView, scrollToCurrentMonth } from './04-calendar.js';
import { renderImportView } from './06-import.js';
import { renderStatsView } from './08-stats-progress.js';
import { goSettings, renderSettingsView } from './09-settings.js';
import { goSearch, renderSearchView } from './13-search.js';
import { goToday, isTodayEnabled, renderTodayView } from './14-today.js';
import { APP_DATA } from './data/app-data.js';

/* ---------------------------------------------------
   NAVIGATION (Bottom-Nav + Android-/Browser-Zurück-Taste)
   Gleiches Grundmuster wie in der Trainings-App: history.pushState pro
   Tab-Wechsel, ein globaler popstate-Handler rendert die passende View neu,
   damit die Hardware-/Browser-Zurück-Taste zwischen den Tabs statt aus der
   App heraus navigiert.
--------------------------------------------------- */

export function pushView(view){
  history.pushState({ view }, '', '');
}
export function replaceView(view){
  history.replaceState({ view }, '', '');
}

/** Reiter der Leiste unten, in Anzeige-Reihenfolge. Einzige Stelle, an der ein
    Reiter dazukommt oder wegfällt: bottomNavHTML() und wireBottomNav() lesen
    beide nur diese Liste. `id` ist zugleich der View-Name für pushView() und
    renderViewByState(). */
function navTabs(){
  return [
    ...(isTodayEnabled() ? [{ id: 'today', label: 'Heute', icon: APP_DATA.ICONS.NAV_TODAY, go: goToday }] : []),
    { id: 'calendar', label: 'Kalender', icon: APP_DATA.ICONS.NAV_CALENDAR, go: goCalendar },
    { id: 'stats', label: 'Auswertung', icon: APP_DATA.ICONS.NAV_CHART, go: goStats }
  ];
}

export function bottomNavHTML(active){
  return `
    <nav class="bottom-nav">
      ${navTabs().map(t => `
        <button type="button" class="nav-tab${active === t.id ? ' is-active' : ''}" data-tab="${t.id}"${active === t.id ? ' aria-current="page"' : ''}>
          <span class="nav-tab-icon">${t.icon}</span>
          <span class="nav-tab-label">${t.label}</span>
        </button>
      `).join('')}
    </nav>
  `;
}

export function wireBottomNav(){
  const tabs = navTabs();
  /** @type {NodeListOf<HTMLButtonElement>} */ (document.querySelectorAll('.bottom-nav .nav-tab')).forEach(btn => {
    const tab = tabs.find(t => t.id === btn.dataset.tab);
    if (tab) btn.onclick = () => tab.go();
  });
}

/** Logo-Button oben links auf den Haupt-Tabs (Heute/Kalender/Auswertung) —
    zeigt das ausgeschnittene Bienen-Logo (icons/logo-bee.png, freigestelltes
    PNG mit transparentem Hintergrund) statt eines Text-Schriftzugs. Bleibt
    ein <button>, damit Klickverhalten/aria-label wie zuvor funktionieren
    (goCalendarHome(), siehe unten). Die zurückliegenden .app-title-Texte in
    den Zurück-Headern (06-import.js/09-settings.js: "Drip-Import"/
    "Einstellungen") sind Seitentitel, kein Marken-Logo, und bleiben Text. */
export function appLogoButtonHTML(id){
  return `<button type="button" class="app-logo-btn" id="${id}" aria-label="${APP_DATA.APP_NAME}"><img class="app-logo-img" src="icons/logo-bee.png" alt="${APP_DATA.APP_NAME}"></button>`;
}

/* Klick auf das Logo oben links: auf dem Kalender selbst nur zum
   aktuellen Monat zurueckscrollen (kein unnoetiger Re-Render/History-Eintrag),
   von der Auswertung aus normal zum Kalender wechseln (der scrollt beim Rendern
   ohnehin automatisch zum aktuellen Monat, siehe renderCalendarView()). Ist
   die Startseite „Heute“ eingeschaltet, führt das Logo stattdessen dorthin. */
export function goCalendarHome(){
  if (document.getElementById('calendarScroll')){
    scrollToCurrentMonth();
  } else if (isTodayEnabled()){
    goToday();
  } else {
    goCalendar();
  }
}

/** Rechte Seite der Kopfzeile auf Kalender/Auswertung: Lupe (Suche) und
    ⋮ (Einstellungen). */
export function headerActionsHTML(suffix){
  return `<div class="header-actions">
      <button type="button" class="header-icon-btn" id="searchBtn${suffix}" aria-label="Suchen">${APP_DATA.ICONS.SEARCH}</button>
      <button type="button" class="header-icon-btn" id="settingsBtn${suffix}" aria-label="Einstellungen">${APP_DATA.ICONS.SETTINGS}</button>
    </div>`;
}
export function wireHeaderActions(suffix){
  document.getElementById('searchBtn' + suffix).onclick = () => goSearch();
  document.getElementById('settingsBtn' + suffix).onclick = () => goSettings();
}

export function goCalendar(push){ if (push !== false) pushView('calendar'); renderCalendarView(); }
function goStats(push){ if (push !== false) pushView('stats'); renderStatsView(); }

export function renderViewByState(state){
  switch (state.view){
    // Nach dem Ausschalten kann „Heute“ noch im Verlauf stehen.
    case 'today': if (isTodayEnabled()) renderTodayView(); else renderCalendarView(); break;
    // 'chart': früherer eigener Reiter, kann nach einem Update noch im Verlauf stehen.
    case 'chart':
    case 'stats': renderStatsView(); break;
    case 'import': renderImportView(); break;
    case 'settings': renderSettingsView(); break;
    case 'search': renderSearchView(); break;
    case 'calendar':
    default: renderCalendarView();
  }
}

window.addEventListener('popstate', (event) => {
  const state = event.state || { view: 'calendar' };
  renderViewByState(state);
});
