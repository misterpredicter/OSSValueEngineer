import { Badge } from "@/components/ui";

/**
 * MOCK MODE indicator (blueprint cross-cutting gate). Shows when the app runs offline with no
 * `ANTHROPIC_API_KEY`. Pure presentational; the caller passes `keyed` (a server-read boolean)
 * so this stays a client-safe component with no `process.env` access.
 */
export function MockModeBanner({ keyed }: { keyed: boolean }) {
  return (
    <Badge tone={keyed ? "accent" : "neutral"} aria-label={keyed ? "AI provider: Anthropic" : "AI in mock mode, offline"}>
      {keyed ? "AI: Anthropic" : "Mock mode — offline"}
    </Badge>
  );
}
