import { canContinue, needsConsultant, stages, type Element } from "../app/workflow/workflow-model.ts";

// Plain-words summary of where an element stands, for the printed condition report.
export type ReportStatus = {
  stage: string; stageNumber: number; stageCount: number; rule: string;
  state: "Clear to continue" | "Waiting" | "Stopped" | "Journey complete";
  contractorCheck: string; consultantApproval: string; open: string[];
};

export function reportStatus(e: Element): ReportStatus {
  const last = stages.length - 1;
  const open: string[] = [];
  if (e.contractorHold) open.push("Contractor Full-Stop");
  if (e.consultantHold) open.push("Consultant hold");
  if (e.question) open.push(`Open question from the ${e.questionBy === "Consultant" ? "consultant" : "contractor"}`);
  const state = e.contractorHold || e.consultantHold ? "Stopped"
    : e.stage === last && e.light === "green" ? "Journey complete"
    : canContinue(e) ? "Clear to continue" : "Waiting";
  return {
    stage: stages[e.stage] ?? "", stageNumber: e.stage + 1, stageCount: stages.length, rule: e.gate.rule, state,
    contractorCheck: e.contractorPassed ? "Passed" : "Not yet",
    consultantApproval: e.consultantPassed ? "Approved" : needsConsultant(e) ? "Required, not yet given" : "Not required at this stage",
    open,
  };
}

// Sign-offs for the report: decisions and progress, oldest first. Comments stay in the full history.
export function reportSignOffs(e: Element) {
  return e.events.filter((v) => v.kind === "Decision" || v.kind === "Progress").map((v) => ({ at: v.at, by: v.by ?? "", role: v.role, stage: stages[v.stage] ?? "", text: v.text }));
}

// Up to six photos from photo sets, for the report. Phones only upload JPEG photos.
export function reportPhotos<F extends { name: string; url: string | null }>(scans: { method: string; files: F[] }[]): F[] {
  return scans.filter((s) => s.method === "photo-set").flatMap((s) => s.files.filter((f) => f.url && /\.jpe?g$/i.test(f.name))).slice(0, 6);
}
