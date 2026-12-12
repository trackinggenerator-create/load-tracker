/**
 * Which part of the site a login can use. Stored in the account's Supabase app_metadata, which users
 * can't change themselves (see supabase/migrations/0009_ebay_watcher.sql). No role = broker, so
 * accounts made before roles existed keep working.
 */
export type Role = "broker" | "ebay";

export function roleFromClaims(claims: { app_metadata?: object } | null | undefined): Role {
  const meta = claims?.app_metadata as { role?: unknown } | undefined;
  return meta?.role === "ebay" ? "ebay" : "broker";
}

/** Where each role lands after logging in, or when it opens a page for the other role. */
export function homeFor(role: Role): string {
  return role === "ebay" ? "/ebay" : "/loads";
}

/** Pages only brokers can open. */
export const brokerPaths = ["/loads", "/customers", "/positioning"];
/** Pages only the eBay login can open. */
export const ebayPaths = ["/ebay"];

export function isUnder(pathname: string, paths: string[]): boolean {
  return paths.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}
