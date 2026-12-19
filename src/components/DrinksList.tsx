import { useId, useMemo, useState } from 'react';
import type { ChangeEvent } from 'react';
import { Bookmark, BookmarkCheck, Plus, Search, X } from 'lucide-react';
import type { BarStatus } from '../lib/bar';
import {
  getCategoryLabel,
  type DrinkCategoryFilter,
  type DrinkRecord,
} from '../lib/drinks';
import './DrinksList.css';

const CATEGORY_FILTERS: ReadonlyArray<{ value: DrinkCategoryFilter; label: string }> = [
  { value: 'all', label: 'Wszystkie' },
  { value: 'beer', label: 'Piwo' },
  { value: 'whisky', label: 'Whisky' },
  { value: 'wine', label: 'Wino' },
];

const formatPrice = (price: number): string =>
  `${price.toLocaleString('pl-PL', { maximumFractionDigits: 2 })} zł`;

const formatAbv = (abv: number): string =>
  `${abv.toLocaleString('pl-PL', { maximumFractionDigits: 2 })}%`;

export interface DrinksListProps {
  drinks: DrinkRecord[];
  loading: boolean;
  error: string | null;
  barStatusByDrink: ReadonlyMap<string, BarStatus>;
  barPendingIds: ReadonlySet<string>;
  onSelectDrink: (drink: DrinkRecord) => void;
  onToggleBar: (drink: DrinkRecord) => void;
  onAddClick: () => void;
  onRetry: () => void;
}

const DrinksList = ({
  drinks,
  loading,
  error,
  barStatusByDrink,
  barPendingIds,
  onSelectDrink,
  onToggleBar,
  onAddClick,
  onRetry,
}: DrinksListProps) => {
  const searchId = useId();
  const [categoryFilter, setCategoryFilter] = useState<DrinkCategoryFilter>('all');
  const [query, setQuery] = useState('');

  const filteredDrinks = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return drinks.filter((drink) => {
      if (categoryFilter !== 'all' && drink.category.toLowerCase() !== categoryFilter) {
        return false;
      }
      if (!normalizedQuery) return true;
      const nameMatch = drink.name.toLowerCase().includes(normalizedQuery);
      const brandMatch = (drink.brand ?? '').toLowerCase().includes(normalizedQuery);
      return nameMatch || brandMatch;
    });
  }, [drinks, categoryFilter, query]);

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

  const hasActiveFilters = categoryFilter !== 'all' || query.trim() !== '';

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
            const active = categoryFilter === filter.value;
            return (
              <button
                key={filter.value}
                type="button"
                className={`dl-filter-btn${active ? ' is-active' : ''}`}
                aria-pressed={active}
                onClick={() => setCategoryFilter(filter.value)}
              >
                <span>{filter.label}</span>
                <span className="dl-filter-btn__count">{counts[filter.value]}</span>
              </button>
            );
          })}
        </div>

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
      </div>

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
              onClick={() => {
                setCategoryFilter('all');
                setQuery('');
              }}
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

            return (
              <li key={drink.id} className="dl-grid__item">
                <article className="dl-card">
                  <div className="dl-card__top-bar">
                    <div className="dl-card__head">
                      <span className={`dl-cat dl-cat--${drink.category.toLowerCase()}`}>
                        {getCategoryLabel(drink.category)}
                      </span>
                      {drink.style && <span className="dl-style">{drink.style}</span>}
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
                </article>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};

export default DrinksList;
