/**
 * BYOM registration form (client). React 19 `useActionState` drives the CA10 `addByomServer`
 * server action; the URL is SSRF-validated server-side before anything is stored. Admin-only
 * (enforced in the service, not here) and external calls remain disabled by default.
 */

"use client";

import { useActionState } from "react";
import { Button, Input } from "@/components/ui";
import { addByomServer, type ByomActionResult } from "../_lib/actions";

export function ByomForm() {
  const [state, formAction, pending] = useActionState<ByomActionResult | null, FormData>(addByomServer, null);

  return (
    <form action={formAction} style={{ display: "flex", flexDirection: "column", gap: "var(--ov-space-3)", maxWidth: 480 }}>
      <label style={{ display: "flex", flexDirection: "column", gap: "var(--ov-space-1)" }}>
        <span>MCP server URL (https only)</span>
        <Input name="url" type="url" placeholder="https://mcp.partner.example/rpc" required />
      </label>
      <label style={{ display: "flex", flexDirection: "column", gap: "var(--ov-space-1)" }}>
        <span>Auth kind</span>
        <Input name="authKind" placeholder="none | bearer" defaultValue="none" />
      </label>
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Validating…" : "Register server"}
        </Button>
      </div>
      {state && !state.ok && (
        <p role="alert" style={{ color: "var(--ov-danger, #b00)" }}>
          {state.error}
        </p>
      )}
      {state?.ok && <p style={{ color: "var(--ov-success, #070)" }}>Registered (disabled by default).</p>}
    </form>
  );
}
