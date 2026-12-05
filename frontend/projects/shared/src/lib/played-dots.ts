import { Component, computed, input } from '@angular/core';
import { PlayedDots, dotColors, dotsText, isShort } from './played';

/** Admin only: red / yellow / green dots for matches played against the promised minimum (List views). */
@Component({
  selector: 'lib-played-dots',
  template: `
    @if (dots(); as d) {
      <span class="pd" [attr.title]="text()" role="img" [attr.aria-label]="text()">
        @for (c of colors(); track $index) {
          <i [class]="c" [class.f]="$index < d.played"></i>
        }
        @if (d.played > d.min) {
          <b class="extra">+{{ d.played - d.min }}</b>
        }
        @if (short()) {
          <span class="out">out</span>
        }
      </span>
    }
  `,
  styles: `
    :host { display: inline-flex; vertical-align: middle; margin: 0 4px 0 2px; }
    .pd { display: inline-flex; gap: 3px; align-items: center; }
    i { width: 10px; height: 10px; border-radius: 50%; border: 1.5px solid var(--c); display: block; opacity: 0.45; }
    i.f { background: var(--c); opacity: 1; }
    i.r { --c: #dc2626; } i.y { --c: #eab308; } i.g { --c: #16a34a; }
    .extra { font-size: 11px; font-weight: 700; color: #11663d; margin-left: 1px; }
    .out { font-size: 11px; font-weight: 700; color: #9a3412; background: #fde7d6; border-radius: 999px; padding: 0 6px;
      margin-left: 3px; line-height: 16px; }
  `,
})
export class PlayedDotsView {
  readonly dots = input<PlayedDots | undefined>(undefined);
  protected readonly colors = computed(() => dotColors(this.dots()?.min ?? 0));
  protected readonly short = computed(() => {
    const d = this.dots();
    return !!d && isShort(d);
  });
  protected readonly text = computed(() => {
    const d = this.dots();
    return d ? dotsText(d) : '';
  });
}
