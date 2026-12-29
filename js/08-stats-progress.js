import { State, isItemHidden, isNewViewOn, moodCatalog, symptomCatalog, wireVisibilityLongPress } from './02-state-theme.js';
import {
  addDays, average, computeCorrelations, computeCycleRows, computeCycleStats, computeDayparts, computeMoodSections,
  computePainPerCycle, computePredictionAccuracy, computeTypicalCycle, daysBetween, escapeAttr, flattenDayEntries,
  formatISODate, parseISODate
} from './03-utils.js';
import { appLogoButtonHTML, bottomNavHTML, goCalendarHome, headerActionsHTML, wireHeaderActions, wireBottomNav } from './05-navigation.js';
import { fmtDateShort, fmtDaysAvg } from './07-chart.js';
import { APP_DATA } from './data/app-data.js';

/* ---------------------------------------------------
   AUSWERTUNG (Reiter "Auswertung" in der Leiste unten)
   Alle Statistiken an einem Ort, in vier Unterseiten: Überblick, Zyklus,
   Beschwerden, Stimmung. Jede Überschrift nennt das Ergebnis, das Diagramm
   darunter belegt es, und nichts muss seitlich gescrollt werden.
   Die Rechenlogik steckt komplett in 03-utils.js; diese Datei kennt kein
   Storage-Detail, nur State. Alle Durchschnittswerte kommen aus
   computeCycleStats(), damit dieselbe Zahl überall gleich ist.
   Jede Karte trägt eine data-vis-id (APP_DATA.VISIBILITY_GROUPS) und lässt sich
   per langem Druck ausblenden.
--------------------------------------------------- */

export function fmtDateReadable(date){
  return date.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' });
}

const fmtDayMonth = date => date.toLocaleDateString('de-DE', { day: 'numeric', month: 'long' });
const fmtWeekdayMonth = date => date.toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'long' });
const days = n => `${n} ${n === 1 ? 'Tag' : 'Tage'}`;
const MONTHS_SHORT = ['Jan', 'Feb', 'März', 'Apr', 'Mai', 'Juni', 'Juli', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const monthOf = iso => MONTHS_SHORT[parseISODate(iso).getMonth()];

const TABS = [
  { id: 'ueberblick', label: 'Überblick', html: overviewTabHTML },
  { id: 'zyklus', label: 'Zyklus', html: cycleTabHTML },
  { id: 'beschwerden', label: 'Beschwerden', html: complaintsTabHTML },
  { id: 'stimmung', label: 'Stimmung', html: moodTabHTML }
];
const KINDS = [
  { id: 'pain', label: 'Schmerz', color: '--color-pain' },
  { id: 'symptom', label: 'Symptome', color: '--color-symptom' },
  { id: 'mood', label: 'Stimmung', color: '--color-mood' }
];
const kindColor = kind => KINDS.find(k => k.id === kind).color;

const ROWS_DEFAULT = 6;   // Zyklen bzw. Zeilen, bevor "Alle anzeigen" kommt
const CYCLES_SHOWN = 8;   // Balken im Schmerzverlauf und Treffer der Vorhersage

// Reiner Anzeige-Zustand der Seite; überlebt einen Wechsel des Reiters unten,
// aber keinen Neustart der App.
const ui = { tab: 'ueberblick', kind: 'pain', openItem: null, allItems: false, allCycles: false, painMetric: 'days' };

/* ---------- Bausteine ---------- */

function cardHTML(id, title, subtitle, bodyHTML){
  if (isItemHidden(id)) return '';
  return `
    <section class="st-card" data-vis-id="${id}">
      <div>
        <h2 class="st-title">${title}</h2>
        ${subtitle ? `<p class="st-sub">${subtitle}</p>` : ''}
      </div>
      ${bodyHTML}
    </section>
  `;
}

function actionBtn(action, value, label, className, pressed){
  const state = pressed === undefined ? '' : ` aria-pressed="${pressed}"`;
  return `<button type="button" class="${className}" data-action="${action}" data-value="${escapeAttr(value)}"${state}>${label}</button>`;
}

const dotHTML = colorVar => `<i class="st-dot" style="background:var(${colorVar})"></i>`;

/** Farbfläche, deren Deckkraft die Häufigkeit zeigt. Eigene Ebene statt
    color-mix(), damit es auch in älteren Android-Browsern funktioniert. */
const tintHTML = (colorVar, opacity) => `<i class="st-tint" style="background:var(${colorVar});opacity:${opacity.toFixed(2)}"></i>`;

function emptyHTML(text){
  return `<p class="st-empty">${text}</p>`;
}

/* ---------- Überblick ---------- */

/** Kürzester und längster Zyklus ohne Ausreißer, null bei weniger als zwei. */
function cycleRange(rows){
  const lengths = rows.filter(r => !r.current && !r.isOutlier).map(r => r.cycleLength);
  return lengths.length >= 2 ? { min: Math.min(...lengths), max: Math.max(...lengths) } : null;
}

function nextPeriodTexts(stats, range){
  const todayISO = formatISODate(State.today);
  const running = State.periods.find(p => todayISO >= p.start && todayISO <= p.end);
  const expected = addDays(stats.lastPeriodStart, stats.avgCycleLength);
  const until = daysBetween(State.today, expected);
  const late = -until;

  let headline;
  if (running) headline = `Tag ${stats.currentCycleDay} deiner Periode`;
  else if (!stats.hasPrediction) headline = `Zyklustag ${stats.currentCycleDay}`;
  else if (until > 0) headline = `Noch ${days(until)} bis zur Periode`;
  else if (until === 0) headline = 'Deine Periode wird heute erwartet';
  else if (late <= stats.avgCycleLength) headline = `Deine Periode ist ${days(late)} später als erwartet`;
  else headline = `Noch ${days(daysBetween(State.today, stats.nextPeriodStart))} bis zur Periode`;

  let note;
  if (!stats.hasPrediction) note = 'Eine Vorhersage gibt es ab der zweiten eingetragenen Periode.';
  else if (until >= 0){
    note = `Voraussichtlich ${fmtWeekdayMonth(expected)}.`;
    if (range && range.min !== range.max){
      const from = addDays(stats.lastPeriodStart, range.min);
      const to = addDays(stats.lastPeriodStart, range.max);
      note += ` Nach deinen bisherigen Zyklen zwischen ${fmtDayMonth(from)} und ${fmtDayMonth(to)}.`;
    }
  }
  else if (late <= stats.avgCycleLength) note = `Erwartet war sie am ${fmtDayMonth(expected)}.`;
  else note = `Voraussichtlich ${fmtWeekdayMonth(stats.nextPeriodStart)}. Dazwischen fehlen vermutlich Einträge.`;
  return { headline, note };
}

function nextPeriodCardHTML(stats, range){
  if (isItemHidden('stat-nextPeriod')) return '';
  const { headline, note } = nextPeriodTexts(stats, range);
  const total = Math.max(stats.avgCycleLength, 1);
  const showFertile = !isItemHidden('stat-fertileWindow');
  const fertileFrom = daysBetween(stats.lastPeriodStart, stats.fertileStart);
  const fertileTo = daysBetween(stats.lastPeriodStart, stats.fertileEnd) + 1;
  const part = (from, to, cls) => to > from
    ? `<i class="${cls}" style="left:${from / total * 100}%;width:${(to - from) / total * 100}%"></i>` : '';
  const inRange = stats.currentCycleDay >= 1 && stats.currentCycleDay <= total;
  return `
    <section class="st-hero" data-vis-id="stat-nextPeriod">
      <p class="st-hero-day">${stats.hasPrediction ? `Zyklustag ${stats.currentCycleDay} · ` : ''}${stats.currentPhase}</p>
      <h2 class="st-hero-title">${headline}</h2>
      <div class="st-timeline" aria-hidden="true">
        ${part(0, Math.min(stats.avgPeriodLength, total), 'is-period')}
        ${showFertile ? part(Math.max(fertileFrom, stats.avgPeriodLength), Math.min(fertileTo, total), 'is-fertile') : ''}
        ${inRange ? `<b style="left:${(stats.currentCycleDay - 0.5) / total * 100}%"></b>` : ''}
      </div>
      <div class="st-hero-legend">
        <span><i class="st-dot is-period"></i>Periode</span>
        ${showFertile ? '<span><i class="st-dot is-fertile"></i>fruchtbar</span>' : ''}
        ${inRange ? '<span><i class="st-dot is-today"></i>heute</span>' : ''}
      </div>
      <p class="st-hero-note">${note}</p>
    </section>
  `;
}

function keyFiguresHTML(stats, range){
  if (isItemHidden('stat-avgCycle')) return '';
  const figures = [
    { value: stats.hasPrediction ? stats.avgCycleLength : '–', label: 'Tage Zyklus im Schnitt' },
    { value: stats.avgPeriodLength, label: 'Tage Periode im Schnitt' },
    { value: range ? (range.min === range.max ? range.min : `${range.min}–${range.max}`) : '–', label: 'Tage, je nach Zyklus' }
  ];
  return `
    <section class="st-card st-figures" data-vis-id="stat-avgCycle">
      ${figures.map(f => `<div><b>${f.value}</b><span>${f.label}</span></div>`).join('')}
    </section>
  `;
}

/** "Meist an Tag 1 und 2" / "Meist 3 bis 5 Tage vor der Periode". */
function whenText(item){
  const span = (from, to) => from === to ? String(from) : `${from}${to - from === 1 ? ' und ' : ' bis '}${to}`;
  if (item.anchor !== 'end') return `Meist an Tag ${span(item.from, item.to)}`;
  const from = Math.max(item.from, 1);
  const to = Math.max(item.to, 1);
  return from === 1 && to === 1 ? 'Meist am Tag vor der Periode' : `Meist ${span(from, to)} Tage vor der Periode`;
}

/** Ø Stärke einer Schmerzart über alle Einträge mit Angabe, sonst null. */
function averageIntensity(key){
  const id = key.slice('pain:'.length);
  const values = Array.from(State.dayLogs.values())
    .flatMap(d => d.pain || [])
    .filter(p => (p.category || '_generic') === id && p.intensity != null)
    .map(p => p.intensity);
  return average(values);
}

function typicalCycleCardHTML(stats, entries){
  const id = 'chart-patterns';
  if (isItemHidden(id)) return '';
  const title = 'Dein typischer Zyklus';
  const length = stats.avgCycleLength;
  const { cycleCount, front, items } = computeTypicalCycle(State.periods, entries, length);
  if (!items.length){
    return cardHTML(id, title, '', emptyHTML('Sobald du Schmerzen, Symptome oder Stimmungen einträgst und ein Zyklus abgeschlossen ist, siehst du hier, was an welchem Tag typisch für dich ist.'));
  }

  const kinds = KINDS.filter(k => items.some(i => i.kind === k.id));
  if (!kinds.some(k => k.id === ui.kind)) ui.kind = kinds[0].id;
  const ofKind = items.filter(i => i.kind === ui.kind);
  const shown = ui.allItems ? ofKind : ofKind.slice(0, ROWS_DEFAULT);
  if (ui.openItem === null) ui.openItem = shown[0].key;

  const untilNext = stats.nextPeriodStart ? daysBetween(State.today, stats.nextPeriodStart) : 0;
  const todayColumn = stats.currentCycleDay <= front
    ? stats.currentCycleDay - 1
    : Math.max(front, Math.min(length - 1, length - untilNext));
  const grid = cells => `<span class="st-days" style="grid-template-columns:repeat(${length},minmax(0,1fr))">${cells}</span>`;
  const ruler = grid(Array.from({ length }, (_, i) =>
    `<i class="${i === todayColumn ? 'is-today' : (i < stats.avgPeriodLength ? 'is-period' : '')}"></i>`).join(''));

  const lanes = shown.map(item => {
    const open = ui.openItem === item.key;
    const intensity = open && item.kind === 'pain' ? averageIntensity(item.key) : null;
    const cells = item.columns.map(n => `<i>${n ? tintHTML(kindColor(item.kind), 0.25 + 0.75 * n / cycleCount) : ''}</i>`).join('');
    return `
      <button type="button" class="st-lane" data-action="item" data-value="${escapeAttr(item.key)}" aria-expanded="${open}">
        <span class="st-lane-head"><b>${escapeAttr(item.label)}</b><span>${item.hits} von ${cycleCount} Zyklen</span></span>
        ${grid(cells)}
        ${open ? `<span class="st-detail">${whenText(item)}${intensity !== null ? `, Stärke im Schnitt ${fmtDaysAvg(intensity)} von 10` : ''}</span>` : ''}
      </button>
    `;
  }).join('');

  return cardHTML(id, title, 'Je kräftiger die Farbe, desto öfter an diesem Tag', `
    ${kinds.length > 1 ? `<div class="st-chips">${kinds.map(k =>
      actionBtn('kind', k.id, `${dotHTML(k.color)}${k.label}`, 'st-chip', k.id === ui.kind)).join('')}</div>` : ''}
    <div class="st-lanes">
      <div class="st-ruler" aria-hidden="true">
        ${ruler}
        <span class="st-ruler-labels"><span>Periode</span><b style="left:${Math.min(90, Math.max(30, (todayColumn + 0.5) / length * 100))}%">heute</b></span>
      </div>
      ${lanes}
      <div class="st-axis" aria-hidden="true"><span>Tag 1</span><span>Tag ${front}</span><span>1 Tag davor</span></div>
    </div>
    ${ofKind.length > ROWS_DEFAULT ? actionBtn('allItems', '', ui.allItems ? 'Weniger anzeigen' : `Alle ${ofKind.length} anzeigen`, 'st-more') : ''}
  `);
}

function overviewTabHTML(data){
  // Mit der Startseite „Heute“ steht dieselbe Karte schon dort.
  return (isNewViewOn('newHome') ? '' : nextPeriodCardHTML(data.stats, data.range))
    + keyFiguresHTML(data.stats, data.range)
    + typicalCycleCardHTML(data.stats, data.entries);
}

/* ---------- Zyklus ---------- */

function cycleLengthCardHTML({ stats, rows, range }){
  const visible = ui.allCycles ? rows : rows.slice(0, ROWS_DEFAULT);
  const typicalMax = Math.max(stats.avgCycleLength, range ? range.max : 0, ...visible.map(r => r.periodLength));
  // Erfassungslücken sollen die Skala nicht sprengen: alles über 125 % des
  // längsten normalen Zyklus wird abgeschnitten und gestreift dargestellt.
  const scaleMax = Math.round(typicalMax * 1.25);
  const longest = Math.max(...visible.map(r => r.cycleLength ?? Math.max(r.currentDay, r.periodLength)));
  const scale = Math.min(scaleMax, Math.max(typicalMax, longest));
  const pct = v => Math.min(100, v / scale * 100);

  const rowsHTML = visible.map(r => {
    const total = r.current ? Math.max(r.currentDay, r.periodLength) : r.cycleLength;
    const rest = pct(total) - pct(r.periodLength);
    const open = r.current && stats.hasPrediction && stats.avgCycleLength > total
      ? `<span class="pc-predicted" style="width:${pct(stats.avgCycleLength) - pct(total)}%"></span>` : '';
    return `
      <div class="pc-row">
        <span class="pc-label"><span class="pc-month">${monthOf(r.start)}</span><span class="pc-date">${fmtDateShort(parseISODate(r.start))}</span></span>
        <span class="pc-track">
          <span class="pc-period" style="width:${pct(r.periodLength)}%">${r.periodLength}</span>
          <span class="pc-rest${open ? ' pc-rest--open' : ''}${total > scale ? ' pc-rest--clipped' : ''}" style="width:${rest}%"></span>${open}
        </span>
        <span class="pc-value${r.current || r.isOutlier ? ' pc-value--muted' : ''}">${r.current ? `Tag ${r.currentDay}` : `${days(r.cycleLength)}${r.isOutlier ? ' *' : ''}`}</span>
      </div>
    `;
  }).join('');

  let title = 'Deine Zyklen';
  if (range) title = range.min === range.max
    ? `Dein Zyklus dauert ${days(range.min)}`
    : `Dein Zyklus dauert ${range.min} bis ${range.max} Tage`;
  const subtitle = stats.hasPrediction
    ? `Im Schnitt ${days(stats.avgCycleLength)}, davon ${days(stats.avgPeriodLength)} Periode`
    : 'Ab der zweiten Periode siehst du hier die Länge deiner Zyklen';
  return cardHTML('chart-periodCycle', title, subtitle, `
    <div class="st-legend">
      <span><i class="st-swatch" style="background:var(--color-period-text)"></i>Periode</span>
      <span><i class="st-swatch" style="background:var(--color-period-bg)"></i>restlicher Zyklus</span>
    </div>
    <div class="pc-list">${rowsHTML}</div>
    ${visible.some(r => r.isOutlier) ? '<p class="st-sub">* Vermutlich fehlt hier ein Eintrag. Zählt nicht zum Schnitt.</p>' : ''}
    ${rows.length > ROWS_DEFAULT ? actionBtn('allCycles', '', ui.allCycles ? 'Weniger anzeigen' : `Alle ${rows.length} anzeigen`, 'st-more') : ''}
  `);
}

function predictionCardHTML({ rows }){
  // Bei einer Erfassungslücke lag nicht die Vorhersage daneben, sie zählt nicht mit.
  const gaps = new Set(rows.filter(r => r.isOutlier).map(r => r.start));
  const items = computePredictionAccuracy(State.periods).items.filter(i => !gaps.has(i.start)).slice(-CYCLES_SHOWN);
  if (items.length < 3) return '';
  const hits = items.filter(i => Math.abs(i.diff) <= 1).length;
  const signed = diff => diff > 0 ? `+${diff}` : (diff < 0 ? `−${-diff}` : '0');
  return cardHTML('chart-predictionAccuracy', `${hits} von ${items.length} Vorhersagen trafen`, 'Getroffen heißt: höchstens einen Tag daneben', `
    <div class="st-hits">
      ${items.map(i => `
        <div><span class="${Math.abs(i.diff) <= 1 ? 'is-hit' : ''}">${signed(i.diff)}</span><small>${monthOf(formatISODate(addDays(parseISODate(i.start), i.actual)))}</small></div>
      `).join('')}
    </div>
    <p class="st-sub">+ heißt Tage später als vorhergesagt, − heißt früher</p>
  `);
}

function fertileCardHTML(stats){
  // Ist das Fenster in diesem Zyklus vorbei, zählt das nächste.
  const past = stats.hasPrediction && daysBetween(State.today, stats.fertileEnd) < 0;
  const shift = past ? daysBetween(stats.lastPeriodStart, stats.nextPeriodStart) : 0;
  const day = date => fmtDateReadable(addDays(date, shift));
  return cardHTML('stat-fertileWindow', past ? 'Nächstes fruchtbares Fenster' : 'Fruchtbares Fenster', '', `
    <div class="st-list">
      <div><span>Fruchtbare Tage</span><b>${day(stats.fertileStart)} bis ${day(stats.fertileEnd)}</b></div>
      <div><span>Eisprung</span><b>${day(stats.ovulationDate)}</b></div>
    </div>
    <p class="st-sub">Geschätzt aus deiner Zykluslänge, nicht zur Verhütung geeignet.</p>
  `);
}

function cycleTabHTML(data){
  return cycleLengthCardHTML(data) + predictionCardHTML(data) + fertileCardHTML(data.stats);
}

/* ---------- Beschwerden ---------- */

function painTrendCardHTML({ dayLogs }){
  const { cycles, trend } = computePainPerCycle(State.periods, dayLogs);
  if (!cycles.length) return '';
  const hasIntensity = cycles.some(c => c.max !== null);
  const metric = hasIntensity ? ui.painMetric : 'days';
  const shown = cycles.slice(-CYCLES_SHOWN);
  const valueOf = c => metric === 'days' ? c.days : c.max;
  const top = metric === 'days' ? Math.max(...shown.map(c => c.days), 1) : 10;

  const done = shown.filter(c => !c.current).map(valueOf).filter(v => v !== null);
  const min = Math.min(...done);
  const max = Math.max(...done);
  let title = metric === 'days' ? 'Schmerztage pro Zyklus' : 'Stärkster Schmerz pro Zyklus';
  if (done.length >= 2){
    const span = min === max ? String(min) : `${min} bis ${max}`;
    title = metric === 'days'
      ? `${span} ${max === 1 ? 'Schmerztag' : 'Schmerztage'} pro Zyklus`
      : `Stärkster Schmerz: ${span} von 10`;
  }
  const trendText = { more: 'Zuletzt mehr Schmerztage als in den drei Zyklen davor', less: 'Zuletzt weniger Schmerztage als in den drei Zyklen davor', same: 'Zuletzt etwa gleich viele Schmerztage wie davor' };
  const subtitle = metric === 'days' && trend ? trendText[trend] : 'So siehst du, ob es besser oder schlechter wird';

  return cardHTML('chart-painTrend', title, subtitle, `
    ${hasIntensity ? `<div class="st-chips">${actionBtn('painMetric', 'days', 'Tage', 'st-chip', metric === 'days')}${actionBtn('painMetric', 'max', 'Stärke', 'st-chip', metric === 'max')}</div>` : ''}
    <div class="st-columns">
      ${shown.map(c => {
        const v = valueOf(c);
        return `<div><b>${v ?? '–'}</b><i class="${c.current ? 'is-open' : ''}" style="height:${(v || 0) / top * 100}px"></i><span>${monthOf(c.start)}</span></div>`;
      }).join('')}
    </div>
    ${shown.some(c => c.current) ? '<p class="st-sub">Der helle Balken ist dein laufender Zyklus.</p>' : ''}
  `);
}

function daypartsCardHTML({ dayLogs }){
  const rows = computeDayparts(dayLogs, symptomCatalog()).slice(0, 8);
  if (!rows.length) return '';
  const max = Math.max(...rows.flatMap(r => r.counts));
  const phrases = ['morgens', 'mittags', 'abends', 'nachts'];
  // Nur deutliche Fälle in die Überschrift: mind. 3 Einträge, davon 60 % zur selben Tageszeit.
  const clear = rows
    .map(r => ({ label: r.label, total: r.total, part: r.counts.indexOf(Math.max(...r.counts)), top: Math.max(...r.counts) }))
    .filter(r => r.total >= 3 && r.top / r.total >= 0.6);
  const title = clear.length
    ? `${escapeAttr(clear[0].label)} meist ${phrases[clear[0].part]}`
    : 'Beschwerden nach Tageszeit';
  return cardHTML('chart-timeOfDayHeatmap', title, 'Wie oft zu welcher Tageszeit', `
    <div class="st-dayparts">
      <span></span>${['früh', ...phrases.slice(1)].map(p => `<span class="st-dayparts-head">${p}</span>`).join('')}
      ${rows.map(r => `
        <span class="st-dayparts-label">${escapeAttr(r.label)}</span>
        ${r.counts.map(n => `<span class="st-dayparts-cell">${n ? `${tintHTML(kindColor(r.kind), 0.12 + 0.4 * n / max)}<b>${n}</b>` : ''}</span>`).join('')}
      `).join('')}
    </div>
  `);
}

function correlationsCardHTML({ entries }){
  // Gute Stimmungen sind keine Beschwerde und bleiben hier außen vor.
  const good = new Set(moodCatalog().filter(m => m.valence > 0).map(m => 'mood:' + m.id));
  const pairs = computeCorrelations(entries.filter(e => !good.has(e.key)));
  if (!pairs.length) return '';
  return cardHTML('chart-correlations', 'Tritt oft zusammen auf', '', `
    <div class="st-list">
      ${pairs.map(c => `
        <div><b>${escapeAttr(c.a)}${c.type === 'sameDay' ? ' und ' : ', am Tag danach '}${escapeAttr(c.b)}</b><span>${c.joint} von ${c.base} Mal</span></div>
      `).join('')}
    </div>
  `);
}

function complaintsTabHTML(data){
  return painTrendCardHTML(data) + daypartsCardHTML(data) + correlationsCardHTML(data);
}

/* ---------- Stimmung ---------- */

function moodTabHTML({ dayLogs }){
  const { sections, dayCount, best } = computeMoodSections(State.periods, dayLogs, moodCatalog());
  if (!dayCount) return '';
  const labels = ['Periode', 'danach', 'Mitte', 'später', 'kurz davor'];
  const phrases = ['während der Periode', 'nach der Periode', 'in der Zyklusmitte', 'in der zweiten Zyklushälfte', 'kurz vor der Periode'];
  const max = Math.max(...sections.flatMap(s => [s.good, s.bad]));
  const height = n => `height:${n / max * 76}px`;
  const title = dayCount >= 6 && best !== null ? `Am besten geht es dir ${phrases[best]}` : 'Deine Stimmung im Zyklus';
  return cardHTML('chart-moodBalance', title, 'Tage mit guter und mit belasteter Stimmung', `
    <div class="st-mood">
      ${sections.map((s, i) => `
        <div>
          <span class="st-mood-good">${s.good ? `<b>${s.good}</b><i style="${height(s.good)}"></i>` : ''}</span>
          <span class="st-mood-bad">${s.bad ? `<i style="${height(s.bad)}"></i><b>${s.bad}</b>` : ''}</span>
          <span class="st-mood-label">${labels[i]}</span>
        </div>
      `).join('')}
    </div>
    <div class="st-legend">
      <span>${dotHTML('--color-mood')}gut</span>
      <span>${dotHTML('--color-mood-bad')}belastet</span>
    </div>
  `);
}

/* ---------- Zusammenbau ---------- */

const EMPTY_TEXTS = {
  ueberblick: 'Alle Karten sind ausgeblendet. In den Einstellungen kannst du sie wieder einblenden.',
  zyklus: 'Alle Karten sind ausgeblendet. In den Einstellungen kannst du sie wieder einblenden.',
  beschwerden: 'Trage im Kalender Schmerzen oder Symptome ein, dann siehst du hier, wann und wie oft sie auftreten.',
  stimmung: 'Trage im Kalender deine Stimmung ein. Nach dem ersten abgeschlossenen Zyklus siehst du hier, wann es dir gut geht.'
};

function bodyHTML(){
  if (!State.periods.length){
    return `
      <div class="placeholder-content">
        <p class="placeholder-title">Noch keine Daten</p>
        <p class="placeholder-text">Trage im Kalender den Start deiner Periode ein. Hier erscheinen dann Vorhersage, Zykluslänge und was für dich typisch ist.</p>
      </div>
    `;
  }
  const dayLogs = Array.from(State.dayLogs.values());
  const rows = computeCycleRows(State.periods, State.today);
  const data = {
    dayLogs, rows,
    stats: computeCycleStats(State.periods, State.today),
    range: cycleRange(rows),
    entries: flattenDayEntries(dayLogs, symptomCatalog(), moodCatalog())
  };
  const active = TABS.find(t => t.id === ui.tab);
  return `
    <div class="st-tabs" role="tablist" aria-label="Auswertung">
      ${TABS.map(t => `<button type="button" role="tab" data-action="tab" data-value="${t.id}" aria-selected="${t === active}">${t.label}</button>`).join('')}
    </div>
    <div class="stats-scroll" role="tabpanel" aria-label="${active.label}">
      ${active.html(data).trim() || emptyHTML(EMPTY_TEXTS[active.id])}
    </div>
  `;
}

function handleAction(action, value){
  if (action === 'tab') ui.tab = value;
  else if (action === 'kind'){ ui.kind = value; ui.openItem = null; ui.allItems = false; }
  else if (action === 'item') ui.openItem = ui.openItem === value ? '' : value;
  else if (action === 'allItems') ui.allItems = !ui.allItems;
  else if (action === 'allCycles') ui.allCycles = !ui.allCycles;
  else if (action === 'painMetric') ui.painMetric = value;
}

export function renderStatsView(){
  const app = document.getElementById('app');
  app.innerHTML = `
    <header class="app-header app-header-row">
      ${appLogoButtonHTML('appTitleBtnStats')}
      ${headerActionsHTML('Stats')}
    </header>
    ${bodyHTML()}
    ${bottomNavHTML('stats')}
  `;
  document.getElementById('appTitleBtnStats').onclick = () => goCalendarHome();
  wireHeaderActions('Stats');
  wireBottomNav();

  // Nach jeder Änderung wird neu gezeichnet: Scrollposition (außer beim Wechsel
  // der Unterseite) und Tastatur-Fokus bleiben dabei erhalten.
  const rerender = keepScroll => {
    const top = app.querySelector('.stats-scroll').scrollTop;
    renderStatsView();
    if (keepScroll) app.querySelector('.stats-scroll').scrollTop = top;
  };
  wireVisibilityLongPress(app, () => rerender(true));
  /** @type {NodeListOf<HTMLButtonElement>} */ (app.querySelectorAll('[data-action]')).forEach(btn => {
    btn.onclick = () => {
      const { action, value } = btn.dataset;
      handleAction(action, value);
      rerender(action !== 'tab');
      const same = /** @type {HTMLButtonElement[]} */ (Array.from(app.querySelectorAll('[data-action]')))
        .find(b => b.dataset.action === action && b.dataset.value === value);
      if (same) same.focus({ preventScroll: true });
    };
  });
}
