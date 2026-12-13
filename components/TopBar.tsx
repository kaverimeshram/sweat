"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useTrader } from "../app/_lib/client/trader";
import { useKeeper } from "../app/_lib/client/data";
import { useToast } from "../app/_lib/client/toast";
import { short } from "../app/_lib/format";

const NAV = [
  { href: "/live", label: "Live", match: (p: string) => p === "/live" || p.startsWith("/g/") },
  { href: "/me", label: "Me", match: (p: string) => p.startsWith("/me") },
  { href: "/receipts", label: "Receipts", match: (p: string) => p.startsWith("/receipts") },
  { href: "/stats", label: "Stats", match: (p: string) => p.startsWith("/stats") },
];

function WalletMenu() {
  const tr = useTrader();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  const label = tr.address ? short(tr.address, 4, 4) : "Wallet";
  return (
    <div className="wallet" ref={box}>
      <button className="btn ghost wallet-btn" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu">
        <span className={"wallet-kind " + tr.mode}>{tr.mode === "wallet" ? tr.walletName : "Instant"}</span>
        <span className="mono">{label}</span>
      </button>
      {open ? (
        <div className="menu" role="menu">
          <div className="menu-title">Play with</div>
          <div className="menu-row cur">
            <span>{tr.mode === "wallet" ? tr.walletName : "Instant wallet"}</span>
            <span className="mono">{tr.address ? short(tr.address, 6, 6) : "loading"}</span>
          </div>
          {tr.mode === "burner" ? (
            <>
              {tr.availableWallets.map((w) => (
                <button key={w.name} className="menu-item" role="menuitem" onClick={() => { tr.connectWallet(w.name); setOpen(false); }}>
                  <img src={w.icon} alt="" width={20} height={20} />
                  {w.installed ? "Connect " + w.name : "Get " + w.name}
                </button>
              ))}
              <button
                className="menu-item"
                role="menuitem"
                onClick={async () => {
                  const k = tr.exportKey();
                  if (k) {
                    await navigator.clipboard.writeText(k).catch(() => {});
                    toast.push({ tone: "info", text: "Instant wallet key copied. Import it into Phantom or Solflare to keep this account." });
                  }
                  setOpen(false);
                }}
              >
                Copy instant wallet key
              </button>
            </>
          ) : (
            <button className="menu-item" role="menuitem" onClick={() => { tr.disconnectWallet(); setOpen(false); }}>
              Disconnect, back to instant wallet
            </button>
          )}
          {tr.address ? (
            <a className="menu-item" role="menuitem" href={"https://solscan.io/account/" + tr.address + "?cluster=devnet"} target="_blank" rel="noreferrer">
              Address on Solscan
            </a>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

const KEEPER_TEXT = { wait: "Keeper", ok: "Keeper live", slow: "Keeper slow", off: "Keeper offline" } as const;

export function TopBar() {
  const path = usePathname();
  const tr = useTrader();
  const k = useKeeper();
  const brand = (
    <Link href="/" className="brand" aria-label="Sweat, home">
      <span className="brand-mark" aria-hidden><i /><i /><i /></span>
      <span className="brand-word">SWEAT</span>
    </Link>
  );
  // the landing carries no wallet: brand and the three public routes only
  if (path === "/")
    return (
      <header className="topbar land">
        <div className="topbar-in">
          {brand}
          <span className="net" title="Solana devnet">devnet</span>
          <nav className="nav" aria-label="Primary">
            {NAV.filter((n) => n.href !== "/me").map((n) => (
              <Link key={n.href} href={n.href} className="nav-a">{n.label}</Link>
            ))}
          </nav>
        </div>
      </header>
    );
  return (
    <>
      <header className="topbar">
        <div className="topbar-in">
          {brand}
          <span className="net" title="Solana devnet">devnet</span>
          <nav className="nav" aria-label="Primary">
            {NAV.map((n) => (
              <Link key={n.href} href={n.href} className={"nav-a" + (n.match(path) ? " on" : "")} aria-current={n.match(path) ? "page" : undefined}>
                {n.label}
              </Link>
            ))}
          </nav>
          <div className="top-right">
            <span className={"kdot " + (k.state === "slow" ? "slow" : k.state)} title={KEEPER_TEXT[k.state]}>
              <i /> <span className="kdot-t">{KEEPER_TEXT[k.state]}</span>
            </span>
            <span className="bal" title="mUSDC balance">
              <b className="num">{tr.usdc === null ? "\u2026" : tr.usdc.toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 })}</b>
              <small>mUSDC</small>
            </span>
            <button className="btn amber faucet" onClick={() => tr.faucet()} disabled={tr.funding || !tr.address}>
              {tr.funding ? "Funding" : "Faucet"}
            </button>
            <WalletMenu />
          </div>
        </div>
        {tr.fundNote ? <div className="fundnote" role="status">{tr.fundNote}</div> : null}
      </header>
      <nav className="tabbar" aria-label="Primary mobile">
        {NAV.map((n) => (
          <Link key={n.href} href={n.href} className={"tab" + (n.match(path) ? " on" : "")} aria-current={n.match(path) ? "page" : undefined}>
            {n.label}
          </Link>
        ))}
      </nav>
    </>
  );
}
