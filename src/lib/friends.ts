import type { User } from '@supabase/supabase-js';
import { ensureUserProfile } from './profile';
import { fetchUserRatings, type RatingRecord } from './ratings';
import { supabase } from './supabase';

export type FriendshipStatus = 'pending' | 'accepted';

export interface PublicProfile {
  id: string;
  username: string;
  avatar_url: string | null;
  bio: string | null;
}

export interface FriendshipRecord {
  id: string;
  requester_id: string;
  addressee_id: string;
  status: FriendshipStatus;
  created_at: string;
  /** Profil drugiej osoby w relacji (bez adresu e-mail). */
  friend: PublicProfile;
}

export interface FriendshipsBundle {
  friends: FriendshipRecord[];
  incoming: FriendshipRecord[];
  outgoing: FriendshipRecord[];
}

interface RawFriendshipRow {
  id: string;
  requester_id: string;
  addressee_id: string;
  status: string;
  created_at: string;
}

const PUBLIC_PROFILE_COLUMNS = 'id, username, avatar_url, bio';

const resolveCurrentUser = async (provided?: User): Promise<User> => {
  if (provided) return provided;
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    throw new Error('Musisz być zalogowany, aby korzystać z listy znajomych.');
  }
  return data.user;
};

/** Wyszukuje użytkowników po `username` (wykluczając aktualnie zalogowanego użytkownika). */
export const searchProfiles = async (
  query: string,
  user?: User,
): Promise<PublicProfile[]> => {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  const currentUser = await resolveCurrentUser(user);

  const { data, error } = await supabase
    .from('profiles')
    .select(PUBLIC_PROFILE_COLUMNS)
    .ilike('username', `%${trimmed}%`)
    .neq('id', currentUser.id)
    .order('username', { ascending: true })
    .limit(20);

  if (error) {
    throw new Error(`Nie udało się wyszukać użytkowników: ${error.message}`);
  }

  return (data ?? []) as PublicProfile[];
};

/** Pobiera wszystkie relacje zalogowanego użytkownika wraz z profilami drugich osób. */
export const fetchFriendships = async (user?: User): Promise<FriendshipsBundle> => {
  const currentUser = await resolveCurrentUser(user);

  const { data, error } = await supabase
    .from('friendships')
    .select('id, requester_id, addressee_id, status, created_at')
    .or(`requester_id.eq.${currentUser.id},addressee_id.eq.${currentUser.id}`)
    .order('created_at', { ascending: false });

  if (error) {
    throw new Error(`Nie udało się pobrać listy znajomych: ${error.message}`);
  }

  const rows = (data ?? []) as RawFriendshipRow[];
  if (rows.length === 0) {
    return { friends: [], incoming: [], outgoing: [] };
  }

  const otherIds = Array.from(
    new Set(
      rows.map((row) =>
        row.requester_id === currentUser.id ? row.addressee_id : row.requester_id,
      ),
    ),
  );

  const { data: profilesData, error: profilesError } = await supabase
    .from('profiles')
    .select(PUBLIC_PROFILE_COLUMNS)
    .in('id', otherIds);

  if (profilesError) {
    throw new Error(`Nie udało się pobrać profili znajomych: ${profilesError.message}`);
  }

  const profileById = new Map<string, PublicProfile>();
  for (const profile of (profilesData ?? []) as PublicProfile[]) {
    profileById.set(profile.id, profile);
  }

  const friends: FriendshipRecord[] = [];
  const incoming: FriendshipRecord[] = [];
  const outgoing: FriendshipRecord[] = [];

  for (const row of rows) {
    const otherId =
      row.requester_id === currentUser.id ? row.addressee_id : row.requester_id;
    const friend: PublicProfile = profileById.get(otherId) ?? {
      id: otherId,
      username: 'Użytkownik',
      avatar_url: null,
      bio: null,
    };

    const record: FriendshipRecord = {
      id: row.id,
      requester_id: row.requester_id,
      addressee_id: row.addressee_id,
      status: row.status === 'accepted' ? 'accepted' : 'pending',
      created_at: row.created_at,
      friend,
    };

    if (record.status === 'accepted') {
      friends.push(record);
    } else if (row.addressee_id === currentUser.id) {
      incoming.push(record);
    } else {
      outgoing.push(record);
    }
  }

  return { friends, incoming, outgoing };
};

/** Wysyła zaproszenie do znajomych w tabeli `friendships`. */
export const sendFriendRequest = async (
  addresseeId: string,
  user?: User,
): Promise<FriendshipRecord> => {
  const currentUser = await resolveCurrentUser(user);
  if (addresseeId === currentUser.id) {
    throw new Error('Nie możesz dodać samego siebie do znajomych.');
  }

  await ensureUserProfile(currentUser);

  const { data: existingRows, error: checkErr } = await supabase
    .from('friendships')
    .select('id, requester_id, addressee_id, status')
    .or(
      `and(requester_id.eq.${currentUser.id},addressee_id.eq.${addresseeId}),and(requester_id.eq.${addresseeId},addressee_id.eq.${currentUser.id})`,
    );

  if (checkErr) {
    throw new Error(`Nie udało się sprawdzić relacji: ${checkErr.message}`);
  }

  const existing = existingRows?.[0];
  if (existing) {
    if (existing.status === 'accepted') {
      throw new Error('Ten użytkownik jest już na Twojej liście znajomych.');
    }
    if (existing.addressee_id === currentUser.id) {
      throw new Error(
        'Ten użytkownik już wysłał Ci zaproszenie — zaakceptuj je poniżej.',
      );
    }
    throw new Error('Zaproszenie dla tego użytkownika zostało już wysłane.');
  }

  const { data, error } = await supabase
    .from('friendships')
    .insert({
      requester_id: currentUser.id,
      addressee_id: addresseeId,
      status: 'pending',
    })
    .select('id, requester_id, addressee_id, status, created_at')
    .single();

  if (error || !data) {
    throw new Error(
      `Nie udało się wysłać zaproszenia: ${error?.message ?? 'nieznany błąd'}`,
    );
  }

  const { data: profileData } = await supabase
    .from('profiles')
    .select(PUBLIC_PROFILE_COLUMNS)
    .eq('id', addresseeId)
    .maybeSingle();

  const row = data as RawFriendshipRow;
  return {
    id: row.id,
    requester_id: row.requester_id,
    addressee_id: row.addressee_id,
    status: 'pending',
    created_at: row.created_at,
    friend: (profileData as PublicProfile | null) ?? {
      id: addresseeId,
      username: 'Użytkownik',
      avatar_url: null,
      bio: null,
    },
  };
};

/** Akceptuje otrzymane zaproszenie (zmienia `status` na `'accepted'`). */
export const acceptFriendRequest = async (
  friendshipId: string,
  user?: User,
): Promise<void> => {
  const currentUser = await resolveCurrentUser(user);

  const { data, error } = await supabase
    .from('friendships')
    .update({ status: 'accepted' })
    .eq('id', friendshipId)
    .eq('addressee_id', currentUser.id)
    .select('id');

  if (error) {
    throw new Error(`Nie udało się zaakceptować zaproszenia: ${error.message}`);
  }
  if (!data || data.length === 0) {
    throw new Error('Nie udało się zaakceptować zaproszenia (brak uprawnień lub nie istnieje).');
  }
};

/** Odrzuca zaproszenie lub usuwa znajomego z tabeli `friendships`. */
export const removeFriendship = async (
  friendshipId: string,
  user?: User,
): Promise<void> => {
  const currentUser = await resolveCurrentUser(user);

  const { data, error } = await supabase
    .from('friendships')
    .delete()
    .eq('id', friendshipId)
    .or(`requester_id.eq.${currentUser.id},addressee_id.eq.${currentUser.id}`)
    .select('id');

  if (error) {
    throw new Error(`Nie udało się usunąć relacji: ${error.message}`);
  }
  if (!data || data.length === 0) {
    throw new Error('Nie udało się usunąć relacji (brak uprawnień lub już usunięta).');
  }
};

/** Pobiera ostatnie oceny danego znajomego połączone z tabelą `drinks`. */
export const fetchFriendRatings = async (
  friendUserId: string,
): Promise<RatingRecord[]> => fetchUserRatings(friendUserId);

export interface UserRatingStats {
  count: number;
  avgScore: number | null;
}

/** Pobiera liczbę ocen i średnią `normalized_score` dla listy ID użytkowników. */
export const fetchUsersRatingStats = async (
  userIds: readonly string[],
): Promise<Map<string, UserRatingStats>> => {
  const result = new Map<string, UserRatingStats>();
  if (userIds.length === 0) return result;

  const { data, error } = await supabase
    .from('ratings')
    .select('user_id, normalized_score')
    .in('user_id', [...userIds]);

  if (error) {
    throw new Error(`Nie udało się pobrać statystyk ocen znajomych: ${error.message}`);
  }

  const acc = new Map<string, { sum: number; count: number }>();
  for (const row of data ?? []) {
    const uid = String(row.user_id);
    const score = Number(row.normalized_score) || 0;
    const entry = acc.get(uid);
    if (entry) {
      entry.sum += score;
      entry.count += 1;
    } else {
      acc.set(uid, { sum: score, count: 1 });
    }
  }

  for (const uid of userIds) {
    const entry = acc.get(uid);
    if (entry && entry.count > 0) {
      result.set(uid, {
        count: entry.count,
        avgScore: Math.round((entry.sum / entry.count) * 10) / 10,
      });
    } else {
      result.set(uid, { count: 0, avgScore: null });
    }
  }

  return result;
};
