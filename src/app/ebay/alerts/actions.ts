"use server";

import { refresh } from "next/cache";
import { requireUser } from "@/lib/auth";
import { refreshAlertInbox } from "@/lib/alert-inbox";

/** "Check now": reads the alerts inbox even if it was read in the last 15 minutes (at most once a minute). */
export async function checkAlertsNow() {
  await requireUser("ebay");
  await refreshAlertInbox({ force: true });
  refresh();
}
