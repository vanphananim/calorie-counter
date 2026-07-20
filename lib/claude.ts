import Anthropic from "@anthropic-ai/sdk";
import { MODELS } from "./types";

const ALLOWED = new Set(MODELS.map((m) => m.id));
const FALLBACK_MODEL = "claude-opus-4-8";

export function pickModel(requested: unknown): string {
  return typeof requested === "string" && ALLOWED.has(requested)
    ? requested
    : FALLBACK_MODEL;
}

/** Lazily construct the client so a missing key surfaces as a clean error, not a crash at import. */
export function getClient(): Anthropic {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new Error(
      "ANTHROPIC_API_KEY is not set on the server. Copy .env.local.example to .env.local and add your key."
    );
  }
  return new Anthropic({ apiKey });
}

/** Concatenate all text blocks from a Messages API response. */
export function textOf(message: Anthropic.Message): string {
  return message.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n");
}

/** Defensively pull the first JSON object out of a model response. */
export function extractJSON<T = unknown>(text: string): T | null {
  if (!text) return null;
  let t = text.trim();
  t = t.replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
  const a = t.indexOf("{");
  const b = t.lastIndexOf("}");
  if (a === -1 || b === -1 || b < a) return null;
  try {
    return JSON.parse(t.slice(a, b + 1)) as T;
  } catch {
    return null;
  }
}
