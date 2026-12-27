import { expect, test } from "bun:test";
import { join } from "node:path";
import { describeSelf } from "@/core/app/self";

const root = join(import.meta.dir, "..");

test("nennt Programm und Quellcode, wenn beide da sind", () => {
  const text = describeSelf(join(root, "dist", "ProletariaLLM.exe"));
  expect(text).toContain(`Programm ${join(root, "dist", "ProletariaLLM.exe")}`);
  expect(text).toContain(`Quellcode ${root}`);
  expect(describeSelf("/usr/bin/bun", join(root, "src", "main.ts"))).toStartWith(`Quellcode ${root}`);
});

test("behauptet keinen Quellcode, wo keiner liegt", () => {
  expect(describeSelf(join("/irgendwo", "dist", "ProletariaLLM.exe"))).not.toContain("Quellcode");
});
