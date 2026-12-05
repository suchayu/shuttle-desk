import { Component, ViewEncapsulation, computed, effect, inject, input, signal } from '@angular/core';
import { forkJoin } from 'rxjs';
import { BracketSheet, FLIGHT_COLORS, MatchView, RoundRobinGrid, blankByes, flightSheets } from 'shared';
import { PlayApi } from '../api/play-api';
import { TournamentApi } from '../api/tournament-api';
import { errorMessage } from '../api/error-message';
import { A4_OFFSET_KEY, loadPrintOffset } from './print-offset';
import { PrintPosition } from './print-position';

/**
 * Printable draw sheets for one event, A4 landscape, one page per flight (or the round-robin grid on one
 * page). Opened in a new tab from Edit draw; prints automatically.
 *
 * Query: `flight` = A–D for one flight, empty for all flights; `seeds=1` adds seeds (admin copy only:
 * these sheets go on the boards, so seeds are left out unless asked for, and the page says so loudly).
 */
@Component({
  selector: 'app-draw-sheets-print-page',
  imports: [BracketSheet, RoundRobinGrid, PrintPosition],
  encapsulation: ViewEncapsulation.None,
  template: `
    <div class="no-print dp-toolbar">
      <span>{{ pageCount() }} page{{ pageCount() === 1 ? '' : 's' }} · A4 landscape · one page per {{ roundRobin() ? 'grid' : 'flight' }}</span>
      <button type="button" (click)="print()" [disabled]="!ready()">Print</button>
      <app-print-position label="Sheet position" [storageKey]="offsetKey" [(offset)]="offset" />
      @if (withSeeds()) {
        <span class="dp-warn">⚠ Seeds are printed on this copy. It is for the admin only: don't post it on the boards.</span>
      }
      @if (error(); as msg) {
        <span class="dp-error">{{ msg }}</span>
      }
    </div>
    @if (ready()) {
      @if (roundRobin()) {
        <section class="dp-page" [style.--dp-x]="offset().x + 'mm'" [style.--dp-y]="offset().y + 'mm'">
          <div class="dp-in">
          <header class="dp-head">
            <div class="dp-title"><span><b>{{ eventName() }}</b> · Round robin <span class="dp-sub">(everyone plays everyone)</span></span></div>
          </header>
          <div class="dp-body dp-rr" [style.--rr-col]="rrColWidth()">
            <lib-round-robin-grid [matches]="eventMatches()" [withdrawn]="withdrawn()" [forPrint]="true" [minRows]="rrPlaces" />
          </div>
          </div>
        </section>
      } @else {
        @for (s of sheets(); track s.flight) {
          <section class="dp-page" [style.--dp-x]="offset().x + 'mm'" [style.--dp-y]="offset().y + 'mm'">
            <div class="dp-in">
            <header class="dp-head">
              <div class="dp-title">
                <span class="dp-flight" [style.background]="colors[s.flight]">{{ s.flight }}</span>
                <span><b>{{ eventName() }}</b> · {{ s.title }} <span class="dp-sub">({{ s.sub }})</span></span>
              </div>
            </header>
            @if (withSeeds()) {
              <div class="dp-admin">ADMIN COPY · SEEDS SHOWN · DO NOT POST</div>
            }
            <div class="dp-body">
              <lib-bracket-sheet [columns]="s.columns" [color]="colors[s.flight]" [label]="s.title + ' bracket'" [fit]="true" />
            </div>
            @if (s.third; as third) {
              <div class="dp-third">
                <span class="dp-third-title">3rd place</span>
                <lib-bracket-sheet [columns]="third" [color]="colors[s.flight]" label="Third-place match" [fit]="true" />
              </div>
            }
            </div>
          </section>
        }
      }
    }
  `,
  styles: `
    @page {
      size: A4 landscape;
      /* No page margin, so the browser prints no date/title header or URL/page-number footer. */
      margin: 0;
    }
    app-draw-sheets-print-page {
      display: block;
      font-family: Inter, system-ui, sans-serif;
      color: #111;
      background: #eef1ef;
      min-height: 100vh;
    }
    .dp-toolbar {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      align-items: center;
      padding: 12px 16px;
      background: #fff;
      border-bottom: 1px solid #ddd;
    }
    .dp-warn {
      color: #9a3412;
      font-weight: 700;
    }
    .dp-error {
      color: #b42318;
    }
    /* A4 landscape (297 x 210 mm; a hair short so no blank page follows), with its own margin: 10 mm, and 0.5 in
       on the left (printers often can't print near that edge). The content moves by the saved sheet position;
       moving the content (not the page) never adds a page. */
    .dp-page {
      width: 297mm;
      height: 209mm;
      padding: 10mm 10mm 10mm 0.5in;
      box-sizing: border-box;
      background: #fff;
      margin: 8mm auto;
      box-shadow: 0 1px 6px rgba(0, 0, 0, 0.15);
      overflow: hidden;
      break-after: page;
    }
    .dp-page:last-child {
      break-after: auto;
    }
    .dp-in {
      height: 100%;
      display: flex;
      flex-direction: column;
      gap: 2mm;
      transform: translate(var(--dp-x, 0), var(--dp-y, 0));
    }
    .dp-head {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 6mm;
      border-bottom: 0.4mm solid #111;
      padding-bottom: 1.5mm;
    }
    .dp-title {
      display: flex;
      align-items: center;
      gap: 3mm;
      font-size: 15pt;
    }
    .dp-flight {
      color: #fff;
      border-radius: 1.5mm;
      width: 8mm;
      height: 8mm;
      display: grid;
      place-items: center;
      font-weight: 700;
      font-size: 13pt;
      print-color-adjust: exact;
      -webkit-print-color-adjust: exact;
    }
    .dp-sub {
      color: #444;
      font-size: 11pt;
    }
    .dp-admin {
      text-align: center;
      font-weight: 800;
      letter-spacing: 0.5mm;
      color: #9a3412;
      border: 0.5mm solid #9a3412;
      padding: 1mm;
      font-size: 11pt;
    }
    .dp-body {
      flex: 1 1 auto;
      min-height: 0;
    }
    .dp-third {
      flex: 0 0 24mm;
      display: flex;
      align-items: center;
      gap: 3mm;
      border-top: 0.2mm solid #999;
    }
    .dp-third-title {
      font-weight: 700;
      font-size: 10pt;
      white-space: nowrap;
    }
    .dp-third lib-bracket-sheet {
      height: 100%;
      flex: 1 1 auto;
    }
    .dp-page lib-bracket-sheet {
      height: 100%;
    }
    /* The grid fills the page: rows stretch to the page height; the on-screen explanation is left off. */
    .dp-rr lib-round-robin-grid,
    .dp-rr .scroll {
      display: block;
      height: 100%;
      overflow: visible;
    }
    .dp-rr .rr-table {
      width: 100%;
      height: 100%;
      table-layout: fixed;
    }
    /* Fixed layout: the header row sets the widths. # is narrow, the name column takes what is left. */
    .dp-rr .rr-table thead th {
      width: var(--rr-col, 22mm);
    }
    .dp-rr .rr-table thead th:first-child {
      width: 12mm;
    }
    .dp-rr .rr-table thead th.left {
      width: auto;
    }
    .dp-rr .rr-table td.left {
      white-space: normal;
    }
    /* Every row the same height, named or blank (7 rows share the page). */
    .dp-rr .rr-table tbody tr {
      height: 22mm;
    }
    .dp-rr .key {
      display: none;
    }
    .dp-rr .rr-table th,
    .dp-rr .rr-table td {
      font-size: 16pt;
      padding: 2mm;
      border-color: #555;
    }
    .dp-rr .rr-table .club {
      font-size: 11pt;
    }
    @media print {
      .no-print {
        display: none !important;
      }
      app-draw-sheets-print-page,
      body {
        background: #fff !important;
      }
      .dp-page {
        margin: 0;
        box-shadow: none;
      }
    }
  `,
})
export class DrawSheetsPrintPage {
  private readonly api = inject(PlayApi);
  private readonly tournaments = inject(TournamentApi);
  readonly tid = input.required<string>();
  readonly eventId = input.required<string>();
  /** A–D for one flight; missing for every flight. (The router sets a missing query value to undefined.) */
  readonly flight = input<string | undefined>(undefined);
  /** '1' to print seeds (admin copy). */
  readonly seeds = input<string | undefined>(undefined);

  protected readonly colors = FLIGHT_COLORS;
  protected readonly offsetKey = A4_OFFSET_KEY;
  protected readonly offset = signal(loadPrintOffset(A4_OFFSET_KEY));
  protected readonly error = signal<string | null>(null);
  protected readonly ready = signal(false);
  protected readonly eventName = signal('');
  protected readonly roundRobin = signal(false);
  protected readonly eventMatches = signal<MatchView[]>([]);
  protected readonly withdrawn = signal<string[]>([]);
  private readonly seedByName = signal(new Map<string, number>());

  protected readonly withSeeds = computed(() => this.seeds() === '1');
  protected readonly sheets = computed(() => {
    const seeds = this.seedByName();
    // Flights B, C and D print no "Bye" (Flight A keeps them: the scorer places byes there by hand).
    const all = flightSheets(this.eventMatches(), this.withSeeds() ? (n) => seeds.get(n) : undefined).map((s) =>
      s.flight === 'A' ? s : blankByes(s),
    );
    const only = (this.flight() ?? '').toUpperCase();
    return only ? all.filter((s) => s.flight === only) : all;
  });
  /** The printed round-robin grid always has 7 places (the most a round robin has), blank ones to write in. */
  protected readonly rrPlaces = 7;
  /** Round robin: every match column, Total and Place share one width; the name column takes the rest. */
  protected readonly rrColWidth = computed(() => {
    const entries = new Set(this.eventMatches().flatMap((m) => [m.a?.names, m.b?.names]).filter(Boolean)).size;
    const players = Math.max(entries, this.rrPlaces);
    return `${Math.min(26, Math.floor(185 / Math.max(1, players + 2)))}mm`;
  });
  protected readonly pageCount = computed(() => (this.roundRobin() ? 1 : this.sheets().length));

  constructor() {
    effect(() => {
      const tid = Number(this.tid());
      const eventId = Number(this.eventId());
      if (!tid || !eventId) return;
      forkJoin({
        draws: this.api.draws(tid),
        matches: this.api.matches(tid),
        entries: this.tournaments.entries(tid),
        draw: this.api.eventDraw(eventId),
      }).subscribe({
        next: ({ draws, matches, entries, draw }) => {
          const ev = draws.find((d) => d.eventId === eventId);
          this.eventName.set(ev?.name ?? draw.name);
          this.roundRobin.set(ev?.plannedFormat === 'RoundRobin');
          // As on the public site: places still to be decided print blank (a line to write the winner on),
          // never "Winner of R1-3" / "Loser of A2-1"; only "Bye" is kept.
          this.eventMatches.set(
            matches
              .filter((m) => m.eventId === eventId)
              .map((m) => ({ ...m, aNote: m.aNote === 'Bye' ? 'Bye' : '', bNote: m.bNote === 'Bye' ? 'Bye' : '' })),
          );
          this.withdrawn.set(
            (entries.find((e) => e.eventId === eventId)?.entries ?? []).filter((e) => e.withdrawn).map((e) => e.names),
          );
          // Seeds are only fetched into the page when asked for.
          if (this.withSeeds()) this.seedByName.set(new Map(draw.entries.map((e) => [e.names, e.seed] as const)));
          this.ready.set(true);
          setTimeout(() => this.print(), 500);
        },
        error: (e: unknown) => this.error.set(errorMessage(e)),
      });
    });
  }

  protected print(): void {
    window.print();
  }
}
