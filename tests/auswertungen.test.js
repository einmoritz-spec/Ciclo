import { describe, it, expect } from 'vitest';
import {
  addDays, parseISODate, formatISODate,
  quantile, computeCycleRows, computeCycleStats, detectOutlierMask, detectCycleOutliers, computePredictionAccuracy, flattenDayEntries,
  cyclePositionForDate, computeRecurringPatterns, computeCorrelations,
  computeTypicalCycle, computePainPerCycle, computeDayparts, computeMoodSections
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

describe('detectCycleOutliers', () => {
  // Sehr regelmäßige Zyklen: der reine Streuungstest würde hier schon 28 und 40 aussortieren.
  const regular = [31, 31, 32, 31, 32, 31, 32];

  it('zählt alle Zyklen von 20 bis 45 Tagen mit', () => {
    [20, 28, 40, 45].forEach(n => {
      expect(detectOutlierMask([...regular, n], 90).at(-1)).toBe(true);
      expect(detectCycleOutliers([...regular, n])).toEqual([...regular, n].map(() => false));
    });
  });

  it('sortiert außerhalb davon weiterhin auffällige Werte aus', () => {
    [10, 19, 46, 62, 190].forEach(n => {
      expect(detectCycleOutliers([...regular, n]).at(-1)).toBe(true);
    });
  });

  it('wirkt in Zyklusliste und Durchschnitt', () => {
    let start = '2026-01-01';
    const ps = [period(start, iso(start, 4))];
    [...regular, 28, 40].forEach(n => { start = iso(start, n); ps.push(period(start, iso(start, 4))); });
    const today = parseISODate(iso(start, 2));
    expect(computeCycleRows(ps, today).some(r => r.isOutlier)).toBe(false);
    expect(computeCycleStats(ps, today).excludedCycleCount).toBe(0);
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

describe('computeTypicalCycle', () => {
  it('legt vorne ab Periodenbeginn und hinten ab der nächsten Periode an', () => {
    const logs = [];
    for (let i = 0; i < 5; i++){
      logs.push(day(starts[i], { pain: [{ category: 'unterleib' }] }));
      logs.push(day(iso(starts[i + 1], -2), { pain: [{ category: 'kopf' }] }));
    }
    logs.push(day('2026-05-25', { pain: [{ category: 'magen' }] })); // laufender Zyklus zählt nicht
    const res = computeTypicalCycle(periods, flattenDayEntries(logs, [], []), 29);
    expect(res.cycleCount).toBe(5);
    expect(res.items.map(i => i.key).sort()).toEqual(['pain:kopf', 'pain:unterleib']);
    const kopf = res.items.find(i => i.key === 'pain:kopf');
    expect(kopf.columns[27]).toBe(5); // trotz 28 bis 30 Tagen immer "2 Tage davor"
    expect(kopf).toMatchObject({ hits: 5, anchor: 'end', from: 2, to: 2 });
    expect(res.items.find(i => i.key === 'pain:unterleib').columns[0]).toBe(5);
  });

  it('bleibt auch bei kurzen und langen Zyklen innerhalb der Spalten', () => {
    const logs = Array.from({ length: 150 }, (_, i) => day(iso(starts[0], i), { symptoms: [{ catalogId: 'x' }] }));
    [20, 45].forEach(length => {
      const { items } = computeTypicalCycle(periods, flattenDayEntries(logs, [], []), length);
      expect(items[0].columns).toHaveLength(length);
      expect(items[0].hits).toBe(5);
    });
  });

  it('lässt Erfassungslücken weg', () => {
    const ps = [...periods.slice(0, 5), period('2026-10-01', '2026-10-05')];
    const entries = flattenDayEntries([day('2026-07-15', { symptoms: [{ catalogId: 'x' }] })], [], []);
    expect(computeTypicalCycle(ps, entries, 28)).toMatchObject({ cycleCount: 0, items: [] });
  });
});

describe('computePainPerCycle', () => {
  const painDays = (start, n, intensity) => Array.from({ length: n }, (_, i) => day(iso(start, i), { pain: [{ category: 'kopf', intensity }] }));

  it('zählt Tage und stärksten Schmerz ab dem ersten Zyklus mit Schmerzen', () => {
    const logs = [...painDays(starts[2], 2, 4), ...painDays(starts[4], 3, null), ...painDays(starts[5], 1, 7)];
    const { cycles, trend } = computePainPerCycle(periods, logs);
    expect(cycles.map(c => c.days)).toEqual([2, 0, 3, 1]);
    expect(cycles.map(c => c.max)).toEqual([4, null, null, 7]);
    expect(cycles[3].current).toBe(true);
    expect(trend).toBeNull();
  });

  it('erkennt den Trend erst ab sechs abgeschlossenen Zyklen', () => {
    const more = [...periods, period('2026-06-21', '2026-06-25')];
    const logs = counts => counts.flatMap((n, i) => painDays(more[i].start, n, 5));
    expect(computePainPerCycle(more, logs([1, 1, 1, 3, 3, 3])).trend).toBe('more');
    expect(computePainPerCycle(more, logs([4, 4, 4, 2, 2, 2])).trend).toBe('less');
    expect(computePainPerCycle(more, logs([2, 3, 2, 2, 3, 3])).trend).toBe('same');
  });

  it('ist leer ohne Schmerzen', () => {
    expect(computePainPerCycle(periods, [])).toEqual({ cycles: [], trend: null });
  });
});

describe('computeDayparts', () => {
  it('nimmt die gewählte Tageszeit vor der Uhrzeit und lässt Stimmungen weg', () => {
    const at = h => new Date(2026, 0, 2, h, 15).toISOString();
    const rows = computeDayparts([day('2026-01-02', {
      pain: [{ category: 'kopf', timeOfDay: 'evening', loggedAt: at(8) }, { category: 'kopf', timeOfDay: null, loggedAt: at(23) }],
      symptoms: [{ catalogId: 'muedigkeit', loggedAt: at(12) }, { catalogId: 'muedigkeit', loggedAt: null }],
      moods: [{ catalogId: 'energie', loggedAt: at(9) }]
    })], APP_DATA.SYMPTOM_CATEGORIES);
    expect(rows.map(r => [r.label, r.counts])).toEqual([['Kopfschmerzen', [0, 0, 1, 1]], ['Müdigkeit', [0, 1, 0, 0]]]);
  });
});

describe('computeMoodSections', () => {
  it('zählt Tage je Abschnitt', () => {
    const logs = [
      day('2026-01-02', { moods: [{ catalogId: 'traurig' }] }),
      day('2026-01-15', { moods: [{ catalogId: 'energie' }, { catalogId: 'ausgeglichen' }] }),
      day('2026-01-20', { moods: [{ catalogId: 'energie' }, { catalogId: 'reizbar' }] }),
      day('2026-01-26', { moods: [{ catalogId: 'reizbar' }] }),
      day('2026-01-16', { moods: [{ catalogId: 'eigene' }] })
    ];
    const res = computeMoodSections(periods, logs, APP_DATA.MOOD_CATEGORIES);
    expect(res.dayCount).toBe(4);
    expect(res.sections).toEqual([{ good: 0, bad: 1 }, { good: 0, bad: 0 }, { good: 1, bad: 0 }, { good: 1, bad: 1 }, { good: 0, bad: 1 }]);
    expect(res.best).toBe(2);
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
