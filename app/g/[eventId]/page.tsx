import { notFound } from "next/navigation";
import { GameClient } from "../../../components/GameClient";
import { getGame } from "../../_lib/server/feed";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const g = /^\d{6,12}$/.test(eventId) ? await getGame(eventId).catch(() => null) : null;
  return { title: g ? g.away.abbr + " at " + g.home.abbr : "Game" };
}

export default async function Page({ params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  if (!/^\d{6,12}$/.test(eventId)) notFound();
  const g = await getGame(eventId).catch(() => null);
  return <GameClient eventId={eventId} initial={g} />;
}
