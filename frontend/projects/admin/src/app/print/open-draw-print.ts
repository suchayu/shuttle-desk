/**
 * Opens the printable draw sheets (A4 landscape) in a new tab: one flight, or every flight when `flight` is
 * null. Used by Seeding & byes and Edit draw.
 *
 * The sheets go on the boards, so seeds are left out unless asked for; with seeds the admin confirms first.
 * Returns false when the admin cancels.
 */
export function openDrawPrint(tid: string | number, eventId: number, flight: string | null, withSeeds: boolean): boolean {
  if (
    withSeeds &&
    !confirm(
      "Seeds will be printed on these sheets.\n\nSeeds are for the admin only: don't post this copy on the boards. " +
        'Untick "Print seeds" to print sheets for the boards.\n\nPrint with seeds?',
    )
  )
    return false;
  const params = new URLSearchParams();
  if (flight) params.set('flight', flight);
  if (withSeeds) params.set('seeds', '1');
  const q = params.toString();
  window.open(`/print/draw/${tid}/${eventId}${q ? '?' + q : ''}`, '_blank');
  return true;
}
