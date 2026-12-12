"use server";

import { refresh } from "next/cache";
import { requireUser } from "@/lib/auth";
import { refreshForumFeeds } from "@/lib/forum-refresh";

/** "Check now": reads the forum feeds even if they were read in the last 15 minutes (at most once a minute). */
export async function checkForumsNow() {
  await requireUser("ebay");
  await refreshForumFeeds({ force: true });
  refresh();
}
