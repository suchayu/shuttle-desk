import { MatchView } from 'shared';

/** Where the winner and loser of a match go next, as plain text for the result box. */
export function routing(m: MatchView): { win: string; lose: string } | null {
  if (m.stage === 'RR') return null;
  if (m.stage === 'R1') return { win: 'goes to Flight A', lose: 'goes to Flight C' };
  // Real-wins routing (draws locked from Dec 2026): byes don't count as wins.
  if (m.stage === 'A' && m.round === 2 && m.routeNote.includes('first real match'))
    return { win: 'stays in Flight A', lose: 'moves to Flight B (Flight C if this was their first real match)' };
  if (m.routeNote.includes('second real match'))
    return { win: 'goes through to the next round', lose: 'is out (moves to Flight B if they had a round-1 bye)' };
  if (m.stage === 'A' && m.round === 2) return { win: 'stays in Flight A', lose: 'moves to Flight B' };
  if (m.stage === 'C' && m.round === 2) return { win: 'stays in Flight C', lose: 'moves to Flight D' };
  if (m.label.endsWith('3rd place')) return { win: 'finishes 3rd in Flight A', lose: 'finishes 4th in Flight A' };
  if (m.label.endsWith('Final')) return { win: `is the Flight ${m.stage} champion`, lose: `is Flight ${m.stage} runner-up` };
  if (m.routeNote.includes('3rd place')) return { win: 'goes to the Flight A final', lose: 'plays for 3rd place' };
  return { win: 'goes through to the next round', lose: 'is out' };
}

/** The result box text: "Wei Chen stays in Flight A. Carlos Ortiz moves to Flight B." */
export function resultText(m: MatchView, winner: 'A' | 'B' | null): string {
  const r = routing(m);
  if (!r) return 'Round robin match — the standings update when you save.';
  if (!winner) return `Winner ${r.win}, loser ${r.lose}.`;
  const w = (winner === 'A' ? m.a : m.b)?.names ?? 'Winner';
  const l = (winner === 'A' ? m.b : m.a)?.names ?? 'Loser';
  return `${w} ${r.win}. ${l} ${r.lose}.`;
}
