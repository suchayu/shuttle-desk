import { Component, DestroyRef, computed, effect, inject, input, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { DeskView, MatchView, QueueItem, RestNote, SideName, dayLabel, scoreText } from 'shared';
import { PlayApi } from '../api/play-api';
import { errorMessage } from '../api/error-message';
import { ScoreForm } from '../play/score-form';
import { checkScores, emptyRows } from '../play/score';
import { resultText } from '../play/routing';

/** Scoring desk (prototype layout): courts on the left, the result form in the middle, the queue on the right. */
@Component({
  selector: 'app-desk-page',
  imports: [ScoreForm, FormsModule, DatePipe],
  templateUrl: './desk-page.html',
  styleUrl: './desk-page.css',
})
export class DeskPage {
  private readonly api = inject(PlayApi);
  private readonly router = inject(Router);
  readonly id = input.required<string>();

  protected readonly desk = signal<DeskView | null>(null);
  protected readonly court = signal<number>(1);
  protected readonly rows = signal<[string, string][]>([]);
  private readonly rowsFor = signal<number | null>(null);
  protected readonly savedCourt = signal<number | null>(null);
  protected readonly walkoverOpen = signal(false);
  protected readonly reason = signal('');
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly courtCount = signal(6);
  protected readonly score = scoreText;
  protected readonly now = signal(Date.now());
  /** Court chosen for each queued match (match id -> court); default is the first free court. */
  protected readonly pickFor = signal<Record<number, number>>({});
  /** "Move to court" choice for the match on the selected court. */
  protected readonly moveTo = signal<number | null>(null);
  protected readonly restAdult = signal(10);
  protected readonly restJunior = signal(20);
  protected readonly announce = signal(30);
  protected readonly settingsSaved = signal(false);

  /**
   * Multi-day tournaments: 'today' (default) is today's matches and earlier days' leftovers, as on the public
   * "Up next"; 'all' adds later days' matches (to start one early); or one day ('' = events without a day).
   */
  protected readonly day = signal<string | 'all' | 'today'>('today');
  protected readonly queueDays = computed(() => {
    const days = [...new Set((this.desk()?.queue ?? []).map((q) => q.match.eventDay ?? ''))].sort();
    return days.map((d) => ({ value: d, label: d === '' ? 'First day' : dayLabel(d) }));
  });
  /** Matches of later days, not shown under "Today". */
  protected readonly laterCount = computed(() => (this.desk()?.queue ?? []).filter((q) => q.later).length);
  protected readonly queue = computed(() => {
    const all = this.desk()?.queue ?? [];
    const d = this.day();
    if (d === 'all') return all;
    if (d === 'today') return all.filter((q) => !q.later);
    return all.filter((q) => (q.match.eventDay ?? '') === d);
  });

  protected readonly selectedCourt = computed(() => this.desk()?.courts.find((c) => c.court === this.court()) ?? null);
  /** The match on the selected court, if any. */
  protected readonly current = computed(() => this.desk()?.courts.find((c) => c.court === this.court())?.current ?? null);
  protected readonly freeCourts = computed(() =>
    (this.desk()?.courts ?? []).filter((c) => c.current === null && !c.off).map((c) => c.court),
  );
  protected readonly check = computed(() => {
    const m = this.current();
    return m ? checkScores(m.format, this.rows()) : null;
  });
  protected readonly resultTitle = computed(() => {
    const m = this.current();
    const c = this.check();
    if (!m || !c) return '';
    if (c.errors.some((e) => e !== null)) return 'That score is not possible';
    if (!c.winner) return 'Waiting for the full score';
    const w = (c.winner === 'A' ? m.a : m.b)?.names;
    const games = c.games.filter(([a, b]) => (c.winner === 'A' ? a > b : b > a)).length;
    return `Winner: ${w} (${games}–${c.games.length - games} in games)`;
  });
  protected readonly resultBody = computed(() => {
    const m = this.current();
    const c = this.check();
    if (!m || !c) return '';
    const err = c.errors.find((e) => e !== null);
    return err ?? resultText(m, c.winner);
  });

  constructor() {
    effect(() => this.load());
    // Fresh input boxes whenever a different match is shown.
    effect(() => {
      const m = this.current();
      if (m && this.rowsFor() !== m.id) {
        this.rows.set(emptyRows(m.format));
        this.rowsFor.set(m.id);
        this.walkoverOpen.set(false);
        this.reason.set('');
      }
    });
    const timer = setInterval(() => this.load(false), 20000);
    // Rest ends on its own: re-check every 15 s so a rested match becomes callable without a reload.
    const clock = setInterval(() => this.now.set(Date.now()), 15000);
    inject(DestroyRef).onDestroy(() => clearInterval(clock));
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  private tid(): number {
    return Number(this.id());
  }

  protected load(resetError = true): void {
    this.api.desk(this.tid()).subscribe({
      next: (d) => {
        this.desk.set(d);
        this.now.set(Date.now());
        this.courtCount.set(d.courtCount);
        this.restAdult.set(d.restAdultMinutes);
        this.restJunior.set(d.restJuniorMinutes);
        this.announce.set(d.announceSeconds);
        if (resetError) this.error.set(null);
      },
      error: (e: unknown) => this.error.set(errorMessage(e)),
    });
  }

  protected pickCourt(c: number): void {
    this.court.set(c);
    this.savedCourt.set(null);
  }

  /** Players in a queued match still resting right now (rest ends on its own as the clock moves). */
  protected restingNow(q: QueueItem): RestNote[] {
    return q.resting.filter((r) => Date.parse(r.readyAt) > this.now());
  }

  /** The court a queued match will be called to: the one picked, else the first free court. */
  protected courtFor(m: MatchView): number | undefined {
    const picked = this.pickFor()[m.id];
    return picked !== undefined && this.freeCourts().includes(picked) ? picked : this.freeCourts()[0];
  }

  protected pickCourtFor(m: MatchView, court: string): void {
    this.pickFor.update((p) => ({ ...p, [m.id]: Number(court) }));
  }

  /** Calls a match to its chosen court and prints its card. */
  protected callNext(m: MatchView): void {
    const court = this.courtFor(m);
    if (court === undefined) return;
    this.busy.set(true);
    this.api.call(m.id, court).subscribe({
      next: () => {
        this.busy.set(false);
        this.court.set(court);
        this.savedCourt.set(null);
        this.print([m.id]);
        this.load();
      },
      error: (e: unknown) => this.fail(e),
    });
  }

  protected save(): void {
    const m = this.current();
    const c = this.check();
    if (!m || !c?.winner) return;
    this.busy.set(true);
    this.api.result(m.id, c.games).subscribe({
      next: () => this.saved(),
      error: (e: unknown) => this.fail(e),
    });
  }

  protected walkover(winner: SideName): void {
    const m = this.current();
    if (!m || !this.reason().trim()) return;
    this.busy.set(true);
    this.api.walkover(m.id, winner, this.reason()).subscribe({
      next: () => this.saved(),
      error: (e: unknown) => this.fail(e),
    });
  }

  private saved(): void {
    this.busy.set(false);
    this.savedCourt.set(this.court());
    this.load();
  }

  /** Moves the match on the selected court to another free court and reprints its card. */
  protected move(): void {
    const m = this.current();
    const to = this.moveTo();
    if (!m || to === null) return;
    this.busy.set(true);
    this.api.moveCourt(m.id, to).subscribe({
      next: () => {
        this.busy.set(false);
        this.moveTo.set(null);
        this.court.set(to);
        this.print([m.id]);
        this.load();
      },
      error: (e: unknown) => this.fail(e),
    });
  }

  /** Takes the match off its court: the court is free and the match goes back to the queue (asks first). */
  protected recall(): void {
    const m = this.current();
    if (!m) return;
    const ok = confirm(
      `Recall ${m.eventName} ${m.label} from court ${m.court}?\n\n` +
        'The court becomes free and the match goes back to the queue. Throw away its printed card; ' +
        'a new one prints when it is called again.',
    );
    if (!ok) return;
    this.busy.set(true);
    this.api.uncall(m.id).subscribe({
      next: () => {
        this.busy.set(false);
        this.load();
      },
      error: (e: unknown) => this.fail(e),
    });
  }

  /** "Not in action" on/off for the selected court. */
  protected toggleOff(court: number, off: boolean): void {
    this.api.setCourtOff(this.tid(), court, off).subscribe({
      next: (d) => {
        this.desk.set(d);
        this.error.set(null);
      },
      error: (e: unknown) => this.fail(e),
    });
  }

  /** "Ready in" choices for a resting player, in minutes from now. */
  protected readonly restChoices = [5, 10, 15, 20, 30, 45, 60];
  /** "Ready in" choice per resting player (player id -> minutes); default is the time they have left. */
  protected readonly readyIn = signal<Record<number, number>>({});

  /** The "Ready in" choice shown for a player: picked, else their time left rounded to the nearest choice. */
  protected readyInFor(r: RestNote): number {
    const picked = this.readyIn()[r.playerId];
    if (picked) return picked;
    const left = (Date.parse(r.readyAt) - this.now()) / 60_000;
    return this.restChoices.reduce((best, c) => (Math.abs(c - left) < Math.abs(best - left) ? c : best));
  }
  protected pickReadyIn(playerId: number, minutes: number): void {
    this.readyIn.update((m) => ({ ...m, [playerId]: Number(minutes) }));
  }

  /** Rest: "Ready now" (they agree to play early) or "Ready in N min" from now (earlier or later). */
  protected adjustRest(r: RestNote, readyNow: boolean): void {
    this.api.adjustRest(this.tid(), r.playerId, readyNow, this.readyInFor(r)).subscribe({
      next: (d) => {
        this.readyIn.update((m) => {
          const rest = { ...m };
          delete rest[r.playerId];
          return rest;
        });
        this.desk.set(d);
        this.now.set(Date.now());
        this.error.set(null);
      },
      error: (e: unknown) => this.fail(e),
    });
  }

  protected saveSettings(): void {
    this.api.setDeskSettings(this.tid(), Number(this.restAdult()), Number(this.restJunior()), Number(this.announce())).subscribe({
      next: (d) => {
        this.desk.set(d);
        this.settingsSaved.set(true);
        this.error.set(null);
      },
      error: (e: unknown) => this.fail(e),
    });
  }

  protected saveCourts(): void {
    this.api.setCourts(this.tid(), Number(this.courtCount())).subscribe({
      next: (d) => this.desk.set(d),
      error: (e: unknown) => this.fail(e),
    });
  }

  protected print(ids: number[]): void {
    if (ids.length === 0) return;
    const url = this.router.serializeUrl(
      this.router.createUrlTree(['/print', this.tid()], { queryParams: { ids: ids.join(',') } }),
    );
    window.open(url, '_blank');
  }

  protected queueIds(): number[] {
    return this.queue().map((q) => q.match.id);
  }

  private fail(e: unknown): void {
    this.error.set(errorMessage(e));
    this.busy.set(false);
  }
}
