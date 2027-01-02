import { expect, test } from "bun:test";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { openFirma } from "@/client/desktop/firma";
import type { FolderSwitch } from "@/client/desktop/app";
import type { FirmaDesk } from "@/client/web/firma";
import { firmaSlots } from "@/config/settings";
import { tempDir } from "../helpers";

test("Plätze: nur 2 bis 4 gelten, alles andere ist einer", () => {
  const slots = (value: unknown) => firmaSlots({ firmaSlots: value as number });
  expect([2, 3, 4].map(slots)).toEqual([2, 3, 4]);
  expect([undefined, 0, 1, 5, 2.5, -1, "2", null].map(slots)).toEqual([1, 1, 1, 1, 1, 1, 1, 1]);
  expect(firmaSlots(undefined)).toBe(1);
});
test("die Firma liest ihre Plätze neben dem eigenen Ordner", async () => {
  const home = await tempDir("plm-plaetze-");
  const open = async () => {
    let office: { desk?: FirmaDesk; hinweis?: string } = {};
    const app = { useFirma: (next: typeof office) => { office = next; }, idle: true } as unknown as FolderSwitch;
    await openFirma(app, { env: {}, address: "x", root: join(home, "firma"), claim: async () => ({ publish: async () => undefined, release: async () => undefined }) });
    const plaetze = office.desk?.snapshot().view.plaetze;
    await office.desk?.close();
    return plaetze;
  };
  expect(await open()).toBe(1);
  await writeFile(join(home, "settings.json"), JSON.stringify({ firmaSlots: 3 }));
  expect(await open()).toBe(3);
});
