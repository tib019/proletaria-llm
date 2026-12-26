import { createRoot } from "react-dom/client";
import { App } from "./App";

// Eingebettet in eine andere Seite könnte jemand den Nutzer unbemerkt auf „Erlauben“ klicken lassen
if (window.top === window.self) createRoot(document.getElementById("root")!).render(<App />);
