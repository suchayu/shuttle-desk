import { Component, ViewEncapsulation, effect, inject, input, signal } from '@angular/core';
import { CheckInList, dayLabel } from 'shared';
import { TournamentApi } from '../api/tournament-api';
import { errorMessage } from '../api/error-message';

/**
 * Printable check-in list for one day: every player playing that day, alphabetical by last name, with
 * their events and a box to tick. Events without a day count as the first day. No seeds or levels.
 */
@Component({
  selector: 'app-checkin-page',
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
        <span>{{ l.players.length }} player{{ l.players.length === 1 ? '' : 's' }}</span>
      }
      <button type="button" (click)="print()">Print</button>
      @if (error(); as msg) {
        <span class="error">{{ msg }}</span>
      }
    </div>
    @if (list(); as l) {
      <article class="ci">
        <h1>Check-in · {{ dayLabel(l.day) }}</h1>
        <table>
          <thead>
            <tr>
              <th class="tick">✓</th>
              <th>Player</th>
              <th>Club</th>
              <th>Events today</th>
            </tr>
          </thead>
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
    app-checkin-page {
      display: block;
      font-family: Inter, system-ui, sans-serif;
      color: #111;
    }
    .ci-toolbar {
      display: flex;
      gap: 12px;
      align-items: center;
      padding: 12px 16px;
      background: #fff;
      border-bottom: 1px solid #ddd;
    }
    .ci {
      background: #fff;
      max-width: 8in;
      margin: 12px auto;
      padding: 0.4in;
    }
    .ci h1 {
      font-size: 20px;
      margin: 0 0 12px;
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
        padding: 0;
        max-width: none;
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
