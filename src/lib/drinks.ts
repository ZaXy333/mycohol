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
 * Jednolity format nazwy trunku w UI:
 * - brak `brand` → `name`
 * - `name` już zaczyna się od `brand` (bez względu na wielkość liter) → `name`
 * - w przeciwnym razie → `${brand} ${name}`
 */
export const formatDrinkTitle = (drink: {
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

export const formatDrinkDisplayName = formatDrinkTitle;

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
  age: number | null;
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
  age?: number | null;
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
  age?: number | string | null;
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
  age: toOptionalNumber(row.age),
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

const DRINK_COLUMNS =
  'id, category, style, serving, country, brand, name, price, abv, age, image_url, created_by, created_at';

export const fetchDrinks = async (): Promise<DrinkRecord[]> => {
  const { data, error } = await supabase
    .from('drinks')
    .select(DRINK_COLUMNS)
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

  const category = input.category.trim();
  const payload = {
    category,
    style: input.style?.trim() || null,
    serving: input.serving?.trim() || null,
    country: input.country?.trim() || null,
    brand: input.brand?.trim() || null,
    name: input.name.trim(),
    price: input.price ?? null,
    abv: input.abv ?? null,
    age: category.toLowerCase() === 'whisky' ? (input.age ?? null) : null,
    created_by: user.id,
  };

  const { data, error } = await supabase
    .from('drinks')
    .insert(payload)
    .select(DRINK_COLUMNS)
    .single();

  if (error) {
    throw new Error(`Nie udało się dodać trunku: ${error.message}`);
  }

  return normalizeDrinkRow(data as RawDrinkRow);
};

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
  const category = input.category.trim();

  const payload = {
    category,
    style: input.style?.trim() || null,
    serving: input.serving?.trim() || null,
    country: input.country?.trim() || null,
    brand: input.brand?.trim() || null,
    name: input.name.trim(),
    price: input.price ?? null,
    abv: input.abv ?? null,
    age: category.toLowerCase() === 'whisky' ? (input.age ?? null) : null,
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

/** Szybki zapis ceny (również dla seedowanych butelek z `created_by === null`). */
export const updateDrinkPrice = async (
  drinkId: string,
  price: number | null,
): Promise<DrinkRecord> => {
  const normalizedPrice =
    typeof price === 'number' && Number.isFinite(price) && price >= 0 ? price : null;

  const { data, error } = await supabase
    .from('drinks')
    .update({ price: normalizedPrice })
    .eq('id', drinkId)
    .select(DRINK_COLUMNS)
    .maybeSingle();

  if (error) {
    throw new Error(`Nie udało się zapisać ceny: ${error.message}`);
  }
  if (!data) {
    throw new Error(
      'Nie udało się zapisać ceny (brak uprawnień lub polityki UPDATE RLS tabeli drinks).',
    );
  }

  return normalizeDrinkRow(data as RawDrinkRow);
};

export const makeDuplicatePairKey = (idA: string, idB: string): string =>
  idA < idB ? `${idA}::${idB}` : `${idB}::${idA}`;

export const fetchIgnoredDuplicatePairs = async (): Promise<Set<string>> => {
  const result = new Set<string>();
  const { data, error } = await supabase
    .from('ignored_duplicate_pairs')
    .select('*');

  if (error || !data) {
    return result;
  }

  for (const row of data as Array<Record<string, unknown>>) {
    const a =
      row.drink_a_id ?? row.drink_id_a ?? row.drink_id_1 ?? row.first_drink_id;
    const b =
      row.drink_b_id ?? row.drink_id_b ?? row.drink_id_2 ?? row.second_drink_id;
    if (typeof a === 'string' && typeof b === 'string' && a && b) {
      result.add(makeDuplicatePairKey(a, b));
    }
  }

  return result;
};

export const ignoreDuplicatePair = async (
  idA: string,
  idB: string,
): Promise<void> => {
  if (!idA || !idB || idA === idB) return;
  const [minId, maxId] = idA < idB ? [idA, idB] : [idB, idA];

  const candidatePayloads: Array<Record<string, unknown>> = [
    { drink_a_id: minId, drink_b_id: maxId },
    { drink_id_a: minId, drink_id_b: maxId },
    { drink_id_1: minId, drink_id_2: maxId },
  ];

  let lastError: string | null = null;
  for (const payload of candidatePayloads) {
    const { error } = await supabase
      .from('ignored_duplicate_pairs')
      .insert(payload);

    if (!error || error.code === '23505') {
      return;
    }

    lastError = error.message;
    const isColumnError =
      error.code === '42703' ||
      error.code === 'PGRST204' ||
      error.message.toLowerCase().includes('column');
    if (!isColumnError) {
      break;
    }
  }

  throw new Error(
    `Nie udało się zapisać ignorowanej pary duplikatów: ${lastError ?? 'nieznany błąd'}`,
  );
};

export interface MergeResolvedFields {
  brand?: string | null;
  name?: string;
  style?: string | null;
  country?: string | null;
  age?: number | null;
  abv?: number | null;
  price?: number | null;
  image_url?: string | null;
}

/**
 * Bezpiecznie scala dwa trunki:
 * 1. Przenosi WSZYSTKIE `ratings` z `deleteId` na `keepId` (żadna ocena nie ginie).
 * 2. Przenosi `session_drinks`, `tasting_sessions` i `user_bar` (bez duplikatów kluczy).
 * 3. Uzupełnia puste pola w `keepId` wartościami z `deleteId` oraz stosuje rozstrzygnięte sprzeczności.
 * 4. Usuwa rekord `deleteId` z `drinks`.
 */
export const mergeDrinks = async (
  keepId: string,
  deleteId: string,
  resolvedFields?: MergeResolvedFields,
): Promise<DrinkRecord> => {
  if (!keepId || !deleteId || keepId === deleteId) {
    throw new Error('Wybierz dwa różne trunki do scalenia.');
  }

  const [keepRes, deleteRes] = await Promise.all([
    supabase.from('drinks').select(DRINK_COLUMNS).eq('id', keepId).single(),
    supabase.from('drinks').select(DRINK_COLUMNS).eq('id', deleteId).single(),
  ]);

  if (keepRes.error || !keepRes.data) {
    throw new Error(
      `Nie znaleziono docelowego trunku: ${keepRes.error?.message ?? 'brak danych'}`,
    );
  }
  if (deleteRes.error || !deleteRes.data) {
    throw new Error(
      `Nie znaleziono scalanej pozycji: ${deleteRes.error?.message ?? 'brak danych'}`,
    );
  }

  const keepDrink = normalizeDrinkRow(keepRes.data as RawDrinkRow);
  const deleteDrink = normalizeDrinkRow(deleteRes.data as RawDrinkRow);

  // 1. Przeniesienie WSZYSTKICH ratings z deleteId na keepId (bez usuwania żadnej oceny)
  const { error: moveRatingsErr } = await supabase
    .from('ratings')
    .update({ drink_id: keepId })
    .eq('drink_id', deleteId);

  if (moveRatingsErr) {
    throw new Error(`Nie udało się przenieść ocen: ${moveRatingsErr.message}`);
  }

  // 2. Przeniesienie session_drinks (z pominięciem duplikatów w tej samej sesji)
  const [keepSdRes, deleteSdRes] = await Promise.all([
    supabase.from('session_drinks').select('session_id').eq('drink_id', keepId),
    supabase.from('session_drinks').select('id, session_id').eq('drink_id', deleteId),
  ]);

  if (!keepSdRes.error && !deleteSdRes.error) {
    const existingSessions = new Set(
      ((keepSdRes.data ?? []) as Array<{ session_id: string }>).map(
        (s) => s.session_id,
      ),
    );
    for (const row of (deleteSdRes.data ?? []) as Array<{
      id: string;
      session_id: string;
    }>) {
      if (existingSessions.has(row.session_id)) {
        const { error } = await supabase
          .from('session_drinks')
          .delete()
          .eq('id', row.id);
        if (error) {
          throw new Error(
            `Nie udało się usunąć zduplikowanej pozycji w sesji: ${error.message}`,
          );
        }
      } else {
        const { error } = await supabase
          .from('session_drinks')
          .update({ drink_id: keepId })
          .eq('id', row.id);
        if (error) {
          throw new Error(
            `Nie udało się przenieść trunku w sesji: ${error.message}`,
          );
        }
        existingSessions.add(row.session_id);
      }
    }
  }

  // Aktualizacja starszego FK tasting_sessions.drink_id (best-effort)
  await supabase
    .from('tasting_sessions')
    .update({ drink_id: keepId })
    .eq('drink_id', deleteId);

  // 3. Przeniesienie user_bar (z pominięciem duplikatów)
  const [keepBarRes, deleteBarRes] = await Promise.all([
    supabase.from('user_bar').select('user_id').eq('drink_id', keepId),
    supabase.from('user_bar').select('user_id').eq('drink_id', deleteId),
  ]);

  if (!keepBarRes.error && !deleteBarRes.error) {
    const barUsers = new Set(
      ((keepBarRes.data ?? []) as Array<{ user_id: string }>).map(
        (b) => b.user_id,
      ),
    );
    for (const row of (deleteBarRes.data ?? []) as Array<{ user_id: string }>) {
      if (barUsers.has(row.user_id)) {
        await supabase
          .from('user_bar')
          .delete()
          .eq('user_id', row.user_id)
          .eq('drink_id', deleteId);
      } else {
        await supabase
          .from('user_bar')
          .update({ drink_id: keepId })
          .eq('user_id', row.user_id)
          .eq('drink_id', deleteId);
        barUsers.add(row.user_id);
      }
    }
  }

  // 4. Uzupełnienie pustych pól + zastosowanie wyborów z rozstrzygniętych sprzeczności
  const fillPatch: Record<string, unknown> = {};
  if (keepDrink.price === null && deleteDrink.price !== null) {
    fillPatch.price = deleteDrink.price;
  }
  if (keepDrink.abv === null && deleteDrink.abv !== null) {
    fillPatch.abv = deleteDrink.abv;
  }
  if (keepDrink.age === null && deleteDrink.age !== null) {
    fillPatch.age = deleteDrink.age;
  }
  if (!keepDrink.style && deleteDrink.style) {
    fillPatch.style = deleteDrink.style;
  }
  if (!keepDrink.country && deleteDrink.country) {
    fillPatch.country = deleteDrink.country;
  }
  if (!keepDrink.brand && deleteDrink.brand) {
    fillPatch.brand = deleteDrink.brand;
  }
  if (!keepDrink.image_url && deleteDrink.image_url) {
    fillPatch.image_url = deleteDrink.image_url;
  }

  if (resolvedFields) {
    if (resolvedFields.brand !== undefined) fillPatch.brand = resolvedFields.brand;
    if (resolvedFields.name !== undefined && resolvedFields.name.trim()) {
      fillPatch.name = resolvedFields.name.trim();
    }
    if (resolvedFields.style !== undefined) fillPatch.style = resolvedFields.style;
    if (resolvedFields.country !== undefined) {
      fillPatch.country = resolvedFields.country;
    }
    if (resolvedFields.age !== undefined) fillPatch.age = resolvedFields.age;
    if (resolvedFields.abv !== undefined) fillPatch.abv = resolvedFields.abv;
    if (resolvedFields.price !== undefined) fillPatch.price = resolvedFields.price;
    if (resolvedFields.image_url !== undefined) {
      fillPatch.image_url = resolvedFields.image_url;
    }
  }

  let mergedDrink = keepDrink;
  if (Object.keys(fillPatch).length > 0) {
    const { data: updatedKeep, error: fillErr } = await supabase
      .from('drinks')
      .update(fillPatch)
      .eq('id', keepId)
      .select(DRINK_COLUMNS)
      .maybeSingle();

    if (fillErr) {
      throw new Error(
        `Nie udało się uzupełnić danych docelowego trunku: ${fillErr.message}`,
      );
    }
    if (updatedKeep) {
      mergedDrink = normalizeDrinkRow(updatedKeep as RawDrinkRow);
    }
  }

  // 5. Usunięcie scalonego duplikatu z drinks
  const { error: deleteErr } = await supabase
    .from('drinks')
    .delete()
    .eq('id', deleteId);

  if (deleteErr) {
    throw new Error(
      `Przeniesiono powiązania, ale nie udało się usunąć duplikatu: ${deleteErr.message}`,
    );
  }

  return mergedDrink;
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
  const { rating, score, notes, servingStyle, glassware, wouldBuyAgain } = value;
  if (!rating || !score) return {};

  const extraDetails: Record<string, unknown> = {};
  if (servingStyle) extraDetails.serving_style = servingStyle;
  if (glassware) extraDetails.glassware = glassware;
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
