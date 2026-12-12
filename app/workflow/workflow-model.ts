export type Role = "Contractor" | "Consultant";
export type Rule = "Record only" | "Team check" | "Consultant review" | "Hold point";
export type Light = "red" | "amber" | "green";
export type Gate = { rule: Rule; hours: number; version: number };
export type Event = { id: number; at: string; role: Role; by?: string; stage: number; text: string; kind: "Comment" | "Question" | "Decision" | "Progress" | "Evidence" };
export type Element = { evidenceVersion: number; id: string; name: string; stage: number; gate: Gate; light: Light; submitted: boolean; question: boolean; questionBy?: Role; contractorPassed: boolean; consultantPassed: boolean; contractorHold: boolean; consultantHold: boolean; note: string; evidence: string; location: string; events: Event[]; due?: string; scope?: Scope };
// The approved scope for an element: what may be done to it, each line pointing to its source
// (sheet, detail or spec clause). Drafted by anyone (by hand or with AI); counts once the consultant confirms it.
export type ScopeLine = { topic: string; requirement: string; ref: string };
export type Scope = { status: "Draft" | "Confirmed"; lines: ScopeLine[]; note: string; draftedBy?: string; draftedRole: Role; draftedAt: string; aiAssisted: boolean; confirmedBy?: string; confirmedAt?: string; copiedFrom?: string };
// Only what needs attention gets a type (and a colour): a Full-Stop or hold, and questions.
// Everything else is plain, so the colours keep their meaning.
export type NoticeType = "stop" | "hold" | "question" | "other";
export type Notice = { id: number; recipient: Role; element: string; text: string; at: string; read: boolean; type?: NoticeType };
// Notifications saved before the type was recorded: matched only on the fixed wording the
// workflow itself writes, never on a person's own text.
export function noticeType(n: Notice): NoticeType {
  if (n.type) return n.type;
  if (/^[^·]+ · (Contractor|Consultant) Full-Stop — /.test(n.text)) return "stop";
  if (/^[^·]+ · Consultant added a current-stage hold point — /.test(n.text)) return "hold";
  return "other";
}
const typeFor: Record<string, NoticeType> = { hold: "stop", "require-review": "hold", question: "question" };
export type Proposal = { id: number; plan: Gate[]; baseVersion: number; reason: string; at: string; by?: string; status: "Pending" | "Approved" | "Rejected"; decision?: string; decidedAt?: string; decidedBy?: string };
export type Review = { evidenceVersion: number; id: number; element: string; stage: number; evidence: string; at: string; status: "Pending" | "Accepted" | "Full-Stop"; decision?: string };
// A general area of concern drawn on the key plan or an area's drawing (box in fractions, 0–1).
// Stays open until someone closes it with a note. Saved states from before flags have none.
export type Flag = { id: number; on: string; box: { x: number; y: number; w: number; h: number }; text: string; role: Role; by?: string; at: string; status: "Open" | "Closed"; closedBy?: string; closedRole?: Role; closedAt?: string; closeNote?: string };
export type Model = { reviews: Review[]; elements: Element[]; plan: Gate[]; version: number; planHistory: string[]; notices: Notice[]; sequence: number; proposals: Proposal[]; flags?: Flag[] };
export const stages = ["Identification", "Removal & salvage", "Piece labelling", "Crating", "Crate labelling", "Transportation", "Offsite receipt", "Storage placement"];
export const criteria = ["Confirm the original ID, condition and drawing location.", "Record the removal method, protection and post-removal condition.", "Confirm the piece label is readable and matches the original ID.", "Record crate ID, contents, packing and protection.", "Verify the external crate label against its contents manifest.", "Record carrier, dispatch condition, destination and custody transfer.", "Record receiving person, arrival condition and any discrepancies.", "Record the exact building, zone, rack/bay and position."];
export function needsConsultant(e: Element): boolean { return e.gate.rule === "Consultant review" || e.gate.rule === "Hold point" || e.consultantHold || e.question && e.questionBy === "Consultant"; }
export function nextReviewer(e: Element): Role { return !e.contractorPassed || e.contractorHold ? "Contractor" : needsConsultant(e) && !e.consultantPassed ? "Consultant" : "Contractor"; }
export function canContinue(e:Element):boolean { return e.submitted && e.contractorPassed && !e.contractorHold && !e.consultantHold && !e.question && (e.gate.rule !== "Hold point" || e.consultantPassed); }
export function lightFor(e: Element): Light {
  if (e.contractorHold || e.consultantHold || e.gate.rule === "Hold point" && e.submitted && e.contractorPassed && !e.consultantPassed) return "red";
  return e.submitted && e.contractorPassed && (!needsConsultant(e) || e.consultantPassed) && !e.question ? "green" : "amber";
}
export function createModel(): Model {
 const plan: Gate[] = stages.map((_,i)=>({rule:i===1||i===5?"Hold point":"Team check",hours:8,version:1}));
 const blank={evidenceVersion:0,question:false,contractorPassed:false,consultantPassed:false,contractorHold:false,consultantHold:false};
 const elements: Element[]=[
  {...blank,id:"GY-192",name:"Carved limestone cornice",stage:1,gate:{...plan[1]},light:"red",submitted:true,contractorPassed:true,consultantHold:true,note:"Contractor internal check complete. Consultant release required for lifting support.",evidence:"Synthetic evidence summary: original ID verified; existing crack noted; padded lifting support proposed. No actual photographs attached.",location:"West elevation · Bay 04",events:[{id:1,at:"2026-11-01T13:00:00Z",role:"Contractor",stage:1,kind:"Decision",text:"Demo contractor internal check passed; submitted for consultant hold release."}],due:"2026-11-01T21:00:00Z"},
  {...blank,id:"JW-582",name:"Limestone window surround",stage:3,gate:{...plan[3]},light:"amber",submitted:false,question:true,questionBy:"Consultant",note:"Does this packing support the exposed corner?",evidence:"",location:"Repair Bay · Rack 03",events:[{id:2,at:"2026-11-01T13:10:00Z",role:"Consultant",stage:3,kind:"Question",text:"Please describe the proposed corner protection before crating."}]},
  {...blank,id:"UB-038",name:"Green marble entrance panel",stage:4,gate:{...plan[4]},light:"green",submitted:true,contractorPassed:true,note:"Demo contractor internal check: crate label and manifest match.",evidence:"Synthetic check: Crate 12 label matches UB-038 on the demo manifest.",location:"Crate 12 · Indoor store",events:[{id:3,at:"2026-11-01T13:15:00Z",role:"Contractor",stage:4,kind:"Decision",text:"Demo internal check passed: crate label verified; no consultant approval required by this stage plan."}]},
  {...blank,id:"HY-142",name:"Limestone parapet coping",stage:0,gate:{...plan[0]},light:"amber",submitted:false,note:"",evidence:"",location:"East elevation · Parapet E-12",events:[]},
 ];
 return {elements,plan,reviews:[],version:1,proposals:[],planHistory:["Version 1 · illustrative consultant oversight plan. No real delegated authority or contractual agreement is recorded."],notices:[{id:4,recipient:"Consultant",element:"GY-192",text:"Internal check complete; removal hold awaits your release.",at:"2026-11-01T13:00:00Z",read:false,type:"hold"},{id:5,recipient:"Contractor",element:"JW-582",text:"New consultant question about corner protection.",at:"2026-11-01T13:10:00Z",read:false,type:"question"},{id:6,recipient:"Contractor",element:"UB-038",text:"Crate labelling passed. Start the next stage when ready.",at:"2026-11-01T13:15:00Z",read:false,type:"other"}],sequence:7};
}
export const actionTypes = ["evidence","comment","question","submit","pass","hold","advance","complete","require-review"] as const;
// `by` names the signed-in person who acted; it is recorded on the event history.
export type Action = { confirmed?: boolean; type:typeof actionTypes[number]; id:string; role:Role; by?:string; text:string; at:string; location?:string };
export function transition(model:Model, action:Action):Model {
 if(!actionTypes.includes(action.type))throw new Error("Unknown action.");
 if(action.type==="complete") {
  if(action.role!=="Contractor")throw new Error("Only the contractor records field completion.");
  const original=model.elements.find(e=>e.id===action.id);
  if(!original)throw new Error("Element not found.");
  if(!action.confirmed)throw new Error("Confirm the stage checklist first.");
  if(!action.text.trim())throw new Error("Describe the evidence and completed check.");
  if(original.contractorHold || original.question)throw new Error("Resolve the open question or Full-Stop using the review actions before continuing.");
  let next=model;
  if(!original.submitted) {
   next=transition(next,{...action,type:"evidence"});
   next=transition(next,{...action,type:"submit"});
  }
  const prepared=next.elements.find(e=>e.id===action.id)!;
  if(!prepared.contractorPassed)next=transition(next,{...action,type:"pass"});
  const checked=next.elements.find(e=>e.id===action.id)!;
  if(canContinue(checked)&&checked.stage<7)next=transition(next,{...action,type:"advance"});
  return next;
 }
 const element=model.elements.find(e=>e.id===action.id);
 if(!element) throw new Error("Element not found.");
 const e:Element={...element,gate:{...element.gate},events:[...element.events]};
 const text=action.text.trim();
 let eventText=text,kind:Event["kind"]="Comment",recipient:Role=action.role==="Contractor"?"Consultant":"Contractor";
 if(["evidence","comment","question","pass","hold","require-review"].includes(action.type)&&!text)throw new Error("Add a note before continuing.");
 if(["evidence","submit","advance"].includes(action.type)&&action.role!=="Contractor")throw new Error("Switch to the contractor simulation for field actions.");
 if(action.type==="require-review") {
  if(action.role!=="Consultant")throw new Error("Only the consultant can add a current-stage approval requirement.");
  e.gate={...e.gate,rule:"Hold point"};e.consultantHold=true;e.consultantPassed=false;e.note=text;kind="Decision";recipient="Contractor";
  eventText=`Consultant added a current-stage hold point — ${text}. Existing contractor evidence/check retained.`;
 }
 if(action.type==="evidence") {
  if(e.submitted||e.light==="green")throw new Error("Submitted evidence is frozen. Place a Full-Stop before revising it.");
  e.evidence=text;e.evidenceVersion++;e.contractorPassed=false;e.consultantPassed=false;kind="Evidence";eventText=`Demo evidence summary recorded: ${text}`;
 }
 if(action.type==="question") {
  // A question from either party invalidates the green light; consultant questions require a consultant response.
  e.question=true;
  if(e.questionBy!=="Consultant"||action.role==="Consultant")e.questionBy=action.role;
  if(action.role==="Consultant")e.consultantPassed=false;else e.contractorPassed=false;
  e.note=text;kind="Question";
 }
 if(action.type==="submit") {
  if(!e.evidence.trim())throw new Error("Record a demonstration evidence summary first.");
  if(e.submitted||e.light==="green")throw new Error("This stage is already submitted or passed.");
  e.submitted=true;e.contractorPassed=e.gate.rule==="Record only"&&!e.contractorHold&&!e.question;
  e.due=new Date(Date.parse(action.at)+e.gate.hours*3600000).toISOString();kind="Progress";
  e.note=e.contractorPassed?"Record-only evidence submitted.":"Evidence submitted; contractor internal check required.";
  eventText=`Evidence submitted under plan v${e.gate.version}: ${e.gate.rule}.`;recipient=nextReviewer(e);
 }
 if(action.type==="pass") {
  if(!e.submitted||!e.evidence.trim())throw new Error("Evidence must be submitted before a pass.");
  if(action.role==="Contractor") {
   if(e.contractorPassed&&!e.contractorHold&&!(e.question&&e.questionBy==="Contractor"))throw new Error("Internal check already passed. A contractor cannot release consultant approval or holds.");
   e.contractorPassed=true;e.contractorHold=false;
   if(e.questionBy==="Contractor"){e.question=false;e.questionBy=undefined;}
   eventText=`Contractor internal check passed — ${text}`;
   recipient=needsConsultant(e)?"Consultant":"Contractor";
  } else {
   if(!e.contractorPassed||e.contractorHold)throw new Error("Contractor internal check must pass before consultant release.");
   if(!needsConsultant(e))throw new Error("This stage has no consultant approval requirement or consultant issue.");
   if(e.consultantPassed&&!e.consultantHold&&!e.question)throw new Error("Consultant approval already recorded.");
   e.consultantPassed=true;e.consultantHold=false;
   if(e.questionBy==="Consultant"){e.question=false;e.questionBy=undefined;}
   eventText=`Consultant approval / hold release — ${text}`;recipient="Contractor";
  }
  e.note=text;kind="Decision";
  if(nextReviewer(e)==="Consultant"&&action.role==="Contractor")e.due=new Date(Date.parse(action.at)+e.gate.hours*3600000).toISOString();
 }
 if(action.type==="hold") {
  if(action.role==="Consultant")e.consultantHold=true;else e.contractorHold=true;
  e.submitted=false;e.contractorPassed=false;e.consultantPassed=false;e.due=undefined;
  e.note=text;kind="Decision";recipient="Contractor";eventText=`${action.role} Full-Stop — ${text}. Evidence must be resubmitted and both required checks repeated.`;
 }
 if(action.type==="advance") {
  if(!canContinue(e))throw new Error("All required checks must pass and questions and holds must be resolved before advancing.");
  if(e.stage===stages.length-1)throw new Error("This demonstration journey is complete.");
  if(!action.location?.trim())throw new Error("Record the next working location before advancing.");
  e.stage++;e.gate={...model.plan[e.stage]};e.submitted=false;e.question=false;e.questionBy=undefined;e.contractorPassed=false;e.consultantPassed=false;e.contractorHold=false;e.consultantHold=false;e.evidence="";e.evidenceVersion=0;e.note="";e.due=undefined;e.location=action.location.trim();kind="Progress";recipient="Contractor";
  eventText=`Started ${stages[e.stage]} at ${e.location}; plan v${e.gate.version}. New evidence and checks required.`;
 }
 e.light=lightFor(e);
 e.events.push({id:model.sequence,at:action.at,role:action.role,by:action.by,stage:e.stage,kind,text:eventText});
 let reviews=model.reviews;
 if(action.type==="pass"&&action.role==="Contractor"&&e.gate.rule==="Consultant review") {
  reviews=[...reviews,{evidenceVersion:e.evidenceVersion,id:model.sequence,element:e.id,stage:e.stage,evidence:e.evidence,at:action.at,status:"Pending"}];
 }
 if(action.type==="pass"&&action.role==="Consultant")reviews=reviews.map(r=>r.element===e.id&&r.stage===e.stage&&r.status==="Pending"?{...r,status:"Accepted",decision:text}:r);
 return {...model,reviews,elements:model.elements.map(x=>x.id===e.id?e:x),sequence:model.sequence+2,notices:[{id:model.sequence+1,recipient,element:e.id,text:`${stages[e.stage]} · ${eventText}`,at:action.at,read:false,type:typeFor[action.type]??"other"},...model.notices]};
}
function validatePlan(plan:Gate[],reason:string) {
 if(!reason.trim())throw new Error("A reason is required.");
 if(plan.length!==stages.length||plan.some(g=>!["Record only","Team check","Consultant review","Hold point"].includes(g.rule)||!Number.isFinite(g.hours)||g.hours<1||g.hours>168))throw new Error("Use valid stage requirements and targets between 1 and 168 elapsed hours.");
}
export function revisePlan(model:Model,plan:Gate[],reason:string,role:Role,at:string,by?:string):Model {
 if(role!=="Consultant")throw new Error("Only the consultant can authorize oversight changes on behalf of the client. Contractors submit change requests.");
 validatePlan(plan,reason);
 const version=model.version+1;
 return {...model,version,plan:plan.map(g=>({rule:g.rule,hours:g.hours,version})),planHistory:[`${at} · Version ${version} · Consultant authorization${by?` by ${by}`:""}: ${reason.trim()}. Subsequent stage starts only; existing checks and holds retained.`,...model.planHistory],sequence:model.sequence+1,notices:[{id:model.sequence,recipient:"Contractor",element:"",type:"other",text:`Consultant published oversight plan v${version}: ${reason.trim()}. Current holds unchanged.`,at,read:false},...model.notices]};
}
export function proposePlan(model:Model,plan:Gate[],reason:string,role:Role,at:string,by?:string):Model {
 if(role!=="Contractor")throw new Error("Change requests are submitted by the contractor.");
 validatePlan(plan,reason);
 if(model.proposals.some(p=>p.status==="Pending"))throw new Error("A change request is already awaiting consultant decision.");
 return {...model,sequence:model.sequence+2,proposals:[{id:model.sequence,plan:plan.map(g=>({...g})),baseVersion:model.version,reason:reason.trim(),at,by,status:"Pending"},...model.proposals],notices:[{id:model.sequence+1,recipient:"Consultant",element:"",type:"other",text:`Contractor requests an oversight change: ${reason.trim()}`,at,read:false},...model.notices]};
}
export function decideProposal(model:Model,id:number,approve:boolean,reason:string,role:Role,at:string,by?:string):Model {
 if(role!=="Consultant")throw new Error("Only the consultant can decide an oversight change request.");
 const proposal=model.proposals.find(p=>p.id===id);
 if(!proposal||proposal.status!=="Pending")throw new Error("This request is no longer pending.");
 if(!reason.trim())throw new Error("Record the consultant decision reason.");
 if(approve&&proposal.baseVersion!==model.version)throw new Error("The plan changed since this request. Reject it and ask for a new request against the current version.");
 const next=approve?revisePlan(model,proposal.plan,`Contractor request: ${proposal.reason}. Decision: ${reason}`,role,at,by):model;
 return {...next,sequence:next.sequence+1,proposals:next.proposals.map(p=>p.id===id?{...p,status:approve?"Approved":"Rejected",decision:reason.trim(),decidedAt:at,decidedBy:by}:p),notices:[{id:next.sequence,recipient:"Contractor",element:"",type:"other",text:`Oversight change request ${approve?"approved":"rejected"}: ${reason.trim()}`,at,read:false},...next.notices]};
}

export function decideReview(model:Model,id:number,accept:boolean,reason:string,role:Role,at:string,by?:string):Model {
 if(role!=="Consultant")throw new Error("Only the consultant can decide a review.");
 if(!reason.trim())throw new Error("Add a review decision reason.");
 const review=model.reviews.find(r=>r.id===id);
 if(!review||review.status!=="Pending")throw new Error("Review is no longer pending.");
 const current=model.elements.find(e=>e.id===review.element)!;
 let next=model;
 if(!accept)next=transition(model,{id:review.element,type:"hold",role,by,text:`Issue in ${stages[review.stage]} review: ${reason}`,at});
 else if(current.stage===review.stage&&current.evidenceVersion===review.evidenceVersion&&current.gate.rule==="Consultant review"&&!current.consultantHold&&!current.contractorHold&&current.submitted&&current.contractorPassed)next=transition(model,{id:review.element,type:"pass",role,by,text:reason,at});
 else {
  const event:Event={id:model.sequence,at,role,by,stage:review.stage,kind:"Decision",text:`Earlier-stage evidence review accepted — ${reason}. Current-stage approval unchanged.`};
  next={...model,elements:model.elements.map(e=>e.id===review.element?{...e,events:[...e.events,event]}:e),sequence:model.sequence+2,notices:[{id:model.sequence+1,element:review.element,recipient:"Contractor",at,read:false,type:"other",text:`${stages[review.stage]} review accepted: ${reason}`},...model.notices]};
 }
 return {...next,reviews:next.reviews.map(r=>r.id===id?{...r,status:accept?"Accepted":"Full-Stop",decision:reason.trim()}:r)};
}

// Registers a new element (e.g. tagged on a drawing). It starts at Identification under the
// current plan. Element IDs are permanent and unique, ignoring case.
export function addElement(model:Model,element:{id:string;name:string;location:string},role:Role,at:string,by?:string):Model {
 const id=element.id.trim().toUpperCase(),name=element.name.trim(),location=element.location.trim();
 if(!/^[A-Z0-9][A-Z0-9-]{0,39}$/.test(id))throw new Error("Element number: letters, numbers and dashes, up to 40 characters.");
 if(model.elements.some(e=>e.id.toUpperCase()===id))throw new Error(`${id} already exists. Element numbers are never reused.`);
 if(!name||name.length>120)throw new Error("Describe the element (up to 120 characters).");
 if(location.length>120)throw new Error("Location is too long (up to 120 characters).");
 const e:Element={evidenceVersion:0,id,name,stage:0,gate:{...model.plan[0]},light:"amber",submitted:false,question:false,contractorPassed:false,consultantPassed:false,contractorHold:false,consultantHold:false,note:"",evidence:"",location,events:[{id:model.sequence,at,role,by,stage:0,kind:"Progress",text:`Element ${id} registered: ${name}${location?` at ${location}`:""}.`}]};
 return {...model,elements:[...model.elements,e],sequence:model.sequence+1};
}

const otherRole=(role:Role):Role=>role==="Contractor"?"Consultant":"Contractor";

// Flags a general area of concern on the key plan ("plan") or an area's drawing (its code).
// The other side is notified, as a Full-Stop-level (red) notification.
export function raiseFlag(model:Model,flag:{on:string;box:Flag["box"];text:string},role:Role,at:string,by?:string):Model {
 const text=flag.text.trim();
 if(!text)throw new Error("Say what the concern is.");
 if(!/^(PLAN|[A-Z0-9]{1,6}(-[A-Z0-9]{1,6})?)$/.test(flag.on))throw new Error("Flag must be on the key plan or an area.");
 const b=flag.box,ok=(v:number)=>Number.isFinite(v)&&v>=0&&v<=1;
 if(![b.x,b.y,b.w,b.h].every(ok)||b.w<0.005||b.h<0.005||b.x+b.w>1.0001||b.y+b.h>1.0001)throw new Error("Draw the flag inside the drawing.");
 const f:Flag={id:model.sequence,on:flag.on,box:b,text,role,by,at,status:"Open"};
 const where=flag.on==="PLAN"?"Key plan":`Area ${flag.on}`;
 return {...model,flags:[...(model.flags??[]),f],sequence:model.sequence+2,notices:[{id:model.sequence+1,recipient:otherRole(role),element:"",type:"stop",text:`${where} · ${role} flagged an area of concern — ${text}`,at,read:false},...model.notices]};
}

// Closes an open flag with a note; the side that raised it is told.
export function closeFlag(model:Model,id:number,note:string,role:Role,at:string,by?:string):Model {
 const f=(model.flags??[]).find(x=>x.id===id);
 if(!f||f.status!=="Open")throw new Error("This flag is no longer open.");
 if(f.role==="Consultant"&&role!=="Consultant")throw new Error("The consultant raised this flag. Only the consultant can close it.");
 if(!note.trim())throw new Error("Say how the concern was dealt with.");
 const where=f.on==="PLAN"?"Key plan":`Area ${f.on}`;
 return {...model,sequence:model.sequence+1,flags:(model.flags??[]).map(x=>x.id===id?{...x,status:"Closed",closedBy:by,closedRole:role,closedAt:at,closeNote:note.trim()}:x),notices:[{id:model.sequence,recipient:f.role,element:"",type:"other",text:`${where} · Flag closed by ${role.toLowerCase()} — ${note.trim()}`,at,read:false},...model.notices]};
}

// Registers several elements in one change (e.g. panels read from a drawing). All or nothing.
export function addElements(model:Model,elements:{id:string;name:string;location:string}[],role:Role,at:string,by?:string):Model {
 if(!elements.length)throw new Error("Choose at least one element.");
 if(elements.length>500)throw new Error("Register up to 500 elements at a time.");
 return elements.reduce((m,e)=>addElement(m,e,role,at,by),model);
}

// Saves a scope card as a draft (replacing any earlier one). A change to a confirmed card makes it
// a draft again, and the consultant is asked to confirm it.
export function setScope(model:Model,id:string,card:{lines:ScopeLine[];note:string;aiAssisted:boolean},role:Role,at:string,by?:string):Model {
 const e=model.elements.find(x=>x.id===id);
 if(!e)throw new Error("Element not found.");
 const lines=card.lines.map(l=>({topic:l.topic.trim(),requirement:l.requirement.trim(),ref:l.ref.trim()})).filter(l=>l.requirement);
 if(!lines.length)throw new Error("Add at least one scope line.");
 if(lines.length>40)throw new Error("Keep the scope to 40 lines or fewer.");
 const scope:Scope={status:"Draft",lines,note:card.note.trim(),draftedBy:by,draftedRole:role,draftedAt:at,aiAssisted:card.aiAssisted};
 const was=e.scope?.status;
 const text=`Scope card ${was?"revised":"drafted"}${card.aiAssisted?" with AI assistance":""} (${lines.length} line${lines.length===1?"":"s"}); awaiting consultant confirmation.`;
 const next={...model,sequence:model.sequence+1,elements:model.elements.map(x=>x.id===id?{...x,scope,events:[...x.events,{id:model.sequence,at,role,by,stage:x.stage,kind:"Comment" as const,text}]}:x)};
 return role==="Consultant"?next:{...next,sequence:next.sequence+1,notices:[{id:next.sequence,recipient:"Consultant",element:id,type:"question",text:`${stages[e.stage]} · Scope card to confirm — ${text}`,at,read:false},...next.notices]};
}

// Copy one element's scope card to similar elements (same detail, same area, same panel type).
// The copies are drafts the consultant confirms, unless the consultant copies a confirmed card:
// then the copies are confirmed too. A contractor cannot overwrite a confirmed card.
export function copyScope(model:Model,from:string,targets:string[],role:Role,at:string,by?:string):Model {
 const src=model.elements.find(x=>x.id===from);
 if(!src?.scope)throw new Error("There is no scope card to copy.");
 const ids=[...new Set(targets)].filter(id=>id!==from);
 if(!ids.length)throw new Error("Choose at least one element to copy to.");
 if(ids.length>500)throw new Error("Copy to 500 elements or fewer at a time.");
 const missing=ids.filter(id=>!model.elements.some(x=>x.id===id));
 if(missing.length)throw new Error(`Element not found: ${missing.slice(0,5).join(", ")}.`);
 const locked=ids.filter(id=>model.elements.find(x=>x.id===id)!.scope?.status==="Confirmed");
 if(role==="Contractor"&&locked.length)throw new Error(`${locked.slice(0,5).join(", ")}${locked.length>5?` and ${locked.length-5} more`:""} already ${locked.length===1?"has a":"have"} confirmed scope. Ask the consultant to change ${locked.length===1?"it":"them"}.`);
 const confirmed=role==="Consultant"&&src.scope.status==="Confirmed";
 const scope:Scope={status:confirmed?"Confirmed":"Draft",lines:src.scope.lines.map(l=>({...l})),note:src.scope.note,draftedBy:by,draftedRole:role,draftedAt:at,aiAssisted:src.scope.aiAssisted,copiedFrom:from,...(confirmed?{confirmedBy:by,confirmedAt:at}:{})};
 const set=new Set(ids);
 let seq=model.sequence;
 const elements=model.elements.map(x=>{
  if(!set.has(x.id))return x;
  const text=`Scope card copied from ${from}${confirmed?" and confirmed by the consultant":"; awaiting consultant confirmation"}.`;
  return {...x,scope,events:[...x.events,{id:seq++,at,role,by,stage:x.stage,kind:(confirmed?"Decision":"Comment") as "Decision"|"Comment",text}]};
 });
 const list=`${ids.slice(0,8).join(", ")}${ids.length>8?` and ${ids.length-8} more`:""}`;
 const notice={id:seq++,recipient:(role==="Consultant"?"Contractor":"Consultant") as Role,element:from,type:(confirmed?"other":"question") as NoticeType,text:confirmed?`Scope from ${from} confirmed on ${ids.length} element${ids.length===1?"":"s"}: ${list}.`:`Scope from ${from} copied to ${ids.length} element${ids.length===1?"":"s"} to confirm: ${list}.`,at,read:false};
 const notices=role==="Consultant"&&!confirmed?model.notices:[notice,...model.notices];
 return {...model,sequence:seq,elements,notices};
}

// The consultant confirms several draft cards at once, e.g. every copy of one card.
export function confirmScopes(model:Model,ids:string[],role:Role,at:string,by?:string):Model {
 if(role!=="Consultant")throw new Error("Only the consultant can confirm the scope.");
 const list=[...new Set(ids)];
 if(!list.length)throw new Error("Choose at least one element.");
 if(list.length>500)throw new Error("Confirm 500 elements or fewer at a time.");
 for(const id of list){const e=model.elements.find(x=>x.id===id);if(!e?.scope)throw new Error(`${id} has no scope card to confirm.`);if(e.scope.status==="Confirmed")throw new Error(`${id} is already confirmed.`);}
 const set=new Set(list);
 let seq=model.sequence;
 const elements=model.elements.map(x=>set.has(x.id)?{...x,scope:{...x.scope!,status:"Confirmed" as const,confirmedBy:by,confirmedAt:at},events:[...x.events,{id:seq++,at,role,by,stage:x.stage,kind:"Decision" as const,text:"Scope card confirmed by the consultant."}]}:x);
 const shown=`${list.slice(0,8).join(", ")}${list.length>8?` and ${list.length-8} more`:""}`;
 return {...model,sequence:seq+1,elements,notices:[{id:seq,recipient:"Contractor",element:list[0],type:"other",text:`Scope confirmed on ${list.length} element${list.length===1?"":"s"}: ${shown}. Work on them is now checked against it.`,at,read:false},...model.notices]};
}

// The consultant confirms the draft scope card; from then on work is checked against it.
export function confirmScope(model:Model,id:string,role:Role,at:string,by?:string):Model {
 if(role!=="Consultant")throw new Error("Only the consultant can confirm the scope.");
 const e=model.elements.find(x=>x.id===id);
 if(!e?.scope)throw new Error("There is no scope card to confirm.");
 if(e.scope.status==="Confirmed")throw new Error("The scope is already confirmed.");
 return {...model,sequence:model.sequence+2,elements:model.elements.map(x=>x.id===id?{...x,scope:{...x.scope!,status:"Confirmed",confirmedBy:by,confirmedAt:at},events:[...x.events,{id:model.sequence,at,role,by,stage:x.stage,kind:"Decision" as const,text:"Scope card confirmed by the consultant."}]}:x),notices:[{id:model.sequence+1,recipient:"Contractor",element:id,type:"other",text:`${stages[e.stage]} · Scope confirmed — work on ${id} is now checked against it.`,at,read:false},...model.notices]};
}
