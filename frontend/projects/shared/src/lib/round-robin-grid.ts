import { Component, computed, input, output } from '@angular/core';
import { GridRow, SheetMatch, padGrid, roundRobinFinished, roundRobinGrid } from './sheets';

/**
 * The round-robin grid from the Excel sheet: points each player won against each opponent, total, place.
 * With `interactive` (admin Edit draw) each cell is a match that can be clicked.
 */
@Component({
  selector: 'lib-round-robin-grid',
  template: `
    <div class="scroll">
      <table class="rr-table" [class.print]="forPrint()">
        <thead>
          <tr>
            <th>#</th>
            <th class="left">Player / team</th>
            @for (r of rows(); track $index) {
              <th>{{ $index + 1 }}</th>
            }
            <th>Total</th>
            <th>Place</th>
          </tr>
        </thead>
        <tbody>
          @for (r of rows(); track $index; let i = $index) {
            <tr [class.lead]="r.place === 1 && finished()" [class.out]="r.withdrawn">
              <td>{{ i + 1 }}</td>
              <td class="left">{{ r.names }} <span class="club">{{ r.clubs }}</span>@if (r.withdrawn) {<span class="wd"> · withdrawn</span>}</td>
              @for (p of r.points; track $index; let j = $index) {
                @if (isSelf(p)) {
                  <td class="self" aria-label="Same player"></td>
                } @else if (interactive() && r.codes[j]) {
                  <td class="cell-btn" [class.sel]="r.codes[j] === selected()">
                    <button type="button" [attr.aria-label]="r.names + ' v ' + rows()[j].names" (click)="cellClick.emit(r.codes[j]!)">
                      {{ cell(r, j, p) }}
                    </button>
                  </td>
                } @else {
                  <td>{{ cell(r, j, p) }}</td>
                }
              }
              <td class="tot">{{ forPrint() && !hasResult(r) ? '' : r.total }}</td>
              <td>{{ r.withdrawn ? '—' : played() && r.names ? r.place : '' }}</td>
            </tr>
          }
        </tbody>
      </table>
    </div>
    <p class="key">
      Each row shows the points that player won against each opponent (– = not played yet, × = does not count because a player withdrew). Ranked by total points; ties
      broken by head-to-head.@if (interactive()) { Click a cell to edit that match. }
    </p>
  `,
  styles: `
    :host { display: block; }
    .scroll { overflow-x: auto; }
    .rr-table { border-collapse: collapse; font-size: 14px; width: 100%; }
    th, td { border: 1px solid var(--border, #dde3e0); padding: 8px 10px; text-align: center; white-space: nowrap; }
    .left { text-align: left; }
    .club { color: var(--muted, #5a6660); font-size: 12px; }
    .self { background: repeating-linear-gradient(45deg, var(--border, #dde3e0) 0 2px, transparent 2px 7px); }
    /* Printed even when the print dialog's "Background graphics" is off. */
    .print .club { display: block; }
    .print .self { background: repeating-linear-gradient(45deg, #9aa5a0 0 1.5px, transparent 1.5px 7px); print-color-adjust: exact; -webkit-print-color-adjust: exact; }
    .tot { font-weight: 700; }
    .lead td { background: var(--primary-tint, #e3f1eb); }
    .out td { color: var(--muted, #5a6660); }
    .wd { font-size: 12px; font-style: italic; }
    .key { font-size: 13px; color: var(--muted, #5a6660); margin: 10px 0 0; }
    .cell-btn { padding: 0; }
    .cell-btn button { font: inherit; color: inherit; width: 100%; min-height: 38px; border: 0; border-radius: 0; background: none;
      cursor: pointer; padding: 0 10px; }
    .cell-btn button:hover { background: #dbeafe; }
    .cell-btn.sel button { background: #dbeafe; box-shadow: inset 0 0 0 2px #1d4ed8; font-weight: 700; }
  `,
})
export class RoundRobinGrid {
  readonly matches = input.required<SheetMatch[]>();
  readonly standings = input<{ rank: number; names: string }[]>([]);
  /** Admin Edit draw: cells can be clicked to pick that match. */
  readonly interactive = input(false);
  readonly selected = input<string | null>(null);
  readonly cellClick = output<string>();

  /** Admin Edit draw: withdrawn players by name (elsewhere they are worked out from the standings). */
  readonly withdrawn = input<string[]>([]);
  /** Printed sheet: unplayed cells and a total with no results yet are blank boxes to write in (no "–" or 0). */
  readonly forPrint = input(false);
  /** Printed sheet: at least this many places; the rest are blank rows and columns to write in. */
  readonly minRows = input(0);

  protected readonly rows = computed(() =>
    padGrid(roundRobinGrid(this.matches(), this.standings(), this.withdrawn()), this.minRows()),
  );
  protected readonly played = computed(() => this.matches().some((m) => m.status === 'Done'));

  protected readonly finished = computed(() => roundRobinFinished(this.matches()));

  /** Points, '–' not played yet, or '×' when the match does not count (a player withdrew). */
  protected cell(r: GridRow, j: number, p: number | null): string {
    if (r.withdrawn || this.rows()[j]?.withdrawn) return '×';
    if (p === null) return this.forPrint() ? '' : '–';
    return String(p);
  }

  protected hasResult(r: GridRow): boolean {
    return r.points.some((p) => p !== null && !Number.isNaN(p));
  }

  protected isSelf(p: number | null): boolean {
    return p !== null && Number.isNaN(p);
  }
}
