import type { PermissionMode } from "@/shared/types";
import type { JobStatus as OrderStatus } from "@/core/firma/queue";
import type { PlanPhase } from "@/core/plan/events";
import type { JobStatus, ToolStatus, UiJob, UiPlanTask, UiWriting } from "../state";

const TOOLS: Record<string, string> = {
  bash: "Befehl", bash_output: "Ausgabe", kill_shell: "Beenden", read: "Lesen", write: "Schreiben", edit: "Ändern", multi_edit: "Ändern",
  notebook_edit: "Ändern", grep: "Suchen", glob: "Dateien", ls: "Ordner", web_search: "Websuche", web_fetch: "Webseite", github: "GitHub",
  task: "Subagent", run_plan: "Plan", run_checks: "Prüfungen", skill: "Skill", todo_write: "Aufgaben", ask_user: "Rückfrage", export_document: "Dokument",
  design_read: "Entwurf lesen", design_write: "Entwurf schreiben", design_edit: "Ändern"
};

/** „Subagent: read“ → „Subagent · Lesen“, „mcp__anti-ki__rag_stats“ → „anti-ki · rag_stats“ */
export function toolLabel(name: string): string {
  const parts = name.split(": ");
  const tool = parts.pop()!;
  const [prefix, server, ...rest] = tool.split("__");
  return [...parts, prefix === "mcp" && rest.length ? `${server} · ${rest.join("__")}` : TOOLS[tool] ?? tool].join(" · ");
}

export const STATUS_LABELS: Record<ToolStatus, string> = { running: "läuft", completed: "fertig", failed: "fehlgeschlagen", blocked: "blockiert" };

export const MODES: Array<{ mode: PermissionMode; label: string; hint: string; risky?: boolean }> = [
  { mode: "default", label: "Nachfragen", hint: "Fragt vor jeder Änderung und jedem Befehl." },
  { mode: "acceptEdits", label: "Änderungen erlauben", hint: "Ändert Dateien ohne Rückfrage, fragt vor Befehlen." },
  { mode: "plan", label: "Nur planen", hint: "Liest und plant, ändert nichts." },
  { mode: "dontAsk", label: "Nie nachfragen", hint: "Führt alles aus, was deine Regeln nicht verbieten.", risky: true },
  { mode: "bypassPermissions", label: "Alles erlauben", hint: "Übergeht auch deine Regeln. Nur der Guard bleibt aktiv.", risky: true }
];
export const modeLabel = (mode: PermissionMode) => MODES.find((m) => m.mode === mode)?.label ?? mode;

const FILE_TOOLS = ["read", "write", "edit", "multi_edit", "notebook_edit"];

/** Kürzt nur Dateipfade. Befehle und andere Eingaben bleiben Zeichen für Zeichen, sonst erlaubt der Nutzer etwas anderes, als er sieht. */
export const shortDetail = (toolName: string, detail: string, cwd: string) => (FILE_TOOLS.includes(toolName.split(": ").at(-1)!) ? shortPath(detail, cwd) : detail);

/** Pfad relativ zum Projektordner, wenn er darin liegt. */
export function shortPath(path: string, cwd: string): string {
  const clean = path.replaceAll("\\", "/");
  const base = `${cwd.replaceAll("\\", "/").replace(/\/$/, "")}/`;
  return cwd && clean.toLowerCase().startsWith(base.toLowerCase()) ? clean.slice(base.length) : clean;
}

export const JOB_STATUS_LABELS: Record<JobStatus, string> = { running: "läuft", done: "fertig", failed: "fehlgeschlagen", stopped: "angehalten" };

/** „1 Subagent arbeitet · 2 Befehle laufen“ */
export function runningJobsLabel(jobs: UiJob[]): string {
  const agents = jobs.filter((job) => job.kind === "agent").length;
  const shells = jobs.length - agents;
  return [agents && `${agents} ${agents === 1 ? "Subagent arbeitet" : "Subagenten arbeiten"}`, shells && `${shells} ${shells === 1 ? "Befehl läuft" : "Befehle laufen"} im Hintergrund`].filter(Boolean).join(" · ");
}

export const PLAN_STATUS_LABELS: Record<UiPlanTask["status"], string> = { open: "offen", running: "läuft", done: "erledigt", failed: "gescheitert", stopped: "angehalten" };

const PHASES: Record<PlanPhase, string> = { umsetzen: "Wird umgesetzt", pruefen: "Prüfbefehle laufen", begutachten: "Prüfer liest" };
export const phaseLabel = (phase: PlanPhase) => PHASES[phase];

/** 42 s, 6 min, 2 h 5 min */
export function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ""}`;
}

/** „Schreibt stil.css · 8 KB“; Zeichen statt Bytes, für einen Eindruck genügt das */
export function writingLabel({ name, path, chars }: UiWriting): string {
  const file = path?.split(/[\\/]/).at(-1) ?? (name === "write" ? "eine Datei" : undefined);
  const what = file ? `${name === "write" ? "Schreibt" : "Ändert"} ${file}` : `Schreibt: ${toolLabel(name)}`;
  return chars < 1000 ? what : `${what} · ${Math.round(chars / 1000)} KB`;
}

/** Kurze Schritte sollen nicht mit einer Uhr flackern */
export const elapsedLabel = (seconds: number): string =>
  seconds < 5 ? "" : seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")} min`;

/** Selbsteinschätzung des Modells in Worten; eine Prozentzahl wirkte genauer, als sie ist */
export function certainty(value: number | null): string {
  if (value === null) return "ohne Angabe";
  return value >= 0.8 ? "sicher" : value >= 0.5 ? "eher sicher" : "unsicher";
}

/** Adressen aus fremden Daten: nur Webseiten werden zu Links */
export const safeUrl = (url: string): string | undefined => (/^https?:\/\//i.test(url) ? url : undefined);

export function formatDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" });
}

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  wartet: "wartet", arbeitet: "arbeitet", prueft: "prüft", braucht_dich: "braucht dich", zur_abnahme: "zur Abnahme", gescheitert: "gescheitert", angehalten: "angehalten", fertig: "fertig"
};
