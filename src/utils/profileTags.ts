/**
 * Mycohol – kolorowe tagi upodobań na profilu użytkownika.
 *
 * Przechowywane bezpiecznie w `profiles.bio` jako strukturalny blok na końcu tekstu,
 * dzięki czemu działają od razu bez migracji bazy i są widoczne na profilach znajomych.
 */

export type ProfileTagType = 'alcohol' | 'taste' | 'notes' | 'style';

export interface ProfileTag {
  type: ProfileTagType;
  label: string;
}

export interface ProfileTagCategory {
  type: ProfileTagType;
  label: string;
  placeholder: string;
  presets: readonly string[];
}

export const PROFILE_TAG_CATEGORIES: readonly ProfileTagCategory[] = [
  {
    type: 'alcohol',
    label: 'Typ alkoholu',
    placeholder: 'np. Whisky, Whisky szkocka, Bourbon, Piwo…',
    presets: [
      'Whisky',
      'Whisky szkocka',
      'Whisky irlandzka',
      'Bourbon',
      'Piwo',
      'Piwo kraftowe',
      'IPA',
      'Lager / Pils',
      'Wino',
      'Wino czerwone',
      'Wino białe',
      'Rum',
      'Gin',
      'Wódka',
      'Tequila',
      'Koktajle',
    ],
  },
  {
    type: 'taste',
    label: 'Profil smaku',
    placeholder: 'np. Gorzkie, Słodkie, Dymne…',
    presets: [
      'Słodkie',
      'Wytrawne',
      'Gorzkie',
      'Kwaśne',
      'Dymne / Torfowe',
      'Pikantne',
      'Kremowe',
      'Orzeźwiające',
      'Złożone',
      'Pełne / Ciężkie',
      'Lekkie',
    ],
  },
  {
    type: 'notes',
    label: 'Konkretne nuty',
    placeholder: 'np. Maliny, Dąb, Wanilia…',
    presets: [
      'Maliny',
      'Wiśnie',
      'Cytrusy',
      'Wanilia',
      'Karmel',
      'Miód',
      'Czekolada',
      'Kawa',
      'Dąb',
      'Beczka po sherry',
      'Torf / Dym',
      'Tytoń',
      'Skóra',
      'Przyprawy',
      'Kwiaty',
      'Sól morska',
    ],
  },
  {
    type: 'style',
    label: 'Styl i okazje',
    placeholder: 'np. Czyste (neat), Z lodem…',
    presets: [
      'Czyste (neat)',
      'Z lodem',
      'Z kroplą wody',
      'Degustacje w grupie',
      'Craftowe nowości',
      'Klasyki',
      'Kolekcjoner',
      'Eksperymentator',
      'Jakość / cena',
    ],
  },
];

export const MAX_PROFILE_TAGS = 24;

const VALID_TYPES = new Set<ProfileTagType>(['alcohol', 'taste', 'notes', 'style']);
const TAGS_MARKER_PREFIX = '[[MYCOHOL_TAGS:';
const TAGS_MARKER_SUFFIX = ']]';
const TAGS_REGEX = /\s*\[\[MYCOHOL_TAGS:([\s\S]*?)\]\]\s*$/;

export interface ParsedProfileBio {
  bioText: string;
  tags: ProfileTag[];
}

export const getTagKey = (tag: ProfileTag): string =>
  `${tag.type}:${tag.label.trim().toLowerCase()}`;

const sanitizeTags = (raw: unknown): ProfileTag[] => {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const clean: ProfileTag[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const candidate = item as { type?: unknown; label?: unknown };
    if (
      typeof candidate.type !== 'string' ||
      !VALID_TYPES.has(candidate.type as ProfileTagType) ||
      typeof candidate.label !== 'string'
    ) {
      continue;
    }
    const label = candidate.label.trim().slice(0, 32);
    if (!label) continue;
    const tag: ProfileTag = {
      type: candidate.type as ProfileTagType,
      label,
    };
    const key = getTagKey(tag);
    if (seen.has(key)) continue;
    seen.add(key);
    clean.push(tag);
    if (clean.length >= MAX_PROFILE_TAGS) break;
  }

  return clean;
};

/** Rozdziela `profiles.bio` na czysty tekst opisu oraz listę tagów upodobań. */
export const parseProfileBio = (rawBio: string | null | undefined): ParsedProfileBio => {
  if (!rawBio) return { bioText: '', tags: [] };
  const match = TAGS_REGEX.exec(rawBio);
  if (!match) {
    return { bioText: rawBio.trim(), tags: [] };
  }

  const bioText = rawBio.slice(0, match.index).trim();
  try {
    const parsed = JSON.parse(match[1]) as unknown;
    return { bioText, tags: sanitizeTags(parsed) };
  } catch {
    return { bioText, tags: [] };
  }
};

/** Składa czysty opis bio + tagi upodobań do zapisu w `profiles.bio`. */
export const serializeProfileBio = (
  bioText: string,
  tags: readonly ProfileTag[],
): string | null => {
  const cleanBio = bioText.trim();
  const cleanTags = sanitizeTags(tags);

  if (!cleanBio && cleanTags.length === 0) return null;
  if (cleanTags.length === 0) return cleanBio;

  const serializedTags = `${TAGS_MARKER_PREFIX}${JSON.stringify(cleanTags)}${TAGS_MARKER_SUFFIX}`;
  return cleanBio ? `${cleanBio}\n\n${serializedTags}` : serializedTags;
};
