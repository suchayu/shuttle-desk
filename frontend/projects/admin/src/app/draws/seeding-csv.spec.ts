import { seedingCsv } from './seeding-csv';
import { draw } from '../play/test-data';

describe('seedingCsv', () => {
  it('lists every entry in seeding order, one row each, ready for Excel', () => {
    const csv = seedingCsv([
      draw({
        entries: [
          { id: 1, names: 'Rahul Kim', clubs: 'CBA', teamLevel: 8, seed: 1, bye: true },
          { id: 2, names: 'Vikram Das', clubs: 'CBA', teamLevel: 7, seed: 2, bye: false },
        ],
      }),
      draw({ name: 'U13 Doubles', plannedFormat: 'RoundRobin', locked: true, entries: [] }),
    ]);
    expect(csv.startsWith('﻿')).toBe(true);
    const lines = csv.slice(1).trimEnd().split('\r\n');
    expect(lines).toEqual([
      'Event,Format,Draw locked,Seed,Bye,Player / team,Club,Level points',
      "Open Men's Singles,Flights,No,1,Yes,Rahul Kim,CBA,8",
      "Open Men's Singles,Flights,No,2,,Vikram Das,CBA,7",
    ]);
  });

  it('quotes cells with commas or quotes', () => {
    const csv = seedingCsv([
      draw({
        name: 'Masters, 60+',
        entries: [{ id: 1, names: 'Ann "AJ" Lee / Bo Park', clubs: 'CBA / CAT', teamLevel: 10, seed: 1, bye: false }],
      }),
    ]);
    expect(csv).toContain('"Masters, 60+",Flights,No,1,,"Ann ""AJ"" Lee / Bo Park",CBA / CAT,10');
  });
});
