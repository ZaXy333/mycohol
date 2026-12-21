/**
 * Mycohol – klasyfikacja whisky na osobne wymiary:
 * Typ (Single Malt, Blended, Bourbon, Rye...), Region (Islay, Speyside, Highlands...)
 * oraz Wiek (10+, 12+, 15+, 18+, NAS).
 */

export const WHISKY_TYPES = [
  'Single Malt',
  'Blended Malt',
  'Blended',
  'Single Grain',
  'Single Pot Still',
  'Single Barrel',
  'Cask Strength',
  'Bourbon',
  'Rye',
  'Tennessee',
  'Corn / Wheat',
  'Flavoured / Liqueur',
] as const;

export const WHISKY_REGIONS = [
  'Highlands',
  'Speyside',
  'Islay',
  'Lowlands',
  'Campbeltown',
  'Islands',
] as const;

export const isScotlandCountry = (country?: string | null): boolean => {
  const normalized = (country ?? '').trim().toLowerCase();
  return normalized === 'szkocja' || normalized === 'scotland';
};

export type WhiskyAgeFilter = 'all' | 'nas' | 'up_to_10' | '12_15' | '16+';

export const WHISKY_AGE_OPTIONS: ReadonlyArray<{ value: WhiskyAgeFilter; label: string }> = [
  { value: 'all', label: 'Wiek: Wszystkie' },
  { value: 'nas', label: 'Nie podano (NAS)' },
  { value: 'up_to_10', label: 'do 10 lat' },
  { value: '12_15', label: '12–15 lat' },
  { value: '16+', label: '16+ lat' },
];

export interface WhiskyClassification {
  /** Wydzielony typ whisky (bez nazwy regionu), np. "Single Malt", "Bourbon". */
  type: string | null;
  /** Wydzielony region szkockiej whisky, np. "Islay", "Speyside", "Highlands". */
  region: string | null;
  /** Wykryty wiek w latach lub null dla NAS. */
  age: number | null;
}

interface PatternRule {
  label: string;
  patterns: readonly string[];
}

const REGION_RULES: readonly PatternRule[] = [
  {
    label: 'Islay',
    patterns: [
      'islay',
      'lagavulin',
      'laphroaig',
      'ardbeg',
      'bowmore',
      'bruichladdich',
      'port charlotte',
      'octomore',
      'bunnahabhain',
      'caol ila',
      'kilchoman',
      'ardnahoe',
    ],
  },
  {
    label: 'Speyside',
    patterns: [
      'speyside',
      'glenfiddich',
      'glenlivet',
      'macallan',
      'balvenie',
      'aberlour',
      'glenfarclas',
      'glendronach',
      'cragganmore',
      'glenrothes',
      'mortlach',
      'benriach',
      'craigellachie',
      'cardhu',
      'singleton',
      'tamnavulin',
      'tomintoul',
      'speyburn',
      'strathisla',
      'glenallachie',
    ],
  },
  {
    label: 'Campbeltown',
    patterns: ['campbeltown', 'springbank', 'kilkerran', 'glen scotia', 'longrow', 'hazelburn'],
  },
  {
    label: 'Lowlands',
    patterns: ['lowland', 'auchentoshan', 'glenkinchie', 'bladnoch', 'lochlea', 'kingsbarns', 'ailsa bay'],
  },
  {
    label: 'Islands',
    patterns: [
      'islands',
      'isle of',
      'skye',
      'orkney',
      'talisker',
      'highland park',
      'jura',
      'arran',
      'ledaig',
      'tobermory',
      'scapa',
      'torabhaig',
      'raasay',
    ],
  },
  {
    label: 'Highlands',
    patterns: [
      'highland',
      'glenmorangie',
      'dalmore',
      'oban',
      'dalwhinnie',
      'clynelish',
      'glengoyne',
      'old pulteney',
      'ardmore',
      'deanston',
      'loch lomond',
      'edradour',
      'aberfeldy',
      'tomatin',
      'glencadam',
      'royal lochnagar',
      'ben nevis',
      'teaninich',
      'fettercairn',
    ],
  },
];

const TYPE_RULES: readonly PatternRule[] = [
  { label: 'Single Pot Still', patterns: ['single pot still', 'pot still'] },
  { label: 'Blended Malt', patterns: ['blended malt', 'vatted malt', 'pure malt'] },
  { label: 'Single Malt', patterns: ['single malt'] },
  { label: 'Single Grain', patterns: ['single grain'] },
  { label: 'Single Barrel', patterns: ['single barrel'] },
  { label: 'Cask Strength', patterns: ['cask strength', 'barrel proof', 'barrel strength'] },
  { label: 'Tennessee', patterns: ['tennessee'] },
  { label: 'Bourbon', patterns: ['bourbon'] },
  { label: 'Rye', patterns: ['rye', 'żytn', 'zytn'] },
  {
    label: 'Corn / Wheat',
    patterns: ['corn / wheat', 'corn whiskey', 'corn whisky', 'wheat whiskey', 'wheat whisky'],
  },
  {
    label: 'Flavoured / Liqueur',
    patterns: ['flavoured / liqueur', 'flavoured', 'flavored', 'liqueur', 'likier'],
  },
  { label: 'Blended', patterns: ['blended', 'blend'] },
];

const REGION_ONLY_TOKENS = new Set([
  'islay',
  'speyside',
  'highland',
  'highlands',
  'lowland',
  'lowlands',
  'campbeltown',
  'islands',
  'kentucky',
]);

const matchesRule = (text: string, rule: PatternRule): boolean =>
  rule.patterns.some((p) => text.includes(p));

/** Wyciąga wiek whisky z nazwy butelki (np. „12 Year Old”, „16 YO”, „Lagavulin 16”). */
export const extractWhiskyAge = (name: string): number | null => {
  const explicit =
    /\b(\d{1,2})\s*(?:-?\s*(?:years?\s+old|yo|y\.o\.|letni[ae]?|lat))\b/i.exec(name);
  if (explicit) {
    const age = Number(explicit[1]);
    return age >= 1 && age <= 80 ? age : null;
  }

  const sanitized = name
    .replace(/\b(?:no|nr)\.?\s*\d+\b/gi, ' ')
    .replace(/\b(?:batch|cask|edition|vol|abv|proof)\s*#?\s*\d+(?:[.,]\d+)?\b/gi, ' ')
    .replace(/#\s*\d+\b/g, ' ')
    .replace(/\b\d+[.,]\d+\b/g, ' ')
    .replace(/\b\d+\s*(?:%|ml|cl|l|ppm|oz)\b/gi, ' ')
    .replace(/\b(?:19|20)\d{2}\b/g, ' ');

  const standalone = /\b(\d{1,2})\b/.exec(sanitized);
  if (standalone) {
    const age = Number(standalone[1]);
    if (age >= 3 && age <= 60) return age;
  }
  return null;
};

export const resolveWhiskyAge = (drink: {
  age?: number | null;
  name: string;
}): number | null => {
  if (typeof drink.age === 'number' && Number.isFinite(drink.age) && drink.age > 0) {
    return Math.round(drink.age);
  }
  return extractWhiskyAge(drink.name);
};

export const matchesWhiskyAge = (
  drink: { age?: number | null; name: string },
  filter: WhiskyAgeFilter,
): boolean => {
  if (filter === 'all') return true;
  const age = resolveWhiskyAge(drink);
  if (filter === 'nas') return age === null;
  if (age === null) return false;
  switch (filter) {
    case 'up_to_10':
      return age <= 10;
    case '12_15':
      return age >= 12 && age <= 15;
    case '16+':
      return age >= 16;
  }
};

/**
 * Rozdziela dane whisky na niezależne: `type`, `region` i `age`,
 * obsługując zarówno wpisane ręcznie połączone style (np. „Islay Single Malt”, „Single Malt · Speyside”),
 * jak i rozpoznawanie regionu po nazwie destylarni.
 */
export const parseWhiskyClassification = (drink: {
  style?: string | null;
  brand?: string | null;
  name: string;
  country?: string | null;
  age?: number | null;
}): WhiskyClassification => {
  const rawStyle = drink.style?.trim() ?? '';
  const styleLower = rawStyle.toLowerCase();
  const fullText = [rawStyle, drink.brand ?? '', drink.name]
    .join(' ')
    .toLowerCase();

  const countryTrimmed = drink.country?.trim() ?? '';
  const allowScottishRegion =
    countryTrimmed === '' || isScotlandCountry(countryTrimmed);

  // 1. Region (wyłącznie dla Szkocji): najpierw z pola `style`, potem z marki/nazwy destylarni
  let region: string | null = null;
  if (allowScottishRegion) {
    for (const rule of REGION_RULES) {
      if (matchesRule(styleLower, rule)) {
        region = rule.label;
        break;
      }
    }
    if (!region) {
      for (const rule of REGION_RULES) {
        if (matchesRule(fullText, rule)) {
          region = rule.label;
          break;
        }
      }
    }
  }

  // 2. Typ: dopasowanie standardowych typów z `style`, potem z nazwy/marki
  let type: string | null = null;
  for (const rule of TYPE_RULES) {
    if (matchesRule(styleLower, rule)) {
      type = rule.label;
      break;
    }
  }
  if (!type) {
    for (const rule of TYPE_RULES) {
      if (matchesRule(fullText, rule)) {
        type = rule.label;
        break;
      }
    }
  }

  // Jeśli `style` zawiera własną nazwę typu (niebędącą wyłącznie nazwą regionu), zachowaj ją po oczyszczeniu z regionu
  if (!type && rawStyle) {
    const cleaned = rawStyle
      .split(/[·/,()|-]+/)
      .map((part) => part.trim())
      .filter((part) => part.length > 0 && !REGION_ONLY_TOKENS.has(part.toLowerCase()))
      .join(' ')
      .trim();
    if (cleaned) {
      type = cleaned;
    }
  }

  return {
    type,
    region,
    age: resolveWhiskyAge(drink),
  };
};

/** Łączy osobne pola Typ i Region w czytelny zapis kolumny `drinks.style` (np. „Single Malt · Islay”). */
export const formatWhiskyStyle = (type: string, region: string): string => {
  const t = type.trim();
  const r = region.trim();
  if (t && r) return `${t} · ${r}`;
  return t || r;
};
