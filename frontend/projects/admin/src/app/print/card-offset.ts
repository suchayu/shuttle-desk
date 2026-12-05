/**
 * Where the match card prints on the index card, to make up for a printer that places it off-centre.
 * Millimetres; x > 0 moves the print right, y > 0 moves it down. Saved on this laptop (per browser).
 */
export interface CardOffset {
  x: number;
  y: number;
}

export const CARD_OFFSET_KEY = 'shuttle-desk.card-offset';
/** Far enough to fix a badly placed print, not so far the card runs off the edge. */
export const CARD_OFFSET_MAX = 10;

export function clampOffset(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(-CARD_OFFSET_MAX, Math.min(CARD_OFFSET_MAX, Math.round(n)));
}

export function loadCardOffset(storage: Pick<Storage, 'getItem'> = localStorage): CardOffset {
  try {
    const v = JSON.parse(storage.getItem(CARD_OFFSET_KEY) ?? 'null') as Partial<CardOffset> | null;
    return { x: clampOffset(Number(v?.x ?? 0)), y: clampOffset(Number(v?.y ?? 0)) };
  } catch {
    return { x: 0, y: 0 };
  }
}

export function saveCardOffset(o: CardOffset, storage: Pick<Storage, 'setItem'> = localStorage): void {
  storage.setItem(CARD_OFFSET_KEY, JSON.stringify({ x: clampOffset(o.x), y: clampOffset(o.y) }));
}
