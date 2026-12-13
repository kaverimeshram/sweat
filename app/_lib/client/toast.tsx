"use client";
import { createContext, useCallback, useContext, useState } from "react";
import { SOLSCAN_TX } from "../env";

interface Toast {
  id: number;
  tone: "ok" | "bad" | "info";
  text: string;
  sig?: string;
}
const Ctx = createContext<{ push: (t: Omit<Toast, "id">) => void }>({ push: () => {} });

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((t: Omit<Toast, "id">) => {
    const id = Date.now() + Math.random();
    setItems((xs) => [...xs.slice(-2), { ...t, id }]);
    setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), t.sig ? 12000 : 6000);
  }, []);
  return (
    <Ctx.Provider value={{ push }}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={"toast toast-" + t.tone}>
            <span className="toast-text">{t.text}</span>
            {t.sig ? (
              <a className="toast-link" href={SOLSCAN_TX(t.sig)} target="_blank" rel="noreferrer">
                View on Solscan
              </a>
            ) : null}
            <button className="toast-x" aria-label="Dismiss" onClick={() => setItems((xs) => xs.filter((x) => x.id !== t.id))}>
              Close
            </button>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}
export const useToast = () => useContext(Ctx);
