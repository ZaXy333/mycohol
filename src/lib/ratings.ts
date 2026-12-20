import { getRatingDateSource } from '../utils/date';
import {
  calculateValueForMoney,
  formatRowForExcel,
  getProCategoryConfig,
  resolveProCategory,
  type ProCategoryKey,
  type RatingInput,
} from '../utils/scoring';
import { toScoringDrink, type DrinkRecord } from './drinks';
import { supabase } from './supabase';

export interface RatingAuthor {
  id: string;
  username: string;
  avatar_url: string | null;
}

export interface RatingRecord {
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
  drink: DrinkRecord | null;
  author: RatingAuthor | null;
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

interface RawProfileJoin {
  id: string;
  username: string;
  avatar_url: string | null;
}

interface RawRatingRow {
  id: string;
  user_id: string;
  drink_id: string;
  session_id: string | null;
  mode: 'simple' | 'pro';
  normalized_score: number | string;
  details: Record<string, unknown> | null;
  comment: string | null;
  created_at: string;
  drink: RawDrinkJoin | RawDrinkJoin[] | null;
  author: RawProfileJoin | RawProfileJoin[] | null;
}

const toOptionalNumber = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const unwrapSingle = <T,>(value: T | T[] | null | undefined): T | null => {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
};

const normalizeRatingRow = (row: RawRatingRow): RatingRecord => {
  const rawDrink = unwrapSingle(row.drink);
  const rawAuthor = unwrapSingle(row.author);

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
    id: row.id,
    user_id: row.user_id,
    drink_id: row.drink_id,
    session_id: row.session_id ?? null,
    mode: row.mode,
    normalized_score: Number(row.normalized_score) || 0,
    details: row.details && typeof row.details === 'object' ? row.details : {},
    comment: row.comment,
    created_at: row.created_at,
    drink,
    author: rawAuthor,
  };
};

const RATINGS_SELECT = `
  id,
  user_id,
  drink_id,
  session_id,
  mode,
  normalized_score,
  details,
  comment,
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
    age,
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

export const fetchAllRatings = async (): Promise<RatingRecord[]> => {
  const { data, error } = await supabase
    .from('ratings')
    .select(RATINGS_SELECT)
    .order('created_at', { ascending: false });

  if (error) {
    throw new Error(`Nie udało się pobrać ocen: ${error.message}`);
  }

  return ((data ?? []) as RawRatingRow[]).map(normalizeRatingRow);
};

export const fetchUserRatings = async (userId: string): Promise<RatingRecord[]> => {
  const { data, error } = await supabase
    .from('ratings')
    .select(RATINGS_SELECT)
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  if (error) {
    throw new Error(`Nie udało się pobrać Twoich ocen: ${error.message}`);
  }

  return ((data ?? []) as RawRatingRow[]).map(normalizeRatingRow);
};

export const fetchSessionIdsByGroups = async (
  groupIds: string[],
): Promise<Map<string, Set<string>>> => {
  const map = new Map<string, Set<string>>();
  if (groupIds.length === 0) return map;

  const { data, error } = await supabase
    .from('tasting_sessions')
    .select('id, group_id')
    .in('group_id', groupIds);

  if (error) {
    throw new Error(`Nie udało się pobrać sesji grup: ${error.message}`);
  }

  for (const row of (data ?? []) as Array<{ id: string; group_id: string }>) {
    const existing = map.get(row.group_id);
    if (existing) existing.add(row.id);
    else map.set(row.group_id, new Set([row.id]));
  }

  return map;
};

export const getRatingValueForMoney = (rating: RatingRecord): number | null => {
  const fromDetails = toOptionalNumber(rating.details.value_for_money);
  if (fromDetails !== null) return fromDetails;
  return calculateValueForMoney(rating.normalized_score / 10, rating.drink?.price);
};

export const getRatingNotes = (rating: RatingRecord): string[] => {
  const raw = rating.details.notes;
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is string => typeof item === 'string');
};

export const formatSavedRatingForExcel = (rating: RatingRecord): string | null => {
  if (!rating.drink) return null;

  const scoringDrink = {
    ...toScoringDrink(rating.drink),
    date: getRatingDateSource(rating),
  };

  let input: RatingInput;
  if (rating.mode === 'pro') {
    const rawProCategory = rating.details.pro_category;
    const proCategory: ProCategoryKey =
      rawProCategory === 'whisky' ||
      rawProCategory === 'beer' ||
      rawProCategory === 'wine' ||
      rawProCategory === 'generic'
        ? rawProCategory
        : resolveProCategory(rating.drink.category, rating.drink.style);

    const config = getProCategoryConfig(proCategory);
    const parsedScores: Record<string, number> = {};
    let allPresent = true;

    for (const criterion of config.criteria) {
      const value = toOptionalNumber(rating.details[criterion.key]);
      if (value === null) {
        allPresent = false;
        break;
      }
      parsedScores[criterion.key] = value;
    }

    if (allPresent) {
      input = {
        mode: 'pro',
        values: {
          category: proCategory,
          scores: parsedScores,
          bottleDesign: toOptionalNumber(rating.details.bottle_design),
          whiskybaseScore: toOptionalNumber(rating.details.whiskybase_score),
        },
      };
    } else {
      input = { mode: 'overall', overall: rating.normalized_score / 10 };
    }
  } else if (rating.details.variant === 'overall') {
    const overall =
      toOptionalNumber(rating.details.overall) ?? rating.normalized_score / 10;
    input = { mode: 'overall', overall };
  } else {
    const taste = toOptionalNumber(rating.details.taste);
    if (taste !== null) {
      input = {
        mode: 'simple',
        values: {
          taste,
          power: toOptionalNumber(rating.details.power),
          smell: toOptionalNumber(rating.details.smell),
          design: toOptionalNumber(rating.details.design),
        },
      };
    } else {
      input = { mode: 'overall', overall: rating.normalized_score / 10 };
    }
  }

  return formatRowForExcel(input, scoringDrink);
};
