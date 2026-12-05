import { dotColors, dotsText, isShort, playedCounts, playedDotsOf } from './played';
import { SheetMatch, flightSheets } from './sheets';

const side = (names: string) => ({ names, clubs: 'CBA' });
function m(over: Partial<SheetMatch>): SheetMatch {
  return {
    code: 'R1-1', stage: 'R1', round: 1, position: 1, a: null, b: null, aNote: '', bNote: '', status: 'Waiting',
    games: [], winner: null, walkover: false, court: null, ...over,
  };
}

// An 8 draw part-way: Ann had a bye, Bea won by walkover, Cal and Dan played.
const draw: SheetMatch[] = [
  m({ code: 'R1-1', position: 1, a: side('Ann'), bNote: 'Bye', status: 'Bye' }),
  m({ code: 'R1-2', position: 2, a: side('Bea'), b: side('Eve'), status: 'Done', winner: 'A', walkover: true }),
  m({ code: 'R1-3', position: 3, a: side('Cal'), b: side('Dan'), status: 'Done', winner: 'A', games: [[21, 10]] }),
  m({ code: 'R1-4', position: 4, a: side('Fay'), b: side('Gus'), status: 'Ready' }),
  m({ code: 'A2-1', stage: 'A', round: 2, position: 1, a: side('Ann'), b: side('Bea'), status: 'Done', winner: 'A', games: [[21, 15]] }),
  m({ code: 'A2-2', stage: 'A', round: 2, position: 2, a: side('Cal'), bNote: 'Winner of R1-4' }),
  m({ code: 'C2-1', stage: 'C', round: 2, position: 1, bNote: 'Bye', status: 'Waiting' }),
  m({ code: 'C2-2', stage: 'C', round: 2, position: 2, a: side('Dan'), status: 'Waiting' }),
];

describe('matches played', () => {
  it('counts only matches really played: byes and walkovers do not count', () => {
    const c = playedCounts(draw);
    expect(c.get('Ann')).toEqual({ played: 1, out: true });
    expect(c.get('Bea')?.played).toBe(1);
    expect(c.get('Eve')).toEqual({ played: 0, out: true });
    expect(c.get('Cal')).toEqual({ played: 1, out: false });
    expect(c.get('Fay')).toEqual({ played: 0, out: false });
  });

  it('is off without a minimum, for a round robin, and before the draw', () => {
    expect(playedDotsOf(draw, null)).toBeUndefined();
    expect(playedDotsOf(draw, 0)).toBeUndefined();
    expect(playedDotsOf([m({ stage: 'RR', a: side('Ann'), b: side('Bea') })], 3)).toBeUndefined();
    expect(playedDotsOf([], 3)).toBeUndefined();
    expect(playedDotsOf(draw, 3)?.('Cal')).toEqual({ played: 1, min: 3, out: false });
  });

  it('colours the dots red, yellow…, green and says who is short', () => {
    expect(dotColors(3)).toEqual(['r', 'y', 'g']);
    expect(dotColors(4)).toEqual(['r', 'y', 'y', 'g']);
    expect(dotColors(2)).toEqual(['r', 'g']);
    expect(isShort({ played: 1, min: 3, out: true })).toBe(true);
    expect(isShort({ played: 1, min: 3, out: false })).toBe(false);
    expect(isShort({ played: 3, min: 3, out: true })).toBe(false);
    expect(dotsText({ played: 1, min: 3, out: true })).toBe('1 of 3 matches played · out, 2 short');
    expect(dotsText({ played: 3, min: 3, out: true })).toBe('3 of 3 matches played · minimum reached');
  });

  it("puts the dots on each player's latest place in the flight only", () => {
    const [a] = flightSheets(draw, undefined, playedDotsOf(draw, 3));
    const withDots = a.columns.flatMap((c, ci) => c.slots.filter((s) => s.dots).map((s) => `${ci}:${s.name}`));
    // Ann and Cal reached round 2 (column 1): dots there, not in round 1. Ann won A2-1, so she's on column 2 too.
    expect(withDots).toContain('2:Ann');
    expect(withDots).not.toContain('0:Ann');
    expect(withDots).not.toContain('1:Ann');
    expect(withDots).toContain('1:Cal');
    expect(withDots).not.toContain('0:Cal');
    expect(withDots).toContain('0:Fay');
    expect(flightSheets(draw).flatMap((s) => s.columns.flatMap((c) => c.slots)).some((s) => s.dots)).toBe(false);
  });
});
