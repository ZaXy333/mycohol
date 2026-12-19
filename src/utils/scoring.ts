/**
 * Mycohol – logika przeliczania ocen.
 *
 * Tryby:
 *  - simple  : skala 0–10, ważona (smak 70%, moc 12,5%, zapach 12,5%, design 5%)
 *  - overall : jedna ocena ogólna 0–10
 *  - pro     : skala 0–100 dopasowana do kategorii trunku
 *              (whisky, piwo BJCP, wino WSET + uniwersalny fallback dla innych kategorii)
 */

/* -------------------------------------------------------------------------- */
/* Typy wspólne                                                               */
/* -------------------------------------------------------------------------- */

export type Tier = 1 | 2 | 3 | 4 | 5 | 6;

export interface TierInfo {
  tier: Tier;
  label: string;
  range: string;
}

export const TIER_INFO: Readonly<Record<Tier, TierInfo>> = {
  6: { tier: 6, label: 'Legendarny', range: '9,5–10,0' },
  5: { tier: 5, label: 'Wybitny', range: '8,0–9,49' },
  4: { tier: 4, label: 'Bardzo dobry', range: '7,0–7,99' },
  3: { tier: 3, label: 'Poprawny', range: '5,0–6,99' },
  2: { tier: 2, label: 'Słaby', range: '3,0–4,99' },
  1: { tier: 1, label: 'Niepijalny', range: '< 3,0' },
};

export const getTierLabel = (tier: Tier): string => TIER_INFO[tier].label;

export const getTierInfo = (tier: Tier): TierInfo => TIER_INFO[tier];

export type SimpleField = 'taste' | 'power' | 'smell' | 'design';

/** Wagi z arkusza Excel `Full`. Suma = 1. */
export const SIMPLE_WEIGHTS: Readonly<Record<SimpleField, number>> = {
  taste: 0.7,
  power: 0.125,
  smell: 0.125,
  design: 0.05,
};

const SIMPLE_FIELDS: readonly SimpleField[] = ['taste', 'power', 'smell', 'design'];

/* -------------------------------------------------------------------------- */
/* Helpery                                                                    */
/* -------------------------------------------------------------------------- */

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/** Zaokrągla do `digits` miejsc po przecinku (odporne na błędy float). */
export const round = (value: number, digits = 2): number => {
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON) * factor) / factor;
};

/** Zwraca liczbę ograniczoną do zakresu albo `null`, jeśli wartość jest pusta / niepoprawna. */
const toBounded = (
  value: number | null | undefined,
  min: number,
  max: number,
): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? clamp(value, min, max) : null;

/** Tier 1–6 wg progów: <3→1, <5→2, <7→3, <8→4, <9.5→5, reszta→6. */
export const getTier = (points10: number): Tier => {
  if (points10 < 3) return 1;
  if (points10 < 5) return 2;
  if (points10 < 7) return 3;
  if (points10 < 8) return 4;
  if (points10 < 9.5) return 5;
  return 6;
};

/** round((points10² / cena) * 9, 2) – tylko dla ceny > 0. */
export const calculateValueForMoney = (
  points10: number,
  price?: number | null,
): number | null => {
  if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) return null;
  return round(((points10 * points10) / price) * 9, 2);
};

/* -------------------------------------------------------------------------- */
/* Tryb Prosty (0–10)                                                         */
/* -------------------------------------------------------------------------- */

export interface SimpleRatingInput {
  /** Wymagane. */
  taste: number;
  power?: number | null;
  smell?: number | null;
  design?: number | null;
}

export interface SimpleScoreResult {
  mode: 'simple' | 'overall';
  /** 0–10, zaokrąglone do 2 miejsc. */
  points10: number;
  /** points10 * 10 → skala 0–100. */
  normalizedScore: number;
  tier: Tier;
  valueForMoney: number | null;
  /** Wagi faktycznie użyte po proporcjonalnym przeliczeniu (null dla trybu `overall`). */
  weightsUsed: Partial<Record<SimpleField, number>> | null;
}

const buildPointsResult = (
  mode: SimpleScoreResult['mode'],
  rawPoints10: number,
  price: number | null | undefined,
  weightsUsed: SimpleScoreResult['weightsUsed'],
): SimpleScoreResult => {
  const points10 = round(clamp(rawPoints10, 0, 10), 2);
  return {
    mode,
    points10,
    normalizedScore: round(points10 * 10, 1),
    tier: getTier(points10),
    valueForMoney: calculateValueForMoney(points10, price),
    weightsUsed,
  };
};

/**
 * Ocena ważona. Pominięte pola (null / undefined / NaN) są wyłączane,
 * a wagi pozostałych przeliczane proporcjonalnie (suma wag = 1).
 *
 * @throws RangeError gdy brak poprawnej wartości `taste`.
 */
export const calculateSimpleScore = (
  input: SimpleRatingInput,
  price?: number | null,
): SimpleScoreResult => {
  if (toBounded(input.taste, 0, 10) === null) {
    throw new RangeError('Pole "taste" jest wymagane i musi być liczbą 0–10.');
  }

  const filled: Array<{ field: SimpleField; value: number }> = [];
  for (const field of SIMPLE_FIELDS) {
    const value = toBounded(input[field], 0, 10);
    if (value !== null) filled.push({ field, value });
  }

  const totalWeight = filled.reduce((sum, { field }) => sum + SIMPLE_WEIGHTS[field], 0);
  const weighted = filled.reduce(
    (sum, { field, value }) => sum + SIMPLE_WEIGHTS[field] * value,
    0,
  );

  const weightsUsed: Partial<Record<SimpleField, number>> = {};
  for (const { field } of filled) {
    weightsUsed[field] = SIMPLE_WEIGHTS[field] / totalWeight;
  }

  return buildPointsResult('simple', weighted / totalWeight, price, weightsUsed);
};

/** Tryb „tylko ocena ogólna” (0–10). */
export const calculateOverallScore = (
  overall: number,
  price?: number | null,
): SimpleScoreResult => {
  const value = toBounded(overall, 0, 10);
  if (value === null) {
    throw new RangeError('Ocena ogólna musi być liczbą 0–10.');
  }
  return buildPointsResult('overall', value, price, null);
};

/* -------------------------------------------------------------------------- */
/* Tryb Pro (0–100) – konfiguracja kategorii                                  */
/* -------------------------------------------------------------------------- */

export type ProCategoryKey = 'whisky' | 'beer' | 'wine' | 'generic';

export interface ProCriterion {
  key: string;
  label: string;
  hint?: string;
  max: number;
  step: number;
}

export interface ProCategoryConfig {
  key: ProCategoryKey;
  label: string;
  title: string;
  lead: string;
  criteria: readonly ProCriterion[];
  bottleDesignLabel: string;
  hasWhiskybase: boolean;
  hasFlavorWheel: boolean;
  /** Lekkie tagi nut smakowych (dla kategorii bez pełnego koła aromatyczno-smakowego). */
  flavorTags: readonly string[];
}

export const PRO_CATEGORY_CONFIGS: Readonly<Record<ProCategoryKey, ProCategoryConfig>> = {
  whisky: {
    key: 'whisky',
    label: 'Whisky',
    title: 'Ocena whisky 0–100',
    lead: 'Cztery kategorie po 0–25 punktów (suma max 100).',
    criteria: [
      { key: 'nose', label: 'Nos', max: 25, step: 0.5 },
      { key: 'taste', label: 'Smak', max: 25, step: 0.5 },
      { key: 'finish', label: 'Finisz', max: 25, step: 0.5 },
      { key: 'balance', label: 'Balans', max: 25, step: 0.5 },
    ],
    bottleDesignLabel: 'Design butelki',
    hasWhiskybase: true,
    hasFlavorWheel: true,
    flavorTags: [],
  },
  beer: {
    key: 'beer',
    label: 'Piwo',
    title: 'Ocena piwa 0–100 (BJCP)',
    lead: 'Skala inspirowana BJCP: Aromat (24) + Wygląd (6) + Smak (40) + Odczucie (10) + Ogólne (20).',
    criteria: [
      { key: 'aroma', label: 'Aromat', max: 24, step: 0.5 },
      { key: 'appearance', label: 'Wygląd i piana', max: 6, step: 0.5 },
      { key: 'flavor', label: 'Smak', max: 40, step: 0.5 },
      {
        key: 'mouthfeel',
        label: 'Odczucie w ustach',
        hint: 'Pełnia, tekstura i nagazowanie.',
        max: 10,
        step: 0.5,
      },
      { key: 'overall', label: 'Ogólne wrażenie', max: 20, step: 0.5 },
    ],
    bottleDesignLabel: 'Design butelki / puszki',
    hasWhiskybase: false,
    hasFlavorWheel: false,
    flavorTags: [
      'chmiel',
      'cytrusy',
      'goryczka',
      'karmel',
      'banan',
      'goździk',
      'kawa',
      'czekolada',
      'pszenica',
      'kwaśne',
      'owoce tropikalne',
      'sosna',
      'paloność',
    ],
  },
  wine: {
    key: 'wine',
    label: 'Wino',
    title: 'Ocena wina 0–100 (WSET)',
    lead: 'Skala inspirowana WSET: Wygląd (5) + Aromat (25) + Smak/Struktura (45) + Finisz (25).',
    criteria: [
      {
        key: 'appearance',
        label: 'Kolor / Klarowność',
        max: 5,
        step: 0.5,
      },
      {
        key: 'nose',
        label: 'Aromat / Bukiet',
        max: 25,
        step: 0.5,
      },
      {
        key: 'palate',
        label: 'Smak / Struktura',
        hint: 'Balans owocowości, kwasowości i tanin.',
        max: 45,
        step: 0.5,
      },
      {
        key: 'finish',
        label: 'Finisz / Potencjał',
        max: 25,
        step: 0.5,
      },
    ],
    bottleDesignLabel: 'Design butelki / etykiety',
    hasWhiskybase: false,
    hasFlavorWheel: false,
    flavorTags: [
      'wiśnia',
      'malina',
      'czarna porzeczka',
      'jabłko',
      'brzoskwinia',
      'cytryna',
      'dąb',
      'wanilia',
      'miód',
      'przyprawy',
      'minerały',
      'kwiaty',
      'zioła',
    ],
  },
  generic: {
    key: 'generic',
    label: 'Ogólny',
    title: 'Ocena Pro 0–100',
    lead: 'Uniwersalna skala degustacyjna: Aromat (25) + Smak (35) + Finisz (20) + Balans (20).',
    criteria: [
      { key: 'aroma', label: 'Aromat', max: 25, step: 0.5 },
      { key: 'taste', label: 'Smak', max: 35, step: 0.5 },
      { key: 'finish', label: 'Finisz', max: 20, step: 0.5 },
      { key: 'overall', label: 'Balans / Ogólne wrażenie', max: 20, step: 0.5 },
    ],
    bottleDesignLabel: 'Design butelki / opakowania',
    hasWhiskybase: false,
    hasFlavorWheel: false,
    flavorTags: [
      'cytrusy',
      'owoce',
      'wanilia',
      'karmel',
      'miód',
      'przyprawy',
      'zioła',
      'dąb',
      'kwiaty',
      'dym',
    ],
  },
};

export const getProCategoryConfig = (category: ProCategoryKey): ProCategoryConfig =>
  PRO_CATEGORY_CONFIGS[category];

/** Dopasowuje `drink.category` (z fallbackiem na `drink.type`) do profilu Trybu Pro. */
export const resolveProCategory = (
  category?: string | null,
  type?: string | null,
): ProCategoryKey => {
  const candidates = [category, type]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .map((v) => v.trim().toLowerCase());

  for (const val of candidates) {
    if (
      val === 'whisky' ||
      val === 'whiskey' ||
      val.includes('whisky') ||
      val.includes('whiskey') ||
      val.includes('bourbon')
    ) {
      return 'whisky';
    }
    if (
      val === 'beer' ||
      val === 'piwo' ||
      val.includes('piwo') ||
      val.includes('lager') ||
      val.includes('ipa') ||
      val.includes('stout') ||
      val.includes('pils')
    ) {
      return 'beer';
    }
    if (
      val === 'wine' ||
      val === 'wino' ||
      val.includes('wino') ||
      val.includes('prosecco') ||
      val.includes('szampan')
    ) {
      return 'wine';
    }
  }

  return 'generic';
};

/* -------------------------------------------------------------------------- */
/* Typy wejścia Trybu Pro                                                     */
/* -------------------------------------------------------------------------- */

export interface ProWhiskyInput {
  /** Nos 0–25 */
  nose: number;
  /** Smak 0–25 */
  taste: number;
  /** Finisz 0–25 */
  finish: number;
  /** Balans 0–25 */
  balance: number;
  /** Ocena butelki 0–10 (NIE wchodzi do sumy). */
  bottleDesign?: number | null;
  /** Opcjonalna ocena z Whiskybase (0–100). */
  whiskybaseScore?: number | null;
}

export interface ProBeerInput {
  category: 'beer';
  /** Aromat 0–24 */
  aroma: number;
  /** Wygląd i piana 0–6 */
  appearance: number;
  /** Smak 0–40 */
  flavor: number;
  /** Odczucie w ustach / nagazowanie 0–10 */
  mouthfeel: number;
  /** Ogólne wrażenie 0–20 */
  overall: number;
  bottleDesign?: number | null;
}

export interface ProWineInput {
  category: 'wine';
  /** Kolor / klarowność 0–5 */
  appearance: number;
  /** Aromat / bukiet 0–25 */
  nose: number;
  /** Smak / struktura / kwasowość / taniny 0–45 */
  palate: number;
  /** Finisz / potencjał 0–25 */
  finish: number;
  bottleDesign?: number | null;
}

export interface ProCategoryInput {
  category: ProCategoryKey;
  scores: Record<string, number>;
  bottleDesign?: number | null;
  whiskybaseScore?: number | null;
}

export type ProRatingInput =
  | ProCategoryInput
  | ProWhiskyInput
  | ProBeerInput
  | ProWineInput;

/* -------------------------------------------------------------------------- */
/* Interpretacje skali 0–100                                                  */
/* -------------------------------------------------------------------------- */

export type WhiskyInterpretationKey =
  | 'below'
  | 'mix'
  | 'beginner'
  | 'worth'
  | 'verygood'
  | 'great'
  | 'outstanding';

export type ProInterpretationKey = WhiskyInterpretationKey;

export interface WhiskyInterpretation {
  key: WhiskyInterpretationKey;
  label: string;
  description: string;
}

export type ProInterpretation = WhiskyInterpretation;

/** Interpretacja skali 0–100 dla Whisky. */
export const getWhiskyInterpretation = (score: number): WhiskyInterpretation => {
  if (score >= 96) {
    return {
      key: 'outstanding',
      label: 'Wybitne',
      description:
        'Absolutna czołówka. Rzadkie doświadczenie, które zostaje w pamięci na lata.',
    };
  }
  if (score >= 90) {
    return {
      key: 'great',
      label: 'Wspaniałe',
      description: 'Wyjątkowa głębia, elegancja i kompletność.',
    };
  }
  if (score >= 76) {
    return {
      key: 'verygood',
      label: 'Bardzo dobre',
      description:
        'Złożone, zbalansowane i z wyraźnym charakterem. Warto mieć w barku.',
    };
  }
  if (score >= 67) {
    return {
      key: 'worth',
      label: 'Warte poznania',
      description:
        'Solidna whisky z własną osobowością – ciekawa, choć jeszcze nie wybitna.',
    };
  }
  if (score >= 60) {
    return {
      key: 'beginner',
      label: 'Zadowalające dla początkujących',
      description: 'Poprawna i przystępna na start, ale bez większej głębi.',
    };
  }
  if (score >= 51) {
    return {
      key: 'mix',
      label: 'Lepiej z czymś wymieszać',
      description:
        'Wyraźne braki lub brak charakteru – lepiej sprawdzi się w drinku niż solo.',
    };
  }
  return {
    key: 'below',
    label: 'Poniżej skali',
    description:
      'Wynik poniżej skali interpretacji – trunek nie spełnia podstawowych oczekiwań.',
  };
};

/** Interpretacja skali 0–100 dla Piwa (BJCP): <50, 50–59, 60–69, 70–79, 80–89, 90+. */
export const getBeerProInterpretation = (score: number): ProInterpretation => {
  if (score >= 90) {
    return {
      key: 'outstanding',
      label: 'Wybitne',
      description:
        'Światowa klasa stylu – znakomity balans, czystość i zapadający w pamięć charakter.',
    };
  }
  if (score >= 80) {
    return {
      key: 'great',
      label: 'Świetne',
      description:
        'Świetnie uwarzone, wyraziste i pijalne – z przyjemnością sięgniesz po kolejne.',
    };
  }
  if (score >= 70) {
    return {
      key: 'verygood',
      label: 'Bardzo dobre',
      description:
        'Solidne, dobrze zbalansowane piwo z wyraźnym profilem i drobnymi niuansami.',
    };
  }
  if (score >= 60) {
    return {
      key: 'worth',
      label: 'Dobre',
      description:
        'Przyjemne i poprawne technicznie, choć bez efektu zaskoczenia.',
    };
  }
  if (score >= 50) {
    return {
      key: 'mix',
      label: 'Przeciętne',
      description:
        'Zauważalne niedociągnięcia w aromacie, smaku lub balansie.',
    };
  }
  return {
    key: 'below',
    label: 'Słabe',
    description:
      'Poważne wady lub wyraźny brak równowagi – trudne do dopicia.',
  };
};

/** Interpretacja skali 0–100 dla Wina (WSET / 100-pt): <70, 70–79, 80–84, 85–89, 90–94, 95+. */
export const getWineProInterpretation = (score: number): ProInterpretation => {
  if (score >= 95) {
    return {
      key: 'outstanding',
      label: 'Klasyk',
      description:
        'Ikoniczne wino o niezwykłej głębi, harmonii i długim potencjale dojrzewania.',
    };
  }
  if (score >= 90) {
    return {
      key: 'great',
      label: 'Wybitne',
      description:
        'Złożony bukiet, świetna struktura i długi, elegancki finisz.',
    };
  }
  if (score >= 85) {
    return {
      key: 'verygood',
      label: 'Bardzo dobre',
      description:
        'Wyraziste, zbalansowane wino z charakterem – zdecydowanie warte powrotu.',
    };
  }
  if (score >= 80) {
    return {
      key: 'worth',
      label: 'Dobre',
      description:
        'Czyste, przyjemne i dobrze pijalne wino na co dzień lub do posiłku.',
    };
  }
  if (score >= 70) {
    return {
      key: 'mix',
      label: 'Przyzwoite',
      description:
        'Proste i poprawne, ale o ograniczonej złożoności i krótkim finiszu.',
    };
  }
  return {
    key: 'below',
    label: 'Poniżej przeciętnej',
    description:
      'Brak balansu, płaski smak lub wyraźne wady – lepiej poszukać innej butelki.',
  };
};

/** Interpretacja dopasowana do kategorii trunku (z fallbackiem ogólnym). */
export const getProInterpretation = (
  score: number,
  category: ProCategoryKey = 'whisky',
): ProInterpretation => {
  switch (category) {
    case 'whisky':
      return getWhiskyInterpretation(score);
    case 'beer':
      return getBeerProInterpretation(score);
    case 'wine':
      return getWineProInterpretation(score);
    case 'generic':
      return getBeerProInterpretation(score);
  }
};

/* -------------------------------------------------------------------------- */
/* Przeliczanie wyniku Trybu Pro                                              */
/* -------------------------------------------------------------------------- */

export interface ProScoreResult {
  mode: 'pro';
  category: ProCategoryKey;
  /** Zweryfikowane punkty dla poszczególnych kryteriów. */
  criteriaScores: Record<string, number>;
  /** Suma punktów z kryteriów (0–100). */
  total: number;
  /** total / 10 – dla porównań ze skalą prostą i wskaźnikiem jakość/cena. */
  points10: number;
  /** = total (skala 0–100). */
  normalizedScore: number;
  interpretation: ProInterpretation;
  bottleDesign: number | null;
  whiskybaseScore: number | null;
  valueForMoney: number | null;
  /** Gotowy obiekt szczegółów (JSONB) do zapisu w kolumnie `ratings.details`. */
  details: Record<string, unknown>;
}

const normalizeProInput = (input: ProRatingInput): ProCategoryInput => {
  if ('scores' in input) {
    return input;
  }
  if ('category' in input && input.category === 'beer') {
    return {
      category: 'beer',
      scores: {
        aroma: input.aroma,
        appearance: input.appearance,
        flavor: input.flavor,
        mouthfeel: input.mouthfeel,
        overall: input.overall,
      },
      bottleDesign: input.bottleDesign,
    };
  }
  if ('category' in input && input.category === 'wine') {
    return {
      category: 'wine',
      scores: {
        appearance: input.appearance,
        nose: input.nose,
        palate: input.palate,
        finish: input.finish,
      },
      bottleDesign: input.bottleDesign,
    };
  }
  return {
    category: 'whisky',
    scores: {
      nose: input.nose,
      taste: input.taste,
      finish: input.finish,
      balance: input.balance,
    },
    bottleDesign: input.bottleDesign,
    whiskybaseScore: input.whiskybaseScore,
  };
};

export const calculateProScore = (
  rawInput: ProRatingInput,
  price?: number | null,
): ProScoreResult => {
  const input = normalizeProInput(rawInput);
  const config = getProCategoryConfig(input.category);
  const criteriaScores: Record<string, number> = {};
  let sum = 0;

  for (const criterion of config.criteria) {
    const value = toBounded(input.scores[criterion.key], 0, criterion.max);
    if (value === null) {
      throw new RangeError(
        `Pole "${criterion.key}" jest wymagane i musi być liczbą 0–${criterion.max}.`,
      );
    }
    criteriaScores[criterion.key] = value;
    sum += value;
  }

  const total = round(clamp(sum, 0, 100), 2);
  const points10 = round(total / 10, 2);
  const interpretation = getProInterpretation(total, config.key);
  const bottleDesign = toBounded(input.bottleDesign, 0, 10);
  const whiskybaseScore = config.hasWhiskybase
    ? toBounded(input.whiskybaseScore, 0, 100)
    : null;
  const valueForMoney = calculateValueForMoney(points10, price);

  const details: Record<string, unknown> = {
    pro_category: config.key,
    ...criteriaScores,
    total,
    points10,
    interpretation: interpretation.key,
    bottle_design: bottleDesign,
    value_for_money: valueForMoney,
  };

  if (config.hasWhiskybase) {
    details.whiskybase_score = whiskybaseScore;
  }

  return {
    mode: 'pro',
    category: config.key,
    criteriaScores,
    total,
    points10,
    normalizedScore: total,
    interpretation,
    bottleDesign,
    whiskybaseScore,
    valueForMoney,
    details,
  };
};

/* -------------------------------------------------------------------------- */
/* Wspólny wrapper                                                            */
/* -------------------------------------------------------------------------- */

export type RatingInput =
  | { mode: 'simple'; values: SimpleRatingInput }
  | { mode: 'overall'; overall: number }
  | { mode: 'pro'; values: ProRatingInput };

export type RatingScore = SimpleScoreResult | ProScoreResult;

export const calculateRating = (
  rating: RatingInput,
  price?: number | null,
): RatingScore => {
  switch (rating.mode) {
    case 'simple':
      return calculateSimpleScore(rating.values, price);
    case 'overall':
      return calculateOverallScore(rating.overall, price);
    case 'pro':
      return calculateProScore(rating.values, price);
  }
};

/* -------------------------------------------------------------------------- */
/* Eksport do Excela (TSV)                                                    */
/* -------------------------------------------------------------------------- */

export interface Drink {
  /** Kategoria z bazy: np. 'beer', 'whisky', 'wine', 'other'. */
  category?: string | null;
  /** Data degustacji. `Date` lub string `YYYY-MM-DD`. Brak → dzisiaj. */
  date?: Date | string | null;
  /** Numer porządkowy (kolumna „Nr”). */
  number?: number | string | null;
  /** Typ / styl trunku, np. „Whisky”, „IPA”, „Single Malt”. */
  type: string;
  /** Sposób podania, np. „Butelka”, „Puszka”, „Lane”. */
  serving?: string | null;
  country?: string | null;
  brand?: string | null;
  name: string;
  price?: number | null;
  /** Procent alkoholu (ABV). */
  abv?: number | null;
}

export interface ExcelRowOptions {
  /**
   * Separator dziesiętny. Polski Excel rozpoznaje liczby tylko z przecinkiem,
   * więc domyślnie ','. Dla angielskiego Excela ustaw '.'.
   */
  decimalSeparator?: ',' | '.';
}

export const EXCEL_COLUMNS = [
  'Data',
  'Nr',
  'Typ',
  'Podanie',
  'Kraj',
  'Marka',
  'Nazwa',
  'Cena',
  'Procent',
  'Design',
  'Smak',
  'Moc',
  'Zapach',
] as const;

const pad2 = (n: number): string => String(n).padStart(2, '0');

const formatDate = (date: Date | string | null | undefined): string => {
  if (typeof date === 'string') {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(date);
    if (match) return `${match[3]}.${match[2]}.${match[1]}`;
    const parsed = new Date(date);
    if (!Number.isNaN(parsed.getTime())) {
      return `${pad2(parsed.getDate())}.${pad2(parsed.getMonth() + 1)}.${parsed.getFullYear()}`;
    }
  }
  const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  return `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}.${d.getFullYear()}`;
};

/** Usuwa tabulatory i znaki nowej linii, które rozwaliłyby strukturę TSV. */
const cleanText = (value: string | number | null | undefined): string =>
  value === null || value === undefined
    ? ''
    : String(value).replace(/[\t\r\n]+/g, ' ').trim();

/**
 * Generuje pojedynczy wiersz TSV w kolejności kolumn:
 * Data | Nr | Typ | Podanie | Kraj | Marka | Nazwa | Cena | Procent | Design | Smak | Moc | Zapach
 *
 * Mapowanie ocen:
 *  - simple : Design / Smak / Moc / Zapach – wprost z formularza (pominięte → puste komórki)
 *  - overall: tylko „Smak” = ocena ogólna
 *  - pro    : „Design” = ocena butelki, „Smak” = suma/10 (0–10), Moc i Zapach puste
 */
export const formatRowForExcel = (
  rating: RatingInput,
  drink: Drink,
  options: ExcelRowOptions = {},
): string => {
  const separator = options.decimalSeparator ?? ',';

  const num = (value: number | null | undefined): string => {
    if (typeof value !== 'number' || !Number.isFinite(value)) return '';
    return String(round(value, 2)).replace('.', separator);
  };

  let design: number | null | undefined;
  let taste: number | null | undefined;
  let power: number | null | undefined;
  let smell: number | null | undefined;

  switch (rating.mode) {
    case 'simple':
      ({ design, taste, power, smell } = rating.values);
      break;
    case 'overall':
      taste = rating.overall;
      break;
    case 'pro': {
      const score = calculateProScore(rating.values, drink.price);
      design = score.bottleDesign;
      taste = score.points10;
      break;
    }
  }

  const cells: string[] = [
    formatDate(drink.date),
    cleanText(drink.number),
    cleanText(drink.type),
    cleanText(drink.serving),
    cleanText(drink.country),
    cleanText(drink.brand),
    cleanText(drink.name),
    num(drink.price),
    num(drink.abv),
    num(design),
    num(taste),
    num(power),
    num(smell),
  ];

  return cells.join('\t');
};
