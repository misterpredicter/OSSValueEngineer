/**
 * Server actions for the settings shell (CA10). A leading `"use server"` marks every export as a
 * server action; each resolves the caller's `AuthContext` server-side and calls the service layer.
 * The BYOM action runs the full SSRF guard (inside `registerByom`) and only persists a disabled
 * server — external calls stay off by default.
 */

"use server";

import { revalidatePath } from "next/cache";
import { registerByom } from "@/server/services/integrationService";
import { SsrfBlockedError } from "@/server/net/safeFetch";
import { settingsContext } from "./context";

export interface ByomActionResult {
  ok: boolean;
  error?: string;
}

export async function addByomServer(_prev: ByomActionResult | null, formData: FormData): Promise<ByomActionResult> {
  const ctx = await settingsContext();
  if (!ctx) return { ok: false, error: "Not authenticated." };

  const url = String(formData.get("url") ?? "").trim();
  const authKind = String(formData.get("authKind") ?? "none").trim() || "none";
  if (!url) return { ok: false, error: "URL is required." };

  try {
    await registerByom(ctx, { url, authKind });
    revalidatePath("/settings/byom");
    return { ok: true };
  } catch (err) {
    if (err instanceof SsrfBlockedError) return { ok: false, error: `Blocked by SSRF guard: ${err.reason}.` };
    return { ok: false, error: err instanceof Error ? err.message : "Failed to register BYOM server." };
  }
}
