import type { SheetMatch } from './sheets';

/**
 * Matches played against the tournament's promised minimum, for the admin's dots beside each name (flights
 * only, never published or printed). Counted per event; byes and walkovers don't count.
 */
export interface PlayedDots {
  played: number;
  min: number;
  /** No match left for this player in the event (knocked out, or finished). */
  out: boolean;
}

/** Statuses after which a match needs nothing more from its players. */
const FINISHED = new Set(['Done', 'Bye', 'Void']);

/** Per player (by names): matches really played (both sides there, not a walkover) and whether any are left. */
export function playedCounts(matches: SheetMatch[]): Map<string, { played: number; out: boolean }> {
  const out = new Map<string, { played: number; out: boolean }>();
  for (const m of matches) {
    const counts = m.status === 'Done' && !m.walkover && !!m.a && !!m.b;
    for (const side of [m.a, m.b]) {
      if (!side) continue;
      const cur = out.get(side.names) ?? { played: 0, out: true };
      if (counts) cur.played++;
      if (!FINISHED.has(m.status)) cur.out = false;
      out.set(side.names, cur);
    }
  }
  return out;
}

/**
 * The dots for each player of one event, or undefined when there is nothing to show: no minimum set, a round
 * robin (everyone plays everyone, so the rule doesn't apply), or no draw yet.
 */
export function playedDotsOf(
  matches: SheetMatch[],
  min: number | null | undefined,
): ((names: string) => PlayedDots | undefined) | undefined {
  if (!min || min < 1 || matches.length === 0 || matches.some((m) => m.stage === 'RR')) return undefined;
  const counts = playedCounts(matches);
  return (names) => {
    const c = counts.get(names);
    return c ? { played: c.played, min, out: c.out } : undefined;
  };
}

/** Red first, green last, yellow between (a minimum of 2 is red, green). */
export function dotColors(min: number): ('r' | 'y' | 'g')[] {
  return Array.from({ length: min }, (_, i) => (i === min - 1 ? 'g' : i === 0 ? 'r' : 'y'));
}

/** Out of the event and short of the promise: worth arranging an extra game. */
export function isShort(d: PlayedDots): boolean {
  return d.out && d.played < d.min;
}

/** "2 of 3 matches played · out, 1 short" — the dots' tooltip and screen-reader text. */
export function dotsText(d: PlayedDots): string {
  const base = `${d.played} of ${d.min} matches played`;
  if (d.played >= d.min) return `${base} · minimum reached`;
  return isShort(d) ? `${base} · out, ${d.min - d.played} short` : `${base} · still in`;
}
