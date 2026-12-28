import { expect, test } from "bun:test";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { planDigest } from "@/core/plan/overview";
import { tempDir } from "../helpers";
import { git } from "./model";
import { answer, office } from "./office";

const F = "```";
const PLAN = `# Regeln
- Kurz bleiben.

# T01 – Erste Aufgabe
Schreib etwas.

${F}bash
git add a.txt
git commit -m "feat: Eins"
${F}

# T02 – Zweite Aufgabe
Schreib noch etwas.

${F}bash
git add b.txt
git commit -m "feat: Zwei"
${F}
`;

/** Schreibt einen Plan ins Projekt und liefert seinen Digest. */
async function plan(projekt: string, datei: string, text = PLAN): Promise<string> {
  await writeFile(join(projekt, datei), text, "utf8");
  return planDigest(text);
}

test("Ein Raum nimmt einen Plan an: wartender Auftrag, Stand gezählt, Kopie Byte für Byte gleich", async () => {
  const { firma, root, folders, state } = await office();
  state.free = false;
  const digest = await plan(folders[0], "plan.md");
  const job = await firma.assignPlan("eins", "plan.md", digest);
  expect(job.status).toBe("wartet");
  expect(job.auftrag).toBe("Plan: Regeln");
  expect(job.plan).toEqual({ datei: "plan.md", titel: "Regeln", digest });
  expect(job.stand).toEqual({ erledigt: 0, gesamt: 2 });
  expect(await readFile(join(root, "auftraege", job.id, "plan.md"), "utf8")).toBe(PLAN);
});

test("Schon committete Aufgaben zählen als erledigt, ist alles offen, wird abgelehnt", async () => {
  const { firma, folders, state } = await office();
  state.free = false;
  const digest = await plan(folders[0], "plan.md");
  await git(folders[0], "commit", "--allow-empty", "-m", "feat: Eins");
  const job = await firma.assignPlan("eins", "plan.md", digest);
  expect(job.stand).toEqual({ erledigt: 1, gesamt: 2 });
  await firma.discard(job.id);
  await git(folders[0], "commit", "--allow-empty", "-m", "feat: Zwei");
  await expect(firma.assignPlan("eins", "plan.md", digest)).rejects.toThrow("nichts mehr offen");
});

test("Falscher Digest: abgelehnt, die Warteschlange bleibt leer", async () => {
  const { firma, folders, state } = await office();
  state.free = false;
  await plan(folders[0], "plan.md");
  await expect(firma.assignPlan("eins", "plan.md", "0".repeat(64))).rejects.toThrow("geändert, seit du ihn angesehen hast");
  expect((await firma.view()).auftraege).toEqual([]);
});

test("Ein Plan liegt nur einmal, nach dem Verwerfen geht es wieder", async () => {
  const { firma, folders, state } = await office();
  state.free = false;
  const digest = await plan(folders[0], "plan.md");
  const job = await firma.assignPlan("eins", "plan.md", digest);
  await expect(firma.assignPlan("eins", "plan.md", digest)).rejects.toThrow("liegt schon bei");
  await firma.discard(job.id);
  expect((await firma.assignPlan("eins", "plan.md", digest)).status).toBe("wartet");
});

test("Nur Pläne des eigenen Projekts, fremde Ordner bleiben draußen", async () => {
  const { firma, folders, state } = await office();
  await plan(folders[0], "plan.md");
  await writeFile(join(folders[0], "fremd.md"), PLAN, "utf8");
  await expect(firma.assignPlan("eins", "../fremd.md", planDigest(PLAN))).rejects.toThrow();
  await expect(firma.assignPlan("eins", "fehlend.md", planDigest(PLAN))).rejects.toThrow();
  expect((await firma.view()).auftraege).toEqual([]);
  expect(await firma.plans(folders[0])).toEqual([{ file: "fremd.md", title: "Regeln", tasks: 2, committed: 0 }, { file: "plan.md", title: "Regeln", tasks: 2, committed: 0 }]);
  state.reply = answer({ id: "eins", art: "gemeinschaft", stellen: [] });
  await firma.propose("Ohne Projekt");
  state.free = false;
  await expect(firma.plans(folders[1])).rejects.toThrow("gehört zu keinem Raum");
  await expect(firma.planOverview(folders[1], "plan.md")).rejects.toThrow("gehört zu keinem Raum");
});

test("Im Raum sitzt nur ein Tester: der Plan geht an den Entwickler", async () => {
  const { firma, folders, state } = await office([{ id: "eins", projekt: "P1", stellen: [{ rolle: "entwickler", anzahl: 1 }, { rolle: "tester", anzahl: 1 }] }]);
  state.free = false;
  const digest = await plan(folders[0], "plan.md");
  const job = await firma.assignPlan("eins", "plan.md", digest);
  const { agenten } = await firma.view();
  expect(agenten.find((agent) => agent.id === job.agent)!.rolle).toBe("entwickler");
});
