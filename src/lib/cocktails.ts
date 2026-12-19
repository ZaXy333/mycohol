import type { User } from '@supabase/supabase-js';
import type { BarItemRecord } from './bar';
import { ensureUserProfile } from './profile';
import { supabase } from './supabase';

export type IngredientCategoryKey =
  | 'alcohols'
  | 'juices'
  | 'mixers'
  | 'syrups'
  | 'extras';

export const INGREDIENT_CATEGORY_ORDER: readonly IngredientCategoryKey[] = [
  'alcohols',
  'juices',
  'mixers',
  'syrups',
  'extras',
];

export const INGREDIENT_CATEGORY_LABELS: Readonly<Record<IngredientCategoryKey, string>> = {
  alcohols: 'Alkohole',
  juices: 'Soki',
  mixers: 'Mixery',
  syrups: 'Syropy',
  extras: 'Dodatki',
};

export interface IngredientRecord {
  id: string;
  name: string;
  category: string;
  categoryKey: IngredientCategoryKey;
}

export interface IngredientGroup {
  key: IngredientCategoryKey;
  label: string;
  items: IngredientRecord[];
}

export interface CocktailIngredientItem {
  ingredient_id: string;
  name: string;
  categoryKey: IngredientCategoryKey;
  amount: string | null;
  optional: boolean;
}

export interface CocktailRecord {
  id: string;
  name: string;
  description: string | null;
  instructions: string | null;
  glass: string | null;
  image_url: string | null;
  ingredients: CocktailIngredientItem[];
}

interface RawIngredientRow {
  id: string;
  name: string;
  category?: string | null;
}

interface RawCocktailIngredientRow {
  ingredient_id: string;
  amount?: string | null;
  quantity?: string | null;
  measure?: string | null;
  unit?: string | null;
  is_optional?: boolean | null;
  optional?: boolean | null;
  ingredient: RawIngredientRow | RawIngredientRow[] | null;
}

interface RawCocktailRow {
  id: string;
  name: string;
  description?: string | null;
  instructions?: string | null;
  recipe?: string | null;
  preparation?: string | null;
  glass?: string | null;
  glass_type?: string | null;
  image_url?: string | null;
  cocktail_ingredients?: RawCocktailIngredientRow[] | null;
}

const unwrapSingle = <T,>(value: T | T[] | null | undefined): T | null => {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
};

export const normalizeIngredientCategory = (
  raw: string | null | undefined,
): IngredientCategoryKey => {
  const val = (raw ?? '').trim().toLowerCase();
  if (
    val.includes('alkohol') ||
    val.includes('spirit') ||
    val.includes('liquor') ||
    val.includes('liqueur') ||
    val.includes('likier') ||
    val === 'alcohol' ||
    val === 'alcohols' ||
    val === 'base'
  ) {
    return 'alcohols';
  }
  if (val.includes('sok') || val.includes('juice') || val.includes('cytrus')) {
    return 'juices';
  }
  if (
    val.includes('mixer') ||
    val.includes('mikser') ||
    val.includes('napoj') ||
    val.includes('napój') ||
    val.includes('soda') ||
    val.includes('tonic')
  ) {
    return 'mixers';
  }
  if (val.includes('syrop') || val.includes('syrup')) {
    return 'syrups';
  }
  return 'extras';
};

const normalizeIngredientRow = (row: RawIngredientRow): IngredientRecord => ({
  id: row.id,
  name: row.name,
  category: row.category ?? '',
  categoryKey: normalizeIngredientCategory(row.category),
});

const resolveCurrentUser = async (provided?: User): Promise<User> => {
  if (provided) return provided;
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    throw new Error('Musisz być zalogowany, aby zarządzać składnikami.');
  }
  return data.user;
};

/** Pobiera wszystkie składniki z tabeli `ingredients` pogrupowane po `category`. */
export const fetchIngredients = async (): Promise<{
  all: IngredientRecord[];
  groups: IngredientGroup[];
}> => {
  const { data, error } = await supabase
    .from('ingredients')
    .select('*')
    .order('name', { ascending: true });

  if (error) {
    throw new Error(`Nie udało się pobrać listy składników: ${error.message}`);
  }

  const all = ((data ?? []) as RawIngredientRow[]).map(normalizeIngredientRow);
  const byKey = new Map<IngredientCategoryKey, IngredientRecord[]>();
  for (const key of INGREDIENT_CATEGORY_ORDER) {
    byKey.set(key, []);
  }
  for (const item of all) {
    byKey.get(item.categoryKey)?.push(item);
  }

  const groups: IngredientGroup[] = INGREDIENT_CATEGORY_ORDER.map((key) => ({
    key,
    label: INGREDIENT_CATEGORY_LABELS[key],
    items: byKey.get(key) ?? [],
  })).filter((group) => group.items.length > 0);

  return { all, groups };
};

/** Pobiera listę ID składników zaznaczonych przez zalogowanego użytkownika w `user_ingredients`. */
export const fetchMyIngredients = async (user?: User): Promise<string[]> => {
  const currentUser = await resolveCurrentUser(user);

  const { data, error } = await supabase
    .from('user_ingredients')
    .select('ingredient_id')
    .eq('user_id', currentUser.id);

  if (error) {
    throw new Error(`Nie udało się pobrać Twoich składników: ${error.message}`);
  }

  return (data ?? []).map((row) => String(row.ingredient_id));
};

/** Dodaje lub usuwa składnik w tabeli `user_ingredients`. */
export const toggleUserIngredient = async (
  ingredientId: string,
  hasIt: boolean,
  user?: User,
): Promise<void> => {
  const currentUser = await resolveCurrentUser(user);

  if (hasIt) {
    await ensureUserProfile(currentUser);
    const { error } = await supabase.from('user_ingredients').upsert(
      {
        user_id: currentUser.id,
        ingredient_id: ingredientId,
      },
      { onConflict: 'user_id,ingredient_id' },
    );
    if (error) {
      throw new Error(`Nie udało się zapisać składnika: ${error.message}`);
    }
    return;
  }

  const { error } = await supabase
    .from('user_ingredients')
    .delete()
    .eq('user_id', currentUser.id)
    .eq('ingredient_id', ingredientId);

  if (error) {
    throw new Error(`Nie udało się usunąć składnika: ${error.message}`);
  }
};

const formatIngredientAmount = (row: RawCocktailIngredientRow): string | null => {
  const base = row.amount ?? row.quantity ?? row.measure ?? null;
  if (!base && !row.unit) return null;
  if (base && row.unit && !String(base).includes(row.unit)) {
    return `${base} ${row.unit}`;
  }
  return base ? String(base) : row.unit ?? null;
};

/** Pobiera wszystkie `cocktails` wraz z `cocktail_ingredients` i nazwami składników. */
export const fetchCocktailsWithIngredients = async (): Promise<CocktailRecord[]> => {
  const { data, error } = await supabase
    .from('cocktails')
    .select(
      `
      *,
      cocktail_ingredients (
        *,
        ingredient:ingredients (*)
      )
    `,
    )
    .order('name', { ascending: true });

  if (error) {
    throw new Error(`Nie udało się pobrać listy koktajli: ${error.message}`);
  }

  return ((data ?? []) as RawCocktailRow[]).map((row) => {
    const rawItems = row.cocktail_ingredients ?? [];
    const ingredients: CocktailIngredientItem[] = rawItems.map((ci) => {
      const ing = unwrapSingle(ci.ingredient);
      return {
        ingredient_id: ci.ingredient_id,
        name: ing?.name ?? 'Składnik',
        categoryKey: normalizeIngredientCategory(ing?.category),
        amount: formatIngredientAmount(ci),
        optional: Boolean(ci.is_optional ?? ci.optional ?? false),
      };
    });

    return {
      id: row.id,
      name: row.name,
      description: row.description ?? null,
      instructions: row.instructions ?? row.recipe ?? row.preparation ?? null,
      glass: row.glass ?? row.glass_type ?? null,
      image_url: row.image_url ?? null,
      ingredients,
    };
  });
};

export type CocktailTier = 'ready' | 'ready_no_extras' | 'almost' | 'missing_alcohol' | 'unavailable';

export interface EvaluatedCocktail {
  cocktail: CocktailRecord;
  tier: CocktailTier;
  missingAlcohols: CocktailIngredientItem[];
  missingCore: CocktailIngredientItem[];
  missingExtras: CocktailIngredientItem[];
}

const matchesAny = (text: string, patterns: readonly string[]): boolean =>
  patterns.some((p) => text.includes(p));

const BOURBON_PATTERNS = [
  'bourbon',
  'tennessee',
  'kentucky',
  'usa',
  'stany zjednoczone',
  'united states',
  'american',
  'ameryk',
  'jack daniel',
  'jim beam',
  'maker',
  'wild turkey',
  'bulleit',
  'woodford',
  'four roses',
  'buffalo trace',
  'knob creek',
  'elijah craig',
] as const;

const IRISH_PATTERNS = [
  'irland',
  'irish',
  'ireland',
  'jameson',
  'bushmills',
  'redbreast',
  'tullamore',
  'teeling',
  'powers',
  'green spot',
  'yellow spot',
  'connemara',
  'slane',
  'proper twelve',
] as const;

const SCOTCH_PATTERNS = [
  'szkoc',
  'scotch',
  'scotland',
  'islay',
  'speyside',
  'highland',
  'lowland',
  'campbeltown',
  'lagavulin',
  'laphroaig',
  'ardbeg',
  'glenfiddich',
  'glenlivet',
  'glenmorangie',
  'macallan',
  'talisker',
  'johnnie walker',
  'chivas',
  'ballantine',
  'monkey shoulder',
  'aberlour',
  'balvenie',
  'bowmore',
  'bruichladdich',
  'bunnahabhain',
  'caol ila',
  'dalmore',
  'dalwhinnie',
  'glendronach',
  'oban',
  'springbank',
] as const;

const RYE_PATTERNS = ['rye', 'żytn', 'zytn'] as const;

const detectWhiskySubtypes = (bottleText: string): ReadonlySet<string> => {
  const subtypes = new Set<string>();
  if (matchesAny(bottleText, BOURBON_PATTERNS)) subtypes.add('bourbon');
  if (matchesAny(bottleText, IRISH_PATTERNS)) subtypes.add('irish');
  if (matchesAny(bottleText, SCOTCH_PATTERNS)) subtypes.add('scotch');
  if (matchesAny(bottleText, RYE_PATTERNS)) subtypes.add('rye');
  return subtypes;
};

const isWhiskyIngredient = (nameLower: string): boolean =>
  nameLower.includes('whisky') ||
  nameLower.includes('whiskey') ||
  nameLower.includes('bourbon') ||
  nameLower.includes('scotch') ||
  nameLower.includes('rye');

const STOP_WORDS = new Set(['alkohol', 'likier', 'syrop', 'sok', 'woda', 'wino', 'piwo']);

/**
 * Wylicza składniki automatycznie dostępne na podstawie butelek ze statusem `in_bar`
 * w `user_bar`. Dopasowuje dokładnie podtypy whisky (szkocka / irlandzka / bourbon / rye),
 * aby pojedyncza butelka nie odblokowywała innych rodzajów whisky.
 */
export const getAutoAvailableIngredientIds = (
  barItems: readonly BarItemRecord[],
  ingredients: readonly IngredientRecord[],
): ReadonlySet<string> => {
  const ownedBottles = barItems.filter(
    (item) => item.status === 'in_bar' && item.drink !== null,
  );
  if (ownedBottles.length === 0) return new Set();

  const ownedCategories = new Set<string>();
  const ownedWhiskySubtypes = new Set<string>();
  const nonWhiskyBottleTexts: string[] = [];

  for (const item of ownedBottles) {
    const drink = item.drink;
    if (!drink) continue;
    const cat = drink.category.toLowerCase();
    ownedCategories.add(cat);

    const combined = [drink.category, drink.country, drink.style, drink.brand, drink.name]
      .filter((v): v is string => Boolean(v))
      .join(' ')
      .toLowerCase();

    if (cat === 'whisky') {
      for (const sub of detectWhiskySubtypes(combined)) {
        ownedWhiskySubtypes.add(sub);
      }
    } else {
      nonWhiskyBottleTexts.push(combined);
    }
  }

  const matched = new Set<string>();

  for (const ingredient of ingredients) {
    const ingName = ingredient.name.trim().toLowerCase();

    // 1. Ścisłe dopasowanie podtypów whisky (bez fałszywych dopasowań krzyżowych)
    if (isWhiskyIngredient(ingName)) {
      if (!ownedCategories.has('whisky')) continue;

      const wantsBourbon = ingName.includes('bourbon');
      const wantsIrish = ingName.includes('irland') || ingName.includes('irish');
      const wantsScotch = ingName.includes('szkock') || ingName.includes('scotch');
      const wantsRye = ingName.includes('rye') || ingName.includes('żytn') || ingName.includes('zytn');

      const specifiesSubtype = wantsBourbon || wantsIrish || wantsScotch || wantsRye;

      if (!specifiesSubtype) {
        // Ogólny składnik np. „Whisky” bez konkretnego podtypu
        matched.add(ingredient.id);
      } else if (
        (wantsBourbon && ownedWhiskySubtypes.has('bourbon')) ||
        (wantsIrish && ownedWhiskySubtypes.has('irish')) ||
        (wantsScotch && ownedWhiskySubtypes.has('scotch')) ||
        (wantsRye && ownedWhiskySubtypes.has('rye'))
      ) {
        matched.add(ingredient.id);
      }
      continue;
    }

    // 2. Wino / Prosecco / Piwo – dopasowanie po kategorii i nazwie
    if (
      ownedCategories.has('wine') &&
      (ingName === 'wino' ||
        ingName === 'wine' ||
        (ingName.includes('prosecco') &&
          nonWhiskyBottleTexts.some((t) => t.includes('prosecco'))) ||
        (ingName.includes('szampan') &&
          nonWhiskyBottleTexts.some((t) => t.includes('szampan') || t.includes('champagne'))))
    ) {
      matched.add(ingredient.id);
      continue;
    }

    if (
      ownedCategories.has('beer') &&
      (ingName === 'piwo' || ingName === 'beer')
    ) {
      matched.add(ingredient.id);
      continue;
    }

    // 3. Pozostałe alkohole z user_bar (wymagane dopasowanie WSZYSTKICH istotnych słów nazwy)
    if (ingredient.categoryKey === 'alcohols' && nonWhiskyBottleTexts.length > 0) {
      const words = ingName
        .split(/[\s/(),-]+/)
        .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
      if (words.length > 0) {
        const hasExactMatch = nonWhiskyBottleTexts.some((token) =>
          words.every((word) => token.includes(word)),
        );
        if (hasExactMatch) {
          matched.add(ingredient.id);
        }
      }
    }
  }

  return matched;
};

/**
 * Ocenia dostępność koktajlu z uwzględnieniem ważności składników:
 * - Alkohole (`alcohols`): krytyczne (brak alkoholu = osobna kategoria).
 * - Soki / Mixery / Syropy: główne (brak 1–2 przy posiadaniu alkoholi = „Prawie gotowe”).
 * - Dodatki (`extras` lub `optional`): drugorzędne (da się bez nich zrobić drinka).
 */
export const evaluateCocktail = (
  cocktail: CocktailRecord,
  availableIds: ReadonlySet<string>,
): EvaluatedCocktail => {
  const missingAlcohols: CocktailIngredientItem[] = [];
  const missingCore: CocktailIngredientItem[] = [];
  const missingExtras: CocktailIngredientItem[] = [];

  for (const item of cocktail.ingredients) {
    if (availableIds.has(item.ingredient_id)) continue;

    if (item.optional || item.categoryKey === 'extras') {
      missingExtras.push(item);
    } else if (item.categoryKey === 'alcohols') {
      missingAlcohols.push(item);
    } else {
      missingCore.push(item);
    }
  }

  let tier: CocktailTier;
  if (cocktail.ingredients.length === 0) {
    tier = 'unavailable';
  } else if (missingAlcohols.length === 0 && missingCore.length === 0) {
    tier = missingExtras.length === 0 ? 'ready' : 'ready_no_extras';
  } else if (missingAlcohols.length === 0 && missingCore.length <= 2) {
    tier = 'almost';
  } else if (missingAlcohols.length === 1 && missingCore.length <= 1) {
    tier = 'missing_alcohol';
  } else {
    tier = 'unavailable';
  }

  return {
    cocktail,
    tier,
    missingAlcohols,
    missingCore,
    missingExtras,
  };
};
