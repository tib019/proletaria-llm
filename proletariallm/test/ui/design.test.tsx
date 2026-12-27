import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { applyEvent, emptyState, summarize, type UiDesign, type UiState } from "@/client/web/state";
import { Composer } from "@/client/web/ui/Composer";
import { Design } from "@/client/web/ui/Design";
import { DesignForm, designRequest } from "@/client/web/ui/DesignForm";
import { canvasMessage, DesignPreview, fitFrame } from "@/client/web/ui/DesignPreview";
import { Sidebar } from "@/client/web/ui/Sidebar";

const none = () => undefined;
const design: UiDesign = { name: "kreis", title: "Lesekreis", kind: "webseite", items: [{ id: "1", kind: "user", text: "größer" }], running: false, versions: [1, 2, 3], revision: 4, history: { undo: false, redo: false } };
const state = (extra: Partial<UiState> = {}): UiState => ({ ...emptyState(), design, ...extra });
const view = (s: UiState) => renderToStaticMarkup(<Design state={s} send={none} />);

test("der Rahmen darf Skripte, sonst nichts", () => {
  const html = renderToStaticMarkup(<DesignPreview design={design} html="<p>x</p>" mode="bearbeiten" width={390} selected={null} onSelect={none} />);
  expect(html.match(/sandbox="([^"]*)"/)?.[1]).toBe("allow-scripts");
  expect(html).toContain('title="Vorschau: Lesekreis"');
  expect(html).not.toContain("allow-same-origin");
});
test("aus der Vorschau gilt nur, was genau der Form entspricht", () => {
  expect(canvasMessage({ type: "canvas", event: "select", id: "8", label: "Knopf" })).toEqual({ type: "canvas", event: "select", id: "8", label: "Knopf" });
  expect(canvasMessage({ type: "canvas", event: "select", id: null, label: "" })).toMatchObject({ id: null });
  expect(canvasMessage({ type: "canvas", event: "select", id: "8", label: "x".repeat(200) })).toMatchObject({ label: "x".repeat(60) });
  expect(canvasMessage({ type: "canvas", event: "ready", views: ["a", "x".repeat(99)] })).toEqual({ type: "canvas", event: "ready", views: ["a", "x".repeat(60)] });
  for (const views of [undefined, "a", [1], Array(99).fill("a")]) expect(canvasMessage({ type: "canvas", event: "ready", views })).toBeUndefined();
  expect(canvasMessage({ type: "canvas", event: "scroll", top: 12.6 })).toEqual({ type: "canvas", event: "scroll", top: 13 });
  for (const bad of [null, "x", { type: "design_send", text: "x" }, { type: "canvas", event: "select", id: "8<", label: "" }, { type: "canvas", event: "select", id: 8, label: "" }, { type: "canvas", event: "select", id: "8" }, { type: "canvas", event: "scroll", top: "1" }, { type: "canvas", event: "scroll", top: Number.NaN }, { type: "canvas", event: "x" }]) expect(canvasMessage(bad)).toBeUndefined();
});
test("zu breit wird verkleinert gezeigt, nie vergrößert", () => {
  expect(fitFrame({ width: 640, height: 500 }, 1280)).toEqual({ scale: 0.5, height: 1000 });
  expect(fitFrame({ width: 640, height: 500 }, 390)).toEqual({ scale: 1, height: 500 });
  expect(fitFrame({ width: 0, height: 0 }, 390)).toEqual({ scale: 1, height: 0 });
});
test("das Formular braucht Titel und Zweck", () => {
  const empty = { kind: "webseite" as const, title: "", purpose: "", audience: "", tone: "" };
  expect(designRequest(empty, [])).toBeUndefined();
  expect(designRequest({ ...empty, title: "Kreis", purpose: "  " }, [])).toBeUndefined();
  expect(designRequest({ ...empty, title: " Kreis ", purpose: "Einladen" }, [])).toEqual({ type: "design_create", kind: "webseite", title: "Kreis", purpose: "Einladen", audience: "", tone: "" });
  const html = renderToStaticMarkup(<DesignForm send={none} />);
  expect(html).toMatch(/<button[^>]*disabled[^>]*>Entwerfen/);
  expect(renderToStaticMarkup(<DesignForm send={none} locked="Der Agent arbeitet noch." />)).toContain("Der Agent arbeitet noch.");
});
test("ohne offenen Entwurf stehen Formular und Liste da, mit offenem Gespräch, Fassungen und Export", () => {
  expect(view(state({ design: null }))).toContain("Neuer Entwurf");
  const open = view(state());
  for (const text of ["größer", "Lesekreis", "Fassung 3", "Bearbeiten", "Ansehen", "Handy", "HTML", "PNG"]) expect(open).toContain(text);
  expect(open).not.toContain("Neuer Entwurf");
});
test("während der Agent am Entwurf arbeitet, ist er gesperrt und lässt sich anhalten", () => {
  const html = view(state({ running: true, design: { ...design, running: true } }));
  expect(html).toContain("Wird geändert");
  expect(html).toContain('aria-label="Anhalten"');
  expect(view(state({ running: true, design: { ...design, running: true, versions: [], items: [] } }))).toContain("zwei bis vier Minuten");
});
test("arbeitet etwas anderes, sagt das Eingabefeld warum es nicht geht, und hält nichts Fremdes an", () => {
  const html = view(state({ running: true }));
  expect(html).toContain("Gerade arbeitet ein anderer Bereich");
  expect(html).not.toContain('aria-label="Anhalten"');
  const composer = renderToStaticMarkup(<Composer running={false} send={none} locked="Später." draft={{ text: "da", n: 1 }} />);
  expect(composer).toContain("Später.");
  expect(composer).toMatch(/aria-label="Senden"[^>]*disabled/);
});
test("Schritte am Entwurf zeigen Vorher und Nachher", () => {
  let s = applyEvent(state(), { type: "design_step", step: { type: "tool_start", name: "design_edit", input: { edits: [{ old_string: "a", new_string: "b" }] } } });
  expect(s.design!.items.at(-1)).toMatchObject({ kind: "tool", summary: "1 Änderung", edits: [{ path: "entwurf.html", before: "a", after: "b" }] });
  expect(s.items).toEqual([]);
  s = applyEvent({ ...s, running: true, design: { ...s.design!, running: true } }, { type: "turn_end" });
  expect(s.design).toMatchObject({ running: false });
  expect(s.design!.items.at(-1)).toMatchObject({ status: "failed" });
  expect(applyEvent(state(), { type: "design_step", step: { type: "tool_start", name: "design_write", input: { html: "<html>" } } }).design!.items.at(-1)).toMatchObject({ summary: "" });
  expect(summarize({ html: "<html>" })).toContain("<html>");
});
test("Design steht zwischen Pläne und Analyse", () => {
  const html = renderToStaticMarkup(<Sidebar view="design" current="" sessions={[]} running={false} onView={none} send={none} />);
  expect(html.indexOf("Pläne")).toBeLessThan(html.indexOf("Design"));
  expect(html.indexOf("Design")).toBeLessThan(html.indexOf("Analyse"));
  expect(html).toMatch(/aria-current="page"[^>]*>(?:(?!<\/button>).)*Design/);
});

test("eine Ablehnung steht dort, wo sie ausgelöst wurde", () => {
  const html = renderToStaticMarkup(<Design state={state()} send={none} refusal={{ message: "Geht gerade nicht.", text: "größer", n: 1 }} />);
  expect(html.indexOf("Geht gerade nicht.")).toBeGreaterThan(0);
  expect(html.indexOf("Geht gerade nicht.")).toBeLessThan(html.indexOf("design-view"));
  const restore = renderToStaticMarkup(<Design state={state()} send={none} refusal={{ message: "Geht gerade nicht.", n: 1 }} />);
  expect(restore.indexOf("Geht gerade nicht.")).toBeGreaterThan(restore.indexOf("design-view"));
});
test("eine App öffnet in Handybreite, eine Webseite am Desktop", () => {
  const width = (kind: "app" | "webseite") => {
    const s = state();
    return /<button aria-pressed="true" title="(\d+) Pixel"/.exec(renderToStaticMarkup(<Design state={{ ...s, design: { ...s.design!, kind } }} send={none} />))?.[1];
  };
  expect([width("app"), width("webseite")]).toEqual(["390", "1280"]);
});
