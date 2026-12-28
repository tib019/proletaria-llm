import { expect, test } from "bun:test";
import { runProcess } from "@/runtime/tools/core/util";

test("Umlaute überstehen große Ausgaben", async () => {
  // Ein Byte Versatz, damit die Blockgrenzen mitten in ein Zeichen fallen
  const { stdout } = await runProcess(process.execPath, ["-e", "process.stdout.write('x' + 'ä'.repeat(300000))"]);
  expect(stdout.length).toBe(300001);
  expect(stdout.includes("\uFFFD")).toBe(false);
});
