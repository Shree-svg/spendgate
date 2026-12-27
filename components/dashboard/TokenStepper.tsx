"use client";
import { useState } from "react";

/* Token-lifecycle stepper: click through how a purchase is bounded.
   Purely explanatory — no keys, no backend calls. The mechanism it
   describes (a bounded intent token) is what the gateway enforces. */

const STEPS = [
  { title: "Buyer proposes", body: "The AI buyer states what it wants and a hard price ceiling. It cannot pay anyone directly." },
  { title: "Catalogue sanitised", body: "Merchant listings are stripped of injected instructions before the AI ever reads them." },
  { title: "Token minted", body: "A signed bounded intent token locks in the item, ceiling, expiry and a single-use nonce." },
  { title: "Gateway checks", body: "Deterministic checks verify signature, price, item, expiry and nonce. No model involved." },
  { title: "You approve", body: "Nothing is paid until a human approves. Rejecting costs nothing and the token dies unused." },
];

export default function TokenStepper() {
  const [step, setStep] = useState(0);
  const pct = ((step + 1) / STEPS.length) * 100;
  return (
    <section aria-label="How a bounded purchase works" className="shrink-0 mx-4 mt-4 rounded-[14px] p-4"
      style={{ background: "#fdeed3", border: "1px solid #e0c9a6", boxShadow: "0 2px 10px rgba(61,44,30,.08)" }}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-bold" style={{ color: "#3d2c1e" }}>How a bounded purchase works</h2>
        <div className="flex gap-2">
          <button onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0}
            className="px-3 py-1.5 text-sm font-semibold rounded-[10px] border disabled:opacity-40"
            style={{ background: "#fdf6ec", borderColor: "#e0c9a6", color: "#3d2c1e" }}>Back</button>
          <button onClick={() => setStep((s) => Math.min(STEPS.length - 1, s + 1))} disabled={step === STEPS.length - 1}
            className="px-3 py-1.5 text-sm font-bold rounded-[10px] text-white disabled:opacity-40"
            style={{ background: "#0f766e" }}>{step === STEPS.length - 1 ? "Done" : "Next step"}</button>
        </div>
      </div>
      <div className="h-2 rounded-full mt-3 overflow-hidden" style={{ background: "#f3e2c8" }} aria-hidden="true">
        <div className="progress-fill h-full rounded-full" style={{ width: `${pct}%`, background: "#0f766e" }} />
      </div>
      <ol className="grid grid-cols-2 md:grid-cols-5 gap-2 mt-3">
        {STEPS.map((s, i) => {
          const state = i < step ? "done" : i === step ? "current" : "todo";
          return (
            <li key={s.title}>
              <button onClick={() => setStep(i)} aria-current={state === "current" ? "step" : undefined}
                className="step-card w-full text-left rounded-[12px] p-3 border h-full"
                style={{
                  background: state === "current" ? "#d7efe9" : state === "done" ? "#eef6e4" : "#fdf6ec",
                  borderColor: state === "current" ? "#0f766e" : "#e0c9a6",
                  transform: state === "current" ? "translateY(-2px)" : undefined,
                  boxShadow: state === "current" ? "0 8px 18px rgba(15,118,110,.22)" : undefined,
                }}>
                <span className="flex items-center gap-1.5 text-sm font-extrabold" style={{ color: "#3d2c1e" }}>
                  <span aria-hidden="true" className={state !== "todo" ? "check-pop inline-flex" : "inline-flex"}
                    style={{ width: 20, height: 20, borderRadius: 999, alignItems: "center", justifyContent: "center", fontSize: 12,
                      background: state === "done" ? "#2e7d4f" : state === "current" ? "#0f766e" : "#e8d5b5",
                      color: state === "todo" ? "#7c6650" : "#ffffff" }}>
                    {state === "done" ? "✓" : i + 1}
                  </span>
                  {s.title}
                </span>
                <span className="block text-xs mt-1 leading-relaxed" style={{ color: "#7c6650" }}>{s.body}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
