import {
  formatDrinkTitle,
  makeDuplicatePairKey,
  type DrinkRecord,
} from '../lib/drinks';
import { resolveWhiskyAge } from './whisky';

export interface DuplicatePair {
  key: string;
  a: DrinkRecord;
  b: DrinkRecord;
  /** ID rekordu z większą liczbą wypełnionych pól (domyślny główny). */
  recommendedKeepId: string;
}

const NOISE_WORDS = new Set([
  'single',
  'malt',
  'blended',
  'grain',
  'scotch',
  'whisky',
  'whiskey',
  'bourbon',
  'rye',
  'irish',
  'yo',
  'year',
  'years',
  'old',
  'piwo',
  'beer',
  'lager',
  'jasne',
  'jasny',
  'ciemne',
  'ciemny',
  'wino',
  'wine',
  'butelka',
  'puszka',
  'lane',
  'edition',
  'reserve',
  'original',
  'classic',
  'the',
]);

const normalizeText = (raw?: string | null): string =>
  (raw ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ł/g, 'l')
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const tokenizeMeaningful = (raw: string): string[] =>
  normalizeText(raw)
    .split(' ')
    .filter((token) => token.length > 0 && !NOISE_WORDS.has(token));

const stripBrandPrefix = (fullNorm: string, brandNorm: string): string => {
  if (!brandNorm) return fullNorm;
  if (fullNorm === brandNorm) return '';
  if (fullNorm.startsWith(`${brandNorm} `)) {
    return fullNorm.slice(brandNorm.length).trim();
  }
  return fullNorm;
};

const tokenJaccard = (tokensA: string[], tokensB: string[]): number => {
  if (tokensA.length === 0 && tokensB.length === 0) return 1;
  if (tokensA.length === 0 || tokensB.length === 0) return 0;
  const setA = new Set(tokensA);
  const setB = new Set(tokensB);
  let intersection = 0;
  for (const t of setA) {
    if (setB.has(t)) intersection += 1;
  }
  const union = new Set([...setA, ...setB]).size;
  return union === 0 ? 0 : intersection / union;
};

/** Liczy liczbę wypełnionych pól metadanych trunku (im więcej, tym lepszy kandydat na rekord główny). */
export const countFilledDrinkFields = (drink: DrinkRecord): number => {
  let score = 0;
  if (drink.price !== null) score += 2;
  if (drink.abv !== null) score += 1;
  if (drink.age !== null) score += 1;
  if (drink.style?.trim()) score += 1;
  if (drink.country?.trim()) score += 1;
  if (drink.brand?.trim()) score += 1;
  if (drink.image_url?.trim()) score += 1;
  return score;
};

export const pickRecommendedKeepId = (a: DrinkRecord, b: DrinkRecord): string => {
  const scoreA = countFilledDrinkFields(a);
  const scoreB = countFilledDrinkFields(b);
  if (scoreA !== scoreB) return scoreA > scoreB ? a.id : b.id;
  // Przy remisie preferuj starszy (oryginalny) rekord
  return a.created_at <= b.created_at ? a.id : b.id;
};

const isPotentialDuplicate = (a: DrinkRecord, b: DrinkRecord): boolean => {
  if (a.category.toLowerCase() !== b.category.toLowerCase()) return false;

  // Dla whisky o różnym jawnym wieku (np. 12 YO vs 16 YO) nie traktuj jako duplikat
  if (a.category.toLowerCase() === 'whisky') {
    const ageA = resolveWhiskyAge(a);
    const ageB = resolveWhiskyAge(b);
    if (ageA !== null && ageB !== null && ageA !== ageB) {
      return false;
    }
  }

  const fullA = normalizeText(formatDrinkTitle(a));
  const fullB = normalizeText(formatDrinkTitle(b));
  if (!fullA || !fullB) return false;
  if (fullA === fullB) return true;

  const tokensFullA = tokenizeMeaningful(fullA);
  const tokensFullB = tokenizeMeaningful(fullB);

  // Identyczne rdzeniowe tokeny po odrzuceniu generycznych dopisków (np. "Monkey Shoulder" vs "Monkey Shoulder Blended Malt")
  if (
    tokensFullA.length > 0 &&
    tokensFullB.length > 0 &&
    tokensFullA.join(' ') === tokensFullB.join(' ')
  ) {
    return true;
  }

  // Jedna pełna nazwa zawiera się jako prefiks drugiej, a nadmiar to generyczne słowa
  const [shorter, longer] =
    fullA.length <= fullB.length ? [fullA, fullB] : [fullB, fullA];
  if (shorter.length >= 4 && longer.startsWith(`${shorter} `)) {
    const extraTokens = tokenizeMeaningful(longer.slice(shorter.length));
    if (extraTokens.length === 0) return true;
  }

  // Wysokie podobieństwo tokenów całej nazwy
  if (
    tokensFullA.length >= 2 &&
    tokensFullB.length >= 2 &&
    tokenJaccard(tokensFullA, tokensFullB) >= 0.78
  ) {
    return true;
  }

  // Ta sama znormalizowana marka + bardzo podobna (lub pusta) reszta nazwy
  const brandA = normalizeText(a.brand);
  const brandB = normalizeText(b.brand);
  if (brandA && brandA === brandB) {
    const restA = stripBrandPrefix(fullA, brandA);
    const restB = stripBrandPrefix(fullB, brandB);
    const restTokensA = tokenizeMeaningful(restA);
    const restTokensB = tokenizeMeaningful(restB);

    if (restTokensA.length === 0 && restTokensB.length === 0) {
      return true;
    }
    if (
      restTokensA.length > 0 &&
      restTokensB.length > 0 &&
      (restTokensA.join(' ') === restTokensB.join(' ') ||
        tokenJaccard(restTokensA, restTokensB) >= 0.72)
    ) {
      return true;
    }
  }

  return false;
};

export const detectDuplicatePairs = (
  drinks: readonly DrinkRecord[],
  ignoredKeys: ReadonlySet<string>,
): DuplicatePair[] => {
  const pairs: DuplicatePair[] = [];

  for (let i = 0; i < drinks.length; i += 1) {
    for (let j = i + 1; j < drinks.length; j += 1) {
      const a = drinks[i];
      const b = drinks[j];
      const key = makeDuplicatePairKey(a.id, b.id);
      if (ignoredKeys.has(key)) continue;

      if (isPotentialDuplicate(a, b)) {
        pairs.push({
          key,
          a,
          b,
          recommendedKeepId: pickRecommendedKeepId(a, b),
        });
      }
    }
  }

  return pairs;
};
