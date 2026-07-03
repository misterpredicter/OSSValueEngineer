/**
 * Minimal login page (CA2). A plain progressive-enhancement form that posts credentials to
 * `/api/auth/login`. Intentionally unstyled beyond the app shell — CA5 owns the design system.
 * In the offline demo, `OPENVALUE_DEV_AUTOLOGIN=1` means users normally never see this page.
 */

export const metadata = { title: "Sign in — OpenValue" };

export default function LoginPage() {
  return (
    <main style={{ maxWidth: 360, margin: "4rem auto", fontFamily: "system-ui, sans-serif" }}>
      <h1 style={{ fontSize: "1.25rem", marginBottom: "1rem" }}>Sign in to OpenValue</h1>
      <form method="post" action="/api/auth/login" style={{ display: "grid", gap: "0.75rem" }}>
        <label style={{ display: "grid", gap: 4 }}>
          <span>Workspace</span>
          <input name="workspaceSlug" autoComplete="organization" required />
        </label>
        <label style={{ display: "grid", gap: 4 }}>
          <span>Email</span>
          <input name="email" type="email" autoComplete="username" required />
        </label>
        <label style={{ display: "grid", gap: 4 }}>
          <span>Password</span>
          <input name="password" type="password" autoComplete="current-password" required />
        </label>
        <label style={{ display: "grid", gap: 4 }}>
          <span>MFA code (if enabled)</span>
          <input name="totp" inputMode="numeric" autoComplete="one-time-code" />
        </label>
        <button type="submit">Sign in</button>
      </form>
    </main>
  );
}
