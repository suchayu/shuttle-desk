import { FormatView } from 'shared';
import { checkScores, emptyRows, rowsFrom } from './score';

const std: FormatView = { games: 3, points: 21, extension: true, description: 'Best of 3', changeEnds: '' };
const oneTo30: FormatView = { games: 1, points: 30, extension: false, description: '1 game to 30', changeEnds: '' };

describe('checkScores', () => {
  it('finds the winner of a best-of-3 match', () => {
    const c = checkScores(std, [['21', '15'], ['19', '21'], ['22', '20']]);
    expect(c.winner).toBe('A');
    expect(c.games).toEqual([[21, 15], [19, 21], [22, 20]]);
  });

  it('marks game 3 as not needed after a 2-0 win', () => {
    const c = checkScores(std, [['21', '15'], ['21', '17'], ['', '']]);
    expect(c.winner).toBe('A');
    expect(c.notNeeded).toEqual([false, false, true]);
  });

  it('rejects impossible scores and does not pick a winner', () => {
    const c = checkScores(std, [['25', '20'], ['21', '10'], ['', '']]);
    expect(c.errors[0]).toContain('not a finished game');
    expect(c.winner).toBeNull();
  });

  it('waits when the match is not complete', () => {
    expect(checkScores(std, [['21', '15'], ['', ''], ['', '']]).message).toContain('Waiting');
  });

  it('one game to 30 with no extension accepts 30-29 and rejects 31-29', () => {
    expect(checkScores(oneTo30, [['29', '30']]).winner).toBe('B');
    expect(checkScores(oneTo30, [['31', '29']]).winner).toBeNull();
  });

  it('builds input rows from the format and saved games', () => {
    expect(emptyRows(oneTo30)).toEqual([['', '']]);
    expect(rowsFrom(std, [[21, 18]])).toEqual([['21', '18'], ['', ''], ['', '']]);
  });
});
