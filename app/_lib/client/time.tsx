"use client";
import { createContext, useContext, useEffect, useState } from "react";

const Ctx = createContext<number>(0);

/** One shared 1 s clock. Starts from the server render time so hydration matches. */
export function NowProvider({ initial, children }: { initial: number; children: React.ReactNode }) {
  const [now, setNow] = useState(initial);
  useEffect(() => {
    setNow(Date.now() / 1000);
    const id = setInterval(() => setNow(Date.now() / 1000), 1000);
    return () => clearInterval(id);
  }, []);
  return <Ctx.Provider value={now}>{children}</Ctx.Provider>;
}
export const useNow = () => useContext(Ctx);
