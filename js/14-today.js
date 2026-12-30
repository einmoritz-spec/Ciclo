import { addPeriodEntry, deletePeriodEntry, loadPeriods, updatePeriodEntry } from './01-storage.js';
import { State, isItemHidden, isNewViewOn, moodCatalog, symptomCatalog } from './02-state-theme.js';
import { computeCyclePhases, computeRecurringPatterns, computeTodayOutlook, computeUpcomingPatterns, daysBetween, escapeAttr, flattenDayEntries, formatISODate, parseISODate } from './03-utils.js';
import { openDayEntry } from './04-calendar.js';
import { appLogoButtonHTML, bottomNavHTML, goCalendar, headerActionsHTML, pushView, wireBottomNav, wireHeaderActions } from './05-navigation.js';
import { APP_DATA } from './data/app-data.js';

/* ---------------------------------------------------
   HEUTE (optionale Startseite)
   Beantwortet zuerst "Wann kommt die nächste Periode?", darunter die
   Einträge von heute und was in den nächsten Tagen typisch ist. Erscheint
   nur, wenn sie in den Einstellungen eingeschaltet ist; sonst startet die
   App wie bisher im Kalender. Gerechnet wird in 03-utils.js
   (computeTodayOutlook()/computeUpcomingPatterns()).
--------------------------------------------------- */

const UPCOMING_DAYS = 14;
const UPCOMING_LIMIT = 4;
const PHASE_LABELS = { period: 'Periode', follicular: 'Follikelphase', fertile: 'Fruchtbare Tage', luteal: 'Lutealphase' };

/** Letzte Änderung an der Periode, solange sie sich hier zurücknehmen lässt.
    @type {{ text: string, undo: () => void }|null} */
let lastChange = null;

export function isTodayEnabled(){
  return isNewViewOn('newHome');
}

/** Datum ohne Zeilenumbruch mittendrin („5.“ am Ende, „Januar“ in der nächsten Zeile). */
function fmt(date, options){
  return date.toLocaleDateString('de-DE', options).replace(/ /g, '\u00a0');
}
function fmtDay(date){ return fmt(date, { day: 'numeric', month: 'long' }); }
function fmtWeekday(date){ return fmt(date, { weekday: 'short', day: 'numeric', month: 'long' }); }
function fmtDayShort(date){ return fmt(date, { day: 'numeric', month: 'short' }); }
function fmtRange(from, to, format = fmtDay){
  if (formatISODate(from) === formatISODate(to)) return format(from);
  const sameMonth = from.getMonth() === to.getMonth() && from.getFullYear() === to.getFullYear();
  return sameMonth ? `${from.getDate()}.\u00a0bis\u00a0${format(to)}` : `${format(from)} bis ${format(to)}`;
}
function days(n, dative){
  return n === 1 ? '1 Tag' : `${n} ${dative ? 'Tagen' : 'Tage'}`;
}

/** Überschrift und Erklärung der Kopfkarte je nach Lage. */
function heroTexts(o){
  let range = '';
  if (o.rangeTo && formatISODate(o.rangeTo) < formatISODate(State.today)) range = ' Das ist später als in deinen letzten Zyklen.';
  else if (o.rangeFrom && formatISODate(o.rangeFrom) !== formatISODate(o.rangeTo)) range = ` Bei dir möglich: ${fmtRange(o.rangeFrom, o.rangeTo)}.`;
  const next = o.expected
    ? `Voraussichtlich ${fmtWeekday(o.expected)}.${range}`
    : 'Ab der zweiten eingetragenen Periode siehst du hier, wann die nächste kommt.';
  switch (o.state){
    case 'empty':
      return ['Wann war deine letzte Periode?', 'Trag sie im Kalender ein. Ab der zweiten Periode siehst du hier, wann die nächste kommt.'];
    case 'gap':
      return ['Hier fehlen Einträge', `Deine letzte eingetragene Periode begann am ${fmtDay(o.lastPeriodStart)}. Trag fehlende Perioden im Kalender nach, dann stimmt die Vorhersage wieder.`];
    case 'period':
      return [`Tag ${o.cycleDay} deiner Periode`, o.expected ? `Nächste Periode: ${next.charAt(0).toLowerCase()}${next.slice(1)}` : next];
    case 'ask':
      return ['Dauert deine Periode noch an?', `Heute wäre Tag ${o.cycleDay}. Eingetragen ist sie bis ${fmtWeekday(parseISODate(o.continuePeriod.end))}.`];
    case 'first':
      return [`Zyklustag ${o.cycleDay}`, next];
    case 'due':
      return ['Deine Periode wird heute erwartet', range.trim()];
    case 'overdue':
      return [`Deine Periode wird seit ${days(-o.daysUntil, true)} erwartet`, `Voraussichtlich war ${fmtWeekday(o.expected)}.${range}`];
    default:
      return [`Noch ${days(o.daysUntil)} bis zur Periode`, next];
  }
}

/** Zeitleiste des laufenden Zyklus und darunter jede Phase mit ihrem Zeitraum. */
function timelineHTML(o){
  const phases = computeCyclePhases(o, !isItemHidden('stat-fertileWindow'));
  if (!phases.length) return '';
  const total = o.avgCycleLength;
  const pct = day => Math.min(100, Math.max(0, day / total * 100));
  const bars = phases.filter(p => p.id === 'period' || p.id === 'fertile').map(p =>
    `<i class="is-${p.id}" style="left:${pct(p.from - 1).toFixed(1)}%;width:${(pct(p.to) - pct(p.from - 1)).toFixed(1)}%"></i>`);
  return `
    <div class="today-timeline">
      <div class="today-timeline-bar" role="img" aria-label="Zyklustag ${o.cycleDay}, dein Zyklus dauert im Schnitt ${total} Tage">
        ${bars.join('')}
        <b style="left:${pct(o.cycleDay - 0.5).toFixed(1)}%"></b>
      </div>
      <ul class="today-phases">
        ${phases.map(p => `<li${p.isNow ? ' class="is-now"' : ''}><i class="is-${p.id}"></i><span>${PHASE_LABELS[p.id]}${p.isNow ? ' · jetzt' : ''}</span><span>${fmtRange(p.fromDate, p.toDate, fmtDayShort)}</span></li>`).join('')}
      </ul>
    </div>`;
}

function heroHTML(o){
  const [title, text] = heroTexts(o);
  const date = State.today.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
  const showCycleDay = !['empty', 'gap', 'first'].includes(o.state);
  return `
    <section class="today-hero">
      <p>${date}${showCycleDay ? ` · Zyklustag ${o.cycleDay}` : ''}</p>
      <h1>${title}</h1>
      ${timelineHTML(o)}
      ${text ? `<p>${text}</p>` : ''}
      ${o.state === 'empty' || o.state === 'gap' ? '<button type="button" class="today-btn today-btn--hero" id="todayCalendarBtn">Zum Kalender</button>' : ''}
    </section>`;
}

function rowHTML(kind, label, value){
  return `<li class="today-row"><i class="today-dot today-dot--${kind}"></i><b>${escapeAttr(label)}</b><span>${value}</span></li>`;
}

/** Heutige Einträge, je Beschwerde eine Zeile (bei Schmerz die höchste Stärke). */
function entriesHTML(iso){
  const log = State.dayLogs.get(iso);
  if (!log) return '';
  const rows = flattenDayEntries([log], symptomCatalog(), moodCatalog()).map(e => {
    let value = 'erfasst';
    if (e.kind === 'pain'){
      const strengths = log.pain.filter(p => (p.category || '_generic') === e.id && p.intensity != null).map(p => p.intensity);
      if (strengths.length) value = `${Math.max(...strengths)} von 10`;
    } else {
      const count = (e.kind === 'symptom' ? log.symptoms : log.moods).filter(x => x.catalogId === e.id).length;
      if (count > 1) value = `${count}-mal`;
    }
    return rowHTML(e.kind, e.label, value);
  });
  return (rows.length ? `<ul class="today-list">${rows.join('')}</ul>` : '')
    + (log.note ? `<p class="today-note">${escapeAttr(log.note)}</p>` : '');
}

function dayCardHTML(o, iso){
  const periodBtn = o.continuePeriod
    ? '<button type="button" class="today-btn today-btn--quiet" id="todayContinueBtn">Periode dauert an</button>'
    : o.canStartPeriod
      ? '<button type="button" class="today-btn today-btn--quiet" id="todayStartBtn">Periode beginnt</button>' : '';
  return `
    <section class="today-card">
      <h2>Wie geht es dir heute?</h2>
      ${entriesHTML(iso)}
      <div class="today-actions">
        <button type="button" class="today-btn" id="todayEntryBtn">Tag erfassen</button>
        ${periodBtn}
      </div>
      ${lastChange ? `<p class="today-change" role="status"><span>${lastChange.text}</span><button type="button" id="todayUndoBtn">Rückgängig</button></p>` : ''}
    </section>`;
}

function upcomingCardHTML(o){
  if (o.state === 'empty' || o.state === 'gap') return '';
  const entries = flattenDayEntries(Array.from(State.dayLogs.values()), symptomCatalog(), moodCatalog());
  const { patterns, cycleCount } = computeRecurringPatterns(State.periods, entries);
  const upcoming = computeUpcomingPatterns(patterns, o, State.today, UPCOMING_DAYS, UPCOMING_LIMIT);
  const card = (sub, body) => `
    <section class="today-card">
      <div><h2>Das kommt bei dir oft als Nächstes</h2><p class="today-sub">${sub}</p></div>
      ${body}
    </section>`;
  if (upcoming.length){
    return card(`Aus ${cycleCount} Zyklen mit Einträgen`,
      `<ul class="today-list">${upcoming.map(u => rowHTML(u.kind, u.label, u.isNow ? 'jetzt' : `ab ${fmtDayShort(u.from)}`)).join('')}</ul>`);
  }
  if (cycleCount < 3) return card('Das siehst du hier, sobald du in drei Zyklen Beschwerden oder Stimmungen eingetragen hast.', '');
  if (patterns.length) return card('In den nächsten zwei Wochen ist nichts Typisches dabei.', '');
  return '';
}

function setPeriodToday(o, iso){
  if (o.continuePeriod){
    const { id, end } = o.continuePeriod;
    State.periods = updatePeriodEntry(id, { end: iso });
    lastChange = { text: 'Periode bis heute eingetragen', undo: () => { State.periods = updatePeriodEntry(id, { end }); } };
  } else {
    const entry = addPeriodEntry(iso, iso);
    State.periods = loadPeriods();
    lastChange = { text: 'Periode ab heute eingetragen', undo: () => { State.periods = deletePeriodEntry(entry.id); } };
  }
  renderTodayContent();
}

/** Baut nur den Inhalt neu auf, Kopfzeile und Scrollposition bleiben. */
function renderTodayContent(){
  const root = document.getElementById('todayScroll');
  if (!root) return;
  const iso = formatISODate(State.today);
  const outlook = computeTodayOutlook(State.periods, State.today);
  root.innerHTML = heroHTML(outlook) + dayCardHTML(outlook, iso) + upcomingCardHTML(outlook);

  const on = (id, fn) => { const el = document.getElementById(id); if (el) el.onclick = fn; };
  on('todayCalendarBtn', () => goCalendar());
  on('todayEntryBtn', () => {
    // Beim Eintragen kann sich auch die Periode ändern, dann passt „Rückgängig“ nicht mehr.
    lastChange = null;
    openDayEntry(iso, renderTodayContent);
  });
  on('todayStartBtn', () => setPeriodToday(outlook, iso));
  on('todayContinueBtn', () => setPeriodToday(outlook, iso));
  on('todayUndoBtn', () => { lastChange.undo(); lastChange = null; renderTodayContent(); });
}

export function renderTodayView(){
  State.today = new Date();
  lastChange = null;
  document.getElementById('app').innerHTML = `
    <header class="app-header app-header-row">
      ${appLogoButtonHTML('appTitleBtnToday')}
      ${headerActionsHTML('Today')}
    </header>
    <main class="today-scroll" id="todayScroll"></main>
    ${bottomNavHTML('today')}
  `;
  document.getElementById('appTitleBtnToday').onclick = () => { document.getElementById('todayScroll').scrollTop = 0; };
  wireHeaderActions('Today');
  wireBottomNav();
  renderTodayContent();
}

export function goToday(push){ if (push !== false) pushView('today'); renderTodayView(); }

// Eine installierte App bleibt oft über Nacht offen: beim Zurückkommen an einem
// neuen Tag muss „Heute“ auch wirklich heute zeigen.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !document.getElementById('todayScroll')) return;
  if (daysBetween(State.today, new Date()) !== 0) renderTodayView();
});
