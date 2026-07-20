import { NextResponse } from "next/server";
import { getClient, pickModel, textOf, extractJSON } from "@/lib/claude";
import type { Analysis } from "@/lib/types";

export const runtime = "nodejs";
// Food photos can be a few hundred KB of base64 — allow a roomy body.
export const maxDuration = 60;

const SYSTEM =
  "You are a nutrition estimator. Given a photo of food, identify the items and estimate nutrition. " +
  "Respond with ONLY a JSON object, no prose, no markdown fences. Schema: " +
  '{"name": string, "items": [{"name": string, "quantity": string, "calories": number, ' +
  '"protein_g": number, "carbs_g": number, "fat_g": number}], ' +
  '"totals": {"calories": number, "protein_g": number, "carbs_g": number, "fat_g": number}, ' +
  '"confidence": "low"|"medium"|"high", "notes": string}. ' +
  "Estimate realistic portion sizes from visual cues. If the image is not food, set name to " +
  '"Not food" and all numbers to 0.';

const ALLOWED_MEDIA = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

export async function POST(req: Request) {
  let body: {
    imageBase64?: string;
    mediaType?: string;
    model?: string;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const { imageBase64, mediaType, model } = body;
  if (!imageBase64 || typeof imageBase64 !== "string") {
    return NextResponse.json({ error: "Missing image data." }, { status: 400 });
  }
  const media = ALLOWED_MEDIA.has(mediaType || "") ? (mediaType as string) : "image/jpeg";

  try {
    const client = getClient();
    const message = await client.messages.create({
      model: pickModel(model),
      max_tokens: 1024,
      system: SYSTEM,
      messages: [
        {
          role: "user",
          content: [
            {
              type: "image",
              source: {
                type: "base64",
                media_type: media as "image/jpeg" | "image/png" | "image/webp" | "image/gif",
                data: imageBase64,
              },
            },
            {
              type: "text",
              text: "Analyze this meal and return the JSON described in the system prompt.",
            },
          ],
        },
      ],
    });

    const data = extractJSON<Analysis>(textOf(message));
    if (!data || typeof data !== "object") {
      return NextResponse.json(
        { error: "Couldn't read the estimate. Try another photo or enter it manually." },
        { status: 502 }
      );
    }
    return NextResponse.json(data);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Analysis failed.";
    // 401/403 => key problem; surface a helpful status.
    const status = /api key|ANTHROPIC_API_KEY|401|403/i.test(msg) ? 500 : 502;
    return NextResponse.json({ error: msg }, { status });
  }
}
