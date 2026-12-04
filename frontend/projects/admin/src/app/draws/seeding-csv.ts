import { EventDrawView } from 'shared';

/** One CSV cell: quoted when it holds a comma, quote or line break (Excel rules). */
function cell(v: string | number): string {
  const s = String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * The seeding of every event as a CSV for Excel: one row per entry in seeding order, to compare before and
 * after a registration re-import. Admin only: it has seeds and level points, so it stays on the laptop.
 * Starts with a byte-order mark so Excel reads names with accents correctly.
 */
export function seedingCsv(draws: EventDrawView[]): string {
  const rows: (string | number)[][] = [
    ['Event', 'Format', 'Draw locked', 'Seed', 'Bye', 'Player / team', 'Club', 'Level points'],
  ];
  for (const d of draws) {
    for (const e of d.entries) {
      rows.push([
        d.name,
        d.plannedFormat === 'RoundRobin' ? 'Round robin' : 'Flights',
        d.locked ? 'Yes' : 'No',
        e.seed,
        e.bye ? 'Yes' : '',
        e.names,
        e.clubs,
        e.teamLevel,
      ]);
    }
  }
  return '﻿' + rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}
