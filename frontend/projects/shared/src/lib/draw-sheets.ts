import { Component, computed, effect, input, output, signal } from '@angular/core';
import { BracketSheet } from './bracket-sheet';
import { RoundRobinGrid } from './round-robin-grid';
import { SheetMatch, flightSheets } from './sheets';
import type { PlayedDots } from './played';

/** Flight colours, as on the rest of the site. */
export const FLIGHT_COLORS: Record<string, string> = { A: '#0b6e4f', B: '#1d4ed8', C: '#c2410c', D: '#6d28d9' };

/** The "Bracket sheets" view of an event: flight tabs A–D with Excel-style brackets, or the round-robin grid. */
@Component({
  selector: 'lib-draw-sheets',
  imports: [BracketSheet, RoundRobinGrid],
  template: `
    @if (roundRobin()) {
      <section class="box">
        <div class="box-head"><h2>Round robin</h2><span class="sub">Everyone plays everyone</span>
          @if (printable()) {
            <button type="button" class="print-btn" (click)="print.emit(null)">🖨 Print grid</button>
          }
        </div>
        <div class="pad"><lib-round-robin-grid [matches]="matches()" [standings]="standings()" [interactive]="interactive()"
          [selected]="selected()" [withdrawn]="withdrawn()" (cellClick)="matchClick.emit($event)" /></div>
      </section>
    } @else if (sheets().length === 0) {
      <p class="sub">The draw has not been made yet.</p>
    } @else {
      <div class="flight-tabs" role="group" aria-label="Flight">
        @for (s of sheets(); track s.flight) {
          <button type="button" [attr.aria-pressed]="current()?.flight === s.flight" [style.--c]="colors[s.flight]"
            (click)="flight.set(s.flight)">
            <span class="dot">{{ s.flight }}</span>{{ s.title }}
          </button>
        }
        @if (printable()) {
          <button type="button" class="print-btn all" (click)="print.emit(null)">🖨 Print all flights</button>
        }
      </div>
      @if (current(); as s) {
        <section class="box">
          <div class="box-head">
            <h2 [style.color]="colors[s.flight]">{{ s.title }}</h2>
            <span class="sub">{{ s.sub }}</span>
            @if (printable()) {
              <button type="button" class="print-btn" (click)="print.emit(s.flight)">🖨 Print {{ s.title }}</button>
            }
          </div>
          <lib-bracket-sheet [columns]="s.columns" [color]="colors[s.flight]" [label]="s.title + ' bracket'"
            [interactive]="interactive()" [selected]="selected()" [highlight]="highlight()" [picking]="picking()"
            (matchClick)="matchClick.emit($event)" (playerClick)="playerClick.emit($event)" />
          @if (s.third; as third) {
            <div class="third">
              <h3>3rd place</h3>
              <lib-bracket-sheet [columns]="third" [color]="colors[s.flight]" label="Third-place match"
                [interactive]="interactive()" [selected]="selected()" [highlight]="highlight()" [picking]="picking()"
                (matchClick)="matchClick.emit($event)" (playerClick)="playerClick.emit($event)" />
            </div>
          }
          @if (interactive()) {
            <div class="key">
              <span><i class="sw sel"></i>Selected match</span>
              <span><i class="sw imp"></i>Changes if you apply the correction</span>
              <span>{{ picking() ? 'Click a player (underlined) in another unplayed match' : 'Click any match to edit it' }}</span>
              @if (dotsOf()) {
                <span><i class="pd r"></i><i class="pd y"></i><i class="pd g"></i>Matches played (byes and walkovers don't count); <b class="out">out</b> = no match left and short</span>
              }
            </div>
          } @else {
            <div class="key">
              <span><b>Bold</b> = won</span>
              <span>Score under a name = the match that put them there</span>
              <span class="live">On court = being played now</span>
              @if (dotsOf()) {
                <span><i class="pd r"></i><i class="pd y"></i><i class="pd g"></i>Matches played (byes and walkovers don't count); <b class="out">out</b> = no match left and short</span>
              }
            </div>
          }
        </section>
      }
    }
  `,
  styles: `
    :host { display: block; }
    .pd { display: inline-block; width: 9px; height: 9px; border-radius: 50%; margin-right: 2px; vertical-align: -1px; }
    .pd.r { background: #dc2626; } .pd.y { background: #eab308; } .pd.g { background: #16a34a; margin-right: 6px; }
    .key .out { font-size: 11px; color: #9a3412; background: #fde7d6; border-radius: 999px; padding: 0 6px; }
    .flight-tabs { display: flex; flex-wrap: wrap; gap: 8px; margin: 0 0 12px; }
    .flight-tabs button { font: 600 14px Inter, system-ui, sans-serif; display: flex; align-items: center; gap: 8px; min-height: 40px;
      padding: 0 14px 0 8px; border-radius: 999px; border: 1px solid var(--border, #dde3e0); background: var(--surface, #fff);
      color: var(--ink, #15201b); cursor: pointer; }
    .flight-tabs button[aria-pressed='true'] { border-color: var(--c); box-shadow: inset 0 0 0 1px var(--c); }
    .dot { width: 24px; height: 24px; border-radius: 6px; background: var(--c); color: #fff; display: grid; place-items: center; font-size: 12px; }
    .box { background: var(--surface, #fff); border: 1px solid var(--border, #dde3e0); border-radius: 14px; overflow: hidden; }
    .box-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: baseline; gap: 8px;
      padding: 14px 16px; border-bottom: 1px solid var(--border, #dde3e0); }
    .box-head h2 { margin: 0; font-size: 20px; }
    .sub { color: var(--muted, #5a6660); font-size: 14px; }
    .pad { padding: 12px 16px 16px; }
    .third { border-top: 1px solid var(--border, #dde3e0); padding-top: 8px; }
    .third h3 { margin: 0 16px; font-size: 15px; }
    .key { display: flex; flex-wrap: wrap; gap: 14px; font-size: 13px; color: var(--muted, #5a6660); padding: 10px 16px;
      border-top: 1px solid var(--border, #dde3e0); }
    .key b { color: var(--ink, #15201b); }
    .key .live { color: var(--live-ink, #9a3412); }
    .sw { display: inline-block; width: 12px; height: 12px; border-radius: 3px; margin-right: 5px; vertical-align: -1px; }
    .sw.sel { background: #dbeafe; box-shadow: inset 0 0 0 1.5px #1d4ed8; }
    .sw.imp { background: #ffedd5; box-shadow: inset 0 0 0 1.5px #9a3412; }
    .print-btn { font: 600 13px Inter, system-ui, sans-serif; min-height: 34px; padding: 0 12px; border-radius: 8px; cursor: pointer;
      border: 1px solid var(--border, #dde3e0); background: var(--surface, #fff); color: var(--ink, #15201b); margin-left: auto; }
    .print-btn.all { min-height: 40px; border-radius: 999px; }
    .print-btn:hover { border-color: var(--ink, #15201b); }
  `,
})
export class DrawSheets {
  readonly matches = input.required<SheetMatch[]>();
  readonly roundRobin = input(false);
  readonly standings = input<{ rank: number; names: string }[]>([]);
  /** Admin Edit draw: matches can be clicked; the selected match and the matches a correction changes are marked. */
  readonly interactive = input(false);
  readonly selected = input<string | null>(null);
  readonly highlight = input<string[]>([]);
  readonly picking = input(false);
  /** Round robin: withdrawn players by name (Edit draw passes them; elsewhere the standings tell). */
  readonly withdrawn = input<string[]>([]);
  readonly matchClick = output<string>();
  readonly playerClick = output<{ code: string; side: 'A' | 'B' }>();
  /** Admin only: seed by names, shown in Flight A's first column. Never set on the public site. */
  readonly seedOf = input<((names: string) => number | undefined) | undefined>(undefined);
  /** Admin only: matches played against the promised minimum (dots on each player's latest place). */
  readonly dotsOf = input<((names: string) => PlayedDots | undefined) | undefined>(undefined);
  /** Admin Edit draw: show print buttons (one per flight, all flights, or the round-robin grid). */
  readonly printable = input(false);
  /** A flight to print ('A'–'D'), or null for all flights / the whole grid. */
  readonly print = output<string | null>();

  protected readonly colors = FLIGHT_COLORS;
  protected readonly flight = signal<string>('A');
  protected readonly sheets = computed(() => flightSheets(this.matches(), this.seedOf(), this.dotsOf()));
  protected readonly current = computed(() => {
    const all = this.sheets();
    return all.find((s) => s.flight === this.flight()) ?? all[0] ?? null;
  });

  constructor() {
    // Show the flight that holds the selected match (e.g. picked in the list view).
    effect(() => {
      const code = this.selected();
      if (!code) return;
      const holder = this.sheets().find((s) =>
        [...s.columns, ...(s.third ?? [])].some((c) => c.matches.some((m) => m.code === code)),
      );
      if (holder && holder.flight !== this.flight()) this.flight.set(holder.flight);
    });
  }
}
