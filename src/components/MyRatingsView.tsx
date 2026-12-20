import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, MouseEvent } from 'react';
import type { User } from '@supabase/supabase-js';
import {
  ArrowRight,
  Calendar,
  Check,
  Copy,
  Pencil,
  Plus,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {
  deleteRating,
  formatDrinkTitle,
  getCategoryLabel,
  updateRatingDate,
  type DrinkCategory,
  type DrinkCategoryFilter,
  type DrinkRecord,
} from '../lib/drinks';
import {
  fetchUserRatings,
  formatSavedRatingForExcel,
  getRatingNotes,
  getRatingValueForMoney,
  type RatingRecord,
} from '../lib/ratings';
import {
  formatDatePl,
  getRatingDateSource,
  parseDateValue,
  toIsoDateInput,
} from '../utils/date';
import { getTier, getTierLabel, round } from '../utils/scoring';
import ConfirmModal from './ConfirmModal';
import type { OpenAddDrinkOptions } from './GroupsView';
import PolishDatePicker from './PolishDatePicker';
import '../styles/MyRatingsView.css';

type RatingsSortOrder = 'newest' | 'oldest';
type PickerCategoryFilter = 'all' | DrinkCategory;

const HISTORY_CATEGORIES: ReadonlyArray<{
  value: DrinkCategoryFilter;
  label: string;
}> = [
  { value: 'all', label: 'Wszystkie' },
  { value: 'beer', label: 'Piwo' },
  { value: 'whisky', label: 'Whisky' },
  { value: 'wine', label: 'Wino' },
];

const PICKER_CATEGORIES: ReadonlyArray<{
  value: PickerCategoryFilter;
  label: string;
}> = [
  { value: 'all', label: 'Wszystkie' },
  { value: 'beer', label: 'Piwo' },
  { value: 'whisky', label: 'Whisky' },
  { value: 'wine', label: 'Wino' },
  { value: 'other', label: 'Inne' },
];

const BUY_AGAIN_LABELS: Record<string, string> = {
  yes: 'Kupię ponownie: Tak',
  maybe: 'Kupię ponownie: Może',
  no: 'Kupię ponownie: Nie',
};

const copyTextToClipboard = async (text: string): Promise<boolean> => {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fallback poniżej */
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.className = 'mrv-clipboard-proxy';
    area.setAttribute('readonly', '');
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
};

export interface MyRatingsViewProps {
  user: User;
  drinks: DrinkRecord[];
  refreshKey: number;
  isAddDrinkModalOpen?: boolean;
  onSelectDrink: (drink: DrinkRecord) => void;
  onEditRating: (rating: RatingRecord) => void;
  onRatingsChanged: () => void;
  onOpenAddDrink: (options?: OpenAddDrinkOptions) => void;
}

const MyRatingsView = ({
  user,
  drinks,
  refreshKey,
  isAddDrinkModalOpen = false,
  onSelectDrink,
  onEditRating,
  onRatingsChanged,
  onOpenAddDrink,
}: MyRatingsViewProps) => {
  const sortId = useId();
  const pickerTitleId = useId();

  const [ratings, setRatings] = useState<RatingRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);

  const [historyCategory, setHistoryCategory] =
    useState<DrinkCategoryFilter>('all');
  const [historySort, setHistorySort] = useState<RatingsSortOrder>('newest');
  const [historyQuery, setHistoryQuery] = useState('');

  const [editingDateId, setEditingDateId] = useState<string | null>(null);
  const [savingDateId, setSavingDateId] = useState<string | null>(null);
  const [copiedRatingId, setCopiedRatingId] = useState<string | null>(null);
  const [pendingDeleteRating, setPendingDeleteRating] =
    useState<RatingRecord | null>(null);
  const [deletingRatingId, setDeletingRatingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Modal wyboru trunku do nowej degustacji / oceny
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');
  const [pickerCategory, setPickerCategory] =
    useState<PickerCategoryFilter>('all');

  const copyTimerRef = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(copyTimerRef.current), []);

  useEffect(() => {
    let active = true;

    fetchUserRatings(user.id)
      .then((rows) => {
        if (!active) return;
        setRatings(rows);
        setError(null);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : 'Nie udało się załadować Twoich ocen.',
        );
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [user.id, refreshKey, retryTick]);

  useEffect(() => {
    if (!pickerOpen || isAddDrinkModalOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setPickerOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pickerOpen, isAddDrinkModalOpen]);

  const handleRetry = useCallback(() => {
    setLoading(true);
    setError(null);
    setRetryTick((prev) => prev + 1);
  }, []);

  const handleCopyExcel = useCallback(async (rating: RatingRecord) => {
    const row = formatSavedRatingForExcel(rating);
    if (!row) return;
    const ok = await copyTextToClipboard(row);
    if (!ok) return;
    setCopiedRatingId(rating.id);
    window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopiedRatingId(null), 2200);
  }, []);

  const confirmDeleteRating = useCallback(async () => {
    if (!pendingDeleteRating) return;
    const rating = pendingDeleteRating;
    setActionError(null);
    setDeletingRatingId(rating.id);
    try {
      await deleteRating(rating.id, user);
      setRatings((prev) => prev.filter((item) => item.id !== rating.id));
      setPendingDeleteRating(null);
      onRatingsChanged();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Nie udało się usunąć oceny.',
      );
      setPendingDeleteRating(null);
    } finally {
      setDeletingRatingId(null);
    }
  }, [pendingDeleteRating, user, onRatingsChanged]);

  const handleQuickDateChange = useCallback(
    async (ratingId: string, nextIsoDay: string) => {
      setActionError(null);
      setSavingDateId(ratingId);
      try {
        const savedIso = await updateRatingDate(ratingId, nextIsoDay, user);
        setRatings((prev) =>
          prev.map((item) =>
            item.id === ratingId
              ? { ...item, created_at: savedIso, tasting_date: undefined }
              : item,
          ),
        );
        setEditingDateId(null);
        onRatingsChanged();
      } catch (err) {
        setActionError(
          err instanceof Error
            ? err.message
            : 'Nie udało się zmienić daty oceny.',
        );
      } finally {
        setSavingDateId(null);
      }
    },
    [user, onRatingsChanged],
  );

  const historyCounts = useMemo(() => {
    const map: Record<DrinkCategoryFilter, number> = {
      all: ratings.length,
      beer: 0,
      whisky: 0,
      wine: 0,
    };
    for (const r of ratings) {
      const cat = r.drink?.category.toLowerCase();
      if (cat === 'beer' || cat === 'whisky' || cat === 'wine') {
        map[cat] += 1;
      }
    }
    return map;
  }, [ratings]);

  const visibleRatings = useMemo(() => {
    const q = historyQuery.trim().toLowerCase();
    const filtered = ratings.filter((r) => {
      if (
        historyCategory !== 'all' &&
        r.drink?.category.toLowerCase() !== historyCategory
      ) {
        return false;
      }
      if (!q) return true;
      const title = r.drink ? formatDrinkTitle(r.drink).toLowerCase() : '';
      const comment = (r.comment ?? '').toLowerCase();
      const style = (r.drink?.style ?? '').toLowerCase();
      return title.includes(q) || comment.includes(q) || style.includes(q);
    });

    return [...filtered].sort((a, b) => {
      const ta = parseDateValue(getRatingDateSource(a))?.getTime() ?? 0;
      const tb = parseDateValue(getRatingDateSource(b))?.getTime() ?? 0;
      return historySort === 'newest' ? tb - ta : ta - tb;
    });
  }, [ratings, historyCategory, historySort, historyQuery]);

  const filteredPickerDrinks = useMemo(() => {
    const q = pickerQuery.trim().toLowerCase();
    return [...drinks]
      .filter((d) => {
        if (
          pickerCategory !== 'all' &&
          d.category.toLowerCase() !== pickerCategory
        ) {
          return false;
        }
        if (!q) return true;
        const hay = `${formatDrinkTitle(d)} ${d.style ?? ''} ${d.country ?? ''}`.toLowerCase();
        return hay.includes(q);
      })
      .sort((a, b) =>
        formatDrinkTitle(a).localeCompare(formatDrinkTitle(b), 'pl-PL'),
      );
  }, [drinks, pickerQuery, pickerCategory]);

  const openDrinkPicker = () => {
    setPickerQuery('');
    setPickerCategory('all');
    setPickerOpen(true);
  };

  const handlePickerBackdropClick = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget) {
      setPickerOpen(false);
    }
  };

  const handlePickDrink = (drink: DrinkRecord) => {
    setPickerOpen(false);
    onSelectDrink(drink);
  };

  const handleAddNewDrinkFromPicker = () => {
    const preferredCategory: DrinkCategory | undefined =
      pickerCategory !== 'all' ? pickerCategory : undefined;
    onOpenAddDrink({
      defaultCategory: preferredCategory,
      onCreated: (createdDrink) => {
        setPickerOpen(false);
        onSelectDrink(createdDrink);
      },
    });
  };

  return (
    <section className="mrv" aria-labelledby="mrv-heading">
      <div className="mrv-top">
        <div className="mrv-heading-group">
          <h1 id="mrv-heading" className="mrv-title">
            Moje oceny
          </h1>
          <p className="mrv-subtitle">
            Twój dziennik degustacji — dodawaj nowe oceny, edytuj daty i kopiuj
            wiersze do Excela.
          </p>
        </div>

        <button
          type="button"
          className="mrv-btn mrv-btn--primary"
          onClick={openDrinkPicker}
        >
          <Plus size={18} aria-hidden="true" />
          <span>Nowa degustacja / Dodaj ocenę</span>
        </button>
      </div>

      {!loading && !error && ratings.length > 0 && (
        <div className="mrv-controls">
          <div
            className="mrv-filters"
            role="group"
            aria-label="Filtruj oceny po kategorii"
          >
            {HISTORY_CATEGORIES.map((cat) => {
              const active = historyCategory === cat.value;
              return (
                <button
                  key={cat.value}
                  type="button"
                  className={`mrv-filter-btn${active ? ' is-active' : ''}`}
                  aria-pressed={active}
                  onClick={() => setHistoryCategory(cat.value)}
                >
                  <span>{cat.label}</span>
                  <span className="mrv-filter-btn__count">
                    {historyCounts[cat.value]}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="mrv-search-sort">
            <div className="mrv-search">
              <Search size={16} className="mrv-search__icon" aria-hidden="true" />
              <input
                type="search"
                className="mrv-search__input"
                placeholder="Szukaj w moich ocenach…"
                aria-label="Szukaj w moich ocenach"
                value={historyQuery}
                onChange={(e: ChangeEvent<HTMLInputElement>) =>
                  setHistoryQuery(e.target.value)
                }
              />
            </div>

            <div className="mrv-sort">
              <label htmlFor={sortId} className="mrv-sort__label">
                Sortuj:
              </label>
              <select
                id={sortId}
                className="mrv-sort__select"
                value={historySort}
                onChange={(e: ChangeEvent<HTMLSelectElement>) =>
                  setHistorySort(e.target.value as RatingsSortOrder)
                }
              >
                <option value="newest">Od najnowszych</option>
                <option value="oldest">Od najstarszych</option>
              </select>
            </div>
          </div>
        </div>
      )}

      {actionError && (
        <p className="mrv-banner mrv-banner--error" role="alert">
          {actionError}
        </p>
      )}

      {loading ? (
        <div className="mrv-state" role="status" aria-live="polite">
          Ładowanie Twoich ocen…
        </div>
      ) : error ? (
        <div className="mrv-state mrv-state--error" role="alert">
          <p className="mrv-state__text">{error}</p>
          <button
            type="button"
            className="mrv-btn mrv-btn--secondary"
            onClick={handleRetry}
          >
            Spróbuj ponownie
          </button>
        </div>
      ) : ratings.length === 0 ? (
        <div className="mrv-state">
          <Star size={28} className="mrv-state__icon" aria-hidden="true" />
          <p className="mrv-state__text">
            Nie masz jeszcze żadnych ocen. Kliknij przycisk powyżej, aby wybrać
            trunek i dodać pierwszą degustację.
          </p>
          <button
            type="button"
            className="mrv-btn mrv-btn--primary"
            onClick={openDrinkPicker}
          >
            <Plus size={18} aria-hidden="true" />
            <span>Dodaj pierwszą ocenę</span>
          </button>
        </div>
      ) : visibleRatings.length === 0 ? (
        <div className="mrv-state">
          <p className="mrv-state__text">
            Brak ocen pasujących do wybranego filtra lub wyszukiwania.
          </p>
          <button
            type="button"
            className="mrv-btn mrv-btn--secondary"
            onClick={() => {
              setHistoryCategory('all');
              setHistoryQuery('');
            }}
          >
            Pokaż wszystkie
          </button>
        </div>
      ) : (
        <ul className="mrv-list">
          {visibleRatings.map((rating) => {
            const drink = rating.drink;
            const notes = getRatingNotes(rating);
            const vfm = getRatingValueForMoney(rating);
            const isCopied = copiedRatingId === rating.id;
            const points10 = round(rating.normalized_score / 10, 2);
            const tier = getTier(points10);
            const servingStyle =
              typeof rating.details.serving_style === 'string'
                ? rating.details.serving_style
                : null;
            const glassware =
              typeof rating.details.glassware === 'string'
                ? rating.details.glassware
                : null;
            const wouldBuyAgain =
              typeof rating.details.would_buy_again === 'string'
                ? rating.details.would_buy_again
                : null;
            const isEditingDate = editingDateId === rating.id;
            const isSavingDate = savingDateId === rating.id;
            const isoDay = toIsoDateInput(getRatingDateSource(rating));

            return (
              <li key={rating.id} className="mrv-card">
                <div className="mrv-card__top">
                  <div className="mrv-card__info">
                    <div className="mrv-card__badges">
                      {drink && (
                        <span
                          className={`mrv-cat mrv-cat--${drink.category.toLowerCase()}`}
                        >
                          {getCategoryLabel(drink.category)}
                        </span>
                      )}
                      <span className="mrv-pill">
                        {rating.mode === 'pro' ? 'Tryb Pro' : 'Tryb Prosty'}
                      </span>
                      <span className={`mrv-tier mrv-tier--${tier}`}>
                        {getTierLabel(tier)}
                      </span>
                      {isEditingDate ? (
                        <div className="mrv-inline-date">
                          <PolishDatePicker
                            value={isoDay}
                            defaultOpen
                            disabled={isSavingDate}
                            onChange={(nextIso) =>
                              void handleQuickDateChange(rating.id, nextIso)
                            }
                            onClose={() => setEditingDateId(null)}
                          />
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="mrv-date-pill"
                          title="Kliknij, aby zmienić datę oceny"
                          disabled={isSavingDate}
                          onClick={() => setEditingDateId(rating.id)}
                        >
                          <Calendar
                            size={12}
                            className="mrv-date-pill__icon"
                            aria-hidden="true"
                          />
                          <span>
                            {isSavingDate
                              ? 'Zapisywanie…'
                              : formatDatePl(getRatingDateSource(rating))}
                          </span>
                          <span className="mrv-date-pill__hint">Zmień</span>
                        </button>
                      )}
                      {glassware && <span className="mrv-pill">{glassware}</span>}
                      {servingStyle && (
                        <span className="mrv-pill">{servingStyle}</span>
                      )}
                      {wouldBuyAgain && BUY_AGAIN_LABELS[wouldBuyAgain] && (
                        <span className="mrv-pill">
                          {BUY_AGAIN_LABELS[wouldBuyAgain]}
                        </span>
                      )}
                    </div>

                    {drink ? (
                      <button
                        type="button"
                        className="mrv-drink-link"
                        onClick={() => onSelectDrink(drink)}
                      >
                        <span className="mrv-drink-link__name">
                          {formatDrinkTitle(drink)}
                        </span>
                      </button>
                    ) : (
                      <p className="mrv-drink-missing">Usunięty trunek</p>
                    )}
                  </div>

                  <div className="mrv-card__score">
                    <span className="mrv-card__num">
                      {rating.normalized_score.toLocaleString('pl-PL', {
                        maximumFractionDigits: 1,
                      })}
                    </span>
                    <span className="mrv-card__sub">
                      / 100 (
                      {points10.toLocaleString('pl-PL', {
                        maximumFractionDigits: 2,
                      })}
                      /10)
                    </span>
                  </div>
                </div>

                {vfm !== null && (
                  <p className="mrv-card__meta">
                    Jakość / cena:{' '}
                    <strong>
                      {vfm.toLocaleString('pl-PL', { maximumFractionDigits: 2 })}
                    </strong>
                  </p>
                )}

                {notes.length > 0 && (
                  <ul className="mrv-notes" aria-label="Nuty smakowe">
                    {notes.map((note) => (
                      <li key={note} className="mrv-notes__tag">
                        {note}
                      </li>
                    ))}
                  </ul>
                )}

                {rating.comment && (
                  <p className="mrv-card__comment">{rating.comment}</p>
                )}

                <div className="mrv-card__actions">
                  {drink && (
                    <>
                      <button
                        type="button"
                        className={`mrv-action-btn${isCopied ? ' is-copied' : ''}`}
                        onClick={() => void handleCopyExcel(rating)}
                      >
                        {isCopied ? (
                          <>
                            <Check size={15} aria-hidden="true" />
                            <span>Skopiowano wiersz!</span>
                          </>
                        ) : (
                          <>
                            <Copy size={15} aria-hidden="true" />
                            <span>Kopiuj do Excela</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        className="mrv-action-btn"
                        onClick={() => onEditRating(rating)}
                        disabled={deletingRatingId === rating.id}
                      >
                        <Pencil size={14} aria-hidden="true" />
                        <span>Edytuj</span>
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    className="mrv-action-btn mrv-action-btn--danger"
                    onClick={() => setPendingDeleteRating(rating)}
                    disabled={deletingRatingId === rating.id}
                  >
                    <Trash2 size={14} aria-hidden="true" />
                    <span>
                      {deletingRatingId === rating.id ? 'Usuwanie…' : 'Usuń'}
                    </span>
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* --- Modal: Wybór trunku do nowej degustacji / oceny ---------------- */}
      {pickerOpen && (
        <div className="mrv-backdrop" onClick={handlePickerBackdropClick}>
          <div
            className="mrv-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby={pickerTitleId}
          >
            <header className="mrv-dialog__head">
              <div>
                <h2 id={pickerTitleId} className="mrv-dialog__title">
                  Nowa degustacja / Dodaj ocenę
                </h2>
                <p className="mrv-dialog__sub">
                  Wybierz trunek z bazy albo dodaj nową pozycję, aby od razu ją
                  ocenić.
                </p>
              </div>
              <button
                type="button"
                className="mrv-dialog__close"
                onClick={() => setPickerOpen(false)}
                aria-label="Zamknij okno"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </header>

            <div className="mrv-picker-top">
              <div className="mrv-search mrv-search--full">
                <Search
                  size={16}
                  className="mrv-search__icon"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  className="mrv-search__input"
                  placeholder="Szukaj trunku po nazwie, marce lub stylu…"
                  aria-label="Szukaj trunku do oceny"
                  value={pickerQuery}
                  onChange={(e: ChangeEvent<HTMLInputElement>) =>
                    setPickerQuery(e.target.value)
                  }
                  autoFocus
                />
              </div>

              <button
                type="button"
                className="mrv-btn mrv-btn--secondary"
                onClick={handleAddNewDrinkFromPicker}
              >
                <Plus size={15} aria-hidden="true" />
                <span>Nowy trunek</span>
              </button>
            </div>

            <div
              className="mrv-picker-cats"
              role="group"
              aria-label="Filtruj kategorię"
            >
              {PICKER_CATEGORIES.map((cat) => {
                const active = pickerCategory === cat.value;
                return (
                  <button
                    key={cat.value}
                    type="button"
                    className={`mrv-picker-cat${active ? ' is-active' : ''}`}
                    aria-pressed={active}
                    onClick={() => setPickerCategory(cat.value)}
                  >
                    {cat.label}
                  </button>
                );
              })}
            </div>

            <div className="mrv-picker-results">
              {filteredPickerDrinks.length === 0 ? (
                <p className="mrv-picker-empty">
                  Brak pasujących trunków. Kliknij „+ Nowy trunek”, aby dodać go
                  do katalogu.
                </p>
              ) : (
                <ul className="mrv-picker-list">
                  {filteredPickerDrinks.slice(0, 60).map((drink) => (
                    <li key={drink.id}>
                      <button
                        type="button"
                        className="mrv-picker-row"
                        onClick={() => handlePickDrink(drink)}
                      >
                        <div className="mrv-picker-row__info">
                          <span className="mrv-picker-row__title">
                            {formatDrinkTitle(drink)}
                          </span>
                          <span className="mrv-picker-row__meta">
                            <span
                              className={`mrv-cat mrv-cat--${drink.category.toLowerCase()}`}
                            >
                              {getCategoryLabel(drink.category)}
                            </span>
                            {drink.style && <span>{drink.style}</span>}
                            {drink.country && <span>{drink.country}</span>}
                            {drink.abv !== null && (
                              <span>
                                {drink.abv.toLocaleString('pl-PL', {
                                  maximumFractionDigits: 1,
                                })}
                                %
                              </span>
                            )}
                          </span>
                        </div>
                        <ArrowRight size={16} aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={pendingDeleteRating !== null}
        title="Usuń ocenę"
        message={
          pendingDeleteRating
            ? `Czy na pewno chcesz usunąć ocenę dla „${
                pendingDeleteRating.drink
                  ? formatDrinkTitle(pendingDeleteRating.drink)
                  : 'tego trunku'
              }”? Tej operacji nie można cofnąć.`
            : ''
        }
        confirmLabel="Usuń ocenę"
        loading={deletingRatingId !== null}
        onConfirm={() => void confirmDeleteRating()}
        onCancel={() => setPendingDeleteRating(null)}
      />
    </section>
  );
};

export default MyRatingsView;
