import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

// Used on the server, signed in as whoever made the request. Row Level Security still applies.
export async function createClient() {
  const store = await cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll: () => store.getAll(),
        setAll(list) {
          try {
            list.forEach(({ name, value, options }) => store.set(name, value, options));
          } catch {
            // Called while rendering a page, where cookies can't be set. The proxy refreshes them instead.
          }
        },
      },
    },
  );
}
