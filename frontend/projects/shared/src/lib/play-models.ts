/** Draws, matches and results (mirrors backend/src/main/scala/badminton/http/DrawJson.scala). */

import { AgeGroup, Discipline } from './models';

export type Game = [number, number];
export type MatchStatus = 'Waiting' | 'Ready' | 'OnCourt' | 'Done' | 'Bye' | 'Void';
export type SideName = 'A' | 'B';

export interface SideView {
  entryId: number;
  names: string;
  clubs: string;
}

export interface FormatView {
  games: number;
  points: number;
  extension: boolean;
  description: string;
  /** "Change ends at 15" (half the points; in a best of 3 also after each game). */
  changeEnds: string;
}

export interface MatchView {
  id: number;
  eventId: number;
  eventCode: string;
  eventName: string;
  code: string;
  stage: string;
  round: number;
  position: number;
  label: string;
  routeNote: string;
  a: SideView | null;
  b: SideView | null;
  aNote: string;
  bNote: string;
  status: MatchStatus;
  games: Game[];
  winner: SideName | null;
  walkover: boolean;
  court: number | null;
  calledAt: string | null;
  finishedAt: string | null;
  needsReplay: boolean;
  format: FormatView;
  /** The day the event is played (YYYY-MM-DD), or null for the first day. */
  eventDay?: string | null;
  /** Admin only: where each place is filled from ("Loser of R1-4"); empty in round 1. */
  aFrom?: string;
  bFrom?: string;
  /** Admin only: the admin gave a bye in this place (can be undone). */
  aByeSet?: boolean;
  bByeSet?: boolean;
  /** Admin only: who was in this place before a replacement from the wait list (can be put back). */
  aReplaced?: string | null;
  bReplaced?: string | null;
  /** Admin only: an empty place waiting for the admin to fill it (real-wins routing: no automatic bye). */
  aOpen?: boolean;
  bOpen?: boolean;
  /** Admin only: the admin left this place empty (it can be put back to being filled automatically). */
  aOpenSet?: boolean;
  bOpenSet?: boolean;
}

export interface StandingView {
  rank: number;
  entry: SideView;
  played: number;
  won: number;
  lost: number;
  pointsFor: number;
  pointsAgainst: number;
}

export interface FlightResult {
  flight: string;
  champion: SideView | null;
  runnerUp: SideView | null;
  /** Flight A only, when the event has more than 16 entries: winner of the third-place match. */
  third?: SideView | null;
}

export interface SeedEntry {
  id: number;
  names: string;
  clubs: string;
  teamLevel: number;
  seed: number;
  bye: boolean;
}

export interface PreviewPair {
  label: string;
  a: string | null;
  b: string | null;
  clash: boolean;
}

export interface DrawSummary {
  eventId: number;
  code: string;
  name: string;
  ageGroup: AgeGroup;
  discipline: Discipline;
  entries: number;
  plannedFormat: 'Flights' | 'RoundRobin';
  locked: boolean;
  played: number;
  total: number;
  /** Losers move by real wins (byes don't count); false = fixed routing (draws locked earlier). */
  realWins?: boolean;
  /** Admin only: players who drop to a lower flight but found no empty place there. */
  alerts?: string[];
}

export interface EventDrawView {
  eventId: number;
  tournamentId: number;
  code: string;
  name: string;
  plannedFormat: 'Flights' | 'RoundRobin';
  locked: boolean;
  roundRobinFormat: FormatView;
  /** The format used if the event plays flights (8 or more entries). */
  flightFormat: FormatView;
  entries: SeedEntry[];
  byesNeeded: number;
  preview: PreviewPair[];
  warnings: string[];
  matches: MatchView[];
  standings: StandingView[];
  flights: FlightResult[];
  hasResults: boolean;
}

export interface CourtView {
  court: number;
  current: MatchView | null;
  /** Marked "Not in action": no match can be called to it. */
  off: boolean;
}

/** A player still resting after their last match, and when they may be called (ISO time). */
export interface RestNote {
  playerId: number;
  name: string;
  readyAt: string;
}

export interface QueueItem {
  match: MatchView;
  busy: string[];
  /** Players still resting: the match can't be called until they are ready or marked "Ready now". */
  resting: RestNote[];
  /** Its event is played on a later day: not up next yet (hidden on the public site); the desk can still call it. */
  later?: boolean;
}

export interface DeskView {
  courtCount: number;
  courts: CourtView[];
  queue: QueueItem[];
  recent: MatchView[];
  restAdultMinutes: number;
  restJuniorMinutes: number;
  /** How long the venue court screen shows a new call. */
  announceSeconds: number;
}

export interface ChangeView {
  at: string;
  what: string;
  why: string;
}

export interface PublishStatus {
  snapshotDir: string;
  gitEnabled: boolean;
  /** Tournaments shown on the website, newest first. */
  shownTournamentIds: number[];
  paused: boolean;
  pendingChanges: boolean;
  pendingPush: boolean;
  lastPublishedAt: string | null;
  lastPushedAt: string | null;
  lastError: string | null;
  nextPublishInSeconds: number | null;
}

/** "21–18, 21–15", or "Walkover" when there are no games. */
export function scoreText(games: Game[], walkover = false): string {
  if (walkover) return 'Walkover';
  return games.map(([a, b]) => `${a}–${b}`).join(', ');
}

/** Checks a game score against the event's format. Mirrors backend Scoring.gameError. */
/** With extension a game ends at this score at the latest: 30 for games to 21, 21 for games to 15 (as the backend). */
export function scoreCap(points: number): number {
  if (points >= 30) return points;
  return Math.min(30, points + (points <= 15 ? 6 : 9));
}

export function gameError(f: { points: number; extension: boolean }, a: number, b: number): string | null {
  const hi = Math.max(a, b);
  const lo = Math.min(a, b);
  if (a < 0 || b < 0 || !Number.isInteger(a) || !Number.isInteger(b)) return 'Enter whole numbers.';
  if (f.extension) {
    const cap = scoreCap(f.points);
    const ok =
      (hi === f.points && lo <= f.points - 2) ||
      (hi > f.points && hi < cap && hi - lo === 2) ||
      (hi === cap && lo >= cap - 2 && lo <= cap - 1);
    return ok ? null : `${a}–${b} is not a finished game (first to ${f.points}, win by 2, max ${cap}).`;
  }
  return hi === f.points && lo < f.points
    ? null
    : `${a}–${b} is not a finished game (the game ends when one side reaches ${f.points}).`;
}
