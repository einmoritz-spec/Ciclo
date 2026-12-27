import { beforeEach, describe, expect, it } from 'vitest';
import { loadSettings } from '../js/01-storage.js';
import { State, isNewViewOn, setNewView } from '../js/02-state-theme.js';
import { renderSettingsView } from '../js/09-settings.js';
import { APP_DATA } from '../js/data/app-data.js';

const IDS = ['newHome', 'newEntry', 'newCalendar'];

describe('Schalter für die neuen Ansichten', () => {
  beforeEach(() => {
    localStorage.clear();
    IDS.forEach(id => { State.settings[id] = false; });
    APP_DATA.NEW_VIEWS.forEach(v => { v.ready = true; });
    document.body.innerHTML = '<div id="app"></div>';
  });

  it('sind drei und alle standardmäßig aus', () => {
    expect(APP_DATA.NEW_VIEWS.map(v => v.id)).toEqual(IDS);
    IDS.forEach(id => expect(isNewViewOn(id)).toBe(false));
  });

  it('gelten als aus, wenn der gespeicherte Stand sie nicht kennt', () => {
    delete State.settings.newHome;
    expect(isNewViewOn('newHome')).toBe(false);
  });

  it('schalten einzeln und werden gespeichert', () => {
    setNewView('newEntry', true);
    expect(IDS.map(isNewViewOn)).toEqual([false, true, false]);
    expect(loadSettings().newEntry).toBe(true);
    setNewView('newEntry', false);
    expect(loadSettings().newEntry).toBe(false);
  });

  it('lassen sich in den Einstellungen umlegen', () => {
    renderSettingsView();
    const input = document.querySelector('[data-new-view="newCalendar"]');
    expect(input.checked).toBe(false);
    input.click();
    expect(isNewViewOn('newCalendar')).toBe(true);
    expect(loadSettings().newCalendar).toBe(true);
  });

  it('erscheinen erst, wenn die Ansicht eingebaut ist', () => {
    APP_DATA.NEW_VIEWS.forEach(v => { v.ready = v.id === 'newHome'; });
    renderSettingsView();
    expect([...document.querySelectorAll('[data-new-view]')].map(i => i.dataset.newView)).toEqual(['newHome']);
  });
});
