import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import type { ChangeEvent, FormEvent, MouseEvent } from 'react';
import type { User } from '@supabase/supabase-js';
import { ArrowRight, Check, Pencil, Plus, X } from 'lucide-react';
import {
  fetchOrCreateProfile,
  updateUserProfile,
  type ProfileRecord,
} from '../lib/profile';
import { fetchUserRatings, type RatingRecord } from '../lib/ratings';
import {
  formatDatePl,
  getRatingDateSource,
  parseDateValue,
  toIsoDateInput,
} from '../utils/date';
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
import '../styles/ProfileView.css';

type HeatmapWeeks = 12 | 26 | 52;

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

const toLocalDayKey = (date: Date): string => toIsoDateInput(date);

const formatDisplayDate = (date: Date): string => formatDatePl(date);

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

export interface ProfileViewProps {
  user: User;
  refreshKey: number;
  onOpenMyRatings?: () => void;
  onProfileUpdated?: (profile: ProfileRecord) => void;
}

const ProfileView = ({
  user,
  refreshKey,
  onOpenMyRatings,
  onProfileUpdated,
}: ProfileViewProps) => {
  const usernameId = useId();
  const bioId = useId();
  const customTagId = useId();
  const editModalTitleId = useId();

  const [profile, setProfile] = useState<ProfileRecord | null>(null);
  const [ratings, setRatings] = useState<RatingRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);

  const [editing, setEditing] = useState(false);
  const [draftUsername, setDraftUsername] = useState('');
  const [draftBio, setDraftBio] = useState('');
  const [draftTags, setDraftTags] = useState<ProfileTag[]>([]);
  const [activeTagType, setActiveTagType] = useState<ProfileTagType>('alcohol');
  const [customTagInput, setCustomTagInput] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSaved, setProfileSaved] = useState(false);

  const [weeksRange, setWeeksRange] = useState<HeatmapWeeks>(26);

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

  useEffect(() => {
    if (!editing) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !savingProfile) {
        setEditing(false);
        setProfileError(null);
        setCustomTagInput('');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editing, savingProfile]);

  const openEdit = () => {
    setDraftUsername(profile?.username ?? '');
    setDraftBio(bioText);
    setDraftTags(profileTags);
    setCustomTagInput('');
    setProfileError(null);
    setProfileSaved(false);
    setEditing(true);
  };

  const cancelEdit = () => {
    if (savingProfile) return;
    setEditing(false);
    setProfileError(null);
    setCustomTagInput('');
  };

  const handleEditBackdropClick = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget) {
      cancelEdit();
    }
  };

  const toggleDraftTag = (type: ProfileTagType, label: string) => {
    const clean = label.trim().slice(0, 32);
    if (!clean) return;
    const candidate: ProfileTag = { type, label: clean };
    const key = getTagKey(candidate);

    setProfileError(null);
    setDraftTags((prev) => {
      if (prev.some((t) => getTagKey(t) === key)) {
        return prev.filter((t) => getTagKey(t) !== key);
      }
      if (prev.length >= MAX_PROFILE_TAGS) {
        setProfileError(`Możesz wybrać maksymalnie ${MAX_PROFILE_TAGS} tagów.`);
        return prev;
      }
      return [...prev, candidate];
    });
  };

  const handleAddCustomTag = () => {
    const clean = customTagInput.trim().slice(0, 32);
    if (!clean) return;
    const candidate: ProfileTag = { type: activeTagType, label: clean };
    const key = getTagKey(candidate);

    if (draftTags.some((t) => getTagKey(t) === key)) {
      setCustomTagInput('');
      return;
    }
    if (draftTags.length >= MAX_PROFILE_TAGS) {
      setProfileError(`Możesz wybrać maksymalnie ${MAX_PROFILE_TAGS} tagów.`);
      return;
    }

    setProfileError(null);
    setDraftTags((prev) => [...prev, candidate]);
    setCustomTagInput('');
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
        bio: serializeProfileBio(draftBio, draftTags),
        avatar_url: profile?.avatar_url ?? null,
      });
      setProfile(updated);
      onProfileUpdated?.(updated);
      setEditing(false);
      setCustomTagInput('');
      setProfileSaved(true);
    } catch (err) {
      setProfileError(
        err instanceof Error ? err.message : 'Nie udało się zapisać profilu.',
      );
    } finally {
      setSavingProfile(false);
    }
  };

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
      const d = parseDateValue(getRatingDateSource(r));
      if (!d) continue;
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
        <button
          type="button"
          className="pv-btn pv-btn--secondary"
          onClick={handleRetry}
        >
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

          <button
            type="button"
            className="pv-btn pv-btn--secondary"
            onClick={openEdit}
          >
            <Pencil size={15} aria-hidden="true" />
            <span>Edytuj profil</span>
          </button>
        </div>

        {/* --- Kolorowe tagi upodobań ---------------------------------------- */}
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
              Brak tagów upodobań — kliknij „Edytuj profil”, aby dodać ulubione
              alkohole, smaki i nuty.
            </p>
          )}
        </div>

        {profileSaved && !editing && (
          <p className="pv-banner pv-banner--success" role="status">
            Zapisano zmiany w profilu.
          </p>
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
                ? `${stats.avgScore.toLocaleString('pl-PL', {
                    maximumFractionDigits: 1,
                  })} / 100`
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
              {pluralizeRatings(heatmap.totalInRange)} w ostatnich {weeksRange}{' '}
              tygodniach
            </p>
          </div>

          <div
            className="pv-range-switch"
            role="group"
            aria-label="Zakres heatmapy"
          >
            {([12, 26, 52] as const).map((w) => (
              <button
                key={w}
                type="button"
                className={`pv-range-switch__btn${
                  weeksRange === w ? ' is-active' : ''
                }`}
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

        {onOpenMyRatings && (
          <div className="pv-profile__cta-row">
            <button
              type="button"
              className="pv-btn pv-btn--secondary"
              onClick={onOpenMyRatings}
            >
              <span>Przejdź do Moich ocen ({stats.total})</span>
              <ArrowRight size={15} aria-hidden="true" />
            </button>
          </div>
        )}
      </section>

      {/* --- Modal: Edycja profilu i tagów upodobań -------------------------- */}
      {editing && (
        <div className="pv-backdrop" onClick={handleEditBackdropClick}>
          <div
            className="pv-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby={editModalTitleId}
          >
            <header className="pv-dialog__head">
              <div>
                <h2 id={editModalTitleId} className="pv-dialog__title">
                  Edytuj profil
                </h2>
                <p className="pv-dialog__sub">
                  Zmień nick, opis oraz wybierz kolorowe tagi swoich upodobań.
                </p>
              </div>
              <button
                type="button"
                className="pv-dialog__close"
                onClick={cancelEdit}
                disabled={savingProfile}
                aria-label="Zamknij okno edycji"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </header>

            <form
              className="pv-modal-form"
              onSubmit={handleSaveProfile}
              noValidate
            >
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
                  placeholder="np. Fan szkockiej whisky z Islay i klasycznych pilsów."
                  value={draftBio}
                  onChange={(e: ChangeEvent<HTMLTextAreaElement>) =>
                    setDraftBio(e.target.value)
                  }
                  disabled={savingProfile}
                />
                <span className="pv-field__counter">{draftBio.length} / 240</span>
              </div>

              <div className="pv-tags-editor">
                <div>
                  <h3 className="pv-tags-editor__title">Tagi upodobań</h3>
                  <p className="pv-tags-editor__sub">
                    Wybrano {draftTags.length} / {MAX_PROFILE_TAGS}. Każdy typ ma
                    własny kolor.
                  </p>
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

                <div
                  className="pv-tag-cats"
                  role="tablist"
                  aria-label="Kategoria tagów"
                >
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

                <ul
                  className="pv-tag-presets"
                  aria-label={`Propozycje: ${activeTagCategory.label}`}
                >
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

                <div className="pv-custom-tag-form">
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
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddCustomTag();
                      }
                    }}
                    disabled={savingProfile}
                  />
                  <button
                    type="button"
                    className="pv-btn pv-btn--secondary"
                    onClick={handleAddCustomTag}
                    disabled={savingProfile || !customTagInput.trim()}
                  >
                    <Plus size={15} aria-hidden="true" />
                    <span>Dodaj</span>
                  </button>
                </div>
              </div>

              {profileError && (
                <p className="pv-banner pv-banner--error" role="alert">
                  {profileError}
                </p>
              )}

              <footer className="pv-edit-actions">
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
              </footer>
            </form>
          </div>
        </div>
      )}
    </section>
  );
};

export default ProfileView;
