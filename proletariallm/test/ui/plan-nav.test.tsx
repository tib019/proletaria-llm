import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { Sidebar } from "@/client/web/ui/Sidebar";

const page = (plan?: { done: number; total: number }) => renderToStaticMarkup(
  <Sidebar view="plans" current="" sessions={[]} running={plan !== undefined} plan={plan} onView={() => undefined} send={() => undefined} />);

test("Pläne steht zwischen Agent und Einstellungen und ist als offen markiert", () => {
  const html = page();
  expect(html.indexOf("Agent")).toBeLessThan(html.indexOf("Pläne"));
  expect(html.indexOf("Pläne")).toBeLessThan(html.indexOf("Einstellungen"));
  expect(html).toMatch(/aria-current="page"[^>]*>(?:(?!<\/button>).)*Pläne/);
});
test("während eines Laufs steht der Fortschritt in der Navigation", () => {
  expect(page({ done: 2, total: 6 })).toContain("2/6");
  expect(page()).not.toContain("2/6");
});
