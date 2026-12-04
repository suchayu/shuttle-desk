import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Snapshot, TournamentIndex } from './snapshot';

/**
 * Loads the published data and reloads it every 30 seconds:
 * data/tournaments.json (the tournaments on the website) and data/t/<id>.json (the chosen one).
 * The chosen tournament comes from the address (?t=<id>); without it the website's default is used.
 */
@Injectable({ providedIn: 'root' })
export class SnapshotStore {
  private readonly http = inject(HttpClient);
  readonly index = signal<TournamentIndex | null>(null);
  readonly data = signal<Snapshot | null>(null);
  readonly error = signal<string | null>(null);
  readonly loading = signal(true);
  /** The tournament asked for in the address, if any. */
  readonly requestedId = signal<number | null>(null);
  private timer: ReturnType<typeof setInterval> | null = null;
  private loadedId: number | null = null;

  /** The tournament being shown: the one in the address if it is on the website, else the default. */
  readonly selectedId = computed(() => {
    const idx = this.index();
    if (!idx) return null;
    const asked = this.requestedId();
    if (asked !== null && idx.tournaments.some((t) => t.id === asked)) return asked;
    return idx.defaultId ?? idx.tournaments[0]?.id ?? null;
  });

  /** today / upcoming / past for the shown tournament. */
  readonly when = computed(() => this.index()?.tournaments.find((t) => t.id === this.selectedId())?.when ?? null);

  start(intervalMs = 30000): void {
    if (this.timer) return;
    this.load();
    // Checks for newly published results; the data only changes when the scorer's laptop publishes.
    this.timer = setInterval(() => this.load(), intervalMs);
  }

  /** Checks more (or less) often, e.g. every few seconds on the venue court screen. */
  pollEvery(intervalMs: number): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = setInterval(() => this.load(), intervalMs);
  }

  /** Called when the address changes; loads the newly chosen tournament straight away. */
  select(id: number | null): void {
    if (id === this.requestedId()) return;
    this.requestedId.set(id);
    if (this.index()) this.loadTournament();
  }

  load(): void {
    // The time parameter skips browser and CDN caches so new results show up.
    this.http.get<TournamentIndex>('data/tournaments.json', { params: { t: Date.now().toString() } }).subscribe({
      next: (idx) => {
        this.index.set(idx);
        if (idx.tournaments.length === 0) {
          this.data.set(null);
          this.loading.set(false);
          this.error.set('No tournaments are on the website yet. Check back soon.');
          return;
        }
        this.loadTournament();
      },
      error: () => this.failed(),
    });
  }

  private loadTournament(): void {
    const id = this.selectedId();
    if (id === null) return;
    // Switching tournaments: clear the old one so its results never show under the new name.
    if (id !== this.loadedId) this.data.set(null);
    this.http.get<Snapshot>(`data/t/${id}.json`, { params: { t: Date.now().toString() } }).subscribe({
      next: (d) => {
        if (this.selectedId() !== id) return; // the visitor switched again meanwhile
        this.loadedId = id;
        this.data.set(d);
        this.error.set(null);
        this.loading.set(false);
      },
      error: () => this.failed(),
    });
  }

  private failed(): void {
    this.loading.set(false);
    // Keep showing the last data we had; only explain when there is nothing to show.
    if (!this.data()) this.error.set('Results are not published yet. Check back soon.');
  }
}
