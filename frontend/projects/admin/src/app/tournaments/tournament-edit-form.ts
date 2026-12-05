import { Component, effect, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Tournament } from 'shared';
import { TournamentApi } from '../api/tournament-api';
import { errorMessage } from '../api/error-message';

/** Edit a tournament's name, start and end date and venue. Used on the Tournaments and Events pages. */
@Component({
  selector: 'app-tournament-edit-form',
  imports: [FormsModule],
  template: `
    <form class="edit-form" (ngSubmit)="save()">
      <label [for]="uid + '-name'">Name</label>
      <input [id]="uid + '-name'" name="name" type="text" [ngModel]="name()" (ngModelChange)="name.set($event)" />
      <div class="date-pair">
        <div>
          <label [for]="uid + '-start'">Start date</label>
          <input [id]="uid + '-start'" name="start" type="date" [ngModel]="startDate()" (ngModelChange)="startDate.set($event)" />
        </div>
        <div>
          <label [for]="uid + '-end'">End date</label>
          <input
            [id]="uid + '-end'"
            name="end"
            type="date"
            [min]="startDate()"
            [ngModel]="endDate()"
            (ngModelChange)="endDate.set($event)"
          />
        </div>
      </div>
      <label [for]="uid + '-venue'">Venue</label>
      <input [id]="uid + '-venue'" name="venue" type="text" [ngModel]="venue()" (ngModelChange)="venue.set($event)" />
      <label [for]="uid + '-min'">Minimum matches promised per entry (optional)</label>
      <input
        [id]="uid + '-min'"
        name="minMatches"
        type="number"
        min="1"
        max="10"
        inputmode="numeric"
        class="min-input"
        placeholder="Off"
        [ngModel]="minMatches()"
        (ngModelChange)="minMatches.set($event)"
      />
      <p class="hint">Admin only. In flights, dots beside each name show matches played against this number.</p>
      <p class="hint">
        Ages are re-checked with the new dates. Event days outside the new dates go back to the first day.
      </p>
      @if (error(); as msg) {
        <p class="error" role="alert">{{ msg }}</p>
      }
      <div class="row">
        <button type="submit" class="btn-primary" [disabled]="saving()">{{ saving() ? 'Saving…' : 'Save' }}</button>
        <button type="button" (click)="cancelled.emit()">Cancel</button>
      </div>
    </form>
  `,
  styles: `
    .edit-form { display: flex; flex-direction: column; gap: 6px; margin-top: 8px; }
    .edit-form .row { margin-top: 6px; }
    .edit-form .min-input { max-width: 120px; }
  `,
})
export class TournamentEditForm {
  private static next = 0;
  private readonly api = inject(TournamentApi);
  readonly tournament = input.required<Tournament>();
  readonly saved = output<Tournament>();
  readonly cancelled = output<void>();

  protected readonly uid = `te${TournamentEditForm.next++}`;
  protected readonly name = signal('');
  protected readonly startDate = signal('');
  protected readonly endDate = signal('');
  protected readonly venue = signal('');
  /** Blank (null or '') = off. */
  protected readonly minMatches = signal<number | string | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly saving = signal(false);

  constructor() {
    effect(() => {
      const t = this.tournament();
      this.name.set(t.name);
      this.startDate.set(t.startDate);
      this.endDate.set(t.endDate);
      this.venue.set(t.venue);
      this.minMatches.set(t.minMatches ?? null);
    });
  }

  protected save(): void {
    if (this.name().trim() === '' || this.startDate() === '') {
      this.error.set('Enter a name and a start date.');
      return;
    }
    const raw = this.minMatches();
    const min = raw === null || raw === '' ? null : Number(raw);
    if (min !== null && !(Number.isInteger(min) && min >= 1 && min <= 10)) {
      this.error.set('Minimum matches promised must be a whole number from 1 to 10, or blank for off.');
      return;
    }
    this.saving.set(true);
    this.api
      .update(this.tournament().id, {
        name: this.name().trim(),
        startDate: this.startDate(),
        endDate: this.endDate() || this.startDate(),
        venue: this.venue().trim(),
        minMatches: min,
      })
      .subscribe({
        next: (t) => {
          this.saving.set(false);
          this.error.set(null);
          this.saved.emit(t);
        },
        error: (err: unknown) => {
          this.saving.set(false);
          this.error.set(errorMessage(err));
        },
      });
  }
}
