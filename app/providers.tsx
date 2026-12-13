"use client";
import "./_lib/client/polyfill";
import type { Feed } from "./_lib/types";
import { FeedProvider } from "./_lib/client/data";
import { NowProvider } from "./_lib/client/time";
import { ToastProvider } from "./_lib/client/toast";
import { TraderProvider } from "./_lib/client/trader";

export function Providers({ feed, children }: { feed: Feed; children: React.ReactNode }) {
  return (
    <NowProvider initial={feed.ts / 1000}>
      <ToastProvider>
        <TraderProvider>
          <FeedProvider initial={feed}>{children}</FeedProvider>
        </TraderProvider>
      </ToastProvider>
    </NowProvider>
  );
}
