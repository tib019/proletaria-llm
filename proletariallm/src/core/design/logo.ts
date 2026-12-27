import type { CanvasSize } from "./store";

const MIN_SIDE = 64;
const MAX_SIDE = 2000;

/** Maße des Logos in eigenen Einheiten. undefined: nicht genau ein brauchbares <svg data-logo> */
export function logoBox(html: string): CanvasSize | undefined {
  const boxes: string[] = [];
  new HTMLRewriter().on("svg[data-logo]", { element(element) { boxes.push(element.getAttribute("viewBox") ?? element.getAttribute("viewbox") ?? ""); } }).transform(html);
  const match = boxes.length === 1 && /^\s*0[\s,]+0[\s,]+(\d+(?:\.\d+)?)[\s,]+(\d+(?:\.\d+)?)\s*$/.exec(boxes[0]);
  if (!match) return undefined;
  const [width, height] = [Number(match[1]), Number(match[2])];
  return [width, height].every((side) => side >= MIN_SIDE && side <= MAX_SIDE) ? { width, height } : undefined;
}
