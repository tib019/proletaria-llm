import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { applyEvent, emptyState, type ClientMessage } from "../state";
import { Chat } from "./Chat";
import { connect } from "./connection";

export function App() {
  const [state, dispatch] = useReducer(applyEvent, undefined, () => emptyState());
  const [online, setOnline] = useState(true);
  const [denied, setDenied] = useState(false);
  const out = useRef<(message: ClientMessage) => void>(() => undefined);
  const send = useCallback((message: ClientMessage) => out.current(message), []);

  useEffect(() => {
    out.current = connect(dispatch, (now) => {
      setOnline(now);
      if (now) setDenied(false);
      // Nach einem Neustart gilt ein neuer Schlüssel; dann hilft kein Warten
      else void fetch("/api/info").then((r) => setDenied(r.status === 401), () => undefined);
    });
  }, []);

  return (
    <main className="app">
      {!online && <p className="offline" role="alert">{denied ? "Diese Adresse gilt nicht mehr. Öffne die Oberfläche neu mit proletaria --ui." : "Verbindung unterbrochen, verbinde neu …"}</p>}
      <Chat state={state} send={send} online={online} />
    </main>
  );
}
