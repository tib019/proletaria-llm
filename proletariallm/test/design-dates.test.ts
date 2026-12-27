import { expect, test } from "bun:test";
import { wrongWeekdays } from "@/core/design";

const today = new Date(2026, 11, 27);
const wrong = (body: string) => wrongWeekdays(`<!doctype html><html><head><title>Montag, 5. Februar 2027</title><style>a{}</style></head><body>${body}</body></html>`, today);

test("falscher Wochentag fällt auf, auch über Tags hinweg und abgekürzt", () => {
  expect(wrong("<p>Donnerstag, 5. Februar 2027, 18 Uhr</p>")).toEqual([expect.stringContaining("„Donnerstag, 5. Februar 2027“ stimmt nicht: Der Tag ist ein Freitag.")]);
  for (const text of ["<b>Do.</b> <span>5.</span> <span>Feb. 2027</span>", "Do, 05.02.2027", "am Donnerstag, den 5.&nbsp;Februar 2027", "Donnerstag 5.2.27"]) expect(wrong(text)).toHaveLength(1);
});
test("richtige und unklare Angaben bleiben ohne Hinweis", () => {
  for (const text of ["Freitag, 5. Februar 2027", "Fr, 5.2.2027", "Jeden Donnerstag. 5 Februartermine", "Montag bis 5. Februar 2027", "Mi 31.02.2027", "So 5. Dinge", "Samstag, 2. Mai 2026", "Der Laden, Do 5.30 Uhr"]) expect(wrong(text)).toEqual([]);
});
test("ohne Jahr zählt der nächste solche Tag; passt das vergangene Jahr, gilt es auch", () => {
  expect(wrong("Freitag, 5. Februar")).toEqual([]);
  expect(wrong("Donnerstag, 5. Februar")).toEqual([]);
  expect(wrong("Montag, 5. Februar")).toEqual([expect.stringContaining("Der nächste ist ein Freitag.")]);
});
