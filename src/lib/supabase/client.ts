import { createBrowserClient } from "@supabase/ssr";

// Used in the browser. Row Level Security in the database decides what it can see.
export function createClient() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
  );
}
