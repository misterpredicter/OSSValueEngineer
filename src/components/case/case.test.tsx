// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { ScenarioCompareTable } from "./ScenarioCompareTable";
import { GuardrailChip } from "./GuardrailChip";
import { RoiHeader } from "./RoiHeader";
import { PresentDeck } from "./PresentDeck";
import { CaseCanvas } from "./CaseCanvas";
import { ExternalPresent } from "./ExternalPresent";
import { fixtureCaseView, fixtureExternalView } from "./fixtures";

beforeEach(() => cleanup());

// jsdom lacks these; PresentDeck/CaseCanvas call them.
beforeEach(() => {
  Object.defineProperty(window, "requestAnimationFrame", { writable: true, value: (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0) as unknown as number });
  Element.prototype.scrollIntoView = vi.fn();
});

describe("ScenarioCompareTable — routing (cell = navigation)", () => {
  it("clicking a use-case cell reports both the scenario AND the card id", () => {
    const onSelect = vi.fn();
    const { container } = render(
      <ScenarioCompareTable scenarios={fixtureCaseView.scenarios} activeId="sc_baseline" currency="USD" onSelect={onSelect} />,
    );
    const cell = container.querySelector<HTMLButtonElement>(
      'button[data-scenario-id="sc_conservative"][data-card-id="card_support_c"]',
    );
    expect(cell).not.toBeNull();
    fireEvent.click(cell!);
    expect(onSelect).toHaveBeenCalledWith("sc_conservative", "card_support_c");
  });

  it("clicking a summary cell switches scenario with no card target", () => {
    const onSelect = vi.fn();
    render(
      <ScenarioCompareTable scenarios={fixtureCaseView.scenarios} activeId="sc_baseline" currency="USD" onSelect={onSelect} />,
    );
    // The ROI summary row, Conservative column.
    const btn = screen.getByRole("button", { name: /ROI, Conservative/i });
    fireEvent.click(btn);
    expect(onSelect).toHaveBeenCalledWith("sc_conservative", undefined);
  });
});

describe("Guardrail visibility — internal vs external", () => {
  it("renders the guardrail chip internally when out-of-band", () => {
    render(
      <GuardrailChip flagged roiMultiple={35} guardrail={{ minRoi: 3, maxRoi: 15 }} />,
    );
    expect(screen.getByTestId("guardrail-chip")).toBeDefined();
    expect(screen.getByText(/Outside guardrail/)).toBeDefined();
  });

  it("never renders the guardrail chip in an external surface", () => {
    render(<GuardrailChip flagged roiMultiple={35} guardrail={{ minRoi: 3, maxRoi: 15 }} external />);
    expect(screen.queryByTestId("guardrail-chip")).toBeNull();
  });

  it("RoiHeader shows the chip internally and suppresses it externally", () => {
    const scenario = fixtureCaseView.scenarios[0]!;
    const { rerender } = render(
      <RoiHeader scenario={scenario} currency="USD" guardrail={fixtureCaseView.guardrail} />,
    );
    expect(screen.getByTestId("guardrail-chip")).toBeDefined();
    rerender(<RoiHeader scenario={scenario} currency="USD" guardrail={fixtureCaseView.guardrail} external />);
    expect(screen.queryByTestId("guardrail-chip")).toBeNull();
  });
});

describe("ExternalPresent (/share shell) — no internal chrome", () => {
  it("renders the value story but never the ShareModal internal tabs or guardrail", () => {
    render(<ExternalPresent token="tok_123" initialView={fixtureExternalView} verified />);
    // The value story is present.
    expect(screen.getAllByText("Contoso Expansion").length).toBeGreaterThan(0);
    // None of the internal share tabs / edit chrome leak into the external shell.
    expect(screen.queryByText("Share business case")).toBeNull();
    expect(screen.queryByText("Invite")).toBeNull();
    expect(screen.queryByText("Buyer sees")).toBeNull();
    expect(screen.queryByText("Back to editing")).toBeNull();
    expect(screen.queryByTestId("guardrail-chip")).toBeNull();
  });
});

describe("PresentDeck — keyboard navigation", () => {
  it("advances and retreats slides with arrow keys", () => {
    const slides = [
      { id: "a", title: "Overview", content: <p>one</p> },
      { id: "b", title: "Card 1", content: <p>two</p> },
      { id: "c", title: "Card 2", content: <p>three</p> },
    ];
    render(<PresentDeck title="Deck" slides={slides} />);
    expect(screen.getByText("1 / 3")).toBeDefined();
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(screen.getByText("2 / 3")).toBeDefined();
    fireEvent.keyDown(window, { key: "ArrowRight" });
    fireEvent.keyDown(window, { key: "ArrowRight" }); // clamps at last
    expect(screen.getByText("3 / 3")).toBeDefined();
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(screen.getByText("2 / 3")).toBeDefined();
    fireEvent.keyDown(window, { key: "Home" });
    expect(screen.getByText("1 / 3")).toBeDefined();
  });
});

describe("CaseCanvas — scenario switch recomputes the ROI header", () => {
  it("switching to the conservative scenario via the compare table updates ROI live", () => {
    const { container } = render(<CaseCanvas view={fixtureCaseView} />);
    // Baseline ROI is 35.0× and out-of-guardrail (chip visible).
    expect(screen.getByTestId("guardrail-chip")).toBeDefined();
    expect(screen.getAllByText("35.0×").length).toBeGreaterThan(0);

    // Click the conservative scenario's total-benefit summary cell (also switches scenario).
    const cell = container.querySelector<HTMLButtonElement>(
      'button[data-scenario-id="sc_conservative"]',
    );
    expect(cell).not.toBeNull();
    fireEvent.click(cell!);

    // Conservative ROI is 5.0× and in-band → chip gone, new ROI shown.
    expect(screen.getAllByText("5.0×").length).toBeGreaterThan(0);
    expect(screen.queryByTestId("guardrail-chip")).toBeNull();
  });

  it("toggles into Present mode from the canvas", () => {
    render(<CaseCanvas view={fixtureCaseView} />);
    fireEvent.click(screen.getByRole("button", { name: "Present" }));
    // Deck footer paging appears.
    expect(screen.getByText(/\/ \d+$/)).toBeDefined();
    expect(screen.getByText("Back to editing")).toBeDefined();
  });
});
