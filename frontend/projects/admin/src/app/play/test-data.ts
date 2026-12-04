import { EventDrawView, MatchView } from 'shared';

/** Builders for page tests. */
export function match(partial: Partial<MatchView> = {}): MatchView {
  return {
    id: 1,
    eventId: 10,
    eventCode: 'MS',
    eventName: "Open Men's Singles",
    code: 'R1-1',
    stage: 'R1',
    round: 1,
    position: 1,
    label: 'Round 1 · Match 1',
    routeNote: 'Winner → Flight A · Loser → Flight C',
    a: { entryId: 1, names: 'Rahul Kim', clubs: 'CBA' },
    b: { entryId: 2, names: 'Paul Nair', clubs: 'TOWSON' },
    aNote: '',
    bNote: '',
    status: 'Ready',
    games: [],
    winner: null,
    walkover: false,
    court: null,
    calledAt: null,
    finishedAt: null,
    needsReplay: false,
    format: { games: 3, points: 21, extension: true, description: 'Best of 3 · 21 points · win by 2, max 30', changeEnds: 'Change ends after each game, and at 11 in game 3' },
    ...partial,
  };
}

export function draw(partial: Partial<EventDrawView> = {}): EventDrawView {
  return {
    eventId: 10,
    tournamentId: 1,
    code: 'MS',
    name: "Open Men's Singles",
    plannedFormat: 'Flights',
    locked: false,
    roundRobinFormat: { games: 1, points: 30, extension: false, description: '1 game · 30 points · no extension', changeEnds: 'Change ends at 15' },
    flightFormat: { games: 3, points: 21, extension: true, description: 'Best of 3 · 21 points · win by 2, max 30', changeEnds: 'Change ends after each game, and at 11 in game 3' },
    entries: [
      { id: 1, names: 'Rahul Kim', clubs: 'CBA', teamLevel: 8, seed: 1, bye: false },
      { id: 2, names: 'Vikram Das', clubs: 'CBA', teamLevel: 7, seed: 2, bye: false },
    ],
    byesNeeded: 0,
    preview: [{ label: 'Match 1', a: 'Rahul Kim', b: 'Paul Nair', clash: false }],
    warnings: [],
    matches: [],
    standings: [],
    flights: [],
    hasResults: false,
    ...partial,
  };
}
