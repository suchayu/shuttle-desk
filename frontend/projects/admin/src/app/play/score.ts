import { FormatView, Game, SideName, gameError } from 'shared';

export interface ScoreCheck {
  games: Game[];
  /** One message per game box (null when fine or not reached). */
  errors: (string | null)[];
  /** Games after the match is decided are not needed. */
  notNeeded: boolean[];
  winner: SideName | null;
  message: string;
}

/**
 * Checks typed scores (strings from inputs) against the event's format.
 * Mirrors the backend rules; the backend checks again when saving.
 */
export function checkScores(format: FormatView, raw: [string, string][]): ScoreCheck {
  const toWin = Math.floor(format.games / 2) + 1;
  const games: Game[] = [];
  const errors: (string | null)[] = [];
  const notNeeded: boolean[] = [];
  let a = 0;
  let b = 0;
  let blocked = false;
  for (const [ra, rb] of raw) {
    const decided = a === toWin || b === toWin;
    notNeeded.push(decided);
    if (decided || blocked) {
      errors.push(decided && (ra !== '' || rb !== '') ? 'Not needed — the match was already won.' : null);
      continue;
    }
    if (ra === '' && rb === '') {
      errors.push(null);
      blocked = true;
      continue;
    }
    const x = Number(ra);
    const y = Number(rb);
    const err = ra === '' || rb === '' ? 'Enter both scores.' : gameError(format, x, y);
    errors.push(err);
    if (err) {
      blocked = true;
      continue;
    }
    games.push([x, y]);
    if (x > y) a++;
    else b++;
  }
  const winner: SideName | null = a === toWin ? 'A' : b === toWin ? 'B' : null;
  const firstError = errors.find((e) => e !== null) ?? null;
  const message = firstError
    ? firstError
    : winner
      ? `Winner: side ${winner} (${Math.max(a, b)}–${Math.min(a, b)} in games)`
      : `Waiting for the full score (${toWin} game${toWin > 1 ? 's' : ''} to win).`;
  return { games, errors, notNeeded, winner: firstError ? null : winner, message };
}

/** Empty input rows for a format: 3 rows for best of 3, 1 row for a single game. */
export function emptyRows(format: FormatView): [string, string][] {
  return Array.from({ length: format.games }, () => ['', ''] as [string, string]);
}

/** Input rows filled from saved games. */
export function rowsFrom(format: FormatView, games: Game[]): [string, string][] {
  return emptyRows(format).map((row, i) => (games[i] ? [String(games[i][0]), String(games[i][1])] : row));
}
