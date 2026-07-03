"use client";

import type { ButtonHTMLAttributes } from "react";
import { forwardRef } from "react";

type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
}

const base: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "var(--ov-space-2)",
  fontFamily: "var(--ov-font-sans)",
  fontWeight: 600,
  border: "1px solid transparent",
  borderRadius: "var(--ov-radius-md)",
  cursor: "pointer",
  lineHeight: 1.2,
};

const sizes: Record<Size, React.CSSProperties> = {
  sm: { fontSize: "var(--ov-text-sm)", padding: "6px 10px" },
  md: { fontSize: "var(--ov-text-base)", padding: "9px 16px" },
};

const variants: Record<Variant, React.CSSProperties> = {
  primary: { background: "var(--ov-accent)", color: "var(--ov-accent-contrast)" },
  secondary: {
    background: "var(--ov-surface)",
    color: "var(--ov-text)",
    borderColor: "var(--ov-border)",
  },
  ghost: { background: "transparent", color: "var(--ov-text)" },
  danger: { background: "var(--ov-danger)", color: "#fff" },
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "primary", size = "md", style, disabled, type = "button", ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled}
      style={{
        ...base,
        ...sizes[size],
        ...variants[variant],
        opacity: disabled ? 0.55 : 1,
        cursor: disabled ? "not-allowed" : "pointer",
        ...style,
      }}
      {...rest}
    />
  );
});
