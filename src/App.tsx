import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Info,
  LogOut,
  Pencil,
  Play,
  Plus,
  User as UserIcon,
  Wine,
  X,
} from 'lucide-react';
import ActiveSessionView, {
  type MinimizedSessionInfo,
} from './components/ActiveSessionView';
import AddDrinkModal from './components/AddDrinkModal';
import AppNav, { type AppTab } from './components/AppNav';
import AuthScreen from './components/AuthScreen';
import BarView from './components/BarView';
import DrinksList from './components/DrinksList';
import GroupsView, { type OpenAddDrinkOptions } from './components/GroupsView';
import Leaderboard from './components/Leaderboard';
import MergeDrinksModal from './components/MergeDrinksModal';
import MyRatingsView from './components/MyRatingsView';
import ProfileView from './components/ProfileView';
import RatingForm, {
  type RatingFormInitialData,
  type RatingFormValue,
} from './components/RatingForm';
import {
  addToBar,
  fetchMyBar,
  removeFromBar,
  updateBarStatus,
  type BarItemRecord,
  type BarStatus,
} from './lib/bar';
import {
  createRating,
  deleteDrink,
  fetchDrinks,
  fetchUserRatingForDrink,
  formatDrinkTitle,
  getCategoryLabel,
  toScoringDrink,
  updateDrinkPrice,
  updateRating,
  type DrinkCategory,
  type DrinkRecord,
  type ExistingUserRating,
} from './lib/drinks';
import {
  normalizeInviteCode,
  type GroupDefaultMode,
  type SessionRatingRecord,
  type TastingSessionRecord,
} from './lib/groups';
import { fetchOrCreateProfile } from './lib/profile';
import type { RatingRecord } from './lib/ratings';
import { supabase } from './lib/supabase';
import {
  parseRouteFromLocation,
  pushRoute,
  replaceRoute,
  routesEqual,
  type AppRouteState,
  type GroupsSubTab,
} from './utils/router';
import { resolveWhiskyAge } from './utils/whisky';
import './styles/App.css';

interface RatingSessionContext {
  sessionId: string;
  groupName: string;
  sessionTitle: string | null;
  forcedMode?: GroupDefaultMode;
}

interface EditingRatingState {
  id: string;
  initialData: RatingFormInitialData;
}

interface ToastNotice {
  id: number;
  text: string;
}

const MINIMIZED_SESSION_STORAGE_KEY = 'mycohol.minimizedSession';

const formatDrinkLabel = (drink: DrinkRecord): string =>
  formatDrinkTitle(drink);

const parseBannerPrice = (raw: string): number | null | 'invalid' => {
  const trimmed = raw.trim().replace(',', '.');
  if (trimmed === '') return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) return 'invalid';
  return Math.round(parsed * 100) / 100;
};

const BACK_LABELS: Record<AppTab, string> = {
  base: 'Wróć do bazy trunków',
  ratings: 'Wróć do moich ocen',
  ranking: 'Wróć do rankingu',
  groups: 'Wróć do sesji w grupie',
  profile: 'Wróć do profilu',
  bar: 'Wróć do barku',
};

const readJoinCodeFromUrl = (): string | null => {
  const params = new URLSearchParams(window.location.search);
  const raw = params.get('join');
  if (!raw) return null;
  const normalized = normalizeInviteCode(raw);
  return normalized || null;
};

const readMinimizedSession = (): MinimizedSessionInfo | null => {
  try {
    const raw = window.sessionStorage.getItem(MINIMIZED_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<MinimizedSessionInfo>;
    if (
      typeof parsed.sessionId === 'string' &&
      typeof parsed.groupId === 'string' &&
      typeof parsed.title === 'string' &&
      typeof parsed.groupName === 'string'
    ) {
      return parsed as MinimizedSessionInfo;
    }
    return null;
  } catch {
    return null;
  }
};

function App() {
  const [initialJoinCode, setInitialJoinCode] = useState<string | null>(() =>
    readJoinCodeFromUrl(),
  );
  const [session, setSession] = useState<Session | null>(null);
  const [username, setUsername] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [signingOut, setSigningOut] = useState(false);

  const [route, setRoute] = useState<AppRouteState>(() =>
    parseRouteFromLocation(),
  );
  const [minimizedSession, setMinimizedSession] =
    useState<MinimizedSessionInfo | null>(() => readMinimizedSession());
  const [ratingsRefreshKey, setRatingsRefreshKey] = useState(0);

  const [drinks, setDrinks] = useState<DrinkRecord[]>([]);
  const [drinksLoading, setDrinksLoading] = useState(true);
  const [drinksError, setDrinksError] = useState<string | null>(null);
  const [drinksReloadKey, setDrinksReloadKey] = useState(0);

  const [barItems, setBarItems] = useState<BarItemRecord[]>([]);
  const [barLoading, setBarLoading] = useState(true);
  const [barError, setBarError] = useState<string | null>(null);
  const [barPendingIds, setBarPendingIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );

  const [selectedDrinkCache, setSelectedDrinkCache] =
    useState<DrinkRecord | null>(null);
  const [ratingSessionContext, setRatingSessionContext] =
    useState<RatingSessionContext | null>(null);
  const [editingRating, setEditingRating] =
    useState<EditingRatingState | null>(null);
  const [existingSoloLookup, setExistingSoloLookup] = useState<{
    drinkId: string;
    rating: ExistingUserRating | null;
  } | null>(null);

  const [addModalOpen, setAddModalOpen] = useState(false);
  const [addDrinkDefaultCategory, setAddDrinkDefaultCategory] = useState<
    DrinkCategory | undefined
  >(undefined);
  const onDrinkCreatedCallbackRef = useRef<((drink: DrinkRecord) => void) | null>(
    null,
  );
  const [editingDrink, setEditingDrink] = useState<DrinkRecord | null>(null);
  const [mergeTarget, setMergeTarget] = useState<{
    drinkA: DrinkRecord;
    drinkB: DrinkRecord | null;
  } | null>(null);
  const [bannerEditingPrice, setBannerEditingPrice] = useState(false);
  const [bannerPriceDraft, setBannerPriceDraft] = useState('');
  const [bannerSavingPrice, setBannerSavingPrice] = useState(false);
  const [bannerPriceError, setBannerPriceError] = useState<string | null>(null);
  const [deletingDrinkId, setDeletingDrinkId] = useState<string | null>(null);
  const [drinkActionError, setDrinkActionError] = useState<string | null>(null);
  const [savingRating, setSavingRating] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [notice, setNotice] = useState<ToastNotice | null>(null);

  const userId = session?.user.id ?? null;

  const showNotice = useCallback((text: string) => {
    setNotice({ id: Date.now() + Math.random(), text });
  }, []);

  // Automatyczne ukrywanie zielonego toastu po 3,5 s
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => {
      setNotice(null);
    }, 3500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  // Synchronizacja zminimalizowanej sesji z sessionStorage
  useEffect(() => {
    try {
      if (minimizedSession) {
        window.sessionStorage.setItem(
          MINIMIZED_SESSION_STORAGE_KEY,
          JSON.stringify(minimizedSession),
        );
      } else {
        window.sessionStorage.removeItem(MINIMIZED_SESSION_STORAGE_KEY);
      }
    } catch {
      /* ignoruj błędy storage w trybie prywatnym */
    }
  }, [minimizedSession]);

  // Routing / historia przeglądarki (F5 + przycisk Wstecz)
  const navigate = useCallback((next: AppRouteState) => {
    setRoute((prev) => {
      if (routesEqual(prev, next)) return prev;
      pushRoute(next);
      return next;
    });
  }, []);

  useEffect(() => {
    replaceRoute(parseRouteFromLocation());

    const handlePopState = () => {
      setRoute(parseRouteFromLocation());
      setEditingRating(null);
      setRatingSessionContext(null);
      setSaveError(null);
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Supabase Realtime + automatyczny refetch przy powrocie do karty / fokusie okna
  const lastFocusRefreshRef = useRef(0);
  useEffect(() => {
    if (!userId) return;

    let ratingsTimer: number | undefined;
    let drinksTimer: number | undefined;

    const triggerRatingsRefresh = () => {
      window.clearTimeout(ratingsTimer);
      ratingsTimer = window.setTimeout(() => {
        setRatingsRefreshKey((prev) => prev + 1);
      }, 250);
    };

    const triggerDrinksRefresh = () => {
      window.clearTimeout(drinksTimer);
      drinksTimer = window.setTimeout(() => {
        setDrinksReloadKey((prev) => prev + 1);
      }, 250);
    };

    const channel = supabase
      .channel('mycohol-live-updates')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'ratings' },
        triggerRatingsRefresh,
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tasting_sessions' },
        triggerRatingsRefresh,
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'session_drinks' },
        triggerRatingsRefresh,
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'groups' },
        triggerRatingsRefresh,
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'drinks' },
        triggerDrinksRefresh,
      )
      .subscribe();

    const triggerForegroundRefresh = () => {
      if (document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (now - lastFocusRefreshRef.current < 1500) return;
      lastFocusRefreshRef.current = now;
      setRatingsRefreshKey((prev) => prev + 1);
    };

    window.addEventListener('focus', triggerForegroundRefresh);
    document.addEventListener('visibilitychange', triggerForegroundRefresh);

    return () => {
      window.clearTimeout(ratingsTimer);
      window.clearTimeout(drinksTimer);
      window.removeEventListener('focus', triggerForegroundRefresh);
      document.removeEventListener('visibilitychange', triggerForegroundRefresh);
      void supabase.removeChannel(channel);
    };
  }, [userId]);

  useEffect(() => {
    let active = true;

    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setSession(data.session);
      setAuthLoading(false);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setAuthLoading(false);
      if (!nextSession) {
        setUsername(null);
        setDrinks([]);
        setDrinksLoading(true);
        setDrinksError(null);
        setBarItems([]);
        setBarLoading(true);
        setBarError(null);
        setSelectedDrinkCache(null);
        setRatingSessionContext(null);
        setEditingRating(null);
        setExistingSoloLookup(null);
        setMinimizedSession(null);
        setAddModalOpen(false);
        setEditingDrink(null);
        setDeletingDrinkId(null);
        setDrinkActionError(null);
        setNotice(null);
        setSaveError(null);
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!session?.user) return;
    let active = true;

    fetchOrCreateProfile(session.user)
      .then((profile) => {
        if (!active) return;
        setUsername(profile.username);
      })
      .catch(() => {
        /* fallback na nazwę z prefiksu konta */
      });

    return () => {
      active = false;
    };
  }, [session?.user]);

  useEffect(() => {
    if (!userId) return;
    let active = true;

    fetchDrinks()
      .then((items) => {
        if (!active) return;
        setDrinks(items);
        setDrinksError(null);
        setDrinksLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setDrinksError(
          err instanceof Error
            ? err.message
            : 'Nie udało się pobrać listy trunków.',
        );
        setDrinksLoading(false);
      });

    return () => {
      active = false;
    };
  }, [userId, drinksReloadKey]);

  useEffect(() => {
    if (!userId) return;
    let active = true;

    fetchMyBar()
      .then((items) => {
        if (!active) return;
        setBarItems(items);
        setBarError(null);
        setBarLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setBarError(
          err instanceof Error
            ? err.message
            : 'Nie udało się pobrać zawartości barku.',
        );
        setBarLoading(false);
      });

    return () => {
      active = false;
    };
  }, [userId]);

  const selectedDrink = useMemo<DrinkRecord | null>(() => {
    if (!route.drinkId) return null;
    const fromList = drinks.find((d) => d.id === route.drinkId);
    if (fromList) return fromList;
    if (selectedDrinkCache?.id === route.drinkId) return selectedDrinkCache;
    return null;
  }, [route.drinkId, drinks, selectedDrinkCache]);

  const existingSoloRating =
    !editingRating &&
    selectedDrink &&
    existingSoloLookup?.drinkId === selectedDrink.id
      ? existingSoloLookup.rating
      : null;
  const existingSoloLoading =
    !editingRating &&
    Boolean(selectedDrink) &&
    existingSoloLookup?.drinkId !== selectedDrink?.id;

  // Sprawdzenie czy użytkownik już ocenił wybrany trunek (Max 1 ocena per trunek)
  useEffect(() => {
    if (!userId || !selectedDrink || editingRating) return;

    let active = true;
    const targetDrinkId = selectedDrink.id;

    fetchUserRatingForDrink(targetDrinkId, userId)
      .then((found) => {
        if (!active) return;
        setExistingSoloLookup({ drinkId: targetDrinkId, rating: found });
      })
      .catch(() => {
        if (!active) return;
        setExistingSoloLookup({ drinkId: targetDrinkId, rating: null });
      });

    return () => {
      active = false;
    };
  }, [userId, selectedDrink, editingRating, ratingsRefreshKey]);

  const barStatusByDrink = useMemo(() => {
    const map = new Map<string, BarStatus>();
    for (const item of barItems) {
      map.set(item.drink_id, item.status);
    }
    return map;
  }, [barItems]);

  const setBarPending = useCallback((drinkId: string, pending: boolean) => {
    setBarPendingIds((prev) => {
      const next = new Set(prev);
      if (pending) next.add(drinkId);
      else next.delete(drinkId);
      return next;
    });
  }, []);

  const handleToggleBar = useCallback(
    async (drink: DrinkRecord) => {
      if (!session) return;
      const inBar = barStatusByDrink.has(drink.id);
      setBarPending(drink.id, true);
      setBarError(null);
      try {
        if (inBar) {
          await removeFromBar(drink.id, session.user);
          setBarItems((prev) => prev.filter((item) => item.drink_id !== drink.id));
        } else {
          const added = await addToBar(drink.id, 'in_bar', session.user);
          setBarItems((prev) => [
            added,
            ...prev.filter((item) => item.drink_id !== drink.id),
          ]);
        }
      } catch (err) {
        setBarError(
          err instanceof Error
            ? err.message
            : 'Nie udało się zaktualizować zawartości barku.',
        );
      } finally {
        setBarPending(drink.id, false);
      }
    },
    [session, barStatusByDrink, setBarPending],
  );

  const handleUpdateBarStatus = useCallback(
    async (drinkId: string, status: BarStatus) => {
      if (!session) return;
      setBarPending(drinkId, true);
      setBarError(null);
      try {
        const updated = await updateBarStatus(drinkId, status, session.user);
        setBarItems((prev) =>
          prev.map((item) => (item.drink_id === drinkId ? updated : item)),
        );
      } catch (err) {
        setBarError(
          err instanceof Error
            ? err.message
            : 'Nie udało się zmienić statusu w barku.',
        );
      } finally {
        setBarPending(drinkId, false);
      }
    },
    [session, setBarPending],
  );

  const handleRemoveFromBar = useCallback(
    async (drinkId: string) => {
      if (!session) return;
      setBarPending(drinkId, true);
      setBarError(null);
      try {
        await removeFromBar(drinkId, session.user);
        setBarItems((prev) => prev.filter((item) => item.drink_id !== drinkId));
      } catch (err) {
        setBarError(
          err instanceof Error
            ? err.message
            : 'Nie udało się usunąć trunku z barku.',
        );
      } finally {
        setBarPending(drinkId, false);
      }
    },
    [session, setBarPending],
  );

  const handleRetryDrinks = useCallback(() => {
    setDrinksLoading(true);
    setDrinksError(null);
    setDrinksReloadKey((prev) => prev + 1);
  }, []);

  const handleClearInitialJoinCode = useCallback(() => {
    setInitialJoinCode(null);
    const url = new URL(window.location.href);
    if (url.searchParams.has('join')) {
      url.searchParams.delete('join');
      window.history.replaceState(window.history.state, '', url.toString());
    }
  }, []);

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await supabase.auth.signOut();
    } finally {
      setSigningOut(false);
    }
  };

  const handleSelectTab = (tab: AppTab) => {
    setSelectedDrinkCache(null);
    setRatingSessionContext(null);
    setEditingRating(null);
    setSaveError(null);
    navigate({
      tab,
      groupsSubTab: tab === 'groups' ? route.groupsSubTab : 'groups',
      groupId: null,
      sessionId: null,
      friendId: null,
      drinkId: null,
    });
  };

  const handleChangeGroupsSubTab = (nextSubTab: GroupsSubTab) => {
    navigate({
      tab: 'groups',
      groupsSubTab: nextSubTab,
      groupId: null,
      sessionId: null,
      friendId: null,
      drinkId: null,
    });
  };

  const handleSelectGroup = (groupId: string | null) => {
    navigate({
      tab: 'groups',
      groupsSubTab: 'groups',
      groupId,
      sessionId: null,
      friendId: null,
      drinkId: null,
    });
  };

  const handleSelectFriend = (friendId: string | null) => {
    navigate({
      tab: 'groups',
      groupsSubTab: 'friends',
      groupId: null,
      sessionId: null,
      friendId,
      drinkId: null,
    });
  };

  const handleOpenSession = (
    tastingSession: TastingSessionRecord,
    groupName: string,
  ) => {
    setSelectedDrinkCache(null);
    setRatingSessionContext(null);
    setEditingRating(null);
    setSaveError(null);
    setMinimizedSession({
      sessionId: tastingSession.id,
      groupId: tastingSession.group_id,
      title:
        tastingSession.title ||
        (tastingSession.drink
          ? formatDrinkLabel(tastingSession.drink)
          : 'Sesja degustacyjna'),
      groupName,
    });
    navigate({
      tab: 'groups',
      groupsSubTab: 'groups',
      groupId: tastingSession.group_id,
      sessionId: tastingSession.id,
      friendId: null,
      drinkId: null,
    });
  };

  const handleMinimizeSession = (info: MinimizedSessionInfo) => {
    setMinimizedSession(info);
    navigate({
      tab: 'groups',
      groupsSubTab: 'groups',
      groupId: info.groupId,
      sessionId: null,
      friendId: null,
      drinkId: null,
    });
  };

  const handleRestoreMinimizedSession = () => {
    if (!minimizedSession) return;
    setSelectedDrinkCache(null);
    setRatingSessionContext(null);
    setEditingRating(null);
    setSaveError(null);
    navigate({
      tab: 'groups',
      groupsSubTab: 'groups',
      groupId: minimizedSession.groupId,
      sessionId: minimizedSession.sessionId,
      friendId: null,
      drinkId: null,
    });
  };

  const handleSelectDrink = (drink: DrinkRecord) => {
    setSelectedDrinkCache(drink);
    setRatingSessionContext(null);
    setEditingRating(null);
    setSaveError(null);
    setNotice(null);
    navigate({
      ...route,
      drinkId: drink.id,
    });
  };

  const handleRateSession = (
    tastingSession: TastingSessionRecord,
    groupName: string,
  ) => {
    handleOpenSession(tastingSession, groupName);
  };

  const handleEditProfileRating = (rating: RatingRecord) => {
    if (!rating.drink) return;
    setSelectedDrinkCache(rating.drink);
    setRatingSessionContext(null);
    setEditingRating({
      id: rating.id,
      initialData: {
        mode: rating.mode,
        normalizedScore: rating.normalized_score,
        details: rating.details,
        comment: rating.comment,
        tastingDate: rating.tasting_date ?? null,
        createdAt: rating.created_at,
      },
    });
    setSaveError(null);
    setNotice(null);
    navigate({
      ...route,
      drinkId: rating.drink.id,
    });
  };

  const handleEditSessionRating = (
    rating: SessionRatingRecord,
    tastingSession: TastingSessionRecord,
    groupName: string,
    forcedMode?: GroupDefaultMode,
  ) => {
    const targetDrink =
      tastingSession.drinks.find((d) => d.drink_id === rating.drink_id)?.drink ??
      tastingSession.drink;
    if (!targetDrink) return;
    setSelectedDrinkCache(targetDrink);
    setRatingSessionContext({
      sessionId: tastingSession.id,
      groupName,
      sessionTitle: tastingSession.title,
      forcedMode: forcedMode ?? null,
    });
    setEditingRating({
      id: rating.id,
      initialData: {
        mode: rating.mode,
        normalizedScore: rating.normalized_score,
        details: rating.details,
        comment: rating.comment,
        tastingDate: rating.tasting_date ?? null,
        createdAt: rating.created_at,
      },
    });
    setSaveError(null);
    setNotice(null);
    navigate({
      ...route,
      drinkId: targetDrink.id,
    });
  };

  const handleBackFromRating = () => {
    setSelectedDrinkCache(null);
    setRatingSessionContext(null);
    setEditingRating(null);
    setSaveError(null);
    navigate({
      ...route,
      drinkId: null,
    });
  };

  const handleOpenAddDrink = (options?: OpenAddDrinkOptions) => {
    setEditingDrink(null);
    setDrinkActionError(null);
    setAddDrinkDefaultCategory(options?.defaultCategory);
    onDrinkCreatedCallbackRef.current = options?.onCreated ?? null;
    setAddModalOpen(true);
  };

  const handleOpenEditDrink = (drink: DrinkRecord) => {
    setEditingDrink(drink);
    setDrinkActionError(null);
    setAddDrinkDefaultCategory(undefined);
    onDrinkCreatedCallbackRef.current = null;
    setAddModalOpen(true);
  };

  const handleCloseDrinkModal = () => {
    setAddModalOpen(false);
    setEditingDrink(null);
    setAddDrinkDefaultCategory(undefined);
    onDrinkCreatedCallbackRef.current = null;
  };

  const handleDrinkCreated = (created: DrinkRecord) => {
    setDrinks((prev) => [created, ...prev]);
    const callback = onDrinkCreatedCallbackRef.current;
    onDrinkCreatedCallbackRef.current = null;
    setAddDrinkDefaultCategory(undefined);
    setAddModalOpen(false);
    setEditingDrink(null);
    callback?.(created);
    showNotice(`Dodano trunek „${formatDrinkLabel(created)}” do katalogu.`);
  };

  const handleDrinkUpdated = (updated: DrinkRecord) => {
    setDrinks((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
    setBarItems((prev) =>
      prev.map((item) =>
        item.drink_id === updated.id ? { ...item, drink: updated } : item,
      ),
    );
    setSelectedDrinkCache((prev) => (prev?.id === updated.id ? updated : prev));
    setRatingsRefreshKey((prev) => prev + 1);
    setAddModalOpen(false);
    setEditingDrink(null);
    showNotice(`Zaktualizowano trunek „${formatDrinkLabel(updated)}”.`);
  };

  const handleQuickUpdateDrinkPrice = useCallback(
    async (drinkId: string, price: number | null) => {
      const updated = await updateDrinkPrice(drinkId, price);
      setDrinks((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
      setBarItems((prev) =>
        prev.map((item) =>
          item.drink_id === updated.id ? { ...item, drink: updated } : item,
        ),
      );
      setSelectedDrinkCache((prev) => (prev?.id === updated.id ? updated : prev));
      setRatingsRefreshKey((prev) => prev + 1);
      showNotice(
        updated.price !== null
          ? `Zapisano cenę ${updated.price.toLocaleString('pl-PL', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })} zł dla „${formatDrinkLabel(updated)}”.`
          : `Usunięto cenę dla „${formatDrinkLabel(updated)}”.`,
      );
    },
    [showNotice],
  );

  const handleOpenBannerPriceEdit = () => {
    if (!selectedDrink) return;
    setBannerPriceError(null);
    setBannerPriceDraft(
      selectedDrink.price !== null ? String(selectedDrink.price) : '',
    );
    setBannerEditingPrice(true);
  };

  const handleSaveBannerPrice = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedDrink || bannerSavingPrice) return;
    setBannerPriceError(null);
    const parsed = parseBannerPrice(bannerPriceDraft);
    if (parsed === 'invalid') {
      setBannerPriceError('Podaj poprawną cenę (≥ 0).');
      return;
    }
    setBannerSavingPrice(true);
    try {
      await handleQuickUpdateDrinkPrice(selectedDrink.id, parsed);
      setBannerEditingPrice(false);
      setBannerPriceDraft('');
    } catch (err) {
      setBannerPriceError(
        err instanceof Error ? err.message : 'Nie udało się zapisać ceny.',
      );
    } finally {
      setBannerSavingPrice(false);
    }
  };

  const handleDrinksMerged = (mergedDrink: DrinkRecord, deletedId: string) => {
    setDrinks((prev) =>
      prev
        .filter((d) => d.id !== deletedId)
        .map((d) => (d.id === mergedDrink.id ? mergedDrink : d)),
    );
    setBarItems((prev) =>
      prev
        .filter((item) => item.drink_id !== deletedId)
        .map((item) =>
          item.drink_id === mergedDrink.id ? { ...item, drink: mergedDrink } : item,
        ),
    );
    setSelectedDrinkCache((prev) =>
      prev?.id === mergedDrink.id
        ? mergedDrink
        : prev?.id === deletedId
          ? mergedDrink
          : prev,
    );
    setMergeTarget(null);
    setAddModalOpen(false);
    setEditingDrink(null);
    setRatingsRefreshKey((prev) => prev + 1);
    setDrinksReloadKey((prev) => prev + 1);
    showNotice(`Scalono duplikat w „${formatDrinkLabel(mergedDrink)}”.`);
  };

  const handleDeleteDrink = async (drink: DrinkRecord) => {
    if (!session) return;
    setDrinkActionError(null);
    setDeletingDrinkId(drink.id);
    try {
      await deleteDrink(drink.id, session.user);
      setDrinks((prev) => prev.filter((d) => d.id !== drink.id));
      setBarItems((prev) => prev.filter((item) => item.drink_id !== drink.id));
      setRatingsRefreshKey((prev) => prev + 1);
      showNotice(`Usunięto trunek „${formatDrinkLabel(drink)}” z bazy.`);
    } catch (err) {
      setDrinkActionError(
        err instanceof Error ? err.message : 'Nie udało się usunąć trunku.',
      );
    } finally {
      setDeletingDrinkId(null);
    }
  };

  const handleGroupsChanged = useCallback(() => {
    setRatingsRefreshKey((prev) => prev + 1);
  }, []);

  const handleSaveRating = async (value: RatingFormValue) => {
    if (!session || !selectedDrink || !value.score) return;
    setSavingRating(true);
    setSaveError(null);
    try {
      const formattedScore = value.score.normalizedScore.toLocaleString('pl-PL', {
        maximumFractionDigits: 1,
      });

      if (editingRating) {
        await updateRating(editingRating.id, value, session.user);
        setRatingsRefreshKey((prev) => prev + 1);
        showNotice(
          `Zaktualizowano ocenę dla „${formatDrinkLabel(selectedDrink)}” (${formattedScore} / 100).`,
        );
      } else {
        const result = await createRating(
          selectedDrink.id,
          value,
          session.user,
          ratingSessionContext?.sessionId ?? null,
        );
        setRatingsRefreshKey((prev) => prev + 1);
        showNotice(
          result.updated
            ? `Zaktualizowano wcześniejszą ocenę dla „${formatDrinkLabel(selectedDrink)}” (${formattedScore} / 100).`
            : ratingSessionContext
              ? `Zapisano ocenę w grupie „${ratingSessionContext.groupName}” dla „${formatDrinkLabel(selectedDrink)}” (${formattedScore} / 100).`
              : `Zapisano ocenę dla „${formatDrinkLabel(selectedDrink)}” (${formattedScore} / 100).`,
        );
      }

      setSelectedDrinkCache(null);
      setRatingSessionContext(null);
      setEditingRating(null);
      navigate({
        ...route,
        drinkId: null,
      });
    } catch (err) {
      setSaveError(
        err instanceof Error
          ? err.message
          : 'Nie udało się zapisać oceny. Spróbuj ponownie.',
      );
    } finally {
      setSavingRating(false);
    }
  };

  const soloInitialData = useMemo<RatingFormInitialData | undefined>(() => {
    if (editingRating) return editingRating.initialData;
    if (!existingSoloRating) return undefined;
    return {
      mode: existingSoloRating.mode,
      normalizedScore: existingSoloRating.normalized_score,
      details: existingSoloRating.details,
      comment: existingSoloRating.comment,
      tastingDate: existingSoloRating.tasting_date ?? null,
      createdAt: existingSoloRating.created_at,
    };
  }, [editingRating, existingSoloRating]);

  if (authLoading) {
    return (
      <div className="app-loading" role="status" aria-live="polite">
        Ładowanie sesji…
      </div>
    );
  }

  if (!session) {
    return <AuthScreen />;
  }

  const isViewingActiveSession =
    route.tab === 'groups' &&
    route.groupsSubTab === 'groups' &&
    Boolean(route.groupId) &&
    Boolean(route.sessionId) &&
    !selectedDrink;

  const showMinimizedBar =
    minimizedSession !== null &&
    !(
      isViewingActiveSession &&
      route.sessionId === minimizedSession.sessionId
    );

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="app-header__inner">
          <button
            type="button"
            className="app-brand"
            onClick={() => handleSelectTab('base')}
          >
            <Wine size={20} aria-hidden="true" />
            <span>Mycohol</span>
          </button>

          <AppNav
            activeTab={route.tab}
            onSelectTab={handleSelectTab}
            variant="top"
          />

          <div className="app-user">
            <button
              type="button"
              className={`app-user__name${
                route.tab === 'profile' ? ' is-active' : ''
              }`}
              title="Otwórz profil użytkownika"
              aria-current={route.tab === 'profile' ? 'page' : undefined}
              onClick={() => handleSelectTab('profile')}
            >
              <UserIcon size={15} className="app-user__icon" aria-hidden="true" />
              <span className="app-user__label">{username || 'Profil'}</span>
            </button>
            <button
              type="button"
              className="app-logout"
              onClick={handleSignOut}
              disabled={signingOut}
              aria-label="Wyloguj"
              title="Wyloguj"
            >
              <LogOut size={16} aria-hidden="true" />
              <span className="app-logout__label">
                {signingOut ? 'Wylogowywanie…' : 'Wyloguj'}
              </span>
            </button>
          </div>
        </div>
      </header>

      {showMinimizedBar && minimizedSession && (
        <div className="app-session-bar" role="region" aria-label="Zminimalizowana sesja degustacyjna">
          <div className="app-session-bar__inner">
            <button
              type="button"
              className="app-session-bar__restore"
              onClick={handleRestoreMinimizedSession}
            >
              <Play size={14} aria-hidden="true" />
              <span className="app-session-bar__text">
                Aktywna sesja: <strong>{minimizedSession.title}</strong>
                {' · '}
                {minimizedSession.groupName}
              </span>
              <span className="app-session-bar__cta">
                <span>wróć</span>
                <ArrowRight size={14} aria-hidden="true" />
              </span>
            </button>
            <button
              type="button"
              className="app-session-bar__close"
              onClick={() => setMinimizedSession(null)}
              aria-label="Zamknij pasek aktywnej sesji"
            >
              <X size={15} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      <main className="app-main">
        {notice && (
          <div className="app-notice" role="status" aria-live="polite">
            <CheckCircle2 size={18} className="app-notice__icon" aria-hidden="true" />
            <p className="app-notice__text">{notice.text}</p>
            <button
              type="button"
              className="app-notice__close"
              onClick={() => setNotice(null)}
              aria-label="Zamknij komunikat"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        )}

        {selectedDrink ? (
          <>
            <div className="app-nav-row">
              <button
                type="button"
                className="app-back-btn"
                onClick={handleBackFromRating}
                disabled={savingRating}
              >
                <ArrowLeft size={16} aria-hidden="true" />
                <span>{BACK_LABELS[route.tab]}</span>
              </button>
            </div>

            <section className="drink-banner" aria-label="Oceniany trunek">
              <div className="drink-banner__layout">
                <div className="drink-banner__main">
                  <div className="drink-banner__top">
                    <p className="drink-banner__eyebrow">
                      {getCategoryLabel(selectedDrink.category)}
                      {selectedDrink.style ? ` · ${selectedDrink.style}` : ''}
                      {selectedDrink.category.toLowerCase() === 'whisky'
                        ? (() => {
                            const wAge = resolveWhiskyAge(selectedDrink);
                            return wAge !== null ? ` · ${wAge} YO` : ' · NAS';
                          })()
                        : ''}
                      {selectedDrink.country ? ` · ${selectedDrink.country}` : ''}
                    </p>
                    {(editingRating || existingSoloRating) && (
                      <span className="drink-banner__session">Edycja oceny</span>
                    )}
                    {ratingSessionContext && (
                      <span className="drink-banner__session">
                        Sesja: {ratingSessionContext.groupName}
                        {ratingSessionContext.sessionTitle
                          ? ` · ${ratingSessionContext.sessionTitle}`
                          : ''}
                      </span>
                    )}
                  </div>
                  <h1 className="drink-banner__title">
                    {formatDrinkLabel(selectedDrink)}
                  </h1>
                  {selectedDrink.abv !== null && (
                    <ul className="drink-banner__meta">
                      <li>
                        ABV:{' '}
                        <strong>
                          {selectedDrink.abv.toLocaleString('pl-PL', {
                            maximumFractionDigits: 2,
                          })}
                          %
                        </strong>
                      </li>
                    </ul>
                  )}
                </div>

                {/* Blok ceny w stylu Whiskybase po prawej stronie nagłówka */}
                <div className="drink-banner__price-box">
                  {bannerEditingPrice ? (
                    <form
                      className="drink-banner__price-form"
                      onSubmit={(e) => void handleSaveBannerPrice(e)}
                      noValidate
                    >
                      <input
                        type="number"
                        inputMode="decimal"
                        min={0}
                        step="0.01"
                        className="drink-banner__price-input"
                        placeholder="0.00"
                        aria-label="Cena trunku w zł"
                        value={bannerPriceDraft}
                        onChange={(e: ChangeEvent<HTMLInputElement>) =>
                          setBannerPriceDraft(e.target.value)
                        }
                        disabled={bannerSavingPrice}
                        autoFocus
                      />
                      <div className="drink-banner__price-btns">
                        <button
                          type="submit"
                          className="drink-banner__price-icon drink-banner__price-icon--save"
                          disabled={bannerSavingPrice}
                          aria-label="Zapisz cenę"
                        >
                          <Check size={14} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="drink-banner__price-icon"
                          onClick={() => {
                            setBannerEditingPrice(false);
                            setBannerPriceError(null);
                          }}
                          disabled={bannerSavingPrice}
                          aria-label="Anuluj edycję ceny"
                        >
                          <X size={14} aria-hidden="true" />
                        </button>
                      </div>
                      {bannerPriceError && (
                        <span className="drink-banner__price-err" role="alert">
                          {bannerPriceError}
                        </span>
                      )}
                    </form>
                  ) : selectedDrink.price !== null ? (
                    <div className="drink-banner__price-card">
                      <span className="drink-banner__price-label">Cena</span>
                      <div className="drink-banner__price-row">
                        <strong className="drink-banner__price-val">
                          {selectedDrink.price.toLocaleString('pl-PL', {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}{' '}
                          zł
                        </strong>
                        <button
                          type="button"
                          className="drink-banner__price-edit"
                          onClick={handleOpenBannerPriceEdit}
                          aria-label="Edytuj cenę trunku"
                          title="Zmień cenę"
                        >
                          <Pencil size={13} aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="drink-banner__add-price"
                      onClick={handleOpenBannerPriceEdit}
                    >
                      <Plus size={14} aria-hidden="true" />
                      <span>Dodaj cenę</span>
                    </button>
                  )}
                </div>
              </div>
            </section>

            {!editingRating && existingSoloRating && !existingSoloLoading && (
              <div className="app-existing-notice" role="status">
                <Info size={16} aria-hidden="true" />
                <span>Aktualizujesz swoją wcześniejszą ocenę</span>
              </div>
            )}

            {existingSoloLoading ? (
              <div className="app-loading" role="status">
                Ładowanie poprzedniej oceny…
              </div>
            ) : (
              <RatingForm
                key={`${selectedDrink.id}-${ratingSessionContext?.sessionId ?? 'solo'}-${ratingSessionContext?.forcedMode ?? 'any'}-${editingRating?.id ?? existingSoloRating?.id ?? 'new'}`}
                drink={toScoringDrink(selectedDrink)}
                forcedMode={ratingSessionContext?.forcedMode ?? null}
                initialData={soloInitialData}
                submitLabel={
                  editingRating
                    ? 'Zapisz zmiany'
                    : existingSoloRating
                      ? 'Zaktualizuj ocenę'
                      : 'Zapisz ocenę'
                }
                onSubmit={handleSaveRating}
                submitting={savingRating}
                submitError={saveError}
              />
            )}
          </>
        ) : isViewingActiveSession && route.groupId && route.sessionId ? (
          <ActiveSessionView
            user={session.user}
            groupId={route.groupId}
            sessionId={route.sessionId}
            allDrinks={drinks}
            refreshKey={ratingsRefreshKey}
            onBackToGroup={() => {
              setMinimizedSession((prev) =>
                prev?.sessionId === route.sessionId ? null : prev,
              );
              handleSelectGroup(route.groupId);
            }}
            onMinimize={handleMinimizeSession}
            onRatingsChanged={handleGroupsChanged}
            onNotify={showNotice}
          />
        ) : route.tab === 'base' ? (
          <DrinksList
            drinks={drinks}
            currentUserId={session.user.id}
            loading={drinksLoading}
            error={drinksError}
            actionError={drinkActionError}
            deletingDrinkId={deletingDrinkId}
            barStatusByDrink={barStatusByDrink}
            barPendingIds={barPendingIds}
            onSelectDrink={handleSelectDrink}
            onEditDrink={handleOpenEditDrink}
            onDeleteDrink={handleDeleteDrink}
            onQuickUpdatePrice={handleQuickUpdateDrinkPrice}
            onRequestMergePair={(drinkA, drinkB) =>
              setMergeTarget({ drinkA, drinkB })
            }
            onToggleBar={(drink) => void handleToggleBar(drink)}
            onAddClick={() => handleOpenAddDrink()}
            onRetry={handleRetryDrinks}
          />
        ) : route.tab === 'ratings' ? (
          <MyRatingsView
            user={session.user}
            drinks={drinks}
            refreshKey={ratingsRefreshKey}
            isAddDrinkModalOpen={addModalOpen}
            onSelectDrink={handleSelectDrink}
            onEditRating={handleEditProfileRating}
            onRatingsChanged={handleGroupsChanged}
            onOpenAddDrink={handleOpenAddDrink}
          />
        ) : route.tab === 'ranking' ? (
          <Leaderboard
            refreshKey={ratingsRefreshKey}
            onSelectDrink={handleSelectDrink}
          />
        ) : route.tab === 'groups' ? (
          <GroupsView
            user={session.user}
            drinks={drinks}
            subTab={route.groupsSubTab}
            selectedGroupId={route.groupId}
            selectedFriendId={route.friendId}
            initialJoinCode={initialJoinCode}
            refreshKey={ratingsRefreshKey}
            isAddDrinkModalOpen={addModalOpen}
            onChangeSubTab={handleChangeGroupsSubTab}
            onSelectGroup={handleSelectGroup}
            onSelectFriend={handleSelectFriend}
            onOpenSession={handleOpenSession}
            onGroupsChanged={handleGroupsChanged}
            onRatingsChanged={handleGroupsChanged}
            onClearInitialJoinCode={handleClearInitialJoinCode}
            onRateSession={handleRateSession}
            onEditSessionRating={handleEditSessionRating}
            onSelectDrink={handleSelectDrink}
            onOpenAddDrink={handleOpenAddDrink}
          />
        ) : route.tab === 'profile' ? (
          <ProfileView
            user={session.user}
            refreshKey={ratingsRefreshKey}
            onOpenMyRatings={() => handleSelectTab('ratings')}
            onProfileUpdated={(updated) => setUsername(updated.username)}
          />
        ) : (
          <BarView
            user={session.user}
            barItems={barItems}
            barLoading={barLoading}
            barError={barError}
            barPendingIds={barPendingIds}
            onSelectDrink={handleSelectDrink}
            onUpdateBarStatus={(drinkId, status) =>
              void handleUpdateBarStatus(drinkId, status)
            }
            onRemoveFromBar={(drinkId) => void handleRemoveFromBar(drinkId)}
          />
        )}
      </main>

      <AppNav
        activeTab={route.tab}
        onSelectTab={handleSelectTab}
        variant="bottom"
      />

      {addModalOpen && (
        <AddDrinkModal
          key={`${editingDrink?.id ?? 'new-drink'}-${addDrinkDefaultCategory ?? 'default'}`}
          user={session.user}
          editingDrink={editingDrink}
          defaultCategory={addDrinkDefaultCategory}
          canMerge={drinks.length > 1}
          onRequestMerge={(drink) => {
            setAddModalOpen(false);
            setMergeTarget({ drinkA: drink, drinkB: null });
          }}
          onClose={handleCloseDrinkModal}
          onCreated={handleDrinkCreated}
          onUpdated={handleDrinkUpdated}
        />
      )}

      {mergeTarget && (
        <MergeDrinksModal
          drinkA={mergeTarget.drinkA}
          drinkB={mergeTarget.drinkB}
          allDrinks={drinks}
          onClose={() => setMergeTarget(null)}
          onMerged={handleDrinksMerged}
        />
      )}
    </div>
  );
}

export default App;
