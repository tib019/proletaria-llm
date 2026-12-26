import type { FileEdit } from "../state";

export interface DiffLine { kind: "same" | "add" | "del"; text: string }

const lines = (text: string) => (text ? text.replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n") : []);

export function diffLines(before: string, after: string): DiffLine[] {
  const a = lines(before);
  const b = lines(after);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end += 1;
  const mark = (kind: DiffLine["kind"], part: string[]) => part.map((text) => ({ kind, text }));
  return [
    ...mark("same", a.slice(0, start)), ...mark("del", a.slice(start, a.length - end)),
    ...mark("add", b.slice(start, b.length - end)), ...mark("same", a.slice(a.length - end))
  ];
}

export function DiffStat({ edits }: { edits: FileEdit[] }) {
  const all = edits.flatMap((edit) => diffLines(edit.before, edit.after));
  const count = (kind: DiffLine["kind"]) => all.filter((line) => line.kind === kind).length;
  return <span className="diffstat"><span className="plus">+{count("add")}</span> <span className="minus">−{count("del")}</span></span>;
}

const SIGN = { same: " ", add: "+", del: "−" };

export function DiffBody({ edit }: { edit: FileEdit }) {
  return (
    <pre className="diff"><code>{diffLines(edit.before, edit.after).map((line, i) => (
      <span key={i} className={`line ${line.kind}`}>{SIGN[line.kind]} {line.text}{"\n"}</span>
    ))}</code></pre>
  );
}

export function Diff({ edit }: { edit: FileEdit }) {
  return (
    <figure className="file">
      <figcaption><span className="path">{edit.path}</span><DiffStat edits={[edit]} /></figcaption>
      <DiffBody edit={edit} />
    </figure>
  );
}
