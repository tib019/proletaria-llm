import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { applyEvent, emptyState } from "@/client/web/state";
import { Chat } from "@/client/web/ui/Chat";
import { Composer, draftImages } from "@/client/web/ui/Composer";
import { fitSize, pickImages } from "@/client/web/ui/images";

const file = (name: string, type: string) => new File(["x"], name, { type });
const draft = { text: "", images: [{ name: "a.png", type: "image/png" as const, data: "AA" }], n: 1 };
const composer = (vision?: boolean) => renderToStaticMarkup(<Composer running={false} send={() => undefined} draft={draft} vision={vision} />);

test("Auswahl: nur Bilder, höchstens vier, mit Hinweis", () => {
  const png = (n: number) => file(`${n}.png`, "image/png");
  expect(pickImages([png(1), png(2)], 0)).toEqual({ files: [expect.any(File), expect.any(File)] });
  expect(pickImages([png(1), png(2)], 3)).toMatchObject({ files: [{ name: "1.png" }], problem: "Höchstens 4 Bilder je Nachricht." });
  expect(pickImages([file("a.pdf", "application/pdf")], 0)).toEqual({ files: [], problem: "Nur PNG, JPEG, WebP und GIF." });
});
test("Größe: lange Kante höchstens 1280, nie vergrößert, nie null", () => {
  expect(fitSize(2560, 1440)).toEqual({ width: 1280, height: 720 });
  expect(fitSize(300, 200)).toEqual({ width: 300, height: 200 });
  expect(fitSize(10_000, 2)).toEqual({ width: 1280, height: 1 });
});
test("Vorschau mit Entfernen; Bilder allein lassen sich senden", () => {
  const html = composer(true);
  expect(html).toContain('aria-label="a.png entfernen"');
  expect(html).not.toMatch(/aria-label="Senden"[^>]*disabled/);
});
test("ohne Bildmodell steht es vor dem Senden da und Senden ist gesperrt", () => {
  expect(composer(false)).toContain("Dieses Modell kann keine Bilder sehen.");
  expect(composer(false)).toMatch(/aria-label="Senden"[^>]*disabled/);
  expect(composer(undefined)).not.toContain("kann keine Bilder sehen");
});
test("Verlauf zeigt das Bild mit Namen als Beschreibung", () => {
  const state = applyEvent(emptyState(), { type: "user", text: "", images: [{ id: "x.png", name: "a.png", width: 640, height: 400 }] });
  const html = renderToStaticMarkup(<Chat state={state} send={() => undefined} />);
  expect(html).toContain('src="/api/image?id=x.png"');
  expect(html).toContain('alt="a.png"');
});
test("eingesetzter Text ohne Bilder wirft angehängte nicht weg, zurückgegebene kommen wieder", () => {
  const kept = [{ name: "a.png", type: "image/png" as const, data: "AA" }];
  expect(draftImages(kept, { text: "/pdf ", n: 2 })).toBe(kept);
  expect(draftImages([], { text: "", images: kept, n: 3 })).toBe(kept);
});
