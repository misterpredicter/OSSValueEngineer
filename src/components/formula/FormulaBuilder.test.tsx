// @vitest-environment jsdom
/**
 * CA6 FormulaBuilder component tests (jsdom): the autocomplete combobox renders filtered
 * suggestions, the distribution-sum affordance reflects sibling totals, and the permission gate
 * renders the builder read-only when `canEdit` is false.
 */

import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { FormulaBuilder } from "./FormulaBuilder";
import type { InputRowDraft } from "./builderModel";

const inputs: InputRowDraft[] = [
  { refName: "tickets_per_month", displayName: "Tickets", type: "Number", sampleValue: 10 },
  { refName: "minutes_saved", displayName: "Minutes", type: "Number", sampleValue: 5 },
];

describe("FormulaBuilder", () => {
  it("filters ref suggestions as the user types in the combobox", async () => {
    const user = userEvent.setup();
    render(<FormulaBuilder initialInputs={inputs} globals={[{ name: "hourly_cost", value: 7500 }]} />);
    const search = screen.getByLabelText("ref autocomplete");
    await user.type(search, "minutes");
    const listbox = screen.getByRole("listbox", { name: "reference suggestions" });
    expect(listbox.textContent).toContain("minutes_saved");
    expect(listbox.textContent).not.toContain("tickets_per_month");
  });

  it("shows the distribution sum status for sibling inputs", () => {
    render(
      <FormulaBuilder
        initialInputs={[
          { refName: "a", displayName: "A", type: "Number", distributionPct: 40 },
          { refName: "b", displayName: "B", type: "Number", distributionPct: 50 },
        ]}
      />,
    );
    const status = screen.getByTestId("distribution-status");
    expect(status.textContent).toContain("90%");
    expect(status.textContent).toMatch(/expected 100%/);
  });

  it("renders read-only and hides authoring controls without edit permission", () => {
    render(<FormulaBuilder initialInputs={inputs} canEdit={false} />);
    expect(screen.getByText(/Read-only/)).toBeDefined();
    expect(screen.queryByText("+ Add input")).toBeNull();
  });
});
