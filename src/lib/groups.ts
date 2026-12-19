import type { User } from '@supabase/supabase-js';
import type { DrinkRecord } from './drinks';
import { ensureUserProfile } from './profile';
import { supabase } from './supabase';

export interface GroupMemberRecord {
  group_id: string;
  user_id: string;
  joined_at: string;
  username: string;
  avatar_url: string | null;
}

export interface GroupRecord {
  id: string;
  name: string;
  invite_code: string;
  created_by: string | null;
  created_at: string;
  members: GroupMemberRecord[];
  memberCount: number;
}

export interface SessionRatingRecord {
  id: string;
  user_id: string;
  drink_id: string;
  session_id: string;
  mode: 'simple' | 'pro';
  normalized_score: number;
  details: Record<string, unknown>;
  comment: string | null;
  created_at: string;
  username: string;
  avatar_url: string | null;
}

export interface TastingSessionRecord {
  id: string;
  group_id: string;
  drink_id: string;
  title: string | null;
  notes: string | null;
  tasted_at: string;
  created_by: string | null;
  created_at: string;
  drink: DrinkRecord | null;
  author_username: string | null;
  ratings: SessionRatingRecord[];
}

export interface GroupDetails {
  group: GroupRecord;
  members: GroupMemberRecord[];
  sessions: TastingSessionRecord[];
}

export interface NewSessionInput {
  groupId: string;
  drinkId: string;
  title?: string;
  notes?: string;
  tastedAt?: string;
}

export interface UpdateSessionInput {
  title?: string;
  notes?: string;
  tastedAt?: string;
  drinkId?: string;
}

interface RawProfileJoin {
  id: string;
  username: string;
  avatar_url: string | null;
}

interface RawMemberRow {
  group_id: string;
  user_id: string;
  joined_at: string;
  profile: RawProfileJoin | RawProfileJoin[] | null;
}

interface RawGroupRow {
  id: string;
  name: string;
  invite_code: string;
  created_by: string | null;
  created_at: string;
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
  image_url: string | null;
  created_by: string | null;
  created_at: string;
}

interface RawSessionRow {
  id: string;
  group_id: string;
  drink_id: string;
  title: string | null;
  notes: string | null;
  tasted_at: string;
  created_by: string | null;
  created_at: string;
  drink: RawDrinkJoin | RawDrinkJoin[] | null;
  author: RawProfileJoin | RawProfileJoin[] | null;
}

interface RawSessionRatingRow {
  id: string;
  user_id: string;
  drink_id: string;
  session_id: string;
  mode: 'simple' | 'pro';
  normalized_score: number | string;
  details: Record<string, unknown> | null;
  comment: string | null;
  created_at: string;
  author: RawProfileJoin | RawProfileJoin[] | null;
}

const unwrapSingle = <T,>(value: T | T[] | null | undefined): T | null => {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
};

const toOptionalNumber = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const normalizeDrink = (raw: RawDrinkJoin | null): DrinkRecord | null => {
  if (!raw) return null;
  return {
    id: raw.id,
    category: raw.category,
    style: raw.style,
    serving: raw.serving,
    country: raw.country,
    brand: raw.brand,
    name: raw.name,
    price: toOptionalNumber(raw.price),
    abv: toOptionalNumber(raw.abv),
    image_url: raw.image_url,
    created_by: raw.created_by,
    created_at: raw.created_at,
  };
};

const resolveCurrentUser = async (provided?: User): Promise<User> => {
  if (provided) return provided;
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    throw new Error('Musisz być zalogowany, aby korzystać z grup.');
  }
  return data.user;
};

const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const generateInviteCode = (length = 6): string => {
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => INVITE_ALPHABET[b % INVITE_ALPHABET.length]).join('');
};

export const normalizeInviteCode = (raw: string): string =>
  raw.trim().toUpperCase().replace(/\s+/g, '');

export const buildInviteLink = (inviteCode: string): string => {
  const url = new URL(window.location.origin + window.location.pathname);
  url.searchParams.set('join', inviteCode);
  return url.toString();
};

const mapMembers = (rows: RawMemberRow[]): GroupMemberRecord[] =>
  rows.map((row) => {
    const profile = unwrapSingle(row.profile);
    return {
      group_id: row.group_id,
      user_id: row.user_id,
      joined_at: row.joined_at,
      username: profile?.username ?? 'Użytkownik',
      avatar_url: profile?.avatar_url ?? null,
    };
  });

/** Pobiera grupy, do których należy zalogowany użytkownik (z listą i liczbą członków). */
export const fetchMyGroups = async (user?: User): Promise<GroupRecord[]> => {
  const currentUser = await resolveCurrentUser(user);

  const { data: myMemberships, error: myErr } = await supabase
    .from('group_members')
    .select('group_id')
    .eq('user_id', currentUser.id);

  if (myErr) {
    throw new Error(`Nie udało się pobrać listy grup: ${myErr.message}`);
  }

  const groupIds = (myMemberships ?? []).map((row) => row.group_id as string);
  if (groupIds.length === 0) return [];

  const [groupsRes, membersRes] = await Promise.all([
    supabase
      .from('groups')
      .select('id, name, invite_code, created_by, created_at')
      .in('id', groupIds)
      .order('created_at', { ascending: false }),
    supabase
      .from('group_members')
      .select('group_id, user_id, joined_at, profile:profiles(id, username, avatar_url)')
      .in('group_id', groupIds)
      .order('joined_at', { ascending: true }),
  ]);

  if (groupsRes.error) {
    throw new Error(`Nie udało się pobrać szczegółów grup: ${groupsRes.error.message}`);
  }
  if (membersRes.error) {
    throw new Error(`Nie udało się pobrać członków grup: ${membersRes.error.message}`);
  }

  const membersByGroup = new Map<string, GroupMemberRecord[]>();
  for (const member of mapMembers((membersRes.data ?? []) as RawMemberRow[])) {
    const existing = membersByGroup.get(member.group_id);
    if (existing) existing.push(member);
    else membersByGroup.set(member.group_id, [member]);
  }

  return ((groupsRes.data ?? []) as RawGroupRow[]).map((group) => {
    const members = membersByGroup.get(group.id) ?? [];
    return {
      ...group,
      members,
      memberCount: members.length,
    };
  });
};

/** Tworzy grupę z losowym `invite_code` i od razu dodaje twórcę do `group_members`. */
export const createGroup = async (name: string, user?: User): Promise<GroupRecord> => {
  const trimmedName = name.trim();
  if (!trimmedName) {
    throw new Error('Podaj nazwę grupy.');
  }

  const currentUser = await resolveCurrentUser(user);
  await ensureUserProfile(currentUser);

  let createdGroup: RawGroupRow | null = null;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const inviteCode = generateInviteCode(6);
    const { data, error } = await supabase
      .from('groups')
      .insert({
        name: trimmedName,
        invite_code: inviteCode,
        created_by: currentUser.id,
      })
      .select('id, name, invite_code, created_by, created_at')
      .single();

    if (!error && data) {
      createdGroup = data as RawGroupRow;
      break;
    }
    if (error?.code !== '23505') {
      throw new Error(`Nie udało się utworzyć grupy: ${error?.message ?? 'nieznany błąd'}`);
    }
  }

  if (!createdGroup) {
    throw new Error(
      'Nie udało się wygenerować unikalnego kodu zaproszenia. Spróbuj ponownie.',
    );
  }

  const { error: memberErr } = await supabase.from('group_members').insert({
    group_id: createdGroup.id,
    user_id: currentUser.id,
  });

  if (memberErr && memberErr.code !== '23505') {
    throw new Error(
      `Utworzono grupę, ale nie udało się dodać członkostwa: ${memberErr.message}`,
    );
  }

  const myGroups = await fetchMyGroups(currentUser);
  const full = myGroups.find((g) => g.id === createdGroup.id);
  if (full) return full;

  return {
    ...createdGroup,
    members: [],
    memberCount: 1,
  };
};

/** Szuka grupy po `invite_code` (bez względu na wielkość liter) i dodaje użytkownika do `group_members`. */
export const joinGroupByCode = async (
  inviteCode: string,
  user?: User,
): Promise<{ group: GroupRecord; alreadyMember: boolean }> => {
  const code = normalizeInviteCode(inviteCode);
  if (!code) {
    throw new Error('Wpisz kod zaproszenia.');
  }

  const currentUser = await resolveCurrentUser(user);
  await ensureUserProfile(currentUser);

  const { data: groupRow, error: findError } = await supabase
    .from('groups')
    .select('id, name, invite_code, created_by, created_at')
    .ilike('invite_code', code)
    .maybeSingle();

  if (findError) {
    throw new Error(`Nie udało się sprawdzić kodu zaproszenia: ${findError.message}`);
  }
  if (!groupRow) {
    throw new Error('Nie znaleziono grupy o podanym kodzie zaproszenia.');
  }

  const { error: joinError } = await supabase.from('group_members').insert({
    group_id: groupRow.id,
    user_id: currentUser.id,
  });

  let alreadyMember = false;
  if (joinError) {
    if (joinError.code === '23505') {
      alreadyMember = true;
    } else {
      throw new Error(`Nie udało się dołączyć do grupy: ${joinError.message}`);
    }
  }

  const myGroups = await fetchMyGroups(currentUser);
  const full = myGroups.find((g) => g.id === groupRow.id);
  return {
    group: full ?? { ...(groupRow as RawGroupRow), members: [], memberCount: 1 },
    alreadyMember,
  };
};

export const leaveGroup = async (groupId: string, userId: string): Promise<void> => {
  const { error } = await supabase
    .from('group_members')
    .delete()
    .eq('group_id', groupId)
    .eq('user_id', userId);

  if (error) {
    throw new Error(`Nie udało się opuścić grupy: ${error.message}`);
  }
};

const SESSION_SELECT = `
  id,
  group_id,
  drink_id,
  title,
  notes,
  tasted_at,
  created_by,
  created_at,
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
    image_url,
    created_by,
    created_at
  ),
  author:profiles (
    id,
    username,
    avatar_url
  )
`;

/** Pobiera szczegóły grupy: członków (`profiles`) oraz sesje (`tasting_sessions`) z `drinks` i `ratings`. */
export const fetchGroupDetails = async (groupId: string): Promise<GroupDetails> => {
  const [groupRes, membersRes, sessionsRes] = await Promise.all([
    supabase
      .from('groups')
      .select('id, name, invite_code, created_by, created_at')
      .eq('id', groupId)
      .single(),
    supabase
      .from('group_members')
      .select('group_id, user_id, joined_at, profile:profiles(id, username, avatar_url)')
      .eq('group_id', groupId)
      .order('joined_at', { ascending: true }),
    supabase
      .from('tasting_sessions')
      .select(SESSION_SELECT)
      .eq('group_id', groupId)
      .order('tasted_at', { ascending: false })
      .order('created_at', { ascending: false }),
  ]);

  if (groupRes.error || !groupRes.data) {
    throw new Error(
      `Nie udało się pobrać grupy: ${groupRes.error?.message ?? 'brak danych'}`,
    );
  }
  if (membersRes.error) {
    throw new Error(`Nie udało się pobrać członków grupy: ${membersRes.error.message}`);
  }
  if (sessionsRes.error) {
    throw new Error(
      `Nie udało się pobrać sesji degustacyjnych: ${sessionsRes.error.message}`,
    );
  }

  const members = mapMembers((membersRes.data ?? []) as RawMemberRow[]);
  const rawSessions = (sessionsRes.data ?? []) as RawSessionRow[];
  const sessionIds = rawSessions.map((s) => s.id);

  const ratingsBySession = new Map<string, SessionRatingRecord[]>();
  if (sessionIds.length > 0) {
    const { data: ratingData, error: ratingErr } = await supabase
      .from('ratings')
      .select(
        'id, user_id, drink_id, session_id, mode, normalized_score, details, comment, created_at, author:profiles(id, username, avatar_url)',
      )
      .in('session_id', sessionIds)
      .order('created_at', { ascending: false });

    if (ratingErr) {
      throw new Error(`Nie udało się pobrać ocen z sesji: ${ratingErr.message}`);
    }

    for (const row of (ratingData ?? []) as RawSessionRatingRow[]) {
      const author = unwrapSingle(row.author);
      const item: SessionRatingRecord = {
        id: row.id,
        user_id: row.user_id,
        drink_id: row.drink_id,
        session_id: row.session_id,
        mode: row.mode,
        normalized_score: Number(row.normalized_score) || 0,
        details: row.details && typeof row.details === 'object' ? row.details : {},
        comment: row.comment,
        created_at: row.created_at,
        username: author?.username ?? 'Użytkownik',
        avatar_url: author?.avatar_url ?? null,
      };
      const existing = ratingsBySession.get(row.session_id);
      if (existing) existing.push(item);
      else ratingsBySession.set(row.session_id, [item]);
    }
  }

  const sessions: TastingSessionRecord[] = rawSessions.map((row) => {
    const author = unwrapSingle(row.author);
    return {
      id: row.id,
      group_id: row.group_id,
      drink_id: row.drink_id,
      title: row.title,
      notes: row.notes,
      tasted_at: row.tasted_at,
      created_by: row.created_by,
      created_at: row.created_at,
      drink: normalizeDrink(unwrapSingle(row.drink)),
      author_username: author?.username ?? null,
      ratings: ratingsBySession.get(row.id) ?? [],
    };
  });

  const groupRow = groupRes.data as RawGroupRow;
  const group: GroupRecord = {
    ...groupRow,
    members,
    memberCount: members.length,
  };

  return { group, members, sessions };
};

/** Tworzy nowy post / sesję degustacyjną w grupie. */
export const createTastingSession = async (
  input: NewSessionInput,
  user?: User,
): Promise<TastingSessionRecord> => {
  if (!input.drinkId) {
    throw new Error('Wybierz trunek do sesji degustacyjnej.');
  }

  const currentUser = await resolveCurrentUser(user);
  await ensureUserProfile(currentUser);

  const { data, error } = await supabase
    .from('tasting_sessions')
    .insert({
      group_id: input.groupId,
      drink_id: input.drinkId,
      title: input.title?.trim() || null,
      notes: input.notes?.trim() || null,
      tasted_at: input.tastedAt || new Date().toISOString().slice(0, 10),
      created_by: currentUser.id,
    })
    .select(SESSION_SELECT)
    .single();

  if (error) {
    throw new Error(`Nie udało się dodać sesji degustacyjnej: ${error.message}`);
  }

  const row = data as RawSessionRow;
  const author = unwrapSingle(row.author);
  return {
    id: row.id,
    group_id: row.group_id,
    drink_id: row.drink_id,
    title: row.title,
    notes: row.notes,
    tasted_at: row.tasted_at,
    created_by: row.created_by,
    created_at: row.created_at,
    drink: normalizeDrink(unwrapSingle(row.drink)),
    author_username: author?.username ?? null,
    ratings: [],
  };
};

/** Edycja tytułu, daty i notatki sesji degustacyjnej (tylko dla twórcy). */
export const updateTastingSession = async (
  sessionId: string,
  payload: UpdateSessionInput,
  user?: User,
): Promise<Omit<TastingSessionRecord, 'ratings'>> => {
  const currentUser = await resolveCurrentUser(user);

  const patch: Record<string, unknown> = {
    title: payload.title?.trim() || null,
    notes: payload.notes?.trim() || null,
  };
  if (payload.tastedAt) {
    patch.tasted_at = payload.tastedAt;
  }
  if (payload.drinkId) {
    patch.drink_id = payload.drinkId;
  }

  const { data, error } = await supabase
    .from('tasting_sessions')
    .update(patch)
    .eq('id', sessionId)
    .eq('created_by', currentUser.id)
    .select(SESSION_SELECT)
    .maybeSingle();

  if (error) {
    throw new Error(`Nie udało się zaktualizować sesji: ${error.message}`);
  }
  if (!data) {
    throw new Error(
      'Nie udało się zaktualizować sesji (brak uprawnień lub polityki UPDATE RLS w Supabase).',
    );
  }

  const row = data as RawSessionRow;
  const author = unwrapSingle(row.author);
  return {
    id: row.id,
    group_id: row.group_id,
    drink_id: row.drink_id,
    title: row.title,
    notes: row.notes,
    tasted_at: row.tasted_at,
    created_by: row.created_by,
    created_at: row.created_at,
    drink: normalizeDrink(unwrapSingle(row.drink)),
    author_username: author?.username ?? null,
  };
};

/** Usunięcie sesji degustacyjnej z `tasting_sessions` (tylko dla twórcy). */
export const deleteTastingSession = async (
  sessionId: string,
  user?: User,
): Promise<void> => {
  const currentUser = await resolveCurrentUser(user);

  const { data, error } = await supabase
    .from('tasting_sessions')
    .delete()
    .eq('id', sessionId)
    .eq('created_by', currentUser.id)
    .select('id');

  if (error) {
    throw new Error(`Nie udało się usunąć sesji: ${error.message}`);
  }
  if (!data || data.length === 0) {
    throw new Error(
      'Nie udało się usunąć sesji (brak uprawnień lub polityki DELETE RLS w Supabase).',
    );
  }
};
