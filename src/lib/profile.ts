import type { User } from '@supabase/supabase-js';
import { supabase } from './supabase';

export interface ProfileRecord {
  id: string;
  username: string;
  avatar_url: string | null;
  bio: string | null;
  created_at: string;
}

export interface ProfileUpdateInput {
  username: string;
  bio: string | null;
  avatar_url: string | null;
}

const PROFILE_COLUMNS = 'id, username, avatar_url, bio, created_at';

const deriveBaseUsername = (user: User): string =>
  user.email
    ?.split('@')[0]
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 24) || `user_${user.id.slice(0, 8)}`;

/**
 * Pobiera profil zalogowanego użytkownika lub tworzy go, jeśli jeszcze nie istnieje.
 */
export const fetchOrCreateProfile = async (user: User): Promise<ProfileRecord> => {
  const { data: existing, error: selectError } = await supabase
    .from('profiles')
    .select(PROFILE_COLUMNS)
    .eq('id', user.id)
    .maybeSingle();

  if (selectError) {
    throw new Error(`Nie udało się pobrać profilu użytkownika: ${selectError.message}`);
  }
  if (existing) {
    return existing as ProfileRecord;
  }

  const baseUsername = deriveBaseUsername(user);
  const { data: created, error: insertError } = await supabase
    .from('profiles')
    .insert({ id: user.id, username: baseUsername })
    .select(PROFILE_COLUMNS)
    .single();

  if (!insertError && created) {
    return created as ProfileRecord;
  }

  if (insertError?.code === '23505') {
    const fallbackUsername = `${baseUsername.slice(0, 18)}_${user.id.slice(0, 6)}`;
    const { data: retryData, error: retryError } = await supabase
      .from('profiles')
      .insert({ id: user.id, username: fallbackUsername })
      .select(PROFILE_COLUMNS)
      .single();

    if (!retryError && retryData) {
      return retryData as ProfileRecord;
    }

    // Jeśli profil powstał równolegle (np. przez trigger), spróbuj odczytać go ponownie
    const { data: refetched } = await supabase
      .from('profiles')
      .select(PROFILE_COLUMNS)
      .eq('id', user.id)
      .maybeSingle();

    if (refetched) {
      return refetched as ProfileRecord;
    }

    throw new Error(
      `Nie udało się utworzyć profilu użytkownika: ${retryError?.message ?? insertError.message}`,
    );
  }

  throw new Error(
    `Nie udało się utworzyć profilu użytkownika: ${insertError?.message ?? 'nieznany błąd'}`,
  );
};

export const ensureUserProfile = async (user: User): Promise<void> => {
  await fetchOrCreateProfile(user);
};

export const updateUserProfile = async (
  userId: string,
  input: ProfileUpdateInput,
): Promise<ProfileRecord> => {
  const username = input.username.trim();
  if (!username) {
    throw new Error('Nazwa użytkownika nie może być pusta.');
  }

  const { data, error } = await supabase
    .from('profiles')
    .update({
      username,
      bio: input.bio?.trim() || null,
      avatar_url: input.avatar_url?.trim() || null,
    })
    .eq('id', userId)
    .select(PROFILE_COLUMNS)
    .single();

  if (error) {
    if (error.code === '23505') {
      throw new Error('Ta nazwa użytkownika jest już zajęta. Wybierz inną.');
    }
    throw new Error(`Nie udało się zapisać profilu: ${error.message}`);
  }

  return data as ProfileRecord;
};
