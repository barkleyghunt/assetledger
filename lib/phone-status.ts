import { nextReviewer, stages, type Element, type Role } from "../app/workflow/workflow-model.ts";

export type PhoneElement = {
  id: string; name: string; location: string; stage: number; stageName: string;
  light: Element["light"]; status: string; yourTurn: boolean;
};

// One plain status line per element, written for the person holding the phone.
export function phoneStatus(e: Element, role: Role): { status: string; yourTurn: boolean } {
  if (e.light === "green" && e.stage === stages.length - 1) return { status: "Complete", yourTurn: false };
  const turn = nextReviewer(e) === role;
  if (e.light === "red") return { status: turn ? "On hold · your action" : `On hold · ${nextReviewer(e).toLowerCase()}`, yourTurn: turn };
  if (e.question) return { status: e.questionBy === role ? "Question sent · waiting" : "Question to answer", yourTurn: e.questionBy !== role };
  return { status: turn ? "Your turn" : `Waiting on ${nextReviewer(e).toLowerCase()}`, yourTurn: turn };
}

