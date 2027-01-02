import { expect } from "bun:test";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Firma, type FirmaDeps } from "@/core/firma/firma";
import type { WorkerEvent, WorkOrder } from "@/core/firma/protocol";
import type { PlanOutcome } from "@/core/plan/events";
import { tempDir } from "../helpers";
import { git, project } from "./model";

export type Room = { id: string; art?: string; projekt?: string; stellen?: Array<{ rolle: string; anzahl: number }> };
export const answer = (...rooms: Room[]) => JSON.stringify({ name: "Agentur", stil: "hell", raeume: rooms.map((room) => ({ name: room.id, art: "workspace", stellen: [{ rolle: "entwickler", anzahl: 1 }], ...room })) });

/** Statt eines Prozesses ein Ablauf, den der Test steuert. */
export async function office(rooms: Room[] = [{ id: "eins", projekt: "P1" }], over: Partial<FirmaDeps> = {}) {
  const root = await tempDir("plm-firma-");
  const folders = [await project("http://127.0.0.1:1/v1"), await project("http://127.0.0.1:1/v1")];
  const runs: Array<{ order: WorkOrder; plan: string; emit(event: WorkerEvent): void; end(outcome: PlanOutcome, report?: string): void; crash(text: string): void; stopped: boolean; /** „weiter“ ist angekommen */ gone: boolean }> = [];
  const state = { reply: answer(...rooms), free: true };
  const deps: FirmaDeps = {
    root, projects: async () => folders, trusted: async () => true, ask: async () => state.reply, free: () => state.free, changed: () => undefined, live: () => undefined,
    start(file, onEvent) {
      let finish: (errors: string) => void = () => undefined;
      const done = new Promise<string>((resolve) => { finish = resolve; });
      const run = {
        order: undefined as unknown as WorkOrder, plan: "", emit: onEvent, stopped: false, gone: false,
        end(outcome: PlanOutcome, report = "Bericht") { onEvent({ type: "ende", outcome, report }); finish(""); },
        crash(text: string) { finish(text); }
      };
      void readFile(file, "utf8").then(async (text) => { run.order = JSON.parse(text); run.plan = await readFile(run.order.plan, "utf8"); runs.push(run); });
      return { done, go() { run.gone = true; }, stop() { run.stopped = true; run.end("stopped"); } };
    },
    ...over
  };
  const firma = new Firma(deps);
  await firma.load();
  await firma.propose("Los");
  await firma.adopt({}, {});
  const run = async (n: number) => { for (let i = 0; i < 400 && runs.length < n; i += 1) await Bun.sleep(10); expect(runs).toHaveLength(n); return runs[n - 1]; };
  const wait = async (id: string, status: string) => {
    for (let i = 0; i < 400; i += 1) { const job = (await firma.view()).auftraege.find((j) => j.id === id); if (job?.status === status) return job; await Bun.sleep(10); }
    throw new Error(`nicht ${status}: ${JSON.stringify((await firma.view()).auftraege)}`);
  };
  /** Was der Agent getan hätte: eine Datei schreiben und committen */
  const commit = async (order: WorkOrder, text = "neu\n", file = "neu.txt") => { await writeFile(join(order.workspace, file), text); await git(order.workspace, "add", "."); await git(order.workspace, "commit", "-m", "Arbeit"); };
  return { firma, root, folders, runs, state, run, wait, commit, deps };
}
