/**
 * Client-facing view-model types for the Case Canvas. These are re-exported (type-only, so no
 * server code enters the client bundle) from `caseViewService`, which is the single producer of
 * the shape. Components never import Prisma rows — only these computed, serializable views.
 */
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
} from "@/server/services/caseViewService";
