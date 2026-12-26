import { expect, test } from "bun:test";
import { resolvePrompt } from "@/core/app/commands";
import { createToolServices } from "@/runtime/tools";

const runtime = { services: createToolServices(), commands: [{ name: "t", description: "", body: "Prüfe: $ARGUMENTS", source: "x" }] } as unknown as Parameters<typeof resolvePrompt>[0];

test("mehrzeiliger Text nach einem Befehl bleibt Zeichen für Zeichen erhalten", async () => {
  const code = "def f():\n    return '$& $1'\n\nx  y";
  expect(await resolvePrompt(runtime, `/t ${code}`)).toBe(`Prüfe: ${code}`);
});
