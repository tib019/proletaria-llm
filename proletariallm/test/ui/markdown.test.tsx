import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { Markdown } from "@/client/web/ui/Markdown";

const html = (text: string) => renderToStaticMarkup(<Markdown text={text} />);

test("Text, Listen, Code und Tabellen", () => {
  expect(html("**fett** und `a < b`")).toContain("<strong>fett</strong> und <code>a &lt; b</code>");
  expect(html("- eins\n- zwei")).toContain("<li>zwei</li>");
  expect(html("```ts\nconst a = 1;\n```")).toContain("<pre><code>const a = 1;</code></pre>");
  expect(html("| a | b |\n|---|---|\n| 1 | 2 |")).toContain("<td>2</td>");
});
test("HTML und gefährliche Links vom Modell werden nur als Text gezeigt", () => {
  expect(html("<img src=x onerror=alert(1)>")).not.toContain("<img");
  expect(html("Text <script>alert(1)</script>")).not.toContain("<script");
  expect(html("[klick](javascript:alert(1))")).not.toContain("href");
  expect(html("[ok](https://example.org)")).toContain('href="https://example.org"');
});
test("halb angekommener Code stört nicht", () => {
  expect(html("Hier:\n```ts\nconst a")).toContain("const a");
});
