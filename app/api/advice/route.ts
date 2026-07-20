import { NextResponse } from "next/server";
import { getClient, pickModel, textOf } from "@/lib/claude";
import type { Goals } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 60;

const SYSTEM =
  "You are a friendly, practical nutrition coach. Give concise, specific, actionable advice based on " +
  "the user's logged intake versus their goals. Use short markdown: a one-line summary, then 3-5 bullet " +
  "points, then one encouraging closing line. Be concrete about foods and macros. Do NOT give medical " +
  "advice or discuss medical conditions; keep it general wellness.";

export async function POST(req: Request) {
  let body: { summary?: string; goals?: Goals; model?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const summary = (body.summary || "").trim();
  const g = body.goals;
  if (!summary) {
    return NextResponse.json(
      { error: "Log a few meals first, then ask for advice." },
      { status: 400 }
    );
  }
  const goalLine = g
    ? `My daily goals: ${g.calories} kcal, ${g.protein}g protein, ${g.carbs}g carbs, ${g.fat}g fat.`
    : "No specific goals set.";

  try {
    const client = getClient();
    const message = await client.messages.create({
      model: pickModel(body.model),
      max_tokens: 1024,
      system: SYSTEM,
      messages: [
        {
          role: "user",
          content: [
            {
              type: "text",
              text:
                `${goalLine}\n\nMy recent daily intake:\n${summary}\n\n` +
                "Give me personalized advice to hit my goals.",
            },
          ],
        },
      ],
    });

    const text = textOf(message).trim();
    if (!text) {
      return NextResponse.json({ error: "No advice was generated. Try again." }, { status: 502 });
    }
    return NextResponse.json({ text });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Advice request failed.";
    const status = /api key|ANTHROPIC_API_KEY|401|403/i.test(msg) ? 500 : 502;
    return NextResponse.json({ error: msg }, { status });
  }
}
