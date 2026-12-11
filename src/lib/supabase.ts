import {createClient, type SupabaseClient} from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY ||
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_DEFAULT_KEY) as string | undefined;

const isPlaceholderUrl =
  !supabaseUrl ||
  supabaseUrl.includes('YOUR_PROJECT_ID') ||
  !supabaseUrl.startsWith('https://');

const isPlaceholderKey =
  !supabaseAnonKey ||
  supabaseAnonKey.includes('YOUR_SUPABASE_ANON_KEY') ||
  supabaseAnonKey.length < 20;

export const isSupabaseConfigured = !isPlaceholderUrl && !isPlaceholderKey;

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl!, supabaseAnonKey!, {
      auth: {
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: true,
      },
    })
  : null;

const POSTGREST_PAGE_SIZE = 1000;
const MAX_PAGINATED_PAGES = 50;

/**
 * Fetches all rows across PostgREST 1,000-row page limits safely.
 * Ensure the underlying query builder uses a deterministic `.order(...)` (with `.order('id')` tie-breaker).
 */
export async function fetchAllRows<T>(
  buildPage: (
    from: number,
    to: number,
  ) => PromiseLike<{data: T[] | null; error: {message: string} | null}>,
): Promise<{data: T[]; error: {message: string} | null}> {
  const all: T[] = [];
  for (let page = 0; page < MAX_PAGINATED_PAGES; page += 1) {
    const from = page * POSTGREST_PAGE_SIZE;
    const to = from + POSTGREST_PAGE_SIZE - 1;
    const {data, error} = await buildPage(from, to);
    if (error) {
      return {data: [], error};
    }
    const batch = data ?? [];
    all.push(...batch);
    if (batch.length < POSTGREST_PAGE_SIZE) {
      break;
    }
  }
  return {data: all, error: null};
}

export async function insertInChunks(
  table: string,
  rows: Record<string, unknown>[],
  chunkSize = 400,
): Promise<{error: {message: string} | null}> {
  if (!supabase || rows.length === 0) return {error: null};
  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
    const {error} = await supabase.from(table).insert(chunk);
    if (error) return {error};
  }
  return {error: null};
}

export async function updateByIdsInChunks(
  table: string,
  ids: string[],
  values: Record<string, unknown>,
  chunkSize = 150,
): Promise<{error: {message: string} | null}> {
  if (!supabase || ids.length === 0) return {error: null};
  for (let i = 0; i < ids.length; i += chunkSize) {
    const chunk = ids.slice(i, i + chunkSize);
    const {error} = await supabase.from(table).update(values).in('id', chunk);
    if (error) return {error};
  }
  return {error: null};
}

export async function deleteByIdsInChunks(
  table: string,
  ids: string[],
  chunkSize = 150,
): Promise<{error: {message: string} | null}> {
  if (!supabase || ids.length === 0) return {error: null};
  for (let i = 0; i < ids.length; i += chunkSize) {
    const chunk = ids.slice(i, i + chunkSize);
    const {error} = await supabase.from(table).delete().in('id', chunk);
    if (error) return {error};
  }
  return {error: null};
}
