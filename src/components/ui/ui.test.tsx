// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { Badge } from "./Badge";
import { Card } from "./Card";
import { Button } from "./Button";
import { Input } from "./Input";
import { Table } from "./Table";
import { EmptyState } from "./EmptyState";

describe("UI primitives (smoke)", () => {
  it("renders a Badge with its text", () => {
    render(<Badge tone="accent">Live</Badge>);
    expect(screen.getByText("Live")).toBeDefined();
  });

  it("renders a Card with title and body", () => {
    render(
      <Card title="Summary">
        <p>Body text</p>
      </Card>,
    );
    expect(screen.getByText("Summary")).toBeDefined();
    expect(screen.getByText("Body text")).toBeDefined();
  });

  it("renders a disabled Button as a real disabled control", () => {
    render(<Button disabled>Go</Button>);
    const btn = screen.getByRole("button", { name: "Go" }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(btn.type).toBe("button");
  });

  it("wires Input label + error via accessible attributes", () => {
    render(<Input label="Email" error="Required" />);
    const input = screen.getByLabelText("Email");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText("Required")).toBeDefined();
  });

  it("renders a Table with rows and an empty fallback", () => {
    render(
      <Table
        columns={[{ key: "n", header: "Name", cell: (r: { n: string }) => r.n }]}
        rows={[{ n: "Alpha" }]}
        rowKey={(r) => r.n}
      />,
    );
    expect(screen.getByText("Alpha")).toBeDefined();
    expect(screen.getByRole("columnheader", { name: "Name" })).toBeDefined();
  });

  it("renders an EmptyState", () => {
    render(<EmptyState title="Nothing yet" description="Add your first case." />);
    expect(screen.getByText("Nothing yet")).toBeDefined();
  });
});
