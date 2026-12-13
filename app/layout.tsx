import type { Metadata, Viewport } from "next";
import { Big_Shoulders, Instrument_Sans, Martian_Mono } from "next/font/google";
import "./globals.css";
import { Providers } from "./providers";
import { TopBar } from "../components/TopBar";
import { getFeed } from "./_lib/server/feed";

const display = Big_Shoulders({ subsets: ["latin"], weight: ["600", "700", "800", "900"], variable: "--f-display", display: "swap" });
const text = Instrument_Sans({ subsets: ["latin"], variable: "--f-text", display: "swap" });
const mono = Martian_Mono({ subsets: ["latin"], weight: ["400", "600"], variable: "--f-mono", display: "swap" });

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: { default: "Sweat. Trade the game you are sweating.", template: "%s | Sweat" },
  description: "The watch-party line: one featured game a night, deep enough that a $10 tap fills near the shown price, with a settlement receipt on Solana that no sportsbook gives.",
  openGraph: { title: "Sweat", description: "Trade the game you are sweating.", type: "website" },
};
export const viewport: Viewport = { themeColor: "#0B0C09", width: "device-width", initialScale: 1 };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const feed = await getFeed();
  return (
    <html lang="en" className={display.variable + " " + text.variable + " " + mono.variable}>
      <body>
        <Providers feed={feed}>
          <TopBar />
          <main className="main">{children}</main>
        </Providers>
      </body>
    </html>
  );
}
