/**
 * Fence usage (salt fork, 2026-11-28) — which drawing tool the model actually
 * reaches for. Derived from the stored transcripts on request; nothing new is
 * written to disk, so a bad count can never damage a record.
 */
import { FENCE_LANGUAGES, countSession } from "@/src/core";
import { listChats, stores } from "@/src/server";

export const dynamic = "force-dynamic";

export async function GET() {
	const chats = listChats();
	const totals: Record<string, number> = {};
	const sessions: Array<{ id: string; title: string; updatedAt: string; counts: Record<string, number>; assistantTurns: number }> = [];
	for (const chat of chats) {
		const record = stores.chatStore.getChat(chat.id);
		if (!record) continue;
		const usage = countSession(record.messages ?? []);
		const entries = Object.entries(usage.counts);
		if (entries.length === 0) continue;
		for (const [language, count] of entries) totals[language] = (totals[language] ?? 0) + count;
		sessions.push({ id: chat.id, title: chat.title, updatedAt: chat.updatedAt, counts: usage.counts, assistantTurns: usage.messages });
	}
	sessions.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
	return Response.json({
		languages: FENCE_LANGUAGES,
		totals,
		sessions: sessions.slice(0, 50),
		scanned: chats.length,
		withFences: sessions.length,
	});
}
