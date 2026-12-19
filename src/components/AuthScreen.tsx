import { useId, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { supabase } from '../lib/supabase';
import '../styles/AuthScreen.css';

type AuthMode = 'login' | 'signup';

const mapAuthError = (message: string): string => {
  const normalized = message.toLowerCase();
  if (normalized.includes('invalid login credentials')) {
    return 'Nieprawidłowy adres e-mail lub hasło.';
  }
  if (normalized.includes('email not confirmed')) {
    return 'Adres e-mail nie został jeszcze potwierdzony. Sprawdź swoją skrzynkę.';
  }
  if (normalized.includes('user already registered')) {
    return 'Konto z tym adresem e-mail już istnieje.';
  }
  if (normalized.includes('password should be at least')) {
    return 'Hasło musi mieć co najmniej 6 znaków.';
  }
  return message;
};

const AuthScreen = () => {
  const emailId = useId();
  const passwordId = useId();

  const [mode, setMode] = useState<AuthMode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setError(null);
    setInfo(null);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setInfo(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setError('Podaj adres e-mail i hasło.');
      return;
    }

    if (mode === 'signup' && password.length < 6) {
      setError('Hasło musi mieć co najmniej 6 znaków.');
      return;
    }

    setLoading(true);
    try {
      if (mode === 'login') {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: trimmedEmail,
          password,
        });
        if (signInError) {
          setError(mapAuthError(signInError.message));
        }
      } else {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: trimmedEmail,
          password,
        });
        if (signUpError) {
          setError(mapAuthError(signUpError.message));
        } else if (!data.session) {
          setInfo(
            'Konto zostało utworzone. Sprawdź skrzynkę e-mail i kliknij link potwierdzający, aby się zalogować.',
          );
          setPassword('');
        }
      }
    } catch {
      setError('Nie udało się połączyć z serwerem. Spróbuj ponownie.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="auth-page">
      <section className="auth-card" aria-labelledby="auth-title">
        <header className="auth-header">
          <p className="auth-brand">Mycohol</p>
          <h1 id="auth-title" className="auth-title">
            {mode === 'login' ? 'Zaloguj się' : 'Utwórz konto'}
          </h1>
          <p className="auth-subtitle">
            {mode === 'login'
              ? 'Wróć do swoich ocen, notatek degustacyjnych i rankingów.'
              : 'Zacznij zapisywać oceny trunków w trybie prostym lub Pro.'}
          </p>
        </header>

        <div className="auth-tabs" role="tablist" aria-label="Tryb autoryzacji">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'login'}
            className={`auth-tabs__btn${mode === 'login' ? ' is-active' : ''}`}
            onClick={() => switchMode('login')}
            disabled={loading}
          >
            Logowanie
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'signup'}
            className={`auth-tabs__btn${mode === 'signup' ? ' is-active' : ''}`}
            onClick={() => switchMode('signup')}
            disabled={loading}
          >
            Rejestracja
          </button>
        </div>

        <form className="auth-form" onSubmit={handleSubmit} noValidate>
          <div className="auth-field">
            <label htmlFor={emailId} className="auth-field__label">
              Adres e-mail
            </label>
            <input
              id={emailId}
              type="email"
              className="auth-input"
              value={email}
              onChange={(e: ChangeEvent<HTMLInputElement>) => setEmail(e.target.value)}
              placeholder="ty@przyklad.pl"
              autoComplete="email"
              required
              disabled={loading}
            />
          </div>

          <div className="auth-field">
            <label htmlFor={passwordId} className="auth-field__label">
              Hasło
            </label>
            <input
              id={passwordId}
              type="password"
              className="auth-input"
              value={password}
              onChange={(e: ChangeEvent<HTMLInputElement>) => setPassword(e.target.value)}
              placeholder={mode === 'signup' ? 'Minimum 6 znaków' : 'Twoje hasło'}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              minLength={mode === 'signup' ? 6 : undefined}
              required
              disabled={loading}
            />
          </div>

          {error && (
            <p className="auth-alert auth-alert--error" role="alert">
              {error}
            </p>
          )}

          {info && (
            <p className="auth-alert auth-alert--info" role="status">
              {info}
            </p>
          )}

          <button type="submit" className="auth-submit" disabled={loading}>
            {loading
              ? mode === 'login'
                ? 'Logowanie…'
                : 'Tworzenie konta…'
              : mode === 'login'
                ? 'Zaloguj się'
                : 'Zarejestruj się'}
          </button>
        </form>
      </section>
    </main>
  );
};

export default AuthScreen;
