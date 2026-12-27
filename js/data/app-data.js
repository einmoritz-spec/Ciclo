/**
 * app-data.js
 * -----------------------------------------------------------------------
 * Zentrale Datenschicht: Konstanten, Defaults, Storage-Key-Namen.
 * Enthält KEINE Logik und KEINEN State — nur statische Werte.
 * Wird als erstes Skript geladen (vor 01-storage.js).
 * -----------------------------------------------------------------------
 */

export const APP_DATA = {
  APP_NAME: 'Ciclo',
  APP_VERSION: '0.2.0',

  // Zentrale Storage-Keys (Single Source of Truth für 01-storage.js). Bleiben
  // bewusst beim alten "tracker_"-Präfix aus der Zeit vor der Umbenennung zu
  // "Ciclo" — ein Umbenennen der Keys würde bei bereits installierten
  // Nutzer:innen beim nächsten Laden alle lokal gespeicherten Perioden/
  // Einstellungen verlieren (localStorage kennt die alten Keys nicht mehr).
  STORAGE_KEYS: {
    PERIODS: 'tracker_periods_v1',
    THEME: 'tracker_theme_v1',
    SETTINGS: 'tracker_settings_v1',
    // Alter Key, wird nur noch einmalig gelesen, um bestehende Installationen
    // nach tracker_day_logs_v1 zu migrieren (siehe loadDayLogs() in 01-storage.js).
    PAIN_DAYS: 'tracker_pain_days_v1',
    // Ein Eintrag pro Tag mit Schmerz-Log(s), Symptomen und Stimmungen — ersetzt
    // das alte, reine Schmerztage-Format (siehe loadDayLogs()/saveDayLogs()).
    DAY_LOGS: 'tracker_day_logs_v1',
    // Nutzerdefinierte, zusätzliche Symptom-/Stimmungs-Chips (siehe
    // addCustomSymptom()/addCustomMood() in 01-storage.js).
    CUSTOM_ITEMS: 'tracker_custom_items_v1',
    // Einmaliger Marker: gesetzt direkt vor einem Hard-Update (runHardUpdate(),
    // 11-update.js), gelesen+gelöscht beim nächsten Laden (consumeHardUpdatePending()
    // in 01-storage.js) — Basis für den "Aktualisiert"-Hinweis-Banner danach.
    HARD_UPDATE_PENDING: 'tracker_hard_update_pending_v1'
  },

  // Zyklus-Defaults für die spätere Vorhersage-Engine (03-utils.js)
  CYCLE_DEFAULTS: {
    AVERAGE_CYCLE_LENGTH: 28,   // Tage zwischen zwei Periodenstarts
    AVERAGE_PERIOD_LENGTH: 5,   // Tage Regelblutung
    LUTEAL_PHASE_LENGTH: 14,    // Tage zwischen Eisprung und nächster Periode
    PREDICTION_HORIZON_MONTHS: 3, // So weit im Voraus werden Perioden vorhergesagt
    MAX_SELECTION_RANGE_DAYS: 12 // Max. Abstand für Drag/Klick-Bereichsauswahl
  },

  // Wochentags-Labels, Montag-first (wie im Kalenderraster verwendet)
  WEEKDAYS_DE: ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'],

  // Inline-SVGs für die Bottom-Nav (stroke="currentColor" -> folgt automatisch der
  // Textfarbe/den Theme-Variablen, kein externer Icon-Font/CDN nötig -> offlinefest).
  ICONS: {
    NAV_TODAY: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"></path></svg>',
    NAV_CALENDAR: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="2"></rect><line x1="3" y1="10" x2="21" y2="10"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="16" y1="2" x2="16" y2="6"></line></svg>',
    NAV_CHART: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 17 8 10 12 14 16 6 21 11"></polyline><line x1="3" y1="21" x2="21" y2="21"></line></svg>',
    NAV_STATS: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"></circle><path d="M12 3 v9 h9"></path></svg>',
    IMPORT: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"></path><path d="M7 10l5 5 5-5"></path><path d="M4 21h16"></path></svg>',
    SETTINGS: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="2"></circle><circle cx="12" cy="12" r="2"></circle><circle cx="12" cy="19" r="2"></circle></svg>',
    SEARCH: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="6.5"></circle><line x1="16" y1="16" x2="20.5" y2="20.5"></line></svg>',
    CHECK: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 12.5 9.5 18 20 6"></polyline></svg>'
  },

  // Vorausgewähltes Farbthema für Erstinstallationen (siehe State.settings in
  // 02-state-theme.js) — Reihenfolge von THEME_PRESETS unten entspricht der
  // Anzeige-Reihenfolge in den Einstellungen (Sand, Wald, Ton, Stein) und soll
  // NICHT verändert werden, nur weil sich der Default ändert.
  DEFAULT_THEME_PRESET_ID: 'wald',

  // Neue Ansichten, die man in den Einstellungen einzeln einschalten kann
  // (alle standardmäßig aus, "aus" = die App verhält sich wie bisher). "id" ist
  // zugleich der Schlüssel in State.settings; abfragen immer über isNewViewOn()
  // (02-state-theme.js). "ready" auf true setzen, sobald die Ansicht wirklich
  // eingebaut ist — erst dann erscheint der Schalter in den Einstellungen.
  NEW_VIEWS: [
    {
      id: 'newHome',
      label: 'Startseite „Heute“',
      hint: 'Nächste Periode und was bei dir gerade typisch ist',
      ready: true
    },
    {
      id: 'newEntry',
      label: 'Neues Eintragen',
      hint: 'Beschwerden und Stimmung mit einem Tipp auswählen',
      ready: false
    },
    {
      id: 'newCalendar',
      label: 'Neuer Kalender',
      hint: 'Ein Tipp zeigt den Tag, geändert wird über Knöpfe',
      ready: false
    }
  ],

  // Feingranulare Schmerz-Kategorien für den "Detailliert"-Modus (Einstellungen
  // -> Detailgrad, siehe State.settings.detailLevel). Im "Schnell"-Modus wird
  // ein Schmerztag weiterhin nur pauschal markiert (leeres categories-Array im
  // Storage-Eintrag, siehe addPainEntry()/togglePainDayQuick() in 01-storage.js).
  PAIN_CATEGORIES: [
    { id: 'unterleib', label: 'Unterleib' },
    { id: 'kopf', label: 'Kopfschmerzen' },
    { id: 'magen', label: 'Magenschmerzen' },
    { id: 'muskeln', label: 'Muskelschmerzen' },
    { id: 'ruecken', label: 'Rückenschmerzen' },
    { id: 'sonstige', label: 'Sonstige' }
  ],

  // Tageszeit-Auswahl für einen einzelnen Schmerz-Eintrag (Detailgrad
  // "Detailliert", siehe openDayDetailSheet() in 04-calendar.js). Ein Tag kann
  // mehrere Schmerz-Einträge mit je eigener Kategorie/Intensität/Tageszeit
  // haben (State.dayLogs, 02-state-theme.js).
  PAIN_TIME_OF_DAY: [
    { id: 'morning', label: 'Morgens' },
    { id: 'midday', label: 'Mittags' },
    { id: 'evening', label: 'Abends' },
    { id: 'night', label: 'Nachts' }
  ],

  // Körperliche Begleitsymptome (Detailgrad "Detailliert"), Mehrfachauswahl pro
  // Tag. Getrennt von PAIN_CATEGORIES, da Schmerzen zusätzlich Intensität +
  // Tageszeit tragen, Symptome hier bewusst nur an/aus sind. Nutzer:innen können
  // eigene Symptome ergänzen (State.customItems.symptoms, siehe
  // addCustomSymptom() in 01-storage.js) — diese Liste ist nur der feste Anfang.
  SYMPTOM_CATEGORIES: [
    { id: 'geruch', label: 'Geruchsempfindlichkeit' },
    { id: 'licht', label: 'Lichtempfindlichkeit' },
    { id: 'uebelkeit', label: 'Übelkeit' },
    { id: 'muedigkeit', label: 'Müdigkeit' },
    { id: 'blaehungen', label: 'Blähungen' },
    { id: 'heisshunger', label: 'Heißhunger' },
    { id: 'schlaflosigkeit', label: 'Schlaflosigkeit' }
  ],

  // Stimmungs-Tags, ebenfalls Mehrfachauswahl pro Tag, ebenfalls um eigene
  // Einträge ergänzbar (State.customItems.moods).
  MOOD_CATEGORIES: [
    { id: 'reizbar', label: 'Reizbar', valence: -1 },
    { id: 'gestresst', label: 'Gestresst', valence: -1 },
    { id: 'traurig', label: 'Traurig', valence: -1 },
    { id: 'aengstlich', label: 'Ängstlich', valence: -1 },
    { id: 'energie', label: 'Energiegeladen', valence: 1 },
    { id: 'ausgeglichen', label: 'Ausgeglichen', valence: 1 }
  ],

  // Vollständige Farbthemen für die "Farbthema"-Auswahl in 09-settings.js
  // (ersetzt die frühere einzelne Akzentfarben-Auswahl). Jedes Thema liefert
  // ZWEI komplette Variablensätze — "light" und "dark" — damit der bestehende
  // Hell/Dunkel/System-Umschalter (applyColorScheme(), 02-state-theme.js)
  // unabhängig vom gewählten Thema weiter funktioniert; reapplyThemePresetVars()
  // wählt je nach aufgelöstem Farbschema den passenden Satz. "swatch" sind die
  // drei Vorschau-Streifen in der Themen-Zeile (Akzent/Hintergrund/Header-Ton),
  // an die "Sand/Wald/Ton/Stein"-Vorlage angelehnt. --color-pain ist bewusst je
  // Thema aus einer eigenen Berry-/Wein-Nuance abgeleitet (nicht überall derselbe
  // Lila-Ton) und gegen --color-accent/--color-period-* jedes Themas abgesetzt,
  // damit Schmerztage im Kalender klar erkennbar UND spürbar zum Thema passend
  // wirken statt einfach nur "mitgefärbt" zu sein.
  // Kuratierte Palette erdig-pastelliger Farben für "Eigene Farbe" (5. Option
  // neben den vier festen Farbthemen, siehe customPaletteHTML() in 09-
  // settings.js). Jede Farbe hier ist bewusst gedeckt/pastellig genug, dass
  // generateEarthyTheme() (03-utils.js) daraus ein stimmiges Hell/Dunkel-
  // Variablenpaar ableiten kann, ohne dass Nutzer:innen selbst auf Sättigung/
  // Kontrast achten müssen.
  EARTHY_PALETTE: [
    '#D8C3A5', '#D98E73', '#A8B79B', '#C97C5D', '#D9A8A0', '#8A9A5B',
    '#A6A57A', '#DCB876', '#B8A798', '#C9BBAE', '#BE6A4D', '#E3B8B0',
    '#E3CFA0', '#B0AFA3', '#7E9575', '#E6B98C', '#B79AA0', '#BFAF7D',
    '#A97155', '#A9C1B0', '#9DB0B8', '#B9805F', '#A98A93', '#D9A855'
  ],

  THEME_PRESETS: [
    {
      id: 'sand',
      name: 'Sand',
      swatch: ['#CC8B49', '#F3ECDF', '#5C4530'],
      light: {
        '--color-header-bg': '#332A1D',
        '--color-header-text': '#FFFFFF',
        '--color-brand': '#E3C08B',
        '--color-bg': '#F3EEE2',
        '--color-surface': '#FFFFFF',
        '--color-accent': '#CC8B49',
        '--color-text-heading': '#332A1D',
        '--color-text-day': '#5C4E3D',
        '--color-text-muted': '#736855',
        '--color-period-bg': '#E8C9AE',
        '--color-period-text': '#7A4A28',
        '--color-predicted-rgb': '196, 108, 58',
        '--color-pain': '#A6415A',
        '--color-selecting-outline': '#CC8B49',
        '--color-nav-inactive': '#B4A791'
      },
      dark: {
        '--color-header-bg': '#241D14',
        '--color-header-text': '#FFFFFF',
        '--color-brand': '#E3C08B',
        '--color-bg': '#1A150F',
        '--color-surface': '#2B241A',
        '--color-accent': '#CC8B49',
        '--color-text-heading': '#F3ECE0',
        '--color-text-day': '#D8CBB8',
        '--color-text-muted': '#A79A85',
        '--color-period-bg': '#4A3624',
        '--color-period-text': '#E8C9AE',
        '--color-predicted-rgb': '196, 108, 58',
        '--color-pain': '#E08CA0',
        '--color-selecting-outline': '#CC8B49',
        '--color-nav-inactive': '#6E6353'
      }
    },
    {
      id: 'wald',
      name: 'Wald',
      swatch: ['#6E8F52', '#EEF0E1', '#232A1B'],
      light: {
        '--color-header-bg': '#23281B',
        '--color-header-text': '#FFFFFF',
        '--color-brand': '#A8C08A',
        '--color-bg': '#EDEFE1',
        '--color-surface': '#FFFFFF',
        '--color-accent': '#5C7A3E',
        '--color-text-heading': '#262C1C',
        '--color-text-day': '#3E4832',
        '--color-text-muted': '#666B58',
        '--color-period-bg': '#DFC9A6',
        '--color-period-text': '#6E4A26',
        '--color-predicted-rgb': '166, 84, 58',
        '--color-pain': '#8C4F73',
        '--color-selecting-outline': '#5C7A3E',
        '--color-nav-inactive': '#A3AC95'
      },
      dark: {
        '--color-header-bg': '#181D12',
        '--color-header-text': '#FFFFFF',
        '--color-brand': '#A8C08A',
        '--color-bg': '#14170F',
        '--color-surface': '#1E2417',
        '--color-accent': '#7C9E5C',
        '--color-text-heading': '#EDEFE1',
        '--color-text-day': '#C7CDBA',
        '--color-text-muted': '#8F977E',
        '--color-period-bg': '#3F311E',
        '--color-period-text': '#E3C9A0',
        '--color-predicted-rgb': '166, 84, 58',
        '--color-pain': '#C98FB0',
        '--color-selecting-outline': '#7C9E5C',
        '--color-nav-inactive': '#5D6650'
      }
    },
    {
      id: 'ton',
      name: 'Ton',
      swatch: ['#B4603F', '#F3EAE1', '#5B2A22'],
      light: {
        '--color-header-bg': '#3A1F19',
        '--color-header-text': '#FFFFFF',
        '--color-brand': '#E3A98C',
        '--color-bg': '#F3EAE1',
        '--color-surface': '#FFFFFF',
        '--color-accent': '#B4603F',
        '--color-text-heading': '#3A1F19',
        '--color-text-day': '#5C4038',
        '--color-text-muted': '#796359',
        '--color-period-bg': '#EAC2AE',
        '--color-period-text': '#7A3320',
        '--color-predicted-rgb': '180, 96, 63',
        '--color-pain': '#5B4B8A',
        '--color-selecting-outline': '#B4603F',
        '--color-nav-inactive': '#C2A99C'
      },
      dark: {
        '--color-header-bg': '#241310',
        '--color-header-text': '#FFFFFF',
        '--color-brand': '#E3A98C',
        '--color-bg': '#1B1210',
        '--color-surface': '#2A1A16',
        '--color-accent': '#C77A54',
        '--color-text-heading': '#F3E2D8',
        '--color-text-day': '#D9C2B7',
        '--color-text-muted': '#A68F84',
        '--color-period-bg': '#4A2A1F',
        '--color-period-text': '#EAC2AE',
        '--color-predicted-rgb': '180, 96, 63',
        '--color-pain': '#A99BDB',
        '--color-selecting-outline': '#C77A54',
        '--color-nav-inactive': '#6B564C'
      }
    },
    {
      id: 'stein',
      name: 'Stein',
      swatch: ['#A69880', '#EDEBE4', '#3A3A3A'],
      light: {
        '--color-header-bg': '#2E2C28',
        '--color-header-text': '#FFFFFF',
        '--color-brand': '#C9BFA9',
        '--color-bg': '#EDEBE4',
        '--color-surface': '#FFFFFF',
        '--color-accent': '#8C7F63',
        '--color-text-heading': '#2E2C28',
        '--color-text-day': '#4E4A42',
        '--color-text-muted': '#6E685A',
        '--color-period-bg': '#DCC9BE',
        '--color-period-text': '#6B4A3E',
        '--color-predicted-rgb': '150, 90, 70',
        '--color-pain': '#7A4B63',
        '--color-selecting-outline': '#8C7F63',
        '--color-nav-inactive': '#B3ABA0'
      },
      dark: {
        '--color-header-bg': '#1E1D1A',
        '--color-header-text': '#FFFFFF',
        '--color-brand': '#C9BFA9',
        '--color-bg': '#171614',
        '--color-surface': '#242320',
        '--color-accent': '#A79A7D',
        '--color-text-heading': '#EDEBE4',
        '--color-text-day': '#CBC6BB',
        '--color-text-muted': '#938C7F',
        '--color-period-bg': '#3E322C',
        '--color-period-text': '#DCC9BE',
        '--color-predicted-rgb': '150, 90, 70',
        '--color-pain': '#C79BB0',
        '--color-selecting-outline': '#A79A7D',
        '--color-nav-inactive': '#5C574E'
      }
    }
  ],

  // Zentrale, nach Themenbereich GRUPPIERTE Liste aller Stats-/Chart-Elemente,
  // die per langem Druck ausgeblendet werden können (siehe hideItem()/
  // showItem() in 02-state-theme.js). Jede id taucht als data-vis-id im
  // jeweiligen Karten-Markup auf (08-stats-progress.js, 07-chart.js) UND als
  // Zeile unter ihrer Gruppen-Überschrift in "Sichtbare Bereiche" (09-
  // settings.js) — eine Quelle für beide Stellen, damit nichts auseinander-
  // läuft. Gruppierung rein für die Anzeige in den Einstellungen (sonst wäre
  // die Liste dort unübersichtlich lang); isItemHidden()/hideItem()/showItem()
  // arbeiten weiterhin nur mit der flachen id, unabhängig von der Gruppe.
  VISIBILITY_GROUPS: [
    {
      id: 'cycle',
      label: 'Zyklus',
      items: [
        { id: 'stat-avgCycle', label: 'Ø Zykluslänge (Stats)' },
        { id: 'stat-avgPeriod', label: 'Ø Periodendauer (Stats)' },
        { id: 'stat-regularity', label: 'Regelmäßigkeit (Stats)' },
        { id: 'stat-lastPeriod', label: 'Letzte Periode (Stats)' },
        { id: 'stat-nextPeriod', label: 'Nächste Periode (Stats)' },
        { id: 'stat-fertileWindow', label: 'Fruchtbares Fenster (Stats)' },
        { id: 'stat-ovulation', label: 'Geschätzter Eisprung (Stats)' }
      ]
    },
    {
      id: 'symptoms',
      label: 'Beschwerden',
      items: [
        { id: 'stat-painTotal', label: 'Schmerz-Einträge insgesamt (Stats)' },
        { id: 'stat-painIntensity', label: 'Ø Schmerzintensität (Stats)' },
        { id: 'stat-topSymptoms', label: 'Häufigste Symptome (Stats)' },
        { id: 'stat-topMoods', label: 'Häufigste Stimmungen (Stats)' },
        { id: 'stat-patternInsight', label: 'Erkannte Muster (Stats)' }
      ]
    },
    {
      id: 'chartCycle',
      label: 'Statistik · Zyklus',
      items: [
        { id: 'chart-periodCycle', label: 'Periode & Zyklus' },
        { id: 'chart-cycleCompare', label: 'Zyklen im Vergleich' },
        { id: 'chart-predictionAccuracy', label: 'Vorhersage-Treffer' }
      ]
    },
    {
      id: 'chartComplaints',
      label: 'Statistik · Beschwerden',
      items: [
        { id: 'chart-patterns', label: 'Wiederkehrende Beschwerden' },
        { id: 'chart-phaseHeatmap', label: 'Beschwerden nach Zyklusabschnitt' },
        { id: 'chart-correlations', label: 'Zusammenhänge' },
        { id: 'chart-hourlyTotals', label: 'Tagesverlauf' },
        { id: 'chart-timeOfDayHeatmap', label: 'Was tritt wann auf?' },
        { id: 'chart-painPhase', label: 'Schmerzen nach Zyklusphase' },
        { id: 'chart-painTimeOfDay', label: 'Schmerzen nach Tageszeit' },
        { id: 'chart-symptomsByPhase', label: 'Symptome nach Zyklusphase' }
      ]
    },
    {
      id: 'chartMood',
      label: 'Statistik · Stimmung',
      items: [
        { id: 'chart-moodBalance', label: 'Stimmungsbilanz' },
        { id: 'chart-moodsByPhase', label: 'Stimmung nach Zyklusphase' }
      ]
    }
  ]
};
