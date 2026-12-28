import type { FirmaEvent, FirmaMessage } from "../firma-state";
import type { ClientMessage, UiEvent } from "../state";

const MAX_DELAY = 8000;

/** Hält die Verbindung zum Agenten. Nach jeder neuen Verbindung schickt der Server zuerst den ganzen Stand. */
export function connect(onEvent: (event: UiEvent | FirmaEvent) => void, onOnline: (online: boolean) => void): (message: ClientMessage | FirmaMessage) => void {
  let socket: WebSocket;
  let delay = 1000;
  const open = () => {
    socket = new WebSocket(`ws://${location.host}/ws`);
    socket.onopen = () => { delay = 1000; onOnline(true); };
    socket.onmessage = (event) => onEvent(JSON.parse(event.data) as UiEvent | FirmaEvent);
    socket.onclose = () => {
      onOnline(false);
      setTimeout(open, delay);
      delay = Math.min(delay * 2, MAX_DELAY);
    };
  };
  open();
  return (message) => { if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message)); };
}
