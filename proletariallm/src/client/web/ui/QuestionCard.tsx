import { useEffect, useState } from "react";
import type { ClientMessage, FileEdit, UiQuestion } from "../state";
import { DiffBody } from "./Diff";
import { shortDetail, toolLabel } from "./labels";

/** Standardtext der Rechteprüfung, sagt dem Nutzer nichts Neues */
const GENERIC = /^ask für \S+ im Modus \S+\.$/;

/** So lange nimmt eine neue Karte keine Klicks an: Ein Doppelklick soll nicht schon die nächste Frage beantworten. */
const SETTLE_MS = 400;

export function QuestionCard({ question, edits = [], cwd = "", send }: { question: UiQuestion; edits?: FileEdit[]; cwd?: string; send: (message: ClientMessage) => void }) {
  const [text, setText] = useState("");
  const [ready, setReady] = useState(false);
  useEffect(() => { const timer = setTimeout(() => setReady(true), SETTLE_MS); return () => clearTimeout(timer); }, []);
  const answer = (value: string) => ready && send({ type: "answer", id: question.id, value });

  if (question.kind === "permission") {
    return (
      <section className="question" aria-label="Rückfrage">
        <h2>{question.toolName.split(": ").at(-1) === "bash" ? "Diesen Befehl ausführen?" : `${toolLabel(question.toolName)} erlauben?`}</h2>
        <pre>{shortDetail(question.toolName, question.detail, cwd)}</pre>
        {edits.map((edit, i) => <DiffBody key={i} edit={edit} />)}
        {question.reason && !GENERIC.test(question.reason) && <p className="reason">{question.reason}</p>}
        <div className="actions">
          <button className="primary" onClick={() => answer("once")}>Erlauben</button>
          {question.canAlways && <button onClick={() => answer("always")}>Immer in dieser Sitzung</button>}
          <button className="quiet" onClick={() => answer("no")}>Ablehnen</button>
        </div>
      </section>
    );
  }
  return (
    <section className="question" aria-label="Rückfrage">
      <h2>{question.text}</h2>
      {question.options.length > 0 && <div className="actions">{question.options.map((option) => <button key={option} onClick={() => answer(option)}>{option}</button>)}</div>}
      <form className="actions" onSubmit={(e) => { e.preventDefault(); if (text.trim()) answer(text.trim()); }}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Eigene Antwort" aria-label="Eigene Antwort" />
        <button className="primary" disabled={!text.trim()}>Antworten</button>
      </form>
    </section>
  );
}
