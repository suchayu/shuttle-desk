import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import {
  AGE_GROUPS,
  DrawSummary,
  EventDrawView,
  FormatView,
  MatchView,
  DrawSheets,
  PlayedDots,
  PlayedDotsView,
  ageGroupLabel,
  playedDotsOf,
  scoreText,
} from 'shared';
import { PlayApi } from '../api/play-api';
import { TournamentApi } from '../api/tournament-api';
import { forkJoin } from 'rxjs';
import { seedingCsv } from './seeding-csv';
import { openDrawPrint } from '../print/open-draw-print';
import { errorMessage } from '../api/error-message';

@Component({
  selector: 'app-draws-page',
  imports: [RouterLink, FormsModule, DrawSheets, PlayedDotsView],
  templateUrl: './draws-page.html',
  styleUrl: './draws-page.css',
})
export class DrawsPage {
  private readonly api = inject(PlayApi);
  private readonly router = inject(Router);
  private readonly tournaments = inject(TournamentApi);
  readonly id = input.required<string>();
  /** Selected event, from the route draws/:eventId. */
  readonly eventId = input<string>();

  protected readonly summaries = signal<DrawSummary[]>([]);
  protected readonly draw = signal<EventDrawView | null>(null);
  protected readonly error = signal<string | null>(null);
  /** Locked draws: bracket sheets (default, like the Excel brackets) or the match list. Remembered on this laptop. */
  protected readonly view = signal<'sheet' | 'list'>(this.savedView());
  /** Seeds by names, shown on the admin bracket only. */
  protected readonly seedOf = computed(() => {
    const seeds = new Map((this.draw()?.entries ?? []).map((e) => [e.names, e.seed] as const));
    return (names: string) => seeds.get(names);
  });
  /** The tournament's promised minimum matches (null = off): dots beside each name in flights. */
  protected readonly minMatches = signal<number | null>(null);
  protected readonly dotsOf = computed(() => playedDotsOf(this.draw()?.matches ?? [], this.minMatches()));
  protected dots(names: string | null | undefined): PlayedDots | undefined {
    return names ? this.dotsOf()?.(names) : undefined;
  }
  protected readonly sheetStandings = computed(() =>
    (this.draw()?.standings ?? []).map((s) => ({ rank: s.rank, names: s.entry.names })),
  );
  protected readonly busy = signal(false);
  /** Print the sheets with seeds (admin copy). Off by default: printed sheets go on the boards. */
  protected readonly printSeeds = signal(false);
  protected readonly score = scoreText;
  protected readonly fmt = signal({ games: 3, points: 21, extension: true });

  /** The format the event will be played with: round robin (fewer than 8 entries) or flights. */
  protected activeFormat(d: EventDrawView): FormatView {
    return d.plannedFormat === 'RoundRobin' ? d.roundRobinFormat : d.flightFormat;
  }

  protected readonly groups = computed(() =>
    AGE_GROUPS.map((g) => ({
      label: ageGroupLabel(g),
      events: this.summaries().filter((s) => s.ageGroup === g),
    })),
  );

  /** Locked matches grouped by stage label for display. */
  protected readonly matchGroups = computed(() => {
    const ms = this.draw()?.matches ?? [];
    const order = ['R1', 'A', 'B', 'C', 'D', 'RR'];
    const keyOf = (m: MatchView) => (m.stage === 'RR' ? `Round ${m.round}` : m.label.replace(/ · Match \d+$/, ''));
    const groups = new Map<string, MatchView[]>();
    [...ms]
      .sort((x, y) => x.round - y.round || order.indexOf(x.stage) - order.indexOf(y.stage) || x.position - y.position)
      .forEach((m) => groups.set(keyOf(m), [...(groups.get(keyOf(m)) ?? []), m]));
    return [...groups.entries()].map(([title, matches]) => ({ title, matches }));
  });

  /** Round-1 matches that have two players (byes have no card). */
  protected readonly roundOneIds = computed(() =>
    (this.draw()?.matches ?? []).filter((m) => m.stage === 'R1' && m.a && m.b).map((m) => m.id),
  );

  protected readonly unit = computed(() => {
    const s = this.summaries().find((x) => x.eventId === this.draw()?.eventId);
    return s?.discipline === 'Singles' ? 'players' : 'teams';
  });

  /** " · seed 1 vs 12" for the admin preview (seeds are never shown publicly). */
  protected seedLabel(p: { a: string | null; b: string | null }): string {
    const entries = this.draw()?.entries ?? [];
    const seedOf = (n: string | null) => entries.find((e) => e.names === n)?.seed;
    const a = seedOf(p.a);
    const b = seedOf(p.b);
    // Either place can be the bye, so show the one seed there is.
    return a && b ? ` · seed ${a} vs ${b}` : a || b ? ` · seed ${a ?? b}` : '';
  }

  protected readonly readyIds = computed(() =>
    (this.draw()?.matches ?? []).filter((m) => m.status === 'Ready' || m.status === 'OnCourt').map((m) => m.id),
  );

  constructor() {
    effect(() => this.loadSummaries());
    effect(() =>
      this.tournaments.get(this.tid()).subscribe({ next: (t) => this.minMatches.set(t.minMatches ?? null), error: () => undefined }),
    );
    effect(() => {
      const eid = this.eventId();
      if (eid) this.loadDraw(Number(eid));
      else this.draw.set(null);
    });
  }

  private tid(): number {
    return Number(this.id());
  }

  private loadSummaries(): void {
    this.api.draws(this.tid()).subscribe({
      next: (s) => this.summaries.set(s),
      error: (e: unknown) => this.error.set(errorMessage(e)),
    });
  }

  private loadDraw(eventId: number): void {
    this.api.eventDraw(eventId).subscribe({
      next: (d) => this.setDraw(d),
      error: (e: unknown) => this.error.set(errorMessage(e)),
    });
  }

  private setDraw(d: EventDrawView): void {
    this.draw.set(d);
    const f = this.activeFormat(d);
    this.fmt.set({ games: f.games, points: f.points, extension: f.extension });
    this.error.set(null);
    this.busy.set(false);
  }

  private run(obs: ReturnType<PlayApi['eventDraw']>, refreshList = false): void {
    this.busy.set(true);
    obs.subscribe({
      next: (d) => {
        this.setDraw(d);
        if (refreshList) this.loadSummaries();
      },
      error: (e: unknown) => {
        this.error.set(errorMessage(e));
        this.busy.set(false);
      },
    });
  }

  protected move(index: number, delta: number): void {
    const d = this.draw();
    if (!d) return;
    const ids = d.entries.map((e) => e.id);
    const j = index + delta;
    if (j < 0 || j >= ids.length) return;
    [ids[index], ids[j]] = [ids[j], ids[index]];
    this.run(this.api.saveSeeding(d.eventId, ids, d.entries.filter((e) => e.bye).map((e) => e.id)));
  }

  /** Drag and drop in the seeding list: the row being dragged, and the row it would land on. */
  protected readonly dragFrom = signal<number | null>(null);
  protected readonly dropAt = signal<number | null>(null);

  protected dragStart(e: DragEvent, index: number): void {
    if (this.busy()) {
      e.preventDefault();
      return;
    }
    this.dragFrom.set(index);
    e.dataTransfer?.setData('text/plain', String(index)); // Firefox only starts a drag with data set
    if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
  }

  protected dragOver(e: DragEvent, index: number): void {
    if (this.dragFrom() === null) return;
    e.preventDefault(); // allows the drop
    this.dropAt.set(index);
  }

  protected dragEnd(): void {
    this.dragFrom.set(null);
    this.dropAt.set(null);
  }

  /** Drops the dragged row into place `to` (the rows in between shift by one) and saves the order. */
  protected drop(e: DragEvent, to: number): void {
    e.preventDefault();
    const from = this.dragFrom();
    this.dragEnd();
    this.moveTo(from, to);
  }

  protected moveTo(from: number | null, to: number): void {
    const d = this.draw();
    if (!d || from === null || from === to || to < 0 || to >= d.entries.length) return;
    const ids = d.entries.map((e) => e.id);
    const [moved] = ids.splice(from, 1);
    ids.splice(to, 0, moved);
    this.run(this.api.saveSeeding(d.eventId, ids, d.entries.filter((e) => e.bye).map((e) => e.id)));
  }

  protected toggleBye(entryId: number): void {
    const d = this.draw();
    if (!d) return;
    const byes = new Set(d.entries.filter((e) => e.bye).map((e) => e.id));
    if (byes.has(entryId)) byes.delete(entryId);
    else byes.add(entryId);
    this.run(this.api.saveSeeding(d.eventId, d.entries.map((e) => e.id), [...byes]));
  }

  protected autoSeed(): void {
    const d = this.draw();
    if (d) this.run(this.api.autoSeed(d.eventId));
  }

  protected saveFormat(): void {
    const d = this.draw();
    const f = this.fmt();
    if (d) this.run(this.api.setFormat(d.eventId, Number(f.games), Number(f.points), f.extension));
  }

  protected lock(): void {
    const d = this.draw();
    if (d) this.run(this.api.lock(d.eventId), true);
  }

  protected unlock(): void {
    const d = this.draw();
    if (d && confirm('Unlock this draw? All matches of this event will be removed.')) {
      this.run(this.api.unlock(d.eventId), true);
    }
  }

  protected printCards(ids: number[]): void {
    if (ids.length === 0) return;
    const url = this.router.serializeUrl(this.router.createUrlTree(['/print', this.tid()], { queryParams: { ids: ids.join(',') } }));
    window.open(url, '_blank');
  }

  protected setFmt(key: 'games' | 'points' | 'extension', value: number | boolean): void {
    this.fmt.update((f) => ({ ...f, [key]: value }));
  }

  protected statusText(s: DrawSummary): string {
    if (!s.locked) return s.entries < 2 ? 'Too few entries' : 'To do';
    return s.total > 0 && s.played === s.total ? 'Finished' : `${s.played}/${s.total} played`;
  }

  private savedView(): 'sheet' | 'list' {
    try {
      return localStorage.getItem('adminDrawView') === 'list' ? 'list' : 'sheet';
    } catch {
      return 'sheet';
    }
  }

  protected readonly exporting = signal(false);

  /** Saves every event's seeding (in the event list's order, events with entries) as a CSV file. */
  protected downloadSeeding(): void {
    const events = this.groups().flatMap((g) => g.events).filter((s) => s.entries > 0);
    if (events.length === 0) return;
    this.exporting.set(true);
    forkJoin(events.map((s) => this.api.eventDraw(s.eventId))).subscribe({
      next: (draws) => {
        this.exporting.set(false);
        const blob = new Blob([seedingCsv(draws)], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `seeding-${new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-')}.csv`;
        a.click();
        URL.revokeObjectURL(url);
      },
      error: (e: unknown) => {
        this.exporting.set(false);
        this.error.set(errorMessage(e));
      },
    });
  }

  /** Opens the A4 landscape print page: one flight, or (null) every flight / the round-robin grid. */
  protected printSheets(flight: string | null): void {
    const d = this.draw();
    if (d) openDrawPrint(this.id(), d.eventId, flight, this.printSeeds());
  }

  protected setView(v: 'sheet' | 'list'): void {
    this.view.set(v);
    try {
      localStorage.setItem('adminDrawView', v);
    } catch {
      // Not remembered; nothing else to do.
    }
  }
}
