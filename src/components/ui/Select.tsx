"use client";

import type { SelectHTMLAttributes } from "react";
import { forwardRef, useId } from "react";

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  hint?: string;
  error?: string;
  options: readonly SelectOption[];
  placeholder?: string;
}

/** Accessible native <select> with label + description wiring. Native is keyboard-friendly by default. */
export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { label, hint, error, options, placeholder, id, style, ...rest },
  ref,
) {
  const autoId = useId();
  const selectId = id ?? autoId;
  const describedBy = error ? `${selectId}-err` : hint ? `${selectId}-hint` : undefined;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--ov-space-1)" }}>
      {label && (
        <label htmlFor={selectId} style={{ fontSize: "var(--ov-text-sm)", fontWeight: 600 }}>
          {label}
        </label>
      )}
      <select
        ref={ref}
        id={selectId}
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
      >
        {placeholder && (
          <option value="" disabled>
            {placeholder}
          </option>
        )}
        {options.map((opt) => (
          <option key={opt.value} value={opt.value} disabled={opt.disabled}>
            {opt.label}
          </option>
        ))}
      </select>
      {error ? (
        <span id={`${selectId}-err`} style={{ fontSize: "var(--ov-text-xs)", color: "var(--ov-danger)" }}>
          {error}
        </span>
      ) : hint ? (
        <span id={`${selectId}-hint`} style={{ fontSize: "var(--ov-text-xs)", color: "var(--ov-text-muted)" }}>
          {hint}
        </span>
      ) : null}
    </div>
  );
});
