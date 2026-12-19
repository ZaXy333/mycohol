import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import type { ChangeEvent, MouseEvent } from 'react';
import type { User } from '@supabase/supabase-js';
import {
  Bookmark,
  Check,
  ChevronDown,
  ChevronUp,
  GlassWater,
  ListChecks,
  Sparkles,
  Star,
  Trash2,
  Wine,
  X,
} from 'lucide-react';
import {
  BAR_STATUS_OPTIONS,
  type BarItemRecord,
  type BarStatus,
} from '../lib/bar';
import {
  evaluateCocktail,
  fetchCocktailsWithIngredients,
  fetchIngredients,
  fetchMyIngredients,
  getAutoAvailableIngredientIds,
  toggleUserIngredient,
  type CocktailIngredientItem,
  type CocktailRecord,
  type EvaluatedCocktail,
  type IngredientGroup,
  type IngredientRecord,
} from '../lib/cocktails';
import { getCategoryLabel, type DrinkRecord } from '../lib/drinks';
import ConfirmModal from './ConfirmModal';
import '../styles/BarView.css';

type BarSubTab = 'bottles' | 'ingredients' | 'cocktails';

const INGREDIENT_IMPORTANCE_ORDER: Record<CocktailIngredientItem['categoryKey'], number> = {
  alcohols: 0,
  juices: 1,
  mixers: 2,
  syrups: 3,
  extras: 4,
};

const sortIngredientsByImportance = (
  items: readonly CocktailIngredientItem[],
): CocktailIngredientItem[] =>
  [...items].sort((a, b) => {
    const optDiff = Number(a.optional) - Number(b.optional);
    if (optDiff !== 0) return optDiff;
    const catDiff =
      INGREDIENT_IMPORTANCE_ORDER[a.categoryKey] -
      INGREDIENT_IMPORTANCE_ORDER[b.categoryKey];
    if (catDiff !== 0) return catDiff;
    return a.name.localeCompare(b.name, 'pl-PL');
  });

export interface BarViewProps {
  user: User;
  barItems: BarItemRecord[];
  barLoading: boolean;
  barError: string | null;
  barPendingIds: ReadonlySet<string>;
  onSelectDrink: (drink: DrinkRecord) => void;
  onUpdateBarStatus: (drinkId: string, status: BarStatus) => void;
  onRemoveFromBar: (drinkId: string) => void;
}

const BarView = ({
  user,
  barItems,
  barLoading,
  barError,
  barPendingIds,
  onSelectDrink,
  onUpdateBarStatus,
  onRemoveFromBar,
}: BarViewProps) => {
  const modalTitleId = useId();

  const [subTab, setSubTab] = useState<BarSubTab>('bottles');
  const [bottleFilter, setBottleFilter] = useState<BarStatus>('in_bar');

  const [allIngredients, setAllIngredients] = useState<IngredientRecord[]>([]);
  const [ingredientGroups, setIngredientGroups] = useState<IngredientGroup[]>([]);
  const [myIngredientIds, setMyIngredientIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [cocktails, setCocktails] = useState<CocktailRecord[]>([]);
  const [dataLoading, setDataLoading] = useState(true);
  const [dataError, setDataError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const [togglingIds, setTogglingIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [toggleError, setToggleError] = useState<string | null>(null);
  const [showMissingAlcohol, setShowMissingAlcohol] = useState(false);
  const [selectedCocktail, setSelectedCocktail] = useState<EvaluatedCocktail | null>(
    null,
  );
  const [pendingRemoveBottle, setPendingRemoveBottle] =
    useState<BarItemRecord | null>(null);

  useEffect(() => {
    let active = true;

    Promise.all([
      fetchIngredients(),
      fetchMyIngredients(user),
      fetchCocktailsWithIngredients(),
    ])
      .then(([ingredientsRes, myIds, cocktailList]) => {
        if (!active) return;
        setAllIngredients(ingredientsRes.all);
        setIngredientGroups(ingredientsRes.groups);
        setMyIngredientIds(new Set(myIds));
        setCocktails(cocktailList);
        setDataError(null);
        setDataLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setDataError(
          err instanceof Error
            ? err.message
            : 'Nie udało się załadować składników i przepisów.',
        );
        setDataLoading(false);
      });

    return () => {
      active = false;
    };
  }, [user, reloadTick]);

  useEffect(() => {
    if (!selectedCocktail) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSelectedCocktail(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedCocktail]);

  const handleRetryData = useCallback(() => {
    setDataLoading(true);
    setDataError(null);
    setReloadTick((prev) => prev + 1);
  }, []);

  const handleToggleIngredient = useCallback(
    async (ingredientId: string) => {
      const currentlyHas = myIngredientIds.has(ingredientId);
      const nextHas = !currentlyHas;

      setToggleError(null);
      setTogglingIds((prev) => {
        const next = new Set(prev);
        next.add(ingredientId);
        return next;
      });
      setMyIngredientIds((prev) => {
        const next = new Set(prev);
        if (nextHas) next.add(ingredientId);
        else next.delete(ingredientId);
        return next;
      });

      try {
        await toggleUserIngredient(ingredientId, nextHas, user);
      } catch (err) {
        setMyIngredientIds((prev) => {
          const reverted = new Set(prev);
          if (currentlyHas) reverted.add(ingredientId);
          else reverted.delete(ingredientId);
          return reverted;
        });
        setToggleError(
          err instanceof Error
            ? err.message
            : 'Nie udało się zaktualizować składnika.',
        );
      } finally {
        setTogglingIds((prev) => {
          const next = new Set(prev);
          next.delete(ingredientId);
          return next;
        });
      }
    },
    [myIngredientIds, user],
  );

  /* --- Butelki w barku ---------------------------------------------------- */
  const barCounts = useMemo(() => {
    const map: Record<BarStatus, number> = {
      in_bar: 0,
      finished: 0,
      wishlist: 0,
    };
    for (const item of barItems) {
      map[item.status] += 1;
    }
    return map;
  }, [barItems]);

  const filteredBarItems = useMemo(
    () => barItems.filter((item) => item.status === bottleFilter),
    [barItems, bottleFilter],
  );

  /* --- Dostępne składniki (user_ingredients + bonus z user_bar) ----------- */
  const autoAvailableIds = useMemo(
    () => getAutoAvailableIngredientIds(barItems, allIngredients),
    [barItems, allIngredients],
  );

  const effectiveIngredientIds = useMemo(() => {
    const combined = new Set<string>(myIngredientIds);
    for (const id of autoAvailableIds) {
      combined.add(id);
    }
    return combined;
  }, [myIngredientIds, autoAvailableIds]);

  /* --- Dopasowanie koktajli z priorytetem składników ---------------------- */
  const { readyCocktails, almostCocktails, missingAlcoholCocktails } = useMemo(() => {
    const ready: EvaluatedCocktail[] = [];
    const almost: EvaluatedCocktail[] = [];
    const missingAlc: EvaluatedCocktail[] = [];

    for (const cocktail of cocktails) {
      const evaluated = evaluateCocktail(cocktail, effectiveIngredientIds);
      if (evaluated.tier === 'ready' || evaluated.tier === 'ready_no_extras') {
        ready.push(evaluated);
      } else if (evaluated.tier === 'almost') {
        almost.push(evaluated);
      } else if (evaluated.tier === 'missing_alcohol') {
        missingAlc.push(evaluated);
      }
    }

    ready.sort((a, b) => {
      if (a.missingExtras.length !== b.missingExtras.length) {
        return a.missingExtras.length - b.missingExtras.length;
      }
      return a.cocktail.name.localeCompare(b.cocktail.name, 'pl-PL');
    });

    almost.sort((a, b) => {
      if (a.missingCore.length !== b.missingCore.length) {
        return a.missingCore.length - b.missingCore.length;
      }
      if (a.missingExtras.length !== b.missingExtras.length) {
        return a.missingExtras.length - b.missingExtras.length;
      }
      return a.cocktail.name.localeCompare(b.cocktail.name, 'pl-PL');
    });

    missingAlc.sort((a, b) => {
      if (a.missingCore.length !== b.missingCore.length) {
        return a.missingCore.length - b.missingCore.length;
      }
      return a.cocktail.name.localeCompare(b.cocktail.name, 'pl-PL');
    });

    return {
      readyCocktails: ready,
      almostCocktails: almost,
      missingAlcoholCocktails: missingAlc,
    };
  }, [cocktails, effectiveIngredientIds]);

  const handleBackdropClick = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget) {
      setSelectedCocktail(null);
    }
  };

  return (
    <section className="bv" aria-labelledby="bv-heading">
      <div className="bv-top">
        <div className="bv-heading-group">
          <h1 id="bv-heading" className="bv-title">
            Mój Barek
          </h1>
          <p className="bv-subtitle">
            Zarządzaj swoimi butelkami, zaznacz posiadane składniki i sprawdź, jakie drinki możesz przygotować.
          </p>
        </div>
      </div>

      {/* --- 3 przełączane podzakładki --------------------------------------- */}
      <div className="bv-tabs" role="tablist" aria-label="Sekcje barku">
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'bottles'}
          className={`bv-tabs__btn${subTab === 'bottles' ? ' is-active' : ''}`}
          onClick={() => setSubTab('bottles')}
        >
          <Bookmark size={16} aria-hidden="true" />
          <span>Moje butelki</span>
          <span className="bv-tabs__count">{barItems.length}</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'ingredients'}
          className={`bv-tabs__btn${subTab === 'ingredients' ? ' is-active' : ''}`}
          onClick={() => setSubTab('ingredients')}
        >
          <ListChecks size={16} aria-hidden="true" />
          <span>Składniki</span>
          <span className="bv-tabs__count">{effectiveIngredientIds.size}</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'cocktails'}
          className={`bv-tabs__btn${subTab === 'cocktails' ? ' is-active' : ''}`}
          onClick={() => setSubTab('cocktails')}
        >
          <Sparkles size={16} aria-hidden="true" />
          <span>Co mogę zrobić?</span>
          <span className="bv-tabs__count">{readyCocktails.length}</span>
        </button>
      </div>

      {/* ==================================================================== */}
      {/* Podzakładka 1: Moje butelki                                          */}
      {/* ==================================================================== */}
      {subTab === 'bottles' && (
        <div className="bv-panel">
          <div className="bv-filters" role="group" aria-label="Status w barku">
            {BAR_STATUS_OPTIONS.map((opt) => {
              const active = bottleFilter === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  className={`bv-filter-btn${active ? ' is-active' : ''}`}
                  aria-pressed={active}
                  onClick={() => setBottleFilter(opt.value)}
                >
                  <span>{opt.label}</span>
                  <span className="bv-filter-btn__count">{barCounts[opt.value]}</span>
                </button>
              );
            })}
          </div>

          {barLoading ? (
            <div className="bv-state" role="status" aria-live="polite">
              Ładowanie zawartości barku…
            </div>
          ) : barError ? (
            <div className="bv-state bv-state--error" role="alert">
              <p className="bv-state__text">{barError}</p>
            </div>
          ) : filteredBarItems.length === 0 ? (
            <div className="bv-state">
              <Wine size={28} className="bv-state__icon" aria-hidden="true" />
              <p className="bv-state__text">
                {bottleFilter === 'in_bar'
                  ? 'Nie masz jeszcze żadnych butelek w barku. Kliknij „+ Barek” przy wybranym trunku w zakładce Baza.'
                  : bottleFilter === 'finished'
                    ? 'Brak pozycji oznaczonych jako wypite.'
                    : 'Twoja lista życzeń (wishlist) jest pusta.'}
              </p>
            </div>
          ) : (
            <ul className="bv-bottles-list">
              {filteredBarItems.map((item) => {
                const drink = item.drink;
                const isPending = barPendingIds.has(item.drink_id);

                return (
                  <li key={item.drink_id} className="bv-bottle-card">
                    <div className="bv-bottle-card__main">
                      {drink ? (
                        <>
                          <div className="bv-badges">
                            <span
                              className={`bv-cat bv-cat--${drink.category.toLowerCase()}`}
                            >
                              {getCategoryLabel(drink.category)}
                            </span>
                            {drink.style && (
                              <span className="bv-pill">{drink.style}</span>
                            )}
                            {drink.abv !== null && (
                              <span className="bv-pill">
                                {drink.abv.toLocaleString('pl-PL', {
                                  maximumFractionDigits: 2,
                                })}
                                %
                              </span>
                            )}
                            {drink.price !== null && (
                              <span className="bv-pill">
                                {drink.price.toLocaleString('pl-PL', {
                                  maximumFractionDigits: 2,
                                })}{' '}
                                zł
                              </span>
                            )}
                          </div>

                          <div className="bv-bottle-card__title-group">
                            {drink.brand && (
                              <span className="bv-bottle-card__brand">
                                {drink.brand}
                              </span>
                            )}
                            <h2 className="bv-bottle-card__name">{drink.name}</h2>
                          </div>
                        </>
                      ) : (
                        <p className="bv-missing-text">Usunięty trunek</p>
                      )}
                    </div>

                    <div className="bv-bottle-card__controls">
                      <select
                        className="bv-select"
                        aria-label={`Status dla ${drink?.name ?? 'trunku'}`}
                        value={item.status}
                        disabled={isPending}
                        onChange={(e: ChangeEvent<HTMLSelectElement>) =>
                          onUpdateBarStatus(
                            item.drink_id,
                            e.target.value as BarStatus,
                          )
                        }
                      >
                        {BAR_STATUS_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>

                      {drink && (
                        <button
                          type="button"
                          className="bv-btn bv-btn--primary"
                          onClick={() => onSelectDrink(drink)}
                        >
                          <Star size={14} aria-hidden="true" />
                          <span>Oceń</span>
                        </button>
                      )}

                      <button
                        type="button"
                        className="bv-btn bv-btn--secondary"
                        disabled={isPending}
                        onClick={() => setPendingRemoveBottle(item)}
                        aria-label={`Usuń ${drink?.name ?? 'trunek'} z barku`}
                      >
                        <Trash2 size={14} aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {/* ==================================================================== */}
      {/* Podzakładka 2: Składniki                                             */}
      {/* ==================================================================== */}
      {subTab === 'ingredients' && (
        <div className="bv-panel">
          {autoAvailableIds.size > 0 && (
            <p className="bv-info-banner">
              Uwzględniono automatycznie{' '}
              <strong>{autoAvailableIds.size}</strong>{' '}
              {autoAvailableIds.size === 1 ? 'składnik' : 'składniki/ów'} z Twoich
              butelek oznaczonych jako „Mam w barku”.
            </p>
          )}

          {toggleError && (
            <p className="bv-error-banner" role="alert">
              {toggleError}
            </p>
          )}

          {dataLoading ? (
            <div className="bv-state" role="status" aria-live="polite">
              Ładowanie listy składników…
            </div>
          ) : dataError ? (
            <div className="bv-state bv-state--error" role="alert">
              <p className="bv-state__text">{dataError}</p>
              <button
                type="button"
                className="bv-btn bv-btn--secondary"
                onClick={handleRetryData}
              >
                Spróbuj ponownie
              </button>
            </div>
          ) : ingredientGroups.length === 0 ? (
            <div className="bv-state">
              <p className="bv-state__text">
                Tabela składników jest pusta. Dodaj składniki w Supabase, aby
                zarządzać zawartością barku.
              </p>
            </div>
          ) : (
            <div className="bv-ing-groups">
              {ingredientGroups.map((group) => {
                const ownedCount = group.items.reduce(
                  (sum, item) =>
                    sum + (effectiveIngredientIds.has(item.id) ? 1 : 0),
                  0,
                );

                return (
                  <section key={group.key} className="bv-card">
                    <div className="bv-card__head">
                      <h2 className="bv-card__title">{group.label}</h2>
                      <span className="bv-pill">
                        {ownedCount} / {group.items.length}
                      </span>
                    </div>

                    <ul className="bv-ing-list">
                      {group.items.map((ing) => {
                        const isSaved = myIngredientIds.has(ing.id);
                        const isAuto = !isSaved && autoAvailableIds.has(ing.id);
                        const isActive = isSaved || isAuto;
                        const isBusy = togglingIds.has(ing.id);

                        return (
                          <li key={ing.id}>
                            <button
                              type="button"
                              className={`bv-ing-pill${
                                isSaved
                                  ? ' is-selected'
                                  : isAuto
                                    ? ' is-auto'
                                    : ''
                              }`}
                              aria-pressed={isActive}
                              disabled={isBusy}
                              onClick={() => void handleToggleIngredient(ing.id)}
                              title={
                                isAuto
                                  ? 'Dostępne automatycznie z Twoich butelek w barku (kliknij, aby też zapisać ręcznie)'
                                  : undefined
                              }
                            >
                              {isActive && (
                                <Check
                                  size={14}
                                  className="bv-ing-pill__icon"
                                  aria-hidden="true"
                                />
                              )}
                              <span>{ing.name}</span>
                              {isAuto && (
                                <span className="bv-ing-pill__auto">z barku</span>
                              )}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ==================================================================== */}
      {/* Podzakładka 3: Co mogę zrobić? (Proponowane drinki)                  */}
      {/* ==================================================================== */}
      {subTab === 'cocktails' && (
        <div className="bv-panel">
          {dataLoading ? (
            <div className="bv-state" role="status" aria-live="polite">
              Dopasowywanie przepisów do Twoich składników…
            </div>
          ) : dataError ? (
            <div className="bv-state bv-state--error" role="alert">
              <p className="bv-state__text">{dataError}</p>
              <button
                type="button"
                className="bv-btn bv-btn--secondary"
                onClick={handleRetryData}
              >
                Spróbuj ponownie
              </button>
            </div>
          ) : cocktails.length === 0 ? (
            <div className="bv-state">
              <GlassWater size={28} className="bv-state__icon" aria-hidden="true" />
              <p className="bv-state__text">
                Brak przepisów na koktajle w bazie Supabase.
              </p>
            </div>
          ) : readyCocktails.length === 0 &&
            almostCocktails.length === 0 &&
            missingAlcoholCocktails.length === 0 ? (
            <div className="bv-state">
              <GlassWater size={28} className="bv-state__icon" aria-hidden="true" />
              <p className="bv-state__text">
                Nie znaleziono drinków pasujących do obecnych składników. Zaznacz
                posiadane składniki w zakładce „Składniki” lub dodaj butelki do barku.
              </p>
              <button
                type="button"
                className="bv-btn bv-btn--primary"
                onClick={() => setSubTab('ingredients')}
              >
                <ListChecks size={16} aria-hidden="true" />
                <span>Wybierz składniki</span>
              </button>
            </div>
          ) : (
            <div className="bv-cocktail-sections">
              <p className="bv-priority-hint">
                Uwzględniamy ważność składników: brak <strong>dodatku</strong> (np.
                cytryny, mięty) nie blokuje drinka, natomiast brak{' '}
                <strong>alkoholu bazowego</strong> trafia do osobnej sekcji poniżej.
              </p>

              {/* Sekcja 1: Gotowe do zrobienia (100% lub brak tylko dodatków) */}
              <section className="bv-cocktail-section" aria-labelledby="bv-ready-heading">
                <div className="bv-section-head">
                  <h2 id="bv-ready-heading" className="bv-section-title">
                    Gotowe do zrobienia
                  </h2>
                  <span className="bv-status-badge bv-status-badge--ready">
                    {readyCocktails.length}
                  </span>
                </div>

                {readyCocktails.length === 0 ? (
                  <p className="bv-section-empty">
                    Brak gotowych drinków — sprawdź propozycje poniżej, do których
                    masz już alkohol bazowy.
                  </p>
                ) : (
                  <ul className="bv-cocktails-grid">
                    {readyCocktails.map((entry) => {
                      const isFull = entry.tier === 'ready';
                      return (
                        <li key={entry.cocktail.id} className="bv-cocktail-item">
                          <button
                            type="button"
                            className={`bv-cocktail-card ${
                              isFull
                                ? 'bv-cocktail-card--ready'
                                : 'bv-cocktail-card--ready-soft'
                            }`}
                            onClick={() => setSelectedCocktail(entry)}
                          >
                            <div className="bv-cocktail-card__top">
                              <span
                                className={`bv-status-badge ${
                                  isFull
                                    ? 'bv-status-badge--ready'
                                    : 'bv-status-badge--ready-soft'
                                }`}
                              >
                                {isFull ? '100% składników' : 'Gotowy (bez dodatku)'}
                              </span>
                              {entry.cocktail.glass && (
                                <span className="bv-pill">{entry.cocktail.glass}</span>
                              )}
                            </div>

                            <h3 className="bv-cocktail-card__name">
                              {entry.cocktail.name}
                            </h3>

                            {entry.cocktail.description && (
                              <p className="bv-cocktail-card__desc">
                                {entry.cocktail.description}
                              </p>
                            )}

                            {isFull ? (
                              <p className="bv-cocktail-card__ings">
                                {entry.cocktail.ingredients
                                  .map((i) => i.name)
                                  .join(' · ')}
                              </p>
                            ) : (
                              <p className="bv-cocktail-card__extra-note">
                                <strong>Opcjonalnie brakuje dodatku:</strong>{' '}
                                {entry.missingExtras.map((i) => i.name).join(', ')}
                              </p>
                            )}

                            <span className="bv-cocktail-card__cta">
                              Zobacz przepis →
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              {/* Sekcja 2: Prawie gotowe (masz alkohol, brakuje 1–2 soków/mixerów/syropów) */}
              <section className="bv-cocktail-section" aria-labelledby="bv-almost-heading">
                <div className="bv-section-head">
                  <h2 id="bv-almost-heading" className="bv-section-title">
                    Brakuje 1–2 składników (masz alkohol)
                  </h2>
                  <span className="bv-status-badge bv-status-badge--almost">
                    {almostCocktails.length}
                  </span>
                </div>

                {almostCocktails.length === 0 ? (
                  <p className="bv-section-empty">
                    Brak drinków, w których masz alkohol, a brakuje tylko 1–2 soków,
                    mixerów lub syropów.
                  </p>
                ) : (
                  <ul className="bv-cocktails-grid">
                    {almostCocktails.map((entry) => (
                      <li key={entry.cocktail.id} className="bv-cocktail-item">
                        <button
                          type="button"
                          className="bv-cocktail-card"
                          onClick={() => setSelectedCocktail(entry)}
                        >
                          <div className="bv-cocktail-card__top">
                            <span className="bv-status-badge bv-status-badge--almost">
                              {entry.missingCore.length === 1
                                ? 'Brakuje 1 składnika'
                                : 'Brakuje 2 składników'}
                            </span>
                            {entry.cocktail.glass && (
                              <span className="bv-pill">{entry.cocktail.glass}</span>
                            )}
                          </div>

                          <h3 className="bv-cocktail-card__name">
                            {entry.cocktail.name}
                          </h3>

                          <p className="bv-cocktail-card__missing">
                            <strong>Brakuje:</strong>{' '}
                            {entry.missingCore.map((i) => i.name).join(', ')}
                          </p>

                          {entry.missingExtras.length > 0 && (
                            <p className="bv-cocktail-card__extra-note">
                              + dodatek:{' '}
                              {entry.missingExtras.map((i) => i.name).join(', ')}
                            </p>
                          )}

                          <span className="bv-cocktail-card__cta">
                            Zobacz przepis →
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {/* Sekcja 3 (zwijana): Wymagają dokupienia alkoholu bazowego */}
              {missingAlcoholCocktails.length > 0 && (
                <section
                  className="bv-cocktail-section"
                  aria-labelledby="bv-missing-alc-heading"
                >
                  <button
                    type="button"
                    className="bv-collapse-toggle"
                    aria-expanded={showMissingAlcohol}
                    onClick={() => setShowMissingAlcohol((prev) => !prev)}
                  >
                    <span id="bv-missing-alc-heading" className="bv-collapse-toggle__title">
                      Wymagają dokupienia alkoholu ({missingAlcoholCocktails.length})
                    </span>
                    <span className="bv-collapse-toggle__right">
                      <span className="bv-status-badge bv-status-badge--alcohol">
                        Brak alkoholu
                      </span>
                      {showMissingAlcohol ? (
                        <ChevronUp size={18} aria-hidden="true" />
                      ) : (
                        <ChevronDown size={18} aria-hidden="true" />
                      )}
                    </span>
                  </button>

                  {showMissingAlcohol && (
                    <ul className="bv-cocktails-grid">
                      {missingAlcoholCocktails.map((entry) => (
                        <li key={entry.cocktail.id} className="bv-cocktail-item">
                          <button
                            type="button"
                            className="bv-cocktail-card bv-cocktail-card--alcohol"
                            onClick={() => setSelectedCocktail(entry)}
                          >
                            <div className="bv-cocktail-card__top">
                              <span className="bv-status-badge bv-status-badge--alcohol">
                                Brakuje alkoholu
                              </span>
                              {entry.cocktail.glass && (
                                <span className="bv-pill">{entry.cocktail.glass}</span>
                              )}
                            </div>

                            <h3 className="bv-cocktail-card__name">
                              {entry.cocktail.name}
                            </h3>

                            <p className="bv-cocktail-card__alcohol-missing">
                              <strong>Brak alkoholu:</strong>{' '}
                              {entry.missingAlcohols.map((i) => i.name).join(', ')}
                            </p>

                            {entry.missingCore.length > 0 && (
                              <p className="bv-cocktail-card__missing">
                                <strong>+ składnik:</strong>{' '}
                                {entry.missingCore.map((i) => i.name).join(', ')}
                              </p>
                            )}

                            <span className="bv-cocktail-card__cta">
                              Zobacz przepis →
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              )}
            </div>
          )}
        </div>
      )}

      {/* ==================================================================== */}
      {/* Modal przepisu koktajlu                                              */}
      {/* ==================================================================== */}
      {selectedCocktail && (
        <div className="bv-backdrop" onClick={handleBackdropClick}>
          <div
            className="bv-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby={modalTitleId}
          >
            <header className="bv-dialog__head">
              <div className="bv-dialog__title-group">
                <div className="bv-badges">
                  <span
                    className={`bv-status-badge ${
                      selectedCocktail.tier === 'ready'
                        ? 'bv-status-badge--ready'
                        : selectedCocktail.tier === 'ready_no_extras'
                          ? 'bv-status-badge--ready-soft'
                          : selectedCocktail.tier === 'almost'
                            ? 'bv-status-badge--almost'
                            : 'bv-status-badge--alcohol'
                    }`}
                  >
                    {selectedCocktail.tier === 'ready'
                      ? '100% składników'
                      : selectedCocktail.tier === 'ready_no_extras'
                        ? 'Gotowy (brak dodatku)'
                        : selectedCocktail.tier === 'almost'
                          ? `Brakuje ${selectedCocktail.missingCore.length} ${
                              selectedCocktail.missingCore.length === 1
                                ? 'składnika'
                                : 'składników'
                            }`
                          : 'Brakuje alkoholu'}
                  </span>
                  {selectedCocktail.cocktail.glass && (
                    <span className="bv-pill">
                      Szkło: {selectedCocktail.cocktail.glass}
                    </span>
                  )}
                </div>
                <h2 id={modalTitleId} className="bv-dialog__title">
                  {selectedCocktail.cocktail.name}
                </h2>
                {selectedCocktail.cocktail.description && (
                  <p className="bv-dialog__desc">
                    {selectedCocktail.cocktail.description}
                  </p>
                )}
              </div>

              <button
                type="button"
                className="bv-dialog__close"
                onClick={() => setSelectedCocktail(null)}
                aria-label="Zamknij przepis"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </header>

            <div className="bv-dialog__section">
              <h3 className="bv-dialog__subhead">Składniki i proporcje</h3>
              <ul className="bv-recipe-ings">
                {sortIngredientsByImportance(selectedCocktail.cocktail.ingredients).map(
                  (item) => {
                    const hasIngredient = effectiveIngredientIds.has(item.ingredient_id);
                    const isAuto =
                      !myIngredientIds.has(item.ingredient_id) &&
                      autoAvailableIds.has(item.ingredient_id);
                    const isExtra = item.optional || item.categoryKey === 'extras';
                    const isAlcohol = item.categoryKey === 'alcohols' && !item.optional;

                    const statusClass = hasIngredient
                      ? 'is-have'
                      : isAlcohol
                        ? 'is-missing-alcohol'
                        : isExtra
                          ? 'is-missing-extra'
                          : 'is-missing-core';

                    return (
                      <li
                        key={`${item.ingredient_id}-${item.name}`}
                        className={`bv-recipe-ing ${statusClass}`}
                      >
                        <span className="bv-recipe-ing__left">
                          <span
                            className={`bv-recipe-ing__dot ${statusClass}`}
                            aria-hidden="true"
                          />
                          <span className="bv-recipe-ing__name">
                            {item.name}
                            {isAuto && (
                              <span className="bv-recipe-ing__opt"> · z barku</span>
                            )}
                            {!hasIngredient && isAlcohol && (
                              <span className="bv-recipe-ing__tag bv-recipe-ing__tag--alcohol">
                                brak alkoholu
                              </span>
                            )}
                            {!hasIngredient && !isAlcohol && isExtra && (
                              <span className="bv-recipe-ing__tag bv-recipe-ing__tag--extra">
                                dodatek – można pominąć
                              </span>
                            )}
                            {!hasIngredient && !isAlcohol && !isExtra && (
                              <span className="bv-recipe-ing__tag bv-recipe-ing__tag--core">
                                brakuje
                              </span>
                            )}
                          </span>
                        </span>
                        {item.amount && (
                          <span className="bv-recipe-ing__amount">{item.amount}</span>
                        )}
                      </li>
                    );
                  },
                )}
              </ul>
            </div>

            {selectedCocktail.cocktail.instructions && (
              <div className="bv-dialog__section">
                <h3 className="bv-dialog__subhead">Przygotowanie</h3>
                <p className="bv-recipe-steps">
                  {selectedCocktail.cocktail.instructions}
                </p>
              </div>
            )}

            <footer className="bv-dialog__footer">
              <button
                type="button"
                className="bv-btn bv-btn--primary"
                onClick={() => setSelectedCocktail(null)}
              >
                Zamknij
              </button>
            </footer>
          </div>
        </div>
      )}

      <ConfirmModal
        open={pendingRemoveBottle !== null}
        title="Usuń z barku"
        message={
          pendingRemoveBottle
            ? `Czy na pewno chcesz usunąć „${
                pendingRemoveBottle.drink
                  ? `${pendingRemoveBottle.drink.brand ? `${pendingRemoveBottle.drink.brand} ` : ''}${pendingRemoveBottle.drink.name}`
                  : 'ten trunek'
              }” ze swojego barku?`
            : ''
        }
        confirmLabel="Usuń z barku"
        loading={
          pendingRemoveBottle !== null &&
          barPendingIds.has(pendingRemoveBottle.drink_id)
        }
        onConfirm={() => {
          if (!pendingRemoveBottle) return;
          onRemoveFromBar(pendingRemoveBottle.drink_id);
          setPendingRemoveBottle(null);
        }}
        onCancel={() => setPendingRemoveBottle(null)}
      />
    </section>
  );
};

export default BarView;
