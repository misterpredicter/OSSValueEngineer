"use client";

/** Client wrapper: a button that opens the one-way ConversionDialog for a card's projection calc. */

import { useState } from "react";
import { Button } from "@/components/ui";
import { ConversionDialog } from "./ConversionDialog";

export interface ConvertButtonProps {
  caseId: string;
  scenarioId: string;
  calculationId: string;
  calcName: string;
  driverName: string;
}

export function ConvertButton(props: ConvertButtonProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
        Convert to tracking
      </Button>
      <ConversionDialog open={open} onClose={() => setOpen(false)} {...props} />
    </>
  );
}
