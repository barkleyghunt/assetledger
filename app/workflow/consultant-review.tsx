"use client";

import { useState } from "react";
import { needsConsultant } from "./workflow-model";
import type { Element } from "./workflow-model";
import type { Op } from "./workflow-ops";

export default function ConsultantReview({ element, busy, submit, notify }: {
  element: Element;
  busy: boolean;
  submit: (op: Op) => Promise<string | null>;
  notify: (message: string) => void;
}) {
  const [reason, setReason] = useState("");
  const waitingForContractor = !element.submitted || !element.contractorPassed || element.contractorHold;
  const approvalRequired = needsConsultant(element);
  const alreadyApproved = element.consultantPassed && !element.consultantHold && !element.question;
  const canApprove = !waitingForContractor && approvalRequired && !alreadyApproved;
  const approvalReasons: string[] = [];
  if (busy) approvalReasons.push("Wait for the current change to finish saving.");
  if (!reason.trim()) approvalReasons.push("Enter a decision reason above.");
  if (!element.submitted) approvalReasons.push("The contractor must submit the stage evidence first.");
  if (!element.contractorPassed) approvalReasons.push("The contractor must pass the internal check first.");
  if (element.contractorHold) approvalReasons.push("The contractor must resolve its Full-Stop and repeat the internal check.");
  if (!approvalRequired) approvalReasons.push("The current plan does not require consultant approval. Add a hold below if required.");
  if (alreadyApproved) approvalReasons.push("This stage is already approved.");


  async function decide(type: "pass" | "hold" | "require-review") {
    if (busy || !reason.trim()) return;
    const error = await submit({ op: "transition", type, id: element.id, text: reason.trim() });
    if (error) { notify(error); return; }
    setReason("");
    notify(type === "pass" ? "Approved and released." : type === "hold" ? "Changes requested. Full-Stop remains until review." : "Consultant approval required for this stage.");
  }

  return <section className="consultant-decision" aria-label="Consultant decision">
    <h3>Consultant decision</h3>
    <label className="field-label" htmlFor="decision-reason">Decision reason</label>
    <textarea id="decision-reason" value={reason} onChange={event => setReason(event.target.value)} maxLength={2000} rows={3} placeholder="Record your decision or the changes needed." aria-describedby="decision-help" />
    <div className="flow-actions">
      <button className="primary" disabled={busy || !reason.trim() || !canApprove} aria-describedby="approval-help" onClick={() => decide("pass")}>Approve &amp; release</button>
      <button className="danger-button" disabled={busy || !reason.trim()} aria-describedby="reason-help" onClick={() => decide("hold")}>Request changes</button>
    </div>
    <div id="approval-help" className="hint" role="status" aria-live="polite">{approvalReasons.length>0?<><strong>Approve &amp; release:</strong><ul>{approvalReasons.map(item=><li key={item}>{item}</li>)}</ul></>:<p>Ready to approve and release this stage.</p>}</div>
    <p id="reason-help" className="hint" role="status">{busy?"Wait for saving to finish before requesting changes or adding a hold.":!reason.trim()?"Enter a decision reason to enable Request changes or add a consultant hold.":"Request changes records a consultant Full-Stop; it does not release the stage."}</p>
    <p id="decision-help" className="hint">{waitingForContractor ? "Awaiting the contractor’s submitted internal check." : alreadyApproved ? "This stage is approved." : !approvalRequired ? "No consultant approval required by this stage’s plan." : "Approval releases this stage only."} Comments use a separate field.</p>
    {!approvalRequired && <details className="more-actions"><summary>Add a consultant hold</summary><p className="hint">Use the decision reason above to explain the added hold.</p><button className="secondary" disabled={busy || !reason.trim()} aria-describedby="reason-help" onClick={() => decide("require-review")}>Require approval at this stage</button></details>}
  </section>;
}
