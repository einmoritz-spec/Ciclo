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
          ${active === t.id ? '<span class="nav-well" aria-hidden="true"></span>' : ''}<span class="nav-tab-icon">${t.icon}</span>
          <span class="nav-tab-label">${t.label}</span>
        </button>
      `).join('')}
    </nav>
  `;
}

/* Die Leiste wird bei jedem Wechsel mit der Seite neu gebaut. Damit die
   Markierung trotzdem in einem Zug gleitet, merken wir uns hier den letzten
   Reiter und, solange ein Wechsel läuft, Ausgangslage und Startzeit. */
let lastTab = null;
/** @typedef {{ left: number, colors: Record<string, string>, dragged: boolean, startTime?: CSSNumberish|null }} NavMotion */
/** @type {NavMotion|null} */
let motion = null;
let ignoreClicksUntil = 0;

/** @returns {HTMLElement[]} */
const navTabEls = () => [...document.querySelectorAll('.bottom-nav .nav-tab')].map(el => /** @type {HTMLElement} */ (el));
/** @returns {HTMLElement} */
const labelOf = el => el.querySelector('.nav-tab-label');
const leftOf = el => el.getBoundingClientRect().left;

/** Die Markierung gibt es nur im weichen Design sichtbar, im klassischen ist sie display:none. */
function canAnimateNav(){
  /** @type {HTMLElement|null} */ const well = document.querySelector('.bottom-nav .nav-well');
  return !!well && !!well.animate && !!well.offsetWidth && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Hält fest, wie die Leiste gerade aussieht, und beendet, was dort noch läuft.
    @returns {NavMotion} */
function freezeNav(dragged){
  /** @type {HTMLElement} */ const well = document.querySelector('.bottom-nav .nav-well');
  const now = { left: leftOf(well), colors: Object.fromEntries(navTabEls().map(el => [el.dataset.tab, getComputedStyle(el).color])), dragged };
  document.querySelector('.bottom-nav').getAnimations({ subtree: true }).forEach(anim => anim.cancel());
  well.style.transform = '';
  navTabEls().forEach(el => { el.style.color = ''; labelOf(el).style.color = ''; });
  return now;
}

/** Bewegt Markierung und Farben vom festgehaltenen Zustand zum Reiter `target`.
    @param {HTMLElement} target @param {NavMotion} from */
function playNav(target, from){
  const els = navTabEls();
  const home = els.find(el => el.classList.contains('is-active'));
  const active = getComputedStyle(home).color;
  const idle = getComputedStyle(els.find(el => el !== home)).color;
  const homeLeft = leftOf(home);
  const run = (el, frames, duration, easing) => {
    const anim = el.animate(frames, { duration, easing, fill: target === home ? 'none' : 'forwards' });
    if (from.startTime != null) anim.startTime = from.startTime;
    return anim;
  };
  els.forEach(el => {
    const frames = [{ color: from.colors[el.dataset.tab] || idle }, { color: el === target ? active : idle }];
    if (frames[0].color !== frames[1].color) [el, labelOf(el)].forEach(part => run(part, frames, 240, 'ease-out'));
  });
  if (from.colors[target.dataset.tab] !== active) run(target.querySelector('.nav-tab-icon'),
    [{ transform: from.dragged ? 'none' : 'scale(.84)' }, { transform: 'scale(1.06)', offset: 0.6 }, { transform: 'none' }], 380, 'ease-out');
  // Nach dem Ziehen ist die Markierung schon in Bewegung, deshalb kein langsamer Anlauf.
  return run(home.querySelector('.nav-well'),
    [{ transform: `translateX(${from.left - homeLeft}px)` }, { transform: `translateX(${leftOf(target) - homeLeft}px)` }],
    from.dragged ? 340 : 440, from.dragged ? 'cubic-bezier(.2,.85,.3,1.08)' : 'cubic-bezier(.45,.05,.2,1.06)');
}

/** Wechselt den Reiter. Die Markierung läuft schon los, bevor die neue Seite
    gebaut wird, und dort mit derselben Startzeit weiter: So bleibt sie auch
    dann flüssig, wenn der Aufbau (Kalender) einen Moment dauert. */
function switchTab(tab, dragged){
  const nav = document.querySelector('.bottom-nav');
  const target = navTabEls().find(el => el.dataset.tab === tab.id);
  if (!canAnimateNav() || (target.classList.contains('is-active') && !dragged)){ tab.go(); return; }
  const from = freezeNav(dragged);
  const anim = playNav(target, from);
  if (target.classList.contains('is-active')) return;
  anim.ready.then(() => requestAnimationFrame(() => {
    if (!nav.isConnected) return;
    motion = { ...from, startTime: anim.startTime };
    tab.go();
    ignoreClicksUntil = dragged ? performance.now() + 100 : 0;
  })).catch(() => {}); // abgebrochen: schon der nächste Reiter gewählt
}

/** Nach dem Neuaufbau: setzt eine laufende Bewegung fort. Nach der Zurück-Taste
    beginnt sie hier, beim zuletzt aktiven Reiter. */
function animateNavSwitch(){
  const els = navTabEls();
  const tab = els.find(el => el.classList.contains('is-active'));
  if (!tab) return;
  const prev = els.find(el => el.dataset.tab === lastTab);
  const from = motion;
  motion = null;
  lastTab = tab.dataset.tab;
  if (!prev || prev === tab || !canAnimateNav()) return;
  playNav(tab, from || { left: leftOf(prev), colors: { [prev.dataset.tab]: getComputedStyle(tab).color }, dragged: false });
}

/** Die Markierung lässt sich mit dem Finger stufenlos über die Leiste ziehen.
    Sie folgt direkt, die Farben der Reiter blenden je nach Abstand mit. Beim
    Loslassen rastet sie beim nächsten Reiter ein, ein schneller Wisch nimmt sie
    weiter mit. Die Seite wechselt erst dann. Ohne nennenswerte Bewegung bleibt
    es ein normaler Tipp. */
function wireNavDrag(tabs){
  /** @type {HTMLElement|null} */ const nav = document.querySelector('.bottom-nav');
  /** @type {HTMLElement|null} */ const well = nav && nav.querySelector('.nav-well');
  if (!well) return;
  const els = navTabEls();
  const home = els.find(el => el.classList.contains('is-active'));
  let drag = null;

  const paint = () => {
    const { x, lefts, grab, since, slack } = drag;
    // Neben der Markierung angefasst: Sie holt den Finger weich ein, statt zu springen.
    const t = Math.min(1, (performance.now() - since) / 200);
    const wanted = x - grab - slack * (1 - t) ** 3;
    const min = lefts[0];
    const max = lefts[lefts.length - 1];
    const inside = Math.min(max, Math.max(min, wanted));
    // An den Enden gibt sie nur wenig nach, damit sie in der Pille bleibt.
    const left = inside + Math.max(-4, Math.min(4, (wanted - inside) * 0.12));
    drag.left = left;
    well.style.transform = `translateX(${left - lefts[els.indexOf(home)]}px)`;
    const step = lefts[1] - lefts[0];
    els.forEach((el, i) => {
      const near = Math.max(0, 1 - Math.abs(left - lefts[i]) / step);
      const color = `color-mix(in srgb, var(--accent-ink) ${(near * 100).toFixed(1)}%, var(--on-glass))`;
      el.style.color = color;
      labelOf(el).style.color = color;
    });
    if (t < 1) drag.frame = requestAnimationFrame(paint);
  };

  const start = () => {
    const left = leftOf(well);
    const width = well.offsetWidth;
    const onWell = drag.startX >= left && drag.startX <= left + width;
    freezeNav(true);
    const grab = onWell ? drag.startX - left : width / 2;
    Object.assign(drag, { moving: true, lefts: els.map(leftOf), grab, slack: drag.x - grab - left, since: performance.now() });
    nav.setPointerCapture(drag.id);
  };

  const finish = cancelled => {
    const { moving, lefts, left, track, frame, x } = drag;
    drag = null;
    if (!moving) return;
    cancelAnimationFrame(frame);
    // Nach kurzem Ziehen schickt der Browser noch einen Klick hinterher.
    ignoreClicksUntil = performance.now() + 100;
    // Tempo der letzten 80 ms, ein Wisch zählt 140 ms weit voraus
    const now = performance.now();
    const recent = track.find(p => now - p.t < 80);
    const speed = recent && now > recent.t ? (x - recent.x) / Math.max(16, now - recent.t) : 0;
    const aim = left + speed * 140;
    const nearest = lefts.reduce((best, l, i) => Math.abs(l - aim) < Math.abs(lefts[best] - aim) ? i : best, 0);
    const target = cancelled ? home : els[nearest];

    if (target === home && !canAnimateNav()) freezeNav(true);
    else switchTab(tabs.find(t => t.id === target.dataset.tab), true);
  };

  nav.addEventListener('pointerdown', e => {
    ignoreClicksUntil = 0;
    if (drag || !e.isPrimary || e.button || !well.offsetWidth || els.length < 2) return;
    drag = { id: e.pointerId, startX: e.clientX, x: e.clientX, track: [], moving: false };
  });
  nav.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    drag.x = e.clientX;
    drag.track = [...drag.track.slice(-9), { x: e.clientX, t: performance.now() }];
    if (!drag.moving){
      if (Math.abs(e.clientX - drag.startX) < 6) return;
      start();
    }
    cancelAnimationFrame(drag.frame);
    paint();
  });
  nav.addEventListener('pointerup', e => { if (drag && e.pointerId === drag.id) finish(false); });
  nav.addEventListener('pointercancel', e => { if (drag && e.pointerId === drag.id) finish(true); });
  // Vor dem Greifen gehört der Zeiger noch dem Reiter, eine Maus kann dann hinausfahren.
  nav.addEventListener('pointerleave', e => { if (drag && !drag.moving && e.pointerId === drag.id) drag = null; });
  nav.addEventListener('click', e => { if (performance.now() < ignoreClicksUntil){ e.stopPropagation(); e.preventDefault(); } }, true);
}

export function wireBottomNav(){
  const tabs = navTabs();
  /** @type {NodeListOf<HTMLButtonElement>} */ (document.querySelectorAll('.bottom-nav .nav-tab')).forEach(btn => {
    const tab = tabs.find(t => t.id === btn.dataset.tab);
    if (tab) btn.onclick = () => switchTab(tab, false);
  });
  animateNavSwitch();
  wireNavDrag(tabs);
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
