import { median } from './03-utils.js';

/* ---------------------------------------------------
   DIAGRAMM-BAUSTEINE für den PDF-Bericht (09-settings.js) und Zahlen-/
   Datumsformate, die auch die Auswertung (08-stats-progress.js) nutzt.
   Eigene SVGs ohne externes Chart-Framework, damit die App offline läuft.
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
  if (kind === 'symptom') return '--color-symptom';
  return '--color-text-heading';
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
