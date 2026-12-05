import { Game, scoreText } from './play-models';
import type { PlayedDots } from './played';

/**
 * "Bracket sheets": the draw laid out like the Excel generic brackets, one sheet per flight.
 * Pure functions shared by the admin app and the public site. Works on both the admin MatchView and the
 * public match JSON (only the fields below are used).
 */

export interface SheetSide {
  names: string;
  clubs: string;
}

export interface SheetMatch {
  code: string;
  stage: string;
  round: number;
  position: number;
  a: SheetSide | null;
  b: SheetSide | null;
  aNote: string;
  bNote: string;
  status: string;
  games: Game[];
  winner: 'A' | 'B' | null;
  walkover: boolean;
  court: number | null;
}

export interface SheetSlot {
  name: string;
  club: string;
  /** player, a bye, a place still to be decided ("Winner of A2-3"), or nothing. */
  kind: 'player' | 'bye' | 'tbd' | 'empty';
  won: boolean;
  /** Under the line: the score of the match that put this player here. */
  note: string;
  /** Admin only: the seed, shown in the first column of Flight A. */
  seed?: number;
  /** Admin only: matches played against the promised minimum, on the player's latest place in the flight. */
  dots?: PlayedDots;
}

/** The match behind a pair of slots (used by the admin Edit draw sheet to pick and mark matches). */
export interface SheetPairInfo {
  code: string;
  status: string;
  court: number | null;
  score: string;
}

export interface SheetColumn {
  label: string;
  slots: SheetSlot[];
  /** One per pair of slots: "On court 3" while that match is being played. */
  live: string[];
  /** One per pair of slots: the match itself. Empty for the champion column. */
  matches: SheetPairInfo[];
}

export interface FlightSheet {
  flight: 'A' | 'B' | 'C' | 'D';
  title: string;
  sub: string;
  columns: SheetColumn[];
  /** Flight A, more than 16 entries: the third-place match and its winner. */
  third: SheetColumn[] | null;
}

export const THIRD_PLACE_CODE = 'A-3RD';

const FLIGHT_INFO = {
  A: { sub: 'Won rounds 1 and 2', first: 'Round 1' },
  B: { sub: 'Won round 1, lost round 2', first: 'Lost in A round 2' },
  C: { sub: 'Lost round 1, won round 2', first: 'Lost in round 1' },
  D: { sub: 'Lost rounds 1 and 2', first: 'Lost in C round 2' },
} as const;

function side(m: SheetMatch, s: 'A' | 'B'): SheetSlot {
  const p = s === 'A' ? m.a : m.b;
  const won = m.status === 'Done' && m.winner === s;
  if (p) return { name: p.names, club: p.clubs, kind: 'player', won, note: '' };
  const note = s === 'A' ? m.aNote : m.bNote;
  if (note === 'Bye') return { name: 'Bye', club: '', kind: 'bye', won: false, note: '' };
  return { name: note, club: '', kind: note ? 'tbd' : 'empty', won: false, note: '' };
}

/** Who went through from a match: the winner, or the only player of a bye. */
function through(m: SheetMatch): SheetSide | null {
  if (m.status === 'Bye') return m.a ?? m.b;
  if (m.status !== 'Done') return null;
  return m.winner === 'A' ? m.a : m.winner === 'B' ? m.b : null;
}

function resultNote(m: SheetMatch): string {
  return m.status === 'Done' ? scoreText(m.games, m.walkover) : '';
}

function roundLabel(matches: number, round: number): string {
  if (matches === 1) return 'Final';
  if (matches === 2) return 'Semi-final';
  if (matches === 4) return 'Quarter-final';
  return `Round ${round}`;
}

/** Turns rounds of matches (each round in position order) into sheet columns, ending with the winner. */
export function columnsFor(rounds: SheetMatch[][], firstLabel: string, lastLabel: string): SheetColumn[] {
  const cols: SheetColumn[] = rounds.map((ms, c) => {
    const slots = ms.flatMap((m) => [side(m, 'A'), side(m, 'B')]);
    if (c > 0) {
      // Score of the match each player came through, when they really are its winner.
      slots.forEach((slot, i) => {
        const prev = rounds[c - 1][i];
        if (prev && slot.kind === 'player' && through(prev)?.names === slot.name) slot.note = resultNote(prev);
      });
    }
    return {
      label: c === 0 ? firstLabel : roundLabel(ms.length, ms[0]?.round ?? c + 1),
      slots,
      live: ms.map((m) => (m.status === 'OnCourt' && m.court ? `On court ${m.court}` : '')),
      matches: ms.map((m) => ({ code: m.code, status: m.status, court: m.court, score: resultNote(m) })),
    };
  });
  const last = rounds[rounds.length - 1]?.[0];
  const w = last ? through(last) : null;
  cols.push({
    label: lastLabel,
    slots: [
      w
        ? { name: w.names, club: w.clubs, kind: 'player', won: true, note: last ? resultNote(last) : '' }
        : { name: '', club: '', kind: 'empty', won: false, note: '' },
    ],
    live: [],
    matches: [],
  });
  return cols;
}

/** Dots go on each player's furthest place only, so a name that appears in several rounds shows them once. */
function markLatest(cols: SheetColumn[], dotsOf: (names: string) => PlayedDots | undefined): void {
  const last = new Map<string, SheetSlot>();
  cols.forEach((c) => c.slots.forEach((s) => s.kind === 'player' && last.set(s.name, s)));
  last.forEach((slot, names) => (slot.dots = dotsOf(names)));
}

function byRound(ms: SheetMatch[]): SheetMatch[][] {
  const rounds = [...new Set(ms.map((m) => m.round))].sort((a, b) => a - b);
  return rounds.map((r) => ms.filter((m) => m.round === r).sort((a, b) => a.position - b.position));
}

/**
 * Flight sheets for a flights event: A starts at round 1 (everyone), B/C/D at their first round.
 * @param seedOf admin only: seed by player names, shown in Flight A's first column
 * @param dotsOf admin only: matches played by player names, shown on each player's latest place in the flight
 */
export function flightSheets(
  matches: SheetMatch[],
  seedOf?: (names: string) => number | undefined,
  dotsOf?: (names: string) => PlayedDots | undefined,
): FlightSheet[] {
  const sheets: FlightSheet[] = [];
  (['A', 'B', 'C', 'D'] as const).forEach((f) => {
    const own = matches.filter((m) => m.stage === f && m.code !== THIRD_PLACE_CODE);
    const rounds = f === 'A' ? [...byRound(matches.filter((m) => m.stage === 'R1')), ...byRound(own)] : byRound(own);
    if (rounds.length === 0 || own.length === 0) return;
    const columns = columnsFor(rounds, FLIGHT_INFO[f].first, 'Champion');
    // Flight A's second column is always "Round 2": its losers drop to Flight B.
    if (f === 'A' && columns.length > 2) columns[1].label = 'Round 2';
    if (seedOf && f === 'A') {
      columns[0].slots.forEach((s) => {
        if (s.kind === 'player') s.seed = seedOf(s.name);
      });
    }
    const thirdMatch = f === 'A' ? matches.find((m) => m.code === THIRD_PLACE_CODE) : undefined;
    const third = thirdMatch ? columnsFor([[thirdMatch]], '3rd place match', '3rd place') : null;
    if (dotsOf) markLatest([...columns, ...(third ?? [])], dotsOf);
    sheets.push({ flight: f, title: `Flight ${f}`, sub: FLIGHT_INFO[f].sub, columns, third });
  });
  return sheets;
}

/**
 * The sheet with every "Bye" place left blank. For printed Flight B, C and D sheets: there a bye only means the
 * player came through round 1 or 2 without a match, and the boards read better without it.
 */
export function blankByes(sheet: FlightSheet): FlightSheet {
  const blank = (cols: SheetColumn[]): SheetColumn[] =>
    cols.map((c) => ({
      ...c,
      slots: c.slots.map((sl) => (sl.kind === 'bye' ? { ...sl, name: '', club: '', kind: 'empty' as const } : sl)),
    }));
  return { ...sheet, columns: blank(sheet.columns), third: sheet.third ? blank(sheet.third) : null };
}

// ---- Round robin grid (Excel "Generic Round Robin" sheet) -------------------------------------------------

export interface GridRow {
  names: string;
  clubs: string;
  /** Points this player won against each opponent (same order as rows); null = not played, NaN = self. */
  points: (number | null)[];
  /** The match against each opponent (same order), for the admin to click; null for self. */
  codes: (string | null)[];
  total: number;
  /** Null for a withdrawn player (not ranked). */
  place: number | null;
  /** Left the round robin: their matches do not count for anyone. */
  withdrawn: boolean;
}

/**
 * The grid padded with blank places up to `size` (e.g. the printed sheet always has 7, so every board looks the
 * same and a late entry can be written in). Blank places have no name, no results and their own crossed-out cell.
 */
export function padGrid(rows: GridRow[], size: number): GridRow[] {
  const n = Math.max(rows.length, size);
  if (n === rows.length) return rows;
  const widen = (r: GridRow, i: number): GridRow => ({
    ...r,
    points: Array.from({ length: n }, (_, j) => (j < r.points.length ? r.points[j] : j === i ? NaN : null)),
    codes: Array.from({ length: n }, (_, j) => (j < r.codes.length ? r.codes[j] : null)),
  });
  const blank = (i: number): GridRow =>
    widen({ names: '', clubs: '', points: [], codes: [], total: 0, place: null, withdrawn: false }, i);
  return [...rows.map(widen), ...Array.from({ length: n - rows.length }, (_, k) => blank(rows.length + k))];
}

/**
 * Rows of the round-robin grid: each player's points against each opponent, their total and place.
 * @param standings ranks from the server (total points, then head-to-head); otherwise ranked by total
 */
export function roundRobinGrid(
  matches: SheetMatch[],
  standings: { rank: number; names: string }[] = [],
  withdrawnNames: string[] = [],
): GridRow[] {
  const rr = matches.filter((m) => m.stage === 'RR');
  const players: SheetSide[] = [];
  rr.forEach((m) =>
    [m.a, m.b].forEach((p) => {
      if (p && !players.some((x) => x.names === p.names)) players.push(p);
    }),
  );
  const idx = (n: string) => players.findIndex((p) => p.names === n);
  // Withdrawn: named by the caller, or (with server standings) anyone the standings leave out.
  const out = new Set(withdrawnNames);
  if (standings.length > 0) players.forEach((p) => standings.some((s) => s.names === p.names) || out.add(p.names));
  const pts: (number | null)[][] = players.map((_, i) => players.map((__, j) => (i === j ? NaN : null)));
  const codes: (string | null)[][] = players.map(() => players.map(() => null));
  rr.forEach((m) => {
    if (!m.a || !m.b) return;
    const i = idx(m.a.names);
    const j = idx(m.b.names);
    codes[i][j] = m.code;
    codes[j][i] = m.code;
  });
  // Matches involving a withdrawn player do not count for anyone (as the server's standings).
  rr.filter((m) => m.status === 'Done' && m.a && m.b && !m.walkover && !out.has(m.a.names) && !out.has(m.b.names)).forEach((m) => {
    const i = idx(m.a!.names);
    const j = idx(m.b!.names);
    pts[i][j] = (pts[i][j] ?? 0) + m.games.reduce((s, g) => s + g[0], 0);
    pts[j][i] = (pts[j][i] ?? 0) + m.games.reduce((s, g) => s + g[1], 0);
  });
  const totals = pts.map((r) => r.reduce<number>((s, v) => s + (v !== null && !Number.isNaN(v) ? v : 0), 0));
  const order = [...totals.keys()].filter((i) => !out.has(players[i].names)).sort((a, b) => totals[b] - totals[a]);
  const rows: GridRow[] = players.map((p, i) => ({
    names: p.names,
    clubs: p.clubs,
    points: pts[i],
    codes: codes[i],
    total: totals[i],
    place: out.has(p.names) ? null : (standings.find((s) => s.names === p.names)?.rank ?? order.indexOf(i) + 1),
    withdrawn: out.has(p.names),
  }));
  // During play rows keep the draw order; once every match is played, 1st to last (columns follow the rows),
  // withdrawn players last.
  if (!roundRobinFinished(matches)) return rows;
  const rank = (r: GridRow) => r.place ?? Number.MAX_SAFE_INTEGER;
  const byPlace = [...rows.keys()].sort((a, b) => rank(rows[a]) - rank(rows[b]) || a - b);
  return byPlace.map((i) => ({
    ...rows[i],
    points: byPlace.map((j) => rows[i].points[j]),
    codes: byPlace.map((j) => rows[i].codes[j]),
  }));
}

/** Every round-robin match is played (or no longer counts). */
export function roundRobinFinished(matches: SheetMatch[]): boolean {
  const rr = matches.filter((m) => m.stage === 'RR');
  return rr.length > 0 && rr.every((m) => m.status === 'Done' || m.status === 'Void' || m.status === 'Bye');
}
