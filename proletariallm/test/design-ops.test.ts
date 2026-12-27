import { expect, test } from "bun:test";
import { applyOp, parseOp } from "@/core/design";

const page = (body: string) => `<!doctype html><html><head><style>a>b{}</style></head><body>${body}</body></html>`;
const h1 = page(`<h1 data-d="2">Tom &amp; <em data-d="3">Eva</em> hier</h1>`);
const list = page(`<ul data-d="1">\n<li data-d="2">a</li>\n<li data-d="3">b</li>\n<li data-d="5">c</li>\n</ul><p data-d="4">x</p>`);

test("Text: nur das gemeinte Stück, sonst bytegleich", () => {
  expect(applyOp(h1, { op: "text", id: "3", part: 0, text: "A < B" })).toBe(h1.replace("Eva", "A &lt; B"));
  expect(applyOp(h1, { op: "text", id: "2", part: 1, text: "da" })).toBe(h1.replace(" hier", " da"));
  expect(applyOp(h1, { op: "text", id: "2", part: 0, text: "Kim\n& Jo" })).toBe(h1.replace("Tom &amp; ", "Kim &amp; Jo "));
  expect(() => applyOp(h1, { op: "text", id: "2", part: 2, text: "x" })).toThrow("gibt es nicht mehr");
  const button = page(`<button data-d="1">\n  <svg data-d="2" viewBox="0 0 9 9"><path data-d="3" d="M0 0"/></svg>&nbsp;<!-- k --> Senden\n</button>`);
  expect(applyOp(button, { op: "text", id: "1", part: 0, text: "Los" })).toBe(button.replace("Senden", "Los"));
  // Ersetzungsmuster aus dem Text wirken nicht
  expect(applyOp(h1, { op: "text", id: "3", part: 0, text: "$& $1" })).toContain(">$&amp; $1<");
});

test("Verschieben unter Geschwistern, Zwischenräume bleiben", () => {
  const order = (html: string) => [...html.matchAll(/<(?:li|a) data-d="(\d)"/g)].map((m) => m[1]).join("");
  expect(applyOp(list, { op: "move", id: "3", next: "2", side: "before" })).toMatch(/data-d="3">b<\/li>\s*<li data-d="2">/);
  expect(order(applyOp(list, { op: "move", id: "2", next: "5", side: "after" }))).toBe("352");
  expect(order(applyOp(list, { op: "move", id: "5", next: "2", side: "before" }))).toBe("523");
  expect(applyOp(list, { op: "move", id: "2", next: "2", side: "after" })).toBe(list);
  expect(applyOp(list, { op: "move", id: "2", next: "3", side: "before" })).toBe(list);
  const nav = page(`<nav data-d="9"><a data-d="1">A</a> <a data-d="2">B</a> <a data-d="3">C</a></nav>`);
  expect(applyOp(nav, { op: "move", id: "3", next: "1", side: "before" })).toContain(`<a data-d="3">C</a> <a data-d="1">A</a> <a data-d="2">B</a></nav>`);
  expect(() => applyOp(list, { op: "move", id: "4", next: "2", side: "after" })).toThrow("innerhalb desselben Bereichs");
  const table = page(`<table data-d="1"><tr data-d="2"><td data-d="3">1</td></tr><tr data-d="4"><td data-d="5">2</td></tr></table>`);
  expect(applyOp(table, { op: "move", id: "4", next: "2", side: "before" })).toContain(`<table data-d="1"><tr data-d="4"><td data-d="5">2</td></tr><tr data-d="2">`);
});

test("fehlt ein schließendes Tag, wird nicht geraten", () => {
  const open = page(`<ul data-d="1"><li data-d="2">a<li data-d="3">b</ul>`);
  for (const op of [{ op: "delete", id: "2" }, { op: "duplicate", id: "2" }, { op: "move", id: "3", next: "2", side: "before" }, { op: "text", id: "2", part: 0, text: "x" }] as const) expect(() => applyOp(open, op)).toThrow("schließendes Tag");
  expect(applyOp(open, { op: "style", id: "2", set: { color: "#111111" } })).toContain(`<li data-d="2" style="color:#111111">a<li`);
});

test("Stil: fremde Angaben bleiben, null entfernt genau eine", () => {
  const styled = page(`<b data-d="1" style="background:url('data:,a;b'); color:red; margin:0">x</b>`);
  const blue = applyOp(styled, { op: "style", id: "1", set: { color: "#1a4fa0", "font-size": 20 } });
  expect(blue).toContain("url('data:,a;b')");
  expect(blue).toContain("color:#1a4fa0;font-size:20px");
  expect(blue).not.toContain("color:red");
  const encoded = page(`<b data-d="1" style="background:url(&quot;data:,a;b&amp;c&quot;)">x</b>`);
  expect(applyOp(encoded, { op: "style", id: "1", set: { color: "#000000" } })).toContain(`style="background:url(&quot;data:,a;b&amp;c&quot;);color:#000000"`);
  expect(applyOp(styled, { op: "style", id: "1", set: { color: null } })).toContain(`style="background:url('data:,a;b');margin:0"`);
  expect(applyOp(page(`<b data-d="1" style="color:red">x</b>`), { op: "style", id: "1", set: { color: null } })).toBe(page(`<b data-d="1">x</b>`));
  expect(applyOp(styled, { op: "style", id: "1", set: { background: "#ffffff" } })).not.toContain("url(");
  const wide = applyOp(list, { op: "style", id: "4", set: { width: 300 } });
  expect(wide).toContain(`style="width:300px;max-width:100%"`);
  expect(applyOp(wide, { op: "style", id: "4", set: { width: null } })).toBe(list);
});

test("Duplizieren und Löschen", () => {
  const named = page(`<ul data-d="1">\n<li data-d="2" id="a"><b data-d="3" id="b">x</b></li>\n</ul>`);
  expect(applyOp(named, { op: "duplicate", id: "2" })).toContain(`<li data-d="2" id="a"><b data-d="3" id="b">x</b></li>\n<li><b>x</b></li>\n</ul>`);
  expect(applyOp(list, { op: "delete", id: "3" })).toBe(list.replace(`\n<li data-d="3">b</li>`, ""));
  const app = page(`<section data-ansicht="a" data-d="1"><p data-d="2">x</p></section>`);
  for (const op of ["delete", "duplicate"] as const) expect(() => applyOp(app, { op, id: "1" })).toThrow("Ansichten ändert der Agent.");
  expect(() => applyOp(list, { op: "delete", id: "99" })).toThrow("Das Element gibt es nicht mehr.");
});

test("auf der Fläche: Neues kommt ans Ende, die Fläche selbst bleibt", () => {
  const area = page(`<main data-flaeche data-d="1" style="position:relative;width:100px;height:100px"><p data-d="2">x</p></main>`);
  const more = applyOp(area, { op: "add", shape: "kreis", left: 10, top: -5 });
  expect(more).toMatch(/<p data-d="2">x<\/p>\n?<div style="position:absolute;left:10px;top:-5px;width:240px;height:240px;[^"]*border-radius:50%"><\/div>\n?<\/main>/);
  expect(applyOp(area, { op: "add", shape: "text", left: 0, top: 0 })).toContain(">Text</p>");
  expect(() => applyOp(list, { op: "add", shape: "text", left: 0, top: 0 })).toThrow("nur auf einer Canvas");
  expect(() => applyOp(area, { op: "delete", id: "1" })).toThrow("Die Fläche selbst");
  expect(() => applyOp(area, { op: "style", id: "1", set: { width: 5 } })).toThrow("Die Fläche selbst");
  expect(applyOp(area, { op: "style", id: "1", set: { background: "#ffffff" } })).toContain("background:#ffffff");
});

test("aus dem Rahmen gilt nur, was genau der Form entspricht", () => {
  for (const good of [{ op: "text", id: "1", part: 0, text: "x" }, { op: "style", id: "1", set: { color: "#1a4fa0", left: -20, "font-weight": 700, "text-align": "center", background: "transparent" } }, { op: "move", id: "1", next: "2", side: "after" }, { op: "delete", id: "1" }, { op: "add", shape: "kreis", left: 1, top: 2 }]) expect(parseOp({ ...good, fremd: 1 })).toEqual(good as never);
  const style = (set: unknown) => ({ op: "style", id: "1", set });
  for (const bad of [style({ color: "red;background:url(//x)" }), style({ color: "red" }), style({ position: "fixed" }), style({ width: 1e9 }), style({ width: "5px" }), style({ width: 1.5 }), style({ width: Number.NaN }), style({}), style(null), style({ "font-size": 2 }), style({ "text-align": "expression(1)" }), style({ __proto__: null, constructor: 1 }),
    { op: "delete", id: "1 2" }, { op: "delete", id: 1 }, { op: "text", id: "1", part: -1, text: "x" }, { op: "text", id: "1", part: 0, text: "x".repeat(5001) }, { op: "move", id: "1", next: "2", side: "in" }, { op: "add", shape: "script", left: 0, top: 0 }, { op: "run" }, null, "x"]) expect(parseOp(bad)).toBeUndefined();
});

test("auf der Fläche liegt nichts genau übereinander: Kopien und Neues rücken weiter", () => {
  const area = page(`<main data-flaeche data-d="1" style="position:relative;width:900px;height:900px"><p data-d="2" style="position:absolute;left:10px;top:30px">x</p></main>`);
  expect(applyOp(area, { op: "duplicate", id: "2" })).toMatch(/<p style="position:absolute;left:30px;top:50px">x<\/p>/);
  const once = applyOp(area, { op: "add", shape: "rechteck", left: 100, top: 100 });
  expect(applyOp(once, { op: "add", shape: "kreis", left: 100, top: 100 })).toContain("left:120px;top:120px");
});

test("Textstücke zählen wie im Browser, und passt der alte Text nicht, wird nichts geändert", () => {
  const spaced = page(`<p data-d="1"><b data-d="2">Mo</b>&ensp;<i data-d="3">18 Uhr</i> Eintritt frei</p>`);
  expect(applyOp(spaced, { op: "text", id: "1", part: 0, was: "Eintritt frei", text: "Eintritt 5 €" })).toBe(spaced.replace("Eintritt frei", "Eintritt 5 €"));
  expect(() => applyOp(h1, { op: "text", id: "2", part: 1, was: "etwas anderes", text: "x" })).toThrow("inzwischen geändert");
  const names = page(`<p data-d="1">Caf&eacute; &amp;\n  Bar&#8230; 10&nbsp;000</p>`);
  expect(applyOp(names, { op: "text", id: "1", part: 0, was: "Café & Bar… 10\u00a0000", text: "Neu" })).toBe(page(`<p data-d="1">Neu</p>`));
  expect(applyOp(h1, { op: "text", id: "3", part: 0, text: "10\u00a0000" })).toContain("10\u00a0000");
});
test("Stil: jede Schreibweise von Sonderzeichen übersteht die Änderung", () => {
  const color = { op: "style", id: "1", set: { color: "#111111" } } as const;
  expect(applyOp(page(`<b data-d="1" style="font-family:&#x27;Inter&#x27;,serif;padding:4px">x</b>`), color)).toContain(`style="font-family:'Inter',serif;padding:4px;color:#111111"`);
  const image = applyOp(page(`<b data-d="1" style="background-image:url('data:image/svg+xml,&lt;svg/&gt;')">x</b>`), color);
  expect(image).toContain("url('data:image/svg+xml,<svg/>')");
  const odd = page(`<b data-d="1" style="content:'&hearts;'">x</b>`);
  expect(() => applyOp(odd, color)).toThrow("Lass das den Agenten");
});

test("ein Absatz mit Blöcken darin endet im Browser früher: nicht mehr löschen, als gewählt war", () => {
  const broken = page(`<p data-d="1">a<div data-d="2">b</div>c</p><p data-d="3">d</p>`);
  for (const op of [{ op: "delete", id: "1" }, { op: "duplicate", id: "1" }, { op: "move", id: "1", next: "3", side: "after" }] as const) expect(() => applyOp(broken, op)).toThrow("Lass das den Agenten");
  expect(applyOp(broken, { op: "delete", id: "2" })).toBe(broken.replace(`<div data-d="2">b</div>`, ""));
  // In einem Knopf darf ein Block stehen, ohne den Absatz zu beenden; Hervorhebungen sowieso
  const fine = page(`<p data-d="1">a <b data-d="2">b</b><button data-d="3"><div data-d="4">c</div></button></p>`);
  expect(applyOp(fine, { op: "delete", id: "1" })).toBe(page(""));
});

const mark = page(`<svg data-logo data-d="1" viewBox="0 0 400 200"><g data-d="2" transform="rotate(20)"><circle data-d="3" cx="50" cy="50" r="20" fill="#111111" stroke-width='2'/></g><text data-d="4" x="9" style="transform:none;fill:red">A &amp; B</text></svg><svg data-d="5" viewBox="0 0 9 9"><path data-d="6" d="M0 0"/></svg>`);
test("Logo: Verschieben steht als eine Matrix vor dem, was schon da war", () => {
  const once = applyOp(mark, { op: "transform", id: "2", matrix: [1, 0, 0, 1, 10, 5] });
  expect(once).toContain(`transform="matrix(1 0 0 1 10 5) rotate(20)"`);
  expect(applyOp(once, { op: "transform", id: "2", matrix: [2, 0, 0, 2, 1, 0] })).toContain(`transform="matrix(2 0 0 2 21 10) rotate(20)"`);
  expect(applyOp(mark, { op: "transform", id: "3", matrix: [1, 0, 0, 1, 1, 1] })).toBe(mark.replace(`stroke-width='2'/>`, `stroke-width='2' transform="matrix(1 0 0 1 1 1)" />`));
  for (const id of ["1", "5", "6"]) expect(() => applyOp(mark, { op: "transform", id, matrix: [1, 0, 0, 1, 1, 1] })).toThrow("Logo");
  // Ein Stil sticht das Attribut: Es täte sich nichts
  expect(() => applyOp(mark, { op: "transform", id: "4", matrix: [1, 0, 0, 1, 1, 1] })).toThrow("Agenten");
  for (const matrix of [[1, 0, 0, 1, 1], [1, 0, 0, 1, 1, Number.NaN], [1, 0, 0, 1, 1, 20_000], [0, 0, 0, 0, 1, 1], ["1", 0, 0, 1, 1, 1], "x"]) expect(parseOp({ op: "transform", id: "2", matrix })).toBeUndefined();
  expect(parseOp({ op: "transform", id: "2", matrix: [1, 0, 0, 1, 1, 1], x: 1 })).toEqual({ op: "transform", id: "2", matrix: [1, 0, 0, 1, 1, 1] });
});
test("Logo: Farben und Schriftgröße als Attribut, das Übrige bleibt; Duplikat versetzt; die Fläche bleibt", () => {
  expect(applyOp(mark, { op: "style", id: "3", set: { fill: "#b3261e" } })).toBe(mark.replace(`fill="#111111"`, `fill="#b3261e"`).replace(`'2'/>`, `'2' />`));
  const text = applyOp(mark, { op: "style", id: "4", set: { fill: "none", "font-size": 40 } });
  expect(text).toContain(`<text data-d="4" x="9" style="transform:none" fill="none" font-size="40">`);
  expect(() => applyOp(mark, { op: "style", id: "3", set: { left: 4 } })).toThrow("Logo");
  expect(() => applyOp(mark, { op: "style", id: "6", set: { fill: "#111111" } })).toThrow("Logo");
  expect(applyOp(mark, { op: "duplicate", id: "3" })).toContain(`r="20" fill="#111111" stroke-width='2' transform="matrix(1 0 0 1 20 20)"`);
  for (const op of ["delete", "duplicate"] as const) expect(() => applyOp(mark, { op, id: "1" })).toThrow("Logo");
  expect(applyOp(mark, { op: "text", id: "4", part: 0, text: "C<D", was: "A & B" })).toContain("C&lt;D</text>");
  expect(parseOp({ op: "style", id: "3", set: { fill: "url(#x)" } })).toBeUndefined();
});
test("Logo: ein Teil eines Wortes lässt sich nicht einzeln verschieben", () => {
  const word = page(`<svg data-logo data-d="1" viewBox="0 0 400 200"><text data-d="2">Kaffee<tspan data-d="3">Haus</tspan></text></svg>`);
  expect(() => applyOp(word, { op: "transform", id: "3", matrix: [1, 0, 0, 1, 1, 1] })).toThrow("ganze Text");
  expect(applyOp(word, { op: "duplicate", id: "3" })).not.toContain("transform");
});
