"use client";

import { useEffect } from "react";

export type ToastState = { text: string; undo?: () => void };

// The black message at the bottom of the screen. With Undo it stays 8 seconds, otherwise 3.
export default function Toast({ state, onDone }: { state: ToastState | null; onDone: () => void }) {
  useEffect(() => {
    if (!state) return;
    const t = setTimeout(onDone, state.undo ? 8000 : 3000);
    return () => clearTimeout(t);
  }, [state, onDone]);

  return (
    <div className="toast" role="status" hidden={!state} style={state ? undefined : { display: "none" }}>
      <span>{state?.text}</span>
      {state?.undo && (
        <button onClick={() => { state.undo?.(); onDone(); }}>Undo</button>
      )}
    </div>
  );
}
