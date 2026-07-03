"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { AppShell, internalNav } from "./AppShell";
import { MockModeBanner } from "./MockModeBanner";

/**
 * Client wrapper that renders the persistent nav rail around every authed internal route, with the
 * active item derived from the current path. Present mode (`/cases/<id>/present`) opts out so the
 * pitch deck stays chrome-free. Lives in a layout so no page has to wrap itself, which is what left
 * Framework/Realization/Analytics/Settings without a rail before.
 */
export function InternalShell({ aiKeyed, children }: { aiKeyed: boolean; children: ReactNode }) {
  const pathname = usePathname() ?? "/";

  // Present mode is deliberately full-bleed, no rail.
  if (/^\/cases\/[^/]+\/present\/?$/.test(pathname)) return <>{children}</>;

  const active =
    pathname === "/" ? "home"
    : pathname.startsWith("/framework") ? "framework"
    : pathname.startsWith("/realization") ? "realization"
    : pathname.startsWith("/analytics") ? "analytics"
    : pathname.startsWith("/settings") ? "settings"
    : pathname.startsWith("/cases") ? "home"
    : undefined;

  return (
    <AppShell nav={internalNav(active)} headerRight={<MockModeBanner keyed={aiKeyed} />}>
      {children}
    </AppShell>
  );
}
