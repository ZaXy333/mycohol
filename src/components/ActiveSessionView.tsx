import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import type { User } from '@supabase/supabase-js';
import {
  ArrowLeft,
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Info,
  Minimize2,
  Plus,
  Shuffle,
  Users,
} from 'lucide-react';
import {
  createRating,
  fetchUserRatingForDrink,
  formatDrinkDisplayName,
  getCategoryLabel,
  toScoringDrink,
  type DrinkRecord,
  type ExistingUserRating,
} from '../lib/drinks';
import {
  fetchSessionDetails,
  saveSessionDrinks,
  updateSessionDrinkPrice,
  type SessionDetails,
  type SessionDrinkInput,
  type SessionDrinkRecord,
} from '../lib/groups';
import { formatDatePl } from '../utils/date';
import { getTier, getTierLabel, round } from '../utils/scoring';
import RatingForm, {
  type RatingFormInitialData,
  type RatingFormValue,
} from './RatingForm';
import '../styles/ActiveSessionView.css';

export interface MinimizedSessionInfo {
  sessionId: string;
  groupId: string;
  title: string;
  groupName: string;
}

export interface ActiveSessionViewProps {
  user: User;
  groupId: string;
  sessionId: string;
  allDrinks: DrinkRecord[];
  refreshKey: number;
  onBackToGroup: () => void;
  onMinimize: (info: MinimizedSessionInfo) => void;
  onRatingsChanged: () => void;
  onNotify: (message: string) => void;
}

const shuffleItems = <T,>(items: T[]): T[] => {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
};

const parsePriceInput = (raw: string): number | null | 'invalid' => {
  const trimmed = raw.trim().replace(',', '.');
  if (trimmed === '') return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) return 'invalid';
  return round(parsed, 2);
};

const ActiveSessionView = ({
  user,
  groupId,
  sessionId,
  allDrinks,
  refreshKey,
  onBackToGroup,
  onMinimize,
  onRatingsChanged,
  onNotify,
}: ActiveSessionViewProps) => {
  const priceInputId = useId();
  const [details, setDetails] = useState<SessionDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const [selectedDrinkId, setSelectedDrinkId] = useState<string | null>(null);
  const [existingRatingLookup, setExistingRatingLookup] = useState<{
    drinkId: string;
    rating: ExistingUserRating | null;
  } | null>(null);

  const [reordering, setReordering] = useState(false);
  const [reorderError, setReorderError] = useState<string | null>(null);
  const [drinkToAddId, setDrinkToAddId] = useState('');
  const [drinkToAddPrice, setDrinkToAddPrice] = useState('');

  const [priceDraftState, setPriceDraftState] = useState<{
    key: string;
    value: string;
  } | null>(null);
  const [savingPrice, setSavingPrice] = useState(false);
  const [priceError, setPriceError] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Ładowanie i ciche odświeżanie danych sesji (Realtime + focus)
  useEffect(() => {
    let active = true;

    fetchSessionDetails(groupId, sessionId)
      .then((data) => {
        if (!active) return;
        setDetails(data);
        setError(null);
        setLoading(false);
        setSelectedDrinkId((prev) => {
          if (prev && data.session.drinks.some((item) => item.drink_id === prev)) {
            return prev;
          }
          return data.session.drinks[0]?.drink_id ?? data.session.drink_id ?? null;
        });
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : 'Nie udało się załadować sesji degustacyjnej.',
        );
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [groupId, sessionId, refreshKey, reloadTick]);

  const orderedItems = useMemo<SessionDrinkRecord[]>(
    () =>
      details
        ? [...details.session.drinks].sort((a, b) => a.position - b.position)
        : [],
    [details],
  );

  const activeIndex = useMemo(() => {
    if (orderedItems.length === 0) return -1;
    const idx = orderedItems.findIndex((item) => item.drink_id === selectedDrinkId);
    return idx >= 0 ? idx : 0;
  }, [orderedItems, selectedDrinkId]);

  const activeItem = activeIndex >= 0 ? orderedItems[activeIndex] : null;
  const activeDrink = activeItem?.drink ?? null;

  const activePriceKey = activeItem
    ? `${activeItem.id}:${activeItem.price ?? ''}`
    : '';
  const serverPriceText =
    activeItem?.price !== null && activeItem?.price !== undefined
      ? String(activeItem.price)
      : '';
  const priceDraft =
    priceDraftState && priceDraftState.key === activePriceKey
      ? priceDraftState.value
      : serverPriceText;

  const effectivePrice = useMemo<number | null>(() => {
    if (activeItem?.price !== null && activeItem?.price !== undefined) {
      return activeItem.price;
    }
    return activeDrink?.price ?? null;
  }, [activeItem, activeDrink]);

  const existingRating =
    activeDrink && existingRatingLookup?.drinkId === activeDrink.id
      ? existingRatingLookup.rating
      : null;
  const existingRatingLoading =
    Boolean(activeDrink) && existingRatingLookup?.drinkId !== activeDrink?.id;

  // Sprawdzanie, czy bieżący użytkownik już ocenił aktualny trunek (w tej sesji lub wcześniej)
  useEffect(() => {
    if (!activeDrink) return;
    let active = true;
    const targetDrinkId = activeDrink.id;

    fetchUserRatingForDrink(targetDrinkId, user.id)
      .then((found) => {
        if (!active) return;
        setExistingRatingLookup({ drinkId: targetDrinkId, rating: found });
      })
      .catch(() => {
        if (!active) return;
        setExistingRatingLookup({ drinkId: targetDrinkId, rating: null });
      });

    return () => {
      active = false;
    };
  }, [activeDrink, user.id, refreshKey, reloadTick]);

  const ratingsForActiveDrink = useMemo(() => {
    if (!details || !activeDrink) return [];
    return details.session.ratings.filter((r) => r.drink_id === activeDrink.id);
  }, [details, activeDrink]);

  const ratingByMemberForActive = useMemo(() => {
    const map = new Map<string, (typeof ratingsForActiveDrink)[number]>();
    for (const r of ratingsForActiveDrink) {
      if (!map.has(r.user_id)) {
        map.set(r.user_id, r);
      }
    }
    return map;
  }, [ratingsForActiveDrink]);

  const availableDrinksToAdd = useMemo(() => {
    const existingIds = new Set(orderedItems.map((item) => item.drink_id));
    const defaultCat = details?.group.default_category ?? null;
    return [...allDrinks]
      .filter((d) => !existingIds.has(d.id))
      .sort((a, b) => {
        if (defaultCat) {
          const aMatch = a.category.toLowerCase() === defaultCat ? 0 : 1;
          const bMatch = b.category.toLowerCase() === defaultCat ? 0 : 1;
          if (aMatch !== bMatch) return aMatch - bMatch;
        }
        return formatDrinkDisplayName(a).localeCompare(
          formatDrinkDisplayName(b),
          'pl-PL',
        );
      });
  }, [allDrinks, orderedItems, details?.group.default_category]);

  const persistDrinkItems = useCallback(
    async (nextItems: SessionDrinkInput[], successMessage?: string) => {
      if (!details) return;
      setReordering(true);
      setReorderError(null);
      try {
        const savedDrinks = await saveSessionDrinks(details.session.id, nextItems);
        setDetails((prev) =>
          prev
            ? {
                ...prev,
                session: {
                  ...prev.session,
                  drink_id: savedDrinks[0]?.drink_id ?? prev.session.drink_id,
                  drink: savedDrinks[0]?.drink ?? prev.session.drink,
                  drinks: savedDrinks,
                },
              }
            : prev,
        );
        onRatingsChanged();
        if (successMessage) onNotify(successMessage);
      } catch (err) {
        setReorderError(
          err instanceof Error
            ? err.message
            : 'Nie udało się zapisać kolejności trunków.',
        );
      } finally {
        setReordering(false);
      }
    },
    [details, onRatingsChanged, onNotify],
  );

  const handleShuffle = () => {
    if (orderedItems.length < 2 || reordering) return;
    const currentItems: SessionDrinkInput[] = orderedItems.map((item) => ({
      drinkId: item.drink_id,
      price: item.price,
    }));
    let nextItems = shuffleItems(currentItems);
    if (nextItems.every((item, idx) => item.drinkId === currentItems[idx].drinkId)) {
      nextItems = [...currentItems.slice(1), currentItems[0]];
    }
    void persistDrinkItems(nextItems, 'Wylosowano nową kolejność trunków w sesji.');
  };

  const handleMove = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= orderedItems.length || reordering) return;
    const nextItems: SessionDrinkInput[] = orderedItems.map((item) => ({
      drinkId: item.drink_id,
      price: item.price,
    }));
    const tmp = nextItems[index];
    nextItems[index] = nextItems[target];
    nextItems[target] = tmp;
    void persistDrinkItems(nextItems);
  };

  const handleSelectDrinkToAdd = (nextId: string) => {
    setDrinkToAddId(nextId);
    const found = allDrinks.find((d) => d.id === nextId);
    setDrinkToAddPrice(
      found?.price !== null && found?.price !== undefined
        ? String(found.price)
        : '',
    );
  };

  const handleAddDrinkToQueue = () => {
    if (!drinkToAddId || reordering) return;
    const parsedPrice = parsePriceInput(drinkToAddPrice);
    if (parsedPrice === 'invalid') {
      setReorderError('Cena trunku musi być poprawną liczbą większą lub równą 0.');
      return;
    }

    const nextItems: SessionDrinkInput[] = [
      ...orderedItems.map((item) => ({
        drinkId: item.drink_id,
        price: item.price,
      })),
      { drinkId: drinkToAddId, price: parsedPrice },
    ];
    setDrinkToAddId('');
    setDrinkToAddPrice('');
    void persistDrinkItems(nextItems, 'Dodano trunek do sesji degustacyjnej.');
  };

  const handleSaveSharedPrice = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!details || !activeItem || !activeDrink || savingPrice) return;
    setPriceError(null);

    const parsed = parsePriceInput(priceDraft);
    if (parsed === 'invalid') {
      setPriceError('Podaj poprawną cenę (liczbę ≥ 0).');
      return;
    }

    setSavingPrice(true);
    try {
      const updated = await updateSessionDrinkPrice(
        activeItem.id,
        details.session.id,
        activeDrink.id,
        parsed,
      );
      setDetails((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          session: {
            ...prev.session,
            drinks: prev.session.drinks.map((item) =>
              item.drink_id === activeDrink.id
                ? (updated ?? { ...item, price: parsed })
                : item,
            ),
          },
        };
      });
      setPriceDraftState(null);
      onRatingsChanged();
      onNotify(
        parsed !== null
          ? `Ustawiono wspólną cenę: ${parsed.toLocaleString('pl-PL', {
              maximumFractionDigits: 2,
            })} zł.`
          : 'Wyczyszczono wspólną cenę w sesji.',
      );
    } catch (err) {
      setPriceError(
        err instanceof Error
          ? err.message
          : 'Nie udało się zapisać wspólnej ceny.',
      );
    } finally {
      setSavingPrice(false);
    }
  };

  const handleSaveRating = async (value: RatingFormValue) => {
    if (!details || !activeDrink || !value.score) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const result = await createRating(
        activeDrink.id,
        value,
        user,
        details.session.id,
      );
      const formattedScore = value.score.normalizedScore.toLocaleString('pl-PL', {
        maximumFractionDigits: 1,
      });
      onNotify(
        result.updated
          ? `Zaktualizowano ocenę dla „${formatDrinkDisplayName(activeDrink)}” (${formattedScore} / 100).`
          : `Zapisano ocenę dla „${formatDrinkDisplayName(activeDrink)}” (${formattedScore} / 100).`,
      );
      setReloadTick((prev) => prev + 1);
      onRatingsChanged();
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : 'Nie udało się zapisać oceny. Spróbuj ponownie.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const initialFormData = useMemo<RatingFormInitialData | undefined>(() => {
    if (!existingRating) return undefined;
    return {
      mode: existingRating.mode,
      normalizedScore: existingRating.normalized_score,
      details: existingRating.details,
      comment: existingRating.comment,
      tastingDate: existingRating.tasting_date ?? null,
      createdAt: existingRating.created_at,
    };
  }, [existingRating]);

  const scoringDrink = useMemo(() => {
    if (!activeDrink) return null;
    return {
      ...toScoringDrink(activeDrink),
      price: effectivePrice,
    };
  }, [activeDrink, effectivePrice]);

  const handleMinimizeClick = () => {
    if (!details) return;
    const sessionLabel =
      details.session.title ||
      (activeDrink ? formatDrinkDisplayName(activeDrink) : 'Sesja degustacyjna');
    onMinimize({
      sessionId: details.session.id,
      groupId: details.group.id,
      title: sessionLabel,
      groupName: details.group.name,
    });
  };

  if (loading && !details) {
    return (
      <div className="asv-state" role="status" aria-live="polite">
        Ładowanie aktywnej sesji degustacyjnej…
      </div>
    );
  }

  if (error || !details) {
    return (
      <section className="asv">
        <div className="asv-nav">
          <button
            type="button"
            className="asv-btn asv-btn--secondary"
            onClick={onBackToGroup}
          >
            <ArrowLeft size={16} aria-hidden="true" />
            <span>Wróć do grupy</span>
          </button>
        </div>
        <div className="asv-state asv-state--error" role="alert">
          <p className="asv-state__text">
            {error ?? 'Nie znaleziono sesji degustacyjnej.'}
          </p>
          <button
            type="button"
            className="asv-btn asv-btn--secondary"
            onClick={() => {
              setLoading(true);
              setError(null);
              setReloadTick((prev) => prev + 1);
            }}
          >
            Spróbuj ponownie
          </button>
        </div>
      </section>
    );
  }

  const sessionTitle =
    details.session.title ||
    (activeDrink ? formatDrinkDisplayName(activeDrink) : 'Sesja degustacyjna');
  const priceChanged = priceDraft.trim() !== serverPriceText.trim();

  return (
    <section className="asv" aria-labelledby="asv-heading">
      {/* --- Pasek nawigacji + Zminimalizuj --------------------------------- */}
      <div className="asv-nav">
        <button
          type="button"
          className="asv-btn asv-btn--secondary"
          onClick={onBackToGroup}
        >
          <ArrowLeft size={16} aria-hidden="true" />
          <span>Wróć do grupy</span>
        </button>

        <button
          type="button"
          className="asv-btn asv-btn--minimize"
          onClick={handleMinimizeClick}
        >
          <Minimize2 size={15} aria-hidden="true" />
          <span>Zminimalizuj</span>
        </button>
      </div>

      {/* --- Nagłówek aktywnej sesji ---------------------------------------- */}
      <header className="asv-card asv-hero">
        <div className="asv-hero__meta">
          <span className="asv-eyebrow">{details.group.name}</span>
          <span className="asv-pill">
            <Calendar size={13} aria-hidden="true" />
            <span>{formatDatePl(details.session.tasted_at)}</span>
          </span>
          <span className="asv-pill">
            <Users size={13} aria-hidden="true" />
            <span>{details.members.length} os.</span>
          </span>
          {details.group.default_mode && (
            <span className="asv-pill">
              {details.group.default_mode === 'simple'
                ? 'Tylko tryb prosty'
                : 'Tylko tryb Pro'}
            </span>
          )}
        </div>

        <h1 id="asv-heading" className="asv-title">
          {sessionTitle}
        </h1>

        {details.session.notes && (
          <p className="asv-notes">{details.session.notes}</p>
        )}
      </header>

      {/* --- Kolejka trunków w sesji (losowanie + góra/dół) ----------------- */}
      <section className="asv-card asv-queue" aria-labelledby="asv-queue-heading">
        <div className="asv-queue__head">
          <div>
            <h2 id="asv-queue-heading" className="asv-section-title">
              Kolejność trunków ({orderedItems.length})
            </h2>
            <p className="asv-section-sub">
              Kliknij trunek, aby go ocenić, albo zmień kolejność degustacji.
            </p>
          </div>

          {orderedItems.length >= 2 && (
            <button
              type="button"
              className="asv-btn asv-btn--secondary asv-btn--compact"
              onClick={handleShuffle}
              disabled={reordering}
            >
              <Shuffle size={15} aria-hidden="true" />
              <span>{reordering ? 'Zapisywanie…' : 'Losuj kolejność'}</span>
            </button>
          )}
        </div>

        {reorderError && (
          <p className="asv-error" role="alert">
            {reorderError}
          </p>
        )}

        <ol className="asv-queue__list">
          {orderedItems.map((item, idx) => {
            const drink = item.drink;
            if (!drink) return null;
            const isSelected = idx === activeIndex;
            const drinkRatings = details.session.ratings.filter(
              (r) => r.drink_id === item.drink_id,
            );
            const userRated = drinkRatings.some((r) => r.user_id === user.id);
            const avgScore =
              drinkRatings.length > 0
                ? round(
                    drinkRatings.reduce((sum, r) => sum + r.normalized_score, 0) /
                      drinkRatings.length,
                    1,
                  )
                : null;
            const itemPrice = item.price ?? drink.price;

            return (
              <li
                key={item.id}
                className={`asv-queue-item${isSelected ? ' is-active' : ''}`}
              >
                <button
                  type="button"
                  className="asv-queue-item__main"
                  onClick={() => {
                    setSelectedDrinkId(item.drink_id);
                    setSubmitError(null);
                    setPriceError(null);
                  }}
                >
                  <span className="asv-queue-item__pos">#{idx + 1}</span>
                  <span className="asv-queue-item__info">
                    <span className="asv-queue-item__title">
                      {formatDrinkDisplayName(drink)}
                    </span>
                    <span className="asv-queue-item__sub">
                      {getCategoryLabel(drink.category)}
                      {drink.style ? ` · ${drink.style}` : ''}
                      {itemPrice !== null
                        ? ` · ${itemPrice.toLocaleString('pl-PL', {
                            maximumFractionDigits: 2,
                          })} zł`
                        : ''}
                      {' · '}
                      {drinkRatings.length}/{details.members.length} ocen
                      {avgScore !== null
                        ? ` · śr. ${avgScore.toLocaleString('pl-PL', {
                            maximumFractionDigits: 1,
                          })}/100`
                        : ''}
                    </span>
                  </span>
                  {userRated && (
                    <span
                      className="asv-queue-item__done"
                      title="Już oceniłeś ten trunek"
                    >
                      <Check size={14} aria-hidden="true" />
                    </span>
                  )}
                </button>

                {orderedItems.length >= 2 && (
                  <div className="asv-queue-item__order">
                    <button
                      type="button"
                      className="asv-icon-btn"
                      onClick={() => handleMove(idx, -1)}
                      disabled={idx === 0 || reordering}
                      aria-label={`Przesuń ${formatDrinkDisplayName(drink)} wyżej`}
                    >
                      <ChevronUp size={15} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="asv-icon-btn"
                      onClick={() => handleMove(idx, 1)}
                      disabled={idx === orderedItems.length - 1 || reordering}
                      aria-label={`Przesuń ${formatDrinkDisplayName(drink)} niżej`}
                    >
                      <ChevronDown size={15} aria-hidden="true" />
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ol>

        {availableDrinksToAdd.length > 0 && (
          <div className="asv-queue-add">
            <select
              className="asv-select"
              aria-label="Dodaj kolejny trunek do sesji"
              value={drinkToAddId}
              onChange={(e: ChangeEvent<HTMLSelectElement>) =>
                handleSelectDrinkToAdd(e.target.value)
              }
              disabled={reordering}
            >
              <option value="">Dodaj kolejny trunek do kolejki…</option>
              {availableDrinksToAdd.map((d) => (
                <option key={d.id} value={d.id}>
                  {formatDrinkDisplayName(d)} ({getCategoryLabel(d.category)}
                  {d.style ? ` · ${d.style}` : ''})
                </option>
              ))}
            </select>
            <input
              type="number"
              inputMode="decimal"
              min={0}
              step="0.01"
              className="asv-price-input"
              placeholder="Cena (zł)"
              aria-label="Cena dodawanego trunku w zł"
              value={drinkToAddPrice}
              onChange={(e: ChangeEvent<HTMLInputElement>) =>
                setDrinkToAddPrice(e.target.value)
              }
              disabled={reordering || !drinkToAddId}
            />
            <button
              type="button"
              className="asv-btn asv-btn--secondary asv-btn--compact"
              onClick={handleAddDrinkToQueue}
              disabled={!drinkToAddId || reordering}
            >
              <Plus size={15} aria-hidden="true" />
              <span>Dodaj</span>
            </button>
          </div>
        )}
      </section>

      {/* --- Bieżący trunek: wspólna cena + status ocen + formularz --------- */}
      {activeDrink && activeItem && scoringDrink && (
        <>
          <section className="asv-card asv-stage" aria-label="Bieżący trunek">
            <div className="asv-stage__top">
              <div>
                <p className="asv-eyebrow">
                  Trunek {activeIndex + 1} z {orderedItems.length} ·{' '}
                  {getCategoryLabel(activeDrink.category)}
                  {activeDrink.style ? ` · ${activeDrink.style}` : ''}
                </p>
                <h2 className="asv-stage__title">
                  {formatDrinkDisplayName(activeDrink)}
                </h2>
              </div>

              {orderedItems.length >= 2 && (
                <div className="asv-stage__pager">
                  <button
                    type="button"
                    className="asv-btn asv-btn--secondary asv-btn--compact"
                    disabled={activeIndex <= 0}
                    onClick={() =>
                      setSelectedDrinkId(orderedItems[activeIndex - 1].drink_id)
                    }
                  >
                    <ChevronLeft size={15} aria-hidden="true" />
                    <span>Poprzedni</span>
                  </button>
                  <button
                    type="button"
                    className="asv-btn asv-btn--secondary asv-btn--compact"
                    disabled={activeIndex >= orderedItems.length - 1}
                    onClick={() =>
                      setSelectedDrinkId(orderedItems[activeIndex + 1].drink_id)
                    }
                  >
                    <span>Następny</span>
                    <ChevronRight size={15} aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>

            {(activeDrink.serving ||
              activeDrink.abv !== null ||
              effectivePrice !== null) && (
              <ul className="asv-stage__meta">
                {activeDrink.serving && (
                  <li>
                    Podanie: <strong>{activeDrink.serving}</strong>
                  </li>
                )}
                {activeDrink.abv !== null && (
                  <li>
                    ABV:{' '}
                    <strong>
                      {activeDrink.abv.toLocaleString('pl-PL', {
                        maximumFractionDigits: 2,
                      })}
                      %
                    </strong>
                  </li>
                )}
                {effectivePrice !== null && (
                  <li>
                    Cena do Jakość/cena:{' '}
                    <strong>
                      {effectivePrice.toLocaleString('pl-PL', {
                        maximumFractionDigits: 2,
                      })}{' '}
                      zł
                    </strong>
                  </li>
                )}
              </ul>
            )}

            {/* Wspólna cena w degustacji grupowej (session_drinks.price) */}
            <form
              className="asv-shared-price"
              onSubmit={handleSaveSharedPrice}
              noValidate
            >
              <label htmlFor={priceInputId} className="asv-shared-price__label">
                Wspólna cena w sesji (zł)
              </label>
              <div className="asv-shared-price__controls">
                <input
                  id={priceInputId}
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="0.01"
                  className="asv-price-input"
                  placeholder={
                    activeDrink.price !== null
                      ? `z bazy: ${activeDrink.price}`
                      : 'np. 12.99'
                  }
                  value={priceDraft}
                  onChange={(e: ChangeEvent<HTMLInputElement>) => {
                    setPriceError(null);
                    setPriceDraftState({
                      key: activePriceKey,
                      value: e.target.value,
                    });
                  }}
                  disabled={savingPrice}
                />
                <button
                  type="submit"
                  className="asv-btn asv-btn--secondary asv-btn--compact"
                  disabled={savingPrice || !priceChanged}
                >
                  {savingPrice ? 'Zapisywanie…' : 'Zapisz cenę'}
                </button>
              </div>
              <p className="asv-shared-price__hint">
                Cenę wpisuje jedna osoba — aktualizuje się u wszystkich uczestników i
                automatycznie przelicza Jakość / cena.
              </p>
              {priceError && (
                <p className="asv-error" role="alert">
                  {priceError}
                </p>
              )}
            </form>

            {/* Status kto już ocenił bieżący trunek */}
            <div className="asv-members-status">
              <div className="asv-members-status__head">
                <h3 className="asv-members-status__title">
                  Status ocen członków grupy
                </h3>
                <span className="asv-members-status__count">
                  {ratingByMemberForActive.size} / {details.members.length} oceniło
                </span>
              </div>

              <ul className="asv-members-grid">
                {details.members.map((member) => {
                  const memberRating = ratingByMemberForActive.get(member.user_id);
                  const pts10 = memberRating
                    ? round(memberRating.normalized_score / 10, 2)
                    : null;
                  const tierLabel =
                    pts10 !== null ? getTierLabel(getTier(pts10)) : null;

                  return (
                    <li
                      key={member.user_id}
                      className={`asv-member-status${
                        memberRating ? ' is-rated' : ''
                      }${member.user_id === user.id ? ' is-me' : ''}`}
                    >
                      <div className="asv-member-status__top">
                        <span className="asv-member-status__name">
                          {member.username}
                          {member.user_id === user.id ? ' (Ty)' : ''}
                        </span>
                        {memberRating ? (
                          <span className="asv-status-badge asv-status-badge--done">
                            <Check size={12} aria-hidden="true" />
                            <span>Oceniono</span>
                          </span>
                        ) : (
                          <span className="asv-status-badge asv-status-badge--wait">
                            <Clock size={12} aria-hidden="true" />
                            <span>Czeka</span>
                          </span>
                        )}
                      </div>

                      {memberRating && pts10 !== null && (
                        <div className="asv-member-status__score">
                          <strong>
                            {memberRating.normalized_score.toLocaleString('pl-PL', {
                              maximumFractionDigits: 1,
                            })}
                          </strong>
                          <span>
                            /100 ({pts10.toLocaleString('pl-PL', { maximumFractionDigits: 2 })}/10
                            {tierLabel ? ` · ${tierLabel}` : ''})
                          </span>
                        </div>
                      )}

                      {memberRating?.comment && (
                        <p className="asv-member-status__comment">
                          {memberRating.comment}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          </section>

          {/* Osadzony formularz oceny */}
          <section className="asv-rating-wrap" aria-label="Twoja ocena trunku">
            {existingRating && !existingRatingLoading && (
              <div className="asv-update-notice" role="status">
                <Info size={16} aria-hidden="true" />
                <span>Aktualizujesz swoją wcześniejszą ocenę</span>
              </div>
            )}

            {existingRatingLoading ? (
              <div className="asv-state" role="status">
                Ładowanie Twojej oceny…
              </div>
            ) : (
              <RatingForm
                key={`session-${details.session.id}-drink-${activeDrink.id}-mode-${details.group.default_mode ?? 'any'}-existing-${existingRating?.id ?? 'new'}-${existingRating?.created_at ?? ''}`}
                drink={scoringDrink}
                forcedMode={details.group.default_mode}
                initialData={initialFormData}
                submitLabel={
                  existingRating ? 'Zaktualizuj ocenę' : 'Zapisz ocenę w sesji'
                }
                onSubmit={handleSaveRating}
                submitting={submitting}
                submitError={submitError}
              />
            )}
          </section>
        </>
      )}
    </section>
  );
};

export default ActiveSessionView;
