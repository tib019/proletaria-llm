import { expect, test } from "bun:test";
import { Board } from "../src/board";
test("anlegen, verschieben, löschen", () => {
  const b = new Board(); const c = b.add(" Erste ", ["ui"]); b.move(c.id, "arbeit");
  expect(b.get(1)).toEqual({ id: 1, title: "Erste", status: "arbeit", tags: ["ui"], blockedBy: [] });
  b.remove(1); expect(b.list()).toEqual([]); expect(() => b.get(1)).toThrow("gibt es nicht");
});
