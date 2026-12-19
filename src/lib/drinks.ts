import type { User } from '@supabase/supabase-js';
import type { RatingFormValue } from '../components/RatingForm';
import type { Drink } from '../utils/scoring';
import { supabase } from './supabase';

export type DrinkCategory = 'beer' | 'whisky' | 'wine' | 'other';
export type DrinkCategoryFilter = 'all' | 'beer' | 'whisky' | 'wine';
export type DrinkServing = 'Butelka' | 'Puszka' | 'Lane' | 'Inne';

export const DRINK_CATEGORIES: ReadonlyArray<{ value: DrinkCategory; label: string }> = [
  { value: 'beer', label: 'Piwo' },
  { value: 'whisky', label: 'Whisky' },
  { value: 'wine', label: 'Wino' },
  { value: 'other', label: 'Inne' },
];

export const DRINK_SERVINGS: readonly DrinkServing[] = ['Butelka', 'Puszka', 'Lane', 'Inne'];

export const getCategoryLabel = (category: string): string => {
  const found = DRINK_CATEGORIES.find((c) => c.value === category);
  return found ? found.label : category;
};

export interface DrinkRecord {
  id: string;
  category: string;
  style: string | null;
  serving: string | null;
  country: string | null;
  brand: string | null;
  name: string;
  price: number | null;
  abv: number | null;
  image_url: string | null;
  created_by: string | null;
  created_at: string;
}

export interface NewDrinkInput {
  category: string;
  style?: string | null;
  serving?: string | null;
  country?: string | null;
  brand?: string | null;
  name: string;
  price?: number | null;
  abv?: number | null;
}

interface RawDrinkRow {
  id: string;
  category: string;
  style: string | null;
  serving: string | null;
  country: string | null;
  brand: string | null;
  name: string;
  price: number | string | null;
  abv: number | string | null;
  image_url: string | null;
  created_by: string | null;
  created_at: string;
}

const toOptionalNumber = (value: number | string | null | undefined): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const normalizeDrinkRow = (row: RawDrinkRow): DrinkRecord => ({
  id: row.id,
  category: row.category,
  style: row.style,
  serving: row.serving,
  country: row.country,
  brand: row.brand,
  name: row.name,
  price: toOptionalNumber(row.price),
  abv: toOptionalNumber(row.abv),
  image_url: row.image_url,
  created_by: row.created_by,
  created_at: row.created_at,
});

export const toScoringDrink = (drink: DrinkRecord): Drink => ({
  type: drink.style?.trim() || getCategoryLabel(drink.category),
  serving: drink.serving,
  country: drink.country,
  brand: drink.brand,
  name: drink.name,
  price: drink.price,
  abv: drink.abv,
});

/**
 * Zapewnia istnienie rekordu w tabeli `profiles` dla zalogowanego użytkownika,
 * ponieważ `drinks.created_by` oraz `ratings.user_id` wskazują na `profiles(id)`.
 */
export const ensureUserProfile = async (user: User): Promise<void> => {
  const { data: existing, error: selectError } = await supabase
    .from('profiles')
    .select('id')
    .eq('id', user.id)
    .maybeSingle();

  if (selectError) {
    throw new Error(`Nie udało się sprawdzić profilu użytkownika: ${selectError.message}`);
  }
  if (existing) return;

  const baseUsername =
    user.email
      ?.split('@')[0]
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .slice(0, 24) || `user_${user.id.slice(0, 8)}`;

  const { error: insertError } = await supabase.from('profiles').insert({
    id: user.id,
    username: baseUsername,
  });

  if (!insertError) return;

  if (insertError.code === '23505') {
    const fallbackUsername = `${baseUsername.slice(0, 18)}_${user.id.slice(0, 6)}`;
    const { error: retryError } = await supabase.from('profiles').insert({
      id: user.id,
      username: fallbackUsername,
    });
    if (retryError && retryError.code !== '23505') {
      throw new Error(`Nie udało się utworzyć profilu użytkownika: ${retryError.message}`);
    }
    return;
  }

  throw new Error(`Nie udało się utworzyć profilu użytkownika: ${insertError.message}`);
};

export const fetchDrinks = async (): Promise<DrinkRecord[]> => {
  const { data, error } = await supabase
    .from('drinks')
    .select('id, category, style, serving, country, brand, name, price, abv, image_url, created_by, created_at')
    .order('created_at', { ascending: false });

  if (error) {
    throw new Error(`Nie udało się pobrać listy trunków: ${error.message}`);
  }

  return ((data ?? []) as RawDrinkRow[]).map(normalizeDrinkRow);
};

export const createDrink = async (
  input: NewDrinkInput,
  user: User,
): Promise<DrinkRecord> => {
  await ensureUserProfile(user);

  const payload = {
    category: input.category.trim(),
    style: input.style?.trim() || null,
    serving: input.serving?.trim() || null,
    country: input.country?.trim() || null,
    brand: input.brand?.trim() || null,
    name: input.name.trim(),
    price: input.price ?? null,
    abv: input.abv ?? null,
    created_by: user.id,
  };

  const { data, error } = await supabase
    .from('drinks')
    .insert(payload)
    .select('id, category, style, serving, country, brand, name, price, abv, image_url, created_by, created_at')
    .single();

  if (error) {
    throw new Error(`Nie udało się dodać trunku: ${error.message}`);
  }

  return normalizeDrinkRow(data as RawDrinkRow);
};

const buildRatingDetails = (value: RatingFormValue): Record<string, unknown> => {
  const { rating, score, notes } = value;
  if (!rating || !score) return {};

  if (rating.mode === 'pro' && score.mode === 'pro') {
    return {
      nose: rating.values.nose,
      taste: rating.values.taste,
      finish: rating.values.finish,
      balance: rating.values.balance,
      bottle_design: score.bottleDesign,
      whiskybase_score: score.whiskybaseScore,
      total: score.total,
      points10: score.points10,
      interpretation: score.interpretation.key,
      value_for_money: score.valueForMoney,
      notes,
    };
  }

  if (rating.mode === 'overall' && score.mode !== 'pro') {
    return {
      variant: 'overall',
      overall: rating.overall,
      points10: score.points10,
      tier: score.tier,
      value_for_money: score.valueForMoney,
    };
  }

  if (rating.mode === 'simple' && score.mode !== 'pro') {
    return {
      variant: 'detailed',
      taste: rating.values.taste,
      power: rating.values.power ?? null,
      smell: rating.values.smell ?? null,
      design: rating.values.design ?? null,
      points10: score.points10,
      tier: score.tier,
      value_for_money: score.valueForMoney,
      weights_used: score.weightsUsed,
    };
  }

  return {};
};

export const createRating = async (
  drinkId: string,
  value: RatingFormValue,
  user: User,
): Promise<void> => {
  if (!value.rating || !value.score) {
    throw new Error('Uzupełnij wymagane pola oceny przed zapisaniem.');
  }

  await ensureUserProfile(user);

  const dbMode: 'simple' | 'pro' = value.rating.mode === 'pro' ? 'pro' : 'simple';
  const details = buildRatingDetails(value);

  const { error } = await supabase.from('ratings').insert({
    user_id: user.id,
    drink_id: drinkId,
    mode: dbMode,
    normalized_score: value.score.normalizedScore,
    details,
    comment: value.comment.trim() || null,
  });

  if (error) {
    throw new Error(`Nie udało się zapisać oceny: ${error.message}`);
  }
};
