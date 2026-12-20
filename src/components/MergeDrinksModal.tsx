import { useEffect, useId, useMemo, useState } from 'react';
import type { ChangeEvent, MouseEvent } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  GitMerge,
  Search,
  X,
} from 'lucide-react';
import {
  formatDrinkTitle,
  getCategoryLabel,
  mergeDrinks,
  type DrinkRecord,
  type MergeResolvedFields,
} from '../lib/drinks';
import { resolveWhiskyAge } from '../utils/whisky';
import '../styles/MergeDrinksModal.css';

export interface MergeDrinksModalProps {
  /** Pierwszy trunek (zawsze wybrany). */
  drinkA: DrinkRecord;
  /** Drugi trunek — jeśli null, modal pozwala wyszukać i wybrać drugi trunek ręcznie. */
  drinkB: DrinkRecord | null;
  /** Lista wszystkich trunków (używana przy ręcznym wyborze drugiego trunku). */
  allDrinks?: readonly DrinkRecord[];
  onClose: () => void;
  onMerged: (mergedDrink: DrinkRecord, deletedId: string) => void;
}

type ConflictFieldKey =
  | 'brand'
  | 'name'
  | 'style'
  | 'country'
  | 'age'
  | 'abv'
  | 'price';

interface FieldConflict {
  key: ConflictFieldKey;
  label: string;
  olderValue: string | number;
  newerValue: string | number;
  olderDisplay: string;
  newerDisplay: string;
}

const formatMetaSummary = (drink: DrinkRecord): string[] => {
  const parts: string[] = [getCategoryLabel(drink.category)];
  if (drink.style) parts.push(drink.style);
  if (drink.category.toLowerCase() === 'whisky') {
    const age = resolveWhiskyAge(drink);
    parts.push(age !== null ? `${age} YO` : 'NAS');
  }
  if (drink.country) parts.push(drink.country);
  if (drink.abv !== null) {
    parts.push(`${drink.abv.toLocaleString('pl-PL', { maximumFractionDigits: 2 })}%`);
  }
  if (drink.price !== null) {
    parts.push(`${drink.price.toLocaleString('pl-PL', { maximumFractionDigits: 2 })} zł`);
  }
  return parts;
};

const normStr = (val?: string | null): string => (val ?? '').trim();

const stringsConflict = (a?: string | null, b?: string | null): boolean => {
  const na = normStr(a);
  const nb = normStr(b);
  if (!na || !nb) return false;
  return na.toLowerCase() !== nb.toLowerCase();
};

const numbersConflict = (a: number | null, b: number | null): boolean => {
  if (a === null || b === null) return false;
  return Math.abs(a - b) > 1e-6;
};

const detectFieldConflicts = (
  older: DrinkRecord,
  newer: DrinkRecord,
): FieldConflict[] => {
  const list: FieldConflict[] = [];

  if (stringsConflict(older.brand, newer.brand)) {
    list.push({
      key: 'brand',
      label: 'Marka / Producent',
      olderValue: normStr(older.brand),
      newerValue: normStr(newer.brand),
      olderDisplay: normStr(older.brand),
      newerDisplay: normStr(newer.brand),
    });
  }

  if (stringsConflict(older.name, newer.name)) {
    list.push({
      key: 'name',
      label: 'Nazwa',
      olderValue: normStr(older.name),
      newerValue: normStr(newer.name),
      olderDisplay: normStr(older.name),
      newerDisplay: normStr(newer.name),
    });
  }

  if (stringsConflict(older.style, newer.style)) {
    list.push({
      key: 'style',
      label: 'Styl / Typ',
      olderValue: normStr(older.style),
      newerValue: normStr(newer.style),
      olderDisplay: normStr(older.style),
      newerDisplay: normStr(newer.style),
    });
  }

  if (stringsConflict(older.country, newer.country)) {
    list.push({
      key: 'country',
      label: 'Kraj pochodzenia',
      olderValue: normStr(older.country),
      newerValue: normStr(newer.country),
      olderDisplay: normStr(older.country),
      newerDisplay: normStr(newer.country),
    });
  }

  if (
    older.category.toLowerCase() === 'whisky' &&
    numbersConflict(older.age, newer.age)
  ) {
    list.push({
      key: 'age',
      label: 'Wiek whisky',
      olderValue: older.age!,
      newerValue: newer.age!,
      olderDisplay: `${older.age} YO`,
      newerDisplay: `${newer.age} YO`,
    });
  }

  if (numbersConflict(older.abv, newer.abv)) {
    list.push({
      key: 'abv',
      label: 'ABV (%)',
      olderValue: older.abv!,
      newerValue: newer.abv!,
      olderDisplay: `${older.abv!.toLocaleString('pl-PL', { maximumFractionDigits: 2 })}%`,
      newerDisplay: `${newer.abv!.toLocaleString('pl-PL', { maximumFractionDigits: 2 })}%`,
    });
  }

  if (numbersConflict(older.price, newer.price)) {
    list.push({
      key: 'price',
      label: 'Cena (PLN)',
      olderValue: older.price!,
      newerValue: newer.price!,
      olderDisplay: `${older.price!.toLocaleString('pl-PL', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })} zł`,
      newerDisplay: `${newer.price!.toLocaleString('pl-PL', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })} zł`,
    });
  }

  return list;
};

const MergeDrinksModal = ({
  drinkA,
  drinkB,
  allDrinks = [],
  onClose,
  onMerged,
}: MergeDrinksModalProps) => {
  const titleId = useId();
  const searchId = useId();

  const [pickedOtherId, setPickedOtherId] = useState<string | null>(
    drinkB?.id ?? null,
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [conflictChoices, setConflictChoices] = useState<
    Partial<Record<ConflictFieldKey, 'older' | 'newer'>>
  >({});
  const [merging, setMerging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedOther = useMemo<DrinkRecord | null>(() => {
    if (drinkB) return drinkB;
    if (!pickedOtherId) return null;
    return allDrinks.find((d) => d.id === pickedOtherId) ?? null;
  }, [drinkB, pickedOtherId, allDrinks]);

  // Automatycznie zostaje starszy rekord, a wszystkie puste pola uzupełniają się z drugiego
  const orderedPair = useMemo(() => {
    if (!selectedOther) return null;
    const older =
      drinkA.created_at <= selectedOther.created_at ? drinkA : selectedOther;
    const newer = older.id === drinkA.id ? selectedOther : drinkA;
    return { older, newer };
  }, [drinkA, selectedOther]);

  const conflicts = useMemo<FieldConflict[]>(() => {
    if (!orderedPair) return [];
    return detectFieldConflicts(orderedPair.older, orderedPair.newer);
  }, [orderedPair]);

  const mergedPreview = useMemo<DrinkRecord | null>(() => {
    if (!orderedPair) return null;
    const { older, newer } = orderedPair;
    const pick = <K extends ConflictFieldKey, V>(
      key: K,
      olderVal: V,
      newerVal: V,
    ): V => {
      const choice = conflictChoices[key] ?? 'older';
      return choice === 'newer' ? newerVal : olderVal;
    };

    return {
      ...older,
      brand:
        stringsConflict(older.brand, newer.brand)
          ? pick('brand', older.brand, newer.brand)
          : (older.brand || newer.brand),
      name:
        stringsConflict(older.name, newer.name)
          ? pick('name', older.name, newer.name)
          : (older.name || newer.name),
      style:
        stringsConflict(older.style, newer.style)
          ? pick('style', older.style, newer.style)
          : (older.style || newer.style),
      country:
        stringsConflict(older.country, newer.country)
          ? pick('country', older.country, newer.country)
          : (older.country || newer.country),
      age:
        older.category.toLowerCase() === 'whisky' &&
        numbersConflict(older.age, newer.age)
          ? pick('age', older.age, newer.age)
          : (older.age ?? newer.age),
      abv: numbersConflict(older.abv, newer.abv)
        ? pick('abv', older.abv, newer.abv)
        : (older.abv ?? newer.abv),
      price: numbersConflict(older.price, newer.price)
        ? pick('price', older.price, newer.price)
        : (older.price ?? newer.price),
      image_url: older.image_url || newer.image_url,
    };
  }, [orderedPair, conflictChoices]);

  const candidateDrinks = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return allDrinks
      .filter((d) => d.id !== drinkA.id)
      .filter((d) => {
        if (!query) return true;
        const hay = `${formatDrinkTitle(d)} ${d.style ?? ''} ${d.country ?? ''}`.toLowerCase();
        return hay.includes(query);
      })
      .sort((a, b) => {
        const aSameCat =
          a.category.toLowerCase() === drinkA.category.toLowerCase() ? 0 : 1;
        const bSameCat =
          b.category.toLowerCase() === drinkA.category.toLowerCase() ? 0 : 1;
        if (aSameCat !== bSameCat) return aSameCat - bSameCat;
        return formatDrinkTitle(a).localeCompare(formatDrinkTitle(b), 'pl-PL');
      });
  }, [allDrinks, drinkA, searchQuery]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !merging) {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, merging]);

  const handleBackdropClick = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget && !merging) {
      onClose();
    }
  };

  const handleConfirmMerge = async () => {
    if (!orderedPair || !mergedPreview || merging) return;
    setMerging(true);
    setError(null);
    try {
      const resolvedFields: MergeResolvedFields = {
        brand: mergedPreview.brand,
        name: mergedPreview.name,
        style: mergedPreview.style,
        country: mergedPreview.country,
        age: mergedPreview.age,
        abv: mergedPreview.abv,
        price: mergedPreview.price,
        image_url: mergedPreview.image_url,
      };
      const merged = await mergeDrinks(
        orderedPair.older.id,
        orderedPair.newer.id,
        resolvedFields,
      );
      onMerged(merged, orderedPair.newer.id);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Nie udało się scalić trunków.',
      );
    } finally {
      setMerging(false);
    }
  };

  return (
    <div className="mdm-backdrop" onClick={handleBackdropClick}>
      <div
        className="mdm-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <header className="mdm-head">
          <div>
            <h2 id={titleId} className="mdm-title">
              <GitMerge size={20} aria-hidden="true" />
              <span>Scal duplikat trunku</span>
            </h2>
            <p className="mdm-sub">
              {!orderedPair
                ? `Wybierz drugi trunek do scalenia z „${formatDrinkTitle(drinkA)}”.`
                : conflicts.length > 0
                  ? 'Brakujące pola uzupełnią się automatycznie, a wszystkie oceny przejdą bez straty. Wybierz wartości tylko dla sprzecznych pól:'
                  : 'Brak sprzecznych pól — wszystkie dane uzupełnią się automatycznie, a wszystkie oceny zostaną zachowane.'}
            </p>
          </div>
          <button
            type="button"
            className="mdm-close"
            onClick={onClose}
            disabled={merging}
            aria-label="Zamknij okno"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        {!orderedPair || !mergedPreview ? (
          <div className="mdm-picker">
            <div className="mdm-search-wrap">
              <Search size={16} className="mdm-search-icon" aria-hidden="true" />
              <input
                id={searchId}
                type="search"
                className="mdm-search-input"
                placeholder="Szukaj drugiego trunku po nazwie lub marce…"
                value={searchQuery}
                onChange={(e: ChangeEvent<HTMLInputElement>) =>
                  setSearchQuery(e.target.value)
                }
                autoFocus
              />
            </div>

            <div className="mdm-picker-results">
              {candidateDrinks.length === 0 ? (
                <p className="mdm-empty">Brak innych pasujących trunków.</p>
              ) : (
                <ul className="mdm-picker-list">
                  {candidateDrinks.slice(0, 50).map((item) => (
                    <li key={item.id}>
                      <button
                        type="button"
                        className="mdm-picker-row"
                        onClick={() => {
                          setPickedOtherId(item.id);
                          setConflictChoices({});
                          setError(null);
                        }}
                      >
                        <div className="mdm-picker-row__info">
                          <span className="mdm-picker-row__title">
                            {formatDrinkTitle(item)}
                          </span>
                          <span className="mdm-picker-row__meta">
                            {formatMetaSummary(item).join(' · ')}
                          </span>
                        </div>
                        <ArrowRight size={15} aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ) : (
          <>
            {!drinkB && (
              <button
                type="button"
                className="mdm-change-btn"
                onClick={() => {
                  setPickedOtherId(null);
                  setConflictChoices({});
                  setError(null);
                }}
                disabled={merging}
              >
                ← Wybierz inny trunek do scalenia
              </button>
            )}

            {/* Sekcja wyboru wyłącznie dla pól ze sprzecznością */}
            {conflicts.length > 0 ? (
              <div className="mdm-conflicts">
                {conflicts.map((conflict) => {
                  const activeSide = conflictChoices[conflict.key] ?? 'older';
                  return (
                    <div key={conflict.key} className="mdm-conflict-row">
                      <span className="mdm-conflict-row__label">
                        {conflict.label}
                      </span>
                      <div
                        className="mdm-conflict-options"
                        role="radiogroup"
                        aria-label={`Wybierz wartość dla: ${conflict.label}`}
                      >
                        <button
                          type="button"
                          role="radio"
                          aria-checked={activeSide === 'older'}
                          className={`mdm-conflict-opt${
                            activeSide === 'older' ? ' is-selected' : ''
                          }`}
                          onClick={() =>
                            setConflictChoices((prev) => ({
                              ...prev,
                              [conflict.key]: 'older',
                            }))
                          }
                          disabled={merging}
                        >
                          {activeSide === 'older' && (
                            <Check size={13} aria-hidden="true" />
                          )}
                          <span>{conflict.olderDisplay}</span>
                        </button>
                        <button
                          type="button"
                          role="radio"
                          aria-checked={activeSide === 'newer'}
                          className={`mdm-conflict-opt${
                            activeSide === 'newer' ? ' is-selected' : ''
                          }`}
                          onClick={() =>
                            setConflictChoices((prev) => ({
                              ...prev,
                              [conflict.key]: 'newer',
                            }))
                          }
                          disabled={merging}
                        >
                          {activeSide === 'newer' && (
                            <Check size={13} aria-hidden="true" />
                          )}
                          <span>{conflict.newerDisplay}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="mdm-no-conflicts">
                <CheckCircle2 size={18} aria-hidden="true" />
                <span>
                  Wszystkie pola pasują lub uzupełnią się automatycznie bez
                  sprzeczności.
                </span>
              </div>
            )}

            {/* Podgląd wynikowego scalonego trunku */}
            <div className="mdm-preview">
              <span className="mdm-preview__label">Wynik po scaleniu</span>
              <p className="mdm-preview__title">
                {formatDrinkTitle(mergedPreview)}
              </p>
              <p className="mdm-preview__meta">
                {formatMetaSummary(mergedPreview).join(' · ')}
              </p>
            </div>
          </>
        )}

        {error && (
          <p className="mdm-error" role="alert">
            {error}
          </p>
        )}

        <footer className="mdm-footer">
          <button
            type="button"
            className="mdm-btn mdm-btn--secondary"
            onClick={onClose}
            disabled={merging}
          >
            Anuluj
          </button>
          {orderedPair && (
            <button
              type="button"
              className="mdm-btn mdm-btn--primary"
              onClick={() => void handleConfirmMerge()}
              disabled={merging}
            >
              <GitMerge size={16} aria-hidden="true" />
              <span>{merging ? 'Scalanie…' : 'Scal trunki'}</span>
            </button>
          )}
        </footer>
      </div>
    </div>
  );
};

export default MergeDrinksModal;
