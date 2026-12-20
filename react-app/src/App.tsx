import { useState } from "react";
import { ThinkingOrb } from "thinking-orbs";

type OrbState =
  | "working"
  | "searching"
  | "solving"
  | "listening"
  | "connecting"
  | "weaving"
  | "composing"
  | "breathing"
  | "shaping";

const states: OrbState[] = [
  "working",
  "searching",
  "solving",
  "listening",
  "connecting",
  "weaving",
  "composing",
  "breathing",
  "shaping",
];

export default function App() {
  const [orbState, setOrbState] = useState<OrbState>("breathing");

  return (
    <main className="migration-preview">
      <div className="brand-mark" aria-hidden="true">◒</div>
      <p className="eyebrow">ONLY US · NEW FOUNDATION</p>
      <h1>Пространство для двоих.</h1>
      <p className="description">
        Новая архитектура интерфейса готова к переносу существующих функций.
        Старое приложение пока продолжает работать отдельно.
      </p>
      <div className="orb-stage" aria-live="polite">
        <ThinkingOrb state={orbState} size={64} theme="dark" />
        <span>{orbState}</span>
      </div>
      <div className="orb-controls" aria-label="Состояния Thinking Orb">
        {states.map((state) => (
          <button
            className={state === orbState ? "active" : ""}
            key={state}
            onClick={() => setOrbState(state)}
            type="button"
          >
            {state}
          </button>
        ))}
      </div>
      <p className="footnote">React + TypeScript + Vite · Migration preview</p>
    </main>
  );
}
