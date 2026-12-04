import { gridColumns } from './screen-layout';

describe('gridColumns', () => {
  // Grid area of a 16:9 TV after the header and "Up next" bar.
  const tv = 16 / 9 / 0.78;

  it('fills a widescreen TV evenly', () => {
    expect(gridColumns(1, tv)).toBe(1);
    expect(gridColumns(4, tv)).toBe(2);
    expect(gridColumns(6, tv)).toBe(3);
    expect(gridColumns(8, tv)).toBe(4);
    expect(gridColumns(12, tv)).toBe(4);
    expect(gridColumns(16, tv)).toBe(4);
  });

  it('uses fewer columns on a portrait screen and more on an ultra-wide one', () => {
    const portrait = 9 / 16 / 0.78;
    expect(gridColumns(6, portrait)).toBeLessThan(gridColumns(6, tv));
    expect(gridColumns(16, portrait)).toBe(3);
    expect(gridColumns(16, 4)).toBeGreaterThan(gridColumns(16, tv));
  });

  it('copes with odd input', () => {
    expect(gridColumns(0, tv)).toBe(1);
    expect(gridColumns(6, 0)).toBe(3);
    expect(gridColumns(6, Number.NaN)).toBe(3);
  });
});
