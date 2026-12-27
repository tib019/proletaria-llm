import { useEffect, useState } from "react";
import type { UiItem, UiWriting } from "../state";
import { elapsedLabel, writingLabel } from "./labels";

/** Ab dann lohnt der Hinweis, dass nichts hängt */
const LONG_WAIT = 20;

export function activityLabel(items: UiItem[], writing?: UiWriting): string {
  const last = items.at(-1);
  if (last?.kind === "tool" && last.status === "running") return "Arbeitet";
  if (writing) return writingLabel(writing);
  if (last?.kind === "thinking") return "Denkt nach";
  return last?.kind === "assistant" ? "Schreibt" : "Bereitet den nächsten Schritt vor";
}

/** Läuft im Sekundentakt mit; mit neuem key beginnt die Zeit von vorn. */
function Waiting({ hint }: { hint: boolean }) {
  const [start] = useState(Date.now);
  const [now, setNow] = useState(start);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.floor((now - start) / 1000);
  // Vorlesen soll nur den Schritt, nicht jede Sekunde
  return <span className="value" aria-hidden="true">{elapsedLabel(seconds)}{hint && seconds >= LONG_WAIT ? " · große Dateien brauchen einige Minuten" : ""}</span>;
}

export function Activity({ items, writing }: { items: UiItem[]; writing?: UiWriting }) {
  const last = items.at(-1);
  const working = last?.kind === "tool" && last.status === "running";
  return <><span className="pulse" />{activityLabel(items, writing)}<Waiting key={`${last?.id}-${working}`} hint={!working && !writing && last?.kind !== "thinking"} /></>;
}
