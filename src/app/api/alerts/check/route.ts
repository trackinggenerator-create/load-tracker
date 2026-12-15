import { after, NextResponse } from "next/server";
import { refreshAlertInboxesOnSchedule } from "@/lib/alert-inbox";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const maxDuration = 60;

/**
 * Called every 10 minutes by the database's scheduler (migration 0015) so alert emails are read even when
 * nobody has the Alerts tab open. Only the scheduler knows the token: it's kept in Supabase Vault and checked
 * there, never stored in the app. Answers at once and reads Gmail after the answer is sent; results and
 * errors are saved where the Alerts tab shows them.
 */
export async function POST(req: Request) {
  const token = req.headers.get("authorization")?.match(/^Bearer\s+(\S{32,200})$/)?.[1];
  if (!token) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { data: ok, error } = await createSupabaseAdminClient().rpc("alerts_check_token_ok", { token });
  if (error || ok !== true) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  after(async () => {
    try {
      const r = await refreshAlertInboxesOnSchedule();
      if (r.errors.length) console.warn(`Scheduled alert check: ${r.errors.join("; ")}`);
    } catch (e) {
      console.warn(`Scheduled alert check failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  });
  return NextResponse.json({ started: true }, { status: 202, headers: { "Cache-Control": "no-store" } });
}
