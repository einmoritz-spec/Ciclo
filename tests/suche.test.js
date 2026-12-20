import { describe, it, expect } from 'vitest';
import {
  normalizeSearchText, buildSearchOccurrences, searchableItems, filterOccurrences,
  groupOccurrencesByDay, summarizeOccurrences
} from '../js/03-utils.js';
import { APP_DATA } from '../js/data/app-data.js';

const logs = [
  { date: '2026-03-01', note: 'Viel Kaffee', pain: [{ id: 'a', category: 'kopf', intensity: 6, timeOfDay: 'evening', note: null, loggedAt: '2026-03-01T18:00:00' }], symptoms: [{ id: 's1', catalogId: 'uebelkeit', loggedAt: null }], moods: [] },
  { date: '2026-03-02', note: null, pain: [{ id: 'b', category: 'kopf', intensity: 4, timeOfDay: null, note: null, loggedAt: '2026-03-02T19:00:00' }], symptoms: [], moods: [{ id: 'm1', catalogId: 'reizbar', loggedAt: null }] },
  { date: '2026-04-10', note: null, pain: [{ id: 'c', category: 'sonstige', intensity: null, timeOfDay: null, note: 'Knie', loggedAt: null }], symptoms: [], moods: [] }
];
const occ = buildSearchOccurrences(logs, APP_DATA.SYMPTOM_CATEGORIES, APP_DATA.MOOD_CATEGORIES);

describe('Suche', () => {
  it('normalisiert Umlaute tolerant', () => {
    expect(normalizeSearchText('Übelkeit')).toBe(normalizeSearchText('uebelkeit'));
    expect(normalizeSearchText('Heißhunger')).toBe('heisshunger');
  });
  it('baut Vorkommen inkl. Notizen', () => {
    expect(occ).toHaveLength(6);
    expect(occ.find(o => o.kind === 'note').detail).toBe('Viel Kaffee');
  });
  it('zählt Einträge nach Häufigkeit (ohne Notizen)', () => {
    const items = searchableItems(occ);
    expect(items[0]).toMatchObject({ key: 'pain:kopf', count: 2, days: 2, lastIso: '2026-03-02' });
    expect(items.some(i => i.kind === 'note')).toBe(false);
  });
  it('filtert nach Text, Art, Eintrag und Zeitraum', () => {
    expect(filterOccurrences(occ, { query: 'ubel' }).map(o => o.key)).toEqual(['symptom:uebelkeit']);
    expect(filterOccurrences(occ, { query: 'knie' })).toHaveLength(1);
    expect(filterOccurrences(occ, { query: 'kaffee' })[0].kind).toBe('note');
    expect(filterOccurrences(occ, { kind: 'mood' })).toHaveLength(1);
    expect(filterOccurrences(occ, { key: 'pain:kopf', fromISO: '2026-03-02' })).toHaveLength(1);
  });
  it('gruppiert nach Tag, neuester zuerst', () => {
    const g = groupOccurrencesByDay(occ);
    expect(g.map(x => x.iso)).toEqual(['2026-04-10', '2026-03-02', '2026-03-01']);
  });
  it('fasst Treffer zusammen', () => {
    const periods = [{ id: 'p', start: '2026-03-01', end: '2026-03-04' }];
    const sum = summarizeOccurrences(filterOccurrences(occ, { key: 'pain:kopf' }), periods);
    expect(sum).toMatchObject({ count: 2, days: 2, firstIso: '2026-03-01', lastIso: '2026-03-02', periodShare: 1, avgIntensity: 5 });
    expect(summarizeOccurrences([], periods)).toBeNull();
  });
});
