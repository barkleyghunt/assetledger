"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { stages, criteria, needsConsultant, nextReviewer, canContinue } from "./workflow-model";
import type { Role, Element, Action, Model } from "./workflow-model";
import type { Op } from "./workflow-ops";
import ProjectControls from "./project-controls";
import ConsultantReview from "./consultant-review";
import PhotoMarkup from "./photo-markup";
import PhoneEvidence from "./phone-evidence";
import ElementDocuments from "./element-documents";
import ScopeCard from "./scope-card";
import LedgerInbox, { InboxAlert } from "./ledger-inbox";
const lightNames = {red:"Red · Full-Stop",amber:"Amber · Action / question",green:"Green · Passed"};
function Signal({element}:{element:Element}) {return <span className={`signal ${element.light}`}><span aria-hidden="true">●</span> {lightNames[element.light]}</span>;}
const stamp = (iso:string) => new Date(iso).toLocaleString("en-CA",{timeZone:"America/Toronto",month:"short",day:"numeric",hour:"2-digit",minute:"2-digit",hour12:false});

type Loaded={model:Model;seq:number;me:{name:string;role:Role}};
async function fetchWorkflow():Promise<Loaded|{error:string}> {
  try {
    const res=await fetch("/api/workflow",{cache:"no-store"});
    const data=await res.json();
    return res.ok?data:{error:data.error??"Could not load the workflow."};
  } catch {return {error:"Could not reach the server. Check your connection and refresh."};}
}

function subscribeHash(onChange:()=>void){window.addEventListener("hashchange",onChange);return()=>window.removeEventListener("hashchange",onChange);}

export default function Workflow() {
  const [model,setModel]=useState<Model|null>(null);
  const [seq,setSeq]=useState(0);
  const [me,setMe]=useState<{name:string;role:Role}|null>(null);
  const [loadError,setLoadError]=useState("");
  const [busy,setBusy]=useState(false);
  const [view,setView]=useState("Drawing & journey");
  // An element can be opened directly with /workflow#ID (e.g. from the project map).
  const hashId=useSyncExternalStore(subscribeHash,()=>{try{return decodeURIComponent(window.location.hash.slice(1));}catch{return "";}},()=>"");
  const [picked,setSelected]=useState<string|null>(null);
  // Opening another element from the map (a new #ID) takes over from the last click.
  useEffect(()=>subscribeHash(()=>setSelected(null)),[]);
  const [text,setText]=useState("");
  const [location,setLocation]=useState("");
  const [confirmed,setConfirmed]=useState(false);
  const [reviewNote,setReviewNote]=useState("");
  const [message,setMessage]=useState("");
  const [clock,setClock]=useState<string|null>(null);
  // The shared record lives on the server. Reload it on open and whenever this tab regains focus.
  const load=useCallback(()=>fetchWorkflow().then(result=>{
    if("error" in result){setLoadError(result.error);return;}
    setModel(result.model);setSeq(result.seq);setMe(result.me);setLoadError("");setClock(new Date().toISOString());
  }),[]);
  useEffect(()=>{load();window.addEventListener("focus",load);return()=>window.removeEventListener("focus",load);},[load]);
  // Saves one change as the signed-in person. Returns an error message, or null on success.
  async function send(op:Op):Promise<string|null> {
    if(busy)return "Still saving the previous change.";
    setBusy(true);
    try {
      const res=await fetch("/api/workflow",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({seq,op})});
      const data=await res.json();
      if(data.model){setModel(data.model);setSeq(data.seq);}
      if(data.me)setMe(data.me);
      if(!res.ok)return data.error??"The change could not be saved.";
      setClock(new Date().toISOString());
      return null;
    } catch {return "Could not reach the server. Your change was not saved.";}
    finally {setBusy(false);}
  }
  if(!model||!me)return <div className="flow-page"><main className="flow-main"><p role="status" className="flow-feedback">{loadError||"Loading the shared workflow…"}</p>{loadError&&<p><button className="secondary" onClick={load}>Try again</button> <Link href="/">← Main workspace</Link></p>}</main></div>;
  const role=me.role;
  const selected=picked??(model.elements.some(e=>e.id===hashId)?hashId:model.elements.some(e=>e.id==="GY-192")?"GY-192":model.elements[0].id);
  const current=model.elements.find(e=>e.id===selected)!;
  const needsNextLocation=current.stage<7&&(!needsConsultant(current)||current.gate.rule==="Consultant review"||canContinue(current));
  const completeReasons:string[]=[];
  if(busy)completeReasons.push("Wait for the current change to finish saving.");
  if(!text.trim())completeReasons.push("Enter a comment or evidence summary in the box above.");
  if(!confirmed)completeReasons.push("Tick the checklist confirmation after completing the check.");
  if(needsNextLocation&&!location.trim())completeReasons.push("Enter the next working location, crate or storage position.");
  if(current.question)completeReasons.push(`Resolve the open question with the ${current.questionBy==="Consultant"?"consultant":"contractor"} before continuing.`);
  if(current.contractorHold)completeReasons.push("Resolve the contractor Full-Stop and repeat the internal check using the separate actions below.");
  if(current.submitted&&current.contractorPassed&&!canContinue(current)&&!current.question&&!current.contractorHold)completeReasons.push("The internal check is complete. Await consultant approval or hold release.");
  const textActionHelp=busy?"Wait for the current change to finish saving.":!text.trim()?role==="Consultant"?"Enter a discussion comment above to enable Comment.":"Enter a comment or evidence summary above to enable Comment, Raise question and Raise Full-Stop.":"";
  const evidenceHelp=busy?"Wait for saving to finish.":current.submitted?"Evidence has already been submitted for this stage.":current.light==="green"?"This stage has passed; continue to the next activity.":!text.trim()?"Enter an evidence summary above.":"";
  const submitHelp=busy?"Wait for saving to finish.":current.submitted?"This stage is already submitted.":!current.evidence?"Record an evidence summary first.":"";
  const passHelp=busy?"Wait for saving to finish.":!current.submitted?"Submit the evidence for an internal check first.":current.contractorPassed&&!current.contractorHold&&!(current.question&&current.questionBy==="Contractor")?"The contractor internal check has already passed.":!text.trim()?"Enter the internal-check result above.":"";
  const inbox=model.notices.filter(n=>n.recipient===role);
  const unread=inbox.filter(n=>!n.read).length;
  const pendingReviews=model.reviews.filter(r=>r.status==="Pending");
  const tasks=model.elements.filter(e=>role==="Contractor" ? canContinue(e)&&e.stage<7 || !e.submitted || nextReviewer(e)==="Contractor"&&e.light!=="green" : e.submitted&&nextReviewer(e)==="Consultant"&&e.light!=="green");
  function select(id:string) {setSelected(id);setConfirmed(false);setText("");setLocation("");setMessage("");setView("Drawing & journey");}
  async function act(type:Action["type"]) {
    const error=await send({op:"transition",type,id:selected,text,location,confirmed});
    if(error){setMessage(error);return;}
    setText("");if(type==="advance"||type==="complete"){setLocation("");setConfirmed(false);}
    setMessage(type==="comment"?"Comment saved.":"Saved.");
  }
  async function review(id:number,accept:boolean) {
    const error=await send({op:"decideReview",id,accept,reason:reviewNote});
    if(error){setMessage(error);return;}
    setReviewNote("");setMessage(accept?"Review accepted. Later-stage checks are unchanged.":"Review issue recorded. A consultant Full-Stop now blocks the current stage.");
  }
  async function markRead(ids:number[]) {const error=await send({op:"markRead",ids});if(error)setMessage(error);}
  function taskLabel(e:Element) {return canContinue(e) ? "Ready to continue · no blocking hold" : !e.submitted ? "Prepare evidence and submit for internal check" : !e.contractorPassed || e.contractorHold ? "Contractor internal verification required" : "Awaiting consultant approval / hold release";}
  return <div className="flow-page">
    <header className="flow-header"><Link href="/" className="flow-brand">▦ asset<span>ledger</span></Link><span>Northline Campus / Workflow lab</span><nav style={{display:"flex",gap:16}}><Link href="/live">Live view</Link><Link href="/map">Project map</Link><Link href="/documents">Drawings &amp; specs</Link><Link href="/phones">Phones</Link><Link href="/">← Main workspace</Link></nav></header>
    <main className="flow-main">
      <div className="demo-banner">SHARED RECORD · Changes are saved and seen by everyone on the project. Each entry records who acted. Synthetic drawing and scenarios. No actual files, email or push delivery. Scenario stages are separate from the catalogue’s sample snapshots.</div>
      <div className="page-heading"><div><div className="eyebrow">FROM REMOVAL TO STORAGE</div><h1>Keep every element moving.</h1><p>Stage checks, conversations and decisions in one connected view.</p></div><p className="role-switch">Signed in as <strong>{me.name}</strong> · {role}</p></div>
      <InboxAlert notices={model.notices} role={role}/><div className="flow-tabs" role="navigation" aria-label="Workflow views">{["Drawing & journey","Ledger Inbox","Project controls"].map(v=><button key={v} aria-current={view===v?"page":undefined} className={view===v?"selected":""} onClick={()=>{setView(v);setMessage("");}}>{v}{v==="Ledger Inbox"&&<span>{unread}</span>}</button>)}</div>
      <p className="hint">{clock?`Last updated ${stamp(clock)} ET`:"Not yet loaded"} · reloads when you return to this tab. Response targets use elapsed hours in this prototype; no scheduled reminders run.</p>
      {role==="Consultant"&&pendingReviews.length>0&&<section className="panel background-reviews"><div className="eyebrow">NON-BLOCKING EVIDENCE REVIEWS</div><h2>Review without interrupting routine work</h2><label className="field-label" htmlFor="review-note">Review decision reason</label><textarea id="review-note" rows={2} maxLength={2000} value={reviewNote} onChange={e=>setReviewNote(e.target.value)}/><p id="background-review-help" className="hint" role="status">{busy?"Wait for the current change to finish saving.":!reviewNote.trim()?"Enter a review decision reason above to enable both review actions.":"Choose whether to accept the evidence or raise an issue."}</p>{pendingReviews.map(r=><article key={r.id}><strong>{r.element} · {stages[r.stage]}</strong><p className="observation">{r.evidence}</p><div className="flow-actions"><button className="secondary" disabled={busy||!reviewNote.trim()} aria-describedby="background-review-help" onClick={()=>review(r.id,true)}>Accept evidence review</button><button className="danger-button" disabled={busy||!reviewNote.trim()} aria-describedby="background-review-help" onClick={()=>review(r.id,false)}>Raise issue / stop current work</button></div></article>)}</section>}
      {view==="Drawing & journey" && <>
        <div className="flow-overview"><section className="panel elevation-panel"><div className="panel-heading"><div><div className="eyebrow">ILLUSTRATIVE DRAWING · DEMO-01 / REV A</div><h2>Heritage element locator</h2></div><span className="badge planned">Not a site drawing</span></div><p className="hint">Schematic overview of several building faces. Pin positions are illustrative, not surveyed coordinates. Select a labelled element.</p>
          <div className="elevation"><svg viewBox="0 0 720 300" role="img" aria-label="Synthetic stone building elevation with cornice, windows and parapet"><defs><pattern id="stone" width="60" height="28" patternUnits="userSpaceOnUse"><path d="M0 0H60V28H0Z" fill="none" stroke="#c7cdbc" strokeWidth="1"/></pattern></defs><path d="M50 90L360 24L670 90V263H50Z" fill="#f2f0e3" stroke="#7c8d74" strokeWidth="2"/><path d="M45 90H675M45 106H675M45 250H675M45 263H675" stroke="#8f9d84" strokeWidth="3"/><path d="M55 109H665V249H55Z" fill="url(#stone)"/>{[110,230,410,530].map(x=><g key={x}><rect x={x} y="132" width="75" height="91" fill="#d7dfcf" stroke="#819176" strokeWidth="5"/><path d={`M${x+37} 132V223M${x} 178H${x+75}`} stroke="#819176" strokeWidth="2"/></g>)}<path d="M320 263V143Q360 99 400 143V263Z" fill="#b5c4af" stroke="#6a8064" strokeWidth="4"/><path d="M360 141V263" stroke="#6a8064" strokeWidth="2"/><path d="M24 279H696" stroke="#87967e"/><text x="28" y="297" fill="#7c8875" fontSize="10">ILLUSTRATIVE ONLY · NOT TO SCALE</text></svg>{model.elements.slice(0,4).map((e,i)=><button key={e.id} className={`element-pin ${e.light} ${e.id===selected?"pin-selected":""}`} style={{left:["27%","68%","49%","78%"][i],top:["28%","60%","83%","24%"][i]}} aria-label={`Select ${e.id}, ${stages[e.stage]}, ${lightNames[e.light]}`} aria-pressed={e.id===selected} onClick={()=>select(e.id)}><span aria-hidden="true">●</span> {e.id}</button>)}</div>
          <div className="signal-legend"><span className="signal red">● Stop</span><span className="signal amber">● Action / question</span><span className="signal green">● Stage passed</span></div>
        </section><section className="panel"><div className="eyebrow">DRAWING REGISTER · {model.elements.length} ELEMENTS</div><h2>Current stage, at a glance</h2><div className="flow-register">{model.elements.map(e=><button key={e.id} onClick={()=>select(e.id)} className={selected===e.id?"register-selected":""}><div><strong>{e.id}</strong><small>{stages[e.stage]}</small></div><Signal element={e}/></button>)}</div><p className="hint">Routine stages complete in one action. Consultant reviews can continue in the background; explicit hold points and open issues block the next activity.</p></section></div>
        <section className="panel journey-panel"><div className="panel-heading"><div><div className="eyebrow">{current.id} / {current.name}</div><h2>{stages[current.stage]}</h2><p className="hint">Working location: {current.location} · <a href={`/report/${encodeURIComponent(current.id)}`} target="_blank" rel="noreferrer">Condition report (PDF)</a></p></div><Signal element={current}/></div><ol className="journey">{stages.map((s,i)=><li key={s} className={i===current.stage?"current":i<current.stage?"past":""}><span>{i<current.stage?"✓":i+1}</span>{s}</li>)}</ol><div className="gate-summary"><strong>{current.gate.rule}</strong><span>Next action: {nextReviewer(current)} · Plan v{current.gate.version} · Target: {current.gate.hours} elapsed hours</span></div><div className="separate-checks"><div><strong>Contractor internal check</strong><span>{current.contractorPassed ? "Passed" : "Required before release"}</span></div><div><strong>Consultant approval · client oversight</strong><span>{current.consultantPassed ? "Approved" : needsConsultant(current) ? "Required · not released" : "Not routinely required"}</span></div></div><p className="observation">{criteria[current.stage]}</p>{current.note&&<div className={`stage-note ${current.light}`}><strong>{current.question?"Open question":current.light==="red"?"Full-Stop":current.light==="green"?"Stage decision":"Review status"}</strong><p>{current.note}</p></div>}
        <div className="detail-grid"><section><ElementDocuments key={`docs-${current.id}`} elementId={current.id}/><ScopeCard key={`scope-${current.id}`} element={current} elements={model.elements} role={role} send={send}/><PhoneEvidence key={`phone-${current.id}`} elementId={current.id}/><PhotoMarkup key={current.id} element={current}/><h3>Evidence & review actions</h3><p className="hint">Describe the evidence for this stage. Scans and photos sent from phones are listed above.</p><div className="evidence-summary">{current.evidence || "No demonstration evidence summary recorded."}</div><label className="field-label" htmlFor="workflow-note">{role==="Consultant"?"Discussion comment":"Comment or evidence summary"}</label><textarea id="workflow-note" value={text} onChange={e=>setText(e.target.value)} maxLength={2000} rows={4} placeholder={role==="Consultant"?"Add a discussion comment…":"Describe the observation or completed work…"}/><div className="flow-actions"><button className="secondary" disabled={busy||!text.trim()} aria-describedby="text-action-help" onClick={()=>act("comment")}>Comment</button>{role==="Contractor"&&<><button className="secondary" disabled={busy||!text.trim()} aria-describedby="text-action-help" onClick={()=>act("question")}>Raise question</button><button className="danger-button" disabled={busy||!text.trim()} aria-describedby="text-action-help" onClick={()=>act("hold")}>Raise Full-Stop</button></>}</div><p id="text-action-help" className="hint" role="status">{textActionHelp}</p>{role==="Contractor"&&<>
 <div className="quick-complete"><h3>{canContinue(current)?"Continue to the next activity":"Complete this stage"}</h3><p className="hint">One action records your evidence summary and internal verification. Routine work advances immediately; consultant hold points remain blocked.</p>
 <label className="check-confirm"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> I have checked: {criteria[current.stage]}</label>
 {current.stage<7&&(!needsConsultant(current)||current.gate.rule==="Consultant review"||canContinue(current))&&<><label className="field-label" htmlFor="quick-location">Next working location / crate / storage position</label><input id="quick-location" value={location} onChange={e=>setLocation(e.target.value)} placeholder="e.g. Crate 42 · Packing bay" maxLength={200}/></>}
 <button className="primary quick-primary" disabled={completeReasons.length>0} aria-describedby="complete-help" onClick={()=>act("complete")}>{canContinue(current)?current.stage===7?"Complete storage record":"Complete and continue →":current.gate.rule==="Hold point"||current.consultantHold?"Submit for consultant release":current.stage===7?"Complete storage record":"Complete and continue →"}</button>
 <div id="complete-help" className="hint" role="status" aria-live="polite">{completeReasons.length>0?<><strong>Before you can continue:</strong><ul>{completeReasons.map(reason=><li key={reason}>{reason}</li>)}</ul></>:<p>Ready. Select the button above to save this stage and continue where permitted.</p>}</div>
 </div>
 <details className="more-actions"><summary>Separate evidence and internal-check actions</summary><div className="flow-actions"><button className="secondary" disabled={!!evidenceHelp} aria-describedby="separate-action-help" onClick={()=>act("evidence")}>Record demo evidence</button><button className="secondary" disabled={!!submitHelp} aria-describedby="separate-action-help" onClick={()=>act("submit")}>Submit for internal check</button><button className="secondary" disabled={!!passHelp} aria-describedby="separate-action-help" onClick={()=>act("pass")}>Pass contractor internal check</button></div><div id="separate-action-help" className="hint" role="status">{evidenceHelp&&<p><strong>Record demo evidence:</strong> {evidenceHelp}</p>}{submitHelp&&<p><strong>Submit for internal check:</strong> {submitHelp}</p>}{passHelp&&<p><strong>Pass contractor internal check:</strong> {passHelp}</p>}</div></details>
 </>}{role==="Consultant"&&<ConsultantReview key={`${current.id}-${current.stage}`} element={current} busy={busy} submit={send} notify={setMessage}/>}{current.due&&current.light!=="green"&&<p className="hint">Response target: {stamp(current.due)} ET. Refresh timing in Today to assess overdue reviews. No automatic release.</p>}
        {current.stage===7&&current.light==="green"&&<p className="stage-note green">Journey complete · storage placement passed in this demo.</p>}</section>
        <section className="timeline-section"><h3>Stage discussion & decision history</h3><p className="hint">Saved history · Toronto time. Entries cannot be edited or deleted.</p><div className="event-timeline">{current.events.length ? [...current.events].reverse().map(event=><article key={event.id}><div><span className="badge planned">{event.kind}</span><small>{stamp(event.at)} ET · {event.by?`${event.by} (${event.role})`:event.role}</small></div><strong>{stages[event.stage]}</strong><p>{event.text}</p></article>) : <p className="empty">No events yet. Start with a demonstration evidence summary.</p>}</div></section></div></section>
      </>}
      {view==="Ledger Inbox"&&<><div className="review-intro"><strong>{role} · daily action list</strong><span>Open actions carry forward until addressed. New notifications remain until marked read. Reading does not approve anything.</span><button className="secondary" onClick={load}>Refresh</button></div><div className="detail-grid"><section className="panel"><div className="panel-heading"><h2>Your next actions</h2><span className="count">{tasks.length} elements</span></div>{tasks.length?tasks.map(e=><button key={e.id} className="today-task" onClick={()=>select(e.id)}><div><strong>{e.id} · {stages[e.stage]}</strong><Signal element={e}/></div><p>{taskLabel(e)}</p><small>{e.due&&e.light!=="green"?`${clock && Date.parse(clock)>Date.parse(e.due)?"OVERDUE · ":"Target · "}${stamp(e.due)} ET` : "No active response deadline"}</small></button>):<div className="empty">No review submissions assigned to this role.</div>}<h3>Waiting on the other party</h3>{model.elements.filter(e=>e.submitted&&e.light!=="green"&&nextReviewer(e)!==role).map(e=><button className="today-task" key={e.id} onClick={()=>select(e.id)}>{e.id} · {stages[e.stage]}<p>Awaiting {nextReviewer(e).toLowerCase()} decision</p></button>)}<p className="hint">No background reminders, emails or escalations are sent. Production response targets will need agreed working calendars, named people and backups.</p></section><LedgerInbox notices={inbox} role={role} busy={busy} markRead={markRead} open={id=>{if(id)select(id);else setView("Project controls");}}/></div></>}
      {view==="Project controls"&&<ProjectControls key={role} model={model} role={role} submit={send}/>}
      {view!=="Project controls"&&<p role="status" className="flow-feedback">{message}</p>}<footer><span>ASSET LEDGER / Workflow prototype</span><span>Synthetic evidence · Shared project record</span></footer>
    </main>
  </div>;
}
