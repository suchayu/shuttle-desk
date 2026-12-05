import { dateRangeLabel, dayLabel, daysBetween, entryLimitLabel, eventNameInGroup, groupByAgeGroup } from './labels';
import { TournamentEvent } from './models';

function event(partial: Partial<TournamentEvent>): TournamentEvent {
  return {
    id: 1,
    tournamentId: 1,
    code: 'MS',
    name: "Open Men's Singles",
    ageGroup: 'Open',
    discipline: 'Singles',
    gender: 'Male',
    maxEntries: 64,
    playDate: null,
    custom: false,
    minAge: null,
    underAge: null,
    ...partial,
  };
}

describe('labels', () => {
  it('describes singles limits in players and doubles limits in teams', () => {
    expect(entryLimitLabel(event({}))).toBe('64 players');
    expect(entryLimitLabel(event({ discipline: 'Mixed', gender: null, maxEntries: 32 }))).toBe(
      '32 teams',
    );
  });

  it('groups events in Open, Senior, U17, U13 order and skips empty groups', () => {
    const groups = groupByAgeGroup([
      event({ id: 1, code: 'BS13', ageGroup: 'U13' }),
      event({ id: 2, code: 'MS', ageGroup: 'Open' }),
    ]);
    expect(groups.map((g) => g.label)).toEqual(['Open', 'Under 13']);
    expect(groups[1].events.map((e) => e.code)).toEqual(['BS13']);
  });

  it('returns no groups for no events', () => {
    expect(groupByAgeGroup([])).toEqual([]);
  });

  it('shows one day, a range within a month, across months and across years', () => {
    expect(dateRangeLabel('2026-05-16', '2026-05-16')).toBe('16 May 2026');
    expect(dateRangeLabel('2026-05-16', '2026-05-17')).toBe('16–17 May 2026');
    expect(dateRangeLabel('2026-05-30', '2026-06-01')).toBe('30 May – 1 Jun 2026');
    expect(dateRangeLabel('2026-12-30', '2027-01-02')).toBe('30 Dec 2026 – 2 Jan 2027');
  });

  it('names the weekday and lists every day of the tournament', () => {
    expect(dayLabel('2026-05-16')).toBe('Sat 16 May 2026');
    expect(daysBetween('2026-05-30', '2026-06-01')).toEqual(['2026-05-30', '2026-05-31', '2026-06-01']);
    expect(daysBetween('2026-05-16', '2026-05-16')).toEqual(['2026-05-16']);
  });

  it('puts custom events last, under "Other events"', () => {
    const groups = groupByAgeGroup([event({ ageGroup: 'Other', name: 'U11 Boys Singles' }), event({})]);
    expect(groups.map((g) => g.label)).toEqual(['Open', 'Other events']);
  });
});

describe('eventNameInGroup', () => {
  it('drops the age group the card heading already shows', () => {
    expect(eventNameInGroup("Open Men's Singles", 'Open')).toBe("Men's Singles");
    expect(eventNameInGroup("U13 Girls Doubles", 'U13')).toBe('Girls Doubles');
  });

  it('keeps the full name of custom events under "Other events"', () => {
    expect(eventNameInGroup('U13 Singles', 'Other')).toBe('U13 Singles');
    expect(eventNameInGroup('U19 Boys Doubles', 'Other')).toBe('U19 Boys Doubles');
  });

  it('keeps names that do not start with their own age group', () => {
    expect(eventNameInGroup("U17 Boys Singles", 'Open')).toBe("U17 Boys Singles");
    expect(eventNameInGroup('Open', 'Open')).toBe('Open');
  });
});
