import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { allSteps, applyEvent, emptyState, runningStep, type UiEvent, type UiJob, type UiState } from "@/client/web/state";
import { Inspector } from "@/client/web/ui/Inspector";
import { runningJobsLabel } from "@/client/web/ui/labels";
import { UiHub, type HubDeps } from "@/client/web/hub";
import { createToolServices } from "@/runtime/tools";
import { bashTool, killShellTool } from "@/runtime/tools/core/bashTool";
import { createPermissionContext } from "@/policy/permissions";

const job = (id: string, more: Partial<UiJob> = {}): UiJob => ({
  id, kind: "agent", title: `Auftrag ${id}`, agent: "general-purpose", model: "m", prompt: "Lies alles", status: "running", startedAt: 1000, endedAt: null, items: [], output: "", planned: false, stoppable: true, ...more
});
const state = (...events: UiEvent[]): UiState => events.reduce(applyEvent, emptyState());
const until = async (check: () => boolean) => { for (let i = 0; i < 600 && !check(); i += 1) await Bun.sleep(10); expect(check()).toBe(true); };

function setup(runTurn: (hub: UiHub) => Promise<void>) {
  const services = createToolServices();
  let hub: UiHub;
  hub = new UiHub({
    services, runTurn: () => runTurn(hub), items: () => [], status: () => emptyState().status, newSession: async () => undefined
  } as unknown as HubDeps);
  return { hub, services };
}
const context = (services: ReturnType<typeof createToolServices>) => ({ cwd: process.cwd(), sessionId: "s", permissionContext: createPermissionContext({ mode: "bypassPermissions" }), services });

test("Schritte eines Subagenten landen in seinem Verlauf, nicht im Hauptverlauf", () => {
  const s = state(
    { type: "tool_start", name: "task", input: { description: "Suche" } },
    { type: "job", job: job("a") },
    { type: "job_step", id: "a", step: { type: "text", text: "Ich " } },
    { type: "job_step", id: "a", step: { type: "text", text: "lese." } },
    { type: "job_step", id: "a", step: { type: "tool_start", name: "edit", input: { file_path: "x.ts", old_string: "a", new_string: "b" } } }
  );
  expect(s.items).toHaveLength(1);
  expect(s.jobs[0].items.map((i) => i.kind)).toEqual(["assistant", "tool"]);
  // Eine Rückfrage muss die Änderung des Subagenten zeigen, nicht den Aufruf, der ihn gestartet hat
  expect(runningStep(s)?.name).toBe("edit");
  expect(allSteps(s).map((i) => i.name)).toEqual(["task", "edit"]);
});
test("Ende: Status und Dauer stehen fest, offene Schritte gelten als gescheitert", () => {
  const s = state({ type: "job", job: job("a") }, { type: "job_step", id: "a", step: { type: "tool_start", name: "bash", input: { command: "x" } } }, { type: "job_end", id: "a", status: "stopped", at: 6000 });
  expect(s.jobs[0]).toMatchObject({ status: "stopped", endedAt: 6000 });
  expect(s.jobs[0].items[0]).toMatchObject({ status: "failed" });
  expect(runningStep(s)).toBeUndefined();
});
test("Plan-Agenten zählen bei den Änderungen nicht doppelt, alte fertige Aufgaben fallen heraus, laufende nie", () => {
  expect(allSteps(state({ type: "job", job: job("p", { planned: true }) }, { type: "job_step", id: "p", step: { type: "tool_start", name: "edit", input: {} } }))).toEqual([]);
  const s = state({ type: "job", job: job("läuft") }, ...Array.from({ length: 40 }, (_, i): UiEvent => ({ type: "job", job: job(`${i}`, { status: "done", endedAt: 2000 }) })));
  expect(s.jobs).toHaveLength(30);
  expect(s.jobs[0].id).toBe("läuft");
  expect(s.jobs.at(-1)!.id).toBe("39");
});
test("Anzeige: Liste, Detail mit Stopp, fertige ohne Stopp", () => {
  const running = state({ type: "job", job: job("a") }, { type: "job_step", id: "a", step: { type: "text", text: "Fertig gelesen" } });
  expect(renderToStaticMarkup(<Inspector state={running} />)).toContain("Hintergrundaufgaben");
  const detail = renderToStaticMarkup(<Inspector state={running} job="a" />);
  for (const text of ["Auftrag a", "Lies alles", "Fertig gelesen", "Anhalten", "Zurück zur Übersicht"]) expect(detail).toContain(text);
  expect(renderToStaticMarkup(<Inspector state={applyEvent(running, { type: "job_end", id: "a", status: "done", at: 2000 })} job="a" />)).not.toContain("Anhalten");
  expect(runningJobsLabel([job("a"), job("b", { kind: "shell" })])).toBe("1 Subagent arbeitet · 1 Befehl läuft im Hintergrund");
});
test("Hub: Subagent meldet sich an und ab, Anhalten trifft nur ihn", async () => {
  let release = () => {};
  const { hub, services } = setup(async (h) => {
    let stopped = false;
    const run = h.events.onAgentStart!({ title: "Suche", agent: "x", prompt: "p", model: "m", stop: () => { stopped = true; release(); } });
    run.onToolStart?.("read", { file_path: "a.ts" });
    await new Promise<void>((done) => { release = done; });
    run.onEnd(stopped ? "stopped" : "done");
  });
  await hub.handle({ type: "send", text: "los" });
  await until(() => hub.snapshot().jobs[0]?.items.length === 1);
  await hub.handle({ type: "stop_job", id: "unbekannt" });
  expect(hub.snapshot().jobs[0].status).toBe("running");
  await hub.handle({ type: "stop_job", id: hub.snapshot().jobs[0].id });
  await until(() => !hub.snapshot().running);
  expect(hub.snapshot().jobs[0].status).toBe("stopped");
  expect(services.signal!.aborted).toBe(false);
});
test("Hub: Hintergrundbefehle erscheinen mit Ausgabe, enden von selbst oder per Knopf und überstehen eine neue Sitzung", async () => {
  const start = async (h: UiHub, command: string) => { h.events.onToolEnd?.("bash", await bashTool.execute({ command, run_in_background: true }, context(services))); };
  const { hub, services } = setup(async (h) => { await start(h, "echo hallo"); await start(h, "echo da; sleep 60"); });
  await hub.handle({ type: "send", text: "los" });
  await until(() => hub.snapshot().jobs[0]?.status === "done" && hub.snapshot().jobs[1]?.output.includes("da"));
  expect(hub.snapshot().jobs[0].output).toContain("hallo");
  await hub.handle({ type: "new_session" });
  expect(hub.snapshot().jobs).toHaveLength(2);
  const long = hub.snapshot().jobs[1];
  expect(long.status).toBe("running");
  await hub.handle({ type: "stop_job", id: long.id });
  await until(() => hub.snapshot().jobs[1].status === "stopped");
}, 15_000);
test("Hub: Beendet der Agent den Befehl selbst, bleibt er nicht als laufend stehen", async () => {
  const { hub, services } = setup(async (h) => {
    const started = await bashTool.execute({ command: "sleep 60", run_in_background: true }, context(services));
    h.events.onToolEnd?.("bash", started);
    h.events.onToolEnd?.("kill_shell", await killShellTool.execute({ shell_id: (started.structuredData as { bash_id: string }).bash_id }, context(services)));
  });
  await hub.handle({ type: "send", text: "los" });
  await until(() => hub.snapshot().jobs[0]?.status === "stopped");
}, 15_000);
test("der Schreibstand eines Subagenten steht bei ihm und endet mit seinem Aufruf", () => {
  const events: UiEvent[] = [{ type: "job", job: job("a") }, { type: "job_step", id: "a", step: { type: "tool_progress", name: "write", path: "b.ts", chars: 10 } }];
  expect(state(...events).writing).toBeUndefined();
  expect(state(...events).jobs[0].writing).toMatchObject({ path: "b.ts" });
  expect(state(...events, { type: "job_step", id: "a", step: { type: "tool_start", name: "write", input: {} } }).jobs[0].writing).toBeUndefined();
});
test("der Hub reicht den Schreibstand an die Oberfläche weiter", () => {
  const { hub } = setup(async () => undefined);
  hub.events.onToolProgress?.({ toolName: "write", path: "c.ts", chars: 5 });
  expect(hub.snapshot().writing).toEqual({ name: "write", path: "c.ts", chars: 5 });
});
