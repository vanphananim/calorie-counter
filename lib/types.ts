export type MacroKey = "calories" | "protein" | "carbs" | "fat";

export interface Item {
  name: string;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
}

export interface Totals {
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
}

/** Shape returned by /api/analyze (Claude's estimate). */
export interface Analysis {
  name: string;
  items: Item[];
  totals: Totals;
  confidence: "low" | "medium" | "high" | string;
  notes: string;
}

export interface LogEntry {
  id: string;
  ts: number;
  dateKey: string; // YYYY-MM-DD (local)
  time: string;
  name: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  note: string;
  items: Item[];
  thumb: string | null; // small base64 data URL, or null for manual entries
}

export interface Goals {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
}

export interface Settings {
  model: string;
}

export interface AdviceCache {
  ts: number;
  text: string;
}

/** Models the server will accept. Keep in sync with app/api/*/route.ts. */
export const MODELS: { id: string; label: string }[] = [
  { id: "claude-opus-4-8", label: "Opus 4.8 — most accurate (recommended)" },
  { id: "claude-sonnet-5", label: "Sonnet 5 — balanced, cheaper" },
  { id: "claude-haiku-4-5", label: "Haiku 4.5 — fastest & cheapest" },
];

export const DEFAULT_GOALS: Goals = {
  calories: 2000,
  protein: 130,
  carbs: 220,
  fat: 65,
};

export const DEFAULT_SETTINGS: Settings = {
  model: "claude-opus-4-8",
};
