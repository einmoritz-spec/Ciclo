import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { loadSettings } from '../js/01-storage.js';
import { State, applyColorScheme, favoriteColors, setSoftAccent, setUiStyle, softAccent } from '../js/02-state-theme.js';
import { contrastRatio } from '../js/03-utils.js';
import { goSettings } from '../js/09-settings.js';
import { SOFT_ACCENTS, SOFT_ACCENT_DEFAULT, SOFT_BG, hexToHsv, hexToOklch, hsvToHex, oklchToHex, softAccentTones } from '../js/18-weiche-farben.js';
import { APP_DATA } from '../js/data/app-data.js';

const css = readFileSync('css/weich.css', 'utf8');
const root = document.documentElement;
const $ = sel => document.querySelector(sel);
const open = page => { goSettings(); $(`[data-settings-page="${page}"]`).click(); };

beforeEach(() => {
  localStorage.clear();
  document.body.innerHTML = '<div id="app"></div>';
  Object.assign(State.settings, { uiStyle: 'classic', softAccent: SOFT_ACCENT_DEFAULT, favoriteColors: [], themePreset: 'wald' });
  applyColorScheme('light');
});

describe('Weiches Design', () => {
  it('ist standardmäßig aus, auch bei alten Einstellungen', () => {
    expect(root.dataset.style).toBe('classic');
    delete State.settings.uiStyle;
    applyColorScheme('light');
    expect(root.dataset.style).toBe('classic');
  });

  it('lässt sich in den Einstellungen an- und ausschalten, das Farbthema bleibt erhalten', () => {
    const classic = root.style.cssText;
    open('style');
    $('[data-ui-style="soft"]').click();
    expect(root.dataset.style).toBe('soft');
    expect(loadSettings().uiStyle).toBe('soft');
    // Sonst würden die Farben des Farbthemas css/weich.css überdecken
    expect(root.style.getPropertyValue('--color-bg')).toBe('');
    setSoftAccent('#5b9bd5');
    expect(root.style.getPropertyValue('--accent')).not.toBe('');
    $('[data-ui-style="classic"]').click();
    expect(root.style.cssText).toBe(classic);
    expect(softAccent()).toBe('#5b9bd5');
  });

  it('übernimmt eine Farbe der Palette sofort', () => {
    setUiStyle('soft');
    open('color');
    $('[data-accent="#9b7fd4"]').click();
    expect(loadSettings().softAccent).toBe('#9b7fd4');
    expect($('[data-accent="#9b7fd4"]').getAttribute('aria-checked')).toBe('true');
    $(`[data-accent="${SOFT_ACCENT_DEFAULT}"]`).click();
    expect(root.style.getPropertyValue('--accent')).toBe('');
  });

  it('zeigt im Farbwähler eine Vorschau und speichert erst auf Wunsch', () => {
    setUiStyle('soft');
    open('color');
    const type = value => { const i = $('#colorPickerHex'); i.value = value; i.oninput(); };
    $('#accentCustomBtn').click();
    type('123');
    expect(root.style.getPropertyValue('--accent')).toBe('');
    type('3366cc');
    expect(root.style.getPropertyValue('--accent')).not.toBe('');
    $('#colorPickerCancel').click();
    expect(root.style.getPropertyValue('--accent')).toBe('');
    expect(softAccent()).toBe(SOFT_ACCENT_DEFAULT);

    $('#accentCustomBtn').click();
    type('#3366CC');
    $('#colorPickerFav').click();
    $('#colorPickerSave').click();
    expect(loadSettings().softAccent).toBe('#3366cc');
    expect(favoriteColors()).toEqual(['#3366cc']);
    expect($('[data-favorite]').getAttribute('aria-checked')).toBe('true');
    expect($('#colorPickerBackdrop')).toBeNull();
  });

  it('ignoriert ungültige Farben aus einer Sicherung', () => {
    State.settings.softAccent = '"><b>';
    State.settings.favoriteColors = ['"><img src=x>', '#112233'];
    expect(softAccent()).toBe(SOFT_ACCENT_DEFAULT);
    expect(favoriteColors()).toEqual(['#112233']);
  });

  it('kennt jede Farbvariable der Farbthemen und jede Abstufung', () => {
    Object.keys(APP_DATA.THEME_PRESETS[0].light).filter(n => n !== '--color-predicted-rgb')
      .concat(Object.keys(softAccentTones('#5b9bd5', 'light')))
      .forEach(name => expect(css, name).toContain(`${name}:`));
  });
});

describe('Farben im weichen Design', () => {
  const colors = [...SOFT_ACCENTS.map(c => c.hex), '#000000', '#ffffff', '#ffff00', '#0000ff', '#00ff00', '#808080'];
  it.each(colors)('%s bleibt lesbar', hex => {
    for (const [mode, inkBg] of [['light', '#D3D8D3'], ['dark', '#292B30']]){
      const t = softAccentTones(hex, mode);
      expect(Object.values(t).join()).not.toMatch(/NaN|undefined/);
      expect(contrastRatio(t['--accent-ink'], inkBg)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(t['--num-1'], t['--on-num'])).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(t['--num-2'], t['--on-num'])).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(t['--accent'], t['--on-hot'])).toBeGreaterThanOrEqual(2.9);
      expect(contrastRatio(t['--accent'], SOFT_BG[mode])).toBeGreaterThanOrEqual(1.5);
    }
  });

  it('Umrechnungen sind umkehrbar', () => {
    SOFT_ACCENTS.forEach(({ hex }) => {
      const { l, c, h } = hexToOklch(hex);
      const { h: hue, s, v } = hexToHsv(hex);
      for (const back of [oklchToHex(l, c, h), hsvToHex(hue, s, v)]){
        [1, 3, 5].forEach(i => expect(Math.abs(parseInt(hex.slice(i, i + 2), 16) - parseInt(back.slice(i, i + 2), 16))).toBeLessThanOrEqual(2));
      }
    });
  });

  it('lässt die Leiste unten ohne Fläche dahinter schweben', () => {
    const nav = css.match(/\n {2}\.bottom-nav\{([^}]*)\}/)[1];
    expect(nav).toContain('position:absolute');
    expect(nav).toContain('background:none');
    // Das Milchglas ragt aus #app heraus. Ohne clip verschiebt scrollIntoView() die App.
    expect(css).toMatch(/& #app\{[^}]*overflow:clip/);
    // Das Letzte auf jeder Seite muss über die Leiste scrollen können.
    expect(css).toMatch(/\.today-scroll, \.stats-scroll, \.calendar-scroll\{ padding-bottom:calc\(var\(--nav-space\)/);
  });
});
