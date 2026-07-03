/**
 * Case-builder composites (CA5), built ON the frozen ui primitives + shared composites. These
 * consume the computed `CaseView` / `ExternalCaseView` produced by `caseViewService`.
 */
export { CaseCanvas } from "./CaseCanvas";
export type { CaseCanvasProps } from "./CaseCanvas";
export { RoiHeader } from "./RoiHeader";
export { UseCaseCardView } from "./UseCaseCardView";
export { ScenarioSwitcher } from "./ScenarioSwitcher";
export { ScenarioCompareTable } from "./ScenarioCompareTable";
export type { ScenarioCompareTableProps } from "./ScenarioCompareTable";
export { InvestmentPanel } from "./InvestmentPanel";
export { FormulaTrail } from "./FormulaTrail";
export { GuardrailChip } from "./GuardrailChip";
export { ShareModal } from "./ShareModal";
export { PresentDeck } from "./PresentDeck";
export type { Slide } from "./PresentDeck";
export { ExternalPresent } from "./ExternalPresent";
export { DealContextRail } from "./DealContextRail";
export { OnboardingChecklist } from "./OnboardingChecklist";
export { internalSlides, externalSlides } from "./slides";
export type {
  CaseView,
  ScenarioView,
  CardView,
  InputView,
  DerivedView,
  FeeView,
  DealContextView,
  ExternalCaseView,
  ExternalScenarioView,
  ExternalCardView,
} from "./types";
export { CaseAgentPanel } from "./CaseAgentPanel";
