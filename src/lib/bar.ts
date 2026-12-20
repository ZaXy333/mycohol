import type { User } from '@supabase/supabase-js';
import type { DrinkRecord } from './drinks';
import { ensureUserProfile } from './profile';
import { supabase } from './supabase';

export type BarStatus = 'in_bar' | 'finished' | 'wishlist';

export const BAR_STATUS_OPTIONS: ReadonlyArray<{ value: BarStatus; label: string }> = [
  { value: 'in_bar', label: 'Mam w barku' },
  { value: 'wishlist', label: 'Chcę spróbować' },
];

export const getBarStatusLabel = (status: BarStatus): string => {
  const found = BAR_STATUS_OPTIONS.find((opt) => opt.value === status);
  return found ? found.label : status;
};

export interface BarItemRecord {
  user_id: string;
  drink_id: string;
  status: BarStatus;
  created_at: string | null;
  drink: DrinkRecord | null;
}

interface RawDrinkJoin {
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

interface RawBarRow {
  user_id: string;
  drink_id: string;
  status: string;
  created_at?: string | null;
  added_at?: string | null;
  drink: RawDrinkJoin | RawDrinkJoin[] | null;
}

const BAR_SELECT = `
  *,
  drink:drinks (
    id,
    category,
    style,
    serving,
    country,
    brand,
    name,
    price,
    abv,
    age,
    image_url,
    created_by,
    created_at
  )
`;

const unwrapSingle = <T,>(value: T | T[] | null | undefined): T | null => {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
};

const toOptionalNumber = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const normalizeStatus = (raw: string): BarStatus => {
  if (raw === 'finished' || raw === 'wishlist' || raw === 'in_bar') {
    return raw;
  }
  return 'in_bar';
};

const normalizeBarRow = (row: RawBarRow): BarItemRecord => {
  const rawDrink = unwrapSingle(row.drink);
  const drink: DrinkRecord | null = rawDrink
    ? {
        id: rawDrink.id,
        category: rawDrink.category,
        style: rawDrink.style,
        serving: rawDrink.serving,
        country: rawDrink.country,
        brand: rawDrink.brand,
        name: rawDrink.name,
        price: toOptionalNumber(rawDrink.price),
        abv: toOptionalNumber(rawDrink.abv),
        age: toOptionalNumber(rawDrink.age),
        image_url: rawDrink.image_url,
        created_by: rawDrink.created_by,
        created_at: rawDrink.created_at,
      }
    : null;

  return {
    user_id: row.user_id,
    drink_id: row.drink_id,
    status: normalizeStatus(row.status),
    created_at: row.created_at ?? row.added_at ?? null,
    drink,
  };
};

const resolveCurrentUser = async (provided?: User): Promise<User> => {
  if (provided) return provided;
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    throw new Error('Musisz być zalogowany, aby zarządzać swoim barkiem.');
  }
  return data.user;
};

export const fetchMyBar = async (user?: User): Promise<BarItemRecord[]> => {
  const currentUser = await resolveCurrentUser(user);

  const { data, error } = await supabase
    .from('user_bar')
    .select(BAR_SELECT)
    .eq('user_id', currentUser.id);

  if (error) {
    throw new Error(`Nie udało się pobrać zawartości barku: ${error.message}`);
  }

  return ((data ?? []) as RawBarRow[])
    .map(normalizeBarRow)
    .sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''));
};

export const addToBar = async (
  drinkId: string,
  status: BarStatus = 'in_bar',
  user?: User,
): Promise<BarItemRecord> => {
  const currentUser = await resolveCurrentUser(user);
  await ensureUserProfile(currentUser);

  const { data, error } = await supabase
    .from('user_bar')
    .upsert(
      {
        user_id: currentUser.id,
        drink_id: drinkId,
        status,
      },
      { onConflict: 'user_id,drink_id' },
    )
    .select(BAR_SELECT)
    .single();

  if (error) {
    throw new Error(`Nie udało się dodać trunku do barku: ${error.message}`);
  }

  return normalizeBarRow(data as RawBarRow);
};

export const removeFromBar = async (drinkId: string, user?: User): Promise<void> => {
  const currentUser = await resolveCurrentUser(user);

  const { error } = await supabase
    .from('user_bar')
    .delete()
    .eq('user_id', currentUser.id)
    .eq('drink_id', drinkId);

  if (error) {
    throw new Error(`Nie udało się usunąć trunku z barku: ${error.message}`);
  }
};

export const updateBarStatus = async (
  drinkId: string,
  status: BarStatus,
  user?: User,
): Promise<BarItemRecord> => {
  const currentUser = await resolveCurrentUser(user);

  const { data, error } = await supabase
    .from('user_bar')
    .update({ status })
    .eq('user_id', currentUser.id)
    .eq('drink_id', drinkId)
    .select(BAR_SELECT)
    .single();

  if (error) {
    throw new Error(`Nie udało się zaktualizować statusu w barku: ${error.message}`);
  }

  return normalizeBarRow(data as RawBarRow);
};
