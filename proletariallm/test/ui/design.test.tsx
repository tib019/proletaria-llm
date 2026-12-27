import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { applyEvent, emptyState, summarize, type UiDesign, type UiState } from "@/client/web/state";
import { Composer, draftText } from "@/client/web/ui/Composer";
import { Design, exportChoices, handover } from "@/client/web/ui/Design";
import { DesignForm, designRequest } from "@/client/web/ui/DesignForm";
import { canvasMessage, DesignPreview, fitFrame } from "@/client/web/ui/DesignPreview";
import { DesignProps } from "@/client/web/ui/DesignProps";
import { Sidebar } from "@/client/web/ui/Sidebar";

const none = () => undefined;
const inspect = { color: "#111111", background: null, fontSize: 16, fontWeight: 400, align: "left" as const, radius: 4, paddingBlock: 0, paddingInline: 0, marginStart: 0, marginEnd: 0, width: 200, height: 40, left: 0, top: 0, parts: ["Anmelden"], before: null, after: "9", sizable: true, picture: false, fixed: false, svg: null, fill: null, stroke: null, alt: null };
const design: UiDesign = { name: "kreis", title: "Lesekreis", kind: "webseite", items: [{ id: "1", kind: "user", text: "größer" }], running: false, versions: [1, 2, 3], revision: 4, history: { undo: false, redo: false } };
const state = (extra: Partial<UiState> = {}): UiState => ({ ...emptyState(), design, ...extra });
const view = (s: UiState) => renderToStaticMarkup(<Design state={s} send={none} />);

test("der Rahmen darf Skripte, sonst nichts", () => {
  const html = renderToStaticMarkup(<DesignPreview design={design} page={{ html: "<p>x</p>", mode: "bearbeiten" }} width={390} selected={null} onSelect={none} />);
  expect(html.match(/sandbox="([^"]*)"/)?.[1]).toBe("allow-scripts");
  expect(html).toContain('title="Vorschau: Lesekreis"');
  expect(html).not.toContain("allow-same-origin");
});
test("aus der Vorschau gilt nur, was genau der Form entspricht", () => {
  expect(canvasMessage({ type: "canvas", event: "select", id: "8", label: "Knopf", inspect: { ...inspect, fremd: 1 } })).toEqual({ type: "canvas", event: "select", id: "8", label: "Knopf", inspect });
  expect(canvasMessage({ type: "canvas", event: "select", id: null, label: "" })).toMatchObject({ id: null });
  expect(canvasMessage({ type: "canvas", event: "select", id: "8", label: "x".repeat(200), inspect })).toMatchObject({ label: "x".repeat(60) });
  expect(canvasMessage({ type: "canvas", event: "ready", views: ["a", "x".repeat(99)] })).toEqual({ type: "canvas", event: "ready", views: ["a", "x".repeat(60)] });
  for (const views of [undefined, "a", [1], Array(99).fill("a")]) expect(canvasMessage({ type: "canvas", event: "ready", views })).toBeUndefined();
  expect(canvasMessage({ type: "canvas", event: "scroll", top: 12.6 })).toEqual({ type: "canvas", event: "scroll", top: 13 });
  expect(canvasMessage({ type: "canvas", event: "step", direction: "undo" })).toBeDefined();
  const values = (change: object) => ({ type: "canvas", event: "select", id: "8", label: "", inspect: { ...inspect, ...change } });
  for (const bad of [null, "x", { type: "design_send", text: "x" }, { type: "canvas", event: "select", id: "8<", label: "", inspect }, { type: "canvas", event: "select", id: 8, label: "", inspect }, { type: "canvas", event: "select", id: "8", inspect }, { type: "canvas", event: "select", id: "8", label: "" }, values({ width: Number.NaN }), values({ width: 1e9 }), values({ color: "red" }), values({ parts: [1] }), values({ parts: ["x".repeat(5001)] }), values({ before: "a" }), values({ align: "x" }), { type: "canvas", event: "step", direction: "weg" }, { type: "canvas", event: "op", op: "x" }, { type: "canvas", event: "scroll", top: "1" }, { type: "canvas", event: "scroll", top: Number.NaN }, { type: "canvas", event: "x" }]) expect(canvasMessage(bad)).toBeUndefined();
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
  const start = view(state({ design: null }));
  const order = ["Was soll ich entwerfen?", "Beschreibe, was du willst", "Automatisch", "Genauer festlegen", "Neuer Entwurf", "design-form"].map((text) => start.indexOf(text));
  expect(order.every((at) => at >= 0)).toBe(true);
  expect(order).toEqual(order.toSorted((a, b) => a - b));
  expect(start).toMatch(/<button[^>]*aria-pressed="true"[^>]*>Automatisch/);
  expect(start).toContain('maxLength="6000"');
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
  const html = renderToStaticMarkup(<Sidebar view="design" current="" projects={[]} open="" running={false} onView={none} send={none} />);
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

test("das Eigenschaftenfeld zeigt die Werte, jedes Feld hat eine Beschriftung, und es lässt sich sperren", () => {
  const props = (change: object = {}, extra: object = {}) => renderToStaticMarkup(<DesignProps id="8" label="Knopf Anmelden" inspect={{ ...inspect, ...change }} free={false} disabled={false} onOp={none} onTry={none} {...extra} />);
  const html = props();
  for (const text of ["Knopf Anmelden", ">Anmelden</textarea>", 'value="#111111"', "Schriftgröße", "Gilt für alle Breiten"]) expect(html).toContain(text);
  for (const field of html.matchAll(/<(?:input|select|textarea)/g)) { const before = html.slice(0, field.index); expect(before.lastIndexOf("<label")).toBeGreaterThan(before.lastIndexOf("</label>")); }
  // Kein Nachbar davor
  expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Eins vor</);
  expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*>Eins zurück</);
  expect(props({}, { disabled: true })).toMatch(/<fieldset[^>]*disabled/);
  expect(props({ sizable: false })).not.toContain("Breite<");
  const area = props({ fixed: true, parts: [] }, { free: true });
  expect(area).toContain("Hintergrund");
  expect(area).not.toContain("Löschen");
});
test("Rückgängig und Wiederholen gehen nur, wenn es etwas gibt", () => {
  const off = (html: string, name: string) => new RegExp(`aria-label="${name}"[^>]*disabled`).test(html);
  const html = view(state({ design: { ...design, history: { undo: true, redo: false } } }));
  expect([off(html, "Rückgängig"), off(html, "Wiederholen")]).toEqual([false, true]);
  expect(off(view(state({ running: true, design: { ...design, running: true, history: { undo: true, redo: true } } })), "Rückgängig")).toBe(true);
});

test("Canvas: feste Größe statt Breiten, Elemente zum Einfügen, leer beginnen geht auch gesperrt", () => {
  const canvas = view(state({ design: { ...design, kind: "canvas", size: { width: 1080, height: 1350 } } }));
  for (const text of ["Rechteck", "Kreis", "1080 × 1350"]) expect(canvas).toContain(text);
  for (const text of ["Handy", "Breite in Pixeln"]) expect(canvas).not.toContain(text);
  expect(view(state())).not.toContain("Rechteck");
  expect(fitFrame({ width: 540, height: 500 }, 1080, 2000)).toEqual({ scale: 0.25, height: 2000 });
  const input = { kind: "canvas" as const, title: "P", purpose: "", audience: "", tone: "", size: { width: 1080, height: 1080 } };
  expect(designRequest(input, [])).toBeUndefined();
  expect(designRequest(input, [], true)).toMatchObject({ type: "design_create", kind: "canvas", blank: true, size: { width: 1080, height: 1080 } });
  expect(designRequest({ ...input, size: { width: 10, height: 1080 } }, [], true)).toBeUndefined();
  expect(designRequest({ ...input, kind: "webseite" }, [], true)).toBeUndefined();
});

test("auf der Canvas verspricht „Nach vorn“ keine Taste, die etwas anderes tut", () => {
  const props = (free: boolean) => renderToStaticMarkup(<DesignProps id="8" label="x" inspect={inspect} free={free} disabled={false} onOp={none} onTry={none} />);
  expect(props(false)).toContain("Alt + Pfeil");
  expect(props(true)).not.toContain("Alt + Pfeil");
});

test("Speichern bietet je Art die passenden Formate, und warnt bei Schrift im SVG", () => {
  const labels = (kind: UiDesign["kind"]) => exportChoices(kind, 390, false).map((c) => c.label);
  expect(labels("webseite")).toEqual(["HTML", "PNG", "PDF"]);
  expect(labels("logo")).toEqual(["SVG", "PNG 512", "PNG 1024", "ICO"]);
  expect(exportChoices("logo", 390, true)[0].hint).toContain("Schrift");
  const logo = view(state({ design: { ...design, kind: "logo" } }));
  for (const text of ["Hell", "Dunkel"]) expect(logo).toContain(text);
  for (const text of ["Handy", "Rechteck"]) expect(logo).not.toContain(text);
});

test("Varianten stehen nebeneinander, bis eine gewählt ist", () => {
  const ready = [{ version: 1, title: "Bildzeichen" }, { version: 2, title: "Wortmarke" }];
  const running = view(state({ running: true, design: { ...design, running: true, variants: { ready, coming: ["Monogramm"] } } }));
  for (const text of ["Bildzeichen", "Wortmarke", "Monogramm", "entsteht"]) expect(running).toContain(text);
  expect(running.match(/disabled=""[^>]*>Diese nehmen/g)).toHaveLength(2);
  const done = view(state({ design: { ...design, variants: { ready, coming: [] } } }));
  expect(done.match(/>Diese nehmen/g)).toHaveLength(2);
  expect(done).not.toMatch(/disabled=""[^>]*>Diese nehmen/);
  for (const text of ["Bearbeiten", "Speichern", "Fassung 3"]) expect(done).not.toContain(text);
  expect(done).toContain("Nimm erst eine Variante");
});
test("das Formular schlägt beim Logo drei Varianten vor", () => {
  const input = { kind: "logo" as const, title: "K", purpose: "P", audience: "", tone: "" };
  expect(designRequest({ ...input, variants: 3 }, [])).toMatchObject({ kind: "logo", variants: 3 });
  expect(designRequest({ ...input, kind: "canvas", size: { width: 100, height: 100 }, variants: 3 }, [], true)).not.toHaveProperty("variants");
});

test("im Logo gibt es Füllung und Linie statt Abständen, bei einer Gruppe keine Farben", () => {
  const props = (change: object) => renderToStaticMarkup(<DesignProps id="3" label="Kreis" inspect={{ ...inspect, parts: [], ...change } as never} free={false} disabled={false} onOp={none} onTry={none} />);
  const form = props({ svg: "form", fill: "#111111" });
  for (const text of ["Füllung", "Linie", "Nach vorn", "Duplizieren"]) expect(form).toContain(text);
  for (const text of ["Hintergrund", "Ecken", "Innen oben", "alle Breiten", "Schriftgröße"]) expect(form).not.toContain(text);
  expect(props({ svg: "text", parts: ["A"] })).toContain("Schriftgröße");
  expect(props({ svg: "gruppe" })).not.toContain("Füllung");
  expect(props({ svg: "logo", fixed: true })).not.toContain("Löschen");
  for (const change of [{ svg: "x" }, { fill: "red" }, { stroke: 1 }]) expect(canvasMessage({ type: "canvas", event: "select", id: "8", label: "", inspect: { ...inspect, ...change } })).toBeUndefined();
});

test("An Agent übergeben: Auftrag je Art, und was schon im Eingabefeld steht bleibt", () => {
  const page = handover({ ...design, kind: "webseite" }, '<img src="data:image/png;base64,x">');
  for (const text of ["design/kreis/entwurf.html", "data-d", "design/kreis/bilder/"]) expect(page).toContain(text);
  expect(handover({ ...design, kind: "webseite" }, "<p>x</p>")).not.toContain("bilder/");
  expect(handover({ ...design, kind: "logo" }, "<svg></svg>")).toStartWith("Verwende das Logo aus `design/kreis/entwurf.html`");
  expect(draftText("", { text: "neu", n: 1, below: true })).toBe("neu");
  expect(draftText("schon da\n", { text: "neu", n: 1, below: true })).toBe("schon da\n\nneu");
  expect(draftText("schon da", { text: "neu", n: 1 })).toBe("neu");
});
