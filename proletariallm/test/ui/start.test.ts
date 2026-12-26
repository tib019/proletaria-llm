import { expect, test } from "bun:test";
import { parseCliArgs } from "@/client/cli/args";
import { startOnFreePort } from "@/client/web";
import { resolvePrompt } from "@/core/app/commands";

test("--ui wird erkannt und ist sonst aus", () => {
  expect(parseCliArgs(["--ui"]).ui).toBe(true);
  expect(parseCliArgs([]).ui).toBe(false);
});
test("ist der Port belegt, wird der nächste genommen", () => {
  const tried: number[] = [];
  const port = startOnFreePort((p) => { tried.push(p); if (p < 4749) throw Object.assign(new Error("belegt"), { code: "EADDRINUSE" }); return p; });
  expect(port).toBe(4749);
  expect(tried).toEqual([4747, 4748, 4749]);
  expect(() => startOnFreePort(() => { throw new Error("anderer Fehler"); })).toThrow("anderer Fehler");
});
test("Befehle und Skills werden wie im Terminal aufgelöst", async () => {
  const runtime = {
    commands: [{ name: "test", body: "Teste $ARGUMENTS" }],
    services: { skills: { load: async (name: string) => (name === "pdf" ? { summary: { name: "pdf" }, body: "" } : undefined) } }
  } as unknown as Parameters<typeof resolvePrompt>[0];
  expect(await resolvePrompt(runtime, "ganz normal")).toBe("ganz normal");
  expect(await resolvePrompt(runtime, "/test alles")).toBe("Teste alles");
  expect(await resolvePrompt(runtime, "/pdf bau eins")).toContain("Skill pdf");
  await expect(resolvePrompt(runtime, "/gibtsnicht")).rejects.toThrow("Unbekannter Befehl /gibtsnicht");
});
