const DAYS = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"];
const MONTHS = ["jan", "feb", "mär", "apr", "mai", "jun", "jul", "aug", "sep", "okt", "nov", "dez"];
const DAY = String.raw`(?<![\p{L}\p{N}])(${DAYS.join("|")}|Sonnabend|(?:So|Mo|Di|Mi|Do|Fr|Sa)(?!\p{L}))\.?`;
const MONTH = String.raw`(Jan(?:uar)?|Feb(?:ruar)?|März|Mär|Apr(?:il)?|Mai|Juni?|Juli?|Aug(?:ust)?|Sept?(?:ember)?|Okt(?:ober)?|Nov(?:ember)?|Dez(?:ember)?)(?!\p{L})\.?`;
const DATE = new RegExp(String.raw`${DAY}\s*[,·|–-]?\s*(?:(?:den|dem)\s+)?(\d{1,2})\.\s*(?:${MONTH}(?:\s*(\d{4}))?|(\d{1,2})\.(?:\s*(\d{4}|\d{2}))?(?!\d))`, "gu");

const dayOf = (name: string) => (name === "Sonnabend" ? 6 : DAYS.findIndex((day) => day.startsWith(name)));

function textOf(html: string): string {
  let text = "";
  new HTMLRewriter().on("body", { text(chunk) { text += chunk.text; } }).on("body *", { element() { text += " "; } }).on("script,style", { element(element) { element.remove(); } })
    .transform(html.replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, ""));
  return text.replace(/&nbsp;|&#160;|\s+/g, " ");
}

/** Das Modell rechnet Wochentage nicht nach. Ohne Jahr gilt, was in diesem oder dem nächsten Jahr stimmt. */
export function wrongWeekdays(html: string, today = new Date()): string[] {
  return [...textOf(html).matchAll(DATE)].flatMap(([whole, name, date, word, longYear, number, year]) => {
    const month = word ? MONTHS.indexOf(word.slice(0, 3).toLowerCase()) : Number(number) - 1;
    const day = (inYear: number) => { const at = new Date(inYear, month, Number(date)); return at.getMonth() === month ? at : undefined; };
    const given = longYear ?? year;
    const said = dayOf(name);
    const say = (text: string) => [`„${whole.trim()}“ stimmt nicht: ${text} Wochentag oder Datum richtigstellen; ein Datum vom Nutzer bleibt.`];
    if (given) {
      const at = day(given.length === 2 ? 2000 + Number(given) : Number(given));
      return !at || at.getDay() === said ? [] : say(`Der Tag ist ein ${DAYS[at.getDay()]}.`);
    }
    const now = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const near = [0, 1].flatMap((ahead) => day(now.getFullYear() + ahead) ?? []);
    const next = near.find((at) => at >= now);
    return !next || near.some((at) => at.getDay() === said) ? [] : say(`Der nächste ist ein ${DAYS[next.getDay()]}.`);
  });
}
