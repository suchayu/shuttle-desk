import { Component, input, model } from '@angular/core';
import { PRINT_OFFSET_MAX, PrintOffset, clampOffset, offsetText, savePrintOffset } from './print-offset';

/**
 * "Position: ◀ ▶ ▲ ▼" buttons for a print page's toolbar: move the printout on the paper 1 mm at a time.
 * The parent reads the offset (two-way `offset`) and moves its content; the setting is saved under `storageKey`.
 */
@Component({
  selector: 'app-print-position',
  template: `
    <span class="pos" role="group" [attr.aria-label]="label()">
      <span>{{ label() }}:</span>
      <button type="button" (click)="nudge(-1, 0)" [disabled]="offset().x <= -max" aria-label="Move left">◀</button>
      <button type="button" (click)="nudge(1, 0)" [disabled]="offset().x >= max" aria-label="Move right">▶</button>
      <button type="button" (click)="nudge(0, -1)" [disabled]="offset().y <= -max" aria-label="Move up">▲</button>
      <button type="button" (click)="nudge(0, 1)" [disabled]="offset().y >= max" aria-label="Move down">▼</button>
      <span class="pos-val">{{ text() }}</span>
      @if (offset().x !== 0 || offset().y !== 0) {
        <button type="button" (click)="set({ x: 0, y: 0 })">Reset</button>
      }
    </span>
  `,
  styles: `
    .pos {
      display: inline-flex;
      gap: 4px;
      align-items: center;
      margin-left: 8px;
    }
    .pos-val {
      min-width: 150px;
      color: #555;
    }
  `,
})
export class PrintPosition {
  readonly storageKey = input.required<string>();
  readonly label = input('Position');
  readonly offset = model<PrintOffset>({ x: 0, y: 0 });
  protected readonly max = PRINT_OFFSET_MAX;

  protected nudge(dx: number, dy: number): void {
    const o = this.offset();
    this.set({ x: clampOffset(o.x + dx), y: clampOffset(o.y + dy) });
  }

  protected set(o: PrintOffset): void {
    this.offset.set(o);
    savePrintOffset(this.storageKey(), o);
  }

  protected text(): string {
    return offsetText(this.offset());
  }
}
