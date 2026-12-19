import { useCallback, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { ArrowLeft, CheckCircle2, LogOut, Wine, X } from 'lucide-react';
import AddDrinkModal from './components/AddDrinkModal';
import AppNav, { type AppTab } from './components/AppNav';
import AuthScreen from './components/AuthScreen';
import DrinksList from './components/DrinksList';
import GroupsView from './components/GroupsView';
import Leaderboard from './components/Leaderboard';
import ProfileView from './components/ProfileView';
import RatingForm, { type RatingFormValue } from './components/RatingForm';
import {
  createRating,
  fetchDrinks,
  getCategoryLabel,
  toScoringDrink,
  type DrinkRecord,
} from './lib/drinks';
import { normalizeInviteCode, type TastingSessionRecord } from './lib/groups';
import { supabase } from './lib/supabase';
import './App.css';

interface RatingSessionContext {
  sessionId: string;
  groupName: string;
  sessionTitle: string | null;
}

const formatDrinkLabel = (drink: DrinkRecord): string =>
  drink.brand ? `${drink.brand} ${drink.name}` : drink.name;

const BACK_LABELS: Record<AppTab, string> = {
  base: 'Wróć do bazy trunków',
  ranking: 'Wróć do rankingu',
  groups: 'Wróć do sesji w grupie',
  profile: 'Wróć do profilu',
};

const readJoinCodeFromUrl = (): string | null => {
  const params = new URLSearchParams(window.location.search);
  const raw = params.get('join');
  if (!raw) return null;
  const normalized = normalizeInviteCode(raw);
  return normalized || null;
};

function App() {
  const [initialJoinCode, setInitialJoinCode] = useState<string | null>(() =>
    readJoinCodeFromUrl(),
  );
  const [session, setSession] = useState<Session | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [signingOut, setSigningOut] = useState(false);

  const [activeTab, setActiveTab] = useState<AppTab>(() =>
    readJoinCodeFromUrl() ? 'groups' : 'base',
  );
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [ratingsRefreshKey, setRatingsRefreshKey] = useState(0);

  const [drinks, setDrinks] = useState<DrinkRecord[]>([]);
  const [drinksLoading, setDrinksLoading] = useState(true);
  const [drinksError, setDrinksError] = useState<string | null>(null);
  const [drinksReloadKey, setDrinksReloadKey] = useState(0);

  const [selectedDrink, setSelectedDrink] = useState<DrinkRecord | null>(null);
  const [ratingSessionContext, setRatingSessionContext] =
    useState<RatingSessionContext | null>(null);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [savingRating, setSavingRating] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const userId = session?.user.id ?? null;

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
        setActiveTab('base');
        setSelectedGroupId(null);
        setDrinks([]);
        setDrinksLoading(true);
        setDrinksError(null);
        setSelectedDrink(null);
        setRatingSessionContext(null);
        setAddModalOpen(false);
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
      window.history.replaceState({}, '', url.toString());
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
    setActiveTab(tab);
    setSelectedDrink(null);
    setRatingSessionContext(null);
    setSaveError(null);
  };

  const handleSelectDrink = (drink: DrinkRecord) => {
    setSelectedDrink(drink);
    setRatingSessionContext(null);
    setSaveError(null);
    setNotice(null);
  };

  const handleRateSession = (
    tastingSession: TastingSessionRecord,
    groupName: string,
  ) => {
    if (!tastingSession.drink) return;
    setSelectedDrink(tastingSession.drink);
    setRatingSessionContext({
      sessionId: tastingSession.id,
      groupName,
      sessionTitle: tastingSession.title,
    });
    setSaveError(null);
    setNotice(null);
  };

  const handleBackFromRating = () => {
    setSelectedDrink(null);
    setRatingSessionContext(null);
    setSaveError(null);
  };

  const handleDrinkCreated = (created: DrinkRecord) => {
    setDrinks((prev) => [created, ...prev]);
    setAddModalOpen(false);
    setNotice(`Dodano trunek „${formatDrinkLabel(created)}” do katalogu.`);
  };

  const handleGroupsChanged = useCallback(() => {
    setRatingsRefreshKey((prev) => prev + 1);
  }, []);

  const handleSaveRating = async (value: RatingFormValue) => {
    if (!session || !selectedDrink || !value.score) return;
    setSavingRating(true);
    setSaveError(null);
    try {
      await createRating(
        selectedDrink.id,
        value,
        session.user,
        ratingSessionContext?.sessionId ?? null,
      );
      const formattedScore = value.score.normalizedScore.toLocaleString('pl-PL', {
        maximumFractionDigits: 1,
      });
      setRatingsRefreshKey((prev) => prev + 1);
      setNotice(
        ratingSessionContext
          ? `Zapisano ocenę w grupie „${ratingSessionContext.groupName}” dla „${formatDrinkLabel(selectedDrink)}” (${formattedScore} / 100).`
          : `Zapisano ocenę dla „${formatDrinkLabel(selectedDrink)}” (${formattedScore} / 100).`,
      );
      setSelectedDrink(null);
      setRatingSessionContext(null);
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
            activeTab={activeTab}
            onSelectTab={handleSelectTab}
            variant="top"
          />

          <div className="app-user">
            <span className="app-user__email" title={session.user.email ?? ''}>
              {session.user.email}
            </span>
            <button
              type="button"
              className="app-logout"
              onClick={handleSignOut}
              disabled={signingOut}
            >
              <LogOut size={16} aria-hidden="true" />
              <span>{signingOut ? 'Wylogowywanie…' : 'Wyloguj'}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="app-main">
        {notice && (
          <div className="app-notice" role="status" aria-live="polite">
            <CheckCircle2 size={18} className="app-notice__icon" aria-hidden="true" />
            <p className="app-notice__text">{notice}</p>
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
                <span>{BACK_LABELS[activeTab]}</span>
              </button>
            </div>

            <section className="drink-banner" aria-label="Oceniany trunek">
              <div className="drink-banner__top">
                <p className="drink-banner__eyebrow">
                  {getCategoryLabel(selectedDrink.category)}
                  {selectedDrink.style ? ` · ${selectedDrink.style}` : ''}
                  {selectedDrink.country ? ` · ${selectedDrink.country}` : ''}
                </p>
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
              {(selectedDrink.serving ||
                selectedDrink.abv !== null ||
                selectedDrink.price !== null) && (
                <ul className="drink-banner__meta">
                  {selectedDrink.serving && (
                    <li>
                      Podanie: <strong>{selectedDrink.serving}</strong>
                    </li>
                  )}
                  {selectedDrink.abv !== null && (
                    <li>
                      ABV:{' '}
                      <strong>
                        {selectedDrink.abv.toLocaleString('pl-PL', {
                          maximumFractionDigits: 2,
                        })}
                        %
                      </strong>
                    </li>
                  )}
                  {selectedDrink.price !== null && (
                    <li>
                      Cena:{' '}
                      <strong>
                        {selectedDrink.price.toLocaleString('pl-PL', {
                          maximumFractionDigits: 2,
                        })}{' '}
                        zł
                      </strong>
                    </li>
                  )}
                </ul>
              )}
            </section>

            <RatingForm
              key={`${selectedDrink.id}-${ratingSessionContext?.sessionId ?? 'solo'}`}
              drink={toScoringDrink(selectedDrink)}
              onSubmit={handleSaveRating}
              submitting={savingRating}
              submitError={saveError}
            />
          </>
        ) : activeTab === 'base' ? (
          <DrinksList
            drinks={drinks}
            loading={drinksLoading}
            error={drinksError}
            onSelectDrink={handleSelectDrink}
            onAddClick={() => setAddModalOpen(true)}
            onRetry={handleRetryDrinks}
          />
        ) : activeTab === 'ranking' ? (
          <Leaderboard
            userId={session.user.id}
            refreshKey={ratingsRefreshKey}
            onSelectDrink={handleSelectDrink}
          />
        ) : activeTab === 'groups' ? (
          <GroupsView
            user={session.user}
            drinks={drinks}
            selectedGroupId={selectedGroupId}
            initialJoinCode={initialJoinCode}
            refreshKey={ratingsRefreshKey}
            onSelectGroup={setSelectedGroupId}
            onGroupsChanged={handleGroupsChanged}
            onClearInitialJoinCode={handleClearInitialJoinCode}
            onRateSession={handleRateSession}
            onOpenAddDrink={() => setAddModalOpen(true)}
          />
        ) : (
          <ProfileView
            user={session.user}
            refreshKey={ratingsRefreshKey}
            onSelectDrink={handleSelectDrink}
          />
        )}
      </main>

      <AppNav
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        variant="bottom"
      />

      {addModalOpen && (
        <AddDrinkModal
          user={session.user}
          onClose={() => setAddModalOpen(false)}
          onCreated={handleDrinkCreated}
        />
      )}
    </div>
  );
}

export default App;
