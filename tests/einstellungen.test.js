import { beforeEach, describe, expect, it } from 'vitest';
import { loadSettings } from '../js/01-storage.js';
import { State, isItemHidden } from '../js/02-state-theme.js';
import { contrastRatio, generateEarthyTheme } from '../js/03-utils.js';
import { goSettings, renderSettingsView } from '../js/09-settings.js';
import { APP_DATA } from '../js/data/app-data.js';

const $ = sel => document.querySelector(sel);
const PAGES = ['visibility', 'style', 'color', 'scheme', 'entry', 'custom', 'backup', 'restore', 'report'];
const title = () => $('.app-title').textContent;

describe('Einstellungen', () => {
  beforeEach(() => {
    localStorage.clear();
    document.body.innerHTML = '<div id="app"></div>';
    State.settings.hiddenItems = [];
    State.settings.detailLevel = 'quick';
    State.customItems = { symptoms: [], moods: [] };
    goSettings();
  });

  it('zeigt auf der Übersicht alle Bereiche als Zeilen', () => {
    expect(title()).toBe('Einstellungen');
    expect([...document.querySelectorAll('[data-settings-page]')].map(b => b.dataset.settingsPage))
      .toEqual(PAGES);
    expect($('#dripImportRow')).not.toBeNull();
  });

  it('kommt auf der Übersicht ohne Erklärtexte aus', () => {
    expect(document.querySelectorAll('.settings-scroll small, .settings-scroll p')).toHaveLength(0);
  });

  it('erklärt eine neue Ansicht erst beim Einschalten', () => {
    State.settings.newEntry = false;
    renderSettingsView();
    const input = $('[data-new-view="newEntry"]');
    input.click();
    expect($('.visibility-toast').textContent).toBe(APP_DATA.NEW_VIEWS.find(v => v.id === 'newEntry').hint);
    $('.visibility-toast').remove();
    input.click();
    expect($('.visibility-toast')).toBeNull();
  });

  it('blendet „Umfang“ aus, solange er nichts bewirkt', () => {
    const input = $('[data-new-view="newEntry"]');
    expect($('[data-settings-page="entry"]').hidden).toBe(false);
    input.click();
    expect($('[data-settings-page="entry"]').hidden).toBe(true);
    input.click();
    expect($('[data-settings-page="entry"]').hidden).toBe(false);
  });

  it('führt zur Sicherung und zum Drip-Import', () => {
    $('[data-settings-page="backup"]').click();
    expect($('#exportBtn')).not.toBeNull();
    goSettings();
    $('#dripImportRow').click();
    expect(history.state.view).toBe('import');
    expect(title()).toBe('Aus Drip übernehmen');
  });

  it('öffnet jede Unterseite und merkt sie sich für Neuladen und Zurück', () => {
    PAGES.forEach(page => {
      goSettings();
      $(`[data-settings-page="${page}"]`).click();
      expect(history.state).toEqual({ view: 'settings', page });
      const opened = title();
      expect(opened).not.toBe('Einstellungen');
      renderSettingsView();
      expect(title()).toBe(opened);
    });
  });

  it('speichert Detailgrad und Farbschema', () => {
    $('[data-settings-page="entry"]').click();
    $('[data-detail-level="detailed"]').click();
    expect(loadSettings().detailLevel).toBe('detailed');
    expect($('[data-detail-level="detailed"]').getAttribute('aria-checked')).toBe('true');
    goSettings();
    $('[data-settings-page="scheme"]').click();
    $('[data-scheme="dark"]').click();
    expect(loadSettings().colorScheme).toBe('dark');
    expect(loadSettings().detailLevel).toBe('detailed');
  });

  it('blendet Karten der Auswertung aus und wieder ein', () => {
    $('[data-settings-page="visibility"]').click();
    const input = $('[data-vis-id]');
    input.click();
    expect(isItemHidden(input.dataset.visId)).toBe(true);
    input.click();
    expect(isItemHidden(input.dataset.visId)).toBe(false);
  });

  it('zeigt eigene Namen als Text, nicht als HTML', () => {
    State.customItems = { symptoms: [{ id: 'x', label: '<b>Knie</b>' }], moods: [] };
    $('[data-settings-page="custom"]').click();
    expect($('.custom-item-label').textContent).toBe('<b>Knie</b>');
  });
});

describe('Graue Schrift ist lesbar (Kontrast mindestens 4,5)', () => {
  const themes = [
    ...APP_DATA.THEME_PRESETS.map(p => [p.name, p]),
    ...APP_DATA.EARTHY_PALETTE.map(hex => [`Eigene Farbe ${hex}`, generateEarthyTheme(hex)])
  ];
  it.each(themes)('%s', (_name, theme) => {
    for (const vars of [theme.light, theme.dark]){
      for (const bg of ['--color-bg', '--color-surface']){
        expect(contrastRatio(vars['--color-text-muted'], vars[bg])).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
