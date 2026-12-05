import { AgeGroup, TournamentEvent } from './models';

export const AGE_GROUPS: readonly AgeGroup[] = ['Open', 'Senior', 'U17', 'U13', 'Other'];

const AGE_GROUP_LABELS: Record<AgeGroup, string> = {
  Open: 'Open',
  Senior: 'Senior (40+)',
  U17: 'Under 17',
  U13: 'Under 13',
  Other: 'Other events',
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function parts(iso: string): { y: number; m: number; d: number } {
  const [y, m, d] = iso.split('-').map(Number);
  return { y, m, d };
}

/** "Sat 16 May 2026" from "2026-05-16" (no time zone shifts). */
export function dayLabel(iso: string): string {
  const { y, m, d } = parts(iso);
  const weekday = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${weekday} ${d} ${MONTHS[m - 1]} ${y}`;
}

/** "16 May 2026", "16–17 May 2026", "30 May – 1 Jun 2026" or "30 Dec 2026 – 2 Jan 2027". */
export function dateRangeLabel(start: string, end: string): string {
  const a = parts(start);
  const b = parts(end || start);
  if (start === end || !end) return `${a.d} ${MONTHS[a.m - 1]} ${a.y}`;
  if (a.y !== b.y) return `${a.d} ${MONTHS[a.m - 1]} ${a.y} – ${b.d} ${MONTHS[b.m - 1]} ${b.y}`;
  if (a.m !== b.m) return `${a.d} ${MONTHS[a.m - 1]} – ${b.d} ${MONTHS[b.m - 1]} ${b.y}`;
  return `${a.d}–${b.d} ${MONTHS[a.m - 1]} ${a.y}`;
}

/** Every day from start to end, as YYYY-MM-DD. */
export function daysBetween(start: string, end: string): string[] {
  const out: string[] = [];
  const { y, m, d } = parts(start);
  const cur = new Date(Date.UTC(y, m - 1, d));
  for (let i = 0; i < 31; i++) {
    const iso = cur.toISOString().slice(0, 10);
    if (iso > end) break;
    out.push(iso);
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return out;
}

export function ageGroupLabel(age: AgeGroup): string {
  return AGE_GROUP_LABELS[age];
}

/**
 * An event's name inside its age-group card, without the group the card's heading already gives:
 * "Open Men's Singles" -> "Men's Singles" under Open. Custom events (under "Other events") keep their full name,
 * e.g. "U13 Singles", since nothing else on the card says which age group they are for.
 */
export function eventNameInGroup(name: string, ageGroup: AgeGroup): string {
  if (ageGroup === 'Other') return name;
  const prefix = `${ageGroup} `;
  return name.startsWith(prefix) && name.length > prefix.length ? name.slice(prefix.length) : name;
}

/** "64 players" for singles, "32 teams" for doubles and mixed. */
export function entryLimitLabel(event: TournamentEvent): string {
  return event.discipline === 'Singles'
    ? `${event.maxEntries} players`
    : `${event.maxEntries} teams`;
}

/** Events grouped by age group, in the fixed order Open, Senior, U17, U13. */
export function groupByAgeGroup(
  events: readonly TournamentEvent[],
): { ageGroup: AgeGroup; label: string; events: TournamentEvent[] }[] {
  return AGE_GROUPS.map((ageGroup) => ({
    ageGroup,
    label: ageGroupLabel(ageGroup),
    events: events.filter((e) => e.ageGroup === ageGroup),
  })).filter((g) => g.events.length > 0);
}
