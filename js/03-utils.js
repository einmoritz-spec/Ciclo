import { APP_DATA } from './data/app-data.js';

/**
 * @typedef {import('./types.js').Period} Period
 * @typedef {import('./types.js').DayLog} DayLog
 * @typedef {import('./types.js').CycleStats} CycleStats
 */

/* ---------------------------------------------------
   Utils (Datum)
   Reine Helferfunktionen, kein State, kein DOM-Rendering.
--------------------------------------------------- */
function pad2(n){ return n < 10 ? '0' + n : String(n); }

/** Date -> 'YYYY-MM-DD' (lokale Zeit, keine UTC-Verschiebung)
    @param {Date} date
    @returns {string} */
export function formatISODate(date){
  return date.getFullYear() + '-' + pad2(date.getMonth() + 1) + '-' + pad2(date.getDate());
}

/** 'YYYY-MM-DD' -> Date (lokale Zeit, 00:00 Uhr)
    @param {string} iso
    @returns {Date} */
export function parseISODate(iso){
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function isSameDay(a, b){
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}
/** @param {Date} date @returns {boolean} */
export function isToday(date){ return isSameDay(date, new Date()); }

/** @param {Date} date @param {number} n @returns {Date} */
export function addDays(date, n){
  const d = new Date(date);
  d.setDate(d.getDate() + n);
  return d;
}

/** Ganzzahlige Differenz in Tagen (b - a), unabhängig von Uhrzeit/Zeitumstellung
    @param {Date} a @param {Date} b @returns {number} */
export function daysBetween(a, b){
  const msPerDay = 24 * 60 * 60 * 1000;
  const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((utcB - utcA) / msPerDay);
}

/* ---------------------------------------------------
   Farb-Generator für "Eigene Farbe" (5. Theme-Option, siehe customPaletteHTML()
   in 09-settings.js). Aus einer einzigen, aus einer kuratierten Palette
   gewählten Basisfarbe (APP_DATA.EARTHY_PALETTE) wird per HSL-Rechnung ein
   komplettes Hell/Dunkel-Variablenpaar abgeleitet — dieselbe Struktur wie bei
   den vier festen APP_DATA.THEME_PRESETS, nur automatisch statt von Hand
   abgestimmt.
--------------------------------------------------- */
function clampNum(v, min, max){ return Math.min(max, Math.max(min, v)); }

export function hexToRgb(hex){
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map(c => c + c).join('') : clean;
  const bigint = parseInt(full, 16);
  return { r: (bigint >> 16) & 255, g: (bigint >> 8) & 255, b: bigint & 255 };
}

export function rgbToHex(r, g, b){
  const toHex = n => clampNum(Math.round(n), 0, 255).toString(16).padStart(2, '0');
  return '#' + toHex(r) + toHex(g) + toHex(b);
}

function rgbToHsl(r, g, b){
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0, s = 0;
  if (max !== min){
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max){
      case r: h = (g - b) / d + (g < b ? 6 : 0); break;
      case g: h = (b - r) / d + 2; break;
      default: h = (r - g) / d + 4;
    }
    h *= 60;
  }
  return { h, s: s * 100, l: l * 100 };
}

function hslToRgb(h, s, l){
  h = ((h % 360) + 360) % 360;
  s = clampNum(s, 0, 100) / 100;
  l = clampNum(l, 0, 100) / 100;
  if (s === 0){
    const v = Math.round(l * 255);
    return { r: v, g: v, b: v };
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hue2rgb = (pp, qq, t) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return pp + (qq - pp) * 6 * t;
    if (t < 1 / 2) return qq;
    if (t < 2 / 3) return pp + (qq - pp) * (2 / 3 - t) * 6;
    return pp;
  };
  const hk = h / 360;
  return {
    r: Math.round(hue2rgb(p, q, hk + 1 / 3) * 255),
    g: Math.round(hue2rgb(p, q, hk) * 255),
    b: Math.round(hue2rgb(p, q, hk - 1 / 3) * 255)
  };
}

export function hexToHsl(hex){
  const { r, g, b } = hexToRgb(hex);
  return rgbToHsl(r, g, b);
}

export function hslToHex(h, s, l){
  const { r, g, b } = hslToRgb(h, s, l);
  return rgbToHex(r, g, b);
}

/** Kontrast zweier Farben nach WCAG (1 bis 21). Für normale Schrift sind
    mindestens 4,5 nötig. */
export function contrastRatio(hexA, hexB){
  const luminance = hex => {
    const { r, g, b } = hexToRgb(hex);
    const [lr, lg, lb] = [r, g, b].map(v => {
      const c = v / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
  };
  const a = luminance(hexA);
  const b = luminance(hexB);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/** Graue Nebenschrift im Hell-Modus: so hell wie möglich, aber auf dem
    Seitenhintergrund (dunkler als die weißen Karten) noch gut lesbar. */
function readableMuted(h, s, bgHex){
  let l = 58;
  while (l > 20 && contrastRatio(hslToHex(h, s, l), bgHex) < 4.6) l -= 1;
  return hslToHex(h, s, l);
}

/** Leitet aus einer Basisfarbe (hex) ein komplettes Hell/Dunkel-Variablenpaar
    ab — dieselben 13 CSS-Custom-Properties wie jedes feste Farbthema in
    APP_DATA.THEME_PRESETS. Grundidee: Farbton (h) der Basisfarbe bleibt
    überall erhalten, nur Sättigung/Helligkeit werden je Rolle angepasst
    (dunkler/entsättigter Header, sehr helle/entsättigte Fläche, kräftigerer
    Akzent, ...). Perioden-Ton (period-bg/-text) nutzt einen um +25° gedrehten,
    wärmeren Farbton (wirkt wie ein eigenständiger, aber verwandter Sand-/
    Terracotta-Ton), Schmerz-Ton (pain) einen um +150° gedrehten, deutlich
    abgesetzten Kontrastton — beides analog zur Systematik der festen Themen. */
export function generateEarthyTheme(baseHex){
  const { h, s } = hexToHsl(baseHex);
  const warmHue = (h + 25) % 360;
  const painHue = (h + 150) % 360;

  const bg = hslToHex(h, clampNum(s * 0.35, 8, 22), 93);

  const light = {
    '--color-header-bg': hslToHex(h, clampNum(s * 0.55, 12, 30), 15),
    '--color-header-text': '#FFFFFF',
    '--color-brand': hslToHex(h, clampNum(s * 0.6, 20, 45), 74),
    '--color-bg': bg,
    '--color-surface': '#FFFFFF',
    '--color-accent': hslToHex(h, clampNum(s + 8, 30, 62), 46),
    '--color-text-heading': hslToHex(h, clampNum(s * 0.45, 10, 25), 17),
    '--color-text-day': hslToHex(h, clampNum(s * 0.3, 8, 20), 32),
    '--color-text-muted': readableMuted(h, clampNum(s * 0.22, 6, 16), bg),
    '--color-period-bg': hslToHex(warmHue, 40, 79),
    '--color-period-text': hslToHex(warmHue, 45, 33),
    '--color-pain': hslToHex(painHue, 30, 52),
    '--color-selecting-outline': hslToHex(h, clampNum(s + 8, 30, 62), 46),
    '--color-nav-inactive': hslToHex(h, clampNum(s * 0.2, 6, 16), 68)
  };

  const dark = {
    '--color-header-bg': hslToHex(h, clampNum(s * 0.5, 10, 26), 9),
    '--color-header-text': '#FFFFFF',
    '--color-brand': hslToHex(h, clampNum(s * 0.55, 20, 42), 74),
    '--color-bg': hslToHex(h, clampNum(s * 0.35, 8, 20), 8),
    '--color-surface': hslToHex(h, clampNum(s * 0.3, 8, 18), 14),
    '--color-accent': hslToHex(h, clampNum(s + 12, 35, 68), 60),
    '--color-text-heading': hslToHex(h, clampNum(s * 0.22, 4, 14), 92),
    '--color-text-day': hslToHex(h, clampNum(s * 0.18, 4, 12), 80),
    '--color-text-muted': hslToHex(h, clampNum(s * 0.18, 4, 12), 60),
    '--color-period-bg': hslToHex(warmHue, 34, 25),
    '--color-period-text': hslToHex(warmHue, 42, 80),
    '--color-pain': hslToHex(painHue, 35, 68),
    '--color-selecting-outline': hslToHex(h, clampNum(s + 12, 35, 68), 60),
    '--color-nav-inactive': hslToHex(h, clampNum(s * 0.2, 6, 16), 42)
  };

  return { light, dark };
}

export function getMonthLabel(year, month0){
  const label = new Date(year, month0, 1).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

/** 'HH:MM' aus einem ISO-Zeitstempel für den value eines <input type="time">
    im manuellen Zeit-Editor (openTimeEditor()-Flow, 04-calendar.js). Ohne
    Zeitstempel (sollte praktisch nicht vorkommen, da loggedAt immer beim
    Anlegen gesetzt wird) fällt es auf die aktuelle Uhrzeit zurück, statt ein
    leeres Feld zu zeigen. */
export function timeInputValue(iso){
  const d = iso ? new Date(iso) : new Date();
  return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
}

/** 'HH:MM' aus einem ISO-Zeitstempel (loggedAt, siehe nowStamp() in
    01-storage.js) in lokaler Zeit — für die automatisch erfasste Uhrzeit eines
    Schmerz-/Symptom-/Stimmungs-Eintrags (04-calendar.js). null bei fehlendem
    Zeitstempel (ältere, migrierte Einträge ohne Erfassungszeit). */
export function fmtTimeShort(iso){
  if (!iso) return null;
  return new Date(iso).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
}

/** Escaped einen String für die sichere Verwendung als HTML-Attributwert
    (z.B. der Notiz-Text eines "Sonstige"-Schmerz-Eintrags, der beim Neu-
    Rendern des Sheets als value="..." wieder eingesetzt wird). */
export function escapeAttr(str){
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** year/month0 (0-basiert) um n Monate verschieben -> { year, month } */
export function shiftYearMonth(year, month0, n){
  const d = new Date(year, month0 + n, 1);
  return { year: d.getFullYear(), month: d.getMonth() };
}

/* ---------------------------------------------------
   Vorhersage-Engine
   Reine Funktion: bekommt die gespeicherten Perioden + "heute" übergeben,
   liefert ein fertig berechnetes Stats-Objekt zurück. Kein State-Zugriff,
   kein DOM — die Stats-View (08-stats-progress.js) übernimmt nur noch die
   Darstellung. Umfang wie besprochen: Ø Zykluslänge/-dauer über ALLE
   vorhandenen Zyklen, Vorhersage nächste Periode, Eisprung- & Fruchtbares-
   Fenster-Schätzung (rückwärts von der Lutealphase, siehe APP_DATA.CYCLE_
   DEFAULTS.LUTEAL_PHASE_LENGTH — deutlich konstanter als die Follikelphase).
--------------------------------------------------- */
/** @param {number[]} numbers @returns {number|null} */
export function average(numbers){
  if (!numbers.length) return null;
  return numbers.reduce((sum, n) => sum + n, 0) / numbers.length;
}

/** Median (mittlerer Wert einer sortierten Liste) — robuster gegen einzelne
    Ausreißer als der Durchschnitt. Basis für detectOutlierMask() direkt
    darunter sowie für die Skalierung der Balkendiagramme (barChartSVG() in
    07-chart.js, das diese Funktion mitverwendet).
    @param {number[]} numbers @returns {number|null} */
export function median(numbers){
  if (!numbers.length) return null;
  const sorted = [...numbers].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Markiert statistische Ausreißer in `values` über den modifizierten Z-Score
    (Iglewicz & Hoaglin) auf Basis von Median und MAD (Median der absoluten
    Abweichungen vom Median) — robuster als eine normale Standardabweichung,
    weil ein einzelner Riesenwert (z.B. ein 195-Tage-"Zyklus" durch eine
    Erfassungslücke) den MAD selbst kaum verzerrt, im Gegensatz zur normalen
    Standardabweichung. Schwelle 3,5 ist der in der Statistik gängige Wert für
    diesen Test. `absoluteThreshold` ist zusätzlich eine feste Notbremse (z.B.
    90 Tage für Zykluslängen: so lang ist so gut wie sicher eine Erfassungs-
    lücke, unabhängig von der individuellen Streuung). Braucht mindestens 4
    Werte, um zwischen echtem Ausreißer und normaler Schwankung unterscheiden
    zu können — bei weniger Werten wird sicherheitshalber nichts markiert. */
export function detectOutlierMask(values, absoluteThreshold){
  if (values.length < 4) return values.map(() => false);
  const med = median(values);
  const deviations = values.map(n => Math.abs(n - med));
  const mad = median(deviations);

  return values.map(n => {
    if (absoluteThreshold != null && n > absoluteThreshold) return true;
    if (mad === 0) return false;
    const modifiedZ = 0.6745 * (n - med) / mad;
    return Math.abs(modifiedZ) > 3.5;
  });
}

/** Welche Zykluslängen zählen nicht mit (vermutliche Erfassungslücken)? Zyklen
    von CYCLE_LENGTH_MIN bis CYCLE_LENGTH_MAX Tagen zählen immer. Ohne diese
    Regel würde der Streuungstest bei sehr regelmäßigen Zyklen schon Abweichungen
    von wenigen Tagen aussortieren. Einzige Stelle für diese Entscheidung, damit
    Durchschnitt, Vorhersage und Auswertung dieselben Zyklen zählen.
    @param {number[]} lengths @returns {boolean[]} */
export function detectCycleOutliers(lengths){
  const { CYCLE_LENGTH_MIN, CYCLE_LENGTH_MAX } = APP_DATA.CYCLE_DEFAULTS;
  return detectOutlierMask(lengths, 90)
    .map((isOutlier, i) => isOutlier && (lengths[i] < CYCLE_LENGTH_MIN || lengths[i] > CYCLE_LENGTH_MAX));
}

/** Wie average(), aber neuere Werte zählen stärker als ältere — Werte werden in
    chronologischer Reihenfolge (älteste zuerst) erwartet. Exponentieller Zerfall:
    der neueste Wert hat Gewicht 1, jeder Schritt zurück wird mit `decay` multipliziert
    (Default 0.85 -> der älteste von z.B. 6 Zyklen zählt nur noch mit ca. 1/3 Gewicht).
    Reagiert dadurch schneller auf eine echte Verschiebung des Zyklus, ohne einzelne
    Ausreißer überzubewerten (die Streuungs-/Kappungslogik für die Vorhersage-Fenster-
    breite bleibt unverändert auf stdDeviation() der Rohwerte). */
export function weightedAverage(numbers, decay){
  if (!numbers.length) return null;
  const r = decay ?? 0.85;
  const n = numbers.length;
  let weightedSum = 0;
  let weightSum = 0;
  for (let i = 0; i < n; i++){
    const weight = Math.pow(r, n - 1 - i);
    weightedSum += numbers[i] * weight;
    weightSum += weight;
  }
  return weightedSum / weightSum;
}

/** Standardabweichung (Stichprobe, n-1) — Maß für die Schwankung der Zykluslängen.
    Bestimmt weiter unten, wie weit sich das Vorhersage-Fenster (predictedPeriodDays)
    über die Mindestbreite von 3 Tagen vor/nach hinaus verbreitert: ein unregel-
    mäßiger Zyklus ergibt ein breiteres Fenster (gleiches Prinzip wie bei Drip, wo
    die Bandbreite ebenfalls an der Standardabweichung hängt). */
export function stdDeviation(numbers){
  if (numbers.length < 2) return null;
  const avg = average(numbers);
  const variance = numbers.reduce((sum, n) => sum + (n - avg) ** 2, 0) / (numbers.length - 1);
  return Math.sqrt(variance);
}

/** @param {Period[]} periods @param {Date} today @returns {CycleStats} */
export function computeCycleStats(periods, today){
  const sorted = [...periods].sort((a, b) => a.start.localeCompare(b.start));
  if (!sorted.length){
    return { hasData: false, hasPrediction: false };
  }

  // Zykluslänge = Abstand zwischen zwei aufeinanderfolgenden Periodenstarts.
  // Braucht mind. 2 Perioden -> bei nur 1 gespeicherten Periode ist dieses
  // Array leer, hasPrediction wird dann false.
  const cycleLengths = [];
  for (let i = 0; i < sorted.length - 1; i++){
    cycleLengths.push(daysBetween(parseISODate(sorted[i].start), parseISODate(sorted[i + 1].start)));
  }
  const periodLengths = sorted.map(p => daysBetween(parseISODate(p.start), parseISODate(p.end)) + 1);

  const hasPrediction = cycleLengths.length > 0;

  // Ausreißer (vermutliche Erfassungslücken, z.B. eine monatelange Pause beim
  // Eintragen, die als eine riesige "Zykluslänge" durchgeht) werden aus den
  // Ø-Berechnungen komplett rausgerechnet statt nur gekappt — sie sind ja
  // vermutlich gar kein echter Zyklus, sondern eine Lücke in den Daten.
  // Sicherheitsnetz: sollten (extrem unwahrscheinlich) ALLE Werte als Ausreißer
  // markiert werden, auf die Rohdaten zurückfallen statt mit einer leeren
  // Liste dazustehen.
  const cycleOutlierMask = detectCycleOutliers(cycleLengths);
  const nonOutlierCycleLengths = cycleLengths.filter((_, i) => !cycleOutlierMask[i]);
  const cleanedCycleLengths = nonOutlierCycleLengths.length ? nonOutlierCycleLengths : cycleLengths;
  const excludedCycleCount = cycleLengths.length - nonOutlierCycleLengths.length;

  const periodOutlierMask = detectOutlierMask(periodLengths);
  const nonOutlierPeriodLengths = periodLengths.filter((_, i) => !periodOutlierMask[i]);
  const cleanedPeriodLengths = nonOutlierPeriodLengths.length ? nonOutlierPeriodLengths : periodLengths;
  const excludedPeriodCount = periodLengths.length - nonOutlierPeriodLengths.length;

  // Ohne eigene Zyklusdaten auf den App-weiten Erfahrungswert zurückfallen
  // (28/5 Tage, siehe APP_DATA.CYCLE_DEFAULTS), damit Eisprung/Fenster auch
  // nach der allerersten Periode schon eine grobe Schätzung zeigen können.
  // weightedAverage() statt average(): neuere Zyklen fließen stärker in die
  // Vorhersage ein als alte, damit sich eine echte Verschiebung des Zyklus
  // (z.B. durch Alter, Lebensumstände) schneller in der Vorhersage bemerkbar
  // macht, statt von vielen älteren, evtl. nicht mehr repräsentativen Werten
  // ausgebremst zu werden.
  const avgCycleLength = Math.round(weightedAverage(cleanedCycleLengths) ?? APP_DATA.CYCLE_DEFAULTS.AVERAGE_CYCLE_LENGTH);
  const avgPeriodLength = Math.round(weightedAverage(cleanedPeriodLengths) ?? APP_DATA.CYCLE_DEFAULTS.AVERAGE_PERIOD_LENGTH);

  const lastPeriod = sorted[sorted.length - 1];
  const lastPeriodStart = parseISODate(lastPeriod.start);

  const ovulationCycleDay = avgCycleLength - APP_DATA.CYCLE_DEFAULTS.LUTEAL_PHASE_LENGTH;
  const ovulationDate = addDays(lastPeriodStart, ovulationCycleDay - 1);
  // Fenster = Spermien-Überlebenszeit (~5 Tage vor Eisprung) + Eizell-Lebensdauer (~1 Tag danach)
  const fertileStart = addDays(ovulationDate, -5);
  const fertileEnd = addDays(ovulationDate, 1);
  const nextPeriodStart = hasPrediction ? addDays(lastPeriodStart, avgCycleLength) : null;

  const currentCycleDay = daysBetween(lastPeriodStart, today) + 1;
  const todayISO = formatISODate(today);
  const inCurrentPeriod = sorted.some(p => todayISO >= p.start && todayISO <= p.end);
  const inFertileWindow = todayISO >= formatISODate(fertileStart) && todayISO <= formatISODate(fertileEnd);

  let currentPhase;
  if (inCurrentPeriod) currentPhase = 'Menstruation';
  else if (inFertileWindow) currentPhase = 'Fruchtbares Fenster';
  else if (currentCycleDay < ovulationCycleDay) currentPhase = 'Follikelphase';
  else currentPhase = 'Lutealphase';

  // Vorhersage-Fenster für die Kalender-Ringe (04-calendar.js): symmetrisch um den
  // geschätzten Start, mindestens 3 Tage vor UND 3 Tage nach — verbreitert sich
  // mit der Standardabweichung der bisherigen Zykluslängen, wenn diese größer als 3
  // ist (unregelmäßiger Zyklus -> breiteres Fenster, wie bei Drip). Nach oben
  // gedeckelt auf 7 Tage: ein einzelner Ausreißer (z.B. eine monatelange
  // Erfassungslücke, die als eine riesige "Zykluslänge" durchgeht) zieht die
  // Standardabweichung sonst so stark nach oben, dass das Fenster auf Wochen
  // aufbläht statt eine sinnvolle Vorhersage zu bleiben. intensity 1 = wahr-
  // scheinlichster Tag (durchgezogener Ring), sonst gestrichelter Ring. Nur
  // heutige/zukünftige Tage werden aufgenommen.
  //
  // Mehrere Zyklen im Voraus: ab dem letzten Periodenstart wird Zyklus für Zyklus
  // (Start = lastPeriodStart + k * avgCycleLength) bis PREDICTION_HORIZON_MONTHS
  // Monate nach heute weitergerechnet. Überfällige Vorhersage: ist das Fenster
  // des nächsten Zyklus schon vorbei, ohne dass eine neue Periode eingetragen
  // wurde, verschwindet die Vorhersage nicht mehr, sondern
  //  - bei einer Verspätung von höchstens einem Zyklus wird der erwartete Start auf
  //    HEUTE verschoben (Periode ist "überfällig"; Folgezyklen rechnen ab da weiter),
  //  - bei einer längeren Pause (vermutlich Erfassungslücke) wird der Rhythmus in
  //    ganzen Zyklen bis zum ersten Zyklus weitergeführt, der noch nicht vorbei ist.
  const predictedPeriodDays = [];
  const predictedPeriodStarts = [];
  let predictedNextStart = nextPeriodStart;
  if (nextPeriodStart){
    const stdDev = cleanedCycleLengths.length >= 2 ? stdDeviation(cleanedCycleLengths) : 0;
    const halfWidth = Math.min(7, Math.max(3, Math.round(stdDev)));

    let firstStart = nextPeriodStart;
    const daysOverdue = daysBetween(firstStart, today);
    if (daysOverdue > halfWidth){
      firstStart = daysOverdue <= avgCycleLength
        ? today
        : addDays(firstStart, Math.ceil((daysOverdue - halfWidth) / avgCycleLength) * avgCycleLength);
    }
    predictedNextStart = firstStart;

    // Horizont = Ende des N-ten Folgemonats (Tag 0 des Monats danach), nicht
    // "heute + N Monate": so sind die kommenden N Kalendermonate immer komplett
    // abgedeckt (heute 24.10. -> bis 31.01.).
    const horizonEndISO = formatISODate(
      new Date(today.getFullYear(), today.getMonth() + APP_DATA.CYCLE_DEFAULTS.PREDICTION_HORIZON_MONTHS + 1, 0));
    const byIso = new Map();
    for (let k = 0; k < 60; k++){
      const start = addDays(firstStart, k * avgCycleLength);
      if (formatISODate(addDays(start, -halfWidth)) > horizonEndISO) break;
      predictedPeriodStarts.push(start);
      for (let offset = -halfWidth; offset <= halfWidth; offset++){
        const iso = formatISODate(addDays(start, offset));
        if (iso < todayISO || iso > horizonEndISO) continue;
        const intensity = offset === 0 ? 1 : 1 - Math.abs(offset) / halfWidth;
        // Überlappen sich zwei Fenster (sehr kurze Zyklen), zählt der höhere Wert.
        if (!byIso.has(iso) || byIso.get(iso) < intensity) byIso.set(iso, intensity);
      }
    }
    byIso.forEach((intensity, iso) => predictedPeriodDays.push({ iso, intensity }));
    predictedPeriodDays.sort((a, b) => a.iso.localeCompare(b.iso));
  }

  // Regelmäßigkeits-Score (0–100): übersetzt die Streuung der (bereinigten)
  // Zykluslängen in eine leicht verständliche Zahl. 100 = jeder Zyklus exakt
  // gleich lang, sinkt mit wachsender Standardabweichung über eine Exponential-
  // kurve (0 Tage Streuung -> 100, 3 Tage -> ~74, 7 Tage -> ~50, 14 Tage -> ~25).
  // Braucht mind. 2 (bereinigte) Zykluslängen, sonst kann keine Streuung
  // berechnet werden -> null (Stats-View zeigt dann nichts an, kein Platzhalter-Ballast).
  let regularityScore = null;
  if (cleanedCycleLengths.length >= 2){
    const sd = stdDeviation(cleanedCycleLengths);
    regularityScore = Math.max(0, Math.min(100, Math.round(100 * Math.exp(-sd / 10))));
  }

  return {
    hasData: true,
    hasPrediction,
    cycleCount: cycleLengths.length,
    excludedCycleCount,
    excludedPeriodCount,
    avgCycleLength,
    avgPeriodLength,
    regularityScore,
    lastPeriodStart,
    nextPeriodStart: predictedNextStart,
    predictedPeriodStarts,
    ovulationDate,
    fertileStart,
    fertileEnd,
    currentCycleDay,
    currentPhase,
    predictedPeriodDays
  };
}

/* ---------------------------------------------------
   Schmerztage-Musteranalyse
   Reine Funktionen für 07-chart.js: ordnen jeden als Schmerztag markierten Tag
   (State.dayLogs, togglePainDayQuick()/addPainEntry() in 01-storage.js) rückblickend einer Zyklus-
   phase zu — anders als computeCycleStats() oben, das nur "heute" einordnet.
--------------------------------------------------- */

/** Zyklusphase für ein beliebiges Datum anhand der Perioden-Historie. sortedPeriods
    muss chronologisch aufsteigend sortiert sein. Gibt null zurück, wenn das Datum
    vor der ersten erfassten Periode liegt (keine Zuordnung möglich). */
export function classifyPhaseForDate(iso, sortedPeriods, avgCycleLength){
  if (sortedPeriods.some(p => iso >= p.start && iso <= p.end)) return 'Menstruation';

  // Letzte Periode VOR (oder an) diesem Datum als Zyklus-Referenzpunkt suchen.
  let refIdx = -1;
  for (let i = 0; i < sortedPeriods.length; i++){
    if (sortedPeriods[i].start <= iso) refIdx = i; else break;
  }
  if (refIdx === -1) return null;

  const refPeriod = sortedPeriods[refIdx];
  const refStart = parseISODate(refPeriod.start);
  const cycleDay = daysBetween(refStart, parseISODate(iso)) + 1;

  // Falls die nächste Periode bereits bekannt ist, ihre tatsächliche Zykluslänge
  // nutzen (genauer als der Durchschnitt).
  const nextPeriod = sortedPeriods[refIdx + 1] || null;
  const cycleLength = nextPeriod
    ? daysBetween(refStart, parseISODate(nextPeriod.start))
    : avgCycleLength;

  const ovulationCycleDay = cycleLength - APP_DATA.CYCLE_DEFAULTS.LUTEAL_PHASE_LENGTH;
  const ovulationDate = addDays(refStart, ovulationCycleDay - 1);
  const fertileStartISO = formatISODate(addDays(ovulationDate, -5));
  const fertileEndISO = formatISODate(addDays(ovulationDate, 1));

  if (iso >= fertileStartISO && iso <= fertileEndISO) return 'Fruchtbares Fenster';
  if (cycleDay < ovulationCycleDay) return 'Follikelphase';
  return 'Lutealphase';
}

/** Zählt Vorkommen (isoList darf Duplikate enthalten -> ein Datum mit mehreren
    Einträgen zählt entsprechend mehrfach) je Zyklusphase und ermittelt die
    häufigste Phase. Generische Basis für "Schmerzen/Symptome/Stimmung nach
    Zyklusphase" (07-chart.js). */
/** Einfache lineare Regression (kleinste Quadrate) über eine Werteliste,
    Index (0, 1, 2, …) als x-Achse — für die Trend-Linie im Zykluslängen-
    Trend-Diagramm (07-chart.js). Gibt slope (Änderung je Schritt) und
    intercept zurück; bei weniger als 2 Werten null (keine Gerade bestimmbar). */
export function computeLinearTrend(values){
  const n = values.length;
  if (n < 2) return null;
  const xs = values.map((_, i) => i);
  const xMean = average(xs);
  const yMean = average(values);
  let num = 0, den = 0;
  for (let i = 0; i < n; i++){
    num += (xs[i] - xMean) * (values[i] - yMean);
    den += (xs[i] - xMean) ** 2;
  }
  const slope = den === 0 ? 0 : num / den;
  const intercept = yMean - slope * xMean;
  return { slope, intercept };
}

/** Zählt Vorkommen (isoList darf Duplikate enthalten -> ein Datum mit mehreren
    Einträgen zählt entsprechend mehrfach) je Zyklusphase und ermittelt die
    häufigste Phase. Generische Basis für "Schmerzen/Symptome/Stimmung nach
    Zyklusphase" (07-chart.js). */
export function computePhaseOccurrenceStats(periods, isoList){
  const sorted = [...periods].sort((a, b) => a.start.localeCompare(b.start));
  const cycleLengths = [];
  for (let i = 0; i < sorted.length - 1; i++){
    cycleLengths.push(daysBetween(parseISODate(sorted[i].start), parseISODate(sorted[i + 1].start)));
  }
  const avgCycleLength = Math.round(average(cycleLengths) ?? APP_DATA.CYCLE_DEFAULTS.AVERAGE_CYCLE_LENGTH);

  const counts = { 'Menstruation': 0, 'Follikelphase': 0, 'Fruchtbares Fenster': 0, 'Lutealphase': 0 };
  let unclassified = 0;

  isoList.forEach(iso => {
    const phase = classifyPhaseForDate(iso, sorted, avgCycleLength);
    if (phase) counts[phase] += 1;
    else unclassified += 1;
  });

  const classifiedTotal = isoList.length - unclassified;
  let dominant = null;
  if (classifiedTotal > 0){
    dominant = Object.keys(counts).reduce((best, phase) => counts[phase] > counts[best] ? phase : best);
    if (counts[dominant] === 0) dominant = null;
  }

  return { counts, unclassified, classifiedTotal, totalCount: isoList.length, dominant };
}

/** Alle Schmerz-Einträge (aus State.dayLogs, siehe 02-state-theme.js) als
    flache Liste mit angehängter Zyklusphase — Basis für Ø-Intensität und die
    Tageszeit-Verteilung (07-chart.js/08-stats-progress.js). Einträge ohne
    erfasste Intensität (z.B. aus dem "Schnell"-Modus oder migrierte alte
    Schmerztage) tragen intensity: null und fließen NICHT in den
    Intensitäts-Durchschnitt ein, zählen aber weiterhin als Schmerz-Eintrag
    (avgIntensityCount vs. totalCount unterscheiden das).
    dayLogsArray: Array wie von loadDayLogs()/State.dayLogs.values() geliefert. */
export function computePainStats(periods, dayLogsArray){
  const sorted = [...periods].sort((a, b) => a.start.localeCompare(b.start));
  const cycleLengths = [];
  for (let i = 0; i < sorted.length - 1; i++){
    cycleLengths.push(daysBetween(parseISODate(sorted[i].start), parseISODate(sorted[i + 1].start)));
  }
  const avgCycleLength = Math.round(average(cycleLengths) ?? APP_DATA.CYCLE_DEFAULTS.AVERAGE_CYCLE_LENGTH);

  const entries = [];
  dayLogsArray.forEach(day => {
    (day.pain || []).forEach(p => {
      entries.push({
        iso: day.date,
        category: p.category,
        intensity: p.intensity,
        timeOfDay: p.timeOfDay,
        phase: classifyPhaseForDate(day.date, sorted, avgCycleLength)
      });
    });
  });

  const withIntensity = entries.filter(e => e.intensity != null);
  const avgIntensity = withIntensity.length ? average(withIntensity.map(e => e.intensity)) : null;

  const byTimeOfDay = {};
  APP_DATA.PAIN_TIME_OF_DAY.forEach(t => { byTimeOfDay[t.id] = 0; });
  entries.forEach(e => { if (e.timeOfDay && byTimeOfDay[e.timeOfDay] !== undefined) byTimeOfDay[e.timeOfDay] += 1; });

  return { entries, totalCount: entries.length, avgIntensity, byTimeOfDay };
}

/* ---------------------------------------------------
   Tagesverlauf-Auswertung
   Nutzt die automatisch erfassten Uhrzeiten (loggedAt, siehe nowStamp() in
   01-storage.js) aller Schmerz-/Symptom-/Stimmungs-Eintraege, um zu zeigen,
   zu WELCHER TAGESZEIT welche Beschwerde typischerweise auftritt — die
   bisherigen Auswertungen betrachteten nur Zyklusphase und Gesamthaeufigkeit,
   nicht den Tagesrhythmus.
--------------------------------------------------- */

/** Stunde (0-23) aus einem loggedAt-Zeitstempel in LOKALER Zeit. null, wenn
    kein Zeitstempel vorliegt (sehr alte, migrierte Eintraege) — solche
    Eintraege werden in der Tagesverlauf-Auswertung uebersprungen statt
    faelschlich auf 00:00 gelegt zu werden. */
function loggedHour(loggedAt){
  if (!loggedAt) return null;
  const d = new Date(loggedAt);
  return Number.isNaN(d.getTime()) ? null : d.getHours();
}

/** Baut die Datengrundlage fuer die Tagesverlauf-Heatmap: je Kategorie eine
    Zeile mit 24 Stunden-Zellen (Anzahl Eintraege in dieser Stunde ueber den
    GESAMTEN erfassten Zeitraum). Fuehrt Schmerz-Kategorien, Symptome und
    Stimmungen in EINER Auswertung zusammen, da die interessante Frage
    ("wann tritt was auf?") kategorieuebergreifend ist.
    Rueckgabe: { rows: [{ id, label, kind, hours: number[24], total }],
                hourTotals: number[24], maxCell, totalEntries }
    kind ist 'pain' | 'symptom' | 'mood' — die Chart-Schicht faerbt danach ein.
    Zeilen ohne einen einzigen Eintrag mit Uhrzeit werden weggelassen. */
export function computeTimeOfDayMatrix(dayLogsArray, symptomCatalogList, moodCatalogList){
  const rowMap = new Map();

  const ensureRow = (id, label, kind) => {
    const key = kind + ':' + id;
    if (!rowMap.has(key)){
      rowMap.set(key, { id, label, kind, hours: new Array(24).fill(0) });
    }
    return rowMap.get(key);
  };

  dayLogsArray.forEach(day => {
    (day.pain || []).forEach(p => {
      const hour = loggedHour(p.loggedAt);
      if (hour === null) return;
      const cat = APP_DATA.PAIN_CATEGORIES.find(c => c.id === p.category);
      const label = cat ? cat.label : 'Schmerz (allgemein)';
      ensureRow(p.category || '_generic', label, 'pain').hours[hour] += 1;
    });
    (day.symptoms || []).forEach(s => {
      const hour = loggedHour(s.loggedAt);
      if (hour === null) return;
      const item = symptomCatalogList.find(c => c.id === s.catalogId);
      ensureRow(s.catalogId, item ? item.label : s.catalogId, 'symptom').hours[hour] += 1;
    });
    (day.moods || []).forEach(m => {
      const hour = loggedHour(m.loggedAt);
      if (hour === null) return;
      const item = moodCatalogList.find(c => c.id === m.catalogId);
      ensureRow(m.catalogId, item ? item.label : m.catalogId, 'mood').hours[hour] += 1;
    });
  });

  const rows = Array.from(rowMap.values())
    .map(r => ({ ...r, total: r.hours.reduce((a, b) => a + b, 0) }))
    .filter(r => r.total > 0)
    // Haeufigste zuerst; innerhalb gleicher Haeufigkeit nach Art gruppiert,
    // damit Schmerz/Symptom/Stimmung nicht wild durcheinander stehen.
    .sort((a, b) => b.total - a.total || a.kind.localeCompare(b.kind));

  const hourTotals = new Array(24).fill(0);
  rows.forEach(r => r.hours.forEach((v, h) => { hourTotals[h] += v; }));

  const maxCell = rows.reduce((max, r) => Math.max(max, ...r.hours), 0);
  const totalEntries = hourTotals.reduce((a, b) => a + b, 0);

  return { rows, hourTotals, maxCell, totalEntries };
}

/** Zählt, wie oft jede Symptom-/Stimmungs-catalogId über alle Tages-Logs
    hinweg vorkommt (catalogId -> Anzahl Vorkommen). Da mehrere Vorkommen pro
    Tag erlaubt sind (siehe addSymptomOccurrence()/addMoodOccurrence() in
    01-storage.js), zählt dies die GESAMTE Häufigkeit, nicht nur "an wie
    vielen Tagen". field: 'symptoms' | 'moods'. */
export function computeItemFrequency(dayLogsArray, field){
  const counts = {};
  dayLogsArray.forEach(day => {
    (day[field] || []).forEach(item => { counts[item.catalogId] = (counts[item.catalogId] || 0) + 1; });
  });
  return counts;
}

/** Wandelt ein id->Anzahl-Objekt (computeItemFrequency()) in absteigend
    sortierte { id, label, count }-Zeilen um, Labels aus dem übergebenen
    Katalog (symptomCatalog()/moodCatalog(), 02-state-theme.js) aufgelöst. */
export function topItemsFromCounts(counts, catalog, limit){
  return Object.keys(counts)
    .map(id => {
      const item = catalog.find(c => c.id === id);
      return { id, label: item ? item.label : id, count: counts[id] };
    })
    .sort((a, b) => b.count - a.count)
    .slice(0, limit ?? catalog.length);
}

/** Flache Liste aller (ggf. wiederholten) Daten, an denen mindestens ein
    Eintrag im Feld `field` ('symptoms' | 'moods') vorhanden war — ein Datum
    mit z.B. 3 Symptomen erscheint 3x (Gewichtung für computePhaseOccurrenceStats()). */
export function flattenFieldOccurrences(dayLogsArray, field){
  const list = [];
  dayLogsArray.forEach(day => {
    (day[field] || []).forEach(() => list.push(day.date));
  });
  return list;
}

/* ---------------------------------------------------
   Chart-Daten
   Reine Funktion für 07-chart.js: liefert je erfasster Periode ihre Dauer
   sowie je Übergang zwischen zwei Perioden die Zykluslänge, jeweils
   chronologisch sortiert mit Startdatum als Label-Basis.
--------------------------------------------------- */
export function computeChartData(periods){
  const sorted = [...periods].sort((a, b) => a.start.localeCompare(b.start));
  const periodLengths = sorted.map(p => ({
    start: p.start,
    length: daysBetween(parseISODate(p.start), parseISODate(p.end)) + 1
  }));
  const cycleLengths = [];
  for (let i = 0; i < sorted.length - 1; i++){
    cycleLengths.push({
      start: sorted[i].start,
      length: daysBetween(parseISODate(sorted[i].start), parseISODate(sorted[i + 1].start))
    });
  }
  return { periodLengths, cycleLengths };
}

/* ---------------------------------------------------
   Auswertungen für die Statistik-Seite (07-chart.js, Reiter Zyklus/
   Beschwerden/Stimmung). Alles reine Funktionen auf Perioden + Tages-Logs.
--------------------------------------------------- */

/** Quantil (0–1) einer Zahlenliste, lineare Interpolation. */
export function quantile(numbers, q){
  if (!numbers.length) return null;
  const sorted = [...numbers].sort((a, b) => a - b);
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/** Eine Zeile je Periode (neueste zuerst) für die kombinierte Karte
    "Periode & Zyklus": Periodendauer, Länge des daraus beginnenden Zyklus
    (null beim laufenden) und für den laufenden Zyklus der heutige Zyklustag.
    isOutlier markiert vermutliche Erfassungslücken bzw. starke Ausreißer
    (gleiche Logik wie computeCycleStats()). */
export function computeCycleRows(periods, today){
  const { periodLengths, cycleLengths } = computeChartData(periods);
  const outlierMask = detectCycleOutliers(cycleLengths.map(c => c.length));
  const rows = periodLengths.map((p, i) => {
    const cycle = cycleLengths[i] || null;
    return {
      start: p.start,
      periodLength: p.length,
      cycleLength: cycle ? cycle.length : null,
      current: !cycle,
      currentDay: cycle ? null : daysBetween(parseISODate(p.start), today) + 1,
      isOutlier: cycle ? outlierMask[i] : false
    };
  });
  return rows.reverse();
}

/** Wie gut lag die Vorhersage rückblickend? Für jeden abgeschlossenen Zyklus,
    vor dem schon mind. `minPrior` Zyklen bekannt waren, wird die damalige
    Vorhersage nachgerechnet (gewichteter Ø der vorherigen Zyklen ohne
    Ausreißer, wie computeCycleStats()) und mit der echten Länge verglichen.
    diff > 0: Periode kam später als vorhergesagt. */
export function computePredictionAccuracy(periods, minPrior){
  const need = minPrior ?? 2;
  const { cycleLengths } = computeChartData(periods);
  const items = [];
  for (let i = need; i < cycleLengths.length; i++){
    const prior = cycleLengths.slice(0, i).map(c => c.length);
    const mask = detectCycleOutliers(prior);
    const clean = prior.filter((_, k) => !mask[k]);
    const predicted = Math.round(weightedAverage(clean.length ? clean : prior));
    const actual = cycleLengths[i].length;
    items.push({ start: cycleLengths[i].start, actual, predicted, diff: actual - predicted });
  }
  const avgAbsDiff = items.length ? average(items.map(it => Math.abs(it.diff))) : null;
  const exactShare = items.length ? items.filter(it => Math.abs(it.diff) <= 1).length / items.length : null;
  return { items, avgAbsDiff, exactShare };
}

/** Alle Tages-Einträge als flache Liste, je Tag und Eintrag höchstens EINMAL
    (mehrere Vorkommen desselben Symptoms an einem Tag zählen als ein Tag).
    key = 'pain:<kategorie>' | 'symptom:<id>' | 'mood:<id>'. Schmerz ohne
    Kategorie (Schnell-Modus) läuft unter 'pain:_generic' / "Schmerzen". */
export function flattenDayEntries(dayLogsArray, symptomCatalogList, moodCatalogList){
  const list = [];
  dayLogsArray.forEach(day => {
    const seen = new Set();
    const push = (kind, id, label) => {
      const key = kind + ':' + id;
      if (seen.has(key)) return;
      seen.add(key);
      list.push({ iso: day.date, kind, id, key, label });
    };
    (day.pain || []).forEach(p => {
      const cat = APP_DATA.PAIN_CATEGORIES.find(c => c.id === p.category);
      push('pain', p.category || '_generic', cat ? cat.label : 'Schmerzen');
    });
    (day.symptoms || []).forEach(s => {
      const item = symptomCatalogList.find(c => c.id === s.catalogId);
      push('symptom', s.catalogId, item ? item.label : s.catalogId);
    });
    (day.moods || []).forEach(m => {
      const item = moodCatalogList.find(c => c.id === m.catalogId);
      push('mood', m.catalogId, item ? item.label : m.catalogId);
    });
  });
  return list;
}

/** Ordnet ein Datum seinem Zyklus zu: Index der Periode, mit der er beginnt,
    Zyklustag (1 = erster Periodentag), Tage bis zur nächsten Periode (null im
    laufenden Zyklus) und Zykluslänge (null im laufenden Zyklus). null, wenn
    das Datum vor der ersten Periode liegt. */
export function cyclePositionForDate(iso, sortedPeriods){
  let idx = -1;
  for (let i = 0; i < sortedPeriods.length; i++){
    if (sortedPeriods[i].start <= iso) idx = i; else break;
  }
  if (idx === -1) return null;
  const start = parseISODate(sortedPeriods[idx].start);
  const date = parseISODate(iso);
  const next = sortedPeriods[idx + 1] || null;
  const cycleLength = next ? daysBetween(start, parseISODate(next.start)) : null;
  return {
    cycleIndex: idx,
    cycleDay: daysBetween(start, date) + 1,
    daysBefore: next ? daysBetween(date, parseISODate(next.start)) : null,
    cycleLength,
    inPeriod: iso <= sortedPeriods[idx].end
  };
}

/** Wiederkehrende Muster: welche Beschwerde tritt in den meisten
    abgeschlossenen Zyklen auf, und wann? Gezählt werden nur Zyklen, in denen
    überhaupt etwas erfasst wurde (sonst würden Zyklen aus der Zeit vor dem
    Erfassen von Beschwerden das Ergebnis verwässern). Ein Muster braucht mind.
    `minCycles` solche Zyklen und muss in mind. der Hälfte davon (und mind. 2)
    vorkommen. anchor 'start': typischerweise am Periodenbeginn, 'mid': im
    Zyklusverlauf (Bereich jeweils als Zyklustag), 'end': in den letzten 10
    Tagen vor der nächsten Periode (Bereich als Tage davor). */
export function computeRecurringPatterns(periods, entries, minCycles){
  const need = minCycles ?? 3;
  const sorted = [...periods].sort((a, b) => a.start.localeCompare(b.start));
  if (sorted.length < 2) return { patterns: [], cycleCount: 0 };
  const periodLengths = sorted.map(p => daysBetween(parseISODate(p.start), parseISODate(p.end)) + 1);
  const medianPeriod = median(periodLengths);

  const activeCycles = new Set();
  const byKey = new Map();
  entries.forEach(e => {
    const pos = cyclePositionForDate(e.iso, sorted);
    if (!pos || pos.cycleLength === null) return;
    activeCycles.add(pos.cycleIndex);
    if (!byKey.has(e.key)) byKey.set(e.key, { key: e.key, kind: e.kind, label: e.label, cycles: new Set(), days: [], before: [] });
    const g = byKey.get(e.key);
    g.cycles.add(pos.cycleIndex);
    g.days.push(pos.cycleDay);
    g.before.push(pos.daysBefore);
  });

  const cycleCount = activeCycles.size;
  if (cycleCount < need) return { patterns: [], cycleCount };

  const patterns = [];
  byKey.forEach(g => {
    const hits = g.cycles.size;
    if (hits < Math.max(2, Math.ceil(cycleCount / 2))) return;
    const medDay = median(g.days);
    const medBefore = median(g.before);
    // 'start': am Periodenbeginn, 'end': in den letzten 10 Tagen vor der
    // nächsten Periode (Tage davor), sonst 'mid': irgendwo dazwischen (Zyklustag).
    const anchor = medDay <= medianPeriod + 1 ? 'start' : (medBefore <= 10 ? 'end' : 'mid');
    const values = anchor === 'end' ? g.before : g.days;
    const from = Math.round(quantile(values, 0.25));
    const to = Math.round(quantile(values, 0.75));
    patterns.push({
      key: g.key, kind: g.kind, label: g.label, hits, cycleCount, anchor,
      from: Math.min(from, to), to: Math.max(from, to)
    });
  });

  // Reihenfolge wie im Zyklus: erst die am Periodenbeginn, dann die vor der
  // nächsten Periode (frühere zuerst = mehr Tage davor zuerst).
  const order = { start: 0, mid: 1, end: 2 };
  patterns.sort((a, b) => {
    if (a.anchor !== b.anchor) return order[a.anchor] - order[b.anchor];
    if (a.anchor === 'end') return b.to - a.to || b.hits - a.hits;
    return a.from - b.from || b.hits - a.hits;
  });
  return { patterns, cycleCount };
}

/* ---------------------------------------------------
   Startseite „Heute“ (14-today.js)
--------------------------------------------------- */

/** So viele Tage nach dem eingetragenen Ende lässt sich eine Periode auf
    „Heute“ noch mit einem Tipp bis heute verlängern. */
const PERIOD_CONTINUE_GAP_DAYS = 3;
/** So viele der letzten Zyklen bestimmen die Spanne „Bei dir möglich“. */
const RANGE_CYCLE_COUNT = 12;

/**
 * Lage am heutigen Tag für die Startseite „Heute“. Baut auf computeCycleStats()
 * auf, rechnet den erwarteten Start aber bewusst OHNE dessen Verschiebung auf
 * heute: die Startseite soll sagen können, wie lange die Periode überfällig ist.
 *
 * state: 'empty' (keine Periode eingetragen), 'gap' (so lange nichts
 * eingetragen, dass keine Aussage mehr möglich ist), 'period' (heute ist
 * Periode), 'ask' (gestern oder kurz davor endete der Eintrag, sie läuft aber
 * vermutlich noch), 'first' (erst eine Periode, keine Vorhersage), 'waiting',
 * 'due' (heute erwartet) oder 'overdue'.
 *
 * rangeFrom/rangeTo: frühester und spätester Start nach dem kürzesten und
 * längsten der letzten Zyklen (ohne Ausreißer), null bei weniger als zwei Zyklen.
 * continuePeriod: Periode, die sich bis heute verlängern lässt.
 * @param {import('./types.js').Period[]} periods
 * @param {Date} today
 */
export function computeTodayOutlook(periods, today){
  const todayISO = formatISODate(today);
  const sorted = periods.filter(p => p.start <= todayISO).sort((a, b) => a.start.localeCompare(b.start));
  if (!sorted.length) return { state: 'empty', canStartPeriod: true, continuePeriod: null };

  const stats = computeCycleStats(sorted, today);
  const last = sorted[sorted.length - 1];
  const lastStart = stats.lastPeriodStart;
  const cycleDay = stats.currentCycleDay;
  const maxRange = APP_DATA.CYCLE_DEFAULTS.MAX_SELECTION_RANGE_DAYS;

  const inPeriod = todayISO <= last.end;
  const daysSinceEnd = daysBetween(parseISODate(last.end), today);
  const continuePeriod = !inPeriod && daysSinceEnd <= PERIOD_CONTINUE_GAP_DAYS && cycleDay - 1 <= maxRange ? last : null;
  // Innerhalb der Verlängerungs-Zone des Kalenders wäre eine neue Periode ein
  // zweiter Start im selben Zyklus und würde die Zykluslängen verfälschen.
  const canStartPeriod = !inPeriod && !continuePeriod && cycleDay - 1 > maxRange;

  const expected = stats.hasPrediction ? addDays(lastStart, stats.avgCycleLength) : null;
  const daysUntil = expected ? daysBetween(today, expected) : null;

  let rangeFrom = null, rangeTo = null;
  const lengths = [];
  for (let i = 0; i < sorted.length - 1; i++){
    lengths.push(daysBetween(parseISODate(sorted[i].start), parseISODate(sorted[i + 1].start)));
  }
  const outliers = detectCycleOutliers(lengths);
  const recent = lengths.filter((_, i) => !outliers[i]).slice(-RANGE_CYCLE_COUNT);
  if (recent.length >= 2){
    rangeFrom = addDays(lastStart, Math.min(...recent));
    rangeTo = addDays(lastStart, Math.max(...recent));
  }

  let state;
  if (inPeriod) state = 'period';
  else if (continuePeriod && cycleDay <= stats.avgPeriodLength) state = 'ask';
  else if (!expected) state = cycleDay > 90 ? 'gap' : 'first';
  else if (-daysUntil > stats.avgCycleLength) state = 'gap';
  else if (daysUntil > 0) state = 'waiting';
  else state = daysUntil === 0 ? 'due' : 'overdue';

  const lastLength = daysBetween(lastStart, parseISODate(last.end)) + 1;
  return {
    state, cycleDay, canStartPeriod, continuePeriod,
    expected, daysUntil, rangeFrom, rangeTo,
    avgCycleLength: stats.avgCycleLength,
    lastPeriodStart: lastStart,
    periodLength: inPeriod || state === 'ask' ? Math.max(lastLength, stats.avgPeriodLength) : lastLength,
    fertileFromDay: daysBetween(lastStart, stats.fertileStart) + 1,
    fertileToDay: daysBetween(lastStart, stats.fertileEnd) + 1
  };
}

/** Phasen des laufenden Zyklus mit Zyklustagen (from/to) und Datum, lückenlos vom
    ersten Tag der Periode bis zum Tag vor der nächsten. Leere Phasen entfallen
    (z.B. keine Follikelphase bei kurzem Zyklus). Ist die Periode überfällig,
    reicht die Lutealphase bis heute. Ohne Vorhersage oder bei einer
    Erfassungslücke gibt es keine sinnvollen Zeiträume -> []. */
export function computeCyclePhases(outlook, showFertile = true){
  if (!outlook.expected || outlook.state === 'gap') return [];
  const { periodLength, fertileFromDay, fertileToDay, cycleDay, avgCycleLength, lastPeriodStart } = outlook;
  // Ohne fruchtbare Tage trennt der Eisprung (Tag vor dem Fensterende) die beiden Phasen.
  const lutealFrom = showFertile ? fertileToDay + 1 : fertileToDay - 1;
  const afterPeriod = periodLength + 1;
  return [
    { id: 'period', from: 1, to: periodLength },
    { id: 'follicular', from: afterPeriod, to: showFertile ? fertileFromDay - 1 : lutealFrom - 1 },
    ...(showFertile ? [{ id: 'fertile', from: Math.max(fertileFromDay, afterPeriod), to: fertileToDay }] : []),
    { id: 'luteal', from: Math.max(lutealFrom, afterPeriod), to: Math.max(avgCycleLength, cycleDay) }
  ].filter(p => p.from <= p.to).map(p => ({
    ...p,
    fromDate: addDays(lastPeriodStart, p.from - 1),
    toDate: addDays(lastPeriodStart, p.to - 1),
    isNow: cycleDay >= p.from && cycleDay <= p.to
  }));
}

/** Übersetzt die Muster aus computeRecurringPatterns() in Kalendertage ab heute:
    was in den nächsten `horizonDays` Tagen typischerweise ansteht. `isNow` heißt,
    der übliche Zeitraum hat schon begonnen. Sortiert nach Beginn. */
export function computeUpcomingPatterns(patterns, outlook, today, horizonDays, limit){
  if (!outlook.lastPeriodStart || outlook.state === 'gap') return [];
  // Bei überfälliger Periode ist der früheste noch mögliche Start heute.
  const nextStart = outlook.expected && outlook.daysUntil < 0 ? today : outlook.expected;
  const todayISO = formatISODate(today);
  const horizonISO = formatISODate(addDays(today, horizonDays ?? 14));

  const windows = p => {
    if (p.anchor === 'end') return nextStart ? [[addDays(nextStart, -p.to), addDays(nextStart, -p.from)]] : [];
    return [outlook.lastPeriodStart, nextStart].filter(Boolean)
      .map(start => [addDays(start, p.from - 1), addDays(start, p.to - 1)]);
  };
  return patterns.flatMap(p => {
    const win = windows(p).find(([, to]) => formatISODate(to) >= todayISO);
    if (!win || formatISODate(win[0]) > horizonISO) return [];
    return [{ key: p.key, kind: p.kind, label: p.label, from: win[0], to: win[1], isNow: formatISODate(win[0]) <= todayISO }];
  }).sort((a, b) => a.from - b.from).slice(0, limit ?? 4);
}

/** Zusammenhänge zwischen Beschwerden: (a) zwei Einträge, die auffällig oft am
    selben Tag vorkommen, (b) ein Eintrag, nach dem am FOLGETAG ein anderer
    deutlich häufiger auftritt als sonst. Mindestens 3 gemeinsame Vorkommen,
    damit es kein Zufall ist. Höchstens `limit` Ergebnisse, stärkste zuerst. */
export function computeCorrelations(entries, limit){
  const max = limit ?? 4;
  const daysByKey = new Map();
  const labels = new Map();
  const keysByDay = new Map();
  entries.forEach(e => {
    labels.set(e.key, e.label);
    if (!daysByKey.has(e.key)) daysByKey.set(e.key, new Set());
    daysByKey.get(e.key).add(e.iso);
    if (!keysByDay.has(e.iso)) keysByDay.set(e.iso, new Set());
    keysByDay.get(e.iso).add(e.key);
  });
  const keys = Array.from(daysByKey.keys());
  const allDays = Array.from(keysByDay.keys()).sort();
  if (allDays.length < 5) return [];
  const spanDays = daysBetween(parseISODate(allDays[0]), parseISODate(allDays[allDays.length - 1])) + 1;

  const results = [];
  for (let i = 0; i < keys.length; i++){
    for (let j = i + 1; j < keys.length; j++){
      const a = daysByKey.get(keys[i]);
      const b = daysByKey.get(keys[j]);
      let joint = 0;
      a.forEach(d => { if (b.has(d)) joint += 1; });
      const smaller = Math.min(a.size, b.size);
      if (joint >= 3 && joint / smaller >= 0.6){
        const [first, second] = a.size <= b.size ? [keys[i], keys[j]] : [keys[j], keys[i]];
        results.push({ type: 'sameDay', a: labels.get(first), b: labels.get(second), joint, base: smaller, strength: joint / smaller });
      }
    }
  }

  keys.forEach(ka => {
    keys.forEach(kb => {
      if (ka === kb) return;
      const a = daysByKey.get(ka);
      const b = daysByKey.get(kb);
      let follow = 0;
      a.forEach(d => {
        const nextIso = formatISODate(addDays(parseISODate(d), 1));
        if (b.has(nextIso) && !b.has(d)) follow += 1;
      });
      if (follow < 3) return;
      const ratio = (follow / a.size) / (b.size / spanDays);
      if (ratio >= 2) results.push({ type: 'nextDay', a: labels.get(ka), b: labels.get(kb), joint: follow, base: a.size, ratio, strength: Math.min(1, follow / a.size) + 0.01 });
    });
  });

  return results.sort((x, y) => y.strength - x.strength || y.joint - x.joint).slice(0, max);
}

/** Welcher Anteil der Zyklen hat an welchem Zyklustag welchen Eintrag? Grundlage
    für "Dein typischer Zyklus". Verschieden lange Zyklen werden auf `length`
    Spalten gelegt: die vordere Hälfte zählt ab Periodenbeginn, die hintere
    rückwärts ab der nächsten Periode. So bleiben "Tag 1" und "2 Tage davor" in
    jedem Zyklus an derselben Stelle; Tage, die in langen Zyklen dazwischen
    übrig sind, landen in der ersten hinteren Spalte. Es zählen nur
    abgeschlossene Zyklen mit mindestens einem Eintrag, ohne Ausreißer.
    from/to: mittlere Hälfte der Tage, bei anchor 'end' als Tage vor der
    nächsten Periode, sonst als Zyklustag (wie computeRecurringPatterns()). */
export function computeTypicalCycle(periods, entries, length){
  const sorted = [...periods].sort((a, b) => a.start.localeCompare(b.start));
  const front = Math.ceil(length / 2);
  const outliers = detectCycleOutliers(computeChartData(sorted).cycleLengths.map(c => c.length));
  const medianPeriod = median(sorted.map(p => daysBetween(parseISODate(p.start), parseISODate(p.end)) + 1)) || 0;

  const activeCycles = new Set();
  const byKey = new Map();
  entries.forEach(e => {
    const pos = cyclePositionForDate(e.iso, sorted);
    if (!pos || pos.cycleLength === null || outliers[pos.cycleIndex]) return;
    activeCycles.add(pos.cycleIndex);
    if (!byKey.has(e.key)){
      byKey.set(e.key, {
        key: e.key, kind: e.kind, label: e.label, cycles: new Set(), days: [], before: [],
        columns: Array.from({ length }, () => new Set())
      });
    }
    const g = byKey.get(e.key);
    const column = pos.cycleDay <= front ? pos.cycleDay - 1 : Math.max(front, length - pos.daysBefore);
    g.columns[Math.min(column, length - 1)].add(pos.cycleIndex);
    g.cycles.add(pos.cycleIndex);
    g.days.push(pos.cycleDay);
    g.before.push(pos.daysBefore);
  });

  const items = Array.from(byKey.values()).map(g => {
    const anchor = median(g.days) <= medianPeriod + 1 ? 'start' : (median(g.before) <= 10 ? 'end' : 'mid');
    const values = anchor === 'end' ? g.before : g.days;
    return {
      key: g.key, kind: g.kind, label: g.label, hits: g.cycles.size, anchor,
      from: Math.round(quantile(values, 0.25)), to: Math.round(quantile(values, 0.75)),
      columns: g.columns.map(c => c.size)
    };
  }).sort((a, b) => b.hits - a.hits || a.label.localeCompare(b.label, 'de'));
  return { cycleCount: activeCycles.size, front, items };
}

/** Schmerztage und stärkster Schmerz je Zyklus, älteste zuerst, ab dem ersten
    Zyklus mit einem Schmerz-Eintrag (davor wurde vermutlich noch nichts
    erfasst). max ist null, wenn nie eine Stärke angegeben wurde.
    trend vergleicht die Schmerztage der letzten drei abgeschlossenen Zyklen mit
    den drei davor: 'more' | 'less' | 'same' ab einem Tag Unterschied im
    Schnitt, null bei weniger als sechs Zyklen. */
export function computePainPerCycle(periods, dayLogsArray){
  const sorted = [...periods].sort((a, b) => a.start.localeCompare(b.start));
  const cycles = sorted.map((p, i) => ({ start: p.start, days: 0, max: null, current: i === sorted.length - 1 }));
  dayLogsArray.forEach(day => {
    if (!day.pain || !day.pain.length) return;
    const pos = cyclePositionForDate(day.date, sorted);
    if (!pos) return;
    const c = cycles[pos.cycleIndex];
    c.days += 1;
    day.pain.forEach(p => { if (p.intensity != null) c.max = Math.max(c.max ?? 0, p.intensity); });
  });
  const first = cycles.findIndex(c => c.days > 0);
  const used = first === -1 ? [] : cycles.slice(first);
  const done = used.filter(c => !c.current).map(c => c.days);
  let trend = null;
  if (done.length >= 6){
    const diff = average(done.slice(-3)) - average(done.slice(-6, -3));
    trend = diff >= 1 ? 'more' : (diff <= -1 ? 'less' : 'same');
  }
  return { cycles: used, trend };
}

/** Tageszeit (Index in APP_DATA.PAIN_TIME_OF_DAY: morgens 5–10, mittags 11–16,
    abends 17–21 Uhr, sonst nachts). Eine ausdrücklich gewählte Tageszeit geht
    der Uhrzeit vor. null, wenn beides fehlt. */
export function daypartIndex(entry){
  if (entry.timeOfDay){
    const i = APP_DATA.PAIN_TIME_OF_DAY.findIndex(t => t.id === entry.timeOfDay);
    if (i !== -1) return i;
  }
  const hour = loggedHour(entry.loggedAt);
  if (hour === null) return null;
  if (hour >= 5 && hour < 11) return 0;
  if (hour >= 11 && hour < 17) return 1;
  if (hour >= 17 && hour < 22) return 2;
  return 3;
}

/** Wie oft tritt welche Beschwerde zu welcher Tageszeit auf? Nur Schmerzen und
    Symptome, Stimmungen sind keine Beschwerden. Häufigste zuerst. */
export function computeDayparts(dayLogsArray, symptomCatalogList){
  const rows = new Map();
  const add = (kind, id, label, entry) => {
    const part = daypartIndex(entry);
    if (part === null) return;
    const key = kind + ':' + id;
    if (!rows.has(key)) rows.set(key, { key, kind, label, counts: [0, 0, 0, 0], total: 0 });
    rows.get(key).counts[part] += 1;
    rows.get(key).total += 1;
  };
  dayLogsArray.forEach(day => {
    (day.pain || []).forEach(p => {
      const cat = APP_DATA.PAIN_CATEGORIES.find(c => c.id === p.category);
      add('pain', p.category || '_generic', cat ? cat.label : 'Schmerzen', p);
    });
    (day.symptoms || []).forEach(s => {
      const item = symptomCatalogList.find(c => c.id === s.catalogId);
      add('symptom', s.catalogId, item ? item.label : s.catalogId, s);
    });
  });
  return Array.from(rows.values()).sort((a, b) => b.total - a.total || a.label.localeCompare(b.label, 'de'));
}

/** Tage mit guter und mit belasteter Stimmung in fünf Zyklusabschnitten:
    während der Periode, drei gleich lange Abschnitte danach, und die letzten
    fünf Tage vor der nächsten Periode. Ein Tag mit beidem zählt auf beiden
    Seiten; Stimmungen ohne Wertung (valence) zählen nicht. Nur abgeschlossene
    Zyklen. best: Abschnitt mit dem höchsten Anteil guter Tage (bei Gleichstand
    der mit mehr guten Tagen), null ohne einen guten Tag. */
export function computeMoodSections(periods, dayLogsArray, moodCatalogList){
  const sorted = [...periods].sort((a, b) => a.start.localeCompare(b.start));
  const valence = new Map(moodCatalogList.map(m => [m.id, m.valence]));
  const sections = Array.from({ length: 5 }, () => ({ good: 0, bad: 0 }));
  let dayCount = 0;
  dayLogsArray.forEach(day => {
    const values = (day.moods || []).map(m => valence.get(m.catalogId));
    const good = values.some(v => v > 0);
    const bad = values.some(v => v < 0);
    if (!good && !bad) return;
    const pos = cyclePositionForDate(day.date, sorted);
    if (!pos || pos.cycleLength === null) return;
    let index;
    if (pos.inPeriod) index = 0;
    else if (pos.daysBefore <= 5) index = 4;
    else {
      const p = sorted[pos.cycleIndex];
      const periodLength = daysBetween(parseISODate(p.start), parseISODate(p.end)) + 1;
      const middle = pos.cycleLength - 5 - periodLength;
      index = 1 + Math.min(2, Math.floor((pos.cycleDay - periodLength - 1) / middle * 3));
    }
    if (good) sections[index].good += 1;
    if (bad) sections[index].bad += 1;
    dayCount += 1;
  });
  const share = s => s.good / (s.good + s.bad);
  let best = null;
  sections.forEach((s, i) => {
    if (!s.good) return;
    if (best === null || share(s) > share(sections[best])
      || (share(s) === share(sections[best]) && s.good > sections[best].good)) best = i;
  });
  return { sections, dayCount, best };
}

/* ---------------------------------------------------
   SUCHE (13-search.js)
   "Wann hatte ich …?": alle erfassten Schmerzen, Symptome, Stimmungen und
   Notizen als flache Liste einzelner Vorkommen, plus Filter und eine kleine
   Zusammenfassung. Reine Funktionen ohne DOM/State, damit testbar.
--------------------------------------------------- */

/** Für tolerante Suche: Kleinbuchstaben, Umlaute/Akzente weg, ß -> ss,
    ae/oe/ue -> a/o/u (so finden "ubel", "uebel" und "Übel" dasselbe). */
export function normalizeSearchText(str){
  return String(str || '')
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/ae/g, 'a').replace(/oe/g, 'o').replace(/ue/g, 'u')
    .trim();
}

/** Jedes einzelne Vorkommen als Suchtreffer-Kandidat. kind: 'pain' |
    'symptom' | 'mood' | 'note'; key fasst gleiche Einträge zusammen (z.B.
    'pain:kopf'), detail sind Zusatzinfos (Intensität, Tageszeit, Notiz). */
export function buildSearchOccurrences(dayLogsArray, symptomCatalogList, moodCatalogList){
  const out = [];
  const todLabel = entry => (APP_DATA.PAIN_TIME_OF_DAY.find(t => t.id === entry.timeOfDay) || { label: '' }).label;
  dayLogsArray.forEach(day => {
    (day.pain || []).forEach(p => {
      const cat = APP_DATA.PAIN_CATEGORIES.find(c => c.id === p.category);
      const tod = todLabel(p);
      const detail = [];
      if (p.note) detail.push(p.note);
      if (p.intensity != null) detail.push(`${p.intensity}/10`);
      if (tod) detail.push(tod);
      out.push({
        iso: day.date, kind: 'pain', key: 'pain:' + (p.category || '_generic'),
        label: cat ? cat.label : 'Schmerzen', detail: detail.join(' · '),
        intensity: p.intensity ?? null, loggedAt: p.loggedAt || null
      });
    });
    (day.symptoms || []).forEach(s => {
      const item = symptomCatalogList.find(c => c.id === s.catalogId);
      out.push({ iso: day.date, kind: 'symptom', key: 'symptom:' + s.catalogId, label: item ? item.label : s.catalogId, detail: todLabel(s), intensity: null, loggedAt: s.loggedAt || null });
    });
    (day.moods || []).forEach(m => {
      const item = moodCatalogList.find(c => c.id === m.catalogId);
      out.push({ iso: day.date, kind: 'mood', key: 'mood:' + m.catalogId, label: item ? item.label : m.catalogId, detail: todLabel(m), intensity: null, loggedAt: m.loggedAt || null });
    });
    if (day.note && day.note.trim()){
      out.push({ iso: day.date, kind: 'note', key: 'note', label: 'Notiz', detail: day.note.trim(), intensity: null, loggedAt: null });
    }
  });
  return out;
}

/** Alle überhaupt vorkommenden Einträge (ohne Notizen) mit Anzahl, Anzahl
    Tage und letztem Datum — sortiert nach Häufigkeit. Grundlage für die
    Auswahl-Chips der Suche. */
export function searchableItems(occurrences){
  const map = new Map();
  occurrences.forEach(o => {
    if (o.kind === 'note') return;
    if (!map.has(o.key)) map.set(o.key, { key: o.key, kind: o.kind, label: o.label, count: 0, days: new Set(), lastIso: o.iso });
    const it = map.get(o.key);
    it.count += 1;
    it.days.add(o.iso);
    if (o.iso > it.lastIso) it.lastIso = o.iso;
  });
  return Array.from(map.values())
    .map(it => ({ ...it, days: it.days.size }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'de'));
}

/** Filtert Vorkommen. filter: { query, kind ('all'|…), key, fromISO }.
    query durchsucht Bezeichnung und Zusatzinfos (inkl. Notizen). */
export function filterOccurrences(occurrences, filter){
  const q = normalizeSearchText(filter.query);
  const kind = filter.kind || 'all';
  return occurrences.filter(o => {
    if (filter.fromISO && o.iso < filter.fromISO) return false;
    if (filter.key && o.key !== filter.key) return false;
    if (kind !== 'all' && o.kind !== kind) return false;
    if (q && !normalizeSearchText(o.label + ' ' + o.detail).includes(q)) return false;
    return true;
  });
}

/** Treffer nach Tag gruppiert, neuester Tag zuerst, innerhalb eines Tages
    nach Erfassungszeit. */
export function groupOccurrencesByDay(occurrences){
  const map = new Map();
  occurrences.forEach(o => {
    if (!map.has(o.iso)) map.set(o.iso, []);
    map.get(o.iso).push(o);
  });
  return Array.from(map.entries())
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([iso, items]) => ({
      iso,
      items: items.slice().sort((a, b) => (a.loggedAt || '').localeCompare(b.loggedAt || ''))
    }));
}

/** Zusammenfassung für die Kopf-Karte der Suchergebnisse: Anzahl, Tage,
    erstes/letztes Datum, typischer Zyklustag-Bereich (mittlere Hälfte),
    Anteil während der Periode, typische Uhrzeit und Ø-Intensität. */
export function summarizeOccurrences(occurrences, periods){
  if (!occurrences.length) return null;
  const sorted = periods.slice().sort((a, b) => a.start.localeCompare(b.start));
  const dayList = Array.from(new Set(occurrences.map(o => o.iso))).sort();
  const cycleDays = [];
  let inPeriod = 0;
  dayList.forEach(iso => {
    const pos = cyclePositionForDate(iso, sorted);
    if (!pos) return;
    cycleDays.push(pos.cycleDay);
    if (pos.inPeriod) inPeriod += 1;
  });
  const hours = new Array(24).fill(0);
  let timed = 0;
  occurrences.forEach(o => {
    if (!o.loggedAt) return;
    hours[new Date(o.loggedAt).getHours()] += 1;
    timed += 1;
  });
  const intens = occurrences.map(o => o.intensity).filter(v => v != null);
  return {
    count: occurrences.length,
    days: dayList.length,
    firstIso: dayList[0],
    lastIso: dayList[dayList.length - 1],
    cycleDayRange: cycleDays.length >= 3
      ? [Math.round(quantile(cycleDays, 0.25)), Math.round(quantile(cycleDays, 0.75))]
      : null,
    periodShare: cycleDays.length ? inPeriod / cycleDays.length : null,
    peakHour: timed >= 3 ? hours.indexOf(Math.max(...hours)) : null,
    avgIntensity: intens.length ? average(intens) : null
  };
}
