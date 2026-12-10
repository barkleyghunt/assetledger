import { canContinue, criteria, needsConsultant, nextReviewer, noticeType, stages, type Element, type Model, type NoticeType, type Role } from "../app/workflow/workflow-model.ts";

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
    // The question or Full-Stop is cleared by its owner's review action on the website.
    // From the phone you can reply with a comment.
    if (e.question) blockers.push(e.questionBy === "Consultant" ? "The consultant asked a question. Reply with a comment; the consultant clears it." : "A contractor question is open. Clear it with the review actions on the website.");
    if (e.contractorHold) blockers.push("A contractor Full-Stop is open. Clear it with the review actions on the website.");
    if (!done && e.submitted && e.contractorPassed && !e.question && !e.contractorHold && (!canContinue(e) || e.stage === last)) blockers.push("Waiting for consultant approval or hold release.");
    // Whether completing moves straight on to the next stage (then it needs the next location).
    const willAdvance = !e.contractorHold && !e.consultantHold && !e.question && (e.gate.rule !== "Hold point" || e.consultantPassed);
    const label = e.stage === last ? "Complete storage record" : willAdvance ? "Complete and continue" : "Submit for consultant release";
    const needsLocation = e.stage < last && willAdvance;
    complete = { label, needsLocation, blockers };
  }
  let approve: PhoneElementDetail["approve"] = null;
  if (role === "Consultant") {
    const blockers: string[] = [];
    if (!e.submitted || !e.evidence.trim()) blockers.push("The contractor hasn't submitted evidence yet.");
    else if (!e.contractorPassed || e.contractorHold) blockers.push("The contractor's internal check must pass first.");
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

// The phone's inbox: this role's notifications, newest first, with the element's name.
// Notifications belong to the role (as on the website), so everyone in a role shares them.
export type PhoneNotice = { id: number; element: string; elementName: string; text: string; at: string; read: boolean; type: NoticeType };
export function phoneInbox(model: Model, role: Role): { unread: number; notices: PhoneNotice[] } {
  const names = new Map(model.elements.map((e) => [e.id, e.name]));
  const mine = model.notices.filter((n) => n.recipient === role);
  return {
    unread: mine.filter((n) => !n.read).length,
    notices: mine.slice(0, 100).map((n) => ({ id: n.id, element: n.element, elementName: names.get(n.element) ?? "", text: n.text, at: n.at, read: n.read, type: noticeType(n) })),
  };
}
