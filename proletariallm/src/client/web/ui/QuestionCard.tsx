import { useState } from "react";
import type { ClientMessage, UiQuestion } from "../state";
import { toolLabel } from "./labels";

/** Standardtext der Rechteprüfung, sagt dem Nutzer nichts Neues */
const GENERIC = /^ask für \S+ im Modus \S+\.$/;

export function QuestionCard({ question, send }: { question: UiQuestion; send: (message: ClientMessage) => void }) {
  const [text, setText] = useState("");
  const answer = (value: string) => send({ type: "answer", id: question.id, value });

  if (question.kind === "permission") {
    return (
      <section className="question" aria-label="Rückfrage">
        <h2>{question.toolName.endsWith("bash") ? "Diesen Befehl ausführen?" : `${toolLabel(question.toolName)} erlauben?`}</h2>
        <pre>{question.detail}</pre>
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
