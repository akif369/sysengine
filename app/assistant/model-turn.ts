import type { Interaction } from "./interaction";
import type { Row } from "../lib/client";
import { api, ApiError } from "../lib/client";
import { claudeCLI, modelInfo } from "../../shared/models.mjs";

export function inferenceError(error: unknown, model: string) {
  if (error instanceof ApiError) {
    if (model === claudeCLI && error.status === 402)
      return "Claude CLI is out of credits. Check the app limit and Claude billing. No action taken.";
    if (model === claudeCLI && error.status === 429)
      return "Claude CLI is busy or has reached its usage limit. Try again later.";
    if (model === claudeCLI && error.status === 503)
      return "Claude CLI is unavailable. Check the connector and its Claude sign-in.";
    if (error.status === 402)
      return "Claude needs more Anthropic API credits. Ask your administrator to add credits, then retry. No action taken.";
    if (error.status === 422)
      return "Claude declined this request. No action taken.";
    if (error.status === 502)
      return "The model couldn’t interpret this request. Try rephrasing it.";
  }
  return modelInfo[model].provider + " unavailable. No action taken.";
}

// Provider context comes only from the user's messages and model-authored text.
// Local result cards, form contents and confirmations never enter this history.
export type Exchange = { question: string; answer: string };

export function recentExchanges(history: Exchange[]) {
  const turns: Exchange[] = [];
  let remaining = 9500;
  const encoder = new TextEncoder();
  for (const turn of history.slice(-6).reverse()) {
    remaining -= encoder.encode(JSON.stringify(turn)).length;
    if (remaining < 0) break;
    turns.unshift(turn);
  }
  return turns;
}

// Summarize only allowlisted numbers and field labels. Never include names,
// record text, form values, IDs, passwords, or arbitrary tool instructions.
export function toolSummary(plan: Interaction, tool: string) {
  if (plan.mode === "action" || tool === "Chat") return;
  if (plan.issue)
    return {
      tool: tool === "ManualRegistration" ? "Patient" : tool,
      outcome: "blocked",
      issue: plan.issue,
    };
  if (plan.schedule)
    return {
      tool,
      outcome: "matches",
      day: plan.schedule.day,
      booked: plan.schedule.visits.length,
      open: plan.schedule.openCount,
    };
  if (plan.stats) return { tool, outcome: "matches", ...plan.stats };
  if (plan.registration)
    return {
      tool,
      outcome: "missing",
      missing: ["name", "phone", "dob"].filter(
        (field) => !plan.registration.data[field],
      ),
    };
  if (plan.options?.length)
    return { tool, outcome: "choice", count: plan.options.length };
  if (plan.account || plan.draft)
    return {
      tool: tool === "ManualRegistration" ? "Patient" : tool,
      outcome: "draft",
    };
  if (plan.review) return { tool, outcome: "review" };
  if (tool === "CancelRegistration") return { tool, outcome: "cancelled" };
}

export async function inference(payload: Row, signal: AbortSignal) {
  // Retrying an invalid generation is safe because the provider can only propose a tool.
  try {
    return await api("parse", payload, signal);
  } catch (error: any) {
    if (signal.aborted || error?.status !== 502) throw error;
    return api("parse", payload, signal);
  }
}
