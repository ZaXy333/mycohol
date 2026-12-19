import { useId, useMemo, useState } from 'react';
import type { ChangeEvent } from 'react';
import {
  Bookmark,
  BookmarkCheck,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { BarStatus } from '../lib/bar';
import {
  getCategoryLabel,
  type DrinkCategoryFilter,
  type DrinkRecord,
} from '../lib/drinks';
import {
  WHISKY_AGE_OPTIONS,
  matchesWhiskyAge,
  parseWhiskyClassification,
  type WhiskyAgeFilter,
} from '../utils/whisky';
import ConfirmModal from './ConfirmModal';
import MultiSelectFilter from './MultiSelectFilter';
import '../styles/DrinksList.css';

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
  `${price.toLocaleString('pl-PL', { maximumFractionDigits: 2 })} zł`;

const formatAbv = (abv: number): string =>
  `${abv.toLocaleString('pl-PL', { maximumFractionDigits: 2 })}%`;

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

  /** Trunki z aktualnie wybranych kategorii – źródło dynamicznych filtrów. */
  const drinksInCategory = useMemo(
    () =>
      selectedCategories.length === 0
        ? drinks
        : drinks.filter((d) =>
            selectedCategories.includes(d.category.toLowerCase() as SelectableCategory),
          ),
    [drinks, selectedCategories],
  );

  /** Mapa klasyfikacji whisky (Typ / Region / Wiek) po ID trunku. */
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
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pl-PL'));
  }, [drinksInCategory, whiskyInfoById]);

  const availableRegions = useMemo(() => {
    if (!hasWhiskySelected) return [];
    const set = new Set<string>();
    for (const d of drinksInCategory) {
      const region = whiskyInfoById.get(d.id)?.region;
      if (region) set.add(region);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pl-PL'));
  }, [drinksInCategory, hasWhiskySelected, whiskyInfoById]);

  const availableCountries = useMemo(() => {
    const set = new Set<string>();
    for (const d of drinksInCategory) {
      const country = d.country?.trim();
      if (country) set.add(country);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pl-PL'));
  }, [drinksInCategory]);

  const effectiveStyles = useMemo(
    () => selectedStyles.filter((s) => availableStyles.includes(s)),
    [selectedStyles, availableStyles],
  );
  const effectiveRegions = useMemo(
    () => selectedRegions.filter((r) => availableRegions.includes(r)),
    [selectedRegions, availableRegions],
  );
  const effectiveCountries = useMemo(
    () => selectedCountries.filter((c) => availableCountries.includes(c)),
    [selectedCountries, availableCountries],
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
          matchesWhiskyAge(drink.name, ageOpt),
        );
        if (!matchesAnyAge) return false;
      }

      if (!normalizedQuery) return true;
      const nameMatch = drink.name.toLowerCase().includes(normalizedQuery);
      const brandMatch = (drink.brand ?? '').toLowerCase().includes(normalizedQuery);
      return nameMatch || brandMatch;
    });

    if (sortBy === 'newest') {
      return filtered;
    }

    return [...filtered].sort((a, b) => {
      switch (sortBy) {
        case 'name_asc':
          return a.name.localeCompare(b.name, 'pl-PL');
        case 'name_desc':
          return b.name.localeCompare(a.name, 'pl-PL');
        case 'brand_asc': {
          const ba = a.brand?.trim() || null;
          const bb = b.brand?.trim() || null;
          if (ba === null && bb === null) return a.name.localeCompare(b.name, 'pl-PL');
          if (ba === null) return 1;
          if (bb === null) return -1;
          const diff = ba.localeCompare(bb, 'pl-PL');
          return diff !== 0 ? diff : a.name.localeCompare(b.name, 'pl-PL');
        }
        case 'price_asc': {
          const diff = compareNullableNumber(a.price, b.price, 'asc');
          return diff !== 0 ? diff : a.name.localeCompare(b.name, 'pl-PL');
        }
        case 'price_desc': {
          const diff = compareNullableNumber(a.price, b.price, 'desc');
          return diff !== 0 ? diff : a.name.localeCompare(b.name, 'pl-PL');
        }
        case 'abv_asc': {
          const diff = compareNullableNumber(a.abv, b.abv, 'asc');
          return diff !== 0 ? diff : a.name.localeCompare(b.name, 'pl-PL');
        }
        case 'abv_desc': {
          const diff = compareNullableNumber(a.abv, b.abv, 'desc');
          return diff !== 0 ? diff : a.name.localeCompare(b.name, 'pl-PL');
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

          {hasWhiskySelected && availableRegions.length > 0 && (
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

          {availableCountries.length > 0 && (
            <div className="dl-adv-field">
              <MultiSelectFilter
                label="Pochodzenie"
                emptyLabel="Pochodzenie: Wszystkie"
                options={availableCountries.map((c) => ({ value: c, label: c }))}
                selected={effectiveCountries}
                onChange={setSelectedCountries}
              />
            </div>
          )}

          {hasWhiskySelected && (
            <div className="dl-adv-field">
              <MultiSelectFilter
                label="Wiek"
                emptyLabel="Wiek: Dowolny"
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
            const isOwner = drink.created_by === currentUserId;
            const isDeleting = deletingDrinkId === drink.id;
            const whiskyInfo = whiskyInfoById.get(drink.id);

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

                  <button
                    type="button"
                    className="dl-card__main"
                    onClick={() => onSelectDrink(drink)}
                  >
                    <div className="dl-card__body">
                      {drink.brand && <p className="dl-card__brand">{drink.brand}</p>}
                      <h2 className="dl-card__name">{drink.name}</h2>
                    </div>

                    <div className="dl-card__meta">
                      {drink.country && (
                        <span className="dl-meta-item">{drink.country}</span>
                      )}
                      {drink.serving && (
                        <span className="dl-meta-item">{drink.serving}</span>
                      )}
                      {drink.abv !== null && (
                        <span className="dl-meta-item">{formatAbv(drink.abv)}</span>
                      )}
                      {drink.price !== null && (
                        <span className="dl-meta-item dl-meta-item--price">
                          {formatPrice(drink.price)}
                        </span>
                      )}
                    </div>

                    <span className="dl-card__cta">Oceń trunek →</span>
                  </button>

                  {isOwner && (
                    <div className="dl-card__owner-bar">
                      <button
                        type="button"
                        className="dl-owner-btn"
                        onClick={() => onEditDrink(drink)}
                        disabled={isDeleting}
                        aria-label={`Edytuj trunek ${drink.name}`}
                      >
                        <Pencil size={13} aria-hidden="true" />
                        <span>Edytuj</span>
                      </button>
                      <button
                        type="button"
                        className="dl-owner-btn dl-owner-btn--danger"
                        onClick={() => setPendingDeleteDrink(drink)}
                        disabled={isDeleting}
                        aria-label={`Usuń trunek ${drink.name}`}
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
            ? `Czy na pewno chcesz usunąć „${
                pendingDeleteDrink.brand
                  ? `${pendingDeleteDrink.brand} ${pendingDeleteDrink.name}`
                  : pendingDeleteDrink.name
              }”? Usunięcie trunku spowoduje również usunięcie wszystkich powiązanych z nim ocen, sesji degustacyjnych i wpisów w barku. Tej operacji nie można cofnąć.`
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
