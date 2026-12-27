import { afterEach, describe, expect, test } from "bun:test";
import { dirname, join } from "node:path";
import { saveAttachment } from "@/client/web/attachments";
import { tempDir } from "../helpers";
import { startUiServer, type UiBackend, type UploadedFile } from "@/client/web/server";

let stop: (() => void) | undefined;
afterEach(() => { stop?.(); stop = undefined; });

const MB = 1024 * 1024;

function start(fail?: string) {
  const calls: unknown[][] = [];
  const note = <T>(result: T, ...call: unknown[]) => { if (fail) throw new Error(fail); calls.push(call); return result; };
  const backend = {
    attach: async (name: string, bytes: Uint8Array) => note(".proletaria/anhaenge/x-" + name, "attach", name, [...bytes]),
    pickFolder: async () => note(undefined, "pick"),
    issues: async () => note({ repo: "a/b", issues: [{ number: 1, title: "Fehler" }] }, "issues"),
    extensions: {
      inspect: async (files: UploadedFile[]) => note({ token: "t" }, "inspect", files.map((f) => [f.path, new TextDecoder().decode(f.bytes)])),
      install: async (token: string, programs: boolean) => note("installiert", "install", token, programs),
      remove: async (kind: string, name: string) => note("entfernt", "remove", kind, name)
    }
  } as unknown as UiBackend;
  const ui = startUiServer(backend, { port: 0, key: "geheim" });
  stop = ui.stop;
  const base = `http://127.0.0.1:${ui.port}`;
  const cookie = `plm_${ui.port}=geheim`;
  const post = (path: string, body?: RequestInit["body"], headers: Record<string, string> = { cookie, origin: base }) => fetch(`${base}${path}`, { method: "POST", headers, body });
  return { base, cookie, calls, post };
}

const POSTS = ["/api/attach?name=a", "/api/pick-folder", "/api/extensions/inspect", "/api/extensions/install", "/api/extensions/remove"];

describe("Endpunkte zum Hinzufügen", () => {
  test("nur angemeldet und nur mit eigener Herkunft", async () => {
    const { base, cookie, calls, post } = start();
    for (const path of POSTS) {
      expect((await post(path, "{}", { origin: base })).status).toBe(401);
      expect((await post(path, "{}", { cookie })).status).toBe(403);
      expect((await post(path, "{}", { cookie, origin: "http://fremd.example" })).status).toBe(403);
    }
    expect((await fetch(`${base}/api/issues`)).status).toBe(401);
    expect(calls).toEqual([]);
  });
  test("Datei anhängen liefert den Pfad, über 25 MB gibt es 413", async () => {
    const { calls, post } = start();
    const response = await post("/api/attach?name=a%20b.txt", new Uint8Array([1, 2]));
    expect(await response.json()).toEqual({ path: ".proletaria/anhaenge/x-a b.txt" });
    expect(calls).toEqual([["attach", "a b.txt", [1, 2]]]);
    expect((await post("/api/attach?name=gross", new Uint8Array(25 * MB + 1))).status).toBe(413);
    expect(calls).toHaveLength(1);
  });
  test("Ordner wählen und Issues", async () => {
    const { base, cookie, post } = start();
    expect(await (await post("/api/pick-folder")).json()).toEqual({ path: null });
    expect(await (await fetch(`${base}/api/issues`, { headers: { cookie } })).json()).toEqual({ repo: "a/b", issues: [{ number: 1, title: "Fehler" }] });
  });
  test("Erweiterung prüfen: je Datei ein Pfad", async () => {
    const { calls, post } = start();
    const form = new FormData();
    for (const [path, text] of [["x/SKILL.md", "eins"], ["x/b.txt", "zwei"]]) { form.append("file", new Blob([text]), "egal"); form.append("path", path); }
    expect(await (await post("/api/extensions/inspect", form)).json()).toEqual({ token: "t" });
    expect(calls).toEqual([["inspect", [["x/SKILL.md", "eins"], ["x/b.txt", "zwei"]]]]);
    const short = new FormData();
    short.append("file", new Blob(["a"]), "a");
    expect((await post("/api/extensions/inspect", short)).status).toBe(400);
    const big = new FormData();
    big.append("file", new Blob([new Uint8Array(60 * MB)]), "a");
    big.append("path", "a");
    expect((await post("/api/extensions/inspect", big)).status).toBe(413);
    expect(calls).toHaveLength(1);
  });
  test("Installieren startet Programme nur bei echtem Ja, Entfernen prüft die Art", async () => {
    const { calls, post } = start();
    expect(await (await post("/api/extensions/install", JSON.stringify({ token: "t", programs: "true" }))).json()).toEqual({ message: "installiert" });
    await post("/api/extensions/install", JSON.stringify({ token: "t", programs: true }));
    expect(await (await post("/api/extensions/remove", JSON.stringify({ kind: "skill", name: "pdf" }))).json()).toEqual({ message: "entfernt" });
    expect((await post("/api/extensions/remove", JSON.stringify({ kind: "ordner", name: "pdf" }))).status).toBe(400);
    expect((await post("/api/extensions/install", "kein json")).status).toBe(400);
    expect(calls).toEqual([["install", "t", false], ["install", "t", true], ["remove", "skill", "pdf"]]);
  });
  test("Fehler kommen als Text mit 400", async () => {
    const { base, cookie, post } = start("gh ist nicht installiert.");
    for (const response of [await post("/api/pick-folder"), await fetch(`${base}/api/issues`, { headers: { cookie } })]) {
      expect([response.status, await response.text()]).toEqual([400, "gh ist nicht installiert."]);
    }
  });
});

test("Ein Anhang bekommt den ganzen Pfad im Projekt, auch bei einem Namen, der hinausführen will", async () => {
  const cwd = await tempDir();
  const path = await saveAttachment(cwd, "..\\..\\a b.txt", new TextEncoder().encode("37"));
  expect(dirname(path)).toBe(join(cwd, ".proletaria", "anhaenge"));
  expect(path).toEndWith("-a b.txt");
  expect(await Bun.file(path).text()).toBe("37");
});
