import type { User } from '@supabase/supabase-js';
import type { RatingFormValue } from '../components/RatingForm';
import type { Drink } from '../utils/scoring';
import { ensureUserProfile } from './profile';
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

/**
 * Zwraca czytelną nazwę trunku bez duplikowania marki, jeśli `name`
 * już zaczyna się od `brand` (np. marka "Tyskie", nazwa "Tyskie Gronie").
 */
export const formatDrinkDisplayName = (drink: {
  brand?: string | null;
  name: string;
}): string => {
  const name = drink.name.trim();
  const brand = drink.brand?.trim() ?? '';
  if (!brand) return name;
  if (name.toLowerCase().startsWith(brand.toLowerCase())) {
    return name;
  }
  return `${brand} ${name}`;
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
  category: drink.category,
  type: drink.style?.trim() || getCategoryLabel(drink.category),
  serving: drink.serving,
  country: drink.country,
  brand: drink.brand,
  name: drink.name,
  price: drink.price,
  abv: drink.abv,
});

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

const DRINK_COLUMNS =
  'id, category, style, serving, country, brand, name, price, abv, image_url, created_by, created_at';

const resolveDrinkUserId = async (user?: User): Promise<string> => {
  if (user) return user.id;
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    throw new Error('Musisz być zalogowany, aby wykonać tę operację.');
  }
  return data.user.id;
};

export const updateDrink = async (
  drinkId: string,
  input: NewDrinkInput,
  user?: User,
): Promise<DrinkRecord> => {
  const userId = await resolveDrinkUserId(user);

  const payload = {
    category: input.category.trim(),
    style: input.style?.trim() || null,
    serving: input.serving?.trim() || null,
    country: input.country?.trim() || null,
    brand: input.brand?.trim() || null,
    name: input.name.trim(),
    price: input.price ?? null,
    abv: input.abv ?? null,
  };

  const { data, error } = await supabase
    .from('drinks')
    .update(payload)
    .eq('id', drinkId)
    .eq('created_by', userId)
    .select(DRINK_COLUMNS)
    .maybeSingle();

  if (error) {
    throw new Error(`Nie udało się zaktualizować trunku: ${error.message}`);
  }
  if (!data) {
    throw new Error(
      'Nie udało się zaktualizować trunku (brak uprawnień lub brak polityki UPDATE RLS w tabeli drinks).',
    );
  }

  return normalizeDrinkRow(data as RawDrinkRow);
};

export const deleteDrink = async (drinkId: string, user?: User): Promise<void> => {
  const userId = await resolveDrinkUserId(user);

  const { data, error } = await supabase
    .from('drinks')
    .delete()
    .eq('id', drinkId)
    .eq('created_by', userId)
    .select('id');

  if (error) {
    throw new Error(`Nie udało się usunąć trunku: ${error.message}`);
  }
  if (!data || data.length === 0) {
    throw new Error(
      'Nie udało się usunąć trunku (brak uprawnień lub brak polityki DELETE RLS w tabeli drinks).',
    );
  }
};

const buildRatingDetails = (value: RatingFormValue): Record<string, unknown> => {
  const { rating, score, notes, servingStyle, wouldBuyAgain } = value;
  if (!rating || !score) return {};

  const extraDetails: Record<string, unknown> = {};
  if (servingStyle) extraDetails.serving_style = servingStyle;
  if (wouldBuyAgain) extraDetails.would_buy_again = wouldBuyAgain;

  if (rating.mode === 'pro' && score.mode === 'pro') {
    return {
      ...score.details,
      notes,
      ...extraDetails,
    };
  }

  if (rating.mode === 'overall' && score.mode !== 'pro') {
    return {
      variant: 'overall',
      overall: rating.overall,
      points10: score.points10,
      tier: score.tier,
      value_for_money: score.valueForMoney,
      ...extraDetails,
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
      ...extraDetails,
    };
  }

  return extraDetails;
};

export interface ExistingUserRating {
  id: string;
  user_id: string;
  drink_id: string;
  session_id: string | null;
  mode: 'simple' | 'pro';
  normalized_score: number;
  details: Record<string, unknown>;
  comment: string | null;
  tasting_date?: string | null;
  created_at: string;
}

export interface SaveRatingResult {
  id: string;
  updated: boolean;
}

export const fetchUserRatingForDrink = async (
  drinkId: string,
  userId: string,
): Promise<ExistingUserRating | null> => {
  const { data, error } = await supabase
    .from('ratings')
    .select(
      'id, user_id, drink_id, session_id, mode, normalized_score, details, comment, created_at',
    )
    .eq('user_id', userId)
    .eq('drink_id', drinkId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error || !data) return null;

  return {
    id: String(data.id),
    user_id: String(data.user_id),
    drink_id: String(data.drink_id),
    session_id: data.session_id ? String(data.session_id) : null,
    mode: data.mode === 'pro' ? 'pro' : 'simple',
    normalized_score: Number(data.normalized_score) || 0,
    details:
      data.details && typeof data.details === 'object'
        ? (data.details as Record<string, unknown>)
        : {},
    comment: typeof data.comment === 'string' ? data.comment : null,
    created_at: String(data.created_at),
  };
};

export const createRating = async (
  drinkId: string,
  value: RatingFormValue,
  user: User,
  sessionId?: string | null,
): Promise<SaveRatingResult> => {
  if (!value.rating || !value.score) {
    throw new Error('Uzupełnij wymagane pola oceny przed zapisaniem.');
  }

  await ensureUserProfile(user);

  const dbMode: 'simple' | 'pro' = value.rating.mode === 'pro' ? 'pro' : 'simple';
  const details = buildRatingDetails(value);

  // Max 1 ocena per (user_id, drink_id): aktualizujemy istniejącą zamiast duplikować
  const { data: existing, error: lookupError } = await supabase
    .from('ratings')
    .select('id, session_id')
    .eq('user_id', user.id)
    .eq('drink_id', drinkId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (lookupError) {
    throw new Error(`Nie udało się sprawdzić istniejącej oceny: ${lookupError.message}`);
  }

  if (existing) {
    const patch: Record<string, unknown> = {
      mode: dbMode,
      normalized_score: value.score.normalizedScore,
      details,
      comment: value.comment.trim() || null,
    };

    if (sessionId) {
      patch.session_id = sessionId;
    }

    if (value.tastedAt && /^\d{4}-\d{2}-\d{2}$/.test(value.tastedAt)) {
      const parsedDate = new Date(`${value.tastedAt}T12:00:00`);
      if (!Number.isNaN(parsedDate.getTime())) {
        patch.created_at = parsedDate.toISOString();
      }
    }

    const { data: updatedRows, error: updateError } = await supabase
      .from('ratings')
      .update(patch)
      .eq('id', existing.id)
      .eq('user_id', user.id)
      .select('id');

    if (updateError) {
      throw new Error(`Nie udało się zaktualizować oceny: ${updateError.message}`);
    }
    if (!updatedRows || updatedRows.length === 0) {
      throw new Error('Nie udało się zaktualizować istniejącej oceny.');
    }

    return { id: String(existing.id), updated: true };
  }

  const insertPayload: Record<string, unknown> = {
    user_id: user.id,
    drink_id: drinkId,
    session_id: sessionId ?? null,
    mode: dbMode,
    normalized_score: value.score.normalizedScore,
    details,
    comment: value.comment.trim() || null,
  };

  if (value.tastedAt && /^\d{4}-\d{2}-\d{2}$/.test(value.tastedAt)) {
    const parsedDate = new Date(`${value.tastedAt}T12:00:00`);
    if (!Number.isNaN(parsedDate.getTime())) {
      insertPayload.created_at = parsedDate.toISOString();
    }
  }

  const { data: inserted, error } = await supabase
    .from('ratings')
    .insert(insertPayload)
    .select('id')
    .single();

  if (error || !inserted) {
    throw new Error(`Nie udało się zapisać oceny: ${error?.message ?? 'brak danych'}`);
  }

  return { id: String(inserted.id), updated: false };
};

export const updateRating = async (
  ratingId: string,
  value: RatingFormValue,
  user?: User,
): Promise<void> => {
  if (!value.rating || !value.score) {
    throw new Error('Uzupełnij wymagane pola oceny przed zapisaniem.');
  }

  let userId = user?.id;
  if (!userId) {
    const { data, error: userErr } = await supabase.auth.getUser();
    if (userErr || !data.user) {
      throw new Error('Musisz być zalogowany, aby edytować ocenę.');
    }
    userId = data.user.id;
  }

  const dbMode: 'simple' | 'pro' = value.rating.mode === 'pro' ? 'pro' : 'simple';
  const details = buildRatingDetails(value);

  const patch: Record<string, unknown> = {
    mode: dbMode,
    normalized_score: value.score.normalizedScore,
    details,
    comment: value.comment.trim() || null,
  };

  if (value.tastedAt && /^\d{4}-\d{2}-\d{2}$/.test(value.tastedAt)) {
    const parsedDate = new Date(`${value.tastedAt}T12:00:00`);
    if (!Number.isNaN(parsedDate.getTime())) {
      patch.created_at = parsedDate.toISOString();
    }
  }

  const { data, error } = await supabase
    .from('ratings')
    .update(patch)
    .eq('id', ratingId)
    .eq('user_id', userId)
    .select('id');

  if (error) {
    throw new Error(`Nie udało się zaktualizować oceny: ${error.message}`);
  }
  if (!data || data.length === 0) {
    throw new Error('Nie udało się zaktualizować oceny (brak uprawnień lub ocena nie istnieje).');
  }
};

export const updateRatingDate = async (
  ratingId: string,
  tastedAt: string,
  user?: User,
): Promise<string> => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tastedAt)) {
    throw new Error('Nieprawidłowy format daty.');
  }
  const parsedDate = new Date(`${tastedAt}T12:00:00`);
  if (Number.isNaN(parsedDate.getTime())) {
    throw new Error('Nieprawidłowa data.');
  }

  let userId = user?.id;
  if (!userId) {
    const { data, error: userErr } = await supabase.auth.getUser();
    if (userErr || !data.user) {
      throw new Error('Musisz być zalogowany, aby zmienić datę oceny.');
    }
    userId = data.user.id;
  }

  const nextIso = parsedDate.toISOString();
  const { data, error } = await supabase
    .from('ratings')
    .update({ created_at: nextIso })
    .eq('id', ratingId)
    .eq('user_id', userId)
    .select('id, created_at')
    .maybeSingle();

  if (error) {
    throw new Error(`Nie udało się zmienić daty oceny: ${error.message}`);
  }
  if (!data) {
    throw new Error('Nie udało się zmienić daty oceny (brak uprawnień lub ocena nie istnieje).');
  }

  return String(data.created_at);
};

export const deleteRating = async (ratingId: string, user?: User): Promise<void> => {
  let userId = user?.id;
  if (!userId) {
    const { data, error: userErr } = await supabase.auth.getUser();
    if (userErr || !data.user) {
      throw new Error('Musisz być zalogowany, aby usunąć ocenę.');
    }
    userId = data.user.id;
  }

  const { data, error } = await supabase
    .from('ratings')
    .delete()
    .eq('id', ratingId)
    .eq('user_id', userId)
    .select('id');

  if (error) {
    throw new Error(`Nie udało się usunąć oceny: ${error.message}`);
  }
  if (!data || data.length === 0) {
    throw new Error('Nie udało się usunąć oceny (brak uprawnień lub ocena już nie istnieje).');
  }
};
