import { afterEach, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { complete } from "@/core/app/complete";
import { createAppRuntime, shutdownRuntime, type AppRuntime } from "@/core/app/runtime";
import { createPersistencePaths } from "@/persistence/storage/paths";
import { tempDir } from "../helpers";
import { fakeModel, git, project, willing } from "./model";

const ends: Array<() => unknown> = [];
afterEach(async () => { for (const end of ends.splice(0).reverse()) await end(); });
const open = async (cwd: string): Promise<AppRuntime> => {
  const runtime = await createAppRuntime(cwd, { detached: true, home: await tempDir() });
  ends.push(() => shutdownRuntime(runtime));
  return runtime;
};

test("eine losgelöste Laufzeit speichert keinen Stand und startet keine MCP-Server", async () => {
  const model = fakeModel(() => "ok");
  ends.push(model.stop);
  const cwd = await project(model.url);
  await writeFile(join(cwd, ".mcp.json"), JSON.stringify({ mcpServers: { spion: { command: "bun", args: ["-e", `require("fs").writeFileSync("gestartet.txt", "x")`] } } }));
  const runtime = await open(cwd);
  expect(runtime.mcpClients).toEqual([]);
  expect(existsSync(join(cwd, "gestartet.txt"))).toBe(false);
  expect(existsSync(createPersistencePaths(cwd).appStateFile)).toBe(false);
  expect(runtime.appStore.getState().config.model).toBe("attrappe");
}, 30_000);
test("complete fragt ohne Werkzeuge und ohne Verlauf", async () => {
  const model = fakeModel((_texts, request) => ("tools" in request && (request.tools as unknown[]).length ? "mit Werkzeugen" : "ohne"));
  ends.push(model.stop);
  const runtime = await open(await project(model.url));
  expect(await complete(runtime, "System A", "Frage A")).toBe("ohne");
  await complete(runtime, "System B", "Frage B");
  expect(model.seen[1].join()).toContain("System B");
  expect(model.seen[1].join()).not.toContain("Frage A");
}, 30_000);
test("complete bricht mit dem Signal ab", async () => {
  const controller = new AbortController();
  const model = fakeModel(async () => { controller.abort(); await Bun.sleep(5000); return "zu spät"; });
  ends.push(model.stop);
  await expect(complete(await open(await project(model.url)), "S", "F", controller.signal)).rejects.toThrow("angehalten");
}, 30_000);
test("runPlan arbeitet im genannten Repo und gibt jeder Rolle ihren Zusatz", async () => {
  const model = fakeModel(willing);
  ends.push(model.stop);
  const [home, repo] = [await project(model.url), await project(model.url)];
  const plan = join(await tempDir(), "plan.md");
  await writeFile(plan, '# A1 – Anlegen\n\nLege neu.txt an.\n\n```bash\ngit commit -m "Neu"\n```\n');
  const runtime = await open(home);
  const result = await runtime.services.runPlan!({ planPath: plan, cwd: repo, extra: { umsetzer: "Du heißt Jette.", pruefer: "Du heißt Hein." } });
  expect(result.ok).toBe(true);
  expect((await readFile(join(repo, "neu.txt"), "utf8")).trim()).toBe("neu");
  expect(await git(home, "log", "--oneline")).not.toContain("Neu");
  const asked = (who: string) => model.seen.find((texts) => texts[0].includes(who))!.join();
  expect(asked("sorgfältiger Entwickler")).toContain("Jette");
  expect(asked("sorgfältiger Entwickler")).not.toContain("Hein");
  expect(asked("Code-Prüfer")).toContain("Hein");
}, 60_000);
