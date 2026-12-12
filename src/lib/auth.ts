import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { emailToUsername } from "@/lib/username";
import { homeFor, roleFromClaims, type Role } from "@/lib/roles";

export type CurrentUser = { id: string; username: string | null; role: Role };

/** The signed-in user, or null. Verifies the session with Supabase; never trusts the cookie alone. */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getClaims();
  const sub = data?.claims?.sub;
  if (!sub) return null;
  return {
    id: sub,
    username: emailToUsername(data.claims.email as string | undefined),
    role: roleFromClaims(data.claims),
  };
});

/**
 * The signed-in user with the given role (brokers unless another role is named).
 * Sends signed-out visitors to /login and other roles to their own home page.
 */
export async function requireUser(role: Role = "broker"): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== role) redirect(homeFor(user.role));
  return user;
}
