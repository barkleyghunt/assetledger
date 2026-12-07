import { nextReviewer, stages, type Element, type Role } from "../app/workflow/workflow-model.ts";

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
