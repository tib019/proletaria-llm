import { expect, test } from "bun:test";
import { checkPrompt, kindFrom, MAX_PURPOSE, promptRequest, sizeFrom, titleFrom } from "@/client/web/ui/designPrompt";

const SAMPLE = "entwerfe eine tattoo seite fuer das tattoo buisness meiner freundin im stil dark. es soll modern sein";
const image = { name: "a.png", type: "image/png" as const, data: "x" };

test("die Art kommt aus dem Text, ohne Groß und Klein", () => {
  for (const text of ["ein LOGO", "ein Signet bitte", "eine Wortmarke"]) expect(kindFrom(text)).toBe("logo");
  for (const text of ["Flyer", "Plakat", "Poster", "Banner", "ein Post", "eine Folie", "Visitenkarte", "Einladung", "Canvas"]) expect(kindFrom(text)).toBe("canvas");
  for (const text of ["eine App", "ein Dashboard", "die Oberfläche", "OBERFLÄCHE für die Kasse"]) expect(kindFrom(text)).toBe("app");
  for (const text of ["Webseite", "Website", "Seite", "Homepage", "irgendwas", ""]) expect(kindFrom(text)).toBe("webseite");
});
test("das zuerst Genannte zählt", () => {
  expect(kindFrom("ein Logo für meine Webseite")).toBe("logo");
  expect(kindFrom("eine Webseite mit Logo")).toBe("webseite");
  expect(kindFrom("Flyer für unsere App")).toBe("canvas");
});
test("Zusammensetzungen zählen, zufällig ähnliche Wörter nicht", () => {
  expect(kindFrom("eine Tattooseite mit Logo")).toBe("webseite");
  expect(kindFrom("Logoentwurf für die Website")).toBe("logo");
  expect(kindFrom("ein Firmenlogo")).toBe("logo");
  expect(kindFrom("Benutzeroberfläche")).toBe("app");
  expect(kindFrom("eine Lernapp")).toBe("app");
  expect(kindFrom("Geburtstagseinladungen")).toBe("canvas");
  expect(kindFrom("Instagrampost")).toBe("canvas");
  expect(kindFrom("knapp halten: ein Logo")).toBe("logo");
  expect(kindFrom("Appetit auf ein Logo")).toBe("logo");
  expect(kindFrom("für die Logopädie eine App")).toBe("app");
});
test("die Größe richtet sich nach dem Format", () => {
  for (const text of ["Flyer", "Plakat", "Poster", "Einladung"]) expect(sizeFrom(text)).toEqual({ width: 794, height: 1123 });
  for (const text of ["Folie", "Banner"]) expect(sizeFrom(text)).toEqual({ width: 1920, height: 1080 });
  for (const text of ["Post", "Visitenkarte", "egal"]) expect(sizeFrom(text)).toEqual({ width: 1080, height: 1080 });
});
test("der Titel ist der erste Satz ohne Anrede, an der Wortgrenze gekürzt", () => {
  expect(titleFrom(SAMPLE)).toBe("Tattoo seite fuer das tattoo buisness meiner freundin im");
  expect(titleFrom("Bau mir bitte eine App. Sie soll blau sein")).toBe("App");
  expect(titleFrom("mach einen Flyer!")).toBe("Flyer");
  expect(titleFrom("Erstelle ein Logo")).toBe("Logo");
  expect(titleFrom("Baumschule sucht Webseite")).toBe("Baumschule sucht Webseite");
  expect(titleFrom("x".repeat(90))).toHaveLength(60);
  expect(titleFrom("Eine schlichte Webseite für eine kleine Bäckerei in Hamburg, warme Farben")).toBe("Eine schlichte Webseite für eine kleine Bäckerei in Hamburg");
  for (const text of ["", "  ", "entwirf mir bitte ein", "..."]) expect(titleFrom(text)).toBe("Entwurf");
});
test("der Auftrag aus dem Feld", () => {
  expect(promptRequest(SAMPLE, [])).toEqual({ type: "design_create", kind: "webseite", variants: 1, title: titleFrom(SAMPLE), purpose: SAMPLE, audience: "", tone: "" });
  expect(promptRequest("ein Logo", [image])).toMatchObject({ kind: "logo", variants: 3, images: [image] });
  expect(promptRequest("ein Flyer", [])).toMatchObject({ kind: "canvas", size: { width: 794, height: 1123 } });
  expect(promptRequest("ein Logo", [], "app")).toMatchObject({ kind: "app", variants: 1 });
});
test("zu lang oder ohne Text geht nichts raus, sondern ein Hinweis", () => {
  expect(MAX_PURPOSE).toBe(6000);
  expect(checkPrompt("a".repeat(6000), [])).toMatchObject({ request: { type: "design_create" } });
  expect(checkPrompt("a".repeat(6001), [])).toEqual({ hint: expect.stringContaining("6000") });
  expect(checkPrompt("  ", [image])).toEqual({ hint: expect.any(String) });
});
