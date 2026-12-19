import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { LogOut, Wine } from 'lucide-react';
import AuthScreen from './components/AuthScreen';
import RatingForm from './components/RatingForm';
import { supabase } from './lib/supabase';
import type { Drink } from './utils/scoring';
import './App.css';

/** Tymczasowy mock trunku do testowania formularza ocen przed podpięciem bazy. */
const MOCK_DRINK: Drink = {
  number: 1,
  type: 'Whisky',
  serving: 'Butelka',
  country: 'Szkocja',
  brand: 'Lagavulin',
  name: '16 YO Single Malt',
  price: 299,
  abv: 43,
};

function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [signingOut, setSigningOut] = useState(false);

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
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await supabase.auth.signOut();
    } finally {
      setSigningOut(false);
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
          <p className="app-brand">
            <Wine size={20} aria-hidden="true" />
            <span>Mycohol</span>
          </p>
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
        <section className="drink-banner" aria-label="Oceniany trunek">
          <div className="drink-banner__top">
            <p className="drink-banner__eyebrow">
              {MOCK_DRINK.type} · {MOCK_DRINK.country}
            </p>
            <span className="drink-banner__badge">Mock testowy</span>
          </div>
          <h1 className="drink-banner__title">
            {MOCK_DRINK.brand} {MOCK_DRINK.name}
          </h1>
          <ul className="drink-banner__meta">
            <li>
              Podanie: <strong>{MOCK_DRINK.serving}</strong>
            </li>
            <li>
              ABV: <strong>{MOCK_DRINK.abv}%</strong>
            </li>
            <li>
              Cena: <strong>{MOCK_DRINK.price} zł</strong>
            </li>
          </ul>
        </section>

        <RatingForm drink={MOCK_DRINK} />
      </main>
    </div>
  );
}

export default App;
