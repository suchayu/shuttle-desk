/** Types mirroring the backend JSON API (see backend/src/main/scala/badminton/http/Json.scala). */

/** 'Other' holds the custom events the admin adds (U11, Masters 60+, ...). */
export type AgeGroup = 'Open' | 'Senior' | 'U17' | 'U13' | 'Other';
export type Discipline = 'Singles' | 'Doubles' | 'Mixed';
export type Gender = 'Male' | 'Female';

export interface Tournament {
  id: number;
  name: string;
  /** First day, ISO date YYYY-MM-DD. */
  startDate: string;
  /** Last day (the same as startDate for a one-day tournament). */
  endDate: string;
  /** Shown on the public website next to the dates. */
  venue: string;
  /** Listed in the public website's tournament picker. */
  showOnWebsite: boolean;
  /** Matches promised to every entry (flights only; admin hint, never published). Null = off. */
  minMatches?: number | null;
}

export interface TournamentEvent {
  id: number;
  tournamentId: number;
  code: string;
  name: string;
  ageGroup: AgeGroup;
  discipline: Discipline;
  gender: Gender | null;
  maxEntries: number;
  /** The day the event is played (YYYY-MM-DD); null means the first day. */
  playDate: string | null;
  /** Added by the admin (not one of the 20 standard events). */
  custom: boolean;
  /** Players must be at least this old on the event's day. */
  minAge: number | null;
  /** Players must be younger than this on the event's day. */
  underAge: number | null;
}

export interface NewTournament {
  name: string;
  startDate: string;
  endDate: string;
  venue?: string;
  /** Leave out to keep the current value; null clears it. */
  minMatches?: number | null;
}

// ---- Events page (admin picks and edits events until the start date) ------------------------------------

export interface EventView extends TournamentEvent {
  entries: number;
  drawLocked: boolean;
  /** "players must be under 13", "open to all ages", ... */
  ageRule: string;
}

/** A standard event the tournament does not offer yet. */
export interface EventDef {
  code: string;
  name: string;
  ageGroup: AgeGroup;
  discipline: Discipline;
  gender: Gender | null;
  maxEntries: number;
}

export interface EventsPage {
  tournament: Tournament;
  /** False from the start date: the event list is locked. */
  editable: boolean;
  events: EventView[];
  available: EventDef[];
}

export interface CustomEventInput {
  name: string;
  discipline: Discipline;
  gender: Gender | null;
  minAge: number | null;
  underAge: number | null;
  maxEntries: number;
  playDate: string | null;
}

export interface EventChange {
  maxEntries: number;
  playDate: string | null;
  name?: string;
  minAge?: number | null;
  underAge?: number | null;
}

export interface CheckInPlayer {
  name: string;
  club: string;
  events: string[];
}

export interface CheckInList {
  day: string;
  days: string[];
  players: CheckInPlayer[];
}

export interface ApiError {
  error: string;
}

// ---- Registration import ----------------------------------------------------------------------------

export type Severity = 'MustFix' | 'Check' | 'Auto';
export type PartnerStatus = 'Singles' | 'Registered' | 'Unregistered' | 'Requested';

export interface IssueAction {
  id: string;
  label: string;
}

export interface Issue {
  key: string;
  severity: Severity;
  kind: string;
  where: string;
  message: string;
  actions: IssueAction[];
  resolution: string | null;
  resolutionLabel: string | null;
  /** Still waiting for a decision (auto-fixed issues are never open). */
  open: boolean;
}

export interface ImportSummary {
  fileName: string;
  importedAt: string;
  registrations: number;
  blankRows: number;
  unknownColumns: string[];
  badRows: string[];
}

export interface ImportView {
  summary: ImportSummary | null;
  issues: Issue[];
  entries: number;
  hidden: number;
}

export interface EntryView {
  id: number;
  names: string;
  clubs: string;
  partnerStatus: PartnerStatus;
  teamLevel: number;
  regOrder: number;
  hidden: boolean;
  withdrawn: boolean;
  waitList: boolean;
  seed: number | null;
  bye: boolean;
}

export interface EventEntries {
  eventId: number;
  code: string;
  name: string;
  ageGroup: AgeGroup;
  discipline: Discipline;
  maxEntries: number;
  locked: boolean;
  entries: EntryView[];
}
