import type { Analysis } from "@/lib/analyze";

export const ANALYSIS_STREAM = "application/x-ndjson";
export type AnalysisStage = "uploading" | "reading" | "analysing";
export type AnalysisEvent =
  | { stage: Exclude<AnalysisStage, "uploading"> }
  | { analysis: Analysis }
  | { error: string };
