import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabasePublishableKey =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabasePublishableKey) {
  throw new Error(
    'Brak zmiennych środowiskowych Supabase. Ustaw VITE_SUPABASE_URL oraz VITE_SUPABASE_PUBLISHABLE_KEY w pliku .env.local.',
  );
}

export const supabase = createClient(supabaseUrl, supabasePublishableKey);
