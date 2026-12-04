import { Component, computed, input, model } from '@angular/core';
import { FormatView } from 'shared';
import { checkScores } from './score';

/**
 * The prototype's score table: one row per player/team, one column per game, a note under each game.
 * The parent shows the result box (who won, where they move) using checkScores.
 */
@Component({
  selector: 'app-score-form',
  // A grid, not a table, so the boxes sit in the page game by game: Tab goes Game 1 top, Game 1 bottom,
  // Game 2 top, Game 2 bottom, then Game 3 (Shift+Tab goes back the same way).
  template: `
    <div class="wrap">
      <div class="scores" role="group" aria-label="Game scores" [style.--games]="rows().length">
        <span class="head" style="grid-column: 1; grid-row: 1">Player / team</span>
        <span class="who" style="grid-column: 1; grid-row: 2" [class.win]="check().winner === 'A'">{{ nameA() }}</span>
        <span class="who" style="grid-column: 1; grid-row: 3" [class.win]="check().winner === 'B'">{{ nameB() }}</span>
        @for (r of rows(); track $index; let g = $index) {
          <span class="head g" [style.grid-column]="g + 2" style="grid-row: 1">Game {{ g + 1 }}</span>
          @for (side of [0, 1]; track side) {
            <span class="cell" [style.grid-column]="g + 2" [style.grid-row]="side + 2">
              <input class="box" inputmode="numeric" maxlength="2"
                [attr.aria-label]="'Game ' + (g + 1) + ' points for ' + (side === 0 ? nameA() : nameB())"
                [value]="r[side]" [disabled]="!open(g)"
                [class.bad]="check().errors[g] !== null"
                [class.won]="isWon(g, side)" (input)="set(g, side, $event)" />
            </span>
          }
          <span class="note" [style.grid-column]="g + 2" style="grid-row: 4" [class.ok]="note(g) === '✓'"
            [class.badnote]="check().errors[g] !== null">{{ note(g) }}</span>
        }
      </div>
    </div>
  `,
  styles: `
    .wrap { overflow-x: auto; }
    .scores { display: grid; grid-template-columns: minmax(140px, 1.4fr) repeat(var(--games), minmax(80px, 1fr));
      font-size: 14px; min-width: 460px; width: 100%; align-items: center; }
    .head { color: var(--muted); font-size: 12px; font-weight: 600; padding: 6px 8px; }
    .head.g { text-align: center; }
    .who, .cell { border-top: 1px solid #eef1ef; }
    .who { padding: 10px 8px; text-align: left; font-weight: 600; align-self: stretch; display: flex; align-items: center; }
    .who.win { color: var(--primary-ink); }
    .cell { padding: 8px; text-align: center; }
    .box { width: 64px; height: 52px; text-align: center; font-family: var(--display); font-size: 24px; font-weight: 700;
      border: 1px solid #c7d0cb; border-radius: 10px; padding: 0; }
    .box.bad { border: 2px solid #ea580c; background: #fff7ed; }
    .box.won { border: 2px solid var(--primary); background: var(--primary-tint); }
    .box:disabled { background: #f7f9f8; }
    .note { font-size: 12px; font-weight: 600; color: var(--muted); padding-top: 0; }
    .note.ok { color: var(--primary-ink); }
    .note.badnote { color: var(--warn-ink); }
  `,
})
export class ScoreForm {
  readonly format = input.required<FormatView>();
  readonly nameA = input('Side A');
  readonly nameB = input('Side B');
  /** Typed values, two strings per game. */
  readonly rows = model.required<[string, string][]>();

  protected readonly check = computed(() => checkScores(this.format(), this.rows()));

  /**
   * A game can be typed in once every earlier game is complete and valid and the match is not decided yet
   * (so Game 3 opens only at one game each). A game that already has scores stays open so it can be fixed.
   */
  protected open(g: number): boolean {
    const c = this.check();
    const [a, b] = this.rows()[g] ?? ['', ''];
    if (a !== '' || b !== '') return true;
    return !c.notNeeded[g] && g <= c.games.length;
  }

  protected note(g: number): string {
    const c = this.check();
    if (c.notNeeded[g]) return 'Not needed';
    if (!this.open(g)) return g === this.rows().length - 1 && g > 0 ? 'Only if 1–1' : '';
    if (c.errors[g]) return 'Check score';
    return g < c.games.length ? '✓' : '';
  }

  protected isWon(g: number, side: number): boolean {
    const game = this.check().games[g];
    return !!game && !this.check().errors[g] && (side === 0 ? game[0] > game[1] : game[1] > game[0]);
  }

  protected set(game: number, side: number, event: Event): void {
    const el = event.target as HTMLInputElement;
    const value = el.value.replace(/[^0-9]/g, '').slice(0, 2);
    el.value = value;
    this.rows.update((rows) =>
      rows.map((r, i) => (i === game ? (side === 0 ? [value, r[1]] : [r[0], value]) : r)),
    );
  }
}
