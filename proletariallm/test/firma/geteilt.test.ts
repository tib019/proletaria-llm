import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Firma, type FirmaDeps } from "@/core/firma/firma";
import { integrate } from "@/core/firma/integrate";
import { planDigest } from "@/core/plan/overview";
import { git } from "./model";
import { office } from "./office";

const F = "```";
const task = (id: string, braucht: string) => `# ${id} – Datei ${id}\nSchreib ${id}.txt.\n\nBraucht: ${braucht}\n\n${F}bash\ngit add ${id}.txt\ngit commit -m "feat: ${id}"\n${F}\n`;
const PLAN = ["# Regeln\n- Kurz bleiben.\n", task("T01", "nichts"), task("T02", "T01"), task("T03", "T01"), task("T04", "T02, T03")].join("\n");

type Office = Awaited<ReturnType<typeof office>>;
type Run = Office["runs"][number];

const until = async (check: () => boolean | Promise<boolean>) => { for (let i = 0; i < 400 && !(await check()); i += 1) await Bun.sleep(10); expect(await check()).toBe(true); };

async function shared({ people = 2, markdown = PLAN, before = async (_folder: string) => {}, over = {} as Partial<FirmaDeps> } = {}) {
  const o = await office([{ id: "eins", projekt: "P1", stellen: [{ rolle: "entwickler", anzahl: people }] }], { slots: 2, ...over });
  await writeFile(join(o.folders[0], "plan.md"), markdown);
  await before(o.folders[0]);
  const { id } = await o.firma.assignPlan("eins", "plan.md", planDigest(markdown));
  const jobs = async (firma = o.firma) => (await firma.view()).auftraege;
  const collector = async (firma = o.firma) => (await jobs(firma)).find((j) => j.id === id)!;
  const part = async (aufgabe: string, firma = o.firma) => (await jobs(firma)).find((j) => j.teil?.aufgabe === aufgabe)!;
  /** Der n-te Lauf dieser Aufgabe */
  const running = async (aufgabe: string, n = 1): Promise<Run> => {
    const found = () => o.runs.filter((r) => r.order.aufgabe === aufgabe);
    await until(() => found().length >= n);
    return found()[n - 1];
  };
  return { ...o, id, jobs, collector, part, running };
}

/** Was der Arbeitsprozess bis „bereit“ täte: die Aufgabe bauen und committen. */
async function ready(run: Run, file = `${run.order.aufgabe}.txt`, message = `feat: ${run.order.aufgabe}`) {
  run.emit({ type: "plan", event: { type: "start", file: "plan.md", tasks: [{ id: run.order.aufgabe!, title: "x" }], at: 1 } });
  run.emit({ type: "plan", event: { type: "phase", task: run.order.aufgabe!, phase: "umsetzen", attempt: 0, at: 1 } });
  await writeFile(join(run.order.workspace, file), `${run.order.aufgabe}\n`);
  await git(run.order.workspace, "add", ".");
  await git(run.order.workspace, "commit", "-m", message);
  run.emit({ type: "bereit" });
}
/** Nach „weiter“: wirklich einholen und das Ergebnis melden. */
async function join_(run: Run) {
  await until(() => run.gone);
  const result = await integrate({ workspace: run.order.workspace, sammelzweig: run.order.sammelzweig!, checks: [], run: async () => ({ ok: true, output: "" }) });
  run.emit({ type: "eingeholt", ...result });
  expect(result.ok).toBe(true);
}
async function build(run: Run, file?: string, message?: string) {
  await ready(run, file, message);
  await join_(run);
  run.end("done");
}
const head = (dir: string, ref = "HEAD") => git(dir, "rev-parse", ref);
const branches = (dir: string) => git(dir, "branch", "--list", "firma/*");

test("ein Raum arbeitet die Aufgaben nach ihren Abhängigkeiten ab und Tobi nimmt einmal ab", async () => {
  const o = await shared();
  const first = await o.running("T01");
  await Bun.sleep(100);
  expect(o.runs).toHaveLength(1);
  expect((await o.collector()).status).toBe("arbeitet");
  expect((await o.jobs()).filter((j) => j.teil)).toHaveLength(4);
  await build(first);
  const [two, three] = [await o.running("T02"), await o.running("T03")];
  expect(two.order.workspace).not.toBe(three.order.workspace);
  expect(two.order.teile).toEqual(["T01", "T02", "T03", "T04"]);
  expect(existsSync(join(three.order.workspace, "T01.txt"))).toBe(true);
  await ready(two);
  await until(() => two.gone);
  await ready(three);
  await Bun.sleep(100);
  // Nur eines holt gleichzeitig ein
  expect(three.gone).toBe(false);
  await join_(two);
  await until(() => three.gone);
  await join_(three);
  two.end("done");
  three.end("done");
  await build(await o.running("T04"));
  const job = await o.wait(o.id, "zur_abnahme");
  expect(job.stand).toEqual({ erledigt: 4, gesamt: 4 });
  expect(job.plan?.fertig).toBe(true);
  expect((await o.firma.view()).agenten.reduce((sum, a) => sum + a.akte.auftraege, 0)).toBe(4);
  expect(await o.firma.diff(o.id)).toContain("T04.txt");
  await o.firma.accept(o.id);
  for (const id of ["T01", "T02", "T03", "T04"]) expect(existsSync(join(o.folders[0], `${id}.txt`))).toBe(true);
  expect(await branches(o.folders[0])).toBe("");
  for (const run of o.runs) expect(existsSync(run.order.workspace)).toBe(false);
  expect((await o.jobs()).map((j) => [j.id, j.status])).toEqual([[o.id, "fertig"]]);
});

test("an eine Person gegeben entsteht kein Sammelauftrag", async () => {
  const o = await office();
  await writeFile(join(o.folders[0], "plan.md"), PLAN);
  const person = (await o.firma.view()).agenten[0].id;
  const job = await o.firma.assignPlan(person, "plan.md", planDigest(PLAN));
  expect(job).toMatchObject({ agent: person });
  expect(job.geteilt).toBeUndefined();
  const run = await o.run(1);
  expect(run.order.aufgabe).toBeUndefined();
  expect(run.order.sammelzweig).toBeUndefined();
  expect((await o.firma.view()).auftraege).toHaveLength(1);
});

test("unbrauchbare Braucht-Zeilen und ein Raum nur mit Testern werden abgelehnt", async () => {
  const o = await office([{ id: "eins", projekt: "P1", stellen: [{ rolle: "tester", anzahl: 1 }] }]);
  await writeFile(join(o.folders[0], "plan.md"), PLAN);
  await expect(o.firma.assignPlan("eins", "plan.md", planDigest(PLAN))).rejects.toThrow("niemand");
  const circle = [task("T01", "T02"), task("T02", "T01")].join("\n");
  await writeFile(join(o.folders[0], "kreis.md"), circle);
  const person = (await o.firma.view()).agenten[0].id;
  await expect(o.firma.assignPlan(person, "kreis.md", planDigest(circle))).rejects.toThrow("im Kreis");
  expect((await o.firma.view()).auftraege).toHaveLength(0);
});

test("scheitert eine Aufgabe, laufen die anderen weiter, und Zurückgeben startet nur sie", async () => {
  const o = await shared();
  await build(await o.running("T01"));
  const [two, three] = [await o.running("T02"), await o.running("T03")];
  two.emit({ type: "plan", event: { type: "start", file: "plan.md", tasks: [{ id: "T02", title: "x" }], at: 1 } });
  await writeFile(join(two.order.workspace, "T02.txt"), "halbfertig\n");
  two.end("failed", "Test rot");
  await until(async () => (await o.part("T02")).status === "gescheitert");
  expect((await o.collector()).status).toBe("arbeitet");
  await build(three);
  const job = await o.wait(o.id, "gescheitert");
  expect(job.bericht).toContain("T02 ist gescheitert:\nTest rot");
  expect(job.stand).toEqual({ erledigt: 2, gesamt: 4 });
  expect(o.runs).toHaveLength(3);
  await o.firma.sendBack(o.id, "Nimm die kurze Form.");
  const again = await o.running("T02", 2);
  expect((await o.collector()).bericht).toBeUndefined();
  for (const text of ["Rückmeldung zu T02", "Nimm die kurze Form.", "Test rot", "+halbfertig"]) expect(again.order.umsetzer).toContain(text);
  expect(o.runs).toHaveLength(4);
  await build(again);
  await build(await o.running("T04"));
  await o.wait(o.id, "zur_abnahme");
});

test("wer gescheitert ist, übernimmt die nächste Aufgabe in einem sauberen Ordner", async () => {
  const markdown = [task("T01", "nichts"), task("T02", "nichts")].join("\n");
  const o = await shared({ people: 1, markdown });
  const one = await o.running("T01");
  one.emit({ type: "plan", event: { type: "start", file: "plan.md", tasks: [{ id: "T01", title: "x" }], at: 1 } });
  await writeFile(join(one.order.workspace, "halb.txt"), "halb\n");
  one.end("failed", "rot");
  const two = await o.running("T02");
  expect(two.order.workspace).toBe(one.order.workspace);
  expect(existsSync(join(two.order.workspace, "halb.txt"))).toBe(false);
  expect(await git(two.order.workspace, "status", "--porcelain")).toBe("");
});

test("beim Einholen mit Konflikt beginnt die Aufgabe einmal neu, beim zweiten Mal gilt sie als gescheitert", async () => {
  const o = await shared({ markdown: task("T01", "nichts") });
  const first = await o.running("T01");
  const conflict = async (run: Run) => {
    await ready(run);
    await until(() => run.gone);
    run.emit({ type: "eingeholt", ok: false, grund: "konflikt", text: "Konflikt in a.txt" });
    run.end("failed", "Konflikt in a.txt");
  };
  await conflict(first);
  const second = await o.running("T01", 2);
  expect(second.order.workspace).toBe(first.order.workspace);
  expect(existsSync(join(second.order.workspace, "T01.txt"))).toBe(false);
  for (const text of ["Konflikt in a.txt", "+T01"]) expect(second.order.umsetzer).toContain(text);
  expect(second.order.pruefer).not.toContain("Konflikt");
  expect((await o.part("T01")).neustarts).toBe(1);
  await conflict(second);
  expect((await o.wait(o.id, "gescheitert")).bericht).toContain("Konflikt in a.txt");
});

test("die Sperre wird auch frei, wenn ein Prozess ohne „eingeholt“ endet oder wartend angehalten wird", async () => {
  const markdown = [task("T01", "nichts"), task("T02", "nichts")].join("\n");
  const o = await shared({ markdown });
  const [one, two] = [await o.running("T01"), await o.running("T02")];
  await ready(one);
  await until(() => one.gone);
  await ready(two);
  one.crash("weg");
  await join_(two);
  two.end("done");
  await o.wait(o.id, "gescheitert");
});

test("ist der Sammelzweig nicht vorzurücken, scheitert das Teil und er bleibt unverändert", async () => {
  const o = await shared({ markdown: task("T01", "nichts") });
  const run = await o.running("T01");
  await ready(run);
  await until(() => run.gone);
  const collector = (await o.collector()).workspace!;
  await writeFile(join(collector.path, "fremd.txt"), "x\n");
  await git(collector.path, "add", ".");
  await git(collector.path, "commit", "-m", "fremd");
  const before = await head(collector.path);
  run.emit({ type: "eingeholt", ok: true });
  run.end("done");
  expect((await o.wait(o.id, "gescheitert")).bericht).toContain("ließ sich nicht vorrücken");
  expect(await head(collector.path)).toBe(before);
});

test("ein Fehler nach dem Vorrücken ändert nichts daran, dass die Aufgabe fertig ist", async () => {
  const o = await shared({ markdown: task("T01", "nichts") });
  const run = await o.running("T01");
  await ready(run);
  await join_(run);
  run.crash("Notizen");
  await o.wait(o.id, "zur_abnahme");
});

test("Anhalten hält alle an, Fortsetzen macht im selben Ordner weiter", async () => {
  const o = await shared();
  await build(await o.running("T01"));
  const [two, three] = [await o.running("T02"), await o.running("T03")];
  two.emit({ type: "plan", event: { type: "start", file: "plan.md", tasks: [{ id: "T02", title: "x" }], at: 1 } });
  await writeFile(join(two.order.workspace, "T02.txt"), "halb\n");
  await ready(three);
  o.firma.stop(o.id);
  await o.wait(o.id, "angehalten");
  expect([two.stopped, three.stopped]).toEqual([true, true]);
  expect((await o.part("T04")).status).toBe("angehalten");
  await o.firma.resume(o.id);
  const [two2, three2] = [await o.running("T02", 2), await o.running("T03", 2)];
  expect(two2.order.workspace).toBe(two.order.workspace);
  expect(three2.order.workspace).toBe(three.order.workspace);
  expect(existsSync(join(two2.order.workspace, "T02.txt"))).toBe(true);
  expect(two2.order.einrichten).toBe("");
  // Nach „bereit“ fortgesetzt gibt es kein „start“ mehr
  expect(await git(three2.order.workspace, "log", "--format=%s", "-1")).toBe("feat: T03");
  three2.emit({ type: "bereit" });
  await join_(three2);
  three2.end("done");
  await until(async () => (await o.part("T03")).status === "fertig");
});

test("wer eine halbe Aufgabe hat, bekommt keine andere in denselben Ordner", async () => {
  const markdown = [task("T01", "nichts"), task("T02", "nichts")].join("\n");
  const o = await shared({ markdown });
  const [one, two] = [await o.running("T01"), await o.running("T02")];
  for (const run of [one, two]) run.emit({ type: "plan", event: { type: "start", file: "plan.md", tasks: [{ id: run.order.aufgabe!, title: "x" }], at: 1 } });
  await writeFile(join(two.order.workspace, "halb.txt"), "halb\n");
  o.firma.stop(o.id);
  await o.wait(o.id, "angehalten");
  await o.firma.resume(o.id);
  const again = await o.running("T02", 2);
  expect(again.order.workspace).toBe(two.order.workspace);
  expect(existsSync(join(again.order.workspace, "halb.txt"))).toBe(true);
});

test("nach dem Neustart ist der Plan angehalten und der Sammelzweig unverändert", async () => {
  const o = await shared();
  await build(await o.running("T01"));
  const two = await o.running("T02");
  await o.running("T03");
  const collector = (await o.collector()).workspace!;
  const before = await head(collector.path);
  await ready(two);
  await until(() => two.gone);
  await until(async () => (await o.part("T02")).begonnen === true);
  const again = new Firma(o.deps);
  await again.load();
  expect((await o.collector(again)).status).toBe("angehalten");
  expect((await o.part("T02", again)).status).toBe("angehalten");
  expect(await head(collector.path)).toBe(before);
});

test("was beim Neustart schon im Sammelzweig liegt, wird nicht noch einmal gebaut", async () => {
  const o = await shared({ markdown: [task("T01", "nichts"), task("T02", "T01")].join("\n") });
  const run = await o.running("T01");
  await ready(run);
  await join_(run);
  // Beendet, nachdem der Sammelzweig vorgerückt war, aber vor dem Ende des Prozesses
  const collector = (await o.collector()).workspace!;
  await until(async () => (await head(collector.path)) === (await head(run.order.workspace)));
  await until(async () => (await o.part("T01")).begonnen === true);
  const again = new Firma(o.deps);
  await again.load();
  expect((await o.part("T01", again)).status).toBe("fertig");
  expect((await o.collector(again)).status).toBe("wartet");
  again.pause(false);
  expect((await o.running("T02")).order.aufgabe).toBe("T02");
  expect(o.runs.filter((r) => r.order.aufgabe === "T01")).toHaveLength(1);
});

test("was schon im Projekt steht, bekommt kein Teil, zählt aber im Stand", async () => {
  const o = await shared({
    before: async (folder) => {
      await writeFile(join(folder, "T01.txt"), "T01\n");
      await git(folder, "add", "T01.txt");
      await git(folder, "commit", "-m", "feat: T01");
    }
  });
  const [two, three] = [await o.running("T02"), await o.running("T03")];
  expect((await o.jobs()).filter((j) => j.teil).map((j) => j.teil!.aufgabe)).toEqual(["T02", "T03", "T04"]);
  expect((await o.collector()).stand).toMatchObject({ erledigt: 1, gesamt: 4 });
  expect(two.order.teile).toEqual(["T02", "T03", "T04"]);
  expect(three.order.aufgabe).toBe("T03");
});

test("wer nicht arbeitet, kann gehen; die Aufgabe übernimmt jemand anderes", async () => {
  const o = await shared();
  await build(await o.running("T01"));
  const [two, three] = [await o.running("T02"), await o.running("T03")];
  two.emit({ type: "plan", event: { type: "start", file: "plan.md", tasks: [{ id: "T02", title: "x" }], at: 1 } });
  await writeFile(join(two.order.workspace, "T02.txt"), "halb\n");
  const gone = (await o.part("T02")).agent;
  const collector = (await o.collector()).workspace!;
  await expect(o.firma.fire(gone)).rejects.toThrow("arbeitet gerade");
  o.firma.stop(o.id);
  await o.wait(o.id, "angehalten");
  await o.firma.fire(gone);
  expect(existsSync(two.order.workspace)).toBe(false);
  expect(existsSync(collector.path)).toBe(true);
  expect(await o.part("T02")).toMatchObject({ agent: "", status: "angehalten" });
  await o.firma.resume(o.id);
  const again = await o.running("T02", 2);
  expect((await o.part("T02")).agent).not.toBe(gone);
  expect(again.order.workspace).not.toBe(two.order.workspace);
  expect(three.order.workspace).not.toBe(two.order.workspace);
});

test("eingerichtet wird je Ordner einmal und wieder, wenn sich eine Lockdatei ändert", async () => {
  const markdown = [task("T01", "nichts"), task("T02", "T01"), task("T03", "T02"), task("T04", "T03")].join("\n");
  const o = await shared({ people: 1, markdown });
  // Beim ersten Lauf war noch kein Befehl hinterlegt, eingerichtet ist damit noch nichts
  const one = await o.running("T01");
  await o.firma.setUpProject(o.folders[0], { einrichten: "echo ok", pruefen: [] });
  await build(one);
  const two = await o.running("T02");
  expect(two.order.einrichten).toBe("echo ok");
  await build(two);
  const three = await o.running("T03");
  expect(three.order.einrichten).toBe("");
  await writeFile(join(o.folders[0], "bun.lock"), "neu\n");
  await build(three);
  expect((await o.running("T04")).order.einrichten).toBe("echo ok");
});

test("an einem Teil selbst geht nichts, und Verwerfen räumt alles weg", async () => {
  const o = await shared();
  const one = await o.running("T01");
  const part = (await o.part("T01")).id;
  await expect(o.firma.discard(o.id)).rejects.toThrow("Halte den Auftrag zuerst an.");
  expect(() => o.firma.stop(part)).toThrow("gemeinsamen Plan");
  for (const action of [o.firma.resume(part), o.firma.discard(part), o.firma.accept(part), o.firma.sendBack(part, "x"), o.firma.moveToFront(part)]) await expect(action).rejects.toThrow("gemeinsamen Plan");
  await build(one);
  await o.running("T02");
  await o.running("T03");
  expect(await o.firma.diff((await o.part("T01")).id)).toBe("");
  o.firma.stop(o.id);
  await o.wait(o.id, "angehalten");
  await o.firma.discard(o.id);
  expect(await o.jobs()).toEqual([]);
  expect(await branches(o.folders[0])).toBe("");
  for (const run of o.runs) expect(existsSync(run.order.workspace)).toBe(false);
});

test("ein bestandener gemeinsamer Plan kommt als eine Aufgabe zurück", async () => {
  const o = await shared({ markdown: task("T01", "nichts") });
  await build(await o.running("T01"));
  await o.wait(o.id, "zur_abnahme");
  await expect(o.firma.sendBack(o.id, " ")).rejects.toThrow("anders werden soll");
  await o.firma.sendBack(o.id, "Mach es größer.");
  const run = await o.running("A1");
  expect(run.plan).toContain("Mach es größer.");
  await build(run, "A1.txt", /git commit -m "(.+)"/.exec(run.plan)![1]);
  const job = await o.wait(o.id, "zur_abnahme");
  expect(job.stand).toEqual({ erledigt: 1, gesamt: 1 });
  await o.firma.accept(o.id);
  expect(existsSync(join(o.folders[0], "A1.txt"))).toBe(true);
});

test("zurück mit korrigiertem Plan: alle Teile arbeiten mit der neuen Fassung", async () => {
  const o = await shared({ markdown: task("T01", "nichts") });
  (await o.running("T01")).end("failed", "Plan falsch");
  await o.wait(o.id, "gescheitert");
  const fixed = [task("T01", "nichts"), task("T02", "T01")].join("\n");
  await writeFile(join(o.folders[0], "plan.md"), fixed);
  await o.firma.sendBack(o.id, "", planDigest(fixed));
  const again = await o.running("T01", 2);
  expect(again.plan).toBe(fixed);
  expect((await o.collector()).stand?.gesamt).toBe(2);
  await build(again);
  expect((await o.running("T02")).plan).toBe(fixed);
});
