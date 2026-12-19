/**
 * Mycohol – logika przeliczania ocen.
 *
 * Tryby:
 *  - simple  : skala 0–10, ważona (smak 70%, moc 12,5%, zapach 12,5%, design 5%)
 *  - overall : jedna ocena ogólna 0–10
 *  - pro     : skala 0–100 (whisky: nos / smak / finisz / balans po 0–25)
 */

/* -------------------------------------------------------------------------- */
/* Typy wspólne                                                               */
/* -------------------------------------------------------------------------- */

export type Tier = 1 | 2 | 3 | 4 | 5 | 6;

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
/* Tryb Pro – Whisky (0–100)                                                  */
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

export type WhiskyInterpretationKey =
  | 'below'
  | 'mix'
  | 'beginner'
  | 'worth'
  | 'verygood'
  | 'great'
  | 'outstanding';

export interface WhiskyInterpretation {
  key: WhiskyInterpretationKey;
  label: string;
  description: string;
}

/**
 * Interpretacja wyniku 0–100.
 * UWAGA: opisy są moim sformułowaniem – podmień na dosłowne opisy z książki,
 * jeśli chcesz je mieć 1:1 (zmieniasz tylko pole `description`).
 */
export const getWhiskyInterpretation = (score: number): WhiskyInterpretation => {
  if (score >= 96) {
    return {
      key: 'outstanding',
      label: 'Wybitne',
      description: 'Absolutna czołówka. Rzadkie doświadczenie, które zostaje w pamięci na lata.',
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
      description: 'Złożone, zbalansowane i z wyraźnym charakterem. Warto mieć w barku.',
    };
  }
  if (score >= 67) {
    return {
      key: 'worth',
      label: 'Warte poznania',
      description: 'Solidna whisky z własną osobowością – ciekawa, choć jeszcze nie wybitna.',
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
      description: 'Wyraźne braki lub brak charakteru – lepiej sprawdzi się w drinku niż solo.',
    };
  }
  return {
    key: 'below',
    label: 'Poniżej skali',
    description: 'Wynik poniżej skali interpretacji – trunek nie spełnia podstawowych oczekiwań.',
  };
};

export interface ProScoreResult {
  mode: 'pro';
  /** Suma nos + smak + finisz + balans (0–100). */
  total: number;
  /** total / 10 – dla porównań ze skalą prostą i wskaźnikiem jakość/cena. */
  points10: number;
  /** = total (skala 0–100). */
  normalizedScore: number;
  interpretation: WhiskyInterpretation;
  bottleDesign: number | null;
  whiskybaseScore: number | null;
  valueForMoney: number | null;
}

export const calculateProScore = (
  input: ProWhiskyInput,
  price?: number | null,
): ProScoreResult => {
  const parts = (['nose', 'taste', 'finish', 'balance'] as const).map((key) => {
    const value = toBounded(input[key], 0, 25);
    if (value === null) {
      throw new RangeError(`Pole "${key}" jest wymagane i musi być liczbą 0–25.`);
    }
    return value;
  });

  const total = round(
    parts.reduce((sum, v) => sum + v, 0),
    2,
  );
  const points10 = round(total / 10, 2);

  return {
    mode: 'pro',
    total,
    points10,
    normalizedScore: total,
    interpretation: getWhiskyInterpretation(total),
    bottleDesign: toBounded(input.bottleDesign, 0, 10),
    whiskybaseScore: toBounded(input.whiskybaseScore, 0, 100),
    valueForMoney: calculateValueForMoney(points10, price),
  };
};

/* -------------------------------------------------------------------------- */
/* Wspólny wrapper                                                            */
/* -------------------------------------------------------------------------- */

export type RatingInput =
  | { mode: 'simple'; values: SimpleRatingInput }
  | { mode: 'overall'; overall: number }
  | { mode: 'pro'; values: ProWhiskyInput };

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
  /** Data degustacji. `Date` lub string `YYYY-MM-DD`. Brak → dzisiaj. */
  date?: Date | string | null;
  /** Numer porządkowy (kolumna „Nr”). */
  number?: number | string | null;
  /** Typ trunku, np. „Whisky”, „Rum”. */
  type: string;
  /** Sposób podania, np. „Neat”, „Z lodem”. */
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
