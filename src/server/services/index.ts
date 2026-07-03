/**
 * Service-layer barrel. The four transports (UI, REST, MCP, agent) import service functions
 * from here; none of them touch Prisma directly. CA5–CA11 add their own service files and
 * re-export them from here as they land.
 */

export * from "./errors";
export * from "./kernel";
export * from "./runtime";
export * from "./astShape";
export * from "./frameworkService";
export * from "./useCaseService";
export * from "./calculationService";
export * from "./globalInputService";
export * from "./businessCaseService";
export * from "./scenarioService";
export * from "./investmentService";
export * from "./realizationService";
export * from "./measurementService";
export * from "./valueSummaryService";
export * from "./hypothesisService";
export * from "./secretService";
