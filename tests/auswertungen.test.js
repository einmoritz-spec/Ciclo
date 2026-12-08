import { describe, it, expect } from 'vitest';
import {
  addDays, parseISODate, formatISODate,
  quantile, computeCycleRows, computePredictionAccuracy, flattenDayEntries,
  cyclePositionForDate, computeRecurringPatterns, computePhaseHeatmap,
  computeMoodBalance, computeCorrelations
} from '../js/03-utils.js';
import { APP_DATA } from '../js/data/app-data.js';

function period(start, end){ return { id: 'p_' + start, start, end }; }
const iso = (start, offset) => formatISODate(addDays(parseISODate(start), offset));

// Sechs Perioden, Zykluslängen 28, 30, 28, 29, 28 (laufender sechster Zyklus)
const starts = ['2026-01-01', '2026-01-29', '2026-02-28', '2026-03-28', '2026-04-26', '2026-05-24'];
const periods = starts.map(s => period(s, iso(s, 4)));

function day(date, parts){
  return { date, note: null, pain: parts.pain || [], symptoms: parts.symptoms || [], moods: parts.moods || [] };
}

describe('quantile', () => {
  it('interpoliert linear', () => {
    expect(quantile([1, 2, 3, 4, 5], 0.5)).toBe(3);
    expect(quantile([1, 2, 3, 4], 0.25)).toBeCloseTo(1.75);
    expect(quantile([], 0.5)).toBeNull();
  });
});

describe('computeCycleRows', () => {
  it('liefert neueste Periode zuerst, laufenden Zyklus mit heutigem Tag', () => {
    const rows = computeCycleRows(periods, parseISODate('2026-06-02'));
    expect(rows).toHaveLength(6);
    expect(rows[0]).toMatchObject({ start: '2026-05-24', current: true, currentDay: 10, cycleLength: null, periodLength: 5 });
    expect(rows[1]).toMatchObject({ start: '2026-04-26', cycleLength: 28, current: false });
    expect(rows[5].cycleLength).toBe(28);
  });

  it('markiert Erfassungslücken als Ausreißer', () => {
    const ps = [...periods.slice(0, 5), period('2026-10-01', '2026-10-05')];
    const rows = computeCycleRows(ps, parseISODate('2026-10-10'));
    expect(rows[1].isOutlier).toBe(true);
    expect(rows[2].isOutlier).toBe(false);
  });
});

describe('computePredictionAccuracy', () => {
  it('rechnet die damalige Vorhersage nach', () => {
    const acc = computePredictionAccuracy(periods);
    // Zyklen 3–5 haben je mind. 2 Vorgänger
    expect(acc.items).toHaveLength(3);
    expect(acc.items[0].actual).toBe(28);
    expect(Math.abs(acc.items[0].diff)).toBeLessThanOrEqual(2);
    expect(acc.avgAbsDiff).toBeGreaterThanOrEqual(0);
  });

  it('ist leer bei zu wenig Zyklen', () => {
    expect(computePredictionAccuracy(periods.slice(0, 3)).items).toHaveLength(0);
  });
});

describe('flattenDayEntries / cyclePositionForDate', () => {
  it('zählt je Tag und Eintrag nur einmal', () => {
    const logs = [day('2026-01-02', {
      pain: [{ category: 'kopf' }, { category: 'kopf' }, { category: null }],
      symptoms: [{ catalogId: 'muedigkeit' }],
      moods: [{ catalogId: 'eigene' }]
    })];
    const list = flattenDayEntries(logs, APP_DATA.SYMPTOM_CATEGORIES, APP_DATA.MOOD_CATEGORIES);
    expect(list.map(e => e.key)).toEqual(['pain:kopf', 'pain:_generic', 'symptom:muedigkeit', 'mood:eigene']);
    expect(list[1].label).toBe('Schmerzen');
    expect(list[3].label).toBe('eigene');
  });

  it('kennt Zyklustag und Tage bis zur nächsten Periode', () => {
    const sorted = periods;
    expect(cyclePositionForDate('2026-01-26', sorted)).toMatchObject({ cycleIndex: 0, cycleDay: 26, daysBefore: 3, cycleLength: 28 });
    expect(cyclePositionForDate('2026-05-30', sorted)).toMatchObject({ cycleIndex: 5, daysBefore: null, cycleLength: null });
    expect(cyclePositionForDate('2025-12-31', sorted)).toBeNull();
  });
});

describe('computeRecurringPatterns', () => {
  // Kopfschmerzen 3 und 2 Tage vor jeder Periode, Unterleib an Tag 1–2
  const logs = [];
  for (let i = 1; i < 5; i++){
    logs.push(day(iso(starts[i], -3), { pain: [{ category: 'kopf' }] }));
    logs.push(day(iso(starts[i], -2), { pain: [{ category: 'kopf' }] }));
  }
  for (let i = 0; i < 4; i++){
    logs.push(day(starts[i], { pain: [{ category: 'unterleib' }] }));
    logs.push(day(iso(starts[i], 1), { pain: [{ category: 'unterleib' }] }));
  }
  const entries = flattenDayEntries(logs, [], []);

  it('erkennt Muster am Periodenbeginn und davor', () => {
    const { patterns, cycleCount } = computeRecurringPatterns(periods, entries);
    expect(cycleCount).toBe(4);
    expect(patterns.map(p => p.key)).toEqual(['pain:unterleib', 'pain:kopf']);
    expect(patterns[0]).toMatchObject({ anchor: 'start', from: 1, to: 2, hits: 4 });
    expect(patterns[1]).toMatchObject({ anchor: 'end', from: 2, to: 3, hits: 4 });
  });

  it('braucht genug Zyklen', () => {
    expect(computeRecurringPatterns(periods, entries.slice(0, 4)).patterns).toHaveLength(0);
  });
});

describe('computePhaseHeatmap', () => {
  it('ordnet Tage den Zyklusabschnitten zu, letzte 3 Tage als "Kurz davor"', () => {
    const logs = [
      day('2026-01-02', { symptoms: [{ catalogId: 'muedigkeit' }] }),
      day('2026-01-27', { symptoms: [{ catalogId: 'muedigkeit' }] }),
      day('2026-02-26', { symptoms: [{ catalogId: 'muedigkeit' }] }),
      day('2026-01-10', { symptoms: [{ catalogId: 'licht' }] })
    ];
    const entries = flattenDayEntries(logs, APP_DATA.SYMPTOM_CATEGORIES, []);
    const { rows } = computePhaseHeatmap(periods, entries);
    expect(rows).toHaveLength(1); // Lichtempfindlichkeit nur 1x -> zu wenig
    expect(rows[0].counts).toEqual([1, 0, 0, 0, 2]);
    expect(rows[0].peak).toBe(4);
  });
});

describe('computeMoodBalance', () => {
  it('mittelt gute minus belastende Stimmung nach Lage im Zyklus', () => {
    const logs = [
      day('2026-01-02', { moods: [{ catalogId: 'reizbar' }] }),
      day('2026-01-14', { moods: [{ catalogId: 'energie' }, { catalogId: 'ausgeglichen' }] }),
      day('2026-01-15', { moods: [{ catalogId: 'energie' }, { catalogId: 'traurig' }] }),
      day('2026-01-20', { moods: [{ catalogId: 'eigene' }] })
    ];
    const res = computeMoodBalance(periods, logs, APP_DATA.MOOD_CATEGORIES, 4);
    expect(res.dayCount).toBe(3);
    expect(res.values[0]).toBe(-1);
    expect(res.values[1]).toBe(1);   // Tag 14: nur gute Stimmung
    expect(res.values[2]).toBe(0);   // Tag 15: eine gute, eine belastende
    expect(res.values[3]).toBeNull();
    expect(res.best).toBe(1);
    expect(res.worst).toBe(0); // einziger negativer Abschnitt
  });
});

describe('computeCorrelations', () => {
  it('findet Paare am selben Tag und am Folgetag', () => {
    const logs = [];
    for (let i = 0; i < 4; i++){
      const d = iso('2026-01-05', i * 7);
      logs.push(day(d, { pain: [{ category: 'kopf' }], symptoms: [{ catalogId: 'licht' }, { catalogId: 'schlaflosigkeit' }] }));
      logs.push(day(iso(d, 1), { moods: [{ catalogId: 'reizbar' }] }));
    }
    logs.push(day('2026-03-20', { symptoms: [{ catalogId: 'uebelkeit' }] }));
    const entries = flattenDayEntries(logs, APP_DATA.SYMPTOM_CATEGORIES, APP_DATA.MOOD_CATEGORIES);
    const res = computeCorrelations(entries, 10);
    expect(res.some(r => r.type === 'sameDay' && [r.a, r.b].includes('Kopfschmerzen') && [r.a, r.b].includes('Lichtempfindlichkeit'))).toBe(true);
    expect(res.some(r => r.type === 'nextDay' && r.b === 'Reizbar')).toBe(true);
    expect(res.some(r => r.a === 'Übelkeit' || r.b === 'Übelkeit')).toBe(false);
  });
});
