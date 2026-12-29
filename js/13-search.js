import { State, moodCatalog, symptomCatalog } from './02-state-theme.js';
import {
  addDays, buildSearchOccurrences, cyclePositionForDate, escapeAttr, filterOccurrences, fmtTimeShort,
  formatISODate, getMonthLabel, groupOccurrencesByDay, parseISODate, searchableItems, summarizeOccurrences
} from './03-utils.js';
import { openDayEntry } from './04-calendar.js';
import { pushView } from './05-navigation.js';
import { APP_DATA } from './data/app-data.js';

/* ---------------------------------------------------
   SUCHE ("Wann hatte ich …?")
   Eigene Ansicht, geöffnet über die Lupe in der Kopfzeile. Freitext +
   Auswahl eines konkreten Eintrags (Chip) + Art + Zeitraum. Oben eine
   Zusammenfassung mit Zeitleiste (Perioden als Bänder, Vorkommen als Punkte),
   darunter alle Treffer nach Monat und Tag. Tippen auf einen Tag öffnet das
   normale Tages-Sheet; nach dem Schließen aktualisiert sich die Suche.
--------------------------------------------------- */

// Kein eigener "Alle"-Chip: erneutes Tippen auf die aktive Art hebt den
// Filter wieder auf (so passt die Reihe auch am Handy in eine Zeile).
const KINDS = [
  { id: 'pain', label: 'Schmerzen' },
  { id: 'symptom', label: 'Symptome' },
  { id: 'mood', label: 'Stimmung' },
  { id: 'note', label: 'Notizen' }
];

const RANGES = [
  { id: 'all', label: 'Alles', months: null },
  { id: '12', label: '12 Monate', months: 12 },
  { id: '6', label: '6 Monate', months: 6 },
  { id: '3', label: '3 Monate', months: 3 }
];

const PAGE_DAYS = 40;

/** Suchzustand überlebt das Öffnen eines Tages und den Wechsel zurück. */
const search = { query: '', kind: 'all', key: null, range: 'all', limit: PAGE_DAYS, allItems: false };

/** So viele Einträge stehen vorne, der Rest kommt über „Alle“. */
const ITEMS_FRONT = 5;

function kindColor(kind){
  if (kind === 'pain') return 'var(--color-pain)';
  if (kind === 'symptom') return 'var(--color-symptom)';
  if (kind === 'mood') return 'var(--color-mood)';
  return 'var(--color-text-muted)';
}

function esc(str){ return escapeAttr(str); }

function fromISOForRange(){
  const r = RANGES.find(x => x.id === search.range);
  if (!r || !r.months) return null;
  const d = new Date(State.today.getFullYear(), State.today.getMonth() - r.months, State.today.getDate());
  return formatISODate(d);
}

function fmtDate(iso, withYear){
  return parseISODate(iso).toLocaleDateString('de-DE', withYear
    ? { day: 'numeric', month: 'short', year: 'numeric' }
    : { day: 'numeric', month: 'short' });
}

function sortedPeriods(){
  return State.periods.slice().sort((a, b) => a.start.localeCompare(b.start));
}

/* ---------- Bausteine ---------- */

function chipGroupHTML(options, active, attr){
  return `<div class="search-filter-row">${options.map(o => `
    <button type="button" class="search-filter${o.id === active ? ' is-active' : ''}" ${attr}="${o.id}">${o.label}</button>
  `).join('')}</div>`;
}

const itemChipHTML = i => `
  <button type="button" class="search-item-chip${i.key === search.key ? ' is-active' : ''}" data-item-key="${esc(i.key)}" style="--kind:${kindColor(i.kind)}">
    <span class="search-item-dot"></span>${esc(i.label)}<span class="search-item-count">${i.count}</span>
  </button>`;

/** Auswahl-Chips der erfassten Einträge: vorne die häufigsten, damit die
    Treffer gleich zu sehen sind, über „Alle“ alles nach Art gruppiert. Ist
    einer gewählt, steht nur er da. Freitext filtert die Chips mit. */
function itemChipsHTML(items){
  const toggle = (action, label) => `<button type="button" class="search-items-toggle" data-items="${action}">${label}</button>`;
  if (search.key){
    return `<div class="search-items"><div class="search-item-chips">${items.filter(i => i.key === search.key).map(itemChipHTML).join('')}${toggle('clear', 'Andere wählen')}</div></div>`;
  }
  if (items.length <= ITEMS_FRONT + 1 || !search.allItems){
    const front = items.length <= ITEMS_FRONT + 1 ? items : items.slice(0, ITEMS_FRONT);
    return front.length ? `<div class="search-items"><div class="search-item-chips">${front.map(itemChipHTML).join('')}${front.length < items.length ? toggle('all', `Alle ${items.length}`) : ''}</div></div>` : '';
  }
  const groups = [
    { kind: 'pain', label: 'Schmerzen' },
    { kind: 'symptom', label: 'Symptome' },
    { kind: 'mood', label: 'Stimmung' }
  ].filter(g => search.kind === 'all' || search.kind === g.kind);
  const html = groups.map(g => {
    const list = items.filter(i => i.kind === g.kind);
    if (!list.length) return '';
    return `
      <div class="search-item-group">
        <span class="search-item-group-label">${g.label}</span>
        <div class="search-item-chips">${list.map(itemChipHTML).join('')}</div>
      </div>`;
  }).join('');
  return `<div class="search-items">${html}<div>${toggle('fewer', 'Weniger')}</div></div>`;
}

/** Zeitleiste über den gewählten Zeitraum: Perioden als weiche Bänder,
    jeder Treffer-Tag als Punkt (gestapelt, wenn ein Tag mehrere Vorkommen
    hat), Monatsnamen darunter. */
function timelineSVG(dayGroups, fromISO){
  if (!dayGroups.length) return '';
  const endDate = State.today;
  const firstHit = parseISODate(dayGroups[dayGroups.length - 1].iso);
  let startDate = fromISO ? parseISODate(fromISO) : new Date(firstHit.getFullYear(), firstHit.getMonth(), 1);
  if (startDate > firstHit) startDate = new Date(firstHit.getFullYear(), firstHit.getMonth(), 1);
  const spanDays = Math.max(1, Math.round((endDate.getTime() - startDate.getTime()) / 86400000) + 1);
  // Breite = tatsächliche Kartenbreite, damit Punkte/Schrift auf großen
  // Bildschirmen nicht mitskaliert werden.
  const inner = document.getElementById('searchBody');
  const W = Math.max(260, Math.round((inner ? inner.clientWidth : 372) - 72));
  const top = 6, laneH = 30, H = top + laneH + 18;
  const xOf = (date) => ((date.getTime() - startDate.getTime()) / 86400000 + 0.5) / spanDays * W;
  const startISO = formatISODate(startDate);

  const bands = State.periods
    .filter(p => p.end >= startISO)
    .map(p => {
      const s = parseISODate(p.start < startISO ? startISO : p.start);
      const e = addDays(parseISODate(p.end), 1);
      const x = Math.max(0, xOf(s) - 0.5 / spanDays * W);
      const w = Math.max(2, (e.getTime() - s.getTime()) / 86400000 / spanDays * W);
      return `<rect x="${x.toFixed(1)}" y="${top}" width="${w.toFixed(1)}" height="${laneH}" rx="2" class="search-tl-period"></rect>`;
    }).join('');

  const dayPx = W / spanDays;
  const r = Math.max(2.6, Math.min(4, dayPx * 1.2));
  const dots = dayGroups.map(g => {
    const x = xOf(parseISODate(g.iso));
    const n = Math.min(g.items.length, 4);
    return g.items.slice(0, n).map((it, k) => {
      const cy = top + laneH - 6 - k * (r * 2 + 1);
      return `<circle cx="${x.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r}" style="fill:${kindColor(it.kind)}"></circle>`;
    }).join('');
  }).join('');

  // Monatsgrenzen + Beschriftung (bei langen Zeiträumen nur jeder 2./3. Monat)
  const months = [];
  let m = new Date(startDate.getFullYear(), startDate.getMonth() + 1, 1);
  while (m <= endDate){ months.push(m); m = new Date(m.getFullYear(), m.getMonth() + 1, 1); }
  const step = Math.max(1, Math.ceil(months.length * 34 / W));
  const ticks = months.map((d, i) => {
    const x = xOf(d) - 0.5 / spanDays * W;
    const label = d.toLocaleDateString('de-DE', { month: 'short' }).replace('.', '');
    const showLabel = i % step === 0;
    const text = d.getMonth() === 0 ? String(d.getFullYear()) : label;
    return `<line x1="${x.toFixed(1)}" y1="${top}" x2="${x.toFixed(1)}" y2="${top + laneH}" class="search-tl-grid"></line>
      ${showLabel ? `<text x="${(x + 2).toFixed(1)}" y="${H - 3}" class="search-tl-label">${text}</text>` : ''}`;
  }).join('');

  return `<svg class="search-timeline" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Zeitleiste der Treffer">
    <rect x="0" y="${top}" width="${W}" height="${laneH}" rx="6" class="search-tl-bg"></rect>
    ${bands}${ticks}${dots}
  </svg>`;
}

function summaryHTML(filtered, dayGroups, title, kind, fromISO){
  const sum = summarizeOccurrences(filtered, State.periods);
  if (!sum) return '';
  const facts = [];
  if (sum.cycleDayRange){
    const [a, b] = sum.cycleDayRange;
    // Nur bei einem klaren Schwerpunkt — "Tag 2–26" sagt nichts aus.
    if (b - a <= 7) facts.push(['Im Zyklus', a === b ? `meist Tag ${a}` : `meist Tag ${a} bis ${b}`]);
  }
  if (sum.periodShare != null && sum.days >= 3) facts.push(['Während der Periode', `${Math.round(sum.periodShare * 100)}\u00a0%`]);
  if (sum.peakHour != null) facts.push(['Uhrzeit', `meist gegen ${sum.peakHour} Uhr`]);
  if (sum.avgIntensity != null) facts.push(['Stärke im Schnitt', `${sum.avgIntensity.toFixed(1).replace('.', ',')} von 10`]);
  const sameYear = sum.lastIso.slice(0, 4) === String(State.today.getFullYear());
  return `
    <div class="search-summary">
      <div class="search-summary-head">
        <span class="search-summary-dot" style="background:${kindColor(kind)}"></span>
        <span class="search-summary-title">${esc(title)}</span>
      </div>
      <div class="search-summary-stats">
        <div><b>${sum.count}×</b><span>erfasst</span></div>
        <div><b>${sum.days}</b><span>${sum.days === 1 ? 'Tag' : 'Tage'}</span></div>
        <div><b>${fmtDate(sum.lastIso, !sameYear)}</b><span>zuletzt</span></div>
      </div>
      ${timelineSVG(dayGroups, fromISO)}
      ${facts.length ? `<div class="st-list search-summary-facts">${facts.map(([label, value]) => `<div><span>${label}</span><b>${value}</b></div>`).join('')}</div>` : ''}
    </div>`;
}

function occurrenceLineHTML(o){
  const time = fmtTimeShort(o.loggedAt);
  const isNote = o.kind === 'note';
  return `
    <div class="search-hit${isNote ? ' search-hit--note' : ''}">
      <span class="search-hit-dot" style="background:${kindColor(o.kind)}"></span>
      <span class="search-hit-text">
        ${isNote ? `<span class="search-hit-note">${esc(o.detail)}</span>` : `<span class="search-hit-label">${esc(o.label)}</span>${o.detail ? `<span class="search-hit-detail">${esc(o.detail)}</span>` : ''}`}
      </span>
      ${time ? `<span class="search-hit-time">${time}</span>` : ''}
    </div>`;
}

function resultsHTML(dayGroups){
  if (!dayGroups.length) return '';
  const periods = sortedPeriods();
  const shown = dayGroups.slice(0, search.limit);
  let html = '';
  let currentMonth = '';
  shown.forEach(g => {
    const d = parseISODate(g.iso);
    const monthKey = g.iso.slice(0, 7);
    if (monthKey !== currentMonth){
      if (currentMonth) html += '</div>';
      currentMonth = monthKey;
      const daysInMonth = dayGroups.filter(x => x.iso.startsWith(monthKey)).length;
      html += `<div class="search-month-head"><span>${getMonthLabel(d.getFullYear(), d.getMonth())}</span><span>${daysInMonth} ${daysInMonth === 1 ? 'Tag' : 'Tage'}</span></div><div class="search-month">`;
    }
    const pos = cyclePositionForDate(g.iso, periods);
    const meta = pos ? `Zyklustag ${pos.cycleDay}${pos.inPeriod ? ' · Periode' : ''}` : '';
    html += `
      <button type="button" class="search-day${pos && pos.inPeriod ? ' is-period' : ''}" data-day="${g.iso}">
        <span class="search-day-date">
          <b>${d.getDate()}</b>
          <span>${APP_DATA.WEEKDAYS_DE[(d.getDay() + 6) % 7]}</span>
        </span>
        <span class="search-day-body">
          ${g.items.map(occurrenceLineHTML).join('')}
          ${meta ? `<span class="search-day-meta">${meta}</span>` : ''}
        </span>
      </button>`;
  });
  if (currentMonth) html += '</div>';
  if (dayGroups.length > shown.length){
    html += `<button type="button" class="search-more" id="searchMoreBtn">Weitere ${Math.min(PAGE_DAYS, dayGroups.length - shown.length)} Tage anzeigen</button>`;
  }
  return html;
}

/* ---------- Render ---------- */

function searchBodyHTML(){
  const all = buildSearchOccurrences(Array.from(State.dayLogs.values()), symptomCatalog(), moodCatalog());
  if (!all.length){
    return `<p class="search-empty">Noch nichts erfasst. Halte im Kalender einen Tag gedrückt, um Schmerzen, Symptome oder Stimmungen einzutragen.</p>`;
  }
  const fromISO = fromISOForRange();
  const filtered = filterOccurrences(all, { query: search.query, kind: search.kind, key: search.key, fromISO });
  const dayGroups = groupOccurrencesByDay(filtered);

  // Chips: Häufigkeit im gewählten Zeitraum; Freitext filtert die Chips mit.
  const inRange = filterOccurrences(all, { query: search.query, kind: search.kind, key: null, fromISO });
  let items = searchableItems(inRange);
  if (search.key && !items.some(i => i.key === search.key)){
    const sel = searchableItems(all).find(i => i.key === search.key);
    if (sel) items = [{ ...sel, count: 0 }, ...items];
  }

  let summary = '';
  if (search.key){
    const sel = searchableItems(all).find(i => i.key === search.key);
    summary = summaryHTML(filtered, dayGroups, sel ? sel.label : '', sel ? sel.kind : 'pain', fromISO);
  } else if (search.query.trim() || search.kind !== 'all'){
    const title = search.query.trim() ? `„${search.query.trim()}“` : KINDS.find(k => k.id === search.kind).label;
    summary = summaryHTML(filtered, dayGroups, title, search.kind === 'all' ? 'note' : search.kind, fromISO);
  }

  const results = dayGroups.length
    ? resultsHTML(dayGroups)
    : `<p class="search-empty">Keine Treffer${search.range !== 'all' ? ' in diesem Zeitraum' : ''}.</p>`;

  return `
    ${chipGroupHTML(KINDS, search.kind, 'data-kind')}
    ${chipGroupHTML(RANGES, search.range, 'data-range')}
    ${itemChipsHTML(items)}
    ${summary}
    <div class="search-results">${results}</div>
  `;
}

function renderSearchBody(){
  const body = document.getElementById('searchBody');
  if (!body) return;
  body.innerHTML = searchBodyHTML();
  wireSearchBody();
}

function wireSearchBody(){
  const body = document.getElementById('searchBody');
  if (!body) return;
  body.querySelectorAll('[data-kind]').forEach(btn => {
    btn.addEventListener('click', () => {
      const kind = /** @type {HTMLElement} */ (btn).dataset.kind;
      search.kind = search.kind === kind ? 'all' : kind;
      if (search.key && search.kind !== 'all' && !search.key.startsWith(search.kind + ':')) search.key = null;
      search.limit = PAGE_DAYS;
      renderSearchBody();
    });
  });
  body.querySelectorAll('[data-range]').forEach(btn => {
    btn.addEventListener('click', () => {
      search.range = /** @type {HTMLElement} */ (btn).dataset.range;
      search.limit = PAGE_DAYS;
      renderSearchBody();
    });
  });
  body.querySelectorAll('[data-items]').forEach(btn => {
    btn.addEventListener('click', () => {
      const action = /** @type {HTMLElement} */ (btn).dataset.items;
      if (action === 'clear') search.key = null;
      else search.allItems = action === 'all';
      search.limit = PAGE_DAYS;
      renderSearchBody();
    });
  });
  body.querySelectorAll('[data-item-key]').forEach(btn => {
    btn.addEventListener('click', () => {
      const key = /** @type {HTMLElement} */ (btn).dataset.itemKey;
      search.key = search.key === key ? null : key;
      // Gewählter Chip ersetzt den Freitext — sonst würde sich beides
      // gegenseitig wegfiltern.
      if (search.key){ search.query = ''; const input = /** @type {HTMLInputElement} */ (document.getElementById('searchInput')); if (input) input.value = ''; updateClearBtn(); }
      search.limit = PAGE_DAYS;
      renderSearchBody();
      const scroller = document.querySelector('.search-scroll');
      if (search.key && scroller) scroller.scrollTop = 0;
    });
  });
  body.querySelectorAll('[data-day]').forEach(btn => {
    btn.addEventListener('click', () => {
      openDayEntry(/** @type {HTMLElement} */ (btn).dataset.day, () => renderSearchBody());
    });
  });
  const more = document.getElementById('searchMoreBtn');
  if (more) more.onclick = () => { search.limit += PAGE_DAYS; renderSearchBody(); };
}

function updateClearBtn(){
  const btn = document.getElementById('searchClearBtn');
  if (btn) btn.hidden = !search.query;
}

export function renderSearchView(){
  const app = document.getElementById('app');
  app.innerHTML = `
    <header class="app-header back-header search-header">
      <button type="button" class="back-btn" id="searchBackBtn" aria-label="Zurück">←</button>
      <label class="search-field">
        ${APP_DATA.ICONS.SEARCH}
        <input type="search" id="searchInput" placeholder="Wann hatte ich …?" autocomplete="off" enterkeyhint="search" value="${esc(search.query)}">
        <button type="button" class="search-clear" id="searchClearBtn" aria-label="Leeren"${search.query ? '' : ' hidden'}>×</button>
      </label>
    </header>
    <div class="search-scroll"><div class="search-inner" id="searchBody"></div></div>
  `;
  app.dataset.view = 'search';
  document.getElementById('searchBackBtn').onclick = () => history.back();
  const input = /** @type {HTMLInputElement} */ (document.getElementById('searchInput'));
  input.addEventListener('input', () => {
    search.query = input.value;
    if (search.query) search.key = null;
    search.limit = PAGE_DAYS;
    updateClearBtn();
    renderSearchBody();
  });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
  document.getElementById('searchClearBtn').onclick = (e) => {
    e.preventDefault();
    search.query = '';
    input.value = '';
    updateClearBtn();
    renderSearchBody();
  };
  renderSearchBody();
}

export function goSearch(push){ if (push !== false) pushView('search'); renderSearchView(); }
