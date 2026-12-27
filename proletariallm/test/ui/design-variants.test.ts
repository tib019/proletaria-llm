import { afterEach, expect, setDefaultTimeout, test } from "bun:test";
import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { shutdownRuntime } from "@/core/app/runtime";
import type { ProviderRequest, ProviderStreamEvent } from "@/provider/core/contracts";
import { findBrowser } from "@/runtime/documents/render";
import { cleanUp, create, html, idle, page, runtime, say, setup, write } from "./design-setup";

// Nach jedem Schreiben misst ein echter Browser nach
setDefaultTimeout(20_000);
afterEach(cleanUp);
const three = { ...create, variants: 3 as const };
const promptOf = (request: ProviderRequest) => JSON.stringify(request.messages);
test("Varianten: drei Richtungen, jede für sich, danach wählen", async () => {
  const { cwd, hub, requests } = await setup([[write(page("<p>eins</p>"))], say, [write(page("<p>zwei</p>"))], say, [write(page("<p>drei</p>"))], say, say]);
  await hub.handle(three); await idle(hub);
  const { design } = hub.snapshot();
  expect(design!.versions).toEqual([1, 2, 3]);
  expect(design!.variants).toMatchObject({ ready: [{ version: 1 }, { version: 2 }, { version: 3 }], coming: [] });
  const starts = [requests[0], requests[2], requests[4]].map(promptOf);
  expect(new Set(starts.map((s) => /Richtung: [^.]+/.exec(s)?.[0])).size).toBe(3);
  // Jede beginnt von vorn: weder Gespräch noch Quelltext der vorigen
  expect(starts[1]).not.toContain("eins");
  expect(starts[2]).not.toContain("zwei");
  await expect(hub.handle({ type: "design_send", name: "lesekreis", text: "x" })).rejects.toThrow("Variante");
  await expect(hub.handle({ type: "design_restore", name: "lesekreis", version: 1 })).rejects.toThrow("Variante");
  await expect(hub.handle({ type: "design_pick", name: "lesekreis", version: 9 })).rejects.toThrow("Variante");
  // Ungewählt geschlossen: Der Vergleich ist wieder da
  await hub.handle({ type: "design_close" });
  await hub.handle({ type: "design_open", name: "lesekreis" });
  expect(hub.snapshot().design!.variants!.ready).toHaveLength(3);
  await hub.handle({ type: "design_pick", name: "lesekreis", version: 2 });
  const picked = hub.snapshot().design!;
  expect(picked.variants).toBeUndefined();
  expect(picked.versions).toEqual([1, 2, 3, 4]);
  expect(await html(hub)).toContain("zwei");
  expect(picked.items.filter((i) => i.kind === "user")).toHaveLength(1);
  expect(await readdir(join(cwd, ".proletaria", "design"))).toEqual(["lesekreis.json"]);
  await hub.handle({ type: "design_send", name: "lesekreis", text: "größer" }); await idle(hub);
  expect(promptOf(requests[6])).toContain("zwei");
  expect(promptOf(requests[6])).not.toContain("drei</p>");
});

test("Varianten: Anhalten nach der ersten lässt genau diese wählen", async () => {
  const { hub, requests } = await setup([[write(page("<p>eins</p>"))], say, async () => { await hub.handle({ type: "stop" }); return say; }]);
  await hub.handle(three); await idle(hub);
  expect(requests).toHaveLength(3);
  expect(hub.snapshot().design!.variants).toMatchObject({ ready: [{ version: 1 }], coming: [] });
  await hub.handle({ type: "design_pick", name: "lesekreis", version: 1 });
  expect(await html(hub)).toContain("eins");
});

test("Varianten: eine misslungene fehlt, die anderen bleiben; misslingen alle, geht es gewöhnlich weiter", async () => {
  const { hub } = await setup([[write(page("<p>eins</p>"))], say, say, [write(page("<p>drei</p>"))], say]);
  await hub.handle(three); await idle(hub);
  const { variants, items } = hub.snapshot().design!;
  expect(variants!.ready.map((v) => v.version)).toEqual([1, 2]);
  expect(new Set(variants!.ready.map((v) => v.title)).size).toBe(2);
  expect(items.some((i) => i.kind === "notice" && i.text.includes("nicht zustande gekommen"))).toBe(true);
  await shutdownRuntime(runtime!);
  const none = await setup([say]);
  await none.hub.handle(three); await idle(none.hub);
  expect(none.hub.snapshot().design!.variants).toBeUndefined();
  await none.hub.handle({ type: "design_send", name: "lesekreis", text: "nochmal" }); await idle(none.hub);
  expect(promptOf(none.requests.at(-1)!)).toContain("Neue Leute einladen");
});

test("Varianten: beim Logo von selbst drei, sonst eine; andere Zahlen gelten nicht", async () => {
  const { hub, requests } = await setup([say]);
  await hub.handle({ ...create, kind: "logo" }); await idle(hub);
  expect(requests).toHaveLength(3);
  expect(requests.map(promptOf).join()).toContain("Wortmarke");
  await hub.handle(create); await idle(hub);
  expect(requests).toHaveLength(4);
  await expect(hub.handle({ ...create, variants: 40 as never })).rejects.toThrow("Varianten");
});

const withEyes = () => { const provider = runtime!.providerRegistry.get("x"); runtime!.providerRegistry.get = () => ({ ...provider, stream: provider.stream.bind(provider), vision: async () => true }); };
const sees = (request: ProviderRequest) => request.messages.some((m) => m.parts.some((p) => p.type === "image" && p.data));
const editText = (from: string, to: string): ProviderStreamEvent => ({ type: "tool_call", toolName: "design_edit", toolCallId: crypto.randomUUID(), input: { edits: [{ old_string: from, new_string: to }] } });
test.skipIf(!findBrowser())("nach dem ersten Entwurf sieht das Modell ihn einmal an, danach nicht mehr", async () => {
  const { hub, requests } = await setup([[write(page("<p>eins</p>"))], say, [editText(">eins", ">besser")], say, [editText(">besser", ">zwei")], say]);
  withEyes();
  await hub.handle(create); await idle(hub);
  expect(requests).toHaveLength(4);
  expect(requests.map(sees)).toEqual([false, false, true, true]);
  // Der Stand vor dem Nachbessern bleibt als Fassung
  expect(hub.snapshot().design!.versions).toEqual([1, 2]);
  const live = hub.snapshot().design!.items;
  expect(live.filter((i) => i.kind === "user")).toHaveLength(1);
  expect(live.some((i) => i.kind === "notice" && i.text.startsWith("Selbst geprüft"))).toBe(true);
  await hub.handle({ type: "design_send", name: "lesekreis", text: "zwei" }); await idle(hub);
  expect(requests).toHaveLength(6);
  // Das alte Bild zeigt nicht mehr den Stand und geht nicht noch einmal mit
  expect(sees(requests[4])).toBe(false);
  await hub.handle({ type: "design_close" }); await hub.handle({ type: "design_open", name: "lesekreis" });
  const { items } = hub.snapshot().design!;
  expect(items.filter((i) => i.kind === "user")).toHaveLength(2);
  expect(items.some((i) => i.kind === "notice" && i.text.startsWith("Selbst geprüft"))).toBe(true);
}, 20_000);
test("nicht angesehen wird ohne Bildmodell, abgeschaltet und bei Varianten", async () => {
  const blind = await setup([[write(page("<p>eins</p>"))], say]);
  await blind.hub.handle(create); await idle(blind.hub);
  expect(blind.requests).toHaveLength(2);
  await shutdownRuntime(runtime!);
  const off = await setup([[write(page("<p>eins</p>"))], say]);
  withEyes();
  await off.hub.handle({ ...create, check: false }); await idle(off.hub);
  expect(off.requests).toHaveLength(2);
  await shutdownRuntime(runtime!);
  const many = await setup([[write(page("<p>eins</p>"))], say, [write(page("<p>zwei</p>"))], say, [write(page("<p>drei</p>"))], say]);
  withEyes();
  await many.hub.handle(three); await idle(many.hub);
  expect(many.requests).toHaveLength(6);
}, 20_000);

test("fehlen die Fassungen der Varianten, geht es ohne Wahl weiter", async () => {
  const { cwd, hub } = await setup([[write(page("<p>eins</p>"))], say, [write(page("<p>zwei</p>"))], say, [write(page("<p>drei</p>"))], say]);
  await hub.handle(three); await idle(hub);
  await hub.handle({ type: "design_close" });
  const folder = join(cwd, "design", "lesekreis", "fassungen");
  for (const file of ["001.html", "003.html"]) await rm(join(folder, file));
  await hub.handle({ type: "design_open", name: "lesekreis" });
  expect(hub.snapshot().design!.variants!.ready.map((v) => v.version)).toEqual([2]);
  await hub.handle({ type: "design_close" });
  await rm(join(folder, "002.html"));
  await hub.handle({ type: "design_open", name: "lesekreis" });
  expect(hub.snapshot().design!.variants).toBeUndefined();
  await hub.handle({ type: "design_send", name: "lesekreis", text: "neu" }); await idle(hub);
});
