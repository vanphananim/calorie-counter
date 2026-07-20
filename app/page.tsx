"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_GOALS,
  DEFAULT_SETTINGS,
  MODELS,
  type AdviceCache,
  type Analysis,
  type Goals,
  type Item,
  type LogEntry,
  type Settings,
} from "@/lib/types";
import {
  dateKey,
  mdToHtml,
  num,
  round,
  sumForDay,
  todayKey,
  uid,
} from "@/lib/nutrition";

const K = { logs: "ct.logs", goals: "ct.goals", settings: "ct.settings", advice: "ct.advice" };

function load<T>(key: string, fallback: T): T {
  try {
    const v = JSON.parse(localStorage.getItem(key) || "null");
    return v == null ? fallback : (v as T);
  } catch {
    return fallback;
  }
}

interface ProcessedImage {
  dataUrl: string;
  b64: string;
  media_type: string;
  thumb: string;
}

/** Downscale + compress on a canvas before upload, and make a tiny thumbnail for storage. */
function processImage(file: File): Promise<ProcessedImage> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read the file."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Could not load the image."));
      img.onload = () => {
        const max = 1024;
        let w = img.width;
        let h = img.height;
        if (w > max || h > max) {
          const s = max / Math.max(w, h);
          w = Math.round(w * s);
          h = Math.round(h * s);
        }
        const cv = document.createElement("canvas");
        cv.width = w;
        cv.height = h;
        cv.getContext("2d")!.drawImage(img, 0, 0, w, h);
        const dataUrl = cv.toDataURL("image/jpeg", 0.8);

        const ts = 120;
        const s2 = ts / Math.max(w, h);
        const tc = document.createElement("canvas");
        tc.width = Math.round(w * s2);
        tc.height = Math.round(h * s2);
        tc.getContext("2d")!.drawImage(img, 0, 0, tc.width, tc.height);

        resolve({
          dataUrl,
          b64: dataUrl.split(",")[1],
          media_type: "image/jpeg",
          thumb: tc.toDataURL("image/jpeg", 0.6),
        });
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}

type View = "today" | "add" | "trends" | "advice";

interface Review {
  name: string;
  items: Item[];
  cal: string;
  pro: string;
  carb: string;
  fat: string;
  confidence: string;
  notes: string;
  note: string;
  fromPhoto: boolean;
}

function Ring({ pct, kcal, label }: { pct: number; kcal: number; label: string }) {
  const r = 56;
  const c = 2 * Math.PI * r;
  const off = c * (1 - Math.min(pct, 1));
  const over = pct > 1;
  return (
    <div className="ring">
      <svg viewBox="0 0 132 132" width="132" height="132">
        <circle cx="66" cy="66" r={r} fill="none" stroke="var(--line)" strokeWidth="12" />
        <circle
          cx="66"
          cy="66"
          r={r}
          fill="none"
          stroke={over ? "var(--danger)" : "var(--green)"}
          strokeWidth="12"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={off}
          transform="rotate(-90 66 66)"
        />
      </svg>
      <div className="center">
        <div className="big">{kcal}</div>
        <div className="lbl">{label}</div>
      </div>
    </div>
  );
}

function MacroBar({
  label,
  val,
  goal,
  color,
}: {
  label: string;
  val: number;
  goal: number;
  color: string;
}) {
  const pct = goal > 0 ? val / goal : 0;
  return (
    <div className="macro">
      <div className="row space">
        <span style={{ color }}>{label}</span>
        <span className="muted">
          {round(val)} / {round(goal)} g
        </span>
      </div>
      <div className="bar">
        <span style={{ width: `${Math.min(pct, 1) * 100}%`, background: color }} />
      </div>
    </div>
  );
}

export default function Page() {
  const [hydrated, setHydrated] = useState(false);
  const [view, setView] = useState<View>("today");

  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [goals, setGoals] = useState<Goals>(DEFAULT_GOALS);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [advice, setAdvice] = useState<AdviceCache | null>(null);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toast, setToast] = useState("");
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Add view
  const [image, setImage] = useState<ProcessedImage | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [review, setReview] = useState<Review | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  // Trends
  const [range, setRange] = useState<7 | 30>(7);

  // Advice
  const [gettingAdvice, setGettingAdvice] = useState(false);

  // ---- hydrate from localStorage ----
  useEffect(() => {
    setLogs(load<LogEntry[]>(K.logs, []));
    setGoals({ ...DEFAULT_GOALS, ...load<Partial<Goals>>(K.goals, {}) });
    setSettings({ ...DEFAULT_SETTINGS, ...load<Partial<Settings>>(K.settings, {}) });
    setAdvice(load<AdviceCache | null>(K.advice, null));
    setHydrated(true);
  }, []);

  // ---- persist ----
  useEffect(() => { if (hydrated) localStorage.setItem(K.logs, JSON.stringify(logs)); }, [logs, hydrated]);
  useEffect(() => { if (hydrated) localStorage.setItem(K.goals, JSON.stringify(goals)); }, [goals, hydrated]);
  useEffect(() => { if (hydrated) localStorage.setItem(K.settings, JSON.stringify(settings)); }, [settings, hydrated]);
  useEffect(() => {
    if (!hydrated) return;
    if (advice) localStorage.setItem(K.advice, JSON.stringify(advice));
    else localStorage.removeItem(K.advice);
  }, [advice, hydrated]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 2600);
  }, []);

  // ---- Add: image handling ----
  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    try {
      const img = await processImage(f);
      setImage(img);
      setReview(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Image error");
    }
  };

  const recalc = (items: Item[]): Partial<Review> => {
    const t = items.reduce(
      (a, it) => {
        a.cal += num(it.calories);
        a.pro += num(it.protein_g);
        a.carb += num(it.carbs_g);
        a.fat += num(it.fat_g);
        return a;
      },
      { cal: 0, pro: 0, carb: 0, fat: 0 }
    );
    return {
      cal: String(round(t.cal)),
      pro: String(round(t.pro)),
      carb: String(round(t.carb)),
      fat: String(round(t.fat)),
    };
  };

  const analyze = async () => {
    if (!image) return;
    setAnalyzing(true);
    try {
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          imageBase64: image.b64,
          mediaType: image.media_type,
          model: settings.model,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Analysis failed.");
      populateReview(data as Analysis, true);
    } catch (err) {
      showToast(err instanceof Error ? err.message.slice(0, 140) : "Analysis failed.");
    } finally {
      setAnalyzing(false);
    }
  };

  const populateReview = (data: Analysis, fromPhoto: boolean) => {
    const items = Array.isArray(data.items) ? data.items : [];
    const t = data.totals || { calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0 };
    setReview({
      name: data.name || items[0]?.name || "",
      items,
      cal: String(round(t.calories)),
      pro: String(round(t.protein_g)),
      carb: String(round(t.carbs_g)),
      fat: String(round(t.fat_g)),
      confidence: data.confidence || "",
      notes: data.notes || "",
      note: "",
      fromPhoto,
    });
  };

  const startManual = () => {
    setImage(null);
    setReview({
      name: "",
      items: [],
      cal: "0",
      pro: "0",
      carb: "0",
      fat: "0",
      confidence: "",
      notes: "",
      note: "",
      fromPhoto: false,
    });
  };

  const resetAdd = () => {
    setImage(null);
    setReview(null);
  };

  const updateItem = (i: number, patch: Partial<Item>) => {
    setReview((r) => {
      if (!r) return r;
      const items = r.items.map((it, idx) => (idx === i ? { ...it, ...patch } : it));
      return { ...r, items, ...recalc(items) };
    });
  };
  const removeItem = (i: number) => {
    setReview((r) => {
      if (!r) return r;
      const items = r.items.filter((_, idx) => idx !== i);
      return { ...r, items, ...recalc(items) };
    });
  };
  const addItem = () => {
    setReview((r) =>
      r
        ? {
            ...r,
            items: [...r.items, { name: "", calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0 }],
          }
        : r
    );
  };

  const logIt = () => {
    if (!review) return;
    const entry: LogEntry = {
      id: uid(),
      ts: Date.now(),
      dateKey: todayKey(),
      time: new Date().toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }),
      name: review.name.trim() || "Meal",
      calories: round(review.cal),
      protein: round(review.pro),
      carbs: round(review.carb),
      fat: round(review.fat),
      note: review.note.trim(),
      items: review.items.map((it) => ({
        name: it.name.trim(),
        calories: round(it.calories),
        protein_g: round(it.protein_g),
        carbs_g: round(it.carbs_g),
        fat_g: round(it.fat_g),
      })),
      thumb: review.fromPhoto && image ? image.thumb : null,
    };
    setLogs((prev) => [...prev, entry]);
    resetAdd();
    showToast("Meal logged ✔");
    setView("today");
  };

  const deleteMeal = (id: string) => {
    if (!confirm("Delete this meal?")) return;
    setLogs((prev) => prev.filter((l) => l.id !== id));
    showToast("Meal deleted");
  };

  // ---- Advice ----
  const buildSummary = (): string => {
    const lines: string[] = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const k = dateKey(d);
      const dayLogs = logs.filter((l) => l.dateKey === k);
      if (!dayLogs.length) continue;
      const s = sumForDay(logs, k);
      const meals = dayLogs.map((m) => m.name).join(", ");
      lines.push(
        `${k}: ${round(s.calories)} kcal (P${round(s.protein)}/C${round(s.carbs)}/F${round(s.fat)}) — ${meals}`
      );
    }
    return lines.join("\n");
  };

  const getAdvice = async () => {
    const summary = buildSummary();
    if (!summary) {
      showToast("Log a few meals first, then ask for advice.");
      return;
    }
    setGettingAdvice(true);
    try {
      const res = await fetch("/api/advice", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ summary, goals, model: settings.model }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Advice failed.");
      setAdvice({ ts: Date.now(), text: data.text });
      showToast("Advice ready 💡");
    } catch (err) {
      showToast(err instanceof Error ? err.message.slice(0, 140) : "Advice failed.");
    } finally {
      setGettingAdvice(false);
    }
  };

  // ---- derived ----
  const today = useMemo(() => sumForDay(logs, todayKey()), [logs]);
  const todayMeals = useMemo(
    () => logs.filter((l) => l.dateKey === todayKey()).sort((a, b) => b.ts - a.ts),
    [logs]
  );

  const trend = useMemo(() => {
    const days: string[] = [];
    for (let i = range - 1; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      days.push(dateKey(d));
    }
    const perDay = days.map((k) => sumForDay(logs, k));
    const logged = perDay.filter((x) => x.calories > 0);
    const avg = (f: (x: (typeof perDay)[number]) => number) =>
      logged.length ? Math.round(logged.reduce((a, x) => a + f(x), 0) / logged.length) : 0;
    return {
      days,
      perDay,
      loggedCount: logged.length,
      avgCal: avg((x) => x.calories),
      avgPro: avg((x) => x.protein),
      avgCarb: avg((x) => x.carbs),
      avgFat: avg((x) => x.fat),
    };
  }, [logs, range]);

  if (!hydrated) {
    return (
      <main>
        <div className="empty" style={{ paddingTop: 80 }}>
          <span className="spin" style={{ borderColor: "var(--line)", borderTopColor: "var(--green)" }} />
        </div>
      </main>
    );
  }

  const remain = round(goals.calories - today.calories);
  const calPct = goals.calories > 0 ? today.calories / goals.calories : 0;

  return (
    <>
      <header className="app">
        <div className="brand">
          <span className="logo">🥗</span> Snap Calories
        </div>
        <button className="icon-btn" aria-label="Settings" onClick={() => setSettingsOpen(true)}>
          ⚙️
        </button>
      </header>

      <main>
        {/* ===== TODAY ===== */}
        {view === "today" && (
          <section className="view">
            <div className="row space" style={{ marginBottom: 12 }}>
              <div>
                <div style={{ fontWeight: 800, fontSize: 20 }}>Today</div>
                <div className="small muted">
                  {new Date().toLocaleDateString(undefined, {
                    weekday: "long",
                    month: "long",
                    day: "numeric",
                  })}
                </div>
              </div>
              <button className="btn small" onClick={() => setView("add")}>
                ＋ Add meal
              </button>
            </div>

            <div className="card">
              <div className="ring-wrap">
                <Ring
                  pct={calPct}
                  kcal={round(today.calories)}
                  label={remain >= 0 ? `${remain} left` : `${Math.abs(remain)} over`}
                />
                <div className="macros">
                  <MacroBar label="Protein" val={today.protein} goal={goals.protein} color="var(--protein)" />
                  <MacroBar label="Carbs" val={today.carbs} goal={goals.carbs} color="var(--carbs)" />
                  <MacroBar label="Fat" val={today.fat} goal={goals.fat} color="var(--fat)" />
                </div>
              </div>
            </div>

            <h2 className="section">Meals</h2>
            <div className="card">
              {todayMeals.length === 0 ? (
                <div className="empty">
                  <span className="emoji">🍽️</span>
                  No meals logged yet today.
                  <br />
                  <span className="small">Tap &ldquo;Add meal&rdquo; to snap your first one.</span>
                </div>
              ) : (
                todayMeals.map((m) => (
                  <div className="meal" key={m.id}>
                    <div className="thumb">
                      {m.thumb ? <img src={m.thumb} alt="" /> : "🍴"}
                    </div>
                    <div className="info">
                      <div className="name">{m.name}</div>
                      <div className="sub">
                        P {round(m.protein)} · C {round(m.carbs)} · F {round(m.fat)} g
                        {m.time ? ` · ${m.time}` : ""}
                      </div>
                    </div>
                    <div className="kcal">{round(m.calories)}</div>
                    <button className="x" aria-label="Delete" onClick={() => deleteMeal(m.id)}>
                      ✕
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>
        )}

        {/* ===== ADD ===== */}
        {view === "add" && (
          <section className="view">
            <h2 className="section">Add a meal</h2>
            <div className="card">
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                capture="environment"
                hidden
                onChange={onFile}
              />
              {!image ? (
                <button className="dropzone" onClick={() => fileRef.current?.click()}>
                  <div className="emoji">📸</div>
                  <div style={{ fontWeight: 700, color: "var(--ink)" }}>
                    Take or choose a food photo
                  </div>
                  <div className="small">Claude will estimate calories &amp; macros</div>
                </button>
              ) : (
                <div>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img className="preview" src={image.dataUrl} alt="meal preview" />
                  <div className="grid2" style={{ marginTop: 12 }}>
                    <button className="btn secondary" onClick={() => fileRef.current?.click()}>
                      ↺ Retake
                    </button>
                    <button className="btn" disabled={analyzing} onClick={analyze}>
                      {analyzing ? (
                        <>
                          <span className="spin" /> Analyzing…
                        </>
                      ) : (
                        <>✨ Analyze</>
                      )}
                    </button>
                  </div>
                </div>
              )}
              <div style={{ textAlign: "center", marginTop: 12 }}>
                <button className="btn ghost" onClick={startManual}>
                  or enter a meal manually
                </button>
              </div>
            </div>

            {review && (
              <>
                <h2 className="section">Review &amp; log</h2>
                <div className="card">
                  <label className="field">
                    <span>Meal name</span>
                    <input
                      className="input"
                      placeholder="e.g. Chicken salad"
                      value={review.name}
                      onChange={(e) => setReview({ ...review, name: e.target.value })}
                    />
                  </label>

                  <div className="row space" style={{ marginBottom: 6 }}>
                    <span className="small muted" style={{ fontWeight: 600 }}>
                      Items
                    </span>
                    <button className="btn ghost small" style={{ padding: "2px 6px" }} onClick={addItem}>
                      ＋ item
                    </button>
                  </div>

                  {review.items.map((it, i) => (
                    <div
                      className="card"
                      key={i}
                      style={{ background: "var(--bg)", boxShadow: "none", padding: 10, marginBottom: 8 }}
                    >
                      <input
                        className="item-name"
                        style={{ marginBottom: 8 }}
                        placeholder="Item name"
                        value={it.name}
                        onChange={(e) => updateItem(i, { name: e.target.value })}
                      />
                      <div className="grid4">
                        {(
                          [
                            ["Cal", "calories", "var(--ink-soft)"],
                            ["P", "protein_g", "var(--protein)"],
                            ["C", "carbs_g", "var(--carbs)"],
                            ["F", "fat_g", "var(--fat)"],
                          ] as [string, keyof Item, string][]
                        ).map(([lbl, field, color]) => (
                          <label className="field" style={{ margin: 0 }} key={field}>
                            <span style={{ color }}>{lbl}</span>
                            <input
                              className="num"
                              type="number"
                              inputMode="decimal"
                              value={String(it[field] ?? "")}
                              onChange={(e) =>
                                updateItem(i, { [field]: num(e.target.value) } as Partial<Item>)
                              }
                            />
                          </label>
                        ))}
                      </div>
                      <button
                        className="btn ghost small"
                        style={{ padding: "2px 6px", marginTop: 6, color: "var(--danger)" }}
                        onClick={() => removeItem(i)}
                      >
                        Remove item
                      </button>
                    </div>
                  ))}

                  <div className="card" style={{ background: "var(--bg)", boxShadow: "none", margin: "12px 0 0" }}>
                    <div className="row space">
                      <span className="small muted" style={{ fontWeight: 700 }}>
                        TOTALS
                      </span>
                      {review.confidence && <span className="chip">{review.confidence} confidence</span>}
                    </div>
                    <div className="grid4" style={{ marginTop: 10 }}>
                      {(
                        [
                          ["Calories", "cal", "var(--ink-soft)"],
                          ["Protein", "pro", "var(--protein)"],
                          ["Carbs", "carb", "var(--carbs)"],
                          ["Fat", "fat", "var(--fat)"],
                        ] as [string, "cal" | "pro" | "carb" | "fat", string][]
                      ).map(([lbl, field, color]) => (
                        <label className="field" style={{ margin: 0 }} key={field}>
                          <span style={{ color }}>{lbl}</span>
                          <input
                            className="num"
                            type="number"
                            inputMode="decimal"
                            value={review[field]}
                            onChange={(e) => setReview({ ...review, [field]: e.target.value })}
                          />
                        </label>
                      ))}
                    </div>
                  </div>

                  <label className="field" style={{ marginTop: 12 }}>
                    <span>Note (optional)</span>
                    <textarea
                      className="input"
                      placeholder="Anything to remember…"
                      value={review.note}
                      onChange={(e) => setReview({ ...review, note: e.target.value })}
                    />
                  </label>

                  {review.notes && (
                    <div className="small muted" style={{ marginBottom: 10 }}>
                      💬 {review.notes}
                    </div>
                  )}

                  <button className="btn" onClick={logIt}>
                    ✔ Log it
                  </button>
                  <button className="btn ghost" style={{ marginTop: 6 }} onClick={resetAdd}>
                    Discard
                  </button>
                </div>
              </>
            )}
          </section>
        )}

        {/* ===== TRENDS ===== */}
        {view === "trends" && (
          <section className="view">
            <div className="row space" style={{ marginBottom: 12 }}>
              <div style={{ fontWeight: 800, fontSize: 20 }}>Trends</div>
              <div className="toggle">
                <button className={range === 7 ? "on" : ""} onClick={() => setRange(7)}>
                  7 days
                </button>
                <button className={range === 30 ? "on" : ""} onClick={() => setRange(30)}>
                  30 days
                </button>
              </div>
            </div>

            <div className="card">
              <div className="grid4" style={{ marginBottom: 14 }}>
                <div className="stat">
                  <div className="v">{trend.avgCal}</div>
                  <div className="l">avg kcal</div>
                </div>
                <div className="stat">
                  <div className="v" style={{ color: "var(--protein)" }}>
                    {trend.avgPro}
                  </div>
                  <div className="l">protein</div>
                </div>
                <div className="stat">
                  <div className="v" style={{ color: "var(--carbs)" }}>
                    {trend.avgCarb}
                  </div>
                  <div className="l">carbs</div>
                </div>
                <div className="stat">
                  <div className="v" style={{ color: "var(--fat)" }}>
                    {trend.avgFat}
                  </div>
                  <div className="l">fat</div>
                </div>
              </div>

              <Chart days={trend.days} perDay={trend.perDay} goal={goals.calories} range={range} />
              <div className="small muted" style={{ textAlign: "center", marginTop: 6 }}>
                Daily calories · dashed line = goal
              </div>
            </div>

            <div className="card">
              <h2 className="section" style={{ margin: "0 0 10px" }}>
                Average macros / day
              </h2>
              {trend.loggedCount === 0 ? (
                <div className="empty small">No data in this range yet.</div>
              ) : (
                <>
                  <MacroBar label="Protein" val={trend.avgPro} goal={goals.protein} color="var(--protein)" />
                  <MacroBar label="Carbs" val={trend.avgCarb} goal={goals.carbs} color="var(--carbs)" />
                  <MacroBar label="Fat" val={trend.avgFat} goal={goals.fat} color="var(--fat)" />
                </>
              )}
            </div>
          </section>
        )}

        {/* ===== ADVICE ===== */}
        {view === "advice" && (
          <section className="view">
            <div style={{ fontWeight: 800, fontSize: 20, marginBottom: 4 }}>Personalized advice</div>
            <div className="small muted" style={{ marginBottom: 14 }}>
              Claude reviews your recent logs and goals and gives tailored, practical suggestions.
            </div>
            <div className="card">
              <button className="btn" disabled={gettingAdvice} onClick={getAdvice}>
                {gettingAdvice ? (
                  <>
                    <span className="spin" /> Thinking…
                  </>
                ) : advice ? (
                  <>🔄 Refresh advice</>
                ) : (
                  <>💡 Get personalized advice</>
                )}
              </button>
              {advice && (
                <div className="small muted" style={{ textAlign: "center", marginTop: 10 }}>
                  Last generated {new Date(advice.ts).toLocaleString()}
                </div>
              )}
            </div>
            {advice && (
              <div className="card">
                <div className="advice-body" dangerouslySetInnerHTML={{ __html: mdToHtml(advice.text) }} />
              </div>
            )}
            <div className="small muted" style={{ textAlign: "center", padding: "0 10px" }}>
              Not medical advice. For general wellness only.
            </div>
          </section>
        )}
      </main>

      {/* ===== BOTTOM NAV ===== */}
      <nav className="tabs">
        {(
          [
            ["today", "🏠", "Today"],
            ["add", "📷", "Add"],
            ["trends", "📈", "Trends"],
            ["advice", "💡", "Advice"],
          ] as [View, string, string][]
        ).map(([id, ic, label]) => (
          <button key={id} className={view === id ? "on" : ""} onClick={() => setView(id)}>
            <span className="ic">{ic}</span>
            {label}
          </button>
        ))}
      </nav>

      {/* ===== SETTINGS ===== */}
      {settingsOpen && (
        <div
          className="modal-back"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSettingsOpen(false);
          }}
        >
          <div className="modal">
            <div className="row space">
              <h2>Settings</h2>
              <button className="icon-btn" aria-label="Close" onClick={() => setSettingsOpen(false)}>
                ✕
              </button>
            </div>

            <h2 className="section">Model</h2>
            <label className="field">
              <span>Claude model used for analysis &amp; advice</span>
              <select
                className="input"
                value={settings.model}
                onChange={(e) => setSettings({ ...settings, model: e.target.value })}
              >
                {MODELS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>
            <div className="small muted" style={{ margin: "-6px 0 12px" }}>
              Your Anthropic API key lives on the server (<code>.env.local</code>) and never touches the
              browser.
            </div>

            <h2 className="section">Daily goals</h2>
            <div className="grid2">
              {(
                [
                  ["Calories", "calories"],
                  ["Protein (g)", "protein"],
                  ["Carbs (g)", "carbs"],
                  ["Fat (g)", "fat"],
                ] as [string, keyof Goals][]
              ).map(([lbl, field]) => (
                <label className="field" key={field}>
                  <span>{lbl}</span>
                  <input
                    className="input"
                    type="number"
                    inputMode="numeric"
                    value={String(goals[field])}
                    onChange={(e) =>
                      setGoals({ ...goals, [field]: round(e.target.value) })
                    }
                  />
                </label>
              ))}
            </div>

            <div className="grid2" style={{ marginTop: 10 }}>
              <button
                className="btn secondary small"
                style={{ width: "100%" }}
                onClick={() => {
                  const blob = new Blob(
                    [JSON.stringify({ logs, goals, exportedAt: new Date().toISOString() }, null, 2)],
                    { type: "application/json" }
                  );
                  const a = document.createElement("a");
                  a.href = URL.createObjectURL(blob);
                  a.download = `snap-calories-${todayKey()}.json`;
                  a.click();
                  URL.revokeObjectURL(a.href);
                }}
              >
                ⬇ Export data
              </button>
              <button
                className="btn secondary small"
                style={{ width: "100%", background: "transparent", color: "var(--danger)", borderColor: "var(--danger)" }}
                onClick={() => {
                  if (confirm("Delete ALL logged meals and advice? This cannot be undone. (Goals are kept.)")) {
                    setLogs([]);
                    setAdvice(null);
                    setSettingsOpen(false);
                    showToast("All meal data cleared");
                  }
                }}
              >
                Clear all data
              </button>
            </div>
          </div>
        </div>
      )}

      <div id="toast" className={toast ? "show" : ""}>
        {toast}
      </div>
    </>
  );
}

function Chart({
  days,
  perDay,
  goal,
  range,
}: {
  days: string[];
  perDay: { calories: number }[];
  goal: number;
  range: number;
}) {
  const W = 320;
  const H = 180;
  const padB = 20;
  const padT = 10;
  const padX = 6;
  const maxV = Math.max(goal, ...perDay.map((d) => d.calories), 1) * 1.1;
  const bw = (W - padX * 2) / days.length;
  const y = (v: number) => H - padB - (v / maxV) * (H - padB - padT);
  const goalY = y(goal);

  return (
    <svg className="chart" viewBox="0 0 320 180" preserveAspectRatio="none">
      {perDay.map((d, i) => {
        const x = padX + i * bw;
        const yy = y(d.calories);
        const h = Math.max(0, H - padB - yy);
        const over = goal > 0 && d.calories > goal;
        return (
          <rect
            key={i}
            x={x + bw * 0.15}
            y={yy}
            width={bw * 0.7}
            height={h}
            rx={3}
            fill={d.calories ? (over ? "var(--danger)" : "var(--green)") : "var(--line)"}
          >
            <title>{`${days[i]}: ${Math.round(d.calories)} kcal`}</title>
          </rect>
        );
      })}
      {goal > 0 && (
        <line x1={padX} y1={goalY} x2={W - padX} y2={goalY} stroke="var(--ink-soft)" strokeWidth="1" strokeDasharray="4 4" />
      )}
      {days.map((k, i) =>
        range <= 7 || i % 5 === 0 ? (
          <text key={k} x={padX + i * bw + bw / 2} y={H - 6} textAnchor="middle">
            {new Date(k).toLocaleDateString(undefined, { month: "numeric", day: "numeric" })}
          </text>
        ) : null
      )}
    </svg>
  );
}
