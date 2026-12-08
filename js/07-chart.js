import { State, isItemHidden, moodCatalog, symptomCatalog, wireVisibilityLongPress } from './02-state-theme.js';
import {
  PHASE_HEATMAP_COLUMNS, addDays, average, computeCorrelations, computeCycleRows, computeCycleStats,
  computeMoodBalance, computePainStats, computePeakWindow, computePhaseHeatmap, computePhaseOccurrenceStats,
  computePredictionAccuracy, computeRecurringPatterns, computeTimeOfDayMatrix, cyclePositionForDate,
  daysBetween, flattenDayEntries, flattenFieldOccurrences, median, parseISODate
} from './03-utils.js';
import { appLogoButtonHTML, bottomNavHTML, goCalendarHome, wireBottomNav } from './05-navigation.js';
import { goSettings } from './09-settings.js';
import { APP_DATA } from './data/app-data.js';

/* ---------------------------------------------------
   CHART / STATISTIK (zweiter Bottom-Nav-Tab)
   Auswertungen in drei Reitern (Zyklus, Beschwerden, Stimmung), alle als
   eigene SVG/HTML-Diagramme ohne externes Chart-Framework, passend zur
   "offlinefest"-Philosophie der App. Die Rechenlogik steckt komplett in
   03-utils.js; diese Datei kennt kein Storage-Detail, nur State.
   barChartSVG()/categoryBarChartSVG() etc. nutzt außerdem der PDF-Bericht
   (09-settings.js).
--------------------------------------------------- */

export function fmtDateShort(date){
  return date.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' });
}

export function fmtDaysAvg(value){
  return value.toFixed(1).replace('.', ',');
}

/** Baut ein horizontal scrollbares SVG-Balkendiagramm mit gestrichelter
    Ø-Linie. entries: [{ label, value }], barColorVar: CSS-Custom-Property
    (z.B. '--color-accent') für die Balkenfarbe.

    Skalierung bewusst NICHT am absoluten Maximum ausgerichtet: ein einzelner
    Ausreißer (z.B. eine monatelange Erfassungslücke, die als eine riesige
    "Zykluslänge" durchgeht) würde sonst alle normalen Balken auf wenige
    Pixel stauchen. Stattdessen richtet sich die Skala am Median aus; Balken,
    die die daraus resultierende Obergrenze überschreiten, werden oben
    gekappt und mit einer kleinen Bruchmarkierung („⁄⁄“) sichtbar als
    abgeschnitten markiert — die echte Zahl bleibt trotzdem als Label stehen. */
export function barChartSVG(entries, barColorVar, avgValue){
  const barWidth = 22;
  const gap = 16;
  const chartHeight = 120;
  const paddingTop = 22;
  const paddingBottom = 22;
  const svgHeight = paddingTop + chartHeight + paddingBottom;
  const svgWidth = entries.length * (barWidth + gap) + gap;

  const values = entries.map(e => e.value);
  const typical = Math.max(median(values) || 0, avgValue || 0);
  // Obergrenze der Skala: 1,6x des typischen Werts, mindestens aber das größte
  // nicht-ausreißende Vorkommen knapp über dem größten "normalen" Balken.
  const scaleMax = (typical * 1.6 || Math.max(...values, 1)) * 1.15;

  const bars = entries.map((e, i) => {
    const x = gap + i * (barWidth + gap);
    const rawHeight = (e.value / scaleMax) * chartHeight;
    const clipped = rawHeight > chartHeight;
    const barHeight = Math.min(rawHeight, chartHeight);
    const y = paddingTop + (chartHeight - barHeight);
    const breakMark = clipped
      ? `<line x1="${x - 2}" y1="${y + 6}" x2="${x + barWidth + 2}" y2="${y - 2}" class="chart-clip-mark"></line>
         <line x1="${x - 2}" y1="${y + 12}" x2="${x + barWidth + 2}" y2="${y + 4}" class="chart-clip-mark"></line>`
      : '';
    return `
      <rect x="${x}" y="${y}" width="${barWidth}" height="${Math.max(barHeight, 2)}" rx="6" style="fill:var(${barColorVar})"></rect>
      ${breakMark}
      <text x="${x + barWidth / 2}" y="${y - 6}" text-anchor="middle" class="chart-value-label">${e.value}</text>
      <text x="${x + barWidth / 2}" y="${paddingTop + chartHeight + 16}" text-anchor="middle" class="chart-axis-label">${e.label}</text>
    `;
  }).join('');

  const avgY = paddingTop + chartHeight - Math.min(avgValue / scaleMax, 1) * chartHeight;
  const avgLine = `<line x1="0" y1="${avgY}" x2="${svgWidth}" y2="${avgY}" class="chart-avg-line"></line>`;

  return `<svg class="chart-svg" viewBox="0 0 ${svgWidth} ${svgHeight}" width="${svgWidth}" height="${svgHeight}">${avgLine}${bars}</svg>`;
}

/** Einfaches Balkendiagramm für eine feste, kleine Kategorie-Anzahl (hier: die
    4 Zyklusphasen) — bewusst separat von barChartSVG() oben, da hier keine
    Zeitachse/Ø-Linie/Skalen-Kappung gebraucht wird, dafür mehrzeilige Labels. */
export function categoryBarChartSVG(entries, barColorVar){
  const barWidth = 46;
  const gap = 20;
  const chartHeight = 110;
  const paddingTop = 22;
  const paddingBottom = 36;
  const svgHeight = paddingTop + chartHeight + paddingBottom;
  const svgWidth = entries.length * (barWidth + gap) + gap;
  const maxValue = Math.max(...entries.map(e => e.value), 1);

  const bars = entries.map((e, i) => {
    const x = gap + i * (barWidth + gap);
    const barHeight = (e.value / maxValue) * chartHeight;
    const y = paddingTop + (chartHeight - barHeight);
    const labelHTML = e.label.split(' ').map((line, li) => `
      <text x="${x + barWidth / 2}" y="${paddingTop + chartHeight + 16 + li * 12}" text-anchor="middle" class="chart-axis-label">${line}</text>
    `).join('');
    return `
      <rect x="${x}" y="${y}" width="${barWidth}" height="${Math.max(barHeight, 2)}" rx="8" style="fill:var(${barColorVar})"></rect>
      <text x="${x + barWidth / 2}" y="${y - 6}" text-anchor="middle" class="chart-value-label">${e.value}</text>
      ${labelHTML}
    `;
  }).join('');

  return `<svg class="chart-svg" viewBox="0 0 ${svgWidth} ${svgHeight}" width="${svgWidth}" height="${svgHeight}">${bars}</svg>`;
}

/* ---------------------------------------------------
   TAGESVERLAUF (Heatmap + 24-Stunden-Gesamtverteilung)
   Zeigt, zu welcher Tageszeit welche Beschwerde auftritt. Datengrundlage:
   computeTimeOfDayMatrix() (03-utils.js), gespeist aus den automatisch
   erfassten Uhrzeiten jedes Eintrags.
--------------------------------------------------- */

/** Farbvariable je Eintragsart — dieselbe Zuordnung wie bei den Marker-Punkten
    im Kalender (dayMarkersHTML(), 04-calendar.js), damit sich die Bedeutung
    der Farben durch die ganze App zieht. */
function kindColorVar(kind){
  if (kind === 'pain') return '--color-pain';
  if (kind === 'symptom') return '--color-accent';
  return '--color-text-heading';
}

function kindLabel(kind){
  if (kind === 'pain') return 'Schmerz';
  if (kind === 'symptom') return 'Symptom';
  return 'Stimmung';
}

/** 'HH' -> '07 Uhr'-artige Kurzform fuer Achsen/Fliesstext. */
export function fmtHour(h){
  return String(h).padStart(2, '0') + ' Uhr';
}

/** Flaechendiagramm ueber 24 Stunden: wie viele Eintraege insgesamt fallen in
    welche Stunde. Sitzt als "Ueberblick" ueber der Heatmap — beantwortet die
    Frage "wann ist ueberhaupt am meisten los?", bevor es kategorienweise ins
    Detail geht. Bewusst mit weichem Farbverlauf und ohne Gitternetz, damit es
    ruhig wirkt und die Heatmap darunter der eigentliche Blickfang bleibt. */
export function hourlyAreaSVG(hourTotals){
  const width = 24 * 26;
  const height = 96;
  const paddingTop = 18;
  const paddingBottom = 22;
  const chartHeight = height - paddingTop - paddingBottom;
  const max = Math.max(...hourTotals, 1);
  const stepX = width / 23;

  const xFor = h => h * stepX;
  const yFor = v => paddingTop + chartHeight - (v / max) * chartHeight;

  const points = hourTotals.map((v, h) => ({ x: xFor(h), y: yFor(v), v, h }));
  // Glatte Kurve durch kubische Beziers zwischen den Stundenpunkten — wirkt
  // deutlich hochwertiger als ein Zickzack-Polygonzug bei 24 Stuetzstellen.
  let path = `M ${points[0].x} ${points[0].y}`;
  for (let i = 0; i < points.length - 1; i++){
    const p0 = points[i];
    const p1 = points[i + 1];
    const cx = (p0.x + p1.x) / 2;
    path += ` C ${cx} ${p0.y}, ${cx} ${p1.y}, ${p1.x} ${p1.y}`;
  }
  const baseline = paddingTop + chartHeight;
  const areaPath = `${path} L ${points[points.length - 1].x} ${baseline} L ${points[0].x} ${baseline} Z`;
  const gradId = 'hourGrad' + Math.random().toString(36).slice(2, 8);

  // Nur alle 6 Stunden beschriften — 24 Labels waeren auf Handy-Breite Matsch.
  const axisLabels = [0, 6, 12, 18].map(h =>
    `<text x="${xFor(h)}" y="${height - 6}" text-anchor="middle" class="chart-axis-label">${String(h).padStart(2, '0')}</text>`
  ).join('');

  const peakHour = hourTotals.indexOf(max);
  const peakMarker = `<circle cx="${xFor(peakHour)}" cy="${yFor(max)}" r="3.5" style="fill:var(--color-accent)"></circle>`;

  return `
    <svg class="chart-svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
      <defs>
        <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" style="stop-color:var(--color-accent);stop-opacity:0.30"></stop>
          <stop offset="100%" style="stop-color:var(--color-accent);stop-opacity:0"></stop>
        </linearGradient>
      </defs>
      <path d="${areaPath}" fill="url(#${gradId})" stroke="none"></path>
      <path d="${path}" fill="none" style="stroke:var(--color-accent)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"></path>
      ${peakMarker}
      ${axisLabels}
    </svg>
  `;
}

/** Die eigentliche Heatmap: eine Zeile je Kategorie, 24 Zellen je Zeile.
    Zell-Deckkraft skaliert mit der Haeufigkeit (relativ zum staerksten Wert
    ueber ALLE Zeilen, damit Zeilen untereinander vergleichbar bleiben statt
    jede fuer sich normalisiert zu sein). Leere Stunden bekommen eine sehr
    blasse Grundflaeche statt gar nichts, damit das Raster als Raster lesbar
    bleibt. Labels stehen links ausserhalb des scrollbaren Bereichs. */
export function timeOfDayHeatmapSVG(matrix){
  const cell = 22;
  const gap = 3;
  const rowHeight = cell + gap;
  const labelWidth = 116;
  const paddingTop = 20;
  const paddingBottom = 20;
  const gridWidth = 24 * (cell + gap);
  const width = labelWidth + gridWidth;
  const height = paddingTop + matrix.rows.length * rowHeight + paddingBottom;

  const hourHeaders = [0, 6, 12, 18].map(h =>
    `<text x="${labelWidth + h * (cell + gap) + cell / 2}" y="13" text-anchor="middle" class="chart-axis-label">${String(h).padStart(2, '0')}</text>`
  ).join('');

  const rowsHTML = matrix.rows.map((row, i) => {
    const y = paddingTop + i * rowHeight;
    const colorVar = kindColorVar(row.kind);
    const cells = row.hours.map((count, h) => {
      const x = labelWidth + h * (cell + gap);
      const opacity = count === 0 ? 0.06 : 0.20 + (count / matrix.maxCell) * 0.80;
      const title = count > 0 ? `<title>${row.label}, ${fmtHour(h)}: ${count}x</title>` : '';
      return `<rect x="${x}" y="${y}" width="${cell}" height="${cell}" rx="5" style="fill:var(${colorVar});opacity:${opacity.toFixed(2)}">${title}</rect>`;
    }).join('');
    return `
      <text x="0" y="${y + cell / 2 + 4}" class="heatmap-row-label">${row.label}</text>
      <text x="${labelWidth - 10}" y="${y + cell / 2 + 4}" text-anchor="end" class="heatmap-row-total">${row.total}</text>
      ${cells}
    `;
  }).join('');

  return `
    <svg class="chart-svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
      ${hourHeaders}
      ${rowsHTML}
    </svg>
  `;
}

/** Kurze, automatisch formulierte Einordnung unter der Heatmap: nennt die
    zwei am staerksten an eine Tageszeit gebundenen Kategorien. Nur Zeilen mit
    mindestens 3 Eintraegen UND einer erkennbaren Buendelung (>= 50% im
    3-Stunden-Fenster) werden erwaehnt — sonst waere die Aussage Zufall. */
function timeOfDayInsightHTML(matrix){
  const candidates = matrix.rows
    .filter(r => r.total >= 3)
    .map(r => ({ row: r, peak: computePeakWindow(r.hours) }))
    .filter(c => c.peak && c.peak.share >= 0.5)
    .sort((a, b) => b.peak.share - a.peak.share)
    .slice(0, 2);

  if (!candidates.length) return '';
  const parts = candidates.map(c =>
    `<strong>${c.row.label}</strong> meist gegen ${fmtHour(c.peak.peakHour)}`
  );
  return `<p class="chart-card-insight">${parts.join(' · ')}</p>`;
}

/** Legende fuer die drei Eintragsarten (Farbcodierung der Heatmap-Zeilen). */
function heatmapLegendHTML(matrix){
  const kinds = ['pain', 'symptom', 'mood'].filter(k => matrix.rows.some(r => r.kind === k));
  return `
    <div class="heatmap-legend">
      ${kinds.map(k => `
        <span class="heatmap-legend-item">
          <span class="heatmap-legend-dot" style="background:var(${kindColorVar(k)})"></span>${kindLabel(k)}
        </span>
      `).join('')}
    </div>
  `;
}

function chartCardHTML(id, title, subtitle, bodyHTML, avgLabel){
  if (isItemHidden(id)) return '';
  return `
    <div class="chart-card" data-vis-id="${id}">
      <div class="chart-card-header">
        <span class="chart-card-title">${title}</span>
        ${avgLabel ? `<span class="chart-card-avg">${avgLabel}</span>` : ''}
      </div>
      <p class="chart-card-subtitle">${subtitle}</p>
      <div class="chart-scroll-x">${bodyHTML}</div>
    </div>
  `;
}

function chartEmptyHTML(){
  return `
    <div class="placeholder-content">
      <p class="placeholder-title">Noch keine Daten</p>
      <p class="placeholder-text">Trage im Kalender deine erste Periode ein — hier erscheint dann der Verlauf von Periodendauer und Zykluslänge.</p>
    </div>
  `;
}

/* ---------------------------------------------------
   AUSWERTUNGEN (Reiter Zyklus / Beschwerden / Stimmung)
   Jede Karte trägt eine eigene data-vis-id (APP_DATA.VISIBILITY_GROUPS) und
   ist damit per langem Druck bzw. unter Einstellungen -> Sichtbare Bereiche
   ausblendbar. Reiter ohne sichtbare Karte verschwinden; bleibt nur einer
   übrig, entfällt die Reiterleiste ganz.
--------------------------------------------------- */

const SEGMENTS = [
  { id: 'zyklus', label: 'Zyklus' },
  { id: 'beschwerden', label: 'Beschwerden' },
  { id: 'stimmung', label: 'Stimmung' }
];
let activeSegment = 'zyklus';
let showAllCycles = false;
const CYCLE_ROWS_DEFAULT = 8;

const MONTHS_SHORT = ['Jan.', 'Feb.', 'März', 'Apr.', 'Mai', 'Juni', 'Juli', 'Aug.', 'Sep.', 'Okt.', 'Nov.', 'Dez.'];

function fmtWeekdayDate(date){
  return date.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' });
}

/** Gemeinsamer Rahmen der neuen Karten (gleicher Look wie chartCardHTML(),
    aber ohne horizontales Scrollen — die neuen Diagramme passen sich der
    Breite an). */
function analysisCardHTML(id, title, subtitle, bodyHTML, headerRight, insight){
  return `
    <div class="chart-card" data-vis-id="${id}">
      <div class="chart-card-header">
        <span class="chart-card-title">${title}</span>
        ${headerRight ? `<span class="chart-card-avg">${headerRight}</span>` : ''}
      </div>
      ${subtitle ? `<p class="chart-card-subtitle">${subtitle}</p>` : '<div class="chart-card-gap"></div>'}
      ${bodyHTML}
      ${insight ? `<p class="chart-card-insight chart-card-insight--bottom">${insight}</p>` : ''}
    </div>
  `;
}

function statPillsHTML(items){
  return `
    <div class="chart-stat-pills">
      ${items.map(i => `
        <div class="chart-stat-pill">
          <span class="chart-stat-pill-value">${i.value}</span>
          <span class="chart-stat-pill-label">${i.label}</span>
        </div>
      `).join('')}
    </div>
  `;
}

/* ---------- Zyklus: Periode & Zyklus (kombiniert) ---------- */

function periodCycleCardHTML(rows, stats){
  if (isItemHidden('chart-periodCycle') || !rows.length) return '';

  const done = rows.filter(r => !r.current);
  const clean = done.filter(r => !r.isOutlier);
  const periodValues = rows.map(r => r.periodLength);
  const cycleValues = clean.map(r => r.cycleLength);
  const avgPeriod = average(periodValues);
  const avgCycle = average(cycleValues);

  const pills = [{ value: fmtDaysAvg(avgPeriod) + ' T', label: 'Ø Periode' }];
  if (cycleValues.length){
    pills.push({ value: fmtDaysAvg(avgCycle) + ' T', label: 'Ø Zyklus' });
    const min = Math.min(...cycleValues);
    const max = Math.max(...cycleValues);
    pills.push({ value: min === max ? `${min} T` : `${min}–${max}`, label: 'Spanne' });
  }

  const visible = showAllCycles ? rows : rows.slice(0, CYCLE_ROWS_DEFAULT);
  const predicted = stats.hasPrediction ? stats.avgCycleLength : null;
  const typicalMax = Math.max(28, ...cycleValues, ...visible.map(r => r.current ? Math.max(r.currentDay, predicted || 0) : 0));
  // Ausreißer (z.B. Erfassungslücken) sollen die Skala nicht sprengen: alles
  // über 125 % des längsten normalen Werts wird abgeschnitten dargestellt.
  const scaleMax = Math.max(typicalMax, Math.min(Math.max(...visible.map(r => r.cycleLength || 0)), Math.round(typicalMax * 1.25)));
  const pct = v => Math.min(100, v / scaleMax * 100);

  const rowHTML = visible.map(r => {
    const start = parseISODate(r.start);
    const label = `<span class="pc-label"><span class="pc-month">${MONTHS_SHORT[start.getMonth()]}</span><span class="pc-date">${fmtDateShort(start)}</span></span>`;
    const periodPart = `<span class="pc-period" style="width:${pct(r.periodLength)}%">${r.periodLength}</span>`;
    let rest = '';
    let value = '';
    if (r.current){
      const elapsed = Math.max(0, r.currentDay - r.periodLength);
      rest = `<span class="pc-rest pc-rest--open" style="width:${pct(elapsed)}%"></span>`;
      if (predicted && predicted > Math.max(r.currentDay, r.periodLength)){
        rest += `<span class="pc-predicted" style="width:${pct(predicted - Math.max(r.currentDay, r.periodLength))}%"></span>`;
      }
      value = `<span class="pc-value pc-value--current">Tag ${r.currentDay}</span>`;
    } else {
      const clipped = r.cycleLength > scaleMax;
      rest = `<span class="pc-rest${clipped ? ' pc-rest--clipped' : ''}" style="width:${pct(r.cycleLength) - pct(r.periodLength)}%"></span>`;
      value = `<span class="pc-value${r.isOutlier ? ' pc-value--outlier' : ''}"${r.isOutlier ? ' title="Ausreißer, nicht im Ø"' : ''}>${r.cycleLength} T</span>`;
    }
    const avgLine = cycleValues.length ? `<span class="pc-avg" style="left:${pct(avgCycle)}%"></span>` : '';
    return `<div class="pc-row">${label}<span class="pc-track">${periodPart}${rest}${avgLine}</span>${value}</div>`;
  }).join('');

  const toggle = rows.length > CYCLE_ROWS_DEFAULT
    ? `<button type="button" class="chart-more-btn" id="periodCycleToggle">${showAllCycles ? 'Weniger anzeigen' : `Alle ${rows.length} Zyklen`}</button>`
    : '';

  const legend = `
    <div class="heatmap-legend chart-legend-top">
      <span class="heatmap-legend-item"><span class="pc-swatch" style="background:var(--color-period-text)"></span>Periode</span>
      <span class="heatmap-legend-item"><span class="pc-swatch pc-swatch--rest"></span>Zyklus</span>
      ${cycleValues.length ? '<span class="heatmap-legend-item"><span class="pc-swatch pc-swatch--avg"></span>Ø</span>' : ''}
    </div>
  `;

  const outlierCount = done.length - clean.length;
  let insight = '';
  if (periodValues.length >= 3 && cycleValues.length >= 3){
    const pMin = Math.min(...periodValues);
    const pMax = Math.max(...periodValues);
    insight = `Periode ${pMin === pMax ? pMin : pMin + '–' + pMax} Tage, Zyklus ${Math.min(...cycleValues)}–${Math.max(...cycleValues)} Tage`;
    if (outlierCount) insight += ` · ${outlierCount} Ausreißer nicht im Ø`;
  }

  return analysisCardHTML('chart-periodCycle', 'Periode &amp; Zyklus', '',
    statPillsHTML(pills) + legend + `<div class="pc-list">${rowHTML}</div>` + toggle, '', insight);
}

/* ---------- Zyklus: Zyklen im Vergleich ---------- */

function cycleCompareCardHTML(rows, entries, predicted, patterns){
  if (isItemHidden('chart-cycleCompare') || !entries.length || rows.length < 2) return '';
  const sortedPeriods = [...State.periods].sort((a, b) => a.start.localeCompare(b.start));
  const visible = rows.slice(0, CYCLE_ROWS_DEFAULT);

  // Je Zyklus und Tag die "wichtigste" Eintragsart (Schmerz vor Symptom vor Stimmung).
  const rank = { pain: 3, symptom: 2, mood: 1 };
  const marks = new Map();
  entries.forEach(e => {
    const pos = cyclePositionForDate(e.iso, sortedPeriods);
    if (!pos) return;
    const key = sortedPeriods[pos.cycleIndex].start + '|' + pos.cycleDay;
    if (!marks.has(key) || rank[e.kind] > rank[marks.get(key)]) marks.set(key, e.kind);
  });

  const lengths = visible.map(r => r.current ? Math.max(r.currentDay, predicted || 0) : (r.isOutlier ? 0 : r.cycleLength));
  const days = Math.min(45, Math.max(28, ...lengths));
  const labelW = 40;
  const step = 8;
  const cellW = 6.5;
  const rowH = 22;
  const gapY = 5;
  const width = labelW + days * step;
  const height = visible.length * (rowH + gapY) + 16;

  const rowsSVG = visible.map((r, i) => {
    const y = i * (rowH + gapY);
    const start = parseISODate(r.start);
    const len = r.current ? r.currentDay : r.cycleLength;
    let cells = '';
    for (let d = 1; d <= days; d++){
      const x = labelW + (d - 1) * step;
      if (d <= len){
        const cls = d <= r.periodLength ? 'cc-cell cc-cell--period' : 'cc-cell';
        cells += `<rect x="${x}" y="${y}" width="${cellW}" height="${rowH}" rx="1.5" class="${cls}"></rect>`;
        const kind = marks.get(r.start + '|' + d);
        if (kind) cells += `<circle cx="${x + cellW / 2}" cy="${y + rowH / 2}" r="2.6" style="fill:var(${kindColorVar(kind)})"></circle>`;
      } else if (r.current && predicted && d <= predicted){
        cells += `<rect x="${x + 0.5}" y="${y + 0.5}" width="${cellW - 1}" height="${rowH - 1}" rx="1.5" class="cc-cell--predicted"></rect>`;
      }
    }
    if (len > days){
      cells += `<text x="${width - 1}" y="${y + rowH / 2 + 3}" text-anchor="end" class="chart-axis-label">›</text>`;
    }
    return `
      <text x="0" y="${y + 9}" class="cc-label">${MONTHS_SHORT[start.getMonth()]}</text>
      <text x="0" y="${y + 19}" class="chart-axis-label">${r.current ? 'läuft' : r.cycleLength + ' T'}</text>
      ${cells}
    `;
  }).join('');

  const axis = [1, 7, 14, 21, 28, 35, 42].filter(d => d <= days).map(d =>
    `<text x="${labelW + (d - 1) * step + cellW / 2}" y="${height - 3}" text-anchor="middle" class="chart-axis-label">${d}</text>`
  ).join('');

  const kinds = ['pain', 'symptom', 'mood'].filter(k => entries.some(e => e.kind === k));
  const legend = `
    <div class="heatmap-legend chart-legend-top">
      <span class="heatmap-legend-item"><span class="pc-swatch" style="background:var(--color-period-bg)"></span>Periode</span>
      ${kinds.map(k => `<span class="heatmap-legend-item"><span class="heatmap-legend-dot" style="background:var(${kindColorVar(k)})"></span>${kindLabel(k)}</span>`).join('')}
    </div>
  `;

  const first = patterns[0];
  const insight = first ? `${first.label} ${patternWhenText(first)}` : '';

  return analysisCardHTML('chart-cycleCompare', 'Zyklen im Vergleich', 'Jede Zeile ein Zyklus, ab Periodenbeginn',
    legend + `<svg class="chart-svg chart-svg--fluid" viewBox="0 0 ${width} ${height}" role="img" aria-label="Zyklen im Vergleich">${rowsSVG}${axis}</svg>`,
    '', insight);
}

/* ---------- Zyklus: Vorhersage-Treffer ---------- */

function predictionCardHTML(accuracy){
  if (isItemHidden('chart-predictionAccuracy') || accuracy.items.length < 3) return '';
  const items = accuracy.items.slice(-6);
  const bubbles = items.map(it => {
    const start = parseISODate(it.start);
    const clamped = Math.max(-4, Math.min(4, it.diff));
    const cls = Math.abs(it.diff) <= 1 ? 'pa-bubble pa-bubble--hit' : 'pa-bubble';
    const text = it.diff > 0 ? '+' + it.diff : String(it.diff);
    return `
      <div class="pa-col">
        <span class="pa-slot"><span class="${cls}" style="top:${50 - clamped * 8.5}%" title="vorhergesagt ${it.predicted} T, tatsächlich ${it.actual} T">${text}</span></span>
        <span class="pa-label">${MONTHS_SHORT[start.getMonth()]}</span>
      </div>
    `;
  }).join('');
  const hits = accuracy.items.filter(it => Math.abs(it.diff) <= 1).length;
  const insight = `${hits} von ${accuracy.items.length} Zyklen auf ± 1 Tag genau`;
  return analysisCardHTML('chart-predictionAccuracy', 'Vorhersage-Treffer',
    'Tage, die die Periode früher (−) oder später (+) kam',
    `<div class="pa-chart"><span class="pa-zero"></span>${bubbles}</div>`,
    `Ø ± ${fmtDaysAvg(accuracy.avgAbsDiff)} T`, insight);
}

/* ---------- Beschwerden: wiederkehrende Muster ---------- */

function rangeText(from, to){
  return from === to ? String(from) : `${from}–${to}`;
}

function patternWhenText(p){
  return p.anchor !== 'end'
    ? `meist an Tag ${rangeText(p.from, p.to)}`
    : (p.to === 0 ? 'meist direkt vor der Periode' : `meist ${rangeText(Math.max(p.from, 1), p.to)} Tage vor der Periode`);
}

function patternsCardHTML(patternResult, stats){
  if (isItemHidden('chart-patterns') || !patternResult.patterns.length) return '';
  const today = State.today;
  const next = stats.nextPeriodStart || null;

  const rowsHTML = patternResult.patterns.slice(0, 6).map(p => {
    const badge = p.anchor === 'end' ? `−${Math.max(p.to, 1)}` : `T${p.from}`;
    let soon = '';
    if (next){
      if (p.anchor === 'end'){
        const winStart = addDays(next, -p.to);
        const winEnd = addDays(next, -p.from);
        const untilStart = daysBetween(today, winStart);
        if (untilStart <= 0 && daysBetween(today, winEnd) >= 0) soon = 'jetzt typisch';
        else if (untilStart > 0 && untilStart <= 10) soon = `ab ca. ${fmtWeekdayDate(winStart)}`;
      } else if (p.anchor === 'mid'){
        const winStart = addDays(stats.lastPeriodStart, p.from - 1);
        const winEnd = addDays(stats.lastPeriodStart, p.to - 1);
        const untilStart = daysBetween(today, winStart);
        if (untilStart <= 0 && daysBetween(today, winEnd) >= 0) soon = 'jetzt typisch';
        else if (untilStart > 0 && untilStart <= 10) soon = `ab ca. ${fmtWeekdayDate(winStart)}`;
      } else {
        const untilNext = daysBetween(today, next);
        if (untilNext > 0 && untilNext <= 10) soon = `mit der Periode, ca. ${fmtWeekdayDate(next)}`;
      }
    }
    return `
      <div class="pt-row">
        <span class="pt-badge pt-badge--${p.kind}">${badge}</span>
        <span class="pt-text">
          <span class="pt-label">${p.label}</span>
          <span class="pt-sub">in ${p.hits} von ${p.cycleCount} Zyklen · ${patternWhenText(p).replace('meist ', '')}</span>
          ${soon ? `<span class="pt-soon">${soon}</span>` : ''}
        </span>
      </div>
    `;
  }).join('');

  return analysisCardHTML('chart-patterns', 'Wiederkehrende Muster', '',
    `<div class="pt-list">${rowsHTML}</div>`, '', '');
}

/* ---------- Beschwerden: nach Zyklusabschnitt ---------- */

const PHASE_PHRASES = ['während der Periode', 'in der Follikelphase', 'im fruchtbaren Fenster', 'in der Lutealphase', 'kurz vor der Periode'];

function phaseHeatmapCardHTML(heatmap){
  if (isItemHidden('chart-phaseHeatmap') || !heatmap.rows.length) return '';
  const header = `<span></span>${PHASE_HEATMAP_COLUMNS.map(c => `<span class="ph-col">${c}</span>`).join('')}`;
  const rowsHTML = heatmap.rows.map(r => `
    <span class="ph-label">${r.label}</span>
    ${r.shares.map((s, i) => `<span class="ph-cell" title="${r.label}, ${PHASE_HEATMAP_COLUMNS[i]}: ${r.counts[i]} Tage"><span style="background:var(${kindColorVar(r.kind)});opacity:${(0.07 + s * 0.88).toFixed(2)}"></span></span>`).join('')}
  `).join('');

  const strongest = [...heatmap.rows].filter(r => r.total >= 3).sort((a, b) => b.peakShare - a.peakShare)[0];
  const insight = strongest && strongest.peakShare >= 0.5
    ? `${strongest.label} zu ${Math.round(strongest.peakShare * 100)} % ${PHASE_PHRASES[strongest.peak]}`
    : '';

  return analysisCardHTML('chart-phaseHeatmap', 'Beschwerden nach Zyklusabschnitt', 'Je dunkler, desto häufiger',
    `<div class="ph-grid">${header}${rowsHTML}</div>`, '', insight);
}

/* ---------- Beschwerden: Zusammenhänge ---------- */

function correlationsCardHTML(correlations){
  if (isItemHidden('chart-correlations') || !correlations.length) return '';
  const rowsHTML = correlations.map(c => c.type === 'sameDay'
    ? `<div class="cr-row"><span class="pt-label">${c.a} + ${c.b}</span><span class="pt-sub">an ${c.joint} von ${c.base} Tagen gemeinsam</span></div>`
    : `<div class="cr-row"><span class="pt-label">${c.a} → am Folgetag ${c.b}</span><span class="pt-sub">in ${c.joint} von ${c.base} Fällen</span></div>`
  ).join('');
  return analysisCardHTML('chart-correlations', 'Zusammenhänge', '', `<div class="pt-list">${rowsHTML}</div>`, '', '');
}

/* ---------- Stimmung: Bilanz über den Zyklus ---------- */

function cyclePartPhrase(bin, binCount){
  const pos = (bin + 0.5) / binCount;
  if (pos < 0.2) return 'am Zyklusanfang';
  if (pos < 0.4) return 'in der ersten Hälfte';
  if (pos < 0.6) return 'um die Zyklusmitte';
  if (pos < 0.8) return 'in der zweiten Hälfte';
  return 'kurz vor der Periode';
}

function moodBalanceCardHTML(balance){
  if (isItemHidden('chart-moodBalance') || balance.dayCount < 6 || balance.filledBins < 4) return '';
  const w = 300;
  const h = 130;
  const top = 12;
  const plotH = 92;
  const n = balance.values.length;
  const plotW = w - 70;
  const xFor = i => 10 + (i + 0.5) * (plotW / n);
  const yFor = v => top + (1 - (v + 1) / 2) * plotH;
  const pts = balance.values.map((v, i) => v === null ? null : { x: xFor(i), y: yFor(v), v });
  const valid = pts.filter(Boolean);
  const path = valid.map((p, i) => `${i ? 'L' : 'M'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const zeroY = yFor(0);
  const dots = valid.map(p => `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.5" style="fill:var(--color-accent)"></circle>`).join('');

  const svg = `
    <svg class="chart-svg chart-svg--fluid" viewBox="0 0 ${w} ${h}" role="img" aria-label="Stimmungsbilanz über den Zyklus">
      <rect x="0" y="${top}" width="${plotW / n + 10}" height="${plotH}" class="mb-period"></rect>
      <line x1="0" y1="${zeroY}" x2="${plotW + 20}" y2="${zeroY}" class="chart-avg-line"></line>
      <text x="${w - 2}" y="${top + 9}" text-anchor="end" class="chart-axis-label">gut</text>
      <text x="${w - 2}" y="${zeroY + 3}" text-anchor="end" class="chart-axis-label">neutral</text>
      <text x="${w - 2}" y="${top + plotH - 2}" text-anchor="end" class="chart-axis-label">belastend</text>
      <path d="${path}" fill="none" style="stroke:var(--color-accent)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"></path>
      ${dots}
      <text x="2" y="${h - 4}" class="chart-axis-label">Periodenbeginn</text>
      <text x="${10 + plotW / 2}" y="${h - 4}" text-anchor="middle" class="chart-axis-label">Mitte</text>
      <text x="${plotW + 10}" y="${h - 4}" text-anchor="end" class="chart-axis-label">vor Periode</text>
    </svg>
  `;
  const insight = balance.best !== balance.worst
    ? `Am besten ${cyclePartPhrase(balance.best, n)} · am schwersten ${cyclePartPhrase(balance.worst, n)}`
    : '';
  return analysisCardHTML('chart-moodBalance', 'Stimmungsbilanz', 'Gute minus belastende Stimmungen, nach Lage im Zyklus',
    svg, `${balance.dayCount} Tage`, insight);
}

/* ---------- Bisherige Diagramme (Beschwerden/Stimmung) ---------- */

function legacyComplaintCardsHTML(dayLogsArray){
  const painStats = computePainStats(State.periods, dayLogsArray);
  const cards = { beschwerden: '', stimmung: '' };

  const todMatrix = computeTimeOfDayMatrix(dayLogsArray, symptomCatalog(), moodCatalog());
  if (todMatrix.totalEntries && !isItemHidden('chart-hourlyTotals')){
    const peakHour = todMatrix.hourTotals.indexOf(Math.max(...todMatrix.hourTotals));
    cards.beschwerden += `
      <div class="chart-card" data-vis-id="chart-hourlyTotals">
        <div class="chart-card-header">
          <span class="chart-card-title">Tagesverlauf</span>
          <span class="chart-card-avg">${todMatrix.totalEntries} Einträge</span>
        </div>
        <p class="chart-card-subtitle">Wann über den Tag verteilt du Beschwerden erfasst hast</p>
        <p class="chart-card-insight">Schwerpunkt gegen ${fmtHour(peakHour)}</p>
        <div class="chart-scroll-x">${hourlyAreaSVG(todMatrix.hourTotals)}</div>
      </div>
    `;
  }
  if (todMatrix.rows.length && !isItemHidden('chart-timeOfDayHeatmap')){
    cards.beschwerden += `
      <div class="chart-card" data-vis-id="chart-timeOfDayHeatmap">
        <div class="chart-card-header">
          <span class="chart-card-title">Was tritt wann auf?</span>
        </div>
        <p class="chart-card-subtitle">Je dunkler die Zelle, desto häufiger zu dieser Uhrzeit</p>
        ${timeOfDayInsightHTML(todMatrix)}
        ${heatmapLegendHTML(todMatrix)}
        <div class="chart-scroll-x">${timeOfDayHeatmapSVG(todMatrix)}</div>
      </div>
    `;
  }

  const phaseCard = (id, title, subtitle, isoList, colorVar) => {
    if (!isoList.length || isItemHidden(id)) return '';
    const st = computePhaseOccurrenceStats(State.periods, isoList);
    const entries = Object.entries(st.counts).map(([label, value]) => ({ label, value }));
    return `
      <div class="chart-card" data-vis-id="${id}">
        <div class="chart-card-header"><span class="chart-card-title">${title}</span></div>
        <p class="chart-card-subtitle">${subtitle}</p>
        ${st.dominant ? `<p class="chart-card-insight">Am häufigsten in: ${st.dominant}</p>` : ''}
        <div class="chart-scroll-x">${categoryBarChartSVG(entries, colorVar)}</div>
      </div>
    `;
  };

  if (painStats.totalCount){
    cards.beschwerden += phaseCard('chart-painPhase', 'Schmerzen nach Zyklusphase', 'Wie viele Schmerz-Einträge in welche Phase fallen', painStats.entries.map(e => e.iso), '--color-pain');
  }
  const hasTimeData = Object.values(painStats.byTimeOfDay).some(v => v > 0);
  if (hasTimeData && !isItemHidden('chart-painTimeOfDay')){
    const timeEntries = APP_DATA.PAIN_TIME_OF_DAY.map(t => ({ label: t.label, value: painStats.byTimeOfDay[t.id] || 0 }));
    cards.beschwerden += `
      <div class="chart-card" data-vis-id="chart-painTimeOfDay">
        <div class="chart-card-header"><span class="chart-card-title">Schmerzen nach Tageszeit</span></div>
        <p class="chart-card-subtitle">Wann Schmerz-Einträge im Detailgrad "Detailliert" erfasst wurden</p>
        <div class="chart-scroll-x">${categoryBarChartSVG(timeEntries, '--color-pain')}</div>
      </div>
    `;
  }
  cards.beschwerden += phaseCard('chart-symptomsByPhase', 'Symptome nach Zyklusphase', 'Wie oft erfasste Symptome in welche Phase fallen', flattenFieldOccurrences(dayLogsArray, 'symptoms'), '--color-accent');
  cards.stimmung += phaseCard('chart-moodsByPhase', 'Stimmung nach Zyklusphase', 'Wie oft erfasste Stimmungen in welche Phase fallen', flattenFieldOccurrences(dayLogsArray, 'moods'), '--color-text-heading');
  return cards;
}

/* ---------- Zusammenbau ---------- */

function chartBodyHTML(){
  if (!State.periods.length) return chartEmptyHTML();

  const stats = computeCycleStats(State.periods, State.today);
  const dayLogsArray = Array.from(State.dayLogs.values());
  const entries = flattenDayEntries(dayLogsArray, symptomCatalog(), moodCatalog());
  const rows = computeCycleRows(State.periods, State.today);
  const patterns = computeRecurringPatterns(State.periods, entries);
  const predicted = stats.hasPrediction ? stats.avgCycleLength : null;
  const legacy = legacyComplaintCardsHTML(dayLogsArray);

  const segmentHTML = {
    zyklus: periodCycleCardHTML(rows, stats)
      + cycleCompareCardHTML(rows, entries, predicted, patterns.patterns)
      + predictionCardHTML(computePredictionAccuracy(State.periods)),
    beschwerden: patternsCardHTML(patterns, stats)
      + phaseHeatmapCardHTML(computePhaseHeatmap(State.periods, entries))
      + correlationsCardHTML(computeCorrelations(entries))
      + legacy.beschwerden,
    stimmung: moodBalanceCardHTML(computeMoodBalance(State.periods, dayLogsArray, moodCatalog()))
      + legacy.stimmung
  };

  const available = SEGMENTS.filter(s => segmentHTML[s.id].trim());
  if (!available.length){
    return `<div class="chart-view-scroll"><p class="chart-all-hidden">Alle Diagramme sind ausgeblendet.</p></div>`;
  }
  if (!available.some(s => s.id === activeSegment)) activeSegment = available[0].id;

  const segmentBar = available.length > 1
    ? `<div class="chart-segments" role="tablist">${available.map(s => `
        <button type="button" role="tab" class="chart-segment${s.id === activeSegment ? ' is-active' : ''}" data-segment="${s.id}" aria-selected="${s.id === activeSegment}">${s.label}</button>
      `).join('')}</div>`
    : '';

  return `<div class="chart-view-scroll">${segmentBar}${segmentHTML[activeSegment]}</div>`;
}

export function renderChartView(){
  const app = document.getElementById('app');
  const prevScroll = app.querySelector('.chart-view-scroll');
  const keepScroll = prevScroll && app.dataset.view === 'chart' ? prevScroll.scrollTop : 0;
  app.innerHTML = `
    <header class="app-header app-header-row">
      ${appLogoButtonHTML('appTitleBtnChart')}
      <button type="button" class="header-icon-btn" id="settingsBtnChart" aria-label="Einstellungen">${APP_DATA.ICONS.SETTINGS}</button>
    </header>
    ${chartBodyHTML()}
    ${bottomNavHTML('chart')}
  `;
  app.dataset.view = 'chart';
  document.getElementById('appTitleBtnChart').onclick = () => goCalendarHome();
  document.getElementById('settingsBtnChart').onclick = () => goSettings();
  wireBottomNav();
  wireVisibilityLongPress(app, renderChartView);

  /** @type {NodeListOf<HTMLButtonElement>} */ (app.querySelectorAll('.chart-segment')).forEach(btn => {
    btn.onclick = () => {
      activeSegment = btn.dataset.segment;
      renderChartView();
      const scroller = app.querySelector('.chart-view-scroll');
      if (scroller) scroller.scrollTop = 0;
    };
  });
  const toggle = document.getElementById('periodCycleToggle');
  if (toggle) toggle.onclick = () => { showAllCycles = !showAllCycles; renderChartView(); };

  const scroller = app.querySelector('.chart-view-scroll');
  if (scroller && keepScroll) scroller.scrollTop = keepScroll;

  // Breite Diagramme (Tagesverlauf) standardmäßig ans rechte Ende scrollen.
  document.querySelectorAll('.chart-scroll-x').forEach(el => { el.scrollLeft = el.scrollWidth; });
}
