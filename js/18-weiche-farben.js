import { contrastRatio } from './03-utils.js';

/* ---------------------------------------------------
   AKZENTFARBE IM STIL "WEICH"
   css/weich.css ist auf Orange abgestimmt: Taste, Flüssigkeit, Schrift und
   getönte Flächen sind eigene Abstufungen davon. Bei einer anderen Farbe
   werden genau diese Abstufungen hier berechnet und von 02-state-theme.js als
   CSS-Variablen auf <html> gesetzt. Material, Licht und Schatten bleiben gleich.
   Rechenweg und Palette stammen aus der Trainingsapp (js/02b-soft-accent.js).

   Gerechnet wird in OKLCH (Helligkeit, Buntheit, Farbton), weil gleiche
   Helligkeit dort auch gleich hell aussieht: Blau sitzt so genauso im
   Material wie Orange.
--------------------------------------------------- */

export const SOFT_ACCENT_DEFAULT = '#EE5A1F'; // = --accent in css/weich.css
export const SOFT_BG = { light: '#DEE2DE', dark: '#232529' }; // = --bg in css/weich.css

export const SOFT_ACCENTS = [
  { name: 'Orange (Standard)', hex: SOFT_ACCENT_DEFAULT },
  { name: 'Gelb', hex: '#d9c74a' },
  { name: 'Senfgelb', hex: '#c9982e' },
  { name: 'Hellorange', hex: '#e08a3e' },
  { name: 'Rostrotbraun', hex: '#b0603f' },
  { name: 'Rot', hex: '#d9534f' },
  { name: 'Bordeaux', hex: '#8c3b4a' },
  { name: 'Pink', hex: '#d9678c' },
  { name: 'Lila', hex: '#9b7fd4' },
  { name: 'Marineblau', hex: '#3d5a8a' },
  { name: 'Blau', hex: '#5b9bd5' },
  { name: 'Zyan', hex: '#4bb8c4' },
  { name: 'Türkis', hex: '#4fb3a9' },
  { name: 'Mint', hex: '#5fbf8f' },
  { name: 'Grün', hex: '#6bb35c' },
  { name: 'Khaki', hex: '#57662D' },
  { name: 'Beige', hex: '#FFE4C4' }
];

export function isHexColor(value){
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
}
export function sameColor(a, b){
  return a.toLowerCase() === b.toLowerCase();
}

/** @param {string} hex */
export function hexToOklch(hex){
  const [r, g, b] = [1, 3, 5].map(i => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, c: Math.hypot(A, B), h: Math.atan2(B, A) };
}

/** Farben außerhalb des darstellbaren Bereichs verlieren Buntheit, nicht Helligkeit. */
export function oklchToHex(L, C, h){
  for (let c = Math.max(0, C); ; c -= 0.004){
    const A = Math.max(0, c) * Math.cos(h), B = Math.max(0, c) * Math.sin(h);
    const l = Math.pow(L + 0.3963377774 * A + 0.2158037573 * B, 3);
    const m = Math.pow(L - 0.1055613458 * A - 0.0638541728 * B, 3);
    const s = Math.pow(L - 0.0894841775 * A - 1.291485548 * B, 3);
    const rgb = [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
    ];
    if (c > 0 && rgb.some(v => v < -0.0005 || v > 1.0005)) continue;
    return '#' + rgb.map(v => {
      const x = Math.min(1, Math.max(0, v));
      const n = x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
      return Math.round(n * 255).toString(16).padStart(2, '0');
    }).join('');
  }
}

/** Alle Abstufungen zu einer Farbe. Sehr helle und sehr dunkle Töne werden so
    weit angepasst, dass sie sich vom Grund abheben und lesbar bleiben.
    @param {string} hex @param {'light'|'dark'} mode
    @returns {import('./types.js').ThemeVarSet} */
export function softAccentTones(hex, mode){
  const dark = mode === 'dark';
  const base = hexToOklch(hex);
  let L = Math.min(dark ? 0.82 : 0.77, Math.max(dark ? 0.58 : 0.48, base.l));
  const k = Math.min(1.15, base.c / 0.194); // Buntheit im Verhältnis zum Orange
  // Reines Gelb kippt beim Abdunkeln ins Olive, auf hellem Grund deshalb etwas wärmer
  const deg = base.h * 180 / Math.PI;
  const hue = base.h - (dark ? 0 : 8 * Math.max(0, 1 - Math.abs(deg - 104) / 16)) * Math.PI / 180;
  const tone = (l, c) => oklchToHex(l, c * k, hue);
  const triplet = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)).join(',');
  // Leuchtende Töne wirken heller, als ihr L sagt: abdunkeln, bis sie sich abheben
  while (!dark && L > 0.5 && contrastRatio(tone(L, 0.194), SOFT_BG.light) < 1.6) L -= 0.01;
  const accent = tone(L, 0.194);

  // Schrift: 4,6:1 gegen die ungünstigste Fläche (hell: Mulde, dunkel: Karte)
  let inkL = dark ? Math.max(L, 0.74) : Math.min(L, 0.52);
  let ink = tone(inkL, 0.165);
  while (contrastRatio(ink, dark ? '#292B30' : '#D3D8D3') < 4.6 && inkL > 0.1 && inkL < 0.98){
    inkL += dark ? 0.01 : -0.01;
    ink = tone(inkL, 0.165);
  }

  // Flächen mit kleinen Zahlen (Periodentage): 4,5:1 zur Schrift darauf
  const onHot = contrastRatio(accent, '#ffffff') >= 2.9 ? '#ffffff' : '#1B211E';
  let numL = L, num = accent;
  while (contrastRatio(num, onHot) < 4.5 && numL > 0.1 && numL < 0.95){
    numL += onHot === '#ffffff' ? -0.01 : 0.01;
    num = tone(numL, 0.185);
  }

  // Das fruchtbare Fenster liegt direkt neben der Periode: bei grünem Akzent Gold statt Grün
  const nearGreen = base.c > 0.03 && deg > 110 && deg < 205;
  return {
    '--accent': accent, '--accent-ink': ink,
    // Zeichen auf der farbigen Taste: weiß, solange es sich abhebt, sonst dunkel
    '--on-hot': onHot,
    '--num-1': num, '--num-2': tone(numL + (onHot === '#ffffff' ? -0.05 : 0.03), 0.185), '--on-num': onHot,
    '--hot-1': tone(L + 0.03, 0.185), '--hot-2': tone(L - 0.048, 0.195),
    '--hot-deep': triplet(tone(0.38, 0.127)), '--hot-glint': triplet(tone(0.85, 0.092)),
    '--liq-1': tone(Math.min(0.88, L + 0.11), 0.15), '--liq-2': tone(L + 0.018, 0.188), '--liq-3': tone(L - 0.044, 0.194),
    '--calm-1': dark ? tone(0.489, 0.099) : tone(0.848, 0.072), '--calm-2': dark ? tone(0.405, 0.083) : tone(0.78, 0.099),
    '--tint-hot': `rgba(${triplet(dark ? tone(L + 0.05, 0.17) : accent)},${dark ? 0.16 : 0.14})`,
    '--note-accent': tone(0.781, 0.136),
    '--fertile': nearGreen ? (dark ? '#D9AC52' : '#C08F2B') : (dark ? '#6FB48F' : '#5A9C7B')
  };
}

/** So sieht eine Farbe der Palette im weichen Design tatsächlich aus. */
export function softDisplayColor(hex, mode){
  return sameColor(hex, SOFT_ACCENT_DEFAULT) ? hex : softAccentTones(hex, mode)['--accent'];
}

export function hsvToHex(h, s, v){
  s /= 100; v /= 100;
  const f = n => {
    const k = (n + h / 60) % 6;
    return Math.round((v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255).toString(16).padStart(2, '0');
  };
  return `#${f(5)}${f(3)}${f(1)}`;
}
export function hexToHsv(hex){
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  let h = 0;
  if (d) h = max === r ? 60 * (((g - b) / d) % 6) : max === g ? 60 * ((b - r) / d + 2) : 60 * ((r - g) / d + 4);
  return { h: h < 0 ? h + 360 : h, s: max ? d / max * 100 : 0, v: max * 100 };
}
