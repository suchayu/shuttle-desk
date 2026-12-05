import { GridRow, SheetMatch, blankByes, flightSheets, padGrid, roundRobinGrid, THIRD_PLACE_CODE } from './sheets';

const p = (names: string) => ({ names, clubs: 'CBA' });

function m(code: string, stage: string, round: number, position: number, partial: Partial<SheetMatch> = {}): SheetMatch {
  return {
    code, stage, round, position, a: null, b: null, aNote: '', bNote: '', status: 'Waiting', games: [], winner: null,
    walkover: false, court: null, ...partial,
  };
}

/** An 8-entry flights draw: R1 (4), A2/C2 (2 each), A3/B3/C3/D3 finals. */
function eightDraw(): SheetMatch[] {
  return [
    m('R1-1', 'R1', 1, 1, { a: p('Seed 1'), b: p('Seed 8'), status: 'Done', winner: 'A', games: [[21, 10], [21, 12]] }),
    m('R1-2', 'R1', 1, 2, { a: p('Seed 5'), b: p('Seed 4'), status: 'Done', winner: 'B', games: [[15, 21], [19, 21]] }),
    m('R1-3', 'R1', 1, 3, { a: p('Seed 3'), b: p('Seed 6'), status: 'OnCourt', court: 2 }),
    m('R1-4', 'R1', 1, 4, { a: p('Seed 7'), b: p('Seed 2') }),
    m('A2-1', 'A', 2, 1, { a: p('Seed 1'), b: p('Seed 4') }),
    m('A2-2', 'A', 2, 2, { aNote: 'Winner of R1-3', bNote: 'Winner of R1-4' }),
    m('C2-1', 'C', 2, 1, { a: p('Seed 8'), b: p('Seed 5') }),
    m('C2-2', 'C', 2, 2, { aNote: 'Loser of R1-3', bNote: 'Loser of R1-4' }),
    m('A3-1', 'A', 3, 1, { aNote: 'Winner of A2-1', bNote: 'Winner of A2-2' }),
    m('B3-1', 'B', 3, 1, { aNote: 'Loser of A2-1', bNote: 'Loser of A2-2' }),
    m('C3-1', 'C', 3, 1, { aNote: 'Winner of C2-1', bNote: 'Winner of C2-2' }),
    m('D3-1', 'D', 3, 1, { aNote: 'Loser of C2-1', bNote: 'Loser of C2-2' }),
  ];
}

describe('bracket sheets', () => {
  it('makes one sheet per flight; A starts at round 1 and ends on the champion', () => {
    const sheets = flightSheets(eightDraw());
    expect(sheets.map((s) => s.flight)).toEqual(['A', 'B', 'C', 'D']);
    const a = sheets[0];
    expect(a.columns.map((c) => c.label)).toEqual(['Round 1', 'Round 2', 'Final', 'Champion']);
    expect(a.columns.map((c) => c.slots.length)).toEqual([8, 4, 2, 1]);
    expect(sheets[1].columns.map((c) => c.label)).toEqual(['Lost in A round 2', 'Champion']);
    expect(sheets[2].columns[0].label).toBe('Lost in round 1');
  });

  it('marks winners, puts the score under the player it sent through, and shows matches on court', () => {
    const a = flightSheets(eightDraw())[0];
    expect(a.columns[0].slots[0]).toMatchObject({ name: 'Seed 1', won: true });
    expect(a.columns[0].slots[1]).toMatchObject({ name: 'Seed 8', won: false });
    expect(a.columns[1].slots[0]).toMatchObject({ name: 'Seed 1', note: '21–10, 21–12' });
    expect(a.columns[1].slots[1]).toMatchObject({ name: 'Seed 4', note: '15–21, 19–21' });
    expect(a.columns[1].slots[2]).toMatchObject({ name: 'Winner of R1-3', kind: 'tbd' });
    expect(a.columns[0].live).toEqual(['', '', 'On court 2', '']);
    expect(a.columns[3].slots[0].kind).toBe('empty'); // no champion yet
  });

  it('never shows seeds unless the admin asks for them', () => {
    expect(flightSheets(eightDraw())[0].columns[0].slots.every((s) => s.seed === undefined)).toBe(true);
    const admin = flightSheets(eightDraw(), (n) => Number(n.replace('Seed ', '')))[0];
    expect(admin.columns[0].slots.map((s) => s.seed)).toEqual([1, 8, 5, 4, 3, 6, 7, 2]);
  });

  it('shows byes, and the player of a bye as the one who went through', () => {
    const ms = eightDraw();
    ms[0] = m('R1-1', 'R1', 1, 1, { a: p('Seed 1'), aNote: '', bNote: 'Bye', status: 'Bye' });
    const a = flightSheets(ms)[0];
    expect(a.columns[0].slots[1]).toMatchObject({ name: 'Bye', kind: 'bye' });
  });

  it('adds the third-place match under Flight A when there is one', () => {
    const ms = [...eightDraw(), m(THIRD_PLACE_CODE, 'A', 3, 2, { a: p('Seed 3'), b: p('Seed 4'), status: 'Done', winner: 'B', games: [[18, 21], [20, 22]] })];
    const a = flightSheets(ms)[0];
    expect(a.columns[2].slots.length).toBe(2); // the final column still has just the final
    expect(a.third?.map((c) => c.label)).toEqual(['3rd place match', '3rd place']);
    expect(a.third?.[1].slots[0]).toMatchObject({ name: 'Seed 4', won: true });
  });

  it('round-robin grid: points each player won against each opponent, totals and places', () => {
    const rr = [
      m('RR-1-1', 'RR', 1, 1, { a: p('Ann'), b: p('Bea'), status: 'Done', winner: 'A', games: [[21, 15]] }),
      m('RR-1-2', 'RR', 1, 2, { a: p('Cat'), b: p('Ann'), status: 'Done', winner: 'A', games: [[21, 19]] }),
      m('RR-2-1', 'RR', 2, 1, { a: p('Bea'), b: p('Cat') }),
    ];
    const rows = roundRobinGrid(rr);
    expect(rows.map((r) => r.names)).toEqual(['Ann', 'Bea', 'Cat']);
    expect(rows[0].points).toEqual([NaN, 21, 19]);
    expect(rows[1].points).toEqual([15, NaN, null]);
    expect(rows.map((r) => r.total)).toEqual([40, 15, 21]);
    expect(rows.map((r) => r.place)).toEqual([1, 3, 2]);
    expect(roundRobinGrid(rr, [{ rank: 2, names: 'Ann' }])[0].place).toBe(2);
  });

  it('round-robin grid is sorted 1st to last by total once every match is played', () => {
    const rr = [
      m('RR-1-1', 'RR', 1, 1, { a: p('Ann'), b: p('Bea'), status: 'Done', winner: 'B', games: [[20, 30]] }),
      m('RR-1-2', 'RR', 1, 2, { a: p('Cat'), b: p('Ann'), status: 'Done', winner: 'A', games: [[30, 25]] }),
      m('RR-2-1', 'RR', 2, 1, { a: p('Bea'), b: p('Cat'), status: 'Done', winner: 'A', games: [[30, 29]] }),
    ];
    const rows = roundRobinGrid(rr);
    expect(rows.map((r) => r.names)).toEqual(['Bea', 'Cat', 'Ann']); // 60, 59, 45
    expect(rows.map((r) => r.place)).toEqual([1, 2, 3]);
    // Columns follow the new order: Bea's row is [self, v Cat, v Ann].
    expect(rows[0].points).toEqual([NaN, 30, 30]);
    expect(rows[2].points).toEqual([20, 25, NaN]);
  });

  it('a withdrawn player is not ranked and their matches count for nobody', () => {
    const rr = [
      m('RR-1-1', 'RR', 1, 1, { a: p('Ann'), b: p('Bea'), status: 'Done', winner: 'A', games: [[30, 10]] }),
      m('RR-1-2', 'RR', 1, 2, { a: p('Cat'), b: p('Ann'), status: 'Done', winner: 'A', games: [[30, 25]] }),
      m('RR-2-1', 'RR', 2, 1, { a: p('Bea'), b: p('Cat'), status: 'Void' }),
    ];
    // Bea withdrew: the server's standings leave her out.
    const rows = roundRobinGrid(rr, [{ rank: 1, names: 'Cat' }, { rank: 2, names: 'Ann' }]);
    const bea = rows.find((r) => r.names === 'Bea')!;
    expect(bea).toMatchObject({ withdrawn: true, place: null });
    expect(rows.find((r) => r.names === 'Ann')!.total).toBe(25); // the 30 against Bea does not count
    expect(rows.map((r) => r.names)).toEqual(['Cat', 'Ann', 'Bea']); // finished: ranked, withdrawn last
    expect(roundRobinGrid(rr, [], ['Bea']).find((r) => r.names === 'Bea')!.withdrawn).toBe(true);
  });
});

describe('blankByes', () => {
  it('leaves every "Bye" place blank and keeps players and places to be decided', () => {
    const draw = eightDraw().map((x) => (x.code === 'C2-2' ? { ...x, aNote: 'Bye' } : x));
    const c = flightSheets(draw).find((s) => s.flight === 'C')!;
    expect(c.columns[0].slots.map((s) => s.kind)).toEqual(['player', 'player', 'bye', 'tbd']);
    const blank = blankByes(c);
    expect(blank.columns[0].slots.map((s) => [s.kind, s.name])).toEqual([
      ['player', 'Seed 8'],
      ['player', 'Seed 5'],
      ['empty', ''],
      ['tbd', 'Loser of R1-4'],
    ]);
    expect(c.columns[0].slots[2].name).toBe('Bye'); // the original sheet is unchanged
  });

  it('changes nothing on a sheet without byes', () => {
    const b = flightSheets(eightDraw()).find((s) => s.flight === 'B')!;
    expect(blankByes(b)).toEqual(b);
  });
});

describe('padGrid', () => {
  const row = (names: string, i: number, n: number): GridRow => ({
    names, clubs: 'CBA', points: Array.from({ length: n }, (_, j) => (j === i ? NaN : 21)), codes: Array.from({ length: n }, (_, j) => (j === i ? null : 'RR-1')),
    total: 21, place: i + 1, withdrawn: false,
  });

  it('adds blank places up to the size, each with its own crossed-out cell', () => {
    const padded = padGrid([row('Ann', 0, 2), row('Bea', 1, 2)], 4);
    expect(padded.map((r) => r.names)).toEqual(['Ann', 'Bea', '', '']);
    expect(padded.every((r) => r.points.length === 4 && r.codes.length === 4)).toBe(true);
    expect(padded[0].points).toEqual([NaN, 21, null, null]);
    expect(padded[2].points).toEqual([null, null, NaN, null]);
    expect(padded[3].points).toEqual([null, null, null, NaN]);
    expect(padded[2].place).toBeNull();
  });

  it('leaves a grid that is already big enough as it is', () => {
    const rows = [row('Ann', 0, 2), row('Bea', 1, 2)];
    expect(padGrid(rows, 2)).toBe(rows);
    expect(padGrid(rows, 0)).toBe(rows);
  });
});
