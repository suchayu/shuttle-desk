import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { AGE_GROUPS, AgeGroup, EntryView, EventEntries, ageGroupLabel } from 'shared';
import { TournamentApi } from '../api/tournament-api';
import { errorMessage } from '../api/error-message';

/** Short status text for an entry, or null when it is a normal confirmed entry. */
export function entryStatus(e: EntryView): { text: string; tone: 'warn' | 'info' | 'muted' } | null {
  if (e.withdrawn) return { text: 'Withdrawn', tone: 'muted' };
  if (e.hidden) return { text: 'Hidden — fix on Import page', tone: 'warn' };
  if (e.waitList) return { text: 'Wait list', tone: 'muted' };
  if (e.partnerStatus === 'Unregistered') return { text: 'Partner not registered', tone: 'warn' };
  if (e.partnerStatus === 'Requested') return { text: 'Looking for a partner', tone: 'info' };
  return null;
}

@Component({
  selector: 'app-entries-page',
  templateUrl: './entries-page.html',
  styleUrl: './entries-page.css',
})
export class EntriesPage {
  private readonly api = inject(TournamentApi);
  readonly id = input.required<string>();

  protected readonly events = signal<EventEntries[]>([]);
  protected readonly error = signal<string | null>(null);
  protected readonly loading = signal(true);
  protected readonly group = signal<AgeGroup>('Open');
  protected readonly groups = AGE_GROUPS.map((g) => ({ id: g, label: ageGroupLabel(g) }));
  protected readonly status = entryStatus;

  protected readonly shown = computed(() => this.events().filter((e) => e.ageGroup === this.group()));

  constructor() {
    effect(() => {
      this.api.entries(Number(this.id())).subscribe({
        next: (es) => {
          this.events.set(es);
          this.loading.set(false);
        },
        error: (err: unknown) => {
          this.error.set(errorMessage(err));
          this.loading.set(false);
        },
      });
    });
  }

  protected countLabel(e: EventEntries): string {
    const active = e.entries.filter((x) => !x.hidden && !x.withdrawn && !x.waitList).length;
    const unit = e.discipline === 'Singles' ? 'players' : 'teams';
    return `${active} of ${e.maxEntries} ${unit}`;
  }
}
