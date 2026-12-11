import { getSql } from "@/lib/db";
import type { Member } from "@/lib/auth/roles";

// AI for scope cards and scope checks. Off until a project switches it on (documents are sent to
// the AI provider), with a monthly spending cap. Needs ANTHROPIC_API_KEY on the server.
export const aiModel = process.env.AI_MODEL || "claude-sonnet-5-5";
// US$ per million tokens (input, output) for the default model; override if the model changes.
const priceIn = Number(process.env.AI_PRICE_IN_PER_MTOK || 2);
const priceOut = Number(process.env.AI_PRICE_OUT_PER_MTOK || 10);

export type AiSettings = { enabled: boolean; monthlyCapUsd: number; enabledBy?: string; enabledRole?: string };
export const defaultAiSettings: AiSettings = { enabled: false, monthlyCapUsd: 50 };

export class AiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export const aiKeySet = () => !!process.env.ANTHROPIC_API_KEY;

export async function aiSettings(): Promise<AiSettings> {
  const rows = (await getSql()`SELECT value FROM project_settings WHERE key = 'ai'`) as { value: AiSettings }[];
  return { ...defaultAiSettings, ...(rows[0]?.value ?? {}) };
}

export async function spentThisMonth(): Promise<number> {
  const rows = (await getSql()`SELECT COALESCE(SUM(cost_usd), 0)::float8 AS spent FROM ai_usage WHERE at >= date_trunc('month', now())`) as { spent: number }[];
  return rows[0]?.spent ?? 0;
}

export const costOf = (inputTokens: number, outputTokens: number) => (inputTokens * priceIn + outputTokens * priceOut) / 1_000_000;

// Sends one request to the AI and records its cost. Refuses if AI is off, not set up, or over the cap.
export async function askAi(who: Member, purpose: string, elementId: string | null, system: string, user: string, maxTokens = 4000): Promise<string> {
  if (!aiKeySet()) throw new AiError("AI isn't set up on this site yet (no API key).", 503);
  const settings = await aiSettings();
  if (!settings.enabled) throw new AiError("AI is switched off for this project. Turn it on under Project settings if the client allows documents to be sent to the AI provider.", 403);
  const spent = await spentThisMonth();
  if (spent >= settings.monthlyCapUsd) throw new AiError(`This month's AI budget (US$${settings.monthlyCapUsd}) is used up. Raise it under Project settings or wait until next month.`, 402);
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": process.env.ANTHROPIC_API_KEY!, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model: aiModel, max_tokens: maxTokens, system, messages: [{ role: "user", content: user }] }),
  }).catch(() => null);
  if (!res) throw new AiError("Couldn't reach the AI service. Try again.", 503);
  const body = (await res.json().catch(() => ({}))) as { content?: { type: string; text?: string }[]; usage?: { input_tokens?: number; output_tokens?: number }; error?: { message?: string } };
  if (!res.ok) throw new AiError(res.status === 401 ? "The AI key was refused. Check ANTHROPIC_API_KEY in Vercel." : `The AI service answered ${res.status}${body.error?.message ? `: ${body.error.message}` : ""}.`, 502);
  const input = body.usage?.input_tokens ?? 0, output = body.usage?.output_tokens ?? 0;
  await getSql()`
    INSERT INTO ai_usage (purpose, element_id, user_id, user_name, role, model, input_tokens, output_tokens, cost_usd)
    VALUES (${purpose}, ${elementId}, ${who.userId}, ${who.name}, ${who.role}, ${aiModel}, ${input}, ${output}, ${costOf(input, output)})`;
  return (body.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("");
}

// The JSON object in an AI answer (it may add a sentence around it).
export function jsonFrom(text: string): unknown {
  const start = text.indexOf("{"), end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new AiError("The AI answer couldn't be read. Try again.", 502);
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    throw new AiError("The AI answer couldn't be read. Try again.", 502);
  }
}
