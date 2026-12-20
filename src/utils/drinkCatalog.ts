import type { DrinkCategory } from '../lib/drinks';

export interface CountryOption {
  name: string;
  flag: string;
  aliases?: readonly string[];
}

export const COUNTRIES: readonly CountryOption[] = [
  { name: 'Polska', flag: '🇵🇱', aliases: ['poland', 'pl'] },
  { name: 'Czechy', flag: '🇨🇿', aliases: ['czechia', 'czech republic', 'cz'] },
  { name: 'Niemcy', flag: '🇩🇪', aliases: ['germany', 'deutschland', 'de'] },
  { name: 'Szkocja', flag: '🏴󠁧󠁢󠁳󠁣󠁴󠁿', aliases: ['scotland', 'scotch'] },
  { name: 'Irlandia', flag: '🇮🇪', aliases: ['ireland', 'irish', 'ie'] },
  {
    name: 'USA',
    flag: '🇺🇸',
    aliases: ['stany', 'stany zjednoczone', 'ameryka', 'united states', 'us'],
  },
  { name: 'Belgia', flag: '🇧🇪', aliases: ['belgium', 'be'] },
  {
    name: 'Holandia',
    flag: '🇳🇱',
    aliases: ['niderlandy', 'netherlands', 'holland', 'nl'],
  },
  {
    name: 'Wielka Brytania',
    flag: '🇬🇧',
    aliases: ['uk', 'united kingdom', 'britain', 'brytania'],
  },
  { name: 'Anglia', flag: '🏴󠁧󠁢󠁥󠁮󠁧󠁿', aliases: ['england'] },
  { name: 'Walia', flag: '🏴󠁧󠁢󠁷󠁬󠁳󠁿', aliases: ['wales'] },
  { name: 'Japonia', flag: '🇯🇵', aliases: ['japan', 'jp'] },
  { name: 'Kanada', flag: '🇨🇦', aliases: ['canada', 'ca'] },
  { name: 'Włochy', flag: '🇮🇹', aliases: ['italy', 'italia', 'it'] },
  { name: 'Francja', flag: '🇫🇷', aliases: ['france', 'fr'] },
  { name: 'Hiszpania', flag: '🇪🇸', aliases: ['spain', 'espana', 'es'] },
  { name: 'Portugalia', flag: '🇵🇹', aliases: ['portugal', 'pt'] },
  { name: 'Austria', flag: '🇦🇹', aliases: ['at'] },
  { name: 'Słowacja', flag: '🇸🇰', aliases: ['slovakia', 'sk'] },
  { name: 'Dania', flag: '🇩🇰', aliases: ['denmark', 'dk'] },
  { name: 'Szwecja', flag: '🇸🇪', aliases: ['sweden', 'se'] },
  { name: 'Norwegia', flag: '🇳🇴', aliases: ['norway', 'no'] },
  { name: 'Finlandia', flag: '🇫🇮', aliases: ['finland', 'fi'] },
  { name: 'Meksyk', flag: '🇲🇽', aliases: ['mexico', 'mx'] },
  { name: 'Chile', flag: '🇨🇱', aliases: ['cl'] },
  { name: 'Argentyna', flag: '🇦🇷', aliases: ['argentina', 'ar'] },
  { name: 'Australia', flag: '🇦🇺', aliases: ['au'] },
  { name: 'Nowa Zelandia', flag: '🇳🇿', aliases: ['new zealand', 'nz'] },
  {
    name: 'RPA',
    flag: '🇿🇦',
    aliases: ['afryka poludniowa', 'south africa', 'za'],
  },
  { name: 'Gruzja', flag: '🇬🇪', aliases: ['georgia', 'ge'] },
  { name: 'Węgry', flag: '🇭🇺', aliases: ['hungary', 'hu'] },
  { name: 'Tajwan', flag: '🇹🇼', aliases: ['taiwan', 'tw'] },
  { name: 'Indie', flag: '🇮🇳', aliases: ['india', 'in'] },
  { name: 'Kuba', flag: '🇨🇺', aliases: ['cuba', 'cu'] },
  { name: 'Jamajka', flag: '🇯🇲', aliases: ['jamaica', 'jm'] },
  { name: 'Barbados', flag: '🇧🇧', aliases: ['bb'] },
  { name: 'Dominikana', flag: '🇩🇴', aliases: ['dominican republic', 'do'] },
  { name: 'Wenezuela', flag: '🇻🇪', aliases: ['venezuela', 've'] },
  { name: 'Gwatemala', flag: '🇬🇹', aliases: ['guatemala', 'gt'] },
  { name: 'Brazylia', flag: '🇧🇷', aliases: ['brazil', 'br'] },
  { name: 'Ukraina', flag: '🇺🇦', aliases: ['ukraine', 'ua'] },
  { name: 'Litwa', flag: '🇱🇹', aliases: ['lithuania', 'lt'] },
  { name: 'Łotwa', flag: '🇱🇻', aliases: ['latvia', 'lv'] },
  { name: 'Estonia', flag: '🇪🇪', aliases: ['ee'] },
  { name: 'Szwajcaria', flag: '🇨🇭', aliases: ['switzerland', 'ch'] },
  { name: 'Grecja', flag: '🇬🇷', aliases: ['greece', 'gr'] },
  { name: 'Chorwacja', flag: '🇭🇷', aliases: ['croatia', 'hr'] },
  { name: 'Mołdawia', flag: '🇲🇩', aliases: ['moldova', 'md'] },
  { name: 'Bułgaria', flag: '🇧🇬', aliases: ['bulgaria', 'bg'] },
  { name: 'Rumunia', flag: '🇷🇴', aliases: ['romania', 'ro'] },
  { name: 'Chiny', flag: '🇨🇳', aliases: ['china', 'cn'] },
];

const TOP_COUNTRIES_BY_CATEGORY: Readonly<Record<DrinkCategory, readonly string[]>> = {
  whisky: [
    'Szkocja',
    'Irlandia',
    'USA',
    'Japonia',
    'Kanada',
    'Tajwan',
    'Indie',
    'Walia',
    'Anglia',
    'Polska',
  ],
  beer: [
    'Polska',
    'Czechy',
    'Niemcy',
    'Belgia',
    'Holandia',
    'Wielka Brytania',
    'Irlandia',
    'USA',
    'Dania',
    'Włochy',
    'Meksyk',
    'Hiszpania',
    'Austria',
    'Słowacja',
  ],
  wine: [
    'Włochy',
    'Francja',
    'Hiszpania',
    'Chile',
    'Argentyna',
    'Portugalia',
    'Niemcy',
    'Gruzja',
    'Polska',
    'Australia',
    'Nowa Zelandia',
    'USA',
    'Węgry',
    'Austria',
    'RPA',
  ],
  other: [
    'Polska',
    'Kuba',
    'Jamajka',
    'Meksyk',
    'Wielka Brytania',
    'Francja',
    'Włochy',
    'USA',
    'Barbados',
    'Dominikana',
    'Niemcy',
    'Hiszpania',
  ],
};

const COUNTRY_BY_NAME = new Map<string, CountryOption>(
  COUNTRIES.map((c) => [c.name.toLowerCase(), c]),
);

export const findCountryFlag = (countryName?: string | null): string | undefined => {
  if (!countryName) return undefined;
  return COUNTRY_BY_NAME.get(countryName.trim().toLowerCase())?.flag;
};

export const getCountriesForCategory = (
  category: DrinkCategory,
): { popular: CountryOption[]; rest: CountryOption[] } => {
  const topNames = TOP_COUNTRIES_BY_CATEGORY[category] ?? [];
  const topSet = new Set(topNames);

  const popular: CountryOption[] = [];
  for (const name of topNames) {
    const found = COUNTRIES.find((c) => c.name === name);
    if (found) popular.push(found);
  }

  const rest = COUNTRIES.filter((c) => !topSet.has(c.name)).sort((a, b) =>
    a.name.localeCompare(b.name, 'pl-PL'),
  );

  return { popular, rest };
};

export const BEER_STYLES: readonly string[] = [
  'Jasny Lager',
  'Pils',
  'IPA',
  'APA',
  'NEIPA / Hazy IPA',
  'Pszeniczne (Weizen)',
  'Ciemny Lager',
  'Porter Bałtycki',
  'Stout',
  'Witbier',
  'Koźlak (Bock)',
  'AIPA',
  'Double IPA',
  'Session IPA',
  'Marcowe (Märzen)',
  'Bursztynowe (Amber)',
  'Miodowe',
  'Radler / Smakowe',
  'Sour / Kwaśne',
  'Pastry Sour',
  'Gose',
  'RIS (Imperial Stout)',
  'Milk Stout',
  'Porter',
  'Pale Ale',
  'Blonde Ale',
  'Saison',
  'Dubbel',
  'Tripel',
  'Quadrupel',
  'Lambic / Kriek',
  'Barley Wine',
  'Grodziskie',
  'Bezalkoholowe',
  'Inny',
];

export const WINE_STYLES: readonly string[] = [
  'Czerwone wytrawne',
  'Czerwone półwytrawne',
  'Czerwone półsłodkie',
  'Czerwone słodkie',
  'Białe wytrawne',
  'Białe półwytrawne',
  'Białe półsłodkie',
  'Białe słodkie',
  'Różowe wytrawne',
  'Różowe półwytrawne',
  'Różowe półsłodkie',
  'Musujące (Prosecco / Cava)',
  'Szampan',
  'Pomarańczowe',
  'Wzmacniane (Porto / Sherry)',
  'Cabernet Sauvignon',
  'Merlot',
  'Pinot Noir',
  'Syrah / Shiraz',
  'Malbec',
  'Primitivo',
  'Tempranillo',
  'Chardonnay',
  'Sauvignon Blanc',
  'Riesling',
  'Pinot Grigio',
  'Inny',
];

export const OTHER_STYLES: readonly string[] = [
  'Rum',
  'Gin',
  'Wódka',
  'Tequila',
  'Mezcal',
  'Koniak / Brandy',
  'Likier',
  'Cydr',
  'Miód pitny',
  'Wermut',
  'Bitter / Amaro',
  'Absynt',
  'Inny',
];

export const getStylesForCategory = (category: DrinkCategory): readonly string[] => {
  switch (category) {
    case 'beer':
      return BEER_STYLES;
    case 'wine':
      return WINE_STYLES;
    case 'other':
      return OTHER_STYLES;
    case 'whisky':
      return [];
  }
};
