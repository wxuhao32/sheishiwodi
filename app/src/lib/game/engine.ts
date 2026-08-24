import type { Camp, PublicPlayer, Role, WordPair } from "./types";

export function fisherYates<T>(items: T[]): T[] {
  const next = [...items];
  for (let i = next.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const a = next[i]!;
    next[i] = next[j]!;
    next[j] = a;
  }
  return next;
}

export function assignIdentities(
  playerIds: string[],
  pair: WordPair,
): Record<string, { role: Role; word: string }> {
  const shuffled = fisherYates(playerIds);
  const undercoverId = shuffled[0];
  const result: Record<string, { role: Role; word: string }> = {};
  for (const id of playerIds) {
    if (id === undercoverId) {
      result[id] = { role: "undercover", word: pair.undercover };
    } else {
      result[id] = { role: "civilian", word: pair.civilian };
    }
  }
  return result;
}

export function tallyVotes(
  votes: Record<string, string>,
  aliveIds: string[],
): { counts: Record<string, number>; eliminatedId: string | null } {
  const counts: Record<string, number> = {};
  for (const id of aliveIds) counts[id] = 0;
  for (const target of Object.values(votes)) {
    if (counts[target] !== undefined) counts[target] += 1;
  }
  let max = 0;
  for (const id of aliveIds) max = Math.max(max, counts[id] ?? 0);
  const tied = aliveIds.filter((id) => (counts[id] ?? 0) === max);
  if (tied.length !== 1 || max === 0) {
    return { counts, eliminatedId: null };
  }
  return { counts, eliminatedId: tied[0]! };
}

export function winnerAfterElimination(
  identities: Record<string, { role: Role; word: string }>,
  aliveIds: string[],
  eliminatedId: string | null,
): Camp | null {
  if (!eliminatedId) return null;
  if (identities[eliminatedId]?.role === "undercover") return "civilian";
  const remaining = aliveIds.filter((id) => id !== eliminatedId);
  const undercoverAlive = remaining.some(
    (id) => identities[id]?.role === "undercover",
  );
  if (undercoverAlive && remaining.length <= 2) return "undercover";
  return null;
}

export function aiChooseVote(
  voterId: string,
  aliveIds: string[],
  identities: Record<string, { role: Role; word: string }>,
): string {
  const others = aliveIds.filter((id) => id !== voterId);
  const fallback = others[0] ?? voterId;
  const voter = identities[voterId];
  if (voter?.role === "undercover") {
    const civs = others.filter((id) => identities[id]?.role === "civilian");
    return civs[Math.floor(Math.random() * civs.length)] ?? fallback;
  }
  const undercoverId = others.find(
    (id) => identities[id]?.role === "undercover",
  );
  if (undercoverId && Math.random() < 0.42) return undercoverId;
  const civs = others.filter((id) => identities[id]?.role === "civilian");
  return civs[Math.floor(Math.random() * civs.length)] ?? fallback;
}

export function speakingOrder(players: PublicPlayer[]): string[] {
  return players.filter((p) => p.isAlive && p.joined).map((p) => p.id);
}
