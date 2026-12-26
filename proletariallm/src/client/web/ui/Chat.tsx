import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ClientMessage, UiItem, UiState } from "../state";
import { Composer, type Draft } from "./Composer";
import { Icon } from "./Icon";
import { Markdown } from "./Markdown";
import { QuestionCard } from "./QuestionCard";
import { ToolStep } from "./ToolStep";

const NEAR_BOTTOM = 80;
const imageUrl = (id: string) => `/api/image?id=${encodeURIComponent(id)}`;

/** Einträge ändern sich nur am Ende; memo hält lange Verläufe beim Mitschreiben flüssig. */
const Entry = memo(function Entry({ item, cwd }: { item: UiItem; cwd: string }) {
  switch (item.kind) {
    case "user": return (
      <div className="user">
        {item.images && <div className="images">{item.images.map((image, i) => (
          <a key={i} href={imageUrl(image.id)} target="_blank" rel="noopener"><img src={imageUrl(image.id)} alt={image.name} width={image.width} height={image.height} /></a>
        ))}</div>}
        {item.text && <div>{item.text}</div>}
      </div>
    );
    case "assistant": return <Markdown text={item.text} />;
    case "thinking": return <details className="thinking"><summary><span>Gedanken</span><Icon name="chevron" className="chevron" /></summary><p>{item.text}</p></details>;
    case "notice": return <p className={`notice ${item.level}`} role={item.level === "error" ? "alert" : undefined}>{item.text}</p>;
    case "tool": return <ToolStep item={item} cwd={cwd} />;
  }
});

function activity(state: UiState): string | undefined {
  if (!state.running || state.question) return undefined;
  const last = state.items.at(-1);
  if (last?.kind === "thinking") return "Denkt nach";
  if (last?.kind === "tool" && last.status === "running") return "Arbeitet";
  return last?.kind === "assistant" ? "Schreibt" : "Überlegt den nächsten Schritt";
}

export function Chat({ state, send, online, draft, vision, onSettings, onSearch }: {
  state: UiState; send: (message: ClientMessage) => void; online?: boolean; draft?: Draft; vision?: boolean; onSettings?: () => void; onSearch?: () => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const [following, setFollowing] = useState(true);
  const toEnd = () => { const el = scroller.current; if (el) el.scrollTop = el.scrollHeight; };

  useLayoutEffect(() => { if (following) toEnd(); }, [state.items, state.question, following]);

  // Wächst das Eingabefeld oder ändert sich das Fenster, bleibt das Ende trotzdem im Blick
  useEffect(() => {
    const el = scroller.current;
    if (!following || !el) return;
    const observer = new ResizeObserver(toEnd);
    observer.observe(el);
    observer.observe(el.firstElementChild!);
    return () => observer.disconnect();
  }, [following]);

  const busy = activity(state);
  const asking = state.question?.kind === "permission" ? state.items.findLast((item) => item.kind === "tool" && item.status === "running") : undefined;
  const empty = state.items.length === 0 && !state.running;
  return (
    <div className="chat">
      <div className="scroller" ref={scroller} onScroll={(e) => { const el = e.currentTarget; setFollowing(el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM); }}>
        <div className="column">
          {empty && (
            <div className="welcome">
              <h1>Was soll ich bauen?</h1>
              <p>{state.status.cwd && <span className="path">{state.status.cwd}</span>}</p>
              <p><kbd>Strg</kbd> <kbd>K</kbd> findet Befehle, Skills und Sitzungen.</p>
            </div>
          )}
          {state.items.map((item) => <Entry key={item.id} item={item} cwd={state.status.cwd} />)}
          <p className="busy" role="status">{busy && <><span className="pulse" />{busy}</>}</p>
        </div>
      </div>
      <div className="dock column">
        {!following && <button className="round jump" aria-label="Zum Ende" title="Zum Ende" onClick={() => setFollowing(true)}><Icon name="down" /></button>}
        {state.question && <QuestionCard key={state.question.id} question={state.question} edits={asking?.kind === "tool" ? asking.edits : []} cwd={state.status.cwd} send={send} />}
        <Composer running={state.running} send={send} online={online} draft={draft} vision={vision} status={state.status.model ? state.status : undefined} onSettings={onSettings} onSearch={onSearch} />
      </div>
    </div>
  );
}
