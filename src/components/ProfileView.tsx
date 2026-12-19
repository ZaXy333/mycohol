import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import type { User } from '@supabase/supabase-js';
import { Calendar, Check, Copy, Pencil, Plus, Tag, Trash2, X } from 'lucide-react';
import {
  deleteRating,
  getCategoryLabel,
  updateRatingDate,
  type DrinkCategoryFilter,
  type DrinkRecord,
} from '../lib/drinks';
import {
  fetchOrCreateProfile,
  updateUserProfile,
  type ProfileRecord,
} from '../lib/profile';
import {
  fetchUserRatings,
  formatSavedRatingForExcel,
  getRatingNotes,
  getRatingValueForMoney,
  type RatingRecord,
} from '../lib/ratings';
import {
  MAX_PROFILE_TAGS,
  PROFILE_TAG_CATEGORIES,
  getTagKey,
  parseProfileBio,
  serializeProfileBio,
  type ProfileTag,
  type ProfileTagType,
} from '../utils/profileTags';
import { round } from '../utils/scoring';
import ConfirmModal from './ConfirmModal';
import PolishDatePicker from './PolishDatePicker';
import '../styles/ProfileView.css';

type HeatmapWeeks = 12 | 26 | 52;
type RatingsSortOrder = 'newest' | 'oldest';

const HISTORY_CATEGORIES: ReadonlyArray<{
  value: DrinkCategoryFilter;
  label: string;
}> = [
  { value: 'all', label: 'Wszystkie' },
  { value: 'beer', label: 'Piwo' },
  { value: 'whisky', label: 'Whisky' },
  { value: 'wine', label: 'Wino' },
];

const BUY_AGAIN_LABELS: Record<string, string> = {
  yes: 'Kupię ponownie: Tak',
  maybe: 'Kupię ponownie: Może',
  no: 'Kupię ponownie: Nie',
};

interface HeatmapDay {
  key: string;
  label: string;
  count: number;
  level: 0 | 1 | 2 | 3 | 4;
  isFuture: boolean;
}

interface HeatmapWeek {
  id: string;
  monthLabel: string;
  days: HeatmapDay[];
}

const MONTH_SHORT_PL = [
  'Sty',
  'Lut',
  'Mar',
  'Kwi',
  'Maj',
  'Cze',
  'Lip',
  'Sie',
  'Wrz',
  'Paź',
  'Lis',
  'Gru',
] as const;

const pad2 = (n: number): string => String(n).padStart(2, '0');

const toLocalDayKey = (date: Date): string =>
  `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;

const formatDisplayDate = (date: Date): string =>
  `${pad2(date.getDate())}-${pad2(date.getMonth() + 1)}-${date.getFullYear()}`;

const formatIsoDate = (iso: string): string => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return formatDisplayDate(d);
};

const pluralizeRatings = (count: number): string => {
  if (count === 0) return 'brak ocen';
  if (count === 1) return '1 ocena';
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return `${count} oceny`;
  }
  return `${count} ocen`;
};

const getIntensityLevel = (count: number): 0 | 1 | 2 | 3 | 4 => {
  if (count <= 0) return 0;
  if (count === 1) return 1;
  if (count === 2) return 2;
  if (count <= 4) return 3;
  return 4;
};

const buildHeatmapWeeks = (
  countsByDay: ReadonlyMap<string, number>,
  weeksCount: HeatmapWeeks,
): { weeks: HeatmapWeek[]; totalInRange: number } => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  // Poniedziałek = 0 ... Niedziela = 6
  const todayWeekday = (today.getDay() + 6) % 7;
  const endSunday = new Date(today);
  endSunday.setDate(today.getDate() + (6 - todayWeekday));

  const startMonday = new Date(endSunday);
  startMonday.setDate(endSunday.getDate() - weeksCount * 7 + 1);

  const weeks: HeatmapWeek[] = [];
  let totalInRange = 0;
  let lastMonth = -1;

  for (let w = 0; w < weeksCount; w += 1) {
    const days: HeatmapDay[] = [];
    let weekMonthLabel = '';

    for (let d = 0; d < 7; d += 1) {
      const current = new Date(startMonday);
      current.setDate(startMonday.getDate() + w * 7 + d);
      const key = toLocalDayKey(current);
      const isFuture = current > today;
      const count = isFuture ? 0 : (countsByDay.get(key) ?? 0);

      if (!isFuture) {
        totalInRange += count;
      }

      if (d === 0 && current.getMonth() !== lastMonth) {
        weekMonthLabel = MONTH_SHORT_PL[current.getMonth()];
        lastMonth = current.getMonth();
      }

      days.push({
        key,
        label: `${formatDisplayDate(current)}: ${pluralizeRatings(count)}`,
        count,
        level: getIntensityLevel(count),
        isFuture,
      });
    }

    weeks.push({
      id: days[0].key,
      monthLabel: weekMonthLabel,
      days,
    });
  }

  return { weeks, totalInRange };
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
    area.className = 'pv-clipboard-proxy';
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

export interface ProfileViewProps {
  user: User;
  refreshKey: number;
  onSelectDrink: (drink: DrinkRecord) => void;
  onEditRating: (rating: RatingRecord) => void;
  onRatingsChanged: () => void;
  onProfileUpdated?: (profile: ProfileRecord) => void;
}

const ProfileView = ({
  user,
  refreshKey,
  onSelectDrink,
  onEditRating,
  onRatingsChanged,
  onProfileUpdated,
}: ProfileViewProps) => {
  const usernameId = useId();
  const bioId = useId();
  const customTagId = useId();
  const historySortId = useId();

  const [profile, setProfile] = useState<ProfileRecord | null>(null);
  const [ratings, setRatings] = useState<RatingRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);

  const [editing, setEditing] = useState(false);
  const [draftUsername, setDraftUsername] = useState('');
  const [draftBio, setDraftBio] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSaved, setProfileSaved] = useState(false);

  const [editingTags, setEditingTags] = useState(false);
  const [draftTags, setDraftTags] = useState<ProfileTag[]>([]);
  const [activeTagType, setActiveTagType] = useState<ProfileTagType>('alcohol');
  const [customTagInput, setCustomTagInput] = useState('');
  const [savingTags, setSavingTags] = useState(false);
  const [tagsError, setTagsError] = useState<string | null>(null);

  const [weeksRange, setWeeksRange] = useState<HeatmapWeeks>(26);
  const [historyCategory, setHistoryCategory] = useState<DrinkCategoryFilter>('all');
  const [historySort, setHistorySort] = useState<RatingsSortOrder>('newest');
  const [editingDateId, setEditingDateId] = useState<string | null>(null);
  const [savingDateId, setSavingDateId] = useState<string | null>(null);
  const [copiedRatingId, setCopiedRatingId] = useState<string | null>(null);
  const [pendingDeleteRating, setPendingDeleteRating] = useState<RatingRecord | null>(
    null,
  );
  const [deletingRatingId, setDeletingRatingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const copyTimerRef = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(copyTimerRef.current), []);

  useEffect(() => {
    let active = true;

    Promise.all([fetchOrCreateProfile(user), fetchUserRatings(user.id)])
      .then(([profileData, userRatings]) => {
        if (!active) return;
        setProfile(profileData);
        setRatings(userRatings);
        setError(null);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(
          err instanceof Error ? err.message : 'Nie udało się załadować profilu.',
        );
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [user, refreshKey, retryTick]);

  const handleRetry = useCallback(() => {
    setLoading(true);
    setError(null);
    setRetryTick((prev) => prev + 1);
  }, []);

  const { bioText, tags: profileTags } = useMemo(
    () => parseProfileBio(profile?.bio),
    [profile?.bio],
  );

  const openEdit = () => {
    setDraftUsername(profile?.username ?? '');
    setDraftBio(bioText);
    setProfileError(null);
    setProfileSaved(false);
    setEditingTags(false);
    setEditing(true);
  };

  const cancelEdit = () => {
    setEditing(false);
    setProfileError(null);
  };

  const handleSaveProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setProfileError(null);
    setProfileSaved(false);

    if (!draftUsername.trim()) {
      setProfileError('Podaj nazwę użytkownika.');
      return;
    }

    setSavingProfile(true);
    try {
      const updated = await updateUserProfile(user.id, {
        username: draftUsername,
        bio: serializeProfileBio(draftBio, profileTags),
        avatar_url: profile?.avatar_url ?? null,
      });
      setProfile(updated);
      onProfileUpdated?.(updated);
      setEditing(false);
      setProfileSaved(true);
    } catch (err) {
      setProfileError(
        err instanceof Error ? err.message : 'Nie udało się zapisać profilu.',
      );
    } finally {
      setSavingProfile(false);
    }
  };

  const openTagsEditor = () => {
    setDraftTags(profileTags);
    setCustomTagInput('');
    setTagsError(null);
    setProfileSaved(false);
    setEditing(false);
    setEditingTags(true);
  };

  const cancelTagsEditor = () => {
    setEditingTags(false);
    setTagsError(null);
    setCustomTagInput('');
  };

  const toggleDraftTag = (type: ProfileTagType, label: string) => {
    const clean = label.trim().slice(0, 32);
    if (!clean) return;
    const candidate: ProfileTag = { type, label: clean };
    const key = getTagKey(candidate);

    setTagsError(null);
    setDraftTags((prev) => {
      if (prev.some((t) => getTagKey(t) === key)) {
        return prev.filter((t) => getTagKey(t) !== key);
      }
      if (prev.length >= MAX_PROFILE_TAGS) {
        setTagsError(`Możesz wybrać maksymalnie ${MAX_PROFILE_TAGS} tagów.`);
        return prev;
      }
      return [...prev, candidate];
    });
  };

  const handleAddCustomTag = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const clean = customTagInput.trim().slice(0, 32);
    if (!clean) return;
    const candidate: ProfileTag = { type: activeTagType, label: clean };
    const key = getTagKey(candidate);

    if (draftTags.some((t) => getTagKey(t) === key)) {
      setCustomTagInput('');
      return;
    }
    if (draftTags.length >= MAX_PROFILE_TAGS) {
      setTagsError(`Możesz wybrać maksymalnie ${MAX_PROFILE_TAGS} tagów.`);
      return;
    }

    setTagsError(null);
    setDraftTags((prev) => [...prev, candidate]);
    setCustomTagInput('');
  };

  const handleSaveTags = async () => {
    setTagsError(null);
    setSavingTags(true);
    try {
      const updated = await updateUserProfile(user.id, {
        username: profile?.username || 'Degustator',
        bio: serializeProfileBio(bioText, draftTags),
        avatar_url: profile?.avatar_url ?? null,
      });
      setProfile(updated);
      onProfileUpdated?.(updated);
      setEditingTags(false);
      setProfileSaved(true);
    } catch (err) {
      setTagsError(
        err instanceof Error ? err.message : 'Nie udało się zapisać tagów.',
      );
    } finally {
      setSavingTags(false);
    }
  };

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
            item.id === ratingId ? { ...item, created_at: savedIso } : item,
          ),
        );
        setEditingDateId(null);
        onRatingsChanged();
      } catch (err) {
        setActionError(
          err instanceof Error ? err.message : 'Nie udało się zmienić daty oceny.',
        );
      } finally {
        setSavingDateId(null);
      }
    },
    [user, onRatingsChanged],
  );

  const stats = useMemo(() => {
    const total = ratings.length;
    const uniqueDrinks = new Set(ratings.map((r) => r.drink_id)).size;
    const avgScore =
      total > 0
        ? round(
            ratings.reduce((sum, r) => sum + r.normalized_score, 0) / total,
            1,
          )
        : null;

    const countsByDay = new Map<string, number>();
    for (const r of ratings) {
      const d = new Date(r.created_at);
      if (Number.isNaN(d.getTime())) continue;
      const key = toLocalDayKey(d);
      countsByDay.set(key, (countsByDay.get(key) ?? 0) + 1);
    }

    return {
      total,
      uniqueDrinks,
      avgScore,
      activeDays: countsByDay.size,
      countsByDay,
    };
  }, [ratings]);

  const heatmap = useMemo(
    () => buildHeatmapWeeks(stats.countsByDay, weeksRange),
    [stats.countsByDay, weeksRange],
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
    const filtered =
      historyCategory === 'all'
        ? ratings
        : ratings.filter(
            (r) => r.drink?.category.toLowerCase() === historyCategory,
          );

    return [...filtered].sort((a, b) => {
      const ta = new Date(a.created_at).getTime() || 0;
      const tb = new Date(b.created_at).getTime() || 0;
      return historySort === 'newest' ? tb - ta : ta - tb;
    });
  }, [ratings, historyCategory, historySort]);

  if (loading) {
    return (
      <div className="pv-state" role="status" aria-live="polite">
        Ładowanie profilu…
      </div>
    );
  }

  if (error) {
    return (
      <div className="pv-state pv-state--error" role="alert">
        <p className="pv-state__text">{error}</p>
        <button type="button" className="pv-btn pv-btn--secondary" onClick={handleRetry}>
          Spróbuj ponownie
        </button>
      </div>
    );
  }

  const displayName = profile?.username || 'Degustator';
  const initials = displayName.slice(0, 2).toUpperCase();
  const activeTagCategory =
    PROFILE_TAG_CATEGORIES.find((cat) => cat.type === activeTagType) ??
    PROFILE_TAG_CATEGORIES[0];
  const draftTagKeys = new Set(draftTags.map(getTagKey));

  return (
    <section className="pv" aria-labelledby="pv-heading">
      {/* --- Karta profilu --------------------------------------------------- */}
      <div className="pv-card pv-profile">
        <div className="pv-profile__head">
          <div className="pv-avatar" aria-hidden="true">
            {profile?.avatar_url ? (
              <img
                src={profile.avatar_url}
                alt=""
                className="pv-avatar__img"
              />
            ) : (
              <span>{initials}</span>
            )}
          </div>

          <div className="pv-profile__identity">
            <h1 id="pv-heading" className="pv-username">
              {displayName}
            </h1>
            {bioText ? (
              <p className="pv-bio">{bioText}</p>
            ) : (
              <p className="pv-bio pv-bio--empty">
                Brak opisu — dodaj krótki opis swoich ulubionych trunków.
              </p>
            )}
          </div>

          {!editing && !editingTags && (
            <div className="pv-profile__actions">
              <button
                type="button"
                className="pv-btn pv-btn--secondary"
                onClick={openTagsEditor}
              >
                <Tag size={15} aria-hidden="true" />
                <span>{profileTags.length > 0 ? 'Edytuj tagi' : 'Dodaj tagi'}</span>
              </button>
              <button
                type="button"
                className="pv-btn pv-btn--secondary"
                onClick={openEdit}
              >
                <Pencil size={15} aria-hidden="true" />
                <span>Edytuj profil</span>
              </button>
            </div>
          )}
        </div>

        {/* --- Kolorowe tagi upodobań ---------------------------------------- */}
        {!editingTags && (
          <div className="pv-taste-tags">
            {profileTags.length > 0 ? (
              <>
                <ul className="pv-taste-tags__list" aria-label="Upodobania smakowe">
                  {profileTags.map((tag) => (
                    <li
                      key={getTagKey(tag)}
                      className={`pv-taste-tag pv-taste-tag--${tag.type}`}
                    >
                      <span className="pv-taste-tag__dot" aria-hidden="true" />
                      <span>{tag.label}</span>
                    </li>
                  ))}
                </ul>
                <div className="pv-taste-legend" aria-hidden="true">
                  {PROFILE_TAG_CATEGORIES.map((cat) => (
                    <span key={cat.type} className="pv-taste-legend__item">
                      <span
                        className={`pv-taste-legend__dot pv-taste-legend__dot--${cat.type}`}
                      />
                      <span>{cat.label}</span>
                    </span>
                  ))}
                </div>
              </>
            ) : (
              <p className="pv-taste-tags__empty">
                Brak tagów upodobań — kliknij „Dodaj tagi”, aby pokazać jakie alkohole,
                smaki i nuty lubisz najbardziej.
              </p>
            )}
          </div>
        )}

        {editingTags && (
          <div className="pv-tags-editor">
            <div className="pv-tags-editor__head">
              <div>
                <h2 className="pv-tags-editor__title">Tagi upodobań</h2>
                <p className="pv-tags-editor__sub">
                  Wybierz gotowe propozycje lub dopisz własne ({draftTags.length} /{' '}
                  {MAX_PROFILE_TAGS}). Każdy typ ma własny kolor.
                </p>
              </div>
            </div>

            {draftTags.length > 0 && (
              <ul className="pv-taste-tags__list" aria-label="Wybrane tagi">
                {draftTags.map((tag) => (
                  <li key={getTagKey(tag)}>
                    <button
                      type="button"
                      className={`pv-taste-tag pv-taste-tag--${tag.type} pv-taste-tag--removable`}
                      onClick={() => toggleDraftTag(tag.type, tag.label)}
                      aria-label={`Usuń tag: ${tag.label}`}
                    >
                      <span className="pv-taste-tag__dot" aria-hidden="true" />
                      <span>{tag.label}</span>
                      <X size={12} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <div className="pv-tag-cats" role="tablist" aria-label="Kategoria tagów">
              {PROFILE_TAG_CATEGORIES.map((cat) => {
                const isActive = activeTagType === cat.type;
                return (
                  <button
                    key={cat.type}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    className={`pv-tag-cat pv-tag-cat--${cat.type}${
                      isActive ? ' is-active' : ''
                    }`}
                    onClick={() => setActiveTagType(cat.type)}
                  >
                    <span
                      className={`pv-taste-legend__dot pv-taste-legend__dot--${cat.type}`}
                      aria-hidden="true"
                    />
                    <span>{cat.label}</span>
                  </button>
                );
              })}
            </div>

            <ul className="pv-tag-presets" aria-label={`Propozycje: ${activeTagCategory.label}`}>
              {activeTagCategory.presets.map((preset) => {
                const selected = draftTagKeys.has(
                  getTagKey({ type: activeTagType, label: preset }),
                );
                return (
                  <li key={preset}>
                    <button
                      type="button"
                      className={`pv-preset-btn pv-preset-btn--${activeTagType}${
                        selected ? ' is-selected' : ''
                      }`}
                      aria-pressed={selected}
                      onClick={() => toggleDraftTag(activeTagType, preset)}
                    >
                      {selected && <Check size={12} aria-hidden="true" />}
                      <span>{preset}</span>
                    </button>
                  </li>
                );
              })}
            </ul>

            <form className="pv-custom-tag-form" onSubmit={handleAddCustomTag}>
              <label htmlFor={customTagId} className="pv-sr-only">
                Dodaj własny tag w kategorii {activeTagCategory.label}
              </label>
              <input
                id={customTagId}
                type="text"
                className="pv-input pv-custom-tag-input"
                maxLength={32}
                placeholder={`Własny tag (${activeTagCategory.placeholder})`}
                value={customTagInput}
                onChange={(e: ChangeEvent<HTMLInputElement>) =>
                  setCustomTagInput(e.target.value)
                }
                disabled={savingTags}
              />
              <button
                type="submit"
                className="pv-btn pv-btn--secondary"
                disabled={savingTags || !customTagInput.trim()}
              >
                <Plus size={15} aria-hidden="true" />
                <span>Dodaj</span>
              </button>
            </form>

            {tagsError && (
              <p className="pv-banner pv-banner--error" role="alert">
                {tagsError}
              </p>
            )}

            <div className="pv-edit-actions">
              <button
                type="button"
                className="pv-btn pv-btn--secondary"
                onClick={cancelTagsEditor}
                disabled={savingTags}
              >
                <X size={15} aria-hidden="true" />
                <span>Anuluj</span>
              </button>
              <button
                type="button"
                className="pv-btn pv-btn--primary"
                onClick={() => void handleSaveTags()}
                disabled={savingTags}
              >
                {savingTags ? 'Zapisywanie…' : 'Zapisz tagi'}
              </button>
            </div>
          </div>
        )}

        {profileSaved && !editing && !editingTags && (
          <p className="pv-banner pv-banner--success" role="status">
            Zapisano zmiany w profilu.
          </p>
        )}

        {editing && (
          <form className="pv-edit-form" onSubmit={handleSaveProfile} noValidate>
            <div className="pv-field">
              <label htmlFor={usernameId} className="pv-field__label">
                Nazwa użytkownika (nick)
              </label>
              <input
                id={usernameId}
                type="text"
                className="pv-input"
                maxLength={40}
                value={draftUsername}
                onChange={(e: ChangeEvent<HTMLInputElement>) =>
                  setDraftUsername(e.target.value)
                }
                disabled={savingProfile}
                required
              />
            </div>

            <div className="pv-field">
              <label htmlFor={bioId} className="pv-field__label">
                Krótki opis (bio)
              </label>
              <textarea
                id={bioId}
                className="pv-textarea"
                rows={3}
                maxLength={240}
                placeholder="np. Fan torfowej whisky z Islay i klasycznych pilsów."
                value={draftBio}
                onChange={(e: ChangeEvent<HTMLTextAreaElement>) =>
                  setDraftBio(e.target.value)
                }
                disabled={savingProfile}
              />
              <span className="pv-field__counter">{draftBio.length} / 240</span>
            </div>

            {profileError && (
              <p className="pv-banner pv-banner--error" role="alert">
                {profileError}
              </p>
            )}

            <div className="pv-edit-actions">
              <button
                type="button"
                className="pv-btn pv-btn--secondary"
                onClick={cancelEdit}
                disabled={savingProfile}
              >
                <X size={15} aria-hidden="true" />
                <span>Anuluj</span>
              </button>
              <button
                type="submit"
                className="pv-btn pv-btn--primary"
                disabled={savingProfile}
              >
                {savingProfile ? 'Zapisywanie…' : 'Zapisz profil'}
              </button>
            </div>
          </form>
        )}

        <div className="pv-stats">
          <div className="pv-stat">
            <span className="pv-stat__label">Wszystkie oceny</span>
            <span className="pv-stat__value">{stats.total}</span>
          </div>
          <div className="pv-stat">
            <span className="pv-stat__label">Ocenione trunki</span>
            <span className="pv-stat__value">{stats.uniqueDrinks}</span>
          </div>
          <div className="pv-stat">
            <span className="pv-stat__label">Średnia ocena</span>
            <span className="pv-stat__value">
              {stats.avgScore !== null
                ? `${stats.avgScore.toLocaleString('pl-PL', { maximumFractionDigits: 1 })} / 100`
                : '–'}
            </span>
          </div>
          <div className="pv-stat">
            <span className="pv-stat__label">Dni aktywności</span>
            <span className="pv-stat__value">{stats.activeDays}</span>
          </div>
        </div>
      </div>

      {/* --- Heatmapa aktywności --------------------------------------------- */}
      <section className="pv-card pv-heatmap-card" aria-labelledby="pv-hm-heading">
        <div className="pv-section-head">
          <div>
            <h2 id="pv-hm-heading" className="pv-section-title">
              Aktywność degustacyjna
            </h2>
            <p className="pv-section-sub">
              {pluralizeRatings(heatmap.totalInRange)} w ostatnich {weeksRange} tygodniach
            </p>
          </div>

          <div className="pv-range-switch" role="group" aria-label="Zakres heatmapy">
            {([12, 26, 52] as const).map((w) => (
              <button
                key={w}
                type="button"
                className={`pv-range-switch__btn${weeksRange === w ? ' is-active' : ''}`}
                aria-pressed={weeksRange === w}
                onClick={() => setWeeksRange(w)}
              >
                {w} tyg.
              </button>
            ))}
          </div>
        </div>

        <div className="pv-hm-scroll">
          <div className="pv-hm">
            <div className="pv-hm__weekdays" aria-hidden="true">
              <span>Pn</span>
              <span>Śr</span>
              <span>Pt</span>
            </div>

            <div className="pv-hm__grid">
              {heatmap.weeks.map((week) => (
                <div key={week.id} className="pv-hm__col">
                  <span className="pv-hm__month" aria-hidden="true">
                    {week.monthLabel}
                  </span>
                  <div className="pv-hm__days">
                    {week.days.map((day) => (
                      <span
                        key={day.key}
                        className={`pv-hm__cell pv-hm__cell--l${day.level}${
                          day.isFuture ? ' is-future' : ''
                        }`}
                        title={day.isFuture ? '' : day.label}
                        aria-label={day.isFuture ? undefined : day.label}
                      />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="pv-hm-legend" aria-hidden="true">
          <span>Mniej</span>
          <span className="pv-hm__cell pv-hm__cell--l0" />
          <span className="pv-hm__cell pv-hm__cell--l1" />
          <span className="pv-hm__cell pv-hm__cell--l2" />
          <span className="pv-hm__cell pv-hm__cell--l3" />
          <span className="pv-hm__cell pv-hm__cell--l4" />
          <span>Więcej</span>
        </div>
      </section>

      {/* --- Lista ostatnich ocen -------------------------------------------- */}
      <section className="pv-history" aria-labelledby="pv-history-heading">
        <div className="pv-section-head">
          <div>
            <h2 id="pv-history-heading" className="pv-section-title">
              Moje ostatnie oceny
            </h2>
            <p className="pv-section-sub">
              Najedź i kliknij datę, aby szybko ją zmienić, albo skopiuj wiersz do Excela.
            </p>
          </div>
        </div>

        {ratings.length > 0 && (
          <div className="pv-history-controls">
            <div className="pv-history-filters" role="group" aria-label="Filtruj oceny po kategorii">
              {HISTORY_CATEGORIES.map((cat) => {
                const active = historyCategory === cat.value;
                return (
                  <button
                    key={cat.value}
                    type="button"
                    className={`pv-history-filter-btn${active ? ' is-active' : ''}`}
                    aria-pressed={active}
                    onClick={() => setHistoryCategory(cat.value)}
                  >
                    <span>{cat.label}</span>
                    <span className="pv-history-filter-btn__count">
                      {historyCounts[cat.value]}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="pv-history-sort">
              <label htmlFor={historySortId} className="pv-history-sort__label">
                Sortuj:
              </label>
              <select
                id={historySortId}
                className="pv-history-sort__select"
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
        )}

        {actionError && (
          <p className="pv-banner pv-banner--error" role="alert">
            {actionError}
          </p>
        )}

        {ratings.length === 0 ? (
          <div className="pv-state">
            <p className="pv-state__text">
              Nie masz jeszcze żadnych ocen. Wybierz trunek w zakładce Baza i dodaj pierwszą ocenę.
            </p>
          </div>
        ) : visibleRatings.length === 0 ? (
          <div className="pv-state">
            <p className="pv-state__text">
              Brak ocen w wybranej kategorii.
            </p>
            <button
              type="button"
              className="pv-btn pv-btn--secondary"
              onClick={() => setHistoryCategory('all')}
            >
              Pokaż wszystkie
            </button>
          </div>
        ) : (
          <ul className="pv-ratings-list">
            {visibleRatings.map((rating) => {
              const drink = rating.drink;
              const notes = getRatingNotes(rating);
              const vfm = getRatingValueForMoney(rating);
              const isCopied = copiedRatingId === rating.id;
              const points10 = round(rating.normalized_score / 10, 2);
              const servingStyle =
                typeof rating.details.serving_style === 'string'
                  ? rating.details.serving_style
                  : null;
              const wouldBuyAgain =
                typeof rating.details.would_buy_again === 'string'
                  ? rating.details.would_buy_again
                  : null;
              const isEditingDate = editingDateId === rating.id;
              const isSavingDate = savingDateId === rating.id;
              const ratingDateObj = new Date(rating.created_at);
              const isoDay = Number.isNaN(ratingDateObj.getTime())
                ? ''
                : toLocalDayKey(ratingDateObj);

              return (
                <li key={rating.id} className="pv-rating-card">
                  <div className="pv-rating-card__top">
                    <div className="pv-rating-card__info">
                      <div className="pv-rating-card__badges">
                        {drink && (
                          <span
                            className={`pv-cat pv-cat--${drink.category.toLowerCase()}`}
                          >
                            {getCategoryLabel(drink.category)}
                          </span>
                        )}
                        <span className="pv-pill">
                          {rating.mode === 'pro' ? 'Tryb Pro' : 'Tryb Prosty'}
                        </span>
                        {isEditingDate ? (
                          <div className="pv-inline-date">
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
                            className="pv-date-pill"
                            title="Kliknij, aby zmienić datę oceny"
                            disabled={isSavingDate}
                            onClick={() => setEditingDateId(rating.id)}
                          >
                            <Calendar
                              size={12}
                              className="pv-date-pill__icon"
                              aria-hidden="true"
                            />
                            <span>
                              {isSavingDate
                                ? 'Zapisywanie…'
                                : formatIsoDate(rating.created_at)}
                            </span>
                            <span className="pv-date-pill__hint">Zmień</span>
                          </button>
                        )}
                        {servingStyle && <span className="pv-pill">{servingStyle}</span>}
                        {wouldBuyAgain && BUY_AGAIN_LABELS[wouldBuyAgain] && (
                          <span className="pv-pill">
                            {BUY_AGAIN_LABELS[wouldBuyAgain]}
                          </span>
                        )}
                      </div>

                      {drink ? (
                        <button
                          type="button"
                          className="pv-drink-link"
                          onClick={() => onSelectDrink(drink)}
                        >
                          {drink.brand && (
                            <span className="pv-drink-link__brand">{drink.brand}</span>
                          )}
                          <span className="pv-drink-link__name">{drink.name}</span>
                        </button>
                      ) : (
                        <p className="pv-drink-missing">Usunięty trunek</p>
                      )}
                    </div>

                    <div className="pv-rating-card__score">
                      <span className="pv-rating-card__num">
                        {rating.normalized_score.toLocaleString('pl-PL', {
                          maximumFractionDigits: 1,
                        })}
                      </span>
                      <span className="pv-rating-card__sub">
                        / 100 (
                        {points10.toLocaleString('pl-PL', {
                          maximumFractionDigits: 2,
                        })}
                        /10)
                      </span>
                    </div>
                  </div>

                  {vfm !== null && (
                    <p className="pv-rating-card__meta">
                      Jakość / cena:{' '}
                      <strong>
                        {vfm.toLocaleString('pl-PL', { maximumFractionDigits: 2 })}
                      </strong>
                    </p>
                  )}

                  {notes.length > 0 && (
                    <ul className="pv-notes" aria-label="Nuty smakowe">
                      {notes.map((note) => (
                        <li key={note} className="pv-notes__tag">
                          {note}
                        </li>
                      ))}
                    </ul>
                  )}

                  {rating.comment && (
                    <p className="pv-rating-card__comment">{rating.comment}</p>
                  )}

                  <div className="pv-rating-card__actions">
                    {drink && (
                      <>
                        <button
                          type="button"
                          className={`pv-copy-btn${isCopied ? ' is-copied' : ''}`}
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
                              <span>Kopiuj wiersz do Excela</span>
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          className="pv-copy-btn"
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
                      className="pv-copy-btn pv-copy-btn--danger"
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
      </section>

      <ConfirmModal
        open={pendingDeleteRating !== null}
        title="Usuń ocenę"
        message={
          pendingDeleteRating
            ? `Czy na pewno chcesz usunąć ocenę dla „${
                pendingDeleteRating.drink
                  ? `${pendingDeleteRating.drink.brand ? `${pendingDeleteRating.drink.brand} ` : ''}${pendingDeleteRating.drink.name}`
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

export default ProfileView;
