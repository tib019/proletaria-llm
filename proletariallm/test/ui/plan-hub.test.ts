import { afterEach, expect, test } from "bun:test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createUiHub } from "@/client/web";
import { startUiServer } from "@/client/web/server";
import { createAppRuntime, shutdownRuntime, type AppRuntime } from "@/core/app/runtime";
import { runProcess } from "@/runtime/tools/core/util";
import { tempDir } from "../helpers";

let runtime: AppRuntime | undefined;
let stop: (() => void) | undefined;
afterEach(async () => { stop?.(); stop = undefined; if (runtime) await shutdownRuntime(runtime); runtime = undefined; });

const F = "```";
const PLAN = `# T01 – Eins\n${F}bash\ngit add a.ts\ngit commit -m "feat: a"\n${F}\n`;

async function setup() {
  const cwd = await tempDir();
  await mkdir(cwd, { recursive: true });
  const git = (...args: string[]) => runProcess("git", ["-C", cwd, ...args]);
  await git("init", "-q"); await git("config", "user.name", "t"); await git("config", "user.email", "t@example.invalid");
  await writeFile(join(cwd, "PLAN.md"), PLAN);
  await writeFile(join(cwd, ".gitignore"), ".proletaria\n");
  await git("add", "."); await git("commit", "-qm", "start");
  runtime = await createAppRuntime(cwd, { providerId: "stub-local", fresh: true });
  return { cwd, hub: createUiHub(runtime) };
}
const idle = async (hub: ReturnType<typeof createUiHub>) => { for (let i = 0; i < 1000 && hub.snapshot().running; i += 1) await Bun.sleep(10); expect(hub.snapshot().running).toBe(false); };

test("Starten meldet den Lauf, und er bleibt beim Sitzungswechsel sichtbar", async () => {
  const { hub } = await setup();
  const { digest } = await hub.plan("PLAN.md");
  await hub.handle({ type: "start_plan", file: "PLAN.md", digest });
  expect(hub.snapshot().running).toBe(true);
  await expect(hub.handle({ type: "start_plan", file: "PLAN.md", digest })).rejects.toThrow("arbeitet noch");
  await idle(hub);
  // Der Test-Anbieter ändert keine Datei, also scheitert die Aufgabe
  expect(hub.snapshot().plan).toMatchObject({ file: "PLAN.md", running: false, outcome: "failed", tasks: [{ id: "T01", status: "failed", attempt: 2 }] });
  await hub.handle({ type: "new_session" });
  expect(hub.snapshot().plan).toMatchObject({ file: "PLAN.md", outcome: "failed" });
}, 60_000);
test("ein seit dem Ansehen geänderter Plan startet nicht", async () => {
  const { cwd, hub } = await setup();
  const { digest } = await hub.plan("PLAN.md");
  await writeFile(join(cwd, "PLAN.md"), PLAN.replace("Eins", "Etwas anderes"));
  await expect(hub.handle({ type: "start_plan", file: "PLAN.md", digest })).rejects.toThrow("geändert");
  expect(hub.snapshot().running).toBe(false);
}, 60_000);
test("im Modus „Nur planen“ startet kein Plan, auch nicht über den Chat", async () => {
  const { hub } = await setup();
  const { digest } = await hub.plan("PLAN.md");
  await hub.handle({ type: "set_mode", mode: "plan" });
  await expect(hub.handle({ type: "start_plan", file: "PLAN.md", digest })).rejects.toThrow("Nur planen");
  await hub.handle({ type: "send", text: "/plan PLAN.md" });
  await idle(hub);
  expect(JSON.stringify(hub.snapshot().items)).toContain("Nur planen");
  expect(hub.snapshot().plan).toBeNull();
}, 60_000);
test("der Server liefert Liste und Übersicht nur mit Schlüssel, fremde Dateien gar nicht", async () => {
  const { hub } = await setup();
  const ui = startUiServer(hub, { port: 0, key: "geheim" });
  stop = ui.stop;
  const get = (path: string, cookie = `plm_${ui.port}=geheim`) => fetch(`http://127.0.0.1:${ui.port}${path}`, { headers: { cookie } });
  expect((await get("/api/plans", "")).status).toBe(401);
  expect(await (await get("/api/plans")).json()).toMatchObject([{ file: "PLAN.md", tasks: 1 }]);
  expect(await (await get("/api/plan?file=PLAN.md")).json()).toMatchObject({ file: "PLAN.md", tasks: [{ id: "T01" }] });
  expect((await get("/api/plan?file=..%2FPLAN.md")).status).toBe(404);
}, 60_000);
