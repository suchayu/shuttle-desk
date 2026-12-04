import { PublicMatch, Snapshot } from './snapshot';

/** A small published data file for tests. */
export function pm(partial: Partial<PublicMatch>): PublicMatch {
  return {
    id: 1,
    event: 'MS',
    eventName: "Open Men's Singles",
    code: 'R1-1',
    stage: 'R1',
    round: 1,
    position: 1,
    label: 'Round 1 · Match 1',
    routeNote: 'Winner → Flight A · Loser → Flight C',
    a: { names: 'Rahul Kim', clubs: 'CBA' },
    b: { names: 'Paul Nair', clubs: 'TOWSON' },
    aNote: '',
    bNote: '',
    status: 'Done',
    games: [[21, 12], [21, 9]],
    winner: 'A',
    walkover: false,
    court: null,
    calledAt: null,
    finishedAt: '2026-05-16T15:10:00Z',
    ...partial,
  };
}

export function sample(): Snapshot {
  const r1 = pm({});
  const onCourt = pm({ id: 2, code: 'A2-1', stage: 'A', round: 2, label: 'Flight A · Round 2', routeNote: 'Winner stays in A · Loser → Flight B',
    a: { names: 'Wei Chen', clubs: 'COLUMBIA' }, b: { names: 'Carlos Ortiz', clubs: 'SILVSPR' }, status: 'OnCourt', games: [], winner: null,
    court: 1, calledAt: '2026-05-16T15:22:00Z', finishedAt: null });
  const flightFinal = pm({ id: 3, code: 'B3-1', stage: 'B', round: 3, label: 'Flight B · Final', routeNote: '', status: 'Waiting',
    a: null, b: null, aNote: '', bNote: '', games: [], winner: null, finishedAt: null });
  const rr = pm({ id: 4, event: 'WS', eventName: "Open Women's Singles", code: 'RR-1-1', stage: 'RR', label: 'Round robin · Round 1',
    routeNote: '', a: { names: 'Grace Nguyen', clubs: 'CBA' }, b: { names: 'Hana Park', clubs: 'LRVN' }, games: [[30, 25]] });
  return {
    generatedAt: '2026-05-16T15:30:00Z',
    tournament: { name: 'Red Cross Charity 2026', startDate: '2026-05-16', endDate: '2026-05-16', venue: 'Howard County Badminton Center' },
    stats: { played: 2, total: 20, players: 18, onCourt: 1 },
    courts: [{ court: 1, match: onCourt }, { court: 2, match: null }],
    upNext: [
      pm({ id: 10, code: 'A2-2', stage: 'A', round: 2, label: 'Flight A · Round 2', status: 'Ready', games: [], winner: null,
        a: { names: 'Vikram Das', clubs: 'CBA' }, b: { names: 'Omar Tran', clubs: 'NVBC' } }),
      pm({ id: 11, code: 'C2-1', stage: 'C', round: 2, label: 'Flight C · Round 2', status: 'Ready', games: [], winner: null,
        a: { names: 'Mark Ellis', clubs: 'MD' }, b: { names: 'Brian Xu', clubs: 'NVBC' } }),
    ],
    recent: [r1],
    events: [
      { code: 'MS', name: "Open Men's Singles", ageGroup: 'Open', discipline: 'Singles', format: 'Flights',
        scoring: 'Best of 3 · 21 points · win by 2, max 30', status: 'In progress', maxEntries: 64,
        entries: [{ order: 1, names: 'Rahul Kim', clubs: 'CBA', partner: 'confirmed', waitList: false }],
        matches: [r1, onCourt, flightFinal], standings: [], flights: [{ flight: 'B', champion: null, runnerUp: null }] },
      { code: 'WS', name: "Open Women's Singles", ageGroup: 'Open', discipline: 'Singles', format: 'RoundRobin',
        scoring: '1 game · 30 points · no extension', status: 'In progress', maxEntries: 64,
        entries: [{ order: 1, names: 'Grace Nguyen', clubs: 'CBA', partner: 'confirmed', waitList: false }],
        matches: [rr],
        standings: [
          { rank: 1, names: 'Grace Nguyen', clubs: 'CBA', played: 1, won: 1, lost: 0, pointsFor: 30, pointsAgainst: 25 },
          { rank: 2, names: 'Hana Park', clubs: 'LRVN', played: 1, won: 0, lost: 1, pointsFor: 25, pointsAgainst: 30 },
        ],
        flights: [] },
      { code: 'WD', name: "Open Women's Doubles", ageGroup: 'Open', discipline: 'Doubles', format: null,
        scoring: '', status: 'Not started', maxEntries: 32,
        entries: [
          { order: 1, names: 'Emily Carter / Megan Hoang', clubs: 'LRVN / NVBC', partner: 'confirmed', waitList: false },
          { order: 2, names: 'Olivia Lopez', clubs: 'NVBC', partner: 'requested', waitList: false },
        ],
        matches: [], standings: [], flights: [] },
    ],
  };
}
