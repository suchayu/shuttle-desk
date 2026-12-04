import { Component, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Tournament, dateRangeLabel } from 'shared';
import { TournamentApi } from '../api/tournament-api';
import { TournamentEditForm } from './tournament-edit-form';
import { errorMessage } from '../api/error-message';

@Component({
  selector: 'app-tournaments-page',
  imports: [ReactiveFormsModule, RouterLink, TournamentEditForm],
  templateUrl: './tournaments-page.html',
})
export class TournamentsPage {
  private readonly api = inject(TournamentApi);

  protected readonly tournaments = signal<Tournament[]>([]);
  protected readonly loading = signal(true);
  protected readonly loadError = signal<string | null>(null);
  protected readonly saveError = signal<string | null>(null);
  protected readonly saving = signal(false);
  protected readonly dateRange = dateRangeLabel;
  /** The tournament whose details are open for editing. */
  protected readonly editing = signal<number | null>(null);
  protected readonly listError = signal<string | null>(null);

  protected readonly form = new FormGroup({
    name: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    startDate: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    endDate: new FormControl('', { nonNullable: true }),
    venue: new FormControl('', { nonNullable: true }),
  });

  constructor() {
    this.load();
  }

  private load(): void {
    this.loading.set(true);
    this.api.list().subscribe({
      next: (ts) => {
        this.tournaments.set(ts);
        this.loadError.set(null);
        this.loading.set(false);
      },
      error: (err: unknown) => {
        this.loadError.set(errorMessage(err));
        this.loading.set(false);
      },
    });
  }

  protected create(): void {
    const { name, startDate, endDate, venue } = this.form.getRawValue();
    if (this.form.invalid || name.trim() === '') {
      this.form.markAllAsTouched();
      this.saveError.set('Enter a tournament name and start date.');
      return;
    }
    this.saving.set(true);
    this.saveError.set(null);
    this.api.create({ name: name.trim(), startDate, endDate: endDate || startDate, venue: venue.trim() }).subscribe({
      next: (t) => {
        this.tournaments.update((ts) => [t, ...ts]);
        this.form.reset();
        this.saving.set(false);
      },
      error: (err: unknown) => {
        this.saveError.set(errorMessage(err));
        this.saving.set(false);
      },
    });
  }

  protected replaced(t: Tournament): void {
    this.tournaments.update((ts) => ts.map((x) => (x.id === t.id ? t : x)));
    this.editing.set(null);
  }

  /** Deleting removes everything, so the admin types the tournament's name to confirm. */
  protected remove(t: Tournament): void {
    const typed = prompt(
      `Delete "${t.name}"?\n\nThis permanently removes its events, registrations, draws, results and change log, ` +
        'and takes it off the website at the next publish. Make a backup first if you may need it.\n\n' +
        'Type the tournament name to confirm:',
    );
    if (typed === null) return;
    if (typed.trim().toLowerCase() !== t.name.trim().toLowerCase()) {
      this.listError.set('The name did not match, so nothing was deleted.');
      return;
    }
    this.saving.set(true);
    this.api.delete(t.id).subscribe({
      next: () => {
        this.tournaments.update((ts) => ts.filter((x) => x.id !== t.id));
        this.listError.set(null);
        this.saving.set(false);
      },
      error: (err: unknown) => {
        this.listError.set(errorMessage(err));
        this.saving.set(false);
      },
    });
  }
}
