import { expect, test } from "bun:test";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { folderKey } from "@/client/desktop/instance";
import { ProjectSetups } from "@/core/firma/projects";
import { tempDir } from "../helpers";

test("Befehle je Projekt bleiben gespeichert, Unbekanntes ist leer", async () => {
  const file = join(await tempDir(), "neu", "projekte.json");
  const setups = new ProjectSetups(file);
  expect(await setups.get("/a")).toEqual({ einrichten: "", pruefen: [], einzeln: false });
  await setups.set("/a", { einrichten: " bun install ", pruefen: [" bun test ", ""] });
  await setups.set("/b", { einrichten: "", pruefen: [] });
  expect(await new ProjectSetups(file).get("/a")).toEqual({ einrichten: "bun install", pruefen: ["bun test"], einzeln: false });
});
test("„einzeln“ wird gespeichert; fehlt es in der Datei, gilt false", async () => {
  const file = join(await tempDir(), "projekte.json");
  await new ProjectSetups(file).set("/a", { einrichten: "", pruefen: [], einzeln: true });
  expect((await new ProjectSetups(file).get("/a")).einzeln).toBe(true);
  await writeFile(file, JSON.stringify({ [folderKey("/alt")]: { einrichten: "", pruefen: ["bun test"] } }));
  expect(await new ProjectSetups(file).get("/alt")).toEqual({ einrichten: "", pruefen: ["bun test"], einzeln: false });
});
test("Prüfungen, die nie liefen, und mehrzeiliges Einrichten werden abgelehnt", async () => {
  const setups = new ProjectSetups(join(await tempDir(), "projekte.json"));
  await expect(setups.set("/a", { einrichten: "", pruefen: ["bun test && echo ok"] })).rejects.toThrow("bun test && echo ok");
  await expect(setups.set("/a", { einrichten: "eins\nzwei", pruefen: [] })).rejects.toThrow("genau ein Befehl");
  expect(await setups.get("/a")).toEqual({ einrichten: "", pruefen: [], einzeln: false });
});
test("eine kaputte Datei wird gemeldet und nicht überschrieben", async () => {
  const file = join(await tempDir(), "projekte.json");
  await writeFile(file, "{halb");
  await expect(new ProjectSetups(file).set("/a", { einrichten: "", pruefen: [] })).rejects.toThrow("nicht lesbar");
});
