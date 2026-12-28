import { expect, test } from "bun:test";
import { recommendSlots, throughput } from "@/core/firma/measure";

test("Durchsatz zählt alle Anfragen zusammen", () => {
  expect(throughput([{ tokens: 400, ms: 10_000 }, { tokens: 400, ms: 9_000 }], 10_000)).toBe(80);
  expect(throughput([], 0)).toBe(0);
});
test("zweiter Platz erst ab 20 % mehr Durchsatz", () => {
  expect(recommendSlots([{ slots: 1, tps: 30 }, { slots: 2, tps: 33 }])).toBe(1);
  expect(recommendSlots([{ slots: 1, tps: 30 }, { slots: 2, tps: 45 }])).toBe(2);
  expect(recommendSlots([])).toBe(1);
  expect(recommendSlots([{ slots: 1, tps: 0 }, { slots: 2, tps: 0 }])).toBe(1);
});
