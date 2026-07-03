/**
 * View-model types for the framework UI (CA6). These MIRROR the read shapes returned by
 * `frameworkAuthoring.ts` but are declared here so the client components never import the server
 * service module (which pulls Prisma/zod into the client bundle). The pages map service rows into
 * these plain shapes before rendering.
 */

export type ValueCategory = "cost" | "revenue" | "risk";

export interface UseCaseView {
  id: string;
  name: string;
  description: string | null;
  valueCategory: string;
  version: number;
  propertyValueIds: string[];
  inputCount: number;
  totalCount: number;
}

export interface PropertyCategoryView {
  id: string;
  name: string;
  values: { id: string; label: string }[];
}

export interface GlobalInputView {
  id: string;
  name: string;
  type: string;
  valueNumber: number | null;
  valueMinor: number | null;
  isBenchmark: boolean;
  impact: { count: number; cardCount: number; useCases: { id: string; name: string }[] };
}

export interface RoiGuardrailView {
  minRoi: number | null;
  maxRoi: number | null;
}
