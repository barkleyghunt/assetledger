import { canContinue, criteria, needsConsultant, nextReviewer, stages, type Element, type Model, type Role } from "../app/workflow/workflow-model.ts";

export type PhoneElement = {
  id: string; name: string; location: string; stage: number; stageName: string;
  light: Element["light"]; status: string; yourTurn: boolean;
};

// One plain status line per element, written for the person holding the phone.
// Whose turn it is always comes from the workflow's own nextReviewer rule, so a
// consultant question stays with the consultant until they resolve it.
export function phoneStatus(e: Element, role: Role): { status: string; yourTurn: boolean } {
  if (e.light === "green" && e.stage === stages.length - 1) return { status: "Complete", yourTurn: false };
  const next = nextReviewer(e);
  const yourTurn = next === role;
  const waiting = `waiting on ${next.toLowerCase()}`;
  if (e.light === "red") return { status: yourTurn ? "On hold · your action" : `On hold · ${next.toLowerCase()}`, yourTurn };
  if (e.question) return { status: yourTurn ? "Question · your action" : `Question · ${waiting}`, yourTurn };
  return { status: yourTurn ? "Your turn" : `Waiting on ${next.toLowerCase()}`, yourTurn };
}

export type PhoneEvent = { id: number; at: string; role: Role; by: string | null; kind: string; stageName: string; text: string };
export type PhoneReview = { id: number; stageName: string; evidence: string; at: string };
// What the phone shows and offers for one element. Each "blockers" list says, in plain words,
// why the action can't be done yet; an empty list means it can. The server applies the same
// rules again when the action arrives, so these lists only guide; they never grant anything.
export type PhoneElementDetail = PhoneElement & {
  gateRule: string;
  criterion: string;
  evidence: string;
  complete: { label: string; needsLocation: boolean; blockers: string[] } | null; // contractor only
  approve: { blockers: string[] } | null; // consultant only
  reviews: PhoneReview[]; // consultant only: evidence waiting for a background review
  events: PhoneEvent[]; // newest first
};

export function phoneDetail(model: Model, e: Element, role: Role): PhoneElementDetail {
  const last = stages.length - 1;
  const done = e.light === "green" && e.stage === last;
  let complete: PhoneElementDetail["complete"] = null;
  if (role === "Contractor") {
    const blockers: string[] = [];
    if (done) blockers.push("This element's journey is complete.");
    if (e.question) blockers.push(`Answer the open question from the ${e.questionBy === "Consultant" ? "consultant" : "contractor"} first.`);
    if (e.contractorHold) blockers.push("Resolve the contractor Full-Stop on the website first.");
    if (e.submitted && e.contractorPassed && !canContinue(e) && !e.question && !e.contractorHold) blockers.push("Waiting for consultant approval or hold release.");
    const label = canContinue(e)
      ? e.stage === last ? "Complete storage record" : "Complete and continue"
      : e.gate.rule === "Hold point" || e.consultantHold ? "Submit for consultant release" : e.stage === last ? "Complete storage record" : "Complete and continue";
    const needsLocation = e.stage < last && (!needsConsultant(e) || e.gate.rule === "Consultant review" || canContinue(e));
    complete = { label, needsLocation, blockers };
  }
  let approve: PhoneElementDetail["approve"] = null;
  if (role === "Consultant") {
    const blockers: string[] = [];
    if (!e.contractorPassed || e.contractorHold) blockers.push("The contractor's internal check must pass first.");
    else if (!needsConsultant(e)) blockers.push("This stage doesn't need consultant approval.");
    else if (e.consultantPassed && !e.consultantHold && !e.question) blockers.push("Already approved.");
    approve = { blockers };
  }
  return {
    id: e.id, name: e.name, location: e.location, stage: e.stage, stageName: stages[e.stage] ?? "", light: e.light,
    ...phoneStatus(e, role),
    gateRule: e.gate.rule,
    criterion: criteria[e.stage] ?? "",
    evidence: e.evidence,
    complete,
    approve,
    reviews: role === "Consultant"
      ? model.reviews.filter((r) => r.element === e.id && r.status === "Pending").map((r) => ({ id: r.id, stageName: stages[r.stage] ?? "", evidence: r.evidence, at: r.at }))
      : [],
    events: [...e.events].reverse().slice(0, 40).map((v) => ({ id: v.id, at: v.at, role: v.role, by: v.by ?? null, kind: v.kind, stageName: stages[v.stage] ?? "", text: v.text })),
  };
}
