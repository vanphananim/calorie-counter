import type { LogEntry, Totals } from "./types";

export const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : parseFloat(String(v));
  return isFinite(n) ? n : 0;
};

export const round = (n: unknown): number => Math.round(num(n));

export const uid = (): string =>
  Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/** Local YYYY-MM-DD (not UTC), so "today" matches the user's clock. */
export function dateKey(d: Date = new Date()): string {
  const x = new Date(d);
  x.setMinutes(x.getMinutes() - x.getTimezoneOffset());
  return x.toISOString().slice(0, 10);
}

export const todayKey = (): string => dateKey();

export interface DayTotals {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
}

export function sumForDay(logs: LogEntry[], key: string): DayTotals {
  return logs
    .filter((l) => l.dateKey === key)
    .reduce<DayTotals>(
      (a, l) => {
        a.calories += num(l.calories);
        a.protein += num(l.protein);
        a.carbs += num(l.carbs);
        a.fat += num(l.fat);
        return a;
      },
      { calories: 0, protein: 0, carbs: 0, fat: 0 }
    );
}

/** Sum a set of editable items into totals (used by the review editor). */
export function sumItems(
  items: { calories: unknown; protein_g: unknown; carbs_g: unknown; fat_g: unknown }[]
): Totals {
  return items.reduce<Totals>(
    (a, it) => {
      a.calories += num(it.calories);
      a.protein_g += num(it.protein_g);
      a.carbs_g += num(it.carbs_g);
      a.fat_g += num(it.fat_g);
      return a;
    },
    { calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0 }
  );
}

/** Minimal markdown -> HTML for the advice panel (headings, bold, italics, bullets). */
export function mdToHtml(md: string): string {
  const esc = (s: string) =>
    s.replace(/[&<>"]/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] as string)
    );
  const inline = (s: string) =>
    esc(s)
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/\*(.+?)\*/g, "<em>$1</em>");
  const lines = String(md).split("\n");
  let html = "";
  let inList = false;
  for (const raw of lines) {
    const line = raw.trim();
    if (/^[-*]\s+/.test(line)) {
      if (!inList) {
        html += "<ul>";
        inList = true;
      }
      html += "<li>" + inline(line.replace(/^[-*]\s+/, "")) + "</li>";
      continue;
    }
    if (inList) {
      html += "</ul>";
      inList = false;
    }
    if (!line) continue;
    if (/^#{2,3}\s+/.test(line)) html += "<h3>" + inline(line.replace(/^#{2,3}\s+/, "")) + "</h3>";
    else html += "<p>" + inline(line) + "</p>";
  }
  if (inList) html += "</ul>";
  return html;
}
