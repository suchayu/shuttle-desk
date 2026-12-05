/**
 * Where a printout sits on the paper, to make up for a printer that places it off-centre (text cut at one edge).
 * Millimetres; x > 0 moves the print right, y > 0 moves it down. Saved on this laptop (per browser), one setting
 * per kind of printout, since match cards and A4 draw sheets often go to different printers or trays.
 */
export interface PrintOffset {
  x: number;
  y: number;
}

/** Match cards (3 x 5 in index cards). */
export const CARD_OFFSET_KEY = 'shuttle-desk.card-offset';
/** A4 check-in list (portrait). */
export const CHECKIN_OFFSET_KEY = 'shuttle-desk.checkin-offset';
/** A4 draw sheets. */
export const A4_OFFSET_KEY = 'shuttle-desk.a4-offset';
/** Far enough to fix a badly placed print, not so far it runs off the paper. */
export const PRINT_OFFSET_MAX = 10;

export function clampOffset(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(-PRINT_OFFSET_MAX, Math.min(PRINT_OFFSET_MAX, Math.round(n)));
}

export function loadPrintOffset(key: string, storage: Pick<Storage, 'getItem'> = localStorage): PrintOffset {
  try {
    const v = JSON.parse(storage.getItem(key) ?? 'null') as Partial<PrintOffset> | null;
    return { x: clampOffset(Number(v?.x ?? 0)), y: clampOffset(Number(v?.y ?? 0)) };
  } catch {
    return { x: 0, y: 0 };
  }
}

export function savePrintOffset(key: string, o: PrintOffset, storage: Pick<Storage, 'setItem'> = localStorage): void {
  storage.setItem(key, JSON.stringify({ x: clampOffset(o.x), y: clampOffset(o.y) }));
}

/** "2 mm right, 1 mm up", or "as designed". */
export function offsetText({ x, y }: PrintOffset): string {
  const h = x === 0 ? '' : `${Math.abs(x)} mm ${x > 0 ? 'right' : 'left'}`;
  const v = y === 0 ? '' : `${Math.abs(y)} mm ${y > 0 ? 'down' : 'up'}`;
  return [h, v].filter(Boolean).join(', ') || 'as designed';
}
