"use client";

/**
 * FrameworkLibrary (CA6) — the searchable, property-filtered grid of use cases (golden-path step
 * 1's entry surface). Text search over name/description; property filters AND-combine (a use case
 * must carry every selected property value). Pure client filtering over data the page loaded.
 */

import { useMemo, useState } from "react";
import { Badge, Card, Input, EmptyState } from "@/components/ui";
import type { PropertyCategoryView, UseCaseView } from "./types";

export interface FrameworkLibraryProps {
  frameworkName: string;
  useCases: UseCaseView[];
  propertyCategories?: PropertyCategoryView[];
  /** Optional link builder for a use-case card (defaults to /framework/use-cases/{id}). */
  hrefForUseCase?: (id: string) => string;
}

const CATEGORY_TONE: Record<string, "neutral" | "accent" | "success" | "warning" | "danger"> = {
  cost: "accent",
  revenue: "success",
  risk: "warning",
};

export function FrameworkLibrary({ frameworkName, useCases, propertyCategories = [], hrefForUseCase }: FrameworkLibraryProps) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string[]>([]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return useCases.filter((uc) => {
      const matchesText = q.length === 0 || uc.name.toLowerCase().includes(q) || (uc.description ?? "").toLowerCase().includes(q);
      const matchesProps = selected.every((id) => uc.propertyValueIds.includes(id));
      return matchesText && matchesProps;
    });
  }, [useCases, query, selected]);

  function toggle(id: string) {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  const href = hrefForUseCase ?? ((id: string) => `/framework/use-cases/${id}`);

  return (
    <div style={{ display: "grid", gap: "var(--ov-space-4)" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: "var(--ov-space-2)" }}>
        <h1 style={{ fontSize: "var(--ov-text-2xl)", margin: 0 }}>{frameworkName}</h1>
        <Badge tone="neutral">{useCases.length} use cases</Badge>
      </div>

      <Input label="Search use cases" placeholder="search by name or description…" value={query} aria-label="search use cases" onChange={(e) => setQuery(e.target.value)} />

      {propertyCategories.length > 0 && (
        <div style={{ display: "grid", gap: "var(--ov-space-2)" }}>
          {propertyCategories.map((cat) => (
            <div key={cat.id} style={{ display: "flex", gap: "var(--ov-space-2)", flexWrap: "wrap", alignItems: "center" }}>
              <span style={{ fontSize: "var(--ov-text-sm)", fontWeight: 600 }}>{cat.name}:</span>
              {cat.values.map((v) => {
                const on = selected.includes(v.id);
                return (
                  <button
                    key={v.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggle(v.id)}
                    style={{
                      cursor: "pointer",
                      border: `1px solid ${on ? "var(--ov-accent)" : "var(--ov-border)"}`,
                      background: on ? "var(--ov-accent-100, #eef)" : "var(--ov-surface)",
                      color: "var(--ov-text)",
                      borderRadius: "var(--ov-radius-pill)",
                      padding: "2px 10px",
                      fontSize: "var(--ov-text-sm)",
                    }}
                  >
                    {v.label}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}

      {filtered.length === 0 ? (
        <EmptyState title="No matching use cases" description="Adjust your search or filters, or author a new use case." />
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))", gap: "var(--ov-space-3)" }}>
          {filtered.map((uc) => (
            <a key={uc.id} href={href(uc.id)} style={{ textDecoration: "none", color: "inherit" }}>
              <Card title={uc.name} actions={<Badge tone={CATEGORY_TONE[uc.valueCategory] ?? "neutral"}>{uc.valueCategory}</Badge>}>
                <p style={{ margin: 0, color: "var(--ov-text-muted)", fontSize: "var(--ov-text-sm)", minHeight: "2.4em" }}>
                  {uc.description ?? "No description"}
                </p>
                <div style={{ marginTop: "var(--ov-space-2)", display: "flex", gap: "var(--ov-space-2)", fontSize: "var(--ov-text-xs)", color: "var(--ov-text-muted)" }}>
                  <span>{uc.inputCount} inputs</span>
                  <span>{uc.totalCount} totals</span>
                  <span>v{uc.version}</span>
                </div>
              </Card>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
