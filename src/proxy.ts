import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { supabasePublicEnv } from "@/lib/supabase/env";
import { brokerPaths, ebayPaths, homeFor, isUnder, roleFromClaims } from "@/lib/roles";

/**
 * Keeps the login fresh, sends signed-out visitors from the broker and eBay pages to /login, and
 * keeps each login in its own part of the site (brokers out of /ebay, the eBay login out of /loads).
 * Pages and actions still check the user and role themselves; this is only a fast first gate.
 * Customer tracking pages (/t/...) and their data (/api/t/...) are public and skipped.
 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const { url, key } = supabasePublicEnv();

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        Object.entries(headers ?? {}).forEach(([k, v]) => response.headers.set(k, v));
      },
    },
  });

  const { data } = await supabase.auth.getClaims();
  const path = request.nextUrl.pathname;
  const brokerPage = isUnder(path, brokerPaths);
  const ebayPage = isUnder(path, ebayPaths);
  if (!brokerPage && !ebayPage) return response;

  // Signed out → /login. Signed in to the other part of the site → that login's own home page.
  const role = data?.claims?.sub ? roleFromClaims(data.claims) : null;
  const target = !role ? "/login" : brokerPage && role !== "broker" ? homeFor(role) : ebayPage && role !== "ebay" ? homeFor(role) : null;
  if (!target) return response;

  const dest = request.nextUrl.clone();
  dest.pathname = target;
  dest.search = "";
  const redirect = NextResponse.redirect(dest);
  response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
  return redirect;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|t/|api/t/|c/|api/c/|dev/|.*\\.(?:png|jpg|jpeg|gif|webp|svg|ico)$).*)"],
};
