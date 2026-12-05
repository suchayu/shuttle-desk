import { Component, ViewEncapsulation, effect, inject, input, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { MatchView } from 'shared';
import { PlayApi } from '../api/play-api';
import { errorMessage } from '../api/error-message';
import { CARD_OFFSET_MAX, CardOffset, clampOffset, loadCardOffset, saveCardOffset } from './card-offset';

/**
 * Printable match cards on 3 x 5 inch index cards, one match per card (landscape).
 * Opened in a new tab from the desk or the draws page; prints automatically.
 * No seeds or skill levels are printed (CLAUDE.md).
 */
@Component({
  selector: 'app-match-cards-page',
  imports: [DatePipe],
  encapsulation: ViewEncapsulation.None,
  template: `
    <div class="no-print toolbar">
      <span>{{ cards().length }} match card{{ cards().length === 1 ? '' : 's' }} · 3 × 5 in index cards, landscape.</span>
      <button type="button" (click)="print()">Print</button>
      <span class="pos" role="group" aria-label="Card position">
        <span>Card position:</span>
        <button type="button" (click)="nudge(-1, 0)" [disabled]="offset().x <= -max" aria-label="Move left">◀</button>
        <button type="button" (click)="nudge(1, 0)" [disabled]="offset().x >= max" aria-label="Move right">▶</button>
        <button type="button" (click)="nudge(0, -1)" [disabled]="offset().y <= -max" aria-label="Move up">▲</button>
        <button type="button" (click)="nudge(0, 1)" [disabled]="offset().y >= max" aria-label="Move down">▼</button>
        <span class="pos-val">{{ positionText() }}</span>
        @if (offset().x !== 0 || offset().y !== 0) {
          <button type="button" (click)="resetOffset()">Reset</button>
        }
      </span>
      @if (error(); as msg) {
        <span class="error">{{ msg }}</span>
      }
    </div>
    @for (m of cards(); track m.id) {
      <article class="mc" [style.--mc-x]="offset().x + 'mm'" [style.--mc-y]="offset().y + 'mm'">
        <div class="mc-in">
        <div class="mc-head">
          <div class="mc-title">
            <span class="mc-event">{{ m.eventName }}</span>
            <span class="mc-sub">{{ m.label }} · Card {{ m.eventCode }}-{{ m.code }} · called {{ (m.calledAt | date: 'h:mm a') ?? '—' }}</span>
          </div>
          <div class="mc-court">
            <span>COURT</span>
            <strong>{{ m.court ?? '' }}</strong>
          </div>
        </div>
        <table class="mc-table">
          <thead>
            <tr>
              <th class="mc-fmt">{{ m.format.description }}</th>
              @for (g of games(m); track g) {
                <th class="mc-g">G{{ g }}</th>
              }
            </tr>
          </thead>
          <tbody>
            @for (s of [m.a, m.b]; track $index) {
              <tr>
                <td>
                  <div class="mc-name">{{ s?.names }}</div>
                  <div class="mc-club">{{ s?.clubs }}</div>
                </td>
                @for (g of games(m); track g) {
                  <td class="mc-box-cell"><div class="mc-box"></div></td>
                }
              </tr>
            }
          </tbody>
        </table>
        <div class="mc-sign">
          <b>Winner</b><span class="line grow"></span><b>Initials</b><span class="line short"></span>/<span class="line short"></span>
        </div>
        <div class="mc-foot"><b>{{ m.format.changeEnds }}.</b> Both sides check the score, then bring this card to the desk.</div>
        </div>
      </article>
    }
  `,
  styles: `
    @page {
      size: 5in 3in;
      margin: 0;
    }
    app-match-cards-page {
      display: block;
      font-family: Inter, system-ui, sans-serif;
      color: #111;
    }
    .toolbar {
      display: flex;
      gap: 12px;
      align-items: center;
      padding: 12px 16px;
      background: #fff;
      border-bottom: 1px solid #ddd;
    }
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
    /* The card is 5 x 3 in; the content sits inside a margin, wider on the left (printers often can't print near
       that edge), and moves by the saved card position. Moving the content (not the card) never adds a page. */
    .mc {
      width: 5in;
      height: 3in;
      box-sizing: border-box;
      padding: 0.22in 0.25in 0.22in 0.45in;
      background: #fff;
      overflow: hidden;
      page-break-after: always;
      break-after: page;
      margin: 12px auto;
      border: 1px dashed #999;
    }
    /* No page break after the last card, or the printer feeds a blank card. */
    .mc:last-of-type {
      page-break-after: auto;
      break-after: auto;
    }
    .mc-in {
      height: 100%;
      display: flex;
      flex-direction: column;
      gap: 6px;
      transform: translate(var(--mc-x, 0), var(--mc-y, 0));
    }
    .mc-head {
      display: flex;
      justify-content: space-between;
      gap: 8px;
    }
    .mc-title {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .mc-event {
      font-size: 16px;
      font-weight: 700;
      line-height: 1.15;
    }
    .mc-sub,
    .mc-club,
    .mc-foot,
    .mc-sign,
    .mc-fmt,
    .mc-g {
      font-size: 12px;
    }
    .mc-court {
      border: 2px solid #111;
      border-radius: 5px;
      padding: 1px 8px;
      text-align: center;
      display: flex;
      flex-direction: column;
      font-size: 12px;
      font-weight: 700;
    }
    .mc-court strong {
      font-size: 22px;
      line-height: 1;
    }
    .mc-table {
      width: 100%;
      border-collapse: collapse;
    }
    .mc-table th {
      text-align: left;
      font-weight: 700;
      padding: 0 4px 2px 0;
    }
    .mc-g {
      width: 50px;
      text-align: center !important;
    }
    .mc-table tbody tr {
      border-top: 1px solid #111;
    }
    .mc-table td {
      padding: 4px 4px 4px 0;
    }
    .mc-name {
      font-weight: 700;
      font-size: 14px;
      line-height: 1.2;
    }
    .mc-box-cell {
      padding: 3px !important;
    }
    .mc-box {
      height: 30px;
      border: 1.5px solid #111;
      border-radius: 3px;
    }
    .mc-sign {
      display: flex;
      align-items: flex-end;
      gap: 6px;
    }
    .line {
      border-bottom: 1px solid #111;
      height: 14px;
    }
    .line.grow {
      flex: 1 1 auto;
    }
    .line.short {
      width: 40px;
    }
    .mc-foot {
      margin-top: auto;
      font-weight: 600;
    }
    @media print {
      .no-print {
        display: none !important;
      }
      body {
        background: #fff !important;
      }
      .mc {
        margin: 0;
        border: none;
      }
    }
  `,
})
export class MatchCardsPage {
  private readonly api = inject(PlayApi);
  readonly tid = input.required<string>();
  readonly ids = input<string>('');

  protected readonly cards = signal<MatchView[]>([]);
  protected readonly error = signal<string | null>(null);
  protected readonly offset = signal<CardOffset>(loadCardOffset());
  protected readonly max = CARD_OFFSET_MAX;

  constructor() {
    effect(() => {
      const ids = this.ids()
        .split(',')
        .map((s) => Number(s))
        .filter((n) => n > 0);
      if (ids.length === 0) return;
      this.api.matches(Number(this.tid()), ids).subscribe({
        next: (ms) => {
          this.cards.set(ms);
          setTimeout(() => this.print(), 300);
        },
        error: (e: unknown) => this.error.set(errorMessage(e)),
      });
    });
  }

  protected games(m: MatchView): number[] {
    return Array.from({ length: m.format.games }, (_, i) => i + 1);
  }

  /** Move the print on the card by 1 mm; saved on this laptop for the next cards. */
  protected nudge(dx: number, dy: number): void {
    const o = this.offset();
    const next = { x: clampOffset(o.x + dx), y: clampOffset(o.y + dy) };
    this.offset.set(next);
    saveCardOffset(next);
  }

  protected resetOffset(): void {
    this.offset.set({ x: 0, y: 0 });
    saveCardOffset({ x: 0, y: 0 });
  }

  protected positionText(): string {
    const { x, y } = this.offset();
    const h = x === 0 ? '' : `${Math.abs(x)} mm ${x > 0 ? 'right' : 'left'}`;
    const v = y === 0 ? '' : `${Math.abs(y)} mm ${y > 0 ? 'down' : 'up'}`;
    return [h, v].filter(Boolean).join(', ') || 'as designed';
  }

  protected print(): void {
    window.print();
  }
}
