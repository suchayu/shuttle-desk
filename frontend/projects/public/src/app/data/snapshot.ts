import { AgeGroup, Discipline, Game, ScreenSpeech } from 'shared';

/** The public data file written by the backend (SnapshotService.scala). Public information only. */
export interface PublicSide {
  names: string;
  clubs: string;
}

export interface PublicMatch {
  id: number;
  event: string;
  eventName: string;
  code: string;
  stage: string;
  round: number;
  position: number;
  label: string;
  routeNote: string;
  a: PublicSide | null;
  b: PublicSide | null;
  aNote: string;
  bNote: string;
  status: 'Waiting' | 'Ready' | 'OnCourt' | 'Done' | 'Bye' | 'Void';
  games: Game[];
  winner: 'A' | 'B' | null;
  walkover: boolean;
  court: number | null;
  calledAt: string | null;
  finishedAt: string | null;
}

export interface PublicEntry {
  order: number;
  names: string;
  clubs: string;
  partner: 'confirmed' | 'unregistered' | 'requested';
  waitList: boolean;
}

export interface PublicStanding {
  rank: number;
  names: string;
  clubs: string;
  played: number;
  won: number;
  lost: number;
  pointsFor: number;
  pointsAgainst: number;
}

export interface PublicEvent {
  code: string;
  name: string;
  ageGroup: AgeGroup;
  discipline: Discipline;
  format: 'Flights' | 'RoundRobin' | null;
  scoring: string;
  status: 'Not started' | 'Draw ready' | 'In progress' | 'Finished';
  /** The day the event is played (YYYY-MM-DD), or null for the first day. */
  day?: string | null;
  maxEntries: number;
  entries: PublicEntry[];
  matches: PublicMatch[];
  standings: PublicStanding[];
  flights: { flight: string; champion: PublicSide | null; runnerUp: PublicSide | null; third?: PublicSide | null }[];
}

/** data/tournaments.json: the tournaments on the website, newest first. */
export interface TournamentIndex {
  generatedAt: string;
  defaultId: number | null;
  tournaments: {
    id: number;
    name: string;
    startDate: string;
    endDate: string;
    venue: string;
    when: 'today' | 'upcoming' | 'past';
  }[];
}

export interface Snapshot {
  generatedAt: string;
  tournament: { name: string; startDate: string; endDate: string; venue?: string };
  stats: { played: number; total: number; players: number; onCourt: number };
  /** `off` = the court is not in action (e.g. a broken net). */
  courts: { court: number; off?: boolean; match: PublicMatch | null }[];
  /** Venue court screen: how long a new call fills the screen. */
  screen?: { announceSeconds: number };
  /** Spoken calls: only in the laptop's live data for the venue screen, never in the website files. */
  speech?: ScreenSpeech;
  upNext: PublicMatch[];
  recent: PublicMatch[];
  events: PublicEvent[];
}

export function winnerOf(m: PublicMatch): PublicSide | null {
  return m.winner === 'A' ? m.a : m.winner === 'B' ? m.b : null;
}

export function loserOf(m: PublicMatch): PublicSide | null {
  return m.winner === 'A' ? m.b : m.winner === 'B' ? m.a : null;
}

/** Where the loser of a flight match goes next, e.g. "Paul Nair moves to Flight D". */
export function moveNote(m: PublicMatch): string {
  const loser = loserOf(m);
  const winner = winnerOf(m);
  if (!loser || !winner) return '';
  if (m.stage === 'R1') return `${winner.names} to Flight A · ${loser.names} to Flight C`;
  if (m.stage === 'A' && m.round === 2) return `${loser.names} moves to Flight B`;
  if (m.stage === 'C' && m.round === 2) return `${loser.names} moves to Flight D`;
  return '';
}

/** Splits "A / B" team names into players. */
export function playersOf(side: PublicSide | null): string[] {
  return side ? side.names.split(' / ').map((s) => s.trim()) : [];
}
