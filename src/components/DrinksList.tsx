import { useEffect, useId, useMemo, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import {
  AlertTriangle,
  Bookmark,
  BookmarkCheck,
  Check,
  ChevronLeft,
  ChevronRight,
  EyeOff,
  GitMerge,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { BarStatus } from '../lib/bar';
import {
  fetchIgnoredDuplicatePairs,
  formatDrinkTitle,
  getCategoryLabel,
  ignoreDuplicatePair,
  makeDuplicatePairKey,
  type DrinkCategoryFilter,
  type DrinkRecord,
} from '../lib/drinks';
import { detectDuplicatePairs } from '../utils/duplicates';
import {
  WHISKY_AGE_OPTIONS,
  WHISKY_TYPES,
  isScotlandCountry,
  matchesWhiskyAge,
  parseWhiskyClassification,
  resolveWhiskyAge,
  type WhiskyAgeFilter,
} from '../utils/whisky';
import ConfirmModal from './ConfirmModal';
import MultiSelectFilter from './MultiSelectFilter';
import '../styles/DrinksList.css';

const ADMIN_ID = '40c8ec4e-946e-488f-b3e7-0f1819d33ea1';

type SelectableCategory = Exclude<DrinkCategoryFilter, 'all'>;

const CATEGORY_FILTERS: ReadonlyArray<{ value: DrinkCategoryFilter; label: string }> = [
  { value: 'all', label: 'Wszystkie' },
  { value: 'beer', label: 'Piwo' },
  { value: 'whisky', label: 'Whisky' },
  { value: 'wine', label: 'Wino' },
];

const WHISKY_AGE_MULTI_OPTIONS = WHISKY_AGE_OPTIONS.filter(
  (opt): opt is { value: Exclude<WhiskyAgeFilter, 'all'>; label: string } =>
    opt.value !== 'all',
);

type DrinkSortKey =
  | 'newest'
  | 'name_asc'
  | 'name_desc'
  | 'brand_asc'
  | 'price_asc'
  | 'price_desc'
  | 'abv_asc'
  | 'abv_desc';

const SORT_OPTIONS: ReadonlyArray<{ value: DrinkSortKey; label: string }> = [
  { value: 'newest', label: 'Najnowsze' },
  { value: 'name_asc', label: 'Nazwa (A–Z)' },
  { value: 'name_desc', label: 'Nazwa (Z–A)' },
  { value: 'brand_asc', label: 'Marka (A–Z)' },
  { value: 'price_asc', label: 'Cena (rosnąco)' },
  { value: 'price_desc', label: 'Cena (malejąco)' },
  { value: 'abv_asc', label: 'Moc ABV% (rosnąco)' },
  { value: 'abv_desc', label: 'Moc ABV% (malejąco)' },
];

const compareNullableNumber = (
  a: number | null,
  b: number | null,
  dir: 'asc' | 'desc',
): number => {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return dir === 'asc' ? a - b : b - a;
};

const formatPrice = (price: number): string =>
  `${price.toLocaleString('pl-PL', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} zł`;

const formatAbv = (abv: number): string =>
  `${abv.toLocaleString('pl-PL', { maximumFractionDigits: 2 })}%`;

const parseQuickPrice = (raw: string): number | null | 'invalid' => {
  const trimmed = raw.trim().replace(',', '.');
  if (trimmed === '') return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) return 'invalid';
  return Math.round(parsed * 100) / 100;
};

export interface DrinksListProps {
  drinks: DrinkRecord[];
  currentUserId: string;
  loading: boolean;
  error: string | null;
  actionError?: string | null;
  deletingDrinkId?: string | null;
  barStatusByDrink: ReadonlyMap<string, BarStatus>;
  barPendingIds: ReadonlySet<string>;
  onSelectDrink: (drink: DrinkRecord) => void;
  onEditDrink: (drink: DrinkRecord) => void;
  onDeleteDrink: (drink: DrinkRecord) => Promise<void> | void;
  onQuickUpdatePrice: (drinkId: string, price: number | null) => Promise<void>;
  onRequestMergePair: (drinkA: DrinkRecord, drinkB: DrinkRecord) => void;
  onToggleBar: (drink: DrinkRecord) => void;
  onAddClick: () => void;
  onRetry: () => void;
}

const DrinksList = ({
  drinks,
  currentUserId,
  loading,
  error,
  actionError = null,
  deletingDrinkId = null,
  barStatusByDrink,
  barPendingIds,
  onSelectDrink,
  onEditDrink,
  onDeleteDrink,
  onQuickUpdatePrice,
  onRequestMergePair,
  onToggleBar,
  onAddClick,
  onRetry,
}: DrinksListProps) => {
  const searchId = useId();
  const sortId = useId();

  const [selectedCategories, setSelectedCategories] = useState<SelectableCategory[]>([]);
  const [selectedStyles, setSelectedStyles] = useState<string[]>([]);
  const [selectedRegions, setSelectedRegions] = useState<string[]>([]);
  const [selectedCountries, setSelectedCountries] = useState<string[]>([]);
  const [selectedAges, setSelectedAges] = useState<Exclude<WhiskyAgeFilter, 'all'>[]>([]);
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<DrinkSortKey>('newest');
  const [pendingDeleteDrink, setPendingDeleteDrink] = useState<DrinkRecord | null>(
    null,
  );

  // Detektor duplikatów
  const [ignoredPairKeys, setIgnoredPairKeys] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [duplicateIndex, setDuplicateIndex] = useState(0);
  const [ignoringPairKey, setIgnoringPairKey] = useState<string | null>(null);
  const [duplicateError, setDuplicateError] = useState<string | null>(null);

  // Szybka edycja ceny na karcie (styl Whiskybase)
  const [editingPriceDrinkId, setEditingPriceDrinkId] = useState<string | null>(
    null,
  );
  const [priceDraft, setPriceDraft] = useState('');
  const [savingPriceId, setSavingPriceId] = useState<string | null>(null);
  const [priceError, setPriceError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchIgnoredDuplicatePairs()
      .then((keys) => {
        if (active) setIgnoredPairKeys(keys);
      })
      .catch(() => {
        /* graceful fallback gdy tabela nie jest jeszcze gotowa */
      });
    return () => {
      active = false;
    };
  }, []);

  const duplicatePairs = useMemo(
    () => detectDuplicatePairs(drinks, ignoredPairKeys),
    [drinks, ignoredPairKeys],
  );

  const safeDuplicateIndex =
    duplicatePairs.length > 0
      ? Math.min(duplicateIndex, duplicatePairs.length - 1)
      : 0;
  const activeDuplicate = duplicatePairs[safeDuplicateIndex] ?? null;

  const handleIgnoreDuplicate = async (idA: string, idB: string) => {
    const key = makeDuplicatePairKey(idA, idB);
    setIgnoringPairKey(key);
    setDuplicateError(null);
    try {
      await ignoreDuplicatePair(idA, idB);
      setIgnoredPairKeys((prev) => {
        const next = new Set(prev);
        next.add(key);
        return next;
      });
    } catch (err) {
      setDuplicateError(
        err instanceof Error
          ? err.message
          : 'Nie udało się zignorować pary duplikatów.',
      );
    } finally {
      setIgnoringPairKey(null);
    }
  };

  const openQuickPrice = (drink: DrinkRecord) => {
    setPriceError(null);
    setEditingPriceDrinkId(drink.id);
    setPriceDraft(drink.price !== null ? String(drink.price) : '');
  };

  const cancelQuickPrice = () => {
    setEditingPriceDrinkId(null);
    setPriceDraft('');
    setPriceError(null);
  };

  const handleSubmitQuickPrice = async (
    event: FormEvent<HTMLFormElement>,
    drinkId: string,
  ) => {
    event.preventDefault();
    setPriceError(null);
    const parsed = parseQuickPrice(priceDraft);
    if (parsed === 'invalid') {
      setPriceError('Podaj poprawną cenę (≥ 0).');
      return;
    }

    setSavingPriceId(drinkId);
    try {
      await onQuickUpdatePrice(drinkId, parsed);
      setEditingPriceDrinkId(null);
      setPriceDraft('');
    } catch (err) {
      setPriceError(
        err instanceof Error ? err.message : 'Nie udało się zapisać ceny.',
      );
    } finally {
      setSavingPriceId(null);
    }
  };

  const toggleCategory = (value: DrinkCategoryFilter) => {
    if (value === 'all') {
      setSelectedCategories([]);
      return;
    }
    setSelectedCategories((prev) =>
      prev.includes(value) ? prev.filter((c) => c !== value) : [...prev, value],
    );
  };

  const isWhiskyOnly =
    selectedCategories.length === 1 && selectedCategories[0] === 'whisky';
  const hasWhiskySelected =
    selectedCategories.length === 0 || selectedCategories.includes('whisky');

  const drinksInCategory = useMemo(
    () =>
      selectedCategories.length === 0
        ? drinks
        : drinks.filter((d) =>
            selectedCategories.includes(d.category.toLowerCase() as SelectableCategory),
          ),
    [drinks, selectedCategories],
  );

  const whiskyInfoById = useMemo(() => {
    const map = new Map<string, ReturnType<typeof parseWhiskyClassification>>();
    for (const d of drinks) {
      if (d.category.toLowerCase() === 'whisky') {
        map.set(d.id, parseWhiskyClassification(d));
      }
    }
    return map;
  }, [drinks]);

  const availableStyles = useMemo(() => {
    const set = new Set<string>();
    for (const d of drinksInCategory) {
      const whiskyInfo = whiskyInfoById.get(d.id);
      if (whiskyInfo) {
        if (whiskyInfo.type) set.add(whiskyInfo.type);
      } else {
        const style = d.style?.trim();
        if (style) set.add(style);
      }
    }
    if (isWhiskyOnly) {
      const ordered: string[] = [...WHISKY_TYPES];
      const extras = Array.from(set)
        .filter((item) => !ordered.includes(item))
        .sort((a, b) => a.localeCompare(b, 'pl-PL'));
      return [...ordered, ...extras];
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pl-PL'));
  }, [drinksInCategory, isWhiskyOnly, whiskyInfoById]);

  const availableCountries = useMemo(() => {
    const set = new Set<string>();
    for (const d of drinksInCategory) {
      const country = d.country?.trim();
      if (country) set.add(country);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pl-PL'));
  }, [drinksInCategory]);

  const effectiveCountries = useMemo(
    () => selectedCountries.filter((c) => availableCountries.includes(c)),
    [selectedCountries, availableCountries],
  );

  const handleCountriesChange = (nextCountries: string[]) => {
    setSelectedCountries(nextCountries);
    if (
      nextCountries.length > 0 &&
      !nextCountries.some(isScotlandCountry)
    ) {
      setSelectedRegions([]);
    }
  };

  const canShowRegions =
    hasWhiskySelected &&
    (effectiveCountries.length === 0 ||
      effectiveCountries.some(isScotlandCountry));

  const availableRegions = useMemo(() => {
    if (!canShowRegions) return [];
    const set = new Set<string>();
    for (const d of drinksInCategory) {
      if (d.country?.trim() && !isScotlandCountry(d.country)) continue;
      const region = whiskyInfoById.get(d.id)?.region;
      if (region) set.add(region);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pl-PL'));
  }, [drinksInCategory, canShowRegions, whiskyInfoById]);

  const effectiveStyles = useMemo(
    () => selectedStyles.filter((s) => availableStyles.includes(s)),
    [selectedStyles, availableStyles],
  );
  const effectiveRegions = useMemo(
    () => selectedRegions.filter((r) => availableRegions.includes(r)),
    [selectedRegions, availableRegions],
  );
  const effectiveAges = useMemo(
    () => (hasWhiskySelected ? selectedAges : []),
    [hasWhiskySelected, selectedAges],
  );

  const filteredDrinks = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    const filtered = drinksInCategory.filter((drink) => {
      const whiskyInfo = whiskyInfoById.get(drink.id);

      if (effectiveStyles.length > 0) {
        const drinkTypeOrStyle = whiskyInfo
          ? (whiskyInfo.type ?? '')
          : (drink.style?.trim() ?? '');
        if (!effectiveStyles.includes(drinkTypeOrStyle)) {
          return false;
        }
      }

      if (effectiveRegions.length > 0) {
        const region = whiskyInfo?.region ?? '';
        if (!effectiveRegions.includes(region)) {
          return false;
        }
      }

      if (effectiveCountries.length > 0) {
        const country = drink.country?.trim() ?? '';
        if (!effectiveCountries.includes(country)) {
          return false;
        }
      }

      if (effectiveAges.length > 0) {
        if (drink.category.toLowerCase() !== 'whisky') return false;
        const matchesAnyAge = effectiveAges.some((ageOpt) =>
          matchesWhiskyAge(drink, ageOpt),
        );
        if (!matchesAnyAge) return false;
      }

      if (!normalizedQuery) return true;
      const fullTitle = formatDrinkTitle(drink).toLowerCase();
      const nameMatch = drink.name.toLowerCase().includes(normalizedQuery);
      const brandMatch = (drink.brand ?? '').toLowerCase().includes(normalizedQuery);
      return fullTitle.includes(normalizedQuery) || nameMatch || brandMatch;
    });

    if (sortBy === 'newest') {
      return filtered;
    }

    return [...filtered].sort((a, b) => {
      const titleA = formatDrinkTitle(a);
      const titleB = formatDrinkTitle(b);
      switch (sortBy) {
        case 'name_asc':
          return titleA.localeCompare(titleB, 'pl-PL');
        case 'name_desc':
          return titleB.localeCompare(titleA, 'pl-PL');
        case 'brand_asc': {
          const ba = a.brand?.trim() || null;
          const bb = b.brand?.trim() || null;
          if (ba === null && bb === null) return titleA.localeCompare(titleB, 'pl-PL');
          if (ba === null) return 1;
          if (bb === null) return -1;
          const diff = ba.localeCompare(bb, 'pl-PL');
          return diff !== 0 ? diff : titleA.localeCompare(titleB, 'pl-PL');
        }
        case 'price_asc': {
          const diff = compareNullableNumber(a.price, b.price, 'asc');
          return diff !== 0 ? diff : titleA.localeCompare(titleB, 'pl-PL');
        }
        case 'price_desc': {
          const diff = compareNullableNumber(a.price, b.price, 'desc');
          return diff !== 0 ? diff : titleA.localeCompare(titleB, 'pl-PL');
        }
        case 'abv_asc': {
          const diff = compareNullableNumber(a.abv, b.abv, 'asc');
          return diff !== 0 ? diff : titleA.localeCompare(titleB, 'pl-PL');
        }
        case 'abv_desc': {
          const diff = compareNullableNumber(a.abv, b.abv, 'desc');
          return diff !== 0 ? diff : titleA.localeCompare(titleB, 'pl-PL');
        }
      }
    });
  }, [
    drinksInCategory,
    whiskyInfoById,
    effectiveStyles,
    effectiveRegions,
    effectiveCountries,
    effectiveAges,
    query,
    sortBy,
  ]);

  const counts = useMemo(() => {
    const map: Record<DrinkCategoryFilter, number> = {
      all: drinks.length,
      beer: 0,
      whisky: 0,
      wine: 0,
    };
    for (const drink of drinks) {
      const cat = drink.category.toLowerCase();
      if (cat === 'beer' || cat === 'whisky' || cat === 'wine') {
        map[cat] += 1;
      }
    }
    return map;
  }, [drinks]);

  const hasActiveFilters =
    selectedCategories.length > 0 ||
    effectiveStyles.length > 0 ||
    effectiveRegions.length > 0 ||
    effectiveCountries.length > 0 ||
    effectiveAges.length > 0 ||
    query.trim() !== '';

  const resetAllFilters = () => {
    setSelectedCategories([]);
    setSelectedStyles([]);
    setSelectedRegions([]);
    setSelectedCountries([]);
    setSelectedAges([]);
    setQuery('');
  };

  const showAdvancedPanel =
    availableStyles.length > 0 ||
    availableRegions.length > 0 ||
    availableCountries.length > 0 ||
    isWhiskyOnly ||
    hasActiveFilters;

  return (
    <section className="dl" aria-labelledby="drinks-heading">
      <div className="dl-top">
        <div className="dl-heading-group">
          <h1 id="drinks-heading" className="dl-title">
            Katalog trunków
          </h1>
          <p className="dl-subtitle">
            Wybierz trunek z listy, aby dodać swoją ocenę, lub dodaj nową pozycję.
          </p>
        </div>

        <button type="button" className="dl-add-btn" onClick={onAddClick}>
          <Plus size={18} aria-hidden="true" />
          <span>Dodaj trunek</span>
        </button>
      </div>

      {/* --- Detektor duplikatów -------------------------------------------- */}
      {!loading && activeDuplicate && (
        <div className="dl-dup-banner" role="region" aria-label="Detektor duplikatów">
          <div className="dl-dup-banner__content">
            <AlertTriangle
              size={18}
              className="dl-dup-banner__icon"
              aria-hidden="true"
            />
            <p className="dl-dup-banner__text">
              Wykryto potencjalny duplikat ({safeDuplicateIndex + 1}/
              {duplicatePairs.length}):{' '}
              <strong>{formatDrinkTitle(activeDuplicate.a)}</strong> ↔{' '}
              <strong>{formatDrinkTitle(activeDuplicate.b)}</strong>
            </p>
          </div>

          <div className="dl-dup-banner__actions">
            {duplicatePairs.length > 1 && (
              <div className="dl-dup-pager">
                <button
                  type="button"
                  className="dl-dup-pager__btn"
                  onClick={() =>
                    setDuplicateIndex(
                      (prev) =>
                        (prev - 1 + duplicatePairs.length) % duplicatePairs.length,
                    )
                  }
                  aria-label="Poprzedni potencjalny duplikat"
                >
                  <ChevronLeft size={14} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="dl-dup-pager__btn"
                  onClick={() =>
                    setDuplicateIndex((prev) => (prev + 1) % duplicatePairs.length)
                  }
                  aria-label="Następny potencjalny duplikat"
                >
                  <ChevronRight size={14} aria-hidden="true" />
                </button>
              </div>
            )}

            <button
              type="button"
              className="dl-dup-btn dl-dup-btn--merge"
              onClick={() =>
                onRequestMergePair(activeDuplicate.a, activeDuplicate.b)
              }
              disabled={ignoringPairKey === activeDuplicate.key}
            >
              <GitMerge size={14} aria-hidden="true" />
              <span>Scal</span>
            </button>

            <button
              type="button"
              className="dl-dup-btn dl-dup-btn--ignore"
              onClick={() =>
                void handleIgnoreDuplicate(
                  activeDuplicate.a.id,
                  activeDuplicate.b.id,
                )
              }
              disabled={ignoringPairKey === activeDuplicate.key}
            >
              <EyeOff size={14} aria-hidden="true" />
              <span>
                {ignoringPairKey === activeDuplicate.key ? 'Zapisywanie…' : 'Ignoruj'}
              </span>
            </button>
          </div>
        </div>
      )}

      {duplicateError && (
        <p className="dl-action-error" role="alert">
          {duplicateError}
        </p>
      )}

      <div className="dl-controls">
        <div className="dl-filters" role="group" aria-label="Filtruj po kategorii">
          {CATEGORY_FILTERS.map((filter) => {
            const active =
              filter.value === 'all'
                ? selectedCategories.length === 0
                : selectedCategories.includes(filter.value);
            return (
              <button
                key={filter.value}
                type="button"
                className={`dl-filter-btn${active ? ' is-active' : ''}`}
                aria-pressed={active}
                onClick={() => toggleCategory(filter.value)}
              >
                <span>{filter.label}</span>
                <span className="dl-filter-btn__count">{counts[filter.value]}</span>
              </button>
            );
          })}
        </div>

        <div className="dl-search-sort">
          <div className="dl-search">
            <label htmlFor={searchId} className="dl-sr-only">
              Szukaj po nazwie lub marce
            </label>
            <Search size={18} className="dl-search__icon" aria-hidden="true" />
            <input
              id={searchId}
              type="search"
              className="dl-search__input"
              placeholder="Szukaj po nazwie lub marce…"
              value={query}
              onChange={(e: ChangeEvent<HTMLInputElement>) => setQuery(e.target.value)}
            />
            {query && (
              <button
                type="button"
                className="dl-search__clear"
                onClick={() => setQuery('')}
                aria-label="Wyczyść wyszukiwanie"
              >
                <X size={16} aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="dl-sort">
            <label htmlFor={sortId} className="dl-sr-only">
              Sortuj listę trunków
            </label>
            <select
              id={sortId}
              className="dl-sort__select"
              value={sortBy}
              onChange={(e: ChangeEvent<HTMLSelectElement>) =>
                setSortBy(e.target.value as DrinkSortKey)
              }
            >
              {SORT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {showAdvancedPanel && (
        <div className="dl-adv-filters" aria-label="Zaawansowane filtry">
          {availableStyles.length > 0 && (
            <div className="dl-adv-field">
              <MultiSelectFilter
                label={isWhiskyOnly ? 'Typ' : 'Styl / Typ'}
                emptyLabel={isWhiskyOnly ? 'Typ: Wszystkie' : 'Styl / Typ: Wszystkie'}
                options={availableStyles.map((s) => ({ value: s, label: s }))}
                selected={effectiveStyles}
                onChange={setSelectedStyles}
              />
            </div>
          )}

          {availableCountries.length > 0 && (
            <div className="dl-adv-field">
              <MultiSelectFilter
                label="Pochodzenie"
                emptyLabel="Pochodzenie: Wszystkie"
                options={availableCountries.map((c) => ({ value: c, label: c }))}
                selected={effectiveCountries}
                onChange={handleCountriesChange}
              />
            </div>
          )}

          {canShowRegions && availableRegions.length > 0 && (
            <div className="dl-adv-field">
              <MultiSelectFilter
                label="Region"
                emptyLabel="Region: Wszystkie"
                options={availableRegions.map((r) => ({ value: r, label: r }))}
                selected={effectiveRegions}
                onChange={setSelectedRegions}
              />
            </div>
          )}

          {hasWhiskySelected && (
            <div className="dl-adv-field">
              <MultiSelectFilter
                label="Wiek"
                emptyLabel="Wiek: Wszystkie"
                options={WHISKY_AGE_MULTI_OPTIONS}
                selected={effectiveAges}
                onChange={(next) =>
                  setSelectedAges(next as Exclude<WhiskyAgeFilter, 'all'>[])
                }
              />
            </div>
          )}

          {hasActiveFilters && (
            <button
              type="button"
              className="dl-clear-filters"
              onClick={resetAllFilters}
            >
              <RotateCcw size={14} aria-hidden="true" />
              <span>Wyczyść filtry</span>
            </button>
          )}
        </div>
      )}

      {actionError && (
        <p className="dl-action-error" role="alert">
          {actionError}
        </p>
      )}

      {loading ? (
        <div className="dl-state" role="status" aria-live="polite">
          Ładowanie trunków…
        </div>
      ) : error ? (
        <div className="dl-state dl-state--error" role="alert">
          <p className="dl-state__text">{error}</p>
          <button type="button" className="dl-secondary-btn" onClick={onRetry}>
            Spróbuj ponownie
          </button>
        </div>
      ) : filteredDrinks.length === 0 ? (
        <div className="dl-state">
          <p className="dl-state__text">
            {hasActiveFilters
              ? 'Brak trunków pasujących do wybranego filtra lub wyszukiwania.'
              : 'Katalog jest jeszcze pusty. Dodaj pierwszy trunek, aby zacząć ocenianie.'}
          </p>
          {hasActiveFilters ? (
            <button
              type="button"
              className="dl-secondary-btn"
              onClick={resetAllFilters}
            >
              Wyczyść filtry
            </button>
          ) : (
            <button type="button" className="dl-add-btn" onClick={onAddClick}>
              <Plus size={18} aria-hidden="true" />
              <span>Dodaj pierwszy trunek</span>
            </button>
          )}
        </div>
      ) : (
        <ul className="dl-grid">
          {filteredDrinks.map((drink) => {
            const barStatus = barStatusByDrink.get(drink.id) ?? null;
            const inBar = barStatus !== null;
            const isPending = barPendingIds.has(drink.id);
            const canEditDrink =
              drink.created_by === currentUserId ||
              !drink.created_by ||
              currentUserId === ADMIN_ID;
            const isDeleting = deletingDrinkId === drink.id;
            const isWhisky = drink.category.toLowerCase() === 'whisky';
            const whiskyInfo = whiskyInfoById.get(drink.id);
            const resolvedAge = isWhisky ? resolveWhiskyAge(drink) : null;
            const isEditingPrice = editingPriceDrinkId === drink.id;
            const isSavingPrice = savingPriceId === drink.id;
            const title = formatDrinkTitle(drink);

            return (
              <li key={drink.id} className="dl-grid__item">
                <article className="dl-card">
                  <div className="dl-card__top-bar">
                    <div className="dl-card__head">
                      <span className={`dl-cat dl-cat--${drink.category.toLowerCase()}`}>
                        {getCategoryLabel(drink.category)}
                      </span>
                      {whiskyInfo ? (
                        <>
                          {whiskyInfo.type && (
                            <span className="dl-style">{whiskyInfo.type}</span>
                          )}
                          {whiskyInfo.region && (
                            <span className="dl-region">{whiskyInfo.region}</span>
                          )}
                          <span
                            className={`dl-age${resolvedAge === null ? ' is-nas' : ''}`}
                          >
                            {resolvedAge !== null ? `${resolvedAge} YO` : 'NAS'}
                          </span>
                        </>
                      ) : (
                        drink.style && <span className="dl-style">{drink.style}</span>
                      )}
                    </div>

                    <button
                      type="button"
                      className={`dl-bar-btn${inBar ? ' is-in-bar' : ''}`}
                      aria-pressed={inBar}
                      disabled={isPending}
                      onClick={() => onToggleBar(drink)}
                      title={
                        inBar
                          ? 'Usuń z Mojego barku'
                          : 'Dodaj do Mojego barku'
                      }
                    >
                      {inBar ? (
                        <>
                          <BookmarkCheck size={14} aria-hidden="true" />
                          <span>W barku</span>
                        </>
                      ) : (
                        <>
                          <Bookmark size={14} aria-hidden="true" />
                          <span>+ Barek</span>
                        </>
                      )}
                    </button>
                  </div>

                  <div className="dl-card__middle">
                    <button
                      type="button"
                      className="dl-card__main"
                      onClick={() => onSelectDrink(drink)}
                    >
                      <h2 className="dl-card__name">{title}</h2>

                      <div className="dl-card__meta">
                        {drink.country && (
                          <span className="dl-meta-item">{drink.country}</span>
                        )}
                        {drink.abv !== null && (
                          <span className="dl-meta-item">{formatAbv(drink.abv)}</span>
                        )}
                      </div>

                      <span className="dl-card__cta">Oceń trunek →</span>
                    </button>

                    {/* Blok ceny w stylu Whiskybase po prawej stronie */}
                    <div className="dl-price-box">
                      {isEditingPrice ? (
                        <form
                          className="dl-price-form"
                          onSubmit={(e) => void handleSubmitQuickPrice(e, drink.id)}
                          noValidate
                        >
                          <input
                            type="number"
                            inputMode="decimal"
                            min={0}
                            step="0.01"
                            className="dl-price-input"
                            placeholder="0.00"
                            aria-label={`Cena w zł dla ${title}`}
                            value={priceDraft}
                            onChange={(e: ChangeEvent<HTMLInputElement>) =>
                              setPriceDraft(e.target.value)
                            }
                            disabled={isSavingPrice}
                            autoFocus
                          />
                          <div className="dl-price-form__btns">
                            <button
                              type="submit"
                              className="dl-price-icon-btn dl-price-icon-btn--save"
                              disabled={isSavingPrice}
                              aria-label="Zapisz cenę"
                            >
                              <Check size={13} aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              className="dl-price-icon-btn"
                              onClick={cancelQuickPrice}
                              disabled={isSavingPrice}
                              aria-label="Anuluj edycję ceny"
                            >
                              <X size={13} aria-hidden="true" />
                            </button>
                          </div>
                          {priceError && (
                            <span className="dl-price-err" role="alert">
                              {priceError}
                            </span>
                          )}
                        </form>
                      ) : drink.price !== null ? (
                        <div className="dl-price-display">
                          <span className="dl-price-display__label">Cena</span>
                          <div className="dl-price-display__row">
                            <strong className="dl-price-display__val">
                              {formatPrice(drink.price)}
                            </strong>
                            <button
                              type="button"
                              className="dl-price-edit-btn"
                              onClick={() => openQuickPrice(drink)}
                              aria-label={`Edytuj cenę dla ${title}`}
                              title="Zmień cenę"
                            >
                              <Pencil size={12} aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="dl-add-price-btn"
                          onClick={() => openQuickPrice(drink)}
                        >
                          <Plus size={12} aria-hidden="true" />
                          <span>Dodaj cenę</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {canEditDrink && (
                    <div className="dl-card__owner-bar">
                      <button
                        type="button"
                        className="dl-owner-btn"
                        onClick={() => onEditDrink(drink)}
                        disabled={isDeleting}
                        aria-label={`Edytuj trunek ${title}`}
                      >
                        <Pencil size={13} aria-hidden="true" />
                        <span>Edytuj</span>
                      </button>
                      <button
                        type="button"
                        className="dl-owner-btn dl-owner-btn--danger"
                        onClick={() => setPendingDeleteDrink(drink)}
                        disabled={isDeleting}
                        aria-label={`Usuń trunek ${title}`}
                      >
                        <Trash2 size={13} aria-hidden="true" />
                        <span>{isDeleting ? 'Usuwanie…' : 'Usuń'}</span>
                      </button>
                    </div>
                  )}
                </article>
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmModal
        open={pendingDeleteDrink !== null}
        title="Usuń trunek z bazy"
        message={
          pendingDeleteDrink
            ? `Czy na pewno chcesz usunąć „${formatDrinkTitle(
                pendingDeleteDrink,
              )}”? Usunięcie trunku spowoduje również usunięcie wszystkich powiązanych z nim ocen, sesji degustacyjnych i wpisów w barku. Tej operacji nie można cofnąć.`
            : ''
        }
        confirmLabel="Usuń trunek"
        loading={
          pendingDeleteDrink !== null &&
          deletingDrinkId === pendingDeleteDrink.id
        }
        onConfirm={() => {
          if (!pendingDeleteDrink) return;
          const target = pendingDeleteDrink;
          void Promise.resolve(onDeleteDrink(target)).finally(() => {
            setPendingDeleteDrink(null);
          });
        }}
        onCancel={() => setPendingDeleteDrink(null)}
      />
    </section>
  );
};

export default DrinksList;
