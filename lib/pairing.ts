export interface Pair {
  id: string;
  player1: string;
  player2: string;
  displayName: string;
}

export interface PairingResult {
  pairs: Pair[];
  walker: string | null;
  totalPlayers: number;
}

/**
 * Parses a bulk text area (one player per line or comma-separated)
 * into a clean, trimmed, deduplicated list of player names.
 */
export function parsePlayerRoster(rawText: string): string[] {
  const seen = new Set<string>();
  const players: string[] = [];

  for (const chunk of rawText.split(/[\n,]+/)) {
    const name = chunk.trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      players.push(name);
    }
  }

  return players;
}

/**
 * Fisher-Yates (Knuth) unbiased shuffle.
 */
export function shufflePlayers<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Randomly pairs players into doubles teams.
 * If there's an odd number of players, one player is assigned as the walker
 * (either chosen manually via `preferredWalker` or randomly selected).
 */
export function generateRandomPairs(
  players: string[],
  preferredWalker?: string | null
): PairingResult {
  const cleanPlayers = players.map((p) => p.trim()).filter(Boolean);
  let walker: string | null = null;
  let pool = [...cleanPlayers];

  if (pool.length % 2 === 1) {
    if (preferredWalker) {
      const idx = pool.findIndex(
        (p) => p.toLowerCase() === preferredWalker.trim().toLowerCase()
      );
      if (idx !== -1) {
        walker = pool.splice(idx, 1)[0];
      }
    }
    if (!walker) {
      const shuffled = shufflePlayers(pool);
      walker = shuffled.pop() ?? null;
      pool = shuffled;
    } else {
      pool = shufflePlayers(pool);
    }
  } else {
    pool = shufflePlayers(pool);
  }

  const pairs: Pair[] = [];
  for (let i = 0; i < pool.length; i += 2) {
    const player1 = pool[i];
    const player2 = pool[i + 1];
    pairs.push({
      id: `pair-${i / 2 + 1}`,
      player1,
      player2,
      displayName: `${player1} / ${player2}`,
    });
  }

  return {
    pairs,
    walker,
    totalPlayers: cleanPlayers.length,
  };
}
