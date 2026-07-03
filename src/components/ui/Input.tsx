"use client";

import type { InputHTMLAttributes } from "react";
import { forwardRef, useId } from "react";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  hint?: string;
  error?: string;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, hint, error, id, style, ...rest },
  ref,
) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const describedBy = error ? `${inputId}-err` : hint ? `${inputId}-hint` : undefined;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--ov-space-1)" }}>
      {label && (
        <label htmlFor={inputId} style={{ fontSize: "var(--ov-text-sm)", fontWeight: 600 }}>
          {label}
        </label>
      )}
      <input
        ref={ref}
        id={inputId}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        style={{
          font: "inherit",
          fontSize: "var(--ov-text-base)",
          padding: "8px 10px",
          borderRadius: "var(--ov-radius-md)",
          border: `1px solid ${error ? "var(--ov-danger)" : "var(--ov-border)"}`,
          background: "var(--ov-surface)",
          color: "var(--ov-text)",
          ...style,
        }}
        {...rest}
      />
      {error ? (
        <span id={`${inputId}-err`} style={{ fontSize: "var(--ov-text-xs)", color: "var(--ov-danger)" }}>
          {error}
        </span>
      ) : hint ? (
        <span id={`${inputId}-hint`} style={{ fontSize: "var(--ov-text-xs)", color: "var(--ov-text-muted)" }}>
          {hint}
        </span>
      ) : null}
    </div>
  );
});
