import { Component, ViewEncapsulation, effect, inject, input, signal } from '@angular/core';
import { CheckInList, dayLabel } from 'shared';
import { TournamentApi } from '../api/tournament-api';
import { errorMessage } from '../api/error-message';
import { CHECKIN_OFFSET_KEY, loadPrintOffset } from './print-offset';
import { PrintPosition } from './print-position';

/**
 * Printable check-in list for one day: every player playing that day, alphabetical by last name, with
 * their events and a box to tick. Events without a day count as the first day. No seeds or levels.
 * A4 portrait; the list runs over as many pages as it needs, with the title and column headings on each.
 */
@Component({
  selector: 'app-checkin-page',
  imports: [PrintPosition],
  encapsulation: ViewEncapsulation.None,
  template: `
    <div class="no-print ci-toolbar">
      @if (list(); as l) {
        @if (l.days.length > 1) {
          <label for="ci-day">Day</label>
          <select id="ci-day" (change)="choose($any($event.target).value)">
            @for (d of l.days; track d) {
              <option [value]="d" [selected]="d === l.day">{{ dayLabel(d) }}</option>
            }
          </select>
        }
        <span>{{ l.players.length }} player{{ l.players.length === 1 ? '' : 's' }} · A4 portrait</span>
      }
      <app-print-position label="Sheet position" [storageKey]="offsetKey" [(offset)]="offset" />
      <button type="button" (click)="print()">Print</button>
      @if (error(); as msg) {
        <span class="error">{{ msg }}</span>
      }
    </div>
    @if (list(); as l) {
      <article
        class="ci"
        [style.--ci-x]="offset().x + 'mm'"
        [style.--ci-y]="offset().y + 'mm'"
      >
        <table>
          <thead>
            <!-- Repeated at the top of every printed page: the top margin, the title and the headings. -->
            <tr class="ci-space ci-top"><td colspan="4"></td></tr>
            <tr class="ci-title">
              <th colspan="4">Check-in · {{ dayLabel(l.day) }}</th>
            </tr>
            <tr>
              <th class="tick">✓</th>
              <th>Player</th>
              <th>Club</th>
              <th>Events today</th>
            </tr>
          </thead>
          <tfoot>
            <!-- Repeated at the bottom of every printed page: the bottom margin. -->
            <tr class="ci-space ci-bottom"><td colspan="4"></td></tr>
          </tfoot>
          <tbody>
            @for (p of l.players; track p.name) {
              <tr>
                <td class="tick"><span class="box"></span></td>
                <td>{{ p.name }}</td>
                <td>{{ p.club }}</td>
                <td>{{ p.events.join(', ') }}</td>
              </tr>
            } @empty {
              <tr>
                <td colspan="4">No players are entered in events on this day.</td>
              </tr>
            }
          </tbody>
        </table>
      </article>
    }
  `,
  styles: `
    /* A named page, so this size never leaks into other printouts. No page margin, so the browser prints no
       date/title header or URL/page-number footer; the margins come from the sheet itself (below). */
    @page checkin {
      size: A4 portrait;
      margin: 0;
    }
    /* The whole document uses that page (only while this page is shown), so the app around it adds no page. */
    html:has(app-checkin-page),
    html:has(app-checkin-page) body,
    app-checkin-page {
      page: checkin;
    }
    app-checkin-page {
      display: block;
      font-family: Inter, system-ui, sans-serif;
      color: #111;
    }
    .ci-toolbar {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      align-items: center;
      padding: 12px 16px;
      background: #fff;
      border-bottom: 1px solid #ddd;
    }
    /* A4 portrait, 210 mm wide. Margins: 10 mm, and 0.5 in on the left (printers often can't print near that
       edge). The saved sheet position shifts the margins (not the page), so a nudge never adds a page. */
    .ci {
      page: checkin;
      box-sizing: border-box;
      width: 210mm;
      background: #fff;
      margin: 12px auto;
      padding-left: calc(0.5in + var(--ci-x, 0mm));
      padding-right: calc(10mm - var(--ci-x, 0mm));
      box-shadow: 0 1px 6px rgba(0, 0, 0, 0.15);
    }
    .ci table {
      width: 100%;
      border-collapse: collapse;
      font-size: 13px;
    }
    .ci th,
    .ci td {
      text-align: left;
      padding: 5px 6px;
      border-bottom: 1px solid #ccc;
    }
    .ci .ci-title th {
      font-size: 20px;
      padding: 0 0 10px;
      border-bottom: none;
    }
    .ci .ci-space td {
      padding: 0;
      border: none;
    }
    .ci .ci-top td {
      height: calc(10mm + var(--ci-y, 0mm));
    }
    .ci .ci-bottom td {
      height: calc(10mm - var(--ci-y, 0mm));
    }
    .ci tr {
      break-inside: avoid;
    }
    .ci .tick {
      width: 28px;
      text-align: center;
    }
    .ci .box {
      display: inline-block;
      width: 14px;
      height: 14px;
      border: 1.5px solid #111;
    }
    @media print {
      .no-print {
        display: none !important;
      }
      .ci {
        margin: 0;
        box-shadow: none;
      }
    }
  `,
})
export class CheckInPage {
  private readonly api = inject(TournamentApi);
  readonly tid = input.required<string>();
  protected readonly list = signal<CheckInList | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly dayLabel = dayLabel;
  protected readonly offsetKey = CHECKIN_OFFSET_KEY;
  protected readonly offset = signal(loadPrintOffset(CHECKIN_OFFSET_KEY));

  constructor() {
    effect(() => this.load());
  }

  private load(day?: string): void {
    this.api.checkIn(Number(this.tid()), day).subscribe({
      next: (l) => this.list.set(l),
      error: (e: unknown) => this.error.set(errorMessage(e)),
    });
  }

  protected choose(day: string): void {
    this.load(day);
  }

  protected print(): void {
    window.print();
  }
}
