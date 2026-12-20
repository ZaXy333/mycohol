import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import type { ChangeEvent } from 'react';
import type { User } from '@supabase/supabase-js';
import {
  ArrowLeft,
  Check,
  Clock,
  Search,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  formatDrinkTitle,
  getCategoryLabel,
  type DrinkRecord,
} from '../lib/drinks';
import {
  acceptFriendRequest,
  fetchFriendRatings,
  fetchFriendships,
  fetchUsersRatingStats,
  removeFriendship,
  searchProfiles,
  sendFriendRequest,
  type FriendshipRecord,
  type FriendshipsBundle,
  type PublicProfile,
  type UserRatingStats,
} from '../lib/friends';
import {
  getRatingNotes,
  getRatingValueForMoney,
  type RatingRecord,
} from '../lib/ratings';
import {
  PROFILE_TAG_CATEGORIES,
  getTagKey,
  parseProfileBio,
} from '../utils/profileTags';
import { formatDatePl, getRatingDateSource } from '../utils/date';
import { round } from '../utils/scoring';
import ConfirmModal from './ConfirmModal';
import '../styles/FriendsSection.css';

const BUY_AGAIN_LABELS: Record<string, string> = {
  yes: 'Kupię ponownie: Tak',
  maybe: 'Kupię ponownie: Może',
  no: 'Kupię ponownie: Nie',
};

const formatRatingDate = (rating: RatingRecord): string =>
  formatDatePl(getRatingDateSource(rating));

const pluralizeRatings = (count: number): string => {
  if (count === 1) return '1 ocena';
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return `${count} oceny`;
  }
  return `${count} ocen`;
};

const ProfileAvatar = ({ profile }: { profile: PublicProfile }) => (
  <span className="fs-avatar" aria-hidden="true">
    {profile.avatar_url ? (
      <img src={profile.avatar_url} alt="" className="fs-avatar__img" />
    ) : (
      profile.username.slice(0, 2).toUpperCase()
    )}
  </span>
);

type PendingRemoval = {
  friendship: FriendshipRecord;
  mode: 'remove' | 'reject' | 'cancel';
};

export interface FriendsSectionProps {
  user: User;
  refreshKey: number;
  selectedFriendId?: string | null;
  onSelectFriend?: (friendId: string | null) => void;
  onSelectDrink?: (drink: DrinkRecord) => void;
  onIncomingCountChange?: (count: number) => void;
}

const FriendsSection = ({
  user,
  refreshKey,
  selectedFriendId = null,
  onSelectFriend,
  onSelectDrink,
  onIncomingCountChange,
}: FriendsSectionProps) => {
  const searchId = useId();

  const [bundle, setBundle] = useState<FriendshipsBundle>({
    friends: [],
    incoming: [],
    outgoing: [],
  });
  const [statsByUser, setStatsByUser] = useState<Map<string, UserRatingStats>>(
    () => new Map(),
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<PublicProfile[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [pendingRemoval, setPendingRemoval] = useState<PendingRemoval | null>(null);

  const [cachedFriend, setCachedFriend] = useState<PublicProfile | null>(null);
  const [friendRatings, setFriendRatings] = useState<RatingRecord[]>([]);
  const [friendRatingsLoading, setFriendRatingsLoading] = useState(false);
  const [friendRatingsError, setFriendRatingsError] = useState<string | null>(null);

  const selectedFriend = useMemo<PublicProfile | null>(() => {
    if (!selectedFriendId) return null;
    if (cachedFriend?.id === selectedFriendId) return cachedFriend;
    const fromFriends = bundle.friends.find((f) => f.friend.id === selectedFriendId);
    if (fromFriends) return fromFriends.friend;
    const fromSearch = searchResults.find((p) => p.id === selectedFriendId);
    if (fromSearch) return fromSearch;
    return null;
  }, [selectedFriendId, cachedFriend, bundle.friends, searchResults]);

  // Ładowanie relacji znajomych + statystyk ocen
  useEffect(() => {
    let active = true;

    fetchFriendships(user)
      .then(async (data) => {
        if (!active) return;
        setBundle(data);
        onIncomingCountChange?.(data.incoming.length);

        const friendIds = data.friends.map((f) => f.friend.id);
        if (friendIds.length > 0) {
          try {
            const stats = await fetchUsersRatingStats(friendIds);
            if (active) setStatsByUser(stats);
          } catch {
            /* statystyki są pomocnicze */
          }
        } else {
          setStatsByUser(new Map());
        }

        setError(null);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : 'Nie udało się pobrać listy znajomych.',
        );
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [user, refreshKey, reloadTick, onIncomingCountChange]);

  // Wyszukiwanie użytkowników (min. 2 znaki, debounce 280ms)
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (trimmed.length < 2) return;

    let active = true;
    const timer = window.setTimeout(() => {
      setSearching(true);
      setSearchError(null);
      searchProfiles(trimmed, user)
        .then((profiles) => {
          if (!active) return;
          setSearchResults(profiles);
          setSearching(false);
        })
        .catch((err: unknown) => {
          if (!active) return;
          setSearchError(
            err instanceof Error
              ? err.message
              : 'Nie udało się wyszukać użytkowników.',
          );
          setSearching(false);
        });
    }, 280);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [searchQuery, user]);

  // Ładowanie ocen wybranego znajomego
  useEffect(() => {
    if (!selectedFriend) return;
    let active = true;

    fetchFriendRatings(selectedFriend.id)
      .then((rows) => {
        if (!active) return;
        setFriendRatings(rows);
        setFriendRatingsError(null);
        setFriendRatingsLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setFriendRatingsError(
          err instanceof Error
            ? err.message
            : 'Nie udało się pobrać ocen tego znajomego.',
        );
        setFriendRatingsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [selectedFriend, refreshKey]);

  const relationByUserId = useMemo(() => {
    const map = new Map<
      string,
      { status: 'friend' | 'incoming' | 'outgoing'; friendship: FriendshipRecord }
    >();
    for (const f of bundle.friends) {
      map.set(f.friend.id, { status: 'friend', friendship: f });
    }
    for (const f of bundle.incoming) {
      map.set(f.friend.id, { status: 'incoming', friendship: f });
    }
    for (const f of bundle.outgoing) {
      map.set(f.friend.id, { status: 'outgoing', friendship: f });
    }
    return map;
  }, [bundle]);

  const handleRetry = useCallback(() => {
    setLoading(true);
    setError(null);
    setReloadTick((prev) => prev + 1);
  }, []);

  const handleSendRequest = async (target: PublicProfile) => {
    setActionError(null);
    setBusyId(target.id);
    try {
      const created = await sendFriendRequest(target.id, user);
      setBundle((prev) => ({
        ...prev,
        outgoing: [created, ...prev.outgoing],
      }));
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Nie udało się wysłać zaproszenia.',
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleAccept = async (friendship: FriendshipRecord) => {
    setActionError(null);
    setBusyId(friendship.id);
    try {
      await acceptFriendRequest(friendship.id, user);
      const accepted: FriendshipRecord = { ...friendship, status: 'accepted' };
      setBundle((prev) => {
        const nextIncoming = prev.incoming.filter((f) => f.id !== friendship.id);
        onIncomingCountChange?.(nextIncoming.length);
        return {
          ...prev,
          incoming: nextIncoming,
          friends: [accepted, ...prev.friends],
        };
      });
      const stats = await fetchUsersRatingStats([friendship.friend.id]);
      setStatsByUser((prev) => {
        const next = new Map(prev);
        const s = stats.get(friendship.friend.id);
        if (s) next.set(friendship.friend.id, s);
        return next;
      });
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : 'Nie udało się zaakceptować zaproszenia.',
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmRemoval = async () => {
    if (!pendingRemoval) return;
    const { friendship } = pendingRemoval;
    setActionError(null);
    setBusyId(friendship.id);
    try {
      await removeFriendship(friendship.id, user);
      setBundle((prev) => {
        const nextIncoming = prev.incoming.filter((f) => f.id !== friendship.id);
        onIncomingCountChange?.(nextIncoming.length);
        return {
          friends: prev.friends.filter((f) => f.id !== friendship.id),
          incoming: nextIncoming,
          outgoing: prev.outgoing.filter((f) => f.id !== friendship.id),
        };
      });
      if (selectedFriendId === friendship.friend.id) {
        setCachedFriend(null);
        onSelectFriend?.(null);
      }
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Nie udało się usunąć relacji.',
      );
    } finally {
      setBusyId(null);
      setPendingRemoval(null);
    }
  };

  const openFriendProfile = (profile: PublicProfile) => {
    setCachedFriend(profile);
    setFriendRatings([]);
    setFriendRatingsError(null);
    setFriendRatingsLoading(true);
    onSelectFriend?.(profile.id);
  };

  const closeFriendProfile = () => {
    setCachedFriend(null);
    onSelectFriend?.(null);
  };

  const trimmedQuery = searchQuery.trim();
  const visibleSearchResults = trimmedQuery.length >= 2 ? searchResults : [];

  /* ------------------------------------------------------------------------ */
  /* Widok ostatnich ocen wybranego znajomego                                 */
  /* ------------------------------------------------------------------------ */
  if (selectedFriend) {
    const friendStats = statsByUser.get(selectedFriend.id);
    const { bioText: friendBio, tags: friendTags } = parseProfileBio(
      selectedFriend.bio,
    );

    return (
      <div className="fs">
        <div className="fs-nav-row">
          <button
            type="button"
            className="fs-btn fs-btn--secondary"
            onClick={closeFriendProfile}
          >
            <ArrowLeft size={16} aria-hidden="true" />
            <span>Wróć do listy znajomych</span>
          </button>
        </div>

        <header className="fs-card fs-friend-hero-card">
          <div className="fs-friend-hero">
            <ProfileAvatar profile={selectedFriend} />
            <div className="fs-friend-hero__info">
              <h2 className="fs-friend-hero__name">{selectedFriend.username}</h2>
              {friendBio && <p className="fs-friend-hero__bio">{friendBio}</p>}
              <div className="fs-friend-hero__meta">
                <span>{pluralizeRatings(friendStats?.count ?? friendRatings.length)}</span>
                {friendStats?.avgScore !== null &&
                  friendStats?.avgScore !== undefined && (
                    <span>
                      Średnia:{' '}
                      <strong>
                        {friendStats.avgScore.toLocaleString('pl-PL', {
                          maximumFractionDigits: 1,
                        })}{' '}
                        / 100
                      </strong>
                    </span>
                  )}
              </div>
            </div>
          </div>

          {friendTags.length > 0 && (
            <div className="fs-taste-tags">
              <ul className="fs-taste-tags__list" aria-label="Upodobania smakowe znajomego">
                {friendTags.map((tag) => (
                  <li
                    key={getTagKey(tag)}
                    className={`fs-taste-tag fs-taste-tag--${tag.type}`}
                  >
                    <span className="fs-taste-tag__dot" aria-hidden="true" />
                    <span>{tag.label}</span>
                  </li>
                ))}
              </ul>
              <div className="fs-taste-legend" aria-hidden="true">
                {PROFILE_TAG_CATEGORIES.map((cat) => (
                  <span key={cat.type} className="fs-taste-legend__item">
                    <span
                      className={`fs-taste-legend__dot fs-taste-legend__dot--${cat.type}`}
                    />
                    <span>{cat.label}</span>
                  </span>
                ))}
              </div>
            </div>
          )}
        </header>

        <section className="fs-section" aria-labelledby="fs-fr-heading">
          <h3 id="fs-fr-heading" className="fs-section-title">
            Ostatnie oceny użytkownika {selectedFriend.username}
          </h3>

          {friendRatingsLoading ? (
            <div className="fs-state" role="status" aria-live="polite">
              Ładowanie ocen…
            </div>
          ) : friendRatingsError ? (
            <div className="fs-state fs-state--error" role="alert">
              <p className="fs-state__text">{friendRatingsError}</p>
            </div>
          ) : friendRatings.length === 0 ? (
            <div className="fs-state">
              <p className="fs-state__text">
                {selectedFriend.username} nie dodał(a) jeszcze żadnych ocen.
              </p>
            </div>
          ) : (
            <ul className="fs-ratings-list">
              {friendRatings.map((rating) => {
                const drink = rating.drink;
                const notes = getRatingNotes(rating);
                const vfm = getRatingValueForMoney(rating);
                const pts10 = round(rating.normalized_score / 10, 2);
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

                return (
                  <li key={rating.id} className="fs-card fs-rating-card">
                    <div className="fs-rating-card__top">
                      <div className="fs-rating-card__info">
                        <div className="fs-badges">
                          {drink && (
                            <span
                              className={`fs-cat fs-cat--${drink.category.toLowerCase()}`}
                            >
                              {getCategoryLabel(drink.category)}
                            </span>
                          )}
                          <span className="fs-pill">
                            {rating.mode === 'pro' ? 'Tryb Pro' : 'Tryb Prosty'}
                          </span>
                          <span className="fs-pill">{formatRatingDate(rating)}</span>
                          {glassware && <span className="fs-pill">{glassware}</span>}
                          {servingStyle && (
                            <span className="fs-pill">{servingStyle}</span>
                          )}
                          {wouldBuyAgain && BUY_AGAIN_LABELS[wouldBuyAgain] && (
                            <span className="fs-pill">
                              {BUY_AGAIN_LABELS[wouldBuyAgain]}
                            </span>
                          )}
                        </div>

                        {drink && onSelectDrink ? (
                          <button
                            type="button"
                            className="fs-drink-link"
                            onClick={() => onSelectDrink(drink)}
                          >
                            <span className="fs-drink-link__name">
                              {formatDrinkTitle(drink)}
                            </span>
                          </button>
                        ) : (
                          <p className="fs-drink-static">
                            {drink
                              ? `${drink.brand ? `${drink.brand} ` : ''}${drink.name}`
                              : 'Usunięty trunek'}
                          </p>
                        )}
                      </div>

                      <div className="fs-rating-card__score">
                        <span className="fs-rating-card__num">
                          {rating.normalized_score.toLocaleString('pl-PL', {
                            maximumFractionDigits: 1,
                          })}
                        </span>
                        <span className="fs-rating-card__sub">
                          / 100 (
                          {pts10.toLocaleString('pl-PL', {
                            maximumFractionDigits: 2,
                          })}
                          /10)
                        </span>
                      </div>
                    </div>

                    {vfm !== null && (
                      <p className="fs-rating-card__meta">
                        Jakość / cena:{' '}
                        <strong>
                          {vfm.toLocaleString('pl-PL', { maximumFractionDigits: 2 })}
                        </strong>
                      </p>
                    )}

                    {notes.length > 0 && (
                      <ul className="fs-notes" aria-label="Nuty smakowe">
                        {notes.map((note) => (
                          <li key={note} className="fs-notes__tag">
                            {note}
                          </li>
                        ))}
                      </ul>
                    )}

                    {rating.comment && (
                      <p className="fs-rating-card__comment">{rating.comment}</p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    );
  }

  /* ------------------------------------------------------------------------ */
  /* Główny widok sekcji Znajomi                                              */
  /* ------------------------------------------------------------------------ */
  return (
    <div className="fs">
      {/* --- Wyszukiwarka użytkowników --------------------------------------- */}
      <section className="fs-card" aria-labelledby="fs-search-heading">
        <div>
          <h2 id="fs-search-heading" className="fs-section-title">
            Znajdź znajomych
          </h2>
          <p className="fs-section-sub">
            Wpisz minimum 2 znaki nicku użytkownika, aby wysłać zaproszenie.
          </p>
        </div>

        <div className="fs-search">
          <label htmlFor={searchId} className="fs-sr-only">
            Wyszukaj użytkownika po nicku
          </label>
          <Search size={18} className="fs-search__icon" aria-hidden="true" />
          <input
            id={searchId}
            type="search"
            className="fs-search__input"
            placeholder="Szukaj po nicku (min. 2 znaki)…"
            value={searchQuery}
            onChange={(e: ChangeEvent<HTMLInputElement>) =>
              setSearchQuery(e.target.value)
            }
          />
          {searchQuery && (
            <button
              type="button"
              className="fs-search__clear"
              onClick={() => {
                setSearchQuery('');
                setSearchResults([]);
                setSearchError(null);
              }}
              aria-label="Wyczyść wyszukiwanie"
            >
              <X size={16} aria-hidden="true" />
            </button>
          )}
        </div>

        {searchError && (
          <p className="fs-error" role="alert">
            {searchError}
          </p>
        )}

        {trimmedQuery.length >= 2 && (
          <div className="fs-search-results">
            {searching ? (
              <p className="fs-muted" role="status">
                Wyszukiwanie…
              </p>
            ) : visibleSearchResults.length === 0 ? (
              <p className="fs-muted">
                Nie znaleziono użytkowników pasujących do „{trimmedQuery}”.
              </p>
            ) : (
              <ul className="fs-list">
                {visibleSearchResults.map((profile) => {
                  const rel = relationByUserId.get(profile.id);
                  const isBusy =
                    busyId === profile.id || busyId === rel?.friendship.id;
                  const { bioText } = parseProfileBio(profile.bio);

                  return (
                    <li key={profile.id} className="fs-user-row">
                      <div className="fs-user-row__main">
                        <ProfileAvatar profile={profile} />
                        <div className="fs-user-row__text">
                          <span className="fs-user-row__name">
                            {profile.username}
                          </span>
                          {bioText && (
                            <span className="fs-user-row__bio">{bioText}</span>
                          )}
                        </div>
                      </div>

                      <div className="fs-user-row__actions">
                        {rel?.status === 'friend' ? (
                          <span className="fs-status-pill fs-status-pill--friend">
                            <UserCheck size={14} aria-hidden="true" />
                            <span>Już znajomy</span>
                          </span>
                        ) : rel?.status === 'outgoing' ? (
                          <span className="fs-status-pill fs-status-pill--pending">
                            <Clock size={14} aria-hidden="true" />
                            <span>Zaproszenie wysłane</span>
                          </span>
                        ) : rel?.status === 'incoming' ? (
                          <button
                            type="button"
                            className="fs-btn fs-btn--primary"
                            disabled={isBusy}
                            onClick={() => void handleAccept(rel.friendship)}
                          >
                            <Check size={14} aria-hidden="true" />
                            <span>Akceptuj</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="fs-btn fs-btn--primary"
                            disabled={isBusy}
                            onClick={() => void handleSendRequest(profile)}
                          >
                            <UserPlus size={14} aria-hidden="true" />
                            <span>
                              {isBusy ? 'Wysyłanie…' : 'Dodaj do znajomych'}
                            </span>
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </section>

      {actionError && (
        <p className="fs-error" role="alert">
          {actionError}
        </p>
      )}

      {loading ? (
        <div className="fs-state" role="status" aria-live="polite">
          Ładowanie znajomych…
        </div>
      ) : error ? (
        <div className="fs-state fs-state--error" role="alert">
          <p className="fs-state__text">{error}</p>
          <button
            type="button"
            className="fs-btn fs-btn--secondary"
            onClick={handleRetry}
          >
            Spróbuj ponownie
          </button>
        </div>
      ) : (
        <>
          {/* --- Otrzymane zaproszenia --------------------------------------- */}
          {bundle.incoming.length > 0 && (
            <section className="fs-section" aria-labelledby="fs-incoming-heading">
              <div className="fs-section-head">
                <h2 id="fs-incoming-heading" className="fs-section-title">
                  Otrzymane zaproszenia
                </h2>
                <span className="fs-count-badge">{bundle.incoming.length}</span>
              </div>

              <ul className="fs-list">
                {bundle.incoming.map((item) => {
                  const isBusy = busyId === item.id;
                  const { bioText } = parseProfileBio(item.friend.bio);
                  return (
                    <li key={item.id} className="fs-card fs-request-card">
                      <div className="fs-user-row__main">
                        <ProfileAvatar profile={item.friend} />
                        <div className="fs-user-row__text">
                          <span className="fs-user-row__name">
                            {item.friend.username}
                          </span>
                          {bioText && (
                            <span className="fs-user-row__bio">{bioText}</span>
                          )}
                        </div>
                      </div>

                      <div className="fs-user-row__actions">
                        <button
                          type="button"
                          className="fs-btn fs-btn--primary"
                          disabled={isBusy}
                          onClick={() => void handleAccept(item)}
                        >
                          <Check size={14} aria-hidden="true" />
                          <span>Akceptuj</span>
                        </button>
                        <button
                          type="button"
                          className="fs-btn fs-btn--danger"
                          disabled={isBusy}
                          onClick={() =>
                            setPendingRemoval({ friendship: item, mode: 'reject' })
                          }
                        >
                          <X size={14} aria-hidden="true" />
                          <span>Odrzuć</span>
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {/* --- Lista znajomych --------------------------------------------- */}
          <section className="fs-section" aria-labelledby="fs-friends-heading">
            <div className="fs-section-head">
              <h2 id="fs-friends-heading" className="fs-section-title">
                Moi znajomi
              </h2>
              <span className="fs-pill">{bundle.friends.length}</span>
            </div>

            {bundle.friends.length === 0 ? (
              <div className="fs-state">
                <Users size={28} className="fs-state__icon" aria-hidden="true" />
                <p className="fs-state__text">
                  Nie masz jeszcze żadnych znajomych. Skorzystaj z wyszukiwarki
                  powyżej, aby znaleźć znajomych po nicku.
                </p>
              </div>
            ) : (
              <ul className="fs-friends-grid">
                {bundle.friends.map((item) => {
                  const stats = statsByUser.get(item.friend.id);
                  const isBusy = busyId === item.id;
                  const { bioText, tags: friendTags } = parseProfileBio(
                    item.friend.bio,
                  );

                  return (
                    <li key={item.id} className="fs-friend-item">
                      <article className="fs-friend-card">
                        <button
                          type="button"
                          className="fs-friend-card__main"
                          onClick={() => openFriendProfile(item.friend)}
                        >
                          <div className="fs-friend-card__top">
                            <ProfileAvatar profile={item.friend} />
                            <div className="fs-user-row__text">
                              <h3 className="fs-friend-card__name">
                                {item.friend.username}
                              </h3>
                              {bioText ? (
                                <p className="fs-friend-card__bio">{bioText}</p>
                              ) : (
                                <p className="fs-friend-card__bio fs-friend-card__bio--empty">
                                  Brak opisu
                                </p>
                              )}
                            </div>
                          </div>

                          {friendTags.length > 0 && (
                            <div className="fs-taste-tags__list">
                              {friendTags.slice(0, 5).map((tag) => (
                                <span
                                  key={getTagKey(tag)}
                                  className={`fs-taste-tag fs-taste-tag--compact fs-taste-tag--${tag.type}`}
                                >
                                  <span
                                    className="fs-taste-tag__dot"
                                    aria-hidden="true"
                                  />
                                  <span>{tag.label}</span>
                                </span>
                              ))}
                              {friendTags.length > 5 && (
                                <span className="fs-pill">
                                  +{friendTags.length - 5}
                                </span>
                              )}
                            </div>
                          )}

                          <div className="fs-friend-card__stats">
                            <div className="fs-stat">
                              <span className="fs-stat__label">Oceny</span>
                              <span className="fs-stat__value">
                                {stats?.count ?? 0}
                              </span>
                            </div>
                            <div className="fs-stat">
                              <span className="fs-stat__label">Średnia</span>
                              <span className="fs-stat__value">
                                {stats?.avgScore !== null &&
                                stats?.avgScore !== undefined
                                  ? `${stats.avgScore.toLocaleString('pl-PL', {
                                      maximumFractionDigits: 1,
                                    })} / 100`
                                  : '–'}
                              </span>
                            </div>
                          </div>

                          <span className="fs-friend-card__cta">
                            Zobacz ostatnie oceny →
                          </span>
                        </button>

                        <div className="fs-friend-card__footer">
                          <button
                            type="button"
                            className="fs-btn fs-btn--danger fs-btn--compact"
                            disabled={isBusy}
                            onClick={() =>
                              setPendingRemoval({
                                friendship: item,
                                mode: 'remove',
                              })
                            }
                          >
                            <Trash2 size={13} aria-hidden="true" />
                            <span>Usuń</span>
                          </button>
                        </div>
                      </article>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* --- Wysłane zaproszenia ----------------------------------------- */}
          {bundle.outgoing.length > 0 && (
            <section className="fs-section" aria-labelledby="fs-outgoing-heading">
              <div className="fs-section-head">
                <h2 id="fs-outgoing-heading" className="fs-section-title">
                  Wysłane zaproszenia
                </h2>
                <span className="fs-pill">{bundle.outgoing.length}</span>
              </div>

              <ul className="fs-list">
                {bundle.outgoing.map((item) => {
                  const isBusy = busyId === item.id;
                  return (
                    <li key={item.id} className="fs-card fs-request-card">
                      <div className="fs-user-row__main">
                        <ProfileAvatar profile={item.friend} />
                        <div className="fs-user-row__text">
                          <span className="fs-user-row__name">
                            {item.friend.username}
                          </span>
                          <span className="fs-user-row__bio">
                            Oczekuje na akceptację
                          </span>
                        </div>
                      </div>

                      <div className="fs-user-row__actions">
                        <button
                          type="button"
                          className="fs-btn fs-btn--secondary"
                          disabled={isBusy}
                          onClick={() =>
                            setPendingRemoval({ friendship: item, mode: 'cancel' })
                          }
                        >
                          <X size={14} aria-hidden="true" />
                          <span>Anuluj</span>
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </>
      )}

      <ConfirmModal
        open={pendingRemoval !== null}
        title={
          pendingRemoval?.mode === 'reject'
            ? 'Odrzuć zaproszenie'
            : pendingRemoval?.mode === 'cancel'
              ? 'Anuluj zaproszenie'
              : 'Usuń ze znajomych'
        }
        message={
          pendingRemoval
            ? pendingRemoval.mode === 'reject'
              ? `Czy na pewno chcesz odrzucić zaproszenie od użytkownika ${pendingRemoval.friendship.friend.username}?`
              : pendingRemoval.mode === 'cancel'
                ? `Czy na pewno chcesz anulować zaproszenie wysłane do ${pendingRemoval.friendship.friend.username}?`
                : `Czy na pewno chcesz usunąć użytkownika ${pendingRemoval.friendship.friend.username} ze swojej listy znajomych?`
            : ''
        }
        confirmLabel={
          pendingRemoval?.mode === 'reject'
            ? 'Odrzuć'
            : pendingRemoval?.mode === 'cancel'
              ? 'Anuluj zaproszenie'
              : 'Usuń znajomego'
        }
        loading={busyId !== null}
        onConfirm={() => void handleConfirmRemoval()}
        onCancel={() => setPendingRemoval(null)}
      />
    </div>
  );
};

export default FriendsSection;
